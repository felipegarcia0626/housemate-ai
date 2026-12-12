param(
    [string]$PgBin = 'C:\Program Files\PostgreSQL\18\bin',
    [string]$EvidenceParent = (Join-Path $env:LOCALAPPDATA 'HouseMateRehearsals'),
    [switch]$GenerateOnly,
    [string]$HistoricalGraph,
    [switch]$A321
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$PSNativeCommandUseErrorActionPreference = $false
$repo = Split-Path -Parent $PSScriptRoot
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)
if (!(Test-Path -LiteralPath $EvidenceParent -PathType Container)) {
    New-Item -ItemType Directory -Path $EvidenceParent | Out-Null
}
$root = Join-Path $EvidenceParent ('a320-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
$root = (Resolve-Path -LiteralPath $root).Path
Write-Output "A320_EVIDENCE=$root"

$migrations = @(Get-ChildItem -LiteralPath (Join-Path $repo 'database/migrations') -File -Filter '*.sql')
$parts = [System.Collections.Generic.List[string]]::new()
$parts.Add("\set ON_ERROR_STOP on")
$inventory = foreach ($version in 1..62) {
    $prefix = '{0:D4}_' -f $version
    $match = @($migrations | Where-Object Name -Like "$prefix*")
    if ($match.Count -ne 1) { throw "Expected exactly one migration for $prefix" }
    $file = $match[0]
    $body = $utf8.GetString([IO.File]::ReadAllBytes($file.FullName))
    if (!$body.Trim() -or $body[0] -eq [char]0xFEFF -or $body -match '(?m)^\s*\\') {
        throw "Expected standalone UTF-8 SQL in $($file.Name)"
    }
    $parts.Add("\echo APPLY $($file.Name)")
    $parts.Add($body)
    $parts.Add("\echo APPLIED $($file.Name)")
    [ordered]@{ file = $file.Name; sha256 = (Get-FileHash -LiteralPath $file.FullName).Hash }
}
$bootstrap = Join-Path $root 'bootstrap-0001-0062.sql'
[IO.File]::WriteAllText($bootstrap, ($parts -join "`n") + "`n", $utf8)
$manifest = [ordered]@{
    bootstrapSha256 = (Get-FileHash -LiteralPath $bootstrap).Hash
    migrations = @($inventory)
}
[IO.File]::WriteAllText((Join-Path $root 'bootstrap-manifest.json'), ($manifest | ConvertTo-Json -Depth 4), $utf8)
if ($A321) {
    $variantDir = Join-Path $repo 'tests/fixtures/a3-21'
    $original = $inventory[29]
    if ($original.file -cne '0030_household_membership_lifecycle.sql' -or
        $original.sha256 -ine 'DF04F01DBBB1F8C90C732671546968DD4DA7693AF3D5D76F5C891CF74E7D3468') {
        throw 'Unexpected historical 0030. Revalidate the rehearsal variant.'
    }
    $guard = [IO.File]::ReadAllText((Join-Path $variantDir '0030-empty-path.sql'), $utf8).TrimEnd()
    $bodyIndex = 1 + 29 * 3 + 1
    $body = $parts[$bodyIndex]
    $anchor = '  CREATE TEMP TABLE _household_owner_mapping'
    $anchorAt = $body.IndexOf($anchor, [StringComparison]::Ordinal)
    if ($anchorAt -lt 0 -or $anchorAt -ne $body.LastIndexOf($anchor, [StringComparison]::Ordinal)) {
        throw 'Expected one insertion point in 0030.'
    }
    $variant = $body.Insert($anchorAt, $guard + "`n")
    $variantPath = Join-Path $root '0030-rehearsal-variant.sql'
    [IO.File]::WriteAllText($variantPath, $variant, $utf8)
    $candidate = Join-Path $root 'bootstrap-0001-0062-A321-REHEARSAL.sql'
    $prefix = Join-Path $root 'bootstrap-prefix-0001-0029.sql'
    $suffix = Join-Path $root 'bootstrap-0031-0062.sql'
    $parts[$bodyIndex] = $variant
    $parts[$bodyIndex - 1] = '\echo APPLY A321 0030 rehearsal variant'
    $parts[$bodyIndex + 1] = '\echo APPLIED A321 0030 rehearsal variant'
    [IO.File]::WriteAllText($candidate, ($parts -join "`n") + "`n", $utf8)
    [IO.File]::WriteAllText($prefix, ($parts[0..87] -join "`n") + "`n", $utf8)
    [IO.File]::WriteAllText($suffix, ($parts[91..($parts.Count - 1)] -join "`n") + "`n", $utf8)
    $ownerMigration = Join-Path $repo 'database/migrations/0064_provision_personal_household_owner.sql'
    $variantManifest = [ordered]@{
        scope = 'Local rehearsal only'
        canonicalBootstrapSha256 = $manifest.bootstrapSha256
        candidateSha256 = (Get-FileHash -LiteralPath $candidate).Hash
        original0030Sha256 = $original.sha256
        variant0030Sha256 = (Get-FileHash -LiteralPath $variantPath).Hash
        ownerMigration = Split-Path -Leaf $ownerMigration
        ownerMigrationSha256 = (Get-FileHash -LiteralPath $ownerMigration).Hash
    }
    [IO.File]::WriteAllText((Join-Path $root 'a321-rehearsal-manifest.json'), ($variantManifest | ConvertTo-Json), $utf8)
}
if ($HistoricalGraph) {
    if ((Get-FileHash -LiteralPath $HistoricalGraph).Hash -ine 'bc8af040cf6f4d522a1653e46a5fe31a274193bdeaa45988e37150e59120b8ff') {
        throw 'Unexpected A3.8 dependency graph hash.'
    }
    $graph = Get-Content -LiteralPath $HistoricalGraph -Raw -Encoding utf8 | ConvertFrom-Json
    if ($graph.projectRef -cne 'ikrnstbdpthdejiqrzoz') { throw 'Unexpected historical project.' }
    $draft = [System.Collections.Generic.List[string]]::new()
    $draft.Add('-- Historical A3.8 allowlist. Review only. Revalidate every identity and dependency.')
    $draft.Add('-- This file consists solely of SQL comments and has no executable statements.')
    $draft.Add('-- Pending live proof of the explicit membership and matching relation identity:')
    $draft.Add('-- ALTER PUBLICATION supabase_realtime DROP TABLE public.tb_notifications;')
    foreach ($item in $graph.nodes | Where-Object type -In @('policy','trigger') | Sort-Object type, identity) {
        if ($item.identity -match '^(\w+) on (public\.\w+)$' -and $item.identity -notmatch '^RI_ConstraintTrigger') {
            $kind = $item.type.ToUpperInvariant()
            $draft.Add("-- DROP $kind $($Matches[1]) ON $($Matches[2]) RESTRICT;")
        }
    }
    $functions = @($graph.nodes | Where-Object type -EQ 'function' | Sort-Object identity | ForEach-Object identity)
    $tables = @($graph.nodes | Where-Object type -EQ 'table' | Sort-Object identity | ForEach-Object identity)
    $types = @($graph.nodes | Where-Object { $_.type -eq 'type' -and $_.root } | Sort-Object identity | ForEach-Object identity)
    if ($functions.Count -ne 49 -or $tables.Count -ne 19 -or $types.Count -ne 6) { throw 'Unexpected A3.8 scope.' }
    $draft.Add('-- DROP FUNCTION ' + ($functions -join ', ') + ' RESTRICT;')
    $draft.Add('-- DROP TABLE ' + ($tables -join ', ') + ' RESTRICT;')
    $draft.Add('-- DROP TYPE ' + ($types -join ', ') + ' RESTRICT;')
    [IO.File]::WriteAllLines((Join-Path $root 'historical-retirement-review.sql'), $draft, $utf8)
}
if ($GenerateOnly) { return }

foreach ($exe in 'initdb', 'pg_ctl', 'psql', 'pg_dump') {
    if (!(Test-Path -LiteralPath (Join-Path $PgBin "$exe.exe") -PathType Leaf)) {
        throw "PostgreSQL tool unavailable: $exe"
    }
}
if (Get-ChildItem Env: | Where-Object Name -Match '^(PG|LD_PRELOAD$)') {
    throw 'Run the local rehearsal in a process without inherited PG* or LD_PRELOAD variables.'
}
$psql = Join-Path $PgBin 'psql.exe'
$pgCtl = Join-Path $PgBin 'pg_ctl.exe'
$pgDump = Join-Path $PgBin 'pg_dump.exe'
$data = Join-Path $root 'data'
$log = Join-Path $root 'rehearsal.log'
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
try { $port = $listener.LocalEndpoint.Port } finally { $listener.Stop() }

function Invoke-Logged([string]$Tool, [string[]]$Arguments, [string]$LogPath) {
    # Windows PowerShell 5.1 wraps redirected native stderr as error records.
    $ErrorActionPreference = 'Continue'
    & $Tool @Arguments *>> $LogPath
    return $LASTEXITCODE
}

function Invoke-Checked([string]$Tool, [string[]]$Arguments) {
    $exitCode = Invoke-Logged $Tool $Arguments $log
    if ($exitCode -ne 0) { throw "$(Split-Path $Tool -Leaf) exited $exitCode. See $log" }
}

# Never start or address a cluster supplied by the caller.
Invoke-Checked (Join-Path $PgBin 'initdb.exe') @('-D', $data, '-U', 'postgres', '--auth=trust', '--locale=C', '--encoding=UTF8')
$startAttempted = $false
try {
    $startAttempted = $true
    $serverLog = Join-Path $root 'server.log'
    $startArgs = '-D "{0}" -l "{1}" -w -t 15 -o "-h 127.0.0.1 -p {2} -c unix_socket_directories= -c wal_level=logical" start' -f $data, $serverLog, $port
    # Keep the process handle until its exit code is read. Do not wait on output
    # pipes that the Windows postmaster can inherit from pg_ctl.
    $startInfo = [System.Diagnostics.ProcessStartInfo]::new($pgCtl, $startArgs)
    $startInfo.UseShellExecute = $false
    $startInfo.CreateNoWindow = $true
    $launcher = [System.Diagnostics.Process]::Start($startInfo)
    try {
        if (!$launcher.WaitForExit(25000)) { throw "Timed out waiting for pg_ctl. See $serverLog" }
        $startExit = $launcher.ExitCode
    }
    finally {
        $launcher.Dispose()
    }
    "pg_ctl_start_exit=$startExit" | Add-Content -LiteralPath $log
    if ($startExit -ne 0) { throw "pg_ctl start exited $startExit. See $serverLog" }
    $connection = "hostaddr=127.0.0.1 port=$port dbname=postgres user=postgres sslmode=disable connect_timeout=5"
    $sql = @('-X', '-v', 'ON_ERROR_STOP=1', '-d', $connection)
    # host(inet) omits the CIDR suffix, unlike an explicit inet-to-text cast.
    $server = & $psql @sql -At -F '|' -c "SELECT pg_backend_pid(), host(inet_server_addr()), inet_server_port(), current_setting('data_directory'), current_setting('server_version'), current_setting('wal_level')"
    if ($LASTEXITCODE -ne 0 -or @($server).Count -ne 1) { throw 'Cannot verify the local server.' }
    "server_identity=$server" | Add-Content -LiteralPath $log
    $identity = $server -split '\|'
    if ($identity.Count -ne 6 -or $identity[1] -ne '127.0.0.1' -or [int]$identity[2] -ne $port -or
        [IO.Path]::GetFullPath($identity[3]) -ine [IO.Path]::GetFullPath($data)) {
        throw 'Connected server is outside the rehearsal cluster.'
    }
    if ($identity[5] -ne 'logical') { throw 'Expected wal_level=logical for the local Realtime fixture.' }
    "server_version=$($identity[4])" | Add-Content -LiteralPath $log
    Write-Output "A320_SERVER=$($identity[4])"

    $sqlDir = Join-Path $repo 'tests/fixtures/a3-20'
    Invoke-Checked $psql ($sql + @('-f', (Join-Path $sqlDir 'platform.sql')))

    $legacy = Get-Content -LiteralPath (Join-Path $repo 'database/seeds/0001_initial_seed.sql') -Raw -Encoding utf8
    $categoryInsert = [regex]::Matches($legacy, '(?ms)^INSERT INTO public\.tb_categories\s*\(.*?;')
    if ($categoryInsert.Count -ne 1) { throw 'The original seed no longer has exactly one standalone categories INSERT.' }
    $seeds = Join-Path $root 'categories-only.sql'
    $hierarchy = [IO.File]::ReadAllText((Join-Path $repo 'database/seeds/0002_categories_hierarchical.sql'), $utf8)
    [IO.File]::WriteAllText($seeds, $categoryInsert[0].Value + "`n" + $hierarchy, $utf8)

    $expected = Get-Content -LiteralPath (Join-Path $repo 'docs/architecture/a3-18-8-category-seeds.v1.json') -Raw -Encoding utf8 | ConvertFrom-Json
    if (@($expected.categories).Count -ne 134) { throw 'The category manifest does not contain 134 entries.' }
    $expectedCategories = $expected.categories | ConvertTo-Json -Depth 6 -Compress
    $verification = Join-Path $root 'verify.sql'
    $verificationTemplate = [IO.File]::ReadAllText((Join-Path $sqlDir 'verify.sql'), $utf8)
    if ($expectedCategories.Contains('$a320_categories$')) { throw 'Unexpected category manifest delimiter.' }
    [IO.File]::WriteAllText($verification, $verificationTemplate.Replace('__EXPECTED_CATEGORIES__', $expectedCategories), $utf8)

    if ($A321) {
        Invoke-Checked $psql ($sql + @('-f', $prefix))
        Invoke-Checked $psql ($sql + @('-c', 'CREATE DATABASE a321_historical TEMPLATE postgres'))
        Invoke-Checked $psql ($sql + @('-c', 'CREATE DATABASE a321_partial TEMPLATE postgres'))
        $historical = @('-X', '-v', 'ON_ERROR_STOP=1', '-d', $connection.Replace('dbname=postgres', 'dbname=a321_historical'))
        $partial = @('-X', '-v', 'ON_ERROR_STOP=1', '-d', $connection.Replace('dbname=postgres', 'dbname=a321_partial'))
        $existingFixture = Join-Path $repo 'tests/fixtures/0030_household_legacy_fixture.sql'
        Invoke-Checked $psql ($historical + @('-f', $existingFixture, '-f', $variantPath, '-f', $suffix,
            '-f', $ownerMigration, '-f', (Join-Path $variantDir 'historical.sql')))

        Invoke-Checked $psql ($partial + @('-c', "INSERT INTO public.tb_households (name) VALUES ('Partial test')"))
        $failure = Join-Path $root 'partial-0030.log'
        $partialExit = Invoke-Logged $psql ($partial + @('-f', $variantPath)) $failure
        if ($partialExit -ne 3 -or !(Select-String -LiteralPath $failure -SimpleMatch 'Unexpected household inventory' -Quiet)) {
            throw "Partial 0030 did not fail as expected. See $failure"
        }
        Invoke-Checked $psql ($partial + @('-f', (Join-Path $variantDir 'partial-rollback.sql')))

        Invoke-Checked $psql ($sql + @('-f', $variantPath, '-f', $suffix, '-f', $ownerMigration,
            '-f', $seeds, '-f', $verification, '-f', (Join-Path $variantDir 'invited-member.sql')))
        Write-Output 'A321_LOCAL_COMPATIBILITY_PASS'
        return
    }

    # The initial catalog provides the local allowlist delta and a clean baseline.
    Invoke-Checked $psql ($sql + @('-f', $bootstrap, '-f', $seeds, '-f', $verification))
    $baseline = Join-Path $root 'clean-schema.sql'
    $rebuilt = Join-Path $root 'rebuilt-schema.sql'
    $dumpArgs = @('--schema-only', '--restrict-key=A320LocalRehearsal', ('--dbname=' + $connection))
    Invoke-Checked $pgDump ($dumpArgs + @("--file=$baseline"))

    # Reject an unexpected dependency first, then perform the normal teardown and replay.
    Invoke-Checked $psql ($sql + @('-f', (Join-Path $sqlDir 'retirement-negative.sql')))
    Invoke-Checked $psql ($sql + @('-f', (Join-Path $sqlDir 'retire.sql'), '-f', $bootstrap, '-f', $seeds, '-f', $verification))
    Invoke-Checked $pgDump ($dumpArgs + @("--file=$rebuilt"))
    if ((Get-FileHash -LiteralPath $baseline).Hash -cne (Get-FileHash -LiteralPath $rebuilt).Hash) {
        throw "Rebuilt schema differs from the clean baseline. See $root"
    }
    Write-Output 'A320_CLEAN_AND_REBUILT_SCHEMA_MATCH'
}
finally {
    if ($startAttempted -and (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid'))) {
        Invoke-Checked $pgCtl @('-D', $data, '-w', '-t', '15', '-m', 'fast', 'stop')
    }
}
Write-Output 'A320_LOCAL_REHEARSAL_PASS'

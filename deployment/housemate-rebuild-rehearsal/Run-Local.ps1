[CmdletBinding()]
param([switch]$AtomicA354, [switch]$A354ContinuityProbe, [switch]$ClosureProbesOnly, [string]$HostedGuardProbeArchive, [switch]$A354BackupRecovery, [switch]$A354TransportProbe, [switch]$A354CatalogDiffProbe, [switch]$A354RealtimeProjectionProbe, [string]$ManifestPath = (Join-Path $PSScriptRoot 'manifest.json'))
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$manifestBytes = [IO.File]::ReadAllBytes($ManifestPath)
$stream = [IO.MemoryStream]::new($manifestBytes)
try { $manifestHash = (Get-FileHash -InputStream $stream).Hash } finally { $stream.Dispose() }
if ($manifestHash -cne '839DE3B04E7004E42FD525229BEE21F9C5ED5D05054D4148627F2BF60BCC078E') {
    throw 'Package manifest seal mismatch before cluster creation.'
}
$config = [Text.Encoding]::UTF8.GetString($manifestBytes) | ConvertFrom-Json
$baseline = 'deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql'
$fixture = 'tests/fixtures/a3-20/platform.sql'
$bin = 'C:/Program Files/PostgreSQL/17/bin'
$root = (Resolve-Path -LiteralPath 'C:/Users/user/Documents/Codex').ProviderPath
$name = 'A353-' + [guid]::NewGuid().ToString('N')
$evidence = Join-Path $root $name
$data = Join-Path $evidence 'data'
$port = Get-Random -Minimum 55000 -Maximum 64000
$server = $null
$attempt = [ordered]@{ id = $name; mode = 'loopback-synthetic'; state = 'NOT_STARTED'; stages = [ordered]@{} }
$attempt.manifestSha256 = $manifestHash
foreach ($artifact in $config.artifacts.PSObject.Properties) {
    if ((Get-FileHash -LiteralPath (Join-Path $repo $artifact.Name)).Hash -cne $artifact.Value) { throw 'Artifact seal mismatch.' }
}
$manifest = Get-Content -LiteralPath (Join-Path $repo 'deployment/housemate/manifest.json') -Raw | ConvertFrom-Json
$versions = @($manifest.included | ForEach-Object { [int]([IO.Path]::GetFileName($_.source).Substring(0,4)) })
if (($versions -join ',') -cne (((1..62) + 64) -join ',')) { throw 'Unexpected baseline order.' }
if ((& "$bin/postgres.exe" --version) -cne 'postgres (PostgreSQL) 17.12') { throw 'PostgreSQL 17.12 required.' }
New-Item -ItemType Directory $evidence | Out-Null
$connection = "hostaddr=127.0.0.1 host=127.0.0.1 port=$port dbname=postgres user=postgres sslmode=disable gssencmode=disable connect_timeout=3"

function Invoke-LocalStage([string]$Stage, [string[]]$Arguments) {
    $log = Join-Path $evidence "$Stage.log"
    # Windows PowerShell 5.1 wraps native stderr (including NOTICE) as error
    # records. Capture them in the log and use psql's native exit status.
    $ErrorActionPreference = 'Continue'
    & "$bin/psql.exe" -X -w -At -v ON_ERROR_STOP=1 -d $connection @Arguments *> $log
    $exitCode = $LASTEXITCODE
    $attempt.stages[$Stage] = $exitCode
    if ($exitCode -ne 0) { throw "Stage $Stage failed (psql exit $exitCode). See $log." }
}

Push-Location $repo
try {
    $attempt.state = 'IN_PROGRESS'
    & "$bin/initdb.exe" -D $data -U postgres --auth=trust --encoding=UTF8 *> (Join-Path $evidence 'initdb.log')
    if ($LASTEXITCODE) { throw 'Disposable initdb failed.' }
    Set-Content -LiteralPath (Join-Path $data 'pg_hba.conf') -Encoding Ascii 'host postgres postgres 127.0.0.1/32 trust'
    $server = Start-Process "$bin/postgres.exe" -ArgumentList @('-D', ('"' + $data + '"'), '-p', $port, '-h', '127.0.0.1', '-c', 'wal_level=logical', '-c', 'log_error_verbosity=terse', '-c', 'log_min_error_statement=panic') -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $evidence 'postgres.stderr') -RedirectStandardOutput (Join-Path $evidence 'postgres.stdout')
    Start-Sleep -Seconds 2
    $identity = & "$bin/psql.exe" -X -w -At -d $connection -c "SELECT current_setting('data_directory'),current_setting('server_version_num'),inet_server_addr(),inet_server_port(),current_setting('listen_addresses'),current_database(),current_user"
    if ($LASTEXITCODE -or ($identity -replace '\\','/') -cne (($data -replace '\\','/') + "|170012|127.0.0.1|$port|127.0.0.1|postgres|postgres")) {
        throw 'Disposable cluster identity mismatch.'
    }
    if ($A354TransportProbe) {
        & ./scripts/Test-A354PsqlClient.ps1 -LoopbackPort $port -EvidenceDirectory $evidence
        $attempt.state = 'COMPLETED'
        return
    }
    if ($A354RealtimeProjectionProbe) {
        $probe=Join-Path $evidence 'realtime-projection.psql'
        & ./scripts/Test-A354RealtimeProjection.ps1 -OutputPath $probe
        Invoke-LocalStage 'realtime-projection' @('-f',$probe)
        $attempt.state = 'COMPLETED'
        return
    }
    if ($A354CatalogDiffProbe) {
        Invoke-LocalStage 'catalog-platform-fixture' @('-f',$fixture)
        . ./scripts/a354-catalog-differential.ps1
        $artifact = Join-Path $env:LOCALAPPDATA 'HouseMateBackups/A354-cutover-d949bbb061764429b5cdd238bb98ed8f/transaction.psql'
        $query = New-A354CatalogDifferential $artifact
        $probe = Join-Path $evidence 'catalog-differential.psql'
        [IO.File]::WriteAllText($probe,"BEGIN READ ONLY; SET LOCAL search_path TO pg_catalog;`n$query`nROLLBACK;",[Text.UTF8Encoding]::new($false))
        Invoke-LocalStage 'catalog-differential' @('-f',$probe)
        $results = @(Get-Content -LiteralPath (Join-Path $evidence 'catalog-differential.log') | Where-Object { $_.StartsWith('{') } | ConvertFrom-Json)
        if ($results.Count -ne 2 -or !$results[0].differences.Count -or !$results[1].differences.Count) { throw 'Differential fixture did not report both projections.' }
        $attempt.state = 'COMPLETED'
        return
    }
    if ($A354BackupRecovery) {
        $archives = Join-Path $env:LOCALAPPDATA 'HouseMateBackups/A354-backup-36d5f4287cb64b369f9ede0cc00141df'
        & ./scripts/Test-A354BackupRecovery.ps1 -ArchiveDirectory $archives -LoopbackPort $port -DataDirectory $data -EvidenceDirectory $evidence
        $attempt.state = 'COMPLETED'
        return
    }
    $prefixEnd = ($manifest.included | Where-Object source -match ('/' + $config.syntheticBaselineThrough + '_')).lastSqlLine
    $prefix = Join-Path $evidence 'synthetic-prefix.sql'
    [IO.File]::WriteAllLines($prefix, [string[]](Get-Content -LiteralPath $baseline -TotalCount $prefixEnd), [Text.UTF8Encoding]::new($false))
    Invoke-LocalStage 'fixture' @('-f', $fixture, '-f', (Join-Path $PSScriptRoot 'snapshot.sql'))
    if ($A354ContinuityProbe) {
        $AtomicA354 = $true
        Invoke-LocalStage 'continuity-auth-fixture' @('-c', 'ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS banned_until timestamptz, ADD COLUMN IF NOT EXISTS email_confirmed_at timestamptz DEFAULT now(); UPDATE auth.users SET email_confirmed_at=now() WHERE email_confirmed_at IS NULL; TRUNCATE a320_fixture.original_protected_state; INSERT INTO a320_fixture.original_protected_state SELECT * FROM a320_fixture.protected_state')
    }
    Invoke-LocalStage 'prefix' @('-f', $prefix)
    Invoke-LocalStage 'guard-reference' @('-c', "SET search_path=pg_catalog", '-f', (Join-Path $PSScriptRoot 'perimeter-guard.sql'), '-c', 'CREATE TABLE a320_fixture.expected_perimeter AS TABLE a320_fixture.perimeter_projection')
    if (!$A354ContinuityProbe) { Invoke-LocalStage 'guard-probes' @('-c', "SET search_path=pg_catalog", '-f', (Join-Path $PSScriptRoot 'guard-probes.sql')) }
    if ($HostedGuardProbeArchive) {
        $bundle = Join-Path $evidence 'hosted-transaction'
        & ./scripts/New-A354CutoverTransaction.ps1 $HostedGuardProbeArchive $bundle | Out-Null
        $targetLog = Join-Path $evidence 'hosted-transaction-target.log'
        $ErrorActionPreference = 'Continue'
        & "$bin/psql.exe" -X -w -At -d $connection -f (Join-Path $bundle 'transaction.psql') *> $targetLog
        $targetExit = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
        if ($targetExit -ne 3 -or !(Select-String -LiteralPath $targetLog -Pattern 'ERROR:\s+P3544' -Quiet) -or
            (Select-String -LiteralPath $targetLog -SimpleMatch 'A354_COMMIT_ACKNOWLEDGED' -Quiet)) {
            throw 'Hosted transaction did not stop at the destination fence.'
        }
        $fragment = Join-Path $evidence 'hosted-retirement.sql'
        & ./scripts/New-A354HostedRetirement.ps1 $HostedGuardProbeArchive $fragment | Out-Null
        $log = Join-Path $evidence 'hosted-mismatch.log'
        $probeFile = Join-Path $evidence 'hosted-concurrent-probe.sql'
        $fragmentLines = [IO.File]::ReadAllLines($fragment)
        $probeLines = foreach ($line in $fragmentLines) {
            $line
            if ($line.StartsWith('LOCK TABLE ', [StringComparison]::Ordinal)) { 'SELECT pg_sleep(8);' }
        }
        [IO.File]::WriteAllLines($probeFile, @('BEGIN;') + $probeLines, [Text.UTF8Encoding]::new($false))
        $arguments = '-X -w -At -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -d "{0} application_name=a354_hosted_probe" -f "{1}"' -f $connection,$probeFile
        $holder = Start-Process "$bin/psql.exe" -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardError $log -RedirectStandardOutput (Join-Path $evidence 'hosted-probe.stdout')
        try {
            $locked = $false
            for ($i = 0; $i -lt 30 -and !$holder.HasExited; $i++) {
                $ready = & "$bin/psql.exe" -X -w -At -d $connection -c "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='a354_hosted_probe' AND wait_event='PgSleep')"
                if ($LASTEXITCODE -eq 0 -and $ready -ceq 't') { $locked = $true; break }
                Start-Sleep -Milliseconds 100
            }
            if (!$locked) { throw 'Hosted probe did not reach the lock window.' }
            Invoke-LocalStage 'hosted-concurrent-rejection' @('-f', (Join-Path $PSScriptRoot 'concurrency-writer.sql'))
            if (!$holder.WaitForExit(15000) -or $holder.ExitCode -ne 3 -or
                !(Select-String -LiteralPath $log -Pattern 'ERROR:\s+P3541' -Quiet) -or
                !(Select-String -LiteralPath $log -Pattern '"projection":\s*1' -Quiet)) {
                throw 'Hosted comparison did not reject the synthetic catalog as expected.'
            }
        } finally {
            if (!$holder.HasExited) { $holder.Kill(); $holder.WaitForExit() }
            $holder.Dispose()
        }
        Invoke-LocalStage 'hosted-mismatch-preservation' @('-c', 'SET search_path=pg_catalog', '-c', 'SELECT a320_fixture.guard_perimeter()')
        $attempt.state = 'COMPLETED'
        return
    }
    if ($ClosureProbesOnly) {
        Invoke-LocalStage 'signature-substitution' @('-f', (Join-Path $PSScriptRoot 'signature-probe.sql'))
        $holderSql = Join-Path $PSScriptRoot 'concurrency-holder.sql'
        $arguments = '-X -w -At -v ON_ERROR_STOP=1 -d "{0} application_name=a353_guard_holder" -f "{1}"' -f $connection,$holderSql
        $holder = Start-Process "$bin/psql.exe" -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $evidence 'concurrency-holder.stdout') -RedirectStandardError (Join-Path $evidence 'concurrency-holder.stderr')
        try {
            $locked = $false
            for ($i = 0; $i -lt 30 -and !$holder.HasExited; $i++) {
                $ready = & "$bin/psql.exe" -X -w -At -d $connection -c "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE application_name='a353_guard_holder' AND wait_event='PgSleep')"
                if ($LASTEXITCODE -eq 0 -and $ready -ceq 't') { $locked = $true; break }
                Start-Sleep -Milliseconds 100
            }
            if (!$locked) { throw 'Concurrent guard-holder did not reach its lock window.' }
            Invoke-LocalStage 'concurrency-rejection' @('-f', (Join-Path $PSScriptRoot 'concurrency-writer.sql'))
            if (!$holder.WaitForExit(15000) -or $holder.ExitCode -ne 0) { throw 'Guard-holder failed.' }
            Invoke-LocalStage 'concurrency-preservation' @('-c', 'SET search_path=pg_catalog', '-c', 'SELECT a320_fixture.guard_perimeter()', '-c', 'SELECT 1 / CASE WHEN EXISTS (TABLE a320_fixture.protected_state EXCEPT TABLE a320_fixture.original_protected_state) THEN 0 ELSE 1 END')
        } finally {
            if (!$holder.HasExited) { $holder.Kill(); $holder.WaitForExit() }
            $holder.Dispose()
        }
        $attempt.state = 'COMPLETED'
        return
    }
    if ($AtomicA354) {
        $bodies = Join-Path $evidence 'bodies'
        & ./scripts/New-A354TransactionBodies.ps1 $bodies | Out-Null
        $atomic = Join-Path $evidence 'atomic.sql'
        $sql = [Collections.Generic.List[string]]::new()
        $sql.Add('BEGIN;')
        $faults = [ordered]@{}
        foreach ($path in @('retirement.sql','baseline','notifications','categories','verify.sql')) {
            if ($path -eq 'baseline') {
                $sql.Add('SET LOCAL search_path TO public, extensions;')
                $faults.after_retirement = $sql.ToArray()
                $body = [IO.File]::ReadAllText((Join-Path $bodies 'baseline.body.sql'))
                $boundary = $body.IndexOf('-- 0031_', [StringComparison]::Ordinal)
                if ($boundary -lt 0) { throw 'Missing migration checkpoint.' }
                $faults.during_baseline = $sql.ToArray() + $body.Substring(0,$boundary)
                $sql.Add($body)
            } elseif ($path -eq 'notifications') {
                $sql.Add([IO.File]::ReadAllText((Join-Path $bodies 'notifications.body.sql')))
            } else {
                $inputPath = if ($path -eq 'categories') { 'deployment/housemate/categories-only.sql' } else { Join-Path $PSScriptRoot $path }
                $lines = [IO.File]::ReadAllLines((Resolve-Path -LiteralPath $inputPath))
                if (@($lines -ceq 'BEGIN;').Count -ne 1 -or @($lines -ceq 'COMMIT;').Count -ne 1) {
                    throw 'Unexpected local wrapper layout.'
                }
                $body = ($lines | Where-Object { $_ -cnotin 'BEGIN;','COMMIT;' }) -join "`n"
                if ($A354ContinuityProbe -and $path -eq 'retirement.sql') {
                    $marker = "SELECT a320_fixture.guard_perimeter();`nSELECT a320_fixture.retire_housemate();"
                    if (!$body.Contains($marker)) { throw 'Missing fixture retirement checkpoint.' }
                    $capture = @(
                        '\set personal_id 10000000-0000-4000-8000-000000000001'
                        '\set profile_id 20000000-0000-4000-8000-000000000001'
                        '\set auth_id 00000000-0000-4000-8000-000000000101'
                        [IO.File]::ReadAllText((Join-Path $repo 'scripts/a354-personal-digest.psql'))
                        '\set prior_digest :capture_sha256'
                        [IO.File]::ReadAllText((Join-Path $repo 'scripts/a354-capture-locked.sql'))
                    ) -join "`n"
                    $body = $body.Replace($marker, $capture + "`n" + $marker)
                } elseif ($A354ContinuityProbe -and $path -eq 'verify.sql') {
                    $body = [IO.File]::ReadAllText((Join-Path $repo 'scripts/a354-restore-locked.sql')) + "`n" +
                        (($body -split '\r?\n' | Where-Object { $_ -cnotmatch '^INSERT INTO public\.tb_' }) -join "`n")
                    $body += "`n" + [IO.File]::ReadAllText((Join-Path $repo 'scripts/a354-personal-digest.psql'))
                    $body += "`nSELECT 1 / CASE WHEN :'capture_sha256'=:'prior_digest' THEN 1 ELSE 0 END;"
                    $body += "`n\echo A354_FIXTURE_PRESERVATION_DIGEST :prior_digest"
                }
                $sql.Add($body)
            }
        }
        $faults.before_commit = $sql.ToArray()
        if ($A354ContinuityProbe) { $faults.Clear() }
        foreach ($fault in $faults.GetEnumerator()) {
            $faultFile = Join-Path $evidence ($fault.Key + '.sql')
            $faultLog = Join-Path $evidence ($fault.Key + '.log')
            [IO.File]::WriteAllLines($faultFile, [string[]]($fault.Value + @(
                '\set VERBOSITY sqlstate',
                'DO $$ BEGIN RAISE EXCEPTION USING ERRCODE=''P3540''; END $$;'
            )), [Text.UTF8Encoding]::new($false))
            $ErrorActionPreference = 'Continue'
            & "$bin/psql.exe" -X -w -At -v ON_ERROR_STOP=1 -d $connection -f $faultFile *> $faultLog
            $ErrorActionPreference = 'Stop'
            if ($LASTEXITCODE -ne 3 -or !(Select-String -LiteralPath $faultLog -SimpleMatch 'P3540' -Quiet)) {
                throw "Fault injection did not reach $($fault.Key)."
            }
            Invoke-LocalStage ("rollback-" + $fault.Key) @('-c', 'SELECT a320_fixture.guard_perimeter()')
        }
        $sql.Add('COMMIT;')
        [IO.File]::WriteAllLines($atomic,$sql,[Text.UTF8Encoding]::new($false))
        Invoke-LocalStage 'atomic-rebuild' @('-f', $atomic)
        if ($A354ContinuityProbe) {
            $digestLine = Select-String -LiteralPath (Join-Path $evidence 'atomic-rebuild.log') -Pattern '^A354_FIXTURE_PRESERVATION_DIGEST ([0-9a-f]{64})$'
            $digest = $digestLine.Matches[0].Groups[1].Value
            Invoke-LocalStage 'continuity-post-commit' @(
                '-v', 'personal_id=10000000-0000-4000-8000-000000000001',
                '-v', 'profile_id=20000000-0000-4000-8000-000000000001',
                '-v', 'auth_id=00000000-0000-4000-8000-000000000101',
                '-v', "expected_digest=$digest", '-f', 'scripts/a354-post-commit.psql'
            )
        }
        Invoke-LocalStage 'enum-order' @('-c', @"
DO `$`$
BEGIN
    IF enum_range(NULL::public.agent_category_draft_status)::text IS DISTINCT FROM
        '{AWAITING_CATEGORY,AWAITING_OPERATION,AWAITING_DETAILS}' OR
       enum_range(NULL::public.pending_proposal_status)::text IS DISTINCT FROM
        '{AWAITING_CONFIRMATION,COMPLETED,REJECTED}' THEN
        RAISE EXCEPTION 'Derived enum order differs from the original baseline';
    END IF;
END
`$`$;
"@)
    } else {
        Invoke-LocalStage 'retirement' @('-f', (Join-Path $PSScriptRoot 'retirement.sql'))
        Invoke-LocalStage 'baseline' @('-f', $baseline)
        Invoke-LocalStage '0065' @('-f', 'database/migrations/0065_reconcile_notification_privileges.sql')
        Invoke-LocalStage 'categories' @('-f', 'deployment/housemate/categories-only.sql')
        Invoke-LocalStage 'personal-and-invariants' @('-f', (Join-Path $PSScriptRoot 'verify.sql'))
    }
    Invoke-LocalStage 'expense-create' @('-f', 'tests/phase-2-expense-create.sql')
    Invoke-LocalStage 'income-create' @('-f', 'tests/phase-2-income-create.sql')
    foreach ($suite in @('receipt','whatsapp-admission-barrier','whatsapp-event-receipts','whatsapp-linking','whatsapp-authorization','whatsapp-household-selection','whatsapp-membership-lock')) {
        Invoke-LocalStage $suite @('-f', "tests/phase-4-$suite.sql")
    }
    $attempt.state = 'COMPLETED'
} catch {
    $attempt.state = 'FAILED_DISPOSABLE'
    throw
} finally {
    Pop-Location
    if ($server -and !$server.HasExited) {
        & "$bin/pg_ctl.exe" -D $data -m fast -w -t 15 stop *> (Join-Path $evidence 'shutdown.log')
    }
    $attempt.clusterRemoved = $false
    if ((!$server -or $server.WaitForExit(5000)) -and (Test-Path -LiteralPath $data)) {
        $actual = Get-Item -LiteralPath $data
        if ($actual.FullName -ieq (Join-Path (Join-Path $root $name) 'data') -and !($actual.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            Remove-Item -LiteralPath $actual.FullName -Recurse -Force
            $attempt.clusterRemoved = !(Test-Path -LiteralPath $data)
        }
    }
    if (!$attempt.clusterRemoved) { $attempt.state = 'INDETERMINATE' }
    $attempt | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidence 'status.json') -Encoding UTF8
    Write-Output "A353_EVIDENCE=$evidence STATE=$($attempt.state) CLUSTER_REMOVED=$($attempt.clusterRemoved)"
    if ($ClosureProbesOnly -and !$attempt.clusterRemoved) { throw 'Probe cluster cleanup unconfirmed.' }
}
if ($attempt.state -ne 'COMPLETED') { exit 1 }

param([Parameter(Mandatory)][string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$baselineId = '20261123000100'
$auditParent = [IO.Path]::GetTempPath()
$runner = Join-Path $repo 'scripts/run-housemate-rebuild-rehearsal.ps1'
$result = @(& $runner -A321 -GenerateOnly -EvidenceParent $auditParent)
$marker = @($result | Where-Object { $_ -like 'A320_EVIDENCE=*' })
if ($marker.Count -ne 1) { throw 'Expected one A3.21 generation directory.' }
$generated = $marker[0].Substring('A320_EVIDENCE='.Length)
$sources = Get-Content -LiteralPath (Join-Path $generated 'bootstrap-manifest.json') -Raw | ConvertFrom-Json
$variant = Get-Content -LiteralPath (Join-Path $generated 'a321-rehearsal-manifest.json') -Raw | ConvertFrom-Json
if ($sources.migrations.Count -ne 62 -or
    $sources.bootstrapSha256 -ine 'A3A3C85D44E0733BEA55B917FCC13D7EC12876D4E935F24E9EA12CB2C0530C4A' -or
    $variant.candidateSha256 -ine 'EAC321DEB203D148106D2C69EBFFAE13BC4A645084FF3BA2F445047EDE3A3224' -or
    $variant.variant0030Sha256 -ine '94366994D5CC2FA242C969581CF37D69466CE2175401EFD2DBF8A58B6541794F' -or
    $variant.ownerMigrationSha256 -ine '41D88430A7C5BFB4675F1064F9D2893F9B8AE4391C2C1C12EB40A4F7B050E42B') {
    throw 'The generated inputs differ from the approved A3.21 rehearsal.'
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

$migrations = @($sources.migrations) + @([pscustomobject]@{
    file = $variant.ownerMigration
    sha256 = $variant.ownerMigrationSha256
})
$sql = [Text.StringBuilder]::new()
$line = 1
$included = foreach ($migration in $migrations) {
    $relative = 'database/migrations/' + $migration.file
    $path = Join-Path $repo $relative
    $sourceHash = Get-Sha256 $path
    if ($sourceHash -ine $migration.sha256) { throw "Source hash mismatch: $relative" }

    $mode = 'original'
    $applied = $path
    $appliedHash = $sourceHash
    if ($migration.file -like '0030_*') {
        $mode = 'A3.21 empty-state guard'
        $applied = Join-Path $generated '0030-rehearsal-variant.sql'
        $appliedHash = Get-Sha256 $applied
        if ($appliedHash -ine $variant.variant0030Sha256) { throw '0030 variant hash mismatch.' }
    }
    $body = [IO.File]::ReadAllText($applied, $utf8)
    if (!$body.Trim() -or $body -match '(?m)^\s*\\') { throw "Expected standalone SQL: $relative" }
    [void]$sql.Append("-- $($migration.file) [$mode]`n")
    [void]$sql.Append($body).Append("`n")
    $nextLine = $line + 2 + [regex]::Matches($body, "`n").Count
    [ordered]@{
        source = $relative
        sourceSha256 = $sourceHash
        appliedSha256 = $appliedHash
        mode = $mode
        firstSqlLine = $line + 1
        lastSqlLine = $nextLine - 1
    }
    $line = $nextLine
}

$seed1 = 'database/seeds/0001_initial_seed.sql'
$seed2 = 'database/seeds/0002_categories_hierarchical.sql'
$seedManifest = 'docs/architecture/a3-18-8-category-seeds.v1.json'
$legacy = [IO.File]::ReadAllText((Join-Path $repo $seed1), $utf8)
$categoryInsert = [regex]::Matches($legacy, '(?ms)^INSERT INTO public\.tb_categories\s*\(.*?;')
if ($categoryInsert.Count -ne 1) { throw 'Expected one standalone categories INSERT in the initial seed.' }
$seedSql = $categoryInsert[0].Value + "`n" + [IO.File]::ReadAllText((Join-Path $repo $seed2), $utf8)

# Never overwrite a sealed package. Regenerate to a new directory and compare.
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Output directory already exists.' }
$track = New-Item -ItemType Directory -Path (Join-Path $OutputDirectory 'supabase/migrations') -Force
$seal = "$baselineId" + '_housemate_clean_baseline.sql'
$baseline = Join-Path $track.FullName $seal
$seed = Join-Path $OutputDirectory 'categories-only.sql'
[IO.File]::WriteAllText($baseline, $sql.ToString(), $utf8)
[IO.File]::WriteAllText($seed, $seedSql, $utf8)
$manifest = [ordered]@{
    projectRef = 'ikrnstbdpthdejiqrzoz'
    status = 'local candidate'
    baselineId = $baselineId
    baseline = 'supabase/migrations/' + $seal
    baselineSha256 = Get-Sha256 $baseline
    included = @($included)
    excluded = @(
        [ordered]@{
            source = 'database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql'
            sha256 = Get-Sha256 (Join-Path $repo 'database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql')
            reason = 'Excluded by A3.22'
        }
    )
    variantGuard = 'tests/fixtures/a3-21/0030-empty-path.sql'
    variantGuardSha256 = Get-Sha256 (Join-Path $repo 'tests/fixtures/a3-21/0030-empty-path.sql')
    categories = [ordered]@{
        artifact = 'categories-only.sql'
        sha256 = Get-Sha256 $seed
        inputs = @(
            foreach ($path in $seed1, $seed2, $seedManifest) {
                [ordered]@{ source = $path; sha256 = Get-Sha256 (Join-Path $repo $path) }
            }
        )
    }
}
[IO.File]::WriteAllText((Join-Path $OutputDirectory 'manifest.json'), ($manifest | ConvertTo-Json -Depth 7), $utf8)
Write-Output "A323_BASELINE=$baseline"

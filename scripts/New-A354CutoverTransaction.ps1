param(
    [Parameter(Mandatory)][string]$CatalogArchive,
    [Parameter(Mandatory)][string]$OutputDirectory
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$utf8 = [Text.UTF8Encoding]::new($false)
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Choose an unused output directory.' }
& (Join-Path $PSScriptRoot 'New-A354TransactionBodies.ps1') $OutputDirectory | Out-Null
$guard = Join-Path $OutputDirectory 'guard-retirement.sql'
& (Join-Path $PSScriptRoot 'New-A354HostedRetirement.ps1') $CatalogArchive $guard | Out-Null
$categories = Join-Path $repo 'deployment/housemate/categories-only.sql'
if ((Get-FileHash -LiteralPath $categories).Hash -cne 'C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B') {
    throw 'Category seed seal mismatch.'
}
$seed = [IO.File]::ReadAllLines($categories)
if (@($seed -ceq 'BEGIN;').Count -ne 1 -or @($seed -ceq 'COMMIT;').Count -ne 1) { throw 'Category wrapper changed.' }
$fragment = [IO.File]::ReadAllText($guard)
$marker = 'ALTER PUBLICATION supabase_realtime DROP TABLE public.tb_notifications;'
$position = $fragment.IndexOf($marker, [StringComparison]::Ordinal)
if ($position -lt 0 -or $position -ne $fragment.LastIndexOf($marker, [StringComparison]::Ordinal)) {
    throw 'Retirement boundary missing or ambiguous.'
}
$baseline = Join-Path $OutputDirectory 'baseline.body.sql'
$notifications = Join-Path $OutputDirectory 'notifications.body.sql'
$capture = Join-Path $PSScriptRoot 'a354-capture-locked.sql'
$restore = Join-Path $PSScriptRoot 'a354-restore-locked.sql'
$scriptParts = @(
    '\set ON_ERROR_STOP on'
    '\set VERBOSITY verbose'
    'SELECT 1 AS a354_session_probe \gset'
    '\echo A354_SESSION_OPEN'
    'SELECT :''HOST'' = ''aws-0-us-east-1.pooler.supabase.com'' AND :''PORT'' = ''5432'' AND :''USER'' = ''postgres.ikrnstbdpthdejiqrzoz'' AND current_database() = ''postgres'' AND current_user = ''postgres'' AND session_user = ''postgres'' AND inet_server_port() = 5432 AND NOT pg_is_in_recovery() AND current_setting(''server_version_num'')::int BETWEEN 170000 AND 179999 AS a354_target_ok \gset'
    '\if :a354_target_ok'
    'BEGIN;'
    '\echo A354_BEGIN_CONFIRMED'
    'SET LOCAL row_security TO off;'
    $fragment.Substring(0,$position)
    '\echo A354_GUARD_AND_LOCKS_VERIFIED'
    [IO.File]::ReadAllText($capture)
    '\echo A354_CONTINUITY_CAPTURED'
    $fragment.Substring($position)
    '\echo A354_RETIREMENT_COMPLETE'
    [IO.File]::ReadAllText($baseline)
    '\echo A354_BASELINE_COMPLETE'
    [IO.File]::ReadAllText($notifications)
    '\echo A354_0065_COMPLETE'
    (($seed | Where-Object { $_ -cnotin 'BEGIN;','COMMIT;' }) -join "`n")
    '\echo A354_CATEGORIES_COMPLETE'
    [IO.File]::ReadAllText($restore)
    '\echo A354_VALIDATED_BEFORE_COMMIT'
    '\echo A354_COMMIT_REQUESTED'
    'COMMIT;'
    '\echo A354_COMMIT_ACKNOWLEDGED'
    '\else'
    'DO $$ BEGIN RAISE EXCEPTION ''A354 destination mismatch'' USING ERRCODE=''P3544''; END $$;'
    '\endif'
)
$out = Join-Path $OutputDirectory 'transaction.psql'
[IO.File]::WriteAllLines($out, [string[]]$scriptParts, $utf8)
Get-FileHash -LiteralPath $out

param([Parameter(Mandatory=$true)][string]$NodeExecutable, [switch]$FailureProbe, [switch]$StrictTlsProbe, [switch]$RemotePreflight, [switch]$ReconciliationProbe, [switch]$SelectiveProbe, [switch]$SelectiveFailureProbe, [switch]$NamespaceProbe, [switch]$OidReadProbe, [switch]$CursorOidProbe, [switch]$CategoryStructureProbe, [switch]$LockFirstProbe, [switch]$IntegralNamespaceProbe)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (@($FailureProbe, $StrictTlsProbe, $RemotePreflight, $ReconciliationProbe, $SelectiveProbe, $SelectiveFailureProbe, $NamespaceProbe, $OidReadProbe, $CursorOidProbe, $CategoryStructureProbe, $LockFirstProbe, $IntegralNamespaceProbe).Where({ $_.IsPresent }).Count -gt 1) { throw 'Select only one probe.' }

if (-not [IO.Path]::IsPathRooted($NodeExecutable) -or
    [IO.Path]::GetFileName($NodeExecutable) -ine 'node.exe' -or
    -not (Test-Path -LiteralPath $NodeExecutable -PathType Leaf)) {
  throw 'Provide the absolute path to node.exe.'
}
Add-Type -Path (Join-Path $PSScriptRoot 'sql-test-job-supervisor.cs')
Remove-Item Env:NODE_OPTIONS, Env:NODE_PATH -ErrorAction SilentlyContinue
$repo = Split-Path -Parent $PSScriptRoot
$root = [HouseMateAi.SqlTest.Supervisor]::CreateOwnedTempRoot()
try {
  $workerArguments = 'tests/personal-continuity.cjs --worker'
  if ($FailureProbe) { $workerArguments = 'tests/personal-continuity.cjs --failure-probe' }
  if ($StrictTlsProbe) { $workerArguments = 'tests/postgres-strict-tls.cjs' }
  if ($RemotePreflight) { $workerArguments = 'scripts/personal-remote-preflight.cjs --remote-preflight' }
  if ($ReconciliationProbe -or $SelectiveProbe -or $SelectiveFailureProbe -or $NamespaceProbe -or $OidReadProbe -or $CursorOidProbe -or $CategoryStructureProbe -or $LockFirstProbe -or $IntegralNamespaceProbe) {
    Get-ChildItem Env: | Where-Object Name -Match '^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)' |
      ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) }
    $workerArguments = 'tests/personal-reconciliation-queries.cjs'
    if ($SelectiveProbe) { $workerArguments = 'tests/personal-selective-readonly.cjs' }
    if ($SelectiveFailureProbe) { $workerArguments = 'tests/personal-selective-readonly.cjs --fail-after-cluster-start' }
    if ($NamespaceProbe) { $workerArguments = 'tests/personal-namespace-lock.cjs' }
    if ($OidReadProbe) { $workerArguments = 'tests/personal-oid-read.cjs' }
    if ($CursorOidProbe) { $workerArguments = 'tests/personal-cursor-oid.cjs' }
    if ($CategoryStructureProbe) { $workerArguments = 'tests/personal-category-structure.cjs' }
    if ($LockFirstProbe) { $workerArguments = 'tests/personal-lock-first.cjs' }
    if ($IntegralNamespaceProbe) { $workerArguments = 'tests/personal-integral-namespace.cjs' }
  }
  $result = [HouseMateAi.SqlTest.Supervisor]::Run(
    $NodeExecutable, $workerArguments, $repo, $root,
    180000, 5000, 15000, $false
  )
  if (-not ($result.JobEmptyConfirmed -and $result.CleanupSafe) -or
      -not [HouseMateAi.SqlTest.Supervisor]::TryDeleteOwnedRoot($root, $result.CleanupSafe, $result.TerminalClose) -or
      (Test-Path -LiteralPath $root)) {
    throw 'Could not confirm safe cleanup.'
  }
  Write-Output 'CONTINUITY_CLEANUP job_empty=true root_removed=true'
  exit $result.ExitCode
} catch {
  [Console]::Error.WriteLine("Cleanup not confirmed for root $root : $($_.Exception.Message)")
  exit 1
}

param([Parameter(Mandatory = $true)][string]$NodeExecutable)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (-not [IO.Path]::IsPathRooted($NodeExecutable) -or
    [IO.Path]::GetFileName($NodeExecutable) -ine 'node.exe' -or
    -not (Test-Path -LiteralPath $NodeExecutable -PathType Leaf)) {
  throw 'Provide the absolute path to node.exe.'
}

$repo = Split-Path -Parent $PSScriptRoot
Add-Type -Path (Join-Path $repo 'scripts/sql-test-job-supervisor.cs')
Remove-Item Env:NODE_OPTIONS, Env:NODE_PATH -ErrorAction SilentlyContinue
Get-ChildItem Env: | Where-Object Name -Match '^(PG|SUPABASE|VERCEL|DATABASE_URL$|POSTGRES|NEXT_PUBLIC_SUPABASE)' |
  ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) }
$root = [HouseMateAi.SqlTest.Supervisor]::CreateOwnedTempRoot()
try {
  $result = [HouseMateAi.SqlTest.Supervisor]::Run(
    $NodeExecutable, 'tests/personal-persistent-views.cjs', $repo, $root,
    240000, 5000, 15000, $false
  )
  if (-not ($result.JobEmptyConfirmed -and $result.CleanupSafe) -or
      -not [HouseMateAi.SqlTest.Supervisor]::TryDeleteOwnedRoot($root, $result.CleanupSafe, $result.TerminalClose) -or
      (Test-Path -LiteralPath $root)) {
    throw 'Could not confirm safe cleanup.'
  }
  Write-Output 'CONTINUITY_CLEANUP job_empty=true root_removed=true'
  exit $result.ExitCode
} catch {
  [Console]::Error.WriteLine("Cleanup not confirmed for root $root because $($_.Exception.Message)")
  exit 1
}

[CmdletBinding()]
param(
  [string]$NodeExecutable,
  [ValidateSet('suite', 'reference')]
  [string]$WorkerMode = 'suite',
  [ValidateSet('none', 'success', 'capture-failure')]
  [string]$WorkerProbe = 'none',
  [switch]$SelfTest,
  [switch]$CrashProbe,
  [string]$CrashProbeStatus,
  [switch]$SignalProbe,
  [string]$SignalProbeMode,
  [int]$SignalTimeoutMilliseconds = 30000,
  [int]$SignalGracefulMilliseconds = 1000,
  [int]$SignalTerminationMilliseconds = 5000,
  [switch]$SignalProbeChild,
  [switch]$IgnoreCtrlBreak
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$nativeSource = Join-Path $PSScriptRoot 'sql-test-job-supervisor.cs'
$powershellPath = Join-Path $PSHOME 'powershell.exe'

if ($SignalProbeChild) {
  [Console]::WriteLine('[sql-supervisor-test] signal-child-before-add-type')
}
try {
  Add-Type -Path $nativeSource -ErrorAction Stop
} catch {
  [Console]::Error.WriteLine('[sql-supervisor] Native helper compilation failed: ' + $_.Exception.Message)
  exit 1
}

if ($SignalProbeChild) {
  [Console]::WriteLine('[sql-supervisor-test] signal-child-after-add-type')
  [HouseMateAi.SqlTest.Supervisor]::RunSignalProbeChild([bool]$IgnoreCtrlBreak)
  exit 0
}

if ($SelfTest) {
  try {
    [HouseMateAi.SqlTest.Supervisor]::RunSelfTests($PSCommandPath, $powershellPath)
    exit 0
  } catch {
    [Console]::Error.WriteLine('[sql-supervisor-test] FAIL: ' + $_.Exception.ToString())
    exit 1
  }
}

if ($SignalProbe) {
  $probeRoot = $null
  try {
    $probeRoot = [HouseMateAi.SqlTest.Supervisor]::CreateOwnedTempRoot()
    [Console]::WriteLine('[sql-supervisor-test] signal-probe-root=' + $probeRoot)
    $result = [HouseMateAi.SqlTest.Supervisor]::RunSignalProbe(
      $PSCommandPath,
      $powershellPath,
      $probeRoot,
      [bool]($SignalProbeMode -eq 'ignore'),
      $SignalTimeoutMilliseconds,
      $SignalGracefulMilliseconds,
      $SignalTerminationMilliseconds
    )
    [Console]::WriteLine('[sql-supervisor-test] signal-probe-result detail=' + $result.Detail +
      ' job_empty=' + $result.JobEmptyConfirmed + ' cleanup_safe=' + $result.CleanupSafe +
      ' forced=' + $result.Forced + ' exit_code=' + $result.ExitCode)
    if ($result.CleanupSafe) {
      $removed = [HouseMateAi.SqlTest.Supervisor]::TryDeleteOwnedRoot(
        $probeRoot,
        $result.CleanupSafe,
        $result.TerminalClose
      )
      if (-not $removed) {
        throw 'The signal probe could not remove its root after confirming an empty Job.'
      }
      [Console]::WriteLine('[sql-supervisor-test] signal-probe-root-removed job_empty_confirmed=true')
    } else {
      [Console]::Error.WriteLine('[sql-supervisor-test] signal-probe-root-retained path=' + $probeRoot)
    }
    exit [int]$result.ExitCode
  } catch {
    [Console]::Error.WriteLine('[sql-supervisor-test] signal probe failed: ' + $_.Exception.Message)
    exit 1
  }
}

if ($CrashProbe) {
  if ([string]::IsNullOrWhiteSpace($CrashProbeStatus)) {
    [Console]::Error.WriteLine('[sql-supervisor-test] Crash probe status path is required.')
    exit 2
  }
  try {
    [HouseMateAi.SqlTest.Supervisor]::CrashProbe($CrashProbeStatus)
    exit 1
  } catch {
    [Console]::Error.WriteLine('[sql-supervisor-test] Crash probe failed: ' + $_.Exception.Message)
    exit 1
  }
}

$temporaryRoot = $null
$launchAttempted = $false
$exitCode = 1
try {
  if (-not (Test-Path -LiteralPath $powershellPath -PathType Leaf)) {
    throw 'Windows PowerShell 5.1 executable was not found.'
  }

  if ([string]::IsNullOrWhiteSpace($NodeExecutable) -or
      -not [IO.Path]::IsPathRooted($NodeExecutable) -or
      -not [string]::Equals([IO.Path]::GetFileName($NodeExecutable), 'node.exe', [StringComparison]::OrdinalIgnoreCase) -or
      -not (Test-Path -LiteralPath $NodeExecutable -PathType Leaf)) {
    throw 'The launcher must provide its absolute node.exe path.'
  }

  if ($WorkerProbe -ne 'none' -and $WorkerMode -ne 'reference') {
    throw 'Worker probes require reference mode.'
  }
  if ($WorkerMode -eq 'reference') {
    # Keep managed supervisor logs off the worker's JSON stream.
    # CreateProcessW still inherits duplicates of the original Win32 handles.
    [Console]::SetOut([Console]::Error)
  }
  $temporaryRoot = [HouseMateAi.SqlTest.Supervisor]::CreateOwnedTempRoot()
  [Console]::WriteLine('[sql-supervisor] temp-root=' + $temporaryRoot)
  # Worker stdin is NUL. The launcher signal pipe belongs to this supervisor.
  $workerArguments = 'scripts/run-sql-tests.cjs --supervised-worker'
  if ($WorkerMode -eq 'reference') {
    $workerArguments += ' --reference-catalog-through-0062'
  }
  switch ($WorkerProbe) {
    'success' { $workerArguments += ' --supervisor-probe-ok' }
    'capture-failure' { $workerArguments += ' --supervisor-probe-fail' }
  }
  $env:HOUSEMATE_SQL_TEST_MODE = $WorkerMode
  $env:HOUSEMATE_SQL_TEST_PROBE = $WorkerProbe
  $launchAttempted = $true

  $result = [HouseMateAi.SqlTest.Supervisor]::Run(
    $NodeExecutable,
    $workerArguments,
    $repositoryRoot,
    $temporaryRoot,
    1800000,
    15000,
    15000,
    $true
  )
  $exitCode = [int]$result.ExitCode

  if ($result.CleanupSafe) {
    $removed = [HouseMateAi.SqlTest.Supervisor]::TryDeleteOwnedRoot(
      $temporaryRoot,
      $result.CleanupSafe,
      $result.TerminalClose
    )
    if (-not $removed) {
      throw 'The supervisor could not confirm removal of its temporary root.'
    }
    [Console]::WriteLine('[sql-supervisor] temp-root-removed')
  } else {
    [Console]::Error.WriteLine('[sql-supervisor] temp-root-retained path=' + $temporaryRoot)
    if ($exitCode -eq 0) { $exitCode = 1 }
  }
} catch {
  [Console]::Error.WriteLine('[sql-supervisor] FAIL: ' + $_.Exception.Message)
  if ($temporaryRoot -and -not $launchAttempted) {
    try {
      $removed = [HouseMateAi.SqlTest.Supervisor]::TryDeleteOwnedRoot($temporaryRoot, $true, $false)
      if ($removed) {
        [Console]::WriteLine('[sql-supervisor] temp-root-removed-before-launch')
      } else {
        [Console]::Error.WriteLine('[sql-supervisor] temp-root-retained path=' + $temporaryRoot)
      }
    } catch {
      [Console]::Error.WriteLine('[sql-supervisor] pre-launch cleanup failed; root retained path=' + $temporaryRoot)
    }
  } elseif ($temporaryRoot) {
    [Console]::Error.WriteLine('[sql-supervisor] launch outcome uncertain; temp-root-retained path=' + $temporaryRoot)
  }
  if ($exitCode -eq 0) { $exitCode = 1 }
}

exit $exitCode

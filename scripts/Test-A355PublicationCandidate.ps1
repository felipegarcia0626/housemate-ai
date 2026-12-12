[CmdletBinding()]
param([ValidatePattern('^[a-f0-9]{40}$')][string]$GroupedHead)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot
$head = '1962ccff2b16474a5aac8992c22293cf0f434953'
$candidate = @('modules/whatsapp/whatsapp-event.repository.ts', 'modules/whatsapp/whatsapp.service.ts',
    'tests/phase-4-whatsapp-functional.cjs')
if ($GroupedHead) { $head = $GroupedHead; $candidate = @() }
if ((& git -C $repo rev-parse HEAD) -cne $head) { throw 'Candidate base has changed.' }
& git -C $repo diff --cached --quiet
if ($LASTEXITCODE -ne 0) { throw 'Git index is not empty.' }
$root = Join-Path $env:LOCALAPPDATA ('HouseMateBackups/A355-candidate-' + [guid]::NewGuid().ToString('N'))
$snapshot = Join-Path $root 'checkout'
$null = New-Item -ItemType Directory -Path $snapshot -Force
$archive = Join-Path $root 'head.tar'
& git -C $repo archive --format=tar "--output=$archive" $head
if ($LASTEXITCODE) { throw 'HEAD archive failed.' }
& tar.exe -xf $archive -C $snapshot
if ($LASTEXITCODE) { throw 'HEAD extraction failed.' }
$fileHashes = [ordered]@{}
foreach ($file in $candidate) {
    $source = Join-Path $repo $file
    Copy-Item -LiteralPath $source -Destination (Join-Path $snapshot $file)
    $fileHashes[$file] = (Get-FileHash -LiteralPath (Join-Path $snapshot $file)).Hash
    if ($fileHashes[$file] -cne (Get-FileHash -LiteralPath $source).Hash) { throw 'Candidate changed during copy.' }
}
$lockfile = 'package-lock.json'
$snapshotLock = [IO.File]::ReadAllText((Join-Path $snapshot $lockfile)).Replace("`r`n","`n")
$checkoutLock = [IO.File]::ReadAllText((Join-Path $repo $lockfile)).Replace("`r`n","`n")
if ($snapshotLock -cne $checkoutLock) {
    throw 'Installed dependencies cannot be reused with a divergent lockfile.'
}
if (Get-ChildItem -LiteralPath $snapshot -Force -File | Where-Object { $_.Name -like '.env*' -and $_.Name -ne '.env.example' }) {
    throw 'Unexpected environment file in HEAD.'
}
& robocopy.exe (Join-Path $repo 'node_modules') (Join-Path $snapshot 'node_modules') /E /XJ /R:0 /W:0 /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw 'Dependency copy failed.' }
$preload = Join-Path $root 'loopback-only.cjs'
@'
const net = require('node:net');
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const values = Array.isArray(args[0]) ? args[0] : args;
  const first = values[0];
  const host = typeof first === 'object' && first !== null
    ? (first.path ? null : first.host ?? 'localhost')
    : typeof first === 'string' && !/^\d+$/.test(first) ? null
    : typeof values[1] === 'string' ? values[1] : 'localhost';
  if (host !== null && !['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('A355 validation blocked non-loopback TCP');
  }
  return connect.apply(this, args);
};
'@ | Set-Content -LiteralPath $preload -Encoding Ascii
$networkProbe = Join-Path $root 'verify-loopback-fence.cjs'
@'
try {
  require('node:net').connect(443, 'example.invalid');
  process.exitCode = 1;
} catch (error) {
  if (!error.message.includes('A355 validation blocked')) throw error;
}
'@ | Set-Content -LiteralPath $networkProbe -Encoding Ascii
$saved = @{}
$localEnvironment = @{
    SUPABASE_URL='http://127.0.0.1:1'; NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:1';
    SUPABASE_ANON_KEY='local-fixture'; SUPABASE_SERVICE_ROLE_KEY='local-fixture';
    NEXT_PUBLIC_SUPABASE_ANON_KEY='local-fixture'; SUPABASE_RECEIPTS_BUCKET='fixture'; NEXT_TELEMETRY_DISABLED='1';
    # Node parses backslashes as escapes inside quoted NODE_OPTIONS values.
    NODE_OPTIONS=('--require "' + $preload.Replace('\','/') + '"')
}
$remove = @(Get-ChildItem Env: | Where-Object Name -match '^(?:DATABASE_URL$|DIRECT_URL$|PG|SUPABASE|NEXT_PUBLIC_SUPABASE|OPENAI|WHATSAPP|E2E_|HOUSEMATE_|VERCEL|NODE_OPTIONS$|NODE_PATH$|HTTPS?_PROXY$|ALL_PROXY$)' | ForEach-Object Name)
foreach ($key in $remove + @($localEnvironment.Keys) | Select-Object -Unique) {
    $saved[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
    [Environment]::SetEnvironmentVariable($key,$null,'Process')
}
foreach ($key in $localEnvironment.Keys) { [Environment]::SetEnvironmentVariable($key,$localEnvironment[$key],'Process') }
$checks = [ordered]@{}
function Invoke-Check([string]$Name,[string]$Executable,[string[]]$Options) {
    $ErrorActionPreference = 'Continue'
    & $Executable @Options *> (Join-Path $root "$Name.log")
    $checks[$Name] = $LASTEXITCODE
    Write-Output "$Name=$LASTEXITCODE"
}
Push-Location $snapshot
try {
    Invoke-Check 'network-guard' 'node.exe' @($networkProbe)
    if ($checks['network-guard'] -ne 0) { throw "Network fence was not verified. See $(Join-Path $root 'network-guard.log')." }
    Invoke-Check 'lint' 'npm.cmd' @('run','lint')
    Invoke-Check 'typecheck' 'npm.cmd' @('run','typecheck','--','--incremental','false')
    Invoke-Check 'build' 'npm.cmd' @('run','build')
    foreach ($name in 'phase-4-whatsapp','phase-4-whatsapp-linking-http','phase-4-agent',
        'phase-3-onboarding','phase-3-authenticated-context','phase-3-expense-api','phase-3-income-api',
        'phase-3-category-api','phase-6-notifications-api') {
        Invoke-Check $name 'node.exe' @("tests/$name-functional.cjs")
    }
    $receipt = 'tests/phase-4-receipt-functional.cjs'
    if ($GroupedHead) {
        Invoke-Check 'phase-4-receipt' 'node.exe' @($receipt)
        Invoke-Check 'validation-tooling-contract' 'npm.cmd' @('run','test:validation')
        Invoke-Check 'sql-supervisor-worker-syntax' 'node.exe' @('--check','scripts/run-sql-tests.cjs')
    } else {
        # A3.52's receipt loader fix is test support only for the minimal candidate.
        Copy-Item -LiteralPath (Join-Path $repo $receipt) -Destination (Join-Path $snapshot $receipt)
        Invoke-Check 'phase-4-receipt-with-local-loader' 'node.exe' @($receipt)
    }
} finally {
    Pop-Location
    foreach ($key in $saved.Keys) { [Environment]::SetEnvironmentVariable($key,$saved[$key],'Process') }
    [ordered]@{head=$head;candidate=$fileHashes;checks=$checks} | ConvertTo-Json -Depth 5 |
        Set-Content -LiteralPath (Join-Path $root 'results.json') -Encoding UTF8
    Write-Output "A355_EVIDENCE=$root"
}
if (@($checks.GetEnumerator() | Where-Object { $_.Value -ne 0 -and (!$GroupedHead -or $_.Key -ne 'lint') }).Count) {
    throw 'One or more checks failed. Inspect the corresponding local logs.'
}

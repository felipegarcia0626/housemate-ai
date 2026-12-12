param([Parameter(Mandatory)][string]$CaPath)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
    throw 'Use the original Windows account. No connection attempted.'
}
. (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
$tls = Get-A325TlsConfiguration $CaPath
$uri = $null
$hostName = 'aws-0-us-east-1.pooler.supabase.com'
$login = 'postgres.ikrnstbdpthdejiqrzoz'
if ($tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA' -or
    ![uri]::TryCreate($env:DATABASE_URL,[UriKind]::Absolute,[ref]$uri)) { throw 'CA or URL check failed.' }
$parts = $uri.UserInfo -split ':',2
if ($uri.Scheme -notin 'postgres','postgresql' -or $uri.Host -cne $hostName -or $uri.Port -ne 5432 -or
    $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $parts.Count -ne 2 -or
    $parts[0] -cne $login -or !$parts[1]) { throw 'Unapproved database route.' }

$folder = Join-Path $env:LOCALAPPDATA 'HouseMateBackups/A342-Personal'
$manifestPath = Join-Path $folder 'capture-run.json'
if ((Get-FileHash -LiteralPath $manifestPath).Hash -cne 'D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431') {
    throw 'A342 capture seal mismatch.'
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
Add-Type -AssemblyName System.Security
$rows = @{}
foreach ($section in 'households','profiles','memberships') {
    $file = Join-Path $folder "$section.json.dpapi"
    if ((Get-FileHash -LiteralPath $file).Hash -cne $manifest.files.$section) { throw 'A342 payload seal mismatch.' }
    $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,'CurrentUser')
    try {
        $items = @([Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json)
        if ($items.Count -ne 1) { throw 'A342 record count mismatch.' }
        $rows[$section] = $items[0]
    } finally { [Array]::Clear($plain,0,$plain.Length) }
}
$house = [guid]::ParseExact($rows.households.id,'D').ToString('D')
$profile = [guid]::ParseExact($rows.profiles.id,'D').ToString('D')
$auth = [guid]::ParseExact($rows.profiles.auth_user_id,'D').ToString('D')
$member = [guid]::ParseExact($rows.memberships.id,'D').ToString('D')
if ($rows.households.name -cne 'Personal' -or $rows.memberships.household_id -cne $house -or
    $rows.memberships.user_id -cne $profile -or $rows.memberships.role -cne 'OWNER' -or $rows.memberships.status -cne 'ACTIVE') {
    throw 'A342 relationships rejected.'
}
$query = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-personal-digest.psql'))
$sql = @(
    '\set VERBOSITY sqlstate'
    "\set personal_id $house"
    "\set profile_id $profile"
    "\set auth_id $auth"
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'
    "SET LOCAL search_path TO pg_catalog; SET LOCAL statement_timeout TO '30s';"
    'SELECT current_database()=''postgres'' AND session_user=''postgres'' AND current_user=''postgres'' AND inet_server_port()=5432 AND NOT pg_is_in_recovery() AND current_setting(''transaction_read_only'')=''on'' AS a354_ok \gset'
    '\if :a354_ok'
    "SELECT 1 / count(*) FROM public.tb_household_members WHERE id='$member' AND household_id='$house' AND user_id='$profile' AND role='OWNER' AND status='ACTIVE';"
    $query
    'ROLLBACK;'
    '\echo A354_DIGEST :capture_sha256'
    '\echo A354_CAPTURE :capture_hex'
    '\else'
    'ROLLBACK;'
    '\endif'
) -join "`n"
$info = [Diagnostics.ProcessStartInfo]::new('C:/Program Files/PostgreSQL/17/bin/psql.exe','-X -w -At -v ON_ERROR_STOP=1 -f -')
$info.UseShellExecute = $false
$info.RedirectStandardInput = $true
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$info.EnvironmentVariables.Clear()
$settings = @{SystemRoot=$env:SystemRoot; PGHOST=$hostName; PGPORT='5432'; PGDATABASE='postgres'; PGUSER=$login;
    PGSSLMODE='verify-full'; PGSSLROOTCERT=$tls.CaPath; PGSSLMINPROTOCOLVERSION='TLSv1.2'; PGGSSENCMODE='disable';
    PGCONNECT_TIMEOUT='10'; PGPASSWORD=[uri]::UnescapeDataString($parts[1])}
foreach ($key in $settings.Keys) { $info.EnvironmentVariables[$key] = $settings[$key] }
$client = [Diagnostics.Process]::Start($info)
try {
    $info.EnvironmentVariables.Clear()
    $settings.Remove('PGPASSWORD')
    $stdout = $client.StandardOutput.ReadToEndAsync()
    $stderr = $client.StandardError.ReadToEndAsync()
    $client.StandardInput.WriteLine($sql)
    $client.StandardInput.Close()
    if (!$client.WaitForExit(45000)) { throw 'Capture timed out.' }
    $raw = $stdout.GetAwaiter().GetResult()
    $diagnostics = $stderr.GetAwaiter().GetResult()
    $match = [regex]::Match($raw,'(?m)^ROLLBACK\r?\nA354_DIGEST ([a-f0-9]{64})\r?$')
    if ($client.ExitCode -ne 0 -or !$match.Success) {
        $states = [regex]::Matches($diagnostics,'(?m)\b(?:ERROR|FATAL):\s+([0-9A-Z]{5})\s*$') | ForEach-Object { $_.Groups[1].Value }
        throw "Continuity capture rejected. psql=$($client.ExitCode) SQLSTATE=$($states -join ',')"
    }
    $payload = [regex]::Match($raw,'(?m)^A354_CAPTURE ((?:[a-f0-9]{2})+)\r?$')
    if (!$payload.Success) { throw 'Missing continuity payload.' }
    $hex = $payload.Groups[1].Value
    $bytes = [byte[]]::new($hex.Length / 2)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        for ($i=0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($hex.Substring(2*$i,2),16) }
        $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()
        if ($digest -cne $match.Groups[1].Value) { throw 'Continuity payload digest mismatch.' }
        $encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
    } finally { $sha.Dispose(); [Array]::Clear($bytes,0,$bytes.Length) }
    $captureDir = Join-Path (Split-Path $folder) ('A354-continuity-' + [guid]::NewGuid().ToString('N'))
    $null = New-Item -ItemType Directory -Path $captureDir
    $cipherFile = Join-Path $captureDir 'personal.json.dpapi'
    [IO.File]::WriteAllBytes($cipherFile,$encrypted)
    $status = [ordered]@{state='CAPTURE_DIGEST_VERIFIED';project='ikrnstbdpthdejiqrzoz';sha256=$digest;
        ciphertextSha256=(Get-FileHash -LiteralPath $cipherFile).Hash;
        rollback=$true; closed=$true; checkedAt=[DateTimeOffset]::UtcNow.ToString('o')}
    $status | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $captureDir 'status.json') -Encoding UTF8
    Write-Output "A354_CONTINUITY_EVIDENCE=$captureDir"
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
}

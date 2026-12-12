[CmdletBinding()]
param([switch]$A347)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-A345Record([string[]]$Lines, [string]$Tag) {
    $prefix = "$Tag "
    $records = @($Lines | Where-Object { $_.StartsWith($prefix, [StringComparison]::Ordinal) })
    if ($records.Count -ne 1) { throw 'Expected one protocol record.' }
    $records[0].Substring($prefix.Length) | ConvertFrom-Json
}

function Get-A345Uuid([object]$Value) {
    $parsed = [guid]::Empty
    if ($Value -isnot [string] -or ![guid]::TryParseExact($Value, 'D', [ref]$parsed)) {
        throw 'Capture UUID format mismatch.'
    }
    return $parsed.ToString('D')
}

function Set-A345SessionEvidence($Result, [string]$Output, [string]$ServerError, [int]$ExitCode) {
    $lines = $Output -split '\r?\n'
    $Result.exitCode = $ExitCode
    if ($lines -ccontains 'A345_SESSION_OPEN') { $Result.sessionCount = 1 }
    $Result.transactionStarted = $lines -ccontains 'BEGIN'
    $Result.rollback = $Result.transactionStarted -and
        $Output -match '(?m)^ROLLBACK\r?\nA345_ROLLBACK_COMPLETE\r?$'
    # psql's SQLSTATE verbosity excludes messages, statements and private literals.
    $states = @([regex]::Matches($Output, '(?m)^A345_SQL_ERROR ([0-9A-Z]{5})\r?$') |
        ForEach-Object { $_.Groups[1].Value })
    $safeDiagnostics = @([regex]::Matches($ServerError, '(?m)^.*?\b(ERROR|FATAL|PANIC):[ \t]+([0-9A-Z]{5})[ \t]*\r?$'))
    $states += @($safeDiagnostics | ForEach-Object { $_.Groups[2].Value })
    $Result.serverSqlStates = @($states | Select-Object -Unique)
    $Result.stderr = @($safeDiagnostics | ForEach-Object { '{0}: {1}' -f $_.Groups[1].Value, $_.Groups[2].Value })
    $Result.stderrLinesOmitted = @($ServerError -split '\r?\n' | Where-Object { $_.Trim() }).Count - $safeDiagnostics.Count
    $Result.clientError = ![string]::IsNullOrWhiteSpace($ServerError)
}

$result = [ordered]@{
    verdict = 'BLOCKED_PRECHECK'
    destinationVerified = $false
    sessionCount = 0
    transactionStarted = $false
    readOnly = $null
    rollback = $false
    closed = $false
    failureStage = 'interactive_account_required'
}
$client = $null
$started = $false
try {
    if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
        throw 'Run from the original Windows account.'
    }
    $result.failureStage = 'attempt_authorization'
    if (!$A347) { throw 'A345 is consumed. Select the authorized A347 attempt explicitly.' }
    $project = 'ikrnstbdpthdejiqrzoz'
    $pooler = 'aws-0-us-east-1.pooler.supabase.com'
    $base = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HouseMateBackups'
    $folder = Join-Path $base 'A342-Personal'
    $marker = Join-Path $base 'A347-Auth-Hosted.attempt'
    $result.failureStage = 'attempt_availability'
    if (Test-Path -LiteralPath $marker) { throw 'The manual attempt was already reserved.' }

    $result.failureStage = 'capture_dpapi'
    Add-Type -AssemblyName System.Security
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $manifestBytes = [IO.File]::ReadAllBytes((Join-Path $folder 'capture-run.json'))
        $digest = [BitConverter]::ToString($sha.ComputeHash($manifestBytes)).Replace('-', '')
        if ($digest -cne 'D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431') {
            throw 'Unapproved capture manifest.'
        }
        $manifest = $utf8.GetString($manifestBytes) | ConvertFrom-Json
        if ($manifest.project -cne $project -or !$manifest.rollback -or !$manifest.closed) {
            throw 'Capture identity not established.'
        }
        $rows = @{}
        foreach ($section in 'profiles', 'households', 'memberships') {
            $cipher = [IO.File]::ReadAllBytes((Join-Path $folder "$section.json.dpapi"))
            if ([BitConverter]::ToString($sha.ComputeHash($cipher)).Replace('-', '') -cne $manifest.files.$section) {
                throw 'Capture payload hash mismatch.'
            }
            $plain = [Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, 'CurrentUser')
            try {
                $json = $utf8.GetString($plain)
                if (!$json.StartsWith('[')) { throw 'Invalid capture format.' }
                $items = ConvertFrom-Json -InputObject $json
                if ($null -eq $items -or @($items).Count -ne 1) { throw 'Invalid capture count.' }
                $rows[$section] = @($items)[0]
            } finally { [Array]::Clear($plain, 0, $plain.Length) }
        }
    } finally { $sha.Dispose() }
    $authId = Get-A345Uuid $rows.profiles.auth_user_id
    $profileId = Get-A345Uuid $rows.profiles.id
    $householdId = Get-A345Uuid $rows.households.id
    $memberId = Get-A345Uuid $rows.memberships.id
    $result.failureStage = 'capture_membership'
    if ($rows.households.name -cne 'Personal' -or $rows.memberships.role -cne 'OWNER' -or
        $rows.memberships.status -cne 'ACTIVE' -or $rows.memberships.household_id -cne $householdId -or
        $rows.memberships.user_id -cne $profileId) { throw 'Invalid captured relationships.' }

    $result.failureStage = 'destination_tls_preflight'
    $result.verdict = 'BLOCKED_TARGET_IDENTITY_OR_TLS'
    . (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
    $tls = Get-A325TlsConfiguration (Join-Path $env:USERPROFILE 'Downloads/prod-ca-2021.crt')
    if ($tls.Host -cne $pooler -or $tls.Port -ne 5432 -or $tls.Mode -cne 'verify-full' -or
        $tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA') {
        throw 'CA or TLS configuration mismatch.'
    }
    $uri = $null
    if (![uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$uri)) {
        throw 'Approved DATABASE_URL must be available.'
    }
    $login = $uri.UserInfo -split ':', 2
    if ($uri.Scheme -notin 'postgres', 'postgresql' -or $uri.Host -cne $pooler -or $uri.Port -ne 5432 -or
        $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $login.Count -ne 2 -or
        $login[0] -cne "postgres.$project" -or !$login[1]) { throw 'Unapproved pooler URI.' }
    $psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe'
    if (!(Test-Path -LiteralPath $psql -PathType Leaf)) { throw 'psql unavailable.' }
    $sql = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a345-auth-hosted-identity.sql'), $utf8)
    $sql = $sql.Replace('__AUTH__', $authId).Replace('__PROFILE__', $profileId)
    $sql = $sql.Replace('__HOUSEHOLD__', $householdId).Replace('__MEMBER__', $memberId)
    $address = [Net.Dns]::GetHostAddresses($pooler) |
        Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
    if (!$address) { throw 'Approved pooler did not resolve to IPv4.' }
    $info = [Diagnostics.ProcessStartInfo]::new($psql, '-X -w -At -v ON_ERROR_STOP=1 -f -')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf8
    $info.EnvironmentVariables.Clear()
    $info.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
    $settings = @{
        PGHOST = $pooler; PGHOSTADDR = $address.IPAddressToString; PGPORT = '5432'
        PGDATABASE = 'postgres'; PGUSER = "postgres.$project"; PGSSLMODE = 'verify-full'
        PGSSLROOTCERT = $tls.CaPath; PGSSLMINPROTOCOLVERSION = 'TLSv1.2'; PGGSSENCMODE = 'disable'
        PGCONNECT_TIMEOUT = '10'; PGCLIENTENCODING = 'UTF8'
    }
    foreach ($key in $settings.Keys) { $info.EnvironmentVariables[$key] = $settings[$key] }
    $info.EnvironmentVariables['PGPASSWORD'] = [uri]::UnescapeDataString($login[1])

    $result.failureStage = 'reserve_single_attempt'
    [IO.File]::Open($marker, 'CreateNew', 'Write', 'None').Dispose()
    $result.failureStage = 'client_session'
    $client = [Diagnostics.Process]::new()
    $client.StartInfo = $info
    if (!$client.Start()) { throw 'Client could not start.' }
    $started = $true
    $result.sessionCount = $null
    $info.EnvironmentVariables.Remove('PGPASSWORD')
    $stdout = $client.StandardOutput.ReadToEndAsync()
    $stderr = $client.StandardError.ReadToEndAsync()
    $bytes = $utf8.GetBytes($sql + "`n")
    try {
        $send = $client.StandardInput.BaseStream.WriteAsync($bytes, 0, $bytes.Length)
        if (!$send.Wait(15000)) { throw 'Client input timed out.' }
    } catch [AggregateException] {
        if (!$client.WaitForExit(1000)) { throw 'Client input failed.' }
    } finally {
        $client.StandardInput.Close()
        [Array]::Clear($bytes, 0, $bytes.Length)
    }
    if (!$client.WaitForExit(90000)) { throw 'Client timed out.' }
    $result.closed = $true
    $output = $stdout.GetAwaiter().GetResult()
    Set-A345SessionEvidence $result $output ($stderr.GetAwaiter().GetResult()) $client.ExitCode
    $lines = $output -split '\r?\n'
    if ($result.sessionCount -ne 1) { throw 'No session marker.' }
    if (!$result.transactionStarted) {
        $result.verdict = 'BLOCKED_READ_ONLY_NOT_ESTABLISHED'
        $result.failureStage = 'begin_read_only'
        throw 'Transaction did not start.'
    }
    if ($lines -ccontains 'A345_READ_ONLY_REJECTED') {
        $result.verdict = 'BLOCKED_READ_ONLY_NOT_ESTABLISHED'
        $result.readOnly = $false
        $result.failureStage = 'read_only_guard'
        throw 'Read-only mode was rejected.'
    }
    $result.verdict = 'BLOCKED_QUERY_OR_SESSION_ERROR'
    $result.failureStage = 'identity_probe'
    $identity = Get-A345Record $lines 'A345_IDENTITY'
    $result.destinationVerified = $identity.approved
    $result.readOnly = $identity.readOnly
    $result.serverVersionNumber = $identity.serverVersionNumber
    if (!$result.destinationVerified) {
        $result.verdict = 'BLOCKED_TARGET_IDENTITY_OR_TLS'
        throw 'Destination guard failed.'
    }
    if (!$result.readOnly) {
        $result.verdict = 'BLOCKED_READ_ONLY_NOT_ESTABLISHED'
        throw 'Read-only mode was not established.'
    }

    $result.failureStage = 'schema_or_query'
    if ($client.ExitCode -ne 0 -or !$result.rollback -or $result.serverSqlStates.Count -gt 0 -or $result.clientError -or
        $lines -ccontains 'A345_SCHEMA_UNEXPECTED') { throw 'Schema or session protocol failed.' }
    $result.auth = Get-A345Record $lines 'A345_AUTH'
    $result.verdict = 'BLOCKED_AUTH_IDENTITY_MISMATCH'
    $result.failureStage = 'auth_cardinality'
    if (!$result.auth.matchesCapture) { throw 'Auth cardinality mismatch.' }
    $result.failureStage = 'auth_eligibility'
    if (!$result.auth.eligible) { throw 'Auth eligibility failed.' }
    $result.failureStage = 'profile_auth_mapping'
    $result.profile = Get-A345Record $lines 'A345_PROFILE'
    if (!$result.profile.exists -or !$result.profile.authUnique -or !$result.profile.matchesCapture) {
        throw 'Profile mapping failed.'
    }
    $result.failureStage = 'personal_membership'
    $result.personal = Get-A345Record $lines 'A345_PERSONAL'
    if (!$result.personal.uniqueName -or !$result.personal.householdMatches -or !$result.personal.uniqueActiveOwner -or
        !$result.personal.uniqueProfileMembership -or !$result.personal.membershipMatches) {
        throw 'Personal membership checks failed.'
    }
    $result.verdict = 'PASS_AUTH_HOSTED_IDENTITY_VERIFIED'
    $result.failureStage = $null
} catch {
    # Client diagnostics may include private literals. Return only fixed stages.
} finally {
    if ($null -ne $client) {
        try {
            if ($started) {
                if (!$client.HasExited) { $client.Kill() }
                $result.closed = $client.WaitForExit(5000)
            }
        } catch { $result.closed = $false }
        finally { $client.Dispose() }
    }
}
$result | ConvertTo-Json -Depth 5
if ($result.verdict -ne 'PASS_AUTH_HOSTED_IDENTITY_VERIFIED') { exit 1 }

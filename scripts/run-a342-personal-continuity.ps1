[CmdletBinding(DefaultParameterSetName = 'Capture')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Capture')][switch]$Capture,
    [Parameter(Mandatory, ParameterSetName = 'Restore')][switch]$RestoreLocal
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
    throw 'Use your normal Windows PowerShell and the same account for both phases.'
}
Add-Type -AssemblyName System.Security
$repo = Split-Path -Parent $PSScriptRoot
$project = 'ikrnstbdpthdejiqrzoz'
$pooler = 'aws-0-us-east-1.pooler.supabase.com'
$personal = 'c231cdd1-9ee3-4291-9c12-9e7923532cba'
$caFingerprint = '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA'
$baselineHash = '2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC'
$package = Join-Path $repo 'deployment/housemate'
$manifestPath = Join-Path $package 'manifest.json'
$bin = 'C:/Program Files/PostgreSQL/17/bin'
$psql = Join-Path $bin 'psql.exe'
$backupRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HouseMateBackups'
$evidence = Join-Path $backupRoot 'A342-Personal'
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$sections = 'households', 'profiles', 'memberships'

function Write-A342Json([string]$Path, $Object) {
    [IO.File]::WriteAllText($Path, ($Object | ConvertTo-Json -Depth 10), $utf8)
}

function Get-A342Output([string]$Output, [string]$Tag) {
    $prefix = "$Tag "
    $lines = @($Output -split '\r?\n' | Where-Object { $_.StartsWith($prefix, [StringComparison]::Ordinal) })
    if ($lines.Count -ne 1) { throw "Expected exactly one $Tag record." }
    $lines[0].Substring($prefix.Length)
}

function Invoke-A342Psql([hashtable]$Settings, [string]$Sql, [int]$TimeoutMs) {
    $info = [Diagnostics.ProcessStartInfo]::new($psql, '-X -w -At -v ON_ERROR_STOP=1 -f -')
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = $utf8
    $info.EnvironmentVariables.Clear()
    $info.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
    foreach ($key in $Settings.Keys) { $info.EnvironmentVariables[$key] = $Settings[$key] }
    $client = [Diagnostics.Process]::new()
    $client.StartInfo = $info
    try {
        if (!$client.Start()) { throw 'psql start failed.' }
        $info.EnvironmentVariables.Remove('PGPASSWORD')
        $stdout = $client.StandardOutput.ReadToEndAsync()
        $stderr = $client.StandardError.ReadToEndAsync()
        # Windows PowerShell 5.1 cannot set ProcessStartInfo.StandardInputEncoding.
        # Send UTF-8 bytes directly so the encoded rows stay identical.
        $bytes = $utf8.GetBytes($Sql + "`n")
        try {
            $send = $client.StandardInput.BaseStream.WriteAsync($bytes, 0, $bytes.Length)
            if (!$send.Wait([Math]::Min($TimeoutMs, 30000))) { throw 'psql input timed out.' }
        } catch [AggregateException] {
            if (!$client.WaitForExit(1000)) { throw 'psql input failed.' }
        } finally {
            $client.StandardInput.Close()
            [Array]::Clear($bytes, 0, $bytes.Length)
        }
        if (!$client.WaitForExit($TimeoutMs)) { throw 'psql execution timed out.' }
        $errorText = $stderr.GetAwaiter().GetResult()
        $errorKind = if (!$errorText) { 'none' }
        elseif ($errorText -match 'certificate|certificado|SSL error|TLS') { 'tls' }
        elseif ($errorText -match 'authentication failed|autenticaci') { 'authentication' }
        elseif ($errorText -match '10013|timeout|could not connect') { 'transport' }
        else { 'postgresql' }
        [pscustomobject]@{ Exit = $client.ExitCode; Output = $stdout.GetAwaiter().GetResult(); ErrorKind = $errorKind }
    } finally {
        try {
            if ($client.Id -and !$client.HasExited) {
                $client.Kill()
                $client.WaitForExit()
            }
        } catch [InvalidOperationException] {
            # No process was started.
        } finally { $client.Dispose() }
    }
}

function Invoke-A342Capture {
    if (Test-Path -LiteralPath $evidence) { throw 'A342 capture already reserved. No retry is authorized.' }
    # Prove that the interactive Windows profile can encrypt and decrypt before
    # starting the one authorized connection.
    $sample = $utf8.GetBytes('A342 DPAPI preflight')
    try {
        $cipher = [Security.Cryptography.ProtectedData]::Protect($sample, $null, 'CurrentUser')
        $roundTrip = [Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, 'CurrentUser')
        if ($utf8.GetString($roundTrip) -cne 'A342 DPAPI preflight') { throw 'DPAPI round-trip mismatch.' }
    } catch {
        throw 'A342 DPAPI preflight failed before any connection. Use a loaded Windows user profile.'
    }
    $tlsHelper = Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1'
    . $tlsHelper
    $tls = Get-A325TlsConfiguration (Join-Path $env:USERPROFILE 'Downloads/prod-ca-2021.crt')
    if ($tls.CaSha256 -cne $caFingerprint -or $tls.Host -cne $pooler -or
        $tls.Port -ne 5432 -or $tls.Mode -cne 'verify-full') { throw 'A342 TLS preflight failed.' }

    Push-Location $repo
    try {
        $probe = 'const e=require("@next/env").loadEnvConfig(process.cwd(),true,{info(){},error(){}}).combinedEnv;const ref="ikrnstbdpthdejiqrzoz",url="https://"+ref+".supabase.co";console.log(e.E2E_ALLOWED_SUPABASE_PROJECT_REF===ref&&[url,url+"/"].includes(e.E2E_SUPABASE_URL)?"APPROVED":"REJECTED")'
        $approved = $probe | & node.exe -
        if ($LASTEXITCODE -ne 0 -or $approved -cne 'APPROVED') { throw 'A342 E2E project guard failed.' }
    } finally { Pop-Location }
    $uri = $null
    if (![uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$uri)) { throw 'Existing DATABASE_URL is required.' }
    $login = $uri.UserInfo -split ':', 2
    if ($uri.Scheme -notin 'postgres', 'postgresql' -or $uri.Host -cne $pooler -or
        $uri.Port -ne 5432 -or $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or
        $uri.Fragment -or $login.Count -ne 2 -or $login[0] -cne "postgres.$project" -or !$login[1]) {
        throw 'A342 pooler endpoint or routing role did not match.'
    }
    # One destination address prevents libpq falling back to a second endpoint.
    # TLS continues to validate PGHOST, never this numeric address.
    $address = [Net.Dns]::GetHostAddresses($pooler) |
        Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
    if (!$address) { throw 'No IPv4 destination for the approved pooler.' }
    $settings = @{
        PGHOST = $pooler; PGHOSTADDR = $address.IPAddressToString; PGPORT = '5432'
        PGDATABASE = 'postgres'; PGUSER = "postgres.$project"
        PGPASSWORD = [uri]::UnescapeDataString($login[1]); PGSSLMODE = 'verify-full'
        PGSSLROOTCERT = $tls.CaPath; PGSSLMINPROTOCOLVERSION = 'TLSv1.2'
        PGGSSENCMODE = 'disable'; PGCONNECT_TIMEOUT = '10'; PGCLIENTENCODING = 'UTF8'
    }
    $sql = @'
BEGIN READ ONLY;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SET LOCAL statement_timeout = '30s';
SET LOCAL idle_in_transaction_session_timeout = '45s';
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL TIME ZONE 'UTC';
SELECT 'A342_IDENTITY ' || jsonb_build_object(
    'database', current_database(), 'role', current_user, 'sessionRole', session_user,
    'version', version(), 'versionNumber', current_setting('server_version_num')::integer,
    'readOnly', current_setting('transaction_read_only'),
    'isolation', current_setting('transaction_isolation'), 'recovery', pg_is_in_recovery(),
    'address', inet_server_addr(), 'port', inet_server_port(), 'pid', pg_backend_pid())::text;
SELECT current_database() = 'postgres' AND current_user = 'postgres' AND session_user = 'postgres'
    AND current_setting('transaction_read_only') = 'on'
    AND current_setting('transaction_isolation') = 'repeatable read'
    AND current_setting('row_security') = 'off'
    AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
    AND inet_server_addr() IS NOT NULL AND inet_server_port() = 5432
    AND NOT pg_is_in_recovery() AS approved \gset
\if :approved
WITH expected(rel, col, typ) AS (VALUES
  ('tb_households','id','uuid'), ('tb_households','name','text'),
  ('tb_households','created_at','timestamptz'),
  ('tb_household_members','id','uuid'), ('tb_household_members','household_id','uuid'),
  ('tb_household_members','user_id','uuid'), ('tb_household_members','display_name','text'),
  ('tb_household_members','created_at','timestamptz'), ('tb_household_members','role','text'),
  ('tb_household_members','status','text'),
  ('tb_users','id','uuid'), ('tb_users','display_name','text'),
  ('tb_users','external_identifier','text'), ('tb_users','created_at','timestamptz'),
  ('tb_users','auth_user_id','uuid')
)
SELECT NOT EXISTS (
  SELECT 1 FROM expected e
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = e.rel AND c.relkind = 'r'
      AND a.attname = e.col AND a.atttypid = to_regtype(e.typ)
      AND a.attnum > 0 AND NOT a.attisdropped
      AND (e.col = 'auth_user_id' OR a.attnotnull)
  )
) AND NOT EXISTS (
  SELECT 1 FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN (SELECT rel FROM expected)
    AND a.attnum > 0 AND NOT a.attisdropped
    AND NOT EXISTS (SELECT 1 FROM expected e WHERE e.rel = c.relname AND e.col = a.attname)
) AND NOT EXISTS (
  SELECT 1 FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhparent
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN (SELECT rel FROM expected)
) AS shape_ok \gset
\if :shape_ok
WITH h AS (
  SELECT id FROM public.tb_households WHERE name COLLATE "C" = 'Personal'
), m AS (
  SELECT id, user_id, role, status FROM public.tb_household_members WHERE household_id = '__PERSONAL__'
), u AS (
  SELECT id, external_identifier, auth_user_id FROM public.tb_users WHERE id IN (SELECT user_id FROM m)
)
SELECT (SELECT count(*) = 1 AND bool_and(id = '__PERSONAL__') FROM h)
    AND (SELECT count(*) = count(DISTINCT id) AND count(*) = count(DISTINCT user_id) FROM m)
    AND (SELECT count(*) = count(DISTINCT id) AND count(*) = count(DISTINCT external_identifier)
           AND count(auth_user_id) = count(DISTINCT auth_user_id) FROM u)
    AND (SELECT count(*) FROM u) = (SELECT count(*) FROM m)
    AND NOT EXISTS (SELECT 1 FROM m WHERE role NOT IN ('OWNER','MEMBER') OR status NOT IN ('ACTIVE','LEFT','REMOVED'))
    AND (SELECT count(*) <= 1 FROM m WHERE role = 'OWNER' AND status = 'ACTIVE')
    AS data_ok \gset
\if :data_ok
SELECT 'A342_households ' || coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)::text
FROM (SELECT id, name, created_at FROM public.tb_households WHERE id = '__PERSONAL__') r;
SELECT 'A342_profiles ' || coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)::text
FROM (
    SELECT id, display_name, external_identifier, created_at, auth_user_id
    FROM public.tb_users
    WHERE id IN (SELECT user_id FROM public.tb_household_members WHERE household_id = '__PERSONAL__')
) r;
SELECT 'A342_memberships ' || coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]'::jsonb)::text
FROM (
    SELECT id, household_id, user_id, display_name, created_at, role, status
    FROM public.tb_household_members WHERE household_id = '__PERSONAL__'
) r;
\else
\echo A342_DATA_GUARD_FAILED
\endif
\else
\echo A342_SCHEMA_GUARD_FAILED
\endif
\else
\echo A342_IDENTITY_GUARD_FAILED
\endif
ROLLBACK;
\echo A342_ROLLBACK_COMPLETE
'@
    [IO.Directory]::CreateDirectory($backupRoot) | Out-Null
    New-Item -ItemType Directory -Path $evidence -ErrorAction Stop | Out-Null
    $state = [ordered]@{
        project = $project; pooler = $pooler; port = 5432; tls = 'verify-full'
        resolvedIpv4 = $address.IPAddressToString; routingRole = "postgres.$project"
        client = $tls.ClientFileVersion; libpq = $tls.LibpqFileVersion
        caSha256 = $caFingerprint; startedUtc = [DateTime]::UtcNow.ToString('o')
        result = 'reserved'; closed = $false; rollback = $false; baselineSha256 = $baselineHash
    }
    $statusPath = Join-Path $evidence 'capture-run.json'
    Write-A342Json $statusPath $state
    try {
        $result = Invoke-A342Psql $settings $sql.Replace('__PERSONAL__', $personal) 120000
        $state.closed = $true
        $state.exit = $result.Exit
        $state.errorKind = $result.ErrorKind
        $state.rollback = $result.Output -match '(?m)^ROLLBACK\r?\nA342_ROLLBACK_COMPLETE\r?$'
        if ($result.Exit -eq 2 -or $result.Output -match '(?m)^A342_IDENTITY_GUARD_FAILED\r?$') {
            $state.result = 'BLOCKED_TARGET_IDENTITY_OR_TLS'
            throw 'Connection or identity rejected.'
        }
        if ($result.Output -match '(?m)^A342_SCHEMA_GUARD_FAILED\r?$') {
            $state.result = 'BLOCKED_PERSONAL_SCHEMA_OR_RELATIONSHIP'
            throw 'Schema guard rejected the source.'
        }
        if ($result.Exit -ne 0 -or !$state.rollback -or $result.Output -match '(?m)^A342_DATA_GUARD_FAILED\r?$') {
            throw 'Capture integrity or explicit rollback guard rejected the result.'
        }
        $state.identity = Get-A342Output $result.Output 'A342_IDENTITY' | ConvertFrom-Json
        $payload = @{}
        foreach ($section in $sections) { $payload[$section] = Get-A342Output $result.Output "A342_$section" }
        $state.files = [ordered]@{}
        $state.counts = [ordered]@{}
        $state.membershipsByRoleAndStatus = [ordered]@{}
        foreach ($section in $sections) {
            $json = $payload[$section]
            $parsed = ConvertFrom-Json -InputObject $json
            $state.counts[$section] = if ($null -eq $parsed) { 0 } else { @($parsed).Count }
            if ($section -eq 'memberships' -and $null -ne $parsed) {
                foreach ($membership in @($parsed)) {
                    $key = "$($membership.role)_$($membership.status)"
                    if (!$state.membershipsByRoleAndStatus.Contains($key)) { $state.membershipsByRoleAndStatus[$key] = 0 }
                    $state.membershipsByRoleAndStatus[$key]++
                }
            }
            $plain = $utf8.GetBytes($json)
            try {
                $encrypted = [Security.Cryptography.ProtectedData]::Protect($plain, $null, 'CurrentUser')
                $path = Join-Path $evidence "$section.json.dpapi"
                [IO.File]::WriteAllBytes($path, $encrypted)
                $state.files[$section] = (Get-FileHash -LiteralPath $path).Hash
            } finally { [Array]::Clear($plain, 0, $plain.Length) }
        }
        if ($state.counts.households -ne 1 -or $state.counts.profiles -ne $state.counts.memberships) {
            throw 'Local count verification failed.'
        }
        $state.result = 'CAPTURE_COMPLETE'
    } catch {
        if ($state.result -eq 'reserved') { $state.result = 'BLOCKED_CAPTURE_INTEGRITY' }
        throw "A342 stopped ($($state.result)). Inspect capture-run.json. Do not retry."
    } finally {
        $settings.Remove('PGPASSWORD')
        $state.finishedUtc = [DateTime]::UtcNow.ToString('o')
        Write-A342Json $statusPath $state
    }
    Write-Output "A342_CAPTURE=COMPLETE A342_EVIDENCE=$evidence"
}

function Invoke-A342Restore {
    $capture = Get-Content -LiteralPath (Join-Path $evidence 'capture-run.json') -Raw | ConvertFrom-Json
    if ($capture.result -cne 'CAPTURE_COMPLETE' -or !$capture.closed -or !$capture.rollback -or
        $capture.exit -ne 0 -or $capture.project -cne $project -or $capture.pooler -cne $pooler -or
        $capture.port -ne 5432 -or $capture.tls -cne 'verify-full' -or $capture.caSha256 -cne $caFingerprint -or
        $capture.baselineSha256 -cne $baselineHash -or $capture.identity.readOnly -cne 'on' -or
        $capture.identity.database -cne 'postgres' -or $capture.identity.role -cne 'postgres' -or
        $capture.identity.sessionRole -cne 'postgres' -or $capture.identity.isolation -cne 'repeatable read' -or
        $capture.identity.versionNumber -lt 170000 -or $capture.identity.versionNumber -ge 180000 -or
        $capture.identity.recovery -or $capture.counts.households -ne 1 -or
        $capture.counts.profiles -ne $capture.counts.memberships) {
        throw 'A342 capture manifest does not establish scope, rollback and closure.'
    }

    $stage = foreach ($section in $sections) {
        $path = Join-Path $evidence "$section.json.dpapi"
        $cipher = [IO.File]::ReadAllBytes($path)
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $actual = [BitConverter]::ToString($sha.ComputeHash($cipher)).Replace('-', '') }
        finally { $sha.Dispose() }
        if ($actual -cne $capture.files.$section) { throw 'Capture file hash mismatch.' }
        $plain = [Security.Cryptography.ProtectedData]::Unprotect($cipher, $null, 'CurrentUser')
        try {
            $json = $utf8.GetString($plain)
            $parsed = ConvertFrom-Json -InputObject $json
            $count = if ($null -eq $parsed) { 0 } else { @($parsed).Count }
            if (!$json.StartsWith('[') -or $count -ne $capture.counts.$section) { throw 'Capture file count mismatch.' }
            $encoded = [Convert]::ToBase64String($plain)
            "CREATE TEMP TABLE expected_$section (data jsonb NOT NULL) ON COMMIT DROP;"
            "INSERT INTO expected_$section VALUES (convert_from(decode('$encoded','base64'),'UTF8')::jsonb);"
        } finally { [Array]::Clear($plain, 0, $plain.Length) }
    }
    $fixture = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/a3-20/platform.sql'), $utf8)
    $bootstrap = [IO.File]::ReadAllText($baselinePath, $utf8)
    $restore = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a342-personal-local-restore.sql'), $utf8)
    $restore = $restore.Replace('__STAGING__', ($stage -join "`n")).Replace('__PERSONAL__', $personal)
    $postgres = Join-Path $bin 'postgres.exe'
    if ((& $postgres --version) -cne 'postgres (PostgreSQL) 17.12' -or $LASTEXITCODE -ne 0) {
        throw 'PostgreSQL 17.12 is required.'
    }
    $runName = 'A342-Restore-' + [guid]::NewGuid().ToString('N')
    $run = Join-Path $backupRoot $runName
    $report = Join-Path $evidence "$runName.json"
    $matrix = Join-Path $evidence "$runName.csv"
    $port = Get-Random -Minimum 55000 -Maximum 65000
    $password = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $server = $null
    $rows = @()
    $state = [ordered]@{ result = 'BLOCKED_LOCAL_RESTORE'; port = $port; clusterRemoved = $false; rollback = $false; baselineSha256 = $baselineHash }
    New-Item -ItemType Directory -Path $run | Out-Null
    $data = Join-Path $run 'data'
    $pwFile = Join-Path $run 'initdb-password'
    try {
        [IO.File]::WriteAllText($pwFile, $password + "`n", $utf8)
        try {
            & (Join-Path $bin 'initdb.exe') -D $data -U postgres --auth=scram-sha-256 --encoding=UTF8 "--pwfile=$pwFile" *> (Join-Path $run 'initdb.log')
            if ($LASTEXITCODE -ne 0) { throw 'Disposable initdb failed.' }
        } finally { Remove-Item -LiteralPath $pwFile -ErrorAction Stop }
        [IO.File]::WriteAllText((Join-Path $data 'pg_hba.conf'), "host postgres postgres 127.0.0.1/32 scram-sha-256`n", $utf8)
        $argsLine = "-D `"$data`" -p $port -h 127.0.0.1 -c wal_level=logical -c ssl=off -c log_min_messages=panic -c log_min_error_statement=panic -c log_statement=none"
        $server = Start-Process -FilePath $postgres -ArgumentList $argsLine -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $run 'server.stderr') -RedirectStandardOutput (Join-Path $run 'server.stdout')
        $pidFile = Join-Path $data 'postmaster.pid'
        $ready = $false
        for ($i = 0; $i -lt 100 -and !$server.HasExited; $i++) {
            if (Test-Path -LiteralPath $pidFile) {
                $pidLines = @(Get-Content -LiteralPath $pidFile)
                if ($pidLines.Count -ge 8 -and $pidLines[0] -eq $server.Id -and
                    $pidLines[3] -eq $port -and $pidLines[4] -eq '' -and $pidLines[5] -eq '127.0.0.1' -and
                    $pidLines[7].Trim() -eq 'ready') { $ready = $true; break }
            }
            Start-Sleep -Milliseconds 100
        }
        if (!$ready) { throw 'Disposable cluster never proved loopback readiness.' }
        $settings = @{
            PGHOST = '127.0.0.1'; PGHOSTADDR = '127.0.0.1'; PGPORT = [string]$port
            PGDATABASE = 'postgres'; PGUSER = 'postgres'; PGPASSWORD = $password
            PGGSSENCMODE = 'disable'; PGCONNECT_TIMEOUT = '5'; PGCLIENTENCODING = 'UTF8'
        }
        $guard = @'
DO $guard$
BEGIN
    IF inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
       OR inet_server_port() IS DISTINCT FROM __PORT__ OR current_setting('listen_addresses') <> '127.0.0.1'
       OR current_setting('wal_level') <> 'logical'
       OR current_setting('server_version_num') <> '170012'
       OR current_database() <> 'postgres' OR current_user <> 'postgres'
       OR lower(replace(current_setting('data_directory'), chr(92), '/')) <> lower('__DATA__')
       OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
       OR EXISTS (SELECT FROM pg_namespace WHERE nspname IN ('auth','storage'))
    THEN RAISE EXCEPTION 'Disposable cluster identity mismatch'; END IF;
END
$guard$;
SELECT 'A342_LOCAL_VERSION ' || version();
'@
        $guard = $guard.Replace('__PORT__', [string]$port).Replace('__DATA__', $data.Replace('\','/').Replace("'","''"))
        $sql = @($guard, $fixture, $bootstrap, '\echo A342_BASELINE_COMPLETE', $restore) -join "`n"
        $result = Invoke-A342Psql $settings $sql 180000
        $state.postmasterPid = $server.Id
        $state.listenAddress = '127.0.0.1'
        $state.baselineComplete = $result.Output -match '(?m)^A342_BASELINE_COMPLETE\r?$'
        $state.rollback = $result.Output -match '(?m)^ROLLBACK\r?\nA342_LOCAL_ROLLBACK_COMPLETE\r?$'
        $state.exit = $result.Exit
        $state.errorKind = $result.ErrorKind
        if ($result.Exit -ne 0 -or !$state.baselineComplete -or !$state.rollback) { throw 'Restore or local rollback failed.' }
        $state.version = Get-A342Output $result.Output 'A342_LOCAL_VERSION'
        $passes = @($result.Output -split '\r?\n' | Where-Object { $_.StartsWith('A342_PROOF ') })
        if ($passes.Count -ne 2) { throw 'Both integrity passes are required.' }
        $proof = $passes[0].Substring('A342_PROOF '.Length) | ConvertFrom-Json
        $repeat = $passes[1].Substring('A342_PROOF '.Length) | ConvertFrom-Json
        $rows = @(foreach ($property in $proof.PSObject.Properties) {
            $expected = if ($property.Name -in $sections) { $capture.counts.($property.Name) } else { $true }
            $first = $property.Value
            $second = $repeat.PSObject.Properties[$property.Name].Value
            [pscustomobject]@{ test = $property.Name; expected = $expected; first = $first; second = $second; pass = ($expected -eq $first -and $expected -eq $second) }
        })
        $rows += [pscustomobject]@{ test = 'second_validation_unchanged'; expected = $true; first = ($passes[0] -ceq $passes[1]); second = ($passes[0] -ceq $passes[1]); pass = ($passes[0] -ceq $passes[1]) }
        if (@($rows | Where-Object { !$_.pass }).Count -gt 0) { throw 'One or more restore assertions failed.' }
        $state.result = 'RESTORE_CHECKS_COMPLETE'
    } catch {
        throw "A342 local restore stopped. Inspect the sanitized evidence: $report"
    } finally {
        if ($server -and !$server.HasExited) {
            & (Join-Path $bin 'pg_ctl.exe') -D $data -m fast -w -t 15 stop *> (Join-Path $run 'stop.log')
            $server.WaitForExit(10000) | Out-Null
        }
        if (!$server -or $server.HasExited) {
            $rootPath = (Resolve-Path -LiteralPath $backupRoot).ProviderPath
            $runItem = Get-Item -LiteralPath $run
            if ($runItem.FullName -ieq (Join-Path $rootPath $runName) -and
                !($runItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                Remove-Item -LiteralPath $runItem.FullName -Recurse -Force
                $state.clusterRemoved = !(Test-Path -LiteralPath $run)
            }
        }
        if (!$state.clusterRemoved) { $state.result = 'BLOCKED_LOCAL_RESTORE' }
        if ($rows.Count) { $rows | Export-Csv -LiteralPath $matrix -NoTypeInformation -Encoding UTF8 }
        Write-A342Json $report $state
    }
    if (!$state.clusterRemoved) { throw 'Disposable cluster cleanup not verified.' }
    Write-Output "A342_RESTORE=COMPLETE A342_RESTORE_EVIDENCE=$report A342_TEST_MATRIX=$matrix"
}

if ((Get-FileHash -LiteralPath $manifestPath).Hash -cne '6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB') {
    throw 'A3.24 manifest hash mismatch.'
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$baselinePath = Join-Path $package $manifest.baseline
if ((Get-FileHash -LiteralPath $baselinePath).Hash -cne $baselineHash -or !(Test-Path -LiteralPath $psql -PathType Leaf)) {
    throw 'A3.24 baseline hash mismatch or psql unavailable.'
}
if ((Test-Path -LiteralPath $backupRoot) -and
    ((Get-Item -LiteralPath $backupRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'A342 evidence must be stored in the regular local backup directory.'
}
if ($Capture) { Invoke-A342Capture } else { Invoke-A342Restore }

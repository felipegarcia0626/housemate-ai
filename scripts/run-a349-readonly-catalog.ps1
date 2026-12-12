[CmdletBinding()]
param(
    [switch]$PreflightOnly,
    [string]$CaPath = (Join-Path $env:USERPROFILE 'Downloads/prod-ca-2021.crt')
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-A349Record([string[]]$Lines, [string]$Tag) {
    $prefix = "$Tag "
    $records = @($Lines | Where-Object { $_.StartsWith($prefix, [StringComparison]::Ordinal) })
    if ($records.Count -ne 1) { throw 'Expected one protocol record.' }
    $records[0].Substring($prefix.Length) | ConvertFrom-Json
}

function Set-A349SessionEvidence($Result, [string]$Output, [string]$ServerError, [int]$ExitCode) {
    $lines = $Output -split '\r?\n'
    $Result.exitCode = $ExitCode
    if ($lines -ccontains 'A349_SESSION_OPEN') { $Result.sessionCount = 1 }
    $Result.transactionStarted = $lines -ccontains 'BEGIN'
    $Result.rollback = $Result.transactionStarted -and
        $Output -match '(?m)^ROLLBACK\r?\nA349_ROLLBACK_COMPLETE\r?$'
    # psql's SQLSTATE verbosity excludes messages, statements and private literals.
    $states = @([regex]::Matches($Output, '(?m)^A349_SQL_ERROR ([0-9A-Z]{5})\r?$') |
        ForEach-Object { $_.Groups[1].Value })
    $safeDiagnostics = @([regex]::Matches($ServerError, '(?m)^.*?\b(ERROR|FATAL|PANIC):[ \t]+([0-9A-Z]{5})[ \t]*\r?$'))
    $states += @($safeDiagnostics | ForEach-Object { $_.Groups[2].Value })
    $Result.serverSqlStates = @($states | Select-Object -Unique)
    $Result.stderr = @($safeDiagnostics | ForEach-Object { '{0}: {1}' -f $_.Groups[1].Value, $_.Groups[2].Value })
    $Result.stderrLinesOmitted = @($ServerError -split '\r?\n' | Where-Object { $_.Trim() }).Count - $safeDiagnostics.Count
    $Result.clientError = ![string]::IsNullOrWhiteSpace($ServerError)
}

function New-A349CatalogProtocol([string]$Directory, [Text.Encoding]$Encoding) {
    # Reuse only the A3.46/A3.47 session guard. No Auth or business queries follow it.
    $protocol = [IO.File]::ReadAllText((Join-Path $Directory 'a345-auth-hosted-identity.sql'), $Encoding)
    $boundary = $protocol.IndexOf('\if :approved', [StringComparison]::Ordinal)
    if ($boundary -lt 0) { throw 'Identity guard not found.' }
    $guard = $protocol.Substring(0, $boundary + '\if :approved'.Length).Replace('A345_', 'A349_')
    $guard = $guard.Replace("'15s'", "'45s'").Replace("'30s'", "'60s'")
    $catalog = [IO.File]::ReadAllText((Join-Path $Directory 'sql-reference-catalog.sql'), $Encoding).Replace("`r`n", "`n")
    $catalog = $catalog.Replace("nspname <> 'information_schema'", "nspname NOT IN ('information_schema','portfolio')")
    $catalog = $catalog.Replace("SELECT * FROM pg_publication WHERE pubname = 'supabase_realtime'", 'SELECT * FROM pg_publication')
    $catalog = $catalog.Replace("'arguments', pg_get_function_arguments(p.oid), ", '')
    $catalog = $catalog.Replace("'configuration', proconfig,", "'searchPath', (SELECT v FROM unnest(proconfig) v WHERE v LIKE 'search_path=%' LIMIT 1),")
    # Hash server-controlled bodies, expressions and options before they leave PostgreSQL.
    $expressions = [ordered]@{
        'pg_get_functiondef(p.oid)' = 'pg_get_functiondef(p.oid)'
        'pg_get_viewdef(oid)' = 'pg_get_viewdef(oid)'
        'pg_get_partkeydef(oid)' = 'pg_get_partkeydef(oid)'
        'pg_get_expr(relpartbound, oid)' = 'pg_get_expr(relpartbound, oid)'
        'pg_get_expr(adbin, attrelid)' = 'pg_get_expr(adbin, attrelid)'
        "'default', typdefault" = 'typdefault'
        'pg_get_constraintdef(oid)' = 'pg_get_constraintdef(oid)'
        'pg_get_indexdef(indexrelid)' = 'pg_get_indexdef(indexrelid)'
        'pg_get_expr(polqual, polrelid)' = 'pg_get_expr(polqual, polrelid)'
        'pg_get_expr(polwithcheck, polrelid)' = 'pg_get_expr(polwithcheck, polrelid)'
        "'rowFilter', rowfilter" = 'rowfilter'
        "'options', reloptions" = 'reloptions::text'
    }
    foreach ($key in $expressions.Keys) {
        $digest = "encode(sha256(convert_to($($expressions[$key]), 'UTF8')), 'hex')"
        if ($key.StartsWith("'")) { $digest = ($key -split ', ', 2)[0] + ', ' + $digest }
        $catalog = $catalog.Replace($key, $digest)
    }
    $catalog = $catalog.Replace("'definition', encode(sha256(convert_to(pg_get_functiondef", "'definitionSha256', encode(sha256(convert_to(pg_get_functiondef")
    $catalog = $catalog.Replace("'viewDefinition', CASE", "'viewDefinitionSha256', CASE")
    # Retain trigger wiring and configuration-state fields; omit the deparsed definition.
    $catalog = [regex]::Replace($catalog,
        "(?ms)'definition',\s+CASE WHEN tgisinternal.*?ELSE pg_get_triggerdef\(oid\) END\)",
        "'definitionSha256', encode(sha256(convert_to(pg_get_triggerdef(oid), 'UTF8')), 'hex'))")
    if ($catalog -match 'pg_get_triggerdef\(oid\) END|''default'', typdefault,|''arguments'', pg_get_function_arguments') {
        throw 'Catalog redaction template mismatch.'
    }
    # Include the object owner in the same effective-privilege checks as API roles.
    $roles = "ARRAY['public', 'anon', 'authenticated', 'service_role']"
    foreach ($owner in @(
        @{ Suffix = 'AS roles(role_name)))'; Role = 'p.proowner' }
        @{ Suffix = "roles(role_name)`n  UNION ALL`n  SELECT 'effectiveAcl'"; Role = 'n.nspowner' }
        @{ Suffix = "roles(role_name)`n  WHERE relkind"; Role = 'r.relowner' }
        @{ Suffix = "roles(role_name)`n  WHERE r.relkind"; Role = 'r.relowner' }
        @{ Suffix = "roles(role_name)`n  UNION ALL`n  SELECT 'defaultPrivileges'"; Role = 't.typowner' }
    )) {
        $pattern = "unnest($roles) " + $owner.Suffix
        $replacement = "(SELECT DISTINCT unnest($roles || ARRAY[$($owner.Role)::regrole::text]) AS role_name) roles"
        if ($owner.Suffix.StartsWith('AS ')) {
            $catalog = $catalog.Replace($pattern, $replacement + '))')
        } else {
            $tail = $owner.Suffix.Substring('roles(role_name)'.Length)
            $catalog = $catalog.Replace($pattern, 'LATERAL ' + $replacement + $tail)
        }
    }
    $supplement = [IO.File]::ReadAllText((Join-Path $Directory 'a349-catalog-supplement.sql'), $Encoding)
    $onError = @'
\if :ERROR
\echo A349_SQL_ERROR :SQLSTATE
\set ON_ERROR_STOP on
ROLLBACK;
\echo A349_ROLLBACK_COMPLETE
\quit
\endif
'@
    $end = @'
\endif
\else
\echo A349_READ_ONLY_REJECTED
\endif
\set ON_ERROR_STOP on
ROLLBACK;
\echo A349_ROLLBACK_COMPLETE
'@
    return @($guard, '\echo A349_STAGE inventory', $catalog, $onError,
        '\echo A349_STAGE supplement', $supplement, $onError, $end) -join "`n"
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
    $project = 'ikrnstbdpthdejiqrzoz'
    $pooler = 'aws-0-us-east-1.pooler.supabase.com'
    $backup = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HouseMateBackups'
    $folder = Join-Path $backup 'A349-Catalog'
    if (Test-Path -LiteralPath $folder) { throw 'A349 attempt already reserved.' }
    $utf8 = [Text.UTF8Encoding]::new($false, $true)
    $result.failureStage = 'local_artifact_integrity'
    $repo = Split-Path -Parent $PSScriptRoot
    & git -C $repo diff --cached --quiet
    if ($LASTEXITCODE -ne 0) { throw 'A349 requires an empty Git index.' }
    $seals = @{
        'deployment/housemate/manifest.json' = '6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB'
        'deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql' = '2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC'
        'deployment/housemate-notification-fix/manifest.json' = '0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A'
        'database/migrations/0065_reconcile_notification_privileges.sql' = '9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C'
        'scripts/sql-reference-catalog.sql' = 'B1DD3B0AB1C1FDE140E7226EA55E0D769AB10F8C2520DA972FD49F6BA2B18F9B'
        'scripts/a345-auth-hosted-identity.sql' = 'A9215EFA591DCC8FB632FE347AEE9CC04FEE98CE45E92089DE28B7A10772777F'
        'scripts/a349-catalog-supplement.sql' = 'D93F0E91467D450F65AF7CF47A7E5677113C3E24C9B44D73389CCCA161CE53B2'
    }
    foreach ($file in $seals.Keys) {
        if ((Get-FileHash -LiteralPath (Join-Path $repo $file)).Hash -cne $seals[$file]) {
            throw 'A349 source seal mismatch.'
        }
    }
    $capture = Join-Path $backup 'A342-Personal'
    $manifest = Join-Path $capture 'capture-run.json'
    if ((Get-FileHash -LiteralPath $manifest).Hash -cne 'D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431') {
        throw 'A342 capture manifest mismatch.'
    }
    $original = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
    foreach ($part in 'households', 'profiles', 'memberships') {
        if ((Get-FileHash -LiteralPath (Join-Path $capture "$part.json.dpapi")).Hash -cne $original.files.$part) {
            throw 'A342 capture seal mismatch.'
        }
    }
    if (!(Test-Path -LiteralPath (Join-Path $backup 'A347-Auth-Hosted.attempt') -PathType Leaf)) {
        throw 'A347 attempt evidence missing.'
    }
    $result.failureStage = 'ca_file_missing'
    $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
    if (!(Test-Path -LiteralPath $CaPath -PathType Leaf)) { throw 'Approved CA file unavailable.' }
    $result.failureStage = 'ca_validation'
    . (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
    $tls = Get-A325TlsConfiguration $CaPath
    if ($tls.Host -cne $pooler -or $tls.Port -ne 5432 -or $tls.Mode -cne 'verify-full' -or
        $tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA') {
        throw 'CA or TLS configuration mismatch.'
    }
    $result.failureStage = 'database_url_validation'
    $uri = $null
    if (![uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$uri)) {
        throw 'Approved DATABASE_URL must be available.'
    }
    $login = $uri.UserInfo -split ':', 2
    if ($uri.Scheme -notin 'postgres', 'postgresql' -or $uri.Host -cne $pooler -or $uri.Port -ne 5432 -or
        $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $login.Count -ne 2 -or
        $login[0] -cne "postgres.$project" -or !$login[1]) { throw 'Unapproved pooler URI.' }
    $result.failureStage = 'psql_availability'
    $psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe'
    if (!(Test-Path -LiteralPath $psql -PathType Leaf)) { throw 'psql unavailable.' }
    $result.verdict = 'BLOCKED_PRECHECK'
    $result.failureStage = 'catalog_protocol_preparation'
    $sql = New-A349CatalogProtocol $PSScriptRoot $utf8
    if ($PreflightOnly) {
        $result.verdict = 'LOCAL_PREFLIGHT_READY'
        $result.failureStage = $null
        $result | ConvertTo-Json -Depth 5
        exit 0
    }
    $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
    $result.failureStage = 'approved_pooler_dns'
    $address = [Net.Dns]::GetHostAddresses($pooler) |
        Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
    if (!$address) { throw 'Approved pooler did not resolve to IPv4.' }
    $result.verdict = 'BLOCKED_PRECHECK'
    $result.failureStage = 'client_preparation'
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
    New-Item -ItemType Directory -Path $folder | Out-Null
    $result.failureStage = 'client_session'
    $result.verdict = 'BLOCKED_SESSION_ERROR'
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
    if (!$client.WaitForExit(135000)) { throw 'Client timed out.' }
    $result.closed = $true
    $output = $stdout.GetAwaiter().GetResult()
    Set-A349SessionEvidence $result $output ($stderr.GetAwaiter().GetResult()) $client.ExitCode
    $lines = $output -split '\r?\n'
    if ($result.sessionCount -ne 1) { throw 'No session marker.' }
    if (!$result.transactionStarted) {
        $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
        $result.failureStage = 'begin_read_only'
        throw 'Transaction did not start.'
    }
    if ($lines -ccontains 'A349_READ_ONLY_REJECTED') {
        $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
        $result.readOnly = $false
        $result.failureStage = 'read_only_guard'
        throw 'Read-only mode was rejected.'
    }
    $result.verdict = 'BLOCKED_SESSION_ERROR'
    $result.failureStage = 'identity_probe'
    $identity = Get-A349Record $lines 'A349_IDENTITY'
    $result.destinationVerified = $identity.approved
    $result.readOnly = $identity.readOnly
    $result.serverVersionNumber = $identity.serverVersionNumber
    if (!$result.destinationVerified) {
        $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
        throw 'Destination guard failed.'
    }
    if (!$result.readOnly) {
        $result.verdict = 'BLOCKED_TARGET_OR_READ_ONLY'
        throw 'Read-only mode was not established.'
    }

    $result.failureStage = 'catalog_inventory'
    if ($lines -ccontains 'A349_STAGE supplement') { $result.failureStage = 'catalog_supplement' }
    $catalog = @($lines | Where-Object { $_.StartsWith('{', [StringComparison]::Ordinal) })
    if ($catalog.Count -lt 1 -or $catalog.Count -gt 2) { throw 'Missing inventory protocol records.' }
    $result.verdict = 'BLOCKED_INVENTORY_INCOMPLETE'
    $inventory = $catalog[0] | ConvertFrom-Json
    if ($inventory.relations.Count -eq 0) { throw 'Catalog shape mismatch.' }
    if (($catalog -join '') -match '(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:postgres|postgresql)://|sb_(?:secret|publishable)_') {
        throw 'Catalog privacy guard rejected evidence.'
    }
    $catalogFile = Join-Path $folder 'catalog.jsonl'
    [IO.File]::WriteAllLines($catalogFile, [string[]]$catalog, $utf8)
    $result.catalogSha256 = (Get-FileHash -LiteralPath $catalogFile).Hash
    $result.relations = $inventory.relations.Count
    $result.dependencies = $inventory.dependencies.Count
    if ($catalog.Count -ne 2 -or $client.ExitCode -ne 0 -or !$result.rollback -or
        $result.serverSqlStates.Count -gt 0 -or $result.clientError) {
        $result.verdict = 'BLOCKED_SESSION_ERROR'
        throw 'Partial inventory preserved.'
    }
    $supplement = $catalog[1] | ConvertFrom-Json
    if (!$supplement.PSObject.Properties['expectedLedgerPresent']) { throw 'Supplement shape mismatch.' }
    $result.expectedLedgerPresent = $supplement.expectedLedgerPresent
    $result.verdict = 'PENDING_LOCAL_RECONCILIATION'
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
$json = $result | ConvertTo-Json -Depth 5
if ($started) { [IO.File]::WriteAllText((Join-Path $folder 'status.json'), $json, $utf8) }
$json
if ($result.verdict -ne 'PENDING_LOCAL_RECONCILIATION') { exit 1 }

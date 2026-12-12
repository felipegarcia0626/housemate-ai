param([switch]$R3)
$ErrorActionPreference = 'Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') { throw 'Run in your regular Windows PowerShell.' }
$repo = Split-Path -Parent $PSScriptRoot
$project = 'ikrnstbdpthdejiqrzoz'
$pooler = 'aws-0-us-east-1.pooler.supabase.com'
$package = Join-Path $repo 'deployment/housemate'
$manifest = Join-Path $package 'manifest.json'
if ((Get-FileHash -LiteralPath $manifest).Hash -ne '6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB') { throw 'Manifest hash mismatch.' }
$sealed = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
foreach ($entry in @(@{file=$sealed.baseline; hash=$sealed.baselineSha256}, @{file=$sealed.categories.artifact; hash=$sealed.categories.sha256})) {
    if ((Get-FileHash -LiteralPath (Join-Path $package $entry.file)).Hash -ne $entry.hash) { throw 'Package hash mismatch.' }
}
if (!(Select-String -LiteralPath (Join-Path $repo 'docs/architecture/a3-24-postgresql-17-baseline-rehearsal.md') -SimpleMatch 'Veredicto actual `PASS_POSTGRESQL_17`' -Quiet)) { throw 'A3.24 pass missing.' }

Push-Location $repo
try {
    $destination = 'const e=require("@next/env").loadEnvConfig(process.cwd(),true,{info(){},error(){}}).combinedEnv;const ref="ikrnstbdpthdejiqrzoz",url="https://"+ref+".supabase.co";console.log(e.E2E_ALLOWED_SUPABASE_PROJECT_REF===ref&&[url,url+"/"].includes(e.E2E_SUPABASE_URL)?"APPROVED":"REJECTED")' | & node.exe -
    if ($LASTEXITCODE -ne 0 -or $destination -cne 'APPROVED') { throw 'E2E destination mismatch.' }
} finally { Pop-Location }
$uri = $null
if (![uri]::TryCreate($env:DATABASE_URL,[UriKind]::Absolute,[ref]$uri)) { throw 'DATABASE_URL unavailable or invalid in this session.' }
$pair = $uri.UserInfo -split ':',2
if ($uri.Scheme -notin 'postgres','postgresql' -or $uri.Host -cne $pooler -or $uri.Port -ne 5432 -or
    $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $pair.Count -ne 2 -or
    $pair[0] -cne "postgres.$project" -or !$pair[1]) { throw 'Unapproved PostgreSQL endpoint.' }
$psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe'
$ca = 'C:/Program Files/Git/mingw64/ssl/certs/ca-bundle.crt'
if ($R3) {
    . (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
    $tls = Get-A325TlsConfiguration (Join-Path $env:USERPROFILE 'Downloads/prod-ca-2021.crt')
    if ($tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA') { throw 'HouseMate CA fingerprint mismatch.' }
    $ca = $tls.CaPath.Replace('\','/')
}
if (!(Test-Path -LiteralPath $psql) -or !(Test-Path -LiteralPath $ca)) { throw 'psql or trusted CA bundle missing.' }
$ip = [Net.Dns]::GetHostAddresses($pooler) | Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
if (!$ip) { throw 'No IPv4 address for approved pooler.' }

$run = 'R1'
if ($R3) { $run = 'R3' }
$out = Join-Path $env:LOCALAPPDATA "HouseMateBackups/A325-$run"
if (Test-Path -LiteralPath $out) { throw "A325-$run already reserved. Do not repeat." }
New-Item -ItemType Directory -Path $out | Out-Null
$sql = Join-Path $out 'inventory.sql'
$catalog = [IO.File]::ReadAllText((Join-Path $repo 'scripts/sql-reference-catalog.sql'))
# Match the same projection on the local baseline for a definition comparison.
$catalog = $catalog.Replace("'definition', pg_get_functiondef(p.oid)", "'definitionSha256', encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex')")
$catalog = $catalog.Replace("'configuration', proconfig", "'searchPath', (SELECT v FROM unnest(proconfig) v WHERE v LIKE 'search_path=%' LIMIT 1)")
$catalog = $catalog.Replace("THEN pg_get_viewdef(oid) END", "THEN encode(sha256(convert_to(pg_get_viewdef(oid),'UTF8')),'hex') END")
$start = @'
BEGIN READ ONLY;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SET LOCAL statement_timeout = '45s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
SELECT row_to_json(s) FROM (SELECT current_database() AS database, current_user AS role,
 session_user AS session_role, current_schema() AS schema, current_setting('transaction_read_only') AS read_only,
 version() AS version, current_setting('server_version') AS server_version,
 current_setting('server_version_num') AS server_version_num, inet_server_addr() AS address,
 inet_server_port() AS port, pg_is_in_recovery() AS recovery) s;
SELECT current_database()='postgres' AND current_user='postgres' AND session_user='postgres'
 AND current_setting('transaction_read_only')='on' AND NOT pg_is_in_recovery() AS approved \gset
\if :approved
SET LOCAL search_path = pg_catalog;
SELECT jsonb_build_object('ledger_catalog',coalesce(jsonb_agg(jsonb_build_object(
 'schema',n.nspname,'table',c.relname,'kind',c.relkind,'column',a.attname,'type',format_type(a.atttypid,a.atttypmod))
 ORDER BY n.nspname,c.relname,a.attnum),'[]')) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
 WHERE n.nspname='supabase_migrations' OR (c.relname='schema_migrations' AND n.nspname NOT LIKE 'pg_%');
SELECT EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname='supabase_migrations' AND c.relname='schema_migrations' AND c.relkind='r'
 AND a.attname='version' AND a.attnum>0 AND NOT a.attisdropped
 AND a.atttypid IN ('text'::regtype,'varchar'::regtype)) AS known_ledger \gset
\if :known_ledger
SELECT jsonb_build_object('ledger',coalesce(jsonb_agg(record ORDER BY record->>'version'),'[]')) FROM
 (SELECT (SELECT jsonb_object_agg(key,value) FROM jsonb_each(to_jsonb(m))
  WHERE key IN ('version','name','created_at','updated_at','applied_at','executed_at','inserted_at')) AS record
  FROM supabase_migrations.schema_migrations m) q;
\else
\echo LEDGER_STRUCTURE_UNVERIFIED
\endif
'@
$end = @'
\else
\echo IDENTITY_OR_READONLY_GUARD_FAILED
\endif
ROLLBACK;
\echo A325_R1_ROLLBACK_COMPLETE
'@
[IO.File]::WriteAllText($sql, "$start`n$catalog`n$end`n")
$connection = "host=$pooler hostaddr=$ip port=5432 dbname=postgres user=postgres.$project sslmode=verify-full sslrootcert='$ca' ssl_min_protocol_version=TLSv1.2 gssencmode=disable connect_timeout=10 client_encoding=UTF8"
$info = [Diagnostics.ProcessStartInfo]::new()
$info.FileName = $psql
$info.Arguments = '-X -w -At -v ON_ERROR_STOP=1 -d "' + $connection + '" -f "' + $sql + '"'
$info.UseShellExecute = $false
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$info.StandardOutputEncoding = [Text.Encoding]::UTF8
foreach ($key in @($info.EnvironmentVariables.Keys | Where-Object { $_ -like 'PG*' })) { $info.EnvironmentVariables.Remove($key) }
$info.EnvironmentVariables['PGPASSWORD'] = [uri]::UnescapeDataString($pair[1])
$secrets = @($env:DATABASE_URL, $pair[1], [uri]::UnescapeDataString($pair[1]))
try {
    $proc = [Diagnostics.Process]::Start($info)
} catch {
    if ($R3) {
        $capture = New-A325TlsEvidence $tls '' $null $_.Exception $secrets
        [IO.File]::WriteAllText((Join-Path $out 'tls-diagnostic.json'), ($capture | ConvertTo-Json -Depth 7))
        throw "psql failed to start. Evidence: $out"
    }
    throw
}
$info.EnvironmentVariables.Remove('PGPASSWORD')
try {
    $stdout = $proc.StandardOutput.ReadToEndAsync()
    $stderr = $proc.StandardError.ReadToEndAsync()
    $proc.WaitForExit()
    $output = $stdout.GetAwaiter().GetResult()
    $errorText = $stderr.GetAwaiter().GetResult()
    if ($R3) {
        # A failed connection emits no SQL output. Keep SQL diagnostics out of TLS evidence.
        $native = ''
        if ($proc.ExitCode -eq 2 -and !$output) { $native = $errorText }
        $capture = New-A325TlsEvidence $tls $native $proc.ExitCode $null $secrets
        [IO.File]::WriteAllText((Join-Path $out 'tls-diagnostic.json'), ($capture | ConvertTo-Json -Depth 7))
    }
    $failureType = if (!$errorText) { 'none' } elseif ($errorText -match '10013') { 'tcp_denied' } elseif ($errorText -match 'authentication failed|autenticaci') { 'authentication' } elseif ($errorText -match 'certificate|certificado') { 'tls_certificate' } else { 'other' }
    [IO.File]::WriteAllText((Join-Path $out 'remote.jsonl'), $output)
    $summary = "A325_${run}_EXIT=$($proc.ExitCode) A325_${run}_ERROR_CLASS=$failureType A325_${run}_ROLLBACK=$($output -match '(?m)^A325_R1_ROLLBACK_COMPLETE\r?$')"
    [IO.File]::WriteAllText((Join-Path $out 'status.txt'), $summary)
    Write-Output $summary
    Write-Output "A325_${run}_EVIDENCE=$out"
} finally { $proc.Dispose() }

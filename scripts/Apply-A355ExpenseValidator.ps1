#requires -Version 7.0
param([Parameter(Mandatory)][string]$CaPath,[switch]$Apply0067)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
    throw 'Use the operator PowerShell. No connection attempted.'
}
. (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
. (Join-Path $PSScriptRoot 'a354-psql-client.ps1')
$tls=Get-A325TlsConfiguration $CaPath
$uri=$null
$target='aws-0-us-east-1.pooler.supabase.com'
$login='postgres.ikrnstbdpthdejiqrzoz'
if ($tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA' -or
    ![uri]::TryCreate($env:DATABASE_URL,[UriKind]::Absolute,[ref]$uri)) { throw 'CA or URL rejected.' }
$parts=$uri.UserInfo -split ':',2
if ($uri.Scheme -notin 'postgres','postgresql' -or $uri.Host -cne $target -or $uri.Port -ne 5432 -or
    $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $parts.Count -ne 2 -or
    $parts[0] -cne $login -or !$parts[1]) { throw 'Destination rejected.' }
$version=if ($Apply0067) { '0067' } else { '0066' }
$name=if ($Apply0067) { '0067_secure_deferred_expense_item_validation.sql' } else { '0066_secure_deferred_expense_distribution_validation.sql' }
$migration=Join-Path (Split-Path $PSScriptRoot) "database/migrations/$name"
$seal=if ($Apply0067) { '20A45F73DB9783CE25D7B345C237E700F4E267E981CCE73971CDB0ACE3BB9D8C' } else { 'C3D48C8EBCD14409ECB1599932641DC20E4CEE9E3D532506E0A12496CA849F42' }
if ((Get-FileHash -LiteralPath $migration).Hash -cne $seal) { throw "$version seal mismatch." }
$migrationText=[IO.File]::ReadAllText($migration)
$match=[regex]::Match($migrationText,'\ABEGIN;\s*(.*?)\s*COMMIT;\s*\z',[Text.RegularExpressions.RegexOptions]::Singleline)
if (!$match.Success) { throw "$version boundary mismatch." }
$headers=& curl.exe --silent --show-error --max-time 20 --dump-header - --output NUL --request POST --header 'Content-Length: 0' --url 'https://housemate-ai.vercel.app/api/webhooks/whatsapp'
$headerText=$headers -join "`n"
if ($LASTEXITCODE -ne 0 -or $headerText -notmatch '(?m)^HTTP/\S+\s+403\b' -or
    $headerText -notmatch '(?im)^X-Vercel-Mitigated:[ \t]*deny[ \t]*\r?$') { throw 'WhatsApp WAF not verified.' }
$address=[Net.Dns]::GetHostAddresses($target) | Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
if (!$address) { throw 'Approved host did not resolve.' }
$identity=@'
SET LOCAL search_path TO pg_catalog;
SET LOCAL statement_timeout TO '20s';
SELECT 1 / CASE WHEN current_database()='postgres' AND current_user='postgres'
 AND session_user='postgres' AND inet_server_port()=5432 AND NOT pg_is_in_recovery()
 AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999 THEN 1 ELSE 0 END;
'@
$bodyCheck=@'
SELECT 1 / CASE WHEN EXISTS (
    SELECT FROM pg_proc p WHERE p.oid='public.fn_validate_expense_distributions()'::regprocedure
      AND p.proowner='postgres'::regrole AND p.prorettype='trigger'::regtype
      AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='3b1fb4dd7c251d6f3f88605754f9d9c26d6a67dcc4b692af6e0f008bc3e09e5a'
) AND (SELECT count(*) FROM pg_trigger WHERE tgfoid='public.fn_validate_expense_distributions()'::regprocedure
      AND tginitdeferred AND tgdeferrable AND tgenabled='O'
      AND tgrelid IN ('public.tb_expenses'::regclass,'public.tb_expense_distributions'::regclass))=2
  AND has_table_privilege('postgres','public.tb_expenses','SELECT')
  AND has_table_privilege('postgres','public.tb_expense_distributions','SELECT')
  AND has_table_privilege('postgres','public.tb_household_members','SELECT')
THEN 1 ELSE 0 END;
'@
$verify=@'
SELECT 1 / CASE WHEN EXISTS (
    SELECT FROM pg_proc p WHERE p.oid='public.fn_validate_expense_distributions()'::regprocedure
      AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']
) AND NOT EXISTS (
    SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role_name)
    WHERE has_function_privilege(r.role_name,'public.fn_validate_expense_distributions()','EXECUTE')
) AND NOT EXISTS (
    SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid='public.fn_validate_expense_distributions()'::regprocedure AND a.grantee=0
      AND a.privilege_type='EXECUTE'
) AND NOT EXISTS (
    SELECT FROM unnest(ARRAY['anon','authenticated']) r(role_name)
    CROSS JOIN unnest(ARRAY['public.tb_expenses','public.tb_expense_distributions']) t(table_name)
    WHERE has_table_privilege(r.role_name,t.table_name,'SELECT,INSERT,UPDATE,DELETE')
) THEN 1 ELSE 0 END;
'@
$guard=@'
SET LOCAL lock_timeout TO '5s';
LOCK TABLE public.tb_expenses, public.tb_expense_distributions IN SHARE ROW EXCLUSIVE MODE;
SELECT 1 / CASE WHEN EXISTS (SELECT FROM pg_proc p
    WHERE p.oid='public.fn_validate_expense_distributions()'::regprocedure
      AND NOT p.prosecdef AND p.proconfig IS NULL) THEN 1 ELSE 0 END;
'@
$prerequisite=''
if ($Apply0067) {
    # Check the unchanged 0066 contract before and after applying 0067.
    $prerequisite=$bodyCheck + "`n" + $verify
    $bodyCheck=$bodyCheck.Replace('fn_validate_expense_distributions','fn_validate_expense_item_total').Replace('tb_expense_distributions','tb_expense_items').Replace('3b1fb4dd7c251d6f3f88605754f9d9c26d6a67dcc4b692af6e0f008bc3e09e5a','ff66c1a096bdfb74d64b1f338002f7f8a60d429b45f5eef8e995c181a735318b')
    $verify=$verify.Replace('fn_validate_expense_distributions','fn_validate_expense_item_total').Replace('tb_expense_distributions','tb_expense_items')
    $guard=$guard.Replace('fn_validate_expense_distributions','fn_validate_expense_item_total').Replace('tb_expense_distributions','tb_expense_items')
}
$folder=Join-Path $env:LOCALAPPDATA ("HouseMateBackups/A355-$version-"+[guid]::NewGuid().ToString('N'))
$null=New-Item -ItemType Directory -Path $folder
$utf8=[Text.UTF8Encoding]::new($false)
$apply=Join-Path $folder 'apply.psql'
$post=Join-Path $folder 'verify.psql'
[IO.File]::WriteAllLines($apply,[string[]]@('BEGIN;','\echo A354_BEGIN_CONFIRMED',$identity,$guard,$prerequisite,$bodyCheck,
    $match.Groups[1].Value,$bodyCheck,$verify,$prerequisite,'\echo A354_VALIDATED_BEFORE_COMMIT',
    '\echo A354_COMMIT_REQUESTED','COMMIT;','\echo A354_COMMIT_ACKNOWLEDGED'),$utf8)
[IO.File]::WriteAllLines($post,[string[]]@('BEGIN READ ONLY;',$identity,$bodyCheck,$verify,$prerequisite,
    'ROLLBACK;','\echo A354_POST_COMMIT_VERIFIED'),$utf8)
$settings=@{SystemRoot=$env:SystemRoot;PGHOST=$target;PGHOSTADDR=$address.IPAddressToString;PGPORT='5432';PGDATABASE='postgres';PGUSER=$login;
    PGSSLMODE='verify-full';PGSSLROOTCERT=$tls.CaPath;PGSSLMINPROTOCOLVERSION='TLSv1.2';PGGSSENCMODE='disable';
    PGCONNECT_TIMEOUT='10';PGPASSWORD=[uri]::UnescapeDataString($parts[1])}
function Run-Operation([string]$path,[string]$stage) {
    $result=Invoke-A354PsqlFile $path '' $settings 60000
    if ($result.PrivateDiagnostics) {
        Add-Type -AssemblyName System.Security
        $bytes=$utf8.GetBytes($result.PrivateDiagnostics)
        try {
            [IO.File]::WriteAllBytes((Join-Path $folder "$stage.stderr.dpapi"),
                [Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser'))
        } finally { [Array]::Clear($bytes,0,$bytes.Length) }
    }
    $result.PSObject.Properties.Remove('PrivateDiagnostics')
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $folder "$stage.json") -Encoding UTF8
    $result
}
try {
    $result=Run-Operation $apply 'apply'
    if ($result.Code -ne 0 -or !$result.Commit) { throw "$version COMMIT not confirmed. Preserve evidence and do not retry." }
    $check=Run-Operation $post 'post'
    if ($check.Code -ne 0 -or !$check.Verified -or !$check.Rollback) { throw "$version committed but independent verification failed." }
    Write-Output "A355_$version=COMMITTED_AND_VERIFIED"
} finally {
    $settings.Remove('PGPASSWORD')
    Write-Output "A355_${version}_EVIDENCE=$folder"
}

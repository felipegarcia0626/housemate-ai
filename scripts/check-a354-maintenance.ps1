[CmdletBinding()]
param([Parameter(Mandatory)][string]$CaPath,[switch]$VerifyCutoverOutcome,[switch]$CatalogDifferential,[switch]$WhatsAppIdentity,[guid]$ExpenseId)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$expenseLookup = $PSBoundParameters.ContainsKey('ExpenseId')
if (@($CatalogDifferential, $WhatsAppIdentity, $expenseLookup).Where({$_}).Count -gt 1) { throw 'Select a single additional query scope.' }
if ([Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') {
    throw 'Use the operator PowerShell. No connection attempted.'
}
. (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
$tls = Get-A325TlsConfiguration $CaPath
$target = 'aws-0-us-east-1.pooler.supabase.com'
$login = 'postgres.ikrnstbdpthdejiqrzoz'
$uri = $null
if ($tls.CaSha256 -cne '807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA' -or
    ![uri]::TryCreate($env:DATABASE_URL,[UriKind]::Absolute,[ref]$uri)) { throw 'CA or URL check failed.' }
$parts = $uri.UserInfo -split ':',2
if ($uri.Scheme -notin 'postgres','postgresql' -or $uri.Host -cne $target -or $uri.Port -ne 5432 -or
    $uri.AbsolutePath -cne '/postgres' -or $uri.Query -or $uri.Fragment -or $parts.Count -ne 2 -or
    $parts[0] -cne $login -or !$parts[1]) { throw 'Unapproved database route.' }
$address = [Net.Dns]::GetHostAddresses($target) | Where-Object AddressFamily -eq InterNetwork | Select-Object -First 1
if (!$address) { throw 'Approved host did not resolve.' }
$sql = @'
\set VERBOSITY sqlstate
BEGIN READ ONLY;
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;
SET LOCAL search_path TO pg_catalog;
SET LOCAL statement_timeout='10s';
SELECT current_setting('transaction_read_only')='on' AND current_database()='postgres'
  AND current_user='postgres' AND session_user='postgres'
  AND inet_server_port()=5432 AND NOT pg_is_in_recovery() AS approved \gset
\if :approved
SELECT jsonb_build_object(
 'checkedAt',clock_timestamp(),
 'destinationVerified',true,'readOnly',true,
 'otherActiveOrOpenTransaction',count(*) FILTER (WHERE state IS DISTINCT FROM 'idle' AND state IS NOT NULL OR xact_start IS NOT NULL),
 'otherOpaqueSessions',count(*) FILTER (WHERE state IS NULL),
 'cronInstalled',EXISTS(SELECT FROM pg_extension WHERE extname='pg_cron'),
 'otherPreparedTransactions',(SELECT count(*) FROM pg_prepared_xacts WHERE database=current_database())
)
FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()
  AND backend_type IN ('client backend','background worker','logical replication worker','pg_cron worker');
\endif
ROLLBACK;
\echo A354_ACTIVITY_ROLLBACK
'@
if ($CatalogDifferential) { $VerifyCutoverOutcome = $true }
if ($VerifyCutoverOutcome) {
    $sql = $sql.Replace(" 'cronInstalled',EXISTS", @'
 'cutoverSignals',jsonb_build_object(
   'newTablesPresent',(SELECT count(*) FROM unnest(ARRAY[
     'tb_whatsapp_links','tb_whatsapp_link_challenges','tb_whatsapp_link_events',
     'tb_whatsapp_link_attempt_buckets','tb_whatsapp_event_receipts','tb_whatsapp_admission_gate',
     'tb_whatsapp_event_forensic_evidence','tb_whatsapp_event_forensic_proposal_refs',
     'tb_whatsapp_legacy_identity_retirements']) AS t(name)
     WHERE to_regclass('public.'||name) IS NOT NULL),
   'categories',(SELECT count(*) FROM public.tb_categories),
   'anonTruncate',has_table_privilege('anon','public.tb_notifications','TRUNCATE'),
   'authenticatedTruncate',has_table_privilege('authenticated','public.tb_notifications','TRUNCATE'),
   'authenticatedReadAtUpdate',has_column_privilege('authenticated','public.tb_notifications','read_at','UPDATE'),
   'realtimeMembership',EXISTS(SELECT FROM pg_publication p JOIN pg_publication_rel r ON r.prpubid=p.oid
     WHERE p.pubname='supabase_realtime' AND r.prrelid='public.tb_notifications'::regclass)
 ),
 'cronInstalled',EXISTS
'@)
}
if ($CatalogDifferential) {
    . (Join-Path $PSScriptRoot 'a354-catalog-differential.ps1')
    $root = Join-Path $env:LOCALAPPDATA 'HouseMateBackups'
    $artifact = Join-Path $root 'A354-cutover-d949bbb061764429b5cdd238bb98ed8f/transaction.psql'
    $differential = New-A354CatalogDifferential $artifact
    $sql = $sql.Replace('\endif', "SET LOCAL statement_timeout='45s';`n$differential`n\endif")
}
if ($WhatsAppIdentity) {
    $identityQuery = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a355-whatsapp-identity.sql'))
    $sql = $sql.Replace('\endif', ($identityQuery + "`n\endif"))
}
if ($expenseLookup) {
    $lookup = @"
SELECT jsonb_build_object(
  'existsInPersonal', EXISTS (SELECT FROM public.tb_expenses e JOIN public.tb_households h ON h.id=e.household_id
    WHERE e.id='$ExpenseId'::uuid AND h.name COLLATE "C"='Personal'),
  'createdAt', e.created_at, 'updatedAt', e.updated_at, 'totalAmount', e.total_amount,
  'itemCount', (SELECT count(*) FROM public.tb_expense_items i WHERE i.expense_id=e.id)
)
FROM (SELECT 1) singleton
LEFT JOIN public.tb_expenses e ON e.id='$ExpenseId'::uuid
 AND EXISTS (SELECT FROM public.tb_households h WHERE h.id=e.household_id AND h.name COLLATE "C"='Personal');
"@
    $sql = $sql.Replace('\endif', ($lookup + "`n\endif"))
}
$info = [Diagnostics.ProcessStartInfo]::new('C:/Program Files/PostgreSQL/17/bin/psql.exe','-X -w -At -v ON_ERROR_STOP=1 -f -')
if ($CatalogDifferential) {
    $queryFile = Join-Path $root ('A354-catalog-probe-' + [guid]::NewGuid().ToString('N') + '.psql')
    [IO.File]::WriteAllText($queryFile,$sql,[Text.UTF8Encoding]::new($false))
    $info.Arguments = '-X -w -At -v ON_ERROR_STOP=1 -f "' + $queryFile + '"'
}
$info.UseShellExecute = $false
$info.RedirectStandardInput = $true
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$info.EnvironmentVariables.Clear()
$config = @{
    SystemRoot=$env:SystemRoot; PGHOST=$target; PGHOSTADDR=$address.IPAddressToString
    PGPORT='5432'; PGDATABASE='postgres'; PGUSER=$login; PGSSLMODE='verify-full'
    PGSSLROOTCERT=$tls.CaPath; PGSSLMINPROTOCOLVERSION='TLSv1.2'; PGGSSENCMODE='disable'; PGCONNECT_TIMEOUT='10'
    PGPASSWORD=[uri]::UnescapeDataString($parts[1])
}
foreach ($key in $config.Keys) { $info.EnvironmentVariables[$key]=$config[$key] }
$client = [Diagnostics.Process]::Start($info)
try {
    $null = $info.EnvironmentVariables.Remove('PGPASSWORD')
    $output = $client.StandardOutput.ReadToEndAsync()
    $errorOutput = $client.StandardError.ReadToEndAsync()
    if (!$CatalogDifferential) { $client.StandardInput.WriteLine($sql) }
    $client.StandardInput.Close()
    $timeout = if ($CatalogDifferential) { 110000 } else { 30000 }
    if (!$client.WaitForExit($timeout)) { throw 'Activity preflight timed out.' }
    $raw = $output.GetAwaiter().GetResult()
    $diagnostic = $errorOutput.GetAwaiter().GetResult()
    $rows = @($raw -split '\r?\n' | Where-Object { $_.StartsWith('{') })
    $expectedRows = if ($CatalogDifferential) { 3 } elseif ($WhatsAppIdentity -or $expenseLookup) { 2 } else { 1 }
    if ($client.ExitCode -ne 0 -or $rows.Count -ne $expectedRows -or $raw -notmatch '(?m)^ROLLBACK\r?\nA354_ACTIVITY_ROLLBACK\r?$') {
        $codes = @([regex]::Matches($diagnostic,'(?:ERROR|FATAL):\s+([0-9A-Z]{5})\s*$',[Text.RegularExpressions.RegexOptions]::Multiline) | ForEach-Object { $_.Groups[1].Value })
        throw "Activity preflight failed. psql=$($client.ExitCode) SQLSTATE=$($codes -join ',')"
    }
    $check = $rows[0] | ConvertFrom-Json
    $check | Add-Member NoteProperty rollback $true
    $check | Add-Member NoteProperty closed $true
    if ($WhatsAppIdentity) {
        $check | Add-Member NoteProperty whatsappIdentity ($rows[1] | ConvertFrom-Json)
    }
    if ($expenseLookup) {
        $check | Add-Member NoteProperty expense ($rows[1] | ConvertFrom-Json)
    }
    if ($CatalogDifferential) {
        $path = Join-Path $root ('A354-catalog-diff-' + [guid]::NewGuid().ToString('N') + '.jsonl')
        [IO.File]::WriteAllLines($path,[string[]]$rows,[Text.UTF8Encoding]::new($false))
        $check | Add-Member NoteProperty differentialEvidence $path
        $check | Add-Member NoteProperty differentialSha256 (Get-FileHash -LiteralPath $path).Hash
        $check | Add-Member NoteProperty differentialSummary @(
            foreach ($entry in $rows[1..2]) {
                $record = $entry | ConvertFrom-Json
                [pscustomobject]@{projection=$record.projection;orderOnly=$record.orderOnly;shapeDifferences=$record.shapeDifferences;
                    differences=@($record.differences | Group-Object collection,side | Select-Object Name,Count)}
            }
        )
    }
    $check | ConvertTo-Json
    if ($check.otherActiveOrOpenTransaction -or $check.otherOpaqueSessions -or $check.otherPreparedTransactions -or $check.cronInstalled) {
        throw 'Activity, opaque sessions or Cron require adjudication before backup.'
    }
} finally {
    if (!$client.HasExited) { $client.Kill(); $client.WaitForExit() }
    $client.Dispose()
}

param([Parameter(Mandatory)][string]$CaPath,[switch]$ExecuteAuthorizedCutover,[switch]$AuthorizedThirdAttempt,
      [switch]$ConfirmNoHouseMateWritesSinceBackup)
#requires -Version 7.0
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if (!$ExecuteAuthorizedCutover -or !$AuthorizedThirdAttempt -or !$ConfirmNoHouseMateWritesSinceBackup -or
    [Security.Principal.WindowsIdentity]::GetCurrent().Name -match 'CodexSandbox') { throw 'Run from the original Windows account with the third-attempt and backup-freshness switches.' }
. (Join-Path $PSScriptRoot 'a325-tls-diagnostic.ps1')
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
$root=Join-Path $env:LOCALAPPDATA 'HouseMateBackups'
$oldMarker=Join-Path $root 'A354-cutover.attempt'
$oldRun=Join-Path $root 'A354-cutover-caa11edd6361401585a90ffde067dfa7'
$secondMarker=Join-Path $root 'A354-cutover-second.attempt'
$secondRun=Join-Path $root 'A354-cutover-d949bbb061764429b5cdd238bb98ed8f'
$marker=Join-Path $root 'A354-cutover-third.attempt'
if (!(Test-Path -LiteralPath $oldMarker -PathType Leaf) -or
    [IO.File]::ReadAllText($oldMarker) -cne $oldRun -or
    (Get-FileHash -LiteralPath (Join-Path $oldRun 'transaction.psql')).Hash -cne 'F98FDBB6672B7AC1231794CC506A62F4063FE8059BF8152C1222429FFF79B80F') {
    throw 'Original attempt evidence rejected.'
}
if (!(Test-Path -LiteralPath $secondMarker -PathType Leaf) -or
    [IO.File]::ReadAllText($secondMarker) -cne $secondRun -or
    (Get-FileHash -LiteralPath (Join-Path $secondRun 'transaction.psql')).Hash -cne '42DED22A3585D220B25E32F0F3638801D8B3A2A1A73D827F62EB8AF924F70863' -or
    (Get-FileHash -LiteralPath (Join-Path $secondRun 'execution.json')).Hash -cne 'AA05E38DE9E3D579A456F3D8150BFD2D26CA6912EA316CADFCAEF59180A5B0DC') {
    throw 'Second attempt evidence rejected.'
}
if (Test-Path -LiteralPath $marker) { throw 'Third attempt already reserved. Do not retry.' }
$backup=Join-Path $root 'A354-backup-36d5f4287cb64b369f9ede0cc00141df'
$capture=Join-Path $root 'A354-continuity-9d01d3baa71f4c6184f56fe33e19da69'
$seals=@{}
$seals[(Join-Path $backup 'public-schema.dump')]='E804DE137106D9E10B9B2527AE997D130CDC9BB9C5624733BC0C0969E3C8D417'
$seals[(Join-Path $backup 'data.dump')]='B6FCE335572A90262641753DA891AE857D2A190E5B70B2AA862D1C850E054A50'
$statusPath=Join-Path $capture 'status.json'
$seals[$statusPath]='61E4B4C2E4CCF17434C6DCAD5A302A7415AE523D31736A6308C802393FF3F965'
$recovery=$env:USERPROFILE
$recovery=Join-Path $recovery 'Documents/Codex/A353-00f244c208ad483180867f4d03eeafec/status.json'
$seals[$recovery]='C84A06C763B8D0CC0D0287769C70938BE82D1EEED70E8C9B0CC6B323EC35F1F8'
foreach($path in $seals.Keys){if((Get-FileHash -LiteralPath $path).Hash -cne $seals[$path]){throw 'Evidence seal rejected.'}}
$m=Get-Content -LiteralPath $statusPath -Raw | ConvertFrom-Json
$file=Join-Path $capture 'personal.json.dpapi'
if ($m.state -cne 'CAPTURE_DIGEST_VERIFIED' -or $m.project -cne 'ikrnstbdpthdejiqrzoz' -or !$m.rollback -or !$m.closed -or
    (Get-FileHash -LiteralPath $file).Hash -cne $m.ciphertextSha256) { throw 'Capture rejected.' }
Add-Type -AssemblyName System.Security
$clear=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,'CurrentUser')
$hash=[Security.Cryptography.SHA256]::Create()
try {
    $digest=[BitConverter]::ToString($hash.ComputeHash($clear)).Replace('-','').ToLowerInvariant()
    if ($digest -cne $m.sha256) { throw 'Capture digest rejected.' }
    $doc=ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($clear)) -NoEnumerate
    if ($doc.Count -ne 3 -or @($doc[0]).Count -ne 1) { throw 'Capture shape rejected.' }
    $house=[guid]::ParseExact($doc[0][0].id,'D').ToString('D')
    $owners=@($doc[2] | Where-Object { $_.role -ceq 'OWNER' -and $_.status -ceq 'ACTIVE' })
    if ($owners.Count -ne 1 -or $owners[0].household_id -cne $house) { throw 'Capture owner rejected.' }
    $profile=[guid]::ParseExact($owners[0].user_id,'D').ToString('D')
    $ownerProfiles=@($doc[1] | Where-Object id -ceq $profile)
    if ($ownerProfiles.Count -ne 1) { throw 'Capture profile rejected.' }
    $auth=[guid]::ParseExact($ownerProfiles[0].auth_user_id,'D').ToString('D')
} finally { $hash.Dispose(); [Array]::Clear($clear,0,$clear.Length) }
$headers=& curl.exe --silent --show-error --max-time 20 --dump-header - --output NUL --request POST --header 'Content-Length: 0' --url 'https://housemate-ai.vercel.app/api/webhooks/whatsapp'
$headerText=$headers -join "`n"
if ($LASTEXITCODE -ne 0 -or $headerText -notmatch '(?m)^HTTP/\S+\s+403\b' -or
    $headerText -notmatch '(?im)^X-Vercel-Mitigated:[ \t]*deny[ \t]*\r?$') { throw 'WAF rejected.' }
$activity=& (Join-Path $PSScriptRoot 'check-a354-maintenance.ps1') -CaPath $CaPath | ConvertFrom-Json
if (!$activity.destinationVerified -or !$activity.readOnly -or !$activity.rollback -or !$activity.closed -or
    $activity.cronInstalled -or $activity.otherActiveOrOpenTransaction -or $activity.otherOpaqueSessions -or
    $activity.otherPreparedTransactions) { throw 'Maintenance rejected.' }
$run=Join-Path $root ('A354-cutover-'+[guid]::NewGuid().ToString('N'))
$bundle=& (Join-Path $PSScriptRoot 'New-A354CutoverTransaction.ps1') (Join-Path $root 'A349-Catalog/catalog.jsonl') $run
$guardFile=Join-Path $run 'transaction.psql'
if ($bundle.Hash -cne '6A6867D9C98B5B23E2CABF99EEAC0991FF188F924CB8908203C58386D043158B' -or
    (Get-FileHash -LiteralPath $guardFile).Hash -cne $bundle.Hash -or
    (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'a354-psql-client.ps1')).Hash -cne '7D5156C14A1F557822B2952BDDF37E9F3EB91C959DAD0A8ED8BF96729999E51C') {
    throw 'Execution package seal rejected.'
}
$variables=@("\set personal_id $house","\set profile_id $profile","\set auth_id $auth","\set capture_sha256 $digest","\set expected_digest $digest") -join "`n"
. (Join-Path $PSScriptRoot 'a354-psql-client.ps1')
function Invoke-CutoverSession([string]$SqlPath,[int]$Timeout,[string]$Stage) {
    $settings=@{SystemRoot=$env:SystemRoot;PGHOST=$target;PGPORT='5432';PGDATABASE='postgres';PGUSER=$login;
        PGSSLMODE='verify-full';PGSSLROOTCERT=$tls.CaPath;PGSSLMINPROTOCOLVERSION='TLSv1.2';PGGSSENCMODE='disable';
        PGCONNECT_TIMEOUT='10';PGPASSWORD=[uri]::UnescapeDataString($parts[1])}
    try { $result=Invoke-A354PsqlFile $SqlPath $variables $settings $Timeout }
    finally { $settings.Remove('PGPASSWORD') }
    if ($result.PrivateDiagnostics) {
        $bytes=[Text.Encoding]::UTF8.GetBytes($result.PrivateDiagnostics)
        try {
            $cipher=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
            [IO.File]::WriteAllBytes((Join-Path $run "$Stage.stderr.dpapi"),$cipher)
            $result | Add-Member NoteProperty DiagnosticsProtected $true
        } catch {
            $result | Add-Member NoteProperty DiagnosticsProtected $false
        } finally { [Array]::Clear($bytes,0,$bytes.Length) }
    }
    $result.PSObject.Properties.Remove('PrivateDiagnostics')
    $result
}
$post=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-post-commit.psql'))
$post=$post.Replace('\ir a354-personal-digest.psql',[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-personal-digest.psql')))
$post=$post.Replace('BEGIN READ ONLY;', @'
SELECT 1 AS a354_session_probe \gset
\echo A354_SESSION_OPEN
BEGIN READ ONLY;
\echo A354_BEGIN_CONFIRMED
DO $$ BEGIN
IF current_database() <> 'postgres' OR current_user <> 'postgres' OR session_user <> 'postgres'
   OR inet_server_port() IS DISTINCT FROM 5432 OR pg_is_in_recovery()
THEN RAISE EXCEPTION 'Post-check destination rejected' USING ERRCODE='P3544'; END IF;
END $$;
'@)
$postPath=Join-Path $run 'post-commit.psql'
[IO.File]::WriteAllText($postPath,$post,[Text.UTF8Encoding]::new($false))
$prePath=Join-Path $run 'continuity-preflight.psql'
$pre=@(
    'SELECT 1 AS a354_session_probe \gset'
    '\echo A354_SESSION_OPEN'
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;'
    '\echo A354_BEGIN_CONFIRMED'
    'SET LOCAL search_path TO pg_catalog;'
    'SET LOCAL statement_timeout TO ''30s'';'
    'SELECT 1 / CASE WHEN current_database()=''postgres'' AND current_user=''postgres'' AND session_user=''postgres'' AND inet_server_port()=5432 AND NOT pg_is_in_recovery() AND current_setting(''transaction_read_only'')=''on'' THEN 1 ELSE 0 END;'
    [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'a354-personal-digest.psql'))
    'SELECT 1 / CASE WHEN :''capture_sha256'' = :''expected_digest'' THEN 1 ELSE 0 END;'
    'ROLLBACK;'
    '\echo A354_PREFLIGHT_VERIFIED'
)
[IO.File]::WriteAllLines($prePath,[string[]]$pre,[Text.UTF8Encoding]::new($false))
$preResult=Invoke-CutoverSession $prePath 45000 'preflight'
$preResult | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $run 'preflight.json') -Encoding UTF8
if ($preResult.Code -ne 0 -or !$preResult.Rollback -or !$preResult.ClientExited -or
    !$preResult.SessionOpened -or !$preResult.BeginConfirmed -or !$preResult.PreflightVerified -or $preResult.ClientError) {
    throw "Continuity preflight rejected. Evidence: $run"
}
foreach($path in $seals.Keys){if((Get-FileHash -LiteralPath $path).Hash -cne $seals[$path]){throw 'Evidence seal rejected.'}}
if ((Get-FileHash -LiteralPath $guardFile).Hash -cne $bundle.Hash) { throw 'Transaction changed.' }
$claim=[IO.File]::Open($marker,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try {
    $record=[Text.Encoding]::UTF8.GetBytes($run)
    $claim.Write($record,0,$record.Length)
} finally {$claim.Dispose()}
$status=[ordered]@{state='IN_PROGRESS'; attempt=3; project='ikrnstbdpthdejiqrzoz'; artifactSha256=$bundle.Hash;
    launcherSha256=(Get-FileHash -LiteralPath $PSCommandPath).Hash;
    transportSha256=(Get-FileHash -LiteralPath (Join-Path $PSScriptRoot 'a354-psql-client.ps1')).Hash;
    backupFreshnessConfirmedByOperator=$true; activity=$activity}
$report=Join-Path $run 'execution.json'
try {
    $status | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $report -Encoding UTF8
    $result=Invoke-CutoverSession $guardFile 300000 'cutover'
    $status.transaction=$result
    if (!$result.CommitRequested -and !$result.Commit -and $result.SqlStates -ccontains 'P3541') {
        $status.state='BLOCKED_CUTOVER_PERIMETER_MISMATCH'
        throw 'Catalog guard rejected the target before retirement. Preserve the DPAPI diagnostic. Do not retry.'
    }
    if (!$result.Commit) { throw 'COMMIT unconfirmed. Do not retry.' }
    $status.state='COMMITTED_POSTCHECK_PENDING'
    $status | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $report -Encoding UTF8
    $check=Invoke-CutoverSession $postPath 45000 'post-commit'
    $status.postCommit=$check
    if ($check.Code -ne 0 -or !$check.Verified) { throw 'Post-commit validation failed. Do not retry.' }
    $status.state='PASS_REMOTE_REBUILD_COMPLETED_TRAFFIC_SUSPENDED'
} catch {
    if ($status.state -eq 'IN_PROGRESS') { $status.state='INDETERMINATE' }
    throw
} finally {
    $status | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $report -Encoding UTF8
    Write-Output "A354_EVIDENCE=$run STATE=$($status.state)"
}

param([int]$LoopbackPort,[string]$EvidenceDirectory)
$ErrorActionPreference='Stop'
$bin='C:/Program Files/PostgreSQL/17/bin/psql.exe'
. (Join-Path $PSScriptRoot 'a354-psql-client.ps1')
$settings=@{SystemRoot=$env:SystemRoot;PGHOST='127.0.0.1';PGHOSTADDR='127.0.0.1';PGPORT=[string]$LoopbackPort;
    PGDATABASE='postgres';PGUSER='postgres';PGSSLMODE='disable';PGGSSENCMODE='disable';PGCONNECT_TIMEOUT='3'}
$info=[Diagnostics.ProcessStartInfo]::new($bin,'-X -w -At -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate -f -')
$info.UseShellExecute=$false
$info.RedirectStandardInput=$true
$info.RedirectStandardOutput=$true
$info.RedirectStandardError=$true
$info.EnvironmentVariables.Clear()
foreach($key in $settings.Keys){$info.EnvironmentVariables[$key]=$settings[$key]}
$p=[Diagnostics.Process]::Start($info)
try {
    $stdout=$p.StandardOutput.ReadToEndAsync()
    $stderr=$p.StandardError.ReadToEndAsync()
    $broken=$false
    try {
        $p.StandardInput.WriteLine('SELECT 1/0;')
        $p.StandardInput.WriteLine((' ' * 4194304))
        $p.StandardInput.Close()
    } catch { $broken=$true }
    if (!$p.WaitForExit(10000)) { throw 'Legacy reproduction timed out.' }
    $null=$stdout.GetAwaiter().GetResult()
    if (!$broken -or $p.ExitCode -ne 3 -or $stderr.GetAwaiter().GetResult() -notmatch '\b22012\b') {
        throw 'Legacy pipe failure not reproduced.'
    }
} finally { if (!$p.HasExited) { $p.Kill();$p.WaitForExit() };$p.Dispose() }

$path=Join-Path $EvidenceDirectory 'transport-probe.psql'
function Invoke-TransportProbe([string[]]$Statements,[string]$Prelude='\set a354_probe on') {
    [IO.File]::WriteAllLines($path,$Statements,[Text.UTF8Encoding]::new($false))
    Invoke-A354PsqlFile $path $Prelude $settings 10000
}
$begin=@('SELECT 1 AS connected \gset','\echo A354_SESSION_OPEN','BEGIN;','\echo A354_BEGIN_CONFIRMED')
$ok=Invoke-TransportProbe ($begin+@('CREATE TABLE public.a354_transport_probe(id int);','\echo A354_COMMIT_REQUESTED','COMMIT;','\echo A354_COMMIT_ACKNOWLEDGED'))
if ($ok.Code -ne 0 -or !$ok.SessionOpened -or !$ok.BeginConfirmed -or !$ok.CommitRequested -or !$ok.Commit -or $ok.ClientError) { throw 'Commit telemetry failed.' }
$failure=Invoke-TransportProbe ($begin+@('CREATE TABLE public.a354_should_rollback(id int);','SELECT 1/0;','\echo A354_COMMIT_REQUESTED','COMMIT;','\echo A354_COMMIT_ACKNOWLEDGED'))
if ($failure.Code -ne 3 -or !$failure.BeginConfirmed -or $failure.CommitRequested -or $failure.Rollback -or $failure.SqlStates -cnotcontains '22012' -or $failure.ClientError) { throw 'SQL failure telemetry failed.' }
$rollback=Invoke-TransportProbe ($begin+@('ROLLBACK;'))
if (!$rollback.Rollback -or $rollback.Commit) { throw 'Explicit rollback telemetry failed.' }
$unexpected=Invoke-TransportProbe @('SELECT 1;') ("SELECT 1/0;`n"+(' ' * 4194304))
if ($unexpected.ClientError -cne 'STDIN_PIPE_FAILURE' -or $unexpected.Commit) { throw 'Pipe failure telemetry failed.' }
$post=Invoke-TransportProbe @('BEGIN READ ONLY;','SELECT 1 / CASE WHEN to_regclass(''public.a354_should_rollback'') IS NULL AND to_regclass(''public.a354_transport_probe'') IS NOT NULL THEN 1 ELSE 0 END;','ROLLBACK;','\echo A354_POST_COMMIT_VERIFIED')
if ($post.Code -ne 0 -or !$post.Verified -or !$post.Rollback) { throw 'Observed post-transaction state differs.' }
[ordered]@{ legacyPipeReproduced=$true; legacySqlState='22012'; success=$true; errorBeforeCommit=$true;
    pipeFailureRecorded=$true; rollbackConfirmed=$true; postStateVerified=$true } |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $EvidenceDirectory 'transport-results.json') -Encoding UTF8

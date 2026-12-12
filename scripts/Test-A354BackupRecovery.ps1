param([string]$ArchiveDirectory, [ValidateRange(55000,63999)][int]$LoopbackPort,
      [string]$DataDirectory, [string]$EvidenceDirectory)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$bin = 'C:/Program Files/PostgreSQL/17/bin'
$connection = "hostaddr=127.0.0.1 host=127.0.0.1 port=$LoopbackPort dbname=postgres user=postgres sslmode=disable gssencmode=disable connect_timeout=3"
$directory = (Resolve-Path -LiteralPath $DataDirectory).Path.Replace('\','/')
$identity = & "$bin/psql.exe" -X -w -At -d $connection -c "SELECT current_setting('data_directory'),current_setting('server_version_num'),inet_server_addr(),inet_server_port(),current_setting('listen_addresses'),current_database(),current_user"
if ($LASTEXITCODE -or ($identity -replace '\\','/') -cne "$directory|170012|127.0.0.1|$LoopbackPort|127.0.0.1|postgres|postgres" -or
    $directory -notmatch '/Documents/Codex/A353-[0-9a-f]{32}/data$') { throw 'Disposable target rejected.' }
$schema = Join-Path $ArchiveDirectory 'public-schema.dump'
$data = Join-Path $ArchiveDirectory 'data.dump'
$seals = @{}
$seals[$schema] = 'E804DE137106D9E10B9B2527AE997D130CDC9BB9C5624733BC0C0969E3C8D417'
$seals[$data] = 'B6FCE335572A90262641753DA891AE857D2A190E5B70B2AA862D1C850E054A50'
function Assert-Seals {
    foreach ($file in $seals.Keys) {
        if ((Get-FileHash -LiteralPath $file).Hash -cne $seals[$file]) { throw 'Original archive seal mismatch.' }
    }
}
function Invoke-RecoveryStage([string]$Name, [string]$Executable, [string[]]$Options) {
    $ErrorActionPreference = 'Continue'
    $log = Join-Path $EvidenceDirectory "$Name.log"
    & "$bin/$Executable.exe" @Options *> $log
    if ($LASTEXITCODE -ne 0) { throw "Recovery stage $Name failed ($LASTEXITCODE). Diagnostics are private." }
}
Assert-Seals
try {
    $fixture = @'
DROP SCHEMA public RESTRICT;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE supabase_admin NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, deleted_at timestamptz, banned_until timestamptz);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
CREATE SCHEMA storage;
CREATE TABLE storage.objects(id uuid PRIMARY KEY);
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE PUBLICATION supabase_realtime;
'@
    $common = @('-X','-w','-At','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','-d',$connection)
    Invoke-RecoveryStage 'recovery-fixture' 'psql' ($common + @('-c',$fixture))
    $restore = @('--no-password','--exit-on-error','--single-transaction','--dbname',$connection)
    Invoke-RecoveryStage 'recovery-pre-data' 'pg_restore' ($restore + @('--section=pre-data',$schema))
    Invoke-RecoveryStage 'recovery-data' 'pg_restore' ($restore + @('--data-only',$data))
    $placeholder = 'INSERT INTO auth.users(id) SELECT DISTINCT auth_user_id FROM public.tb_users WHERE auth_user_id IS NOT NULL; ALTER PUBLICATION supabase_realtime ADD TABLE public.tb_notifications;'
    Invoke-RecoveryStage 'recovery-auth-placeholders' 'psql' ($common + @('-c',$placeholder))
    Invoke-RecoveryStage 'recovery-post-data' 'pg_restore' ($restore + @('--section=post-data',$schema))
    $verify = @'
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='public.tb_users'::regclass
                   AND confrelid='auth.users'::regclass AND contype='f' AND convalidated)
       OR EXISTS (SELECT FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace AND NOT convalidated)
       OR NOT EXISTS (SELECT FROM public.tb_households WHERE name COLLATE "C"='Personal')
    THEN RAISE EXCEPTION 'Recovery integrity assertion failed'; END IF;
END $$;
SELECT count(*) AS validated_public_fk FROM pg_constraint
WHERE contype='f' AND connamespace='public'::regnamespace AND convalidated;
'@
    Invoke-RecoveryStage 'recovery-validation' 'psql' ($common + @('-c',$verify))
} finally { Assert-Seals }

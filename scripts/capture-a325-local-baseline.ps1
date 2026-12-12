$ErrorActionPreference = 'Stop'
$evidence = Join-Path $env:LOCALAPPDATA 'HouseMateBackups/A325-R3'
$remoteSql = [IO.File]::ReadAllText((Join-Path $evidence 'inventory.sql'))
$startMarker = '-- Catalog metadata only.'
$start = $remoteSql.IndexOf($startMarker, [StringComparison]::Ordinal)
$end = $remoteSql.LastIndexOf(' AS catalog;', [StringComparison]::Ordinal)
if ($start -lt 0 -or $end -le $start) { throw 'Catalog projection not found.' }
$projection = $remoteSql.Substring($start, $end + ' AS catalog;'.Length - $start)
$guard = @'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '45s';
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
    IF current_database() <> 'housemate_a324_owner'
       OR current_user <> 'housemate_a324_admin'
       OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
       OR inet_server_port() IS DISTINCT FROM 55432
       OR lower(replace(current_setting('data_directory'), chr(92), '/'))
          <> 'c:/users/user/appdata/local/housematepg17/data'
       OR current_setting('server_version_num') <> '170012'
       OR current_setting('transaction_read_only') <> 'on'
       OR to_regprocedure('public.fn_provision_authenticated_user(uuid,text,text)') IS NULL
    THEN RAISE EXCEPTION 'Unexpected A3.24 baseline server or database'; END IF;
END
$guard$;
'@
$sql = Join-Path $evidence 'local-baseline.sql'
$output = Join-Path $evidence 'local-baseline.jsonl'
if ((Test-Path -LiteralPath $sql) -or (Test-Path -LiteralPath $output)) { throw 'Local evidence already exists.' }
[IO.File]::WriteAllText($sql, "$guard`n$projection`nROLLBACK;`n")
$connection = 'host=127.0.0.1 hostaddr=127.0.0.1 port=55432 dbname=housemate_a324_owner user=housemate_a324_admin connect_timeout=5'
& 'C:/Program Files/PostgreSQL/17/bin/psql.exe' -X -W -At -v ON_ERROR_STOP=1 -d $connection -f $sql -o $output
if ($LASTEXITCODE -ne 0) { throw "Local capture failed with exit $LASTEXITCODE." }
Write-Output "A325_LOCAL_BASELINE_CAPTURE=$output"

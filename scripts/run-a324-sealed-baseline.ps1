param([switch]$Retry)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$package = Join-Path $repo 'deployment/housemate'
$psql = 'C:/Program Files/PostgreSQL/17/bin/psql.exe'
$manifestPath = Join-Path $package 'manifest.json'
if ((Get-FileHash -LiteralPath $manifestPath).Hash -ne '6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB') {
    throw 'El manifiesto sellado no coincide con A3.23.'
}
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$baseline = Join-Path $package $manifest.baseline
$seed = Join-Path $package $manifest.categories.artifact
if ((Get-FileHash -LiteralPath $baseline).Hash -ne $manifest.baselineSha256 -or
    (Get-FileHash -LiteralPath $seed).Hash -ne $manifest.categories.sha256) {
    throw 'El bootstrap o el seed no coincide con el manifiesto.'
}
$utf8 = [Text.UTF8Encoding]::new($false, $true)
$lines = [IO.File]::ReadAllText($baseline, $utf8).Split([char]10)
$ids = @(1..62 | ForEach-Object { '{0:d4}' -f $_ }) + '0064'
if ($manifest.included.Count -ne $ids.Count -or $manifest.excluded[0].source -notlike '*/0063_*') {
    throw 'Inventario sellado inesperado.'
}
$sha = [Security.Cryptography.SHA256]::Create()
try {
    for ($i = 0; $i -lt $ids.Count; $i++) {
        $entry = $manifest.included[$i]
        $body = $lines[($entry.firstSqlLine - 1)..($entry.lastSqlLine - 1)] -join [char]10
        $hash = [BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($body))).Replace('-', '')
        if ((Split-Path -Leaf $entry.source) -notlike "$($ids[$i])_*" -or $hash -ne $entry.appliedSha256) {
            throw "Cuerpo SQL inesperado en $($entry.source)."
        }
    }
} finally {
    $sha.Dispose()
}
$categoryInputs = @(foreach ($inputEntry in $manifest.categories.inputs) {
    $path = Join-Path $repo $inputEntry.source
    if ((Get-FileHash -LiteralPath $path).Hash -ne $inputEntry.sha256) { throw "Hash inesperado en $path." }
    $path
})
$expected = Get-Content -LiteralPath $categoryInputs[2] -Raw -Encoding UTF8 | ConvertFrom-Json
$json = $expected.categories | ConvertTo-Json -Depth 6 -Compress
if (@($expected.categories).Count -ne 134 -or $json.Contains('$a320_categories$')) {
    throw 'Inventario de categorias inesperado.'
}

$evidence = Join-Path $env:LOCALAPPDATA ('HouseMatePG17/a324-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $evidence | Out-Null
$verify = Join-Path $evidence 'verify.sql'
$template = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/a3-20/verify.sql'), $utf8)
[IO.File]::WriteAllText($verify, $template.Replace('__EXPECTED_CATEGORIES__', $json), $utf8)
$preflight = Join-Path $evidence 'preflight.sql'
$database = if ($Retry) { 'housemate_a324_owner' } else { 'housemate_a324' }
$platform = Join-Path $repo 'tests/fixtures/a3-20/platform.sql'
$roleCheck = "EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres'))"
$ownerSetup = 'CREATE ROLE postgres NOLOGIN SUPERUSER;'
if ($Retry) {
    $roleCheck = "(SELECT count(*) FROM pg_roles WHERE NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND ((rolname IN ('anon', 'authenticated') AND NOT rolbypassrls) OR (rolname = 'service_role' AND rolbypassrls))) <> 3 OR NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'postgres' AND rolsuper AND NOT rolcanlogin)"
    $ownerSetup = ''
    $platformSql = [IO.File]::ReadAllText($platform, $utf8)
    $rolePrefix = '\ACREATE ROLE anon NOLOGIN;\r?\nCREATE ROLE authenticated NOLOGIN;\r?\nCREATE ROLE service_role NOLOGIN BYPASSRLS;\r?\n'
    if ($platformSql -notmatch $rolePrefix) { throw 'Unexpected platform fixture role definitions.' }
    $platform = Join-Path $evidence 'platform-retry.sql'
    [IO.File]::WriteAllText($platform, ($platformSql -replace $rolePrefix, ''), $utf8)
}
$guard = @'
SHOW server_version;
SHOW data_directory;
DO $check$
BEGIN
  IF inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
     OR inet_server_port() IS DISTINCT FROM 55432
     OR current_database() <> '__DATABASE__'
     OR current_user <> 'housemate_a324_admin'
     OR lower(replace(current_setting('data_directory'), chr(92), '/'))
        <> 'c:/users/user/appdata/local/housematepg17/data'
     OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
     OR current_setting('wal_level') <> 'logical'
     OR current_setting('listen_addresses') <> '127.0.0.1'
  THEN RAISE EXCEPTION 'Unexpected rehearsal cluster'; END IF;

  IF EXISTS (SELECT FROM pg_namespace WHERE nspname NOT IN ('public', 'pg_catalog', 'pg_toast', 'information_schema'))
     OR EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
     OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
     OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
     OR __ROLE_CHECK__
     OR EXISTS (SELECT FROM pg_publication)
  THEN RAISE EXCEPTION 'Rehearsal database or cluster is not fresh. Preserve it for review'; END IF;
END
$check$;
'@
[IO.File]::WriteAllText($preflight, ($guard.Replace('__DATABASE__', $database).Replace('__ROLE_CHECK__', $roleCheck) + "`n$ownerSetup`nSET ROLE postgres;`n"), $utf8)

$connection = "host=127.0.0.1 hostaddr=127.0.0.1 port=55432 user=housemate_a324_admin dbname=$database connect_timeout=5"
$log = Join-Path $evidence 'rehearsal.txt'
$watch = [Diagnostics.Stopwatch]::StartNew()
Start-Transcript -Path $log | Out-Null
try {
    Write-Host "A324_EVIDENCE=$evidence"
    Write-Host "A324_BOOTSTRAP_SHA256=$($manifest.baselineSha256)"
    Write-Host 'Escribe la contrasena del ensayo y presiona Enter. La entrada no se muestra.'
    & $psql -X -W -v ON_ERROR_STOP=1 -L (Join-Path $evidence 'psql-results.log') -d $connection `
        -f $preflight -f $platform `
        -f $baseline -f $seed -f $verify -f (Join-Path $repo 'tests/fixtures/a3-21/invited-member.sql')
    $result = $LASTEXITCODE
    Write-Host "A324_EXIT=$result A324_SECONDS=$($watch.Elapsed.TotalSeconds)"
    if ($result -ne 0) { throw "El ensayo fallo. Conserva la base y la evidencia en $evidence." }
    Write-Host 'A324_SEALED_REHEARSAL_PASS'
} finally {
    Stop-Transcript | Out-Null
}

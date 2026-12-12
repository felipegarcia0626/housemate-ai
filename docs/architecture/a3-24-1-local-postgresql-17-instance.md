# A3.24.1 — Instancia aislada PostgreSQL 17

**Veredicto `PG17_LOCAL_INSTANCE_READY`**, confirmado el 25 de noviembre de 2026.

El 24 de noviembre de 2026, la sesión de Codex en `DESKTOP-K0ISP59` ejecutó como `desktop-k0isp59\codexsandboxoffline`, sin token administrativo. Las consultas CIM y de sockets devolvieron acceso denegado. Esta sesión no pudo acreditar la disponibilidad del puerto para el perfil Windows que operará el clúster. El preflight se detuvo antes de descargar o ejecutar un instalador. No apareció una solicitud de UAC.

Windows 10 22H2, compilación 19045, x64. La unidad C reportó 2 211 024 896 bytes libres (2,06 GiB), a revalidar antes de descargar y extraer. No se encontró una instalación registrada de PostgreSQL 17. El servicio `postgresql-x64-18` siguió en ejecución y el binario `C:\Program Files\PostgreSQL\18\bin\postgres.exe` informó 18.4. No se efectuaron cambios en esa instalación.

PostgreSQL publica 17.12 como versión estable de la rama 17 a la fecha de consulta. La descarga x64 debe partir de la página oficial de Windows, que remite a EDB. EDB documenta la extracción de binarios desde su instalador y publica una columna de checksum. No se verificaron los bytes, la firma ni el checksum de un instalador concreto, y no hay versión instalada de PostgreSQL 17. [PostgreSQL para Windows](https://www.postgresql.org/download/windows/) · [Anuncio 17.12](https://www.postgresql.org/about/news/postgresql-187-1712-1616-1520-1425-and-19-rc-2-released-3442/) · [Descargas EDB](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads) · [Opciones EDB](https://www.enterprisedb.com/docs/supported-open-source/postgresql/installing/command_line_parameters/)

## Continuación manual

Ejecutar desde la cuenta Windows que operará la rehearsal, en PowerShell sin elevar. Revisar `Get-PSDrive C`, `Get-Service '*postgres*'` y `Get-NetTCPConnection -State Listen -LocalPort 55432`. Si el puerto está ocupado, no hay espacio suficiente para instalador, extracción y datos, o existe la ruta de destino, detenerse. Descargar el instalador EDB x64 enlazado oficialmente, calcular `Get-FileHash -Algorithm SHA256 -LiteralPath <archivo>`, contrastar con el publicado cuando esté disponible y verificar `Get-AuthenticodeSignature -LiteralPath <archivo>`. Detenerse si el checksum publicado difiere o la firma oficial no es válida. Registrar nombre exacto y hash. Si el instalador presenta UAC, detenerse y continuar solo con intervención del operador. Usar el modo documentado de extracción para evitar registrar un servicio. Excluir pgAdmin y StackBuilder.

```powershell
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'HouseMatePG17'
$data = Join-Path $root 'data'
$dist = Join-Path $root 'edb'
if ($env:COMPUTERNAME -ne 'DESKTOP-K0ISP59' -or (Test-Path -LiteralPath $root)) {
    throw 'Equipo no autorizado o ruta existente. Revisar antes de continuar.'
}
if (Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 55432) {
    throw 'Puerto 55432 ocupado.'
}
$installer = Read-Host 'Ruta absoluta del instalador EDB x64 ya verificado'
& $installer --extract-only yes --prefix $dist --enable-components server,commandlinetools --disable-components pgAdmin,stackbuilder --install_runtimes 0
if ($LASTEXITCODE -ne 0) { throw 'Falló la extracción de EDB.' }
$bin = Join-Path $dist 'bin'
foreach ($tool in 'postgres','psql','pg_ctl','initdb','createdb') {
    if (!(Test-Path -LiteralPath (Join-Path $bin "$tool.exe"))) { throw "Falta $tool. Revisar la ruta extraída." }
}
$version = & "$bin/postgres.exe" --version
if ($LASTEXITCODE -ne 0 -or $version -notmatch '^postgres \(PostgreSQL\) 17\.12(?:\s|$)') {
    throw 'Versión de binario inesperada.'
}
& "$bin/initdb.exe" -D $data -U housemate_a324_admin --auth=scram-sha-256 --pwprompt --encoding=UTF8
if ($LASTEXITCODE -ne 0) { throw 'Falló initdb. Conservar la evidencia.' }
@"

listen_addresses = '127.0.0.1'
port = 55432
wal_level = logical
"@ | Add-Content -LiteralPath (Join-Path $data 'postgresql.conf') -Encoding ascii
& "$bin/pg_ctl.exe" -D $data -l (Join-Path $root 'postgres.log') -w start
if ($LASTEXITCODE -ne 0) { throw 'Falló el arranque. Revisar postgres.log.' }
$connection = 'host=127.0.0.1 port=55432 user=housemate_a324_admin'
& "$bin/createdb.exe" -W --maintenance-db="$connection dbname=postgres" housemate_a324
if ($LASTEXITCODE -ne 0) { throw 'Falló la creación de la base vacía.' }
```

Ante solicitud de contraseña, usar una exclusiva del clúster. Verificar con `& "$bin/psql.exe" -X -W -v ON_ERROR_STOP=1 -d "$connection dbname=housemate_a324"`. Ejecutar `SHOW server_version;`, `SHOW data_directory;` y `SELECT current_database(), current_user, inet_server_addr(), inet_server_port();`. Confirmar 17.12, ruta esperada, base y rol esperados y loopback. Verificar que cada socket del puerto 55432 escucha únicamente en 127.0.0.1. Apagar con `& "$bin/pg_ctl.exe" -D $data -m fast -w stop` e iniciar con la línea de arranque anterior. Repetir la comprobación de identidad y registrar también el estado de PostgreSQL 18.4. No aplicar el baseline.

## Estado del paquete

Hashes SHA-256 observados, iguales a A3.23.

| Archivo | SHA-256 |
|---|---|
| Bootstrap | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Manifiesto | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |

En el intento inicial no se creó el clúster, no se ejecutó SQL y no se contactó ningún proyecto Supabase.

## Seguimiento del 25 de noviembre de 2026

El usuario instaló PostgreSQL 17.12 y creó el clúster dedicado en `C:\Users\user\AppData\Local\HouseMatePG17\data` con los binarios de `C:\Program Files\PostgreSQL\17\bin`. El log del clúster registra el arranque de PostgreSQL 17.12 x64 en `127.0.0.1:55432`. Tras un primer rechazo de autenticación, el usuario creó `housemate_a324` y aportó la salida de `SHOW server_version` y de la consulta de identidad. La conexión informó 17.12, base `housemate_a324` y puerto 55432. El servicio PostgreSQL 18 seguía en ejecución.

El usuario confirmó el apagado y arranque mediante `pg_ctl` y la conexión posterior devolvió `17.12` y `C:/Users/user/AppData/Local/HouseMatePG17/data`. El registro muestra el apagado completo a las 12:23:23.190 y el nuevo arranque escuchando únicamente en `127.0.0.1:55432`. El servicio `postgresql-x64-18` continuó en ejecución. El hash y la firma del instalador usado por el usuario siguen sin evidencia registrada. El baseline aún está pendiente.

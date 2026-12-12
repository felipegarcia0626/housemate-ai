# A3.18.5.1 — Preparación de ejecución manual

**Veredicto · `MANUAL_INVOCATION_READY`**. El diagnóstico local fue confirmado por el usuario. La acreditación remota sigue pendiente.

## Preflight

Se verificaron `DESKTOP-K0ISP59`, `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El inventario contiene las doce rutas A1/A3.6 ya documentadas, los archivos del ensayo A3.17 y del harness TLS, y los cinco informes A3.18 a A3.18.5. Ninguna de esas rutas se editó. El inventario acredita presencia y estado Git. Las rutas sin seguimiento no tienen una versión en HEAD contra la que verificar su contenido histórico.

## Diagnóstico

**`CAUSE_NOT_DETERMINED`.** El intento de A3.18.5 ejecutó un programa por entrada estándar de `node.exe` desde la sesión de Codex. Node alcanzó el manejador de errores del programa y devolvió `EPERM` con `phase=preflight` y `attempted=false`. El manejador registró el código, pero omitió la operación y la ruta. La fase incluía la lectura de la CA y la resolución y carga de `pg` y de su metadata. No incluía arranque de un proceso secundario ni creación de temporales. No se puede determinar cuál de los accesos falló con ese registro. Un intento anterior del harness local sí registró `lstat` sobre `C:\Users\user`, pero ese diagnóstico no prueba que A3.18.5 fallara en el mismo punto.

Se inspeccionaron `scripts/run-personal-continuity.ps1`, `tests/personal-continuity.cjs`, `tests/postgres-strict-tls.cjs`, el informe A3.18.5 y la invocación histórica. A3.18.4 pasó desde PowerShell manual mediante el lanzador y el switch `-StrictTlsProbe`, que inicia un archivo Node bajo supervisión y solo prueba loopback. A3.18.5 usó `node -` en el entorno restringido. Cambiaron tanto el contexto de permisos como el modo de carga. No se atribuye el error a ninguno por separado. No hay un entrypoint remoto persistido en el checkout entre estos mecanismos. El programa de A3.18.5 se suministró en línea y el switch local no ejecuta la acreditación remota.

## Diagnóstico manual sin red

Ejecutar desde PowerShell autorizado. `node -` toma el programa de la entrada estándar y reproduce el modo de carga anterior. Cada línea registra la etapa, el código y la syscall cuando existe. El bloque comprueba la configuración en memoria, verifica la CA, resuelve y carga `pg`. No instancia un cliente ni abre sockets.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
@'
const fs = require('node:fs');
const crypto = require('node:crypto');
function check(stage, run) {
  try {
    run();
    console.log(stage + '=OK');
    return true;
  } catch (error) {
    console.log(JSON.stringify({ stage, code: error.code || 'CHECK_FAILED', syscall: error.syscall || null }));
    process.exitCode = 1;
    return false;
  }
}
check('config', () => {
  const u = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(u.protocol) ||
      u.hostname !== 'aws-0-us-east-1.pooler.supabase.com' ||
      u.port !== '5432' || u.pathname !== '/postgres' ||
      !decodeURIComponent(u.username).endsWith('.ikrnstbdpthdejiqrzoz') ||
      !u.password || u.search || u.hash) throw new Error();
}) &&
check('ca_read_and_hash', () => {
  const ca = fs.readFileSync('C:/Users/user/Downloads/prod-ca-2021 (1).crt');
  const fingerprint = crypto.createHash('sha256').update(ca).digest('hex');
  if (fingerprint !== '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7') throw new Error();
}) &&
check('pg_resolve', () => require.resolve('pg')) &&
check('pg_load', () => require('pg')) &&
check('pg_metadata', () => require('pg/package.json').version);
'@ | & $nodeExe -
"A3185_LOCAL_DIAGNOSTIC_EXIT=$LASTEXITCODE"
```

El usuario ejecutó este diagnóstico y compartió solo las líneas de estado. No se abrió una conexión ni se ejecutaron consultas. El único archivo nuevo es este informe. No hubo staging, commit ni push.

Una futura invocación remota verificable deberá mantener el endpoint y ref aprobados, la CA y huella fijadas, cadena y hostname estrictos con `rejectUnauthorized: true`, un solo cliente sin pool, reintentos ni fallback, `REPEATABLE READ READ ONLY`, consultas de identidad y catálogo, backend estable, rollback y cierre explícitos. En esta fase no se modificó el harness.

## Resultado manual y siguiente invocación

El usuario confirmó las cinco comprobaciones locales y `A3185_LOCAL_DIAGNOSTIC_EXIT=0`. El fallo histórico conserva causa exacta indeterminada. La preparación sí se completó en PowerShell autorizado usando el mismo modo `node -`.

**Estado actualizado · `MANUAL_INVOCATION_READY`.** El siguiente bloque es para ejecución manual bajo el alcance A3.18.5. Lee la configuración existente sin imprimirla, intenta una sola conexión y emite únicamente evidencia de acreditación. Codex no lo ejecutó.

### Resultado de la ejecución manual

El 20 de noviembre de 2026 a las `16:57:46.811Z`, el usuario ejecutó el bloque con `pg` 8.23.0. Se registró un intento, rechazado en `connect` con SQLSTATE `28P01` (autenticación por contraseña rechazada). El cliente cerró y el proceso devolvió código 1. No se registró el bloque de evidencia TLS emitido tras completar `connect()`. Tampoco se abrió la transacción, se consultaron catálogos ni se leyeron filas de negocio.

**Acreditación pendiente.** El código de autenticación no identifica por sí solo la causa de la discrepancia de credenciales. Revisar por un canal autorizado las credenciales vigentes del endpoint ya confirmado, sin compartirlas. No repetir el bloque con la misma configuración ni cambiar los controles TLS. Cualquier nueva prueba requiere autorización para un nuevo intento.

```powershell
  Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
  $nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  @'
  const fs=require('node:fs'), crypto=require('node:crypto'), tls=require('node:tls');
  const host='aws-0-us-east-1.pooler.supabase.com';
  let phase='preflight', attempted=false, client, begun=false, disconnected=false; const evidence={started_utc:new Date().toISOString()};
  (async()=>{
   const u=new URL(process.env.DATABASE_URL);
   if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==host||u.port!=='5432'||u.pathname!=='/postgres'||!decodeURIComponent(u.username).endsWith('.ikrnstbdpthdejiqrzoz')||!u.password||u.search||u.hash) throw Error('CONFIG');
   const ca=fs.readFileSync('C:/Users/user/Downloads/prod-ca-2021 (1).crt');
   if(crypto.createHash('sha256').update(ca).digest('hex')!=='700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7') throw Error('CA_HASH');
   const cert=new crypto.X509Certificate(ca); if(!cert.ca||Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now()) throw Error('CA_INVALID');
   const {Client}=require('pg'); evidence.driver=require('pg/package.json').version;
   phase='connect'; let hostnameVerified=false;
   client=new Client({host,port:5432,database:'postgres',user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),application_name:'housemate-a3185',sslnegotiation:'postgres',connectionTimeoutMillis:10000,query_timeout:10000,ssl:{ca,rejectUnauthorized:true,checkServerIdentity(name,cert){const error=name===host && /(^|, )DNS:/.test(cert.subjectaltname||'') ? tls.checkServerIdentity(host,cert) : Object.assign(Error('SAN'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'}); hostnameVerified=!error; return error;}}});
   client.on('error',()=>{disconnected=true}); client.on('end',()=>{disconnected=true});
   attempted=true; await client.connect(); const s=client.connection.stream;
   if(!s.encrypted||!s.authorized||!hostnameVerified||s.servername!==host) throw Error('TLS_NOT_VERIFIED');
   evidence.tls={authorized:true,hostname_verified:true,sni:host,protocol:s.getProtocol()};
   phase='transaction'; await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); begun=true;
   const session=async()=> (await client.query(`SELECT current_database() AS db,current_user AS effective_role,session_user AS session_role,pg_backend_pid() AS pid,inet_server_addr() AS backend_addr,inet_server_port() AS backend_port,current_setting('transaction_read_only') AS read_only,current_setting('default_transaction_read_only') AS default_read_only,current_setting('transaction_isolation') AS isolation,current_setting('server_version') AS version,current_setting('application_name') AS app,transaction_timestamp()::text AS started`)).rows[0];
   const first=await session(); if(first.db!=='postgres'||first.read_only!=='on'||first.isolation!=='repeatable read') throw Error('TRANSACTION_MODE');
   evidence.session=first; phase='catalogs';
   evidence.roles=(await client.query(`SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls,rolinherit,rolcanlogin FROM pg_catalog.pg_roles WHERE rolname IN (current_user,session_user)`)).rows;
   evidence.memberships=(await client.query(`SELECT parent.rolname AS granted_role,pg_has_role(parent.oid,'USAGE') AS inherited, pg_has_role(parent.oid,'SET') AS assumable FROM pg_catalog.pg_roles parent WHERE parent.rolname <> current_user AND pg_has_role(parent.oid,'MEMBER') ORDER BY 1`)).rows;
   evidence.acl=(await client.query(`SELECT has_schema_privilege('public','USAGE') AS public_usage,has_schema_privilege('public','CREATE') AS public_create,
   count(*) FILTER (WHERE c.relkind IN ('r','p','v','m','f') AND has_table_privilege(c.oid,'SELECT')) AS relations_select,
   count(*) FILTER (WHERE c.relkind IN ('r','p','v','m','f') AND has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')) AS relations_write_or_trigger,
   count(*) FILTER (WHERE c.relkind='S' AND has_sequence_privilege(c.oid,'SELECT')) AS sequences_select,
   count(*) FILTER (WHERE c.relkind='S' AND has_sequence_privilege(c.oid,'USAGE,UPDATE')) AS sequences_usage_or_update,
   (SELECT count(*) FROM pg_catalog.pg_proc p WHERE p.pronamespace=n.oid AND has_function_privilege(p.oid,'EXECUTE')) AS routines_execute
   FROM pg_catalog.pg_namespace n JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid WHERE n.nspname='public' GROUP BY n.oid`)).rows[0];
   phase='continuity'; const last=await session(); if(disconnected||JSON.stringify(first)!==JSON.stringify(last)) throw Error('SESSION_CHANGED'); evidence.stable=true;
  })().catch(e=>{evidence.failure={phase,code:e.code||(/^[A-Z_]+$/.test(e.message)?e.message:'UNSPECIFIED')};process.exitCode=1;}).finally(async()=>{
   if(client&&attempted){
   if(begun&&disconnected){evidence.rollback=false;process.exitCode=1;}
   if(begun&&!disconnected){try{await client.query('ROLLBACK');evidence.rollback=true;}catch{evidence.rollback=false;process.exitCode=1;}}
   try{await client.end();evidence.closed=true;}catch{evidence.closed=false;process.exitCode=1;}
   }
   evidence.attempted=attempted; console.log(JSON.stringify(evidence));
  });
  '@ | & $nodeExe -
  "A3185_ACCREDITATION_EXIT=$LASTEXITCODE"
  ```


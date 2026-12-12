# A3.18.5.2 — Auditoría de credenciales y construcción de pg.Client

**Veredicto · `NO_LOCAL_DEFECT_FOUND` en la ruta inspeccionada.** La prueba sintética del constructor pasó en la ejecución manual. La causa del rechazo histórico `28P01` permanece indeterminada.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El inventario coincidió con las doce rutas de A1/A3.6, los cuatro archivos de A3.17, el harness TLS y los informes A3.18 a A3.18.5.1. La comprobación de las rutas sin seguimiento acredita su presencia y estado, sin atribuirles una versión en HEAD. Esas rutas no se editaron.

Se inspeccionaron el bloque que produjo 28P01 en A3.18.5.1 y los archivos instalados `node_modules/pg/lib/connection-parameters.js`, `node_modules/pg/lib/client.js` y `node_modules/pg/lib/connection.js`. La ejecución histórica reportó `pg` 8.23.0, un intento, cierre y código 1. No reportó evidencia TLS final, roles ni transacción.

## Fuentes y transformación

| Parámetro | Origen y tratamiento |
|---|---|
| Host, puerto, base y proyecto | El bloque exige que `process.env.DATABASE_URL` coincida con el host, puerto y base aprobados y que el usuario tenga el sufijo del proyecto. El constructor recibe los valores explícitos del endpoint ya fijado. |
| Usuario | Componente `username` de la URL, decodificado una sola vez con `decodeURIComponent`. La inspección actual confirmó en memoria el formato estándar del rol de pooler y el sufijo de proyecto, sin espacios iniciales o finales. |
| Contraseña | Componente `password` de la misma URL, decodificado una sola vez. Se confirmó presencia y ausencia de espacios en los extremos del valor decodificado. El código no recorta espacios, elimina comillas, concatena segmentos ni vuelve a codificar el valor al pasarlo al constructor. |
| TLS | CA comprobada por huella, opciones explícitas con `rejectUnauthorized: true` y verificación de hostname y SAN. No se pasa `connectionString`. |

El bloque lee el entorno efectivo una vez. No carga `.env` ni `dotenv`, no vuelve a consultar `DATABASE_URL` y no usa una contraseña independiente. Una configuración anterior de la sesión podría haber determinado qué valor heredó Node. No hay evidencia de esa procedencia ni de que el valor histórico sea idéntico al actual.

El constructor recibe un solo objeto explícito con host, puerto, base, usuario, contraseña, opciones SSL, modo de negociación, nombre de aplicación y timeouts. No hay wrapper, segundo cliente ni cambio posterior de las credenciales en el bloque. La ruta instalada de `pg` usa los campos explícitos. Su obtención alternativa mediante callback o pgpass corresponde a otros casos, como una contraseña ausente. Al autenticar, el driver aplica el mecanismo que solicita el servidor. En cambio, si se mezclara `connectionString` con opciones explícitas, el parser de `pg` podría sobrescribir usuario, contraseña y SSL. Ese camino no se usó.

Con contraseña independiente, el cliente debe recibir el valor literal. Con contraseña en URL, el componente debe representarse con percent-encoding y decodificarse exactamente una vez. Por ejemplo, la secuencia literal sintética `%2F` requiere que su signo de porcentaje esté codificado en la URL. Una representación válida que decodifique a un valor distinto puede pasar los controles de forma. Tampoco se deben usar `encodeURI` sobre una URL armada ni conversiones que interpreten un signo más como un espacio. El código observado usa `URL` y `decodeURIComponent` sobre componentes, sin convertirlos a parámetros de formulario.

## Formato del pooler

Session Pooler es el modo sesión del Shared Pooler Supavisor. La documentación muestra el mismo formato de usuario con sufijo de proyecto para ambos modos compartidos, con puerto 5432 para sesión y 6543 para transacción. La conexión directa y el pooler dedicado tienen otro formato por defecto. La inspección local corroboró el endpoint de sesión confirmado y base `postgres`. La forma de la cadena no acredita la aceptación de la contraseña ni que el rol exista con los permisos esperados. [Conexiones PostgreSQL de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Evidencia y prueba manual sin red

El diagnóstico de configuración pasó en Node local. El primer intento del bloque sintético abortó con `EPERM`, syscall `lstat`. Después, el usuario ejecutó el bloque desde PowerShell autorizado y reportó `SYNTHETIC_CLIENT=PASS` y `A3185_CREDENTIAL_UNIT_EXIT=0`. Se acreditó la preservación de los valores sintéticos con caracteres reservados y Unicode, la configuración explícita de TLS y la precedencia de `connectionString` en el control mixto. La prueba usa credenciales sintéticas y no llama a `connect()`. No hubo conexión, acceso al Dashboard ni consultas.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
@'
const assert = require('node:assert/strict');
const { Client } = require('pg');
const ca = require('node:fs').readFileSync('C:/Users/user/Downloads/prod-ca-2021 (1).crt');
const ssl = { ca, rejectUnauthorized: true, checkServerIdentity: require('node:tls').checkServerIdentity };
for (const original of [' x@:/?#%+&="\u00e9 ', 'literal%2F']) {
  const url = new URL('postgresql://synthetic.fixture:' + encodeURIComponent(original) + '@localhost:5432/postgres');
  const client = new Client({
    host: 'localhost', port: 5432, database: 'postgres',
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), ssl
  });
  assert(client.user === 'synthetic.fixture' && client.password === original);
  assert(client.host === 'localhost' && client.port === 5432 && client.database === 'postgres');
  assert(client.ssl === ssl && client.connection.stream.connecting === false);
}
const mixed = new Client({
  connectionString: 'postgresql://other.fixture:synthetic@localhost:5432/postgres?sslmode=disable',
  user: 'synthetic.fixture', password: 'different', ssl
});
assert(mixed.user === 'other.fixture' && mixed.password === 'synthetic' && mixed.ssl === false);
console.log('SYNTHETIC_CLIENT=PASS');
'@ | & $nodeExe -
"A3185_CREDENTIAL_UNIT_EXIT=$LASTEXITCODE"
```

El cliente mixto del último control existe solo en memoria para demostrar precedencia. Ninguno de los clientes abre sockets.

## Incertidumbres y siguiente paso

El usuario confirmó el resultado `DIFIERE` al comparar localmente el valor decodificado de `DATABASE_URL` con la Database Password conocida mediante una entrada oculta. Queda demostrada la discrepancia en la sesión comprobada. Su origen y la aceptación remota de la credencial ingresada siguen sin acreditarse. El siguiente paso es identificar la fuente que alimenta esa variable y, con autorización, corregir el valor efectivo y repetir únicamente el cotejo local. Cualquier prueba remota adicional requiere autorización separada.

Este informe es el único archivo nuevo. No se modificaron credenciales, endpoint, TLS ni informes previos. No hubo staging, commit ni push. A3.18.5 sigue sin acreditar.

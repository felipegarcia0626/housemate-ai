# A3.18.3 — Endpoint Session Pooler y requisitos TLS

**Veredicto · `ENDPOINT_VERIFIED_TLS_PENDING` · 20 de noviembre de 2026**

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El working tree contenía las doce rutas de A1/A3.6, las cuatro de A3.17 y los informes A3.18, A3.18.1 y A3.18.2. Esas rutas quedaron intactas.

## Endpoint configurado

| Campo | Resultado |
|---|---|
| Host | `aws-0-us-east-1.pooler.supabase.com` |
| Puerto | `5432` |
| Base | `postgres` |
| Modo | Session Pooler compartido, confirmado por el usuario en el Dashboard. |
| Asociación del usuario | Su sufijo coincide con el ref aprobado `ikrnstbdpthdejiqrzoz`. |
| Parámetros TLS en la URL | La URL carece de parámetros de consulta. |
| Comparación oficial | El usuario confirmó que los datos coinciden con Connect → Session pooler del proyecto aprobado. |

Los campos se extrajeron en memoria, sin imprimir la URL ni el usuario completo. El patrón del host, el puerto y el sufijo de usuario describen la configuración local. Para acreditar su asignación se necesita el endpoint publicado para el proyecto. [Modos de conexión en Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Capacidades y estado TLS

La instalación local tiene `pg` 8.23.0 y `pg-connection-string` 2.14.0. El driver admite opciones TLS explícitas, usa el host DNS como `servername` y entrega las opciones a la capa TLS de Node. La configuración estricta puede exigir TLS, usar una CA confiable, mantener `rejectUnauthorized: true` y conservar la verificación de hostname de Node. Con esas condiciones, un certificado inválido o un nombre que no coincide deben impedir la conexión. El parser admite `sslmode=verify-full` y carga la CA indicada por `sslrootcert`. [Verificación de identidad TLS en Node.js](https://nodejs.org/docs/latest-v20.x/api/tls.html#tlscheckserveridentityhostname-cert)

En el proceso inspeccionado no estaban presentes `PGSSLMODE`, `PGSSLROOTCERT`, `NODE_EXTRA_CA_CERTS` ni `NODE_OPTIONS`. Tampoco se detectó que `NODE_TLS_REJECT_UNAUTHORIZED` desactivara la validación. La URL por sí sola no selecciona verificación TLS estricta. La configuración efectiva del futuro cliente, la CA apropiada para el endpoint y el resultado del handshake siguen pendientes. La acreditación requiere `verify-full` o su equivalente explícito. `ssl=true` sin verificar su semántica, `sslmode=require` por sí solo y `rejectUnauthorized=false` son insuficientes. [Requisitos SSL de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres#ssl)

## Evidencia aportada por el usuario

El 20 de noviembre de 2026 el usuario confirmó la coincidencia y adjuntó el certificado descargado de **SSL Configuration**. La inspección local de `prod-ca-2021 (1).crt` identificó `Supabase Root 2021 CA`, con atributo de CA, uso de firma de certificados y vigencia de abril de 2021 a abril de 2031. El archivo no contiene clave privada. Su SHA-256 es `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`.

El certificado aporta un candidato de confianza procedente del Dashboard. Sigue pendiente configurar y acreditar el cliente estricto y comprobar que la cadena presentada por ese pooler sea aceptada con la CA aplicable y que el certificado del servidor coincida con el hostname confirmado. Esa comprobación corresponde a una fase posterior autorizada.

Este incremento no verifica un handshake. No se abrió conexión PostgreSQL, se ejecutó SQL, se consultaron datos ni se cambió configuración. A3.18 y A3.19 no se iniciaron. No hubo staging, commit ni push.

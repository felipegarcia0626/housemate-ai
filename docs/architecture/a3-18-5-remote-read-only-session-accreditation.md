# A3.18.5 — Acreditación del Session Pooler

**Veredicto · `REMOTE_TLS_AND_READ_ONLY_SESSION_VERIFIED`**. Evidencia de ejecución manual del usuario del 20 de noviembre de 2026.

## Acreditación manual completada

La ejecución iniciada a las `17:25:00.122Z` terminó con `A3185_ACCREDITATION_EXIT=0`. Conservó la comprobación de la huella de CA y utilizó `pg` 8.23.0 en el Session Pooler confirmado.

| Control | Evidencia observada |
|---|---|
| TLS | Cadena autorizada y hostname verificado. TLS 1.3, SNI `aws-0-us-east-1.pooler.supabase.com`. |
| Sesión | Base `postgres`, versión PostgreSQL 17.6, aplicación observada `Supavisor`. Rol de sesión y rol efectivo `postgres`. |
| Backend | PID `2193981`, estable al inicio y al final. Dirección observada `2600:1f18:441a:8900:bb5f:ff42:a06f:d9b`, puerto 5432. La dirección corresponde a la sesión observada y no se usa como sustituto de la verificación del hostname del pooler. |
| Transacción | `transaction_read_only=on`, aislamiento `repeatable read`, continuidad confirmada. `default_transaction_read_only=off`. |
| Atributos del rol | `rolsuper=false`, `rolcreatedb=true`, `rolcreaterole=true`, `rolreplication=true`, `rolbypassrls=true`, `rolinherit=true`, `rolcanlogin=true`. |
| Membresías visibles | Trece roles heredables y asumibles en la consulta, incluidos `service_role`, `supabase_privileged_role` y `pg_read_all_data`. |
| Privilegios efectivos en `public` | `USAGE` y `CREATE` sobre el esquema, 19 relaciones con `SELECT`, 19 con al menos uno de `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE` o `TRIGGER`, 49 rutinas ejecutables. Cero secuencias con los permisos comprobados. |
| Cierre | `rollback=true`, `closed=true`, sin reconexión observada. |

El rol es administrativo y puede omitir RLS. La protección de solo lectura quedó demostrada para la transacción observada. Los agregados de catálogo describen el alcance de las comprobaciones ejecutadas, sin certificar cada firma, cada grant de columna o la visibilidad de futuras consultas de negocio.

La acreditación consultó únicamente identidad, configuración de sesión y catálogos. No consultó filas de negocio ni realizó DDL, DML, cambios ACL, migraciones, exportaciones o cambios de configuración. A3.18 sigue sin ejecutarse. Cualquier reanudación debe ser autorizada por separado y volver a acreditar la transacción en la conexión que ejecute el preflight.

## Intento inicial y evidencia histórica

## Preflight local

El intento local se registró a `2026-11-20T16:44:47.141Z`. Se verificaron el host `DESKTOP-K0ISP59`, el checkout `C:\Users\user\Documents\Altscore\housemate-ai`, la rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` y el índice vacío. El inventario coincidió con las doce rutas A1/A3.6, los cuatro archivos de A3.17, el harness TLS y los cinco informes previos A3.18–A3.18.4. Este informe es la única incorporación y no se editaron esas rutas.

## Destino y preparación TLS

El destino previsto era el Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432`, base `postgres`, proyecto `ikrnstbdpthdejiqrzoz`. El controlador local comprobó en memoria host, puerto, base y sufijo de proyecto de `DATABASE_URL`. El SHA-256 de la CA coincidió con A3.18.3, `700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7`. El driver instalado, revisado en A3.18.4, es `pg` 8.23.0. La preparación utilizó opciones explícitas para evitar que el parser de una URL sobrescribiera TLS. El diseño conservaba CA explícita, `rejectUnauthorized: true`, verificación estándar de hostname y SAN DNS, y SNI del pooler.

## Resultado del intento

Node devolvió `EPERM` en la fase local anterior a `Client.connect()`. La evidencia emitida indicó `attempted=false`. Se detuvo la ejecución. No hubo reintentos ni fallback.

| Control | Estado |
|---|---|
| Cadena TLS real, hostname y SNI negociado | No verificados. No se abrió un socket remoto. |
| Identidad del backend, base efectiva, roles de sesión y efectivo, dirección, puerto, versión y nombre de aplicación | No observados. |
| PID estable, aislamiento repeatable read, transacción READ ONLY y valor por defecto | No verificados. |
| Atributos, membresías, grants efectivos y visibilidad de catálogo | No verificados. No se infieren del rol observado anteriormente por MCP. |
| Rollback y cierre | No aplican. No se abrió cliente remoto ni transacción. |

En ese intento se reutilizó la evidencia manual del harness local A3.18.4 y se inspeccionaron su configuración y el código de `pg`. No se cambió el harness ni se repitió la suite sintética. La ejecución manual posterior y el riesgo residual del rol administrativo se documentan arriba.

No se ejecutó SQL remoto, se leyeron filas de negocio, se exportaron datos ni se realizaron DDL, DML, ACL, migraciones o cambios de configuración. No se inició A3.18. Tampoco hubo staging, commit ni push.

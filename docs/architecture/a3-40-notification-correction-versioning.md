# A3.40 — Versionado de la corrección de privilegios de notificaciones

**Veredicto `PASS_NOTIFICATION_FIX_VERSIONED_AND_REPRODUCIBLE`.** En PostgreSQL 17.12 aislado se ejecutaron el baseline A3.24 sellado, la recreación física de una tabla vacía en una copia sin publicaciones y la migración 0065. Las 84 pruebas pasaron. La segunda ejecución de 0065 en cada base dejó exactamente el mismo estado de estructura, ACL y RLS. Las seis ACL por defecto y los catálogos de publicación de los fixtures no cambiaron.

## Preflight y alcance

Checkout `C:/Users/user/Documents/Altscore/housemate-ai`, host `DESKTOP-K0ISP59`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. El índice estaba vacío y había nueve archivos rastreados modificados y 111 sin seguimiento. Se registraron y cotejaron las huellas de los 120 archivos con cambios iniciales. Se verificaron los tres sellos de A3.24 y los 63 hashes de archivos fuente. El generador original conserva su carril de un único baseline. La numeración del árbol de migraciones llegaba hasta 0064 y 0063 se mantiene excluida de la trayectoria de rebuild. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [A3.37](a3-37-object-dependency-privilege-reconciliation.md) · [A3.38](a3-38-isolated-privilege-rehearsal.md) · [A3.39](a3-39-notification-privilege-reconciliation.md) · [Generador A3.24](../../deployment/housemate/New-BaselinePackage.ps1).

El rebuild puede dejar `public.tb_notifications` vacía. Ningún paso del ensayo exportó, migró o restauró filas de notificaciones. El contrato exige conservar estructura, RLS, ACL e integración con Realtime. Las filas sintéticas de prueba solo existieron en transacciones revertidas.

## Migración y extensión

`database/migrations/0065_reconcile_notification_privileges.sql` aplica el candidato de A3.39 en una transacción. Reutiliza `public.fn_notifications_current_user_id()` de 0039 en `USING` y `WITH CHECK` de la política UPDATE y preserva la ACL preexistente de UPDATE sobre `read_at` de 0031. Se revoca TRUNCATE en la tabla a `PUBLIC`, `anon` y `authenticated`. Se conservan las operaciones legítimas de `service_role` y del propietario. La migración no concede SELECT sobre `tb_users`, no cambia los defaults ni opera sobre publicaciones. Si la tabla, política o helper esperados faltan, corresponde detener el flujo. [Migración 0065](../../database/migrations/0065_reconcile_notification_privileges.sql) · [0031, ACL y RLS](../../database/migrations/0031_create_notifications.sql#L42) · [0039, helper](../../database/migrations/0039_fix_notifications_realtime_select_policy.sql#L9).

La extensión en `deployment/housemate-notification-fix` referencia A3.24 y la fuente única de 0065. El ensayo leyó ese manifiesto para verificar los hashes y seleccionar los archivos ejecutados. Los atributos de Git fijan LF únicamente para la migración nueva y el manifiesto nuevo, para que el sello mantenga los mismos bytes en distintos checkouts. El manifiesto base, la variante de 0030, el seed y el generador anterior conservan sus bytes. [Manifiesto de extensión](../../deployment/housemate-notification-fix/manifest.json) · [Orden e instrucciones](../../deployment/housemate-notification-fix/README.md).

| Artefacto | SHA-256 |
|---|---|
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed A3.24 | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Migración 0065 | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |
| Manifiesto de extensión | `0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A` |
| Matriz de resultados | `E3719C8DCBB7A191EF42F543DAB433DD6229FE2C7A11BE0C05D59F6C127FA54F` |

Los defaults vuelven a conceder TRUNCATE cuando `postgres` crea una tabla nueva en `public`. Una revocación anterior pertenece a la ACL de la relación anterior. 0065 debe ejecutarse después de la última recreación de `tb_notifications` y antes de abrir tráfico.

## Ensayo aislado

PostgreSQL 17.12 en Windows, clúster nuevo en `C:/Users/user/Documents/Codex/A340-7a481f04aca94511a6ebcfda7148dee2/data`, PID 9536. El servidor registró escucha exclusiva en `127.0.0.1:55440`. Las conexiones locales confirmaron directorio de datos, base, versión, dirección y puerto. El HBA del clúster temporal se limitó al administrador del fixture por loopback. Los roles y el control de las seis ACL por defecto se tomaron del fixture A3.39, que compara `pg_default_acl` con R3. El paquete y la corrección se ejecutaron con `SET ROLE postgres`, NOSUPERUSER y BYPASSRLS. Los clientes de prueba quedaron NOLOGIN y sin superusuario. No se usaron secretos ni datos reales. [Roles y defaults A3.38](a3-38-isolated-privilege-rehearsal.md#rol-creador-y-los-seis-defaults).

- **`a340_base`.** El baseline sellado ejecutó sus 63 cuerpos con `ON_ERROR_STOP` y código 0. El fixture de soporte declaró desde el inicio una publicación local por esquema `public`. La condición de 0037 encontró la pertenencia efectiva al crear la tabla y no añadió una membresía explícita. Se observó una regla por esquema, cero vínculos explícitos por tabla y una pertenencia efectiva de `tb_notifications`. Se conservó el catálogo de publicación antes y después del ensayo de 0065. Este fixture no acredita Realtime administrado.
- **`a340_recreated`.** Se derivó una copia del esquema del baseline mediante un dump estrictamente local de solo esquema que excluyó publicaciones y suscripciones. Se verificaron cero publicaciones y cero filas de notificaciones. Allí se retiró la tabla vacía con `RESTRICT` y se reconstruyó con el DDL capturado de esa misma tabla, bajo `postgres`. El OID cambió de `17717` a `18296`. La relación nueva quedó con cero filas y los dos roles cliente volvieron a tener TRUNCATE antes de 0065. Se cotejaron contra la base original por SHA-256 las columnas y defaults de columna, constraints, índices, owner, RLS, políticas, ACL de tabla y columna y los seis defaults de entorno. Coincidieron. La recreación no tocó ninguna publicación ni membresía.

En ambas bases se ejecutó 0065 desde el archivo versionado, se capturó el catálogo y se repitió 0065. Las dos capturas posteriores en cada base fueron idénticas. La comparación de defaults antes y después confirmó seis entradas idénticas. El seed de categorías terminó con 134 filas en ambas bases. La comprobación final, después del rollback de las pruebas, devolvió cero notificaciones, 134 categorías, TRUNCATE falso para ambos clientes y seis defaults. Los catálogos de publicaciones y sus membresías no cambiaron durante las pruebas ni al aplicar 0065.

## Resultados de las pruebas

Se ejecutaron **42 casos de A3.39 en cada base**: 19 previos, 19 posteriores y cuatro controles. Hubo 84 resultados, cero diferencias de rol efectivo, SQLSTATE o filas esperadas. A es la notificación propia de la identidad sintética y B la ajena. `00000 / n` indica ejecución correcta y `n) filas.

| Rol y operación | Antes de 0065 | Después de 0065 en ambas bases |
|---|---|---|
| `authenticated`, leer A y B | `00000 / 1` y `00000 / 0` | Mismo resultado. |
| `authenticated`, actualizar `read_at` A y B | Ambos `42501`, por la subconsulta a `tb_users`. | `00000 / 1` en A y `00000 / 0` en B. |
| `authenticated`, modificar cuerpo o destinatario | `42501` por ACL de columna. | Mismo resultado. SELECT directo de perfiles también sigue denegado. |
| `authenticated` y `anon`, TRUNCATE | `00000` por defecto del creador, con rollback. | `42501` por ACL de tabla. |
| `anon`, SELECT, INSERT, UPDATE y DELETE | Cuatro denegaciones `42501`. | Mismo resultado. |
| `service_role`, SELECT, UPDATE B e INSERT | `00000 / 2`, `00000 / 1`, `00000 / 1`. | Mismo resultado. |
| `postgres`, SELECT, UPDATE B y DELETE B | `00000 / 2`, `00000 / 1`, `00000 / 1`. | Mismo resultado. |
| Controles de RLS y defaults | — | Con grant temporal de destinatario, `WITH CHECK` rechazó el cambio de A a B con `42501`. Sin identidad se leyeron cero filas. Una tabla nueva recibió TRUNCATE y su revocación lo denegó con `42501`. |

Las pruebas contrastaron acceso al esquema, ACL de columna y comportamiento por fila. La matriz conserva cada rol efectivo, SQLSTATE, filas, objeto y explicación. Los logs y la matriz se guardaron fuera del checkout en `C:/Users/user/Documents/Codex/A340-7a481f04aca94511a6ebcfda7148dee2`, junto con las capturas de ACL, los dos OID y `cleanup.log`. [Matriz individual](<C:/Users/user/Documents/Codex/A340-7a481f04aca94511a6ebcfda7148dee2/notification-rebuild-probes.csv>).

## Orden de rebuild y verificaciones pendientes

1. Preparar el entorno y roles y verificar los hashes.
2. Ejecutar el baseline A3.24 sin modificaciones.
3. Confirmar que se recreó `tb_notifications` vacía con la estructura del baseline y que están presentes la política y el helper.
4. Aplicar 0065 después de la última recreación de la tabla.
5. Verificar ACL y RLS, incluidos el permiso exclusivo de columna y las denegaciones de TRUNCATE.
6. Ejecutar pruebas de notificaciones y las comprobaciones integrales del baseline. El seed de categorías es una fase de datos separada según el manifiesto.
7. Verificar por separado la membresía real de Realtime, su modalidad, columnas, filtros y miembros ajenos. Detenerse si la pertenencia efectiva no se puede acreditar.
8. Solo tras esas verificaciones independientes y las autorizaciones de corte, considerar abrir tráfico.

El ensayo no acredita la configuración alojada de Realtime, PostgREST, roles o defaults actuales. El ledger, los demás permisos residuales `Dxtm`, la continuidad de perfiles y membresías y el plan selectivo de corte siguen pendientes. No se autoriza un rebuild remoto.

## Cierre

Se apagó el clúster y se confirmó que su PID y listener ya no existían. Se eliminó únicamente su directorio de datos. Los servicios PostgreSQL 17 y 18 instalados permanecieron en ejecución. Se volvieron a verificar los sellos de A3.24 y los 120 archivos preexistentes con cambios. El índice quedó vacío. Solo se añadieron 0065, sus dos reglas de terminador de línea, el manifiesto y README de la extensión y este informe. No hubo conexiones remotas, cambios de Realtime alojado, staging, commit o push.

# A3.39 — Reconciliación del contrato de permisos de notificaciones

**Veredicto `PASS_NOTIFICATION_CONTRACT_RECONCILED`.** En PostgreSQL 17.12 aislado, la corrección permitió a `authenticated` actualizar `read_at` en su propia notificación y mantuvo invisibles e inalteradas las notificaciones ajenas. `anon` y `authenticated` perdieron TRUNCATE sobre la tabla. Las 42 pruebas coincidieron con sus expectativas. El candidato se probó dentro de una transacción que terminó en rollback. La corrección de notificaciones queda validada localmente. El corte y la situación del rebuild general siguen sujetos a sus verificaciones y autorizaciones.

## Preflight y fuentes

Checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, host `DESKTOP-K0ISP59`. El índice estaba vacío. El recuento inicial fue nueve archivos rastreados modificados y 110 sin seguimiento. Se tomaron huellas de los 119 archivos al inicio, incluido el conjunto histórico de 116. Se leyó la matriz completa de A3.38 mediante importación de sus 2.891 filas y se cotejaron los casos de notificaciones con el SQL fuente y la captura R3 adjudicada. [A3.37](a3-37-object-dependency-privilege-reconciliation.md) · [A3.38](a3-38-isolated-privilege-rehearsal.md) · [Matriz A3.38](a3-38-isolated-privilege-rehearsal-results.csv).

| Artefacto verificado | SHA-256 |
|---|---|
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed de categorías A3.24 | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Matriz A3.38 | `1AA7D9162C48A3CC5B7BFAAC170A16C46A036C2A307E6821790569C635D75105` |

`initdb` creó un clúster PostgreSQL 17.12 de Windows bajo `C:/Users/user/Documents/Codex/A339-67eca67fceec4940b86b406cf8991f9a/data`. Se comprobó `data_directory`, versión y único listener `127.0.0.1:55439`. Se eliminó la configuración PG heredada de los clientes de prueba y se usaron dirección, puerto y base local explícitos. El HBA temporal permitió solo al administrador del fixture en loopback. Se reutilizó el fixture de A3.38 en una base nueva, `a339_acl`. Verificó las seis ACL por defecto exactas antes del baseline y ejecutó el sello intacto bajo `SET ROLE postgres`, que era NOSUPERUSER y BYPASSRLS. El baseline y el seed terminaron con código 0. Se emplearon dos usuarios Auth sintéticos.

## Causas y contrato esperado

**UPDATE.** La FK de 0031 enlaza `tb_notifications.recipient_user_id` con `tb_users.id`. La identidad autenticada se traduce por `tb_users.auth_user_id`, con unicidad de vínculo en 0026. El grant de 0031 concede `SELECT` y `UPDATE (read_at)` a `authenticated`. Su política UPDATE conserva una subconsulta directa a `tb_users` en `USING` y `WITH CHECK`. Esa subconsulta se evalúa con los permisos de quien ejecuta el UPDATE y necesita SELECT sobre las columnas referenciadas. La policy SELECT de 0039 ya usa un helper sin argumentos que obtiene el perfil de `auth.uid()`, con `SECURITY DEFINER`, relaciones calificadas y `search_path` vacío. Por eso la lectura propia funciona mientras la actualización falla con `42501 permission denied for table tb_users`. El catálogo local no mostró triggers de usuario sobre notificaciones. Los triggers RI de las FK controlan integridad referencial y no conceden acceso ni participan en un cambio solo de `read_at`. [0026](../../database/migrations/0026_link_users_to_supabase_auth.sql#L7) · [0031, FK y ACL](../../database/migrations/0031_create_notifications.sql#L16) · [0031, UPDATE](../../database/migrations/0031_create_notifications.sql#L72) · [0039, helper y SELECT](../../database/migrations/0039_fix_notifications_realtime_select_policy.sql#L9).

**TRUNCATE.** R3 atribuye `Dxtm` a `anon`, `authenticated` y `service_role` en relaciones nuevas de `public` creadas por `postgres`. `D` es TRUNCATE. Es un default de esquema para ese creador, sin una migración del paquete que lo instale. El esquema `public` y sus grants de `USAGE` se preservan como configuración de entorno. 0031 solo revoca a `PUBLIC` y sus grants de tabla o columna no cancelan permisos directos que los dos roles cliente ya recibieron al crear la tabla. RLS no limita TRUNCATE. El contrato exige `USAGE` y SELECT acotado para `authenticated`, UPDATE efectivo solo sobre `read_at` en sus propias filas, y denegación de TRUNCATE para los dos roles cliente. `anon` carece de CRUD en notificaciones. El servicio conserva los permisos que usa para leer, insertar y actualizar. El propietario conserva su autoridad administrativa. [0031, grants de tabla y columna](../../database/migrations/0031_create_notifications.sql#L42) · [A3.37, fila de default capturada](a3-37-object-dependency-privilege-reconciliation.md#defaultprivileges) · [A3.38](a3-38-isolated-privilege-rehearsal.md#rol-creador-y-los-seis-defaults).

## Candidato documentado

Se reutilizó el mismo helper que protege SELECT, con el mismo criterio de destinatario en ambos predicados de UPDATE. El helper resuelve únicamente el perfil de la identidad de sesión. Si no hay identidad vinculada, la comparación no acepta ninguna fila. El ACL de columna permanece acotado a `read_at`. No se añadieron accesos a `tb_users`, funciones, grants de esquema ni cambios de propietario. La revocación se acota a una tabla y al alcance cliente. Los permisos de `service_role` y del propietario se conservaron, incluido su TRUNCATE fuera de este contrato cliente.

El SQL siguiente muestra el candidato que se ejecutó como propietario únicamente dentro de la prueba local. No forma parte del baseline ni de una migración aprobada para el corte.

```sql
ALTER POLICY tb_notifications_update_read_at_own
  ON public.tb_notifications
  USING (recipient_user_id = (SELECT public.fn_notifications_current_user_id()))
  WITH CHECK (recipient_user_id = (SELECT public.fn_notifications_current_user_id()));
REVOKE TRUNCATE ON TABLE public.tb_notifications FROM PUBLIC, anon, authenticated;
```

## Resultados locales

`A` es la notificación propia de la identidad sintética y `B` la ajena. Código `00000 / n` indica ejecución correcta y `n` filas. `—` indica que no hay conteo útil, por denegación o por tratarse de TRUNCATE. Las pruebas cambiaron el rol efectivo y registraron el resultado real. Cada operación se revirtió en una subtransacción. Se capturaron ACL efectivas y políticas antes, después y al final de los controles.

| Rol | Operación | Antes | Después |
|---|---|---|---|
| `authenticated` | SELECT A / SELECT B | `00000 / 1`, `00000 / 0` | `00000 / 1`, `00000 / 0` |
| `authenticated` | UPDATE `read_at` A / B | Ambos `42501`, sin SELECT en `tb_users` | `00000 / 1`, `00000 / 0` |
| `authenticated` | UPDATE `body` o destinatario de A | `42501` | `42501`, falta ACL de columna |
| `authenticated` | SELECT directo de perfiles | `42501` | `42501` |
| `authenticated` | TRUNCATE notificaciones | `00000 / —` | `42501` por ACL de tabla |
| `anon` | SELECT, INSERT, UPDATE, DELETE | `42501` en las cuatro operaciones | `42501` en las cuatro operaciones |
| `anon` | TRUNCATE notificaciones | `00000 / —` | `42501` por ACL de tabla |
| `service_role` | SELECT, UPDATE B e INSERT | `00000 / 2`, `00000 / 1`, `00000 / 1` | Mismos códigos y filas |
| `postgres`, dueño | SELECT, UPDATE B y DELETE B | `00000 / 2`, `00000 / 1`, `00000 / 1` | Mismos códigos y filas |

Se verificó `USAGE` de los roles en `public`. Después del candidato, la ACL de `authenticated` seguía dando SELECT y UPDATE de `read_at` pero no UPDATE de tabla, `body` o destinatario. La actualización de B devolvió cero filas con la misma identidad y privilegios con los que A se actualizó. Para probar `WITH CHECK` directamente, un control local temporal concedió UPDATE de destinatario, intentó reasignar A a B y recibió `42501 new row violates row-level security policy`. Se retiró el grant temporal y se verificó de nuevo su ausencia. Un control sin identidad devolvió cero filas. SELECT y UPDATE propios no se ampliaron a perfiles ni a otras filas.

**Recurrencia de defaults.** Se mantuvieron los mismos seis defaults, con igual huella en las tres capturas de ACL. TRUNCATE permaneció denegado a clientes sobre la tabla corregida. Crear una tabla de control por el mismo `postgres` después de la corrección volvió a conceder TRUNCATE a `authenticated` sobre el objeto nuevo. Repetir la revocación de tabla lo denegó con `42501`. Por tanto, la revocación permanece en la tabla existente. Tras recrearla debe ejecutarse de nuevo antes de abrir tráfico. Las dos notificaciones sintéticas seguían presentes y sin leer al terminar los controles. Después del rollback se verificaron cero filas sintéticas, ausencia de la tabla de control, ACL original y seis defaults.

A3.38 ya había observado el fallo de UPDATE propio y TRUNCATE permitido para `authenticated`. A3.39 los reprodujo, comprobó directamente el TRUNCATE de `anon`, verificó la corrección con la misma identidad y añadió el control aislado de `WITH CHECK` y la prueba de recurrencia al crear un nuevo objeto. [A3.38, casos de notificaciones](a3-38-isolated-privilege-rehearsal.md#ejecución-y-alcance-de-la-matriz).

## Uso desde la aplicación

`GET /api/notifications` lista notificaciones. `POST /api/notifications/[id]/read` y `POST /api/notifications/read-all` actualizan el estado de lectura. El servicio obtiene Auth, lo traduce al perfil HouseMate y pasa por servidor el `recipientUserId`. El repositorio usa el cliente administrativo de servicio, aplica el filtro de destinatario en lectura y escritura, y solo envía `read_at` en el UPDATE. El caso de una notificación también filtra por ID y comprueba si ya estaba marcada usando el mismo destinatario. La ruta de aplicación no usa el rol SQL `authenticated` para esos UPDATE. Por ello el fallo de RLS no demuestra que esas rutas HTTP fallen. Tampoco se encontró una ruta de aplicación que ejecute TRUNCATE sobre la tabla. El ensayo acredita capacidad SQL en el fixture y no la exposición en PostgREST ni el runtime alojado. [Rutas de actualización](../../app/api/notifications/read-all/route.ts#L12) · [Ruta de una notificación](../../app/api/notifications/[id]/read/route.ts#L14) · [Servicio de notificaciones](../../modules/notifications/notification.service.ts#L37) · [Repositorio](../../modules/notifications/notification.repository.ts#L144) · [Cliente de servicio](../../infrastructure/database/client.ts#L18).

## Evidencia, límites y siguiente paso

La evidencia se conserva fuera del checkout en `C:/Users/user/Documents/Codex/A339-67eca67fceec4940b86b406cf8991f9a`. La matriz `notification-probes.csv` registra los 42 casos por fase, rol efectivo, resultado esperado, SQLSTATE, filas y explicación. `notification-acl-snapshots.json` contiene las ACL, defaults y predicados antes y después. `notification-audit.log` registra el ensayo y rollback.

| Artefacto | SHA-256 |
|---|---|
| `notification-probes.csv` | `0212E73F06671ED6BC9681B1178F7C4F35A6A535A0A635527AECF6C80AB5462F` |
| `notification-acl-snapshots.json` | `38BEF8EF99968A9884C22B2C2B02BFF22CDEC100C811D90CB2669E33BB2A7BC6` |
| `notification-audit.log` | `659F09E24DDE23346DDA8E87FE8E7FDFD51FB95108698BF5B41B80888E46F713` |

El ensayo modela roles y defaults documentados, con Auth sintético y publicación de soporte local. No permite inferir equivalencia alojada, estado de Realtime, permisos indirectos de otros roles ni cierre del resto de los permisos residuales `Dxtm`. El siguiente incremento debe versionar por separado el candidato bajo aprobación y verificar su aplicación posterior al baseline y anterior a la reapertura, con estas aserciones de rol y recurrencia. Los permisos residuales fuera de notificaciones y el preflight alojado del rebuild siguen abiertos.

Se detuvo el PID del clúster nuevo, se verificó la liberación de 55439 y se eliminó únicamente su directorio de datos. Los servicios PostgreSQL 17 y 18 instalados permanecieron en ejecución. El paquete sellado y los 119 archivos preexistentes con cambios conservaron su SHA-256. Se añadió solo este informe al checkout. Git terminó con nueve archivos rastreados modificados, 111 sin seguimiento e índice vacío. No hubo SQL remoto, cambios en Supabase o Vercel, staging, commit ni push.

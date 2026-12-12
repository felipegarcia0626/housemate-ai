# A3.38 — Ensayo aislado de privilegios y default privileges

**Veredicto `BLOCKED_PRIVILEGE_MISMATCH`.** El baseline sellado y el seed se ejecutaron con éxito después de reproducir las seis ACL por defecto de R3 en `public`. Dos pruebas de notificaciones impiden dar el ensayo por aprobado. `authenticated` recibió `42501` al intentar actualizar `read_at` en su propia fila, pero pudo ejecutar `TRUNCATE` sobre la tabla. Ambos resultados se observaron en una instancia desechable, con datos sintéticos y rollback.

## Preflight, sello y aislamiento

El 1 de diciembre de 2026 se observó `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Git tenía nueve archivos rastreados modificados y 108 sin seguimiento. Se tomaron 117 huellas al inicio, que cubren los 116 archivos preexistentes y el informe A3.37. La conservación histórica de los 116 consta también en A3.37. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [A3.37](a3-37-object-dependency-privilege-reconciliation.md).

| Artefacto | SHA-256 comprobado |
|---|---|
| `deployment/housemate/manifest.json` | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| `deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql` | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| `deployment/housemate/categories-only.sql` | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| `C:/Users/user/AppData/Local/HouseMateBackups/A325-R3/remote.jsonl` | `EB8E2B4E311867A325416398F73052F5331851A8D9A124F9CBE986D976F2815B` |
| `C:/Users/user/AppData/Local/HouseMateBackups/A325-R3/local-baseline.jsonl` | `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF` |
| `C:/Users/user/Documents/Codex/a329-functional-acl-impact.csv` | `3A52BEFADC11705184B811E8F934DFD7D7D63C69656DDC468C55E24656CE0BA9` |

Se cotejaron también las 63 huellas de archivo fuente con el manifiesto. Ninguna discrepó. El instalador existente aportó binarios PostgreSQL 17.12. `initdb` creó un directorio nuevo dentro de `C:/Users/user/Documents/Codex/A338-8327bc3f3478467385815973b38bea8f`. `pg_ctl start` se detuvo con error de creación de token de Windows. Se inició el mismo binario `postgres.exe` directamente desde una cuenta sin elevación. El log registró el único listener IPv4 `127.0.0.1:55438`, y una conexión local confirmó `data_directory`, versión 17.12, dirección, puerto y `listen_addresses`. Antes del baseline se verificó otra vez la identidad de la base nueva `a338_acl`. Se limpiaron las variables `PG*` heredadas del proceso cliente y se especificó el destino por separado. El HBA temporal solo autorizó la conexión local de `supabase_admin`. No se usaron credenciales ni datos de producción.

## Rol creador y los seis defaults

El baseline ejecutó `SET ROLE postgres`. El log confirmó `session_user=supabase_admin`, `current_user=postgres`, `rolsuper=false` y `rolbypassrls=true`. Por tanto los objetos del paquete se crearon bajo `postgres`, sin elevarlo a superusuario como ocurría en el fixture A3.24. El administrador del clúster y el owner de Auth son roles locales de soporte. `anon`, `authenticated` y `service_role` son NOLOGIN y NOSUPERUSER. Solo `service_role` entre ellos tiene BYPASSRLS. Se probaron las combinaciones de SET e INHERIT documentadas para los roles API con `postgres`, `authenticator` y `supabase_realtime_admin`. Las membresías ajenas a ese perímetro y los servicios administrados no se clonaron. El rol efectivo usado modela R3 y el plan de replay, sin demostrar el rol histórico con el que se aplicaron migraciones en Supabase.

| Rol creador | Clase en `public` | ACL explícita por defecto verificada |
|---|---|---|
| `postgres` | Relaciones | `anon=Dxtm`, `authenticated=Dxtm`, `postgres=arwdDxtm`, `service_role=Dxtm`, todos de `postgres`. |
| `postgres` | Funciones | `postgres=X/postgres`. |
| `postgres` | Secuencias | `postgres=rwU/postgres`. |
| `supabase_admin` | Relaciones | `arwdDxtm` para `anon`, `authenticated`, `postgres` y `service_role`, de `supabase_admin`. |
| `supabase_admin` | Funciones | `X` para esos cuatro roles, de `supabase_admin`. |
| `supabase_admin` | Secuencias | `rwU` para esos cuatro roles, de `supabase_admin`. |

Antes del baseline se comparó la relación completa `pg_default_acl` con las seis tuplas R3, normalizando solo el orden, incluido grantor y ámbito. No había entradas globales explícitas en el modelo. El EXECUTE público incorporado de PostgreSQL sigue siendo relevante hasta que se revoca. Los controles crearon tablas, rutinas y secuencias por **ambos** roles. Confirmaron diferencias de default y ausencia de acceso de secuencia para el cliente en el control de `postgres`. Las pruebas de roles no otorgaron superusuario a clientes. [Defaults y atribución A3.29](a3-29-functional-acl-compatibility.md#defaults-remotos-y-validación-futura).

## Ejecución y alcance de la matriz

`psql` ejecutó el archivo sellado una sola vez con `ON_ERROR_STOP` y eco de sus marcadores. El baseline y el seed terminaron con código 0. La evidencia identifica los 63 componentes por marcador, tramo y SHA aplicado en la misma sesión exitosa. Incluye 0030 con guard de base vacía y 0064. Excluye 0063. La verificación posterior observó 28 tablas HouseMate, 134 categorías y RLS habilitado en drafts.

La [matriz CSV](a3-38-isolated-privilege-rehearsal-results.csv) registra 2.891 observaciones. Incluye 51 pruebas SQL de operación y proyecciones de catálogo para esquema, tablas, columnas, secuencias, rutinas, ownership y membresías. Los booleanos de catálogo no tienen SQLSTATE de denegación porque no ejecutan la operación. Las pruebas de operación registran SQLSTATE y, para RLS, número de filas. Cada operación de prueba se revirtió en una subtransacción y el fixture de prueba terminó con rollback. `NOT_REPRODUCIBLE` incluye ausencia de homólogo o proyección comparable y deltas históricos cuya causa no se atribuye automáticamente.

| Prioridad | Resultado y evidencia |
|---|---|
| 12 UPDATE por columna | `service_role` recibió `42501` por cada UPDATE, con esquema accesible y columnas existentes. El catálogo confirmó ausencia de los 12 permisos efectivos que aparecen en R3. [0052](../../database/migrations/0052_revoke_legacy_financial_write_paths.sql) · [A3.29](a3-29-functional-acl-compatibility.md#los-12-grants-update). |
| 19 EXECUTE históricos | `service_role` recibió `42501` por las 19 firmas existentes. Se confirmaron las 19 denegaciones por catálogo. R3 sí proyecta el EXECUTE de estas firmas. [0052](../../database/migrations/0052_revoke_legacy_financial_write_paths.sql) · [0053](../../database/migrations/0053_web_financial_crud_jwt.sql) · [0061](../../database/migrations/0061_pending_proposal_service_role_write_cut.sql) · [0062](../../database/migrations/0062_internal_financial_confirmation.sql). |
| Drafts y su aislamiento | `anon` y `authenticated` recibieron `42501` en TRUNCATE. El control de tabla nueva permitió TRUNCATE bajo el default de `postgres`, separando la revocación de un bloqueo ajeno. `service_role` pudo leer drafts. [0049](../../database/migrations/0049_restrict_agent_category_drafts_access.sql). |
| RPC WhatsApp | `service_role` tuvo EXECUTE en claim y los tres wrappers de drafts y alcanzó la validación interna del claim con `22023` usando parámetros nulos. `anon` recibió `42501` al invocar claim. `service_role` recibió `42501` al invocar directamente el guard interno y al insertar directamente en el registro de eventos procesados. Estos casos no reproducen el gateway o la carrera de `PAUSED`. [0046](../../database/migrations/0046_whatsapp_event_receipts.sql) · [0047](../../database/migrations/0047_whatsapp_event_operations.sql) · [0051](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql) · [A3.34](a3-34-paused-webhook-acknowledgement.md). |
| Notificaciones / privilegio insuficiente | `authenticated` leyó una fila propia de dos. `service_role` leyó ambas gracias a SELECT y BYPASSRLS. `authenticated` sí tiene el grant de UPDATE sobre `read_at` y acceso al esquema. Al usarlo recibió `42501` (`permission denied for table tb_users`). La policy UPDATE consulta `tb_users` directamente. 0039 reemplaza la policy SELECT con un helper y conserva la policy UPDATE. R3 también proyecta la policy UPDATE con esa subconsulta, permiso de UPDATE sobre `read_at` y ausencia de SELECT de `authenticated` sobre `tb_users`. El fallo operativo se observó solo en el ensayo. [0031, grant y policy](../../database/migrations/0031_create_notifications.sql#L53) · [0039, policy SELECT](../../database/migrations/0039_fix_notifications_realtime_select_policy.sql#L30). |
| Notificaciones / privilegio excesivo | `authenticated` pudo ejecutar TRUNCATE en `public.tb_notifications` (SQLSTATE `00000`) en la transacción de prueba. Es un efecto del default de relaciones `Dxtm`, observado también como ACL efectiva en R3. RLS no cubre TRUNCATE. El ensayo no acredita que PostgREST o la aplicación publiquen una ruta para ejercerlo. |
| Efecto transversal de los defaults | Frente al fixture A3.24 sin estos defaults se detectaron 305 ganancias comparables `Dxtm` sobre tablas o columnas del baseline. Incluyen 37 observaciones tabla/rol de TRUNCATE y 118 de REFERENCES por columna. Son pares de privilegio, no 305 objetos distintos. Las restricciones de FK y el contexto de aplicación se evalúan aparte. |

En la matriz, 62 filas `EXPECTED_EXPLICIT_REVOKE` son 31 verificaciones de catálogo y las 31 pruebas SQL de operación de los mismos permisos. Las cuatro filas `EXPECTED_EXPLICIT_GRANT` corresponden a los cuatro RPC de WhatsApp ausentes en R3. La comprobación de SQLSTATE distingue una denegación del SQL ejecutado frente a una ausencia de privilegio medida por el catálogo. En particular, no se cuenta el fallo de UPDATE de notificaciones como denegación correcta de acceso a otra fila.

## Realtime, límites y siguiente incremento

R3 proyectó `supabase_realtime` con dueño `postgres`, `allTables=false`, `viaRoot=false` y pertenencia de `public.tb_notifications`, con todas las columnas listadas y sin filtro de fila. La captura conserva aristas hacia objetos Realtime protegidos fuera de ese miembro HouseMate. El ensayo creó una publicación **vacía de soporte** para que 0037 pudiera resolverse localmente. Su contenido no acredita el de la publicación administrada. Antes del corte hace falta un inventario autorizado del destino que distinga pertenencia explícita, por esquema o global, confirme columnas, filtros, dueño y miembros ajenos. Una diferencia no explicada, modalidad incierta o riesgo para cualquier miembro ajeno obliga a detener el corte. [0037](../../database/migrations/0037_enable_notifications_realtime.sql) · [A3.37](a3-37-object-dependency-privilege-reconciliation.md).

El ensayo reproduce los seis defaults documentados y la parte pertinente de la herencia para un clúster PostgreSQL 17.12. Auth se representó con un esquema local, funciones auxiliares y dos usuarios sintéticos. El build, el gateway, las dependencias administradas reales, el ledger y la continuidad de Personal permanecen pendientes. El siguiente incremento debe fijar y probar el contrato de notificaciones: actualizar solo `read_at` de filas propias, sin abrir SELECT a perfiles ni conceder TRUNCATE a clientes. Debe revisar el alcance de los demás permisos residuales `Dxtm` antes de proponer una modificación del paquete. No se autoriza un corte a partir de este ensayo.

## Evidencia y cierre

Los artefactos de ejecución se conservaron en `C:/Users/user/Documents/Codex/A338-8327bc3f3478467385815973b38bea8f`. El log de preparación contiene las seis ACL, `baseline.log` la sesión sellada, `baseline-sources.csv` sus 63 marcadores y `verify-expanded.log` las aserciones por operación. El SHA-256 de la matriz CSV es `1AA7D9162C48A3CC5B7BFAAC170A16C46A036C2A307E6821790569C635D75105`.

`pg_ctl stop` confirmó el apagado. Se cotejaron el PID y la ruta física, se comprobó la ausencia de listener y se destruyó únicamente el directorio de datos nuevo. Los servicios Windows `postgresql-x64-17` y `postgresql-x64-18` permanecieron en ejecución y las conexiones del ensayo solo se dirigieron al clúster nuevo. Se verificaron de nuevo los hashes del paquete y los 117 archivos con cambios iniciales. Git quedó con nueve archivos rastreados modificados, 110 sin seguimiento e índice vacío. Los únicos archivos nuevos en el checkout son el informe y su matriz. Sin conexiones remotas, staging, commit ni push.

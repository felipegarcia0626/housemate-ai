# A3.27 — Propiedad de objetos y privilegios de drafts

**`BLOCKED_OWNERSHIP_RECONCILIATION`.** Las 36 claves de A3.26 se adjudicaron a HouseMate como 18 dependencias lógicas. Los 172 triggers inicialmente exclusivos del remoto tienen contraparte en el baseline. Quedan por adjudicar el efecto operativo de diferencias de ACL, la alcanzabilidad de privilegios excesivos de drafts y el historial de despliegue.

## Evidencia y método

Se verificaron los SHA-256 de las capturas R3/A3.24, el CSV original, el manifiesto y el SQL sellado contra A3.26. El manifiesto preserva la variante de 0030 ya ensayada e incluye 0064 y excluye 0063. Se usó la lista sellada de 63 componentes para rastrear los objetos y sus referencias. El cotejo anterior de todos los cuerpos SQL sigue siendo la evidencia de sellado. [A3.25](a3-25-remote-readonly-inventory.md) · [A3.26 y hashes de referencia](a3-26-catalog-scope-reconciliation.md) · [Manifiesto](../../deployment/housemate/manifest.json)

La captura remota está codificada en UTF-8. La local no pasa la decodificación UTF-8 estricta y sus descriptores en español se recuperan con Windows-1252. El CSV anterior contenía caracteres de sustitución y comparaba texto de `pg_describe_object` generado en idiomas distintos. Se normalizaron etiquetas de catálogo, conservando nombres, firmas, catálogos de ambos extremos, clase de dependencia y multiplicidad. Se contrastaron las claves con las filas estructuradas y con las referencias en SQL sellado. Una coincidencia de origen no adjudica al mismo dueño el destino de la arista.

La [matriz A3.27](../../../../Codex/a327-catalog-ownership-matrix.csv), SHA-256 `80A93149CC489303C4ABB1B4BC977CDFB375A7AE288D514D9F3136A9F32E0DAB`, conserva todas las filas y clasificaciones de A3.25 y añade las adjudicaciones para las 36 claves, las 12 claves comparativas duplicadas ya protegidas, los 1.239 registros exclusivos sin protección automática y la tabla de drafts. Para esos registros incluye origen, destino, referencias, multiplicidad, privilegios cuando aplican, riesgo, confianza y acción candidata. Las columnas de adjudicación vacías corresponden a filas ajenas al alcance de esta revisión. El CSV A3.25 permanece intacto.

## Las 36 claves

Cada fila siguiente identifica las dos claves individuales del CSV original, una en inglés y otra en español. La matriz conserva las 36 cadenas exactas y las firmas completas. En los dos inventarios, cada clave normalizada agrupa dos registros. La proyección no conserva los IDs de subobjeto necesarios para distinguir cada registro interno de `pg_depend`. La adjudicación es de propiedad de la dependencia lógica. Los destinos del mismo listado son objetos HouseMate acreditados por sus propias definiciones.

| Claves | Origen exacto y destino | Evidencia positiva y diferencia observada |
|---|---|---|
| 01 EN / 01 ES | `fn_confirm_pending_expense` → enum `expense_source` | 0018 y enum 0001. La firma usa el tipo. ACL efectiva distinta. |
| 02 EN / 02 ES | `fn_confirm_pending_income` → enum `expense_source` | 0019 y enum 0001. La firma usa el tipo. ACL efectiva distinta. |
| 03 EN / 03 ES | `fn_confirm_pending_expense_consistent` → enum `expense_source` | Sobrecarga de 0040 tras la variante anterior de 0021, con evolución en 0041/0044. Difieren definición, `search_path`, modo de seguridad y ejecución efectiva. |
| 04 EN / 04 ES | `fn_confirm_pending_income_consistent` → enum `expense_source` | Sobrecarga de 0040 tras la variante anterior de 0021, con evolución en 0041/0044. Difieren definición, `search_path`, modo de seguridad y ejecución efectiva. |
| 05 EN / 05 ES | `fn_confirm_pending_expense_eligible` → enum `expense_source` | 0042, 0044 y 0062. Difieren huella y ejecución efectiva. |
| 06 EN / 06 ES | `fn_confirm_pending_income_eligible` → enum `expense_source` | 0042 y 0044. Difieren huella y ejecución efectiva. |
| 07 EN / 07 ES | `fn_reject_pending_proposal` → enum `expense_source` | 0020 y enum 0001. Coincide la dependencia de firma, difiere la ejecución efectiva. |
| 08 EN / 08 ES | `fn_reject_pending_proposal` → enum `pending_operation_type` | 0020 y enum 0001. Coincide la dependencia de firma, difiere la ejecución efectiva. |
| 09 EN / 09 ES | `uq_agent_category_drafts_context_source` → `tb_agent_category_drafts.source` | 0023, columna en clave y predicado. La propiedad del índice coincide y la tabla tiene diferencias de RLS/ACL. |
| 10 EN / 10 ES | `uq_tb_categories_macro_name` → `tb_categories.movement_type` | 0022, columna en clave y predicado. El índice coincide en la proyección. |
| 11 EN / 11 ES | `uq_tb_categories_micro_name` → `tb_categories.movement_type` | 0022, columna en clave y predicado. El índice coincide en la proyección. |
| 12 EN / 12 ES | `uq_tb_invitations_actor_key` → `tb_household_invitations.idempotency_key` | 0038, columna en clave y predicado. El índice coincide en la proyección. |
| 13 EN / 13 ES | `uq_tb_notifications_recipient_deduplication_key` → `tb_notifications.deduplication_key` | 0031, columna en clave y predicado. El índice coincide en la proyección. |
| 14 EN / 14 ES | `uq_tb_pending_proposals_active_context` → `tb_pending_proposals.actor_member_id` | 0023, columna en clave y predicado. El índice coincide en la proyección. |
| 15 EN / 15 ES | `uq_tb_pending_proposals_active_context` → `tb_pending_proposals.source` | 0023, columna en clave y predicado. El índice coincide en la proyección. |
| 16 EN / 16 ES | Policy `tb_notifications_update_read_at_own` → `tb_users.auth_user_id` | 0031, columna en `USING` y `WITH CHECK`. La policy coincide en la proyección. |
| 17 EN / 17 ES | Policy `tb_notifications_update_read_at_own` → `tb_users.id` | 0031, columna en `USING` y `WITH CHECK`. La policy coincide en la proyección. |
| 18 EN / 18 ES | Policy `tb_notifications_update_read_at_own` → `tb_notifications.recipient_user_id` | 0031, columna en `USING` y `WITH CHECK`. La policy coincide en la proyección. |

**Adjudicación de las 36 claves `HOUSEMATE_CONFIRMED`.** La evidencia contradictoria para una equivalencia funcional es la deriva de las rutinas y sus permisos, incluida la ejecución efectiva remota de `service_role` donde el baseline la niega en esas firmas. Acción candidata **revisar**, con confianza alta para el origen y los extremos y granularidad insuficiente para comparar los registros físicos. Los 12 duplicados adicionales ya protegidos siguen en Auth, Storage o Vault. Son de alcance de plataforma y su DDL de origen exacto queda fuera de la evidencia HouseMate.

## Dependencias y triggers

Las 1.239 filas previamente `REMOTE_ONLY` sin marcado de protección quedan adjudicadas por alcance en la matriz. De ellas, 1.139 tienen contraparte tras comparar descriptores y padres lógicos. Las 100 restantes reflejan diferencias capturadas de ACL o límites de propiedad. El CSV conserva la comparación inicial para trazabilidad.

| Conjunto | Adjudicación y cadena | Riesgo y acción candidata |
|---|---|---|
| 172 triggers | HouseMate confirmado. Coinciden relación, rutina, tipo, habilitación y definición estructurada. Hay 14 triggers explícitos con definiciones de 0001, 0014, 0022 y 0023. Los restantes 158 derivan de 40 constraints FK. Se distinguieron por constraint padre, tabla, función RI y tipo de evento. PostgreSQL genera los triggers RI al crear la FK. Las FK de nombre generado de `tb_household_invitations.creator_user_id` y `tb_whatsapp_user_contexts.user_id` se anclaron al `REFERENCES` inline de 0038 y 0040. | Revisar junto con la tabla, rutina o FK que los crea y consume. Omitir los explícitos puede alterar cálculos, validación o actualización. Omitir una FK altera integridad y sus triggers derivados. |
| 851 dependencias ordinarias | 702 HouseMate y 149 compartidas. Se emparejaron 828 tras normalizar descriptores. Otras 17 son TOAST generado por PostgreSQL, emparejado por tabla padre, catálogos y clase interna. Las 6 restantes vinculan default ACL con `public`; aparecen en R3 sin contraparte en los componentes sellados. | Revisar las cadenas HouseMate y conservar las fronteras compartidas. TOAST sigue al objeto padre. El default ACL puede cambiar permisos de futuros objetos. |
| 216 dependencias compartidas | La arista conecta roles o metadatos de plataforma. Se emparejaron 122 por descriptor. Las 94 sin contraparte normalizada corresponden a ACL de relaciones/columnas (50), rutinas (19), grantees de default ACL (15), propietarios de default ACL (3), propietarios de extensiones (3) y ACL del esquema (4). Se confirma el alcance compartido, queda pendiente adjudicar el historial de concesión y el impacto efectivo. | Conservar. Revisar comparaciones de acceso y de propietarios antes de definir alcance. Las aristas no establecen que HouseMate sea dueño de los roles o extensiones, ni que todas sean necesarias para el replay. |

La matriz conserva las cadenas capturadas origen → destino y los componentes con referencias SQL. Un número de migración citado para una arista puede ser un consumidor, no la instrucción creadora. Los efectos de omisión de una arista funcional pueden incluir pérdida de enforcement, cambio de ejecución o errores del DDL que define su dependiente. Las dependencias textuales de PL/pgSQL y del código desplegado pueden quedar fuera de `pg_depend`. Los emparejamientos de TOAST corresponden al padre lógico y no al OID físico. La procedencia operativa de los 94 deltas compartidos y las seis aristas de default ACL sigue pendiente. Ninguna se convierte en candidata a retiro. El proyecto independiente `portfolio` queda fuera de alcance.

## Privilegios de `public.tb_agent_category_drafts`

0014 crea la tabla UUID y el trigger de actualización y concede CRUD a `service_role`. 0049 habilita RLS, revoca privilegios de tabla a `PUBLIC`, `anon` y `authenticated`, y revoca su ejecución en los tres RPC directos de WhatsApp. Ninguna captura muestra FORCE RLS ni policies en esta tabla. El baseline protege con ACL y RLS habilitado sin policies para roles sujetos a RLS. El propietario es `postgres` en ambos catálogos y `service_role` tiene BYPASSRLS. No hay secuencia propiedad de la tabla ni columnas identity cuyo permiso habilite esta ruta. [0014](../../database/migrations/0014_agent_category_draft.sql) · [0049](../../database/migrations/0049_restrict_agent_category_drafts_access.sql)

| Rol o nivel | R3 | A3.24 |
|---|---|---|
| `anon` y `authenticated` en tabla | Directos y efectivos `MAINTAIN`, `REFERENCES`, `TRIGGER`, `TRUNCATE`, sin opción de grant. No se observaron `SELECT`, `INSERT`, `UPDATE`, `DELETE`. | Sin privilegios de tabla. |
| ACL de columna | ACL directa nula en todas las columnas en ambas capturas. En remoto, `REFERENCES` efectivo para los roles cliente procede de la tabla. | Sin privilegios efectivos de columna de esos roles. |
| `PUBLIC` | Sin privilegios de tabla. | Sin privilegios de tabla. |
| `service_role` | CRUD más los cuatro privilegios anteriores. | CRUD. |
| Acceso a esquema y membresías | `anon` y `authenticated` tienen `USAGE` en `public`, son NOLOGIN y no tienen BYPASSRLS. `authenticator` tiene LOGIN y membresías con SET hacia los roles de API, sin herencia por esas membresías. | Fixture local con ACL esperadas de tabla y RPC. No representa el gateway remoto. |

El default ACL remoto de `postgres` en `public` para relaciones concede `Dxtm` a los roles cliente y a `service_role`. Es coherente con el patrón de privilegios de R3, pero no demuestra que ese default generara los grants actuales. Ya existe el hallazgo sobre default ACL para objetos futuros. [FINDING-018](audit_findings.md#finding-018)

- **`TRUNCATE`.** El privilegio SQL está acreditado para los dos roles. RLS no se aplica a `TRUNCATE` y el trigger `BEFORE UPDATE` no se dispararía. No se observó una FK entrante en esta proyección. El impacto potencial es pérdida de datos si se alcanza una sesión SQL o una ruta que ejecute la operación bajo ese rol y se satisfacen las restricciones de ejecución. No se identificó esa ruta.
- **`DELETE`, `UPDATE`, `INSERT`, `SELECT`.** RLS apagado en R3 elimina esa barrera para roles sujetos a ella, pero el acceso directo también necesita ACL. La captura no concede CRUD de tabla ni de columna a los roles cliente. Los accesos por propietario, BYPASSRLS o RPC autorizado se juzgan por su propio contexto y controles. `TRIGGER`, `REFERENCES` y `MAINTAIN` son capacidades SQL adicionales con precondiciones propias. El catálogo muestra ejecución de `fn_set_updated_at()` para roles cliente, sin una ruta comprobada para crear un trigger.
- **Web.** `POST /api/agent` deriva contexto autenticado. El repositorio usa un cliente servidor con JWT para crear mediante `fn_create_web_agent_draft` y un cliente de servicio para acceder a drafts con filtros de hogar, miembro, conversación y fuente. 0048 define el RPC web `SECURITY DEFINER`, de `postgres`, con `EXECUTE` para `authenticated`, fuente WEB y controles de identidad y membresía. R3 no contiene ese RPC. La ruta presente en el checkout no acredita el despliegue remoto ni un acceso equivalente.
- **WhatsApp.** El webhook valida la firma antes del flujo de servicio. Los wrappers de drafts de 0047 son `SECURITY DEFINER`, con `search_path` fijado y controles de evento y conversación. R3 conserva sus huellas y ejecución de servicio. Los helpers directos son invoker con ejecución de servicio y sin ejecución cliente en ambas capturas. No se encontró en el checkout una ruta que emita `TRUNCATE` o SQL arbitrario. El catálogo no prueba qué endpoints o RPC están desplegados o expuestos.

Acción candidata **revisar**. La confianza es alta en ACL, roles, ownership y RLS capturados. Sigue sin probarse la cadena desde una credencial o transacción alcanzable hasta `TRUNCATE` u otra capacidad residual. Hace falta acreditar exposición de esquemas/RPC, código efectivamente desplegado, roles de sesión y SQL ejecutable bajo roles cliente; no se solicitó probarlos en remoto. [RPC web 0048](../../database/migrations/0048_web_jwt_financial_context.sql) · [Wrappers 0047](../../database/migrations/0047_whatsapp_event_operations.sql) · [API Agent](../../app/api/agent/route.ts) · [Webhook](../../app/api/webhooks/whatsapp/route.ts) · [Repositorio](../../modules/agent/category-draft.repository.ts)

## Ledger y cierre

**`LEDGER_HISTORY_UNDETERMINED`.** El ledger de HouseMate no apareció en R3 y el SQL sellado se ejecutó localmente sin requerirlo. La guía local contempla SQL Editor y FINDING-009 alude a la aplicación de 0039 en un entorno de desarrollo, sin vínculo verificable con el proyecto, roles de despliegue o ledger observado. No se acredita un historial de aplicación. [A3.26](a3-26-catalog-scope-reconciliation.md) · [FINDING-009](audit_findings.md#finding-009)

El cierre queda bloqueado por la falta de historial acreditado, las 94 diferencias compartidas y seis aristas de defaults que requieren adjudicación operativa, la evidencia incompleta del DDL original de las 12 claves de plataforma ya protegidas y la falta de evidencia de la ruta de ejercicio de privilegios de drafts. La metadata preservada no permite vincular las duplicidades con IDs físicos. No se prepara ni autoriza el corte.

Se creó este informe y la matriz A3.27 fuera del checkout. Se preservó la matriz fuente y los cambios preexistentes. Git quedó con 6 archivos modificados preexistentes y 98 sin seguimiento, incluido este informe. Se usaron archivos, búsquedas, hashes y Git locales. Cero conexiones de red, consultas de base de datos, DDL o DML. Índice vacío, sin staging, commit ni push.

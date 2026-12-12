# A3.36 — Preparación del rebuild selectivo de HouseMate

**Veredicto `PASS_READINESS_ASSESSED_NEXT_STEP_IDENTIFIED`.** La evaluación queda completa. El rebuild sigue bloqueado. El primer impedimento es acreditar qué permisos efectivos produciría el paquete sellado con el rol de creación y los defaults del proyecto alojado, dentro de un perímetro selectivo que preserve a los dependientes y componentes ajenos. El ensayo local y la corrección de WhatsApp reducen riesgos específicos y dejan abierta esa diferencia.

## Resumen ejecutivo

- A3.24 ejecutó el baseline y el seed sellados en PostgreSQL 17.12 local. Se verificaron 63 cuerpos, 134 categorías, aprovisionamiento idempotente, invitaciones, RLS, ACL y Realtime del fixture. R3 reportó PostgreSQL 17.6 y no mostró el sufijo que acreditaría el build Supabase `17.6.1.155`. El `postgres` del fixture era superusuario sin LOGIN. R3 registró un rol `postgres` con LOGIN y BYPASSRLS, sin superusuario. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [A3.25-R3](a3-25-remote-readonly-inventory.md#A325-R3--Reintento-autorizado) · [A3.29](a3-29-functional-acl-compatibility.md#defaults-remotos-y-validación-futura).
- A3.27 y A3.28 adjudicaron las claves y relaciones de dependencia antes ambiguas de la captura. La brecha operativa es especificar qué puede retirarse o recrearse y qué privilegios y dependencias deben sobrevivir, con reglas de aceptación verificables. La captura de R3 se limita a metadatos del 27 de noviembre de 2026. [A3.26](a3-26-catalog-scope-reconciliation.md) · [A3.27](a3-27-object-ownership-and-privilege-review.md) · [A3.28](a3-28-acl-and-dependency-reconciliation.md).
- A3.34 corrigió el acuse `PAUSED` en el checkout y lo verificó con un POST firmado y dobles de prueba. A3.35 confirmó ESLint focalizado y TypeScript global. El único cambio de formato atribuible a A3.34 recibió el ajuste autorizado después de A3.35. La ejecución completa de Prettier sigue registrada como fallida y no se repitió tras ese ajuste. [A3.34](a3-34-paused-webhook-acknowledgement.md) · [A3.35](a3-35-static-validation.md#resultados-de-la-ejecución-manual) · [Ajuste del harness](../../tests/phase-4-whatsapp-functional.cjs#L1356).

## Integridad de la evidencia

Se recalcularon los SHA-256 de los siguientes archivos locales. Coinciden con A3.24–A3.26. Se reutilizaron las comprobaciones previas de cada cuerpo y del orden del paquete. Los 63 cuerpos incluyen 0001–0062, la variante validada de 0030 y 0064. El paquete excluye 0063. [A3.23](a3-23-baseline-package-and-deployment.md) · [A3.26](a3-26-catalog-scope-reconciliation.md#evidencia-local) · [Manifiesto](../../deployment/housemate/manifest.json).

| Artefacto | SHA-256 |
|---|---|
| Baseline SQL `20261123000100_housemate_clean_baseline.sql` | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| `categories-only.sql` | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| `manifest.json` | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Catálogo remoto R3 | `EB8E2B4E311867A325416398F73052F5331851A8D9A124F9CBE986D976F2815B` |
| Catálogo local A3.24 | `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF` |
| Matriz de diferencias R3 | `A488BCC3FD40D1D464C5A103C6E8E9C9839107FCC79B5F34F3444620DE628B9C` |

## Matriz de preparación

`PASS` se aplica al alcance demostrado en la fila. `BLOCKED` identifica una brecha observada que impide cerrar el área. `PENDING` identifica una comprobación o decisión concreta. `NOT_AUTHORIZED` reserva las acciones que necesitan permiso explícito.

| Área | Estado | Evidencia e impacto | Condición de cierre y modalidad |
|---|---|---|---|
| Identidad del proyecto Supabase en R3 | `PASS` | El inventario autorizado se hizo en `ikrnstbdpthdejiqrzoz` con Session Pooler, TLS `verify-full`, transacción de solo lectura y `ROLLBACK`. Acredita el destino y la sesión de ese inventario. [A3.25](a3-25-remote-readonly-inventory.md). | Verificar de nuevo el destino al conectar en cualquier operación futura. Requiere autorización remota propia. |
| Integridad del paquete A3.24 | `PASS` | Coinciden los tres hashes sellados. La ejecución acreditó 63 cuerpos en el orden del manifiesto, sin 0063. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md). | Conservar las huellas como criterio de preflight. Comprobación local. |
| Compatibilidad con PostgreSQL 17 local | `PASS` | Bootstrap y seed completos en PG17.12 local. Hubo fallos previos del fixture por ausencia de `postgres` y por ownership con otro rol. El ensayo válido corrigió el contexto de ejecución. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md). | Evidencia suficiente para el fixture acreditado. |
| Equivalencia en Supabase PostgreSQL 17 | `PENDING` | R3 acredita versión de servidor 17.6. El build exacto, los atributos del rol y las dependencias administradas quedan fuera de la equivalencia demostrada por el fixture. [A3.25](a3-25-remote-readonly-inventory.md) · [A3.29](a3-29-functional-acl-compatibility.md). | Definir los atributos y permisos que debe reproducir un ensayo aislado y obtener evidencia del entorno autorizado. Cualquier acceso alojado requiere autorización. |
| Ledger de migraciones | `BLOCKED` | R3 no vio `supabase_migrations.schema_migrations` en el catálogo capturado. Los historiales de Auth, Realtime y Storage son administrados. El estado sigue `LEDGER_HISTORY_UNDETERMINED`. [A3.26](a3-26-catalog-scope-reconciliation.md#ledger) · [A3.22](a3-22-migration-versioning-and-ledger.md). | Acreditar el mecanismo histórico o aprobar una política explícita para un proyecto sin ledger HouseMate visible. Registrar solo la ID `20261123000100` tras la ejecución y verificación autorizadas, si se aprueba ese carril. El diseño es local. La inspección o escritura remota requiere autorización. |
| Ownership en la captura remota | `PASS` | Se adjudicaron 36 claves como 18 dependencias HouseMate y se distinguieron los 172 triggers con contraparte. Los 100 registros restantes de A3.28 quedaron clasificados como 69 HouseMate, 28 compartidos y 3 administrados. Acredita la clasificación histórica. [A3.27](a3-27-object-ownership-and-privilege-review.md) · [A3.28](a3-28-acl-and-dependency-reconciliation.md). | Traducir esas clasificaciones en una lista explícita de candidatos antes del corte, con identidad, dueño y evidencia. El siguiente incremento local puede preparar esa lista. |
| ACL y privilegios efectivos | `BLOCKED` | R3 muestra seis defaults explícitos de `public` para `postgres` y `supabase_admin` y el fixture no los tenía. A3.28 registra 12 grants directos de UPDATE por columna y 19 de EXECUTE de `service_role` ausentes del baseline. En drafts, R3 muestra RLS apagado y `TRUNCATE` de los roles cliente, sin ruta de aplicación acreditada para ejercerlo. Un replay puede añadir privilegios o fallar las aserciones de permisos. [A3.28](a3-28-acl-and-dependency-reconciliation.md) · [A3.29](a3-29-functional-acl-compatibility.md). | Establecer por firma, objeto y rol los permisos esperados, qué defaults deben conservarse y qué debe abortar el plan. Después acreditar rol efectivo de creación, herencia, defaults y permisos resultantes en un entorno representativo autorizado. No hace falta reconstruir el historial de cada grant para fijar un contrato de ACL futuras. |
| Dependencias y objetos compartidos | `PENDING` | La clasificación histórica existe. Queda por traducirla en un perímetro de operaciones con dependencias entrantes y salientes y comprobar si hay consumidores externos o dinámicos que el catálogo no representa. [A3.27](a3-27-object-ownership-and-privilege-review.md) · [A3.28](a3-28-acl-and-dependency-reconciliation.md#fronteras-compartidas). | Lista local de candidatos y preservación, evidencia por dependencia que cruza la frontera y condición de exclusión ante una dependencia sin verificar. Una actualización puntual del catálogo o evidencia del runtime exige autorización. |
| Compatibilidad del deployment histórico | `BLOCKED` | A3.30 y A3.31 vinculan el dominio en el instante R3 al SHA `1962ccff2b16474a5aac8992c22293cf0f434953`. R3 carecía de los cuatro RPC analizados. Ese mismo SHA histórico no reconoce `begin PAUSED` contra el contrato del baseline. La corrección existe en el árbol local y la revisión histórica sigue siendo la misma. [A3.30](a3-30-deployment-version-and-whatsapp-compatibility.md) · [A3.31](a3-31-deployed-code-r3-compatibility.md) · [A3.32](a3-32-whatsapp-rpc-contract-reconstruction.md). | Para una futura puesta en servicio, identificar y validar una versión que incluya A3.34 en el entorno objetivo. Verificar rutas y rol del runtime sin exponer secretos. Validación y despliegue alojados requieren permisos separados. |
| Contrato RPC de WhatsApp en el baseline | `PASS` | El catálogo local confirma firmas, retornos y ACL de `fn_claim_whatsapp_event` y de los wrappers `fn_create_whatsapp_draft_event`, `fn_update_whatsapp_draft_event` y `fn_delete_whatsapp_draft_event`. El servicio usa `service_role` en el SQL ensayado. A3.32 traza guards y dependencias y acredita la independencia de 0063 para este alcance. [A3.32](a3-32-whatsapp-rpc-contract-reconstruction.md#matriz-de-las-cuatro-funciones). | Ejecución integral vía gateway y roles alojados queda pendiente de validación autorizada. |
| Pruebas funcionales del webhook | `PASS` | El POST firmado del harness comprobó el mismo HTTP 200 `DUPLICATE` para `claim PAUSED` y `begin PAUSED`, sin agente, envío ni RPC posterior. También validó `STARTED`, `ALREADY_STARTED` y los errores de `begin`. [A3.33](a3-33-whatsapp-paused-event-semantics.md) · [A3.34](a3-34-paused-webhook-acknowledgement.md). | Evidencia local con mocks. La intercalación real entre sesiones y el gateway queda fuera de esa prueba. |
| Lint y TypeScript | `PASS` | Verificación manual con `A335_LINT_EXIT=0` para los tres archivos de A3.34 y `A335_TYPECHECK_EXIT=0` para el proyecto. El preset principal de Next excluye `.cjs` y TypeScript tampoco revisa el harness CJS. [A3.35](a3-35-static-validation.md#resultados-de-la-ejecución-manual). | Alcance acreditado. En A3.36 solo se verificó el ajuste de formato posterior por lectura. |
| Formato | `BLOCKED` | `A335_FORMAT_EXIT=1` en archivos completos. Ambos fallaban ya en HEAD. Se verificó que la llamada multilínea en el test coincide con la única propuesta de Prettier atribuible a A3.34. [A3.35](a3-35-static-validation.md#diagnóstico-de-formato) · [Harness actual](../../tests/phase-4-whatsapp-functional.cjs#L1356). | Un chequeo verde de archivos completos requeriría autorizar el formato preexistente y volver a comprobarlo. Puede resolverse localmente en un cambio separado. No condiciona la adjudicación del perímetro de datos. |
| Estrategia de ejecución selectiva | `BLOCKED` | A3.19/A3.22 describen retirada por identidad y `RESTRICT`, baseline, seed, verificación y registro posterior. El ensayo parte de una base vacía. Falta aprobar el conjunto de retirada, las comprobaciones de plataforma y ACL y las condiciones de recuperación. El baseline conserva sus límites de transacción. [A3.19](a3-19-clean-rebuild-plan.md) · [A3.22](a3-22-migration-versioning-and-ledger.md) · [Paquete](../../deployment/housemate/README.md). | Resolver primero el contrato de preservación y permisos. Antes de un corte futuro se deberán acreditar el backup, control de escritores y despliegues automáticos, preflight, verificación y recuperación por fase. Todo acceso y ejecución tienen autorización independiente. |
| Protección de componentes administrados y ajenos | `PENDING` | El perímetro debe preservar `public`, Auth y sus usuarios, Storage y su contenido, Vault, extensiones, roles y ACL administradas, publicaciones y miembros ajenos. R3 registra la FK de `public.tb_users` a `auth.users` y la membresía de `public.tb_notifications` en `supabase_realtime`. Los triggers RI siguen a la FK. El esquema `portfolio` observado dentro de HouseMate se protege por separado del proyecto independiente `portfolio`, que queda fuera del alcance. [A3.19](a3-19-clean-rebuild-plan.md) · [A3.25](a3-25-remote-readonly-inventory.md) · [A3.26](a3-26-catalog-scope-reconciliation.md). | Acreditar por identidad la frontera y la forma de membresía de Realtime antes de decidir sobre el vínculo propio. Preservar componentes compartidos y desconocidos. Verificación local de la captura y validación futura autorizada del estado vigente. |
| Continuidad de Personal, membresías y perfiles | `PENDING` | El fixture crea un hogar `Personal` por usuario desde onboarding, con OWNER/ACTIVE e idempotencia. Las invitaciones entregan MEMBER/ACTIVE. La ruta limpia puede generar otros UUID y el aprovisionamiento es bajo demanda. R3 no leyó perfiles, hogares ni membresías. La aceptación de perder el historial financiero no acredita qué asociaciones históricas de identidad y acceso deben conservarse. [A3.21](a3-21-empty-rebuild-and-owner-provisioning.md) · [A3.22](a3-22-migration-versioning-and-ledger.md) · [Continuidad anterior](a3-18-7-continuity-gap-analysis.md). | Identificar qué vínculos deben conservarse y cuáles podrán regenerarse con una decisión explícita. Si se exige preservar una relación concreta, se necesita evidencia específica y un procedimiento aprobado. Lectura eventual de asociaciones requiere autorización y alcance mínimos. |
| Acciones que conecten o cambien los entornos | `NOT_AUTHORIZED` | R3 fue una autorización histórica de una sesión. El ensayo local y los informes no autorizan acceso adicional, despliegue, alteraciones ni corte. [A3.25](a3-25-remote-readonly-inventory.md) · [A3.24](a3-24-postgresql-17-baseline-rehearsal.md). | Cada acceso o ejecución requiere aprobación expresa del usuario. |

La semántica de `PAUSED` se conserva en SQL. El drenaje invalida el derecho a procesar y mantiene el recibo de deduplicación. Reabrir la admisión permite eventos nuevos y no readmite el mismo evento pausado. El caller local cancela el heartbeat y omite la liberación, el procesamiento y el envío tras recibir el resultado. Una renovación iniciada antes de que llegue la respuesta sigue sujeta al fence SQL existente. Las pruebas de A3.34 no reproducen esa intercalación en una base de datos real. [Semántica A3.33](a3-33-whatsapp-paused-event-semantics.md) · [Caller local](../../modules/whatsapp/whatsapp.service.ts#L1069) · [Evidencia A3.34](a3-34-paused-webhook-acknowledgement.md#pruebas-añadidas).

## Prioridad y siguiente incremento

1. **Perímetro de protección y ACL efectivas.** Es el bloqueo principal. Los defaults alojados y los atributos del rol difieren del fixture. Sin condiciones verificables para los roles, los objetos y las dependencias cruzadas, no se puede aprobar un inventario de retirada selectiva.
2. **Ledger, recuperación y continuidad.** La estrategia necesita una decisión explícita para el caso de ledger ausente, reglas de fallo por fase y un alcance acordado para conservar perfiles y membresías. La evidencia de aprovisionamiento limpio cubre creación futura.
3. **Integración del destino y versión de aplicación.** Quedan la comprobación de permisos y funciones en un entorno representativo, los consumidores por gateway y la verificación de una versión que incorpore el acuse corregido. La deuda de formato pertenece a una decisión separada de mantenimiento del código.

**Siguiente incremento recomendado A3.37 — Contrato de preservación y ACL del rebuild selectivo.** Trabajo local y documental con la captura R3, sus matrices ya adjudicadas, el baseline sellado y los contratos existentes. Convertir las clasificaciones anteriores en decisiones verificables de preservación y candidatos a recreación. Limitar el análisis a las dependencias que cruzan ese perímetro y a los privilegios efectivos relevantes. Para cada candidato, registrar identidad, propietario, dependencias externas, rol de creación, defaults relevantes, permisos esperados y condición de exclusión o aborto. Entregar también la lista mínima de evidencia faltante, separando lo comprobable localmente de lo que requeriría una autorización posterior. El incremento termina al identificar qué decisiones están acreditadas y qué evidencia concreta impide aprobar las restantes. No incluye actualización remota de R3, scripts de retirada ni SQL de ejecución.

## Acciones todavía no autorizadas

- Nuevas conexiones a Supabase, Vercel o al proyecto independiente `portfolio`, e inspección de datos o configuración alojada.
- Pruebas o SQL, incluidas migraciones, DDL, operaciones de datos, conciliación del ledger y cambios de ACL, RLS, roles, defaults o publicaciones.
- Retirada de objetos, restauraciones, reconstrucción selectiva, despliegues, cambios de tráfico o de configuración administrada.
- Edición de código, formato, migraciones, manifiesto o paquete sellado, y regeneración de sus artefactos.
- Staging, commit y push.

## Cierre local

Checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Al inicio había 9 archivos rastreados modificados, 106 sin seguimiento e índice vacío. Se verificaron por SHA-256 los 115 archivos preexistentes antes y después. El cierre conserva las 9 modificaciones, suma este informe para 107 archivos sin seguimiento y mantiene el índice vacío. `git diff --check` pasó. No hubo conexiones, SQL, pruebas ni cambios fuera de este informe.

<details>
<summary>Estado Git completo al inicio</summary>

```text
 M docs/architecture/audit_findings.md
 M modules/whatsapp/whatsapp-event.repository.ts
 M modules/whatsapp/whatsapp.service.ts
 M package.json
 M scripts/run-sql-tests-supervisor.ps1
 M scripts/run-sql-tests.cjs
 M scripts/sql-test-job-supervisor.cs
 M tests/phase-4-whatsapp-functional.cjs
 M tests/web-pending-proposal-concurrency.cjs
?? database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql
?? database/migrations/0064_provision_personal_household_owner.sql
?? deployment/housemate/.gitattributes
?? deployment/housemate/New-BaselinePackage.ps1
?? deployment/housemate/README.md
?? deployment/housemate/categories-only.sql
?? deployment/housemate/manifest.json
?? deployment/housemate/supabase/config.toml
?? deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql
?? docs/architecture/a3-18-1-read-only-access-investigation.md
?? docs/architecture/a3-18-10-remote-readonly-scope.md
?? docs/architecture/a3-18-11-selective-readonly-executor.md
?? docs/architecture/a3-18-12-types-remote-readonly-execution.md
?? docs/architecture/a3-18-13-pending-routine-signature-analysis.md
?? docs/architecture/a3-18-14-generalized-signature-comparator.md
?? docs/architecture/a3-18-15-selective-signature-comparator-integration.md
?? docs/architecture/a3-18-16-types-remote-execution-readiness.md
?? docs/architecture/a3-18-17-categories-ddl-concurrency-guard.md
?? docs/architecture/a3-18-18-namespace-lock-experiment.md
?? docs/architecture/a3-18-19-oid-bound-category-reads.md
?? docs/architecture/a3-18-2-postgres-read-only-connection.md
?? docs/architecture/a3-18-20-cursor-oid-verification.md
?? docs/architecture/a3-18-21-production-category-protection.md
?? docs/architecture/a3-18-22-lock-first-protection.md
?? docs/architecture/a3-18-23-integral-namespace-protection.md
?? docs/architecture/a3-18-24-category-protection-alternatives.md
?? docs/architecture/a3-18-25-persistent-views-discard-test.md
?? docs/architecture/a3-18-26-category-accreditation-architecture.md
?? docs/architecture/a3-18-27-physical-copy-isolation-feasibility.md
?? docs/architecture/a3-18-28-paused-physical-backup-assessment.md
?? docs/architecture/a3-18-3-session-pooler-tls-verification.md
?? docs/architecture/a3-18-4-local-strict-tls-harness.md
?? docs/architecture/a3-18-5-1-manual-execution-preparation.md
?? docs/architecture/a3-18-5-2-credential-construction-audit.md
?? docs/architecture/a3-18-5-remote-read-only-session-accreditation.md
?? docs/architecture/a3-18-6-1-supabase-access-discovery.md
?? docs/architecture/a3-18-6-personal-read-only-preflight.md
?? docs/architecture/a3-18-7-continuity-gap-analysis.md
?? docs/architecture/a3-18-8-category-and-type-reconciliation.md
?? docs/architecture/a3-18-8-category-seeds.v1.json
?? docs/architecture/a3-18-9-reconciliation-query-rehearsal.md
?? docs/architecture/a3-18-personal-read-only-preflight.md
?? docs/architecture/a3-19-clean-rebuild-plan.md
?? docs/architecture/a3-20-consolidated-rebuild.md
?? docs/architecture/a3-21-empty-rebuild-and-owner-provisioning.md
?? docs/architecture/a3-22-migration-versioning-and-ledger.md
?? docs/architecture/a3-23-baseline-package-and-deployment.md
?? docs/architecture/a3-24-1-local-postgresql-17-instance.md
?? docs/architecture/a3-24-postgresql-17-baseline-rehearsal.md
?? docs/architecture/a3-25-1-local-tcp-diagnostic.md
?? docs/architecture/a3-25-2-windows-policy-inspection.md
?? docs/architecture/a3-25-remote-readonly-inventory.md
?? docs/architecture/a3-26-catalog-scope-reconciliation.md
?? docs/architecture/a3-27-object-ownership-and-privilege-review.md
?? docs/architecture/a3-28-acl-and-dependency-reconciliation.md
?? docs/architecture/a3-29-functional-acl-compatibility.md
?? docs/architecture/a3-30-deployment-version-and-whatsapp-compatibility.md
?? docs/architecture/a3-31-deployed-code-r3-compatibility.md
?? docs/architecture/a3-32-whatsapp-rpc-contract-reconstruction.md
?? docs/architecture/a3-33-whatsapp-paused-event-semantics.md
?? docs/architecture/a3-34-paused-webhook-acknowledgement.md
?? docs/architecture/a3-35-static-validation.md
?? scripts/a325-tls-diagnostic.ps1
?? scripts/capture-a325-local-baseline.ps1
?? scripts/inspect-a3252-windows-policy.ps1
?? scripts/personal-remote-preflight-queries.cjs
?? scripts/personal-remote-preflight.cjs
?? scripts/personal-selective-queries.cjs
?? scripts/personal-selective-readonly.cjs
?? scripts/postgres-signature-comparator.cjs
?? scripts/run-a324-sealed-baseline.ps1
?? scripts/run-a325-r1.ps1
?? scripts/run-housemate-rebuild-rehearsal.ps1
?? scripts/run-personal-continuity.ps1
?? scripts/sql-reference-catalog.cjs
?? scripts/sql-reference-catalog.sql
?? tests/a1-0063-migration-contract.cjs
?? tests/fixtures/a3-20/platform.sql
?? tests/fixtures/a3-20/retire.sql
?? tests/fixtures/a3-20/retirement-negative.sql
?? tests/fixtures/a3-20/verify.sql
?? tests/fixtures/a3-21/0030-empty-path.sql
?? tests/fixtures/a3-21/historical.sql
?? tests/fixtures/a3-21/invited-member.sql
?? tests/fixtures/a3-21/partial-rollback.sql
?? tests/personal-category-structure.cjs
?? tests/personal-continuity-fixture.cjs
?? tests/personal-continuity-format.cjs
?? tests/personal-continuity.cjs
?? tests/personal-cursor-oid.cjs
?? tests/personal-integral-namespace.cjs
?? tests/personal-lock-first.cjs
?? tests/personal-namespace-lock.cjs
?? tests/personal-oid-read.cjs
?? tests/personal-persistent-views.cjs
?? tests/personal-reconciliation-queries.cjs
?? tests/personal-remote-preflight.test.cjs
?? tests/personal-selective-readonly.cjs
?? tests/personal-selective-readonly.test.cjs
?? tests/personal-selective-signature-diagnostics.test.cjs
?? tests/phase-4-a1-0063-convergence.sql
?? tests/phase-4-a1-0063-version.sql
?? tests/postgres-signature-comparator.test.cjs
?? tests/postgres-strict-tls.cjs
?? tests/run-personal-persistent-views.ps1
?? tests/sql-reference-catalog.test.cjs
```

</details>

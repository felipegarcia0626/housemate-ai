# Audit Findings

### FINDING-020

- **Área:** Reconciliación selectiva / DDL concurrente en Categories.
- **Estado:** OPEN (análisis estático del motor).
- **Descripción:** El guard valida tablas de `public` y el SELECT posterior vuelve a resolver esos nombres. Los locks de tabla por sí solos no bloquean `ALTER SCHEMA … RENAME`; un nuevo esquema homónimo puede cambiar la resolución de la consulta sin modificar los OID bloqueados.
- **Criterio de resolución:** Demostrar protección de la identidad de esquema y relaciones hasta rollback y verificarla con sesiones locales coordinadas. Categories y Both permanecen bloqueados para uso remoto. [Análisis A3.18.17](a3-18-17-categories-ddl-concurrency-guard.md)
- **Avance A3.18.18:** El harness manual en PostgreSQL 18.4 completó 22 escenarios y reprodujo la lectura de un OID diferente con locks de tabla solos. Catalog SHARE bloqueó el rename ensayado, también bloqueó DDL ajeno de esquema y devolvió `42501` con el rol ordinario de prueba. El hallazgo sigue abierto para demostrar cobertura integral y viabilidad con el rol de conexión. [Experimento A3.18.18](a3-18-18-namespace-lock-experiment.md)
- **Avance A3.18.19:** Se preparó un probe del guard y SQL completos con cursor, PREPARE y locks combinados. Node devolvió EPERM antes de iniciar PostgreSQL. La evidencia experimental nueva queda pendiente y el hallazgo permanece abierto. [Lecturas vinculadas a OID](a3-18-19-oid-bound-category-reads.md)
- **Evidencia manual A3.18.19:** En 18.4 coincidieron los cuatro OID cuando el DDL confirmó antes del guard. La corrida se detuvo al comparar contadores absolutos de scans; se corrigió el probe para usar deltas. El resto de escenarios y la garantía integral siguen pendientes.
- **Corrida corregida A3.18.19:** PostgreSQL local 18.4, salida 0 y limpieza confirmada. El cursor y la consulta preparada leyeron los OID sustitutos cuando el cambio de esquema confirmó entre el guard y la vinculación. Si el cambio confirmó después de `DECLARE`, `FETCH` conservó los OID originales. Si confirmó después de `PREPARE`, `EXECUTE` leyó los OID sustitutos. Los locks combinados protegieron la consulta completa local y también bloquearon `CREATE SCHEMA` fuera del alcance. El lock `SHARE` del catálogo devolvió `42501` con el rol ordinario. El hallazgo sigue abierto hasta acreditar una estrategia integral y viable con el rol real.

- **Avance A3.18.20:** La revisión del código de PostgreSQL 18.4 identifica `debug_print_plan` de `DECLARE` como diagnóstico del plan entregado al portal. Se preparó un harness con el guard y SELECT completos para comparar sus OID antes de `FETCH`, abortar ante discrepancias y comprobar deltas de scans y tuplas. `node --check` devolvió `EPERM` antes de iniciar el clúster. La garantía experimental sigue pendiente y el hallazgo permanece abierto. [Verificación de OID del cursor](a3-18-20-cursor-oid-verification.md)

- **Evidencia manual A3.18.20:** `CURSOR_OID_VERIFICATION_PROVEN` en PostgreSQL local 18.4. El plan emitido por `DECLARE` identificó los cuatro OID sustitutos antes de `FETCH`. El rollback cerró el portal sin actividad de scans o tuplas en ninguno de los ocho OID. Los tres controles positivos leyeron exclusivamente los originales. La corrida terminó con salida 0 y limpieza confirmada. Sigue abierta la acreditación de una estrategia de producción para la identidad y el contrato estructural. [Resultados A3.18.20](a3-18-20-cursor-oid-verification.md)

- **Avance A3.18.21:** `BLOCKED`. La revisión de PostgreSQL 18.4 no identificó una interfaz SQL soportada para inspeccionar los OID del plan de un portal activo. El diagnóstico probado en A3.18.20 puede exponer el plan. Se preparó una matriz local de DDL que conserva OID, ventanas antes y después de `DECLARE`, locks sobre dependencias y permisos. `node --check` devolvió `EPERM` antes de iniciar PostgreSQL. Siguen pendientes la cobertura estructural y la viabilidad con el rol real. [Protección estructural de Categories](a3-18-21-production-category-protection.md)

- **Corrida manual A3.18.21:** PostgreSQL 18.4 confirmó `42501` para ambos locks fuertes con el rol ordinario y la espera de `AccessExclusiveLock` ante el cursor. El inventario del observador usaba funciones de descompilación y terminó con `57014`. Se corrigió el probe para leer directamente los catálogos. La corrida original terminó con salida 1 y limpieza confirmada. Queda pendiente ejecutar la matriz corregida. [Evidencia y corrección A3.18.21](a3-18-21-production-category-protection.md)

- **Corrida corregida A3.18.21:** La matriz local terminó con salida 0 y limpieza confirmada. `DROP NOT NULL` y `DROP UNIQUE` confirmaron antes de `DECLARE` sin cambiar los OID. El guard del lector siguió aprobando en su snapshot y solo el guard fresco detectó la divergencia. `SRX` bloqueó DDL de tabla seleccionado, y los locks de catálogo ensayados también retrasaron DDL ajeno. La estrategia para producción sigue `BLOCKED`. [Resultados y límites](a3-18-21-production-category-protection.md)

- **Avance A3.18.22:** `BLOCKED`. Se preparó un ensayo para medir el horizonte del lector antes de adquirir los locks, la visibilidad del XID de un DDL previo y el resultado del guard. La matriz añade DDL durante `FETCH`, control de identidad del cursor, permisos, timeout y cancelación. `node --check` devolvió `EPERM` antes de iniciar PostgreSQL. Sigue sin acreditarse una combinación mínima y viable que proteja identidad, contrato y dependencias. [Protección anterior al snapshot](a3-18-22-lock-first-protection.md)

- **Corrida manual A3.18.22:** El guard posterior a los locks detectó un UNIQUE eliminado por DDL ya confirmado, con OID estable. La prueba con DDL en curso se detuvo al observar `backend_xmin=760` durante `LOCK`. El horizonte también puede reflejar un snapshot de catálogo. Se corrigió el probe para medirlo y decidir por visibilidad del XID y resultado del guard. Salida 1, limpieza confirmada y matriz corregida pendiente. [Resultados A3.18.22](a3-18-22-lock-first-protection.md)

- **Corrida corregida A3.18.22:** PostgreSQL local 18.4 completó 51 casos de matriz, con salida 0 y limpieza confirmada. El snapshot posterior a los locks vio el DDL que confirmó mientras el lector esperaba. Con snapshot temprano el guard siguió aprobando el UNIQUE eliminado. `SRX` protegió la lectura de ese cambio durante `FETCH`, pero permitió sustituir el nombre `public` antes de `DECLARE`. El diagnóstico local detectó el cambio de OID. Los locks de catálogo también bloquearon DDL ajeno y su viabilidad con el rol real sigue sin acreditarse. La estrategia permanece `BLOCKED`. [Resultados A3.18.22](a3-18-22-lock-first-protection.md)

- **Avance A3.18.23:** `BLOCKED`. Se preparó el flujo local completo con `SHARE` de `pg_namespace`, locks de tabla previos al snapshot, OID del cursor, `FETCH` y rollback, con controles de cola, orden inverso, privilegios y desconexión. PostgreSQL 18.4 no ofrece SQL soportado para bloquear de forma aislada el rename de `public` en esa transacción read-only. `node --check` devolvió `EPERM` antes de iniciar PostgreSQL. Sigue pendiente la corrida integrada y la viabilidad operativa del lock de catálogo. [Protección integral de namespace](a3-18-23-integral-namespace-protection.md)

- **Corrida manual A3.18.23:** PostgreSQL local 18.4 completó 13 casos y controles con salida 0 y limpieza confirmada. Catálogo y tablas quedaron bloqueados antes del snapshot. La sustitución de `public` esperó hasta rollback y `FETCH` solo leyó los OID validados. Tres escritores ajenos se encolaron en `pg_namespace`; también esperó la creación del primer namespace temporal. El rol ordinario con `MAINTAIN` sobre tablas recibió `42501` en el catálogo. Sigue `BLOCKED` por viabilidad de permisos y contención en el entorno objetivo. [Resultados A3.18.23](a3-18-23-integral-namespace-protection.md)

- **Avance A3.18.24:** `NO_SAFE_ALTERNATIVE_IDENTIFIED`. Las vistas con dependencias persistentes merecen un ensayo de identidad sin lock de `pg_namespace`. El código de PostgreSQL 18.4 indica que renombrar un índice parcial requerido podría eludir los locks ensayados aun conservando los OID. El caso queda pendiente de prueba y se suma a la revocación de SELECT ya observada. FINDING-020 permanece abierto. [Evaluación de alternativas](a3-18-24-category-protection-alternatives.md)

- **Avance A3.18.25:** `CANDIDATE_REJECTED`. PostgreSQL local 18.4 completó 29 escenarios con ocho contraejemplos y limpieza confirmada. Las vistas conservaron los OID y dependencias bajo locks recursivos sin bloquear `pg_namespace`. Revocaciones y el rename de un índice parcial exigido confirmaron durante la ventana protegida, y el portal aún devolvió el agregado. El guard fresco detectó el rename con OID estable. FINDING-020 sigue abierto. [Ensayo de vistas persistentes](a3-18-25-persistent-views-discard-test.md)

- **Avance A3.18.26:** `CONSISTENT_EXPORT_CANDIDATE`. Se prioriza evaluar una imagen recuperada en un punto identificado y aislada desde antes del arranque. La candidata permitiría acreditar un corte histórico si se verifican procedencia, exclusión de escritores y paridad del contrato. La restauración administrada requiere demostrar aislamiento previo frente a jobs y efectos externos. El manifiesto local permite preparar semillas, pero deja pendiente la continuidad de referencias de Personal. FINDING-020 sigue abierto. [Arquitectura de acreditación](a3-18-26-category-accreditation-architecture.md)

- **Avance A3.18.27:** `PRE_START_ISOLATION_UNAVAILABLE` para el restore administrado documentado. Supabase indica que los jobs copiados pueden arrancar al completarse la restauración y que ese flujo no ofrece una pausa previa. El inventario público de backups tampoco acredita acceso a base física y WAL verificables para una recuperación autogestionada. Esa ruta queda condicionada a custodia, aislamiento previo y paridad con 17.6.1.155. FINDING-020 sigue abierto. [Viabilidad de copia física](a3-18-27-physical-copy-isolation-feasibility.md)

- **Avance A3.18.28:** `NO_AUTHORIZED_PHYSICAL_COPY_PATH`. Supabase documenta una descarga tras el vencimiento de la ventana de restauración de proyectos pausados. El CLI v2.76.8 consume el archivo mediante una importación SQL con transformaciones. La ruta publicada deja sin acreditar formato físico, WAL, punto de origen y aislamiento desde el primer arranque para HouseMate. FINDING-020 permanece abierto. [Evaluación de backup descargable](a3-18-28-paused-physical-backup-assessment.md)

### FINDING-019

- **Área:** Reconciliación selectiva / clasificación de firmas PostgreSQL.
- **Estado:** RESOLVED (comparación estructural del alcance selectivo).
- **Descripción:** El comparador A3.18.11 agrupa incompatibilidad e incapacidad de verificación y excluye el enum `public.pending_operation_type` de los tipos admitidos. A3.18.13 identifica por descarte determinista la firma afectada en A3.18.12. La evidencia agregada no acredita paridad estructural de esa firma.
- **Evidencia:** El ensayo manual offline A3.18.13 pasó los siete casos sintéticos con `A31813_LOCAL_EXIT=0`. Reprodujo que un enum idéntico fuera de la lista admitida incrementa el mismo contador que una divergencia real.
- **Avance A3.18.14:** El comparador estructural local pasó las 18 pruebas manuales desde PowerShell con `A31814_LOCAL_EXIT=0`. El hallazgo permanece abierto para integrar el comparador en el ejecutor. [Comparador A3.18.14](a3-18-14-generalized-signature-comparator.md)
- **Avance A3.18.15:** Types usa el comparador estructural y separa incompatibilidad, falta de evidencia y estructuras no soportadas. La ejecución manual aprobó 40 pruebas y el harness desechable en PostgreSQL 18.4, con limpieza confirmada. La compatibilidad remota de la firma sigue pendiente. [Integración A3.18.15](a3-18-15-selective-signature-comparator-integration.md)
- **Criterio de resolución:** Comparar el enum contra un descriptor local fijado, separar diferencias estructurales, metadatos insuficientes y tipos no admitidos, y probar esos casos offline. [Análisis A3.18.13](a3-18-13-pending-routine-signature-analysis.md)
- **Resolución A3.18.16:** La ejecución manual de Types con el comparador integrado reportó nueve firmas coincidentes, todos los demás contadores en cero y salida 0. Esto acredita la firma pendiente en el contrato estructural revisado. [Evidencia A3.18.16](a3-18-16-types-remote-execution-readiness.md)

### FINDING-018

- **Área:** PostgreSQL / privilegios predeterminados del esquema `public`.
- **Estado:** OPEN (evidencia local; remoto no verificado).
- **Prioridad:** HIGH.
- **Descripción:** La consulta local de `pg_default_acl` mostró privilegios amplios de tabla para `anon`, `authenticated` y `service_role` en objetos futuros creados por `postgres` en `public`. La migración 0049 corrige únicamente los grants efectivos de `tb_agent_category_drafts` y no cambia estos valores predeterminados.
- **Impacto:** Una tabla nueva creada bajo ese propietario/esquema podría recibir acceso de cliente por defecto si su migración no lo revoca explícitamente. No se afirma que la configuración remota coincida.
- **Criterio de resolución:** Verificar las ACL predeterminadas en cada entorno autorizado, inventariar consumidores legítimos y definir una corrección acotada por propietario/esquema junto con migraciones de tabla que preserven los accesos requeridos.

### FINDING-017

- **Área:** Harness WhatsApp / señal de concurrencia.
- **Estado:** RESOLVED (local).
- **Descripción:** La prueba esperaba startedAgent pero el fake invocaba agentStarted,
  sin conectar ambas señales. Node podía terminar con código 0 antes de las
  aserciones finales, porque la promesa pendiente no mantenía activo el proceso.
- **Corrección:** Se conecta la señal y se añade watchdog con fallo explícito.
- **Evidencia:** phase-4-whatsapp-functional.cjs completa las aserciones de lease
  concurrente y frontera de persistencia; ya no se acepta el código 0 aislado.

### FINDING-016

- **Área:** Autorización WhatsApp 0044 / expiración del lease.
- **Estado:** RESOLVED (local; pendiente de despliegue).
- **Prioridad:** HIGH.
- **Descripción:** La renovación comprobaba expiración antes de resolver el vínculo.
  Una espera en su bloqueo SHARE podía superar la expiración y renovar un lease vencido.
- **Corrección:** 0045 revalida el reloj después de resolver identidad y condiciona
  el UPDATE de renovación al lease/epoch vigente y expiración futura.
- **Evidencia:** whatsapp-authorization-concurrency.cjs bloquea el vínculo desde
  otra sesión hasta vencer el lease: 0044 devuelve true (regresión reproducida);
  0045 devuelve false y conserva íntegro el estado persistido.

### FINDING-013

- **Área:** Elegibilidad financiera / transición de permisos 0042.
- **Estado:** OPEN.
- **Prioridad:** HIGH.
- **Descripción:** 0042 añade entradas financieras protegidas y el código migra a
  ellas. Los commits publicados 0051 y 0052 retiran DML financiero directo,
  siete RPC base y permisos genéricos heredados. El commit publicado 0053
  (`3bc50199d0482694b2aa4113a25b107ae564b6c2`) añade seis entradas CRUD Web
  basadas en JWT y revoca `service_role` de las seis RPC CRUD elegibles; no cambia
  0043–0052 ni modifica datos.
- **Evidencia local:** `tests/phase-4-legacy-financial-permissions.sql` comprueba
  ACL efectivas y rechazo de los caminos históricos. `tests/phase-4-web-financial-crud.sql`
  comprueba las seis entradas bajo `authenticated`, actor derivado, hogar,
  membership, categorías, recibo, items/distribuciones y denegaciones a roles
  de aplicación. `npm run test:sql` pasó el 2026-11-06 en PostgreSQL embebido
  descartable con migraciones hasta 0053. Ese harness simula claims PostgreSQL;
  no prueba JWT firmado ni transporte PostgREST para estas seis RPC. 0052 está
  publicados en Git; no se ha verificado su aplicación en el esquema remoto.
- **Separación de confirmaciones (0054, publicado en Git como
  `e2c2f343d379ca4924f83e47d4d53bf2316d5c7b`; aplicación remota no verificada):**
  las entradas Web con JWT confirman Expense/Income y rechazan propuestas. Derivan actor y
  conversación desde `auth.uid()`/membership y consumen una instantánea de los
  datos presentados junto con los valores preparados por el servicio. La
  migración también revoca el acceso directo a propuestas de `PUBLIC`, `anon` y
  `authenticated`, necesario para proteger esa instantánea; conserva el acceso
  de repositorio `service_role`. Los wrappers WhatsApp 0047 y los grants
  heredados `service_role` de las funciones genéricas se conservan por
  compatibilidad; el corte de esos permisos queda aparte. Las propuestas Web
  activas anteriores a 0054 no tienen la instantánea y fallan cerradas; antes
  del despliegue deben resolverse o recrearse en un corte controlado.
  `npm run test:sql`, los harnesses funcionales Agent/WhatsApp, typecheck,
  ESLint focal y `git diff --check` pasaron localmente durante 0054. La suite SQL
  usa claims simulados: no prueba JWT firmado ni transporte PostgREST, aplicación
  remota de la migración ni consumidores desplegados.
- **Separación del ciclo de vida Web (0055, local; validación aislada):**
  la migración propuesta añade entradas autenticadas para crear, consultar,
  corregir y compensar propuestas Web, manteniendo revocado el DML directo de
  roles de aplicación. WhatsApp conserva sus lecturas privilegiadas y wrappers
  0047; no se revocan los grants de `service_role` ni se afirma que el runtime
  desplegado ya use estas entradas. Las validaciones reportadas antes de 0056
  no cubrían la versión monotónica añadida después. Los claims SQL son simulados;
  no prueban el transporte JWT firmado por Next.js/PostgREST.
- **Token de concurrencia de propuestas (0056, local; regresión local PASS):**
  0054/0055 usaban `updated_at` como compare-and-swap, pero el trigger asigna
  `now()`, estable dentro de una transacción. 0056 añade `tb_pending_proposals.version`
  (`bigint` positiva): el trigger la fija en 1 al insertar y cada UPDATE la
  incrementa desde `OLD.version + 1`, incluidos los cambios de estado. Corrección,
  confirmación Web y compensación reciben la versión observada; los resultados
  Web la transportan como texto decimal para evitar pérdida de precisión en
  JavaScript. En la validación local más reciente, 0055/0056 se aplicaron solo
  al PostgreSQL embebido temporal. Pasaron `phase-4-web-pending-proposal-lifecycle.sql`,
  `web-pending-proposal-concurrency.cjs`, `whatsapp-authorization-concurrency.cjs`,
  `whatsapp-linking-http-sql.cjs`, `whatsapp-event-recovery-concurrency.cjs`,
  `whatsapp-event-http-sql.cjs` y `npm run test:sql`. Esta evidencia no valida una
  base remota ni el transporte JWT firmado por Next.js/PostgREST. La aplicación
  remota y la compatibilidad con el runtime desplegado siguen sin verificarse.
- **Corte de escritura de propuestas (0061, local):** la migración de este
  incremento conserva `SELECT` de `service_role`, revoca INSERT/UPDATE/DELETE y
  TRUNCATE directos sobre `tb_pending_proposals`, y retira EXECUTE directo de
  `fn_reject_pending_proposal` y los delegates WhatsApp de creación, corrección
  y rechazo. Los wrappers Web/WhatsApp permanecen como entradas y ejecutan los
  delegates desde sus funciones `SECURITY DEFINER` propiedad de `postgres`.
  No cambia permisos de las funciones financieras elegibles. El 2026-11-12,
  `npm run test:sql` terminó con PASS (exit code 0): el runner aplicó
  0001–0061 al PostgreSQL embebido aislado; las pruebas verificaron ACL
  efectivas, denegación de escrituras/delegates directos y flujos Web/WhatsApp
  mediante los wrappers. `npm run test` no está definido en `package.json`, por
  lo que ese comando no fue validado. La suite local no equivale a verificar
  ACL remotas ni callers desplegados.
- **Confirmaciones internas (0062, local):** tras 0061, las dos confirmaciones
  elegibles todavía podían ejecutarse como `service_role` sin validar el evento
  WhatsApp ni guardar su checkpoint. En gasto, el contexto autorizado y el
  origen persistido podían diferir. 0062 retira el acceso directo de los roles
  de aplicación a ambas elegibles, conserva su uso por los wrappers autorizados
  y rechaza un origen de gasto incompatible antes de llamar al mutador.
  Las regresiones cubren ACL efectivas, llamadas directas denegadas, orígenes
  contradictorios, confirmación Web y confirmación de evento con revocación
  concurrente y replay. `npm run test:sql` aplicó 0001–0062 y pasó con código 0
  en PostgreSQL embebido aislado. El harness Web simula claims de PostgREST.
  Quedan pendientes la auditoría independiente, las ACL efectivas remotas y
  la identificación de consumidores externos o desplegados.
- **Límite:** el HEAD de referencia publicado en Git para este corte incluye
  0055–0060; el runtime activo y la aplicación remota de esas migraciones no
  están verificados. `restorePendingProposal` y
  `restorePendingIncomeProposal` siguen exportadas sin callers encontrados en
  el checkout y dependen de INSERT directo, por lo que fallarían cerradas si se
  invocaran después de aplicar 0061. Los consumidores externos no están
  verificados. También falta probar el transporte JWT Web por PostgREST y
  comprobar los callers desplegados.
- **Cierre:** aplicar los cambios autorizados mediante un corte planificado;
  verificar SHA activo, JWT/`auth.uid()` por PostgREST, privilegios efectivos y
  ausencia de consumidores antiguos. No restaurar grants amplios para recuperar
  una versión anterior.
- **0046–0047:** el runtime versionado usa receipts y fencing. No se ha hecho un
  corte remoto ni se cierra este hallazgo por pruebas locales o por migrar solo
  los consumidores.

### FINDING-014

- **Área:** Elegibilidad 0042 / orden de bloqueos.
- **Estado:** RESOLVED (local; pendiente de despliegue).
- **Descripción:** El guard bloqueaba membership antes del hogar requerido por FK;
  salida/remoción bloqueaban hogar antes de membership, permitiendo deadlock.
- **Corrección:** 0042 adquiere SHARE de hogar antes de usuario interno/membership.
- **Evidencia:** financial-eligibility-races.cjs reinstala el helper anterior solo
  en PostgreSQL descartable y reproduce 40P01 con fn_leave_household; el helper
  corregido valida salida/remoción en ambos órdenes y el estado final.

### FINDING-015

- **Área:** Contrato HTTP de elegibilidad transaccional.
- **Estado:** RESOLVED (local; pendiente de despliegue).
- **Descripción:** La denegación del guard llegaba como error técnico 500.
- **Corrección:** Marker SQL específico, mapping de repositorio/dominio y 403
  ACCOUNT_NOT_ELIGIBLE en gastos, ingresos y Agent Web; 42501 genérico sigue 500.
- **Evidencia:** harnesses HTTP y Agent con señal válida y errores genéricos,
  comprobando que no se escriben movimientos ni se exponen detalles SQL.

## Purpose

Este documento registra hallazgos reales detectados durante auditorías que no necesariamente bloquean el MVP. No sustituye la documentación de arquitectura, contratos, planificación ni estructura del proyecto.

## Status definitions

- OPEN
- IN_PROGRESS
- RESOLVED
- ACCEPTED

## Findings

### FINDING-001

- **Fecha:** 2026-08-11
- **Área:** Tooling / formato
- **Descripción:** En la auditoría de `GET /api/expenses/{id}` del 2026-08-11, `npm run format:check` reportó problemas de formato preexistentes en múltiples archivos; el reporte de entonces enumeró 47. La versión de `tests/phase-3-expense-api-functional.cjs` comparada en esa auditoría ya fallaba la comprobación individual de Prettier antes de incorporar la cobertura de `GET /api/expenses/{id}`. Ese recuento es histórico: el estado global actual de formato queda pendiente y no se volvió a comprobar en esta actualización.
- **Impacto:** La ejecución del 2026-08-11 no fue PASS para el repositorio completo. El resultado global de formato en el estado actual es desconocido y requiere una comprobación futura; cualquier deuda que persista debe abordarse en un incremento separado, sin mezclarla con funcionalidades del MVP.
- **Prioridad:** MENOR
- **Estado:** ACCEPTED
- **Origen/detección:** Auditoría de `GET /api/expenses/{id}` del 2026-08-11 mediante `npm run format:check` y comparación de Prettier contra `HEAD`.
- **Criterio de resolución:** Abordar la deuda de formato en un incremento separado y explícito, sin mezclarla con funcionalidades del MVP.

### FINDING-002

- **Fecha:** 2026-08-13
- **Área:** Web/PWA / contexto de miembros
- **Descripción:** La Web/PWA recibía identificadores de miembros desde Balance y Sharing Rules, pero no existía un endpoint HTTP de lectura de miembros que expusiera sus nombres.
- **Impacto:** Los selectores y resúmenes mostraban `memberId` en lugar del nombre legible.
- **Prioridad:** MENOR
- **Estado:** RESOLVED
- **Origen/detección:** Validación manual de Web/PWA del 2026-08-13.
- **Criterio de resolución:** `GET /api/household-members` reutiliza el contexto controlado, filtra por `household_id` y expone únicamente `id` y `displayName`.

### FINDING-003

- **Fecha:** 2026-08-13
- **Área:** Web/PWA / Categories
- **Descripción:** Las rutas HTTP de Categories inspeccionadas para Web/PWA son de lectura y no hay un endpoint HTTP directo para administrar o crear categorías desde esa UI. No es correcto afirmar que no exista lógica de creación: `modules/categories/category.service.ts` y su repositorio implementan crear o reutilizar microcategorías, invocadas por el flujo de confirmación del Agent. Ese flujo no equivale a una API CRUD directa para Web/PWA. El catálogo continúa siendo global durante el MVP, sin `household_id` ni ownership por hogar; las categorías privadas requieren una decisión posterior.
- **Impacto:** La UI no tiene un endpoint directo para administrar o crear una categoría cuando el catálogo seed no contiene una opción adecuada. El flujo Agent de microcategorías no demuestra que ese requisito de UI esté cubierto.
- **Prioridad:** MENOR
- **Estado:** OPEN
- **Origen/detección:** Auditoría de APIs y módulos durante la validación manual de Web/PWA del 2026-08-13.
- **Criterio de resolución:** Definir un incremento independiente para la administración directa desde Web/PWA, aclarando si opera sobre el catálogo global o requiere categorías privadas por household; mantener separado el flujo de microcategorías del Agent.

### FINDING-004

- **Fecha:** 2026-08-13
- **Área:** Web/PWA / Agent HTTP
- **Descripción:** Agent y Conversation Service están implementados para canales controlados, pero no existe un Route Handler HTTP para enviar mensajes, resolver propuestas o confirmar/rechazar desde Web/PWA.
- **Impacto:** La UI no puede probar el flujo Agent sin crear un endpoint HTTP adicional.
- **Prioridad:** MENOR
- **Estado:** RESOLVED
- **Origen/detección:** Auditoría de `app/api` y `modules/agent` durante la validación manual de Web/PWA del 2026-08-13.
- **Criterio de resolución:** `POST /api/agent` reutiliza el contexto HTTP controlado y `conversation.service.ts`; las propuestas y confirmaciones siguen el flujo textual existente sin exponer persistencia al cliente.

### FINDING-005

- **Fecha:** 2026-08-13
- **Área:** Web/PWA / Agent HTTP
- **Descripción:** `POST /api/agent` genera `conversationKey` como `web:${householdId}:${memberId}`; no usa `HOUSEMATE_MVP_CONVERSATION_KEY` ni separa el contexto por sesión de navegador. El esquema persiste propuestas pendientes y borradores asociados a `conversation_key`, pero esas filas no son una transcripción completa de mensajes. No se encontró una tabla de transcripción en el esquema inspeccionado.
- **Impacto:** Las propuestas y los borradores pueden continuar asociados al mismo hogar y miembro entre sesiones de navegador; no hay aislamiento de continuidad por sesión Web. La persistencia de ese estado no demuestra que se guarde una transcripción completa.
- **Prioridad:** MENOR
- **Estado:** OPEN
- **Origen/detección:** Implementación de `POST /api/agent` del 2026-08-13.
- **Criterio de resolución:** Diseñar sesiones Web independientes únicamente en un incremento posterior si el MVP lo requiere.

### FINDING-006

- **Fecha:** 2026-08-13
- **Área:** Agent / Expense UX
- **Descripción:** Si no se especifica otro pagador, el Agent usa el actor controlado. Cuando se indica otro integrante por nombre, resuelve el nombre normalizado contra los miembros del household controlado y requiere una coincidencia única. Un nombre ausente o ambiguo produce una solicitud de aclaración; no se acepta un identificador arbitrario de miembro como identidad enviada por el cliente.
- **Impacto:** Ya es posible registrar un gasto pagado por otro miembro con nombre único. Siguen requiriendo aclaración los nombres ausentes, desconocidos o ambiguos; no existe selección basada en un ID suministrado por el cliente.
- **Prioridad:** MENOR
- **Estado:** IN_PROGRESS
- **Origen/detección:** Implementación de defaults de `CREATE_EXPENSE` del 2026-08-13 y revisión del flujo posterior de resolución de pagadores por nombre.
- **Criterio de resolución:** Confirmar si la resolución por nombre único cubre el requisito del MVP y conservar las aclaraciones para entradas ausentes o ambiguas. Cualquier soporte futuro de selección por identificador debe resolverlo contra el contexto controlado, sin confiar en identidad suministrada por el cliente.

### FINDING-007

- **Fecha:** 2026-10-09
- **Área:** E2E / household autorizado
- **Descripción:** Una auditoría previa encontró que la selección de `E2E_AGENT_HOUSEHOLD_ID` no estaba suficientemente vinculada al contexto central y que una comparación de UUID sensible a mayúsculas podía eludir el veto del household MVP. El código actual normaliza los UUID y exige que el household Agent coincida con el autorizado centralmente.
- **Impacto:** Antes de la corrección, la selección podía eludir el household permitido o el veto MVP antes de operaciones de prueba.
- **Prioridad:** BLOCKER (defecto específico corregido)
- **Estado:** RESOLVED
- **Origen/detección:** Auditoría local de aislamiento E2E; la corrección en `fixtures.cjs` normaliza y valida el contexto, y `authorizedAgentHouseholdId()` normaliza el ID Agent y exige igualdad con el household autorizado antes de su uso. El harness local `write-context-functional.cjs` cubre la normalización y el rechazo de un household distinto; el usuario comunicó previamente que pasó. No se volvió a ejecutar durante esta actualización.
- **Límites:** Este cierre cubre la comparación del household; no demuestra que la URL o referencia configurada apunte a un proyecto de pruebas aislado. `createE2EClient()` sigue construyendo un cliente Supabase con `service_role`; validar el household no reduce las capacidades administrativas de ese cliente.

### FINDING-008

- **Fecha:** 2026-10-09
- **Área:** E2E / propiedad y recuperación de recursos
- **Descripción:** La auditoría previa encontró cleanup Agent basado en diferencias de snapshots y una ruta Direct Split que podía fallar antes de registrar referencias. Se retiró la selección por snapshots y ahora se registran las referencias devueltas antes de assertions, pero una referencia no prueba propiedad. Agent puede persistir drafts sin exponer su ID. Una invitación puede confirmarse sin que el cliente reciba un identificador recuperable si no reintenta con la misma clave de idempotencia; el spec actual no ejercita ese contrato. El cleanup de Notifications depende de permisos DELETE no verificados.
- **Impacto:** Riesgo de eliminar datos concurrentes ajenos o dejar recursos sin recuperación segura.
- **Prioridad:** HIGH / BLOCKER para cleanup por snapshots
- **Estado:** IN_PROGRESS
- **Origen/detección:** Auditoría local y contrato actual de las rutas. Mientras el hold permanezca, los entrypoints Agent y el helper de solicitudes POST rechazan las escrituras conocidas, y el spec de creación Realtime lanza `E2E_RECOVERY_BLOCKED` al importarse. La configuración estándar bloquea antes de cargar entorno, iniciar servidor o registrar `globalSetup`; si una configuración alternativa invoca directamente `globalSetup`, `prepareExpenseFixtures()` conserva su propio guard antes del cliente y del RPC. Esto no constituye una barrera universal de solo lectura. Las referencias recogidas no prueban propiedad y `requireAdministrativeRecovery()` rechaza una recuperación no acreditada en vez de ejecutar DELETE automático. Al entrar en `main()` de `provision-test-user.cjs` con contexto válido, el script puede construir el cliente administrativo y ejecutar `auth.admin.listUsers` antes de alcanzar el guard que bloquea la creación; su helper de creación mantiene otro guard antes de crear el usuario.
- **Criterio de resolución:** Contrato de recuperación con propiedad inequívoca, mecanismo administrativo autorizado y verificación de cleanup por IDs exactos, seguido de auditoría independiente. Los dos IDs registrados en `tests/e2e/README.md` siguen pendientes de reconciliación administrativa; su existencia actual no se consultó. Ninguna variable de entorno desbloquea estos escenarios.
- **Incremento 1 (validación local comunicada):** `0038` y el backend de invitaciones añaden correlación por actor/clave y recuperación del ID sin regenerar el enlace cuando el cliente reutiliza la misma clave. Un registro previo documenta un bloqueo al arrancar Node por `EPERM ... lstat C:\Users\user`; posteriormente, el usuario comunicó que el harness HTTP pasó y que las dos fases del runner SQL/concurrencia terminaron sin error de cleanup. Esos resultados no se volvieron a ejecutar ni verificar en esta actualización, y no prueban el estado remoto de la migración. El hallazgo sigue `IN_PROGRESS`: recuperación administrativa, cleanup real y permisos efectivos no están verificados; `E2E_RECOVERY_BLOCKED` permanece activo.
- **Evidencia adicional:** La configuración de integración aplica el bloqueo central antes de cargar dotenv o iniciar servidor/fixtures; los helpers conocidos de escritura mantienen guards propios. El usuario comunicó previamente PASS para `write-context-functional.cjs`, `recovery-context-functional.cjs` y la suite Notifications mockeada de nueve casos; no se ejecutaron aquí y no prueban operaciones reales de Supabase. La suite de creación Realtime sigue bloqueada. El provisioning puede realizar la lectura administrativa indicada arriba antes del guard de creación.

### FINDING-009

- **Fecha:** 2026-10-11
- **Área:** Notifications / autorización PostgreSQL Realtime
- **Descripción:** La política SELECT de `0031` consultaba `tb_users` directamente y obtenía la identidad solo de `request.jwt.claim.sub`. En el proyecto de desarrollo, `authenticated` no tenía SELECT sobre esa tabla ni sobre las columnas utilizadas; una lectura bajo ese rol falló con `42501: permission denied for table tb_users`. La función desplegada `realtime.apply_rls` configuraba `request.jwt.claims`, mientras la política no contemplaba ese formato JSON.
- **Impacto:** La unión del canal y los heartbeats funcionaban, pero un INSERT confirmado para el receptor correcto no producía un frame `postgres_changes` ni ejecutaba el callback. El GET administrativo recuperaba la notificación y no demostraba autorización Realtime.
- **Prioridad:** HIGH
- **Estado:** RESOLVED (política SELECT en el código local; entrega real reportada por el usuario en desarrollo, no verificada en esta actualización)
- **Corrección:** `0039_fix_notifications_realtime_select_policy.sql` añade `fn_notifications_current_user_id()`, sin parámetros, con `SECURITY DEFINER`, referencias calificadas y `search_path` vacío. Resuelve únicamente la identidad propia mediante `auth.uid()` y cambia la condición SELECT para comparar `recipient_user_id` con ese resultado, sin conceder SELECT general de `tb_users`. Las migraciones anteriores permanecen intactas.
- **Evidencia de resolución:** El archivo local 0039 define el helper `SECURITY DEFINER` con `search_path` vacío, revoca EXECUTE a `PUBLIC`, lo concede a `authenticated` y actualiza la política SELECT para usar `recipient_user_id`. El usuario comunicó haber aplicado la migración en desarrollo y haber observado una lectura propia sin filas ajenas, además de un INSERT controlado que llegó por WebSocket, ejecutó el callback, reconcilió el estado HTTP y actualizó el contador; también reportó llegada inmediata en otra prueba funcional. Estos son reportes del usuario: esta auditoría no consultó el entorno ni confirma el estado remoto actual.
- **Diagnóstico temporal:** `__HOUSEMATE_REALTIME_SUBSCRIPTION_DIAGNOSTICS__` registra todos los estados sucesivos con categoría conservadora, tiempo relativo, instancia local y datos numéricos/booleanos de cierre cuando se reconocen. Es independiente de la bandera E2E y está desactivada por defecto; no registra payloads, mensajes arbitrarios ni IDs de usuario o notificación.
- **Límites:** La evidencia remota procede de resultados y observaciones aportados por el usuario; no se verificó el entorno remoto en esta actualización ni se validaron todos los escenarios de negocio o permisos efectivos. El spec local de suscripción comprueba que los navegadores alcanzan `SUBSCRIBED`, pero no envía un INSERT ni comprueba su entrega. La suite mockeada simula los eventos y tampoco demuestra entrega real ni aislamiento RLS. La presencia local de 0039 no acredita que esté aplicada actualmente en el entorno remoto. 0039 no cambia la política UPDATE definida en 0031, que conserva el patrón anterior. Esta evidencia no desbloquea FINDING-008 ni acredita recuperación administrativa.

### FINDING-010

- **Fecha:** 2026-10-17
- **Área:** Agent / Dashboard / resumen financiero por periodo
- **Descripción:** Al ampliar la herramienta de resumen financiero para aceptar `categoryLevel` y `categoryName`, se pasaba el objeto completo al servicio Dashboard. `validateDashboardFilters()` solo admite `from` y `to`, por lo que rechazaba la lectura incluso en resúmenes financieros sin desglose y en resúmenes combinados. Además, la petición a Responses API permitía varias llamadas a funciones, aunque el adaptador solo acepta una por turno.
- **Impacto:** Las consultas de resumen financiero fallaban de forma cerrada antes de leer movimientos, y una interpretación con varias llamadas de función también se rechazaba antes del despacho.
- **Prioridad:** HIGH
- **Estado:** RESOLVED (harnesses, typecheck y funcionamiento manual reportados por el usuario el 2026-10-17; no repetidos durante esta actualización)
- **Origen/detección:** Fallo de `tests/phase-4-agent-period-summary-functional.cjs`, error de TypeScript y diagnósticos `invalid_call_count` reportados por el usuario; revisión de `getPeriodFinancialSummaryTool()` frente a `validateDashboardFilters()`.
- **Corrección:** La herramienta proyecta el intervalo a `{ from, to }` antes de llamar a Dashboard y correlaciona el tipo de respuesta con `categoryLevel`, rechazando estructuras inesperadas. El adaptador registra solo etapas y estado HTTP de fallos de interpretación, sin mensajes, argumentos, credenciales ni contenido del usuario; además envía `parallel_tool_calls: false` para limitar las llamadas de función a cero o una por respuesta. Los harnesses cubren el intervalo proyectado, el parámetro de llamadas paralelas y las respuestas inválidas.
- **Evidencia de resolución:** El usuario reportó PASS y código de salida `0` para los harnesses `phase-4-agent-period-summary-functional.cjs`, `phase-4-agent-period-expense-category-summary-functional.cjs` y `npm run typecheck`; también confirmó que la prueba manual ya funciona. Esta actualización registra esos resultados reportados y no realizó llamadas remotas.

### FINDING-011

- **Fecha:** 2026-10-18
- **Área:** Agent / resumen combinado por categoría
- **Descripción:** En una consulta manual que pidió el resumen financiero y el gasto por una categoría macro explícita entre comillas, la respuesta mostró únicamente los totales financieros. El código trata `categoryLevel=null` y `categoryName=null` como una solicitud financiera sin desglose; no se conservaría así la dimensión categórica pedida si el modelo omitiera esos campos.
- **Impacto:** La respuesta puede parecer completa aunque haya omitido una parte solicitada. En categorías ambiguas, podría presentar cifras financieras en vez de pedir que se especifique el nombre y fallar cerrado.
- **Prioridad:** MEDIUM
- **Estado:** RESOLVED
- **Origen/detección:** Resultado manual reportado por el usuario el 2026-10-18. Los argumentos originales enviados por el proveedor no están disponibles, por lo que la omisión del filtro por el modelo es la causa probable, no confirmada.
- **Corrección:** Cuando el mensaje expresa un gasto por categoría macro/micro con un nombre entre comillas, Conversation Service conserva el nivel y nombre explícitos antes de invocar la tool financiera; el calculador existente resuelve la categoría y mantiene el fallo cerrado ante nombres ambiguos o no resueltos.
- **Evidencia de resolución:** El usuario reportó PASS con código `0` para `phase-4-agent-period-expense-category-summary-functional.cjs` y `npm run typecheck`, y una nueva prueba manual devolvió “No encontré esa categoría en el nivel solicitado” sin incluir cifras financieras parciales. La respuesta demuestra fallo cerrado para el nombre usado; no demuestra que la taxonomía real tenga una categoría `Cafe` duplicada ni que no exista una variante activa bajo otro nivel. No se inspeccionaron datos remotos.

### FINDING-012

- **Fecha:** 2026-10-25
- **Área:** WhatsApp / idempotencia de respuesta outbound
- **Descripción:** El webhook registra persistentemente el evento antes de resolver el hogar y procesar el mensaje. Si el receipt conserva un `business_result` y una respuesta recuperable, una redelivery puede recuperar y entregar el texto guardado sin volver a ejecutar el Agent ni la mutación financiera. Si no existe un resultado recuperable, no es seguro repetir el procesamiento; `UNKNOWN` y `UNCERTAIN` no se reintentan automáticamente.
- **Impacto:** Un fallo puede dejar al usuario sin respuesta cuando no hay resultado recuperable o la entrega queda incierta. La recuperación tampoco tiene que ocurrir en la primera redelivery: un evento todavía vigente o en procesamiento puede seguir ocupado hasta finalizar o expirar. La reserva evita que una redelivery repita mutaciones financieras.
- **Prioridad:** MEDIUM
- **Estado:** IN_PROGRESS (0057 auditada y publicada en Git en `94c456a`; la reconciliación y el corte operativo siguen pendientes).
- **Origen/detección:** Revisión del orden `reserveWhatsAppEvent()` → resolución/Agent → `sendWhatsAppReply()` en `modules/whatsapp/whatsapp.service.ts`; el incidente de producción reportado anteriormente mostró una redelivery clasificada como duplicada tras fallar el envío outbound.
- **Criterio de resolución:** Auditar la recuperación local de respuestas y completar la reconciliación operativa de `UNKNOWN`/`UNCERTAIN`; demostrar el bloqueo y drenaje de instancias, verificar el runtime desplegado y validar la entrega real de Meta sin repetir mutaciones financieras.
- **Implementación local:** 0046–0047 separan resultado/entrega, checkpoint atómico
  Expense/Income, begin único, fences independientes y permisos de envío revalidados.
  0058, publicado en Git mediante `ed9cdad` y pendiente de aplicación remota,
  refuerza la compensación de propuestas con la versión monotónica
  de 0056 y checkpoint para `REMOVED`/`NOT_FOUND`; no se garantiza que DML
  privilegiado directo pase por esos wrappers. UNKNOWN/UNCERTAIN son cierres
  deliberados, sin reintento automático. No se promete exactly-once HTTP ni
  reparación de históricos.
- **Checkpoint de rechazo (0057, publicado en Git en `94c456a`; no aplicado remotamente):**
  `fn_reject_whatsapp_proposal_event` persiste en la misma transacción el resultado
  `REJECTED`, el `operation_digest` y la respuesta `TEXT_V1` recuperable. El digest
  identifica la operación mediante el nombre de operación, la propuesta, la
  conversación y el tipo de operación; no es un hash de `business_result` ni de
  `reply_text`. Si falla el checkpoint, PostgreSQL revierte también el rechazo.
  Un replay directo con el mismo digest devuelve el resultado mientras el wrapper
  aún acepta el token y estado del evento; otro digest sobre el mismo receipt
  produce conflicto. La redelivery posterior recuperable usa la ruta `READY` para
  entregar el texto persistido, sin volver a invocar el Agent ni repetir la mutación.
- **Evidencia:** phase-4-whatsapp-event-receipts.sql,
  whatsapp-event-recovery-concurrency.cjs y whatsapp-event-http-sql.cjs prueban
  rollback del checkpoint/vínculo, COMMIT con respuesta perdida, redelivery,
  revocación, retención, permisos y carreras con lifecycle de memberships.
  El harness WhatsApp cubre HMAC, secretos, timeout y una sola llamada outbound.
- **Evidencia de 0057:** `whatsapp-event-recovery-concurrency.cjs` prueba rollback
  conjunto ante fallo inyectado del checkpoint, rechazo concurrente/replay,
  resultado y respuesta persistidos, entrega del texto guardado y ausencia de una
  segunda mutación. `whatsapp-event-http-sql.cjs` simula la pérdida de respuestas
  SQL y comprueba que la redelivery no reinvoca el Agent. `npm run test:sql`
  terminó con exit 0 el 2026-11-10 sobre PostgreSQL embebido descartable e incluyó
  la migración 0057 y ambos harnesses. Esto no prueba JWT/PostgREST real ni Meta.
- **Checkpoint de compensación (0058, publicado en Git en `ed9cdad`; no aplicado remotamente):** el
  wrapper creador guarda la versión monotónica como texto decimal en el artefacto.
  La compensación rechaza artefactos anteriores sin versión o con token inválido,
  compara la versión bajo `FOR UPDATE` y la repite en el `DELETE`. `REMOVED` y un
  resultado `NOT_FOUND` dentro del contexto cercado guardan resultado, digest y
  respuesta `TEXT_V1` en la misma transacción; un fallo del checkpoint revierte
  una eliminación. Un replay con el mismo digest devuelve el resultado guardado;
  otro digest entra en conflicto. Los harnesses añaden casos de CAS en una sola
  transacción, artefacto antiguo, ambos resultados, replay, aislamiento, rollback
  y recuperación HTTP. La validación local más reciente terminó con
  `npm run test:sql` en PASS (`SQL_EXIT=0`): las migraciones 0001–0058 se aplicaron
  en PostgreSQL embebido y aislado, y `whatsapp-event-recovery-concurrency.cjs` y
  `whatsapp-event-http-sql.cjs` terminaron en PASS. También pasaron `git diff --check`
  y `node --check` en ambos harnesses. Esta evidencia no demuestra
  aplicación remota, ACL remotas, runtime desplegado ni entrega real de Meta.
- **Preservación forense (0059, implementación local):** antes de purgar un receipt
  `UNKNOWN`/`UNCERTAIN`, el purger conserva una proyección tipada y redactada,
  identificada por el UUID interno del evento. Incluye estados antes/después,
  timestamps disponibles (incluido `processed_at`, hora local de registro y no
  timestamp de Meta), epochs/generación, presencia (no valores) de tokens y
  leases, UUIDs de contexto/resultados, estado de resultado allowlisted, códigos
  HTTP/proveedor y referencias allowlist de propuestas con operación/versión. No
  copia el ID externo, texto, teléfono, tokens, respuesta, JSON completo ni
  contenido/importes financieros. El backfill
  marca como `PARTIAL_HISTORICAL` la evidencia existente; causas no disponibles
  se registran como `NOT_RECORDED`. La evidencia no tiene TTL y el purger no la
  sobrescribe ni elimina. La captura y la redacción son atómicas: si falla la
  captura, también se revierte la purga. Los receipts conservan su estado ambiguo
  y siguen contando como blockers de `LINK_ONLY`; preservar datos no reconcilia
  ni autoriza retry/entrega. Todavía no existe una operación o procedimiento de
  resolución autorizada. `npm run test:sql` terminó con PASS (exit code 0) en
  PostgreSQL local embebido y aislado: se aplicaron las migraciones 0001–0059,
  completaron el fixture histórico y el backfill 0059, y pasó
  `phase-4-whatsapp-receipt-forensic-retention.sql`, junto con los harnesses
  posteriores de recuperación, concurrencia y HTTP. Esta evidencia local no
  demuestra aplicación en Supabase remoto, ACL remotas, transporte JWT real,
  runtime desplegado ni entrega de Meta.
- **Pendiente:** reconciliación manual de `UNKNOWN`/`UNCERTAIN`, evidencia externa
  de bloqueo y drenaje de invocaciones antes de `LINK_ONLY`, aplicación y runtime
  desplegados, y prueba de entrega real de Meta. No se consultó ni modificó ningún
  entorno remoto.

### FINDING-021

- **Estado** Pendiente de aplicar la corrección en HouseMate.
- **Evidencia** El POST de gastos del 10 de diciembre de 2026 a las 07:59:04 de Bogotá llegó a fn_create_web_expense. PostgreSQL devolvió 42501 durante COMMIT en fn_validate_expense_distributions, al leer tb_expenses con el rol authenticated después del retorno del RPC. Los triggers de 0001 son diferidos y la función era SECURITY INVOKER.
- **Impacto** El fallo abortó la transacción de creación. El control diferido también se aplica a modificaciones de las distribuciones y a cambios de total, estado u hogar del gasto. La lectura directa de las tablas permanece fuera del contrato Web.
- **Corrección local** 0066 conserva los triggers y su validación. Ejecuta el validador como su propietario postgres con search_path fijado en pg_catalog y limita EXECUTE al propietario. La suite SQL Web ahora fuerza los checks diferidos antes de RESET ROLE.
- **Prueba** A355-expense-trigger-0956a45f45bf4079aeb52abc690708d1 reprodujo 42501 con COMMIT real en PostgreSQL 17.12 y verificó que no persistió el gasto. Tras 0066, el mismo flujo confirmó exactamente un gasto. authenticated siguió sin SELECT directo sobre tb_expenses ni EXECUTE directo sobre el trigger. El clúster fue eliminado. No se aplicó SQL remoto.

- **Validación local ampliada de 0066** PostgreSQL 17.12 desechable, evidencia A355-crud-5cba1c8a5f2a45c490ba0f2d8547222d. Pasaron las guardas de propietario, hash del cuerpo, configuración, permisos de lectura del propietario y ausencia de acceso directo cliente. Pasó completa phase-4-web-financial-crud.sql. La distribución válida se comprobó bajo authenticated y un total inconsistente preparado por el fixture fue rechazado por el propio validador diferido con 23514. Se confirmó ROLLBACK de la suite y la eliminación del clúster.
- **Revisión puntual** fn_validate_expense_item_total tiene el mismo contexto invoker y lee tb_expenses y tb_expense_items desde triggers diferidos. Afecta potencialmente creaciones con ítems y cambios de total al finalizar bajo authenticated. Se deja fuera de 0066. fn_validate_sharing_rule_members también es invoker y lee tablas de reglas y membresías. El repositorio Web de reglas revisado solamente lee mediante el cliente administrativo. No se identificó allí una escritura autenticada equivalente.
- **Aplicación autorizada y pendiente** El ejecutor Apply-A355ExpenseValidator.ps1 valida destino, WAF y estado previo, aplica solo 0066 dentro de una transacción y verifica desde una segunda sesión de solo lectura. SHA-256 de 0066 C3D48C8EBCD14409ECB1599932641DC20E4CEE9E3D532506E0A12496CA849F42. La sesión CodexSandboxOffline no inicia la conexión alojada. No hubo cambios remotos ni stage.

- **Aplicación alojada de 0066** El operador ejecutó solo 0066 en HouseMate. La evidencia A355-0066-d1bed23c563f46d295d95368fbab160c confirma COMMIT con código 0 y validación independiente de solo lectura con ROLLBACK, también con código 0. Pendiente repetir en Web la creación de un gasto sin ítems.

- **Prueba Web posterior a 0066** El operador confirmó HTTP 201 al crear un gasto sin ítems y verificó que aparece una sola vez en la lista. Esto cierra la reproducción original de creación sin ítems. La validación de cambios de total y de gastos con ítems queda separada.

### FINDING-022

- **Estado** Corrección local 0067 pendiente de aprobación remota.
- **Evidencia** El operador recibió 500 en el PATCH de gastos de localhost. El checkout 31eae4c coincide con el despliegue en la ruta PATCH, su cliente Auth y el repositorio de gastos. Ambas URL Supabase del archivo .env.local corresponden a HouseMate. La identidad exacta del proceso y el SQLSTATE del intento original no pudieron recuperarse con los permisos y logs locales disponibles.
- **Defecto reproducido** fn_update_web_expense llega a un UPDATE que siempre incluye total_amount en SET. Esto encola el trigger de total de ítems incluso con una edición descriptiva sin ítems. Antes de 0067, el COMMIT bajo authenticated devolvió 42501 en fn_validate_expense_item_total al leer tb_expenses. En el fixture el gasto conservó su valor anterior. El estado del gasto alojado todavía requiere lectura.
- **Corrección y evidencia** 0067 conserva el cuerpo y las restricciones y fija SECURITY DEFINER, propietario postgres, search_path pg_catalog y EXECUTE restringido. En PostgreSQL 17.12 pasaron cuatro COMMIT reales, descriptivo y de importe con y sin ítems, y la suite Web CRUD completa con los dos validadores diferidos de ítems forzados bajo authenticated. Anon y authenticated quedaron sin EXECUTE directo del validador y authenticated sin SELECT directo de gastos en el fixture. Evidencia A355-edit-0ef6d22c9a7d44d688e9bcaf744faacc. Clúster eliminado. No se aplicó SQL remoto.

- **Estado alojado del gasto** La consulta del operador del 12 de diciembre de 2026 a las 12:14:23 de Bogotá verificó destino, READ ONLY, ROLLBACK y cierre. El gasto sigue en Personal, sin ítems, por 100.000 COP y con updated_at igual a created_at. No se observa una edición persistida. El SQLSTATE del intento original sigue pendiente de correlación con los logs. 0067 no se ha aplicado remotamente.

- **Aplicación de 0067 autorizada y pendiente** La ruta Apply-A355ExpenseValidator.ps1 -Apply0067 aplica solo 0067. Valida en la misma transacción el estado previo, el cuerpo, los triggers y los ACL, y exige que el contrato de 0066 siga vigente antes, después y en la lectura independiente. Las guardas, el COMMIT y la lectura posterior pasaron en PostgreSQL 17.12 local. Evidencia A355-0067-guard-36420c0abf194daeb983f7f843c596ee. Se eliminó el clúster. El sandbox no inició la conexión alojada.

- **Cierre de la edición descriptiva** El operador confirmó que 0067 quedó aplicada y que puede editar el gasto Web existente. Se verificaron apply.json y post.json de A355-0067-e683ca515e91472c809572536bec788a con COMMIT y comprobación posterior confirmados. El defecto de edición descriptiva queda cerrado. La validación de importe y gastos con ítems se acreditó localmente.

### FINDING-023

- **Estado** Corrección local. Publicación y verificación en el chat pendientes.
- **Defecto** El webhook enviaba toda respuesta numérica al selector de hogares. Así, una opción de macro o microcategoría se rechazaba aunque hubiera un borrador de categoría activo.
- **Corrección** Con un hogar activo y sin un menú de hogares vigente en el chat, la selección numérica continúa en Agent si hay un borrador `AWAITING_CATEGORY` del mismo hogar, integrante y conversación. Se conservan la precedencia de un menú de hogares vigente y el rechazo de números aislados sin borrador.

### FINDING-024

- **Evidencia** El intento de confirmación del 14 de diciembre de 2026 a las 16:53:40 de Bogotá llegó al RPC de gastos, que devolvió HTTP 400 y SQLSTATE 22023 al exigir la versión de la propuesta. El webhook devolvió HTTP 500 con `PERSISTENCE_ERROR`. La ventana del intento original de las 16:39 no tiene el mismo nivel de detalle.
- **Defecto** El despachador de confirmación de Agent probaba el RPC de gastos antes de resolver el tipo de propuesta. Una propuesta de ingreso pendiente podía alcanzar el control de versión de gastos y abortar antes de llamar al RPC de ingresos.
- **Corrección local** El despachador de WhatsApp consulta el tipo de la propuesta por ID, hogar, conversación, integrante y canal, y llama al confirmador correspondiente. Los RPC siguen aplicando sus controles de identidad, versión, fencing e idempotencia. Pendiente de publicación.

### FINDING-025 — C4.3.1 Precisión de consultas de Agent

- **Evidencia del propietario** El mismo resumen respondió a consultas distintas de gastos, ingresos y balance. Una consulta de gastos de diciembre de 2026 del hogar Prueba usó diciembre de 2023. Dos consultas consecutivas de Alimentación en el hogar Prueba dieron resultados divergentes. Los parámetros exactos de la llamada original al modelo no están disponibles; las tres rutas de código se reprodujeron con argumentos simulados incorrectos.
- **Causas** El despacho de la herramienta de resumen descartaba la intención específica; el backend confiaba en fechas absolutas del modelo; la consulta colectiva exigía coincidencia en el nivel de categoría elegido por el modelo. La selección de hogar no interviene en la resolución jerárquica.
- **Corrección** El backend conserva el tipo de consulta, calcula los intervalos relativos inclusivos a partir del reloj de servidor en America/Bogota y resuelve categorías inequívocas por nombre normalizado e identidad. La fuente personal usa las agrupaciones autorizadas de 0075 y el catálogo vigente, lo que incluye atribuciones históricas y solicita aclaración ante nombres ambiguos. Las funciones financieras, permisos y escrituras de PostgreSQL permanecen intactas. La validación de los mensajes reales del propietario queda pendiente tras publicación.
- **Regresión final** 233 comprobaciones Agent, 60 WhatsApp, 9 HTTP Agent, harness de resumen financiero y harness de categorías, todos con salida 0. Fixture de modelo incorrecto reproduce diciembre de 2023 y corrige a 2026-12-01/2026-12-31 en Bogotá, conserva fechas históricas explícitas, filtra Prueba por 700.000 sintéticos y distingue las respuestas. Se acreditó la resolución macro de Alimentación con nivel MICRO incorrecto y la consulta histórica personal con categoría ambigua. TypeScript, lint de aplicación y build final completados; tres advertencias históricas de hooks. Sin migraciones ni cambios de modelo.

### FINDING-026 — Vigencia de integraciones externas (auditoría final)

- **Estado:** pendiente, P1. El adapter `infrastructure/openai/openai.adapter.ts` fija `gpt-4o-mini` en interpretación y explicación. El [calendario oficial de OpenAI](https://developers.openai.com/api/docs/deprecations) anuncia retirada del ID el 14/01/2027. El adapter `infrastructure/whatsapp/whatsapp.adapter.ts` fija Graph v20.0, cuya disponibilidad terminó el 24/09/2026 según [Meta](https://developers.facebook.com/docs/graph-api/changelog/versions). Las consultas reales corregidas funcionan según el propietario, por lo que no se acredita indisponibilidad actual ni se presupone la versión efectiva atendida por Meta.
- **Acción:** validar modelo activo y contrato Graph soportado con autorización posterior, sin modificar el subsistema financiero, tokens ni configuración en esta auditoría. Criterio: pruebas deterministas afectadas y aceptación real de consulta, confirmación, cancelación y destino en ambos canales. Referencias A01/A02 del informe de cierre.

### FINDING-027 — Runner SQL integral bloqueado por checkpoint 0068

- **Estado:** pendiente, P1. `scripts/run-sql-tests.cjs` comprueba en el checkpoint 0068 que la migración es la última y lanza explícitamente `Move the 0068 compatibility checkpoint before adding later migrations.`. 0069–0075 se encuentran versionadas y el workflow SQL invoca el runner por defecto. Evidencia estática directa; no se inició otra reconstrucción para reproducir el error de control de flujo. Las pruebas dirigidas del candidato permanecen acreditadas.
- **Acción:** separar el checkpoint histórico del recorrido posterior, preservar fixtures/transiciones y validar el esquema final con las suites afectadas. A03 en el informe de cierre.

### FINDING-028 — Dependencia directa de producto no declarada

- **Estado:** pendiente, P1. `zod` se importa directamente en vistas y contratos personales/dashboard; no consta en `dependencies` de `package.json`, y el lockfile lo resuelve como transitivo de desarrollo 4.4.3. La compilación publicada es válida, pero la dependencia debe ser explícita para reproducibilidad del producto. A04: declarar versión compatible, comprobar lockfile y build en la siguiente publicación autorizada.

### FINDING-029 — Política de privacidad desactualizada

- **Estado:** pendiente, P2 personal (importante antes de terceros). `app/privacy/page.tsx` indica ausencia de cuentas y autenticación real, en contradicción con Auth y vinculación implementados. A05: revisar texto y canal privado para solicitudes, describir el tratamiento y conservación efectivos; requiere decisión de privacidad aplicable antes de comercializar. Sin cambio de código en la auditoría.

### FINDING-030 — Avisos de herramientas de desarrollo en Windows

- **Estado:** pendiente, P2 de mantenimiento. El audit completo señala `cross-spawn` 7.0.6 dev-only, con aviso crítico y otros altos de inyección bajo determinados usos de argumentos no confiables en Windows; la rama 7.x tiene correcciones acumuladas en 7.1.1. No se acreditó exposición desde solicitudes del producto. Se mantiene el aviso Playwright ya conocido de mantenimiento anterior, sin duplicar su registro. A11: actualizar resolución compatible de herramientas y revisar el resto de avisos dev antes de nuevo trabajo con ellas, comprobar harnesses y no aplicar actualizaciones mayores automáticas. Fuentes: [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), [GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f).

### Registro de ejecución H0 (2026-12-22)

- FINDING-026: candidato local `gpt-6-luna` (Responses API, reasoning effort none) y Graph API `v25.0`. La prueba real sintética del modelo completó 7/7 casos y HTTP 200 en todas las llamadas. El contrato de envío, autenticación y manejo de errores de Graph v25 pasa el harness WhatsApp. No había configuración Meta local para una consulta autenticada de solo lectura; la aceptación conversacional real queda pendiente.
- FINDING-027: se reprodujo el fallo de checkpoint después de corregir el arranque local de roles requerido por las políticas de notificaciones. El baseline sellado excluye 0063 por A3.22. El runner conserva sus comprobaciones históricas de integridad y el rechazo de ese candidato excluido; aplica 0068 tras la suite LEGACY y ejecuta las migraciones 0069–0075 en orden con sus pruebas correspondientes. Validación H0 final: `HOUSEMATE_SQL_SKIP_MASS_BENCHMARK=1 npm run test:sql` (variable equivalente en PowerShell) terminó con código 0 bajo Windows Job Object, 210 líneas PASS, incluidos los checkpoints 0068–0075. Se corrigieron dos colisiones de UUID exclusivamente sintéticas. Se conserva 0063 y sus archivos sellados intactos; el harness prueba su rechazo exacto y la ausencia de mutaciones. El benchmark masivo 0074 permanece habilitado por defecto; en H0 se ejecutaron sus aserciones funcionales, sin repetir las pruebas de volumen ya acreditadas. El clúster se eliminó correctamente.
- FINDING-028: Zod 4.4.3 transitivo sustituido por 4.6.7 directo y exacto en manifiesto y lockfile. `npm ls zod --all` confirma una única versión. `npm audit --omit=dev` no informa el aviso de Zod; sí los dos registros altos de Playwright 1.51.1, vinculado también como peer opcional de Next.js, fuera de las cuatro correcciones H0.

No se aplicaron migraciones remotas. Las correcciones no modifican semántica financiera ni credenciales. FINDING-029 y FINDING-030 permanecen pendientes del horizonte correspondiente.

### FINDING-031 — Captura conversacional de fecha, reparto y confirmación (H0.1.1)

- **Estado:** candidato corregido, pendiente de aceptación conversacional real, P1. En la aceptación H0, el propietario reportó error en `pagado 50/50`, solicitud de fecha omitida, reparto personal implícito y confirmación Web incompleta. Se reprodujo `output_intent_invalid` con GPT-6 Luna en una consulta sintética equivalente (HTTP 200). El esquema admite instrucciones de reparto incompletas, pero el parser las rechazaba antes de llegar a la aclaración. La reproducción no conserva los parámetros originales de producción. Además, la fecha de gasto por defecto dependía de una pista de categoría, la ausencia de split se resolvía como 100% del actor y el renderizado Web no mostraba las cuotas. Una macro explícita podía quedar desplazada por una micro sugerida por el modelo. No se acreditó que Cafeterías proviniera de información previa.
- **Corrección:** fecha del servidor en Bogotá, conservada en draft; aclaración de fechas explícitas inválidas; pagador por defecto actor; reparto automático solo con un integrante elegible; reparto explícito o aclaración en hogares compartidos; separación de pagador y distribución; macro explícita exige selección de micro cuando no hay evidencia suficiente; presentación del hogar, porcentajes y montos exactos. Se mantiene el contrato de confirmación, el esquema y los permisos. El modelo y sus dependencias permanecen en las versiones H0.
- **Evidencia local:** regresión dirigida H0.1.1 Web/WhatsApp con dependencias controladas; suite histórica Agent 233 PASS, WhatsApp 60 PASS, HTTP Agent 9 PASS, regresiones de período/categoría PASS; cinco llamadas reales sintéticas Luna HTTP 200 sobre el candidato final, 5/5 casos aprobados, media 1.385 ms (USD 0,000399 por la muestra, con alto porcentaje de entrada en caché). SQL local desechable 210 líneas PASS, incluidas confirmaciones concurrentes, autorización, histórico y 0075; se omitió el benchmark masivo ya acreditado. TypeScript, lint dirigido (tres advertencias React preexistentes) y build final PASS. La validación real del propietario sigue pendiente.

#### Aceptación posterior y ajuste dirigido de FINDING-031

El propietario verificó reparto 50/50 con cuotas exactas, pero reportó tres incidencias: una solicitud completa ofrecida como microcategoría, el concepto explícito «por concepto de salario» solicitado de nuevo como descripción y un encabezado incorrecto después del reparto. Se identificó el camino que interpreta una solicitud como nombre cuando existe un borrador de categoría seleccionado, y se añadió una regresión con esa condición. El segundo caso se reprodujo con extracción de descripción nula. Se protege también la confirmación de candidatos inválidos ya persistidos. La descripción explícita se conserva desde el mensaje y la macrocategoría Salario mantiene su menú de micros. Los mensajes de distribución enumeran los integrantes activos autorizados y las aclaraciones de macro reconocida se distinguen de categorías inexistentes. Las reglas de confirmación y persistencia financiera permanecen vigentes. No se recuperaron los parámetros originales del incidente de WhatsApp.

Regresión dirigida H0.1.1 en Web y WhatsApp: rechazo de una solicitud completa como nombre, protección de candidato inválido previo, conservación del borrador, reconocimiento del concepto Salario, nombres de integrantes y encabezado de macro. Luna devolvió HTTP 200 y extrajo descripción y categoría «salario» en una consulta real sintética. Agent 233 PASS, WhatsApp 60 PASS, HTTP 9 PASS, TypeScript, lint dirigido y build PASS. Sin cambios de modelo, dependencias ni esquema. Pendiente aceptación real del propietario.

#### H0.1.2 — Cancelación sin operación y legibilidad del reparto

La cancelación sin operación llegaba al retorno de aclaración genérico de gastos; los comandos de cancelación se reconocen ahora como expresiones completas y devuelven el mensaje informativo cuando no hay trabajo pendiente. «Cancelar» durante una creación de categoría cancela la captura completa; «no» conserva su comportamiento de rechazo de la sugerencia. Se presentan monto, nombres autorizados y ejemplos adecuados a los integrantes, y se antepone el reparto calculado al menú de categorías cuando se resuelve durante la captura. Ambas presentaciones reutilizan el cálculo exacto de cuotas y el flujo de confirmación existente. Sin cambios SQL, de modelo ni de dependencias. Aceptación conversacional real pendiente.

Evidencia H0.1.2: regresión dirigida en ambos canales con cancelación repetida, captura y propuesta, menú de categorías, ausencia de llamadas al modelo, descripción con la palabra cancelar, reparto de dos y tres integrantes y cuotas exactas. Agent 233 PASS, WhatsApp 61 PASS, HTTP 10 PASS. TypeScript, lint dirigido (tres advertencias preexistentes) y build PASS. Pruebas con dependencias controladas; sin llamadas externas al modelo ni regresión SQL integral.

#### H0.1.3 — Confirmaciones repetidas y ausencia de propuesta

El flujo de confirmación contextual ya recuperaba la propuesta terminal, pero presentaba una segunda confirmación como registro nuevo y devolvía la aclaración genérica de gastos sin propuesta. WhatsApp ignoraba el mensaje personalizado para resultados terminales. Se reutiliza el resultado hidratado y el estado terminal con mensajes específicos para gasto, ingreso, rechazo y ausencia de operación. La selección terminal de WhatsApp filtra y ordena en servidor antes de limitar a un registro, evitando recuperar una propuesta incorrecta por truncamiento. No se modifican las operaciones de confirmación, deduplicación, compensación ni persistencia financiera. Pruebas dirigidas de captura, confirmaciones repetidas, aislamiento, cambio de hogar, resultado incierto y ausencia de llamadas al modelo. Aceptación real pendiente.

Evidencia H0.1.3: Agent 233 PASS, casos dirigidos H0.1.1–H0.1.3 en Web y WhatsApp PASS (incluida recuperación tras fallo de hidratación), WhatsApp 62 PASS y HTTP 11 PASS. TypeScript, lint dirigido (tres advertencias preexistentes) y build PASS. Pruebas locales con dependencias controladas; no se generaron escrituras financieras ni llamadas adicionales a OpenAI en producción.

#### H0.1.4 — Corrección versionada de propuestas y confirmación bloqueada

La arquitectura existente admitía modificar un único campo, pero una aclaración de categoría o valor inválido no persistía el estado de corrección. Se incorporó extracción de múltiples cambios, resolución y validación determinista, persistencia de la aclaración dentro de la propuesta y relectura del contenido corregido. La migración incremental 0076 protege el cambio de estado terminal en PostgreSQL, incluso ante una RPC directa con la versión actual bloqueada. Debe estar aplicada antes de publicar el candidato. SHA-256 local: 10DB845C8D5E06563D81A6BE5B984F16C406D6D95969198C771FF6A7E4776637. La versión observada por Web se comprueba como control optimista de concurrencia; se mantienen las autorizaciones SQL y el fencing de WhatsApp.

Evidencia: PostgreSQL local íntegro, sin repetir el benchmark masivo, pasó 0076 incluyendo bloqueo y rollback real de Web y del wrapper WhatsApp bajo identidad verificada, versión obsoleta, corrección y repetición idempotente. GPT-6 Luna real con cinco mensajes sintéticos pasó extracción múltiple, expresión natural de monto, distribución, fecha relativa y eliminación de descripción (cinco HTTP 200, media 1.474 ms, estimación USD 0,00078436 a las tarifas acreditadas). El preflight remoto de solo lectura encontró 0076 PENDING y preservó los contratos de 0075. La aplicación remota requiere la autorización específica del propietario; no se ha efectuado.

Candidato local: Agent 233 PASS, WhatsApp 62 PASS, HTTP 12 PASS, regresiones dirigidas H0.1.4 y H0.1.3 en ambos canales PASS, TypeScript, lint dirigido (3 advertencias preexistentes) y build PASS. La última instantánea M1 verificada supera las 24 horas requeridas por el procedimiento de aplicación. El ejecutor local preparado `Invoke-HouseMateH014.ps1` confirmó el estado PENDING mediante una sesión remota de solo lectura. Falta autorización específica para generar un nuevo M1 y aplicar 0076, seguida de publicación y aceptación conversacional real.

#### H0.1.5 — Consistencia y navegación del catálogo

La presentación de la descripción dependía de su presencia. La resolución de correcciones priorizaba una micro única aun si existía una macro homónima; el catálogo de semillas confirma Transporte y Viajes → Transporte. El resultado GET_CATEGORIES presentaba nombres planos. Se unificó la etiqueta de descripción, se introdujo la selección jerárquica y se añadió navegación de catálogo de solo lectura. Las opciones ambiguas de una corrección permanecen dentro de pendingCorrection y utilizan la protección transaccional existente de 0076. Sin migraciones ni cambios de permisos. Aceptación real pendiente.

Validación local: Agent 233 PASS, WhatsApp 62 PASS, HTTP 12 PASS, regresiones H0.1.4 y H0.1.5 en Web y WhatsApp PASS, paginación de catálogo PASS, TypeScript y build con tsconfig versionado PASS, lint dirigido sin errores (tres advertencias preexistentes). Se reutiliza la prueba SQL real de 0076; su definición y wrappers permanecen intactos. No se requirieron llamadas reales al modelo.

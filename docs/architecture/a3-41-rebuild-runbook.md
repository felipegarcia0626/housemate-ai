# A3.41 — Runbook del rebuild selectivo de HouseMate

**Veredicto `BLOCKED_PERSONAL_CONTINUITY`.** La secuencia de paquetes, sus huellas y el esquema de continuidad están consolidados. La puerta de corte permanece cerrada. La evidencia local no acredita un conjunto vigente y completo de filas de `Personal`, ni una restauración ensayada de ese conjunto sin regenerar UUID o alterar membresías. Los bloqueos de ledger, frontera de objetos, equivalencia alojada, Realtime y validación final también siguen abiertos.

**Límite de autorización.** El único destino que se podrá considerar para un futuro rebuild de HouseMate es el proyecto Supabase `ikrnstbdpthdejiqrzoz`, base `postgres`. El proyecto independiente `portfolio` queda excluido de conexiones, captura, respaldo y operaciones. El runbook no concede autorización remota. Cada lectura, captura, retiro, escritura de datos o historial, despliegue y reapertura requiere autorización expresa y delimitada. A3.41 se ejecutó íntegramente en local sin SQL ni rebuild.

## Qué se reutiliza y cómo se valida

La [extensión A3.40](../../deployment/housemate-notification-fix/manifest.json) ya referencia los artefactos sellados de A3.24 y la fuente única de 0065. Permite ejecutar explícitamente el baseline, comprobar la relación nueva y aplicar 0065. El manifiesto base conserva un solo ID de baseline y la extensión queda fuera del carril automático de Supabase CLI. No hace falta otro manifiesto ni duplicar SQL. La integración al ledger requiere una decisión separada. Los inventarios y controles se consolidan aquí por referencia al apéndice individual de A3.37. [Paquete base](../../deployment/housemate/README.md) · [Orden de la extensión](../../deployment/housemate-notification-fix/README.md).

| Artefacto | SHA-256 esperado |
|---|---|
| Manifiesto de A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline `20261123000100_housemate_clean_baseline.sql` | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed `categories-only.sql` | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Manifiesto de extensión A3.40 | `0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A` |
| Migración `0065_reconcile_notification_privileges.sql` | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |

La validación siguiente se ejecuta en PowerShell, desde el checkout local. Lee Git y los archivos. Debe terminar con `PASS_A341_LOCAL_PACKAGE_PREFLIGHT`. Ante un error, detenerse y conservar el diagnóstico. El resultado acredita el orden y la integridad del paquete.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { throw 'El índice debe estar vacío.' }

$basePath = 'deployment/housemate/manifest.json'
$extensionPath = 'deployment/housemate-notification-fix/manifest.json'
$base = Get-Content -LiteralPath $basePath -Raw | ConvertFrom-Json
$extension = Get-Content -LiteralPath $extensionPath -Raw | ConvertFrom-Json

function Assert-Hash($Path, $Expected) {
    $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    if ($actual -ine $Expected) { throw "SHA-256 no coincide en $Path" }
}

Assert-Hash $basePath '6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB'
Assert-Hash $extensionPath '0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A'
if ($base.projectRef -ne 'ikrnstbdpthdejiqrzoz' -or $extension.projectRef -ne $base.projectRef) {
    throw 'Ref de proyecto incorrecto.'
}
$actual = @($base.included | ForEach-Object { [int]([IO.Path]::GetFileName($_.source).Substring(0, 4)) })
if (($actual -join ',') -ne (((1..62) + 64) -join ',')) { throw 'Secuencia A3.24 incorrecta.' }
if (@($base.excluded).Count -ne 1 -or $base.excluded[0].source -notmatch '/0063_' -or
    $extension.exclusions -notcontains $base.excluded[0].source) { throw 'La exclusión 0063 no coincide.' }

$expectedPhases = 'baseline|notifications_schema_ready|post_recreation_migration|categories_seed|verify_acl_rls|verify_notification_operations|verify_realtime_membership_separately|traffic_requires_independent_approval'
if (($extension.orderedSteps.phase -join '|') -ne $expectedPhases -or
    $extension.orderedSteps[0].id -ne $base.baselineId -or
    $extension.orderedSteps[0].path -ne ("deployment/housemate/" + $base.baseline) -or
    $extension.orderedSteps[1].relation -ne 'public.tb_notifications' -or
    $extension.orderedSteps[2].id -ne '0065' -or
    !$extension.orderedSteps[2].reapplyAfterRelationRecreation) {
    throw 'Orden o requisitos de la extensión incorrectos.'
}
foreach ($artifact in $extension.artifacts + @($extension.orderedSteps | Where-Object sha256)) {
    Assert-Hash $artifact.path $artifact.sha256
}
foreach ($source in $base.included) { Assert-Hash $source.source $source.sourceSha256 }
foreach ($inputFile in $base.categories.inputs) { Assert-Hash $inputFile.source $inputFile.sha256 }
Assert-Hash $base.variantGuard $base.variantGuardSha256
Assert-Hash $base.excluded[0].source $base.excluded[0].sha256
if (@(Get-ChildItem -LiteralPath 'deployment/housemate-notification-fix' -Recurse -File -Filter '*.sql').Count) {
    throw 'La extensión contiene una copia SQL.'
}
'PASS_A341_LOCAL_PACKAGE_PREFLIGHT'
```

La evidencia local previa acredita el replay A3.24 en PG17.12, las 134 categorías y el aprovisionamiento del fixture. A3.38 reprodujo los defaults de R3 y A3.39–A3.40 probaron la corrección de notificaciones, incluidas 84 pruebas con recreación y repetición. No se repitieron. El entorno y los datos alojados siguen fuera de esa evidencia. [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [A3.38](a3-38-isolated-privilege-rehearsal.md) · [A3.39](a3-39-notification-privilege-reconciliation.md) · [A3.40](a3-40-notification-correction-versioning.md).

## Inventario de intervención y protección

| Clase | Decisión de alcance |
|---|---|
| HouseMate acreditado | Partir de las 459 entradas candidatas de A3.37 y las raíces nuevas del baseline. Son tablas, tipos, funciones y auxiliares propios clasificados por firma, dueño o relación padre. La clasificación procede de R3 y del SQL versionado. Para el corte hace falta una lista aprobada contra el catálogo vigente que vincule identidades, propietarios, dependientes entrantes, acción y orden. |
| Supabase y plataforma | Preservar los esquemas y roles administrados, Auth y sus usuarios, Storage y sus buckets y objetos, Vault, GraphQL, Pooler cuando aplique, extensiones, roles, grants/default ACL de plataforma, publicaciones, miembros ajenos y ledgers administrados. Conservar el esquema `public` y sus ACL. La FK de `tb_users.auth_user_id` puede reconstruirse como parte de HouseMate y sus triggers RI siguen a la FK. Nunca se aplica DDL directo a Auth por esos triggers. |
| Compartidos, ajenos o inciertos | Preservar las 842 entradas compartidas y 112 ajenas clasificadas en la proyección, incluido el esquema `portfolio` observado dentro del proyecto HouseMate. No se infiere propiedad por nombre, esquema ni porque el dueño sea `postgres`. Cualquier identidad nueva, ownership incierto o dependencia desde un objeto protegido bloquea la intervención de su candidato. Mantener protegidos los consumidores dinámicos que no aparecen en el grafo. |
| Realtime y dependencias especiales | La entrada `BLOCK_CUT` es la pertenencia de `tb_notifications` en `supabase_realtime`. 0037 puede agregar el vínculo si no existe. A3.40 usó una publicación local de soporte por esquema y no acredita la publicación alojada. Si retirar la tabla implica perder el vínculo actual, el plan futuro debe aprobar ese efecto y su recuperación antes de cualquier DDL. Preservar publicaciones, configuración y miembros ajenos. |
| Grants y RPC especiales | Los 12 UPDATE de columna y 19 EXECUTE históricos observados en R3 no se copian por inercia. Verificar las denegaciones del contrato sellado. Revisar los residuos `Dxtm` de los defaults sin alterar defaults globales ni de esquema. Acreditar wrappers autorizados del webhook, sus guards y una versión que incluya A3.34. Los callbacks, jobs y suscripciones requieren verificación independiente del grafo SQL. |

La cifra de 1.414 entradas y el grafo de 3.299 aristas de A3.37 cuentan proyecciones, auxiliares y aristas. El apéndice contiene el inventario individual. La retirada futura exige dependencia resuelta y comportamiento `RESTRICT`; no se usa `DROP SCHEMA public CASCADE` ni `DROP ... CASCADE` sin un plan demostrado y autorizado. Una denegación de `RESTRICT` obliga a detenerse. No se amplía el conjunto para forzar el paso. [A3.26](a3-26-catalog-scope-reconciliation.md) · [A3.27](a3-27-object-ownership-and-privilege-review.md) · [A3.28](a3-28-acl-and-dependency-reconciliation.md) · [A3.29](a3-29-functional-acl-compatibility.md) · [Inventario y ACL A3.37](a3-37-object-dependency-privilege-reconciliation.md).

## Contrato de continuidad de Personal

Se conserva exactamente una fila de hogar, la del UUID acreditado históricamente `c231cdd1-9ee3-4291-9c12-9e7923532cba` con nombre exacto `Personal`. La fecha de creación es un valor de la fila, sin condición de identidad. El nombre por sí solo no selecciona un hogar. Un UUID que no coincida, una identidad ambigua o evidencia de otro hogar que colisione en el destino obliga a detenerse. El diagnóstico A3.18.6 recoge la identidad y un control agregado histórico. R3 contiene metadatos, sin filas vigentes de estos tres objetos. [Identidad A3.18.6](a3-18-6-personal-read-only-preflight.md#L26) · [Brechas de continuidad](a3-18-7-continuity-gap-analysis.md) · [Inventario R3](a3-25-remote-readonly-inventory.md).

Las columnas de la tabla siguiente se comprobaron contra las proyecciones originales de R3 y A3.24 guardadas en `C:/Users/user/AppData/Local/HouseMateBackups/A325-R3`. Las huellas de `remote.jsonl` y `local-baseline.jsonl` son `EB8E2B4E311867A325416398F73052F5331851A8D9A124F9CBE986D976F2815B` y `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF`, respectivamente. Las dos capturas prueban forma y límites, sin acreditar contenido.

| Tabla | Columnas exactas que se conservan | Selección y restricciones |
|---|---|---|
| `public.tb_households` | `id uuid`, `name text`, `created_at timestamptz` | Fila única de H, con nombre exacto. Preservar UUID y valores. |
| `public.tb_household_members` | `id uuid`, `household_id uuid`, `user_id uuid`, `display_name text`, `created_at timestamptz`, `role text`, `status text` | Todas y solo las filas con `household_id=H`. Incluye `ACTIVE`, `LEFT` y `REMOVED`, con `OWNER` o `MEMBER` originales. Verificar PK, unicidad por hogar y usuario, FK a ambos padres y como máximo un OWNER/ACTIVE por índice. Si falta el OWNER/ACTIVE esperado para el funcionamiento, escalar antes del corte, sin alterar estados. |
| `public.tb_users` | `id uuid`, `display_name text`, `external_identifier text`, `created_at timestamptz`, `auth_user_id uuid` | Una fila por cada `user_id` distinto del conjunto de membresías. Preservar el UUID y el vínculo Auth original, incluido NULL si es válido. Validar el identificador externo íntegro en respaldo cifrado, unicidad y colisiones en destino. R3 lo proyecta NOT NULL y 0050 hace que A3.24 lo admita nulo. Esa diferencia no autoriza omitir ni generar identificadores de perfiles preservados. |
| `auth.users` | `id uuid` solo para comprobar FK de `tb_users.auth_user_id` | Validar que cada vínculo no nulo resuelva a un usuario Auth preservado. La fila Auth permanece gestionada. Quedan fuera su extracción de contenido y su restauración por el runbook de HouseMate. |

[Definiciones iniciales](../../database/migrations/0001_initial_persistence.sql#L34) · [Vínculo Auth](../../database/migrations/0026_link_users_to_supabase_auth.sql#L3) · [Roles, estados e índice](../../database/migrations/0030_household_membership_lifecycle.sql#L34) · [Nulabilidad de identificador](../../database/migrations/0050_nullable_tb_users_external_identifier.sql).

**Extracción futura, antes de cualquier retirada.** Confirmar autorización de lectura y custodia. En una misma instantánea de solo lectura tomar el hogar por H, las membresías por H sin filtro de estado, y los perfiles por el conjunto distinto de usuarios de esas membresías. Verificar FK Auth, nulos y claves únicas sin registrar datos personales en logs. Comparar conteos por rol/estado, conjuntos de claves y huellas deterministas con un formato aprobado. Las membresías de esos usuarios en otros hogares quedan fuera de la carga, aunque se pueda contar su exclusión separadamente. La captura de catálogo y el diagnóstico agregado de A3.18.6 no proporcionan las filas restaurables. Se necesita un artefacto cifrado, manifiesto de captura, procedimiento revisado y un ensayo local de restauración con una selección representativa que incluya los tres estados. [Proyección de diagnóstico](../../scripts/personal-remote-preflight-queries.cjs#L50) · [Fixture histórico de continuidad](../../tests/personal-continuity-fixture.cjs#L4).

**Restauración futura, con escritores detenidos.** Tras crear el esquema y verificar Auth, restaurar el hogar y los perfiles primero, y luego sus membresías con las claves originales, en una operación transaccional aprobada. Usar columnas explícitas, sin defaults que regeneren UUID o rellenen rol/estado. La variante 0030 requiere las tablas de hogar y membresías vacías durante el baseline, por lo que la carga va después de dicho baseline. Mantener el onboarding inactivo durante la recuperación. 0064 puede crear un hogar distinto o reutilizar una membresía previa. Ese RPC no restaura el historial. Si hay duplicados, una FK sin resolver, datos incompatibles, colisiones de UUID, Auth o identificador externo, abortar sin fusionar por nombre ni corregir roles. Releer y comparar en ambos sentidos claves, valores y roles/estados con el manifiesto. Exigir un solo hogar seleccionado, una sola fila por perfil y cero membresías fuera de H en el conjunto restaurado. [A3.21](a3-21-empty-rebuild-and-owner-provisioning.md) · [0064](../../database/migrations/0064_provision_personal_household_owner.sql#L28).

**Respaldo y pérdida permitida.** Además de la captura cifrada de continuidad, preservar un respaldo general recuperable de los objetos autorizados, inventario y ACL/RLS, estado de Realtime, versión/rol del servidor, estado del ledger o evidencia de su ausencia, hashes y plan de recuperación. A3.29 dejó un archivo lógico de contingencia verificado de 602.918 bytes, SHA-256 `D011E923E99A1A52EBC7500C752D06F31FA0C1AFBD595EB9214972E30A8F5654`, en `%LOCALAPPDATA%/HouseMateBackups/A31829-retry-20261123T165350Z-71bbebed1d19447d82fa12b516f24bd2/housemate-public.partial`. La huella se comprobó localmente. El archivo histórico no acredita la fecha de corte, los esquemas administrados, objetos de Storage ni la restauración selectiva actual. Se acepta perder el historial financiero HouseMate y las membresías fuera de H en el destino reconstruido. `tb_notifications` se recrea vacía y sus filas se excluyen expresamente de exportación y restauración de continuidad. Para otros datos operativos, requerir disposición y confirmación explícitas antes de descartarlos. El seed de categorías solo contiene las 134 categorías selladas. Auth, Storage y componentes protegidos deben preservarse.

## Secuencia operativa condicionada

Estas puertas definen el orden exacto para un operador. Hoy solo está habilitada la comprobación local de archivos. Para una futura ventana, registrar operador, hora, destino, fase, código de salida, huellas y punto de confirmación, sin credenciales ni datos de negocio en logs.

| Orden | Acción y comprobación antes de continuar |
|---|---|
| 0. Precondiciones y preparación | Ejecutar el preflight local. Antes de cualquier escritura remota acreditar autorización de la fase, destino exacto, versión/rol y permisos, perímetro de objetos, ledger y recuperación, Realtime, y exportación ensayada de Personal. Congelar escritores, onboarding, webhooks/jobs y automatización de migraciones con autorización. No entrar a fase 1 con una puerta cerrada. |
| 1. Preparar esquema y roles | Conservar plataforma, seis defaults de R3 sin alterarlos y roles protegidos. Comprobar permisos de creación, asignación de ownership, FK de Auth y acceso al esquema bajo el rol aprobado. Efectuar solo la retirada selectiva con orden y dependencias aprobados, bajo `RESTRICT`. Validar que están libres las identidades del baseline, que se conservaron los objetos protegidos y que las tablas de hogares/membresías están vacías antes del camino 0030. El conjunto concreto de retirada todavía no está autorizado. |
| 2. Ejecutar A3.24 | Ejecutar los bytes sellados en su orden interno, 0001–0062 con variante 0030 y luego 0064. 0063 queda excluida y se preservan los límites de transacción. El perfil de ejecución será `psql -X -v ON_ERROR_STOP=1` con archivo explícito y destino previamente verificado en la autorización. Guardar log por tramo. Cualquier fallo, transacción parcial o estado incierto impide continuar o marcar aplicado. |
| 3. Verificar recreación de notificaciones | 0031 crea la relación vacía en el rebuild limpio. Verificar la nueva identidad, cero filas, columnas, FKs, índices, RLS y política UPDATE, y helper de 0039. Tratar como bloqueante cualquier colisión o necesidad de una recreación adicional sin plan. El paso es una comprobación de la última creación, sin un segundo DROP de rutina. |
| 4. Aplicar extensión 0065 | Ejecutar su fuente única, tras la última creación, con el rol autorizado. Cotejar ACL de UPDATE y TRUNCATE, predicados y defaults. Una recreación posterior reinicia esa ACL y obliga a volver a 0065. Cargar solo el seed sellado de categorías como fase de datos separada después de 0065. |
| 5. Verificar estructura y permisos | Comparar con catálogo esperado, owner, grants directos y efectivos, RLS, políticas, constraints, índices, triggers y 134 categorías. Comprobar wrappers/guards y permisos negativos de las 12 columnas y 19 firmas, TRUNCATE en drafts y notificaciones y ausencia de efectos sobre componentes protegidos. Adjudicar cada privilegio adicional atribuible al entorno, sin asumir que RLS limita TRUNCATE. |
| 6. Pruebas funcionales y de privilegios | Ejecutar las pruebas aprobadas de acuerdo con los roles reales. Exigir lectura propia, UPDATE solo de `read_at` propio, cero filas ajenas y rechazo de columnas ajenas y TRUNCATE cliente, operaciones legítimas de servicio/owner, idempotencia de 0065 y contrato `PAUSED` de WhatsApp. Usar fixtures aislados o pruebas de la ventana con rollback autorizado. No invocar aprovisionamiento con datos reales antes de restaurar Personal. |
| 7. Verificar Realtime de forma independiente | Comparar modalidad exacta de la publicación, miembro efectivo de `public.tb_notifications`, columnas, filtro, owner y resto de membresías antes y después. Verificar los consumidores permitidos y aislamiento de suscripciones en el entorno autorizado. Los fixtures no sustituyen esa comprobación. Suspender reapertura si el vínculo o la autorización no coincide. |
| 8. Restaurar y verificar Personal | Solo con el artefacto aprobado de fase 0 y después de validar padres Auth. Cargar transaccionalmente las tres tablas según el contrato anterior. Exigir comparación completa de conjuntos, claves, valores y roles/estados, un único hogar objetivo, perfiles una vez y cero membresías ajenas restauradas. Confirmar que notificaciones permanece vacía antes del tráfico y que no se importó historial excluido. |
| 9. Validación y reapertura | Revalidar catálogo protegido, ACL/RLS, Realtime, Personal, ningún efecto inesperado y versión de aplicación. Resolver el ledger bajo su autorización, únicamente después de validar los artefactos que realmente se aplicaron. Reabrir escritores y tráfico solo con aceptación registrada de todas las puertas y una autorización final. Si el ledger falla con esquema ya verificado, no repetir el baseline. |

**Abortar y recuperar.** Ante una diferencia de identidad, huella, propiedad, dependencia, permiso, conteo, rol, estado o publicación, cerrar la fase con motivo, evidencia y último punto confirmado. El baseline tiene varios commits, así que un fallo no demuestra rollback global. No reejecutar, alterar historial o reabrir tráfico a ciegas. Antes de reanudar, comparar catálogo y ledger con la evidencia respaldada y aprobar un plan específico de recuperación. La historia de Auth, Storage y Realtime se preserva. [Estrategia de ledger](a3-22-migration-versioning-and-ledger.md) · [Recuperación del paquete](../../deployment/housemate/README.md).

## Registro de bloqueos

| Punto | Estado | Evidencia y condición de cierre |
|---|---|---|
| Paquetes y orden | **Validado localmente** | Cinco hashes, 63 fuentes, insumos del seed, guard 0030, exclusión 0063 y secuencia comprobados. La extensión usa una sola fuente. |
| Ensayo PG17.12 y permisos de notificaciones | **Validado localmente** | A3.24 y A3.38–A3.40. Quedan la prueba del destino y su rol, no se transfieren los resultados al alojamiento. |
| Continuidad Personal | **Bloqueado por evidencia y autorización** | Faltan la captura vigente de filas, comprobaciones de colisiones y FK Auth, el artefacto cifrado con su manifiesto y ensayar la restauración conservando UUID y estados. Sin ese conjunto no hay retirada autorizable. |
| Ledger HouseMate | **Bloqueado por evidencia y autorización** | R3 no encontró `supabase_migrations.schema_migrations`. Confirmar el inventario vigente o un registro alternativo y aprobar política si continúa ausente. No reconstruir IDs históricos desde el esquema ni confundir ledgers de Auth, Storage o Realtime. El ID de baseline es `20261123000100`. La forma de registrar 0065 y la reconciliación requieren decisión. |
| Inventario y ownership vigentes | **Pendiente de verificación remota** | La adjudicación histórica A3.26–A3.37 se reutiliza. Falta validar aristas nuevas, ownership y exactitud del conjunto de retirada y decidir cada conflicto de fronteras. Los objetos inciertos o compartidos permanecen protegidos. |
| Pertenencia Realtime | **Pendiente de verificación remota, bloquea corte** | R3 observó `supabase_realtime`, propietario `postgres`, `allTables=false` y `viaRoot=false`, con pertenencia efectiva de notificaciones, lista de columnas y sin filtro. Eso no prueba el modo de membresía ni su vigencia. Acreditar modalidad, miembros protegidos y recuperación del vínculo antes de aprobar la retirada. |
| Paridad alojada y ACL final | **Pendiente de verificación remota** | R3 reportó PG17.6, sin acreditar build Supabase exacto. El fixture 17.12 y los seis defaults de R3 no demuestran equivalencia. Confirmar versión, capacidades del rol, defaults, herencia, ACL y RLS efectivos. Resolver privilegios residuales de A3.38 y comprobar el comportamiento positivo y negativo antes de abrir tráfico. |
| Compatibilidad del runtime | **Documentado, no ejecutado en el destino** | A3.30–A3.32 fijan el SHA histórico y sus RPC faltantes en R3. A3.33–A3.35 acreditan semántica y corrección local de `PAUSED`, harness, lint y tipos. Acreditar la versión que incorpore la corrección, su destino y roles efectivos antes de habilitar flujos. [A3.30](a3-30-deployment-version-and-whatsapp-compatibility.md) · [A3.31](a3-31-deployed-code-r3-compatibility.md) · [A3.32](a3-32-whatsapp-rpc-contract-reconstruction.md) · [A3.33](a3-33-whatsapp-paused-event-semantics.md) · [A3.34](a3-34-paused-webhook-acknowledgement.md) · [A3.35](a3-35-static-validation.md) · [A3.36](a3-36-rebuild-readiness-assessment.md). |
| Rebuild y reapertura | **Bloqueado por autorización** | Este incremento documenta el procedimiento. Exigir el cierre sustentado de todas las puertas y autorización específica para las fases. |

## Cierre local

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. El índice estaba vacío y había nueve archivos rastreados modificados y 117 sin seguimiento. Se compararon las huellas de los 126 archivos al inicio y al cierre. Solo se añadió este runbook. El índice permanece vacío. Se verificaron de nuevo los hashes, los enlaces, la continuidad documentada y el diff. No se ejecutaron SQL, pruebas del rebuild, conexiones externas, staging, commit ni push.

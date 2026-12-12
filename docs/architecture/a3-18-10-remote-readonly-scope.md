# A3.18.10 — Alcance del preflight remoto de Personal

**Veredicto de revisión estática · BLOCKED.** Las dos sentencias son de lectura bajo el contrato de esquema auditado. La especificación de alcance está definida. El bloque TIPOS devuelve expresiones de catálogo libres y el launcher remoto existente ejecuta un alcance mayor. La ejecución combinada requiere resolver esos dos puntos y acreditar el control previo de objetos y tipos para CATEGORÍAS.

## Preflight y evidencia exacta

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. El índice estaba vacío. El working tree ya contenía las siguientes doce rutas históricas pendientes, además de los informes y harness previos:

- Modificadas: `package.json`, `scripts/run-sql-tests-supervisor.ps1`, `scripts/run-sql-tests.cjs`, `scripts/sql-test-job-supervisor.cs`, `tests/web-pending-proposal-concurrency.cjs`.
- Sin seguimiento: `database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql`, `scripts/sql-reference-catalog.cjs`, `scripts/sql-reference-catalog.sql`, `tests/a1-0063-migration-contract.cjs`, `tests/phase-4-a1-0063-convergence.sql`, `tests/phase-4-a1-0063-version.sql`, `tests/sql-reference-catalog.test.cjs`.

Se revisaron [A3.18.6](a3-18-6-personal-read-only-preflight.md), [A3.18.7](a3-18-7-continuity-gap-analysis.md), [A3.18.8](a3-18-8-category-and-type-reconciliation.md) y [A3.18.9](a3-18-9-reconciliation-query-rehearsal.md). El manifiesto JSON v1 tiene 134 categorías y SHA-256 `c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b`, igual al documentado. A3.18.9 acreditó 10 fixtures de categorías y 12 de tipos, rollback y limpieza del clúster desechable en PostgreSQL 18.4. La compatibilidad de ejecución con 17.6 sigue pendiente.

El SQL exacto está en los dos bloques de código SQL de A3.18.8. Las huellas siguientes corresponden al contenido dentro de las vallas, con saltos LF y el LF final, en UTF-8:

| Bloque | Ubicación exacta | SHA-256 |
| --- | --- | --- |
| CATEGORÍAS | Primer bloque, líneas 38–112, «Consulta propuesta de categorías» | `10f4d62a3d1b1f39f321d9bbcd9416ad4c160fa553ee3f43af688dfa91d69b10` |
| TIPOS | Segundo bloque, líneas 124–185, «Tipos y firmas» | `a1070abd4e2a8545c472d1592cfd67b18d12959162633668cbccad85db72e5bc` |

## CATEGORÍAS

`$1::uuid` debe ser el UUID de Personal fijado en A3.18.8. `$2::jsonb` debe ser exclusivamente el array `categories` del manifiesto con huella y cardinalidad verificadas, deserializado y vinculado como parámetro. Se prohíben parámetros alternativos y SQL dinámico. El literal de household y el JSON de semillas quedan fuera de la salida.

La sentencia es `WITH RECURSIVE … SELECT`, sin DDL, DML, bloqueo de filas explícito ni llamadas a rutinas de aplicación en su texto. `seed` convierte el JSON local en registros con `pg_catalog.jsonb_to_recordset`. `expenses` filtra `public.tb_expenses(id, household_id, category_id)`. `direct` deduplica sus categorías, las de `public.tb_expense_items(expense_id, category_id)` unidas por gasto y las de `public.tb_incomes(household_id, category_id)` filtradas por el mismo hogar. El contrato local mantiene PK de gasto y FK de ítem a gasto. `walk` sigue solo padres alcanzables en `public.tb_categories(id, parent_id)`, con ruta UUID y corte por repetición. `closure` agrupa por nodo usando `bool_or`. `comparison` enlaza cada nodo, su padre y las semillas, usa `name, movement_type, level, is_active, description` de categorías y prueba claves con dos subconsultas `EXISTS` contra semillas. Usa operadores de UUID, arrays, texto y comparación de filas, además de `count`. No lee importes ni tablas de usuarios. El nombre y la descripción de categorías se comparan internamente y permanecen en el servidor.

La salida exacta es una fila con 14 contadores `bigint`, sin nulos. Validar nombres, cardinalidad y enteros no negativos; con el parser estándar de `pg`, preservar las cadenas decimales sin convertir a punto flotante.

| Campo | Interpretación |
| --- | --- |
| `direct_count` | UUID no nulos de categorías distintas referenciadas por movimientos e ítems seleccionados. |
| `closure_count` | UUID distintos alcanzados, incluidas referencias sin fila. |
| `missing_nodes` | UUID alcanzados sin fila. |
| `cycle_nodes` | Nodos repetidos al cerrar una ruta desde una referencia directa. No cuenta componentes cíclicos ni necesariamente a todos sus integrantes. |
| `uuid_conflicts` | Mismo UUID, distinto nombre, tipo, nivel o padre. |
| `movement_type_conflicts` | Subconjunto anterior con distinción de tipo. |
| `seed_hierarchy_conflicts` | Mismo UUID con nivel o padre distinto. |
| `attribute_differences` | Mismo UUID con actividad o descripción distinta. |
| `unique_key_conflicts` | Igual clave parcial local con otra semilla de UUID distinto. En micros usa el UUID actual del padre. |
| `micro_conflicts_if_parents_reconciled` | Coincidencia hipotética de clave micro si se alinearan padres macro de igual nombre y tipo con UUID distinto. |
| `missing_parents` | Micros sin fila de padre, incluso si su referencia es NULL. |
| `incompatible_parents` | Micros con padre existente de nivel distinto de macro o de otro tipo. |
| `without_seed_candidate` | Nodos existentes sin coincidencia por UUID ni por las dos pruebas de clave. |
| `exact_seed_candidates` | Mismo UUID y atributos inmediatos iguales. El padre puede tener un conflicto propio. |

Los indicadores se solapan y no se suman como partición. Un cero no verifica categorías fuera del cierre, restricciones del destino, equivalencia de timestamps, identidad transitiva del padre ni ausencia de combinaciones de nivel y tipo inválidas fuera de las condiciones comprobadas. Deben confirmarse predicados y colaciones de claves antes de interpretar igualdad. Los 73 y 91 de A3.18.6 sirven como referencia histórica. La sentencia puede tomar `ACCESS SHARE`, esperar DDL incompatible y consumir memoria, CPU o espacio temporal, en especial al recorrer rutas repetidas.

**Acceso indirecto.** Un nombre calificado fija el esquema y aún puede resolver a una vista, tabla foránea o tabla con descendientes. Las operaciones dependen también de los tipos reales, operadores y colaciones. Antes de leer negocio se requiere un control de catálogo que confirme relaciones locales ordinarias, sin herencia ni particiones, PK y FK esperadas para el recorrido, columnas comparadas con tipos exactos built-in `pg_catalog.uuid`, `text` y `bool` según su uso, nulabilidad relevante y colaciones previstas. Rechazar vistas, relaciones foráneas, tipos definidos por aplicación en esas columnas, reglas de lectura y deriva del contrato. Usar `search_path` restringido a `pg_catalog`. La transacción READ ONLY por sí sola no evita efectos externos de código invocado indirectamente.

## TIPOS

Sin parámetros. `columns` cruza `pg_attribute`, `pg_class` y `pg_namespace` para solo `public.tb_expenses.status/source`. `routines` cruza `pg_proc` y `pg_namespace` para los nueve nombres fijos del texto auditado, incluidas todas sus sobrecargas. `roots` y `members` alcanzan desde esos OID los tipos de columnas, argumentos, retorno, tipos base, elementos y atributos de compuestos. Los CTE recursivos usan UNION para deduplicar. `types` lee `pg_type` y `pg_namespace` y subconsultas de `pg_enum`, `pg_constraint` y `pg_attribute`. Solo hay SELECT, sin invocación de las rutinas inventariadas ni evaluación de defaults o expresiones de checks. `unnest`, `coalesce`, `nullif`, `pg_catalog.pg_get_constraintdef`, `jsonb_agg`, `jsonb_build_object` y `to_jsonb` expanden o describen metadatos. El SELECT puede tomar `ACCESS SHARE` y esperar DDL. La reconstrucción textual de constraints puede exhibir constantes y expresiones arbitrarias de catálogo.

La salida SQL exacta es una fila con `descriptors` JSONB. Sus tres colecciones se devuelven como arrays o NULL si están vacías:

| Clave | Campos exactos por elemento |
| --- | --- |
| `columns` | `name, type_oid, typmod, not_null` |
| `routines` | `oid, namespace, name, kind, return_oid, returns_set, input_oids, argument_oids, argument_modes, argument_names, default_count` |
| `types` | `oid, namespace, name, kind, base_oid, element_oid, typmod, not_null, domain_default, enum_labels, domain_constraints, composite_attributes`. Los atributos compuestos contienen `name, type_oid, typmod` en orden. |

Resolver OID dentro de su propio catálogo. Comparar namespace, nombre y clase, etiquetas ordenadas, tipos base y elementos, tipos y orden de atributos compuestos y entrada, modos y retorno de cada firma. La igualdad de nombre formateado o de OID entre servidores no demuestra identidad. Distinguir columnas y sobrecargas faltantes, adicionales o incompatibles. Este SQL comprueba cardinalidad de argumentos con default, sin comparar expresiones de defaults de rutinas. No acredita cuerpos, ACL, comportamiento, colación de dominios/atributos, ni semántica completa de expresiones de dominio. Las etiquetas y nombres libres de tipos inesperados también requieren tratamiento como datos.

**Defecto concreto de minimización.** El SQL auditado devuelve `typdefault` y texto de `pg_get_constraintdef` para dominios alcanzables. Un dominio con default literal o check con constantes hace que esos valores salgan del servidor en el JSON, antes de cualquier sanitización del cliente. Eso excede el bloque TIPOS restringido a diferencias estructurales. La futura revisión debe proyectar indicadores acotados o diferencias estructurales sin transferir contenido de expresiones, y marcar semántica de dominio como indeterminada si faltan pruebas. Tampoco debe publicarse el descriptor bruto. Se documenta el hallazgo y se detiene la preparación de ejecución. No se cambió el SQL ni el worker.

## Matriz de ejecución futura

| Bloque | Pregunta y decisión que podría habilitar | Evidencia mínima conservable | Límites y pendientes |
| --- | --- | --- | --- |
| CATEGORÍAS | ¿El cierre de Personal contiene conflictos con semillas, nodos sin candidato o problemas de jerarquía? Determina si puede continuar el diseño de reconciliación conservando UUID compatibles. | Estado de controles y fila de 14 conteos. | Un candidato exacto requiere comprobar su cadena parental y el destino. La decisión de resolver conflictos o reasignar referencias sigue pendiente. Prohibidos manifiesto de entrada en logs, UUID, nombres y descripciones. |
| TIPOS | ¿La diferencia de calificación observada refleja identidad distinta en columnas o firmas? Determina si se puede mantener el contrato de tipos o si necesita reconciliación. | Conteos o indicadores por dimensión y estados de equivalencia, ausencia o indeterminación para las columnas y firmas locales previamente autorizadas. | Sin descriptores brutos, OID, expresiones, constantes, cuerpos, etiquetas inesperadas ni nombres de objetos descubiertos. No acredita comportamiento, permisos ni convergencia. Requiere corregir la proyección antes de solicitar autorización para este bloque. |

Ambos bloques excluyen datos individuales, nombres de usuarios, valores financieros, teléfonos, identificadores externos y filas de negocio. Pueden autorizarse de forma independiente. CATEGORÍAS depende de continuidad de sus objetos y filas en su propia transacción. TIPOS depende de su propio snapshot de catálogo y de una referencia local fija. Ningún resultado necesita el otro como entrada. Si se autorizan y ejecutan juntos, emplear una sola conexión y una sola transacción para poder atribuir ambos a la misma versión del esquema y al mismo punto de observación. No combinar ejecuciones separadas como un solo snapshot.

## Condiciones y parada

1. PowerShell manual con `DATABASE_URL` ya corregido y sin imprimirlo. Validar exactamente el Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432`, base `postgres`, proyecto `ikrnstbdpthdejiqrzoz` y usuario asociado al proyecto. Cliente con campos explícitos, CA y huella acreditadas, validación de cadena, hostname y SNI, TLS 1.2 o superior y `rejectUnauthorized: true`. No registrar detalles sensibles ni errores brutos.
2. Un único `pg.Client` y un intento, sin pool, retry, reconexión, fallback ni mecanismos alternativos. Reutilizar el mecanismo de conexión y supervisión acreditado. El entrypoint actual `-RemotePreflight` ejecuta inventario y agregados amplios de A3.18.6, por lo que no sirve como orden de ejecución de estos dos bloques. Se requiere un entrypoint con lista cerrada de sentencias y salidas.
3. Tras TLS, `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`. Verificar base, `session_user = current_user = postgres`, PID, timestamp de transacción, aislamiento y `transaction_read_only = on`, antes de bloques y al terminar. Corroborar roles y permisos esperados, con `BYPASSRLS`. El filtro explícito por Personal es obligatorio. Controlar `search_path` dentro de la transacción y acotar `lock_timeout` y `statement_timeout` con valores acordados para la ejecución.
4. Detenerse ante discrepancia de endpoint, TLS, identidad, permisos, integridad, contrato de catálogo, salida, PID o estado transaccional, o ante error, espera agotada o desconexión. Intentar rollback si la misma conexión continúa disponible. Confirmar comando `ROLLBACK`, estado inactivo del protocolo y socket cerrado. Publicar resultados únicamente tras guardas finales y cierre confirmados. Registrar solo fase y código sanitizado en caso de fallo.

## BLOCKED

La autorización de A3.18.6 quedó consumida. Este incremento no concede acceso, consultas, exportación ni cambios. El alcance combinado queda bloqueado para solicitar autorización de ejecución mientras se resuelven la salida excesiva de TIPOS y la falta de un entrypoint limitado con guardas de objetos y resultados. CATEGORÍAS puede prepararse y autorizarse por separado con esos controles. Una autorización posterior debe nombrar expresamente cada bloque y sus salidas. Las diferencias de categorías y tipos deben resolverse antes de proponer un corte. Los agregados no autorizan reconstrucción, borrado, restauración o cambios remotos.

La revisión creó este informe y preservó los SQL, el worker y los cambios previos. No hubo conexiones, consultas remotas, exportaciones, mutaciones, stage, commit ni push.

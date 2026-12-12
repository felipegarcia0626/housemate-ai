# A3.18.11 — Ejecutor selectivo de reconciliación

**Validación local aprobada en PostgreSQL 18.4 por ejecución manual.** TIPOS queda `READY_FOR_SEPARATE_AUTHORIZATION`. CATEGORÍAS y Both quedan `BLOCKED` hasta contar con una condición operativa verificable que descarte DDL concurrente durante la ejecución. PostgreSQL 17.6 sigue sin prueba de ejecución.

## Preflight

Se verificaron `DESKTOP-K0ISP59`, `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío, las doce rutas pendientes A1/A3.6 y los informes A3.18.6–A3.18.10. Se preservaron esas rutas y los informes previos. El manifiesto de 134 semillas conserva SHA-256 `c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b`.

## SQL ejecutable y huellas

Las sentencias exactas y su construcción están en [personal-selective-queries.cjs](../../scripts/personal-selective-queries.cjs). Las huellas se calcularon sobre las cadenas UTF-8 con LF, incluidos los saltos de línea de sus literales. El módulo verifica las huellas de los bloques de origen de A3.18.8 antes de usarlos.

| Sentencia | Ubicación | SHA-256 |
| --- | --- | --- |
| Guard | Literal `guard` en el módulo | `30c99e9a1225074515fdbbeb37dfd1a738e2f841d14cec3f3198c99fb9d85b49` |
| CATEGORÍAS | Bloque 1 de [A3.18.8](a3-18-8-category-and-type-reconciliation.md), sin cambios | `10f4d62a3d1b1f39f321d9bbcd9416ad4c160fa553ee3f43af688dfa91d69b10` |
| TIPOS | Constante `types` en el módulo, derivada del bloque 2 de A3.18.8 mediante las sustituciones explícitas allí ancladas por huella | `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd` |

## CATEGORÍAS

El guard fija `public` y espera exactamente una tabla ordinaria por nombre para `tb_categories`, `tb_expenses`, `tb_expense_items` y `tb_incomes`. Rechaza vistas, materializadas, relaciones foráneas, raíces y hojas de partición, herencia en cualquiera de sus direcciones y reglas de reescritura. Verifica acceso de lectura por columna y contrasta OID de tipos y colaciones con objetos de `pg_catalog` en la misma base. Exige typmod -1 y la siguiente nulabilidad. `!` significa NOT NULL.

| Tabla | Columnas |
| --- | --- |
| `tb_categories` | `id uuid!`, `name text!`, `movement_type text`, `level text`, `parent_id uuid`, `description text`, `is_active bool!` |
| `tb_expenses`, `tb_incomes` | `id uuid!`, `household_id uuid!`, `category_id uuid` |
| `tb_expense_items` | `id uuid!`, `expense_id uuid!`, `category_id uuid` |

El texto requiere colación default de PostgreSQL. Las demás columnas carecen de colación. Se comprueba PK `(id)` por tabla, UNIQUE de categorías `(id,movement_type)` y de gastos `(household_id,id)`, FK de ítem a gasto, las tres FK de movimiento o ítem a categoría y la FK compuesta de padre. Las FK deben estar validadas, inmediatas, con columnas en orden, identidad del destino por OID, MATCH SIMPLE, ON UPDATE NO ACTION y las acciones de borrado del contrato. Los tres índices parciales de categorías deben ser únicos btree, válidos, activos e inmediatos, con columnas, operator class, colación y predicados esperados. El guard compara predicados decompilados dentro del servidor contra constantes y solo proyecta una clasificación fija.

El guard falla cerrado con un código y una etiqueta fija del contrato. Si falla, se omite la lectura de categorías y se cancela también TIPOS cuando se pidió Both. Su validación describe el catálogo observado y puede rechazar predicados equivalentes que se decompilen distinto. No acredita paridad de proveedor, versión o configuración de colación entre servidores, ni demuestra estabilidad de nombres frente a DDL concurrente entre validación y resolución de la consulta. Acordar ausencia de DDL sobre los objetos del alcance durante la ejecución antes de habilitar CATEGORÍAS. La consulta posterior toma bloqueos de lectura ordinarios.

Los únicos campos de resultado son las cadenas decimales de `direct_count`, `closure_count`, `missing_nodes`, `cycle_nodes`, `uuid_conflicts`, `movement_type_conflicts`, `seed_hierarchy_conflicts`, `attribute_differences`, `unique_key_conflicts`, `micro_conflicts_if_parents_reconciled`, `missing_parents`, `incompatible_parents`, `without_seed_candidate` y `exact_seed_candidates`.

## TIPOS

La consulta técnica retorna una fila `descriptors`. `columns` tiene `name, type_oid, typmod, not_null`. `routines` tiene `oid, namespace, name, kind, return_oid, returns_set, input_oids, argument_oids, argument_modes`. `types` tiene `oid, namespace, name, kind, base_oid, element_oid, typmod, not_null, enum_labels, composite_attributes`. Cada atributo compuesto contiene `name, type_oid, typmod, position, not_null` y se ordena por posición. Los OID permiten enlazar los datos dentro de ese servidor. El SQL no proyecta expresiones, defaults, cuerpos, comentarios ni configuración. Los nombres y etiquetas técnicos de catálogo se procesan solo en memoria.

En la salida final, `types.columns.status` y `types.columns.source` tienen `present` y, si existen, `identity_matches, enum_class_matches, enum_order_matches, column_contract_matches`. `types.routines` contiene `matched, missing, incompatible_or_unverified, additional`. La comparación de rutinas usa la referencia A3.6 con huella comprobada y el inventario fijo del SQL. El ejecutor no declara equivalentes dominios ni compuestos en las firmas históricas a partir de nombres. Pueden quedar indeterminados los tipos inesperados y las formas que la referencia A3.6 no describe. Se excluyen expresiones de dominios, defaults de argumentos, ACL y comportamiento.

## Selección, seguridad y parada

El nuevo entrypoint [personal-selective-readonly.cjs](../../scripts/personal-selective-readonly.cjs) requiere uno de `Categories`, `Types` o `Both` con escritura exacta y el argumento `--confirm-authorized-readonly`. Los bloques son guard seguido de agregados, proyección de tipos, o ambos en ese orden, respectivamente. Ni la selección ni el argumento conceden autorización. El mecanismo amplio `-RemotePreflight` queda reservado a su propio alcance.

Se reutilizan el parser de endpoint, CA y verificación de sesión de A3.18.6, con campos explícitos del Session Pooler, TLS 1.2 o superior, CA fijada por SHA-256, `rejectUnauthorized`, hostname y SNI. Un único cliente y un intento validan identidad, rol y PID antes y durante una sola transacción `REPEATABLE READ READ ONLY`. Se configura `search_path` en `pg_catalog`, `lock_timeout` en 2 s y `statement_timeout` en 10 s. Ante error o desconexión no hay reconexión, retry ni fallback. Se confirma el comando ROLLBACK y el cierre del socket antes de publicar resultados. `BYPASSRLS` hace obligatorio el alcance explícito por hogar.

Los estados son `SELECTIVE_READONLY_COMPLETE`, `SELECTIVE_STRUCTURE_BLOCKED` y `PERSONAL_PREFLIGHT_BLOCKED` del ciclo compartido. Las discrepancias esperadas son `RELATION_CONTRACT_MISMATCH`, `COLUMN_CONTRACT_MISMATCH`, `PRIMARY_KEY_MISMATCH`, `UNIQUE_CONTRACT_MISMATCH`, `FOREIGN_KEY_MISMATCH` y `CATEGORY_INDEX_MISMATCH`. Se informan como `code` y `object` fijos. Los fallos de entrada usan `EXPLICIT_SELECTION_AND_CONFIRMATION_REQUIRED`, `LOCAL_INPUT_INVALID` o `SELECTIVE_LOCAL_PREPARATION_FAILED`. Los demás errores se reducen a fase y código permitido por el ciclo compartido o `UNSPECIFIED_ERROR`. El resumen de controles usa `tls, stable, rollback, closed` y, si aplica, códigos de fallo de rollback o cierre. No se publica el catálogo técnico bruto, credenciales ni valores individuales.

## Ensayos y comando exclusivamente local

El launcher superó el parser de PowerShell. En ejecución Node falló antes de iniciar los ensayos. Quedaron preparados 16 fixtures negativos de catálogo, tres selecciones, rechazos de selección, un dominio con valores sintéticos que deben mantenerse fuera del resultado y tres casos de ciclo TLS/transacción con cliente simulado. El segundo probe comprueba limpieza ante fallo intencional después de iniciar el clúster. A3.18.9 acreditó las consultas de origen en PostgreSQL 18.4. La ejecución manual posterior validó las consultas modificadas en 18.4. PostgreSQL 17.6 carece de prueba real. La forma de decompilar predicados y los metadatos nuevos del motor pueden diferir. No se usa una columna exclusiva de 18 para validar el catálogo.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-selective-readonly.cjs
if ($LASTEXITCODE -ne 0) { throw 'No se inicia el ensayo por error de Node.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -SelectiveProbe
"A31811_LOCAL_EXIT=$LASTEXITCODE"
if ($LASTEXITCODE -ne 0) { throw 'Falló el ensayo local.' }
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -SelectiveFailureProbe
"A31811_FAILURE_PROBE_EXIT=$LASTEXITCODE"
```

El primer probe debe emitir los PASS, la versión y salida 0. El segundo debe emitir `SELECTIVE_EXPECTED_CLEANUP_FAILURE` y salida 1. Ambos deben confirmar `CONTINUITY_CLEANUP job_empty=true root_removed=true`. Este incremento no abrió conexiones remotas ni usó MCP. No cambió contratos de producción, migraciones, esquemas, configuración ni datos. No hubo exportaciones, stage, commit ni push.

### Evidencia manual comunicada por el usuario

- Probe normal en PostgreSQL 18.4, con 16 casos de guard aprobados, tres selecciones aprobadas y tres casos simulados de ciclo de sesión aprobados. El marcador `A31811_LOCAL_EXIT=0` acredita que se completaron también las aserciones del worker sobre la proyección de TIPOS y el alcance de las consultas.
- Probe negativo con `SELECTIVE_EXPECTED_CLEANUP_FAILURE` después de iniciar PostgreSQL en loopback y `A31811_FAILURE_PROBE_EXIT=1`, el código esperado.
- Ambos probes terminaron con cero procesos activos, sin cierre forzado y con `CONTINUITY_CLEANUP job_empty=true root_removed=true`. El fallo EPERM corresponde al entorno Codex. La ejecución manual desde PowerShell completó el ensayo.

Estos resultados no conceden autorización remota. Para TIPOS se puede preparar una solicitud separada que limite la salida a los indicadores de columnas y conteos de firmas. CATEGORÍAS y Both requieren resolver primero la carrera entre el guard y la consulta de datos ante DDL concurrente.
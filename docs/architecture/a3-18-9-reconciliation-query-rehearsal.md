# A3.18.9 — Ensayo local de reconciliación

**Veredicto · ensayo local aprobado en PostgreSQL 18.4.** La ejecución manual comunicada por el usuario pasó 10 fixtures de categorías y 12 de tipos, con salida 0 y limpieza confirmada.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Se verificaron cinco modificaciones y siete rutas sin seguimiento del trabajo histórico A1/A3.6, los informes A3.18.6 a A3.18.8 y los artefactos del harness. Se preservaron las doce rutas históricas. El manifiesto v1 contiene 134 semillas y su SHA-256 coincide con A3.18.8: `c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b`.

## Revisión de consultas

El worker carga los dos bloques SQL de A3.18.8, verifica que sean sentencias de lectura, sella la entrada de semillas mediante SHA-256 y ejecuta cada consulta con parámetros dentro de `REPEATABLE READ READ ONLY`, seguido de rollback. Los fixtures escriben exclusivamente en el clúster local temporal. Se omiten deliberadamente ciertas restricciones al construir fixtures negativos que representan corrupción o deriva contractual.

| Consulta | Dependencias de lectura | Salida |
| --- | --- | --- |
| Categorías | `tb_expenses(id, household_id, category_id)`, `tb_expense_items(expense_id, category_id)`, `tb_incomes(household_id, category_id)`, `tb_categories(id, name, movement_type, level, parent_id, description, is_active)`. UUID, texto, boolean, JSONB y arrays UUID. Usa CTE recursivo, `jsonb_to_recordset`, `bool_or`, `count`, `ANY`, comparaciones de filas y `EXISTS`. | Una fila de conteos, con lista y tipos exactos comprobados por el oráculo. |
| Tipos | `pg_attribute(attname, atttypid, atttypmod, attnotnull, attrelid, attnum, attisdropped)`, `pg_class(oid, relnamespace, relname)`, `pg_namespace(oid, nspname)`, `pg_proc(oid, pronamespace, proname, prokind, prorettype, proretset, proargtypes, proallargtypes, proargmodes, proargnames, pronargdefaults)`, `pg_type(oid, typnamespace, typname, typtype, typbasetype, typelem, typtypmod, typnotnull, typdefault, typrelid)`, `pg_enum(enumtypid, enumlabel, enumsortorder)` y `pg_constraint(oid, contypid, conname)`. Usa `unnest`, `pg_get_constraintdef`, `jsonb_agg`, `jsonb_build_object`, `to_jsonb`, `coalesce` y `nullif`. | Un documento con metadatos técnicos de columnas, firmas y tipos. No hay filas de negocio ni cuerpos de rutinas. |

Se conservó la consulta de categorías. En la de tipos se añadieron atributos ordenados de compuestos y los enlaces a sus tipos para distinguir cambios de estructura aun cuando el nombre y la clase coincidan. Se registró el cambio en A3.18.8 conservando su evidencia anterior. La revisión estática no identificó dependencias exclusivas de PostgreSQL 18. PostgreSQL 17.6 es la versión remota observada y 18.4 corresponde al harness histórico. La ejecución manual acredita PostgreSQL 18.4. PostgreSQL 17.6 sigue cubierto únicamente por revisión estática.

## Oráculos de categorías

La referencia incluye las 134 semillas. Los datos de movimientos y los casos históricos son sintéticos. Los oráculos fijan todos los contadores, con cero como valor predeterminado de cada conflicto. Cada PASS acredita coincidencia exacta con el oráculo completo, incluidos los contadores esperados en cero.

| Fixture | Resultado esperado | Observado |
| --- | --- | --- |
| UUID compatible | 1 candidato exacto | 1 candidato exacto (PASS) |
| UUID incompatible | 1 conflicto UUID | 1 conflicto UUID (PASS) |
| UUID distinto, misma clave | 1 conflicto de clave | 1 conflicto de clave (PASS) |
| Personalizada | 1 sin candidato, 0 equivalencias | 1 sin candidato, 0 equivalencias (PASS) |
| Tipo incompatible | 1 conflicto de tipo y 1 por UUID | 1 conflicto de tipo y 1 por UUID (PASS) |
| Padre ausente | 1 faltante y 1 padre ausente, cierre 2 | 1 faltante y 1 padre ausente, cierre 2 (PASS) |
| Padre de tipo incompatible | 1 padre incompatible y 1 conflicto por UUID y tipo en el padre, cierre 2 | 1 padre incompatible y 1 conflicto por UUID y tipo en el padre, cierre 2 (PASS) |
| Ciclo | 1 nodo repetido que cierra el ciclo desde la raíz, cierre 2 | 1 nodo repetido que cierra el ciclo desde la raíz, cierre 2 (PASS) |
| Jerarquía válida macro y micro | 1 directa, cierre 2, 2 candidatos exactos | 1 directa, cierre 2, 2 candidatos exactos (PASS) |
| Conflictos simultáneos | 5 directas, cierre 7, 3 candidatos exactos, 2 conflictos de clave, 1 conflicto micro condicionado al padre y 1 sin candidato | 5 directas, cierre 7, 3 candidatos exactos, 2 conflictos de clave, 1 conflicto micro condicionado al padre y 1 sin candidato (PASS) |

El candidato inmediato de un micro puede seguir contándose aunque su padre presente un conflicto, el cual debe evaluarse antes de la equivalencia definitiva.

## Oráculos de tipos

Los candidatos se crean con DDL sintético en el clúster temporal. Cada instantánea usa OID del propio catálogo para enlazar sus descriptores. El comparador omite OID al decidir equivalencia y exige que incluso candidatos equivalentes hayan recibido distintos OID. Los fixtures reutilizan la base desechable con tipos recreados, sin extender la evidencia a dos servidores distintos.

| Fixture | Diferencia esperada | Observado |
| --- | --- | --- |
| Enum idéntico con distinta calificación | Ninguna | Ninguna (PASS) |
| Enum con etiquetas distintas | Columnas y firmas | Columnas y firmas (PASS) |
| Enum con orden distinto | Columnas y firmas | Columnas y firmas (PASS) |
| Mismo nombre en otro namespace | Columnas y firmas | Columnas y firmas (PASS) |
| Dominio frente a enum | Columnas y firmas | Columnas y firmas (PASS) |
| Dominio con otro tipo base | Columnas y firmas | Columnas y firmas (PASS) |
| Compuesto equivalente con distinta calificación | Ninguna | Ninguna (PASS) |
| Compuesto frente a enum | Columnas y firmas | Columnas y firmas (PASS) |
| Compuesto con atributo de otro tipo | Columnas y firmas | Columnas y firmas (PASS) |
| Argumento de firma distinto | Firmas | Firmas (PASS) |
| Retorno de firma distinto | Firmas | Firmas (PASS) |
| Tipo de columna distinto | Columnas | Columnas (PASS) |

## Aislamiento y ejecución manual

El chequeo `node.exe --check tests/personal-reconciliation-queries.cjs` devolvió `EPERM` en `lstat 'C:\Users\user'` al resolver el módulo. El launcher no se invocó después de esa condición. No se inició clúster, no se abrió socket ni se creó raíz temporal del ensayo. El supervisor existente verifica pertenencia al Job y limpieza. El harness coteja PID del postmaster, directorio y puerto contra el proceso propietario, exige `127.0.0.1`, deshabilita sockets Unix y verifica directorio y escucha en la propia sesión. La modalidad de ensayo elimina variables de conexión antes de lanzar el worker. La ejecución manual posterior completó estos controles y el cleanup.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-reconciliation-queries.cjs
if ($LASTEXITCODE -ne 0) { throw 'Se detuvo el ensayo durante la comprobación sintáctica.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -ReconciliationProbe
"A3189_REHEARSAL_EXIT=$LASTEXITCODE"
```

Para aceptar el ensayo se requieren diez líneas `CATEGORY_PASS`, doce `TYPE_PASS`, `RECONCILIATION_LOCAL`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y salida 0. Si falla, registrar el primer oráculo discrepante y verificar el resultado de cleanup. No se usaron conexiones remotas, MCP ni navegador, y no hubo mutaciones remotas, exportación, stage, commit ni push.

## Evidencia de la ejecución manual

El usuario reportó PostgreSQL 18.4 en loopback, conectado a 127.0.0.1/32, con escucha 127.0.0.1 y puerto 52999. El directorio de datos estaba dentro de la raíz temporal del supervisor. Servidor y cliente usaron UTF-8. El supervisor verificó la pertenencia al Job, confirmó cero procesos activos y finalizó sin cierre forzado. La raíz se eliminó de forma segura. La salida registró CONTINUITY_CLEANUP job_empty=true root_removed=true y A3189_REHEARSAL_EXIT=0.

Se aceptan las dos consultas para el escenario sintético ensayado. El caso simultáneo retuvo los conflictos y el caso personalizado produjo un nodo sin candidato y cero equivalencias. Las diferencias semánticas de tipos y firmas coincidieron con los oráculos. La ejecución no produjo evidencia sobre los conflictos reales de Personal ni sobre ejecución en PostgreSQL 17.6.
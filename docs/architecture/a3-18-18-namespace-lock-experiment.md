# A3.18.18 — Experimento de protección del namespace

**BLOCKED para acreditar la protección completa.** La ejecución manual en PostgreSQL 18.4 completó los 22 escenarios y confirmó tanto la carrera como la protección de los locks ensayados frente al DDL específico de cada caso. El ensayo no acredita una protección integral con el rol de conexión de Supabase. Categories y Both continúan bloqueados.

## Preflight

Se verificaron `DESKTOP-K0ISP59`, el checkout `C:/Users/user/Documents/Altscore/housemate-ai`, `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Se preservaron las doce rutas históricas y el resto de cambios previos. Se revisaron A3.18.17, FINDING-020, el SQL, los guards, el ejecutor y el harness desechable. Se añadieron un worker y el modo local `-NamespaceProbe` del supervisor, además de este informe y la anotación de FINDING-020. No se cambió el ejecutor selectivo ni el SQL.

| Componente preservado | SHA-256 |
| --- | --- |
| Ejecutor selectivo (Types y Categories) | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| Módulo SQL | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| SQL final de Types, UTF-8 LF, fijado por el módulo intacto | `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd` |

FINDING-019 permanece resuelto.

## Hipótesis, orden y alcance

Se comparan tres configuraciones experimentales. Se prueban `SHARE ROW EXCLUSIVE` sobre las cuatro tablas mediante nombres literales `ONLY public.…`, `SHARE` sobre `pg_namespace` con o sin esos locks, y un conjunto amplio `SHARE` sobre `pg_namespace`, `pg_class`, `pg_attribute`, `pg_constraint`, `pg_index`, `pg_inherits`, `pg_collation` y `pg_database`. Son locks de relación sobre OID resueltos por PostgreSQL. El harness registra las identidades y los locks de las sesiones para distinguirlas del texto SQL. El conjunto amplio se usa para medir interferencia y no se propone para el ejecutor.

La hipótesis es que `SHARE` sobre `pg_namespace` entra en conflicto con el `ROW EXCLUSIVE` que necesita un renombrado de esquema, y que los locks de las tablas protegen sus identidades y contratos directos. La matriz de PostgreSQL predice que `SHARE ROW EXCLUSIVE` cubre `SHARE UPDATE EXCLUSIVE` de los índices concurrentes y de cambios de topología, además de `SHARE` de la creación de índices normal. Acumular locks de catálogos puede impedir DDL de otras tablas y esquemas. `pg_database` es compartido y su inclusión puede afectar otras bases del clúster. [Matriz de locks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-TABLES) · [Implementación de rename de esquema](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/schemacmds.c) · [DDL de tablas](https://www.postgresql.org/docs/18/sql-altertable.html)

El motor excluye `BEGIN`, `SET` y `LOCK` de las sentencias que requieren snapshot. El escenario de DDL previo inicia el lector con `BEGIN`, deja que espere por `pg_namespace`, confirma el DDL desde la segunda sesión y recién entonces lee el catálogo. La sesión observadora obtiene los PID antes de la transacción y consulta `pg_blocking_pids()` y `pg_locks`; el lector no ejecuta ningún SELECT durante la adquisición. El primer SELECT de inventario debe ver los OID posteriores al DDL previo. El ejecutor actual realiza una guarda de sesión por SELECT antes de leer el contrato y requeriría otro orden si la hipótesis se confirma. [Snapshot de sentencias utility en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/tcop/pquery.c) · [Repeatable Read](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-REPEATABLE-READ)

## Escenarios y resultados observados

La implementación usa barreras mediante transacciones y confirmaciones explícitas de espera. El observer registra locks concedidos y pendientes, y solo prosigue cuando el PID contendiente está bloqueado por el PID esperado. Hay deadlines, `statement_timeout` y un caso con `lock_timeout`. La salida `NAMESPACE_EVIDENCE` incluye los locks observados, el snapshot y los OID o el código de fallo según el caso. La lectura busca dos filas de prueba distinguibles por valor y `tableoid`. Se miden milisegundos de la transacción lectora en los casos de contención posterior. Ninguna fila es dato de negocio.

| Escenario | Hipótesis que comprueba el worker | Resultado observado |
| --- | --- | --- |
| Rename iniciado antes de los locks | Adquirir el lock antes del primer SELECT permite observar el DDL previo. | El `ShareLock` de `pg_namespace` esperó al `RowExclusiveLock`. Tras commit, el primer snapshot `756:756:` vio namespace 16422 y tabla 16423. Se omitió la lectura. |
| Rename de `public` después de validar, solo locks de tabla | El DDL puede confirmar y cambiar la resolución. | Se validó OID 16385, pero el SELECT leyó OID 16413 en el nuevo namespace 16412. Ambos SELECT de catálogo vieron la identidad anterior bajo snapshot `757:757:`. |
| Rename después de validar, con lock de namespace | El DDL espera hasta rollback. | `RowExclusiveLock` pendiente en `pg_namespace`; la lectura conservó namespace 2200 y OID 16385. |
| Create y drop de esquema ajeno | El catálogo de namespace es común a esos esquemas. | Ambos esperaron `RowExclusiveLock` en `pg_namespace`. |
| Cambio de columna, UNIQUE, rename y drop de tabla objetivo | Los locks de tabla impiden el DDL. | Las cuatro operaciones esperaron `AccessExclusiveLock`; el lector conservó OID 16385. |
| Create y drop de índice concurrente | Los locks de tabla impiden el comienzo del DDL concurrente. | Ambos esperaron `ShareUpdateExclusiveLock` en la tabla y completaron tras rollback del lector. |
| Agregar relación heredada | Se observa espera sobre el padre objetivo. | El DDL obtuvo `AccessExclusiveLock` sobre el hijo y esperó `ShareUpdateExclusiveLock` sobre el padre. |
| DDL ajeno con protección estrecha | Un cambio de columna fuera de las tablas objetivo puede confirmar. | El DDL ajeno confirmó antes de la lectura y el lector conservó OID 16385. Este fue el caso de control con ambos tipos de lock combinados. |
| Cambios de tablas ajenas y attach de partición | Los locks amplios pueden afectar DDL fuera del alcance. | El cambio de columna en cada esquema esperó en `pg_attribute`. El attach esperó en `pg_inherits`. |
| Crear collation | El conjunto amplio puede bloquear DDL de colaciones. | `ShareRowExclusiveLock` pendiente en `pg_collation`. No se ensayaron cambios de proveedor o versión. |
| Reemplazo entre resolución y bloqueo | La resolución por nombre puede cambiar después de fijar el snapshot. | El catálogo de la sesión lectora conservó OID 16385, pero el lock por nombre y la lectura apuntaron a OID 16437 tras commit. |
| Timeout y cancelación con locks parciales | Debe abortarse la transacción en ambos casos. | Se observaron `55P03` y `57014`. La lectura se rechazó con transacción abortada y el rollback dejó cero locks observados. |
| Permiso y cierre | El catálogo requiere privilegios y los locks se liberan al cerrar. | El rol ordinario obtuvo `42501` para catalog SHARE. La desconexión liberó todos los locks observados. |

Los tramos lectores con DDL bloqueado duraron entre 3 y 10 ms con fixtures mínimos. El ensayo no mide duración con datos de Categories. Los casos de DDL objetivo y de rename de esquema aislaron sus mecanismos respectivos. La prueba combinada se hizo con DDL ajeno como control. Aún falta ensayar el conjunto en el flujo completo y verificar la autorización sobre el catálogo. El resultado demuestra la protección local frente a los conflictos específicos, pero los locks amplios introducen contención fuera del alcance y el lock estrecho sobre `pg_namespace` también bloquea operaciones de esquema ajenas.

El ensayo de columnas, UNIQUE, índices y topología usa fixtures mínimos. Se requiere evidencia adicional para variantes no ensayadas de tipos, FK, detach, collation y dependencias compartidas. Un resultado favorable con el rol propietario local no acredita al rol de conexión observado en Supabase. PostgreSQL exige privilegios específicos para `SHARE` y modos superiores; el acceso SELECT al catálogo no los concede. El orden catálogo → tablas puede competir con DDL que ya tomó un lock de tabla y necesita escribir el catálogo. Los deadlines contienen la espera en el experimento. Una integración necesitaría un orden explícito y fallo cerrado, sin retries ni degradación. No se usa advisory lock como barrera. [Permisos de LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [Colaciones](https://www.postgresql.org/docs/18/sql-altercollation.html)

## Ejecución manual local

Codex recibió EPERM antes de cargar el worker. La ejecución manual comunicada por el usuario confirmó `NAMESPACE_POSTGRES_VERSION 18.4`, `NAMESPACE_EXPERIMENT_COMPLETE` y `A31818_NAMESPACE_EXIT=0`, con cero procesos activos y `CONTINUITY_CLEANUP job_empty=true root_removed=true`. PostgreSQL 17.6 no se probó. El supervisor elimina variables de conexión en el proceso hijo para este probe.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-namespace-lock.cjs
if ($LASTEXITCODE -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -NamespaceProbe
"A31818_NAMESPACE_EXIT=$LASTEXITCODE"
```

Conservar `NAMESPACE_POSTGRES_VERSION`, las líneas `NAMESPACE_EVIDENCE`, `NAMESPACE_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP` y el código final. Si falla, el primer error y el estado de limpieza permiten localizar la expectativa refutada o la limitación del entorno. Si los escenarios pasan, aún debe evaluarse la cobertura y viabilidad antes de integrar protección alguna. **FINDING-020 sigue abierto.** No hubo conexiones a Supabase, SQL remoto, despliegues, stage, commit ni push.

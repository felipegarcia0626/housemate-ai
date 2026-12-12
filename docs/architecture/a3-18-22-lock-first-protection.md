# A3.18.22 — Protección mediante locks antes de validar Categories

**Veredicto · `BLOCKED`.** La corrida corregida en PostgreSQL local 18.4 completó 51 casos de matriz, además de los controles de snapshot, permisos y limpieza. Acreditó el orden lock-first y el bloqueo del DDL incompatible durante `FETCH`. Con locks de tabla solos, el cambio de `public` pudo redirigir el cursor y ciertos cambios con OID estable pudieron confirmar. Los locks adicionales de catálogo también bloquearon DDL ajeno. Sigue sin acreditarse una combinación mínima apta para el rol real.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. El working tree conserva cinco modificaciones y siete rutas históricas sin seguimiento, los informes previos y el registro de hallazgos. El inventario de esas doce rutas consta en [A3.18.10](a3-18-10-remote-readonly-scope.md).

El nuevo worker reutiliza el fixture, el inventario de catálogo y la matriz de A3.18.21. El único cambio al worker anterior exporta esos elementos y conserva su entrada directa. Se añadió `-LockFirstProbe` al supervisor local y una anotación a FINDING-020. No se modifica el ejecutor selectivo ni su SQL.

| Archivo preservado | SHA-256 |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| `scripts/postgres-signature-comparator.cjs` | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| Informe A3.18.18 | `bdf4eeabd44d7144d5713b591de57aab4061d456b86375bf55416e5fb40194eb` |
| Informe A3.18.19 | `e7c615cd22a448ce04ef40825ce794758ebd8d8fd74e71cc4cda7cf6e5ba69c3` |
| Informe A3.18.20 | `695d16f97f9eae651d89f35d84940386e31ff3250e6ecfadad370675284ba89c` |
| Informe A3.18.21 | `b9bc539debee30d0be3bdb1b57b723c16139f33c8ea76ad955e1919e47de2909` |

## Orden y prueba del snapshot

La documentación de PostgreSQL indica que en `REPEATABLE READ` un `LOCK TABLE` previo al primer acceso que requiere snapshot puede esperar una transacción anterior sin congelar la vista de datos. El código de 18.4 excluye explícitamente `BEGIN`, `LOCK`, `SET` y `SHOW` de las sentencias utility que establecen un snapshot. `GetTransactionSnapshot` fija el primer snapshot del modo transaccional. El horizonte de `pg_stat_activity.backend_xmin` es una observación auxiliar. El ensayo también compara la visibilidad del XID del DDL y los resultados del guard. [LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [Aislamiento](https://www.postgresql.org/docs/18/transaction-iso.html) · [Código de sentencias utility](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/tcop/pquery.c#L1617) · [Código de snapshots](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/utils/time/snapmgr.c) · [pg_stat_activity](https://www.postgresql.org/docs/18/monitoring-stats.html).

| Variante | Secuencia preparada | Aserción o dato a comprobar |
| --- | --- | --- |
| Commit previo | DDL obtiene XID, elimina el UNIQUE requerido y confirma. El lector inicia, usa únicamente sentencias utility, adquiere los locks y toma su primer snapshot observable. | Horizonte nulo antes del primer SELECT, XID visible y rechazo por `UNIQUE_CONTRACT_MISMATCH` con OID de tabla estable. |
| DDL en curso | La sesión DDL elimina UNIQUE y mantiene abierta la transacción. El lector toma un primer lock sobre otra tabla, luego espera en la lista restante. El observador registra el horizonte durante la espera, confirma el bloqueo y autoriza el commit del DDL. | El primer snapshot de validación ve el XID confirmado y el guard rechaza el contrato ya cambiado. Se conserva el valor de `backend_xmin` durante la espera como observación auxiliar. |
| Control con snapshot temprano | Se asigna el XID del DDL, el lector toma snapshot y aprueba el guard, luego el DDL elimina UNIQUE y confirma. El lector toma los mismos locks y repite el guard. | El horizonte ya existe antes de los locks. El XID sigue invisible al snapshot del lector y el guard aún aprueba. El observador fresco rechaza. Los locks tardíos no refrescan la validación. |
| Después de locks, guard o `DECLARE` | El lector toma locks, registra el primer snapshot y valida. El observador sincroniza el DDL en cada frontera. | Para el UNIQUE requerido, se exige la espera hasta el rollback. Se conserva evidencia del catálogo durante la espera y después de la confirmación del DDL. |
| Durante `FETCH` | Se usa una envoltura local de la consulta completa con un CTE materializado que espera un advisory lock retenido por el observador. Se comprueba que el lector está esperando durante `FETCH`, se inicia el DDL, se confirma su espera y se abre la barrera. | `FETCH` finaliza antes del rollback y el DDL sigue esperando en ese punto. La barrera se usa solo para delimitar la fase de la prueba. El conflicto contra DDL lo producen los locks de tabla. |

El [worker](../../tests/personal-lock-first.cjs) registra PID, inicio de transacción, horizonte, XID, VXID, locks concedidos y pendientes, contrato de catálogo por OID y motivo del guard. El observador toma el inventario sin descompilar expresiones mientras hay DDL pendiente, conforme a la corrección de A3.18.21. El SELECT de prueba de otro lector se ejecuta tras los locks y antes de iniciar DDL competidor. Un `ACCESS EXCLUSIVE` ya en cola puede afectar a lectores posteriores. [Evidencia de A3.18.21](a3-18-21-production-category-protection.md).

## Matriz de locks y dependencias

Las filas resumen conflictos esperados y observaciones históricas atribuibles al DDL indicado. El nuevo worker emite el resultado por caso, incluye los OID y campos del contrato antes y después, y controla cambios parciales durante operaciones concurrentes. **La columna de evidencia previa no sustituye la corrida de A3.18.22.**

| DDL | Locks y contrato | Evidencia previa o comprobación pendiente |
| --- | --- | --- |
| `DROP NOT NULL`, tipos, typmod, columna con nueva collation, defaults, añadir/quitar/renombrar columna | Las variantes preparadas solicitan `ACCESS EXCLUSIVE`, incompatible con todos los modos comparados. Pueden conservar el OID. Defaults y columnas auxiliares quedan fuera del guard actual. | A3.18.21 observó el cambio de nulabilidad antes de `DECLARE` invisible al guard antiguo, y la espera del cambio de collation de columna con cursor abierto. |
| UNIQUE, PRIMARY KEY, CHECK y FOREIGN KEY | UNIQUE y PK pueden quitarse o recrearse conservando el OID de tabla. Añadir FK usa `SHARE ROW EXCLUSIVE` en las relaciones afectadas. Eliminar constraints y otros subcomandos tienen su propio modo. | A3.18.21 confirmó la carrera para UNIQUE y el bloqueo de una FK adicional con `SHARE ROW EXCLUSIVE`. Se ensayan PK, CHECK, defaults y la comparación de modos para añadir FK. |
| Índices normales y concurrentes | Crear normal solicita `SHARE`, quitar normal `ACCESS EXCLUSIVE`. Los concurrentes solicitan `SHARE UPDATE EXCLUSIVE` y pueden esperar VXID tras modificar el estado del índice. El OID de tabla no cambia. | A3.18.21 observó la espera inicial de ambos concurrentes con `SHARE ROW EXCLUSIVE`. Se vuelve a medir con locks previos a snapshot y se registran flags de índice. |
| Particiones y herencia | Attach usa `SHARE UPDATE EXCLUSIVE` en el padre y `ACCESS EXCLUSIVE` en la partición. Detach normal usa `ACCESS EXCLUSIVE` en el padre. Añadir herencia puede esperar `SHARE UPDATE EXCLUSIVE` en el padre. | A3.18.21 observó bloqueo de herencia. El fixture particionado es auxiliar y se bloquea por separado del guard. El guard rechaza topología particionada o heredada para las cuatro relaciones reales. |
| Dominio, enum y collation auxiliares | Operan sobre catálogos u objetos con locks propios. Los cambios pueden conservar el OID tanto de la tabla como de su dependencia. El guard no usa esas columnas auxiliares. | A3.18.21 observó commits con locks fuertes de tabla y esperas puntuales en `pg_type`, `pg_constraint`, `pg_enum` y `pg_collation` al bloquear esos catálogos. Se contrasta `pg_enum` con DDL ajeno. El fixture de collation `C` no acredita un cambio efectivo de versión de proveedor. |
| Rename y sustitución de tabla o de `public` | Los locks de tabla frenan rename y drop de la tabla original. Tras cambiar la asociación del nombre de esquema, una consulta nueva puede resolver otros OID. `SHARE` de `pg_namespace` se opone al `RowExclusiveLock` del rename. | A3.18.19–21 acreditaron el hueco de namespace y la espera con catálogo. El nuevo control declara el cursor después del cambio contra cuatro tablas alternativas, exige detectar los OID distintos y aborta antes de `FETCH` con deltas cero. |
| ACL, propietario y RLS | El cambio de ACL puede confirmar con OID estable y un cursor ya abierto. Las variantes de propietario y habilitación de RLS previamente observaron espera de `ACCESS EXCLUSIVE`. | A3.18.21 observó que `REVOKE SELECT` confirmó y el cursor existente conservó su resultado. La prueba con lock-first vuelve a ejecutar el caso bajo un rol local con `SELECT` y `MAINTAIN`. |

[Locking](https://www.postgresql.org/docs/18/explicit-locking.html) · [ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) · [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html) · [DROP INDEX](https://www.postgresql.org/docs/18/sql-dropindex.html) · [Experimento de namespace](a3-18-18-namespace-lock-experiment.md) · [Prueba de cursor](a3-18-20-cursor-oid-verification.md).

## Lectura, contención y permisos

El worker utiliza el guard y la consulta completa de Categories con UUID y semillas sintéticos. Tras aprobar el guard, `DECLARE` emite el diagnóstico de A3.18.20 y el worker compara el conjunto de OID del plan. Ante discrepancia aborta antes de `FETCH`. Conserva contadores transaccionales del lector por OID y exige deltas nulos desde justo antes de `DECLARE` hasta la verificación. Las lecturas positivas verifican el conjunto escaneado y el incremento de tuplas. El plan completo queda en memoria del worker y también puede alcanzar el registro del servidor desechable. No forma parte de los datos impresos como evidencia. [Alcance de debug_print_plan](a3-18-20-cursor-oid-verification.md).

`SHARE ROW EXCLUSIVE` fue la referencia de A3.18.21. El worker compara `ACCESS SHARE`, `SHARE` y `SHARE UPDATE EXCLUSIVE` en un caso de FK y registra locks por fase. En los modos fuertes, toma también `ACCESS SHARE` antes de lanzar el DDL de prueba para que un guard posterior no deba solicitar ese modo por primera vez detrás de DDL ya en cola. Ese lock adicional está incluido en la secuencia bajo prueba, sin atribuirle protección contra dependencias. Los niveles `SHARE` y `SHARE ROW EXCLUSIVE` bloquean DML ordinario. `SHARE UPDATE EXCLUSIVE` es compatible con `ROW EXCLUSIVE` y entra en conflicto con varios DDL y mantenimiento, sin demostrar por sí solo cobertura completa. [Matriz de conflictos](https://www.postgresql.org/docs/18/explicit-locking.html).

Con `pg_namespace`, el DDL ajeno de creación de esquema puede esperar. Con `pg_enum`, también puede esperar un cambio de enum ajeno. La variante estrecha deja que un `ALTER TABLE` ajeno confirme, según A3.18.21. La matriz contrasta esos tres casos y registra la duración de la transacción lectora con fixtures. No hay una medición nueva de latencia. La prueba de orden inverso establece la espera catálogo ↔ tabla potencial y usa `NOWAIT` para obtener `55P03` sin depender del detector de deadlocks. Controles separados comprueban `lock_timeout`, cancelación observada con `pg_cancel_backend` y rollback. El supervisor comprueba desconexión y cero procesos residuales.

El rol de prueba ejercita `SELECT` solo y `SELECT` con `MAINTAIN` concedido únicamente en las tablas sintéticas. PostgreSQL 18 enumera `MAINTAIN`, `UPDATE`, `DELETE` o `TRUNCATE` como privilegios suficientes para modos fuertes. El requisito aplica por cada tabla o catálogo bloqueado. A3.18.21 confirmó `42501` para el rol ordinario tanto con `SHARE ROW EXCLUSIVE` en tablas como con `SHARE` en `pg_namespace`. El nombre histórico del rol real no prueba que posea permisos sobre esos catálogos. Conceder privilegios adicionales en catálogos excedería el alcance. No se ha acreditado un conjunto mínimo ni su viabilidad. [Permisos de LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [Identidad histórica de la conexión](a3-18-1-read-only-access-investigation.md).

## Resultados y reproducción

**Observado anteriormente en 18.4.** A3.18.18 registró el caso de lock de catálogo adquirido antes del snapshot tras esperar un DDL previo, además de un reemplazo por nombre que el snapshot viejo no mostró. A3.18.20 verificó OID del portal y ausencia de lectura al abortar. A3.18.21 registró que `DROP NOT NULL` y `DROP UNIQUE` ocurrieron entre guard y `DECLARE`, sin cambio de OID y con el guard antiguo aprobando. También confirmó contención ajena y rechazos de permisos. [A3.18.18](a3-18-18-namespace-lock-experiment.md) · [A3.18.20](a3-18-20-cursor-oid-verification.md) · [A3.18.21](a3-18-21-production-category-protection.md).

**Primera corrida A3.18.22.** Codex recibió `EPERM` antes de iniciar el clúster. La ejecución manual pasó la comprobación de sintaxis y confirmó `42501` para los locks fuertes con el rol que solo tenía `SELECT`. Con `MAINTAIN` en las tablas sintéticas, el mismo rol adquirió los locks de relación.

- **DDL confirmado antes de los locks.** El lector `16916` adquirió los cuatro locks de relación con VXID `1/15` y horizonte nulo. El snapshot `759:759:` vio el XID `758`. El guard devolvió `UNIQUE_CONTRACT_MISMATCH` y el OID de `tb_expenses` permaneció en `16522`.
- **DDL todavía en curso.** Se confirmó que el lector esperaba el lock. Durante esa espera, el horizonte fue `760` y la aserción de la versión inicial exigía `null`. La prueba se detuvo antes de autorizar el commit del DDL, por lo que no observó la visibilidad posterior. La salida fue `1` y el supervisor confirmó la limpieza.

`backend_xmin` también puede reflejar un snapshot de catálogo que el backend adquiere al resolver nombres. El motor registra ese snapshot por separado y puede descartarlo al volver a esperar instrucciones del cliente. Por ello, un horizonte no nulo durante `LOCK` no demuestra que se haya fijado el snapshot que usará el guard en `REPEATABLE READ`. La corrección registra el horizonte sin usarlo como condición de aprobación durante la espera, permite que confirme el DDL y comprueba la visibilidad del XID en el snapshot de validación. El control con SELECT temprano exige además que el snapshot conservado coincida con el original. [Gestión de snapshots de catálogo en PostgreSQL 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/utils/time/snapmgr.c#L359).

### Corrida manual corregida

Se verificó el archivo temporal completo. El lector fue el PID `3452`, la sesión DDL el PID `11424` y el observador el PID `6756`. El comando reportó `A31822_SYNTAX_EXIT=0`, `LOCK_FIRST_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31822_LOCK_FIRST_EXIT=0`. El control final registró cero locks de las sesiones experimentales.

| Variante | Snapshot y contrato observados |
| --- | --- |
| DDL confirmado antes de los locks | Horizonte nulo tras los locks. El snapshot `759:759:` vio el XID `758` y el guard devolvió `UNIQUE_CONTRACT_MISMATCH` para `tb_expenses`, OID `16522`. |
| DDL iniciado antes de los locks | El lector esperó `ShareRowExclusiveLock` sobre `16620`; el horizonte durante la espera fue `760`. Tras el commit del DDL y la adquisición, el horizonte volvió a nulo. El snapshot `761:761:` vio el XID `760` y el guard rechazó el UNIQUE eliminado. |
| SELECT temprano | El snapshot `762:762:` conservó su horizonte incluso tras tomar los locks. El XID `762` siguió invisible al lector, que aprobó el guard. El observador fresco rechazó el UNIQUE eliminado de `tb_expenses`, OID `16718`. |

`DROP UNIQUE` esperó `AccessExclusiveLock` al iniciarse después de los locks, después del guard, después de `DECLARE` y durante `FETCH`. En el último caso esperó por `tb_expenses` (`20876`) mientras el lector estaba detenido en la barrera del ensayo. Al liberar la barrera, `FETCH` devolvió `directCount=1` y los deltas de scans y tuplas se limitaron a los cuatro OID vinculados `20855,20876,20890,20907`. El DDL siguió esperando hasta el rollback y después completó con OID de tabla estable. Los casos de inicio después de los locks y después del guard también devolvieron `directCount=1` antes del rollback.

| Comparación | Resultado observado |
| --- | --- |
| DDL de tablas bajo `SRX` y `AS` | Esperaron los cambios de columna, tipo, typmod, nulabilidad, defaults, CHECK, PK y UNIQUE ensayados, la modificación y eliminación de FK, rename y sustitución de tabla, cambio de propietario y habilitación de RLS. Crear índice normal esperó `ShareLock`. Los dos índices concurrentes, herencia y attach de partición esperaron `ShareUpdateExclusiveLock`. Detach esperó `AccessExclusiveLock`. |
| Añadir FK | El DDL esperó `ShareRowExclusiveLock` con `SRX`, `SHARE` o `SHARE UPDATE EXCLUSIVE` del lector. Con solo `ACCESS SHARE` confirmó durante la transacción lectora. Esta comparación cubre la FK ensayada. |
| Cambios con OID estable que pasaron con locks fuertes | Confirmaron cambios de opciones de un índice auxiliar, rename de collation auxiliar, default y check del dominio auxiliar, cambio de enum auxiliar y `REVOKE SELECT`. En los fixtures respectivos el cursor devolvió `directCount=1`. Refrescar la versión de la collation `C` no produjo un cambio observable de versión. |
| Cambio de `public` antes de `DECLARE` | Los locks de tabla permitieron confirmar la sustitución de nombre. El guard había validado `21265,21286,21300,21317`; `DECLARE` se vinculó a `21346,21354,21359,21364`. El diagnóstico local detectó la diferencia y el ensayo abortó antes de `FETCH`, con deltas cero. |
| Locks de catálogo | `SHARE` de `pg_namespace` (`2615`) bloqueó el reemplazo del nombre de esquema y un `CREATE SCHEMA` ajeno. Un `ALTER TABLE` ajeno confirmó. `SHARE` de `pg_enum` (`3501`) bloqueó cambios de enum tanto objetivo como ajeno. |
| Permisos, lectores y recuperación | El rol con solo `SELECT` recibió `42501` para locks fuertes de tablas y de catálogo. `MAINTAIN` en las tablas sintéticas habilitó `SRX` sobre esas tablas. El lector paralelo con SELECT pudo leer en los 51 casos antes de encolar DDL. El timeout y el orden inverso con `NOWAIT` devolvieron `55P03`; la cancelación devolvió `57014`. |

Los tiempos lectores de los casos de matriz visibles en el log abarcaron 46–86 ms con fixtures. Incluyen el guard, el diagnóstico y la coordinación del ensayo. Queda sin medir el efecto con datos y carga de producción. PostgreSQL 17.6 quedó sin ensayar. FINDING-020 sigue abierto y `Categories` y `Both` permanecen bloqueados. No hubo conexión a Supabase ni operaciones remotas.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-lock-first.cjs
$syntaxExit = $LASTEXITCODE
"A31822_SYNTAX_EXIT=$syntaxExit"
if ($syntaxExit -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
$probeLog = Join-Path ([IO.Path]::GetTempPath()) ('A31822-' + [Guid]::NewGuid().ToString('N') + '.log')
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -LockFirstProbe *> $probeLog
$probeExit = $LASTEXITCODE
"A31822_LOCK_FIRST_EXIT=$probeExit" | Add-Content -LiteralPath $probeLog
"A31822_LOG=$probeLog"
Select-String -LiteralPath $probeLog -Pattern '^LOCK_FIRST_EXPERIMENT_COMPLETE$', '^CONTINUITY_CLEANUP ', '^A31822_LOCK_FIRST_EXIT=' |
  ForEach-Object { $_.Line }
if ($probeExit -ne 0) { Get-Content -LiteralPath $probeLog -Tail 12 }
```

Los marcadores esperados son `LOCK_FIRST_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31822_LOCK_FIRST_EXIT=0`. Ese código acredita la corrida de la matriz, incluidas las limitaciones observadas, y requiere interpretar los registros `LOCK_FIRST_EVIDENCE` para concluir por mecanismo.

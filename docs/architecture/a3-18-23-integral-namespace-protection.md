# A3.18.23 — Protección integral del namespace de Categories

**Veredicto · `BLOCKED`.** La corrida integrada completó 13 casos de matriz y los controles de snapshot, permisos, contención y limpieza en PostgreSQL local 18.4. La secuencia protegió los OID validados durante las lecturas ensayadas. El lock de catálogo también encoló DDL ajeno y la primera creación de una tabla temporal. Su aceptabilidad bajo carga y los permisos efectivos del rol de conexión en el entorno objetivo siguen sin acreditarse.

## Preflight y alcance

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. El working tree contenía las cinco modificaciones y siete archivos sin seguimiento del inventario histórico, el registro de hallazgos y los experimentos anteriores. Se preservaron las doce rutas de [A3.18.10](a3-18-10-remote-readonly-scope.md).

El alcance consta de un worker de prueba, el selector `-IntegralNamespaceProbe` del supervisor, este informe y una anotación de FINDING-020. El worker reutiliza el fixture y el inventario por OID de A3.18.21. Las siguientes huellas SHA-256 se comprobaron antes de editar.

| Archivo preservado | SHA-256 |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| `scripts/postgres-signature-comparator.cjs` | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| A3.18.18 | `bdf4eeabd44d7144d5713b591de57aab4061d456b86375bf55416e5fb40194eb` |
| A3.18.19 | `e7c615cd22a448ce04ef40825ce794758ebd8d8fd74e71cc4cda7cf6e5ba69c3` |
| A3.18.20 | `695d16f97f9eae651d89f35d84940386e31ff3250e6ecfadad370675284ba89c` |
| A3.18.21 | `b9bc539debee30d0be3bdb1b57b723c16139f33c8ea76ad955e1919e47de2909` |
| A3.18.22 | `283d2402f8143eaf002bcc0edfbf9096857605a40fc45f17f05b3300f78feb06` |

## Secuencia integrada

El [worker local](../../tests/personal-integral-namespace.cjs) usa el guard y el SELECT agregado completo con fixtures sintéticos. La cronología prepara la siguiente secuencia:

1. El lector inicia `REPEATABLE READ READ ONLY` y establece `lock_timeout`. Solicita `SHARE` sobre `pg_catalog.pg_namespace` y después `SHARE ROW EXCLUSIVE` y `ACCESS SHARE` sobre las cuatro tablas en orden fijo. Se retiene `ACCESS SHARE` para evitar solicitarlo por primera vez detrás de un DDL ya en cola durante inspecciones posteriores.
2. Un observador independiente comprueba PID, horizonte, locks concedidos y orden temporal. El primer SELECT del lector toma el snapshot que usará el guard. A3.18.22 verificó que `LOCK` puede publicar temporalmente un horizonte de catálogo mientras espera. Por eso el control de DDL previo confirma su XID mientras el lector espera el lock y luego usa `pg_visible_in_snapshot` como evidencia adicional.
3. El lector toma el inventario por OID y ejecuta el guard. Reconoce los OID del `PlannedStmt` emitido por `DECLARE` mediante el diagnóstico sintético de A3.18.20. Cualquier discrepancia detiene el ensayo antes de `FETCH`. El diagnóstico se desactiva inmediatamente y el plan completo puede llegar a los logs del clúster desechable.
4. Otra sesión inicia el DDL. El observador comprueba espera por PID y lock pendiente, o finalización, y captura el contrato vivo sin descompilar expresiones. El lector ejecuta `FETCH ALL` y verifica deltas de scans y tuplas por OID. `CLOSE` debe dejar `SHARE` concedido. El DDL que estaba esperando no puede haber finalizado en ese punto.
5. El lector revierte. El observador registra contrato y guard fresco, OID desaparecidos o sustitutos, finalización del DDL y ausencia de locks residuales. El supervisor comprueba desconexión, clúster eliminado y cero procesos residuales.

[Snapshot y LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [Control experimental A3.18.22](a3-18-22-lock-first-protection.md) · [Diagnóstico de cursor A3.18.20](a3-18-20-cursor-oid-verification.md).

## Matriz y estado de la evidencia

La tabla inicial documenta el diseño y la evidencia previa. La sección de resultados registra la corrida integrada. La prueba coordinada usa `pg_blocking_pids` y `pg_locks` con plazos, sin pausas arbitrarias.

| Caso preparado | Conflicto esperado o evidencia previa |
| --- | --- |
| Rename del esquema antes de adquirir los locks, transacción aún abierta | Se usa rename de un esquema ajeno para retener `RowExclusiveLock` sobre `pg_namespace`. El lector espera `ShareLock`. Tras el commit, el snapshot de validación debe ver el XID y el guard original debe aprobar. |
| `ALTER SCHEMA public RENAME` con lector activo | `RowExclusiveLock` pendiente sobre `pg_namespace`, OID histórico `2615`. A3.18.18, A3.18.19 y A3.18.22 observaron el conflicto. El worker exige que la espera continúe después de `FETCH` y `CLOSE`. |
| Nuevo `public` y cuatro tablas homónimas | La transacción intenta renombrar el esquema original, crear `public` y crear las cuatro sustitutas. Debe esperar en el rename inicial. Tras rollback, se registra el nuevo namespace y sus OID, y el guard fresco evalúa el fixture sustituto. |
| Rename y sustitución de tabla original, eliminación de UNIQUE obligatorio | Se espera `AccessExclusiveLock` en la tabla afectada, incompatible con los locks retenidos. A3.18.22 observó esos conflictos con locks de tabla y verificó la lectura durante una espera por UNIQUE. |
| Crear, eliminar y renombrar esquemas ajenos | Las tres operaciones intentan escribir en `pg_namespace` y pueden quedar en espera aunque sus objetos estén fuera del alcance. A3.18.18 acreditó create/drop ajenos y A3.18.22 acreditó create ajeno. |
| Crear o alterar tabla en otro esquema ya existente | El guard y cursor de Categories deberían permanecer estables. A3.18.22 observó que un `ALTER TABLE` ajeno pudo confirmar. Crear tabla puede usar un lock de objeto sobre su esquema sin pedir el lock de catálogo que solicita un rename. |
| Primera tabla temporal de una sesión | El caso prueba el coste fuera de esquemas de aplicación. Crear por primera vez el namespace temporal puede esperar por el lock de catálogo. No se extrapola a una sesión con namespace temporal preexistente. |
| `CREATE SCHEMA` iniciado antes de adquirir los locks | En 18.4, `NamespaceCreate` suelta su lock de catálogo al terminar la inserción. El experimento comprueba si un esquema ajeno creado con anterioridad, aún sin confirmar, puede hacerse visible por commit durante la lectura protegida. El lock impide nuevas escrituras incompatibles mientras se mantiene, y su alcance sobre commits depende de qué locks retuvo el DDL. |
| Rename de collation y cambio de enum auxiliares | Son controles de alcance frente a dependencias independientes. Se espera que puedan confirmar con la combinación probada. A3.18.22 observó cambios auxiliares con OID estable. Las columnas auxiliares no participan en el guard ni en el SELECT real. |
| Tres escritores de esquemas ajenos a la vez | Tres sesiones solicitan `RowExclusiveLock` sobre el mismo catálogo para crear nombres distintos. El observador exige tres peticiones pendientes simultáneas y mide su espera hasta rollback. |
| Timeout, cancelación, orden inverso y desconexión | Se esperan `55P03` por timeout y por `NOWAIT`, `57014` por cancelación y liberación de locks por rollback y cierre de sesión. El DDL que espera debe completar tras desconectar al lector. |

[RenameSchema en PostgreSQL 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/schemacmds.c#L230) · [Creación del namespace](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/catalog/pg_namespace.c#L67) · [Resolución del namespace de creación](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/catalog/namespace.c#L683) · [Experimentos A3.18.18](a3-18-18-namespace-lock-experiment.md) · [Resultados A3.18.22](a3-18-22-lock-first-protection.md).

## Contención y orden alternativo

El efecto de `SHARE` sobre `pg_namespace` abarca operaciones sobre esquemas de la misma base de datos. Distintos jobs de migración o DDL y la creación inicial de namespaces temporales pueden esperar por el mismo catálogo. La nueva corrida registra el intervalo entre el acuse del lock y el acuse de rollback, la espera mínima desde la observación y la duración total de cada DDL. La prueba de cola mide acumulación real de tres peticiones en el fixture. A3.18.22 observó transacciones lectoras de 46–86 ms en su matriz sintética, que incluían instrumentación. Esas cifras no establecen un límite bajo carga, ni un objetivo aceptable para un despliegue.

Adquirir siempre catálogo → tablas ordena a los lectores cooperantes. El worker prepara dos inversiones con DDL: tabla retenida por el escritor que después solicita el catálogo, y catálogo retenido por el escritor que después solicita una tabla. En cada caso el lector identifica un lado de la espera y el segundo intento usa `NOWAIT` para fallar y revertir con `55P03`. Así se prueba la inversión sin depender de un ciclo real ni de la elección de víctima por el detector. Ninguno de los órdenes garantiza ausencia de conflicto con todos los escritores. Un plazo acotado y rollback previenen una espera indefinida, a costa de abortar la lectura.

Puede reducirse la ventana evitando trabajo externo entre lock y rollback. `CLOSE` no libera los locks de transacción. PostgreSQL carece de `UNLOCK TABLE`, y liberar locks mediante rollback de un savepoint introduce otra semántica transaccional que esta secuencia no acredita. Adelantar el guard, o separar lock y lectura en transacciones distintas, pierde la garantía del orden observado. [Locks y deadlocks](https://www.postgresql.org/docs/18/explicit-locking.html) · [Duración de LOCK](https://www.postgresql.org/docs/18/sql-lock.html).

## Permisos y alternativas por esquema

Los experimentos A3.18.18–22 adquirieron el lock de catálogo con el `postgres` del clúster local y observaron `42501` con el rol ordinario. A3.18.22 comprobó que `MAINTAIN` en las cuatro tablas sintéticas permite obtener los locks fuertes de relación. El nuevo ensayo registra `session_user`, `current_user`, superusuario, `BYPASSRLS`, dueño de `pg_namespace` y el privilegio efectivo `MAINTAIN`; después intenta la adquisición en la transacción read-only. La prueba del rol ordinario usa `SET ROLE`, con `SELECT` y luego `MAINTAIN` solo en las tablas del fixture.

Para `SHARE` se necesita privilegio efectivo suficiente **en el propio catálogo**. PostgreSQL 18 admite `MAINTAIN`, `UPDATE`, `DELETE` o `TRUNCATE` para locks fuertes. El propietario y el superusuario pueden tener ese acceso por sus respectivos privilegios efectivos. No se concedieron permisos sobre el catálogo en este incremento. La identidad histórica `postgres` del harness remoto no acredita ownership, superusuario ni estos privilegios. Un grant sobre catálogo tendría efectos más allá de la lectura y no se propone como requisito operativo. No se solicitaron ni usaron credenciales remotas. [Permisos de LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [Identidad histórica del harness](a3-18-1-read-only-access-investigation.md).

PostgreSQL documenta `LOCK TABLE` y no ofrece SQL soportado `LOCK SCHEMA`. En 18.4, `RenameSchema` abre el catálogo con `RowExclusiveLock` y actualiza su fila. Un lock de objeto como el que usa la resolución de ciertos objetos dentro del esquema no acredita conflicto con esa ruta de rename. El ensayo intenta `LOCK SCHEMA` y espera `42601`; el bloqueo de fila de catálogo con `FOR UPDATE` se rechaza en la transacción read-only. Los advisory locks no son adquiridos automáticamente por el DDL. No se identificó un mecanismo soportado que aísle el rename de `public` con los permisos y el modo de transacción requeridos. [LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [RenameSchema](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/schemacmds.c#L230) · [Transacciones read-only](https://www.postgresql.org/docs/18/sql-set-transaction.html).

## Resultados de la corrida integrada

El log completo confirma `A31823_SYNTAX_EXIT=0`, `INTEGRAL_NAMESPACE_EXPERIMENT_COMPLETE` y `A31823_INTEGRAL_EXIT=0`. El supervisor confirmó cero procesos activos y `CONTINUITY_CLEANUP job_empty=true root_removed=true`.

**Identidad y orden.** El lector PID `18040` esperó el lock de catálogo mientras estaba activo el XID `757`. Tras el commit, adquirió catálogo y tablas con `backend_xmin` nulo. El primer SELECT obtuvo el snapshot `758:758:`, hizo visible el XID `757` y estableció el horizonte `758`. El guard, el cursor y los deltas de lectura coincidieron en los OID `16403,16424,16438,16455`. Los 13 casos principales también verificaron los cuatro OID, deltas cero hasta `DECLARE` y lecturas solo en los OID validados. Los DDL pendientes siguieron esperando después de `FETCH` y `CLOSE`.

| Caso | Lock pendiente y resultado | Catálogo retenido / espera observada / DDL total |
| --- | --- | ---: |
| Rename de `public` | `RowExclusiveLock` en `2615`. Confirmó tras rollback. El guard fresco rechazó el nombre original ausente. | 45 / 17 / 19 ms |
| Nuevo `public` y cuatro sustitutas | Esperó en `2615`. Se leyeron `16699,16720,16734,16751`. Los sustitutos `16781,16789,16794,16799` aparecieron tras rollback. El guard fresco rechazó la PK ausente. | 34 / 8 / 15 ms |
| Rename y reemplazo de tabla | Esperaron `AccessExclusiveLock`. El reemplazo de `tb_categories` cambió `16919` a `17000` tras rollback. | 36 / 7 / 9 y 34 / 8 / 22 ms |
| Quitar UNIQUE requerido | Esperó `AccessExclusiveLock` en `17042`. El guard fresco detectó el cambio después de rollback con el mismo OID. | 35 / 8 / 12 ms |
| Crear, eliminar y renombrar esquema ajeno | Los tres esperaron `RowExclusiveLock` en `2615` y completaron tras rollback. | 33–43 / 7 / 9–12 ms |
| Crear y alterar tabla ajena | Ambas confirmaron mientras el lector retenía los locks. El guard y los OID de Categories permanecieron estables. | 33–34 / sin espera / 1 ms |
| Primera tabla temporal | Esperó `RowExclusiveLock` en `2615` y completó tras rollback. | 38 / 8 / 12 ms |
| Cambiar enum auxiliar y renombrar collation auxiliar | Ambos confirmaron durante la ventana con OID de tabla estable. El guard y el SELECT no usan esas columnas. | 32–38 / sin espera / 1 ms |

**Contención y límites.** La cola de prueba tuvo tres escritores de esquemas ajenos esperando simultáneamente. El lock de catálogo se mantuvo 41 ms, con esperas observadas de 5–7 ms y 12–14 ms de duración total por DDL. La espera observada mide desde el muestreo de `pg_locks` y es un límite inferior. En el control de creación previa, un esquema ajeno ya insertado en catálogo se hizo visible por commit durante la ventana protegida con OID `16582`. La lectura siguió limitada a los cuatro OID originales. Esto delimita la garantía del lock para DDL que ya soltó su modo incompatible. El timeout y ambas inversiones de orden con `NOWAIT` devolvieron `55P03`. La cancelación devolvió `57014`. Desconectar una sesión protegida liberó los locks y permitió completar el DDL pendiente.

**Permisos y alcance operativo.** `postgres` local era superusuario, tenía `BYPASSRLS`, era dueño de `pg_namespace` y tenía `MAINTAIN` efectivo. Adquirió `SHARE` dentro de la transacción read-only. El rol ordinario recibió `42501` para ambos locks fuertes. Con `MAINTAIN` en las tablas, adquirió los locks de tabla y volvió a recibir `42501` en el catálogo. `LOCK SCHEMA` devolvió `42601` y `FOR UPDATE` sobre la fila de catálogo devolvió `25006`. La muestra sintética mide contención local. Sigue pendiente justificar el impacto en el entorno objetivo y acreditar allí los privilegios del rol real.

## Ejecución manual local

Desde Codex, `node --check` devolvió `EPERM` en `lstat C:\Users\user`, salida 1, antes de iniciar el clúster. La corrida manual posterior completó el ensayo en 18.4. PostgreSQL 17.6 quedó sin ensayar. FINDING-020 permanece abierto y `Categories` y `Both` bloqueados.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-integral-namespace.cjs
$syntaxExit = $LASTEXITCODE
"A31823_SYNTAX_EXIT=$syntaxExit"
if ($syntaxExit -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
$probeLog = Join-Path ([IO.Path]::GetTempPath()) ('A31823-' + [Guid]::NewGuid().ToString('N') + '.log')
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -IntegralNamespaceProbe *> $probeLog
$probeExit = $LASTEXITCODE
"A31823_INTEGRAL_EXIT=$probeExit" | Add-Content -LiteralPath $probeLog
"A31823_LOG=$probeLog"
Select-String -LiteralPath $probeLog -Pattern '^INTEGRAL_NAMESPACE_EXPERIMENT_COMPLETE$', '^CONTINUITY_CLEANUP ', '^A31823_INTEGRAL_EXIT=' |
  ForEach-Object { $_.Line }
if ($probeExit -ne 0) { Get-Content -LiteralPath $probeLog -Tail 12 }
```

Los marcadores esperados son `INTEGRAL_NAMESPACE_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31823_INTEGRAL_EXIT=0`. El log completo conserva el JSON por caso. No hubo conexiones a Supabase, operaciones remotas, migraciones ni despliegues.

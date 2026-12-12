# A3.18.21 — Protección del contrato estructural de Categories

**Veredicto · `BLOCKED`.** La matriz corregida terminó en PostgreSQL local 18.4 con salida 0 y limpieza confirmada. El fragmento conservado demuestra que cambios del contrato pueden confirmar antes de `DECLARE` y preservar los OID. PostgreSQL 18.4 carece de una interfaz SQL documentada que entregue los OID del plan de un portal ya declarado. La protección estructural completa y los permisos del rol real siguen sin acreditarse.

## Preflight y alcance

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. El working tree contenía las doce rutas históricas, el registro de hallazgos modificado y los informes y harnesses previos. Las cinco rutas históricas modificadas y las siete sin seguimiento coinciden con el inventario de [A3.18.10](a3-18-10-remote-readonly-scope.md).

El alcance de edición fue este informe, el nuevo worker, un selector en el supervisor de pruebas y una anotación en FINDING-020.

| Archivo preservado | SHA-256 |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| `scripts/postgres-signature-comparator.cjs` | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| Informe A3.18.18 | `bdf4eeabd44d7144d5713b591de57aab4061d456b86375bf55416e5fb40194eb` |
| Informe A3.18.19 | `e7c615cd22a448ce04ef40825ce794758ebd8d8fd74e71cc4cda7cf6e5ba69c3` |
| Informe A3.18.20 | `695d16f97f9eae651d89f35d84940386e31ff3250e6ecfadad370675284ba89c` |

## Identidad de las lecturas

| Mecanismo | Qué se puede comprobar |
| --- | --- |
| `debug_print_plan` de `DECLARE` | El árbol emitido sale de la misma planificación que entrega el plan al portal. A3.18.20 capturó el aviso en el cliente y correlacionó los OID con los scans de `FETCH`. La serialización del árbol es interna y puede variar entre versiones. |
| `EXPLAIN (VERBOSE)` sobre el SELECT, `EXPLAIN DECLARE` o `EXPLAIN EXECUTE` | Planifican la sentencia indicada o inspeccionan la ejecución de un prepared statement. En A3.18.20 el plan independiente resolvió el nuevo `public` mientras el cursor siguió leyendo los OID originales. `ANALYZE` ejecuta la sentencia. |
| `pg_cursors`, `pg_prepared_statements`, `pg_stat_activity` | Exponen texto o metadatos de sesión, cursor y sentencia preparada. Carecen de un inventario del plan del portal. |
| Describe del protocolo, `FETCH 0`, `pg_locks` | Describe devuelve campos de salida, cuyos OID de procedencia pueden faltar para expresiones o agregados. `FETCH 0` atiende la posición del cursor. Los locks identifican recursos a nivel de backend/transacción. En A3.18.20 el lector llegó a tener locks de ambos conjuntos de tablas, con un solo conjunto en el portal. |
| `auto_explain`, `pg_stat_statements` | `auto_explain` registra planes alrededor de la ejecución y su instrumentación puede añadir coste. `pg_stat_statements` agrega estadísticas y textos normalizados. Ninguno proporciona una comprobación de OID del portal previa a la ejecución. |

[Código de DECLARE en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/portalcmds.c) · [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html) · [pg_cursors](https://www.postgresql.org/docs/18/view-pg-cursors.html) · [pg_prepared_statements](https://www.postgresql.org/docs/18/view-pg-prepared-statements.html) · [Protocolo](https://www.postgresql.org/docs/18/protocol-flow.html) · [auto_explain](https://www.postgresql.org/docs/18/auto-explain.html) · [A3.18.20](a3-18-20-cursor-oid-verification.md).

`debug_print_plan` es `PGC_USERSET` en 18.4. Un usuario ordinario puede activarlo con `SET` para la sesión o `SET LOCAL` para la transacción. Los valores por defecto de rol o base se aplican a las sesiones nuevas y requieren autoridad sobre el ámbito. La configuración de instancia puede afectar a numerosas sesiones. El árbol sale en el `DETAIL` de un mensaje `LOG`. Con `client_min_messages=log` puede llegar al cliente y los filtros de servidor se aplican por separado. Los destinos del servidor, según la configuración, incluyen stderr y archivos o colectores. Cambiar en la sesión el destino o umbral del servidor tiene otros requisitos de privilegios. Suprimir el aviso o ignorarlo en el cliente no protege las copias que ya llegaron a los logs. [Parámetros de registro](https://www.postgresql.org/docs/18/runtime-config-logging.html) · [Ámbitos de configuración](https://www.postgresql.org/docs/18/config-setting.html) · [Registro y contexto en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/utils/misc/guc_tables.c).

El plan puede contener nombres, estructura, expresiones, constantes y parámetros materializados en un plan personalizado. Serializarlo y enviarlo consume CPU, memoria, ancho de banda o E/S. A3.18.20 aisló el aviso en la conexión lectora con una sola llamada `DECLARE` en curso y exigió exactamente un plan. Correlacionar a posteriori logs de varias sesiones introduciría dependencia del PID, identificador de sesión, secuencia, buffering, rotación y retención. Pérdida, duplicación, truncamiento o retraso impiden usar ese canal como autorización de lectura. `SET LOCAL` revierte al terminar la transacción y se puede desactivar el diagnóstico inmediatamente. Ninguna de esas acciones borra los registros emitidos. Este incremento descarta el diagnóstico como control de producción y preserva su uso anterior con fixtures sintéticos.

## Matriz estructural

`AS` = `ACCESS SHARE` del cursor, `AX` = `ACCESS EXCLUSIVE`, `SUE` = `SHARE UPDATE EXCLUSIVE`, `SRX` = `SHARE ROW EXCLUSIVE`. La columna de locks sintetiza documentación y código del motor. Los casos marcados como observados provienen de los informes enlazados. Los demás son hipótesis de conflicto o de cobertura que el nuevo harness debe medir. El guard actual comprueba forma y topología de cuatro relaciones, columnas requeridas con tipo, typmod, nulabilidad y collation, claves y tres índices parciales específicos. El inventario extendido del ensayo agrega propiedades para evaluar límites.

| DDL | OID, locks y efecto en la lectura | Contrato y evidencia |
| --- | --- | --- |
| Añadir, quitar o renombrar columna | OID de tabla estable. `AX` para las variantes ensayadas. El cursor bloquea ese modo desde `DECLARE`. | Columna requerida ausente o renombrada afecta el guard fresco. Una columna extra no requerida puede pasar. A3.18.18 observó el bloqueo de añadir columna con `SRX`. |
| Cambiar tipo, typmod o collation de columna | OID de tabla estable incluso con reescritura física. `AX`. Cambia la interpretación posible de un SELECT que se vincule después. | El guard fresco comprueba tipo, typmod y collation de las columnas requeridas. El ensayo distingue una columna requerida y una auxiliar. |
| Nullability y default | OID estable. `AX` en los subcomandos seleccionados. Un default afecta escrituras posteriores, aunque no cambie el SELECT sobre filas existentes. | El guard comprueba nullability y omite defaults. El caso `DROP NOT NULL` entre guard y cursor contrasta snapshot viejo y guard fresco. |
| PK, UNIQUE y FK | OID de tabla estable. Eliminar UNIQUE requiere `AX`. Añadir FK solicita `SRX` en tabla referenciante y referenciada. El modo aplicable a modificar una FK depende del subcomando. `AS` y `SRX` son compatibles. | Un guard fresco rechaza una clave requerida ausente o una FK que ya no cumple su contrato. Añadir una constraint no requerida puede conservar el resultado del guard. A3.18.18 observó bloqueo para eliminar una constraint con `SRX`. |
| Crear, quitar y alterar índice | OID de tabla estable. Crear normal usa `SHARE` sobre tabla, quitar normal `AX`. Alterar opciones puede bloquear el índice con un modo diferente del que se observa en la tabla. | El guard considera tres índices específicos y su validez. Un cambio de opciones físicas en índice auxiliar puede pasar. Un plan nuevo puede elegir otro índice. |
| Crear y quitar índice concurrentemente | OID de tabla estable. `SUE` en la tabla y posibles esperas posteriores por transacciones o snapshots. `AS` permite que comience. Un índice puede cambiar de estado antes de que toda la operación termine. | A3.18.18 observó que `SRX` detuvo ambos comandos al solicitar `SUE`. La nueva matriz observará fases en `pg_index` con solo cursor. |
| Particiones y herencia | Añadir herencia requiere `SUE` en el padre y lock fuerte en el hijo de la prueba anterior. Attach solicita `SUE` en padre y `AX` en la partición. Detach normal solicita `AX` en padre. | La topología puede cambiar conservando OID. El guard rechaza particiones y herencia. El probe usa un cursor auxiliar sobre padre particionado para comprobar conflictos, sin tratar ese fixture como Categories válido. A3.18.18 observó la espera de herencia con `SRX`. |
| Collation y versión del proveedor | Una mutación del objeto puede conservar OID de tabla y collation. Su catálogo y la versión externa son dependencias separadas del lock de tabla. | El guard compara OID de collation de columnas e índices y queda fuera del alcance comparar la versión del proveedor. Renombrar y refrescar versión se ensayan por separado. El fixture `C` puede carecer de versión refrescable. |
| Dominios y enums | `ALTER DOMAIN` y `ALTER TYPE … ADD VALUE` operan sobre catálogos u objetos de tipo. Algunas variantes de dominio también necesitan locks de tablas dependientes. | Las columnas requeridas actuales usan tipos base concretos. Dominios y enums se prueban en columnas auxiliares para delimitar la protección de locks sin cambiar el contrato esperado. No se infiere que un cambio de enum afecte el SELECT actual. |
| Dependencias y referencias | Quitar la FK en la tabla hija puede conservar ambos OID. El conflicto se debe comprobar en todas las relaciones participantes. | La matriz captura `conrelid` y `confrelid` a través del inventario de claves salientes y entrantes. Una FK requerida ausente debe aparecer en un guard fresco. |
| Renombrar o sustituir tabla o esquema | Rename de tabla conserva OID y drop/create lo cambia. Rename de esquema conserva los OID de objetos originales y permite que un nombre vuelva a resolver a otro OID. | A3.18.19–20 observaron espera de rename de tabla con `AS`, y reemplazo de namespace que confirmó sin esperar por ese lock. El cursor preservó la resolución de `DECLARE`, incluyendo el caso en que quedó ligado a los OID sustitutos antes de validar su plan. |
| Propietario, ACL y RLS | OID estable. Cambio de owner y habilitar RLS se ensayan aparte de `REVOKE SELECT`. No se extrapola el lock de tabla de ALTER TABLE a una modificación de ACL. | El guard actual no compara esos atributos. El ensayo bajo un rol ordinario registra éxito, error o cambio de resultado en `FETCH`. |

[Matriz de locks](https://www.postgresql.org/docs/18/explicit-locking.html) · [ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html) · [ALTER COLLATION](https://www.postgresql.org/docs/18/sql-altercollation.html) · [ALTER DOMAIN](https://www.postgresql.org/docs/18/sql-alterdomain.html) · [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html) · [DROP INDEX](https://www.postgresql.org/docs/18/sql-dropindex.html) · [Evidencia A3.18.18](a3-18-18-namespace-lock-experiment.md) · [Evidencia A3.18.19](a3-18-19-oid-bound-category-reads.md).

## Experimento preparado y límites de interpretación

El [worker local](../../tests/personal-category-structure.cjs) contiene el DDL exacto, el SQL de inventario y las barreras. Crea fixtures nuevos en un clúster descartable y usa el guard y el único SELECT agregado completo de Categories con parámetros sintéticos. La sesión lectora abre `REPEATABLE READ READ ONLY`, fija `search_path`, registra el snapshot y declara el cursor. La sesión DDL ejecuta la sentencia y el observador verifica mediante `pg_blocking_pids` y `pg_locks` si terminó o espera al lector. No hay sleeps arbitrarios. El DDL concurrente de índices se ejecuta como sentencia autónoma para observar esperas por VXID y cambios parciales. Ante un DDL bloqueado se omite `FETCH`, se revierte el lector y se espera la finalización del DDL. Si el DDL termina, la prueba contrasta ambos snapshots, registra `FETCH` o su error y comprueba liberación de portal y locks. No usa estadísticas acumuladas como evidencia de identidad ni de ausencia de lecturas.

Las variantes antes de `DECLARE` intentan cambiar nullability y eliminar UNIQUE después de fijar el snapshot. Una discrepancia entre guard viejo y guard fresco con los mismos OID separaría experimentalmente identidad de contrato. El registro incluye OID antes y después, campos modificados, locks y resultado por PID. La inspección de columnas de catálogos sigue el snapshot del lector, mientras algunas funciones de decompilación y el ejecutor pueden usar lookups internos más recientes. Por eso se registra el resultado de la lectura junto a los catálogos. El probe registra efectos observables y evita atribuir un número de invalidaciones o replanificaciones a partir de locks, nombres o un `FETCH` exitoso.

### Resultados disponibles

- A3.18.20 demostró que el aviso del plan puede identificar los cuatro OID antes de leer y provocar rollback sin scans ni tuplas cuando los cuatro se sustituyeron. Los OID originales fueron `16390,16410,16424,16441` y los sustitutos `16453,16473,16487,16504`. La cobertura de esa corrida es identidad del portal y rename de tabla/esquema.
- A3.18.18 observó esperas de DDL objetivo con `SRX`, y esperas de DDL ajeno en `pg_namespace`, `pg_attribute` y `pg_inherits`. Los tramos lectores donde se observó DDL bloqueado duraron 3–10 ms en fixtures. A3.18.19 observó 12–15 ms en casos de locks combinados y lectura completa. El catálogo bloqueó `CREATE SCHEMA` ajeno, y un `ALTER TABLE` ajeno confirmó en el conjunto estrecho. La inversión del orden de locks provocó `55P03` con `NOWAIT`. Estas cifras no estiman contención de producción.
- Desde Codex, `node --check` se detuvo con `EPERM` en `lstat C:\Users\user`. La primera corrida manual sí inició PostgreSQL 18.4 y reportó `A31821_SYNTAX_EXIT=0`. El rol local ordinario pudo usar `SET LOCAL debug_print_plan`. La configuración reportó contexto `user` y volvió a `off`. Tanto `SHARE ROW EXCLUSIVE` en las tablas como `SHARE` en `pg_namespace` devolvieron `42501`.
- En `ADD COLUMN`, el lector PID `2216` conservó `AccessShareLock` y el DDL PID `1520` esperó `AccessExclusiveLock` sobre `tb_categories`, OID `16501`, namespace `16484`, snapshot `757:757:`. El DDL venció con `57014` durante la observación. El inventario conservó sus valores y el rollback dejó cero locks observados. Esa fila acredita el conflicto inicial, sin acreditar que el DDL completara tras el rollback.
- En `DROP COLUMN` la consulta de inventario del observador también devolvió `57014` y abortó la matriz. El supervisor confirmó `A31821_STRUCTURE_EXIT=1` y `CONTINUITY_CLEANUP job_empty=true root_removed=true`. El resto de escenarios quedó sin ejecutar en esa corrida. PostgreSQL 17.6 quedó sin ensayar.

### Corrección del observador

El inventario anterior descompilaba expresiones. En PostgreSQL 18.4, `pg_get_expr` puede abrir y bloquear la relación con `AccessShareLock`. Si el DDL ya espera `AccessExclusiveLock`, una solicitud posterior del observador puede encolarse detrás de ese DDL. A su vez, el lector original esperaba a que terminara el observador antes de hacer rollback. El mecanismo explica los timeouts observados. La salida anterior no incluyó una muestra de la espera del propio observador. [Código de PostgreSQL 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/utils/adt/ruleutils.c#L2616).

El inventario corregido compara campos de catálogo por OID, incluidas las representaciones almacenadas de defaults, predicados y constraints, sin descompilarlos. El guard original se conserva y el observador lo vuelve a ejecutar solo después de que termine el DDL. La prueba exige que el DDL siga pendiente al acabar el muestreo y falla si vence con `57014`. Conserva los timeouts originales. En la corrida corregida, `ALTER COLUMN … COLLATE` y la eliminación de la FK esperaron hasta el rollback y luego completaron.

### Corrida corregida y evidencia conservada

El fragmento compartido contiene `CATEGORY_STRUCTURE_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31821_STRUCTURE_EXIT=0`. El Job quedó con cero procesos activos. La consola recortó el inicio. La finalización de la matriz está acreditada por los marcadores. La tabla recoge los resultados individuales visibles en el fragmento.

| Modo | Evidencia observada |
| --- | --- |
| Entre guard y `DECLARE` | `DROP NOT NULL` cambió `is_active` conservando el OID `19669`. `DROP UNIQUE` eliminó la constraint `19796` y su índice `19795` conservando el OID de `tb_expenses`, `19788`. En ambos casos el guard del lector continuó aprobando en su snapshot y `FETCH` devolvió `directCount=1`. El guard fresco devolvió `COLUMN_CONTRACT_MISMATCH` y `UNIQUE_CONTRACT_MISMATCH`, respectivamente. |
| Solo cursor | El cambio de collation de columna, la eliminación de la FK requerida, el rename y la sustitución de tabla, el cambio de propietario y habilitar RLS esperaron `AccessExclusiveLock`. La sustitución cambió `tb_categories` de OID `19077` a `19158` después del rollback. |
| Solo cursor, cambios que confirmaron | Confirmaron el rename o reemplazo del nombre de schema, el rename de la collation auxiliar, los cambios de dominio y enum auxiliares y `REVOKE SELECT`. Tras la revocación, el guard reejecutado como lector rechazó la columna, pero el cursor existente devolvió `directCount=1`. El refresh de collation completó sin diferencial de versión para el fixture `C`. |
| `SRX` en relaciones | La FK adicional esperó `ShareRowExclusiveLock`. Los dos índices concurrentes y la herencia esperaron `ShareUpdateExclusiveLock`. El rename de esquema, el rename de collation auxiliar y los cambios de enum y default de dominio confirmaron con el lector activo. |
| `SRX` más `SHARE` en `pg_namespace` | El reemplazo de nombre de esquema y `CREATE SCHEMA` ajeno esperaron `RowExclusiveLock` sobre OID `2615`. El `ALTER TABLE` ajeno y el cambio en el enum auxiliar confirmaron con el lector activo. |
| Catálogo de dependencia más `SRX` | Las operaciones esperaron `RowExclusiveLock` en `pg_enum` (`3501`, enum objetivo y ajeno), `pg_type` (`1247`, default de dominio), `pg_constraint` (`2606`, check de dominio) y `pg_collation` (`3456`, rename). En los casos visibles completaron tras el rollback. |

La prueba con nulabilidad y UNIQUE confirma que verificar OID y repetir el guard dentro del mismo snapshot deja pasar cambios del contrato. Los locks de catálogo ensayados cubren mutaciones concretas y pueden retrasar DDL ajeno. La prueba previa de permisos con el rol ordinario sigue siendo la evidencia disponible sobre acceso a locks fuertes. Los resultados sobre dependencias auxiliares acotan la cobertura de los locks y no implican que dichas columnas intervengan en el SELECT productivo.

## Estrategias y permisos

**Cursor más inspección del plan.** El mecanismo demostrado requiere el diagnóstico interno y conserva el problema de los cambios que mantienen OID entre guard y `DECLARE`. Se descarta como estrategia de producción. El protocolo y las vistas pueden aportar controles auxiliares.

**Locks de relaciones antes del primer snapshot.** Adquirir todos los locks con orden fijo antes del guard evita que el snapshot valide un contrato anterior a un DDL que ya poseía el lock. `SRX` bloquea escritores, modos de mantenimiento e índices concurrentes y deja pasar lecturas ordinarias. El lock del cursor por sí solo solo entra en conflicto con `AX` y deja una ventana antes de `DECLARE`. Los locks de relación también dejan sin fijar `public` y las dependencias que no requieren un lock incompatible en las tablas.

**Locks de catálogo.** `SHARE` sobre `pg_namespace` en combinación con `SRX` estrecha permite proteger la resolución por nombre en los casos ensayados, sin emitir planes. El probe compara de forma aislada `SHARE` sobre `pg_enum`, `pg_type`, `pg_constraint` y `pg_collation` para dependencias específicas. En particular, prueba si `pg_enum` también bloquea la modificación del enum auxiliar de otro esquema. El catálogo compartido entre esquemas amplía el efecto de cada lock, y el orden catálogo → tablas puede competir con DDL que toma los locks en orden inverso. Las dependencias de proveedor de collation requieren una condición adicional al bloqueo de catálogos. La matriz preparada no acredita que ese conjunto sea mínimo ni que pueda adoptarse.

**Permisos.** `SELECT` permite `AS`. PostgreSQL 18 permite locks fuertes con un privilegio efectivo como `MAINTAIN`, `UPDATE`, `DELETE` o `TRUNCATE` sobre la relación. Para la protección de catálogo ese requisito aplica a cada catálogo correspondiente. Históricamente, el rol ordinario recibió `42501` en `pg_namespace`; el rol propietario local sí adquirió el lock. La referencia histórica del flujo de conexión identifica `postgres`, pero un nombre de rol no acredita ownership del catálogo, privilegios efectivos ni capacidad de concederlos en el servicio. `MAINTAIN` autoriza operaciones de mantenimiento y los demás privilegios permiten mutaciones, por lo que concederlos sobre catálogos excedería el alcance de solo lectura. No se acredita viabilidad para el rol real. [Permisos de LOCK en 18](https://www.postgresql.org/docs/18/sql-lock.html) · [Identidad histórica de conexión](a3-18-1-read-only-access-investigation.md).

La combinación mínima sigue sin acreditarse. Hace falta un mecanismo soportado que fije la identidad o impida la resolución alternativa, preserve el contrato y tenga permisos compatibles con el entorno objetivo. FINDING-020 sigue abierto. `Categories` y `Both` permanecen bloqueados.

## Ejecución manual local

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-category-structure.cjs
$syntaxExit = $LASTEXITCODE
"A31821_SYNTAX_EXIT=$syntaxExit"
if ($syntaxExit -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -CategoryStructureProbe
$probeExit = $LASTEXITCODE
"A31821_STRUCTURE_EXIT=$probeExit"
if ($probeExit -ne 0) { throw 'Falló el experimento local.' }
```

### Salida de la primera corrida manual

```text
A31821_SYNTAX_EXIT=0
[sql-supervisor] job-created kill-on-close=true breakaway=false
[sql-supervisor] process-created-suspended pid=10508
[sql-supervisor] membership-verified pid=10508
[sql-supervisor] process-resumed pid=10508
[sql-supervisor] active-processes=1
[sql-supervisor] active-processes=2
[sql-supervisor] active-processes=3
[sql-supervisor] active-processes=5
[sql-supervisor] active-processes=3
[sql-supervisor] active-processes=4
[sql-supervisor] active-processes=5
[sql-supervisor] active-processes=4
[sql-supervisor] active-processes=5
[sql-supervisor] active-processes=4
[sql-supervisor] active-processes=5
[sql-supervisor] active-processes=3
[sql-supervisor] active-processes=1
[sql-supervisor] active-processes=3
[sql-supervisor] active-processes=2
[sql-supervisor] active-processes=7
[sql-supervisor] active-processes=9
[sql-supervisor] active-processes=11
CONTINUITY_DATABASE_ENCODING server=UTF8 client=UTF8
[sql-supervisor] active-processes=12
[sql-supervisor] active-processes=13
CATEGORY_STRUCTURE_EVIDENCE {"name":"user context and SET LOCAL","result":"OK"}
CATEGORY_STRUCTURE_EVIDENCE {"name":"relation locks","result":"42501"}
CATEGORY_STRUCTURE_EVIDENCE {"name":"catalog lock","result":"42501"}
CATEGORY_STRUCTURE_EVIDENCE {"setting":{"name":"debug_print_plan","context":"user","setting":"off"}}
CATEGORY_STRUCTURE_EVIDENCE {"name":"add column","mode":"cursor","initialSnapshot":{"snapshot":"757:757:","read_only":"on","isolation":"repeatable read"},"baseline":[{"oid":16501,"namespace_oid":16484,"relname":"tb_categories"},{"oid":16522,"namespace_oid":16484,"relname":"tb_expenses"},{"oid":16536,"namespace_oid":16484,"relname":"tb_expense_items"},{"oid":16553,"namespace_oid":16484,"relname":"tb_incomes"}],"readerPid":2216,"ddlPid":1520,"atDecision":[{"pid":1520,"locktype":"relation","oid":16501,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessExclusiveLock","granted":false},{"pid":1520,"locktype":"transactionid","oid":null,"classid":null,"objid":null,"virtualxid":null,"mode":"ExclusiveLock","granted":true},{"pid":1520,"locktype":"virtualxid","oid":null,"classid":null,"objid":null,"virtualxid":"2/9","mode":"ExclusiveLock","granted":true},{"pid":2216,"locktype":"relation","oid":1247,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":1249,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":1259,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2187,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2579,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2601,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2604,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2606,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2610,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2611,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2615,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2616,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2651,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2652,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2656,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2657,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2658,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2659,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2662,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2663,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2664,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2665,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2666,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2667,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2678,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2679,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2680,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2684,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2685,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2686,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2687,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2703,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":2704,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3085,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3164,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3455,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3456,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3501,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3502,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3503,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":3534,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16501,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16509,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16511,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16518,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16519,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16520,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16521,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16522,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16527,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16529,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16536,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16541,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16553,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"relation","oid":16558,"classid":null,"objid":null,"virtualxid":null,"mode":"AccessShareLock","granted":true},{"pid":2216,"locktype":"virtualxid","oid":null,"classid":null,"objid":null,"virtualxid":"1/12","mode":"ExclusiveLock","granted":true}],"blocked":true,"outcome":{"result":"failed","code":"57014"},"liveDuring":{"missing":[],"added":[],"modified":[]},"liveAfter":{"missing":[],"added":[],"modified":[]},"afterGuard":null,"remaining":[],"readerMilliseconds":8093}
CONTINUITY_POSTGRES_DIAGNOSTIC {"pid":8972,"exit_code":null,"signal":null,"stderr_tail":"The files belonging to this database system will be owned by user \"user\".\r\nThis user must also own the server process.\r\n\r\nThe database cluster will be initialized with locale \"C\".\r\nThe default text search configuration will be set to \"english\".\r\n\r\nData page checksums are enabled.\r\n\r\nfixing permissions on existing directory C:/Users/user/AppData/Local/Temp/housemate-ai-sql-supervisor-09d5ea332b70446ba6f6727c3b5acd27/continuity-pg-PE4rNw ... ok\r\ncreating subdirectories ... ok\r\nselecting dynamic shared memory implementation ... windows\r\nselecting default \"max_connections\" ... 100\r\nselecting default \"shared_buffers\" ... 128MB\r\nselecting default time zone ... America/Bogota\r\ncreating configuration files ... ok\r\nrunning bootstrap script ... ok\r\nperforming post-bootstrap initialization ... ok\r\nsyncing data to disk ... ok\r\n\r\nSuccess. You can now start the database server using:\r\n\r\n    ^\"C^:^\\Users^\\user^\\Documents^\\Altscore^\\housemate^-ai^\\node^_modules^\\^@embedded^-postgres^\\windows^-x64^\\native^\\bin^\\pg^_ctl^\" -D ^\"C^:^\\Users^\\user^\\AppData^\\Local^\\Temp^\\housemate^-ai^-sql^-supervisor^-09d5ea332b70446ba6f6727c3b5acd27^\\continuity^-pg^-PE4rNw^\" -l logfile start\r\n\r\n2026-11-22 20:34:29.910 -05 [8972] LOG:  starting PostgreSQL 18.4 on x86_64-windows, compiled by msvc-19.44.35226, 64-bit\r\n2026-11-22 20:34:29.912 -05 [8972] LOG:  listening on IPv4 address \"127.0.0.1\", port 53328\r\n2026-11-22 20:34:30.066 -05 [15876] LOG:  database system was shut down at 2026-11-22 20:34:27 -05\n2026-11-22 20:34:30.087 -05 [8972] LOG:  database system is ready to accept connections\r\n2026-11-22 20:34:30.729 -05 [2216] ERROR:  permission denied for table tb_categories\n2026-11-22 20:34:30.729 -05 [2216] STATEMENT:  LOCK TABLE ONLY public.tb_categories, ONLY public.tb_expense_items,\n\t  ONLY public.tb_expenses, ONLY public.tb_incomes IN SHARE ROW EXCLUSIVE MODE NOWAIT\n2026-11-22 20:34:30.731 -05 [2216] ERROR:  permission denied for table pg_namespace\n2026-11-22 20:34:30.731 -05 [2216] STATEMENT:  LOCK TABLE ONLY pg_catalog.pg_namespace IN SHARE MODE NOWAIT\n2026-11-22 20:34:39.020 -05 [1520] ERROR:  canceling statement due to statement timeout\n2026-11-22 20:34:39.020 -05 [1520] STATEMENT:  ALTER TABLE public.tb_categories ADD COLUMN another text\n2026-11-22 20:34:47.250 -05 [1520] ERROR:  canceling statement due to statement timeout\n2026-11-22 20:34:47.250 -05 [1520] STATEMENT:  ALTER TABLE public.tb_categories DROP COLUMN description\n2026-11-22 20:34:47.312 -05 [24152] ERROR:  canceling statement due to statement timeout\n2026-11-22 20:34:47.312 -05 [24152] STATEMENT:  SELECT c.oid::int AS oid, n.oid::int AS namespace_oid, n.nspname AS schema, c.relname,\n\t  c.relkind, c.relispartition, c.relrowsecurity, c.relowner::regrole::text AS owner, c.relacl::text AS acl,\n\t  (SELECT jsonb_agg(jsonb_build_array(a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attcollation,\n\t     pg_get_expr(d.adbin,d.adrelid),t.typname,t.typdefault,co.collname,co.collversion,co.collprovider,\n\t     (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid=t.oid),\n\t     (SELECT jsonb_agg(pg_get_constraintdef(dc.oid) ORDER BY dc.oid) FROM pg_constraint dc WHERE dc.contypid=t.oid))\n\t     ORDER BY a.attnum)\n\t   FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid\n\t   LEFT JOIN pg_collation co ON co.oid=a.attcollation\n\t   LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum\n\t   WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,\n\t  (SELECT jsonb_agg(jsonb_build_array(k.oid,k.conrelid,k.confrelid,k.convalidated,pg_get_constraintdef(k.oid)) ORDER BY k.oid)\n\t   FROM pg_constraint k WHERE k.conrelid=c.oid OR k.confrelid=c.oid) AS constraints,\n\t  (SELECT jsonb_agg(jsonb_build_array(i.indexrelid,ic.reloptions,i.indisready,i.indisvalid,i.indislive,\n\t      pg_get_indexdef(i.indexrelid)) ORDER BY i.indexrelid)\n\t   FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid) AS indexes,\n\t  (SELECT jsonb_agg(jsonb_build_array(h.inhrelid,h.inhparent,h.inhdetachpending) ORDER BY h.inhrelid,h.inhparent)\n\t   FROM pg_inherits h WHERE h.inhrelid=c.oid OR h.inhparent=c.oid) AS inheritance\n\t  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace\n\t  WHERE (n.nspname='public' AND c.relname=ANY($1::text[])) OR c.oid=ANY($2::oid[])\n\t  ORDER BY c.oid\n"}
[sql-supervisor] active-processes=11
[sql-supervisor] active-processes=5
error: canceling statement due to statement timeout
    at C:\Users\user\Documents\Altscore\housemate-ai\node_modules\pg\lib\client.js:694:17
    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)
    at async rows (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-category-structure.cjs:21:45)
    at async experiment (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-category-structure.cjs:229:24)
    at async using (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-continuity.cjs:275:18)
    at async using (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-continuity.cjs:275:18)
    at async using (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-continuity.cjs:275:18)
    at async C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-category-structure.cjs:277:3
    at async withCluster (C:\Users\user\Documents\Altscore\housemate-ai\tests\personal-continuity.cjs:300:5) {
  length: 109,
  severity: 'ERROR',
  code: '57014',
  detail: undefined,
  hint: undefined,
  position: undefined,
  internalPosition: undefined,
  internalQuery: undefined,
  where: undefined,
  schema: undefined,
  table: undefined,
  column: undefined,
  dataType: undefined,
  constraint: undefined,
  file: 'postgres.c',
  line: '3446',
  routine: 'ProcessInterrupts'
}
[sql-supervisor] root-exited pid=10508 code=1
[sql-supervisor] active-processes=0
[sql-supervisor] result detail=normal-exit pid=10508 root_created=True job_created=True process_created=True process_resumed=True job_empty_confirmed=True cleanup_safe=True forced=False exit_code=1
CONTINUITY_CLEANUP job_empty=true root_removed=true
A31821_STRUCTURE_EXIT=1
Falló el experimento local.
En línea: 11 Carácter: 25
+ if ($probeExit -ne 0) { throw 'Falló el experimento local.' }
+                         ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : OperationStopped: (Falló el experimento local.:String) [], RuntimeException
    + FullyQualifiedErrorId : Falló el experimento local.
```

La corrida debe reportar las líneas `CATEGORY_STRUCTURE_EVIDENCE`, el marcador `CATEGORY_STRUCTURE_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31821_STRUCTURE_EXIT=0`. La salida 0 indica una matriz completada, incluidos resultados desfavorables de DDL. Toda actividad del incremento fue local, sin conexiones a Supabase, migraciones ni despliegues.

### Captura completa de otra corrida local

El archivo se crea en el directorio temporal del usuario. La consola muestra solo los marcadores y la ruta. El código se toma inmediatamente después del supervisor.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$powershellExe = (Get-Process -Id $PID).Path
$probeLog = Join-Path ([IO.Path]::GetTempPath()) ('A31821-' + [Guid]::NewGuid().ToString('N') + '.log')
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -CategoryStructureProbe *> $probeLog
$probeExit = $LASTEXITCODE
"A31821_STRUCTURE_EXIT=$probeExit" | Add-Content -LiteralPath $probeLog
"A31821_LOG=$probeLog"
Select-String -LiteralPath $probeLog -Pattern '^CATEGORY_STRUCTURE_EXPERIMENT_COMPLETE$', '^CONTINUITY_CLEANUP ', '^A31821_STRUCTURE_EXIT=' |
  ForEach-Object { $_.Line }
```

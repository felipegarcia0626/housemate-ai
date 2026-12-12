# A3.18.20 — Verificación de OID del cursor antes de FETCH

**Veredicto local · `CURSOR_OID_VERIFICATION_PROVEN`.** La corrida manual en PostgreSQL 18.4 capturó el plan de `DECLARE` y detectó la sustitución de los cuatro OID antes de `FETCH`. El rollback cerró el portal sin scans ni lecturas de tuplas de ninguna de las ocho relaciones. Los controles positivos leyeron solo las cuatro relaciones validadas. La ejecución anterior desde Codex se había detenido antes de iniciar el clúster por `EPERM` en `node --check`.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Índice vacío. El working tree contenía las cinco modificaciones y las siete rutas históricas sin seguimiento, los informes y los harnesses anteriores. La lista de las doce rutas consta en [A3.18.10](a3-18-10-remote-readonly-scope.md). Se añade el worker `tests/personal-cursor-oid.cjs`, la opción local `-CursorOidProbe` al supervisor existente, este informe y una anotación en FINDING-020.

| Archivo preservado | SHA-256 |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| `scripts/postgres-signature-comparator.cjs` | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| `tests/personal-oid-read.cjs` | `02f6a134fe066b59cffd443c41ca7e6ca19b274ce9766c3ef8178e6e4d28fbc6` |
| Informe A3.18.18 | `bdf4eeabd44d7144d5713b591de57aab4061d456b86375bf55416e5fb40194eb` |
| Informe A3.18.19 | `e7c615cd22a448ce04ef40825ce794758ebd8d8fd74e71cc4cda7cf6e5ba69c3` |

## Interfaces inspeccionadas

| Interfaz | Resultado de la revisión y prueba preparada |
| --- | --- |
| `pg_cursors` | Expone nombre, texto original de la sentencia, flags holdable/binary/scrollable y hora de creación. Describe el cursor existente, sin plan ni OID. Consultar la vista planifica y ejecuta una lectura de catálogo. |
| `FETCH 0` | Actúa sobre el portal y pide volver a obtener la fila actual. Al comienzo se espera un resultado vacío sin actividad sobre las tablas de fixture. Tras posicionar el cursor puede devolver la fila actual. En ningún caso devuelve el inventario de relaciones; se excluye de la ruta de aborto. |
| `EXPLAIN` y `EXPLAIN VERBOSE` | Planifican una sentencia suministrada. El probe registra nombres y, con `VERBOSE`, schemas. Después de renombrar, un nuevo plan para el SELECT puede describir las nuevas tablas de `public` mientras el cursor activo sigue ligado a las originales. Se omite `ANALYZE`, que ejecutaría la sentencia. |
| `pg_prepared_statements` | Describe sentencias preparadas de la sesión, sus parámetros y contadores de planes. El cursor declarado no aparece en la vista y la vista carece de OID vinculados. |
| `pg_locks` | Identifica OID, PID, modo y concesión. Corrobora adquisición o espera, sin distinguir portales ni el origen de cada lock. Locks preexistentes, planificación independiente o índices pueden compartir PID y transacción. |
| Describe del protocolo, `pg_stat_activity`, SPI | Describe del portal entrega metadatos de columnas. `pg_stat_activity` describe actividad de la sesión, y SPI/C puede acceder a estructuras internas del backend mediante código adicional. Estas opciones no ofrecen una vista SQL documentada del plan del portal activo. |
| `debug_print_plan` + `client_min_messages=log` | Emite de forma síncrona el plan de la propia sentencia `DECLARE`. El probe captura exclusivamente el mensaje de esa llamada y compara los `relid` del `PLANNEDSTMT`. No utiliza una segunda planificación para decidir. |

[pg_cursors](https://www.postgresql.org/docs/18/view-pg-cursors.html) · [FETCH](https://www.postgresql.org/docs/18/sql-fetch.html) · [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html) · [pg_prepared_statements](https://www.postgresql.org/docs/18/view-pg-prepared-statements.html) · [pg_locks](https://www.postgresql.org/docs/18/view-pg-locks.html) · [Protocolo](https://www.postgresql.org/docs/18/protocol-flow.html).

En `REL_18_4`, `pg_plan_query` registra un `PlannedStmt` y devuelve ese mismo objeto. La implementación de `DECLARE` copia ese plan al contexto del portal, lo entrega a `PortalDefineQuery` sin fuente de plan cacheado y llama a `PortalStart`. El inicio del ejecutor prepara la consulta; `PerformPortalFetch` es la ruta que ejecuta la lectura del cursor. El serializador imprime el `relid` numérico de las entradas `RTE_RELATION`. El logger escribe el árbol en `DETAIL`. El filtro del cliente admite mensajes de nivel `LOG` según `client_min_messages`. [Planificador](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/tcop/postgres.c) · [Creación del portal](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/portalcmds.c) · [Serialización](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/nodes/outfuncs.c) · [Contenido del mensaje](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/nodes/print.c) · [Filtro del cliente](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/utils/error/elog.c).

La salida diagnóstica es interna y su sintaxis puede cambiar. Puede contener literales, expresiones y datos de planificación. El worker usa datos sintéticos, retiene el árbol solo en memoria y emite OID y mediciones. El servidor local también puede registrar el árbol mientras se activa el diagnóstico y el supervisor elimina el clúster al salir. No se propone el mecanismo como interfaz estable de producción.

## SQL, coordinación y condiciones de verificación

El [worker](../../tests/personal-cursor-oid.cjs) contiene el SQL exacto de fixtures, instrumentación y coordinación. Importa el guard completo y el único SELECT agregado de `Categories` del [módulo selectivo](../../scripts/personal-selective-queries.cjs), con UUID sintético y semillas vacías. Los demás accesos del guard consultan catálogos. La lectura de negocio queda encerrada en un solo portal `NO SCROLL WITHOUT HOLD` dentro de `REPEATABLE READ READ ONLY`, con `search_path = pg_catalog`. El lector fija el snapshot al consultar las estadísticas iniciales dentro de la transacción, antes de obtener OID y ejecutar el guard.

| Escenario | Barrera entre lector, sesión DDL y observador | Resultado observado en PostgreSQL 18.4 |
| --- | --- | --- |
| A | Guard e inventario terminan. DDL confirma el rename de `public` y promueve el namespace con las cuatro tablas sustitutas, creadas previamente para que sus filas existan en el snapshot. Entonces el lector declara el cursor. | Snapshot `756:756:`. El plan identificó los cuatro sustitutos y los cuatro tenían `AccessShareLock`. |
| B | El lector declara antes de que DDL confirme el cambio de namespace. Tras inspeccionar, DDL intenta renombrar la tabla original y el observador espera hasta que `pg_blocking_pids` y `pg_locks` confirman el bloqueo. | Snapshot `758:758:`. El cambio de namespace confirmó. El rename de la tabla original esperó en `AccessExclusiveLock` sobre OID `16390`. El `FETCH` leyó únicamente los originales y el rename pudo terminar tras rollback. |
| C | En el mismo caso A, la discrepancia bloquea la rama de lectura y el lector ejecuta `ROLLBACK`. | Los cuatro contadores tuvieron delta cero en los ocho OID, tanto en el lector antes del aborto como en el observador tras publicar estadísticas. La ruta abortó antes de `FETCH`, cerró el portal y liberó los locks observados. |
| D | El lector valida, declara e inspecciona sin DDL. Solo tras verificar la igualdad ejecuta `FETCH ALL`. | Snapshot `762:762:`. Scans y tuplas exclusivamente en los cuatro OID originales y `direct_count=1`. |
| E | Repite el control tras un `ALTER TABLE` sobre un schema ajeno. Cubre también el rename de schema posterior a `DECLARE` en B. | El DDL ajeno confirmó. Tanto ese caso como el rename posterior a `DECLARE` conservaron los cuatro OID y produjeron el mismo resultado que el control sin DDL. |

Los originales del namespace `2200` fueron `16390,16410,16424,16441`. Los sustitutos del namespace `16385` fueron `16453,16473,16487,16504`. Los tres `FETCH ALL` aceptados devolvieron las mismas deltas:

| Relación original | OID | `seq_scan` | `seq_tup_read` | `idx_scan` | `idx_tup_fetch` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `tb_categories` | 16390 | 3 | 3 | 0 | 0 |
| `tb_expenses` | 16410 | 0 | 0 | 1 | 1 |
| `tb_expense_items` | 16424 | 1 | 1 | 0 | 0 |
| `tb_incomes` | 16441 | 1 | 1 | 0 | 0 |

El guard, `DECLARE` y las inspecciones produjeron deltas cero sobre las ocho tablas. `pg_cursors` devolvió las seis columnas de metadatos previstas y `pg_prepared_statements` devolvió cero filas para el cursor. `FETCH 0` devolvió cero filas en los controles positivos. En B, `EXPLAIN VERBOSE` resolvió el `public` sustituto y el lector acabó con locks sobre ambos conjuntos. El portal leyó solo los originales, de acuerdo con los OID del aviso de `DECLARE`.

Las barreras usan confirmaciones de comandos o consulta de estados de bloqueo con plazo acotado. Los OID del nuevo clúster son dinámicos. Como referencia histórica, A3.18.19 observó los originales `16387,16407,16421,16438` y los sustitutos `16450,16470,16484,16501`, en namespaces `2200` y `16385` respectivamente. Esos números no se usan como valores esperados del nuevo harness. [A3.18.19](a3-18-19-oid-bound-category-reads.md).

## Ausencia de lectura de filas

El probe exige `track_counts=on` y toma deltas de `seq_scan`, `idx_scan`, `seq_tup_read` e `idx_tup_fetch` en `pg_stat_xact_all_tables` desde el mismo backend del lector. Compara cada fase en los ocho OID, incluido el guard, `DECLARE`, las inspecciones y el `FETCH` autorizado. El filtro por OID excluye lecturas de catálogos. Los contadores de tuplas distinguen filas de los meros locks, y el control positivo exige incrementos en los cuatro OID. Para el aborto se contrasta también `pg_stat_all_tables` desde un observador en autocommit tras forzar la publicación de estadísticas del lector. Las comprobaciones miden acceso a filas o scans de las tablas de fixture. No intentan usar E/S de páginas o acceso a catálogos como evidencia de lectura de filas de negocio. [Estadísticas PostgreSQL](https://www.postgresql.org/docs/18/monitoring-stats.html) · [Implementación de las vistas](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/catalog/system_views.sql).

## Reproducción local

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-cursor-oid.cjs
$syntaxExit = $LASTEXITCODE
"A31820_SYNTAX_EXIT=$syntaxExit"
if ($syntaxExit -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -CursorOidProbe
$probeExit = $LASTEXITCODE
"A31820_CURSOR_OID_EXIT=$probeExit"
if ($probeExit -ne 0) { throw 'Falló el experimento local.' }
```

La corrida manual reportó `A31820_SYNTAX_EXIT=0`, `CURSOR_OID_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP job_empty=true root_removed=true` y `A31820_CURSOR_OID_EXIT=0`. La garantía probada cubre la identidad del cursor en el clúster desechable 18.4. Sigue pendiente una estrategia apta para producción que proteja también cambios estructurales que conservan OID entre el guard y la vinculación, y que evite exponer el plan en diagnósticos. FINDING-020 sigue abierto y `Categories` y `Both` permanecen bloqueados. Toda la actividad fue local.

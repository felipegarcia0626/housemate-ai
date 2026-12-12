# A3.18.19 — Lecturas de Categories vinculadas a OID

**BLOCKED para uso remoto.** La corrida corregida completó todos los escenarios en PostgreSQL local 18.4. El cursor conservó los OID tras DECLARE, pero no cerró la ventana entre el guard y DECLARE. PREPARE permitió la redirección incluso después de preparar. Los locks combinados protegieron la lectura completa en el clúster local. Falta acreditar su viabilidad con el rol real. Categories y Both siguen bloqueados.

## Preflight y preservación

Se verificaron host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Se conservaron las doce rutas históricas y el working tree previo. Se añadieron este informe y el worker `tests/personal-oid-read.cjs`, una opción de prueba local al supervisor y una entrada de avance en FINDING-020. Se conservó íntegro el worker A3.18.18 y su opción. No se ejecutaron migraciones. El worker usa únicamente DDL de fixtures dentro del clúster desechable.

| Componente preservado | SHA-256 |
| --- | --- |
| Ejecutor selectivo | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| Módulo SQL selectivo | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| Worker A3.18.18 | `e44fab2add9aa169a3ff6552fb79ca5b8df8144db065af1176d794046ecf4a80` |

El módulo intacto fija la huella del SQL de Types `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd`. FINDING-019 permanece resuelto y su registro quedó intacto.

## Fundamentos y método

El código de PostgreSQL 18.4 inicia el portal del cursor en DECLARE. FETCH usa el portal existente. PREPARE realiza el análisis inicial y deja la elección del plan para EXECUTE. El motor puede volver a analizar una sentencia preparada después de invalidaciones o ante un cambio de `search_path`, incluso si los nombres cualificados no dependen de ese path. La posible conservación del OID tras un rename por sí solo y la posible redirección posterior por reanálisis son hipótesis separadas. [Código de cursores en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/portalcmds.c) · [Reglas de PREPARE](https://www.postgresql.org/docs/18/sql-prepare.html)

A3.18.18 ya mostró que bloquear solo las tablas deja pasar un rename de `public`. El guard volvió a ver el OID 16385 bajo el snapshot anterior y el SELECT leyó el 16413. También observó que `SHARE` de `pg_namespace` bloqueaba ese rename y DDL de esquemas ajenos, y que un rol ordinario recibía `42501`. El nuevo worker aísla el momento de vinculación y prueba los locks combinados con el guard y la consulta completa.

Las dos sesiones de trabajo reciben comandos explícitos. La tercera observa `pg_blocking_pids` y `pg_locks`, con deadlines y sin sleeps de coordinación. La sesión lectora inicia `REPEATABLE READ READ ONLY`. El primer SELECT de inventario fija el snapshot útil. En los casos combinados va después de los locks. Se toma el guard sin modificación y se registran identidad de esquema, cuatro OID, snapshot, modo de solo lectura y path. Los esquemas sintéticos cumplen ambos el guard, pero producen diferentes conteos. Esto permite distinguir una redirección que conservaría la forma estructural.

Se importa el SQL completo de Categories. PREPARE lo usa con los dos parámetros originales. DECLARE sustituye solo los dos parámetros por literales sintéticos fijos. No hay datos ni identificadores de producción en los parámetros. Se registran locks al declarar o preparar y los cuatro OID escaneados mediante los contadores de la propia transacción en `pg_stat_xact_user_tables`. El oráculo exige que esos cuatro OID correspondan a un único fixture y que su agregado coincida. Los locks adquiridos por sí solos no cuentan como evidencia de lectura. El EXPLAIN JSON de EXECUTE se obtiene después de la lectura y sirve como diagnóstico del plan en ese punto. El worker comprueba que EXPLAIN no agregue scans y usa los contadores previos a EXPLAIN como evidencia de ejecución. [Estadísticas por transacción](https://www.postgresql.org/docs/18/monitoring-stats.html)

## Matriz experimental

| Escenario | Resultado que debe comprobarse | Observación nueva |
| --- | --- | --- |
| Swap de `public` confirmado antes del guard | La lectura usa la identidad validada. | Reemplazo **R** validado y leído. Snapshot `758:758:`, solo lectura activa y dos categorías directas. |
| Swap después del guard y antes de DECLARE o PREPARE | Detectar redirección previa a la vinculación. | Ambos validaron **O** y leyeron **R**, con dos categorías. |
| Swap después de DECLARE y antes de FETCH | Medir identidad del portal. | FETCH leyó solo **O**, con una categoría. El namespace público vigente ya apuntaba a **R**. |
| Swap después de PREPARE y antes de EXECUTE | Medir identidad sin cambiar el path. | PREPARE mantuvo `ACCESS SHARE` sobre **O**. EXECUTE leyó **R** y adquirió locks sobre ese segundo conjunto. |
| Swap después de PREPARE con cambio de search_path | Medir identidad con reanálisis inducido y nombres cualificados. | EXECUTE también leyó **R**, con dos categorías. |
| Rename de tabla original después de DECLARE o PREPARE | Observar el conflicto sobre el OID de la tabla. | Ambos mecanismos mantuvieron `ACCESS SHARE` sobre **O**. El rename esperó `ACCESS EXCLUSIVE` sobre 16387 y la lectura conservó **O**. |
| Locks combinados, guard y SELECT completo | Medir protección de los cuatro OID y contención ajena. | Los cuatro casos validaron y leyeron **O**. El rename de namespace y CREATE SCHEMA ajeno esperaron `ROW EXCLUSIVE` sobre `pg_namespace` (2615). ALTER objetivo esperó `ACCESS EXCLUSIVE` sobre 16387. ALTER de tabla ajena confirmó antes de la lectura. Tramos lectores de 12–15 ms con fixtures. |
| Orden inverso de adquisición | Abortar antes de formar un ciclo. | DDL conservó el lock de tabla y quedó esperando el catálogo. El lector obtuvo `55P03` con NOWAIT. Cero locks tras rollback. |
| Timeout y cancelación | Rechazar lectura y liberar locks. | `55P03` y `57014`, respectivamente. SELECT rechazado en transacción abortada y cero locks tras rollback. |
| Rol ordinario de SELECT | Probar permisos mínimos de cada alternativa. | Cursor y FETCH completados. Catalog SHARE rechazado con `42501`. |
| Cierre del lector con locks combinados | Liberar locks y desbloquear el DDL. | Lectura completa de **O**. La desconexión liberó los locks y el rename en espera terminó. |

**O** es el conjunto original, namespace 2200 y OID 16387, 16407, 16421 y 16438. **R** es el reemplazo, namespace 16385 y OID 16450, 16470, 16484 y 16501. Los incrementos por OID acreditan el conjunto leído en cada escenario. Los nombres de esquema del EXPLAIN posterior se conservaron como diagnóstico del plan siguiente.

## Viabilidad y límites

El cursor fijó el destino una vez declarado en el escenario ensayado. La ventana entre validar y declarar exige una barrera adicional o una verificación que acredite el enlace exacto del portal antes de consumir filas. Cada lectura adicional del flujo exigiría su propia acreditación. PREPARE quedó descartado como garantía por sí solo, pues el swap posterior redirigió EXECUTE incluso con el path original.

La combinación experimental adquiere `SHARE` en `pg_namespace`, luego `SHARE ROW EXCLUSIVE` sobre las cuatro tablas en orden fijo y recién después valida y lee. Registra la duración del tramo lector y la contención ajena observada. El escenario de orden inverso prueba el aborto previo a un deadlock, no fuerza el detector de deadlocks. Los locks de catálogo requieren privilegios superiores a SELECT. El rol ordinario sintético permite ensayar esa diferencia. El rol real de Supabase no se usó y A3.18.18 local no lo acredita. La alternativa combinada no puede declararse probada para el rol real. [Permisos de LOCK](https://www.postgresql.org/docs/18/sql-lock.html)

Las pruebas usan tablas sintéticas ajustadas al guard. No miden contención de producción. No se repiten los 22 escenarios previos. Codex quedó bloqueado por EPERM. La primera ejecución manual terminó con `A31819_OID_READ_EXIT=1` y limpieza confirmada. La corrida corregida en PostgreSQL 18.4 reportó `OID_READ_EXPERIMENT_COMPLETE` y `A31819_OID_READ_EXIT=0`, con cero procesos activos y `CONTINUITY_CLEANUP job_empty=true root_removed=true`. PostgreSQL 17.6 no se probó.

La aserción original exigía que la lista absoluta de scans quedara vacía antes de FETCH. La lista contenía exactamente los mismos OID y conteos emitidos en el escenario anterior. Ese dato no permite atribuir scans a DECLARE. El probe corregido comparó deltas antes y después de vincular y de leer. En la corrida completa el delta de vinculación quedó en cero y cada lectura incrementó los contadores de un solo conjunto de cuatro relaciones. El guard y el SQL leído se conservaron.

## Reproducción local

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-oid-read.cjs
if ($LASTEXITCODE -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -OidReadProbe
"A31819_OID_READ_EXIT=$LASTEXITCODE"
```

Conservar `OID_READ_POSTGRES_VERSION`, `OID_READ_EVIDENCE`, `OID_READ_EXPERIMENT_COMPLETE`, `CONTINUITY_CLEANUP` y el código final. Si falla, registrar el primer error y la limpieza. Una salida 0 valida los oráculos del probe, incluidos sus contraejemplos deliberados. Para acreditar una estrategia todavía se necesita la evidencia de enlace de extremo a extremo o la viabilidad del lock de catálogo con el rol real. FINDING-020 sigue abierto. No hubo consultas remotas, conexiones a Supabase, despliegue, stage, commit ni push.

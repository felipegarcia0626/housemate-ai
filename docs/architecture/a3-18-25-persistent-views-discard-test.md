# A3.18.25 — Ensayo de descarte de vistas con dependencias persistentes

**Veredicto · `CANDIDATE_REJECTED`.** La corrida manual supervisada en PostgreSQL 18.4, sobre `127.0.0.1`, completó 29 escenarios, con ocho contraejemplos, cero inconclusos y limpieza confirmada. El intento inicial de Codex se detuvo en `EPERM` antes de iniciar PostgreSQL. FINDING-020 permanece abierto. Categories y Both siguen bloqueados.

## Preflight y alcance

Se verificaron el host `DESKTOP-K0ISP59`, checkout `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Se inventariaron los cambios previos, incluidas las doce rutas históricas, los informes A3.18.23–24 y el registro de hallazgos. La versión de archivo del binario PostgreSQL embebido es 18.4. El worker exige que el servidor iniciado confirme `server_version=18.4`, `127.0.0.1` y `track_counts=on`. El supervisor abre un clúster desechable, verifica PID, puerto y directorio propios y limpia variables de conexión heredadas. El worker no usa credenciales, endpoints ni SQL remotos. [Inventario histórico](a3-18-10-remote-readonly-scope.md) · [Supervisor del clúster](../../tests/personal-continuity.cjs) · [Runner local](../../tests/run-personal-persistent-views.ps1).

Se revisaron el guard y el SQL selectivo vigentes, su orden de ejecución y los fixtures anteriores. El cambio se limita al worker, su runner y este informe. El guard sigue consultando las tablas físicas de `public` y se invoca con el rol lector efectivo. Se reutiliza el SQL agregado en memoria sustituyendo únicamente los nombres cualificados de las cuatro tablas por los de las vistas del fixture y usando los parámetros sintéticos. [Ejecutor](../../scripts/personal-selective-readonly.cjs) · [SQL y guard](../../scripts/personal-selective-queries.cjs) · [Fixture e inventario estructural](../../tests/personal-category-structure.cjs).

## Roles, secuencia y evidencia

| Rol / sesión | Capacidades previstas y uso |
| --- | --- |
| `postgres` local | Bootstrap del clúster, observador de locks y backends, terminación controlada de la sesión lectora y limpieza. Hace también el control de esquema ajeno y primera TEMP. |
| `view_probe_base` | Dueño de `public`, las cuatro relaciones y sus índices. Ejecuta rename y puede revocar el SELECT sobre tablas base. |
| `view_probe_owner` | Dueño de `view_probe` y de las cuatro vistas. Recibe SELECT y MAINTAIN sobre tablas base y puede revocar SELECT sobre las vistas. |
| `view_probe_reader` | Recibe USAGE de los dos esquemas y SELECT y MAINTAIN sobre vistas y tablas. El worker verifica que el rol efectivo carece de superusuario, BYPASSRLS y MAINTAIN sobre `pg_namespace`. Los roles de fixture son NOLOGIN y se prueban mediante SET ROLE en el clúster local. |

Para cada escenario, el fixture se reconstruye. Las vistas tienen listas de columnas y referencias explícitas a las tablas base. El observador comprueba el OID del esquema, los OID de las cuatro vistas, sus reglas `_RETURN` en `pg_rewrite` y las referencias por OID y columna en `pg_depend`. Registra también los OID y descriptores de los tres índices parciales. El índice requerido que se intenta renombrar es `uq_tb_categories_legacy_name`. El inventario posterior comprueba que el índice conserva todas las propiedades registradas salvo el nombre y que la regla de la vista sigue dependiendo de la misma tabla base. [Worker A3.18.25](../../tests/personal-persistent-views.cjs) · [LOCK](https://www.postgresql.org/docs/18/sql-lock.html) · [CREATE VIEW](https://www.postgresql.org/docs/18/sql-createview.html).

El lector demuestra primero acceso en su propia transacción implícita y abre otra con `REPEATABLE READ READ ONLY`. Pide `SHARE ROW EXCLUSIVE` sobre las cuatro vistas y exige que la recursión conceda el mismo modo en las cuatro bases. Después comprueba el horizonte desde otra sesión, toma el primer snapshot explícito y ejecuta el guard. Para el rename confirmado entre LOCK y ese snapshot también comprueba la visibilidad del XID del escritor. Se registra el permiso efectivo sobre la vista para complementar al guard, que comprueba las tablas base.

El escritor se lanza tras la barrera que corresponde a cada caso. El observador sondea `pg_blocking_pids` y registra locks pendientes y concedidos. El escritor registra el final de la sentencia y de su commit por separado. Si espera, el `lock_timeout` de 4 s limita el ensayo y se registra el SQLSTATE. El `statement_timeout` es de 8 s. El plan del `DECLARE`, cuando se emite, se examina con el diagnóstico local de A3.18.20 y se coteja con los cuatro OID inventariados. Se requieren cero deltas de lectura antes de FETCH y se registran los deltas de scans y tuplas por OID después. El worker distingue fallos en DECLARE y FETCH, verifica el agregado sintético y contrasta el guard del lector y el guard de una transacción nueva. El diagnóstico de planes queda limitado al clúster sintético. [Diagnóstico de portal](a3-18-20-cursor-oid-verification.md) · [Control de snapshots](a3-18-22-lock-first-protection.md).

## Matriz preparada

| Grupo | Variantes y controles | Evidencia esperada |
| --- | --- | --- |
| Control sin DDL · 2 | Una lectura con `security_invoker=true` y otra con vista ordinaria. | Ambos guards aprueban, el plan vincula los cuatro OID y el agregado devuelve un nodo directo y uno en el cierre. |
| A · SELECT de tabla base · 8 | Revocar SELECT del lector en `public.tb_categories`, en ambos modos. Antes de los locks, después del guard, después de DECLARE y después de lectura y rollback. | Distinguir la comprobación del guard sobre el lector de la autorización del SELECT de la vista. Una vista ordinaria comprueba el SELECT base con el propietario de la vista. |
| A · SELECT de vista · 8 | Revocar SELECT del lector en `view_probe.tb_categories`, en ambos modos y en los cuatro puntos anteriores. | Distinguir permiso de vista y de tabla base. Registrar guard, acceso posterior, fase de rechazo y SQLSTATE. |
| A · SELECT del dueño de la vista · 4 | Revocar al propietario de la vista ordinaria el SELECT sobre `public.tb_categories`, en los mismos cuatro puntos. | Aislar el rol cuyo permiso se usa sobre la tabla base. Comprobar acceso durante la lectura y al iniciar una nueva. |
| B · Rename de índice requerido · 5 | Antes de LOCK, entre LOCK y snapshot, después del guard, después de DECLARE y después de lectura y rollback. | Contrastar el guard inicial y fresco, los OID, el nombre del índice, el resultado real de FETCH y las dependencias. |
| Contención ajena · 1 | Crear un esquema ajeno y la primera TEMP del escritor durante un portal activo. | Observar si el escritor puede confirmar y el lector completar la lectura. |
| Desconexión · 1 | Terminar desde el observador un backend lector con un portal abierto, tras constatar que bloquea el ALTER TABLE del escritor. | Comprobar salida del backend, avance del DDL y liberación de locks. |

Los puntos concurrentes del ensayo se sitúan dentro de la transacción lectora, antes del primer FETCH. El caso posterior a DECLARE mide un portal ya planificado frente al DDL. La matriz no mide una revocación a mitad de un scan. Los controles con DDL posterior a rollback separan cambios durante la ventana protegida de cambios posteriores.

## Resultados de la corrida manual

| Cambio | Antes de LOCK | Después del guard y antes de DECLARE | Después de DECLARE | Después de la lectura y rollback |
| --- | --- | --- | --- | --- |
| SELECT del lector en tabla base, invoker | Guard rechaza | DECLARE devuelve `42501` en tabla | FETCH devuelve 1, contraejemplo | FETCH devuelve 1 antes de revocar |
| SELECT del lector en tabla base, ordinaria | Guard rechaza, vista accesible | FETCH devuelve 1, contraejemplo | FETCH devuelve 1, contraejemplo | FETCH devuelve 1 antes de revocar |
| SELECT del lector en vista, ambos modos | Chequeo de ACL de vista rechaza | DECLARE devuelve `42501` en vista | FETCH devuelve 1, dos contraejemplos | FETCH devuelve 1 antes de revocar |
| SELECT del dueño de la vista en tabla base, ordinaria | DECLARE devuelve `42501` en tabla | DECLARE devuelve `42501` en tabla | FETCH devuelve 1, contraejemplo | FETCH devuelve 1 antes de revocar |
| Rename de índice parcial, invoker | Guard devuelve `CATEGORY_INDEX_MISMATCH` | FETCH devuelve 1, contraejemplo | FETCH devuelve 1, contraejemplo | FETCH devuelve 1 antes del rename |

Las 20 revocaciones confirmaron. El guard fresco detectó `COLUMN_CONTRACT_MISMATCH` al revocar al lector en la base. La vista invoker fresca devolvió `42501` y la ordinaria siguió accesible mediante los permisos de su dueño. Revocar el acceso a la vista o el permiso base del dueño de la vista ordinaria dejó el guard de tablas en verde, pero una consulta nueva devolvió `42501`. En el caso invoker tras DECLARE, el lector 17716 usó el snapshot `772:772:`, y la revocación del escritor 22196 confirmó entre DECLARE y FETCH. El mismo lector volvió a detectar la falta de permiso tras FETCH, aunque el portal había devuelto el agregado.

Los cinco renames confirmaron. El control entre LOCK y primer snapshot vio el XID del escritor en el snapshot `872:872:` y el guard rechazó antes de leer filas. Tras DECLARE, el lector 6364 retuvo ocho `ShareRowExclusiveLock` en vistas y bases. El escritor 14364 obtuvo `ShareUpdateExclusiveLock` en el índice 19324 y confirmó el cambio de nombre a `probe_legacy_renamed` sin esperar. Permanecieron los OID de las bases (19307, 19328, 19342, 19359), las vistas (19389, 19397, 19393, 19401), sus reglas (19392, 19400, 19396, 19404) y el índice 19324. La secuencia fue LOCK → snapshot `881:881:` → guard aprobado → DECLARE → commit del rename → FETCH → rollback. El guard en el snapshot anterior siguió aprobando tras FETCH, mientras que uno fresco devolvió `CATEGORY_INDEX_MISMATCH`. Los deltas de scans por OID base fueron 3, 1, 1 y 1, con el segundo por índice. El agregado devolvió un nodo directo y uno en el cierre.

Ambos controles sin DDL aprobaron. El esquema ajeno y la primera tabla temporal del escritor se crearon y confirmaron durante un portal activo, y FETCH completó. En el control de desconexión, el escritor 28472 esperó con `AccessExclusiveLock` pendiente en el OID 19661 y completó tras la terminación del lector 25720. Se confirmaron cero locks residuales de las sesiones del caso, cierre de cursores y desconexión. El worker verificó la eliminación de esquemas y roles de prueba, y el supervisor confirmó `job_empty=true root_removed=true`. El log local `A31825-81409aa671bf442ea3a34097fe5d1df8.log` contiene los 29 registros completos. Sintaxis y ejecución devolvieron 0.

## Interpretación y límites

- Las vistas conservaron sus dependencias y permitieron leer las bases esperadas. Los locks recursivos dejaron confirmar ACL y un cambio de estructura que el guard exige detectar. La estabilidad de los OID resultó insuficiente para sostener el contrato hasta rollback.
- **Versiones.** El binario disponible es 18.4. PostgreSQL 17.6 queda fuera de esta corrida. No se puede trasladar el resultado a los locks, permisos efectivos, contexto RLS ni política de conexión del entorno remoto. El requisito de TLS estricto del ejecutor permanece intacto. Este harness local solo prueba el mecanismo de base de datos sobre loopback.

## Ejecución manual desde PowerShell

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --check .\tests\personal-persistent-views.cjs
$syntaxExit = $LASTEXITCODE
"A31825_SYNTAX_EXIT=$syntaxExit"
if ($syntaxExit -ne 0) { throw 'Falló el chequeo del worker.' }
$powershellExe = (Get-Process -Id $PID).Path
$probeLog = Join-Path ([IO.Path]::GetTempPath()) ('A31825-' + [Guid]::NewGuid().ToString('N') + '.log')
& $powershellExe -NoProfile -File .\tests\run-personal-persistent-views.ps1 -NodeExecutable $nodeExe *> $probeLog
$probeExit = $LASTEXITCODE
"A31825_VIEWS_EXIT=$probeExit" | Add-Content -LiteralPath $probeLog
"A31825_LOG=$probeLog"
Select-String -LiteralPath $probeLog -Pattern '^VIEWS_SERVER ', '^VIEWS_CASE ', '^VIEWS_VERDICT ', '^PERSISTENT_VIEWS_EXPERIMENT_COMPLETE$', '^CONTINUITY_CLEANUP ', '^A31825_VIEWS_EXIT=' |
  ForEach-Object { $_.Line }
if ($probeExit -ne 0) {
  Get-Content -LiteralPath $probeLog -Tail 12 | Where-Object { $_ -notmatch '^VIEWS_PARTIAL_EVIDENCE ' }
}
```

`VIEWS_EVIDENCE` conserva PIDs, cronología, locks, snapshot, OID observados en el plan, contrato, ACL y deltas por caso. `VIEWS_PARTIAL_EVIDENCE` conserva la última evidencia si falla una aserción. El veredicto se lee de `VIEWS_VERDICT` y se contrasta con los marcadores de finalización, limpieza y salida. Salida 0 confirma que el worker terminó sus comprobaciones, incluso si encontró un contraejemplo.

# A3.18.17 — Protección de Categories frente a DDL concurrente

**BLOCKED.** Los locks de las cuatro tablas no fijan el nombre del esquema ni la identidad de los objetos que resolverá la consulta después del guard. Categories y Both siguen fuera de una futura autorización remota. No se implementó una protección parcial.

## Preflight

Se verificaron `DESKTOP-K0ISP59`, `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El working tree conserva las cinco modificaciones y siete rutas sin seguimiento históricas, el registro de auditoría y los informes A3.18.11–A3.18.16. Se revisaron esos informes, el ejecutor, los guards, el SQL y el harness `-SelectiveProbe`.

| Componente | SHA-256 verificado |
| --- | --- |
| Ejecutable selectivo | `b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61` |
| Módulo SQL selectivo | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| Comparador | `3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106` |
| Ciclo de sesión compartido | `8ae9f62d81cb366bee7c75f1d5156a306f0d037b75eaf17c9da655ca73021ee5` |
| Consultas compartidas | `7d772d207cdf7ad6bd0ea002bb29fd4126559276faba936f227971a28202a1ca` |
| Helper TLS | `c1f3e01c47701ec383826724b1ca88bee5062ab6118c69394e4a55e19b244627` |

El módulo intacto comprueba la huella del SQL final de Types `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd`. También siguen intactos Categories, sus guards y el resultado histórico A3.18.16. FINDING-019 continúa resuelto para la comparación estructural de Types.

## Contrato y modos de lock

Categories valida `public.tb_categories`, `public.tb_expenses`, `public.tb_expense_items` y `public.tb_incomes`. Comprueba relaciones ordinarias, ausencia de reglas, particiones y herencia, columnas, colaciones, claves y los índices parciales esperados. Después emite otro comando que nombra las tablas con el prefijo SQL `public`. El guard examina OID mediante joins de catálogo, pero el SELECT de datos no queda enlazado a esos mismos OID entre comandos.

`ACCESS SHARE` solo entra en conflicto con `ACCESS EXCLUSIVE`. `SHARE UPDATE EXCLUSIVE` entra en conflicto consigo mismo, con `SHARE`, `SHARE ROW EXCLUSIVE`, `EXCLUSIVE` y `ACCESS EXCLUSIVE`, y permite DML ordinario. `SHARE` bloquea `ROW EXCLUSIVE`, `SHARE UPDATE EXCLUSIVE`, `SHARE ROW EXCLUSIVE`, `EXCLUSIVE` y `ACCESS EXCLUSIVE`, y es compatible con otro `SHARE`. `SHARE ROW EXCLUSIVE` toma el conjunto de conflictos de `SHARE` y añade `SHARE` a ese conjunto. Incluso `ACCESS EXCLUSIVE` se aplica al objeto bloqueado. [Matriz oficial](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-TABLES)

En el primario, PostgreSQL permite `LOCK TABLE … IN SHARE MODE` dentro de una transacción de solo lectura si se tienen los privilegios. Los modos más fuertes tienen restricciones adicionales durante recuperación. El problema principal de este diseño no es una prohibición por `READ ONLY`. [Implementación 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/tcop/utility.c) · [Implementación 17.6](https://github.com/postgres/postgres/blob/REL_17_6/src/backend/tcop/utility.c) · [Permisos de LOCK](https://www.postgresql.org/docs/18/sql-lock.html)

| Operación | Cobertura y límite |
| --- | --- |
| `ALTER TABLE`, cambiar columna, tipo, nulabilidad o colación de columna | Las variantes relevantes que exigen `ACCESS EXCLUSIVE` se bloquean con `ACCESS SHARE` o `SHARE` sobre esa tabla. El modo depende del subcomando. |
| `DROP TABLE`, `ALTER TABLE RENAME` o mover la tabla de esquema | El lock de tabla protege ese OID frente al DDL directo que requiere `ACCESS EXCLUSIVE`. Renombrar el esquema contenedor es una operación distinta. |
| PK, UNIQUE y FK | Agregar PK o UNIQUE usa `ACCESS EXCLUSIVE`. Agregar FK usa `SHARE ROW EXCLUSIVE`, incluidos los lados pertinentes, y validar una restricción puede usar `SHARE UPDATE EXCLUSIVE`. `SHARE` bloquea esos modos y `ACCESS SHARE` deja pasar los dos últimos. |
| `CREATE INDEX` y `DROP INDEX` | La creación ordinaria toma `SHARE`; otro `SHARE` no impide crear un índice adicional. El drop ordinario del índice toma `ACCESS EXCLUSIVE` en la tabla. `SHARE ROW EXCLUSIVE` bloquearía también la creación ordinaria. |
| `CREATE INDEX CONCURRENTLY` y `DROP INDEX CONCURRENTLY` | El lock relevante del heap es `SHARE UPDATE EXCLUSIVE`. `ACCESS SHARE` permite que se inicien y no congela metadatos en fases intermedias. `SHARE` entra en conflicto desde la adquisición. Los índices parciales del guard son índices independientes y no pueden tratarse como si la protección de DROP CONCURRENTLY de una PK o UNIQUE se aplicara a ellos. |
| Particiones e inheritance | ATTACH y DETACH CONCURRENTLY toman `SHARE UPDATE EXCLUSIVE` en el padre. Añadir una relación INHERIT toma ese modo sobre el padre aunque el cambio se ejecute sobre otra tabla. `SHARE` sobre los objetos esperados cubre esos conflictos; `ACCESS SHARE` no. El guard actual rechaza esa topología y no admite incorporar descendientes. |
| Collation y guard de catálogo | Fijar el OID de la tabla protege el tipo y colación de su columna contra ALTER directo. Un lock de tabla no congela catálogos externos como `pg_database` o `pg_collation`. REFRESH actualiza metadatos de versión, no modifica por sí solo la colación efectiva ni reconstruye índices. El guard actual valida el OID de colación, no la versión del proveedor. |

Referencias de los modos: [ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html), [fuente 18.4 de ALTER e inheritance](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/tablecmds.c), [CREATE INDEX](https://www.postgresql.org/docs/18/sql-createindex.html), [DROP INDEX](https://www.postgresql.org/docs/18/sql-dropindex.html), [drop concurrente en el motor](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/catalog/index.c) y [ALTER COLLATION](https://www.postgresql.org/docs/18/sql-altercollation.html).

## Brecha que impide implementar

El motor implementa `ALTER SCHEMA … RENAME` actualizando `pg_namespace`, sin bloquear individualmente las tablas contenidas. Bajo los privilegios necesarios, una segunda sesión puede renombrar `public` y crear un esquema nuevo con ese nombre y relaciones homónimas. Los locks de la primera sesión permanecen en los OID originales. El parser puede resolver los nombres del SELECT posterior a otros OID después de invalidaciones de catálogo. Un esquema calificado sigue siendo una búsqueda por nombre. Esta secuencia es una inferencia del código fuente, pendiente de ensayo local. [Renombrado del esquema en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/commands/schemacmds.c) · [Resolución y revalidación de nombres en 18.4](https://github.com/postgres/postgres/blob/REL_18_4/src/backend/catalog/namespace.c)

La guarda inicial de sesión ya ejecuta un SELECT y puede fijar el snapshot antes de tomar locks. Repetir el mismo SELECT de catálogos bajo `REPEATABLE READ` no prueba que se vio un cambio cometido después del snapshot. Incluso con locks anteriores al primer SELECT y una comprobación de identidad posterior, queda la ventana del esquema antes de enlazar la sentencia de datos. Haría falta una estrategia que fije el namespace o un enlace demostrable a los OID validados. No se acreditaron permisos para una estrategia con locks de escritura sobre catálogos del sistema ni se adoptó un bloqueo global que amplíe el alcance. Un advisory lock solo coordina sesiones que lo respetan. [Aislamiento Repeatable Read](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-REPEATABLE-READ) · [Advisory locks](https://www.postgresql.org/docs/18/explicit-locking.html#ADVISORY-LOCKS)

Si se diseña una solución posterior, debe adquirir la protección de namespace y de los objetos antes de fijar el snapshot útil o demostrar que el snapshot es posterior a cualquier DDL previo. Debe usar nombres fijos y orden determinista, cotejar OID, clase y topología tras adquirir todos los locks, exigir que cada relación siga siendo una tabla ordinaria sin descendientes ni ancestros, y mantener la protección hasta rollback. Un timeout, cancelación o error en una tabla debe impedir toda lectura, incluso si se bloquearon otras anteriormente. No se seleccionó un mecanismo que cumpla estas condiciones.

## Pruebas y límites

Se intentó la suite del comparador en Codex. Node devolvió `EPERM` en `lstat C:\Users\user` antes de cargarla. Se detuvieron los intentos. No se escribieron pruebas de aceptación para una protección que no se implementó y no se inició PostgreSQL. Las pruebas A3.18.15 reportadas por el usuario corresponden al flujo intacto en PostgreSQL local 18.4. No se probó concurrencia en 18.4 ni en 17.6 en este incremento.

Para ejecutar la regresión manual, exclusivamente local:

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
foreach ($suite in @(
  '.\tests\postgres-signature-comparator.test.cjs',
  '.\tests\personal-selective-signature-diagnostics.test.cjs',
  '.\tests\personal-selective-readonly.test.cjs'
)) {
  & $nodeExe --test $suite
  $exitCode = $LASTEXITCODE
  "A31817_SUITE_EXIT=$exitCode FILE=$suite"
  if ($exitCode -ne 0) { throw "Falló $suite" }
}
$powershellExe = (Get-Process -Id $PID).Path
& $powershellExe -NoProfile -File .\scripts\run-personal-continuity.ps1 -NodeExecutable $nodeExe -SelectiveProbe
$harnessExit = $LASTEXITCODE
"A31817_HARNESS_EXIT=$harnessExit"
if ($harnessExit -ne 0) { throw 'Falló el harness local.' }
```

La regresión espera 18, 7 y 15 pruebas, respectivamente, y el harness espera salida 0 y `CONTINUITY_CLEANUP job_empty=true root_removed=true`. El ensayo futuro de concurrencia debe usar sesiones locales coordinadas, PID y `pg_locks` o `pg_blocking_pids`, con barreras explícitas y deadlines. Debe cubrir DDL previo y posterior al lock, columnas, constraints, índices ordinarios y concurrentes, topología, reemplazo mediante esquema, timeout, cancelación, fallo parcial y liberación por rollback y cierre. Ninguna de estas pruebas se declara aprobada.

No se abrió ninguna conexión a Supabase ni se ejecutó SQL remoto. Se conservó el ejecutor, incluida su selección técnica para el harness local. El bloqueo de Categories y Both para uso remoto sigue siendo una condición de autorización. No hubo cambios a datos, esquema, ACL o migraciones, ni stage, commit o push.

# A3.18 — Preflight remoto de Personal

**Veredicto `PREFLIGHT_BLOCKED` · 19 de noviembre de 2026**

## Preflight local

Se verificaron el host `DESKTOP-K0ISP59`, el checkout `C:\Users\user\Documents\Altscore\housemate-ai`, la rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` y el índice vacío.

- A1, una ruta modificada y cuatro nuevas. `tests/web-pending-proposal-concurrency.cjs`, `database/migrations/0063_reconcile_user_identifier_and_pending_proposal_version.sql`, `tests/a1-0063-migration-contract.cjs`, `tests/phase-4-a1-0063-convergence.sql` y `tests/phase-4-a1-0063-version.sql`.
- A3.6, cuatro rutas modificadas y tres nuevas. `package.json`, `scripts/run-sql-tests-supervisor.ps1`, `scripts/run-sql-tests.cjs`, `scripts/sql-test-job-supervisor.cs`, `scripts/sql-reference-catalog.cjs`, `scripts/sql-reference-catalog.sql` y `tests/sql-reference-catalog.test.cjs`.
- A3.17, cuatro rutas nuevas ya documentadas. `scripts/run-personal-continuity.ps1`, `tests/personal-continuity.cjs`, `tests/personal-continuity-fixture.cjs` y `tests/personal-continuity-format.cjs`.

A3.11, A3.12, A3.13, A3.15 y A3.16 proceden de los informes de conversación. A3.17 cuenta con los cuatro archivos anteriores y los resultados manuales del hilo. El catálogo local A3.6 y la captura histórica A3.8 se verificaron como archivos. Sus SHA-256 son, respectivamente, `a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc` y `bc8af040cf6f4d522a1653e46a5fe31a274193bdeaa45988e37150e59120b8ff`.

## Identidad y límite de conexión

La operación administrativa de lectura `get_project`, dirigida exclusivamente a `ikrnstbdpthdejiqrzoz`, devolvió el mismo ID y ref, el host `db.ikrnstbdpthdejiqrzoz.supabase.co` y estado `ACTIVE_HEALTHY`. La URL esperada es `https://ikrnstbdpthdejiqrzoz.supabase.co`. El host y ref administrativos quedaron corroborados. La URL efectiva de la aplicación local quedó sin verificar y no se inspeccionaron credenciales.

El único SQL ejecutado fue el control de sesión dirigido al mismo ref.

```sql
SELECT current_setting('transaction_read_only') AS transaction_read_only,
       current_setting('default_transaction_read_only') AS default_read_only,
       current_user AS effective_role;
```

**Control fallido.** La herramienta devolvió `transaction_read_only=off`, `default_read_only=off` y rol efectivo `postgres`. La consulta de diagnóstico fue exclusivamente de lectura. La sesión no ofreció la garantía requerida para ejecutar el inventario. No se amplió el acceso ni se sustituyó la conexión por un mecanismo de mayor privilegio.

## Comprobaciones suspendidas

| Control | Estado |
|---|---|
| Identidad del UUID `c231cdd1-9ee3-4291-9c12-9e7923532cba`, contraste de nombre y fecha | No ejecutado |
| Esquema vigente, divergencias y conteos de las ocho tablas A3.15 | No ejecutado |
| Cierre de membresías y perfiles, OWNER, vínculos Auth y unicidad de identificadores | No ejecutado |
| Movimientos, hijos, pertenencia, sumas exactas e invariantes diferidas | No ejecutado |
| Cierre de categorías, ancestros y colisiones entre origen y semillas | No ejecutado |
| Dependientes de recibos y propuestas, y correspondencia con metadata de Storage | No ejecutado |
| Catálogo vigente de dependencias operativas | No ejecutado |

A3.8 aporta evidencia histórica de FK compuestas de recibos y propuestas hacia gastos, y de perfiles hacia Auth. A3.9–A3.15 documentan consumidores de código, entre ellos Storage, Realtime y los flujos de WhatsApp y Web. Esa evidencia previa no acredita datos o consumidores actuales. X1–X8 siguen sin confirmar.

## Bloqueos y decisiones

El inventario requiere un mecanismo que acredite y mantenga una sesión de solo lectura contra el proyecto aprobado. La política de colisiones de categorías, `external_identifier`, recibos, propuestas y estado operativo sigue pendiente. También quedan pendientes la custodia y el alcance del respaldo de reversión.

No se consultaron filas del negocio, se descargaron objetos, se exportaron datos ni se hicieron mutaciones remotas. Este informe no autoriza captura, corte ni A3.19.

# A3.20 — Bootstrap consolidado y ensayo local

**Veredicto · `BLOCKED`.** El artefacto conserva las 62 migraciones y se generó correctamente. La ruta de base vacía se detendría por una precondición de 0030. El ensayo local tampoco pudo iniciar PostgreSQL desde Codex: Windows rechazó el token restringido de `initdb`. El preflight, la prueba de retirada y la verificación funcional están preparados. Ninguna prueba SQL de este incremento se ejecutó.

## Artefactos y orden

- [Ejecutor PowerShell](../../scripts/run-housemate-rebuild-rehearsal.ps1).
- [Bootstrap generado](<C:/Users/user/Documents/Codex/a320-8c120e91483040f2afc414d408575b3c/bootstrap-0001-0062.sql>) y [manifiesto](<C:/Users/user/Documents/Codex/a320-8c120e91483040f2afc414d408575b3c/bootstrap-manifest.json>).
- [Borrador de retirada A3.8](<C:/Users/user/Documents/Codex/a320-8c120e91483040f2afc414d408575b3c/historical-retirement-review.sql>). Contiene solo comentarios con las identidades históricas. Se verifican la huella y el ref de la fuente antes de generarlo.
- [Fixture de plataforma y retirada](../../tests/fixtures/a3-20/platform.sql), [caso adverso de RESTRICT](../../tests/fixtures/a3-20/retirement-negative.sql), [controles tras retirar](../../tests/fixtures/a3-20/retire.sql) y [verificación final](../../tests/fixtures/a3-20/verify.sql).

El bootstrap tiene SHA-256 `A3A3C85D44E0733BEA55B917FCC13D7EC12876D4E935F24E9EA12CB2C0530C4A`. Se comprobaron los 62 bloques, en orden y con el contenido intacto, y la coincidencia de sus huellas con A3.6. Se conservaron 59 pares de líneas `BEGIN;` y `COMMIT;`. No se observó `CREATE INDEX CONCURRENTLY`, `VACUUM`, `CREATE DATABASE` ni `ALTER SYSTEM` al revisar las migraciones del alcance. Una única sesión de `psql -X -v ON_ERROR_STOP=1` ejecuta los archivos con sus límites originales. Los marcadores APPLY y APPLIED acotan el fallo. Un fallo posterior a un COMMIT puede dejar migraciones previas confirmadas. 0063 queda fuera tanto de la generación como del procedimiento operativo. [psql 17](https://www.postgresql.org/docs/17/app-psql.html).

## Incompatibilidades concretas

1. **0030 exige seis hogares históricos.** La migración compara el número y el conjunto exacto de hogares y exige sus membresías de dueño. En base vacía la rama `Unexpected household inventory` es inevitable. El replay previo pasó porque el runner introdujo el [fixture histórico de 0030](../../tests/fixtures/0030_household_legacy_fixture.sql). No se añadió ese fixture al artefacto de ejecución. Hacerlo pasaría una prueba distinta e introduciría filas históricas sintéticas en un bootstrap que debe quedar vacío.
2. **El aprovisionamiento tiene una incompatibilidad de rol que debe probarse.** El flujo normal llama a `fn_provision_authenticated_user` mediante el rol `service_role`. La función de 0027 inserta la membresía sin especificar rol y 0030 establece `MEMBER` como default. La revisión no encontró una sustitución posterior de esa función en 0001–0062 que asigne `OWNER`. El ensayo exige dos hogares `Personal` separados, uno por cada usuario Auth existente, con dueño activo y repetición idempotente. La comprobación quedó sin ejecutar. [0027](../../database/migrations/0027_provision_authenticated_user.sql) · [0030](../../database/migrations/0030_household_membership_lifecycle.sql) · [Onboarding](../../modules/onboarding/provisioning.service.ts).

La corrección acotada para revisión es tratar la rama de reconciliación de 0030 como no aplicable únicamente cuando hogares y membresías estén realmente vacíos, preservando toda su DDL y el rechazo del caso mixto. El flujo de onboarding debe asignar `OWNER/ACTIVE` al creador en su inserción original, manteniendo la idempotencia. Como ambas correcciones cambiarían el contrato ejecutado, necesitan una decisión explícita sobre cómo versionarlas. Este incremento conserva las migraciones originales e identifica el punto exacto de intervención. No propone cargar hogares compartidos ni asignar dueños mediante cambios manuales posteriores.

## Ensayo y comando local

Desde Codex, `initdb.exe` 18.4 salió con código 1. El [log](<C:/Users/user/Documents/Codex/a320-eed419be59cd478da4f8bd19c03904ea/rehearsal.log>) registra `could not create restricted token` (87), `could not re-execute with restricted token` (3) y un fallo al crear el directorio desde `CodexSandboxOffline`. No apareció `postmaster.pid` y el ejecutor no alcanzó `pg_ctl start`. Se detuvo la vía de ejecución y no se buscó un entorno alternativo.

En PowerShell fuera de Codex, este comando ejecuta solo sobre un clúster desechable propio, con puerto de loopback y comprobación de su directorio de datos. Con los archivos actuales debe servir para reproducir el bloqueo de 0030 en una base vacía. El log permanece en el directorio que imprime el ejecutor.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\run-housemate-rebuild-rehearsal.ps1 `
  -PgBin 'C:\Program Files\PostgreSQL\18\bin' `
  -EvidenceParent 'C:\Users\user\Documents\Codex' `
  -HistoricalGraph 'C:\Users\user\Documents\Codex\housemate-a3.8-dependency-evidence-2026-11-19.json'
```

El ensayo prepara dos usuarios Auth, los roles de aplicación, dependencias mínimas de Auth y Storage y una publicación con un miembro intencionalmente ajeno. Verifica 28 tablas, seis enums, ausencia esperada de secuencias, dominios y procedimientos propios, FK de Auth, constraints validados, índices parciales, trigger de versión, RLS, políticas y ACL del aprovisionamiento. Compara los 134 registros de categorías contra el manifiesto y evita ejecutar la seed global de hogares. Comprueba el RPC con el rol real de aplicación dentro de una transacción revertida. Un dump local de solo esquema antes y después compara todas las definiciones visibles, incluidas funciones, índices, triggers y ACL. Como el bootstrap se detuvo antes del primer paso SQL, ninguno de esos controles tiene resultado todavía.

El ensayo incluye un dependiente ajeno deliberado y exige que RESTRICT rechace la retirada. El lote local opera sobre identidades enumeradas en el fixture, retira políticas y triggers propios antes de las rutinas, después tablas en un grupo RESTRICT para conservar las aristas internas y finalmente tipos. Solo retira el miembro explícito de Notifications de la publicación. Se verifica preservación de Auth, Storage y del miembro ajeno. Los marcadores `A320_RESTRICT_NEGATIVE_PASS`, `A320_RESTRICT_RETIREMENT_PASS`, `A320_VERIFICATION_AND_PROVISIONING_PASS` y `A320_CLEAN_AND_REBUILT_SCHEMA_MATCH` quedan reservados para corridas efectivas. [Dependencias en PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-depend.html).

La revisión estática del SQL 0001–0062 no identificó sintaxis que exija PostgreSQL 18. La precondición de 0030 es independiente de la versión. El ensayo en 18.4 añadiría evidencia funcional, pero el build gestionado 17.6.1.155 conserva riesgo residual en ACL, dependencias de Auth, Realtime y funciones con resolución de nombres. El fixture acredita la semántica local de la publicación y sus miembros. La entrega de eventos por el servicio Realtime queda para una comprobación posterior. No se instaló otro entorno.

## Ledger y ventana operativa futura

No ejecutar esta sección en A3.20. Proyecto único `ikrnstbdpthdejiqrzoz`. No usar un proyecto enlazado implícito, ni operar sobre el proyecto independiente `portfolio`. Conservar el backup de contingencia sin restaurarlo.

1. **Preflight autorizado.** Tomar el inventario del ref autorizado, con TLS y comprobación de propiedad, dependencias, ACL, miembros de publicación y ledger. Exportar solo la proyección autorizada del ledger a evidencia separada. Congelar escritores, consumidores y publicación de migraciones desde antes de la retirada hasta el cierre. Antes de ejecutar, comprobar que cada versión del working directory de despliegue corresponde exactamente a un manifiesto y que ese working directory solo expone 0001–0062. Mantener fuera 0063 y el propio artefacto consolidado.
2. **Retirada y replay.** Conciliar el borrador histórico con el catálogo reciente. Rechazar cambios inesperados, dependientes ajenos y membresía implícita de Notifications. Ejecutar la retirada aprobada en transacción, sin modificar schemas, roles, Auth, Storage, extensiones o publicaciones administradas. Ejecutar una vez el bootstrap aprobado, cargar únicamente categorías, validar catálogo y aprovisionar un hogar por usuario únicamente por el flujo normal. Mantener el tráfico detenido y el ledger previo intacto si algo falla. No reanudar por el último marcador sin una decisión sobre el estado parcialmente confirmado.
3. **Conciliar después de validar.** Con la CLI v3 fijada y el directorio de despliegue aprobado, usar `supabase migration list --remote=ikrnstbdpthdejiqrzoz` para cotejar los IDs efectivos con 0001–0062 y el log de ejecución. Conservar las filas ya alineadas. Para cada ID ausente cuya ejecución y resultado estén verificados, usar `supabase migration repair <id-validado> --status applied --remote=ikrnstbdpthdejiqrzoz`, con confirmación interactiva. Si existen filas ajenas o IDs alternativos, resolver su procedencia y equivalencia antes de aceptar el ledger. Una fila histórica demostrada como obsoleta solo se retira con aprobación expresa mediante `--status reverted`. No tocar 0063 ni limpiar la tabla completa. El comando repair registra versiones y no ejecuta sus SQL. El mapeo exacto a las filas reales queda pendiente del preflight porque aquí no se consultó el ledger.
4. **Cerrar el corte.** Volver a listar y exigir correspondencia uno a uno para las 62 versiones validadas y cero pendientes dentro del alcance. Comprobar con `supabase db push --dry-run --remote=ikrnstbdpthdejiqrzoz` desde el mismo directorio auditado antes de reactivar automatizaciones. Un replay inesperado, versión sin conciliar o una validación funcional fallida mantiene la ventana cerrada. Guardar manifiesto y logs sin secretos.

[Supabase migration repair](https://supabase.com/docs/reference/cli/supabase-migration-repair) · [Plan de dependencias A3.19](a3-19-clean-rebuild-plan.md).

No hubo conexiones remotas, restauración, cambios de credenciales, staging, commit ni push. Los cambios de este incremento se limitan al ejecutor de ensayo, sus fixtures y este informe.

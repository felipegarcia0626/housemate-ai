# A3.21 — Reconstrucción vacía y aprovisionamiento OWNER

**Veredicto · `READY_FOR_REBUILD_REVIEW`.** La variante de base vacía y la migración 0064 aprobaron el ensayo local en PostgreSQL 18.4. Este veredicto alcanza la revisión de la candidata. El bootstrap canónico conserva 0030 y sigue bloqueado en base vacía. Para promover la variante aún hay que aprobar su versión y la conciliación del ledger.

## 0030 y el ledger

El bloque `DO` de [0030](../../database/migrations/0030_household_membership_lifecycle.sql) es la parte que exige seis hogares exactos. Valida el conjunto completo de IDs y un miembro dueño por hogar, inicializa las membresías existentes como `MEMBER/ACTIVE`, asigna los seis `OWNER` y comprueba que no queden valores nulos. La DDL anterior y posterior añade columnas, `NOT NULL`, defaults, restricciones y el índice parcial que impide dos dueños activos. Las funciones de creación, invitación, transferencia, salida y retiro, con sus ACL, también se necesitan en una base vacía.

La reconstrucción del único proyecto aprobado está decidida. La ausencia de otras instalaciones dependientes del historial y la reconciliación previa del ledger siguen sin acreditarse. A3.20 pospone las reparaciones del ledger hasta verificar lo que efectivamente se ejecutó. Por ello preservé el archivo canónico y su huella. [Plan de ledger A3.20](a3-20-consolidated-rebuild.md) · [Supabase migration repair](https://supabase.com/docs/reference/cli/supabase-migration-repair).

El [guard de ensayo](../../tests/fixtures/a3-21/0030-empty-path.sql) retorna del bloque `DO` únicamente si ambas tablas están vacías. Estado histórico sigue el bloque original byte por byte. Un estado parcial entra al bloque original, falla su validación y revierte la transacción de 0030. El generador exige la huella exacta de 0030 y un único punto de inserción. Para promover la variante habría que aprobar previamente qué instalaciones y registros del ledger se ven afectados y cómo se identificará el SQL realmente ejecutado. El resultado de la variante local no habilita registrar que se ejecutó el archivo histórico intacto. Si se conserva el archivo histórico, hará falta aprobar y versionar explícitamente el artefacto de bootstrap para bases vacías y el mapeo de su versión. Una migración posterior a 0030 llega demasiado tarde para resolver el rechazo.

## Aprovisionamiento

| Flujo | Asignación y efecto |
| --- | --- |
| Onboarding desde Auth | La ruta valida el cuerpo y el servicio toma el ID de la sesión Auth. Llama al RPC por el cliente administrativo. [0064](../../database/migrations/0064_provision_personal_household_owner.sql) reemplaza la función de 0027 para escribir `OWNER/ACTIVE` solo en la membresía del hogar recién creado. Conserva el contrato JSON, el bloqueo del perfil y la rama de recuperación. |
| Creación de hogar adicional | La función de 0028 se reemplaza en 0030. El camino vigente con clave de idempotencia ya escribe `OWNER/ACTIVE` de forma explícita. |
| Invitación | La inserción de 0029 fue reemplazada por los flujos posteriores. 0030, 0032 y la implementación interna de 0033 asignan `MEMBER/ACTIVE` al invitado y preservan un rol OWNER existente. 0038 añade idempotencia de creación de la invitación y no altera la asignación de aceptación. |
| Recuperación | Si el perfil ya tiene membresía, 0064 devuelve sus IDs sin crear ni promover filas. La transferencia de dueño sigue siendo una operación explícita separada. |

El default de membresía permanece `MEMBER/ACTIVE`. Se conservan la unicidad de perfil Auth y de miembro por hogar, la FK y el índice de dueño activo. 0064 usa `CREATE OR REPLACE` con la misma identidad, `SECURITY DEFINER` y `search_path`. Mantiene el dueño y las ACL vigentes, incluidas las restricciones de ejecución establecidas en 0027. No actualiza membresías existentes ni concede nuevos permisos. `Personal` se usa como nombre solicitado de un hogar propio por usuario en las pruebas. [Onboarding](../../modules/onboarding/provisioning.service.ts) · [CREATE FUNCTION](https://www.postgresql.org/docs/17/sql-createfunction.html).

## Artefactos y verificación

El [bootstrap canónico](<C:/Users/user/Documents/Codex/a320-40eb36b08e2b4b26bd67397bd13276a1/bootstrap-0001-0062.sql>) regenerado tiene la misma huella `A3A3C85D44E0733BEA55B917FCC13D7EC12876D4E935F24E9EA12CB2C0530C4A` que A3.20. La [variante local](<C:/Users/user/Documents/Codex/a320-40eb36b08e2b4b26bd67397bd13276a1/bootstrap-0001-0062-A321-REHEARSAL.sql>) y su [manifiesto](<C:/Users/user/Documents/Codex/a320-40eb36b08e2b4b26bd67397bd13276a1/a321-rehearsal-manifest.json>) registran hashes distintos. Se verificaron 62 bloques en ambos artefactos, sus cuerpos en orden y la división de ensayo de 29 migraciones anteriores a 0030 y 32 posteriores. Cada cuerpo de la variante coincide con su fuente, con la única inserción documentada en 0030. Ambos artefactos excluyen 0063 y 0064. El ejecutor de ensayo aplica 0064 por separado después de 0062.

| Prueba preparada | Aserción |
| --- | --- |
| Base vacía | Replay hasta 0062, aplicación separada de 0064, carga de 134 categorías, integridad de FK, roles y restricciones. |
| Fixture histórico | Reutiliza el fixture existente, verifica seis hogares, 12 membresías, los seis IDs dueños activos y el índice parcial. Solo se carga en su base de prueba. |
| Estado parcial | Hace que 0030 rechace un hogar sin membresías y comprueba que la transacción no dejó las columnas nuevas ni alteró los datos. |
| Onboarding | Dos usuarios Auth generan hogares Personal distintos como OWNER/ACTIVE. Repetir mantiene el mismo hogar y la misma membresía. |
| Invitación, recuperación y RLS | La aceptación repetida conserva un MEMBER/ACTIVE y la recuperación de onboarding no lo promueve. Verifica dos membresías en un hogar, acceso al RPC limitado al rol de servicio y visibilidad de la notificación solo para su propietario. |

El [intento desde Codex](<C:/Users/user/Documents/Codex/a320-6f2486832c0e42f9b7515e3fc66cd0a2/rehearsal.log>) se detuvo en `initdb` por permisos de Windows, antes de iniciar PostgreSQL. En la corrida manual posterior se verificó el servidor PostgreSQL 18.4 en loopback con `wal_level=logical`. El [log del ensayo](<C:/Users/user/Documents/Codex/a320-20ba0cf67c70475d8336208a6cc8da7b/rehearsal.log>) contiene `A321_HISTORICAL_PASS`, `A321_PARTIAL_REJECTED_AND_ROLLED_BACK`, `A320_VERIFICATION_AND_PROVISIONING_PASS` y `A321_INVITATION_AND_RLS_PASS`. El [log del caso parcial](<C:/Users/user/Documents/Codex/a320-20ba0cf67c70475d8336208a6cc8da7b/partial-0030.log>) conserva el rechazo esperado. El [manifiesto de la corrida](<C:/Users/user/Documents/Codex/a320-20ba0cf67c70475d8336208a6cc8da7b/a321-rehearsal-manifest.json>) coincide con los hashes de la candidata auditada.

La salida manual terminó con `A321_LOCAL_COMPATIBILITY_PASS`. El log del servidor confirmó el apagado y se verificó la ausencia de `postmaster.pid`. Esta corrida ejercitó el fixture local y el RPC de aprovisionamiento. La ejecución en el build gestionado 17.6.1.155 y la reconciliación efectiva del ledger siguen pendientes.

## Comando manual

Ejecutar desde PowerShell normal en Windows con permiso para iniciar PostgreSQL 18 local. El runner exige una sesión sin variables heredadas `PG*` ni `LD_PRELOAD`. No requiere `DATABASE_URL` ni credenciales, y no lee los secretos del proyecto. Arranca un clúster propio en loopback y comprueba su directorio antes de ejecutar SQL.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
if (Get-ChildItem Env: | Where-Object Name -Match '^(PG|LD_PRELOAD$)') {
  throw 'Abre una sesión limpia para el ensayo local antes de continuar.'
}
& .\scripts\run-housemate-rebuild-rehearsal.ps1 -A321 `
  -PgBin 'C:\Program Files\PostgreSQL\18\bin' `
  -EvidenceParent 'C:\Users\user\Documents\Codex'
```

La salida debe mostrar `A320_EVIDENCE`, `A320_SERVER` y `A321_LOCAL_COMPATIBILITY_PASS`. En `rehearsal.log` deben aparecer `A321_HISTORICAL_PASS`, `A321_PARTIAL_REJECTED_AND_ROLLED_BACK`, `A320_VERIFICATION_AND_PROVISIONING_PASS` y `A321_INVITATION_AND_RLS_PASS`. El error de inventario de la prueba parcial solo se acepta en `partial-0030.log`, con salida 3 y rollback verificado. Detenerse si falla `initdb`, falta un marcador, cambia la identidad local o aparece cualquier otro error. Conservar los logs y no intentar usar un endpoint remoto.

No hubo conexión remota, cambios en credenciales o Supabase, restauración, retirada de objetos, staging, commit ni push.

# A3.42 — Captura de Personal y ensayo local de restauración

**Veredicto `PASS_PERSONAL_CAPTURE_AND_LOCAL_RESTORE`.** El operador completó la única sesión remota autorizada. La captura de `Personal` contiene un hogar, un perfil asociado y una membresía `OWNER / ACTIVE`. Se verificaron el cierre de la sesión, el rollback y las tres huellas. El ensayo aplicó A3.24 en PostgreSQL 17.12, superó los 15 controles y eliminó el clúster temporal.

## Alcance y esquema comprobados

Se comprobaron el runbook, el ensayo A3.24, el inventario R3, la reconciliación de dependencias y los ensayos A3.38–A3.40. El SHA-256 del manifiesto A3.24 es `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB`. El del SQL sellado es `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC`. Corresponden a 0001–0062 y 0064, con la variante sellada de 0030 y exclusión de 0063. R3 identificó PostgreSQL 17.6 en la base `postgres` y el rol de sesión `postgres`. Esto acredita la sesión histórica R3. La sesión A3.42 registrará su propio resultado. [Runbook A3.41](a3-41-rebuild-runbook.md) · [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [R3](a3-25-remote-readonly-inventory.md) · [A3.37](a3-37-object-dependency-privilege-reconciliation.md) · [A3.38](a3-38-isolated-privilege-rehearsal.md) · [A3.39](a3-39-notification-privilege-reconciliation.md) · [A3.40](a3-40-notification-correction-versioning.md).

Se verificaron las huellas del catálogo original `remote.jsonl` y el catálogo sellado `local-baseline.jsonl`, en `%LOCALAPPDATA%\HouseMateBackups\A325-R3`. Sus SHA-256 son `EB8E2B4E311867A325416398F73052F5331851A8D9A124F9CBE986D976F2815B` y `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF`. Se compararon las columnas, sus tipos, su nulabilidad y las restricciones de las tres tablas de continuidad.

| Entidad | Columnas exportadas | Selección y relaciones |
| --- | --- | --- |
| `public.tb_households` | `id uuid`, `name text`, `created_at timestamptz` | Exactamente una fila con nombre literal `Personal`. Debe coincidir con el UUID acreditado en A3.41. La fecha se preserva como dato histórico. |
| `public.tb_household_members` | `id uuid`, `household_id uuid`, `user_id uuid`, `display_name text`, `created_at timestamptz`, `role text`, `status text` | Todas las filas de ese UUID de hogar. PK `id`, FK a hogar y perfil, unicidad por hogar/usuario, `OWNER` o `MEMBER`, `ACTIVE`, `LEFT` o `REMOVED`, máximo un `OWNER` activo. |
| `public.tb_users` | `id uuid`, `display_name text`, `external_identifier text`, `created_at timestamptz`, `auth_user_id uuid` | Una fila por cada UUID de usuario distinto referenciado. El nombre visible es obligatorio. El identificador externo es obligatorio en R3, único y se utiliza en el contrato de identidad documentado. A3.24 lo admite nulo. Se conserva el identificador original y el vínculo Auth, incluido NULL, cuando corresponda. |

Las fechas históricas y los nombres visibles se conservan según A3.41. La lectura se limita a las tres proyecciones explícitas. Se excluyen otros hogares y sus membresías, datos financieros, notificaciones y contenido de Auth, Storage y Realtime. La revisión remota de metadatos se limita a la estructura de las tres tablas. El ensayo sustituye únicamente los padres de la FK Auth por filas sintéticas en el clúster descartable, usando los UUID referenciados por los perfiles y un dominio de prueba. La existencia y persistencia de las filas de Auth alojadas quedan fuera de este ensayo. [DDL inicial](../../database/migrations/0001_initial_persistence.sql#L34) · [FK Auth de 0026](../../database/migrations/0026_link_users_to_supabase_auth.sql#L3) · [Roles y estados de 0030](../../database/migrations/0030_household_membership_lifecycle.sql#L34) · [Nulabilidad de 0050](../../database/migrations/0050_nullable_tb_users_external_identifier.sql) · [Continuidad A3.41](a3-41-rebuild-runbook.md#L83).

## Ejecución manual autorizada

Desde Windows PowerShell habitual con el mismo usuario de R3, la configuración E2E de HouseMate y el `DATABASE_URL` aprobado ya presentes. La CA debe estar en `Downloads\prod-ca-2021.crt`. Se verificó localmente que el certificado tiene la huella esperada `807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA` y que el cliente y libpq son 17.12. [Ejecutor](../../scripts/run-a342-personal-continuity.ps1) · [Validación TLS reutilizada](../../scripts/a325-tls-diagnostic.ps1).

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\run-a342-personal-continuity.ps1 -Capture
```

El cliente usa únicamente el Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432` con la ruta de rol del proyecto `ikrnstbdpthdejiqrzoz`. Libpq recibe `verify-full`, la CA aprobada, el hostname original y una sola IPv4 de transporte. El proyecto independiente `portfolio` queda fuera de alcance. El ejecutor reserva el directorio antes de iniciar un único `psql` y bloquea las repeticiones. Un intento fallido consume el permiso. Conservar el estado y detenerse si el comando falla.

El primer comando SQL es `BEGIN READ ONLY`. La transacción usa una sola instantánea `REPEATABLE READ` y limita los tiempos de espera. La consulta de identidad precede las lecturas de metadatos y datos. Se validan base, roles, modo de transacción, aislamiento, PostgreSQL 17, dirección, puerto y estado de recuperación. El control de RLS de sesión hace fallar una lectura susceptible de filtrado por política, para evitar una captura parcial silenciosa. Se comprueban columnas y tipos, el nombre único con UUID esperado, los estados y roles, la unicidad y las referencias entre las tres proyecciones.

Solo se publica el manifiesto de captura completo después de recibir `ROLLBACK` de PostgreSQL y ver que el proceso cliente terminó con código 0. Los tres archivos separados se cifran mediante DPAPI para el usuario de Windows. Una prueba con datos sintéticos bajo el proceso de Codex devolvió un error de perfil de usuario no cargado. El ejecutor prueba el cifrado y descifrado con el perfil interactivo antes de cualquier conexión. En `%LOCALAPPDATA%\HouseMateBackups\A342-Personal`, `capture-run.json` conserva identidad, tiempos, código de salida, confirmación de cierre y rollback, conteos, conteos por rol/estado y SHA-256 de los archivos cifrados. El ejecutor retiene los datos y los errores sin sanitizar exclusivamente en memoria. El directorio y los datos cifrados permanecen fuera del repositorio.

Cuando el primer comando termine con `A342_CAPTURE=COMPLETE`, ejecutar la restauración desde la misma cuenta, que puede descifrar los archivos:

```powershell
& .\scripts\run-a342-personal-continuity.ps1 -RestoreLocal
```

La restauración comprueba el manifiesto, los archivos DPAPI, las huellas y los conteos antes de iniciar un clúster nuevo. Usa PostgreSQL 17.12 con SCRAM y escucha exclusiva en `127.0.0.1`. Antes de aplicar SQL verifica PID, directorio de datos, puerto, versión y base nueva. Carga el fixture de plataforma local y el SQL sellado de A3.24. Luego restaura hogar, padres Auth sintéticos, perfiles y membresías dentro de una transacción. Evalúa la misma matriz dos veces, revierte la transacción y elimina solamente el clúster creado para el intento. El directorio de evidencia conserva un JSON de ejecución y un CSV que registra el resultado individual de ambas pasadas. Las operaciones locales no reutilizan la instancia habitual de HouseMate. [Fixture de plataforma](../../tests/fixtures/a3-20/platform.sql) · [Carga y pruebas de integridad](../../scripts/a342-personal-local-restore.sql).

## Resultado de la captura y custodia

El operador ejecutó el comando el 2 de diciembre de 2026 entre las 18:46:33 y las 18:46:36 (UTC−5). El cliente y libpq 17.12 usaron el Session Pooler aprobado en el puerto 5432 con TLS `verify-full` y el rol de enrutamiento `postgres.ikrnstbdpthdejiqrzoz`. La sesión reportó base y roles `postgres`, backend PID `3487700`, `transaction_read_only=on`, aislamiento `repeatable read` y recuperación desactivada. Versión `PostgreSQL 17.6 on x86_64-pc-linux-gnu, compiled by gcc (GCC) 15.2.0, 64-bit`, con `server_version_num=170006`. El manifiesto registró `CAPTURE_COMPLETE`, código 0, `rollback=true`, `closed=true` y `errorKind=none`. El ejecutor efectuó solo controles transaccionales, lecturas autorizadas y `ROLLBACK`. Hubo una sesión remota del operador y cero escrituras remotas.

La captura registró una fila de hogar, una de perfil y una de membresía. La única membresía era `OWNER / ACTIVE`. La selección no aplicó filtro por estado. Los estados `LEFT` y `REMOVED` tuvieron cero filas en la instantánea y por tanto no se ejercitaron con datos reales en el ensayo.

Se comparó el SHA-256 de cada archivo cifrado con el valor registrado, sin descifrar los archivos durante esta revisión. Todos los artefactos se conservan en `%LOCALAPPDATA%\HouseMateBackups\A342-Personal`.

| Archivo | SHA-256 verificado |
| --- | --- |
| `households.json.dpapi` | `A79F66F6F12B3217F8EAD87998F02CB4B0FC7FF37F2D992D0FD2F8F1BE564BC9` |
| `profiles.json.dpapi` | `A12EAD13E50F87F752703278E8D5B0C56BD3C5001FCF200CA486503B0DE3C102` |
| `memberships.json.dpapi` | `AC1375318DCD588CBC26CC022BCB8EF56BB3964A484EA285C93B34CC5B2C0E73` |
| `capture-run.json` | `D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431` |
| `A342-Restore-bafaaa49b9dc44aba51b02b78ede6157.json` | `47F87CDB62A02EC2C1F4D4ECE557295837EC0BE75D1B8697898FB1A07AF484DF` |
| `A342-Restore-bafaaa49b9dc44aba51b02b78ede6157.csv` | `DC3D16DE4C604BFD6AC7588B1B4F15823B2D9897DA3555DEE01EA620F770B2EA` |

## Resultado de la restauración local

El clúster descartable ejecutó `PostgreSQL 17.12 on x86_64-windows, compiled by msvc-19.44.35230, 64-bit` con escucha en `127.0.0.1:61963`. El manifiesto confirmó `baselineComplete=true`, `RESTORE_CHECKS_COMPLETE`, código 0 y `rollback=true`. Se verificaron el indicador `clusterRemoved=true` y la ausencia del directorio temporal. Los resultados individuales proceden de la matriz CSV conservada.

| Prueba | Primera pasada | Segunda pasada |
| --- | --- | --- |
| Conteo de hogares | 1 | 1 |
| Conteo de perfiles | 1 | 1 |
| Conteo de membresías | 1 | 1 |
| Un único hogar `Personal` | Pasa | Pasa |
| Perfil único | Pasa | Pasa |
| Notificaciones vacías | Pasa | Pasa |
| Campos del hogar iguales a la captura | Pasa | Pasa |
| UUID original del hogar | Pasa | Pasa |
| Vínculos Auth resueltos en el fixture local | Pasa | Pasa |
| Relaciones válidas de membresía a hogar y perfil | Pasa | Pasa |
| Cero membresías de otros hogares | Pasa | Pasa |
| Restricciones e índices válidos | Pasa | Pasa |
| UUID y campos del perfil iguales a la captura | Pasa | Pasa |
| UUID, rol, estado y campos de membresía iguales a la captura | Pasa | Pasa |
| Segunda validación sin cambios | Pasa | Pasa |

Las filas Auth del ensayo sirven como padres sintéticos para la FK. La verificación de Auth alojado, la ejecución del rebuild y la apertura de tráfico quedan fuera del alcance de este resultado.

## Cierre local

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Al inicio había nueve archivos rastreados modificados y 118 sin seguimiento. A3.42 añade este informe, el ejecutor PowerShell y la plantilla SQL de restauración. Se verificó el parser de Windows PowerShell 5.1 sin invocar el ejecutor, se revisó el alcance del SQL y se compararon las huellas de los 127 archivos preexistentes. El índice permanece vacío. No hubo staging, commit ni push.

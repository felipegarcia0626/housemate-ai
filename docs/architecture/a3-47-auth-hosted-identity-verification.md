# A3.47 — Verificación remota única de continuidad Auth

**Veredicto `PASS_AUTH_HOSTED_IDENTITY_VERIFIED`.** El operador completó la única sesión de solo lectura autorizada en HouseMate. Confirmó que la cuenta Auth alojada sigue presente y elegible y que coincide con el perfil, el hogar `Personal` y la membresía `OWNER / ACTIVE` de la captura. El ejecutor confirmó rollback y cierre. Codex cotejó la evidencia cifrada sin descifrarla, y no abrió conexiones adicionales.

## Alcance y preflight

Proyecto autorizado `ikrnstbdpthdejiqrzoz`, URL `https://ikrnstbdpthdejiqrzoz.supabase.co`. El ejecutor exige el Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432`, la base `postgres`, el rol de enrutamiento del proyecto y TLS `verify-full` con la CA fijada. Usa un solo cliente y una dirección del hostname aprobado. El proyecto `portfolio` queda excluido. No hay DDL, DML, cambios de permisos, despliegue ni escritura de datos. La reserva original de A3.45 permanece intacta. [A3.45](a3-45-auth-hosted-identity-verification.md) · [Validación local A3.46](a3-46-executor-local-validation.md).

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Se registraron las huellas de los cambios preexistentes. Se cotejaron los sellos de A3.24 y 0065 contra el manifiesto de extensión y las huellas de la captura contra A3.42.

| Artefacto | SHA-256 verificado |
| --- | --- |
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed A3.24 | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Migración 0065 | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |
| Manifiesto de captura A3.42 | `D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431` |
| Hogar cifrado | `A79F66F6F12B3217F8EAD87998F02CB4B0FC7FF37F2D992D0FD2F8F1BE564BC9` |
| Perfil cifrado | `A12EAD13E50F87F752703278E8D5B0C56BD3C5001FCF200CA486503B0DE3C102` |
| Membresía cifrada | `AC1375318DCD588CBC26CC022BCB8EF56BB3964A484EA285C93B34CC5B2C0E73` |

A3.44 acreditó de forma local que `auth_user_id` está presente, es válido y pertenece al perfil referenciado por la membresía capturada. El ejecutor repite las comprobaciones de integridad y descifra en memoria con la cuenta original antes de iniciar el cliente. [Captura A3.42](a3-42-personal-continuity-capture.md) · [Resultado A3.44](a3-44-local-auth-identity-verification.md).

## Ejecución del operador

El operador ejecutó el siguiente comando desde el PowerShell normal de la cuenta que creó A3.42, con el `DATABASE_URL` aprobado y la CA `prod-ca-2021.crt`. El intento ya se consumió:

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\verify-a345-auth-hosted-identity.ps1 -A347
```

La opción `-A347` seleccionó la autorización de un solo uso. Se verificó localmente que la reserva vacía `%LOCALAPPDATA%\HouseMateBackups\A347-Auth-Hosted.attempt` existe y que la reserva anterior de A3.45 se conserva. El ejecutor no reintenta ni cambia de destino.

La primera sentencia SQL es `BEGIN READ ONLY`. La guarda explícita de `transaction_read_only` precede la consulta de identidad del servidor. La identidad de la sesión se comprueba antes del catálogo y las lecturas. El ejecutor conserva SQLSTATE, las líneas de stderr reducidas a severidad y SQLSTATE, y el conteo de líneas omitidas por privacidad. Confirma el rollback únicamente si recibió evidencia de inicio y de la respuesta explícita a `ROLLBACK`. [Ejecutor](../../scripts/verify-a345-auth-hosted-identity.ps1) · [Protocolo SQL](../../scripts/a345-auth-hosted-identity.sql).

## Resultado remoto

| Control | Estado |
| --- | --- |
| Número de sesiones A3.47 | `sessionCount=1`. |
| Destino y versión | `destinationVerified=true`. HouseMate `ikrnstbdpthdejiqrzoz`, base `postgres`, Session Pooler y TLS `verify-full` exigidos por el ejecutor. PostgreSQL 17.6, `serverVersionNumber=170006`. |
| Transacción | `transactionStarted=true` y `readOnly=true`. El protocolo confirmó `BEGIN READ ONLY` y `transaction_read_only=on` antes de las lecturas. |
| Cuenta Auth única, presente y elegible | `count=1`, `matchesCapture=true` y `eligible=true`. Ambas columnas opcionales estaban presentes. `notDeleted=true` y `notBanned=true`. |
| Correo | `emailPresent=true` y `emailConfirmed=true`. |
| Vínculo del perfil | `exists=true`, `authUnique=true` y `matchesCapture=true`. |
| Hogar y membresía | `uniqueName=true`, `householdMatches=true`, `membershipMatches=true`, `uniqueActiveOwner=true` y `uniqueProfileMembership=true`. |
| Rollback y cierre | `rollback=true`, `closed=true` y `exitCode=0`. |
| Diagnósticos | Sin SQLSTATE ni stderr, cero líneas omitidas, `clientError=false` y `failureStage=null`. |
| Escrituras remotas | Ninguna. La sesión ejecutó exclusivamente los controles y lecturas de solo lectura y el `ROLLBACK` explícito. |

El resultado acredita las relaciones alojadas durante esa instantánea. La causa exacta del intento previo A3.45 sigue indeterminada. Esta comprobación no ejercitó un inicio de sesión ni verificó un despliegue posterior, un rebuild o la apertura de tráfico. La autorización A3.47 queda consumida.

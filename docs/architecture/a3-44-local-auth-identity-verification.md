# A3.44 — Verificación local de identidad capturada en A3.42

**Veredicto `PASS_LOCAL_AUTH_IDENTITY_VERIFIED`.** El operador ejecutó el validador desde la cuenta Windows original y confirmó que el único perfil capturado tiene un `auth_user_id` presente, no nulo y con formato UUID válido. La membresía `OWNER / ACTIVE` referencia exactamente el UUID propio del perfil y el del hogar `Personal`. Las tres huellas informadas por el operador coinciden con las verificadas localmente.

## Evidencia verificada

Se inspeccionaron los seis archivos en `C:\Users\user\AppData\Local\HouseMateBackups\A342-Personal`. El ejecutor de A3.42 codifica las tres proyecciones JSON en UTF-8 y las protege con `ProtectedData.Protect` y el ámbito DPAPI `CurrentUser`. El restaurador comprueba el SHA-256 del ciphertext antes de descifrarlo. A3.44 cotejó directamente las tres huellas con el manifiesto, y el manifiesto y la evidencia de restauración con las huellas publicadas en A3.42. [Ejecutor de A3.42](../../scripts/run-a342-personal-continuity.ps1#L266) · [Informe A3.42](a3-42-personal-continuity-capture.md).

| Archivo | SHA-256 verificado |
| --- | --- |
| `capture-run.json` | `D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431` |
| `households.json.dpapi` | `A79F66F6F12B3217F8EAD87998F02CB4B0FC7FF37F2D992D0FD2F8F1BE564BC9` |
| `profiles.json.dpapi` | `A12EAD13E50F87F752703278E8D5B0C56BD3C5001FCF200CA486503B0DE3C102` |
| `memberships.json.dpapi` | `AC1375318DCD588CBC26CC022BCB8EF56BB3964A484EA285C93B34CC5B2C0E73` |
| `A342-Restore-bafaaa49b9dc44aba51b02b78ede6157.json` | `47F87CDB62A02EC2C1F4D4ECE557295837EC0BE75D1B8697898FB1A07AF484DF` |
| `A342-Restore-bafaaa49b9dc44aba51b02b78ede6157.csv` | `DC3D16DE4C604BFD6AC7588B1B4F15823B2D9897DA3555DEE01EA620F770B2EA` |

## Estado de las comprobaciones

| Comprobación | Resultado y alcance |
| --- | --- |
| Exactamente un hogar `Personal`, un perfil y una membresía | El manifiesto y el validador registraron `1 / 1 / 1`. El validador confirmó `personalNameExact=true` y la matriz de restauración confirmó `one_personal=true` en dos pasadas. |
| UUID originales de hogar, perfil y membresía | La matriz autenticada por sus huellas registró `true` en las pruebas de UUID original del hogar e igualdad de UUID y campos del perfil y de la membresía. El código de A3.42 inserta los UUID explícitos y compara las filas completas contra la captura. |
| Formato de los UUID originales | El validador reportó `householdUuidValid=true`, `profileUuidValid=true` y `membershipUuidValid=true`. |
| Referencias de la membresía | El validador comparó los valores descifrados y reportó `membershipReferencesHousehold=true` y `membershipReferencesProfile=true`. A3.43 identifica `tb_household_members.household_id → tb_households.id` y `tb_household_members.user_id → tb_users.id`. El perfil vincula Auth por `tb_users.auth_user_id`, sin exigir igualdad con `tb_users.id`. |
| Rol `OWNER` y estado `ACTIVE` | El manifiesto registró `OWNER_ACTIVE=1` y el validador reportó `owner=true` y `active=true`. |
| `auth_user_id` presente, no nulo, UUID válido y único en la captura | El validador reportó `authUserIdPresent=true`, `authUserIdNotNull=true`, `authUserIdUuidValid=true` y `authUserIdUniqueInCapture=true`. La unicidad se comprobó en el conjunto de un perfil capturado. |
| Descifrado e integridad | El operador reportó `dpapiVerified=true`, `manifestSha256Verified=true`, `ciphertextHashesVerified=true` y `a342RestoreEvidenceVerified=true`. Codex se detuvo antes de llamar a DPAPI por ejecutarse bajo otra cuenta de Windows. |

[Matriz y límites de A3.42](a3-42-personal-continuity-capture.md) · [Contrato de identidad A3.43](a3-43-auth-continuity-audit.md) · [Inserciones y verificaciones de restauración](../../scripts/a342-personal-local-restore.sql).

## Ejecución desde la cuenta original

El operador ejecutó desde el PowerShell habitual de la misma cuenta que hizo A3.42:

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\verify-a344-local-auth-identity.ps1
```

El [validador](../../scripts/verify-a344-local-auth-identity.ps1) comprobó primero las huellas y después descifró en memoria. Comparó los identificadores sin normalizarlos y solo emitió veredictos, conteos, booleanos y huellas de la evidencia cifrada. La captura original quedó intacta.

Antes del corte queda por comprobar que la cuenta Auth sigue presente y es elegible en el proyecto autorizado. Tras una restauración autorizada se debe confirmar que la cuenta resuelve el perfil y la membresía esperados. Estas comprobaciones requieren autorización remota nueva. La sesión de A3.42 ya se consumió.

## Cierre local

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. El índice quedó vacío. Los nueve archivos rastreados modificados y los 122 sin seguimiento preexistentes se conservaron. Se añadieron únicamente el informe y el validador. No hubo conexiones de red, SQL remoto, nuevos archivos de captura, cambios de permisos, descifrado bajo otra cuenta, staging, commit ni push.

| Sello comprobado | SHA-256 |
| --- | --- |
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| SQL A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Seed de categorías | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| Manifiesto A3.40 | `0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A` |
| Migración 0065 | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |

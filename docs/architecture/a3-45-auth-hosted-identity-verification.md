# A3.45 — Verificación remota de continuidad de identidad Auth

**Veredicto emitido `BLOCKED_TARGET_IDENTITY_OR_TLS`.** El operador abrió una sesión y el cliente PostgreSQL terminó con código 3 antes de devolver el registro de identidad. Este resultado no identifica un fallo TLS. La cuenta alojada y sus relaciones quedaron sin verificar. La autorización de una sesión se consumió y el archivo de reserva permanece en su lugar.

| Fase | Estado |
| --- | --- |
| Preparación, evidencia local y revisión del ejecutor | Completa |
| Única sesión remota autorizada | Ejecutada. `sessionCount=1`, `exitCode=3` |
| Identidad alojada, elegibilidad y relaciones vigentes | Sin verificar. Falta `A345_IDENTITY` y no hay resultados de Auth, perfil ni membresía. |
| Rollback y cierre de A3.45 | Cierre del cliente confirmado. El `ROLLBACK` explícito no quedó acreditado. |

## Evidencia del intento y diagnóstico local

El JSON del operador registró `failureStage=client_session`, `destinationVerified=false`, `readOnly=false`, `rollback=false` y `closed=true`. El contador solo pasa a uno cuando la salida contiene la confirmación de `BEGIN`. La primera sentencia del archivo es `BEGIN READ ONLY`. El booleano `readOnly` permanece en su valor inicial si el ejecutor no puede leer el registro de identidad. El SQL del intento se limita a controles de sesión y lecturas. No se ejecutó otro intento, DDL ni DML.

El ejecutor original descartó stderr, por lo que el mensaje exacto del servidor no está disponible. A3.46 reprodujo localmente `22P02` en la expresión original, corrigió los cuatro registros SQL y verificó el flujo y sus fallos en un clúster desechable. El resultado histórico de A3.45 sigue siendo el registrado arriba. No se repitió el comando remoto ni se liberó la reserva. [Diagnóstico y pruebas de A3.46](a3-46-executor-local-validation.md).

## Alcance y criterios

El ejecutor admite únicamente el proyecto HouseMate `ikrnstbdpthdejiqrzoz`, base `postgres`, rol de enrutamiento del proyecto y Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432`. La conexión exige TLS `verify-full` con la CA `prod-ca-2021.crt` y su huella aprobada. El destino independiente `portfolio` queda fuera de alcance. El ejecutor fija una dirección de transporte del único hostname aprobado, sin sondeo TCP ni reconexión. El primer comando SQL es `BEGIN READ ONLY`. Antes de consultar filas verifica base, usuario, servidor PostgreSQL 17, puerto, modo de lectura, aislamiento y recuperación. [Ejecutor](../../scripts/verify-a345-auth-hosted-identity.ps1) · [Consulta de solo lectura](../../scripts/a345-auth-hosted-identity.sql).

Se comprueba la huella del manifiesto original y la de cada archivo cifrado contra ese manifiesto. La cuenta Windows original descifra las tres filas en memoria con DPAPI `CurrentUser`. Los cuatro UUID se usan internamente y llegan al cliente únicamente por su entrada estándar. La contraseña se pasa en el entorno del proceso de PostgreSQL. El ejecutor no escribe las filas, los UUID, la contraseña ni los diagnósticos brutos en archivos o consola. [Captura A3.42](a3-42-personal-continuity-capture.md) · [Auditoría A3.43](a3-43-auth-continuity-audit.md) · [Verificación A3.44](a3-44-local-auth-identity-verification.md).

| Control | Resultado exigido |
| --- | --- |
| Esquema | Columnas requeridas presentes y de tipo compatible. El catálogo comprueba las columnas opcionales antes de referenciarlas. |
| Cuenta Auth | Exactamente una fila por el UUID Auth capturado. A partir del requisito en el código, el correo debe existir, contener texto y estar confirmado. Se devuelven solo indicadores. |
| Eliminación y bloqueo de Auth | Si existen `deleted_at` y `banned_until` como marcas temporales, exigir ausencia de eliminación y de bloqueo vigente al inicio de la transacción. Si una columna opcional falta, registrar disponibilidad falsa y resultado nulo para esa comprobación. La elegibilidad se limita a los criterios comprobables. |
| Perfil | Exactamente un perfil por la PK capturada, una sola asignación del UUID Auth capturado y coincidencia de ambos en la misma fila. |
| Hogar y membresía | Un único hogar llamado exactamente `Personal` y con el UUID capturado. En ese UUID de hogar, un único dueño activo y una única membresía para el perfil, con el UUID capturado y rol y estado originales. La consulta no lee membresías de otros hogares. |
| Fin de sesión | `ROLLBACK` explícito, marcador de fin, salida 0 y cierre del cliente. Cuando el cliente arrancó y falta evidencia para contar una sesión aceptada, el resultado de sesiones queda nulo. |

La verificación de elegibilidad aplica el requisito de correo no vacío y confirmado. Las fuentes locales no documentan como requisito de HouseMate las dos columnas opcionales de Auth. Se validan por catálogo y se interpretan según los criterios de esta autorización. El resultado no equivale a iniciar sesión ni a verificar el servicio después de un rebuild. [Elegibilidad financiera](../../database/migrations/0042_financial_eligibility.sql#L13) · [Contexto de aplicación](../../modules/context/authenticated-context.service.ts#L72).

## Comando ejecutado por el operador

El operador usó el siguiente comando desde la cuenta Windows que ejecutó A3.42. El intento ya se consumió:

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\verify-a345-auth-hosted-identity.ps1
```

Se verificó localmente la existencia del archivo vacío de reserva `%LOCALAPPDATA%\HouseMateBackups\A345-Auth-Hosted.attempt`. Cualquier nueva comprobación remota requiere una autorización separada. La cuenta alojada, el perfil y la membresía siguen pendientes.

[Seguimiento y resultado de A3.47](a3-47-auth-hosted-identity-verification.md).

## Cierre de preparación

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Se añadieron este informe, el ejecutor PowerShell y la consulta SQL. El índice sigue vacío y se conservaron los 133 archivos preexistentes. Se verificaron los sellos del manifiesto A3.24 (`6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB`), del baseline (`2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC`) y de 0065 (`9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C`). Sin staging, commit ni push.

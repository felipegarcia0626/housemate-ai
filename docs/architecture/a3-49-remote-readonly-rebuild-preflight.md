# A3.49 — Preflight remoto de solo lectura

**Veredicto `BLOCKED_DEPENDENCY_UNRESOLVED`.** Se completó la única sesión de catálogo autorizada en HouseMate `ikrnstbdpthdejiqrzoz` (`https://ikrnstbdpthdejiqrzoz.supabase.co`). Quedan dependencias y objetos sin adjudicar para el rebuild. El proyecto independiente `portfolio` quedó excluido. La autorización está consumida.

## Preflight local

Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Se comprobó el preflight de archivos de A3.41, que revisa fuentes y sellos de A3.24 y su extensión, incluida la exclusión de 0063. Se cotejaron las huellas de la captura y su manifiesto A3.42 sin descifrar DPAPI. A3.47 acredita, para su instantánea, la continuidad de Auth y `Personal`, con rollback y cierre. Su reserva permanece intacta. [Runbook r2](a3-41-rebuild-runbook-r2.md) · [Consolidación A3.48](a3-48-rebuild-readiness-consolidation.md) · [Captura A3.42](a3-42-personal-continuity-capture.md) · [Evidencia A3.47](a3-47-auth-hosted-identity-verification.md).

| Artefacto | SHA-256 comprobado |
| --- | --- |
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Manifiesto de extensión | `0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A` |
| Migración 0065 | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |
| Manifiesto de captura A3.42 | `D4562240652108113D011CA5141C5FAA76ECCC06BB58DBAE2CB9FC1A76C92431` |
| Proyección de catálogo R3 reutilizada | `B1DD3B0AB1C1FDE140E7226EA55E0D769AB10F8C2520DA972FD49F6BA2B18F9B` |
| Protocolo validado que aporta las guardas | `A9215EFA591DCC8FB632FE347AEE9CC04FEE98CE45E92089DE28B7A10772777F` |

Se inspeccionó el SQL generado completo y se validó localmente el parser y el saneamiento de errores con una entrada sintética. No se repitieron los ensayos A3.46. La plantilla de A3.49 no ejecuta las consultas de identidad personal de A3.47. [Ensayo A3.46](a3-46-executor-local-validation.md) · [Proyección original](../../scripts/sql-reference-catalog.sql) · [Ejecutor A3.49](../../scripts/run-a349-readonly-catalog.ps1).

## Ejecución manual autorizada

Desde el PowerShell habitual, con el `DATABASE_URL` aprobado de HouseMate y la CA local ya aprobada, comprobar primero los requisitos sin resolver DNS, arrancar el cliente ni crear la reserva:

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\scripts\run-a349-readonly-catalog.ps1 -PreflightOnly
```

El modo local debe devolver `LOCAL_PREFLIGHT_READY`. Si la CA original se movió, ambos modos admiten `-CaPath` con la ruta del certificado local. Se exige la huella DER aprobada aunque el archivo tenga otro nombre o ubicación. Solo después de pasar el preflight, ejecutar una vez sin `-PreflightOnly`, usando la misma ruta de CA:

```powershell
& .\scripts\run-a349-readonly-catalog.ps1
```

El ejecutor fija el Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432`, la base `postgres`, el usuario de enrutamiento del proyecto y la CA correspondiente con TLS `verify-full`. Usa una sola dirección del hostname aprobado. Reserva el directorio `%LOCALAPPDATA%\HouseMateBackups\A349-Catalog` antes de arrancar el cliente. Si el intento falla, conservar el directorio y **no repetir**. La primera sentencia SQL es `BEGIN READ ONLY`. Se exige `transaction_read_only=on` y se verifica la identidad del destino antes del catálogo. El ejecutor registra la etapa, SQLSTATE y stderr reducido a severidad y código, con conteo de líneas omitidas para proteger datos de conexión. Solo acredita rollback explícito si consta que la transacción comenzó y PostgreSQL respondió al `ROLLBACK`.

Compartir únicamente el JSON de estado que imprime el ejecutor. `status.json` y `catalog.jsonl` quedan en el directorio local. `PENDING_LOCAL_RECONCILIATION` indica que el cliente capturó los dos documentos de catálogo. El veredicto final se asignará después de verificar su huella, cobertura y clasificación. Una salida parcial puede conservar el catálogo principal saneado sin indicar que el suplemento haya terminado.

## Cobertura y decisión por objeto

| Dominio | Evidencia que se cotejará tras la sesión | Límite |
| --- | --- | --- |
| Perímetro y dependencias | Identidades, propietarios, tablas, vistas, secuencias, columnas, funciones por firma, tipos, triggers, constraints, índices y aristas de `pg_depend` y `pg_shdepend`. Comparar contra R3, baseline A3.24 y los apéndices individuales de A3.37. | Los consumidores dinámicos no aparecen necesariamente en el catálogo. El esquema interno ajeno `portfolio` queda fuera de la proyección directa. Sus aristas incidentes se pueden registrar como protegidas. |
| Ledger | Existencia del nombre esperado y candidatos en el catálogo por namespace y patrones de nombres. Esquema, dueño, clase de relación y columnas. | No se leen filas de ledger. La búsqueda no prueba ausencia global ni reconoce nombres alternativos arbitrarios. |
| Realtime | Publicaciones, miembros efectivos, membresías de tabla y por esquema, columnas, huellas de filtros, suscripciones persistentes PostgreSQL sin detalles de conexión, y dependencias. | Las suscripciones efímeras de clientes y la entrega de eventos quedan `NOT VERIFIED` sin una prueba funcional autorizada. |
| RLS y permisos | ACL directas, efectiva por rol API y owner, herencia y membresías, defaults, RLS, FORCE RLS, comando, roles y huellas de expresiones de políticas. Para 0065, comprobar privilegio efectivo de TRUNCATE y columna, política y dependencia hacia el helper. | Los predicados se comparan por huellas para proteger literales. Un agregado efectivo de ACL no prueba acceso por fila ni equivalencia de comportamiento. |
| Storage | Metadatos del esquema, tablas, dueños, políticas, funciones, triggers y dependencias. | Sin lectura de contenido, buckets, filas de objetos ni artefactos. Los vínculos lógicos sin evidencia siguen abiertos. |

[Inventario histórico R3](a3-25-remote-readonly-inventory.md) · [Adjudicación y grafo A3.37](a3-37-object-dependency-privilege-reconciliation.md) · [Ensayo 0065](a3-40-notification-correction-versioning.md) · [Suplemento A3.49](../../scripts/a349-catalog-supplement.sql).

La matriz final deberá registrar para cada identidad su evidencia de propiedad (`HOUSEMATE_CONFIRMED`, `SUPABASE_MANAGED` o `SHARED_OR_UNKNOWN`) y exactamente una decisión (`SAFE_TO_REBUILD`, `PRESERVE` o `NOT_VERIFIED`). Un objeto podrá marcarse `SAFE_TO_REBUILD` solo si su identidad y propiedad coinciden con evidencia positiva y están resueltos los dependientes entrantes y salientes, incluidos consumidores no catalogados. Se preservan explícitamente los objetos administrados y compartidos acreditados. Un objeto sin evidencia de propiedad o impacto queda `NOT_VERIFIED` y fuera de la intervención. La matriz de aristas registrará objeto referenciado, dependiente, tipo, efecto potencial, clasificación y evidencia. La comparación no generará comandos destructivos.

## Resultado y diagnóstico

El operador reportó `sessionCount=0`, `transactionStarted=false`, `readOnly=null`, `destinationVerified=false`, `rollback=false` y `closed=false`. Se confirmó que no existe el directorio de reserva. No hubo escrituras, sesión abierta ni transacción que cerrar o revertir. No se obtuvo catálogo, SQLSTATE o stderr de PostgreSQL. El código de etapa original agrupaba la validación de la CA y la URL, la preparación del cliente y la resolución del hostname. Por ello el JSON no establece la causa exacta.

El operador ejecutó `-PreflightOnly` y confirmó `failureStage=ca_file_missing`, cero sesiones y ninguna transacción. Codex tampoco encontró una copia en las ubicaciones locales inspeccionadas —descargas, evidencias y carpeta de trabajo de Codex— ni una huella coincidente en los almacenes Root y CA de Windows consultados en modo lectura. El cliente PostgreSQL está presente. El certificado aprobado sigue identificado por SHA-256 DER `807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA`. Hace falta recuperar esa CA en un archivo PEM local y volver a comprobarla con `-PreflightOnly`. No se descargaron certificados ni se hicieron pruebas de conectividad.

El 4 de diciembre el operador señaló una copia local del certificado. La ruta enviada a `-CaPath` apuntaba a la carpeta y por eso devolvió `ca_file_missing`. Se verificó el archivo `prod-ca-2021.crt` dentro de esa carpeta, incluida su huella DER aprobada y su validez para el modo `verify-full` configurado. Solo se leyó el archivo local indicado. La reserva A3.49 aún no existe.

### Sesión ejecutada y conciliación

Con la ruta completa de la CA se obtuvo `LOCAL_PREFLIGHT_READY`. El estado local coincide con el JSON aportado por el operador. El ejecutor verificó el destino, registró una sesión PostgreSQL 17.6 (`170006`), `BEGIN READ ONLY`, lectura efectiva, `ROLLBACK`, cierre y código 0. No hubo SQLSTATE, stderr ni líneas omitidas. No hubo escrituras remotas ni se consultaron filas de negocio. No se abrió otra sesión durante la conciliación.

El archivo local `%LOCALAPPDATA%\HouseMateBackups\A349-Catalog\catalog.jsonl` coincide con SHA-256 `A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE`. Contiene 75 relaciones, 158 rutinas, 182 tipos, 224 índices, 259 constraints, 306 triggers, dos políticas, 1.133 registros de ACL directas, 4.760 de permisos efectivos, 24 defaults, 2.374 dependencias ordinarias y 733 compartidas. Storage aporta diez relaciones. Sus objetos se evaluaron por evidencia histórica de identidad o quedaron sin verificar. Se excluyó el contenido de Storage.

| Dominio | Resultado e implicación |
| --- | --- |
| Perímetro | Se cruzó cada identidad inventariada con R3, el apéndice A de A3.37 y la proyección local de A3.24. La matriz contiene 2.018 registros, incluidos auxiliares y proyecciones relacionadas. 796 quedan en `PRESERVE`, 1.222 en `NOT_VERIFIED` y ninguno en `SAFE_TO_REBUILD`. Los 459 registros con propiedad HouseMate acreditada quedan pendientes de verificar impacto de dependencias. Una coincidencia de identidad con el baseline no demuestra paridad de todas las definiciones. |
| Dependencias | La matriz conserva las 3.107 aristas, su dirección y tipo. Las aristas de extensión se preservan. Las restantes requieren adjudicación de impacto antes de intervenir. La pertenencia explícita a Realtime confirma un efecto de reemplazar la tabla. El grafo no acredita consumidores dinámicos ni permite retirar objetos protegidos. |
| Ledger | `supabase_migrations.schema_migrations` no aparece en la instantánea. El catálogo muestra `auth.schema_migrations` de `supabase_auth_admin` con `version varchar(255)`; `realtime.schema_migrations` de `supabase_admin` con `version bigint` e `inserted_at timestamp`; y `storage.migrations` de `supabase_storage_admin` con `id integer`, `name varchar(100)`, `hash varchar(40)` y `executed_at timestamp`. Se preservan. La búsqueda de metadatos no prueba ausencia global de un registro HouseMate alternativo. |
| Realtime | `supabase_realtime` contiene explícitamente `public.tb_notifications` y `supabase_realtime_messages_publication` contiene `realtime.messages`. No se observaron membresías por esquema ni suscripciones persistentes de PostgreSQL en la base consultada. Las suscripciones de clientes, entrega e aislamiento siguen sin verificar. |
| Permisos y RLS | Las ACL directas y los permisos efectivos por rol están separados en el catálogo, junto con flags RLS/FORCE, roles y huellas de políticas. En notificaciones, `anon` y `authenticated` conservan TRUNCATE, contrario al resultado requerido por 0065. `authenticated` tiene UPDATE efectivo sobre `read_at` y carece de UPDATE de tabla. La política UPDATE no tiene la dependencia de catálogo esperada hacia el helper de 0065. Estos hallazgos acreditan divergencia de estado, sin establecer el historial de aplicación. |

Las matrices locales `C:/Users/user/Documents/Codex/a349-object-decisions.csv` y `C:/Users/user/Documents/Codex/a349-dependency-matrix.csv` quedaron selladas con SHA-256 `65996ED334FE1D29D43B2DA09D65540FA481E19C4358328D4038D35118E6CDB3` y `45C0237D0F6B605BFED2213503C47E7D2D4DEFF7933457CC0C7680EF3BCA233B`, respectivamente.

El siguiente paso es adjudicar por objeto el impacto entrante y saliente, en especial las fronteras con Auth, Realtime y Storage, aprobar la política de ledger y resolver la divergencia de permisos. Cualquier nueva lectura remota o intervención requerirá una autorización propia.

# A3.23 — Paquete de baseline y despliegue HouseMate

**Veredicto: `BLOCKED_PG17_COMPATIBILITY`.** El paquete es reproducible. Falta ejecutar el SQL consolidado exacto y sus verificaciones en PostgreSQL 17. El entorno disponible solo cuenta con PostgreSQL 18.4.

## Decisión y trazabilidad

A3.22 eligió un baseline dedicado con ID propuesto `20261123000100`. La migración histórica 0030 permanece inmutable. El generador reutiliza la transformación de A3.21, que omite únicamente la reconciliación histórica cuando hogares y membresías están vacíos. Las operaciones estructurales se ejecutan siempre. A3.21 confirmó que el historial esperado se conserva y que el estado parcial se rechaza con rollback.

El orden exacto es 0001–0029, variante 0030, 0031–0062 y 0064. Los 62 hashes canónicos coinciden con la generación acreditada de A3.21. La variante 0030 lleva su propio hash, distinto del original. 0064 reemplaza la función de aprovisionamiento de 0027, usa la identidad Auth de 0026 y los roles y estados establecidos por 0030. Asigna OWNER/ACTIVE al creador en la inserción de su membresía; las invitaciones siguen su flujo independiente. 0064 proporciona el identificador externo al insertar y no requiere el cambio de nulabilidad de 0063. Tampoco usa el versionado de propuestas pendientes que revisa 0063. 0050 y 0056 ya aportan los cambios previos en esos objetos. La inspección no encontró una dependencia accidental de 0063.

Los originales siguen siendo las fuentes editables. El archivo consolidado añade delimitadores de comentario y mantiene el orden y los límites transaccionales. La separación del seed evita registrar los datos mediante un ID de migración ficticio.

## Inventario del paquete

El directorio dedicado es [deployment/housemate](../../deployment/housemate/README.md). Contiene el generador, el procedimiento de regeneración, preflight, verificación y recuperación, el manifiesto y un carril de migraciones separado mediante `supabase/config.toml`. La configuración desactiva el seed de CLI y usa un identificador local. El archivo `.gitattributes` conserva los bytes de los artefactos sellados.

| Artefacto generado | SHA-256 |
|---|---|
| `supabase/migrations/20261123000100_housemate_clean_baseline.sql` | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| `categories-only.sql` | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| `manifest.json` | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |

El manifiesto identifica los 63 cuerpos SQL en orden, sus rangos de líneas, los hashes de origen y de ejecución, el hash de 0063 como excluida y los insumos del seed. Dos regeneraciones independientes produjeron los mismos tres hashes. El seed coincide byte a byte por SHA-256 con el archivo de la corrida A3.21.

## Validación por versión

| Entorno | Evidencia |
|---|---|
| PostgreSQL local 18.4, A3.21 | Bootstrap por segmentos desde vacío y comprobación de esquema, 134 categorías, OWNER/ACTIVE por usuario, repetición idempotente, invitación MEMBER/ACTIVE y aislamiento RLS. Ramas histórica y parcial de 0030 verificadas. Marcador `A321_LOCAL_COMPATIBILITY_PASS` y cierre confirmado. |
| PostgreSQL local 18.4, A3.23 | Binario identificado con `postgres --version`. Regeneración y verificación estática del paquete. No se repitió el ensayo anterior ni se ejecutó el SQL sellado. |
| PostgreSQL 17 | No se encontró binario ni servicio 17 entre las instalaciones y recursos locales disponibles. Queda pendiente el ensayo del archivo sellado, seed, estado final, funciones, idempotencia, invitados y aislamiento RLS. |
| Supabase Postgres 17.6.1.155 | Build de destino conocido. La revisión estática y el ensayo en 18.4 no acreditan su comportamiento. Un resultado en PostgreSQL 17 genérico debe identificarse como tal y conservar la brecha de build y plataforma. |

## Candidato, corte y ledger

La evaluación de este candidato es independiente de la autorización de corte. El corte requiere validar la paridad pendiente, aprobar el inventario de retirada y preservar Auth, Storage, extensiones, componentes administrados y membresías Realtime ajenas. El proyecto autorizado para un eventual corte es exclusivamente `ikrnstbdpthdejiqrzoz`.

El ledger puede representar el archivo consolidado mediante un solo ID. Registrar ese ID únicamente tras ejecutar el archivo sellado y verificar esquema y seed. No registrar 0063 ni afirmar que 0030 original se aplicó como archivo individual. El conjunto exacto de filas antiguas a retirar se obtiene de una captura autorizada y clasificada del ledger. Si falla el bootstrap, el ledger previo queda intacto y se inventarían los efectos parciales antes de decidir la recuperación. Si falla la conciliación después de verificar el esquema, se compara el ledger real con la captura y se completan solo las operaciones pendientes autorizadas, sin volver a ejecutar el SQL.

Trabajo local en `DESKTOP-K0ISP59`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. El índice quedó vacío y se preservaron los cambios preexistentes. No hubo conexiones a proyectos, cambios en Supabase ni operaciones sobre el ledger.

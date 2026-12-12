# A3.18.6 — Preflight remoto de continuidad Personal

**Último veredicto · `PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS` · 20 de noviembre de 2026 (UTC)**.

## Ejecución manual completada

La ejecución del usuario iniciada a las `20:32:15.032Z` pasó 19 de 19 pruebas locales y terminó con `A3186_REMOTE_PREFLIGHT_EXIT=0`. TLS 1.3, cadena y hostname verificados. El rol efectivo y de sesión fue `postgres`, con `BYPASSRLS`. El PID `2208332` permaneció estable en `REPEATABLE READ READ ONLY`. Se confirmaron rollback, cierre, Job vacío y eliminación de la raíz temporal.

| Bloque | Resultado |
|---|---|
| 6.1 Identidad | UUID único y nombre exacto. Fecha de creación 16 de octubre en UTC y 15 de octubre en Bogotá, informativa. |
| 6.2 Membresías y perfiles | Un OWNER activo. Cierre de perfiles y Auth sin referencias faltantes ni duplicados en la selección. Cuatro membresías de otros hogares excluidas. |
| 6.3–6.5 Gastos, ítems y distribuciones | 3.496 gastos, todos confirmados en COP, cero ítems y 3.496 distribuciones. Gastos y distribuciones suman cada uno 269.859.964,86 COP. Sin referencias inválidas, cruces de hogar ni diferencias de importes o porcentajes en los controles ejecutados. |
| 6.6 Ingresos | 566 filas, total agregado 375.541.699,93. La tabla carece de columna de moneda. Sin referencias inválidas detectadas. |
| 6.7 Categorías | 73 directas y 91 con ancestros. Sin faltantes, ciclos ni padres incompatibles. |
| 6.8 Recibos | Cero metadatos en Personal. Los objetos de Storage quedaron fuera de alcance. |
| 6.9 Operaciones | Cuatro propuestas rechazadas, sin referencias financieras. Sin leases activos o vencidos en los contextos seleccionados. Hay estado de idempotencia de creación de hogar. Sin borradores, invitaciones ni transferencias observadas en Personal. |
| 6.10 Reglas y notificaciones | Cero reglas, integrantes y notificaciones de Personal. El catálogo acredita la membresía de notificaciones en `supabase_realtime`. |

Persisten la divergencia de nulabilidad del identificador externo, las diferencias de calificación de tipos de gastos pendientes de confirmar por identidad de catálogo y la ausencia de versión en propuestas. No se evaluaron colisiones con semillas, colisiones de identificadores fuera del conjunto, objetos Storage ni eventos o reintentos sin vínculo seguro a Personal. X1–X8 siguen pendientes. Los resultados son agregados de la instantánea observada y no autorizan exportación ni corte.

No se ejecutó una conexión adicional al registrar esta evidencia. La ejecución manual fue de solo lectura, sin escrituras ni exportación de filas.

## Ajuste local posterior al intento

Por decisión del usuario, el control de identidad requiere exactamente una fila con UUID `c231cdd1-9ee3-4291-9c12-9e7923532cba` y nombre exacto `Personal`. La consulta compara el nombre con la colación `C`. La fecha de creación queda como dato informativo. Para una coincidencia única de UUID, la salida incluye el instante UTC con precisión de microsegundos y su fecha calendario en `America/Bogota`. Los indicadores históricos de coincidencia con el 16 de octubre se conservan y no intervienen en la decisión. Si la fecha es NULL, los campos informativos son NULL. La consulta no cambia el dato remoto.

El intento anterior conserva su veredicto y su evidencia UTC/Bogotá. No hubo otra conexión en este ajuste. La autorización anterior se consumió y cualquier conexión nueva requiere autorización separada. Se añadieron seis casos sin red que cubren discrepancia temporal, UTC frente a Bogotá, fecha NULL, nombre incorrecto, UUID ausente y UUID duplicado. El intento local devolvió EPERM en lstat antes de cargar la suite. La validación manual sigue pendiente.

## Resultado de la ejecución manual

La suite local pasó 13 de 13 pruebas. La ejecución remota iniciada a las `20:12:30.548Z` validó TLS 1.3 y hostname, y mantuvo el backend `2206143` en una transacción `REPEATABLE READ READ ONLY`. El rol observado fue `postgres`, con `BYPASSRLS`. Se confirmaron rollback, cierre, Job vacío y eliminación de la raíz temporal. El código 2 corresponde a la detención por discrepancia de alcance.

El bloque 6.1 encontró una fila por UUID y una coincidencia de nombre. El 16 de octubre de 2026 coincide en UTC y no coincide en America/Bogota. El ejecutor exigía Bogotá y detuvo los bloques 6.2–6.10. La salida no expuso el timestamp de la fila. El usuario confirmó que la fecha de referencia debe interpretarse como fecha de Colombia (`America/Bogota`). Se mantiene el criterio y el resultado `PERSONAL_SCOPE_MISMATCH`. Antes de otro intento, se requiere reconciliar la fecha de referencia con una fuente autorizada y, si corresponde, aprobar explícitamente una fecha corregida. Una nueva conexión requiere autorización separada.

El catálogo se obtuvo dentro de esa misma transacción. El cotejo confirmó que la columna de identificador externo de perfiles es obligatoria en remoto y nullable en la referencia local. Las diferencias de tipo reportadas para estado y fuente de gastos son de calificación textual aparente. Se debe comprobar la identidad del tipo por schema y nombre antes de clasificar equivalencia. El catálogo remoto capturado también muestra la FK de perfiles a Auth, triggers financieros diferidos y la membresía de notificaciones en `supabase_realtime`. La versión de propuestas sigue ausente en el catálogo observado. Estos hallazgos de esquema no verifican las filas dependientes.

Solo se ejecutaron controles de sesión, catálogo y el agregado de identidad del hogar. Los cierres, conteos financieros y dependencias de datos siguen pendientes. X1–X8 siguen sin confirmar. No hubo escrituras ni exportación de filas. La conexión autorizada se consumió y no se repitió.

## Preflight local

Se verificaron `DESKTOP-K0ISP59`, `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El inventario coincide con las doce rutas históricas A1/A3.6, los cuatro archivos A3.17, el harness TLS y los informes A3.18 a A3.18.5.2. No se editaron esas rutas.

La acreditación manual anterior documenta TLS 1.3 con hostname verificado para `aws-0-us-east-1.pooler.supabase.com:5432`, base `postgres`, ref `ikrnstbdpthdejiqrzoz`. Observó una transacción `REPEATABLE READ READ ONLY` estable, rollback y cierre. Acreditó al rol `postgres` con `BYPASSRLS` y privilegios administrativos, con solo lectura desactivada por defecto. Esa evidencia es histórica. Una nueva sesión requiere acreditar de nuevo TLS, rol, PID y modo transaccional. [Acreditación previa](a3-18-5-remote-read-only-session-accreditation.md)

## Bloqueo histórico antes de conectar

En el proceso de Codex, `DATABASE_URL` estaba presente. No se acreditó que contuviera la credencial corregida en la ventana PowerShell del usuario. El único diagnóstico Node fue cargar `pg` con `require('pg')`, sin constructor de cliente, red ni SQL. Devolvió `EPERM` con syscall `lstat` y salida 1. El preflight se detuvo antes de preparar una ejecución remota. Se usaron cero conexiones. No hubo fallback ni reintentos.

## Resultados por bloque

| Bloque | Estado |
|---|---|
| Esquema, dependencias, grants, rutinas y membresía Realtime | No ejecutado. No se cotejó el catálogo remoto actual con A3.6 o A3.15. |
| 6.1 Household, nombre y fecha | No ejecutado. No se evaluó el UUID ni el contraste de fecha. |
| 6.2 Membresías y perfiles | No ejecutado. |
| 6.3 Gastos | No ejecutado. |
| 6.4 Ítems | No ejecutado. |
| 6.5 Distribuciones | No ejecutado. |
| 6.6 Ingresos | No ejecutado. |
| 6.7 Categorías y ancestros | No ejecutado. |
| 6.8 Recibos y Storage | No ejecutado. La comprobación de objetos Storage queda fuera del alcance autorizado. |
| 6.9 Propuestas, WhatsApp y dependencias operativas | No ejecutado. Los consumidores externos X1–X8 permanecen sin confirmar. |
| 6.10 Reglas de reparto y notificaciones | No ejecutado. |

No hay agregados, comparaciones de esquema ni hallazgos de datos vigentes. La causa de omisión de las consultas fue el bloqueo local, antes de que pudiera aplicarse el control por consulta. TLS, identidad y PID de esta nueva ejecución quedaron sin acreditar. Rollback y cierre remoto no aplican porque no se abrió una conexión.

## Reanudación

El ejecutor en `scripts/personal-remote-preflight.cjs` combina el TLS estricto de A3.18.4, el control de rol y backend dentro de una sola transacción, el inventario y los agregados de Personal. El lanzador ofrece `-RemotePreflight`. La suite aislada `tests/personal-remote-preflight.test.cjs` usa clientes simulados y carece de red. En Codex se detuvo por EPERM en lstat antes de cargar el archivo. La sintaxis PowerShell y el chequeo de whitespace Git pasaron.

La salida de negocio se publica solo tras verificar continuidad, rollback y cierre. Las sumas de grupos de una sola fila se omiten. El contraste de fecha usa America/Bogota y registra también el indicador UTC. Las columnas, tipos y nulabilidad pueden cotejarse si la captura local A3.6 aún está disponible y coincide con su huella. Los demás objetos se inventarían, con cotejo posterior pendiente. Storage, eventos sin vínculo seguro al hogar, colisiones con semillas y valores externos fuera de la selección se marcan como omitidos. X1–X8 siguen pendientes. Por diseño, una ejecución satisfactoria termina como `PERSONAL_PREFLIGHT_COMPLETE_WITH_GAPS`.

La ejecución manual debe arrancar en la misma ventana PowerShell con la credencial acreditada y pasar primero la prueba local. Ante discrepancia del hogar, fallo de TLS, rol, esquema crítico, backend, rollback o cierre, se detiene. No se utilizó un mecanismo remoto alternativo.

No hubo SQL remoto, lectura de filas de negocio, DDL, DML, ACL, migraciones, cambios de configuración, exportaciones, backup, restauración, corte ni limpieza remota. No se inició una fase posterior ni se hizo staging, commit o push.

# A3.33 — Semántica de PAUSED y recuperación de eventos WhatsApp

**Veredicto `PASS_PAUSED_SEMANTICS_ESTABLISHED`.** Cuando `fn_begin_whatsapp_event` devuelve `PAUSED` después de un claim, la admisión de ese evento quedó cancelada y su identificador permanece registrado para deduplicación. El mismo evento sigue pausado después de reabrir la admisión. El caller histórico transforma ese resultado válido en HTTP 500. El contrato recomendado es reconocer `PAUSED` y devolver el acuse HTTP 200 `DUPLICATE` ya previsto por la API, sin ejecutar el trabajo ni enviar una respuesta de WhatsApp. El mensaje pausado quedará sin procesar. Una garantía de recuperación de ese mensaje exigiría cambiar el diseño.

## Alcance y referencias

El caller se inspeccionó en el objeto Git `1962ccff2b16474a5aac8992c22293cf0f434953`, identificado en A3.31 como el SHA que atendía el dominio de producción durante R3. El SQL analizado es el del baseline sellado A3.24. El SHA-256 del archivo coincidió con el manifiesto (`2023dc441628b3b90ff6e6fad6c8d03274eec9d715822e999cb77531b45addbc`). Las migraciones `0046` y `0051` contienen la definición inicial y la sustitución de `begin`, respectivamente. La definición vigente de `claim` y `begin` en el sellado empieza en las líneas 6742 y 6822. A3.31 documentó que `claim` faltaba en R3. La carrera descrita aquí cruza el caller histórico con el SQL del baseline y no acredita que alguna solicitud de producción entrara en esa rama. [A3.31](a3-31-deployed-code-r3-compatibility.md) · [A3.32](a3-32-whatsapp-rpc-contract-reconstruction.md#brecha-de-contrato-en-la-transición-a-ejecución) · [manifiesto](../../deployment/housemate/manifest.json#L6) · [SQL sellado](../../deployment/housemate/supabase/migrations/20261123000100_housemate_clean_baseline.sql#L6742).

## Secuencia demostrada por el código y el SQL

```text
POST firmado → validar HMAC y extraer el mensaje → claim
  OPEN + identidad y contexto admisibles → RESERVED, token/epoch y lease → CLAIMED
    begin gana la carrera → RUNNING → STARTED → selección o agente → finalizar
    drain gana la carrera → PAUSED persistido → begin devuelve PAUSED
      SHA histórico → rechazo en el adaptador → HTTP 500
      redelivery auténtico del mismo evento → claim PAUSED → HTTP 200 DUPLICATE
  DRAINING/LINK_ONLY + nuevo mensaje ordinario → registrar PAUSED → HTTP 200 DUPLICATE
reabrir admisión → nuevos eventos admisibles → el ID pausado sigue PAUSED
```

`claim`, `begin` y el inicio del drenaje se ordenan con `pg_advisory_xact_lock(18443,43)`. El lock dura la transacción de cada RPC. Cuando el drenaje gana, `fn_start_whatsapp_drain` pasa de `OPEN` a `DRAINING`, incrementa la generación y convierte los recibos `MESSAGE` todavía `RESERVED` en `PAUSED`. Conserva el ID y la huella de la solicitud, borra `event_token` y `event_expires_at`, e invalida el lease vivo de contexto si coinciden usuario, ID de lease y epoch. El recibo puede conservar la referencia al lease anterior. Ese dato no otorga derecho a procesar. `begin` devuelve `PAUSED` al encontrar el recibo antes de comprobar token o epoch. La respuesta acredita el estado del recibo y no autoriza el evento. [0051, `claim` y `begin`](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L252) · [0051, inicio de drenaje](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L412) · [contrato de seguridad, líneas 43–76](security.md#L43).

Si `begin` gana, el evento ya está `RUNNING` cuando se cierra la admisión. El SQL permite que el trabajo de la generación en drenaje termine mientras conserve un fence y un lease válidos. En `DRAINING` no puede renovarlos. Las operaciones que requieren scope verifican además el hogar y miembro vinculados. El paso opcional a `LINK_ONLY` exige que los bloqueos del inventario SQL se resuelvan y deja una verificación operativa externa por separado. `PAUSED` no cuenta como bloqueo. La rama de control `VINCULAR` tiene su propio RPC y queda fuera de esta recomendación para mensajes ordinarios. [0051, guard y renovación](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L198) · [0051, bloqueos y transición a `LINK_ONLY`](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L487) · [caller histórico, líneas 991–1009](../../modules/whatsapp/whatsapp.service.ts#L991).

## Estados y resultados

| Estado o situación | Transición y respuesta | Continuidad del trabajo |
|---|---|---|
| Mensaje nuevo en `OPEN` | `claim` devuelve `CLAIMED` y persiste `RESERVED` si admite la identidad y obtiene el lease. Puede devolver `UNAVAILABLE` o `BUSY` si falla la admisión. | Reserva inicial de 120 segundos. `CLAIMED` permite intentar `begin`. |
| `RESERVED` vigente | `begin` valida token, epoch, generación, vencimiento y lease. Cambia a `RUNNING` y devuelve `STARTED`. Un `claim` concurrente con la reserva vigente devuelve `BUSY`. | Solo el caller que recibe `STARTED` entra al trabajo. |
| `RESERVED` vencido en `OPEN` | `claim` puede readmitir con token y lease nuevos e incrementar el epoch del evento, sujeto a identidad y selección. Un cambio de selección puede cerrar el evento como `UNCERTAIN`. | La reserva anterior ya no autoriza trabajo. |
| Mensaje nuevo con admisión cerrada o `RESERVED` alcanzado por el drenaje | Se persiste `PAUSED`. Un `begin` posterior sobre ese recibo devuelve `PAUSED`. Un nuevo `claim` con la misma huella devuelve `PAUSED` incluso después de reabrir. | El registro de deduplicación permanece. No hay lease de evento, TTL de recuperación ni cola de replay. |
| `RUNNING` vigente | Un segundo `begin` autorizado devuelve `ALREADY_STARTED`. `finish` puede dejar `COMPLETED` y una respuesta persistida `READY`. | El segundo caller no entra al trabajo. El envío se coordina por separado. |
| `RUNNING` vencido o fallo con fence aún válido | El claim o el reaper cierra el `RUNNING` vencido como `UNCERTAIN` si no hay resultado de negocio persistido, o `COMPLETED` si lo hay. `fn_fail_whatsapp_event` también decide según el checkpoint disponible. | Nunca se relanza automáticamente el agente. El checkpoint de negocio puede permitir recuperar solo la respuesta. |
| `COMPLETED` y entrega pendiente | `claim` puede devolver `READY` para inspeccionar la entrega. Solo se inicia un envío con permiso de entrega vigente. `RETRYABLE` requiere evidencia de que HTTP no empezó. Una entrega ambigua queda `UNKNOWN`. | Un reintento puede recuperar la respuesta persistida, sin repetir el negocio. `ACCEPTED`, `BLOCKED`, `EXPIRED` y `UNKNOWN` no conceden permiso de reenvío. |
| ID histórico sin recibo vigente, huella distinta, o fence rechazado | `claim` puede devolver `HISTORICAL` o `CONFLICT`. `begin` rechaza con SQLSTATE `40001` si el guard encuentra un evento inexistente, una autorización inválida o un estado incompatible. El `PAUSED` persistido tiene su propia rama previa al guard. | Ninguno concede permiso de ejecución. `HISTORICAL` puede provenir del registro de IDs sin un recibo asociado. |

El `PAUSED` que devuelve `claim` en `LINK_ONLY` para un mensaje existente también puede ser un rechazo por modo, sin reescribir su estado. La conclusión terminal de este informe aplica al `PAUSED` persistido que lee `begin`. `fn_reap_whatsapp_drain` retira el fence de reservas vencidas que pasa a `PAUSED`, barre leases de contexto vencidos y trata por separado los `RUNNING` y `SENDING` vencidos. `fn_resume_whatsapp_admissions` solo modifica la admisión y su generación. La purga de `0059` conserva ID y huella y mantiene el estado `PAUSED` al retirar datos retenidos. La deduplicación sigue siendo válida mientras se conserven esos registros. [0051, claim y begin, líneas 252–344](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L252) · [0051, reaper y reapertura, líneas 440–523](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql#L440) · [0046, finish y fail, líneas 215–265](../../database/migrations/0046_whatsapp_event_receipts.sql#L215) · [0046, entrega, líneas 293–406](../../database/migrations/0046_whatsapp_event_receipts.sql#L293) · [0059, purga, líneas 346–440](../../database/migrations/0059_whatsapp_ambiguous_receipt_evidence.sql#L346).

## Respuesta del webhook en el SHA histórico

| Entrada | Comportamiento mostrado por el caller | Resultado HTTP |
|---|---|---|
| `claim` → `PAUSED` | El adaptador admite ese estado. El servicio devuelve `DUPLICATE` antes de iniciar el heartbeat o llamar a `begin`. | 200 `{"ok":true,"status":"DUPLICATE"}`. |
| `begin` → `STARTED` | Lee el contexto, exige que el evento siga autorizado y procesa la selección o vincula hogar y miembro antes del agente. Después intenta entregar la respuesta guardada. | 200 `PROCESSED` cuando termina correctamente. Los errores siguen su manejo habitual. |
| `begin` → `ALREADY_STARTED` | El adaptador lo acepta. El servicio retorna `DUPLICATE` y `finally` detiene el heartbeat y ejecuta la liberación acotada al lease original. | 200 `DUPLICATE`, sin entrar al agente ni al envío. |
| `begin` → `PAUSED` | La lista de estados de `begin` solo contiene `STARTED` y `ALREADY_STARTED`. El adaptador lanza `WhatsAppEventRepositoryError`. El servicio intenta `fn_fail_whatsapp_event` con el fence anterior. El guard rechaza esa llamada con `40001` y el servicio conserva el error original. `finally` detiene el heartbeat e intenta liberar por usuario, ID de lease y epoch, sin poder borrar un lease posterior. | 500 `INTERNAL_ERROR` con el mensaje sanitizado «No fue posible procesar el mensaje.». No se ejecuta el trabajo ni se envía respuesta de WhatsApp. |
| `begin` → error real, respuesta perdida o estado inválido | El error entra al manejo de fallos. El resultado duradero del checkpoint determina la recuperación. Una respuesta perdida por transporte no demuestra qué confirmó SQL. | Puede devolver 500, como en el escenario versionado de pérdida de respuesta. |

El HTTP 500 inicial puede provocar una redelivery del proveedor. Si llega una solicitud auténtica con el mismo ID y huella, `claim` encuentra `PAUSED` y el webhook responde 200 `DUPLICATE`, aunque el modo haya vuelto a `OPEN`. El HTTP 200 confirma recepción sin procesamiento en ese caso. No se verificaron entregas, políticas ni plazos de reintento de Meta, ni solicitudes reales de producción. [Adaptador, líneas 33–86](../../modules/whatsapp/whatsapp-event.repository.ts#L33) · [Servicio, líneas 1012–1118](../../modules/whatsapp/whatsapp.service.ts#L1012) · [Ruta, HMAC y respuesta, líneas 44–69 y 96–123](../../app/api/webhooks/whatsapp/route.ts#L44) · [0044, liberación, líneas 146–154](../../database/migrations/0044_whatsapp_authorized_leases.sql#L146) · [contrato HTTP, líneas 3–20](api_contract.md#L3) · [límite del drenaje en el contrato de seguridad](security.md#L66).

## Qué cubren los tests versionados

Se leyeron las aserciones. Ningún test se ejecutó en A3.33.

| Test | Evidencia que exige | Límite |
|---|---|---|
| [Concurrencia de admisión, líneas 119–156 y 158–208](../../tests/whatsapp-admission-barrier-concurrency.cjs#L119) | Con dos conexiones, el drenaje espera al claim. Tras confirmarse el claim, el drenaje pausa el recibo, retira token y lease y el `begin` del caller original devuelve `PAUSED`. También se cubre el orden inverso, con el drenaje primero. | Prueba la intercalación SQL y la pérdida del derecho a procesar. No invoca el adaptador ni valida una respuesta HTTP. |
| [Barrera SQL, líneas 121–156](../../tests/phase-4-whatsapp-admission-barrier.sql#L121) | La redelivery permanece `PAUSED`, un mensaje ordinario queda rechazado en `LINK_ONLY` y reabrir no readmite el ID pausado. | El control `VINCULAR` se comprueba por separado. No hay proveedor. |
| [Recibos, líneas 29–30](../../tests/phase-4-whatsapp-event-receipts.sql#L29) y [recuperación concurrente, líneas 201–225 y 1576–1596](../../tests/whatsapp-event-recovery-concurrency.cjs#L201) | `STARTED` seguido de `ALREADY_STARTED`, expiración de un `RUNNING` y rotación de la reserva `RESERVED` vencida. | Son controles de idempotencia distintos de reactivar un `PAUSED`. |
| [Webhook y SQL, líneas 80–88 y 314–393](../../tests/whatsapp-event-http-sql.cjs#L314) | El fixture descarta la respuesta de un `begin` ya ejecutado. Las aserciones esperan 500, `UNCERTAIN` y una redelivery sin agente, envío ni compensación repetidos. Otros casos cubren entrega `RETRYABLE`, `UNKNOWN` y recuperación de `READY`. | La pérdida de una respuesta no prueba cómo debe procesarse un `PAUSED` válido. Falta la carrera completa a través del webhook. |

## Alternativas y decisión

| Alternativa | Efecto y riesgo |
|---|---|
| Reconocer `PAUSED` y devolver 200 `DUPLICATE` | Respeta el cierre de admisión y evita emitir un fallo para un resultado normal. El mensaje ya descartado por política de drenaje queda sin procesar. Si se pierde el acuse, la deduplicación permite contestar igual a la redelivery. |
| Devolver 500 o 503 para forzar reintento | Depende del proveedor y del plazo de redelivery. El mismo ID seguiría pausado. Puede aumentar reintentos sin recuperar trabajo. |
| Liberar la reserva o volver a encolar desde el caller | El drenaje ya invalidó el derecho a procesar. Borrar la deduplicación o reaprovechar el fence permitiría reintroducir el evento fuera de la generación y autorización originales. Habría que definir almacenamiento duradero del mensaje, nueva admisión y protección ante interrupciones entre reserva, escritura de negocio y envío. |
| Esperar a reabrir o mantener el mensaje pendiente | El recibo pausado no es una cola y la reapertura no lo toca. Una espera o un timer del webhook puede perderse con el proceso y no garantiza disponibilidad del mensaje ni vigencia del contexto. |

La opción mínima es aceptar `PAUSED` en el adaptador de `begin` y manejarlo explícitamente como salida sin trabajo en el servicio. Reutiliza `DUPLICATE`, que ya se devuelve para `PAUSED` en `claim` y pertenece al contrato HTTP vigente. Debe evitar `fn_fail_whatsapp_event`, el vínculo de contexto, el agente, las escrituras de negocio y el envío. Debe conservar la limpieza del heartbeat y la liberación acotada al lease original. Los resultados desconocidos y errores reales deben seguir su tratamiento actual. El cambio se limitaría al adaptador y al caller, con pruebas. El SQL vigente ya representa la transición. [Tipos de respuesta, líneas 8–10](../../modules/whatsapp/whatsapp.types.ts#L8) · [contrato de seguridad, líneas 45–76](security.md#L45).

Si se requiere conservar cada mensaje admitido durante el drenaje, hace falta una decisión de producto y un diseño de recuperación separado. Debe definir retención del mensaje autenticado, readmisión en una generación nueva, revalidación del contexto, un único fence activo y recuperación guiada por los checkpoints de negocio y entrega. Cambiar el código HTTP por sí solo no añade esas garantías.

## Pruebas propuestas para la corrección

1. Verificar que el adaptador acepta exactamente `STARTED`, `ALREADY_STARTED` y `PAUSED` para `begin`. Los estados inesperados, errores SQL y respuestas inválidas deben seguir fallando.
2. Usar el webhook firmado y dos sesiones coordinadas para confirmar `CLAIMED`, confirmar el drenaje y luego dejar continuar `begin`. Exigir 200 `DUPLICATE`, recibo `PAUSED`, token y expiración nulos, y ausencia de agente, mutaciones, `finish`, `fail` y envío. Verificar que la limpieza original no elimina un lease adquirido más tarde.
3. Reenviar el mismo mensaje firmado mientras se drena y después de reabrir. Exigir deduplicación sin trabajo. Probar una huella distinta para el mismo ID y un evento nuevo admisible en `OPEN`.
4. Cubrir el orden inverso, con `begin` antes del drenaje. Verificar que el segundo `begin` autorizado devuelve `ALREADY_STARTED`, que el trabajo admitido puede cerrarse con un fence vigente y que la expiración no permite un segundo procesamiento.
5. Conservar los controles sobre HMAC inválido, interrupción tras `begin`, ACK perdido y recuperación de una respuesta persistida. Asegurar que una pérdida real de respuesta sigue la lógica de checkpoint y no se interpreta como un `PAUSED` confirmado.

## Cierre

El veredicto acredita la semántica a partir de artefactos locales. La incompatibilidad identificada en A3.32 requiere un cambio del caller y una prueba integrada antes de darla por resuelta. El comportamiento en producción sigue sin verificarse.

Se creó únicamente este informe. El checkout `main` conservó el mismo HEAD y los seis archivos rastreados modificados. Los 103 archivos sin seguimiento preexistentes permanecieron y este informe elevó el total a 104. El índice Git quedó vacío. No hubo SQL, tests, conexiones externas, regeneración del baseline, staging, commit ni push.

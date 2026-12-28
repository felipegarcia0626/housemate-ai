# Data Model — HouseMate AI

## Recuperación outbound 0046–0047 (código versionado; estado remoto no verificado)

`tb_whatsapp_event_receipts` complementa el ledger histórico por external_event_id
(FK RESTRICT). No hay backfill: una reserva sin receipt devuelve HISTORICAL y
nunca se reconstruye. Una huella SHA-256 vincula evento, remitente, emisor y
digest del texto, sin guardar el mensaje entrante. RLS está habilitado, postgres
es propietario y ningún rol de aplicación obtiene DML directo.

Procesamiento: RESERVED → RUNNING → COMPLETED o UNCERTAIN. Solo begin concede
STARTED una vez; repetir devuelve ALREADY_STARTED. Un RESERVED vencido puede
recuperarse con otro token/epoch y la misma identidad y selección/menú de admisión.
Si cambió ese contexto, queda UNCERTAIN sin ejecutar en otro hogar. RUNNING nunca vuelve a
ejecutar el agente: con checkpoint recupera COMPLETED; sin él queda UNCERTAIN.
El inicio ya autorizado puede continuar físicamente; las escrituras posteriores
revalidan el fence dentro de su transacción.

Entrega independiente: NONE → READY → SENDING → ACCEPTED / RETRYABLE / UNKNOWN.
Solo un fallo demostrado anterior a HTTP permite RETRYABLE. HTTP no exitoso,
timeout, excepción de transporte o SENDING abandonado quedan UNKNOWN. Antes de
SEND se revalidan identidad/origen/vínculo/versión, selección, membership ACTIVE,
elegibilidad financiera y guards de recursos. Denegación produce BLOCKED; respuesta
o menú vencido produce EXPIRED. UNCERTAIN/UNKNOWN no tienen desbloqueo automático.

Lifecycle: `fn_claim_whatsapp_event`, `fn_begin_whatsapp_event`,
`fn_assert_whatsapp_event`, `fn_bind_whatsapp_event_context`,
`fn_renew_whatsapp_event`, `fn_finish_whatsapp_event`, `fn_fail_whatsapp_event`,
`fn_prepare_whatsapp_delivery` y `fn_finish_whatsapp_delivery`. Se distinguen
token/epoch de evento, lease/epoch de contexto y permiso de entrega.

`fn_confirm_whatsapp_expense_event` y `fn_confirm_whatsapp_income_event` derivan
usuario/hogar/actor/lease del receipt, llaman las RPC eligible existentes y guardan
resultado/referencia y respuesta mínima versionada en la misma transacción.
Solo CREATED/ALREADY_COMPLETED con referencia son checkpoint. NOT_FOUND,
INVALID_OPERATION y REJECTED no son confirmaciones. Una excepción del checkpoint
revierte movimiento y propuesta; el digest de operación impide sustituir argumentos.

0047 añade `fn_{create,update,reject,compensate}_whatsapp_proposal_event` y
`fn_{create,update,delete}_whatsapp_draft_event`. La compensación exige contexto,
operación, AWAITING_CONFIRMATION y versión original registrada por el evento
creador; VERSION_CONFLICT conserva el recurso. Las entradas adicionales
`fn_transition_whatsapp_event_context` y `fn_insert_whatsapp_category_event`
protegen selección e inserción confirmada de microcategorías sin cambiar sus reglas.

`fn_complete_whatsapp_link_event` engloba la finalización 0043 y el receipt en una
transacción. Solo copia estado y respuesta genérica, sin secreto, digest del código,
link ID ni identidad. Replay no consume otro desafío ni incrementa contadores.
Un resultado LINKED histórico no concede autorización actual.

Las 25 funciones nuevas son SECURITY DEFINER, propietario postgres y
search_path=pg_catalog. Cuatro son privadas: `fn_whatsapp_event_fingerprint`,
`fn_require_whatsapp_event`, `fn_require_whatsapp_event_conversation` y
`fn_purge_whatsapp_event_payloads`. Solo las otras 21 conceden EXECUTE a
service_role; PUBLIC/anon/authenticated no tienen acceso.

Respuesta: 72 horas; datos operativos: 30 días. El purge privado elimina texto,
guards, identidad, tokens y metadatos vencidos, conservando tombstone, huella y
referencia mínima. No se ha programado limpieza remota. 0043–0045 y el ledger
previo permanecen intactos; no se afirma aplicación remota de 0046–0047.

## Adaptador backend de vinculación 2B.1

No añade esquema ni modifica 0043–0045. `whatsapp-linking.repository.ts` usa solo
las RPC de inicio, estado y cancelación de 0043; el servicio genera el secreto y
envía su digest. La clave UUID de idempotencia es también el ID del desafío.
Los contratos HTTP, incluida la respuesta perdida no recuperable y el reinicio,
están en api_contract.md. La integración posterior 0046–0047 se describe arriba.

## Autorización de leases WhatsApp: base 0044 (incremento 2A)

0045 corrige únicamente la comprobación temporal: vuelve a validar expiración
después de resolver identidad y antes de renovar, sin cambiar firmas ni esquema.
Un lease que vence mientras espera un bloqueo no puede resucitar por renovación.

Solo persistencia; no activa rutas, comandos, UI ni resolución nueva en el webhook.
No modifica 0043 ni las asociaciones heredadas. Añade a `tb_whatsapp_user_contexts`
`authorization_origin`, `authorization_sender`, `authorization_link_id` (FK RESTRICT)
y `authorization_version`. La restricción permite todos nulos para filas previas,
o una tupla LEGACY (remitente, sin vínculo/versión) o VERIFIED (remitente,
vínculo/versión no nulos). El guard rechaza leases sin esa instantánea: no hay
backfill ni promoción de leases ya iniciados; antes de aplicar debe drenarse el
canal o aceptar el rechazo cerrado hasta liberación/expiración y nueva adquisición.

| RPC nueva | Argumentos | Resultado JSONB |
| --- | --- | --- |
| `fn_resolve_whatsapp_sender` | remitente TEXT canónico | `RESOLVED`, usuario y origen, vínculo/versión si VERIFIED; o `UNAVAILABLE` |
| `fn_admit_whatsapp_sender` | remitente TEXT, lease UUID, segundos INTEGER (120 por defecto; 30–300) | `ADMITTED`, identidad/epoch y `acquired=true`; o `BUSY`/`UNAVAILABLE`, `acquired=false` |
| `fn_revoke_whatsapp_link` | Auth UUID, vínculo UUID, versión BIGINT esperada | `REVOKED`, `NOT_FOUND` o `STALE` |

Los contratos están en `modules/whatsapp/whatsapp-authorization.types.ts`; siguen
siendo internos del backend. Resolver no autoriza una operación posterior por sí
solo: la admisión resuelve de nuevo y adquiere el lease en la misma transacción.
Si legacy y un vínculo activo apuntan al mismo usuario gana VERIFIED; si discrepan
se devuelve UNAVAILABLE. Sin vínculo activo, cualquier historial revocado para el
remitente impide fallback a legacy. Desde 0060, además, una cuenta con cualquier
historial VERIFIED tiene una marca permanente de retiro y ninguno de sus
`external_identifier` puede autorizar LEGACY, incluso después de revocar el
vínculo. Una re-verificación requiere un desafío nuevo y produce una identidad
VERIFIED/versionada; nunca convierte un lease antiguo. No hay recuperación
administrativa ni transferencia.

La entrada histórica por `p_user_id` se conserva solo para el backend legacy:
deriva y revalida el identificador actual de esa fila y no admite usuarios que
tengan historial de vínculos. No es la admisión nueva por remitente ni garantiza
por sí sola la correspondencia con un mensaje Meta previamente resuelto por
TypeScript. No realizar reasignaciones administrativas concurrentes con ese flujo.
La integración siguiente debe sustituir conjuntamente la búsqueda TypeScript y
esa adquisición por `fn_admit_whatsapp_sender`, que no acepta un usuario elegido.
Los identificadores históricos exactos se conservan para compatibilidad; las dos
entradas nuevas por remitente sí exigen el formato canónico numérico de Meta.

La renovación comprueba la misma identidad/origen/vínculo/versión de admisión,
además de lease/epoch/expiración; nunca migra de origen. Revocar exige la cuenta
Auth actual confirmada, propietario y versión esperada, incrementa versión y
marca REVOKED sin borrar historial. Repetir revocación propia es idempotente.
No borra propuestas, drafts, selección ni el lease: este queda no autorizado,
puede liberarse para limpieza y nunca renovarse/usarse para nuevas escrituras.
Una admisión posterior puede devolver BUSY hasta su liberación/expiración.

Inventario de operaciones protegidas por el guard actualizado:

- `fn_create_whatsapp_agent_draft`, `fn_update_whatsapp_agent_draft`,
  `fn_delete_whatsapp_agent_draft`;
- `fn_create_whatsapp_pending_proposal`, `fn_update_whatsapp_pending_proposal`,
  `fn_reject_whatsapp_pending_proposal`;
- `fn_transition_whatsapp_household_context`,
  `fn_assert_whatsapp_context_lease`, `fn_assert_whatsapp_active_context`;
- `fn_confirm_pending_expense_consistent`, `fn_confirm_pending_income_consistent`
  y sus entradas `*_eligible`.

Las seis escrituras de drafts/propuestas ya invocan el guard antes de escribir;
no se duplican sus cuerpos. Las cuatro confirmaciones se reemplazan preservando
firma y reglas financieras para tomar el gate antes de sus bloqueos existentes.
Los resultados terminales de confirmación conservan su idempotencia histórica,
sin crear movimientos: no equivalen a autorizar nuevos mensajes tras revocación.
El guard mantiene la validación ACTIVE y los filtros de hogar/actor.

Las RPC CRUD financieras de Web y las funciones base históricas no se convierten
en entradas WhatsApp: no reciben un lease. Sus grants no se retiran aquí;
FINDING-013 sigue siendo una vía privilegiada fuera de estos guards. No se afirma
que un service_role comprometido carezca de otras vías SQL para escribir.

No se ofrece migración inversa automática. Tras activación, eliminar columnas o
restaurar guards antiguos permitiría perder el fencing. Preferir corrección
forward-only; una reversión excepcional exige parar/drenar llamadores, revisar
leases e historial y aprobación separada. Nunca borrar vínculos, revocaciones,
datos financieros o eventos para recuperar compatibilidad. No aplicar 0044 ni
ninguna migración remota como parte de las pruebas locales.

## Vinculación WhatsApp: base aditiva 0043

Históricamente, la migración 0043 añadió persistencia y contratos SQL, sin endpoints,
interfaz Web, integración con el webhook ni backfill. Esa descripción corresponde al
alcance de 0043 por sí sola; no describe el comportamiento actual del repositorio.
La implementación posterior expone un contrato HTTP, pero no se afirma que exista
una interfaz Web de usuario. La vinculación no cambia la identidad interna, Auth,
memberships ni datos financieros.

- `tb_whatsapp_links`: propietario `user_id`, remitente canónico (8–15 dígitos,
  sin `+`, primer dígito distinto de cero), estado `ACTIVE`/`REVOKED`, versión
  positiva y fechas de creación/verificación/revocación. Índices únicos parciales
  por usuario y remitente activo. El historial revocado se conserva en la misma
  tabla; `(user_id, authorization_version)` es único. 0043 por sí sola no añadió
  una RPC de revocación o sustitución; `fn_revoke_whatsapp_link` se incorporó
  después. Una fila revocada no aparece como vínculo activo.
- `tb_whatsapp_link_challenges`: UUID, propietario, remitente esperado, digest
  SHA-256 hexadecimal, clave de idempotencia por usuario, estado, hasta cinco
  intentos, creación/expiración/resolución. Expira exactamente diez minutos después
  de crearse. Estados terminales: `CONSUMED`, `CANCELLED`, `EXPIRED`, `EXHAUSTED`.
  Un índice parcial impide dos `PENDING` por usuario, incluso si uno ya venció;
  iniciar otro cierra el anterior sin borrar su historia. El estado consultado
  proyecta `EXPIRED` para un pendiente vencido, sin escribir durante la consulta.
- `tb_whatsapp_link_attempt_buckets`: digest del remitente, ventana de quince
  minutos y contador hasta veinte. Limita también desafíos/códigos desconocidos;
  el digest del teléfono es seudonimización, no anonimización ni secreto fuerte.
- `tb_whatsapp_link_events`: evento, digest del conjunto de argumentos y resultado
  sanitizado. Referencia el identificador único de `tb_processed_whatsapp_events`.
  Una finalización reserva el evento, aplica intentos/consumo/vínculo y guarda el
  resultado en la misma transacción. Un error SQL revierte todo. Una redelivery
  idéntica devuelve el resultado guardado; un evento con otros argumentos o ya
  reservado por otro flujo devuelve `EVENT_CONFLICT` sin completar el vínculo.
  Un replay `LINKED` describe el resultado histórico del evento, no una autorización
  vigente; las operaciones ordinarias posteriores resuelven el vínculo activo y su
  versión antes de adquirir autorización.

## Retiro permanente de identidad LEGACY — 0060

`tb_whatsapp_legacy_identity_retirements` registra una fila por usuario interno
que completó alguna verificación, con FK `RESTRICT` a `tb_users` y el timestamp
real de la primera verificación. La migración toma el menor `verified_at` del
historial existente (`ACTIVE` o `REVOKED`); no modifica `external_identifier`,
Auth, hogares, membresías, actores ni selección persistente. La tabla tiene RLS
sin políticas y no concede DML a roles de aplicación.

El inicio y la finalización del desafío permiten coincidir con un
`external_identifier` únicamente si esa misma fila pertenece al usuario derivado
del Auth verificado. La finalización repite la comprobación bajo el gate y solo
retira LEGACY cuando inserta el vínculo. Vínculo, marca, consumo del desafío y
resultado de evento son atómicos. La marca no se elimina al revocar; por eso la
resolución anterior de P→Q no puede reaparecer como LEGACY después de revocar Q.
Una cuenta sin mapeo Auth no puede iniciar ni completar el desafío y nunca se
adopta por coincidencia telefónica.

Los contratos TypeScript están en `modules/whatsapp/whatsapp-linking.types.ts`. La
ruta actual `app/api/auth/whatsapp/link/route.ts` expone `GET`, `POST` y `DELETE`
para una sesión Web autenticada:

- `GET` consulta el estado del vínculo y del desafío de la cuenta autenticada.
- `POST` inicia un desafío con `phoneNumber` e `idempotencyKey`; el servidor obtiene
  la identidad desde la sesión autenticada y exige email confirmado. La respuesta
  `PENDING` entrega una sola vez el comando de verificación. No se afirma que haya
  una interfaz Web construida sobre este contrato.
- `DELETE` cancela el desafío pendiente identificado por `challengeId`. No revoca
  un vínculo VERIFIED activo. No se encontró un endpoint HTTP para revocar ese
  vínculo; la revocación existente es la operación SQL `fn_revoke_whatsapp_link`.

El servidor genera el secreto con 32 bytes de CSPRNG codificados en base64url y
persiste únicamente su digest SHA-256. La respuesta de inicio muestra el secreto
una vez como `VINCULAR <uuid> <secreto>`; el cliente no puede recuperarlo al repetir
la solicitud. El parser del webhook acepta ese formato y calcula el digest antes
de completar el desafío. Si se pierde el secreto, debe iniciarse otro desafío
cuando los límites de creación lo permitan.

Las RPC siguientes describen el contrato interno de PostgreSQL, no endpoints HTTP:

| RPC | Argumentos PostgreSQL | Resultado JSONB |
| --- | --- | --- |
| `fn_start_whatsapp_link_challenge` | Auth UUID, desafío UUID, remitente TEXT, digest TEXT, idempotencia UUID | Estado y, si existe, `challengeId`/`expiresAt`; conflictos/límite sin datos de otra cuenta |
| `fn_cancel_whatsapp_link_challenge` | Auth UUID, desafío UUID | Estado terminal y `challengeId`, o `NOT_FOUND` |
| `fn_get_whatsapp_link_state` | Auth UUID | `link` activo y último `challenge`, o null; sin remitente completo ni digest |
| `fn_complete_whatsapp_link_challenge` | desafío UUID, remitente TEXT, digest TEXT, evento TEXT | `LINKED`/`linkId`, `INVALID`, `UNAVAILABLE`, `RATE_LIMITED` o `EVENT_CONFLICT` |

Iniciar admite como máximo tres desafíos nuevos en quince minutos y exige un
minuto entre creaciones. Cancelar no reinicia esos límites. La RPC es idempotente
para la misma clave y argumentos y devuelve el desafío existente, pero el servicio
HTTP no vuelve a entregar el secreto: si detecta que esa solicitud ya inició el
desafío, responde `RESTART_REQUIRED`. Cambiar argumentos para la misma clave
produce `IDEMPOTENCY_CONFLICT`. El servidor actual genera el secreto con CSPRNG
(32 bytes), calcula SHA-256 y lo muestra una sola vez en
`VINCULAR <uuid> <secreto>`; solo se almacena el digest. Si se pierde el secreto,
debe iniciarse otra solicitud respetando los límites.

El índice global único de digest evita reutilizar el mismo secreto en desafíos
distintos. Un código incorrecto desde el remitente esperado incrementa el contador
del desafío; un remitente distinto no puede agotar a la víctima, pero consume su
propio presupuesto por remitente. Los intentos repetidos con el mismo evento no
incrementan contadores. El límite por remitente es fijo, no deslizante. Los
contadores están compartidos por todas las instancias PostgreSQL.

### Transición y rollback

En la implementación histórica de 0043, cualquier coincidencia de remitente en
`external_identifier` producía `UNAVAILABLE`, incluso si pertenecía a la misma
cuenta. Desde 0060, el propietario exacto de esa fila puede promover su propio
identificador LEGACY después de demostrar posesión mediante el desafío. Una
coincidencia que pertenece a otra cuenta continúa produciendo `UNAVAILABLE`; no
se permite transferir una identidad por posesión del teléfono. La finalización
vuelve a comprobar la propiedad bajo el gate transaccional antes de crear el
vínculo.

La primera verificación completada crea una marca permanente de retirada LEGACY
para la cuenta interna. La marca no se elimina al revocar posteriormente el vínculo
VERIFIED. Por tanto, tanto promover P como verificar un número libre Q retira de
forma permanente el fallback LEGACY de esa cuenta; revocar Q no reactiva P ni
ningún otro `external_identifier` suyo.

Cancelar un desafío pendiente solo cambia el estado de ese desafío. Revocar un
vínculo VERIFIED es una operación distinta y no deshace la marca de retirada.
El canal intercepta el prefijo reservado `VINCULAR` después de validar el webhook
y antes de resolver la identidad ordinaria o ejecutar el agente; códigos inválidos
no se envían al agente.

No hay limpieza automática. La operación sostenida del flujo requiere definir
retención, limpieza y presupuesto del ledger/contadores, sin borrar correlaciones
durante la ventana de redelivery. Una limpieza de desafíos tampoco podrá permitir
eludir límites de creación. Nunca se deben registrar códigos, digests, remitentes
completos ni cuerpos de mensajes en logs.

La migración es transaccional y no idempotente. Si falla, su `ROLLBACK` transaccional
no deja objetos parciales. Para revertir una aplicación ya confirmada, primero
deshabilitar futuros llamadores y verificar que no existen vínculos/desafíos/eventos
que deban conservarse; respaldar ese historial bajo acceso restringido. Solo con
autorización eliminar las cuatro entradas y el helper, luego el ledger específico,
contadores, desafíos y vínculos, sin `CASCADE`. No borrar eventos del ledger
compartido: podrían afectar la deduplicación. Con vínculos en uso, preferir una
migración correctiva y no una reversión destructiva. Nada de esto se ejecuta aquí.

## Correlación de invitaciones (`0038`)

`tb_household_invitations.creator_user_id` referencia `tb_users.id` y
`idempotency_key` es UUID. Ambos son nulos para filas históricas/sin correlación
o ambos están presentes. El índice único parcial `(creator_user_id, idempotency_key)`
define el ámbito por actor, no por household. La RPC autenticada resuelve el actor
desde `auth_user_id`, bloquea su fila y la membership activa, compara household/email
normalizado y persiste correlación, invitación y notificación atómicamente.
No guarda el token en plaintext ni expone su hash. La firma histórica de creación
se conserva; ya no elimina invitaciones correlacionadas al expirar. No se añaden
grants DELETE ni mecanismos de cleanup. Recuperar IDs no recupera el enlace original.

Version: 1.0

---

# 1. Propósito

Este documento define el modelo conceptual y lógico de datos de HouseMate AI para el MVP.

Su objetivo es establecer:

- Las entidades principales.
- Las relaciones entre entidades.
- Las reglas de integridad más importantes.
- La información necesaria para registrar y consultar gastos.
- La información necesaria para registrar y consultar ingresos.
- La estructura necesaria para soportar reglas de reparto.
- La información necesaria para procesar facturas.

El modelo deberá mantener una separación clara entre:

- Datos financieros.
- Configuración.
- Archivos.
- Información generada o interpretada por IA.

El modelo deberá ser suficientemente flexible para evolucionar hacia múltiples usuarios, hogares y módulos financieros adicionales, pero sin implementar dichas funcionalidades durante el MVP.

---

# 2. Principios del modelo

## DM-001 — PostgreSQL es la fuente de verdad

Los datos financieros oficiales deberán almacenarse en PostgreSQL.

La IA, WhatsApp y otros servicios externos no serán fuentes de verdad.

---

## DM-002 — Los balances se calculan

Los balances no se almacenarán como valores independientes.

Se calcularán a partir de los gastos y sus distribuciones.

Esto evita inconsistencias entre el balance almacenado y las transacciones reales.

---

## DM-003 — El gasto es la entidad financiera principal

El gasto representa la transacción registrada por el usuario.

Puede contener:

- Información general de la compra.
- Productos adquiridos.
- Categorías.
- Distribución entre integrantes.
- Referencia a una factura.

---

## DM-004 — Las reglas de reparto son configuración

Las reglas de reparto no forman parte directamente del gasto.

Representan configuraciones reutilizables que pueden aplicarse a diferentes gastos.

---

## DM-005 — Los datos interpretados por IA deben poder verificarse

Cuando la IA extraiga información de una factura o de un mensaje, el resultado deberá pasar por el flujo de confirmación antes de convertirse en información financiera definitiva.

---

## DM-006 — Los archivos y los datos estructurados estarán separados

Las imágenes de facturas se almacenarán en Supabase Storage.

PostgreSQL almacenará únicamente sus referencias y metadatos relevantes.

---

# 3. Modelo conceptual

Las principales entidades del MVP son:

```text
                    ┌───────────────┐
                    │    Contexto   │
                    │    Usuario    │
                    └───────┬───────┘
                            │
                            │
                            ▼
                    ┌───────────────┐
                    │     Gasto     │
                    └───────┬───────┘
                            │
              ┌─────────────┼─────────────┐
              │             │             │
              ▼             ▼             ▼
        ┌───────────┐ ┌────────────┐ ┌──────────────┐
        │ Productos │ │ Categoría  │ │   Factura    │
        └───────────┘ └────────────┘ └──────────────┘
                            │
                            │
                            ▼
                    ┌───────────────┐
                    │ Regla de      │
                    │ reparto       │
                    └───────┬───────┘
                            │
                            ▼
                    ┌───────────────┐
                    │ Distribución  │
                    │ del gasto     │
                    └───────────────┘
```

El término "Contexto Usuario" representa el contexto desde el cual se registran y consultan los gastos.

Durante el MVP existirá un único contexto de hogar.

El modelo no deberá depender estructuralmente de que exista únicamente un usuario.

`Expense` e `Income` serán entidades independientes. No existirá una entidad base compartida ni una tabla genérica de movimientos financieros.

Además del flujo de gastos mostrado, `Household` tendrá ingresos asociados mediante `Income.household_id`, y cada ingreso pertenecerá a un integrante mediante `Income.member_id`.

# 4. Entidades principales

## 4.1 User

Representa a una persona que utiliza HouseMate AI.

MVP

No se implementará un sistema completo de autenticación.

Sin embargo, se recomienda mantener un identificador lógico que permita asociar los datos con el usuario que los genera.

En el caso de WhatsApp, el identificador podrá estar relacionado con el número de teléfono utilizado por el canal.

Atributos conceptuales
User
├── id
├── display_name
├── auth_user_id (nullable)
├── external_identifier
└── created_at
Notas
external_identifier permite asociar al usuario con un identificador externo sin acoplar el modelo directamente a WhatsApp.
No se almacenarán contraseñas durante el MVP.
`auth_user_id` permite vincular opcionalmente la identidad de Supabase Auth con
este usuario sin reemplazar `external_identifier`. Web resuelve su contexto por
la sesión autenticada; WhatsApp relaciona el remitente con `external_identifier`
y resuelve sus memberships activas antes de invocar el agente.

# 5. Household

Representa el contexto financiero compartido por un grupo de usuarios.

MVP

Un usuario puede tener memberships en varios hogares. Web mantiene su mecanismo
actual de selección. WhatsApp guarda una selección independiente por usuario y
canal; no reutiliza cookies de Web ni usa `HOUSEMATE_MVP_HOUSEHOLD_ID` como
fuente del hogar activo.

WhatsApp selecciona automáticamente el único hogar con membership `ACTIVE`. Si
hay varios hogares y no existe una selección vigente, solicita una elección
antes de ejecutar herramientas. La selección se valida en cada mensaje y la
elección numérica solo se acepta desde un menú vigente asociado al número emisor
de WhatsApp. El menú vence a los 30 minutos.

Atributos conceptuales
Household
├── id
├── name
└── created_at

# 6. HouseholdMember

Relaciona usuarios con un hogar.

MVP

La relación podrá existir en el modelo de datos, pero no se desarrollará una funcionalidad completa para administrarla.

Atributos conceptuales
HouseholdMember
├── id
├── household_id
├── user_id
├── display_name
└── created_at
Restricciones
household_id → Household.id

El esquema actual no tiene un estado de membership. En el resolver de contexto
autenticado, las filas existentes se consideran activas; una futura revocación
requiere agregar una política o columna explícita.
user_id → User.id

Un mismo usuario podrá pertenecer a un hogar.

El modelo no deberá impedir futuras relaciones con múltiples hogares, aunque esa funcionalidad quede fuera del MVP.

# 7. Expense

Representa un gasto registrado por el usuario.

Es la entidad financiera principal del sistema.

Atributos
Expense
├── id
├── household_id
├── created_by
├── paid_by
├── category_id
├── merchant
├── total_amount
├── currency
├── expense_date
├── description
├── status
├── source
├── created_at
└── updated_at
Campos principales
created_by

Identifica al integrante del hogar que creó o registró el gasto.

paid_by

Identifica al integrante del hogar que realizó el pago. Puede ser diferente de `created_by` y es el campo utilizado para determinar quién adelantó el dinero en el cálculo de balances.

Relaciones

```text
created_by → HouseholdMember.id
paid_by    → HouseholdMember.id
```

Ambos integrantes deberán pertenecer al hogar indicado por `household_id`.

category_id

Referencia opcional a la categoría general del gasto.

```text
category_id → Category.id
```

Un gasto simple podrá utilizar `Expense.category_id` sin necesidad de crear registros `ExpenseItem`.

merchant

Nombre del establecimiento donde se realizó la compra.

Es opcional. Cuando el usuario no informe un comercio o este no pueda determinarse, se almacenará `NULL`. No se utilizarán cadenas vacías ni valores artificiales como `"Desconocido"` o `"Sin comercio"` para representar su ausencia.

Ejemplo:

D1
Éxito
Carulla
total_amount

Valor total del gasto.

Se almacenará como tipo numérico adecuado para valores monetarios.

No deberá utilizarse float para almacenar dinero.

currency

Moneda del gasto.

Para el MVP se utilizará principalmente:

COP

Se mantiene el campo para permitir expansión futura.

Durante el MVP, el backend asignará `COP` desde configuración; la API y el agente no podrán modificar libremente `currency`. Income no incorpora un campo de moneda en su modelo mínimo y sus montos también se interpretarán exclusivamente como COP durante el MVP.

expense_date

Fecha en la que ocurrió el gasto.

Debe ser independiente de created_at.

description

Descripción opcional del gasto.

Ejemplo:

Compra de mercado
status

Estado del registro.

Estados mínimos:

PENDING
CONFIRMED
CANCELLED

El gasto no deberá considerarse parte de los balances mientras no esté confirmado.

source

Origen del registro.

Valores posibles:

WEB
WHATSAPP
RECEIPT

Esto permitirá conocer cómo se originó el registro sin acoplar la lógica financiera al canal.

# 8. ExpenseItem

Representa un producto o concepto individual dentro de un gasto.

Es especialmente importante para el análisis de facturas.

Atributos
ExpenseItem
├── id
├── expense_id
├── name
├── quantity
├── unit_price
├── total_amount
├── category_id
└── created_at

`ExpenseItem.category_id` referencia `Category.id` y representa la categoría específica del producto o concepto. Puede coexistir con la categoría general definida en `Expense.category_id`.

Ejemplo

Una factura:

Pan 5.000
Leche 4.500
Comida para gato 35.000

se representa como:

Expense
└── ExpenseItem
├── Pan
├── Leche
└── Comida para gato

# 9. Category

Representa la categoría financiera de un gasto o producto.

Ejemplos
Vivienda
Alimentación
Transporte
Salud
Mascotas
Ocio
Servicios
Compras
Educación
Deudas y obligaciones
Viajes
Impuestos
Otros
Salario
Honorarios
Atributos
Category
├── id
├── movement_type?   (EXPENSE | INCOME)
├── level?           (MACRO | MICRO)
├── parent_id?
├── name
├── description
├── is_active
├── created_at
└── updated_at

Las categorías constituyen un catálogo preconfigurado mediante seed/configuración
y consultable desde la aplicación. El Agent puede agregar únicamente una nueva
MICRO bajo una MACRO existente y activa después de una confirmación explícita;
no se permite crear MACROS, modificar categorías existentes ni crear un tercer
nivel. La categoría continúa siendo global, no pertenece a un household.

`Category` utiliza un catálogo canónico con separación semántica por
`movement_type` (`EXPENSE` o `INCOME`) y exactamente dos niveles:
`MACRO → MICRO`. El seed `database/seeds/0002_categories_hierarchical.sql`
crea las categorías tipadas con UUIDs deterministas. No se agregan categorías
por hogar ni un tercer nivel.

Las 15 filas históricas del seed inicial se conservan con sus mismos IDs,
nombres y referencias. Permanecen legacy (`movement_type`, `level` y `parent_id`
en `NULL`) porque el repositorio no permite inferir de forma segura el tipo de
movimiento de referencias históricas compartidas. La nueva taxonomía no
reinterpreta ni migra automáticamente esos registros.

Catálogo canónico de Expense:

| Macro | Micros |
| --- | --- |
| Vivienda | Arriendo; Administración; Servicios públicos; Empleada; Mantenimiento y reparaciones; Muebles y decoración; Electrodomésticos |
| Alimentación | Supermercado; Comida en calle; Domicilios; Mecato; Restaurantes; Cafeterías |
| Transporte | Gasolina; Transporte público; Taxi; Transporte por aplicación; Mantenimiento del vehículo; Seguro del vehículo; Parqueadero; Peajes; Transporte intermunicipal |
| Salud | Seguro médico; Medicamentos; Consultas médicas; Exámenes médicos; Odontología |
| Bienestar | Gimnasio; Suplementos; Spa; Masajes; Terapias y tratamientos |
| Educación | Cursos y capacitaciones; Matrículas; Materiales; Libros; Certificaciones |
| Entretenimiento | Cine/Teatro; Suscripciones; Alcohol; Fiesta; Festivales; Videojuegos; Hobbies |
| Viajes | Tiquetes; Hotel; Comida; Transporte; Actividades; Seguro de viaje |
| Ropa y Calzado | Ropa; Calzado; Accesorios |
| Cuidado Personal | Cuidado facial; Cuidado corporal; Maquillaje; Otros |
| Comunicaciones | Celular; Internet; Telefonía; Otros |
| Gastos Personales | Regalos; Donaciones; Rifas; Otros |
| Mascota | Colegio; Veterinario; Medicamentos; Comida; Guardería; Accesorios; Higiene |
| Impuestos y Obligaciones | Impuestos; Multas; Trámites; Comisiones bancarias; Otros |

Catálogo canónico de Income:

| Macro | Micros |
| --- | --- |
| Salario | Sueldo mensual; Bonos; Horas extras; Comisiones; Prestaciones; Otros |
| Negocios y Freelance | Freelance; Servicios profesionales; Ventas de bienes; Ventas de productos; Otros |
| Ingresos por Capital | Dividendos; Intereses; Rendimientos de inversiones; Alquileres; Otros |
| Otros Ingresos | Regalos; Subsidios; Reembolsos; Premios; Otros |
| Préstamos y Financiamiento | Préstamos recibidos; Otros |

Los micros son clasificación estructurada. El detalle específico continúa en
`description`: por ejemplo, `Vivienda → Servicios públicos` con descripción
`Agua`, o `Cuidado Personal → Cuidado facial` con descripción `Retinol`.

`Category` continúa siendo un catálogo global, pero las nuevas operaciones de
creación y actualización de Expense e Income validan que la categoría sea una
microcategoría activa del tipo de movimiento correcto y con un padre macro
válido. Las referencias de categorías legacy se preservan para mantener la
compatibilidad de los registros históricos y sus lecturas.

Los consumidores internos pueden usar `listHierarchicalCategories` con un
`movementType` explícito (`EXPENSE` o `INCOME`). Esta consulta devuelve solo
micros activas tipadas, junto con `macroId`, `macroName`, `parentId` y la ruta
`Macro → Micro`, con orden determinista por macro, micro e identificador. No
devuelve macros finales ni categorías legacy. El endpoint público existente de
categorías conserva su contrato `{ data: [{ id, name }] }` en este incremento.

# 10. Income

Representa una entrada de dinero que pertenece a un integrante del hogar.

`Income` es una entidad independiente de `Expense`. No contiene items, pagador, distribuciones ni reglas de reparto.

Atributos

```text
Income
├── id
├── household_id
├── created_by
├── member_id
├── amount
├── income_date
├── description
├── category_id
├── created_at
└── updated_at
```

Relaciones

```text
household_id → Household.id
created_by   → HouseholdMember.id
member_id    → HouseholdMember.id
category_id  → Category.id
```

`created_by` identifica al integrante que registró el ingreso y se obtiene del contexto controlado. `member_id` identifica al integrante al que pertenece el ingreso. Pueden ser diferentes, pero ambos deberán pertenecer al hogar indicado por `household_id`.

`category_id` será opcional. `amount` deberá ser mayor que cero y `income_date` representará la fecha en que se recibió el ingreso.

Los ingresos se persistirán después de la confirmación correspondiente. No se agregarán estados, drafts, recurrencia, auditoría adicional ni entidades auxiliares.

# 11. SharingRule

Representa una regla reutilizable para determinar cómo se distribuye un gasto entre los integrantes del hogar.

Las reglas se cargarán mediante seed/configuración. El MVP permite consultarlas y aplicarlas, pero no requiere CRUD de reglas.

Ejemplos
50 / 50
70 / 30
100 / 0

También podrá utilizarse una regla basada en porcentajes.

Atributos
SharingRule
├── id
├── household_id
├── name
├── description
├── created_at
└── updated_at

# 12. SharingRuleMember

Representa la participación de un integrante dentro de una regla de reparto.

Atributos
SharingRuleMember
├── id
├── sharing_rule_id
├── household_member_id
└── percentage
Restricciones

La suma de los porcentajes de una regla deberá ser exactamente:

100%

Ejemplo:

Regla: 60 / 40

Felipe 60%
Pareja 40%
----------------

Total 100%

# 13. ExpenseDistribution

Representa cuánto del gasto corresponde a cada integrante.

Esta entidad es importante porque la regla utilizada para un gasto puede cambiar posteriormente.

Por esta razón, el gasto deberá almacenar su distribución efectiva y no depender únicamente de la regla utilizada.

Atributos
ExpenseDistribution
├── id
├── expense_id
├── household_member_id
├── amount
└── percentage
Ejemplo

Para un gasto de:

**100.000 COP**

con una distribución:

60 / 40

se almacenará:

Felipe 60.000 60%
Pareja 40.000 40%

El balance podrá calcularse posteriormente utilizando estas distribuciones.

# 14. Receipt

Representa la información asociada a una factura o comprobante.

La imagen física no se almacenará en PostgreSQL.

Atributos
Receipt
├── id
├── household_id
├── conversation_key
├── expense_id (nullable)
├── storage_path
├── original_filename
├── mime_type
├── uploaded_at
├── processing_status
└── analysis_payload (nullable JSON)
processing_status

Estados mínimos:

PENDING
PROCESSED
FAILED

`expense_id` permanecerá en `NULL` mientras la imagen se analiza y el usuario revisa la propuesta. El análisis identificará el registro mediante `Receipt.id` (`receiptId`) y `storage_path`.

`household_id` referencia `Household.id` y se asignará desde el contexto controlado al crear el receipt. Esta relación permite validar la propiedad del receipt mientras `expense_id` sea `NULL`. Al asociarlo con un gasto, `Receipt.household_id` deberá coincidir con `Expense.household_id`.

`conversation_key` se resolverá desde el canal/contexto controlado y permitirá recuperar el receipt durante una aclaración posterior sin usar memoria del proceso. `analysis_payload` conservará únicamente la extracción estructurada parcial o completa y, cuando corresponda, la lista `missingFields`; no constituye información financiera confirmada.

Solo podrá existir un receipt activo sin Expense por `household_id + conversation_key`. Para esta regla, activo significa `expense_id IS NULL` y estado `PENDING` o `FAILED`. Si llega otra imagen antes de completar, cancelar o asociar el receipt activo, el backend conservará el existente y rechazará el nuevo análisis con conflicto.

Después de confirmar y crear el gasto, `Receipt.expense_id` se actualizará con el identificador de `Expense`. Si el usuario cancela la propuesta, el backend eliminará el registro `Receipt` y su archivo de Storage. No se agregarán estados adicionales.

Si el análisis falla técnicamente, el receipt quedará en `FAILED` y se conservarán el registro y el archivo para permitir un reintento explícito con el mismo `receiptId`. El reintento volverá a `PENDING` antes de invocar el análisis; si vuelve a fallar, permanecerá en `FAILED`. Un receipt `FAILED` no podrá asociarse a un gasto.

Si el análisis termina pero la extracción es incompleta, el receipt permanecerá en `PENDING`, conservará el archivo, `analysis_payload` y el mismo `receiptId` mientras el agente solicita los datos faltantes. La respuesta posterior recuperará el receipt mediante `household_id + conversation_key` y actualizará ese payload. Cuando la propuesta quede completa, pasará a `PROCESSED`; solo un receipt `PROCESSED` podrá asociarse a un Expense confirmado.

# 15. AI Extraction

La información interpretada por la IA no deberá convertirse automáticamente en información financiera definitiva.

Cuando se procese una factura, el agente podrá producir una estructura temporal similar a:

AI Extraction
├── merchant
├── date
├── total
├── items
│ ├── name
│ ├── quantity
│ ├── price
│ └── category
└── confidence

Durante el MVP no es necesario crear una tabla independiente para cada extracción.

El resultado podrá mantenerse temporalmente durante el flujo de confirmación.

Una vez confirmado por el usuario, la información relevante se persistirá en las entidades financieras correspondientes.

## 15.1 PendingProposal

Conserva la propuesta exacta presentada al usuario entre solicitudes separadas. No representa un movimiento financiero ni una fuente de verdad definitiva.

```text
PendingProposal
├── id
├── household_id
├── conversation_key
├── operation_type
├── payload
├── status
├── created_at
├── updated_at
├── resolved_at
├── expense_id
└── income_id
```

`conversation_key` identifica de forma controlada la conversación o canal dentro del hogar. `operation_type` se limitará a `CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE`, `CREATE_INCOME`, `UPDATE_INCOME` y `DELETE_INCOME`. `payload` conservará los datos propuestos y los identificadores necesarios para ejecutar exactamente la operación presentada.

Los estados persistidos son `AWAITING_CONFIRMATION`, `COMPLETED` y `REJECTED`.
Al confirmar, la propuesta pasa a `COMPLETED` y conserva la referencia
financiera; al rechazar, pasa a `REJECTED`, fija `resolved_at` y conserva
`expense_id` e `income_id` en `NULL`. La propuesta no se elimina al resolverla.
`expense_id` mantiene la FK al Expense para preservar las invariantes del
flujo de gastos. `income_id` conserva el UUID histórico del Income confirmado,
pero no mantiene una FK viva: eliminar un Income no debe eliminar ni bloquear
la propuesta terminal que documenta su confirmación.
Solo podrá existir una propuesta activa por `household_id + conversation_key`.

Si llega una nueva operación de escritura mientras ya existe una propuesta pendiente para la misma clave, el backend rechazará la nueva operación con un conflicto y conservará intacta la propuesta anterior. El agente deberá pedir al usuario confirmar o rechazar primero esa propuesta. No se sobrescribirá el payload pendiente.

Una confirmación o rechazo incluirá internamente el `PendingProposal.id` que fue presentado. El backend solo ejecutará el payload si ese identificador pertenece al contexto controlado. Una propuesta `REJECTED` responde de forma idempotente al rechazo repetido y no ejecuta operaciones; una propuesta `COMPLETED` no puede volver a rechazarse. Las propuestas inexistentes, de otro contexto o de una operación no soportada responden de forma segura sin ejecutar ninguna operación. Esto evita que una confirmación o rechazo tardío ejecute otra operación.

La confirmación conserva además la versión `updated_at` observada al preparar la propuesta. La RPC adquiere el bloqueo de la fila y aborta sin escribir si esa versión cambió, por lo que los datos financieros nunca se crean desde un payload obsoleto.

## 15.2 AgentCategoryDraft

`AgentCategoryDraft` conserva una operación incompleta de `CREATE_EXPENSE` o
`CREATE_INCOME` mientras falta seleccionar una categoría del catálogo canónico.
También puede conservar una solicitud pendiente de creación de MICRO bajo una
MACRO existente, siempre que todavía no se haya confirmado. Durante la
transición, las filas legacy sin clasificación siguen siendo válidas. No es una
`PendingProposal` financiera; la creación de categoría requiere una
confirmación independiente y, después, la operación financiera sigue su propio
flujo de propuesta y confirmación.

```text
AgentCategoryDraft
├── id
├── household_id
├── actor_member_id
├── conversation_key
├── operation_type
├── payload
├── status = AWAITING_CATEGORY
├── pending_category_creation? (name, movement_type, parent_macro_id)
├── created_at
└── updated_at
```

El draft se aísla por `household_id + actor_member_id + conversation_key`,
expira lógicamente después de 30 minutos sin actividad y se elimina al
cancelarse o convertirse en una `PendingProposal` completa. Las categorías se
resuelven siempre contra `tb_categories`; el draft no almacena IDs inventados
ni permite crear categorías.

## 15.3 ProcessedWhatsAppEvent

Registra la deduplicación mínima de eventos de WhatsApp.

```text
ProcessedWhatsAppEvent
├── id
├── external_event_id
└── processed_at
```

`external_event_id` será obligatorio y tendrá una restricción `UNIQUE`. Un reintento con el mismo identificador no volverá a ejecutar el agente ni una operación financiera.

El webhook intentará reservar el identificador mediante una inserción atómica. Un conflicto de unicidad identificará el evento como duplicado. Si un procesamiento posterior falla, se registrará el error y el usuario podrá reenviar la operación como un nuevo mensaje; no se agregará un workflow de reintentos al MVP.

## 15.4 WhatsAppUserContext

`tb_whatsapp_user_contexts` conserva el hogar seleccionado y el estado temporal
del menú por `user_id`. La selección guarda tanto `selected_household_id` como
`selected_member_id`, vinculados por una FK compuesta a la membership. El menú
guarda los hogares ofrecidos, el `phone_number_id` al que pertenece y su
expiración. La tabla tiene RLS habilitado sin políticas para clientes; el
acceso se limita al backend mediante repositorios y RPCs otorgados a
`service_role`.

El contexto guarda además un lease con vencimiento y época. El backend lo usa
para serializar mensajes simultáneos del mismo usuario y rechazar escrituras,
confirmaciones o respuestas que procedan de una ejecución que perdió el lease.
Las RPC de creación, actualización, rechazo y confirmación vuelven a comprobar
la selección y la membership `ACTIVE`; confirmación lo hace dentro de la misma
transacción que crea el movimiento.

# 16. Relaciones principales

User
│
▼
HouseholdMember
│
▼
Household
│
├───────────────┐
│ │
▼ ▼
Expense SharingRule
│ │
├───────┐ ▼
│ │ SharingRuleMember
▼ │
ExpenseItem
│
▼
Category

Expense.category_id → Category.id
ExpenseItem.category_id → Category.id

Expense
│
├── ExpenseDistribution
│
└── Receipt

Household
│
└── Receipt (antes y después de asociarlo a Expense)

Household
│
└── Income
├── created_by → HouseholdMember
├── member_id → HouseholdMember
└── category_id → Category (opcional)

# 17. Integridad financiera

El modelo deberá garantizar las siguientes reglas.

## 17.1 Total del gasto

Expense.total_amount > 0

La suma de los items deberá cumplir:

```text
SUM(ExpenseItem.total_amount) <= Expense.total_amount
```

El backend validará esta regla al crear un gasto y cada vez que un PATCH modifique el total o reemplace los items. Si se supera el total del gasto, rechazará toda la operación como error de validación; no truncará, limitará ni prorrateará valores.

## 17.2 Distribución

Para un gasto confirmado:

SUM(ExpenseDistribution.amount)
=

Expense.total_amount

Los montos de `ExpenseDistribution` se calcularán mediante el método de restos mayores en centavos:

1. Los porcentajes se validarán individualmente y deberán sumar exactamente `100.00`.
2. `Expense.total_amount` se convertirá a centavos enteros.
3. Para cada integrante se calculará la asignación exacta `total_centavos × porcentaje / 100` usando aritmética decimal exacta.
4. La asignación inicial será la parte entera inferior de cada resultado.
5. Los centavos residuales se asignarán, uno por uno, en orden descendente de parte fraccionaria.
6. Los empates se resolverán por `HouseholdMember.id` (`memberId`) en orden ascendente.

El resultado se persistirá con dos decimales y deberá sumar exactamente `Expense.total_amount`. Los cálculos financieros definitivos no utilizarán resultados intermedios de punto flotante.

Ejemplo: para `10.01` con porcentajes `50.00 / 50.00`, las asignaciones exactas son `500.5 / 500.5` centavos. Después de asignar `500 / 500`, el centavo residual corresponde al `memberId` menor. Los montos finales serán `5.01 / 5.00` y sumarán `10.01`.

Para tres partes iguales se representarán los porcentajes con la escala persistente aprobada, por ejemplo `33.33 / 33.33 / 33.34`; no se almacenarán porcentajes periódicos con precisión superior a `NUMERIC(5,2)`.

## 17.3 Porcentajes

Para una regla de reparto:

SUM(SharingRuleMember.percentage)
=

100

## 17.4 Valores monetarios

Los valores monetarios deberán utilizar tipos numéricos adecuados para evitar errores de precisión.

No se utilizarán valores de tipo float para almacenar dinero.

## 17.5 Estados

Solo los gastos confirmados participarán en:

balances;
estadísticas;
tendencias;
consultas financieras.

Un gasto `PENDING` podrá eliminarse físicamente porque todavía no forma parte de la información financiera oficial. Eliminar un gasto `CONFIRMED` cambiará su estado a `CANCELLED`. Una eliminación sobre un gasto ya `CANCELLED` no producirá cambios adicionales.

El flujo actual del MVP no crea registros Expense en estado `PENDING`: las propuestas se conservan en `PendingProposal` y `POST /api/expenses` persiste el gasto como `CONFIRMED` después de la confirmación. `PENDING` queda reservado documentalmente para compatibilidad con un posible flujo futuro; su semántica de eliminación se mantiene, pero no constituye un caso obligatorio de implementación o prueba del MVP.

Los balances, dashboard, estadísticas y consultas financieras utilizarán exclusivamente gastos `CONFIRMED`; los gastos `PENDING` y `CANCELLED` quedarán excluidos.

## 17.6 Ingresos

Para cada ingreso:

```text
Income.amount > 0
```

`Income.created_by` y `Income.member_id` deberán pertenecer a `Income.household_id`. `Income.category_id`, cuando exista, deberá referenciar una categoría válida.

# 18. Cálculo de balances

Los balances no serán almacenados.

Se calcularán a partir de:

Gastos confirmados
│
▼
Distribuciones
│
▼
Monto pagado por integrante, determinado mediante Expense.paid_by
│
▼
Balance

Ejemplo:

Total de gastos:

Felipe pagó 300.000
Pareja pagó 100.000

Total 400.000

Si el reparto esperado es 50/50:

Participación esperada:

Felipe 200.000
Pareja 200.000

Entonces:

Felipe:
**300.000 - 200.000 = +100.000**

Pareja:
**100.000 - 200.000 = -100.000**

El sistema puede determinar que la pareja debe compensar a Felipe por:

**100.000 COP**

La lógica exacta de cálculo se implementará en el dominio y no en el agente. `Expense.created_by` no se utilizará para determinar quién pagó.

Los ingresos no participarán en este cálculo. Registrar, editar o eliminar un ingreso no modificará el balance de compensación entre integrantes.

# 19. Dashboard

El dashboard no tendrá tablas propias para almacenar indicadores derivados.

Los siguientes valores serán calculados a partir de los datos financieros:

total de ingresos;
total gastado;
resultado neto;
gasto por categoría;
ingreso por integrante;
evolución temporal (P1, no obligatoria para el MVP);
distribución de gastos;
balance entre integrantes;
cantidad de gastos confirmados.

Para calcular el gasto por categoría sin duplicar montos:

- cada `ExpenseItem` categorizado aportará su `total_amount` a `ExpenseItem.category_id`;
- la parte restante de `Expense.total_amount`, después de restar los totales de los items categorizados, se atribuirá a `Expense.category_id` cuando exista;
- si no existe `Expense.category_id`, la parte restante quedará sin categorizar;
- la suma atribuida a categorías para un gasto nunca podrá superar `Expense.total_amount`.

Si un gasto no tiene items categorizados, todo su `total_amount` se atribuirá a `Expense.category_id` cuando exista.

El campo de salida `byCategory` del dashboard representará exclusivamente gasto confirmado por categoría. `Income.category_id` no se mezclará en esa colección; las categorías de ingresos se utilizarán únicamente al filtrar o resumir ingresos.

Los resúmenes financieros generales calcularán:

```text
totalIncome = SUM(Income.amount)
totalSpent  = SUM(Expense.total_amount confirmado)
netAmount   = totalIncome - totalSpent
```

Por integrante, `memberIncome` se calculará agrupando `Income.amount` por `Income.member_id` y formará parte del resumen del dashboard. Estos agregados no se almacenarán.

Cuando sea necesario optimizar consultas, se podrán incorporar posteriormente:

índices;
vistas;
materialized views;
estrategias de agregación.

No se implementarán durante el MVP sin una necesidad demostrada.

# 20. Consultas mediante lenguaje natural

Las consultas realizadas al agente utilizarán PostgreSQL como fuente de información.

Ejemplo:

Usuario:
"¿Cuánto gastamos en restaurantes este mes?"

Flujo:

Usuario
↓
Agent
↓
Tool
↓
Consulta controlada
↓
PostgreSQL
↓
Resultado
↓
Agent
↓
Respuesta

El agente no deberá construir ni ejecutar consultas SQL arbitrarias directamente sobre la base de datos.

Las herramientas deberán controlar las operaciones permitidas.

# 21. Facturas

El procesamiento de facturas seguirá el siguiente flujo:

Fotografía
↓
Storage
↓
Agent / AI
↓
Extracción
↓
Clasificación
↓
Propuesta
↓
Confirmación del usuario
↓
Expense
↓
ExpenseItem
↓
ExpenseDistribution

La información obtenida mediante IA se considera provisional hasta que el usuario confirme el registro.

# 22. Identificadores

Las entidades utilizarán identificadores internos únicos.

Se recomienda utilizar UUID para las entidades principales.

Esto evita depender de identificadores secuenciales expuestos públicamente y facilita futuras integraciones.

Los identificadores externos, como el identificador de WhatsApp, deberán mantenerse separados de los identificadores internos.

# 23. Auditoría mínima

El MVP no implementará un sistema completo de auditoría.

Las entidades principales deberán incluir:

created_at
updated_at

cuando corresponda.

Esto será suficiente para conocer cuándo se creó o modificó un registro durante el MVP.

Un sistema detallado de historial de cambios podrá incorporarse posteriormente si existe una necesidad real.

# 24. Datos fuera del MVP

No se implementarán tablas funcionales para:

presupuestos;
metas de ahorro;
pagos;
cuentas bancarias;
transacciones bancarias;
múltiples hogares;
suscripciones;
inversiones;
productos financieros.

El modelo podrá evolucionar posteriormente para incorporar estas capacidades.

# 25. Decisiones de diseño

DM-DEC-001

PostgreSQL será la fuente de verdad financiera.

DM-DEC-002

Los balances serán calculados y no almacenados.

DM-DEC-003

Las distribuciones efectivas de un gasto se almacenarán independientemente de la regla utilizada.

DM-DEC-004

Las reglas de reparto serán reutilizables.

DM-DEC-005

Las fotografías de facturas se almacenarán en Supabase Storage.

DM-DEC-006

Los datos extraídos por IA requerirán confirmación antes de convertirse en información financiera definitiva.

DM-DEC-007

El MVP no implementará un sistema completo de autenticación ni autorización.

DM-DEC-008

El MVP trabajará con un único contexto de hogar.

DM-DEC-009

Los indicadores del dashboard serán derivados de las transacciones existentes.

DM-DEC-010

El modelo deberá permitir evolución futura sin implementar funcionalidades fuera del MVP.

# 26. Evolución futura

El modelo podrá extenderse posteriormente para soportar:

múltiples hogares;
múltiples usuarios;
autenticación;
permisos;
presupuestos;
metas de ahorro;
integraciones bancarias;
pagos;
monedas adicionales;
nuevos tipos de transacciones.

Estas extensiones no deberán introducirse durante el MVP salvo que sean necesarias para completar una funcionalidad definida en el PRD.

# 27. Documentos relacionados

Project Vision
Product Requirements Document
Architecture Overview
C4 Context
C4 Container
Tech Stack
Agent Architecture
API Contract (`api_contract.md`)
Security

### Una precisión importante

`User`, `Household` y `HouseholdMember` son entidades persistidas del modelo.
Web resuelve el contexto mediante su sesión autenticada y WhatsApp tiene una
selección persistente por usuario, limitada a memberships activas. La selección
de WhatsApp no reemplaza el contexto de Web ni habilita acceso fuera de los
hogares asociados al usuario.

Los ingresos forman parte del MVP mediante la entidad independiente `Income`,
sin modificar `Expense`. El catálogo canónico ahora contiene una taxonomía
tipada EXPENSE/INCOME en dos niveles y conserva las filas históricas legacy sin
reinterpretarlas.

Con esto, los cuatro documentos quedan bastante bien alineados:

**`architecture_overview` → principios y estructura general**  
**`c4_context` → sistema y dependencias externas**  
**`c4_container` → componentes internos del monolito**  
**`tech_stack` → tecnologías concretas**  
**`data_model` → datos y relaciones**

Así evitamos seguir repitiendo arquitectura en cada archivo y, sobre todo, evitamos que el diseño técnico empiece a generar funcionalidades que el MVP no necesita.

# 28. Physical Persistence Specification

Esta sección convierte el modelo conceptual aprobado en la especificación física obligatoria para las migraciones de la Fase 1. No modifica el dominio ni agrega funcionalidades.

## 28.1 Convención física

- Motor: PostgreSQL administrado por Supabase.
- Schema: `public`. El MVP no utilizará schemas adicionales.
- Tablas: nombres plurales en `snake_case` con prefijo `tb_`.
- Columnas, constraints, índices, funciones y triggers: `snake_case`.
- Identificadores internos: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`.
- Fechas de negocio: `DATE`.
- Timestamps: `TIMESTAMPTZ` en UTC.
- `created_at`, `uploaded_at` y `processed_at`: `NOT NULL DEFAULT now()`.
- `updated_at`: `NOT NULL DEFAULT now()` y actualización automática mediante trigger.
- Montos monetarios: `NUMERIC(14,2)`; nunca `FLOAT`, `REAL` o `DOUBLE PRECISION`.
- Porcentajes: `NUMERIC(5,2)`.
- Cantidades de items: `NUMERIC(12,3)`.
- Texto sin límite funcional documentado: `TEXT`.
- Payload estructurado: `JSONB`.
- Todas las FK usan `ON UPDATE NO ACTION`, porque los UUID internos son inmutables.
- No se utiliza `BOOLEAN` en el esquema inicial porque ninguna entidad aprobada contiene un atributo binario persistente.

Los siguientes tipos enum de PostgreSQL serán definidos en `public`:

| Tipo | Valores permitidos |
| --- | --- |
| `expense_status` | `PENDING`, `CONFIRMED`, `CANCELLED` |
| `expense_source` | `WEB`, `WHATSAPP`, `RECEIPT` |
| `receipt_processing_status` | `PENDING`, `PROCESSED`, `FAILED` |
| `pending_operation_type` | `CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE`, `CREATE_INCOME`, `UPDATE_INCOME`, `DELETE_INCOME` |
| `pending_proposal_status` | `AWAITING_CONFIRMATION` |

`SharingRule.type` no se persiste. El contrato expone `type: PERCENTAGE` como una constante del único tipo de regla soportado por el MVP; no representa una columna adicional del modelo.

## 28.2 Inventario físico de tablas

### 28.2.1 `public.tb_users`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_users` |
| `display_name` | `TEXT` | NOT NULL | — | — |
| `external_identifier` | `TEXT` | NULL desde 0050 (NOT NULL desde 0001) | — | UNIQUE `uq_tb_users_external_identifier` |
| `auth_user_id` | `UUID` | NULL | — | UNIQUE `uq_tb_users_auth_user_id`; FK a `auth.users(id)` cuando el schema Auth está disponible |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

La migración 0050 solo elimina `NOT NULL`; no actualiza identificadores ni filas
existentes. La unicidad se conserva para los valores no nulos; la restricción
UNIQUE ordinaria de PostgreSQL admite varios valores `NULL`.

### 28.2.2 `public.tb_households`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_households` |
| `name` | `TEXT` | NOT NULL | — | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

### 28.2.3 `public.tb_household_members`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_household_members` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `user_id` | `UUID` | NOT NULL | — | FK |
| `display_name` | `TEXT` | NOT NULL | — | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `role` | `TEXT` | NOT NULL | `'MEMBER'` | `CHECK (role IN ('OWNER','MEMBER'))` |
| `status` | `TEXT` | NOT NULL | `'ACTIVE'` | `CHECK (status IN ('ACTIVE','LEFT','REMOVED'))` |

Constraints adicionales:

- `uq_tb_household_members_household_user UNIQUE (household_id, user_id)` impide representar dos veces al mismo usuario dentro del mismo hogar.
- `uq_tb_household_members_household_id UNIQUE (household_id, id)` permite FK compuestas que garanticen pertenencia al hogar.

La migración versionada `0030_household_membership_lifecycle.sql` añade las
columnas `role` y `status`, ambas `NOT NULL`, con defaults `MEMBER` y `ACTIVE`,
respectivamente, y restricciones para sus valores permitidos. El repositorio
consulta `tb_household_members` filtrando `status = 'ACTIVE'`; las memberships
`LEFT` y `REMOVED` no forman parte del contexto autenticado. Esta descripción
refleja las migraciones presentes en el repositorio y el código actual; no
confirma que la migración esté aplicada en un entorno remoto.

### 28.2.4 `public.tb_categories`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_categories` |
| `movement_type` | `TEXT` | NULL | — | `EXPENSE` o `INCOME`; NULL durante la transición legacy |
| `level` | `TEXT` | NULL | — | `MACRO` o `MICRO`; NULL durante la transición legacy |
| `parent_id` | `UUID` | NULL | — | FK a una MACRO del mismo `movement_type` |
| `name` | `TEXT` | NOT NULL | — | Unicidad parcial por tipo/padre |
| `description` | `TEXT` | NULL | — | — |
| `is_active` | `BOOLEAN` | NOT NULL | `TRUE` | Disponibilidad para operaciones futuras |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |

`Category` continúa siendo un catálogo global y canónico; no se agrega
`household_id`. Las filas legacy conservan el comportamiento histórico. Las
filas tipadas deben ser `MACRO` sin padre o `MICRO` con un padre `MACRO` del
mismo tipo de movimiento.

La unicidad se implementa con índices parciales: los nombres legacy siguen
siendo únicos, las macros son únicas por `(movement_type, name)` y las micros
por `(movement_type, parent_id, name)`. Esto permite reutilizar un nombre entre
Expense e Income sin duplicarlo dentro del mismo catálogo semántico.

`idx_tb_categories_parent_id` acelera las consultas y comprobaciones de la
jerarquía.

### 28.2.5 `public.tb_sharing_rules`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_sharing_rules` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `name` | `TEXT` | NOT NULL | — | — |
| `description` | `TEXT` | NULL | — | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |

Constraints adicionales:

- `uq_tb_sharing_rules_household_name UNIQUE (household_id, name)`.
- `uq_tb_sharing_rules_household_id UNIQUE (household_id, id)` para validaciones compuestas.

### 28.2.6 `public.tb_sharing_rule_members`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_sharing_rule_members` |
| `sharing_rule_id` | `UUID` | NOT NULL | — | FK |
| `household_member_id` | `UUID` | NOT NULL | — | FK |
| `percentage` | `NUMERIC(5,2)` | NOT NULL | — | `CHECK (percentage >= 0 AND percentage <= 100)` |

`uq_tb_sharing_rule_members_rule_member UNIQUE (sharing_rule_id, household_member_id)` permite una sola participación por integrante y regla.

### 28.2.7 `public.tb_expenses`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_expenses` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `created_by` | `UUID` | NOT NULL | — | FK compuesta con `household_id` |
| `paid_by` | `UUID` | NOT NULL | — | FK compuesta con `household_id` |
| `category_id` | `UUID` | NULL | — | FK |
| `merchant` | `TEXT` | NULL | — | — |
| `total_amount` | `NUMERIC(14,2)` | NOT NULL | — | `CHECK (total_amount > 0)` |
| `currency` | `VARCHAR(3)` | NOT NULL | `'COP'` | `CHECK (currency = 'COP')` |
| `expense_date` | `DATE` | NOT NULL | — | — |
| `description` | `TEXT` | NULL | — | — |
| `status` | `expense_status` | NOT NULL | `'CONFIRMED'` | — |
| `source` | `expense_source` | NOT NULL | — | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |

`uq_tb_expenses_household_id UNIQUE (household_id, id)` permite validar físicamente que un Receipt y su Expense pertenezcan al mismo hogar.

La migración versionada `0003_expense_write_access.sql` cambió `merchant` a `TEXT NULL`. La migración inicial `0001_initial_persistence.sql` conserva históricamente su definición original `merchant TEXT NOT NULL` y no fue modificada retroactivamente.

### 28.2.8 `public.tb_expense_items`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_expense_items` |
| `expense_id` | `UUID` | NOT NULL | — | FK |
| `name` | `TEXT` | NOT NULL | — | — |
| `quantity` | `NUMERIC(12,3)` | NULL | — | `CHECK (quantity IS NULL OR quantity > 0)` |
| `unit_price` | `NUMERIC(14,2)` | NULL | — | `CHECK (unit_price IS NULL OR unit_price >= 0)` |
| `total_amount` | `NUMERIC(14,2)` | NOT NULL | — | `CHECK (total_amount > 0)` |
| `category_id` | `UUID` | NULL | — | FK |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

`quantity` y `unit_price` son opcionales en el contrato. `total_amount`, correspondiente a `items[].totalPrice`, es el valor financiero definitivo del item. No se impone `quantity * unit_price = total_amount`.

### 28.2.9 `public.tb_expense_distributions`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_expense_distributions` |
| `expense_id` | `UUID` | NOT NULL | — | FK |
| `household_member_id` | `UUID` | NOT NULL | — | FK |
| `amount` | `NUMERIC(14,2)` | NOT NULL | — | `CHECK (amount >= 0)` |
| `percentage` | `NUMERIC(5,2)` | NOT NULL | — | `CHECK (percentage >= 0 AND percentage <= 100)` |

`uq_tb_expense_distributions_expense_member UNIQUE (expense_id, household_member_id)` garantiza una sola distribución por gasto e integrante. El nombre conceptual y físico conserva `ExpenseDistribution`; no existe `ExpenseSplit`.

### 28.2.10 `public.tb_incomes`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_incomes` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `created_by` | `UUID` | NOT NULL | — | FK compuesta con `household_id` |
| `member_id` | `UUID` | NOT NULL | — | FK compuesta con `household_id` |
| `amount` | `NUMERIC(14,2)` | NOT NULL | — | `CHECK (amount > 0)` |
| `income_date` | `DATE` | NOT NULL | — | — |
| `description` | `TEXT` | NOT NULL | — | — |
| `category_id` | `UUID` | NULL | — | FK |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |

No contiene moneda, estado, items, `paid_by`, distribuciones ni reglas de reparto.

### 28.2.11 `public.tb_receipts`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_receipts` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `conversation_key` | `TEXT` | NOT NULL | — | — |
| `expense_id` | `UUID` | NULL | — | FK compuesta con `household_id` |
| `storage_path` | `TEXT` | NOT NULL | — | — |
| `original_filename` | `TEXT` | NOT NULL | — | — |
| `mime_type` | `TEXT` | NOT NULL | — | — |
| `uploaded_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `processing_status` | `receipt_processing_status` | NOT NULL | `'PENDING'` | — |
| `analysis_payload` | `JSONB` | NULL | — | — |

Constraint `ck_tb_receipts_processed_association`:

```text
expense_id IS NULL OR processing_status = 'PROCESSED'
```

No se agregan `created_at` o `updated_at`: el modelo aprobado define `uploaded_at` para esta entidad.

### 28.2.12 `public.tb_pending_proposals`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_pending_proposals` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `conversation_key` | `TEXT` | NOT NULL | — | — |
| `operation_type` | `pending_operation_type` | NOT NULL | — | — |
| `payload` | `JSONB` | NOT NULL | — | — |
| `status` | `pending_proposal_status` | NOT NULL | `'AWAITING_CONFIRMATION'` | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |
| `resolved_at` | `TIMESTAMPTZ` | NULL | — | definido al resolver |
| `expense_id` | `UUID` | NULL | — | referencia compuesta al Expense confirmado |
| `income_id` | `UUID` | NULL | — | referencia compuesta al Income confirmado |

`AWAITING_CONFIRMATION` conserva `resolved_at`, `expense_id` e `income_id` en
`NULL`. `REJECTED` conserva el payload original, fija `resolved_at` y mantiene
ambas referencias financieras en `NULL`. `COMPLETED` fija `resolved_at` y
mantiene únicamente la referencia financiera correspondiente a
`operation_type`. La propuesta no se elimina al rechazar ni al confirmar.

### 28.2.13 `public.tb_agent_category_drafts`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | — | PK `pk_tb_agent_category_drafts` |
| `household_id` | `UUID` | NOT NULL | — | FK |
| `actor_member_id` | `UUID` | NOT NULL | — | FK compuesta con `household_id` |
| `conversation_key` | `TEXT` | NOT NULL | — | — |
| `operation_type` | `pending_operation_type` | NOT NULL | — | `CREATE_EXPENSE` o `CREATE_INCOME` |
| `payload` | `JSONB` | NOT NULL | — | — |
| `status` | `agent_category_draft_status` | NOT NULL | `'AWAITING_CATEGORY'` | — |
| `created_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | trigger de actualización |

La unicidad de `(household_id, actor_member_id, conversation_key)` evita drafts
ambiguos. El servicio aplica TTL lógico de 30 minutos y elimina el draft al
cancelar o convertirlo en propuesta.

### 28.2.14 `public.tb_processed_whatsapp_events`

| Columna | Tipo | NULL | Default | Restricciones |
| --- | --- | --- | --- | --- |
| `id` | `UUID` | NOT NULL | `gen_random_uuid()` | PK `pk_tb_processed_whatsapp_events` |
| `external_event_id` | `TEXT` | NOT NULL | — | UNIQUE `uq_tb_processed_whatsapp_events_external_event_id` |
| `processed_at` | `TIMESTAMPTZ` | NOT NULL | `now()` | — |

## 28.3 Foreign keys y comportamiento referencial

| Constraint | Origen | Destino | ON DELETE | ON UPDATE |
| --- | --- | --- | --- | --- |
| `fk_tb_household_members_household` | `tb_household_members.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_household_members_user` | `tb_household_members.user_id` | `tb_users.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_users_auth_user` | `tb_users.auth_user_id` | `auth.users.id` (Supabase, cuando está disponible) | `RESTRICT` | `NO ACTION` |
| `fk_tb_sharing_rules_household` | `tb_sharing_rules.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_sharing_rule_members_rule` | `tb_sharing_rule_members.sharing_rule_id` | `tb_sharing_rules.id` | `CASCADE` | `NO ACTION` |
| `fk_tb_sharing_rule_members_member` | `tb_sharing_rule_members.household_member_id` | `tb_household_members.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_expenses_household` | `tb_expenses.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_expenses_created_by_household` | `tb_expenses.(household_id, created_by)` | `tb_household_members.(household_id, id)` | `RESTRICT` | `NO ACTION` |
| `fk_tb_expenses_paid_by_household` | `tb_expenses.(household_id, paid_by)` | `tb_household_members.(household_id, id)` | `RESTRICT` | `NO ACTION` |
| `fk_tb_expenses_category` | `tb_expenses.category_id` | `tb_categories.id` | `SET NULL` | `NO ACTION` |
| `fk_tb_expense_items_expense` | `tb_expense_items.expense_id` | `tb_expenses.id` | `CASCADE` | `NO ACTION` |
| `fk_tb_expense_items_category` | `tb_expense_items.category_id` | `tb_categories.id` | `SET NULL` | `NO ACTION` |
| `fk_tb_expense_distributions_expense` | `tb_expense_distributions.expense_id` | `tb_expenses.id` | `CASCADE` | `NO ACTION` |
| `fk_tb_expense_distributions_member` | `tb_expense_distributions.household_member_id` | `tb_household_members.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_incomes_household` | `tb_incomes.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_incomes_created_by_household` | `tb_incomes.(household_id, created_by)` | `tb_household_members.(household_id, id)` | `RESTRICT` | `NO ACTION` |
| `fk_tb_incomes_member_household` | `tb_incomes.(household_id, member_id)` | `tb_household_members.(household_id, id)` | `RESTRICT` | `NO ACTION` |
| `fk_tb_incomes_category` | `tb_incomes.category_id` | `tb_categories.id` | `SET NULL` | `NO ACTION` |
| `fk_tb_receipts_household` | `tb_receipts.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_tb_receipts_expense_household` | `tb_receipts.(household_id, expense_id)` | `tb_expenses.(household_id, id)` | `RESTRICT` | `NO ACTION` |
| `fk_tb_pending_proposals_household` | `tb_pending_proposals.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_agent_category_drafts_household` | `tb_agent_category_drafts.household_id` | `tb_households.id` | `RESTRICT` | `NO ACTION` |
| `fk_agent_category_drafts_actor_household` | `tb_agent_category_drafts.(household_id, actor_member_id)` | `tb_household_members.(household_id, id)` | `RESTRICT` | `NO ACTION` |

`CASCADE` se limita a componentes inseparables de su agregado: items y distribuciones de un Expense, y miembros de una SharingRule. Los datos financieros, identidades, receipts y propuestas no se eliminan indirectamente al eliminar su hogar o miembro.

Un Expense físicamente eliminable no podrá eliminarse mientras tenga un Receipt asociado. El flujo controlado deberá eliminar primero el Receipt y su archivo. Los Expense `CONFIRMED` no se eliminan físicamente: el caso de uso de Fase 2 delega en `fn_delete_expense` su cambio de estado a `CANCELLED`.

## 28.4 Unicidades e índices

Las PK y constraints `UNIQUE` crean sus propios índices. No se duplicarán con índices de rendimiento equivalentes.

### Unicidades de integridad

- `uq_tb_users_external_identifier` sobre `tb_users(external_identifier)`.
- `uq_tb_household_members_household_user` sobre `tb_household_members(household_id, user_id)`.
- `uq_tb_household_members_household_id` sobre `tb_household_members(household_id, id)`.
- `uq_tb_categories_name` sobre `tb_categories(name)`.
- `uq_tb_sharing_rules_household_name` sobre `tb_sharing_rules(household_id, name)`.
- `uq_tb_sharing_rules_household_id` sobre `tb_sharing_rules(household_id, id)`.
- `uq_tb_sharing_rule_members_rule_member` sobre `tb_sharing_rule_members(sharing_rule_id, household_member_id)`.
- `uq_tb_expenses_household_id` sobre `tb_expenses(household_id, id)`.
- `uq_tb_expense_distributions_expense_member` sobre `tb_expense_distributions(expense_id, household_member_id)`.
- `uq_tb_processed_whatsapp_events_external_event_id` sobre `tb_processed_whatsapp_events(external_event_id)`.
- Índice único parcial `uq_tb_pending_proposals_active_conversation` sobre `tb_pending_proposals(household_id, conversation_key) WHERE status = 'AWAITING_CONFIRMATION'`.
- `uq_agent_category_drafts_context` sobre `tb_agent_category_drafts(household_id, actor_member_id, conversation_key)`.
- Índice único parcial `uq_tb_receipts_active_conversation` sobre `tb_receipts(household_id, conversation_key) WHERE expense_id IS NULL AND processing_status IN ('PENDING', 'FAILED')`.

### Índices de rendimiento

| Índice | Columnas |
| --- | --- |
| `idx_tb_household_members_user_id` | `tb_household_members(user_id)` |
| `idx_tb_sharing_rules_household_id` | `tb_sharing_rules(household_id)` |
| `idx_tb_sharing_rule_members_member_id` | `tb_sharing_rule_members(household_member_id)` |
| `idx_tb_expenses_household_date` | `tb_expenses(household_id, expense_date DESC)` |
| `idx_tb_expenses_household_status_date` | `tb_expenses(household_id, status, expense_date DESC)` |
| `idx_tb_expenses_paid_by_date` | `tb_expenses(paid_by, expense_date DESC)` |
| `idx_tb_expenses_category_id` | `tb_expenses(category_id)` |
| `idx_tb_expense_items_expense_id` | `tb_expense_items(expense_id)` |
| `idx_tb_expense_items_category_id` | `tb_expense_items(category_id)` |
| `idx_tb_expense_distributions_member_id` | `tb_expense_distributions(household_member_id)` |
| `idx_tb_incomes_household_date` | `tb_incomes(household_id, income_date DESC)` |
| `idx_tb_incomes_household_member_date` | `tb_incomes(household_id, member_id, income_date DESC)` |
| `idx_tb_incomes_household_category_date` | `tb_incomes(household_id, category_id, income_date DESC)` |
| `idx_tb_receipts_household_conversation` | `tb_receipts(household_id, conversation_key)` |
| `idx_tb_receipts_expense_id` | `tb_receipts(expense_id)` |
| `idx_agent_category_drafts_updated_at` | `tb_agent_category_drafts(updated_at)` |

## 28.5 Invariantes y responsable de validación

Clasificación:

- **A — PostgreSQL:** la migración de Fase 1 protege la invariante mediante PK, FK, UNIQUE, CHECK o constraint trigger.
- **B — Dominio:** el service de Fase 2 protege la regla operacional; PostgreSQL no la ejecuta por sí solo.

| Invariante | Clase | Mecanismo |
| --- | --- | --- |
| IDs internos únicos | A | PK UUID |
| `Expense.total_amount > 0` | A | CHECK |
| `Income.amount > 0` | A | CHECK |
| Items con `total_amount > 0` | A | CHECK |
| Montos y porcentajes de distribuciones no negativos | A | CHECK |
| Porcentajes individuales entre 0 y 100 | A | CHECK |
| Categorías referenciadas existen | A | FK; las categorías opcionales aceptan NULL |
| `Expense.created_by` pertenece al mismo household | A | FK compuesta |
| `Expense.paid_by` pertenece al mismo household | A | FK compuesta |
| `Income.created_by` pertenece al mismo household | A | FK compuesta |
| `Income.member_id` pertenece al mismo household | A | FK compuesta |
| Receipt y Expense pertenecen al mismo household | A | FK compuesta |
| Receipt solo se asocia cuando está `PROCESSED` | A | CHECK |
| Un receipt activo por hogar y conversación | A | índice único parcial |
| Una propuesta pendiente por hogar y conversación | A | índice único parcial |
| Idempotencia de evento WhatsApp | A | UNIQUE de `external_event_id` |
| Un integrante por distribución de Expense | A | UNIQUE |
| `SUM(ExpenseItem.total_amount) <= Expense.total_amount` | A | constraint trigger diferido |
| Distribuciones de Expense `CONFIRMED` suman `Expense.total_amount` | A | constraint trigger diferido |
| Integrante de ExpenseDistribution pertenece al hogar del Expense | A | constraint trigger diferido |
| Participantes de SharingRule pertenecen al hogar de la regla | A | constraint trigger diferido |
| Porcentajes de una SharingRule suman exactamente 100 | A | constraint trigger diferido |
| `PENDING` se elimina, `CONFIRMED` pasa a `CANCELLED`, `CANCELLED` es idempotente | B | Regla operacional garantizada por el flujo Service → Repository → `fn_delete_expense`; PostgreSQL no impide una escritura directa que omita la RPC |
| Income se elimina físicamente | B | Income service de Fase 2 |
| Confirmar/rechazar consume la propuesta correcta de forma atómica | B | Agent/service y transacción de Fase 2; el índice evita propuestas simultáneas |
| Reserva atómica de eventos antes de ejecutar el agente | B | WhatsApp repository/service de fase posterior; UNIQUE resuelve la carrera |
| Selección de hogar WhatsApp por usuario y membership activa | B | `tb_whatsapp_user_contexts`, lease serializado y RPCs de transición; Web conserva su selección actual |
| Los ingresos no afectan el balance entre integrantes | B | `balance.service.ts` consulta exclusivamente Expense y ExpenseDistribution |
| Solo Expense `CONFIRMED` participa en balances y dashboard | B | consultas de services de Fase 2 y dashboard |
| Agregación por categoría no supera `Expense.total_amount` | B | service aplica items primero y limita la parte restante al total del Expense |

Las reglas de clase A también podrán validarse anticipadamente en los services para devolver errores de dominio comprensibles, pero PostgreSQL seguirá siendo la última barrera de integridad.

## 28.6 Triggers de Fase 1

### `fn_set_updated_at`

Función `BEFORE UPDATE` que asigna `NEW.updated_at = now()`. Se conecta mediante:

- `trg_tb_expenses_set_updated_at`.
- `trg_tb_incomes_set_updated_at`.
- `trg_tb_sharing_rules_set_updated_at`.
- `trg_tb_pending_proposals_set_updated_at`.
- `trg_tb_categories_set_updated_at`.

### `fn_validate_category_hierarchy`

El trigger `trg_tb_categories_validate_hierarchy` valida que una microcategoría
tenga como padre una macrocategoría del mismo `movement_type` y que una
categoría con hijos permanezca como macrocategoría del mismo tipo. Las filas
legacy sin clasificación siguen permitidas durante la transición.

No representa auditoría avanzada; únicamente mantiene el timestamp aprobado.

### `fn_validate_expense_item_total`

Constraint trigger `DEFERRABLE INITIALLY DEFERRED` que valida al terminar la transacción:

```text
COALESCE(SUM(tb_expense_items.total_amount), 0) <= tb_expenses.total_amount
```

Se ejecuta después de insertar, actualizar o eliminar ExpenseItem y después de modificar `Expense.total_amount`. Debe validar tanto el `expense_id` anterior como el nuevo cuando un item cambie de Expense. Un CHECK ordinario no puede agregar otras filas; el carácter diferido permite reemplazar todos los items dentro de una misma transacción.

### `fn_validate_expense_distributions`

Constraint trigger `DEFERRABLE INITIALLY DEFERRED` que, para cada Expense `CONFIRMED` afectado, valida:

```text
COALESCE(SUM(tb_expense_distributions.amount), 0) = tb_expenses.total_amount
```

También comprueba, mediante consulta a Expense y HouseholdMember, que cada `household_member_id` pertenezca al hogar del Expense. Se ejecuta después de insertar, actualizar o eliminar distribuciones y después de modificar `Expense.total_amount`, `Expense.status` o `Expense.household_id`. Debe validar los Expense anterior y nuevo cuando cambie `expense_id`.

Un CHECK no puede sumar filas ni comparar la pertenencia a través de dos relaciones. El trigger es diferido para permitir crear el Expense y todas sus distribuciones dentro de una sola transacción.

### `fn_validate_sharing_rule_members`

Constraint trigger `DEFERRABLE INITIALLY DEFERRED` que valida:

```text
SUM(tb_sharing_rule_members.percentage) = 100.00
```

También comprueba que todos los integrantes pertenezcan al hogar de la SharingRule. Se ejecuta después de insertar, actualizar o eliminar participaciones y después de modificar `SharingRule.household_id`. Debe validar las reglas anterior y nueva cuando cambie `sharing_rule_id`.

Un CHECK ordinario no puede agregar varias filas ni seguir ambas relaciones. La ejecución diferida permite insertar todas las participaciones de una regla dentro de la misma transacción.

No se crearán triggers para invariantes que ya quedan resueltas mediante FK, CHECK o índices únicos, ni para ejecutar transiciones de negocio propias de Fase 2.

## 28.7 Escritura atómica del agregado Expense

### 28.7.1 Creación

La creación de `Expense`, sus `ExpenseItem` opcionales y sus `ExpenseDistribution` se realizará mediante una única función PostgreSQL invocada como RPC por `expense.repository.ts`. No se utilizarán inserciones PostgREST independientes ni un estado `PENDING` transitorio.

Contrato físico aprobado:

```text
public.fn_create_expense(
  p_household_id UUID,
  p_created_by UUID,
  p_paid_by UUID,
  p_category_id UUID,
  p_receipt_id UUID,
  p_merchant TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_description TEXT,
  p_source public.expense_source,
  p_items JSONB,
  p_distributions JSONB
) RETURNS UUID
```

- `p_category_id`, `p_receipt_id`, `p_merchant` y `p_description` aceptan `NULL`.
- `p_items` contiene cero o más objetos con `name`, `quantity`, `unitPrice`, `totalAmount` y `categoryId`; los campos opcionales se representan con `NULL`.
- `p_distributions` contiene uno o más objetos con `householdMemberId`, `amount` y `percentage`. `amount` llega ya calculado mediante la regla determinista de restos mayores.
- La función asigna `currency = 'COP'`, `status = 'CONFIRMED'` y genera los identificadores y timestamps mediante los defaults físicos existentes.
- La función inserta el Expense, los items y las distribuciones dentro de la transacción única de la llamada RPC y devuelve el UUID del Expense creado.
- Cuando `p_receipt_id` se proporciona, la función valida que el Receipt pertenezca al mismo hogar y tenga estado `PROCESSED`, y actualiza `Receipt.expense_id` con el Expense recién creado dentro de la misma transacción. Un Receipt inexistente, ajeno al hogar o con cualquier estado distinto de `PROCESSED` rechazará toda la RPC sin persistir cambios parciales.
- La asociación opcional del Receipt forma parte de la misma unidad atómica que Expense, ExpenseItems y ExpenseDistributions; no se realizará mediante una llamada PostgREST posterior.
- La función será `SECURITY INVOKER`, utilizará nombres de objetos calificados con `public` y no constituirá una abstracción genérica de movimientos financieros.
- El service realizará las validaciones de dominio y el cálculo determinista antes de invocar al repository. La función y los constraints/triggers diferidos existentes serán la última barrera de integridad.
- `service_role` recibirá únicamente los permisos de escritura y ejecución necesarios para esta función. La RPC no será accesible desde el cliente ni desde el agente.

La función fue creada mediante la migración versionada `0003_expense_write_access.sql`; las migraciones anteriores no fueron modificadas retroactivamente.

### 28.7.2 Actualización

La actualización parcial de un Expense `CONFIRMED` y el reemplazo opcional de sus items o distribuciones se realizarán mediante una única llamada del repository a la función PostgreSQL `public.fn_update_expense`. La función fue creada mediante la migración versionada `0004_expense_update_access.sql` y tiene este contrato físico:

```text
public.fn_update_expense(
  p_household_id UUID,
  p_expense_id UUID,
  p_set_merchant BOOLEAN,
  p_merchant TEXT,
  p_set_description BOOLEAN,
  p_description TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_paid_by UUID,
  p_set_category_id BOOLEAN,
  p_category_id UUID,
  p_items JSONB,
  p_distributions JSONB
) RETURNS UUID
```

- Los flags `p_set_merchant`, `p_set_description` y `p_set_category_id` distinguen omisión de `NULL` explícito.
- Un parámetro escalar nullable sin flag conserva el valor actual cuando es `NULL`.
- `p_items IS NULL` conserva los items; un array, incluido `[]`, reemplaza completamente el conjunto actual.
- `p_distributions IS NULL` conserva las distribuciones; cuando se proporciona debe ser un array no vacío que reemplaza completamente el conjunto actual.
- La función bloquea el Expense mediante `SELECT ... FOR UPDATE` restringido por `p_expense_id + p_household_id`, rechaza inexistencia y cualquier estado distinto de `CONFIRMED`, y valida el estado efectivo después de obtener el bloqueo.
- Un cambio real de `total_amount` exige `p_distributions`; sus porcentajes deben sumar `100.00` y sus montos deben sumar el total efectivo.
- Los JSONB utilizan las mismas estructuras internas de `p_items` y `p_distributions` definidas para creación.
- Los reemplazos se ejecutan mediante `DELETE + INSERT` dentro de la misma transacción de la RPC. No se realizan escrituras PostgREST independientes y `Receipt` no participa porque `receipt_id` es inmutable en PATCH.
- La función es `SECURITY INVOKER`, deja las constraints y triggers diferidos como barrera final, y retorna el mismo UUID del Expense actualizado.
- `service_role` recibe únicamente `UPDATE` sobre las columnas actualizables de `tb_expenses`, `DELETE` sobre items/distribuciones y `EXECUTE` sobre la función, además de los permisos de lectura e inserción previamente otorgados.

### 28.7.3 Eliminación y cancelación

La eliminación lógica o física de Expense se realiza mediante una única llamada del repository a:

```text
public.fn_delete_expense(
  p_household_id UUID,
  p_expense_id UUID
) RETURNS TEXT
```

La función fue creada mediante `0005_expense_delete_access.sql`, es `SECURITY INVOKER` y bloquea la fila mediante `SELECT ... FOR UPDATE` restringido simultáneamente por `p_household_id + p_expense_id`. La decisión usa el estado confirmado después de obtener el bloqueo:

- `PENDING`: elimina físicamente el Expense y retorna `DELETED`; las FK existentes eliminan items y distribuciones mediante `ON DELETE CASCADE`.
- `CONFIRMED`: actualiza únicamente `status = CANCELLED` y retorna `CANCELLED`; Expense, items, distribuciones y Receipt permanecen.
- `CANCELLED`: no ejecuta escrituras y retorna `ALREADY_CANCELLED`, por lo que `updated_at` tampoco cambia.

Un Expense `PENDING` con Receipt asociado continúa protegido por `ON DELETE RESTRICT`: la función no elimina ni desvincula Receipt y PostgreSQL revierte cualquier efecto parcial del DELETE. La RPC no contiene control transaccional explícito y toda la operación pertenece a la transacción de la llamada.

`service_role` recibe solamente `DELETE` sobre `tb_expenses`, `UPDATE` sobre su columna `status` y `EXECUTE` sobre la función, además de los permisos previamente otorgados. `PUBLIC` no puede ejecutar la RPC y no se agregan permisos sobre `tb_receipts`.

## 28.8 Seed determinista

El seed se ejecutará dentro de una única transacción y en el orden descrito. Usará `INSERT ... ON CONFLICT (id) DO UPDATE` con los mismos valores definidos aquí, por lo que podrá ejecutarse varias veces sin duplicar filas y restaurará los datos base deterministas.

Timestamp común para todos los registros del seed:

```text
2026-01-01 00:00:00+00
```

### Orden 1 — Household

| id | name |
| --- | --- |
| `00000000-0000-4000-8000-000000000001` | `Hogar Demo` |

### Orden 2 — Users

| id | display_name | external_identifier |
| --- | --- | --- |
| `00000000-0000-4000-8000-000000000011` | `Felipe` | `seed-user-felipe` |
| `00000000-0000-4000-8000-000000000012` | `Pareja` | `seed-user-pareja` |

Se utilizan dos User porque los dos HouseholdMember representan identidades distintas y `user_id` es obligatorio.

### Orden 3 — HouseholdMembers

| id | household_id | user_id | display_name |
| --- | --- | --- | --- |
| `00000000-0000-4000-8000-000000000021` | `00000000-0000-4000-8000-000000000001` | `00000000-0000-4000-8000-000000000011` | `Felipe` |
| `00000000-0000-4000-8000-000000000022` | `00000000-0000-4000-8000-000000000001` | `00000000-0000-4000-8000-000000000012` | `Pareja` |

### Orden 4 — Categories

| id | name | description |
| --- | --- | --- |
| `00000000-0000-4000-8000-000000000031` | `Alimentación` | `Compras de alimentos` |
| `00000000-0000-4000-8000-000000000032` | `Otros` | `Registros sin categoría específica` |
| `00000000-0000-4000-8000-000000000033` | `Salario` | `Ingresos salariales` |
| `00000000-0000-4000-8000-000000000034` | `Honorarios` | `Ingresos por servicios profesionales` |
| `00000000-0000-4000-8000-000000000035` | `Vivienda` | `Arriendo, hipoteca, reparaciones y mantenimiento del hogar` |
| `00000000-0000-4000-8000-000000000036` | `Transporte` | `Gasolina, transporte público, parqueadero y mantenimiento` |
| `00000000-0000-4000-8000-000000000037` | `Salud` | `Consultas, medicamentos y tratamientos` |
| `00000000-0000-4000-8000-000000000038` | `Mascotas` | `Veterinario, alimento y accesorios` |
| `00000000-0000-4000-8000-000000000039` | `Ocio` | `Cine, entretenimiento, actividades y salidas` |
| `00000000-0000-4000-8000-000000000040` | `Servicios` | `Energía, agua, internet, telefonía y suscripciones básicas` |
| `00000000-0000-4000-8000-000000000046` | `Compras` | `Ropa, artículos personales y compras generales` |
| `00000000-0000-4000-8000-000000000047` | `Educación` | `Matrículas, cursos, libros y materiales` |
| `00000000-0000-4000-8000-000000000048` | `Deudas y obligaciones` | `Cuotas, créditos y obligaciones financieras` |
| `00000000-0000-4000-8000-000000000049` | `Viajes` | `Alojamiento, vuelos y gastos de viaje` |
| `00000000-0000-4000-8000-000000000050` | `Impuestos` | `Impuestos, tasas y contribuciones` |

`0001_initial_seed.sql` conserva las 15 categorías legacy planas con sus IDs y
referencias. `0002_categories_hierarchical.sql` agrega 91 filas tipadas de
Expense y 28 filas tipadas de Income, con macros y micros deterministas. No
clasifica, elimina ni reemplaza automáticamente ninguna fila legacy.

### Orden 5 — Taxonomía jerárquica

El seed `0002_categories_hierarchical.sql` se ejecuta después de `0001` y antes
de cualquier fixture de tests. Inserta primero cada macro y sus micros con
`movement_type`, `level`, `parent_id`, `is_active = TRUE` y timestamp
determinista. Usa `INSERT ... ON CONFLICT (id) DO UPDATE`, por lo que es
idempotente y no genera duplicados. No crea movimientos financieros ni cambia
referencias históricas.

### Orden 6 — SharingRule

| id | household_id | name | description |
| --- | --- | --- | --- |
| `00000000-0000-4000-8000-000000000041` | `00000000-0000-4000-8000-000000000001` | `50 / 50` | `Distribución equitativa entre los dos integrantes` |
| `00000000-0000-4000-8000-000000000042` | `00000000-0000-4000-8000-000000000001` | `100 / 0` | `Distribución completamente propia para Felipe` |

### Orden 7 — SharingRuleMembers

| id | sharing_rule_id | household_member_id | percentage |
| --- | --- | --- | --- |
| `00000000-0000-4000-8000-000000000051` | `00000000-0000-4000-8000-000000000041` | `00000000-0000-4000-8000-000000000021` | `50.00` |
| `00000000-0000-4000-8000-000000000052` | `00000000-0000-4000-8000-000000000041` | `00000000-0000-4000-8000-000000000022` | `50.00` |
| `00000000-0000-4000-8000-000000000053` | `00000000-0000-4000-8000-000000000042` | `00000000-0000-4000-8000-000000000021` | `100.00` |
| `00000000-0000-4000-8000-000000000054` | `00000000-0000-4000-8000-000000000042` | `00000000-0000-4000-8000-000000000022` | `0.00` |

El trigger diferido de porcentajes se evalúa al cerrar la transacción, después de insertar ambos integrantes. El seed no crea gastos, ingresos, receipts, propuestas ni eventos ficticios.

## 28.9 Pruebas SQL de Fase 1

La suite SQL se ejecuta mediante `npm run test:sql` sobre PostgreSQL real
aislado. Las comprobaciones de la taxonomía están en
`tests/phase-2-category-taxonomy.sql` y se ejecutan junto con los tests
existentes.

El script de integridad deberá ejecutarse dentro de `BEGIN ... ROLLBACK` y comprobar:

- existencia de schema, enums, tablas, columnas, tipos, defaults, PK, FK, CHECK, UNIQUE, índices y triggers;
- aceptación de un conjunto válido mínimo;
- rechazo de UUID externos inexistentes;
- rechazo de `created_by`, `paid_by` o `member_id` pertenecientes a otro hogar;
- rechazo de montos no positivos;
- rechazo de categorías inexistentes;
- rechazo de suma de items superior al total del Expense;
- rechazo de distribuciones incompletas o con integrantes de otro hogar;
- rechazo de reglas que no sumen 100% o incluyan integrantes de otro hogar;
- rechazo de Receipt asociado a Expense de otro hogar;
- rechazo de Receipt no `PROCESSED` asociado a Expense;
- rechazo de un segundo receipt activo para el mismo hogar y conversación;
- rechazo de una segunda propuesta pendiente para el mismo hogar y conversación;
- rechazo de un `external_event_id` duplicado;
- actualización automática de `updated_at`.

Los errores esperados se comprobarán con bloques PostgreSQL `DO ... EXCEPTION`. El script finalizará con `ROLLBACK` y no dejará datos de prueba.

La idempotencia se comprueba ejecutando todos los seeds dos veces y verificando
que existan exactamente 15 categorías legacy, 91 categorías tipadas de
Expense, 28 categorías tipadas de Income, una regla y dos participaciones con
suma `100.00`. `tests/phase-2-category-taxonomy.sql` valida IDs, nombres,
tipo, nivel, padre, estado activo y conservación de los legacy.

Las siguientes reglas no se probarán como invariantes SQL en Fase 1 porque corresponden a services de Fase 2:

- transición de eliminación de Expense según su estado;
- eliminación física de Income;
- consumo transaccional de PendingProposal;
- reserva del evento antes de ejecutar el agente;
- exclusión de Income del balance entre integrantes;
- filtros y agregaciones financieras del backend.

Los tests SQL no utilizan `DATABASE_URL`, Supabase remoto ni datos de usuario.
Las comprobaciones estáticas de TypeScript, lint, formato y build no
sustituyen la ejecución real de las migraciones, seed y constraints.

## 28.10 Compatibilidad y alcance

Esta especificación mantiene:

- `Expense` e `Income` como entidades independientes;
- `ExpenseDistribution` como nombre aprobado;
- el flujo `Agent → Tool → Service → Repository → PostgreSQL`;
- acceso a la base de datos únicamente desde backend mediante el cliente administrativo;
- `SUPABASE_SERVICE_ROLE_KEY` exclusivamente en servidor;
- balances entre integrantes basados solo en Expense confirmado, `paid_by` y ExpenseDistribution;
- Income únicamente en resúmenes financieros generales;
- receipts, propuestas y eventos como persistencia mínima de continuidad e idempotencia.

No incorpora RLS, autenticación formal, soft delete, auditoría avanzada, eventos,
colas, Redis, microservicios, nuevos endpoints ni nuevas entidades. Tampoco
modifica Agent, PWA, Expense/Income services, Dashboard, RPCs financieras,
PendingProposal, AgentDraft ni la resolución de categorías del Agent. Los
services de Expense e Income ya consumen `movement_type`, `level`, `parent_id` e
`is_active` para validar nuevas operaciones sin cambiar este catálogo; la
resolución de categorías del Agent permanece fuera de este incremento.

# 29. Notifications: autorización SELECT para PostgreSQL Realtime

La migración `0039_fix_notifications_realtime_select_policy.sql` corrige únicamente
la condición de `tb_notifications_select_own`. `tb_notifications.recipient_user_id`
referencia `tb_users.id`; el UUID de Supabase Auth se relaciona mediante
`tb_users.auth_user_id` y no es el mismo identificador conceptual.

`public.fn_notifications_current_user_id()` no recibe parámetros y devuelve un
UUID: el ID de aplicación vinculado a `auth.uid()`, o NULL si no existe esa
relación. Es SQL STABLE, SECURITY DEFINER, con `search_path` vacío y referencias
calificadas. Su propietario debe poder consultar `public.tb_users` y ejecutar
`auth.uid()`. La migración revoca EXECUTE a PUBLIC y lo concede a `authenticated`;
no concede SELECT sobre `tb_users` al navegador.

La política SELECT permite filas cuyo `recipient_user_id` coincide con el resultado
del helper. `auth.uid()` contempla los formatos de identidad individual y JSON
utilizados en el entorno Supabase verificado. La publicación sigue configurada por
0037; el GET de la aplicación sigue usando el repository administrativo y no
sustituye la comprobación de autorización Realtime.

0039 está envuelta en una transacción y configura el helper y la política solo si
existe el rol `authenticated`, siguiendo la condición usada por 0031. No reemplaza
un helper preexistente: una colisión de nombre provoca un fallo, en vez de
sobrescribirlo. No modifica la política UPDATE, los grants de tabla, la publicación
ni las escrituras de negocio. No se deben editar 0031 o 0037 para reproducir esta
corrección. La validación manual y sus límites se registran en FINDING-009 de
`audit_findings.md`.

## P1 — Presupuestos mensuales (0077, candidato exclusivamente local)

La migración incremental 0077_monthly_budgets.sql incorpora tb_budget_plans, con una plantilla opcional y un plan versionado por hogar y mes, y tb_budget_allocations, con una regla y un importe efectivo por plan y categoría de gasto. El hogar individual representa al titular de Mis finanzas. El compartido representa su perspectiva colectiva. Los consumos se recalculan sobre los contratos de 0074; no hay copias operativas ni dependencias de escritura desde el libro financiero.

Contrato SQL, precisión, reglas jerárquicas, permisos, pruebas y evolución: [núcleo mensual P1](monthly-budget-core.md).

### Presupuestos P3
0078_budget_history.sql añade únicamente la RPC de lectura fn_budget_history sobre el alcance de 0077 y movimientos autorizados. Sin tablas, contadores, cambios de RLS o almacenamiento de exclusiones. Referencias y decisiones en monthly-budget-core.md.

### P4 · Lectura de Agent
0079_agent_budget.sql añade solo la RPC fn_agent_whatsapp_budget(text,uuid,bigint,date) con retorno JSONB de fn_budget_read. Sin tablas ni cambios en las versiones de propuestas. Ver alcance en security.md.

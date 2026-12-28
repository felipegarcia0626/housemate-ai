# Security

## Fencing y recuperación outbound 0046–0047 (código versionado; estado remoto no verificado)

HMAC precede toda admisión. VINCULAR, incluso malformado, se intercepta antes de
identidad ordinaria/agente y responde genéricamente. Los mensajes ordinarios
resuelven identidad y adquieren contexto atómicamente mediante el helper 0044
dentro de claim; el runtime ya no usa búsqueda legacy y reserva separadas.

Begin es la autorización única: STARTED se concede una vez incluso si su respuesta
SQL se pierde. No se promete cancelar una ejecución previamente autorizada tras
expiración/revocación. Los asserts TypeScript son defensa adicional. Cada escritura
protegida revalida evento y contexto en SQL; un worker obsoleto no puede escribir,
compensar, renovar ni obtener un permiso nuevo de entrega. No se retienen
transacciones durante HTTP/OpenAI.

El gate (18443,43) precede los bloqueos del flujo WhatsApp. Antes de entrar a
helpers de negocio se toman prebloqueos SHARE NOWAIT de Auth, hogar, usuario y
membership para evitar inversiones con Web. Las pruebas multisesión observan
pg_blocking_pids en ambos órdenes con revocación, invitación, salida, remoción y
transferencia. Los conflictos NOWAIT abortan sin escribir; no reinician el agente.

El permiso SEND revalida identidad/origen/vínculo/versión, membership, selección,
elegibilidad y guards de recursos. Revocación confirmada impide permisos nuevos.
Un HTTP ya autorizado puede continuar; ACCEPTED significa aceptación HTTP, no
entrega al dispositivo. Transporte ambiguo queda UNKNOWN. La respuesta se guarda
antes de enviar. UNCERTAIN/UNKNOWN requieren diagnóstico, sin desbloqueo automático.
Replay de un menú vencido no amplía su TTL.

Los cuatro helpers nuevos son privados y la tabla nueva no concede DML directo.
Las RPC heredadas y grants privilegiados siguen bajo FINDING-013: no se afirma un
corte de ACL. El runtime nuevo no consume las entradas antiguas de reserva y
escritura WhatsApp. Las restauraciones directas rechazan WHATSAPP; compensar exige
evento creador y versión. La inserción confirmada de categorías también tiene fence.

Antes de activar remotamente se necesita un corte coordinado: bloquear admisiones,
drenar consumidores anteriores, aplicar dependencias y 0046–0047, y publicar solo
consumidores con receipts. No operar versiones antiguas y nuevas simultáneamente.
La unidad versionada no realiza ese corte. La retención requiere ejecutar
periódicamente el purge como propietario mediante una operación posterior
autorizada; no se añade scheduler ni infraestructura.

## Barrera local de admisión y drenaje 0051 (sin corte remoto)

La migración 0051 añade un gate persistente con modos `OPEN`, `DRAINING` y
`LINK_ONLY`, más una generación monotónica en los receipts y leases. El gate
advisory transaccional `(18443,43)` serializa claims, begin, escrituras protegidas,
permisos outbound y cambios de modo. Un claim que toma el lock antes del cierre
queda ordenado antes de este; el cierre espera su transacción y convierte un
`RESERVED` aún no iniciado en `PAUSED`, retirando únicamente su lease/fence. Un
claim que obtiene el lock después queda como tombstone `PAUSED`, sin resolver
identidad ni adquirir contexto. Al reabrir no se reutiliza la generación cerrada.

Durante `DRAINING` solo un receipt `RUNNING` de la generación que se está
cerrando puede continuar operaciones SQL cercadas; no se renuevan leases ni el
receipt, de modo que una ejecución que excede su vencimiento pasa a `UNCERTAIN`.
Un lease legacy sin receipt RUNNING no conserva autorización. `LINK_ONLY` solo
se permite cuando los contadores SQL no muestran reservations, ejecuciones,
respuestas pendientes, `SENDING`/`UNKNOWN`, ni leases; en ese modo las admisiones
de mensajes financieros quedan `PAUSED` y el wrapper de `VINCULAR` sigue activo.
El reaper cerca epochs y clasifica `RUNNING` vencidos como `UNCERTAIN` y `SENDING`
vencidos como `UNKNOWN`; ambos requieren resolución humana y bloquean entrar en
`LINK_ONLY` mientras permanezcan. No se reintenta automáticamente una operación
financiera ni un envío incierto.

El estado SQL solo demuestra que no quedan blockers representados en PostgreSQL.
No mide invocaciones de Vercel en curso. Revocar el INSERT legacy del ledger y
cerrar las entradas de lease impide nuevas admisiones por la ruta antigua después
del cambio, pero no detiene una instrucción ya ejecutándose, un proceso suspendido
con trabajo externo pendiente ni una llamada HTTP a Meta cuyo permiso SEND ya fue
concedido. Antes de declarar el drenaje operativo, un operador debe bloquear el
endpoint/deployment antiguo y obtener evidencia de la plataforma de que todas sus
invocaciones terminaron y no pueden reanudarse. Si esa evidencia no existe, no se
debe llamar `fn_enter_whatsapp_link_only`; el corte se aborta. No se presume que
Vercel exponga esa garantía ni que Meta recupere mensajes rechazados. Esta unidad
no se ha aplicado remotamente y no cierra FINDING-012 ni FINDING-013.

## Backend de vinculación 2B.1

Las rutas autenticadas GET/POST/DELETE `/api/auth/whatsapp/link` delegan al servicio
de vinculación. La identidad procede de `getAuthenticatedAuthUser()` y se valida
de nuevo en SQL con Auth actual; nunca del body. El repositorio solo llama a
inicio, consulta y cancelación de 0043; no accede a tablas de vinculación ni expone
helpers o RPC de revocación. Las migraciones 0044/0045 permanecen intactas;
la integración posterior del webhook se describe arriba.

El secreto usa `randomBytes(32)` y SHA-256; no se persiste texto plano ni se registra
en logs. Solo la respuesta inicial de creación contiene el mensaje de verificación,
con `private, no-store`. La clave UUID de idempotencia identifica también el desafío.
Una respuesta perdida no es recuperable: reintentar devuelve `RESTART_REQUIRED`,
sin sustituir el digest. Un resultado de escritura incierto se comunica como tal.
Consultar/cancelar y volver a empezar requiere una clave nueva y respeta límites.
No se promete entrega exactamente una vez de HTTP. Ver contrato en api_contract.md.

Las pruebas HTTP usan autenticación controlada y el servicio/repositorio reales;
el runner SQL añade la misma ruta contra PostgreSQL local descartable bajo
service_role, comprobando digest, aislamiento, pérdida de respuesta, límites,
vencimiento y revalidación Auth. Esto no prueba una sesión real en producción ni
activa la vinculación por WhatsApp. FINDING-012 y FINDING-013 permanecen abiertos.

## Autorización WhatsApp 0044: orden y frontera del incremento 2A

La corrección forward-only 0045 revalida la expiración después de las posibles
esperas al resolver identidad. Renovar también exige lease/epoch coincidentes y
expiración futura en el propio UPDATE. La regresión multisesión reproduce la
renovación indebida anterior y exige rechazo sin cambios después del arreglo
(FINDING-016). No se modifica ninguna migración 0040–0043.

La autorización del lease incluye origen, remitente y vínculo/versión cuando sea
VERIFIED. Todas las operaciones SQL coordinadas de WhatsApp, incluyendo las cuatro
confirmaciones públicas en la rama WHATSAPP, toman primero el gate transaccional
exclusivo `(18443,43)` compartido con inicio/cancelación/finalización 0043. Se mantiene
solo durante cada llamada SQL; nunca se retiene una transacción durante OpenAI,
HTTP outbound ni procesamiento TypeScript. Serializa esta capacidad incluso para
usuarios distintos; es una decisión de simplicidad para el MVP, no de rendimiento.

El orden global obligatorio es gate antes de cualquier bloqueo del flujo
WhatsApp. Dentro de esa sección, el inventario real es:

| Operación | Bloqueos posteriores al gate |
| --- | --- |
| Resolver/admitir | usuario legacy SHARE si existe → vínculo activo SHARE si existe → contexto INSERT/UPDATE al adquirir |
| Renovar/assert lease | contexto SHARE → resolver (usuario legacy/vínculo SHARE) → contexto UPDATE solo al renovar |
| Seleccionar hogar | validación de lease anterior → contexto UPDATE → membership SHARE mediante helper 0041 |
| Guard de draft/propuesta/rechazo | validación del lease → contexto SHARE → membership SHARE → recurso escrito/rechazado |
| Confirmación eligible WhatsApp | Auth SHARE → hogar SHARE → usuario SHARE → membership SHARE (0042) → wrapper consistent |
| Confirmación consistent WhatsApp | propuesta UPDATE → membership SHARE → validación del lease/contexto → confirmación base y recursos financieros |
| Revocación | Auth SHARE → usuario SHARE → vínculo UPDATE; no bloquea contexto ni modifica recursos financieros |
| Finalización 0043 | evento/contador → Auth SHARE → usuario SHARE → vínculo INSERT y desafío UPDATE |
| Liberación | contexto UPDATE condicionado por lease y epoch; permite limpieza tras revocación |

Las entradas eligible/consistent adquieren el gate al comienzo de su rama
WHATSAPP, no al llegar tarde al guard. Las escrituras de draft/propuesta ya entran
por el guard antes de bloquear el recurso. Así, el orden distinto de contexto y
vínculo entre ramas no puede producir un ciclo entre esas operaciones: solo una
posee el gate. Las operaciones Web conservan su orden de elegibilidad 0042 y no
acceden a contexto/vínculo ni intentan adquirir después el gate. Los helpers de
membership no adquieren gate para no introducir una inversión en Web. Llamadores
externos no deben abrir transacciones, bloquear recursos y luego entrar a estas
RPC en un orden contrario; las garantías cubren el inventario backend controlado.

Si la operación protegida gana el gate, completa o revierte su transacción antes
de que revocación pueda confirmarse. Si revocación gana, una operación pendiente
que aún no adquirió el gate falla con 40001 antes de escribir. No se promete
cancelar retroactivamente una escritura ya confirmada. Renovación/assert también
rechazan el vínculo revocado, origen cambiado, vínculo sustituido o versión antigua.
Una re-verificación genera una versión nueva por usuario; los leases anteriores
no la heredan. Los bloqueos SHARE sobre el vínculo duran la transacción de la
operación, no una comprobación TypeScript aislada.

Las funciones nuevas/reemplazadas tienen propietario postgres, SECURITY DEFINER,
search_path pg_catalog y objetos calificados. Los tres helpers nuevos son privados;
service_role ejecuta únicamente entradas autorizadas y no obtiene SELECT/UPDATE
sobre tablas de vinculación. Los grants existentes sobre contexto se conservan;
service_role sigue siendo un backend de confianza. Auth en revocación procede del
backend autenticado, no del cliente; el remitente de admisión futura procederá de
Meta después de HMAC. No se implementa aún esa integración ni un endpoint de
revocación. Tampoco se verifica el estado del despliegue o ACL remotas aquí.

Las pruebas locales usan sesiones independientes y pg_blocking_pids para observar
esperas reales. Cubren ambas carreras admisión/revocación y confirmación/revocación
para Expense e Income, estado final, renovación inválida, idempotencia con un mismo
lease y aislamiento de versiones tras re-verificación. La suite SQL cubre además
selección, rechazo de cada escritura de draft/propuesta y permisos. No cubren
cancelar un envío outbound ya iniciado ni prueban todo el entorno Supabase.
Los grants heredados fuera de los wrappers siguen bajo FINDING-013; la recuperación
outbound sigue bajo FINDING-012. 0044 no cierra esos hallazgos ni activa el canal.

## Vinculación WhatsApp: persistencia 0043, sin activar en el canal

Las cuatro tablas nuevas tienen RLS habilitado, sin políticas cliente, propietario
postgres y sin grants directos a PUBLIC, anon, authenticated ni service_role. No
usan secuencias (UUID). Las cuatro RPC de entrada son SECURITY DEFINER, propietario
postgres, `search_path=pg_catalog`, objetos calificados y EXECUTE solo para
service_role. El helper `fn_whatsapp_link_account` es privado; comprueba correo
actual no vacío/confirmado y resuelve el usuario interno desde Auth. Todas las
mutaciones adquieren primero el gate advisory transaccional `(18443,43)`.
Inicio/cancelación bloquean después Auth SHARE → usuario interno SHARE → tablas
nuevas. Finalización reserva el evento y actualiza el contador antes de comprobar
el desafío; solo un código correcto y vigente requiere después Auth SHARE →
usuario SHARE, antes de insertar el vínculo y consumir el desafío. El gate impide
que otra mutación de esta capacidad invierta esos bloqueos; las operaciones
existentes de Auth no acceden a las tablas nuevas. La consulta de estado usa
Auth/usuario SHARE y una sola instantánea para sus datos; no toma el gate ni llama
a otras mutaciones.

El gate serializa las mutaciones de esta capacidad entre sesiones. Su alcance
deliberadamente global es aceptable para un flujo infrecuente de cuenta; no toca
los leases ni las operaciones financieras. Evita doble consumo y altas concurrentes
por remitente/usuario. Los índices únicos son una segunda defensa. No coordina
operaciones administrativas directas sobre identificadores heredados; no deben
realizarse cambios manuales concurrentes durante una transición.

Las RPC confían en el backend service_role, no en un UUID suministrado por clientes.
El backend futuro obtendrá Auth mediante `auth.getUser()` y nunca aceptará ese
argumento del body/modelo. SQL valida identidad y relación actuales, pero no prueba
por sí solo que el titular de la sesión fue quien invocó un service_role comprometido.
Anon/authenticated no pueden pasar otro UUID porque no tienen EXECUTE ni acceso
directo. La finalización obtiene el propietario desde el desafío, revalida su Auth
y exige el mismo usuario interno incluso después de esperar bloqueos. Su remitente
debe provenir exclusivamente de un webhook HMAC validado. SQL no verifica HMAC ni
posesión física del teléfono; esa frontera de integración queda para el incremento 2.

La reserva de evento y el resultado de verificación son atómicos con el consumo;
replay no repite ni amplía intentos. Colisiones de evento/argumentos fallan cerradas.
Los resultados nunca contienen código, digest, teléfono o correo. Los límites son
persistentes: creación 3/15 minutos con cooldown de 60 segundos, cinco códigos
erróneos por desafío y veinte eventos nuevos/15 minutos por remitente, incluidos
códigos desconocidos. Identificadores de desafío desconocidos no revelan cuentas.
La revalidación Auth fallida aborta la transacción y permite reintento posterior
sin reserva parcial. No se aplican reintentos automáticos.

0043 no hizo backfill ni retiró el fallback LEGACY; esos límites históricos se
corrigen parcialmente con 0060, descrita abajo. La verificación de vínculo por sí
sola no activa un canal ni demuestra la integración real con Meta. FINDING-012 y
FINDING-013 mantienen sus alcances independientes.

## Retiro permanente de identidad LEGACY — 0060

0060 añade `tb_whatsapp_legacy_identity_retirements`, con una fila por `tb_users`
que haya completado alguna vinculación VERIFIED y `first_verified_at` tomado del
primer `verified_at` real. El backfill incluye historial ACTIVE y REVOKED. No
reescribe el `external_identifier`, que sigue siendo un identificador externo
genérico, ni modifica Auth, hogares, membresías, miembro actor o selección de
WhatsApp.

La tabla es propiedad de `postgres`, tiene RLS habilitado y revoca todos los
privilegios directos a PUBLIC, anon, authenticated y service_role. No hay RPC de
lectura, actualización o borrado de la marca para roles de aplicación. El resolver
conserva primero la precedencia VERIFIED y el rechazo de conflictos; antes de
devolver LEGACY comprueba que el usuario no tenga la marca. Así, verificar Q
retira de forma permanente P como identidad LEGACY, incluso si luego se revoca Q.
Un usuario puede volver a usar P solo tras un desafío explícito de posesión que
cree un vínculo VERIFIED nuevo.

El inicio admite una coincidencia `external_identifier` solo cuando pertenece a
la misma fila interna resuelta desde Auth; otro propietario sigue dando
`UNAVAILABLE`. La finalización revalida Auth, correo confirmado y pertenencia de
ese identificador al usuario del desafío después de obtener el gate. Inserción del
vínculo, marca, consumo del desafío y checkpoint del evento ocurren en la misma
transacción; si falla la marca, se revierte toda la finalización. La marca y el
resolver comparten el advisory lock `(18443,43)` con claims y revocaciones. Un
claim anterior deja de pasar la validación SQL de su lease tras la transición, y
uno que espera el gate resuelve la identidad después de la transición. Las
regresiones locales incluyen ambas ordenaciones, P→Q→revocación de Q y replay.

La cuenta sin mapeo `auth_user_id` no puede iniciar el desafío y no se adopta por
coincidencia telefónica; el comportamiento LEGACY existente de esa fila no se
reescribe en este incremento. La verificación de esquema, ACL y runtime remoto,
así como el transporte real de JWT y el webhook firmado de Meta, requieren
validación externa y no se afirman aquí.

## Elegibilidad financiera Web y transición de privilegios — 0042/0048/0053

Las rutas financieras Web exigen correo presente y confirmado obtenido mediante
`auth.getUser()`. `ACCOUNT_NOT_ELIGIBLE` se proyecta como HTTP 403. Recuperación,
autenticación y gestión de cuenta mantienen su primitiva de sesión independiente.

Las operaciones CRUD Web ordinarias de gastos e ingresos usan el cliente de sesión
Supabase y las entradas `fn_*_web_*` de 0053. PostgreSQL deriva al usuario con
`auth.uid()`, exige `auth.role() = authenticated`, obtiene la membership ACTIVE del
hogar y fija `Expense.source = WEB`; no recibe del caller identidad, actor ni source.
El wrapper valida en SQL la disponibilidad y el tipo de categoría; las funciones
0042 conservan el resto de las reglas, ownership por hogar, atomicidad de items,
distribuciones y asociación del recibo.

El helper privado de elegibilidad adquiere `FOR SHARE` en este orden:
`auth.users` → hogar → `tb_users` → membership ACTIVE. Verifica correo/confirmación
y relación Auth, y mantiene el bloqueo de la membership
antes de adquirir el recurso financiero. Los wrappers 0053 son propiedad de
`postgres`, `SECURITY DEFINER`, usan `search_path = pg_catalog` y califican objetos.
Solo `authenticated` puede ejecutar las seis entradas Web. `PUBLIC`, `anon` y
`service_role` no pueden ejecutarlas. El helper privado no es directamente
ejecutable por ningún rol de aplicación.

WhatsApp conserva temporalmente su identificación heredada: la confirmación
protegida deriva Auth del usuario del lease y comprueba la relación con el actor
antes de la RPC existente, que sigue validando lease/selección dentro de la misma
transacción. Un usuario demo sin Auth no puede confirmar mediante esta entrada.
Esto NO constituye vinculación verificada de WhatsApp.

**Alcance histórico de 0052–0053:** 0052 retiró DML financiero directo y RPC base
históricas. 0053 retiró `service_role` de las seis RPC genéricas CRUD y conservó
permisos de confirmación de propuestas para el runtime de ese corte. La afirmación
de que la frontera privilegiada de WhatsApp y las confirmaciones seguían pendientes
describe ese estado histórico, anterior a los cortes locales 0061–0062 descritos
más abajo. La aplicación remota y las ACL efectivas desplegadas no se verifican
por el versionamiento de esas migraciones.

La aplicación remota del corte CRUD descrito por 0052–0053 requiere:

1. Verificar destino, esquema Auth, firmas, propietarios y ACL efectivos remotos.
2. Desplegar el runtime 0053 y comprobar que el SHA activo usa JWT para estos seis
   writes y conserva los callers privilegiados aún legítimos.
3. Aplicar la migración solo con un plan de corte y rollback autorizados.
4. Verificar privilegios efectivos, incluidos `PUBLIC`, roles heredados,
   ownership y permisos por columna. Los cuerpos CRUD genéricos quedan invocables
   internamente por sus wrappers `SECURITY DEFINER` propiedad de `postgres`.

No aplicar remotamente 0061–0062 antes de actualizar la versión desplegada que
usa sus wrappers. Una reversión a código antiguo después del corte fallará
cerrada y requiere un plan específico. Este requisito operativo no altera el
estado de las migraciones locales descrito más abajo.

Mapa histórico de sustitución de CRUD para 0052–0053 (el estado local posterior
de confirmaciones y permisos se describe en 0061–0062 más abajo):

| Repositorio | Entradas nuevas | Vías históricas que deben quedar privadas |
| --- | --- | --- |
| `expense.repository.ts` | `fn_create_web_expense`, `fn_update_web_expense`, `fn_delete_web_expense` para mutaciones Web; lecturas y validaciones auxiliares conservan algunos accesos `service_role` | `fn_create_expense_eligible`, `fn_update_expense_eligible`, `fn_delete_expense_eligible` no tienen EXECUTE para `service_role`; las funciones base y DML directo están cerrados por 0052 |
| `income.repository.ts` | `fn_create_web_income`, `fn_update_web_income`, `fn_delete_web_income` para mutaciones Web; lecturas conservan `service_role` | Las tres RPC genéricas de CRUD no tienen EXECUTE para `service_role`; DML directo está cerrado por 0052 |
| `pending-proposal.repository.ts` | 0054 está publicado en Git como `e2c2f343d379ca4924f83e47d4d53bf2316d5c7b` y define confirmación/rechazo Web con JWT. 0055/0056 están versionadas en Git desde `b5d9610d0740e2e7f740a904fe5104281fda37c9`: 0055 migra el ciclo Web a RPC autenticadas y 0056 usa `version` `bigint` serializada como texto decimal para las operaciones Web de corrección, confirmación y compensación. El trigger fija `version = 1` al insertar y cada UPDATE establece `OLD.version + 1`, incluidos cambios de estado. Un UPDATE de `service_role` no puede elegir el valor; borrar y recrear privilegiadamente una fila con el mismo UUID reiniciaría la versión. No se identificó un caller actual que haga ese ciclo ni evidencia de explotación por `authenticated`. WhatsApp conserva sus wrappers 0047 y su contrato basado en `updated_at`. En la validación local más reciente, las migraciones 0055/0056 se aplicaron solo al PostgreSQL embebido temporal y pasaron `phase-4-web-pending-proposal-lifecycle.sql`, `web-pending-proposal-concurrency.cjs`, `whatsapp-authorization-concurrency.cjs`, `whatsapp-linking-http-sql.cjs`, `whatsapp-event-recovery-concurrency.cjs`, `whatsapp-event-http-sql.cjs` y `npm run test:sql`. Estas pruebas no validan JWT firmado por Next.js/PostgREST. No se han aplicado las migraciones remotamente ni verificado el runtime activo. | 0055 conserva `service_role` sobre la tabla y funciones heredadas por compatibilidad con WhatsApp y consumidores anteriores. `restorePendingProposal` y `restorePendingIncomeProposal` siguen exportadas sin callers encontrados en el checkout. La comprobación de privilegios heredados y el corte requieren verificar runtime desplegado y ACL efectivas. `updated_at` sigue siendo auditoría/ordenamiento, no un token CAS fiable porque `fn_set_updated_at()` usa `now()`, estable dentro de una transacción. |

El corte local 0061 para `tb_pending_proposals` conserva `SELECT` de
`service_role`, elimina INSERT/UPDATE/DELETE/TRUNCATE directos y revoca EXECUTE
directo de `fn_reject_pending_proposal`, `fn_create_whatsapp_pending_proposal`,
`fn_update_whatsapp_pending_proposal` y `fn_reject_whatsapp_pending_proposal`.
Los wrappers Web y de evento WhatsApp mantienen sus grants y ejecutan esos
delegates bajo el propietario `postgres` de sus funciones `SECURITY DEFINER`;
no se cambia el modo de seguridad ni el propietario de los delegates. El corte
no modifica las RPC financieras elegibles. `restorePendingProposal` y
`restorePendingIncomeProposal` siguen exportadas sin callers encontrados y sus
INSERT directos fallarían cerrados después de aplicar 0061; no se verificaron
consumidores externos. Esta migración aún no está aplicada remotamente. La
validación local del 2026-11-12 aplicó 0001–0061 en PostgreSQL embebido aislado;
`npm run test:sql` terminó en PASS (exit code 0), incluyendo las aserciones de
ACL efectivas y los harnesses Web/WhatsApp que entran por sus wrappers. El
repositorio no define un script `test`, por lo que `npm run test` no se pudo
ejecutar ni se presenta como validación. No hay evidencia de ACL remotas,
aplicación en Supabase ni runtime desplegado.

### Confirmaciones financieras internas — 0062 (estado local)

0062 revoca EXECUTE directo sobre `fn_confirm_pending_expense_eligible` y
`fn_confirm_pending_income_eligible` a `PUBLIC` y a los roles de aplicación
`anon`, `authenticated` y `service_role`; `postgres` conserva la ejecución
interna necesaria. Los wrappers Web autenticados y los wrappers de evento
WhatsApp conservan sus contratos y permisos. La confirmación WhatsApp continúa
entrando por el wrapper de evento, que valida su contexto autorizado y persiste
el efecto financiero junto con su checkpoint en la misma transacción.

Según la validación local registrada, `npm run test:sql` aplicó 0001–0062 y
terminó en PASS sobre PostgreSQL embebido aislado. En el delegate de gasto, 0062
rechaza antes de llamar al mutador el caso en que
`p_source` no es NULL y difiere de `p_context_source`; la función de ingreso no
recibe ese par de parámetros y no fue modificada por esta regla. La evidencia
registrada para 0062 corresponde a pruebas locales en PostgreSQL aislado; no
demuestra ACL efectivas en Supabase remoto, el runtime desplegado ni la ausencia
de consumidores externos. FINDING-013 permanece OPEN y FINDING-012 permanece
IN_PROGRESS.

## Recuperación de rechazo y compensación de propuestas WhatsApp — FINDING-012 / 0057–0058

La migración 0057, publicada en Git en `94c456a` pero no aplicada remotamente,
reemplaza `fn_reject_whatsapp_proposal_event` para que,
cuando el resultado sea `REJECTED`, la mutación y su checkpoint ocurran en la
misma transacción PostgreSQL. El receipt guarda `business_result`, digest,
respuesta `TEXT_V1` y guard financiero. Un fallo al persistir el checkpoint
revierte también el rechazo. El runtime existente maneja un receipt `READY`
entregando la respuesta guardada; la redelivery no vuelve a invocar el Agent ni
a mutar la propuesta.

`whatsapp-event-recovery-concurrency.cjs` prueba el rollback conjunto, replay
concurrente, estado de propuesta y receipt, y una sola mutación. El harness local
`whatsapp-event-http-sql.cjs` simula la pérdida de respuestas SQL después del
commit y verifica que la redelivery use el texto persistido sin una segunda
invocación del Agent. `npm run test:sql` pasó el 2026-11-10 en PostgreSQL
embebido descartable con 0057. Esto no es evidencia de migración remota, de
transporte JWT firmado, ni de entrega real por Meta.

El incremento 0058, publicado en Git mediante `ed9cdad` pero no aplicado remotamente,
extiende ese patrón a la compensación. El wrapper creador
guarda la versión monotónica de 0056 como texto decimal en el artefacto del evento;
la compensación exige ese token, bloquea la propuesta y compara la versión antes
de eliminarla, repitiendo el CAS en el `DELETE`. Los artefactos previos a 0058 que
no contienen versión fallan cerrados con `VERSION_CONFLICT`; `updated_at` no se
usa como sustituto. `REMOVED` y `NOT_FOUND` dentro del contexto del evento guardan
`business_result`, digest y respuesta `TEXT_V1` en una transacción. `NOT_FOUND`
no altera una propuesta. Un replay idéntico recupera el resultado; un digest
distinto entra en conflicto. Si falla el checkpoint tras `REMOVED`, PostgreSQL
revierte también la eliminación. El EXECUTE existente de `service_role` se
conserva; 0058 no cambia los wrappers 0047 de confirmación o rechazo.

Las regresiones se ampliaron para el CAS obsoleto dentro de una sola transacción,
versiones de artefacto ausentes, resultados `REMOVED`/`NOT_FOUND`, replay,
conflictos de digest, rollback y recuperación HTTP tras perder la respuesta. En
la validación local más reciente, `npm run test:sql` terminó en PASS
(`SQL_EXIT=0`): las migraciones 0001–0058 se aplicaron en PostgreSQL embebido y
aislado, y `whatsapp-event-recovery-concurrency.cjs` y
`whatsapp-event-http-sql.cjs` terminaron en PASS. También pasaron `git diff --check`
y `node --check` en ambos harnesses. 0058 está publicado en Git mediante `ed9cdad`,
pero no se ha aplicado remotamente. Estas pruebas no demuestran ACL remotas, runtime desplegado,
transporte JWT firmado ni entrega real de Meta; las funciones tampoco impiden DML
privilegiado directo.

La reconciliación operativa de `UNKNOWN` y `UNCERTAIN`, la evidencia externa de
bloqueo/drenaje de invocaciones antes de `LINK_ONLY`, el runtime desplegado y la
entrega real de Meta siguen pendientes; el hallazgo permanece `IN_PROGRESS`.

La asociación de recibos con gastos se mantiene dentro de la creación protegida;
en el corte también debe retirarse el UPDATE directo de `tb_receipts.expense_id`
sin eliminar los permisos de análisis de recibos que el repositorio aún necesita.

## Preservación forense de receipts ambiguos — 0059 local

La migración local 0059 añade una proyección privada y redactada de receipts
`UNKNOWN`/`UNCERTAIN` antes de que el purger borre campos sensibles. La captura y
la purga son atómicas; los fallos de captura revierten ambas. La evidencia se
identifica por el UUID interno del evento, no conserva payload, texto, teléfono,
tokens, respuesta original ni contenido o importes financieros, y no tiene
expiración automática. Los timestamps provienen de columnas locales del
receipt/evento, no de una marca temporal provista por Meta. No hay grants para
`PUBLIC`, `anon`, `authenticated` ni `service_role`. Los triggers rechazan `UPDATE` y `DELETE`, por
lo que la evidencia es append-only frente a los roles de aplicación bajo estos
privilegios. No es inmutable frente al propietario de PostgreSQL o un administrador
con capacidad para cambiar el DDL: `TRUNCATE` no activa triggers por fila. No se
identificó una ruta de aplicación para alterar la evidencia.

El backfill disponible queda marcado como `PARTIAL_HISTORICAL`; causas no
presentes en el receipt se registran como `NOT_RECORDED`. La proyección no es una
resolución, no autoriza reintentos ni entregas, y no cambia el estado o el conteo
de blockers: `UNKNOWN` y `UNCERTAIN` siguen impidiendo `LINK_ONLY`. Aún no existe
un procedimiento de resolución. `npm run test:sql` terminó con PASS (exit code 0)
en PostgreSQL local embebido y aislado: migraciones 0001–0059, fixture histórico,
backfill, prueba de retención y harnesses posteriores de recuperación,
concurrencia y HTTP. 0059 sigue local y no está aplicada remotamente; no se han
verificado ACL remotas, transporte JWT real, runtime desplegado ni entrega de Meta.

## 1. Propósito

Este documento define las medidas de seguridad necesarias para el MVP de HouseMate AI.

HouseMate AI es inicialmente un proyecto personal y no pretende resolver desde el primer momento los requerimientos de seguridad de una plataforma SaaS multiusuario.

Por lo tanto, la seguridad del MVP debe enfocarse en proteger:

- credenciales y secretos;
- información financiera;
- imágenes de facturas;
- comunicación con WhatsApp;
- operaciones realizadas por el agente;
- integridad de los datos.

El objetivo es implementar controles simples y efectivos sin introducir infraestructura o procesos innecesarios.

---

# 2. Principio general

La seguridad del MVP seguirá una regla fundamental:

> **Implementar únicamente los controles necesarios para proteger correctamente el proyecto actual, dejando preparada la arquitectura para incorporar mecanismos más avanzados en el futuro.**

No se implementarán sistemas empresariales de autenticación, autorización o infraestructura de seguridad que no sean necesarios para la demo y el uso personal inicial.

---

# 3. Modelo de usuario del MVP

El MVP conserva identidades de usuario y memberships por hogar. WhatsApp admite
usuarios con cero, uno o varios hogares activos; Web mantiene su contexto
autenticado y su mecanismo actual de selección.

Conceptualmente:

```text
User
  │
  ▼
Household
  │
  ├── Members
  ├── Expenses
  ├── Incomes
  ├── Receipts
  └── PendingProposals
```

La estructura de datos debe conservar una separación razonable entre usuario, hogar y gastos para permitir una futura evolución a múltiples usuarios.

Sin embargo, no se implementará todavía un sistema completo de gestión multiusuario.

# 4. Autenticación

La autenticación formal queda fuera del alcance inicial si no es necesaria para el flujo de la demo.

El acceso al dashboard podrá utilizar un mecanismo simple y apropiado para el entorno de desarrollo/demostración.

No se implementarán inicialmente:

OAuth complejo;
múltiples proveedores de identidad;
roles empresariales;
recuperación avanzada de cuentas;
gestión sofisticada de sesiones;
permisos granulares.

Si HouseMate AI evoluciona a un producto multiusuario, se deberá incorporar un sistema formal de autenticación y autorización.

# 5. Identificación mediante WhatsApp

Para el MVP, el número de WhatsApp del remitente puede utilizarse como identificador práctico del usuario.

Flujo:

WhatsApp
│
▼
Número del remitente
│
▼
`tb_users.external_identifier`
│
├── `tb_household_members` con status `ACTIVE`
│
▼
Selección persistente de WhatsApp (`tb_whatsapp_user_contexts`)

Con una membership activa, el backend selecciona y persiste ese hogar. Con
varias, requiere una elección vigente del usuario antes de invocar el agente.
La selección es exclusiva de WhatsApp y no reutiliza la cookie de Web.

El número deberá utilizarse únicamente como identificador del usuario dentro del contexto de la aplicación y no deberá exponerse innecesariamente.

La selección persistente se resuelve y valida antes de cada mensaje. Un lease
por usuario serializa los eventos simultáneos; cada herramienta y escritura
WhatsApp recibe un guard interno del backend, que no forma parte del prompt ni
del esquema de herramientas. El modelo no puede elegir `householdId` o
`actorMemberId`. Las RPC de cambios financieros vuelven a comprobar la
membership `ACTIVE` y la selección guardada dentro de la transacción.

La tabla de contexto tiene RLS habilitado y no tiene políticas para clientes.
Solo el repositorio backend y las RPC correspondientes usan `service_role`;
los roles de aplicación no reciben grants directos sobre la tabla.

# 6. Autorización

No se implementará un sistema complejo de roles durante el MVP.

Sin embargo, las operaciones internas deberán mantener una separación clara entre:

datos del sistema;
datos del usuario;
operaciones permitidas al agente.

El agente no podrá utilizar identificadores arbitrarios para acceder a
información que no corresponda al contexto confiable resuelto por el backend.

Toda operación deberá resolver primero el hogar actual y validar las relaciones sensibles contra ese contexto:

- `Expense.created_by` y `Expense.paid_by` pertenecerán al hogar del gasto;
- `Income.created_by` y `Income.member_id` pertenecerán al hogar del ingreso;
- los integrantes de `ExpenseDistribution` pertenecerán al mismo hogar;
- cualquier recurso actualizado o eliminado pertenecerá al hogar actual;
- los identificadores recibidos desde el agente nunca cambiarán el contexto resuelto por backend.

Esta separación permitirá implementar autorización formal posteriormente sin tener que rediseñar toda la aplicación.

# 7. Seguridad del agente

El agente no tendrá acceso directo a la base de datos.

El flujo será:

Usuario
│
▼
Agente
│
▼
Tool
│
▼
Service
│
▼
Database

El agente no podrá:

ejecutar SQL arbitrario;
modificar directamente tablas;
acceder a credenciales;
ejecutar operaciones administrativas;
inventar resultados de operaciones.

Las operaciones importantes pasarán por herramientas y servicios controlados por la aplicación.

# 8. Validación de operaciones

Aunque el agente interprete correctamente una solicitud, el backend deberá validar las operaciones antes de persistirlas.

Por ejemplo, al crear un gasto:

Agente
│
▼
create_expense
│
▼
Validación
├── monto válido
├── categoría válida
├── miembros válidos
└── reparto válido
│
▼
Database

El agente propone la operación.

El backend determina si la operación es válida.

# 9. Confirmación de gastos

Cuando la información proporcionada por el usuario sea suficientemente clara, el agente podrá preparar el gasto para su registro.

Cuando exista incertidumbre relevante, deberá solicitar confirmación.

Ejemplo:

Usuario:
"Compré en D1 por 185 mil."

Agente:
"¿Quieres registrarlo como Alimentación y dividirlo 50/50?"

El objetivo es evitar registros incorrectos sin convertir cada operación en un formulario manual.

Las confirmaciones entre requests utilizarán `PendingProposal`. El backend consultará por `household_id + conversation_key` y validará también el `PendingProposal.id` presentado. Si existe otra propuesta pendiente, no la sobrescribirá. Una propuesta confirmada o rechazada se eliminará; una respuesta tardía no ejecutará ninguna operación si el identificador ya fue consumido o no coincide.

Las operaciones `update` y `delete` de Expense o Income validarán primero la pertenencia del recurso al hogar. La eliminación física de Income y de Expense `PENDING`, cuando ese estado exista en el futuro, solo ocurrirá después de esa validación. Expense `CONFIRMED` se convertirá en `CANCELLED` y repetir la eliminación de un `CANCELLED` no producirá cambios.

# 10. WhatsApp Webhook

El webhook de WhatsApp deberá utilizar los mecanismos de validación proporcionados por Meta.

Se deberá comprobar:

verificación inicial del webhook;
estructura de los eventos;
tipo de mensaje recibido;
identificador del remitente;
identificador del evento/mensaje cuando esté disponible.

No se deberá asumir que cualquier solicitud recibida en el endpoint es un mensaje válido de WhatsApp.

# 11. Idempotencia

Los mensajes de WhatsApp pueden ser recibidos más de una vez.

Cuando el evento proporcione un identificador único, se deberá utilizar para evitar procesamientos duplicados.

El backend persistirá ese valor en `ProcessedWhatsAppEvent.external_event_id`, que tendrá una restricción de unicidad en PostgreSQL. La deduplicación no dependerá de memoria del proceso.

La admisión, el resultado del negocio y el estado de entrega se registran en
receipts persistentes con lease y fencing. Si el receipt tiene una respuesta
recuperable en `READY` o `RETRYABLE`, una redelivery puede volver a entregar el
texto guardado sin ejecutar otra vez el Agent ni la mutación financiera. La
migración 0057 extiende ese checkpoint atómico al rechazo de propuestas.

Un permiso de envío que vence en `SENDING` se clasifica como `UNKNOWN`, y un
resultado de negocio incierto queda `UNCERTAIN`; ninguno se reintenta
automáticamente. Estos estados requieren reconciliación. El lease evita procesar
en paralelo eventos distintos del mismo usuario, pero no demuestra por sí solo
que no queden invocaciones externas activas ni sustituye el control de drenaje.

Conceptualmente:

WhatsApp Event
│
▼
¿Existe un receipt para el identificador?
┌──┴──┐
Sí No
│ │
▼ ▼
Recuperar estado y Procesar una vez
respuesta guardada

La redelivery no vuelve a ejecutar el Agent ni las operaciones financieras. Un
receipt duplicado sin respuesta recuperable no genera un envío nuevo; `UNKNOWN`
y `UNCERTAIN` permanecen cerrados hasta su reconciliación.

Este mecanismo debe mantenerse sencillo.

No es necesario construir inicialmente un sistema distribuido de procesamiento de eventos.

# 12. Secretos

Las credenciales y secretos deberán mantenerse fuera del código fuente.

Ejemplos:

DATABASE_URL
OPENAI_API_KEY
WHATSAPP_ACCESS_TOKEN
WHATSAPP_APP_SECRET

Los valores reales se almacenarán mediante variables de entorno.

Nunca deberán incluirse en:

código fuente;
repositorio Git;
documentación pública;
capturas de pantalla;
logs.

# 13. .env

Durante desarrollo se utilizará:

.env

Este archivo deberá estar incluido en .gitignore.

El repositorio podrá contener:

.env.example

con las variables necesarias pero sin valores reales.

Ejemplo:

DATABASE_URL=
OPENAI_API_KEY=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_APP_SECRET=

# 14. Base de datos

La base de datos no deberá ser accesible directamente desde el frontend.

El flujo será:

Frontend
│
▼
Backend
│
▼
Database

Esto permite centralizar:

validaciones;
lógica de negocio;
operaciones de escritura;
acceso a los datos.

Para el MVP no se requiere infraestructura avanzada de aislamiento de base de datos.

# 15. SQL Injection

Las consultas deberán utilizar:

ORM;
query builder;
consultas parametrizadas;

según el mecanismo elegido en tech_stack.md.

No se deberán construir consultas concatenando directamente información proporcionada por el usuario.

Incorrecto:

"SELECT * FROM expenses WHERE merchant = '" + userInput + "'"

Correcto:

Consulta parametrizada

# 16. Validación de entradas

Las entradas externas deberán validarse antes de utilizarlas.

Esto incluye:

datos recibidos por API;
mensajes de WhatsApp;
parámetros del frontend;
información proporcionada por el agente;
archivos enviados por el usuario.

Las validaciones deberán cubrir principalmente:

tipos;
campos obligatorios;
rangos;
formatos;
tamaños máximos;
valores permitidos.

No se necesita implementar un framework de validación excesivamente complejo.

# 17. Facturas e imágenes

Las imágenes enviadas por el usuario deben considerarse contenido no confiable.

El MVP deberá limitar:

formatos aceptados;
tamaño máximo;
cantidad razonable de imágenes procesadas.

Inicialmente se podrán soportar formatos comunes como:

JPEG
PNG
WEBP

No es necesario soportar todos los formatos existentes.

# 18. Almacenamiento de facturas

Las imágenes de facturas podrán almacenarse en el servicio de Storage definido para el proyecto.

La base de datos deberá conservar únicamente la referencia necesaria al archivo.

Conceptualmente:

Storage
└── receipt-image.jpg

Database
└── storage_path

No es necesario almacenar las imágenes directamente dentro de PostgreSQL.

Cada `Receipt` tendrá `household_id` y `conversation_key` controlados desde su creación, incluso cuando `expense_id` sea `NULL`. El backend verificará el hogar antes de analizar, continuar una aclaración, reintentar, cancelar o asociar el receipt. Un `receiptId` de otro hogar se rechazará y nunca podrá asociarse a un Expense del contexto actual. El `analysis_payload` parcial se tratará como información financiera sensible y no se expondrá fuera de ese contexto.

Solo un receipt `PROCESSED` podrá asociarse a un gasto. Un fallo técnico conservará el registro `FAILED` y el archivo referenciado por `storage_path` para un reintento explícito del mismo hogar. Una extracción incompleta conservará el estado `PENDING` y el archivo mientras se aclaran los datos. La cancelación eliminará tanto el registro como el archivo.

# 19. Privacidad de las facturas

Las imágenes de facturas pueden contener información financiera o personal.

Por ello:

no deberán publicarse innecesariamente;
no deberán incluirse en logs;
no deberán enviarse a servicios externos adicionales sin necesidad;
deberán eliminarse si el proyecto posteriormente implementa políticas de retención.

Para el MVP no es necesario implementar un sistema avanzado de gestión documental.

# 20. Logs

Los logs deberán utilizarse para diagnosticar errores y problemas de integración.

No deberán almacenar:

tokens;
contraseñas;
API keys;
contenido completo de conversaciones;
imágenes;
información financiera innecesaria.

Ejemplo adecuado:

expense_created
expense_id=abc123
source=WHATSAPP

No:

OPENAI_API_KEY=sk-...
WHATSAPP_ACCESS_TOKEN=...

# 21. Manejo de errores

Los errores técnicos no deberán mostrarse directamente al usuario.

Incorrecto:

PostgreSQL connection failed:
password authentication failed for user...

Correcto:

{
"error": {
"code": "INTERNAL_ERROR",
"message": "No fue posible completar la operación."
}
}

Los detalles técnicos pueden permanecer en los logs de desarrollo.

# 22. Protección contra llamadas excesivas al agente

El agente no deberá ejecutar llamadas indefinidamente.

Cada interacción deberá tener un límite razonable de:

llamadas a herramientas;
reintentos;
procesamiento de imágenes;
tamaño del contexto.

Ejemplo:

Usuario
│
▼
Agent
│
├── Tool
├── Tool
└── Tool
│
▼
Respuesta final

Si el flujo supera el límite definido, deberá finalizar de forma controlada.

Esto también permite controlar costos del proveedor de IA.

# 23. Seguridad específica del MVP

No se implementarán inicialmente:

sistema avanzado de roles;
RBAC;
OAuth empresarial;
MFA;
rate limiting avanzado;
SIEM;
auditoría empresarial;
WAF dedicado;
arquitectura multi-región;
gestión avanzada de secretos;
microservicios de seguridad;
infraestructura zero-trust.

Estas capacidades solo deberán incorporarse si una futura versión del producto realmente las necesita.

# 24. Qué queda preparado para el futuro

Aunque el MVP utilice un único usuario/hogar, la arquitectura deberá evitar decisiones que dificulten una futura expansión.

Por ejemplo, las entidades financieras deberán mantener una relación conceptual con el hogar:

Household
│
├── Members
├── Expenses
├── Incomes
└── Receipts

Esto permitirá posteriormente introducir:

User
│
▼
Household
│
├── Member
├── Member
└── Expense

sin necesidad de rediseñar completamente el dominio.

No se implementará esta funcionalidad hasta que sea necesaria.

# 25. Checklist de seguridad del MVP

Antes del despliegue de la demo:

Secretos fuera del repositorio.
.env incluido en .gitignore.
.env.example sin valores reales.
Base de datos accesible únicamente desde el backend.
Consultas parametrizadas/ORM.
Validación de entradas.
Validación de archivos.
Webhook de WhatsApp correctamente verificado.
Eventos de WhatsApp deduplicados persistentemente mediante su identificador externo único.
El agente no tiene acceso directo a SQL.
El backend valida las operaciones del agente.
Los logs no contienen secretos.
Los errores internos no se exponen al usuario.
Existe un límite para llamadas/reintentos del agente.

# 26. Evolución futura

Si HouseMate AI deja de ser un proyecto personal y comienza a utilizarse por múltiples hogares, se deberá evaluar la incorporación de:

autenticación formal;
autorización por hogar;
roles y permisos;
gestión de sesiones;
protección avanzada de APIs;
rate limiting;
auditoría;
políticas de retención de datos;
gestión avanzada de secretos;
monitoreo de seguridad.

Estas funcionalidades no forman parte del MVP.

# 27. Principio final

La seguridad de HouseMate AI debe ser proporcional al proyecto.

Durante el MVP:

Protegemos correctamente los secretos, los datos y las operaciones críticas sin construir infraestructura empresarial que todavía no necesitamos.

La prioridad es entregar una aplicación funcional, segura para su contexto y fácil de evolucionar.

### P4 · Alcance de lectura
Web contrasta el usuario Auth con la sesión controlada y ejecuta fn_budget_read bajo JWT. La función 0079 fn_agent_whatsapp_budget(text,uuid,bigint,date), exclusiva de service_role, exige evento vigente con ámbito, origen verificado y membresía activa del actor vinculado. Solo recibe la cerca del evento y el mes. Resuelve el UUID Auth y el hogar en servidor, establece sub y role durante la lectura canónica y restaura ambos valores, con rollback de la sentencia ante excepción. Se controlan también mes, perspectiva y destino al recibir la respuesta, y vigencia de ejecución antes y después. Sin grants adicionales de tablas.

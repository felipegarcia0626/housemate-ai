# API Contract — HouseMate AI

## WhatsApp 2B.2 y recuperación outbound (código versionado; estado remoto no verificado)

POST `/api/webhooks/whatsapp` conserva HMAC y el contrato HTTP: 200 con `ok` y
PROCESSED/DUPLICATE, o error 500 sanitizado cuando corresponde. PROCESSED significa
tratamiento, no entrega al dispositivo. Históricos, UNCERTAIN y UNKNOWN se
reconocen sin ejecutar nuevamente el agente ni enviar otra respuesta. READY y
RETRYABLE recuperan el contenido persistido, revalidando acceso.

`VINCULAR <UUID> <secreto>` solo usa el remitente autenticado por HMAC. La forma
reservada malformada tampoco llega al agente. La respuesta es genérica; el estado
se consulta desde la ruta autenticada de vinculación. Logs/DTO públicos no incluyen
secretos, snapshots ni detalles de identidad. El inicio conserva la respuesta
inicial única de 2B.1.

Una confirmación puede recuperarse aunque Node no recibiera la respuesta SQL de
COMMIT. HTTP no exitoso/timeout queda UNKNOWN, sin reenvío automático. Solo un fallo
demostrado anterior a HTTP permite RETRYABLE. Menús/respuestas vencidos y acceso
revocado no se reenvían. No se promete exactly-once de HTTP ni cancelación de una
solicitud ya autorizada. El código está versionado; el estado de despliegue y de
aplicación de migraciones en entornos remotos no está verificado.

Version: 1.0

### Vinculación WhatsApp — backend 2B.1

`/api/auth/whatsapp/link` requiere sesión Supabase validada con `getUser()`, correo
presente/confirmado y usuario interno comprobados de nuevo por las RPC de 0043.
No requiere hogar seleccionado. No acepta identidad, hogar ni flags de Auth del
cliente. Esta ruta inicia, consulta y cancela el desafío autenticado; no finaliza
desafíos desde el webhook ni activa por sí sola un vínculo. Esa operación pertenece
a la unidad separada 2B.2. Todas sus respuestas, incluidos errores, llevan
`Cache-Control: private, no-store`.

| Método | Entrada JSON | Respuesta |
| --- | --- | --- |
| GET | Sin body | 200 `{data:{link,challenge}}`, proyección de 0043 sin número ni digest |
| POST | `{phoneNumber,idempotencyKey}` | 201 `{data:{status:"PENDING",challengeId,expiresAt,verificationMessage}}` solo al crear; mensaje `VINCULAR <challengeId> <secreto>` |
| DELETE | `{challengeId}` | 200 `{data:{status,challengeId}}` terminal/idempotente; 404 `{data:{status:"NOT_FOUND"}}` también para desafío ajeno |

POST/DELETE exigen `application/json`, máximo 4096 caracteres y rechazan campos
extra. El número debe incluir `+` internacional; se eliminan espacios ASCII,
paréntesis y guiones. Se valida estructura de 8–15 dígitos, primero no cero; no se
valida el plan nacional ni posesión del número. No se admite un número nacional
sin prefijo, extensiones, puntos ni letras.

`idempotencyKey` es UUID obligatorio, normalizado a minúsculas y usado también como
`challengeId`. El backend genera 32 bytes CSPRNG (base64url) y persiste únicamente
SHA-256. El secreto aparece únicamente en `verificationMessage` de la respuesta
inicial 201. GET, DELETE, errores y reintentos nunca lo devuelven ni lo recuperan.

POST devuelve 409 con `{data:{status:"RESTART_REQUIRED",challengeId}}` para un
identificador ya usado o una carrera de creación. No devuelve un secreto diferente
para un desafío persistido. Tras perder la respuesta inicial: consultar GET,
cancelar el pendiente propio si existe e iniciar con un UUID nuevo respetando
cooldown/límites; cancelar no los reinicia. Un identificador antiguo que ya no es
el último también falla cerrado por conflicto SQL. No hay reintentos automáticos.

Otros resultados POST: 429 `RATE_LIMITED`; 409 `UNAVAILABLE` o `ALREADY_LINKED`,
siempre bajo `{data:{status}}`. Errores usan `{error:{code,message}}`: 400
`VALIDATION_ERROR`, 401 `UNAUTHENTICATED`, 403 `ACCOUNT_NOT_ELIGIBLE`, 500
`INTERNAL_ERROR`. Un fallo de creación con resultado incierto devuelve 503
`CHALLENGE_OUTCOME_UNKNOWN`: consultar estado y reiniciar como arriba; nunca se
asume que la escritura no ocurrió. Un 42501 técnico distinto del rechazo fijo de
elegibilidad no se presenta como denegación de cuenta. No se exponen errores SQL.

Los límites y TTL son los de 0043: diez minutos, tres creaciones/quince minutos,
sesenta segundos entre creaciones y cinco intentos por desafío. El backend no
envía mensajes, no modifica `external_identifier`, no expone revocación y no activa
el procesamiento de `VINCULAR` en WhatsApp durante este incremento.

### Elegibilidad financiera (0042, transición aditiva)

Las rutas que resuelven contexto financiero autenticado requieren correo actual
presente y confirmado. Devuelven `403 ACCOUNT_NOT_ELIGIBLE` con mensaje sanitizado
cuando la cuenta no es elegible; la identidad y los flags no se aceptan del cliente.
Las escrituras vuelven a validar Auth, usuario interno y membership ACTIVE en SQL.
El rechazo transaccional identificado por SQLSTATE 42501 y DETAIL
HOUSEMATE_FINANCIAL_ELIGIBILITY_V1 se traduce también a 403 ACCOUNT_NOT_ELIGIBLE
para gastos, ingresos y confirmación Agent Web. Un error de permisos sin esa
señal sigue siendo técnico (500); el DETAIL nunca se proyecta al cliente.
`POST /api/receipts/analyze` usa el hogar/actor autenticados y conversación
`web:<householdId>:<memberId>`, sin fallback a variables MVP. Los recibos previos
de la conversación configurada no se reasignan automáticamente.
El análisis de recibos no crea movimientos: la creación o confirmación posterior
usa las entradas financieras protegidas. La retirada de permisos históricos se
documenta en security.md y requiere un corte posterior.

---

# 1. Propósito

Este documento define los contratos HTTP del backend de HouseMate AI para el MVP.

La API expone únicamente las operaciones necesarias para:

- gastos;
- ingresos;
- categorías;
- reglas de reparto;
- consultas financieras;
- dashboard;
- integración con el agente;
- recepción de eventos de WhatsApp.

La API no expone directamente operaciones sobre tablas ni permite consultas SQL arbitrarias.

## 2.5 Estado de implementación

Los siguientes endpoints del contrato ya están implementados en el repositorio y validados mediante sus harnesses funcionales:

- `GET /api/categories`
- `GET /api/categories/hierarchical`
- `POST /api/agent`
- `GET /api/expenses`
- `GET /api/expenses/{id}`
- `POST /api/expenses`
- `PATCH /api/expenses/{id}`
- `DELETE /api/expenses/{id}`
- `GET /api/incomes`
- `POST /api/incomes`
- `PATCH /api/incomes/{id}`
- `DELETE /api/incomes/{id}`
- `GET /api/sharing-rules`
- `GET /api/balance`
- `GET /api/household-members`
- `GET /api/dashboard/summary`

Los demás endpoints descritos en este contrato son objetivos del MVP y permanecen pendientes de implementación HTTP hasta que exista un Route Handler correspondiente.

La autenticación Web se migra gradualmente. El CRUD de gastos e ingresos y las
rutas `GET /api/balance`, `GET /api/household-members`, `GET /api/sharing-rules`
y `GET /api/dashboard/summary` requieren sesión Supabase y contexto autenticado.
Los endpoints aún no migrados conservan el contexto de usuario/hogar configurado
del MVP.

---

# 2. Convenciones generales

## 2.1 Base URL

Durante desarrollo:

```text
/api
```

En producción, la URL concreta dependerá del proveedor de despliegue.

## 2.2 Formato

Las solicitudes y respuestas utilizarán JSON salvo en endpoints destinados específicamente a archivos.

Content-Type: application/json

## 2.3 Identificadores

Los recursos utilizarán identificadores únicos.

Ejemplo:

{
"id": "uuid"
}

El frontend y el agente no deberán depender de identificadores autoincrementales internos.

## 2.4 Fechas

Las fechas y timestamps deberán utilizar formatos estándar.

Ejemplo:

2026-08-07

para fechas de gasto y:

2026-08-07T15:30:00Z

para timestamps.

# 3. Contexto del usuario

Los endpoints Web todavía no migrados trabajan con un contexto de usuario
determinado por la configuración de la aplicación. El CRUD de gastos e ingresos,
`GET /api/balance`, `GET /api/household-members`, `GET /api/sharing-rules` y
`GET /api/dashboard/summary` requieren sesión autenticada de Supabase y derivan
el hogar mediante `AuthenticatedContext`. Para el CRUD financiero, las RPC Web
derivan además el actor con `auth.uid()` en PostgreSQL.

Para WhatsApp, el backend asocia el identificador externo del remitente con el
usuario, obtiene sus memberships activas y carga la selección persistente de
hogar del canal antes de invocar el agente.

Conceptualmente:

WhatsApp sender
↓
Usuario vinculado por `external_identifier`
↓
Memberships `ACTIVE` y selección de WhatsApp
↓
Operación

En la aplicación Web/PWA, los endpoints no migrados utilizan el contexto
configurado para el MVP. El CRUD de Expense e Income, Balance, Household Members,
Sharing Rules y Dashboard Summary utilizan contexto autenticado y no aceptan un
hogar seleccionado por el cliente.

El cliente no deberá enviar libremente un user_id para modificar el contexto de una operación.

El backend será responsable de determinar el contexto utilizado para ejecutar cada operación.

# 4. Contexto del hogar

Las operaciones financieras se ejecutarán dentro del contexto de un hogar.

Los endpoints Web todavía no migrados utilizan el único hogar configurado del
MVP. Los endpoints migrados `GET /api/balance`, `GET /api/household-members`,
`GET /api/sharing-rules` y `GET /api/dashboard/summary` derivan el hogar desde
`AuthenticatedContext` y no utilizan ese valor configurado.

WhatsApp mantiene una selección persistente separada por usuario. Antes de
ejecutar el agente, el backend valida la membership `ACTIVE`; con varios hogares
activos y sin una selección vigente solicita una elección mediante un menú de
30 minutos. Web mantiene su mecanismo de contexto actual.

El backend deberá validar que:

el contexto del usuario sea válido;
el hogar corresponda al contexto actual;
los recursos utilizados pertenezcan al mismo hogar;
los miembros utilizados en una operación pertenezcan al hogar correspondiente.

Para usuarios autenticados con múltiples memberships activas, la API permite
seleccionar un hogar mediante `POST /api/auth/household-selection` con
`{ "householdId": "..." }`. La ruta resuelve al usuario de aplicación desde la
sesión Auth y acepta el hogar solo si ese usuario tiene allí una membership
`ACTIVE`; el identificador enviado por el cliente no es autoridad por sí solo.
Una selección válida se guarda por 30 días en la cookie HttpOnly
`housemate_selected_household`, no en la tabla de memberships. El `DELETE` de la
misma ruta, también autenticado, limpia esa cookie.

`GET /api/auth/households` devuelve los hogares con membership activa e indica
`selected` cuando su identificador coincide con la cookie. Cada hogar incluye además `memberId`, el identificador de la membresía activa del usuario autenticado, para seleccionar el pagador inicial del formulario. El resolver usa la
selección solo si hay más de una membership activa y la cookie corresponde a
una de ellas; con una sola membership usa esa directamente. Una cookie ausente,
obsoleta o que no corresponda a una membership activa no satisface la selección
y, ante varias memberships, el resolver rechaza el contexto con
`HOUSEHOLD_SELECTION_REQUIRED`, que las rutas que usan este contrato traducen a
`409`. La interfaz Web invoca esta ruta; esto
documenta el comportamiento presente en el código, no una verificación de
despliegue o ejecución en un entorno remoto.

La selección no introduce administración avanzada de memberships ni modelos de
permisos avanzados.

# 5. Respuestas

Las respuestas exitosas deberán devolver información estructurada.

Ejemplo:

{
"data": {
"id": "expense-id",
"totalAmount": 185000
}
}

Los errores utilizarán una estructura consistente:

{
"error": {
"code": "VALIDATION_ERROR",
"message": "The expense amount must be greater than zero."
}
}

Los mensajes de error destinados al usuario deberán ser claros y no deberán exponer detalles internos de infraestructura.

# 6. Códigos HTTP

La API utilizará códigos HTTP convencionales.

| Código | Uso                             |
| ------ | ------------------------------- |
| 200    | Operación exitosa               |
| 201    | Recurso creado                  |
| 204    | Operación exitosa sin contenido |
| 400    | Solicitud inválida              |
| 404    | Recurso no encontrado           |
| 409    | Conflicto / duplicado           |
| 422    | Error de validación             |
| 500    | Error interno                   |

La autenticación Web se migra gradualmente. El CRUD de Expense e Income y las
rutas autenticadas pueden responder `401 UNAUTHENTICATED` o `403` según la sesión
y el contexto. `GET /api/household-members` y `GET /api/sharing-rules` siguen el
mismo mapping autenticado, incluyendo `409 HOUSEHOLD_SELECTION_REQUIRED`. Los
endpoints aún basados en el contexto MVP conservan su comportamiento actual.

# 7. Expenses

## 7.1 Crear gasto

POST /api/expenses

Request (`application/json`):

{
"merchant": "D1",
"description": "Compra de mercado",
"totalAmount": 185000,
"expenseDate": "2026-08-07",
"paidByMemberId": "member-id",
"categoryId": "category-id",
"receiptId": "receipt-id",
"items": [
{
"name": "Arroz",
"quantity": 2,
"unitPrice": 5000,
"totalPrice": 10000,
"categoryId": "category-food"
}
],
"splits": [
{
"memberId": "member-1",
"percentage": 50
},
{
"memberId": "member-2",
"percentage": 50
}
]
}

Campos obligatorios:

- `totalAmount`: número mayor que cero;
- `expenseDate`: fecha `YYYY-MM-DD` válida;
- `paidByMemberId`: identificador del integrante que pagó;
- `splits`: arreglo no vacío cuya suma de porcentajes sea 100%.

Campos opcionales:

- `merchant`: string o `null`; puede omitirse o enviarse explícitamente como `null`, y en ambos casos se persiste y devuelve como `null`;
- `description`: string;
- `categoryId`: string o `null`;
- `receiptId`: string;
- `items`: arreglo; si se omite, el gasto no tendrá items.

Cada item requiere `name` y `totalPrice`. `quantity`, `unitPrice` y `categoryId` son opcionales. `totalPrice` deberá ser mayor que cero. La suma de `items[].totalPrice` no podrá superar `totalAmount`; si la supera, se rechazará la solicitud completa con `422 VALIDATION_ERROR`. No se aplicarán recortes ni prorrateos automáticos.

El `categoryId` de nivel superior corresponde a `Expense.category_id` y representa la categoría general del gasto. Cada `items[].categoryId` corresponde a `ExpenseItem.category_id` y representa la categoría específica del item. Ambos niveles pueden coexistir.

En los items, `totalPrice` corresponde a `ExpenseItem.total_amount`. Se conserva `totalPrice` como nombre del contrato HTTP existente y `total_amount` como convención del modelo persistente.

El backend resolverá un `AuthenticatedContext` para esta operación. `context.householdId` determina el household y `context.memberId` determina `createdBy`; el cliente no podrá utilizar estos valores ni `createdBy` para cambiar libremente el autor o el household del registro. `paidByMemberId` continúa representando el miembro pagador enviado por el cliente y se valida dentro del household autenticado. `source` se asigna siempre como `WEB` en el servidor.

`merchant` es opcional de extremo a extremo. Su ausencia se representa como `null`, nunca mediante una cadena vacía ni un nombre artificial.

La correspondencia con el modelo de datos será:

```text
createdBy       ↔ Expense.created_by
paidByMemberId ↔ Expense.paid_by
categoryId      ↔ Expense.category_id
totalAmount     ↔ Expense.total_amount
expenseDate     ↔ Expense.expense_date
items           ↔ ExpenseItem[]
items[].totalPrice ↔ ExpenseItem.total_amount
splits          ↔ ExpenseDistribution[]
```

`createdBy` identifica al miembro que registró el gasto y `paidByMemberId` al miembro que realizó el pago. Pueden ser diferentes.

`currency` no será un campo de entrada del MVP. El backend asignará `COP` desde la configuración fija y lo persistirá en `Expense.currency`.

`receiptId` será opcional. Cuando exista, el backend validará que el receipt `PROCESSED` pertenezca al contexto y lo asociará al gasto creado.

El cliente no podrá enviar `id`, `householdId`, `createdBy`, `status`, `source`, `createdAt` ni `updatedAt`. El backend resolverá `household_id`, `created_by` y `source` desde el contexto controlado, creará el Expense directamente como `CONFIRMED` y generará las filas de `ExpenseDistribution` a partir de `splits`.

Los montos de las distribuciones se calcularán en centavos mediante restos mayores: parte entera inferior de cada asignación exacta, centavos residuales por parte fraccionaria descendente y desempate por `memberId` ascendente. Los porcentajes deberán sumar exactamente `100.00` y los montos resultantes deberán sumar exactamente `totalAmount`. No se utilizarán resultados financieros definitivos basados en punto flotante.

La persistencia de Expense, items y distribuciones será una única operación atómica mediante la RPC PostgreSQL específica `public.fn_create_expense`. El repository realizará una sola llamada RPC; no ejecutará inserts PostgREST independientes.

La creación requiere una sesión autenticada (`401 UNAUTHENTICATED`). Una identidad sin usuario de aplicación o sin membership activa produce `403`; si el usuario debe seleccionar un household, produce `409 HOUSEHOLD_SELECTION_REQUIRED`. Los errores técnicos se devuelven como `500 INTERNAL_ERROR` sanitizado.

Response:

{
"data": {
"id": "expense-id",
"createdBy": "member-created-by",
"paidByMemberId": "member-id",
"merchant": "D1",
"totalAmount": 185000,
"expenseDate": "2026-08-07",
"status": "CONFIRMED",
"category": {
"id": "category-id",
"name": "Alimentación"
},
"items": [],
"splits": [
{
"memberId": "member-1",
"percentage": 50,
"amount": 92500
},
{
"memberId": "member-2",
"percentage": 50,
"amount": 92500
}
]
}
}

El backend deberá:

validar los datos recibidos;
resolver y validar que el miembro que registra el gasto pertenezca al hogar;
validar que el pagador pertenezca al hogar;
validar que las categorías existan;
validar que los miembros del reparto pertenezcan al hogar;
validar los porcentajes;
validar que la suma de los totales de items no supere `totalAmount`;
ejecutar los cálculos correspondientes;
persistir el gasto.

El endpoint no realizará directamente lógica de interpretación de lenguaje natural.

Si la RPC confirma la creación pero la hidratación posterior no puede completarse, el endpoint responde `202` con:

```json
{
  "error": {
    "code": "CREATED_NOT_HYDRATED",
    "message": "El Expense fue creado pero no pudo cargarse.",
    "expenseId": "expense-id"
  }
}
```

Esta respuesta confirma que el Expense existe; `expenseId` es el único identificador expuesto y no se incluyen detalles internos de persistencia.

## 7.2 Listar gastos

GET /api/expenses

El household se obtiene exclusivamente desde `AuthenticatedContext`, resuelto
a partir de la sesión de Supabase Auth. El endpoint no acepta `householdId` ni
otro identificador de contexto desde la solicitud. `POST /api/expenses`
continúa temporalmente utilizando el contexto MVP durante la migración gradual.

Filtros opcionales:

from
to
categoryId
memberId
merchant
minAmount
maxAmount

search (busca en comercio, descripción, nombre de microcategoría y nombre de macrocategoría)

Ejemplo:

GET /api/expenses?from=2026-08-01&to=2026-08-07&categoryId=food

Response:

{
"data": [
{
"id": "expense-id",
"merchant": "D1",
"description": "Compra de mercado",
"totalAmount": 185000,
"expenseDate": "2026-08-07",
"category": {
"id": "food",
"name": "Supermercado",
"parentId": "food-macro",
"parentName": "Alimentación"
},
"paidBy": {
"memberId": "member-id",
"name": "Felipe"
},
"distributions": [
{
"memberId": "member-id",
"memberName": "Felipe",
"percentage": 100,
"amount": 185000
}
}
}
]
}

Los resultados deberán corresponder únicamente a gastos `CONFIRMED` del hogar asociado al contexto actual. `CANCELLED` no aparecerá en este listado financiero.

`paidBy` y `distributions` se enriquecen únicamente para los gastos de la página solicitada. `totalCount` y `totalAmount` representan todos los gastos que cumplen los filtros aplicados.

`memberId` filtra los gastos en los que el integrante participa mediante `ExpenseDistribution.household_member_id`. No filtra por creador ni por pagador. Esta misma semántica será utilizada por `get_expenses` y el servicio de gastos.

## 7.3 Obtener gasto

GET /api/expenses/{id}

El household utilizado para resolver el recurso proviene exclusivamente del
`AuthenticatedContext` asociado a la sesión de Supabase Auth. El endpoint no
acepta `householdId` ni otro identificador de contexto desde la solicitud. Los
gastos inexistentes o pertenecientes a otro household mantienen la respuesta
`404`.

Response:

{
"data": {
"id": "expense-id",
"createdBy": "member-created-by",
"paidByMemberId": "member-id",
"merchant": "D1",
"description": "Compra de mercado",
"totalAmount": 185000,
"expenseDate": "2026-08-07",
"status": "CONFIRMED",
"category": {
"id": "food",
"name": "Alimentación"
},
"items": [
{
"name": "Arroz",
"totalPrice": 10000,
"category": {
"id": "food",
"name": "Alimentación"
}
}
],
"splits": []
}
}

El backend deberá verificar que el gasto pertenezca al hogar correspondiente. Este endpoint de detalle podrá devolver `CONFIRMED` o `CANCELLED` para permitir revisión e idempotencia administrativa; el estado se incluirá en `data.status`.

## 7.4 Actualizar gasto

PATCH /api/expenses/{id}

El household utilizado para resolver y actualizar el Expense proviene exclusivamente del `AuthenticatedContext` (`context.householdId`). Este endpoint no utiliza el contexto MVP ni persiste un actor de actualización; `paidByMemberId` continúa siendo el payer indicado en el payload y se valida dentro del household autenticado.

Solo podrán actualizarse gastos `CONFIRMED` pertenecientes al hogar actual. Un gasto `CANCELLED` no podrá modificarse.

Request parcial:

```json
{
  "merchant": "D1",
  "description": "Compra de mercado y productos para el hogar",
  "totalAmount": 200000,
  "expenseDate": "2026-08-07",
  "paidByMemberId": "member-id",
  "categoryId": "food",
  "items": [
    {
      "name": "Arroz",
      "quantity": 2,
      "unitPrice": 5000,
      "totalPrice": 10000,
      "categoryId": "food"
    }
  ],
  "splits": [
    {
      "memberId": "member-1",
      "percentage": 50
    },
    {
      "memberId": "member-2",
      "percentage": 50
    }
  ]
}
```

Todos los campos son opcionales, pero deberá enviarse al menos uno. `merchant`, `categoryId` y `description` podrán enviarse como `null` para retirar su valor. `items`, cuando se proporcione, reemplazará completamente los `ExpenseItem` existentes. `splits`, cuando se proporcione, reemplazará completamente las filas `ExpenseDistribution` y el backend recalculará sus montos mediante la misma regla de restos mayores definida para POST.

Si cambia `totalAmount`, también deberá enviarse `splits` para recalcular la distribución. Si `items` no se envía, los existentes se conservarán y su suma se validará contra el nuevo total. Si se envía, `SUM(items[].totalPrice) <= totalAmount`; una infracción rechazará toda la operación con `422 VALIDATION_ERROR`.

`paidByMemberId` podrá cambiar el pagador, pero no modificará automáticamente la distribución. Todos los miembros y categorías enviados deberán pertenecer o estar disponibles en el contexto actual.

Son inmutables y no se aceptarán en el request: `id`, `householdId`, `createdBy`, `receiptId`, `currency`, `status`, `source`, `createdAt` y `updatedAt`. Las correspondencias camelCase ↔ modelo serán las mismas definidas para POST.

Response `200`:

```json
{
  "data": {
    "id": "expense-id",
    "createdBy": "member-created-by",
    "paidByMemberId": "member-id",
    "merchant": "D1",
    "description": "Compra de mercado y productos para el hogar",
    "totalAmount": 200000,
    "expenseDate": "2026-08-07",
    "category": {
      "id": "food",
      "name": "Alimentación"
    },
    "status": "CONFIRMED",
    "items": [],
    "splits": []
  }
}
```

Si PostgreSQL confirma la actualización y devuelve el UUID, pero la lectura posterior del agregado falla o devuelve `null`, el backend devolverá el error sanitizado `UPDATED_NOT_HYDRATED` junto con `expenseId`. Este error significa que la actualización fue confirmada y no deberá presentarse ni reintentarse como si la escritura hubiera fallado.

## 7.5 Eliminar gasto

DELETE /api/expenses/{id}

El household se obtiene exclusivamente desde `AuthenticatedContext` (`context.householdId`). DELETE no utiliza el contexto MVP ni persiste actor, `deletedBy` o `updatedBy`. Requiere autenticación y aplica `401 UNAUTHENTICATED`, `403` para identidad sin usuario de aplicación o membership activa y `409 HOUSEHOLD_SELECTION_REQUIRED`; los errores técnicos responden como `500 INTERNAL_ERROR` sanitizado.

La eliminación deberá requerir una confirmación previa cuando la operación sea ejecutada mediante el agente.

Si el gasto está `PENDING`, el backend podrá eliminarlo físicamente. Si está `CONFIRMED`, cambiará su estado a `CANCELLED`. Si ya está `CANCELLED`, la operación será idempotente. Solo los gastos `CONFIRMED` participarán en balances, dashboard y consultas financieras. El flujo actual no crea Expense `PENDING`; esa rama queda reservada y no es un caso obligatorio del MVP.

El caso de uso interno tendrá el contrato:

```text
deleteExpense(context, expenseId): Promise<ExpenseDeleteResult>
```

`ExpenseDeleteResult` contiene el mismo `id` solicitado y uno de estos resultados: `DELETED`, `CANCELLED` o `ALREADY_CANCELLED`. La decisión se ejecuta dentro de `public.fn_delete_expense` bajo bloqueo por Expense y hogar. Un recurso inexistente y uno perteneciente a otro hogar producen `NOT_FOUND` sin revelar información adicional. Un Expense `PENDING` con Receipt asociado no se elimina: la FK `RESTRICT` rechaza atómicamente la operación y el backend responde con un error de validación sanitizado.

Response:

204 No Content

# 8. Incomes

## 8.1 Crear ingreso

POST /api/incomes

El endpoint requiere una sesión autenticada y resuelve el contexto mediante
`AuthenticatedContext`. `household_id` se deriva de `context.householdId` y
`created_by` de `context.memberId`; el `memberId` del request continúa siendo
el miembro objetivo del ingreso. El cliente no puede proporcionar
`householdId` ni `createdBy`. Durante la migración gradual, este endpoint ya no
utiliza el contexto MVP.

Request:

```json
{
  "memberId": "member-id",
  "amount": 1500000,
  "incomeDate": "2026-08-08",
  "description": "Pago de honorarios",
  "categoryId": "category-id"
}
```

`categoryId` será opcional. El backend resolverá `createdBy` desde el contexto controlado; el cliente no podrá proporcionarlo libremente para cambiar el autor del registro.

Correspondencia con el modelo:

```text
createdBy  ↔ Income.created_by
memberId   ↔ Income.member_id
incomeDate ↔ Income.income_date
categoryId ↔ Income.category_id
```

Response:

```json
{
  "data": {
    "id": "income-id",
    "createdBy": "member-created-by",
    "memberId": "member-id",
    "amount": 1500000,
    "incomeDate": "2026-08-08",
    "description": "Pago de honorarios",
    "categoryId": "category-id"
  }
}
```

El backend validará que `memberId`, `amount`, `incomeDate` y `description` estén presentes; que `amount` sea mayor que cero; que la fecha sea válida; que los integrantes pertenezcan al hogar; y que la categoría esté disponible en el catálogo del contexto configurado cuando se proporcione.

La respuesta exitosa utiliza `201 Created` y expone únicamente `id`, `createdBy`, `memberId`, `amount`, `incomeDate`, `description` y `categoryId`. `categoryId` es `string | null`; no se hidrata una categoría y no se exponen `householdId`, `createdAt` ni `updatedAt`.

## 8.2 Consultar ingresos

GET /api/incomes

El household se obtiene exclusivamente desde `AuthenticatedContext`, resuelto
a partir de la sesión de Supabase Auth. El endpoint no acepta `householdId`,
`userId` ni `memberId` como contexto autoritativo desde la solicitud; `memberId`
continúa siendo únicamente un filtro de la colección.

Filtros opcionales:

```text
from
to
memberId
categoryId
macroId
search
minAmount
maxAmount
page
pageSize
sortBy
sortOrder
```

`categoryId` representa una categoría `MICRO` de tipo `INCOME` y `macroId`
representa su categoría padre `MACRO`. Ambos filtros respetan únicamente
categorías activas con una relación jerárquica válida del mismo tipo de
movimiento. `search` realiza una búsqueda textual parcial y
case-insensitive sobre `description`, el nombre de la categoría `MICRO` y el
nombre de su categoría padre `MACRO`. `search` no sustituye a `categoryId` ni
`macroId`; los filtros específicos y el resto de filtros de la colección se
combinan mediante `AND`.

`page` es un entero mayor o igual que 1 y `pageSize` admite únicamente `25`,
`50` o `100`. Si se omiten, sus valores predeterminados son `1` y `25`.
`minAmount` y `maxAmount`, cuando se proporcionan, son números finitos no
negativos; ambos límites son inclusivos y `minAmount` no puede ser mayor que
`maxAmount`.
`sortBy` admite únicamente `incomeDate`, `amount` o `description`, y
`sortOrder` únicamente `asc` o `desc`. La respuesta utiliza un orden
secundario por `created_at` y un desempate determinista por `id`.

Response:

```json
{
  "data": [
    {
      "id": "income-id",
      "createdBy": "member-created-by",
      "memberId": "member-id",
      "amount": 1500000,
      "incomeDate": "2026-08-08",
      "description": "Pago de honorarios",
      "categoryId": null
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 25,
    "total": 1,
    "totalPages": 1
  },
  "summary": {
    "totalIncome": 1500000
  }
}
```

El backend realizará la suma sobre todo el conjunto que cumple los filtros,
no únicamente sobre la página solicitada, y devolverá exclusivamente ingresos
del hogar asociado al contexto actual. `data` contiene únicamente los registros
de la página solicitada. `pagination.total` representa el total filtrado y
`pagination.totalPages` el número de páginas resultante.

Cada elemento de `data` expone únicamente `id`, `createdBy`, `memberId`, `amount`, `incomeDate`, `description` y `categoryId`. `categoryId` es `string | null`; este listado no hidrata un objeto de categoría. `householdId`, `createdAt` y `updatedAt` no forman parte del contrato público. `amount` y `summary.totalIncome` se serializan como números JSON.

## 8.3 Actualizar ingreso

PATCH /api/incomes/{id}

Podrá modificar `memberId`, `amount`, `incomeDate`, `description` y `categoryId`. No podrá modificar `id`, `household_id` ni `created_by`.

Request parcial, con al menos un campo:

```json
{
  "memberId": "member-id",
  "amount": 1700000,
  "incomeDate": "2026-08-08",
  "description": "Pago de honorarios corregido",
  "categoryId": null
}
```

Response `200`:

```json
{
  "data": {
    "id": "income-id",
    "createdBy": "member-id",
    "memberId": "member-id",
    "amount": 1500000,
    "incomeDate": "2026-08-08",
    "description": "Pago de honorarios",
    "categoryId": "category-id"
  }
}
```

El DTO público contiene únicamente `id`, `createdBy`, `memberId`, `amount`, `incomeDate`, `description` y `categoryId`. `categoryId` es `string | null`; no se hidrata una categoría. `amount` se serializa como número JSON y ningún `bigint` atraviesa la frontera HTTP. `householdId`, `createdAt` y `updatedAt` son campos internos y no se exponen. La Route proyecta explícitamente este DTO.

El backend validará nuevamente el monto, la fecha, la categoría opcional, la pertenencia del integrante y que el ingreso pertenezca al hogar actual. La operación actualizará `updated_at`.

El household utilizado para actualizar el ingreso proviene exclusivamente del
`AuthenticatedContext` asociado a la sesión de Supabase Auth. El endpoint no
acepta `householdId` ni otro identificador de contexto desde la solicitud.
Cuando la sesión, el usuario de aplicación o la membership no son válidos,
responde respectivamente con `401`, `403` o `409` según el estado de contexto.

## 8.4 Eliminar ingreso

DELETE /api/incomes/{id}

El household se obtiene exclusivamente del `AuthenticatedContext` asociado a
la sesión de Supabase Auth; el cliente no puede seleccionar el household. La
operación mantiene el aislamiento mediante `income.id + household_id`.
Una eliminación exitosa responde `204`. La ausencia de sesión responde `401`,
los estados inválidos de usuario o membership responden `403`, y la selección
de household requerida responde `409`. Un income inexistente o perteneciente
a otro household responde `404`.

El backend validará que el ingreso pertenezca al hogar y contexto actual. La eliminación será física y devolverá:

```text
204 No Content
```

Si el ingreso está referenciado por una `PendingProposal` completada, la
eliminación seguirá siendo física. La propuesta conservará su `income_id`
como referencia histórica, sin una FK viva hacia `tb_incomes`, y no se
modificará.

Cuando se ejecute mediante el agente, requerirá confirmación explícita. No se implementará soft delete, historial ni recuperación.

### 8.4 Consultar un ingreso colectivo

`GET /api/incomes/{id}` consulta el movimiento vigente del hogar seleccionado
y autorizado mediante la sesión. No admite parámetros de consulta. La
respuesta 200 usa `{ data: Income }` con la proyección pública de las demás
operaciones de ingresos y `Cache-Control: private, no-store`. Un UUID inválido
recibe 422 y un parámetro de consulta recibe 400. Los ingresos inexistentes y
los de otro hogar responden del mismo modo con 404 `NOT_FOUND`. Los errores de
sesión y selección conservan los códigos del contexto autenticado.

# 9. Categories

## 9.1 Obtener categorías

GET /api/categories

Response:

{
"data": [
{
"id": "food",
"name": "Alimentación"
},
{
"id": "cleaning",
"name": "Aseo"
},
{
"id": "pets",
"name": "Mascotas"
}
]
}

## 9.2 Obtener categorías jerárquicas para la UI

GET /api/categories/hierarchical?movementType=EXPENSE

El endpoint jerárquico es una lectura opt-in para consumidores que necesitan
presentar la relación `MACRO → MICRO`. Requiere exactamente un
`movementType` válido (`EXPENSE` o `INCOME`) y conserva el catálogo global de
categorías; no resuelve un hogar.

La respuesta contiene únicamente micros activas con un padre macro válido del
mismo tipo de movimiento:

```json
{
  "data": [
    {
      "id": "category-micro",
      "name": "Supermercado",
      "movementType": "EXPENSE",
      "level": "MICRO",
      "parentId": "category-macro",
      "isActive": true,
      "macroId": "category-macro",
      "macroName": "Alimentación",
      "path": "Alimentación → Supermercado"
    }
  ]
}
```

`GET /api/categories` mantiene su contrato plano y no se modifica.

# 10. Sharing Rules

## 10.1 Obtener reglas de reparto

GET /api/sharing-rules

Response:

{
"data": [
{
"id": "rule-1",
"name": "50/50",
"type": "PERCENTAGE",
"splits": [
{
"memberId": "member-1",
"percentage": 50
},
{
"memberId": "member-2",
"percentage": 50
}
]
}
]
}

El hogar se deriva exclusivamente desde `AuthenticatedContext`, resuelto a
partir de la sesión de Supabase Auth. El endpoint no acepta `householdId`,
`memberId` ni otro contexto desde query, body, headers o cookies del cliente.

Errores de contexto y proveedor:

- `401 UNAUTHENTICATED` cuando no existe una sesión válida.
- `403 APPLICATION_USER_NOT_FOUND` cuando la identidad Auth no está vinculada
  a un usuario de la aplicación.
- `403 NO_ACTIVE_MEMBERSHIP` cuando el usuario de la aplicación no tiene una
  membership activa.
- `409 HOUSEHOLD_SELECTION_REQUIRED` cuando la identidad tiene más de una
  membership activa y no hay una selección que corresponda a una de ellas.
- `500 INTERNAL_ERROR` para errores técnicos, de persistencia o del proveedor,
  siempre con mensaje sanitizado.

# 11. Balance

## 11.1 Obtener balance

GET /api/balance

Response:

{
"data": {
"members": [
{
"memberId": "member-1",
"paid": 100000,
"share": 50000,
"balance": 50000
},
{
"memberId": "member-2",
"paid": 0,
"share": 50000,
"balance": -50000
}
]
}
}

Los balances deberán ser calculados por el backend a partir de los gastos confirmados. El valor `paid` de cada miembro se determinará mediante `Expense.paid_by`, correspondiente a `paidByMemberId`, y no mediante `Expense.created_by`.

No deberán almacenarse como valores financieros independientes.

Los ingresos no serán consultados ni incluidos por `GET /api/balance`. Este endpoint representa exclusivamente la compensación derivada de gastos compartidos y sus distribuciones.

`GET /api/balance` requiere una sesión autenticada. El backend resuelve
`AuthenticatedContext` mediante Supabase Auth, `tb_users.auth_user_id` y
`tb_household_members`, y utiliza únicamente `AuthenticatedContext.householdId`
para consultar el balance. No acepta `householdId`, `memberId` ni `userId` desde
query string, body, headers o cookies arbitrarias. Una sesión ausente o inválida
devuelve `401 UNAUTHENTICATED`; una identidad sin usuario de aplicación o sin
membership devuelve `403`; múltiples memberships activas sin una selección
válida devuelven `409 HOUSEHOLD_SELECTION_REQUIRED`. Los errores técnicos se
responden como `500 INTERNAL_ERROR` sin detalles internos. Los demás endpoints
Web permanecen en migración gradual y pueden continuar usando el contexto MVP.

`GET /api/household-members` también requiere una sesión autenticada y utiliza
únicamente `AuthenticatedContext.householdId` para listar los integrantes del
hogar autenticado. Conserva el DTO `{ "data": [...] }`; no acepta IDs de
contexto desde el cliente y utiliza el mismo mapping de errores de autenticación
y persistencia descrito para Balance.

`GET /api/sharing-rules` y `GET /api/dashboard/summary` también requieren una
sesión autenticada. Ambos utilizan únicamente `AuthenticatedContext.householdId`
y no aceptan un household proporcionado por el cliente. Dashboard conserva los
filtros `from` y `to`, el DTO existente y el siguiente mapping HTTP: sesión
ausente o inválida `401 UNAUTHENTICATED`; identidad sin usuario de aplicación o
sin membership `403`; múltiples memberships activas sin selección válida `409
HOUSEHOLD_SELECTION_REQUIRED`; errores técnicos `500 INTERNAL_ERROR` con mensaje
sanitizado.

# 12. Dashboard

## 12.1 Obtener resumen

GET /api/dashboard/summary

Filtros opcionales:

from
to

Response:

{
"data": {
"totalIncome": 1500000,
"totalSpent": 850000,
"netAmount": 650000,
"expenseCount": 12,
"memberIncome": [
{
"memberId": "member-1",
"amount": 1500000
}
],
"byCategory": [
{
"categoryId": "food",
"categoryName": "Alimentación",
"amount": 450000
}
]
}
}

Los indicadores deberán calcularse a partir de los datos financieros almacenados.

`totalIncome` se calculará como `SUM(Income.amount)`. `totalSpent` utilizará los gastos confirmados y `netAmount` será `totalIncome - totalSpent`. `memberIncome` se calculará agrupando por `Income.member_id` y contendrá una fila por integrante con ingresos en el período.

Estos agregados serán calculados por el backend y no se almacenarán como valores derivados.

Para `byCategory`, cada item categorizado aportará su total a la categoría del item. La parte restante de `Expense.total_amount` se atribuirá a la categoría general del gasto cuando exista; de lo contrario quedará sin categorizar. La suma atribuida a categorías para un gasto nunca podrá superar `Expense.total_amount`.

`byCategory` representa exclusivamente gasto confirmado por categoría. No incluye `Income.category_id` ni combina ingresos con gastos. Los ingresos se reflejan en `totalIncome`, `netAmount` y, cuando se solicite por integrante, en `memberIncome`.

# 13. Receipts

## 13.1 Analizar factura

POST /api/receipts/analyze

Para un análisis nuevo, el endpoint recibirá una imagen de factura como multipart, la almacenará en Storage, resolverá `householdId` y `conversationKey` desde el contexto controlado, creará un `Receipt` con `household_id` y `conversation_key` asignados y `expense_id = NULL`, y solicitará su análisis. El cliente no podrá proporcionar libremente esos valores.

El campo multipart se denomina `file`. En el MVP HTTP, tanto `householdId`
como `conversationKey` provienen exclusivamente de configuración server-side;
no se aceptan como query, header, cookie, path ni body.

Si esa conversación ya tiene un receipt activo (`PENDING` o `FAILED`, sin Expense), el endpoint devolverá `409 ACTIVE_RECEIPT_EXISTS`, conservará el receipt anterior y no almacenará una segunda imagen.

Para reintentar un análisis técnicamente fallido, el mismo endpoint aceptará un request JSON con `{ "receiptId": "receipt-id" }`, sin una nueva imagen. Solo podrá reutilizarse un receipt `FAILED` del hogar actual; el backend reutilizará su `storagePath`, cambiará su estado a `PENDING` e invocará nuevamente el servicio de análisis.

Para completar una extracción incompleta, aceptará `{ "receiptId": "receipt-id", "clarifications": { ... } }` sobre un receipt `PENDING` del hogar y conversación actuales. `clarifications` solo podrá contener `merchant`, `date`, `totalAmount` e `items` con la misma forma de la respuesta de análisis. El backend combinará esos valores con `analysis_payload`, volverá a validar la extracción y devolverá el mismo `receiptId`; no creará todavía el Expense.

El resultado será una propuesta estructurada.

Ejemplo:

{
"data": {
"receiptId": "receipt-id",
"storagePath": "receipts/receipt-id.jpg",
"processingStatus": "PROCESSED",
"merchant": "D1",
"date": "2026-08-07",
"totalAmount": 185000,
"items": [
{
"name": "Arroz",
"quantity": 2,
"unitPrice": 5000,
"totalPrice": 10000
}
]
}
}

El análisis no implica automáticamente la creación de un gasto.

La creación de Expense deberá realizarse mediante `POST /api/expenses` después de la validación y confirmación necesarias, enviando el `receiptId` devuelto. El backend asociará entonces `Receipt.expense_id` al gasto creado.

Antes de asociar, el backend validará que `Receipt.household_id` coincida con el hogar actual y con `Expense.household_id`, que `expense_id` continúe en `NULL` y que el estado sea `PROCESSED`.

Si el usuario cancela la propuesta, el backend eliminará el registro `Receipt` y el archivo indicado por `storagePath`. Una extracción incompleta devolverá `200` con el mismo `receiptId`, `processingStatus: "PENDING"`, los datos parciales y la indicación de campos faltantes; persistirá esos datos en `analysis_payload`, conservará el archivo y permitirá que la respuesta posterior recupere el receipt por el hogar y conversación controlados. No creará un Expense. Cuando se complete la propuesta, el servicio actualizará el payload y marcará el receipt como `PROCESSED`.

Un fallo técnico devolverá el error estructurado correspondiente, marcará el receipt como `FAILED` y conservará el archivo para un reintento explícito. El canal informará que el análisis no pudo completarse y ofrecerá reintentar. El mismo `receiptId` podrá reutilizarse únicamente mediante el reintento descrito; no podrá asociarse a un gasto mientras permanezca `FAILED`.

Cuando el análisis técnico falla, la respuesta HTTP será `500` con el código
público `INTERNAL_ERROR`, un mensaje genérico y, cuando exista, el `receiptId`
que quedó en `FAILED`; nunca se exponen detalles de Storage, OpenAI, SQL ni
PostgreSQL.

# 14. WhatsApp Webhook

## 14.1 Verificación del webhook

GET /api/webhooks/whatsapp

Este endpoint será utilizado por Meta para verificar la configuración del webhook.

## 14.2 Recibir eventos

POST /api/webhooks/whatsapp

Responsabilidades:

recibir mensajes;
recibir imágenes;
identificar el remitente;
determinar el contexto correspondiente;
entregar la interacción al agente;
responder rápidamente a la plataforma;
evitar procesamiento duplicado cuando el mismo evento sea recibido nuevamente.

La implementación MVP acepta únicamente mensajes de texto. El webhook valida el
JSON y la firma HMAC-SHA256 `X-Hub-Signature-256` sobre el body crudo, ignora
eventos no soportados, resuelve el contexto controlado del remitente y delega el
texto en el Conversation Service. Una firma ausente, inválida o con formato
incorrecto se rechaza con `403 VALIDATION_ERROR`; un body no parseable con firma
válida conserva `400 VALIDATION_ERROR`. `external_event_id` se reserva de forma
atómica en `tb_processed_whatsapp_events`; un reintento duplicado se confirma
sin volver a ejecutar el agente. Las respuestas se envían mediante el adaptador
server-only de WhatsApp Cloud API. La identidad se resuelve mediante
`tb_users.external_identifier`, y el hogar mediante memberships `ACTIVE` y la
selección persistente del usuario para WhatsApp. `HOUSEMATE_MVP_HOUSEHOLD_ID`
continúa aplicando a los contextos Web que aún dependen de la configuración.

El webhook no deberá contener lógica financiera.

# 15. Separación Controller → Service → Repository

Los endpoints deberán mantener una separación básica:

Controller
│
▼
Service
│
▼
Repository
│
▼
PostgreSQL
Controller

Responsable de:

recibir la solicitud;
validar formato básico;
resolver el contexto actual;
devolver la respuesta HTTP.
Service

Responsable de:

reglas de negocio;
cálculos;
coordinación de operaciones;
validaciones de negocio.
Repository

Responsable de:

acceso a datos;
consultas;
inserciones;
actualizaciones;
eliminaciones.

Esto evita colocar lógica de negocio directamente dentro de los endpoints.

# 16. Contrato entre agente y herramientas

Las herramientas del agente deberán utilizar estructuras tipadas y explícitas.

Ejemplo conceptual:

{
"name": "calculate_split",
"description": "Calculates the distribution of an expense between household members.",
"input": {
"amount": 100000,
"splits": [
{
"memberId": "member-1",
"percentage": 50
},
{
"memberId": "member-2",
"percentage": 50
}
]
}
}

Resultado:

{
"amount": 100000,
"splits": [
{
"memberId": "member-1",
"percentage": 50,
"amount": 50000
},
{
"memberId": "member-2",
"percentage": 50,
"amount": 50000
}
]
}

El agente utilizará estos resultados para continuar la conversación.

Las herramientas internas del agente no necesariamente corresponderán uno a uno con endpoints HTTP.

Las operaciones conversacionales que requieren confirmación persistirán una `PendingProposal` interna con hogar, `conversationKey`, tipo de operación y payload exacto. Una confirmación posterior consumirá esa propuesta; no dependerá de memoria del proceso ni requerirá un endpoint HTTP adicional.

Si ya existe una propuesta para `householdId + conversationKey`, una nueva operación de escritura devolverá `409 PENDING_PROPOSAL_EXISTS` sin reemplazarla. La confirmación o rechazo se resolverá usando también el identificador interno de la propuesta presentada. Si el identificador ya fue consumido, rechazado o no coincide con la propuesta vigente, se devolverá `409 PROPOSAL_NOT_AVAILABLE` y no se ejecutará ninguna tool de escritura.

### Catálogo interactivo de Agent Web (H0.1.6)

En POST /api/agent, la respuesta de lectura GET_CATEGORIES a la primera página de «Ver catálogo completo» incluye opcionalmente categoryCatalog, una lista de macros con id, name, movementType (EXPENSE o INCOME) y micros (lista de id y name). Se mantienen data y message, con el texto paginado como representación compatible. Las consultas de otras páginas o de comandos directos conservan su contrato textual. El catálogo se obtiene con el contexto autenticado existente; no altera propuestas ni requiere operaciones adicionales en servidor para filtrar o expandir.

# 17. Validaciones críticas

El backend deberá validar como mínimo:

Gastos
monto mayor que cero;
fecha válida;
contexto de hogar válido;
miembro creador perteneciente al hogar;
pagador perteneciente al hogar;
categorías válidas;
categoría general del gasto válida cuando se proporcione;
categorías de items válidas cuando se proporcionen;
la suma de `ExpenseItem.total_amount` no supera `Expense.total_amount`;
miembros del reparto pertenecientes al hogar;
porcentajes válidos;
suma de porcentajes igual a 100%.
Ingresos
monto mayor que cero;
fecha válida;
contexto de hogar válido;
miembro creador perteneciente al hogar;
miembro asociado perteneciente al hogar;
categoría disponible para el contexto configurado cuando se proporcione;
recurso perteneciente al hogar para actualización o eliminación.
Consultas
contexto de usuario válido;
acceso al hogar correspondiente;
filtros válidos;
fechas coherentes.
Facturas
formato de archivo permitido;
tamaño máximo;
procesamiento válido;
asociación correcta con el contexto actual.
receipt nuevo asociado al `household_id` controlado;
reintento limitado a un receipt `FAILED` del mismo hogar;

# 18. Idempotencia

Las operaciones provenientes de canales externos deberán considerar la posibilidad de recibir eventos duplicados.

Especialmente para WhatsApp, el backend deberá utilizar identificadores de eventos o mecanismos equivalentes para evitar registrar dos veces la misma operación.

El identificador externo se persistirá como `ProcessedWhatsAppEvent.external_event_id` con restricción única. Si el identificador ya existe, el webhook reconocerá el reintento sin volver a entregar el evento al agente ni repetir efectos financieros.

La reserva del identificador se realizará mediante una inserción atómica. Un conflicto de unicidad se tratará como entrega duplicada y recibirá una respuesta exitosa sin reprocesamiento.

La prevención de duplicados pertenece al backend y no al agente.

# 19. Operaciones fuera del MVP

No se crearán endpoints para funcionalidades que no forman parte del MVP.

Quedan fuera inicialmente:

/api/budgets
/api/payments
/api/bank-accounts
/api/bank-transactions
/api/savings-goals

Esto evita construir una API especulativa.

# 20. Resumen de endpoints del MVP

| Método | Endpoint                 | Propósito                           |
| ------ | ------------------------ | ----------------------------------- |
| POST   | `/api/expenses`          | Crear gasto                         |
| GET    | `/api/expenses`          | Listar gastos                       |
| GET    | `/api/expenses/{id}`     | Obtener gasto                       |
| PATCH  | `/api/expenses/{id}`     | Actualizar gasto                    |
| DELETE | `/api/expenses/{id}`     | Eliminar gasto                      |
| POST   | `/api/incomes`           | Crear ingreso                       |
| GET    | `/api/incomes`           | Consultar ingresos y total agregado |
| PATCH  | `/api/incomes/{id}`      | Actualizar ingreso                  |
| DELETE | `/api/incomes/{id}`      | Eliminar ingreso físicamente        |
| GET    | `/api/categories`        | Obtener categorías                  |
| GET    | `/api/sharing-rules`     | Obtener reglas de reparto           |
| GET    | `/api/balance`           | Obtener balance                     |
| GET    | `/api/dashboard/summary` | Obtener datos del dashboard         |
| POST   | `/api/receipts/analyze`  | Analizar factura                    |
| GET    | `/api/webhooks/whatsapp` | Verificar webhook                   |
| POST   | `/api/webhooks/whatsapp` | Recibir eventos de WhatsApp         |

Las herramientas internas del agente no necesariamente corresponderán uno a uno con estos endpoints.

# 21. Principios del contrato

La API deberá respetar los siguientes principios:

## 21.1 API mínima

Solo se implementarán endpoints necesarios para el MVP.

## 21.2 Contexto controlado

Las operaciones siempre se ejecutarán dentro del contexto de usuario y hogar determinado por el backend.

Web/PWA puede consumir estos contratos directamente para vistas y operaciones explícitas. El agente continúa siendo la interfaz conversacional principal y ambos canales reutilizan los mismos services del dominio.

## 21.3 Migración gradual de autenticación

La foundation de identidad autenticada ya existe para Web. `GET /api/balance`
y `GET /api/household-members` son los primeros endpoints migrados y requieren
una sesión autenticada; los demás endpoints Web permanecen temporalmente bajo
el contexto MVP hasta sus incrementos específicos.

## 21.4 El cliente no define libremente su contexto

El cliente no podrá cambiar arbitrariamente el usuario o hogar asociado a una operación mediante un user_id o household_id enviado en la solicitud.

## 21.5 El backend valida

Toda información proveniente del frontend, WhatsApp, agente o servicios externos deberá validarse antes de ejecutar operaciones.

## 21.6 El agente no accede directamente a la base de datos

Las operaciones del agente se realizarán mediante herramientas controladas.

## 21.7 El dominio no depende del canal

La lógica financiera será independiente de si la solicitud proviene de WhatsApp o Web/PWA.

# 22. Evolución futura

La migración de autenticación podrá extenderse progresivamente a los demás
endpoints sin modificar el contrato fundamental de las operaciones de negocio.

La futura autenticación deberá encargarse de establecer de forma segura el contexto del usuario.

La lógica de gastos, balances, reglas de reparto y demás operaciones financieras deberá permanecer independiente del mecanismo concreto de autenticación.

La gestión directa de hogares, presupuestos e integraciones bancarias deberá
introducirse mediante nuevos contratos únicamente cuando forme parte del
alcance del producto. WhatsApp ya mantiene su selección de hogar activa por
usuario, sin cambiar el contexto de Web.

### Qué cambiamos realmente

La modificación es deliberadamente pequeña en concepto:

**Antes:**

```text
Login/token
   ↓
Usuario autenticado
   ↓
Autorización
   ↓
Hogar
   ↓
Operación

Ahora, durante la migración gradual:

Endpoint Web aún no migrado
   ↓
Contexto MVP/configurado
   ↓
Hogar configurado

GET /api/balance o GET /api/household-members
   ↓
Supabase Auth
   ↓
AuthenticatedContext
   ↓
householdId autenticado

Y para WhatsApp:

WhatsApp sender
       ↓
Usuario vinculado
       ↓
Memberships activas y selección persistente
       ↓
Agente
       ↓
Backend
```
## Household invitations

`POST /api/auth/households/{householdId}/invitations` requiere una sesión
autenticada y membership en el household indicado. Recibe un email y devuelve
`201` con un link de invitación copiable. El email no se usa para enumerar
cuentas y el token no se almacena en plaintext.

El body permite `{ "email": "...", "idempotencyKey": "uuid" }`; la clave es
opcional para conservar compatibilidad. Si está presente, su ámbito es el usuario
de aplicación obtenido de la sesión. Misma clave, household y email normalizado
recuperan la operación; cambiar household o email devuelve `409 CONFLICT`. La
recuperación exige todavía membership `ACTIVE` en el household solicitado.

La creación responde `201` con `data = { outcome: "CREATED", status: "PENDING",
invitationId, inviteUrl }`. La recuperación responde `200` con
`data = { outcome: "RECOVERED", status: "PENDING" | "ACCEPTED", invitationId }`,
sin token ni `inviteUrl`. No se reconstruye ni se regenera el enlace original.
`PENDING` no garantiza que la invitación no haya expirado. No se expone si existe
una cuenta destinataria ni el ID de su notificación; la recuperación administrativa
puede identificarla por el ID exacto de invitación, tipo y destinatario verificados.

La correlación se conserva mientras exista la invitación, incluso expirada; esas
filas no se eliminan lazymente. Una nueva clave para el mismo destinatario con una
invitación correlacionada todavía `PENDING` produce conflicto. Tras una eliminación
administrativa desaparece la correlación: no deben reintentarse ejecuciones cerradas.
Sin clave no se garantiza recuperación de una respuesta perdida. Este contrato no
habilita E2E remoto ni acredita permisos administrativos de limpieza.

`POST /api/auth/households/invitations/{token}/accept` requiere una sesión
autenticada cuyo email coincida server-side con el destinatario. La aceptación
crea la membership y marca la invitación como `ACCEPTED` atómicamente. Una
aceptación repetida por el mismo usuario es idempotente. Las invitaciones
pendientes expiran lazymente después de siete días y no cambian el household
seleccionado automáticamente. Ambos endpoints devuelven errores sanitizados
`401`, `403`, `400`, `409` o `500` según el caso.

## Household membership lifecycle

`GET /api/auth/households/{householdId}/members` lista únicamente memberships
`ACTIVE` del household para la sesión autenticada. El miembro con rol `OWNER`
puede transferir ownership con `POST /api/auth/households/{householdId}/transfer-owner`
(body `{ "targetMemberId": "uuid" }`) o remover un miembro activo con
`DELETE /api/auth/households/{householdId}/members/{memberId}`. Un miembro
`MEMBER` puede abandonar mediante `POST /api/auth/households/{householdId}/leave`.
Las operaciones preservan los estados `ACTIVE`, `LEFT` y `REMOVED`, requieren
membership activa y devuelven errores sanitizados `401`, `403`, `400`, `409` o
`500`.

## Mis finanzas · contrato SQL para C2

La migración `0069_personal_finance_read.sql` añade dos RPC de solo lectura. Invocarlas con el cliente Supabase de la sesión Web, bajo `authenticated`. El actor se deriva de Auth con correo confirmado y membresías ACTIVE. El hogar seleccionado para el CRUD colectivo es independiente.

- `fn_personal_finance_summary(p_from date, p_to date, p_household_id uuid, p_category_id uuid, p_uncategorized boolean, p_search text, p_kind text, p_order text, p_limit integer, p_cursor jsonb) → jsonb`. Solo las fechas son obligatorias. Período inclusivo de hasta 366 días. Hogar y categoría exactos por UUID. Un filtro macro también incluye categorías con ese padre; un filtro micro coincide con el ID exacto. Se conservan categorías inactivas ya referenciadas. `p_uncategorized=true` es excluyente con un ID de categoría. Búsqueda literal por descripción, insensible a mayúsculas y limitada a 120 caracteres. Valores por defecto `expense`, `desc` y 25 filas, máximo 100. El orden usa fecha e ID en la misma dirección.
- La respuesta contiene `income`, `expense`, `result`, `by_household`, `by_category`, `items` y `next_cursor`. Los desgloses contienen importes por tipo; las categorías incluyen la identidad y nombre del padre para agrupar en macro sin sumar dos veces. Todos los importes son decimales exactos en texto. Los agregados abarcan ambos tipos y el conjunto filtrado antes de paginar. El cursor SQL es un objeto ligado al actor, filtros y orden. C2 debe tratarlo como opaco y traducir los errores de formato al contrato público. Un hogar inaccesible produce el mismo conjunto vacío que uno inexistente.
- `fn_personal_finance_detail(p_kind text, p_id uuid) → jsonb`. Proyecta los campos personales del movimiento, con total original, pagador y porcentaje derivado para gastos y titularidad propia para ingresos. Los campos exclusivos de gastos son nulos para ingresos. Un ID inexistente o sin atribución autorizada devuelve SQL NULL. Ambas RPC rechazan una sesión sin identidad confirmada con 42501 y argumentos semánticamente inválidos con 22023. PostgreSQL también puede emitir un error de conversión al interpretar un cursor mal formado. C2 debe sanitizar toda salida de error.
- Las opciones de filtro no forman parte de esta respuesta SQL. C2 reutilizará las fuentes autorizadas ya existentes para hogares y taxonomía, y conservará los identificadores históricos proyectados por el historial. Antes de cerrar C2, verificar que su selector permita elegir categorías históricas incluso cuando una página no las contenga.

La función interna `fn_personal_finance_rows` centraliza la atribución y se reserva al propietario. Las dos RPC públicas usan SECURITY DEFINER porque el acceso directo del rol autenticado no cubre la lectura necesaria. Fijan `search_path`, califican relaciones, validan membresía activa y cruzan la pertenencia del movimiento al mismo hogar. La migración debe ejecutarse con el rol propietario del esquema de HouseMate utilizado para las RPC financieras. No cambia privilegios de tablas ni RLS. El uso entre páginas refleja los datos vigentes en cada consulta; totales y página de cada respuesta comparten instantánea.

## Mis finanzas · HTTP para C3

`GET /api/personal-finances?from=2026-12-01&to=2026-12-31&kind=expense&order=desc&limit=25`

Parámetros adicionales: `household=<uuid>`, `category=<uuid|uncategorized>`, `search=<texto>` y `cursor=<next_cursor>`. Se rechazan parámetros desconocidos, duplicados y rangos inválidos. Al cambiar período, filtros, tipo u orden, descartar el cursor. La API valida forma y ámbito del cursor con la sesión y PostgreSQL vuelve a validar su ámbito. Un cursor no concede acceso ni certifica la posición elegida en un listado autorizado. Tratarlo como opaco y mantenerlo fuera de enlaces compartidos.

La respuesta conserva los nombres del DTO SQL, convierte el cursor de salida en un token base64url y agrega `options`. Fragmento sintético para el dashboard y los controles:

~~~json
{
  "income": "3500000.00",
  "expense": "600000.00",
  "result": "2900000.00",
  "by_household": [{"household_id":"69000000-0000-4000-8000-000000000023","household_name":"Amigos","kind":"expense","amount":"100000.00"}],
  "by_category": [{"kind":"expense","category_id":"69000000-0000-4000-8000-000000000072","category_name":"Administración","parent_id":"69000000-0000-4000-8000-000000000071","parent_name":"Vivienda","category_level":"MICRO","amount":"100000.00"}],
  "items": [{"kind":"expense","id":"69000000-0000-4000-8000-000000000043","household_id":"69000000-0000-4000-8000-000000000023","household_name":"Amigos","movement_date":"2026-12-10","description":"Administración","category_id":"69000000-0000-4000-8000-000000000072","category_name":"Administración","parent_id":"69000000-0000-4000-8000-000000000071","parent_name":"Vivienda","category_level":"MICRO","amount":"100000.00"}],
  "next_cursor": null,
  "options": {
    "households": [{"id":"69000000-0000-4000-8000-000000000023","name":"Amigos"}],
    "categories": [{"id":"69000000-0000-4000-8000-000000000072","name":"Administración","parent_id":"69000000-0000-4000-8000-000000000071","movement_type":"EXPENSE","level":"MICRO","is_active":false}],
    "uncategorized": true
  }
}
~~~

Los arrays del ejemplo están abreviados. Los totales reales abarcan todos los movimientos filtrados. Agrupar categorías por ID y parent ID; los nombres son etiquetas. Mostrar «Sin categoría» cuando `options.uncategorized` sea true. Los importes son cadenas decimales; formatearlos sin perder precisión y validar el rango si un componente exige convertir a número.

`GET /api/personal-finances/movements/expense/69000000-0000-4000-8000-000000000043` devuelve los campos del ítem más `original_amount: "400000.00"`, `participation: "25.00"`, `attributed_to: "Integrante"` y `payer: "Otro integrante"`. Para un ingreso propio, `amount` es su importe íntegro, `attributed_to` identifica la titularidad y los tres campos específicos de gasto son nulos.

Errores sanitizados con forma `{"error":{"code":"..."}}`. 400 INVALID_INPUT, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND para identificador válido inexistente o inaccesible, y 500 PERSISTENCE_ERROR. Todas las respuestas tienen Cache-Control private, no-store.

### Implementación y verificación C2

Se añadieron el módulo `modules/personal-finances/`, las dos rutas y su respuesta HTTP común en `app/api/personal-finances/`, la migración 0070 y `tests/personal-finances-http-functional.cjs`. 0070 proyecta los hogares activos, las categorías vigentes y las históricas referenciadas por movimientos propios, incluyendo el padre. El lector jerárquico anterior usa el cliente administrativo y excluye categorías inactivas. Esta extensión mantiene 0069 intacta y no otorga permisos de tabla. Las opciones se leen aparte de la consulta financiera y no dependen de su período, filtro o página. La respuesta financiera mantiene su instantánea única; una revocación concurrente puede reflejarse primero en una de las dos lecturas y cada RPC comprueba la membresía por separado.

Las pruebas HTTP simuladas y el modo `--local-sql` pasaron. El segundo ejecuta Route → Service → Repository y dirige las RPC a PostgreSQL 17 del contenedor local sobre el fixture C1 en transacciones con ROLLBACK. Sustituye el transporte Supabase y la sesión por un adaptador local con claims controlados. La prueba acredita valores, opciones, paginación, aislamiento y revocación con SQL real. La autenticación mediante cookies y el transporte PostgREST quedan para la validación integrada. TypeScript y lint dirigido pasaron.
El build de Next.js 16.5.1 pasó y registró ambas rutas como dinámicas. Resultado C2: PASS_PERSONAL_CONSOLIDATION_API_READY dentro del alcance local descrito.

## C4.2.3 · Series agregadas de dashboard

`GET /api/dashboard/summary?aggregate=1&from=YYYY-MM-DD&to=YYYY-MM-DD`
usa el mismo contexto de household autenticado. Ambas fechas son obligatorias para esta modalidad. La RPC `fn_household_dashboard_aggregate(uuid,date,date)` revalida email confirmado y membresía activa, concede EXECUTE únicamente a authenticated y devuelve importes exactos como cadenas decimales. Contiene `income`, `expense`, `result`, `expense_count`, `by_day`, `by_category`, `member_income`, `members`, `total_assigned` y `expenses_without_distribution`. Cada punto diario contiene `day` (fecha financiera), `kind`, `amount` y `count`. Los importes de categoría conservan el reparto de ítems categorizados y el restante en la categoría del gasto. El contrato anterior sin aggregate continúa disponible para sus consumidores existentes.

`GET /api/personal-finances` agrega `by_day` con el mismo formato, calculado sobre todo el conjunto filtrado antes de seleccionar tipo o cursor. Desde 0074, la fuente canónica personal omite las atribuciones de gasto de importe exactamente cero, incluidas las históricas. El detalle utiliza la misma fuente y devuelve 404 si deja de ser elegible. Las cantidades históricas y el gasto original permanecen almacenados.

### Extensión C3.5 de POST /api/agent

En contexto individual, `READ_RESULT.operation = GET_PERSONAL_FINANCES`; `data` contiene `income`, `expense`, `result` como decimal exacto textual, `income_count`, `expense_count`, `by_category`, `by_household` e `items` (hasta seis movimientos recientes con origen, fecha, descripción, categoría, monto propio e indicador histórico). La respuesta incluye `message` con perspectiva y resultados. Las respuestas de propuesta/confirmación personal pueden incluir `destinationHousehold` con el nombre del hogar controlado. No se modifica la forma de solicitud, el contrato de propuesta ni la autorización de las vistas compartidas.

### H0.1.1 — Presentación de propuestas

`POST /api/agent` incluye `destinationHousehold` para propuestas nuevas, actualizadas y confirmaciones en hogares individuales y compartidos. El nombre procede del contexto autorizado del servidor. Los gastos presentan `payload.expense.splits` como pares de `householdMemberId` y porcentaje persistido; Web y WhatsApp calculan para presentar los importes con el calculador compartido de distribuciones, preservando el reparto exacto en centavos. Los ingresos no tienen reparto. La captura de fecha y distribución incompleta utiliza la respuesta de aclaración existente, sin crear un movimiento ni alterar el destino.

H0.1.3: las respuestas de confirmación terminal pueden incluir `message` dentro de `CONFIRMED` o `REJECTED`, conservando los identificadores, estados y datos existentes. La ausencia de una propuesta confirmable o captura activa devuelve `CLARIFICATION_REQUIRED` con `missingFields: []` y mensaje informativo. Un resultado `ALREADY_COMPLETED` con ingreso no disponible conserva su estado y presenta un mensaje sin afirmar que el registro está disponible. Los canales muestran el mensaje del servicio cuando existe. Se mantienen la identidad autenticada y los contratos de escritura.

### H0.1.4 — Edición conversacional

Las respuestas PROPOSAL_CREATED y PROPOSAL_UPDATED incluyen proposalVersion (bigint decimal textual), junto con proposalId. El cliente Web puede enviar proposalVersion y presentedProposalId o null. Se utilizan exclusivamente para comprobar la propuesta activa derivada del contexto autenticado. Cuando la versión corregida no corresponde a la presentada, se devuelve PROPOSAL_UPDATED con la propuesta vigente para revisión antes de una nueva confirmación. Los resultados de aclaración de edición conservan CLARIFICATION_REQUIRED y missingFields. Los mensajes de corrección, confirmación repetida y cancelación mantienen los estados y contratos anteriores.


### P2 — Presupuestos mensuales (local, requiere 0077)

Ambos métodos requieren sesión, hogar activo y cabecera X-HouseMate-Expected-Household coincidente. Esta última solo evita peticiones de una vista obsoleta. Identidad y hogar proceden del contexto autenticado. Respuestas privadas sin caché.

- GET /api/budgets?period=current o YYYY-MM. Mes calendario de Bogotá. Devuelve 200 {data:{plan,template,canEdit,currentMonth,eligible}}. Plan contiene estado NONE, DRAFT o ACTIVE, versión textual, indicadores, categorías y límites de fn_budget_read. Sin edición se omite la configuración reutilizable mediante template null y eligible vacío. La navegación no materializa meses.
- POST /api/budgets?period=YYYY-MM o template. JSON {version,config} para reemplazo completo y atómico mediante fn_budget_save. Versiones decimales textuales, "0" solo para crear. Config contiene status DRAFT o ACTIVE para el mes, TEMPLATE para plantilla, method MANUAL con base decimal textual o FREE con base null, saving null o regla {kind,value}, allocations como lista de reglas con category_id. Kind admite FIXED o PERCENT, value decimal textual con punto y hasta dos decimales. Lista vacía elimina límites. Cero conserva el límite.
- POST mensual con {"version":"0","materialize":true} copia la plantilla vigente a un borrador nuevo. La respuesta de escritura es 200 {data:{id,created,version,status}}. Releer el mes para consultar importes definitivos. Recurso existente al materializar o versión desactualizada exige recarga explícita.
- Error {error:{code,message}}. 401 sin sesión, 403 sin elegibilidad o permiso, 409 conflicto de contexto, plantilla o versión, 422 entrada inválida o exceso al activar, 500 error interno saneado. El cliente no suministra actor ni propietario. La administración se limita al OWNER activo y al calendario permitido por 0077.

### P3 — Referencias históricas locales

POST /api/budgets?period=YYYY-MM&action=history. Lectura sin caché con la misma sesión y cabecera de contexto de P2. Solo propietario activo. JSON {window: 3 | 6 | 12, excluded: UUID[]} sin campos de identidad. Se usa cuerpo para evitar identificadores en URLs. Excluir un identificador fuera de la población visible no revela su existencia. Respuesta 200 data con start, end, count, months (month, income, expense), mean, median, p25, incomes (id, date, name de categoría si existe, amount) y limits (id, parent_id, name, average, freq, share, weight, variation, pos). Importes decimales como texto y razones porcentuales anulables. Errores y control de hogar de P2. Guardar usa el POST mensual original con versión.

### P4 · Respuestas de Agent
POST /api/agent conserva su entrada y contexto controlado. READ_RESULT admite operation GET_BUDGET, message textual y data []. PROPOSAL_CREATED y PROPOSAL_UPDATED de gasto admiten budgetNotice opcional, informativa y ajena al payload versionado. No hay nuevo endpoint de escritura.

P5.1.2 · En Web, estos resultados admiten además `budgetCard?: BudgetCard` (modules/agent/agent.types.ts). La herramienta proyecta solo el contexto autorizado, mes, estado, filas e indicadores de la pregunta. Los importes y porcentajes son cadenas decimales o null. El límite cero es explícito. Las proyecciones incluyen consumo y saldo proyectados, sin sumar niveles. La advertencia corresponde al destino y a la versión de la propuesta recuperada y verificada por el servicio. Es informativa y no se persiste en la propuesta. Se mantienen el texto de respaldo y la salida textual de WhatsApp. El cliente no envía tarjetas como entrada.

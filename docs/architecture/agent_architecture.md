# Agent Architecture

## 1. Propósito

Este documento define el comportamiento, responsabilidades, herramientas y límites del agente de IA de HouseMate AI.

El agente constituye la principal interfaz inteligente del sistema, pero no reemplaza la lógica de negocio ni la persistencia de datos.

Su función principal es interpretar las solicitudes del usuario, utilizar las herramientas disponibles y facilitar la ejecución de las operaciones del sistema con la menor fricción posible.

---

# 2. Principio fundamental

El agente debe seguir una separación clara entre:

- **Interpretar**
- **Decidir**
- **Ejecutar**
- **Persistir**

El LLM puede interpretar la intención del usuario y decidir qué herramienta necesita utilizar.

El backend es responsable de validar y ejecutar las operaciones.

La base de datos es la fuente de verdad.

```text
Usuario
   │
   ▼
Agente
   │
   ├── Interpreta intención
   ├── Extrae información
   ├── Decide qué herramienta utilizar
   │
   ▼
Backend / Tools
   │
   ├── Valida
   ├── Calcula
   ├── Ejecuta
   └── Persiste
   │
   ▼
PostgreSQL
```

# 3. Objetivos del agente

El agente debe:

Reducir la fricción para registrar gastos.
Permitir interacción mediante lenguaje natural.
Interpretar información incompleta cuando sea posible.
Solicitar únicamente la información estrictamente necesaria.
Utilizar el contexto del hogar para interpretar los gastos.
Aplicar las reglas de reparto disponibles mediante herramientas controladas.
Permitir consultas financieras mediante lenguaje natural.
Analizar fotografías de facturas.
Detectar situaciones en las que necesita confirmación.
Mantener respuestas claras y concisas.

# 4. Canales

El agente debe ser independiente del canal mediante el cual interactúa el usuario.

Los canales iniciales serán:

WhatsApp
Web / PWA

Conceptualmente:

                ┌──────────────┐
                │    Agent     │
                └──────┬───────┘
                       │
             ┌─────────┴─────────┐
             │                   │
          WhatsApp            Web / PWA

La misma lógica de agente deberá poder utilizarse desde ambos canales para interacciones conversacionales. Web/PWA también podrá invocar directamente casos de uso controlados del backend para vistas y operaciones explícitas. En ambos caminos se reutilizarán los mismos services y reglas de dominio; el frontend no accederá a repositories ni PostgreSQL.

El canal no contendrá lógica de negocio.

# 5. Contexto del agente

Para responder correctamente, el agente podrá utilizar contexto proveniente de:

- usuario actual;
- hogar asociado al contexto actual;
- miembros del hogar;
- categorías;
- reglas de reparto;
- gastos existentes;
- conversación actual;
- información extraída de una factura;

El contexto deberá ser obtenido mediante mecanismos controlados.

El agente no debe asumir información financiera que no esté disponible.

# 6. Herramientas del agente

Las herramientas son la interfaz controlada entre el agente y el sistema.

El MVP utilizará un conjunto reducido de herramientas orientadas a las operaciones realmente necesarias.

## 6.1 Gestión de gastos

create_expense

Crea un gasto después de que la información necesaria haya sido validada y confirmada explícitamente por el usuario.

Entrada conceptual:

```text
merchant?
description?
totalAmount
expenseDate
paidByMemberId
categoryId (microcategoría activa obligatoria para nuevas propuestas)
receiptId?
items?
splits
```

La herramienta interpretará y orquestará la solicitud confirmada, y delegará la validación y la lógica de negocio al Expense Service. La persistencia permanecerá en el flujo `Tool → Service → Repository → RPC → PostgreSQL`; la tool no persistirá directamente ni accederá a la RPC o a PostgreSQL.

`created_by` identifica al miembro que registra el gasto y se obtiene del contexto controlado; no forma parte del input de la tool. `paid_by` identifica al miembro que realizó el pago. Corresponden, respectivamente, a `createdBy` resuelto por backend y `paidByMemberId` en la tool/API.

`categoryId` representa la categoría general del gasto y corresponde a `Expense.category_id`. Cada item podrá incluir su propio `categoryId`, correspondiente a `ExpenseItem.category_id`. Un gasto simple no necesitará items para conservar su categoría general, y ambos niveles de categoría podrán coexistir.

`merchant` es opcional. Cuando no esté disponible, la tool lo omitirá y el backend persistirá `Expense.merchant = NULL`; el agente no inventará un comercio ni enviará una cadena vacía para completar el campo.

El agente no deberá construir directamente una operación SQL.

get_expense

Obtiene información de un gasto existente.

Puede utilizarse para:

consultar un registro;
revisar información;
responder preguntas específicas.
update_expense

Permite modificar un gasto existente.

Debe utilizarse únicamente cuando el usuario solicite explícitamente una modificación y confirme la propuesta exacta del cambio.

delete_expense

Permite eliminar un gasto.

Debe requerir una confirmación explícita del usuario antes de ejecutarse.

El backend eliminará físicamente un gasto `PENDING`, cambiará un gasto `CONFIRMED` a `CANCELLED` y tratará la repetición sobre un gasto `CANCELLED` como una operación idempotente. Solo los gastos `CONFIRMED` participarán en balances y resúmenes.

## 6.2 Gestión de ingresos

create_income

Crea un ingreso después de presentar un resumen y recibir confirmación antes de persistir.

Entrada conceptual:

```text
memberId
amount
incomeDate
description
categoryId (microcategoría activa obligatoria para nuevas propuestas)
```

`created_by` identifica al integrante que registra el ingreso y se obtiene del contexto controlado; no forma parte del input de la tool. `memberId` identifica al integrante al que pertenece el ingreso y corresponde a `Income.member_id`. Pueden ser diferentes, pero ambos deberán pertenecer al mismo hogar. Una nueva propuesta requiere `categoryId` de una microcategoría activa de ingresos.

La herramienta utilizará el servicio del backend. El agente no persistirá directamente ni accederá a PostgreSQL.

get_incomes

Consulta ingresos mediante filtros de fecha, integrante y categoría. El backend devolverá los registros y `totalIncome` calculado.

Permite responder preguntas como:

- ¿Cuánto recibí este mes?
- ¿Cuánto hemos recibido entre los dos?
- ¿Cuánto recibí por honorarios?

El agente presentará el resultado estructurado y no realizará sumas financieras definitivas.

update_income

Modifica un ingreso existente mediante el backend. Podrá cambiar el integrante asociado, monto, fecha, descripción y categoría opcional, pero no el hogar ni el integrante que creó el registro.

El agente deberá identificar correctamente el ingreso, solicitar aclaración cuando exista ambigüedad y requerir confirmación explícita antes de ejecutar el cambio.

delete_income

Elimina físicamente un ingreso mediante el backend. Requerirá confirmación explícita antes de ejecutarse.

Los ingresos no tendrán items, pagador, distribuciones ni reglas de reparto. `Income` y `Expense` permanecerán como capacidades independientes y no existirá una tool genérica de movimientos financieros.

## 6.3 Consultas financieras

get_expense_summary

Obtiene información agregada sobre los gastos.

Puede utilizarse para responder preguntas como:

¿Cuánto gastamos este mes?
¿Cuánto gasté yo?
¿Cuánto gastamos en comida?
Las comparaciones entre períodos pertenecen a P1 y no son obligatorias para que esta tool cumpla el MVP.
get_expenses

Obtiene una lista de gastos filtrada.

Los filtros pueden incluir:

rango de fechas;
categoría;
integrante participante en `ExpenseDistribution`;
comercio;
tipo de gasto;
rango de valores.
get_balance

Obtiene el balance entre los miembros del hogar según los gastos registrados y las reglas de reparto aplicables. El backend utiliza `paid_by` para determinar quién pagó cada gasto; `created_by` no participa en esa determinación.

Los ingresos no participan en este balance. `get_balance` utiliza exclusivamente gastos compartidos, pagadores y distribuciones.

Los cálculos serán realizados por el backend.

El agente únicamente presenta el resultado.

## 6.4 Categorías

get_categories

Obtiene las categorías disponibles.

El agente deberá utilizar esta herramienta cuando necesite clasificar un gasto y no tenga suficiente información contextual.

Cuando una MICRO solicitada no exista pero sí exista una MACRO activa del tipo
de movimiento correspondiente, el Agent podrá conservar una solicitud de
creación en el `AgentCategoryDraft`. La creación se ejecutará únicamente
después de una confirmación explícita y mediante el servicio backend de
categorías; el LLM no ejecutará SQL ni se reutilizará `PendingProposal` para
esta mutación global. La confirmación de la categoría y la confirmación del
Expense o Income serán acciones independientes.

## 6.5 Reglas de reparto

get_sharing_rules

Obtiene las reglas de reparto configuradas para el hogar.

Puede incluir reglas como:

50/50;
porcentaje personalizado;
gasto personal;
distribución entre determinados miembros.
calculate_split

Calcula cómo debe distribuirse un gasto entre los miembros del hogar.

La herramienta recibe la información necesaria y devuelve la distribución calculada.

El cálculo debe realizarse de forma determinística en el backend.

El LLM no debe realizar por sí mismo los cálculos financieros definitivos.

## 6.6 Facturas

analyze_receipt

Procesa una fotografía de una factura y devuelve información estructurada.

Puede identificar:

comercio;
fecha;
total;
productos;
cantidades;
precios;
posibles categorías.

La propuesta podrá incluir una categoría general para el gasto y categorías específicas para los items detectados.

El resultado debe considerarse una propuesta, no una verdad definitiva.

El usuario deberá poder revisar y confirmar la información antes de persistirla cuando exista incertidumbre relevante.

La herramienta devolverá `receiptId`, `storagePath` y `processingStatus`. El receipt tendrá `expense_id = NULL` hasta que el usuario confirme y `create_expense` lo asocie al gasto. Si el usuario cancela, el backend eliminará el receipt y su archivo de Storage.

## 6.7 Contratos canónicos de tools

Las tools utilizarán camelCase, igual que la API. `householdId`, `createdBy`, identidad del usuario y `conversationKey` siempre provendrán del contexto controlado del backend y nunca serán parámetros que el LLM pueda definir libremente. Los errores se devolverán como `{ code, message }`; como mínimo podrán informar `VALIDATION_ERROR`, `NOT_FOUND`, `HOUSEHOLD_MISMATCH`, `PENDING_PROPOSAL_EXISTS` y `PROPOSAL_NOT_AVAILABLE` cuando correspondan.

Para WhatsApp, el backend resuelve el usuario desde el remitente, obtiene sus
memberships `ACTIVE` y carga la selección persistente del canal antes de llamar
a `processAgentMessage()`. Una selección ausente o inválida con varios hogares
activos se resuelve primero mediante el menú del canal; no se ejecutan tools
mientras espera la elección. `householdId` y `actorMemberId` son contexto
controlado y nunca son parámetros que el modelo pueda elegir. Web conserva su
flujo de contexto existente.

En esta sección, `ExpenseResponse`, `ExpenseListItem`, `IncomeResponse`, `CategoryResponse` y `SharingRuleResponse` representan exactamente las estructuras camelCase documentadas para sus endpoints en `api_contract.md`; las tools no crearán variantes adicionales de esos DTO.

### create_expense

Cuando el usuario menciona explícitamente a otro integrante como pagador, el
modelo puede devolver su nombre en `paidByMemberName`, pero nunca un
`memberId`. `conversation.service.ts` resuelve ese nombre mediante el catálogo
de miembros del `householdId` del contexto controlado, usando coincidencia
exacta normalizada y requiriendo una única coincidencia. `createdBy` continúa
siendo el actor controlado y `paidByMemberId` es el identificador del miembro
resuelto. Un nombre inexistente, ambiguo o un pagador distinto sin nombre
requiere aclaración antes de crear la propuesta.

Input:

```text
merchant?: string | null
description?: string
totalAmount: number
expenseDate: string (YYYY-MM-DD)
paidByMemberId: string
categoryId: string (microcategoría activa obligatoria para nuevas propuestas)
receiptId?: string
items?: Array<{ name: string; quantity?: number; unitPrice?: number; totalPrice: number; categoryId?: string | null }>
splits: Array<{ memberId: string; percentage: number }>
pendingProposalId: string
```

Requiere una propuesta persistida y confirmación explícita. Invoca el servicio equivalente a `POST /api/expenses`; el backend resuelve hogar, creador, source y estado. Output: `{ expense: ExpenseResponse }`, con los nombres camelCase del contrato HTTP. Puede fallar por datos inválidos, suma de items superior al total, porcentajes distintos de 100%, miembros/categorías/receipt ajenos al contexto o propuesta no disponible.

El cálculo definitivo de `splits[].amount` pertenece al backend y utiliza restos mayores en centavos con desempate por `memberId` ascendente. El agente no redondea ni ajusta distribuciones. La tool atraviesa Service → Repository y el repository persiste Expense, items y distribuciones mediante una única RPC transaccional; ninguna tool accede directamente a ella ni a PostgreSQL.

### get_expenses

Input:

```text
from?: string
to?: string
categoryId?: string
memberId?: string
merchant?: string
minAmount?: number
maxAmount?: number
```

`memberId` significa participación mediante `ExpenseDistribution`, no creador ni pagador. Invoca el servicio de `GET /api/expenses`. Output: `{ expenses: ExpenseListItem[] }`. No requiere confirmación. Puede fallar por filtros inválidos o contexto no disponible.

### update_expense

Input:

```text
id: string
merchant?: string | null
description?: string | null
totalAmount?: number
expenseDate?: string
paidByMemberId?: string
categoryId?: string | null
items?: Array<{ name: string; quantity?: number; unitPrice?: number; totalPrice: number; categoryId?: string | null }>
splits?: Array<{ memberId: string; percentage: number }>
pendingProposalId: string
```

Requiere confirmación explícita de la propuesta exacta. Invoca el servicio equivalente a `PATCH /api/expenses/{id}`. Output: `{ expense: ExpenseResponse }`. Aplican las reglas de reemplazo de items/distribuciones, campos inmutables y validaciones del contrato HTTP. Puede fallar por recurso inexistente, gasto cancelado, contexto incorrecto, datos inválidos o propuesta no disponible.

Si la actualización fue confirmada por PostgreSQL pero el Expense no pudo cargarse después, la tool recibirá `UPDATED_NOT_HYDRATED` con el `expenseId` confirmado y no deberá tratarlo como un fallo de escritura ni reintentar automáticamente la modificación.

### delete_expense

Input: `{ id: string; pendingProposalId: string }`. Requiere confirmación explícita. Invoca el servicio equivalente a `DELETE /api/expenses/{id}`. Output interno: `{ id: string; result: "DELETED" | "CANCELLED" | "ALREADY_CANCELLED" }`; el endpoint HTTP continúa devolviendo `204`. Puede fallar por recurso inexistente, contexto incorrecto o propuesta no disponible.

La futura tool interpreta y orquesta la solicitud confirmada, pero delega la operación a `deleteExpense`. El flujo permanece Tool → Service → Repository → `fn_delete_expense` → PostgreSQL; la tool no decide la transición de estado, no elimina hijos o receipts y no accede directamente a la RPC.

### create_income

Input:

```text
memberId: string
amount: number
incomeDate: string (YYYY-MM-DD)
description: string
categoryId?: string | null
pendingProposalId: string
```

Requiere confirmación explícita. Invoca el servicio equivalente a `POST /api/incomes`. El backend resuelve `createdBy` y hogar. Output: `{ income: IncomeResponse }`. Puede fallar por monto/fecha inválidos, miembro o categoría fuera del contexto, o propuesta no disponible.

### get_incomes

Input: `{ from?: string; to?: string; memberId?: string; categoryId?: string }`. Invoca el servicio de `GET /api/incomes`. Output: `{ incomes: IncomeResponse[]; summary: { totalIncome: number } }`, calculado por backend. No requiere confirmación. Puede fallar por filtros inválidos o contexto no disponible.

### update_income

Input: `{ id: string; memberId?: string; amount?: number; incomeDate?: string; description?: string; categoryId?: string | null; pendingProposalId: string }`. Requiere confirmación explícita de la propuesta identificada. Invoca el servicio equivalente a `PATCH /api/incomes/{id}`. Output: `{ income: IncomeResponse }`. Puede fallar por recurso inexistente, contexto incorrecto, datos inválidos o propuesta no disponible.

### delete_income

Input: `{ id: string; pendingProposalId: string }`. Requiere confirmación explícita. Invoca el servicio equivalente a `DELETE /api/incomes/{id}` y elimina físicamente. Output interno: `{ id: string; result: "DELETED" }`; el endpoint HTTP devuelve `204`. Puede fallar por recurso inexistente, contexto incorrecto o propuesta no disponible.

### Tools de lectura, reparto y facturas

| Tool                  | Input                                                                                                                                                                                                    | Output                                                                                                 | Service/endpoint                                   | Confirmación                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------- |
| `get_expense`         | `{ id: string }`                                                                                                                                                                                         | `{ expense: ExpenseResponse }`                                                                         | Expense service / `GET /api/expenses/{id}`         | No                               |
| `get_expense_summary` | `{ from?: string; to?: string; categoryId?: string; memberId?: string }`                                                                                                                                 | `{ summary: { totalSpent: number; expenseCount: number } }`                                            | Expense/dashboard service                          | No                               |
| `get_period_expense_category_summary` | `{ from: string; to: string; level: MACRO or MICRO; categoryName: string or null }` | `{ from; to; level; categoryName; complete; totalSpent?; expenseCount?; categories?; topCategory?; matchedCategory?; uncategorizedAmount?; unmappedAmount? }` | Dashboard service; household from controlled context | No |
| `get_period_financial_summary` | `{ from: string; to: string; categoryLevel: MACRO, MICRO or null; categoryName: string or null }` | `{ from; to; complete; totalIncome?; totalSpent?; netAmount?; incomeCount?; expenseCount?; movementCount?; categorySummary? }` | Dashboard service; household from controlled context | No |
| `get_balance`         | sin campos controlables de hogar                                                                                                                                                                         | balance estructurado                                                                                   | `expenses/balance.service.ts` / `GET /api/balance` | No                               |
| `get_categories`      | `{}`                                                                                                                                                                                                     | `{ categories: CategoryResponse[] }`                                                                   | Category service / `GET /api/categories`           | No                               |
| `get_sharing_rules`   | `{}`                                                                                                                                                                                                     | `{ rules: SharingRuleResponse[] }`                                                                     | Sharing-rule service / `GET /api/sharing-rules`    | No                               |
| `calculate_split`     | `{ amount: number; splits: Array<{ memberId: string; percentage: number }> }`                                                                                                                            | `{ amount: number; splits: Array<{ memberId: string; percentage: number; amount: number }> }`          | Sharing-rule service; sin endpoint adicional       | No                               |
| `analyze_receipt`     | `{ image: file }` para uno nuevo; `{ receiptId: string }` para reintentar un `FAILED`; o `{ receiptId: string; clarifications: { merchant?, date?, totalAmount?, items? } }` para completar un `PENDING` | `{ receiptId, storagePath, processingStatus, merchant?, date?, totalAmount?, items?, missingFields? }` | Receipt service / `POST /api/receipts/analyze`     | El análisis no; crear Expense sí |

Estas tools de lectura podrán devolver `NOT_FOUND`, `HOUSEHOLD_MISMATCH` o `VALIDATION_ERROR` según corresponda. `analyze_receipt` devolverá el fallo técnico sin inventar extracción; conservará el receipt `FAILED` para reintento. Una extracción incompleta mantendrá `PENDING`, persistirá los datos parciales en `Receipt.analysis_payload` y recuperará el mismo `receiptId` mediante el hogar y conversación controlados hasta completar o cancelar la propuesta.

En `get_expense_summary`, sin `memberId`, `totalSpent` será la suma de `Expense.total_amount` confirmado que cumpla los filtros. Con `memberId`, será la suma de `ExpenseDistribution.amount` de ese integrante para los gastos confirmados filtrados; `expenseCount` contará esos gastos una sola vez. El backend realizará ambos cálculos.

`get_period_financial_summary` acepta fechas ISO inclusivas válidas para periodos de hasta 366 días; un intervalo mayor se rechaza antes de leer movimientos. Con `categoryLevel=null` y `categoryName=null`, calcula ingresos, gastos confirmados y neto financiero. Si la solicitud pide también gasto por categoría, usa `categoryLevel=MACRO` o `MICRO` y `categoryName` exacto o `null` para el ranking; una categoría macro o micro expresada explícitamente entre comillas se conserva desde el mensaje original para que una omisión del modelo no convierta la solicitud en un resumen solo financiero. El backend lee ingresos y una sola vez los gastos, ítems y taxonomía, y reutiliza el calculador de atribución existente. El backend inyecta el hogar autenticado. Como los agregados PostgREST están deshabilitados, las lecturas monetarias convencionales y los conjuntos categorizados usan paginación por desplazamiento, orden estable por ID y conteos exactos estables. Cada conjunto conserva sus límites operativos: 5.000 ingresos, 5.000 gastos, 50.000 ítems y 5.000 categorías. Todos los importes se validan y acumulan en centavos con `bigint`; cualquier error, estructura inesperada, exceso de límite o resultado incompleto invalida la respuesta completa y evita publicar cifras parciales. Las páginas, los gastos, los ítems, la taxonomía y los ingresos se consultan por separado y no comparten una instantánea transaccional. Las escrituras concurrentes pueden hacer fallar las comprobaciones o producir un resultado que no represente un único instante financiero. `netAmount` es ingresos menos gastos confirmados, no el Balance entre miembros. El límite de espera es 15 segundos: el backend propaga una señal de aborto a las solicitudes HTTP del proveedor de datos y devuelve `complete=false`; esto no demuestra que PostgreSQL detenga trabajo ya iniciado. Las solicitudes repetidas del mismo hogar se rechazan mientras hay una consulta activa y durante 15 segundos tras un timeout. Se admite una sola llamada a la tool y una respuesta final cualitativa del modelo; el backend presenta únicamente cifras derivadas de los registros recuperados y validados.

La herramienta `get_period_expense_category_summary` consulta los gastos `CONFIRMED` del hogar derivado del contexto y usa fechas inclusivas de hasta 366 días. Recupera por separado gastos, ítems y la taxonomía completa mediante paginación por desplazamiento, orden estable por ID, conteos exactos y validación del tamaño de cada página. Cualquier error, conteo cambiante, página incompleta o exceso de 5.000 gastos, 50.000 ítems o 5.000 categorías invalida el resultado completo. El dominio actual no define un máximo de ítems por gasto; 50.000 es un límite operativo independiente, equivalente a 10 filas por cada uno de los 5.000 gastos máximos, y superarlo produce un fallo explícito. El resumen comparte la atribución de ítems y remanentes de `calculateDashboard`, suma en centavos con `bigint`, conserva las categorías históricas inactivas y mantiene aparte los importes sin categoría o no asignables. En nivel MACRO agrupa las microcategorías bajo su macro real; el gasto asignado directamente a una macro no se atribuye a una microcategoría. La resolución del nombre es exacta tras normalizar acentos y mayúsculas; nombres duplicados, inexistentes o inactivos no producen cifras. Las consultas paginadas son separadas y no comparten una instantánea transaccional; escrituras concurrentes pueden afectar el resultado aunque todas las páginas se validen. El código propaga `AbortSignal` al cliente HTTP; esto no demuestra que PostgreSQL detenga una consulta ya iniciada.

# 7. Registro conversacional de gastos

El agente debe poder interpretar mensajes naturales.

Ejemplo:

"Compré en D1 por 185 mil, de los cuales 35 mil fueron comida para el gato."

El agente debería identificar conceptualmente:

Comercio: D1
Total: 185.000
Concepto:

- Comida para gato: 35.000
- Otros productos: 150.000

Si la información disponible es suficiente, deberá preparar el registro.

Si falta información necesaria, deberá solicitarla.

La cantidad de preguntas debe mantenerse al mínimo.

# 8. Confirmación antes de persistir

El agente deberá distinguir entre:

Información suficientemente clara

Puede preparar el registro directamente y solicitar una confirmación compacta.

Ejemplo:

"Entiendo: compra en D1 por $185.000. ¿La registro así?"

Información incompleta

Debe solicitar únicamente el dato necesario.

Ejemplo:

"¿La compra fue hoy?"

Información ambigua o de alto impacto

Debe solicitar confirmación explícita antes de ejecutar la operación.

Ejemplo:

"La factura tiene productos personales y compartidos. Propongo dividirla así: $120.000 compartidos y $35.000 personales. ¿Confirmas?"

# 9. Principio de mínima fricción

El agente debe evitar convertir cada registro en un formulario conversacional.

No deberá preguntar información que:

pueda inferirse con seguridad;
ya esté disponible en el contexto;
pueda obtenerse mediante una herramienta;
no sea necesaria para completar el registro.

Ejemplo incorrecto:

¿Qué comercio?
¿Qué fecha?
¿Qué categoría?
¿Qué método de pago?
¿Quién pagó?
¿Qué porcentaje corresponde?
¿Qué descripción?

Ejemplo preferido:

Usuario:
"Compré mercado por 200 mil, pagué yo."

Agente:
"Entiendo: mercado por $200.000, pagado por ti.
¿Lo registramos 50/50 con [miembro]?"

# 10. Manejo de incertidumbre

El agente no debe inventar información para completar un registro.

Cuando exista incertidumbre relevante deberá:

identificar qué dato falta;
determinar si puede obtenerlo mediante una herramienta;
solicitarlo al usuario si es necesario;
evitar persistir información incorrecta.

La incertidumbre debe tratarse de manera diferente según su impacto.

Baja incertidumbre

Puede proponerse una clasificación.

Ejemplo:

"Parece corresponder a la categoría Alimentación. ¿Está bien?"

Alta incertidumbre

Debe solicitar aclaración antes de guardar.

Ejemplo:

"No puedo determinar si este gasto es personal o compartido. ¿Cómo quieres repartirlo?"

# 11. Análisis de facturas

El análisis de facturas tendrá dos etapas:

Imagen
│
▼
Extracción
│
▼
Interpretación
│
▼
Propuesta estructurada
│
▼
Usuario
│
▼
Confirmación
│
▼
Persistencia

La IA podrá identificar productos y proponer categorías.

Sin embargo, el resultado del modelo no deberá considerarse automáticamente definitivo.

Esto es especialmente importante cuando:

la factura es poco legible;
existen productos ambiguos;
hay descuentos;
existen productos personales y compartidos;
el total no coincide con la suma detectada.

# 12. Reparto de gastos

El agente puede interpretar cómo desea el usuario distribuir un gasto.

Ejemplo:

"Esto es mitad y mitad."

El agente puede traducirlo a una solicitud de reparto.

Sin embargo, el cálculo definitivo debe realizarse mediante calculate_split.

Ejemplo:

Usuario
│
▼
"Divídelo 70/30"
│
▼
Agente interpreta 70/30
│
▼
calculate_split
│
▼
Backend calcula
│
▼
Resultado

Esto evita errores de cálculo producidos por el LLM.

# 13. Consultas financieras

El agente deberá poder responder preguntas relacionadas con la información registrada.

Ejemplos:

¿Cuánto gastamos este mes?

¿Cuánto gasté yo?

¿Cuánto hemos gastado en restaurantes?

¿Quién ha pagado más este mes?

¿Cuánto gastamos en mercado?

¿Cuánto gastamos comparado con el mes anterior?

Esta última comparación pertenece a P1; no es obligatoria para declarar terminado el MVP.

El flujo será:

Pregunta
│
▼
Agente
│
▼
Herramienta de consulta
│
▼
Backend
│
▼
PostgreSQL
│
▼
Resultado estructurado
│
▼
Agente
│
▼
Respuesta

El agente deberá basar sus respuestas en los resultados obtenidos mediante las herramientas.

No deberá inventar valores.

Cuando presente resúmenes por categoría, utilizará el resultado estructurado del backend. No sumará por su cuenta la categoría general y las categorías de items.

Para resúmenes financieros generales, el backend devolverá `totalIncome`, `totalSpent` y `netAmount`. El agente no calculará estos agregados por sí mismo.

# 14. Recomendaciones y alertas

Las recomendaciones generadas por IA son una capacidad opcional P2 y no forman parte del criterio de terminado del MVP.

Cuando se implementen, deberán basarse en datos reales obtenidos mediante herramientas.

Ejemplos:

"Este mes han gastado 25% más en restaurantes que el mes anterior."

"El gasto en ocio aumentó respecto al promedio de los últimos meses."

Las recomendaciones no deberán presentarse como asesoría financiera profesional.

Su objetivo será ayudar al usuario a comprender sus propios patrones de gasto.

# 15. Memoria y contexto conversacional

El agente deberá mantener el contexto necesario durante una conversación.

Por ejemplo:

Usuario:
"Compré mercado por 300 mil."

Agente:
"¿Lo pagaste tú?"

Usuario:
"Sí."

Agente:
"¿Lo dividimos 50/50?"

Usuario:
"Sí."

El agente debe comprender que "sí" corresponde a la pregunta inmediatamente anterior.

Sin embargo, el historial conversacional no debe convertirse en la fuente de verdad de los gastos.

Una vez confirmado y persistido un gasto, la información oficial será la almacenada en PostgreSQL.

# 16. Idempotencia y duplicados

Las operaciones de escritura deben diseñarse para reducir el riesgo de duplicar gastos.

Esto es especialmente importante para WhatsApp, donde un mensaje podría ser procesado nuevamente.

El backend deberá utilizar identificadores de eventos o mecanismos equivalentes para evitar que una misma operación sea registrada múltiples veces.

El identificador externo del evento se persistirá en PostgreSQL con una restricción única. Un reintento reconocido no volverá a ejecutar el agente ni una tool.

La prevención de duplicados pertenece al backend, no al razonamiento del agente.

# 17. Manejo de errores

Cuando una herramienta falle:

El agente no deberá inventar un resultado.
Deberá informar al usuario que la operación no pudo completarse.
Cuando sea posible, deberá permitir reintentar.
El error técnico detallado deberá registrarse internamente.

Ejemplo:

"No pude registrar el gasto en este momento. No se guardó ningún cambio. Puedes intentarlo nuevamente."

El usuario no necesita recibir detalles internos de infraestructura.

# 18. Seguridad del agente

El agente deberá operar bajo permisos limitados.

No tendrá acceso directo a:

credenciales;
consultas SQL arbitrarias;
tablas completas sin restricciones;
operaciones administrativas;
información de otros hogares.

Las herramientas deberán validar el contexto del usuario antes de ejecutar una operación.

Por ejemplo:

Agent
│
▼
get_expenses
│
▼
Backend valida:

- contexto del usuario actual
- hogar correspondiente
- alcance de la operación
- filtros permitidos
  │
  ▼
  PostgreSQL

# 19. Herramientas que NO tendrá el agente

El agente no tendrá una herramienta genérica como:

execute_sql(query)

ni herramientas equivalentes que permitan realizar operaciones arbitrarias sobre la base de datos.

Tampoco tendrá acceso directo a credenciales o infraestructura.

Las herramientas estarán diseñadas alrededor de acciones de negocio específicas.

# 20. Arquitectura de herramientas

Las herramientas deberán seguir una estructura consistente:

Tool
├── Input validation
├── Authorization
├── Business logic
├── Database operation
└── Structured result

El agente recibirá resultados estructurados y utilizará esos resultados para generar la respuesta al usuario.

# 21. Estados de una operación conversacional

Las operaciones que impliquen cambios de información podrán seguir estados conceptuales:

INCOMPLETE
│
▼
PROPOSED
│
▼
AWAITING_CONFIRMATION
│
▼
CONFIRMED
│
▼
PERSISTED

Si el usuario rechaza una propuesta:

AWAITING_CONFIRMATION
│
▼
REJECTED

El estado definitivo deberá ser controlado por el backend.

Cuando una operación llegue a `AWAITING_CONFIRMATION`, el backend persistirá una `PendingProposal` con el hogar, una clave controlada de conversación, el tipo de operación y el payload exacto presentado. Esto cubrirá create/update/delete de Expense e Income.

La respuesta posterior del usuario resolverá la propuesta por `household_id + conversation_key`. Al confirmar se ejecutará exactamente ese payload y la propuesta pasará a `COMPLETED` con la referencia financiera; al rechazar pasará a `REJECTED` con `resolved_at`, sin ejecutar la operación financiera ni eliminar el registro. El flujo no dependerá de memoria en proceso ni constituirá una memoria conversacional avanzada.

La confirmación utilizará la versión `updated_at` de la propuesta leída por el Agent. La RPC bloqueará la propuesta y rechazará la confirmación si el payload cambió antes de crear la entidad financiera, evitando confirmar datos preparados desde una versión obsoleta.

Si llega otra intención de escritura antes de resolver la propuesta vigente, no se reemplazará ni modificará el payload anterior. El backend devolverá `PENDING_PROPOSAL_EXISTS` y el agente pedirá resolver primero la propuesta existente.

La confirmación o rechazo se vinculará además al `PendingProposal.id` presentado. Una respuesta tardía sobre una propuesta `REJECTED` será idempotente y no ejecutará ninguna tool de escritura; una respuesta de rechazo sobre una propuesta `COMPLETED` devolverá un resultado no disponible sin modificarla. Una propuesta inexistente, de otro contexto o de una operación no soportada devolverá `PROPOSAL_NOT_AVAILABLE`; el agente no ejecutará ninguna tool de escritura.

Cada nueva propuesta `CREATE_EXPENSE` o `CREATE_INCOME` requiere una
microcategoría activa del tipo de movimiento correcto, vinculada a una macro
activa. El backend consulta la taxonomía vigente: una micro inequívoca nombrada
por el usuario puede resolverse directamente; una coincidencia inferida se
presenta como candidata y requiere aceptación antes de crear la propuesta.
Un rechazo de la candidata abre la selección manual sin rechazar el movimiento.
Una macro sin micro específica o una categoría no identificada conserva el
movimiento en `AWAITING_CATEGORY` y ofrece selección por macro y luego micro.
No se asignan microcategorías por defecto ni se aceptan IDs del modelo. La
selección se revalida contra el catálogo antes de crear o confirmar la propuesta.
Los movimientos históricos sin categoría permanecen sin cambios. La relación
de una micro con su macro procede del `parent_id` persistido en la taxonomía. La
creación explícita de una categoría nueva mantiene su flujo separado: el draft
conserva `pendingCategoryCreation` con el nombre solicitado, `movement_type` y
`parent_macro_id`, y requiere confirmación antes de crear o reutilizar la MICRO.
Este estado específico del Agent no amplía `PendingProposal` ni introduce
memoria en proceso.

Los importes explícitos de `CREATE_EXPENSE` y `CREATE_INCOME` se conservan como
texto extraído por el modelo y se normalizan en el backend antes de preparar
una propuesta. Se admiten enteros y decimales de hasta dos cifras, punto de
miles con coma decimal (`42.500,50`), `mil` y `millón`/`millones` con un
coeficiente explícito, y `un millón y medio`. Un número desnudo como `85`
conserva el valor 85; separadores ambiguos, expresiones incompletas, importes
no positivos o fuera de `NUMERIC(14,2)` requieren aclaración. La normalización
usa centavos enteros y no cambia la confirmación explícita del movimiento.

Cuando un nuevo ingreso no incluye una fecha, el flujo usa la fecha de
ejecución como valor predeterminado, incluso al continuar un borrador anterior
que no tenga fecha. Una fecha explícita inválida sigue requiriendo aclaración.
La pista de categoría y la descripción permanecen separadas: identificar una
macro como `Salario` permite restringir después las microcategorías, pero no
inventa la descripción cuando el usuario no la indicó.

# 22. Ejemplo completo: gasto simple

Usuario:
"Hoy pagué 80 mil en una cena con mi novia."

        ↓

Agente interpreta:

- fecha: hoy
- categoría probable: Restaurantes
- monto: 80.000
- contexto: gasto compartido
- creador del registro: usuario
- pagador: usuario

        ↓

Agente consulta reglas/contexto.

        ↓

Backend calcula reparto.

        ↓

Agente:

"Entiendo: cena de $80.000, pagada por ti y
compartida 50/50. ¿La registro?"

        ↓

Usuario:
"Sí."

        ↓

Backend valida y persiste.

        ↓

Agente:

"Listo. Registré la cena por $80.000.
Tu parte es $40.000."

# 23. Ejemplo completo: factura

Usuario
│
│ fotografía
▼
WhatsApp / Web
│
▼
Backend
│
▼
Storage
│
▼
Agent
│
▼
OpenAI
│
▼
Productos detectados
│
├── Arroz → Alimentación
├── Detergente → Aseo
├── Cerveza → Ocio
└── Comida gato → Mascotas
│
▼
Reglas de reparto
│
▼
Propuesta
│
▼
Usuario confirma
│
▼
Backend
│
▼
PostgreSQL

# 24. Límites del agente

El agente no será responsable de:

definir las reglas financieras del sistema;
realizar cálculos financieros críticos por sí mismo;
modificar directamente la base de datos;
administrar usuarios;
administrar permisos;
ejecutar SQL arbitrario;
decidir políticas de seguridad;
almacenar secretos;
actuar como fuente de verdad;
sustituir los controles del backend.

Su responsabilidad es interpretar, coordinar y comunicar.

# 25. Principios de diseño

## 25.1 El agente interpreta, el backend ejecuta

El LLM decide qué necesita hacer.

El backend determina cómo hacerlo de manera segura y consistente.

## 25.2 Herramientas pequeñas y específicas

Cada herramienta debe representar una acción de negocio clara.

Se evitarán herramientas excesivamente genéricas.

## 25.3 Confirmación antes de operaciones sensibles

Las operaciones que puedan modificar significativamente los datos requerirán confirmación explícita cuando exista riesgo de error.

## 25.4 No inventar información

Cuando el agente no tenga suficiente información deberá preguntar o utilizar una herramienta.

No debe completar datos financieros críticos mediante suposiciones.

## 25.5 Menor fricción posible

El agente debe minimizar preguntas y pasos innecesarios.

La calidad de la experiencia se mide no solo por la precisión, sino también por la facilidad de completar una operación.

## 25.6 Fuente de verdad única

Los datos persistidos en PostgreSQL representan la información oficial del sistema.

El contexto conversacional y las respuestas del modelo no sustituyen esa fuente de verdad.

# 26. Alcance del agente en el MVP

El agente deberá soportar principalmente:

registro conversacional de gastos;
registro conversacional de ingresos;
consulta, edición y eliminación de ingresos;
interpretación de gastos;
análisis de facturas;
categorización;
aplicación de reglas de reparto;
confirmación de operaciones;
consultas sobre gastos;
consultas sobre balances;
consultas agregadas;
respuestas en lenguaje natural.

Funcionalidades avanzadas como:

planificación financiera compleja;
predicciones sofisticadas;
asesoramiento financiero;
integración bancaria;
automatizaciones complejas;
agentes autónomos de larga duración;

quedan fuera del alcance del MVP.

# 27. Criterio de evolución

Antes de agregar una nueva capacidad al agente se deberá evaluar:

¿Reduce la fricción?
¿Aporta valor real al usuario?
¿Puede implementarse mediante una herramienta controlada?
¿Introduce un riesgo innecesario?
¿Es necesaria para el MVP?

Si no es necesaria para demostrar el valor central de HouseMate AI, deberá posponerse.

# 28. Resumen

El agente de HouseMate AI será una capa inteligente que conecta al usuario con las capacidades del sistema.

Su función será:

INTERPRETAR
↓
DECIDIR
↓
UTILIZAR HERRAMIENTAS
↓
RECIBIR RESULTADOS
↓
COMUNICAR

Mientras que el backend será responsable de:

VALIDAR
↓
CALCULAR
↓
AUTORIZAR
↓
EJECUTAR
↓
PERSISTIR

Esta separación permite que HouseMate AI aproveche las capacidades de IA sin convertir al LLM en una fuente de verdad ni delegar en él operaciones financieras críticas.

### Perspectiva personal de Agent (C3.5)

El contexto financiero controlado identifica el hogar individual mediante su asociación estructural. Las lecturas personales generan `GET_PERSONAL_FINANCES` y delegan en las RPC de 0075, con identidad derivada de la sesión Web o de una receipt WhatsApp VERIFIED y vigente. No se suministra un identificador de usuario desde el modelo. La fuente canónica incluye atribuciones activas e históricas elegibles, excluye cuotas de gasto cero y no limita los agregados por número de movimientos. El resultado económico es ingresos propios menos gastos atribuibles. El filtro de origen admite un nombre autorizado inequívoco; los resultados recientes se limitan a seis. Las escrituras conservan la propuesta de destino individual con pagador/titular actor y distribución del 100%; los hogares colectivos mantienen sus herramientas. La selección válida WhatsApp persiste, con hogar individual como valor inicial cuando no existe selección elegible. Esta selección es independiente de Web.

### Precisión de consultas (C4.3.1)

Agent conserva la intención de gasto, ingreso o resultado económico al presentar el resumen de un período. Las expresiones temporales relativas inequívocas se resuelven en el servidor en America/Bogota, con semanas lunes–domingo e intervalos inclusivos; las fechas históricas explícitas conservan su alcance. Los nombres de categoría se normalizan y su nivel se resuelve de manera determinista con la taxonomía autorizada o las agrupaciones personales activas e históricas, respetando una especificación explícita de nivel. Una coincidencia ambigua requiere aclaración. Los importes siguen siendo calculados por las consultas existentes. Las consultas personales con nombre de categoría requieren dos agrupaciones autorizadas y la consulta filtrada, más el catálogo aplicable; no añaden llamadas al modelo.

### Vigencia de integraciones (H0)

El adaptador de Agent utiliza `gpt-6-luna` en la API Responses, con `reasoning.effort = none`, manteniendo los contratos de herramientas y las decisiones deterministas de C4.3.1. El adaptador de extracción de recibos existente utiliza el mismo modelo. El adaptador WhatsApp utiliza Graph API `v25.0` y conserva el contrato de mensajes, la verificación de firma, la identidad y el flujo de confirmación. Zod `4.6.7` se declara como dependencia directa.

Referencias oficiales: [retiros OpenAI](https://developers.openai.com/api/docs/deprecations), [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [versiones Graph](https://developers.facebook.com/docs/graph-api/changelog/versions), [aviso Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).

### H0.1.1 — Captura y presentación de movimientos

La fecha omitida se resuelve con el reloj del servidor y `America/Bogota` al capturar el movimiento; una fecha explícita inválida o ambigua queda pendiente. La fecha resuelta permanece en el borrador/propuesta. El pagador por defecto es el actor autenticado. Un hogar con un único integrante ACTIVO usa una cuota propia del 100%; en hogares con varios integrantes, la falta de distribución requiere aclaración, sin generar una propuesta financiera. `50/50` o `a medias` se resuelven para dos integrantes, y un reparto asimétrico sin titularidad explícita pide nombres. `Pagado 50/50` exige aclarar el pagador único y después el reparto económico. No se modifica el destino ni se admiten múltiples pagadores. Los porcentajes deben satisfacer la suma exacta y la elegibilidad vigente. La distribución se conserva en los estados de borrador existentes, con los demás datos resueltos.

Las propuestas de Agent requieren microcategorías activas. Una macro explícita sin evidencia de microcategoría abre el catálogo autorizado correspondiente, incluso si el modelo sugiere otra microcategoría. Las confirmaciones Web y WhatsApp muestran hogar, pagador/titular y, para gastos, las cuotas por participante con porcentajes y valores derivados del mismo calculador monetario empleado por Expense. Se mantienen confirmación, idempotencia, fencing y autorización existentes. No se requiere nueva migración.

En la captura de ingresos, un concepto explícito indicado mediante «por concepto de» constituye una descripción válida y se conserva aunque el modelo omita ese campo. La selección de una macro reconocida presenta sus microcategorías. Una solicitud completa de movimiento repetida durante la selección de microcategoría mantiene el borrador activo y solicita terminarlo o cancelarlo. Se rechazan candidatos de categoría que expresen operaciones financieras, incluso si estaban previamente almacenados. Las preguntas por distribución identifican a los integrantes activos del hogar.

### H0.1.2 — Cancelación y presentación del reparto

Los comandos completos de cancelación se reconocen antes de interpretar una nueva operación. En ausencia de borrador o propuesta se devuelve una aclaración informativa sin campos pendientes, sin llamada a OpenAI ni escritura. Una captura activa se elimina mediante el control de versión vigente y una propuesta pendiente conserva su rechazo autorizado. El menú de hogares de WhatsApp mantiene su cancelación propia sin alterar la selección.

Los mensajes de reparto presentan el importe de la captura, los integrantes activos autorizados y ejemplos explícitos. El ejemplo 50/50 solo se ofrece para dos integrantes identificables. Cuando la distribución se resuelve y falta elegir categoría, se muestran las cuotas con el calculador monetario compartido antes del menú. Web presenta los encabezados en negrita y WhatsApp usa su sintaxis nativa. No se cambia el cálculo, la persistencia ni la confirmación financiera.

### H0.1.3 — Confirmaciones repetidas

Los comandos afirmativos completos mantienen la prioridad de las solicitudes contextuales de categoría, propuesta activa y captura incompleta. Si no hay trabajo pendiente, se consulta únicamente la propuesta terminal más reciente de la conversación, actor, hogar y canal autorizados. Web conserva su RPC autenticada y WhatsApp selecciona el resultado terminal directamente con los mismos filtros de identidad, orden de resolución y límite de una propuesta. Se exige el identificador financiero persistido y una lectura autorizada satisfactoria para presentar el mensaje de gasto o ingreso ya registrado. Si el ingreso se eliminó y la propuesta conserva el estado completado, se informa que el resultado ya fue procesado y no está disponible para verificarlo. Un fallo de hidratación conserva el tratamiento de error existente. Una propuesta rechazada permanece terminal y una conversación sin propuesta identificable recibe una aclaración sin campos pendientes.

Los mensajes personalizados se devuelven a ambos canales sin invocar OpenAI ni crear movimientos adicionales. No se registra un historial conversacional adicional: la evidencia de reiteración es la última propuesta terminal del contexto actual o su identificador asociado ya conocido. La confirmación atómica, el fencing y la idempotencia permanecen intactos.

### H0.1.4 — Edición de propuestas pendientes

Las correcciones se aplican sobre la propuesta activa del actor, hogar, conversación y canal controlados. El contrato de extracción usa una lista de cambios explícitos. El servicio conserva los datos omitidos, resuelve fechas en Bogotá, categorías contra el catálogo y participantes contra las membresías activas. La descripción opcional del gasto se puede eliminar expresamente; el ingreso conserva una descripción obligatoria para Agent. El texto introducido como descripción literal no se interpreta como otra instrucción. El modelo financiero de Agent conserva distribuciones porcentuales, por lo que no admite montos fijos como una modalidad independiente. Los valores de las cuotas se obtienen del calculador vigente y se recalculan sobre el nuevo monto. Los cambios de hogar y tipo requieren cancelar y crear otra propuesta.

Una corrección incompleta conserva todos los datos operativos anteriores y registra en el JSON de la propia propuesta los cambios solicitados, el campo pendiente y, si corresponde, la macrocategoría. Se utiliza el wrapper versionado de Web o el wrapper con evento y lease de WhatsApp. Una confirmación durante la aclaración devuelve el dato pendiente; el estado sobrevive a reinicios y recargas. Al completar todos los campos se elimina el marcador y se persiste una versión completa en una única actualización. El nuevo encabezado y la propuesta completa esperan una confirmación posterior. Una corrección que llega después de una operación terminal no modifica el movimiento.

La migración 0076 agrega un trigger privado que impide pasar una propuesta marcada de AWAITING_CONFIRMATION a COMPLETED. El error SQLSTATE 55000 revierte la transacción financiera, incluso ante una llamada directa a una RPC autorizada. El marcador se almacena dentro de la representación de Expense o Income y la persistencia financiera se valida con los contratos existentes. Web transmite la versión mostrada y el identificador como comprobaciones de coincidencia, nunca como fuente de identidad o autorización; si la vista quedó desactualizada o se recargó después de una edición, se presenta primero la nueva versión. WhatsApp conserva la serialización y fencing del evento y la revalidación de la versión de propuesta. No se agregan tablas ni privilegios.

### H0.1.5 — Navegación y resolución jerárquica del catálogo

Las propuestas iniciales y corregidas de ambos canales muestran el dato persistido de descripción o la etiqueta de presentación «Sin descripción». La etiqueta no se almacena como descripción.

Las coincidencias de categoría se identifican por nivel y ruta completa dentro del catálogo activo del tipo financiero correspondiente. Si coinciden una macro y una micro o varias micros homónimas, la captura conserva las opciones por ID y solicita elegir una. Una macro elegida abre su menú de microcategorías. Las opciones se revalidan antes de crear o corregir una propuesta. Una corrección ambigua se almacena en el marcador pendingCorrection existente y conserva el bloqueo de 0076 hasta completar el dato. Las consultas financieras respetan nivel y ruta explícitos; una coincidencia no inequívoca solicita aclaración.

Los comandos Ver categorías, Ver macrocategorías, Ver microcategorías de una macro, Buscar categoría y Ver catálogo completo se resuelven sin invocar el modelo. Las consultas de catálogo usan exclusivamente macros activas y micros con padre activo del mismo tipo. Los resultados se agrupan por tipo y macro; los catálogos extensos usan comandos textuales de página. Consultar el catálogo no escribe ni cambia el borrador, la propuesta, su versión o el hogar.

### H0.1.6 — Catálogo interactivo Web

La consulta completa de categorías de Agent Web conserva la respuesta textual de respaldo y agrega un catálogo estructurado de macros y micros activas por tipo de movimiento. El componente utiliza acordeones independientes, filtros y búsqueda local normalizada, con una a tres columnas según el ancho del contenedor. La navegación por categorías no ejecuta solicitudes adicionales ni modifica el hogar o la propuesta pendiente. El identificador y versión mostrados se conservan en memoria durante la consulta.

Agent Web conserva únicamente la última respuesta del intercambio. El catálogo consultado puede recuperarse tras recargar la pestaña y volver a Agent mediante sessionStorage, con clave por usuario autenticado y hogar autorizado. Las preferencias de visualización reinician al montar el componente y no se persisten en base de datos. Los mensajes sin catálogo estructurado siguen usando la presentación textual. WhatsApp conserva íntegramente su catálogo paginado y sus comandos directos.

Validación local H0.1.6: Agent 233 PASS, WhatsApp 62 PASS, HTTP 13 PASS, regresiones de catálogo y corrección en Web y WhatsApp PASS. Prueba Playwright con APIs simuladas y viewport de 375, 750 y 1280 px PASS, incluidos filtros, búsqueda, teclado, acordeones, recarga, respuesta textual histórica y conservación de propuesta. TypeScript y build con configuración versionada PASS, lint dirigido sin errores (tres advertencias preexistentes). Las capturas locales corresponden a datos sintéticos. Sin migraciones, dependencias nuevas ni llamadas al modelo.

### P4 · Consulta y simulación mensual
GET_BUDGET es una lectura determinista en conversation.service delegada a tools/budget.tool y budgets/agent-budget.repository. No es una herramienta de escritura ni acepta hogar, actor o importes calculados por el modelo. Las correcciones válidas y creaciones de gastos pueden incluir budgetNotice derivada de la propuesta persistida. Ver monthly-budget-core.md, P4.

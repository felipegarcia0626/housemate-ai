# HouseMate AI · P1 — Núcleo de presupuestos mensuales

Alcance local: database/migrations/0077_monthly_budgets.sql sobre el esquema hasta 0076.
No hay despliegue, migración remota, interfaz, endpoint HTTP, mensajes de Agent, jobs ni cambios del libro financiero.
La lista permitida de este incremento se completa con tests/monthly-budgets.sql, tests/budget-concurrency.cjs,
scripts/run-sql-tests.cjs, este contrato y la referencia del modelo de datos.

## Alcance y permisos

El alcance es el UUID del hogar **como recurso autorizado**. Nunca se toma una identidad o tipo de perspectiva de la solicitud.
La asociación individual_owner_user_id de 0071 determina el alcance PERSONAL, aun si cambia la etiqueta visible.
Un hogar sin asociación es COLLECTIVE incluso si provisionalmente queda con un solo miembro.
El mismo gasto puede aparecer en dos perspectivas, pero los planes y sus reglas son independientes.

Se comprobó la restricción de roles OWNER/MEMBER de 0030 y el control OWNER activo en la gestión de membresías y transferencia de 0035/0072.
La RPC revalida auth.role() authenticated, auth.uid(), correo no vacío y confirmado, tb_users y pertenencia ACTIVE.
En el colectivo OWNER gestiona y OWNER/MEMBER consultan. En el individual solo su titular estructural con membresía OWNER activa.
No se reciben actor ni miembro en los contratos. En una futura integración HTTP, la ruta deberá obtener el destino mediante el contexto controlado y no aceptar el hogar del cliente como autoridad.
El error 42501 es común para destino desconocido, ajeno o no autorizado. Revocación y pérdida de elegibilidad se comprueban en cada llamada.
La escritura bloquea en modo compartido el hogar y la membresía del propietario y revalida el acceso. Las lecturas STABLE usan una única instantánea de la sentencia.

RLS habilitado y sin privilegios directos de aplicación sobre los planes ni sus reglas. Solo authenticated puede ejecutar las dos RPC de negocio.
Los auxiliares son privados. Las RPC SECURITY DEFINER fijan search_path a pg_catalog,pg_temp y califican las relaciones de aplicación y Auth.
No se agregan permisos financieros, identidades externas ni privilegios del Agent.

## Persistencia y periodos

PostgreSQL 15 o superior. Dos relaciones, sin duplicar movimientos:

- tb_budget_plans identifica la plantilla por month_start NULL o el mes por su primer día. UNIQUE NULLS NOT DISTINCT protege ambos casos por household_id.
  Guarda estado, versión, versión de plantilla de origen, método, base manual y regla/importe de ahorro opcional.
- tb_budget_allocations pertenece a un plan. La clave (plan_id,category_id) impide repetir categoría.
  Guarda regla, valor, límite efectivo y presentación de categoría y macro al asignar. Los IDs referencian el catálogo real.
  Las claves únicas soportan lecturas por hogar y mes, y por plan y categoría. Sin índices preventivos adicionales.

El mes financiero de Bogotá va del día 1 incluido al primer día del siguiente mes excluido, expresado como fecha final inclusiva para las funciones existentes. Se usan expense_date e income_date, incluso en históricos. La fecha del servidor determina el cierre en America/Bogota.
Solo se guarda el mes corriente o futuro. Un mes anterior es de consulta, incluso sin plan. No hay rollover, creación implícita al consultar ni edición retroactiva de planes cerrados.
El histórico guarda la configuración por periodo, no todas las revisiones internas del mismo mes. Los cambios reales retroactivos se reflejan en el consumo.

Los nombres ya asignados sobreviven a renombres o desactivaciones. Se conserva además el nombre de la macro de cada micro. El identificador es la clave financiera; la etiqueta nunca se usa para sumar. El catálogo y los consumos sin regla propia pueden mostrar nombres vigentes o los de la atribución conservada.
Al reemplazar el plan o copiar una plantilla se exige elegibilidad actual de todos los conceptos. Una regla inactiva debe quitarse o sustituirse explícitamente antes de volver a guardar.
El catálogo tipado admite solo gastos activos MACRO sin padre o MICRO con padre MACRO activo de gastos. No se asignan ingresos, categorías heredadas sin nivel ni categorías inexistentes.
No hay límites derivados sobre categorías ausentes. El monto cero es un límite efectivo. Borrar una regla consiste en omitirla del reemplazo completo.

## Contrato SQL

- public.fn_budget_read(p_household uuid, p_month date) → jsonb. p_month NULL consulta plantilla sin movimientos y retorna SQL NULL si no existe.
  El mes sin plan devuelve NONE y versión "0", con reales accesibles sin presupuesto.
- public.fn_budget_save(p_household uuid, p_month date, p_version bigint, p_config jsonb) → jsonb con id, version (cadena), status y created.
  p_version=0 crea. Una edición indica la versión exacta que el cliente leyó y envía la configuración completa, incluida la lista de asignaciones.
  La plantilla usa mes NULL y estado TEMPLATE. Un mes admite DRAFT o ACTIVE.
- Con mes no nulo, versión cero y p_config SQL NULL se copia la plantilla a DRAFT. La copia toma una sola versión, conserva criterio e importe efectivo, guarda template_version y es independiente.
  Si ya hay un plan mensual se devuelve el existente sin incrementarlo ni mezclar plantillas. Un cambio de plantilla solo afecta materializaciones futuras.
  Para modificar el mes se debe enviar el contenido completo con la versión actual. La lectura no ejecuta una escritura.

Ejemplo de configuración para un mes, con identificadores obtenidos del catálogo de gastos del entorno autorizado:

~~~json
{
  "method":"MANUAL", "base":"4000000.00", "status":"ACTIVE",
  "saving":{"kind":"PERCENT","value":"15.00"},
  "allocations":[
    {"category_id":"<uuid macro>","kind":"PERCENT","value":"20.00"},
    {"category_id":"<uuid micro>","kind":"FIXED","value":"150000.00"}
  ]
}
~~~

Alternativa sin base: {"method":"FREE","status":"ACTIVE","allocations":[]}. Solo admite reglas y ahorro fijos.
El ahorro se omite o se envía como null para eliminarlo. Las líneas usan FIXED o PERCENT con valor de 0 a 100 para porcentajes. Todos los porcentajes se aplican al ingreso esperado, nunca al padre ni a los ingresos reales.
La base MANUAL se guarda por decisión explícita. El discriminador de método y la base congelada permiten añadir otras fuentes en P3; hoy no se calcula ni se acepta promedio o ingreso conservador.
Importes COP numeric(14,2), hasta 999999999999.99, sin coma flotante. Valores de entrada no negativos, dos decimales como máximo; redondeo PostgreSQL numeric a centavos por línea y ahorro (mitad positiva hacia arriba). Los totales suman importes efectivos ya redondeados. Usar cadenas decimales en los clientes para conservar precisión.

Guardar reemplaza el conjunto de reglas atómicamente, con bloqueo de plan, control de versión y comprobación de duplicados. Una excepción revierte también los cambios de cabecera. No se leen consumos para aceptar escrituras ni se crean triggers en gastos, ingresos, distribuciones o propuestas.
Errores: 42501 acceso, 22023 reglas/periodo inválidos, 23514 exceso al activar, 40001 versión obsoleta o carrera de alta, P0002 falta plantilla. UUID y números mal formados pueden devolver 22P02 o 22003. Los adaptadores posteriores deben sanitizar errores y recargar antes de conciliar una versión obsoleta. Una actualización fuera de vigencia nunca se reenvía ciegamente.

## Cálculo de una lectura

La perspectiva personal llama a fn_personal_history_rows de 0074, con la identidad de sesión, sin restringir a un hogar de origen.
Reutiliza las cuotas de distribución vigentes, los ingresos propios, las instantáneas de 0072, la supresión individual, la prioridad de la atribución activa al volver y la exclusión de participaciones cero. No deriva importes del pagador.
La colectiva usa fn_household_dashboard_aggregate de 0074, que agrega ingresos del hogar y gastos confirmados por valor total, incluyendo la atribución de ítems y el remanente de cabecera de ese contrato. En personal se respeta la categoría del movimiento de la fuente canónica sin inventar distribuciones por ítem.

El gasto atribuido se agrupa por categoría y padre. Una imputación directa a la macro se suma una vez junto a sus micros. Cada límite se compara independientemente con su consumo.
Si hay regla macro, su importe reemplaza a sus micros en el total asignado. Si falta, se suman las micros presupuestadas de esa rama.
La cobertura se decide con EXISTS en la categoría o su padre, incluso con límite cero. El exceso sobre un límite sigue siendo gasto cubierto. El consumo de micros sin límite se incluye en la macro y no es una reserva. La suma de micros que supera un límite macro señala inconsistent sin inflar el total ni bloquear escrituras.

Campos del resultado, importes y porcentajes como texto decimal:

- household_id, scope, month, status, version, template_version, method; expected_income y actual_income son independientes.
- saving_kind, saving_value, planned_saving, assigned, unassigned = ingreso previsto menos asignado y ahorro. FREE no inventa un saldo. Un DRAFT admite exceso y muestra el valor negativo; ACTIVE lo rechaza si hay base.
- actual_expense, covered, uncovered (real menos cubierto) y uncategorized (subconjunto sin categoría). No sumar nuevamente los subtotales de las ramas.
- global compara asignado con consumo cubierto. categories incluye catálogo activo, límites históricos y actividad. Cada fila informa id, name, parent_id, level, active, kind, value, micro_assigned e inconsistent, además de las métricas.
- Métricas: limit, spent, available (límite menos gasto, puede ser negativo), used_percent y state. Sin límite UNBUDGETED. Con límite positivo AVAILABLE por debajo de 80%, NEAR_LIMIT desde 80%, REACHED en 100%, EXCEEDED por encima. La comparación usa valores exactos antes de redondear el porcentaje visual. Con límite cero, cero consumido es REACHED, gasto positivo EXCEEDED y porcentaje null. La plantilla no computa gasto real.
- La lectura del borrador muestra una simulación de sus propias reglas. NONE no impone límites. La meta de ahorro no genera un ingreso, transferencia o gasto.

## Validación local y límites


Ejecución acreditada solo sobre PostgreSQL desechable del runner supervisado de Windows. En PowerShell, desde el repositorio:

~~~powershell
$env:HOUSEMATE_SQL_SKIP_MASS_BENCHMARK='1'
npm run test:sql
~~~

El runner conserva los puntos de control y la exclusión sellada de 0063. Tras 0068 aplica en orden las migraciones posteriores y ejecuta el fixture de cada hito. 0077 sigue a la prueba de corrección pendiente 0076. Solo se omite el bloque masivo ya validado de 0074. Resultado final 215 líneas PASS del runner, no 215 casos presupuestales. Salida 0, identidad local verificada, proceso supervisado cerrado y directorio temporal retirado. Pasaron 0069, 0071, 0072, 0073, 0074 funcional, 0075, 0076 y 0077 en sus checkpoints, además de las pruebas de integridad financiera anteriores.

El SQL de P1 se ejecuta en BEGIN/ROLLBACK. Hay pruebas de permisos efectivos, autorización denegada, catálogo inválido, sobreasignación, mes cerrado, duplicados, versiones y deshacer íntegramente un reemplazo inválido. Los datos son sintéticos. Se probaron expresamente estos oráculos:

| Comprobación | Esperado y observado en COP |
| --- | ---: |
| Base manual frente a ingreso propio real inicial | 4.000.000 / 3.500.000 |
| Ahorro 15%, asignado, sin asignar | 600.000 / 1.400.000 / 2.000.000 |
| Alimentación, gasto y disponible | 520.000 / 280.000 |
| Domicilios, disponible | −15.000 |
| Cafeterías, disponible | 60.000 |
| Gasto inicial cubierto y disponible global | 520.000 / 880.000 |
| Gasto pagado por otro integrante, colectivo / cuota propia / tercero con 0% | 200.000 / 100.000 / 0 |
| Tras añadir gasto directo macro, movimiento sin categoría y micro sin límite aplicable, real / cubierto / descubierto | 960.000 / 920.000 / 40.000 |
| Del descubierto, sin categoría | 10.000 |
| Disponible en Alimentación tras el gasto directo | −20.000 |
| Después de redistribuir 25/75 la operación ajustada de 240.000, cuota propia | 60.000 |
| Ahorro 10% de 0,05 | 0,01 |

Se verificaron también límite cero, meta fija, ausencia de regla, ramas sin macro asignada, 80%, 100%, exceso, desactivación y renombre, reversión de errores, modificación de la plantilla sin arrastre retroactivo, transición de mes, actualización de importe/fecha/categoría/distribución, eliminación, salida, remoción, supresión y reingreso, baja de elegibilidad y cambio de titular. Una primera prueba detectó que sumar un gasto directo a la macro y los de sus hijas podía devolver dos filas de esa macro. El agrupamiento final por ID reúne ambas fuentes antes de construir el detalle. El fixture añadió después un miembro de cuota cero y se corrigió el cambio de reparto de la prueba para conservarlo exactamente en cero. El candidato final pasó la suite completa indicada.

El arnés de contención usa el mismo clúster y clientes con identidad de servidor validada. El observador acredita esperas con pg_blocking_pids. Dos altas desde plantilla devolvieron el mismo ID y una única creación. Dos reemplazos con versión 1 produjeron una versión 2 y un conflicto 40001. Se confirmó por conteo que existe un solo plan mensual. El setup y los commits de la carrera solo existen en esa base local descartada por el supervisor.

Muestra acotada de 240 gastos de 1,23 en 28 fechas en otro mes: 295,20 cubiertos sobre 300, consumo 98,40%. Tiempo observado dentro de PostgreSQL en la última corrida: 6,954 ms. Tamaño del JSON en texto: 32.755 bytes. Incluye detalle de catálogo y no entrega filas financieras individuales. Medición descriptiva de una lectura local con fixture sintético, no p95, SLA, ni estimación de capacidad remota.

TypeScript, sintaxis Node y ESLint dirigido al runner y a la prueba concurrente sin errores. Prettier dirigido al nuevo arnés conforme. Sin cambios de Next, contratos HTTP, dependencias o lógica de Agent.

### Decisiones de operación y siguientes límites

La lectura no inicia el mes automáticamente: la acción explícita de materializar evita programadores y respeta los accesos de solo lectura. El mes materializado conserva las reglas incluso después de editar la plantilla. El historial de atribuciones anterior a 0072 conserva las limitaciones originales de recuperación; no se reconstruye a partir de pagos. Un hogar retirado deja de ser consultable. El borrado físico del hogar elimina sus planes dependientes, nunca los de otro hogar ni los movimientos de origen. Una reasignación futura del árbol de categorías requeriría definir qué jerarquía usar para consumos vivos modificados; P1 no habilita reclasificación del catálogo.

Para P2 quedan la integración con contexto HTTP, las vistas de consulta y edición, la elección explícita entre plantilla y periodo, la presentación de borradores, incoherencias y conflictos, y pruebas con sesión real. P3 queda limitado aquí a la posibilidad de ampliar el discriminador de fuente de ingreso y persistir su referencia mensual. La aplicación remota de 0077 requiere una autorización posterior independiente.


## P2 — Presupuestos en la aplicación local

La pestaña Presupuestos de app/page.tsx conserva el hogar activo. El contexto resuelto en el servidor delimita el acceso. Ver el contrato P2 en api_contract.md. El adaptador app/api/budgets/route.ts delega validación, lectura y escritura en modules/budgets. La comprobación del rol sobre la membresía activa sirve para la interfaz y para rechazar cambios incompatibles. Las RPC reciben la sesión del usuario y vuelven a verificar sus permisos. El selector utiliza categorías de gasto elegibles. Los periodos pasados y las membresías de consulta se presentan en solo lectura.

BudgetModule en components/budgets ofrece Resumen, Categorías y Configuración. El resumen separa gastos cubiertos y descubiertos. El remanente global descuenta únicamente el gasto cubierto. La búsqueda incluye los nombres de las micros y mantiene su jerarquía. La simulación de una edición usa centavos enteros y redondeo decimal antes de guardar. PostgreSQL determina los importes efectivos y el consumo. Las inconsistencias entre límites son avisos. El exceso frente al ingreso permite borrador y bloquea activación. Las acciones de plantilla y de periodo tienen versiones independientes. Ante conflicto se conserva la edición y se pide recargar. Salir con cambios exige confirmación.

### Evidencia y repetición local

- PostgreSQL desechable mediante npm run test:sql con HOUSEMATE_SQL_SKIP_MASS_BENCHMARK=1. Pasaron 0076, 0077, monthly-budgets.sql, budget-concurrency.cjs y budgets-http.cjs. El fixture financiero verificó cambios retroactivos, distribuciones, ingresos, histórico, supresión y aislamiento. Los handlers reales con rol SQL authenticated acreditaron $1.400.000 asignados, $600.000 de ahorro, $2.000.000 sin asignar y $520.000 cubiertos. Sesión Web, transporte RPC y catálogo de edición simulados. Las funciones financieras y bloqueos se ejecutaron en PostgreSQL real.
- Playwright con HOUSEMATE_C3_EDGE=1 y npx playwright test --config=playwright.readonly.config.cjs tests/e2e/personal-finances.mocked.spec.cjs -g "P2 presupuestos" reproduce el recorrido con API simulada. Genera las capturas en test-results/readonly. Se comprobaron 375, 750 y 1280 px, navegación, cálculo porcentual con redondeo, límites, ahorro, borrador, activación, plantilla, conflictos, cambios sin guardar, permisos y errores. Pasaron también las regresiones de dashboard móvil y catálogo interactivo. Las capturas usan cifras sintéticas distintas del oráculo SQL para mostrar gastos descubiertos y excesos.
- TypeScript y build de producción aprobados. ESLint dirigido sin errores y con tres advertencias de hooks en app/page.tsx. Sin dependencias ni migraciones adicionales.
- Para aceptación con sesión real hace falta un entorno de desarrollo Supabase local con 0077 y catálogo de gastos. Revisar Mis finanzas y un hogar colectivo, comparar resumen con categorías, guardar varios límites, actualizar una plantilla y abrir un mes vacío antes de copiarla. Queda por verificar el circuito real de cookies, Auth y PostgREST. La aplicación remota de 0077 continúa pendiente. P3 podrá incorporar bases históricas de ingresos.

## P3 · Referencias históricas locales

Alcance permitido: 0078_budget_history.sql, ruta y servicio/repositorio de budgets, componentes y estilos de presupuestos, runner SQL, budget-history.sql, budgets-http.cjs, budgets-browser.cjs y documentación de contrato, modelo y núcleo. Sin cambios en 0077 ni en el registro financiero.

La RPC estable fn_budget_history(uuid,date,integer,uuid[]) exige fn_budget_scope con permiso de administración. Únicamente authenticated tiene ejecución desde la API. Usa fn_personal_history_rows de 0074 para cuotas, ingresos propios, historia y supresiones. En colectivo aplica los predicados del dashboard al hogar activo, incluido el estado confirmado de gastos. El historial solo se solicita al abrir el diálogo o recalcular. No se entrega descripción libre ni identidad del pagador. El componente se ofrece a propietarios en meses editables, fuera del editor de plantilla.

El extremo superior exclusivo es el menor entre el inicio del mes consultado y el inicio del mes actual de Bogotá. Las ventanas de 3, 6 y 12 meses terminan el día anterior. El inicio elegible se aproxima con el primer mes que contiene un movimiento autorizado anterior al corte. Ese mes puede estar parcialmente registrado. Todos los meses posteriores sin registros cuentan como cero. Las exclusiones expresas por ID solo restan ingresos del cálculo de referencia, conservando el calendario. Cambiar ventana avisa y reinicia exclusiones. El mínimo de tres meses permite promedio aritmético y mediana (media de los dos centrales si son pares). Con seis meses se ofrece también el percentil 25 de rango más próximo, posición techo(n/4) ordenada desde 1. Cálculos numeric con redondeo a centavos. Son reglas de producto y dependen de registros completos.

Cada gasto aporta a su categoría y su padre. El promedio por mes elegible determina el monto de referencia. Se muestran macros activas con consumo positivo y hasta cinco micros por promedio descendente, desempate por UUID, que alcancen 10 % de la macro, dos meses de presencia o variación absoluta de 30 % frente a la ventana anterior completa. Una referencia cero o incompleta deja la variación sin determinar. La participación usa todo el gasto, incluso la porción sin categoría. La selección inicial es vacía. Completar conserva los límites existentes, reemplazar afecta solo seleccionados. Se reutiliza la previsualización de P2 para ahorro, porcentajes existentes, exceso y jerarquía. El editor permite cambiar las sugerencias antes de guardar.

Decisión de persistencia: copiar la base como ingreso manual y los límites como importes fijos. Solo el guardado explícito de 0077 fija el resultado. Una edición retroactiva de movimientos puede cambiar la próxima consulta, nunca el valor guardado. Se muestran las referencias durante la revisión. No se guarda el método histórico ni la lista de ingresos excluidos en el plan, evitando replicar referencias privadas. P4 puede evaluar conservar metadatos de procedencia si se necesita explicar meses ya cerrados. El historial anterior al primer registro y al inicio de la conservación histórica no se reconstruye. El cálculo busca el comienzo verificable sobre los movimientos elegibles y devuelve los ingresos de la ventana para exclusión individual. No hay prueba de volumen masivo.

Validación local: PostgreSQL desechable, runner con benchmark masivo omitido. Pasaron 0076–0078, P1 y concurrencia, pruebas SQL de historial y HTTP P2/P3 con sesión y transporte simulados. Ingresos sintéticos 100, 0, 200, 300, 400 y 5000 dan media 1000, mediana 250, P25 100. Excluir 5000 produce media 166,67. Dos cuotas de 100000 en seis meses producen promedio 33333,33 frente a 200000 colectivos por gasto. Probados corte, historia, supresión y revocación. Edge con datos simulados verifica selección, exclusión, incorporación parcial, ausencia de guardado automático y P2. Capturas historia-escritorio e historia-movil. TypeScript, lint dirigido y build aprobados.

P5: validar cookies, Auth y PostgREST reales. Docker CLI disponible sin motor local accesible, sin Supabase CLI ni PostgREST en PATH. No se instaló infraestructura ni se aplicaron 0077–0078 en remoto.

## P4 · Presupuestos mediante Agent Web y WhatsApp (local)

Lista permitida: modules/agent/{agent.types.ts,conversation.service.ts,tools/budget.tool.ts}, modules/budgets/agent-budget.repository.ts, app/page.tsx, modules/whatsapp/whatsapp.service.ts, migración local 0079_agent_budget.sql, scripts/run-sql-tests.cjs, tests/agent-budget.sql, arneses phase-4-agent-functional, phase-4-whatsapp-functional y phase-6-agent-http-functional, y secciones P4 de arquitectura de Agent, seguridad, API, modelo y núcleo presupuestal.

El servicio de conversación resuelve la consulta GET_BUDGET antes de interpretar capturas y comandos de propuestas. No llama al modelo ni envía el plan a OpenAI. Consulta un mes calendario del hogar activo; financialToday y relativeFinancialPeriod sitúan el reloj en Bogotá. Un rango no mensual requiere concretar el mes. En el diálogo se usan rutas completas del catálogo del plan para homónimos. Una aclaración es textual y se reformula la pregunta completa, sin registrar un menú numérico. Los resúmenes priorizan tres alertas y las listas específicas devuelven hasta diez coincidencias. Solo el plan ACTIVE produce proyecciones operativas. NONE y DRAFT tienen respuestas distintas.

Se usa fn_budget_read de 0077 para ambas perspectivas. El global consume exclusivamente gasto cubierto. En cada proyección se suman centavos a la macro y micro aplicables independientemente y al global cubierto una vez. Las comparaciones se hacen con enteros sin redondear los porcentajes mostrados. Una cuota personal explícita determina el incremento individual, en colectivo se aplica todo. Si el reparto no identifica la parte propia o requiere resolver un centavo residual se pide precisión. Una simulación sin categoría solicita el dato. La simulación no es una propuesta. Ejemplo sintético: 70.000 usados sobre 100.000 y una compra de 80.000 a medias implican 110.000 personales proyectados, exceso de 10.000. En colectivo con esos mismos límites y consumo serían 150.000 y exceso de 50.000.

Las advertencias se añaden en la presentación, tras recuperar la propuesta de gasto con su titular, hogar, estado, versión y corrección pendiente controlados. Se usa la fecha de gasto y el reparto persistido. El propietario individual debe ser el único integrante con 100 %. En colectivo el importe completo se consume aunque el pagador sea otro. No se modifica el payload. Los estados 80 %, 100 % y exceso se comparan con los importes exactos. Los avisos agrupados son instantáneas sin reserva. Fallar al leer el presupuesto no invalida la propuesta. Las consultas no resuelven borradores, correcciones ni confirmaciones. Una edición presupuestal requiere el editor Web.

0078 devuelve las referencias temporales; 0077 guarda el importe aceptado, sin un lugar versionado para método estadístico, tamaño de ventana y número de muestras. Se difiere la procedencia para no alterar la configuración atómica, materialización y contratos de guardado por información opcional. No se duplican movimientos o exclusiones.

### Evidencia y pendientes para P5

SQL local desechable, npm run test:sql omitiendo el benchmark masivo. Pasaron 0076–0079, versiones concurrentes, historial de P3, HTTP P2 y fixture agent-budget.sql que reutiliza la transacción 0075. Para diciembre de 2026, ingreso 3.500.000, gasto atribuible 600.000 y cobertura de 400.000 sobre 500.000 (80 %) coinciden en Web y evento vinculado WhatsApp. Comprobados privilegios, restauración de identidad, epoch obsoleto y revocación del vínculo. JWT, evento y registros son fixtures locales. No se probaron proveedores externos.

Node: phase-4-agent-functional.cjs con --p4-budget, --h013, --h014 y --h015 por separado. Los dos canales reutilizan el servicio con reloj y lectores simulados. Casos dirigidos incluyen cambio de periodo, umbrales, categoría ambigua, proyección de dos niveles, exclusión de doble conteo, bloqueo 0076, consulta intercalada y fallo al corregir. Regresión ordinaria 233 PASS, WhatsApp 63 PASS y HTTP 14 PASS (adaptadores simulados). TypeScript y compilación de producción local aprobados. Lint dirigido sin errores, tres avisos previos en app/page.tsx.

P5 requiere aplicar bajo autorización 0077, 0078 y 0079 en orden, verificar ACL y contrato de eventos desde sesión independiente y probar Auth/cookies/PostgREST reales. Después comparar el mes y las categorías del editor con ambos canales en Mis finanzas y en un hogar colectivo, incluyendo un cambio de hogar y una aclaración de propuesta. La aceptación en canales reales y la publicación quedan pendientes.

## P5 · Integración de Presupuestos

Las menciones a «solo local» en P1–P4 describen los puntos de control previos. Esta sección prevalece para el paquete de publicación. Base inicial P5: fad4ea90c6e45de66dae04b310a6a841ce2d7e16. El identificador de publicación se obtiene del commit de integración que contiene este documento y de su estado Production en GitHub. La evidencia posterior de SHA y URL se conserva en el informe de ejecución para no provocar un segundo despliegue.

Supabase HouseMate, postgres, Session Pooler, verify-full y CA acreditada. Se reutilizó M1 VERIFIED_PAIR del 28 de diciembre de 2026 09:34:35 UTC, antigüedad 5,26 h al aplicar, comprobando hashes SHA-256 de los dos archivos. Se comprobaron la identidad, el hogar individual y su propietario, las huellas históricas 0069–0076 y los contratos anteriores. El catálogo previo contenía cero tablas y funciones presupuestales. Paquete UTF-8 con LF y SHA-256:

- 0077_monthly_budgets.sql · 4FDDC3CF9A8A918E818158350BDD5213FAC0A2654FF69B9FF6AD0E31938C7825
- 0078_budget_history.sql · F37FE5B9A46E1EDD3E84710ACF24563723376AD1440B5032E11FE463B89DECC5
- 0079_agent_budget.sql · B444B355D69F59FDBE1E0170776CBA5022D7FB334D7B8CD40C35D85FFE979C55

Controles de ejecución. Los intentos interrumpidos no dejaron objetos. Se comprobaron de nuevo por sesiones independientes. Se separó la RPC WhatsApp nueva de la huella de rutinas históricas, se unificó la comparación de filas y se comprobó la representación de search_path de PostgreSQL. Los cuerpos no cambiaron. La transacción final REPEATABLE READ ejecutó exclusivamente 0077, 0078 y 0079. El marcador P5_COMMIT_CONFIRMED se obtuvo después del COMMIT. Otra conexión READ ONLY confirmó los siete cuerpos, firmas RPC públicas, privilegios efectivos, dos tablas con RLS, cuatro claves externas, tres índices únicos válidos y continuidad. Las tablas nuevas estaban vacías antes de confirmar. Coincidieron los resúmenes de datos y rutinas preexistentes y la huella agregada de hogares, membresías, gastos, ingresos, distribuciones, atribuciones conservadas, categorías, usuarios y Auth. Ninguna entrada financiera sintética remota.

Validación. Se reutilizó PostgreSQL local real hasta 0079, con concurrencia, permisos y versionado. Se repitieron los recorridos dirigidos en Edge (dashboard y presupuestos), los casos P4 Web y WhatsApp, H0.1.3–5, Agent (233), WhatsApp (63), HTTP de Agent (14) y HTTP de Mis finanzas. En dos variantes locales adicionales del flujo de confirmación se simuló indisponibilidad o un exceso y se preservaron confirmación y repetición sin duplicación. TypeScript y build aprobados. Lint dirigido sin errores, tres avisos previos en app/page.tsx. Canales externos, identidad HTTP y PostgREST del arnés local simulados. En remoto Auth settings respondió 200 y la lectura PostgREST sin usuario devolvió 401/42501. Sin sesión del titular disponible en el ejecutor. La prueba real con cookies queda abierta. Si existe un presupuesto activo, la respuesta se calcula por el mes financiero. Si no, se distingue el estado vacío o borrador.

### Aceptación del propietario
1. Iniciar sesión en la aplicación publicada y abrir Presupuestos en Mis finanzas. Verificar GET /api/budgets?period=current 200, cambiar de mes y volver. Contrastar gasto propio con el dashboard.
2. Revisar un colectivo y comprobar el importe íntegro y las opciones según rol. Volver al contexto personal. Como propietario, comprobar sugerencias con una ventana de seis meses y descartarlas. La consulta no guarda.
3. Solo si se desea registrar configuración real, guardar un borrador con límite macro y micro, recargar y activar. Verificar que cada micro cubierta por la macro cuenta una vez. Comprobar que la plantilla no cambia el histórico.
4. En Agent Web y WhatsApp verificar el hogar activo en cada canal antes de preguntar «¿Cómo voy con mi presupuesto?» y «¿Qué pasa si gasto 80.000 en [ruta del catálogo]?». Verificar que la simulación no crea propuesta. Ante una propuesta legítima próxima al límite, corregir el monto, comprobar la advertencia y cancelar si no debe registrarse.

V1: Agent solo consulta. Los homónimos requieren ruta completa y los importes aprobados se conservan fijos. Se difieren método y exclusiones persistentes, arrastre de saldos, fondos, avisos programados, predicciones de cierre e integración bancaria. La validación técnica de publicación no sustituye la aceptación del propietario.

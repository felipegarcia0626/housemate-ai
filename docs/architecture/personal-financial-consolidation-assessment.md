# Consolidación financiera personal entre hogares

## 1. Resumen ejecutivo

**PERSONAL_CONSOLIDATION_NOT_IMPLEMENTED.** HouseMate permite participar en varios hogares y consultar cada uno por separado. El modelo conserva los datos necesarios para atribuir gastos e ingresos a un usuario dentro de cada hogar. La cadena de lectura actual toma un hogar activo y carece de consulta, API o pantalla que consolide esas atribuciones. Personal es un hogar dentro de esa cadena.

La revisión corresponde a `49a14cf`. Se usaron el repositorio, su historial local y datos sintéticos en memoria. El estado de mantenimiento sigue vigente. Se recomienda mantener la consolidación como mejora futura hasta que el propietario confirme su prioridad y el contrato del historial tras una salida.

## 2. Decisiones originales recuperadas

- El [PRD](../vision/02_PRD.md) y la [visión](../vision/01_Project_Vision.md) contemplan finanzas personales y compartidas. Esa intención general no define un agregado transversal, su autorización ni sus reglas históricas.
- Git acredita la incorporación de selección Web (`4db3821`), gestión multihogar (`3687b2d`), ciclo de membresía (`1b7e1ae`), aclaración de selección y estados (`6269085`) y selección WhatsApp (`16201d5`). La ventana del 19 al 24 de octubre recuperó `698ab22`, sobre categorías y normalización de importes en Agent. La búsqueda histórica de las expresiones de consolidación e historial personal en visión y arquitectura no recuperó una aprobación específica. El antecedente indicado por el propietario queda como propuesta reportada cuya especificación original no pudo recuperarse.
- El [modelo](data_model.md), [API](api_contract.md) y [contrato de Agent](agent_architecture.md) concretan atribución, compensación y consultas por hogar. No se encontró un contrato aprobado de reparto de ingresos ni de consolidación por Agent. Tampoco una decisión de congelar datos personales al dejar un hogar.
- La continuidad de Personal durante el rebuild se refiere a restaurar identidades y datos del hogar existente. El [runbook A3.41](a3-41-rebuild-runbook.md) no establece acceso financiero transversal tras abandonar otro hogar.

## 3. Arquitectura actual

La identidad Auth se asocia con `tb_users.auth_user_id`. `tb_household_members.user_id` enlaza la misma persona con identificadores de membresía distintos. La [migración inicial](../../database/migrations/0001_initial_persistence.sql) establece unicidad por `(household_id, user_id)`. La [0064](../../database/migrations/0064_provision_personal_household_owner.sql) bloquea la fila de usuario y crea un hogar con membresía OWNER/ACTIVE cuando el usuario carece de membresías; acepta el nombre como parámetro y si existe alguna membresía devuelve la más antigua. Esto acredita el bootstrap observado en código, pero no una identidad persistente de hogar Personal ni una restricción de exactamente uno por usuario en todos los estados.

El [contexto autenticado](../../modules/context/authenticated-context.repository.ts) resuelve membresías activas. La [ruta de dashboard](../../app/api/dashboard/summary/route.ts) entrega un solo `context.householdId` al servicio y el [repositorio](../../modules/dashboard/dashboard.repository.ts) filtra por esa clave, por fechas y, para gastos, por CONFIRMED. Su ingreso por integrante usa `tb_incomes.member_id`. Los [repositorios de gastos](../../modules/expenses/expense.repository.ts) e [ingresos](../../modules/incomes/income.repository.ts) sirven el historial del hogar. La [vista financiera](../../components/dashboard-financial-view.tsx) consume esa perspectiva. Seleccionar Personal cambia el hogar de la vista. No se encontró modo consolidado ni un filtro transversal por período o categoría.

La distribución `tb_expense_distributions.amount` pertenece a una membresía del hogar del gasto y da la cuota económica. El pagador se identifica por `paid_by_member_id`. El [calculador de balance](../../modules/expenses/balance-calculator.ts) acredita al pagador y debita distribuciones de gastos confirmados, dentro de un hogar. El saldo compensatorio no es ni ingreso ni gasto atribuible. Los ingresos se asignan completos por `member_id`. Agent Web recibe el contexto del hogar y WhatsApp resuelve el hogar seleccionado mediante su contexto y [repositorio](../../modules/whatsapp/whatsapp-household.repository.ts). El contrato de consultas de Agent opera sobre ese hogar.

## 4. Matriz de cumplimiento

| Requisito | Resultado | Evidencia |
| --- | --- | --- |
| Una identidad puede pertenecer a varios hogares | IMPLEMENTED_NOT_VERIFIED | Unicidad por hogar y usuario, selección Web y WhatsApp. Revisión estática actual. |
| Crear hogar inicial y propietario automáticamente | IMPLEMENTED_NOT_VERIFIED | 0064 y módulo onboarding. El RPC reutiliza una membresía previa. |
| Garantizar exactamente un Personal privado identificado por usuario | IMPLEMENTED_PARTIALLY | Bootstrap con nombre suministrado; no se encontró un tipo o una clave de propietario personal que asegure unicidad y privacidad específicas. |
| Atribución de cuota de gasto, pagador e ingreso | IMPLEMENTED_NOT_VERIFIED | Distribuciones, pagador e ingreso por integrante en el esquema y en lectores por hogar. |
| Consolidación económica personal y resultado global | NOT_IMPLEMENTED | Las lecturas financieras dependen de un hogar activo. |
| Separar compensación de ingresos y gastos | IMPLEMENTED_NOT_VERIFIED | Calculador y contrato de Balance independientes del dominio Income. |
| Diferenciar hogar seleccionado, Personal y vista transversal | IMPLEMENTED_PARTIALLY | Selector de hogares y Personal disponible como hogar. Sin tercera vista. |
| Filtros transversales por período y categoría | NOT_IMPLEMENTED | Los filtros existentes se aplican después de fijar el hogar. |
| Agent transversal Web y WhatsApp | REQUIREMENT_NOT_CONFIRMED | Ambos usan hogar activo; la extensión no está acreditada como requisito aprobado. |
| Acceso al historial propio tras salida | REQUIREMENT_NOT_CONFIRMED | No se recuperó decisión aprobada. No se encontró una proyección que lo permita. |
| Reparto de ingresos | REQUIREMENT_NOT_CONFIRMED | Contrato vigente atribuye el ingreso íntegro al integrante y no requiere reparto. |

## 5. Pruebas y alcance de la evidencia

Se ejecutó en PowerShell un oráculo aritmético de tres hogares y dos ingresos de A. Comprobó las seis cifras de la sección siguiente. Es una prueba del resultado esperado con cantidades sintéticas, sin ejecutar la capa de persistencia ni acreditar un flujo de aplicación. El harness existente `tests/phase-2-dashboard-functional.cjs` se intentó ejecutar y falló antes de cargar el código con EPERM en el acceso a la ruta del perfil. Tampoco se encontró TypeScript en `node_modules`. Se evitó instalar dependencias, ejecutar migraciones o levantar un clúster. Se identificaron como referencias los harnesses de dashboard, balance, ciclo de membresía y Agent, además de `phase-4-web-financial-crud.sql`.

| Caso adicional | Resultado de inspección o criterio del fixture |
| --- | --- |
| A paga sin cuota | A suma desembolso y saldo acreedor por ese importe; cuota cero. |
| Otro paga con cuota de A | Amigos ejemplifica cuota de 100.000, desembolso cero y compensación de −100.000 para A. |
| Tercero paga y A no participa | La contribución personal esperada es cero. Otros ingresos se excluyen según `member_id`. |
| Edición y eliminación | El cálculo sobre datos vivos debería reflejar la revisión o eliminación; no se ejecutó una secuencia de persistencia. |
| Propuestas | El dashboard lee movimientos persistidos y gastos CONFIRMED. Las propuestas pendientes o rechazadas no son movimientos. No se ensayó reentrega ni confirmación nueva. |
| Fecha y categoría | Filtros actuales circunscritos al hogar. Falta política de equivalencia para categorías de distintos hogares y prueba transversal de bordes. |
| Duplicados y cardinalidad | El fixture usa una cuota por gasto y tres IDs de membresía para A. Con un hogar se espera su misma atribución individual. La unicidad de membresía facilita identificar al actor sin multiplicar filas; falta probar agregación e idempotencia de lectura a través de la función futura. |

Los casos adicionales son criterios de aceptación derivados del modelo y revisión estática, salvo los importes base comprobados por el oráculo. Una propuesta rechazada no se debe sembrar como gasto confirmado. Un gasto con pagador y cuota distintos es representable mediante relaciones separadas; las cuotas del fixture deben seguir sumando el total del gasto entre los integrantes correspondientes.

## 6. Ejemplo de cálculo

| Hogar | Total confirmado | Cuota de A | Pagado por A | Compensación de A | Ingreso de A |
| --- | ---: | ---: | ---: | ---: | ---: |
| Personal | 200.000 | 200.000 | 200.000 | 0 | 3.000.000 |
| Familia | 600.000 | 300.000 | 600.000 | +300.000 | 500.000 |
| Amigos | 400.000 | 100.000 | 0 | −100.000 | 0 |
| Suma | 1.200.000 | 600.000 | 800.000 | +200.000 | 3.500.000 |

Resultado económico personal de A **2.900.000**. Flujo efectivo simplificado antes de compensaciones **2.700.000**. La suma de posiciones compensatorias describe el ejemplo y no autoriza compensar deudas entre hogares. Una liquidación, si corresponde al modelo operativo, debe mantenerse separada de la base de ingresos y gastos económicos para evitar contarla dos veces. No hay que copiar filas a Personal para calcular ninguna de estas métricas.

## 7. Salida de hogares

En [0030](../../database/migrations/0030_household_membership_lifecycle.sql), dejar o remover cambia el estado a LEFT o REMOVED y conserva la fila y sus referencias. La invitación posterior puede reactivar esa misma membresía. El contexto activo excluye membresías inactivas. Así, conservar una distribución en PostgreSQL no proporciona acceso autónomo a esa distribución ni la incluye en una vista personal. No se encontró instantánea de salida. Mientras no exista, la fila histórica sigue dependiendo del movimiento del hogar y una edición o eliminación puede alterar lo registrado. Al reingresar vuelve el acceso del hogar según sus reglas vigentes; no se acredita una recuperación del estado exacto al salir.

Queda por decidir el alcance temporal, los campos propios consultables, el efecto de correcciones posteriores y la reconciliación tras reingreso. Una eventual proyección debe autorizar al usuario sobre sus datos propios sin volver a otorgarle acceso al hogar.

## 8. Seguridad

La lectura actual deriva el actor de Auth y comprueba el hogar por membresía activa. El contrato de RLS, RPC y contexto está documentado en [seguridad](security.md). Se inspeccionó el diseño y el filtrado actual. No hubo comprobación de ACL/RLS remota, pruebas adversariales ni una superficie transversal cuya autorización validar. No surgió evidencia de exposición transversal existente.

Una lectura futura debe resolver al actor desde la sesión, filtrar membresías por su `user_id` y mantener los joins por hogar además de los IDs de membresía. Su DTO debe limitarse a importes y campos propios necesarios; los totales o movimientos ajenos no deberían incorporarse por conveniencia. No aceptar IDs de usuario arbitrarios ni reutilizar membresías históricas como autorización de lectura del hogar. Probar un segundo usuario y un hogar ajeno con resultados indistinguibles de los casos sin atribuciones.

## 9 y 10. Brechas y propuesta mínima

| Brecha | Cambio mínimo y dependencias | Riesgo y esfuerzo |
| --- | --- | --- |
| Sin consolidación activa | Proyección autenticada de solo lectura de distribuciones e ingresos, con aritmética exacta, período explícito y categoría de origen. Servicio y ruta dedicados siguiendo contexto → servicio → repositorio. Una consulta consistente podría justificar una RPC incremental; el modelo actual permite un primer agregado sin cambiar tablas. | Medio por joins, coherencia de cortes y exposición de datos. 1–2 días incluyendo regresiones dirigidas. |
| Sin vista global | Consumir el DTO en una vista separada de la selección de hogar. Definir labels y semántica de categoría y período. Sin cambio de Agent para el mínimo. | Medio-bajo por confusión de métricas. 0,5–1,5 días. |
| Personal carece de identidad de dominio verificable | Si se confirma unicidad estricta como requisito, modelar tipo/propietario y reconciliar hogares existentes con evidencia. No inferir por nombre. Requeriría diseño y migración incremental, más onboarding y compatibilidad de filtros de gestión. | Medio-alto por datos preexistentes e invitaciones. 1–3 días adicionales. |
| Sin historial propio tras salida | Solo si se aprueba, definir proyección mínima con acceso por identidad, idempotencia y regla explícita frente a ediciones y reingresos. Probable migración incremental y cambios de backend/UI. | Alto en privacidad, duplicación y correcciones. 2–5 días adicionales tras acordar el contrato. |

El mínimo para hogares activos se estima en **1,5–3,5 días**. Las alternativas históricas y la formalización de Personal son decisiones aparte. Si se aprueba el mínimo, probar la cadena real con el fixture y añadir casos de estados, aislamiento, cambios de movimientos y categorías antes de presentar cifras como acreditadas.

## 11 y 12. Veredicto

**PERSONAL_CONSOLIDATION_NOT_IMPLEMENTED.** Las piezas de atribución y el hogar Personal existen como base, pero falta el caso de uso transversal y no se recuperó una aprobación formal de su alcance histórico. Mantener HouseMate en mantenimiento y tratar la consolidación como mejora futura. La auditoría se limita a este requisito y no cambia el veredicto de mantenimiento.

# A3.30 — Versión desplegada y compatibilidad WhatsApp

**Cierre A3.31 `BLOCKED_DEPLOYED_CODE_INCOMPATIBLE`.** A3.30.1 acreditó que `housemate-ai.vercel.app` apuntaba a `dpl_Fr6CXxoUZdZ6qo7GaT1BeXYxCXEC` en R3 (27 de noviembre de 2026, 10:57:00 UTC−5). Su SHA es `1962ccff2b16474a5aac8992c22293cf0f434953`. El registro del alias lo vincula al deployment con `updatedAt` del 22 de noviembre, 18:06:15.801 UTC−5, corroborado por el evento de asignación a las 18:06:15.870 y el historial de actividad del intervalo. El cruce del objeto Git exacto con R3 confirma la incompatibilidad estática de las tres firmas. Se cierra `DEPLOYMENT_VERSION_UNKNOWN`. El estado del alias no acredita solicitudes individuales ni el destino efectivo de base que usó una solicitud. [Auditoría A3.31](a3-31-deployed-code-r3-compatibility.md)

El estado inicial de este informe fue `BLOCKED_DEPLOYMENT_VERSION_UNKNOWN`, con la evidencia local descrita a continuación. El anexo A3.30 conserva ese resultado histórico.

## Identidad local y trazabilidad

La rama es `main`. HEAD y la referencia **local** `origin/main` son `1962ccff2b16474a5aac8992c22293cf0f434953`. Se leyó el historial existente sin fetch. No se observaron cambios de trabajo en los callers de drafts, el webhook o el cliente de servicio, ni en 0040 o 0047. Los seis cambios rastreados preexistentes corresponden a hallazgos, `package.json` y el harness de pruebas. `package.json` cambia el inventario de comandos del repositorio, sin evidencia de modificación de estas rutas de aplicación. El paquete sellado y las migraciones locales 0063/0064 ya estaban sin seguimiento.

| Commit local | Relación con el contrato |
|---|---|
| `16201d57f39384882c26e1a5b2e2142a99cfaacc` · 25 oct | 0040 introdujo los helpers directos de drafts y los callers que usaban lease/contexto directamente. |
| `846801329c2bb15ee7f1bc8ff62a93e1dbeaa801` · 2 nov | 0049 restringió el acceso directo de los roles cliente a drafts y sus helpers. |
| `31df3d28ce4574f9eaedb7c12886ca62c9d0612d` · 3 nov | 0046/0047 introdujeron los receipts, el guard y los tres wrappers. En el mismo commit se cambiaron los cuatro callsites de repositorio: crear, actualizar por dos rutas y eliminar. |
| `b1989603150785224e05b7ebfdb6ae6a40fae921` · 4 nov | Último cambio local del repositorio de drafts. Agregó el flujo web JWT sin cambiar las llamadas WhatsApp a los wrappers. |
| `cac17dbb9001e3f434af5206ecf9e844c1502d49` · 6 nov | 0051 agregó la barrera de admisión y modificó el flujo de eventos que alimenta el fence. |
| `343fbbc0c88473c32ed41a9b31084255a32b4fe6` · 13 nov | Restringió el cliente administrativo de Supabase al servidor. |

En el manifiesto sellado, 0040, 0046, 0047, 0049 y 0051 usan el SQL original. El SHA-256 fuente y aplicado de 0047 es `4BB2DFC04983E45C3CB38530B1C1DFB45ED28AB8EF61E863935EBFE674ADFB3B`. El baseline utiliza la variante validada de 0030, incluye 0064 y excluye 0063. Se verificaron los SHA-256 del manifiesto, bootstrap, captura R3 y anexo A3.29 contra los valores registrados. El Git local acredita la evolución de los callers, no la ejecución de esas migraciones en el proyecto. [Manifiesto](../../deployment/housemate/manifest.json) · [A3.24](a3-24-postgresql-17-baseline-rehearsal.md) · [A3.29](a3-29-functional-acl-compatibility.md)

## Evidencia del deployment

| Evidencia examinada | Resultado y alcance |
|---|---|
| Configuración Vercel local | No se encontraron `.vercel/project.json`, `.vercel/output/config.json` o `vercel.json` en el checkout. El workflow local encontrado es `sql-tests.yml`, sin vínculo de release demostrado. |
| Build Next.js | `.next/BUILD_ID` existe y contiene un identificador de 21 caracteres, no un SHA Git completo. Los manifiestos y el bundle local contienen la ruta WhatsApp y los nombres de los wrappers. El diagnóstico local indica generación estática, sin metadatos que asocien el build a un release de Vercel. |
| Runbooks y documentación | Identifican el host documentado `housemate-ai.vercel.app`, el callback y las variables esperadas del servidor. No acreditan qué deployment atendió ese alias ni el destino efectivo de la conexión a base. No se leyeron valores de credenciales ni se llamó al host. |
| Git y registros locales de pruebas | Registran commits y validaciones locales. No se encontró un ID inmutable de deployment, un SHA de fuente asociado o una promoción de alias a Production/Preview que pruebe la versión desplegada. |

**Resultado de la búsqueda local inicial `DEPLOYED_CODE_VERSION_UNVERIFIED`.** El build local es evidencia de compilación del contrato. La evidencia temporal obtenida después en A3.30.1 resolvió esta limitación. [Guía del proyecto](../README.md)

## Contratos de los tres RPC

0047 define los tres como `SECURITY DEFINER`, owner `postgres`, `search_path=pg_catalog` y `EXECUTE` para `service_role`, con acceso directo excluido para `PUBLIC`, `anon` y `authenticated`. Los callers usan el cliente de servicio del servidor. El fence incorpora token y epoch de evento, receipt vinculado, admisión, lease vigente y digest de conversación. La identidad de hogar y actor proviene del receipt, y el guard es interno. 0040 aporta los helpers invoker, 0046 los receipts y 0051 la barrera y las comprobaciones de generación. R3 conserva los helpers directos, pero no las tres firmas de evento, `fn_require_whatsapp_event_conversation` ni `fn_require_whatsapp_event`. Los helpers directos no implementan el contrato de evento. [0040](../../database/migrations/0040_whatsapp_persistent_household_selection.sql) · [0047](../../database/migrations/0047_whatsapp_event_operations.sql) · [0051](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql) · [Repositorio](../../modules/agent/category-draft.repository.ts)

| Firma en `public` | Caller y resultado esperado | R3 | A3.24 |
|---|---|---|---|
| `fn_create_whatsapp_draft_event(text,uuid,bigint,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status)` | `createAgentDraft` llama al wrapper 0047 y este delega en `fn_create_whatsapp_agent_draft`. Devuelve un borrador de `tb_agent_category_drafts`. Requiere evento válido y contexto atado a la conversación. | Firma ausente | Firma y grant de servicio observados |
| `fn_update_whatsapp_draft_event(text,uuid,bigint,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status,timestamp with time zone)` | `updateAgentDraft` y `updateCategoryDraft` usan el wrapper 0047 y el helper de actualización. Devuelve el borrador y comprueba versión si se suministra timestamp. | Firma ausente | Firma y grant de servicio observados |
| `fn_delete_whatsapp_draft_event(text,uuid,bigint,uuid,text,timestamp with time zone)` | `deleteAgentDraft`, también usado por `deleteCategoryDraft`, llama al wrapper 0047 y al helper de eliminación. El booleano distingue el éxito de la lectura acotada de conflicto o ausencia. Un error RPC detiene esa rama. | Firma ausente | Firma y grant de servicio observados |

## Matriz de compatibilidad

| Flujo | Checkout frente a R3 | Checkout frente a A3.24 | Deployment frente a R3 |
|---|---|---|---|
| Crear borrador WhatsApp | `INCOMPATIBLE_CONFIRMED` | `COMPATIBLE_CONFIRMED` | `INCOMPATIBLE_CONFIRMED` estática en A3.31 |
| Actualizar borrador WhatsApp, ambos callers | `INCOMPATIBLE_CONFIRMED` | `COMPATIBLE_CONFIRMED` | `INCOMPATIBLE_CONFIRMED` estática en A3.31 |
| Eliminar borrador WhatsApp | `INCOMPATIBLE_CONFIRMED` | `COMPATIBLE_CONFIRMED` | `INCOMPATIBLE_CONFIRMED` estática en A3.31 |

La incompatibilidad se afirma para el **contrato estático del checkout contra el catálogo R3**. Si se alcanza una rama que exige uno de los RPC, el catálogo carece de la firma que solicita. No hay un fallback en el checkout. La compatibilidad A3.24 se limita a firma, retorno, guard y ejecución de servicio en el catálogo probado; A3.30 no ejecutó el webhook ni probó PostgREST. Si apareciera un SHA anterior a la introducción de los wrappers, las firmas de helpers observadas no alcanzarían para declarar compatibilidad integral: sus huellas difieren del baseline y faltaría acreditar el comportamiento, los grants y el contexto del release identificado. Sustituirlos en el checkout actual omitiría el fence y la vinculación del evento.

El [anexo A3.30](../../../../Codex/a330-deployment-whatsapp-compatibility.csv), SHA-256 `5397D3C3EA5B69F40BEDBC00609ED0106B768A5B7E98336F8ADAE8BA843146EA`, mantiene exactamente las 103 filas y campos anteriores. Añade el cruce A3.30 en las tres filas de wrappers y deja las demás sin adjudicación nueva. Se verificó igualdad de cada celda histórica contra el [anexo A3.29](../../../../Codex/a329-functional-acl-impact.csv), SHA-256 `3A52BEFADC11705184B811E8F934DFD7D7D63C69656DDC468C55E24656CE0BA9`.

## Evidencia histórica incorporada y límites

A3.30.1 aportó el ID de deployment, SHA, entorno Production y continuidad documentada del alias con el Activity Log. El archivo de R3 tiene como hora de escritura local el 27 de noviembre de 2026 a las 10:57:36 (UTC−5); el instante de correlación usado es 10:57:00. A3.31 comparó ese SHA con el snapshot guardado. Confirmar que una invocación efectiva del webhook fue dirigida a HouseMate `ikrnstbdpthdejiqrzoz`, y establecer su resultado, requeriría evidencia de runtime adicional. Esa evidencia queda fuera de esta auditoría. [Auditoría A3.31](a3-31-deployed-code-r3-compatibility.md)

Se mantienen `LEDGER_HISTORY_UNDETERMINED`, la procedencia indeterminada de los grants adicionales de R3 y la validación pendiente del efecto de los defaults remotos sobre un replay. `anon` y `authenticated` conservan el privilegio SQL `TRUNCATE` sobre drafts; no se acreditó una ruta de aplicación que lo ejecute bajo esos roles. No se preparó ni ejecutó un corte. [A3.28](a3-28-acl-and-dependency-reconciliation.md) · [A3.29](a3-29-functional-acl-compatibility.md)

## Estado local

El análisis original agregó este informe y el anexo fuera del checkout. La actualización A3.31 se limita a documentación tras leer Git y evidencia guardada. Cero nuevas conexiones de red, servicios externos o consultas de base de datos en A3.31. El estado Git final se detalla en el nuevo informe.

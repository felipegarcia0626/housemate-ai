# A3.18.6.1 — Descubrimiento de acceso Supabase

**Veredicto · `MANUAL_POSTGRES_REQUIRED`**

## Evidencia

El conector Supabase está expuesto en Codex. Entre sus herramientas relevantes figuran `get_project`, `execute_sql`, `list_tables` y `run_notebook`. La metadata administrativa de A3.18 acredita que el conector autenticado alcanzó el proyecto `ikrnstbdpthdejiqrzoz` en esa ejecución histórica. No se volvió a probar la autenticación en este incremento.

Las herramientas aceptan `project_id` explícito. El proyecto aprobado fue el destino de A3.18, pero el selector por llamada no acredita un scope de conexión `project_ref`. La configuración efectiva del conector alojado no está expuesta en su interfaz. Supabase documenta `project_ref` y `read_only=true` como opciones independientes. La presencia de las herramientas y una anotación de lectura no acreditan esos parámetros. La última evidencia SQL del conector mostraba rol efectivo `postgres`, `transaction_read_only=off` y `default_transaction_read_only=off`. Esa evidencia no acredita la configuración actual ni autoriza a tratarla como solo lectura. [Registro A3.18](a3-18-personal-read-only-preflight.md) · [Configuración MCP de Supabase](https://supabase.com/docs/guides/ai-tools/mcp)

`execute_sql` puede recibir un SELECT de identidad y configuración. La interfaz expone proyecto y texto SQL, sin handle de sesión ni transacción. Un rol efectivo, una transacción SQL READ ONLY, un MCP configurado como solo lectura y la afinidad con un backend son garantías diferentes. `run_notebook` documenta modos de lectura para la ejecución de celdas, sin acreditar una transacción común entre ellas.

El inventario mostró Chrome abierto y ninguna pestaña en los navegadores integrados. La inspección de Chrome se detuvo porque Computer Use no pudo determinar la URL activa con la confianza necesaria. Quedaron sin verificar autenticación, proyecto activo, SQL Editor y controles read-only del Dashboard. No se navegó al Dashboard ni se ejecutó SQL.

## Comparación

| Criterio | Supabase MCP actual | Navegador / Dashboard | PostgreSQL manual |
|---|---|---|---|
| Autenticación | Evidencia histórica con el proyecto aprobado, sin prueba nueva. | No verificada. | Acreditada en la ejecución manual A3.18.5. |
| Identidad PostgreSQL | Consultable mediante `execute_sql`. Última identidad observada `postgres`. | No verificada. Una sesión web no acredita un rol PostgreSQL. | Roles de sesión y efectivo verificados como `postgres` en A3.18.5. |
| Solo lectura efectiva | `read_only=true` actual no acreditado. La sesión histórica estaba en modo escribible. | Modalidad explícita no verificada. | Transacción explícita acreditada, con rol privilegiado fuera de ella. |
| TLS de PostgreSQL | El cliente MCP no inspecciona la conexión PostgreSQL del servicio. | El HTTPS del navegador no acredita TLS de la conexión PostgreSQL del editor. | Cadena, hostname y SNI verificados con la CA aprobada en A3.18.5. |
| Catálogos y agregados | Interfaces disponibles. Ejecución y cobertura para Personal pendientes. | Acceso al editor y cobertura no verificados. | Catálogos acreditados. Agregados limitados a Personal aún pendientes de implementación y revisión. |
| Una sola `REPEATABLE READ READ ONLY` | No demostrada. | No demostrada. | Demostrada en A3.18.5 con un único cliente físico. |
| Continuidad de backend | Sin contrato de continuidad entre llamadas. | Sin evidencia de afinidad entre ejecuciones. | PID y contexto estables, rollback y cierre demostrados. |
| Riesgo principal | Confundir selección por llamada o protección de herramienta con una transacción protegida. | Confundir autenticación web con una sesión PostgreSQL persistente. | `BYPASSRLS`, privilegios administrativos y solo lectura desactivada por defecto. Los filtros explícitos y verificaciones deben mantenerse. |

## Ejecución única y recomendación

Un SELECT agregado único puede usar una sola instantánea de sentencia, sin emitir filas individuales. Eso no acredita por sí solo la transacción explícita requerida. Un lote único por MCP sería candidato únicamente con garantía verificable de que el servicio conserva la misma conexión y transacción para validar contexto, cotejar esquema, condicionar los agregados y cerrar con rollback. La interfaz examinada no documenta esa garantía. [Instantáneas y modos de PostgreSQL](https://www.postgresql.org/docs/17/sql-set-transaction.html)

Preparar el ejecutor manual PostgreSQL para A3.18.6 y someterlo a revisión estática antes de usarlo. Debe reutilizar la ventana autorizada, acreditar TLS y el backend dentro de una sola transacción, limitar los agregados a Personal y cerrar con rollback. A3.18.5 acredita el mecanismo de origen, pero cada ejecución nueva debe verificarse de nuevo. [Acreditación A3.18.5](a3-18-5-remote-read-only-session-accreditation.md)

La autorización vigente de A3.18.6 contempla una conexión al Session Pooler y no se consumió en A3.18.6 ni en este descubrimiento. Habilitar otro conector, cambiar su scope o añadir acceso requiere autorización separada. Este incremento no ejecutó SQL, abrió conexiones PostgreSQL, consultó filas de negocio, cambió configuraciones ni hizo staging, commit o push.

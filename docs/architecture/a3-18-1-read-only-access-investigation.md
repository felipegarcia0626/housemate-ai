# A3.18.1 — Acceso remoto verificable de solo lectura

**Resultado** · A3.18 sigue bloqueado. Ningún mecanismo ya configurado quedó acreditado para todo el preflight. Investigación realizada el 19 de noviembre de 2026.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El inventario inicial mostró las doce rutas de A1/A3.6, los cuatro archivos nuevos de A3.17 y el informe A3.18. Véase el inventario de A1/A3.6 en el [informe A3.18](a3-18-personal-read-only-preflight.md). Este informe es la única incorporación.

El proyecto autorizado tiene ref `ikrnstbdpthdejiqrzoz`, URL esperada `https://ikrnstbdpthdejiqrzoz.supabase.co` y host `db.ikrnstbdpthdejiqrzoz.supabase.co`. A3.18 corroboró ref y host por metadata administrativa. Su consulta de control acreditó `current_user=postgres`, `transaction_read_only=off` y `default_transaction_read_only=off`. El SQL guardado consultó `current_user`, por lo que esa evidencia no acredita `session_user` por separado. Se reutilizó el resultado histórico sin abrir una sesión nueva.

## Mecanismos examinados

| Alternativa | Estado | Evidencia y brecha |
|---|---|---|
| A. Rol PostgreSQL de lectura preexistente | `NOT_ASSESSABLE` | Se detectó el nombre `DATABASE_URL` en el entorno y en archivos de configuración. Su presencia no acredita identidad, rol ni permisos. No se imprimieron valores ni se abrió conexión. No se encontró `psql` ni `supabase` en el PATH consultado. La existencia de un rol apropiado en el proyecto sigue indeterminada. |
| B. Transacción explícita con el MCP actual | `AVAILABLE_WITH_GAPS` | `execute_sql` recibe `project_id` y una cadena `query`. Su interfaz no expone identificador de sesión, modo de transacción ni contrato de continuidad entre llamadas. La sesión observada en A3.18 era escribible. No está acreditado que un lote multisentencia conserve la transacción, permita comprobar su modo antes del inventario y cierre de forma segura ante errores. |
| B. Transacción explícita con PostgreSQL directo | `AVAILABLE_WITH_GAPS` | El checkout usa el cliente `pg` para conexiones PostgreSQL locales. PostgreSQL directo permite mantener una transacción en un cliente adquirido una vez. Falta identificar y acreditar una conexión remota ya autorizada, sus credenciales y su comportamiento efectivo. El uso local de `pg` no acredita ese acceso remoto. |
| C. PostgREST | `AVAILABLE_WITH_GAPS` | Existe un cliente Supabase de aplicación con configuración de servicio. PostgREST documenta transacciones de solo lectura para GET/HEAD sobre sus recursos, separadas por solicitud. No se acreditó que las exposiciones existentes, grants y RLS cubran catálogos, Auth y todas las comprobaciones agregadas de A3.18 bajo una instantánea común. Se excluyen RPC sin verificación de efectos y no se usó el cliente de servicio. |
| C. MCP alojado con `read_only=true` | `AVAILABLE_WITH_GAPS` | Supabase documenta una variante alojada con usuario de lectura y alcance `project_ref`. Esa configuración no está acreditada en el conector actual, y la documentación consultada no garantiza continuidad transaccional entre llamadas de herramienta. No se habilitó ni se creó otra conexión. |

Fuentes oficiales consultadas el 19 de noviembre de 2026. [Configuración de Supabase MCP](https://supabase.com/docs/guides/ai-tools/mcp), [Conexiones PostgreSQL de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres) y [Transacciones de PostgREST](https://docs.postgrest.org/en/stable/references/transactions.html).

## Garantías necesarias

**Rol efectivo.** Acreditar `session_user`, `current_user`, destino autenticado por TLS y pertenencia al proyecto. Revisar atributos de rol, ownership, membresías heredadas y asumibles, permisos vía PUBLIC, grants por tabla y columna, secuencias, permisos de creación y alcance de RLS. Comprobar que se dispone del SELECT requerido sobre los objetos aprobados y que RLS no oculta parte del conjunto que se pretende certificar. La capacidad de invocar funciones con privilegios elevados también importa. Un nombre de rol o un valor por defecto de sesión no demuestra ausencia efectiva de escritura.

**Transacción única.** Preferir una conexión directa autenticada o un pool en modo sesión ya autorizado. Adquirir un solo cliente, abrir una transacción explícita `REPEATABLE READ READ ONLY` y comprobar `transaction_read_only=on`, el aislamiento, las identidades y el backend dentro de ella antes de cualquier consulta de inventario. Mantener el cliente hasta terminar. Ejecutar exclusivamente los SELECT revisados y cerrar con rollback. Las operaciones de control se mantienen dentro del mismo contexto protegido. Ante error o pérdida de conexión, descartar la ejecución y sus resultados parciales, cerrar o desechar el cliente y reiniciar desde la acreditación en una instantánea nueva si se autoriza reintentar. [BEGIN de PostgreSQL](https://www.postgresql.org/docs/17/sql-begin.html) · [Modos e instantáneas](https://www.postgresql.org/docs/17/sql-set-transaction.html)

**Autocommit y pooling.** Con autocommit, un SELECT de control no protege el siguiente. Una llamada separada al pool puede usar otro backend. El modo transaction pooling puede mantener un backend mientras dure una transacción explícita si el cliente retiene la misma conexión lógica, pero libera ese backend al terminar. Supabase documenta además limitaciones en el pooler compartido para prepared statements y pipelining. No hay evidencia de esas garantías para el MCP disponible. Evitar reintentos y reconexiones automáticas por sentencia, y descartar un cliente cuyo estado final no se pueda acreditar. Para un lote único también se necesitaría un contrato documentado de ejecución, validación previa y rollback. [Modos de conexión y pooling de Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

**Límite de la protección.** Restringir las consultas a catálogos y agregados revisados mediante funciones conocidas. READ ONLY protege frente a escrituras persistentes de PostgreSQL, pero no convierte llamadas a funciones desconocidas o integraciones externas en operaciones seguras. La comprobación de permisos se hace por catálogo, sin probar escrituras. [Alcance de READ ONLY en PostgreSQL](https://www.postgresql.org/docs/17/sql-set-transaction.html)

## Recomendación y condiciones para reanudar

La opción preferida es acreditar una **conexión PostgreSQL existente, de mínimo privilegio y con una transacción READ ONLY retenida por un único cliente**. Antes de reanudar A3.18 se requiere evidencia de identidad, permisos efectivos y visibilidad de los objetos requeridos, así como del manejo de errores y desconexiones. El conector actual y PostgREST no acreditan conjuntamente esas condiciones.

Si no existe acceso preconfigurado suficiente, una tarea futura y autorizada por separado podría habilitar el MCP alojado con alcance al proyecto y modo de lectura, o aprovisionar un rol dedicado con los grants mínimos. Cualquiera de esas opciones necesita una verificación posterior. El MCP de lectura seguiría requiriendo acreditar cómo se mantiene una instantánea para el conjunto de consultas. Esta fase no cambió configuración ni solicitó privilegios.

No se ejecutó SQL remoto, se consultaron filas de negocio ni se exportaron datos. Tampoco hubo pruebas de escritura, DDL, DML, cambios de roles o ACL, staging, commit, push ni inicio de A3.19.

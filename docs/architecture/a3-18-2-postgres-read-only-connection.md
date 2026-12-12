# A3.18.2 — Acreditación de conexión PostgreSQL

**Resultado · `READ_ONLY_CONNECTION_BLOCKED`**

## Preflight local

Host `DESKTOP-K0ISP59`, checkout `C:\Users\user\Documents\Altscore\housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El working tree mostró las doce rutas inventariadas en A3.18, las cuatro nuevas de A3.17 y los informes A3.18 y A3.18.1. Este informe es la única incorporación del incremento.

## Fuente y destino

Se examinó en memoria la variable existente `DATABASE_URL`. Su esquema es PostgreSQL, el puerto es `5432` y la base indicada es `postgres`. El host pertenece al sufijo `.pooler.supabase.com` y difiere del host directo aprobado `db.ikrnstbdpthdejiqrzoz.supabase.co`. El usuario configurado termina en el ref aprobado `ikrnstbdpthdejiqrzoz`. La URL carece de parámetros de consulta. La inspección no expuso valores de credenciales ni copió la URL a archivos.

El formato es compatible con un pooler compartido en modo sesión. El sufijo de usuario y el puerto aportan evidencia de cómo está configurado el cliente, pero no acreditan que el host exacto corresponda al endpoint anunciado por el proyecto. Quedó pendiente contrastar ese host con **Connect → Session pooler** del proyecto aprobado. Tampoco se verificaron el modo TLS efectivo ni la validación del certificado y hostname del cliente. La ausencia de parámetros en la URL no permite inferirlos. [Conexión PostgreSQL y TLS en Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

## Acreditaciones pendientes

| Control | Resultado |
|---|---|
| Identidad PostgreSQL efectiva, base, dirección y puerto del backend, versión y modos de lectura | No ejecutado. El destino no superó la acreditación previa. |
| `current_user` y `session_user` | No observados en esta conexión. El `current_user=postgres` histórico de MCP no se atribuye a `DATABASE_URL`. |
| Superuser, BYPASSRLS, herencia, membresías asumibles, grants, escritura y visibilidad | No verificados. No se ejecutó SET ROLE ni se sondearon permisos mediante escrituras. |
| Harness local | No implementado ni ejecutado tras determinar el bloqueo de destino. |
| Prueba remota limitada | No ejecutada. No se abrió una conexión ni se usó un fallback. |

## Condiciones para continuar

Primero contrastar, sin compartir el connection string, el host y puerto exactos de la variable existente con la metadata oficial del pooler en el proyecto aprobado. Acreditar TLS con verificación de hostname y certificado antes de transmitir credenciales. Si coinciden, el harness desechable deberá probar un único cliente físico sin reconexiones ni reintentos por sentencia. Debe mantener una transacción explícita `REPEATABLE READ READ ONLY`, comprobar su modo, aislamiento e identidad de backend entre consultas, hacer rollback ante error y cerrar el cliente sin consultas posteriores.

Solo después procede la prueba remota limitada en una conexión única y dentro de la transacción acreditada. Si el rol resulta administrativo, el resultado debe distinguir ese riesgo residual. READ ONLY limita escrituras accidentales en ese contexto. El cliente aún requiere límites estrictos sobre las sentencias admitidas y el ciclo de vida de la conexión. Las funciones de negocio quedan fuera de alcance. [Modos de transacción PostgreSQL](https://www.postgresql.org/docs/17/sql-set-transaction.html)

No se consultaron tablas de Personal ni filas de negocio. No hubo SQL remoto, exportación, DDL/DML, cambios de configuración, staging, commit o push. A3.18 continúa bloqueado y A3.19 no se inició.

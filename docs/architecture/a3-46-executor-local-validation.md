# A3.46 — Validación local del ejecutor

**Veredicto `PASS_EXECUTOR_CORRECTED_AND_LOCALLY_VALIDATED`.** PostgreSQL 17.12 reprodujo el defecto del primer mensaje. El protocolo corregido verificó el destino de prueba, completó las lecturas autorizadas sobre datos sintéticos y confirmó el rollback y el cierre. El intento de A3.45 sigue consumido y la continuidad de la cuenta alojada sigue sin verificar.

## Diagnóstico

El ejecutor prepara el SQL en memoria y lo envía al cliente por stdin con `-X -w -At -v ON_ERROR_STOP=1 -f -`. `BEGIN READ ONLY` y los ajustes transaccionales preceden la comprobación de identidad. El primer resultado del protocolo usaba `'A345_IDENTITY ' || jsonb_build_object(...)`. PostgreSQL resolvió el literal de tipo desconocido como JSONB por el tipo del operando derecho y rechazó el prefijo con SQLSTATE `22P02`. La expresión original, ejecutada en el clúster de prueba con `ON_ERROR_STOP`, produjo código 3. Esa reproducción demuestra el defecto en la construcción del mensaje. El intento alojado terminó con el mismo código antes de emitir identidad, pero su stderr fue descartado y el SQLSTATE remoto no quedó registrado.

## Corrección

- Los cuatro registros de protocolo convierten el documento JSONB a `text` antes de concatenar el prefijo. Los datos consultados y los filtros permanecen dentro del alcance de A3.45.
- El marcador del cliente distingue una sesión abierta de una transacción confirmada. `BEGIN READ ONLY` sigue siendo la primera sentencia SQL. La comprobación de destino incluye `transaction_read_only` y precede el catálogo y las lecturas. En el ejecutor alojado siguen siendo obligatorios el hostname, el puerto, el enrutamiento del proyecto y TLS con la CA fijada.
- `ON_ERROR_STOP` queda activo para `BEGIN`. Después de un inicio exitoso, las comprobaciones inmediatas de `:ERROR` preservan el SQLSTATE y permiten intentar `ROLLBACK` en esa misma sesión antes de salir. Vuelve a estar activo antes del rollback. El parser solo confirma rollback cuando registra tanto `BEGIN` como la respuesta de PostgreSQL a `ROLLBACK` y su marcador final.
- El ejecutor recoge stdout y stderr por separado. Conserva el código nativo, los SQLSTATE saneados y si hubo diagnóstico en stderr. El código de salida del ejecutor es 1 cuando falla una comprobación, incluso si el cliente cerró normalmente después del rollback. Un estado de lectura sin evidencia se representa como nulo. No se guardan mensajes SQL sin sanear ni datos privados. No se reintenta ni se reconecta. [Ejecutor PowerShell](../../scripts/verify-a345-auth-hosted-identity.ps1) · [Protocolo SQL](../../scripts/a345-auth-hosted-identity.sql).

## Pruebas ejecutadas

Se inició PostgreSQL 17.12 en un clúster desechable, con escucha exclusiva en `127.0.0.1:55846`, rol sintético `a346_local` y datos inventados. Se ejecutaron la plantilla y el parser del protocolo, con rol, puerto y valores de prueba sustituidos en memoria. Cada caso arrancó un solo cliente local. El flujo tenía su propia conexión de fixture local, separada de los casos. La prueba no ejecutó el script A3.45 ni sus guardas remotas. Se confirmó el cierre del proceso servidor y la eliminación del clúster.

| Caso | Código de `psql` | Resultado |
| --- | --- | --- |
| Expresión original con `ON_ERROR_STOP` | 3 | `22P02`, reproducción del defecto |
| Protocolo corregido con destino de prueba válido | 0 | Una sesión, `READ ONLY` confirmado, cuatro registros válidos, rollback y cierre confirmados |
| Puerto esperado distinto del puerto real | 0 | Identidad rechazada, ningún registro de datos, rollback y cierre confirmados |
| Transacción de escritura inyectada en la plantilla de prueba | 0 | La guarda rechazó el modo de escritura antes de las lecturas, con rollback y cierre |
| Error al iniciar la transacción | 3 | `42601`, sesión abierta, transacción y rollback sin confirmar, cliente cerrado |
| Relación inexistente inyectada en la consulta intermedia | 0 | `42P01` registrado, las etapas de datos posteriores no se ejecutaron, rollback y cierre confirmados |

El código 0 en los casos rechazados indica que el cliente terminó el protocolo, incluido el rollback. El código de la aplicación distingue el rechazo y el error por las comprobaciones y el SQLSTATE. La inspección del SQL confirmó que la plantilla conserva las consultas de identidad, metadatos, cuenta, perfil, hogar y membresía. La prueba no otorga evidencia sobre Supabase ni cambia la autorización.

## Cierre

Se modificaron únicamente `scripts/a345-auth-hosted-identity.sql`, `scripts/verify-a345-auth-hosted-identity.ps1` y el informe A3.45, y se añadió este informe. La rama permaneció en `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, con el índice vacío. Los demás cambios preexistentes se conservaron. Coinciden las huellas de A3.24 y 0065. El marcador de un solo uso de A3.45 sigue presente. No hubo conexiones remotas, staging, commit ni push. Toda nueva sesión remota necesita una autorización separada.

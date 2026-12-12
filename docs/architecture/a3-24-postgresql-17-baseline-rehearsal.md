# A3.24 — Rehearsal integral del baseline sellado

**Veredicto actual `PASS_POSTGRESQL_17`.** El 25 de noviembre de 2026, el tercer intento ejecutó de principio a fin el bootstrap sellado y su seed en PostgreSQL 17.12 local, en la base nueva `housemate_a324_owner`. Terminó con `A324_EXIT=0` en 3,9762462 s y `A324_SEALED_REHEARSAL_PASS`.

El transcript y el log SQL están en `%LOCALAPPDATA%\HouseMatePG17\a324-19b5e14a-13ab-4dd1-828a-8ae66647e543`. Se verificó el transcript y los tres hashes sellados después de la ejecución. El servidor confirmó el directorio `C:/Users/user/AppData/Local/HouseMatePG17/data`.

| Verificación | Resultado del tercer intento |
|---|---|
| Bootstrap e inventario del esquema | Pasó con 63 cuerpos verificados por hash. 0063 quedó excluida y el flujo ensayado completó sin ella. |
| Categorías | Pasó el contraste de las 134 categorías con el manifiesto, incluidas sus relaciones. |
| Aprovisionamiento | Pasaron OWNER/ACTIVE por usuario y repetición idempotente. |
| Invitaciones y RLS | Pasaron MEMBER/ACTIVE y aislamiento RLS. |
| Integridad y configuración | Pasaron los controles del fixture sobre constraints, índices, triggers, ACL y Realtime. |

El clúster y las bases se conservan como evidencia. Sigue pendiente la paridad exacta con Supabase PostgreSQL `17.6.1.155`. El ensayo fue local y no cambia el ledger ni autoriza el corte. El índice Git se verificó vacío.

## Intentos fallidos del 25 de noviembre

El primer bootstrap se detuvo en la línea 4324 al asignar a `postgres` la propiedad de `fn_lock_whatsapp_active_membership` en 0041. El clúster se inicializó con `housemate_a324_admin` y carecía del rol `postgres`. Salida 3 en 2,89 segundos. El SHA-256 del SQL ejecutado coincide con A3.23.

La evidencia está en `%LOCALAPPDATA%\HouseMatePG17\a324-598c018b-b9f8-4f7c-9ec5-78f343b90c82`. Se conservó `housemate_a324` para el diagnóstico. El segundo intento preparó el rol de plataforma `postgres` sin inicio de sesión sobre el mismo clúster aislado.

El segundo intento, en `housemate_a324_retry`, llegó a 0052 y se detuvo en la línea 7275 con `Financial write tables must remain owned by postgres` (salida 3, 3,82 s). Crear el rol permitió superar 0041, pero las tablas iniciales se crearon bajo `housemate_a324_admin`. Se preservó la evidencia en `%LOCALAPPDATA%\HouseMatePG17\a324-71286351-63b0-496c-b9f0-4259a265e1ae`. El ejecutor actualizado usa `SET ROLE postgres` tras el preflight y ejecuta el reintento sobre una tercera base vacía, `housemate_a324_owner`. El paquete sellado permanece intacto.

## Estado inicial del 24 de noviembre

El veredicto inicial fue `BLOCKED_PG17_UNAVAILABLE`. En esa inspección todavía no había un servidor PostgreSQL 17 utilizable.

## Entorno local

Host `DESKTOP-K0ISP59`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`. Se revisaron el registro de instalaciones de Windows, los servicios, el PATH, los directorios de instalación y los dos espacios de trabajo locales.

| Recurso | Ruta o nombre | Resultado |
|---|---|---|
| Servidor instalado | `C:\Program Files\PostgreSQL\18\bin\postgres.exe` | `postgres (PostgreSQL) 18.4`. Registro del instalador `18.4-2`. |
| Cliente SQL | `C:\Program Files\PostgreSQL\18\bin\psql.exe` | `psql (PostgreSQL) 18.4`. |
| Cliente de inspección de backups | `C:\Program Files\PostgreSQL\18\bin\pg_restore.exe` | `pg_restore (PostgreSQL) 18.4`. |
| Binario embebido en el checkout | `node_modules/@embedded-postgres/windows-x64/native/bin/postgres.exe` | `postgres (PostgreSQL) 18.4`. |
| Servicio registrado | `postgresql-x64-18` | En ejecución. Se dejó intacto. |

No hay una versión de servidor observada mediante SQL en este incremento. Los valores de la tabla provienen de `--version` y Windows. No se acreditaron una instancia local 17 ni permisos para crear una base aislada en ella.

## Artefactos observados

Se calcularon hashes sin regenerar el paquete. Coinciden con A3.23.

| Archivo | SHA-256 |
|---|---|
| `20261123000100_housemate_clean_baseline.sql` | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| `categories-only.sql` | `C1AE831C54EC3624EC7289E2D8D2CCC55D5778A7BEE81DDF3968E5624C117F9B` |
| `manifest.json` | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |

A3.23 verificó en esos mismos bytes los 63 cuerpos SQL en orden, con 0001–0062, la variante de 0030, 0064 y la exclusión de 0063. La coincidencia de hashes conserva esa evidencia estática. Ningún archivo SQL del paquete se ejecutó en A3.24.

## Verificaciones pendientes al 24 de noviembre

| Verificación | Resultado |
|---|---|
| Bootstrap integral y esquema final | Pendiente |
| 134 categorías, contenido y relaciones | Pendiente |
| Hogar Personal por usuario Auth y OWNER/ACTIVE | Pendiente |
| Idempotencia del aprovisionamiento | Pendiente |
| Invitados MEMBER/ACTIVE y aislamiento RLS | Pendiente |
| Ausencia de dependencia de 0063 durante la ejecución | Pendiente. Solo hay evidencia estática de A3.23. |
| Coherencia entre objetos creados y manifiesto | Pendiente. Los hashes de los archivos sí coinciden. |

El 24 de noviembre no se generaron logs SQL porque la ejecución todavía no había comenzado. Los resultados del 25 de noviembre están registrados al inicio de este informe.

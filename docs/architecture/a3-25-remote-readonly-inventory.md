# A3.25 — Inventario remoto de solo lectura

## A3.25-R3 — Reintento autorizado

**Veredicto R3 `BLOCKED_LEDGER_INVENTORY`.** Una sesión remota autorizada completó el inventario de catálogo y terminó con `ROLLBACK` y salida 0. El ledger esperado no se identificó. El contraste de catálogos se completó localmente a partir de las dos capturas.

El archivo `%LOCALAPPDATA%\HouseMateBackups\A325-R3\remote.jsonl` tiene SHA-256 `EB8E2B4E311867A325416398F73052F5331851A8D9A124F9CBE986D976F2815B`. El manifiesto TLS confirma el Session Pooler aprobado, `verify-full` y la CA de HouseMate. La sesión registró base `postgres`, rol efectivo y de sesión `postgres`, esquema inicial `public`, `transaction_read_only=on`, puerto 5432 y `pg_is_in_recovery()=false`. El servidor reportó **PostgreSQL 17.6**, `server_version_num=170006`, Linux x86-64 y GCC 15.2.0. La salida no incluye sufijo del build Supabase, así que no acredita `17.6.1.155`. El ejecutor solo emitió consultas de catálogo, controles de sesión y `ROLLBACK`. No hubo escrituras ni segunda conexión.

### Ledger y catálogo observados

La búsqueda no vio `supabase_migrations.schema_migrations`. Solo devolvió `auth.schema_migrations` (`version varchar(255)`) y `realtime.schema_migrations` (`version bigint`, `inserted_at timestamp(0)`). Ambas quedan protegidas como administradas. No se leyeron sus filas ni se infirieron versiones de HouseMate. R3 emitió `LEDGER_STRUCTURE_UNVERIFIED`. No hay candidatos de conciliación acreditados.

Se capturaron 10 esquemas, 90 relaciones, 198 tipos, 158 rutinas, 288 constraints, 244 índices, 330 triggers, 2 políticas RLS y 2.550 dependencias. La captura confirma la FK de `public.tb_users` hacia `auth.users` y la membresía de `public.tb_notifications` en `supabase_realtime`. Las extensiones observadas fueron `pg_stat_statements 1.11`, `pgcrypto 1.3`, `plpgsql 1.0`, `supabase_vault 0.3.1` y `uuid-ossp 1.1`.

| Alcance | Clasificación inicial | Evidencia |
|---|---|---|
| Tablas `public.tb_*` | `DIVERGENT` | 18 coincidencias, una diferencia de RLS y nueve faltantes. |
| Auth, Storage, Realtime, extensiones y otros esquemas de plataforma | `PROTECTED_SHARED_OR_MANAGED` | Inventario de catálogo. |
| Esquema `portfolio` visto dentro de la misma base HouseMate | `PROTECTED_SHARED_OR_MANAGED` por precaución | 15 relaciones catalogadas. Esto no implica acceso al proyecto Supabase independiente. |
| Firmas, huellas, ACL, constraints y dependencias por objeto | Véase matriz | Comparación por identidad en ambas capturas. |

### Contraste con el baseline sellado

El operador ejecutó el [capturador local](../../scripts/capture-a325-local-baseline.ps1) con la misma proyección. El preflight validó `127.0.0.1:55432`, PostgreSQL 17.12 y la base `housemate_a324_owner`. La salida confirmó `ROLLBACK`. SHA-256 de `local-baseline.jsonl` `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF`.

La matriz está en `C:\Users\user\Documents\Codex\a325-r3-catalog-diff.csv`, SHA-256 `A488BCC3FD40D1D464C5A103C6E8E9C9839107FCC79B5F34F3444620DE628B9C`. Agrupa por colección y claves de identidad, conserva la clasificación y el resultado subyacente para los objetos protegidos, e identifica los campos distintos. Son registros del catálogo, incluidos ACL y aristas de dependencia, por lo que los conteos no representan objetos únicos.

| Clasificación | Registros |
|---|---:|
| `MATCH` | 1.024 |
| `MISSING` | 3.021 |
| `DIVERGENT` | 600 |
| `REMOTE_ONLY` | 1.239 |
| `UNKNOWN` | 36 |
| `PROTECTED_SHARED_OR_MANAGED` | 8.187 |

En `public.tb_agent_category_drafts`, RLS figura deshabilitado en el remoto y habilitado en A3.24. Las nueve tablas faltantes en remoto son `tb_whatsapp_admission_gate`, `tb_whatsapp_event_forensic_evidence`, `tb_whatsapp_event_forensic_proposal_refs`, `tb_whatsapp_event_receipts`, `tb_whatsapp_legacy_identity_retirements`, `tb_whatsapp_link_attempt_buckets`, `tb_whatsapp_link_challenges`, `tb_whatsapp_link_events` y `tb_whatsapp_links`. Entre rutinas fuera del conjunto protegido, 2 coinciden, 47 divergen y 80 faltan según la proyección.

`MATCH` significa igualdad de los campos capturados. Las diferencias textuales y de huellas pueden reflejar distintos builds o representaciones del catálogo y requieren revisión antes de inferir cambios semánticos. Una clave repetida queda `UNKNOWN`. El marcado de protección es conservador e incluye plataforma, esquemas ajenos, objetos compartidos y fixtures. Los objetos exclusivos del remoto quedan sujetos a revisión de alcance con preservación por defecto. La matriz no autoriza retiradas ni acredita el historial de ejecución de migraciones.

Antes de diseñar el corte faltan aclarar la procedencia del historial de HouseMate, adjudicar las diferencias de privilegios y dependencias compartidas, y aprobar una lista explícita de objetos y dependencias. El contraste no abrió otra sesión remota ni modificó datos o configuración.

## A3.25-R2 — Diagnóstico TLS sin red

**`PASS_TLS_DIAGNOSTIC_PREPARED`**, con causa **`TLS_ROOT_CA_UNDETERMINED`**. El operador confirmó que `%USERPROFILE%\Downloads\prod-ca-2021.crt` fue descargado desde HouseMate → Database Settings → SSL Configuration. La comprobación local del operador devolvió la huella registrada y confirmó que el helper prepara `verify-full` para el hostname y puerto aprobados. `prod-ca-2021 (1).crt` tiene la misma huella. La procedencia confirmada permite designar el primer archivo como referencia local. El anclaje de la cadena del Session Pooler no se verificó en R2.

Ambos archivos son PEM legibles, con restricción CA y el mismo Subject e Issuer, `CN=Supabase Root 2021 CA, O=Supabase Inc, L=New Castle, S=Delware, C=US`. Vigencia del 28 de abril de 2021 al 26 de abril de 2031, a las 10:56:53 UTC. Huella SHA-256 sobre DER `807025AD50D4ED219D2C9C7D299C004F824EB00CF7F65AFEF607D07B72E6CAFA`.

R1 usó `psql 17.12` y el `libpq.dll` adyacente informa 17.12 en sus metadatos. Seleccionó `C:/Program Files/Git/mingw64/ssl/certs/ca-bundle.crt`, un bundle legible distinto de los PEM candidatos, con `verify-full`, mínimo TLS 1.2 y GSS deshabilitado. Conservó el hostname `aws-0-us-east-1.pooler.supabase.com` para verificación, aunque fijó una IPv4 de transporte con `hostaddr`. El estado conservó solo la categoría TLS, no el mensaje nativo, así que no distingue cadena incompleta, confianza, vigencia, nombre o negociación.

El [helper local](../../scripts/a325-tls-diagnostic.ps1) valida un PEM, calcula metadatos y fija el hostname, puerto y `verify-full`. Para un intento futuro autorizado, el lanzador puede recoger stderr en memoria y pasar a `New-A325TlsEvidence` la configuración, stderr, código de salida, excepción de proceso (si existe) y lista de secretos conocidos en formas literal y codificada. El helper conserva el texto diagnóstico tras redactar URIs, asignaciones y secretos suministrados. Conserva HRESULT, código Win32 y cadena de excepciones cuando existen. `psql` no expone necesariamente un código TLS estructurado. Guardar solo el objeto sanitizado y revisar antes de compartirlo. Se probó localmente con un fallo simulado de hostname y dos formas de credencial.

R2 no realizó DNS, TCP, TLS, descargas ni consultas. No se modificaron R1, baseline, migraciones, firewall o certificados del sistema. Cualquier nueva sesión requiere autorización propia.

## A3.25-R1 — Ejecución manual autorizada

**Resultado R1 `BLOCKED_TARGET_IDENTITY`.** El único intento manual terminó con `EXIT=2`, `ERROR_CLASS=tls_certificate` y `ROLLBACK=False`. Se comprobó que `remote.jsonl` quedó en cero bytes. No se acreditó la sesión, no comenzó una transacción observable y no se ejecutaron consultas de inventario ni escrituras. El detalle de la validación TLS es indeterminado porque el ejecutor solo conservó la categoría. Evidencia en `%LOCALAPPDATA%\HouseMateBackups\A325-R1`. No hubo reintento. Mantener `verify-full` y revisar la CA documentada del Session Pooler antes de solicitar autorización para un intento nuevo.

El [ejecutor R1](../../scripts/run-a325-r1.ps1) valida configuración, hashes y A3.24 antes de reservar un único intento. Fija una IPv4 resuelta para el Session Pooler autorizado y configura TLS mediante `verify-full` con el hostname. La reserva local evita repetir el intento accidentalmente. Los errores se guardan por categoría sin conservar stderr sin filtrar.

Se captura la estructura del ledger antes de consultar sus entradas. La proyección conserva versiones, nombres y fechas reconocidas. El catálogo usa huellas de definiciones de rutinas y vistas para evitar exportar cuerpos con posibles secretos. Las huellas son comparables con la misma proyección local y pueden divergir por diferencias de decompilación entre builds. No se consulta contenido financiero, Auth o Storage. Hasta recibir la evidencia de la corrida, siguen pendientes la identidad PostgreSQL, la conciliación analítica del ledger y la matriz de diferencias frente al baseline. El corte permanece fuera de alcance.

**Veredicto actual `BLOCKED_TARGET_IDENTITY`** (25 de noviembre de 2026). El usuario resolvió el bloqueo de configuración local con `{ ref: true, url: true }`. La invocación única de `psql` 17.12 contra el Session Pooler aprobado, con TLS `verify-full`, terminó con código 2. Windows rechazó el acceso TCP con `10013` en las direcciones devueltas para el mismo hostname. Se establecieron cero sesiones PostgreSQL y se ejecutaron cero consultas remotas. La identidad del servidor y el modo de la transacción quedaron sin observar.

La invocación y su salida se preservaron en `C:\Users\user\Documents\Codex\a325-f2eb1dcf-e10c-47bb-96d4-56962aef3433`. `remote.jsonl` quedó vacío y `stderr.txt` contiene el error de conexión. No se lanzó otra invocación. Para reanudar se debe resolver la restricción TCP y acordar un nuevo intento.

## Preflight inicial

La referencia literal `E2E_ALLOWED_SUPABASE_PROJECT_REF` en `.env.local` coincide con `ikrnstbdpthdejiqrzoz`. `E2E_SUPABASE_URL` está definida mediante una referencia de entorno y ninguno de los dos valores E2E estaba disponible directamente en el proceso. El intento de resolverlos con el cargador de Next.js terminó con `EPERM` al acceder a `C:\Users\user`. La URL PostgreSQL del proceso coincide en host y referencia de tenant con el Session Pooler aprobado. Queda pendiente la comprobación independiente de la URL E2E efectiva. La revisión local no imprimió credenciales ni URLs de conexión.

Los tres SHA-256 del paquete coinciden con A3.23 y el informe A3.24 registra `PASS_POSTGRESQL_17` sobre 17.12. La identidad del servidor remoto, su versión exacta y el modo de transacción no fueron observados. Ledger, catálogo, dependencias, clasificación de objetos protegidos y contraste remoto quedan pendientes. Sin inventario remoto no se proponen candidatos de conciliación ni de retirada.

Desde PowerShell en el checkout, verificar la resolución efectiva con un comando que solo muestra indicadores booleanos.

```powershell
node -e "const e=require('@next/env').loadEnvConfig(process.cwd(),true).combinedEnv;const h='https://ikrnstbdpthdejiqrzoz.supabase.co';console.log({ref:e.E2E_ALLOWED_SUPABASE_PROJECT_REF==='ikrnstbdpthdejiqrzoz',url:[h,h+'/'].includes(e.E2E_SUPABASE_URL)})"
```

Ambos indicadores resultaron verdaderos en la sesión del usuario. El próximo intento deberá confirmar TLS estricto, destino, identidad PostgreSQL y la transacción de solo lectura antes del inventario, y terminar con `ROLLBACK`.

No se ejecutó SQL remoto ni se modificó el ledger. Se preservaron los cambios locales y el índice sigue vacío. Sin commit ni push.

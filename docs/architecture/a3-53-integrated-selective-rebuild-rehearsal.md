# A3.53 — Ensayo integral de reconstrucción selectiva

**Veredicto `PASS_REBUILD_PACKAGE_LOCALLY_REHEARSED_READY_FOR_CUTOVER_APPROVAL`.** Pasaron las tres pruebas de cierre y el ensayo integral local de 18 etapas. Se adjudicó la frontera capturada de 1.071 aristas. La aprobación solicitada sigue sujeta al cotejo obligatorio del destino antes de retirar cualquier objeto.

## Guarda integrada

El [manifiesto alojado](../../deployment/housemate-rebuild-rehearsal/perimeter-hosted.json) tiene SHA-256 `C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5`. Referencia por ordinal las definiciones de tabla, rutina y tipo en el catálogo A3.49 sellado. Registra dueño, clase, firma, huella de rutina cuando existe, aristas incidentes por etiqueta y tratamiento candidato. La estructura objetivo sigue referenciada por el hash de A3.24. Las aristas indirectas y compartidas siguen en el catálogo fuente, y para una retirada alojada se deben adjudicar explícitamente las auxiliares que escapan a la coincidencia por etiqueta. No se sustituyen definiciones alojadas por las del fixture.

En local se captura una proyección tras instalar el prefijo sellado. La guarda compara ambos sentidos como multiconjuntos, sin OID históricos ni orden incidental. Incluye nombres y firmas, columnas, ACL, owner, políticas, triggers, índices, constraints, enums, membresías y aristas. Normaliza la identificación de triggers internos de FK por su relación y constraint. La retirada comprueba exclusividad de sesiones, toma un bloqueo asesor y bloqueos de tabla en la misma transacción, y vuelve a comparar antes de llamar a la retirada restrictiva. La exclusión operativa de otros ejecutores y escritores es obligatoria para un corte real, en particular para DDL sobre rutinas y dependencias que los bloqueos de tabla no cubren.

En el ensayo completo, el perímetro válido pasó, se rechazaron raíz ausente, rutina inesperada, columna modificada, dependiente inesperado y dependiente en Storage, y la sustitución de una vista auxiliar con un OID nuevo no produjo diferencias. Las sondas negativas compararon el estado protegido y las mutaciones de prueba se revirtieron. El rechazo del sello se evalúa antes de crear el clúster. La ejecución inicial bloqueada por el socket no produjo evidencia SQL.

Evidencia de la revisión final ejecutada por el operador en `C:/Users/user/Documents/Codex/A353-bc067537074244ecba2636d9314ab214`. `status.json` registra `COMPLETED`, 18 códigos 0 y `clusterRemoved=true`, SHA-256 `0794C3575DE300E5A9A6E0AE93894761C02E4569804BC1329454F88A46E83E5B`. El log de sondas tiene SHA-256 `06FB467CAECCDBA05E81726A9CD530F97061506BBFA93C3E8E467953B6F8300A`. El manifiesto ejecutado tiene SHA-256 `839DE3B04E7004E42FD525229BEE21F9C5ED5D05054D4148627F2BF60BCC078E`.

Para continuar en PowerShell normal, desde el mismo checkout:

En el intento manual `A353-f1368a9b20eb4cfe978676853e4d1ef7`, el servidor arrancó y la primera sonda rechazó correctamente el renombrado de `public.tb_categories`. Windows PowerShell 5.1 convirtió el `NOTICE` escrito por `psql` en stderr en `NativeCommandError` con la política global `Stop`. El ejecutor se detuvo antes de la retirada y eliminó el clúster. Se ajustó exclusivamente la captura de salida de las etapas nativas para conservar los avisos y decidir por el código de salida de `psql`, manteniendo `ON_ERROR_STOP=1`. La ejecución completa sigue pendiente.

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
& .\deployment\housemate-rebuild-rehearsal\Run-Local.ps1
```

## Paquete y resultado

[Paquete local](../../deployment/housemate-rebuild-rehearsal/Run-Local.ps1) · [Manifiesto](../../deployment/housemate-rebuild-rehearsal/manifest.json) · [Runbook r4](a3-41-rebuild-runbook-r4.md).

Desde la raíz del checkout se ejecutó:

```powershell
& .\deployment\housemate-rebuild-rehearsal\Run-Local.ps1
```

El manifiesto verifica los sellos de la guarda y las sondas, los manifiestos base y de extensión y los bytes de A3.24 (`2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC`), seed y 0065 (`9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C`). Comprueba el orden 0001–0062 y 0064. No aplica 0063. [A3.49](a3-49-remote-readonly-rebuild-preflight.md) · [A3.42](a3-42-personal-continuity-capture.md).

El ensayo final guardó su evidencia en `C:/Users/user/Documents/Codex/A353-65b08d0846984554b98d495cfb267633`. `status.json` registra `COMPLETED`, 16 etapas con código 0 y `clusterRemoved=true`; SHA-256 `895FB60E96E45BC568EF013EC0CF917003147612ED01ABBE777A1C9595CE0214`. `retirement.log` contiene 19 tablas, 49 funciones por firma y 6 enums, con OID del ensayo; SHA-256 `65D9AF5303BA93899AE5D58702E003C7D6957E1820210259252F5E6B664AA670`. Se cotejaron las identidades de las tablas y firmas, sin nombres de parámetros, con la proyección alojada A3.49.

## Secuencia y controles ensayados

- PostgreSQL 17.12 desechable, puerto local, conexión fija a `127.0.0.1` y comprobación de directorio, servidor, usuario y base antes de SQL. El fixture carga Auth, Storage, la publicación preexistente y una relación protegida. Se registra el estado inicial de esos componentes antes del prefijo sellado 0001–0042.
- El prefijo reproduce las relaciones existentes y deja ausentes las nueve tablas WhatsApp de A3.50. La diferencia de raíces frente al fixture protegido determina el perímetro local exacto. La retirada ordena políticas y triggers de las tablas candidatas, funciones por firma, tablas y enums mediante operaciones restrictivas. Un dependiente ajeno sintético causó el rechazo esperado y el subbloque revirtió su intento. Se verificó después el mismo estado protegido.
- Se aplicaron A3.24 intacto, 0065 y el seed. Se verificaron 134 categorías, las nueve tablas creadas, ausencia de gastos, ingresos y metadatos de recibos anteriores, y notificaciones vacías. Se restauraron UUID y campos del hogar, perfil y membresía sintéticos contra el padre Auth preservado. Se comprobaron la membresía explícita de notificaciones, la publicación y su miembro ajeno, defaults intactos, denegación efectiva de TRUNCATE para roles cliente y UPDATE de `read_at`.
- Pasaron creación de gastos e ingresos, recibos, admisión y recibos de eventos WhatsApp, vinculación, autorización, selección de hogar y bloqueo de membresía. La evidencia previa de los harnesses de aplicación con mocks se reutilizó. Los datos de Personal y el estado de Storage son sintéticos. Los fixtures no prueban acceso alojado ni entrega de suscripciones. [A3.51](a3-51-dependency-closure-realtime-local-validation.md) · [A3.52](a3-52-storage-continuity-whatsapp-contract-validation.md).

## Resolución de las aserciones

Las denegaciones reproducidas en A3.52 eran esperadas. El rol cliente debe recibir `42501` al invocar el RPC protegido de vinculación y `service_role` debe recibir `42501` al llamar directamente al helper de propuestas que 0061 revoca. Las pruebas anteriores volvían a lanzar la denegación cuando el texto localizado no coincidía con inglés. Se conservaron la invocación, el fallo ante una autorización inesperada y las comprobaciones de ACL. Las aserciones capturan `insufficient_privilege` y pasan con el servidor en español. No se modificó ningún permiso ni SQL sellado. [Vinculación](../../tests/phase-4-whatsapp-linking.sql#L187) · [Autorización](../../tests/phase-4-whatsapp-authorization.sql#L80).

## Recuperación y puerta pendiente

El baseline sellado contiene límites `COMMIT` y agrega valores de enum en 0015 y 0017 antes de tramos que los utilizan. Una envoltura exterior no garantiza atomicidad y cambiar esos límites alteraría los bytes y la semántica ensayada. La retirada es transaccional. El replay, 0065, seed y continuidad tienen tramos separados. Un fallo tras el commit de retirada exige reconciliar el catálogo con el último tramo acreditado y el backup. Conservar el registro de la ejecución, mantener tráfico cerrado y no reintentar automáticamente.

Antes de solicitar la ejecución, preparar un manifiesto de retirada con definición/identidad y aristas esperadas para las 74 raíces y sus auxiliares. Incluir el vínculo automático a Realtime y los triggers internos de la FK de Auth. La coincidencia de nombres y firmas con A3.49 permite acotar la tarea. Cotejar las definiciones y dependientes efectivos con el estado previsto y la adjudicación sellada antes de habilitar la retirada. Obtener, bajo autorización propia, un backup actualizado verificable, una captura vigente de Personal y confirmaciones de destino, Auth, ausencia de escritores, webhooks y jobs, y versión de aplicación compatible. Ningún comando de este paquete se dirige al entorno remoto.

El alcance aprobado descarta historial financiero y metadatos de recibos. Conserva los archivos y metadatos administrados por Storage aunque queden huérfanos, además de Auth y componentes protegidos. No hubo conexiones externas, cambios remotos, descifrado DPAPI ni staging.
## Cierre definitivo

- **Firma.** Se sustituyó temporalmente `public.fn_set_updated_at()` por la firma `public.fn_set_updated_at(integer)`. La guarda emitió `P3501` antes de la retirada. Se revirtió la sonda y se comprobó el OID original, la ausencia de la firma alternativa y el estado protegido.
- **Manifiesto.** Una copia temporal con la exclusión cambiada de 0063 a 0062 fue rechazada por el hash fijado en el runner antes de crear clúster o ejecutar SQL. La huella del original coincidió después.
- **Concurrencia.** La sesión A bloqueó `tb_categories` y validó la guarda. Durante esa ventana, la sesión B intentó añadir una columna y recibió `55P03`. La guarda volvió a pasar en A y se cotejó la preservación. El resultado cubre DDL que requiere un bloqueo incompatible sobre la relación. El mantenimiento debe excluir otros ejecutores, clientes y escritores, incluidos procesos capaces de cambiar rutinas sin bloquear las tablas.
- **Repetición final.** Los clústeres de las sondas y del replay se eliminaron. El estado de las sondas `A353-baa9900203d84948a473fbbfe734b674` tiene SHA-256 `748635C2C0BEC9D29F26E247C3FF92F0468CCF4B388CDBDD3B27BE780391AEEE`. Las 18 etapas del replay final `A353-c69cab7f68464e5abd62526291336bbd` devolvieron 0; SHA-256 del estado `0EFD987E9DB4DEE508EC19023B60A63ECDB6CB4D040C5F09B2FFCD3B83F0FA8C`. Ambos estados se conservan bajo `C:/Users/user/Documents/Codex`.

La adjudicación `C:/Users/user/Documents/Codex/a353-auxiliary-adjudication.csv` conserva las 1.071 aristas iniciales y sus ordinales A3.49. Quedaron cero sin clasificación en esa frontera: 543 internas o automáticas, 313 hacia requisitos preservados, 213 normales dentro de la frontera de raíces y dos del único vínculo de publicación aprobado. Las aristas de Auth hacia la FK son internas; la clave e índice de Auth permanecen preservados. Se revisó además el inventario de aristas por dependientes normales ajenos entrantes a identidades públicas. Cualquier arista nueva o cuya correspondencia inequívoca no se pueda probar al cotejar el catálogo vigente bloquea la retirada, incluso si ambas identidades están en `public`. SHA-256 de la adjudicación `F5E1AF7885D1F5FAE727ED94375D39539051FF4F6E2F1DF4382C9533F4B1FC66`.

Sellos finales: manifiesto de ejecución `839DE3B04E7004E42FD525229BEE21F9C5ED5D05054D4148627F2BF60BCC078E`, manifiesto alojado `C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5`, runner `823D1B976044958A05DFC72454AC87EBBAA0CDC6B5ED7ED3B0AEEE28A7860D60`. El paquete ejecuta únicamente en loopback. La aprobación requerida es para preparar y ejecutar el corte bajo sus guardas, no para reutilizar el fixture contra el destino.

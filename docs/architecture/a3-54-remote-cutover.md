# A3.54 — Corte remoto selectivo de HouseMate

**Estado `NOT_STARTED`.** El bloqueo externo de nuevas entregas WhatsApp quedó acreditado por la evidencia del operador. El control de actividad PostgreSQL del operador pasó. El drenaje de invocaciones anteriores se acredita mediante sus registros de finalización o una vez transcurrido el máximo publicado desde el bloqueo. El único usuario y mantenedor se compromete a no usar la aplicación ni ejecutar operaciones ajenas al corte. La exclusión de escritores humanos es operativa.

## Evidencia del 9 de diciembre

El operador publicó `housemate-maintenance-whatsapp-a354` con acción `Deny` para `/api/webhooks/whatsapp` y confirmó ese callback en Meta. El POST vacío recibió HTTP 403 con `X-Vercel-Mitigated: deny` a las 11:47:32 de Bogotá (16:47:32 GMT), ID `iad1::nkcmr-1796834852598-3e14d5af6690`. Mantener la regla hasta A3.55. El operador observó que Vercel Schedules muestra la pantalla introductoria sin tareas visibles, y que Supabase solo muestra Data API y Vault instalados. No identificó procesos o conexiones de escritura ajenos al corte.

El operador ejecutó el control PostgreSQL a las 12:03:23 de Bogotá (17:03:23 UTC). El destino quedó verificado. La sesión fue de solo lectura y confirmó rollback y cierre. Se observaron cero conexiones activas o con transacción abierta, cero sesiones opacas y cero transacciones preparadas. La extensión Cron no estaba instalada. Esta evidencia corresponde a la instantánea de actividad.

La comprobación ocurrió 15 minutos y 51 segundos después del POST bloqueado. Vercel admite hasta 30 minutos con Fluid Compute en configuraciones compatibles. Si la regla permaneció activa, a partir de las 12:17:32 de Bogotá (17:17:32 UTC) ese límite publicado cubre también las invocaciones anteriores al bloqueo. Antes de esa hora, se necesita acreditar su finalización o el límite efectivo del despliegue. [Duración máxima de Vercel Functions](https://vercel.com/changelog/vercel-functions-can-now-run-up-to-30-minutes).
Protocolo preparatorio de solo lectura, desde PowerShell normal con el entorno aprobado. No inicia el backup ni la retirada:

```powershell
Set-Location -LiteralPath 'C:\Users\user\Documents\Altscore\housemate-ai'
$ca = 'C:\Users\user\Documents\Portafolio\Portfolio\backend\certs\prod-ca-2021.crt'
& .\scripts\check-a354-maintenance.ps1 -CaPath $ca
```

El [verificador](../../scripts/check-a354-maintenance.ps1) devuelve solo agregados, confirma READ ONLY, rollback y cierre. Actividad, sesiones opacas, transacciones preparadas o Cron requieren resolver su alcance antes del backup. Repetir la comprobación inmediatamente antes de la retirada. Codex permanece en la cuenta Windows aislada. No intentó una nueva conexión ni una captura DPAPI.

## Alcance autorizado

El corte se limita a HouseMate `ikrnstbdpthdejiqrzoz`, base `postgres`, Session Pooler `aws-0-us-east-1.pooler.supabase.com:5432` con TLS `verify-full`. Se preservan Personal, su perfil y membresías con identidad y vínculo Auth originales, y los componentes administrados, compartidos o ajenos. Se descartan el historial financiero, los metadatos históricos de recibos y las notificaciones históricas. Se preserva Storage incluso si quedan archivos sin referencias de aplicación. Solo se contempla restablecer la membresía de `tb_notifications` en `supabase_realtime`. El proyecto `portfolio` y la reapertura de tráfico quedan excluidos.

## Preflight local

| Control | Resultado |
| --- | --- |
| Git | Rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Al inicio había 12 archivos rastreados modificados y 151 sin seguimiento. |
| Manifiesto A3.53 | SHA-256 `839DE3B04E7004E42FD525229BEE21F9C5ED5D05054D4148627F2BF60BCC078E` |
| Perímetro alojado | SHA-256 `C4B9C5485BD683C3B413240AB379E83AA9D86F36A1C6D1E097D9F2F28867C5A5` |
| A3.24 | SHA-256 `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC`. Manifiesto conserva 0001–0062 y 0064, con 0063 excluida. |
| 0065 | SHA-256 `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |

La adjudicación de A3.53 sirve como expectativa sellada para cotejar las 74 raíces y 1.071 aristas. El runner y su guarda local dependen de un catálogo de referencia creado por el fixture. No se adaptó ese delta de laboratorio para autorizar una retirada alojada. Tampoco se ejecutó el runner local. [Ensayo A3.53](a3-53-integrated-selective-rebuild-rehearsal.md) · [Runbook r4](a3-41-rebuild-runbook-r4.md).

## Condición de parada

La revisión del checkout encontró la barrera WhatsApp de 0051, que depende de tablas y funciones dentro del perímetro de reconstrucción. Esta barrera puede ser parte de un drenaje previo cuando el entorno la soporta, pero no puede acreditar exclusión durante la retirada y recreación de esos objetos. Además, un estado `DRAINING` admite trabajo de entrega bajo condiciones limitadas. El bloqueo de tablas y la comprobación de sesiones de A3.53 son complementos a la exclusión operativa. Una consulta sin sesiones activas no impide que ingresen nuevos escritores. [Barrera 0051](../../database/migrations/0051_whatsapp_admission_drain_barrier.sql).

No se encontró un mecanismo externo ya acreditado para detener de forma conjunta Web, webhook WhatsApp, trabajos programados, automatización y otros clientes durante todo el corte. El control de despliegues alojados no está disponible desde esta sesión. La captura DPAPI de continuidad también requiere la cuenta Windows habitual del operador. No se intentó eludir estas restricciones.

| Etapa | Estado |
| --- | --- |
| Mantenimiento alojado | Regla WhatsApp publicada y rechazo de borde confirmado por el operador. Actividad PostgreSQL y ausencia de Cron comprobadas. Exclusión de escritores humanos por compromiso operativo. El drenaje queda sujeto al límite temporal indicado. |
| Backup y verificación de restaurabilidad | No iniciados. El backup histórico queda como antecedente. |
| Captura nueva de Personal y comprobación Auth | No iniciadas. A3.42 y A3.47 acreditan sus instantáneas. |
| Ejecutor y preflight alojados | La identidad del destino se comprobó en la sesión de actividad. Pendientes la guarda contra el catálogo alojado y un ejecutor remoto validado. |
| SQL de corte, commit y rollback | No iniciados. No hubo transacción que confirmar o revertir, ni errores SQL que registrar. |
| Validaciones posteriores y A3.55 | No aplican mientras A3.54 siga en `NOT_STARTED`. |

## Continuación

La Web observada usa rutas Next.js para operaciones de negocio y el cliente de navegador para Auth y suscripción de notificaciones. El webhook entra por `/api/webhooks/whatsapp` y comparte el plano Vercel. Supabase REST/RPC es un camino independiente de Vercel, incluidos los clientes autenticados con grants efectivos del catálogo. No se identificaron cron o workers declarados en el checkout; comprobar los paneles y procesos locales, que no están cubiertos por esa inspección.

1. **WhatsApp y reintentos.** Confirmar en Meta el callback activo. El registrado en el runbook es `https://housemate-ai.vercel.app/api/webhooks/whatsapp`. Si la integración sigue activa, la propuesta mínima es una regla temporal Vercel con `Request Path Starts with /api/webhooks/whatsapp` y `Deny` para bloquear solo esa ruta, sin desplegar ni cambiar la suscripción. Requiere aprobación específica de esa regla. Verificar un rechazo de borde con un POST vacío y el evento en Firewall, sin crear un evento real, y comprobar que no hay otro callback activo. La regla bloquea también las redeliveries durante la ventana. Antes del backup, esperar el fin de las invocaciones admitidas antes del bloqueo mediante los registros de Functions y la ventana máxima de ejecución configurada, y comprobar actividad de base. El heartbeat de WhatsApp vive dentro del procesamiento y la barrera SQL por sí sola no cubre la reconstrucción. En A3.55 quitar solo esa regla. Si la integración ya está desactivada, se necesita evidencia de que tampoco hay redeliveries capaces de llegar al handler. [Webhook](../runbooks/whatsapp-webhook-troubleshooting.md) · [Reglas WAF](https://vercel.com/docs/vercel-firewall/vercel-waf/custom-rules).
2. **Tareas y procesos.** No se encontraron schedules declarados en el checkout. Revisar Vercel → Project Settings → Cron Jobs y Supabase → Integrations → Cron → Jobs, si está instalado. Registrar que no hay tareas escritoras o suspender únicamente las activas y esperar sus ejecuciones en curso. Cerrar pestañas y procesos locales de HouseMate: servidor dev, scripts, workers y clientes PostgreSQL distintos del corte. La inspección local de procesos no mostró un Node/psql/pg_dump reconocible por la ruta del checkout. Esto no acredita otros terminales ni integraciones. Reactivar solo tareas previamente activas en A3.55. [Vercel Cron](https://vercel.com/docs/project-configuration/project-settings#cron-jobs) · [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart#activate-deactivate-a-job).

Se mantiene el compromiso del único usuario sin bloquear la Web general ni apagar Data API. Si el operador detecta un cliente REST/RPC automático independiente, detener ese cliente antes del backup. Verificar por metadatos de sesiones que no quedan operaciones incompatibles antes del backup y otra vez justo antes de retirar. El backup actualizado, captura A3.42, comprobación Auth, guarda de perímetro y verificaciones transaccionales y posteriores siguen siendo obligatorios. El operador aplicó únicamente el bloqueo temporal de WhatsApp. Con la evidencia de los escritores automáticos suspendidos, continuar bajo la autorización A3.54 existente, sin reabrir tráfico.

## Adaptación A3.54 del cotejo alojado

Se añadió [el comparador de catálogo](../../scripts/compare-a354-hosted-catalog.cjs). Usa como referencia el catálogo A3.49 sellado y comprueba las referencias de las 74 raíces y las 1.071 aristas adjudicadas. Compara las dos proyecciones A3.49 como multiconjuntos por colección, preservando los órdenes semánticos dentro de cada registro. Una diferencia en cualquier colección detiene el avance. Esta primera versión también puede detenerse ante cambios de catálogo ajenos al perímetro. Un resultado coincidente acredita únicamente la proyección que A3.49 hizo observable.

La ejecución de la prueba local desde Codex terminó con EPERM al resolver la ruta de entrada de Node. No se ejecutó el comparador, no se hizo una nueva conexión y el estado del corte sigue en NOT_STARTED. El comparador se mantiene sin ruta de retirada. Para habilitar el corte todavía se necesita integrar y probar el cotejo en la sesión que mantiene los locks hasta la retirada, y acreditar el backup y la captura vigentes. El cotejo posterior de dos archivos no sustituye el control transaccional.

**Veredicto actual `BLOCKED_REMOTE_EXECUTOR`.** Conservar activa la regla de WhatsApp hasta A3.55.

## Comprobación posterior al drenaje

El 9 de diciembre a las 12:21:59 de Bogotá (17:21:59 UTC), 34 minutos y 27 segundos después del primer rechazo, el operador confirmó de nuevo HTTP 403 y X-Vercel-Mitigated: deny para el callback de WhatsApp. El plazo supera los 30 minutos publicados para invocaciones compatibles. La sesión de actividad posterior verificó el destino y el modo de solo lectura, no observó otras sesiones activas o con transacción abierta, sesiones opacas ni transacciones preparadas, y confirmó ausencia de Cron, rollback y cierre. Esto acredita la comprobación de mantenimiento en esa instantánea. Sigue vigente el compromiso operativo del único usuario. Conservar la regla y volver a comprobar actividad antes de retirar objetos.

El operador también ejecutó el comparador contra la referencia sellada y recibió A349_CATALOG_COMPARISON_MATCH con 74 raíces, 1.071 aristas, cero colecciones distintas y retirementEnabled=false. Queda acreditada la lectura y concordancia interna de la referencia, y queda pendiente la comparación contra el catálogo vigente dentro de la sesión protegida de corte.

**Estado NOT_STARTED y veredicto BLOCKED_REMOTE_EXECUTOR.** El runner de A3.53 aplica la retirada, el baseline, 0065 y la restauración en invocaciones distintas. El baseline sellado contiene COMMIT propios. Envolver esa secuencia intacta en un BEGIN exterior no conserva los locks ni permite revertir todo el corte. Antes de habilitar la retirada se necesita un ejecutor alojado probado que mantenga la guarda y sus locks hasta la retirada, y que acredite los límites transaccionales sin cambiar los sellos. El backup, la captura actualizada y la verificación Auth del corte siguen pendientes.

## Derivación transaccional A3.54

El generador local scripts/New-A354TransactionBodies.ps1 verifica los dos sellos SQL, exige 0001–0062 y 0064 y conserva el orden. Reemplaza por comentarios 60 pares de control del baseline y un par de 0065, con líneas registradas en el manifiesto. Los únicos límites internos se identifican explícitamente en 0015 (1390 y 1394) y 0017 (1434 y 1436). Dos ejecuciones produjeron el mismo manifiesto SHA-256 985C5D84CA75B61C6809E105F509FE8F1785F7349D64D19A9ABF40EF7FF3F6EE. Los cuerpos son F2D14155B739595A1C5789CF919268827E09259E49529CA676C9410812925D6D y AD5793BB80DF34E9E0EDCB5CC690F289E6CF793D3586172D5A8AF6C6F0DBC634 respectivamente.

Los cortes internos separan ALTER TYPE ADD VALUE del uso inmediato de las etiquetas nuevas. La prueba integral debe comprobar ese uso en PostgreSQL 17.12 con los dos tipos retirados y creados de nuevo en la transacción exterior. La variante vacía de 0030 evita el CREATE TEMP TABLE ON COMMIT DROP si hogares y membresías siguen vacíos al aplicar el baseline. La restauración debe seguir después del baseline. Además, SET LOCAL search_path=pg_catalog de la retirada permanece activo al unificar la sesión. El ejecutor debe fijar explícitamente el path esperado para aplicar el baseline y comprobar el esquema resultante.

La generación se validó localmente. Todavía faltan el replay en PostgreSQL 17.12, las pruebas de fallo y rollback, y el cotejo alojado bajo los mismos locks. La derivación no habilita ejecución remota. A3.54 permanece NOT_STARTED / BLOCKED_REMOTE_EXECUTOR. El tráfico WhatsApp debe seguir bloqueado hasta A3.55.

### Intento de ensayo de enums

Se verificó el binario 17.12. El clúster desechable A354-enums-1016f80bc39d4d499686afa25f2f5256 no llegó a iniciarse. initdb devolvió 1 al crear pg_wal/xlogtemp con No space left on device. El volumen C: tenía 13.303.808 bytes libres al comprobarlo. initdb retiró su propio subdirectorio data y se comprobó que ya no existe. Se conserva initdb.log fuera del repositorio.

0015 amplía el enum que comienza en AWAITING_CATEGORY con AWAITING_OPERATION y AWAITING_DETAILS; la segunda parte de 0015 los usa en el CHECK. 0017 amplía el enum que comienza en AWAITING_CONFIRMATION con COMPLETED y REJECTED. No se ejecutó SQL y no hay evidencia de 55P04. Se mantienen intactos el generador y los cuerpos ya sellados. Sigue pendiente probar ambos tipos creados en la transacción exterior, el cambio transaccional de search_path y el ejecutor. No hubo actividad remota. Estado NOT_STARTED, veredicto BLOCKED_REMOTE_EXECUTOR.

## Ensayo atómico en PostgreSQL 17.12

La sonda en un clúster descartable creó ambos tipos dentro de la transacción exterior, añadió las etiquetas de 0015 y 0017 y usó etiquetas nuevas en defaults y restricciones. La inserción pasó, no apareció 55P04 y ROLLBACK eliminó la tabla de prueba. El replay íntegro confirmó que la secuencia derivada puede aplicar ambas migraciones. Se conservó el generador y no se adelantaron etiquetas.

Run-Local.ps1 -AtomicA354 mantiene una sola transacción para la guarda local, retirada, baseline, 0065, categorías y restauración sintética. Fija search_path local a public, extensions después de la retirada, conservando pg_catalog durante la guarda. ON_ERROR_STOP detuvo los tres fallos inducidos P3540 después de la retirada, durante el baseline y antes del commit. Una sesión nueva volvió a ejecutar satisfactoriamente la guarda del perímetro inicial tras cada desconexión. El ensayo positivo confirmó un solo commit y pasó las pruebas de gastos, ingresos, recibos y WhatsApp.

Evidencia A353-179ad659a1234671b920580975582dbd. SHA-256 de status.json CBCE34D567D28EA7C78D99126AD5ED243ACB3B8FFC78AAE4DBB9D9423115681C. Las 17 etapas registradas tuvieron código cero y el clúster quedó eliminado. No se repitió la sonda multisesión ni se añadió una aserción separada de orden de enums.

El corte sigue NOT_STARTED / BLOCKED_REMOTE_EXECUTOR. La guarda en este ensayo usa el fixture. Falta integrar la proyección alojada A3.49 en la sesión del ejecutor remoto y hacer que la respuesta del cotejo mantenga cerrada la retirada ante cualquier diferencia, con los locks aún adquiridos. No hubo conexión remota, backup, captura ni cambio del bloqueo WhatsApp.

## Aserción de orden de enums

El ensayo A353-182d8ff0a6674f829bcbe84e88ae552f confirmó en PostgreSQL 17.12 el orden del baseline original. agent_category_draft_status conserva AWAITING_CATEGORY, AWAITING_OPERATION, AWAITING_DETAILS. pending_proposal_status conserva AWAITING_CONFIRMATION, COMPLETED, REJECTED. La aserción se ejecutó contra los tipos resultantes del replay atómico. El runner reportó COMPLETED y CLUSTER_REMOVED=True.

Sigue pendiente el ejecutor alojado. El comparador recibe dos archivos y el runner local usa una guarda SQL del fixture. Ninguno ofrece un canal que mantenga la sesión alojada y sus locks mientras recibe y aplica el resultado del cotejo. Sigue pendiente asimismo la retirada alojada explícita de las raíces selladas. retirement.sql obtiene su alcance y sus auxiliares de a320_fixture, por lo que no es una entrada válida para el destino. La sonda concurrente del ejecutor alojado queda pendiente de esa integración. No se inició backup, captura ni reconstrucción remota. Estado NOT_STARTED, veredicto BLOCKED_REMOTE_EXECUTOR.

## Guarda alojada en la transacción de retirada

New-A354HostedRetirement.ps1 genera un fragmento sin COMMIT a partir del perímetro, catálogo y adjudicación sellados. Las listas de LOCK y DROP se fijan a 19 tablas, 49 funciones por firma y seis tipos. El fragmento toma el lock asesor y los locks de tablas, consulta las dos proyecciones A3.49 y compara en PostgreSQL contra los documentos sellados. Las colecciones se comparan como multiconjuntos. Las diferencias abortan antes de retirar. Las políticas y triggers se limitan a las tablas autorizadas después del cotejo, y todos los DROP son restrictivos. No se utiliza a320_fixture como fuente de alcance ni de estado esperado.

La prueba A353-34ab21406921434b8459291ed5b200cb en PostgreSQL 17.12 rechazó DDL concurrente con 55P03 dentro de la ventana de locks del fragmento, y el catálogo sintético fue rechazado con P3541 antes de DDL. La guarda del fixture volvió a pasar después del aborto y el clúster fue eliminado. SHA-256 de status.json: 6C431900698A6586705951E0F77FF4155959599C0FB7B54DF722A07E549CF53B. Esta prueba negativa no acredita el camino positivo alojado.

Sigue faltando el lanzador integral que acredite identidad y mantenimiento, verifique backup y continuidad, y encadene el fragmento con los cuerpos atómicos y la restauración real de Personal antes de autorizar COMMIT. No hubo conexión remota, backup ni captura nuevos. Estado NOT_STARTED y veredicto BLOCKED_REMOTE_EXECUTOR. Mantener bloqueado WhatsApp hasta A3.55.

## Ensamblado de la transacción alojada

New-A354CutoverTransaction.ps1 ensambla una sola entrada psql con comprobación de destino previa a BEGIN, cotejo alojado bajo locks, captura en tablas temporales, retirada, cuerpos de A3.24 y 0065, categorías y restauración. La captura bajo locks exige los UUID previamente aprobados y la huella de la captura actual verificada. Comprueba elegibilidad Auth. Antes del único COMMIT, la fase de restauración compara filas, publicación y otras membresías Realtime, defaults y permisos de notificaciones. Los valores de continuidad se suministran al cliente y no se escriben en el artefacto generado.

El ensayo A353-4968b32ee08240caa07c783808928d6e comprobó que el archivo integral rechaza un destino local con P3544 antes de BEGIN y sin marcador de commit. La sonda separada rechazó DDL concurrente y el catálogo sintético. El clúster se eliminó. SHA-256 de status.json B6E9BC6B50E4B1F89E0EED24322E1A02EB320EE5334E41CBC7EE5B45A801C3F0. SHA-256 del ensamblado 5BCA31EB6456320D51495EC2685766DA50E195BF11522657A74E611F69EB4666.

Esta prueba no ejecutó el camino positivo del nuevo ensamblado. Faltan el productor de la captura previa actual y su huella canónica, el backup actualizado con cobertura y verificación de recuperación y el lanzador que vincule TLS, mantenimiento y esos artefactos a la única ejecución y verifique el commit después. No ejecutar el ensamblado directamente contra el destino. Estado NOT_STARTED / BLOCKED_REMOTE_EXECUTOR. No se inició ninguna conexión remota, backup, captura ni retirada. WhatsApp queda bloqueado hasta A3.55.

## Continuidad positiva y verificación posterior

La sonda A354ContinuityProbe del clúster PostgreSQL 17.12 creó la huella previa de Personal, la cotejó con la captura bajo locks, restauró usando el SQL de continuidad y volvió a comprobar la misma huella antes del único COMMIT. Una sesión nueva de solo lectura usó a354-post-commit.psql y devolvió A354_POST_COMMIT_VERIFIED. Se conservaron los objetos protegidos del fixture. El clúster fue eliminado. Evidencia A353-50ab315088f443619b7ebacb144c3ad8, SHA-256 de status.json 4284B7272878DDBEF30E77D174C9321581DB714FF6A1E8BBF2575C171F7EC3E4. La sonda positiva usa la guarda del fixture y no cambia el control de identidad del ensamblado alojado.

Backup-A354Hosted.ps1 verifica WAF, actividad y destino antes de realizar un backup lógico de definiciones public y de datos de las 19 tablas selladas. Genera los archivos fuera de Git y exige SHA-256, tamaño no nulo, TOC con las tablas esperadas y decodificación completa con pg_restore. El estado ARCHIVES_DECODED_RESTORE_REHEARSAL_PENDING distingue esas comprobaciones de una restauración de recuperación. El script se analizó sintácticamente y no se ejecutó contra el destino desde Codex.

El corte remoto sigue NOT_STARTED / BLOCKED_REMOTE_EXECUTOR. El backup actualizado todavía no existe. Faltan el ensayo de recuperación del backup alojado y el lanzador que obtenga la huella previa usando la identidad DPAPI acreditada, pase esos valores sin divulgarlos y ejecute el paquete alojado y su comprobación posterior. No se ejecutó SQL remoto ni se levantó el bloqueo WhatsApp.

## Primer backup alojado de A3.54

El operador informó salida 0 de pg_dump con stderr no vacío. La versión del lanzador abortó sin conservar ese texto. Los dos archivos existentes en A354-backup-36d5f4287cb64b369f9ede0cc00141df pasaron pg_restore --list y decodificación completa. Se comprobaron las 19 entradas TABLE y las 19 TABLE DATA. SHA-256 del esquema: E804DE137106D9E10B9B2527AE997D130CDC9BB9C5624733BC0C0969E3C8D417. SHA-256 de datos: B6FCE335572A90262641753DA891AE857D2A190E5B70B2AA862D1C850E054A50. El diagnóstico original es indeterminado. No se ha ensayado la recuperación.

El lanzador conserva nuevos diagnósticos bajo DPAPI. Solo clasifica explícitamente el bloque de advertencia de FK circulares en un dump data-only con salida cero y mantiene la recuperación como pendiente. Los demás diagnósticos bloquean el backup. No se reintentó la extracción remota ni se inició la retirada.

## Recuperación de los archivos existentes

Se restauraron ambos archivos en PostgreSQL 17.12 desechable, con roles y dependencias representativas de Supabase. El orden fue pre-data, carga de datos y post-data. Las claves Auth requeridas se representaron mediante filas locales con solo sus UUID, y la membresía Realtime se reconstruyó a partir de A3.49 porque no figura en los archivos. Se validaron 40 claves foráneas públicas, incluida la FK de tb_users a auth.users, y la presencia de Personal. Ninguna FK pública quedó sin validar. No se desactivaron triggers durante la carga ni se alteraron los archivos originales. Sus dos huellas coincidieron antes y después. El clúster se eliminó. Evidencia A353-00f244c208ad483180867f4d03eeafec, SHA-256 de status.json C84A06C763B8D0CC0D0287769C70938BE82D1EEED70E8C9B0CC6B323EC35F1F8.

Capture-A354HostedDigest.ps1 queda preparado para la cuenta Windows original. Valida el material A3.42, conserva el identificador de su membresía, verifica Auth en una sesión READ ONLY y escribe solo el nuevo payload cifrado y resultados sin valores personales. El digest canónico actualizado pasó la sonda de continuidad local y la verificación en una sesión posterior a COMMIT en A353-85c95fabccbe474c86199bc1b6f27ecc. La captura alojada aún no se ejecutó. No se repitió la descarga. La vigencia del mantenimiento y del respaldo frente al estado actual sigue pendiente de confirmación. Estado NOT_STARTED / BLOCKED_REMOTE_EXECUTOR. Mantener el WAF de WhatsApp hasta A3.55.

## Mantenimiento y continuidad alojada A3.54

El 9 de diciembre a las 15:06:14 de Bogotá el operador completó el control de actividad. El destino quedó verificado, la sesión fue de solo lectura y confirmó rollback y cierre. No se observaron sesiones incompatibles, sesiones opacas, transacciones preparadas ni Cron. La captura se emitió a las 15:06:16. Se cotejó su status.json con el archivo DPAPI sin descifrarlo. El estado es CAPTURE_DIGEST_VERIFIED y la huella del manifiesto es 61E4B4C2E4CCF17434C6DCAD5A302A7415AE523D31736A6308C802393FF3F965. El protocolo verificó el vínculo previo, la membresía activa y la elegibilidad Auth en la sesión de captura.

La evidencia de actividad es puntual. Falta confirmar si hubo escrituras desde el backup ya ensayado. No se identificó un defecto que justifique descargarlo nuevamente. Sigue pendiente el lanzador que vincula los artefactos verificados a una sola ejecución alojada y acredita el resultado después del COMMIT. Estado NOT_STARTED / BLOCKED_REMOTE_EXECUTOR.

## Lanzador de ejecución alojada

El operador confirmó que no escribió en HouseMate ni directamente en Supabase desde la generación del backup, y que sigue activa la regla temporal del webhook. Invoke-A354HostedCutover.ps1 exige PowerShell 7 y la cuenta original. Verifica sellos de los dos archivos, del ensayo de recuperación y de la captura. Obtiene los parámetros de continuidad por DPAPI y verifica el digest sin imprimir ni persistir el contenido descifrado. Revalida WAF y actividad, genera y verifica el ensamblado y reserva un marcador exclusivo antes de lanzar el cliente de corte. Envía los parámetros por stdin. El ensamblado coteja el digest bajo locks, restaura Personal y comprueba la continuidad antes del COMMIT. Después del acuse inicia una sesión nueva de solo lectura con verificación de destino y de estado posterior. Si el acuse falta deja el resultado indeterminado y conserva el marcador. Si el acuse existe y la lectura falla deja el commit acreditado y la verificación pendiente.

Se comprobó el análisis sintáctico del lanzador y su rechazo sin activación explícita. El camino de continuidad antes y después del COMMIT y la recuperación del backup tienen evidencia local registrada arriba. La ejecución integrada contra el destino permanece pendiente de ejecución desde la cuenta Windows original. No se inició el corte desde Codex. Estado NOT_STARTED. Mantener la regla de WhatsApp hasta A3.55.

## Intento alojado con resultado indeterminado

El operador ejecutó el lanzador. El control de actividad pasó a las 15:12:57 de Bogotá. El cliente cerró su entrada mientras el lanzador escribía el SQL. El archivo execution.json registra INDETERMINATE, sin acuse de COMMIT y sin SQLSTATE del cliente. No es posible inferir del fallo de la canalización qué parte alcanzó PostgreSQL. Evidencia A354-cutover-caa11edd6361401585a90ffde067dfa7. Se conserva el marcador exclusivo y no se repite el corte.

El modo VerifyCutoverOutcome de check-a354-maintenance.ps1 consulta en READ ONLY las nueve tablas nuevas, categorías, privilegios y membresía Realtime. Se usa para distinguir indicadores del estado anterior y del estado reconstruido sin iniciar una recuperación ni una segunda retirada. El resultado sigue pendiente.

## Verificación del estado tras el intento

El 9 de diciembre a las 15:22:31 de Bogotá, una sesión de solo lectura verificó el destino y observó 136 categorías, cero de las nueve tablas nuevas, TRUNCATE efectivo para anon y authenticated en tb_notifications y membresía Realtime presente. No se observaron operaciones incompatibles, sesiones opacas ni transacciones preparadas. El ROLLBACK y el cierre corresponden a esta sesión de diagnóstico.

Los indicadores acreditan que el resultado esperado del rebuild no quedó aplicado. El intento de corte sigue sin acuse de COMMIT y carece de evidencia de BEGIN o ROLLBACK propios. No se atribuye una causa al cierre de la canalización. Se conservan el marcador y la evidencia del intento, no se inicia recuperación y no se reintenta sin revisar el ejecutor y obtener autorización específica. Mantener la regla de WhatsApp activa.

## Diagnóstico del cierre de la canalización

La evidencia original conserva INDETERMINATE y la huella F98FDBB6672B7AC1231794CC506A62F4063FE8059BF8152C1222429FFF79B80F del SQL ejecutado. Se verificó que ese archivo conserva la huella registrada. El fallo ocurrió al escribir el cuerpo SQL en stdin del cliente. El código original lanzaba la excepción antes de leer sus tareas de salida y por ello no conservó exit code, SQLSTATE ni marcadores. No hay evidencia para atribuir la salida del cliente original a TLS, a la comprobación de destino o a una instrucción concreta.

En PostgreSQL 17.12 desechable se reprodujo la rotura con el mecanismo anterior. Un error temprano 22012 con ON_ERROR_STOP cerró psql mientras PowerShell todavía enviaba un cuerpo grande. El error de canalización enmascaró la salida SQL en el mecanismo anterior. La prueba establece cómo ocurre el síntoma, no qué error antecedió al episodio alojado.

El ejecutor corregido usa una única sesión psql con dos entradas sucesivas: un preámbulo corto por stdin y el ensamblado sellado leído de archivo. Conserva el código del cliente y señales de sesión, BEGIN, etapas, solicitud y acuse de COMMIT, ROLLBACK explícito y salida del cliente. Una desconexión sin marcador ROLLBACK no se registra como rollback confirmado. El stderr privado se conserva por DPAPI y el estado público registra únicamente señales y SQLSTATE. El marcador del intento anterior permanece intacto.

Ensayo A353-351907db99794293806f9be434e32969, SHA-256 de transport-results.json DF0E26A0E2FC114D6A9A2AC7DE417BA628D38E620677BA26F30FD1EDCE5C6E90. Pasaron el commit, el error SQL antes de solicitar commit, un cierre inesperado de stdin, el rollback explícito y la lectura posterior de la persistencia y de la ausencia de los cambios abortados. Se eliminó el clúster. Este ensayo valida el transporte y sus señales en local. No se intentó una sesión alojada ni se renovó el backup o la captura. A3.54 sigue suspendido y un nuevo intento requiere autorización específica.

## Autorización del segundo intento

El operador autorizó exactamente un nuevo intento. El lanzador exige el selector AuthorizedSecondAttempt y conserva el marcador y SQL originales. Se verificó el vínculo del marcador original y su hash F98FDBB6672B7AC1231794CC506A62F4063FE8059BF8152C1222429FFF79B80F. El marcador A354-cutover-second.attempt aún no existe y se reservará con CreateNew inmediatamente antes de la ejecución.

Se reutiliza la recuperación comprobada del backup y el ensayo positivo de continuidad local. El lanzador vuelve a verificar los sellos, el WAF y la actividad. Antes de reservar el marcador nuevo, realiza una comprobación READ ONLY del digest de Personal y elegibilidad Auth, con rollback confirmado. La transacción vuelve a cotejar la continuidad bajo sus locks. Se repitió únicamente la prueba del cliente tras ampliar su telemetría. A353-928dad7fedd14143b338099562254925 terminó COMPLETED y eliminó el clúster. Lanzador SHA-256 224AB3A7595CDA364E53ACF2C87731495DADCECC5977C3A4BB317D0877244A76. Cliente SHA-256 BE41DCE53CC22F2BAE28E964768634F4A4C1CE530D6106EF3FE3A32762EBF252.

No se inició el segundo intento desde Codex. La ejecución requiere la cuenta Windows original para DPAPI. La ausencia de escrituras desde el backup sigue siendo una condición operativa que debe mantenerse. Mantener WhatsApp bloqueado.

## Resultado del segundo intento

La comprobación previa de Personal y Auth terminó con código 0 y ROLLBACK confirmado. La sesión de corte abrió y confirmó BEGIN. PostgreSQL devolvió P3541 en el cotejo de catálogo. psql salió con código 3, sin error de transporte. El SQL original del segundo intento conserva SHA-256 42DED22A3585D220B25E32F0F3638801D8B3A2A1A73D827F62EB8AF924F70863. Ambas ramas que emiten P3541 preceden el primer DDL de retirada y el SQL tiene ON_ERROR_STOP. No se alcanzó la retirada ni se solicitó COMMIT. La sesión terminó sin un acuse explícito de ROLLBACK. Ese acuse falta aunque el registro general haya clasificado la salida como INDETERMINATE.

Veredicto operativo BLOCKED_CUTOVER_PERIMETER_MISMATCH. El comparador no registró qué colección provocó la diferencia. Se conserva el diagnóstico DPAPI, los marcadores de ambos intentos y la evidencia A354-cutover-d949bbb061764429b5cdd238bb98ed8f. SHA-256 de execution.json AA05E38DE9E3D579A456F3D8150BFD2D26CA6912EA316CADFCAEF59180A5B0DC. Se detuvo el corte y no se inicia restauración, reapertura ni un tercer intento.

## Diagnóstico diferencial de P3541

Se verificó que ambas referencias embebidas en el SQL del segundo intento coinciden byte por byte con las proyecciones de A3.49. En el intento protegido, ambas ramas emitían el mismo SQLSTATE y el mismo texto. execution.json no identifica qué proyección o colección difirió. No se ha acreditado un error del comparador ni un cambio real de catálogo.

CatalogDifferential extrae exclusivamente los dos SELECT de proyección del SQL sellado del segundo intento. Ejecuta SELECT en una sesión REPEATABLE READ READ ONLY, con search_path pg_catalog, junto con las señales del estado previo al corte. Devuelve diferencias de multiconjuntos en ambos sentidos, conservando el registro completo de cada entrada, y separa los cambios de forma de las permutaciones de orden de la colección. Los cambios de atributos o aristas quedan representados por el par de entradas previo y observado. La evidencia detallada queda fuera del repositorio y la consola devuelve el resumen. No incorpora DDL de retirada ni cambia el estado esperado.

Ensayo PostgreSQL 17.12 A353-d11cdadb9be649829cfa05c3714cba49: ambas proyecciones produjeron diferencias sobre el fixture, la sesión terminó con ROLLBACK y se eliminó el clúster. SHA-256 de status.json 1AAA081F74645F2EF9E68A266D840D98729AF1E70A1BA71EE7F7465CD75E3F8B. No se ejecutó el diagnóstico remoto desde Codex. Sigue pendiente el diferencial exacto del destino y su clasificación. Reconstrucción suspendida, sin tercer intento ni cambios en los marcadores.

## Diferencial alojado confirmado

La consulta del 9 de diciembre a las 16:01:59 de Bogotá verificó destino, READ ONLY, ROLLBACK y cierre. Observó 136 categorías, cero de las nueve tablas nuevas, TRUNCATE efectivo de ambos roles cliente y membresía Realtime existente. El JSONL A354-catalog-diff-ca37da3777164cb987be52107dee5b3a.jsonl coincide con SHA-256 21E92F5A92E5A984C0581A0C946FB3E2054D00AA1B9121D6A03ED3C5F80E66CF.

La primera proyección contiene 665 entradas por lado, todas vinculadas a diez particiones administradas. Las cinco esperadas y ausentes son realtime.messages_2026_12_01 a _05. Las cinco adicionales son realtime.messages_2026_12_08 a _12. Todas tienen owner supabase_realtime_admin. Por lado: 55 columnas, 10 constraints, 140 dependencias, 70 ACL directas, 350 ACL efectivas, 10 índices, 5 relaciones, 15 dependencias compartidas y 10 tipos. Los destinos ordinarios fuera de esas particiones son el esquema y la tabla padre Realtime y sus índices y constraint. No hay aristas distintas hacia HouseMate, Auth, Storage ni publicaciones. La segunda proyección coincide y no se observaron cambios de orden ni de forma.

Clasificación: cambio real del catálogo administrado, compatible con rotación de particiones. La evidencia no identifica quién efectuó la rotación. Impacto: la igualdad global usada por la guarda rechaza esta variación aun cuando las diferencias observadas quedan fuera del perímetro de retirada. Antes de modificar la guarda, se propone revisar una exclusión estructural y bilateral limitada a particiones administradas de realtime.messages y a sus auxiliares comprobados. Cualquier vínculo con una raíz, publicación, permiso protegido o dependencia desconocida debe seguir bloqueando. No se modificó la guarda, los marcadores, ni el estado remoto.

## Corrección aprobada de la guarda Realtime

Solo se normaliza la primera proyección. Las particiones candidatas deben tener owner supabase_realtime_admin, límite de partición y arista de tabla al padre realtime.messages. En vivo se exige además la relación efectiva en pg_inherits, relispartition, owner y ausencia de detach pendiente. El patrón de nombre se usa como condición adicional. Cada conjunto de entradas se compara bilateralmente y con multiplicidad contra la plantilla sellada de la partición del 1 de diciembre de A3.49. Incluye columnas, tipos, constraints, índices adjuntos, ACL, aristas ordinarias y compartidas. Se normalizan el identificador de la partición y los identificadores derivados acreditados, el límite fechado y el hash de definición de índices adjuntos que incorpora el nombre del hijo. Las aristas de adjunción a los índices padre y sus atributos siguen cotejándose. Las aristas de frontera esperadas se comparan en la plantilla. Una arista nueva o distinta impide excluir la partición y permanece en la comparación global. Publicaciones, Auth, Storage, otras relaciones Realtime y la segunda proyección conservan la comparación original.

El ensayo PostgreSQL 17.12 A353-66cf7fef5ae0483b925f404aa70e5b9f reconstruyó lo observado aplicando el diferencial sellado a A3.49. Reconciliaron las 665 entradas por lado. Se aceptó una rotación equivalente y se rechazaron una tabla que imitaba el nombre sin seguir adjunta, aristas nuevas entrante y saliente con public.tb_categories, un cambio de publicación y una relación HouseMate inesperada. Se confirmó ROLLBACK y limpieza del clúster. El ensamblado local tiene SHA-256 7E2533E7BD2065E22A64B375E74816640BF15F96167555040400FC869804D9C5 y el SQL de normalización FACD7F5F343F7F55D7E40376BA261E6614C64E01946BC7BD70892C27E266D6DB.

Se conserva el diagnóstico diferencial y la evidencia A3.49. No se inició un tercer intento, no se ejecutó SQL remoto y se conservaron ambos marcadores. Se requiere autorización específica para otro intento. WhatsApp debe permanecer bloqueado hasta A3.55.

## Tercer intento autorizado

El lanzador exige autorización explícita para el tercer intento y confirmación operativa de que no hubo escrituras HouseMate desde el backup. Coteja los marcadores y sellos anteriores sin reemplazarlos. El marcador independiente A354-cutover-third.attempt no existe aún. El ensamblado, SHA-256 6A6867D9C98B5B23E2CABF99EEAC0991FF188F924CB8908203C58386D043158B, y el cliente corregido se comparan con sellos fijos antes de ejecutar. Lanzador SHA-256 AE5154CE37F26F9A82D087B082974EA9D1211F01786592DF100C9F470EC5050C.

El ejecutor reutiliza el backup con recuperación local acreditada y la captura verificada. Revalida mantenimiento y contrasta nuevamente Personal y Auth en READ ONLY antes de reservar el marcador. La guarda y la validación de continuidad se repiten bajo locks. El diagnóstico P3541 incluye la proyección, entradas esperadas y observadas y diferencias de forma en stderr cifrado por DPAPI. Se comprobó localmente la emisión y el rechazo del catálogo sintético con el ensamblado modificado en A353-3a1ed4a9c5d74820a47d91e340c45594. El clúster se eliminó.

El tercer intento no ha comenzado desde Codex. Su ejecución requiere la cuenta original para DPAPI y el entorno de conexión aprobado. El resultado queda pendiente del acuse de COMMIT y de la lectura posterior. WhatsApp permanece bloqueado.

## Resultado final del tercer intento

**Veredicto PASS_REMOTE_REBUILD_COMPLETED_TRAFFIC_SUSPENDED.** Se verificó el registro del operador en A354-cutover-6d7d0e5ed9654a63a939ab4259ab9f01 y su correspondencia con el tercer marcador. SHA-256 de execution.json F14AA8427BF0AE0C5A3EA33115F86F2DD4D9B4F0F6EC18A7624671A7BD1186A5. SHA-256 del SQL ejecutado 6A6867D9C98B5B23E2CABF99EEAC0991FF188F924CB8908203C58386D043158B.

El preflight del 9 de diciembre de 2026 registró el destino HouseMate y la ausencia de operaciones incompatibles a las 16:16:52 de Bogotá. La comprobación de Personal y Auth pasó en solo lectura con ROLLBACK y cierre. La sesión de corte confirmó BEGIN, locks, guarda, continuidad, retirada, baseline, 0065, categorías y validaciones previas. El único COMMIT fue solicitado y confirmado. El cliente salió con código 0 y sin SQLSTATE.

Una sesión independiente de solo lectura confirmó los invariantes posteriores, incluidos la huella de Personal y el vínculo Auth, las 134 categorías, la ausencia de historial y metadatos anteriores, las notificaciones vacías, su membresía Realtime y los privilegios comprobados. Cerró con ROLLBACK, código 0 y sin SQLSTATE. El backup y la captura verificados se reutilizaron. Se mantienen los tres marcadores y el bloqueo de WhatsApp. A3.55 conserva la responsabilidad de las pruebas funcionales reales y cualquier reapertura autorizada.

# A3.41 · Revisión 3 — Runbook del rebuild selectivo

Complementa la [revisión 2](a3-41-rebuild-runbook-r2.md). **Ejecución bloqueada.** El diseño aprobado restablece exclusivamente la membresía de `public.tb_notifications` en la publicación existente `supabase_realtime` y registra el corte con manifiestos sellados y evidencia. Seguir las puertas de [A3.51](a3-51-dependency-closure-realtime-local-validation.md). Cualquier operación remota requiere autorización separada.

1. **Preflight.** Confirmar destino HouseMate `ikrnstbdpthdejiqrzoz`, sellos, rol, cierre de las raíces aprobadas, ausencia de colisiones, vigencia de Personal/Auth y recuperación verificable. Excluir el proyecto independiente `portfolio`. Preservar Auth y sus usuarios, Storage y sus objetos, roles, defaults, publicaciones y miembros ajenos. Cerrar primero las referencias de recibos y consumidores WhatsApp. Mantener congelados escritores, onboarding y automatización durante el corte autorizado.
2. **Preparación y orden.** Aprobar por objeto el orden de reemplazo y la preservación de dependientes protegidos. Mantener Auth como padre de la FK. Aplicar A3.24 sellado en orden 0001–0062 y 0064, con variante validada de 0030 y exclusión expresa de 0063. Confirmar que las nueve tablas candidatas ausentes se crean dentro de sus tramos y que no se encubren colisiones.
3. **Notificaciones y permisos.** Mantener la tabla vacía. Confirmar que 0037 restaura la membresía explícita de la última identidad, con todas las columnas pactadas y sin filtro. Conservar identidad, configuración y miembros ajenos de la publicación. Aplicar 0065 tras la última creación, verificar ACL de columna, aislamiento RLS, denegación de TRUNCATE, servicio y owner, y preservación de defaults. Aplicar seed sellado según el manifiesto.
4. **Personal.** Verificar huellas de A3.42 y preservar Auth. Restaurar hogar, perfil y membresía según el orden y las claves originales. Cotejar el UUID enlazado, rol, estado y unicidad. Verificar el acceso efectivo posterior bajo autorización. A3.47 es evidencia de la instantánea previa.
5. **Aceptación y tráfico.** Comparar catálogo, ACL efectiva, RLS, objetos protegidos, Storage, continuidad y contrato funcional WhatsApp. Verificar entrega y aislamiento de Realtime en el entorno autorizado. Exigir evidencia de todas las fases y autorización de reapertura antes de habilitar escritores o tráfico.

## Registro de ejecución aprobado

Usar un expediente por corte con identificador único, destino verificado, commit Git, hash del manifiesto, hashes de los SQL individuales, secuencia exacta, exclusión de 0063 e inclusión de 0065. Registrar inicio y fin con zona horaria, etapa, actor, resultado, límites transaccionales y commits confirmados, SQLSTATE y diagnóstico saneado, verificaciones posteriores y decisión final. Vincular cada comprobación a su artefacto y guardar la evidencia fuera de producción con acceso controlado. No crear ledger nuevo ni tocar los administrados.

| Estado | Evidencia requerida |
| --- | --- |
| `NOT_STARTED` | Reserva o plan registrado, sin inicio de ejecución. |
| `IN_PROGRESS` | Inicio registrado, fase actual y último límite confirmado. |
| `ROLLED_BACK` | Rollback verificado de la ejecución y ausencia de efectos confirmados en tramos anteriores. |
| `PARTIALLY_APPLIED` | Algún commit confirmado y al menos una fase pendiente, fallida o revertida. |
| `COMPLETED` | Todas las etapas, commits requeridos, controles finales y aceptación registrados. |
| `INDETERMINATE` | Evidencia insuficiente para establecer los límites aplicados o el resultado. |

Ante dependencia no resuelta, diferencia de identidad, acceso inesperado o fallo, detener la etapa, mantener tráfico cerrado y registrar evidencia. Revertir la transacción activa cuando proceda. Los commits previos del baseline pueden persistir. Para un corte parcial o indeterminado exigir cotejo de catálogo y del último tramo confirmado, recuperación revisada y autorización propia. No reintentar automáticamente ni tratar esos estados como éxito.

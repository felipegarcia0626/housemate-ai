# A3.50 — Perímetro del rebuild selectivo

**Veredicto `BLOCKED_PROTECTED_DEPENDENCY`.** Nueve tablas ausentes tienen origen sellado y son candidatas a creación. El reemplazo de `public.tb_notifications` sí afecta un objeto protegido. Su membresía explícita en `supabase_realtime` sigue la identidad de la tabla actual. Falta una decisión autorizada sobre cómo conservar o restablecer ese vínculo. También quedan identidades y dependencias funcionales por adjudicar. La captura existente basta para demostrar estos bloqueos, sin repetir el inventario completo.

## Evidencia y preservación

Preflight en `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Se cotejaron las huellas registradas y se revisaron el inventario, el runbook y su consolidación. Los artefactos originales se conservaron. Trabajo exclusivamente local, sin conexiones, SQL ejecutado, descifrado, staging, commit ni push. A3.49 está consumida. [Inventario y sesión](a3-49-remote-readonly-rebuild-preflight.md) · [Runbook](a3-41-rebuild-runbook-r2.md) · [Puertas de readiness](a3-48-rebuild-readiness-consolidation.md).

| Fuente | SHA-256 |
| --- | --- |
| Catálogo A3.49 | `A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE` |
| Matriz de objetos A3.49 | `65996ED334FE1D29D43B2DA09D65540FA481E19C4358328D4038D35118E6CDB3` |
| Matriz de dependencias A3.49 | `45C0237D0F6B605BFED2213503C47E7D2D4DEFF7933457CC0C7680EF3BCA233B` |
| Proyección local A3.24 | `6FE8C2479D2D8F74D3EC6482B9DFBF300747173A9D7EA1EC25B7706EA7A438EF` |
| Manifiesto A3.24 | `6315042854C3D4AA100A2CAFE2CCF8BD4279DB5B243D497041270BC8413962CB` |
| Baseline A3.24 | `2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC` |
| Manifiesto A3.40 | `0AE33911E0CF27B6F8C30A06919A9523A11C42DF4AFF028FEA06BB1543F5801A` |
| Migración 0065 | `9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C` |

## Correspondencia y frontera de impacto

La matriz parte de la proyección del baseline y coteja colección e identidad calificada, incluida la firma de rutinas. El contraste registra campos estructurales comparables, entre ellos clase, owner, RLS, retorno y huella de rutina. El localizador de fuente indica la primera sentencia de creación encontrada por símbolo en el paquete. En sobrecargas y tipos generados es una pista, y requiere confirmar el cuerpo o padre antes de adjudicar la identidad estructural. La extensión 0065 modifica la política y ACL de una relación existente. El filtro `public` delimita las raíces definidas en el paquete; la propiedad se acredita con la definición sellada y las adjudicaciones de A3.37/A3.49, no por el esquema.

- **`REBUILD_CANDIDATE` para creación.** Nueve relaciones ausentes: `tb_whatsapp_links`, `tb_whatsapp_link_challenges`, `tb_whatsapp_link_events`, `tb_whatsapp_link_attempt_buckets` (0043), `tb_whatsapp_event_receipts` (0046), `tb_whatsapp_admission_gate` (0051), `tb_whatsapp_event_forensic_evidence` y `tb_whatsapp_event_forensic_proposal_refs` (0059), y `tb_whatsapp_legacy_identity_retirements` (0060). La candidatura acredita creación, sujeta al orden y dependencias del paquete y al cotejo de colisiones previo. [Adjudicación A3.37](a3-37-object-dependency-privilege-reconciliation.md).
- **`BLOCKED_DEPENDENCY`.** 118 identidades con homólogo y 101 ausencias de otras raíces o auxiliares quedaron retenidas. Para las existentes, falta certificar el cierre de reemplazo. Entre las ausentes hay rutinas y tipos que requieren cotejar firma, dependencia o generación por una relación. La ausencia por sí sola no autoriza crear auxiliares independientemente. Priorizar las raíces cuyo reemplazo es necesario para A3.24 y las firmas WhatsApp esperadas por la aplicación. [Contrato RPC](a3-32-whatsapp-rpc-contract-reconstruction.md).
- **`PRESERVE`.** Auth y su clave, publicación y miembros protegidos, Storage y sus objetos, plataforma, roles/defaults y registros administrados. Los triggers RI sobre `auth.users` ligados a `fk_tb_users_auth_user` son dependencias internas de la FK, no raíces de intervención. Conservar la clave Auth y acreditar permiso de referencia. Los vínculos de recibos a Storage pasan por `storage_path` y el adaptador de aplicación. Mantener los blobs y acordar el tratamiento de los metadatos si se recrea `tb_receipts`. [DDL 0026](../../database/migrations/0026_link_users_to_supabase_auth.sql) · [Consumidor de Storage](../../modules/receipts/receipt.service.ts#L306).
- **`OUTSIDE_IMPACT_SCOPE` para intervención directa.** El ledger de plataforma de Auth, Realtime y Storage no pertenece al flujo de versionado HouseMate. La membresía explícita de `realtime.messages` pertenece a otra publicación y su arista apunta a esa tabla y publicación, no a `tb_notifications`. Se preservan. El esquema ajeno homónimo de `portfolio` y el proyecto independiente quedan excluidos. La exclusión directa no adjudica automáticamente todas las aristas incidentes.

Se examinó la entrada completa de **3.107 aristas**. La expansión local conserva dependientes entrantes transitivos y auxiliares internos/automáticos vinculados al padre candidato. Registra las salidas y trata roles, namespaces y otros requisitos compartidos como fronteras, sin propagar desde ellos a todo el proyecto. La frontera calculada contiene **1.071 aristas**. Es un cierre preliminar sobre identidades proyectadas, con resolución de descripciones de tablas y columnas. Las identidades auxiliares ambiguas y las referencias funcionales sin arista impiden certificarlo como cierre final. La matriz mantiene evidencias por ordinal A349 y dirección referenciado → dependiente.

Artefactos nuevos locales en `C:/Users/user/Documents/Codex`: `a350-baseline-perimeter.csv` (228 registros, SHA-256 `E80E8397DB30A21F3C7A5EE415E8A83A08229589E34C4117A5FE3C6A5169D6C5`) y `a350-impact-frontier.csv` (SHA-256 `3F39930162741C8C29EDE867F1AEDB5484A0E478A1DD5A1A22C7A14F64151D75`).

## Notificaciones, Realtime y privilegios

A3.49 confirma una arista automática desde la membresía explícita hacia la tabla y otra hacia `supabase_realtime`. Al retirar la tabla se pierde la membresía asociada a su identidad. 0037 comprueba la pertenencia efectiva y añade la tabla si falta. Ejecutar ese tramo puede modificar la publicación y requiere que el rol autorizado pueda alterar la publicación y agregar la tabla. En el catálogo la publicación pertenece a `postgres`. La aceptación de recrear la tabla vacía define el tratamiento de sus filas. La autorización para intervenir en la publicación sigue pendiente. Una estrategia aprobada debe restablecer la membresía en la nueva tabla sin tocar los miembros ajenos y verificar modalidad, columnas, filtro, owner, entrega e aislamiento. Una membresía ausente corta la entrega. Una configuración más amplia puede alterar qué cambios llegan a los suscriptores. [0037](../../database/migrations/0037_enable_notifications_realtime.sql) · [Pruebas locales A3.40](a3-40-notification-correction-versioning.md).

A3.49 registra TRUNCATE efectivo para `anon` y `authenticated`, con grants directos de `postgres`. Las ACL por defecto capturadas son compatibles con el conjunto `Dxtm` y A3.40 reprodujo el efecto al crear la tabla bajo el rol ensayado. La evidencia no identifica cuándo se concedió cada grant en el destino. También se observaron REFERENCES, TRIGGER y MAINTAIN para ambos roles. 0065 revoca TRUNCATE a `PUBLIC`, `anon` y `authenticated` y corrige la política UPDATE con el helper de identidad. Los demás privilegios requieren adjudicación propia. Tras la última creación y 0065, comprobar ACL directa y efectiva, herencia, control de columna `read_at` y positivo y negativo por fila, denegación de TRUNCATE, servicio/owner y ausencia de cambios de defaults. [0065](../../database/migrations/0065_reconcile_notification_privileges.sql) · [A3.49](a3-49-remote-readonly-rebuild-preflight.md).

## Decisión de ledger

La evidencia muestra un paquete dedicado con manifiesto sellado, replay manual por `psql`, extensión 0065 separada y pruebas locales. A3.22 propuso conciliación futura con CLI. La sesión A3.49 no encontró el ledger esperado en el alcance observado y no acreditó que ese flujo de CLI se haya adoptado. La ausencia no demuestra deriva de esquema. [Decisión histórica A3.22](a3-22-migration-versioning-and-ledger.md) · [Paquete](../../deployment/housemate/README.md).

| Alternativa | Evaluación |
| --- | --- |
| Manifiestos y evidencia de ejecución | **Recomendada para el corte**, previa aceptación. Mantener ID, huellas, destino, orden, límites confirmados, resultado y cotejo posterior de A3.24 y 0065. Bajo coste para un mantenedor. Exige control de una sola ejecución y revisión del estado tras fallos, porque el baseline tiene commits y no es una operación idempotente global. |
| Ledger propio | Ofrece una marca consultable y exclusión de doble aplicación si se diseña para commits parciales. Introduce DDL, permisos y un protocolo de reconciliación propio. El problema inmediato puede cubrirse con evidencia de ejecución y un operador. |
| Ledger oficial Supabase | Útil si el track dedicado y la CLI pasan a gobernar despliegues. Requiere demostrar que la extensión posterior, la exclusión de 0063 y la secuencia condicional quedan representadas. Registrar como aplicados únicamente artefactos efectivamente verificados, sin automatizar reaplicación ni inventar historial. |

## Puertas pendientes de decisión

1. Aprobar el contrato de membresía de `public.tb_notifications` y su recuperación, el rol ejecutor y la validación funcional. Requiere autorización explícita para afectar ese vínculo administrado.
2. Completar el cotejo **por identidad** de los dependientes incidentes a las raíces existentes, firmas faltantes y consumidores dinámicos. Priorizar FK Auth, membresía Realtime, referencias de recibos y permisos residuales. Si una incertidumbre depende del estado alojado, limitar una eventual solicitud de lectura al objeto, arista o permiso concreto.
3. Aprobar el modo de registro del corte y el tratamiento de metadatos de recibos y permisos adicionales. Mantener ledgers administrados intactos. El rebuild y la apertura de tráfico requieren autorizaciones separadas.

# A3.51 — Cierre de dependencias y ensayo de Realtime

**Veredicto `BLOCKED_FUNCTIONAL_REFERENCE_UNRESOLVED`.** El ensayo conjunto de A3.24, 0037 y 0065 pasó en PostgreSQL 17.12. La decisión de restablecer exclusivamente la membresía de notificaciones quedó incorporada al diseño. Falta cerrar dependientes funcionales antes de preparar la ejecución, en particular el destino de las referencias persistidas a Storage y la compatibilidad de los consumidores WhatsApp con las identidades recreadas. [Runbook revisión 3](a3-41-rebuild-runbook-r3.md).

## Evidencia y alcance

Se verificaron el catálogo A3.49 (`A5508B5963AE20917A93A32FF6C70A0372BE5233CA6987A4EF1E92C9FC516EEE`), matrices A3.49 (`65996ED334FE1D29D43B2DA09D65540FA481E19C4358328D4038D35118E6CDB3`, `45C0237D0F6B605BFED2213503C47E7D2D4DEFF7933457CC0C7680EF3BCA233B`), perímetro y frontera A3.50 (`E80E8397DB30A21F3C7A5EE415E8A83A08229589E34C4117A5FE3C6A5169D6C5`, `3F39930162741C8C29EDE867F1AEDB5484A0E478A1DD5A1A22C7A14F64151D75`) y sellos A3.24 (`2023DC441628B3B90FF6E6FAD6C8D03274EEC9D715822E999CB77531B45ADDBC`) y 0065 (`9F93DCDAFA21C759E50D1D98292DE22D79F1EA52B7C591188393F9E98F4EE48C`). El baseline conserva su exclusión de 0063. Se usaron las conclusiones de A3.42, A3.44 y A3.47 para continuidad y la proyección A3.49 para Realtime. No se descifró DPAPI. [A3.42](a3-42-personal-continuity-capture.md) · [A3.44](a3-44-local-auth-identity-verification.md) · [A3.47](a3-47-auth-hosted-identity-verification.md) · [A3.49](a3-49-remote-readonly-rebuild-preflight.md) · [A3.50](a3-50-selective-rebuild-perimeter-resolution.md).

## Perímetro y dependientes

La matriz local `C:/Users/user/Documents/Codex/a351-candidate-dependencies.csv` enlaza 228 identidades a sus fuentes y a los ordinales entrantes y salientes de las 1.071 aristas, por etiqueta exacta o padre de tabla. SHA-256 `1216BAF0AF515149835F7F705D76F73A4FD3EB8CEA071F6506255962D7CD4AF9`. No asigna un auxiliar ambiguo por similitud de nombre. Un campo de aristas vacío no acredita ausencia de dependencias.

| Clasificación | Identidades y decisión |
| --- | --- |
| `CREATE_CANDIDATE` | Las nueve tablas WhatsApp ausentes confirmadas por A3.50. Conservar el orden de los cuerpos 0043, 0046, 0051, 0059 y 0060. Verificar en el inventario del corte disponibilidad de sus padres, tipos, firmas y ausencia de colisiones de auxiliares. |
| `REBUILD_CANDIDATE` condicionado | El contrato local de `public.tb_notifications` quedó ensayado. Requiere preservar sus padres, acl y publicación, y resolver permisos observados fuera de 0065. La matriz conserva el bloqueo operativo de la raíz. |
| `BLOCKED_DEPENDENCY` | 219 integrantes se mantienen retenidos, incluidas 118 coincidencias existentes y 101 ausencias de otras raíces o auxiliares. No se aprueba un cierre general de sustitución para esos registros. |
| `PRESERVE` | `auth.users`, su índice, publicaciones existentes y su configuración, Storage, roles, defaults, miembros ajenos y componentes gestionados. La FK de HouseMate se reconstruye referenciando la clave Auth existente. Sus triggers internos de RI siguen el ciclo de la FK. |
| `OUTSIDE_IMPACT_SCOPE` | Ledgers administrados, publicación de mensajes de Realtime y su miembro `realtime.messages`, y proyecto independiente `portfolio`. Conservarlos sin incluirlos en cambios. |

La relación nueva tiene otro OID. Sus constraints, índices, políticas y arista automática de publicación se ligan a la nueva identidad. La membresía debe reconstruirse explícitamente mediante el tramo 0037 y comprobarse tras 0065. Las dependencias normales entrantes, como vistas o FKs ajenas, exigen una resolución aprobada antes de reemplazar una raíz. Para otros objetos, respetar el orden del baseline y resolver las aristas por clase, dirección y firma. Las hojas de roles y namespaces son requisitos compartidos y no se incorporan por propagación al perímetro.

- **Storage.** `tb_receipts.storage_path` alimenta la descarga y eliminación en el adaptador. La presencia del blob y la validez de esa referencia no se desprenden de `pg_depend`. Falta aprobar el destino de los metadatos anteriores y demostrar que ningún consumidor preservado pierde referencias. Conservar blobs, buckets y políticas. [Servicio](../../modules/receipts/receipt.service.ts#L306) · [Repositorio](../../modules/receipts/receipt.repository.ts#L35).
- **WhatsApp.** El contrato RPC incluye firmas identificadas en A3.32 y referencias a las tablas de contexto, deduplicación y guardas. Deben cotejarse los callers del artefacto que se vaya a poner en servicio, las firmas realmente disponibles y sus permisos. Para llamadas por nombre o SQL dinámico, verificar resolución por `search_path` y los objetos referenciados en el cuerpo. La ausencia de arista de catálogo no demuestra que la sustitución sea inocua. [Reconstrucción del contrato RPC](a3-32-whatsapp-rpc-contract-reconstruction.md).
- **Auth y RLS.** 0026 ancla el perfil a la clave Auth existente y 0039/0065 resuelven el usuario de la sesión por el helper. Conservar UUID y enlace Auth. A3.47 acredita una instantánea y la validación local usa un fixture, por lo que aún falta la comprobación posterior de acceso real. [Auditoría Auth](a3-43-auth-continuity-audit.md).

## Pruebas locales ejecutadas

Clúster nuevo PG17.12, escucha exclusiva `127.0.0.1:55851`, `wal_level=logical`, con comprobación de versión, directorio e IP antes del SQL. Se creó una publicación preexistente con la tabla inicial y dos miembros ajenos sintéticos, uno con lista de columnas y filtro. A3.49 observó membresía explícita de notificaciones sin filtro y con todas las columnas efectivas. Esa proyección no distingue una lista explícita de todas las columnas de la selección implícita de todas ellas.

| Prueba | Resultado |
| --- | --- |
| Retiro local de la tabla inicial con `RESTRICT` | La membresía anterior desapareció. |
| Replay completo de A3.24 y repetición aislada de 0037 | OID nuevo de tabla y una sola membresía explícita, sin filtro ni lista restrictiva. La repetición conservó la membresía existente. |
| Conservación de publicación y otros miembros al aplicar 0065 | Las filas completas de `pg_publication`, incluidas identidad y configuración, y las filas de los demás miembros, incluidos filtro y columnas, coincidieron con la instantánea inicial. Ninguna publicación adicional. |
| ACL y defaults | Antes de 0065, TRUNCATE efectivo en ambos roles cliente. Después, denegación real para ambos. `authenticated` solo conserva UPDATE de `read_at`; se denegó UPDATE del título. Los defaults del fixture quedaron idénticos. |
| RLS, servicio y propietario | `authenticated` vio y actualizó una de las dos filas sintéticas. Se verificó desde el propietario que solo una cambió. `service_role` insertó y actualizó ambas. El propietario actualizó ambas y conservó la ACL comprobada. |
| Preservación de contenido | Cero notificaciones antes de las pruebas de filas y cero después del rollback. El clúster se detuvo y se eliminó. |

El ensayo valida el catálogo de publicaciones lógicas de PostgreSQL y su interacción con ACL y RLS. Siguen pendientes el comportamiento de suscriptores del servicio alojado, el contraste del modo de columnas en el corte y la adjudicación de permisos adicionales que 0065 no cubre. No se repitieron las 84 pruebas de A3.40.

## Decisiones y próximos pasos

El usuario aprobó el diseño local de restablecimiento exclusivo de la membresía y la trazabilidad por manifiestos sellados y evidencia de ejecución, sin ledger nuevo. El contrato del registro y sus estados están en la revisión 3. Estas decisiones no habilitan ejecución remota.

Cotejar primero el artefacto de aplicación previsto para WhatsApp y acordar el tratamiento de las referencias persistidas a recibos. Completar el cotejo puntual de firmas y dependientes entrantes solo en las raíces que necesiten reemplazo. Si falta evidencia de destino para una arista o un permiso concreto, delimitar la comprobación y pedir autorización específica. No se requiere repetir el inventario general para resolver estas preguntas.

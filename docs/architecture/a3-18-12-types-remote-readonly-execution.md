# A3.18.12 — Ejecución manual autorizada de TIPOS

**Ejecución remota manual completada.** La autorización de un único intento para `Types` quedó consumida. El contrato de las dos columnas coincidió y una de las nueve firmas quedó incompatible o sin verificar. Codex realizó la revisión local sin ejecutar Node ni abrir conexiones.

## Preflight

Se verificaron `DESKTOP-K0ISP59`, el checkout `C:/Users/user/Documents/Altscore/housemate-ai`, la rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` y el índice vacío. Se revisó el working tree, con las doce rutas históricas A1/A3.6 y los informes A3.18.6–A3.18.11 conservados. La implementación inspeccionada coincide con la ruta y proyección auditadas en A3.18.11. Las siguientes huellas fijan los archivos actuales para la ejecución manual.

| Archivo | SHA-256 |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `4cc93627089e35626a3172c88475231939dd592c015b7c6bb2b4fdce3fe718f0` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |
| `scripts/personal-remote-preflight.cjs` | `8ae9f62d81cb366bee7c75f1d5156a306f0d037b75eaf17c9da655ca73021ee5` |
| `scripts/personal-remote-preflight-queries.cjs` | `7d772d207cdf7ad6bd0ea002bb29fd4126559276faba936f227971a28202a1ca` |
| `tests/postgres-strict-tls.cjs` | `c1f3e01c47701ec383826724b1ca88bee5062ab6118c69394e4a55e19b244627` |

## Alcance y controles

El entrypoint exige exactamente dos argumentos. `Types --confirm-authorized-readonly` omite la carga de semillas y toda rama de CATEGORÍAS. Importa el ciclo de sesión acreditado sin ejecutar el entrypoint amplio. Las únicas consultas son guardas de sesión, ajustes locales a la transacción y la proyección de catálogos de TIPOS. No consulta filas de negocio. El módulo verifica las huellas SQL de entrada y la huella de la proyección final de A3.18.11. Se excluyen defaults, restricciones de texto libre, cuerpos y comentarios. Solo se publican indicadores de columnas y conteos de firmas. Los metadatos técnicos intermedios permanecen en memoria.

El ejecutor exige un único `pg.Client` con un intento, sin pool, retry, reconnect ni fallback. Valida el endpoint `aws-0-us-east-1.pooler.supabase.com:5432`, base `postgres` y usuario asociado al proyecto `ikrnstbdpthdejiqrzoz`. Comprueba la CA por huella, cadena, hostname, SNI y TLS 1.2 o superior con `rejectUnauthorized: true`. Abre una sola transacción `REPEATABLE READ READ ONLY`, verifica los roles de sesión y efectivo, PID, timestamp e indicadores de solo lectura antes y después de las consultas. El comando ROLLBACK y el cierre del socket deben confirmarse antes de publicar datos.

Detenerse ante discrepancia de checkout, archivos, endpoint, proyecto, usuario, TLS, identidad de sesión, aislamiento o backend, o ante fallo de consulta, proyección, rollback o cierre. Un resultado inesperado se registra como fallo. No hay un segundo intento bajo esta autorización. PostgreSQL 18.4 se ensayó localmente en A3.18.11. La ejecución en 17.6 sigue pendiente.

## Evidencia a registrar

| Control | Señal esperada |
| --- | --- |
| Selección | Marcador manual `A31812_SELECTION=Types`, JSON con `data.types` y sin `data.categories` |
| Alcance | `data.types.columns.status`, `data.types.columns.source` y `data.types.routines` con los indicadores y conteos de A3.18.11 |
| TLS | `tls.authorized=true`, `tls.hostname_verified=true`, SNI aprobado y protocolo TLS 1.2 o 1.3 |
| Identidad, transacción y continuidad | `stable=true` tras las guardas. El éxito implica que pasaron las pruebas de identidad, PID y `transaction_read_only=on`. El JSON no emite PID, usuario, contador de conexiones ni un campo literal `transaction_read_only`. El cliente y el BEGIN únicos se acreditan por la revisión del código con huella fijada. |
| Rollback y cierre | `rollback=true`, `closed=true` |
| Estado final | `SELECTIVE_READONLY_COMPLETE` y `A31812_TYPES_EXIT=0` |

En caso de fallo, registrar el primer código sanitizado, el estado de cierre y el código de salida. No copiar credenciales, URLs de conexión, certificados ni mensajes internos. La terminación técnica exitosa no significa que todas las firmas o tipos sean equivalentes.

## Resultado manual

El usuario reportó `A31812_SELECTION=Types`, `SELECTIVE_READONLY_COMPLETE` y `A31812_TYPES_EXIT=0`. El ejecutor confirmó TLS 1.3, cadena autorizada, hostname verificado, SNI aprobado, sesión estable, rollback y cierre. El estado de éxito acredita el paso de las guardas de identidad y transacción de solo lectura según el código revisado. La salida contiene únicamente `data.types`.

| Evidencia | Resultado |
| --- | --- |
| `tb_expenses.status` | Presente. Coincidieron la identidad del tipo, la clase enum, el orden de etiquetas y el contrato de columna. |
| `tb_expenses.source` | Presente. Coincidieron la identidad del tipo, la clase enum, el orden de etiquetas y el contrato de columna. |
| Firmas | 8 coincidentes, 0 ausentes, 1 incompatible o sin verificar y 0 adicionales. |

Para estas dos columnas, los indicadores respaldan que la diferencia observada de calificación era de presentación. El conteo de firmas no permite identificar la firma concreta ni distinguir incompatibilidad de falta de evidencia. Cualquier diagnóstico remoto adicional requiere alcance y autorización separados.

Codex no abrió conexiones. La ejecución manual se limitó a TIPOS. No se ejecutó CATEGORÍAS y no hubo exportaciones, mutaciones, stage, commit ni push.

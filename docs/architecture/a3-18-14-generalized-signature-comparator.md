# A3.18.14 — Comparador estructural de firmas

**LOCAL_COMPARATOR_READY.** La ejecución manual desde PowerShell confirmó 18 pruebas aprobadas y `A31814_LOCAL_EXIT=0`. El ejecutor remoto y el SQL permanecen intactos.

## Preflight

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Se verificó el working tree, con las doce rutas históricas, los informes A3.18.6–A3.18.13 y el registro de hallazgos pendiente. Se preservaron los cambios existentes.

El artefacto A3.6 conserva SHA-256 `a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc`. Se revisó la evidencia disponible de A3.7 a través de A3.18.7 y el diagnóstico A3.18.13. El catálogo A3.6 acredita localmente el descriptor del enum en cuestión. A3.18.12 acredita un conteo agregado de ocho coincidencias y una firma no verificada.

| Archivo protegido | SHA-256 antes y después |
| --- | --- |
| `scripts/personal-selective-readonly.cjs` | `4cc93627089e35626a3172c88475231939dd592c015b7c6bb2b4fdce3fe718f0` |
| `scripts/personal-selective-queries.cjs` | `572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c` |

## Causa y contrato

El comparador del ejecutor identifica la firma por su vector de entradas, pero para comparar enums acepta solo los dos de gastos. `public.pending_operation_type` queda excluido aunque su descriptor fuese idéntico. Además, el contador mezcla diferencias reales con estructuras no admitidas y usa el vector local de entrada al comprobar todos los argumentos remotos.

El nuevo módulo [postgres-signature-comparator.cjs](../../scripts/postgres-signature-comparator.cjs) compara dos descriptores de una firma, sin acceder a una base de datos. Resuelve los OID dentro de cada catálogo y compara enums mediante namespace, nombre, clase y secuencia exacta de etiquetas. No contiene una lista de nombres de enums. La normalización de alias se limita a tipos integrados de `pg_catalog` y conserva el namespace de los tipos de aplicación.

La identidad de PostgreSQL incluye nombre de rutina, namespace y el vector ordenado de tipos de entrada. Los modos `i`, `b` y `v` ingresan a ese vector, usando el tipo declarado del argumento variádico. Los modos `o` y `t` permanecen en el vector completo de argumentos. Se contrasta `proargtypes` con la subsecuencia de entradas del vector completo y se comprueban por separado los modos, tipos, orden, tipo de retorno y cardinalidad. Un `proargmodes` nulo representa argumentos de entrada. La correspondencia entre ambos vectores se verifica por OID dentro de la misma captura.

| Estado | Condición |
| --- | --- |
| `MATCH` | Ambos lados tienen evidencia suficiente y los campos del contrato coinciden. |
| `INCOMPATIBLE` | Ambos lados tienen evidencia suficiente y una dimensión comprobable difiere. |
| `UNVERIFIED` | Faltan descriptores, etiquetas o modos, hay OID ambiguos o los vectores de argumentos son inconsistentes. |
| `UNSUPPORTED` | Un descriptor o modo identificado requiere una semántica que el módulo no implementa. |

Cada estado se acompaña de una causa fija. Cuando faltan metadatos y también hay una estructura no soportada, se informa primero el problema de evidencia. Ninguna de esas dos condiciones se publica como incompatibilidad.

## Límites y FINDING-019

El adaptador A3.6 usa identidades calificadas simples y tipos integrados escalares conocidos, porque el artefacto omite las filas de `pg_catalog`. La referencia A3.6 tampoco contiene un vector completo estructurado para argumentos OUT/TABLE. En ese caso se requiere un descriptor de catálogo completo, sin analizar las declaraciones SQL textuales. La comparación admite argumentos OUT/TABLE cuando ambos lados proporcionan el vector completo y los modos. Los dominios, arrays, compuestos y tipos no admitidos quedan fuera de la equivalencia estructural. Un agregado de etiquetas NULL queda como evidencia insuficiente, incluso si pudiera corresponder a un enum vacío. ACL, defaults, nombres de argumentos, cuerpos y comportamiento quedan fuera del contrato.

La corrección se mantiene en un módulo local independiente para respetar las huellas del ejecutor y del SQL. El ejecutor remoto conserva su contador anterior. FINDING-019 sigue abierto para integración separada. La compatibilidad remota de la firma de rechazo sigue sin acreditar.

## Pruebas

La [suite sintética](../../tests/postgres-signature-comparator.test.cjs) tiene 18 casos. Incluye enums equivalentes de varios nombres, `public.pending_operation_type`, orden y etiquetas distintas, namespace distinto, metadatos faltantes, dominio no admitido, descriptor ausente, identidad y retorno distintos, OUT/TABLE, modos incoherentes y normalización de alias. También comprueba el adaptador A3.6. `node --test` devolvió `EPERM` en `lstat C:\Users\user` antes de cargar la suite. No se intentó otro entorno.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --test .\tests\postgres-signature-comparator.test.cjs
"A31814_LOCAL_EXIT=$LASTEXITCODE"
```

La salida manual comunicada por el usuario confirmó 18 pruebas aprobadas, cero fallos, cero omitidas y `A31814_LOCAL_EXIT=0`. La suite no usa sockets ni PostgreSQL. No se conectó a Supabase, no se ejecutó SQL, no se solicitaron autorizaciones y no hubo stage, commit ni push.

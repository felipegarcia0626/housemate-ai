# A3.18.13 — Firma pendiente en TIPOS

**RESOLVED_FROM_EXISTING_EVIDENCE.** La identidad se deduce del catálogo A3.6, la lógica del comparador y los cuatro conteos de A3.18.12. La firma es `public.fn_reject_pending_proposal(uuid,uuid,text,uuid,public.expense_source,public.pending_operation_type)`. La compatibilidad estructural remota de esa firma sigue sin acreditarse.

## Preflight y fuentes

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. Se inspeccionó el working tree con las doce rutas históricas y los informes A3.18.6–A3.18.12. Se conservaron esas rutas e informes.

Se revisaron [el SQL selectivo](../../scripts/personal-selective-queries.cjs), [el comparador](../../scripts/personal-selective-readonly.cjs), [A3.18.11](a3-18-11-selective-readonly-executor.md) y [A3.18.12](a3-18-12-types-remote-readonly-execution.md). Se verificaron las huellas A3.6 y A3.8, respectivamente `a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc` y `bc8af040cf6f4d522a1653e46a5fe31a274193bdeaa45988e37150e59120b8ff`. Para A3.7 y A3.12 se revisaron las referencias disponibles en los informes del checkout. No se encontró un artefacto independiente local de esos incrementos que acreditara una divergencia estructural concreta para esta firma. A3.8 sí confirma la identidad histórica de sus argumentos de entrada en remoto. Su captura no vincula el resultado posterior de A3.18.12 a un descriptor completo por firma.

## Identidad y demostración

El filtro de nueve nombres del SQL selecciona exactamente nueve registros A3.6 en `public`, una identidad de entrada por nombre. `missing=0` implica una contraparte por nombre, namespace y vector normalizado de tipos de entrada para cada registro. Una clave con más de una contraparte habría abortado. `additional=0` descarta claves remotas fuera de esa referencia en la salida del comparador.

La firma de rechazo es la única de esas nueve con `public.pending_operation_type`. Si esa identidad de entrada se empareja, la verificación estructural llama a `comparableType` para ese tipo. Solo admite tipos base o pseudo de `pg_catalog` y los dos enums de gastos con sus etiquetas esperadas. El descriptor de `public.pending_operation_type` queda fuera de ambos casos y da `null`. Ese valor nunca iguala la identidad esperada en el vector. Por tanto, esa entrada incrementó `incompatible_or_unverified`. Como el contador fue exactamente uno, las otras ocho coincidieron según el comparador:

| Grupo | Firmas coincidentes en `public` |
| --- | --- |
| Creación | `fn_create_expense`, `fn_create_expense_eligible` |
| Confirmación de gastos | `fn_confirm_pending_expense`, `fn_confirm_pending_expense_consistent`, `fn_confirm_pending_expense_eligible` |
| Confirmación de ingresos | `fn_confirm_pending_income`, `fn_confirm_pending_income_consistent`, `fn_confirm_pending_income_eligible` |

Los sufijos distinguen las identidades exactas en la referencia. La prueba identifica la causa suficiente del contador y no excluye otra diferencia simultánea en la misma firma.

## Semántica y límites del comparador

Después de emparejar la identidad, el contador aumenta si difieren clase de rutina, retorno de conjunto, tipo de retorno comparable, vector comparable de entradas, vector de todos los argumentos o modos. Toda diferencia y todo tipo presente pero no admitido comparten la misma categoría. Un enum admitido con etiquetas ausentes también cae ahí. Un descriptor inexistente para un OID, o una clave duplicada, puede abortar el bloque con `TYPE_DESCRIPTOR_INVALID`. La normalización que cambia la clave de entrada produce `missing` y `additional`; un alias textual discrepante solo en la comparación de retorno puede producir incompatibilidad.

Existe un falso positivo si el contador se interpreta como incompatibilidad demostrada: un enum idéntico fuera de la lista admisible da el mismo resultado que un enum realmente distinto. También se compara el vector completo de argumentos contra la lista local de entradas; una firma con OUT/TABLE equivalente puede aparecer pendiente. En sentido inverso, `matched` acredita exclusivamente los campos comparados. Diferencias en nombres de parámetros, defaults, cuerpos, ACL u otros aspectos omitidos pueden coexistir con ese resultado. Los OID sirven solo para enlazar descriptores dentro del servidor. Se descartaron las identidades por firma, los motivos, los OID, los descriptores y las etiquetas del resultado publicado. El SQL ya excluía defaults, expresiones y cuerpos.

## Siguiente paso mínimo

En un cambio separado, extender la lista admisible con el descriptor local de `public.pending_operation_type` y distinguir `incompatible`, `insufficient_metadata` y `unsupported`. Validar también la representación de argumentos de salida. El enum local es de clase `e`, sin base, con etiquetas ordenadas `CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE`, `CREATE_INCOME`, `UPDATE_INCOME`, `DELETE_INCOME`.

Si más adelante se necesita acreditar la paridad remota, basta un resultado estructural para esa única identidad de entrada con indicadores de presencia y completitud, clase de rutina, retorno escalar o de conjunto, identidad y clase de tipos relevantes, coincidencia de orden de etiquetas respecto de la referencia, vector de argumentos y modos. Es suficiente devolver indicadores comparativos y una causa enumerada. Esta especificación no incluye SQL ni autoriza otra lectura. La autorización de A3.18.12 quedó consumida.

Las [pruebas sintéticas offline](../../tests/personal-selective-signature-diagnostics.test.cjs) del comparador actual cubren coincidencia, divergencia real, metadato incompleto, tipo no admitido, descriptor ausente, normalización y argumentos OUT. La ejecución manual comunicada por el usuario desde PowerShell confirmó siete pruebas aprobadas, cero fallos, cero omitidas y `A31813_LOCAL_EXIT=0`. El resultado reproduce la ambigüedad del comparador con datos sintéticos. La compatibilidad estructural remota de la firma permanece sin acreditar.

```powershell
Set-Location 'C:\Users\user\Documents\Altscore\housemate-ai'
$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
& $nodeExe --test .\tests\personal-selective-signature-diagnostics.test.cjs
"A31813_LOCAL_EXIT=$LASTEXITCODE"
```

No se modificó el ejecutor ni su SQL. No hubo conexiones remotas, MCP, exportación, DDL, DML, migraciones, ACL, RPC, stage, commit ni push.

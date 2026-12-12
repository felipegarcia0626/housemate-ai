# A3.18.16 — Preparación de ejecución selectiva Types

## Resultado manual más reciente

**SELECTIVE_READONLY_COMPLETE.** Tras actualizar la cadena de conexión y cargarla en PowerShell, el usuario reportó `SELECTION=Types` y `A31816_TYPES_EXIT=0`. La salida confirmó TLS 1.3, cadena autorizada, hostname verificado y SNI aprobado, además de `stable=true`, `rollback=true` y `closed=true`. El éxito implica que pasaron las guardas de identidad y transacción de solo lectura. La salida solo contiene `data.types`.

Las columnas `status` y `source` coincidieron en identidad, clase, orden de etiquetas y contrato de columna. Se acreditaron las nueve firmas del alcance, con cero ausentes, incompatibles, no verificadas, no soportadas o adicionales. Esto incluye la firma de rechazo identificada en A3.18.13 y resuelve FINDING-019 dentro del contrato estructural comparado. La causa exacta del rechazo anterior sigue indeterminada. Categories, cuerpos, ACL y comportamiento de rutinas quedaron fuera de esta ejecución. Codex no abrió conexiones.

## Intento anterior

**Resultado manual posterior · PERSONAL_PREFLIGHT_BLOCKED.** El intento llegó a la fase de conexión y PostgreSQL devolvió `28P01`. La preparación estática se había acreditado como `REMOTE_TYPES_EXECUTION_READY`. Codex no ejecutó el comando.

El usuario reportó `A31816_TYPES_EXIT=1` y una sola línea JSON con `failure.phase=connect`, `failure.code=28P01`, `rollback=false` y `closed=true`. El ciclo no alcanzó BEGIN ni ejecutó el SELECT de TIPOS. El cierre del cliente local sí quedó confirmado. El código indica rechazo de autenticación por contraseña y la salida no establece su causa específica ni acredita TLS, identidad o resultado del comparador para este intento. FINDING-019 seguía abierto en ese punto.

## Preflight y evidencia

Host `DESKTOP-K0ISP59`, checkout `C:/Users/user/Documents/Altscore/housemate-ai`, rama `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953`, índice vacío. Se preservaron las doce rutas históricas (cinco modificadas y siete sin seguimiento) y el resto del working tree preexistente. Solo se añade este informe.

A3.18.11 acredita el harness local en PostgreSQL 18.4. A3.18.12 registra la ejecución remota histórica de `Types` con ocho coincidencias y un resultado combinado. Sus huellas del ejecutor corresponden a esa versión y no se reutilizan para el ejecutor integrado. A3.18.13 identificó la firma afectada. A3.18.14 aprobó 18 pruebas del comparador independiente y A3.18.15 aprobó las tres suites (40 pruebas) y el harness local supervisado. Las huellas del ejecutor integrado, comparador, SQL, ciclo compartido y TLS coinciden con A3.18.15. FINDING-019 continúa abierto.

## Auditoría del flujo

- La invocación fija `Types --confirm-authorized-readonly`. El ejecutor valida exactamente los argumentos, omite semillas y guardas o consultas de Categories, y pasa únicamente esa selección a `blocks`. La importación del ciclo A3.18.6 no ejecuta el main protegido por `require.main`. Los helpers del harness se importan por la CA y no inician el clúster.
- El parser valida de forma exacta protocolo, host, puerto, base y usuario asociado al proyecto. Usa el Session Pooler acreditado `aws-0-us-east-1.pooler.supabase.com:5432`, base `postgres` y proyecto `ikrnstbdpthdejiqrzoz`. Los campos pasan explícitos al cliente, con CA fijada por huella, `rejectUnauthorized: true`, validación de hostname y SAN DNS. El driver instalado establece SNI con el host y se verifica SNI y TLS 1.2/1.3 tras conectar. Se usa un solo `pg.Client`, sin pool, fallback ni retries.
- Tras conectar se abre una única transacción `REPEATABLE READ READ ONLY`. El ciclo valida identidad, rol, PID, timestamp transaccional, versión estable y estado de solo lectura antes de las consultas y al terminar. `SET LOCAL` restringe search_path y la espera de bloqueo. El cierre exige respuesta `ROLLBACK` y socket destruido. Si se pierde la sesión, el resultado queda bloqueado y los datos se descartan.
- A3.18.15 empareja por nombre, namespace e identidad ordenada de entrada. `MATCH`, `INCOMPATIBLE`, `UNVERIFIED` y `UNSUPPORTED` tienen contadores separados. Las parejas conocidas se retiran antes de contar ausentes o adicionales. Identidades insuficientes se contabilizan conservadoramente como remanentes no verificados, sin presumir ausencias. Claves conocidas duplicadas provocan fallo cerrado.
- `public.fn_reject_pending_proposal(uuid,uuid,text,uuid,public.expense_source,public.pending_operation_type)` se compara con la referencia A3.6. El módulo permite enums por identidad, clase y etiquetas ordenadas. No hay un tratamiento especial para esa firma. Las estructuras OUT/TABLE sin vector de salida en la referencia, otros tipos fuera del contrato y los descriptores incompletos no dan coincidencias.
- El SELECT de TIPOS solo lee catálogos y no ejecuta rutinas inventariadas ni lee filas de negocio. No proyecta defaults, expresiones de restricciones, comentarios, configuración o cuerpos. Los nombres y etiquetas necesarias del catálogo se procesan en memoria. La salida conserva únicamente indicadores de dos columnas y seis conteos de firmas. El estado de éxito técnico no demuestra que todas las firmas coincidan.

## Ejecución manual futura

La primera versión del preflight ordenaba las rutas con `Sort-Object`. El mismo árbol instalado pasó en PowerShell 7.6 y falló en `pg` bajo Windows PowerShell 5.1 antes de invocar Node. El comando usa ahora orden ordinal y huellas recalculadas con ese criterio, manteniendo la verificación de cada archivo. Se comprobó el tramo offline corregido en ambas versiones.

Solo después de una autorización independiente y desde PowerShell en la sesión con `DATABASE_URL` ya acreditado. Las huellas siguientes fijan archivos propios, CA, referencia, binario Node y directorios instalados del driver y dependencias directas e indirectas de su ruta Windows. La comparación de huellas falla cerrada. Se validó la sintaxis del bloque completo y se ejecutó únicamente su tramo previo a `SELECTION=Types`, con resultado `PREFLIGHT_OFFLINE_PASS`. Cerrar cualquier proceso que esté editando o instalando estos archivos y evitar cambios concurrentes durante la ejecución.

```powershell
$ErrorActionPreference = 'Stop'
$repo = 'C:\Users\user\Documents\Altscore\housemate-ai'
if ($env:COMPUTERNAME -ine 'DESKTOP-K0ISP59') { throw 'Host inesperado.' }
Set-Location -LiteralPath $repo
$root = git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0 -or $root -ine $repo.Replace('\', '/')) { throw 'Checkout inesperado.' }
if ((git rev-parse --abbrev-ref HEAD) -cne 'main' -or
    (git rev-parse HEAD) -cne '1962ccff2b16474a5aac8992c22293cf0f434953') { throw 'Rama o HEAD inesperado.' }
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { throw 'Índice no verificado o con cambios preparados.' }
if ($env:NODE_OPTIONS -or $env:NODE_PATH -or $env:NODE_PG_FORCE_NATIVE -or
    $env:NODE_TLS_REJECT_UNAUTHORIZED -or $env:PGOPTIONS) { throw 'Configuración externa inesperada.' }

$nodeExe = (Get-Command node.exe -CommandType Application -ErrorAction Stop |
    Select-Object -First 1).Source
$files = @{
  'scripts/personal-selective-readonly.cjs' = 'b0280399d9e96da8a3c4d10f337286e32147d29d73e2ca47221e96203b156c61'
  'scripts/personal-selective-queries.cjs' = '572407be9cf01253d39e740fdd239c1efcc59833c0c6eab1c12337ae28fb251c'
  'scripts/postgres-signature-comparator.cjs' = '3041658dc617e6ecd916df7c33216527a7d1a41b807f326fb6b49a9e7b20e106'
  'scripts/personal-remote-preflight.cjs' = '8ae9f62d81cb366bee7c75f1d5156a306f0d037b75eaf17c9da655ca73021ee5'
  'scripts/personal-remote-preflight-queries.cjs' = '7d772d207cdf7ad6bd0ea002bb29fd4126559276faba936f227971a28202a1ca'
  'tests/postgres-strict-tls.cjs' = 'c1f3e01c47701ec383826724b1ca88bee5062ab6118c69394e4a55e19b244627'
  'tests/personal-continuity.cjs' = '96fad850e7c182c88bc5020630364007e8807713389bd2043557d55230f5f635'
  'tests/personal-continuity-fixture.cjs' = '459c232494f58650b8e02303bb312e301c62a03a58647b5c016e0f19702b9a45'
  'tests/personal-continuity-format.cjs' = 'd1cda43d17df9870d4749577b5a9db3d9f9869c80d8ef4ddaE8fdad90fe67284'
  'docs/architecture/a3-18-8-category-and-type-reconciliation.md' = '970aa01bee41262cd6f8b009fbc431e45742ac0089a423f29a2c0e446d60b447'
  'C:/Users/user/Downloads/prod-ca-2021 (1).crt' = '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'
  'C:/Users/user/AppData/Local/Temp/housemate-reference-2d41262e6b094fbb91b97ac039d85ab8/stdout.log' = 'a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc'
  $nodeExe = '7ffc3c2d46bb511c6330503040b76d4f0ed7bd04e767a1f7ba2486435e6a06ac'
}
foreach ($file in $files.Keys) {
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ine $files[$file]) {
    throw "Archivo auditado distinto: $file"
  }
}

$packages = @{
  'pg' = '22c5cf9650fada8701c61cb821a9f9f258bcdb8ab691f5e4ba19c6fe66c90b8f'
  'pg-connection-string' = 'f21cb6a1a0c4e0dd71c037319d11bf596d16df8a05ba0c2af323d200d592c0dd'
  'pg-pool' = '18f22110d434ad6a8b29b8bf33462659c7ca6dd770543ff4c500cf5cf8eb372f'
  'pg-protocol' = 'f7802d9efbb1d15268983ae52f7e284228e2d4e593ae3134196a0b5f4e7a9484'
  'pg-types' = 'a17d617cfb2b7fa53c9081979ff64068d5c02773c1a4b923c42db81740cdc91d'
  'pg-cloudflare' = '1cda58c87138605b242a7eb69cdbc63dd418cda6b2beb2f084e48b3b0d03e69c'
  'pgpass' = '53ac928325979890fe9319f6eb0bde441c51b010dfb502cbe2c48e35f0edee40'
  'pg-int8' = '66223413d528dde7b76b21804641084d79d3d3e08c69ad3db39d3cc763aa69d5'
  'postgres-array' = 'c10153966480514abda6020cdeeccafe2f67929ed34d56dc516c72d7cd31762d'
  'postgres-date' = '89137f1e45bea3b27beff68ee5b1e722c9cf85ab89f6a44a46823eb3d370edeb'
  'postgres-interval' = 'ee9162fe01376b47daca81044981264e976fdb45976ea78d2eb491171ae29183'
  'postgres-bytea' = 'd09c97336adff5be843ba66846d4d8e13f4d1e9d2538385ff6f129bbf687edb2'
  'split2' = '34e5cd92f07dfd5d5f6e575f900527af0a870fd7eac780024415f48c1886f5cd'
  'xtend' = 'ef1614b069b66a6c9ca6e4a42aefa467b9324094c2fe61863e06bd4189376f05'
}
$sha = [Security.Cryptography.SHA256]::Create()
try {
  foreach ($name in $packages.Keys) {
    $base = (Resolve-Path -LiteralPath "node_modules/$name").Path
    [string[]]$lines = @(Get-ChildItem -LiteralPath $base -File -Recurse -Force |
      ForEach-Object {
        $_.FullName.Substring($base.Length + 1).Replace('\', '/') + ' ' +
          (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
      })
    [Array]::Sort($lines, [StringComparer]::Ordinal)
    $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))
    $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '')
    if ($digest -ine $packages[$name]) { throw "Dependencia auditada distinta: $name" }
  }
} finally { $sha.Dispose() }

# Node busca node_modules relativos a los módulos que hacen require.
foreach ($directory in @('scripts/node_modules', 'tests/node_modules')) {
  if (Test-Path -LiteralPath $directory) { throw 'Directorio de resolución alternativo inesperado.' }
}

'SELECTION=Types'
$output = @(& $nodeExe .\scripts\personal-selective-readonly.cjs Types --confirm-authorized-readonly)
$typesExit = $LASTEXITCODE
$output
"A31816_TYPES_EXIT=$typesExit"
if ($typesExit -ne 0 -or $output.Count -ne 1) { throw 'Ejecución no acreditada. No reintentar.' }
$record = $output[0] | ConvertFrom-Json
if ($record.state -cne 'SELECTIVE_READONLY_COMPLETE' -or $record.stable -ne $true -or
    $record.rollback -ne $true -or $record.closed -ne $true -or
    $record.tls.authorized -ne $true -or $record.tls.hostname_verified -ne $true -or
    $record.tls.sni -cne 'aws-0-us-east-1.pooler.supabase.com' -or
    $record.tls.protocol -cnotin @('TLSv1.2', 'TLSv1.3') -or
    $null -eq $record.data.types -or $record.data.PSObject.Properties.Name -contains 'categories') {
  throw 'Evidencia inesperada. No reintentar.'
}
```

Detenerse ante discrepancia de archivos, endpoint, TLS, identidad, backend, modo de solo lectura, fallo de consulta, salida, rollback o cierre. El comando tiene una única invocación Node y no ejecuta preflight amplio. Si se lanza tras autorización, conservar `SELECTION=Types`, la salida sanitizada y el código final. Ante fallo, registrar fase y código, sin repetir. La compatibilidad de la firma aún está pendiente. Esta revisión no establece un resultado remoto en 17.6, ni valida equivalencia funcional de rutinas, ACL o cuerpos. No hubo conexión remota, SQL remoto, despliegue, mutaciones, stage, commit ni push.

## SQL exacto

Las sentencias de control son el literal `begin` y el SELECT `session` de [personal-remote-preflight.cjs](../../scripts/personal-remote-preflight.cjs), ambos fijados por huella arriba, seguidos en el orden del código por las guardas de sesión, `SET LOCAL search_path = pg_catalog`, `SET LOCAL lock_timeout = '2s'`, el SELECT de TIPOS de abajo y `ROLLBACK`. Cada sentencia de bloque va precedida por la guarda y se verifica la sesión otra vez antes de revertir. El SQL de TIPOS no tiene parámetros. SHA-256 en UTF-8 LF con LF final: `c041db258896e7d3910be6c1c36f7c576f4c848273cf3dce7220e579b3a640bd`.

```sql
WITH RECURSIVE
columns AS (
  SELECT a.attname AS name, a.atttypid AS type_oid, a.atttypmod AS typmod,
         a.attnotnull AS not_null
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'tb_expenses'
    AND a.attnum > 0 AND NOT a.attisdropped AND a.attname IN ('status', 'source')
),
routines AS (
  SELECT p.oid, n.nspname AS namespace, p.proname AS name, p.prokind AS kind,
         p.prorettype AS return_oid, p.proretset AS returns_set,
         p.proargtypes::oid[] AS input_oids,
         coalesce(p.proallargtypes, ARRAY(SELECT unnest(p.proargtypes::oid[]))) AS argument_oids,
         p.proargmodes AS argument_modes
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname IN (
    'fn_create_expense', 'fn_create_expense_eligible', 'fn_reject_pending_proposal',
    'fn_confirm_pending_expense', 'fn_confirm_pending_expense_consistent',
    'fn_confirm_pending_expense_eligible', 'fn_confirm_pending_income',
    'fn_confirm_pending_income_consistent', 'fn_confirm_pending_income_eligible'
  )
),
roots AS (
  SELECT type_oid AS oid FROM columns
  UNION SELECT return_oid FROM routines
  UNION SELECT unnest(argument_oids) FROM routines
),
members(oid) AS (
  SELECT oid FROM roots
  UNION
  SELECT d.oid FROM members m JOIN pg_catalog.pg_type t ON t.oid = m.oid
  CROSS JOIN LATERAL (
    SELECT oid FROM (VALUES (t.typbasetype), (t.typelem)) linked(oid)
    UNION ALL
    SELECT a.atttypid FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped
  ) d(oid)
  WHERE d.oid <> 0
),
types AS (
  SELECT t.oid, n.nspname AS namespace, t.typname AS name, t.typtype AS kind,
         nullif(t.typbasetype, 0) AS base_oid, nullif(t.typelem, 0) AS element_oid,
         t.typtypmod AS typmod, t.typnotnull AS not_null,
         (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)
            FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid) AS enum_labels,
         (SELECT jsonb_agg(jsonb_build_object('name', a.attname, 'type_oid', a.atttypid,
                                             'typmod', a.atttypmod, 'position', a.attnum,
                                             'not_null', a.attnotnull) ORDER BY a.attnum)
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped) AS composite_attributes
  FROM members m JOIN pg_catalog.pg_type t ON t.oid = m.oid
  JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
)
SELECT jsonb_build_object(
  'columns', (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.name) FROM columns c),
  'routines', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name, r.input_oids) FROM routines r),
  'types', (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.namespace, t.name) FROM types t)
) AS descriptors
```

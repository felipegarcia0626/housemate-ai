# A3.18.8 — Reconciliación offline de categorías y tipos

**Preparación offline completada.** La identidad de las categorías históricas, los conflictos con semillas y la equivalencia de tipos en remoto siguen pendientes.

## Preflight y manifiesto

Se verificaron `DESKTOP-K0ISP59`, el checkout `C:/Users/user/Documents/Altscore/housemate-ai`, `main`, HEAD `1962ccff2b16474a5aac8992c22293cf0f434953` e índice vacío. El working tree contenía cinco modificaciones históricas y siete rutas históricas sin seguimiento, además de los informes y el harness previos. Se revisaron las referencias A3.18.5–A3.18.7 y se preservaron los cambios existentes. Este incremento añade el informe y su manifiesto.

El [manifiesto JSON v1](a3-18-8-category-seeds.v1.json) contiene 134 categorías extraídas de los dos INSERT de semillas. SHA-256 de los bytes UTF-8 del JSON: `c3dc69102e9f668d1e2e5efd76ee2bf9fc97fd2585ea2d7e97bfeb7a5ddac35b`.

| Origen | Conjunto |
| --- | --- |
| `database/seeds/0001_initial_seed.sql` | 15 categorías legadas |
| `database/seeds/0002_categories_hierarchical.sql` | 19 macros y 100 micros |
| Migraciones | 0001 crea la tabla. 0022 modifica el contrato. 0047 define una rutina que puede crear categorías en ejecución con argumentos variables. No se hallaron filas de categorías con identidad fija creadas por migraciones. |
| Histórico Personal | 73 categorías directas y 91 nodos distintos con ancestros en A3.18.6. El agregado no contiene sus identidades ni distingue semillas y personalizadas. Los 18 nodos adicionales corresponden al cierre observado. |

El UUID identifica la fila. No hay columna de código. Las claves funcionales se derivan de los índices únicos parciales de 0022: nombre exacto en legado, tipo y nombre exacto en macro, tipo, UUID del padre y nombre exacto en micro. El manifiesto conserva la referencia del padre y los atributos de actividad y descripción. La FK compuesta exige coherencia de tipo y el trigger exige un padre macro para micros. La consulta usa las comparaciones de texto de PostgreSQL. Antes de interpretar la ausencia de conflictos, verificar que predicados, colaciones y restricciones del destino coincidan con el contrato local.

## Política propuesta

| Caso | Tratamiento propuesto |
| --- | --- |
| Mismo UUID, clave, tipo, jerarquía y atributos | Candidato a equivalencia. Comprobar también que el padre histórico sea equivalente. |
| Mismo UUID con nombre, tipo, nivel o padre incompatibles | Conflicto bloqueante. |
| Mismo UUID con actividad o descripción distinta | Revisar impacto y procedencia. La actividad afecta la disponibilidad. No aplicar actualizaciones automáticas. |
| UUID distinto y misma clave única | Conflicto bloqueante que requiere decisión. |
| UUID y clave diferentes | Posible categoría personalizada. Verificar restricciones y padres en destino antes de conservar el UUID. |
| Padre ausente, padre incompatible por tipo o nivel, o ciclo | Conflicto bloqueante. |

El orden propuesto es verificar ancestros antes de descendientes y conservar UUID compatibles. Las diferencias de timestamps quedan fuera del diagnóstico de identidad. Cualquier actualización de semillas o reasignación de referencias financieras requiere decisión separada.

## Consulta propuesta de categorías

En el ejecutor manual, vincular `$1` a `c231cdd1-9ee3-4291-9c12-9e7923532cba` y `$2` a la matriz `categories` del JSON local, serializada tras verificar la huella. Ejecutar solo tras autorización y validación del contexto `REPEATABLE READ READ ONLY`. La consulta devuelve exactamente una fila de conteos. Los indicadores se pueden solapar. El contraste se limita al cierre de Personal.

```sql
WITH RECURSIVE
seed AS (
  SELECT * FROM pg_catalog.jsonb_to_recordset($2::jsonb)
    AS s(id uuid, name text, movement_type text, level text,
         parent_id uuid, description text, is_active boolean)
),
expenses AS (
  SELECT id, category_id FROM public.tb_expenses WHERE household_id = $1::uuid
),
direct AS (
  SELECT category_id FROM expenses WHERE category_id IS NOT NULL
  UNION
  SELECT i.category_id FROM public.tb_expense_items i
  JOIN expenses e ON e.id = i.expense_id WHERE i.category_id IS NOT NULL
  UNION
  SELECT category_id FROM public.tb_incomes
  WHERE household_id = $1::uuid AND category_id IS NOT NULL
),
walk(id, path, cycle) AS (
  SELECT category_id, ARRAY[category_id], false FROM direct
  UNION ALL
  SELECT c.parent_id, w.path || c.parent_id, c.parent_id = ANY(w.path)
  FROM walk w JOIN public.tb_categories c ON c.id = w.id
  WHERE NOT w.cycle AND c.parent_id IS NOT NULL
),
closure AS (
  SELECT id, bool_or(cycle) AS cycle FROM walk GROUP BY id
),
comparison AS (
  SELECT x.cycle, c.id IS NULL AS missing, c.level, c.movement_type,
         c.parent_id, p.id AS actual_parent, p.level AS parent_level,
         p.movement_type AS parent_type,
         s.id AS seed_id,
         c.name IS DISTINCT FROM s.name AS name_diff,
         c.movement_type IS DISTINCT FROM s.movement_type AS type_diff,
         (c.level, c.parent_id) IS DISTINCT FROM (s.level, s.parent_id) AS hierarchy_diff,
         (c.is_active, c.description) IS DISTINCT FROM
           (s.is_active, s.description) AS attributes_diff,
         EXISTS (
           SELECT 1 FROM seed k WHERE k.id <> c.id AND k.name = c.name
           AND (
             (c.movement_type IS NULL AND k.movement_type IS NULL)
             OR (c.movement_type = k.movement_type AND c.level = k.level
                 AND (c.level = 'MACRO' OR (c.level = 'MICRO' AND c.parent_id = k.parent_id)))
           )
         ) AS unique_conflict,
         EXISTS (
           SELECT 1 FROM seed k JOIN seed sp ON sp.id = k.parent_id
           WHERE c.level = 'MICRO' AND p.level = 'MACRO' AND sp.level = 'MACRO'
             AND k.level = 'MICRO' AND k.name = c.name AND k.movement_type = c.movement_type
             AND p.movement_type = sp.movement_type AND p.name = sp.name AND p.id <> sp.id
         ) AS equivalent_parent_key_conflict
  FROM closure x
  LEFT JOIN public.tb_categories c ON c.id = x.id
  LEFT JOIN public.tb_categories p ON p.id = c.parent_id
  LEFT JOIN seed s ON s.id = c.id
)
SELECT (SELECT count(*) FROM direct) AS direct_count, count(*) AS closure_count,
       count(*) FILTER (WHERE missing) AS missing_nodes,
       count(*) FILTER (WHERE cycle) AS cycle_nodes,
       count(*) FILTER (WHERE seed_id IS NOT NULL AND (name_diff OR type_diff OR hierarchy_diff)) AS uuid_conflicts,
       count(*) FILTER (WHERE seed_id IS NOT NULL AND type_diff) AS movement_type_conflicts,
       count(*) FILTER (WHERE seed_id IS NOT NULL AND hierarchy_diff) AS seed_hierarchy_conflicts,
       count(*) FILTER (WHERE seed_id IS NOT NULL AND attributes_diff) AS attribute_differences,
       count(*) FILTER (WHERE unique_conflict) AS unique_key_conflicts,
       count(*) FILTER (WHERE equivalent_parent_key_conflict) AS micro_conflicts_if_parents_reconciled,
       count(*) FILTER (WHERE level = 'MICRO' AND actual_parent IS NULL) AS missing_parents,
       count(*) FILTER (WHERE level = 'MICRO' AND actual_parent IS NOT NULL
                           AND (parent_level IS DISTINCT FROM 'MACRO'
                                OR parent_type IS DISTINCT FROM movement_type)) AS incompatible_parents,
       count(*) FILTER (WHERE NOT missing AND seed_id IS NULL AND NOT unique_conflict
                           AND NOT equivalent_parent_key_conflict) AS without_seed_candidate,
       count(*) FILTER (WHERE seed_id IS NOT NULL AND NOT
         (name_diff OR type_diff OR hierarchy_diff OR attributes_diff)) AS exact_seed_candidates
FROM comparison
```

Los conteos 73 y 91 son referencia histórica, no una predicción para un snapshot posterior. Las categorías sin candidato pueden ser personalizadas. La coincidencia de atributos inmediatos sigue siendo candidata si el padre presenta un conflicto propio. La consulta no devuelve UUID, nombres, descripciones ni filas individuales.

## Tipos y firmas

Se comprobó la huella A3.6 `a81d1afedcc07c5e49c45c7d8576b93b933458e970b15340c23400f154c498cc`. El catálogo local hasta 0062 y 0001 coinciden en `public.tb_expenses.status` y `source`, ambos NOT NULL y ligados a enums de `public`. Los labels en orden son `PENDING, CONFIRMED, CANCELLED` y `WEB, WHATSAPP, RECEIPT`, respectivamente. Se seleccionaron nueve nombres de rutinas del catálogo A3.6 por referencia a esos enums en sus argumentos o retorno. La 0062 conserva tipos de argumento relevantes en sus firmas de confirmación. La impresión remota sin prefijo aún podría ser solo presentación.

La consulta usa los OID para enlazar los tipos locales a cada servidor. Devuelve un documento de metadatos con columnas, sobrecargas y descriptores. Comparar por namespace y nombre, clase, etiquetas ordenadas y por tipo de cada argumento y retorno. Para dominios comparar también cadena de tipos base, restricciones, default y nulabilidad. Conservar orden, nombres y modos de argumentos y distinguir retornos de conjunto. Si falta una columna, firma o descriptor esperado, dejar la equivalencia sin acreditar. El catálogo histórico A3.6 no guarda OID como clave portable.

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
         p.proargmodes AS argument_modes, p.proargnames AS argument_names,
         p.pronargdefaults AS default_count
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
         t.typtypmod AS typmod, t.typnotnull AS not_null, t.typdefault AS domain_default,
         (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder)
            FROM pg_catalog.pg_enum e WHERE e.enumtypid = t.oid) AS enum_labels,
         (SELECT jsonb_agg(pg_catalog.pg_get_constraintdef(c.oid) ORDER BY c.conname)
            FROM pg_catalog.pg_constraint c WHERE c.contypid = t.oid) AS domain_constraints,
         (SELECT jsonb_agg(jsonb_build_object('name', a.attname, 'type_oid', a.atttypid,
                                             'typmod', a.atttypmod) ORDER BY a.attnum)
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

Los OID pueden diferir entre instalaciones y no integran la clave semántica. Un tipo de otro namespace, un dominio en lugar del enum o un cambio de labels u orden implica una diferencia real. Si aparece un dominio, la comparación exacta de sus expresiones requiere revisión adicional del contexto de resolución. La consulta no lee tablas de negocio ni cuerpos de rutinas.

A3.18.9 añadió los atributos ordenados de tipos compuestos y sus tipos enlazados al descriptor. La consulta original enumeraba la clase del tipo compuesto sin describir su estructura. El alcance de tablas, firmas y filas se conserva.

## Decisiones abiertas

- **Identificador externo.** 0050 admite NULL y mantiene UNIQUE. El remoto observado sigue NOT NULL y hay un valor presente en Personal. 0027 generaba un identificador de provisioning en el contrato anterior. La resolución, vinculación y retiro legacy de WhatsApp contienen usos y guardas en 0043, 0044, 0051 y 0060. Web resuelve perfiles vía Auth. Falta confirmar consumidores activos X1–X8 y si el valor debe continuar para el vínculo existente. Recomiendo conservar la opción de preservación exacta si se acredita necesidad y se aprueba el alcance. Este manifiesto no contiene identificadores de usuarios.
- **Propuestas.** Cuatro rechazadas sin enlaces financieros. Falta confirmar consumidores, reintentos y compatibilidad de wrappers con el token de 0056 frente al catálogo observado sin `version`. Mantener decisión de retención abierta.
- **Idempotencia.** Mantener un registro asociado a Personal como opción conservadora. Falta validar referencias para replay, semántica y retención de la clave en clientes y posibilidad de reutilización tras reconstrucción. Ninguna decisión se aplicó.

## Validación y siguiente incremento

Se ejecutaron comprobaciones Node offline de unicidad de UUID y claves, tipos de movimiento, padres y ausencia de ciclos. Se probaron rechazos sintéticos por UUID o clave repetida, padre ausente, tipo incompatible y ciclo. Se verificó con descriptores sintéticos que una diferencia de presentación no cambia la identidad y que namespace, clase y orden de labels sí cambian el resultado de comparación. Las consultas propuestas se revisaron estáticamente. Su ejecución contra un motor PostgreSQL sigue pendiente.

El siguiente incremento recomendado es ensayar ambas consultas en el harness desechable con fixtures locales y revisar el alcance exacto antes de pedir autorización remota. Este incremento no abrió conexiones, no ejecutó SQL remoto y no cambió datos, esquemas ni migraciones. No hubo exportación, stage, commit ni push.

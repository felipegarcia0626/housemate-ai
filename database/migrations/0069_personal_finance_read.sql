BEGIN;

CREATE FUNCTION public.fn_personal_finance_rows(
  p_kind text DEFAULT NULL, p_id uuid DEFAULT NULL, p_from date DEFAULT NULL,
  p_to date DEFAULT NULL, p_household_id uuid DEFAULT NULL
)
RETURNS TABLE (
  kind text, id uuid, household_id uuid, household_name text, movement_date date,
  description text, category_id uuid, category_name text, parent_id uuid, parent_name text,
  category_level text, amount numeric, original_amount numeric, participation numeric,
  attributed_to text, payer text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
  WITH memberships AS MATERIALIZED (
    SELECT m.id, m.household_id, m.display_name
    FROM public.tb_users u
    JOIN public.tb_household_members m ON m.user_id = u.id AND m.status = 'ACTIVE'
    WHERE u.auth_user_id = auth.uid()
      AND (p_household_id IS NULL OR m.household_id = p_household_id)
  ),
  movements AS (
    SELECT 'expense'::text AS kind, e.id, e.household_id, e.expense_date AS movement_date,
           e.description, e.category_id, d.amount, e.total_amount AS original_amount,
           round(100 * d.amount / nullif(e.total_amount, 0), 2) AS participation,
           m.display_name AS attributed_to, payer.display_name AS payer
    FROM memberships m
    JOIN public.tb_expense_distributions d ON d.household_member_id = m.id
    JOIN public.tb_expenses e ON e.id = d.expense_id AND e.household_id = m.household_id
    JOIN public.tb_household_members payer ON payer.id = e.paid_by AND payer.household_id = e.household_id
    WHERE e.status = 'CONFIRMED' AND (p_kind IS NULL OR p_kind = 'expense')
      AND (p_id IS NULL OR e.id = p_id)
      AND (p_from IS NULL OR e.expense_date >= p_from)
      AND (p_to IS NULL OR e.expense_date <= p_to)
    UNION ALL
    SELECT 'income', i.id, i.household_id, i.income_date, i.description, i.category_id,
           i.amount, NULL, NULL, m.display_name, NULL
    FROM memberships m
    JOIN public.tb_incomes i ON i.member_id = m.id AND i.household_id = m.household_id
    WHERE (p_kind IS NULL OR p_kind = 'income') AND (p_id IS NULL OR i.id = p_id)
      AND (p_from IS NULL OR i.income_date >= p_from)
      AND (p_to IS NULL OR i.income_date <= p_to)
  )
  SELECT x.kind, x.id, x.household_id, h.name, x.movement_date, x.description,
         x.category_id, c.name, c.parent_id, parent.name, c.level::text,
         x.amount, x.original_amount, x.participation, x.attributed_to, x.payer
  FROM movements x
  JOIN public.tb_households h ON h.id = x.household_id
  LEFT JOIN public.tb_categories c ON c.id = x.category_id
  LEFT JOIN public.tb_categories parent ON parent.id = c.parent_id
$$;

CREATE FUNCTION public.fn_personal_finance_summary(
  p_from date, p_to date, p_household_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL, p_uncategorized boolean DEFAULT false,
  p_search text DEFAULT NULL, p_kind text DEFAULT 'expense',
  p_order text DEFAULT 'desc', p_limit integer DEFAULT 25, p_cursor jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  search_text text := nullif(btrim(p_search), '');
  filters jsonb := jsonb_build_array(auth.uid(), p_from, p_to, p_household_id,
                                    p_category_id, p_uncategorized, search_text, p_kind, p_order);
  cursor_date date;
  cursor_id uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR NOT EXISTS (SELECT FROM auth.users u WHERE u.id = auth.uid() AND nullif(btrim(u.email), '') IS NOT NULL AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
     OR p_to < p_from OR p_to - p_from > 365
     OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
     OR p_kind IS NULL OR p_kind NOT IN ('expense', 'income')
     OR p_order IS NULL OR p_order NOT IN ('asc', 'desc')
     OR p_uncategorized IS NULL OR (p_uncategorized AND p_category_id IS NOT NULL)
     OR length(search_text) > 120 THEN
    RAISE EXCEPTION 'Invalid personal finance filters' USING ERRCODE = '22023';
  END IF;
  IF p_cursor IS NOT NULL THEN
    IF (p_cursor->'scope') IS DISTINCT FROM filters THEN
      RAISE EXCEPTION 'Invalid personal finance cursor' USING ERRCODE = '22023';
    END IF;
    cursor_date := (p_cursor->>'date')::date;
    cursor_id := (p_cursor->>'id')::uuid;
    IF cursor_date IS NULL OR cursor_id IS NULL OR cursor_date NOT BETWEEN p_from AND p_to THEN
      RAISE EXCEPTION 'Invalid personal finance cursor' USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN (
    WITH filtered AS MATERIALIZED (
      SELECT *
      FROM public.fn_personal_finance_rows(NULL, NULL, p_from, p_to, p_household_id)
      WHERE (p_category_id IS NULL OR category_id = p_category_id OR parent_id = p_category_id)
        AND (NOT p_uncategorized OR category_id IS NULL)
        AND (search_text IS NULL OR strpos(lower(description), lower(search_text)) > 0)
    ),
    slice AS (
      SELECT *
      FROM filtered
      WHERE kind = p_kind
        AND (cursor_id IS NULL
             OR (p_order = 'asc' AND (movement_date, id) > (cursor_date, cursor_id))
             OR (p_order = 'desc' AND (movement_date, id) < (cursor_date, cursor_id)))
      ORDER BY CASE WHEN p_order = 'asc' THEN movement_date END,
               CASE WHEN p_order = 'asc' THEN id END,
               CASE WHEN p_order = 'desc' THEN movement_date END DESC,
               CASE WHEN p_order = 'desc' THEN id END DESC
      LIMIT p_limit + 1
    ),
    numbered AS (
      SELECT *, row_number() OVER (
        ORDER BY CASE WHEN p_order = 'asc' THEN movement_date END,
                 CASE WHEN p_order = 'asc' THEN id END,
                 CASE WHEN p_order = 'desc' THEN movement_date END DESC,
                 CASE WHEN p_order = 'desc' THEN id END DESC
      ) AS position
      FROM slice
    ),
    totals AS (
      SELECT coalesce(sum(amount) FILTER (WHERE kind = 'income'), 0) AS income,
             coalesce(sum(amount) FILTER (WHERE kind = 'expense'), 0) AS expense
      FROM filtered
    )
    SELECT jsonb_build_object(
      'income', income::text, 'expense', expense::text, 'result', (income - expense)::text,
      'by_household', coalesce((
        SELECT jsonb_agg(to_jsonb(b) ORDER BY household_name, household_id, kind)
        FROM (SELECT household_id, household_name, kind, sum(amount)::text AS amount
              FROM filtered GROUP BY household_id, household_name, kind) b
      ), '[]'::jsonb),
      'by_category', coalesce((
        SELECT jsonb_agg(to_jsonb(b) ORDER BY kind, parent_id, category_id)
        FROM (SELECT kind, category_id, category_name, parent_id, parent_name,
                     category_level, sum(amount)::text AS amount
              FROM filtered GROUP BY kind, category_id, category_name, parent_id, parent_name, category_level) b
      ), '[]'::jsonb),
      'items', coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'kind', kind, 'id', id, 'household_id', household_id, 'household_name', household_name,
          'movement_date', movement_date, 'description', description, 'category_id', category_id,
          'category_name', category_name, 'parent_id', parent_id, 'parent_name', parent_name,
          'category_level', category_level, 'amount', amount::text
        ) ORDER BY position)
        FROM numbered WHERE position <= p_limit
      ), '[]'::jsonb),
      'next_cursor', (
        SELECT jsonb_build_object('scope', filters, 'date', movement_date, 'id', id)
        FROM numbered WHERE position = p_limit
          AND EXISTS (SELECT 1 FROM numbered WHERE position > p_limit)
      )
    )
    FROM totals
  );
END;
$$;

CREATE FUNCTION public.fn_personal_finance_detail(p_kind text, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR NOT EXISTS (SELECT FROM auth.users u WHERE u.id = auth.uid() AND nullif(btrim(u.email), '') IS NOT NULL AND u.email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('expense', 'income') OR p_id IS NULL THEN
    RAISE EXCEPTION 'Invalid movement identifier' USING ERRCODE = '22023';
  END IF;
  RETURN (
    SELECT to_jsonb(m) || jsonb_build_object(
      'amount', amount::text, 'original_amount', original_amount::text, 'participation', participation::text
    )
    FROM public.fn_personal_finance_rows(p_kind, p_id) m
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_personal_finance_rows(text, uuid, date, date, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_personal_finance_summary(date, date, uuid, uuid, boolean, text, text, text, integer, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_personal_finance_detail(text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_personal_finance_summary(date, date, uuid, uuid, boolean, text, text, text, integer, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_personal_finance_detail(text, uuid) TO authenticated;

COMMIT;

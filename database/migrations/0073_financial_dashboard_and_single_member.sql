BEGIN;
CREATE OR REPLACE FUNCTION public.fn_personal_finance_summary(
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
  previous_from date;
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

  previous_from := p_from - (p_to - p_from + 1);
  RETURN (
    WITH compared AS MATERIALIZED (
      SELECT *
      FROM public.fn_personal_history_rows(NULL, NULL, previous_from, p_to, p_household_id)
      WHERE (p_category_id IS NULL OR category_id = p_category_id OR parent_id = p_category_id)
        AND (NOT p_uncategorized OR category_id IS NULL)
        AND (search_text IS NULL OR strpos(lower(description), lower(search_text)) > 0)
    ),
    filtered AS MATERIALIZED (SELECT * FROM compared WHERE movement_date >= p_from),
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
      'count', (SELECT count(*) FROM filtered),
      'previous', (
        SELECT jsonb_build_object(
          'from', previous_from, 'to', p_from - 1,
          'income', coalesce(sum(amount) FILTER (WHERE kind='income'),0)::text,
          'expense', coalesce(sum(amount) FILTER (WHERE kind='expense'),0)::text
        ) FROM compared WHERE movement_date < p_from
      ),
      'by_week', coalesce((
        SELECT jsonb_agg(to_jsonb(w) ORDER BY week, kind)
        FROM (
          SELECT date_trunc('week',movement_date::timestamp)::date AS week,kind,
                 sum(amount)::text AS amount,count(*) AS count
          FROM filtered GROUP BY week,kind
        ) w
      ), '[]'::jsonb),
      'by_household', coalesce((
        SELECT jsonb_agg(to_jsonb(b) ORDER BY household_name, household_id, kind)
        FROM (SELECT household_id, coalesce(max(household_name) FILTER (WHERE NOT historical),max(household_name)) AS household_name, kind, sum(amount)::text AS amount
              FROM filtered GROUP BY household_id, kind) b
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
          'category_level', category_level, 'amount', amount::text, 'historical', historical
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

CREATE OR REPLACE FUNCTION public.fn_create_web_expense(
  p_household_id uuid,
  p_paid_by uuid,
  p_category_id uuid,
  p_receipt_id uuid,
  p_merchant text,
  p_total_amount numeric(14,2),
  p_expense_date date,
  p_description text,
  p_items jsonb,
  p_distributions jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  sole_member uuid;
BEGIN
  IF p_paid_by IS NULL AND p_distributions IS NULL THEN
    -- Serialize with membership insertion, activation, departure and removal.
    PERFORM FROM public.tb_households WHERE id=p_household_id FOR UPDATE;
    v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
    SELECT CASE WHEN count(*)=1 THEN min(id::text)::uuid END INTO sole_member
    FROM public.tb_household_members WHERE household_id=p_household_id AND status='ACTIVE';
    IF sole_member IS DISTINCT FROM v_actor_member_id THEN
      RAISE EXCEPTION 'Automatic assignment requires exactly one active member' USING ERRCODE='22023';
    END IF;
    p_paid_by := sole_member;
    p_distributions := jsonb_build_array(jsonb_build_object(
      'householdMemberId',sole_member,'amount',p_total_amount,'percentage',100
    ));
  ELSE
    v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  END IF;
  PERFORM public.fn_assert_web_expense_numeric_scales(
    p_total_amount, p_items, p_distributions
  );
  PERFORM public.fn_assert_web_expense_texts(
    p_merchant, p_merchant IS NOT NULL, p_items
  );
  PERFORM public.fn_assert_web_financial_categories(
    'EXPENSE',
    ARRAY[p_category_id] || CASE
      WHEN jsonb_typeof(p_items) = 'array' THEN ARRAY(
        SELECT (item ->> 'categoryId')::uuid
          FROM pg_catalog.jsonb_array_elements(p_items) AS item
         WHERE jsonb_typeof(item -> 'categoryId') = 'string'
      )
      ELSE ARRAY[]::uuid[]
    END
  );
  RETURN public.fn_create_expense_eligible(
    auth.uid(), v_actor_member_id, p_household_id, v_actor_member_id,
    p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount,
    p_expense_date, p_description, 'WEB'::public.expense_source,
    p_items, p_distributions
  );
END;
$$;

COMMIT;

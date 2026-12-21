BEGIN;
CREATE OR REPLACE FUNCTION public.fn_personal_history_rows(
  p_kind text DEFAULT NULL,p_id uuid DEFAULT NULL,p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,p_household_id uuid DEFAULT NULL
)
RETURNS TABLE (
  kind text, id uuid, household_id uuid, household_name text, movement_date date,
  description text, category_id uuid, category_name text, parent_id uuid, parent_name text,
  category_level text, amount numeric, original_amount numeric, participation numeric,
  attributed_to text, payer text, historical boolean, preserved_at timestamptz
)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  WITH actor AS (SELECT id FROM public.tb_users WHERE auth_user_id=auth.uid()),
  live AS MATERIALIZED (
    SELECT m.* FROM actor a CROSS JOIN LATERAL
      public.fn_personal_history_live(a.id,p_kind,p_id,p_from,p_to,p_household_id) m
  )
  SELECT m.*,false,NULL::timestamptz FROM live m WHERE m.kind <> 'expense' OR m.amount <> 0
  UNION ALL
  SELECT m.*,true,h.preserved_at
  FROM actor a JOIN public.tb_personal_finance_history h ON h.user_id=a.id
  CROSS JOIN LATERAL jsonb_to_record(h.snapshot) AS m(
    kind text,id uuid,household_id uuid,household_name text,movement_date date,
    description text,category_id uuid,category_name text,parent_id uuid,parent_name text,
    category_level text,amount numeric,original_amount numeric,participation numeric,
    attributed_to text,payer text
  )
  WHERE (m.kind <> 'expense' OR m.amount <> 0) AND h.snapshot IS NOT NULL AND (p_kind IS NULL OR h.kind=p_kind)
    AND (p_id IS NULL OR h.id=p_id) AND (p_household_id IS NULL OR h.household_id=p_household_id)
    AND (p_from IS NULL OR m.movement_date>=p_from) AND (p_to IS NULL OR m.movement_date<=p_to)
    AND NOT EXISTS (
      SELECT FROM public.fn_personal_history_live(a.id,h.kind,h.id) active
    )
$$;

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
      'by_day', coalesce((
        SELECT jsonb_agg(to_jsonb(d) ORDER BY day, kind)
        FROM (SELECT movement_date AS day,kind,sum(amount)::text AS amount,count(*) AS count
              FROM filtered GROUP BY movement_date,kind) d
      ), '[]'::jsonb),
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


-- The web adapter supplies the controlled household; PostgreSQL revalidates
-- the authenticated user's active membership and eligibility.
CREATE FUNCTION public.fn_household_dashboard_aggregate(
  p_household_id uuid, p_from date, p_to date
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE response jsonb;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
    OR NOT EXISTS (
      SELECT FROM auth.users a JOIN public.tb_users u ON u.auth_user_id=a.id
      JOIN public.tb_household_members m ON m.user_id=u.id
      WHERE a.id=auth.uid() AND nullif(btrim(a.email),'') IS NOT NULL
        AND a.email_confirmed_at IS NOT NULL AND m.household_id=p_household_id AND m.status='ACTIVE'
    ) THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR NOT isfinite(p_from) OR NOT isfinite(p_to)
     OR p_from > p_to THEN
    RAISE EXCEPTION 'Invalid dashboard range' USING ERRCODE='22023';
  END IF;
  WITH expenses AS MATERIALIZED (
    SELECT e.id,e.expense_date AS day,e.total_amount AS amount,e.category_id,e.paid_by
    FROM public.tb_expenses e
    WHERE e.household_id=p_household_id AND e.status='CONFIRMED' AND e.expense_date BETWEEN p_from AND p_to
  ), incomes AS MATERIALIZED (
    SELECT i.id,i.income_date AS day,i.amount,i.member_id
    FROM public.tb_incomes i WHERE i.household_id=p_household_id AND i.income_date BETWEEN p_from AND p_to
  ), items AS MATERIALIZED (
    SELECT i.expense_id,i.total_amount AS amount,i.category_id
    FROM public.tb_expense_items i JOIN expenses e ON e.id=i.expense_id
  ), item_totals AS (
    SELECT expense_id,sum(amount) AS full_amount,coalesce(sum(amount) FILTER (WHERE category_id IS NOT NULL),0) AS categorized
    FROM items GROUP BY expense_id
  ), category_amounts AS (
    SELECT category_id,amount FROM items WHERE category_id IS NOT NULL
    UNION ALL
    SELECT e.category_id,e.amount-coalesce(t.categorized,0)
    FROM expenses e LEFT JOIN item_totals t ON t.expense_id=e.id
  ), category_groups AS (
    SELECT a.category_id,c.name AS category_name,sum(a.amount)::text AS amount
    FROM category_amounts a LEFT JOIN public.tb_categories c ON c.id=a.category_id
    WHERE a.amount <> 0 GROUP BY a.category_id,c.name
  ), assignments AS MATERIALIZED (
    SELECT d.expense_id,d.household_member_id AS member_id,d.amount
    FROM public.tb_expense_distributions d JOIN expenses e ON e.id=d.expense_id
  ), member_parts AS (
    SELECT paid_by AS member_id,sum(amount) AS paid,0::numeric AS assigned,count(*) AS paid_count,0::bigint AS assigned_count
    FROM expenses GROUP BY paid_by
    UNION ALL
    SELECT member_id,0,sum(amount),0,count(*) FROM assignments GROUP BY member_id
  ), member_groups AS (
    SELECT p.member_id,m.display_name AS member_name,sum(p.paid)::text AS paid,
      sum(p.assigned)::text AS assigned,sum(p.paid_count)::bigint AS paid_count,sum(p.assigned_count)::bigint AS assigned_count
    FROM member_parts p LEFT JOIN public.tb_household_members m ON m.id=p.member_id AND m.household_id=p_household_id
    GROUP BY p.member_id,m.display_name
  ), days AS (
    SELECT day,'expense'::text AS kind,sum(amount)::text AS amount,count(*) AS count FROM expenses GROUP BY day
    UNION ALL SELECT day,'income',sum(amount)::text,count(*) FROM incomes GROUP BY day
  ), totals AS (
    SELECT coalesce((SELECT sum(amount) FROM expenses),0) AS expense,
      coalesce((SELECT sum(amount) FROM incomes),0) AS income
  )
  SELECT jsonb_build_object(
    'income',t.income::text,'expense',t.expense::text,'result',(t.income-t.expense)::text,
    'expense_count',(SELECT count(*) FROM expenses),
    'by_day',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY day,kind) FROM days d),'[]'::jsonb),
    'by_category',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY category_id) FROM category_groups c),'[]'::jsonb),
    'member_income',coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY member_id) FROM
      (SELECT member_id,sum(amount)::text AS amount FROM incomes GROUP BY member_id) i),'[]'::jsonb),
    'members',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY member_id) FROM member_groups m),'[]'::jsonb),
    'total_assigned',coalesce((SELECT sum(amount) FROM assignments),0)::text,
    'expenses_without_distribution',(SELECT count(*) FROM expenses e WHERE NOT EXISTS (SELECT FROM assignments d WHERE d.expense_id=e.id)),
    'invalid_items',EXISTS(SELECT FROM expenses e JOIN item_totals i ON i.expense_id=e.id WHERE i.full_amount>e.amount)
  ) INTO response FROM totals t;
  IF (response->>'invalid_items')::boolean THEN
    RAISE EXCEPTION 'Invalid expense allocations' USING ERRCODE='22023';
  END IF;
  RETURN response - 'invalid_items';
END;
$$;
REVOKE ALL ON FUNCTION public.fn_household_dashboard_aggregate(uuid,date,date) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_household_dashboard_aggregate(uuid,date,date) TO authenticated;
COMMIT;

BEGIN;

CREATE TABLE public.tb_personal_finance_history (
  user_id uuid NOT NULL REFERENCES public.tb_users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('expense','income')),
  id uuid NOT NULL,
  household_id uuid,
  snapshot jsonb,
  preserved_at timestamptz,
  PRIMARY KEY (user_id,kind,id),
  CHECK ((snapshot IS NULL) = (preserved_at IS NULL) AND (snapshot IS NULL) = (household_id IS NULL))
);
ALTER TABLE public.tb_personal_finance_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_personal_finance_history FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_personal_history_live(p_user_id uuid, 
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
    WHERE u.id = p_user_id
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


-- The actor passed here is selected by the owning SQL entry point, never by a client.
CREATE FUNCTION public.fn_capture_personal_history(p_user_id uuid, p_household_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Financial writers take the household lock in SHARE mode. Conflicting
  -- membership transitions may abort and retry rather than capture partial data.
  PERFORM 1 FROM public.tb_households WHERE id = p_household_id FOR UPDATE;
  INSERT INTO public.tb_personal_finance_history(user_id,kind,id,household_id,snapshot,preserved_at)
  SELECT p_user_id,m.kind,m.id,m.household_id,to_jsonb(m) - 'payer',statement_timestamp()
  FROM public.fn_personal_history_live(p_user_id,NULL,NULL,NULL,NULL,p_household_id) m
  ON CONFLICT (user_id,kind,id) DO UPDATE
  SET snapshot = EXCLUDED.snapshot, preserved_at = EXCLUDED.preserved_at
  WHERE public.tb_personal_finance_history.snapshot IS NOT NULL;
END;
$$;

CREATE FUNCTION public.fn_capture_personal_history_on_exit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.status = 'ACTIVE' AND NEW.status IN ('LEFT','REMOVED') THEN
    PERFORM public.fn_capture_personal_history(OLD.user_id,OLD.household_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER capture_personal_history_on_exit
BEFORE UPDATE OF status ON public.tb_household_members
FOR EACH ROW EXECUTE FUNCTION public.fn_capture_personal_history_on_exit();

-- Existing foreign keys prevent a direct household DELETE with movements.
-- A future authorized retirement must call this as owner in its delete
-- transaction before removing any dependent financial rows or memberships.
CREATE FUNCTION public.fn_capture_personal_history_before_household_retirement(p_household_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE member record;
BEGIN
  PERFORM FROM public.tb_households
  WHERE id=p_household_id AND individual_owner_user_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shared household required' USING ERRCODE='22023'; END IF;
  FOR member IN SELECT user_id FROM public.tb_household_members
    WHERE household_id=p_household_id AND status='ACTIVE' ORDER BY user_id
  LOOP
    PERFORM public.fn_capture_personal_history(member.user_id,p_household_id);
  END LOOP;
END;
$$;

CREATE FUNCTION public.fn_personal_history_rows(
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
  SELECT m.*,false,NULL::timestamptz FROM live m
  UNION ALL
  SELECT m.*,true,h.preserved_at
  FROM actor a JOIN public.tb_personal_finance_history h ON h.user_id=a.id
  CROSS JOIN LATERAL jsonb_to_record(h.snapshot) AS m(
    kind text,id uuid,household_id uuid,household_name text,movement_date date,
    description text,category_id uuid,category_name text,parent_id uuid,parent_name text,
    category_level text,amount numeric,original_amount numeric,participation numeric,
    attributed_to text,payer text
  )
  WHERE h.snapshot IS NOT NULL AND (p_kind IS NULL OR h.kind=p_kind)
    AND (p_id IS NULL OR h.id=p_id) AND (p_household_id IS NULL OR h.household_id=p_household_id)
    AND (p_from IS NULL OR m.movement_date>=p_from) AND (p_to IS NULL OR m.movement_date<=p_to)
    AND NOT EXISTS (
      SELECT FROM public.fn_personal_history_live(a.id,h.kind,h.id) active
    )
$$;

CREATE FUNCTION public.fn_delete_personal_finance_history(p_kind text,p_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR NOT EXISTS (
    SELECT FROM auth.users WHERE id=auth.uid() AND email_confirmed_at IS NOT NULL AND nullif(btrim(email),'') IS NOT NULL
  ) THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  UPDATE public.tb_personal_finance_history h
    SET snapshot=NULL,preserved_at=NULL,household_id=NULL
    FROM public.tb_users u
    WHERE u.auth_user_id=auth.uid() AND h.user_id=u.id AND h.kind=p_kind AND h.id=p_id
      AND NOT EXISTS (SELECT FROM public.fn_personal_history_live(u.id,h.kind,h.id));
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_personal_history_live(uuid,text,uuid,date,date,uuid),
  public.fn_capture_personal_history(uuid,uuid),public.fn_capture_personal_history_on_exit(),
  public.fn_capture_personal_history_before_household_retirement(uuid),
  public.fn_personal_history_rows(text,uuid,date,date,uuid),
  public.fn_delete_personal_finance_history(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fn_delete_personal_finance_history(text,uuid) TO authenticated;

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
      FROM public.fn_personal_history_rows(NULL, NULL, p_from, p_to, p_household_id)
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

CREATE OR REPLACE FUNCTION public.fn_personal_finance_detail(p_kind text, p_id uuid)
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
    FROM public.fn_personal_history_rows(p_kind, p_id) m
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.fn_personal_finance_filter_options()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' OR NOT EXISTS (
    SELECT FROM auth.users u WHERE u.id = auth.uid()
      AND nullif(btrim(u.email), '') IS NOT NULL AND u.email_confirmed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH households AS (
      SELECT h.id, h.name
      FROM public.tb_users u
      JOIN public.tb_household_members m ON m.user_id = u.id AND m.status = 'ACTIVE'
      JOIN public.tb_households h ON h.id = m.household_id
      WHERE u.auth_user_id = auth.uid()
    ),
    historical AS (
      SELECT DISTINCT category_id, category_name, category_level, parent_id, parent_name, kind
      FROM public.fn_personal_history_rows()
      WHERE category_id IS NOT NULL
    ),
    origins AS (
      SELECT * FROM households UNION ALL
      SELECT household_id, max(household_name) FROM public.fn_personal_history_rows() r
      WHERE historical AND NOT EXISTS (SELECT FROM households h WHERE h.id=r.household_id) GROUP BY household_id
    ),
    categories AS (
      SELECT c.id, c.name, c.parent_id, c.movement_type::text AS movement_type, c.level::text AS level, c.is_active
      FROM public.tb_categories c
      LEFT JOIN public.tb_categories parent ON parent.id = c.parent_id
      WHERE EXISTS (SELECT FROM origins)
        AND c.level IN ('MACRO', 'MICRO')
        AND (
          (c.is_active AND (c.parent_id IS NULL OR parent.is_active))
          OR EXISTS (SELECT FROM historical h WHERE c.id IN (h.category_id, h.parent_id))
        )
      UNION ALL
      SELECT DISTINCT ON (h.category_id) h.category_id,h.category_name,h.parent_id,
             upper(h.kind),h.category_level,false
      FROM historical h WHERE h.category_name IS NOT NULL AND h.category_level IN ('MACRO','MICRO')
        AND NOT EXISTS (SELECT FROM public.tb_categories c WHERE c.id=h.category_id)
      UNION ALL
      SELECT DISTINCT h.parent_id,h.parent_name,NULL::uuid,upper(h.kind),'MACRO',false
      FROM historical h WHERE h.parent_id IS NOT NULL AND h.parent_name IS NOT NULL
        AND NOT EXISTS (SELECT FROM public.tb_categories c WHERE c.id=h.parent_id)
        AND NOT EXISTS (SELECT FROM historical m WHERE m.category_id=h.parent_id)
    )
    SELECT jsonb_build_object(
      'households', coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.name,h.id) FROM origins h), '[]'::jsonb),
      'categories', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.movement_type,c.level,c.name,c.id) FROM categories c), '[]'::jsonb),
      'uncategorized', EXISTS (SELECT FROM origins)
    )
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.fn_remove_household_member(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_actor UUID; v_target RECORD; v_household_name TEXT;
BEGIN
 SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
 SELECT id INTO v_actor FROM public.tb_household_members WHERE household_id=p_household_id AND user_id=v_user AND role='OWNER' AND status='ACTIVE' FOR UPDATE; IF v_actor IS NULL THEN RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_target FROM public.tb_household_members WHERE id=p_target_member_id AND household_id=p_household_id FOR UPDATE; IF NOT FOUND OR v_target.role='OWNER' OR v_target.status<>'ACTIVE' THEN RAISE EXCEPTION 'Invalid removal target' USING ERRCODE='P0004'; END IF;
 SELECT name INTO v_household_name FROM public.tb_households WHERE id=p_household_id;
 UPDATE public.tb_household_members SET status='REMOVED' WHERE id=v_target.id;
 INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
 VALUES(v_target.user_id,p_household_id,'HOUSEHOLD_MEMBER_REMOVED','Fuiste removido','Ya no formas parte de '||coalesce(v_household_name,'este household'),jsonb_build_object('removedMemberId',v_target.id),'HOUSEHOLD_MEMBER',v_target.id,'membership:'||v_target.id||':removed') ON CONFLICT (recipient_user_id,deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING;
 RETURN jsonb_build_object('memberId',v_target.id,'status','REMOVED');
END; $$;

CREATE OR REPLACE FUNCTION public.fn_leave_household(p_auth_user_id UUID,p_household_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_member RECORD; v_owner_user UUID; v_actor_name TEXT; v_household_name TEXT;
BEGIN
 SELECT id, display_name INTO v_user, v_actor_name FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
 SELECT * INTO v_member FROM public.tb_household_members WHERE household_id=p_household_id AND user_id=v_user AND status='ACTIVE' FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE='P0003'; END IF;
 IF v_member.role='OWNER' THEN RAISE EXCEPTION 'Owner must transfer ownership first' USING ERRCODE='P0004'; END IF;
 SELECT m.user_id INTO v_owner_user FROM public.tb_household_members m WHERE m.household_id=p_household_id AND m.role='OWNER' AND m.status='ACTIVE' FOR UPDATE;
 IF v_owner_user IS NULL THEN RAISE EXCEPTION 'Household owner not found' USING ERRCODE='P0004'; END IF;
 SELECT name INTO v_household_name FROM public.tb_households WHERE id=p_household_id;
 UPDATE public.tb_household_members SET status='LEFT' WHERE id=v_member.id;
 INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
 VALUES(v_owner_user,p_household_id,'HOUSEHOLD_MEMBER_LEFT','Un miembro salió',coalesce(v_actor_name,'Un miembro')||' salió de '||coalesce(v_household_name,'este household'),jsonb_build_object('leftMemberId',v_member.id),'HOUSEHOLD_MEMBER',v_member.id,'membership:'||v_member.id||':left') ON CONFLICT (recipient_user_id,deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING;
 RETURN jsonb_build_object('memberId',v_member.id,'status','LEFT');
END; $$;

COMMIT;

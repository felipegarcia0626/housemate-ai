BEGIN;
CREATE FUNCTION public.fn_personal_history_rows_for_actor(p_user_id uuid,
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
  WITH actor AS (SELECT id FROM public.tb_users WHERE id=p_user_id),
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
 SELECT m.* FROM public.tb_users u CROSS JOIN LATERAL
   public.fn_personal_history_rows_for_actor(u.id,p_kind,p_id,p_from,p_to,p_household_id) m
 WHERE u.auth_user_id=auth.uid()
$$;
REVOKE ALL ON FUNCTION public.fn_personal_history_rows_for_actor(uuid,text,uuid,date,date,uuid) FROM PUBLIC, anon, authenticated, service_role;

-- One canonical eligible row source. The actor is resolved only by the guarded
-- channel entry points below, never from the model or public request.
CREATE FUNCTION public.fn_agent_personal_report(
 p_user_id uuid,p_from date,p_to date,p_kind text,p_origin text,p_category_id uuid,
 p_category_name text,p_level text,p_search text,p_min numeric,p_max numeric
) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog, pg_temp AS $$
DECLARE response jsonb;
BEGIN
 IF p_user_id IS NULL OR (p_from IS NOT NULL AND NOT isfinite(p_from))
 OR (p_to IS NOT NULL AND NOT isfinite(p_to)) OR p_from>p_to
 OR (p_kind IS NOT NULL AND p_kind NOT IN ('expense','income'))
 OR (p_level IS NOT NULL AND p_level NOT IN ('MACRO','MICRO'))
 OR length(p_origin)>120 OR length(p_category_name)>120 OR length(p_search)>120
 OR p_min<0 OR p_max<0 OR p_min>p_max THEN
   RAISE EXCEPTION 'Invalid personal query' USING ERRCODE='22023';
 END IF;
 WITH eligible AS MATERIALIZED (
   SELECT * FROM public.fn_personal_history_rows_for_actor(p_user_id,p_kind,NULL,p_from,p_to,NULL)
 ), filtered AS MATERIALIZED (
   SELECT * FROM eligible WHERE
     (p_origin IS NULL OR lower(btrim(household_name))=lower(btrim(p_origin)))
     AND (p_category_id IS NULL OR category_id=p_category_id OR parent_id=p_category_id)
     AND (p_category_name IS NULL OR lower(btrim(CASE WHEN p_level='MACRO' THEN coalesce(parent_name,category_name) ELSE category_name END))=lower(btrim(p_category_name)) OR (p_level IS NULL AND lower(btrim(parent_name))=lower(btrim(p_category_name))))
     AND (p_search IS NULL OR strpos(lower(coalesce(description,'')),lower(p_search))>0)
     AND (p_min IS NULL OR amount>=p_min) AND (p_max IS NULL OR amount<=p_max)
 ), category_groups AS (
   SELECT kind,CASE WHEN p_level='MACRO' THEN coalesce(parent_id,category_id) ELSE category_id END category_id,
     CASE WHEN p_level='MACRO' THEN coalesce(parent_name,category_name) ELSE category_name END category_name,
     sum(amount)::text amount
   FROM filtered GROUP BY 1,2,3
 ), household_groups AS (
   SELECT kind,household_id,max(household_name) household_name,sum(amount)::text amount
   FROM filtered GROUP BY kind,household_id
 ), totals AS (
   SELECT coalesce(sum(amount) FILTER (WHERE kind='income'),0) income,
    coalesce(sum(amount) FILTER (WHERE kind='expense'),0) expense,
    count(*) FILTER (WHERE kind='income') income_count,
    count(*) FILTER (WHERE kind='expense') expense_count FROM filtered
 )
 SELECT jsonb_build_object('income',income::text,'expense',expense::text,'result',(income-expense)::text,
   'income_count',income_count,'expense_count',expense_count,
   'ambiguous_origin',(SELECT count(DISTINCT household_id)>1 FROM eligible WHERE p_origin IS NOT NULL AND lower(btrim(household_name))=lower(btrim(p_origin))),
   'by_category',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY (c.amount)::numeric DESC,c.category_id) FROM category_groups c),'[]'::jsonb),
   'by_household',coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.household_id,h.kind) FROM household_groups h),'[]'::jsonb),
   'items',coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY movement_date DESC,id DESC) FROM
      (SELECT kind,id,household_name,movement_date,description,category_name,parent_name,amount::text,historical FROM filtered ORDER BY movement_date DESC,id DESC LIMIT 6) m),'[]'::jsonb)
 ) INTO response FROM totals;
 IF (response->>'ambiguous_origin')::boolean THEN RAISE EXCEPTION 'Ambiguous household' USING ERRCODE='22023'; END IF;
 RETURN response - 'ambiguous_origin';
END;
$$;
REVOKE ALL ON FUNCTION public.fn_agent_personal_report(uuid,date,date,text,text,uuid,text,text,text,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_agent_web_personal_report(
 p_household_id uuid,p_from date,p_to date,p_kind text,p_origin text,p_category_id uuid,
 p_category_name text,p_level text,p_search text,p_min numeric,p_max numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, pg_temp AS $$
DECLARE member_id uuid; actor_id uuid;
BEGIN
 member_id:=public.fn_require_web_financial_actor(p_household_id);
 SELECT m.user_id INTO actor_id FROM public.tb_household_members m
 JOIN public.tb_households h ON h.id=m.household_id AND h.individual_owner_user_id=m.user_id
 WHERE m.id=member_id AND m.household_id=p_household_id AND m.status='ACTIVE';
 IF actor_id IS NULL THEN RAISE EXCEPTION 'Personal context required' USING ERRCODE='42501'; END IF;
 RETURN public.fn_agent_personal_report(actor_id,p_from,p_to,p_kind,p_origin,p_category_id,p_category_name,p_level,p_search,p_min,p_max);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_agent_web_personal_report(uuid,date,date,text,text,uuid,text,text,text,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_agent_web_personal_report(uuid,date,date,text,text,uuid,text,text,text,numeric,numeric) TO authenticated;

CREATE FUNCTION public.fn_agent_whatsapp_personal_report(
 p_event_id text,p_token uuid,p_epoch bigint,p_from date,p_to date,p_kind text,p_origin text,p_category_id uuid,
 p_category_name text,p_level text,p_search text,p_min numeric,p_max numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, pg_temp AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
 r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,true);
 IF r.identity_snapshot->>'origin' IS DISTINCT FROM 'VERIFIED' OR NOT EXISTS(
 SELECT FROM public.tb_households h JOIN public.tb_household_members m ON m.household_id=h.id
 WHERE h.id=r.household_id AND h.individual_owner_user_id=r.user_id
 AND m.id=r.actor_member_id AND m.user_id=r.user_id AND m.status='ACTIVE'
 ) THEN RAISE EXCEPTION 'Personal context unavailable' USING ERRCODE='42501'; END IF;
 RETURN public.fn_agent_personal_report(r.user_id,p_from,p_to,p_kind,p_origin,p_category_id,p_category_name,p_level,p_search,p_min,p_max);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_agent_whatsapp_personal_report(text,uuid,bigint,date,date,text,text,uuid,text,text,text,numeric,numeric) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_agent_whatsapp_personal_report(text,uuid,bigint,date,date,text,text,uuid,text,text,text,numeric,numeric) TO service_role;
COMMIT;

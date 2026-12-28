BEGIN;

-- NULL month = the single reusable template. Month keys are financial dates in Bogotá.
CREATE TABLE public.tb_budget_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.tb_households(id) ON DELETE CASCADE,
  month_start date,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  template_version bigint CHECK (template_version > 0),
  status text NOT NULL CHECK (status IN ('TEMPLATE','DRAFT','ACTIVE')),
  base_method text NOT NULL CHECK (base_method IN ('MANUAL','FREE')),
  base_income numeric(14,2),
  saving_kind text,
  saving_value numeric(14,2),
  saving_amount numeric(14,2),
  UNIQUE NULLS NOT DISTINCT (household_id, month_start),
  CHECK ((month_start IS NULL) = (status = 'TEMPLATE')),
  CHECK (month_start IS NOT NULL OR template_version IS NULL),
  CHECK (month_start IS NULL OR (isfinite(month_start) AND extract(day FROM month_start)=1)),
  CHECK ((base_method='FREE' AND base_income IS NULL) OR
         (base_method='MANUAL' AND base_income IS NOT NULL AND base_income >= 0 AND base_income < 'NaN'::numeric)),
  CHECK ((saving_kind IS NULL AND saving_value IS NULL AND saving_amount IS NULL) OR
    (saving_kind IS NOT NULL AND saving_value IS NOT NULL AND saving_amount IS NOT NULL
     AND saving_value >= 0 AND saving_value < 'NaN'::numeric AND (
      (saving_kind='FIXED' AND saving_amount=saving_value) OR
      (saving_kind='PERCENT' AND base_income IS NOT NULL AND saving_value<=100
       AND saving_amount=round(base_income*saving_value/100,2)))))
);

CREATE TABLE public.tb_budget_allocations (
  plan_id uuid NOT NULL REFERENCES public.tb_budget_plans(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.tb_categories(id),
  category_name text NOT NULL,
  macro_id uuid REFERENCES public.tb_categories(id),
  macro_name text,
  kind text NOT NULL CHECK (kind IN ('FIXED','PERCENT')),
  value numeric(14,2) NOT NULL CHECK (value>=0 AND value<'NaN'::numeric),
  amount numeric(14,2) NOT NULL CHECK (amount>=0 AND amount<'NaN'::numeric),
  PRIMARY KEY (plan_id,category_id),
  CHECK ((macro_id IS NULL)=(macro_name IS NULL) AND category_id IS DISTINCT FROM macro_id),
  CHECK (CASE WHEN kind='FIXED' THEN value=amount ELSE value<=100 END)
);

ALTER TABLE public.tb_budget_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tb_budget_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_budget_plans, public.tb_budget_allocations FROM PUBLIC, anon, authenticated, service_role;

-- The household is a resource locator, never an identity. Private helpers are not RPCs.
CREATE FUNCTION public.fn_budget_scope(p_household uuid, p_write boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
DECLARE personal boolean;
BEGIN
  SELECT h.individual_owner_user_id IS NOT NULL INTO personal
    FROM auth.users a JOIN public.tb_users u ON u.auth_user_id=a.id
    JOIN public.tb_household_members m ON m.user_id=u.id
    JOIN public.tb_households h ON h.id=m.household_id
    WHERE auth.role()='authenticated' AND a.id=auth.uid() AND a.email_confirmed_at IS NOT NULL
      AND nullif(btrim(a.email),'') IS NOT NULL AND h.id=p_household AND m.status='ACTIVE'
      AND (NOT p_write OR m.role='OWNER')
      AND (h.individual_owner_user_id IS NULL OR (h.individual_owner_user_id=u.id AND m.role='OWNER'));
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget access denied' USING ERRCODE='42501'; END IF;
  RETURN personal;
END;
$$;

CREATE FUNCTION public.fn_budget_effective(p_base numeric, p_kind text, p_value numeric)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('FIXED','PERCENT') OR p_value IS NULL
     OR p_value<0 OR p_value>=1000000000000 OR p_value<>round(p_value,2)
     OR (p_kind='PERCENT' AND (p_base IS NULL OR p_value>100)) THEN
    RAISE EXCEPTION 'Invalid budget rule' USING ERRCODE='22023';
  END IF;
  RETURN CASE WHEN p_kind='FIXED' THEN p_value ELSE round(p_base*p_value/100,2) END;
END;
$$;

CREATE FUNCTION public.fn_budget_save(p_household uuid,p_month date,p_version bigint,p_config jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  plan public.tb_budget_plans%ROWTYPE;
  template public.tb_budget_plans%ROWTYPE;
  item jsonb;
  cat record;
  rule_kind text;
  rule_value numeric;
  effective numeric;
  allocated numeric;
  materialize boolean := p_config IS NULL;
  month_now date := date_trunc('month',statement_timestamp() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  PERFORM public.fn_budget_scope(p_household,true);
  -- Same lock order as membership transitions. Shared locks allow normal financial activity.
  PERFORM 1 FROM public.tb_households WHERE id=p_household FOR SHARE;
  PERFORM 1 FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id
    JOIN auth.users a ON a.id=u.auth_user_id
    WHERE m.household_id=p_household AND a.id=auth.uid() AND m.status='ACTIVE' AND m.role='OWNER'
      AND a.email_confirmed_at IS NOT NULL AND nullif(btrim(a.email),'') IS NOT NULL FOR SHARE OF m;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget access denied' USING ERRCODE='42501'; END IF;
  PERFORM public.fn_budget_scope(p_household,true);
  IF p_version IS NULL OR p_version<0 OR
     (p_month IS NOT NULL AND (NOT isfinite(p_month) OR extract(day FROM p_month)<>1 OR p_month<month_now OR p_month>date '9999-12-01'))
     OR (materialize AND (p_month IS NULL OR p_version<>0)) THEN
    RAISE EXCEPTION 'Invalid budget period or version' USING ERRCODE='22023';
  END IF;

  SELECT * INTO plan FROM public.tb_budget_plans
    WHERE household_id=p_household AND month_start IS NOT DISTINCT FROM p_month FOR UPDATE;
  IF materialize AND FOUND THEN
    RETURN jsonb_build_object('id',plan.id,'version',plan.version::text,'status',plan.status,'created',false);
  END IF;
  IF coalesce(plan.version,0)<>p_version THEN
    RAISE EXCEPTION 'Budget version conflict' USING ERRCODE='40001';
  END IF;

  IF materialize THEN
    SELECT * INTO template FROM public.tb_budget_plans WHERE household_id=p_household AND month_start IS NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No budget template' USING ERRCODE='P0002'; END IF;
    p_config := jsonb_build_object('method',template.base_method,'base',template.base_income,
      'status','DRAFT','saving',CASE WHEN template.saving_kind IS NOT NULL THEN
        jsonb_build_object('kind',template.saving_kind,'value',template.saving_value) END,
      'allocations',coalesce((SELECT jsonb_agg(jsonb_build_object('category_id',category_id,'kind',kind,'value',value))
        FROM public.tb_budget_allocations WHERE plan_id=template.id),'[]'::jsonb));
    plan.template_version := template.version;
  END IF;

  plan.base_method := p_config->>'method';
  plan.status := p_config->>'status';
  plan.base_income := NULL;
  plan.saving_kind := NULL;
  plan.saving_value := NULL;
  plan.saving_amount := NULL;
  IF jsonb_typeof(p_config) IS DISTINCT FROM 'object'
    OR p_config - ARRAY['method','status','base','saving','allocations'] <> '{}'::jsonb
    OR jsonb_typeof(p_config->'allocations') IS DISTINCT FROM 'array'
    OR plan.base_method IS NULL OR plan.base_method NOT IN ('MANUAL','FREE')
    OR plan.status IS NULL OR (p_month IS NULL AND plan.status<>'TEMPLATE')
    OR (p_month IS NOT NULL AND plan.status NOT IN ('DRAFT','ACTIVE'))
    OR (plan.base_method='FREE' AND p_config->>'base' IS NOT NULL)
    OR (plan.base_method='MANUAL' AND p_config->>'base' IS NULL) THEN
    RAISE EXCEPTION 'Invalid budget configuration' USING ERRCODE='22023';
  END IF;
  IF plan.base_method='MANUAL' THEN
    plan.base_income := public.fn_budget_effective(NULL,'FIXED',(p_config->>'base')::numeric);
  END IF;
  IF p_config->>'saving' IS NOT NULL THEN
    item := p_config->'saving';
    IF jsonb_typeof(item)<>'object' OR item - ARRAY['kind','value'] <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Invalid savings goal' USING ERRCODE='22023';
    END IF;
    plan.saving_kind := item->>'kind';
    plan.saving_amount := public.fn_budget_effective(plan.base_income,plan.saving_kind,(item->>'value')::numeric);
    plan.saving_value := (item->>'value')::numeric;
  END IF;

  IF p_version=0 THEN
    INSERT INTO public.tb_budget_plans(household_id,month_start,status,base_method,base_income,
      saving_kind,saving_value,saving_amount,template_version)
    VALUES(p_household,p_month,plan.status,plan.base_method,plan.base_income,
      plan.saving_kind,plan.saving_value,plan.saving_amount,plan.template_version)
    ON CONFLICT (household_id,month_start) DO NOTHING RETURNING * INTO plan;
    IF NOT FOUND THEN
      IF NOT materialize THEN RAISE EXCEPTION 'Budget version conflict' USING ERRCODE='40001'; END IF;
      SELECT * INTO STRICT plan FROM public.tb_budget_plans WHERE household_id=p_household AND month_start=p_month;
      RETURN jsonb_build_object('id',plan.id,'version',plan.version::text,'status',plan.status,'created',false);
    END IF;
  ELSE
    UPDATE public.tb_budget_plans SET version=version+1,status=plan.status,base_method=plan.base_method,
      base_income=plan.base_income,saving_kind=plan.saving_kind,saving_value=plan.saving_value,saving_amount=plan.saving_amount
      WHERE id=plan.id AND version=p_version RETURNING * INTO STRICT plan;
  END IF;

  -- Existing names survive renames; new allocations must be active expense categories.
  FOR item IN SELECT value FROM jsonb_array_elements(p_config->'allocations') ORDER BY value->>'category_id' LOOP
    IF jsonb_typeof(item)<>'object' OR item - ARRAY['category_id','kind','value'] <> '{}'::jsonb THEN
      RAISE EXCEPTION 'Invalid allocation' USING ERRCODE='22023';
    END IF;
    SELECT c.id,c.name,c.parent_id,c.is_active,c.level INTO cat FROM public.tb_categories c
      WHERE c.id=(item->>'category_id')::uuid AND c.movement_type='EXPENSE'
        AND ((c.level='MACRO' AND c.parent_id IS NULL) OR (c.level='MICRO' AND c.parent_id IS NOT NULL))
      FOR SHARE;
    IF NOT FOUND OR NOT cat.is_active THEN RAISE EXCEPTION 'Ineligible category' USING ERRCODE='22023'; END IF;
    rule_kind := item->>'kind';
    rule_value := (item->>'value')::numeric;
    effective := public.fn_budget_effective(plan.base_income,rule_kind,rule_value);
    INSERT INTO public.tb_budget_allocations(plan_id,category_id,category_name,macro_id,macro_name,kind,value,amount)
      SELECT plan.id,cat.id,cat.name,cat.parent_id,parent.name,rule_kind,rule_value,effective
      FROM (SELECT 1) seed LEFT JOIN LATERAL (
        SELECT c.name FROM public.tb_categories c WHERE c.id=cat.parent_id AND c.is_active
          AND c.movement_type='EXPENSE' AND c.level='MACRO' AND c.parent_id IS NULL FOR SHARE
      ) parent ON true WHERE cat.parent_id IS NULL OR parent.name IS NOT NULL
      ON CONFLICT (plan_id,category_id) DO UPDATE SET kind=excluded.kind,value=excluded.value,amount=excluded.amount;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid parent category' USING ERRCODE='22023'; END IF;
  END LOOP;
  DELETE FROM public.tb_budget_allocations a WHERE a.plan_id=plan.id AND NOT EXISTS (
    SELECT FROM jsonb_array_elements(p_config->'allocations') x WHERE (x->>'category_id')::uuid=a.category_id);
  IF (SELECT count(*) FROM public.tb_budget_allocations WHERE plan_id=plan.id)<>jsonb_array_length(p_config->'allocations') THEN
    RAISE EXCEPTION 'Duplicate budget allocation' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(sum(a.amount),0) INTO allocated FROM public.tb_budget_allocations a
    WHERE a.plan_id=plan.id AND NOT EXISTS (SELECT FROM public.tb_budget_allocations b WHERE b.plan_id=a.plan_id AND b.category_id=a.macro_id);
  IF plan.status='ACTIVE' AND allocated+coalesce(plan.saving_amount,0)>plan.base_income THEN
    RAISE EXCEPTION 'Assigned amount and savings exceed expected income' USING ERRCODE='23514';
  END IF;
  RETURN jsonb_build_object('id',plan.id,'version',plan.version::text,'status',plan.status,'created',p_version=0);
END;
$$;


CREATE FUNCTION public.fn_budget_metrics(p_amount numeric,p_spent numeric)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'limit',p_amount::text,'spent',p_spent::text,'available',(p_amount-p_spent)::text,
    'used_percent',CASE WHEN p_amount>0 THEN round(p_spent*100/p_amount,2)::text END,
    'state',CASE WHEN p_amount IS NULL THEN 'UNBUDGETED'
                 WHEN p_spent IS NULL THEN NULL
                 WHEN p_spent>p_amount THEN 'EXCEEDED'
                 WHEN p_spent=p_amount THEN 'REACHED'
                 WHEN p_spent*100>=p_amount*80 THEN 'NEAR_LIMIT'
                 ELSE 'AVAILABLE' END)
$$;

CREATE FUNCTION public.fn_budget_read(p_household uuid,p_month date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  personal boolean := public.fn_budget_scope(p_household,false);
  plan public.tb_budget_plans%ROWTYPE;
  last_day date;
  actual jsonb;
  output jsonb;
BEGIN
  IF p_month IS NOT NULL AND (NOT isfinite(p_month) OR extract(day FROM p_month)<>1
     OR p_month NOT BETWEEN date '0001-01-01' AND date '9999-12-01') THEN
    RAISE EXCEPTION 'Invalid budget month' USING ERRCODE='22023';
  END IF;
  SELECT * INTO plan FROM public.tb_budget_plans WHERE household_id=p_household
    AND month_start IS NOT DISTINCT FROM p_month;
  IF p_month IS NULL AND NOT FOUND THEN RETURN NULL; END IF;
  last_day := (p_month + interval '1 month')::date - 1;
  IF p_month IS NULL THEN
    actual := '{"by_category":[]}'::jsonb;
  ELSIF personal THEN
    WITH movements AS MATERIALIZED (
      SELECT kind,category_id,category_name,parent_id,parent_name,amount
      FROM public.fn_personal_history_rows(NULL,NULL,p_month,last_day,NULL)
    ), groups AS (
      SELECT category_id,parent_id,max(category_name) AS category_name,max(parent_name) AS parent_name,
             sum(amount)::text AS amount FROM movements WHERE kind='expense' GROUP BY category_id,parent_id
    )
    SELECT jsonb_build_object('income',coalesce(sum(amount) FILTER (WHERE kind='income'),0)::text,
      'expense',coalesce(sum(amount) FILTER (WHERE kind='expense'),0)::text,
      'by_category',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM groups g),'[]'::jsonb))
      INTO actual FROM movements;
  ELSE
    actual := public.fn_household_dashboard_aggregate(p_household,p_month,last_day);
  END IF;

  WITH rules AS MATERIALIZED (
    SELECT * FROM public.tb_budget_allocations WHERE plan_id=plan.id
  ), attributed AS MATERIALIZED (
    SELECT g.category_id,CASE WHEN personal THEN g.parent_id ELSE c.parent_id END AS parent_id,
      coalesce(g.category_name,c.name) AS label,g.parent_name,g.amount
    FROM jsonb_to_recordset(actual->'by_category') AS g(
      category_id uuid,category_name text,parent_id uuid,parent_name text,amount numeric)
    LEFT JOIN public.tb_categories c ON c.id=g.category_id
  ), contributions AS (
    SELECT category_id AS id,sum(amount) AS spent FROM attributed GROUP BY category_id
    UNION ALL
    SELECT parent_id,sum(amount) FROM attributed WHERE parent_id IS NOT NULL GROUP BY parent_id
  ), consumption AS (
    -- Direct macro expenses and child expenses share a single parent limit.
    SELECT id,sum(spent) AS spent FROM contributions GROUP BY id
  ), totals AS (
    SELECT coalesce((SELECT sum(amount) FROM rules r WHERE NOT EXISTS
      (SELECT FROM rules parent WHERE parent.category_id=r.macro_id)),0) AS assigned,
      coalesce((SELECT sum(a.amount) FROM attributed a WHERE EXISTS (
        SELECT FROM rules r WHERE r.category_id IN (a.category_id,a.parent_id))),0) AS covered,
      coalesce((SELECT sum(amount) FROM attributed WHERE category_id IS NULL),0) AS uncategorized
  ), detail_ids AS (
    SELECT category_id AS id FROM rules
    UNION SELECT macro_id FROM rules WHERE macro_id IS NOT NULL
    UNION SELECT category_id FROM attributed WHERE category_id IS NOT NULL
    UNION SELECT parent_id FROM attributed WHERE parent_id IS NOT NULL
    UNION SELECT c.id FROM public.tb_categories c LEFT JOIN public.tb_categories parent ON parent.id=c.parent_id
      WHERE c.movement_type='EXPENSE' AND c.is_active AND (c.level='MACRO' OR
        (c.level='MICRO' AND parent.is_active AND parent.level='MACRO' AND parent.movement_type='EXPENSE'))
  ), children AS (
    SELECT macro_id,sum(amount) AS subtotal FROM rules WHERE macro_id IS NOT NULL GROUP BY macro_id
  ), detail AS (
    SELECT d.id,coalesce(r.category_name,child.macro_name,ancestor.parent_name,m.label,c.name) AS label,
      coalesce(r.macro_id,m.parent_id,c.parent_id) AS parent_id, c.is_active AS active,
      r.kind,r.value,r.amount,children.subtotal,
      CASE WHEN p_month IS NOT NULL THEN coalesce(s.spent,0) END AS spent
    FROM detail_ids d LEFT JOIN rules r ON r.category_id=d.id
    LEFT JOIN public.tb_categories c ON c.id=d.id
    LEFT JOIN consumption s ON s.id=d.id
    LEFT JOIN children ON children.macro_id=d.id
    LEFT JOIN LATERAL (SELECT macro_name FROM rules WHERE macro_id=d.id ORDER BY category_id LIMIT 1) child ON true
    LEFT JOIN LATERAL (SELECT parent_name FROM attributed WHERE parent_id=d.id ORDER BY category_id LIMIT 1) ancestor ON true
    LEFT JOIN LATERAL (SELECT label,parent_id FROM attributed WHERE category_id=d.id ORDER BY parent_id LIMIT 1) m ON true
  )
  SELECT jsonb_build_object(
    'household_id',p_household,'scope',CASE WHEN personal THEN 'PERSONAL' ELSE 'COLLECTIVE' END,
    'month',p_month,'status',coalesce(plan.status,'NONE'),'version',coalesce(plan.version,0)::text,
    'template_version',plan.template_version::text,'method',plan.base_method,'expected_income',plan.base_income::text,
    'actual_income',actual->>'income','saving_kind',plan.saving_kind,'saving_value',plan.saving_value::text,
    'planned_saving',plan.saving_amount::text,'assigned',t.assigned::text,
    'unassigned',(plan.base_income-t.assigned-coalesce(plan.saving_amount,0))::text,
    'actual_expense',actual->>'expense','covered',CASE WHEN p_month IS NOT NULL THEN t.covered::text END,
    'uncovered',((actual->>'expense')::numeric-t.covered)::text,
    'uncategorized',CASE WHEN p_month IS NOT NULL THEN t.uncategorized::text END,
    'global',public.fn_budget_metrics(CASE WHEN EXISTS(SELECT FROM rules) THEN t.assigned END,
      CASE WHEN p_month IS NOT NULL THEN t.covered END),
    'categories',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',d.id,'name',d.label,'parent_id',d.parent_id,'level',CASE WHEN d.parent_id IS NULL THEN 'MACRO' ELSE 'MICRO' END,
      'active',d.active,'kind',d.kind,'value',d.value::text,'micro_assigned',d.subtotal::text,
      'inconsistent',coalesce(d.subtotal>d.amount,false))
      || public.fn_budget_metrics(d.amount,d.spent) ORDER BY d.label,d.id) FROM detail d),'[]'::jsonb)
  ) INTO output FROM totals t;
  RETURN output;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_budget_scope(uuid,boolean),public.fn_budget_effective(numeric,text,numeric),
  public.fn_budget_metrics(numeric,numeric),public.fn_budget_save(uuid,date,bigint,jsonb),
  public.fn_budget_read(uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fn_budget_read(uuid,date),public.fn_budget_save(uuid,date,bigint,jsonb) TO authenticated;
COMMIT;

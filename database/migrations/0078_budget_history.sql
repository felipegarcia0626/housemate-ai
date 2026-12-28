-- P3: one snapshot, Bogotá calendar. No financial writes.
CREATE FUNCTION public.fn_budget_history(p_household uuid,p_month date,p_window integer,p_excluded uuid[] DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 personal boolean := public.fn_budget_scope(p_household,true);
 cutoff date := least(p_month,date_trunc('month',statement_timestamp() AT TIME ZONE 'America/Bogota')::date);
 start_at date;
 result jsonb;
BEGIN
 IF p_month IS NULL OR p_month NOT BETWEEN date '0003-01-01' AND date '9999-12-01'
 OR extract(day FROM p_month)<>1 OR p_window IS NULL OR p_window NOT IN (3,6,12)
 OR p_excluded IS NULL OR array_position(p_excluded,NULL) IS NOT NULL THEN
   RAISE EXCEPTION 'Invalid reference' USING ERRCODE='22023';
 END IF;
 start_at := (cutoff-make_interval(months=>p_window))::date;
 WITH movements AS MATERIALIZED (
   SELECT kind,id,movement_date AS d,amount,category_id,parent_id,category_name AS label
   FROM public.fn_personal_history_rows(NULL,NULL,NULL,cutoff-1,NULL) WHERE personal
   UNION ALL
   SELECT 'income',i.id,i.income_date,i.amount,NULL,NULL,NULL
   FROM public.tb_incomes i WHERE NOT personal AND i.household_id=p_household AND i.income_date<cutoff
   UNION ALL
   SELECT 'expense',e.id,e.expense_date,e.total_amount,e.category_id,c.parent_id,c.name
   FROM public.tb_expenses e LEFT JOIN public.tb_categories c ON c.id=e.category_id
   WHERE NOT personal AND e.household_id=p_household AND e.status='CONFIRMED' AND e.expense_date<cutoff
 ), bounds AS (
   SELECT date_trunc('month',min(d))::date AS first_month FROM movements
 ), months AS (
   SELECT m::date AS mon FROM bounds CROSS JOIN generate_series(
      greatest(first_month,start_at)::timestamp,cutoff::timestamp-interval '1 month',interval '1 month') m
   WHERE first_month IS NOT NULL
 ), recent AS MATERIALIZED (
   SELECT *, date_trunc('month',d)::date AS mon FROM movements
   WHERE d >= start_at-make_interval(months=>p_window)
 ), monthly AS (
   SELECT months.mon,
     coalesce(sum(amount) FILTER(WHERE kind='income' AND NOT(id=ANY(p_excluded))),0) AS income,
     coalesce(sum(amount) FILTER(WHERE kind='expense'),0) AS expense
   FROM months LEFT JOIN recent USING(mon) GROUP BY months.mon
 ), stats AS (
   SELECT count(*) AS n,sum(expense) AS total,avg(income) AS mean,
     array_agg(income ORDER BY income) AS ordered FROM monthly
 ), grouped AS (
   SELECT item.id, sum(amount) FILTER(WHERE mon>=start_at) AS spent,
     coalesce(sum(amount) FILTER(WHERE mon<start_at),0) AS prev,
     count(DISTINCT mon) FILTER(WHERE mon>=start_at AND amount>0) AS freq
   FROM recent CROSS JOIN LATERAL (SELECT category_id AS id UNION SELECT parent_id) item
   WHERE kind='expense' AND item.id IS NOT NULL GROUP BY item.id
 ), metrics AS (
   SELECT c.id,c.name,c.parent_id,round(g.spent/n,2)::text AS average,g.freq,
     round(100*g.spent/nullif(total,0),2) AS share,
     round(100*g.spent/nullif(parent.spent,0),2) AS weight,
     CASE WHEN first_month<=start_at-make_interval(months=>p_window)
       THEN round(100*(g.spent-g.prev)/nullif(g.prev,0),2) END AS variation
   FROM grouped g JOIN public.tb_categories c ON c.id=g.id
   LEFT JOIN grouped parent ON parent.id=c.parent_id
   CROSS JOIN stats CROSS JOIN bounds
   WHERE c.is_active AND round(g.spent/n,2)>0 AND c.movement_type='EXPENSE' AND (c.parent_id IS NULL OR EXISTS (
     SELECT 1 FROM public.tb_categories a WHERE a.id=c.parent_id AND a.is_active AND a.movement_type='EXPENSE' AND a.level='MACRO'))
 ), ranked AS (
   SELECT *,row_number() OVER(PARTITION BY parent_id IS NULL ORDER BY average::numeric DESC,id) AS pos
   FROM metrics WHERE parent_id IS NULL OR weight>=10 OR freq>=2 OR abs(variation)>=30
 )
 SELECT jsonb_build_object('start',start_at,'end',cutoff-1,'count',n,
 'months',coalesce((SELECT jsonb_agg(jsonb_build_object('month',mon,'income',income::text,'expense',expense::text) ORDER BY mon) FROM monthly),'[]'),
 'mean',CASE WHEN n>=3 THEN round(mean,2)::text END,
 'median',CASE WHEN n>=3 THEN round((ordered[(n+1)/2]+ordered[(n+2)/2])/2,2)::text END,
 'p25',CASE WHEN n>=6 THEN ordered[(n+3)/4]::text END,
 'incomes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'date',d,'amount',amount::text,'name',label) ORDER BY d,id)
   FROM recent WHERE kind='income' AND mon>=start_at),'[]'),
 'limits',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY pos,id) FROM ranked r WHERE parent_id IS NULL OR pos<=5),'[]'))
 INTO result FROM stats;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fn_budget_history(uuid,date,integer,uuid[]) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.fn_budget_history(uuid,date,integer,uuid[]) TO authenticated;

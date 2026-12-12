"use strict";

const household = "c231cdd1-9ee3-4291-9c12-9e7923532cba";
const tables = [
  "tb_households", "tb_household_members", "tb_users", "tb_expenses",
  "tb_expense_items", "tb_expense_distributions", "tb_incomes", "tb_categories",
  "tb_receipts", "tb_pending_proposals", "tb_processed_whatsapp_events",
  "tb_agent_category_drafts", "tb_household_creation_idempotency", "tb_household_invitations",
  "tb_household_owner_transfer_operations", "tb_whatsapp_user_contexts",
  "tb_sharing_rules", "tb_sharing_rule_members", "tb_notifications"
];

const catalog = `
WITH selected AS (
 SELECT c.* FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname=ANY($1::text[])
)
SELECT c.relname AS name,c.relkind AS kind,c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
 ARRAY(SELECT acl::text FROM unnest(c.relacl) acl) AS explicit_acl,
 has_table_privilege(c.oid,'SELECT') AS can_read,
 has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER') AS can_write_or_trigger,
 (SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
     'nullable',NOT a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'acl',a.attacl,
     'base_type',a.atttypid IN (16,20,21,23,25,1043,1082,1114,1184,1700,2950) OR t.typtype='e',
     'rls_active',row_security_active(c.oid)) ORDER BY a.attnum)
  FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
  LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT jsonb_agg(jsonb_build_object('name',con.conname,'type',con.contype,'source',con.conrelid::regclass::text,
    'target',CASE WHEN con.confrelid<>0 THEN con.confrelid::regclass::text END,'validated',con.convalidated,
    'deferrable',con.condeferrable,'initially_deferred',con.condeferred,
    'definition',pg_get_constraintdef(con.oid)) ORDER BY con.conrelid,con.conname)
  FROM pg_catalog.pg_constraint con WHERE con.conrelid=c.oid OR (con.contype='f' AND con.confrelid=c.oid)) AS constraints,
 (SELECT jsonb_agg(jsonb_build_object('definition',pg_get_indexdef(i.indexrelid),'valid',i.indisvalid,'ready',i.indisready) ORDER BY i.indexrelid)
  FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid) AS indexes,
 (SELECT jsonb_agg(jsonb_build_object('definition',pg_get_triggerdef(g.oid),'enabled',g.tgenabled,
     'routine',g.tgfoid::regprocedure::text,'security_definer',p.prosecdef,'config',p.proconfig,
     'owner',pg_get_userbyid(p.proowner),'execute',has_function_privilege(p.oid,'EXECUTE')) ORDER BY g.tgname)
  FROM pg_catalog.pg_trigger g JOIN pg_catalog.pg_proc p ON p.oid=g.tgfoid WHERE g.tgrelid=c.oid AND NOT g.tgisinternal) AS triggers,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.policyname) FROM pg_catalog.pg_policies p
  WHERE p.schemaname='public' AND p.tablename=c.relname) AS policies,
 (SELECT jsonb_agg(jsonb_build_object('publication',p.pubname,'insert',p.pubinsert,'update',p.pubupdate,
     'delete',p.pubdelete,'truncate',p.pubtruncate,'columns',m.attnames,'filter',m.rowfilter))
  FROM pg_catalog.pg_publication_tables m JOIN pg_catalog.pg_publication p USING(pubname)
  WHERE c.relname='tb_notifications' AND m.schemaname='public' AND m.tablename=c.relname AND p.pubname='supabase_realtime') AS realtime
FROM selected c ORDER BY c.relname`;

// Fixed statements only. The key is bound in every business query. Report sums
// as exact decimal text and suppress singleton groups.
const scope = `WITH RECURSIVE
m AS (SELECT id,user_id,status,role FROM public.tb_household_members WHERE household_id=$1::uuid),
u AS (SELECT DISTINCT user_id FROM m),
e AS (SELECT id,created_by,paid_by,category_id,status,currency,total_amount FROM public.tb_expenses WHERE household_id=$1::uuid),
i AS (SELECT id,created_by,member_id,category_id,amount FROM public.tb_incomes WHERE household_id=$1::uuid),
items AS (SELECT x.expense_id,x.category_id,x.total_amount,x.quantity,x.unit_price FROM public.tb_expense_items x JOIN e ON e.id=x.expense_id),
d AS (SELECT x.expense_id,x.household_member_id,x.amount,x.percentage FROM public.tb_expense_distributions x JOIN e ON e.id=x.expense_id)`;

const queries = [
  ["6.1_household", "tb_households:id,name,created_at", `
    SELECT count(*) AS total,count(*) FILTER(WHERE name COLLATE pg_catalog."C"='Personal') AS name_matches,
      CASE WHEN count(*)=1 THEN to_char(min(created_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS created_at_utc,
      CASE WHEN count(*)=1 THEN (min(created_at) AT TIME ZONE 'America/Bogota')::date::text END AS created_date_bogota,
      count(*) FILTER(WHERE (created_at AT TIME ZONE 'America/Bogota')::date=DATE '2026-10-16') AS bogota_date_matches,
      count(*) FILTER(WHERE (created_at AT TIME ZONE 'UTC')::date=DATE '2026-10-16') AS utc_date_matches
    FROM public.tb_households WHERE id=$1::uuid`],
  ["6.2_members_profiles", "tb_household_members:id,household_id,user_id,status,role;tb_users:id,auth_user_id,external_identifier", scope + `
    SELECT (SELECT count(*) FROM m) AS memberships,
      (SELECT jsonb_agg(s) FROM (SELECT CASE WHEN status IN ('ACTIVE','LEFT','REMOVED') THEN status::text ELSE 'OTHER' END AS state,
       CASE WHEN role IN ('OWNER','MEMBER') THEN role::text ELSE 'OTHER' END AS member_role,count(*)::text AS total FROM m GROUP BY 1,2) s) AS composition,
      (SELECT count(*)-count(DISTINCT user_id) FROM m) AS repeated_membership_users,
      (SELECT count(*) FROM m WHERE role='OWNER' AND status='ACTIVE') AS active_owners,
      (SELECT count(*) FROM u) AS required_profiles,count(p.id) AS existing_profiles,
      count(*) FILTER(WHERE p.id IS NULL) AS missing_profiles,
      count(p.auth_user_id) AS auth_present,
      count(p.external_identifier) AS external_present,count(p.id)-count(p.external_identifier) AS external_null,
      count(p.external_identifier)-count(DISTINCT p.external_identifier) AS selected_external_duplicates,
      count(p.auth_user_id)-count(DISTINCT p.auth_user_id) AS selected_auth_duplicates,
      (SELECT count(*) FROM public.tb_household_members other JOIN u ON u.user_id=other.user_id
       WHERE other.household_id<>$1::uuid) AS excluded_memberships
    FROM u LEFT JOIN public.tb_users p ON p.id=u.user_id`],
  ["6.2_auth", "tb_household_members:id,household_id,user_id,status,role;tb_users:id,auth_user_id;auth.users:id", scope + `
    SELECT count(*) FILTER(WHERE p.auth_user_id IS NOT NULL AND a.id IS NULL) AS auth_missing,
      count(a.id) AS auth_valid
    FROM u JOIN public.tb_users p ON p.id=u.user_id LEFT JOIN auth.users a ON a.id=p.auth_user_id`],
  ["6.3_expenses", "tb_expenses:id,household_id,created_by,paid_by,category_id,status,currency,total_amount;tb_household_members:id,household_id,user_id,status,role;tb_categories:id;tb_expense_items:expense_id", scope + `
    SELECT count(*)::text AS total,
      count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM m WHERE m.id=e.created_by)
                           OR NOT EXISTS(SELECT 1 FROM m WHERE m.id=e.paid_by))::text AS invalid_members,
      count(*) FILTER(WHERE e.category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tb_categories c WHERE c.id=e.category_id))::text AS invalid_categories,
      count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.tb_expense_items x WHERE x.expense_id=e.id))::text AS with_items,
      (SELECT jsonb_agg(s) FROM (SELECT CASE WHEN status IN ('CONFIRMED','PENDING','CANCELLED') THEN status::text ELSE 'OTHER' END AS state,
       CASE WHEN currency='COP' THEN 'COP' ELSE 'OTHER' END AS currency,count(*)::text AS total,
       CASE WHEN count(*)>1 AND currency='COP' THEN sum(total_amount)::text END AS sum
       FROM e GROUP BY 1,2,currency) s) AS groups
    FROM e`],
  ["6.4_items", "tb_expenses:id,household_id,total_amount;tb_expense_items:expense_id,category_id,total_amount,quantity,unit_price;tb_categories:id", scope + `
    SELECT count(*) AS total,CASE WHEN count(*)>1 THEN sum(total_amount)::text END AS sum,
      count(*) FILTER(WHERE category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tb_categories c WHERE c.id=items.category_id)) AS invalid_categories,
      count(*) FILTER(WHERE quantity IS NOT NULL AND unit_price IS NOT NULL AND round(quantity*unit_price,2)<>total_amount) AS quantity_price_disagreements,
      (SELECT min(n) FROM (SELECT count(*) AS n FROM items GROUP BY expense_id) s) AS min_items,
      (SELECT max(n) FROM (SELECT count(*) AS n FROM items GROUP BY expense_id) s) AS max_items,
      (SELECT count(*) FROM e WHERE (SELECT sum(total_amount) FROM items WHERE expense_id=e.id)>e.total_amount) AS excessive_item_totals
    FROM items`],
  ["6.5_distributions", "tb_expenses:id,household_id,status,currency,total_amount;tb_expense_distributions:expense_id,household_member_id,amount,percentage;tb_household_members:id,household_id,user_id,status,role", scope + `
    SELECT count(*) AS total,count(*) FILTER(WHERE m.id IS NULL) AS outside_or_missing,
      count(*) FILTER(WHERE m.id IS NULL AND EXISTS(SELECT 1 FROM public.tb_household_members x WHERE x.id=d.household_member_id)) AS outside_household,
      count(*) FILTER(WHERE m.id IS NULL AND NOT EXISTS(SELECT 1 FROM public.tb_household_members x WHERE x.id=d.household_member_id)) AS missing_member,
      count(*) FILTER(WHERE percentage<0 OR percentage>100) AS invalid_percentages,
      (SELECT count(*) FROM e WHERE status='CONFIRMED' AND coalesce((SELECT sum(amount) FROM d WHERE expense_id=e.id),0)<>total_amount) AS confirmed_amount_mismatches,
      (SELECT count(*) FROM e WHERE status='CONFIRMED' AND coalesce((SELECT sum(percentage) FROM d WHERE expense_id=e.id),0)<>100) AS confirmed_percentage_mismatches,
      (SELECT jsonb_agg(s) FROM (SELECT CASE WHEN e.status IN ('CONFIRMED','PENDING','CANCELLED') THEN e.status::text ELSE 'OTHER' END AS state,
       CASE WHEN e.currency='COP' THEN 'COP' ELSE 'OTHER' END AS currency,count(*)::text AS total,
       CASE WHEN count(*)>1 AND e.currency='COP' THEN sum(d.amount)::text END AS sum
       FROM d JOIN e ON e.id=d.expense_id GROUP BY 1,2,e.currency) s) AS groups
    FROM d LEFT JOIN m ON m.id=d.household_member_id`],
  ["6.6_incomes", "tb_incomes:id,household_id,created_by,member_id,category_id,amount;tb_household_members:id,household_id,user_id,status,role;tb_categories:id", scope + `
    SELECT count(*) AS total,CASE WHEN count(*)>1 THEN sum(amount)::text END AS sum_without_currency,
      count(*) FILTER(WHERE NOT EXISTS(SELECT 1 FROM m WHERE m.id=i.created_by)
                           OR NOT EXISTS(SELECT 1 FROM m WHERE m.id=i.member_id)) AS invalid_members,
      count(*) FILTER(WHERE category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.tb_categories c WHERE c.id=i.category_id)) AS invalid_categories
    FROM i`],
  ["6.7_categories", "tb_expenses:id,household_id,category_id;tb_expense_items:expense_id,category_id;tb_incomes:id,household_id,category_id;tb_categories:id,parent_id,level,movement_type", scope + `,
    roots AS (SELECT category_id AS id FROM e UNION SELECT category_id FROM items UNION SELECT category_id FROM i),
    walk(id,path,cycle) AS (
      SELECT id,ARRAY[id],false FROM roots WHERE id IS NOT NULL UNION ALL
      SELECT c.parent_id,w.path||c.parent_id,c.parent_id=ANY(w.path)
      FROM walk w JOIN public.tb_categories c ON c.id=w.id WHERE c.parent_id IS NOT NULL AND NOT w.cycle
    )
    SELECT (SELECT count(*) FROM roots WHERE id IS NOT NULL) AS direct,count(DISTINCT w.id) AS closure,
      count(DISTINCT w.id) FILTER(WHERE c.id IS NULL) AS missing,
      count(DISTINCT w.id) FILTER(WHERE w.cycle) AS cycle_nodes,
      count(DISTINCT c.id) FILTER(WHERE (c.parent_id IS NOT NULL AND p.id IS NULL)
        OR (c.level='MICRO' AND (p.level IS DISTINCT FROM 'MACRO' OR p.movement_type IS DISTINCT FROM c.movement_type))) AS invalid_parent
    FROM walk w LEFT JOIN public.tb_categories c ON c.id=w.id LEFT JOIN public.tb_categories p ON p.id=c.parent_id`],
  ["6.8_receipts", "tb_receipts:household_id,expense_id,processing_status;tb_expenses:id,household_id", `
    SELECT count(*) AS total,count(*) FILTER(WHERE e.id IS NOT NULL) AS linked,
      count(*) FILTER(WHERE r.expense_id IS NOT NULL AND e.id IS NULL) AS orphan_or_cross_household,
      count(*) FILTER(WHERE r.processing_status='PENDING') AS pending,
      count(*) FILTER(WHERE r.processing_status='PROCESSED') AS processed,
      count(*) FILTER(WHERE r.processing_status='FAILED') AS failed
    FROM public.tb_receipts r LEFT JOIN public.tb_expenses e ON e.id=r.expense_id AND e.household_id=$1::uuid
    WHERE r.household_id=$1::uuid`],
  ["6.9_proposals", "tb_pending_proposals:household_id,expense_id,income_id,status,created_at;tb_expenses:id,household_id;tb_incomes:id,household_id", `
    SELECT CASE WHEN p.status IN ('AWAITING_CONFIRMATION','COMPLETED','REJECTED') THEN p.status::text ELSE 'OTHER' END AS state,
      CASE WHEN p.created_at>=transaction_timestamp()-interval '30 days' THEN 'under_30_days' ELSE '30_days_or_older' END AS age,
      count(*) AS total,count(e.id) AS linked_expenses,count(i.id) AS linked_incomes,
      count(*) FILTER(WHERE (p.expense_id IS NOT NULL AND e.id IS NULL) OR (p.income_id IS NOT NULL AND i.id IS NULL)) AS invalid_links
    FROM public.tb_pending_proposals p
    LEFT JOIN public.tb_expenses e ON e.id=p.expense_id AND e.household_id=$1::uuid
    LEFT JOIN public.tb_incomes i ON i.id=p.income_id AND i.household_id=$1::uuid
    WHERE p.household_id=$1::uuid GROUP BY 1,2`],
  ["6.9_contexts", "tb_whatsapp_user_contexts:selected_household_id,processing_lease_id,processing_expires_at", `
    SELECT count(*) AS total,
      count(*) FILTER(WHERE processing_lease_id IS NOT NULL AND processing_expires_at>transaction_timestamp()) AS active_leases,
      count(*) FILTER(WHERE processing_lease_id IS NOT NULL AND processing_expires_at<=transaction_timestamp()) AS expired_leases,
      count(*) FILTER(WHERE processing_lease_id IS NOT NULL AND processing_expires_at IS NULL) AS lease_missing_expiry
    FROM public.tb_whatsapp_user_contexts WHERE selected_household_id=$1::uuid`],
  ["6.10_sharing", "tb_sharing_rules:id,household_id;tb_sharing_rule_members:sharing_rule_id,household_member_id,percentage;tb_household_members:id,household_id", `
    WITH rules AS (SELECT id FROM public.tb_sharing_rules WHERE household_id=$1::uuid),
    checks AS (SELECT r.id,count(x.sharing_rule_id) AS members,coalesce(sum(x.percentage),0) AS percentages,
      count(*) FILTER(WHERE x.sharing_rule_id IS NOT NULL AND m.id IS NULL) AS invalid
      FROM rules r LEFT JOIN public.tb_sharing_rule_members x ON x.sharing_rule_id=r.id
      LEFT JOIN public.tb_household_members m ON m.id=x.household_member_id AND m.household_id=$1::uuid GROUP BY r.id)
    SELECT count(*) AS total,coalesce(sum(members),0)::text AS members,
      count(*) FILTER(WHERE percentages<>100) AS inconsistent_rules,coalesce(sum(invalid),0)::text AS invalid_members FROM checks`]
];

// Literal identifiers from this whitelist only. Tables without a status column
// get a scoped count. Draft/invitation statuses are output only as fixed labels.
for (const [table, statuses] of [
  ["tb_agent_category_drafts", ["AWAITING_CATEGORY", "AWAITING_OPERATION", "AWAITING_DETAILS"]],
  ["tb_household_invitations", ["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"]],
  ["tb_household_creation_idempotency", []],
  ["tb_household_owner_transfer_operations", []],
  ["tb_notifications", []]
]) {
  const label = statuses.length ? "CASE WHEN status IN (" + statuses.map((s) => "'" + s + "'").join(",") + ") THEN status::text ELSE 'OTHER' END AS state," : "";
  queries.push([table, table + ":household_id" + (statuses.length ? ",status" : ""),
    "SELECT " + label + " count(*) AS total FROM public." + table + " WHERE household_id=$1::uuid" + (statuses.length ? " GROUP BY 1" : "")]);
}

module.exports = { household, tables, catalog, queries };

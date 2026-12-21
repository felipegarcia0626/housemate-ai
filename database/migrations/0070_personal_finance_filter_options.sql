BEGIN;

CREATE FUNCTION public.fn_personal_finance_filter_options()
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
      SELECT DISTINCT category_id, parent_id
      FROM public.fn_personal_finance_rows()
      WHERE category_id IS NOT NULL
    ),
    categories AS (
      SELECT c.id, c.name, c.parent_id, c.movement_type, c.level, c.is_active
      FROM public.tb_categories c
      LEFT JOIN public.tb_categories parent ON parent.id = c.parent_id
      WHERE EXISTS (SELECT FROM households)
        AND c.level IN ('MACRO', 'MICRO')
        AND (
          (c.is_active AND (c.parent_id IS NULL OR parent.is_active))
          OR EXISTS (SELECT FROM historical h WHERE c.id IN (h.category_id, h.parent_id))
        )
    )
    SELECT jsonb_build_object(
      'households', coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.name,h.id) FROM households h), '[]'::jsonb),
      'categories', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.movement_type,c.level,c.name,c.id) FROM categories c), '[]'::jsonb),
      'uncategorized', EXISTS (SELECT FROM households)
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_personal_finance_filter_options() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_personal_finance_filter_options() TO authenticated;

COMMIT;

BEGIN;

ALTER TABLE public.tb_households
  ADD COLUMN individual_owner_user_id uuid UNIQUE REFERENCES public.tb_users(id);

CREATE FUNCTION public.fn_guard_individual_household()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.individual_owner_user_id IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Individual household is permanent' USING ERRCODE = '42501';
    END IF;
    IF NEW.individual_owner_user_id IS DISTINCT FROM OLD.individual_owner_user_id
       OR NEW.name IS DISTINCT FROM OLD.name OR NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Individual household is permanent' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_individual_household
BEFORE UPDATE OR DELETE ON public.tb_households
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_individual_household();

CREATE FUNCTION public.fn_guard_individual_membership()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  owner_id uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT individual_owner_user_id INTO owner_id FROM public.tb_households
    WHERE id = OLD.household_id FOR SHARE;
    IF owner_id IS NOT NULL THEN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Individual membership is permanent' USING ERRCODE = '42501';
      END IF;
      IF NEW.id IS DISTINCT FROM OLD.id OR NEW.household_id IS DISTINCT FROM OLD.household_id
         OR NEW.user_id IS DISTINCT FROM owner_id OR NEW.status <> 'ACTIVE' OR NEW.role <> 'OWNER' THEN
        RAISE EXCEPTION 'Individual membership is permanent' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF TG_OP = 'INSERT' OR NEW.household_id IS DISTINCT FROM OLD.household_id THEN
    SELECT individual_owner_user_id INTO owner_id FROM public.tb_households
    WHERE id = NEW.household_id FOR SHARE;
    IF owner_id IS NOT NULL AND (NEW.user_id IS DISTINCT FROM owner_id OR NEW.status <> 'ACTIVE' OR NEW.role <> 'OWNER') THEN
      RAISE EXCEPTION 'Individual household cannot accept members' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_individual_membership
BEFORE INSERT OR UPDATE OR DELETE ON public.tb_household_members
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_individual_membership();

CREATE FUNCTION public.fn_guard_individual_invitation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public.tb_households WHERE id = NEW.household_id FOR SHARE;
  IF EXISTS (SELECT FROM public.tb_households WHERE id = NEW.household_id AND individual_owner_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Individual household cannot accept invitations' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_individual_invitation
BEFORE INSERT OR UPDATE ON public.tb_household_invitations
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_individual_invitation();

CREATE FUNCTION public.fn_adopt_individual_household(p_user_id uuid, p_household_id uuid)
RETURNS uuid LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE existing_owner uuid;
BEGIN
  PERFORM 1 FROM public.tb_users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown individual owner' USING ERRCODE = '22023'; END IF;
  SELECT individual_owner_user_id INTO existing_owner FROM public.tb_households WHERE id = p_household_id FOR UPDATE;
  IF NOT FOUND OR (existing_owner IS NOT NULL AND existing_owner <> p_user_id)
     OR (SELECT count(*) FROM public.tb_household_members WHERE household_id = p_household_id) <> 1
     OR NOT EXISTS (SELECT FROM public.tb_household_members WHERE household_id = p_household_id
                    AND user_id = p_user_id AND role = 'OWNER' AND status = 'ACTIVE')
     OR EXISTS (SELECT FROM public.tb_household_invitations WHERE household_id = p_household_id) THEN
    RAISE EXCEPTION 'Ambiguous individual household adoption' USING ERRCODE = '22023';
  END IF;
  UPDATE public.tb_households SET individual_owner_user_id = p_user_id, name = 'Mis finanzas'
  WHERE id = p_household_id;
  RETURN p_household_id;
END;
$$;

CREATE FUNCTION public.fn_ensure_individual_household()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE app_user uuid; household uuid; display text;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT left(split_part(email, '@', 1), 120) INTO display
  FROM auth.users WHERE id = auth.uid() AND email_confirmed_at IS NOT NULL AND nullif(btrim(email), '') IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.tb_users(display_name, external_identifier, auth_user_id)
  VALUES (coalesce(nullif(display, ''), 'Usuario'), 'supabase:' || auth.uid()::text, auth.uid())
  ON CONFLICT (auth_user_id) DO NOTHING;
  SELECT id, display_name INTO app_user, display FROM public.tb_users WHERE auth_user_id = auth.uid() FOR UPDATE;
  SELECT id INTO household FROM public.tb_households WHERE individual_owner_user_id = app_user;
  IF FOUND THEN RETURN household; END IF;
  INSERT INTO public.tb_households(name, individual_owner_user_id) VALUES ('Mis finanzas', app_user) RETURNING id INTO household;
  INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
  VALUES (household,app_user,display,'OWNER','ACTIVE');
  RETURN household;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_guard_individual_household(), public.fn_guard_individual_membership(),
  public.fn_guard_individual_invitation(), public.fn_adopt_individual_household(uuid,uuid),
  public.fn_ensure_individual_household() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_ensure_individual_household() TO authenticated;

COMMIT;

BEGIN;

ALTER POLICY tb_notifications_update_read_at_own
  ON public.tb_notifications
  USING (recipient_user_id = (SELECT public.fn_notifications_current_user_id()))
  WITH CHECK (recipient_user_id = (SELECT public.fn_notifications_current_user_id()));

-- The creator's schema defaults apply again whenever the table is created.
REVOKE TRUNCATE ON TABLE public.tb_notifications FROM PUBLIC, anon, authenticated;

COMMIT;

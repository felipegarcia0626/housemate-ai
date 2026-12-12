BEGIN;

DO $version_contract$
DECLARE
  household_id CONSTANT uuid := '63000000-0063-4000-8000-000000000010';
  user_one_id CONSTANT uuid := '63000000-0063-4000-8000-000000000011';
  user_two_id CONSTANT uuid := '63000000-0063-4000-8000-000000000012';
  omitted_version_proposal_id CONSTANT uuid := '63000000-0063-4000-8000-000000000021';
  explicit_version_proposal_id CONSTANT uuid := '63000000-0063-4000-8000-000000000022';
  invalid_version_proposal_id CONSTANT uuid := '63000000-0063-4000-8000-000000000023';
  default_version_proposal_id CONSTANT uuid := '63000000-0063-4000-8000-000000000024';
  observed_version bigint;
  observed_status public.pending_proposal_status;
  observed_payload jsonb;
  invalid_version bigint;
  observed_state text;
BEGIN
  INSERT INTO public.tb_households(id, name)
  VALUES (household_id, '0063 monotonic version fixture');

  INSERT INTO public.tb_users(id, display_name, external_identifier)
  VALUES
    (user_one_id, '0063 nullable identifier one', NULL),
    (user_two_id, '0063 nullable identifier two', NULL);

  IF (SELECT count(*) FROM public.tb_users WHERE id IN (user_one_id, user_two_id)) <> 2
     OR EXISTS (
       SELECT 1
         FROM public.tb_users
        WHERE id IN (user_one_id, user_two_id)
          AND external_identifier IS NOT NULL
     ) THEN
    RAISE EXCEPTION '0050 nullable external_identifier contract failed';
  END IF;

  INSERT INTO public.tb_pending_proposals(
    id, household_id, conversation_key, operation_type, payload, status
  ) VALUES (
    omitted_version_proposal_id,
    household_id,
    '0063:omitted-version',
    'CREATE_EXPENSE',
    '{"marker":"initial"}'::jsonb,
    'AWAITING_CONFIRMATION'
  ) RETURNING version INTO observed_version;

  IF observed_version <> 1 THEN
    RAISE EXCEPTION 'INSERT without version did not initialize to 1: %', observed_version;
  END IF;

  INSERT INTO public.tb_pending_proposals(
    id, household_id, conversation_key, operation_type, payload, status, version
  ) VALUES (
    explicit_version_proposal_id,
    household_id,
    '0063:explicit-version',
    'CREATE_EXPENSE',
    '{"marker":"explicit-insert"}'::jsonb,
    'AWAITING_CONFIRMATION',
    999
  ) RETURNING version INTO observed_version;

  IF observed_version <> 1 THEN
    RAISE EXCEPTION 'INSERT accepted an explicit caller version: %', observed_version;
  END IF;

  UPDATE public.tb_pending_proposals
     SET payload = '{"marker":"updated"}'::jsonb
   WHERE id = omitted_version_proposal_id
   RETURNING version, status, payload
        INTO observed_version, observed_status, observed_payload;

  IF observed_version <> 2
     OR observed_status <> 'AWAITING_CONFIRMATION'
     OR observed_payload <> '{"marker":"updated"}'::jsonb THEN
    RAISE EXCEPTION 'normal UPDATE did not increment once and preserve other fields';
  END IF;

  UPDATE public.tb_pending_proposals
     SET payload = payload
   WHERE id = omitted_version_proposal_id
   RETURNING version INTO observed_version;

  IF observed_version <> 3 THEN
    RAISE EXCEPTION 'no-op field UPDATE did not increment the row version: %', observed_version;
  END IF;

  UPDATE public.tb_pending_proposals
     SET version = 777
   WHERE id = omitted_version_proposal_id
   RETURNING version, status, payload
        INTO observed_version, observed_status, observed_payload;

  IF observed_version <> 4
     OR observed_status <> 'AWAITING_CONFIRMATION'
     OR observed_payload <> '{"marker":"updated"}'::jsonb THEN
    RAISE EXCEPTION 'UPDATE accepted an arbitrary version or changed unrelated proposal state';
  END IF;

  EXECUTE $disable_trigger$
    ALTER TABLE public.tb_pending_proposals
      DISABLE TRIGGER trg_tb_pending_proposals_set_monotonic_version
  $disable_trigger$;

  INSERT INTO public.tb_pending_proposals(
    id, household_id, conversation_key, operation_type, payload, status
  ) VALUES (
    default_version_proposal_id,
    household_id,
    '0063:default-without-trigger',
    'CREATE_EXPENSE',
    '{"marker":"default"}'::jsonb,
    'AWAITING_CONFIRMATION'
  ) RETURNING version INTO observed_version;

  IF observed_version <> 1 THEN
    RAISE EXCEPTION 'version column default did not initialize to 1 without the trigger: %', observed_version;
  END IF;

  FOREACH invalid_version IN ARRAY ARRAY[0::bigint, -1::bigint] LOOP
    observed_state := NULL;
    BEGIN
      INSERT INTO public.tb_pending_proposals(
        id, household_id, conversation_key, operation_type, payload, status, version
      ) VALUES (
        invalid_version_proposal_id,
        household_id,
        '0063:invalid-version:' || invalid_version::text,
        'CREATE_EXPENSE',
        '{"marker":"invalid"}'::jsonb,
        'AWAITING_CONFIRMATION',
        invalid_version
      );
      RAISE EXCEPTION 'non-positive version unexpectedly passed the CHECK constraint';
    EXCEPTION WHEN check_violation THEN
      GET STACKED DIAGNOSTICS observed_state = RETURNED_SQLSTATE;
    END;

    IF observed_state IS DISTINCT FROM '23514' THEN
      RAISE EXCEPTION 'expected version > 0 constraint rejection for %, got %',
        invalid_version, observed_state;
    END IF;
  END LOOP;

  EXECUTE $enable_trigger$
    ALTER TABLE public.tb_pending_proposals
      ENABLE TRIGGER trg_tb_pending_proposals_set_monotonic_version
  $enable_trigger$;

  IF EXISTS (
    SELECT 1
      FROM public.tb_pending_proposals
     WHERE id = invalid_version_proposal_id
  ) THEN
    RAISE EXCEPTION 'invalid proposal unexpectedly persisted';
  END IF;
END;
$version_contract$;

ROLLBACK;

SELECT 'PASS migration 0063 version trigger and nullable unique behavior' AS result;

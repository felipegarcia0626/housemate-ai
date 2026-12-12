-- 0001_initial_persistence.sql [original]
BEGIN;

CREATE TYPE public.expense_status AS ENUM (
  'PENDING',
  'CONFIRMED',
  'CANCELLED'
);

CREATE TYPE public.expense_source AS ENUM (
  'WEB',
  'WHATSAPP',
  'RECEIPT'
);

CREATE TYPE public.receipt_processing_status AS ENUM (
  'PENDING',
  'PROCESSED',
  'FAILED'
);

CREATE TYPE public.pending_operation_type AS ENUM (
  'CREATE_EXPENSE',
  'UPDATE_EXPENSE',
  'DELETE_EXPENSE',
  'CREATE_INCOME',
  'UPDATE_INCOME',
  'DELETE_INCOME'
);

CREATE TYPE public.pending_proposal_status AS ENUM (
  'AWAITING_CONFIRMATION'
);

CREATE TABLE public.tb_users (
  id UUID CONSTRAINT pk_tb_users PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL,
  external_identifier TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tb_users_external_identifier UNIQUE (external_identifier)
);

CREATE TABLE public.tb_households (
  id UUID CONSTRAINT pk_tb_households PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.tb_household_members (
  id UUID CONSTRAINT pk_tb_household_members PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  user_id UUID NOT NULL,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_household_members_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_household_members_user
    FOREIGN KEY (user_id)
    REFERENCES public.tb_users (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT uq_tb_household_members_household_user
    UNIQUE (household_id, user_id),
  CONSTRAINT uq_tb_household_members_household_id
    UNIQUE (household_id, id)
);

CREATE TABLE public.tb_categories (
  id UUID CONSTRAINT pk_tb_categories PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tb_categories_name UNIQUE (name)
);

CREATE TABLE public.tb_sharing_rules (
  id UUID CONSTRAINT pk_tb_sharing_rules PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_sharing_rules_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT uq_tb_sharing_rules_household_name
    UNIQUE (household_id, name),
  CONSTRAINT uq_tb_sharing_rules_household_id
    UNIQUE (household_id, id)
);

CREATE TABLE public.tb_sharing_rule_members (
  id UUID CONSTRAINT pk_tb_sharing_rule_members PRIMARY KEY DEFAULT gen_random_uuid(),
  sharing_rule_id UUID NOT NULL,
  household_member_id UUID NOT NULL,
  percentage NUMERIC(5,2) NOT NULL,
  CONSTRAINT fk_tb_sharing_rule_members_rule
    FOREIGN KEY (sharing_rule_id)
    REFERENCES public.tb_sharing_rules (id)
    ON DELETE CASCADE
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_sharing_rule_members_member
    FOREIGN KEY (household_member_id)
    REFERENCES public.tb_household_members (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_sharing_rule_members_percentage
    CHECK (percentage >= 0 AND percentage <= 100),
  CONSTRAINT uq_tb_sharing_rule_members_rule_member
    UNIQUE (sharing_rule_id, household_member_id)
);

CREATE TABLE public.tb_expenses (
  id UUID CONSTRAINT pk_tb_expenses PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  created_by UUID NOT NULL,
  paid_by UUID NOT NULL,
  category_id UUID,
  merchant TEXT NOT NULL,
  total_amount NUMERIC(14,2) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'COP',
  expense_date DATE NOT NULL,
  description TEXT,
  status public.expense_status NOT NULL DEFAULT 'CONFIRMED',
  source public.expense_source NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_expenses_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_expenses_created_by_household
    FOREIGN KEY (household_id, created_by)
    REFERENCES public.tb_household_members (household_id, id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_expenses_paid_by_household
    FOREIGN KEY (household_id, paid_by)
    REFERENCES public.tb_household_members (household_id, id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_expenses_category
    FOREIGN KEY (category_id)
    REFERENCES public.tb_categories (id)
    ON DELETE SET NULL
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_expenses_total_amount CHECK (total_amount > 0),
  CONSTRAINT ck_tb_expenses_currency CHECK (currency = 'COP'),
  CONSTRAINT uq_tb_expenses_household_id UNIQUE (household_id, id)
);

CREATE TABLE public.tb_expense_items (
  id UUID CONSTRAINT pk_tb_expense_items PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL,
  name TEXT NOT NULL,
  quantity NUMERIC(12,3),
  unit_price NUMERIC(14,2),
  total_amount NUMERIC(14,2) NOT NULL,
  category_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_expense_items_expense
    FOREIGN KEY (expense_id)
    REFERENCES public.tb_expenses (id)
    ON DELETE CASCADE
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_expense_items_category
    FOREIGN KEY (category_id)
    REFERENCES public.tb_categories (id)
    ON DELETE SET NULL
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_expense_items_quantity
    CHECK (quantity IS NULL OR quantity > 0),
  CONSTRAINT ck_tb_expense_items_unit_price
    CHECK (unit_price IS NULL OR unit_price >= 0),
  CONSTRAINT ck_tb_expense_items_total_amount CHECK (total_amount > 0)
);

CREATE TABLE public.tb_expense_distributions (
  id UUID CONSTRAINT pk_tb_expense_distributions PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id UUID NOT NULL,
  household_member_id UUID NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  percentage NUMERIC(5,2) NOT NULL,
  CONSTRAINT fk_tb_expense_distributions_expense
    FOREIGN KEY (expense_id)
    REFERENCES public.tb_expenses (id)
    ON DELETE CASCADE
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_expense_distributions_member
    FOREIGN KEY (household_member_id)
    REFERENCES public.tb_household_members (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_expense_distributions_amount CHECK (amount >= 0),
  CONSTRAINT ck_tb_expense_distributions_percentage
    CHECK (percentage >= 0 AND percentage <= 100),
  CONSTRAINT uq_tb_expense_distributions_expense_member
    UNIQUE (expense_id, household_member_id)
);

CREATE TABLE public.tb_incomes (
  id UUID CONSTRAINT pk_tb_incomes PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  created_by UUID NOT NULL,
  member_id UUID NOT NULL,
  amount NUMERIC(14,2) NOT NULL,
  income_date DATE NOT NULL,
  description TEXT NOT NULL,
  category_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_incomes_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_incomes_created_by_household
    FOREIGN KEY (household_id, created_by)
    REFERENCES public.tb_household_members (household_id, id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_incomes_member_household
    FOREIGN KEY (household_id, member_id)
    REFERENCES public.tb_household_members (household_id, id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_incomes_category
    FOREIGN KEY (category_id)
    REFERENCES public.tb_categories (id)
    ON DELETE SET NULL
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_incomes_amount CHECK (amount > 0)
);

CREATE TABLE public.tb_receipts (
  id UUID CONSTRAINT pk_tb_receipts PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  conversation_key TEXT NOT NULL,
  expense_id UUID,
  storage_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_status public.receipt_processing_status NOT NULL DEFAULT 'PENDING',
  analysis_payload JSONB,
  CONSTRAINT fk_tb_receipts_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_receipts_expense_household
    FOREIGN KEY (household_id, expense_id)
    REFERENCES public.tb_expenses (household_id, id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT ck_tb_receipts_processed_association
    CHECK (expense_id IS NULL OR processing_status = 'PROCESSED')
);

CREATE TABLE public.tb_pending_proposals (
  id UUID CONSTRAINT pk_tb_pending_proposals PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  conversation_key TEXT NOT NULL,
  operation_type public.pending_operation_type NOT NULL,
  payload JSONB NOT NULL,
  status public.pending_proposal_status NOT NULL DEFAULT 'AWAITING_CONFIRMATION',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_pending_proposals_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION
);

CREATE TABLE public.tb_processed_whatsapp_events (
  id UUID CONSTRAINT pk_tb_processed_whatsapp_events PRIMARY KEY DEFAULT gen_random_uuid(),
  external_event_id TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_tb_processed_whatsapp_events_external_event_id
    UNIQUE (external_event_id)
);

CREATE UNIQUE INDEX uq_tb_pending_proposals_active_conversation
  ON public.tb_pending_proposals (household_id, conversation_key)
  WHERE status = 'AWAITING_CONFIRMATION';

CREATE UNIQUE INDEX uq_tb_receipts_active_conversation
  ON public.tb_receipts (household_id, conversation_key)
  WHERE expense_id IS NULL
    AND processing_status IN ('PENDING', 'FAILED');

CREATE INDEX idx_tb_household_members_user_id
  ON public.tb_household_members (user_id);
CREATE INDEX idx_tb_sharing_rules_household_id
  ON public.tb_sharing_rules (household_id);
CREATE INDEX idx_tb_sharing_rule_members_member_id
  ON public.tb_sharing_rule_members (household_member_id);
CREATE INDEX idx_tb_expenses_household_date
  ON public.tb_expenses (household_id, expense_date DESC);
CREATE INDEX idx_tb_expenses_household_status_date
  ON public.tb_expenses (household_id, status, expense_date DESC);
CREATE INDEX idx_tb_expenses_paid_by_date
  ON public.tb_expenses (paid_by, expense_date DESC);
CREATE INDEX idx_tb_expenses_category_id
  ON public.tb_expenses (category_id);
CREATE INDEX idx_tb_expense_items_expense_id
  ON public.tb_expense_items (expense_id);
CREATE INDEX idx_tb_expense_items_category_id
  ON public.tb_expense_items (category_id);
CREATE INDEX idx_tb_expense_distributions_member_id
  ON public.tb_expense_distributions (household_member_id);
CREATE INDEX idx_tb_incomes_household_date
  ON public.tb_incomes (household_id, income_date DESC);
CREATE INDEX idx_tb_incomes_household_member_date
  ON public.tb_incomes (household_id, member_id, income_date DESC);
CREATE INDEX idx_tb_incomes_household_category_date
  ON public.tb_incomes (household_id, category_id, income_date DESC);
CREATE INDEX idx_tb_receipts_household_conversation
  ON public.tb_receipts (household_id, conversation_key);
CREATE INDEX idx_tb_receipts_expense_id
  ON public.tb_receipts (expense_id);

CREATE FUNCTION public.fn_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tb_expenses_set_updated_at
BEFORE UPDATE ON public.tb_expenses
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

CREATE TRIGGER trg_tb_incomes_set_updated_at
BEFORE UPDATE ON public.tb_incomes
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

CREATE TRIGGER trg_tb_sharing_rules_set_updated_at
BEFORE UPDATE ON public.tb_sharing_rules
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

CREATE TRIGGER trg_tb_pending_proposals_set_updated_at
BEFORE UPDATE ON public.tb_pending_proposals
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

CREATE FUNCTION public.fn_validate_expense_item_total()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  expense_ids UUID[];
  expense_id_to_validate UUID;
  expense_total NUMERIC(14,2);
  items_total NUMERIC(14,2);
BEGIN
  IF TG_TABLE_NAME = 'tb_expenses' THEN
    expense_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'INSERT' THEN
    expense_ids := ARRAY[NEW.expense_id];
  ELSIF TG_OP = 'DELETE' THEN
    expense_ids := ARRAY[OLD.expense_id];
  ELSE
    expense_ids := ARRAY[OLD.expense_id, NEW.expense_id];
  END IF;

  FOREACH expense_id_to_validate IN ARRAY expense_ids LOOP
    SELECT expense.total_amount
      INTO expense_total
      FROM public.tb_expenses AS expense
     WHERE expense.id = expense_id_to_validate;

    IF FOUND THEN
      SELECT COALESCE(SUM(item.total_amount), 0)::NUMERIC(14,2)
        INTO items_total
        FROM public.tb_expense_items AS item
       WHERE item.expense_id = expense_id_to_validate;

      IF items_total > expense_total THEN
        RAISE EXCEPTION
          'ExpenseItem total (%) exceeds Expense total (%) for Expense %',
          items_total,
          expense_total,
          expense_id_to_validate
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_tb_expense_items_validate_total
AFTER INSERT OR UPDATE OR DELETE ON public.tb_expense_items
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_expense_item_total();

CREATE CONSTRAINT TRIGGER trg_tb_expenses_validate_item_total
AFTER UPDATE OF total_amount ON public.tb_expenses
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_expense_item_total();

CREATE FUNCTION public.fn_validate_expense_distributions()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  expense_ids UUID[];
  expense_id_to_validate UUID;
  expense_household_id UUID;
  expense_status_to_validate public.expense_status;
  expense_total NUMERIC(14,2);
  distributions_total NUMERIC(14,2);
BEGIN
  IF TG_TABLE_NAME = 'tb_expenses' THEN
    expense_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'INSERT' THEN
    expense_ids := ARRAY[NEW.expense_id];
  ELSIF TG_OP = 'DELETE' THEN
    expense_ids := ARRAY[OLD.expense_id];
  ELSE
    expense_ids := ARRAY[OLD.expense_id, NEW.expense_id];
  END IF;

  FOREACH expense_id_to_validate IN ARRAY expense_ids LOOP
    SELECT expense.household_id, expense.status, expense.total_amount
      INTO expense_household_id, expense_status_to_validate, expense_total
      FROM public.tb_expenses AS expense
     WHERE expense.id = expense_id_to_validate;

    IF FOUND THEN
      IF EXISTS (
        SELECT 1
          FROM public.tb_expense_distributions AS distribution
          JOIN public.tb_household_members AS member
            ON member.id = distribution.household_member_id
         WHERE distribution.expense_id = expense_id_to_validate
           AND member.household_id <> expense_household_id
      ) THEN
        RAISE EXCEPTION
          'ExpenseDistribution member does not belong to Expense household for Expense %',
          expense_id_to_validate
          USING ERRCODE = '23514';
      END IF;

      IF expense_status_to_validate = 'CONFIRMED' THEN
        SELECT COALESCE(SUM(distribution.amount), 0)::NUMERIC(14,2)
          INTO distributions_total
          FROM public.tb_expense_distributions AS distribution
         WHERE distribution.expense_id = expense_id_to_validate;

        IF distributions_total <> expense_total THEN
          RAISE EXCEPTION
            'ExpenseDistribution total (%) differs from Expense total (%) for Expense %',
            distributions_total,
            expense_total,
            expense_id_to_validate
            USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_tb_expense_distributions_validate
AFTER INSERT OR UPDATE OR DELETE ON public.tb_expense_distributions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_expense_distributions();

CREATE CONSTRAINT TRIGGER trg_tb_expenses_validate_distributions
AFTER INSERT OR UPDATE OF total_amount, status, household_id ON public.tb_expenses
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_expense_distributions();

CREATE FUNCTION public.fn_validate_sharing_rule_members()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  rule_ids UUID[];
  rule_id_to_validate UUID;
  rule_household_id UUID;
  percentages_total NUMERIC(5,2);
BEGIN
  IF TG_TABLE_NAME = 'tb_sharing_rules' THEN
    rule_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'INSERT' THEN
    rule_ids := ARRAY[NEW.sharing_rule_id];
  ELSIF TG_OP = 'DELETE' THEN
    rule_ids := ARRAY[OLD.sharing_rule_id];
  ELSE
    rule_ids := ARRAY[OLD.sharing_rule_id, NEW.sharing_rule_id];
  END IF;

  FOREACH rule_id_to_validate IN ARRAY rule_ids LOOP
    SELECT rule.household_id
      INTO rule_household_id
      FROM public.tb_sharing_rules AS rule
     WHERE rule.id = rule_id_to_validate;

    IF FOUND THEN
      IF EXISTS (
        SELECT 1
          FROM public.tb_sharing_rule_members AS rule_member
          JOIN public.tb_household_members AS member
            ON member.id = rule_member.household_member_id
         WHERE rule_member.sharing_rule_id = rule_id_to_validate
           AND member.household_id <> rule_household_id
      ) THEN
        RAISE EXCEPTION
          'SharingRuleMember does not belong to SharingRule household for SharingRule %',
          rule_id_to_validate
          USING ERRCODE = '23514';
      END IF;

      SELECT COALESCE(SUM(rule_member.percentage), 0)::NUMERIC(5,2)
        INTO percentages_total
        FROM public.tb_sharing_rule_members AS rule_member
       WHERE rule_member.sharing_rule_id = rule_id_to_validate;

      IF percentages_total <> 100.00 THEN
        RAISE EXCEPTION
          'SharingRuleMember percentages (%) do not sum to 100 for SharingRule %',
          percentages_total,
          rule_id_to_validate
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER trg_tb_sharing_rule_members_validate
AFTER INSERT OR UPDATE OR DELETE ON public.tb_sharing_rule_members
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_sharing_rule_members();

CREATE CONSTRAINT TRIGGER trg_tb_sharing_rules_validate_members
AFTER INSERT OR UPDATE OF household_id ON public.tb_sharing_rules
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_sharing_rule_members();

COMMIT;

-- 0002_grant_expense_read_access.sql [original]
BEGIN;

GRANT SELECT ON TABLE
  public.tb_households,
  public.tb_household_members,
  public.tb_categories,
  public.tb_expenses,
  public.tb_expense_items,
  public.tb_expense_distributions
TO service_role;

COMMIT;

-- 0003_expense_write_access.sql [original]
ALTER TABLE public.tb_expenses
  ALTER COLUMN merchant DROP NOT NULL;

CREATE FUNCTION public.fn_create_expense(
  p_household_id UUID,
  p_created_by UUID,
  p_paid_by UUID,
  p_category_id UUID,
  p_receipt_id UUID,
  p_merchant TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_description TEXT,
  p_source public.expense_source,
  p_items JSONB,
  p_distributions JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  expense_id_to_create UUID;
  item JSONB;
  distribution JSONB;
  distribution_amount NUMERIC(14,2);
  distribution_percentage NUMERIC(5,2);
  distributions_amount_total NUMERIC := 0;
  distributions_percentage_total NUMERIC := 0;
  associated_receipt_count INTEGER;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array'
      USING ERRCODE = '22023';
  END IF;

  IF p_distributions IS NULL
     OR jsonb_typeof(p_distributions) <> 'array'
     OR jsonb_array_length(p_distributions) = 0 THEN
    RAISE EXCEPTION 'p_distributions must be a non-empty JSON array'
      USING ERRCODE = '22023';
  END IF;

  FOR item IN
    SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(item) <> 'object'
       OR NOT item ? 'name'
       OR jsonb_typeof(item -> 'name') <> 'string'
       OR NOT item ? 'totalAmount'
       OR jsonb_typeof(item -> 'totalAmount') <> 'number'
       OR (
         item ? 'quantity'
         AND jsonb_typeof(item -> 'quantity') NOT IN ('number', 'null')
       )
       OR (
         item ? 'unitPrice'
         AND jsonb_typeof(item -> 'unitPrice') NOT IN ('number', 'null')
       )
       OR (
         item ? 'categoryId'
         AND jsonb_typeof(item -> 'categoryId') NOT IN ('string', 'null')
       ) THEN
      RAISE EXCEPTION 'Invalid p_items element structure'
        USING ERRCODE = '22023';
    END IF;

    PERFORM (item ->> 'totalAmount')::NUMERIC(14,2);

    IF item ? 'quantity' AND jsonb_typeof(item -> 'quantity') = 'number' THEN
      PERFORM (item ->> 'quantity')::NUMERIC(12,3);
    END IF;

    IF item ? 'unitPrice' AND jsonb_typeof(item -> 'unitPrice') = 'number' THEN
      PERFORM (item ->> 'unitPrice')::NUMERIC(14,2);
    END IF;

    IF item ? 'categoryId' AND jsonb_typeof(item -> 'categoryId') = 'string' THEN
      PERFORM (item ->> 'categoryId')::UUID;
    END IF;
  END LOOP;

  FOR distribution IN
    SELECT value FROM jsonb_array_elements(p_distributions)
  LOOP
    IF jsonb_typeof(distribution) <> 'object'
       OR NOT distribution ? 'householdMemberId'
       OR jsonb_typeof(distribution -> 'householdMemberId') <> 'string'
       OR NOT distribution ? 'amount'
       OR jsonb_typeof(distribution -> 'amount') <> 'number'
       OR NOT distribution ? 'percentage'
       OR jsonb_typeof(distribution -> 'percentage') <> 'number' THEN
      RAISE EXCEPTION 'Invalid p_distributions element structure'
        USING ERRCODE = '22023';
    END IF;

    PERFORM (distribution ->> 'householdMemberId')::UUID;
    distribution_amount := (distribution ->> 'amount')::NUMERIC(14,2);
    distribution_percentage :=
      (distribution ->> 'percentage')::NUMERIC(5,2);
    distributions_amount_total :=
      distributions_amount_total + distribution_amount;
    distributions_percentage_total :=
      distributions_percentage_total + distribution_percentage;
  END LOOP;

  IF distributions_percentage_total <> 100.00 THEN
    RAISE EXCEPTION
      'ExpenseDistribution percentages (%) do not sum to 100.00',
      distributions_percentage_total
      USING ERRCODE = '23514';
  END IF;

  IF distributions_amount_total <> p_total_amount THEN
    RAISE EXCEPTION
      'ExpenseDistribution amount total (%) differs from Expense total (%)',
      distributions_amount_total,
      p_total_amount
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.tb_expenses (
    household_id,
    created_by,
    paid_by,
    category_id,
    merchant,
    total_amount,
    expense_date,
    description,
    status,
    source
  )
  VALUES (
    p_household_id,
    p_created_by,
    p_paid_by,
    p_category_id,
    p_merchant,
    p_total_amount,
    p_expense_date,
    p_description,
    'CONFIRMED',
    p_source
  )
  RETURNING id INTO expense_id_to_create;

  FOR item IN
    SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.tb_expense_items (
      expense_id,
      name,
      quantity,
      unit_price,
      total_amount,
      category_id
    )
    VALUES (
      expense_id_to_create,
      item ->> 'name',
      CASE
        WHEN jsonb_typeof(item -> 'quantity') = 'number'
          THEN (item ->> 'quantity')::NUMERIC(12,3)
        ELSE NULL
      END,
      CASE
        WHEN jsonb_typeof(item -> 'unitPrice') = 'number'
          THEN (item ->> 'unitPrice')::NUMERIC(14,2)
        ELSE NULL
      END,
      (item ->> 'totalAmount')::NUMERIC(14,2),
      CASE
        WHEN jsonb_typeof(item -> 'categoryId') = 'string'
          THEN (item ->> 'categoryId')::UUID
        ELSE NULL
      END
    );
  END LOOP;

  FOR distribution IN
    SELECT value FROM jsonb_array_elements(p_distributions)
  LOOP
    INSERT INTO public.tb_expense_distributions (
      expense_id,
      household_member_id,
      amount,
      percentage
    )
    VALUES (
      expense_id_to_create,
      (distribution ->> 'householdMemberId')::UUID,
      (distribution ->> 'amount')::NUMERIC(14,2),
      (distribution ->> 'percentage')::NUMERIC(5,2)
    );
  END LOOP;

  IF p_receipt_id IS NOT NULL THEN
    UPDATE public.tb_receipts
       SET expense_id = expense_id_to_create
     WHERE id = p_receipt_id
       AND household_id = p_household_id
       AND processing_status = 'PROCESSED'
       AND expense_id IS NULL;

    GET DIAGNOSTICS associated_receipt_count = ROW_COUNT;

    IF associated_receipt_count <> 1 THEN
      RAISE EXCEPTION
        'Receipt is not available for association with this Expense'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN expense_id_to_create;
END;
$$;

GRANT INSERT ON TABLE
  public.tb_expenses,
  public.tb_expense_items,
  public.tb_expense_distributions
TO service_role;

GRANT SELECT (id, household_id, processing_status, expense_id)
ON TABLE public.tb_receipts
TO service_role;

GRANT UPDATE (expense_id)
ON TABLE public.tb_receipts
TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_create_expense(
  UUID,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_create_expense(
  UUID,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
TO service_role;

-- 0004_expense_update_access.sql [original]
BEGIN;

CREATE FUNCTION public.fn_update_expense(
  p_household_id UUID,
  p_expense_id UUID,
  p_set_merchant BOOLEAN,
  p_merchant TEXT,
  p_set_description BOOLEAN,
  p_description TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_paid_by UUID,
  p_set_category_id BOOLEAN,
  p_category_id UUID,
  p_items JSONB,
  p_distributions JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  current_total_amount NUMERIC(14,2);
  current_status public.expense_status;
  effective_total_amount NUMERIC(14,2);
  item JSONB;
  distribution JSONB;
  item_total_amount NUMERIC(14,2);
  distribution_amount NUMERIC(14,2);
  distribution_percentage NUMERIC(5,2);
  items_amount_total NUMERIC := 0;
  distributions_amount_total NUMERIC := 0;
  distributions_percentage_total NUMERIC := 0;
BEGIN
  IF p_set_merchant IS NULL
     OR p_set_description IS NULL
     OR p_set_category_id IS NULL THEN
    RAISE EXCEPTION 'Update presence flags cannot be null'
      USING ERRCODE = '22023';
  END IF;

  IF NOT p_set_merchant
     AND NOT p_set_description
     AND p_total_amount IS NULL
     AND p_expense_date IS NULL
     AND p_paid_by IS NULL
     AND NOT p_set_category_id
     AND p_items IS NULL
     AND p_distributions IS NULL THEN
    RAISE EXCEPTION 'At least one Expense field must be provided for update'
      USING ERRCODE = '22023';
  END IF;

  SELECT expense.total_amount, expense.status
    INTO current_total_amount, current_status
    FROM public.tb_expenses AS expense
   WHERE expense.id = p_expense_id
     AND expense.household_id = p_household_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense was not found in the current household'
      USING ERRCODE = 'P0002';
  END IF;

  IF current_status <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'Only confirmed Expenses can be updated'
      USING ERRCODE = '23514';
  END IF;

  effective_total_amount := COALESCE(p_total_amount, current_total_amount);

  IF effective_total_amount <= 0 THEN
    RAISE EXCEPTION 'Expense total must be greater than zero'
      USING ERRCODE = '23514';
  END IF;

  IF p_total_amount IS NOT NULL
     AND p_total_amount <> current_total_amount
     AND p_distributions IS NULL THEN
    RAISE EXCEPTION 'Distributions are required when Expense total changes'
      USING ERRCODE = '23514';
  END IF;

  IF p_items IS NOT NULL THEN
    IF jsonb_typeof(p_items) <> 'array' THEN
      RAISE EXCEPTION 'p_items must be a JSON array or null'
        USING ERRCODE = '22023';
    END IF;

    FOR item IN
      SELECT value FROM jsonb_array_elements(p_items)
    LOOP
      IF jsonb_typeof(item) <> 'object'
         OR NOT item ? 'name'
         OR jsonb_typeof(item -> 'name') <> 'string'
         OR NOT item ? 'totalAmount'
         OR jsonb_typeof(item -> 'totalAmount') <> 'number'
         OR (
           item ? 'quantity'
           AND jsonb_typeof(item -> 'quantity') NOT IN ('number', 'null')
         )
         OR (
           item ? 'unitPrice'
           AND jsonb_typeof(item -> 'unitPrice') NOT IN ('number', 'null')
         )
         OR (
           item ? 'categoryId'
           AND jsonb_typeof(item -> 'categoryId') NOT IN ('string', 'null')
         ) THEN
        RAISE EXCEPTION 'Invalid p_items element structure'
          USING ERRCODE = '22023';
      END IF;

      item_total_amount := (item ->> 'totalAmount')::NUMERIC(14,2);
      items_amount_total := items_amount_total + item_total_amount;

      IF item ? 'quantity' AND jsonb_typeof(item -> 'quantity') = 'number' THEN
        PERFORM (item ->> 'quantity')::NUMERIC(12,3);
      END IF;

      IF item ? 'unitPrice' AND jsonb_typeof(item -> 'unitPrice') = 'number' THEN
        PERFORM (item ->> 'unitPrice')::NUMERIC(14,2);
      END IF;

      IF item ? 'categoryId' AND jsonb_typeof(item -> 'categoryId') = 'string' THEN
        PERFORM (item ->> 'categoryId')::UUID;
      END IF;
    END LOOP;
  ELSE
    SELECT COALESCE(SUM(existing_item.total_amount), 0)
      INTO items_amount_total
      FROM public.tb_expense_items AS existing_item
     WHERE existing_item.expense_id = p_expense_id;
  END IF;

  IF items_amount_total > effective_total_amount THEN
    RAISE EXCEPTION 'ExpenseItem total exceeds effective Expense total'
      USING ERRCODE = '23514';
  END IF;

  IF p_distributions IS NOT NULL THEN
    IF jsonb_typeof(p_distributions) <> 'array'
       OR jsonb_array_length(p_distributions) = 0 THEN
      RAISE EXCEPTION 'p_distributions must be a non-empty JSON array or null'
        USING ERRCODE = '22023';
    END IF;

    FOR distribution IN
      SELECT value FROM jsonb_array_elements(p_distributions)
    LOOP
      IF jsonb_typeof(distribution) <> 'object'
         OR NOT distribution ? 'householdMemberId'
         OR jsonb_typeof(distribution -> 'householdMemberId') <> 'string'
         OR NOT distribution ? 'amount'
         OR jsonb_typeof(distribution -> 'amount') <> 'number'
         OR NOT distribution ? 'percentage'
         OR jsonb_typeof(distribution -> 'percentage') <> 'number' THEN
        RAISE EXCEPTION 'Invalid p_distributions element structure'
          USING ERRCODE = '22023';
      END IF;

      PERFORM (distribution ->> 'householdMemberId')::UUID;
      distribution_amount :=
        (distribution ->> 'amount')::NUMERIC(14,2);
      distribution_percentage :=
        (distribution ->> 'percentage')::NUMERIC(5,2);
      distributions_amount_total :=
        distributions_amount_total + distribution_amount;
      distributions_percentage_total :=
        distributions_percentage_total + distribution_percentage;
    END LOOP;

    IF distributions_percentage_total <> 100.00 THEN
      RAISE EXCEPTION
        'ExpenseDistribution percentages (%) do not sum to 100.00',
        distributions_percentage_total
        USING ERRCODE = '23514';
    END IF;

    IF distributions_amount_total <> effective_total_amount THEN
      RAISE EXCEPTION
        'ExpenseDistribution amount total (%) differs from effective Expense total (%)',
        distributions_amount_total,
        effective_total_amount
        USING ERRCODE = '23514';
    END IF;
  END IF;

  UPDATE public.tb_expenses
     SET merchant = CASE
           WHEN p_set_merchant THEN p_merchant
           ELSE merchant
         END,
         description = CASE
           WHEN p_set_description THEN p_description
           ELSE description
         END,
         total_amount = COALESCE(p_total_amount, total_amount),
         expense_date = COALESCE(p_expense_date, expense_date),
         paid_by = COALESCE(p_paid_by, paid_by),
         category_id = CASE
           WHEN p_set_category_id THEN p_category_id
           ELSE category_id
         END
   WHERE id = p_expense_id
     AND household_id = p_household_id;

  IF p_items IS NOT NULL THEN
    DELETE FROM public.tb_expense_items
     WHERE expense_id = p_expense_id;

    FOR item IN
      SELECT value FROM jsonb_array_elements(p_items)
    LOOP
      INSERT INTO public.tb_expense_items (
        expense_id,
        name,
        quantity,
        unit_price,
        total_amount,
        category_id
      )
      VALUES (
        p_expense_id,
        item ->> 'name',
        CASE
          WHEN jsonb_typeof(item -> 'quantity') = 'number'
            THEN (item ->> 'quantity')::NUMERIC(12,3)
          ELSE NULL
        END,
        CASE
          WHEN jsonb_typeof(item -> 'unitPrice') = 'number'
            THEN (item ->> 'unitPrice')::NUMERIC(14,2)
          ELSE NULL
        END,
        (item ->> 'totalAmount')::NUMERIC(14,2),
        CASE
          WHEN jsonb_typeof(item -> 'categoryId') = 'string'
            THEN (item ->> 'categoryId')::UUID
          ELSE NULL
        END
      );
    END LOOP;
  END IF;

  IF p_distributions IS NOT NULL THEN
    DELETE FROM public.tb_expense_distributions
     WHERE expense_id = p_expense_id;

    FOR distribution IN
      SELECT value FROM jsonb_array_elements(p_distributions)
    LOOP
      INSERT INTO public.tb_expense_distributions (
        expense_id,
        household_member_id,
        amount,
        percentage
      )
      VALUES (
        p_expense_id,
        (distribution ->> 'householdMemberId')::UUID,
        (distribution ->> 'amount')::NUMERIC(14,2),
        (distribution ->> 'percentage')::NUMERIC(5,2)
      );
    END LOOP;
  END IF;

  RETURN p_expense_id;
END;
$$;

GRANT UPDATE (
  merchant,
  description,
  total_amount,
  expense_date,
  paid_by,
  category_id
)
ON TABLE public.tb_expenses
TO service_role;

GRANT DELETE ON TABLE
  public.tb_expense_items,
  public.tb_expense_distributions
TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_update_expense(
  UUID,
  UUID,
  BOOLEAN,
  TEXT,
  BOOLEAN,
  TEXT,
  NUMERIC,
  DATE,
  UUID,
  BOOLEAN,
  UUID,
  JSONB,
  JSONB
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_update_expense(
  UUID,
  UUID,
  BOOLEAN,
  TEXT,
  BOOLEAN,
  TEXT,
  NUMERIC,
  DATE,
  UUID,
  BOOLEAN,
  UUID,
  JSONB,
  JSONB
)
TO service_role;

COMMIT;

-- 0005_expense_delete_access.sql [original]
BEGIN;

CREATE FUNCTION public.fn_delete_expense(
  p_household_id UUID,
  p_expense_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  current_status public.expense_status;
BEGIN
  SELECT expense.status
    INTO current_status
    FROM public.tb_expenses AS expense
   WHERE expense.id = p_expense_id
     AND expense.household_id = p_household_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense was not found in the current household'
      USING ERRCODE = 'P0002';
  END IF;

  CASE current_status
    WHEN 'PENDING' THEN
      DELETE FROM public.tb_expenses
       WHERE id = p_expense_id
         AND household_id = p_household_id;

      RETURN 'DELETED';
    WHEN 'CONFIRMED' THEN
      UPDATE public.tb_expenses
         SET status = 'CANCELLED'
       WHERE id = p_expense_id
         AND household_id = p_household_id;

      RETURN 'CANCELLED';
    WHEN 'CANCELLED' THEN
      RETURN 'ALREADY_CANCELLED';
  END CASE;
END;
$$;

GRANT DELETE
ON TABLE public.tb_expenses
TO service_role;

GRANT UPDATE (status)
ON TABLE public.tb_expenses
TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_delete_expense(UUID, UUID)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_delete_expense(UUID, UUID)
TO service_role;

COMMIT;

-- 0006_grant_income_read_access.sql [original]
BEGIN;

GRANT SELECT
ON TABLE public.tb_incomes
TO service_role;

COMMIT;

-- 0007_grant_income_create_access.sql [original]
BEGIN;

GRANT INSERT
ON TABLE public.tb_incomes
TO service_role;

COMMIT;

-- 0008_grant_income_update_access.sql [original]
BEGIN;

GRANT UPDATE (
  member_id,
  amount,
  income_date,
  description,
  category_id
)
ON TABLE public.tb_incomes
TO service_role;

COMMIT;

-- 0009_grant_income_delete_access.sql [original]
BEGIN;

GRANT DELETE
ON TABLE public.tb_incomes
TO service_role;

COMMIT;

-- 0010_grant_sharing_rule_read_access.sql [original]
BEGIN;

GRANT SELECT
ON TABLE
  public.tb_sharing_rules,
  public.tb_sharing_rule_members
TO service_role;

COMMIT;

-- 0011_grant_pending_proposal_access.sql [original]
GRANT SELECT, INSERT, DELETE
ON TABLE public.tb_pending_proposals
TO service_role;

-- 0012_grant_whatsapp_integration_access.sql [original]
BEGIN;

GRANT SELECT
ON TABLE public.tb_users
TO service_role;

GRANT INSERT
ON TABLE public.tb_processed_whatsapp_events
TO service_role;

COMMIT;

-- 0013_grant_receipt_access.sql [original]
GRANT SELECT (
  id,
  household_id,
  conversation_key,
  expense_id,
  storage_path,
  original_filename,
  mime_type,
  uploaded_at,
  processing_status,
  analysis_payload
)
ON TABLE public.tb_receipts
TO service_role;

GRANT INSERT (
  id,
  household_id,
  conversation_key,
  storage_path,
  original_filename,
  mime_type,
  processing_status,
  analysis_payload
)
ON TABLE public.tb_receipts
TO service_role;

GRANT UPDATE (
  processing_status,
  analysis_payload
)
ON TABLE public.tb_receipts
TO service_role;

GRANT DELETE
ON TABLE public.tb_receipts
TO service_role;

-- 0014_agent_category_draft.sql [original]
BEGIN;

CREATE TYPE public.agent_category_draft_status AS ENUM (
  'AWAITING_CATEGORY'
);

CREATE TABLE public.tb_agent_category_drafts (
  id UUID CONSTRAINT pk_tb_agent_category_drafts PRIMARY KEY,
  household_id UUID NOT NULL,
  actor_member_id UUID NOT NULL,
  conversation_key TEXT NOT NULL,
  operation_type public.pending_operation_type NOT NULL,
  payload JSONB NOT NULL,
  status public.agent_category_draft_status NOT NULL DEFAULT 'AWAITING_CATEGORY',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_agent_category_drafts_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_agent_category_drafts_actor_household
    FOREIGN KEY (household_id, actor_member_id)
    REFERENCES public.tb_household_members (household_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_agent_category_drafts_operation_type
    CHECK (operation_type IN ('CREATE_EXPENSE', 'CREATE_INCOME')),
  CONSTRAINT uq_agent_category_drafts_context
    UNIQUE (household_id, actor_member_id, conversation_key)
);

CREATE INDEX idx_agent_category_drafts_updated_at
  ON public.tb_agent_category_drafts (updated_at);

CREATE TRIGGER trg_agent_category_drafts_set_updated_at
BEFORE UPDATE ON public.tb_agent_category_drafts
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.tb_agent_category_drafts
TO service_role;

COMMIT;

-- 0015_extend_agent_draft_states.sql [original]
BEGIN;

ALTER TYPE public.agent_category_draft_status
  ADD VALUE IF NOT EXISTS 'AWAITING_OPERATION';

ALTER TYPE public.agent_category_draft_status
  ADD VALUE IF NOT EXISTS 'AWAITING_DETAILS';

COMMIT;

-- PostgreSQL requires newly added enum values to be committed before they
-- can be referenced by subsequent expressions such as this CHECK constraint.
BEGIN;

ALTER TABLE public.tb_agent_category_drafts
  ALTER COLUMN operation_type DROP NOT NULL;

ALTER TABLE public.tb_agent_category_drafts
  DROP CONSTRAINT ck_agent_category_drafts_operation_type;

ALTER TABLE public.tb_agent_category_drafts
  ADD CONSTRAINT ck_agent_category_drafts_operation_type
  CHECK (
    (status = 'AWAITING_OPERATION' AND operation_type IS NULL)
    OR
    (
      status IN ('AWAITING_DETAILS', 'AWAITING_CATEGORY')
      AND operation_type IS NOT NULL
      AND operation_type IN ('CREATE_EXPENSE', 'CREATE_INCOME')
    )
  );

COMMIT;

-- 0016_grant_pending_proposal_update_access.sql [original]
BEGIN;

GRANT UPDATE
ON TABLE public.tb_pending_proposals
TO service_role;

COMMIT;

-- 0017_pending_proposal_terminal.sql [original]
BEGIN;

ALTER TYPE public.pending_proposal_status
  ADD VALUE IF NOT EXISTS 'COMPLETED';

ALTER TYPE public.pending_proposal_status
  ADD VALUE IF NOT EXISTS 'REJECTED';

COMMIT;

BEGIN;

ALTER TABLE public.tb_pending_proposals
  ADD COLUMN resolved_at TIMESTAMPTZ;

ALTER TABLE public.tb_pending_proposals
  ADD COLUMN expense_id UUID;

ALTER TABLE public.tb_pending_proposals
  ADD COLUMN income_id UUID;

ALTER TABLE public.tb_incomes
  ADD CONSTRAINT uq_tb_incomes_household_id
  UNIQUE (household_id, id);

ALTER TABLE public.tb_pending_proposals
  ADD CONSTRAINT fk_tb_pending_proposals_expense_household
  FOREIGN KEY (household_id, expense_id)
  REFERENCES public.tb_expenses (household_id, id)
  ON DELETE RESTRICT
  ON UPDATE NO ACTION;

ALTER TABLE public.tb_pending_proposals
  ADD CONSTRAINT fk_tb_pending_proposals_income_household
  FOREIGN KEY (household_id, income_id)
  REFERENCES public.tb_incomes (household_id, id)
  ON DELETE RESTRICT
  ON UPDATE NO ACTION;

ALTER TABLE public.tb_pending_proposals
  ADD CONSTRAINT ck_tb_pending_proposals_status_resolution
  CHECK (
    (
      status = 'AWAITING_CONFIRMATION'
      AND resolved_at IS NULL
      AND expense_id IS NULL
      AND income_id IS NULL
    )
    OR
    (
      status = 'REJECTED'
      AND resolved_at IS NOT NULL
      AND expense_id IS NULL
      AND income_id IS NULL
    )
    OR
    (
      status = 'COMPLETED'
      AND resolved_at IS NOT NULL
      AND (
        (
          operation_type = 'CREATE_EXPENSE'
          AND expense_id IS NOT NULL
          AND income_id IS NULL
        )
        OR
        (
          operation_type = 'CREATE_INCOME'
          AND expense_id IS NULL
          AND income_id IS NOT NULL
        )
      )
    )
  );

ALTER TABLE public.tb_pending_proposals
  ADD CONSTRAINT ck_tb_pending_proposals_operation_reference
  CHECK (
    (
      operation_type = 'CREATE_EXPENSE'
      AND income_id IS NULL
    )
    OR
    (
      operation_type = 'CREATE_INCOME'
      AND expense_id IS NULL
    )
    OR
    (
      operation_type IN (
        'UPDATE_EXPENSE',
        'DELETE_EXPENSE',
        'UPDATE_INCOME',
        'DELETE_INCOME'
      )
      AND expense_id IS NULL
      AND income_id IS NULL
    )
  );

COMMIT;

-- 0018_confirm_pending_expense.sql [original]
BEGIN;

CREATE FUNCTION public.fn_confirm_pending_expense(
  p_proposal_id UUID,
  p_household_id UUID,
  p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL,
  p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL,
  p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_row public.tb_pending_proposals%ROWTYPE;
  created_expense_id UUID;
BEGIN
  SELECT *
    INTO proposal_row
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'expense_id', NULL
    );
  END IF;

  IF p_actor_member_id IS NULL
     OR p_context_source IS NULL
     OR proposal_row.payload ->> 'actorMemberId' IS DISTINCT FROM p_actor_member_id::TEXT
     OR proposal_row.payload ->> 'source' IS DISTINCT FROM p_context_source::TEXT THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'expense_id', NULL
    );
  END IF;

  IF proposal_row.operation_type <> 'CREATE_EXPENSE' THEN
    RETURN jsonb_build_object(
      'status', 'INVALID_OPERATION',
      'expense_id', NULL
    );
  END IF;

  IF proposal_row.status = 'COMPLETED' THEN
    IF proposal_row.expense_id IS NULL THEN
      RAISE EXCEPTION 'Completed CREATE_EXPENSE proposal has no expense reference'
        USING ERRCODE = '23514';
    END IF;

    RETURN jsonb_build_object(
      'status', 'ALREADY_COMPLETED',
      'expense_id', proposal_row.expense_id
    );
  END IF;

  IF proposal_row.status = 'REJECTED' THEN
    RETURN jsonb_build_object(
      'status', 'REJECTED',
      'expense_id', NULL
    );
  END IF;

  IF proposal_row.status <> 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Unsupported pending proposal status'
      USING ERRCODE = '22023';
  END IF;

  IF p_created_by IS NULL
     OR p_paid_by IS NULL
     OR p_total_amount IS NULL
     OR p_expense_date IS NULL
     OR p_source IS NULL
     OR p_items IS NULL
     OR p_distributions IS NULL THEN
    RAISE EXCEPTION 'Expense confirmation input is incomplete'
      USING ERRCODE = '22023';
  END IF;

  created_expense_id := public.fn_create_expense(
    p_household_id,
    p_created_by,
    p_paid_by,
    p_category_id,
    p_receipt_id,
    p_merchant,
    p_total_amount,
    p_expense_date,
    p_description,
    p_source,
    p_items,
    p_distributions
  );

  UPDATE public.tb_pending_proposals
     SET status = 'COMPLETED',
         resolved_at = now(),
         expense_id = created_expense_id,
         income_id = NULL
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND status = 'AWAITING_CONFIRMATION';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending proposal could not be completed'
      USING ERRCODE = '40001';
  END IF;

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'expense_id', created_expense_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_confirm_pending_expense(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_confirm_pending_expense(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
TO service_role;

COMMIT;

-- 0019_confirm_pending_income.sql [original]
BEGIN;

CREATE FUNCTION public.fn_confirm_pending_income(
  p_proposal_id UUID,
  p_household_id UUID,
  p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL,
  p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_category_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_row public.tb_pending_proposals%ROWTYPE;
  created_income_id UUID;
BEGIN
  SELECT *
    INTO proposal_row
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'income_id', NULL
    );
  END IF;

  IF p_actor_member_id IS NULL
     OR p_context_source IS NULL
     OR proposal_row.payload ->> 'actorMemberId' IS DISTINCT FROM p_actor_member_id::TEXT
     OR proposal_row.payload ->> 'source' IS DISTINCT FROM p_context_source::TEXT THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'income_id', NULL
    );
  END IF;

  IF proposal_row.operation_type <> 'CREATE_INCOME' THEN
    RETURN jsonb_build_object(
      'status', 'INVALID_OPERATION',
      'income_id', NULL
    );
  END IF;

  IF proposal_row.status = 'COMPLETED' THEN
    IF proposal_row.income_id IS NULL THEN
      RAISE EXCEPTION 'Completed CREATE_INCOME proposal has no income reference'
        USING ERRCODE = '23514';
    END IF;

    RETURN jsonb_build_object(
      'status', 'ALREADY_COMPLETED',
      'income_id', proposal_row.income_id
    );
  END IF;

  IF proposal_row.status = 'REJECTED' THEN
    RETURN jsonb_build_object(
      'status', 'REJECTED',
      'income_id', NULL
    );
  END IF;

  IF proposal_row.status <> 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Unsupported pending proposal status'
      USING ERRCODE = '22023';
  END IF;

  IF p_created_by IS NULL
     OR p_member_id IS NULL
     OR p_amount IS NULL
     OR p_income_date IS NULL
     OR p_description IS NULL THEN
    RAISE EXCEPTION 'Income confirmation input is incomplete'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tb_incomes (
    household_id,
    created_by,
    member_id,
    amount,
    income_date,
    description,
    category_id
  )
  VALUES (
    p_household_id,
    p_created_by,
    p_member_id,
    p_amount,
    p_income_date,
    p_description,
    p_category_id
  )
  RETURNING id INTO created_income_id;

  UPDATE public.tb_pending_proposals
     SET status = 'COMPLETED',
         resolved_at = now(),
         expense_id = NULL,
         income_id = created_income_id
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
     AND status = 'AWAITING_CONFIRMATION';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending proposal could not be completed'
      USING ERRCODE = '40001';
  END IF;

  RETURN jsonb_build_object(
    'status', 'CREATED',
    'income_id', created_income_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_confirm_pending_income(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  UUID,
  UUID,
  NUMERIC,
  DATE,
  TEXT,
  UUID
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_confirm_pending_income(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  UUID,
  UUID,
  NUMERIC,
  DATE,
  TEXT,
  UUID
)
TO service_role;

COMMIT;

-- 0020_reject_pending_proposal.sql [original]
BEGIN;

CREATE FUNCTION public.fn_reject_pending_proposal(
  p_proposal_id UUID,
  p_household_id UUID,
  p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_operation_type public.pending_operation_type DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_row public.tb_pending_proposals%ROWTYPE;
BEGIN
  SELECT *
    INTO proposal_row
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'expense_id', NULL,
      'income_id', NULL
    );
  END IF;

  IF p_actor_member_id IS NULL
     OR p_context_source IS NULL
     OR proposal_row.payload ->> 'actorMemberId' IS DISTINCT FROM p_actor_member_id::TEXT
     OR proposal_row.payload ->> 'source' IS DISTINCT FROM p_context_source::TEXT THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'expense_id', NULL,
      'income_id', NULL
    );
  END IF;

  IF p_operation_type IS NULL
     OR p_operation_type NOT IN ('CREATE_EXPENSE', 'CREATE_INCOME')
     OR proposal_row.operation_type <> p_operation_type
     OR proposal_row.operation_type NOT IN ('CREATE_EXPENSE', 'CREATE_INCOME') THEN
    RETURN jsonb_build_object(
      'status', 'INVALID_OPERATION',
      'expense_id', NULL,
      'income_id', NULL
    );
  END IF;

  IF proposal_row.status = 'REJECTED' THEN
    RETURN jsonb_build_object(
      'status', 'REJECTED',
      'expense_id', NULL,
      'income_id', NULL
    );
  END IF;

  IF proposal_row.status = 'COMPLETED' THEN
    RETURN jsonb_build_object(
      'status', 'ALREADY_COMPLETED',
      'expense_id', proposal_row.expense_id,
      'income_id', proposal_row.income_id
    );
  END IF;

  IF proposal_row.status <> 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Unsupported pending proposal status'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.tb_pending_proposals
     SET status = 'REJECTED',
         resolved_at = now(),
         expense_id = NULL,
         income_id = NULL
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
     AND status = 'AWAITING_CONFIRMATION';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending proposal could not be rejected'
      USING ERRCODE = '40001';
  END IF;

  RETURN jsonb_build_object(
    'status', 'REJECTED',
    'expense_id', NULL,
    'income_id', NULL
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_reject_pending_proposal(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  public.pending_operation_type
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_reject_pending_proposal(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  public.pending_operation_type
)
TO service_role;

COMMIT;

-- 0021_harden_pending_proposal_confirmation.sql [original]
BEGIN;

-- Confirmation wrappers hold the proposal lock while fencing the Node-side
-- preparation against a payload update that occurred after it was read.
CREATE FUNCTION public.fn_confirm_pending_expense_consistent(
  p_proposal_id UUID,
  p_household_id UUID,
  p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL,
  p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL,
  p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL,
  p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at
    INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'expense_id', NULL
    );
  END IF;

  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_expected_updated_at IS NULL
       AND (
         p_created_by IS NOT NULL
         OR p_paid_by IS NOT NULL
         OR p_category_id IS NOT NULL
         OR p_receipt_id IS NOT NULL
         OR p_merchant IS NOT NULL
         OR p_total_amount IS NOT NULL
         OR p_expense_date IS NOT NULL
         OR p_description IS NOT NULL
         OR p_source IS NOT NULL
         OR p_items IS NOT NULL
         OR p_distributions IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required'
        USING ERRCODE = '22023';
    END IF;

    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation'
        USING ERRCODE = '40001';
    END IF;
  END IF;

  RETURN public.fn_confirm_pending_expense(
    p_proposal_id,
    p_household_id,
    p_conversation_key,
    p_actor_member_id,
    p_context_source,
    p_created_by,
    p_paid_by,
    p_category_id,
    p_receipt_id,
    p_merchant,
    p_total_amount,
    p_expense_date,
    p_description,
    p_source,
    p_items,
    p_distributions
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_confirm_pending_expense_consistent(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  TIMESTAMPTZ,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_confirm_pending_expense_consistent(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  TIMESTAMPTZ,
  UUID,
  UUID,
  UUID,
  UUID,
  TEXT,
  NUMERIC,
  DATE,
  TEXT,
  public.expense_source,
  JSONB,
  JSONB
)
TO service_role;

CREATE FUNCTION public.fn_confirm_pending_income_consistent(
  p_proposal_id UUID,
  p_household_id UUID,
  p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL,
  p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL,
  p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL,
  p_category_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at
    INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'status', 'NOT_FOUND',
      'income_id', NULL
    );
  END IF;

  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_expected_updated_at IS NULL
       AND (
         p_created_by IS NOT NULL
         OR p_member_id IS NOT NULL
         OR p_amount IS NOT NULL
         OR p_income_date IS NOT NULL
         OR p_description IS NOT NULL
         OR p_category_id IS NOT NULL
       ) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required'
        USING ERRCODE = '22023';
    END IF;

    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation'
        USING ERRCODE = '40001';
    END IF;
  END IF;

  RETURN public.fn_confirm_pending_income(
    p_proposal_id,
    p_household_id,
    p_conversation_key,
    p_actor_member_id,
    p_context_source,
    p_created_by,
    p_member_id,
    p_amount,
    p_income_date,
    p_description,
    p_category_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_confirm_pending_income_consistent(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  TIMESTAMPTZ,
  UUID,
  UUID,
  NUMERIC,
  DATE,
  TEXT,
  UUID
)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_confirm_pending_income_consistent(
  UUID,
  UUID,
  TEXT,
  UUID,
  public.expense_source,
  TIMESTAMPTZ,
  UUID,
  UUID,
  NUMERIC,
  DATE,
  TEXT,
  UUID
)
TO service_role;

COMMIT;

-- 0022_hierarchical_category_schema.sql [original]
BEGIN;

ALTER TABLE public.tb_categories
  ADD COLUMN movement_type TEXT,
  ADD COLUMN level TEXT,
  ADD COLUMN parent_id UUID,
  ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.tb_categories
  DROP CONSTRAINT uq_tb_categories_name;

ALTER TABLE public.tb_categories
  ADD CONSTRAINT ck_tb_categories_movement_type
  CHECK (movement_type IS NULL OR movement_type IN ('EXPENSE', 'INCOME')),
  ADD CONSTRAINT ck_tb_categories_level
  CHECK (level IS NULL OR level IN ('MACRO', 'MICRO')),
  ADD CONSTRAINT ck_tb_categories_legacy_or_typed
  CHECK (
    (
      movement_type IS NULL
      AND level IS NULL
      AND parent_id IS NULL
    )
    OR
    (
      movement_type IS NOT NULL
      AND level = 'MACRO'
      AND parent_id IS NULL
    )
    OR
    (
      movement_type IS NOT NULL
      AND level = 'MICRO'
      AND parent_id IS NOT NULL
    )
  ),
  ADD CONSTRAINT uq_tb_categories_id_movement_type
  UNIQUE (id, movement_type),
  ADD CONSTRAINT fk_tb_categories_parent_same_movement_type
  FOREIGN KEY (parent_id, movement_type)
  REFERENCES public.tb_categories (id, movement_type)
  ON DELETE RESTRICT
  ON UPDATE NO ACTION;

CREATE UNIQUE INDEX uq_tb_categories_legacy_name
  ON public.tb_categories (name)
  WHERE movement_type IS NULL;

CREATE UNIQUE INDEX uq_tb_categories_macro_name
  ON public.tb_categories (movement_type, name)
  WHERE movement_type IS NOT NULL
    AND level = 'MACRO';

CREATE UNIQUE INDEX uq_tb_categories_micro_name
  ON public.tb_categories (movement_type, parent_id, name)
  WHERE movement_type IS NOT NULL
    AND level = 'MICRO';

CREATE INDEX idx_tb_categories_parent_id
  ON public.tb_categories (parent_id);

CREATE FUNCTION public.fn_validate_category_hierarchy()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_level TEXT;
  parent_movement_type TEXT;
BEGIN
  IF NEW.level = 'MICRO' THEN
    SELECT category.level, category.movement_type
      INTO parent_level, parent_movement_type
      FROM public.tb_categories AS category
     WHERE category.id = NEW.parent_id;

    IF parent_level IS DISTINCT FROM 'MACRO'
       OR parent_movement_type IS DISTINCT FROM NEW.movement_type THEN
      RAISE EXCEPTION
        'Category parent must be a MACRO of the same movement type'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.tb_categories AS child
     WHERE child.parent_id = NEW.id
       AND (
         NEW.level IS DISTINCT FROM 'MACRO'
         OR child.movement_type IS DISTINCT FROM NEW.movement_type
       )
  ) THEN
    RAISE EXCEPTION
      'Category with children must remain a MACRO of the same movement type'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tb_categories_validate_hierarchy
BEFORE INSERT OR UPDATE OF movement_type, level, parent_id
ON public.tb_categories
FOR EACH ROW EXECUTE FUNCTION public.fn_validate_category_hierarchy();

CREATE TRIGGER trg_tb_categories_set_updated_at
BEFORE UPDATE ON public.tb_categories
FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

COMMENT ON COLUMN public.tb_categories.movement_type IS
  'Optional during legacy transition; typed rows use EXPENSE or INCOME.';

COMMENT ON COLUMN public.tb_categories.level IS
  'Optional during legacy transition; typed rows use MACRO or MICRO.';

COMMENT ON COLUMN public.tb_categories.parent_id IS
  'NULL for MACRO and legacy rows; MICRO rows reference a same-type MACRO.';

COMMENT ON COLUMN public.tb_categories.is_active IS
  'Whether the category is available for future operations; historical references remain valid when false.';

COMMIT;

-- 0023_align_contextual_persistence.sql [original]
BEGIN;

ALTER TABLE public.tb_pending_proposals
  ADD COLUMN actor_member_id UUID,
  ADD COLUMN source public.expense_source;

ALTER TABLE public.tb_agent_category_drafts
  ADD COLUMN source public.expense_source;

UPDATE public.tb_pending_proposals
   SET actor_member_id = CASE
         WHEN payload ->> 'actorMemberId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
           THEN (payload ->> 'actorMemberId')::UUID
         ELSE NULL
       END,
       source = CASE payload ->> 'source'
         WHEN 'WEB' THEN 'WEB'::public.expense_source
         WHEN 'WHATSAPP' THEN 'WHATSAPP'::public.expense_source
         WHEN 'RECEIPT' THEN 'RECEIPT'::public.expense_source
         ELSE NULL
       END
 WHERE actor_member_id IS NULL
    OR source IS NULL;

UPDATE public.tb_agent_category_drafts
   SET source = CASE payload ->> 'source'
         WHEN 'WEB' THEN 'WEB'::public.expense_source
         WHEN 'WHATSAPP' THEN 'WHATSAPP'::public.expense_source
         WHEN 'RECEIPT' THEN 'RECEIPT'::public.expense_source
         ELSE NULL
       END
 WHERE source IS NULL;

CREATE OR REPLACE FUNCTION public.fn_sync_pending_proposal_context()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.actor_member_id IS NULL
     AND NEW.payload ->> 'actorMemberId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
    NEW.actor_member_id := (NEW.payload ->> 'actorMemberId')::UUID;
  END IF;

  IF NEW.source IS NULL THEN
    NEW.source := CASE NEW.payload ->> 'source'
      WHEN 'WEB' THEN 'WEB'::public.expense_source
      WHEN 'WHATSAPP' THEN 'WHATSAPP'::public.expense_source
      WHEN 'RECEIPT' THEN 'RECEIPT'::public.expense_source
      ELSE NULL
    END;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tb_pending_proposals_sync_context
BEFORE INSERT OR UPDATE OF payload, actor_member_id, source
ON public.tb_pending_proposals
FOR EACH ROW
EXECUTE FUNCTION public.fn_sync_pending_proposal_context();

DROP INDEX public.uq_tb_pending_proposals_active_conversation;

CREATE UNIQUE INDEX uq_tb_pending_proposals_active_context
  ON public.tb_pending_proposals (
    household_id,
    conversation_key,
    actor_member_id,
    source
  )
  WHERE status = 'AWAITING_CONFIRMATION'
    AND actor_member_id IS NOT NULL
    AND source IS NOT NULL;

ALTER TABLE public.tb_agent_category_drafts
  DROP CONSTRAINT uq_agent_category_drafts_context;

CREATE UNIQUE INDEX uq_agent_category_drafts_context_source
  ON public.tb_agent_category_drafts (
    household_id,
    actor_member_id,
    conversation_key,
    source
  )
  WHERE source IS NOT NULL;

COMMIT;

-- 0024_grant_category_insert_access.sql [original]
BEGIN;

GRANT INSERT
ON TABLE public.tb_categories
TO service_role;

COMMIT;

-- 0025_detach_pending_income_reference.sql [original]
BEGIN;

ALTER TABLE public.tb_pending_proposals
  DROP CONSTRAINT fk_tb_pending_proposals_income_household;

COMMIT;

-- 0026_link_users_to_supabase_auth.sql [original]
BEGIN;

ALTER TABLE public.tb_users
  ADD COLUMN auth_user_id UUID;

ALTER TABLE public.tb_users
  ADD CONSTRAINT uq_tb_users_auth_user_id UNIQUE (auth_user_id);

DO $$
BEGIN
  -- The embedded SQL test database does not provide Supabase's managed auth
  -- schema. Production Supabase instances do, so add the FK there without
  -- manufacturing an auth.users table in non-Supabase environments.
  IF to_regclass('auth.users') IS NOT NULL THEN
    ALTER TABLE public.tb_users
      ADD CONSTRAINT fk_tb_users_auth_user
      FOREIGN KEY (auth_user_id)
      REFERENCES auth.users(id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

COMMIT;

-- 0027_provision_authenticated_user.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_provision_authenticated_user(
  p_auth_user_id UUID,
  p_display_name TEXT,
  p_household_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_household_id UUID;
  v_member_id UUID;
  v_display_name TEXT := btrim(p_display_name);
  v_household_name TEXT := btrim(p_household_name);
BEGIN
  IF p_auth_user_id IS NULL
     OR v_display_name = ''
     OR v_household_name = ''
     OR length(v_display_name) > 120
     OR length(v_household_name) > 120 THEN
    RAISE EXCEPTION 'Invalid provisioning input' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tb_users (display_name, external_identifier, auth_user_id)
  VALUES (v_display_name, 'supabase:' || p_auth_user_id::TEXT, p_auth_user_id)
  ON CONFLICT (auth_user_id) DO NOTHING;

  SELECT id INTO v_user_id
    FROM public.tb_users
   WHERE auth_user_id = p_auth_user_id
   FOR UPDATE;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unable to provision application user';
  END IF;

  SELECT id INTO v_member_id
    FROM public.tb_household_members
   WHERE user_id = v_user_id
   ORDER BY created_at, id
   LIMIT 1;

  IF v_member_id IS NOT NULL THEN
    SELECT household_id INTO v_household_id
      FROM public.tb_household_members
     WHERE id = v_member_id;
    RETURN jsonb_build_object(
      'status', 'ALREADY_PROVISIONED',
      'userId', v_user_id,
      'householdId', v_household_id,
      'memberId', v_member_id
    );
  END IF;

  INSERT INTO public.tb_households (name)
  VALUES (v_household_name)
  RETURNING id INTO v_household_id;

  INSERT INTO public.tb_household_members (household_id, user_id, display_name)
  VALUES (v_household_id, v_user_id, v_display_name)
  RETURNING id INTO v_member_id;

  RETURN jsonb_build_object(
    'status', 'PROVISIONING_COMPLETED',
    'userId', v_user_id,
    'householdId', v_household_id,
    'memberId', v_member_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_provision_authenticated_user(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_provision_authenticated_user(UUID, TEXT, TEXT) TO service_role;

COMMIT;

-- 0028_create_household_for_authenticated_user.sql [original]
BEGIN;

CREATE TABLE public.tb_household_creation_idempotency (
  auth_user_id UUID NOT NULL,
  idempotency_key UUID NOT NULL,
  household_id UUID,
  member_id UUID,
  household_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pk_tb_household_creation_idempotency PRIMARY KEY (auth_user_id, idempotency_key),
  CONSTRAINT fk_tb_household_creation_idempotency_user
    FOREIGN KEY (auth_user_id) REFERENCES public.tb_users (auth_user_id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_household_creation_idempotency_household
    FOREIGN KEY (household_id) REFERENCES public.tb_households (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT fk_tb_household_creation_idempotency_member
    FOREIGN KEY (household_id, member_id)
    REFERENCES public.tb_household_members (household_id, id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);

ALTER TABLE public.tb_household_creation_idempotency ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.fn_create_household_for_authenticated_user(
  p_auth_user_id UUID,
  p_household_name TEXT,
  p_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_household_id UUID;
  v_member_id UUID;
  v_name TEXT := btrim(p_household_name);
  v_existing RECORD;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key IS NULL
     OR v_name = '' OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Invalid household input' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_user_id
    FROM public.tb_users
   WHERE auth_user_id = p_auth_user_id;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Application user not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.tb_household_creation_idempotency
    (auth_user_id, idempotency_key, household_id, member_id, household_name)
  VALUES (p_auth_user_id, p_idempotency_key, gen_random_uuid(), gen_random_uuid(), v_name)
  ON CONFLICT (auth_user_id, idempotency_key) DO NOTHING;

  SELECT * INTO v_existing
    FROM public.tb_household_creation_idempotency
   WHERE auth_user_id = p_auth_user_id AND idempotency_key = p_idempotency_key
   FOR UPDATE;

  IF v_existing.household_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.tb_households WHERE id = v_existing.household_id
  ) THEN
    RETURN jsonb_build_object(
      'householdId', v_existing.household_id,
      'householdName', v_existing.household_name,
      'memberId', v_existing.member_id,
      'idempotent', true
    );
  END IF;

  INSERT INTO public.tb_households (name) VALUES (v_name) RETURNING id INTO v_household_id;
  INSERT INTO public.tb_household_members (household_id, user_id, display_name)
  SELECT v_household_id, id, display_name FROM public.tb_users WHERE id = v_user_id
  RETURNING id INTO v_member_id;

  UPDATE public.tb_household_creation_idempotency
     SET household_id = v_household_id, member_id = v_member_id, household_name = v_name
   WHERE auth_user_id = p_auth_user_id AND idempotency_key = p_idempotency_key;

  RETURN jsonb_build_object(
    'householdId', v_household_id, 'householdName', v_name,
    'memberId', v_member_id, 'idempotent', false
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_create_household_for_authenticated_user(UUID, TEXT, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_household_for_authenticated_user(UUID, TEXT, UUID) TO service_role;

COMMIT;

-- 0029_create_household_invitations.sql [original]
BEGIN;

CREATE TABLE public.tb_household_invitations (
  id UUID CONSTRAINT pk_tb_household_invitations PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  inviter_member_id UUID NOT NULL,
  invitee_email_normalized TEXT NOT NULL,
  token_hash TEXT NOT NULL CONSTRAINT uq_tb_household_invitations_token_hash UNIQUE,
  status TEXT NOT NULL CONSTRAINT ck_tb_household_invitations_status CHECK (status IN ('PENDING', 'ACCEPTED')),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_user_id UUID,
  accepted_member_id UUID,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_household_invitations_household
    FOREIGN KEY (household_id) REFERENCES public.tb_households (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_household_invitations_inviter
    FOREIGN KEY (inviter_member_id) REFERENCES public.tb_household_members (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_household_invitations_accepted_user
    FOREIGN KEY (accepted_user_id) REFERENCES public.tb_users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_household_invitations_accepted_member
    FOREIGN KEY (household_id, accepted_member_id)
    REFERENCES public.tb_household_members (household_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_tb_household_invitations_household_status
  ON public.tb_household_invitations (household_id, status);

CREATE UNIQUE INDEX uq_tb_household_invitations_pending_email
  ON public.tb_household_invitations (household_id, invitee_email_normalized)
  WHERE status = 'PENDING';

ALTER TABLE public.tb_household_invitations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.fn_create_household_invitation(
  p_household_id UUID,
  p_inviter_member_id UUID,
  p_invitee_email_normalized TEXT,
  p_token_hash TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invitation_id UUID;
BEGIN
  IF p_household_id IS NULL OR p_inviter_member_id IS NULL
     OR p_invitee_email_normalized = '' OR p_token_hash = ''
     OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'Invalid invitation input' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.tb_household_members
    WHERE id = p_inviter_member_id AND household_id = p_household_id
  ) THEN
    RAISE EXCEPTION 'Invitation creator is not a household member' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.tb_household_invitations
   WHERE household_id = p_household_id
     AND invitee_email_normalized = p_invitee_email_normalized
     AND status = 'PENDING'
     AND expires_at <= now();

  INSERT INTO public.tb_household_invitations
    (household_id, inviter_member_id, invitee_email_normalized, token_hash, status, expires_at)
  VALUES
    (p_household_id, p_inviter_member_id, p_invitee_email_normalized, p_token_hash, 'PENDING', p_expires_at)
  ON CONFLICT (household_id, invitee_email_normalized) WHERE status = 'PENDING'
  DO NOTHING
  RETURNING id INTO v_invitation_id;

  IF v_invitation_id IS NULL THEN
    RAISE EXCEPTION 'An active invitation already exists' USING ERRCODE = '23505';
  END IF;

  RETURN jsonb_build_object('status', 'PENDING', 'invitationId', v_invitation_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation(
  p_auth_user_id UUID,
  p_email_normalized TEXT,
  p_token_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_invitation RECORD;
  v_member_id UUID;
BEGIN
  SELECT id INTO v_user_id FROM public.tb_users WHERE auth_user_id = p_auth_user_id;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Application user not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_invitation
    FROM public.tb_household_invitations
   WHERE token_hash = p_token_hash
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0003';
  END IF;

  IF v_invitation.status = 'ACCEPTED' THEN
    IF v_invitation.accepted_user_id = v_user_id THEN
      RETURN jsonb_build_object('status', 'ACCEPTED', 'alreadyAccepted', true,
        'householdId', v_invitation.household_id, 'memberId', v_invitation.accepted_member_id);
    END IF;
    RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003';
  END IF;

  IF v_invitation.expires_at <= now() THEN
    RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003';
  END IF;

  IF p_email_normalized <> v_invitation.invitee_email_normalized THEN
    RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_member_id
    FROM public.tb_household_members
   WHERE household_id = v_invitation.household_id AND user_id = v_user_id;
  IF v_member_id IS NULL THEN
    INSERT INTO public.tb_household_members (household_id, user_id, display_name)
    SELECT v_invitation.household_id, id, display_name
      FROM public.tb_users WHERE id = v_user_id
    ON CONFLICT (household_id, user_id) DO NOTHING
    RETURNING id INTO v_member_id;
    IF v_member_id IS NULL THEN
      SELECT id INTO v_member_id FROM public.tb_household_members
       WHERE household_id = v_invitation.household_id AND user_id = v_user_id;
    END IF;
  END IF;

  UPDATE public.tb_household_invitations
     SET status = 'ACCEPTED', accepted_user_id = v_user_id,
         accepted_member_id = v_member_id, accepted_at = now(), updated_at = now()
   WHERE id = v_invitation.id;

  RETURN jsonb_build_object('status', 'ACCEPTED', 'alreadyAccepted', false,
    'householdId', v_invitation.household_id, 'memberId', v_member_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ) TO service_role;
REVOKE EXECUTE ON FUNCTION public.fn_accept_household_invitation(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_accept_household_invitation(UUID, TEXT, TEXT) TO service_role;

COMMIT;

-- 0030_household_membership_lifecycle.sql [A3.21 empty-state guard]
BEGIN;

ALTER TABLE public.tb_household_members
  ADD COLUMN role TEXT,
  ADD COLUMN status TEXT;

DO $$
DECLARE
  mapping RECORD;
  household_count INTEGER;
  membership_count INTEGER;
BEGIN
  -- A3.21 rehearsal variant. Leave the historical backfill below intact.
  IF NOT EXISTS (SELECT FROM public.tb_households)
     AND NOT EXISTS (SELECT FROM public.tb_household_members) THEN
    RETURN;
  END IF;
  CREATE TEMP TABLE _household_owner_mapping(household_id UUID, member_id UUID) ON COMMIT DROP;
  INSERT INTO _household_owner_mapping VALUES
    ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000021'),
    ('0054e516-6236-4856-88f1-b8c11ee5329f','180d3596-f601-4844-9683-e46b0c21da28'),
    ('158e678a-e3fb-42cf-9b81-404c137e3b49','9f70aaf7-2140-49d4-8bb9-acb3ddde4422'),
    ('560e94bb-5869-4b5c-ba1f-0b1dffbe4756','11c9d7e3-b9ef-4b29-b484-7fbb664b8634'),
    ('013951d0-a5cb-4ad6-8780-4367338fa117','56fe1eba-505f-4ca4-8f43-a7c74ff5eb21'),
    ('ecc7d433-6dde-4bd7-ad07-f23309fc95c8','b95b73cc-7112-495e-a09a-6ceb8cf9f661');
  SELECT count(*) INTO household_count FROM public.tb_households;
  IF household_count <> 6 OR (SELECT count(*) FROM _household_owner_mapping) <> 6 THEN RAISE EXCEPTION 'Unexpected household inventory'; END IF;
  IF EXISTS (SELECT 1 FROM public.tb_households h LEFT JOIN _household_owner_mapping m ON m.household_id=h.id WHERE m.household_id IS NULL)
     OR EXISTS (SELECT 1 FROM _household_owner_mapping m LEFT JOIN public.tb_households h ON h.id=m.household_id WHERE h.id IS NULL) THEN RAISE EXCEPTION 'Incomplete household mapping'; END IF;
  IF EXISTS (SELECT 1 FROM _household_owner_mapping m LEFT JOIN public.tb_household_members x ON x.id=m.member_id AND x.household_id=m.household_id WHERE x.id IS NULL) THEN RAISE EXCEPTION 'Invalid owner membership mapping'; END IF;
  UPDATE public.tb_household_members SET role='MEMBER', status='ACTIVE';
  FOR mapping IN SELECT * FROM _household_owner_mapping LOOP
    UPDATE public.tb_household_members SET role='OWNER', status='ACTIVE' WHERE id=mapping.member_id AND household_id=mapping.household_id;
  END LOOP;
  SELECT count(*) INTO membership_count FROM public.tb_household_members WHERE role IS NULL OR status IS NULL;
  IF membership_count <> 0 THEN RAISE EXCEPTION 'Membership backfill incomplete'; END IF;
END $$;

ALTER TABLE public.tb_household_members ALTER COLUMN role SET NOT NULL, ALTER COLUMN status SET NOT NULL;
ALTER TABLE public.tb_household_members ALTER COLUMN role SET DEFAULT 'MEMBER', ALTER COLUMN status SET DEFAULT 'ACTIVE';
ALTER TABLE public.tb_household_members
  ADD CONSTRAINT ck_tb_household_members_role CHECK (role IN ('OWNER','MEMBER')),
  ADD CONSTRAINT ck_tb_household_members_status CHECK (status IN ('ACTIVE','LEFT','REMOVED'));
CREATE UNIQUE INDEX uq_tb_household_members_active_owner ON public.tb_household_members(household_id) WHERE role='OWNER' AND status='ACTIVE';

CREATE OR REPLACE FUNCTION public.fn_create_household_for_authenticated_user(p_auth_user_id UUID,p_household_name TEXT,p_idempotency_key UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user_id UUID; v_household_id UUID; v_member_id UUID; v_name TEXT:=btrim(p_household_name); v_existing RECORD;
BEGIN
  IF p_auth_user_id IS NULL OR p_idempotency_key IS NULL OR v_name='' OR length(v_name)>120 THEN RAISE EXCEPTION 'Invalid household input' USING ERRCODE='22023'; END IF;
  SELECT id INTO v_user_id FROM public.tb_users WHERE auth_user_id=p_auth_user_id;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.tb_household_creation_idempotency(auth_user_id,idempotency_key,household_id,member_id,household_name) VALUES(p_auth_user_id,p_idempotency_key,gen_random_uuid(),gen_random_uuid(),v_name) ON CONFLICT (auth_user_id,idempotency_key) DO NOTHING;
  SELECT * INTO v_existing FROM public.tb_household_creation_idempotency WHERE auth_user_id=p_auth_user_id AND idempotency_key=p_idempotency_key FOR UPDATE;
  IF v_existing.household_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.tb_households WHERE id=v_existing.household_id) THEN RETURN jsonb_build_object('householdId',v_existing.household_id,'householdName',v_existing.household_name,'memberId',v_existing.member_id,'idempotent',true); END IF;
  INSERT INTO public.tb_households(name) VALUES(v_name) RETURNING id INTO v_household_id;
  INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status) SELECT v_household_id,id,display_name,'OWNER','ACTIVE' FROM public.tb_users WHERE id=v_user_id RETURNING id INTO v_member_id;
  UPDATE public.tb_household_creation_idempotency SET household_id=v_household_id,member_id=v_member_id,household_name=v_name WHERE auth_user_id=p_auth_user_id AND idempotency_key=p_idempotency_key;
  RETURN jsonb_build_object('householdId',v_household_id,'householdName',v_name,'memberId',v_member_id,'idempotent',false);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation(p_auth_user_id UUID,p_email_normalized TEXT,p_token_hash TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user_id UUID; v_invitation RECORD; v_member_id UUID; v_existing_role TEXT;
BEGIN
  SELECT id INTO v_user_id FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user_id IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO v_invitation FROM public.tb_household_invitations WHERE token_hash=p_token_hash FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found' USING ERRCODE='P0003'; END IF;
  IF v_invitation.status='ACCEPTED' THEN IF v_invitation.accepted_user_id=v_user_id THEN RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',true,'householdId',v_invitation.household_id,'memberId',v_invitation.accepted_member_id); END IF; RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE='P0003'; END IF;
  IF v_invitation.expires_at<=now() THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE='P0003'; END IF;
  IF p_email_normalized<>v_invitation.invitee_email_normalized THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE='42501'; END IF;
  SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members WHERE household_id=v_invitation.household_id AND user_id=v_user_id FOR UPDATE;
  IF v_member_id IS NULL THEN
    INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    SELECT v_invitation.household_id,id,display_name,'MEMBER','ACTIVE' FROM public.tb_users WHERE id=v_user_id
    ON CONFLICT(household_id,user_id) DO NOTHING RETURNING id INTO v_member_id;
    IF v_member_id IS NULL THEN
      SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members WHERE household_id=v_invitation.household_id AND user_id=v_user_id FOR UPDATE;
    END IF;
  ELSIF v_existing_role <> 'OWNER' THEN
    UPDATE public.tb_household_members SET role='MEMBER',status='ACTIVE' WHERE id=v_member_id;
  END IF;
  IF v_member_id IS NULL THEN SELECT id INTO v_member_id FROM public.tb_household_members WHERE household_id=v_invitation.household_id AND user_id=v_user_id; END IF;
  UPDATE public.tb_household_invitations SET status='ACCEPTED',accepted_user_id=v_user_id,accepted_member_id=v_member_id,accepted_at=now(),updated_at=now() WHERE id=v_invitation.id;
  RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',false,'householdId',v_invitation.household_id,'memberId',v_member_id);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_transfer_household_owner(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_actor UUID; v_target RECORD;
BEGIN
  SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
  SELECT m.id INTO v_actor FROM public.tb_household_members m WHERE m.household_id=p_household_id AND m.user_id=v_user AND m.role='OWNER' AND m.status='ACTIVE' FOR UPDATE; IF v_actor IS NULL THEN RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_target FROM public.tb_household_members m WHERE m.id=p_target_member_id AND m.household_id=p_household_id FOR UPDATE; IF NOT FOUND OR v_target.status<>'ACTIVE' OR v_target.id=v_actor THEN RAISE EXCEPTION 'Invalid transfer target' USING ERRCODE='P0004'; END IF;
  UPDATE public.tb_household_members SET role='MEMBER' WHERE id=v_actor; UPDATE public.tb_household_members SET role='OWNER' WHERE id=v_target.id;
  RETURN jsonb_build_object('householdId',p_household_id,'ownerMemberId',v_target.id);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_remove_household_member(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_actor UUID; v_target RECORD;
BEGIN
 SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
 SELECT id INTO v_actor FROM public.tb_household_members WHERE household_id=p_household_id AND user_id=v_user AND role='OWNER' AND status='ACTIVE' FOR UPDATE; IF v_actor IS NULL THEN RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_target FROM public.tb_household_members WHERE id=p_target_member_id AND household_id=p_household_id FOR UPDATE; IF NOT FOUND OR v_target.role='OWNER' OR v_target.status<>'ACTIVE' THEN RAISE EXCEPTION 'Invalid removal target' USING ERRCODE='P0004'; END IF;
 UPDATE public.tb_household_members SET status='REMOVED' WHERE id=v_target.id; RETURN jsonb_build_object('memberId',v_target.id,'status','REMOVED');
END; $$;

CREATE OR REPLACE FUNCTION public.fn_leave_household(p_auth_user_id UUID,p_household_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_member RECORD;
BEGIN
 SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
 SELECT * INTO v_member FROM public.tb_household_members WHERE household_id=p_household_id AND user_id=v_user AND status='ACTIVE' FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Membership not found' USING ERRCODE='P0003'; END IF;
 IF v_member.role='OWNER' THEN RAISE EXCEPTION 'Owner must transfer ownership first' USING ERRCODE='P0004'; END IF;
 UPDATE public.tb_household_members SET status='LEFT' WHERE id=v_member.id; RETURN jsonb_build_object('memberId',v_member.id,'status','LEFT');
END; $$;

REVOKE EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID), public.fn_remove_household_member(UUID,UUID,UUID), public.fn_leave_household(UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID), public.fn_remove_household_member(UUID,UUID,UUID), public.fn_leave_household(UUID,UUID) TO service_role;
COMMIT;

-- 0031_create_notifications.sql [original]
BEGIN;

CREATE TABLE public.tb_notifications (
  id UUID CONSTRAINT pk_tb_notifications PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL,
  household_id UUID NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_entity_type TEXT,
  source_entity_id UUID,
  deduplication_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT fk_tb_notifications_recipient_user
    FOREIGN KEY (recipient_user_id)
    REFERENCES public.tb_users (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION,
  CONSTRAINT fk_tb_notifications_household
    FOREIGN KEY (household_id)
    REFERENCES public.tb_households (id)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION
);

CREATE INDEX idx_tb_notifications_recipient_created_at
  ON public.tb_notifications (recipient_user_id, created_at DESC);

CREATE INDEX idx_tb_notifications_recipient_unread
  ON public.tb_notifications (recipient_user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX idx_tb_notifications_household_created_at
  ON public.tb_notifications (household_id, created_at DESC);

CREATE UNIQUE INDEX uq_tb_notifications_recipient_deduplication_key
  ON public.tb_notifications (recipient_user_id, deduplication_key)
  WHERE deduplication_key IS NOT NULL;

ALTER TABLE public.tb_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.tb_notifications FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.tb_notifications TO service_role;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, UPDATE (read_at) ON TABLE public.tb_notifications TO authenticated;

    EXECUTE $policy$
      CREATE POLICY tb_notifications_select_own
        ON public.tb_notifications
        FOR SELECT
        TO authenticated
        USING (
          EXISTS (
            SELECT 1
              FROM public.tb_users
             WHERE public.tb_users.id = recipient_user_id
               AND public.tb_users.auth_user_id =
                 NULLIF(current_setting('request.jwt.claim.sub', true), '')::UUID
          )
        )
    $policy$;

    EXECUTE $policy$
      CREATE POLICY tb_notifications_update_read_at_own
        ON public.tb_notifications
        FOR UPDATE
        TO authenticated
        USING (
          EXISTS (
            SELECT 1
              FROM public.tb_users
             WHERE public.tb_users.id = recipient_user_id
               AND public.tb_users.auth_user_id =
                 NULLIF(current_setting('request.jwt.claim.sub', true), '')::UUID
          )
        )
        WITH CHECK (
          EXISTS (
            SELECT 1
              FROM public.tb_users
             WHERE public.tb_users.id = recipient_user_id
               AND public.tb_users.auth_user_id =
                 NULLIF(current_setting('request.jwt.claim.sub', true), '')::UUID
          )
        )
    $policy$;
  END IF;
END;
$$;

COMMIT;

-- 0032_integrate_household_notifications.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_create_household_invitation(
  p_household_id UUID, p_inviter_member_id UUID, p_invitee_email_normalized TEXT,
  p_token_hash TEXT, p_expires_at TIMESTAMPTZ
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invitation_id UUID;
  v_recipient_user_id UUID;
  v_household_name TEXT;
  v_inviter_name TEXT;
BEGIN
  IF p_household_id IS NULL OR p_inviter_member_id IS NULL
     OR p_invitee_email_normalized = '' OR p_token_hash = ''
     OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'Invalid invitation input' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tb_household_members
    WHERE id = p_inviter_member_id AND household_id = p_household_id) THEN
    RAISE EXCEPTION 'Invitation creator is not a household member' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.tb_household_invitations
   WHERE household_id = p_household_id AND invitee_email_normalized = p_invitee_email_normalized
     AND status = 'PENDING' AND expires_at <= now();
  INSERT INTO public.tb_household_invitations
    (household_id, inviter_member_id, invitee_email_normalized, token_hash, status, expires_at)
  VALUES (p_household_id, p_inviter_member_id, p_invitee_email_normalized, p_token_hash, 'PENDING', p_expires_at)
  ON CONFLICT (household_id, invitee_email_normalized) WHERE status = 'PENDING'
  DO NOTHING RETURNING id INTO v_invitation_id;
  IF v_invitation_id IS NULL THEN
    RAISE EXCEPTION 'An active invitation already exists' USING ERRCODE = '23505';
  END IF;

  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'SELECT u.id FROM public.tb_users u JOIN auth.users a ON a.id = u.auth_user_id WHERE lower(a.email) = $1'
      INTO v_recipient_user_id USING p_invitee_email_normalized;
  END IF;
  SELECT h.name, m.display_name INTO v_household_name, v_inviter_name
    FROM public.tb_households h JOIN public.tb_household_members m ON m.id = p_inviter_member_id
   WHERE h.id = p_household_id;
  IF v_recipient_user_id IS NOT NULL THEN
    INSERT INTO public.tb_notifications
      (recipient_user_id, household_id, type, title, body, metadata, source_entity_type, source_entity_id, deduplication_key)
    VALUES (v_recipient_user_id, p_household_id, 'HOUSEHOLD_INVITATION_RECEIVED', 'Nueva invitación',
      coalesce(v_inviter_name, 'Un miembro') || ' te invitó a ' || coalesce(v_household_name, 'un household'),
      jsonb_build_object('invitationId', v_invitation_id), 'HOUSEHOLD_INVITATION', v_invitation_id,
      'invitation:' || v_invitation_id || ':received');
  END IF;
  RETURN jsonb_build_object('status', 'PENDING', 'invitationId', v_invitation_id);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation(
  p_auth_user_id UUID, p_email_normalized TEXT, p_token_hash TEXT
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user_id UUID; v_invitation RECORD; v_member_id UUID; v_existing_role TEXT;
  v_inviter_user_id UUID; v_inviter_name TEXT; v_acceptor_name TEXT; v_household_name TEXT;
BEGIN
  SELECT id, display_name INTO v_user_id, v_acceptor_name FROM public.tb_users WHERE auth_user_id = p_auth_user_id;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_invitation FROM public.tb_household_invitations WHERE token_hash = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0003'; END IF;
  IF v_invitation.status = 'ACCEPTED' THEN
    IF v_invitation.accepted_user_id = v_user_id THEN
      RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',true,'householdId',v_invitation.household_id,'memberId',v_invitation.accepted_member_id);
    END IF;
    RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003';
  END IF;
  IF v_invitation.expires_at <= now() THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003'; END IF;
  IF p_email_normalized <> v_invitation.invitee_email_normalized THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = '42501'; END IF;
  SELECT m.user_id, u.display_name INTO v_inviter_user_id, v_inviter_name
    FROM public.tb_household_members m JOIN public.tb_users u ON u.id = m.user_id
   WHERE m.id = v_invitation.inviter_member_id;
  SELECT name INTO v_household_name FROM public.tb_households WHERE id = v_invitation.household_id;
  SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members
   WHERE household_id = v_invitation.household_id AND user_id = v_user_id FOR UPDATE;
  IF v_member_id IS NULL THEN
    INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    SELECT v_invitation.household_id,id,display_name,'MEMBER','ACTIVE' FROM public.tb_users WHERE id=v_user_id
    ON CONFLICT(household_id,user_id) DO NOTHING RETURNING id INTO v_member_id;
    IF v_member_id IS NULL THEN
      SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members
       WHERE household_id=v_invitation.household_id AND user_id=v_user_id FOR UPDATE;
    END IF;
  ELSIF v_existing_role <> 'OWNER' THEN
    UPDATE public.tb_household_members SET role='MEMBER',status='ACTIVE' WHERE id=v_member_id;
  END IF;
  IF v_member_id IS NULL THEN SELECT id INTO v_member_id FROM public.tb_household_members WHERE household_id=v_invitation.household_id AND user_id=v_user_id; END IF;
  UPDATE public.tb_household_invitations SET status='ACCEPTED',accepted_user_id=v_user_id,accepted_member_id=v_member_id,accepted_at=now(),updated_at=now() WHERE id=v_invitation.id;
  INSERT INTO public.tb_notifications
    (recipient_user_id, household_id, type, title, body, metadata, source_entity_type, source_entity_id, deduplication_key)
  VALUES (v_inviter_user_id, v_invitation.household_id, 'HOUSEHOLD_INVITATION_ACCEPTED', 'Invitación aceptada',
    coalesce(v_acceptor_name, 'Un usuario') || ' aceptó tu invitación a ' || coalesce(v_household_name, 'un household'),
    jsonb_build_object('invitationId', v_invitation.id, 'acceptedMemberId', v_member_id), 'HOUSEHOLD_INVITATION', v_invitation.id,
    'invitation:' || v_invitation.id || ':accepted');
  RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',false,'householdId',v_invitation.household_id,'memberId',v_member_id);
END; $$;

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
 VALUES(v_target.user_id,p_household_id,'HOUSEHOLD_MEMBER_REMOVED','Fuiste removido','Ya no formas parte de '||coalesce(v_household_name,'este household'),jsonb_build_object('removedMemberId',v_target.id),'HOUSEHOLD_MEMBER',v_target.id,'membership:'||v_target.id||':removed');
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
 VALUES(v_owner_user,p_household_id,'HOUSEHOLD_MEMBER_LEFT','Un miembro salió',coalesce(v_actor_name,'Un miembro')||' salió de '||coalesce(v_household_name,'este household'),jsonb_build_object('leftMemberId',v_member.id),'HOUSEHOLD_MEMBER',v_member.id,'membership:'||v_member.id||':left');
 RETURN jsonb_build_object('memberId',v_member.id,'status','LEFT');
END; $$;

CREATE OR REPLACE FUNCTION public.fn_transfer_household_owner(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_actor UUID; v_target RECORD; v_previous_owner_user UUID; v_new_owner_user UUID; v_previous_name TEXT; v_target_name TEXT; v_household_name TEXT; v_key TEXT;
BEGIN
 SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id; IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
 SELECT m.id,m.user_id,u.display_name INTO v_actor,v_previous_owner_user,v_previous_name FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id WHERE m.household_id=p_household_id AND m.user_id=v_user AND m.role='OWNER' AND m.status='ACTIVE' FOR UPDATE; IF v_actor IS NULL THEN RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501'; END IF;
 SELECT m.*,u.display_name INTO v_target FROM public.tb_household_members m JOIN public.tb_users u ON u.id=m.user_id WHERE m.id=p_target_member_id AND m.household_id=p_household_id FOR UPDATE; IF NOT FOUND OR v_target.status<>'ACTIVE' OR v_target.id=v_actor THEN RAISE EXCEPTION 'Invalid transfer target' USING ERRCODE='P0004'; END IF;
 v_new_owner_user := v_target.user_id; v_target_name := v_target.display_name;
 SELECT name INTO v_household_name FROM public.tb_households WHERE id=p_household_id;
 UPDATE public.tb_household_members SET role='MEMBER' WHERE id=v_actor; UPDATE public.tb_household_members SET role='OWNER' WHERE id=v_target.id;
 v_key := 'ownership:'||p_household_id||':'||v_actor||':'||v_target.id;
 INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
 VALUES(v_previous_owner_user,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ya no eres owner de '||coalesce(v_household_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
 INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
 VALUES(v_new_owner_user,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ahora eres owner de '||coalesce(v_household_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
 RETURN jsonb_build_object('householdId',p_household_id,'ownerMemberId',v_target.id);
END; $$;

REVOKE EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID,UUID,TEXT,TEXT,TIMESTAMPTZ), public.fn_accept_household_invitation(UUID,TEXT,TEXT), public.fn_transfer_household_owner(UUID,UUID,UUID), public.fn_remove_household_member(UUID,UUID,UUID), public.fn_leave_household(UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID,UUID,TEXT,TEXT,TIMESTAMPTZ), public.fn_accept_household_invitation(UUID,TEXT,TEXT), public.fn_transfer_household_owner(UUID,UUID,UUID), public.fn_remove_household_member(UUID,UUID,UUID), public.fn_leave_household(UUID,UUID) TO service_role;

COMMIT;

-- 0033_accept_household_invitation_by_id.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation_internal(
  p_auth_user_id UUID, p_email_normalized TEXT, p_token_hash TEXT DEFAULT NULL, p_invitation_id UUID DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user_id UUID; v_invitation RECORD; v_member_id UUID; v_existing_role TEXT;
  v_inviter_user_id UUID; v_inviter_name TEXT; v_acceptor_name TEXT; v_household_name TEXT;
BEGIN
  SELECT id, display_name INTO v_user_id, v_acceptor_name FROM public.tb_users WHERE auth_user_id = p_auth_user_id;
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE = 'P0002'; END IF;
  IF p_invitation_id IS NOT NULL THEN
    SELECT * INTO v_invitation FROM public.tb_household_invitations WHERE id = p_invitation_id FOR UPDATE;
  ELSE
    SELECT * INTO v_invitation FROM public.tb_household_invitations WHERE token_hash = p_token_hash FOR UPDATE;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found' USING ERRCODE = 'P0003'; END IF;
  IF v_invitation.status = 'ACCEPTED' THEN
    IF v_invitation.accepted_user_id = v_user_id THEN
      RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',true,'householdId',v_invitation.household_id,'memberId',v_invitation.accepted_member_id);
    END IF;
    RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003';
  END IF;
  IF v_invitation.expires_at <= now() THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = 'P0003'; END IF;
  IF p_email_normalized <> v_invitation.invitee_email_normalized THEN RAISE EXCEPTION 'Invitation is no longer available' USING ERRCODE = '42501'; END IF;
  SELECT m.user_id, u.display_name INTO v_inviter_user_id, v_inviter_name
    FROM public.tb_household_members m JOIN public.tb_users u ON u.id = m.user_id WHERE m.id = v_invitation.inviter_member_id;
  SELECT name INTO v_household_name FROM public.tb_households WHERE id = v_invitation.household_id;
  SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members
   WHERE household_id = v_invitation.household_id AND user_id = v_user_id FOR UPDATE;
  IF v_member_id IS NULL THEN
    INSERT INTO public.tb_household_members(household_id,user_id,display_name,role,status)
    SELECT v_invitation.household_id,id,display_name,'MEMBER','ACTIVE' FROM public.tb_users WHERE id=v_user_id
    ON CONFLICT(household_id,user_id) DO NOTHING RETURNING id INTO v_member_id;
    IF v_member_id IS NULL THEN
      SELECT id, role INTO v_member_id, v_existing_role FROM public.tb_household_members
       WHERE household_id=v_invitation.household_id AND user_id=v_user_id FOR UPDATE;
    END IF;
  ELSIF v_existing_role <> 'OWNER' THEN
    UPDATE public.tb_household_members SET role='MEMBER',status='ACTIVE' WHERE id=v_member_id;
  END IF;
  IF v_member_id IS NULL THEN SELECT id INTO v_member_id FROM public.tb_household_members WHERE household_id=v_invitation.household_id AND user_id=v_user_id; END IF;
  UPDATE public.tb_household_invitations SET status='ACCEPTED',accepted_user_id=v_user_id,accepted_member_id=v_member_id,accepted_at=now(),updated_at=now() WHERE id=v_invitation.id;
  INSERT INTO public.tb_notifications
    (recipient_user_id, household_id, type, title, body, metadata, source_entity_type, source_entity_id, deduplication_key)
  VALUES (v_inviter_user_id, v_invitation.household_id, 'HOUSEHOLD_INVITATION_ACCEPTED', 'Invitación aceptada',
    coalesce(v_acceptor_name, 'Un usuario') || ' aceptó tu invitación a ' || coalesce(v_household_name, 'un household'),
    jsonb_build_object('invitationId', v_invitation.id, 'acceptedMemberId', v_member_id), 'HOUSEHOLD_INVITATION', v_invitation.id,
    'invitation:' || v_invitation.id || ':accepted');
  RETURN jsonb_build_object('status','ACCEPTED','alreadyAccepted',false,'householdId',v_invitation.household_id,'memberId',v_member_id);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation(p_auth_user_id UUID, p_email_normalized TEXT, p_token_hash TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN public.fn_accept_household_invitation_internal(p_auth_user_id, p_email_normalized, p_token_hash, NULL);
END; $$;

CREATE OR REPLACE FUNCTION public.fn_accept_household_invitation_by_id(p_auth_user_id UUID, p_invitation_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email TEXT;
BEGIN
  SELECT lower(a.email) INTO v_email FROM auth.users a JOIN public.tb_users u ON u.auth_user_id = a.id WHERE a.id = p_auth_user_id;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE = 'P0002'; END IF;
  RETURN public.fn_accept_household_invitation_internal(p_auth_user_id, v_email, NULL, p_invitation_id);
END; $$;

REVOKE EXECUTE ON FUNCTION public.fn_accept_household_invitation_internal(UUID,TEXT,TEXT,UUID), public.fn_accept_household_invitation_by_id(UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_accept_household_invitation_internal(UUID,TEXT,TEXT,UUID), public.fn_accept_household_invitation_by_id(UUID,UUID) TO service_role;

COMMIT;

-- 0034_idempotent_household_owner_transfer.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_transfer_household_owner(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_user UUID; v_actor RECORD; v_target RECORD; v_household_name TEXT; v_key TEXT;
  v_previous_owner_user UUID; v_new_owner_user UUID;
BEGIN
  SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id;
  IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;

  PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;

  SELECT m.id,m.user_id,m.role,m.status,u.display_name
    INTO v_actor
    FROM public.tb_household_members m
    JOIN public.tb_users u ON u.id=m.user_id
   WHERE m.household_id=p_household_id AND m.user_id=v_user
   FOR UPDATE;

  SELECT m.id,m.user_id,m.role,m.status,u.display_name
    INTO v_target
    FROM public.tb_household_members m
    JOIN public.tb_users u ON u.id=m.user_id
   WHERE m.id=p_target_member_id AND m.household_id=p_household_id
   FOR UPDATE;

  IF v_actor.id IS NULL THEN RAISE EXCEPTION 'Not household member' USING ERRCODE='P0003'; END IF;

  IF v_actor.role='OWNER' AND v_actor.status='ACTIVE' THEN
    IF v_target.id IS NULL OR v_target.status<>'ACTIVE' OR v_target.role<>'MEMBER' OR v_target.id=v_actor.id THEN
      RAISE EXCEPTION 'Invalid transfer target' USING ERRCODE='P0004';
    END IF;

    v_previous_owner_user := v_actor.user_id;
    v_new_owner_user := v_target.user_id;
    SELECT name INTO v_household_name FROM public.tb_households WHERE id=p_household_id;
    UPDATE public.tb_household_members SET role='MEMBER' WHERE id=v_actor.id;
    UPDATE public.tb_household_members SET role='OWNER' WHERE id=v_target.id;
    v_key := 'ownership:'||p_household_id||':'||v_actor.id||':'||v_target.id;
    INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
    VALUES(v_previous_owner_user,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ya no eres owner de '||coalesce(v_household_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor.id,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
    INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
    VALUES(v_new_owner_user,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ahora eres owner de '||coalesce(v_household_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor.id,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
    RETURN jsonb_build_object('householdId',p_household_id,'ownerMemberId',v_target.id);
  END IF;

  IF v_actor.role='MEMBER' AND v_actor.status='ACTIVE'
     AND v_target.id IS NOT NULL AND v_target.role='OWNER' AND v_target.status='ACTIVE' THEN
    IF EXISTS (
      SELECT 1 FROM public.tb_notifications n
       WHERE n.household_id=p_household_id
         AND n.type='HOUSEHOLD_OWNERSHIP_TRANSFERRED'
         AND n.source_entity_type='HOUSEHOLD'
         AND n.source_entity_id=p_household_id
         AND n.metadata->>'previousOwnerMemberId'=v_actor.id::TEXT
         AND n.metadata->>'newOwnerMemberId'=v_target.id::TEXT
    ) THEN
      RETURN jsonb_build_object('householdId',p_household_id,'ownerMemberId',v_target.id);
    END IF;
  END IF;

  RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501';
END; $$;

REVOKE EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID) TO service_role;

COMMIT;

-- 0035_household_owner_transfer_idempotency.sql [original]
BEGIN;

CREATE TABLE public.tb_household_owner_transfer_operations (
  id UUID CONSTRAINT pk_tb_household_owner_transfer_operations PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id UUID NOT NULL,
  actor_member_id UUID NOT NULL,
  target_member_id UUID NOT NULL,
  idempotency_key UUID NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_owner_transfer_ops_household FOREIGN KEY (household_id) REFERENCES public.tb_households(id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_owner_transfer_ops_actor FOREIGN KEY (household_id, actor_member_id) REFERENCES public.tb_household_members(household_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_tb_owner_transfer_ops_target FOREIGN KEY (household_id, target_member_id) REFERENCES public.tb_household_members(household_id, id) ON DELETE RESTRICT,
  CONSTRAINT uq_tb_owner_transfer_ops_household_key UNIQUE (household_id, idempotency_key)
);

CREATE OR REPLACE FUNCTION public.fn_transfer_household_owner(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID,p_idempotency_key UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_user UUID; v_actor RECORD; v_target RECORD; v_existing RECORD; v_result JSONB; v_name TEXT; v_key TEXT;
BEGIN
  SELECT id INTO v_user FROM public.tb_users WHERE auth_user_id=p_auth_user_id;
  IF v_user IS NULL THEN RAISE EXCEPTION 'Application user not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Household not found' USING ERRCODE='P0003'; END IF;
  SELECT m.id,m.user_id,m.role,m.status INTO v_actor
    FROM public.tb_household_members m
   WHERE m.household_id=p_household_id AND m.user_id=v_user
   FOR UPDATE;
  IF v_actor.id IS NULL THEN RAISE EXCEPTION 'Not household member' USING ERRCODE='P0003'; END IF;
  SELECT * INTO v_existing FROM public.tb_household_owner_transfer_operations WHERE household_id=p_household_id AND idempotency_key=p_idempotency_key FOR UPDATE;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.actor_member_id<>v_actor.id OR v_existing.target_member_id<>p_target_member_id THEN
      RAISE EXCEPTION 'Idempotency key conflict' USING ERRCODE='P0004';
    END IF;
    RETURN v_existing.result;
  END IF;
  SELECT m.id,m.user_id,m.role,m.status INTO v_target FROM public.tb_household_members m WHERE m.id=p_target_member_id AND m.household_id=p_household_id FOR UPDATE;
  IF v_actor.role<>'OWNER' OR v_actor.status<>'ACTIVE' THEN RAISE EXCEPTION 'Not household owner' USING ERRCODE='42501'; END IF;
  IF v_target.id IS NULL OR v_target.role<>'MEMBER' OR v_target.status<>'ACTIVE' OR v_target.id=v_actor.id THEN RAISE EXCEPTION 'Invalid transfer target' USING ERRCODE='P0004'; END IF;
  SELECT name INTO v_name FROM public.tb_households WHERE id=p_household_id;
  UPDATE public.tb_household_members SET role='MEMBER' WHERE id=v_actor.id;
  UPDATE public.tb_household_members SET role='OWNER' WHERE id=v_target.id;
  v_result:=jsonb_build_object('householdId',p_household_id,'ownerMemberId',v_target.id);
  v_key:='ownership:'||p_household_id||':'||p_idempotency_key;
  INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
  VALUES(v_actor.user_id,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ya no eres owner de '||coalesce(v_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor.id,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
  INSERT INTO public.tb_notifications(recipient_user_id,household_id,type,title,body,metadata,source_entity_type,source_entity_id,deduplication_key)
  VALUES(v_target.user_id,p_household_id,'HOUSEHOLD_OWNERSHIP_TRANSFERRED','Ownership transferido','Ahora eres owner de '||coalesce(v_name,'este household'),jsonb_build_object('previousOwnerMemberId',v_actor.id,'newOwnerMemberId',v_target.id),'HOUSEHOLD',p_household_id,v_key);
  INSERT INTO public.tb_household_owner_transfer_operations(household_id,actor_member_id,target_member_id,idempotency_key,result) VALUES(p_household_id,v_actor.id,v_target.id,p_idempotency_key,v_result);
  RETURN v_result;
END; $$;

CREATE OR REPLACE FUNCTION public.fn_transfer_household_owner(p_auth_user_id UUID,p_household_id UUID,p_target_member_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN public.fn_transfer_household_owner(p_auth_user_id,p_household_id,p_target_member_id,gen_random_uuid());
END; $$;

ALTER TABLE public.tb_household_owner_transfer_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tb_household_owner_transfer_operations FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID,UUID), public.fn_transfer_household_owner(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_transfer_household_owner(UUID,UUID,UUID,UUID), public.fn_transfer_household_owner(UUID,UUID,UUID) TO service_role;

COMMIT;

-- 0036_grant_household_invitations_service_role_select.sql [original]
BEGIN;

GRANT SELECT ON TABLE public.tb_household_invitations TO service_role;

COMMIT;

-- 0037_enable_notifications_realtime.sql [original]
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'tb_notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime
      ADD TABLE public.tb_notifications;
  END IF;
END;
$$;

-- 0038_household_invitation_idempotency.sql [original]
BEGIN;

ALTER TABLE public.tb_household_invitations
  ADD COLUMN creator_user_id UUID REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  ADD COLUMN idempotency_key UUID,
  ADD CONSTRAINT ck_tb_invitations_correlation_pair CHECK (
    (creator_user_id IS NULL AND idempotency_key IS NULL) OR
    (creator_user_id IS NOT NULL AND idempotency_key IS NOT NULL)
  );
CREATE UNIQUE INDEX uq_tb_invitations_actor_key
  ON public.tb_household_invitations(creator_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Preserve the historical RPC signature, but never lazily delete correlated rows.
CREATE OR REPLACE FUNCTION public.fn_create_household_invitation(
  p_household_id UUID, p_inviter_member_id UUID, p_invitee_email_normalized TEXT,
  p_token_hash TEXT, p_expires_at TIMESTAMPTZ
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invitation_id UUID; v_recipient_user_id UUID;
  v_household_name TEXT; v_inviter_name TEXT;
BEGIN
  IF p_household_id IS NULL OR p_inviter_member_id IS NULL
     OR p_invitee_email_normalized IS NULL OR p_invitee_email_normalized = ''
     OR p_token_hash IS NULL OR p_token_hash = '' OR p_expires_at IS NULL OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'Invalid invitation input' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tb_household_members
    WHERE id = p_inviter_member_id AND household_id = p_household_id) THEN
    RAISE EXCEPTION 'Invitation creator is not a household member' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.tb_household_invitations
   WHERE household_id = p_household_id AND invitee_email_normalized = p_invitee_email_normalized
     AND status = 'PENDING' AND expires_at <= now() AND idempotency_key IS NULL;
  INSERT INTO public.tb_household_invitations
    (household_id, inviter_member_id, invitee_email_normalized, token_hash, status, expires_at)
  VALUES (p_household_id, p_inviter_member_id, p_invitee_email_normalized, p_token_hash, 'PENDING', p_expires_at)
  ON CONFLICT (household_id, invitee_email_normalized) WHERE status = 'PENDING'
  DO NOTHING RETURNING id INTO v_invitation_id;
  IF v_invitation_id IS NULL THEN
    RAISE EXCEPTION 'An active invitation already exists' USING ERRCODE = '23505';
  END IF;
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'SELECT u.id FROM public.tb_users u JOIN auth.users a ON a.id = u.auth_user_id WHERE lower(a.email) = $1'
      INTO v_recipient_user_id USING p_invitee_email_normalized;
  END IF;
  SELECT h.name, m.display_name INTO v_household_name, v_inviter_name
    FROM public.tb_households h JOIN public.tb_household_members m ON m.id = p_inviter_member_id
   WHERE h.id = p_household_id;
  IF v_recipient_user_id IS NOT NULL THEN
    INSERT INTO public.tb_notifications
      (recipient_user_id, household_id, type, title, body, metadata, source_entity_type, source_entity_id, deduplication_key)
    VALUES (v_recipient_user_id, p_household_id, 'HOUSEHOLD_INVITATION_RECEIVED', 'Nueva invitación',
      coalesce(v_inviter_name, 'Un miembro') || ' te invitó a ' || coalesce(v_household_name, 'un household'),
      jsonb_build_object('invitationId', v_invitation_id), 'HOUSEHOLD_INVITATION', v_invitation_id,
      'invitation:' || v_invitation_id || ':received');
  END IF;
  RETURN jsonb_build_object('status', 'PENDING', 'invitationId', v_invitation_id);
END; $$;

CREATE FUNCTION public.fn_create_household_invitation(
  p_auth_user_id UUID, p_household_id UUID, p_invitee_email_normalized TEXT,
  p_token_hash TEXT, p_expires_at TIMESTAMPTZ, p_idempotency_key UUID
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor_user_id UUID; v_member_id UUID; v_existing RECORD;
  v_invitation_id UUID; v_recipient_user_id UUID; v_email TEXT;
  v_household_name TEXT; v_inviter_name TEXT; v_result JSONB;
BEGIN
  v_email := lower(btrim(p_invitee_email_normalized));
  IF p_auth_user_id IS NULL OR p_household_id IS NULL OR v_email IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Invalid invitation input' USING ERRCODE = '22023';
  END IF;
  -- Serialize an actor's operations across households, including equal-key retries.
  SELECT id INTO v_actor_user_id FROM public.tb_users
   WHERE auth_user_id = p_auth_user_id FOR UPDATE;
  IF v_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'Application user unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_member_id FROM public.tb_household_members
   WHERE user_id = v_actor_user_id AND household_id = p_household_id AND status = 'ACTIVE'
   FOR UPDATE;
  IF v_member_id IS NULL THEN
    RAISE EXCEPTION 'Invitation access unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.tb_household_invitations
     WHERE creator_user_id = v_actor_user_id AND idempotency_key = p_idempotency_key FOR UPDATE;
    IF FOUND THEN
      IF v_existing.household_id <> p_household_id OR v_existing.invitee_email_normalized <> v_email THEN
        RAISE EXCEPTION 'Idempotency key conflict' USING ERRCODE = 'P0004';
      END IF;
      RETURN jsonb_build_object('outcome', 'RECOVERED', 'status', v_existing.status, 'invitationId', v_existing.id);
    END IF;
    -- Read-only recovery probe; absence never reserves a key or writes a resource.
    IF p_token_hash IS NULL AND p_expires_at IS NULL THEN
      RETURN jsonb_build_object('outcome', 'NEEDS_CREATION');
    END IF;
  ELSE
    v_result := public.fn_create_household_invitation(p_household_id, v_member_id, v_email, p_token_hash, p_expires_at);
    RETURN v_result || jsonb_build_object('outcome', 'CREATED');
  END IF;
  IF p_token_hash IS NULL OR p_token_hash = '' OR p_expires_at IS NULL OR p_expires_at <= now() THEN
    RAISE EXCEPTION 'Invalid invitation input' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.tb_household_invitations
   WHERE household_id = p_household_id AND invitee_email_normalized = v_email
     AND status = 'PENDING' AND expires_at <= now() AND idempotency_key IS NULL;
  INSERT INTO public.tb_household_invitations
    (household_id, inviter_member_id, invitee_email_normalized, token_hash, status, expires_at, creator_user_id, idempotency_key)
  VALUES (p_household_id, v_member_id, v_email, p_token_hash, 'PENDING', p_expires_at, v_actor_user_id, p_idempotency_key)
  RETURNING id INTO v_invitation_id;
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE 'SELECT u.id FROM public.tb_users u JOIN auth.users a ON a.id = u.auth_user_id WHERE lower(a.email) = $1'
      INTO v_recipient_user_id USING v_email;
  END IF;
  SELECT h.name, m.display_name INTO v_household_name, v_inviter_name
    FROM public.tb_households h JOIN public.tb_household_members m ON m.id = v_member_id
   WHERE h.id = p_household_id;
  IF v_recipient_user_id IS NOT NULL THEN
    INSERT INTO public.tb_notifications
      (recipient_user_id, household_id, type, title, body, metadata, source_entity_type, source_entity_id, deduplication_key)
    VALUES (v_recipient_user_id, p_household_id, 'HOUSEHOLD_INVITATION_RECEIVED', 'Nueva invitación',
      coalesce(v_inviter_name, 'Un miembro') || ' te invitó a ' || coalesce(v_household_name, 'un household'),
      jsonb_build_object('invitationId', v_invitation_id), 'HOUSEHOLD_INVITATION', v_invitation_id,
      'invitation:' || v_invitation_id || ':received');
  END IF;
  RETURN jsonb_build_object('outcome', 'CREATED', 'status', 'PENDING', 'invitationId', v_invitation_id);
END; $$;

REVOKE EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID,UUID,TEXT,TEXT,TIMESTAMPTZ,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_create_household_invitation(UUID,UUID,TEXT,TEXT,TIMESTAMPTZ,UUID) TO service_role;

COMMIT;

-- 0039_fix_notifications_realtime_select_policy.sql [original]
BEGIN;

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'
  ) THEN
    EXECUTE $create$
      CREATE FUNCTION public.fn_notifications_current_user_id()
      RETURNS UUID
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = ''
      AS $function$
        SELECT u.id
        FROM public.tb_users AS u
        WHERE u.auth_user_id = (SELECT auth.uid());
      $function$;
    $create$;

    REVOKE ALL
      ON FUNCTION public.fn_notifications_current_user_id()
      FROM PUBLIC;

    GRANT EXECUTE
      ON FUNCTION public.fn_notifications_current_user_id()
      TO authenticated;

    ALTER POLICY tb_notifications_select_own
      ON public.tb_notifications
      USING (
        recipient_user_id =
          (SELECT public.fn_notifications_current_user_id())
      );
  END IF;
END;
$migration$;

COMMIT;

-- 0040_whatsapp_persistent_household_selection.sql [original]
BEGIN;

CREATE TABLE public.tb_whatsapp_user_contexts (
  user_id UUID CONSTRAINT pk_tb_whatsapp_user_contexts PRIMARY KEY
    REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  selected_household_id UUID,
  selected_member_id UUID,
  menu_household_ids UUID[],
  menu_phone_number_id TEXT,
  menu_expires_at TIMESTAMPTZ,
  processing_lease_id UUID,
  processing_epoch BIGINT NOT NULL DEFAULT 0,
  processing_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_tb_whatsapp_user_contexts_membership
    FOREIGN KEY (selected_household_id, selected_member_id)
    REFERENCES public.tb_household_members(household_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ck_tb_whatsapp_user_contexts_selection_pair
    CHECK ((selected_household_id IS NULL) = (selected_member_id IS NULL)),
  CONSTRAINT ck_tb_whatsapp_user_contexts_menu_pair
    CHECK (
      (menu_household_ids IS NULL AND menu_phone_number_id IS NULL AND menu_expires_at IS NULL)
      OR
      (menu_household_ids IS NOT NULL AND cardinality(menu_household_ids) > 1
       AND menu_phone_number_id IS NOT NULL AND menu_expires_at IS NOT NULL)
    ),
  CONSTRAINT ck_tb_whatsapp_user_contexts_lease_pair
    CHECK ((processing_lease_id IS NULL) = (processing_expires_at IS NULL)),
  CONSTRAINT ck_tb_whatsapp_user_contexts_epoch
    CHECK (processing_epoch >= 0)
);

ALTER TABLE public.tb_whatsapp_user_contexts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tb_whatsapp_user_contexts FROM PUBLIC;
REVOKE ALL ON TABLE public.tb_whatsapp_user_contexts FROM service_role;
DO $$
DECLARE
  application_role TEXT;
BEGIN
  FOR application_role IN
    SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  LOOP
    EXECUTE format(
      'REVOKE ALL ON TABLE public.tb_whatsapp_user_contexts FROM %I',
      application_role
    );
  END LOOP;
END;
$$;
GRANT SELECT, INSERT, UPDATE ON TABLE public.tb_whatsapp_user_contexts TO service_role;

CREATE FUNCTION public.fn_acquire_whatsapp_context_lease(
  p_user_id UUID,
  p_lease_id UUID,
  p_lease_seconds INTEGER DEFAULT 120
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  acquired_epoch BIGINT;
BEGIN
  IF p_user_id IS NULL OR p_lease_id IS NULL
     OR p_lease_seconds < 30 OR p_lease_seconds > 300 THEN
    RAISE EXCEPTION 'Invalid WhatsApp context lease input' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tb_whatsapp_user_contexts(user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.tb_whatsapp_user_contexts
     SET processing_lease_id = p_lease_id,
         processing_epoch = processing_epoch + 1,
         processing_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         updated_at = clock_timestamp()
   WHERE user_id = p_user_id
     AND (processing_lease_id IS NULL OR processing_expires_at <= clock_timestamp())
  RETURNING processing_epoch INTO acquired_epoch;

  IF acquired_epoch IS NULL THEN
    RETURN jsonb_build_object('acquired', false, 'epoch', NULL);
  END IF;
  RETURN jsonb_build_object('acquired', true, 'epoch', acquired_epoch);
END;
$$;

CREATE FUNCTION public.fn_renew_whatsapp_context_lease(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT,
  p_lease_seconds INTEGER DEFAULT 120
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  UPDATE public.tb_whatsapp_user_contexts
     SET processing_expires_at = clock_timestamp() + make_interval(secs => p_lease_seconds),
         updated_at = clock_timestamp()
   WHERE user_id = p_user_id
     AND processing_lease_id = p_lease_id
     AND processing_epoch = p_lease_epoch
     AND processing_expires_at > clock_timestamp()
     AND p_lease_seconds BETWEEN 30 AND 300;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fn_release_whatsapp_context_lease(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  UPDATE public.tb_whatsapp_user_contexts
     SET processing_lease_id = NULL,
         processing_expires_at = NULL,
         updated_at = clock_timestamp()
   WHERE user_id = p_user_id
     AND processing_lease_id = p_lease_id
     AND processing_epoch = p_lease_epoch;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fn_assert_whatsapp_context_lease(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS BOOLEAN
LANGUAGE sql
VOLATILE
SECURITY INVOKER
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.tb_whatsapp_user_contexts
     WHERE user_id = p_user_id
       AND processing_lease_id = p_lease_id
       AND processing_epoch = p_lease_epoch
       AND processing_expires_at > clock_timestamp()
  );
$$;

CREATE FUNCTION public.fn_transition_whatsapp_household_context(
  p_user_id UUID,
  p_phone_number_id TEXT,
  p_lease_id UUID,
  p_lease_epoch BIGINT,
  p_action TEXT,
  p_household_id UUID DEFAULT NULL,
  p_member_id UUID DEFAULT NULL,
  p_household_ids UUID[] DEFAULT NULL,
  p_option_number INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
  target_household_id UUID;
  target_member_id UUID;
BEGIN
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp context lease is no longer current' USING ERRCODE = '40001';
  END IF;

  IF p_action = 'SET_SELECTION' THEN
    SELECT id INTO target_member_id
      FROM public.tb_household_members
     WHERE household_id = p_household_id
       AND user_id = p_user_id
       AND id = p_member_id
       AND status = 'ACTIVE'
     FOR SHARE;
    IF target_member_id IS NULL THEN
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = p_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', p_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'OPEN_MENU' THEN
    IF p_phone_number_id IS NULL OR p_household_ids IS NULL
       OR cardinality(p_household_ids) < 2
       OR cardinality(p_household_ids) <> cardinality(ARRAY(SELECT DISTINCT unnest(p_household_ids)))
       OR (SELECT count(*) FROM public.tb_household_members
            WHERE user_id = p_user_id AND status = 'ACTIVE'
              AND household_id = ANY(p_household_ids)) <> cardinality(p_household_ids) THEN
      RAISE EXCEPTION 'Invalid WhatsApp household menu' USING ERRCODE = '22023';
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = p_household_ids,
           menu_phone_number_id = p_phone_number_id,
           menu_expires_at = clock_timestamp() + interval '30 minutes',
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_OPENED');
  ELSIF p_action = 'CHOOSE_OPTION' THEN
    IF context_row.menu_household_ids IS NULL
       OR context_row.menu_phone_number_id IS DISTINCT FROM p_phone_number_id THEN
      RETURN jsonb_build_object('status', 'NO_CURRENT_MENU');
    END IF;
    IF context_row.menu_expires_at <= clock_timestamp() THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MENU_EXPIRED');
    END IF;
    IF p_option_number IS NULL OR p_option_number < 1
       OR p_option_number > cardinality(context_row.menu_household_ids) THEN
      RETURN jsonb_build_object('status', 'INVALID_OPTION');
    END IF;
    target_household_id := context_row.menu_household_ids[p_option_number];
    SELECT id INTO target_member_id
      FROM public.tb_household_members
     WHERE user_id = p_user_id
       AND household_id = target_household_id
       AND status = 'ACTIVE'
     FOR SHARE;
    IF target_member_id IS NULL THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = target_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', target_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'CANCEL_MENU' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_CANCELLED');
  ELSIF p_action = 'CLEAR_SELECTION' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = NULL,
           selected_member_id = NULL,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTION_CLEARED');
  ELSE
    RAISE EXCEPTION 'Unsupported WhatsApp context action' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE FUNCTION public.fn_require_whatsapp_active_context(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT,
  p_household_id UUID, p_actor_member_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
BEGIN
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR SHARE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp()
     OR context_row.selected_household_id IS DISTINCT FROM p_household_id
     OR context_row.selected_member_id IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'WhatsApp household context is no longer current' USING ERRCODE = '40001';
  END IF;
  PERFORM 1 FROM public.tb_household_members
   WHERE id = p_actor_member_id AND household_id = p_household_id
     AND user_id = p_user_id AND status = 'ACTIVE'
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active household membership is unavailable' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE FUNCTION public.fn_assert_whatsapp_active_context(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT,
  p_household_id UUID, p_actor_member_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
AS $$
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  RETURN TRUE;
END;
$$;

CREATE FUNCTION public.fn_create_whatsapp_agent_draft(
  p_id UUID, p_household_id UUID, p_actor_member_id UUID,
  p_conversation_key TEXT, p_operation_type public.pending_operation_type,
  p_payload JSONB, p_status public.agent_category_draft_status,
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS public.tb_agent_category_drafts
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  draft_row public.tb_agent_category_drafts%ROWTYPE;
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  INSERT INTO public.tb_agent_category_drafts(
    id, household_id, actor_member_id, conversation_key, source,
    operation_type, payload, status
  ) VALUES (
    p_id, p_household_id, p_actor_member_id, p_conversation_key, 'WHATSAPP',
    p_operation_type, p_payload, p_status
  ) RETURNING * INTO draft_row;
  RETURN draft_row;
END;
$$;

CREATE FUNCTION public.fn_update_whatsapp_agent_draft(
  p_id UUID, p_household_id UUID, p_actor_member_id UUID,
  p_conversation_key TEXT, p_operation_type public.pending_operation_type,
  p_payload JSONB, p_status public.agent_category_draft_status,
  p_expected_updated_at TIMESTAMPTZ,
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS public.tb_agent_category_drafts
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  draft_row public.tb_agent_category_drafts%ROWTYPE;
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  UPDATE public.tb_agent_category_drafts
     SET payload = p_payload, operation_type = p_operation_type, status = p_status
   WHERE id = p_id AND household_id = p_household_id
     AND actor_member_id = p_actor_member_id AND conversation_key = p_conversation_key
     AND source = 'WHATSAPP'
     AND (p_expected_updated_at IS NULL OR updated_at = p_expected_updated_at)
  RETURNING * INTO draft_row;
  RETURN draft_row;
END;
$$;

CREATE FUNCTION public.fn_delete_whatsapp_agent_draft(
  p_id UUID, p_household_id UUID, p_actor_member_id UUID,
  p_conversation_key TEXT, p_expected_updated_at TIMESTAMPTZ,
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  DELETE FROM public.tb_agent_category_drafts
   WHERE id = p_id AND household_id = p_household_id
     AND actor_member_id = p_actor_member_id AND conversation_key = p_conversation_key
     AND source = 'WHATSAPP' AND updated_at = p_expected_updated_at;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fn_create_whatsapp_pending_proposal(
  p_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID, p_operation_type public.pending_operation_type,
  p_payload JSONB, p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS public.tb_pending_proposals
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_row public.tb_pending_proposals%ROWTYPE;
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  INSERT INTO public.tb_pending_proposals(
    id, household_id, conversation_key, actor_member_id, source,
    operation_type, payload, status
  ) VALUES (
    p_id, p_household_id, p_conversation_key, p_actor_member_id, 'WHATSAPP',
    p_operation_type, p_payload, 'AWAITING_CONFIRMATION'
  ) RETURNING * INTO proposal_row;
  RETURN proposal_row;
END;
$$;

CREATE FUNCTION public.fn_update_whatsapp_pending_proposal(
  p_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID, p_operation_type public.pending_operation_type,
  p_payload JSONB, p_expected_updated_at TIMESTAMPTZ,
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS public.tb_pending_proposals
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_row public.tb_pending_proposals%ROWTYPE;
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  UPDATE public.tb_pending_proposals
     SET payload = p_payload
   WHERE id = p_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
     AND actor_member_id = p_actor_member_id AND source = 'WHATSAPP'
     AND operation_type = p_operation_type
     AND status = 'AWAITING_CONFIRMATION'
     AND updated_at = p_expected_updated_at
  RETURNING * INTO proposal_row;
  RETURN proposal_row;
END;
$$;

CREATE FUNCTION public.fn_reject_whatsapp_pending_proposal(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID, p_operation_type public.pending_operation_type,
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
BEGIN
  PERFORM public.fn_require_whatsapp_active_context(
    p_user_id, p_lease_id, p_lease_epoch, p_household_id, p_actor_member_id
  );
  RETURN public.fn_reject_pending_proposal(
    p_proposal_id, p_household_id, p_conversation_key,
    p_actor_member_id, 'WHATSAPP', p_operation_type
  );
END;
$$;

-- Replace the wrappers with versions that lock and validate the actor's active
-- membership in the same transaction that creates the financial movement.
DROP FUNCTION public.fn_confirm_pending_expense_consistent(
  UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ,
  UUID, UUID, UUID, UUID, TEXT, NUMERIC, DATE, TEXT,
  public.expense_source, JSONB, JSONB
);
CREATE FUNCTION public.fn_confirm_pending_expense_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      PERFORM 1 FROM public.tb_household_members
       WHERE id = p_actor_member_id AND household_id = p_household_id
         AND status = 'ACTIVE'
       FOR SHARE;
      IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_paid_by IS NOT NULL OR p_category_id IS NOT NULL
         OR p_receipt_id IS NOT NULL OR p_merchant IS NOT NULL OR p_total_amount IS NOT NULL
         OR p_expense_date IS NOT NULL OR p_description IS NOT NULL OR p_source IS NOT NULL
         OR p_items IS NOT NULL OR p_distributions IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_expense(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_paid_by, p_category_id, p_receipt_id,
    p_merchant, p_total_amount, p_expense_date, p_description, p_source,
    p_items, p_distributions
  );
END;
$$;

DROP FUNCTION public.fn_confirm_pending_income_consistent(
  UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ,
  UUID, UUID, NUMERIC, DATE, TEXT, UUID
);
CREATE FUNCTION public.fn_confirm_pending_income_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL, p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_category_id UUID DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      PERFORM 1 FROM public.tb_household_members
       WHERE id = p_actor_member_id AND household_id = p_household_id
         AND status = 'ACTIVE'
       FOR SHARE;
      IF NOT FOUND THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_member_id IS NOT NULL OR p_amount IS NOT NULL
         OR p_income_date IS NOT NULL OR p_description IS NOT NULL OR p_category_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_income(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_member_id, p_amount, p_income_date,
    p_description, p_category_id
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.fn_acquire_whatsapp_context_lease(UUID, UUID, INTEGER),
  public.fn_renew_whatsapp_context_lease(UUID, UUID, BIGINT, INTEGER),
  public.fn_release_whatsapp_context_lease(UUID, UUID, BIGINT),
  public.fn_assert_whatsapp_context_lease(UUID, UUID, BIGINT),
  public.fn_transition_whatsapp_household_context(UUID, TEXT, UUID, BIGINT, TEXT, UUID, UUID, UUID[], INTEGER),
  public.fn_require_whatsapp_active_context(UUID, UUID, BIGINT, UUID, UUID),
  public.fn_assert_whatsapp_active_context(UUID, UUID, BIGINT, UUID, UUID),
  public.fn_create_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, public.pending_operation_type, JSONB, public.agent_category_draft_status, UUID, UUID, BIGINT),
  public.fn_update_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, public.pending_operation_type, JSONB, public.agent_category_draft_status, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_delete_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_create_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, UUID, UUID, BIGINT),
  public.fn_update_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_reject_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, UUID, UUID, BIGINT),
  public.fn_confirm_pending_expense_consistent(UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ, UUID, UUID, UUID, UUID, TEXT, NUMERIC, DATE, TEXT, public.expense_source, JSONB, JSONB, UUID, UUID, BIGINT),
  public.fn_confirm_pending_income_consistent(UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ, UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID, UUID, BIGINT)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.fn_acquire_whatsapp_context_lease(UUID, UUID, INTEGER),
  public.fn_renew_whatsapp_context_lease(UUID, UUID, BIGINT, INTEGER),
  public.fn_release_whatsapp_context_lease(UUID, UUID, BIGINT),
  public.fn_assert_whatsapp_context_lease(UUID, UUID, BIGINT),
  public.fn_transition_whatsapp_household_context(UUID, TEXT, UUID, BIGINT, TEXT, UUID, UUID, UUID[], INTEGER),
  public.fn_require_whatsapp_active_context(UUID, UUID, BIGINT, UUID, UUID),
  public.fn_assert_whatsapp_active_context(UUID, UUID, BIGINT, UUID, UUID),
  public.fn_create_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, public.pending_operation_type, JSONB, public.agent_category_draft_status, UUID, UUID, BIGINT),
  public.fn_update_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, public.pending_operation_type, JSONB, public.agent_category_draft_status, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_delete_whatsapp_agent_draft(UUID, UUID, UUID, TEXT, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_create_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, UUID, UUID, BIGINT),
  public.fn_update_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, TIMESTAMPTZ, UUID, UUID, BIGINT),
  public.fn_reject_whatsapp_pending_proposal(UUID, UUID, TEXT, UUID, public.pending_operation_type, UUID, UUID, BIGINT),
  public.fn_confirm_pending_expense_consistent(UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ, UUID, UUID, UUID, UUID, TEXT, NUMERIC, DATE, TEXT, public.expense_source, JSONB, JSONB, UUID, UUID, BIGINT),
  public.fn_confirm_pending_income_consistent(UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ, UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID, UUID, BIGINT)
TO service_role;

COMMIT;

-- 0041_whatsapp_membership_row_lock.sql [original]
BEGIN;

-- Encapsulate the row lock required by WhatsApp context validation. The
-- service role can validate an exact user/household/member tuple without
-- receiving write privileges on household memberships.
CREATE FUNCTION public.fn_lock_whatsapp_active_membership(
  p_user_id UUID,
  p_household_id UUID,
  p_member_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  locked_member_id UUID;
BEGIN
  IF p_user_id IS NULL OR p_household_id IS NULL OR p_member_id IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT member.id INTO locked_member_id
    FROM public.tb_household_members AS member
   WHERE member.id = p_member_id
     AND member.household_id = p_household_id
     AND member.user_id = p_user_id
     AND member.status = 'ACTIVE'
   FOR SHARE;

  RETURN locked_member_id IS NOT NULL;
END;
$$;

ALTER FUNCTION public.fn_lock_whatsapp_active_membership(UUID, UUID, UUID)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_lock_whatsapp_active_membership(UUID, UUID, UUID)
  FROM PUBLIC, service_role;
DO $roles$
DECLARE
  application_role TEXT;
BEGIN
  FOR application_role IN
    SELECT rolname FROM pg_catalog.pg_roles
     WHERE rolname IN ('anon', 'authenticated')
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION public.fn_lock_whatsapp_active_membership(UUID, UUID, UUID) FROM %I',
      application_role
    );
  END LOOP;
END;
$roles$;
GRANT EXECUTE ON FUNCTION public.fn_lock_whatsapp_active_membership(UUID, UUID, UUID)
  TO service_role;

CREATE OR REPLACE FUNCTION public.fn_transition_whatsapp_household_context(
  p_user_id UUID,
  p_phone_number_id TEXT,
  p_lease_id UUID,
  p_lease_epoch BIGINT,
  p_action TEXT,
  p_household_id UUID DEFAULT NULL,
  p_member_id UUID DEFAULT NULL,
  p_household_ids UUID[] DEFAULT NULL,
  p_option_number INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
  target_household_id UUID;
  target_member_id UUID;
BEGIN
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp context lease is no longer current' USING ERRCODE = '40001';
  END IF;

  IF p_action = 'SET_SELECTION' THEN
    IF NOT public.fn_lock_whatsapp_active_membership(
      p_user_id, p_household_id, p_member_id
    ) THEN
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    target_member_id := p_member_id;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = p_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', p_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'OPEN_MENU' THEN
    IF p_phone_number_id IS NULL OR p_household_ids IS NULL
       OR cardinality(p_household_ids) < 2
       OR cardinality(p_household_ids) <> cardinality(ARRAY(SELECT DISTINCT unnest(p_household_ids)))
       OR (SELECT count(*) FROM public.tb_household_members
            WHERE user_id = p_user_id AND status = 'ACTIVE'
              AND household_id = ANY(p_household_ids)) <> cardinality(p_household_ids) THEN
      RAISE EXCEPTION 'Invalid WhatsApp household menu' USING ERRCODE = '22023';
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = p_household_ids,
           menu_phone_number_id = p_phone_number_id,
           menu_expires_at = clock_timestamp() + interval '30 minutes',
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_OPENED');
  ELSIF p_action = 'CHOOSE_OPTION' THEN
    IF context_row.menu_household_ids IS NULL
       OR context_row.menu_phone_number_id IS DISTINCT FROM p_phone_number_id THEN
      RETURN jsonb_build_object('status', 'NO_CURRENT_MENU');
    END IF;
    IF context_row.menu_expires_at <= clock_timestamp() THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MENU_EXPIRED');
    END IF;
    IF p_option_number IS NULL OR p_option_number < 1
       OR p_option_number > cardinality(context_row.menu_household_ids) THEN
      RETURN jsonb_build_object('status', 'INVALID_OPTION');
    END IF;
    target_household_id := context_row.menu_household_ids[p_option_number];
    SELECT member.id INTO target_member_id
      FROM public.tb_household_members AS member
     WHERE member.user_id = p_user_id
       AND member.household_id = target_household_id
       AND member.status = 'ACTIVE';
    IF target_member_id IS NULL
       OR NOT public.fn_lock_whatsapp_active_membership(
         p_user_id, target_household_id, target_member_id
       ) THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = target_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', target_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'CANCEL_MENU' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_CANCELLED');
  ELSIF p_action = 'CLEAR_SELECTION' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = NULL,
           selected_member_id = NULL,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTION_CLEARED');
  ELSE
    RAISE EXCEPTION 'Unsupported WhatsApp context action' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_require_whatsapp_active_context(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT,
  p_household_id UUID, p_actor_member_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
BEGIN
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR SHARE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp()
     OR context_row.selected_household_id IS DISTINCT FROM p_household_id
     OR context_row.selected_member_id IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'WhatsApp household context is no longer current' USING ERRCODE = '40001';
  END IF;
  IF NOT public.fn_lock_whatsapp_active_membership(
    p_user_id, p_household_id, p_actor_member_id
  ) THEN
    RAISE EXCEPTION 'Active household membership is unavailable' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_expense_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      IF NOT public.fn_lock_whatsapp_active_membership(
        p_whatsapp_user_id, p_household_id, p_actor_member_id
      ) THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_paid_by IS NOT NULL OR p_category_id IS NOT NULL
         OR p_receipt_id IS NOT NULL OR p_merchant IS NOT NULL OR p_total_amount IS NOT NULL
         OR p_expense_date IS NOT NULL OR p_description IS NOT NULL OR p_source IS NOT NULL
         OR p_items IS NOT NULL OR p_distributions IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_expense(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_paid_by, p_category_id, p_receipt_id,
    p_merchant, p_total_amount, p_expense_date, p_description, p_source,
    p_items, p_distributions
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_income_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL, p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_category_id UUID DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      IF NOT public.fn_lock_whatsapp_active_membership(
        p_whatsapp_user_id, p_household_id, p_actor_member_id
      ) THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_member_id IS NOT NULL OR p_amount IS NOT NULL
         OR p_income_date IS NOT NULL OR p_description IS NOT NULL OR p_category_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_income(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_member_id, p_amount, p_income_date,
    p_description, p_category_id
  );
END;
$$;

COMMIT;

-- 0042_financial_eligibility.sql [original]
BEGIN;

-- Additive deployment: legacy grants remain until the documented permission cut.
-- No financial data or existing identity is changed.
CREATE FUNCTION public.fn_require_financial_eligibility(
  p_auth_user_id UUID, p_household_id UUID, p_actor_member_id UUID
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_email TEXT; v_confirmed TIMESTAMPTZ; v_user_id UUID;
BEGIN
  IF p_auth_user_id IS NULL OR p_household_id IS NULL OR p_actor_member_id IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT email, email_confirmed_at INTO v_email, v_confirmed
    FROM auth.users WHERE id = p_auth_user_id FOR SHARE;
  IF NOT FOUND OR nullif(btrim(v_email), '') IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  -- Household precedes application user/membership, matching lifecycle RPCs.
  -- SHARE also satisfies later FK KEY SHARE without a lock-order inversion.
  PERFORM 1 FROM public.tb_households WHERE id = p_household_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT id INTO v_user_id FROM public.tb_users
    WHERE auth_user_id = p_auth_user_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF NOT public.fn_lock_whatsapp_active_membership(v_user_id, p_household_id, p_actor_member_id) THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN v_user_id;
END;
$$;

CREATE FUNCTION public.fn_create_expense_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID,
  p_created_by UUID,
  p_paid_by UUID,
  p_category_id UUID,
  p_receipt_id UUID,
  p_merchant TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_description TEXT,
  p_source public.expense_source,
  p_items JSONB,
  p_distributions JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$

BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id, p_household_id, p_actor_member_id);
  IF p_created_by IS DISTINCT FROM p_actor_member_id THEN RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1'; END IF;
  RETURN public.fn_create_expense(p_household_id, p_created_by, p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount, p_expense_date, p_description, p_source, p_items, p_distributions);
END;
$$;

CREATE FUNCTION public.fn_update_expense_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID,
  p_expense_id UUID,
  p_set_merchant BOOLEAN,
  p_merchant TEXT,
  p_set_description BOOLEAN,
  p_description TEXT,
  p_total_amount NUMERIC(14,2),
  p_expense_date DATE,
  p_paid_by UUID,
  p_set_category_id BOOLEAN,
  p_category_id UUID,
  p_items JSONB,
  p_distributions JSONB)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$

BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id, p_household_id, p_actor_member_id);
  RETURN public.fn_update_expense(p_household_id, p_expense_id, p_set_merchant, p_merchant, p_set_description, p_description, p_total_amount, p_expense_date, p_paid_by, p_set_category_id, p_category_id, p_items, p_distributions);
END;
$$;

CREATE FUNCTION public.fn_delete_expense_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID,
  p_expense_id UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$

BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id, p_household_id, p_actor_member_id);
  RETURN public.fn_delete_expense(p_household_id, p_expense_id);
END;
$$;

CREATE FUNCTION public.fn_confirm_pending_expense_eligible(p_auth_user_id UUID, p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE effective_auth_id UUID := p_auth_user_id; effective_user_id UUID;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    -- Transitional channel identity is derived only from the controlled lease user.
    SELECT auth_user_id INTO effective_auth_id FROM public.tb_users WHERE id = p_whatsapp_user_id;
    IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM effective_auth_id THEN
      RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END IF;
  effective_user_id := public.fn_require_financial_eligibility(effective_auth_id, p_household_id, p_actor_member_id);
  IF p_created_by IS NOT NULL AND p_created_by IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF p_context_source = 'WHATSAPP' AND effective_user_id IS DISTINCT FROM p_whatsapp_user_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN public.fn_confirm_pending_expense_consistent(p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id, p_context_source, p_expected_updated_at, p_created_by, p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount, p_expense_date, p_description, p_source, p_items, p_distributions, p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch);
END;
$$;

CREATE FUNCTION public.fn_confirm_pending_income_eligible(p_auth_user_id UUID, p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL, p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_category_id UUID DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE effective_auth_id UUID := p_auth_user_id; effective_user_id UUID;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    -- Transitional channel identity is derived only from the controlled lease user.
    SELECT auth_user_id INTO effective_auth_id FROM public.tb_users WHERE id = p_whatsapp_user_id;
    IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM effective_auth_id THEN
      RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END IF;
  effective_user_id := public.fn_require_financial_eligibility(effective_auth_id, p_household_id, p_actor_member_id);
  IF p_created_by IS NOT NULL AND p_created_by IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF p_context_source = 'WHATSAPP' AND effective_user_id IS DISTINCT FROM p_whatsapp_user_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN public.fn_confirm_pending_income_consistent(p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id, p_context_source, p_expected_updated_at, p_created_by, p_member_id, p_amount, p_income_date, p_description, p_category_id, p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch);
END;
$$;

CREATE FUNCTION public.fn_create_income_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID, p_member_id UUID, p_amount NUMERIC, p_income_date DATE, p_description TEXT, p_category_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE result public.tb_incomes;
BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id,p_household_id,p_actor_member_id);
  INSERT INTO public.tb_incomes(household_id,created_by,member_id,amount,income_date,description,category_id)
    VALUES(p_household_id,p_actor_member_id,p_member_id,p_amount,p_income_date,p_description,p_category_id) RETURNING * INTO result;
  RETURN to_jsonb(result);
END;
$$;
CREATE FUNCTION public.fn_update_income_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID, p_income_id UUID, p_changes JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE result public.tb_incomes;
BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id,p_household_id,p_actor_member_id);
  IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' OR p_changes = '{}'::jsonb
     OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN ('member_id','amount','income_date','description','category_id')) THEN
    RAISE EXCEPTION 'Invalid income changes' USING ERRCODE = '22023';
  END IF;
  UPDATE public.tb_incomes SET
    member_id=CASE WHEN p_changes ? 'member_id' THEN (p_changes->>'member_id')::uuid ELSE member_id END,
    amount=CASE WHEN p_changes ? 'amount' THEN (p_changes->>'amount')::numeric ELSE amount END,
    income_date=CASE WHEN p_changes ? 'income_date' THEN (p_changes->>'income_date')::date ELSE income_date END,
    description=CASE WHEN p_changes ? 'description' THEN p_changes->>'description' ELSE description END,
    category_id=CASE WHEN p_changes ? 'category_id' THEN (p_changes->>'category_id')::uuid ELSE category_id END
    WHERE id=p_income_id AND household_id=p_household_id RETURNING * INTO result;
  RETURN to_jsonb(result);
END;
$$;
CREATE FUNCTION public.fn_delete_income_eligible(p_auth_user_id UUID, p_actor_member_id UUID, p_household_id UUID, p_income_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE result UUID;
BEGIN
  PERFORM public.fn_require_financial_eligibility(p_auth_user_id,p_household_id,p_actor_member_id);
  DELETE FROM public.tb_incomes WHERE id=p_income_id AND household_id=p_household_id RETURNING id INTO result;
  RETURN result;
END;
$$;

-- Set ownership and revoke default/explicit application access on every new entry.
DO $permissions$
DECLARE f record; role_name text;
BEGIN
  FOR f IN SELECT p.oid, p.proname FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('fn_require_financial_eligibility','fn_create_expense_eligible','fn_update_expense_eligible','fn_delete_expense_eligible','fn_create_income_eligible','fn_update_income_eligible','fn_delete_income_eligible','fn_confirm_pending_expense_eligible','fn_confirm_pending_income_eligible') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', f.oid::regprocedure);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, service_role', f.oid::regprocedure);
    FOR role_name IN SELECT rolname FROM pg_catalog.pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f.oid::regprocedure, role_name);
    END LOOP;
    IF f.proname <> 'fn_require_financial_eligibility' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.oid::regprocedure);
    END IF;
  END LOOP;
END;
$permissions$;
COMMIT;

-- 0043_whatsapp_linking_persistence.sql [original]
BEGIN;

-- Additive foundation only: no backfill, channel integration or legacy changes.
CREATE TABLE public.tb_whatsapp_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  sender TEXT NOT NULL CHECK (sender ~ '^[1-9][0-9]{7,14}$'),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
  authorization_version BIGINT NOT NULL CHECK (authorization_version BETWEEN 1 AND 9007199254740991),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  verified_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  CHECK ((status = 'ACTIVE' AND revoked_at IS NULL)
      OR (status = 'REVOKED' AND revoked_at IS NOT NULL AND revoked_at >= verified_at)),
  UNIQUE (user_id, authorization_version)
);
CREATE UNIQUE INDEX uq_whatsapp_links_active_user ON public.tb_whatsapp_links(user_id) WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX uq_whatsapp_links_active_sender ON public.tb_whatsapp_links(sender) WHERE status = 'ACTIVE';

CREATE TABLE public.tb_whatsapp_link_challenges (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  expected_sender TEXT NOT NULL CHECK (expected_sender ~ '^[1-9][0-9]{7,14}$'),
  code_digest TEXT NOT NULL UNIQUE CHECK (code_digest ~ '^[0-9a-f]{64}$'),
  idempotency_key UUID NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONSUMED', 'CANCELLED', 'EXPIRED', 'EXHAUSTED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  resolved_at TIMESTAMPTZ,
  CHECK (expires_at = created_at + interval '10 minutes'),
  CHECK ((status = 'PENDING' AND resolved_at IS NULL AND attempts < 5)
      OR (status <> 'PENDING' AND resolved_at IS NOT NULL)),
  CHECK (status <> 'EXHAUSTED' OR attempts = 5),
  UNIQUE(user_id, idempotency_key)
);
CREATE UNIQUE INDEX uq_whatsapp_challenge_pending ON public.tb_whatsapp_link_challenges(user_id) WHERE status = 'PENDING';
CREATE INDEX idx_whatsapp_challenge_user_created ON public.tb_whatsapp_link_challenges(user_id, created_at);

-- Unknown codes cannot identify a challenge. Limit by HMAC-validated sender too.
CREATE TABLE public.tb_whatsapp_link_attempt_buckets (
  sender_digest TEXT PRIMARY KEY CHECK (sender_digest ~ '^[0-9a-f]{64}$'),
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 20)
);
-- Separate result ledger; event reservation in the existing ledger is atomic.
CREATE TABLE public.tb_whatsapp_link_events (
  external_event_id TEXT PRIMARY KEY REFERENCES public.tb_processed_whatsapp_events(external_event_id) ON DELETE RESTRICT,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION public.fn_whatsapp_link_account(p_auth_user_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user_id UUID;
BEGIN
  IF p_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'WhatsApp linking is unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM auth.users WHERE id = p_auth_user_id
    AND nullif(btrim(email), '') IS NOT NULL AND email_confirmed_at IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp linking is unavailable' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_user_id FROM public.tb_users WHERE auth_user_id = p_auth_user_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp linking is unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN v_user_id;
END;
$$;

CREATE FUNCTION public.fn_start_whatsapp_link_challenge(
  p_auth_user_id UUID, p_challenge_id UUID, p_sender TEXT, p_code_digest TEXT, p_idempotency_key UUID
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user UUID; v_existing public.tb_whatsapp_link_challenges; v_now TIMESTAMPTZ;
BEGIN
  -- One transaction-scoped gate for this small, infrequent account workflow.
  -- All mutators take the gate first. Start/cancel then lock Auth -> user.
  -- Completion writes event/counter before locking Auth -> user for a valid code.
  PERFORM pg_advisory_xact_lock(18443, 43);
  v_user := public.fn_whatsapp_link_account(p_auth_user_id);
  v_now := clock_timestamp();
  IF p_challenge_id IS NULL OR p_idempotency_key IS NULL OR p_sender IS NULL
     OR p_sender !~ '^[1-9][0-9]{7,14}$' OR p_code_digest IS NULL OR p_code_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp linking input' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_existing FROM public.tb_whatsapp_link_challenges
    WHERE user_id = v_user AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.id <> p_challenge_id OR v_existing.expected_sender <> p_sender OR v_existing.code_digest <> p_code_digest THEN
      RETURN jsonb_build_object('status', 'IDEMPOTENCY_CONFLICT');
    END IF;
    IF v_existing.status = 'PENDING' AND v_existing.expires_at <= v_now THEN
      UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = v_existing.id;
      v_existing.status := 'EXPIRED';
    END IF;
    RETURN jsonb_build_object('status', v_existing.status, 'challengeId', v_existing.id, 'expiresAt', v_existing.expires_at);
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE user_id = v_user AND status = 'ACTIVE') THEN
    RETURN jsonb_build_object('status', 'ALREADY_LINKED');
  END IF;
  -- Even an own legacy identifier is not silently promoted to verified.
  IF EXISTS (SELECT 1 FROM public.tb_users WHERE external_identifier = p_sender)
     OR EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE sender = p_sender AND status = 'ACTIVE') THEN
    RETURN jsonb_build_object('status', 'UNAVAILABLE');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_link_challenges WHERE user_id = v_user AND created_at > v_now - interval '1 minute')
     OR (SELECT count(*) FROM public.tb_whatsapp_link_challenges WHERE user_id = v_user AND created_at > v_now - interval '15 minutes') >= 3 THEN
    RETURN jsonb_build_object('status', 'RATE_LIMITED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_link_challenges WHERE id = p_challenge_id OR code_digest = p_code_digest) THEN
    RETURN jsonb_build_object('status', 'UNAVAILABLE');
  END IF;
  UPDATE public.tb_whatsapp_link_challenges SET status = CASE WHEN expires_at <= v_now THEN 'EXPIRED' ELSE 'CANCELLED' END,
    resolved_at = v_now WHERE user_id = v_user AND status = 'PENDING';
  INSERT INTO public.tb_whatsapp_link_challenges(id, user_id, expected_sender, code_digest, idempotency_key, status, created_at, expires_at)
    VALUES (p_challenge_id, v_user, p_sender, p_code_digest, p_idempotency_key, 'PENDING', v_now, v_now + interval '10 minutes');
  RETURN jsonb_build_object('status', 'PENDING', 'challengeId', p_challenge_id, 'expiresAt', v_now + interval '10 minutes');
END;
$$;

CREATE FUNCTION public.fn_cancel_whatsapp_link_challenge(p_auth_user_id UUID, p_challenge_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user UUID; v_challenge public.tb_whatsapp_link_challenges;
BEGIN
  PERFORM pg_advisory_xact_lock(18443, 43);
  v_user := public.fn_whatsapp_link_account(p_auth_user_id);
  SELECT * INTO v_challenge FROM public.tb_whatsapp_link_challenges WHERE id = p_challenge_id AND user_id = v_user;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'NOT_FOUND'); END IF;
  IF v_challenge.status = 'PENDING' THEN
    UPDATE public.tb_whatsapp_link_challenges SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'EXPIRED' ELSE 'CANCELLED' END,
      resolved_at = clock_timestamp() WHERE id = p_challenge_id RETURNING * INTO v_challenge;
  END IF;
  RETURN jsonb_build_object('status', v_challenge.status, 'challengeId', p_challenge_id);
END;
$$;

CREATE FUNCTION public.fn_get_whatsapp_link_state(p_auth_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user UUID; v_result JSONB;
BEGIN
  v_user := public.fn_whatsapp_link_account(p_auth_user_id);
  -- One statement snapshot; neither secret digests nor full senders are returned.
  SELECT jsonb_build_object(
    'link', (SELECT jsonb_build_object('id', id, 'authorizationVersion', authorization_version, 'verifiedAt', verified_at)
             FROM public.tb_whatsapp_links WHERE user_id = v_user AND status = 'ACTIVE'),
    'challenge', (SELECT jsonb_build_object('id', id, 'status', CASE WHEN status = 'PENDING' AND expires_at <= clock_timestamp() THEN 'EXPIRED' ELSE status END,
                  'expiresAt', expires_at, 'attemptsRemaining', 5 - attempts)
                  FROM public.tb_whatsapp_link_challenges WHERE user_id = v_user ORDER BY created_at DESC, id DESC LIMIT 1)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE FUNCTION public.fn_complete_whatsapp_link_challenge(
  p_challenge_id UUID, p_sender TEXT, p_code_digest TEXT, p_external_event_id TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_challenge public.tb_whatsapp_link_challenges; v_auth UUID; v_now TIMESTAMPTZ;
  v_sender_digest TEXT; v_request_digest TEXT; v_event public.tb_whatsapp_link_events;
  v_bucket public.tb_whatsapp_link_attempt_buckets; v_result JSONB; v_link UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(18443, 43);
  v_now := clock_timestamp();
  IF p_challenge_id IS NULL OR p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$'
     OR p_code_digest IS NULL OR p_code_digest !~ '^[0-9a-f]{64}$'
     OR p_external_event_id IS NULL OR length(p_external_event_id) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'Invalid WhatsApp linking input' USING ERRCODE = '22023';
  END IF;
  v_sender_digest := encode(sha256(convert_to(p_sender, 'UTF8')), 'hex');
  v_request_digest := encode(sha256(convert_to(p_challenge_id::text || ':' || p_sender || ':' || p_code_digest, 'UTF8')), 'hex');
  SELECT * INTO v_event FROM public.tb_whatsapp_link_events WHERE external_event_id = p_external_event_id;
  IF FOUND THEN
    IF v_event.request_digest <> v_request_digest THEN RETURN jsonb_build_object('status', 'EVENT_CONFLICT'); END IF;
    RETURN v_event.result;
  END IF;
  INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES (p_external_event_id) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'EVENT_CONFLICT'); END IF;
  SELECT * INTO v_bucket FROM public.tb_whatsapp_link_attempt_buckets WHERE sender_digest = v_sender_digest;
  IF FOUND AND v_bucket.window_started_at > v_now - interval '15 minutes' AND v_bucket.attempts >= 20 THEN
    v_result := jsonb_build_object('status', 'RATE_LIMITED');
  ELSE
    INSERT INTO public.tb_whatsapp_link_attempt_buckets(sender_digest, window_started_at, attempts)
      VALUES(v_sender_digest, v_now, 1)
      ON CONFLICT(sender_digest) DO UPDATE SET
        attempts = CASE WHEN tb_whatsapp_link_attempt_buckets.window_started_at <= v_now - interval '15 minutes' THEN 1 ELSE tb_whatsapp_link_attempt_buckets.attempts + 1 END,
        window_started_at = CASE WHEN tb_whatsapp_link_attempt_buckets.window_started_at <= v_now - interval '15 minutes' THEN v_now ELSE tb_whatsapp_link_attempt_buckets.window_started_at END;
    SELECT * INTO v_challenge FROM public.tb_whatsapp_link_challenges WHERE id = p_challenge_id;
    v_result := jsonb_build_object('status', 'INVALID');
    IF FOUND AND v_challenge.status = 'PENDING' THEN
      IF v_challenge.expires_at <= v_now THEN
        UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = p_challenge_id;
      ELSIF v_challenge.expected_sender = p_sender THEN
        IF v_challenge.code_digest <> p_code_digest THEN
          UPDATE public.tb_whatsapp_link_challenges SET attempts = attempts + 1,
            status = CASE WHEN attempts + 1 >= 5 THEN 'EXHAUSTED' ELSE 'PENDING' END,
            resolved_at = CASE WHEN attempts + 1 >= 5 THEN v_now ELSE NULL END WHERE id = p_challenge_id;
        ELSE
          SELECT auth_user_id INTO v_auth FROM public.tb_users WHERE id = v_challenge.user_id;
          IF public.fn_whatsapp_link_account(v_auth) IS DISTINCT FROM v_challenge.user_id THEN
            RAISE EXCEPTION 'WhatsApp linking is unavailable' USING ERRCODE = '42501';
          END IF;
          -- Auth locking can wait. Recheck wall-clock expiry after that wait.
          v_now := clock_timestamp();
          IF v_challenge.expires_at <= v_now THEN
            UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = p_challenge_id;
          ELSIF EXISTS (SELECT 1 FROM public.tb_users WHERE external_identifier = p_sender)
             OR EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE status = 'ACTIVE' AND (sender = p_sender OR user_id = v_challenge.user_id)) THEN
            v_result := jsonb_build_object('status', 'UNAVAILABLE');
          ELSE
            INSERT INTO public.tb_whatsapp_links(user_id, sender, status, authorization_version, verified_at)
              SELECT v_challenge.user_id, p_sender, 'ACTIVE', COALESCE(max(authorization_version), 0) + 1, v_now
                FROM public.tb_whatsapp_links WHERE user_id = v_challenge.user_id RETURNING id INTO v_link;
            UPDATE public.tb_whatsapp_link_challenges SET status = 'CONSUMED', resolved_at = v_now WHERE id = p_challenge_id;
            v_result := jsonb_build_object('status', 'LINKED', 'linkId', v_link);
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
  INSERT INTO public.tb_whatsapp_link_events(external_event_id, request_digest, result)
    VALUES (p_external_event_id, v_request_digest, v_result);
  RETURN v_result;
END;
$$;

DO $permissions$
DECLARE v_table TEXT; v_role TEXT; f RECORD;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['tb_whatsapp_links', 'tb_whatsapp_link_challenges', 'tb_whatsapp_link_attempt_buckets', 'tb_whatsapp_link_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO postgres', v_table);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, service_role', v_table);
    FOR v_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', v_table, v_role);
    END LOOP;
  END LOOP;
  FOR f IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('fn_whatsapp_link_account', 'fn_start_whatsapp_link_challenge', 'fn_cancel_whatsapp_link_challenge', 'fn_get_whatsapp_link_state', 'fn_complete_whatsapp_link_challenge') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', f.oid::regprocedure);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, service_role', f.oid::regprocedure);
    FOR v_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f.oid::regprocedure, v_role);
    END LOOP;
    IF f.proname <> 'fn_whatsapp_link_account' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.oid::regprocedure);
    END IF;
  END LOOP;
END;
$permissions$;

COMMIT;

-- 0044_whatsapp_authorized_leases.sql [original]
BEGIN;

-- No backfill: an in-flight pre-0044 lease must drain/expire before reacquisition.
ALTER TABLE public.tb_whatsapp_user_contexts
  ADD COLUMN authorization_origin TEXT,
  ADD COLUMN authorization_sender TEXT,
  ADD COLUMN authorization_link_id UUID REFERENCES public.tb_whatsapp_links(id) ON DELETE RESTRICT,
  ADD COLUMN authorization_version BIGINT,
  ADD CONSTRAINT ck_whatsapp_lease_authorization CHECK (
    (authorization_origin IS NULL AND authorization_sender IS NULL AND authorization_link_id IS NULL AND authorization_version IS NULL)
    OR (authorization_origin IS NOT NULL AND authorization_sender IS NOT NULL AND (
      (authorization_origin = 'LEGACY' AND authorization_link_id IS NULL AND authorization_version IS NULL)
      OR (authorization_origin = 'VERIFIED' AND authorization_link_id IS NOT NULL AND authorization_version IS NOT NULL AND authorization_version BETWEEN 1 AND 9007199254740991)
    ))
  );

-- Caller holds the shared transaction gate before invoking this private helper.
-- The legacy entry retains exact historical identifiers; the new public entry
-- additionally requires the canonical numeric Meta sender.
CREATE FUNCTION public.fn_resolve_whatsapp_identity_locked(p_sender TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_legacy UUID; v_link public.tb_whatsapp_links;
BEGIN
  IF p_sender IS NULL OR p_sender = '' THEN RETURN NULL; END IF;
  SELECT id INTO v_legacy FROM public.tb_users WHERE external_identifier = p_sender FOR SHARE;
  SELECT * INTO v_link FROM public.tb_whatsapp_links WHERE sender = p_sender AND status = 'ACTIVE' FOR SHARE;
  IF FOUND THEN
    IF v_legacy IS NOT NULL AND v_legacy IS DISTINCT FROM v_link.user_id THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('userId', v_link.user_id, 'origin', 'VERIFIED', 'linkId', v_link.id, 'authorizationVersion', v_link.authorization_version);
  END IF;
  IF EXISTS(SELECT 1 FROM public.tb_whatsapp_links WHERE sender = p_sender AND status = 'REVOKED') THEN RETURN NULL; END IF;
  IF v_legacy IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('userId', v_legacy, 'origin', 'LEGACY', 'linkId', NULL, 'authorizationVersion', NULL);
END;
$$;

CREATE FUNCTION public.fn_resolve_whatsapp_sender(p_sender TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_identity JSONB;
BEGIN
  IF p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp sender' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  v_identity := public.fn_resolve_whatsapp_identity_locked(p_sender);
  IF v_identity IS NULL THEN RETURN jsonb_build_object('status','UNAVAILABLE'); END IF;
  RETURN v_identity || jsonb_build_object('status','RESOLVED');
END;
$$;

CREATE FUNCTION public.fn_admit_whatsapp_identity_locked(p_identity JSONB,p_sender TEXT,p_lease_id UUID,p_lease_seconds INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_epoch BIGINT; v_user UUID := (p_identity->>'userId')::uuid;
BEGIN
  IF p_lease_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Invalid WhatsApp context lease input' USING ERRCODE='22023';
  END IF;
  IF v_user IS NULL THEN RETURN jsonb_build_object('status','UNAVAILABLE','acquired',false); END IF;
  INSERT INTO public.tb_whatsapp_user_contexts(user_id) VALUES(v_user) ON CONFLICT DO NOTHING;
  UPDATE public.tb_whatsapp_user_contexts SET
    processing_lease_id=p_lease_id, processing_epoch=processing_epoch+1,
    processing_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),
    authorization_origin=p_identity->>'origin', authorization_sender=p_sender,
    authorization_link_id=(p_identity->>'linkId')::uuid,
    authorization_version=(p_identity->>'authorizationVersion')::bigint,
    updated_at=clock_timestamp()
  WHERE user_id=v_user AND (processing_lease_id IS NULL OR processing_expires_at<=clock_timestamp())
  RETURNING processing_epoch INTO v_epoch;
  IF v_epoch IS NULL THEN RETURN jsonb_build_object('status','BUSY','acquired',false); END IF;
  RETURN p_identity || jsonb_build_object('status','ADMITTED','acquired',true,'epoch',v_epoch);
END;
$$;

CREATE FUNCTION public.fn_admit_whatsapp_sender(p_sender TEXT,p_lease_id UUID,p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_identity JSONB;
BEGIN
  IF p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp sender' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  v_identity := public.fn_resolve_whatsapp_identity_locked(p_sender);
  RETURN public.fn_admit_whatsapp_identity_locked(v_identity,p_sender,p_lease_id,p_lease_seconds);
END;
$$;

-- Compatibility for the existing backend. A caller cannot choose a user with a
-- verified link and obtain an unversioned lease via the historical entry point.
CREATE OR REPLACE FUNCTION public.fn_acquire_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_sender TEXT; v_identity JSONB;
BEGIN
  IF p_user_id IS NULL OR p_lease_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Invalid WhatsApp context lease input' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT external_identifier INTO v_sender FROM public.tb_users WHERE id=p_user_id FOR SHARE;
  v_identity := public.fn_resolve_whatsapp_identity_locked(v_sender);
  IF v_identity IS NULL OR v_identity->>'origin' <> 'LEGACY' OR (v_identity->>'userId')::uuid IS DISTINCT FROM p_user_id
     OR EXISTS(SELECT 1 FROM public.tb_whatsapp_links WHERE user_id=p_user_id) THEN
    RETURN jsonb_build_object('acquired',false,'epoch',NULL);
  END IF;
  RETURN public.fn_admit_whatsapp_identity_locked(v_identity,v_sender,p_lease_id,p_lease_seconds);
END;
$$;

CREATE FUNCTION public.fn_whatsapp_lease_authorized(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_context public.tb_whatsapp_user_contexts; v_identity JSONB;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO v_context FROM public.tb_whatsapp_user_contexts WHERE user_id=p_user_id FOR SHARE;
  IF NOT FOUND OR p_lease_id IS NULL OR p_lease_epoch IS NULL
     OR v_context.processing_lease_id IS DISTINCT FROM p_lease_id
     OR v_context.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR v_context.processing_expires_at IS NULL OR v_context.processing_expires_at<=clock_timestamp()
     OR v_context.authorization_origin IS NULL THEN RETURN false; END IF;
  v_identity := public.fn_resolve_whatsapp_identity_locked(v_context.authorization_sender);
  RETURN COALESCE(v_identity IS NOT NULL
    AND (v_identity->>'userId')::uuid = p_user_id
    AND v_identity->>'origin' = v_context.authorization_origin
    AND (v_identity->>'linkId')::uuid IS NOT DISTINCT FROM v_context.authorization_link_id
    AND (v_identity->>'authorizationVersion')::bigint IS NOT DISTINCT FROM v_context.authorization_version,false);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_assert_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  RETURN public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_renew_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT,p_lease_seconds INTEGER DEFAULT 120)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300
     OR NOT public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch) THEN RETURN false; END IF;
  UPDATE public.tb_whatsapp_user_contexts SET processing_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),updated_at=clock_timestamp()
    WHERE user_id=p_user_id;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_release_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,updated_at=clock_timestamp()
    WHERE user_id=p_user_id AND processing_lease_id=p_lease_id AND processing_epoch=p_lease_epoch;
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.fn_revoke_whatsapp_link(p_auth_user_id UUID,p_link_id UUID,p_expected_version BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_user UUID; v_link public.tb_whatsapp_links;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  v_user := public.fn_whatsapp_link_account(p_auth_user_id);
  SELECT * INTO v_link FROM public.tb_whatsapp_links WHERE id=p_link_id AND user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','NOT_FOUND'); END IF;
  IF v_link.status='REVOKED' THEN RETURN jsonb_build_object('status','REVOKED'); END IF;
  IF p_expected_version IS NULL OR p_expected_version IS DISTINCT FROM v_link.authorization_version THEN
    RETURN jsonb_build_object('status','STALE');
  END IF;
  UPDATE public.tb_whatsapp_links SET status='REVOKED',revoked_at=clock_timestamp(),authorization_version=authorization_version+1 WHERE id=p_link_id;
  RETURN jsonb_build_object('status','REVOKED');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_transition_whatsapp_household_context(
  p_user_id UUID,
  p_phone_number_id TEXT,
  p_lease_id UUID,
  p_lease_epoch BIGINT,
  p_action TEXT,
  p_household_id UUID DEFAULT NULL,
  p_member_id UUID DEFAULT NULL,
  p_household_ids UUID[] DEFAULT NULL,
  p_option_number INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
  target_household_id UUID;
  target_member_id UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  IF NOT public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch) THEN
    RAISE EXCEPTION 'WhatsApp context lease is no longer current' USING ERRCODE='40001';
  END IF;
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR UPDATE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp context lease is no longer current' USING ERRCODE = '40001';
  END IF;

  IF p_action = 'SET_SELECTION' THEN
    IF NOT public.fn_lock_whatsapp_active_membership(
      p_user_id, p_household_id, p_member_id
    ) THEN
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    target_member_id := p_member_id;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = p_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', p_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'OPEN_MENU' THEN
    IF p_phone_number_id IS NULL OR p_household_ids IS NULL
       OR cardinality(p_household_ids) < 2
       OR cardinality(p_household_ids) <> cardinality(ARRAY(SELECT DISTINCT unnest(p_household_ids)))
       OR (SELECT count(*) FROM public.tb_household_members
            WHERE user_id = p_user_id AND status = 'ACTIVE'
              AND household_id = ANY(p_household_ids)) <> cardinality(p_household_ids) THEN
      RAISE EXCEPTION 'Invalid WhatsApp household menu' USING ERRCODE = '22023';
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = p_household_ids,
           menu_phone_number_id = p_phone_number_id,
           menu_expires_at = clock_timestamp() + interval '30 minutes',
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_OPENED');
  ELSIF p_action = 'CHOOSE_OPTION' THEN
    IF context_row.menu_household_ids IS NULL
       OR context_row.menu_phone_number_id IS DISTINCT FROM p_phone_number_id THEN
      RETURN jsonb_build_object('status', 'NO_CURRENT_MENU');
    END IF;
    IF context_row.menu_expires_at <= clock_timestamp() THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MENU_EXPIRED');
    END IF;
    IF p_option_number IS NULL OR p_option_number < 1
       OR p_option_number > cardinality(context_row.menu_household_ids) THEN
      RETURN jsonb_build_object('status', 'INVALID_OPTION');
    END IF;
    target_household_id := context_row.menu_household_ids[p_option_number];
    SELECT member.id INTO target_member_id
      FROM public.tb_household_members AS member
     WHERE member.user_id = p_user_id
       AND member.household_id = target_household_id
       AND member.status = 'ACTIVE';
    IF target_member_id IS NULL
       OR NOT public.fn_lock_whatsapp_active_membership(
         p_user_id, target_household_id, target_member_id
       ) THEN
      UPDATE public.tb_whatsapp_user_contexts
         SET menu_household_ids = NULL, menu_phone_number_id = NULL,
             menu_expires_at = NULL, updated_at = clock_timestamp()
       WHERE user_id = p_user_id;
      RETURN jsonb_build_object('status', 'MEMBERSHIP_UNAVAILABLE');
    END IF;
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = target_household_id,
           selected_member_id = target_member_id,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTED', 'household_id', target_household_id, 'member_id', target_member_id);
  ELSIF p_action = 'CANCEL_MENU' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'MENU_CANCELLED');
  ELSIF p_action = 'CLEAR_SELECTION' THEN
    UPDATE public.tb_whatsapp_user_contexts
       SET selected_household_id = NULL,
           selected_member_id = NULL,
           menu_household_ids = NULL,
           menu_phone_number_id = NULL,
           menu_expires_at = NULL,
           updated_at = clock_timestamp()
     WHERE user_id = p_user_id;
    RETURN jsonb_build_object('status', 'SELECTION_CLEARED');
  ELSE
    RAISE EXCEPTION 'Unsupported WhatsApp context action' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_require_whatsapp_active_context(
  p_user_id UUID, p_lease_id UUID, p_lease_epoch BIGINT,
  p_household_id UUID, p_actor_member_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  context_row public.tb_whatsapp_user_contexts%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  IF NOT public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch) THEN
    RAISE EXCEPTION 'WhatsApp context lease is no longer current' USING ERRCODE='40001';
  END IF;
  SELECT * INTO context_row
    FROM public.tb_whatsapp_user_contexts
   WHERE user_id = p_user_id
   FOR SHARE;
  IF NOT FOUND
     OR p_lease_id IS NULL
     OR p_lease_epoch IS NULL
     OR context_row.processing_lease_id IS NULL
     OR context_row.processing_expires_at IS NULL
     OR context_row.processing_lease_id IS DISTINCT FROM p_lease_id
     OR context_row.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR context_row.processing_expires_at <= clock_timestamp()
     OR context_row.selected_household_id IS DISTINCT FROM p_household_id
     OR context_row.selected_member_id IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'WhatsApp household context is no longer current' USING ERRCODE = '40001';
  END IF;
  IF NOT public.fn_lock_whatsapp_active_membership(
    p_user_id, p_household_id, p_actor_member_id
  ) THEN
    RAISE EXCEPTION 'Active household membership is unavailable' USING ERRCODE = '42501';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_expense_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    PERFORM pg_advisory_xact_lock(18443,43);
  END IF;
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      IF NOT public.fn_lock_whatsapp_active_membership(
        p_whatsapp_user_id, p_household_id, p_actor_member_id
      ) THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_paid_by IS NOT NULL OR p_category_id IS NOT NULL
         OR p_receipt_id IS NOT NULL OR p_merchant IS NOT NULL OR p_total_amount IS NOT NULL
         OR p_expense_date IS NOT NULL OR p_description IS NOT NULL OR p_source IS NOT NULL
         OR p_items IS NOT NULL OR p_distributions IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_expense(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_paid_by, p_category_id, p_receipt_id,
    p_merchant, p_total_amount, p_expense_date, p_description, p_source,
    p_items, p_distributions
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_income_consistent(
  p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL, p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_category_id UUID DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  proposal_status public.pending_proposal_status;
  proposal_updated_at TIMESTAMPTZ;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    PERFORM pg_advisory_xact_lock(18443,43);
  END IF;
  SELECT status, updated_at INTO proposal_status, proposal_updated_at
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id AND household_id = p_household_id
     AND conversation_key = p_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF proposal_status = 'AWAITING_CONFIRMATION' THEN
    IF p_context_source = 'WHATSAPP' THEN
      IF p_actor_member_id IS NULL OR p_whatsapp_user_id IS NULL OR p_whatsapp_lease_id IS NULL
         OR p_whatsapp_lease_epoch IS NULL THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      IF NOT public.fn_lock_whatsapp_active_membership(
        p_whatsapp_user_id, p_household_id, p_actor_member_id
      ) THEN
        RETURN jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
      END IF;
      PERFORM public.fn_require_whatsapp_active_context(
        p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch,
        p_household_id, p_actor_member_id
      );
    END IF;
    IF p_expected_updated_at IS NULL
       AND (p_created_by IS NOT NULL OR p_member_id IS NOT NULL OR p_amount IS NOT NULL
         OR p_income_date IS NOT NULL OR p_description IS NOT NULL OR p_category_id IS NOT NULL) THEN
      RAISE EXCEPTION 'Expected pending proposal version is required' USING ERRCODE = '22023';
    END IF;
    IF p_expected_updated_at IS NOT NULL
       AND proposal_updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
    END IF;
  END IF;
  RETURN public.fn_confirm_pending_income(
    p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id,
    p_context_source, p_created_by, p_member_id, p_amount, p_income_date,
    p_description, p_category_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_expense_eligible(p_auth_user_id UUID, p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE effective_auth_id UUID := p_auth_user_id; effective_user_id UUID;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    PERFORM pg_advisory_xact_lock(18443,43);
  END IF;
  IF p_context_source = 'WHATSAPP' THEN
    -- Transitional channel identity is derived only from the controlled lease user.
    SELECT auth_user_id INTO effective_auth_id FROM public.tb_users WHERE id = p_whatsapp_user_id;
    IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM effective_auth_id THEN
      RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END IF;
  effective_user_id := public.fn_require_financial_eligibility(effective_auth_id, p_household_id, p_actor_member_id);
  IF p_created_by IS NOT NULL AND p_created_by IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF p_context_source = 'WHATSAPP' AND effective_user_id IS DISTINCT FROM p_whatsapp_user_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN public.fn_confirm_pending_expense_consistent(p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id, p_context_source, p_expected_updated_at, p_created_by, p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount, p_expense_date, p_description, p_source, p_items, p_distributions, p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_income_eligible(p_auth_user_id UUID, p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_member_id UUID DEFAULT NULL,
  p_amount NUMERIC(14,2) DEFAULT NULL, p_income_date DATE DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_category_id UUID DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE effective_auth_id UUID := p_auth_user_id; effective_user_id UUID;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    PERFORM pg_advisory_xact_lock(18443,43);
  END IF;
  IF p_context_source = 'WHATSAPP' THEN
    -- Transitional channel identity is derived only from the controlled lease user.
    SELECT auth_user_id INTO effective_auth_id FROM public.tb_users WHERE id = p_whatsapp_user_id;
    IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM effective_auth_id THEN
      RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END IF;
  effective_user_id := public.fn_require_financial_eligibility(effective_auth_id, p_household_id, p_actor_member_id);
  IF p_created_by IS NOT NULL AND p_created_by IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF p_context_source = 'WHATSAPP' AND effective_user_id IS DISTINCT FROM p_whatsapp_user_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN public.fn_confirm_pending_income_consistent(p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id, p_context_source, p_expected_updated_at, p_created_by, p_member_id, p_amount, p_income_date, p_description, p_category_id, p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch);
END;
$$;

DO $permissions$
DECLARE f RECORD; r TEXT;
BEGIN
  FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('fn_transition_whatsapp_household_context','fn_require_whatsapp_active_context','fn_confirm_pending_expense_consistent','fn_confirm_pending_income_consistent','fn_confirm_pending_expense_eligible','fn_confirm_pending_income_eligible','fn_resolve_whatsapp_identity_locked','fn_resolve_whatsapp_sender','fn_admit_whatsapp_identity_locked','fn_admit_whatsapp_sender','fn_acquire_whatsapp_context_lease','fn_whatsapp_lease_authorized','fn_assert_whatsapp_context_lease','fn_renew_whatsapp_context_lease','fn_release_whatsapp_context_lease','fn_revoke_whatsapp_link') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres',f.oid::regprocedure);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, service_role',f.oid::regprocedure);
    FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f.oid::regprocedure,r);
    END LOOP;
    IF f.proname NOT IN ('fn_resolve_whatsapp_identity_locked','fn_admit_whatsapp_identity_locked','fn_whatsapp_lease_authorized') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.oid::regprocedure);
    END IF;
  END LOOP;
END;
$permissions$;

COMMIT;

-- 0045_whatsapp_lease_expiry_recheck.sql [original]
BEGIN;

-- Identity resolution can wait on a row lock after the first expiry check.
-- Never authorize or renew a lease that expired during that wait.
CREATE OR REPLACE FUNCTION public.fn_whatsapp_lease_authorized(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_context public.tb_whatsapp_user_contexts; v_identity JSONB;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO v_context FROM public.tb_whatsapp_user_contexts WHERE user_id=p_user_id FOR SHARE;
  IF NOT FOUND OR p_lease_id IS NULL OR p_lease_epoch IS NULL
     OR v_context.processing_lease_id IS DISTINCT FROM p_lease_id
     OR v_context.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR v_context.processing_expires_at IS NULL OR v_context.processing_expires_at<=clock_timestamp()
     OR v_context.authorization_origin IS NULL THEN RETURN false; END IF;
  v_identity := public.fn_resolve_whatsapp_identity_locked(v_context.authorization_sender);
  RETURN COALESCE(v_context.processing_expires_at > clock_timestamp()
    AND v_identity IS NOT NULL
    AND (v_identity->>'userId')::uuid = p_user_id
    AND v_identity->>'origin' = v_context.authorization_origin
    AND (v_identity->>'linkId')::uuid IS NOT DISTINCT FROM v_context.authorization_link_id
    AND (v_identity->>'authorizationVersion')::bigint IS NOT DISTINCT FROM v_context.authorization_version,false);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_renew_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT,p_lease_seconds INTEGER DEFAULT 120)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300
     OR NOT public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch) THEN RETURN false; END IF;
  UPDATE public.tb_whatsapp_user_contexts SET processing_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),updated_at=clock_timestamp()
    WHERE user_id=p_user_id AND processing_lease_id=p_lease_id AND processing_epoch=p_lease_epoch
      AND processing_expires_at>clock_timestamp();
  RETURN FOUND;
END;
$$;

ALTER FUNCTION public.fn_whatsapp_lease_authorized(UUID,UUID,BIGINT) OWNER TO postgres;
ALTER FUNCTION public.fn_renew_whatsapp_context_lease(UUID,UUID,BIGINT,INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_whatsapp_lease_authorized(UUID,UUID,BIGINT) FROM PUBLIC,service_role;
REVOKE ALL ON FUNCTION public.fn_renew_whatsapp_context_lease(UUID,UUID,BIGINT,INTEGER) FROM PUBLIC,service_role;
DO $$
DECLARE r TEXT;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.fn_whatsapp_lease_authorized(UUID,UUID,BIGINT) FROM %I',r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.fn_renew_whatsapp_context_lease(UUID,UUID,BIGINT,INTEGER) FROM %I',r);
  END LOOP;
END;
$$;
GRANT EXECUTE ON FUNCTION public.fn_renew_whatsapp_context_lease(UUID,UUID,BIGINT,INTEGER) TO service_role;

COMMIT;

-- 0046_whatsapp_event_receipts.sql [original]
BEGIN;

-- Complementary ledger. Historical reservations are never reconstructed.
CREATE TABLE public.tb_whatsapp_event_receipts (
  external_event_id TEXT PRIMARY KEY REFERENCES public.tb_processed_whatsapp_events(external_event_id) ON DELETE RESTRICT,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  event_kind TEXT NOT NULL CHECK (event_kind IN ('MESSAGE','LINK_CONTROL')),
  processing_state TEXT NOT NULL CHECK (processing_state IN ('RESERVED','RUNNING','COMPLETED','UNCERTAIN','HISTORICAL')),
  delivery_state TEXT NOT NULL DEFAULT 'NONE' CHECK (delivery_state IN ('NONE','READY','SENDING','RETRYABLE','ACCEPTED','UNKNOWN','BLOCKED','EXPIRED')),
  identity_snapshot JSONB,
  admission_selection JSONB,
  user_id UUID REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  context_lease_id UUID,
  context_epoch BIGINT,
  household_id UUID,
  actor_member_id UUID,
  conversation_digest TEXT,
  event_token UUID,
  event_epoch BIGINT NOT NULL DEFAULT 1 CHECK (event_epoch BETWEEN 1 AND 9007199254740991),
  event_expires_at TIMESTAMPTZ,
  business_result JSONB,
  operation_digest TEXT,
  artifacts JSONB NOT NULL DEFAULT '{}'::jsonb,
  reply_template TEXT,
  reply_text TEXT CHECK (octet_length(reply_text) <= 32768),
  reply_guard JSONB,
  reply_expires_at TIMESTAMPTZ,
  delivery_token UUID,
  delivery_epoch BIGINT NOT NULL DEFAULT 0 CHECK (delivery_epoch BETWEEN 0 AND 9007199254740991),
  delivery_expires_at TIMESTAMPTZ,
  delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  http_status INTEGER CHECK (http_status BETWEEN 100 AND 599),
  provider_code BIGINT CHECK (provider_code BETWEEN 0 AND 9007199254740991),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  tombstoned_at TIMESTAMPTZ,
  CHECK ((household_id IS NULL) = (actor_member_id IS NULL)),
  CHECK ((context_lease_id IS NULL) = (context_epoch IS NULL)),
  CHECK ((event_token IS NULL) = (event_expires_at IS NULL)),
  CHECK ((delivery_token IS NULL) = (delivery_expires_at IS NULL)),
  CHECK (processing_state <> 'RESERVED' OR event_token IS NOT NULL),
  CHECK (delivery_state <> 'SENDING' OR delivery_token IS NOT NULL)
);
CREATE INDEX ix_whatsapp_receipt_retention ON public.tb_whatsapp_event_receipts(created_at);
ALTER TABLE public.tb_whatsapp_event_receipts OWNER TO postgres;
ALTER TABLE public.tb_whatsapp_event_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_whatsapp_event_receipts FROM PUBLIC,service_role;

CREATE FUNCTION public.fn_whatsapp_event_fingerprint(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF p_event_id IS NULL OR length(p_event_id) NOT BETWEEN 1 AND 512
     OR p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$'
     OR p_phone_number_id IS NULL OR p_phone_number_id !~ '^[0-9]{1,32}$'
     OR p_message_digest IS NULL OR p_message_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp event' USING ERRCODE='22023';
  END IF;
  RETURN encode(sha256(convert_to(jsonb_build_array(p_event_id,p_sender,p_phone_number_id,p_message_digest)::text,'UTF8')),'hex');
END;
$$;

-- Gate -> current identity/context -> receipt -> NOWAIT business prelocks.
-- The gate is transaction-scoped and is never held over HTTP or OpenAI.
CREATE FUNCTION public.fn_require_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_require_scope BOOLEAN)
RETURNS public.tb_whatsapp_event_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; a UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id;
  IF NOT FOUND OR p_token IS NULL OR p_epoch IS NULL OR p_require_scope IS NULL
     OR r.event_token IS DISTINCT FROM p_token OR r.event_epoch IS DISTINCT FROM p_epoch
     OR r.event_expires_at IS NULL OR r.event_expires_at<=clock_timestamp()
     OR r.processing_state NOT IN ('RESERVED','RUNNING') THEN
    RAISE EXCEPTION 'WhatsApp event is no longer current' USING ERRCODE='40001';
  END IF;
  IF NOT public.fn_whatsapp_lease_authorized(r.user_id,r.context_lease_id,r.context_epoch) THEN
    RAISE EXCEPTION 'WhatsApp event authorization is unavailable' USING ERRCODE='40001';
  END IF;
  IF p_require_scope THEN
    IF r.processing_state <> 'RUNNING' OR r.household_id IS NULL OR r.actor_member_id IS NULL THEN
      RAISE EXCEPTION 'WhatsApp event scope is unavailable' USING ERRCODE='40001';
    END IF;
    SELECT auth_user_id INTO a FROM public.tb_users WHERE id=r.user_id;
    -- Avoid inversions with Web invitation/lifecycle transactions. A conflict
    -- aborts this transaction; callers must not retry a RUNNING agent.
    PERFORM 1 FROM auth.users WHERE id=a FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_households WHERE id=r.household_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_users WHERE id=r.user_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_household_members WHERE id=r.actor_member_id AND household_id=r.household_id FOR SHARE NOWAIT;
    PERFORM public.fn_require_whatsapp_active_context(r.user_id,r.context_lease_id,r.context_epoch,r.household_id,r.actor_member_id);
  END IF;
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF r.event_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp event is no longer current' USING ERRCODE='40001';
  END IF;
  RETURN r;
END;
$$;

CREATE FUNCTION public.fn_claim_whatsapp_event(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT,p_new_token UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f TEXT; r public.tb_whatsapp_event_receipts; admission JSONB; identity_now JSONB; selection_now JSONB; lease UUID; inserted TEXT;
BEGIN
  f:=public.fn_whatsapp_event_fingerprint(p_event_id,p_sender,p_phone_number_id,p_message_digest);
  IF p_new_token IS NULL THEN RAISE EXCEPTION 'Invalid WhatsApp event token' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF FOUND THEN
    IF r.request_digest<>f THEN RETURN jsonb_build_object('status','CONFLICT'); END IF;
    IF r.processing_state='RUNNING' AND r.event_expires_at<=clock_timestamp() THEN
      UPDATE public.tb_whatsapp_event_receipts SET processing_state=CASE WHEN business_result IS NULL THEN 'UNCERTAIN' ELSE 'COMPLETED' END,
        updated_at=clock_timestamp() WHERE external_event_id=p_event_id RETURNING * INTO r;
    END IF;
    IF r.processing_state='UNCERTAIN' THEN RETURN jsonb_build_object('status','UNCERTAIN'); END IF;
    IF r.delivery_state='UNKNOWN' THEN RETURN jsonb_build_object('status','UNKNOWN'); END IF;
    IF r.processing_state='COMPLETED' THEN
      RETURN jsonb_build_object('status',CASE WHEN r.delivery_state IN ('READY','RETRYABLE','SENDING') THEN 'READY' ELSE 'DUPLICATE' END);
    END IF;
    IF r.processing_state<>'RESERVED' OR r.event_expires_at>clock_timestamp() THEN RETURN jsonb_build_object('status','BUSY'); END IF;
  ELSIF EXISTS(SELECT 1 FROM public.tb_processed_whatsapp_events WHERE external_event_id=p_event_id) THEN
    RETURN jsonb_build_object('status','HISTORICAL');
  END IF;
  identity_now:=public.fn_resolve_whatsapp_identity_locked(p_sender);
  IF identity_now IS NULL OR (r.identity_snapshot IS NOT NULL AND r.identity_snapshot IS DISTINCT FROM identity_now) THEN
    RETURN jsonb_build_object('status','UNAVAILABLE');
  END IF;
  IF r.external_event_id IS NOT NULL THEN
    SELECT jsonb_build_array(selected_household_id,selected_member_id,menu_household_ids,menu_phone_number_id,extract(epoch FROM menu_expires_at))
      INTO selection_now FROM public.tb_whatsapp_user_contexts WHERE user_id=r.user_id FOR SHARE;
    IF r.admission_selection IS DISTINCT FROM selection_now THEN
      UPDATE public.tb_whatsapp_event_receipts SET processing_state='UNCERTAIN',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','UNCERTAIN');
    END IF;
  END IF;
  lease:=gen_random_uuid();
  admission:=public.fn_admit_whatsapp_identity_locked(identity_now,p_sender,lease,120);
  IF admission->>'status'<>'ADMITTED' THEN RETURN jsonb_build_object('status',admission->>'status'); END IF;
  IF r.external_event_id IS NULL THEN
    INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES(p_event_id) ON CONFLICT DO NOTHING RETURNING external_event_id INTO inserted;
    IF inserted IS NULL THEN
      -- A pre-receipt runtime may reserve this ID without taking our gate.
      -- Release only the lease this claim just acquired; if the fence no longer
      -- matches, abort so the lease acquisition rolls back with this transaction.
      IF NOT public.fn_release_whatsapp_context_lease(
        (identity_now->>'userId')::uuid,
        lease,
        (admission->>'epoch')::bigint
      ) THEN
        RAISE EXCEPTION 'Unable to release historical WhatsApp context lease'
          USING ERRCODE='40001';
      END IF;
      RETURN jsonb_build_object('status','HISTORICAL');
    END IF;
    SELECT jsonb_build_array(selected_household_id,selected_member_id,menu_household_ids,menu_phone_number_id,extract(epoch FROM menu_expires_at))
      INTO selection_now FROM public.tb_whatsapp_user_contexts WHERE user_id=(identity_now->>'userId')::uuid;
    INSERT INTO public.tb_whatsapp_event_receipts(external_event_id,request_digest,event_kind,processing_state,identity_snapshot,admission_selection,user_id,context_lease_id,context_epoch,event_token,event_expires_at)
    VALUES(p_event_id,f,'MESSAGE','RESERVED',identity_now,selection_now,(identity_now->>'userId')::uuid,lease,(admission->>'epoch')::bigint,p_new_token,clock_timestamp()+interval '120 seconds') RETURNING * INTO r;
  ELSE
    UPDATE public.tb_whatsapp_event_receipts SET event_token=p_new_token,event_epoch=event_epoch+1,event_expires_at=clock_timestamp()+interval '120 seconds',
      context_lease_id=lease,context_epoch=(admission->>'epoch')::bigint,updated_at=clock_timestamp()
      WHERE external_event_id=p_event_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('status','CLAIMED','epoch',r.event_epoch,'userId',r.user_id,'leaseId',lease,'contextEpoch',r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_begin_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF r.processing_state='RUNNING' THEN RETURN jsonb_build_object('status','ALREADY_STARTED'); END IF;
  UPDATE public.tb_whatsapp_event_receipts SET processing_state='RUNNING',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  RETURN jsonb_build_object('status','STARTED');
END;
$$;

CREATE FUNCTION public.fn_assert_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  RETURN r.processing_state='RUNNING';
END;
$$;

CREATE FUNCTION public.fn_bind_whatsapp_event_context(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; c public.tb_whatsapp_user_contexts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF r.processing_state<>'RUNNING' THEN RAISE EXCEPTION 'WhatsApp event has not started' USING ERRCODE='40001'; END IF;
  SELECT * INTO c FROM public.tb_whatsapp_user_contexts WHERE user_id=r.user_id;
  IF r.household_id IS NOT NULL AND (r.household_id IS DISTINCT FROM c.selected_household_id OR r.actor_member_id IS DISTINCT FROM c.selected_member_id) THEN
    RAISE EXCEPTION 'WhatsApp event scope changed' USING ERRCODE='40001';
  END IF;
  IF c.selected_household_id IS NULL THEN RAISE EXCEPTION 'WhatsApp event scope is unavailable' USING ERRCODE='40001'; END IF;
  UPDATE public.tb_whatsapp_event_receipts SET household_id=c.selected_household_id,actor_member_id=c.selected_member_id,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,true);
  RETURN jsonb_build_object('status','BOUND','householdId',r.household_id,'actorMemberId',r.actor_member_id);
END;
$$;

CREATE FUNCTION public.fn_renew_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF NOT public.fn_renew_whatsapp_context_lease(r.user_id,r.context_lease_id,r.context_epoch,120) THEN RETURN false; END IF;
  UPDATE public.tb_whatsapp_event_receipts SET event_expires_at=clock_timestamp()+interval '120 seconds',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  RETURN true;
END;
$$;

CREATE FUNCTION public.fn_finish_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_reply_template TEXT,p_reply_text TEXT,p_reply_guard JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; c public.tb_whatsapp_user_contexts; guard JSONB; draft public.tb_agent_category_drafts; proposal public.tb_pending_proposals;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF r.processing_state<>'RUNNING' OR p_reply_template IS NULL OR p_reply_text IS NULL OR p_reply_guard IS NULL
    OR octet_length(p_reply_text)>32768 OR length(p_reply_template)>64 THEN
    RAISE EXCEPTION 'Invalid WhatsApp result' USING ERRCODE='22023';
  END IF;
  SELECT * INTO c FROM public.tb_whatsapp_user_contexts WHERE user_id=r.user_id;
  -- A generic control reply (for example, no available households) must not
  -- inherit an inactive selection. Bound financial events retain their scope.
  IF r.household_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.tb_household_members
    WHERE id=c.selected_member_id AND household_id=c.selected_household_id AND user_id=r.user_id AND status='ACTIVE') THEN
    c.selected_household_id:=NULL;
    c.selected_member_id:=NULL;
  END IF;
  guard:=p_reply_guard||jsonb_build_object('householdIds',COALESCE((SELECT jsonb_agg(household_id ORDER BY household_id) FROM public.tb_household_members WHERE user_id=r.user_id AND status='ACTIVE'),'[]'::jsonb));
  r.conversation_digest:=COALESCE(r.conversation_digest,p_reply_guard->>'conversationDigest');
  IF c.menu_expires_at IS NOT NULL THEN
    guard:=guard||jsonb_build_object('menuExpiresAt',c.menu_expires_at,'menuHouseholdIds',c.menu_household_ids);
  END IF;
  IF r.household_id IS NOT NULL THEN
    SELECT * INTO draft FROM public.tb_agent_category_drafts WHERE household_id=r.household_id AND actor_member_id=r.actor_member_id AND source='WHATSAPP' AND encode(sha256(convert_to(conversation_key,'UTF8')),'hex')=r.conversation_digest;
    IF FOUND THEN guard:=guard||jsonb_build_object('draftId',draft.id,'draftUpdatedAt',draft.updated_at); END IF;
    SELECT * INTO proposal FROM public.tb_pending_proposals WHERE household_id=r.household_id AND actor_member_id=r.actor_member_id AND source='WHATSAPP' AND status='AWAITING_CONFIRMATION' AND encode(sha256(convert_to(conversation_key,'UTF8')),'hex')=r.conversation_digest;
    IF FOUND THEN guard:=guard||jsonb_build_object('proposalId',proposal.id,'proposalUpdatedAt',proposal.updated_at); END IF;
  END IF;
  -- A transactional financial checkpoint always wins over a later generic error.
  UPDATE public.tb_whatsapp_event_receipts SET processing_state='COMPLETED',delivery_state='READY',
    reply_template=CASE WHEN business_result IS NULL THEN p_reply_template ELSE reply_template END,
    reply_text=CASE WHEN business_result IS NULL THEN p_reply_text ELSE reply_text END,
    reply_guard=CASE WHEN business_result IS NULL THEN guard ELSE reply_guard END,
    household_id=COALESCE(household_id,c.selected_household_id),actor_member_id=COALESCE(actor_member_id,c.selected_member_id),
    reply_expires_at=COALESCE(reply_expires_at,clock_timestamp()+interval '72 hours'),updated_at=clock_timestamp()
    WHERE external_event_id=p_event_id;
  RETURN jsonb_build_object('status','COMPLETED');
END;
$$;

CREATE FUNCTION public.fn_fail_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  UPDATE public.tb_whatsapp_event_receipts SET processing_state=CASE WHEN business_result IS NULL THEN 'UNCERTAIN' ELSE 'COMPLETED' END,
    delivery_state=CASE WHEN business_result IS NULL THEN 'NONE' ELSE 'READY' END,updated_at=clock_timestamp()
    WHERE external_event_id=p_event_id RETURNING * INTO r;
  RETURN jsonb_build_object('status',r.processing_state);
END;
$$;

CREATE FUNCTION public.fn_complete_whatsapp_link_event(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT,p_challenge_id UUID,p_code_digest TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f TEXT; r public.tb_whatsapp_event_receipts; outcome JSONB;
BEGIN
  f:=public.fn_whatsapp_event_fingerprint(p_event_id,p_sender,p_phone_number_id,p_message_digest);
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF FOUND THEN
    IF r.request_digest<>f OR r.event_kind<>'LINK_CONTROL' THEN RETURN jsonb_build_object('status','CONFLICT'); END IF;
    RETURN jsonb_build_object('status',CASE WHEN r.delivery_state IN ('READY','RETRYABLE','SENDING') THEN 'READY' ELSE 'DUPLICATE' END);
  END IF;
  IF EXISTS(SELECT 1 FROM public.tb_processed_whatsapp_events WHERE external_event_id=p_event_id) THEN RETURN jsonb_build_object('status','HISTORICAL'); END IF;
  IF p_challenge_id IS NULL OR p_code_digest IS NULL THEN
    INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES(p_event_id);
    outcome:=jsonb_build_object('status','INVALID');
  ELSE
    outcome:=public.fn_complete_whatsapp_link_challenge(p_challenge_id,p_sender,p_code_digest,p_event_id);
  END IF;
  -- No code, digest of the code, link ID or account data is copied here.
  INSERT INTO public.tb_whatsapp_event_receipts(external_event_id,request_digest,event_kind,processing_state,delivery_state,business_result,reply_template,reply_text,reply_guard,reply_expires_at)
  VALUES(p_event_id,f,'LINK_CONTROL','COMPLETED','READY',jsonb_build_object('status',outcome->>'status'),
    'LINK_CONTROL_V1','Solicitud de vinculación procesada. Consulta el estado en la aplicación.','{}',clock_timestamp()+interval '72 hours');
  RETURN jsonb_build_object('status','READY');
END;
$$;

CREATE FUNCTION public.fn_prepare_whatsapp_delivery(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT,p_new_token UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f TEXT; r public.tb_whatsapp_event_receipts; ident JSONB; admission JSONB; c public.tb_whatsapp_user_contexts; a UUID; lease UUID;
BEGIN
  f:=public.fn_whatsapp_event_fingerprint(p_event_id,p_sender,p_phone_number_id,p_message_digest);
  IF p_new_token IS NULL THEN RAISE EXCEPTION 'Invalid delivery token' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','HISTORICAL'); END IF;
  IF r.request_digest<>f THEN RETURN jsonb_build_object('status','CONFLICT'); END IF;
  IF r.delivery_state='SENDING' THEN
    IF r.delivery_expires_at>clock_timestamp() THEN RETURN jsonb_build_object('status','BUSY'); END IF;
    UPDATE public.tb_whatsapp_event_receipts SET delivery_state='UNKNOWN',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
    RETURN jsonb_build_object('status','UNKNOWN');
  END IF;
  IF r.delivery_state IN ('ACCEPTED','UNKNOWN','BLOCKED','EXPIRED') THEN RETURN jsonb_build_object('status',r.delivery_state); END IF;
  IF r.processing_state<>'COMPLETED' OR r.delivery_state NOT IN ('READY','RETRYABLE') THEN RETURN jsonb_build_object('status','WAIT'); END IF;
  IF r.reply_text IS NULL OR r.reply_expires_at IS NULL OR r.reply_expires_at<=clock_timestamp() THEN
    UPDATE public.tb_whatsapp_event_receipts SET delivery_state='EXPIRED',reply_text=NULL,reply_guard=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
    RETURN jsonb_build_object('status','EXPIRED');
  END IF;
  IF r.event_kind='MESSAGE' THEN
    ident:=public.fn_resolve_whatsapp_identity_locked(p_sender);
    IF ident IS NULL OR r.identity_snapshot IS DISTINCT FROM ident THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='BLOCKED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','BLOCKED');
    END IF;
    -- NOWAIT prelocks precede the existing membership/eligibility helpers.
    SELECT auth_user_id INTO a FROM public.tb_users WHERE id=r.user_id;
    PERFORM 1 FROM auth.users WHERE id=a FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_households WHERE id=r.household_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_users WHERE id=r.user_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_household_members WHERE id=r.actor_member_id FOR SHARE NOWAIT;
    SELECT * INTO c FROM public.tb_whatsapp_user_contexts WHERE user_id=r.user_id FOR UPDATE;
    IF r.household_id IS NOT NULL AND (c.selected_household_id IS DISTINCT FROM r.household_id OR c.selected_member_id IS DISTINCT FROM r.actor_member_id
      OR NOT EXISTS(SELECT 1 FROM public.tb_household_members WHERE id=r.actor_member_id AND household_id=r.household_id AND user_id=r.user_id AND status='ACTIVE')) THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='BLOCKED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','BLOCKED');
    END IF;
    IF COALESCE((r.reply_guard->>'financial')::boolean,false) THEN
      BEGIN
        PERFORM public.fn_require_financial_eligibility(a,r.household_id,r.actor_member_id);
      EXCEPTION WHEN insufficient_privilege THEN
        UPDATE public.tb_whatsapp_event_receipts SET delivery_state='BLOCKED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
        RETURN jsonb_build_object('status','BLOCKED');
      END;
    END IF;
    IF r.reply_guard ? 'householdIds' THEN
      PERFORM 1 FROM public.tb_household_members WHERE user_id=r.user_id
        AND household_id IN (SELECT value::uuid FROM jsonb_array_elements_text(r.reply_guard->'householdIds')) FOR SHARE NOWAIT;
    END IF;
    IF r.reply_guard ? 'householdIds' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(r.reply_guard->'householdIds') h
      WHERE NOT EXISTS(SELECT 1 FROM public.tb_household_members WHERE user_id=r.user_id AND household_id=h.value::uuid AND status='ACTIVE')) THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='BLOCKED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','BLOCKED');
    END IF;
    IF r.reply_guard ? 'draftId' THEN
      PERFORM 1 FROM public.tb_agent_category_drafts WHERE id=(r.reply_guard->>'draftId')::uuid FOR SHARE NOWAIT;
    END IF;
    IF r.reply_guard ? 'draftId' AND NOT EXISTS(SELECT 1 FROM public.tb_agent_category_drafts
      WHERE id=(r.reply_guard->>'draftId')::uuid AND household_id=r.household_id AND actor_member_id=r.actor_member_id AND source='WHATSAPP'
        AND updated_at=(r.reply_guard->>'draftUpdatedAt')::timestamptz AND updated_at>clock_timestamp()-interval '30 minutes') THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='EXPIRED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','EXPIRED');
    END IF;
    IF r.reply_guard ? 'menuExpiresAt' AND (c.menu_expires_at IS NULL OR c.menu_expires_at<=clock_timestamp()
      OR c.menu_expires_at IS DISTINCT FROM (r.reply_guard->>'menuExpiresAt')::timestamptz
      OR to_jsonb(c.menu_household_ids) IS DISTINCT FROM r.reply_guard->'menuHouseholdIds') THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='EXPIRED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','EXPIRED');
    END IF;
    IF r.reply_guard ? 'proposalId' THEN
      PERFORM 1 FROM public.tb_pending_proposals WHERE id=(r.reply_guard->>'proposalId')::uuid FOR SHARE NOWAIT;
    END IF;
    IF r.reply_guard ? 'proposalId' AND NOT EXISTS(SELECT 1 FROM public.tb_pending_proposals
      WHERE id=(r.reply_guard->>'proposalId')::uuid AND household_id=r.household_id AND actor_member_id=r.actor_member_id
        AND source='WHATSAPP' AND status='AWAITING_CONFIRMATION' AND updated_at=(r.reply_guard->>'proposalUpdatedAt')::timestamptz) THEN
      UPDATE public.tb_whatsapp_event_receipts SET delivery_state='EXPIRED',reply_text=NULL,updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','EXPIRED');
    END IF;
    lease:=gen_random_uuid();
    admission:=public.fn_admit_whatsapp_identity_locked(ident,p_sender,lease,60);
    IF admission->>'status'<>'ADMITTED' THEN RETURN jsonb_build_object('status','BUSY'); END IF;
    UPDATE public.tb_whatsapp_event_receipts SET context_lease_id=lease,context_epoch=(admission->>'epoch')::bigint WHERE external_event_id=p_event_id;
  END IF;
  UPDATE public.tb_whatsapp_event_receipts SET delivery_state='SENDING',delivery_token=p_new_token,delivery_epoch=delivery_epoch+1,
    delivery_expires_at=clock_timestamp()+interval '60 seconds',delivery_attempts=delivery_attempts+1,updated_at=clock_timestamp()
    WHERE external_event_id=p_event_id RETURNING * INTO r;
  RETURN jsonb_build_object('status','SEND','epoch',r.delivery_epoch,'text',r.reply_text);
END;
$$;

CREATE FUNCTION public.fn_finish_whatsapp_delivery(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_outcome TEXT,p_http_status INTEGER,p_provider_code BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('ACCEPTED','RETRYABLE','UNKNOWN')
    OR (p_http_status IS NOT NULL AND p_http_status NOT BETWEEN 100 AND 599)
    OR (p_provider_code IS NOT NULL AND p_provider_code NOT BETWEEN 0 AND 9007199254740991) THEN
    RAISE EXCEPTION 'Invalid delivery outcome' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF NOT FOUND OR p_token IS NULL OR p_epoch IS NULL OR r.delivery_token IS DISTINCT FROM p_token OR r.delivery_epoch IS DISTINCT FROM p_epoch
    OR r.delivery_state<>'SENDING' OR r.delivery_expires_at IS NULL OR r.delivery_expires_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp delivery is no longer current' USING ERRCODE='40001';
  END IF;
  -- RETRYABLE is reserved for a transport that demonstrably never started HTTP.
  IF p_outcome='RETRYABLE' AND p_http_status IS NOT NULL THEN RAISE EXCEPTION 'Ambiguous delivery cannot be retried' USING ERRCODE='22023'; END IF;
  UPDATE public.tb_whatsapp_event_receipts SET delivery_state=p_outcome,http_status=p_http_status,provider_code=p_provider_code,
    updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  IF r.user_id IS NOT NULL THEN PERFORM public.fn_release_whatsapp_context_lease(r.user_id,r.context_lease_id,r.context_epoch); END IF;
  RETURN jsonb_build_object('status',p_outcome);
END;
$$;

CREATE FUNCTION public.fn_purge_whatsapp_event_payloads(p_limit INTEGER DEFAULT 1000)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n INTEGER;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'Invalid cleanup limit' USING ERRCODE='22023'; END IF;
  PERFORM pg_advisory_xact_lock(18443,43);
  WITH expired AS (SELECT external_event_id FROM public.tb_whatsapp_event_receipts
    WHERE (reply_expires_at<=clock_timestamp() AND (reply_text IS NOT NULL OR reply_guard IS NOT NULL))
       OR (created_at<=clock_timestamp()-interval '30 days' AND tombstoned_at IS NULL)
    ORDER BY created_at LIMIT p_limit FOR UPDATE)
  UPDATE public.tb_whatsapp_event_receipts r SET reply_text=NULL,reply_guard=NULL,reply_template=NULL,
    delivery_state=CASE WHEN delivery_state='SENDING' THEN 'UNKNOWN' WHEN delivery_state IN ('NONE','ACCEPTED','UNKNOWN','BLOCKED') THEN delivery_state ELSE 'EXPIRED' END,
    identity_snapshot=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE identity_snapshot END,
    admission_selection=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE admission_selection END,
    artifacts=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN '{}'::jsonb ELSE artifacts END,
    user_id=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE user_id END,
    household_id=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE household_id END,
    actor_member_id=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE actor_member_id END,
    context_lease_id=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE context_lease_id END,
    context_epoch=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE context_epoch END,
    event_token=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE event_token END,
    event_expires_at=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE event_expires_at END,
    delivery_token=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE delivery_token END,
    delivery_expires_at=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE delivery_expires_at END,
    conversation_digest=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE conversation_digest END,
    operation_digest=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE operation_digest END,
    http_status=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE http_status END,
    provider_code=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN NULL ELSE provider_code END,
    delivery_attempts=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN 0 ELSE delivery_attempts END,
    tombstoned_at=CASE WHEN created_at<=clock_timestamp()-interval '30 days' THEN clock_timestamp() ELSE tombstoned_at END,
    processing_state=CASE WHEN created_at<=clock_timestamp()-interval '30 days' AND processing_state IN ('RESERVED','RUNNING') THEN 'UNCERTAIN' ELSE processing_state END,
    updated_at=clock_timestamp() FROM expired e WHERE r.external_event_id=e.external_event_id;
  GET DIAGNOSTICS n=ROW_COUNT;
  RETURN n;
END;
$$;

DO $$
DECLARE f RECORD; role_name TEXT;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.tb_whatsapp_event_receipts FROM %I',role_name);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure AS signature,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('fn_whatsapp_event_fingerprint','fn_require_whatsapp_event','fn_claim_whatsapp_event',
      'fn_begin_whatsapp_event','fn_assert_whatsapp_event','fn_bind_whatsapp_event_context','fn_renew_whatsapp_event',
      'fn_finish_whatsapp_event','fn_fail_whatsapp_event','fn_purge_whatsapp_event_payloads',
      'fn_complete_whatsapp_link_event','fn_prepare_whatsapp_delivery','fn_finish_whatsapp_delivery') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres',f.signature);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,service_role',f.signature);
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f.signature,role_name);
    END LOOP;
    IF f.proname NOT IN ('fn_whatsapp_event_fingerprint','fn_require_whatsapp_event','fn_purge_whatsapp_event_payloads') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature);
    END IF;
  END LOOP;
END;
$$;

COMMIT;

-- 0047_whatsapp_event_operations.sql [original]
BEGIN;

-- These wrappers add event fencing/checkpoints, not financial calculations.
CREATE FUNCTION public.fn_require_whatsapp_event_conversation(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_conversation_key TEXT)
RETURNS public.tb_whatsapp_event_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; digest TEXT;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,true);
  IF p_conversation_key IS NULL OR length(p_conversation_key) NOT BETWEEN 1 AND 1024 THEN RAISE EXCEPTION 'Invalid conversation' USING ERRCODE='22023'; END IF;
  digest:=encode(sha256(convert_to(p_conversation_key,'UTF8')),'hex');
  IF r.conversation_digest IS NOT NULL AND r.conversation_digest<>digest THEN RAISE EXCEPTION 'WhatsApp event conversation changed' USING ERRCODE='40001'; END IF;
  UPDATE public.tb_whatsapp_event_receipts SET conversation_digest=digest WHERE external_event_id=p_event_id;
  RETURN r;
END;
$$;

CREATE FUNCTION public.fn_create_whatsapp_proposal_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type,p_payload JSONB)
RETURNS public.tb_pending_proposals LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; proposal public.tb_pending_proposals;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  proposal:=public.fn_create_whatsapp_pending_proposal(p_id,r.household_id,p_conversation_key,r.actor_member_id,p_operation_type,p_payload,r.user_id,r.context_lease_id,r.context_epoch);
  UPDATE public.tb_whatsapp_event_receipts SET artifacts=artifacts||jsonb_build_object(p_id::text,jsonb_build_object('updatedAt',proposal.updated_at,'operation',p_operation_type)),updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  RETURN proposal;
END;
$$;

CREATE FUNCTION public.fn_update_whatsapp_proposal_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type,p_payload JSONB,p_expected_updated_at TIMESTAMPTZ)
RETURNS public.tb_pending_proposals LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  RETURN public.fn_update_whatsapp_pending_proposal(p_id,r.household_id,p_conversation_key,r.actor_member_id,p_operation_type,p_payload,p_expected_updated_at,r.user_id,r.context_lease_id,r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_reject_whatsapp_proposal_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_proposal_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  RETURN public.fn_reject_whatsapp_pending_proposal(p_proposal_id,r.household_id,p_conversation_key,r.actor_member_id,p_operation_type,r.user_id,r.context_lease_id,r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_compensate_whatsapp_proposal_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_proposal_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; proposal public.tb_pending_proposals; artifact JSONB;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  artifact:=r.artifacts->p_proposal_id::text;
  IF artifact IS NULL OR artifact->>'operation' IS DISTINCT FROM p_operation_type::text THEN RAISE EXCEPTION 'Proposal creator is unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO proposal FROM public.tb_pending_proposals WHERE id=p_proposal_id AND household_id=r.household_id
    AND actor_member_id=r.actor_member_id AND conversation_key=p_conversation_key AND source='WHATSAPP' AND operation_type=p_operation_type FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','NOT_FOUND'); END IF;
  IF proposal.status<>'AWAITING_CONFIRMATION' OR proposal.updated_at IS DISTINCT FROM (artifact->>'updatedAt')::timestamptz THEN
    RETURN jsonb_build_object('status','VERSION_CONFLICT');
  END IF;
  DELETE FROM public.tb_pending_proposals WHERE id=proposal.id;
  RETURN jsonb_build_object('status','REMOVED');
END;
$$;

CREATE FUNCTION public.fn_create_whatsapp_draft_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type,p_payload JSONB,p_status public.agent_category_draft_status)
RETURNS public.tb_agent_category_drafts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  RETURN public.fn_create_whatsapp_agent_draft(p_id,r.household_id,r.actor_member_id,p_conversation_key,p_operation_type,p_payload,p_status,r.user_id,r.context_lease_id,r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_update_whatsapp_draft_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_conversation_key TEXT,p_operation_type public.pending_operation_type,p_payload JSONB,p_status public.agent_category_draft_status,p_expected_updated_at TIMESTAMPTZ)
RETURNS public.tb_agent_category_drafts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  RETURN public.fn_update_whatsapp_agent_draft(p_id,r.household_id,r.actor_member_id,p_conversation_key,p_operation_type,p_payload,p_status,p_expected_updated_at,r.user_id,r.context_lease_id,r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_delete_whatsapp_draft_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_conversation_key TEXT,p_expected_updated_at TIMESTAMPTZ)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  RETURN public.fn_delete_whatsapp_agent_draft(p_id,r.household_id,r.actor_member_id,p_conversation_key,p_expected_updated_at,r.user_id,r.context_lease_id,r.context_epoch);
END;
$$;

CREATE FUNCTION public.fn_confirm_whatsapp_expense_event(
  p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_proposal_id UUID,p_conversation_key TEXT,p_expected_updated_at TIMESTAMPTZ,
  p_paid_by UUID,p_category_id UUID,p_receipt_id UUID,p_merchant TEXT,p_total_amount NUMERIC,p_expense_date DATE,p_description TEXT,p_items JSONB,p_distributions JSONB
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; outcome JSONB; digest TEXT;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  digest:=encode(sha256(convert_to(jsonb_build_array('EXPENSE',p_proposal_id,p_expected_updated_at,p_paid_by,p_category_id,p_receipt_id,p_merchant,p_total_amount,p_expense_date,p_description,p_items,p_distributions)::text,'UTF8')),'hex');
  IF r.business_result IS NOT NULL THEN
    IF r.operation_digest IS DISTINCT FROM digest THEN RAISE EXCEPTION 'Event operation changed' USING ERRCODE='40001'; END IF;
    RETURN r.business_result;
  END IF;
  outcome:=public.fn_confirm_pending_expense_eligible(NULL,p_proposal_id,r.household_id,p_conversation_key,r.actor_member_id,'WHATSAPP',p_expected_updated_at,
    r.actor_member_id,p_paid_by,p_category_id,p_receipt_id,p_merchant,p_total_amount,p_expense_date,p_description,'WHATSAPP',p_items,p_distributions,r.user_id,r.context_lease_id,r.context_epoch);
  IF outcome->>'status' IN ('CREATED','ALREADY_COMPLETED') AND outcome->>'expense_id' IS NOT NULL THEN
    UPDATE public.tb_whatsapp_event_receipts SET business_result=outcome,operation_digest=digest,delivery_state='READY',
      reply_template='EXPENSE_CONFIRMED_V1',reply_text='Gasto confirmado.',reply_guard='{"financial":true}',
      reply_expires_at=clock_timestamp()+interval '72 hours',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  END IF;
  RETURN outcome;
END;
$$;

CREATE FUNCTION public.fn_confirm_whatsapp_income_event(
  p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_proposal_id UUID,p_conversation_key TEXT,p_expected_updated_at TIMESTAMPTZ,
  p_member_id UUID,p_amount NUMERIC,p_income_date DATE,p_description TEXT,p_category_id UUID
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; outcome JSONB; digest TEXT;
BEGIN
  r:=public.fn_require_whatsapp_event_conversation(p_event_id,p_token,p_epoch,p_conversation_key);
  digest:=encode(sha256(convert_to(jsonb_build_array('INCOME',p_proposal_id,p_expected_updated_at,p_member_id,p_amount,p_income_date,p_description,p_category_id)::text,'UTF8')),'hex');
  IF r.business_result IS NOT NULL THEN
    IF r.operation_digest IS DISTINCT FROM digest THEN RAISE EXCEPTION 'Event operation changed' USING ERRCODE='40001'; END IF;
    RETURN r.business_result;
  END IF;
  outcome:=public.fn_confirm_pending_income_eligible(NULL,p_proposal_id,r.household_id,p_conversation_key,r.actor_member_id,'WHATSAPP',p_expected_updated_at,
    r.actor_member_id,p_member_id,p_amount,p_income_date,p_description,p_category_id,r.user_id,r.context_lease_id,r.context_epoch);
  IF outcome->>'status' IN ('CREATED','ALREADY_COMPLETED') AND outcome->>'income_id' IS NOT NULL THEN
    UPDATE public.tb_whatsapp_event_receipts SET business_result=outcome,operation_digest=digest,delivery_state='READY',
      reply_template='INCOME_CONFIRMED_V1',reply_text='Ingreso confirmado.',reply_guard='{"financial":true}',
      reply_expires_at=clock_timestamp()+interval '72 hours',updated_at=clock_timestamp() WHERE external_event_id=p_event_id;
  END IF;
  RETURN outcome;
END;
$$;

CREATE FUNCTION public.fn_insert_whatsapp_category_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_id UUID,p_name TEXT,p_movement_type TEXT,p_parent_id UUID)
RETURNS public.tb_categories LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE category public.tb_categories;
BEGIN
  PERFORM public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,true);
  PERFORM 1 FROM public.tb_categories WHERE id=p_parent_id AND level='MACRO' AND movement_type=p_movement_type AND is_active FOR SHARE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Category parent is unavailable' USING ERRCODE='22023'; END IF;
  INSERT INTO public.tb_categories(id,movement_type,level,parent_id,name,description,is_active)
    VALUES(p_id,p_movement_type,'MICRO',p_parent_id,p_name,NULL,true) RETURNING * INTO category;
  RETURN category;
END;
$$;

CREATE FUNCTION public.fn_transition_whatsapp_event_context(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_phone_number_id TEXT,p_action TEXT,
  p_household_id UUID DEFAULT NULL,p_member_id UUID DEFAULT NULL,p_household_ids UUID[] DEFAULT NULL,p_option_number INTEGER DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF r.processing_state<>'RUNNING' OR r.household_id IS NOT NULL THEN RAISE EXCEPTION 'Event cannot change household context' USING ERRCODE='40001'; END IF;
  RETURN public.fn_transition_whatsapp_household_context(r.user_id,p_phone_number_id,r.context_lease_id,r.context_epoch,p_action,p_household_id,p_member_id,p_household_ids,p_option_number);
END;
$$;

DO $$
DECLARE f RECORD; role_name TEXT;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('fn_require_whatsapp_event_conversation','fn_create_whatsapp_proposal_event',
      'fn_update_whatsapp_proposal_event','fn_reject_whatsapp_proposal_event','fn_compensate_whatsapp_proposal_event',
      'fn_create_whatsapp_draft_event','fn_update_whatsapp_draft_event','fn_delete_whatsapp_draft_event',
      'fn_confirm_whatsapp_expense_event','fn_confirm_whatsapp_income_event','fn_transition_whatsapp_event_context','fn_insert_whatsapp_category_event') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres',f.signature);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,service_role',f.signature);
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I',f.signature,role_name);
    END LOOP;
    IF f.proname<>'fn_require_whatsapp_event_conversation' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature); END IF;
  END LOOP;
END;
$$;

COMMIT;

-- 0048_web_jwt_financial_context.sql [original]
BEGIN;

-- Web entry points derive identity from the PostgREST request JWT. Existing
-- service_role paths remain available until the separately authorized cut.
CREATE FUNCTION public.fn_require_web_financial_context(
  p_household_id uuid, p_actor_member_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_auth_user_id uuid; v_user_id uuid; v_email text; v_confirmed timestamptz;
BEGIN
  v_auth_user_id := auth.uid();
  IF v_auth_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated'
     OR p_household_id IS NULL OR p_actor_member_id IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE='42501', DETAIL='HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT email,email_confirmed_at INTO v_email,v_confirmed
    FROM auth.users WHERE id=v_auth_user_id FOR SHARE;
  IF NOT FOUND OR nullif(btrim(v_email),'') IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE='42501', DETAIL='HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  PERFORM 1 FROM public.tb_households WHERE id=p_household_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE='42501', DETAIL='HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT id INTO v_user_id FROM public.tb_users WHERE auth_user_id=v_auth_user_id FOR SHARE;
  IF NOT FOUND OR NOT public.fn_lock_whatsapp_active_membership(v_user_id,p_household_id,p_actor_member_id) THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE='42501', DETAIL='HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  RETURN v_user_id;
END;
$$;

-- The first migrated Web write is draft creation. No WhatsApp or receipt
-- arguments are accepted; the source is fixed in SQL.
CREATE FUNCTION public.fn_create_web_agent_draft(
  p_id uuid, p_household_id uuid, p_actor_member_id uuid,
  p_conversation_key text, p_operation_type public.pending_operation_type,
  p_payload jsonb, p_status public.agent_category_draft_status
) RETURNS public.tb_agent_category_drafts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_row public.tb_agent_category_drafts;
BEGIN
  PERFORM public.fn_require_web_financial_context(p_household_id,p_actor_member_id);
  IF p_id IS NULL OR nullif(btrim(p_conversation_key),'') IS NULL
     OR p_payload IS NULL OR p_status IS NULL THEN
    RAISE EXCEPTION 'Invalid Web draft' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.tb_agent_category_drafts
    (id,household_id,actor_member_id,conversation_key,source,operation_type,payload,status)
  VALUES (p_id,p_household_id,p_actor_member_id,p_conversation_key,'WEB',p_operation_type,p_payload,p_status)
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$$;

ALTER FUNCTION public.fn_require_web_financial_context(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.fn_create_web_agent_draft(uuid,uuid,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_require_web_financial_context(uuid,uuid) FROM PUBLIC,service_role;
REVOKE ALL ON FUNCTION public.fn_create_web_agent_draft(uuid,uuid,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status) FROM PUBLIC,service_role;
REVOKE ALL ON FUNCTION public.fn_require_web_financial_context(uuid,uuid) FROM anon,authenticated;
REVOKE ALL ON FUNCTION public.fn_create_web_agent_draft(uuid,uuid,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status) FROM anon;
GRANT EXECUTE ON FUNCTION public.fn_create_web_agent_draft(uuid,uuid,uuid,text,public.pending_operation_type,jsonb,public.agent_category_draft_status) TO authenticated;

COMMIT;

-- 0049_restrict_agent_category_drafts_access.sql [original]
BEGIN;

-- Client roles must use the guarded Web entry point or the privileged
-- WhatsApp event wrappers. Keep existing service_role consumers intact.
REVOKE ALL PRIVILEGES ON TABLE public.tb_agent_category_drafts
  FROM PUBLIC, anon, authenticated;

ALTER TABLE public.tb_agent_category_drafts ENABLE ROW LEVEL SECURITY;

REVOKE EXECUTE ON FUNCTION public.fn_create_whatsapp_agent_draft(
  uuid, uuid, uuid, text, public.pending_operation_type, jsonb,
  public.agent_category_draft_status, uuid, uuid, bigint
) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.fn_update_whatsapp_agent_draft(
  uuid, uuid, uuid, text, public.pending_operation_type, jsonb,
  public.agent_category_draft_status, timestamptz, uuid, uuid, bigint
) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.fn_delete_whatsapp_agent_draft(
  uuid, uuid, uuid, text, timestamptz, uuid, uuid, bigint
) FROM PUBLIC, anon, authenticated;

COMMIT;

-- 0050_nullable_tb_users_external_identifier.sql [original]
BEGIN;

ALTER TABLE public.tb_users
  ALTER COLUMN external_identifier DROP NOT NULL;

COMMIT;

-- 0051_whatsapp_admission_drain_barrier.sql [original]
BEGIN;

-- Serialize gate changes with every 0043-0047 WhatsApp mutation/admission.
SELECT pg_catalog.pg_advisory_xact_lock(18443,43);

CREATE TABLE public.tb_whatsapp_admission_gate (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  mode TEXT NOT NULL CHECK (mode IN ('OPEN','DRAINING','LINK_ONLY')),
  generation BIGINT NOT NULL CHECK (generation BETWEEN 1 AND 9007199254740991),
  draining_generation BIGINT,
  drain_started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK ((mode='DRAINING') = (draining_generation IS NOT NULL)),
  CHECK ((mode='DRAINING') = (drain_started_at IS NOT NULL))
);
ALTER TABLE public.tb_whatsapp_admission_gate OWNER TO postgres;
ALTER TABLE public.tb_whatsapp_admission_gate ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_whatsapp_admission_gate FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO public.tb_whatsapp_admission_gate(singleton,mode,generation)
VALUES (TRUE,'OPEN',1);

ALTER TABLE public.tb_whatsapp_user_contexts
  ADD COLUMN processing_admission_generation BIGINT;
UPDATE public.tb_whatsapp_user_contexts
SET processing_admission_generation=1
WHERE processing_lease_id IS NOT NULL;
ALTER TABLE public.tb_whatsapp_user_contexts
  ADD CONSTRAINT ck_whatsapp_context_lease_generation
  CHECK ((processing_lease_id IS NULL) = (processing_admission_generation IS NULL));

ALTER TABLE public.tb_whatsapp_event_receipts
  DROP CONSTRAINT tb_whatsapp_event_receipts_processing_state_check,
  ADD CONSTRAINT ck_whatsapp_receipt_processing_state
    CHECK (processing_state IN ('RESERVED','RUNNING','COMPLETED','UNCERTAIN','HISTORICAL','PAUSED')),
  ADD COLUMN admission_generation BIGINT NOT NULL DEFAULT 1
    CHECK (admission_generation BETWEEN 1 AND 9007199254740991);

CREATE FUNCTION public.fn_guard_whatsapp_context_generation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate;
BEGIN
  IF NEW.processing_lease_id IS NULL THEN
    NEW.processing_admission_generation:=NULL;
  ELSIF NEW.processing_lease_id IS DISTINCT FROM OLD.processing_lease_id THEN
    SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
    IF gate.mode='OPEN' THEN
      NEW.processing_admission_generation:=gate.generation;
    ELSIF gate.mode='DRAINING' THEN
      -- Only the receipt delivery path can admit a short lease while draining;
      -- legacy admission entry points are separately closed below.
      NEW.processing_admission_generation:=gate.draining_generation;
    ELSE
      RAISE EXCEPTION 'WhatsApp admission is link-only' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.fn_guard_whatsapp_context_generation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_guard_whatsapp_context_generation() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tr_whatsapp_context_generation
BEFORE UPDATE OF processing_lease_id,processing_admission_generation
ON public.tb_whatsapp_user_contexts
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_whatsapp_context_generation();

CREATE FUNCTION public.fn_guard_whatsapp_receipt_generation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate;
BEGIN
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  IF TG_OP='INSERT' THEN
    NEW.admission_generation:=CASE WHEN gate.mode='DRAINING' THEN gate.draining_generation ELSE gate.generation END;
    IF gate.mode='DRAINING'
       AND (NEW.event_kind<>'MESSAGE' OR NEW.processing_state<>'PAUSED') THEN
      RAISE EXCEPTION 'WhatsApp drain rejects new event admissions' USING ERRCODE='42501';
    END IF;
    IF gate.mode='LINK_ONLY'
       AND ((NEW.event_kind='MESSAGE' AND NEW.processing_state<>'PAUSED')
         OR (NEW.event_kind='LINK_CONTROL' AND NEW.processing_state<>'COMPLETED')) THEN
      RAISE EXCEPTION 'WhatsApp admission is link-only' USING ERRCODE='42501';
    END IF;
  ELSE
    NEW.admission_generation:=OLD.admission_generation;
    IF gate.mode='DRAINING' AND NEW.admission_generation IS DISTINCT FROM gate.draining_generation THEN
      RAISE EXCEPTION 'WhatsApp receipt belongs to a stale admission generation' USING ERRCODE='40001';
    END IF;
    IF gate.mode='DRAINING' AND OLD.processing_state='RESERVED' AND NEW.processing_state='RUNNING' THEN
      RAISE EXCEPTION 'WhatsApp drain does not begin reserved work' USING ERRCODE='40001';
    END IF;
    IF gate.mode='LINK_ONLY' AND NEW.event_kind='MESSAGE'
       AND (NEW.processing_state IN ('RESERVED','RUNNING')
         OR NEW.delivery_state IN ('READY','RETRYABLE','SENDING','UNKNOWN')) THEN
      RAISE EXCEPTION 'WhatsApp financial event is fenced by link-only mode' USING ERRCODE='40001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.fn_guard_whatsapp_receipt_generation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_guard_whatsapp_receipt_generation() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER tr_whatsapp_receipt_generation
BEFORE INSERT OR UPDATE OF admission_generation,processing_state,delivery_state
ON public.tb_whatsapp_event_receipts
FOR EACH ROW EXECUTE FUNCTION public.fn_guard_whatsapp_receipt_generation();

CREATE OR REPLACE FUNCTION public.fn_whatsapp_lease_authorized(p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_context public.tb_whatsapp_user_contexts; v_identity JSONB; gate public.tb_whatsapp_admission_gate;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  SELECT * INTO v_context FROM public.tb_whatsapp_user_contexts WHERE user_id=p_user_id FOR SHARE;
  IF NOT FOUND OR p_lease_id IS NULL OR p_lease_epoch IS NULL
     OR v_context.processing_lease_id IS DISTINCT FROM p_lease_id
     OR v_context.processing_epoch IS DISTINCT FROM p_lease_epoch
     OR v_context.processing_expires_at IS NULL OR v_context.processing_expires_at<=pg_catalog.clock_timestamp()
     OR v_context.authorization_origin IS NULL
     OR gate.mode='LINK_ONLY'
     OR (gate.mode='OPEN' AND v_context.processing_admission_generation IS DISTINCT FROM gate.generation)
     OR (gate.mode='DRAINING' AND v_context.processing_admission_generation IS DISTINCT FROM gate.draining_generation) THEN
    RETURN false;
  END IF;
  -- During drain, only a receipt-aware worker that began before the close may
  -- keep using this lease. Legacy workers have no matching RUNNING receipt.
  IF gate.mode='DRAINING' AND NOT EXISTS (
    SELECT 1 FROM public.tb_whatsapp_event_receipts r
    WHERE r.event_kind='MESSAGE' AND r.processing_state='RUNNING'
      AND r.user_id=p_user_id AND r.context_lease_id=p_lease_id AND r.context_epoch=p_lease_epoch
      AND r.admission_generation=gate.draining_generation
      AND r.event_expires_at>pg_catalog.clock_timestamp()
  ) THEN
    RETURN false;
  END IF;
  v_identity:=public.fn_resolve_whatsapp_identity_locked(v_context.authorization_sender);
  RETURN COALESCE(v_identity IS NOT NULL
    AND (v_identity->>'userId')::uuid=p_user_id
    AND v_identity->>'origin'=v_context.authorization_origin
    AND (v_identity->>'linkId')::uuid IS NOT DISTINCT FROM v_context.authorization_link_id
    AND (v_identity->>'authorizationVersion')::bigint IS NOT DISTINCT FROM v_context.authorization_version,false);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_renew_whatsapp_context_lease(
  p_user_id UUID,p_lease_id UUID,p_lease_epoch BIGINT,p_lease_seconds INTEGER DEFAULT 120
)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  IF gate.mode<>'OPEN' OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300
     OR NOT public.fn_whatsapp_lease_authorized(p_user_id,p_lease_id,p_lease_epoch) THEN
    RETURN false;
  END IF;
  UPDATE public.tb_whatsapp_user_contexts SET processing_expires_at=pg_catalog.clock_timestamp()+pg_catalog.make_interval(secs=>p_lease_seconds),
    updated_at=pg_catalog.clock_timestamp()
  WHERE user_id=p_user_id AND processing_lease_id=p_lease_id AND processing_epoch=p_lease_epoch
    AND processing_expires_at>pg_catalog.clock_timestamp();
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_admit_whatsapp_sender(p_sender TEXT,p_lease_id UUID,p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_identity JSONB; gate public.tb_whatsapp_admission_gate;
BEGIN
  IF p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp sender' USING ERRCODE='22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  IF gate.mode<>'OPEN' THEN RETURN jsonb_build_object('status','PAUSED','acquired',false); END IF;
  v_identity:=public.fn_resolve_whatsapp_identity_locked(p_sender);
  RETURN public.fn_admit_whatsapp_identity_locked(v_identity,p_sender,p_lease_id,p_lease_seconds);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_acquire_whatsapp_context_lease(p_user_id UUID,p_lease_id UUID,p_lease_seconds INTEGER DEFAULT 120)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v_sender TEXT; v_identity JSONB; gate public.tb_whatsapp_admission_gate;
BEGIN
  IF p_user_id IS NULL OR p_lease_id IS NULL OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 30 AND 300 THEN
    RAISE EXCEPTION 'Invalid WhatsApp context lease input' USING ERRCODE='22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  IF gate.mode<>'OPEN' THEN RETURN jsonb_build_object('acquired',false,'epoch',NULL,'status','PAUSED'); END IF;
  SELECT external_identifier INTO v_sender FROM public.tb_users WHERE id=p_user_id FOR SHARE;
  v_identity:=public.fn_resolve_whatsapp_identity_locked(v_sender);
  IF v_identity IS NULL OR v_identity->>'origin'<>'LEGACY' OR (v_identity->>'userId')::uuid IS DISTINCT FROM p_user_id
     OR EXISTS(SELECT 1 FROM public.tb_whatsapp_links WHERE user_id=p_user_id) THEN
    RETURN jsonb_build_object('acquired',false,'epoch',NULL);
  END IF;
  RETURN public.fn_admit_whatsapp_identity_locked(v_identity,v_sender,p_lease_id,p_lease_seconds);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_require_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT,p_require_scope BOOLEAN)
RETURNS public.tb_whatsapp_event_receipts LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts; a UUID; gate public.tb_whatsapp_admission_gate;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id;
  IF NOT FOUND OR p_token IS NULL OR p_epoch IS NULL OR p_require_scope IS NULL
     OR r.event_token IS DISTINCT FROM p_token OR r.event_epoch IS DISTINCT FROM p_epoch
     OR r.event_expires_at IS NULL OR r.event_expires_at<=pg_catalog.clock_timestamp()
     OR r.processing_state NOT IN ('RESERVED','RUNNING')
     OR (gate.mode='OPEN' AND r.admission_generation IS DISTINCT FROM gate.generation)
     OR (gate.mode='DRAINING' AND r.admission_generation IS DISTINCT FROM gate.draining_generation)
     OR (gate.mode='DRAINING' AND r.processing_state<>'RUNNING')
     OR gate.mode='LINK_ONLY' THEN
    RAISE EXCEPTION 'WhatsApp event is no longer current' USING ERRCODE='40001';
  END IF;
  IF NOT public.fn_whatsapp_lease_authorized(r.user_id,r.context_lease_id,r.context_epoch) THEN
    RAISE EXCEPTION 'WhatsApp event authorization is unavailable' USING ERRCODE='40001';
  END IF;
  IF p_require_scope THEN
    IF r.processing_state<>'RUNNING' OR r.household_id IS NULL OR r.actor_member_id IS NULL THEN
      RAISE EXCEPTION 'WhatsApp event scope is unavailable' USING ERRCODE='40001';
    END IF;
    SELECT auth_user_id INTO a FROM public.tb_users WHERE id=r.user_id;
    PERFORM 1 FROM auth.users WHERE id=a FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_households WHERE id=r.household_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_users WHERE id=r.user_id FOR SHARE NOWAIT;
    PERFORM 1 FROM public.tb_household_members WHERE id=r.actor_member_id AND household_id=r.household_id FOR SHARE NOWAIT;
    PERFORM public.fn_require_whatsapp_active_context(r.user_id,r.context_lease_id,r.context_epoch,r.household_id,r.actor_member_id);
  END IF;
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF r.event_expires_at<=pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'WhatsApp event is no longer current' USING ERRCODE='40001';
  END IF;
  RETURN r;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_renew_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate; r public.tb_whatsapp_event_receipts;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  IF gate.mode<>'OPEN' THEN RETURN false; END IF;
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF NOT public.fn_renew_whatsapp_context_lease(r.user_id,r.context_lease_id,r.context_epoch,120) THEN RETURN false; END IF;
  UPDATE public.tb_whatsapp_event_receipts SET event_expires_at=pg_catalog.clock_timestamp()+interval '120 seconds',
    updated_at=pg_catalog.clock_timestamp() WHERE external_event_id=p_event_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_claim_whatsapp_event(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT,p_new_token UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f TEXT; r public.tb_whatsapp_event_receipts; admission JSONB; identity_now JSONB; selection_now JSONB; lease UUID; inserted TEXT; gate public.tb_whatsapp_admission_gate;
BEGIN
  f:=public.fn_whatsapp_event_fingerprint(p_event_id,p_sender,p_phone_number_id,p_message_digest);
  IF p_new_token IS NULL THEN RAISE EXCEPTION 'Invalid WhatsApp event token' USING ERRCODE='22023'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR SHARE;
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF FOUND THEN
    IF r.request_digest<>f THEN RETURN jsonb_build_object('status','CONFLICT'); END IF;
    IF r.processing_state='PAUSED' THEN RETURN jsonb_build_object('status','PAUSED'); END IF;
    IF gate.mode='LINK_ONLY' AND r.event_kind='MESSAGE' THEN RETURN jsonb_build_object('status','PAUSED'); END IF;
    IF r.processing_state='RESERVED' AND gate.mode<>'OPEN' THEN
      UPDATE public.tb_whatsapp_event_receipts SET processing_state='PAUSED',event_token=NULL,event_expires_at=NULL,updated_at=pg_catalog.clock_timestamp()
        WHERE external_event_id=p_event_id RETURNING * INTO r;
      IF r.user_id IS NOT NULL AND r.context_lease_id IS NOT NULL THEN
        UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,
          processing_epoch=processing_epoch+1,processing_admission_generation=NULL,updated_at=pg_catalog.clock_timestamp()
        WHERE user_id=r.user_id AND processing_lease_id=r.context_lease_id AND processing_epoch=r.context_epoch;
      END IF;
      RETURN jsonb_build_object('status','PAUSED');
    END IF;
    IF r.processing_state='RUNNING' AND r.event_expires_at<=pg_catalog.clock_timestamp() THEN
      UPDATE public.tb_whatsapp_event_receipts SET processing_state=CASE WHEN business_result IS NULL THEN 'UNCERTAIN' ELSE 'COMPLETED' END,
        updated_at=pg_catalog.clock_timestamp() WHERE external_event_id=p_event_id RETURNING * INTO r;
    END IF;
    IF r.processing_state='UNCERTAIN' THEN RETURN jsonb_build_object('status','UNCERTAIN'); END IF;
    IF r.delivery_state='UNKNOWN' THEN RETURN jsonb_build_object('status','UNKNOWN'); END IF;
    IF r.processing_state='COMPLETED' THEN
      RETURN jsonb_build_object('status',CASE WHEN r.delivery_state IN ('READY','RETRYABLE','SENDING') AND gate.mode<>'LINK_ONLY' THEN 'READY' ELSE 'DUPLICATE' END);
    END IF;
    IF r.processing_state<>'RESERVED' OR r.event_expires_at>pg_catalog.clock_timestamp() THEN RETURN jsonb_build_object('status','BUSY'); END IF;
  ELSIF EXISTS(SELECT 1 FROM public.tb_processed_whatsapp_events WHERE external_event_id=p_event_id) THEN
    RETURN jsonb_build_object('status','HISTORICAL');
  ELSIF gate.mode<>'OPEN' THEN
    INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES(p_event_id) ON CONFLICT DO NOTHING RETURNING external_event_id INTO inserted;
    IF inserted IS NULL THEN RETURN jsonb_build_object('status','HISTORICAL'); END IF;
    INSERT INTO public.tb_whatsapp_event_receipts(external_event_id,request_digest,event_kind,processing_state,delivery_state,admission_generation)
    VALUES(p_event_id,f,'MESSAGE','PAUSED','NONE',gate.generation);
    RETURN jsonb_build_object('status','PAUSED');
  END IF;
  identity_now:=public.fn_resolve_whatsapp_identity_locked(p_sender);
  IF identity_now IS NULL OR (r.identity_snapshot IS NOT NULL AND r.identity_snapshot IS DISTINCT FROM identity_now) THEN
    RETURN jsonb_build_object('status','UNAVAILABLE');
  END IF;
  IF r.external_event_id IS NOT NULL THEN
    SELECT jsonb_build_array(selected_household_id,selected_member_id,menu_household_ids,menu_phone_number_id,extract(epoch FROM menu_expires_at))
      INTO selection_now FROM public.tb_whatsapp_user_contexts WHERE user_id=r.user_id FOR SHARE;
    IF r.admission_selection IS DISTINCT FROM selection_now THEN
      UPDATE public.tb_whatsapp_event_receipts SET processing_state='UNCERTAIN',updated_at=pg_catalog.clock_timestamp() WHERE external_event_id=p_event_id;
      RETURN jsonb_build_object('status','UNCERTAIN');
    END IF;
  END IF;
  lease:=pg_catalog.gen_random_uuid();
  admission:=public.fn_admit_whatsapp_identity_locked(identity_now,p_sender,lease,120);
  IF admission->>'status'<>'ADMITTED' THEN RETURN jsonb_build_object('status',admission->>'status'); END IF;
  IF r.external_event_id IS NULL THEN
    INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES(p_event_id) ON CONFLICT DO NOTHING RETURNING external_event_id INTO inserted;
    IF inserted IS NULL THEN
      IF NOT public.fn_release_whatsapp_context_lease((identity_now->>'userId')::uuid,lease,(admission->>'epoch')::bigint) THEN
        RAISE EXCEPTION 'Unable to release historical WhatsApp context lease' USING ERRCODE='40001';
      END IF;
      RETURN jsonb_build_object('status','HISTORICAL');
    END IF;
    SELECT jsonb_build_array(selected_household_id,selected_member_id,menu_household_ids,menu_phone_number_id,extract(epoch FROM menu_expires_at))
      INTO selection_now FROM public.tb_whatsapp_user_contexts WHERE user_id=(identity_now->>'userId')::uuid;
    INSERT INTO public.tb_whatsapp_event_receipts(external_event_id,request_digest,event_kind,processing_state,identity_snapshot,admission_selection,
      user_id,context_lease_id,context_epoch,event_token,event_expires_at,admission_generation)
    VALUES(p_event_id,f,'MESSAGE','RESERVED',identity_now,selection_now,(identity_now->>'userId')::uuid,lease,
      (admission->>'epoch')::bigint,p_new_token,pg_catalog.clock_timestamp()+interval '120 seconds',gate.generation) RETURNING * INTO r;
  ELSE
    UPDATE public.tb_whatsapp_event_receipts SET event_token=p_new_token,event_epoch=event_epoch+1,event_expires_at=pg_catalog.clock_timestamp()+interval '120 seconds',
      context_lease_id=lease,context_epoch=(admission->>'epoch')::bigint,updated_at=pg_catalog.clock_timestamp()
      WHERE external_event_id=p_event_id RETURNING * INTO r;
  END IF;
  RETURN jsonb_build_object('status','CLAIMED','epoch',r.event_epoch,'userId',r.user_id,'leaseId',lease,'contextEpoch',r.context_epoch);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_begin_whatsapp_event(p_event_id TEXT,p_token UUID,p_epoch BIGINT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r public.tb_whatsapp_event_receipts;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF FOUND AND r.processing_state='PAUSED' THEN RETURN jsonb_build_object('status','PAUSED'); END IF;
  r:=public.fn_require_whatsapp_event(p_event_id,p_token,p_epoch,false);
  IF r.processing_state='RUNNING' THEN RETURN jsonb_build_object('status','ALREADY_STARTED'); END IF;
  UPDATE public.tb_whatsapp_event_receipts SET processing_state='RUNNING',updated_at=pg_catalog.clock_timestamp() WHERE external_event_id=p_event_id;
  RETURN jsonb_build_object('status','STARTED');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_complete_whatsapp_link_event(p_event_id TEXT,p_sender TEXT,p_phone_number_id TEXT,p_message_digest TEXT,p_challenge_id UUID,p_code_digest TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE f TEXT; r public.tb_whatsapp_event_receipts; outcome JSONB; gate public.tb_whatsapp_admission_gate;
BEGIN
  f:=public.fn_whatsapp_event_fingerprint(p_event_id,p_sender,p_phone_number_id,p_message_digest);
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR SHARE;
  SELECT * INTO r FROM public.tb_whatsapp_event_receipts WHERE external_event_id=p_event_id FOR UPDATE;
  IF FOUND THEN
    IF r.request_digest<>f OR r.event_kind<>'LINK_CONTROL' THEN RETURN jsonb_build_object('status','CONFLICT'); END IF;
    RETURN jsonb_build_object('status',CASE WHEN r.delivery_state IN ('READY','RETRYABLE','SENDING') THEN 'READY' ELSE 'DUPLICATE' END);
  END IF;
  IF EXISTS(SELECT 1 FROM public.tb_processed_whatsapp_events WHERE external_event_id=p_event_id) THEN RETURN jsonb_build_object('status','HISTORICAL'); END IF;
  IF gate.mode='DRAINING' THEN RETURN jsonb_build_object('status','PAUSED'); END IF;
  IF p_challenge_id IS NULL OR p_code_digest IS NULL THEN
    INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES(p_event_id);
    outcome:=jsonb_build_object('status','INVALID');
  ELSE
    outcome:=public.fn_complete_whatsapp_link_challenge(p_challenge_id,p_sender,p_code_digest,p_event_id);
  END IF;
  INSERT INTO public.tb_whatsapp_event_receipts(external_event_id,request_digest,event_kind,processing_state,delivery_state,business_result,
    reply_template,reply_text,reply_guard,reply_expires_at,admission_generation)
  VALUES(p_event_id,f,'LINK_CONTROL','COMPLETED','READY',jsonb_build_object('status',outcome->>'status'),
    'LINK_CONTROL_V1','Solicitud de vinculación procesada. Consulta el estado en la aplicación.','{}',
    pg_catalog.clock_timestamp()+interval '72 hours',gate.generation);
  RETURN jsonb_build_object('status','READY');
END;
$$;

CREATE FUNCTION public.fn_whatsapp_admission_counts()
RETURNS JSONB LANGUAGE SQL SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT jsonb_build_object(
    'reserved',count(*) FILTER (WHERE processing_state='RESERVED'),
    'running',count(*) FILTER (WHERE processing_state='RUNNING'),
    'uncertain',count(*) FILTER (WHERE processing_state='UNCERTAIN'),
    'ready',count(*) FILTER (WHERE delivery_state='READY'),
    'retryable',count(*) FILTER (WHERE delivery_state='RETRYABLE'),
    'sending',count(*) FILTER (WHERE delivery_state='SENDING'),
    'unknown',count(*) FILTER (WHERE delivery_state='UNKNOWN'),
    'leases_active',(SELECT count(*) FROM public.tb_whatsapp_user_contexts WHERE processing_lease_id IS NOT NULL AND processing_expires_at>pg_catalog.clock_timestamp()),
    'leases_expired',(SELECT count(*) FROM public.tb_whatsapp_user_contexts WHERE processing_lease_id IS NOT NULL AND (processing_expires_at IS NULL OR processing_expires_at<=pg_catalog.clock_timestamp())),
    'legacy_unreceipted',(SELECT count(*) FROM public.tb_processed_whatsapp_events e
       CROSS JOIN public.tb_whatsapp_admission_gate g
       WHERE g.singleton=TRUE AND g.mode='DRAINING'
         AND e.processed_at>=g.drain_started_at
         AND NOT EXISTS(SELECT 1 FROM public.tb_whatsapp_event_receipts r WHERE r.external_event_id=e.external_event_id))
  )
  FROM public.tb_whatsapp_event_receipts;
$$;

CREATE FUNCTION public.fn_get_whatsapp_admission_status()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate; counts JSONB;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  counts:=public.fn_whatsapp_admission_counts();
  RETURN jsonb_build_object('mode',gate.mode,'generation',gate.generation,'drainingGeneration',gate.draining_generation,
    'drainStartedAt',gate.drain_started_at,'databaseBlockers',counts,
    'databaseClear',COALESCE((counts->>'reserved')::bigint,0)+(counts->>'running')::bigint+(counts->>'uncertain')::bigint+
      (counts->>'ready')::bigint+(counts->>'retryable')::bigint+(counts->>'sending')::bigint+(counts->>'unknown')::bigint+
      (counts->>'leases_active')::bigint+(counts->>'leases_expired')::bigint+(counts->>'legacy_unreceipted')::bigint=0,
    'externalInvocationVerificationRequired',true);
END;
$$;

CREATE FUNCTION public.fn_start_whatsapp_drain()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate; r RECORD; counts JSONB;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR UPDATE;
  IF gate.mode='DRAINING' THEN RETURN public.fn_get_whatsapp_admission_status(); END IF;
  IF gate.mode<>'OPEN' THEN RETURN jsonb_build_object('status','NOT_OPEN','mode',gate.mode); END IF;
  UPDATE public.tb_whatsapp_admission_gate SET mode='DRAINING',draining_generation=generation,
    generation=generation+1,drain_started_at=pg_catalog.clock_timestamp(),updated_at=pg_catalog.clock_timestamp()
  WHERE singleton=TRUE;
  FOR r IN UPDATE public.tb_whatsapp_event_receipts SET processing_state='PAUSED',event_token=NULL,event_expires_at=NULL,
      updated_at=pg_catalog.clock_timestamp()
    WHERE event_kind='MESSAGE' AND processing_state='RESERVED'
    RETURNING user_id,context_lease_id,context_epoch
  LOOP
    IF r.user_id IS NOT NULL AND r.context_lease_id IS NOT NULL AND r.context_epoch IS NOT NULL THEN
      UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,
        processing_epoch=processing_epoch+1,processing_admission_generation=NULL,updated_at=pg_catalog.clock_timestamp()
      WHERE user_id=r.user_id AND processing_lease_id=r.context_lease_id AND processing_epoch=r.context_epoch;
    END IF;
  END LOOP;
  counts:=public.fn_whatsapp_admission_counts();
  RETURN jsonb_build_object('status','DRAINING','mode','DRAINING','databaseBlockers',counts,
    'externalInvocationVerificationRequired',true);
END;
$$;

CREATE FUNCTION public.fn_reap_whatsapp_drain()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate; r RECORD; expired_running INTEGER:=0; expired_sending INTEGER:=0; expired_leases INTEGER:=0;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR UPDATE;
  IF gate.mode<>'DRAINING' THEN RETURN jsonb_build_object('status','NOT_DRAINING'); END IF;
  UPDATE public.tb_whatsapp_event_receipts SET processing_state='PAUSED',event_token=NULL,event_expires_at=NULL,
    updated_at=pg_catalog.clock_timestamp()
  WHERE processing_state='RESERVED' AND event_expires_at<=pg_catalog.clock_timestamp();
  FOR r IN UPDATE public.tb_whatsapp_event_receipts SET
      processing_state=CASE WHEN business_result IS NULL THEN 'UNCERTAIN' ELSE 'COMPLETED' END,
      delivery_state=CASE WHEN business_result IS NULL THEN 'NONE'
        WHEN reply_text IS NOT NULL AND reply_expires_at>pg_catalog.clock_timestamp() THEN 'READY' ELSE 'EXPIRED' END,
      event_token=NULL,event_expires_at=NULL,updated_at=pg_catalog.clock_timestamp()
    WHERE processing_state='RUNNING' AND event_expires_at<=pg_catalog.clock_timestamp()
    RETURNING user_id,context_lease_id,context_epoch
  LOOP
    expired_running:=expired_running+1;
    IF r.user_id IS NOT NULL AND r.context_lease_id IS NOT NULL AND r.context_epoch IS NOT NULL THEN
      UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,
        processing_epoch=processing_epoch+1,processing_admission_generation=NULL,updated_at=pg_catalog.clock_timestamp()
      WHERE user_id=r.user_id AND processing_lease_id=r.context_lease_id AND processing_epoch=r.context_epoch;
    END IF;
  END LOOP;
  FOR r IN UPDATE public.tb_whatsapp_event_receipts SET delivery_state='UNKNOWN',delivery_token=NULL,delivery_expires_at=NULL,
      updated_at=pg_catalog.clock_timestamp()
    WHERE delivery_state='SENDING' AND delivery_expires_at<=pg_catalog.clock_timestamp()
    RETURNING user_id,context_lease_id,context_epoch
  LOOP
    expired_sending:=expired_sending+1;
    IF r.user_id IS NOT NULL AND r.context_lease_id IS NOT NULL AND r.context_epoch IS NOT NULL THEN
      UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,
        processing_epoch=processing_epoch+1,processing_admission_generation=NULL,updated_at=pg_catalog.clock_timestamp()
      WHERE user_id=r.user_id AND processing_lease_id=r.context_lease_id AND processing_epoch=r.context_epoch;
    END IF;
  END LOOP;
  UPDATE public.tb_whatsapp_user_contexts SET processing_lease_id=NULL,processing_expires_at=NULL,
    processing_epoch=processing_epoch+1,processing_admission_generation=NULL,updated_at=pg_catalog.clock_timestamp()
  WHERE processing_lease_id IS NOT NULL AND (processing_expires_at IS NULL OR processing_expires_at<=pg_catalog.clock_timestamp());
  GET DIAGNOSTICS expired_leases=ROW_COUNT;
  RETURN jsonb_build_object('status','REAPED','runningToUncertainOrCompleted',expired_running,
    'sendingToUnknown',expired_sending,'expiredLeasesFenced',expired_leases,
    'databaseBlockers',public.fn_whatsapp_admission_counts());
END;
$$;

CREATE FUNCTION public.fn_enter_whatsapp_link_only()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate; counts JSONB; blockers BIGINT;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR UPDATE;
  IF gate.mode<>'DRAINING' THEN RETURN jsonb_build_object('status','NOT_DRAINING','mode',gate.mode); END IF;
  counts:=public.fn_whatsapp_admission_counts();
  blockers:=COALESCE((counts->>'reserved')::bigint,0)+(counts->>'running')::bigint+(counts->>'uncertain')::bigint+
    (counts->>'ready')::bigint+(counts->>'retryable')::bigint+(counts->>'sending')::bigint+(counts->>'unknown')::bigint+
    (counts->>'leases_active')::bigint+(counts->>'leases_expired')::bigint+(counts->>'legacy_unreceipted')::bigint;
  IF blockers>0 THEN RETURN jsonb_build_object('status','BLOCKED','databaseBlockers',counts,'externalInvocationVerificationRequired',true); END IF;
  UPDATE public.tb_whatsapp_admission_gate SET mode='LINK_ONLY',generation=generation+1,
    draining_generation=NULL,drain_started_at=NULL,updated_at=pg_catalog.clock_timestamp() WHERE singleton=TRUE;
  RETURN jsonb_build_object('status','LINK_ONLY','databaseBlockers',counts,'externalInvocationVerificationRequired',true);
END;
$$;

CREATE FUNCTION public.fn_resume_whatsapp_admissions()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE gate public.tb_whatsapp_admission_gate;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(18443,43);
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE FOR UPDATE;
  IF gate.mode='OPEN' THEN RETURN jsonb_build_object('status','OPEN','generation',gate.generation); END IF;
  IF gate.mode='DRAINING' THEN
    -- Keep the generation increment performed when draining began. Reopening
    -- never reuses the generation of the closed admission window.
    UPDATE public.tb_whatsapp_admission_gate SET mode='OPEN',generation=generation,
      draining_generation=NULL,drain_started_at=NULL,updated_at=pg_catalog.clock_timestamp() WHERE singleton=TRUE;
  ELSE
    UPDATE public.tb_whatsapp_admission_gate SET mode='OPEN',generation=generation+1,
      draining_generation=NULL,drain_started_at=NULL,updated_at=pg_catalog.clock_timestamp() WHERE singleton=TRUE;
  END IF;
  SELECT * INTO gate FROM public.tb_whatsapp_admission_gate WHERE singleton=TRUE;
  RETURN jsonb_build_object('status','OPEN','generation',gate.generation);
END;
$$;

-- Administrative controls stay owner-only. Runtime receives no gate-table access.
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('fn_whatsapp_admission_counts','fn_get_whatsapp_admission_status',
      'fn_start_whatsapp_drain','fn_reap_whatsapp_drain','fn_enter_whatsapp_link_only','fn_resume_whatsapp_admissions')
  LOOP
    EXECUTE pg_catalog.format('ALTER FUNCTION %s OWNER TO postgres',f.signature);
    EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.signature);
  END LOOP;
END;
$$;

-- The old webhook reserved IDs with direct service_role INSERT. New receipts use
-- SECURITY DEFINER entry points; removing this bypass stops old runtimes before
-- they can invoke the agent after the drain begins.
REVOKE INSERT ON public.tb_processed_whatsapp_events FROM service_role;

COMMIT;

-- 0052_revoke_legacy_financial_write_paths.sql [original]
BEGIN;

-- Keep the 0042 eligible RPCs used by Web repositories and the 0047 event
-- wrappers used by WhatsApp. These channels still share service_role; this
-- migration closes legacy entry points but does not create credential isolation.
-- The SECURITY DEFINER owner can call these SECURITY INVOKER implementations.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE
  public.tb_expenses,
  public.tb_expense_items,
  public.tb_expense_distributions,
  public.tb_incomes
FROM PUBLIC, anon, authenticated, service_role;

-- Table-level REVOKE does not remove column-level INSERT/UPDATE grants. Remove
-- any such ACLs too, including ACLs inherited from the historical setup.
DO $column_acl$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT n.nspname, c.relname, a.attname
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      JOIN pg_catalog.pg_attribute AS a ON a.attrelid = c.oid
     WHERE c.oid = ANY (ARRAY[
       'public.tb_expenses'::REGCLASS,
       'public.tb_expense_items'::REGCLASS,
       'public.tb_expense_distributions'::REGCLASS,
       'public.tb_incomes'::REGCLASS
     ])
       AND a.attnum > 0
       AND NOT a.attisdropped
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE INSERT (%1$I), UPDATE (%1$I) ON TABLE %2$I.%3$I FROM PUBLIC, anon, authenticated, service_role',
      target_column.attname,
      target_column.nspname,
      target_column.relname
    );
  END LOOP;
END;
$column_acl$;

-- These historical implementation RPCs were granted directly to service_role
-- by 0003–0005 and 0018–0021. Keep them owner-callable for the approved wrappers,
-- but remove every API-role execution path to the raw implementations.
REVOKE ALL ON FUNCTION public.fn_create_expense(
  UUID, UUID, UUID, UUID, UUID, TEXT, NUMERIC, DATE, TEXT,
  public.expense_source, JSONB, JSONB
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_update_expense(
  UUID, UUID, BOOLEAN, TEXT, BOOLEAN, TEXT, NUMERIC, DATE, UUID,
  BOOLEAN, UUID, JSONB, JSONB
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_delete_expense(UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_confirm_pending_expense(
  UUID, UUID, TEXT, UUID, public.expense_source, UUID, UUID, UUID, UUID,
  TEXT, NUMERIC, DATE, TEXT, public.expense_source, JSONB, JSONB
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_confirm_pending_income(
  UUID, UUID, TEXT, UUID, public.expense_source, UUID, UUID, NUMERIC,
  DATE, TEXT, UUID
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_confirm_pending_expense_consistent(
  UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ,
  UUID, UUID, UUID, UUID, TEXT, NUMERIC, DATE, TEXT,
  public.expense_source, JSONB, JSONB, UUID, UUID, BIGINT
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_confirm_pending_income_consistent(
  UUID, UUID, TEXT, UUID, public.expense_source, TIMESTAMPTZ,
  UUID, UUID, NUMERIC, DATE, TEXT, UUID, UUID, UUID, BIGINT
) FROM PUBLIC, anon, authenticated, service_role;

-- Fail closed if role inheritance, ownership, or an unexpected ACL leaves an
-- effective bypass. This deliberately does not change pg_default_acl.
DO $assert_legacy_financial_acl$
DECLARE
  role_name TEXT;
  relation_oid REGCLASS;
  privilege_name TEXT;
  target_column RECORD;
  function_oid OID;
  legacy_functions OID[] := ARRAY[
    'public.fn_create_expense(uuid,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb)'::REGPROCEDURE::OID,
    'public.fn_update_expense(uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)'::REGPROCEDURE::OID,
    'public.fn_delete_expense(uuid,uuid)'::REGPROCEDURE::OID,
    'public.fn_confirm_pending_expense(uuid,uuid,text,uuid,public.expense_source,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb)'::REGPROCEDURE::OID,
    'public.fn_confirm_pending_income(uuid,uuid,text,uuid,public.expense_source,uuid,uuid,numeric,date,text,uuid)'::REGPROCEDURE::OID,
    'public.fn_confirm_pending_expense_consistent(uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb,uuid,uuid,bigint)'::REGPROCEDURE::OID,
    'public.fn_confirm_pending_income_consistent(uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,numeric,date,text,uuid,uuid,uuid,bigint)'::REGPROCEDURE::OID
  ];
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_class AS c
     WHERE c.oid = ANY (ARRAY[
       'public.tb_expenses'::REGCLASS,
       'public.tb_expense_items'::REGCLASS,
       'public.tb_expense_distributions'::REGCLASS,
       'public.tb_incomes'::REGCLASS
     ])
       AND c.relowner <> 'postgres'::REGROLE
  ) THEN
    RAISE EXCEPTION 'Financial write tables must remain owned by postgres';
  END IF;

  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    FOREACH relation_oid IN ARRAY ARRAY[
      'public.tb_expenses'::REGCLASS,
      'public.tb_expense_items'::REGCLASS,
      'public.tb_expense_distributions'::REGCLASS,
      'public.tb_incomes'::REGCLASS
    ] LOOP
      FOREACH privilege_name IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
        IF pg_catalog.has_table_privilege(role_name, relation_oid, privilege_name) THEN
          RAISE EXCEPTION 'Role % retains effective % on %', role_name, privilege_name, relation_oid;
        END IF;
      END LOOP;

      FOR target_column IN
        SELECT a.attname
          FROM pg_catalog.pg_attribute AS a
         WHERE a.attrelid = relation_oid
           AND a.attnum > 0
           AND NOT a.attisdropped
      LOOP
        IF pg_catalog.has_column_privilege(role_name, relation_oid, target_column.attname, 'INSERT')
           OR pg_catalog.has_column_privilege(role_name, relation_oid, target_column.attname, 'UPDATE') THEN
          RAISE EXCEPTION 'Role % retains effective column write privilege on %.%',
            role_name, relation_oid, target_column.attname;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  FOREACH relation_oid IN ARRAY ARRAY[
    'public.tb_expenses'::REGCLASS,
    'public.tb_expense_items'::REGCLASS,
    'public.tb_expense_distributions'::REGCLASS,
    'public.tb_incomes'::REGCLASS
  ] LOOP
    IF NOT pg_catalog.has_table_privilege('service_role', relation_oid, 'SELECT') THEN
      RAISE EXCEPTION 'service_role must retain SELECT on %', relation_oid;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_proc AS p
     WHERE p.oid = ANY (legacy_functions)
       AND p.proowner <> 'postgres'::REGROLE
  ) THEN
    RAISE EXCEPTION 'Legacy financial implementation functions must remain owned by postgres';
  END IF;

  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    FOREACH function_oid IN ARRAY legacy_functions LOOP
      IF pg_catalog.has_function_privilege(role_name, function_oid, 'EXECUTE') THEN
        RAISE EXCEPTION 'Role % retains effective EXECUTE on %', role_name, function_oid::REGPROCEDURE;
      END IF;
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_proc AS p
      CROSS JOIN LATERAL pg_catalog.aclexplode(
        COALESCE(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
     WHERE p.oid = ANY (legacy_functions)
       AND acl.grantee = 0
       AND acl.privilege_type = 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'PUBLIC retains EXECUTE on a legacy financial function';
  END IF;

  IF NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_create_expense_eligible(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_update_expense_eligible(uuid,uuid,uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_delete_expense_eligible(uuid,uuid,uuid,uuid)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_create_income_eligible(uuid,uuid,uuid,uuid,numeric,date,text,uuid)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_update_income_eligible(uuid,uuid,uuid,uuid,jsonb)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_delete_income_eligible(uuid,uuid,uuid,uuid)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_confirm_pending_expense_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb,uuid,uuid,bigint)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_confirm_pending_income_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,numeric,date,text,uuid,uuid,uuid,bigint)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_confirm_whatsapp_expense_event(text,uuid,bigint,uuid,text,timestamp with time zone,uuid,uuid,uuid,text,numeric,date,text,jsonb,jsonb)'::REGPROCEDURE,
       'EXECUTE'
     )
     OR NOT pg_catalog.has_function_privilege(
       'service_role',
       'public.fn_confirm_whatsapp_income_event(text,uuid,bigint,uuid,text,timestamp with time zone,uuid,numeric,date,text,uuid)'::REGPROCEDURE,
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Approved Web or WhatsApp financial entry point lost service_role EXECUTE';
  END IF;
END;
$assert_legacy_financial_acl$;

COMMIT;

-- 0053_web_financial_crud_jwt.sql [original]
BEGIN;

-- Derive the current application's active household actor from the verified
-- PostgREST JWT. The existing 0048 helper performs the ordered locks and the
-- current Auth/email/membership checks after this non-locking lookup.
CREATE FUNCTION public.fn_require_web_financial_actor(
  p_household_id uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_auth_user_id uuid := auth.uid();
  v_actor_member_id uuid;
BEGIN
  IF v_auth_user_id IS NULL
     OR auth.role() IS DISTINCT FROM 'authenticated'
     OR p_household_id IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  SELECT member.id
    INTO v_actor_member_id
    FROM public.tb_users AS app_user
    JOIN public.tb_household_members AS member
      ON member.user_id = app_user.id
   WHERE app_user.auth_user_id = v_auth_user_id
     AND member.household_id = p_household_id
     AND member.status = 'ACTIVE';

  IF v_actor_member_id IS NULL THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  PERFORM public.fn_require_web_financial_context(
    p_household_id, v_actor_member_id
  );
  RETURN v_actor_member_id;
END;
$$;

-- Match the category availability rule used by the Web services, but enforce
-- it again at the SQL boundary because authenticated users can call PostgREST
-- RPCs without going through those services. Lock both rows through the write.
CREATE FUNCTION public.fn_assert_web_financial_categories(
  p_movement_type text,
  p_category_ids uuid[]
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  v_category_id uuid;
BEGIN
  IF p_movement_type NOT IN ('EXPENSE', 'INCOME') THEN
    RAISE EXCEPTION 'Invalid financial category movement type'
      USING ERRCODE = '22023';
  END IF;

  FOR v_category_id IN
    SELECT DISTINCT requested.category_id
      FROM pg_catalog.unnest(coalesce(p_category_ids, ARRAY[]::uuid[]))
        AS requested(category_id)
     WHERE requested.category_id IS NOT NULL
  LOOP
    PERFORM 1
      FROM public.tb_categories AS category
      JOIN public.tb_categories AS parent_category
        ON parent_category.id = category.parent_id
     WHERE category.id = v_category_id
       AND category.movement_type = p_movement_type
       AND category.level = 'MICRO'
       AND category.is_active
       AND parent_category.movement_type = p_movement_type
       AND parent_category.level = 'MACRO'
       AND parent_category.is_active
     FOR SHARE OF category, parent_category;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Financial category is unavailable'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
END;
$$;

-- Keep the Web Expense text invariants at the database boundary as well as in
-- TypeScript. A NULL merchant remains optional, and NULL p_items means the
-- caller is not replacing the existing items during an update.
CREATE FUNCTION public.fn_assert_web_expense_texts(
  p_merchant text,
  p_validate_merchant boolean,
  p_items jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  item jsonb;
  v_trim_chars text :=
      pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(11)
    || pg_catalog.chr(12) || pg_catalog.chr(13) || pg_catalog.chr(32)
    || pg_catalog.chr(160);
BEGIN
  -- PostgreSQL cannot represent every ECMAScript whitespace code point in
  -- legacy database encodings. Supabase uses UTF8; retain the supported set
  -- there, while still matching ASCII and NBSP in other encodings.
  IF pg_catalog.getdatabaseencoding() = 'UTF8' THEN
    v_trim_chars := v_trim_chars
      || pg_catalog.chr(5760)
      || pg_catalog.chr(8192) || pg_catalog.chr(8193) || pg_catalog.chr(8194)
      || pg_catalog.chr(8195) || pg_catalog.chr(8196) || pg_catalog.chr(8197)
      || pg_catalog.chr(8198) || pg_catalog.chr(8199) || pg_catalog.chr(8200)
      || pg_catalog.chr(8201) || pg_catalog.chr(8202) || pg_catalog.chr(8232)
      || pg_catalog.chr(8233) || pg_catalog.chr(8239) || pg_catalog.chr(8287)
      || pg_catalog.chr(12288) || pg_catalog.chr(65279);
  END IF;

  IF coalesce(p_validate_merchant, false)
     AND p_merchant IS NOT NULL
     AND pg_catalog.translate(p_merchant, v_trim_chars, '') = '' THEN
    RAISE EXCEPTION 'Expense merchant cannot be blank'
      USING ERRCODE = '22023';
  END IF;

  IF p_items IS NOT NULL AND jsonb_typeof(p_items) = 'array' THEN
    FOR item IN
      SELECT value FROM pg_catalog.jsonb_array_elements(p_items)
    LOOP
      IF jsonb_typeof(item -> 'name') = 'string'
         AND pg_catalog.translate(item ->> 'name', v_trim_chars, '') = '' THEN
        RAISE EXCEPTION 'Expense item name cannot be blank'
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- Function arguments declared numeric(p,s) do not retain that typmod in
-- PostgreSQL. Validate unbounded numeric values before any eligible RPC casts
-- JSON fields to numeric(p,s) or assigns them to scaled columns.
CREATE FUNCTION public.fn_assert_web_numeric_scale(
  p_value numeric,
  p_scale integer,
  p_field text
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF p_scale IS NULL OR p_scale NOT IN (2, 3) THEN
    RAISE EXCEPTION 'Unsupported numeric scale'
      USING ERRCODE = '22023';
  END IF;

  IF p_value IS NOT NULL
     AND p_value IN (
       'NaN'::numeric,
       'Infinity'::numeric,
       '-Infinity'::numeric
     ) THEN
    RAISE EXCEPTION '% must be finite', p_field
      USING ERRCODE = '22023';
  END IF;

  IF p_value IS NOT NULL
     AND p_value <> pg_catalog.trunc(p_value, p_scale) THEN
    RAISE EXCEPTION '% supports at most % decimal places', p_field, p_scale
      USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE FUNCTION public.fn_assert_web_expense_numeric_scales(
  p_total_amount numeric,
  p_items jsonb,
  p_distributions jsonb
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  entry record;
BEGIN
  PERFORM public.fn_assert_web_numeric_scale(
    p_total_amount, 2, 'Expense total amount'
  );

  IF p_items IS NOT NULL AND pg_catalog.jsonb_typeof(p_items) = 'array' THEN
    FOR entry IN
      SELECT value, ordinality
        FROM pg_catalog.jsonb_array_elements(p_items) WITH ORDINALITY
          AS elements(value, ordinality)
    LOOP
      IF pg_catalog.jsonb_typeof(entry.value -> 'totalAmount') = 'number' THEN
        PERFORM public.fn_assert_web_numeric_scale(
          (entry.value ->> 'totalAmount')::numeric,
          2,
          pg_catalog.format('items[%s].totalAmount', entry.ordinality)
        );
      END IF;
      IF pg_catalog.jsonb_typeof(entry.value -> 'unitPrice') = 'number' THEN
        PERFORM public.fn_assert_web_numeric_scale(
          (entry.value ->> 'unitPrice')::numeric,
          2,
          pg_catalog.format('items[%s].unitPrice', entry.ordinality)
        );
      END IF;
      IF pg_catalog.jsonb_typeof(entry.value -> 'quantity') = 'number' THEN
        PERFORM public.fn_assert_web_numeric_scale(
          (entry.value ->> 'quantity')::numeric,
          3,
          pg_catalog.format('items[%s].quantity', entry.ordinality)
        );
      END IF;
    END LOOP;
  END IF;

  IF p_distributions IS NOT NULL
     AND pg_catalog.jsonb_typeof(p_distributions) = 'array' THEN
    FOR entry IN
      SELECT value, ordinality
        FROM pg_catalog.jsonb_array_elements(p_distributions) WITH ORDINALITY
          AS elements(value, ordinality)
    LOOP
      IF pg_catalog.jsonb_typeof(entry.value -> 'amount') = 'number' THEN
        PERFORM public.fn_assert_web_numeric_scale(
          (entry.value ->> 'amount')::numeric,
          2,
          pg_catalog.format('distributions[%s].amount', entry.ordinality)
        );
      END IF;
      IF pg_catalog.jsonb_typeof(entry.value -> 'percentage') = 'number' THEN
        PERFORM public.fn_assert_web_numeric_scale(
          (entry.value ->> 'percentage')::numeric,
          2,
          pg_catalog.format('distributions[%s].percentage', entry.ordinality)
        );
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- These six Web entry points accept business context only. Identity and
-- source are derived/fixed in PostgreSQL; category availability is checked
-- here, while the established 0042 routines retain atomic persistence and
-- the remaining financial constraints.
CREATE FUNCTION public.fn_create_web_expense(
  p_household_id uuid,
  p_paid_by uuid,
  p_category_id uuid,
  p_receipt_id uuid,
  p_merchant text,
  p_total_amount numeric(14,2),
  p_expense_date date,
  p_description text,
  p_items jsonb,
  p_distributions jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  PERFORM public.fn_assert_web_expense_numeric_scales(
    p_total_amount, p_items, p_distributions
  );
  PERFORM public.fn_assert_web_expense_texts(
    p_merchant, p_merchant IS NOT NULL, p_items
  );
  PERFORM public.fn_assert_web_financial_categories(
    'EXPENSE',
    ARRAY[p_category_id] || CASE
      WHEN jsonb_typeof(p_items) = 'array' THEN ARRAY(
        SELECT (item ->> 'categoryId')::uuid
          FROM pg_catalog.jsonb_array_elements(p_items) AS item
         WHERE jsonb_typeof(item -> 'categoryId') = 'string'
      )
      ELSE ARRAY[]::uuid[]
    END
  );
  RETURN public.fn_create_expense_eligible(
    auth.uid(), v_actor_member_id, p_household_id, v_actor_member_id,
    p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount,
    p_expense_date, p_description, 'WEB'::public.expense_source,
    p_items, p_distributions
  );
END;
$$;

CREATE FUNCTION public.fn_update_web_expense(
  p_household_id uuid,
  p_expense_id uuid,
  p_set_merchant boolean,
  p_merchant text,
  p_set_description boolean,
  p_description text,
  p_total_amount numeric(14,2),
  p_expense_date date,
  p_paid_by uuid,
  p_set_category_id boolean,
  p_category_id uuid,
  p_items jsonb,
  p_distributions jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  PERFORM public.fn_assert_web_expense_numeric_scales(
    p_total_amount, p_items, p_distributions
  );
  PERFORM public.fn_assert_web_expense_texts(
    p_merchant, p_set_merchant, p_items
  );
  PERFORM public.fn_assert_web_financial_categories(
    'EXPENSE',
    ARRAY[CASE WHEN p_set_category_id THEN p_category_id ELSE NULL::uuid END]
      || CASE
        WHEN jsonb_typeof(p_items) = 'array' THEN ARRAY(
          SELECT (item ->> 'categoryId')::uuid
            FROM pg_catalog.jsonb_array_elements(p_items) AS item
           WHERE jsonb_typeof(item -> 'categoryId') = 'string'
        )
        ELSE ARRAY[]::uuid[]
      END
  );
  RETURN public.fn_update_expense_eligible(
    auth.uid(), v_actor_member_id, p_household_id, p_expense_id,
    p_set_merchant, p_merchant, p_set_description, p_description,
    p_total_amount, p_expense_date, p_paid_by, p_set_category_id,
    p_category_id, p_items, p_distributions
  );
END;
$$;

CREATE FUNCTION public.fn_delete_web_expense(
  p_household_id uuid,
  p_expense_id uuid
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  RETURN public.fn_delete_expense_eligible(
    auth.uid(), v_actor_member_id, p_household_id, p_expense_id
  );
END;
$$;

CREATE FUNCTION public.fn_create_web_income(
  p_household_id uuid,
  p_member_id uuid,
  p_amount numeric(14,2),
  p_income_date date,
  p_description text,
  p_category_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  PERFORM public.fn_assert_web_numeric_scale(
    p_amount, 2, 'Income amount'
  );
  PERFORM public.fn_assert_web_financial_categories('INCOME', ARRAY[p_category_id]);
  RETURN public.fn_create_income_eligible(
    auth.uid(), v_actor_member_id, p_household_id, p_member_id,
    p_amount, p_income_date, p_description, p_category_id
  );
END;
$$;

CREATE FUNCTION public.fn_update_web_income(
  p_household_id uuid,
  p_income_id uuid,
  p_changes jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  IF p_changes ? 'amount'
     AND p_changes -> 'amount' IS DISTINCT FROM 'null'::jsonb THEN
    PERFORM public.fn_assert_web_numeric_scale(
      (p_changes ->> 'amount')::numeric, 2, 'Income amount'
    );
  END IF;
  PERFORM public.fn_assert_web_financial_categories(
    'INCOME',
    CASE
      WHEN p_changes ? 'category_id'
       AND p_changes ->> 'category_id' IS NOT NULL
        THEN ARRAY[(p_changes ->> 'category_id')::uuid]
      ELSE ARRAY[]::uuid[]
    END
  );
  RETURN public.fn_update_income_eligible(
    auth.uid(), v_actor_member_id, p_household_id, p_income_id, p_changes
  );
END;
$$;

CREATE FUNCTION public.fn_delete_web_income(
  p_household_id uuid,
  p_income_id uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid := public.fn_require_web_financial_actor(p_household_id);
BEGIN
  RETURN public.fn_delete_income_eligible(
    auth.uid(), v_actor_member_id, p_household_id, p_income_id
  );
END;
$$;

ALTER FUNCTION public.fn_require_web_financial_actor(uuid) OWNER TO postgres;
ALTER FUNCTION public.fn_assert_web_financial_categories(text,uuid[]) OWNER TO postgres;
ALTER FUNCTION public.fn_assert_web_expense_texts(text,boolean,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_assert_web_numeric_scale(numeric,integer,text) OWNER TO postgres;
ALTER FUNCTION public.fn_assert_web_expense_numeric_scales(numeric,jsonb,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_create_web_expense(uuid,uuid,uuid,uuid,text,numeric,date,text,jsonb,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_update_web_expense(uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_delete_web_expense(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.fn_create_web_income(uuid,uuid,numeric,date,text,uuid) OWNER TO postgres;
ALTER FUNCTION public.fn_update_web_income(uuid,uuid,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_delete_web_income(uuid,uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_require_web_financial_actor(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_assert_web_financial_categories(text,uuid[])
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_assert_web_expense_texts(text,boolean,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_assert_web_numeric_scale(numeric,integer,text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_assert_web_expense_numeric_scales(numeric,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_create_web_expense(uuid,uuid,uuid,uuid,text,numeric,date,text,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_update_web_expense(uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_delete_web_expense(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_create_web_income(uuid,uuid,numeric,date,text,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_update_web_income(uuid,uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_delete_web_income(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.fn_create_web_expense(uuid,uuid,uuid,uuid,text,numeric,date,text,jsonb,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_update_web_expense(uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_delete_web_expense(uuid,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_create_web_income(uuid,uuid,numeric,date,text,uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_update_web_income(uuid,uuid,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_delete_web_income(uuid,uuid)
  TO authenticated;

-- service_role no longer needs direct entry into ordinary Web CRUD. PostgreSQL
-- ownership still lets the wrappers call these protected functions internally.
REVOKE ALL ON FUNCTION public.fn_create_expense_eligible(
  uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,numeric,date,text,
  public.expense_source,jsonb,jsonb
) FROM service_role;
REVOKE ALL ON FUNCTION public.fn_update_expense_eligible(
  uuid,uuid,uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,
  boolean,uuid,jsonb,jsonb
) FROM service_role;
REVOKE ALL ON FUNCTION public.fn_delete_expense_eligible(uuid,uuid,uuid,uuid)
  FROM service_role;
REVOKE ALL ON FUNCTION public.fn_create_income_eligible(
  uuid,uuid,uuid,uuid,numeric,date,text,uuid
) FROM service_role;
REVOKE ALL ON FUNCTION public.fn_update_income_eligible(uuid,uuid,uuid,uuid,jsonb)
  FROM service_role;
REVOKE ALL ON FUNCTION public.fn_delete_income_eligible(uuid,uuid,uuid,uuid)
  FROM service_role;

DO $assert_web_financial_crud_acl$
DECLARE
  entry regprocedure;
  entry_signature text;
  helper regprocedure := 'public.fn_require_web_financial_actor(uuid)'::regprocedure;
  category_helper regprocedure := 'public.fn_assert_web_financial_categories(text,uuid[])'::regprocedure;
  expense_text_helper regprocedure := 'public.fn_assert_web_expense_texts(text,boolean,jsonb)'::regprocedure;
  numeric_helper regprocedure := 'public.fn_assert_web_numeric_scale(numeric,integer,text)'::regprocedure;
  expense_numeric_helper regprocedure := 'public.fn_assert_web_expense_numeric_scales(numeric,jsonb,jsonb)'::regprocedure;
  old_entry regprocedure;
  old_signatures text[] := ARRAY[
    'public.fn_create_expense_eligible(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb)',
    'public.fn_update_expense_eligible(uuid,uuid,uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)',
    'public.fn_delete_expense_eligible(uuid,uuid,uuid,uuid)',
    'public.fn_create_income_eligible(uuid,uuid,uuid,uuid,numeric,date,text,uuid)',
    'public.fn_update_income_eligible(uuid,uuid,uuid,uuid,jsonb)',
    'public.fn_delete_income_eligible(uuid,uuid,uuid,uuid)'
  ];
  entry_signatures text[] := ARRAY[
    'public.fn_create_web_expense(uuid,uuid,uuid,uuid,text,numeric,date,text,jsonb,jsonb)',
    'public.fn_update_web_expense(uuid,uuid,boolean,text,boolean,text,numeric,date,uuid,boolean,uuid,jsonb,jsonb)',
    'public.fn_delete_web_expense(uuid,uuid)',
    'public.fn_create_web_income(uuid,uuid,numeric,date,text,uuid)',
    'public.fn_update_web_income(uuid,uuid,jsonb)',
    'public.fn_delete_web_income(uuid,uuid)'
  ];
  fn record;
BEGIN
  IF has_function_privilege('service_role', helper, 'EXECUTE')
     OR has_function_privilege('authenticated', helper, 'EXECUTE')
     OR has_function_privilege('anon', helper, 'EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_catalog.aclexplode(
         coalesce((SELECT proacl FROM pg_catalog.pg_proc WHERE oid = helper),
                  pg_catalog.acldefault('f', (SELECT proowner FROM pg_catalog.pg_proc WHERE oid = helper)))
       ) acl WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Web financial actor helper is directly executable';
  END IF;
  SELECT p.proowner, p.prosecdef, p.proconfig INTO fn
    FROM pg_catalog.pg_proc p WHERE p.oid = helper;
  IF fn.proowner <> 'postgres'::regrole
     OR NOT fn.prosecdef
     OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
    RAISE EXCEPTION 'Unsafe Web financial actor helper configuration';
  END IF;

  IF has_function_privilege('service_role', category_helper, 'EXECUTE')
     OR has_function_privilege('authenticated', category_helper, 'EXECUTE')
     OR has_function_privilege('anon', category_helper, 'EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_catalog.aclexplode(
         coalesce((SELECT proacl FROM pg_catalog.pg_proc WHERE oid = category_helper),
                  pg_catalog.acldefault('f', (SELECT proowner FROM pg_catalog.pg_proc WHERE oid = category_helper)))
       ) acl WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Web financial category helper is directly executable';
  END IF;
  SELECT p.proowner, p.prosecdef, p.proconfig INTO fn
    FROM pg_catalog.pg_proc p WHERE p.oid = category_helper;
  IF fn.proowner <> 'postgres'::regrole
     OR fn.prosecdef
     OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
    RAISE EXCEPTION 'Unsafe Web financial category helper configuration';
  END IF;

  IF has_function_privilege('service_role', expense_text_helper, 'EXECUTE')
     OR has_function_privilege('authenticated', expense_text_helper, 'EXECUTE')
     OR has_function_privilege('anon', expense_text_helper, 'EXECUTE')
     OR EXISTS (
       SELECT 1 FROM pg_catalog.aclexplode(
         coalesce((SELECT proacl FROM pg_catalog.pg_proc WHERE oid = expense_text_helper),
                  pg_catalog.acldefault('f', (SELECT proowner FROM pg_catalog.pg_proc WHERE oid = expense_text_helper)))
       ) acl WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Web Expense text helper is directly executable';
  END IF;
  SELECT p.proowner, p.prosecdef, p.proconfig INTO fn
    FROM pg_catalog.pg_proc p WHERE p.oid = expense_text_helper;
  IF fn.proowner <> 'postgres'::regrole
     OR fn.prosecdef
     OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
    RAISE EXCEPTION 'Unsafe Web Expense text helper configuration';
  END IF;

  FOREACH helper IN ARRAY ARRAY[numeric_helper, expense_numeric_helper] LOOP
    IF has_function_privilege('service_role', helper, 'EXECUTE')
       OR has_function_privilege('authenticated', helper, 'EXECUTE')
       OR has_function_privilege('anon', helper, 'EXECUTE')
       OR EXISTS (
         SELECT 1 FROM pg_catalog.aclexplode(
           coalesce((SELECT p.proacl FROM pg_catalog.pg_proc p WHERE p.oid = helper),
                    pg_catalog.acldefault('f', (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = helper)))
         ) acl WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Web financial numeric helper is directly executable: %', helper;
    END IF;
    SELECT p.proowner, p.prosecdef, p.proconfig INTO fn
      FROM pg_catalog.pg_proc p WHERE p.oid = helper;
    IF fn.proowner <> 'postgres'::regrole
       OR fn.prosecdef
       OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
      RAISE EXCEPTION 'Unsafe Web financial numeric helper configuration: %', helper;
    END IF;
  END LOOP;

  FOREACH entry_signature IN ARRAY entry_signatures LOOP
    entry := entry_signature::regprocedure;
    SELECT p.proowner, p.prosecdef, p.proconfig
      INTO fn FROM pg_catalog.pg_proc p WHERE p.oid = entry;
    IF fn.proowner <> 'postgres'::regrole
       OR NOT fn.prosecdef
       OR fn.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog'] THEN
      RAISE EXCEPTION 'Unsafe Web financial entry configuration: %', entry;
    END IF;
    IF NOT has_function_privilege('authenticated', entry, 'EXECUTE')
       OR has_function_privilege('anon', entry, 'EXECUTE')
       OR has_function_privilege('service_role', entry, 'EXECUTE')
       OR EXISTS (
         SELECT 1 FROM pg_catalog.aclexplode(
           coalesce((SELECT proacl FROM pg_catalog.pg_proc WHERE oid = entry),
                    pg_catalog.acldefault('f', fn.proowner))
         ) acl WHERE acl.grantee = 0 AND acl.privilege_type = 'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Unexpected Web financial entry ACL: %', entry;
    END IF;
  END LOOP;

  FOREACH entry_signature IN ARRAY old_signatures LOOP
    old_entry := entry_signature::regprocedure;
    IF has_function_privilege('service_role', old_entry, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role retains direct CRUD EXECUTE on %', old_entry;
    END IF;
  END LOOP;

  -- Proposal confirmation and WhatsApp event wrappers remain outside this cut.
  IF NOT has_function_privilege(
       'service_role',
       'public.fn_confirm_pending_expense_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb,uuid,uuid,bigint)'::regprocedure,
       'EXECUTE'
     )
     OR NOT has_function_privilege(
       'service_role',
       'public.fn_confirm_pending_income_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamp with time zone,uuid,uuid,numeric,date,text,uuid,uuid,uuid,bigint)'::regprocedure,
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'Proposal confirmation permissions changed outside this increment';
  END IF;
END;
$assert_web_financial_crud_acl$;

COMMIT;

-- 0054_web_pending_proposal_jwt.sql [original]
BEGIN;

-- Web proposal confirmation is a JWT-authenticated boundary. It derives the
-- actor and canonical conversation in PostgreSQL, then reuses the existing
-- eligibility/consistency/base confirmation chain. The old service_role
-- grants on those generic functions are intentionally retained for the
-- WhatsApp/legacy compatibility period; revoking them is a separate cutover.
-- The stored Web confirmation snapshot is server-produced. Remove inherited
-- direct API-role access to proposals so authenticated callers cannot replace
-- both the presented payload and its persistence snapshot before confirmation.
-- service_role access from 0011/0016 is deliberately preserved.
REVOKE ALL ON TABLE public.tb_pending_proposals
  FROM PUBLIC, anon, authenticated;

DO $pending_proposal_column_acl$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT attribute.attname
      FROM pg_catalog.pg_attribute AS attribute
     WHERE attribute.attrelid = 'public.tb_pending_proposals'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE SELECT (%1$I) ON TABLE public.tb_pending_proposals FROM PUBLIC, anon, authenticated',
      target_column.attname
    );
    EXECUTE pg_catalog.format(
      'REVOKE INSERT (%1$I) ON TABLE public.tb_pending_proposals FROM PUBLIC, anon, authenticated',
      target_column.attname
    );
    EXECUTE pg_catalog.format(
      'REVOKE UPDATE (%1$I) ON TABLE public.tb_pending_proposals FROM PUBLIC, anon, authenticated',
      target_column.attname
    );
    EXECUTE pg_catalog.format(
      'REVOKE REFERENCES (%1$I) ON TABLE public.tb_pending_proposals FROM PUBLIC, anon, authenticated',
      target_column.attname
    );
  END LOOP;
END;
$pending_proposal_column_acl$;

-- Validate the persisted split before any value reaches the generic
-- confirmation chain's NUMERIC(p,s) casts. This reproduces
-- calculateSplitAmounts: floor each percentage allocation in cents, then give
-- residual cents to the largest remainder, breaking ties by lowercase member
-- UUID (bytewise UUID text order under C collation).
CREATE FUNCTION public.fn_assert_web_expense_distribution_snapshot(
  p_presented_total jsonb,
  p_presented_splits jsonb,
  p_persistence_total jsonb,
  p_distributions jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_presented_total numeric;
  v_persistence_total numeric;
  v_total_cents bigint;
  v_split record;
  v_distribution jsonb;
  v_member_id uuid;
  v_percentage numeric;
  v_distribution_percentage numeric;
  v_distribution_amount numeric;
  v_basis_points bigint;
  v_percentage_total bigint := 0;
  v_numerator bigint;
  v_base_cents bigint[] := ARRAY[]::bigint[];
  v_remainders bigint[] := ARRAY[]::bigint[];
  v_member_ids uuid[] := ARRAY[]::uuid[];
  v_distribution_amounts numeric[] := ARRAY[]::numeric[];
  v_bonus_cents boolean[];
  v_allocation_count integer;
  v_residual_cents bigint;
  v_floor_total numeric;
  v_distribution_total numeric := 0;
  v_expected_amount numeric;
  v_index integer;
BEGIN
  IF pg_catalog.jsonb_typeof(p_presented_total) IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_persistence_total) IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_presented_splits) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(p_distributions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Web Expense distribution snapshot is invalid'
      USING ERRCODE = '22023';
  END IF;

  BEGIN
    v_presented_total := (p_presented_total #>> '{}')::numeric;
    v_persistence_total := (p_persistence_total #>> '{}')::numeric;
  EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Web Expense total amount is invalid'
        USING ERRCODE = '22023';
  END;

  PERFORM public.fn_assert_web_numeric_scale(
    v_presented_total, 2, 'Presented Expense total'
  );
  PERFORM public.fn_assert_web_numeric_scale(
    v_persistence_total, 2, 'Persisted Expense total'
  );
  IF v_presented_total IS DISTINCT FROM v_persistence_total
     OR v_persistence_total <= 0
     OR v_persistence_total > 999999999999.99 THEN
    RAISE EXCEPTION 'Web Expense total amount is inconsistent or out of range'
      USING ERRCODE = '22023';
  END IF;

  v_allocation_count := pg_catalog.jsonb_array_length(p_presented_splits);
  IF v_allocation_count = 0
     OR v_allocation_count <> pg_catalog.jsonb_array_length(p_distributions) THEN
    RAISE EXCEPTION 'Web Expense split and distribution counts differ'
      USING ERRCODE = '22023';
  END IF;

  v_total_cents := (v_persistence_total * 100)::bigint;
  FOR v_split IN
    SELECT elements.value, elements.ordinality
      FROM pg_catalog.jsonb_array_elements(p_presented_splits)
        WITH ORDINALITY AS elements(value, ordinality)
     ORDER BY elements.ordinality
  LOOP
    v_distribution := p_distributions -> (v_split.ordinality - 1)::integer;
    IF pg_catalog.jsonb_typeof(v_split.value) IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(v_distribution) IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(v_split.value -> 'householdMemberId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_distribution -> 'householdMemberId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_split.value -> 'percentage') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(v_distribution -> 'percentage') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(v_distribution -> 'amount') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Web Expense split or distribution entry is invalid'
        USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_member_id := (v_split.value ->> 'householdMemberId')::uuid;
      IF v_member_id IS DISTINCT FROM
         (v_distribution ->> 'householdMemberId')::uuid THEN
        RAISE EXCEPTION 'Web Expense split member order is inconsistent'
          USING ERRCODE = '22023';
      END IF;
      v_percentage := (v_split.value ->> 'percentage')::numeric;
      v_distribution_percentage := (v_distribution ->> 'percentage')::numeric;
      v_distribution_amount := (v_distribution ->> 'amount')::numeric;
    EXCEPTION
      WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Web Expense split or distribution value is invalid'
          USING ERRCODE = '22023';
    END;

    IF v_member_id = ANY(v_member_ids) THEN
      RAISE EXCEPTION 'Web Expense splits contain a duplicate member'
        USING ERRCODE = '22023';
    END IF;
    PERFORM public.fn_assert_web_numeric_scale(
      v_percentage, 2, 'Expense split percentage'
    );
    PERFORM public.fn_assert_web_numeric_scale(
      v_distribution_percentage, 2, 'Expense distribution percentage'
    );
    PERFORM public.fn_assert_web_numeric_scale(
      v_distribution_amount, 2, 'Expense distribution amount'
    );
    IF v_percentage < 0 OR v_percentage > 100
       OR v_distribution_percentage IS DISTINCT FROM v_percentage
       OR v_distribution_amount < 0
       OR v_distribution_amount > 999999999999.99 THEN
      RAISE EXCEPTION 'Web Expense distribution is inconsistent or out of range'
        USING ERRCODE = '22023';
    END IF;

    v_basis_points := (v_percentage * 100)::bigint;
    v_percentage_total := v_percentage_total + v_basis_points;
    v_numerator := v_total_cents * v_basis_points;
    v_member_ids := pg_catalog.array_append(v_member_ids, v_member_id);
    v_base_cents := pg_catalog.array_append(
      v_base_cents, v_numerator / 10000
    );
    v_remainders := pg_catalog.array_append(
      v_remainders, v_numerator % 10000
    );
    v_distribution_amounts := pg_catalog.array_append(
      v_distribution_amounts, v_distribution_amount
    );
    v_distribution_total := v_distribution_total + v_distribution_amount;
  END LOOP;

  IF v_percentage_total <> 10000
     OR v_distribution_total IS DISTINCT FROM v_persistence_total THEN
    RAISE EXCEPTION 'Web Expense split totals are inconsistent'
      USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(pg_catalog.sum(allocation.cents), 0)
    INTO v_floor_total
    FROM pg_catalog.unnest(v_base_cents) AS allocation(cents);
  v_residual_cents := v_total_cents - v_floor_total::bigint;
  IF v_residual_cents < 0 OR v_residual_cents >= v_allocation_count THEN
    RAISE EXCEPTION 'Web Expense residual allocation is invalid'
      USING ERRCODE = '22023';
  END IF;

  v_bonus_cents := pg_catalog.array_fill(false, ARRAY[v_allocation_count]);
  FOR v_index IN
    SELECT positions.position
      FROM pg_catalog.generate_subscripts(v_member_ids, 1) AS positions(position)
     ORDER BY v_remainders[positions.position] DESC,
              pg_catalog.lower(v_member_ids[positions.position]::text) COLLATE "C" ASC
     LIMIT v_residual_cents
  LOOP
    v_bonus_cents[v_index] := true;
  END LOOP;

  FOR v_index IN 1..v_allocation_count LOOP
    v_expected_amount := (
      v_base_cents[v_index] + CASE WHEN v_bonus_cents[v_index] THEN 1 ELSE 0 END
    )::numeric / 100;
    IF v_distribution_amounts[v_index] IS DISTINCT FROM v_expected_amount THEN
      RAISE EXCEPTION 'Web Expense distribution amount does not match approved splits'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION public.fn_confirm_web_pending_expense(
  p_proposal_id uuid,
  p_household_id uuid,
  p_expected_updated_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_auth_user_id uuid := auth.uid();
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
  v_snapshot jsonb;
  v_presented jsonb;
  v_persistence jsonb;
  v_member_id uuid;
  v_category_ids uuid[];
BEGIN
  IF v_auth_user_id IS NULL
     OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;

  SELECT * INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;

  IF v_proposal.payload ->> 'actorMemberId' IS DISTINCT FROM v_actor_member_id::text
     OR v_proposal.payload ->> 'source' IS DISTINCT FROM 'WEB'
     OR v_proposal.actor_member_id IS DISTINCT FROM v_actor_member_id
     OR v_proposal.source IS DISTINCT FROM 'WEB' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;

  IF v_proposal.operation_type IS DISTINCT FROM 'CREATE_EXPENSE' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'INVALID_OPERATION', 'expense_id', NULL);
  END IF;

  IF v_proposal.status = 'COMPLETED' THEN
    IF v_proposal.expense_id IS NULL THEN
      RAISE EXCEPTION 'Completed CREATE_EXPENSE proposal has no expense reference'
        USING ERRCODE = '23514';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'ALREADY_COMPLETED', 'expense_id', v_proposal.expense_id
    );
  END IF;
  IF v_proposal.status = 'REJECTED' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'REJECTED', 'expense_id', NULL);
  END IF;
  IF v_proposal.status IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Unsupported pending proposal status' USING ERRCODE = '22023';
  END IF;
  IF p_expected_updated_at IS NULL
     OR v_proposal.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
  END IF;

  v_snapshot := v_proposal.payload -> '_web_confirmation';
  v_presented := v_snapshot -> 'presented';
  v_persistence := v_snapshot -> 'persistence';
  IF pg_catalog.jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_presented) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_persistence) IS DISTINCT FROM 'object'
     OR v_presented IS DISTINCT FROM v_proposal.payload -> 'expense'
     OR pg_catalog.jsonb_typeof(v_presented -> 'splits') IS DISTINCT FROM 'array'
     OR (
       v_presented ? 'items'
       AND pg_catalog.jsonb_typeof(v_presented -> 'items') NOT IN ('array', 'null')
     )
     OR pg_catalog.jsonb_typeof(v_persistence -> 'items') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'distributions') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Web proposal confirmation payload is invalid'
      USING ERRCODE = '22023';
  END IF;

  PERFORM public.fn_assert_web_expense_distribution_snapshot(
    v_presented -> 'totalAmount',
    v_presented -> 'splits',
    v_persistence -> 'totalAmount',
    v_persistence -> 'distributions'
  );
  -- Validate item money and quantity against the original JSON numbers before
  -- the established 0003 writer applies its NUMERIC(p,s) typmods.
  PERFORM public.fn_assert_web_expense_numeric_scales(
    (v_persistence ->> 'totalAmount')::numeric,
    v_persistence -> 'items',
    v_persistence -> 'distributions'
  );

  -- The snapshot was produced by the existing domain preparation function at
  -- proposal creation/correction. Reject stale or mismatched source fields;
  -- callers cannot provide financial values to this RPC at all.
  IF v_persistence ->> 'householdId' IS DISTINCT FROM p_household_id::text
     OR v_persistence ->> 'createdBy' IS DISTINCT FROM v_actor_member_id::text
     OR v_persistence ->> 'source' IS DISTINCT FROM 'WEB'
     OR (v_persistence ->> 'paidByMemberId')::uuid
          IS DISTINCT FROM (v_presented ->> 'paidByMemberId')::uuid
     OR (v_persistence ->> 'totalAmount')::numeric
          IS DISTINCT FROM (v_presented ->> 'totalAmount')::numeric
     OR v_persistence ->> 'expenseDate' IS DISTINCT FROM v_presented ->> 'expenseDate'
     OR v_persistence ->> 'merchant' IS DISTINCT FROM v_presented ->> 'merchant'
     OR v_persistence ->> 'description' IS DISTINCT FROM v_presented ->> 'description'
     OR (v_persistence ->> 'categoryId')::uuid
          IS DISTINCT FROM (v_presented ->> 'categoryId')::uuid
     OR (v_persistence ->> 'receiptId')::uuid
          IS DISTINCT FROM (v_presented ->> 'receiptId')::uuid
     OR coalesce(v_persistence -> 'items', '[]'::jsonb)
          IS DISTINCT FROM coalesce(nullif(v_presented -> 'items', 'null'::jsonb), '[]'::jsonb)
      THEN
    RAISE EXCEPTION 'Web proposal confirmation payload is unavailable or stale'
      USING ERRCODE = '40001';
  END IF;

  IF pg_catalog.jsonb_typeof(v_persistence -> 'items') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'distributions') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Web proposal confirmation payload is invalid' USING ERRCODE = '22023';
  END IF;

  SELECT ARRAY[(v_persistence ->> 'categoryId')::uuid] || coalesce(
    ARRAY(
      SELECT (item.value ->> 'categoryId')::uuid
        FROM pg_catalog.jsonb_array_elements(v_persistence -> 'items') AS item(value)
       WHERE pg_catalog.jsonb_typeof(item.value -> 'categoryId') = 'string'
    ), ARRAY[]::uuid[]
  ) INTO v_category_ids;
  PERFORM public.fn_assert_web_financial_categories('EXPENSE', v_category_ids);

  PERFORM 1
    FROM public.tb_household_members AS member
   WHERE member.id = (v_persistence ->> 'paidByMemberId')::uuid
     AND member.household_id = p_household_id
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  FOR v_member_id IN
    SELECT DISTINCT (distribution.value ->> 'householdMemberId')::uuid
      FROM pg_catalog.jsonb_array_elements(v_persistence -> 'distributions') AS distribution(value)
  LOOP
    PERFORM 1
      FROM public.tb_household_members AS member
     WHERE member.id = v_member_id
       AND member.household_id = p_household_id
     FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Financial access is unavailable'
        USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END LOOP;

  RETURN public.fn_confirm_pending_expense_eligible(
    v_auth_user_id,
    p_proposal_id,
    p_household_id,
    v_conversation_key,
    v_actor_member_id,
    'WEB'::public.expense_source,
    p_expected_updated_at,
    v_actor_member_id,
    (v_persistence ->> 'paidByMemberId')::uuid,
    (v_persistence ->> 'categoryId')::uuid,
    (v_persistence ->> 'receiptId')::uuid,
    v_persistence ->> 'merchant',
    (v_persistence ->> 'totalAmount')::numeric,
    (v_persistence ->> 'expenseDate')::date,
    v_persistence ->> 'description',
    'WEB'::public.expense_source,
    v_persistence -> 'items',
    v_persistence -> 'distributions',
    NULL,
    NULL,
    NULL
  );
END;
$$;

CREATE FUNCTION public.fn_confirm_web_pending_income(
  p_proposal_id uuid,
  p_household_id uuid,
  p_expected_updated_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_auth_user_id uuid := auth.uid();
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
  v_snapshot jsonb;
  v_presented jsonb;
  v_persistence jsonb;
  v_amount numeric;
  v_presented_amount numeric;
BEGIN
  IF v_auth_user_id IS NULL
     OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;

  SELECT * INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF v_proposal.payload ->> 'actorMemberId' IS DISTINCT FROM v_actor_member_id::text
     OR v_proposal.payload ->> 'source' IS DISTINCT FROM 'WEB'
     OR v_proposal.actor_member_id IS DISTINCT FROM v_actor_member_id
     OR v_proposal.source IS DISTINCT FROM 'WEB' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF v_proposal.operation_type IS DISTINCT FROM 'CREATE_INCOME' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'INVALID_OPERATION', 'income_id', NULL);
  END IF;

  IF v_proposal.status = 'COMPLETED' THEN
    IF v_proposal.income_id IS NULL THEN
      RAISE EXCEPTION 'Completed CREATE_INCOME proposal has no income reference'
        USING ERRCODE = '23514';
    END IF;
    RETURN pg_catalog.jsonb_build_object(
      'status', 'ALREADY_COMPLETED', 'income_id', v_proposal.income_id
    );
  END IF;
  IF v_proposal.status = 'REJECTED' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'REJECTED', 'income_id', NULL);
  END IF;
  IF v_proposal.status IS DISTINCT FROM 'AWAITING_CONFIRMATION' THEN
    RAISE EXCEPTION 'Unsupported pending proposal status' USING ERRCODE = '22023';
  END IF;
  IF p_expected_updated_at IS NULL
     OR v_proposal.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Pending proposal changed before confirmation' USING ERRCODE = '40001';
  END IF;

  v_snapshot := v_proposal.payload -> '_web_confirmation';
  v_presented := v_snapshot -> 'presented';
  v_persistence := v_snapshot -> 'persistence';
  IF pg_catalog.jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_presented) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_persistence) IS DISTINCT FROM 'object'
     OR v_presented IS DISTINCT FROM v_proposal.payload -> 'income' THEN
    RAISE EXCEPTION 'Web proposal confirmation payload is invalid'
      USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_typeof(v_presented -> 'amount') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'amount') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Web Income amount snapshot is invalid'
      USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_amount := (v_persistence ->> 'amount')::numeric;
    v_presented_amount := (v_presented ->> 'amount')::numeric;
  EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Web Income amount is invalid'
        USING ERRCODE = '22023';
  END;
  PERFORM public.fn_assert_web_numeric_scale(
    v_presented_amount, 2, 'Presented Income amount'
  );
  PERFORM public.fn_assert_web_numeric_scale(
    v_amount, 2, 'Persisted Income amount'
  );
  IF v_amount <= 0 OR v_amount > 999999999999.99 THEN
    RAISE EXCEPTION 'Web Income amount is out of range'
      USING ERRCODE = '22023';
  END IF;
  IF v_persistence ->> 'householdId' IS DISTINCT FROM p_household_id::text
     OR v_persistence ->> 'createdBy' IS DISTINCT FROM v_actor_member_id::text
     OR (v_persistence ->> 'memberId')::uuid IS DISTINCT FROM (v_presented ->> 'memberId')::uuid
      OR v_amount IS DISTINCT FROM v_presented_amount
     OR v_persistence ->> 'incomeDate' IS DISTINCT FROM v_presented ->> 'incomeDate'
     OR v_persistence ->> 'description' IS DISTINCT FROM v_presented ->> 'description'
     OR (v_persistence ->> 'categoryId')::uuid IS DISTINCT FROM (v_presented ->> 'categoryId')::uuid THEN
    RAISE EXCEPTION 'Web proposal confirmation payload is unavailable or stale'
      USING ERRCODE = '40001';
  END IF;

  PERFORM 1
    FROM public.tb_household_members AS member
   WHERE member.id = (v_persistence ->> 'memberId')::uuid
     AND member.household_id = p_household_id
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  PERFORM public.fn_assert_web_financial_categories(
    'INCOME', ARRAY[(v_persistence ->> 'categoryId')::uuid]
  );

  RETURN public.fn_confirm_pending_income_eligible(
    v_auth_user_id,
    p_proposal_id,
    p_household_id,
    v_conversation_key,
    v_actor_member_id,
    'WEB'::public.expense_source,
    p_expected_updated_at,
    v_actor_member_id,
    (v_persistence ->> 'memberId')::uuid,
    (v_persistence ->> 'amount')::numeric,
    (v_persistence ->> 'incomeDate')::date,
    v_persistence ->> 'description',
    (v_persistence ->> 'categoryId')::uuid,
    NULL,
    NULL,
    NULL
  );
END;
$$;

CREATE FUNCTION public.fn_reject_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_operation_type public.pending_operation_type
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_auth_user_id uuid := auth.uid();
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  IF v_auth_user_id IS NULL
     OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;

  SELECT * INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'NOT_FOUND', 'expense_id', NULL, 'income_id', NULL
    );
  END IF;
  IF v_proposal.payload ->> 'actorMemberId' IS DISTINCT FROM v_actor_member_id::text
     OR v_proposal.payload ->> 'source' IS DISTINCT FROM 'WEB'
     OR v_proposal.actor_member_id IS DISTINCT FROM v_actor_member_id
     OR v_proposal.source IS DISTINCT FROM 'WEB' THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'NOT_FOUND', 'expense_id', NULL, 'income_id', NULL
    );
  END IF;
  IF p_operation_type IS NULL
     OR p_operation_type NOT IN ('CREATE_EXPENSE', 'CREATE_INCOME')
     OR v_proposal.operation_type IS DISTINCT FROM p_operation_type THEN
    RETURN pg_catalog.jsonb_build_object(
      'status', 'INVALID_OPERATION', 'expense_id', NULL, 'income_id', NULL
    );
  END IF;

  -- The generic INVOKER function executes internally as this postgres-owned
  -- SECURITY DEFINER wrapper; WhatsApp keeps its independent 0047 wrapper.
  RETURN public.fn_reject_pending_proposal(
    p_proposal_id,
    p_household_id,
    v_conversation_key,
    v_actor_member_id,
    'WEB'::public.expense_source,
    p_operation_type
  );
END;
$$;

ALTER FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,timestamptz) OWNER TO postgres;
ALTER FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,timestamptz) OWNER TO postgres;
ALTER FUNCTION public.fn_reject_web_pending_proposal(uuid,uuid,public.pending_operation_type) OWNER TO postgres;
ALTER FUNCTION public.fn_assert_web_expense_distribution_snapshot(jsonb,jsonb,jsonb,jsonb) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_assert_web_expense_distribution_snapshot(jsonb,jsonb,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,timestamptz)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,timestamptz)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_reject_web_pending_proposal(uuid,uuid,public.pending_operation_type)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_reject_web_pending_proposal(uuid,uuid,public.pending_operation_type)
  TO authenticated;

COMMIT;

-- 0055_web_pending_proposal_lifecycle_jwt.sql [original]
BEGIN;

-- Keep proposal lifecycle operations behind the authenticated Web boundary.
-- The service_role grants from 0011/0016 and the 0047 WhatsApp wrappers remain
-- in place for compatibility; this migration does not alter that perimeter.
CREATE FUNCTION public.fn_assert_web_pending_proposal_snapshot(
  p_household_id uuid,
  p_actor_member_id uuid,
  p_operation_type public.pending_operation_type,
  p_payload jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_snapshot jsonb;
  v_presented jsonb;
  v_persistence jsonb;
  v_category_ids uuid[];
  v_member_id uuid;
  v_item jsonb;
  v_amount numeric;
BEGIN
  IF p_household_id IS NULL OR p_actor_member_id IS NULL
     OR p_operation_type NOT IN ('CREATE_EXPENSE', 'CREATE_INCOME')
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
     OR EXISTS (
       SELECT 1
         FROM pg_catalog.jsonb_object_keys(p_payload) AS key_name
        WHERE key_name NOT IN (
          'actorMemberId', 'source', 'draftId', 'expense', 'income',
          '_web_confirmation'
        )
     ) THEN
    RAISE EXCEPTION 'Web pending proposal payload is invalid'
      USING ERRCODE = '22023';
  END IF;

  IF p_operation_type = 'CREATE_EXPENSE' THEN
    IF p_payload ? 'income'
       OR pg_catalog.jsonb_typeof(p_payload -> 'expense') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Web Expense proposal payload is invalid'
        USING ERRCODE = '22023';
    END IF;

    v_snapshot := p_payload -> '_web_confirmation';
    v_presented := v_snapshot -> 'presented';
    v_persistence := v_snapshot -> 'persistence';
    IF pg_catalog.jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(v_presented) IS DISTINCT FROM 'object'
       OR pg_catalog.jsonb_typeof(v_persistence) IS DISTINCT FROM 'object'
       OR v_presented IS DISTINCT FROM p_payload -> 'expense'
       OR pg_catalog.jsonb_typeof(v_presented -> 'totalAmount') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(v_presented -> 'paidByMemberId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_presented -> 'categoryId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_presented -> 'expenseDate') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_presented -> 'splits') IS DISTINCT FROM 'array'
       OR (v_presented ? 'items'
           AND pg_catalog.jsonb_typeof(v_presented -> 'items') NOT IN ('array', 'null'))
       OR pg_catalog.jsonb_typeof(v_persistence -> 'totalAmount') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(v_persistence -> 'paidByMemberId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_persistence -> 'categoryId') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_persistence -> 'expenseDate') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_persistence -> 'items') IS DISTINCT FROM 'array'
       OR pg_catalog.jsonb_typeof(v_persistence -> 'distributions') IS DISTINCT FROM 'array'
       OR v_persistence ->> 'householdId' IS DISTINCT FROM p_household_id::text
       OR v_persistence ->> 'createdBy' IS DISTINCT FROM p_actor_member_id::text
       OR v_persistence ->> 'source' IS DISTINCT FROM 'WEB'
       OR (v_persistence ->> 'paidByMemberId') IS DISTINCT FROM
          (v_presented ->> 'paidByMemberId')
       OR (v_persistence ->> 'totalAmount') IS DISTINCT FROM
          (v_presented ->> 'totalAmount')
       OR v_persistence ->> 'expenseDate' IS DISTINCT FROM v_presented ->> 'expenseDate'
       OR v_persistence ->> 'merchant' IS DISTINCT FROM v_presented ->> 'merchant'
       OR v_persistence ->> 'description' IS DISTINCT FROM v_presented ->> 'description'
       OR v_persistence ->> 'categoryId' IS DISTINCT FROM v_presented ->> 'categoryId'
       OR v_persistence ->> 'receiptId' IS DISTINCT FROM v_presented ->> 'receiptId'
       OR coalesce(v_persistence -> 'items', '[]'::jsonb)
          IS DISTINCT FROM coalesce(nullif(v_presented -> 'items', 'null'::jsonb), '[]'::jsonb) THEN
      RAISE EXCEPTION 'Web Expense proposal snapshot is inconsistent'
        USING ERRCODE = '22023';
    END IF;

    IF (v_presented ? 'merchant'
        AND pg_catalog.jsonb_typeof(v_presented -> 'merchant') NOT IN ('string', 'null'))
       OR (v_presented ? 'description'
        AND pg_catalog.jsonb_typeof(v_presented -> 'description') NOT IN ('string', 'null'))
       OR (v_presented ? 'receiptId'
        AND pg_catalog.jsonb_typeof(v_presented -> 'receiptId') NOT IN ('string', 'null'))
       OR (v_presented ? 'categoryId'
        AND pg_catalog.jsonb_typeof(v_presented -> 'categoryId') <> 'string') THEN
      RAISE EXCEPTION 'Web Expense proposal fields are invalid'
        USING ERRCODE = '22023';
    END IF;

    FOR v_item IN
      SELECT element.value
        FROM pg_catalog.jsonb_array_elements(v_persistence -> 'items') AS element(value)
    LOOP
      IF pg_catalog.jsonb_typeof(v_item) IS DISTINCT FROM 'object'
         OR pg_catalog.jsonb_typeof(v_item -> 'name') IS DISTINCT FROM 'string'
         OR pg_catalog.jsonb_typeof(v_item -> 'totalAmount') IS DISTINCT FROM 'number'
         OR (v_item ? 'quantity'
             AND pg_catalog.jsonb_typeof(v_item -> 'quantity') NOT IN ('number', 'null'))
         OR (v_item ? 'unitPrice'
             AND pg_catalog.jsonb_typeof(v_item -> 'unitPrice') NOT IN ('number', 'null'))
         OR (v_item ? 'categoryId'
             AND pg_catalog.jsonb_typeof(v_item -> 'categoryId') NOT IN ('string', 'null')) THEN
        RAISE EXCEPTION 'Web Expense item snapshot is invalid'
          USING ERRCODE = '22023';
      END IF;
    END LOOP;

    PERFORM public.fn_assert_web_expense_texts(
      v_persistence ->> 'merchant', true, v_persistence -> 'items'
    );
    PERFORM public.fn_assert_web_expense_distribution_snapshot(
      v_presented -> 'totalAmount', v_presented -> 'splits',
      v_persistence -> 'totalAmount', v_persistence -> 'distributions'
    );
    BEGIN
      v_amount := (v_persistence ->> 'totalAmount')::numeric;
      v_member_id := (v_persistence ->> 'paidByMemberId')::uuid;
      PERFORM (v_persistence ->> 'expenseDate')::date;
    EXCEPTION
      WHEN invalid_text_representation OR datetime_field_overflow
        OR numeric_value_out_of_range THEN
        RAISE EXCEPTION 'Web Expense proposal values are invalid'
          USING ERRCODE = '22023';
    END;
    PERFORM public.fn_assert_web_expense_numeric_scales(
      v_amount, v_persistence -> 'items', v_persistence -> 'distributions'
    );
    IF v_amount <= 0 OR v_amount > 999999999999.99 THEN
      RAISE EXCEPTION 'Web Expense total is out of range'
        USING ERRCODE = '22023';
    END IF;

    v_category_ids := ARRAY[(v_persistence ->> 'categoryId')::uuid] || coalesce(
      ARRAY(
        SELECT (element.value ->> 'categoryId')::uuid
          FROM pg_catalog.jsonb_array_elements(v_persistence -> 'items') AS element(value)
         WHERE pg_catalog.jsonb_typeof(element.value -> 'categoryId') = 'string'
      ), ARRAY[]::uuid[]
    );
    PERFORM public.fn_assert_web_financial_categories('EXPENSE', v_category_ids);

    PERFORM 1
      FROM public.tb_household_members AS member
     WHERE member.id = v_member_id
       AND member.household_id = p_household_id
     FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Web Expense member is unavailable'
        USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
    FOR v_member_id IN
      SELECT DISTINCT (element.value ->> 'householdMemberId')::uuid
        FROM pg_catalog.jsonb_array_elements(v_persistence -> 'distributions') AS element(value)
    LOOP
      PERFORM 1
        FROM public.tb_household_members AS member
       WHERE member.id = v_member_id
         AND member.household_id = p_household_id
       FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Web Expense distribution member is unavailable'
          USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
      END IF;
    END LOOP;
    RETURN;
  END IF;

  IF p_payload ? 'expense'
     OR pg_catalog.jsonb_typeof(p_payload -> 'income') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Web Income proposal payload is invalid'
      USING ERRCODE = '22023';
  END IF;

  v_snapshot := p_payload -> '_web_confirmation';
  v_presented := v_snapshot -> 'presented';
  v_persistence := v_snapshot -> 'persistence';
  IF pg_catalog.jsonb_typeof(v_snapshot) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_presented) IS DISTINCT FROM 'object'
     OR pg_catalog.jsonb_typeof(v_persistence) IS DISTINCT FROM 'object'
     OR v_presented IS DISTINCT FROM p_payload -> 'income'
     OR pg_catalog.jsonb_typeof(v_presented -> 'amount') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(v_presented -> 'memberId') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(v_presented -> 'incomeDate') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'amount') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'memberId') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(v_persistence -> 'incomeDate') IS DISTINCT FROM 'string'
     OR v_persistence ->> 'householdId' IS DISTINCT FROM p_household_id::text
     OR v_persistence ->> 'createdBy' IS DISTINCT FROM p_actor_member_id::text
     OR v_persistence ->> 'memberId' IS DISTINCT FROM v_presented ->> 'memberId'
     OR v_persistence ->> 'amount' IS DISTINCT FROM v_presented ->> 'amount'
     OR v_persistence ->> 'incomeDate' IS DISTINCT FROM v_presented ->> 'incomeDate'
     OR v_persistence ->> 'description' IS DISTINCT FROM v_presented ->> 'description'
     OR v_persistence ->> 'categoryId' IS DISTINCT FROM v_presented ->> 'categoryId' THEN
    RAISE EXCEPTION 'Web Income proposal snapshot is inconsistent'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(v_persistence -> 'categoryId') IS DISTINCT FROM 'string'
     OR (v_presented ? 'description'
       AND pg_catalog.jsonb_typeof(v_presented -> 'description') NOT IN ('string', 'null')) THEN
    RAISE EXCEPTION 'Web Income proposal fields are invalid'
      USING ERRCODE = '22023';
  END IF;
  BEGIN
    v_amount := (v_persistence ->> 'amount')::numeric;
    v_member_id := (v_persistence ->> 'memberId')::uuid;
    PERFORM (v_persistence ->> 'incomeDate')::date;
  EXCEPTION
    WHEN invalid_text_representation OR datetime_field_overflow
      OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'Web Income proposal values are invalid'
        USING ERRCODE = '22023';
  END;
  PERFORM public.fn_assert_web_numeric_scale(v_amount, 2, 'Income amount');
  IF v_amount <= 0 OR v_amount > 999999999999.99 THEN
    RAISE EXCEPTION 'Web Income amount is out of range'
      USING ERRCODE = '22023';
  END IF;
  PERFORM public.fn_assert_web_financial_categories(
    'INCOME', ARRAY[(v_persistence ->> 'categoryId')::uuid]
  );
  PERFORM 1
    FROM public.tb_household_members AS member
   WHERE member.id = v_member_id
     AND member.household_id = p_household_id
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Web Income member is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
END;
$$;

CREATE FUNCTION public.fn_create_web_pending_proposal(
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_payload jsonb
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_payload jsonb;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  IF p_operation_type NOT IN ('CREATE_EXPENSE', 'CREATE_INCOME') THEN
    RAISE EXCEPTION 'Unsupported Web proposal operation'
      USING ERRCODE = '22023';
  END IF;
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  v_payload := p_payload || pg_catalog.jsonb_build_object(
    'actorMemberId', v_actor_member_id::text, 'source', 'WEB'
  );
  PERFORM public.fn_assert_web_pending_proposal_snapshot(
    p_household_id, v_actor_member_id, p_operation_type, v_payload
  );
  INSERT INTO public.tb_pending_proposals(
    household_id, conversation_key, actor_member_id, source,
    operation_type, payload, status
  ) VALUES (
    p_household_id, v_conversation_key, v_actor_member_id, 'WEB',
    p_operation_type, v_payload, 'AWAITING_CONFIRMATION'
  ) RETURNING * INTO v_proposal;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_get_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION';
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_get_web_active_pending_proposal(
  p_household_id uuid,
  p_conversation_key text
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.status = 'AWAITING_CONFIRMATION';
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_get_web_latest_terminal_pending_proposal(
  p_household_id uuid,
  p_conversation_key text
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.status IN ('COMPLETED', 'REJECTED')
   ORDER BY proposal.resolved_at DESC NULLS LAST, proposal.created_at DESC, proposal.id DESC
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_update_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_expected_updated_at timestamptz,
  p_payload jsonb
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_payload jsonb;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_expected_updated_at IS NULL
     OR v_proposal.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Web pending proposal changed before correction'
      USING ERRCODE = '40001';
  END IF;
  v_payload := p_payload || pg_catalog.jsonb_build_object(
    'actorMemberId', v_actor_member_id::text, 'source', 'WEB'
  );
  PERFORM public.fn_assert_web_pending_proposal_snapshot(
    p_household_id, v_actor_member_id, p_operation_type, v_payload
  );
  UPDATE public.tb_pending_proposals AS proposal
     SET payload = v_payload
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
     AND proposal.updated_at = p_expected_updated_at
  RETURNING proposal.* INTO v_proposal;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_compensate_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_expected_created_at timestamptz,
  p_expected_updated_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.operation_type = p_operation_type
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND');
  END IF;
  IF v_proposal.status IS DISTINCT FROM 'AWAITING_CONFIRMATION'
     OR p_expected_created_at IS NULL
     OR p_expected_updated_at IS NULL
     OR v_proposal.created_at IS DISTINCT FROM p_expected_created_at
     OR v_proposal.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END IF;
  DELETE FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
     AND proposal.created_at = p_expected_created_at
     AND proposal.updated_at = p_expected_updated_at;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END IF;
  RETURN pg_catalog.jsonb_build_object('status', 'REMOVED');
END;
$$;

ALTER FUNCTION public.fn_assert_web_pending_proposal_snapshot(uuid,uuid,public.pending_operation_type,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_active_pending_proposal(uuid,text) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text) OWNER TO postgres;
ALTER FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,timestamptz) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_assert_web_pending_proposal_snapshot(uuid,uuid,public.pending_operation_type,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_active_pending_proposal(uuid,text)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,jsonb)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,timestamptz)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_active_pending_proposal(uuid,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,timestamptz)
  TO authenticated;

COMMIT;

-- 0056_pending_proposal_monotonic_version.sql [original]
BEGIN;

-- A row version, not a transaction timestamp, is the optimistic concurrency
-- token for Web proposal correction, confirmation, and compensation.
ALTER TABLE public.tb_pending_proposals
  ADD COLUMN version bigint NOT NULL DEFAULT 1;

ALTER TABLE public.tb_pending_proposals
  ADD CONSTRAINT ck_tb_pending_proposals_version_positive CHECK (version > 0);

COMMENT ON COLUMN public.tb_pending_proposals.version IS
  'Monotonic compare-and-swap token; initialized by trigger and incremented on every row update.';

CREATE FUNCTION public.fn_set_pending_proposal_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.version := 1;
  ELSE
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.fn_set_pending_proposal_version() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_set_pending_proposal_version()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_tb_pending_proposals_set_monotonic_version
BEFORE INSERT OR UPDATE ON public.tb_pending_proposals
FOR EACH ROW EXECUTE FUNCTION public.fn_set_pending_proposal_version();

-- Preserve the reviewed 0054 confirmation implementation as an owner-only
-- delegate. The new public RPCs below verify the monotonic version while
-- holding the proposal row lock, then pass the locked row's timestamp only as
-- an internal compatibility precondition to this existing implementation.
ALTER FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,timestamptz)
  RENAME TO fn_internal_confirm_web_pending_expense_v0054;
ALTER FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,timestamptz)
  RENAME TO fn_internal_confirm_web_pending_income_v0054;

REVOKE ALL ON FUNCTION public.fn_internal_confirm_web_pending_expense_v0054(uuid,uuid,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_internal_confirm_web_pending_income_v0054(uuid,uuid,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

-- The five row-returning 0055 RPCs are replaced by JSONB wrappers so bigint is
-- returned as decimal text. JavaScript must never round a version above 2^53.
ALTER FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb)
  RENAME TO fn_internal_create_web_pending_proposal_v0055;
ALTER FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type)
  RENAME TO fn_internal_get_web_pending_proposal_v0055;
ALTER FUNCTION public.fn_get_web_active_pending_proposal(uuid,text)
  RENAME TO fn_internal_get_web_active_pending_proposal_v0055;
ALTER FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text)
  RENAME TO fn_internal_get_web_latest_terminal_pending_proposal_v0055;

REVOKE ALL ON FUNCTION public.fn_internal_create_web_pending_proposal_v0055(uuid,text,public.pending_operation_type,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_internal_get_web_pending_proposal_v0055(uuid,uuid,text,public.pending_operation_type)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_internal_get_web_active_pending_proposal_v0055(uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_internal_get_web_latest_terminal_pending_proposal_v0055(uuid,text)
  FROM PUBLIC, anon, authenticated, service_role;

DROP FUNCTION public.fn_update_web_pending_proposal(
  uuid,uuid,text,public.pending_operation_type,timestamptz,jsonb
);
DROP FUNCTION public.fn_compensate_web_pending_proposal(
  uuid,uuid,text,public.pending_operation_type,timestamptz,timestamptz
);

CREATE FUNCTION public.fn_web_pending_proposal_json(
  p_proposal public.tb_pending_proposals
) RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT pg_catalog.to_jsonb(p_proposal)
         || pg_catalog.jsonb_build_object('version', (p_proposal).version::text)
$$;

ALTER FUNCTION public.fn_web_pending_proposal_json(public.tb_pending_proposals)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_web_pending_proposal_json(public.tb_pending_proposals)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_create_web_pending_proposal(
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT public.fn_web_pending_proposal_json(
    public.fn_internal_create_web_pending_proposal_v0055(
      p_household_id, p_conversation_key, p_operation_type, p_payload
    )
  )
$$;

CREATE FUNCTION public.fn_get_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_proposal := public.fn_internal_get_web_pending_proposal_v0055(
    p_proposal_id, p_household_id, p_conversation_key, p_operation_type
  );
  IF v_proposal IS NULL THEN RETURN NULL; END IF;
  RETURN public.fn_web_pending_proposal_json(v_proposal);
END;
$$;

CREATE FUNCTION public.fn_get_web_active_pending_proposal(
  p_household_id uuid,
  p_conversation_key text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_proposal := public.fn_internal_get_web_active_pending_proposal_v0055(
    p_household_id, p_conversation_key
  );
  IF v_proposal IS NULL THEN RETURN NULL; END IF;
  RETURN public.fn_web_pending_proposal_json(v_proposal);
END;
$$;

CREATE FUNCTION public.fn_get_web_latest_terminal_pending_proposal(
  p_household_id uuid,
  p_conversation_key text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_proposal := public.fn_internal_get_web_latest_terminal_pending_proposal_v0055(
    p_household_id, p_conversation_key
  );
  IF v_proposal IS NULL THEN RETURN NULL; END IF;
  RETURN public.fn_web_pending_proposal_json(v_proposal);
END;
$$;

CREATE FUNCTION public.fn_update_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_expected_version bigint,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_payload jsonb;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
   FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_expected_version IS NULL
     OR v_proposal.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Web pending proposal changed before correction'
      USING ERRCODE = '40001';
  END IF;

  v_payload := p_payload || pg_catalog.jsonb_build_object(
    'actorMemberId', v_actor_member_id::text, 'source', 'WEB'
  );
  PERFORM public.fn_assert_web_pending_proposal_snapshot(
    p_household_id, v_actor_member_id, p_operation_type, v_payload
  );

  UPDATE public.tb_pending_proposals AS proposal
     SET payload = v_payload
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
     AND proposal.version = p_expected_version
  RETURNING proposal.* INTO v_proposal;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Web pending proposal changed before correction'
      USING ERRCODE = '40001';
  END IF;
  RETURN public.fn_web_pending_proposal_json(v_proposal);
END;
$$;

CREATE FUNCTION public.fn_compensate_web_pending_proposal(
  p_proposal_id uuid,
  p_household_id uuid,
  p_conversation_key text,
  p_operation_type public.pending_operation_type,
  p_expected_created_at timestamptz,
  p_expected_version bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;
  IF p_conversation_key IS DISTINCT FROM v_conversation_key THEN
    RAISE EXCEPTION 'Web conversation is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;

  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.payload ->> 'actorMemberId' = v_actor_member_id::text
     AND proposal.payload ->> 'source' = 'WEB'
     AND proposal.operation_type = p_operation_type
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND');
  END IF;
  IF v_proposal.status IS DISTINCT FROM 'AWAITING_CONFIRMATION'
     OR p_expected_created_at IS NULL
     OR p_expected_version IS NULL
     OR v_proposal.created_at IS DISTINCT FROM p_expected_created_at
     OR v_proposal.version IS DISTINCT FROM p_expected_version THEN
    RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END IF;

  DELETE FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
     AND proposal.actor_member_id = v_actor_member_id
     AND proposal.source = 'WEB'
     AND proposal.operation_type = p_operation_type
     AND proposal.status = 'AWAITING_CONFIRMATION'
     AND proposal.created_at = p_expected_created_at
     AND proposal.version = p_expected_version;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END IF;
  RETURN pg_catalog.jsonb_build_object('status', 'REMOVED');
END;
$$;

CREATE FUNCTION public.fn_lock_web_pending_proposal_for_confirmation(
  p_proposal_id uuid,
  p_household_id uuid
) RETURNS public.tb_pending_proposals
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_auth_user_id uuid := auth.uid();
  v_actor_member_id uuid;
  v_conversation_key text;
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  IF v_auth_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION 'Financial access is unavailable'
      USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  v_actor_member_id := public.fn_require_web_financial_actor(p_household_id);
  v_conversation_key := 'web:' || p_household_id::text || ':' || v_actor_member_id::text;

  SELECT proposal.* INTO v_proposal
    FROM public.tb_pending_proposals AS proposal
   WHERE proposal.id = p_proposal_id
     AND proposal.household_id = p_household_id
     AND proposal.conversation_key = v_conversation_key
   FOR UPDATE;
  IF NOT FOUND
     OR v_proposal.payload ->> 'actorMemberId' IS DISTINCT FROM v_actor_member_id::text
     OR v_proposal.payload ->> 'source' IS DISTINCT FROM 'WEB'
     OR v_proposal.actor_member_id IS DISTINCT FROM v_actor_member_id
     OR v_proposal.source IS DISTINCT FROM 'WEB' THEN
    RETURN NULL;
  END IF;
  RETURN v_proposal;
END;
$$;

CREATE FUNCTION public.fn_confirm_web_pending_expense(
  p_proposal_id uuid,
  p_household_id uuid,
  p_expected_version bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_proposal := public.fn_lock_web_pending_proposal_for_confirmation(
    p_proposal_id, p_household_id
  );
  IF v_proposal IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'expense_id', NULL);
  END IF;
  IF v_proposal.operation_type IS DISTINCT FROM 'CREATE_EXPENSE' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'INVALID_OPERATION', 'expense_id', NULL);
  END IF;
  IF v_proposal.status = 'AWAITING_CONFIRMATION'
     AND (p_expected_version IS NULL
          OR v_proposal.version IS DISTINCT FROM p_expected_version) THEN
    RAISE EXCEPTION 'Pending proposal changed before confirmation'
      USING ERRCODE = '40001';
  END IF;
  RETURN public.fn_internal_confirm_web_pending_expense_v0054(
    p_proposal_id, p_household_id, v_proposal.updated_at
  );
END;
$$;

CREATE FUNCTION public.fn_confirm_web_pending_income(
  p_proposal_id uuid,
  p_household_id uuid,
  p_expected_version bigint
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_proposal public.tb_pending_proposals%ROWTYPE;
BEGIN
  v_proposal := public.fn_lock_web_pending_proposal_for_confirmation(
    p_proposal_id, p_household_id
  );
  IF v_proposal IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('status', 'NOT_FOUND', 'income_id', NULL);
  END IF;
  IF v_proposal.operation_type IS DISTINCT FROM 'CREATE_INCOME' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'INVALID_OPERATION', 'income_id', NULL);
  END IF;
  IF v_proposal.status = 'AWAITING_CONFIRMATION'
     AND (p_expected_version IS NULL
          OR v_proposal.version IS DISTINCT FROM p_expected_version) THEN
    RAISE EXCEPTION 'Pending proposal changed before confirmation'
      USING ERRCODE = '40001';
  END IF;
  RETURN public.fn_internal_confirm_web_pending_income_v0054(
    p_proposal_id, p_household_id, v_proposal.updated_at
  );
END;
$$;

ALTER FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_active_pending_proposal(uuid,text) OWNER TO postgres;
ALTER FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text) OWNER TO postgres;
ALTER FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,bigint,jsonb) OWNER TO postgres;
ALTER FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,bigint) OWNER TO postgres;
ALTER FUNCTION public.fn_lock_web_pending_proposal_for_confirmation(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,bigint) OWNER TO postgres;
ALTER FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,bigint) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_active_pending_proposal(uuid,text)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,bigint,jsonb)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,bigint)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_lock_web_pending_proposal_for_confirmation(uuid,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,bigint)
  FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,bigint)
  FROM PUBLIC, anon, service_role;

GRANT EXECUTE ON FUNCTION public.fn_create_web_pending_proposal(uuid,text,public.pending_operation_type,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_pending_proposal(uuid,uuid,text,public.pending_operation_type)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_active_pending_proposal(uuid,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_get_web_latest_terminal_pending_proposal(uuid,text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_update_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,bigint,jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_compensate_web_pending_proposal(uuid,uuid,text,public.pending_operation_type,timestamptz,bigint)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_confirm_web_pending_expense(uuid,uuid,bigint)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.fn_confirm_web_pending_income(uuid,uuid,bigint)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- 0057_whatsapp_proposal_rejection_checkpoint.sql [original]
-- Keep proposal rejection and its recoverable WhatsApp response in the same
-- transaction. The fixed response matches renderAgentResult(REJECTED).
CREATE OR REPLACE FUNCTION public.fn_reject_whatsapp_proposal_event(
  p_event_id TEXT,
  p_token UUID,
  p_epoch BIGINT,
  p_proposal_id UUID,
  p_conversation_key TEXT,
  p_operation_type public.pending_operation_type
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  r public.tb_whatsapp_event_receipts;
  outcome JSONB;
  digest TEXT;
BEGIN
  r := public.fn_require_whatsapp_event_conversation(
    p_event_id,
    p_token,
    p_epoch,
    p_conversation_key
  );

  digest := encode(
    sha256(
      convert_to(
        jsonb_build_array(
          'REJECT_PROPOSAL',
          p_proposal_id,
          p_conversation_key,
          p_operation_type
        )::TEXT,
        'UTF8'
      )
    ),
    'hex'
  );

  IF r.business_result IS NOT NULL THEN
    IF r.operation_digest IS DISTINCT FROM digest THEN
      RAISE EXCEPTION 'Event operation changed' USING ERRCODE = '40001';
    END IF;
    RETURN r.business_result;
  END IF;

  outcome := public.fn_reject_whatsapp_pending_proposal(
    p_proposal_id,
    r.household_id,
    p_conversation_key,
    r.actor_member_id,
    p_operation_type,
    r.user_id,
    r.context_lease_id,
    r.context_epoch
  );

  IF outcome->>'status' = 'REJECTED' THEN
    UPDATE public.tb_whatsapp_event_receipts
    SET business_result = outcome,
        operation_digest = digest,
        delivery_state = 'READY',
        reply_template = 'TEXT_V1',
        reply_text = 'Operación rechazada.',
        reply_guard = '{"financial":true}'::JSONB,
        reply_expires_at = pg_catalog.clock_timestamp() + INTERVAL '72 hours',
        updated_at = pg_catalog.clock_timestamp()
    WHERE external_event_id = p_event_id
      AND event_token = p_token
      AND event_epoch = p_epoch
      AND processing_state = 'RUNNING'
      AND delivery_state = 'NONE'
      AND business_result IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'WhatsApp rejection checkpoint is no longer current'
        USING ERRCODE = '40001';
    END IF;
  END IF;

  RETURN outcome;
END;
$$;

ALTER FUNCTION public.fn_reject_whatsapp_proposal_event(
  TEXT,
  UUID,
  BIGINT,
  UUID,
  TEXT,
  public.pending_operation_type
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_reject_whatsapp_proposal_event(
  TEXT,
  UUID,
  BIGINT,
  UUID,
  TEXT,
  public.pending_operation_type
) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.fn_reject_whatsapp_proposal_event(
  TEXT,
  UUID,
  BIGINT,
  UUID,
  TEXT,
  public.pending_operation_type
) TO service_role;

-- 0058_whatsapp_proposal_compensation_checkpoint.sql [original]
BEGIN;

-- 0056 introduced a monotonic row version. Record that token when the proposal
-- is created so compensation cannot remove a proposal changed later in the
-- same transaction (where updated_at may remain unchanged because now() is
-- transaction-stable). Keep updatedAt for compatibility/diagnostics only.
CREATE OR REPLACE FUNCTION public.fn_create_whatsapp_proposal_event(
  p_event_id TEXT,
  p_token UUID,
  p_epoch BIGINT,
  p_id UUID,
  p_conversation_key TEXT,
  p_operation_type public.pending_operation_type,
  p_payload JSONB
)
RETURNS public.tb_pending_proposals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  r public.tb_whatsapp_event_receipts;
  proposal public.tb_pending_proposals;
BEGIN
  r := public.fn_require_whatsapp_event_conversation(
    p_event_id,
    p_token,
    p_epoch,
    p_conversation_key
  );

  proposal := public.fn_create_whatsapp_pending_proposal(
    p_id,
    r.household_id,
    p_conversation_key,
    r.actor_member_id,
    p_operation_type,
    p_payload,
    r.user_id,
    r.context_lease_id,
    r.context_epoch
  );

  UPDATE public.tb_whatsapp_event_receipts
     SET artifacts = artifacts || pg_catalog.jsonb_build_object(
           p_id::TEXT,
           pg_catalog.jsonb_build_object(
             'updatedAt', proposal.updated_at,
             'version', proposal.version::TEXT,
             'operation', p_operation_type
           )
         ),
         updated_at = pg_catalog.clock_timestamp()
   WHERE external_event_id = p_event_id;

  RETURN proposal;
END;
$$;

ALTER FUNCTION public.fn_create_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type, JSONB
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_create_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type, JSONB
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_create_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type, JSONB
) TO service_role;

-- Compensation is fenced by the event receipt and compare-and-swap uses the
-- proposal's monotonic version captured above. Receipts created before 0058 do
-- not have this token and fail closed with VERSION_CONFLICT.
CREATE OR REPLACE FUNCTION public.fn_compensate_whatsapp_proposal_event(
  p_event_id TEXT,
  p_token UUID,
  p_epoch BIGINT,
  p_proposal_id UUID,
  p_conversation_key TEXT,
  p_operation_type public.pending_operation_type
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  r public.tb_whatsapp_event_receipts;
  proposal public.tb_pending_proposals;
  artifact JSONB;
  v_expected_version BIGINT;
  v_operation_digest TEXT;
  outcome JSONB;
  v_reply_text TEXT;
BEGIN
  r := public.fn_require_whatsapp_event_conversation(
    p_event_id,
    p_token,
    p_epoch,
    p_conversation_key
  );

  v_operation_digest := pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(
        pg_catalog.jsonb_build_array(
          'COMPENSATE_PROPOSAL',
          p_event_id,
          p_proposal_id,
          p_conversation_key,
          p_operation_type
        )::TEXT,
        'UTF8'
      )
    ),
    'hex'
  );

  -- Replays return the stored business outcome exactly. A receipt cannot be
  -- reused for another proposal or operation.
  IF r.business_result IS NOT NULL THEN
    IF r.operation_digest IS DISTINCT FROM v_operation_digest THEN
      RAISE EXCEPTION 'Event operation changed' USING ERRCODE = '40001';
    END IF;
    RETURN r.business_result;
  END IF;

  artifact := r.artifacts -> p_proposal_id::TEXT;
  IF artifact IS NULL
     OR pg_catalog.jsonb_typeof(artifact) IS DISTINCT FROM 'object'
     OR artifact ->> 'operation' IS DISTINCT FROM p_operation_type::TEXT THEN
    RAISE EXCEPTION 'Proposal creator is unavailable' USING ERRCODE = '42501';
  END IF;

  -- 0047 artifacts have no version. Do not fall back to their timestamp:
  -- an unknown or malformed token cannot authorize a destructive operation.
  IF artifact -> 'version' IS NULL
     OR pg_catalog.jsonb_typeof(artifact -> 'version') IS DISTINCT FROM 'string'
     OR artifact ->> 'version' !~ '^[1-9][0-9]*$' THEN
    RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END IF;

  BEGIN
    v_expected_version := (artifact ->> 'version')::BIGINT;
  EXCEPTION
    WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
  END;

  SELECT *
    INTO proposal
    FROM public.tb_pending_proposals
   WHERE id = p_proposal_id
     AND household_id = r.household_id
     AND actor_member_id = r.actor_member_id
     AND conversation_key = p_conversation_key
     AND source = 'WHATSAPP'
     AND operation_type = p_operation_type
   FOR UPDATE;

  IF NOT FOUND THEN
    -- A missing or out-of-context proposal is a deterministic no-op. The
    -- scoped lookup deliberately does not reveal whether another actor owns it.
    outcome := pg_catalog.jsonb_build_object(
      'status', 'NOT_FOUND',
      'proposal_id', p_proposal_id,
      'operation', 'COMPENSATE_PROPOSAL'
    );
    v_reply_text := 'No se encontró una propuesta pendiente para cancelar.';
  ELSE
    IF proposal.status IS DISTINCT FROM 'AWAITING_CONFIRMATION'
       OR proposal.version IS DISTINCT FROM v_expected_version THEN
      RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
    END IF;

    DELETE FROM public.tb_pending_proposals
     WHERE id = p_proposal_id
       AND household_id = r.household_id
       AND actor_member_id = r.actor_member_id
       AND conversation_key = p_conversation_key
       AND source = 'WHATSAPP'
       AND operation_type = p_operation_type
       AND status = 'AWAITING_CONFIRMATION'
       AND version = v_expected_version;

    IF NOT FOUND THEN
      RETURN pg_catalog.jsonb_build_object('status', 'VERSION_CONFLICT');
    END IF;

    outcome := pg_catalog.jsonb_build_object(
      'status', 'REMOVED',
      'proposal_id', p_proposal_id,
      'operation', 'COMPENSATE_PROPOSAL'
    );
    v_reply_text := 'No se pudo completar la solicitud. La propuesta fue cancelada.';
  END IF;

  -- The outcome, digest and recoverable response commit atomically with a
  -- possible DELETE. A checkpoint failure rolls the DELETE back as well.
  UPDATE public.tb_whatsapp_event_receipts
     SET business_result = outcome,
         operation_digest = v_operation_digest,
         delivery_state = 'READY',
         reply_template = 'TEXT_V1',
         reply_text = v_reply_text,
         reply_guard = '{"financial":true}'::JSONB,
         reply_expires_at = pg_catalog.clock_timestamp() + INTERVAL '72 hours',
         updated_at = pg_catalog.clock_timestamp()
   WHERE external_event_id = p_event_id
     AND event_token = p_token
     AND event_epoch = p_epoch
     AND processing_state = 'RUNNING'
     AND delivery_state = 'NONE'
     AND business_result IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp compensation checkpoint is no longer current'
      USING ERRCODE = '40001';
  END IF;

  RETURN outcome;
END;
$$;

ALTER FUNCTION public.fn_compensate_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.fn_compensate_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.fn_compensate_whatsapp_proposal_event(
  TEXT, UUID, BIGINT, UUID, TEXT, public.pending_operation_type
) TO service_role;

COMMIT;

-- 0059_whatsapp_ambiguous_receipt_evidence.sql [original]
BEGIN;

-- Serialize the historical snapshot and the purge replacement with the same
-- WhatsApp gate used by receipt mutations.
SELECT pg_catalog.pg_advisory_xact_lock(18443, 43);

CREATE TABLE public.tb_whatsapp_event_forensic_evidence (
  processed_event_id UUID PRIMARY KEY
    REFERENCES public.tb_processed_whatsapp_events(id) ON DELETE RESTRICT,
  request_digest TEXT NOT NULL CHECK (request_digest ~ '^[0-9a-f]{64}$'),
  event_kind TEXT NOT NULL CHECK (event_kind IN ('MESSAGE', 'LINK_CONTROL')),
  processing_state_before_purge TEXT NOT NULL
    CHECK (processing_state_before_purge IN ('RESERVED', 'RUNNING', 'COMPLETED', 'UNCERTAIN', 'HISTORICAL', 'PAUSED')),
  processing_state_after_purge TEXT NOT NULL
    CHECK (processing_state_after_purge IN ('RESERVED', 'RUNNING', 'COMPLETED', 'UNCERTAIN', 'HISTORICAL', 'PAUSED')),
  delivery_state_before_purge TEXT NOT NULL
    CHECK (delivery_state_before_purge IN ('NONE', 'READY', 'SENDING', 'RETRYABLE', 'ACCEPTED', 'UNKNOWN', 'BLOCKED', 'EXPIRED')),
  delivery_state_after_purge TEXT NOT NULL
    CHECK (delivery_state_after_purge IN ('NONE', 'READY', 'SENDING', 'RETRYABLE', 'ACCEPTED', 'UNKNOWN', 'BLOCKED', 'EXPIRED')),
  event_recorded_at TIMESTAMPTZ NOT NULL,
  receipt_created_at TIMESTAMPTZ NOT NULL,
  receipt_updated_at TIMESTAMPTZ NOT NULL,
  event_expires_at TIMESTAMPTZ,
  delivery_expires_at TIMESTAMPTZ,
  reply_expires_at TIMESTAMPTZ,
  tombstoned_at_at_capture TIMESTAMPTZ,
  admission_generation BIGINT NOT NULL CHECK (admission_generation BETWEEN 1 AND 9007199254740991),
  event_epoch BIGINT NOT NULL CHECK (event_epoch BETWEEN 1 AND 9007199254740991),
  delivery_epoch BIGINT NOT NULL CHECK (delivery_epoch BETWEEN 0 AND 9007199254740991),
  context_epoch BIGINT CHECK (context_epoch IS NULL OR context_epoch > 0),
  has_context_lease BOOLEAN NOT NULL,
  has_event_token BOOLEAN NOT NULL,
  has_delivery_token BOOLEAN NOT NULL,
  user_id UUID,
  household_id UUID,
  actor_member_id UUID,
  conversation_digest TEXT CHECK (conversation_digest IS NULL OR conversation_digest ~ '^[0-9a-f]{64}$'),
  operation_digest TEXT CHECK (operation_digest IS NULL OR operation_digest ~ '^[0-9a-f]{64}$'),
  business_result_status TEXT CHECK (business_result_status IS NULL OR business_result_status IN (
    'CREATED', 'ALREADY_COMPLETED', 'REJECTED', 'REMOVED', 'NOT_FOUND',
    'LINKED', 'INVALID', 'RATE_LIMITED', 'UNAVAILABLE'
  )),
  business_result_expense_id UUID,
  business_result_income_id UUID,
  business_result_proposal_id UUID,
  artifact_entry_count INTEGER NOT NULL CHECK (artifact_entry_count >= 0),
  artifact_container_valid BOOLEAN NOT NULL,
  delivery_attempts INTEGER NOT NULL CHECK (delivery_attempts >= 0),
  http_status INTEGER CHECK (http_status IS NULL OR http_status BETWEEN 100 AND 599),
  provider_code BIGINT CHECK (provider_code IS NULL OR provider_code BETWEEN 0 AND 9007199254740991),
  provider_metadata_status TEXT NOT NULL
    CHECK (provider_metadata_status IN ('NOT_RECORDED', 'HTTP_STATUS_RECORDED', 'PROVIDER_CODE_RECORDED', 'HTTP_AND_PROVIDER_CODE_RECORDED')),
  cause_recording_status TEXT NOT NULL DEFAULT 'NOT_RECORDED'
    CHECK (cause_recording_status = 'NOT_RECORDED'),
  capture_method TEXT NOT NULL CHECK (capture_method IN ('PURGER', 'HISTORICAL_BACKFILL')),
  evidence_quality TEXT NOT NULL CHECK (evidence_quality IN ('COMPLETE', 'PARTIAL_HISTORICAL')),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK ((household_id IS NULL) = (actor_member_id IS NULL)),
  CHECK (has_context_lease = (context_epoch IS NOT NULL)),
  CHECK (has_event_token = (event_expires_at IS NOT NULL)),
  CHECK (has_delivery_token = (delivery_expires_at IS NOT NULL)),
  CHECK (num_nonnulls(business_result_expense_id, business_result_income_id, business_result_proposal_id) <= 1),
  CHECK (processing_state_before_purge = 'UNCERTAIN'
      OR delivery_state_before_purge = 'UNKNOWN'
      OR processing_state_after_purge = 'UNCERTAIN'
      OR delivery_state_after_purge = 'UNKNOWN')
);

CREATE INDEX ix_whatsapp_forensic_evidence_captured_at
  ON public.tb_whatsapp_event_forensic_evidence(captured_at);
ALTER TABLE public.tb_whatsapp_event_forensic_evidence OWNER TO postgres;
ALTER TABLE public.tb_whatsapp_event_forensic_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_whatsapp_event_forensic_evidence FROM PUBLIC, anon, authenticated, service_role;

-- Only the artifact identifiers and concurrency metadata needed to trace a
-- proposal are retained. Payload, updatedAt, and arbitrary artifact JSON are
-- intentionally excluded.
CREATE TABLE public.tb_whatsapp_event_forensic_proposal_refs (
  processed_event_id UUID NOT NULL
    REFERENCES public.tb_whatsapp_event_forensic_evidence(processed_event_id) ON DELETE RESTRICT,
  proposal_id UUID NOT NULL,
  operation_type TEXT,
  operation_status TEXT NOT NULL CHECK (operation_status IN ('AVAILABLE', 'MISSING', 'UNRECOGNIZED')),
  proposal_version TEXT,
  version_status TEXT NOT NULL CHECK (version_status IN ('VALID', 'MISSING', 'INVALID')),
  PRIMARY KEY (processed_event_id, proposal_id),
  CHECK ((operation_status = 'AVAILABLE') = (operation_type IS NOT NULL)),
  CHECK (operation_type IS NULL OR operation_type IN (
    'CREATE_EXPENSE', 'UPDATE_EXPENSE', 'DELETE_EXPENSE',
    'CREATE_INCOME', 'UPDATE_INCOME', 'DELETE_INCOME'
  )),
  CHECK ((version_status = 'VALID') = (proposal_version IS NOT NULL)),
  CHECK (proposal_version IS NULL OR (
    proposal_version ~ '^[1-9][0-9]*$'
    AND length(proposal_version) <= 19
    AND (length(proposal_version) < 19 OR proposal_version <= '9223372036854775807')
  ))
);
CREATE INDEX ix_whatsapp_forensic_proposal_refs_proposal_id
  ON public.tb_whatsapp_event_forensic_proposal_refs(proposal_id);
ALTER TABLE public.tb_whatsapp_event_forensic_proposal_refs OWNER TO postgres;
ALTER TABLE public.tb_whatsapp_event_forensic_proposal_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tb_whatsapp_event_forensic_proposal_refs FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_reject_whatsapp_forensic_evidence_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'WhatsApp forensic evidence is append-only'
    USING ERRCODE = '55000';
  RETURN OLD;
END;
$$;
ALTER FUNCTION public.fn_reject_whatsapp_forensic_evidence_mutation() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_reject_whatsapp_forensic_evidence_mutation() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER tr_whatsapp_forensic_evidence_append_only
BEFORE UPDATE OR DELETE ON public.tb_whatsapp_event_forensic_evidence
FOR EACH ROW EXECUTE FUNCTION public.fn_reject_whatsapp_forensic_evidence_mutation();
CREATE TRIGGER tr_whatsapp_forensic_proposal_refs_append_only
BEFORE UPDATE OR DELETE ON public.tb_whatsapp_event_forensic_proposal_refs
FOR EACH ROW EXECUTE FUNCTION public.fn_reject_whatsapp_forensic_evidence_mutation();

CREATE FUNCTION public.fn_capture_whatsapp_forensic_proposal_refs(
  p_processed_event_id UUID,
  p_artifacts JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  artifact_row RECORD;
  proposal_id UUID;
  operation_value TEXT;
  operation_status_value TEXT;
  version_value TEXT;
  version_status_value TEXT;
  inserted_count INTEGER := 0;
BEGIN
  IF pg_catalog.jsonb_typeof(p_artifacts) IS DISTINCT FROM 'object' THEN
    RETURN 0;
  END IF;

  FOR artifact_row IN SELECT key, value FROM pg_catalog.jsonb_each(p_artifacts) LOOP
    IF artifact_row.key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      CONTINUE;
    END IF;
    proposal_id := artifact_row.key::UUID;

    operation_value := CASE
      WHEN pg_catalog.jsonb_typeof(artifact_row.value) = 'object' THEN artifact_row.value ->> 'operation'
      ELSE NULL
    END;
    IF operation_value IN (
      'CREATE_EXPENSE', 'UPDATE_EXPENSE', 'DELETE_EXPENSE',
      'CREATE_INCOME', 'UPDATE_INCOME', 'DELETE_INCOME'
    ) THEN
      operation_status_value := 'AVAILABLE';
    ELSIF operation_value IS NULL THEN
      operation_status_value := 'MISSING';
      operation_value := NULL;
    ELSE
      operation_status_value := 'UNRECOGNIZED';
      operation_value := NULL;
    END IF;

    IF pg_catalog.jsonb_typeof(artifact_row.value) IS DISTINCT FROM 'object'
       OR NOT (artifact_row.value ? 'version') THEN
      version_status_value := 'MISSING';
      version_value := NULL;
    ELSE
      version_value := artifact_row.value ->> 'version';
      IF pg_catalog.jsonb_typeof(artifact_row.value -> 'version') = 'string'
         AND version_value ~ '^[1-9][0-9]*$'
         AND pg_catalog.length(version_value) <= 19
         AND (pg_catalog.length(version_value) < 19 OR version_value <= '9223372036854775807') THEN
        version_status_value := 'VALID';
      ELSE
        version_status_value := 'INVALID';
        version_value := NULL;
      END IF;
    END IF;

    INSERT INTO public.tb_whatsapp_event_forensic_proposal_refs(
      processed_event_id, proposal_id, operation_type, operation_status,
      proposal_version, version_status
    ) VALUES (
      p_processed_event_id, proposal_id, operation_value, operation_status_value,
      version_value, version_status_value
    ) ON CONFLICT ON CONSTRAINT tb_whatsapp_event_forensic_proposal_refs_pkey DO NOTHING;
    inserted_count := inserted_count + 1;
  END LOOP;

  RETURN inserted_count;
END;
$$;
ALTER FUNCTION public.fn_capture_whatsapp_forensic_proposal_refs(UUID, JSONB) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_capture_whatsapp_forensic_proposal_refs(UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.fn_preserve_whatsapp_event_forensic_evidence(
  p_external_event_id TEXT,
  p_capture_method TEXT,
  p_processing_state_after_purge TEXT,
  p_delivery_state_after_purge TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  source_row RECORD;
  captured_event_id UUID;
BEGIN
  IF p_capture_method IS NULL
     OR p_capture_method NOT IN ('PURGER', 'HISTORICAL_BACKFILL') THEN
    RAISE EXCEPTION 'Invalid WhatsApp evidence capture method' USING ERRCODE = '22023';
  END IF;

  SELECT e.id AS processed_event_id, e.processed_at AS event_recorded_at, receipt_row.*
    INTO source_row
    FROM public.tb_whatsapp_event_receipts receipt_row
    JOIN public.tb_processed_whatsapp_events e ON e.external_event_id = receipt_row.external_event_id
   WHERE receipt_row.external_event_id = p_external_event_id
   FOR UPDATE OF receipt_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp receipt evidence source is unavailable' USING ERRCODE = '23503';
  END IF;

  IF source_row.processing_state <> 'UNCERTAIN'
     AND source_row.delivery_state <> 'UNKNOWN'
     AND p_processing_state_after_purge <> 'UNCERTAIN'
     AND p_delivery_state_after_purge <> 'UNKNOWN' THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.tb_whatsapp_event_forensic_evidence(
    processed_event_id, request_digest, event_kind,
    processing_state_before_purge, processing_state_after_purge,
    delivery_state_before_purge, delivery_state_after_purge,
    event_recorded_at, receipt_created_at, receipt_updated_at,
    event_expires_at, delivery_expires_at, reply_expires_at, tombstoned_at_at_capture,
    admission_generation, event_epoch, delivery_epoch, context_epoch,
    has_context_lease, has_event_token, has_delivery_token,
    user_id, household_id, actor_member_id, conversation_digest, operation_digest,
    business_result_status, business_result_expense_id, business_result_income_id, business_result_proposal_id,
    artifact_entry_count, artifact_container_valid,
    delivery_attempts, http_status, provider_code, provider_metadata_status,
    cause_recording_status, capture_method, evidence_quality
  ) VALUES (
    source_row.processed_event_id, source_row.request_digest, source_row.event_kind,
    source_row.processing_state, p_processing_state_after_purge,
    source_row.delivery_state, p_delivery_state_after_purge,
    source_row.event_recorded_at, source_row.created_at, source_row.updated_at,
    source_row.event_expires_at, source_row.delivery_expires_at, source_row.reply_expires_at, source_row.tombstoned_at,
    source_row.admission_generation, source_row.event_epoch, source_row.delivery_epoch, source_row.context_epoch,
    source_row.context_lease_id IS NOT NULL, source_row.event_token IS NOT NULL, source_row.delivery_token IS NOT NULL,
    source_row.user_id, source_row.household_id, source_row.actor_member_id, source_row.conversation_digest,
    CASE WHEN source_row.operation_digest ~ '^[0-9a-f]{64}$' THEN source_row.operation_digest ELSE NULL END,
    CASE
      WHEN pg_catalog.jsonb_typeof(source_row.business_result) = 'object'
       AND source_row.business_result ->> 'status' IN (
         'CREATED', 'ALREADY_COMPLETED', 'REJECTED', 'REMOVED', 'NOT_FOUND',
         'LINKED', 'INVALID', 'RATE_LIMITED', 'UNAVAILABLE'
       )
      THEN source_row.business_result ->> 'status'
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.jsonb_typeof(source_row.business_result) = 'object'
       AND source_row.business_result ->> 'expense_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (source_row.business_result ->> 'expense_id')::UUID
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.jsonb_typeof(source_row.business_result) = 'object'
       AND source_row.business_result ->> 'income_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (source_row.business_result ->> 'income_id')::UUID
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.jsonb_typeof(source_row.business_result) = 'object'
       AND source_row.business_result ->> 'proposal_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (source_row.business_result ->> 'proposal_id')::UUID
      ELSE NULL
    END,
    CASE
      WHEN pg_catalog.jsonb_typeof(source_row.artifacts) = 'object' THEN (
        SELECT count(*)::INTEGER
          FROM pg_catalog.jsonb_each(source_row.artifacts)
      )
      ELSE 0
    END,
    pg_catalog.jsonb_typeof(source_row.artifacts) = 'object',
    source_row.delivery_attempts, source_row.http_status, source_row.provider_code,
    CASE
      WHEN source_row.http_status IS NOT NULL AND source_row.provider_code IS NOT NULL THEN 'HTTP_AND_PROVIDER_CODE_RECORDED'
      WHEN source_row.http_status IS NOT NULL THEN 'HTTP_STATUS_RECORDED'
      WHEN source_row.provider_code IS NOT NULL THEN 'PROVIDER_CODE_RECORDED'
      ELSE 'NOT_RECORDED'
    END,
    'NOT_RECORDED', p_capture_method,
    CASE WHEN p_capture_method = 'HISTORICAL_BACKFILL' OR source_row.tombstoned_at IS NOT NULL
      THEN 'PARTIAL_HISTORICAL' ELSE 'COMPLETE' END
  ) ON CONFLICT (processed_event_id) DO NOTHING
  RETURNING processed_event_id INTO captured_event_id;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  PERFORM public.fn_capture_whatsapp_forensic_proposal_refs(captured_event_id, source_row.artifacts);
  RETURN TRUE;
END;
$$;
ALTER FUNCTION public.fn_preserve_whatsapp_event_forensic_evidence(TEXT, TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_preserve_whatsapp_event_forensic_evidence(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- Backfill only the projection still available for already-ambiguous rows.
-- All backfilled rows are marked historical/partial: prior transitions and
-- causes cannot be reconstructed from the current receipt alone.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT external_event_id, processing_state, delivery_state
      FROM public.tb_whatsapp_event_receipts
     WHERE processing_state = 'UNCERTAIN' OR delivery_state = 'UNKNOWN'
     ORDER BY created_at
     FOR UPDATE
  LOOP
    PERFORM public.fn_preserve_whatsapp_event_forensic_evidence(
      r.external_event_id, 'HISTORICAL_BACKFILL', r.processing_state, r.delivery_state
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_purge_whatsapp_event_payloads(p_limit INTEGER DEFAULT 1000)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  n INTEGER := 0;
  v_now TIMESTAMPTZ;
  v_is_aged BOOLEAN;
  v_processing_after TEXT;
  v_delivery_after TEXT;
  v_updated INTEGER;
  r RECORD;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Invalid cleanup limit' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(18443, 43);
  v_now := pg_catalog.clock_timestamp();

  FOR r IN
    SELECT receipt.*
      FROM public.tb_whatsapp_event_receipts receipt
     WHERE (receipt.reply_expires_at <= v_now AND (receipt.reply_text IS NOT NULL OR receipt.reply_guard IS NOT NULL))
        OR (receipt.created_at <= v_now - INTERVAL '30 days' AND receipt.tombstoned_at IS NULL)
     ORDER BY receipt.created_at
     LIMIT p_limit
     FOR UPDATE OF receipt
  LOOP
    v_is_aged := r.created_at <= v_now - INTERVAL '30 days';
    v_processing_after := CASE
      WHEN v_is_aged AND r.processing_state IN ('RESERVED', 'RUNNING') THEN 'UNCERTAIN'
      ELSE r.processing_state
    END;
    v_delivery_after := CASE
      WHEN r.delivery_state = 'SENDING' THEN 'UNKNOWN'
      WHEN r.delivery_state IN ('NONE', 'ACCEPTED', 'UNKNOWN', 'BLOCKED') THEN r.delivery_state
      ELSE 'EXPIRED'
    END;

    IF r.processing_state = 'UNCERTAIN' OR r.delivery_state = 'UNKNOWN'
       OR v_processing_after = 'UNCERTAIN' OR v_delivery_after = 'UNKNOWN' THEN
      PERFORM public.fn_preserve_whatsapp_event_forensic_evidence(
        r.external_event_id, 'PURGER', v_processing_after, v_delivery_after
      );
    END IF;

    UPDATE public.tb_whatsapp_event_receipts
       SET reply_text = NULL,
           reply_guard = NULL,
           reply_template = NULL,
           delivery_state = CASE
             WHEN delivery_state = 'SENDING' THEN 'UNKNOWN'
             WHEN delivery_state IN ('NONE', 'ACCEPTED', 'UNKNOWN', 'BLOCKED') THEN delivery_state
             ELSE 'EXPIRED'
           END,
           identity_snapshot = CASE WHEN v_is_aged THEN NULL ELSE identity_snapshot END,
           admission_selection = CASE WHEN v_is_aged THEN NULL ELSE admission_selection END,
           artifacts = CASE WHEN v_is_aged THEN '{}'::JSONB ELSE artifacts END,
           user_id = CASE WHEN v_is_aged THEN NULL ELSE user_id END,
           household_id = CASE WHEN v_is_aged THEN NULL ELSE household_id END,
           actor_member_id = CASE WHEN v_is_aged THEN NULL ELSE actor_member_id END,
           context_lease_id = CASE WHEN v_is_aged THEN NULL ELSE context_lease_id END,
           context_epoch = CASE WHEN v_is_aged THEN NULL ELSE context_epoch END,
           event_token = CASE WHEN v_is_aged THEN NULL ELSE event_token END,
           event_expires_at = CASE WHEN v_is_aged THEN NULL ELSE event_expires_at END,
           delivery_token = CASE WHEN v_is_aged THEN NULL ELSE delivery_token END,
           delivery_expires_at = CASE WHEN v_is_aged THEN NULL ELSE delivery_expires_at END,
           conversation_digest = CASE WHEN v_is_aged THEN NULL ELSE conversation_digest END,
           operation_digest = CASE WHEN v_is_aged THEN NULL ELSE operation_digest END,
           http_status = CASE WHEN v_is_aged THEN NULL ELSE http_status END,
           provider_code = CASE WHEN v_is_aged THEN NULL ELSE provider_code END,
           delivery_attempts = CASE WHEN v_is_aged THEN 0 ELSE delivery_attempts END,
           tombstoned_at = CASE WHEN v_is_aged THEN v_now ELSE tombstoned_at END,
           processing_state = v_processing_after,
           updated_at = v_now
     WHERE external_event_id = r.external_event_id;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'WhatsApp receipt changed during purge' USING ERRCODE = '40001';
    END IF;
    n := n + 1;
  END LOOP;

  RETURN n;
END;
$$;

ALTER FUNCTION public.fn_purge_whatsapp_event_payloads(INTEGER) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_purge_whatsapp_event_payloads(INTEGER) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.tb_whatsapp_event_forensic_evidence IS
  'Redacted append-only projection retained without TTL for unresolved WhatsApp UNKNOWN/UNCERTAIN receipts; it does not authorize retry or resolution.';
COMMENT ON COLUMN public.tb_whatsapp_event_forensic_evidence.event_recorded_at IS
  'Copied from processed_whatsapp_events.processed_at; this is the local record time, not a provider-supplied event timestamp.';
COMMENT ON TABLE public.tb_whatsapp_event_forensic_proposal_refs IS
  'Allowlisted proposal identifiers and concurrency metadata extracted from receipt artifacts; no proposal payload is retained.';

COMMIT;

-- 0060_whatsapp_legacy_identity_retirement.sql [original]
BEGIN;

-- Serialize with identity resolution, linking, revocation, and event claims.
SELECT pg_catalog.pg_advisory_xact_lock(18443, 43);

-- Once an account has ever completed a verified link, none of its generic
-- external_identifier values may authorize the account through LEGACY again.
CREATE TABLE public.tb_whatsapp_legacy_identity_retirements (
  user_id UUID PRIMARY KEY
    REFERENCES public.tb_users(id) ON DELETE RESTRICT,
  first_verified_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.tb_whatsapp_legacy_identity_retirements OWNER TO postgres;
ALTER TABLE public.tb_whatsapp_legacy_identity_retirements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tb_whatsapp_legacy_identity_retirements
  FROM PUBLIC, anon, authenticated, service_role;

-- Every row in tb_whatsapp_links represents a completed possession challenge,
-- including rows that have since been revoked. Use the actual verification time.
INSERT INTO public.tb_whatsapp_legacy_identity_retirements(user_id, first_verified_at)
SELECT l.user_id, min(l.verified_at)
FROM public.tb_whatsapp_links AS l
GROUP BY l.user_id
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.fn_resolve_whatsapp_identity_locked(p_sender TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE v_legacy UUID; v_link public.tb_whatsapp_links;
BEGIN
  IF p_sender IS NULL OR p_sender = '' THEN RETURN NULL; END IF;
  SELECT u.id INTO v_legacy
    FROM public.tb_users AS u
    WHERE u.external_identifier = p_sender
    FOR SHARE;
  SELECT l.* INTO v_link
    FROM public.tb_whatsapp_links AS l
    WHERE l.sender = p_sender AND l.status = 'ACTIVE'
    FOR SHARE;
  IF FOUND THEN
    IF v_legacy IS NOT NULL AND v_legacy IS DISTINCT FROM v_link.user_id THEN RETURN NULL; END IF;
    RETURN jsonb_build_object('userId', v_link.user_id, 'origin', 'VERIFIED', 'linkId', v_link.id, 'authorizationVersion', v_link.authorization_version);
  END IF;
  IF EXISTS(SELECT 1 FROM public.tb_whatsapp_links AS l WHERE l.sender = p_sender AND l.status = 'REVOKED') THEN RETURN NULL; END IF;
  IF v_legacy IS NULL THEN RETURN NULL; END IF;
  IF EXISTS (
    SELECT 1 FROM public.tb_whatsapp_legacy_identity_retirements AS retirement
    WHERE retirement.user_id = v_legacy
  ) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('userId', v_legacy, 'origin', 'LEGACY', 'linkId', NULL, 'authorizationVersion', NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_start_whatsapp_link_challenge(
  p_auth_user_id UUID, p_challenge_id UUID, p_sender TEXT, p_code_digest TEXT, p_idempotency_key UUID
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_user UUID;
  v_existing public.tb_whatsapp_link_challenges;
  v_now TIMESTAMPTZ;
  v_legacy_user UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(18443, 43);
  v_user := public.fn_whatsapp_link_account(p_auth_user_id);
  v_now := clock_timestamp();
  IF p_challenge_id IS NULL OR p_idempotency_key IS NULL OR p_sender IS NULL
     OR p_sender !~ '^[1-9][0-9]{7,14}$' OR p_code_digest IS NULL OR p_code_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid WhatsApp linking input' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_existing FROM public.tb_whatsapp_link_challenges
    WHERE user_id = v_user AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.id <> p_challenge_id OR v_existing.expected_sender <> p_sender OR v_existing.code_digest <> p_code_digest THEN
      RETURN jsonb_build_object('status', 'IDEMPOTENCY_CONFLICT');
    END IF;
    IF v_existing.status = 'PENDING' AND v_existing.expires_at <= v_now THEN
      UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = v_existing.id;
      v_existing.status := 'EXPIRED';
    END IF;
    RETURN jsonb_build_object('status', v_existing.status, 'challengeId', v_existing.id, 'expiresAt', v_existing.expires_at);
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE user_id = v_user AND status = 'ACTIVE') THEN
    RETURN jsonb_build_object('status', 'ALREADY_LINKED');
  END IF;
  -- A phone may be promoted only by the Auth-mapped owner of its legacy row.
  SELECT u.id INTO v_legacy_user
    FROM public.tb_users AS u
    WHERE u.external_identifier = p_sender
    FOR SHARE;
  IF v_legacy_user IS NOT NULL AND v_legacy_user IS DISTINCT FROM v_user THEN
    RETURN jsonb_build_object('status', 'UNAVAILABLE');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE sender = p_sender AND status = 'ACTIVE') THEN
    RETURN jsonb_build_object('status', 'UNAVAILABLE');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_link_challenges WHERE user_id = v_user AND created_at > v_now - interval '1 minute')
     OR (SELECT count(*) FROM public.tb_whatsapp_link_challenges WHERE user_id = v_user AND created_at > v_now - interval '15 minutes') >= 3 THEN
    RETURN jsonb_build_object('status', 'RATE_LIMITED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.tb_whatsapp_link_challenges WHERE id = p_challenge_id OR code_digest = p_code_digest) THEN
    RETURN jsonb_build_object('status', 'UNAVAILABLE');
  END IF;
  UPDATE public.tb_whatsapp_link_challenges SET status = CASE WHEN expires_at <= v_now THEN 'EXPIRED' ELSE 'CANCELLED' END,
    resolved_at = v_now WHERE user_id = v_user AND status = 'PENDING';
  INSERT INTO public.tb_whatsapp_link_challenges(id, user_id, expected_sender, code_digest, idempotency_key, status, created_at, expires_at)
    VALUES (p_challenge_id, v_user, p_sender, p_code_digest, p_idempotency_key, 'PENDING', v_now, v_now + interval '10 minutes');
  RETURN jsonb_build_object('status', 'PENDING', 'challengeId', p_challenge_id, 'expiresAt', v_now + interval '10 minutes');
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_complete_whatsapp_link_challenge(
  p_challenge_id UUID, p_sender TEXT, p_code_digest TEXT, p_external_event_id TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  v_challenge public.tb_whatsapp_link_challenges;
  v_auth UUID;
  v_now TIMESTAMPTZ;
  v_sender_digest TEXT;
  v_request_digest TEXT;
  v_event public.tb_whatsapp_link_events;
  v_bucket public.tb_whatsapp_link_attempt_buckets;
  v_result JSONB;
  v_link UUID;
  v_legacy_user UUID;
BEGIN
  PERFORM pg_advisory_xact_lock(18443, 43);
  v_now := clock_timestamp();
  IF p_challenge_id IS NULL OR p_sender IS NULL OR p_sender !~ '^[1-9][0-9]{7,14}$'
     OR p_code_digest IS NULL OR p_code_digest !~ '^[0-9a-f]{64}$'
     OR p_external_event_id IS NULL OR length(p_external_event_id) NOT BETWEEN 1 AND 512 THEN
    RAISE EXCEPTION 'Invalid WhatsApp linking input' USING ERRCODE = '22023';
  END IF;
  v_sender_digest := encode(sha256(convert_to(p_sender, 'UTF8')), 'hex');
  v_request_digest := encode(sha256(convert_to(p_challenge_id::text || ':' || p_sender || ':' || p_code_digest, 'UTF8')), 'hex');
  SELECT * INTO v_event FROM public.tb_whatsapp_link_events WHERE external_event_id = p_external_event_id;
  IF FOUND THEN
    IF v_event.request_digest <> v_request_digest THEN RETURN jsonb_build_object('status', 'EVENT_CONFLICT'); END IF;
    RETURN v_event.result;
  END IF;
  INSERT INTO public.tb_processed_whatsapp_events(external_event_id) VALUES (p_external_event_id) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'EVENT_CONFLICT'); END IF;
  SELECT * INTO v_bucket FROM public.tb_whatsapp_link_attempt_buckets WHERE sender_digest = v_sender_digest;
  IF FOUND AND v_bucket.window_started_at > v_now - interval '15 minutes' AND v_bucket.attempts >= 20 THEN
    v_result := jsonb_build_object('status', 'RATE_LIMITED');
  ELSE
    INSERT INTO public.tb_whatsapp_link_attempt_buckets(sender_digest, window_started_at, attempts)
      VALUES(v_sender_digest, v_now, 1)
      ON CONFLICT(sender_digest) DO UPDATE SET
        attempts = CASE WHEN tb_whatsapp_link_attempt_buckets.window_started_at <= v_now - interval '15 minutes' THEN 1 ELSE tb_whatsapp_link_attempt_buckets.attempts + 1 END,
        window_started_at = CASE WHEN tb_whatsapp_link_attempt_buckets.window_started_at <= v_now - interval '15 minutes' THEN v_now ELSE tb_whatsapp_link_attempt_buckets.window_started_at END;
    SELECT * INTO v_challenge FROM public.tb_whatsapp_link_challenges WHERE id = p_challenge_id;
    v_result := jsonb_build_object('status', 'INVALID');
    IF FOUND AND v_challenge.status = 'PENDING' THEN
      IF v_challenge.expires_at <= v_now THEN
        UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = p_challenge_id;
      ELSIF v_challenge.expected_sender = p_sender THEN
        IF v_challenge.code_digest <> p_code_digest THEN
          UPDATE public.tb_whatsapp_link_challenges SET attempts = attempts + 1,
            status = CASE WHEN attempts + 1 >= 5 THEN 'EXHAUSTED' ELSE 'PENDING' END,
            resolved_at = CASE WHEN attempts + 1 >= 5 THEN v_now ELSE NULL END WHERE id = p_challenge_id;
        ELSE
          SELECT auth_user_id INTO v_auth FROM public.tb_users WHERE id = v_challenge.user_id;
          IF public.fn_whatsapp_link_account(v_auth) IS DISTINCT FROM v_challenge.user_id THEN
            RAISE EXCEPTION 'WhatsApp linking is unavailable' USING ERRCODE = '42501';
          END IF;
          -- Auth locking can wait. Recheck wall-clock expiry after that wait.
          v_now := clock_timestamp();
          IF v_challenge.expires_at <= v_now THEN
            UPDATE public.tb_whatsapp_link_challenges SET status = 'EXPIRED', resolved_at = v_now WHERE id = p_challenge_id;
          ELSE
            SELECT u.id INTO v_legacy_user
              FROM public.tb_users AS u
              WHERE u.external_identifier = p_sender
              FOR SHARE;
            IF (v_legacy_user IS NOT NULL AND v_legacy_user IS DISTINCT FROM v_challenge.user_id)
               OR EXISTS (SELECT 1 FROM public.tb_whatsapp_links WHERE status = 'ACTIVE' AND (sender = p_sender OR user_id = v_challenge.user_id)) THEN
              v_result := jsonb_build_object('status', 'UNAVAILABLE');
            ELSE
              INSERT INTO public.tb_whatsapp_links(user_id, sender, status, authorization_version, verified_at)
                SELECT v_challenge.user_id, p_sender, 'ACTIVE', COALESCE(max(authorization_version), 0) + 1, v_now
                  FROM public.tb_whatsapp_links WHERE user_id = v_challenge.user_id RETURNING id INTO v_link;
              -- This marker and the link/challenge/event writes share this transaction.
              -- Conflict preserves the first verified timestamp permanently.
              INSERT INTO public.tb_whatsapp_legacy_identity_retirements(user_id, first_verified_at)
                VALUES (v_challenge.user_id, v_now)
                ON CONFLICT (user_id) DO NOTHING;
              UPDATE public.tb_whatsapp_link_challenges SET status = 'CONSUMED', resolved_at = v_now WHERE id = p_challenge_id;
              v_result := jsonb_build_object('status', 'LINKED', 'linkId', v_link);
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
  INSERT INTO public.tb_whatsapp_link_events(external_event_id, request_digest, result)
    VALUES (p_external_event_id, v_request_digest, v_result);
  RETURN v_result;
END;
$$;

ALTER FUNCTION public.fn_resolve_whatsapp_identity_locked(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_resolve_whatsapp_identity_locked(TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION public.fn_start_whatsapp_link_challenge(UUID, UUID, TEXT, TEXT, UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_start_whatsapp_link_challenge(UUID, UUID, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_start_whatsapp_link_challenge(UUID, UUID, TEXT, TEXT, UUID)
  TO service_role;
ALTER FUNCTION public.fn_complete_whatsapp_link_challenge(UUID, TEXT, TEXT, TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.fn_complete_whatsapp_link_challenge(UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_complete_whatsapp_link_challenge(UUID, TEXT, TEXT, TEXT)
  TO service_role;

COMMIT;

-- 0061_pending_proposal_service_role_write_cut.sql [original]
BEGIN;

-- Keep service_role SELECT on tb_pending_proposals and revoke direct INSERT,
-- UPDATE, DELETE and TRUNCATE, including column-level INSERT and UPDATE grants.
-- Revoke direct EXECUTE on the four proposal delegates listed below.
-- The eligible expense and income confirmation RPCs are outside this cut and
-- retain their own authorization checks.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE
  ON TABLE public.tb_pending_proposals
  FROM service_role;
GRANT SELECT
  ON TABLE public.tb_pending_proposals
  TO service_role;

DO $revoke_pending_proposal_column_writes$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT attribute.attname
      FROM pg_catalog.pg_attribute AS attribute
     WHERE attribute.attrelid = 'public.tb_pending_proposals'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE INSERT (%I) ON TABLE public.tb_pending_proposals FROM service_role',
      target_column.attname
    );
    EXECUTE pg_catalog.format(
      'REVOKE UPDATE (%I) ON TABLE public.tb_pending_proposals FROM service_role',
      target_column.attname
    );
  END LOOP;
END;
$revoke_pending_proposal_column_writes$;

-- These SECURITY INVOKER helpers remain as internal delegates. The Web and
-- WhatsApp SECURITY DEFINER wrappers are postgres-owned, so their calls run
-- with the owner's rights; service_role must not call the helpers directly.
REVOKE EXECUTE ON FUNCTION public.fn_reject_pending_proposal(
  UUID, UUID, TEXT, UUID, public.expense_source, public.pending_operation_type
) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.fn_create_whatsapp_pending_proposal(
  UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, UUID, UUID, BIGINT
) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.fn_update_whatsapp_pending_proposal(
  UUID, UUID, TEXT, UUID, public.pending_operation_type, JSONB, TIMESTAMPTZ,
  UUID, UUID, BIGINT
) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.fn_reject_whatsapp_pending_proposal(
  UUID, UUID, TEXT, UUID, public.pending_operation_type, UUID, UUID, BIGINT
) FROM service_role;

DO $assert_pending_proposal_service_role_cut$
DECLARE
  target_column RECORD;
  target_function REGPROCEDURE;
  restricted_functions REGPROCEDURE[] := ARRAY[
    'public.fn_reject_pending_proposal(uuid,uuid,text,uuid,public.expense_source,public.pending_operation_type)'::REGPROCEDURE,
    'public.fn_create_whatsapp_pending_proposal(uuid,uuid,text,uuid,public.pending_operation_type,jsonb,uuid,uuid,bigint)'::REGPROCEDURE,
    'public.fn_update_whatsapp_pending_proposal(uuid,uuid,text,uuid,public.pending_operation_type,jsonb,timestamp with time zone,uuid,uuid,bigint)'::REGPROCEDURE,
    'public.fn_reject_whatsapp_pending_proposal(uuid,uuid,text,uuid,public.pending_operation_type,uuid,uuid,bigint)'::REGPROCEDURE
  ];
BEGIN
  IF NOT pg_catalog.has_table_privilege(
       'service_role', 'public.tb_pending_proposals', 'SELECT'
     ) THEN
    RAISE EXCEPTION 'service_role must retain proposal SELECT';
  END IF;

  IF pg_catalog.has_table_privilege(
       'service_role', 'public.tb_pending_proposals', 'INSERT'
     )
     OR pg_catalog.has_table_privilege(
       'service_role', 'public.tb_pending_proposals', 'UPDATE'
     )
     OR pg_catalog.has_table_privilege(
       'service_role', 'public.tb_pending_proposals', 'DELETE'
     )
     OR pg_catalog.has_table_privilege(
       'service_role', 'public.tb_pending_proposals', 'TRUNCATE'
     ) THEN
    RAISE EXCEPTION 'service_role retains effective proposal table write access';
  END IF;

  FOR target_column IN
    SELECT attribute.attname
      FROM pg_catalog.pg_attribute AS attribute
     WHERE attribute.attrelid = 'public.tb_pending_proposals'::regclass
       AND attribute.attnum > 0
       AND NOT attribute.attisdropped
  LOOP
    IF pg_catalog.has_column_privilege(
         'service_role', 'public.tb_pending_proposals', target_column.attname, 'INSERT'
       )
       OR pg_catalog.has_column_privilege(
         'service_role', 'public.tb_pending_proposals', target_column.attname, 'UPDATE'
       ) THEN
      RAISE EXCEPTION 'service_role retains effective proposal column write access: %',
        target_column.attname;
    END IF;
  END LOOP;

  FOREACH target_function IN ARRAY restricted_functions LOOP
    IF pg_catalog.has_function_privilege('service_role', target_function, 'EXECUTE') THEN
      RAISE EXCEPTION 'service_role retains effective direct execution of %', target_function;
    END IF;
  END LOOP;
END;
$assert_pending_proposal_service_role_cut$;

COMMIT;

-- 0062_internal_financial_confirmation.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_confirm_pending_expense_eligible(p_auth_user_id UUID, p_proposal_id UUID, p_household_id UUID, p_conversation_key TEXT,
  p_actor_member_id UUID DEFAULT NULL,
  p_context_source public.expense_source DEFAULT NULL,
  p_expected_updated_at TIMESTAMPTZ DEFAULT NULL,
  p_created_by UUID DEFAULT NULL, p_paid_by UUID DEFAULT NULL,
  p_category_id UUID DEFAULT NULL, p_receipt_id UUID DEFAULT NULL,
  p_merchant TEXT DEFAULT NULL, p_total_amount NUMERIC(14,2) DEFAULT NULL,
  p_expense_date DATE DEFAULT NULL, p_description TEXT DEFAULT NULL,
  p_source public.expense_source DEFAULT NULL, p_items JSONB DEFAULT NULL,
  p_distributions JSONB DEFAULT NULL,
  p_whatsapp_user_id UUID DEFAULT NULL,
  p_whatsapp_lease_id UUID DEFAULT NULL,
  p_whatsapp_lease_epoch BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE effective_auth_id UUID := p_auth_user_id; effective_user_id UUID;
BEGIN
  IF p_context_source = 'WHATSAPP' THEN
    PERFORM pg_advisory_xact_lock(18443,43);
  END IF;
  IF p_context_source = 'WHATSAPP' THEN
    -- Transitional channel identity is derived only from the controlled lease user.
    SELECT auth_user_id INTO effective_auth_id FROM public.tb_users WHERE id = p_whatsapp_user_id;
    IF p_auth_user_id IS NOT NULL AND p_auth_user_id IS DISTINCT FROM effective_auth_id THEN
      RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
    END IF;
  END IF;
  effective_user_id := public.fn_require_financial_eligibility(effective_auth_id, p_household_id, p_actor_member_id);
  IF p_created_by IS NOT NULL AND p_created_by IS DISTINCT FROM p_actor_member_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  IF p_context_source = 'WHATSAPP' AND effective_user_id IS DISTINCT FROM p_whatsapp_user_id THEN
    RAISE EXCEPTION 'Financial access is unavailable' USING ERRCODE = '42501', DETAIL = 'HOUSEMATE_FINANCIAL_ELIGIBILITY_V1';
  END IF;
  -- A supplied persistence source must match the authorized proposal context.
  IF p_source IS NOT NULL AND p_source IS DISTINCT FROM p_context_source THEN
    RAISE EXCEPTION 'Expense source does not match confirmation context' USING ERRCODE = '22023';
  END IF;
  RETURN public.fn_confirm_pending_expense_consistent(p_proposal_id, p_household_id, p_conversation_key, p_actor_member_id, p_context_source, p_expected_updated_at, p_created_by, p_paid_by, p_category_id, p_receipt_id, p_merchant, p_total_amount, p_expense_date, p_description, p_source, p_items, p_distributions, p_whatsapp_user_id, p_whatsapp_lease_id, p_whatsapp_lease_epoch);
END;
$$;

DO $confirmation_acl$
DECLARE
  target regprocedure;
  app_role text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.fn_confirm_pending_expense_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamptz,uuid,uuid,uuid,uuid,text,numeric,date,text,public.expense_source,jsonb,jsonb,uuid,uuid,bigint)'::regprocedure,
    'public.fn_confirm_pending_income_eligible(uuid,uuid,uuid,text,uuid,public.expense_source,timestamptz,uuid,uuid,numeric,date,text,uuid,uuid,uuid,bigint)'::regprocedure
  ] LOOP
    EXECUTE pg_catalog.format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', target
    );
    FOREACH app_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF pg_catalog.has_function_privilege(app_role, target, 'EXECUTE') THEN
        RAISE EXCEPTION '% retains direct confirmation EXECUTE on %', app_role, target;
      END IF;
    END LOOP;
    IF NOT pg_catalog.has_function_privilege('postgres', target, 'EXECUTE') THEN
      RAISE EXCEPTION 'postgres cannot execute confirmation delegate %', target;
    END IF;
  END LOOP;
END;
$confirmation_acl$;

COMMIT;

-- 0064_provision_personal_household_owner.sql [original]
BEGIN;

CREATE OR REPLACE FUNCTION public.fn_provision_authenticated_user(
  p_auth_user_id UUID,
  p_display_name TEXT,
  p_household_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_household_id UUID;
  v_member_id UUID;
  v_display_name TEXT := btrim(p_display_name);
  v_household_name TEXT := btrim(p_household_name);
BEGIN
  IF p_auth_user_id IS NULL
     OR v_display_name = ''
     OR v_household_name = ''
     OR length(v_display_name) > 120
     OR length(v_household_name) > 120 THEN
    RAISE EXCEPTION 'Invalid provisioning input' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.tb_users (display_name, external_identifier, auth_user_id)
  VALUES (v_display_name, 'supabase:' || p_auth_user_id::TEXT, p_auth_user_id)
  ON CONFLICT (auth_user_id) DO NOTHING;

  SELECT id INTO v_user_id
    FROM public.tb_users
   WHERE auth_user_id = p_auth_user_id
   FOR UPDATE;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unable to provision application user';
  END IF;

  SELECT id INTO v_member_id
    FROM public.tb_household_members
   WHERE user_id = v_user_id
   ORDER BY created_at, id
   LIMIT 1;

  IF v_member_id IS NOT NULL THEN
    SELECT household_id INTO v_household_id
      FROM public.tb_household_members
     WHERE id = v_member_id;
    RETURN jsonb_build_object(
      'status', 'ALREADY_PROVISIONED',
      'userId', v_user_id,
      'householdId', v_household_id,
      'memberId', v_member_id
    );
  END IF;

  INSERT INTO public.tb_households (name)
  VALUES (v_household_name)
  RETURNING id INTO v_household_id;

  INSERT INTO public.tb_household_members (household_id, user_id, display_name, role, status)
  VALUES (v_household_id, v_user_id, v_display_name, 'OWNER', 'ACTIVE')
  RETURNING id INTO v_member_id;

  RETURN jsonb_build_object(
    'status', 'PROVISIONING_COMPLETED',
    'userId', v_user_id,
    'householdId', v_household_id,
    'memberId', v_member_id
  );
END;
$$;

COMMIT;


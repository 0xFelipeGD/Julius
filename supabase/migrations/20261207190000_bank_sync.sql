-- Bank sync (Enable Banking, PSD2 read-only AIS).
-- Owner-only: the Enable Banking app runs in restricted mode, so only the admin's
-- own bank accounts can be read. Only supermarket card purchases become pending
-- items; nothing becomes a transaction until the user confirms it.

-- 1. Allow 'bank' as a transaction source.
ALTER TABLE public.transacoes DROP CONSTRAINT IF EXISTS transacoes_source_check;
ALTER TABLE public.transacoes
  ADD CONSTRAINT transacoes_source_check
  CHECK (source IN ('manual', 'chat', 'recurring', 'legacy', 'bank'));

-- 2. One bank connection per user. Holds only the Enable Banking session id
--    (useless without the app's private key, which lives in function secrets).
--    No client policies: only the service role (bank-sync function) touches it.
CREATE TABLE IF NOT EXISTS public.bank_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'enablebanking',
  aspsp_name text NOT NULL,
  aspsp_country text NOT NULL,
  session_id text,
  account_uids text[] NOT NULL DEFAULT '{}',
  own_ibans text[] NOT NULL DEFAULT '{}',
  valid_until timestamptz,
  auth_state text,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bank_connections ENABLE ROW LEVEL SECURITY;

-- 3. Supermarket purchases waiting for the user's confirmation.
CREATE TABLE IF NOT EXISTS public.bank_pending_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  external_id text NOT NULL,
  booking_date date NOT NULL,
  booking_time time,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  merchant text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'dismissed')),
  transaction_id uuid REFERENCES public.transacoes(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE (user_id, external_id)
);

CREATE INDEX IF NOT EXISTS bank_pending_transactions_user_status_idx
  ON public.bank_pending_transactions (user_id, status, booking_date DESC);

ALTER TABLE public.bank_pending_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own bank pending transactions" ON public.bank_pending_transactions;
CREATE POLICY "Users read own bank pending transactions"
  ON public.bank_pending_transactions
  FOR SELECT
  USING (auth.uid() = user_id);

-- 4. Confirm: creates the transaction and resolves the pending item atomically.
CREATE OR REPLACE FUNCTION public.confirm_bank_pending_transaction(
  pending_id uuid,
  target_category_id uuid,
  final_amount numeric,
  final_description text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  pending_record public.bank_pending_transactions%ROWTYPE;
  category_record public.user_categories%ROWTYPE;
  new_transaction_id uuid;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO pending_record
  FROM public.bank_pending_transactions
  WHERE id = pending_id
    AND user_id = current_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending bank transaction not found';
  END IF;

  IF pending_record.status = 'confirmed' AND pending_record.transaction_id IS NOT NULL THEN
    RETURN pending_record.transaction_id;
  END IF;

  IF pending_record.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending bank transaction already resolved';
  END IF;

  IF final_amount IS NULL OR final_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  SELECT * INTO category_record
  FROM public.user_categories
  WHERE id = target_category_id
    AND user_id = current_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found';
  END IF;

  INSERT INTO public.transacoes (
    user_id, valor, tag, category_id, descricao, dia, hora, source
  )
  VALUES (
    current_user_id,
    round(final_amount, 2),
    COALESCE(category_record.legacy_tag, 'Outros'),
    category_record.id,
    COALESCE(NULLIF(btrim(final_description), ''), pending_record.merchant),
    pending_record.booking_date,
    COALESCE(pending_record.booking_time, '12:00'::time),
    'bank'
  )
  RETURNING id INTO new_transaction_id;

  UPDATE public.bank_pending_transactions
  SET status = 'confirmed',
      transaction_id = new_transaction_id,
      resolved_at = now()
  WHERE id = pending_record.id;

  RETURN new_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_bank_pending_transaction(uuid, uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_bank_pending_transaction(uuid, uuid, numeric, text) TO authenticated, service_role;

-- 5. Dismiss: the purchase stays out of Julius and is never re-imported.
CREATE OR REPLACE FUNCTION public.dismiss_bank_pending_transaction(pending_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.bank_pending_transactions
  SET status = 'dismissed',
      resolved_at = now()
  WHERE id = pending_id
    AND user_id = auth.uid()
    AND status = 'pending';
END;
$$;

REVOKE ALL ON FUNCTION public.dismiss_bank_pending_transaction(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_bank_pending_transaction(uuid) TO authenticated, service_role;

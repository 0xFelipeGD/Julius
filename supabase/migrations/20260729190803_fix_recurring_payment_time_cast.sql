-- Cast the RPC's text time argument to the transaction column's time type.
-- Keeping the parameter as text preserves the existing PostgREST RPC contract.

CREATE OR REPLACE FUNCTION public.confirm_recurring_payment(
  payment_id uuid,
  paid_date date,
  paid_time text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id uuid := auth.uid();
  payment_record public.recurring_payments%ROWTYPE;
  expense_record public.recurring_expenses%ROWTYPE;
  category_record public.user_categories%ROWTYPE;
  new_transaction_id uuid;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO payment_record
  FROM public.recurring_payments
  WHERE id = payment_id
    AND user_id = current_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recurring payment not found';
  END IF;

  IF payment_record.status = 'paid' AND payment_record.transaction_id IS NOT NULL THEN
    RETURN payment_record.transaction_id;
  END IF;

  SELECT * INTO expense_record
  FROM public.recurring_expenses
  WHERE id = payment_record.recurring_expense_id
    AND user_id = current_user_id;

  SELECT * INTO category_record
  FROM public.user_categories
  WHERE id = expense_record.category_id
    AND user_id = current_user_id;

  INSERT INTO public.transacoes (
    user_id,
    valor,
    tag,
    category_id,
    descricao,
    dia,
    hora,
    source,
    recurring_expense_id,
    recurring_payment_id
  )
  VALUES (
    current_user_id,
    expense_record.amount,
    COALESCE(category_record.legacy_tag, 'Outros'),
    expense_record.category_id,
    expense_record.description,
    paid_date,
    paid_time::time,
    'recurring',
    expense_record.id,
    payment_record.id
  )
  RETURNING id INTO new_transaction_id;

  UPDATE public.recurring_payments
  SET status = 'paid',
      transaction_id = new_transaction_id,
      confirmed_at = now()
  WHERE id = payment_record.id;

  RETURN new_transaction_id;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_recurring_payment(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_recurring_payment(uuid, date, text) TO authenticated, service_role;

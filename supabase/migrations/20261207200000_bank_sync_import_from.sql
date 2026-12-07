-- Bank import starts at the connection date: older purchases are never offered.
ALTER TABLE public.bank_connections
  ADD COLUMN IF NOT EXISTS import_from date;

UPDATE public.bank_connections
SET import_from = COALESCE(created_at::date, current_date)
WHERE import_from IS NULL;

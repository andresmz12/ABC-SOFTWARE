-- Migration 039: Managed clients + open bidding (single budget)
--
-- 1. "Managed" clients: commercial accounts (e.g. a retail chain) that are run
--    only by an admin. They have a client record but nobody logs in as them:
--    the auth user is created by the manage-client edge function with a random
--    password and is banned. The admin accepts bids / signs work orders for them.
-- 2. Bidding is open: every approved provider can see the current offers on an
--    open job (amount + bidder), can improve their own offer, and the job stays
--    in the feed until the client (or admin) accepts one.

ALTER TABLE clients ADD COLUMN IF NOT EXISTS managed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT;
-- clients.email holds the billing / contact email. For managed clients it is
-- NOT the login email (that is a private alias in users.email).

-- ── Offers visible to everyone who may bid ───────────────────────────────────
CREATE OR REPLACE FUNCTION job_bids_public(p_job UUID)
RETURNS TABLE (
  id UUID, provider_id UUID, provider_name TEXT, provider_type TEXT,
  bid_amount_usd NUMERIC, bid_amount_cop NUMERIC, message TEXT,
  status TEXT, applied_at TIMESTAMPTZ, is_mine BOOLEAN
)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  WITH ctx AS (
    SELECT
      is_admin() AS adm,
      EXISTS (SELECT 1 FROM job_requests jr WHERE jr.id = p_job AND jr.client_id = auth.uid()) AS cli,
      EXISTS (SELECT 1 FROM job_requests jr WHERE jr.id = p_job AND jr.status = 'open')       AS is_open,
      (EXISTS (SELECT 1 FROM companies c    WHERE c.user_id = auth.uid() AND c.status = 'approved')
       OR EXISTS (SELECT 1 FROM independents i WHERE i.user_id = auth.uid() AND i.status = 'approved')) AS prov,
      EXISTS (SELECT 1 FROM job_applications a WHERE a.job_request_id = p_job AND a.provider_id = auth.uid()) AS bidder
  )
  SELECT ja.id, ja.provider_id,
         COALESCE((SELECT c.company_name FROM companies c    WHERE c.user_id = ja.provider_id LIMIT 1),
                  (SELECT i.full_name    FROM independents i WHERE i.user_id = ja.provider_id LIMIT 1),
                  'Provider'),
         ja.provider_type, ja.bid_amount_usd, ja.bid_amount_cop,
         CASE WHEN ctx.adm OR ctx.cli OR ja.provider_id = auth.uid() THEN ja.message END,
         ja.status, ja.applied_at, (ja.provider_id = auth.uid())
  FROM job_applications ja CROSS JOIN ctx
  WHERE auth.uid() IS NOT NULL
    AND ja.job_request_id = p_job
    AND (ctx.adm OR ctx.cli OR (ctx.prov AND (ctx.is_open OR ctx.bidder)))
    AND (ctx.adm OR ctx.cli OR ja.status IN ('pending', 'accepted'))
  ORDER BY COALESCE(ja.bid_amount_usd, ja.bid_amount_cop) ASC NULLS LAST, ja.applied_at ASC;
$$;
REVOKE ALL ON FUNCTION job_bids_public(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_bids_public(UUID) TO authenticated;

-- ── A provider may change their own pending offer while the job is open ─────
CREATE OR REPLACE FUNCTION update_my_bid(p_job UUID, p_amount NUMERIC, p_message TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INT;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Invalid amount'; END IF;
  UPDATE job_applications ja
     SET bid_amount_usd = CASE WHEN ja.bid_amount_usd IS NOT NULL THEN p_amount END,
         bid_amount_cop = CASE WHEN ja.bid_amount_cop IS NOT NULL THEN p_amount END,
         message        = COALESCE(p_message, ja.message)
   WHERE ja.job_request_id = p_job
     AND ja.provider_id = auth.uid()
     AND ja.status = 'pending'
     AND EXISTS (SELECT 1 FROM job_requests jr WHERE jr.id = p_job AND jr.status = 'open');
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE EXCEPTION 'You can only change your offer while the job is open'; END IF;
END; $$;
REVOKE ALL ON FUNCTION update_my_bid(UUID, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION update_my_bid(UUID, NUMERIC, TEXT) TO authenticated;

-- ── Invoices go to the managed client's billing email ────────────────────────
CREATE OR REPLACE FUNCTION create_invoice_draft(p_job_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  job RECORD;
  app RECORD;
  existing UUID;
  inv_id UUID;
  cur TEXT;
  amt NUMERIC(12,2);
  prov_name TEXT;
  prov_email TEXT;
  cli_name TEXT;
  cli_email TEXT;
  svc TEXT;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO job FROM job_requests WHERE id = p_job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found'; END IF;
  IF job.status <> 'completed' THEN RAISE EXCEPTION 'Job is not completed'; END IF;

  SELECT * INTO app FROM job_applications
   WHERE job_request_id = p_job_id AND status = 'accepted' AND provider_id = uid
   LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not the accepted provider for this job'; END IF;

  -- Jobs worked by company employees need a submitted field report first
  IF EXISTS (SELECT 1 FROM job_assignments WHERE job_request_id = p_job_id)
     AND NOT EXISTS (SELECT 1 FROM job_reports
                     WHERE job_request_id = p_job_id AND status IN ('submitted','approved')) THEN
    RAISE EXCEPTION 'Submit the job report before generating the invoice';
  END IF;

  -- idempotent: return the live invoice if one exists
  SELECT id INTO existing FROM invoices WHERE job_request_id = p_job_id AND status <> 'void';
  IF existing IS NOT NULL THEN RETURN existing; END IF;

  IF app.bid_amount_usd IS NOT NULL THEN cur := 'usd'; amt := app.bid_amount_usd;
  ELSE cur := 'cop'; amt := COALESCE(app.bid_amount_cop, 0); END IF;

  SELECT email INTO prov_email FROM users WHERE id = uid;
  -- Managed clients (no login) are billed at the email stored on their client record
  SELECT COALESCE((SELECT NULLIF(btrim(c.email), '') FROM clients c
                    WHERE c.user_id = job.client_id AND c.managed LIMIT 1),
                  (SELECT email FROM users WHERE id = job.client_id))
    INTO cli_email;
  SELECT COALESCE(
           (SELECT company_name FROM companies    WHERE user_id = uid LIMIT 1),
           (SELECT full_name    FROM independents WHERE user_id = uid LIMIT 1),
           prov_email) INTO prov_name;
  SELECT COALESCE((SELECT full_name FROM clients WHERE user_id = job.client_id LIMIT 1), cli_email)
    INTO cli_name;

  svc := CASE WHEN job.service_type = 'commercial' THEN 'Commercial cleaning' ELSE 'Residential cleaning' END
      || ' – ' || COALESCE(job.city, '') || COALESCE(', ' || job.state, '')
      || ' (' || to_char(job.scheduled_date, 'YYYY-MM-DD') || ')';

  INSERT INTO invoices(
    inv_number, job_request_id, provider_id, client_id, currency,
    provider_name, provider_email, client_name, client_email, service_description, due_date
  ) VALUES (
    generate_invoice_number(), p_job_id, uid, job.client_id, cur,
    prov_name, prov_email, cli_name, cli_email, svc, CURRENT_DATE + 15
  ) RETURNING id INTO inv_id;

  INSERT INTO invoice_items(invoice_id, description, quantity, unit_price, position)
  VALUES (inv_id, svc, 1, amt, 0);

  RETURN inv_id;
END;
$$;

NOTIFY pgrst, 'reload schema';

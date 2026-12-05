-- Migration 038: Company employees + field reports
--
-- Flow:
--   1. A company creates employee logins (edge function manage-employee).
--   2. The company assigns employees to a job it has won.
--   3. Employees upload before/progress/after photos and notes (job_report_entries).
--   4. The company reviews the entries, writes a summary, generates a PDF
--      (edge function job-report-pdf) and submits the report to the platform.
--   5. Admin reviews/approves; the company can then generate the invoice.
--
-- All cross-table checks go through SECURITY DEFINER helpers to avoid the RLS
-- recursion problems fixed in migration 028.

-- ── Tables ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES auth.users(id),     -- the company owner's auth uid
  company_name TEXT,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT NOT NULL,
  country TEXT DEFAULT 'usa',
  preferred_language TEXT DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS employees_company_idx ON employees(company_id);

CREATE TABLE IF NOT EXISTS job_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_request_id UUID NOT NULL REFERENCES job_requests(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES auth.users(id),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,  -- employees.user_id
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (job_request_id, employee_id)
);
CREATE INDEX IF NOT EXISTS job_assignments_employee_idx ON job_assignments(employee_id);

CREATE TABLE IF NOT EXISTS job_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_request_id UUID UNIQUE NOT NULL REFERENCES job_requests(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','approved','changes_requested')),
  summary TEXT,
  submitted_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES auth.users(id),
  reviewed_at TIMESTAMPTZ,
  admin_notes TEXT,
  pdf_path TEXT,
  pdf_generated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS job_reports_status_idx ON job_reports(status);

CREATE TABLE IF NOT EXISTS job_report_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_request_id UUID NOT NULL REFERENCES job_requests(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id),
  author_name TEXT,
  author_role TEXT NOT NULL CHECK (author_role IN ('employee','provider')),
  kind TEXT NOT NULL DEFAULT 'progress' CHECK (kind IN ('before','progress','after','note','issue')),
  note TEXT CHECK (note IS NULL OR length(note) <= 2000),
  photo_path TEXT,                       -- path inside the job-photos bucket
  included BOOLEAN NOT NULL DEFAULT TRUE, -- company can exclude entries from the PDF
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((note IS NOT NULL AND length(btrim(note)) > 0) OR photo_path IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS job_report_entries_job_idx ON job_report_entries(job_request_id, created_at);

-- ── Helpers (SECURITY DEFINER: bypass RLS, no recursion) ─────────────────────
CREATE OR REPLACE FUNCTION is_job_provider(p_job UUID, p_uid UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM job_applications
                 WHERE job_request_id = p_job AND provider_id = p_uid AND status = 'accepted');
$$;

CREATE OR REPLACE FUNCTION is_job_employee(p_job UUID, p_uid UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM job_assignments ja
                 JOIN employees e ON e.user_id = ja.employee_id AND e.status = 'active'
                 WHERE ja.job_request_id = p_job AND ja.employee_id = p_uid);
$$;

CREATE OR REPLACE FUNCTION employee_belongs_to(p_employee UUID, p_company UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM employees
                 WHERE user_id = p_employee AND company_id = p_company AND status = 'active');
$$;

CREATE OR REPLACE FUNCTION report_locked(p_job UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM job_reports
                 WHERE job_request_id = p_job AND status IN ('submitted','approved'));
$$;

CREATE OR REPLACE FUNCTION job_is_workable(p_job UUID)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM job_requests
                 WHERE id = p_job AND status IN ('accepted','in_progress','completed'));
$$;

REVOKE ALL ON FUNCTION is_job_provider(UUID,UUID), is_job_employee(UUID,UUID),
  employee_belongs_to(UUID,UUID), report_locked(UUID), job_is_workable(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_job_provider(UUID,UUID), is_job_employee(UUID,UUID),
  employee_belongs_to(UUID,UUID), report_locked(UUID), job_is_workable(UUID) TO authenticated;

-- ── Guards ───────────────────────────────────────────────────────────────────
-- Entries: only the note, kind and "included" flag may change after creation.
CREATE OR REPLACE FUNCTION job_report_entries_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR is_admin() THEN RETURN NEW; END IF;
  IF NEW.job_request_id IS DISTINCT FROM OLD.job_request_id
  OR NEW.author_id      IS DISTINCT FROM OLD.author_id
  OR NEW.author_name    IS DISTINCT FROM OLD.author_name
  OR NEW.author_role    IS DISTINCT FROM OLD.author_role
  OR NEW.photo_path     IS DISTINCT FROM OLD.photo_path
  OR NEW.created_at     IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Not allowed to modify these entry fields';
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_job_report_entries_guard ON job_report_entries;
CREATE TRIGGER trg_job_report_entries_guard BEFORE UPDATE ON job_report_entries
  FOR EACH ROW EXECUTE FUNCTION job_report_entries_guard();

-- Reports: the provider may edit the summary and submit; review/PDF fields are admin/service only.
CREATE OR REPLACE FUNCTION job_reports_guard()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  IF auth.uid() IS NULL OR is_admin() THEN RETURN NEW; END IF;

  IF NEW.job_request_id  IS DISTINCT FROM OLD.job_request_id
  OR NEW.provider_id     IS DISTINCT FROM OLD.provider_id
  OR NEW.reviewed_by     IS DISTINCT FROM OLD.reviewed_by
  OR NEW.reviewed_at     IS DISTINCT FROM OLD.reviewed_at
  OR NEW.admin_notes     IS DISTINCT FROM OLD.admin_notes
  OR NEW.pdf_path        IS DISTINCT FROM OLD.pdf_path
  OR NEW.pdf_generated_at IS DISTINCT FROM OLD.pdf_generated_at THEN
    RAISE EXCEPTION 'Not allowed to modify these report fields';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (OLD.status IN ('draft','changes_requested') AND NEW.status = 'submitted') THEN
      RAISE EXCEPTION 'Invalid status change % -> %', OLD.status, NEW.status;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM job_report_entries
                   WHERE job_request_id = NEW.job_request_id AND included) THEN
      RAISE EXCEPTION 'Add at least one entry to the report before submitting';
    END IF;
    NEW.submitted_at := now();
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_job_reports_guard ON job_reports;
CREATE TRIGGER trg_job_reports_guard BEFORE UPDATE ON job_reports
  FOR EACH ROW EXECUTE FUNCTION job_reports_guard();

-- ── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE employees           ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_assignments     ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_reports         ENABLE ROW LEVEL SECURITY;
ALTER TABLE job_report_entries  ENABLE ROW LEVEL SECURITY;

-- employees: rows are created/changed only by the manage-employee edge function (service role)
DROP POLICY IF EXISTS "employees_admin_all"    ON employees;
DROP POLICY IF EXISTS "employees_company_read" ON employees;
DROP POLICY IF EXISTS "employees_self_read"    ON employees;
CREATE POLICY "employees_admin_all"    ON employees FOR ALL USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "employees_company_read" ON employees FOR SELECT USING (company_id = auth.uid());
CREATE POLICY "employees_self_read"    ON employees FOR SELECT USING (user_id = auth.uid());

-- job_assignments
DROP POLICY IF EXISTS "assign_admin_all"     ON job_assignments;
DROP POLICY IF EXISTS "assign_company_read"  ON job_assignments;
DROP POLICY IF EXISTS "assign_company_insert" ON job_assignments;
DROP POLICY IF EXISTS "assign_company_delete" ON job_assignments;
DROP POLICY IF EXISTS "assign_employee_read" ON job_assignments;
CREATE POLICY "assign_admin_all" ON job_assignments FOR ALL USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "assign_company_read" ON job_assignments FOR SELECT USING (company_id = auth.uid());
CREATE POLICY "assign_company_insert" ON job_assignments FOR INSERT WITH CHECK (
  company_id = auth.uid()
  AND is_job_provider(job_request_id, auth.uid())
  AND employee_belongs_to(employee_id, auth.uid())
  AND NOT report_locked(job_request_id)
);
CREATE POLICY "assign_company_delete" ON job_assignments FOR DELETE USING (
  company_id = auth.uid() AND NOT report_locked(job_request_id)
);
CREATE POLICY "assign_employee_read" ON job_assignments FOR SELECT USING (employee_id = auth.uid());

-- job_requests: assigned employees can read the job they work on
DROP POLICY IF EXISTS "job_requests_employee_select" ON job_requests;
CREATE POLICY "job_requests_employee_select" ON job_requests FOR SELECT
  USING (is_job_employee(id, auth.uid()));

-- job_reports
DROP POLICY IF EXISTS "reports_admin_all"       ON job_reports;
DROP POLICY IF EXISTS "reports_provider_select" ON job_reports;
DROP POLICY IF EXISTS "reports_provider_insert" ON job_reports;
DROP POLICY IF EXISTS "reports_provider_update" ON job_reports;
DROP POLICY IF EXISTS "reports_employee_select" ON job_reports;
CREATE POLICY "reports_admin_all" ON job_reports FOR ALL USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY "reports_provider_select" ON job_reports FOR SELECT USING (provider_id = auth.uid());
CREATE POLICY "reports_provider_insert" ON job_reports FOR INSERT WITH CHECK (
  provider_id = auth.uid() AND status = 'draft' AND is_job_provider(job_request_id, auth.uid())
);
CREATE POLICY "reports_provider_update" ON job_reports FOR UPDATE
  USING (provider_id = auth.uid() AND status IN ('draft','changes_requested'))
  WITH CHECK (provider_id = auth.uid());
CREATE POLICY "reports_employee_select" ON job_reports FOR SELECT
  USING (is_job_employee(job_request_id, auth.uid()));

-- job_report_entries
DROP POLICY IF EXISTS "entries_admin_all"        ON job_report_entries;
DROP POLICY IF EXISTS "entries_employee_select"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_employee_insert"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_employee_delete"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_provider_select"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_provider_insert"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_provider_update"  ON job_report_entries;
DROP POLICY IF EXISTS "entries_provider_delete"  ON job_report_entries;
CREATE POLICY "entries_admin_all" ON job_report_entries FOR ALL USING (is_admin()) WITH CHECK (is_admin());

CREATE POLICY "entries_employee_select" ON job_report_entries FOR SELECT
  USING (is_job_employee(job_request_id, auth.uid()));
CREATE POLICY "entries_employee_insert" ON job_report_entries FOR INSERT WITH CHECK (
  author_id = auth.uid() AND author_role = 'employee' AND included
  AND is_job_employee(job_request_id, auth.uid())
  AND job_is_workable(job_request_id) AND NOT report_locked(job_request_id)
);
CREATE POLICY "entries_employee_delete" ON job_report_entries FOR DELETE USING (
  author_id = auth.uid() AND is_job_employee(job_request_id, auth.uid())
  AND NOT report_locked(job_request_id)
);

CREATE POLICY "entries_provider_select" ON job_report_entries FOR SELECT
  USING (is_job_provider(job_request_id, auth.uid()));
CREATE POLICY "entries_provider_insert" ON job_report_entries FOR INSERT WITH CHECK (
  author_id = auth.uid() AND author_role = 'provider'
  AND is_job_provider(job_request_id, auth.uid())
  AND job_is_workable(job_request_id) AND NOT report_locked(job_request_id)
);
CREATE POLICY "entries_provider_update" ON job_report_entries FOR UPDATE
  USING (is_job_provider(job_request_id, auth.uid()) AND NOT report_locked(job_request_id))
  WITH CHECK (is_job_provider(job_request_id, auth.uid()));
CREATE POLICY "entries_provider_delete" ON job_report_entries FOR DELETE
  USING (is_job_provider(job_request_id, auth.uid()) AND NOT report_locked(job_request_id));

-- ── Storage ──────────────────────────────────────────────────────────────────
-- Photos live in job-photos under <job_id>/reports/<file>. Assigned employees may upload.
DROP POLICY IF EXISTS "job_photos_employee_upload" ON storage.objects;
CREATE POLICY "job_photos_employee_upload" ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'job-photos'
  AND auth.role() = 'authenticated'
  AND CASE WHEN (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
           THEN is_job_employee(((storage.foldername(name))[1])::uuid, auth.uid())
           ELSE FALSE END
);

-- Private bucket for generated PDFs (written by the edge function with the service role,
-- delivered to users through short-lived signed URLs).
INSERT INTO storage.buckets (id, name, public) VALUES ('job-reports', 'job-reports', false)
ON CONFLICT (id) DO NOTHING;

-- ── Invoices: a company that used employees must submit the report first ─────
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
  SELECT email INTO cli_email  FROM users WHERE id = job.client_id;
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
REVOKE ALL ON FUNCTION create_invoice_draft(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_invoice_draft(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

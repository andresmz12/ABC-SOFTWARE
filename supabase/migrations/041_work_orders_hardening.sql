-- 041: Work orders done right.
--  * The work order stores the AGREED price (the accepted bid), not the job's original budget.
--  * It is created by the database the moment an application becomes 'accepted'
--    (client accept, admin assign, admin reassign, admin accepting for a managed client),
--    so an accepted job can never be left without one.
--  * Numbers are generated under a lock (no duplicates when two jobs are accepted together).
--  * Only one live (non-cancelled) work order per job.
--  * Each party can only sign for itself, cannot re-sign, and cannot touch identity/price
--    fields. When both have signed the order becomes 'signed' and the job 'in_progress'
--    automatically. Admins (and the service role) keep full control.

alter table work_orders add column if not exists agreed_usd numeric(12,2);
alter table work_orders add column if not exists agreed_cop numeric(14,2);

-- Backfill agreed price on existing orders from the accepted bid, else the job budget.
update work_orders w
set agreed_usd = coalesce(a.bid_amount_usd, j.budget_usd),
    agreed_cop = coalesce(a.bid_amount_cop, j.budget_cop)
from job_requests j
left join job_applications a on a.job_request_id = j.id and a.status = 'accepted'
where j.id = w.job_request_id and w.agreed_usd is null and w.agreed_cop is null;

-- Numbering under an advisory lock
create or replace function generate_wo_number()
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year text := extract(year from now())::text;
  v_seq  integer;
begin
  perform pg_advisory_xact_lock(hashtext('wo_number'));
  select coalesce(max(substring(wo_number from '^PV-' || v_year || '-(\d+)$')::integer), 0) + 1
    into v_seq from work_orders where wo_number like 'PV-' || v_year || '-%';
  return 'PV-' || v_year || '-' || lpad(v_seq::text, 4, '0');
end;
$$;
grant execute on function generate_wo_number() to authenticated;

-- One live work order per job
create unique index if not exists uq_work_orders_live_job
  on work_orders (job_request_id) where status <> 'cancelled';

-- Create the work order when an application is accepted
create or replace function trg_create_work_order()
returns trigger language plpgsql security definer set search_path = public as $$
declare j job_requests%rowtype;
begin
  if NEW.status <> 'accepted' then return NEW; end if;
  if TG_OP = 'UPDATE' and OLD.status = 'accepted' then return NEW; end if;
  select * into j from job_requests where id = NEW.job_request_id;
  if not found then return NEW; end if;
  if exists (select 1 from work_orders where job_request_id = j.id and status <> 'cancelled') then
    return NEW;
  end if;
  insert into work_orders (wo_number, job_request_id, client_id, provider_id, country, status,
                           created_by_admin, agreed_usd, agreed_cop)
  values (generate_wo_number(), j.id, j.client_id, NEW.provider_id, j.country, 'pending_signatures',
          coalesce(NEW.assigned_by_admin, false),
          coalesce(NEW.bid_amount_usd, j.budget_usd), coalesce(NEW.bid_amount_cop, j.budget_cop));
  return NEW;
end;
$$;

drop trigger if exists create_wo_on_accept on job_applications;
create trigger create_wo_on_accept
  after insert or update of status on job_applications
  for each row execute function trg_create_work_order();

-- Guard signatures and immutable fields
create or replace function guard_work_order()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_admin() or coalesce(current_setting('app.wo_system', true), '') = '1' then return NEW; end if;

  NEW.wo_number := OLD.wo_number;
  NEW.job_request_id := OLD.job_request_id;
  NEW.client_id := OLD.client_id;
  NEW.provider_id := OLD.provider_id;
  NEW.country := OLD.country;
  NEW.created_by_admin := OLD.created_by_admin;
  NEW.agreed_usd := OLD.agreed_usd;
  NEW.agreed_cop := OLD.agreed_cop;
  NEW.created_at := OLD.created_at;

  -- each side only touches its own signature, once, while signatures are pending
  if auth.uid() <> OLD.client_id or OLD.status <> 'pending_signatures' or OLD.client_signature is not null then
    NEW.client_signature := OLD.client_signature;
    NEW.client_signed_at := OLD.client_signed_at;
  end if;
  if auth.uid() <> OLD.provider_id or OLD.status <> 'pending_signatures' or OLD.provider_signature is not null then
    NEW.provider_signature := OLD.provider_signature;
    NEW.provider_signed_at := OLD.provider_signed_at;
  end if;

  NEW.status := OLD.status;
  if OLD.status = 'pending_signatures' and NEW.client_signature is not null and NEW.provider_signature is not null then
    NEW.status := 'signed';
  end if;
  return NEW;
end;
$$;

drop trigger if exists guard_work_order_trg on work_orders;
create trigger guard_work_order_trg
  before update on work_orders
  for each row execute function guard_work_order();

-- When it becomes signed (by anyone, admin included) the job starts
create or replace function trg_work_order_signed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.status = 'pending_signatures' and NEW.client_signature is not null and NEW.provider_signature is not null then
    update work_orders set status = 'signed' where id = NEW.id;
    return NEW;
  end if;
  if NEW.status = 'signed' and OLD.status is distinct from 'signed' then
    update job_requests set status = 'in_progress' where id = NEW.job_request_id and status = 'accepted';
  end if;
  return NEW;
end;
$$;

drop trigger if exists work_order_signed_trg on work_orders;
create trigger work_order_signed_trg
  after update on work_orders
  for each row execute function trg_work_order_signed();

notify pgrst, 'reload schema';

-- 042: Recurring jobs.
--  * When a job with frequency weekly / biweekly / monthly / custom:<days> is COMPLETED,
--    the next occurrence is created automatically: same client, same provider, same
--    details and agreed price, status 'accepted' (the provider starts it on the day,
--    as usual). The work order is carried over already signed, so nobody has to
--    sign again every week.
--  * Client, provider and admins are notified of every new occurrence.
--  * The client (or an admin) can cancel the recurrence at any time: the next
--    scheduled occurrence is cancelled and no more are created
--    (cancel_recurring_series RPC).
--  * Jobs created by an admin notify the client and the admins that it was created.

alter table job_requests add column if not exists series_id uuid;
alter table job_requests add column if not exists parent_job_id uuid;
alter table job_requests add column if not exists recurrence_cancelled boolean not null default false;
create index if not exists idx_job_requests_series on job_requests(series_id);
create index if not exists idx_job_requests_parent on job_requests(parent_job_id);

-- helper: notify every admin that also exists in users
create or replace function notify_admins(p_title_en text, p_title_es text, p_body_en text, p_body_es text, p_type text, p_data jsonb)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, title_en, title_es, body_en, body_es, type, data)
  select a.id, p_title_en, p_title_es, p_body_en, p_body_es, p_type, p_data
  from admins a join users u on u.id = a.id;
$$;
revoke all on function notify_admins(text,text,text,text,text,jsonb) from public;

create or replace function next_occurrence(p_from date, p_freq text)
returns date language plpgsql immutable as $$
declare d date; days text[]; names text[] := array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
begin
  if p_freq = 'weekly' then d := p_from + 7;
  elsif p_freq = 'biweekly' then d := p_from + 14;
  elsif p_freq = 'monthly' then d := (p_from + interval '1 month')::date;
  elsif p_freq like 'custom:%' then
    days := string_to_array(substr(p_freq, 8), ',');
    if days is null or array_length(days, 1) is null then return null; end if;
    d := p_from + 1;
    for i in 1..7 loop
      exit when names[extract(isodow from d)::int] = any(days);
      d := d + 1;
    end loop;
    return d;
  else return null; end if;
  -- never schedule in the past (job finished late)
  while d <= current_date loop
    if p_freq = 'weekly' then d := d + 7;
    elsif p_freq = 'biweekly' then d := d + 14;
    else d := (d + interval '1 month')::date; end if;
  end loop;
  return d;
end;
$$;

create or replace function trg_create_next_occurrence()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  nxt date; app job_applications%rowtype; prev work_orders%rowtype;
  r jsonb; new_id uuid := gen_random_uuid(); root uuid;
  both_signed boolean;
begin
  if NEW.status <> 'completed' or OLD.status = 'completed' then return NEW; end if;
  if NEW.frequency is null or NEW.frequency = 'one_time' or NEW.recurrence_cancelled then return NEW; end if;
  if exists (select 1 from job_requests where parent_job_id = NEW.id) then return NEW; end if;

  nxt := next_occurrence(NEW.scheduled_date, NEW.frequency);
  if nxt is null then return NEW; end if;

  select * into app from job_applications where job_request_id = NEW.id and status = 'accepted' limit 1;
  if not found then return NEW; end if;

  root := coalesce(NEW.series_id, NEW.id);
  if NEW.series_id is null then
    update job_requests set series_id = root where id = NEW.id;
  end if;

  r := to_jsonb(NEW) - 'id' - 'created_at' - 'expires_at' - 'started_at' - 'completed_at'
       - 'start_photo_url' - 'completion_photo_url' - 'photos_before' - 'photos_after';
  r := r || jsonb_build_object('id', new_id, 'status', 'accepted', 'scheduled_date', nxt,
                               'series_id', root, 'parent_job_id', NEW.id, 'recurrence_cancelled', false);
  insert into job_requests select (jsonb_populate_record(null::job_requests, r)).*;

  -- work order carried over (already signed when the previous one was)
  select * into prev from work_orders where job_request_id = NEW.id and status <> 'cancelled'
    order by created_at desc limit 1;
  if found then
    both_signed := prev.client_signature is not null and prev.provider_signature is not null;
    insert into work_orders (wo_number, job_request_id, client_id, provider_id, country, status,
                             client_signature, provider_signature, client_signed_at, provider_signed_at,
                             created_by_admin, agreed_usd, agreed_cop)
    values (generate_wo_number(), new_id, prev.client_id, prev.provider_id, prev.country,
            case when both_signed then 'signed' else 'pending_signatures' end,
            prev.client_signature, prev.provider_signature, prev.client_signed_at, prev.provider_signed_at,
            prev.created_by_admin, prev.agreed_usd, prev.agreed_cop);
  end if;

  insert into job_applications (job_request_id, provider_id, provider_type, bid_amount_usd, bid_amount_cop, status, assigned_by_admin)
  values (new_id, app.provider_id, app.provider_type, app.bid_amount_usd, app.bid_amount_cop, 'accepted', coalesce(app.assigned_by_admin, false));

  insert into notifications (user_id, title_en, title_es, body_en, body_es, type, data) values
    (NEW.client_id, 'Next recurring service scheduled', 'Próximo servicio recurrente programado',
      'Your next service is scheduled for ' || nxt || '. You can cancel the recurrence anytime from My Requests.',
      'Tu próximo servicio quedó programado para el ' || nxt || '. Puedes cancelar la recurrencia cuando quieras en Mis Solicitudes.',
      'recurring_scheduled', jsonb_build_object('job_id', new_id)),
    (app.provider_id, 'Next recurring service scheduled', 'Próximo servicio recurrente programado',
      'A recurring service in ' || coalesce(NEW.city, '') || ' is scheduled for ' || nxt || '.',
      'Se programó un servicio recurrente en ' || coalesce(NEW.city, '') || ' para el ' || nxt || '.',
      'recurring_scheduled', jsonb_build_object('job_id', new_id));
  perform notify_admins('Recurring job created', 'Trabajo recurrente creado',
    'Next occurrence in ' || coalesce(NEW.city, '') || ' for ' || nxt || '.',
    'Próxima ocurrencia en ' || coalesce(NEW.city, '') || ' para el ' || nxt || '.',
    'recurring_scheduled', jsonb_build_object('job_id', new_id));
  return NEW;
end;
$$;

drop trigger if exists create_next_occurrence_trg on job_requests;
create trigger create_next_occurrence_trg
  after update of status on job_requests
  for each row execute function trg_create_next_occurrence();

-- Cancel a recurrence (client of the series, or admin)
create or replace function cancel_recurring_series(p_job uuid)
returns void language plpgsql security definer set search_path = public as $$
declare j job_requests%rowtype; root uuid; fut record;
begin
  select * into j from job_requests where id = p_job;
  if not found then raise exception 'Job not found'; end if;
  if not (is_admin() or j.client_id = auth.uid()) then raise exception 'Not allowed'; end if;
  root := coalesce(j.series_id, j.id);
  perform set_config('app.wo_system', '1', true); -- lets this function cancel the work orders

  update job_requests set recurrence_cancelled = true where id = root or series_id = root;

  for fut in
    select id from job_requests
    where (id = root or series_id = root) and status = 'accepted' and started_at is null
      and scheduled_date >= current_date
  loop
    update job_requests set status = 'cancelled' where id = fut.id;
    update work_orders set status = 'cancelled' where job_request_id = fut.id and status <> 'cancelled';
    insert into notifications (user_id, title_en, title_es, body_en, body_es, type, data)
    select ja.provider_id, 'Recurring service cancelled', 'Servicio recurrente cancelado',
           'The client cancelled the recurring service. Your next visit was removed.',
           'El cliente canceló el servicio recurrente. Tu próxima visita fue eliminada.',
           'recurring_cancelled', jsonb_build_object('job_id', fut.id)
    from job_applications ja where ja.job_request_id = fut.id and ja.status = 'accepted';
  end loop;

  perform notify_admins('Recurrence cancelled', 'Recurrencia cancelada',
    'A recurring service in ' || coalesce(j.city, '') || ' was cancelled.',
    'Se canceló un servicio recurrente en ' || coalesce(j.city, '') || '.',
    'recurring_cancelled', jsonb_build_object('job_id', p_job));
end;
$$;
grant execute on function cancel_recurring_series(uuid) to authenticated;

-- Job created by an admin -> tell the client and the admins it exists
create or replace function trg_admin_job_created()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then return NEW; end if;
  insert into notifications (user_id, title_en, title_es, body_en, body_es, type, data)
  select NEW.client_id, 'A job was created for you', 'Se creó un trabajo para ti',
         'An administrator created a ' || case when NEW.service_type = 'commercial' then 'commercial' else 'residential' end
           || ' cleaning job in ' || coalesce(NEW.city, '') || coalesce(case when NEW.frequency is not null and NEW.frequency <> 'one_time' then ' (recurring)' end, '') || '.',
         'Un administrador creó un trabajo de limpieza ' || case when NEW.service_type = 'commercial' then 'comercial' else 'residencial' end
           || ' en ' || coalesce(NEW.city, '') || coalesce(case when NEW.frequency is not null and NEW.frequency <> 'one_time' then ' (recurrente)' end, '') || '.',
         'admin_job_created', jsonb_build_object('job_id', NEW.id)
  where exists (select 1 from users u where u.id = NEW.client_id);
  perform notify_admins('Job created', 'Trabajo creado',
    'Job in ' || coalesce(NEW.city, '') || ' was created.',
    'Se creó el trabajo en ' || coalesce(NEW.city, '') || '.',
    'admin_job_created', jsonb_build_object('job_id', NEW.id));
  return NEW;
end;
$$;

drop trigger if exists admin_job_created_trg on job_requests;
create trigger admin_job_created_trg
  after insert on job_requests
  for each row execute function trg_admin_job_created();

notify pgrst, 'reload schema';

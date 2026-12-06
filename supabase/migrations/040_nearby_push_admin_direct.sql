-- 040: Nearby-provider alerts + push + admin-only direct assignment.
--
--  * job_requests.broadcast: true (default) = alert nearby providers when the
--    job is posted. Only an ADMIN may create a job with broadcast = false
--    (to assign it directly to one provider); everyone else is forced to true.
--  * New open job + broadcast -> in-app notification (and email) to approved,
--    available providers covering the job's state/department.
--    Flipping broadcast false -> true later ("send to nearby") does the same.
--  * Every notifications INSERT is pushed to the user's phone via the
--    send-push edge function (needs app.supabase_url / app.service_role_key,
--    same settings as the email triggers).

alter table job_requests add column if not exists broadcast boolean not null default true;

create or replace function guard_job_broadcast()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then
    if TG_OP = 'INSERT' then
      NEW.broadcast := true;
    else
      NEW.broadcast := OLD.broadcast;
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists guard_job_broadcast_trg on job_requests;
create trigger guard_job_broadcast_trg
  before insert or update of broadcast on job_requests
  for each row execute function guard_job_broadcast();

-- In-app alert to nearby providers
create or replace function trg_notify_new_job()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.status is distinct from 'open' or NEW.broadcast is not true then
    return NEW;
  end if;
  if TG_OP = 'UPDATE' and OLD.broadcast is true then
    return NEW;
  end if;

  insert into notifications (user_id, title_en, title_es, body_en, body_es, type, data)
  select p.user_id,
         'New job available!',
         '¡Nuevo trabajo disponible!',
         'A ' || case when NEW.service_type = 'commercial' then 'commercial' else 'residential' end
           || ' cleaning job in ' || coalesce(NEW.city, '') || ' is open for offers.',
         'Hay un trabajo de limpieza '
           || case when NEW.service_type = 'commercial' then 'comercial' else 'residencial' end
           || ' en ' || coalesce(NEW.city, '') || ' abierto a ofertas.',
         'new_job',
         jsonb_build_object('job_id', NEW.id)
  from (
    select c.user_id from companies c
      where c.status = 'approved' and c.available = true
        and exists (select 1 from service_areas a where a.provider_id = c.user_id and a.state = NEW.state)
    union
    select i.user_id from independents i
      where NEW.service_type <> 'commercial'
        and i.status = 'approved' and i.available = true
        and exists (select 1 from service_areas a where a.provider_id = i.user_id and a.state = NEW.state)
  ) p;
  return NEW;
end;
$$;

drop trigger if exists notify_on_new_job on job_requests;
create trigger notify_on_new_job
  after insert or update of broadcast on job_requests
  for each row execute function trg_notify_new_job();

-- Email alert: same rule (skip when the admin is assigning directly)
create or replace function trg_email_new_job()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.status is distinct from 'open' or NEW.broadcast is not true then
    return NEW;
  end if;
  if TG_OP = 'UPDATE' and OLD.broadcast is true then
    return NEW;
  end if;
  perform send_email_notification(jsonb_build_object('type', 'new_job', 'data', to_jsonb(NEW)));
  return NEW;
end;
$$;

drop trigger if exists email_on_new_job on job_requests;
create trigger email_on_new_job
  after insert or update of broadcast on job_requests
  for each row execute function trg_email_new_job();

-- Push for every notification
create or replace function trg_push_notification()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _url text := current_setting('app.supabase_url', true);
  _key text := current_setting('app.service_role_key', true);
begin
  if _url is null or _url = '' or _key is null or _key = '' then
    return NEW;
  end if;
  perform net.http_post(
    url     := _url || '/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || _key),
    body    := to_jsonb(NEW)
  );
  return NEW;
exception when others then
  return NEW; -- never block a notification because push failed
end;
$$;

drop trigger if exists push_on_notification on notifications;
create trigger push_on_notification
  after insert on notifications
  for each row execute function trg_push_notification();

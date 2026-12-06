-- 040: In-app notification to every approved, available provider whose service
-- area covers the state/department of a newly posted OPEN job.
-- (Emails already go out through trg_email_new_job; this adds the in-app bell.)
-- Commercial jobs -> companies only. Residential -> companies and independents.

create or replace function trg_notify_new_job()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if NEW.status is distinct from 'open' then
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
  after insert on job_requests
  for each row
  execute function trg_notify_new_job();

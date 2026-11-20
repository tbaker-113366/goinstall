-- Tasks with reminders: a to-do for someone in the office, optionally about a
-- contact or project, with a due time and a reminder time. Reminders go out
-- through the notifications (in app, email, text) when remind_at passes.

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null default private.current_company_id()
    references public.companies (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  notes text check (notes is null or length(notes) <= 4000),
  due_at timestamptz,
  remind_at timestamptz,
  assigned_to uuid not null,
  contact_id uuid,
  project_id uuid,
  done_at timestamptz,
  done_by uuid references auth.users (id) on delete set null,
  -- Set when the reminder has gone; cleared when the reminder time changes.
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  unique (company_id, id),
  foreign key (company_id, assigned_to) references public.users (company_id, id) on delete cascade,
  foreign key (company_id, contact_id) references public.contacts (company_id, id) on delete cascade,
  foreign key (company_id, project_id) references public.projects (company_id, id) on delete cascade
);

create index tasks_assigned_idx on public.tasks (company_id, assigned_to, done_at, due_at);
create index tasks_contact_idx on public.tasks (company_id, contact_id) where contact_id is not null;
create index tasks_project_idx on public.tasks (company_id, project_id) where project_id is not null;
create index tasks_reminder_idx on public.tasks (remind_at) where reminded_at is null and done_at is null and remind_at is not null;

create trigger tasks_updated_at before update on public.tasks
  for each row execute function private.set_updated_at();

alter table public.tasks enable row level security;

-- The office team shares one task list (anyone can see and tick off anyone's tasks).
create policy tasks_select on public.tasks for select to authenticated
  using (company_id = (select private.current_company_id()) and (select private.has_role('admin', 'office')));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (company_id = (select private.current_company_id()) and (select private.has_role('admin', 'office')));
create policy tasks_update on public.tasks for update to authenticated
  using (company_id = (select private.current_company_id()) and (select private.has_role('admin', 'office')))
  with check (company_id = (select private.current_company_id()) and (select private.has_role('admin', 'office')));
create policy tasks_delete on public.tasks for delete to authenticated
  using (company_id = (select private.current_company_id()) and (select private.has_role('admin', 'office')));

-- Settings the database itself needs (not readable by signed-in users): the
-- app's address and a token for the reminder check below.
create table if not exists private.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
insert into private.app_settings (key, value)
values ('cron_token', encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'))
on conflict (key) do nothing;

-- Every 5 minutes, ask the app to send due task reminders (Vercel's own cron
-- runs once a day on the Hobby plan). Only where pg_cron and pg_net exist
-- (Supabase); the app's address comes from app_settings.site_url, written by
-- the migration step of the build.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net with schema extensions;
    create or replace function private.ping_task_reminders() returns void
      language plpgsql security definer set search_path = '' as $f$
    declare
      v_url text := (select value from private.app_settings where key = 'site_url');
      v_token text := (select value from private.app_settings where key = 'cron_token');
    begin
      if v_url is null or v_token is null then return; end if;
      perform net.http_get(
        url := rtrim(v_url, '/') || '/api/cron/tasks',
        headers := jsonb_build_object('Authorization', 'Bearer ' || v_token),
        timeout_milliseconds := 30000
      );
    end
    $f$;
    perform cron.schedule('goinstall-task-reminders', '*/5 * * * *', 'select private.ping_task_reminders()');
  end if;
end
$$;

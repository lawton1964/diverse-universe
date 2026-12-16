-- Applied 17 Dec 2026. The full get_plus_status() function is live in the database.
alter table public.nudge_prefs
  add column if not exists task_time boolean not null default true,
  add column if not exists task_lead integer not null default 60 check (task_lead in (0, 10, 30, 60, 120)),
  add column if not exists admin boolean not null default true;
alter table public.plus_status
  add column if not exists tier text not null default 'all' check (tier in ('base', 'all'));
insert into public.app_config (key, value) values ('trial_days', '7'::jsonb)
  on conflict (key) do update set value = excluded.value, updated_at = now();
-- get_plus_status() now also returns: tier ('base' | 'all') and level ('all' | 'base' | 'none').

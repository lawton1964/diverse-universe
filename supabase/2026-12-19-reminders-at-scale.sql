-- Reminders that hold up with thousands of people.
-- Before: every minute the function downloaded everyone's full data, one person at a time.
-- Now: the database works out who needs something this minute and hands over only those people,
-- in batches, with only the few details a reminder needs. Workers can run side by side safely.

-- When each person was last looked at (server only)
create table if not exists public.nudge_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  next_check timestamptz not null default now(),
  claimed_until timestamptz
);
alter table public.nudge_state enable row level security;
revoke all on public.nudge_state from anon, authenticated;

-- A person's local clock. A broken time zone falls back to Melbourne instead of stopping everyone's reminders
create or replace function public.nudge_local(p_tz text) returns timestamp
language plpgsql stable set search_path to '' as $$
begin
  return now() at time zone coalesce(nullif(p_tz, ''), 'Australia/Melbourne');
exception when others then
  return now() at time zone 'Australia/Melbourne';
end; $$;

create or replace function public.nudge_mins(p_t text) returns int
language sql immutable set search_path to '' as $$
  select case when p_t ~ '^\d{2}:\d{2}' then split_part(p_t, ':', 1)::int * 60 + split_part(p_t, ':', 2)::int end;
$$;

create or replace function public.nudge_list(p_data jsonb, p_key text) returns jsonb
language sql immutable set search_path to '' as $$
  select case when jsonb_typeof(p_data -> p_key) = 'array' then p_data -> p_key else '[]'::jsonb end;
$$;

-- Who needs something right now. timed = a task with a time; otherwise a daily reminder may be due
create or replace function public.nudge_due(p_limit int default 150)
returns table (user_id uuid, day date, timed boolean)
language sql stable security definer set search_path to '' as $$
  -- "materialized" makes the database work out each person's clock once, not dozens of times
  with clock as materialized (
    select n.user_id as uid, public.nudge_local(n.tz) as lt from public.nudge_prefs n where n.enabled
  ), base as materialized (
    select p.*, s.data, s.updated_at as state_at, l.lt,
      l.lt::date as d, l.lt::date::text as dt, extract(isodow from l.lt)::int as dow,
      extract(hour from l.lt)::int * 60 + extract(minute from l.lt)::int as mins,
      ns.next_check,
      array(select g.kind from public.nudge_log g where g.user_id = p.user_id and g.day = l.lt::date) as kinds
    from public.nudge_prefs p
    join clock l on l.uid = p.user_id
    left join public.user_state s on s.user_id = p.user_id
    left join public.nudge_state ns on ns.user_id = p.user_id
    where p.enabled
      and (ns.claimed_until is null or ns.claimed_until < now())
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.user_id)
  ), x as materialized (
    select b.*,
      extract(hour from quiet_from)::int * 60 + extract(minute from quiet_from)::int as qf,
      extract(hour from quiet_to)::int * 60 + extract(minute from quiet_to)::int as qt,
      extract(hour from morning_at)::int * 60 + extract(minute from morning_at)::int as m1,
      extract(hour from midday_at)::int * 60 + extract(minute from midday_at)::int as m2,
      extract(hour from evening_at)::int * 60 + extract(minute from evening_at)::int as m3,
      extract(hour from checkin_at)::int * 60 + extract(minute from checkin_at)::int as m4
    from base b
  ), y as materialized (
    select x.user_id, x.d, x.next_check,
      (x.task_time and exists (
        select 1 from jsonb_array_elements(public.nudge_list(x.data, 'priorities')) e,
          lateral (select public.nudge_mins(e ->> 'dueTime') - x.mins as lft) t
        where e ->> 'due' = x.dt and coalesce(e ->> 'text', '') <> ''
          and coalesce(e ->> 'done', '') in ('', 'false', '0')
          and ((t.lft <= x.task_lead and t.lft > x.task_lead - 10) or (t.lft <= least(10, x.task_lead) and t.lft > -10))
          and not ('t:' || left(e ->> 'id', 60) || ':' || (e ->> 'dueTime') = any (x.kinds))
      )) as timed,
      (
        (x.checkin and not 'checkin' = any (x.kinds) and position(x.dow::text in x.checkin_days) > 0
          and x.mins >= x.m4 and x.mins < x.m4 + 120
          and not exists (select 1 from jsonb_array_elements(public.nudge_list(x.data, 'feelingsLogs')) f where f ->> 'date' = x.dt))
        or (
          not (case when x.qf > x.qt then x.mins >= x.qf or x.mins < x.qt else x.mins >= x.qf and x.mins < x.qt end)
          and (
            (x.dow = 7 and x.weekly and not 'weekly' = any (x.kinds) and x.mins >= 1050 and x.mins < 1230)
            or (x.dow = 7 and not x.weekly and x.goals_habits and not 'goals_sun' = any (x.kinds) and x.mins >= x.m3 and x.mins < x.m3 + 180)
            or (x.admin and not 'admin' = any (x.kinds) and x.mins >= 1110 and x.mins < 1260
              and exists (select 1 from jsonb_array_elements(public.nudge_list(x.data, 'priorities')) e
                where e ->> 'due' in ((x.d - 1)::text, x.dt, (x.d + 1)::text) and coalesce(e ->> 'done', '') in ('', 'false', '0')
                  and public.nudge_list(e, 'tags') ?| array['bill', 'appt', 'booking']))
            or ((select count(*) from unnest(x.kinds) k where k in ('morning', 'midday', 'evening', 'comeback')) < 2
              and (
                (x.morning and not 'morning' = any (x.kinds) and x.mins >= x.m1 and x.mins < x.m1 + 180)
                or (x.midday and not 'midday' = any (x.kinds) and x.mins >= x.m2 and x.mins < x.m2 + 180)
                or (x.evening and not 'evening' = any (x.kinds) and x.mins >= x.m3 and x.mins < x.m3 + 180)
                or (x.comeback and x.mins >= 600 and x.mins < 1140 and x.state_at < now() - interval '3 days'
                  and not exists (select 1 from public.nudge_log c where c.user_id = x.user_id and c.kind = 'comeback' and c.sent_at > x.state_at))
              ))
          )
        )
      ) as daily
    from x
  )
  select y.user_id, y.d, y.timed from y
  where y.timed or (y.daily and (y.next_check is null or y.next_check <= now()))
  order by y.timed desc, y.next_check nulls first, y.user_id
  limit p_limit;
$$;

-- Take a batch. Nobody is handed to two workers, and someone with nothing to say is left alone for 10 minutes
create or replace function public.claim_due_nudges(p_limit int default 100)
returns table (user_id uuid, prefs jsonb, data jsonb, state_at timestamptz, kinds text[], subs jsonb, last_comeback timestamptz)
language plpgsql security definer set search_path to '' as $$
begin
  perform pg_advisory_xact_lock(7203181);
  return query
  with due as materialized (select * from public.nudge_due(least(greatest(p_limit, 1), 300))),
  claimed as (
    insert into public.nudge_state as ns (user_id, next_check, claimed_until)
    select d.user_id, case when d.timed then now() else now() + interval '10 minutes' end, now() + interval '55 seconds' from due d
    on conflict on constraint nudge_state_pkey do update set claimed_until = excluded.claimed_until, next_check = greatest(ns.next_check, excluded.next_check)
    returning ns.user_id as uid
  )
  select d.user_id, to_jsonb(p.*),
    jsonb_build_object(
      'priorities', (select coalesce(jsonb_agg(jsonb_build_object('id', e -> 'id', 'text', e -> 'text', 'isPriority', e -> 'isPriority', 'due', e -> 'due', 'dueTime', e -> 'dueTime', 'tags', e -> 'tags') order by o), '[]'::jsonb)
        from jsonb_array_elements(public.nudge_list(s.data, 'priorities')) with ordinality t(e, o) where coalesce(e ->> 'done', '') in ('', 'false', '0')),
      'wins', (select coalesce(jsonb_agg(jsonb_build_object('date', e -> 'date', 'type', e -> 'type', 'minutes', e -> 'minutes')), '[]'::jsonb)
        from jsonb_array_elements(public.nudge_list(s.data, 'wins')) e where e ->> 'date' between (d.day - 6)::text and d.day::text),
      'goals', (select coalesce(jsonb_agg(jsonb_build_object('text', e -> 'text', 'period', e -> 'period', 'periodKey', e -> 'periodKey', 'status', e -> 'status', 'done', e -> 'done')), '[]'::jsonb)
        from jsonb_array_elements(public.nudge_list(s.data, 'goals')) e where e ->> 'period' = 'week' and e ->> 'periodKey' > (d.day - 7)::text),
      'habits', (select coalesce(jsonb_agg(jsonb_build_object('text', e -> 'text', 'paused', e -> 'paused', 'log', jsonb_build_object(d.day::text, e -> 'log' -> d.day::text))), '[]'::jsonb)
        from jsonb_array_elements(public.nudge_list(s.data, 'habits')) e),
      'feelingsLogs', (select coalesce(jsonb_agg(jsonb_build_object('date', e -> 'date')), '[]'::jsonb)
        from jsonb_array_elements(public.nudge_list(s.data, 'feelingsLogs')) e where e ->> 'date' = d.day::text)
    ),
    s.updated_at,
    array(select g.kind from public.nudge_log g where g.user_id = d.user_id and g.day = d.day),
    (select jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth, 'fail_count', ps.fail_count)) from public.push_subscriptions ps where ps.user_id = d.user_id),
    (select max(c.sent_at) from public.nudge_log c where c.user_id = d.user_id and c.kind = 'comeback')
  from due d
  join claimed on claimed.uid = d.user_id
  join public.nudge_prefs p on p.user_id = d.user_id
  left join public.user_state s on s.user_id = d.user_id;
end; $$;

-- Timers, breaks and snoozes that are due: taken off the list as they are handed over
create or replace function public.claim_nudge_queue(p_limit int default 100)
returns table (user_id uuid, kind text, title text, body text, url text, subs jsonb)
language sql security definer set search_path to '' as $$
  with gone as (
    delete from public.nudge_queue q where q.id in (
      select n.id from public.nudge_queue n where n.send_at <= now() order by n.send_at limit least(greatest(p_limit, 1), 300) for update skip locked)
    returning q.*
  )
  select g.user_id, g.kind, g.title, g.body, g.url,
    (select jsonb_agg(jsonb_build_object('endpoint', ps.endpoint, 'p256dh', ps.p256dh, 'auth', ps.auth, 'fail_count', ps.fail_count)) from public.push_subscriptions ps where ps.user_id = g.user_id)
  from gone g join public.nudge_prefs p on p.user_id = g.user_id
  where p.enabled and (p.timer or g.kind = 'snooze') and g.send_at > now() - interval '15 minutes'
    and exists (select 1 from public.push_subscriptions ps where ps.user_id = g.user_id);
$$;

-- New reminder settings count straight away
create or replace function public.nudge_prefs_changed() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  delete from public.nudge_state where user_id = new.user_id;
  return new;
end; $$;
drop trigger if exists nudge_prefs_changed on public.nudge_prefs;
create trigger nudge_prefs_changed after update on public.nudge_prefs for each row execute function public.nudge_prefs_changed();

-- Runs every minute. Calls the function only when someone is due, with more workers when it's busy
create or replace function public.run_nudges() returns int
language plpgsql security definer set search_path to '' as $$
declare due int; queued int; workers int;
begin
  select count(*) into due from public.nudge_due(600);
  select count(*) into queued from (select 1 from public.nudge_queue where send_at <= now() limit 600) q;
  if due + queued = 0 then return 0; end if;
  workers := least(6, ceil(greatest(due, queued) / 100.0)::int);
  for i in 1..workers loop
    perform net.http_post(
      url := 'https://rhozzzyfucjcswpienpb.supabase.co/functions/v1/nudges',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'du_cron_key')),
      body := '{"mode":"cron"}'::jsonb,
      timeout_milliseconds := 60000);
  end loop;
  return workers;
end; $$;

revoke all on function public.nudge_local(text), public.nudge_mins(text), public.nudge_list(jsonb, text), public.nudge_due(int), public.claim_due_nudges(int), public.claim_nudge_queue(int), public.nudge_prefs_changed(), public.run_nudges() from public, anon, authenticated;
grant execute on function public.claim_due_nudges(int), public.claim_nudge_queue(int) to service_role;

-- Switch the every-minute job over (run after the new nudges function is deployed)
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'du-nudges-every-minute'), command := 'select public.run_nudges();');

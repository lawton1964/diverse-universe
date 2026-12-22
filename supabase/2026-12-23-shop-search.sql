-- Shop search for Errand run. Run before deploying the places function. It only adds things.
-- Counts lookups so the app always stops before Google's free monthly amount runs out.
create table if not exists public.place_lookups (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  n integer not null default 0,
  primary key (day, user_id)
);
-- Kept apart from people, so deleting an account never frees up the month's count
create table if not exists public.place_lookup_months (month date primary key, n integer not null default 0);
alter table public.place_lookups enable row level security;
alter table public.place_lookup_months enable row level security;
revoke all on public.place_lookups, public.place_lookup_months from anon, authenticated;

-- Takes p_n lookups, or none at all. Months follow Google's clock (Pacific time)
create or replace function public.take_place_lookups(p_user uuid, p_n integer) returns text
language plpgsql security definer set search_path to '' as $$
declare v_month date := date_trunc('month', now() at time zone 'America/Los_Angeles')::date; v_day date := (now() at time zone 'Australia/Melbourne')::date; v_total integer; v_mine integer;
begin
  if p_n < 1 or p_n > 20 then return 'bad'; end if;
  insert into public.place_lookup_months (month) values (v_month) on conflict do nothing;
  select n into v_total from public.place_lookup_months where month = v_month for update;
  if v_total + p_n > 4500 then return 'month'; end if;
  insert into public.place_lookups (day, user_id) values (v_day, p_user) on conflict do nothing;
  select n into v_mine from public.place_lookups where day = v_day and user_id = p_user for update;
  if v_mine + p_n > 60 then return 'day'; end if;
  update public.place_lookup_months set n = n + p_n where month = v_month;
  update public.place_lookups set n = n + p_n where day = v_day and user_id = p_user;
  delete from public.place_lookups where day < v_day - 40;
  return 'ok';
end $$;
revoke all on function public.take_place_lookups(uuid, integer) from public, anon, authenticated;
grant execute on function public.take_place_lookups(uuid, integer) to service_role;

-- Who can use it while it's being tried out: a list of account ids. Set to "all" to open it to everyone
insert into public.app_config (key, value) values ('errand_users', '[]'::jsonb) on conflict (key) do nothing;

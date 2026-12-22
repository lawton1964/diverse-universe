-- Message alerts for shared lists. Run this BEFORE putting the lists function and the app live. It only adds things.

-- What you want to hear about from the people you share with. share_msgs empty means not chosen yet
alter table public.nudge_prefs
  add column if not exists share_msgs boolean,
  add column if not exists share_changes boolean not null default false,
  add column if not exists share_show boolean not null default false;

-- Phones and computers of the people something is shared with. Only the lists function touches these
create table if not exists public.list_guest_push (
  endpoint text not null,
  owner uuid not null references auth.users(id) on delete cascade,
  guest_email text not null,
  p256dh text not null,
  auth text not null,
  tz text not null default 'Australia/Melbourne',
  show boolean not null default false,
  changes boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (endpoint, owner, guest_email)
);
create index if not exists list_guest_push_who on public.list_guest_push (owner, guest_email);

-- For people without notifications: at most one email an hour, and their choice to stop them
create table if not exists public.list_guest_alerts (
  owner uuid not null references auth.users(id) on delete cascade,
  guest_email text not null,
  mail boolean not null default true,
  last_mail timestamptz,
  primary key (owner, guest_email)
);

alter table public.list_guest_push enable row level security;
alter table public.list_guest_alerts enable row level security;
revoke all on public.list_guest_push, public.list_guest_alerts from anon, authenticated;

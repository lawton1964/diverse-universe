-- Shared projects: a shared thing is now a list or a project, and a person's device is remembered
-- by who shared (owner) and which email was checked, so one code opens everything that owner shares with them.
-- Safe to run more than once. Only adds columns.
alter table public.shared_lists add column if not exists kind text not null default 'list';
alter table public.shared_lists add column if not exists emoji text not null default '';
alter table public.list_guest_devices add column if not exists owner uuid;
alter table public.list_guest_devices add column if not exists guest_email text;
create index if not exists shared_lists_owner_guest on public.shared_lists (owner, guest_email) where revoked = false;
update public.list_guest_devices d set owner = l.owner, guest_email = l.guest_email
  from public.shared_lists l where l.token = d.list_token and l.guest_email <> '' and d.guest_email is null;

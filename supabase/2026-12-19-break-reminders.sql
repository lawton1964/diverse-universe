-- Let the app schedule a friendly break reminder part-way through a long focus block.
-- Only change from the live version: 'break' joins 'timer' and 'dive' as an allowed kind.
create or replace function public.schedule_nudge(p_kind text, p_send_at timestamptz, p_title text, p_body text, p_url text default ''::text)
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '28000'; end if;
  if p_kind not in ('timer', 'dive', 'break') then raise exception 'bad kind'; end if;
  if p_send_at < now() - interval '1 minute' or p_send_at > now() + interval '4 hours' then raise exception 'bad time'; end if;
  insert into public.nudge_queue (user_id, kind, send_at, title, body, url)
  values (auth.uid(), p_kind, p_send_at, left(p_title, 80), left(p_body, 200), left(coalesce(p_url, ''), 100))
  on conflict (user_id, kind) do update set send_at = excluded.send_at, title = excluded.title, body = excluded.body, url = excluded.url, created_at = now();
end; $function$;

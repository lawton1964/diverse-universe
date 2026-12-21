-- Simple totals only: no names, emails or list contents. Read-only, run it in the Supabase SQL editor.
-- People trying the app without an account are not counted, because nothing leaves their device.
select
  count(*) as sign_ups,
  count(*) filter (where u.created_at >= now() - interval '7 days') as sign_ups_last_7_days,
  count(*) filter (where s.data->'tour'->>'first' = 'done') as first_wins_in_welcome,
  count(*) filter (where jsonb_typeof(s.data->'wins') = 'array' and jsonb_array_length(s.data->'wins') > 0) as people_with_a_win,
  count(*) filter (where u.created_at <= now() - interval '7 days') as joined_7_or_more_days_ago,
  count(*) filter (where u.created_at <= now() - interval '7 days' and s.updated_at >= u.created_at + interval '7 days') as of_those_back_on_day_7_or_later
from auth.users u
left join public.user_state s on s.user_id = u.id;

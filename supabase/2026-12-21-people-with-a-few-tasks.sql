-- Someone who only has a few tasks is a shared_lists row of kind 'person'. pid is the short name tasks point to.
-- Safe to run more than once. Only adds a column.
alter table public.shared_lists add column if not exists pid text not null default '';

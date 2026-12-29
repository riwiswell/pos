-- Keep the published Spirituality form aligned with the existing database schema.
-- prophecy is TEXT in the established schema; do not cast or overwrite existing values.
alter table public.spiritual_entries
  add column if not exists answered_note text,
  add column if not exists prophecy text;

-- PostgREST may retain a stale schema cache after a column is added manually.
notify pgrst, 'reload schema';

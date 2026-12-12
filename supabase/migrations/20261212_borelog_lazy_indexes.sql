-- BoreLog lazy-load indexes. Safe to rerun (IF NOT EXISTS, no data changes).
-- Paste into the Supabase SQL editor and Run. Small tables (65k samples), so each index builds in seconds.
--
-- Why: BoreLog now pages with "ORDER BY id ... id > last LIMIT 1000" and loads samples
-- one boring or one project at a time ("WHERE boring_id = x AND deleted_at IS NULL").
-- The older indexes were ordered by (boring_id, sample_no) / (project_id) only, so the
-- id-ordered keyset pages had to sort; these indexes serve the filter and the order.

-- samples for one boring (open a boring / log / PSD report / map push)
create index if not exists borelog_samples_boring_id_live_idx
  on public.borelog_samples (boring_id, id) where deleted_at is null;

-- samples for one project (project counts, archive, 3D site)
create index if not exists borelog_samples_project_id_live_idx
  on public.borelog_samples (project_id, id) where deleted_at is null;

-- keyset paging of the boring list: ORDER BY id with deleted_at IS NULL
create index if not exists borelog_borings_id_live_idx
  on public.borelog_borings (id) where deleted_at is null;
create index if not exists borelog_projects_id_live_idx
  on public.borelog_projects (id) where deleted_at is null;

-- borings of one project
create index if not exists borelog_borings_project_id_id_live_idx
  on public.borelog_borings (project_id, id) where deleted_at is null;

-- the "what was deleted" lookups the pull makes (small, mostly empty)
create index if not exists borelog_borings_deleted_idx
  on public.borelog_borings (id) where deleted_at is not null;
create index if not exists borelog_projects_deleted_idx
  on public.borelog_projects (id) where deleted_at is not null;
create index if not exists borelog_samples_deleted_idx
  on public.borelog_samples (id) where deleted_at is not null;

-- changed-since lookups (for a future server-side "updated_at > last sync" pull)
create index if not exists borelog_borings_updated_at_idx
  on public.borelog_borings (updated_at);
create index if not exists borelog_samples_updated_at_idx
  on public.borelog_samples (updated_at);
create index if not exists borelog_projects_updated_at_idx
  on public.borelog_projects (updated_at);

analyze public.borelog_samples;
analyze public.borelog_borings;
analyze public.borelog_projects;

-- Check: each of these should list the new indexes.
-- select indexname from pg_indexes where tablename like 'borelog_%' order by 1;

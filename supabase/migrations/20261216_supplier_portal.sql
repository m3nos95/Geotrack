-- Supplier portal: one company, four sections (profile, mixes, breaks, tickets).
-- Safe to run more than once. Every block checks that its table exists first,
-- so it also runs clean on a fresh database.
--
-- Company model
--   * supplier_profiles.company_id groups plants. Each plant row defaults to
--     its own plant_key, so nothing widens until an admin puts two plants in
--     the same company.
--   * mix_designs, concrete_sets and concrete_tickets get company_id, always
--     derived from owner_id (the plant key / supplier app user id). owner_id
--     stays the plant; submitted_by / created_by stay who did it.
--   * st_supplier_company_id() and st_supplier_plant_keys() are looked up once
--     per query through (SELECT ...) wrappers, never once per row.
--
-- Visibility for role = 'supplier'
--   * mix_designs: read every mix of their company; insert/edit/delete only
--     their own plant's non-approved mixes (unchanged rule).
--   * supplier_profiles: read their company's plant rows; edit only their own
--     plant row; company_id and plant_key cannot be changed by a supplier.
--   * concrete_sets / concrete_cylinders: no direct table access. Read through
--     concrete_sets_supplier / concrete_cylinders_supplier, which drop staff
--     columns (remarks, sampled_by, tech_no, created_by, updated_by, materials,
--     tech_break) and only show break values once the set report is approved.
--   * concrete_tickets: read through concrete_tickets_supplier by company
--     (internal_note, read_raw, rules_snapshot stay hidden as before).
--   * Every other public table: a RESTRICTIVE policy shuts the supplier role out.

-- ── Helper lookups ────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.st_supplier_company_id()
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_role text;
  v_uid text;
  v_company text;
BEGIN
  IF to_regclass('public.st_user_profiles') IS NULL THEN RETURN NULL; END IF;
  SELECT role, app_user_id INTO v_role, v_uid
  FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1;
  IF v_role IS DISTINCT FROM 'supplier' OR COALESCE(btrim(v_uid), '') = '' THEN
    RETURN NULL;
  END IF;
  IF to_regclass('public.supplier_profiles') IS NOT NULL THEN
    EXECUTE 'SELECT NULLIF(btrim(company_id), '''') FROM public.supplier_profiles WHERE plant_key = $1'
      INTO v_company USING v_uid;
  END IF;
  RETURN COALESCE(v_company, v_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.st_supplier_plant_keys()
RETURNS TEXT[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_company text := public.st_supplier_company_id();
  v_uid text := public.st_app_user_id();
  v_keys text[];
BEGIN
  IF v_company IS NULL THEN RETURN ARRAY[]::text[]; END IF;
  IF to_regclass('public.supplier_profiles') IS NOT NULL THEN
    EXECUTE 'SELECT array_agg(plant_key) FROM public.supplier_profiles WHERE company_id = $1'
      INTO v_keys USING v_company;
  END IF;
  v_keys := COALESCE(v_keys, ARRAY[]::text[]);
  IF v_uid IS NOT NULL AND NOT (v_uid = ANY (v_keys)) THEN v_keys := v_keys || v_uid; END IF;
  RETURN v_keys;
END;
$$;

-- Company for a plant key: the profile's company_id, else the plant key itself.
CREATE OR REPLACE FUNCTION public.supplier_company_for_plant(p_plant text)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v text;
BEGIN
  IF COALESCE(btrim(p_plant), '') = '' THEN RETURN ''; END IF;
  IF to_regclass('public.supplier_profiles') IS NOT NULL THEN
    EXECUTE 'SELECT NULLIF(btrim(company_id), '''') FROM public.supplier_profiles WHERE plant_key = $1'
      INTO v USING btrim(p_plant);
  END IF;
  RETURN COALESCE(v, btrim(p_plant));
END;
$$;

REVOKE ALL ON FUNCTION public.st_supplier_company_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.st_supplier_plant_keys() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.supplier_company_for_plant(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.st_supplier_company_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_supplier_plant_keys() TO authenticated;

-- Keeps company_id in step with owner_id on the three concrete tables.
CREATE OR REPLACE FUNCTION public.supplier_company_stamp()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_mix text;
BEGIN
  IF TG_TABLE_NAME = 'concrete_sets' AND COALESCE(btrim(NEW.owner_id), '') = ''
     AND to_regclass('public.mix_designs') IS NOT NULL THEN
    v_mix := NULLIF(NEW.materials #>> '{_labtrak,mixDesignId}', '');
    IF v_mix IS NOT NULL THEN
      EXECUTE 'SELECT owner_id FROM public.mix_designs WHERE id = $1 AND owner_id <> '''''
        INTO NEW.owner_id USING v_mix;
      NEW.owner_id := COALESCE(NEW.owner_id, '');
    END IF;
  END IF;
  NEW.company_id := public.supplier_company_for_plant(NEW.owner_id);
  RETURN NEW;
END;
$$;

-- ── supplier_profiles.company_id ──────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.supplier_profiles') IS NULL THEN RETURN; END IF;
  ALTER TABLE public.supplier_profiles ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT '';
  UPDATE public.supplier_profiles SET company_id = plant_key WHERE COALESCE(btrim(company_id), '') = '';
  CREATE INDEX IF NOT EXISTS idx_supplier_profiles_company ON public.supplier_profiles (company_id);
END $$;

CREATE OR REPLACE FUNCTION public.supplier_profiles_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF public.st_current_role() = 'supplier' THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.company_id := OLD.company_id;
      NEW.plant_key := OLD.plant_key;
    ELSE
      NEW.company_id := NEW.plant_key;
    END IF;
  END IF;
  IF COALESCE(btrim(NEW.company_id), '') = '' THEN NEW.company_id := NEW.plant_key; END IF;
  RETURN NEW;
END;
$$;

-- When an admin moves a plant into a company, restamp that plant's rows.
CREATE OR REPLACE FUNCTION public.supplier_profiles_restamp()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  t text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN RETURN NEW; END IF;
  FOREACH t IN ARRAY ARRAY['mix_designs', 'concrete_sets', 'concrete_tickets'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('UPDATE public.%I SET company_id = $1 WHERE owner_id = $2 AND company_id IS DISTINCT FROM $1', t)
        USING NEW.company_id, NEW.plant_key;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.supplier_profiles') IS NULL THEN RETURN; END IF;
  DROP TRIGGER IF EXISTS trg_supplier_profiles_guard ON public.supplier_profiles;
  CREATE TRIGGER trg_supplier_profiles_guard BEFORE INSERT OR UPDATE ON public.supplier_profiles
    FOR EACH ROW EXECUTE FUNCTION public.supplier_profiles_guard();
  DROP TRIGGER IF EXISTS trg_supplier_profiles_restamp ON public.supplier_profiles;
  CREATE TRIGGER trg_supplier_profiles_restamp AFTER INSERT OR UPDATE OF company_id ON public.supplier_profiles
    FOR EACH ROW EXECUTE FUNCTION public.supplier_profiles_restamp();

  DROP POLICY IF EXISTS "supplier_profiles_supplier_read" ON public.supplier_profiles;
  CREATE POLICY "supplier_profiles_supplier_read" ON public.supplier_profiles
    FOR SELECT TO authenticated
    USING ((SELECT public.st_current_role()) = 'supplier'
      AND company_id = (SELECT public.st_supplier_company_id()));
  DROP POLICY IF EXISTS "supplier_profiles_supplier_insert" ON public.supplier_profiles;
  CREATE POLICY "supplier_profiles_supplier_insert" ON public.supplier_profiles
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.st_current_role()) = 'supplier'
      AND plant_key = (SELECT public.st_app_user_id()));
  DROP POLICY IF EXISTS "supplier_profiles_supplier_update" ON public.supplier_profiles;
  CREATE POLICY "supplier_profiles_supplier_update" ON public.supplier_profiles
    FOR UPDATE TO authenticated
    USING ((SELECT public.st_current_role()) = 'supplier'
      AND plant_key = (SELECT public.st_app_user_id()))
    WITH CHECK ((SELECT public.st_current_role()) = 'supplier'
      AND plant_key = (SELECT public.st_app_user_id()));
  DROP POLICY IF EXISTS "supplier_profiles_mix_reader" ON public.supplier_profiles;
  CREATE POLICY "supplier_profiles_mix_reader" ON public.supplier_profiles
    FOR SELECT TO authenticated
    USING ((SELECT public.st_current_role()) IS NOT NULL
      AND (SELECT public.st_current_role()) <> 'supplier');
  -- Admins set company_id to group plants.
  DROP POLICY IF EXISTS "supplier_profiles_admin_update" ON public.supplier_profiles;
  CREATE POLICY "supplier_profiles_admin_update" ON public.supplier_profiles
    FOR UPDATE TO authenticated
    USING ((SELECT public.st_current_role()) IN ('admin', 'section_admin'))
    WITH CHECK ((SELECT public.st_current_role()) IN ('admin', 'section_admin'));
END $$;

-- ── company_id on mixes, sets, tickets + backfill ─────────────────────────
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mix_designs', 'concrete_sets', 'concrete_tickets'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS owner_id TEXT NOT NULL DEFAULT ''''', t);
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT ''''', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (company_id)', 'idx_' || t || '_company', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_company ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_company BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.supplier_company_stamp()', t, t);
  END LOOP;

  -- Unambiguous links only.
  IF to_regclass('public.concrete_sets') IS NOT NULL AND to_regclass('public.mix_designs') IS NOT NULL THEN
    -- 1) set -> its mix design's plant
    UPDATE public.concrete_sets AS s SET owner_id = md.owner_id
    FROM public.mix_designs AS md
    WHERE COALESCE(btrim(s.owner_id), '') = '' AND COALESCE(btrim(md.owner_id), '') <> ''
      AND md.id = NULLIF(s.materials #>> '{_labtrak,mixDesignId}', '');
  END IF;
  IF to_regclass('public.concrete_sets') IS NOT NULL AND to_regclass('public.concrete_tickets') IS NOT NULL THEN
    -- 2) set -> the plant of the ticket(s) linked to it, when they all agree
    UPDATE public.concrete_sets AS s SET owner_id = x.owner_id
    FROM (
      SELECT set_id, min(owner_id) AS owner_id
      FROM public.concrete_tickets
      WHERE set_id IS NOT NULL AND COALESCE(btrim(owner_id), '') <> '' AND status <> 'void'
      GROUP BY set_id HAVING count(DISTINCT owner_id) = 1
    ) AS x
    WHERE COALESCE(btrim(s.owner_id), '') = '' AND s.id = x.set_id::text;
  END IF;
  IF to_regclass('public.concrete_tickets') IS NOT NULL AND to_regclass('public.mix_designs') IS NOT NULL THEN
    -- 3) ticket -> its mix design's plant
    UPDATE public.concrete_tickets AS t SET owner_id = md.owner_id
    FROM public.mix_designs AS md
    WHERE COALESCE(btrim(t.owner_id), '') = '' AND COALESCE(btrim(md.owner_id), '') <> ''
      AND md.id = t.mix_design_id::text;
  END IF;
  -- Stamp company_id from owner_id everywhere (the trigger does it on update).
  FOREACH t IN ARRAY ARRAY['mix_designs', 'concrete_sets', 'concrete_tickets'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('UPDATE public.%I SET company_id = public.supplier_company_for_plant(owner_id) WHERE company_id IS DISTINCT FROM public.supplier_company_for_plant(owner_id)', t);
  END LOOP;
END $$;

-- Rows that still have no plant. Staff-only (security_invoker keeps base-table RLS).
DROP VIEW IF EXISTS public.supplier_link_review;
DO $$
DECLARE
  parts text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    parts := array_append(parts, $q$SELECT 'concrete_sets'::text AS table_name, s.id::text AS row_id,
      COALESCE(NULLIF(s.test_no, ''), s.id)::text AS label, s.supplier AS supplier_text, s.plant AS plant_text,
      s.cast_date::text AS row_date,
      CASE WHEN EXISTS (SELECT 1 FROM public.concrete_tickets t WHERE t.set_id::text = s.id AND t.status <> 'void' AND t.owner_id <> '' GROUP BY t.set_id HAVING count(DISTINCT t.owner_id) > 1)
        THEN 'linked tickets point at more than one plant'
        ELSE 'no mix design or ticket link to a plant' END AS reason,
      (SELECT string_agg(p.plant_key, ', ') FROM public.supplier_profiles p
        WHERE s.supplier <> '' AND lower(btrim(p.company_name)) = lower(btrim(s.supplier))) AS name_matches
      FROM public.concrete_sets s WHERE COALESCE(btrim(s.owner_id), '') = ''$q$);
  END IF;
  IF to_regclass('public.mix_designs') IS NOT NULL THEN
    parts := array_append(parts, $q$SELECT 'mix_designs', m.id::text, m.name, m.supplier, m.plant, m.created_at::date::text,
      'mix has no owning plant (entered by staff)',
      (SELECT string_agg(p.plant_key, ', ') FROM public.supplier_profiles p
        WHERE m.supplier <> '' AND lower(btrim(p.company_name)) = lower(btrim(m.supplier)))
      FROM public.mix_designs m WHERE COALESCE(btrim(m.owner_id), '') = ''$q$);
  END IF;
  IF to_regclass('public.concrete_tickets') IS NOT NULL THEN
    parts := array_append(parts, $q$SELECT 'concrete_tickets', t.id::text, t.ticket_no, t.supplier_name, t.plant, t.ticket_date::text,
      'ticket has no owning plant and no plant-owned mix',
      (SELECT string_agg(p.plant_key, ', ') FROM public.supplier_profiles p
        WHERE t.supplier_name <> '' AND lower(btrim(p.company_name)) = lower(btrim(t.supplier_name)))
      FROM public.concrete_tickets t WHERE COALESCE(btrim(t.owner_id), '') = ''$q$);
  END IF;
  IF array_length(parts, 1) IS NULL OR to_regclass('public.supplier_profiles') IS NULL THEN RETURN; END IF;
  EXECUTE 'CREATE VIEW public.supplier_link_review WITH (security_invoker = true) AS ' || array_to_string(parts, ' UNION ALL ');
  EXECUTE 'REVOKE ALL ON public.supplier_link_review FROM anon, PUBLIC';
  EXECUTE 'GRANT SELECT ON public.supplier_link_review TO authenticated';
END $$;

-- ── mix_designs policies: read by company, write by own plant ─────────────
DO $$
BEGIN
  IF to_regclass('public.mix_designs') IS NULL THEN RETURN; END IF;
  DROP POLICY IF EXISTS "mix_designs_supplier_read" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_read" ON public.mix_designs
    FOR SELECT TO authenticated
    USING ((SELECT public.st_current_role()) = 'supplier'
      AND company_id <> ''
      AND company_id = (SELECT public.st_supplier_company_id()));
  DROP POLICY IF EXISTS "mix_designs_supplier_insert" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_insert" ON public.mix_designs
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.st_current_role()) = 'supplier'
      AND status = 'pending'
      AND owner_id = (SELECT public.st_app_user_id()));
  DROP POLICY IF EXISTS "mix_designs_supplier_update" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_update" ON public.mix_designs
    FOR UPDATE TO authenticated
    USING ((SELECT public.st_current_role()) = 'supplier' AND status <> 'approved'
      AND owner_id = (SELECT public.st_app_user_id()))
    WITH CHECK ((SELECT public.st_current_role()) = 'supplier' AND status <> 'approved'
      AND owner_id = (SELECT public.st_app_user_id()));
  DROP POLICY IF EXISTS "mix_designs_supplier_delete" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_delete" ON public.mix_designs
    FOR DELETE TO authenticated
    USING ((SELECT public.st_current_role()) = 'supplier' AND status <> 'approved'
      AND owner_id = (SELECT public.st_app_user_id()));
END $$;

-- ── Sets and cylinders: suppliers read only through released views ────────
DO $$
BEGIN
  IF to_regclass('public.concrete_sets') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_sets supplier read" ON public.concrete_sets;
  END IF;
  IF to_regclass('public.concrete_cylinders') IS NOT NULL THEN
    DROP POLICY IF EXISTS "concrete_cylinders supplier read" ON public.concrete_cylinders;
  END IF;
END $$;

DROP VIEW IF EXISTS public.concrete_cylinders_supplier;
DROP VIEW IF EXISTS public.concrete_sets_supplier;
DO $$
BEGIN
  IF to_regclass('public.concrete_sets') IS NULL OR to_regclass('public.concrete_cylinders') IS NULL THEN RETURN; END IF;
  -- Released = the set's lab report is approved (materials._labtrak.approval.status = 'approved').
  EXECUTE $v$
    CREATE VIEW public.concrete_sets_supplier WITH (security_invoker = false) AS
    SELECT s.id, s.test_no, s.contract, s.fa_project, s.contractor, s.supplier, s.mix_design,
      s.pour_location, s.cast_date, s.cast_time, s.truck_no, s.ticket_no, s.concrete_class,
      s.plant, s.slump, s.air, s.unit_weight, s.conc_temp, s.amb_temp, s.cyl_diam, s.required_fc,
      s.owner_id, s.company_id,
      NULLIF(s.materials #>> '{_labtrak,mixDesignId}', '') AS mix_design_id,
      COALESCE(s.materials #>> '{_labtrak,approval,status}', '') AS report_status,
      CASE WHEN s.materials #>> '{_labtrak,approval,status}' = 'approved'
        THEN NULLIF(s.materials #>> '{_labtrak,approval,approved_at}', '') END AS released_at,
      (s.materials #>> '{_labtrak,approval,status}' = 'approved') AS released,
      (SELECT count(*) FROM public.concrete_cylinders c WHERE c.set_id = s.id)::int AS cylinders_total,
      (SELECT max(c.break_age) FROM public.concrete_cylinders c WHERE c.set_id = s.id) AS final_age
    FROM public.concrete_sets s
    WHERE (SELECT public.st_current_role()) = 'supplier'
      AND s.company_id <> ''
      AND s.company_id = (SELECT public.st_supplier_company_id())
      AND COALESCE(s.materials #>> '{_labtrak,archived}', 'false') <> 'true'
  $v$;
  EXECUTE $v$
    CREATE VIEW public.concrete_cylinders_supplier WITH (security_invoker = false) AS
    SELECT c.id, c.set_id, c.break_age, c.due_date, c.broken_date, c.status,
      c.strength_psi, c.mpa, c.actual_diam, c.area_sqin, c.load_lbs, c.fracture
    FROM public.concrete_cylinders c
    JOIN public.concrete_sets s ON s.id = c.set_id
    WHERE (SELECT public.st_current_role()) = 'supplier'
      AND s.company_id <> ''
      AND s.company_id = (SELECT public.st_supplier_company_id())
      AND s.materials #>> '{_labtrak,approval,status}' = 'approved'
      AND c.status = 'broken'
      AND c.strength_psi IS NOT NULL
  $v$;
  REVOKE ALL ON public.concrete_sets_supplier FROM anon, PUBLIC;
  REVOKE ALL ON public.concrete_cylinders_supplier FROM anon, PUBLIC;
  GRANT SELECT ON public.concrete_sets_supplier TO authenticated;
  GRANT SELECT ON public.concrete_cylinders_supplier TO authenticated;
END $$;

-- ── Tickets: supplier views by company ────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.concrete_tickets') IS NULL OR to_regclass('public.concrete_ticket_events') IS NULL THEN RETURN; END IF;
  DROP VIEW IF EXISTS public.concrete_ticket_events_supplier;
  DROP VIEW IF EXISTS public.concrete_tickets_supplier;
  EXECUTE $v$
    CREATE VIEW public.concrete_tickets_supplier WITH (security_invoker = false) AS
    SELECT
      id, qr_token, version, owner_id, supplier_name, plant,
      ticket_no, ticket_date, batch_at, truck_no, driver_name, load_no,
      quantity_cy, job_text, delivery_location_text, mix_name_raw, concrete_class_raw,
      slump_ordered_in, revolutions, mix_design_id, mix_snapshot, batch_weights,
      water_batched_gal, water_withheld_gal, source, source_file_path, source_file_sha256,
      supplier_verified, status, flags, contract, fa_project, pour_id,
      arrival_at, discharge_start_at, discharge_end_at, water_added_gal,
      slump_in, air_pct, conc_temp_f, amb_temp_f, unit_weight_pcf, gps_coordinates,
      received_by, received_at, decision_reason_code, decision_note,
      decided_by, decided_at, accepted_qty_cy, set_id,
      created_by, updated_by, created_at, updated_at, client_created_at, company_id
    FROM public.concrete_tickets
    WHERE (SELECT public.st_current_role()) = 'supplier'
      AND company_id <> ''
      AND company_id = (SELECT public.st_supplier_company_id())
  $v$;
  EXECUTE $v$
    CREATE VIEW public.concrete_ticket_events_supplier WITH (security_invoker = false) AS
    SELECT e.id, e.ticket_id, e.at, e.device_at, e.actor_id, e.actor_role,
           e.event_type, e.from_status, e.to_status, e.detail, e.client_op_id
    FROM public.concrete_ticket_events e
    JOIN public.concrete_tickets t ON t.id = e.ticket_id
    WHERE (SELECT public.st_current_role()) = 'supplier'
      AND t.company_id <> ''
      AND t.company_id = (SELECT public.st_supplier_company_id())
  $v$;
  REVOKE ALL ON public.concrete_tickets_supplier FROM anon, PUBLIC;
  REVOKE ALL ON public.concrete_ticket_events_supplier FROM anon, PUBLIC;
  GRANT SELECT ON public.concrete_tickets_supplier TO authenticated;
  GRANT SELECT ON public.concrete_ticket_events_supplier TO authenticated;
END $$;

-- Ticket photos: a supplier reads files of any plant in their company.
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN RETURN; END IF;
  EXECUTE 'DROP POLICY IF EXISTS concrete_tickets_storage_supplier_select ON storage.objects';
  EXECUTE $p$
    CREATE POLICY concrete_tickets_storage_supplier_select ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'concrete-tickets'
        AND (SELECT public.st_current_role()) = 'supplier'
        AND split_part(name, '/', 1) IN (SELECT unnest(public.st_supplier_plant_keys()))
      )
  $p$;
END $$;

-- ── Shut the supplier role out of everything else ─────────────────────────
-- Allowed: mix_designs and supplier_profiles (company-scoped above) and
-- st_user_profiles (own row, needed to sign in). Concrete sets, cylinders and
-- tickets are read through the views above, which do not need table access.
DO $$
DECLARE
  t record;
  allowed text[] := ARRAY['mix_designs', 'supplier_profiles', 'st_user_profiles'];
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    IF t.relname = ANY (allowed) THEN CONTINUE; END IF;
    EXECUTE format('DROP POLICY IF EXISTS "supplier role excluded" ON public.%I', t.relname);
    EXECUTE format(
      'CREATE POLICY "supplier role excluded" ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
      'USING ((SELECT public.st_current_role()) IS DISTINCT FROM ''supplier'') '
      'WITH CHECK ((SELECT public.st_current_role()) IS DISTINCT FROM ''supplier'')',
      t.relname
    );
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

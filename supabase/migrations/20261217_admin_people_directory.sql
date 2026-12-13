-- Admin people directory: one row per auth user with login email and profile info.
-- Admin only. Safe to run more than once, and safe on a bare database
-- (it only creates a function; tables it reads are looked up when it is called).
--
-- Who may call it: st_current_role() = 'admin'. section_admin is NOT included,
-- because the Users / User management screen, invites and login provisioning are
-- admin-only in the app (role === 'admin'). Everyone else gets an error.
-- Login emails live in auth.users, which the app cannot read, so this
-- SECURITY DEFINER function is the only way they leave the database.

CREATE OR REPLACE FUNCTION public.st_admin_people()
RETURNS TABLE (
  auth_user_id          uuid,
  app_user_id           text,
  display_name          text,
  role                  text,
  active                boolean,
  can_approve_reports   boolean,
  email                 text,
  created_at            timestamptz,
  last_sign_in_at       timestamptz,
  supplier_plant_key    text,
  supplier_company_id   text,
  supplier_company_name text,
  supplier_contact_name text,
  supplier_contact_email text,
  supplier_phone        text,
  supplier_address      text,
  pm_project_count      integer,
  r18_title             text,
  r18_section           text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_sup_company text := 'NULL::text';
  v_pm  text := 'NULL::integer';
  v_r18_title text := 'NULL::text';
  v_r18_section text := 'NULL::text';
  v_sup_join text := '';
  v_r18_join text := '';
  v_sup_cols text := 'NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text';
BEGIN
  IF (SELECT public.st_current_role()) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;

  -- Supplier company info (supplier_profiles.company_id exists after 20261216).
  IF to_regclass('public.supplier_profiles') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'supplier_profiles' AND column_name = 'company_id') THEN
      v_sup_company := 'sp.company_id';
    ELSE
      v_sup_company := 'sp.plant_key';
    END IF;
    v_sup_join := ' LEFT JOIN public.supplier_profiles sp ON p.role = ''supplier'' AND sp.plant_key = p.app_user_id';
    v_sup_cols := 'sp.plant_key, ' || v_sup_company || ', sp.company_name, sp.contact_name, sp.email, sp.phone, sp.address';
  END IF;

  -- Project managers: projects whose project_manager is their app id or display name.
  IF to_regclass('public.projects') IS NOT NULL AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'project_manager') THEN
    v_pm := 'CASE WHEN p.role = ''pm'' THEN (SELECT count(*)::int FROM public.projects pr WHERE pr.project_manager IS NOT NULL AND btrim(pr.project_manager) <> '''' AND (pr.project_manager = p.app_user_id OR lower(btrim(pr.project_manager)) = lower(btrim(COALESCE(p.display_name, ''''))))) END';
  END IF;

  -- CCRL assessors and staff on the R-18 roster (linked by labtrak_user_id).
  IF to_regclass('public.r18_users') IS NOT NULL AND (
       SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'r18_users'
         AND column_name IN ('title', 'section', 'labtrak_user_id')) = 3 THEN
    v_r18_join := ' LEFT JOIN LATERAL (SELECT ru.title, ru.section FROM public.r18_users ru WHERE ru.labtrak_user_id IS NOT NULL AND ru.labtrak_user_id = p.app_user_id LIMIT 1) r18 ON TRUE';
    v_r18_title := 'r18.title';
    v_r18_section := 'r18.section';
  END IF;

  RETURN QUERY EXECUTE
    'SELECT p.auth_user_id, p.app_user_id, p.display_name, p.role, p.active, p.can_approve_reports, '
    || 'u.email::text, COALESCE(u.created_at, p.created_at), u.last_sign_in_at, '
    || v_sup_cols || ', ' || v_pm || ', ' || v_r18_title || ', ' || v_r18_section
    || ' FROM public.st_user_profiles p'
    || ' LEFT JOIN auth.users u ON u.id = p.auth_user_id'
    || v_sup_join || v_r18_join
    || ' ORDER BY lower(COALESCE(p.display_name, u.email::text, '''')), p.auth_user_id';
END;
$$;

REVOKE ALL ON FUNCTION public.st_admin_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_admin_people() TO authenticated;

NOTIFY pgrst, 'reload schema';

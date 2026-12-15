-- Admin recovery email: show and set the inbox Forgot password uses.
-- Extends st_admin_people() and adds setters. Admin only for other people.
-- A signed-in person can set their own. Safe to run more than once.
--
-- Why SQL: login emails live in auth.users (the app cannot write them).
-- Setting recovery also confirms that address so a reset email can arrive.
-- If the recovery address is different from the current login email, it
-- becomes the login email. They sign in with it after save.
--
-- st_user_profiles.recovery_email is the source of truth (every login has a
-- profile). st_users.recovery is kept in sync when that leftover row exists.

ALTER TABLE public.st_user_profiles ADD COLUMN IF NOT EXISTS recovery_email text;

DROP FUNCTION IF EXISTS public.st_admin_people();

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
  r18_section           text,
  recovery_email        text,
  email_confirmed       boolean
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
  v_rec_join text := '';
  v_rec text := 'NULLIF(btrim(COALESCE(p.recovery_email, '''')), '''')';
  v_sup_cols text := 'NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text';
BEGIN
  IF (SELECT public.st_current_role()) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;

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

  IF to_regclass('public.projects') IS NOT NULL AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'project_manager') THEN
    v_pm := 'CASE WHEN p.role = ''pm'' THEN (SELECT count(*)::int FROM public.projects pr WHERE pr.project_manager IS NOT NULL AND btrim(pr.project_manager) <> '''' AND (pr.project_manager = p.app_user_id OR lower(btrim(pr.project_manager)) = lower(btrim(COALESCE(p.display_name, ''''))))) END';
  END IF;

  IF to_regclass('public.r18_users') IS NOT NULL AND (
       SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'r18_users'
         AND column_name IN ('title', 'section', 'labtrak_user_id')) = 3 THEN
    v_r18_join := ' LEFT JOIN LATERAL (SELECT ru.title, ru.section FROM public.r18_users ru WHERE ru.labtrak_user_id IS NOT NULL AND ru.labtrak_user_id = p.app_user_id LIMIT 1) r18 ON TRUE';
    v_r18_title := 'r18.title';
    v_r18_section := 'r18.section';
  END IF;

  IF EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'st_user_profiles' AND column_name = 'recovery_email') THEN
    v_rec := 'NULLIF(btrim(COALESCE(p.recovery_email, '''')), '''')';
  END IF;
  IF to_regclass('public.st_users') IS NOT NULL AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'st_users' AND column_name = 'recovery') THEN
    v_rec_join := ' LEFT JOIN public.st_users su ON su.id = p.app_user_id';
    v_rec := 'NULLIF(btrim(COALESCE(p.recovery_email, su.recovery, '''')), '''')';
  END IF;

  RETURN QUERY EXECUTE
    'SELECT p.auth_user_id, p.app_user_id, p.display_name, p.role, p.active, p.can_approve_reports, '
    || 'u.email::text, COALESCE(u.created_at, p.created_at), u.last_sign_in_at, '
    || v_sup_cols || ', ' || v_pm || ', ' || v_r18_title || ', ' || v_r18_section
    || ', ' || v_rec || ', (u.email_confirmed_at IS NOT NULL)'
    || ' FROM public.st_user_profiles p'
    || ' LEFT JOIN auth.users u ON u.id = p.auth_user_id'
    || v_sup_join || v_r18_join || v_rec_join
    || ' ORDER BY lower(COALESCE(p.display_name, u.email::text, '''')), p.auth_user_id';
END;
$$;

REVOKE ALL ON FUNCTION public.st_admin_people() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_admin_people() TO authenticated;

CREATE OR REPLACE FUNCTION public.st_write_recovery_email(p_auth_user_id uuid, p_email text)
RETURNS TABLE (auth_user_id uuid, email text, recovery_email text, email_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_email text;
  v_login text;
  v_confirmed boolean;
BEGIN
  IF p_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing account' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.st_user_profiles p WHERE p.auth_user_id = p_auth_user_id) THEN
    RAISE EXCEPTION 'No LabTrak profile for that account' USING ERRCODE = '22023';
  END IF;

  v_email := lower(btrim(COALESCE(p_email, '')));
  IF v_email = '' THEN
    UPDATE public.st_user_profiles
       SET recovery_email = NULL, updated_at = now()
     WHERE auth_user_id = p_auth_user_id;
    UPDATE public.st_users su
       SET recovery = '', updated_at = now()
      FROM public.st_user_profiles p
     WHERE p.auth_user_id = p_auth_user_id
       AND su.id = p.app_user_id;
    SELECT u.email::text, (u.email_confirmed_at IS NOT NULL)
      INTO v_login, v_confirmed
      FROM auth.users u WHERE u.id = p_auth_user_id;
    auth_user_id := p_auth_user_id;
    email := v_login;
    recovery_email := NULL;
    email_confirmed := COALESCE(v_confirmed, false);
    RETURN NEXT;
    RETURN;
  END IF;

  IF char_length(v_email) > 200 OR v_email !~ '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM auth.users u
     WHERE lower(u.email) = v_email AND u.id IS DISTINCT FROM p_auth_user_id
  ) THEN
    RAISE EXCEPTION 'That email already belongs to another sign-in' USING ERRCODE = '23505';
  END IF;

  UPDATE auth.users
     SET email = v_email,
         email_confirmed_at = COALESCE(email_confirmed_at, now()),
         updated_at = now()
   WHERE id = p_auth_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No sign-in account for that person' USING ERRCODE = '22023';
  END IF;

  BEGIN
    IF to_regclass('auth.identities') IS NOT NULL THEN
      UPDATE auth.identities
         SET identity_data = CASE
               WHEN identity_data IS NULL THEN jsonb_build_object('email', v_email)
               ELSE jsonb_set(identity_data, '{email}', to_jsonb(v_email), true)
             END,
             updated_at = now()
       WHERE user_id = p_auth_user_id;
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'auth' AND table_name = 'identities' AND column_name = 'email'
      ) THEN
        EXECUTE 'UPDATE auth.identities SET email = $1 WHERE user_id = $2' USING v_email, p_auth_user_id;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  UPDATE public.st_user_profiles
     SET recovery_email = v_email, updated_at = now()
   WHERE auth_user_id = p_auth_user_id;

  UPDATE public.st_users su
     SET recovery = v_email, updated_at = now()
    FROM public.st_user_profiles p
   WHERE p.auth_user_id = p_auth_user_id
     AND su.id = p.app_user_id;

  SELECT u.email::text, (u.email_confirmed_at IS NOT NULL)
    INTO v_login, v_confirmed
    FROM auth.users u WHERE u.id = p_auth_user_id;
  auth_user_id := p_auth_user_id;
  email := v_login;
  recovery_email := v_email;
  email_confirmed := COALESCE(v_confirmed, false);
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.st_write_recovery_email(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.st_admin_set_recovery_email(p_auth_user_id uuid, p_email text)
RETURNS TABLE (auth_user_id uuid, email text, recovery_email text, email_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF (SELECT public.st_current_role()) IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM public.st_write_recovery_email(p_auth_user_id, p_email);
END;
$$;

REVOKE ALL ON FUNCTION public.st_admin_set_recovery_email(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_admin_set_recovery_email(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.st_set_my_recovery_email(p_email text)
RETURNS TABLE (auth_user_id uuid, email text, recovery_email text, email_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.st_user_profiles p
     WHERE p.auth_user_id = auth.uid() AND p.active IS DISTINCT FROM false
  ) THEN
    RAISE EXCEPTION 'No LabTrak profile for this sign-in' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT * FROM public.st_write_recovery_email(auth.uid(), p_email);
END;
$$;

REVOKE ALL ON FUNCTION public.st_set_my_recovery_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.st_set_my_recovery_email(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

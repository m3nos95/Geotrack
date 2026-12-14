-- Fix admin recovery so Forgot password / Send reset emails the recovery inbox.
-- Safe to run after 20261218. Do not rerun 20261218. Safe to run more than once.
--
-- Live bugs this replaces:
-- 1) RETURNS TABLE columns named auth_user_id / recovery_email shadowed the
--    UPDATE ... WHERE auth_user_id = ... so the profile row never saved.
--    Send reset then fell back to leftover login email.
-- 2) Saving recovery aborted if that inbox was already another auth.users row
--    (leftover unused invite). Recovery stayed empty. Reset still used login.
--
-- resetPasswordForEmail looks up auth.users.email. After save, that column is
-- the recovery inbox when the address is free, or when it belongs to an unused
-- leftover invite (never signed in). The profile recovery_email is always the
-- source of truth. Login is left alone only if another signed-in account owns
-- that inbox.

ALTER TABLE public.st_user_profiles ADD COLUMN IF NOT EXISTS recovery_email text;

CREATE OR REPLACE FUNCTION public.st_write_recovery_email(p_auth_user_id uuid, p_email text)
RETURNS TABLE (auth_user_id uuid, email text, recovery_email text, email_confirmed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth
AS $$
DECLARE
  v_email text;
  v_login text;
  v_confirmed boolean;
  v_other uuid;
  v_other_signin timestamptz;
  v_released text;
BEGIN
  IF p_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'Missing account' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.st_user_profiles p
     WHERE p.auth_user_id = p_auth_user_id
  ) THEN
    RAISE EXCEPTION 'No LabTrak profile for that account' USING ERRCODE = '22023';
  END IF;

  v_email := lower(btrim(COALESCE(p_email, '')));
  IF v_email = '' THEN
    UPDATE public.st_user_profiles AS p
       SET recovery_email = NULL, updated_at = now()
     WHERE p.auth_user_id = p_auth_user_id;
    UPDATE public.st_users su
       SET recovery = '', updated_at = now()
      FROM public.st_user_profiles p
     WHERE p.auth_user_id = p_auth_user_id
       AND su.id = p.app_user_id;
    SELECT u.email::text, (u.email_confirmed_at IS NOT NULL)
      INTO v_login, v_confirmed
      FROM auth.users u WHERE u.id = p_auth_user_id;
    RETURN QUERY SELECT p_auth_user_id, v_login, NULL::text, COALESCE(v_confirmed, false);
    RETURN;
  END IF;

  IF char_length(v_email) > 200 OR v_email !~ '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid email' USING ERRCODE = '22023';
  END IF;

  -- Profile first, always. Qualified columns so RETURNS TABLE names cannot
  -- make this UPDATE match zero rows.
  UPDATE public.st_user_profiles AS p
     SET recovery_email = v_email, updated_at = now()
   WHERE p.auth_user_id = p_auth_user_id;

  UPDATE public.st_users su
     SET recovery = v_email, updated_at = now()
    FROM public.st_user_profiles p
   WHERE p.auth_user_id = p_auth_user_id
     AND su.id = p.app_user_id;

  UPDATE auth.users AS u
     SET email_confirmed_at = COALESCE(u.email_confirmed_at, now()),
         updated_at = now()
   WHERE u.id = p_auth_user_id;

  SELECT u.id, u.last_sign_in_at
    INTO v_other, v_other_signin
    FROM auth.users u
   WHERE lower(u.email) = v_email
     AND u.id IS DISTINCT FROM p_auth_user_id
   LIMIT 1;

  IF v_other IS NOT NULL AND v_other_signin IS NULL THEN
    v_released := 'released-' || v_other::text || '@invalid.labtrak.invalid';
    UPDATE auth.users AS u
       SET email = v_released,
           email_confirmed_at = NULL,
           updated_at = now()
     WHERE u.id = v_other;
    BEGIN
      IF to_regclass('auth.identities') IS NOT NULL THEN
        UPDATE auth.identities
           SET identity_data = CASE
                 WHEN identity_data IS NULL THEN jsonb_build_object('email', v_released)
                 ELSE jsonb_set(identity_data, '{email}', to_jsonb(v_released), true)
               END,
               updated_at = now()
         WHERE user_id = v_other;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'auth' AND table_name = 'identities' AND column_name = 'email'
        ) THEN
          EXECUTE 'UPDATE auth.identities SET email = $1 WHERE user_id = $2' USING v_released, v_other;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
    v_other := NULL;
  END IF;

  IF v_other IS NULL THEN
    BEGIN
      UPDATE auth.users AS u
         SET email = v_email,
             email_confirmed_at = COALESCE(u.email_confirmed_at, now()),
             updated_at = now()
       WHERE u.id = p_auth_user_id;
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
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END IF;

  SELECT u.email::text, (u.email_confirmed_at IS NOT NULL)
    INTO v_login, v_confirmed
    FROM auth.users u WHERE u.id = p_auth_user_id;
  RETURN QUERY SELECT p_auth_user_id, v_login, v_email, COALESCE(v_confirmed, false);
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

CREATE TABLE IF NOT EXISTS public.r18_labs (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT, type TEXT, address JSONB, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS public.r18_users (id TEXT PRIMARY KEY, lab_id TEXT, name TEXT, role TEXT, email TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS public.r18_trainings (id TEXT PRIMARY KEY, user_id TEXT, test_method TEXT, completed_date TIMESTAMPTZ, expires_date TIMESTAMPTZ, certified_by TEXT, notes TEXT, created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS public.r18_equipment (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), lab_id UUID);

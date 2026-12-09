-- Limit a supplier login to that plant's concrete sets and cylinders.
-- owner_id is the same plant key as mix_designs.owner_id / supplierPlantKey()
-- / public.st_app_user_id(). Staff keep full read. Suppliers still cannot write.
-- Safe to run once in the Supabase SQL editor. Running it again keeps existing
-- rows. Copy LabTrak SQL (20261207_labtrak_source.sql) includes the same
-- policies, so either paste works if the tables already exist.

ALTER TABLE public.concrete_sets
  ADD COLUMN IF NOT EXISTS owner_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_concrete_sets_owner ON public.concrete_sets (owner_id);

DO $$
BEGIN
  IF to_regclass('public.mix_designs') IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.concrete_sets AS s
  SET owner_id = md.owner_id
  FROM public.mix_designs AS md
  WHERE COALESCE(btrim(s.owner_id), '') = ''
    AND COALESCE(btrim(md.owner_id), '') != ''
    AND md.id = NULLIF(s.materials #>> '{_labtrak,mixDesignId}', '');
END $$;

ALTER TABLE public.concrete_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concrete_cylinders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "labtrak_concrete_sets_all" ON public.concrete_sets;
DROP POLICY IF EXISTS "labtrak_concrete_cylinders_all" ON public.concrete_cylinders;
DROP POLICY IF EXISTS "concrete_sets authenticated read" ON public.concrete_sets;
CREATE POLICY "concrete_sets authenticated read" ON public.concrete_sets
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() != 'supplier'
  );

DROP POLICY IF EXISTS "concrete_sets supplier read" ON public.concrete_sets;
CREATE POLICY "concrete_sets supplier read" ON public.concrete_sets
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND owner_id != ''
    AND owner_id = public.st_app_user_id()
  );

DROP POLICY IF EXISTS "concrete_cylinders authenticated read" ON public.concrete_cylinders;
CREATE POLICY "concrete_cylinders authenticated read" ON public.concrete_cylinders
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() != 'supplier'
  );

DROP POLICY IF EXISTS "concrete_cylinders supplier read" ON public.concrete_cylinders;
CREATE POLICY "concrete_cylinders supplier read" ON public.concrete_cylinders
  FOR SELECT TO authenticated
  USING (
    public.st_current_role() = 'supplier'
    AND EXISTS (
      SELECT 1
      FROM public.concrete_sets AS s
      WHERE s.id = concrete_cylinders.set_id
        AND s.owner_id != ''
        AND s.owner_id = public.st_app_user_id()
    )
  );

NOTIFY pgrst, 'reload schema';

-- Attach staff-entered mix designs to the supplier company whose name matches,
-- and let that supplier read those mixes. Safe to rerun.
-- Leaves mixes alone when owner_id is already a supplier plant, or when the
-- supplier name matches more than one company.

DO $$
BEGIN
  IF to_regclass('public.mix_designs') IS NULL OR to_regclass('public.supplier_profiles') IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.mix_designs AS m
  SET owner_id = x.plant_key
  FROM (
    SELECT m2.id, min(p.plant_key) AS plant_key
    FROM public.mix_designs AS m2
    JOIN public.supplier_profiles AS p
      ON m2.supplier <> '' AND lower(btrim(p.company_name)) = lower(btrim(m2.supplier))
    WHERE NOT EXISTS (
      SELECT 1 FROM public.supplier_profiles AS p3 WHERE p3.plant_key = m2.owner_id
    )
    GROUP BY m2.id
    HAVING count(DISTINCT p.company_id) = 1
  ) AS x
  WHERE m.id = x.id;

  DROP POLICY IF EXISTS "mix_designs_supplier_read" ON public.mix_designs;
  CREATE POLICY "mix_designs_supplier_read" ON public.mix_designs
    FOR SELECT TO authenticated
    USING (
      (SELECT public.st_current_role()) = 'supplier'
      AND (
        (company_id <> '' AND company_id = (SELECT public.st_supplier_company_id()))
        OR owner_id = (SELECT public.st_app_user_id())
        OR (
          supplier <> ''
          AND lower(btrim(supplier)) IN (
            SELECT lower(btrim(sp.company_name))
            FROM public.supplier_profiles AS sp
            WHERE sp.company_id = (SELECT public.st_supplier_company_id())
               OR sp.plant_key = (SELECT public.st_app_user_id())
          )
        )
      )
    );
END $$;

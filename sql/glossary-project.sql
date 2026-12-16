-- Seed the shared report glossary as soon as a LabTrak project is saved.
-- Copy Glossary SQL concatenates this after 20261204_labtrak_glossary.sql.
-- Safe to run again. Existing glossary rows are kept (ON CONFLICT DO NOTHING).
--
-- Live public.projects columns inspected 2026-12-08: contract, fa_project,
-- contractor, road, description, material_type, examined_for, reported_by,
-- reviewed_by, qa_supervisor, geo_engineer, project_manager,
-- email_distribution, track_sources. There is no projects.location.
-- Contract Name / Road is stored in road. F.A. Project is fa_project.
-- Photo-to-text scoring and confirm-before-save are unchanged.

CREATE OR REPLACE FUNCTION public.labtrak_glossary_from_project()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF to_regprocedure('public.labtrak_glossary_put(text,text,text,text)') IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM public.labtrak_glossary_put('contract', NEW.contract, 'seeded', '');
  PERFORM public.labtrak_glossary_put('road', NEW.road, 'seeded', '');
  PERFORM public.labtrak_glossary_put('project', NEW.road, 'seeded', '');
  PERFORM public.labtrak_glossary_put('contractor', NEW.contractor, 'seeded', '');
  PERFORM public.labtrak_glossary_put('project', NEW.fa_project, 'seeded', '');
  PERFORM public.labtrak_glossary_put('project', NEW.description, 'seeded', '');
  PERFORM public.labtrak_glossary_put('material', NEW.material_type, 'seeded', '');
  PERFORM public.labtrak_glossary_put('technician', NEW.reported_by, 'seeded', '');
  PERFORM public.labtrak_glossary_put('technician', NEW.reviewed_by, 'seeded', '');
  PERFORM public.labtrak_glossary_put('technician', NEW.qa_supervisor, 'seeded', '');
  PERFORM public.labtrak_glossary_put('technician', NEW.geo_engineer, 'seeded', '');
  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.labtrak_glossary_from_project() TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.projects') IS NULL THEN
    RETURN;
  END IF;
  DROP TRIGGER IF EXISTS trg_labtrak_glossary_project ON public.projects;
  CREATE TRIGGER trg_labtrak_glossary_project
    AFTER INSERT OR UPDATE ON public.projects
    FOR EACH ROW
    EXECUTE FUNCTION public.labtrak_glossary_from_project();
END $$;

NOTIFY pgrst, 'reload schema';

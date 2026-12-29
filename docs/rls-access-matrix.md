# LabTrak Row Level Security (RLS) Access Matrix

This document inventories LabTrak's authentication model, every database table, view, storage bucket, RPC function, and edge function, and the exact per-role access enforced by `supabase/migrations/20261229_rls_lockdown.sql` (building on `20261224_consultant_portal.sql`, `20261216_supplier_portal.sql`, and `20261213_core_drill_role.sql`).

## 1. Authentication Model

- **Supabase Auth is required for all users.** In `js/core/supabase.js`, `getAuthMode()` always returns `'required'`. Users sign in via `signInWithPassword` or an invite/recovery/magic link, obtaining a real Supabase Auth JWT (`auth.uid()`).
- **Role resolution:** `public.st_user_profiles` maps `auth_user_id = (SELECT auth.uid())` (with `active = TRUE`) to `app_user_id`, `display_name`, `role`, and `can_approve_reports`.
- **Shared sessions across companion pages:** `deldot-sampletrack.html`, `deldot-sos.html` (`sos/sos-app.js`), `deldot-borelog-v6-uscs.html`, `psa/index.html` (ConTrak), and `geotrak/index.html` all share the same Supabase Auth session in `localStorage`.
- **QR / deep links (`?sample=`, `?ticket=`, `?equip=`):** All deep links wait for `waitForLabtrakBoot()` (authenticated sign-in) before querying the database.
- **`anon` role:** Zero table, view, sequence, RPC, or storage access. `probeAnonAccess()` in `js/core/supabase.js` expects `anon` reads on `samples`/`projects` to be blocked so the app knows production RLS is active.
- **Edge Functions (`supabase/functions/*`):** `invite-supplier`, `labtrak-ai`, and `send-report-email` validate the caller's JWT via `auth.getUser()` and perform privileged operations with `SUPABASE_SERVICE_ROLE_KEY` (which bypasses RLS).

## 2. Roles

| Role | Category | Summary |
|---|---|---|
| `admin` | Staff (Admin) | Full operational read/write across all modules; manages users, profiles, projects, consultant assignments, and shared config. No hard deletes on `projects`, `samples`, `st_audit_log`, `st_report_versions`, `sample_history`, `concrete_ticket_events`. |
| `section_admin` | Staff (Admin) | Same DB-level admin access as `admin` (`st_is_admin() = TRUE`); UI scopes hubs via `restricted_hubs`. |
| `lab` | Staff | Full lab workflow (samples, soil/agg, SOS letters, approved sources, concrete sets/cylinders, field tests, core drills, R-18, BoreLog, ConTrak, GeoTrak, notes, glossary). |
| `field` | Staff | Field control (samples, field tests, core drills, concrete sets/cylinders, e-ticketing receive/decide, R-18, BoreLog, GeoTrak, notes, glossary). |
| `concrete` | Staff | Concrete & e-ticketing (concrete sets/cylinders, pours, tickets, packages, mix designs, supplier profiles read, samples, R-18, notes, glossary). |
| `hotmix`, `precast`, `chemlab` | Staff (Legacy) | Included in `st_is_staff()` so existing section logins keep working without disruption. |
| `core` | Restricted | Core Drill only: read/write `core_drills` and `field_tests` where `field_workflow = 'core_drill'`, plus read-only sign-in config (`st_user_profiles` self, `st_users`, `labtrak_shared` except the `sos` row) and `st_last_test_no()` RPC. |
| `supplier` | Restricted | Own company only: read/write own `supplier_profiles` and `mix_designs` (within guard triggers); read-only own company rows via `concrete_sets_supplier`, `concrete_cylinders_supplier`, `concrete_tickets_supplier`, `concrete_ticket_events_supplier` views; issue/reissue/void own e-tickets via RPCs; upload/read own plant folder in `concrete-tickets` storage bucket. Excluded from all other tables (including `st_users` and `labtrak_shared`). |
| `pm` | Restricted (Read-Only) | Assigned projects only (matched via `projects.project_manager` = `st_app_user_id()` or `st_profile_name()`): read-only on `projects`, `sos_letters`, `samples`, `field_tests`, `concrete_sets`, `concrete_cylinders` for those contracts, plus read-only `st_user_profiles` (self) and `st_users`. Cannot read `labtrak_shared` (same as before the lockdown). Zero writes anywhere; excluded from all other tables. |
| `ccrl` | Restricted (Read-Only) | R-18 assessor: read-only on all `r18_*` tables, plus read-only `st_user_profiles` (self), `st_users`, and `labtrak_shared` except the `sos` row. Zero writes anywhere; excluded from all non-R-18 tables. |
| `consultant` | Restricted (Read-Only) | Preserved from `20261224_consultant_portal.sql`: assigned projects via `consultant_projects` only; read-only on `projects`, `consultant_projects` (own links), `sos_letters` (non-deleted), and `samples` (non-deleted, non-archived, `status IN ('complete','approved')`), plus read-only `st_user_profiles` (self), `st_users`, and `labtrak_shared` except the `sos` row. Zero writes anywhere; excluded from all other tables. |
| `anon` | Unauthenticated | Denied on all tables, views, functions, and storage objects. |

## 3. Table Access Matrix

Legend: **R** = SELECT, **I** = INSERT, **U** = UPDATE, **D** = DELETE, **own** = scoped to own user/company/assigned projects, **—** = denied.

| Table | admin / section_admin | lab | field | concrete | core | supplier | pm | ccrl | consultant | anon |
|---|---|---|---|---|---|---|---|---|---|---|
| `st_user_profiles` | R/I/U/D | R (self) | R (self) | R (self) | R (self) | R (self) | R (self) | R (self) | R (self) | — |
| `st_users` | R/I/U/D | R | R | R | R | — | R | R | R | — |
| `labtrak_shared` | R/I/U/D | R/I/U | R/I/U (non-sos) | R/I/U (non-sos) | R (non-sos) | — | — | R (non-sos) | R (non-sos) | — |
| `projects` | R/I/U | R | R | R | — | — | R (own) | — | R (own) | — |
| `consultant_projects` | R/I/U/D | — | — | — | — | — | — | — | R (own) | — |
| `samples` | R/I/U | R/I/U | R/I/U | R/I/U | — | — | R (own) | — | R (own, complete/approved) | — |
| `sample_history` | R/I | R/I | R/I | R/I | — | — | — | — | — | — |
| `field_tests` | R/I/U/D | R/I/U/D | R/I/U/D | R | R/I/U/D (`core_drill` only) | — | R (own) | — | — | — |
| `core_drills` | R/I/U/D | R/I/U/D | R/I/U/D | R | R/I/U/D | — | — | — | — | — |
| `concrete_sets` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — (via view) | R (own) | — | — | — |
| `concrete_cylinders` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — (via view) | R (own) | — | — | — |
| `mix_designs` | R/I/U/D | R/I/U | R | R/I/U | — | R/I/U (own company) | — | — | — | — |
| `supplier_profiles` | R/U | R | R | R | — | R/I/U (own company) | — | — | — | — |
| `concrete_pours` | R/I/U/D | R/I/U | R/I/U | R/I/U | — | — | — | — | — | — |
| `concrete_ticket_rules` | R/I/U/D | R | R | R/I/U | — | — | — | — | — | — |
| `concrete_tickets` | R (RPC writes) | R (RPC writes) | R (RPC writes) | R (RPC writes) | — | — (via view & RPC) | — | — | — | — |
| `concrete_ticket_events` | R | R | R | R | — | — (via view) | — | — | — | — |
| `ticket_packages` | R/I/U | R/I/U | R/I/U | R/I/U | — | — | — | — | — | — |
| `sos_letters` | R/I/U/D | R/I/U | R | R | — | — | R (own) | — | R (own) | — |
| `sos_letter_versions` | R/I | R/I | R | R | — | — | — | — | — | — |
| `approved_sources` | R/I/U/D | R/I/U | R | R | — | — | — | — | — | — |
| `approved_source_history` | R/I | R/I | R | R | — | — | — | — | — | — |
| `approved_sources_dupes` | R/I/U/D | R | R | R | — | — | — | — | — | — |
| `st_cal_notes` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `st_hub_notes` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `st_audit_log` | R/I | R/I | R/I | R/I | — | — | — | — | — | — |
| `st_report_versions` | R/I/U | R/I/U | R (U if approver) | R (U if approver) | — | — | — | — | — | — |
| `lab_spec_config` | R/I/U/D | R | R | R | — | — | — | — | — | — |
| `labtrak_glossary` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `borelog_projects` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `borelog_borings` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `borelog_samples` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `contrak_access` | R/I/U/D | R (self) | R (self) | R (self) | — | — | — | — | — | — |
| `contrak_books` | R/I/U/D | R/I/U (if granted) | R/I/U (if granted) | R/I/U (if granted) | — | — | — | — | — | — |
| `geotrak_access` | R/I/U/D | R (self) | R (self) | R (self) | — | — | — | — | — | — |
| `geotrak_office` | R/I/U/D | R (if granted) | R (if granted) | R (if granted) | — | — | — | — | — | — |
| `geotrak_map_points` | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | — | — | — |
| `r18_*` (all R-18 tables) | R/I/U/D | R/I/U/D | R/I/U/D | R/I/U/D | — | — | — | R (all `r18_*`) | — | — |

### `labtrak_shared` rows

`labtrak_shared` holds shared office settings keyed by `id`: `custom_teams`, `hub_restrictions`, `src_materials`, `proctors`, `curve_families`, `map_pins`, `map_style`, `gmail`, `r18_shortcuts`, `fc_prefs`, `home_tile_order`, and `sos` (the Source of Supply shared workspace: draft letters, projects, CC contacts, signature image).

| Row | admin / section_admin | lab | field / concrete / hotmix / precast / chemlab | core | supplier | pm | ccrl | consultant | anon |
|---|---|---|---|---|---|---|---|---|---|
| `sos` | R/I/U | R/I/U | — | — | — | — | — | — | — |
| every other id | R/I/U/D | R/I/U | R/I/U | R | — | — | R | R | — |

These are the same read rules as before the lockdown (`20261212_source_supply_hardening.sql`). The first version of `20261229_rls_lockdown.sql` let every signed-in non-supplier role read every row; `20261229_rls_lockdown_sos_hotfix.sql` restores the rules above on a database where that version was already run. Core could write non-`sos` rows before the lockdown; the lockdown made core read-only there, and that stays.

## 4. Views

| View | Security | Who can read | Notes |
|---|---|---|---|
| `concrete_sets_supplier` | `security_invoker = false` | `supplier` (own `company_id`, non-archived) | Projects safe columns only; base table `concrete_sets` is denied to suppliers. Revoked from `anon`. |
| `concrete_cylinders_supplier` | `security_invoker = false` | `supplier` (own `company_id`, approved sets, broken cylinders only) | Projects break results only after report approval. Revoked from `anon`. |
| `concrete_tickets_supplier` | `security_invoker = false` | `supplier` (own `company_id`) | Own company e-tickets only. Revoked from `anon`. |
| `concrete_ticket_events_supplier` | `security_invoker = false` | `supplier` (own `company_id`) | Audit trail for own company e-tickets. Revoked from `anon`. |
| `supplier_link_review` | `security_invoker = true` | Staff only | Inherits base-table RLS. Revoked from `anon`. |

## 5. Storage Buckets

| Bucket | Staff (`st_is_staff()`) | Supplier | Other roles & `anon` |
|---|---|---|---|
| `concrete-tickets` | SELECT all; INSERT under `field-photo/*` | SELECT own company plant keys; INSERT under own `st_app_user_id()/*` | Denied |

## 6. RPC Functions & Edge Functions

- **RPCs (all `authenticated` only, revoked from `PUBLIC` and `anon`):**
  - E-ticketing: `ticket_issue`, `ticket_reissue`, `ticket_void`, `ticket_receive`, `ticket_decide`, `ticket_link_set`, `ticket_package_create`
  - R-18 Checklists: `r18_eval_sign`, `r18_eval_acknowledge`, `r18_eval_revise`, `r18_eval_link_training`
  - Admin / Account: `st_admin_people`, `st_admin_set_recovery_email`, `st_set_my_recovery_email`
  - Core / Glossary: `st_last_test_no`, `labtrak_glossary_refresh`
- **Edge Functions (service role, JWT-verified):** `invite-supplier`, `labtrak-ai`, `send-report-email`.

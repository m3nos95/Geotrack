# R-18 checklist evaluations: design files (scope-only)

Checklists exist only for what DelDOT is accredited for (AASHTO scope generated 12/11/2026): 135 scope entries, 94 checklist templates. On top of that, Aaron added eight **in-house** methods (AASHTO T 99, T 180, T 272, T 23, T 224, T 267, T 310, R 75), for 102 checklists in all. An admin-only "Sync scope into Accredited methods" button adds the missing scope methods to the R-18 catalog and links checklists to them, which are not on the scope and are always tagged "In-house (not on AASHTO scope)".

Proven on a scratch copy of main `9a1bb41` with the R-18 split (Phase 1b) applied first. `bash tests/run-all.sh` passed (41 node tests, plus the labtrak, golden, fc-theme and r18-checklists smokes). R1 alone on main also passes (40 node tests).

- `deldot-scope.json`: the parsed scope (135 entries, 2 skipped QMS entries, 94 templates). Goes to `docs/design/r18-checklists/deldot-scope.json`; the node test reads it.
- `scope-tools/`: `parse.py` + `build.py` regenerate `deldot-scope.json` and `js/r18-scope.js` from the scope text (`deldot-aashto-scope.txt`). Run both in that folder.
- `R1/`: the SQL migration, the generated scope data (`js/r18-scope.js`), the pure logic (`js/r18-checklists.js`) and its node test. No UI, no HTML change.
- `R2/`: the UI module, CSS, wiring test, smoke test, in-page mock DB and the print golden. `r18-app-hooks.patch` holds the 5 small hooks in `js/modules/r18-app.js`. The HTML needs a `js/r18-scope.js` tag before `js/r18-checklists.js` (see the prompt).
- `r18-checklists-full.patch`: the whole change as tested, on top of the R-18 split.
- `sql-test/`: the RLS and lock test that ran against scratch Postgres (58/58 passed, SQL run twice). `pre.sql` stubs the R-18 base tables, which are not in the repo.
- `shots/`: before and after screenshots at 1180x820, plus sample printed records for a scope method and an in-house method.

The step wording is ours. The steps are short observation reminders, not AASHTO text. The current AASHTO standard governs.


## R1b seed refresh (2026-12-11)
- `R1b/r1b-seed-refresh.patch`: apply on top of R1 as merged. It changes `js/r18-checklists.js` and `js/r18-checklists.test.js` and adds `docs/design/r18-checklists/editions.json`. Full copies of the files are next to it.
- `editions.json`: the current edition of all 102 templates, with source URL and check date. 100 are confirmed; T 23 and T 224 are unconfirmed and blank.
- `editions-tools/`: `parse46.py` parses the AASHTO HM-46 master TOC (download id 2604, text from `pdftotext -layout`) into `hm46.json`. `steps.py` holds the step text. `build_ed.py` builds `editions.json`.
- R2 files were updated for the editor hint, the smoke test and the print golden. New shot: `shots/r18cl-after-2d-editor-edition-hint.png`.
- `sql-test/supabase-stub.sql`: auth and role stubs for the scratch Postgres run. Order: stub, pre.sql, the earlier migrations, then the checklist migration twice, then rls.sh.

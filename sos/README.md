# Source of Supply (SOS) letter module

Browser app that turns a contractor DelDOT **Source of Supply** `.xls` / `.xlsx` / form `.pdf` into the M&R review letter.

Open: [deldot-sos.html](../deldot-sos.html) (GitHub Pages: `/Geotrack/deldot-sos.html`).

## Daily workflow

1. Drop the contractor form (`DEL DOT - SOS - ….xls` or a PDF of that same form) on **Import**. Excel **Print to PDF** copies of the SOS workbook are read the same way (those PDFs often drop the “Specification #” header). Compact contractor lists (`Spec` / `Item Description`, including multi-tab workbooks like `460 - SOS List.xlsx`) are read the same way. Issued M&R letter PDFs are not imported. A new form **replaces** the current letter (you will be asked). Click **New letter** (or **Clear All** on the items tab) to wipe the header and start blank — the previous job is saved in this browser until you do. ✕ Clear preview only hides the import table. ✕ Clear highlights on the letter pane only removes yellow marks.
2. The app reads the sheet in the browser (no API key), groups related specs, and applies ACTION language.
3. Fill **Contract / Application #** if the contractor left it blank (the Frey form often does).
4. Review items — especially **MUST BE TESTED** (highlighted) and APL / not-approved tack coat. **Add item** fills a stock ACTION note from the Action Type (Must Be Tested includes the district sampler and lab-results contacts). Pick another stock note from the list under Action Notes, or edit the text.
5. Review **CC**. The **DelDOT Contact** on the header (the contract manager — Les Mannering on Azalea Woods, for example) is always first on the letter `cc:` list. Typing or importing that name puts them on CC even if you already edited the preview; they cannot be ✕’d off this letter. Soil / stone items copy the lab-results person (Aaron Wieczorek by default); hot mix copies the HMA person (Mark Schafer). **+ Assignment**, type the name, check **Always** and **Canal** (or South / North) to copy someone on every job in that district. Leave district boxes blank for every district. District samplers (Ray Glanden / Damian Blakely / Rich Taylor) stay in **must-be-tested ACTION notes** unless you assign them on the CC tab. ✎ on a library or “on this letter” row fixes spelling (the old spelling is retired so harvest will not put the typo back). **+ Add person** adds someone to the library and, if checked, this letter. ✕ on a **library** row removes a retired person from the master list so dropping `SOS-cc.json` will not put them back. Optional: drop `SOS-cc.json` from `learn-sos.bat` to fill the name library.
6. Click into the **letter preview** to fix wording (SOURCE, ACTION, the intro, CC). Print / PDF and Export .doc use what is on screen. **Refresh Letter** rebuilds from SOS ITEMS. Yellow Highlight marks print on the PDF. The DelDOT logo is a repeating page footer — body text stops about two lines above it.
7. Optional: drop **Source of Supply Database.xlsx** (Standard Items / Special Provisions) on **APL / Chart** so unknown spec numbers get the official item description. Letter ACTION language still follows issued letters, not the BABA/acceptance-method column.

## What the rules do

| Material family | Default ACTION |
|---|---|
| Borrow / GABC / stone / channel bed fill | Must be tested until a test date is on the letter. South → Ray Glanden; North → Damian Blakely; Canal → Rich Taylor. Results → Aaron Wieczorek |
| Superpave / HMA mixes | Approved — only approved mix designs; one source at a time if an alt is listed. `#401505` High Performance Bituminous → not approved (pending JMF). **SOURCE is the Manufacturer column** (the plant, e.g. Allan Myers Georgetown), not the Supplier / paving contractor (e.g. Delmarva Paving). When Manufacturer is only an address, SOURCE keeps the supplier name plus that city (River Asphalt 1 / 2). |
| Tack coat | Manufacturer is the SOURCE. On the local tack APL → approved (on APL). Russell Standard **Seaford** → not approved. Chambersburg is on the current tack APL (follow the APL / snapshot, including grade). Seaboard Asphalt / Specialty Emulsions listed. Missing manufacturer → submit grade + producer |
| Crack / joint seal | Manufacturer SOURCE; Maxwell / Crafco products → APL |
| RCP / precast inlets | Shipped from state-inspected stock; reports on file |
| PCC curb / sidewalk / pedestrian connection | Only approved mix designs; group like HMA |
| Expansion joint | AASHTO M153 Type I, II, or IV (or submit that product if the form left it blank) |
| Riprap | Visual inspection |
| Water / sewer (710 / 711) | Conforms to the utility owner's specifications |
| Pavement marking (817 / 861 / 862) | Ennis Flint (and similar) → choose a product from the APL. Striping subcontractor listed as SOURCE → submit manufacturer |
| Clearing / excavation / removal (`#201000` / `#202000` / `#211000`) | Omitted when the contractor listed N/A |
| Topsoil | Visual inspection |
| Seed | Conforms to Standard Specifications table |
| TTC / detectable warning / curing / branded erosion | APL + on-site TTC inspection where applicable |

Related mix / pipe / curb rows from the **same plant** are grouped (e.g. Type C + Type B Superpave, RCP sizes). **GABC, RAP, topsoil, borrow, riprap, and seed stay as their own SECTION** even when they share a plant — each keeps its own SOURCE and ACTION. Ready-mix **Class B** used to adjust inlets, curb, sidewalk, gas valves, and sanitary manholes is one PCC section (Bear Concrete prints as Bear Materials) with admixture certifications on file at M&R Lab. Tack coat is rewritten as `#401xxx – HMA ITEMS` with a product bullet, matching issued letters. Grouped **pipe / inlet / curb / sidewalk** sizes keep their own SECTION lines (a 24" RCP is not printed as 15"; `#602035` is `MANHOLE, ROUND`, not another 34" inlet). Expansion joint and curing compound listed under `#701` / `#705` (including compact form rows numbered `0` / `1`) print as separate `#701/705xxx - CONCRETE ITEMS` sections.

Tack / pavement marking / crack seal check the live [Approved Product Lists](https://materialsandresearch.deldot.gov/index.php/Approved_Product_Lists) (snapshot in `sos/lists/apl-snapshot.json`, refreshed with `refresh-sos-lists.bat`). **Do not download that whole page.** SOS already has tack, pavement marking, crack seal, and curing; the other lists (admixtures, RCP, precast, guardrail, …) are not used for ACTION. GABC / borrow / stone check the office **Approved Source List.xlsx** on `\\DOTFS01\Groups\Geo Construction Test Report\Reference Samples\`. The SOS HTML file cannot read that share by itself. Double-click `start-sos.bat`, leave the helper window open, then on **APL / Chart** click **Pull chart from office share**. `refresh-sos-lists.bat` and `watch-sos-inbox.bat` also copy that file when the share is reachable and write `SOS Program\SOS-lists.json` plus a local `sos/lists/aggregate-snapshot.json` (gitignored — pit data stays off GitHub). You can still drop the .xlsx on **APL / Chart**. Sample date + unexpired expire date → **Approved for use**; Failed / none on site → not approved; expired sample → must be tested again. Chart columns stay separate: **GABC is crusher run** (natural stone), **Crushed Concrete** is its own column, and **Millings** is RAP / Recycled Asphalt Pavement `#301008`. A named plant does not inherit another company’s city row (Contractor Materials in Wilmington is not Diamond Materials – Wilmington). **Primary and alternate** plants are both looked up. `York Building Products` at Port Deposit matches the chart’s **York – Principio** quarry (not Eastbay’s short `York` source tag). The SOURCE line prints `(tested …)` for the alt when the chart has a date.

The **Source of Supply Database.xlsx** (DelDOT Standard Items / Special Provisions catalog, last modified Sept 2023 in the copy we were given) is the official item-number list. Drop it on **APL / Chart** (or keep `sos/lists/sos-database-snapshot.json`). It fills spec descriptions for items not already in the built-in catalog. It does **not** rewrite ACTION notes — those stay matched to issued letters.

State contracts look up the **Awarded Contract List** (snapshot `sos/lists/spec-year-catalog-snapshot.json`, printed 6/5/2026). If the job is on that list, item numbers are checked against **that contract’s spec year**. If it is **not** on the list — applications, construction agreements, and T-numbers that are not active (for example `T200602342`) — the program uses the current **May 11, 2026 Standard Items and Special Provisions** (spec year 25). Awarded jobs with 2001 specs still have no item list loaded.

| Awarded spec year | Item list |
|---|---|
| 2016 (+ revision date) | Spec year 15 (2016 Standard Specs) |
| 2020 / 2021 / 2022 | Spec year 20 |
| 2024 / 2025 / 2026 | Spec year 25 (May 11, 2026 list) |
| Not on the awarded list | Spec year 25 (May 11, 2026 list) |

A number that belongs to a different spec year is still printed on the letter and flagged in REVIEW, with the current-book equivalent when the description matches (e.g. 2016 `#701004` valley gutter is 2025 `#701513`). Rebuild the snapshot with `python3 sos/build-spec-year-lists.py` when DelDOT issues a new awarded list or item catalog.

Rows the contractor hid on the spreadsheet (Excel hidden rows) are still read and listed. REVIEW flags them, e.g. Greggo’s Kirkwood form hid `#701016`–`#701023` I.PCC curb and gutter, `#705002` 6" sidewalk, and `#705011` pedestrian connection special.

Spec `301003` submitted as GABC is issued as `#301001` (flagged in the review banner).

## Outlook inbox (every 30 minutes)

Contractor SOS forms that arrive by email can be processed on the office PC without Graph/API keys. Outlook desktop must be signed in (your mailbox, or a shared mailbox already in that Outlook profile).

1. Copy `sos/SOS-watch.example.json` to `sos/SOS-watch.json` and set `outputDir` (default: Desktop **SOS Program\completed**).
2. Double-click `watch-sos-inbox.bat` once to test. It saves `.xls` / `.xlsx` / contractor-form PDFs from Inbox, runs the letter engine, and writes a folder per job:
   - `completed/ready/` — letter.html, letter.txt, copy of the form
   - `completed/needs-review/` — blank application #, must-be-tested, or not-approved items (open REVIEW.txt)
   - `completed/skipped/` — random PDFs / issued letters / non-SOS spreadsheets
3. In **Task Scheduler**, run `watch-sos-inbox.bat --once` every 30 minutes (PC logged in, Outlook available). Or leave `watch-sos-inbox.bat --loop` running.
4. The same pass pulls **Approved Source List.xlsx** from `\\DOTFS01\Groups\Geo Construction Test Report\Reference Samples\`. For a once-a-day refresh without Outlook, schedule `refresh-sos-lists.bat` (set `SOS_WATCH_NOPAUSE=1`). Copy `sos/SOS-watch.example.json` to `sos/SOS-watch.json` if that share path ever changes (`aggregateChartPath`).

Messages already tagged **DelDOT SOS** are not pulled again. This does **not** auto-send the letter — it stages a completed draft for you to check and issue.

## Files

| File | Role |
|---|---|
| `sos-engine.js` | Spreadsheet grid parser + workflow |
| `sos-data.js` | Spec catalog, APL tables, CC seeds, letter language |
| `sos-app.js` | UI |
| `sos-lists.js` | Live APL + aggregate chart parsers |
| `lists/apl-snapshot.json` | Bundled public APL snapshot |
| `lists/sos-database-snapshot.json` | Bundled Source of Supply Database (item # / descriptions) |
| `lists/spec-year-catalog-snapshot.json` | Awarded Contract List + spec-year 15/20/25 item numbers |
| `spec-year-data.js` | Same catalog bundled for `file://` (no fetch) |
| `build-spec-year-lists.py` | Rebuild spec-year snapshots from the awarded-list and item-list PDFs |
| `sos-engine.test.js` | Node tests (`node sos/sos-engine.test.js`) |
| `corpus-learn.js` | Diff contractor form vs issued PDF, and program-output vs sent letter (`node sos/corpus-learn.js`) |
| `training-pack.js` | SOS Program `jobs\` folder layout + helper save |
| `sos-formpdf.js` | Browser/Node parser for contractor SOS forms saved as PDF |
| `sos-formpdf.test.js` | PDF-form parse tests (`node sos/sos-formpdf.test.js`) |
| `corpus-formpdf.py` | Extract text from contractor SOS form PDFs |
| `corpus-learn.test.js` | Pairing tests (`node sos/corpus-learn.test.js`) |
| `watch-inbox.js` | Process SOS attachments into completed letter folders |
| `outlook-pull.ps1` | Save .xls/.xlsx/.pdf from the signed-in Outlook inbox |
| `watch-sos-inbox.bat` | Pull + process (Task Scheduler every 30 min, or `--loop`) |
| `start-sos.bat` | Local helper + SOS page so **Pull chart from office share** can read the Geo Construction share (also `sos/start-sos.bat`) |
| `letter-render.js` | HTML letter for the completed-folder draft |
| `letter-export.js` | Print-color CSS + Word `.doc` wrapper |
| `letterhead-header.jpg` | 2026 first-page seal + address (from Shanté Hastings letterhead) |
| `letterhead-footer.png` | 2026 first-page DelDOT wordmark |

Libraries (sources, specs, CC, last project) persist in `localStorage` on this browser. **New letter** clears the current job only — not the name library, APL, or chart.

## Teaching the engine from real jobs

Do **not** send examples one-by-one in chat. Keep three files per job on the office PC:

1. **Submittal** — the contractor `.xls` / `.xlsx` / form PDF
2. **Program output** — the letter this tool produced (including typed edits). Click **Save training pack** after you are happy with the preview (or after Print / PDF).
3. **Issued letter** — the SOS PDF that was already sent. Copy that existing PDF into the same job folder as `issued.pdf`. Nothing is emailed.

If `start-sos.bat` is running, **Save training pack** writes `Desktop\SOS Program\jobs\<date>_<contract>\` (letters and punctuation are stripped so Windows will accept the folder). Otherwise it downloads a zip — unzip that into `SOS Program\jobs\`.

Then double-click `learn-sos.bat` for the full issued-letter dump, or **`learn-new-jobs.bat`** to learn only new folders in `SOS Program\jobs\` (that merges into the JSON you already have). That writes `SOS-language.json` (item wording), `SOS-cc.json` (names), and `SOS-libraries.json` (sources + spec numbers). Drop `SOS-libraries.json` on **Source Library** or **Spec Library**. Drop `SOS-language.json` on **APL / Chart**. Who is copied on a letter is still the material assignments on the **CC** tab. Details: [corpus/README.md](corpus/README.md). Gitignored local files: `sos/lists/aggregate-snapshot.json`, `sos/SOS-watch.json`, and `sos/lists/*.local.json` (this GitHub repo is public).
Staff names and phone numbers in `sos/sos-data.js` are defaults, not secrets: keep them to office contacts.

The learn report diffs **form → engine**, and **program output → issued letter** (what still differs from what went out). Harvest still reads SECTION / SOURCE / ACTION from issued PDFs only — program drafts are not treated as sent letters.

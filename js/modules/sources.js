// ════════════════════════════════════════════════════════════════
// APPROVED SOURCES MODULE
// ════════════════════════════════════════════════════════════════

let srcData        = [];   // all approval records from DB
let srcMaterials   = [];   // [{id, name, default_days}]
let srcStockpiles  = [];   // unique stockpile location strings
let srcModalCtx    = null; // {stockpile, source, material_type, record_id}

const SRC_SEED = [{"stockpile_location": "Allan Myers - Cedar Hill", "source": null, "material_type": "209C", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Cedar Hill", "source": null, "material_type": "GABC", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Cedar Hill", "source": null, "material_type": "#3", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Allan Myers - Cedar Hill", "source": null, "material_type": "#8", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Cedar Hill", "source": null, "material_type": "#57", "sample_date": "2026-03-24", "expire_date": "2026-07-02", "status": "approved"}, {"stockpile_location": "Allan Myers - Elk Mills", "source": null, "material_type": "209C", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Elk Mills", "source": null, "material_type": "GABC", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Elk Mills", "source": null, "material_type": "#3", "sample_date": "2026-03-06", "expire_date": "2026-06-14", "status": "approved"}, {"stockpile_location": "Allan Myers - Elk Mills", "source": null, "material_type": "#8", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Elk Mills", "source": null, "material_type": "#57", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Allan Myers - Paradise", "source": null, "material_type": "209C", "sample_date": "2026-03-03", "expire_date": "2026-06-11", "status": "approved"}, {"stockpile_location": "Allan Myers - Paradise", "source": null, "material_type": "GABC", "sample_date": "2026-03-24", "expire_date": "2026-07-02", "status": "approved"}, {"stockpile_location": "Allan Myers - Paradise", "source": null, "material_type": "#8", "sample_date": "2026-03-03", "expire_date": "2026-06-11", "status": "approved"}, {"stockpile_location": "Allan Myers - Paradise", "source": null, "material_type": "#57", "sample_date": "2026-03-03", "expire_date": "2026-06-11", "status": "approved"}, {"stockpile_location": "Allan Myers - Talmage", "source": null, "material_type": "209C", "sample_date": "2026-05-11", "expire_date": "2026-08-19", "status": "approved"}, {"stockpile_location": "Allan Myers - Talmage", "source": null, "material_type": "GABC", "sample_date": "2026-03-31", "expire_date": "2026-07-09", "status": "approved"}, {"stockpile_location": "Allan Myers - Talmage", "source": null, "material_type": "#3", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Allan Myers - Talmage", "source": null, "material_type": "#8", "sample_date": "2026-03-31", "expire_date": "2026-07-09", "status": "approved"}, {"stockpile_location": "Allan Myers - Talmage", "source": null, "material_type": "#57", "sample_date": "2026-03-31", "expire_date": "2026-07-09", "status": "approved"}, {"stockpile_location": "Christiana Excavating Company", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-13", "expire_date": "2026-07-22", "status": "approved"}, {"stockpile_location": "Cirillo Bros", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Coker Concrete", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-08", "expire_date": "2026-07-17", "status": "approved"}, {"stockpile_location": "Contractors Materials", "source": "Martin Marietta", "material_type": "GABC", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Contractors Materials", "source": "Martin Marietta", "material_type": "Crushed Concrete", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Contractors Materials", "source": "Martin Marietta", "material_type": "Millings", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "Allan Myers Elk Mills", "material_type": "GABC", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "Allan Myers Elk Mills", "material_type": "#3", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "Allan Myers Elk Mills", "material_type": "#57", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "Elk Mills Harrington Blend", "material_type": "GABC", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "Penn Maryland", "material_type": "#3", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "York Principio", "material_type": "GABC", "sample_date": "2026-04-16", "expire_date": "2026-07-25", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "York Principio", "material_type": "#57", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "York Principio", "material_type": "CBF", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Diamond Materials - Harrington", "source": "York Principio", "material_type": "CBF Light", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Diamond Materials - Tri-County", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Diamond Materials - Tri-County", "source": null, "material_type": "Millings", "sample_date": null, "expire_date": null, "status": "none_on_site"}, {"stockpile_location": "Diamond Materials - Wilmington", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-03-25", "expire_date": "2026-07-03", "status": "approved"}, {"stockpile_location": "Diamond Materials - Wilmington", "source": null, "material_type": "Millings", "sample_date": "2026-03-25", "expire_date": "2026-07-03", "status": "approved"}, {"stockpile_location": "Diamond Materials - Wilmington", "source": null, "material_type": "#57", "sample_date": "2026-03-25", "expire_date": "2026-07-03", "status": "approved"}, {"stockpile_location": "Eastbay Aggregate", "source": "Machado", "material_type": "Crushed Concrete", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Eastbay Aggregate", "source": "Penn MD", "material_type": "GABC", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Eastbay Aggregate", "source": "York", "material_type": "GABC", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Eastbay Aggregate", "source": "York", "material_type": "#3", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Eastbay Aggregate", "source": "York", "material_type": "#8", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Eastbay Aggregate", "source": "York", "material_type": "#57", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Ellis Farms", "source": "Penn MD", "material_type": "GABC", "sample_date": "2026-05-14", "expire_date": "2026-08-22", "status": "approved"}, {"stockpile_location": "Ellis Farms", "source": "Penn MD", "material_type": "#57", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Georgetown Materials", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "209C", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "GABC", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "Crushed Concrete", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "#3", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "#8", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K - Dagsboro", "source": "birdsboro", "material_type": "#57", "sample_date": "2026-04-15", "expire_date": "2026-07-24", "status": "approved"}, {"stockpile_location": "H&K Pyramid", "source": null, "material_type": "GABC", "sample_date": "2026-03-05", "expire_date": "2026-06-13", "status": "approved"}, {"stockpile_location": "Hanson", "source": null, "material_type": "209C", "sample_date": "2026-03-26", "expire_date": "2026-07-04", "status": "approved"}, {"stockpile_location": "Hanson", "source": null, "material_type": "GABC", "sample_date": "2026-03-26", "expire_date": "2026-07-04", "status": "approved"}, {"stockpile_location": "Hanson", "source": null, "material_type": "#3", "sample_date": "2026-04-21", "expire_date": "2026-07-30", "status": "approved"}, {"stockpile_location": "Hanson", "source": null, "material_type": "#8", "sample_date": "2026-03-26", "expire_date": "2026-07-04", "status": "approved"}, {"stockpile_location": "Hanson", "source": null, "material_type": "#57", "sample_date": "2026-03-26", "expire_date": "2026-07-04", "status": "approved"}, {"stockpile_location": "Heritage Concrete - South Heald Street", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-02-26", "expire_date": "2026-06-06", "status": "approved"}, {"stockpile_location": "Martin Marietta", "source": null, "material_type": "209C", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Martin Marietta", "source": null, "material_type": "GABC", "sample_date": "2026-03-05", "expire_date": "2026-06-13", "status": "approved"}, {"stockpile_location": "Martin Marietta", "source": null, "material_type": "#3", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Martin Marietta", "source": null, "material_type": "#8", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Martin Marietta", "source": null, "material_type": "#57", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Middletown Materials I", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Middletown Materials II (Salem Church Rd)", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Middletown Materials II (Salem Church Rd)", "source": null, "material_type": "Millings", "sample_date": "2026-03-30", "expire_date": "2026-07-08", "status": "approved"}, {"stockpile_location": "Middletown Materials III (Dagsboro)", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-13", "expire_date": "2026-07-22", "status": "approved"}, {"stockpile_location": "Middletown Materials III (Dagsboro)", "source": null, "material_type": "Millings", "sample_date": "2026-04-13", "expire_date": "2026-07-22", "status": "approved"}, {"stockpile_location": "New Enterprise - Denver", "source": null, "material_type": "209C", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "New Enterprise - Denver", "source": null, "material_type": "GABC", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "New Enterprise - Denver", "source": null, "material_type": "#3", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "New Enterprise - Denver", "source": null, "material_type": "#8", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "New Enterprise - Denver", "source": null, "material_type": "#57", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "New Enterprise - Ephrata", "source": null, "material_type": "209C", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "New Enterprise - Ephrata", "source": null, "material_type": "#8", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "New Enterprise - Ephrata", "source": null, "material_type": "#57", "sample_date": "2026-03-10", "expire_date": "2026-06-18", "status": "approved"}, {"stockpile_location": "Parker Block", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-13", "expire_date": "2026-07-22", "status": "approved"}, {"stockpile_location": "Patuxent Companies (FKA Goldsboro)", "source": null, "material_type": "Crushed Concrete", "sample_date": "2025-04-11", "expire_date": "2025-07-20", "status": "approved"}, {"stockpile_location": "Patuxent Companies (FKA Goldsboro)", "source": null, "material_type": "Millings", "sample_date": null, "expire_date": null, "status": "failed"}, {"stockpile_location": "Patuxent Companies (FKA Goldsboro)", "source": null, "material_type": "#57", "sample_date": "2025-04-11", "expire_date": "2025-07-20", "status": "approved"}, {"stockpile_location": "Penn MD", "source": null, "material_type": "209C", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Penn MD", "source": null, "material_type": "GABC", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Penn MD", "source": null, "material_type": "#3", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Penn MD", "source": null, "material_type": "#8", "sample_date": "2026-03-02", "expire_date": "2026-06-10", "status": "approved"}, {"stockpile_location": "Penn MD", "source": null, "material_type": "#57", "sample_date": "2026-03-06", "expire_date": "2026-06-14", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "Contractors Materials", "material_type": "Crushed Concrete", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "East Petersburg, PA", "material_type": "209C", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "East Petersburg, PA", "material_type": "#8", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "East Petersburg, PA", "material_type": "#57", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "Elk Mills", "material_type": "GABC", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Pennsy Supply Dover", "source": "Elk Mills", "material_type": "#3", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Stockley Materials", "source": null, "material_type": "Crushed Concrete", "sample_date": null, "expire_date": null, "status": "none_on_site"}, {"stockpile_location": "Vulcan Seaford", "source": "Havre De Grace", "material_type": "GABC", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Vulcan Seaford", "source": "Havre De Grace", "material_type": "#3", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Vulcan Seaford", "source": "Havre De Grace", "material_type": "#8", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Vulcan Seaford", "source": "Havre De Grace", "material_type": "#57", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "Vulcan Seaford", "source": "Occoquan", "material_type": "GABC", "sample_date": "2026-04-17", "expire_date": "2026-07-26", "status": "approved"}, {"stockpile_location": "York - Belvedere", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Belvedere", "source": null, "material_type": "CBF", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Belvedere", "source": null, "material_type": "CBF Light", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Cecil", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Cecil", "source": null, "material_type": "CBF", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Cecil", "source": null, "material_type": "CBF Light", "sample_date": "2026-04-08", "expire_date": "2026-07-17", "status": "approved"}, {"stockpile_location": "York - ESSG", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - ESSG", "source": null, "material_type": "CBF", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - ESSG", "source": null, "material_type": "CBF Light", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "209C", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "GABC", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "#3", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "#8", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Lincoln (Thomasville)", "source": null, "material_type": "#57", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Perryville", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Perryville", "source": null, "material_type": "CBF", "sample_date": "2026-04-01", "expire_date": "2026-07-10", "status": "approved"}, {"stockpile_location": "York - Perryville", "source": null, "material_type": "CBF Light", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Principio", "source": null, "material_type": "209B", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Principio", "source": null, "material_type": "209C", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Principio", "source": null, "material_type": "GABC", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Principio", "source": null, "material_type": "#8", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Principio", "source": null, "material_type": "#57", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Roosevelt", "source": null, "material_type": "209C", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Roosevelt", "source": null, "material_type": "GABC", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Roosevelt", "source": null, "material_type": "#8", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "York - Roosevelt", "source": null, "material_type": "#57", "sample_date": "2026-03-18", "expire_date": "2026-06-26", "status": "approved"}, {"stockpile_location": "Zac Construction Atlantic Cheswold", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-08", "expire_date": "2026-07-17", "status": "approved"}, {"stockpile_location": "Zac Construction Atlantic Harrington", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-14", "expire_date": "2026-07-23", "status": "approved"}, {"stockpile_location": "Zac Construction Atlantic Smyrna", "source": null, "material_type": "Crushed Concrete", "sample_date": "2026-04-08", "expire_date": "2026-07-17", "status": "approved"}];

let srcFilterMode = '';
let srcHistoryLoaded = false;
let srcMigToastShown = false;
const SRC_EXPIRING_DAYS = 30;
const SRC_CACHE_KEY = 'st_src_chart_cache';

function srcEsc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function srcParseDay(iso) {
  if (iso instanceof Date && !isNaN(iso.getTime())) {
    return new Date(iso.getFullYear(), iso.getMonth(), iso.getDate());
  }
  if (!iso || typeof iso !== 'string') return null;
  const m = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function srcToday() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}

function srcIsoFromValue(v) {
  if (!v) return null;
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
  }
  const d = v instanceof Date ? v : srcParseDay(String(v));
  if (!d || isNaN(d.getTime())) {
    const parsed = new Date(v);
    if (isNaN(parsed.getTime())) return null;
    return srcIsoFromValue(new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
  }
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + mo + '-' + day;
}

function srcAddDays(iso, days) {
  const d = srcParseDay(iso);
  if (!d) return null;
  d.setDate(d.getDate() + Number(days || 0));
  return srcIsoFromValue(d);
}

function srcNormalizeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function srcStockpileKey(name) {
  return srcNormalizeName(name).toLowerCase();
}

const ST_REFERENCE_PROJECT_CACHE = 'st_reference_project_cache';
const ST_PROJECTS_PICKER_CACHE = 'st_projects_picker_cache';

function srcNormRefText(s) {
  return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').toLowerCase();
}

function srcProjectCardName(p) {
  if (!p) return '';
  return String(p.road || p.description || p.contractor || '').trim();
}

function srcProjectNameForRef(p) {
  if (!p) return '';
  const road = String(p.road || '').trim();
  if (road) return road;
  return String(p.description || '').trim();
}

function srcContractsEqual(a, b) {
  return srcNormRefText(a) !== '' && srcNormRefText(a) === srcNormRefText(b);
}

function srcWriteReferenceProjectCache(project) {
  if (!project) return;
  try {
    localStorage.setItem(ST_REFERENCE_PROJECT_CACHE, JSON.stringify({
      id: project.id,
      contract: project.contract,
      name: srcProjectCardName(project) || srcProjectNameForRef(project)
    }));
  } catch (e) {}
}

function srcReadReferenceProjectCache() {
  try {
    const raw = localStorage.getItem(ST_REFERENCE_PROJECT_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.id == null) return null;
    return parsed;
  } catch (e) { return null; }
}

function srcWriteProjectsPickerCache(projects) {
  try {
    const rows = (projects || []).filter(p => p && !p.deleted_at).map(p => ({
      id: p.id,
      contract: p.contract,
      name: srcProjectCardName(p),
      road: p.road,
      description: p.description,
      contractor: p.contractor
    }));
    localStorage.setItem(ST_PROJECTS_PICKER_CACHE, JSON.stringify({ at: new Date().toISOString(), rows }));
  } catch (e) {}
}

function srcReadProjectsPickerCache() {
  try {
    const raw = localStorage.getItem(ST_PROJECTS_PICKER_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch (e) { return null; }
}

function srcFindReferenceProject(projects) {
  const live = (projects || []).filter(p => p && !p.deleted_at);
  const nameHits = live.filter(p => srcNormRefText(srcProjectNameForRef(p)) === 'reference');
  const contractHits = live.filter(p => srcNormRefText(p.contract) === 'reference');
  const moreMsg = 'More than one Reference project — ask the office';
  if (nameHits.length > 1) {
    return { project: null, ambiguous: true, message: moreMsg };
  }
  if (nameHits.length === 1) {
    const other = contractHits.find(p => p.id !== nameHits[0].id);
    if (other) {
      console.warn('Reference project: name match and contract match point at different rows; preferring name match');
    }
    if (typeof srcWriteReferenceProjectCache === 'function') srcWriteReferenceProjectCache(nameHits[0]);
    return { project: nameHits[0], ambiguous: false, message: null };
  }
  if (contractHits.length > 1) {
    return { project: null, ambiguous: true, message: moreMsg };
  }
  if (contractHits.length === 1) {
    if (typeof srcWriteReferenceProjectCache === 'function') srcWriteReferenceProjectCache(contractHits[0]);
    return { project: contractHits[0], ambiguous: false, message: null };
  }
  return { project: null, ambiguous: false, message: null };
}

function srcSampleIsUnderReference(sample, refProject) {
  if (!sample || !refProject) return false;
  return srcContractsEqual(sample.contract, refProject.contract);
}
function srcDefaultMaterials() {
  return [
    { id: '209B',             name: '209B',             default_days: 90 },
    { id: '209C',             name: '209C',             default_days: 90 },
    { id: 'GABC',             name: 'GABC',             default_days: 90 },
    { id: 'Crushed Concrete', name: 'Crushed Concrete', default_days: 90 },
    { id: 'Millings',         name: 'Millings',         default_days: 90 },
    { id: '#3',               name: '#3',               default_days: 90 },
    { id: '#8',               name: '#8',               default_days: 90 },
    { id: '#57',              name: '#57',              default_days: 90 },
    { id: 'CBF',              name: 'CBF',              default_days: 90 },
    { id: 'CBF Light',        name: 'CBF Light',        default_days: 90 },
    { id: 'Fine',             name: 'Fine',             default_days: 90 },
  ];
}

function srcEnsureMaterialsLoaded() {
  if (typeof srcMaterials === 'undefined' || !srcMaterials || !srcMaterials.length) {
    srcMaterials = srcDefaultMaterials();
    return srcMaterials;
  }
  if (!srcMaterials.some(m => m.id === 'Fine' || m.name === 'Fine')) {
    srcMaterials.push({ id: 'Fine', name: 'Fine', default_days: 90 });
  }
  return srcMaterials;
}

function srcResolveMaterial(raw) {
  const trimmed = String(raw || '').trim();
  srcEnsureMaterialsLoaded();
  const hit = srcMaterials.find(m =>
    String(m.id).toLowerCase() === trimmed.toLowerCase()
    || String(m.name).toLowerCase() === trimmed.toLowerCase()
  );
  if (hit) return hit.id;
  srcMaterials.push({ id: trimmed, name: trimmed, default_days: 90 });
  try { localStorage.setItem('src_materials', JSON.stringify(srcMaterials)); } catch (e) {}
  return trimmed;
}

function srcIsMissingCol(err) {
  const m = String((err && (err.message || err.details || err.hint)) || err || '');
  const c = String((err && err.code) || '');
  return c === 'PGRST204' || c === '42703'
    || /could not find the '?(source|sample_id|stockpile_key)'? column/i.test(m)
    || /column .*?(source|sample_id|stockpile_key).*does not exist/i.test(m);
}

function srcIsRlsError(err) {
  const c = String((err && err.code) || '');
  const m = String((err && err.message) || '');
  return c === '42501' || c === 'PGRST301' || /permission denied|row-level security|not allowed/i.test(m);
}

function srcHistoryMissing(err) {
  const m = String((err && (err.message || err.details || err.hint)) || err || '');
  const c = String((err && err.code) || '');
  return c === 'PGRST205' || c === '42P01' || /PGRST205|42P01|does not exist|relation .*approved_source_history/i.test(m);
}

function srcToastMigrationOnce() {
  if (srcMigToastShown) return;
  srcMigToastShown = true;
  showToast('Run migration 20261212_source_supply_hardening.sql', 'error');
}

async function srcWriteApprovedSource(op, payload, id) {
  let result;
  if (op === 'update') result = await db.from('approved_sources').update(payload).eq('id', id);
  else result = await db.from('approved_sources').insert(payload);
  if (result && result.error && srcIsMissingCol(result.error)) {
    srcToastMigrationOnce();
    const slim = Object.assign({}, payload);
    delete slim.sample_id;
    delete slim.source;
    if (op === 'update') result = await db.from('approved_sources').update(slim).eq('id', id);
    else result = await db.from('approved_sources').insert(slim);
  }
  return result || { error: null };
}

function srcCacheWrite(rows) {
  try {
    localStorage.setItem(SRC_CACHE_KEY, JSON.stringify({
      at: new Date().toISOString(),
      rows: (rows || []).map(r => ({
        stockpile_location: r.stockpile_location,
        material_type: r.material_type,
        status: r.status,
        sample_date: r.sample_date,
        expire_date: r.expire_date
      }))
    }));
  } catch (e) {}
}

function srcCacheRead() {
  try {
    const raw = localStorage.getItem(SRC_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows)) return null;
    return parsed;
  } catch (e) { return null; }
}

function srcCacheDay(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
}

function srcMd(iso) {
  const d = srcParseDay(iso);
  if (!d) return '';
  return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0');
}

function srcMdy(iso) {
  const d = srcParseDay(iso);
  if (!d) return '';
  return srcMd(iso) + '/' + d.getFullYear();
}

function srcStatusRank(st) {
  if (st === 'failed') return 0;
  if (st === 'expired') return 1;
  if (st === 'expiring') return 2;
  if (st === 'untested') return 3;
  if (st === 'approved') return 4;
  return 5;
}

function srcWorstForSource(rows) {
  let worst = null;
  (rows || []).forEach(r => {
    const st = srcGetStatus(r);
    if (!worst || srcStatusRank(st) < srcStatusRank(worst.status)) {
      worst = { status: st, row: r };
    }
  });
  return worst;
}

function srcSampleMatchesMaterial(sample, matId) {
  if (!sample) return false;
  const cat = String(sample.test_category || '').toLowerCase();
  const soil = matId === '209B' || matId === '209C' || matId === 'Fine';
  if (soil) return !cat || cat === 'soil' || cat === 'borrow';
  const aggMat = sample.material_type || (typeof AGG_TYPES !== 'undefined' && sample.agg_type && AGG_TYPES[sample.agg_type]
    ? AGG_TYPES[sample.agg_type].source_chart_material : '');
  if (aggMat && String(aggMat).toLowerCase() === String(matId).toLowerCase()) return true;
  return cat === 'aggregate';
}

async function srcLoad() {
  const savedMats = localStorage.getItem('src_materials');
  if (savedMats) {
    try { srcMaterials = JSON.parse(savedMats); } catch { srcMaterials = null; }
  }
  if (!srcMaterials || !srcMaterials.length) {
    srcMaterials = srcDefaultMaterials();
    localStorage.setItem('src_materials', JSON.stringify(srcMaterials));
  }
  srcEnsureMaterialsLoaded();
  const remoteMats = await sharedOfficeLoad('src_materials');
  if (remoteMats && Array.isArray(remoteMats.materials) && remoteMats.materials.length) {
    srcMaterials = remoteMats.materials;
    srcEnsureMaterialsLoaded();
    localStorage.setItem('src_materials', JSON.stringify(srcMaterials));
  } else if (srcMaterials.length) {
    sharedOfficeSave('src_materials', { materials: srcMaterials });
  }

  const { data, error } = await db.from('approved_sources').select('*').order('stockpile_location');
  if (error) {
    showToast('Error loading sources: ' + error.message, 'error');
    return;
  }

  srcData = data || [];
  srcCacheWrite(srcData);

  if (srcData.length === 0) {
    await srcSeedData();
    return;
  }

  srcBuildStockpiles();
  srcPopulateFilters();
  srcRestoreChartView();
  await srcLoadCompanyData();
  srcRender();
  if (typeof scLoadAll === 'function') scLoadAll().then(() => srcRefreshCompanyData());
}

async function srcRefreshCompanyData() {
  await srcLoadCompanyData();
  if (document.getElementById('appsources-view')?.classList.contains('active')) srcRender();
}

async function srcSeedData() {
  const recount = await db.from('approved_sources').select('id', { count: 'exact', head: true });
  if (!recount.error && (recount.count || 0) > 0) {
    const { data } = await db.from('approved_sources').select('*').order('stockpile_location');
    srcData = data || [];
    srcCacheWrite(srcData);
    srcBuildStockpiles();
    srcPopulateFilters();
    await srcLoadCompanyData();
    srcRender();
    return;
  }
  const batchSize = 25;
  for (let i = 0; i < SRC_SEED.length; i += batchSize) {
    const batch = SRC_SEED.slice(i, i + batchSize);
    let error;
    ({ error } = await db.from('approved_sources').upsert(batch, {
      onConflict: 'stockpile_key,material_type',
      ignoreDuplicates: true
    }));
    if (error && (error.code === '23505' || srcIsMissingCol(error) || /on conflict|stockpile_key/i.test(String(error.message || '')))) {
      for (const row of batch) {
        const ins = await db.from('approved_sources').insert(row);
        if (ins.error && ins.error.code !== '23505' && !/duplicate|unique/i.test(String(ins.error.message || ''))) {
          showToast('Seed error: ' + ins.error.message, 'error');
          return;
        }
      }
      error = null;
    } else if (error) {
      showToast('Seed error: ' + error.message, 'error');
      return;
    }
  }
  const { data } = await db.from('approved_sources').select('*').order('stockpile_location');
  srcData = data || [];
  srcCacheWrite(srcData);
  srcBuildStockpiles();
  srcPopulateFilters();
  await srcLoadCompanyData();
  srcRender();
}

function srcBuildStockpiles() {
  srcBustNameCache();
  const seen = new Set();
  srcStockpiles = [];
  srcData.forEach(r => {
    if (!seen.has(r.stockpile_location)) {
      seen.add(r.stockpile_location);
      srcStockpiles.push({ name: r.stockpile_location, source: r.source || '' });
    }
  });
  srcStockpiles.sort((a,b) => a.name.localeCompare(b.name));
}

function srcPopulateFilters() {
  const sel = document.getElementById('src-filter-mat');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">All Materials</option>' +
    srcMaterials.map(m => `<option value="${srcEsc(m.id)}">${srcEsc(m.name)}</option>`).join('');
  if (cur) sel.value = cur;
}

function srcGetStatus(record) {
  if (!record) return 'untested';
  if (record.status === 'failed') return 'failed';
  if (record.status === 'none_on_site') return 'none_on_site';
  if (record.status === 'untested' || record.status === 'pending') return 'untested';
  if (record.status === 'approved' && !record.expire_date) return 'untested';
  const exp = srcParseDay(record.expire_date);
  if (!exp) return record.status || 'untested';
  const today = srcToday();
  if (exp < today) return 'expired';
  const diff = Math.round((exp - today) / 86400000);
  if (diff <= SRC_EXPIRING_DAYS) return 'expiring';
  return 'approved';
}

const SRC_CELL_STYLE = {
  approved:     'background:rgba(34,197,94,0.15);color:#22c55e;border:1px solid rgba(34,197,94,0.3);',
  expiring:     'background:rgba(245,158,11,0.15);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);',
  expired:      'background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.3);',
  failed:       'background:rgba(99,102,241,0.15);color:#818cf8;border:1px solid rgba(99,102,241,0.3);',
  none_on_site: 'background:rgba(71,85,105,0.3);color:#64748b;border:1px solid rgba(71,85,105,0.4);',
  untested:     'background:rgba(15,23,42,0.5);color:#334155;border:1px solid rgba(30,41,59,0.4);',
};

const SRC_CELL_LABEL = {
  approved:     (r) => r.expire_date ? r.expire_date.slice(5).replace('-','/') : '✓',
  expiring:     (r) => r.expire_date ? '⚠ ' + r.expire_date.slice(5).replace('-','/') : '⚠',
  expired:      (r) => r.expire_date ? '✗ ' + r.expire_date.slice(5).replace('-','/') : '✗',
  failed:       () => 'FAILED',
  none_on_site: () => 'NONE',
  untested:     (r) => (r && r.status === 'approved' && !r.expire_date) ? 'needs date' : '—',
};

function srcSetFilterMode(mode) {
  srcFilterMode = mode || '';
  const clear = document.getElementById('src-clear-filter');
  if (clear) clear.style.display = srcFilterMode ? '' : 'none';
  srcRender();
}

function srcUpdateSummaryCounts() {
  let expired = 0, expiring = 0, failed = 0;
  const seenExp = new Set(), seenExpiring = new Set(), seenFail = new Set();
  (srcData || []).forEach(r => {
    const st = srcGetStatus(r);
    const key = r.stockpile_location;
    if (st === 'expired' && !seenExp.has(key)) { seenExp.add(key); expired++; }
    if (st === 'expiring' && !seenExpiring.has(key)) { seenExpiring.add(key); expiring++; }
    if (st === 'failed' && !seenFail.has(key)) { seenFail.add(key); failed++; }
  });
  const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
  set('src-count-expired', expired);
  set('src-count-expiring', expiring);
  set('src-count-failed', failed);
}

function srcRender() {
  const filterMat = document.getElementById('src-filter-mat')?.value || '';
  srcUpdateSummaryCounts();
  srcUpdateNoContactCount();
  srcUpdateChartSub();
  document.querySelectorAll('#appsources-view .srcx-view-btn').forEach(b => {
    const on = b.getAttribute('data-src-view') === srcChartView;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const clear = document.getElementById('src-clear-filter');
  if (clear) clear.style.display = srcFilterMode ? '' : 'none';
  const visibleMats = filterMat ? srcMaterials.filter(m => m.id === filterMat) : srcMaterials;
  const rows = srcFilteredStockpiles(visibleMats);
  srcRenderGrid(rows, visibleMats);
  srcRenderCards(rows, visibleMats);
}


// ════════════════════════════════════════════════════════════════
// CHART REDESIGN: company grouping, views, days-left flags, cards, print
// Reads source_companies / source_company_map / source_contacts directly
// (never another module's globals) and caches them for offline use.
// ════════════════════════════════════════════════════════════════
let srcChartView = 'company'; // 'company' | 'material' | 'flat'
let srcCoCompanies = [];
let srcCoMap = [];
let srcCoContacts = [];
let srcCoAvailable = false; // company tables loaded (live or from cache)
const SRC_CO_CACHE_KEY = 'st_src_company_chart_cache';
const SRC_VIEW_KEY = 'st_src_chart_view';
const SRC_UNASSIGNED = '__unassigned__';

function srcCoCacheWrite() {
  try {
    localStorage.setItem(SRC_CO_CACHE_KEY, JSON.stringify({ companies: srcCoCompanies, map: srcCoMap, contacts: srcCoContacts }));
  } catch (e) {}
}

function srcCoCacheRead() {
  try {
    const raw = localStorage.getItem(SRC_CO_CACHE_KEY);
    if (!raw) return false;
    const c = JSON.parse(raw);
    srcCoCompanies = Array.isArray(c.companies) ? c.companies : [];
    srcCoMap = Array.isArray(c.map) ? c.map : [];
    srcCoContacts = Array.isArray(c.contacts) ? c.contacts : [];
    srcCoAvailable = true;
    return true;
  } catch (e) { return false; }
}

async function srcLoadCompanyData() {
  if (typeof db === 'undefined' || !db || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    if (!srcCoAvailable) srcCoCacheRead();
    return;
  }
  try {
    const [cRes, mRes, tRes] = await Promise.all([
      db.from('source_companies').select('id,name,confirmed,active'),
      db.from('source_company_map').select('stockpile_key,stockpile_location,company_id,confirmed'),
      db.from('source_contacts').select('id,company_id,active'),
    ]);
    if (cRes.error || mRes.error || tRes.error) {
      if (!srcCoAvailable) srcCoCacheRead();
      return;
    }
    srcCoCompanies = cRes.data || [];
    srcCoMap = mRes.data || [];
    srcCoContacts = tRes.data || [];
    srcCoAvailable = true;
    srcCoCacheWrite();
  } catch (e) {
    if (!srcCoAvailable) srcCoCacheRead();
  }
}

function srcCompanyForPit(name) {
  if (!srcCoAvailable) return null;
  const key = srcStockpileKey(name);
  const hit = srcCoMap.find(m => m && (srcStockpileKey(m.stockpile_key) === key || srcStockpileKey(m.stockpile_location) === key));
  if (!hit) return null;
  return srcCoCompanies.find(c => c && String(c.id) === String(hit.company_id) && c.active !== false) || null;
}

function srcCompanyHasContact(companyId) {
  return srcCoContacts.some(c => c && String(c.company_id) === String(companyId) && c.active !== false);
}

function srcPitLabel(sp, company) {
  const name = String(sp.name || '');
  if (company) {
    const prefix = String(company.name || '').trim() + ' - ';
    if (name.toLowerCase().startsWith(prefix.toLowerCase()) && name.length > prefix.length) return name.slice(prefix.length).trim();
  }
  return name;
}

function srcSetChartView(view) {
  srcChartView = (view === 'material' || view === 'flat') ? view : 'company';
  try { localStorage.setItem(SRC_VIEW_KEY, srcChartView); } catch (e) {}
  srcRender();
}

function srcRestoreChartView() {
  try {
    const v = localStorage.getItem(SRC_VIEW_KEY);
    if (v === 'material' || v === 'flat' || v === 'company') srcChartView = v;
  } catch (e) {}
}

function srcRecFor(spName, matId) {
  return srcData.find(r => r.stockpile_location === spName && r.material_type === matId) || null;
}

function srcChipHtml(sp, m, opts) {
  const rec = srcRecFor(sp.name, m.id);
  const st = srcGetStatus(rec);
  const title = rec ? `Sample: ${rec.sample_date || '—'}\nExpires: ${rec.expire_date || '—'}\nSample No: ${rec.sample_no || '—'}${rec.notes ? '\nNotes: ' + rec.notes : ''}` : 'Untested — click to add';
  let main = '', sub = '';
  const md = rec && rec.expire_date ? srcMd(rec.expire_date) : '';
  if (st === 'approved') { main = '✓ ' + (md || '✓'); sub = 'expires'; }
  else if (st === 'expiring') { const d = srcDaysLeft(rec.expire_date); main = '⚠ ' + md; sub = 'in ' + d + 'd'; }
  else if (st === 'expired') { main = '✗ ' + (md || ''); main = main.trim(); sub = 'expired'; }
  else if (st === 'failed') { main = 'FAILED'; }
  else if (st === 'none_on_site') { main = 'NONE'; }
  else { main = (rec && rec.status === 'approved' && !rec.expire_date) ? 'needs date' : '—'; }
  const click = opts && opts.print ? '' : ` data-sp="${srcEsc(sp.name)}" data-mat="${srcEsc(m.id)}" onclick="srcOpenCell(this.getAttribute('data-sp'), this.getAttribute('data-mat'))" role="button" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click();}"`;
  return `<span class="src-chip src-st-${st}"${click} title="${srcEsc(title)}"><span class="src-chip-main">${srcEsc(main)}</span>${sub ? `<span class="src-chip-sub">${srcEsc(sub)}</span>` : ''}</span>`;
}

function srcMatRowVisible(sp, m) {
  const wantsUntested = (document.getElementById('src-filter-status')?.value === 'untested') || srcFilterMode === 'untested';
  return wantsUntested || srcGetStatus(srcRecFor(sp.name, m.id)) !== 'untested';
}

function srcFilteredStockpiles(visibleMats) {
  const search = (document.getElementById('src-search')?.value || '').trim().toLowerCase();
  const filterStatus = srcFilterMode || document.getElementById('src-filter-status')?.value || '';
  return srcStockpiles.filter(sp => {
    if (search) {
      const co = srcCompanyForPit(sp.name);
      const hay = (sp.name + ' ' + (sp.source || '') + ' ' + (co ? co.name : '')).toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (filterStatus) {
      return visibleMats.some(m => srcGetStatus(srcRecFor(sp.name, m.id)) === filterStatus);
    }
    return true;
  });
}

function srcCompanyGroups(rows) {
  const groups = new Map();
  rows.forEach(sp => {
    const co = srcCompanyForPit(sp.name);
    const id = co ? String(co.id) : SRC_UNASSIGNED;
    if (!groups.has(id)) groups.set(id, { id, name: co ? co.name : 'Unassigned', company: co, pits: [] });
    groups.get(id).pits.push(sp);
  });
  const out = Array.from(groups.values());
  out.sort((a, b) => {
    if (a.id === SRC_UNASSIGNED) return 1;
    if (b.id === SRC_UNASSIGNED) return -1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

function srcNoContactCount() {
  if (!srcCoAvailable) return null;
  const chartKeys = new Set(srcStockpiles.map(sp => srcStockpileKey(sp.name)));
  const onChart = new Set();
  srcCoMap.forEach(m => {
    if (m && (chartKeys.has(srcStockpileKey(m.stockpile_key)) || chartKeys.has(srcStockpileKey(m.stockpile_location)))) onChart.add(String(m.company_id));
  });
  return srcCoCompanies.filter(c => c && c.active !== false && onChart.has(String(c.id)) && !srcCompanyHasContact(c.id)).length;
}

function srcUpdateNoContactCount() {
  const el = document.getElementById('src-count-nocontact');
  if (!el) return;
  const n = srcNoContactCount();
  el.textContent = n == null ? '—' : String(n);
  const tile = document.getElementById('src-sum-nocontact');
  if (tile) tile.title = n == null ? 'Source companies are not set up yet. Opens Source Companies.' : 'Companies on the chart with no active contact on file. Opens Source Companies.';
}

function srcUpdateChartSub() {
  const el = document.getElementById('src-chart-sub');
  if (!el) return;
  const pits = srcStockpiles.length;
  const groups = srcCoAvailable ? srcCompanyGroups(srcStockpiles).filter(g => g.id !== SRC_UNASSIGNED).length : 0;
  el.textContent = pits + (pits === 1 ? ' source' : ' sources') + ' · ' + srcMaterials.length + ' materials' + (srcCoAvailable ? ' · ' + groups + (groups === 1 ? ' company' : ' companies') : '');
}

function srcGroupContactHtml(g) {
  if (!g.company || !srcCoAvailable) return '';
  if (srcCompanyHasContact(g.company.id)) return '';
  return '<span class="srcx-nocontact">No contact</span>';
}

function srcRenderGrid(rows, visibleMats) {
  const thead = document.getElementById('src-thead');
  const tbody = document.getElementById('src-tbody');
  if (!thead || !tbody) return;
  const grouped = srcChartView === 'company';
  thead.innerHTML = `<tr>
    <th class="srcx-th-name">${grouped ? 'SOURCE / PIT' : 'SOURCE / DEPOT'}</th>
    ${visibleMats.map(m => `<th class="srcx-th-mat">${srcEsc(m.name)}</th>`).join('')}
    <th class="srcx-th-act"><span class="srcx-sr">Actions</span></th>
  </tr>`;
  const cols = visibleMats.length + 2;
  const rowHtml = (sp, label) => {
    const cells = visibleMats.map(m => `<td class="srcx-td">${srcChipHtml(sp, m)}</td>`).join('');
    return `<tr class="srcx-row">
      <td class="srcx-td-name">
        <div class="srcx-pit">${srcEsc(label)}</div>
        ${sp.source ? `<div class="srcx-pit-src"><i class="lti lti-map-pin" aria-hidden="true"></i> ${srcEsc(sp.source)}</div>` : ''}
      </td>
      ${cells}
      <td class="srcx-td-act">
        <button type="button" class="srcx-del" data-sp="${srcEsc(sp.name)}" onclick="srcDeleteStockpile(this.getAttribute('data-sp'))" title="Remove source" aria-label="Remove source"><i class="lti lti-x" aria-hidden="true"></i></button>
      </td>
    </tr>`;
  };
  let html = '';
  if (srcChartView === 'company') {
    srcCompanyGroups(rows).forEach(g => {
      const n = g.pits.length;
      html += `<tr class="srcx-group${g.id === SRC_UNASSIGNED ? ' srcx-group-unassigned' : ''}"><th colspan="${cols}" scope="rowgroup"><span class="srcx-group-name">${srcEsc(g.name)}</span> <span class="srcx-group-count">${n} ${n === 1 ? 'pit' : 'pits'}</span> ${srcGroupContactHtml(g)}</th></tr>`;
      g.pits.forEach(sp => { html += rowHtml(sp, srcPitLabel(sp, g.company)); });
    });
  } else if (srcChartView === 'material') {
    thead.innerHTML = '<tr><th class="srcx-th-name">SOURCE / DEPOT</th><th class="srcx-th-mat srcx-th-left">COMPANY</th><th class="srcx-th-mat srcx-th-left">STATUS</th><th class="srcx-th-mat">SAMPLED</th><th class="srcx-th-mat">EXPIRES</th><th class="srcx-th-mat">SAMPLE NO.</th><th class="srcx-th-act"><span class="srcx-sr">Actions</span></th></tr>';
    visibleMats.forEach(m => {
      const pits = rows.filter(sp => srcMatRowVisible(sp, m));
      if (!pits.length) return;
      html += '<tr class="srcx-group"><th colspan="7" scope="rowgroup"><span class="srcx-group-name">' + srcEsc(m.name) + '</span> <span class="srcx-group-count">' + pits.length + (pits.length === 1 ? ' source' : ' sources') + '</span></th></tr>';
      pits.forEach(sp => {
        const co = srcCompanyForPit(sp.name);
        const rec = srcRecFor(sp.name, m.id);
        html += '<tr class="srcx-row">' +
          '<td class="srcx-td-name"><div class="srcx-pit">' + srcEsc(sp.name) + '</div>' + (sp.source ? '<div class="srcx-pit-src"><i class="lti lti-map-pin" aria-hidden="true"></i> ' + srcEsc(sp.source) + '</div>' : '') + '</td>' +
          '<td class="srcx-td srcx-td-left">' + (co ? srcEsc(co.name) : '<span class="srcx-muted">Unassigned</span>') + '</td>' +
          '<td class="srcx-td srcx-td-left">' + srcChipHtml(sp, m) + '</td>' +
          '<td class="srcx-td">' + srcEsc(rec && rec.sample_date ? srcMdy(rec.sample_date) : '\u2014') + '</td>' +
          '<td class="srcx-td">' + srcEsc(rec && rec.expire_date ? srcMdy(rec.expire_date) : '\u2014') + '</td>' +
          '<td class="srcx-td">' + srcEsc(rec && rec.sample_no ? rec.sample_no : '\u2014') + '</td>' +
          '<td class="srcx-td-act"><button type="button" class="srcx-del" data-sp="' + srcEsc(sp.name) + '" onclick="srcDeleteStockpile(this.getAttribute(\'data-sp\'))" title="Remove source" aria-label="Remove source"><i class="lti lti-x" aria-hidden="true"></i></button></td>' +
        '</tr>';
      });
    });
    tbody.innerHTML = html || '<tr><td colspan="7" class="srcx-empty">No sources match your filters</td></tr>';
    return;

  } else {
    rows.forEach(sp => { html += rowHtml(sp, sp.name); });
  }
  tbody.innerHTML = html || `<tr><td colspan="${cols}" class="srcx-empty">No sources match your filters</td></tr>`;
}

function srcCardChipHtml(sp, m) {
  const rec = srcRecFor(sp.name, m.id);
  const st = srcGetStatus(rec);
  if (st === 'untested' && !(rec && rec.status === 'approved' && !rec.expire_date)) return '';
  return `<span class="srcx-card-chipwrap"><span class="srcx-card-mat">${srcEsc(m.name)}</span>${srcChipHtml(sp, m)}</span>`;
}

function srcRenderCards(rows, visibleMats) {
  const el = document.getElementById('src-cards');
  if (!el) return;
  const pitHtml = (sp, label, mats) => {
    const chips = mats.map(m => srcCardChipHtml(sp, m)).join('');
    return `<div class="srcx-card-pit">
      <div class="srcx-card-pit-name">${srcEsc(label)}${sp.source ? ` <span class="srcx-pit-src">· ${srcEsc(sp.source)}</span>` : ''}</div>
      <div class="srcx-card-chips">${chips || '<span class="srcx-card-none">No approvals recorded</span>'}</div>
    </div>`;
  };
  let html = '';
  if (srcChartView === 'material') {
    visibleMats.forEach(m => {
      const pits = rows.filter(sp => srcMatRowVisible(sp, m));
      if (!pits.length) return;
      html += `<section class="srcx-card"><header class="srcx-card-hdr"><span class="srcx-group-name">${srcEsc(m.name)}</span> <span class="srcx-group-count">${pits.length} ${pits.length === 1 ? 'source' : 'sources'}</span></header>
        ${pits.map(sp => pitHtml(sp, sp.name, [m])).join('')}</section>`;
    });
  } else if (srcChartView === 'flat') {
    html = rows.map(sp => `<section class="srcx-card">${pitHtml(sp, sp.name, visibleMats)}</section>`).join('');
  } else {
    srcCompanyGroups(rows).forEach(g => {
      const n = g.pits.length;
      html += `<section class="srcx-card${g.id === SRC_UNASSIGNED ? ' srcx-group-unassigned' : ''}"><header class="srcx-card-hdr"><span class="srcx-group-name">${srcEsc(g.name)}</span> <span class="srcx-group-count">${n} ${n === 1 ? 'pit' : 'pits'}</span> ${srcGroupContactHtml(g)}</header>
        ${g.pits.map(sp => pitHtml(sp, srcPitLabel(sp, g.company), visibleMats)).join('')}</section>`;
    });
  }
  el.innerHTML = html || '<div class="srcx-empty">No sources match your filters</div>';
}

// ── Print / PDF (print or save as PDF only; never emailed) ─────────
function srcOpenPrintDialog() {
  const modal = document.getElementById('src-print-modal');
  if (!modal) return;
  const sel = document.getElementById('src-print-company');
  const groups = srcCompanyGroups(srcStockpiles);
  if (sel) {
    sel.innerHTML = groups.map(g => `<option value="${srcEsc(g.id)}">${srcEsc(g.name)} (${g.pits.length})</option>`).join('');
  }
  const cnt = document.getElementById('src-print-full-count');
  if (cnt) cnt.textContent = '(' + srcStockpiles.length + ' sources)';
  const full = modal.querySelector('input[name="src-print-scope"][value="full"]');
  if (full) full.checked = true;
  srcPrintScopeChanged();
  modal.style.display = 'flex';
}

function srcClosePrintDialog() {
  const modal = document.getElementById('src-print-modal');
  if (modal) modal.style.display = 'none';
}

function srcPrintScopeChanged() {
  const scope = document.querySelector('input[name="src-print-scope"]:checked')?.value || 'full';
  const sel = document.getElementById('src-print-company');
  if (sel) sel.disabled = scope !== 'company';
}

function srcPrintCellText(sp, m) {
  const rec = srcRecFor(sp.name, m.id);
  const st = srcGetStatus(rec);
  const md = rec && rec.expire_date ? srcMd(rec.expire_date) : '';
  if (st === 'approved') return { st, a: '✓ ' + md, b: '' };
  if (st === 'expiring') return { st, a: '⚠ ' + md, b: 'in ' + srcDaysLeft(rec.expire_date) + 'd' };
  if (st === 'expired') return { st, a: '✗ ' + md, b: 'expired' };
  if (st === 'failed') return { st, a: 'FAILED', b: '' };
  if (st === 'none_on_site') return { st, a: 'NONE', b: '' };
  return { st: 'untested', a: (rec && rec.status === 'approved' && !rec.expire_date) ? 'needs date' : '—', b: '' };
}

function srcBuildPrintHtml(companyId) {
  const mats = srcMaterials;
  let rows = srcStockpiles.slice();
  let subtitle = 'Full chart';
  let grouped = true;
  if (companyId) {
    const g = srcCompanyGroups(rows).find(x => x.id === String(companyId));
    rows = g ? g.pits : [];
    subtitle = (g ? g.name : 'Company') + ' only';
  }
  const groups = grouped ? srcCompanyGroups(rows) : [];
  const body = groups.map(g => {
    const head = `<tr class="srcp-group"><th colspan="${mats.length + 1}">${srcEsc(g.name)} <span>${g.pits.length} ${g.pits.length === 1 ? 'pit' : 'pits'}</span></th></tr>`;
    const pits = g.pits.map(sp => `<tr><td class="srcp-name">${srcEsc(srcPitLabel(sp, g.company))}${sp.source ? `<small>${srcEsc(sp.source)}</small>` : ''}</td>${mats.map(m => {
      const c = srcPrintCellText(sp, m);
      return `<td class="srcp-cell srcp-${c.st}"><b>${srcEsc(c.a)}</b>${c.b ? `<small>${srcEsc(c.b)}</small>` : ''}</td>`;
    }).join('')}</tr>`).join('');
    return head + pits;
  }).join('');
  const now = new Date();
  const dateStr = now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  return `<div class="srcp-page">
    <div class="srcp-head"><div><div class="srcp-kicker">Approved Sources</div><h1>Aggregate &amp; Borrow Approval Chart</h1><div class="srcp-sub">${srcEsc(subtitle)} · ${rows.length} ${rows.length === 1 ? 'source' : 'sources'}</div></div><div class="srcp-date">Printed ${srcEsc(dateStr)}</div></div>
    <table class="srcp-table"><thead><tr><th class="srcp-name">Source / pit</th>${mats.map(m => `<th>${srcEsc(m.name)}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="${mats.length + 1}">No sources</td></tr>`}</tbody></table>
    <div class="srcp-legend"><span><i class="srcp-approved">✓</i> Approved (expires)</span><span><i class="srcp-expiring">⚠</i> Expiring within 30 days</span><span><i class="srcp-expired">✗</i> Expired</span><span><i class="srcp-failed">FAILED</i></span><span><i class="srcp-none_on_site">NONE</i> None on site</span><span><i>—</i> Untested</span></div>
  </div>`;
}

function srcPrintChart() {
  const scope = document.querySelector('input[name="src-print-scope"]:checked')?.value || 'full';
  const sel = document.getElementById('src-print-company');
  const companyId = scope === 'company' && sel ? sel.value : '';
  const root = document.getElementById('src-print-root');
  if (!root) return;
  if (root.parentElement !== document.body) document.body.appendChild(root);
  root.innerHTML = srcBuildPrintHtml(companyId);
  srcClosePrintDialog();
  document.body.classList.add('src-printing');
  const cleanup = () => { document.body.classList.remove('src-printing'); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => { window.print(); setTimeout(cleanup, 60000); }, 50);
}

function srcOpenCell(stockpile, matId) {
  const rec = srcData.find(r => r.stockpile_location === stockpile && r.material_type === matId);
  const mat = srcMaterials.find(m => m.id === matId);
  srcModalCtx = { stockpile, matId, record_id: rec?.id || null, sample_id: rec?.sample_id || null };

  document.getElementById('src-modal-mat').textContent  = matId + (mat ? ` — ${mat.default_days}-day approval` : '');
  document.getElementById('src-modal-loc').textContent  = stockpile;
  document.getElementById('src-modal-sample-date').value = rec?.sample_date || '';
  document.getElementById('src-modal-expire-date').value = rec?.expire_date || '';
  document.getElementById('src-modal-status').value      = rec?.status || 'untested';
  document.getElementById('src-modal-sample-no').value   = rec?.sample_no || '';
  document.getElementById('src-modal-notes').value       = rec?.notes || '';

  const linkRow  = document.getElementById('src-modal-sample-link');
  const linkDesc = document.getElementById('src-modal-sample-desc');
  const viewBtn  = document.getElementById('src-modal-sample-view-btn');
  const sampleNo = rec?.sample_no || '';
  let linkedSample = null;
  if (rec?.sample_id && typeof allSamples !== 'undefined' && allSamples) {
    linkedSample = allSamples.find(s => s.id === rec.sample_id) || null;
  }
  if (!linkedSample && sampleNo && typeof allSamples !== 'undefined' && allSamples) {
    const matches = allSamples.filter(s => String(s.test_no) === String(sampleNo));
    const catMatches = matches.filter(s => srcSampleMatchesMaterial(s, matId));
    if (catMatches.length === 1) linkedSample = catMatches[0];
    else if (matches.length === 1 && srcSampleMatchesMaterial(matches[0], matId)) linkedSample = matches[0];
  }
  if (linkedSample && linkRow && linkDesc) {
    const dateStr = linkedSample.date_sampled || '';
    const matStr  = linkedSample.material_type || linkedSample.agg_type || '';
    linkDesc.textContent = `Test ${linkedSample.test_no}  ·  ${matStr}  ·  ${dateStr}`;
    linkRow.style.display = '';
    if (viewBtn) viewBtn.style.display = '';
    srcModalCtx.linkedSampleId = linkedSample.id;
  } else if (sampleNo && linkRow && linkDesc) {
    linkDesc.textContent = 'Sample no. ' + sampleNo + ' (not linked)';
    linkRow.style.display = '';
    if (viewBtn) viewBtn.style.display = 'none';
    if (srcModalCtx) srcModalCtx.linkedSampleId = null;
  } else if (linkRow) {
    linkRow.style.display = 'none';
    if (srcModalCtx) srcModalCtx.linkedSampleId = null;
  }

  const hist = document.getElementById('src-history-wrap');
  const histBody = document.getElementById('src-history-body');
  if (hist) { hist.open = false; hist.style.display = ''; }
  if (histBody) histBody.innerHTML = '';
  srcHistoryLoaded = false;

  const modal = document.getElementById('src-cell-modal');
  modal.style.display = 'flex';
}

function srcViewLinkedSample() {
  const id = srcModalCtx?.linkedSampleId;
  if (!id) return;
  srcCloseModal();
  switchView('soillab');
  setTimeout(() => slLoadSample(id), 200);
}

async function srcLoadHistory() {
  if (!srcModalCtx || srcHistoryLoaded) return;
  const wrap = document.getElementById('src-history-wrap');
  const body = document.getElementById('src-history-body');
  if (!body) return;
  body.textContent = 'Loading…';
  try {
    const { data, error } = await db.from('approved_source_history').select('*')
      .eq('stockpile_location', srcModalCtx.stockpile)
      .eq('material_type', srcModalCtx.matId)
      .order('changed_at', { ascending: false })
      .limit(10);
    if (error && srcHistoryMissing(error)) {
      if (wrap) wrap.style.display = 'none';
      return;
    }
    if (error) { body.textContent = ''; return; }
    srcHistoryLoaded = true;
    const rows = data || [];
    if (!rows.length) { body.textContent = 'No history yet.'; return; }
    body.innerHTML = rows.map(h => {
      const when = h.changed_at ? new Date(h.changed_at).toLocaleString() : '';
      const who = h.changed_by || '';
      const st = h.status || '';
      const exp = h.expire_date || '';
      return `<div style="padding:4px 0;border-bottom:1px solid var(--border);">${srcEsc(when)} · ${srcEsc(st)}${exp ? ' · exp ' + srcEsc(exp) : ''} · ${srcEsc(who)}</div>`;
    }).join('');
  } catch (e) {
    if (srcHistoryMissing(e)) {
      if (wrap) wrap.style.display = 'none';
      return;
    }
    body.textContent = '';
  }
}

function srcAutoExpire() {
  const sd = document.getElementById('src-modal-sample-date').value;
  if (!sd) return;
  const mat = srcMaterials.find(m => m.id === srcModalCtx?.matId);
  const days = mat?.default_days || 90;
  const exp = srcParseDay(sd);
  if (!exp) return;
  exp.setDate(exp.getDate() + days);
  const userDays = prompt(`How long is this result valid for?\nDefault for ${srcModalCtx?.matId || 'this material'} is ${days} days.`, days);
  if (userDays === null) {
    document.getElementById('src-modal-expire-date').value = srcIsoFromValue(exp);
    return;
  }
  const d = parseInt(userDays);
  if (isNaN(d) || d < 1) { showToast('Invalid number of days', 'error'); return; }
  const customExp = srcParseDay(sd);
  customExp.setDate(customExp.getDate() + d);
  document.getElementById('src-modal-expire-date').value = srcIsoFromValue(customExp);
  if (d !== days) showToast(`Validity set to ${d} days (default is ${days})`, 'info');
}

function srcCloseModal() {
  document.getElementById('src-cell-modal').style.display = 'none';
  srcModalCtx = null;
}

async function srcSaveCell() {
  if (!srcModalCtx) return;
  const { stockpile, matId, record_id } = srcModalCtx;
  const status = document.getElementById('src-modal-status').value;
  let sampleDate = document.getElementById('src-modal-sample-date').value || null;
  let expireDate = document.getElementById('src-modal-expire-date').value || null;
  if (status === 'approved') {
    if (!sampleDate) { showToast('Sample date required for approved status', 'error'); return; }
    sampleDate = srcIsoFromValue(sampleDate) || sampleDate;
    if (!expireDate) {
      const mat = srcMaterials.find(m => m.id === matId);
      expireDate = srcAddDays(sampleDate, mat?.default_days || 90);
      document.getElementById('src-modal-expire-date').value = expireDate || '';
    }
  }

  const payload = {
    stockpile_location: stockpile,
    material_type:      matId,
    sample_date:        sampleDate,
    expire_date:        expireDate,
    status:             status,
    sample_no:          document.getElementById('src-modal-sample-no').value || null,
    sample_id:          srcModalCtx.linkedSampleId || srcModalCtx.sample_id || null,
    notes:              document.getElementById('src-modal-notes').value || null,
    updated_by:         currentUser?.name || null,
    updated_at:         new Date().toISOString(),
  };

  let error;
  if (record_id) {
    ({ error } = await srcWriteApprovedSource('update', payload, record_id));
  } else {
    ({ error } = await srcWriteApprovedSource('insert', payload));
  }

  if (error) { showToast('Save failed: ' + error.message, 'error'); return; }

  const { data } = await db.from('approved_sources').select('*').order('stockpile_location');
  srcData = data || [];
  srcCacheWrite(srcData);
  srcBuildStockpiles();
  srcCloseModal();
  srcRender();
  showToast('Saved ✓', 'success');
}

function srcOpenAddStockpile() {
  document.getElementById('src-new-loc').value    = '';
  document.getElementById('src-new-source').value = '';
  document.getElementById('src-add-stockpile-modal').style.display = 'flex';
}
function srcCloseAddStockpile() {
  document.getElementById('src-add-stockpile-modal').style.display = 'none';
}
async function srcConfirmAddStockpile() {
  const loc = srcNormalizeName(document.getElementById('src-new-loc').value);
  if (!loc) { showToast('Source name required', 'error'); return; }
  const key = srcStockpileKey(loc);
  if (srcStockpiles.find(s => srcStockpileKey(s.name) === key)) {
    showToast('Source already exists (same name, ignoring extra spaces/case)', 'error'); return;
  }
  const { error } = await srcWriteApprovedSource('insert', {
    stockpile_location: loc,
    source:             document.getElementById('src-new-source').value.trim() || null,
    material_type:      srcMaterials[0]?.id || '209B',
    status:             'untested',
    updated_by:         currentUser?.name || null,
    updated_at:         new Date().toISOString(),
  });
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  const { data } = await db.from('approved_sources').select('*').order('stockpile_location');
  srcData = data || [];
  srcCacheWrite(srcData);
  srcBuildStockpiles();
  srcCloseAddStockpile();
  srcRender();
  showToast(`${loc} added`, 'success');
}

async function srcDeleteStockpile(loc) {
  if (!confirm(`Remove source "${loc}" and all its approval records? History of those changes is kept.`)) return;
  const { error } = await db.from('approved_sources').delete().eq('stockpile_location', loc);
  if (error) { showToast('Error: ' + error.message, 'error'); return; }
  const { data } = await db.from('approved_sources').select('*').order('stockpile_location');
  srcData = data || [];
  srcCacheWrite(srcData);
  srcBuildStockpiles();
  srcRender();
  showToast(`${loc} removed`, 'success');
}

function srcManageMaterials() {
  srcRenderMatList();
  document.getElementById('src-mat-modal').style.display = 'flex';
}
function srcCloseMatModal() {
  document.getElementById('src-mat-modal').style.display = 'none';
  srcPopulateFilters();
  srcRender();
}
function srcRenderMatList() {
  const list = document.getElementById('src-mat-list');
  list.innerHTML = srcMaterials.map((m, i) => `
    <div style="display:flex;align-items:center;gap:8px;background:var(--card2);border-radius:6px;padding:8px 10px;">
      <div style="flex:1;font-family:var(--mono);font-size:11px;color:var(--text);">${srcEsc(m.name)}</div>
      <div style="font-size:10px;color:var(--muted);">${m.default_days}d</div>
      <button onclick="srcEditMatDays(${i})" style="background:none;border:none;color:var(--accent2);font-size:11px;cursor:pointer;font-family:var(--mono);">edit</button>
      <button onclick="srcRemoveMaterial(${i})" style="background:none;border:none;color:var(--red2);font-size:14px;cursor:pointer;"><i class="lti lti-x" aria-hidden="true"></i></button>
    </div>
  `).join('');
}
function srcEditMatDays(i) {
  const m = srcMaterials[i];
  const d = prompt(`Default validity days for "${m.name}":`, m.default_days);
  if (d === null) return;
  const n = parseInt(d);
  if (isNaN(n) || n < 1) { showToast('Invalid', 'error'); return; }
  srcMaterials[i].default_days = n;
  localStorage.setItem('src_materials', JSON.stringify(srcMaterials));
  sharedOfficeSave('src_materials', { materials: srcMaterials });
  srcRenderMatList();
}
function srcRemoveMaterial(i) {
  const m = srcMaterials[i];
  if (!confirm(`Remove material type "${m.name}"? This won't delete existing records.`)) return;
  srcMaterials.splice(i, 1);
  localStorage.setItem('src_materials', JSON.stringify(srcMaterials));
  sharedOfficeSave('src_materials', { materials: srcMaterials });
  srcRenderMatList();
}
function srcAddMaterial() {
  const name = document.getElementById('src-new-mat-name').value.trim();
  const days = parseInt(document.getElementById('src-new-mat-days').value) || 90;
  if (!name) { showToast('Name required', 'error'); return; }
  if (srcMaterials.find(m => m.name.toLowerCase() === name.toLowerCase())) {
    showToast('Already exists', 'error'); return;
  }
  srcMaterials.push({ id: name, name, default_days: days });
  localStorage.setItem('src_materials', JSON.stringify(srcMaterials));
  sharedOfficeSave('src_materials', { materials: srcMaterials });
  document.getElementById('src-new-mat-name').value = '';
  document.getElementById('src-new-mat-days').value = '90';
  srcRenderMatList();
  showToast(`${name} added`, 'success');
}

function srcCsvCell(val) {
  let s = val == null ? '' : String(val);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function srcDaysLeft(iso) {
  const exp = srcParseDay(iso);
  if (!exp) return '';
  return Math.round((exp - srcToday()) / 86400000);
}

function srcBuildCsv(rows) {
  const header = ['source', 'material', 'status', 'sample date', 'expire date', 'days left', 'sample no', 'notes'];
  const lines = [header.map(srcCsvCell).join(',')];
  (rows || []).forEach(r => {
    lines.push([
      r.stockpile_location || '',
      r.material_type || '',
      srcGetStatus(r),
      r.sample_date || '',
      r.expire_date || '',
      srcDaysLeft(r.expire_date),
      r.sample_no || '',
      r.notes || ''
    ].map(srcCsvCell).join(','));
  });
  return lines.join('\n');
}

function srcExportCsv() {
  let rows = srcData || [];
  if (srcFilterMode) rows = rows.filter(r => srcGetStatus(r) === srcFilterMode);
  const csv = srcBuildCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'approved-sources.csv';
  a.click();
}

let _srcNames = null;

async function srcGetSourceRows() {
  if (srcData && srcData.length > 0) {
    srcCacheWrite(srcData);
    return { rows: srcData, offlineFrom: null };
  }
  if (!db) {
    const cached = srcCacheRead();
    return cached ? { rows: cached.rows, offlineFrom: cached.at } : { rows: [], offlineFrom: null };
  }
  try {
    const { data, error } = await db.from('approved_sources')
      .select('stockpile_location,material_type,status,sample_date,expire_date')
      .order('stockpile_location');
    if (error) {
      if (srcIsRlsError(error)) return { rows: [], offlineFrom: null };
      const cached = srcCacheRead();
      if (cached) return { rows: cached.rows, offlineFrom: cached.at };
      return { rows: [], offlineFrom: null };
    }
    srcCacheWrite(data || []);
    return { rows: data || [], offlineFrom: null };
  } catch (e) {
    if (srcIsRlsError(e)) return { rows: [], offlineFrom: null };
    const cached = srcCacheRead();
    if (cached) return { rows: cached.rows, offlineFrom: cached.at };
    return { rows: [], offlineFrom: null };
  }
}

async function srcGetSourceNames() {
  if (_srcNames) return _srcNames;
  const { rows } = await srcGetSourceRows();
  const seen = new Set();
  _srcNames = (rows || [])
    .map(r => r.stockpile_location)
    .filter(n => n && !seen.has(n) && seen.add(n));
  _srcNames.sort((a,b) => a.localeCompare(b));
  return _srcNames;
}

function srcBustNameCache() { _srcNames = null; }

function srcBadgeLabel(worst) {
  const st = worst && worst.status;
  const exp = worst && worst.row && worst.row.expire_date;
  if (st === 'failed') return 'Failed';
  if (st === 'expired') return 'Expired ' + srcMd(exp);
  if (st === 'untested' || st === 'none_on_site') return 'No test';
  if (st === 'expiring' || st === 'approved') return 'Approved · exp ' + srcMd(exp);
  return 'No test';
}

function srcBadgeColor(st) {
  if (st === 'failed' || st === 'expired') return '#ef4444';
  if (st === 'expiring') return '#f59e0b';
  if (st === 'approved') return '#22c55e';
  return 'var(--muted)';
}

async function srcSuppliedBySearch(input) {
  const query = (input.value || '').toLowerCase().trim();
  const dropId = input.id + '_dropdown';
  const drop = document.getElementById(dropId);
  if (!drop) return;

  const { rows, offlineFrom } = await srcGetSourceRows();
  const byName = {};
  (rows || []).forEach(r => {
    if (!r.stockpile_location) return;
    (byName[r.stockpile_location] || (byName[r.stockpile_location] = [])).push(r);
  });
  let names = Object.keys(byName).sort((a,b) => a.localeCompare(b));
  const matches = query ? names.filter(n => n.toLowerCase().includes(query)) : names;

  if (!matches.length) { drop.style.display = 'none'; return; }

  const offlineNote = offlineFrom
    ? `<div style="padding:6px 12px;font-size:10px;color:var(--muted);">(offline copy from ${srcCacheDay(offlineFrom)})</div>`
    : '';
  drop.innerHTML = offlineNote + matches.map(n => {
    const worst = srcWorstForSource(byName[n]);
    const badge = srcBadgeLabel(worst);
    const color = srcBadgeColor(worst && worst.status);
    return `
    <div data-input="${srcEsc(input.id)}" data-name="${srcEsc(n)}" onclick="srcSuppliedBySelect(this.getAttribute('data-input'), this.getAttribute('data-name'))"
      style="padding:9px 12px;cursor:pointer;font-size:12px;color:var(--text);border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:8px;align-items:center;"
      onmouseover="this.style.background='rgba(196,124,42,0.1)'"
      onmouseout="this.style.background=''">
      <span>${srcEsc(n)}</span>
      <span style="font-family:var(--mono);font-size:10px;color:${color};white-space:nowrap;">${srcEsc(badge)}</span>
    </div>`;
  }).join('');
  drop.style.display = 'block';
}

function srcEnsureApprovalLine(input) {
  const id = input.id + '_src_status';
  let el = document.getElementById(id);
  if (!el && input.parentElement) {
    el = document.createElement('div');
    el.id = id;
    el.style.cssText = 'font-size:11px;margin-top:4px;font-family:var(--mono);';
    input.parentElement.appendChild(el);
  }
  return el;
}

function srcShowApprovalLine(input, name) {
  const el = srcEnsureApprovalLine(input);
  if (!el) return;
  const rows = (srcData || []).filter(r => srcStockpileKey(r.stockpile_location) === srcStockpileKey(name));
  const cached = !rows.length ? (srcCacheRead() || { rows: [] }) : null;
  const use = rows.length ? rows : (cached.rows || []).filter(r => srcStockpileKey(r.stockpile_location) === srcStockpileKey(name));
  if (!use.length) { el.textContent = ''; return; }
  const worst = srcWorstForSource(use);
  const st = worst.status;
  const mat = (worst.row && worst.row.material_type) || '';
  let text = 'Approval: ';
  let color = 'var(--muted)';
  if (st === 'expired') { text += 'expired ' + srcMdy(worst.row.expire_date) + ' for ' + mat; color = '#ef4444'; }
  else if (st === 'failed') { text += 'failed for ' + mat; color = '#ef4444'; }
  else if (st === 'expiring') { text += 'expiring ' + srcMdy(worst.row.expire_date) + ' for ' + mat; color = '#f59e0b'; }
  else if (st === 'approved') { text += 'approved until ' + srcMdy(worst.row.expire_date) + ' for ' + mat; color = '#22c55e'; }
  else { text += 'no test' + (mat ? ' for ' + mat : ''); }
  el.textContent = text;
  el.style.color = color;
}

function srcSuppliedBySelect(inputId, name) {
  const input = document.getElementById(inputId);
  if (input) {
    input.value = name;
    srcShowApprovalLine(input, name);
  }
  srcSuppliedByClose(inputId);
}

function srcSuppliedByClose(inputId) {
  const drop = document.getElementById(inputId + '_dropdown');
  if (drop) drop.style.display = 'none';
  const input = document.getElementById(inputId);
  if (input && input.value) srcShowApprovalLine(input, input.value);
}
// ── Auto-sync approved sources from approved report ──────────────
async function srcLoadProjectsForChart() {
  if (typeof allProjects !== 'undefined' && allProjects && allProjects.length) return allProjects;
  try {
    if (typeof db !== 'undefined' && db) {
      const { data, error } = await db.from('projects').select('id,contract,road,description,contractor,deleted_at');
      if (!error && data && data.length) {
        allProjects = data;
        if (typeof srcWriteProjectsPickerCache === 'function') srcWriteProjectsPickerCache(data);
        return data;
      }
    }
  } catch (e) {}
  const cached = typeof srcReadProjectsPickerCache === 'function' ? srcReadProjectsPickerCache() : null;
  if (cached && cached.rows && cached.rows.length) return cached.rows;
  return (typeof allProjects !== 'undefined' && allProjects) ? allProjects : [];
}

async function srcSyncFromSample(sample) {
  if (!sample) return;

  const projects = await srcLoadProjectsForChart();
  const refResult = typeof srcFindReferenceProject === 'function'
    ? srcFindReferenceProject(projects)
    : { project: null, ambiguous: false, message: null };
  let refProject = refResult && refResult.project;
  if (!refProject && !(refResult && refResult.ambiguous) && typeof srcReadReferenceProjectCache === 'function') {
    refProject = srcReadReferenceProjectCache();
  }

  const proj = (projects || []).find(p =>
    p.contract && sample && sample.contract &&
    String(p.contract).trim().toLowerCase() === String(sample.contract).trim().toLowerCase()
  );
  const tracksSource  = !!(proj && proj.track_sources);
  const pushToSources = !!(sample.push_to_sources);
  const syncToChartFlag = !!(sample.sync_to_chart);
  const tagged = !!(pushToSources || syncToChartFlag || tracksSource);

  if (refResult && refResult.ambiguous) {
    showToast(refResult.message || 'More than one Reference project — ask the office');
    return;
  }
  if (!refProject) {
    showToast('Source chart not updated: Reference project not found');
    return;
  }
  const underRef = typeof srcContractsEqual === 'function'
    ? srcContractsEqual(sample.contract, refProject.contract)
    : String(sample.contract || '').trim().toLowerCase() === String(refProject.contract || '').trim().toLowerCase();
  if (!underRef) {
    if (tagged) showToast('Source chart not updated: sample is not under the Reference project');
    return;
  }

  console.log('srcSyncFromSample firing — agg_type:', sample.agg_type,
    'supplied_by:', sample.supplied_by, 'sync_to_chart:', sample.sync_to_chart);

  const isAgg = sample.test_category === 'aggregate';
  const sourceName  = isAgg ? (sample.supplied_by || sample.source) : (sample.source || sample.supplied_by);
  const aggSpec = isAgg && sample.agg_type ? AGG_TYPES[sample.agg_type] : null;
  const materialRaw = (aggSpec?.source_chart_material)
    || sample.material_type
    || '';

  if (!sourceName || !materialRaw) {
    showToast('Source chart not updated: source or material is missing');
    return;
  }

  const material = srcResolveMaterial(materialRaw);
  const conforms = (typeof sampleReportConforms === 'function') ? sampleReportConforms(sample) : null;
  if (conforms === null) {
    showToast('Source chart not updated: report has no pass/fail yet');
    return;
  }
  const status = conforms === true ? 'approved' : 'failed';

  const sampleDate = srcIsoFromValue(sample.date_sampled || sample.test_date) || srcIsoFromValue(new Date());
  let expireDate = null;
  if (status === 'approved') {
    const mat = (typeof srcMaterials !== 'undefined' && srcMaterials)
      ? srcMaterials.find(m => m.id === material || m.name === material)
      : null;
    const days = (mat && mat.default_days != null && !isNaN(Number(mat.default_days)))
      ? Number(mat.default_days) : 90;
    expireDate = srcAddDays(sampleDate, days);
  }

  const key = srcStockpileKey(sourceName);
  const payload = {
    stockpile_location: srcNormalizeName(sourceName),
    material_type:      material,
    sample_date:        sampleDate,
    expire_date:        expireDate,
    status:             status,
    sample_no:          String(sample.test_no || ''),
    sample_id:          sample.id || null,
    notes:              sample.special_requests || null,
    updated_by:         currentUser?.name || 'System',
    updated_at:         new Date().toISOString(),
  };

  let existing = null;
  let findErr = null;
  const found = await db.from('approved_sources').select('id')
    .eq('stockpile_key', key)
    .eq('material_type', material)
    .limit(1);
  existing = found && found.data;
  findErr = found && found.error;
  if (findErr && srcIsMissingCol(findErr)) {
    const fallback = await db.from('approved_sources').select('id,stockpile_location,material_type')
      .eq('material_type', material);
    existing = (fallback.data || []).filter(r => srcStockpileKey(r.stockpile_location) === key);
  }

  let error;
  if (existing && existing.length > 0) {
    ({ error } = await srcWriteApprovedSource('update', payload, existing[0].id));
  } else {
    ({ error } = await srcWriteApprovedSource('insert', { ...payload, source: null }));
    if (error && (error.code === '23505' || /duplicate|unique/i.test(String(error.message || '')))) {
      let again = await db.from('approved_sources').select('id')
        .eq('stockpile_key', key)
        .eq('material_type', material)
        .limit(1);
      if (again.error && srcIsMissingCol(again.error)) {
        const fb = await db.from('approved_sources').select('id,stockpile_location,material_type')
          .eq('material_type', material);
        again = { data: (fb.data || []).filter(r => srcStockpileKey(r.stockpile_location) === key) };
      }
      if (again.data && again.data.length) {
        ({ error } = await srcWriteApprovedSource('update', payload, again.data[0].id));
      }
    }
  }

  if (error) {
    console.warn('srcSyncFromSample error:', error.message);
    showToast('Source chart could not be updated: ' + (error.message || error), 'error');
  } else {
    const detail = status === 'approved' ? ('approved until ' + expireDate) : 'failed';
    showToast('Source chart: ' + srcNormalizeName(sourceName) + ' · ' + material + ' ' + detail);
    if (typeof srcData !== 'undefined' && srcData && srcData.length > 0) {
      const { data: refreshed } = await db.from('approved_sources').select('*').order('stockpile_location');
      if (refreshed) { srcData = refreshed; srcCacheWrite(srcData); srcBuildStockpiles(); }
    }
  }
}

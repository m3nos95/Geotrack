/* ============================================================
   R-18 AASHTO COMPLIANCE MODULE — Supabase-backed
   Integrated into LabTrak. All internal vars are IIFE-scoped.
   Public API: window.r18Init(), window.r18_state, window.r18_XXX
   ============================================================ */
(function() {

/* ============================================================
   R18 COMPLIANCE MANAGER — v2
   Single file. IndexedDB + repository pattern. Print-to-PDF.
   ============================================================ */

/* ---------- UTILS ---------- */
const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) + ' ' + new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '—';
const fmtDateShort = (iso) => iso ? new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
const fmtDateInput = (iso) => iso ? new Date(iso).toISOString().slice(0, 10) : '';
const initials = (name) => (name || '?').split(/\s+/).map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const escapeHtml = (s) => s == null ? '' : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const daysFromNow = (iso) => { if (!iso) return null; const d = (new Date(iso) - Date.now()) / 86400000; return Math.round(d); };
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addFrequency = (fromIso, value, unit) => {
  const d = new Date(fromIso || Date.now());
  const v = Number(value) || 1;
  if (unit === 'days') d.setDate(d.getDate() + v);
  else if (unit === 'weeks') d.setDate(d.getDate() + v * 7);
  else if (unit === 'months') d.setMonth(d.getMonth() + v);
  else if (unit === 'years') d.setFullYear(d.getFullYear() + v);
  return d.toISOString();
};
const freqLabel = (value, unit) => {
  const v = Number(value) || 1;
  const u = { days: 'day', weeks: 'week', months: 'month', years: 'year' }[unit] || unit;
  return v === 1 ? `Every ${u}` : `Every ${v} ${u}s`;
};
const PROCEDURE_TYPES = [
  { id: 'calibration', label: 'Calibration' },
  { id: 'check', label: 'Check' },
  { id: 'standardization', label: 'Standardization' },
  { id: 'maintenance', label: 'Maintenance' },
];
const PROCEDURE_TYPE_LABEL = Object.fromEntries(PROCEDURE_TYPES.map(t => [t.id, t.label]));
const DUE_BUCKETS = [
  { id: 'past_due', label: 'Past Due', min: -9999, max: -1, danger: true },
  { id: 'this_week', label: 'Due This Week', min: 0, max: 7 },
  { id: 'next_week', label: 'Next Week', min: 8, max: 14 },
  { id: 'week_3', label: '3 Weeks', min: 15, max: 21 },
  { id: 'week_4', label: 'Due in 4 Weeks', min: 22, max: 28 },
];
function proceduresForEquipment(equipmentId) {
  return state.procedures.filter(p => p.equipmentId === equipmentId && p.active !== false);
}
function dueBucketForProcedure(proc) {
  const days = daysFromNow(proc.nextDueAt);
  if (days == null) return null;
  return DUE_BUCKETS.find(b => days >= b.min && days <= b.max) || null;
}
function bucketedProcedures() {
  const active = state.procedures.filter(p => p.active !== false && p.nextDueAt);
  const buckets = Object.fromEntries(DUE_BUCKETS.map(b => [b.id, []]));
  for (const p of active) {
    const b = dueBucketForProcedure(p);
    if (b) buckets[b.id].push(p);
  }
  for (const id of Object.keys(buckets)) {
    buckets[id].sort((a, b) => new Date(a.nextDueAt) - new Date(b.nextDueAt));
  }
  return buckets;
}
function equipmentById(id) { return (state.equipment || []).find(e => e && e.id === id); }
function qmCompletionStats() {
  const editable = state.sections.filter(s => s.contentType !== 'header');
  const complete = editable.filter(s => {
    if (!s.content) return false;
    if (typeof s.content === 'string') return s.content.trim().length > 0;
    if (s.contentType === 'address') return !!(s.content.street || s.content.city);
    return true;
  });
  const pct = editable.length ? Math.round((complete.length / editable.length) * 100) : 0;
  return { complete: complete.length, incomplete: editable.length - complete.length, total: editable.length, pct };
}
function approachingProcedures() {
  return state.procedures.filter(p => p.active !== false && p.nextDueAt).filter(p => {
    const d = daysFromNow(p.nextDueAt);
    return d != null && d >= 0 && d <= 28;
  }).sort((a, b) => new Date(a.nextDueAt) - new Date(b.nextDueAt));
}
function dashboardDueItemHtml(proc) {
  const eq = equipmentById(proc.equipmentId);
  const days = daysFromNow(proc.nextDueAt);
  const dateStr = fmtDateShort(proc.nextDueAt);
  const subType = eq?.modelNumber || eq?.manufacturer || PROCEDURE_TYPE_LABEL[proc.procedureType] || '';
  return `
    <div class="r18-widget-item" onclick="r18_openCompleteProcedureModal('${proc.id}')">
      <div class="text-sm font-medium ink">${escapeHtml(eq?.name || 'Equipment')}${subType ? ` (${escapeHtml(subType)})` : ''}</div>
      <div class="text-xs ink-2 mt-0.5">Procedure: ${escapeHtml(proc.name)}</div>
      <div class="text-xs ink-3 mono mt-0.5">${dateStr}${days != null && days < 0 ? ' · <span style="color:#b91c1c">past due</span>' : ''}</div>
    </div>`;
}
function procedureRowHtml(proc, opts = {}) {
  const eq = equipmentById(proc.equipmentId);
  const days = daysFromNow(proc.nextDueAt);
  const overdue = days != null && days < 0;
  const dueSoon = days != null && days >= 0 && days <= 7;
  const badge = overdue ? '<span class="badge badge-danger">past due</span>'
    : dueSoon ? `<span class="badge badge-warn">${days}d</span>`
    : days != null ? `<span class="text-xs ink-3 mono">${fmtDateShort(proc.nextDueAt)}</span>` : '';
  const completeBtn = opts.showComplete !== false
    ? `<button class="btn btn-primary text-xs" onclick="event.stopPropagation(); r18_openCompleteProcedureModal('${proc.id}')">Complete</button>` : '';
  return `
    <div class="px-4 py-3 border-b border-line-2 last:border-0 flex items-center justify-between gap-3 ${opts.clickable ? 'hover:bg-paper-2 cursor-pointer' : ''}" ${opts.clickable ? `onclick="r18_openEquipmentDetail('${proc.equipmentId}')"` : ''}>
      <div class="flex-1 min-w-0">
        <div class="text-sm font-medium ink truncate">${escapeHtml(eq?.name || 'Equipment')} · ${escapeHtml(PROCEDURE_TYPE_LABEL[proc.procedureType] || proc.procedureType)}</div>
        <div class="text-xs ink-2 mt-0.5 truncate">${escapeHtml(proc.name)}${eq?.refId ? ' · Ref ' + escapeHtml(eq.refId) : ''}</div>
      </div>
      <div class="flex items-center gap-2 shrink-0">${badge}${completeBtn}</div>
    </div>`;
}

/* ======================================================
   R-18 SUPABASE REPOSITORY
   Tables: r18_labs, r18_sections, r18_revisions,
           r18_equipment, r18_reports, r18_users, r18_trainings,
           r18_test_methods, r18_procedures, r18_procedure_records, r18_form_templates
   ====================================================== */
const _r18toSnake = s => s.replace(/[A-Z]/g, c => '_' + c.toLowerCase());
const _r18toCamel = s => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());

function _r18rowToRec(row) {
  if (!row) return null;
  const rec = {};
  for (const [k, v] of Object.entries(row)) rec[_r18toCamel(k)] = v;
  return rec;
}
function _r18recToRow(record) {
  const row = {};
  for (const [k, v] of Object.entries(record)) row[_r18toSnake(k)] = v;
  return row;
}

class R18SupabaseRepository {
  _tbl(store) { return 'r18_' + store; }

  async getAll(store) {
    const { data, error } = await db.from(this._tbl(store)).select('*').order('created_at', { ascending: true });
    if (error) { console.error('R18 getAll', store, error); return []; }
    return (data || []).map(_r18rowToRec);
  }

  async get(store, id) {
    const { data, error } = await db.from(this._tbl(store)).select('*').eq('id', id).maybeSingle();
    if (error) { console.error('R18 get', store, error); return null; }
    return _r18rowToRec(data);
  }

  async put(store, record) {
    if (typeof ccrlAssessor === 'function' && ccrlAssessor()) {
      if (typeof showToast === 'function') showToast('CCRL assessors can look at R-18. They cannot change records.');
      return record;
    }
    const ts = new Date().toISOString();
    record.updatedAt = ts;
    if (!record.createdAt) record.createdAt = ts;
    const row = _r18recToRow(record);
    const { error } = await db.from(this._tbl(store)).upsert(row, { onConflict: 'id' });
    if (error) { console.error('R18 put', store, error); throw error; }
    return record;
  }

  async delete(store, id) {
    if (typeof ccrlAssessor === 'function' && ccrlAssessor()) {
      if (typeof showToast === 'function') showToast('CCRL assessors can look at R-18. They cannot change records.');
      return;
    }
    const { error } = await db.from(this._tbl(store)).delete().eq('id', id);
    if (error) { console.error('R18 delete', store, error); throw error; }
  }

  async query(store, indexName, value) {
    const col = _r18toSnake(indexName);
    const { data, error } = await db.from(this._tbl(store)).select('*').eq(col, value).order('created_at', { ascending: true });
    if (error) { console.error('R18 query', store, error); return []; }
    return (data || []).map(_r18rowToRec);
  }
}
const repo = new R18SupabaseRepository();

/* ---------- AASHTO R18 SEED TEMPLATE ---------- */
const R18_TEMPLATE = [
  { num: '5', title: 'Management Requirements', type: 'header' },
  { num: '5.1', title: 'Quality Management System (QMS)', type: 'header' },
  { num: '5.1.1', title: 'Provide Summary QMS Documents (i.e. Accreditation Certificate, Criteria Compliance Documents, etc.)', type: 'text', sync: true },
  { num: '5.1.2', title: 'Corporate Quality Manual (CQM)', type: 'text', edit: false },
  { num: '5.2.2', title: 'Policy for maintaining copies of standards', type: 'text', sync: true },
  { num: '5.3', title: 'Organization', type: 'header' },
  { num: '5.3.1', title: 'Company and Laboratory Legal Name and Address', type: 'address' },
  { num: '5.3.1.1', title: 'Parent or Subsidiary Relationships with other Organizations', type: 'text' },
  { num: '5.3.2', title: 'Ownership and Management Structure', type: 'positions' },
  { num: '5.3.3', title: 'Organizational Chart', type: 'chart' },
  { num: '5.4', title: 'Staff', type: 'header' },
  { num: '5.4.1', title: 'Position Descriptions', type: 'roles', edit: false },
  { num: '5.4.2', title: 'Biographical Sketches', type: 'bios' },
  { num: '5.4.3', title: 'Technical Manager and Individual Named in Their Absence', type: 'text', sync: true },
  { num: '5.4.4', title: 'QMS Management', type: 'text', sync: true },
  { num: '5.4.5', title: 'Technicians and Assigned Tests', type: 'techs', edit: false },
  { num: '5.5', title: 'Technician Training', type: 'header' },
  { num: '5.5.1', title: 'Procedure for Training Technicians', type: 'text' },
  { num: '5.6', title: 'Evaluating Technician Competency', type: 'header' },
  { num: '5.6.1', title: 'Procedure for Evaluating Staff Competency', type: 'text', sync: true },
  { num: '5.6.2', title: 'Training and Evaluation Report Records', type: 'training', edit: false },
  { num: '5.6.4', title: 'Certification Records', type: 'certs', edit: false, pdf: false },
  { num: '5.7', title: 'Customer Complaints', type: 'header' },
  { num: '5.7.1', title: 'Procedure for Handling Customer Complaints', type: 'text', sync: true },
  { num: '5.7.1.1', title: 'Customer Complaint Records', type: 'reports', report: 'customer_complaints', edit: false, pdf: false },
  { num: '5.8', title: 'Internal Audits', type: 'header' },
  { num: '5.8.1', title: 'Procedure for Conducting an Internal Audit', type: 'text', sync: true },
  { num: '5.8.4', title: 'Internal Audit Report Records', type: 'reports', report: 'internal_audits', edit: false },
  { num: '5.9', title: 'Management Reviews', type: 'header' },
  { num: '5.9.1', title: 'Procedure for Conducting a Management Review', type: 'text' },
  { num: '5.9.2', title: 'Completed Management Reviews', type: 'reports', report: 'management_reviews', edit: false, pdf: false },
  { num: '5.10', title: 'Corrective Action', type: 'header' },
  { num: '5.10.1', title: 'Procedure for Implementing Corrective Actions - Areas for corrective action implementation include: internal audits, customer complaints, equipment calibrations, standardizations, checks and maintainence, external assessments, and proficiency sample testing', type: 'text' },
  { num: '5.10.2', title: 'Corrective Action Records', type: 'corrective', report: 'corrective_actions', edit: false },
  { num: '5.11', title: 'Records Retention', type: 'header' },
  { num: '5.11.1', title: 'Policy and Procedure for Retention, Storage and Disposal of Records', type: 'text' },
  { num: '6', title: 'Technical Requirements', type: 'header' },
  { num: '6.1.1', title: 'Inventory List of Equipment', type: 'inventory', edit: false },
  { num: '6.2', title: 'General Equipment Procedures', type: 'header' },
  { num: '6.2.1', title: 'General procedure for ensuring the calibration, standardization, check, and maintenance are performed for all required equipment and measurement standards at the specified intervals.', type: 'text', sync: true },
  { num: '6.2.1.6', title: 'Provide Calibration Certificates - Establish the traceability of measurement standards or in-house equipment used for calibrations, standardizations, and checks.', type: 'text', sync: true },
  { num: '6.3', title: 'Procedures for Individual Pieces of Equipment', type: 'header' },
  { num: '6.3.1', title: 'List of Procedures', type: 'procedures', edit: false },
  { num: '6.5', title: 'Equipment Records', type: 'header' },
  { num: '6.5.1', title: 'Cal/Check/Standardization/Maintenance Records', type: 'records', edit: false },
  { num: '6.6', title: 'Sample and Test Specimen Management', type: 'header' },
  { num: '6.6.1', title: 'Procedure for storage, retention, and disposal of test samples.', type: 'text' },
  { num: '6.6.2', title: 'Procedure for identifying samples', type: 'text' },
  { num: '6.7', title: 'Test Records and Reports', type: 'header' },
  { num: '6.7.1', title: 'Methods used to produce test records and to prepare, check, and amend test reports.', type: 'text' },
  { num: '6.7.2', title: 'Verification of Test Records - Process', type: 'text' },
  { num: '6.8', title: 'Subcontracting', type: 'header' },
  { num: '6.8.1', title: 'Documentation describing polices followed by the laboratory relative to subcontracting and its procedure for selecting subcontractors and reporting of results', type: 'text' },
  { num: '6.9', title: 'Calibration Service Provider Selection', type: 'header' },
  { num: '6.9.1', title: 'Policy for Selecting Calibration Service Providers. Include the qualifications necessary to be considered an appropriate Calibration Service Provider.', type: 'text' },
  { num: '6.10', title: 'Assuring the Quality of Results', type: 'header' },
  { num: '6.10.1', title: 'Procedure for monitoring the validity of test results', type: 'text' },
  { num: '6.10.1.1', title: 'External Assessment Programs', type: 'text', sync: true },
  { num: '6.10.1.2', title: 'Proficiency Sample Program or Interlaboratory Comparison Testing', type: 'text' },
  { num: '6.10.1.3', title: 'Retesting of Retained Items', type: 'text', sync: true },
  { num: '6.10.2', title: 'Proficiency Sample Program or Interlaboratory Comparison Testing Records', type: 'psp', report: 'psp_reports', edit: false },
  { num: '6.10.2.1', title: 'External Assessment Program Records', type: 'assessments', report: 'external_assessments', edit: false, pdf: false },
  { num: '6.10.2.3', title: 'Retesting of Retained Items Records', type: 'text' },
];

const QM_DEFAULTS = {
  '5.1.1': 'The QMS is located in the Primary Lab.',
  '5.1.2': 'This lab does not have a Corporate Quality Manual.',
  '5.4.3': 'There is no one qualified in the organization to fill this role in their absence.',
  '5.5.1': `Soil and Aggregate Laboratory

Technician Training

1.0 Scope

This document outlines the training protocol for technicians performing soil and aggregate testing within the laboratory's AASHTO R 18-accredited quality system.

2.0 Reference

AASHTO R 18-23: Standard Recommended Practice for Establishing and Implementing a Quality Management System for Construction Materials Testing Laboratories

3.0 Training Process

New Technicians: Training is delivered by the Supervisor or certified EPS Technicians (if applicable). Technician certification is conducted by the Supervisor. On-site accreditation events may be used to assess competence.
Recertification: Technicians with less than 5 years of experience undergo annual recertification. Technicians with over 5 years of experience are recertified every two years.
Training Records: It is the responsibility of the Supervisor to maintain training records. Checklists used to determine competency are kept with this section.`,
  '5.6.1': `Procedure to Evaluate Staff Competency (AASHTO R18)

1.0 Scope:

This document outlines the procedure for evaluating the competency of technicians performing soil and aggregate testing within the laboratory's AASHTO R18-accredited quality system.

2.0 Reference:

AASHTO R18-23: Standard Recommended Practice for Establishing and Implementing a Quality Management System for Construction Materials Testing Laboratories.

3.0 Definitions:

Competency: Demonstrated ability to apply knowledge and skills to perform a test or task accurately and reliably. This includes understanding the test method, proper use of equipment, data analysis, and adherence to quality control procedures.

4.0 Training and Competency Evaluation Process:

4.1 New Technicians:

Training: New technicians will receive training on the relevant AASHTO test methods, laboratory procedures, equipment operation, and safety protocols. Training will be delivered by the Supervisor or certified EPS Technicians (if applicable).
Competency Evaluation: Following training, competency will be evaluated by the Supervisor using a combination of the following methods:
Direct Observation: The Supervisor will observe the technician performing the test(s) to ensure they follow the correct procedures and use equipment properly. A checklist may be used to document the observation.
Written/Oral Examination: The technician may be given a written or oral exam to assess their knowledge of the test method, related standards, and quality control requirements.
Practical Demonstration: The technician may be required to perform a "blind" or proficiency test to demonstrate their ability to obtain accurate and reliable results.

4.2 Recertification:

Frequency: Technicians with less than 5 years of experience undergo annual recertification. Technicians with over 5 years of experience are recertified every two years.
Competency Evaluation: Recertification will involve a review of the technician's performance, including review of recent test records, participation in proficiency testing programs (if applicable), observation of testing activities, and review of training records for any updates to procedures or standards.
Areas of Focus: Recertification may focus on areas where changes have occurred (new versions of AASHTO standards, new equipment, changes to lab procedures) or where performance has been less than ideal.

4.3 Training Records:

The Supervisor is responsible for maintaining training and competency evaluation records for all technicians. These records include the technician's name, test methods covered, dates of training and evaluations, results, the name of the evaluator, and any follow-up actions.

4.4 Addressing Unsatisfactory Performance:

If a technician's competency evaluation reveals unsatisfactory performance, the Supervisor will develop a plan to address the deficiencies. This may include additional training, closer supervision, or reassignment of duties. The plan and its outcomes will be documented.`,
  '5.7.1': 'This procedure is located in the Primary Labs QMS.',
  '5.10.1': `Procedure for Implementing Corrective Actions

1.0 Purpose

This procedure outlines the process for implementing corrective actions within the lab to address nonconformities and prevent their recurrence. It applies to internal audits, customer complaints, equipment calibrations, standardizations, checks and maintenance, external assessments, and proficiency sample testing.

2.0 Scope

This procedure covers identification, documentation, implementation, verification, and closeout of corrective actions for nonconformities identified within the laboratory's quality management system.

3.0 Definitions

Nonconformity: A deviation from documented requirements (a standard, procedure, specification, or regulatory requirement).
Corrective Action: Action taken to eliminate the cause of a nonconformity and prevent recurrence.
Root Cause: The underlying cause of a nonconformity.
Corrective Action Request: A document used to initiate and track the corrective action process.
Verification: Confirmation, through objective evidence, that the implemented corrective action is effective.

4.0 Responsibilities

The lab supervisor is responsible for the corrective action process, including review and approval, investigation of root causes, and verification of effectiveness. Assigned personnel implement the actions.

5.0 Procedure

5.1 Any staff member who identifies a nonconformity documents it immediately, including a description, location, objective evidence, potential impact, the reporter's name, and the date.
5.2 The supervisor initiates a corrective action request and assigns a tracking number.
5.3 The supervisor investigates the root cause and documents it.
5.4 A corrective action plan names the actions, the people responsible, and the target dates.
5.5 Assigned personnel implement the plan and record progress.
5.6 The supervisor verifies effectiveness by repeat testing, record review, internal audit, or performance monitoring.
5.7 When verification shows the action worked, the supervisor closes the request and files it.

6.0 Records

Nonconformance reports, corrective action requests, root cause notes, plans, and verification records are retained.

7.0 Training

Personnel involved in the corrective action process are trained on this procedure.`,
  '5.11.1': 'This procedure is located in the Primary Labs QMS.',
  '6.2.1': 'This procedure is located in the Primary Labs QMS.',
  '6.6.1': `1.0 Reference

AASHTO R 18-23: Standard Recommended Practice for Establishing and Implementing a Quality Management System for Construction Materials Testing Laboratories.

2.0 Sample Receipt and Logging

Soils arrive from either field projects (with Field Control Sample Cards) or soil borings (with boring ID tags). Field control samples require expedited testing (typically within 10 days). All samples are logged in central lab books with unique, annually reset test numbers. Logbooks are retained for 3 years. Fine aggregate samples are logged in the same manner. The Supervisor maintains a digital log for coarse aggregate samples.

3.0 Sample Testing and Reporting

Following testing, passing samples are discarded, while retained samples are stored in the drying room with a designated sample tag. The Supervisor then prepares and issues final reports reviewed by the Geotechnical Engineer, and maintains a database of all test results.`,
  '6.6.2': `1.0 Reference

AASHTO R 18-23: Standard Recommended Practice for Establishing and Implementing a Quality Management System for Construction Materials Testing Laboratories.

2.0 Sample Receipt and Logging

Soils arrive from either field projects (with Field Control Sample Cards) or soil borings (with boring ID tags). Field control samples require expedited testing (typically within 10 days). All samples are logged in central lab books with unique, annually reset test numbers. Logbooks are retained for 3 years. Fine aggregate samples are logged in the same manner. The Supervisor maintains a digital log for coarse aggregate samples.

3.0 Sample Testing and Reporting

Following testing, passing samples are discarded, while retained samples are stored in the drying room with a designated sample tag. The Supervisor then prepares and issues final reports reviewed by the Geotechnical Engineer, and maintains a database of all test results.`,
  '6.7.1': 'This procedure is located in the Primary Labs QMS.',
  '6.7.2': 'This procedure is located in Primary Labs QMS.',
  '6.10.1.2': 'This procedure is located in the Primary Labs QMS.',
};

/* Seed equipment for a fresh primary lab — drawn from the screenshots */
const SEED_EQUIPMENT_MEASUREMENT = [
  { name: 'A&E Traceable Stop Watch', refId: '12203962', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E Traceable',            refId: '151034',   manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E Calipers',             refId: '96290355', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E BBR #4 Weight',        refId: 'BBCK, BBCI, BBCL, BBCJ, B3E1, B3E2', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E BBR #4 Compliance Beam', refId: 'TK2558', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E BBR #4 Confidence Beam', refId: 'TN2710', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E BBR #3 Weight',        refId: '8F6E, 8F6H, 8F6G, 86VD, 86VE', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E Balance',              refId: 'C029724884', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'A&E Moisture Balance',     refId: 'B942439429', manufacturer: 'A&E', category: 'measurement_standard' },
  { name: 'CC Balance, Analytical',   refId: '52013-T133088', manufacturer: 'CC', category: 'measurement_standard' },
];
const SEED_EQUIPMENT_SOIL = [
  { name: 'Calipers',     modelNumber: 'Mit 6" Calipers',           refId: 'AMRL',    subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Grooving Tool',modelNumber: 'LL Grooving Tool',          refId: 'AMRL',    subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Hydrometer',   modelNumber: 'Hydrometer',                refId: '647194',  subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Oven',         modelNumber: '750F',                      refId: '750F',    subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Oven',         modelNumber: 'OV-720F',                   refId: 'OV-720F', subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Oven',         modelNumber: '11359',                     refId: '174601',  subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Pyc',     modelNumber: 'Soil Pycnometer',           refId: 'B',       subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Pyc',     modelNumber: 'Soil Pycnometer',           refId: 'C',       subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Pyc',     modelNumber: 'Soil Pycnometer',           refId: 'E',       subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Shakers', modelNumber: 'Soil Shakers',              refId: '25579',   subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Shakers', modelNumber: 'Soil Shakers',              refId: '10995',   subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Soil Sieve Nest', modelNumber: 'Upload #1',              refId: 'AMRL',    subLab: 'Soil Lab', category: 'lab_equipment' },
  { name: 'Thermometer',  modelNumber: 'Partial Imersion Thermometer', refId: '4350', subLab: 'Soil Lab', category: 'lab_equipment' },
];

/* ---------- APP STATE ---------- */
const state = {
  currentLabId: null,
  currentTab: 'dashboard',
  labs: [],
  sections: [],
  users: [],
  equipment: [],
  reports: [],
  trainings: [],
  procedures: [],
  procedureRecords: [],
  formTemplates: [],
  customFormsReady: null,
  editingSectionId: null,
  inventorySearch: '',
  inventoryList: 'all',
  inventoryCategory: 'all',
  inventoryPageSize: 10,
  inventoryPage: 1,
  inventorySelected: {},
  inventorySort: 'name',
  inventorySortDir: 'asc',
  inventorySubTab: 'lab_equipment',
  procedureHistoryMode: 'equipment',
  equipmentStatusFilter: 'in_service',
  procedureHistoryFilter: 'all',
  expandedSubLabs: {},
  trainingStep: 1,
  trainingSelectedUsers: [],
  trainingSubTab: 'people',
  methods: [],
  methodsColumns: null,
  rosterSection: 'all',
  rosterColumns: null,
  reportStatusFilter: 'completed',
  userFilter: 'active',
  reportSubtab: 'external_assessments',
  qmCollapsed: {},
  qmPage: {},
  qmQuery: {},
  qmPageSize: {},
};

const TABS = [
  { id: 'dashboard',         label: 'Dashboard',          icon: '▦' },
  { id: 'manage-lab',        label: 'Manage Lab',         icon: '▤' },
  { id: 'quality-manual',    label: 'Quality Manual',     icon: '★' },
  { id: 'inventory',         label: 'Inventory',          icon: '⊞' },
  { id: 'procedure-history', label: 'Procedure History',  icon: '≡' },
  { id: 'reports',           label: 'Reports',            icon: '⎙' },
  { id: 'roster',            label: 'Roster',             icon: '☺' },
  { id: 'org-chart',         label: 'Org Chart',          icon: '⌂' },
  { id: 'training-evals',    label: 'Training & Evals',   icon: '✓' },
];

/* ---------- UI HELPERS ---------- */
function r18Layer(id) {
  const el = document.getElementById(id);
  if (el && el.parentElement !== document.body) {
    el.classList.add('r18-app');
    document.body.appendChild(el);
  }
  return el;
}
const toast = (msg) => {
  const root = r18Layer('r18-toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 2400);
};

const showModal = (html, opts = {}) => {
  const root = r18Layer('r18-modal-root');
  const wideClass = opts.form ? 'modal-form' : (opts.wide ? 'modal-wide' : '');
  const sheetClass = opts.sheet ? ' sheet' : '';
  const drawerClass = opts.drawer ? ' drawer' : '';
  const dismiss = opts.lock ? '' : ' onclick="if(event.target===this)r18_closeModal()"';
  root.innerHTML = `<div class="modal-backdrop${sheetClass}${drawerClass}"${dismiss}><div class="modal ${wideClass}">${html}</div></div>`;
  if (opts.onMount) opts.onMount();
};
window.r18_closeModal = () => { document.getElementById('r18-modal-root').innerHTML = ''; };
const closeModal = () => window.r18_closeModal();

/* ---------- INIT ---------- */
let _r18_seeding = false;
let _r18_savingLab = false;
let _r18_programmaticLabSwitch = false;

async function init() {
  let labs = await repo.getAll('labs');
  if (labs.length === 0 && typeof ccrlAssessor === 'function' && ccrlAssessor()) {
    labs = [];
  } else if (labs.length === 0) {
    if (_r18_seeding) {
      while (_r18_seeding) await new Promise(r => setTimeout(r, 80));
      labs = await repo.getAll('labs');
    } else {
      _r18_seeding = true;
      try {
        const primary = await createLab({
          name: 'DelDOT Materials & Research',
          type: 'primary',
          address: { street: '800 Bay Road', city: 'Dover', state: 'DE', zip: '19903' },
        });
        const secondary = await createLab({
          name: 'Soil and Aggregate Lab',
          type: 'secondary',
          address: { street: '800 Bay Road', city: 'Dover', state: 'DE', zip: '19903' },
        });
        // Seed measurement standards on primary
        for (const eq of SEED_EQUIPMENT_MEASUREMENT) {
          await repo.put('equipment', { id: uuid(), labId: primary.id, ...eq, status: 'in_service', photo: null, lastCalibration: null, nextCalibration: null, notes: '' });
        }
        // Seed lab equipment on secondary
        for (const eq of SEED_EQUIPMENT_SOIL) {
          await repo.put('equipment', { id: uuid(), labId: secondary.id, ...eq, status: 'in_service', photo: null, lastCalibration: null, nextCalibration: null, notes: '' });
        }
        state.currentLabId = primary.id;
        labs = await repo.getAll('labs');
      } finally {
        _r18_seeding = false;
      }
    }
  }
  if (!state.currentLabId) {
    state.currentLabId = labs.find(l => l.type === 'primary')?.id || labs[0]?.id;
  }
  await refreshAll();
  renderTabs();
  renderView();
}

async function createLab({ name, type, address }) {
  const lab = {
    id: uuid(), name, type, address,
    inspection: { last: null, next: null },
    subscription: { start: null, end: null },
  };
  await repo.put('labs', lab);
  for (const tpl of R18_TEMPLATE) {
    await repo.put('sections', {
      id: uuid(), labId: lab.id, sectionNumber: tpl.num, title: tpl.title, contentType: tpl.type,
      content: tpl.type === 'address' ? { street: address?.street || '', city: address?.city || '', state: address?.state || '', zip: address?.zip || '' }
              : (tpl.type === 'header' ? null : (QM_DEFAULTS[tpl.num] || '')),
      isStandard: true, lastRevisedBy: 'System', lastRevisedAt: now(), syncedFromPrimary: false,
    });
  }
  return lab;
}

async function refreshAll() {
  const rawLabs = await repo.getAll('labs');
  const seenLabIds = new Set();
  state.labs = rawLabs.filter(l => {
    if (!l?.id || seenLabIds.has(l.id)) return false;
    seenLabIds.add(l.id);
    return true;
  });
  state.labs.sort((a, b) => (a.type === 'primary' ? -1 : 1) - (b.type === 'primary' ? -1 : 1));
  state.sections  = (await repo.query('sections', 'labId', state.currentLabId)).filter(Boolean).sort((a, b) => naturalSectionCompare(a.sectionNumber, b.sectionNumber));
  state.equipment = (await repo.query('equipment', 'labId', state.currentLabId)).filter(Boolean);
  state.reports   = (await repo.query('reports', 'labId', state.currentLabId)).filter(Boolean);
  state.users     = (await repo.query('users', 'labId', state.currentLabId)).filter(Boolean);
  state.procedures = (await repo.query('procedures', 'labId', state.currentLabId)).filter(Boolean);
  await loadFormTemplates();
  state.procedureRecords = (await repo.query('procedure_records', 'labId', state.currentLabId)).filter(Boolean)
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  // trainings cross-cut users
  const allTrainings = await repo.getAll('trainings');
  const userIds = new Set(state.users.map(u => u.id));
  state.trainings = (allTrainings || []).filter(t => t && userIds.has(t.userId));
  await loadMethodCatalog();

  const opts = state.labs.map(l =>
    `<option value="${l.id}" ${l.id === state.currentLabId ? 'selected' : ''}>${l.name} ${l.type === 'primary' ? '[PRIMARY]' : ''}</option>`
  ).join('');
  const _sw1 = document.getElementById('r18-lab-switcher');
  const _sw2 = document.getElementById('r18-lab-switcher-mob');
  if (_sw1) _sw1.innerHTML = opts;
  if (_sw2) _sw2.innerHTML = opts;
}

function naturalSectionCompare(a, b) {
  const pa = String(a == null ? '' : a).split('.').map(Number), pb = String(b == null ? '' : b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x !== y) return x - y;
  }
  return 0;
}

const _r18LabSw = document.getElementById('r18-lab-switcher');
const _r18LabSwMob = document.getElementById('r18-lab-switcher-mob');
if (_r18LabSw) _r18LabSw.addEventListener('change', e => {
  if (_r18_programmaticLabSwitch) return;
  switchLab(e.target.value);
});
if (_r18LabSwMob) _r18LabSwMob.addEventListener('change', e => {
  if (_r18_programmaticLabSwitch) return;
  switchLab(e.target.value);
});

async function switchLab(labId) {
  if (!labId || labId === state.currentLabId) return;
  state.currentLabId = labId;
  _r18_programmaticLabSwitch = true;
  try {
    await refreshAll();
    renderView();
  } finally {
    _r18_programmaticLabSwitch = false;
  }
}
window.r18_switchLab = switchLab;

/* ---------- TABS ---------- */
let _r18PaintedTab = null;

function paintR18Failure(err) {
  const root = document.getElementById('r18-view-root');
  const view = document.getElementById('r18-view');
  if (view) view.scrollTop = 0;
  if (!root) return;
  root.innerHTML = '<div class="stub-card" style="text-align:left;"><div class="r18-page-title" style="margin-bottom:8px;">' + escapeHtml(TABS.find(t => t.id === state.currentTab)?.label || 'R-18') + '</div><div>This section could not open. ' + escapeHtml(err && (err.message || String(err))) + '</div></div>';
}

function openR18Tab(tab) {
  if (!tab) return;
  state.currentTab = tab;
  const view = document.getElementById('r18-view');
  if (view) view.scrollTop = 0;
  renderTabs();
  try { renderView(); }
  catch (err) {
    console.error(err);
    paintR18Failure(err);
  }
}
window.r18_openTab = openR18Tab;

function r18NavIcon(id) {
  const icons = {
    dashboard: '<path d="M4 11.2 12 4l8 7.2"/><path d="M6.5 10.2V20h11V10.2"/><path d="M10 20v-4.5h4V20"/>',
    'manage-lab': '<path d="M10 3h4"/><path d="M11 3v6L7.2 19a1.7 1.7 0 0 0 1.6 2.4h6.4A1.7 1.7 0 0 0 16.8 19L13 9V3"/><path d="M8.4 15.2h7.2"/>',
    'quality-manual': '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5V7.5h4"/><path d="M9 12h6M9 15.5h6"/>',
    inventory: '<path d="M12 3.5 20 7.5 12 11.5 4 7.5Z"/><path d="M4 7.5v9L12 20.5"/><path d="M20 7.5v9L12 20.5"/><path d="M12 11.5v9"/>',
    'procedure-history': '<circle cx="12" cy="12" r="7.5"/><path d="M12 8v4.2l2.8 1.8"/>',
    reports: '<path d="M4 20h16"/><path d="M7 20V12"/><path d="M12 20V7"/><path d="M17 20v-6"/>',
    roster: '<circle cx="9" cy="8" r="2.4"/><path d="M4.8 18.5c.5-2.8 2.1-4.2 4.2-4.2s3.7 1.4 4.2 4.2"/><circle cx="16.4" cy="9" r="1.8"/><path d="M14.4 18.5c.3-2 1.4-3 2.6-3 1.2 0 2.1.8 2.5 2.2"/>',
    'org-chart': '<circle cx="12" cy="5" r="1.8"/><path d="M12 6.8v2.2M6.5 9h11M6.5 9v2.2M17.5 9v2.2"/><circle cx="6.5" cy="13.4" r="1.6"/><circle cx="17.5" cy="13.4" r="1.6"/><path d="M4.2 19.2c.3-1.6 1.2-2.5 2.3-2.5s2 .9 2.3 2.5M15.2 19.2c.3-1.6 1.2-2.5 2.3-2.5s2 .9 2.3 2.5"/>',
    'training-evals': '<path d="M2.8 10 12 5.2 21.2 10 12 14.8Z"/><path d="M6.8 12.2v3.4c0 .9 2.2 2.4 5.2 2.4s5.2-1.5 5.2-2.4v-3.4"/><path d="M21.2 10v5.2"/>',
  };
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[id] || '<path d="M5 12h14"/>'}</svg>`;
}
function r18RoleLabel(role) {
  const map = { admin: 'Administrator', primary_lab_manager: 'Lab manager', lab_manager: 'Lab manager', technician: 'Technician', tech: 'Technician' };
  return map[role] || (role ? String(role).replace(/_/g, ' ') : '');
}
function r18Initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
function pastDueProcedures() {
  return (state.procedures || []).filter(p => p && p.active !== false && daysFromNow(p.nextDueAt) != null && daysFromNow(p.nextDueAt) < 0);
}
function paintR18Banner() {
  const person = document.getElementById('r18-banner-person');
  const count = document.getElementById('r18-note-count');
  const user = (typeof currentUser !== 'undefined' && currentUser) ? currentUser : null;
  if (person) {
    person.innerHTML = user
      ? `<span class="r18-avatar">${escapeHtml(r18Initials(user.name))}</span><span><span class="r18-person-name">${escapeHtml(user.name || 'Signed in')}</span><span class="r18-person-role">${escapeHtml(r18RoleLabel(user.role))}</span></span>`
      : '';
  }
  if (count) {
    const n = pastDueProcedures().length;
    count.hidden = n === 0;
    count.textContent = n > 99 ? '99+' : String(n);
  }
}

window.r18_toggleMenu = (force) => {
  const app = document.querySelector('#r18-view .r18-app');
  if (!app) return;
  const open = typeof force === 'boolean' ? force : !app.classList.contains('r18-menu-open');
  app.classList.toggle('r18-menu-open', open);
  const btn = app.querySelector('.r18-menu-btn');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
};
window.r18_toggleNotes = () => {
  const panel = document.getElementById('r18-notes');
  if (!panel) return;
  if (!panel.hidden) { panel.hidden = true; return; }
  const rows = pastDueProcedures().slice(0, 8);
  panel.hidden = false;
  panel.innerHTML = rows.length
    ? rows.map(p => {
        const eq = equipmentById(p.equipmentId);
        return `<button type="button" class="r18-note-row" onclick="r18_openEquipmentDetail('${p.equipmentId}')"><span>${escapeHtml((eq && eq.name) || 'Equipment')}</span><span>${escapeHtml(p.name || 'Past due')}</span></button>`;
      }).join('')
    : '<div class="r18-note-empty">No past-due procedures.</div>';
};
function renderTabs() {
  const bar = document.getElementById('r18-tab-bar');
  if (!bar) return;
  bar.innerHTML = TABS.map(t => {
    const isActive = state.currentTab === t.id;
    return `<button type="button" data-tab="${t.id}" class="r18-tab-btn${isActive ? ' tab-active' : ''}">${r18NavIcon(t.id)}<span>${escapeHtml(t.label)}</span></button>`;
  }).join('');
  paintR18Banner();
  const nav = document.getElementById('r18-nav');
  if (nav && !nav._r18TabBound) {
    nav._r18TabBound = true;
    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn || !nav.contains(btn)) return;
      e.preventDefault();
      openR18Tab(btn.getAttribute('data-tab'));
      window.r18_toggleMenu(false);
    });
  }
}

/* ---------- VIEW ROUTER ---------- */
function renderView() {
  const root = document.getElementById('r18-view-root');
  if (!root) return;
  const tabChanged = state.currentTab !== _r18PaintedTab;
  _r18PaintedTab = state.currentTab;
  if (tabChanged) {
    const view = document.getElementById('r18-view');
    if (view) view.scrollTop = 0;
    root.scrollTop = 0;
  }
  const lab = (state.labs || []).find(l => l && l.id === state.currentLabId);
  if (!lab) { root.innerHTML = '<div class="stub-card">No lab selected.</div>'; return; }
  switch (state.currentTab) {
    case 'dashboard':         return renderDashboard(lab, root);
    case 'manage-lab':        return renderManageLab(lab, root);
    case 'quality-manual':    return renderQualityManual(lab, root);
    case 'inventory':         return renderInventory(lab, root);
    case 'procedure-history': return renderProcedureHistory(lab, root);
    case 'reports':           return renderReports(lab, root);
    case 'roster':            return renderRoster(lab, root);
    case 'org-chart':         return renderOrgChart(lab, root);
    case 'training-evals':    return renderTrainingEvals(lab, root);
  }
}

/* ====================================================================
   DASHBOARD
   ==================================================================== */
function renderDashboard(lab, root) {
  const buckets = bucketedProcedures();
  const pastDue = buckets.past_due;
  const approaching = approachingProcedures();
  const qm = qmCompletionStats();
  const recentCompletions = state.procedureRecords.slice(0, 8);

  root.innerHTML = `
    <h1 class="r18-page-title mb-6">Dashboard</h1>
    <div class="grid md:grid-cols-2 gap-4">
      <div class="r18-widget">
        <div class="r18-widget-hd danger"><span>Past Due</span><span>${pastDue.length}</span></div>
        <div class="r18-widget-bd">
          ${pastDue.length === 0 ? '<div class="r18-widget-empty">No past due procedures</div>' : pastDue.slice(0, 8).map(dashboardDueItemHtml).join('')}
        </div>
      </div>
      <div class="r18-widget">
        <div class="r18-widget-hd warn"><span>Approaching Deadlines</span><span>${approaching.length}</span></div>
        <div class="r18-widget-bd">
          ${approaching.length === 0 ? '<div class="r18-widget-empty">No approaching deadlines</div>' : approaching.slice(0, 8).map(dashboardDueItemHtml).join('')}
        </div>
      </div>
      <div class="r18-widget">
        <div class="r18-widget-hd primary"><span>QM Completion</span></div>
        <div class="r18-widget-bd" style="padding:16px;text-align:center;">
          <div class="r18-qm-gauge" style="--pct:${qm.pct}%"><span>${qm.pct}%</span></div>
          <div class="text-xs ink-2 uppercase tracking-wider mb-3">Complete</div>
          <div class="flex justify-center gap-6 text-sm">
            <div><strong class="ink">${qm.complete}</strong> <span class="ink-2">Complete</span><br><button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_openTab('quality-manual')">Open</button></div>
            <div><strong class="ink">${qm.incomplete}</strong> <span class="ink-2">Incomplete</span><br><button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_openTab('quality-manual')">Open</button></div>
          </div>
        </div>
      </div>
      <div class="r18-widget">
        <div class="r18-widget-hd neutral"><span>Completed Procedures</span><span>${recentCompletions.length}</span></div>
        <div class="r18-widget-bd">
          ${recentCompletions.length === 0 ? '<div class="r18-widget-empty">No items matched all selected filter criteria.</div>' : recentCompletions.map(r => {
            const proc = state.procedures.find(p => p.id === r.procedureId);
            const eq = equipmentById(r.equipmentId);
            return `<div class="r18-widget-item" onclick="r18_openProcedureRecordDetail('${r.id}')">
              <div class="text-sm font-medium ink">${escapeHtml(eq?.name || 'Equipment')}</div>
              <div class="text-xs ink-2">${escapeHtml(proc?.name || 'Procedure')} · ${fmtDateShort(r.completedAt)}</div>
            </div>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

/* ====================================================================
   MANAGE LAB
   ==================================================================== */
function renderManageLab(lab, root) {
  const rosterPeople = splitLabPeople().roster;
  const plmCount = rosterPeople.filter(u => u.role === 'primary_lab_manager').length;
  const activeCount = rosterPeople.length;
  const adminCards = [
    { title: 'Organizational Chart', desc: 'Each lab has its own chart, drawn from that lab’s roster. Drag people to change the structure. Remove someone here without deleting their roster card.', action: `r18_openTab('org-chart')` },
    { title: 'Equipment Procedures Admin', desc: 'Create and edit equipment procedures.', action: `r18_state.inventorySubTab='equipment_procedures';r18_openTab('inventory')` },
    { title: 'Procedure Forms', desc: 'Build the sheets techs fill in. Reuse one form on as many procedures as you need.', action: `r18_state.inventorySubTab='procedure_forms';r18_openTab('inventory')` },
    { title: 'Test Methods & Standard Designations Admin', desc: 'Accredited AASHTO methods this lab is certified to run. Training and evaluations are recorded against this list.', action: `r18_state.trainingSubTab='methods';r18_openTab('training-evals')` },
    { title: 'Measurement Standards', desc: 'View measurement standards calibration.', action: `r18_state.inventorySubTab='lab_equipment';r18_openTab('inventory')` },
    { title: 'Section Roster', desc: 'Current staff by section, with years of service and the methods they are certified for.', action: `r18_openTab('roster')` },
    { title: 'Outside Evaluators', desc: 'Identify third-party personnel who conduct lab evaluations.', action: `r18_openUserModal()`, add: true },
  ];

  root.innerHTML = `
    <h1 class="r18-page-title mb-6">Manage Lab</h1>
    <div class="grid lg:grid-cols-3 gap-6">
      <div class="r18-lab-sidebar">
        <h2>${escapeHtml(lab.name)}</h2>
        <div class="text-sm ink-2 mb-4">${escapeHtml(lab.address?.street || '')}<br>${escapeHtml(lab.address?.city || '')}, ${escapeHtml(lab.address?.state || '')} ${escapeHtml(lab.address?.zip || '')}</div>
        <dl class="r18-lab-meta">
          <dt>Quality Standards</dt><dd>AASHTO R18</dd>
          <dt>Last Inspection</dt><dd>${fmtDateShort(lab.inspection?.last) || '—'}</dd>
          <dt>Next Inspection</dt><dd>${fmtDateShort(lab.inspection?.next) || '—'}</dd>
          <dt>Subscription</dt><dd>${fmtDateShort(lab.subscription?.start) || '—'} – ${fmtDateShort(lab.subscription?.end) || '—'}</dd>
          <dt>Users</dt><dd>${plmCount} Primary Lab Manager${plmCount === 1 ? '' : 's'} · ${activeCount} Active Users</dd>
          <dt>Assessors</dt><dd>0 Approved · 0 Requests</dd>
        </dl>
        <div class="flex gap-2 mt-4 flex-wrap">
          <button class="btn btn-primary text-xs" onclick="r18_openEditLabModal('${lab.id}')">Edit Lab Info</button>
          <button class="btn btn-ghost text-xs" onclick="r18_openAddLabModal()">+ New Lab</button>
          ${lab.type !== 'primary' ? `<button class="btn btn-danger text-xs" onclick="r18_deleteLabPrompt('${lab.id}')">Delete Lab</button>` : ''}
        </div>
      </div>
      <div class="lg:col-span-2 grid sm:grid-cols-2 gap-4">
        ${adminCards.map(c => `
          <div class="r18-admin-card">
            <h3>${escapeHtml(c.title)}</h3>
            <p>${escapeHtml(c.desc)}</p>
            <button class="btn btn-ghost text-xs" onclick="${c.action}">${c.add ? 'Add' : 'Open'}</button>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="card p-5 mt-6">
      <div class="text-sm font-semibold mb-3 ink">All Labs in System</div>
      <div class="space-y-2">
        ${state.labs.map(l => `
          <div class="flex items-center justify-between py-2 border-b border-line-2 last:border-0">
            <div class="flex items-center gap-3">
              <span class="badge ${l.type === 'primary' ? 'badge-primary' : 'badge-secondary'}">${l.type}</span>
              <span class="text-sm ${l.id === state.currentLabId ? 'font-semibold ink' : 'ink-2'}">${escapeHtml(l.name)}</span>
            </div>
            <div class="flex items-center gap-2">
              ${l.id !== state.currentLabId ? `<button class="btn btn-ghost text-xs" onclick="r18_switchLab('${l.id}')">Switch</button>` : '<span class="text-xs ink-2">Active</span>'}
              ${l.type !== 'primary' ? `<button class="btn btn-danger text-xs" onclick="r18_deleteLabPrompt('${l.id}')">Delete</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

window.r18_openEditLabModal = (id) => {
  const lab = state.labs.find(l => l.id === id);
  if (!lab) return;
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Edit Lab</h2>
      <div class="text-sm ink-2 mb-4">Update lab details, address, and inspection schedule.</div>
      <div class="grid gap-3">
        <div><label class="label">Lab Name</label><input class="input" id="elab-name" value="${escapeHtml(lab.name)}" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div class="col-span-2"><label class="label">Street</label><input class="input" id="elab-street" value="${escapeHtml(lab.address?.street || '')}" /></div>
          <div><label class="label">City</label><input class="input" id="elab-city" value="${escapeHtml(lab.address?.city || '')}" /></div>
          <div><label class="label">State</label><input class="input" id="elab-state" value="${escapeHtml(lab.address?.state || '')}" maxlength="2" /></div>
          <div><label class="label">Zip</label><input class="input" id="elab-zip" value="${escapeHtml(lab.address?.zip || '')}" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3 mt-2">
          <div><label class="label">Last Inspection</label><input type="date" class="input" id="elab-insp-last" value="${fmtDateInput(lab.inspection?.last)}" /></div>
          <div><label class="label">Next Inspection</label><input type="date" class="input" id="elab-insp-next" value="${fmtDateInput(lab.inspection?.next)}" /></div>
          <div><label class="label">Subscription Start</label><input type="date" class="input" id="elab-sub-start" value="${fmtDateInput(lab.subscription?.start)}" /></div>
          <div><label class="label">Subscription End</label><input type="date" class="input" id="elab-sub-end" value="${fmtDateInput(lab.subscription?.end)}" /></div>
        </div>
      </div>
      <div class="flex justify-end gap-2 mt-5">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
        <button class="btn btn-primary" onclick="r18_saveEditedLab('${lab.id}')">Save Changes</button>
      </div>
    </div>
  `);
};

window.r18_saveEditedLab = async (id) => {
  const lab = state.labs.find(l => l.id === id);
  if (!lab) return;
  lab.name = document.getElementById('elab-name').value.trim();
  lab.address = {
    street: document.getElementById('elab-street').value.trim(),
    city: document.getElementById('elab-city').value.trim(),
    state: document.getElementById('elab-state').value.trim().toUpperCase(),
    zip: document.getElementById('elab-zip').value.trim(),
  };
  const toIso = (v) => v ? new Date(v).toISOString() : null;
  lab.inspection = { last: toIso(document.getElementById('elab-insp-last').value), next: toIso(document.getElementById('elab-insp-next').value) };
  lab.subscription = { start: toIso(document.getElementById('elab-sub-start').value), end: toIso(document.getElementById('elab-sub-end').value) };
  await repo.put('labs', lab);
  closeModal();
  await refreshAll();
  renderView();
  toast('Lab updated');
};

window.r18_openAddLabModal = () => {
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">New Lab</h2>
      <div class="text-sm ink-2 mb-4">Adds a new lab to the system. The R18 standard outline will be seeded automatically.</div>
      <div class="grid gap-3">
        <div><label class="label">Lab Name</label><input class="input" id="lab-name" placeholder="e.g. Chemistry Lab" /></div>
        <div><label class="label">Lab Type</label>
          <select class="select" id="lab-type">
            <option value="secondary">Secondary Lab</option>
            <option value="primary">Primary Lab (only one allowed)</option>
          </select>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="col-span-2"><label class="label">Street</label><input class="input" id="lab-street" value="800 Bay Road" /></div>
          <div><label class="label">City</label><input class="input" id="lab-city" value="Dover" /></div>
          <div><label class="label">State</label><input class="input" id="lab-state" value="DE" maxlength="2" /></div>
          <div><label class="label">Zip</label><input class="input" id="lab-zip" value="19903" /></div>
        </div>
      </div>
      <div class="flex justify-end gap-2 mt-5">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
        <button class="btn btn-primary" onclick="r18_saveNewLab()">Create Lab</button>
      </div>
    </div>
  `);
};

window.r18_saveNewLab = async () => {
  if (_r18_savingLab) return;
  const name = document.getElementById('lab-name')?.value?.trim();
  const type = document.getElementById('lab-type')?.value;
  if (!name) return toast('Lab name required');
  if (type === 'primary' && state.labs.some(l => l.type === 'primary')) return toast('A primary lab already exists');
  _r18_savingLab = true;
  const saveBtn = document.querySelector('#r18-modal-root .btn-primary');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Creating…'; }
  try {
    const lab = await createLab({
      name, type,
      address: {
        street: document.getElementById('lab-street').value.trim(),
        city: document.getElementById('lab-city').value.trim(),
        state: document.getElementById('lab-state').value.trim().toUpperCase(),
        zip: document.getElementById('lab-zip').value.trim(),
      }
    });
    closeModal();
    await switchLab(lab.id);
    toast(`Lab "${name}" created with ${R18_TEMPLATE.length} R18 sections seeded`);
  } catch (e) {
    console.error('R18 create lab error:', e);
    toast('Failed to create lab — try again');
  } finally {
    _r18_savingLab = false;
  }
};

window.r18_deleteLabPrompt = async (id) => {
  const lab = state.labs.find(l => l.id === id);
  if (!lab || lab.type === 'primary') return toast('Cannot delete the primary lab');
  if (!confirm(`Delete "${lab.name}" and ALL its sections, equipment, procedures, users, and reports? This cannot be undone.`)) return;
  for (const s of await repo.query('sections', 'labId', id)) {
    for (const rev of await repo.query('revisions', 'sectionId', s.id)) await repo.delete('revisions', rev.id);
    await repo.delete('sections', s.id);
  }
  for (const p of await repo.query('procedures', 'labId', id)) await repo.delete('procedures', p.id);
  for (const f of await repo.query('form_templates', 'labId', id)) await repo.delete('form_templates', f.id);
  for (const r of await repo.query('procedure_records', 'labId', id)) await repo.delete('procedure_records', r.id);
  for (const e of await repo.query('equipment', 'labId', id)) await repo.delete('equipment', e.id);
  for (const u of await repo.query('users', 'labId', id)) {
    for (const t of await repo.query('trainings', 'userId', u.id)) await repo.delete('trainings', t.id);
    await repo.delete('users', u.id);
  }
  for (const r of await repo.query('reports', 'labId', id)) await repo.delete('reports', r.id);
  await repo.delete('labs', id);
  const fallback = state.labs.find(l => l.type === 'primary') || state.labs.find(l => l.id !== id);
  if (fallback) await switchLab(fallback.id);
  else await refreshAll();
  renderTabs();
  renderView();
  toast(`Lab "${lab.name}" deleted`);
};

/* ====================================================================
   QUALITY MANUAL
   ==================================================================== */
function qualityManualRows() {
  const sections = (state.sections || []).filter(s => s && s.sectionNumber != null && String(s.sectionNumber).trim() !== '');
  const byNum = new Map(sections.map(s => [String(s.sectionNumber), s]));
  const nums = new Set(R18_TEMPLATE.map(t => t.num));
  const rows = R18_TEMPLATE.map(tpl => {
    const saved = byNum.get(tpl.num);
    return {
      id: saved?.id || ('tpl-' + tpl.num),
      sectionNumber: tpl.num,
      title: tpl.title,
      kind: tpl.type,
      sync: !!tpl.sync,
      edit: tpl.edit !== false && tpl.type !== 'header',
      pdf: tpl.pdf !== false && tpl.type !== 'header',
      report: tpl.report || '',
      content: saved ? saved.content : (QM_DEFAULTS[tpl.num] || ''),
      contentType: saved?.contentType || (tpl.type === 'header' ? 'header' : tpl.type === 'address' ? 'address' : 'text'),
      lastRevisedAt: saved?.lastRevisedAt || null,
      lastRevisedBy: saved?.lastRevisedBy || '',
      isStandard: saved ? saved.isStandard !== false : true,
      virtual: !saved,
    };
  });
  sections.filter(s => !nums.has(String(s.sectionNumber)) && s.isStandard === false).forEach(s => {
    rows.push({
      id: s.id,
      sectionNumber: s.sectionNumber,
      title: s.title,
      kind: s.contentType === 'header' ? 'header' : (s.contentType || 'text'),
      sync: false,
      edit: s.contentType !== 'header',
      pdf: s.contentType !== 'header',
      report: '',
      content: s.content,
      contentType: s.contentType || 'text',
      lastRevisedAt: s.lastRevisedAt,
      lastRevisedBy: s.lastRevisedBy || '',
      isStandard: false,
      virtual: false,
    });
  });
  return rows;
}

function manualText(row) {
  const raw = row.content;
  const empty = raw == null || (typeof raw === 'string' && !String(raw).trim());
  if (!empty && typeof raw === 'string') return raw;
  if (empty && (!row.lastRevisedBy || row.lastRevisedBy === 'System')) return QM_DEFAULTS[row.sectionNumber] || '';
  return typeof raw === 'string' ? raw : '';
}

function qmAncestorHidden(num) {
  const parts = String(num || '').split('.');
  for (let i = 1; i < parts.length; i++) {
    const ancestor = parts.slice(0, i).join('.');
    if (state.qmCollapsed && state.qmCollapsed[ancestor]) return true;
  }
  return false;
}

function personNameKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function rosterRichness(user) {
  let score = 0;
  if (user.section) score += 8;
  if (user.title) score += 4;
  if (user.hireDate) score += 4;
  if (user.labtrakUserId) score += 4;
  if (rosterGearIds(user).length) score += 2;
  if (user.email) score += 1;
  return score;
}

function isRosterCard(user) {
  return !!(user && (user.section || user.title || user.hireDate || user.labtrakUserId || rosterGearIds(user).length));
}

/* One card per name. The roster card (section, title, hire date, or LabTrak link)
   wins over a bare name that was only saved on the lab. */
function splitLabPeople() {
  const active = (state.users || []).filter(u => u && u.active !== false);
  const groups = {};
  active.forEach(u => {
    const key = personNameKey(u.name);
    if (!key) return;
    (groups[key] = groups[key] || []).push(u);
  });
  const roster = [];
  const extras = [];
  Object.keys(groups).forEach(key => {
    const ranked = groups[key].slice().sort((a, b) => rosterRichness(b) - rosterRichness(a));
    const best = ranked[0];
    const rest = ranked.slice(1);
    if (isRosterCard(best)) roster.push(best);
    else extras.push(best);
    rest.forEach(u => extras.push(u));
  });
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''));
  roster.sort(byName);
  extras.sort(byName);
  return { roster, extras };
}

function qmPeople() {
  return splitLabPeople().roster;
}

function qmBag(name) {
  if (!state[name] || typeof state[name] !== 'object') state[name] = {};
  return state[name];
}

function qmHay(parts) {
  return (parts || []).map(p => (p == null || typeof p === 'object') ? '' : String(p)).join(' ').toLowerCase();
}

function qmJs(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, '\\x27').replace(/[\r\n<>&]/g, ' ');
}

function qmPositionName(user) {
  const role = roleLabel(user.role);
  if (user.title && user.title !== role) return user.title;
  return user.title || role || '';
}

let _qmOutlineFlight = null;
function ensureManualOutline() {
  if (!state.currentLabId || typeof db === 'undefined' || !db) return Promise.resolve();
  if (state._qmOutlineFor === state.currentLabId) return Promise.resolve();
  if (_qmOutlineFlight) return _qmOutlineFlight;
  const labId = state.currentLabId;
  _qmOutlineFlight = (async () => {
    const have = new Set((state.sections || []).filter(Boolean).map(s => String(s.sectionNumber)));
    let wrote = false;
    const lab = state.labs.find(l => l.id === labId);
    for (const tpl of R18_TEMPLATE) {
      if (have.has(tpl.num)) continue;
      const address = lab?.address || { street: '', city: '', state: '', zip: '' };
      await repo.put('sections', {
        id: uuid(),
        labId,
        sectionNumber: tpl.num,
        title: tpl.title,
        contentType: tpl.type === 'address' ? 'address' : (tpl.type === 'header' ? 'header' : 'text'),
        content: tpl.type === 'address' ? { street: address.street || '', city: address.city || '', state: address.state || '', zip: address.zip || '' }
          : (tpl.type === 'header' ? null : (QM_DEFAULTS[tpl.num] || '')),
        isStandard: true,
        lastRevisedBy: QM_DEFAULTS[tpl.num] ? 'Quality manual' : 'System',
        lastRevisedAt: now(),
        syncedFromPrimary: false,
      });
      wrote = true;
    }
    state._qmOutlineFor = labId;
    if (wrote && state.currentLabId === labId) {
      state.sections = (await repo.query('sections', 'labId', labId)).sort((a, b) => naturalSectionCompare(a.sectionNumber, b.sectionNumber));
      if (state.currentTab === 'quality-manual') renderView();
    }
  })().catch(err => {
    console.warn('quality manual outline', err);
    state._qmOutlineFor = null;
  }).finally(() => { _qmOutlineFlight = null; });
  return _qmOutlineFlight;
}

async function materializeSection(row) {
  const existing = state.sections.find(s => s.sectionNumber === row.sectionNumber && (!s.labId || s.labId === state.currentLabId));
  if (existing) return existing.id;
  if (typeof db !== 'undefined' && db) {
    const remote = await repo.query('sections', 'labId', state.currentLabId);
    const found = remote.find(s => s.sectionNumber === row.sectionNumber);
    if (found) return found.id;
  }
  const lab = state.labs.find(l => l.id === state.currentLabId);
  const rec = {
    id: uuid(),
    labId: state.currentLabId,
    sectionNumber: row.sectionNumber,
    title: row.title,
    contentType: row.kind === 'address' ? 'address' : (row.kind === 'header' ? 'header' : 'text'),
    content: row.kind === 'address'
      ? { street: lab?.address?.street || '', city: lab?.address?.city || '', state: lab?.address?.state || '', zip: lab?.address?.zip || '' }
      : (manualText(row) || ''),
    isStandard: row.isStandard !== false,
    lastRevisedBy: 'Quality manual',
    lastRevisedAt: now(),
    syncedFromPrimary: false,
  };
  await repo.put('sections', rec);
  await refreshAll();
  return rec.id;
}

function qmAnchor(num) { return 'qm-' + String(num).replace(/\./g, '-'); }

function qmActionButtons(row, lab) {
  if (row.kind === 'header') return '';
  const pdf = row.pdf ? `<button type="button" class="btn btn-ghost text-xs" onclick="r18_exportQualityManualPDF()">PDF Export</button>` : '';
  const sync = row.sync && lab.type !== 'primary'
    ? `<button type="button" class="btn btn-ghost text-xs" onclick="r18_syncSection('${qmJs(row.sectionNumber)}')">Sync with Primary Lab</button>` : '';
  const edit = row.edit && !['address','positions','chart','bios','roles','techs','training','certs','reports','inventory','procedures','records','psp','assessments','corrective'].includes(row.kind)
    ? `<button type="button" class="btn btn-ghost text-xs" onclick="r18_editSection('${qmJs(row.id)}')">Edit Section</button>` : '';
  let lead = '';
  if (row.kind === 'address') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_openEditLabModal('${lab.id}')">Edit Lab Information</button>`;
  else if (row.kind === 'positions') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_qmGo('roster')">Edit Positions</button>`;
  else if (row.kind === 'chart') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_openTab('org-chart')">Edit Organizational Chart</button>`;
  else if (row.kind === 'bios') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_qmGo('roster')">Edit User</button>`;
  else if (row.kind === 'inventory') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_qmGo('inventory')">Go To Inventory</button>`;
  else if (row.kind === 'records') lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_qmGo('procedure-history')">View All Records</button>`;
  else if (row.report) lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_qmReports('${row.report}')">QMS Reports</button>`;
  else if (row.edit && !edit) lead = `<button type="button" class="btn btn-ghost text-xs" onclick="r18_editSection('${qmJs(row.id)}')">Edit Section</button>`;
  const buttons = `${lead}${edit}${sync}${pdf}`;
  return buttons ? `<div class="r18-qm-actions">${buttons}</div>` : '';
}

function qmRevision(row) {
  if (!row.lastRevisedAt || row.lastRevisedBy === 'System') return '';
  const who = row.lastRevisedBy && row.lastRevisedBy !== 'Quality manual' ? ` by ${escapeHtml(row.lastRevisedBy)}` : '';
  return `<div class="r18-qm-rev">Last Revision on ${escapeHtml(fmtDate(row.lastRevisedAt))}${who}</div>`;
}

function qmSlice(key, items) {
  const size = Number(qmBag('qmPageSize')[key] || 10);
  const q = String(qmBag('qmQuery')[key] || '').trim().toLowerCase();
  const filtered = q ? items.filter(item => item && String(item.hay || '').includes(q)) : items;
  const pages = Math.max(1, Math.ceil(filtered.length / size) || 1);
  let page = Number(qmBag('qmPage')[key] || 1);
  if (page > pages) page = pages;
  if (page < 1) page = 1;
  const start = (page - 1) * size;
  return { filtered, page, pages, size, slice: filtered.slice(start, start + size), total: items.length };
}

function qmPager(key, pageInfo, extra) {
  const id = qmAnchor(key);
  const prev = pageInfo.page > 1 ? pageInfo.page - 1 : 1;
  const next = pageInfo.page < pageInfo.pages ? pageInfo.page + 1 : pageInfo.pages;
  const windowStart = Math.max(1, pageInfo.page - 2);
  const nums = [];
  for (let n = windowStart; n <= Math.min(pageInfo.pages, windowStart + 3); n++) nums.push(n);
  return `<div class="r18-qm-pager">
    <span>${pageInfo.filtered.length === 1 ? '1' : pageInfo.filtered.length} of ${pageInfo.total}</span>
    <label>Display <select class="select" style="width:auto;display:inline-block;padding:4px 8px;" onchange="r18_qmPageSize('${qmJs(key)}', this.value)">
      ${[10, 25, 50].map(n => `<option value="${n}" ${pageInfo.size === n ? 'selected' : ''}>${n}</option>`).join('')}
    </select></label>
    ${extra || ''}
    <input class="input" id="${id}-q" style="max-width:180px;padding:4px 8px;" placeholder="Search" value="${escapeHtml(qmBag('qmQuery')[key] || '')}" oninput="r18_qmQuery('${qmJs(key)}', this.value)" />
    <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmPage('${qmJs(key)}', ${prev})">Previous</button>
    ${nums.map(n => `<button type="button" class="btn ${n === pageInfo.page ? 'btn-primary' : 'btn-ghost'} text-xs" onclick="r18_qmPage('${qmJs(key)}', ${n})">${n}</button>`).join('')}
    ${pageInfo.pages > nums[nums.length - 1] ? '<span>…</span>' : ''}
    <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmPage('${qmJs(key)}', ${next})">Next</button>
  </div>`;
}

function qmTable(headers, rowsHtml) {
  return `<div class="r18-qm-table-wrap"><table class="r18-qm-table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rowsHtml || `<tr><td colspan="${headers.length}">None on file.</td></tr>`}</tbody></table></div>`;
}

function renderQmBody(row, lab) {
  const people = qmPeople();
  const trainings = (state.trainings || []).filter(Boolean);
  const equipment = (state.equipment || []).filter(Boolean);
  const procedures = (state.procedures || []).filter(Boolean);
  const records = (state.procedureRecords || []).filter(Boolean);
  const reports = (state.reports || []).filter(Boolean);
  if (row.kind === 'header') return '';
  if (row.kind === 'address') {
    const a = (lab.address && typeof lab.address === 'object') ? lab.address : {};
    if (typeof lab.address === 'string') a.street = lab.address;
    const fields = [
      ['Lab Name', lab.name || ''],
      ['Lab Type', lab.type === 'primary' ? 'Primary Lab' : 'Secondary Lab'],
      ['Street Address', a.street || ''],
      ['City', a.city || ''],
      ['State', a.state || ''],
      ['ZIP Code', a.zip || ''],
    ];
    return `<div class="r18-qm-kvs">${fields.map(([k, v]) => `<div class="k">${escapeHtml(k)}</div><div>${escapeHtml(v || '—')}</div>`).join('')}</div>`;
  }
  if (row.kind === 'positions') {
    const body = people.map(u => `<tr><td>${escapeHtml(u.name || '')}</td><td>${escapeHtml(qmPositionName(u))}</td><td></td><td></td></tr>`).join('');
    return qmTable(['Employee Name', 'Lab Position Name', 'Position Description', 'Files'], body);
  }
  if (row.kind === 'chart') return orgChartMarkup(lab, { editable: false });
  if (row.kind === 'roles') {
    const seen = [];
    people.forEach(u => {
      const name = qmPositionName(u);
      if (name && !seen.includes(name)) seen.push(name);
    });
    const body = seen.map(name => `<tr><td>${escapeHtml(name)}</td><td></td><td></td></tr>`).join('');
    return qmTable(['Lab Position Name', 'Position Description', 'Files'], body);
  }
  if (row.kind === 'bios') {
    const body = people.map(u => `<tr><td>${escapeHtml(u.name || '')}</td><td>${escapeHtml(u.email || '')}</td><td></td></tr>`).join('');
    return qmTable(['Users', 'Email Address', 'Files'], body);
  }
  if (row.kind === 'techs') {
    const techs = people.filter(u => u.role === 'lab_technician' || /technician/i.test(u.title || '') || /technician/i.test(roleLabel(u.role) || ''));
    const list = techs.length ? techs : people.filter(u => u.role !== 'primary_lab_manager');
    if (!list.length) return '<div class="r18-qm-body">None on file.</div>';
    return `<div class="r18-qm-cards">${list.map(u => {
      const rows = personMethodRows(u);
      const line = rows.length
        ? rows.map(r => escapeHtml(r.code) + (r.statusKey === 'current' ? '' : ' · ' + r.statusKey)).join('<br>')
        : 'No tests assigned';
      return `<div class="r18-qm-card"><div class="text-sm font-semibold ink">${escapeHtml(u.name || '')}</div><div class="text-xs ink-2">${escapeHtml(qmPositionName(u))}</div><div class="text-sm" style="margin-top:6px;">${line}</div></div>`;
    }).join('')}</div>`;
  }
  if (row.kind === 'training') {
    if (!people.length) return '<div class="r18-qm-body">None on file.</div>';
    return `<div class="r18-qm-cards">${people.map(u => {
      const mine = trainings.filter(t => t.userId === u.id);
      const evals = mine.filter(t => String(t.kind || '') === 'evaluation').length;
      const trains = mine.length - evals;
      return `<div class="r18-qm-card"><div class="text-sm font-semibold ink">${escapeHtml(u.name || '')}</div><div class="text-xs ink-2">${escapeHtml(roleLabel(u.role))}</div><div class="text-sm" style="margin-top:8px;"><strong>${trains}</strong> training${trains === 1 ? '' : 's'} · <strong>${evals}</strong> evaluation${evals === 1 ? '' : 's'}</div></div>`;
    }).join('')}</div>`;
  }
  if (row.kind === 'certs') {
    const rows = people.flatMap(u => personMethodRows(u));
    if (!rows.length && !trainings.length) return '<div class="r18-qm-body">No evaluations on file.</div>';
    const sum = window.R18Methods ? window.R18Methods.certSummary(rows) : { current: 0, expired: 0, missing: 0 };
    return `<div class="r18-qm-body">${sum.current} current · ${sum.expired} expired · ${sum.missing} missing accredited method${sum.missing === 1 ? '' : 's'}. Training and evaluations are kept with Training &amp; Evals.</div>`;
  }
  if (row.kind === 'inventory') {
    const inService = equipment.filter(e => e.status !== 'out_of_service').length;
    const out = equipment.filter(e => e.status === 'out_of_service').length;
    return `<div class="r18-qm-body">In service: ${inService}\nOut of service: ${out}</div>`;
  }
  if (row.kind === 'procedures') {
    const items = procedures.filter(p => p.active !== false).map(p => {
      const eq = equipmentById(p.equipmentId);
      const hay = qmHay([p.name, eq?.name, eq?.refId, p.procedureType, lab.name]);
      return { p, eq, hay };
    });
    const page = qmSlice(row.sectionNumber, items);
    const body = page.slice.map(({ p, eq }) => `<tr>
      <td class="mono">${escapeHtml((eq?.refId || p.id || '').toString().slice(0, 12))}</td>
      <td><div class="font-medium">${escapeHtml(p.name || '')}</div><div class="text-xs ink-2">${escapeHtml(eq?.name || '')}</div></td>
      <td>${escapeHtml(lab.name || '')}</td>
      <td>${escapeHtml(PROCEDURE_TYPE_LABEL[p.procedureType] || p.procedureType || '')}</td>
      <td><button type="button" class="btn btn-view text-xs" onclick="r18_openEquipmentDetail('${p.equipmentId || ''}')">View</button></td>
    </tr>`).join('');
    return `<div class="text-sm ink-2">In Use <strong class="ink">${items.length}</strong></div>
      ${qmPager(row.sectionNumber, page, `<label>Category <select class="select" style="width:auto;display:inline-block;padding:4px 8px;" onchange="r18_qmQuery('${qmJs(row.sectionNumber)}', this.value === 'all' ? '' : this.value)"><option value="all">All</option>${PROCEDURE_TYPES.map(t => `<option value="${t.label.toLowerCase()}" ${String(qmBag('qmQuery')[row.sectionNumber] || '').toLowerCase() === t.label.toLowerCase() ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>`)}
      ${qmTable(['ID', 'Procedure', 'Lab', 'Type', ''], body)}`;
  }
  if (row.kind === 'records') {
    const items = records.map(r => {
      const proc = procedures.find(p => p.id === r.procedureId);
      const eq = equipmentById(r.equipmentId || proc?.equipmentId);
      const hay = qmHay([proc?.name, eq?.name, eq?.refId, r.completedBy, r.result]);
      return { r, proc, eq, hay };
    });
    const page = qmSlice(row.sectionNumber, items);
    const body = page.slice.map(({ r, proc, eq }) => `<tr>
      <td class="mono">${escapeHtml((eq?.refId || '').toString())}</td>
      <td><div class="font-medium">${escapeHtml(eq?.name || 'Equipment')}</div><div class="text-xs ink-2">${escapeHtml(fmtDateShort(r.completedAt))} · ${escapeHtml(r.completedBy || 'Internal')}</div></td>
      <td>${escapeHtml(proc?.name || '')}<div class="text-xs ink-2">${escapeHtml(PROCEDURE_TYPE_LABEL[proc?.procedureType] || '')}${proc ? ' ' + escapeHtml(freqLabel(proc.frequencyValue, proc.frequencyUnit)) : ''}</div></td>
      <td>${escapeHtml(eq?.name || '')}${eq?.refId ? ` (${escapeHtml(eq.refId)})` : ''}</td>
      <td>Last Completed<div>${escapeHtml(fmtDateShort(r.completedAt))}</div></td>
      <td>Next Due<div>${escapeHtml(fmtDateShort(r.nextDueAt || proc?.nextDueAt))}</div></td>
    </tr>`).join('');
    return `<div class="text-sm ink-2">Procedure Records <strong class="ink">${items.length}</strong></div>
      ${qmPager(row.sectionNumber, page)}
      ${qmTable(['ID', 'Equipment', 'Procedure', 'Piece', 'Completed', 'Due'], body)}`;
  }
  if (row.kind === 'psp' || row.kind === 'reports') {
    const type = row.report;
    const items = reports.filter(r => !type || r.type === type).map(r => ({
      r, hay: qmHay([r.title, r.status, r.content]),
    }));
    if (row.kind === 'reports') {
      return `<div class="r18-qm-body">${items.length} on file.</div>`;
    }
    const page = qmSlice(row.sectionNumber, items);
    const body = page.slice.map(({ r }) => `<tr>
      <td>${escapeHtml(r.title || '')}</td>
      <td>${escapeHtml(fmtDateShort(r.date))}</td>
      <td>${escapeHtml(r.status || '')}</td>
      <td><button type="button" class="btn btn-view text-xs" onclick="r18_qmReports('${type}')">View</button></td>
    </tr>`).join('');
    return `<div class="text-sm ink-2">PSP Reports <strong class="ink">${items.length}</strong></div>
      ${qmPager(row.sectionNumber, page)}
      ${qmTable(['Program', 'Date', 'Status', ''], body)}`;
  }
  if (row.kind === 'assessments') {
    const rows = reports.filter(r => r.type === 'external_assessments');
    const closed = rows.filter(r => /clos|complete/i.test(r.status || '')).length;
    return `<div class="r18-qm-kvs"><div class="k">Completed Assessments</div><div>${closed}</div><div class="k">Incomplete Assessments</div><div>${rows.length - closed}</div></div>${rows.length ? '' : '<div class="r18-qm-body">None on file.</div>'}`;
  }
  if (row.kind === 'corrective') {
    const rows = reports.filter(r => r.type === 'corrective_actions');
    const closed = rows.filter(r => /clos|complete|resolv/i.test(r.status || '')).length;
    return `<div class="r18-qm-kvs"><div class="k">Open Corrective Actions</div><div>${rows.length - closed}</div><div class="k">Closed Corrective Actions</div><div>${closed}</div></div>${rows.length ? '' : '<div class="r18-qm-body">None on file.</div>'}`;
  }
  if (state.editingSectionId === row.id) return renderSectionEditor(Object.assign({}, row, { content: manualText(row), contentType: row.contentType }));
  const text = manualText(row);
  if (!text) return '<div class="r18-qm-body" style="color:var(--r18-ink-3);">No content yet.</div>';
  return `<div class="r18-qm-body">${escapeHtml(text)}</div>`;
}

function renderQualityManual(lab, root) {
  const isPrimary = lab.type === 'primary';
  const primaryLab = (state.labs || []).find(l => l && l.type === 'primary');
  ensureManualOutline();
  let rows = [];
  try { rows = qualityManualRows(); }
  catch (err) {
    console.error(err);
    rows = R18_TEMPLATE.map(tpl => ({
      id: 'tpl-' + tpl.num, sectionNumber: tpl.num, title: tpl.title, kind: tpl.type,
      sync: !!tpl.sync, edit: false, pdf: tpl.type !== 'header', report: tpl.report || '',
      content: QM_DEFAULTS[tpl.num] || '', contentType: tpl.type, lastRevisedAt: null,
      lastRevisedBy: '', isStandard: true, virtual: true,
    }));
  }
  const toc = rows.map(row => {
    try {
      const depth = (String(row.sectionNumber).match(/\./g) || []).length;
      return `<a style="padding-left:${depth * 14}px" onclick="r18_qmJump('${qmJs(row.sectionNumber)}')"><span class="section-num">${escapeHtml(row.sectionNumber)}</span> ${escapeHtml(row.title)}</a>`;
    } catch (err) { return ''; }
  }).join('');
  const blocks = rows.map(row => {
    try {
      if (qmAncestorHidden(row.sectionNumber)) return '';
      const depth = (String(row.sectionNumber).match(/\./g) || []).length;
      const header = row.kind === 'header';
      const saved = (state.sections || []).find(s => s && s.id === row.id);
      const editing = state.editingSectionId && (state.editingSectionId === row.id || (saved && state.editingSectionId === saved.id));
      const monitor = row.sectionNumber === '6.10.2.1' ? '<div class="r18-qm-title" style="margin-bottom:8px;">Records of Monitoring Activities</div>' : '';
      return `<section class="r18-qm-sec depth-${depth}${header ? ' is-header' : ''}" id="${qmAnchor(row.sectionNumber)}" ${header ? `onclick="r18_qmToggle('${qmJs(row.sectionNumber)}')"` : ''}>
        ${monitor}
        <div class="r18-qm-num">${escapeHtml(row.sectionNumber)}</div>
        <div class="r18-qm-title">${escapeHtml(row.title)}</div>
        ${header ? '' : `<div onclick="event.stopPropagation()">${qmActionButtons(row, lab)}${qmRevision(row)}${editing ? renderSectionEditor(Object.assign({}, saved || row, { content: manualText(row) })) : renderQmBody(row, lab)}</div>`}
      </section>`;
    } catch (err) {
      console.error(err);
      return `<section class="r18-qm-sec"><div class="r18-qm-num">${escapeHtml(row && row.sectionNumber)}</div><div class="r18-qm-title">${escapeHtml(row && row.title)}</div><div class="r18-qm-body">This section could not be shown.</div></section>`;
    }
  }).join('');
  const addr = lab.address;
  const addrText = typeof addr === 'string' ? addr : [addr?.street, addr?.city, addr?.state, addr?.zip].filter(Boolean).join(', ');

  root.innerHTML = `
    <div class="mb-4" id="r18-qm-top">
      <h1 class="r18-page-title">Quality Manual</h1>
      <div class="r18-qm-bar">
        <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmShortcut()">Add To Shortcuts</button>
        <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmTop()">Back To Top</button>
        <button type="button" class="btn btn-ghost text-xs" onclick="document.getElementById('r18-qm-toc').scrollIntoView({behavior:'smooth'})">Table of Contents</button>
      </div>
      <div class="text-sm ink-2 mt-2">${escapeHtml(lab.name)} · <span class="badge ${isPrimary ? 'badge-primary' : 'badge-secondary'}">${isPrimary ? 'Primary Lab' : 'Secondary Lab'}</span></div>
    </div>
    <div class="print-cover">
      <h1 class="print-title serif">AASHTO R18 Quality Manual</h1>
      <div class="meta">
        <div><strong>Laboratory:</strong> ${escapeHtml(lab.name)}</div>
        <div><strong>Type:</strong> ${isPrimary ? 'Primary' : 'Secondary'} Lab</div>
        <div><strong>Address:</strong> ${escapeHtml(addrText)}</div>
        <div><strong>Generated:</strong> ${fmtDateShort(now())}</div>
      </div>
    </div>
    <div class="border-b border-line mb-4 no-print"><button type="button" class="px-1 pb-2 text-sm font-semibold border-b-2 border-ink ink">AASHTO R18</button></div>
    <div class="r18-qm-bar no-print" style="margin-bottom:16px;">
      <button type="button" class="btn btn-ghost text-xs" onclick="document.getElementById('r18-qm-toc').scrollIntoView({behavior:'smooth'})">Table of Contents</button>
      <button type="button" class="btn btn-ghost text-xs" onclick="r18_openAddSectionModal()">Add Custom Section</button>
      ${!isPrimary && primaryLab ? `<button type="button" class="btn btn-accent text-xs" onclick="r18_syncFromPrimary()">Sync R18 from Primary Lab</button>` : ''}
      <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmCollapseAll(true)">Collapse All</button>
      <button type="button" class="btn btn-ghost text-xs" onclick="r18_qmCollapseAll(false)">Expand All</button>
      <button type="button" class="btn btn-primary text-xs" onclick="r18_exportQualityManualPDF()">Export Standard to PDF</button>
    </div>
    <div class="r18-qm-toc no-print" id="r18-qm-toc">
      <div class="text-sm font-semibold ink mb-2">Table of Contents</div>
      ${toc}
    </div>
    <div class="r18-qm-block">${blocks}</div>
  `;
  const focusId = state._qmFocus;
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); const n = el.value.length; if (el.setSelectionRange) el.setSelectionRange(n, n); }
    state._qmFocus = null;
  }
}

window.r18_qmCollapseAll = (collapsed) => {
  state.qmCollapsed = {};
  if (collapsed) R18_TEMPLATE.filter(t => t.type === 'header').forEach(t => { state.qmCollapsed[t.num] = true; });
  renderView();
};
window.r18_qmToggle = (num) => {
  state.qmCollapsed = state.qmCollapsed || {};
  if (state.qmCollapsed[num]) delete state.qmCollapsed[num];
  else state.qmCollapsed[num] = true;
  renderView();
};
window.r18_qmJump = (num) => {
  const parts = String(num).split('.');
  state.qmCollapsed = state.qmCollapsed || {};
  for (let i = 1; i < parts.length; i++) delete state.qmCollapsed[parts.slice(0, i).join('.')];
  renderView();
  const el = document.getElementById(qmAnchor(num));
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
window.r18_qmPage = (key, page) => { qmBag('qmPage')[key] = page; renderView(); };
window.r18_qmPageSize = (key, size) => { qmBag('qmPageSize')[key] = Number(size) || 10; qmBag('qmPage')[key] = 1; renderView(); };
window.r18_qmQuery = (key, value) => {
  qmBag('qmQuery')[key] = value;
  qmBag('qmPage')[key] = 1;
  state._qmFocus = qmAnchor(key) + '-q';
  renderView();
};
window.r18_qmShortcut = () => {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('r18_shortcuts') || '[]'); } catch (e) { list = []; }
  if (!list.includes('quality-manual')) list.push('quality-manual');
  localStorage.setItem('r18_shortcuts', JSON.stringify(list));
  sharedOfficeSave('r18_shortcuts', { list: list });
  toast('Quality Manual added to shortcuts');
};
window.r18_qmTop = () => {
  const view = document.getElementById('r18-view');
  if (view) view.scrollTo({ top: 0, behavior: 'smooth' });
  const toc = document.getElementById('r18-qm-top');
  if (toc) toc.scrollIntoView({ behavior: 'smooth', block: 'start' });
};
window.r18_qmGo = (tab) => { openR18Tab(tab); };
window.r18_qmReports = (type) => {
  if (type) state.reportSubtab = type;
  state.reportStatusFilter = 'completed';
  openR18Tab('reports');
};
window.r18_syncSection = async (num) => {
  const lab = state.labs.find(l => l.id === state.currentLabId);
  const primary = state.labs.find(l => l.type === 'primary');
  if (!primary || !lab || lab.type === 'primary') return toast('No primary lab to sync from');
  const primarySections = await repo.query('sections', 'labId', primary.id);
  const ps = primarySections.find(s => s.sectionNumber === num);
  if (!ps) return toast('Primary lab has no section ' + num);
  let existing = state.sections.find(s => s.sectionNumber === num);
  if (!existing) {
    existing = { id: uuid(), labId: lab.id, sectionNumber: num, isStandard: true };
  }
  existing.title = ps.title;
  existing.content = ps.content;
  existing.contentType = ps.contentType;
  existing.lastRevisedBy = 'Synced from ' + primary.name;
  existing.lastRevisedAt = now();
  existing.syncedFromPrimary = true;
  await repo.put('sections', existing);
  await refreshAll();
  renderView();
  toast('Synced section ' + num);
};

function renderSectionRow() { return ''; }
function renderSectionContent() { return ''; }

function renderSectionEditor(s) {
  if (s.contentType === 'address') {
    const a = s.content || {};
    return `<div class="mt-3 grid grid-cols-2 gap-3 max-w-lg">
      <div><label class="label">Street</label><input class="input" id="edit-street" value="${escapeHtml(a.street || '')}" /></div>
      <div><label class="label">City</label><input class="input" id="edit-city" value="${escapeHtml(a.city || '')}" /></div>
      <div><label class="label">State</label><input class="input" id="edit-state" value="${escapeHtml(a.state || '')}" maxlength="2" /></div>
      <div><label class="label">Zip</label><input class="input" id="edit-zip" value="${escapeHtml(a.zip || '')}" /></div>
      <div class="col-span-2"><label class="label">Revised by</label><input class="input" id="edit-revisedby-address" value="${escapeHtml(s.lastRevisedBy || '')}" placeholder="Your name" /></div>
    </div>`;
  }
  return `<div class="mt-3 max-w-2xl">
    <label class="label">Content</label>
    <textarea class="textarea" id="edit-content" rows="5">${escapeHtml(s.content || '')}</textarea>
    <label class="label mt-3">Revised by</label>
    <input class="input" id="edit-revisedby" value="${escapeHtml(s.lastRevisedBy || '')}" placeholder="Your name" />
  </div>`;
}

window.r18_editSection = async (id) => {
  const row = qualityManualRows().find(r => r.id === id || r.sectionNumber === id);
  if (row && row.virtual) {
    try { id = await materializeSection(row); }
    catch (err) { console.error(err); return toast('Could not open that section'); }
  }
  state.editingSectionId = id;
  renderView();
};
window.r18_cancelEdit = () => { state.editingSectionId = null; renderView(); };

window.r18_saveSection = async (id) => {
  const section = state.sections.find(x => x.id === id);
  if (!section) return;
  const revisedByEl = document.getElementById('edit-revisedby') || document.getElementById('edit-revisedby-address');
  const revisedBy = revisedByEl?.value.trim() || 'Unknown';
  let newContent;
  if (section.contentType === 'address') {
    newContent = {
      street: document.getElementById('edit-street').value.trim(),
      city: document.getElementById('edit-city').value.trim(),
      state: document.getElementById('edit-state').value.trim().toUpperCase(),
      zip: document.getElementById('edit-zip').value.trim(),
    };
  } else {
    newContent = document.getElementById('edit-content').value;
  }
  await repo.put('revisions', { id: uuid(), sectionId: section.id, content: section.content, revisedBy: section.lastRevisedBy, revisedAt: section.lastRevisedAt });
  section.content = newContent;
  section.lastRevisedBy = revisedBy;
  section.lastRevisedAt = now();
  section.syncedFromPrimary = false;
  await repo.put('sections', section);
  state.editingSectionId = null;
  await refreshAll();
  renderView();
  toast(`Section ${section.sectionNumber} saved`);
};

window.r18_deleteSectionPrompt = async (id) => {
  const s = state.sections.find(x => x.id === id);
  if (!s) return;
  if (!confirm(`Delete section ${s.sectionNumber} "${s.title}"? This cannot be undone.`)) return;
  await repo.delete('sections', id);
  await refreshAll();
  renderView();
  toast('Section deleted');
};

window.r18_viewRevisions = async (sectionId) => {
  const section = state.sections.find(x => x.id === sectionId);
  const revisions = (await repo.query('revisions', 'sectionId', sectionId)).sort((a, b) => new Date(b.revisedAt) - new Date(a.revisedAt));
  const fmtContent = (c) => {
    if (!c) return '<em class="ink-3">(empty)</em>';
    if (typeof c === 'object') return Object.entries(c).map(([k, v]) => `<div class="text-xs"><span class="label inline mr-1">${k}</span> ${escapeHtml(v)}</div>`).join('');
    return `<div class="text-xs whitespace-pre-wrap">${escapeHtml(c)}</div>`;
  };
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Revision History</h2>
      <div class="text-sm ink-2 mb-1">Section <span class="section-num">${section.sectionNumber}</span> · ${escapeHtml(section.title)}</div>
      <div class="text-xs ink-3 mb-4">${revisions.length} prior revision${revisions.length === 1 ? '' : 's'} on file</div>
      <div class="border border-line rounded p-3 bg-paper-2 mb-4">
        <div class="label">Current</div>
        ${fmtContent(section.content)}
        <div class="revision-note mt-2">${fmtDate(section.lastRevisedAt)} · ${escapeHtml(section.lastRevisedBy)}</div>
      </div>
      ${revisions.length === 0 ? '<div class="text-sm ink-2 italic">No prior revisions.</div>' : ''}
      <div class="space-y-3">
        ${revisions.map(r => `
          <div class="border border-line-2 rounded p-3">
            ${fmtContent(r.content)}
            <div class="revision-note mt-2">${fmtDate(r.revisedAt)} · ${escapeHtml(r.revisedBy || 'Unknown')}</div>
          </div>
        `).join('')}
      </div>
      <div class="flex justify-end mt-4">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Close</button>
      </div>
    </div>
  `, { wide: true });
};

window.r18_openAddSectionModal = () => {
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Add Custom Section</h2>
      <div class="text-sm ink-2 mb-4">Adds to the current lab's manual. Use any section number (5.4.3, 8.1, whatever).</div>
      <div class="grid gap-3">
        <div><label class="label">Section Number</label><input class="input" id="new-num" placeholder="e.g. 5.4.3" /></div>
        <div><label class="label">Title</label><input class="input" id="new-title" placeholder="e.g. Continuing Education Records" /></div>
        <div><label class="label">Content Type</label>
          <select class="select" id="new-type">
            <option value="text">Text</option>
            <option value="header">Header (no content, just a section break)</option>
            <option value="address">Address</option>
            <option value="file">File reference</option>
          </select>
        </div>
        <div><label class="label">Initial Content</label><textarea class="textarea" id="new-content" rows="3" placeholder="(optional)"></textarea></div>
      </div>
      <div class="flex justify-end gap-2 mt-5">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
        <button class="btn btn-primary" onclick="r18_saveCustomSection()">Add Section</button>
      </div>
    </div>
  `);
};

window.r18_saveCustomSection = async () => {
  const num = document.getElementById('new-num').value.trim();
  const title = document.getElementById('new-title').value.trim();
  const type = document.getElementById('new-type').value;
  const content = document.getElementById('new-content').value;
  if (!num || !title) return toast('Number and title required');
  await repo.put('sections', {
    id: uuid(), labId: state.currentLabId, sectionNumber: num, title, contentType: type,
    content: type === 'header' ? null : (type === 'address' ? { street: '', city: '', state: '', zip: '' } : content),
    isStandard: false, lastRevisedBy: 'Manual entry', lastRevisedAt: now(), syncedFromPrimary: false,
  });
  closeModal();
  await refreshAll();
  renderView();
  toast(`Section ${num} added`);
};

window.r18_syncFromPrimary = async () => {
  const lab = state.labs.find(l => l.id === state.currentLabId);
  const primary = state.labs.find(l => l.type === 'primary');
  if (!primary || lab.type === 'primary') return toast('No primary lab to sync from');
  if (!confirm(`Pull section content from "${primary.name}"? Sections you've locally customized will be preserved.`)) return;

  const primarySections = await repo.query('sections', 'labId', primary.id);
  let synced = 0;
  for (const ps of primarySections) {
    const existing = state.sections.find(s => s.sectionNumber === ps.sectionNumber);
    if (existing) {
      if (existing.syncedFromPrimary || existing.lastRevisedBy === 'System') {
        existing.content = ps.content;
        existing.title = ps.title;
        existing.contentType = ps.contentType;
        existing.lastRevisedBy = `Synced from ${primary.name}`;
        existing.lastRevisedAt = now();
        existing.syncedFromPrimary = true;
        await repo.put('sections', existing);
        synced++;
      }
    } else {
      await repo.put('sections', {
        id: uuid(), labId: lab.id, sectionNumber: ps.sectionNumber, title: ps.title, contentType: ps.contentType,
        content: ps.content, isStandard: ps.isStandard, lastRevisedBy: `Synced from ${primary.name}`,
        lastRevisedAt: now(), syncedFromPrimary: true,
      });
      synced++;
    }
  }
  await refreshAll();
  renderView();
  toast(`Synced ${synced} sections from primary`);
};

window.r18_exportQualityManualPDF = () => {
  state.currentTab = 'quality-manual';
  state.editingSectionId = null;
  state.qmCollapsed = {};
  renderTabs();
  renderView();
  setTimeout(() => window.print(), 200);
};

/* ====================================================================
   INVENTORY — measurement standards + lab equipment (R18LabQMS style)
   ==================================================================== */
function r18MiniIcon(kind) {
  const paths = {
    flask: 'M9 3h6M10 3v6L6 19a2 2 0 0 0 2 3h8a2 2 0 0 0 2-3l-4-10V3',
    page: 'M7 3h7l4 4v14H7zM14 3v4h4',
    clip: 'M9 4h6a2 2 0 0 1 2 2v14H7V6a2 2 0 0 1 2-2zM9 4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2',
    gauge: 'M5 16a7 7 0 1 1 14 0M12 13l3-3',
    gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
    wrench: 'M14 7a4 4 0 0 0-5 5L4 17l3 3 5-5a4 4 0 0 0 5-5l-3 3-2-2 2-3z',
    box: 'M4 8l8-4 8 4-8 4-8-4zM4 8v8l8 4 8-4V8M12 12v8',
    check: 'M5 7h14M5 12h14M5 17h8',
    sliders: 'M4 7h16M4 12h16M4 17h16M8 7v0M14 12v0M10 17v0',
    qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v6h-6v-2h4z',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.5-3.5',
    upload: 'M12 16V6M8 10l4-4 4 4M5 19h14',
    download: 'M12 6v10M8 12l4 4 4-4M5 19h14',
  };
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="${paths[kind] || paths.box}"/></svg>`;
}
function inventoryChrome(sub) {
  return `<div class="r18-inv-panel"><div class="r18-inv-head"><div class="r18-inv-kicker">★ R18 Management</div><h1 class="r18-inv-title"><span class="r18-inv-cube">${r18MiniIcon('box')}</span>Inventory</h1></div>${renderInventorySubTabs(sub)}`;
}
function equipmentCategoryLabel(eq) {
  return eq && eq.category === 'measurement_standard' ? 'Measurement Standard' : 'Lab Equipment';
}
function equipmentStatusView(eq) {
  if (eq && eq.status === 'out_of_service') return { cls: 'out', text: 'Out of Service' };
  return { cls: 'in', text: 'In Service' };
}
function inventoryFiltered() {
  const q = String(state.inventorySearch || '').toLowerCase();
  const area = state.inventoryList || 'all';
  const category = state.inventoryCategory || 'all';
  return (state.equipment || []).filter(e => {
    if (!e) return false;
    if (area === 'in_service' && e.status !== 'in_service') return false;
    if (area === 'out_of_service' && e.status !== 'out_of_service') return false;
    if (area === 'measurement_standard' && e.category !== 'measurement_standard') return false;
    if ((category === 'lab_equipment' || category === 'measurement_standard') && e.category !== category) return false;
    if (!q) return true;
    return (e.name + ' ' + (e.refId || '') + ' ' + (e.manufacturer || '') + ' ' + (e.modelNumber || '')).toLowerCase().includes(q);
  }).sort((a, b) => {
    const key = state.inventorySort || 'name';
    const pick = (e) => key === 'status' ? equipmentStatusView(e).text : key === 'category' ? equipmentCategoryLabel(e) : key === 'serial' ? (e.refId || '') : (e.name || '');
    return pick(a).localeCompare(pick(b), undefined, { numeric: true }) * (state.inventorySortDir === 'desc' ? -1 : 1);
  });
}
function inventoryPageRows() {
  const list = inventoryFiltered();
  const size = [10, 25, 50].includes(Number(state.inventoryPageSize)) ? Number(state.inventoryPageSize) : 10;
  const pages = Math.max(1, Math.ceil(list.length / size) || 1);
  let page = Math.max(1, Number(state.inventoryPage) || 1);
  if (page > pages) page = pages;
  state.inventoryPage = page;
  const start = (page - 1) * size;
  return { list, page, size, start, pages, rows: list.slice(start, start + size) };
}
function renderInventory(lab, root) {
  if (state.inventorySubTab !== 'equipment_procedures' && state.inventorySubTab !== 'procedure_forms') state.inventorySubTab = 'lab_equipment';
  const sub = state.inventorySubTab;
  if (sub === 'procedure_forms') {
    root.innerHTML = inventoryChrome(sub) + renderProcedureFormsHtml() + '</div>';
    return;
  }
  const inService = state.equipment.filter(e => e.status === 'in_service');
  const measStd = state.equipment.filter(e => e.category === 'measurement_standard');
  const outService = state.equipment.filter(e => e.status === 'out_of_service');

  if (sub === 'equipment_procedures') {
    const procs = state.procedures.filter(p => p.active !== false);
    root.innerHTML = `
      ${inventoryChrome(sub)}
      <div class="card mt-4">
        <div class="px-4 py-3 border-b border-line-2 flex justify-between items-center">
          <div class="text-sm font-semibold ink">Equipment Procedures (${procs.length})</div>
          <button class="btn btn-primary text-xs" onclick="r18_state.currentTab='inventory';r18_state.inventorySubTab='lab_equipment';r18_renderView();">+ Attach to Equipment</button>
        </div>
        ${procs.length === 0 ? '<div class="p-8 text-center text-sm ink-2">No procedures defined. Open equipment from Lab Equipment tab to add procedures.</div>' : procs.map(p => {
          const eq = equipmentById(p.equipmentId);
          return `<div class="px-4 py-3 border-b border-line-2 last:border-0 flex justify-between items-center hover:bg-paper-2">
            <div><div class="text-sm font-medium ink">${escapeHtml(eq?.name || 'Equipment')} · ${escapeHtml(p.name)}</div>
            <div class="text-xs ink-2">${escapeHtml(PROCEDURE_TYPE_LABEL[p.procedureType])} · ${freqLabel(p.frequencyValue, p.frequencyUnit)} · due ${fmtDateShort(p.nextDueAt)}${procedureFormLabel(p) ? ' · ' + escapeHtml(procedureFormLabel(p)) : ''}</div></div>
            <button class="btn btn-view" onclick="r18_openCompleteProcedureModal('${p.id}')">COMPLETE</button>
          </div>`;
        }).join('')}
      </div></div>`;
    return;
  }

  const area = state.inventoryList || 'all';
  const category = state.inventoryCategory || 'all';
  const pageInfo = inventoryPageRows();
  const selected = state.inventorySelected || {};
  const allOn = pageInfo.rows.length > 0 && pageInfo.rows.every(e => selected[e.id]);
  const newCategory = category === 'measurement_standard' || area === 'measurement_standard' ? 'measurement_standard' : 'lab_equipment';
  const stat = (id, count, label, icon) => `<button type="button" class="r18-stat-card${area === id ? ' active' : ''}" onclick="r18_state.inventoryList='${id}'; r18_state.inventoryPage=1; r18_renderView();"><span class="r18-stat-icon">${r18MiniIcon(icon)}</span><span><strong>${count}</strong>${label}</span></button>`;
  const empty = pageInfo.list.length === 0;
  const sortMark = (key) => (state.inventorySort || 'name') === key ? (state.inventorySortDir === 'desc' ? ' ↓' : ' ↑') : '';
  const sortHead = (key, label) => `<th><button type="button" onclick="r18_sortInventory('${key}')">${label}${sortMark(key)}</button></th>`;

  root.innerHTML = `
    ${inventoryChrome(sub)}
    <div class="r18-stat-grid">
      ${stat('in_service', inService.length, 'Total In-Service', 'gauge')}
      ${stat('measurement_standard', measStd.length, 'Measurement Standards', 'gear')}
      ${stat('out_of_service', outService.length, 'Out of Service', 'wrench')}
      ${stat('all', state.equipment.length, 'Total Equipment', 'clip')}
    </div>
    <div class="r18-inv-tools">
      <button class="btn btn-ghost text-xs" type="button" onclick="r18_bulkInventory()" title="Select the rows on this page">${r18MiniIcon('check')} Bulk Select</button>
      <button class="btn btn-ghost text-xs" type="button" disabled title="Coming soon">${r18MiniIcon('sliders')} Customize</button>
      <button class="btn btn-ghost text-xs" type="button" onclick="r18_printVisibleStickers()" title="Choose which equipment stickers to print">${r18MiniIcon('qr')} Print QR Stickers</button>
      <button class="btn btn-ghost text-xs" type="button" onclick="r18_openEquipmentImport()">${r18MiniIcon('upload')} Import</button>
      <button class="btn btn-ghost text-xs" type="button" disabled title="Coming soon">${r18MiniIcon('download')} Export</button>
      <button class="btn btn-primary text-xs" type="button" onclick="r18_openEquipmentModal(null, '${newCategory}')">+ New Equipment</button>
    </div>
    <div class="r18-inv-filters">
      <input class="input r18-inv-search" placeholder="Search equipment…" value="${escapeHtml(state.inventorySearch)}"
        oninput="r18_state.inventorySearch=this.value; r18_state.inventoryPage=1; r18_renderView();" />
      <label>Category
        <select class="select" onchange="r18_state.inventoryCategory=this.value; r18_state.inventoryPage=1; r18_renderView();">
          <option value="all" ${category === 'all' ? 'selected' : ''}>All</option>
          <option value="lab_equipment" ${category === 'lab_equipment' ? 'selected' : ''}>Lab Equipment</option>
          <option value="measurement_standard" ${category === 'measurement_standard' ? 'selected' : ''}>Measurement Standard</option>
        </select>
      </label>
    </div>
    <div class="r18-inv-count">
      <span>${pageInfo.list.length} of ${state.equipment.length} Total Rows</span>
      <span>
        ${pageInfo.pages > 1 ? `<button type="button" class="btn btn-ghost text-xs" ${pageInfo.page <= 1 ? 'disabled' : ''} onclick="r18_inventoryPage(-1)">Prev</button> <button type="button" class="btn btn-ghost text-xs" ${pageInfo.page >= pageInfo.pages ? 'disabled' : ''} onclick="r18_inventoryPage(1)">Next</button>` : ''}
        <label>Display
          <select class="select" onchange="r18_state.inventoryPageSize=Number(this.value); r18_state.inventoryPage=1; r18_renderView();">
            ${[10, 25, 50].map(n => `<option value="${n}" ${pageInfo.size === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </label>
      </span>
    </div>
    ${empty ? '<div class="stub-card">No equipment matches this list.</div>' : `
      <div class="r18-table-box">
        <table class="r18-inv-table">
          <thead><tr>
            <th style="width:36px;"><input type="checkbox" aria-label="Select rows on this page" ${allOn ? 'checked' : ''} onclick="r18_bulkInventory()"></th>
            ${sortHead('name', 'Equipment Name')}
            ${sortHead('serial', 'Serial Number')}
            ${sortHead('category', 'Category')}
            ${sortHead('status', 'Status')}
            <th>QR</th>
          </tr></thead>
          <tbody>
            ${pageInfo.rows.map(e => {
              const status = equipmentStatusView(e);
              return `<tr>
                <td><input type="checkbox" aria-label="Select ${escapeHtml(e.name)}" ${selected[e.id] ? 'checked' : ''} onclick="event.stopPropagation()" onchange="r18_toggleInventoryRow('${e.id}', this.checked)"></td>
                <td><span class="r18-equip-mark"><span class="r18-equip-glyph">${r18MiniIcon(e.category === 'measurement_standard' ? 'gauge' : 'flask')}</span><button type="button" class="r18-equip-open" onclick="r18_openEquipmentDetail('${e.id}')">${escapeHtml(e.name)}</button></span></td>
                <td>${escapeHtml(e.refId || '—')}</td>
                <td>${escapeHtml(equipmentCategoryLabel(e))}</td>
                <td><span class="r18-status ${status.cls}">${status.text}</span></td>
                <td><button type="button" class="r18-qr-btn" onclick="r18_openEquipmentQr('${e.id}')">${r18MiniIcon('qr')} QR</button></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `}
    </div>
  `;
}

function renderInventorySubTabs(active) {
  const tabs = [
    { id: 'lab_equipment', label: 'Lab Equipment', icon: 'flask' },
    { id: 'equipment_procedures', label: 'Equipment Procedures', icon: 'page' },
    { id: 'procedure_forms', label: 'Procedure Forms', icon: 'clip' },
  ];
  return `<div class="r18-inv-tabs">${tabs.map(t =>
    `<button type="button" class="r18-inv-tab${active === t.id ? ' active' : ''}" onclick="r18_state.inventorySubTab='${t.id}'; r18_renderView();">${r18MiniIcon(t.icon)} ${t.label}</button>`
  ).join('')}</div>`;
}

function renderProcedureHistory(lab, root) {
  const mode = state.procedureHistoryMode;
  const status = state.equipmentStatusFilter;

  if (mode === 'completions') {
    const filter = state.procedureHistoryFilter;
    let records = state.procedureRecords;
    if (filter !== 'all') records = records.filter(r => state.procedures.find(p => p.id === r.procedureId)?.procedureType === filter);
    root.innerHTML = `
      <h1 class="r18-page-title mb-4">Procedure History</h1>
      ${renderProcedureHistoryModeTabs(mode)}
      <div class="border-b border-line mb-4 flex gap-1 flex-wrap mt-4">
        <button class="px-4 py-2 text-sm font-medium border-b-2 ${filter === 'all' ? 'tab-active' : 'border-transparent ink-2'}"
          onclick="r18_state.procedureHistoryFilter='all'; r18_renderView();">All (${state.procedureRecords.length})</button>
        ${PROCEDURE_TYPES.map(t => {
          const n = state.procedureRecords.filter(r => state.procedures.find(p => p.id === r.procedureId)?.procedureType === t.id).length;
          return `<button class="px-4 py-2 text-sm font-medium border-b-2 ${filter === t.id ? 'tab-active' : 'border-transparent ink-2'}"
            onclick="r18_state.procedureHistoryFilter='${t.id}'; r18_renderView();">${t.label} (${n})</button>`;
        }).join('')}
      </div>
      ${records.length === 0 ? '<div class="stub-card">No procedure completions yet.</div>' : `<div class="card">${records.map(r => {
        const proc = state.procedures.find(p => p.id === r.procedureId);
        const eq = equipmentById(r.equipmentId);
        const draft = r.formData && r.formData.status === 'draft';
        return `<div class="px-4 py-3 border-b border-line-2 last:border-0 hover:bg-paper-2 cursor-pointer flex justify-between" onclick="r18_openProcedureRecordDetail('${r.id}')">
          <div><div class="text-sm font-medium ink">${escapeHtml(eq?.name || '')} · ${escapeHtml(PROCEDURE_TYPE_LABEL[proc?.procedureType] || '')}</div>
          <div class="text-xs ink-2">${escapeHtml(proc?.name || '')} · ${escapeHtml(draft ? 'In progress' : (r.completedBy || ''))}</div></div>
          <div class="text-xs ink-3 mono">${fmtDateShort(r.completedAt)}</div>
        </div>`;
      }).join('')}</div>`}
    `;
    return;
  }

  const equipment = state.equipment.filter(e => e.category === 'lab_equipment' && e.status === status);
  const groups = {};
  for (const e of equipment) {
    const k = e.subLab || 'Unassigned';
    (groups[k] = groups[k] || []).push(e);
  }

  root.innerHTML = `
    <h1 class="r18-page-title mb-4">Procedure History</h1>
    ${renderProcedureHistoryModeTabs(mode)}
    <div class="border-b border-line mb-4 flex gap-1 mt-4">
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${status === 'in_service' ? 'tab-active' : 'border-transparent ink-2'}"
        onclick="r18_state.equipmentStatusFilter='in_service'; r18_renderView();">In Service (${state.equipment.filter(e => e.category === 'lab_equipment' && e.status === 'in_service').length})</button>
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${status === 'out_of_service' ? 'tab-active' : 'border-transparent ink-2'}"
        onclick="r18_state.equipmentStatusFilter='out_of_service'; r18_renderView();">Out Of Service (${state.equipment.filter(e => e.category === 'lab_equipment' && e.status === 'out_of_service').length})</button>
    </div>
    <div class="text-sm font-semibold ink mb-3">Equipment Records</div>
    ${Object.keys(groups).length === 0 ? '<div class="stub-card">No equipment in this category.</div>' : Object.entries(groups).map(([subLab, items]) => {
      const open = state.expandedSubLabs[subLab] !== false;
      return `
        <div class="mb-2">
          <div class="r18-accordion-hd" onclick="r18_state.expandedSubLabs['${subLab.replace(/'/g, "\\'")}']=${!open}; r18_renderView();">
            <span class="text-sm font-medium ink">${escapeHtml(subLab)}</span>
            <span class="text-xs ink-2">${items.length} Equipment <span style="font-size:16px;margin-left:8px">${open ? '−' : '+'}</span></span>
          </div>
          ${open ? `<div class="r18-accordion-bd">
            ${items.map(e => `
              <div class="px-4 py-3 border-b border-line-2 last:border-0 hover:bg-paper-2 cursor-pointer flex justify-between gap-2" onclick="r18_openEquipmentDetail('${e.id}')">
                <div class="text-sm ink">${escapeHtml(e.name)} <span class="ink-2">(Model#: ${escapeHtml(e.modelNumber || '—')}, Ref ID: ${escapeHtml(e.refId || '—')})</span></div>
                <button class="btn btn-ghost text-xs shrink-0" onclick="event.stopPropagation();r18_openEquipmentQr('${e.id}')">QR</button>
              </div>
            `).join('')}
          </div>` : ''}
        </div>`;
    }).join('')}
    <div class="mt-4"><button class="btn btn-primary text-xs" onclick="r18_openEquipmentModal(null, 'lab_equipment')">+ Add Equipment</button></div>
  `;
}

function renderProcedureHistoryModeTabs(active) {
  return `<div class="border-b border-line flex gap-1">
    <button class="px-4 py-2 text-sm font-medium border-b-2 ${active === 'equipment' ? 'tab-active' : 'border-transparent ink-2'}"
      onclick="r18_state.procedureHistoryMode='equipment'; r18_renderView();">Equipment Records</button>
    <button class="px-4 py-2 text-sm font-medium border-b-2 ${active === 'completions' ? 'tab-active' : 'border-transparent ink-2'}"
      onclick="r18_state.procedureHistoryMode='completions'; r18_renderView();">Completion Log</button>
  </div>`;
}

/* ---------- EQUIPMENT QR STICKERS ---------- */
function equipmentScanUrl(id) {
  const base = String(window.location.href || '').split('#')[0].split('?')[0];
  return base + '?equip=' + encodeURIComponent(id);
}
window.r18_equipmentScanUrl = equipmentScanUrl;

function equipmentIntervalState(eq, procs) {
  const marks = [];
  const cal = daysFromNow(eq && eq.nextCalibration);
  if (cal != null) marks.push(cal);
  (procs || []).forEach(p => {
    if (!p || p.active === false) return;
    const d = daysFromNow(p.nextDueAt);
    if (d != null) marks.push(d);
  });
  if (!marks.length) return { kind: 'none', label: 'No due date on file' };
  const worst = Math.min.apply(null, marks);
  if (worst < 0) return { kind: 'late', label: 'Past due' };
  if (worst <= 30) return { kind: 'soon', label: worst === 0 ? 'Due today' : 'Due within 30 days' };
  return { kind: 'ok', label: 'In calibration' };
}

function paintEquipmentQr(el, text, size) {
  if (!el) return;
  el.innerHTML = '';
  if (typeof QRCode !== 'function') {
    el.textContent = text;
    return;
  }
  try {
    new QRCode(el, {
      text: text,
      width: size,
      height: size,
      colorDark: '#0f1d2e',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M,
    });
  } catch (e) {
    el.textContent = text;
  }
}

function qrImageData(el) {
  if (!el) return '';
  const canvas = el.querySelector('canvas');
  const img = el.querySelector('img');
  if (canvas && canvas.toDataURL) {
    try { return canvas.toDataURL('image/png'); } catch (e) {}
  }
  if (img && img.src) return img.src;
  return '';
}

function renderQrDataUrl(text, size) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-2400px;top:0;';
    document.body.appendChild(host);
    paintEquipmentQr(host, text, size);
    setTimeout(() => {
      const src = qrImageData(host);
      host.remove();
      resolve(src);
    }, 40);
  });
}

function stickerDocument(body) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Equipment sticker</title><style>'
    + '@page{size:1.5in 1.5in;margin:0}'
    + 'html,body{margin:0;padding:0;background:#fff;color:#111}'
    + '.r18-sticker{width:1.5in;height:1.5in;box-sizing:border-box;padding:0.06in 0.05in 0.04in;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;overflow:hidden;page-break-after:always;break-after:page}'
    + '.r18-sticker img{display:block;width:0.95in;height:0.95in;margin:0 auto}'
    + '.r18-sticker-name{margin-top:0.03in;font:700 7pt/1.05 Arial,sans-serif;max-width:1.38in;text-align:center}'
    + '.r18-sticker-ref{font:6.5pt/1.05 ui-monospace,Menlo,monospace;max-width:1.38in;text-align:center}'
    + '</style></head><body>' + body + '</body></html>';
}

function stickerLabel(eq, src) {
  const img = src
    ? '<img alt="" src="' + src + '">'
    : '<div class="r18-sticker-ref">' + escapeHtml(equipmentScanUrl(eq.id)) + '</div>';
  return '<div class="r18-sticker">' + img
    + '<div class="r18-sticker-name">' + escapeHtml(eq.name || 'Equipment') + '</div>'
    + '<div class="r18-sticker-ref">' + escapeHtml(eq.refId || '') + '</div></div>';
}
window.r18_stickerLabel = stickerLabel;
window.r18_stickerDocument = stickerDocument;

async function stickerSheetHtml(list) {
  const parts = [];
  for (const eq of list) {
    const src = await renderQrDataUrl(equipmentScanUrl(eq.id), 280);
    parts.push(stickerLabel(eq, src));
  }
  return stickerDocument(parts.join(''));
}
window.r18_stickerSheetHtml = stickerSheetHtml;

function stickerPrintDefaultSelected(list, inventorySelected) {
  const rows = (list || []).filter(e => e && e.id);
  const picked = rows.filter(e => inventorySelected && inventorySelected[e.id]);
  const source = picked.length ? picked : rows;
  const ids = {};
  source.forEach(e => { ids[e.id] = true; });
  return ids;
}
function stickerPrintChosen(list, selected) {
  return (list || []).filter(e => e && e.id && selected && selected[e.id]);
}
function stickerPrintCountLabel(n) {
  if (n === 1) return 'Print 1 sticker';
  return 'Print ' + n + ' stickers';
}
function stickerPrintPickerHtml(list, selected) {
  const rows = list || [];
  const chosen = stickerPrintChosen(rows, selected);
  const n = chosen.length;
  const total = rows.length;
  const allOn = total > 0 && n === total;
  const printLabel = stickerPrintCountLabel(n);
  const items = rows.map(e => {
    const on = !!(selected && selected[e.id]);
    return '<label class="r18-sticker-pick-row">'
      + '<input type="checkbox" data-eq-id="' + escapeHtml(e.id) + '" aria-label="Print sticker for ' + escapeHtml(e.name || 'Equipment') + '"'
      + (on ? ' checked' : '') + ' onchange="r18_toggleStickerPrint(\'' + String(e.id).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + '\', this.checked)">'
      + '<span><span class="r18-sticker-pick-name">' + escapeHtml(e.name || 'Equipment') + '</span>'
      + '<span class="r18-sticker-pick-ref">' + escapeHtml(e.refId || e.serialNumber || '') + '</span></span></label>';
  }).join('');
  return '<div class="p-5" id="r18-sticker-pick">'
    + '<h2 class="text-xl serif font-semibold ink">Print QR stickers</h2>'
    + '<p class="text-sm ink-2 mt-1">Choose which equipment to print. Only checked rows go to the printer — not the whole list.</p>'
    + '<div class="r18-sticker-pick-toolbar">'
    + '<label class="r18-sticker-pick-all"><input type="checkbox" id="r18-sticker-pick-all" aria-label="Select all equipment"'
    + (allOn ? ' checked' : '') + ' onchange="r18_stickerPrintSelectAll(this.checked)"> Select all</label>'
    + '<button type="button" class="btn btn-ghost text-xs" onclick="r18_stickerPrintSelectAll(false)">Select none</button>'
    + '<span class="r18-sticker-pick-count" id="r18-sticker-pick-count">' + n + ' of ' + total + ' selected</span>'
    + '</div>'
    + '<div class="r18-sticker-pick-list" id="r18-sticker-pick-list">'
    + (items || '<div class="r18-sticker-pick-empty">No equipment in this list.</div>')
    + '</div>'
    + '<div class="flex justify-end gap-2 mt-4">'
    + '<button class="btn btn-ghost" type="button" onclick="r18_closeModal()">Cancel</button>'
    + '<button class="btn btn-primary" type="button" id="r18-sticker-pick-print"' + (n === 0 ? ' disabled' : '')
    + ' onclick="r18_confirmStickerPrint()">' + printLabel + '</button>'
    + '</div></div>';
}
window.r18_stickerPrintDefaultSelected = stickerPrintDefaultSelected;
window.r18_stickerPrintChosen = stickerPrintChosen;
window.r18_stickerPrintPickerHtml = stickerPrintPickerHtml;

function refreshStickerPrintPickerChrome() {
  const n = stickerPrintChosen(state.stickerPrintList, state.stickerPrintSelected).length;
  const total = (state.stickerPrintList || []).length;
  const count = document.getElementById('r18-sticker-pick-count');
  if (count) count.textContent = n + ' of ' + total + ' selected';
  const btn = document.getElementById('r18-sticker-pick-print');
  if (btn) {
    btn.disabled = n === 0;
    btn.textContent = stickerPrintCountLabel(n);
  }
  const master = document.getElementById('r18-sticker-pick-all');
  if (master) master.checked = n > 0 && n === total;
}

window.r18_openStickerPrintPicker = () => {
  showModal(stickerPrintPickerHtml(state.stickerPrintList || [], state.stickerPrintSelected || {}), { wide: true });
};
window.r18_toggleStickerPrint = (id, on) => {
  if (!state.stickerPrintSelected) state.stickerPrintSelected = {};
  if (on) state.stickerPrintSelected[id] = true;
  else delete state.stickerPrintSelected[id];
  refreshStickerPrintPickerChrome();
};
window.r18_stickerPrintSelectAll = (on) => {
  const ids = {};
  if (on) (state.stickerPrintList || []).forEach(e => { if (e && e.id) ids[e.id] = true; });
  state.stickerPrintSelected = ids;
  window.r18_openStickerPrintPicker();
};
window.r18_confirmStickerPrint = async () => {
  const list = stickerPrintChosen(state.stickerPrintList, state.stickerPrintSelected);
  if (!list.length) { toast('Select at least one sticker to print.'); return; }
  const ok = openStickerWindow(await stickerSheetHtml(list));
  if (ok) closeModal();
};

function openStickerWindow(html) {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank');
  if (!w) {
    URL.revokeObjectURL(url);
    toast('Allow pop-ups to print the stickers.');
    return false;
  }
  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    setTimeout(() => {
      try { w.focus(); w.print(); } catch (e) {}
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }, 200);
  };
  w.addEventListener('load', print);
  setTimeout(print, 800);
  return true;
}

window.r18_bulkInventory = () => {
  const page = inventoryPageRows();
  if (!state.inventorySelected) state.inventorySelected = {};
  const allOn = page.rows.length && page.rows.every(e => state.inventorySelected[e.id]);
  page.rows.forEach(e => {
    if (allOn) delete state.inventorySelected[e.id];
    else state.inventorySelected[e.id] = true;
  });
  renderView();
};
window.r18_toggleInventoryRow = (id, on) => {
  if (!state.inventorySelected) state.inventorySelected = {};
  if (on) state.inventorySelected[id] = true;
  else delete state.inventorySelected[id];
};
window.r18_inventoryPage = (dir) => {
  state.inventoryPage = Math.max(1, (Number(state.inventoryPage) || 1) + dir);
  renderView();
};
window.r18_sortInventory = (key) => {
  if (state.inventorySort === key) state.inventorySortDir = state.inventorySortDir === 'desc' ? 'asc' : 'desc';
  else { state.inventorySort = key; state.inventorySortDir = 'asc'; }
  state.inventoryPage = 1;
  renderView();
};

window.r18_printEquipmentSticker = async (id) => {
  const eq = equipmentById(id);
  if (!eq) return;
  openStickerWindow(await stickerSheetHtml([eq]));
};

window.r18_printVisibleStickers = () => {
  const list = inventoryFiltered();
  if (!list.length) { toast('No equipment in this list.'); return; }
  state.stickerPrintList = list;
  state.stickerPrintSelected = stickerPrintDefaultSelected(list, state.inventorySelected);
  window.r18_openStickerPrintPicker();
};

function rememberEquipmentRows(eq, procs, records) {
  if (eq && !state.equipment.some(e => e.id === eq.id)) state.equipment.push(eq);
  (procs || []).forEach(row => {
    const i = state.procedures.findIndex(x => x.id === row.id);
    if (i >= 0) state.procedures[i] = row;
    else state.procedures.push(row);
  });
  (records || []).forEach(row => {
    if (!state.procedureRecords) state.procedureRecords = [];
    const i = state.procedureRecords.findIndex(x => x.id === row.id);
    if (i >= 0) state.procedureRecords[i] = row;
    else state.procedureRecords.push(row);
  });
}

function procedureDueBadge(p) {
  const days = daysFromNow(p.nextDueAt);
  if (days == null) return '<span class="text-xs ink-3">no due date</span>';
  if (days < 0) return '<span class="badge badge-danger">' + Math.abs(days) + 'd past due</span>';
  if (days <= 30) return '<span class="badge badge-warn">due in ' + days + 'd</span>';
  return '<span class="text-xs ink-3">due ' + fmtDateShort(p.nextDueAt) + '</span>';
}

function fmtDateNum(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[2] + '/' + m[3] + '/' + m[1] : '';
}

function equipmentFact(label, value) {
  const shown = value == null || String(value).trim() === '' ? 'N/A' : String(value);
  return '<div class="r18-eq-fact"><div class="r18-eq-fact-k">' + escapeHtml(label) + '</div><div class="r18-eq-fact-v">' + escapeHtml(shown) + '</div></div>';
}

function soonestProcedure(eq, procs) {
  const rows = (procs || []).filter(p => p && p.active !== false && p.nextDueAt);
  rows.sort((a, b) => String(a.nextDueAt).localeCompare(String(b.nextDueAt)));
  if (rows.length) return rows[0];
  if (eq && eq.nextCalibration) return { id: '', name: 'Calibration', nextDueAt: eq.nextCalibration };
  return null;
}

function equipmentRecordHtml(eq, procs, records) {
  const active = (procs || []).filter(p => p && p.active !== false);
  const upcoming = soonestProcedure(eq, active);
  const recent = (records || []).slice().sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || ''))).slice(0, 8);
  const inService = eq.status !== 'out_of_service';
  const serial = eq.serialNumber || eq.refId || '';
  const photo = eq.photo ? '<img src="' + eq.photo + '" alt="" />' : '<span>No Image</span>';
  const cat = eq.category === 'measurement_standard' ? 'Measurement Standard' : 'Lab Equipment';
  const upcomingDate = upcoming ? fmtDateNum(upcoming.nextDueAt) : fmtDateNum(eq.nextCalibration);
  const perform = "r18_openPerformProcedures('" + eq.id + "')";
  const statusBtn = inService
    ? '<button class="btn btn-danger" onclick="r18_setEquipmentStatus(\'' + eq.id + '\',\'out_of_service\')">Take Out of Service</button>'
    : '<button class="btn btn-primary" onclick="r18_setEquipmentStatus(\'' + eq.id + '\',\'in_service\')">Return to Service</button>';
  return `
    <div class="p-5 r18-eq-record" id="r18-equip-record">
      <div class="r18-eq-record-bar">
        <div>
          <div class="r18-eq-record-title">${escapeHtml(eq.name || 'Equipment')}</div>
          <div class="text-xs ink-3 mono">${escapeHtml(serial)}</div>
        </div>
        <button class="btn btn-ghost text-xs" onclick="r18_closeModal()">Close</button>
      </div>
      <div class="r18-eq-detail">
        <div class="r18-eq-side">
          <div class="r18-eq-photo">${photo}</div>
          <div class="r18-eq-side-name">${escapeHtml(eq.name || '')}</div>
          <div class="r18-eq-tag">${escapeHtml(cat)}</div>
          <div class="r18-eq-service">${inService ? 'In Service' : 'Out of Service'}</div>
          <div class="r18-eq-service-k">In Service Date</div>
          <div class="r18-eq-service-date">${escapeHtml(fmtDateNum(eq.inServiceDate) || 'N/A')}</div>
          <div class="r18-eq-actions">
            <button class="btn btn-ghost" onclick="r18_openEquipmentModal('${eq.id}')">Edit Info &amp; Procedures</button>
            <button class="btn btn-primary" onclick="${perform}">Perform Procedures</button>
            <button class="btn btn-ghost" onclick="document.getElementById('r18-eq-history').scrollIntoView({block:'nearest'})">View Procedure History</button>
            <button class="btn btn-ghost" onclick="r18_openEquipmentQr('${eq.id}')">Print sticker</button>
            ${statusBtn}
          </div>
        </div>
        <div>
          <div class="r18-eq-facts">
            ${equipmentFact('Equipment nickname', eq.name)}
            ${equipmentFact('Internal reference ID', eq.refId)}
            ${equipmentFact('Location', eq.subLab)}
            ${equipmentFact('Model number', eq.modelNumber)}
            ${equipmentFact('Serial number', serial)}
            ${equipmentFact('Manufacturer', eq.manufacturer)}
            ${equipmentFact('Date received', fmtDateNum(eq.dateReceived))}
            ${equipmentFact('Condition received', eq.conditionReceived)}
            ${equipmentFact('Initial cost', eq.initialCost)}
            <div class="r18-eq-fact r18-eq-upcoming">
              <div class="r18-eq-fact-k">Upcoming calibration</div>
              <div class="r18-eq-fact-v">${escapeHtml(upcomingDate || 'N/A')}</div>
              ${upcoming && upcoming.name ? `<div class="text-sm ink mt-1">${escapeHtml(upcoming.name)}</div>` : ''}
            </div>
          </div>
          <div class="text-sm font-semibold ink mt-4 mb-2">Procedures</div>
          ${active.length === 0 ? '<div class="text-sm ink-2 italic">No procedures on this equipment.</div>' : `<div class="card">${active.map(p => `
            <div class="px-4 py-3 border-b border-line-2 last:border-0 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-sm font-medium ink">${escapeHtml(PROCEDURE_TYPE_LABEL[p.procedureType] || p.procedureType)} — ${escapeHtml(p.name)}</div>
                <div class="text-xs ink-2 mt-0.5">${freqLabel(p.frequencyValue, p.frequencyUnit)}${p.lastCompletedAt ? ' · last ' + fmtDateShort(p.lastCompletedAt) : ''}${procedureFormLabel(p) ? ' · ' + escapeHtml(procedureFormLabel(p)) : ''}</div>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${procedureDueBadge(p)}
                ${(state.procedureRecords || []).some(r => r.procedureId === p.id && r.formData && r.formData.status === 'draft') ? '<span class="badge badge-warn">in progress</span>' : ''}
                <button class="btn btn-primary text-xs" onclick="r18_openCompleteProcedureModal('${p.id}')">Complete</button>
                <button class="btn btn-ghost text-xs" onclick="r18_openProcedureModal('${p.id}', '${eq.id}')">Edit</button>
              </div>
            </div>`).join('')}</div>`}
          <div id="r18-eq-history" class="text-sm font-semibold ink mt-4 mb-2">Procedure history</div>
          ${recent.length === 0 ? '<div class="text-sm ink-2 italic">No procedure history yet.</div>' : `<div class="card">${recent.map(r => {
            const draft = r.formData && r.formData.status === 'draft';
            return `
            <div class="px-4 py-3 border-b border-line-2 last:border-0 flex justify-between gap-3 cursor-pointer hover:bg-paper-2" onclick="r18_openProcedureRecordDetail('${r.id}')">
              <div class="text-sm ink">${escapeHtml(draft ? 'In progress' : (r.completedBy || 'Completed'))}${!draft && r.result ? ' · ' + escapeHtml(r.result) : ''}</div>
              <div class="text-xs ink-3 mono">${fmtDateShort(r.completedAt)}</div>
            </div>`;
          }).join('')}</div>`}
        </div>
      </div>
    </div>`;
}

function showEquipmentStatusSheet(eq, procs, records) {
  showModal(equipmentRecordHtml(eq, procs, records), { wide: true, sheet: true });
}

window.r18_setEquipmentStatus = async (id, status) => {
  const eq = equipmentById(id);
  if (!eq || (status !== 'in_service' && status !== 'out_of_service')) return;
  const next = Object.assign({}, eq, { status });
  try {
    if (db && repo) await repo.put('equipment', next);
  } catch (e) {
    toast('Could not update service status');
    return;
  }
  const i = state.equipment.findIndex(e => e.id === id);
  if (i >= 0) state.equipment[i] = next;
  renderView();
  window.r18_openEquipmentDetail(id);
};

window.r18_showEquipmentStatus = (equipmentId) => {
  const eq = equipmentById(equipmentId);
  if (!eq) return;
  const procs = proceduresForEquipment(eq.id);
  const records = (state.procedureRecords || []).filter(r => r.equipmentId === eq.id);
  showEquipmentStatusSheet(eq, procs, records);
};

window.r18_openEquipmentQr = (id) => {
  const eq = equipmentById(id);
  if (!eq) return;
  const url = equipmentScanUrl(eq.id);
  showModal(`
    <div class="p-5" id="r18-equip-qr">
      <h2 class="text-xl serif font-semibold ink">Equipment QR</h2>
      <p class="text-sm ink-2 mt-1">Stick this on the equipment. A scan opens the calibration status in LabTrak.</p>
      <div class="r18-sticker-preview">
        <div id="r18-sticker-qr"></div>
        <div class="r18-sticker-name">${escapeHtml(eq.name || '')}</div>
        <div class="r18-sticker-ref ink-2 mono">${escapeHtml(eq.refId || '')}</div>
      </div>
      <div class="text-xs ink-3 mono" style="word-break:break-all;">${escapeHtml(url)}</div>
      <div class="flex justify-end gap-2 mt-4">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Close</button>
        <button class="btn btn-primary" onclick="r18_printEquipmentSticker('${eq.id}')">Print sticker</button>
      </div>
    </div>
  `);
  paintEquipmentQr(document.getElementById('r18-sticker-qr'), url, 96);
};

window.r18_openEquipmentFromLink = async (id) => {
  const wanted = String(id || '').trim();
  if (!wanted) return;
  if (typeof switchView === 'function') switchView('r18');
  if (db) {
    try { await window.r18Init(); } catch (e) { console.warn('R18 init from equipment QR failed:', e); }
  }
  let eq = equipmentById(wanted);
  if (!eq && db && repo) {
    try { eq = await repo.get('equipment', wanted); } catch (e) { eq = null; }
  }
  if (!eq) {
    showModal(`
      <div class="p-5">
        <h2 class="text-xl serif font-semibold ink">Equipment not found</h2>
        <p class="text-sm ink-2 mt-2">This sticker does not match a piece of equipment in LabTrak.</p>
        <div class="flex justify-end mt-4"><button class="btn btn-ghost" onclick="r18_closeModal()">Close</button></div>
      </div>
    `);
    return;
  }
  if (eq.labId && state.currentLabId && eq.labId !== state.currentLabId && db) {
    try { await switchLab(eq.labId); } catch (e) { console.warn(e); }
    eq = equipmentById(wanted) || eq;
  }
  let procs = proceduresForEquipment(eq.id);
  let records = (state.procedureRecords || []).filter(r => r.equipmentId === eq.id);
  if (db && repo) {
    try {
      const loaded = await Promise.all([
        repo.query('procedures', 'equipmentId', eq.id),
        repo.query('procedure_records', 'equipmentId', eq.id),
      ]);
      if (Array.isArray(loaded[0])) procs = loaded[0];
      if (Array.isArray(loaded[1])) records = loaded[1];
    } catch (e) {
      console.warn('equipment QR lookup failed:', e);
    }
  }
  rememberEquipmentRows(eq, procs, records);
  state.currentTab = 'inventory';
  renderTabs();
  renderView();
  showEquipmentStatusSheet(eq, procs, records);
};

/* ---------- EQUIPMENT DETAIL + PROCEDURES ---------- */
window.r18_openEquipmentDetail = (equipmentId) => {
  const eq = equipmentById(equipmentId);
  if (!eq) return;
  const procs = proceduresForEquipment(equipmentId);
  const records = (state.procedureRecords || []).filter(r => r.equipmentId === eq.id);
  showEquipmentStatusSheet(eq, procs, records);
};

window.r18_openProcedureModal = (procedureId, equipmentId) => {
  const proc = procedureId ? state.procedures.find(p => p.id === procedureId) : null;
  const eq = equipmentById(proc?.equipmentId || equipmentId);
  if (!eq) return;
  const isEdit = !!proc;
  const explicitForm = procedureBuiltinFormKey(proc);
  const customForm = !explicitForm && proc && procedureTemplate(proc) ? proc.formTemplateId : '';
  const selectedForm = explicitForm || customForm || '';
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">${isEdit ? 'Edit' : 'Add'} Procedure</h2>
      <div class="text-sm ink-2 mb-4">For ${escapeHtml(eq.name)} (${escapeHtml(eq.refId || '—')})</div>
      <div class="grid gap-3">
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label">Procedure Type</label>
            <select class="select" id="proc-type">
              ${PROCEDURE_TYPES.map(t => `<option value="${t.id}" ${proc?.procedureType === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
          </div>
          <div><label class="label">Procedure Name</label><input class="input" id="proc-name" value="${escapeHtml(proc?.name || '')}" placeholder="e.g. Annual Calibration" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Frequency</label><input type="number" min="1" class="input" id="proc-freq-val" value="${proc?.frequencyValue || 12}" /></div>
          <div><label class="label">Unit</label>
            <select class="select" id="proc-freq-unit">
              ${['days','weeks','months','years'].map(u => `<option value="${u}" ${(proc?.frequencyUnit || 'months') === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
        </div>
        <div><label class="label">Next Due Date</label><input type="date" class="input" id="proc-next-due" value="${fmtDateInput(proc?.nextDueAt)}" /></div>
        <div><label class="label">Instructions / Form Notes</label><textarea class="textarea" id="proc-instructions" rows="3">${escapeHtml(stripBuiltinFormMarker(proc?.instructions || ''))}</textarea></div>
        <div>
          <label class="label">Procedure form</label>
          ${builtinFormPickerHtml(selectedForm, { id: 'proc-form', includeCustom: true })}
          <div class="text-xs ink-2 mt-1">Pick a built-in R-18 sheet, or a custom form from Inventory → Procedure Forms. ${escapeHtml(builtinFormHint(eq, proc || { name: eq.name }, selectedForm))}</div>
        </div>
        ${isEdit ? `<div><label class="label">Status</label><select class="select" id="proc-active"><option value="true" ${proc.active !== false ? 'selected' : ''}>Active</option><option value="false" ${proc.active === false ? 'selected' : ''}>Inactive</option></select></div>` : ''}
      </div>
      <div class="flex justify-between gap-2 mt-5">
        <div>${isEdit ? `<button class="btn btn-danger" onclick="r18_deleteProcedure('${proc.id}', '${eq.id}')">Delete</button>` : ''}</div>
        <div class="flex gap-2">
          <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
          <button class="btn btn-primary" onclick="r18_saveProcedure('${proc?.id || ''}', '${eq.id}')">Save</button>
        </div>
      </div>
    </div>
  `);
};

window.r18_saveProcedure = async (id, equipmentId) => {
  const existing = id ? state.procedures.find(p => p.id === id) : null;
  const name = document.getElementById('proc-name').value.trim();
  if (!name) return toast('Procedure name required');
  const freqVal = parseInt(document.getElementById('proc-freq-val').value, 10) || 1;
  const freqUnit = document.getElementById('proc-freq-unit').value;
  const nextDueRaw = document.getElementById('proc-next-due').value;
  const proc = {
    id: id || uuid(),
    labId: state.currentLabId,
    equipmentId,
    procedureType: document.getElementById('proc-type').value,
    name,
    frequencyValue: freqVal,
    frequencyUnit: freqUnit,
    nextDueAt: nextDueRaw ? new Date(nextDueRaw).toISOString() : (existing?.nextDueAt || addFrequency(now(), freqVal, freqUnit)),
    instructions: document.getElementById('proc-instructions').value.trim(),
    active: existing ? document.getElementById('proc-active').value === 'true' : true,
    lastCompletedAt: existing?.lastCompletedAt || null,
    createdAt: existing?.createdAt,
  };
  const formEl = document.getElementById('proc-form');
  const picked = formEl ? String(formEl.value || '') : '';
  if (r18BuiltinFormById(picked)) {
    applyBuiltinFormToProcedure(proc, picked);
  } else if (picked) {
    proc.instructions = writeBuiltinFormMarker(proc.instructions, '');
    proc.formTemplateId = picked;
  } else if (formEl) {
    applyBuiltinFormToProcedure(proc, '');
    proc.formTemplateId = null;
  }
  try {
    await repo.put('procedures', proc);
  } catch (e) {
    console.error(e);
    const msg = String((e && (e.message || e.details)) || '');
    if (/form_template/i.test(msg)) {
      toast('Custom forms need a one-time database update. Open Inventory → Procedure Forms.');
      return;
    }
    toast('Could not save this procedure.');
    return;
  }
  closeModal();
  await refreshAll();
  renderView();
  toast(id ? 'Procedure updated' : 'Procedure added');
};

window.r18_deleteProcedure = async (id, equipmentId) => {
  if (!confirm('Delete this procedure and its schedule?')) return;
  await repo.delete('procedures', id);
  closeModal();
  await refreshAll();
  window.r18_openEquipmentDetail(equipmentId);
  toast('Procedure deleted');
};

/* Built-in procedure sheets, plus forms a lab builds under Inventory → Procedure Forms. */
const CALIPER_FORM_ID = 'caliper_calibration';
const SIEVE_FORM_ID = 'sieve_inspection';
const GROOVE_FORM_ID = 'grooving_tool';
const HYDRO_FORM_ID = 'hydrometer_inspection';
const GLASS_FORM_ID = 'glass_plate';
const PYC_FORM_ID = 'pycnometer_calibration';
const UNITWT_FORM_ID = 'unit_weight_calibration';
const LA_FORM_ID = 'la_abrasion_verification';
const LASP_FORM_ID = 'la_spheres_verification';
const TAMP_FORM_ID = 'tamping_rod_verification';
const SHAKER_FORM_ID = 'mech_shaker_thoroughness';
const AGG_SHAKER_FORM_ID = 'agg_shaker_verification';
const OVEN_FORM_ID = 'oven_temperature_verification';
const CONE_FORM_ID = 'cone_tamper_verification';
let caliperSheetReturn = null;
function caliperCleanText(value, fallback) {
  const text = String(value == null ? '' : value).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return text || fallback;
}
function caliperToken(value, fallback) {
  const token = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  return /^[a-z]/.test(token) ? token : fallback;
}
function defaultCaliperLabels() {
  return {
    procedure: 'Procedure',
    calibration: 'Calibration',
    remarks: 'Remarks',
    instrument: 'Instrument',
    date: 'Date',
    serial: 'Serial Number',
    previous: 'Previous',
    reason: 'Reason',
    nextDue: 'Next Due',
    verified: 'Verified By',
    approved: 'Approved By',
    approvedDate: 'Date',
  };
}
function defaultCaliperGauges() {
  return [
    { id: 'g1', label: 'Gauge 1', serialLabel: 'Serial Number' },
    { id: 'g2', label: 'Gauge 2', serialLabel: 'Serial Number' },
  ];
}
function defaultCaliperColumns() {
  return [
    { id: 'c1', valueKey: 'g1', measureKey: 'm1', valueLabel: 'Gauge 1 Value', measureLabel: 'Measure 1' },
    { id: 'c2', valueKey: 'g2', measureKey: 'm2', valueLabel: 'Gauge 2 Value', measureLabel: 'Measure 2' },
    { id: 'c3', valueKey: 'g3', measureKey: 'm3', valueLabel: 'Gauge 3 Value', measureLabel: 'Measure 3' },
  ];
}
function defaultCaliperRows() {
  return [
    { id: 'zero', label: 'Zero' },
    { id: 'block', label: 'Block' },
  ];
}
function defaultCaliperSteps() {
  return [
    'Calibrate annually, or when put into service, or when needed.',
    'Inspect the measuring instrument and determine if it is in good working order.',
    'Check the zero point. Record the measurement and adjust to zero if needed. (Caliper must be verified/calibrated over the range of use).',
    'Wear gloves. Select the appropriate gage block or comparator.',
    'Record the gage and certified value.',
    'Measure the gage and record the value.',
    'Calipers readable to 0.001 inch (0.025 mm) and within +/- 0.002 of gage blocks.',
    'Repeat 4-7 with a second gage if it is judged necessary.',
    'Adjust the instrument to read correctly. If it cannot be corrected, then send it out for repair or replacement. Do not use it until it is corrected.',
  ];
}
function normalizeCaliperLabels(raw) {
  const base = defaultCaliperLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeCaliperGauges(raw) {
  const base = defaultCaliperGauges();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 4).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'g' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({
      id: id,
      label: caliperCleanText(item && item.label, 'Gauge ' + (index + 1)),
      serialLabel: caliperCleanText(item && item.serialLabel, 'Serial Number'),
    });
  });
  return list.length ? list : base;
}
function normalizeCaliperColumns(raw) {
  const base = defaultCaliperColumns();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const keys = { pf: true };
  const takeKey = (wanted, prefix, index) => {
    let key = caliperToken(wanted, prefix + (index + 1));
    if (key === 'pf') key = prefix + (index + 1);
    while (keys[key]) key = key + 'x';
    keys[key] = true;
    return key;
  };
  const list = [];
  raw.slice(0, 4).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'c' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({
      id: id,
      valueKey: takeKey(item && item.valueKey, 'g', index),
      measureKey: takeKey(item && item.measureKey, 'm', index),
      valueLabel: caliperCleanText(item && item.valueLabel, 'Gauge ' + (index + 1) + ' Value'),
      measureLabel: caliperCleanText(item && item.measureLabel, 'Measure ' + (index + 1)),
    });
  });
  return list.length ? list : base;
}
function normalizeCaliperRows(raw) {
  const base = defaultCaliperRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    if (id === 'pf') id = 'r' + (index + 1);
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id, label: caliperCleanText(item && item.label, 'Row ' + (index + 1)) });
  });
  return list.length ? list : base;
}
function defaultCaliperSheet() {
  return {
    formKey: CALIPER_FORM_ID,
    title: 'Calibration of Micrometers and Calipers',
    footer: 'Calibration of Micrometers & Calipers – Updated May 7, 2025',
    tolerance: 0.002,
    note: 'Readable to 0.001 inch (0.025 mm). Each measurement must be within +/- 0.002 of the gage block.',
    corner: '-Zero-',
    passLabel: 'Pass / Fail',
    labels: defaultCaliperLabels(),
    gauges: defaultCaliperGauges(),
    columns: defaultCaliperColumns(),
    rows: defaultCaliperRows(),
    steps: defaultCaliperSteps(),
  };
}
function definitionObject(template) {
  let def = template && template.definition;
  if (typeof def === 'string') {
    try { def = JSON.parse(def); } catch (e) { def = null; }
  }
  return def && typeof def === 'object' ? def : null;
}
function caliperTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === CALIPER_FORM_ID;
  }) || null;
}
function normalizeCaliperSheet(raw) {
  const base = defaultCaliperSheet();
  const src = raw || {};
  const steps = Array.isArray(src.steps) ? src.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 30) : [];
  const tolerance = Number(src.tolerance);
  return {
    formKey: CALIPER_FORM_ID,
    title: String(src.title || base.title).trim() || base.title,
    footer: String(src.footer || '').trim() || base.footer,
    note: src.note == null ? base.note : String(src.note),
    tolerance: Number.isFinite(tolerance) && tolerance > 0 ? tolerance : base.tolerance,
    corner: caliperCleanText(src.corner, base.corner),
    passLabel: caliperCleanText(src.passLabel, base.passLabel),
    labels: normalizeCaliperLabels(src.labels),
    gauges: normalizeCaliperGauges(src.gauges),
    columns: normalizeCaliperColumns(src.columns),
    rows: normalizeCaliperRows(src.rows),
    steps: steps.length ? steps : base.steps.slice(),
  };
}
function caliperSheetDefinition() {
  const saved = caliperTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === CALIPER_FORM_ID) return normalizeCaliperSheet(def);
  return defaultCaliperSheet();
}
function formatCaliperTol(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0.002';
  return String(Math.round(num * 1000000) / 1000000);
}
function caliperActiveTolerance() {
  const root = document.getElementById('r18-cal-form');
  const n = root ? parseFloat(root.dataset.tolerance) : NaN;
  if (Number.isFinite(n) && n > 0) return n;
  return caliperSheetDefinition().tolerance;
}
function sheetForCaliper(data) {
  if (data && data.sheet && Array.isArray(data.sheet.steps) && data.sheet.steps.length) return normalizeCaliperSheet(data.sheet);
  return caliperSheetDefinition();
}

function isoDay(iso) {
  const m = String(iso || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}
function formBag(record) {
  const raw = record && record.formData;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch (e) { return {}; }
  }
  return raw;
}
function procedureUsesCaliperForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /caliper|micrometer/.test(hay);
}
function procedureUsesSieveForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /sieve/.test(hay);
}
function procedureUsesGroovingForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /groov/.test(hay);
}
function procedureUsesHydrometerForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /hydrometer/.test(hay);
}
function procedureUsesGlassForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /glass\s*plate/.test(hay);
}
function procedureUsesPycnometerForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /pycnometer/.test(hay);
}
function procedureUsesUnitWtForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /unit\s*weight|density\s*bucket/.test(hay);
}
// Serial prefill only: the three DelDOT IDs in any spelling ("TS1-22600", "ts1 22600", "TS122600").
const SHAKER_ID_RE = /(^|[^a-z0-9])ts1-?(22600|17745|20598)(?![0-9])/;
function shakerIdKey(v) { return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'); }
// Mechanical shakers: "mechanical shaker" or "mech shaker" on the equipment or procedure.
// Coarse aggregate / Gilson / agg shakers stay off this sheet, even with TS1-22600 / 17745 / 20598.
function procedureUsesShakerForm(eq, proc) {
  const gear = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber].join(' ').toLowerCase();
  if (/thermometer/.test(gear)) return false;
  const hay = [gear, proc && proc.name].join(' ').toLowerCase();
  return /mech(anical)?\s*shakers?/.test(hay);
}
// Aggregate / Gilson / coarse agg shakers, plus the three DelDOT TS1 IDs. Mechanical shakers
// keep the thoroughness sheet. Sieve shakers, soil shakers, and thermometers stay off.
function procedureUsesAggShakerForm(eq, proc) {
  const gear = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber].join(' ').toLowerCase();
  if (/thermometer/.test(gear)) return false;
  const hay = [gear, proc && proc.name].join(' ').toLowerCase();
  if (/mech(anical)?\s*shakers?/.test(hay)) return false;
  if (/\bsieves?\b/.test(hay) || /\bsoil\b/.test(hay)) return false;
  const idFields = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, eq && eq.serialNumber, eq && eq.refId, eq && eq.assetId, eq && eq.assetTag, proc && proc.name];
  if (idFields.some(v => SHAKER_ID_RE.test(shakerIdKey(v)))) return true;
  if (/\bgilson\b/.test(hay)) return true;
  if (!/shakers?\b/.test(hay)) return false;
  return /\bcoarse\b/.test(hay) || /\bagg(regates?)?\b/.test(hay);
}
// Ovens: "oven" as a word. An oven thermometer (equipment named thermometer) stays off this sheet.
function procedureUsesOvenForm(eq, proc) {
  const gear = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber].join(' ').toLowerCase();
  if (/thermometer/.test(gear)) return false;
  const hay = [gear, proc && proc.name].join(' ').toLowerCase();
  return /\bovens?\b/.test(hay);
}
// Conical mold and tamper (fine aggregate SSD cone). Sand cones and slump cones do not match.
function procedureUsesConeTamperForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /conical\s*mold|cone\s*mold|(cone|mold)\s*(and|&|\+|\/)?\s*tamper|ssd\s*cone/.test(hay);
}
function procedureUsesTampingRodForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /tamping\s*rod|tamp\s*rod/.test(hay);
}
function procedureUsesLaSpheresForm(eq, proc) {
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /steel\s*(sphere|ball)|(sphere|ball)s?\s*(charge|set)|abrasion.{0,24}(sphere|ball)/.test(hay);
}
function procedureUsesLaForm(eq, proc) {
  if (procedureUsesLaSpheresForm(eq, proc)) return false;
  const hay = [eq && eq.name, eq && eq.nickname, eq && eq.modelNumber, proc && proc.name].join(' ').toLowerCase();
  return /la\s*abrasion|los\s*angeles/.test(hay);
}
function isDedicatedSheetDef(def) {
  return !!(def && (def.formKey === CALIPER_FORM_ID || def.formKey === SIEVE_FORM_ID || def.formKey === GROOVE_FORM_ID || def.formKey === HYDRO_FORM_ID || def.formKey === GLASS_FORM_ID || def.formKey === PYC_FORM_ID || def.formKey === UNITWT_FORM_ID || def.formKey === LA_FORM_ID || def.formKey === LASP_FORM_ID || def.formKey === TAMP_FORM_ID || def.formKey === SHAKER_FORM_ID || def.formKey === AGG_SHAKER_FORM_ID || def.formKey === OVEN_FORM_ID || def.formKey === CONE_FORM_ID));
}
/* Built-in R-18 sheets a tech can pick when adding equipment. Name matching stays the
   fallback when they leave this on "Match by name". An explicit pick always wins. */
const R18_BUILTIN_FORM_MARK = /^\[r18form:([a-z0-9_]+)\](?:\r?\n)?/;
const R18_BUILTIN_FORMS = [
  { id: UNITWT_FORM_ID, kind: 'UnitWt', label: 'Unit weight measure calibration', short: 'Unit weight measure', procedureName: 'Unit weight calibration', procedureType: 'calibration' },
  { id: LA_FORM_ID, kind: 'La', label: 'LA abrasion machine verification', short: 'LA abrasion', procedureName: 'LA abrasion verification', procedureType: 'check' },
  { id: LASP_FORM_ID, kind: 'LaSpheres', label: 'LA abrasion steel spheres', short: 'LA steel spheres', procedureName: 'LA steel spheres verification', procedureType: 'check' },
  { id: SHAKER_FORM_ID, kind: 'Shaker', label: 'Mechanical shaker thoroughness', short: 'Mechanical shaker', procedureName: 'Mechanical shaker verification', procedureType: 'check' },
  { id: AGG_SHAKER_FORM_ID, kind: 'AggShaker', label: 'Aggregate shaker verification', short: 'Aggregate shaker', procedureName: 'Aggregate Shaker Verification', procedureType: 'check' },
  { id: CALIPER_FORM_ID, kind: 'Caliper', label: 'Caliper / micrometer calibration', short: 'Caliper sheet', procedureName: 'Caliper calibration', procedureType: 'calibration' },
  { id: SIEVE_FORM_ID, kind: 'Sieve', label: 'Sieve inspection', short: 'Sieve inspection', procedureName: 'Sieve inspection', procedureType: 'check' },
  { id: GROOVE_FORM_ID, kind: 'Grooving', label: 'Grooving tool', short: 'Grooving tool', procedureName: 'Grooving tool verification', procedureType: 'check' },
  { id: HYDRO_FORM_ID, kind: 'Hydrometer', label: 'Hydrometer inspection', short: 'Hydrometer', procedureName: 'Hydrometer inspection', procedureType: 'check' },
  { id: GLASS_FORM_ID, kind: 'Glass', label: 'Glass plate inspection', short: 'Glass plate', procedureName: 'Glass plate inspection', procedureType: 'check' },
  { id: PYC_FORM_ID, kind: 'Pycnometer', label: 'Pycnometer calibration', short: 'Pycnometer', procedureName: 'Pycnometer calibration', procedureType: 'calibration' },
  { id: TAMP_FORM_ID, kind: 'TampingRod', label: 'Tamping rod verification', short: 'Tamping rod', procedureName: 'Tamping rod verification', procedureType: 'check' },
  { id: OVEN_FORM_ID, kind: 'Oven', label: 'Oven temperature verification', short: 'Oven temperature', procedureName: 'Oven temperature verification', procedureType: 'check' },
  { id: CONE_FORM_ID, kind: 'ConeTamper', label: 'Cone and tamper verification', short: 'Cone & tamper', procedureName: 'Conical mold and tamper verification', procedureType: 'check' },
];
function r18BuiltinFormById(id) {
  return R18_BUILTIN_FORMS.find(f => f.id === id) || null;
}
function r18BuiltinFormByKind(kind) {
  return R18_BUILTIN_FORMS.find(f => f.kind === kind) || null;
}
function stripBuiltinFormMarker(text) {
  return String(text == null ? '' : text).replace(R18_BUILTIN_FORM_MARK, '');
}
function writeBuiltinFormMarker(text, formKey) {
  const body = stripBuiltinFormMarker(text);
  return r18BuiltinFormById(formKey) ? '[r18form:' + formKey + ']\n' + body : body;
}
function readBuiltinFormMarker(text) {
  const m = String(text == null ? '' : text).match(R18_BUILTIN_FORM_MARK);
  return m && r18BuiltinFormById(m[1]) ? m[1] : '';
}
function dedicatedTemplateFor(formKey) {
  if (!r18BuiltinFormById(formKey)) return null;
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === formKey;
  }) || null;
}
function procedureBuiltinFormKey(proc) {
  if (!proc) return '';
  const marked = readBuiltinFormMarker(proc.instructions);
  if (marked) return marked;
  if (proc.formTemplateId && r18BuiltinFormById(proc.formTemplateId)) return proc.formTemplateId;
  const linked = proc.formTemplateId ? (state.formTemplates || []).find(t => t.id === proc.formTemplateId) : null;
  const def = linked ? definitionObject(linked) : null;
  return (def && r18BuiltinFormById(def.formKey)) ? def.formKey : '';
}
function applyBuiltinFormToProcedure(proc, formKey) {
  const next = proc || {};
  const form = r18BuiltinFormById(formKey);
  next.instructions = writeBuiltinFormMarker(next.instructions, form ? form.id : '');
  if (form) {
    const saved = dedicatedTemplateFor(form.id);
    next.formTemplateId = saved ? saved.id : null;
  } else {
    const linked = next.formTemplateId ? (state.formTemplates || []).find(t => t.id === next.formTemplateId) : null;
    const def = linked ? definitionObject(linked) : null;
    if (!next.formTemplateId || r18BuiltinFormById(next.formTemplateId) || (def && r18BuiltinFormById(def.formKey))) {
      next.formTemplateId = null;
    }
  }
  return next;
}
function firstProcedureForEquipment(equipmentId) {
  return (state.procedures || []).find(p => p && p.equipmentId === equipmentId && p.active !== false) || null;
}
function builtinFormPickerHtml(selectedKey, opts) {
  opts = opts || {};
  const selected = selectedKey || '';
  const id = opts.id || 'eq-form';
  const custom = opts.includeCustom
    ? (state.formTemplates || []).filter(t => t && t.active !== false && !isDedicatedSheetDef(definitionObject(t)))
    : [];
  let html = '<select class="select" id="' + id + '">';
  html += '<option value="">Match by name (default)</option>';
  html += '<optgroup label="Built-in R-18 sheets">';
  R18_BUILTIN_FORMS.forEach(f => {
    html += '<option value="' + f.id + '"' + (selected === f.id ? ' selected' : '') + '>' + escapeHtml(f.label) + '</option>';
  });
  html += '</optgroup>';
  if (opts.includeCustom) {
    html += '<optgroup label="Custom forms">';
    if (!custom.length) html += '<option value="" disabled>No custom forms yet</option>';
    custom.forEach(t => {
      html += '<option value="' + escapeHtml(t.id) + '"' + (selected === t.id ? ' selected' : '') + '>' + escapeHtml(t.name) + '</option>';
    });
    html += '</optgroup>';
  }
  html += '</select>';
  return html;
}
function builtinFormHint(eq, proc, selectedKey) {
  const picked = r18BuiltinFormById(selectedKey);
  if (picked) return 'This equipment uses the built-in ' + picked.short + ' sheet.';
  const kind = procedureSheetKind(eq, proc || { name: eq && eq.name });
  const auto = r18BuiltinFormByKind(kind);
  if (auto) return 'Until you choose one, this equipment uses the built-in ' + auto.short + ' sheet by name.';
  return 'Until you choose one, the tech gets the short completion screen unless the name matches a built-in sheet.';
}
function procedureSheetKind(eq, proc) {
  const explicit = procedureBuiltinFormKey(proc);
  if (explicit) {
    const form = r18BuiltinFormById(explicit);
    return form ? form.kind : '';
  }
  if (procedureUsesShakerForm(eq, proc)) return 'Shaker';
  if (procedureUsesAggShakerForm(eq, proc)) return 'AggShaker';
  if (procedureUsesOvenForm(eq, proc)) return 'Oven';
  if (procedureUsesConeTamperForm(eq, proc)) return 'ConeTamper';
  if (procedureUsesTampingRodForm(eq, proc)) return 'TampingRod';
  if (procedureUsesLaSpheresForm(eq, proc)) return 'LaSpheres';
  if (procedureUsesLaForm(eq, proc)) return 'La';
  if (procedureUsesUnitWtForm(eq, proc)) return 'UnitWt';
  if (procedureUsesPycnometerForm(eq, proc)) return 'Pycnometer';
  if (procedureUsesGlassForm(eq, proc)) return 'Glass';
  if (procedureUsesHydrometerForm(eq, proc)) return 'Hydrometer';
  if (procedureUsesGroovingForm(eq, proc)) return 'Grooving';
  if (procedureUsesSieveForm(eq, proc)) return 'Sieve';
  if (procedureUsesCaliperForm(eq, proc)) return 'Caliper';
  return '';
}
async function syncEquipmentBuiltinForm(eq, formKey) {
  const form = r18BuiltinFormById(formKey);
  const existing = firstProcedureForEquipment(eq.id);
  if (!form) {
    if (!existing) return;
    const next = applyBuiltinFormToProcedure(Object.assign({}, existing), '');
    await repo.put('procedures', next);
    return;
  }
  if (existing) {
    const next = applyBuiltinFormToProcedure(Object.assign({}, existing), form.id);
    await repo.put('procedures', next);
    return;
  }
  const proc = applyBuiltinFormToProcedure({
    id: uuid(),
    labId: eq.labId,
    equipmentId: eq.id,
    procedureType: form.procedureType,
    name: form.procedureName,
    frequencyValue: 12,
    frequencyUnit: 'months',
    nextDueAt: eq.nextCalibration || addFrequency(now(), 12, 'months'),
    instructions: '',
    active: true,
  }, form.id);
  await repo.put('procedures', proc);
}
function procedureDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === CALIPER_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankCaliperRow(sheet) {
  const row = { g1: '', m1: '', g2: '', m2: '', g3: '', m3: '', pf: '' };
  ((sheet && sheet.columns) || defaultCaliperColumns()).forEach(col => {
    row[col.valueKey] = '';
    row[col.measureKey] = '';
  });
  return row;
}
function caliperGaugeSaved(src, gauge) {
  const bag = (src && src.gauges && src.gauges[gauge.id]) || {};
  let name = bag.name || '';
  let serial = bag.serial || '';
  if (!name && gauge.id === 'g1') name = src.gauge1 || '';
  if (!serial && gauge.id === 'g1') serial = src.gauge1Serial || '';
  if (!name && gauge.id === 'g2') name = src.gauge2 || '';
  if (!serial && gauge.id === 'g2') serial = src.gauge2Serial || '';
  return { name: String(name || ''), serial: String(serial || '') };
}
function viewerName() {
  return (typeof currentUser === 'object' && currentUser && currentUser.name) ? String(currentUser.name).trim() : '';
}
function todayInput() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function caliperDefaults(eq, proc) {
  const today = todayInput();
  const previous = isoDay(proc && proc.lastCompletedAt) || isoDay(eq && eq.lastCalibration);
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || isoDay(eq && eq.nextCalibration));
  return {
    instrument: (eq && (eq.manufacturer || eq.modelNumber || eq.name)) || '',
    date: today,
    serialNumber: (eq && (eq.serialNumber || eq.refId)) || '',
    previous: previous,
    reason: 'Verification',
    nextDue: next,
    gauge1: '',
    gauge1Serial: '',
    gauge2: '',
    gauge2Serial: '',
    rows: { zero: blankCaliperRow(), block: blankCaliperRow() },
    remarks: '',
    verifiedBy: viewerName(),
    approvedBy: '',
    approvedDate: today,
  };
}
function caliperDataFrom(raw, eq, proc, sheet) {
  const base = caliperDefaults(eq, proc);
  const src = raw || {};
  const active = sheet || caliperSheetDefinition();
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankCaliperRow(active), (src.rows && src.rows[def.id]) || {});
  });
  const gauges = {};
  (active.gauges || []).forEach(g => { gauges[g.id] = caliperGaugeSaved(src, g); });
  const merged = Object.assign(base, src, { rows: rows, gauges: gauges });
  if (gauges.g1) { merged.gauge1 = gauges.g1.name; merged.gauge1Serial = gauges.g1.serial; }
  if (gauges.g2) { merged.gauge2 = gauges.g2.name; merged.gauge2Serial = gauges.g2.serial; }
  return merged;
}
function userNameList() {
  const names = [];
  (state.users || []).forEach(u => {
    if (u && u.active !== false && u.name && names.indexOf(u.name) < 0) names.push(u.name);
  });
  const mine = viewerName();
  if (mine && names.indexOf(mine) < 0) names.unshift(mine);
  return names;
}
function paperField(label, id, value, type, readonly) {
  const shown = value == null ? '' : String(value);
  if (readonly) {
    const text = type === 'date' ? (fmtDateNum(shown) || '—') : (shown || '—');
    return '<label class="r18-paper-field"><span>' + escapeHtml(label) + '</span><div class="r18-paper-value">' + escapeHtml(text) + '</div></label>';
  }
  return '<label class="r18-paper-field"><span>' + escapeHtml(label) + '</span><input class="r18-paper-input" id="' + id + '" type="' + (type || 'text') + '" value="' + escapeHtml(shown) + '" autocomplete="off" /></label>';
}
function caliperCell(id, value, readonly, rowId, key, label, measureKey) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-cal-key="' + escapeHtml(key) + '" data-cal-role="value" data-cal-measure="' + escapeHtml(measureKey || '') + '" data-cal-label="' + escapeHtml(label || '') + '" value="' + escapeHtml(value || '') + '" autocomplete="off" oninput="r18_caliperCheckRow(\'' + rowId + '\')" />';
}
function caliperMeasureCell(id, value, readonly, rowId, key) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-cal-key="' + escapeHtml(key) + '" data-cal-role="measure" value="' + escapeHtml(value || '') + '" autocomplete="off" oninput="r18_caliperCheckRow(\'' + rowId + '\')" />';
}
function caliperPf(id, value, readonly, rowId) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" onchange="this.dataset.touched=\'1\';r18_caliperCheckRow(\'' + rowId + '\')">' + opt('', '—') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function caliperMeasureDelta(gauge, measure) {
  const gText = String(gauge || '');
  const mText = String(measure || '');
  const unit = (text) => /mm/i.test(text) ? 'mm' : (/in|"/i.test(text) ? 'in' : '');
  const gUnit = unit(gText);
  const mUnit = unit(mText);
  if (gUnit && mUnit && gUnit !== mUnit) return { mixed: true };
  const g = parseFloat(gText.replace(/[^0-9.\-]/g, ''));
  const m = parseFloat(mText.replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(g) || !Number.isFinite(m)) return null;
  return { delta: Math.abs(g - m) };
}
function caliperRowTolerance(row, tolerance, columns) {
  const given = Number(tolerance);
  const limit = Number.isFinite(given) && given > 0 ? given : caliperActiveTolerance();
  const label = formatCaliperTol(limit);
  const cols = columns && columns.length ? columns : defaultCaliperColumns();
  const pairs = cols.map(col => [row && row[col.valueKey], row && row[col.measureKey], col.valueLabel || 'Gauge']);
  const notes = [];
  let outside = false;
  let checked = 0;
  pairs.forEach(pair => {
    if (!String(pair[0] || '').trim() && !String(pair[1] || '').trim()) return;
    const found = caliperMeasureDelta(pair[0], pair[1]);
    if (!found) return;
    if (found.mixed) { notes.push(pair[2] + ' units differ'); return; }
    checked += 1;
    if (found.delta > limit + 1e-9) {
      outside = true;
      notes.push(pair[2] + ' is ' + found.delta.toFixed(3) + ' off');
    }
  });
  if (!notes.length && checked) return { ok: true, text: 'Within ±' + label + ' of the gage block.' };
  if (outside) return { ok: false, text: notes.join(' · ') + '. Outside ±' + label + '.' };
  if (notes.length) return { ok: null, text: notes.join(' · ') + '.' };
  return { ok: null, text: '' };
}
function caliperGaugeNameId(id) {
  return (id === 'g1' || id === 'g2') ? 'cal-' + id + '-name' : 'cal-gauge-' + id + '-name';
}
function caliperGaugeSerialId(id) {
  return (id === 'g1' || id === 'g2') ? 'cal-' + id + '-serial' : 'cal-gauge-' + id + '-serial';
}
function readCaliperRow(prefix) {
  const row = blankCaliperRow();
  const root = document.querySelector('#r18-cal-form [data-cal-row="' + prefix + '"]');
  if (!root) return row;
  root.querySelectorAll('[data-cal-key]').forEach(el => { row[el.getAttribute('data-cal-key')] = el.value; });
  const pf = document.getElementById('cal-' + prefix + '-pf');
  if (pf) row.pf = pf.value;
  return row;
}
function readCaliperForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const gauges = {};
  document.querySelectorAll('#r18-cal-form [data-cal-gauge]').forEach(el => {
    const id = el.getAttribute('data-cal-gauge');
    gauges[id] = { name: v(caliperGaugeNameId(id)), serial: v(caliperGaugeSerialId(id)) };
  });
  const rows = {};
  document.querySelectorAll('#r18-cal-form [data-cal-row]').forEach(el => {
    const id = el.getAttribute('data-cal-row');
    rows[id] = readCaliperRow(id);
  });
  return {
    instrument: v('cal-instrument'),
    date: v('cal-date'),
    serialNumber: v('cal-serial'),
    previous: v('cal-previous'),
    reason: v('cal-reason'),
    nextDue: v('cal-next'),
    gauge1: gauges.g1 ? gauges.g1.name : v('cal-g1-name'),
    gauge1Serial: gauges.g1 ? gauges.g1.serial : v('cal-g1-serial'),
    gauge2: gauges.g2 ? gauges.g2.name : v('cal-g2-name'),
    gauge2Serial: gauges.g2 ? gauges.g2.serial : v('cal-g2-serial'),
    gauges: gauges,
    rows: rows,
    remarks: v('cal-remarks'),
    verifiedBy: v('cal-verified'),
    approvedBy: v('cal-approved'),
    approvedDate: v('cal-approved-date'),
  };
}
function caliperRowStarted(row, columns) {
  const cols = columns && columns.length ? columns : defaultCaliperColumns();
  return cols.some(col => String((row && row[col.valueKey]) || '').trim() || String((row && row[col.measureKey]) || '').trim());
}
function caliperCompleteError(data) {
  if (!data.date) return 'Enter the date.';
  if (!data.instrument) return 'Enter the instrument.';
  if (!data.serialNumber) return 'Enter the serial number.';
  if (!data.verifiedBy) return 'Enter who verified this calibration.';
  const sheet = data.sheet ? normalizeCaliperSheet(data.sheet) : caliperSheetDefinition();
  const columns = sheet.columns;
  const defs = sheet.rows;
  if (!defs.some(def => {
    const row = (data.rows || {})[def.id] || {};
    return columns.some(col => String(row[col.measureKey] || '').trim());
  })) return 'Record at least one measurement.';
  for (const def of defs) {
    const row = (data.rows || {})[def.id] || {};
    if (!caliperRowStarted(row, columns)) continue;
    for (const col of columns) {
      const gage = String(row[col.valueKey] || '').trim();
      const measure = String(row[col.measureKey] || '').trim();
      if (gage && !measure) return 'Enter the measurement next to each gage value on the ' + def.label + ' row.';
      if (measure && !gage) return 'Enter the gage value next to each measurement on the ' + def.label + ' row.';
    }
    if (row.pf !== 'P' && row.pf !== 'F') return 'Mark Pass or Fail on the ' + def.label + ' row.';
  }
  return '';
}
function caliperResult(data) {
  const sheet = data && data.sheet ? normalizeCaliperSheet(data.sheet) : caliperSheetDefinition();
  const rows = (sheet.rows || []).map(def => (data.rows || {})[def.id]).filter(row => caliperRowStarted(row, sheet.columns));
  return rows.some(row => row.pf === 'F') ? 'fail' : 'pass';
}
function caliperSideHtml(eq, proc) {
  const lab = (state.labs || []).find(l => l.id === state.currentLabId);
  const cat = eq && eq.category === 'measurement_standard' ? 'Measurement Standard' : 'Lab Equipment';
  const fact = (k, v) => '<div class="r18-equip-fact"><span>' + escapeHtml(k) + '</span><strong>' + escapeHtml(v || '—') + '</strong></div>';
  return '<aside class="r18-equip-strip"><h3>' + escapeHtml(cat) + '</h3><div class="r18-equip-facts">' +
    fact('Lab', lab && lab.name) +
    fact('Equipment', eq && eq.name) +
    fact('Manufacturer', eq && eq.manufacturer) +
    fact('Model', eq && eq.modelNumber) +
    fact('Reference', eq && eq.refId) +
    fact('Serial', eq && (eq.serialNumber || eq.refId)) +
    fact('Procedure', proc && proc.name) +
    '</div></aside>';
}
function caliperTableRow(def, row, readonly, sheet) {
  const values = row || {};
  const tol = caliperRowTolerance(values, sheet.tolerance, sheet.columns);
  const tolClass = tol.ok === true ? ' ok' : (tol.ok === false ? ' bad' : '');
  const span = 2 + sheet.columns.length * 2;
  let cells = '<tr data-cal-row="' + escapeHtml(def.id) + '"><td class="r18-row-label">' + escapeHtml(def.label) + '</td>';
  sheet.columns.forEach(col => {
    cells += '<td>' + caliperCell('cal-' + def.id + '-' + col.valueKey, values[col.valueKey], readonly, def.id, col.valueKey, col.valueLabel, col.measureKey) + '</td>';
    cells += '<td>' + caliperMeasureCell('cal-' + def.id + '-' + col.measureKey, values[col.measureKey], readonly, def.id, col.measureKey) + '</td>';
  });
  cells += '<td>' + caliperPf('cal-' + def.id + '-pf', values.pf, readonly, def.id) + '</td></tr>';
  cells += '<tr><td class="r18-tol' + tolClass + '" colspan="' + span + '" id="cal-tol-' + escapeHtml(def.id) + '">' + escapeHtml(tol.text) + '</td></tr>';
  return cells;
}
function caliperGaugeLines(sheet, data, readonly) {
  return (sheet.gauges || []).map(gauge => {
    const saved = caliperGaugeSaved(data, gauge);
    return '<div class="r18-gauge-line" data-cal-gauge="' + escapeHtml(gauge.id) + '">' +
      paperField(gauge.label, caliperGaugeNameId(gauge.id), saved.name, 'text', readonly) +
      paperField(gauge.serialLabel, caliperGaugeSerialId(gauge.id), saved.serial, 'text', readonly) +
      '</div>';
  }).join('');
}
function caliperFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const names = userNameList().map(n => '<option value="' + escapeHtml(n) + '"></option>').join('');
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveCaliperForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="cal-save-complete" onclick="r18_saveCaliperForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="cal-save-progress" onclick="r18_saveCaliperForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="cal-save-complete" onclick="r18_saveCaliperForm(\'complete\')">Save and Complete</button></div>');
  const sheet = sheetForCaliper(data);
  const labels = sheet.labels;
  const remarks = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.remarks || '—') + '</div>'
    : '<textarea class="r18-paper-area" id="cal-remarks">' + escapeHtml(data.remarks || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="cal-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveCaliperRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const head = ['<th>' + escapeHtml(sheet.corner) + '</th>'];
  sheet.columns.forEach(col => {
    head.push('<th>' + escapeHtml(col.valueLabel) + '</th><th>' + escapeHtml(col.measureLabel) + '</th>');
  });
  head.push('<th>' + escapeHtml(sheet.passLabel) + '</th>');
  return '<div class="p-5" id="r18-cal-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '" data-tolerance="' + escapeHtml(String(sheet.tolerance)) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Calibration Procedure</div><h2 class="text-xl serif font-semibold ink">Caliper Calibration' + (result ? ' · ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="cal-export-pdf" onclick="r18_exportCaliperPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editCaliperRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editCaliperSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper">' +
    '<div class="r18-paper-org">' + LT_TENANT.agencyName + '</div>' +
    '<div class="r18-paper-sub">' + LT_TENANT.labLocationHtml + '</div>' +
    '<div class="r18-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.instrument, 'cal-instrument', data.instrument, 'text', readonly) +
    paperField(labels.date, 'cal-date', data.date, 'date', readonly) +
    paperField(labels.serial, 'cal-serial', data.serialNumber, 'text', readonly) +
    paperField(labels.previous, 'cal-previous', data.previous, 'date', readonly) +
    paperField(labels.reason, 'cal-reason', data.reason, 'text', readonly) +
    paperField(labels.nextDue, 'cal-next', data.nextDue, 'date', readonly) +
    '</div>' +
    '<div class="r18-paper-h">' + escapeHtml(labels.procedure) + '</div><ol class="r18-paper-steps">' + sheet.steps.map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ol>' +
    '<div class="r18-paper-h">' + escapeHtml(labels.calibration) + '</div>' +
    caliperGaugeLines(sheet, data, readonly) +
    '<div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead><tr>' + head.join('') + '</tr></thead><tbody>' +
    (sheet.rows || []).map(def => caliperTableRow(def, (data.rows || {})[def.id], readonly, sheet)).join('') +
    '</tbody></table></div>' +
    '<div class="text-xs ink-3 mt-2">' + escapeHtml(sheet.note) + '</div>' +
    '<div class="r18-paper-h">' + escapeHtml(labels.remarks) + '</div>' + remarks +
    '<div class="r18-paper-grid" style="margin-top:12px">' +
    paperField(labels.verified, 'cal-verified', data.verifiedBy, 'text', readonly) +
    '<div></div>' +
    paperField(labels.approved, 'cal-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'cal-approved-date', data.approvedDate, 'date', readonly) +
    '</div>' +
    (readonly ? '' : '<datalist id="r18-cal-names">' + names + '</datalist>') +
    '<div class="r18-paper-foot">' + escapeHtml(sheet.footer) + '</div>' +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-cal-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea>' +
    '</div>';
}
function openCaliperForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || procedureDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = (complete && bag && bag.sheet) ? normalizeCaliperSheet(bag.sheet) : (complete ? defaultCaliperSheet() : caliperSheetDefinition());
  const data = caliperDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(caliperFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-cal-form');
      const verified = document.getElementById('cal-verified');
      const approved = document.getElementById('cal-approved');
      if (verified) verified.setAttribute('list', 'r18-cal-names');
      if (approved) approved.setAttribute('list', 'r18-cal-names');
      const date = document.getElementById('cal-date');
      const next = document.getElementById('cal-next');
      if (date) date.addEventListener('change', () => {
        if (!next || next.dataset.touched === '1' || !date.value) return;
        next.value = addFrequency(date.value + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10);
      });
      if (next) next.addEventListener('input', () => { next.dataset.touched = '1'; });
      if (root) root._sheet = sheet;
      if (root && !document.getElementById('cal-instrument')) return;
      if (root) root._initial = JSON.stringify(readCaliperForm());
      (sheet.rows || []).forEach(row => window.r18_caliperCheckRow(row.id));
    },
  });
}
function performProceduresHtml(eq, procs) {
  const rows = (procs || []).map(p => {
    const due = fmtDateNum(p.nextDueAt) || 'N/A';
    const template = procedureBuiltinFormKey(p) ? null : procedureTemplate(p);
    const draft = procedureDraft(p.id) || sieveDraft(p.id) || grooveDraft(p.id) || hydroDraft(p.id) || glassDraft(p.id) || pycDraft(p.id) || unitwtDraft(p.id) || laDraft(p.id) || laspDraft(p.id) || (template && customDraft(p.id, template.id));
    const formNote = procedureFormLabel(p);
    return '<button type="button" class="r18-perform-row" onclick="r18_openCompleteProcedureModal(\'' + p.id + '\',\'list\')">' +
      '<span class="r18-perform-row-main"><span class="r18-perform-name">' + escapeHtml(p.name) + '</span>' +
      '<span class="r18-perform-due">Due Date: ' + escapeHtml(due) + (formNote ? ' · ' + escapeHtml(formNote) : '') + '</span>' +
      '<span class="r18-proc-chip">' + escapeHtml(PROCEDURE_TYPE_LABEL[p.procedureType] || p.procedureType) + '</span>' +
      (draft ? '<span class="r18-perform-draft">In progress</span>' : '') +
      '</span><span class="r18-perform-go" aria-hidden="true">›</span></button>';
  }).join('');
  return '<div id="r18-perform-list"><div class="r18-perform-bar"><div class="r18-perform-title">Perform Procedure</div>' +
    '<button type="button" class="r18-perform-x" onclick="r18_openEquipmentDetail(\'' + eq.id + '\')" aria-label="Close">×</button></div>' +
    '<div class="r18-perform-k">Perform procedures</div>' +
    (rows || '<div class="p-5 text-sm ink-2">No procedures on this equipment yet.</div>') +
    '<div class="p-4"><button type="button" class="btn btn-ghost" onclick="r18_openProcedureModal(null, \'' + eq.id + '\')">Add a procedure</button></div></div>';
}
window.r18_openPerformProcedures = (equipmentId) => {
  const eq = equipmentById(equipmentId);
  if (!eq) return;
  showModal(performProceduresHtml(eq, proceduresForEquipment(eq.id)), { drawer: true, lock: true });
};
window.r18_caliperCheckRow = (prefix) => {
  const row = readCaliperRow(prefix);
  const root = document.getElementById('r18-cal-form');
  const columns = root && root._sheet ? root._sheet.columns : null;
  const tol = caliperRowTolerance(row, null, columns);
  const cell = document.getElementById('cal-tol-' + prefix);
  if (cell) {
    cell.textContent = tol.text;
    cell.className = 'r18-tol' + (tol.ok === true ? ' ok' : (tol.ok === false ? ' bad' : ''));
  }
  const pf = document.getElementById('cal-' + prefix + '-pf');
  if (pf && pf.dataset.touched !== '1' && !pf.disabled) {
    if (tol.ok === true) pf.value = 'P';
    else if (tol.ok === false) pf.value = 'F';
  }
};
window.r18_leaveCaliperForm = (equipmentId, back) => {
  const root = document.getElementById('r18-cal-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readCaliperForm()) !== root._initial;
  if (dirty && !confirm('Leave this calibration without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
function upsertById(list, row) {
  const i = list.findIndex(x => x && x.id === row.id);
  if (i >= 0) list[i] = row;
  else list.push(row);
}
window.r18_saveCaliperForm = async (mode) => {
  const root = document.getElementById('r18-cal-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readCaliperForm();
  data.sheet = sheetForCaliper(currentCaliperDataFromStore());
  if (mode === 'complete') {
    const err = caliperCompleteError(data);
    if (err) return toast(err);
    const outsidePass = (data.sheet.rows || []).some(def => {
      const row = (data.rows || {})[def.id];
      return row && caliperRowTolerance(row, data.sheet.tolerance, data.sheet.columns).ok === false && row.pf === 'P';
    });
    if (outsidePass && !confirm('A measurement is outside ±' + formatCaliperTol(caliperActiveTolerance()) + ' and marked Pass. Save it anyway?')) return;
  } else if (!data.date) {
    return toast('Enter the date before saving progress.');
  }
  const completedAt = data.date ? new Date(data.date + 'T12:00:00').toISOString() : now();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? caliperResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.verifiedBy,
    result: result,
    notes: data.remarks,
    certificateNumber: '',
    formData: Object.assign({ formId: CALIPER_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: '2025-05-07' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'cal-save-complete' : 'cal-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readCaliperForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) {
      await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
    }
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) {
    upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  if (!scheduleSaved) {
    toast('The sheet is in the lab database. The next due date could not be updated.');
    return;
  }
  toast(result === 'fail'
    ? 'Saved in the lab database as a fail. Take this instrument out of service until it is corrected.'
    : 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt)));
};
function calibrationRecordPayload(record) {
  const row = {
    id: record.id,
    labId: record.labId,
    equipmentId: record.equipmentId,
    procedureId: record.procedureId,
    completedAt: record.completedAt,
    completedBy: record.completedBy || '',
    result: record.result,
    notes: record.notes || '',
    certificateNumber: record.certificateNumber || '',
    formData: record.formData || {},
    nextDueAt: record.nextDueAt,
  };
  if (record.createdAt) row.createdAt = record.createdAt;
  return row;
}
function procedureSchedulePayload(proc, completedAt, nextDueAt) {
  const row = {
    id: proc.id,
    labId: proc.labId,
    equipmentId: proc.equipmentId,
    procedureType: proc.procedureType,
    name: proc.name,
    frequencyValue: proc.frequencyValue || 1,
    frequencyUnit: proc.frequencyUnit || 'months',
    lastCompletedAt: completedAt,
    nextDueAt: nextDueAt,
    instructions: proc.instructions || '',
    active: proc.active !== false,
  };
  if (proc.createdAt) row.createdAt = proc.createdAt;
  return row;
}
function equipmentCalibrationPayload(eq, completedAt, nextDueAt) {
  const next = {};
  Object.keys(eq || {}).forEach(key => {
    if (key === 'updatedAt' || eq[key] === undefined) return;
    next[key] = eq[key];
  });
  next.id = eq.id;
  next.lastCalibration = completedAt;
  next.nextCalibration = nextDueAt;
  return next;
}
function saveFailureText(e) {
  if (!db) return 'Connect Supabase before saving this calibration.';
  const msg = e && (e.message || e.details) ? String(e.message || e.details) : '';
  if (msg && msg.length < 180) return msg;
  return 'Could not save this calibration to the lab database.';
}
window.r18_approveCaliperRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('cal-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this calibration.');
  const bag = Object.assign({}, formBag(record), {
    approvedBy: name,
    approvedDate: todayInput(),
  });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', next);
  } catch (e) {
    console.error(e);
    toast(e && e.message && e.message.indexOf('Supabase') >= 0 ? e.message : 'Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  try { await refreshAll(); } catch (e) { console.warn(e); }
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
function caliperPrintValue(value, type) {
  if (!value) return '';
  return type === 'date' ? (fmtDateNum(value) || value) : value;
}
function currentCaliperDataFromStore() {
  const stored = document.getElementById('r18-cal-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentCaliperData() {
  if (document.getElementById('cal-instrument')) {
    const live = readCaliperForm();
    const stored = currentCaliperDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentCaliperDataFromStore();
}
function caliperPdfName(data) {
  const serial = String((data && data.serialNumber) || 'calipers').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(0, 40);
  return 'Caliper-Calibration-' + serial + '-' + ((data && data.date) || todayInput()) + '.pdf';
}
const R18_PDF_GAP = 0.12;
const R18_PDF_MIN_LOG_ROWS = 8;
const R18_PDF_LOGO_SRC = LT_TENANT.logo.pdf;
const R18_PDF_LOGO_H = 0.7;
let r18LogoCache = undefined;
let r18LogoLoading = null;
let r18LogoSize = { w: R18_PDF_LOGO_H, h: R18_PDF_LOGO_H };

function r18PdfResetStroke(doc) {
  doc.setDrawColor(0);
  doc.setFillColor(255, 255, 255);
  doc.setLineWidth(0.01);
  doc.setTextColor(0);
}

function r18PdfDate(value) {
  if (value == null || value === '') return '';
  return fmtDateNum(value) || String(value);
}

function r18PdfDateLabel(label) {
  const s = String(label || '').toLowerCase();
  return s.indexOf('date') >= 0 || s.indexOf('next due') >= 0;
}

function r18PdfPadRows(rows, min, blank) {
  const out = (rows || []).slice();
  const make = typeof blank === 'function' ? blank : function () { return blank; };
  const need = min == null ? R18_PDF_MIN_LOG_ROWS : min;
  while (out.length < need) out.push(make());
  return out;
}

function r18PdfResetLogoCache() {
  r18LogoCache = undefined;
  r18LogoLoading = null;
  r18LogoSize = { w: R18_PDF_LOGO_H, h: R18_PDF_LOGO_H };
}

function r18PdfSetLogoCache(dataUrl, size) {
  r18LogoCache = dataUrl || null;
  r18LogoLoading = null;
  if (size && size.w && size.h) r18LogoSize = { w: size.w, h: size.h };
  else r18LogoSize = { w: R18_PDF_LOGO_H, h: R18_PDF_LOGO_H };
}

function r18PdfMeasureLogo(dataUrl) {
  const h = R18_PDF_LOGO_H;
  return new Promise(resolve => {
    if (typeof Image !== 'function') {
      resolve({ w: h, h: h });
      return;
    }
    try {
      const img = new Image();
      img.onload = () => {
        const w = img.width && img.height ? h * (img.width / img.height) : h;
        resolve({ w: w, h: h });
      };
      img.onerror = () => resolve({ w: h, h: h });
      img.src = dataUrl;
    } catch (e) {
      resolve({ w: h, h: h });
    }
  });
}

function r18PdfLoadLogo() {
  if (r18LogoCache !== undefined) return Promise.resolve(r18LogoCache);
  if (r18LogoLoading) return r18LogoLoading;
  r18LogoLoading = Promise.resolve()
    .then(() => fetch(R18_PDF_LOGO_SRC))
    .then(res => {
      if (!res || !res.ok) throw new Error('logo');
      return res.blob();
    })
    .then(blob => new Promise((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('FileReader'));
        reader.readAsDataURL(blob);
      } catch (e) {
        reject(e);
      }
    }))
    .then(dataUrl => r18PdfMeasureLogo(dataUrl).then(size => {
      r18LogoSize = size;
      r18LogoCache = dataUrl;
      return dataUrl;
    }))
    .catch(() => {
      r18LogoCache = null;
      return null;
    })
    .then(value => {
      r18LogoLoading = null;
      return value;
    });
  return r18LogoLoading;
}

function r18PdfDrawLogo(doc) {
  if (!r18LogoCache) return false;
  try {
    doc.addImage(r18LogoCache, 'PNG', 0.5, 0.35, r18LogoSize.w, r18LogoSize.h);
    return true;
  } catch (e) {
    return false;
  }
}

function r18PdfBegin(doc, fallbackY) {
  const drew = r18PdfDrawLogo(doc);
  const pageW = doc.internal.pageSize.getWidth();
  let titleX = pageW / 2;
  let y = fallbackY;
  if (drew) {
    const logoRight = 0.5 + r18LogoSize.w + 0.14;
    titleX = (logoRight + pageW - 0.45) / 2;
    y = Math.max(fallbackY, 0.52);
  }
  return { titleX: titleX, y: y, logo: drew };
}

function r18PdfMakeEnsure(doc, pos, bottom, top) {
  return function (need, atY) {
    const cur = atY == null ? pos.y : atY;
    if (cur + need <= bottom) return cur;
    doc.addPage();
    if (atY == null) pos.y = top;
    return top;
  };
}

function r18PdfTable(doc, opts) {
  const left = opts.left;
  let y = opts.y;
  const cols = opts.cols || [];
  const ensure = opts.ensure;
  const headerSize = opts.headerSize || 8;
  const rowSize = opts.rowSize || 9;
  r18PdfResetStroke(doc);
  const paint = (cells, header) => {
    r18PdfResetStroke(doc);
    doc.setFont('times', header ? 'bold' : 'normal');
    doc.setFontSize(header ? headerSize : rowSize);
    const maxLines = header ? 3 : 2;
    const wrapped = cells.map((cell, i) => doc.splitTextToSize(pdfSafe(cell), Math.max(0.08, (cols[i] || 0.4) - 0.06)).slice(0, maxLines));
    const lineCount = wrapped.reduce((n, lines) => Math.max(n, lines.length), 1);
    const h = header ? Math.max(opts.headerH || 0.36, 0.14 + lineCount * 0.12) : (opts.rowH || 0.24);
    y = ensure(h, y);
    let x = left;
    cells.forEach((cell, i) => {
      const w = cols[i];
      r18PdfResetStroke(doc);
      if (header) {
        doc.setFillColor(235, 235, 235);
        doc.setDrawColor(0);
        doc.setTextColor(0);
        doc.rect(x, y, w, h, 'FD');
      } else {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(0);
        doc.setTextColor(0);
        doc.rect(x, y, w, h, 'S');
      }
      doc.setFont('times', header ? 'bold' : 'normal');
      doc.setFontSize(header ? headerSize : rowSize);
      doc.text(wrapped[i], x + w / 2, y + (header ? 0.14 : 0.16), { align: 'center' });
      x += w;
    });
    y += h;
  };
  if (opts.headers && opts.headers.length) paint(opts.headers, true);
  (opts.rows || []).forEach(row => {
    if (row && row.header && row.cells) paint(row.cells, true);
    else paint(Array.isArray(row) ? row : [], false);
  });
  return y;
}

function r18PdfNoteBox(doc, left, y, width, text, ensure) {
  r18PdfResetStroke(doc);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width - 0.16);
  const h = Math.max(0.48, lines.length * 0.16 + 0.12);
  y = ensure(h, y);
  r18PdfResetStroke(doc);
  doc.rect(left, y, width, h, 'S');
  doc.text(lines, left + 0.08, y + 0.18);
  return y + h;
}

function r18PdfPair(doc, left, y, width, aLabel, aValue, bLabel, bValue, ensure) {
  y = ensure(0.42, y);
  const colW = width / 2 - 0.18;
  const draw = (x, label, value) => {
    if (!label) return;
    r18PdfResetStroke(doc);
    doc.setFont('times', 'bold');
    doc.setFontSize(8);
    doc.text(pdfSafe(label).toUpperCase(), x, y);
    const shown = r18PdfDateLabel(label) ? r18PdfDate(value) : (value || '');
    doc.setFont('times', 'normal');
    doc.setFontSize(11);
    if (shown) {
      const lines = doc.splitTextToSize(pdfSafe(shown), colW);
      doc.text(lines.slice(0, 1), x, y + 0.18);
    }
    doc.setDrawColor(0);
    doc.setLineWidth(0.01);
    doc.line(x, y + 0.24, x + colW, y + 0.24);
  };
  draw(left, aLabel, aValue);
  if (bLabel) draw(left + width / 2 + 0.08, bLabel, bValue);
  return y + 0.42;
}

function r18PdfSignatureBlock(doc, left, y, width, label, signature, name, date, ensure) {
  y = ensure(0.55, y);
  r18PdfResetStroke(doc);
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  const caption = pdfSafe(label || 'Signature') + ':';
  doc.text(caption, left, y);
  const lineX = left + 1.05;
  const lineW = Math.min(3.4, width - 1.2);
  doc.setLineWidth(0.01);
  doc.line(lineX, y, lineX + lineW, y);
  if (signature) {
    doc.setFont('times', 'normal');
    doc.text(pdfSafe(signature), lineX + 0.08, y - 0.03);
  }
  y += 0.22;
  doc.setFont('times', 'normal');
  doc.setFontSize(9);
  doc.text(pdfSafe(name || ''), left, y);
  doc.text(pdfSafe(r18PdfDate(date) || date || ''), left + width / 2, y);
  return y + 0.18;
}

function writeCaliperPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.52);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.55, 0.55);
  const center = (text, size, style) => {
    doc.setFont('times', style || 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    doc.text(text, head.titleX, pos.y, { align: 'center' });
    pos.y += size / 72 + 0.08;
  };
  const sheet = sheetForCaliper(data);
  const labels = sheet.labels || defaultCaliperLabels();
  center(LT_TENANT.agencyName, 14, 'bold');
  center(LT_TENANT.labLocation, 10, 'normal');
  pos.y += 0.02;
  center(pdfSafe(sheet.title) || 'Calibration of Micrometers and Calipers', 13, 'bold');
  pos.y += 0.06;
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.instrument, data.instrument, labels.date, r18PdfDate(data.date), ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.serial, data.serialNumber, labels.previous, r18PdfDate(data.previous), ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.reason, data.reason, labels.nextDue, r18PdfDate(data.nextDue), ensure);
  pos.y += 0.04;
  pos.y = ensure(0.24);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.procedure) || 'Procedure', left, pos.y);
  pos.y += 0.2;
  doc.setFont('times', 'normal');
  doc.setFontSize(9);
  (sheet.steps || []).forEach((step, index) => {
    const lines = doc.splitTextToSize((index + 1) + '. ' + pdfSafe(step), width);
    pos.y = ensure(lines.length * 0.145 + 0.02);
    doc.text(lines, left, pos.y);
    pos.y += lines.length * 0.145 + 0.03;
  });
  pos.y += 0.08;
  pos.y = ensure(0.24);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.calibration) || 'Calibration', left, pos.y);
  pos.y += 0.22;
  (sheet.gauges || []).forEach(gauge => {
    const saved = caliperGaugeSaved(data, gauge);
    pos.y = r18PdfPair(doc, left, pos.y, width, gauge.label, saved.name, gauge.serialLabel, saved.serial, ensure);
  });
  const headers = [sheet.corner || '-Zero-'];
  (sheet.columns || []).forEach(col => {
    headers.push(col.valueLabel || '');
    headers.push(col.measureLabel || '');
  });
  headers.push(sheet.passLabel || 'Pass / Fail');
  const passW = 0.72;
  const labelW = 0.62;
  const pairCount = Math.max(1, (sheet.columns || []).length);
  const pairW = (width - passW - labelW) / pairCount;
  const cols = [labelW];
  (sheet.columns || []).forEach(() => { cols.push(pairW * 0.52, pairW * 0.48); });
  cols.push(passW);
  const blankRow = () => {
    const cells = [''];
    (sheet.columns || []).forEach(() => { cells.push('', ''); });
    cells.push('');
    return cells;
  };
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows || {})[def.id] || {};
    const cells = [def.label];
    (sheet.columns || []).forEach(col => {
      cells.push(row[col.valueKey] || '');
      cells.push(row[col.measureKey] || '');
    });
    cells.push(row.pf || '');
    return cells;
  }), R18_PDF_MIN_LOG_ROWS, blankRow);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 7, rowSize: 9, rowH: 0.26 });
  pos.y += R18_PDF_GAP;
  pos.y = ensure(0.2);
  doc.setFont('times', 'italic');
  doc.setFontSize(8);
  r18PdfResetStroke(doc);
  const noteLines = doc.splitTextToSize(pdfSafe(sheet.note) || ' ', width);
  doc.text(noteLines, left, pos.y);
  pos.y += Math.max(0, (noteLines.length - 1) * 0.14);
  pos.y += 0.22;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(10);
  doc.text(pdfSafe(labels.remarks) || 'Remarks', left, pos.y);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.remarks, ensure);
  pos.y += 0.22;
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.verified, data.verifiedBy, labels.approved, data.approvedBy, ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.approvedDate, r18PdfDate(data.approvedDate), '', '', ensure);
  pos.y += 0.04;
  pos.y = ensure(0.2);
  doc.setFont('times', 'normal');
  doc.setFontSize(9);
  doc.text(pdfSafe(sheet.footer) || ' ', head.titleX, pos.y, { align: 'center' });
  return doc;
}
window.r18_editCaliperRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openCaliperForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_exportCaliperPdf = async () => {
  const data = currentCaliperData();
  if (!data) return;
  const btn = document.getElementById('cal-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') {
    toast('PDF export is still loading. Try again in a moment.');
    return;
  }
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeCaliperPdf(data).save(caliperPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
window.r18_printCaliperForm = () => { window.r18_exportCaliperPdf(); };

/* ---------- SIEVE INSPECTION SHEET ---------- */
let sieveSheetReturn = null;
function defaultSieveRows() {
  return [
    { id: 's75', label: '3" (75 mm)', method: 'caliper' },
    { id: 's63', label: '2.5" (63 mm)', method: 'caliper' },
    { id: 's50', label: '2" (50 mm)', method: 'caliper' },
    { id: 's375', label: '1.5" (37.5 mm)', method: 'caliper' },
    { id: 's25', label: '1" (25 mm)', method: 'caliper' },
    { id: 's19', label: '3/4" (19 mm)', method: 'caliper' },
    { id: 's125', label: '1/2" (12.5 mm)', method: 'caliper' },
    { id: 's95', label: '3/8" (9.5 mm)', method: 'caliper' },
    { id: 's475', label: '#4 (4.75 mm)', method: 'caliper' },
    { id: 's236', label: '#8 (2.36 mm)', method: 'visual' },
    { id: 's200', label: '#10 (2.00 mm)', method: 'visual' },
    { id: 's118', label: '#16 (1.18 mm)', method: 'visual' },
    { id: 's060', label: '#30 (0.600 mm)', method: 'visual' },
    { id: 's030', label: '#50 (0.300 mm)', method: 'visual' },
    { id: 's015', label: '#100 (0.150 mm)', method: 'visual' },
    { id: 's007', label: '#200 (0.075 mm)', method: 'visual' },
  ];
}
function defaultSieveSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean each sieve thoroughly to remove debris, dust, or residue.',
      'Ensure the sieve frame and wire cloth are free from damage or distortion.',
    ] },
    { id: 'inspect', heading: 'Inspection', steps: [
      'For sieves requiring caliper measurements (3" to #4), measure opening sizes and record results.',
      'For sieves requiring visual inspection (#8 to #200), assess for physical damage or wear and record findings.',
      'Check for loose or missing components (e.g., clamping rings, supports).',
    ] },
    { id: 'accept', heading: 'Acceptance Criteria', steps: [
      'Sieves are acceptable if:',
      'Openings (for caliper-measured sieves) are within AASHTO M 92 tolerances (refer to standard for specific tolerances).',
      'No visible damage, deformation, or wear is present (for all sieves).',
      'Frame and components are structurally sound.',
      'Reject sieves that fail these criteria and flag for repair or replacement.',
    ] },
    { id: 'docs', heading: 'Documentation', steps: [
      'Record inspection results in the Sieve Inspection Log below.',
      'Note any repairs, replacements, or deviations from standards.',
      'Obtain supervisor approval for inspected sieves.',
    ] },
  ];
}
function defaultSieveLabels() {
  return {
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Inspection Method',
    procedure: 'Procedure',
    log: 'Sieve Inspection Log',
    responsibilities: 'Responsibilities',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
    lastInspection: 'Date of Last Inspection',
    nextDue: 'Next Due Date',
    inspector: 'Inspector',
    approved: 'Approved By',
    approvedDate: 'Date Approved',
  };
}
function defaultSieveColumns() {
  return {
    serial: 'Serial #',
    opening: 'Opening Size (mm)',
    deviation: 'Max Deviation',
    pf: '(Pass/Fail)',
    initials: 'Inspector Initials',
    date: 'Date',
  };
}
function defaultSieveSheet() {
  return {
    formKey: SIEVE_FORM_ID,
    title: 'Sieve Inspection Form (AASHTO M 92 Compliance)',
    organization: 'Delaware Department of Transportation – Materials and Research Section, Dover',
    subtitle: 'Annual Verification and Inspection of Soil Sieves',
    corner: 'Sieve Size',
    purpose: 'This form documents the annual inspection and verification of soil sieves used for particle size analysis, ensuring compliance with AASHTO M 92, \u201cStandard Specification for Wire-Cloth Sieves for Testing Purposes.\u201d',
    scope: 'This form applies to all soil sieves maintained by the Delaware DOT Materials and Research Section, including the following sizes: 3" (75 mm), 2.5" (63 mm), 2" (50 mm), 1.5" (37.5 mm), 1" (25 mm), 3/4" (19 mm), 1/2" (12.5 mm), 3/8" (9.5 mm), #4 (4.75 mm), #8 (2.36 mm), #10 (2.00 mm), #16 (1.18 mm), #30 (0.600 mm), #50 (0.300 mm), #100 (0.150 mm), and #200 (0.075 mm).',
    method: 'Caliper Measurement (3", 2.5", 2", 1.5", 1", 3/4", 1/2", 3/8", #4): Use a calibrated caliper to measure wire cloth openings at multiple points (minimum of five, evenly distributed). Record average and maximum openings in millimeters (mm).\nVisual Inspection (#8, #10, #16, #30, #50, #100, #200): Visually inspect for damage, tears, deformation, or wear in the wire cloth and frame. No measurements required.',
    responsibilities: 'Inspector: Conduct the inspection, record measurements (where applicable), and document results.\nSupervisor: Review and approve the inspection log, ensuring compliance with AASHTO standards.',
    frequency: 'Perform this inspection annually or as required by AASHTO T 88 and departmental policies.',
    references: 'AASHTO M 92, \u201cStandard Specification for Wire-Cloth Sieves for Testing Purposes.\u201d\nAASHTO T 88, \u201cStandard Method of Test for Particle Size Analysis of Soils.\u201d',
    notesPrompt: 'Immediately replace or repair any sieves that fail inspection to ensure testing accuracy. Document any sieves removed from or added to service in the space below.',
    labels: defaultSieveLabels(),
    columns: defaultSieveColumns(),
    sections: defaultSieveSections(),
    rows: defaultSieveRows(),
  };
}
function normalizeSieveText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeSieveLabels(raw) {
  const base = defaultSieveLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeSieveColumns(raw) {
  const base = defaultSieveColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeSieveSections(raw) {
  const base = defaultSieveSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizeSieveRows(raw) {
  const base = defaultSieveRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'row' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({
      id: id,
      label: caliperCleanText(item && item.label, 'Sieve ' + (index + 1)),
      method: item && item.method === 'visual' ? 'visual' : 'caliper',
    });
  });
  return list.length ? list : base;
}
function normalizeSieveSheet(raw) {
  const base = defaultSieveSheet();
  const src = raw || {};
  return {
    formKey: SIEVE_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    organization: caliperCleanText(src.organization, base.organization),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    corner: caliperCleanText(src.corner, base.corner),
    purpose: normalizeSieveText(src.purpose, base.purpose),
    scope: normalizeSieveText(src.scope, base.scope),
    method: normalizeSieveText(src.method, base.method),
    responsibilities: normalizeSieveText(src.responsibilities, base.responsibilities),
    frequency: normalizeSieveText(src.frequency, base.frequency),
    references: normalizeSieveText(src.references, base.references),
    notesPrompt: normalizeSieveText(src.notesPrompt, base.notesPrompt),
    labels: normalizeSieveLabels(src.labels),
    columns: normalizeSieveColumns(src.columns),
    sections: normalizeSieveSections(src.sections),
    rows: normalizeSieveRows(src.rows),
  };
}
function sieveTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === SIEVE_FORM_ID;
  }) || null;
}
function sieveSheetDefinition() {
  const saved = sieveTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === SIEVE_FORM_ID) return normalizeSieveSheet(def);
  return defaultSieveSheet();
}
function sheetForSieve(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeSieveSheet(data.sheet);
  return sieveSheetDefinition();
}
function sieveDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === SIEVE_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankSieveRow() {
  return { serial: '', opening: '', deviation: '', pf: '', initials: '', date: '' };
}
function sieveDefaults(eq, proc) {
  const today = todayInput();
  const previous = isoDay(proc && proc.lastCompletedAt) || isoDay(eq && eq.lastCalibration);
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || isoDay(eq && eq.nextCalibration));
  const rows = {};
  defaultSieveRows().forEach(row => { rows[row.id] = blankSieveRow(); });
  return {
    lastInspection: previous,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    rows: rows,
    notes: '',
  };
}
function sieveDataFrom(raw, eq, proc, sheet) {
  const base = sieveDefaults(eq, proc);
  const src = raw || {};
  const active = sheet || sieveSheetDefinition();
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankSieveRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function sieveBlock(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-paper-steps" style="list-style:none;padding-left:0">' + body + '</div>';
}
function sieveSectionsHtml(sheet) {
  const blocks = (sheet.sections || []).map(section =>
    '<div class="r18-paper-h">' + escapeHtml(section.heading) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    section.steps.map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div>' + blocks;
}
function sievePf(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-sieve-key="pf">' + opt('', '—') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function sieveInput(id, value, readonly, key, type, visual) {
  if (readonly) return escapeHtml(value || '');
  const hint = visual && (key === 'opening' || key === 'deviation') ? ' title="No measurement is required for a visual inspection."' : '';
  return '<input class="r18-cell-input" id="' + id + '" data-sieve-key="' + key + '" type="' + type + '" value="' + escapeHtml(value || '') + '" autocomplete="off"' + hint + ' />';
}
function sieveTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  let html = '';
  let last = '';
  (sheet.rows || []).forEach(def => {
    if (def.method !== last) {
      last = def.method;
      html += '<tr class="r18-sieve-band"><td colspan="7">' + escapeHtml(def.method === 'visual' ? 'Visual inspection' : 'Caliper measurement') + '</td></tr>';
    }
    const row = (data.rows && data.rows[def.id]) || blankSieveRow();
    const visual = def.method === 'visual';
    const id = (key) => 'sv-' + def.id + '-' + key;
    html += '<tr data-sieve-row="' + escapeHtml(def.id) + '"><td class="r18-row-label">' + escapeHtml(def.label) + '</td>' +
      '<td>' + sieveInput(id('serial'), row.serial, readonly, 'serial', 'text', visual) + '</td>' +
      '<td>' + sieveInput(id('opening'), row.opening, readonly, 'opening', 'text', visual) + '</td>' +
      '<td>' + sieveInput(id('deviation'), row.deviation, readonly, 'deviation', 'text', visual) + '</td>' +
      '<td>' + sievePf(id('pf'), row.pf, readonly) + '</td>' +
      '<td>' + sieveInput(id('initials'), row.initials, readonly, 'initials', 'text', visual) + '</td>' +
      '<td>' + sieveInput(id('date'), row.date, readonly, 'date', 'date', visual) + '</td></tr>';
  });
  const head = '<tr><th>' + escapeHtml(sheet.corner) + '</th><th>' + escapeHtml(cols.serial) + '</th><th>' + escapeHtml(cols.opening) + '</th><th>' + escapeHtml(cols.deviation) + '</th><th>' + escapeHtml(cols.pf) + '</th><th>' + escapeHtml(cols.initials) + '</th><th>' + escapeHtml(cols.date) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + html + '</tbody></table></div>';
}
function sieveFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForSieve(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveSieveForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '—') + '</div>'
    : '<textarea class="r18-paper-area" id="sv-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="sv-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveSieveRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="sv-save-complete" onclick="r18_saveSieveForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="sv-save-progress" onclick="r18_saveSieveForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="sv-save-complete" onclick="r18_saveSieveForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-sieve-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Inspection Procedure</div><h2 class="text-xl serif font-semibold ink">Sieve Inspection' + (result ? ' · ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="sv-export-pdf" onclick="r18_exportSievePdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editSieveRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editSieveSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper">' +
    '<div class="r18-paper-org">' + LT_TENANT.agencyName + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.lastInspection, 'sv-last', data.lastInspection, 'date', readonly) +
    paperField(labels.nextDue, 'sv-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'sv-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'sv-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'sv-approved-date', data.approvedDate, 'date', readonly) +
    '<div></div></div>' +
    sieveBlock(labels.purpose, sheet.purpose) +
    sieveBlock(labels.scope, sheet.scope) +
    sieveBlock(labels.method, sheet.method) +
    sieveSectionsHtml(sheet) +
    sieveTableHtml(sheet, data, readonly) +
    sieveBlock(labels.responsibilities, sheet.responsibilities) +
    sieveBlock(labels.frequency, sheet.frequency) +
    sieveBlock(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-sieve-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openSieveForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || sieveDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = (complete && bag && bag.sheet) ? normalizeSieveSheet(bag.sheet) : (complete ? defaultSieveSheet() : sieveSheetDefinition());
  const data = sieveDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(sieveFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-sieve-form');
      if (root) root._sheet = sheet;
      if (root && document.getElementById('sv-inspector')) root._initial = JSON.stringify(readSieveForm());
    },
  });
}
function readSieveForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-sieve-form [data-sieve-row]').forEach(tr => {
    const id = tr.getAttribute('data-sieve-row');
    const row = blankSieveRow();
    tr.querySelectorAll('[data-sieve-key]').forEach(el => { row[el.getAttribute('data-sieve-key')] = el.value; });
    rows[id] = row;
  });
  return {
    lastInspection: v('sv-last'),
    nextDue: v('sv-next'),
    inspector: v('sv-inspector'),
    approvedBy: v('sv-approved'),
    approvedDate: v('sv-approved-date'),
    notes: v('sv-notes'),
    rows: rows,
  };
}
function sieveCompleteError(data) {
  const sheet = data.sheet ? normalizeSieveSheet(data.sheet) : sieveSheetDefinition();
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.nextDue) return 'Enter the next due date.';
  for (const def of sheet.rows || []) {
    const row = (data.rows || {})[def.id] || {};
    if (def.method !== 'visual') {
      if (!String(row.opening || '').trim()) return 'Enter the opening size for ' + def.label + '.';
      if (!String(row.deviation || '').trim()) return 'Enter the max deviation for ' + def.label + '.';
    }
    if (row.pf !== 'P' && row.pf !== 'F') return 'Mark Pass or Fail for ' + def.label + '.';
    if (!String(row.initials || '').trim()) return 'Enter the inspector initials for ' + def.label + '.';
    if (!row.date) return 'Enter the date for ' + def.label + '.';
  }
  return '';
}
function sieveResult(data) {
  const sheet = data && data.sheet ? normalizeSieveSheet(data.sheet) : sieveSheetDefinition();
  return (sheet.rows || []).some(def => ((data.rows || {})[def.id] || {}).pf === 'F') ? 'fail' : 'pass';
}
function sieveCompletedDay(data) {
  const sheet = data && data.sheet ? normalizeSieveSheet(data.sheet) : sieveSheetDefinition();
  const dates = (sheet.rows || []).map(def => ((data.rows || {})[def.id] || {}).date).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : todayInput();
}
function currentSieveDataFromStore() {
  const stored = document.getElementById('r18-sieve-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentSieveData() {
  if (document.getElementById('sv-inspector')) {
    const live = readSieveForm();
    const stored = currentSieveDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentSieveDataFromStore();
}
function sievePdfName(data) {
  const day = (data && (data.nextDue || sieveCompletedDay(data))) || todayInput();
  return 'Sieve-Inspection-' + day + '.pdf';
}
function writeSievePdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.5;
  const width = 7.5;
  const head = r18PdfBegin(doc, 0.5);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.6, 0.5);
  const sheet = sheetForSieve(data);
  const labels = sheet.labels;
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * (size / 72 + 0.06));
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * (size / 72 + 0.05) + 0.06;
  };
  const paragraph = (heading, text) => {
    pos.y = ensure(0.28);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.18;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).forEach(line => {
      const lines = doc.splitTextToSize(pdfSafe(line) || ' ', width);
      pos.y = ensure(lines.length * 0.15 + 0.04);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.15 + 0.04;
    });
    pos.y += 0.06;
  };
  center(LT_TENANT.agencyName, 13);
  center(sheet.organization, 10);
  center(sheet.title, 12);
  center(sheet.subtitle, 10);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.lastInspection, r18PdfDate(data.lastInspection), labels.nextDue, r18PdfDate(data.nextDue), ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.inspector, data.inspector, labels.approved, data.approvedBy, ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.approvedDate, r18PdfDate(data.approvedDate), '', '', ensure);
  paragraph(labels.purpose, sheet.purpose);
  paragraph(labels.scope, sheet.scope);
  paragraph(labels.method, sheet.method);
  pos.y = ensure(0.24);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.2;
  (sheet.sections || []).forEach(section => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.text(pdfSafe(section.heading), left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    section.steps.forEach(step => {
      const lines = doc.splitTextToSize('• ' + pdfSafe(step), width);
      pos.y = ensure(lines.length * 0.14 + 0.03);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.03;
    });
    pos.y += 0.06;
  });
  pos.y = ensure(0.24);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.corner, sheet.columns.serial, sheet.columns.opening, sheet.columns.deviation, sheet.columns.pf, sheet.columns.initials, sheet.columns.date];
  const cols = [1.2, 0.95, 1.15, 1.05, 0.85, 1.15, 1.15];
  const tableRows = [];
  let last = '';
  let dataCount = 0;
  (sheet.rows || []).forEach(def => {
    if (def.method !== last) {
      last = def.method;
      tableRows.push({ header: true, cells: [def.method === 'visual' ? 'Visual inspection' : 'Caliper measurement', '', '', '', '', '', ''] });
    }
    const row = (data.rows && data.rows[def.id]) || {};
    tableRows.push([
      def.label,
      row.serial || '',
      row.opening || '',
      row.deviation || '',
      row.pf || '',
      row.initials || '',
      row.date ? r18PdfDate(row.date) : '',
    ]);
    dataCount += 1;
  });
  const blank = () => ['', '', '', '', '', '', ''];
  while (dataCount < R18_PDF_MIN_LOG_ROWS) {
    tableRows.push(blank());
    dataCount += 1;
  }
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 7, rowSize: 8, headerH: 0.38, rowH: 0.24 });
  pos.y += R18_PDF_GAP;
  paragraph(labels.responsibilities, sheet.responsibilities);
  paragraph(labels.frequency, sheet.frequency);
  paragraph(labels.references, sheet.references);
  paragraph(labels.notes, sheet.notesPrompt);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  return doc;
}
window.r18_leaveSieveForm = (equipmentId, back) => {
  const root = document.getElementById('r18-sieve-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readSieveForm()) !== root._initial;
  if (dirty && !confirm('Leave this inspection without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveSieveForm = async (mode) => {
  const root = document.getElementById('r18-sieve-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readSieveForm();
  data.sheet = sheetForSieve(currentSieveDataFromStore());
  if (mode === 'complete') {
    const err = sieveCompleteError(data);
    if (err) return toast(err);
  } else if (!data.inspector && !data.nextDue) {
    return toast('Enter the inspector or the next due date before saving progress.');
  }
  const day = sieveCompletedDay(data);
  const completedAt = new Date((day || todayInput()) + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? sieveResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: SIEVE_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'sieve-inspection' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'sv-save-complete' : 'sv-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this inspection.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readSieveForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? (result === 'fail' ? 'Saved in the lab database as a fail. Replace or repair the sieves that failed.' : 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt)))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editSieveRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openSieveForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveSieveRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('sv-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this inspection.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this inspection.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportSievePdf = async () => {
  const data = currentSieveData();
  if (!data) return;
  const btn = document.getElementById('sv-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeSievePdf(data).save(sievePdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function sieveFormLibraryCard() {
  const saved = sieveTemplateRecord();
  const sheet = sieveSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Sieve inspection</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' · ' + sheet.rows.length + ' sieves' + (saved ? ' · saved for this lab' : ' · DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A soil sieve nest opens this sheet. Edit the whole form when the paper changes. A signed inspection stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editSieveSheet()">Edit form</button></div></div>';
}
function sieveEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setSieveEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function sieveEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintSieveSheetEditor(sheet) {
  const sections = document.getElementById('r18-sieve-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full sv-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeSieveStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field sv-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full sv-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeSieveSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addSieveStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="sv-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-sieve-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field sv-sieve-row"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Sieve ' + (index + 1) + '</div><input class="input w-full sv-sieve-label" value="' + escapeHtml(row.label || '') + '"></label>' +
      '<label class="text-xs ink-2">Method<select class="select sv-sieve-method"><option value="caliper"' + (row.method !== 'visual' ? ' selected' : '') + '>Caliper measurement</option><option value="visual"' + (row.method === 'visual' ? ' selected' : '') + '>Visual inspection</option></select></label>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveSieveRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeSieveRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="sv-sieve-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readSieveSheetEditor() {
  const label = (id) => sieveEditorValue(id).trim();
  const sections = [];
  document.querySelectorAll('#r18-sieve-sections .sv-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.sv-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.sv-section-id') || {}).value || '',
      heading: (el.querySelector('.sv-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-sieve-rows .sv-sieve-row').forEach(el => {
    const method = el.querySelector('.sv-sieve-method');
    rows.push({
      id: (el.querySelector('.sv-sieve-id') || {}).value || '',
      label: (el.querySelector('.sv-sieve-label') || {}).value || '',
      method: method && method.value === 'visual' ? 'visual' : 'caliper',
    });
  });
  return {
    title: label('sv-sheet-title'),
    organization: label('sv-sheet-org'),
    subtitle: label('sv-sheet-sub'),
    corner: label('sv-sheet-corner'),
    purpose: sieveEditorValue('sv-purpose'),
    scope: sieveEditorValue('sv-scope'),
    method: sieveEditorValue('sv-method'),
    responsibilities: sieveEditorValue('sv-responsibilities'),
    frequency: sieveEditorValue('sv-frequency'),
    references: sieveEditorValue('sv-references'),
    notesPrompt: sieveEditorValue('sv-notes-prompt'),
    labels: {
      purpose: label('sv-lab-purpose'),
      scope: label('sv-lab-scope'),
      method: label('sv-lab-method'),
      procedure: label('sv-lab-procedure'),
      log: label('sv-lab-log'),
      responsibilities: label('sv-lab-responsibilities'),
      frequency: label('sv-lab-frequency'),
      references: label('sv-lab-references'),
      notes: label('sv-lab-notes'),
      lastInspection: label('sv-lab-last'),
      nextDue: label('sv-lab-next'),
      inspector: label('sv-lab-inspector'),
      approved: label('sv-lab-approved'),
      approvedDate: label('sv-lab-approved-date'),
    },
    columns: {
      serial: label('sv-col-serial'),
      opening: label('sv-col-opening'),
      deviation: label('sv-col-deviation'),
      pf: label('sv-col-pf'),
      initials: label('sv-col-initials'),
      date: label('sv-col-date'),
    },
    sections: sections,
    rows: rows,
  };
}
function sieveSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-sieve-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Sieve sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a sieve inspection is performed. A signed inspection stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreSieveSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeSieveSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="sv-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-sheet-org', 'Organization line', sheet.organization) + sieveEditorLabel('sv-sheet-sub', 'Subtitle', sheet.subtitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-last', 'Date of last inspection', labels.lastInspection) + sieveEditorLabel('sv-lab-next', 'Next due date', labels.nextDue) + sieveEditorLabel('sv-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-approved', 'Approved by', labels.approved) + sieveEditorLabel('sv-lab-approved-date', 'Date approved', labels.approvedDate) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-purpose', 'Purpose heading', labels.purpose) + sieveEditorLabel('sv-lab-scope', 'Scope heading', labels.scope) + sieveEditorLabel('sv-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('sv-purpose', 'Purpose', sheet.purpose) +
    area('sv-scope', 'Scope', sheet.scope) +
    area('sv-method', 'Inspection method', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-sieve-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addSieveSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Sieve inspection log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-log', 'Log heading', labels.log) + sieveEditorLabel('sv-sheet-corner', 'Sieve size heading', sheet.corner) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-col-serial', 'Serial number', cols.serial) + sieveEditorLabel('sv-col-opening', 'Opening size', cols.opening) + sieveEditorLabel('sv-col-deviation', 'Max deviation', cols.deviation) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-col-pf', 'Pass / Fail', cols.pf) + sieveEditorLabel('sv-col-initials', 'Initials', cols.initials) + sieveEditorLabel('sv-col-date', 'Date', cols.date) + '</div></div>' +
    '<div id="r18-sieve-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addSieveRow()">+ Add sieve</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing sections</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-responsibilities', 'Responsibilities heading', labels.responsibilities) + sieveEditorLabel('sv-lab-frequency', 'Frequency heading', labels.frequency) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + sieveEditorLabel('sv-lab-references', 'References heading', labels.references) + sieveEditorLabel('sv-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('sv-responsibilities', 'Responsibilities', sheet.responsibilities) +
    area('sv-frequency', 'Frequency', sheet.frequency) +
    area('sv-references', 'References', sheet.references) +
    area('sv-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveSieveSheet()">Save form</button></div></div>';
}
function sieveEditorListMove(list, index, dir) {
  const next = index + dir;
  if (next < 0 || next >= list.length) return false;
  const moved = list.splice(index, 1)[0];
  list.splice(next, 0, moved);
  return true;
}
window.r18_editSieveSheet = () => {
  const open = document.getElementById('r18-sieve-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readSieveForm()) !== open._initial;
    if (dirty && !confirm('Leave this inspection and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    sieveSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else sieveSheetReturn = null;
  const sheet = sieveSheetDefinition();
  showModal(sieveSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintSieveSheetEditor(sheet) });
};
window.r18_addSieveSection = () => {
  const draft = readSieveSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintSieveSheetEditor(draft);
};
window.r18_removeSieveSection = (index) => {
  const draft = readSieveSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintSieveSheetEditor(draft);
};
window.r18_moveSieveSection = (index, dir) => {
  const draft = readSieveSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintSieveSheetEditor(draft);
};
window.r18_addSieveStep = (index) => {
  const draft = readSieveSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintSieveSheetEditor(draft);
};
window.r18_removeSieveStep = (index, stepIndex) => {
  const draft = readSieveSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintSieveSheetEditor(draft);
};
window.r18_moveSieveStep = (index, stepIndex, dir) => {
  const draft = readSieveSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintSieveSheetEditor(draft);
};
window.r18_addSieveRow = () => {
  const draft = readSieveSheetEditor();
  if (draft.rows.length >= 24) return toast('This sheet holds 24 sieve rows.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['row' + n]) n += 1;
  draft.rows.push({ id: 'row' + n, label: 'Sieve', method: 'visual' });
  paintSieveSheetEditor(draft);
};
window.r18_removeSieveRow = (index) => {
  const draft = readSieveSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one sieve.');
  draft.rows.splice(index, 1);
  paintSieveSheetEditor(draft);
};
window.r18_moveSieveRow = (index, dir) => {
  const draft = readSieveSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintSieveSheetEditor(draft);
};
window.r18_restoreSieveSheet = () => {
  const sheet = defaultSieveSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setSieveEditorValue('sv-sheet-title', sheet.title);
  setSieveEditorValue('sv-sheet-org', sheet.organization);
  setSieveEditorValue('sv-sheet-sub', sheet.subtitle);
  setSieveEditorValue('sv-sheet-corner', sheet.corner);
  setSieveEditorValue('sv-purpose', sheet.purpose);
  setSieveEditorValue('sv-scope', sheet.scope);
  setSieveEditorValue('sv-method', sheet.method);
  setSieveEditorValue('sv-responsibilities', sheet.responsibilities);
  setSieveEditorValue('sv-frequency', sheet.frequency);
  setSieveEditorValue('sv-references', sheet.references);
  setSieveEditorValue('sv-notes-prompt', sheet.notesPrompt);
  setSieveEditorValue('sv-lab-purpose', labels.purpose);
  setSieveEditorValue('sv-lab-scope', labels.scope);
  setSieveEditorValue('sv-lab-method', labels.method);
  setSieveEditorValue('sv-lab-procedure', labels.procedure);
  setSieveEditorValue('sv-lab-log', labels.log);
  setSieveEditorValue('sv-lab-responsibilities', labels.responsibilities);
  setSieveEditorValue('sv-lab-frequency', labels.frequency);
  setSieveEditorValue('sv-lab-references', labels.references);
  setSieveEditorValue('sv-lab-notes', labels.notes);
  setSieveEditorValue('sv-lab-last', labels.lastInspection);
  setSieveEditorValue('sv-lab-next', labels.nextDue);
  setSieveEditorValue('sv-lab-inspector', labels.inspector);
  setSieveEditorValue('sv-lab-approved', labels.approved);
  setSieveEditorValue('sv-lab-approved-date', labels.approvedDate);
  setSieveEditorValue('sv-col-serial', cols.serial);
  setSieveEditorValue('sv-col-opening', cols.opening);
  setSieveEditorValue('sv-col-deviation', cols.deviation);
  setSieveEditorValue('sv-col-pf', cols.pf);
  setSieveEditorValue('sv-col-initials', cols.initials);
  setSieveEditorValue('sv-col-date', cols.date);
  paintSieveSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeSieveSheetEditor = () => {
  const back = sieveSheetReturn;
  sieveSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveSieveSheet = async () => {
  const draft = readSieveSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!draft.title) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one sieve.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = sieveTemplateRecord();
  const sheet = normalizeSieveSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Sieve inspection',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!sieveTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Sieve form saved');
  const back = sieveSheetReturn;
  sieveSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};

/* ---------- GROOVING TOOL VERIFICATION ---------- */
let grooveSheetReturn = null;
function defaultGrooveSteps() {
  return [
    'Verify annually or when put into service.',
    'Using a caliper, measure the thickness, cutting edge and depth of the grooving tool',
    'Compare results to T-89 Figure 1 and remove from service if not in tolerance.',
  ];
}
function defaultGrooveColumns() {
  return [
    { id: 'labid', label: 'Lab ID', kind: 'text' },
    { id: 'thickness', label: 'Thickness', kind: 'text' },
    { id: 'edge', label: 'Cutting Edge', kind: 'text' },
    { id: 'depth', label: 'Depth', kind: 'text' },
    { id: 'date', label: 'Date', kind: 'date' },
  ];
}
function defaultGrooveRows() {
  const rows = [];
  for (let n = 1; n <= 8; n++) rows.push({ id: 'r' + n });
  return rows;
}
function defaultGrooveSheet() {
  return {
    formKey: GROOVE_FORM_ID,
    title: 'Grooving Tool Verification',
    organization: 'Delaware Department of Transportation',
    department: 'Materials and Research',
    place: 'Dover, DE',
    footer: 'Updated 10/12/23',
    reasonLabel: 'Reason:',
    caliperLabel: 'Caliper:',
    procedureLabel: 'PROCEDURE',
    verificationLabel: 'Verification',
    remarksLabel: 'Remarks:',
    verifiedLabel: 'Verified By:',
    approvedLabel: 'Approved By:',
    steps: defaultGrooveSteps(),
    columns: defaultGrooveColumns(),
    rows: defaultGrooveRows(),
  };
}
function normalizeGrooveSteps(raw) {
  const base = defaultGrooveSteps();
  if (!Array.isArray(raw)) return base;
  const steps = raw.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12);
  return steps.length ? steps : base;
}
function normalizeGrooveColumns(raw) {
  const base = defaultGrooveColumns();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'c' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({
      id: id,
      label: caliperCleanText(item && item.label, 'Column ' + (index + 1)),
      kind: item && item.kind === 'date' ? 'date' : 'text',
    });
  });
  return list.length ? list : base;
}
function normalizeGrooveRows(raw) {
  const base = defaultGrooveRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 16).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : base;
}
function normalizeGrooveSheet(raw) {
  const base = defaultGrooveSheet();
  const src = raw || {};
  return {
    formKey: GROOVE_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    organization: caliperCleanText(src.organization, base.organization),
    department: caliperCleanText(src.department, base.department),
    place: caliperCleanText(src.place, base.place),
    footer: caliperCleanText(src.footer, base.footer),
    reasonLabel: caliperCleanText(src.reasonLabel, base.reasonLabel),
    caliperLabel: caliperCleanText(src.caliperLabel, base.caliperLabel),
    procedureLabel: caliperCleanText(src.procedureLabel, base.procedureLabel),
    verificationLabel: caliperCleanText(src.verificationLabel, base.verificationLabel),
    remarksLabel: caliperCleanText(src.remarksLabel, base.remarksLabel),
    verifiedLabel: caliperCleanText(src.verifiedLabel, base.verifiedLabel),
    approvedLabel: caliperCleanText(src.approvedLabel, base.approvedLabel),
    steps: normalizeGrooveSteps(src.steps),
    columns: normalizeGrooveColumns(src.columns),
    rows: normalizeGrooveRows(src.rows),
  };
}
function grooveTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === GROOVE_FORM_ID;
  }) || null;
}
function grooveSheetDefinition() {
  const saved = grooveTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === GROOVE_FORM_ID) return normalizeGrooveSheet(def);
  return defaultGrooveSheet();
}
function sheetForGroove(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeGrooveSheet(data.sheet);
  return grooveSheetDefinition();
}
function grooveDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === GROOVE_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankGrooveCells(columns) {
  const row = {};
  (columns || defaultGrooveColumns()).forEach(col => { row[col.id] = ''; });
  return row;
}
function grooveDefaults(eq, proc, sheet) {
  const rows = {};
  (sheet && sheet.rows || defaultGrooveRows()).forEach(row => { rows[row.id] = blankGrooveCells(sheet && sheet.columns); });
  return {
    reason: '',
    caliper: '',
    remarks: '',
    verifiedBy: viewerName(),
    approvedBy: '',
    approvedDate: '',
    rows: rows,
  };
}
function grooveDataFrom(raw, eq, proc, sheet) {
  const active = sheet || grooveSheetDefinition();
  const base = grooveDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankGrooveCells(active.columns), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function grooveInput(id, value, readonly, key, type) {
  if (readonly) {
    const shown = type === 'date' ? (fmtDateNum(value) || value || '') : (value || '');
    return escapeHtml(shown);
  }
  return '<input class="r18-cell-input" id="' + id + '" data-groove-key="' + escapeHtml(key) + '" type="' + type + '" value="' + escapeHtml(value || '') + '" autocomplete="off" />';
}
function grooveTableHtml(sheet, data, readonly) {
  const head = '<tr>' + (sheet.columns || []).map(col => '<th>' + escapeHtml(col.label) + '</th>').join('') + '</tr>';
  const body = (sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || blankGrooveCells(sheet.columns);
    const cells = (sheet.columns || []).map(col =>
      '<td>' + grooveInput('gv-' + def.id + '-' + col.id, row[col.id], readonly, col.id, col.kind === 'date' ? 'date' : 'text') + '</td>'
    ).join('');
    return '<tr data-groove-row="' + escapeHtml(def.id) + '">' + cells + '</tr>';
  }).join('');
  return '<div class="r18-paper-h" style="text-align:center">' + escapeHtml(sheet.verificationLabel) + '</div>' +
    '<div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function grooveFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForGroove(data);
  const leave = "r18_leaveGrooveForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(sheet.approvedLabel) + '</span><input class="r18-paper-input" id="gv-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveGrooveRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="gv-save-complete" onclick="r18_saveGrooveForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="gv-save-progress" onclick="r18_saveGrooveForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="gv-save-complete" onclick="r18_saveGrooveForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-groove-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="gv-export-pdf" onclick="r18_exportGroovePdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editGrooveRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editGrooveSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="gv-paper">' +
    '<div class="r18-paper-org">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.department) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.place) + '</div>' +
    '<div class="r18-paper-title" id="gv-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(sheet.reasonLabel, 'gv-reason', data.reason, 'text', readonly) +
    paperField(sheet.caliperLabel, 'gv-caliper', data.caliper, 'text', readonly) +
    '</div>' +
    '<div class="r18-paper-h" style="text-align:center">' + escapeHtml(sheet.procedureLabel) + '</div>' +
    '<ol class="r18-paper-steps">' + (sheet.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ol>' +
    grooveTableHtml(sheet, data, readonly) +
    '<div class="r18-paper-grid" style="margin-top:14px">' +
    '<div style="grid-column:1 / -1">' + paperField(sheet.remarksLabel, 'gv-remarks', data.remarks, 'text', readonly) + '</div>' +
    paperField(sheet.verifiedLabel, 'gv-verified', data.verifiedBy, 'text', readonly) +
    paperField(sheet.approvedLabel, 'gv-approved', data.approvedBy, 'text', readonly) +
    '</div>' +
    '<div class="r18-paper-foot" style="text-align:right">' + escapeHtml(sheet.footer) + '</div>' +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-groove-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openGrooveForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || grooveDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeGrooveSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : grooveSheetDefinition()));
  const data = grooveDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(grooveFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-groove-form');
      if (root && document.getElementById('gv-verified')) root._initial = JSON.stringify(readGrooveForm());
    },
  });
}
function readGrooveForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-groove-form [data-groove-row]').forEach(tr => {
    const id = tr.getAttribute('data-groove-row');
    const row = {};
    tr.querySelectorAll('[data-groove-key]').forEach(el => { row[el.getAttribute('data-groove-key')] = String(el.value || '').trim(); });
    rows[id] = row;
  });
  return {
    reason: v('gv-reason'),
    caliper: v('gv-caliper'),
    remarks: v('gv-remarks'),
    verifiedBy: v('gv-verified'),
    approvedBy: v('gv-approved'),
    rows: rows,
  };
}
function grooveRowStarted(row, columns) {
  return (columns || []).some(col => String((row && row[col.id]) || '').trim());
}
function grooveRowComplete(row, columns) {
  return (columns || []).length > 0 && (columns || []).every(col => String((row && row[col.id]) || '').trim());
}
function grooveCompleteError(data) {
  const sheet = data.sheet ? normalizeGrooveSheet(data.sheet) : grooveSheetDefinition();
  if (!String(data.verifiedBy || '').trim()) return 'Enter who verified this sheet.';
  if (!String(data.caliper || '').trim()) return 'Enter the caliper used for the measurements.';
  const columns = sheet.columns || [];
  let any = false;
  const defs = sheet.rows || [];
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    if (grooveRowComplete(row, columns)) any = true;
    else if (grooveRowStarted(row, columns)) return 'Finish line ' + (i + 1) + '. Every column on a started line needs a value.';
  }
  if (!any) return 'Enter at least one complete verification line.';
  return '';
}
function grooveHasEntry(data) {
  if (String(data.reason || '').trim() || String(data.caliper || '').trim() || String(data.remarks || '').trim()) return true;
  const sheet = data.sheet ? normalizeGrooveSheet(data.sheet) : grooveSheetDefinition();
  return (sheet.rows || []).some(def => grooveRowStarted((data.rows || {})[def.id], sheet.columns));
}
function grooveCompletedDay(data) {
  const sheet = data && data.sheet ? normalizeGrooveSheet(data.sheet) : grooveSheetDefinition();
  const dateCols = (sheet.columns || []).filter(col => col.kind === 'date').map(col => col.id);
  const dates = [];
  (sheet.rows || []).forEach(def => {
    const row = (data.rows || {})[def.id] || {};
    dateCols.forEach(key => { if (row[key]) dates.push(row[key]); });
  });
  dates.sort();
  return dates.length ? dates[dates.length - 1] : todayInput();
}
function currentGrooveDataFromStore() {
  const stored = document.getElementById('r18-groove-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentGrooveData() {
  if (document.getElementById('gv-verified')) {
    const live = readGrooveForm();
    const stored = currentGrooveDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    if (stored && stored.approvedDate) live.approvedDate = stored.approvedDate;
    return live;
  }
  return currentGrooveDataFromStore();
}
function groovePdfName(data) {
  const day = grooveCompletedDay(data);
  return 'Grooving-Tool-Verification-' + day + '.pdf';
}
function writeGroovePdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.55);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.5, 0.55);
  const sheet = sheetForGroove(data);
  const center = (text, size, bold) => {
    doc.setFont('times', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * (size / 72 + 0.06));
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * (size / 72 + 0.04) + 0.08;
  };
  center(sheet.organization, 14, true);
  center(sheet.department, 12, true);
  center(sheet.place, 12, false);
  center(sheet.title, 16, true);
  pos.y += 0.08;
  pos.y = ensure(0.4);
  doc.setFont('times', 'normal');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(sheet.reasonLabel) + '  ' + pdfSafe(data.reason), left, pos.y);
  doc.text(pdfSafe(sheet.caliperLabel) + '  ' + pdfSafe(data.caliper), left + width / 2, pos.y);
  pos.y += 0.36;
  pos.y = ensure(0.28);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(sheet.procedureLabel), head.titleX, pos.y, { align: 'center' });
  pos.y += 0.22;
  doc.setFont('times', 'normal');
  doc.setFontSize(11);
  (sheet.steps || []).forEach((step, index) => {
    const lines = doc.splitTextToSize((index + 1) + '.  ' + pdfSafe(step), width - 0.3);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, left + 0.2, pos.y);
    pos.y += lines.length * 0.18 + 0.04;
  });
  pos.y += R18_PDF_GAP;
  pos.y = ensure(0.24);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(sheet.verificationLabel), head.titleX, pos.y, { align: 'center' });
  pos.y += R18_PDF_GAP;
  const headers = (sheet.columns || []).map(col => col.label);
  const colW = width / Math.max(headers.length, 1);
  const cols = headers.map(() => colW);
  const blank = () => (sheet.columns || []).map(() => '');
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return (sheet.columns || []).map(col => {
      const value = row[col.id] || '';
      return col.kind === 'date' && value ? r18PdfDate(value) : value;
    });
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 9, rowSize: 10, headerH: 0.32, rowH: 0.28 });
  pos.y += R18_PDF_GAP;
  const labeled = (label, value, sig) => {
    pos.y = ensure(0.28);
    r18PdfResetStroke(doc);
    doc.setFont('times', 'normal');
    doc.setFontSize(11);
    const prefix = pdfSafe(label) + '  ';
    doc.text(prefix, left, pos.y);
    if (value) doc.text(pdfSafe(value), left + 1.6, pos.y);
    else if (sig) doc.line(left + 1.6, pos.y, left + 4.4, pos.y);
    pos.y += 0.28;
  };
  labeled(sheet.remarksLabel, data.remarks, false);
  labeled(sheet.verifiedLabel, data.verifiedBy, true);
  labeled(sheet.approvedLabel, data.approvedBy, true);
  pos.y += 0.16;
  pos.y = ensure(0.25);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text(pdfSafe(sheet.footer), left + width, pos.y, { align: 'right' });
  return doc;
}
window.r18_leaveGrooveForm = (equipmentId, back) => {
  const root = document.getElementById('r18-groove-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readGrooveForm()) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveGrooveForm = async (mode) => {
  const root = document.getElementById('r18-groove-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readGrooveForm();
  data.sheet = sheetForGroove(currentGrooveDataFromStore());
  const stored = currentGrooveDataFromStore();
  if (stored && stored.approvedDate && !data.approvedDate) data.approvedDate = stored.approvedDate;
  if (mode === 'complete') {
    const err = grooveCompleteError(data);
    if (err) return toast(err);
  } else if (!grooveHasEntry(data)) {
    return toast('Enter a reading or a remark before saving progress.');
  }
  const day = grooveCompletedDay(data);
  const completedAt = new Date((day || todayInput()) + 'T12:00:00').toISOString();
  const nextDueAt = addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? 'pass' : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.verifiedBy,
    result: result,
    notes: data.remarks,
    certificateNumber: '',
    formData: Object.assign({ formId: GROOVE_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'grooving-tool' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'gv-save-complete' : 'gv-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readGrooveForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + fmtDateShort(nextDueAt) + '. If a line is outside T-89 Figure 1, remove that tool from service.'
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editGrooveRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openGrooveForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveGrooveRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('gv-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportGroovePdf = async () => {
  const data = currentGrooveData();
  if (!data) return;
  const btn = document.getElementById('gv-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeGroovePdf(data).save(groovePdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function grooveFormLibraryCard() {
  const saved = grooveTemplateRecord();
  const sheet = grooveSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Grooving tool</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' · ' + sheet.rows.length + ' lines' + (saved ? ' · saved for this lab' : ' · DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A grooving tool opens this sheet. Edit the whole form when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editGrooveSheet()">Edit form</button></div></div>';
}
function grooveEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setGrooveEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function grooveEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintGrooveSheetEditor(sheet) {
  const steps = document.getElementById('r18-groove-steps');
  if (steps) {
    steps.innerHTML = (sheet.steps || []).map((step, index) =>
      '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full gv-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveStep(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveStep(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGrooveStep(' + index + ')">Remove</button></div>'
    ).join('');
  }
  const columns = document.getElementById('r18-groove-columns');
  if (columns) {
    columns.innerHTML = (sheet.columns || []).map((col, index) =>
      '<div class="r18-fb-field gv-col"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Column ' + (index + 1) + '</div><input class="input w-full gv-col-label" value="' + escapeHtml(col.label || '') + '"></label>' +
      '<label class="text-xs ink-2">Kind<select class="select gv-col-kind"><option value="text"' + (col.kind !== 'date' ? ' selected' : '') + '>Text</option><option value="date"' + (col.kind === 'date' ? ' selected' : '') + '>Date</option></select></label>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveColumn(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveColumn(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGrooveColumn(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="gv-col-id" value="' + escapeHtml(col.id || '') + '"></div>'
    ).join('');
  }
  const rows = document.getElementById('r18-groove-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field gv-row"><div class="r18-fb-top"><div class="grow text-sm ink">Blank line ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGrooveRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGrooveRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="gv-row-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readGrooveSheetEditor() {
  const steps = [];
  document.querySelectorAll('#r18-groove-steps .gv-step').forEach(el => steps.push(el.value));
  const columns = [];
  document.querySelectorAll('#r18-groove-columns .gv-col').forEach(el => {
    const kindEl = el.querySelector('.gv-col-kind');
    columns.push({
      id: (el.querySelector('.gv-col-id') || {}).value || '',
      label: (el.querySelector('.gv-col-label') || {}).value || '',
      kind: kindEl && kindEl.value === 'date' ? 'date' : 'text',
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-groove-rows .gv-row').forEach(el => {
    rows.push({ id: (el.querySelector('.gv-row-id') || {}).value || '' });
  });
  return {
    formKey: GROOVE_FORM_ID,
    title: grooveEditorValue('gv-sheet-title'),
    organization: grooveEditorValue('gv-sheet-org'),
    department: grooveEditorValue('gv-sheet-dept'),
    place: grooveEditorValue('gv-sheet-place'),
    footer: grooveEditorValue('gv-sheet-footer'),
    reasonLabel: grooveEditorValue('gv-lab-reason'),
    caliperLabel: grooveEditorValue('gv-lab-caliper'),
    procedureLabel: grooveEditorValue('gv-lab-procedure'),
    verificationLabel: grooveEditorValue('gv-lab-verification'),
    remarksLabel: grooveEditorValue('gv-lab-remarks'),
    verifiedLabel: grooveEditorValue('gv-lab-verified'),
    approvedLabel: grooveEditorValue('gv-lab-approved'),
    steps: steps,
    columns: columns,
    rows: rows,
  };
}
function grooveSheetEditorHtml(sheet) {
  return '<div class="p-5" id="r18-groove-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Grooving tool sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a grooving tool is verified. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreGrooveSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeGrooveSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="gv-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-sheet-org', 'Organization', sheet.organization) + grooveEditorLabel('gv-sheet-dept', 'Department', sheet.department) + grooveEditorLabel('gv-sheet-place', 'Place', sheet.place) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-sheet-footer', 'Footer', sheet.footer) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header lines</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-lab-reason', 'Reason', sheet.reasonLabel) + grooveEditorLabel('gv-lab-caliper', 'Caliper', sheet.caliperLabel) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-lab-procedure', 'Procedure heading', sheet.procedureLabel) + '</div></div>' +
    '<div id="r18-groove-steps"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGrooveStep()">+ Add step</button>' +
    '<div class="text-sm font-medium ink mt-4">Verification table</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-lab-verification', 'Table heading', sheet.verificationLabel) + '</div></div>' +
    '<div id="r18-groove-columns"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGrooveColumn()">+ Add column</button>' +
    '<div id="r18-groove-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGrooveRow()">+ Add line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing lines</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + grooveEditorLabel('gv-lab-remarks', 'Remarks', sheet.remarksLabel) + grooveEditorLabel('gv-lab-verified', 'Verified by', sheet.verifiedLabel) + grooveEditorLabel('gv-lab-approved', 'Approved by', sheet.approvedLabel) + '</div></div>' +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveGrooveSheet()">Save form</button></div></div>';
}
window.r18_editGrooveSheet = () => {
  const open = document.getElementById('r18-groove-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readGrooveForm()) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    grooveSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else grooveSheetReturn = null;
  const sheet = grooveSheetDefinition();
  showModal(grooveSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintGrooveSheetEditor(sheet) });
};
window.r18_addGrooveStep = () => {
  const draft = readGrooveSheetEditor();
  if (draft.steps.length >= 12) return toast('This sheet holds twelve steps.');
  draft.steps.push('');
  paintGrooveSheetEditor(draft);
};
window.r18_removeGrooveStep = (index) => {
  const draft = readGrooveSheetEditor();
  if (draft.steps.length <= 1) return toast('Keep at least one step.');
  draft.steps.splice(index, 1);
  paintGrooveSheetEditor(draft);
};
window.r18_moveGrooveStep = (index, dir) => {
  const draft = readGrooveSheetEditor();
  if (sieveEditorListMove(draft.steps, index, dir)) paintGrooveSheetEditor(draft);
};
window.r18_addGrooveColumn = () => {
  const draft = readGrooveSheetEditor();
  if (draft.columns.length >= 8) return toast('This sheet holds eight columns.');
  const used = {};
  draft.columns.forEach(col => { used[col.id] = true; });
  let n = draft.columns.length + 1;
  while (used['c' + n]) n += 1;
  draft.columns.push({ id: 'c' + n, label: 'Column', kind: 'text' });
  paintGrooveSheetEditor(draft);
};
window.r18_removeGrooveColumn = (index) => {
  const draft = readGrooveSheetEditor();
  if (draft.columns.length <= 1) return toast('Keep at least one column.');
  draft.columns.splice(index, 1);
  paintGrooveSheetEditor(draft);
};
window.r18_moveGrooveColumn = (index, dir) => {
  const draft = readGrooveSheetEditor();
  if (sieveEditorListMove(draft.columns, index, dir)) paintGrooveSheetEditor(draft);
};
window.r18_addGrooveRow = () => {
  const draft = readGrooveSheetEditor();
  if (draft.rows.length >= 16) return toast('This sheet holds 16 lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n });
  paintGrooveSheetEditor(draft);
};
window.r18_removeGrooveRow = (index) => {
  const draft = readGrooveSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one line.');
  draft.rows.splice(index, 1);
  paintGrooveSheetEditor(draft);
};
window.r18_moveGrooveRow = (index, dir) => {
  const draft = readGrooveSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintGrooveSheetEditor(draft);
};
window.r18_restoreGrooveSheet = () => {
  const sheet = defaultGrooveSheet();
  setGrooveEditorValue('gv-sheet-title', sheet.title);
  setGrooveEditorValue('gv-sheet-org', sheet.organization);
  setGrooveEditorValue('gv-sheet-dept', sheet.department);
  setGrooveEditorValue('gv-sheet-place', sheet.place);
  setGrooveEditorValue('gv-sheet-footer', sheet.footer);
  setGrooveEditorValue('gv-lab-reason', sheet.reasonLabel);
  setGrooveEditorValue('gv-lab-caliper', sheet.caliperLabel);
  setGrooveEditorValue('gv-lab-procedure', sheet.procedureLabel);
  setGrooveEditorValue('gv-lab-verification', sheet.verificationLabel);
  setGrooveEditorValue('gv-lab-remarks', sheet.remarksLabel);
  setGrooveEditorValue('gv-lab-verified', sheet.verifiedLabel);
  setGrooveEditorValue('gv-lab-approved', sheet.approvedLabel);
  paintGrooveSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeGrooveSheetEditor = () => {
  const back = grooveSheetReturn;
  grooveSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveGrooveSheet = async () => {
  const draft = readGrooveSheetEditor();
  const steps = (draft.steps || []).map(step => String(step).trim()).filter(Boolean);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!steps.length) return toast('Add at least one procedure step.');
  if (!draft.columns.length) return toast('Add at least one column.');
  if (draft.columns.some(col => !String(col.label || '').trim())) return toast('Name every column.');
  if (!draft.rows.length) return toast('Add at least one line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = grooveTemplateRecord();
  const sheet = normalizeGrooveSheet(Object.assign({}, draft, { steps: steps }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Grooving tool verification',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!grooveTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Grooving tool form saved');
  const back = grooveSheetReturn;
  grooveSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- HYDROMETER VERIFICATION ---------- */
let hydroSheetReturn = null;
function defaultHydroLabels() {
  return {
    documentTitle: 'Document Title',
    date: 'Date',
    nextDue: 'Next Due',
    inspector: 'Inspector/Verifier',
    approved: 'Approved By',
    approvedDate: 'Date Approved',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Verification Method',
    procedure: 'Procedure',
    log: 'Hydrometer Verification Log',
    frequency: 'Frequency',
    signature: 'Signature',
  };
}
function defaultHydroColumns() {
  return {
    number: 'Hydrometer #',
    stem: 'Stem Length (mm)',
    bulb: 'Bulb Diameter (mm)',
    dia: 'Stem Diameter (mm)',
    pf: 'Pass/Fail',
  };
}
function defaultHydroSections() {
  return [
    { id: 'prep', heading: 'Preparation:', note: '', steps: [
      'Clean the hydrometer thoroughly to remove any debris, dust, or residue that may affect verification accuracy.',
      'Ensure the hydrometer is dry and free from damage or distortion.',
    ] },
    { id: 'steps', heading: 'Verification Steps:', note: '', steps: [
      'Measure the total length of the stem (A), bulb diameter (B), and stem diameter (C) using calipers or a ruler.',
      'Record measurements in the table below.',
    ] },
    { id: 'accept', heading: 'Acceptance Criteria:', note: 'Reject hydrometers that fail these criteria and flag for repair or replacement.', steps: [
      'The effective length and dimensions are within manufacturer-specified tolerances or meet AASHTO T 88 requirements.',
      'No visible damage, cracks, or etching on graduations.',
      'Composite correction within \u00b10.001 specific gravity units.',
    ] },
    { id: 'docs', heading: 'Documentation:', note: '', steps: [
      'Record verification results in the Hydrometer Verification Log below.',
      'Note any repairs, replacements, or deviations from standards.',
      'Obtain supervisor approval for verified hydrometers.',
    ] },
  ];
}
function defaultHydroRows() {
  return [
    { id: 'h1', label: '1' },
    { id: 'h2', label: '2' },
    { id: 'h3', label: '3' },
    { id: 'h4', label: '4' },
    { id: 'h5', label: '5' },
  ];
}
function defaultHydroSheet() {
  return {
    formKey: HYDRO_FORM_ID,
    title: 'HYDROMETER VERIFICATION FORM',
    subtitle: '(AASHTO T 88 Compliance)',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual Verification of Hydrometers',
    purpose: 'This form documents the annual verification and calibration of hydrometers used for particle size analysis of soils, ensuring compliance with AASHTO T 88, as applicable.',
    scope: 'This form applies to all hydrometers maintained by the Delaware DOT Materials and Research Section for specific gravity and particle size testing.',
    method: 'Use a calibrated balance to measure the hydrometer\'s effective length and bulb dimensions.\nPerform composite corrections for temperature, meniscus, and dispersing agent as per AASHTO T 88.',
    frequency: 'Perform this verification annually or as required by AASHTO T 88 and departmental policies.',
    labels: defaultHydroLabels(),
    columns: defaultHydroColumns(),
    sections: defaultHydroSections(),
    rows: defaultHydroRows(),
  };
}
function normalizeHydroText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeHydroLabels(raw) {
  const base = defaultHydroLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeHydroColumns(raw) {
  const base = defaultHydroColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeHydroSections(raw) {
  const base = defaultHydroSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({
      id: id,
      heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)),
      note: String(item && item.note || '').replace(/<[^>]+>/g, '').trim(),
      steps: steps,
    });
  });
  return list.length ? list : base;
}
function normalizeHydroRows(raw) {
  const base = defaultHydroRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'h' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id, label: caliperCleanText(item && item.label, String(index + 1)) });
  });
  return list.length ? list : base;
}
function normalizeHydroSheet(raw) {
  const base = defaultHydroSheet();
  const src = raw || {};
  return {
    formKey: HYDRO_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizeHydroText(src.purpose, base.purpose),
    scope: normalizeHydroText(src.scope, base.scope),
    method: normalizeHydroText(src.method, base.method),
    frequency: normalizeHydroText(src.frequency, base.frequency),
    labels: normalizeHydroLabels(src.labels),
    columns: normalizeHydroColumns(src.columns),
    sections: normalizeHydroSections(src.sections),
    rows: normalizeHydroRows(src.rows),
  };
}
function hydroTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === HYDRO_FORM_ID;
  }) || null;
}
function hydroSheetDefinition() {
  const saved = hydroTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === HYDRO_FORM_ID) return normalizeHydroSheet(def);
  return defaultHydroSheet();
}
function sheetForHydro(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeHydroSheet(data.sheet);
  return hydroSheetDefinition();
}
function hydroDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === HYDRO_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankHydroRow() {
  return { stem: '', bulb: '', dia: '', pf: '' };
}
function hydroDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultHydroRows()).forEach(row => { rows[row.id] = blankHydroRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    signature: '',
    rows: rows,
  };
}
function hydroDataFrom(raw, eq, proc, sheet) {
  const active = sheet || hydroSheetDefinition();
  const base = hydroDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankHydroRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function hydroParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function hydroBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function hydroSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section => {
    const steps = '<ul class="r18-paper-steps r18-sieve-steps">' + (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul>';
    const note = section.note ? '<p class="r18-note">' + escapeHtml(section.note) + '</p>' : '';
    return '<li><strong>' + escapeHtml(section.heading) + '</strong>' + steps + note + '</li>';
  }).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function hydroPf(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-hydro-key="pf">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function hydroCell(id, value, readonly, key) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-hydro-key="' + key + '" type="text" value="' + escapeHtml(value || '') + '" autocomplete="off" />';
}
function hydroTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  const body = (sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || blankHydroRow();
    const id = (key) => 'hy-' + def.id + '-' + key;
    return '<tr data-hydro-row="' + escapeHtml(def.id) + '"><td class="r18-row-label">' + escapeHtml(def.label) + '</td>' +
      '<td>' + hydroCell(id('stem'), row.stem, readonly, 'stem') + '</td>' +
      '<td>' + hydroCell(id('bulb'), row.bulb, readonly, 'bulb') + '</td>' +
      '<td>' + hydroCell(id('dia'), row.dia, readonly, 'dia') + '</td>' +
      '<td>' + hydroPf(id('pf'), row.pf, readonly) + '</td></tr>';
  }).join('');
  const head = '<tr><th>' + escapeHtml(cols.number) + '</th><th>' + escapeHtml(cols.stem) + '</th><th>' + escapeHtml(cols.bulb) + '</th><th>' + escapeHtml(cols.dia) + '</th><th>' + escapeHtml(cols.pf) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function hydroFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForHydro(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveHydroForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="hy-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveHydroRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="hy-save-complete" onclick="r18_saveHydroForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="hy-save-progress" onclick="r18_saveHydroForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="hy-save-complete" onclick="r18_saveHydroForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-hydro-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="hy-export-pdf" onclick="r18_exportHydroPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editHydroRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editHydroSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="hy-paper">' +
    '<div class="r18-paper-title" id="hy-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px"><strong>' + escapeHtml(labels.documentTitle) + ':</strong> ' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'hy-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'hy-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'hy-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'hy-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'hy-approved-date', data.approvedDate, 'date', readonly) +
    '<div></div></div>' +
    hydroParagraph(labels.purpose, sheet.purpose) +
    hydroParagraph(labels.scope, sheet.scope) +
    hydroBullets(labels.method, sheet.method) +
    hydroSectionsHtml(sheet) +
    hydroTableHtml(sheet, data, readonly) +
    hydroBullets(labels.frequency, sheet.frequency) +
    '<div class="r18-paper-grid" style="margin-top:12px">' + paperField(labels.signature, 'hy-signature', data.signature, 'text', readonly) + '<div></div></div>' +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-hydro-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openHydroForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || hydroDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeHydroSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : hydroSheetDefinition()));
  const data = hydroDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(hydroFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-hydro-form');
      if (root && document.getElementById('hy-inspector')) root._initial = JSON.stringify(readHydroForm());
    },
  });
}
function readHydroForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-hydro-form [data-hydro-row]').forEach(tr => {
    const id = tr.getAttribute('data-hydro-row');
    const row = blankHydroRow();
    tr.querySelectorAll('[data-hydro-key]').forEach(el => { row[el.getAttribute('data-hydro-key')] = String(el.value || '').trim(); });
    rows[id] = row;
  });
  return {
    date: v('hy-date'),
    nextDue: v('hy-next'),
    inspector: v('hy-inspector'),
    approvedBy: v('hy-approved'),
    approvedDate: v('hy-approved-date'),
    signature: v('hy-signature'),
    rows: rows,
  };
}
function hydroCompleteError(data) {
  const sheet = data.sheet ? normalizeHydroSheet(data.sheet) : hydroSheetDefinition();
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.date) return 'Enter the date.';
  if (!data.nextDue) return 'Enter the next due date.';
  if (!data.signature) return 'Enter the signature.';
  for (const def of sheet.rows || []) {
    const row = (data.rows || {})[def.id] || {};
    const name = 'hydrometer ' + def.label;
    if (!String(row.stem || '').trim()) return 'Enter the stem length for ' + name + '.';
    if (!String(row.bulb || '').trim()) return 'Enter the bulb diameter for ' + name + '.';
    if (!String(row.dia || '').trim()) return 'Enter the stem diameter for ' + name + '.';
    if (row.pf !== 'P' && row.pf !== 'F') return 'Mark Pass or Fail for ' + name + '.';
  }
  return '';
}
function hydroHasEntry(data) {
  if (data.inspector || data.signature) return true;
  const sheet = data.sheet ? normalizeHydroSheet(data.sheet) : hydroSheetDefinition();
  return (sheet.rows || []).some(def => {
    const row = (data.rows || {})[def.id] || {};
    return row.stem || row.bulb || row.dia || row.pf;
  });
}
function hydroResult(data) {
  const sheet = data && data.sheet ? normalizeHydroSheet(data.sheet) : hydroSheetDefinition();
  return (sheet.rows || []).some(def => ((data.rows || {})[def.id] || {}).pf === 'F') ? 'fail' : 'pass';
}
function currentHydroDataFromStore() {
  const stored = document.getElementById('r18-hydro-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentHydroData() {
  if (document.getElementById('hy-inspector')) {
    const live = readHydroForm();
    const stored = currentHydroDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentHydroDataFromStore();
}
function hydroPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'Hydrometer-Verification-' + day + '.pdf';
}
function writeHydroPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.5;
  const width = 7.5;
  const head = r18PdfBegin(doc, 0.48);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.6, 0.5);
  const sheet = sheetForHydro(data);
  const labels = sheet.labels;
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * (size / 72 + 0.06));
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * (size / 72 + 0.04) + 0.06;
  };
  const paragraph = (heading, text) => {
    pos.y = ensure(0.24);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).forEach(line => {
      const lines = doc.splitTextToSize(pdfSafe(line) || ' ', width);
      pos.y = ensure(lines.length * 0.14 + 0.03);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.03;
    });
    pos.y += 0.04;
  };
  const bullets = (heading, text) => {
    pos.y = ensure(0.24);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(line), width - 0.1);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left + 0.08, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.04;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text(pdfSafe(labels.documentTitle) + ': ' + pdfSafe(sheet.documentTitle), head.titleX, pos.y, { align: 'center' });
  pos.y += 0.24;
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.date, r18PdfDate(data.date), labels.nextDue, r18PdfDate(data.nextDue), ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.inspector, data.inspector, labels.approved, data.approvedBy, ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.approvedDate, r18PdfDate(data.approvedDate), '', '', ensure);
  paragraph(labels.purpose, sheet.purpose);
  paragraph(labels.scope, sheet.scope);
  bullets(labels.method, sheet.method);
  pos.y = ensure(0.22);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.18;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.2);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.text((index + 1) + '.  ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.15;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.25);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left + 0.22, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    if (section.note) {
      const lines = doc.splitTextToSize(pdfSafe(section.note), width - 0.2);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left + 0.22, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    }
    pos.y += 0.04;
  });
  pos.y = ensure(0.22);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.columns.number, sheet.columns.stem, sheet.columns.bulb, sheet.columns.dia, sheet.columns.pf];
  const cols = [1.2, 1.55, 1.7, 1.7, 1.35];
  const blank = () => ['', '', '', '', ''];
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return [def.label, row.stem || '', row.bulb || '', row.dia || '', row.pf || ''];
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: 0.36, rowH: 0.24 });
  pos.y += R18_PDF_GAP;
  bullets(labels.frequency, sheet.frequency);
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  return doc;
}
window.r18_leaveHydroForm = (equipmentId, back) => {
  const root = document.getElementById('r18-hydro-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readHydroForm()) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveHydroForm = async (mode) => {
  const root = document.getElementById('r18-hydro-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readHydroForm();
  data.sheet = sheetForHydro(currentHydroDataFromStore());
  if (mode === 'complete') {
    const err = hydroCompleteError(data);
    if (err) return toast(err);
  } else if (!hydroHasEntry(data)) {
    return toast('Enter the inspector or a measurement before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? hydroResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: '',
    certificateNumber: '',
    formData: Object.assign({ formId: HYDRO_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'hydrometer-inspection' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'hy-save-complete' : 'hy-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readHydroForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? (result === 'fail' ? 'Saved in the lab database as a fail. Replace or repair the hydrometers that failed.' : 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt)))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editHydroRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openHydroForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveHydroRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('hy-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportHydroPdf = async () => {
  const data = currentHydroData();
  if (!data) return;
  const btn = document.getElementById('hy-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeHydroPdf(data).save(hydroPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function hydroFormLibraryCard() {
  const saved = hydroTemplateRecord();
  const sheet = hydroSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Hydrometer inspection</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' hydrometers' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A hydrometer opens this sheet. Edit the whole form when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editHydroSheet()">Edit form</button></div></div>';
}
function hydroEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setHydroEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function hydroEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintHydroSheetEditor(sheet) {
  const sections = document.getElementById('r18-hydro-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full hy-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeHydroStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field hy-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full hy-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeHydroSection(' + index + ')">Remove</button></div>' +
        steps +
        '<label class="block mt-2"><div class="text-xs font-medium ink-2 mb-1">Sentence after the steps</div><textarea class="input w-full hy-section-note" rows="2">' + escapeHtml(section.note || '') + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addHydroStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="hy-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-hydro-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field hy-hydro-row"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Hydrometer ' + (index + 1) + '</div><input class="input w-full hy-hydro-label" value="' + escapeHtml(row.label || '') + '"></label>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveHydroRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeHydroRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="hy-hydro-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readHydroSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-hydro-sections .hy-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.hy-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.hy-section-id') || {}).value || '',
      heading: (el.querySelector('.hy-section-heading') || {}).value || '',
      note: (el.querySelector('.hy-section-note') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-hydro-rows .hy-hydro-row').forEach(el => {
    rows.push({
      id: (el.querySelector('.hy-hydro-id') || {}).value || '',
      label: (el.querySelector('.hy-hydro-label') || {}).value || '',
    });
  });
  const label = (id) => hydroEditorValue(id).trim();
  return {
    formKey: HYDRO_FORM_ID,
    title: hydroEditorValue('hy-sheet-title'),
    subtitle: hydroEditorValue('hy-sheet-sub'),
    organization: hydroEditorValue('hy-sheet-org'),
    documentTitle: hydroEditorValue('hy-sheet-doc'),
    purpose: hydroEditorValue('hy-purpose'),
    scope: hydroEditorValue('hy-scope'),
    method: hydroEditorValue('hy-method'),
    frequency: hydroEditorValue('hy-frequency'),
    labels: {
      documentTitle: label('hy-lab-doc'),
      date: label('hy-lab-date'),
      nextDue: label('hy-lab-next'),
      inspector: label('hy-lab-inspector'),
      approved: label('hy-lab-approved'),
      approvedDate: label('hy-lab-approved-date'),
      purpose: label('hy-lab-purpose'),
      scope: label('hy-lab-scope'),
      method: label('hy-lab-method'),
      procedure: label('hy-lab-procedure'),
      log: label('hy-lab-log'),
      frequency: label('hy-lab-frequency'),
      signature: label('hy-lab-signature'),
    },
    columns: {
      number: label('hy-col-number'),
      stem: label('hy-col-stem'),
      bulb: label('hy-col-bulb'),
      dia: label('hy-col-dia'),
      pf: label('hy-col-pf'),
    },
    sections: sections,
    rows: rows,
  };
}
function hydroSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-hydro-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Hydrometer sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a hydrometer is verified. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreHydroSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeHydroSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="hy-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-sheet-sub', 'Subtitle', sheet.subtitle) + hydroEditorLabel('hy-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-doc', 'Document title label', labels.documentTitle) + hydroEditorLabel('hy-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-date', 'Date', labels.date) + hydroEditorLabel('hy-lab-next', 'Next due', labels.nextDue) + hydroEditorLabel('hy-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-approved', 'Approved by', labels.approved) + hydroEditorLabel('hy-lab-approved-date', 'Date approved', labels.approvedDate) + hydroEditorLabel('hy-lab-signature', 'Signature', labels.signature) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-purpose', 'Purpose heading', labels.purpose) + hydroEditorLabel('hy-lab-scope', 'Scope heading', labels.scope) + hydroEditorLabel('hy-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('hy-purpose', 'Purpose', sheet.purpose) +
    area('hy-scope', 'Scope', sheet.scope) +
    area('hy-method', 'Verification method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-hydro-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addHydroSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Verification log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-log', 'Log heading', labels.log) + hydroEditorLabel('hy-col-number', 'Hydrometer number', cols.number) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-col-stem', 'Stem length', cols.stem) + hydroEditorLabel('hy-col-bulb', 'Bulb diameter', cols.bulb) + hydroEditorLabel('hy-col-dia', 'Stem diameter', cols.dia) + hydroEditorLabel('hy-col-pf', 'Pass / Fail', cols.pf) + '</div></div>' +
    '<div id="r18-hydro-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addHydroRow()">+ Add hydrometer</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + hydroEditorLabel('hy-lab-frequency', 'Frequency heading', labels.frequency) + '</div></div>' +
    area('hy-frequency', 'Frequency', sheet.frequency) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveHydroSheet()">Save form</button></div></div>';
}
window.r18_editHydroSheet = () => {
  const open = document.getElementById('r18-hydro-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readHydroForm()) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    hydroSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else hydroSheetReturn = null;
  const sheet = hydroSheetDefinition();
  showModal(hydroSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintHydroSheetEditor(sheet) });
};
window.r18_addHydroSection = () => {
  const draft = readHydroSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', note: '', steps: [''] });
  paintHydroSheetEditor(draft);
};
window.r18_removeHydroSection = (index) => {
  const draft = readHydroSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintHydroSheetEditor(draft);
};
window.r18_moveHydroSection = (index, dir) => {
  const draft = readHydroSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintHydroSheetEditor(draft);
};
window.r18_addHydroStep = (index) => {
  const draft = readHydroSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintHydroSheetEditor(draft);
};
window.r18_removeHydroStep = (index, stepIndex) => {
  const draft = readHydroSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintHydroSheetEditor(draft);
};
window.r18_moveHydroStep = (index, stepIndex, dir) => {
  const draft = readHydroSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintHydroSheetEditor(draft);
};
window.r18_addHydroRow = () => {
  const draft = readHydroSheetEditor();
  if (draft.rows.length >= 24) return toast('This sheet holds 24 hydrometers.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['h' + n]) n += 1;
  draft.rows.push({ id: 'h' + n, label: String(n) });
  paintHydroSheetEditor(draft);
};
window.r18_removeHydroRow = (index) => {
  const draft = readHydroSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one hydrometer.');
  draft.rows.splice(index, 1);
  paintHydroSheetEditor(draft);
};
window.r18_moveHydroRow = (index, dir) => {
  const draft = readHydroSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintHydroSheetEditor(draft);
};
window.r18_restoreHydroSheet = () => {
  const sheet = defaultHydroSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setHydroEditorValue('hy-sheet-title', sheet.title);
  setHydroEditorValue('hy-sheet-sub', sheet.subtitle);
  setHydroEditorValue('hy-sheet-org', sheet.organization);
  setHydroEditorValue('hy-sheet-doc', sheet.documentTitle);
  setHydroEditorValue('hy-purpose', sheet.purpose);
  setHydroEditorValue('hy-scope', sheet.scope);
  setHydroEditorValue('hy-method', sheet.method);
  setHydroEditorValue('hy-frequency', sheet.frequency);
  setHydroEditorValue('hy-lab-doc', labels.documentTitle);
  setHydroEditorValue('hy-lab-date', labels.date);
  setHydroEditorValue('hy-lab-next', labels.nextDue);
  setHydroEditorValue('hy-lab-inspector', labels.inspector);
  setHydroEditorValue('hy-lab-approved', labels.approved);
  setHydroEditorValue('hy-lab-approved-date', labels.approvedDate);
  setHydroEditorValue('hy-lab-signature', labels.signature);
  setHydroEditorValue('hy-lab-purpose', labels.purpose);
  setHydroEditorValue('hy-lab-scope', labels.scope);
  setHydroEditorValue('hy-lab-method', labels.method);
  setHydroEditorValue('hy-lab-procedure', labels.procedure);
  setHydroEditorValue('hy-lab-log', labels.log);
  setHydroEditorValue('hy-lab-frequency', labels.frequency);
  setHydroEditorValue('hy-col-number', cols.number);
  setHydroEditorValue('hy-col-stem', cols.stem);
  setHydroEditorValue('hy-col-bulb', cols.bulb);
  setHydroEditorValue('hy-col-dia', cols.dia);
  setHydroEditorValue('hy-col-pf', cols.pf);
  paintHydroSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeHydroSheetEditor = () => {
  const back = hydroSheetReturn;
  hydroSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveHydroSheet = async () => {
  const draft = readHydroSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
    note: String(section.note || '').trim(),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one hydrometer.');
  if (draft.rows.some(row => !String(row.label || '').trim())) return toast('Name every hydrometer line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = hydroTemplateRecord();
  const sheet = normalizeHydroSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Hydrometer verification',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!hydroTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Hydrometer form saved');
  const back = hydroSheetReturn;
  hydroSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- GLASS PLATE INSPECTION ---------- */
let glassSheetReturn = null;
function defaultGlassLabels() {
  return {
    documentTitle: 'Document title',
    date: 'Inspection date',
    nextDue: 'Next due',
    inspector: 'Inspector',
    approved: 'Approved by',
    approvedDate: 'Date approved',
    measure: 'Measure diameter (mm)',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Inspection method',
    procedure: 'Procedure',
    log: 'Glass Plate Inspection Log',
    responsibilities: 'Responsibilities',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
  };
}
function defaultGlassColumns() {
  return {
    serial: 'Serial number',
    thickness: 'Thickness (mm)',
    width: 'Width (mm)',
    avg: 'Avg',
    max: 'Max',
    visual: 'Visual P/F',
    initials: 'Initials',
    date: 'Date',
  };
}
function defaultGlassSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean off debris, dust, and residue.',
      'Make sure the plate is not damaged or distorted before you measure.',
    ] },
    { id: 'measure', heading: 'Measurement', steps: [
      'Measure thickness and width at 3 or more points each, with a calibrated micrometer or caliper.',
      'Record the average and the maximum for thickness and width, in mm.',
      'Pass rule: thickness at least 6 mm, and width at least 25 mm more than the measure diameter.',
    ] },
    { id: 'visual', heading: 'Visual inspection', steps: [
      'Look for cracks, chips, scratches, or deformation.',
      'Note anything that could throw off the calibration.',
      'Record defects in the log.',
    ] },
    { id: 'accept', heading: 'Acceptance', steps: [
      'Pass only if thickness and width meet the rule and the plate has no cracks, chips, scratches, or deformation.',
      'Reject a plate that fails and flag it for repair or replacement.',
    ] },
    { id: 'docs', heading: 'Documentation', steps: [
      'Record the results in the log.',
      'Note repairs, replacements, or deviations.',
      'Get supervisor approval.',
    ] },
  ];
}
function defaultGlassRows() {
  return [{ id: 'r1' }, { id: 'r2' }];
}
function defaultGlassSheet() {
  return {
    formKey: GLASS_FORM_ID,
    title: 'Glass Plate Inspection',
    subtitle: 'AASHTO T 19/T 19M',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual glass plate inspection for unit weight calibration',
    purpose: 'Annual check of glass plates used to calibrate aggregate unit weight (AASHTO T 19/T 19M).',
    scope: 'All glass plates in this lab for unit weight calibration, including 2.5 in (63 mm) plates and other sizes.',
    method: 'Measure thickness and width at 3 or more points each with a calibrated micrometer or caliper. Record the average and the maximum, in mm.\nLook for cracks, chips, scratches, or other damage.',
    responsibilities: 'Inspector: inspect, measure, and record.\nSupervisor: review and approve the log.',
    frequency: 'Inspect annually, or sooner if AASHTO T 19/T 19M or lab policy requires it.',
    references: 'AASHTO T 19/T 19M, Bulk Density (Unit Weight) and Voids in Aggregate.',
    notesPrompt: 'Replace or repair any plate that fails. Note plates removed from service or added below.',
    minThickness: 6,
    widthExtra: 25,
    labels: defaultGlassLabels(),
    columns: defaultGlassColumns(),
    sections: defaultGlassSections(),
    rows: defaultGlassRows(),
  };
}
function glassLimit(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
function normalizeGlassText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeGlassLabels(raw) {
  const base = defaultGlassLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeGlassColumns(raw) {
  const base = defaultGlassColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeGlassSections(raw) {
  const base = defaultGlassSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizeGlassRows(raw) {
  const base = defaultGlassRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : base;
}
function normalizeGlassSheet(raw) {
  const base = defaultGlassSheet();
  const src = raw || {};
  return {
    formKey: GLASS_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizeGlassText(src.purpose, base.purpose),
    scope: normalizeGlassText(src.scope, base.scope),
    method: normalizeGlassText(src.method, base.method),
    responsibilities: normalizeGlassText(src.responsibilities, base.responsibilities),
    frequency: normalizeGlassText(src.frequency, base.frequency),
    references: normalizeGlassText(src.references, base.references),
    notesPrompt: normalizeGlassText(src.notesPrompt, base.notesPrompt),
    minThickness: glassLimit(src.minThickness, base.minThickness),
    widthExtra: glassLimit(src.widthExtra, base.widthExtra),
    labels: normalizeGlassLabels(src.labels),
    columns: normalizeGlassColumns(src.columns),
    sections: normalizeGlassSections(src.sections),
    rows: normalizeGlassRows(src.rows),
  };
}
function glassTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === GLASS_FORM_ID;
  }) || null;
}
function glassSheetDefinition() {
  const saved = glassTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === GLASS_FORM_ID) return normalizeGlassSheet(def);
  return defaultGlassSheet();
}
function sheetForGlass(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeGlassSheet(data.sheet);
  return glassSheetDefinition();
}
function glassDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === GLASS_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankGlassRow() {
  return { serial: '', tAvg: '', tMax: '', wAvg: '', wMax: '', visual: '', initials: '', date: '' };
}
function glassDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultGlassRows()).forEach(row => { rows[row.id] = blankGlassRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    measureDiameter: '',
    notes: '',
    rows: rows,
  };
}
function glassDataFrom(raw, eq, proc, sheet) {
  const active = sheet || glassSheetDefinition();
  const base = glassDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankGlassRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function glassNumber(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
function glassRule(row, diameter, sheet) {
  const minT = glassLimit(sheet && sheet.minThickness, 6);
  const extra = glassLimit(sheet && sheet.widthExtra, 25);
  const hint = 'Rule: thickness at least ' + minT + ' mm. Width at least ' + extra + ' mm more than the measure diameter.';
  const t = glassNumber(row && row.tAvg);
  const w = glassNumber(row && row.wAvg);
  if (t == null || w == null) return { state: '', text: hint };
  const d = glassNumber(diameter);
  if (d == null) return { state: 'wait', text: 'Enter the measure diameter to check the width. Thickness must be at least ' + minT + ' mm.' };
  const needW = Math.round((d + extra) * 1000) / 1000;
  const tOk = t >= minT;
  const wOk = w >= needW;
  if (tOk && wOk) return { state: 'ok', text: 'Meets the rule. Thickness at least ' + minT + ' mm. Width at least ' + needW + ' mm.' };
  const bits = [];
  if (!tOk) bits.push('thickness ' + t + ' mm is under ' + minT + ' mm');
  if (!wOk) bits.push('width ' + w + ' mm is under ' + needW + ' mm');
  return { state: 'bad', text: 'Outside the rule: ' + bits.join('; ') + '.' };
}
function glassParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function glassBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function glassSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function glassCell(id, value, readonly, key, rowId, type) {
  if (readonly) {
    const shown = type === 'date' ? (fmtDateNum(value) || value || '') : (value || '');
    return escapeHtml(shown);
  }
  const hook = type === 'date' ? '' : ' oninput="r18_glassCheckRow(\'' + rowId + '\')"';
  return '<input class="r18-cell-input" id="' + id + '" data-glass-key="' + key + '" type="' + type + '" value="' + escapeHtml(value || '') + '" autocomplete="off"' + hook + ' />';
}
function glassPf(id, value, readonly, rowId) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-glass-key="visual" onchange="r18_glassCheckRow(\'' + rowId + '\')">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function glassTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  const span = 8;
  let body = '';
  (sheet.rows || []).forEach(def => {
    const row = (data.rows && data.rows[def.id]) || blankGlassRow();
    const id = (key) => 'gp-' + def.id + '-' + key;
    const rule = glassRule(row, data.measureDiameter, sheet);
    const tolClass = rule.state === 'ok' ? ' ok' : (rule.state === 'bad' ? ' bad' : '');
    body += '<tr data-glass-row="' + escapeHtml(def.id) + '">' +
      '<td>' + glassCell(id('serial'), row.serial, readonly, 'serial', def.id, 'text') + '</td>' +
      '<td>' + glassCell(id('tAvg'), row.tAvg, readonly, 'tAvg', def.id, 'text') + '</td>' +
      '<td>' + glassCell(id('tMax'), row.tMax, readonly, 'tMax', def.id, 'text') + '</td>' +
      '<td>' + glassCell(id('wAvg'), row.wAvg, readonly, 'wAvg', def.id, 'text') + '</td>' +
      '<td>' + glassCell(id('wMax'), row.wMax, readonly, 'wMax', def.id, 'text') + '</td>' +
      '<td>' + glassPf(id('visual'), row.visual, readonly, def.id) + '</td>' +
      '<td>' + glassCell(id('initials'), row.initials, readonly, 'initials', def.id, 'text') + '</td>' +
      '<td>' + glassCell(id('date'), row.date, readonly, 'date', def.id, 'date') + '</td></tr>' +
      '<tr><td class="r18-tol' + tolClass + '" colspan="' + span + '" id="gp-tol-' + escapeHtml(def.id) + '">' + escapeHtml(rule.text) + '</td></tr>';
  });
  const head = '<tr><th rowspan="2">' + escapeHtml(cols.serial) + '</th><th colspan="2">' + escapeHtml(cols.thickness) + '</th><th colspan="2">' + escapeHtml(cols.width) + '</th><th rowspan="2">' + escapeHtml(cols.visual) + '</th><th rowspan="2">' + escapeHtml(cols.initials) + '</th><th rowspan="2">' + escapeHtml(cols.date) + '</th></tr>' +
    '<tr><th>' + escapeHtml(cols.avg) + '</th><th>' + escapeHtml(cols.max) + '</th><th>' + escapeHtml(cols.avg) + '</th><th>' + escapeHtml(cols.max) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function glassFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForGlass(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveGlassForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const measure = readonly
    ? paperField(labels.measure, 'gp-measure', data.measureDiameter, 'text', true)
    : '<label class="r18-paper-field"><span>' + escapeHtml(labels.measure) + '</span><input class="r18-paper-input" id="gp-measure" type="text" value="' + escapeHtml(data.measureDiameter || '') + '" autocomplete="off" oninput="r18_glassCheckAll()" /></label>';
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="gp-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="gp-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveGlassRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="gp-save-complete" onclick="r18_saveGlassForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="gp-save-progress" onclick="r18_saveGlassForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="gp-save-complete" onclick="r18_saveGlassForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-glass-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Inspection Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="gp-export-pdf" onclick="r18_exportGlassPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editGlassRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editGlassSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="gp-paper">' +
    '<div class="r18-paper-title" id="gp-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'gp-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'gp-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'gp-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'gp-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'gp-approved-date', data.approvedDate, 'date', readonly) +
    measure + '</div>' +
    glassParagraph(labels.purpose, sheet.purpose) +
    glassParagraph(labels.scope, sheet.scope) +
    glassBullets(labels.method, sheet.method) +
    glassSectionsHtml(sheet) +
    glassTableHtml(sheet, data, readonly) +
    glassBullets(labels.responsibilities, sheet.responsibilities) +
    glassBullets(labels.frequency, sheet.frequency) +
    glassBullets(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-glass-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openGlassForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || glassDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeGlassSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : glassSheetDefinition()));
  const data = glassDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(glassFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-glass-form');
      if (root && document.getElementById('gp-inspector')) root._initial = JSON.stringify(readGlassForm());
    },
  });
}
function readGlassForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-glass-form [data-glass-row]').forEach(tr => {
    const id = tr.getAttribute('data-glass-row');
    const row = blankGlassRow();
    tr.querySelectorAll('[data-glass-key]').forEach(el => { row[el.getAttribute('data-glass-key')] = String(el.value || '').trim(); });
    rows[id] = row;
  });
  return {
    date: v('gp-date'),
    nextDue: v('gp-next'),
    inspector: v('gp-inspector'),
    approvedBy: v('gp-approved'),
    approvedDate: v('gp-approved-date'),
    measureDiameter: v('gp-measure'),
    notes: v('gp-notes'),
    rows: rows,
  };
}
function glassRowStarted(row) {
  return !!(row && (row.serial || row.tAvg || row.tMax || row.wAvg || row.wMax || row.visual || row.initials || row.date));
}
function glassRowComplete(row) {
  return !!(row && row.serial && row.tAvg && row.tMax && row.wAvg && row.wMax && (row.visual === 'P' || row.visual === 'F') && row.initials && row.date);
}
function glassCompleteError(data) {
  const sheet = data.sheet ? normalizeGlassSheet(data.sheet) : glassSheetDefinition();
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.date) return 'Enter the inspection date.';
  if (!data.nextDue) return 'Enter the next due date.';
  if (glassNumber(data.measureDiameter) == null) return 'Enter the measure diameter in millimeters.';
  const numberName = { tAvg: 'average thickness', tMax: 'maximum thickness', wAvg: 'average width', wMax: 'maximum width' };
  let any = false;
  const defs = sheet.rows || [];
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    const line = 'line ' + (i + 1);
    if (!glassRowStarted(row)) continue;
    if (!row.serial) return 'Enter the serial number for ' + line + '.';
    for (const key of ['tAvg', 'tMax', 'wAvg', 'wMax']) {
      if (!row[key]) return 'Enter the ' + numberName[key] + ' for ' + line + '.';
      if (glassNumber(row[key]) == null) return 'Enter a number for the ' + numberName[key] + ' on ' + line + '.';
    }
    if (row.visual !== 'P' && row.visual !== 'F') return 'Mark visual Pass or Fail for ' + line + '.';
    if (!row.initials) return 'Enter the initials for ' + line + '.';
    if (!row.date) return 'Enter the date for ' + line + '.';
    any = true;
  }
  if (!any) return 'Enter at least one plate.';
  return '';
}
function glassHasEntry(data) {
  if (data.inspector || data.measureDiameter || data.notes) return true;
  const sheet = data.sheet ? normalizeGlassSheet(data.sheet) : glassSheetDefinition();
  return (sheet.rows || []).some(def => glassRowStarted((data.rows || {})[def.id]));
}
function glassResult(data) {
  const sheet = data && data.sheet ? normalizeGlassSheet(data.sheet) : glassSheetDefinition();
  for (const def of sheet.rows || []) {
    const row = (data.rows || {})[def.id] || {};
    if (!glassRowStarted(row)) continue;
    if (row.visual === 'F') return 'fail';
    if (glassRule(row, data.measureDiameter, sheet).state === 'bad') return 'fail';
  }
  return 'pass';
}
function currentGlassDataFromStore() {
  const stored = document.getElementById('r18-glass-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentGlassData() {
  if (document.getElementById('gp-inspector')) {
    const live = readGlassForm();
    const stored = currentGlassDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentGlassDataFromStore();
}
window.r18_glassCheckRow = (rowId) => {
  const live = readGlassForm();
  const stored = currentGlassDataFromStore();
  const sheet = sheetForGlass(stored);
  const rule = glassRule((live.rows || {})[rowId] || {}, live.measureDiameter, sheet);
  const cell = document.getElementById('gp-tol-' + rowId);
  if (!cell) return;
  cell.className = 'r18-tol' + (rule.state === 'ok' ? ' ok' : (rule.state === 'bad' ? ' bad' : ''));
  cell.textContent = rule.text;
};
window.r18_glassCheckAll = () => {
  document.querySelectorAll('#r18-glass-form [data-glass-row]').forEach(tr => {
    window.r18_glassCheckRow(tr.getAttribute('data-glass-row'));
  });
};
function glassPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'Glass-Plate-Inspection-' + day + '.pdf';
}
function writeGlassPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter', orientation: 'landscape' });
  const left = 0.45;
  const width = 10.1;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 7.6, 0.42);
  const sheet = sheetForGlass(data);
  const labels = sheet.labels;
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text, bullet) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize((bullet ? '\u2022 ' : '') + pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  center(sheet.documentTitle, 11);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.date) + ': ' + pdfSafe(r18PdfDate(data.date)) + '    ' +
    pdfSafe(labels.nextDue) + ': ' + pdfSafe(r18PdfDate(data.nextDue)) + '    ' +
    pdfSafe(labels.inspector) + ': ' + pdfSafe(data.inspector), left, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.2, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.4, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.7, pos.y);
  else doc.line(left + 4.7, pos.y, left + 6.3, pos.y);
  doc.text(pdfSafe(labels.measure) + ': ' + pdfSafe(data.measureDiameter), left + 6.5, pos.y);
  pos.y += 0.2;
  block(labels.purpose, sheet.purpose, false);
  block(labels.scope, sheet.scope, false);
  block(labels.method, sheet.method, true);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.16;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.18);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.text((index + 1) + '. ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.14;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.2);
      pos.y = ensure(lines.length * 0.13 + 0.02);
      doc.text(lines, left + 0.16, pos.y);
      pos.y += lines.length * 0.13 + 0.02;
    });
  });
  pos.y += 0.06;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.columns.serial, sheet.columns.avg + ' ' + sheet.columns.thickness, sheet.columns.max + ' ' + sheet.columns.thickness, sheet.columns.avg + ' ' + sheet.columns.width, sheet.columns.max + ' ' + sheet.columns.width, sheet.columns.visual, sheet.columns.initials, sheet.columns.date];
  const cols = [1.35, 1.25, 1.35, 1.2, 1.3, 1.15, 1.05, 1.45];
  const blank = () => ['', '', '', '', '', '', '', ''];
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return [
      row.serial || '',
      row.tAvg || '',
      row.tMax || '',
      row.wAvg || '',
      row.wMax || '',
      row.visual || '',
      row.initials || '',
      row.date ? r18PdfDate(row.date) : '',
    ];
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 7, rowSize: 8, headerH: 0.42, rowH: 0.24 });
  pos.y += 0.06;
  (sheet.rows || []).forEach(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    const rule = glassRule(row, data.measureDiameter, sheet);
    const lines = doc.splitTextToSize(pdfSafe(rule.text), width - 0.1);
    pos.y = ensure(lines.length * 0.13 + 0.04);
    doc.setFont('times', 'italic');
    doc.setFontSize(8);
    r18PdfResetStroke(doc);
    doc.text(lines, left, pos.y + 0.12);
    pos.y += lines.length * 0.13 + 0.04;
  });
  pos.y += 0.06;
  block(labels.responsibilities, sheet.responsibilities, true);
  block(labels.frequency, sheet.frequency, true);
  block(labels.references, sheet.references, true);
  block(labels.notes, sheet.notesPrompt, false);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  return doc;
}
window.r18_leaveGlassForm = (equipmentId, back) => {
  const root = document.getElementById('r18-glass-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readGlassForm()) !== root._initial;
  if (dirty && !confirm('Leave this inspection without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveGlassForm = async (mode) => {
  const root = document.getElementById('r18-glass-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readGlassForm();
  data.sheet = sheetForGlass(currentGlassDataFromStore());
  if (mode === 'complete') {
    const err = glassCompleteError(data);
    if (err) return toast(err);
  } else if (!glassHasEntry(data)) {
    return toast('Enter the inspector or a measurement before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? glassResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: GLASS_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'glass-plate' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'gp-save-complete' : 'gp-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this inspection.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readGlassForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? (result === 'fail' ? 'Saved in the lab database as a fail. Replace or repair the plates that failed.' : 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt)))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editGlassRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openGlassForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveGlassRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('gp-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this inspection.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this inspection.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportGlassPdf = async () => {
  const data = currentGlassData();
  if (!data) return;
  const btn = document.getElementById('gp-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeGlassPdf(data).save(glassPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function glassFormLibraryCard() {
  const saved = glassTemplateRecord();
  const sheet = glassSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Glass plate inspection</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' lines \u00b7 thickness \u2265 ' + sheet.minThickness + ' mm' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A glass plate opens this sheet. Edit the whole form when the paper changes. A signed inspection stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editGlassSheet()">Edit form</button></div></div>';
}
function glassEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setGlassEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function glassEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintGlassSheetEditor(sheet) {
  const sections = document.getElementById('r18-glass-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full gp-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGlassStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field gp-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full gp-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGlassSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGlassStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="gp-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-glass-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field gp-plate-row"><div class="r18-fb-top"><div class="grow text-sm ink">Plate line ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveGlassRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeGlassRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="gp-plate-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readGlassSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-glass-sections .gp-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.gp-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.gp-section-id') || {}).value || '',
      heading: (el.querySelector('.gp-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-glass-rows .gp-plate-row').forEach(el => {
    rows.push({ id: (el.querySelector('.gp-plate-id') || {}).value || '' });
  });
  const label = (id) => glassEditorValue(id).trim();
  return {
    formKey: GLASS_FORM_ID,
    title: glassEditorValue('gp-sheet-title'),
    subtitle: glassEditorValue('gp-sheet-sub'),
    organization: glassEditorValue('gp-sheet-org'),
    documentTitle: glassEditorValue('gp-sheet-doc'),
    purpose: glassEditorValue('gp-purpose'),
    scope: glassEditorValue('gp-scope'),
    method: glassEditorValue('gp-method'),
    responsibilities: glassEditorValue('gp-responsibilities'),
    frequency: glassEditorValue('gp-frequency'),
    references: glassEditorValue('gp-references'),
    notesPrompt: glassEditorValue('gp-notes-prompt'),
    minThickness: glassEditorValue('gp-min-thickness'),
    widthExtra: glassEditorValue('gp-width-extra'),
    labels: {
      documentTitle: label('gp-lab-doc'),
      date: label('gp-lab-date'),
      nextDue: label('gp-lab-next'),
      inspector: label('gp-lab-inspector'),
      approved: label('gp-lab-approved'),
      approvedDate: label('gp-lab-approved-date'),
      measure: label('gp-lab-measure'),
      purpose: label('gp-lab-purpose'),
      scope: label('gp-lab-scope'),
      method: label('gp-lab-method'),
      procedure: label('gp-lab-procedure'),
      log: label('gp-lab-log'),
      responsibilities: label('gp-lab-responsibilities'),
      frequency: label('gp-lab-frequency'),
      references: label('gp-lab-references'),
      notes: label('gp-lab-notes'),
    },
    columns: {
      serial: label('gp-col-serial'),
      thickness: label('gp-col-thickness'),
      width: label('gp-col-width'),
      avg: label('gp-col-avg'),
      max: label('gp-col-max'),
      visual: label('gp-col-visual'),
      initials: label('gp-col-initials'),
      date: label('gp-col-date'),
    },
    sections: sections,
    rows: rows,
  };
}
function glassSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-glass-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Glass plate sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a glass plate is inspected. A signed inspection stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreGlassSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeGlassSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="gp-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-sheet-sub', 'Subtitle', sheet.subtitle) + glassEditorLabel('gp-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-doc', 'Document title label', labels.documentTitle) + glassEditorLabel('gp-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-date', 'Inspection date', labels.date) + glassEditorLabel('gp-lab-next', 'Next due', labels.nextDue) + glassEditorLabel('gp-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-approved', 'Approved by', labels.approved) + glassEditorLabel('gp-lab-approved-date', 'Date approved', labels.approvedDate) + glassEditorLabel('gp-lab-measure', 'Measure diameter', labels.measure) + '</div></div>' +
    '<div class="r18-fb-field"><div class="text-xs ink-2 mb-2">Pass/fail rule checked on every line. Thickness must be at least this many millimeters. Width must be at least this many millimeters more than the measure diameter.</div><div class="r18-fb-top">' +
    glassEditorLabel('gp-min-thickness', 'Minimum thickness (mm)', sheet.minThickness) + glassEditorLabel('gp-width-extra', 'Width over the measure (mm)', sheet.widthExtra) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-purpose', 'Purpose heading', labels.purpose) + glassEditorLabel('gp-lab-scope', 'Scope heading', labels.scope) + glassEditorLabel('gp-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('gp-purpose', 'Purpose', sheet.purpose) +
    area('gp-scope', 'Scope', sheet.scope) +
    area('gp-method', 'Inspection method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-glass-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGlassSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Inspection log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-log', 'Log heading', labels.log) + glassEditorLabel('gp-col-serial', 'Serial number', cols.serial) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-col-thickness', 'Thickness group', cols.thickness) + glassEditorLabel('gp-col-width', 'Width group', cols.width) + glassEditorLabel('gp-col-avg', 'Average', cols.avg) + glassEditorLabel('gp-col-max', 'Maximum', cols.max) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-col-visual', 'Visual pass/fail', cols.visual) + glassEditorLabel('gp-col-initials', 'Initials', cols.initials) + glassEditorLabel('gp-col-date', 'Date', cols.date) + '</div></div>' +
    '<div id="r18-glass-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addGlassRow()">+ Add plate line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + glassEditorLabel('gp-lab-responsibilities', 'Responsibilities heading', labels.responsibilities) + glassEditorLabel('gp-lab-frequency', 'Frequency heading', labels.frequency) + glassEditorLabel('gp-lab-references', 'References heading', labels.references) + glassEditorLabel('gp-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('gp-responsibilities', 'Responsibilities, one line per bullet', sheet.responsibilities) +
    area('gp-frequency', 'Frequency', sheet.frequency) +
    area('gp-references', 'References', sheet.references) +
    area('gp-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveGlassSheet()">Save form</button></div></div>';
}
window.r18_editGlassSheet = () => {
  const open = document.getElementById('r18-glass-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readGlassForm()) !== open._initial;
    if (dirty && !confirm('Leave this inspection and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    glassSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else glassSheetReturn = null;
  const sheet = glassSheetDefinition();
  showModal(glassSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintGlassSheetEditor(sheet) });
};
window.r18_addGlassSection = () => {
  const draft = readGlassSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintGlassSheetEditor(draft);
};
window.r18_removeGlassSection = (index) => {
  const draft = readGlassSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintGlassSheetEditor(draft);
};
window.r18_moveGlassSection = (index, dir) => {
  const draft = readGlassSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintGlassSheetEditor(draft);
};
window.r18_addGlassStep = (index) => {
  const draft = readGlassSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintGlassSheetEditor(draft);
};
window.r18_removeGlassStep = (index, stepIndex) => {
  const draft = readGlassSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintGlassSheetEditor(draft);
};
window.r18_moveGlassStep = (index, stepIndex, dir) => {
  const draft = readGlassSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintGlassSheetEditor(draft);
};
window.r18_addGlassRow = () => {
  const draft = readGlassSheetEditor();
  if (draft.rows.length >= 24) return toast('This sheet holds 24 plate lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n });
  paintGlassSheetEditor(draft);
};
window.r18_removeGlassRow = (index) => {
  const draft = readGlassSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one plate line.');
  draft.rows.splice(index, 1);
  paintGlassSheetEditor(draft);
};
window.r18_moveGlassRow = (index, dir) => {
  const draft = readGlassSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintGlassSheetEditor(draft);
};
window.r18_restoreGlassSheet = () => {
  const sheet = defaultGlassSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setGlassEditorValue('gp-sheet-title', sheet.title);
  setGlassEditorValue('gp-sheet-sub', sheet.subtitle);
  setGlassEditorValue('gp-sheet-org', sheet.organization);
  setGlassEditorValue('gp-sheet-doc', sheet.documentTitle);
  setGlassEditorValue('gp-purpose', sheet.purpose);
  setGlassEditorValue('gp-scope', sheet.scope);
  setGlassEditorValue('gp-method', sheet.method);
  setGlassEditorValue('gp-responsibilities', sheet.responsibilities);
  setGlassEditorValue('gp-frequency', sheet.frequency);
  setGlassEditorValue('gp-references', sheet.references);
  setGlassEditorValue('gp-notes-prompt', sheet.notesPrompt);
  setGlassEditorValue('gp-min-thickness', sheet.minThickness);
  setGlassEditorValue('gp-width-extra', sheet.widthExtra);
  setGlassEditorValue('gp-lab-doc', labels.documentTitle);
  setGlassEditorValue('gp-lab-date', labels.date);
  setGlassEditorValue('gp-lab-next', labels.nextDue);
  setGlassEditorValue('gp-lab-inspector', labels.inspector);
  setGlassEditorValue('gp-lab-approved', labels.approved);
  setGlassEditorValue('gp-lab-approved-date', labels.approvedDate);
  setGlassEditorValue('gp-lab-measure', labels.measure);
  setGlassEditorValue('gp-lab-purpose', labels.purpose);
  setGlassEditorValue('gp-lab-scope', labels.scope);
  setGlassEditorValue('gp-lab-method', labels.method);
  setGlassEditorValue('gp-lab-procedure', labels.procedure);
  setGlassEditorValue('gp-lab-log', labels.log);
  setGlassEditorValue('gp-lab-responsibilities', labels.responsibilities);
  setGlassEditorValue('gp-lab-frequency', labels.frequency);
  setGlassEditorValue('gp-lab-references', labels.references);
  setGlassEditorValue('gp-lab-notes', labels.notes);
  setGlassEditorValue('gp-col-serial', cols.serial);
  setGlassEditorValue('gp-col-thickness', cols.thickness);
  setGlassEditorValue('gp-col-width', cols.width);
  setGlassEditorValue('gp-col-avg', cols.avg);
  setGlassEditorValue('gp-col-max', cols.max);
  setGlassEditorValue('gp-col-visual', cols.visual);
  setGlassEditorValue('gp-col-initials', cols.initials);
  setGlassEditorValue('gp-col-date', cols.date);
  paintGlassSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeGlassSheetEditor = () => {
  const back = glassSheetReturn;
  glassSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveGlassSheet = async () => {
  const draft = readGlassSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one plate line.');
  if (glassNumber(draft.minThickness) == null || Number(draft.minThickness) <= 0) return toast('Enter the minimum thickness.');
  if (glassNumber(draft.widthExtra) == null) return toast('Enter how much wider the plate must be than the measure.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = glassTemplateRecord();
  const sheet = normalizeGlassSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Glass plate inspection',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!glassTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Glass plate form saved');
  const back = glassSheetReturn;
  glassSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- AGGREGATE PYCNOMETER CALIBRATION ---------- */
let pycSheetReturn = null;
function defaultPycLabels() {
  return {
    documentTitle: 'Document title',
    date: 'Calibration date',
    nextDue: 'Next due',
    inspector: 'Inspector',
    approved: 'Approved by',
    approvedDate: 'Date approved',
    thermometer: 'Thermometer',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Calibration method',
    procedure: 'Procedure',
    log: 'Pycnometer calibration log',
    responsibilities: 'Responsibilities',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
  };
}
function defaultPycColumns() {
  return {
    number: 'Pycnometer #',
    empty: 'Empty weight (A, g)',
    filled: 'Water-filled weight (B, g)',
    capacity: 'Water capacity (B \u2212 A, g)',
    temp: 'Water temperature (\u00b0C)',
    t20: '20\u00b0',
    t21: '21\u00b0',
    t22: '22\u00b0',
    t23: '23\u00b0',
    accept: 'Accept',
  };
}
function defaultPycSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean off debris, dust, and residue.',
      'Dry the pycnometer and its lid. Make sure they are not damaged or distorted.',
    ] },
    { id: 'steps', heading: 'Calibration', steps: [
      'Weigh the empty, dry pycnometer with its lid on a calibrated balance. Record weight A, in grams.',
      'Fill it with room-temperature distilled water. Do not trap air. Let the water settle at the stated temperature (for example 23\u00b0C).',
      'Weigh the pycnometer full of water, with the lid. Record weight B, in grams.',
      'Record the water temperature in the matching column (20, 21, 22, or 23\u00b0C) so density can be corrected (AASHTO T 84).',
      'Water capacity (g) = B \u2212 A.',
      'Check the seal. There should be no leaks or air bubbles while filling and weighing.',
    ] },
    { id: 'accept', heading: 'Acceptance', steps: [
      'Pass only if the water capacity is within the manufacturer tolerance or AASHTO T 84, and there are no leaks, air bubbles, or visible damage.',
      'Reject a pycnometer that fails and flag it for repair or replacement.',
    ] },
    { id: 'docs', heading: 'Documentation', steps: [
      'Record the results in the log.',
      'Note repairs, replacements, or deviations.',
      'Get supervisor approval.',
    ] },
  ];
}
function defaultPycRows() {
  return [{ id: 'r1' }, { id: 'r2' }];
}
function defaultPycSheet() {
  return {
    formKey: PYC_FORM_ID,
    title: 'Pycnometer Calibration',
    subtitle: 'AASHTO T 84',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual aggregate pycnometer calibration',
    purpose: 'Annual calibration of aggregate pycnometers used for specific gravity and absorption of fine or coarse aggregate (AASHTO T 84).',
    scope: 'All aggregate pycnometers in this lab for specific gravity and absorption, including fine aggregate.',
    method: 'Weigh the pycnometer empty and filled with water on a calibrated balance.\nTake the readings at room temperature (20\u201325\u00b0C) and record the water temperature.\nCheck the capacity and the seal with distilled water.',
    responsibilities: 'Calibrator: calibrate, measure, and record.\nSupervisor: review and approve the log.',
    frequency: 'Calibrate annually, or sooner if AASHTO T 84 or lab policy requires it.',
    references: 'AASHTO T 84, Specific Gravity and Absorption of Fine Aggregate.',
    notesPrompt: 'Replace or repair any pycnometer that fails. Note pycnometers removed from service or added below. Use distilled water at 20\u201325\u00b0C and correct the density for the water temperature (AASHTO T 84).',
    labels: defaultPycLabels(),
    columns: defaultPycColumns(),
    sections: defaultPycSections(),
    rows: defaultPycRows(),
  };
}
function normalizePycText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizePycLabels(raw) {
  const base = defaultPycLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizePycColumns(raw) {
  const base = defaultPycColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizePycSections(raw) {
  const base = defaultPycSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizePycRows(raw) {
  const base = defaultPycRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : base;
}
function normalizePycSheet(raw) {
  const base = defaultPycSheet();
  const src = raw || {};
  return {
    formKey: PYC_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizePycText(src.purpose, base.purpose),
    scope: normalizePycText(src.scope, base.scope),
    method: normalizePycText(src.method, base.method),
    responsibilities: normalizePycText(src.responsibilities, base.responsibilities),
    frequency: normalizePycText(src.frequency, base.frequency),
    references: normalizePycText(src.references, base.references),
    notesPrompt: normalizePycText(src.notesPrompt, base.notesPrompt),
    labels: normalizePycLabels(src.labels),
    columns: normalizePycColumns(src.columns),
    sections: normalizePycSections(src.sections),
    rows: normalizePycRows(src.rows),
  };
}
function pycTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === PYC_FORM_ID;
  }) || null;
}
function pycSheetDefinition() {
  const saved = pycTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === PYC_FORM_ID) return normalizePycSheet(def);
  return defaultPycSheet();
}
function sheetForPyc(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizePycSheet(data.sheet);
  return pycSheetDefinition();
}
function pycDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === PYC_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankPycRow() {
  return { number: '', empty: '', filled: '', capacity: '', t20: '', t21: '', t22: '', t23: '', accept: '' };
}
function pycDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultPycRows()).forEach(row => { rows[row.id] = blankPycRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    thermometer: '',
    notes: '',
    rows: rows,
  };
}
function pycDataFrom(raw, eq, proc, sheet) {
  const active = sheet || pycSheetDefinition();
  const base = pycDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankPycRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function pycNumber(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
function pycCapacity(row) {
  const a = pycNumber(row && row.empty);
  const b = pycNumber(row && row.filled);
  if (a == null || b == null) return '';
  const n = Math.round((b - a) * 1000) / 1000;
  return String(n);
}
function pycTempKeys() {
  return ['t20', 't21', 't22', 't23'];
}
function pycParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function pycBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function pycSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function pycCell(id, value, readonly, key, type) {
  if (readonly) {
    const shown = type === 'date' ? (fmtDateNum(value) || value || '') : (value || '');
    return escapeHtml(shown);
  }
  const hook = ' oninput="r18_pycCheckRow(this)"';
  return '<input class="r18-cell-input" id="' + id + '" data-pyc-key="' + key + '" type="' + type + '" value="' + escapeHtml(value || '') + '" autocomplete="off"' + hook + ' />';
}
function pycAccept(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-pyc-key="accept" onchange="r18_pycCheckRow(this)">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function pycTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  let body = '';
  (sheet.rows || []).forEach(def => {
    const row = (data.rows && data.rows[def.id]) || blankPycRow();
    const id = (key) => 'py-' + def.id + '-' + key;
    const cap = pycCapacity(row) || row.capacity || '';
    const capCell = readonly
      ? escapeHtml(cap)
      : '<span id="py-cap-' + escapeHtml(def.id) + '">' + escapeHtml(cap) + '</span>';
    body += '<tr data-pyc-row="' + escapeHtml(def.id) + '">' +
      '<td>' + pycCell(id('number'), row.number, readonly, 'number', 'text') + '</td>' +
      '<td>' + pycCell(id('empty'), row.empty, readonly, 'empty', 'text') + '</td>' +
      '<td>' + pycCell(id('filled'), row.filled, readonly, 'filled', 'text') + '</td>' +
      '<td>' + capCell + '</td>' +
      '<td>' + pycCell(id('t20'), row.t20, readonly, 't20', 'text') + '</td>' +
      '<td>' + pycCell(id('t21'), row.t21, readonly, 't21', 'text') + '</td>' +
      '<td>' + pycCell(id('t22'), row.t22, readonly, 't22', 'text') + '</td>' +
      '<td>' + pycCell(id('t23'), row.t23, readonly, 't23', 'text') + '</td>' +
      '<td>' + pycAccept(id('accept'), row.accept, readonly) + '</td></tr>';
  });
  const head = '<tr><th rowspan="2">' + escapeHtml(cols.number) + '</th><th rowspan="2">' + escapeHtml(cols.empty) + '</th><th rowspan="2">' + escapeHtml(cols.filled) + '</th><th rowspan="2">' + escapeHtml(cols.capacity) + '</th><th colspan="4">' + escapeHtml(cols.temp) + '</th><th rowspan="2">' + escapeHtml(cols.accept) + '</th></tr>' +
    '<tr><th>' + escapeHtml(cols.t20) + '</th><th>' + escapeHtml(cols.t21) + '</th><th>' + escapeHtml(cols.t22) + '</th><th>' + escapeHtml(cols.t23) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div><div class="text-xs ink-3 mb-2">Water capacity (g) = B \u2212 A. Mark Accept when the capacity is within the manufacturer tolerance or AASHTO T 84 and the pycnometer has no leaks, air bubbles, or damage.</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function pycFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForPyc(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leavePycForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="py-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="py-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approvePycRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="py-save-complete" onclick="r18_savePycForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="py-save-progress" onclick="r18_savePycForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="py-save-complete" onclick="r18_savePycForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-pyc-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Calibration Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="py-export-pdf" onclick="r18_exportPycPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editPycRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editPycSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="py-paper">' +
    '<div class="r18-paper-title" id="py-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'py-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'py-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'py-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'py-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'py-approved-date', data.approvedDate, 'date', readonly) +
    paperField(labels.thermometer, 'py-thermometer', data.thermometer, 'text', readonly) + '</div>' +
    pycParagraph(labels.purpose, sheet.purpose) +
    pycParagraph(labels.scope, sheet.scope) +
    pycBullets(labels.method, sheet.method) +
    pycSectionsHtml(sheet) +
    pycTableHtml(sheet, data, readonly) +
    pycBullets(labels.responsibilities, sheet.responsibilities) +
    pycBullets(labels.frequency, sheet.frequency) +
    pycBullets(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-pyc-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openPycForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || pycDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizePycSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : pycSheetDefinition()));
  const data = pycDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(pycFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-pyc-form');
      if (root && document.getElementById('py-inspector')) root._initial = JSON.stringify(readPycForm());
    },
  });
}
function readPycForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-pyc-form [data-pyc-row]').forEach(tr => {
    const id = tr.getAttribute('data-pyc-row');
    const row = blankPycRow();
    tr.querySelectorAll('[data-pyc-key]').forEach(el => { row[el.getAttribute('data-pyc-key')] = String(el.value || '').trim(); });
    row.capacity = pycCapacity(row);
    rows[id] = row;
  });
  return {
    date: v('py-date'),
    nextDue: v('py-next'),
    inspector: v('py-inspector'),
    approvedBy: v('py-approved'),
    approvedDate: v('py-approved-date'),
    thermometer: v('py-thermometer'),
    notes: v('py-notes'),
    rows: rows,
  };
}
function pycRowStarted(row) {
  return !!(row && (row.number || row.empty || row.filled || row.t20 || row.t21 || row.t22 || row.t23 || row.accept));
}
function pycRowTemps(row) {
  return pycTempKeys().filter(key => row && String(row[key] || '').trim());
}
function pycCompleteError(data) {
  const sheet = data.sheet ? normalizePycSheet(data.sheet) : pycSheetDefinition();
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.date) return 'Enter the calibration date.';
  if (!data.nextDue) return 'Enter the next due date.';
  if (!String(data.thermometer || '').trim()) return 'Enter the thermometer used.';
  let any = false;
  const defs = sheet.rows || [];
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    const line = 'line ' + (i + 1);
    if (!pycRowStarted(row)) continue;
    if (!row.number) return 'Enter the pycnometer number for ' + line + '.';
    if (!row.empty) return 'Enter empty weight A for ' + line + '.';
    if (pycNumber(row.empty) == null) return 'Enter a number for empty weight A on ' + line + '.';
    if (!row.filled) return 'Enter water-filled weight B for ' + line + '.';
    if (pycNumber(row.filled) == null) return 'Enter a number for water-filled weight B on ' + line + '.';
    if (!pycRowTemps(row).length) return 'Record the water temperature in the 20, 21, 22, or 23 degree column for ' + line + '.';
    if (row.accept !== 'P' && row.accept !== 'F') return 'Mark Accept Pass or Fail for ' + line + '.';
    any = true;
  }
  if (!any) return 'Enter at least one pycnometer.';
  return '';
}
function pycHasEntry(data) {
  if (data.inspector || data.thermometer || data.notes) return true;
  const sheet = data.sheet ? normalizePycSheet(data.sheet) : pycSheetDefinition();
  return (sheet.rows || []).some(def => pycRowStarted((data.rows || {})[def.id]));
}
function pycResult(data) {
  const sheet = data && data.sheet ? normalizePycSheet(data.sheet) : pycSheetDefinition();
  for (const def of sheet.rows || []) {
    const row = (data.rows || {})[def.id] || {};
    if (!pycRowStarted(row)) continue;
    if (row.accept === 'F') return 'fail';
  }
  return 'pass';
}
function currentPycDataFromStore() {
  const stored = document.getElementById('r18-pyc-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentPycData() {
  if (document.getElementById('py-inspector')) {
    const live = readPycForm();
    const stored = currentPycDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentPycDataFromStore();
}
window.r18_pycCheckRow = (el) => {
  const tr = el && el.closest ? el.closest('[data-pyc-row]') : null;
  if (!tr) return;
  const id = tr.getAttribute('data-pyc-row');
  const row = blankPycRow();
  tr.querySelectorAll('[data-pyc-key]').forEach(input => { row[input.getAttribute('data-pyc-key')] = String(input.value || '').trim(); });
  const cell = document.getElementById('py-cap-' + id);
  if (cell) cell.textContent = pycCapacity(row);
};
function pycPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'Pycnometer-Calibration-' + day + '.pdf';
}
function writePycPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter', orientation: 'landscape' });
  const left = 0.4;
  const width = 10.2;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 7.6, 0.42);
  const sheet = sheetForPyc(data);
  const labels = sheet.labels;
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text, bullet) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize((bullet ? '\u2022 ' : '') + pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  center(sheet.documentTitle, 11);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.date) + ': ' + pdfSafe(r18PdfDate(data.date)) + '    ' + pdfSafe(labels.nextDue) + ': ' + pdfSafe(r18PdfDate(data.nextDue)) + '    ' + pdfSafe(labels.inspector) + ': ' + pdfSafe(data.inspector), left, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.2, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.4, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.7, pos.y);
  else doc.line(left + 4.7, pos.y, left + 6.3, pos.y);
  doc.text(pdfSafe(labels.thermometer) + ': ' + pdfSafe(data.thermometer), left + 6.5, pos.y);
  pos.y += 0.2;
  block(labels.purpose, sheet.purpose, false);
  block(labels.scope, sheet.scope, false);
  block(labels.method, sheet.method, true);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.16;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.18);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    doc.text((index + 1) + '. ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.14;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.2);
      pos.y = ensure(lines.length * 0.13 + 0.02);
      doc.text(lines, left + 0.16, pos.y);
      pos.y += lines.length * 0.13 + 0.02;
    });
  });
  pos.y += 0.06;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.columns.number, 'A (g)', 'B (g)', 'B \u2212 A', sheet.columns.t20, sheet.columns.t21, sheet.columns.t22, sheet.columns.t23, sheet.columns.accept];
  const cols = [1.35, 1.05, 1.05, 1.05, 0.85, 0.85, 0.85, 0.85, 0.9];
  const blank = () => ['', '', '', '', '', '', '', '', ''];
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return [
      row.number || '',
      row.empty || '',
      row.filled || '',
      pycCapacity(row) || row.capacity || '',
      row.t20 || '',
      row.t21 || '',
      row.t22 || '',
      row.t23 || '',
      row.accept || '',
    ];
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 8, headerH: 0.32, rowH: 0.24 });
  pos.y += R18_PDF_GAP;
  block(labels.responsibilities, sheet.responsibilities, true);
  block(labels.frequency, sheet.frequency, true);
  block(labels.references, sheet.references, true);
  block(labels.notes, sheet.notesPrompt, false);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  return doc;
}
window.r18_leavePycForm = (equipmentId, back) => {
  const root = document.getElementById('r18-pyc-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readPycForm()) !== root._initial;
  if (dirty && !confirm('Leave this calibration without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_savePycForm = async (mode) => {
  const root = document.getElementById('r18-pyc-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readPycForm();
  data.sheet = sheetForPyc(currentPycDataFromStore());
  if (mode === 'complete') {
    const err = pycCompleteError(data);
    if (err) return toast(err);
  } else if (!pycHasEntry(data)) {
    return toast('Enter the inspector or a weight before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? pycResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: PYC_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'pycnometer' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'py-save-complete' : 'py-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readPycForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? (result === 'fail' ? 'Saved in the lab database as a fail. Replace or repair the pycnometers that failed.' : 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt)))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editPycRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openPycForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approvePycRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('py-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this calibration.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportPycPdf = async () => {
  const data = currentPycData();
  if (!data) return;
  const btn = document.getElementById('py-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writePycPdf(data).save(pycPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function pycFormLibraryCard() {
  const saved = pycTemplateRecord();
  const sheet = pycSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Pycnometer calibration</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' lines' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A pycnometer opens this sheet. Edit the whole form when the paper changes. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editPycSheet()">Edit form</button></div></div>';
}
function pycEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setPycEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function pycEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintPycSheetEditor(sheet) {
  const sections = document.getElementById('r18-pyc-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full py-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removePycStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field py-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full py-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removePycSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addPycStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="py-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-pyc-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field py-line"><div class="r18-fb-top"><div class="grow text-sm ink">Pycnometer line ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_movePycRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removePycRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="py-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readPycSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-pyc-sections .py-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.py-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.py-section-id') || {}).value || '',
      heading: (el.querySelector('.py-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-pyc-rows .py-line').forEach(el => {
    rows.push({ id: (el.querySelector('.py-line-id') || {}).value || '' });
  });
  const label = (id) => pycEditorValue(id).trim();
  return {
    formKey: PYC_FORM_ID,
    title: pycEditorValue('py-sheet-title'),
    subtitle: pycEditorValue('py-sheet-sub'),
    organization: pycEditorValue('py-sheet-org'),
    documentTitle: pycEditorValue('py-sheet-doc'),
    purpose: pycEditorValue('py-purpose'),
    scope: pycEditorValue('py-scope'),
    method: pycEditorValue('py-method'),
    responsibilities: pycEditorValue('py-responsibilities'),
    frequency: pycEditorValue('py-frequency'),
    references: pycEditorValue('py-references'),
    notesPrompt: pycEditorValue('py-notes-prompt'),
    labels: {
      documentTitle: label('py-lab-doc'),
      date: label('py-lab-date'),
      nextDue: label('py-lab-next'),
      inspector: label('py-lab-inspector'),
      approved: label('py-lab-approved'),
      approvedDate: label('py-lab-approved-date'),
      thermometer: label('py-lab-thermometer'),
      purpose: label('py-lab-purpose'),
      scope: label('py-lab-scope'),
      method: label('py-lab-method'),
      procedure: label('py-lab-procedure'),
      log: label('py-lab-log'),
      responsibilities: label('py-lab-responsibilities'),
      frequency: label('py-lab-frequency'),
      references: label('py-lab-references'),
      notes: label('py-lab-notes'),
    },
    columns: {
      number: label('py-col-number'),
      empty: label('py-col-empty'),
      filled: label('py-col-filled'),
      capacity: label('py-col-capacity'),
      temp: label('py-col-temp'),
      t20: label('py-col-t20'),
      t21: label('py-col-t21'),
      t22: label('py-col-t22'),
      t23: label('py-col-t23'),
      accept: label('py-col-accept'),
    },
    sections: sections,
    rows: rows,
  };
}
function pycSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-pyc-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Pycnometer sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a pycnometer is calibrated. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restorePycSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closePycSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="py-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-sheet-sub', 'Subtitle', sheet.subtitle) + pycEditorLabel('py-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-doc', 'Document title label', labels.documentTitle) + pycEditorLabel('py-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-date', 'Calibration date', labels.date) + pycEditorLabel('py-lab-next', 'Next due', labels.nextDue) + pycEditorLabel('py-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-approved', 'Approved by', labels.approved) + pycEditorLabel('py-lab-approved-date', 'Date approved', labels.approvedDate) + pycEditorLabel('py-lab-thermometer', 'Thermometer', labels.thermometer) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-purpose', 'Purpose heading', labels.purpose) + pycEditorLabel('py-lab-scope', 'Scope heading', labels.scope) + pycEditorLabel('py-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('py-purpose', 'Purpose', sheet.purpose) +
    area('py-scope', 'Scope', sheet.scope) +
    area('py-method', 'Calibration method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-pyc-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addPycSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Calibration log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-log', 'Log heading', labels.log) + pycEditorLabel('py-col-number', 'Pycnometer number', cols.number) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-col-empty', 'Empty weight A', cols.empty) + pycEditorLabel('py-col-filled', 'Water-filled weight B', cols.filled) + pycEditorLabel('py-col-capacity', 'Water capacity', cols.capacity) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-col-temp', 'Temperature group', cols.temp) + pycEditorLabel('py-col-t20', '20 degree column', cols.t20) + pycEditorLabel('py-col-t21', '21 degree column', cols.t21) + pycEditorLabel('py-col-t22', '22 degree column', cols.t22) + pycEditorLabel('py-col-t23', '23 degree column', cols.t23) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-col-accept', 'Accept', cols.accept) + '</div></div>' +
    '<div id="r18-pyc-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addPycRow()">+ Add pycnometer line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + pycEditorLabel('py-lab-responsibilities', 'Responsibilities heading', labels.responsibilities) + pycEditorLabel('py-lab-frequency', 'Frequency heading', labels.frequency) + pycEditorLabel('py-lab-references', 'References heading', labels.references) + pycEditorLabel('py-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('py-responsibilities', 'Responsibilities, one line per bullet', sheet.responsibilities) +
    area('py-frequency', 'Frequency', sheet.frequency) +
    area('py-references', 'References', sheet.references) +
    area('py-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_savePycSheet()">Save form</button></div></div>';
}
window.r18_editPycSheet = () => {
  const open = document.getElementById('r18-pyc-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readPycForm()) !== open._initial;
    if (dirty && !confirm('Leave this calibration and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    pycSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else pycSheetReturn = null;
  const sheet = pycSheetDefinition();
  showModal(pycSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintPycSheetEditor(sheet) });
};
window.r18_addPycSection = () => {
  const draft = readPycSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintPycSheetEditor(draft);
};
window.r18_removePycSection = (index) => {
  const draft = readPycSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintPycSheetEditor(draft);
};
window.r18_movePycSection = (index, dir) => {
  const draft = readPycSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintPycSheetEditor(draft);
};
window.r18_addPycStep = (index) => {
  const draft = readPycSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintPycSheetEditor(draft);
};
window.r18_removePycStep = (index, stepIndex) => {
  const draft = readPycSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintPycSheetEditor(draft);
};
window.r18_movePycStep = (index, stepIndex, dir) => {
  const draft = readPycSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintPycSheetEditor(draft);
};
window.r18_addPycRow = () => {
  const draft = readPycSheetEditor();
  if (draft.rows.length >= 24) return toast('This sheet holds 24 pycnometer lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n });
  paintPycSheetEditor(draft);
};
window.r18_removePycRow = (index) => {
  const draft = readPycSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one pycnometer line.');
  draft.rows.splice(index, 1);
  paintPycSheetEditor(draft);
};
window.r18_movePycRow = (index, dir) => {
  const draft = readPycSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintPycSheetEditor(draft);
};
window.r18_restorePycSheet = () => {
  const sheet = defaultPycSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setPycEditorValue('py-sheet-title', sheet.title);
  setPycEditorValue('py-sheet-sub', sheet.subtitle);
  setPycEditorValue('py-sheet-org', sheet.organization);
  setPycEditorValue('py-sheet-doc', sheet.documentTitle);
  setPycEditorValue('py-purpose', sheet.purpose);
  setPycEditorValue('py-scope', sheet.scope);
  setPycEditorValue('py-method', sheet.method);
  setPycEditorValue('py-responsibilities', sheet.responsibilities);
  setPycEditorValue('py-frequency', sheet.frequency);
  setPycEditorValue('py-references', sheet.references);
  setPycEditorValue('py-notes-prompt', sheet.notesPrompt);
  setPycEditorValue('py-lab-doc', labels.documentTitle);
  setPycEditorValue('py-lab-date', labels.date);
  setPycEditorValue('py-lab-next', labels.nextDue);
  setPycEditorValue('py-lab-inspector', labels.inspector);
  setPycEditorValue('py-lab-approved', labels.approved);
  setPycEditorValue('py-lab-approved-date', labels.approvedDate);
  setPycEditorValue('py-lab-thermometer', labels.thermometer);
  setPycEditorValue('py-lab-purpose', labels.purpose);
  setPycEditorValue('py-lab-scope', labels.scope);
  setPycEditorValue('py-lab-method', labels.method);
  setPycEditorValue('py-lab-procedure', labels.procedure);
  setPycEditorValue('py-lab-log', labels.log);
  setPycEditorValue('py-lab-responsibilities', labels.responsibilities);
  setPycEditorValue('py-lab-frequency', labels.frequency);
  setPycEditorValue('py-lab-references', labels.references);
  setPycEditorValue('py-lab-notes', labels.notes);
  setPycEditorValue('py-col-number', cols.number);
  setPycEditorValue('py-col-empty', cols.empty);
  setPycEditorValue('py-col-filled', cols.filled);
  setPycEditorValue('py-col-capacity', cols.capacity);
  setPycEditorValue('py-col-temp', cols.temp);
  setPycEditorValue('py-col-t20', cols.t20);
  setPycEditorValue('py-col-t21', cols.t21);
  setPycEditorValue('py-col-t22', cols.t22);
  setPycEditorValue('py-col-t23', cols.t23);
  setPycEditorValue('py-col-accept', cols.accept);
  paintPycSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closePycSheetEditor = () => {
  const back = pycSheetReturn;
  pycSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_savePycSheet = async () => {
  const draft = readPycSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one pycnometer line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = pycTemplateRecord();
  const sheet = normalizePycSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Pycnometer calibration',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!pycTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Pycnometer form saved');
  const back = pycSheetReturn;
  pycSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- UNIT WEIGHT MEASURE CALIBRATION (AASHTO T 19) ---------- */
let unitwtSheetReturn = null;
const UNITWT_WATER_TABLE = [
  { f: 60, pcf: 62.336 },
  { f: 65, pcf: 62.326 },
  { f: 70, pcf: 62.301 },
  { f: 73.4, pcf: 62.274 },
  { f: 75, pcf: 62.261 },
  { f: 80, pcf: 62.216 },
  { f: 85, pcf: 62.166 },
];
function defaultUnitWtLabels() {
  return {
    documentTitle: 'Document title',
    date: 'Date',
    nextDue: 'Next due',
    inspector: 'Inspector/Calibrator',
    approved: 'Approved by',
    approvedDate: 'Date approved',
    balance: 'Balance No.',
    thermometer: 'Thermometer No.',
    signature: 'Signature',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Calibration method',
    procedure: 'Procedure',
    log: 'Unit weight measure calibration log',
    density: 'Density of Water Table',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
  };
}
function defaultUnitWtColumns() {
  return {
    serial: 'Serial No.',
    size: 'Measure Size (cu.ft.)',
    emptyGlass: 'B: Measure & Glass Wt.',
    filledGlass: 'C: Measure & Glass & H2O Wt.',
    tempF: 'Temp. H2O (\u00b0F)',
    waterUnitWt: 'Unit Wt. of H2O from Chart at Temp.',
    factor: 'Calib. Factor E/(C-B)',
  };
}
function defaultUnitWtSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean the bucket.',
      'Dry it. Confirm there is no damage.',
    ] },
    { id: 'steps', heading: 'Steps', steps: [
      'Weigh the empty measure with the glass plate (B).',
      'Fill to the brim, seat the glass plate, no air bubbles, stabilize (e.g. 23\u00b0C).',
      'Weigh filled with glass (C).',
      'Record Tf.',
      'Unit weight of water from tables (AASHTO T 19 Table 1).',
      'E = (C - B) / unit weight of water.',
    ] },
    { id: 'accept', heading: 'Acceptance', steps: [
      'Diameter 1 to 1.25 times height.',
      'Bowl not less than 0.075 cu.ft.',
      'Top section graduated in increments no larger than 20% of bowl capacity from 0 at the top to 9%.',
      'Measuring cup capacity 1.03\u00b10.04% of volume of bowl.',
      '1728 cu.in. = cu.ft., 453.6 gr = 1 lb.',
      'No visible damage/leaks.',
      'Reject and flag for repair/replacement if fail.',
    ] },
  ];
}
function defaultUnitWtRows() {
  return [{ id: 'r1' }, { id: 'r2' }];
}
function defaultUnitWtSheet() {
  return {
    formKey: UNITWT_FORM_ID,
    title: 'UNIT WEIGHT MEASURE CALIBRATION FORM',
    subtitle: '(AASHTO T 19 Compliance)',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual Calibration of Unit Weight Buckets',
    purpose: 'Annual calibration and verification of unit weight measures used for bulk density ("unit weight") and voids in aggregate testing, AASHTO T 19.',
    scope: 'All 0.5 and 1.0 cubic foot unit weight buckets at DelDOT M&R for aggregate testing.',
    method: 'Calibrated balance: empty, with glass plate, filled with water.\nVerified thermometer; density corrections from standard tables.\nRoom temperature typically 20\u201325\u00b0C; record temperature.',
    frequency: 'Annually or when put into service.',
    references: 'AASHTO T 19.',
    notesPrompt: 'Annually or when put into service. Reference AASHTO T 19. Record Balance No., Thermometer No., and Signature.',
    labels: defaultUnitWtLabels(),
    columns: defaultUnitWtColumns(),
    sections: defaultUnitWtSections(),
    rows: defaultUnitWtRows(),
  };
}
function normalizeUnitWtText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeUnitWtLabels(raw) {
  const base = defaultUnitWtLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeUnitWtColumns(raw) {
  const base = defaultUnitWtColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeUnitWtSections(raw) {
  const base = defaultUnitWtSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizeUnitWtRows(raw) {
  const base = defaultUnitWtRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : base;
}
function normalizeUnitWtSheet(raw) {
  const base = defaultUnitWtSheet();
  const src = raw || {};
  return {
    formKey: UNITWT_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizeUnitWtText(src.purpose, base.purpose),
    scope: normalizeUnitWtText(src.scope, base.scope),
    method: normalizeUnitWtText(src.method, base.method),
    frequency: normalizeUnitWtText(src.frequency, base.frequency),
    references: normalizeUnitWtText(src.references, base.references),
    notesPrompt: normalizeUnitWtText(src.notesPrompt, base.notesPrompt),
    labels: normalizeUnitWtLabels(src.labels),
    columns: normalizeUnitWtColumns(src.columns),
    sections: normalizeUnitWtSections(src.sections),
    rows: normalizeUnitWtRows(src.rows),
  };
}
function unitwtTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === UNITWT_FORM_ID;
  }) || null;
}
function unitwtSheetDefinition() {
  const saved = unitwtTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === UNITWT_FORM_ID) return normalizeUnitWtSheet(def);
  return defaultUnitWtSheet();
}
function sheetForUnitWt(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeUnitWtSheet(data.sheet);
  return unitwtSheetDefinition();
}
function unitwtDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === UNITWT_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankUnitWtRow() {
  return { serial: '', size: '', emptyGlass: '', filledGlass: '', tempF: '', waterUnitWt: '', factor: '' };
}
function unitwtDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultUnitWtRows()).forEach(row => { rows[row.id] = blankUnitWtRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    balance: '',
    thermometer: '',
    signature: '',
    notes: '',
    rows: rows,
  };
}
function unitwtDataFrom(raw, eq, proc, sheet) {
  const active = sheet || unitwtSheetDefinition();
  const base = unitwtDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankUnitWtRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function unitWtNumber(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return null;
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
function unitWtWaterAt(temp) {
  const t = unitWtNumber(temp);
  if (t == null) return '';
  for (let i = 0; i < UNITWT_WATER_TABLE.length; i++) {
    if (UNITWT_WATER_TABLE[i].f === t) return String(UNITWT_WATER_TABLE[i].pcf);
  }
  return '';
}
function unitWtFactor(row) {
  const b = unitWtNumber(row && row.emptyGlass);
  const c = unitWtNumber(row && row.filledGlass);
  const uw = unitWtNumber(row && row.waterUnitWt);
  if (b == null || c == null || uw == null || uw === 0) return '';
  const n = (c - b) / uw;
  return String(Math.round(n * 10000) / 10000);
}
function unitwtParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function unitwtBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function unitwtSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function unitwtCell(id, value, readonly, key, type) {
  if (readonly) {
    const shown = type === 'date' ? (fmtDateNum(value) || value || '') : (value || '');
    return escapeHtml(shown);
  }
  const hook = ' oninput="r18_unitwtCheckRow(this)"';
  return '<input class="r18-cell-input" id="' + id + '" data-uw-key="' + key + '" type="' + type + '" value="' + escapeHtml(value || '') + '" autocomplete="off"' + hook + ' />';
}
function unitwtTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  let body = '';
  (sheet.rows || []).forEach(def => {
    const row = (data.rows && data.rows[def.id]) || blankUnitWtRow();
    const id = (key) => 'uw-' + def.id + '-' + key;
    const factor = unitWtFactor(row) || row.factor || '';
    const factorCell = readonly
      ? escapeHtml(factor)
      : '<span id="uw-factor-' + escapeHtml(def.id) + '">' + escapeHtml(factor) + '</span>';
    body += '<tr data-uw-row="' + escapeHtml(def.id) + '">' +
      '<td>' + unitwtCell(id('serial'), row.serial, readonly, 'serial', 'text') + '</td>' +
      '<td>' + unitwtCell(id('size'), row.size, readonly, 'size', 'text') + '</td>' +
      '<td>' + unitwtCell(id('emptyGlass'), row.emptyGlass, readonly, 'emptyGlass', 'text') + '</td>' +
      '<td>' + unitwtCell(id('filledGlass'), row.filledGlass, readonly, 'filledGlass', 'text') + '</td>' +
      '<td>' + unitwtCell(id('tempF'), row.tempF, readonly, 'tempF', 'text') + '</td>' +
      '<td>' + unitwtCell(id('waterUnitWt'), row.waterUnitWt, readonly, 'waterUnitWt', 'text') + '</td>' +
      '<td>' + factorCell + '</td></tr>';
  });
  const head = '<tr><th>' + escapeHtml(cols.serial) + '</th><th>' + escapeHtml(cols.size) + '</th><th>' + escapeHtml(cols.emptyGlass) + '</th><th>' + escapeHtml(cols.filledGlass) + '</th><th>' + escapeHtml(cols.tempF) + '</th><th>' + escapeHtml(cols.waterUnitWt) + '</th><th>' + escapeHtml(cols.factor) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div><div class="text-xs ink-3 mb-2">E = (C \u2212 B) / unit weight of water. Unit weight of water is from the density table at the recorded temperature.</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function unitwtDensityTableHtml(sheet) {
  const rows = UNITWT_WATER_TABLE.map(r => '<tr><td>' + r.f + '</td><td>' + r.pcf + '</td></tr>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.density) + '</div>' +
    '<div class="r18-cal-table-wrap"><table class="r18-cal-table" style="min-width:0;width:auto;max-width:360px"><thead><tr><th>Temp. (\u00b0F)</th><th>Unit Wt. of H2O (pcf)</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function unitwtFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForUnitWt(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveUnitWtForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="uw-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="uw-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveUnitWtRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="uw-save-complete" onclick="r18_saveUnitWtForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="uw-save-progress" onclick="r18_saveUnitWtForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="uw-save-complete" onclick="r18_saveUnitWtForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-unitwt-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Calibration Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="uw-export-pdf" onclick="r18_exportUnitWtPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editUnitWtRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editUnitWtSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="uw-paper">' +
    '<div class="r18-paper-title" id="uw-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'uw-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'uw-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'uw-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'uw-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'uw-approved-date', data.approvedDate, 'date', readonly) +
    paperField(labels.balance, 'uw-balance', data.balance, 'text', readonly) +
    paperField(labels.thermometer, 'uw-thermometer', data.thermometer, 'text', readonly) +
    paperField(labels.signature, 'uw-signature', data.signature, 'text', readonly) + '</div>' +
    unitwtParagraph(labels.purpose, sheet.purpose) +
    unitwtParagraph(labels.scope, sheet.scope) +
    unitwtBullets(labels.method, sheet.method) +
    unitwtSectionsHtml(sheet) +
    unitwtTableHtml(sheet, data, readonly) +
    unitwtDensityTableHtml(sheet) +
    unitwtBullets(labels.frequency, sheet.frequency) +
    unitwtBullets(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-unitwt-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openUnitWtForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || unitwtDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeUnitWtSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : unitwtSheetDefinition()));
  const data = unitwtDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(unitwtFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-unitwt-form');
      if (root && document.getElementById('uw-inspector')) root._initial = JSON.stringify(readUnitWtForm());
    },
  });
}
function readUnitWtForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-unitwt-form [data-uw-row]').forEach(tr => {
    const id = tr.getAttribute('data-uw-row');
    const row = blankUnitWtRow();
    tr.querySelectorAll('[data-uw-key]').forEach(el => { row[el.getAttribute('data-uw-key')] = String(el.value || '').trim(); });
    const looked = unitWtWaterAt(row.tempF);
    if (looked && !row.waterUnitWt) row.waterUnitWt = looked;
    row.factor = unitWtFactor(row);
    rows[id] = row;
  });
  return {
    date: v('uw-date'),
    nextDue: v('uw-next'),
    inspector: v('uw-inspector'),
    approvedBy: v('uw-approved'),
    approvedDate: v('uw-approved-date'),
    balance: v('uw-balance'),
    thermometer: v('uw-thermometer'),
    signature: v('uw-signature'),
    notes: v('uw-notes'),
    rows: rows,
  };
}
function unitwtRowStarted(row) {
  return !!(row && (row.serial || row.size || row.emptyGlass || row.filledGlass || row.tempF || row.waterUnitWt));
}
function unitwtCompleteError(data) {
  const sheet = data.sheet ? normalizeUnitWtSheet(data.sheet) : unitwtSheetDefinition();
  if (!data.inspector) return 'Enter the inspector/calibrator.';
  if (!data.date) return 'Enter the calibration date.';
  if (!data.nextDue) return 'Enter the next due date.';
  if (!String(data.balance || '').trim()) return 'Enter the balance number.';
  if (!String(data.thermometer || '').trim()) return 'Enter the thermometer number.';
  let any = false;
  const defs = sheet.rows || [];
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    const line = 'line ' + (i + 1);
    if (!unitwtRowStarted(row)) continue;
    if (!row.serial) return 'Enter the serial number for ' + line + '.';
    if (!row.size) return 'Enter the measure size for ' + line + '.';
    if (!row.emptyGlass) return 'Enter B (measure and glass weight) for ' + line + '.';
    if (unitWtNumber(row.emptyGlass) == null) return 'Enter a number for B on ' + line + '.';
    if (!row.filledGlass) return 'Enter C (measure, glass, and water weight) for ' + line + '.';
    if (unitWtNumber(row.filledGlass) == null) return 'Enter a number for C on ' + line + '.';
    if (!row.tempF) return 'Enter the water temperature for ' + line + '.';
    if (unitWtNumber(row.tempF) == null) return 'Enter a number for water temperature on ' + line + '.';
    if (!row.waterUnitWt) return 'Enter the unit weight of water from the chart for ' + line + '.';
    if (unitWtNumber(row.waterUnitWt) == null) return 'Enter a number for unit weight of water on ' + line + '.';
    any = true;
  }
  if (!any) return 'Enter at least one unit weight measure.';
  return '';
}
function unitwtHasEntry(data) {
  if (data.inspector || data.thermometer || data.balance || data.notes) return true;
  const sheet = data.sheet ? normalizeUnitWtSheet(data.sheet) : unitwtSheetDefinition();
  return (sheet.rows || []).some(def => unitwtRowStarted((data.rows || {})[def.id]));
}
function unitwtResult() {
  return 'pass';
}
function currentUnitWtDataFromStore() {
  const stored = document.getElementById('r18-unitwt-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentUnitWtData() {
  if (document.getElementById('uw-inspector')) {
    const live = readUnitWtForm();
    const stored = currentUnitWtDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentUnitWtDataFromStore();
}
window.r18_unitwtCheckRow = (el) => {
  const tr = el && el.closest ? el.closest('[data-uw-row]') : null;
  if (!tr) return;
  const id = tr.getAttribute('data-uw-row');
  const row = blankUnitWtRow();
  tr.querySelectorAll('[data-uw-key]').forEach(input => { row[input.getAttribute('data-uw-key')] = String(input.value || '').trim(); });
  const looked = unitWtWaterAt(row.tempF);
  if (looked) {
    const wt = tr.querySelector('[data-uw-key="waterUnitWt"]');
    if (wt && (el.getAttribute('data-uw-key') === 'tempF' || !String(wt.value || '').trim())) {
      wt.value = looked;
      row.waterUnitWt = looked;
    }
  }
  const cell = document.getElementById('uw-factor-' + id);
  if (cell) cell.textContent = unitWtFactor(row);
};
function unitwtPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'Unit-Weight-Measure-Calibration-' + day + '.pdf';
}
function writeUnitWtPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter', orientation: 'landscape' });
  const left = 0.4;
  const width = 10.2;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 7.6, 0.42);
  const sheet = sheetForUnitWt(data);
  const labels = sheet.labels;
  r18PdfResetStroke(doc);
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text, bullet) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize((bullet ? '\u2022 ' : '') + pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  center(sheet.documentTitle, 11);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.date) + ': ' + pdfSafe(r18PdfDate(data.date)) + '    ' + pdfSafe(labels.nextDue) + ': ' + pdfSafe(r18PdfDate(data.nextDue)) + '    ' + pdfSafe(labels.inspector) + ': ' + pdfSafe(data.inspector), left, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.2, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.4, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.7, pos.y);
  else doc.line(left + 4.7, pos.y, left + 6.3, pos.y);
  doc.text(pdfSafe(labels.balance) + ': ' + pdfSafe(data.balance), left + 6.5, pos.y);
  pos.y += 0.2;
  doc.text(pdfSafe(labels.thermometer) + ': ' + pdfSafe(data.thermometer), left, pos.y);
  doc.text(pdfSafe(labels.signature) + ':', left + 3.4, pos.y);
  if (data.signature) doc.text(pdfSafe(data.signature), left + 4.5, pos.y);
  else doc.line(left + 4.5, pos.y, left + 7.6, pos.y);
  pos.y += 0.22;
  block(labels.purpose, sheet.purpose, false);
  block(labels.scope, sheet.scope, false);
  block(labels.method, sheet.method, true);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.16;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.18);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    r18PdfResetStroke(doc);
    doc.text((index + 1) + '. ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.14;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.2);
      pos.y = ensure(lines.length * 0.13 + 0.02);
      doc.text(lines, left + 0.16, pos.y);
      pos.y += lines.length * 0.13 + 0.02;
    });
  });
  pos.y += 0.06;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.columns.serial, sheet.columns.size, sheet.columns.emptyGlass, sheet.columns.filledGlass, sheet.columns.tempF, sheet.columns.waterUnitWt, sheet.columns.factor];
  const cols = [1.2, 1.15, 1.55, 1.75, 1.05, 1.9, 1.6];
  const blank = () => ['', '', '', '', '', '', ''];
  const tableRows = r18PdfPadRows((sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return [
      row.serial || '',
      row.size || '',
      row.emptyGlass || '',
      row.filledGlass || '',
      row.tempF || '',
      row.waterUnitWt || '',
      unitWtFactor(row) || row.factor || '',
    ];
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 7, rowSize: 8, headerH: 0.38, rowH: 0.24 });
  pos.y += R18_PDF_GAP;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.density), left, pos.y);
  pos.y += R18_PDF_GAP;
  const densityRows = UNITWT_WATER_TABLE.map(r => [String(r.f), String(r.pcf)]);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: [1.4, 2.2], headers: ['Temp. (F)', 'Unit Wt. of H2O (pcf)'], rows: densityRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: 0.28, rowH: 0.22 });
  pos.y += R18_PDF_GAP;
  block(labels.frequency, sheet.frequency, true);
  block(labels.references, sheet.references, true);
  block(labels.notes, sheet.notesPrompt, false);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  return doc;
}
window.r18_leaveUnitWtForm = (equipmentId, back) => {
  const root = document.getElementById('r18-unitwt-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readUnitWtForm()) !== root._initial;
  if (dirty && !confirm('Leave this calibration without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveUnitWtForm = async (mode) => {
  const root = document.getElementById('r18-unitwt-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readUnitWtForm();
  data.sheet = sheetForUnitWt(currentUnitWtDataFromStore());
  if (mode === 'complete') {
    const err = unitwtCompleteError(data);
    if (err) return toast(err);
  } else if (!unitwtHasEntry(data)) {
    return toast('Enter the inspector or a weight before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? unitwtResult() : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: UNITWT_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'unit-weight' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'uw-save-complete' : 'uw-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readUnitWtForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editUnitWtRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openUnitWtForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveUnitWtRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('uw-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this calibration.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this calibration.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportUnitWtPdf = async () => {
  const data = currentUnitWtData();
  if (!data) return;
  const btn = document.getElementById('uw-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeUnitWtPdf(data).save(unitwtPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function unitwtFormLibraryCard() {
  const saved = unitwtTemplateRecord();
  const sheet = unitwtSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Unit weight measure calibration</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' lines' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A unit weight bucket or unit weight measure opens this sheet. Edit the whole form when the paper changes. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editUnitWtSheet()">Edit form</button></div></div>';
}
function unitwtEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setUnitWtEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function unitwtEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintUnitWtSheetEditor(sheet) {
  const sections = document.getElementById('r18-unitwt-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full uw-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeUnitWtStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field uw-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full uw-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeUnitWtSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addUnitWtStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="uw-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-unitwt-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field uw-line"><div class="r18-fb-top"><div class="grow text-sm ink">Measure line ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveUnitWtRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeUnitWtRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="uw-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readUnitWtSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-unitwt-sections .uw-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.uw-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.uw-section-id') || {}).value || '',
      heading: (el.querySelector('.uw-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-unitwt-rows .uw-line').forEach(el => {
    rows.push({ id: (el.querySelector('.uw-line-id') || {}).value || '' });
  });
  const label = (id) => unitwtEditorValue(id).trim();
  return {
    formKey: UNITWT_FORM_ID,
    title: unitwtEditorValue('uw-sheet-title'),
    subtitle: unitwtEditorValue('uw-sheet-sub'),
    organization: unitwtEditorValue('uw-sheet-org'),
    documentTitle: unitwtEditorValue('uw-sheet-doc'),
    purpose: unitwtEditorValue('uw-purpose'),
    scope: unitwtEditorValue('uw-scope'),
    method: unitwtEditorValue('uw-method'),
    frequency: unitwtEditorValue('uw-frequency'),
    references: unitwtEditorValue('uw-references'),
    notesPrompt: unitwtEditorValue('uw-notes-prompt'),
    labels: {
      documentTitle: label('uw-lab-doc'),
      date: label('uw-lab-date'),
      nextDue: label('uw-lab-next'),
      inspector: label('uw-lab-inspector'),
      approved: label('uw-lab-approved'),
      approvedDate: label('uw-lab-approved-date'),
      balance: label('uw-lab-balance'),
      thermometer: label('uw-lab-thermometer'),
      signature: label('uw-lab-signature'),
      purpose: label('uw-lab-purpose'),
      scope: label('uw-lab-scope'),
      method: label('uw-lab-method'),
      procedure: label('uw-lab-procedure'),
      log: label('uw-lab-log'),
      density: label('uw-lab-density'),
      frequency: label('uw-lab-frequency'),
      references: label('uw-lab-references'),
      notes: label('uw-lab-notes'),
    },
    columns: {
      serial: label('uw-col-serial'),
      size: label('uw-col-size'),
      emptyGlass: label('uw-col-empty'),
      filledGlass: label('uw-col-filled'),
      tempF: label('uw-col-temp'),
      waterUnitWt: label('uw-col-water'),
      factor: label('uw-col-factor'),
    },
    sections: sections,
    rows: rows,
  };
}
function unitwtSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-unitwt-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Unit weight sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a unit weight measure is calibrated. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreUnitWtSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeUnitWtSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="uw-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-sheet-sub', 'Subtitle', sheet.subtitle) + unitwtEditorLabel('uw-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-doc', 'Document title label', labels.documentTitle) + unitwtEditorLabel('uw-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-date', 'Calibration date', labels.date) + unitwtEditorLabel('uw-lab-next', 'Next due', labels.nextDue) + unitwtEditorLabel('uw-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-approved', 'Approved by', labels.approved) + unitwtEditorLabel('uw-lab-approved-date', 'Date approved', labels.approvedDate) + unitwtEditorLabel('uw-lab-signature', 'Signature', labels.signature) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-balance', 'Balance', labels.balance) + unitwtEditorLabel('uw-lab-thermometer', 'Thermometer', labels.thermometer) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-purpose', 'Purpose heading', labels.purpose) + unitwtEditorLabel('uw-lab-scope', 'Scope heading', labels.scope) + unitwtEditorLabel('uw-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('uw-purpose', 'Purpose', sheet.purpose) +
    area('uw-scope', 'Scope', sheet.scope) +
    area('uw-method', 'Calibration method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-unitwt-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addUnitWtSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Calibration log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-log', 'Log heading', labels.log) + unitwtEditorLabel('uw-col-serial', 'Serial number', cols.serial) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-col-size', 'Measure size', cols.size) + unitwtEditorLabel('uw-col-empty', 'B weight', cols.emptyGlass) + unitwtEditorLabel('uw-col-filled', 'C weight', cols.filledGlass) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-col-temp', 'Temperature', cols.tempF) + unitwtEditorLabel('uw-col-water', 'Unit weight of water', cols.waterUnitWt) + unitwtEditorLabel('uw-col-factor', 'Calibration factor', cols.factor) + '</div></div>' +
    '<div id="r18-unitwt-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addUnitWtRow()">+ Add measure line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + unitwtEditorLabel('uw-lab-density', 'Density table heading', labels.density) + unitwtEditorLabel('uw-lab-frequency', 'Frequency heading', labels.frequency) + unitwtEditorLabel('uw-lab-references', 'References heading', labels.references) + unitwtEditorLabel('uw-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('uw-frequency', 'Frequency', sheet.frequency) +
    area('uw-references', 'References', sheet.references) +
    area('uw-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveUnitWtSheet()">Save form</button></div></div>';
}
window.r18_editUnitWtSheet = () => {
  const open = document.getElementById('r18-unitwt-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readUnitWtForm()) !== open._initial;
    if (dirty && !confirm('Leave this calibration and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    unitwtSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else unitwtSheetReturn = null;
  const sheet = unitwtSheetDefinition();
  showModal(unitwtSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintUnitWtSheetEditor(sheet) });
};
window.r18_addUnitWtSection = () => {
  const draft = readUnitWtSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintUnitWtSheetEditor(draft);
};
window.r18_removeUnitWtSection = (index) => {
  const draft = readUnitWtSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintUnitWtSheetEditor(draft);
};
window.r18_moveUnitWtSection = (index, dir) => {
  const draft = readUnitWtSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintUnitWtSheetEditor(draft);
};
window.r18_addUnitWtStep = (index) => {
  const draft = readUnitWtSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintUnitWtSheetEditor(draft);
};
window.r18_removeUnitWtStep = (index, stepIndex) => {
  const draft = readUnitWtSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintUnitWtSheetEditor(draft);
};
window.r18_moveUnitWtStep = (index, stepIndex, dir) => {
  const draft = readUnitWtSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintUnitWtSheetEditor(draft);
};
window.r18_addUnitWtRow = () => {
  const draft = readUnitWtSheetEditor();
  if (draft.rows.length >= 24) return toast('This sheet holds 24 measure lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n });
  paintUnitWtSheetEditor(draft);
};
window.r18_removeUnitWtRow = (index) => {
  const draft = readUnitWtSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one measure line.');
  draft.rows.splice(index, 1);
  paintUnitWtSheetEditor(draft);
};
window.r18_moveUnitWtRow = (index, dir) => {
  const draft = readUnitWtSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintUnitWtSheetEditor(draft);
};
window.r18_restoreUnitWtSheet = () => {
  const sheet = defaultUnitWtSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setUnitWtEditorValue('uw-sheet-title', sheet.title);
  setUnitWtEditorValue('uw-sheet-sub', sheet.subtitle);
  setUnitWtEditorValue('uw-sheet-org', sheet.organization);
  setUnitWtEditorValue('uw-sheet-doc', sheet.documentTitle);
  setUnitWtEditorValue('uw-purpose', sheet.purpose);
  setUnitWtEditorValue('uw-scope', sheet.scope);
  setUnitWtEditorValue('uw-method', sheet.method);
  setUnitWtEditorValue('uw-frequency', sheet.frequency);
  setUnitWtEditorValue('uw-references', sheet.references);
  setUnitWtEditorValue('uw-notes-prompt', sheet.notesPrompt);
  setUnitWtEditorValue('uw-lab-doc', labels.documentTitle);
  setUnitWtEditorValue('uw-lab-date', labels.date);
  setUnitWtEditorValue('uw-lab-next', labels.nextDue);
  setUnitWtEditorValue('uw-lab-inspector', labels.inspector);
  setUnitWtEditorValue('uw-lab-approved', labels.approved);
  setUnitWtEditorValue('uw-lab-approved-date', labels.approvedDate);
  setUnitWtEditorValue('uw-lab-balance', labels.balance);
  setUnitWtEditorValue('uw-lab-thermometer', labels.thermometer);
  setUnitWtEditorValue('uw-lab-signature', labels.signature);
  setUnitWtEditorValue('uw-lab-purpose', labels.purpose);
  setUnitWtEditorValue('uw-lab-scope', labels.scope);
  setUnitWtEditorValue('uw-lab-method', labels.method);
  setUnitWtEditorValue('uw-lab-procedure', labels.procedure);
  setUnitWtEditorValue('uw-lab-log', labels.log);
  setUnitWtEditorValue('uw-lab-density', labels.density);
  setUnitWtEditorValue('uw-lab-frequency', labels.frequency);
  setUnitWtEditorValue('uw-lab-references', labels.references);
  setUnitWtEditorValue('uw-lab-notes', labels.notes);
  setUnitWtEditorValue('uw-col-serial', cols.serial);
  setUnitWtEditorValue('uw-col-size', cols.size);
  setUnitWtEditorValue('uw-col-empty', cols.emptyGlass);
  setUnitWtEditorValue('uw-col-filled', cols.filledGlass);
  setUnitWtEditorValue('uw-col-temp', cols.tempF);
  setUnitWtEditorValue('uw-col-water', cols.waterUnitWt);
  setUnitWtEditorValue('uw-col-factor', cols.factor);
  paintUnitWtSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeUnitWtSheetEditor = () => {
  const back = unitwtSheetReturn;
  unitwtSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveUnitWtSheet = async () => {
  const draft = readUnitWtSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one measure line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = unitwtTemplateRecord();
  const sheet = normalizeUnitWtSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Unit weight measure calibration',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!unitwtTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Unit weight form saved');
  const back = unitwtSheetReturn;
  unitwtSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- LA ABRASION MACHINE VERIFICATION (AASHTO T 96) ---------- */
let laSheetReturn = null;
function defaultLaLabels() {
  return {
    documentTitle: 'Document title',
    date: 'Date of last verification',
    nextDue: 'Next due date',
    inspector: 'Inspector',
    approved: 'Approved by',
    approvedDate: 'Date approved',
    calipers: 'Calipers',
    tape: 'Tape',
    signature: 'Signature',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Verification method',
    procedure: 'Procedure',
    log: 'LA abrasion machine verification log',
    responsibilities: 'Responsibilities',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
  };
}
function defaultLaColumns() {
  return {
    item: 'ITEM',
    spec: 'SPECIFICATION',
    measure: 'MEASUREMENT',
  };
}
function defaultLaSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean the machine.',
    ] },
    { id: 'measure', heading: 'Measurements', steps: [
      'Measure wall thickness, inside diameter, inside length, and shelf.',
      'Take dimensions with a micrometer, caliper, or tape, at a minimum of 3 points.',
    ] },
    { id: 'rpm', heading: 'RPM', steps: [
      'RPM 30\u201333.',
      'Time with a stopwatch for 1 min.',
      'Revolutions in 5 min: 150\u2013165.',
    ] },
    { id: 'visual', heading: 'Visual inspection', steps: [
      'Inspect for damage/wear.',
    ] },
    { id: 'accept', heading: 'Acceptance', steps: [
      'Accept if dimensions are in spec and rpm is in range.',
    ] },
  ];
}
function defaultLaRows() {
  return [
    { id: 'level', item: 'Horizontal Level', spec: '' },
    { id: 'wall', item: 'Wall (R&L) (A)', spec: 'Min 12.7 mm' },
    { id: 'opening', item: 'Opening (B)', spec: '152 +/- 2 mm' },
    { id: 'diameter', item: 'Inside Diameter (C)', spec: '711 +/- 5 mm' },
    { id: 'length', item: 'Inside Length (D)', spec: '508 +/- 5 mm' },
    { id: 'shelf', item: 'Shelf (E)', spec: '89 +/- 2 mm' },
    { id: 'circ', item: 'Circumference (F)', spec: 'Min 127 cm' },
    { id: 'revs', item: 'Revolutions 5 Min', spec: '150-165' },
  ];
}
function defaultLaSheet() {
  return {
    formKey: LA_FORM_ID,
    title: 'LA Abrasion Machine Verification Form',
    subtitle: '(AASHTO T 96 Compliance)',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Biannual Verification of LA Abrasion Machines',
    purpose: 'Annual verification of LA Abrasion Machines for resistance to degradation of small-size coarse aggregate by abrasion and impact, AASHTO T 96.',
    scope: 'All LA Abrasion Machines at DelDOT M&R for aggregate testing.',
    method: 'Dimensions (micrometer/caliper/tape, min 3 points).\nRPM (stopwatch, 1 min).\nVisual inspection.',
    responsibilities: 'Inspector: verify, measure, and record.\nSupervisor: review and approve the log.',
    frequency: 'Every 24 months.',
    references: 'AASHTO T 96.',
    notesPrompt: 'Record repairs, replacements, or deviations. Reference AASHTO T 96.',
    labels: defaultLaLabels(),
    columns: defaultLaColumns(),
    sections: defaultLaSections(),
    rows: defaultLaRows(),
  };
}
function normalizeLaText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeLaLabels(raw) {
  const base = defaultLaLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeLaColumns(raw) {
  const base = defaultLaColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeLaSections(raw) {
  const base = defaultLaSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizeLaRows(raw) {
  const base = defaultLaRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 16).forEach((item, index) => {
    const fallback = base[index] || { id: 'r' + (index + 1), item: 'Item ' + (index + 1), spec: '' };
    let id = caliperToken(item && item.id, fallback.id);
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({
      id: id,
      item: caliperCleanText(item && item.item, fallback.item),
      spec: item && item.spec != null ? String(item.spec).replace(/<[^>]+>/g, '').trim() : fallback.spec,
    });
  });
  return list.length ? list : base;
}
function normalizeLaSheet(raw) {
  const base = defaultLaSheet();
  const src = raw || {};
  return {
    formKey: LA_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizeLaText(src.purpose, base.purpose),
    scope: normalizeLaText(src.scope, base.scope),
    method: normalizeLaText(src.method, base.method),
    responsibilities: normalizeLaText(src.responsibilities, base.responsibilities),
    frequency: normalizeLaText(src.frequency, base.frequency),
    references: normalizeLaText(src.references, base.references),
    notesPrompt: normalizeLaText(src.notesPrompt, base.notesPrompt),
    labels: normalizeLaLabels(src.labels),
    columns: normalizeLaColumns(src.columns),
    sections: normalizeLaSections(src.sections),
    rows: normalizeLaRows(src.rows),
  };
}
function laTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === LA_FORM_ID;
  }) || null;
}
function laSheetDefinition() {
  const saved = laTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === LA_FORM_ID) return normalizeLaSheet(def);
  return defaultLaSheet();
}
function sheetForLa(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeLaSheet(data.sheet);
  return laSheetDefinition();
}
function laDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === LA_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankLaRow() {
  return { measure: '' };
}
function laDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultLaRows()).forEach(row => { rows[row.id] = blankLaRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    calipers: '',
    tape: '',
    signature: '',
    notes: '',
    rows: rows,
  };
}
function laDataFrom(raw, eq, proc, sheet) {
  const active = sheet || laSheetDefinition();
  const base = laDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankLaRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function laParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function laBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function laSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function laCell(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-la-key="measure" type="text" value="' + escapeHtml(value || '') + '" autocomplete="off" />';
}
function laTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  const labels = sheet.labels;
  let body = '';
  (sheet.rows || []).forEach(def => {
    const row = (data.rows && data.rows[def.id]) || blankLaRow();
    body += '<tr data-la-row="' + escapeHtml(def.id) + '">' +
      '<td class="r18-row-label">' + escapeHtml(def.item) + '</td>' +
      '<td>' + escapeHtml(def.spec || '') + '</td>' +
      '<td>' + laCell('la-' + def.id + '-measure', row.measure, readonly) + '</td></tr>';
  });
  const tools = '<div class="r18-paper-grid" style="margin-bottom:10px">' +
    paperField(labels.calipers, 'la-calipers', data.calipers, 'text', readonly) +
    paperField(labels.tape, 'la-tape', data.tape, 'text', readonly) + '</div>';
  const head = '<tr><th>' + escapeHtml(cols.item) + '</th><th>' + escapeHtml(cols.spec) + '</th><th>' + escapeHtml(cols.measure) + '</th></tr>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div>' + tools +
    '<div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
}
function laFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForLa(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveLaForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="la-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="la-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveLaRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="la-save-complete" onclick="r18_saveLaForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="la-save-progress" onclick="r18_saveLaForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="la-save-complete" onclick="r18_saveLaForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-la-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="la-export-pdf" onclick="r18_exportLaPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editLaRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editLaSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="la-paper">' +
    '<div class="r18-paper-title" id="la-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'la-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'la-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'la-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'la-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'la-approved-date', data.approvedDate, 'date', readonly) +
    paperField(labels.signature, 'la-signature', data.signature, 'text', readonly) + '</div>' +
    laParagraph(labels.purpose, sheet.purpose) +
    laParagraph(labels.scope, sheet.scope) +
    laBullets(labels.method, sheet.method) +
    laSectionsHtml(sheet) +
    laTableHtml(sheet, data, readonly) +
    laBullets(labels.responsibilities, sheet.responsibilities) +
    laBullets(labels.frequency, sheet.frequency) +
    laBullets(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-la-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openLaForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || laDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeLaSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : laSheetDefinition()));
  const data = laDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(laFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-la-form');
      if (root && document.getElementById('la-inspector')) root._initial = JSON.stringify(readLaForm());
    },
  });
}
function readLaForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-la-form [data-la-row]').forEach(tr => {
    const id = tr.getAttribute('data-la-row');
    const row = blankLaRow();
    tr.querySelectorAll('[data-la-key]').forEach(el => { row[el.getAttribute('data-la-key')] = String(el.value || '').trim(); });
    rows[id] = row;
  });
  return {
    date: v('la-date'),
    nextDue: v('la-next'),
    inspector: v('la-inspector'),
    approvedBy: v('la-approved'),
    approvedDate: v('la-approved-date'),
    calipers: v('la-calipers'),
    tape: v('la-tape'),
    signature: v('la-signature'),
    notes: v('la-notes'),
    rows: rows,
  };
}
function laRowStarted(row) {
  return !!(row && String(row.measure || '').trim());
}
function laCompleteError(data) {
  const sheet = data.sheet ? normalizeLaSheet(data.sheet) : laSheetDefinition();
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.date) return 'Enter the date of last verification.';
  if (!data.nextDue) return 'Enter the next due date.';
  const defs = sheet.rows || [];
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    if (!String(row.measure || '').trim()) return 'Enter the measurement for ' + (defs[i].item || ('line ' + (i + 1))) + '.';
  }
  return '';
}
function laHasEntry(data) {
  if (data.inspector || data.calipers || data.tape || data.notes) return true;
  const sheet = data.sheet ? normalizeLaSheet(data.sheet) : laSheetDefinition();
  return (sheet.rows || []).some(def => laRowStarted((data.rows || {})[def.id]));
}
function laResult() {
  return 'pass';
}
function currentLaDataFromStore() {
  const stored = document.getElementById('r18-la-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentLaData() {
  if (document.getElementById('la-inspector')) {
    const live = readLaForm();
    const stored = currentLaDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentLaDataFromStore();
}
function laPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'LA-Abrasion-Verification-' + day + '.pdf';
}
function writeLaPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.2, 0.5);
  const sheet = sheetForLa(data);
  const labels = sheet.labels;
  r18PdfResetStroke(doc);
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text, bullet) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize((bullet ? '\u2022 ' : '') + pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  center(sheet.documentTitle, 11);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.date) + ': ' + pdfSafe(r18PdfDate(data.date)) + '    ' + pdfSafe(labels.nextDue) + ': ' + pdfSafe(r18PdfDate(data.nextDue)), left, pos.y);
  pos.y += 0.2;
  doc.text(pdfSafe(labels.inspector) + ': ' + pdfSafe(data.inspector), left, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.4, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.6, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.85, pos.y);
  else doc.line(left + 4.85, pos.y, left + 7.1, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.signature) + ':', left, pos.y);
  if (data.signature) doc.text(pdfSafe(data.signature), left + 1.05, pos.y);
  else doc.line(left + 1.05, pos.y, left + 4.2, pos.y);
  pos.y += 0.22;
  block(labels.purpose, sheet.purpose, false);
  block(labels.scope, sheet.scope, false);
  block(labels.method, sheet.method, true);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.16;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.18);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    r18PdfResetStroke(doc);
    doc.text((index + 1) + '. ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.14;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.2);
      pos.y = ensure(lines.length * 0.13 + 0.02);
      doc.text(lines, left + 0.16, pos.y);
      pos.y += lines.length * 0.13 + 0.02;
    });
  });
  pos.y += 0.06;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.calipers) + ':', left, pos.y);
  if (data.calipers) doc.text(pdfSafe(data.calipers), left + 0.95, pos.y);
  else doc.line(left + 0.95, pos.y, left + 3.2, pos.y);
  doc.text(pdfSafe(labels.tape) + ':', left + 3.5, pos.y);
  if (data.tape) doc.text(pdfSafe(data.tape), left + 4.15, pos.y);
  else doc.line(left + 4.15, pos.y, left + 6.6, pos.y);
  pos.y += 0.2;
  const headers = [sheet.columns.item, sheet.columns.spec, sheet.columns.measure];
  const cols = [2.6, 2.5, 2.3];
  const tableRows = (sheet.rows || []).map(def => {
    const row = (data.rows && data.rows[def.id]) || {};
    return [def.item || '', def.spec || '', row.measure || ''];
  });
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: 0.32, rowH: 0.28 });
  pos.y += R18_PDF_GAP;
  block(labels.responsibilities, sheet.responsibilities, true);
  block(labels.frequency, sheet.frequency, true);
  block(labels.references, sheet.references, true);
  block(labels.notes, sheet.notesPrompt, false);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  return doc;
}
window.r18_leaveLaForm = (equipmentId, back) => {
  const root = document.getElementById('r18-la-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readLaForm()) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveLaForm = async (mode) => {
  const root = document.getElementById('r18-la-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readLaForm();
  data.sheet = sheetForLa(currentLaDataFromStore());
  if (mode === 'complete') {
    const err = laCompleteError(data);
    if (err) return toast(err);
  } else if (!laHasEntry(data)) {
    return toast('Enter the inspector or a measurement before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? laResult() : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: LA_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'la-abrasion' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'la-save-complete' : 'la-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readLaForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editLaRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openLaForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveLaRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('la-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportLaPdf = async () => {
  const data = currentLaData();
  if (!data) return;
  const btn = document.getElementById('la-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeLaPdf(data).save(laPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function laFormLibraryCard() {
  const saved = laTemplateRecord();
  const sheet = laSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">LA abrasion machine verification</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' checks' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">An LA abrasion machine opens this sheet. Edit the whole form when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editLaSheet()">Edit form</button></div></div>';
}
function laEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setLaEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function laEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintLaSheetEditor(sheet) {
  const sections = document.getElementById('r18-la-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full la-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeLaStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field la-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full la-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeLaSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addLaStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="la-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-la-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field la-line"><div class="r18-fb-top">' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Item</div><input class="input w-full la-line-item" value="' + escapeHtml(row.item || '') + '"></label>' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Specification</div><input class="input w-full la-line-spec" value="' + escapeHtml(row.spec || '') + '"></label>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveLaRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeLaRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="la-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readLaSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-la-sections .la-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.la-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.la-section-id') || {}).value || '',
      heading: (el.querySelector('.la-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-la-rows .la-line').forEach(el => {
    rows.push({
      id: (el.querySelector('.la-line-id') || {}).value || '',
      item: (el.querySelector('.la-line-item') || {}).value || '',
      spec: (el.querySelector('.la-line-spec') || {}).value || '',
    });
  });
  const label = (id) => laEditorValue(id).trim();
  return {
    formKey: LA_FORM_ID,
    title: laEditorValue('la-sheet-title'),
    subtitle: laEditorValue('la-sheet-sub'),
    organization: laEditorValue('la-sheet-org'),
    documentTitle: laEditorValue('la-sheet-doc'),
    purpose: laEditorValue('la-purpose'),
    scope: laEditorValue('la-scope'),
    method: laEditorValue('la-method'),
    responsibilities: laEditorValue('la-responsibilities'),
    frequency: laEditorValue('la-frequency'),
    references: laEditorValue('la-references'),
    notesPrompt: laEditorValue('la-notes-prompt'),
    labels: {
      documentTitle: label('la-lab-doc'),
      date: label('la-lab-date'),
      nextDue: label('la-lab-next'),
      inspector: label('la-lab-inspector'),
      approved: label('la-lab-approved'),
      approvedDate: label('la-lab-approved-date'),
      calipers: label('la-lab-calipers'),
      tape: label('la-lab-tape'),
      signature: label('la-lab-signature'),
      purpose: label('la-lab-purpose'),
      scope: label('la-lab-scope'),
      method: label('la-lab-method'),
      procedure: label('la-lab-procedure'),
      log: label('la-lab-log'),
      responsibilities: label('la-lab-responsibilities'),
      frequency: label('la-lab-frequency'),
      references: label('la-lab-references'),
      notes: label('la-lab-notes'),
    },
    columns: {
      item: label('la-col-item'),
      spec: label('la-col-spec'),
      measure: label('la-col-measure'),
    },
    sections: sections,
    rows: rows,
  };
}
function laSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-la-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">LA abrasion sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time an LA abrasion machine is verified. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreLaSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeLaSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="la-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-sheet-sub', 'Subtitle', sheet.subtitle) + laEditorLabel('la-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-doc', 'Document title label', labels.documentTitle) + laEditorLabel('la-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-date', 'Last verification', labels.date) + laEditorLabel('la-lab-next', 'Next due', labels.nextDue) + laEditorLabel('la-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-approved', 'Approved by', labels.approved) + laEditorLabel('la-lab-approved-date', 'Date approved', labels.approvedDate) + laEditorLabel('la-lab-signature', 'Signature', labels.signature) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-calipers', 'Calipers', labels.calipers) + laEditorLabel('la-lab-tape', 'Tape', labels.tape) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-purpose', 'Purpose heading', labels.purpose) + laEditorLabel('la-lab-scope', 'Scope heading', labels.scope) + laEditorLabel('la-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('la-purpose', 'Purpose', sheet.purpose) +
    area('la-scope', 'Scope', sheet.scope) +
    area('la-method', 'Verification method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-la-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addLaSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Verification log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-log', 'Log heading', labels.log) + laEditorLabel('la-col-item', 'Item column', cols.item) + laEditorLabel('la-col-spec', 'Specification column', cols.spec) + laEditorLabel('la-col-measure', 'Measurement column', cols.measure) + '</div></div>' +
    '<div id="r18-la-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addLaRow()">+ Add check line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laEditorLabel('la-lab-responsibilities', 'Responsibilities heading', labels.responsibilities) + laEditorLabel('la-lab-frequency', 'Frequency heading', labels.frequency) + laEditorLabel('la-lab-references', 'References heading', labels.references) + laEditorLabel('la-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('la-responsibilities', 'Responsibilities, one line per bullet', sheet.responsibilities) +
    area('la-frequency', 'Frequency', sheet.frequency) +
    area('la-references', 'References', sheet.references) +
    area('la-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveLaSheet()">Save form</button></div></div>';
}
window.r18_editLaSheet = () => {
  const open = document.getElementById('r18-la-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readLaForm()) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    laSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else laSheetReturn = null;
  const sheet = laSheetDefinition();
  showModal(laSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintLaSheetEditor(sheet) });
};
window.r18_addLaSection = () => {
  const draft = readLaSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintLaSheetEditor(draft);
};
window.r18_removeLaSection = (index) => {
  const draft = readLaSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintLaSheetEditor(draft);
};
window.r18_moveLaSection = (index, dir) => {
  const draft = readLaSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintLaSheetEditor(draft);
};
window.r18_addLaStep = (index) => {
  const draft = readLaSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintLaSheetEditor(draft);
};
window.r18_removeLaStep = (index, stepIndex) => {
  const draft = readLaSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintLaSheetEditor(draft);
};
window.r18_moveLaStep = (index, stepIndex, dir) => {
  const draft = readLaSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintLaSheetEditor(draft);
};
window.r18_addLaRow = () => {
  const draft = readLaSheetEditor();
  if (draft.rows.length >= 16) return toast('This sheet holds 16 check lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n, item: 'Item', spec: '' });
  paintLaSheetEditor(draft);
};
window.r18_removeLaRow = (index) => {
  const draft = readLaSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one check line.');
  draft.rows.splice(index, 1);
  paintLaSheetEditor(draft);
};
window.r18_moveLaRow = (index, dir) => {
  const draft = readLaSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintLaSheetEditor(draft);
};
window.r18_restoreLaSheet = () => {
  const sheet = defaultLaSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setLaEditorValue('la-sheet-title', sheet.title);
  setLaEditorValue('la-sheet-sub', sheet.subtitle);
  setLaEditorValue('la-sheet-org', sheet.organization);
  setLaEditorValue('la-sheet-doc', sheet.documentTitle);
  setLaEditorValue('la-purpose', sheet.purpose);
  setLaEditorValue('la-scope', sheet.scope);
  setLaEditorValue('la-method', sheet.method);
  setLaEditorValue('la-responsibilities', sheet.responsibilities);
  setLaEditorValue('la-frequency', sheet.frequency);
  setLaEditorValue('la-references', sheet.references);
  setLaEditorValue('la-notes-prompt', sheet.notesPrompt);
  setLaEditorValue('la-lab-doc', labels.documentTitle);
  setLaEditorValue('la-lab-date', labels.date);
  setLaEditorValue('la-lab-next', labels.nextDue);
  setLaEditorValue('la-lab-inspector', labels.inspector);
  setLaEditorValue('la-lab-approved', labels.approved);
  setLaEditorValue('la-lab-approved-date', labels.approvedDate);
  setLaEditorValue('la-lab-calipers', labels.calipers);
  setLaEditorValue('la-lab-tape', labels.tape);
  setLaEditorValue('la-lab-signature', labels.signature);
  setLaEditorValue('la-lab-purpose', labels.purpose);
  setLaEditorValue('la-lab-scope', labels.scope);
  setLaEditorValue('la-lab-method', labels.method);
  setLaEditorValue('la-lab-procedure', labels.procedure);
  setLaEditorValue('la-lab-log', labels.log);
  setLaEditorValue('la-lab-responsibilities', labels.responsibilities);
  setLaEditorValue('la-lab-frequency', labels.frequency);
  setLaEditorValue('la-lab-references', labels.references);
  setLaEditorValue('la-lab-notes', labels.notes);
  setLaEditorValue('la-col-item', cols.item);
  setLaEditorValue('la-col-spec', cols.spec);
  setLaEditorValue('la-col-measure', cols.measure);
  paintLaSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeLaSheetEditor = () => {
  const back = laSheetReturn;
  laSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveLaSheet = async () => {
  const draft = readLaSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one check line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = laTemplateRecord();
  const sheet = normalizeLaSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'LA abrasion machine verification',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!laTemplateRecord()) upsertById(state.formTemplates, row);
  toast('LA abrasion form saved');
  const back = laSheetReturn;
  laSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- LA ABRASION STEEL SPHERES (AASHTO T 96 / ASTM C131) ---------- */
let laspSheetReturn = null;
const LASP_MASS_MIN = 390;
const LASP_MASS_MAX = 445;
function defaultLaSpheresLabels() {
  return {
    reason: 'Reason',
    date: 'Date',
    balance: 'Balance',
    previous: 'Previous',
    nextDue: 'Next Due',
    verifiedBy: 'Verified By',
    approved: 'Approved',
    approvedDate: 'Date approved',
    signature: 'Signature',
    purpose: 'Purpose',
    procedure: 'Procedure',
    acceptance: 'Acceptance',
    log: 'Steel sphere verification log',
    totalMass: 'Total Charge Mass (g)',
    sphereCount: 'No. of Spheres Used',
    remarks: 'Remarks',
    frequency: 'Frequency',
    references: 'References',
  };
}
function defaultLaSpheresColumns() {
  return {
    ball: 'Steel Ball',
    weight: 'Weight (g)',
    pf: 'Pass/Fail',
  };
}
function defaultLaSpheresRows() {
  const rows = [];
  for (let i = 1; i <= 12; i++) rows.push({ id: 'b' + i, label: 'Steel Ball ' + i });
  return rows;
}
function defaultLaSpheresSheet() {
  return {
    formKey: LASP_FORM_ID,
    title: 'LA Abrasion Machine Verification \u2014 Steel Spheres',
    subtitle: 'AASHTO T-96 / ASTM C-131',
    organization: 'DelDOT M&R Dover',
    purpose: 'Verification of steel spheres (balls) used in the LA Abrasion Machine; charge weight and individual sphere mass.',
    procedure: 'Every 24 months or when put into service, generally with LA Unit verification. Weigh each ball to \u00b1 0.1 g. Discard outside 390\u2013445 g. Confirm total charge mass meets AASHTO T 96 for grading A/B/C/D.',
    acceptance: '390\u2013445 g inclusive; \u00b1 0.1 g; discard and replace out of range.',
    frequency: '24 months.',
    references: 'AASHTO T 96 and ASTM C131/C131M.',
    notesPrompt: 'Record replacements, out-of-range balls, or grading notes.',
    labels: defaultLaSpheresLabels(),
    columns: defaultLaSpheresColumns(),
    rows: defaultLaSpheresRows(),
  };
}
function normalizeLaSpheresText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeLaSpheresLabels(raw) {
  const base = defaultLaSpheresLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeLaSpheresColumns(raw) {
  const base = defaultLaSpheresColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeLaSpheresRows(raw) {
  const base = defaultLaSpheresRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  return base.map((fallback, index) => {
    const item = raw[index] || {};
    return {
      id: caliperToken(item && item.id, fallback.id),
      label: caliperCleanText(item && item.label, fallback.label),
    };
  });
}
function normalizeLaSpheresSheet(raw) {
  const base = defaultLaSpheresSheet();
  const src = raw || {};
  return {
    formKey: LASP_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: caliperCleanText(src.subtitle, base.subtitle),
    organization: caliperCleanText(src.organization, base.organization),
    purpose: normalizeLaSpheresText(src.purpose, base.purpose),
    procedure: normalizeLaSpheresText(src.procedure, base.procedure),
    acceptance: normalizeLaSpheresText(src.acceptance, base.acceptance),
    frequency: normalizeLaSpheresText(src.frequency, base.frequency),
    references: normalizeLaSpheresText(src.references, base.references),
    notesPrompt: normalizeLaSpheresText(src.notesPrompt, base.notesPrompt),
    labels: normalizeLaSpheresLabels(src.labels),
    columns: normalizeLaSpheresColumns(src.columns),
    rows: normalizeLaSpheresRows(src.rows),
  };
}
function laspTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === LASP_FORM_ID;
  }) || null;
}
function laspSheetDefinition() {
  const saved = laspTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === LASP_FORM_ID) return normalizeLaSpheresSheet(def);
  return defaultLaSpheresSheet();
}
function sheetForLaSpheres(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeLaSpheresSheet(data.sheet);
  return laspSheetDefinition();
}
function laspDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === LASP_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankLaSpheresRow() {
  return { weight: '', pf: '' };
}
function laspNumber(value) {
  const n = Number(String(value == null ? '' : value).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}
function laspBallPf(weight) {
  const n = laspNumber(weight);
  if (n == null) return '';
  return n >= LASP_MASS_MIN && n <= LASP_MASS_MAX ? 'P' : 'F';
}
function laspTotals(data) {
  const sheet = sheetForLaSpheres(data);
  let mass = 0;
  let count = 0;
  (sheet.rows || []).forEach(def => {
    const row = (data && data.rows && data.rows[def.id]) || {};
    const n = laspNumber(row.weight);
    if (n == null) return;
    mass += n;
    count += 1;
  });
  return {
    totalMass: count ? String(Math.round(mass * 10) / 10) : '',
    sphereCount: count ? String(count) : '',
  };
}
function laspDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const rows = {};
  ((sheet && sheet.rows) || defaultLaSpheresRows()).forEach(row => { rows[row.id] = blankLaSpheresRow(); });
  return {
    reason: '',
    date: today,
    balance: '',
    previous: isoDay(proc && proc.lastCompletedAt) || '',
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    signature: '',
    notes: '',
    totalMass: '',
    sphereCount: '',
    rows: rows,
  };
}
function laspDataFrom(raw, eq, proc, sheet) {
  const active = sheet || laspSheetDefinition();
  const base = laspDefaults(eq, proc, active);
  const src = raw || {};
  const rows = {};
  (active.rows || []).forEach(def => {
    rows[def.id] = Object.assign(blankLaSpheresRow(), (src.rows && src.rows[def.id]) || {});
  });
  return Object.assign(base, src, { rows: rows });
}
function laspParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function laspPf(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-lasp-key="pf">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function laspWeightCell(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-lasp-key="weight" type="text" inputmode="decimal" value="' + escapeHtml(value || '') + '" autocomplete="off" oninput="r18_laspCheckBall(this)" />';
}
function laspHalfTable(defs, data, readonly, cols) {
  let body = '';
  defs.forEach(def => {
    const row = (data.rows && data.rows[def.id]) || blankLaSpheresRow();
    body += '<tr data-lasp-row="' + escapeHtml(def.id) + '">' +
      '<td class="r18-row-label">' + escapeHtml(def.label) + '</td>' +
      '<td>' + laspWeightCell('lasp-' + def.id + '-weight', row.weight, readonly) + '</td>' +
      '<td>' + laspPf('lasp-' + def.id + '-pf', row.pf, readonly) + '</td></tr>';
  });
  const head = '<tr><th>' + escapeHtml(cols.ball) + '</th><th>' + escapeHtml(cols.weight) + '</th><th>' + escapeHtml(cols.pf) + '</th></tr>';
  return '<table class="r18-cal-table" style="min-width:0;width:auto;flex:1"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
}
function laspTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  const rows = sheet.rows || [];
  const left = rows.slice(0, 6);
  const right = rows.slice(6, 12);
  const totals = laspTotals(data);
  const totalShown = data.totalMass || totals.totalMass;
  const countShown = data.sphereCount || totals.sphereCount;
  const summary = '<div class="r18-paper-grid" style="margin-top:10px">' +
    '<label class="r18-paper-field"><span>' + escapeHtml(sheet.labels.totalMass) + '</span><div class="r18-paper-value" id="lasp-total">' + escapeHtml(totalShown || '\u2014') + '</div></label>' +
    '<label class="r18-paper-field"><span>' + escapeHtml(sheet.labels.sphereCount) + '</span><div class="r18-paper-value" id="lasp-count">' + escapeHtml(countShown || '\u2014') + '</div></label></div>';
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.log) + '</div>' +
    '<div class="r18-cal-table-wrap" style="min-width:0"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start">' +
    laspHalfTable(left, data, readonly, cols) + laspHalfTable(right, data, readonly, cols) +
    '</div></div>' + summary;
}
function laspFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForLaSpheres(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveLaSpheresForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="lasp-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="lasp-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveLaSpheresRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="lasp-save-complete" onclick="r18_saveLaSpheresForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="lasp-save-progress" onclick="r18_saveLaSpheresForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="lasp-save-complete" onclick="r18_saveLaSpheresForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-lasp-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="lasp-export-pdf" onclick="r18_exportLaSpheresPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editLaSpheresRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editLaSpheresSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="lasp-paper">' +
    '<div class="r18-paper-title" id="lasp-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.reason, 'lasp-reason', data.reason, 'text', readonly) +
    paperField(labels.date, 'lasp-date', data.date, 'date', readonly) +
    paperField(labels.balance, 'lasp-balance', data.balance, 'text', readonly) +
    paperField(labels.previous, 'lasp-previous', data.previous, 'date', readonly) +
    paperField(labels.nextDue, 'lasp-next', data.nextDue, 'date', readonly) +
    paperField(labels.verifiedBy, 'lasp-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'lasp-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'lasp-approved-date', data.approvedDate, 'date', readonly) +
    paperField(labels.signature, 'lasp-signature', data.signature, 'text', readonly) + '</div>' +
    laspParagraph(labels.purpose, sheet.purpose) +
    laspParagraph(labels.procedure, sheet.procedure) +
    laspParagraph(labels.acceptance, sheet.acceptance) +
    laspTableHtml(sheet, data, readonly) +
    laspParagraph(labels.frequency, sheet.frequency) +
    laspParagraph(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.remarks) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-lasp-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openLaSpheresForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || laspDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeLaSpheresSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : laspSheetDefinition()));
  const data = laspDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(laspFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-lasp-form');
      if (root && document.getElementById('lasp-inspector')) root._initial = JSON.stringify(readLaSpheresForm());
    },
  });
}
function readLaSpheresForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  document.querySelectorAll('#r18-lasp-form [data-lasp-row]').forEach(tr => {
    const id = tr.getAttribute('data-lasp-row');
    const row = blankLaSpheresRow();
    tr.querySelectorAll('[data-lasp-key]').forEach(el => { row[el.getAttribute('data-lasp-key')] = String(el.value || '').trim(); });
    rows[id] = row;
  });
  const live = {
    reason: v('lasp-reason'),
    date: v('lasp-date'),
    balance: v('lasp-balance'),
    previous: v('lasp-previous'),
    nextDue: v('lasp-next'),
    inspector: v('lasp-inspector'),
    approvedBy: v('lasp-approved'),
    approvedDate: v('lasp-approved-date'),
    signature: v('lasp-signature'),
    notes: v('lasp-notes'),
    rows: rows,
  };
  const totals = laspTotals(live);
  live.totalMass = totals.totalMass;
  live.sphereCount = totals.sphereCount;
  return live;
}
function laspRowStarted(row) {
  return !!(row && (String(row.weight || '').trim() || String(row.pf || '').trim()));
}
function laspCompleteError(data) {
  const sheet = data.sheet ? normalizeLaSpheresSheet(data.sheet) : laspSheetDefinition();
  if (!data.inspector) return 'Enter who verified this charge.';
  if (!data.date) return 'Enter the date.';
  if (!data.nextDue) return 'Enter the next due date.';
  const defs = sheet.rows || [];
  let any = false;
  for (let i = 0; i < defs.length; i++) {
    const row = (data.rows || {})[defs[i].id] || {};
    if (!laspRowStarted(row)) continue;
    if (laspNumber(row.weight) == null) return 'Enter the weight for ' + (defs[i].label || ('ball ' + (i + 1))) + '.';
    if (row.pf !== 'P' && row.pf !== 'F') return 'Mark Pass or Fail for ' + (defs[i].label || ('ball ' + (i + 1))) + '.';
    any = true;
  }
  if (!any) return 'Weigh at least one steel sphere.';
  return '';
}
function laspHasEntry(data) {
  if (data.inspector || data.reason || data.balance || data.notes) return true;
  const sheet = data.sheet ? normalizeLaSpheresSheet(data.sheet) : laspSheetDefinition();
  return (sheet.rows || []).some(def => laspRowStarted((data.rows || {})[def.id]));
}
function laspResult(data) {
  const sheet = data && data.sheet ? normalizeLaSpheresSheet(data.sheet) : laspSheetDefinition();
  for (const def of sheet.rows || []) {
    const row = (data.rows || {})[def.id] || {};
    if (!laspRowStarted(row)) continue;
    if (row.pf === 'F' || laspBallPf(row.weight) === 'F') return 'fail';
  }
  return 'pass';
}
function currentLaSpheresDataFromStore() {
  const stored = document.getElementById('r18-lasp-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentLaSpheresData() {
  if (document.getElementById('lasp-inspector')) {
    const live = readLaSpheresForm();
    const stored = currentLaSpheresDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentLaSpheresDataFromStore();
}
function laspRefreshTotals() {
  const totals = laspTotals(readLaSpheresForm());
  const mass = document.getElementById('lasp-total');
  const count = document.getElementById('lasp-count');
  if (mass) mass.textContent = totals.totalMass || '\u2014';
  if (count) count.textContent = totals.sphereCount || '\u2014';
}
window.r18_laspCheckBall = (el) => {
  const tr = el && el.closest ? el.closest('[data-lasp-row]') : null;
  if (!tr) return;
  const wt = tr.querySelector('[data-lasp-key="weight"]');
  const pf = tr.querySelector('[data-lasp-key="pf"]');
  if (wt && pf && !pf.disabled) {
    const mark = laspBallPf(wt.value);
    if (mark) pf.value = mark;
    else if (!String(wt.value || '').trim()) pf.value = '';
  }
  laspRefreshTotals();
};
function laspPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'LA-Abrasion-Steel-Spheres-' + day + '.pdf';
}
function writeLaSpheresPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.2, 0.5);
  const sheet = sheetForLaSpheres(data);
  const labels = sheet.labels;
  r18PdfResetStroke(doc);
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize(pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  center(sheet.subtitle, 11);
  center(sheet.organization, 10);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.reason, data.reason, labels.date, data.date, ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.balance, data.balance, labels.previous, r18PdfDate(data.previous), ensure);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.nextDue, data.nextDue, labels.verifiedBy, data.inspector, ensure);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.4, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.6, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.85, pos.y);
  else doc.line(left + 4.85, pos.y, left + 7.1, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.signature) + ':', left, pos.y);
  if (data.signature) doc.text(pdfSafe(data.signature), left + 1.05, pos.y);
  else doc.line(left + 1.05, pos.y, left + 4.2, pos.y);
  pos.y += 0.22;
  block(labels.purpose, sheet.purpose);
  block(labels.procedure, sheet.procedure);
  block(labels.acceptance, sheet.acceptance);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += R18_PDF_GAP;
  const headers = [sheet.columns.ball, sheet.columns.weight, sheet.columns.pf, sheet.columns.ball, sheet.columns.weight, sheet.columns.pf];
  const cols = [1.35, 1.15, 1.0, 1.35, 1.15, 1.4];
  const leftRows = (sheet.rows || []).slice(0, 6);
  const rightRows = (sheet.rows || []).slice(6, 12);
  const tableRows = leftRows.map((def, index) => {
    const leftRow = (data.rows && data.rows[def.id]) || {};
    const rightDef = rightRows[index] || { label: '', id: '' };
    const rightRow = (data.rows && data.rows[rightDef.id]) || {};
    return [
      def.label || '',
      leftRow.weight || '',
      leftRow.pf || '',
      rightDef.label || '',
      rightRow.weight || '',
      rightRow.pf || '',
    ];
  });
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: 0.32, rowH: 0.28 });
  pos.y += R18_PDF_GAP;
  const totals = laspTotals(data);
  pos.y = r18PdfPair(doc, left, pos.y, width, labels.totalMass, data.totalMass || totals.totalMass, labels.sphereCount, data.sphereCount || totals.sphereCount, ensure);
  block(labels.frequency, sheet.frequency);
  block(labels.references, sheet.references);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.remarks), left, pos.y);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  return doc;
}
window.r18_leaveLaSpheresForm = (equipmentId, back) => {
  const root = document.getElementById('r18-lasp-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readLaSpheresForm()) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveLaSpheresForm = async (mode) => {
  const root = document.getElementById('r18-lasp-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readLaSpheresForm();
  data.sheet = sheetForLaSpheres(currentLaSpheresDataFromStore());
  if (mode === 'complete') {
    const err = laspCompleteError(data);
    if (err) return toast(err);
  } else if (!laspHasEntry(data)) {
    return toast('Enter the verifier or a sphere weight before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? laspResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: LASP_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'la-spheres' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'lasp-save-complete' : 'lasp-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readLaSpheresForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editLaSpheresRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openLaSpheresForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveLaSpheresRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('lasp-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportLaSpheresPdf = async () => {
  const data = currentLaSpheresData();
  if (!data) return;
  const btn = document.getElementById('lasp-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeLaSpheresPdf(data).save(laspPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function laspFormLibraryCard() {
  const saved = laspTemplateRecord();
  const sheet = laspSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">LA abrasion steel spheres</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 12 balls' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">Steel spheres / steel balls open this sheet. Edit the wording when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editLaSpheresSheet()">Edit form</button></div></div>';
}
function laspEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setLaspEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function laspEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintLaSpheresSheetEditor(sheet) {
  const rows = document.getElementById('r18-lasp-rows');
  if (!rows) return;
  rows.innerHTML = (sheet.rows || []).map((row, index) =>
    '<div class="r18-fb-field lasp-line"><div class="r18-fb-top">' +
    '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Ball ' + (index + 1) + '</div><input class="input w-full lasp-line-label" value="' + escapeHtml(row.label || '') + '"></label>' +
    '</div><input type="hidden" class="lasp-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
  ).join('');
}
function readLaSpheresSheetEditor() {
  const rows = [];
  document.querySelectorAll('#r18-lasp-rows .lasp-line').forEach(el => {
    rows.push({
      id: (el.querySelector('.lasp-line-id') || {}).value || '',
      label: (el.querySelector('.lasp-line-label') || {}).value || '',
    });
  });
  const label = (id) => laspEditorValue(id).trim();
  return {
    formKey: LASP_FORM_ID,
    title: laspEditorValue('lasp-sheet-title'),
    subtitle: laspEditorValue('lasp-sheet-sub'),
    organization: laspEditorValue('lasp-sheet-org'),
    purpose: laspEditorValue('lasp-purpose'),
    procedure: laspEditorValue('lasp-procedure'),
    acceptance: laspEditorValue('lasp-acceptance'),
    frequency: laspEditorValue('lasp-frequency'),
    references: laspEditorValue('lasp-references'),
    notesPrompt: laspEditorValue('lasp-notes-prompt'),
    labels: {
      reason: label('lasp-lab-reason'),
      date: label('lasp-lab-date'),
      balance: label('lasp-lab-balance'),
      previous: label('lasp-lab-previous'),
      nextDue: label('lasp-lab-next'),
      verifiedBy: label('lasp-lab-verified'),
      approved: label('lasp-lab-approved'),
      approvedDate: label('lasp-lab-approved-date'),
      signature: label('lasp-lab-signature'),
      purpose: label('lasp-lab-purpose'),
      procedure: label('lasp-lab-procedure'),
      acceptance: label('lasp-lab-acceptance'),
      log: label('lasp-lab-log'),
      totalMass: label('lasp-lab-total'),
      sphereCount: label('lasp-lab-count'),
      remarks: label('lasp-lab-remarks'),
      frequency: label('lasp-lab-frequency'),
      references: label('lasp-lab-references'),
    },
    columns: {
      ball: label('lasp-col-ball'),
      weight: label('lasp-col-weight'),
      pf: label('lasp-col-pf'),
    },
    rows: rows,
  };
}
function laspSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-lasp-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">LA steel spheres sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time steel spheres are verified. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreLaSpheresSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeLaSpheresSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="lasp-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-sheet-sub', 'Subtitle', sheet.subtitle) + laspEditorLabel('lasp-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-reason', 'Reason', labels.reason) + laspEditorLabel('lasp-lab-date', 'Date', labels.date) + laspEditorLabel('lasp-lab-balance', 'Balance', labels.balance) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-previous', 'Previous', labels.previous) + laspEditorLabel('lasp-lab-next', 'Next due', labels.nextDue) + laspEditorLabel('lasp-lab-verified', 'Verified by', labels.verifiedBy) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-approved', 'Approved', labels.approved) + laspEditorLabel('lasp-lab-approved-date', 'Date approved', labels.approvedDate) + laspEditorLabel('lasp-lab-signature', 'Signature', labels.signature) + '</div></div>' +
    area('lasp-purpose', 'Purpose', sheet.purpose) +
    area('lasp-procedure', 'Procedure', sheet.procedure) +
    area('lasp-acceptance', 'Acceptance', sheet.acceptance) +
    '<div class="text-sm font-medium ink mt-4">Log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-log', 'Log heading', labels.log) + laspEditorLabel('lasp-col-ball', 'Ball column', cols.ball) + laspEditorLabel('lasp-col-weight', 'Weight column', cols.weight) + laspEditorLabel('lasp-col-pf', 'Pass / Fail', cols.pf) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-total', 'Total charge mass', labels.totalMass) + laspEditorLabel('lasp-lab-count', 'Spheres used', labels.sphereCount) + laspEditorLabel('lasp-lab-remarks', 'Remarks heading', labels.remarks) + '</div></div>' +
    '<div id="r18-lasp-rows"></div>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + laspEditorLabel('lasp-lab-frequency', 'Frequency heading', labels.frequency) + laspEditorLabel('lasp-lab-references', 'References heading', labels.references) + '</div></div>' +
    area('lasp-frequency', 'Frequency', sheet.frequency) +
    area('lasp-references', 'References', sheet.references) +
    area('lasp-notes-prompt', 'Sentence above the remarks', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveLaSpheresSheet()">Save form</button></div></div>';
}
window.r18_editLaSpheresSheet = () => {
  const open = document.getElementById('r18-lasp-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readLaSpheresForm()) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    laspSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else laspSheetReturn = null;
  const sheet = laspSheetDefinition();
  showModal(laspSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintLaSpheresSheetEditor(sheet) });
};
window.r18_restoreLaSpheresSheet = () => {
  const sheet = defaultLaSpheresSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setLaspEditorValue('lasp-sheet-title', sheet.title);
  setLaspEditorValue('lasp-sheet-sub', sheet.subtitle);
  setLaspEditorValue('lasp-sheet-org', sheet.organization);
  setLaspEditorValue('lasp-purpose', sheet.purpose);
  setLaspEditorValue('lasp-procedure', sheet.procedure);
  setLaspEditorValue('lasp-acceptance', sheet.acceptance);
  setLaspEditorValue('lasp-frequency', sheet.frequency);
  setLaspEditorValue('lasp-references', sheet.references);
  setLaspEditorValue('lasp-notes-prompt', sheet.notesPrompt);
  setLaspEditorValue('lasp-lab-reason', labels.reason);
  setLaspEditorValue('lasp-lab-date', labels.date);
  setLaspEditorValue('lasp-lab-balance', labels.balance);
  setLaspEditorValue('lasp-lab-previous', labels.previous);
  setLaspEditorValue('lasp-lab-next', labels.nextDue);
  setLaspEditorValue('lasp-lab-verified', labels.verifiedBy);
  setLaspEditorValue('lasp-lab-approved', labels.approved);
  setLaspEditorValue('lasp-lab-approved-date', labels.approvedDate);
  setLaspEditorValue('lasp-lab-signature', labels.signature);
  setLaspEditorValue('lasp-lab-purpose', labels.purpose);
  setLaspEditorValue('lasp-lab-procedure', labels.procedure);
  setLaspEditorValue('lasp-lab-acceptance', labels.acceptance);
  setLaspEditorValue('lasp-lab-log', labels.log);
  setLaspEditorValue('lasp-lab-total', labels.totalMass);
  setLaspEditorValue('lasp-lab-count', labels.sphereCount);
  setLaspEditorValue('lasp-lab-remarks', labels.remarks);
  setLaspEditorValue('lasp-lab-frequency', labels.frequency);
  setLaspEditorValue('lasp-lab-references', labels.references);
  setLaspEditorValue('lasp-col-ball', cols.ball);
  setLaspEditorValue('lasp-col-weight', cols.weight);
  setLaspEditorValue('lasp-col-pf', cols.pf);
  paintLaSpheresSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeLaSpheresSheetEditor = () => {
  const back = laspSheetReturn;
  laspSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveLaSpheresSheet = async () => {
  const draft = readLaSpheresSheetEditor();
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!draft.rows.length) return toast('Keep the twelve steel-ball lines.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = laspTemplateRecord();
  const sheet = normalizeLaSpheresSheet(draft);
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'LA abrasion steel spheres',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!laspTemplateRecord()) upsertById(state.formTemplates, row);
  toast('LA steel spheres form saved');
  const back = laspSheetReturn;
  laspSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- TAMPING ROD VERIFICATION (AASHTO T 19) ---------- */
let tampSheetReturn = null;
function defaultTampLabels() {
  return {
    documentTitle: 'Document Title',
    date: 'Date of Last Verification',
    nextDue: 'Next Due Date',
    inspector: 'Inspector',
    approved: 'Approved By',
    approvedDate: 'Date Approved',
    calipers: 'Calipers',
    signature: 'Signature',
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Verification Method',
    procedure: 'Procedure',
    log: 'Tamping Rod Verification Log',
    responsibilities: 'Responsibilities',
    frequency: 'Frequency',
    references: 'References',
    notes: 'Notes',
  };
}
function defaultTampColumns() {
  return {
    serial: 'Serial Number',
    diameter: 'Diameter, 16mm',
    length: 'Length, 600mm',
    initials: 'Initials',
    pf: 'Pass/Fail',
  };
}
function defaultTampSections() {
  return [
    { id: 'prep', heading: 'Preparation', steps: [
      'Clean the tamping rod thoroughly to remove any debris, rust, or residue that may affect verification accuracy.',
      'Ensure the rod is free from visible damage or distortion before measurement.',
    ] },
    { id: 'measure', heading: 'Measurement', steps: [
      'Use a calibrated caliper or tape measure to measure the diameter of the tamping rod at multiple points along its length (minimum of three points, evenly distributed). Record the average diameter (mm) and maximum diameter (mm).',
      'Measure the length of the tamping rod from end to end (minimum of three points, if applicable, to check for straightness). Record the average length (mm) and maximum length (mm).',
      'Ensure measurements meet AASHTO specifications (e.g., 16 mm diameter \u00b1 tolerance, 600 mm length \u00b1 tolerance, as per standards like AASHTO T 19).',
    ] },
    { id: 'visual', heading: 'Visual Inspection', steps: [
      'Visually inspect the tamping rod for bends, dents, wear, corrosion, or deformation.',
      'Check for any irregularities that could impact compaction uniformity or accuracy.',
      'Record any visible defects or anomalies in the verification log.',
    ] },
    { id: 'accept', heading: 'Acceptance Criteria', steps: [
      'Tamping rods are acceptable if:',
      'Diameter and length measurements are within AASHTO tolerances (e.g., 16 mm \u00b1 0.5 mm for diameter, 600 mm \u00b1 2 mm for length, or as specified in the standard).',
      'No visible bends, dents, wear, or deformation are present.',
      'Reject rods that fail these criteria and flag for repair or replacement.',
    ] },
    { id: 'docs', heading: 'Documentation', steps: [
      'Record verification results in the Tamping Rod Verification Log below.',
      'Note any repairs, replacements, or deviations from standards.',
      'Obtain supervisor approval for verified rods.',
    ] },
  ];
}
const TAMP_MAX_RODS = 24;
function defaultTampRows() {
  const list = [];
  for (let i = 1; i <= 8; i++) list.push({ id: 'r' + i });
  return list;
}
function defaultTampSheet() {
  return {
    formKey: TAMP_FORM_ID,
    title: 'Tamping Rod Verification Form (AASHTO T 19)',
    subtitle: '',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual Verification of Tamping Rods',
    purpose: 'This form documents the annual verification of tamping rods used for compacting aggregates or soils in testing procedures, ensuring compliance with AASHTO T 19 (for aggregates), or other applicable standards.',
    scope: 'This form applies to all tamping rods maintained by the Delaware DOT Materials and Research Section for compaction testing of aggregates or soils, including those with standard dimensions (e.g., 16 mm diameter, 600 mm length).',
    method: 'Measurement (Diameter and Length): Use a calibrated caliper or tape measure to measure the diameter (mm) and length (mm) of the tamping rod at multiple points (minimum of three per dimension). Record average and maximum values in millimeters (mm).\nVisual Inspection: Visually inspect the tamping rod for bends, dents, wear, or other damage that could affect compaction accuracy.',
    responsibilities: 'Inspector: Conduct the verification, record measurements, and document results.\nSupervisor: Review and approve the verification log, ensuring compliance with AASHTO standards.',
    frequency: 'Perform this verification annually or as required by AASHTO T 19, or departmental policies.',
    references: 'AASHTO T 19, \u201cStandard Method of Test for Bulk Density (\u2018Unit Weight\u2019) and Voids in Aggregate.\u201d',
    notesPrompt: 'Immediately replace or repair any tamping rods that fail verification to ensure testing accuracy. Document any rods removed from or added to service in the section below.',
    labels: defaultTampLabels(),
    columns: defaultTampColumns(),
    sections: defaultTampSections(),
    rows: defaultTampRows(),
  };
}
function normalizeTampText(value, fallback) {
  if (value == null) return fallback;
  return String(value).replace(/<[^>]+>/g, '').trim();
}
function normalizeTampLabels(raw) {
  const base = defaultTampLabels();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeTampColumns(raw) {
  const base = defaultTampColumns();
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  Object.keys(base).forEach(key => { out[key] = caliperCleanText(src[key], base[key]); });
  return out;
}
function normalizeTampSections(raw) {
  const base = defaultTampSections();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function normalizeTampRows(raw) {
  const base = defaultTampRows();
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, TAMP_MAX_RODS).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : base;
}
function normalizeTampSheet(raw) {
  const base = defaultTampSheet();
  const src = raw || {};
  return {
    formKey: TAMP_FORM_ID,
    title: caliperCleanText(src.title, base.title),
    subtitle: src.subtitle == null ? base.subtitle : caliperCleanText(src.subtitle, ''),
    organization: caliperCleanText(src.organization, base.organization),
    documentTitle: caliperCleanText(src.documentTitle, base.documentTitle),
    purpose: normalizeTampText(src.purpose, base.purpose),
    scope: normalizeTampText(src.scope, base.scope),
    method: normalizeTampText(src.method, base.method),
    responsibilities: normalizeTampText(src.responsibilities, base.responsibilities),
    frequency: normalizeTampText(src.frequency, base.frequency),
    references: normalizeTampText(src.references, base.references),
    notesPrompt: normalizeTampText(src.notesPrompt, base.notesPrompt),
    labels: normalizeTampLabels(src.labels),
    columns: normalizeTampColumns(src.columns),
    sections: normalizeTampSections(src.sections),
    rows: normalizeTampRows(src.rows),
  };
}
function tampTemplateRecord() {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === TAMP_FORM_ID;
  }) || null;
}
function tampSheetDefinition() {
  const saved = tampTemplateRecord();
  const def = saved ? definitionObject(saved) : null;
  if (def && def.formKey === TAMP_FORM_ID) return normalizeTampSheet(def);
  return defaultTampSheet();
}
function sheetForTamp(data) {
  if (data && data.sheet && Array.isArray(data.sheet.rows) && data.sheet.rows.length) return normalizeTampSheet(data.sheet);
  return tampSheetDefinition();
}
function tampDraft(procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === TAMP_FORM_ID && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function blankTampRow() {
  return { serial: '', diameter: '', length: '', initials: '', pf: '' };
}
function tampRowIds(sheet, src) {
  const order = src && Array.isArray(src.rowOrder) ? src.rowOrder : null;
  if (order && order.length) {
    const seen = {};
    const ids = [];
    order.slice(0, TAMP_MAX_RODS).forEach((id, index) => {
      let key = caliperToken(id, 'r' + (index + 1));
      while (seen[key]) key = key + 'x';
      seen[key] = true;
      ids.push(key);
    });
    return ids;
  }
  return ((sheet && sheet.rows) || defaultTampRows()).map(row => row.id);
}
function tampDefaults(eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const ids = tampRowIds(sheet, null);
  const rows = {};
  ids.forEach(id => { rows[id] = blankTampRow(); });
  return {
    date: today,
    nextDue: next,
    inspector: viewerName(),
    approvedBy: '',
    approvedDate: '',
    calipers: '',
    signature: '',
    notes: '',
    rows: rows,
    rowOrder: ids,
  };
}
function tampDataFrom(raw, eq, proc, sheet) {
  const active = sheet || tampSheetDefinition();
  const base = tampDefaults(eq, proc, active);
  const src = raw || {};
  const ids = tampRowIds(active, src);
  const rows = {};
  ids.forEach(id => {
    rows[id] = Object.assign(blankTampRow(), (src.rows && src.rows[id]) || {});
  });
  return Object.assign(base, src, { rows: rows, rowOrder: ids });
}
function tampParagraph(label, text) {
  const body = String(text || '').split(/\n/).map(line => '<p>' + escapeHtml(line) + '</p>').join('');
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><div class="r18-note">' + body + '</div>';
}
function tampBullets(label, text) {
  const items = String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean);
  return '<div class="r18-paper-h">' + escapeHtml(label) + '</div><ul class="r18-paper-steps r18-sieve-steps">' +
    items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
}
function tampSectionsHtml(sheet) {
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div><ol class="r18-paper-steps">' + items + '</ol>';
}
function tampCell(id, key, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  return '<input class="r18-cell-input" id="' + id + '" data-tamp-key="' + key + '" type="text" value="' + escapeHtml(value || '') + '" autocomplete="off" />';
}
function tampPf(id, value, readonly) {
  if (readonly) return escapeHtml(value || '');
  const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
  return '<select class="r18-cell-select" id="' + id + '" data-tamp-key="pf">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
}
function tampRowHtml(id, row, readonly) {
  const r = row || blankTampRow();
  const cell = (key) => tampCell('tamp-' + id + '-' + key, key, r[key], readonly);
  return '<tr data-tamp-row="' + escapeHtml(id) + '">' +
    '<td>' + cell('serial') + '</td>' +
    '<td>' + cell('diameter') + '</td>' +
    '<td>' + cell('length') + '</td>' +
    '<td>' + cell('initials') + '</td>' +
    '<td>' + tampPf('tamp-' + id + '-pf', r.pf, readonly) + '</td></tr>';
}
function tampTableHtml(sheet, data, readonly) {
  const cols = sheet.columns;
  const labels = sheet.labels;
  const ids = tampRowIds(sheet, data);
  const body = ids.map(id => tampRowHtml(id, (data.rows && data.rows[id]) || blankTampRow(), readonly)).join('');
  const tools = '<div class="r18-paper-grid" style="margin-bottom:10px">' +
    paperField(labels.calipers, 'tamp-calipers', data.calipers, 'text', readonly) + '</div>';
  const head = '<tr><th>' + escapeHtml(cols.serial) + '</th><th>' + escapeHtml(cols.diameter) + '</th><th>' + escapeHtml(cols.length) + '</th><th>' + escapeHtml(cols.initials) + '</th><th>' + escapeHtml(cols.pf) + '</th></tr>';
  const add = readonly ? '' : '<button type="button" class="btn btn-ghost text-xs mt-2" id="tamp-add-rod" onclick="r18_addTampRod()">+ Add rod</button>';
  return '<div class="r18-paper-h">' + escapeHtml(labels.log) + '</div>' + tools +
    '<div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody id="tamp-log-body">' + body + '</tbody></table></div>' + add;
}
window.r18_addTampRod = () => {
  const body = document.getElementById('tamp-log-body');
  if (!body) return;
  const trs = body.querySelectorAll('[data-tamp-row]');
  if (trs.length >= TAMP_MAX_RODS) return toast('This log holds ' + TAMP_MAX_RODS + ' rods.');
  const used = {};
  trs.forEach(tr => { used[tr.getAttribute('data-tamp-row')] = true; });
  let n = trs.length + 1;
  while (used['r' + n]) n += 1;
  body.insertAdjacentHTML('beforeend', tampRowHtml('r' + n, blankTampRow(), false));
  const first = document.getElementById('tamp-r' + n + '-serial');
  if (first && typeof first.focus === 'function') first.focus();
};
function tampFormHtml(eq, proc, data, opts) {
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = sheetForTamp(data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_leaveTampForm('" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="tamp-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approved) + '</span><input class="r18-paper-input" id="tamp-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_approveTampRecord(\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="tamp-save-complete" onclick="r18_saveTampForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="tamp-save-progress" onclick="r18_saveTampForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="tamp-save-complete" onclick="r18_saveTampForm(\'complete\')">Save and Complete</button></div>');
  return '<div class="p-5" id="r18-tamp-form" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="tamp-export-pdf" onclick="r18_exportTampPdf()">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editTampRecord(\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_editTampSheet()">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="tamp-paper">' +
    '<div class="r18-paper-title" id="tamp-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    (sheet.subtitle ? '<div class="r18-paper-sub">' + escapeHtml(sheet.subtitle) + '</div>' : '') +
    '<div class="r18-paper-sub">' + escapeHtml(sheet.organization) + '</div>' +
    '<div class="r18-paper-sub" style="margin-bottom:12px">' + escapeHtml(sheet.documentTitle) + '</div>' +
    '<div class="r18-paper-grid">' +
    paperField(labels.date, 'tamp-date', data.date, 'date', readonly) +
    paperField(labels.nextDue, 'tamp-next', data.nextDue, 'date', readonly) +
    paperField(labels.inspector, 'tamp-inspector', data.inspector, 'text', readonly) +
    paperField(labels.approved, 'tamp-approved', data.approvedBy, 'text', readonly) +
    paperField(labels.approvedDate, 'tamp-approved-date', data.approvedDate, 'date', readonly) +
    paperField(labels.signature, 'tamp-signature', data.signature, 'text', readonly) + '</div>' +
    tampParagraph(labels.purpose, sheet.purpose) +
    tampParagraph(labels.scope, sheet.scope) +
    tampBullets(labels.method, sheet.method) +
    tampSectionsHtml(sheet) +
    tampTableHtml(sheet, data, readonly) +
    tampBullets(labels.responsibilities, sheet.responsibilities) +
    tampBullets(labels.frequency, sheet.frequency) +
    tampBullets(labels.references, sheet.references) +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div><div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.notesPrompt) + '</div>' + notes +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-tamp-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function openTampForm(proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || tampDraft(proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = normalizeTampSheet((complete && bag && bag.sheet) ? bag.sheet : (complete ? null : tampSheetDefinition()));
  const data = tampDataFrom(bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(tampFormHtml(eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-tamp-form');
      if (root && document.getElementById('tamp-inspector')) root._initial = JSON.stringify(readTampForm());
    },
  });
}
function readTampForm() {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const rows = {};
  const order = [];
  document.querySelectorAll('#r18-tamp-form [data-tamp-row]').forEach(tr => {
    const id = tr.getAttribute('data-tamp-row');
    const row = blankTampRow();
    tr.querySelectorAll('[data-tamp-key]').forEach(el => { row[el.getAttribute('data-tamp-key')] = String(el.value || '').trim(); });
    rows[id] = row;
    order.push(id);
  });
  return {
    date: v('tamp-date'),
    nextDue: v('tamp-next'),
    inspector: v('tamp-inspector'),
    approvedBy: v('tamp-approved'),
    approvedDate: v('tamp-approved-date'),
    calipers: v('tamp-calipers'),
    signature: v('tamp-signature'),
    notes: v('tamp-notes'),
    rows: rows,
    rowOrder: order,
  };
}
function tampRowStarted(row) {
  return !!(row && ['serial', 'diameter', 'length', 'initials', 'pf'].some(key => String(row[key] || '').trim()));
}
function tampFilledRows(data) {
  const ids = Array.isArray(data && data.rowOrder) && data.rowOrder.length ? data.rowOrder : Object.keys((data && data.rows) || {});
  return ids.map((id, index) => ({ index: index, row: ((data && data.rows) || {})[id] })).filter(item => tampRowStarted(item.row));
}
function tampCompleteError(data) {
  if (!data.inspector) return 'Enter the inspector.';
  if (!data.date) return 'Enter the date of last verification.';
  if (!data.nextDue) return 'Enter the next due date.';
  const filled = tampFilledRows(data);
  if (!filled.length) return 'Fill in at least one rod in the log.';
  for (let i = 0; i < filled.length; i++) {
    const row = filled[i].row;
    const line = 'log line ' + (filled[i].index + 1);
    if (!String(row.serial || '').trim()) return 'Enter the serial number on ' + line + '.';
    const pf = String(row.pf || '').trim().toUpperCase();
    if (pf !== 'P' && pf !== 'F') return 'Choose Pass or Fail for rod ' + String(row.serial).trim() + '.';
  }
  return '';
}
function tampHasEntry(data) {
  if (data.inspector || data.calipers || data.notes) return true;
  return tampFilledRows(data).length > 0;
}
function tampResult(data) {
  return tampFilledRows(data).some(item => String(item.row.pf || '').trim().toUpperCase() === 'F') ? 'fail' : 'pass';
}
function currentTampDataFromStore() {
  const stored = document.getElementById('r18-tamp-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function currentTampData() {
  if (document.getElementById('tamp-inspector')) {
    const live = readTampForm();
    const stored = currentTampDataFromStore();
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return currentTampDataFromStore();
}
function tampPdfName(data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return 'Tamping-Rod-Verification-' + day + '.pdf';
}
function writeTampPdf(data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.2, 0.5);
  const sheet = sheetForTamp(data);
  const labels = sheet.labels;
  r18PdfResetStroke(doc);
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(pdfSafe(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const block = (heading, text, bullet) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(heading) || ' ', left, pos.y);
    pos.y += 0.16;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    String(text || '').split(/\n/).map(line => line.trim()).filter(Boolean).forEach(line => {
      const lines = doc.splitTextToSize((bullet ? '\u2022 ' : '') + pdfSafe(line), width);
      pos.y = ensure(lines.length * 0.14 + 0.02);
      doc.text(lines, left, pos.y);
      pos.y += lines.length * 0.14 + 0.02;
    });
    pos.y += 0.03;
  };
  center(sheet.title, 14);
  if (sheet.subtitle) center(sheet.subtitle, 11);
  else pos.y += 0.2;
  center(sheet.organization, 10);
  center(sheet.documentTitle, 11);
  pos.y = ensure(0.34);
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.date) + ': ' + pdfSafe(r18PdfDate(data.date)) + '    ' + pdfSafe(labels.nextDue) + ': ' + pdfSafe(r18PdfDate(data.nextDue)), left, pos.y);
  pos.y += 0.2;
  doc.text(pdfSafe(labels.inspector) + ': ' + pdfSafe(data.inspector), left, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.approved) + ':', left, pos.y);
  if (data.approvedBy) doc.text(pdfSafe(data.approvedBy), left + 1.15, pos.y);
  else doc.line(left + 1.15, pos.y, left + 3.4, pos.y);
  doc.text(pdfSafe(labels.approvedDate) + ':', left + 3.6, pos.y);
  if (data.approvedDate) doc.text(pdfSafe(r18PdfDate(data.approvedDate)), left + 4.85, pos.y);
  else doc.line(left + 4.85, pos.y, left + 7.1, pos.y);
  pos.y += 0.22;
  doc.text(pdfSafe(labels.signature) + ':', left, pos.y);
  if (data.signature) doc.text(pdfSafe(data.signature), left + 1.05, pos.y);
  else doc.line(left + 1.05, pos.y, left + 4.2, pos.y);
  pos.y += 0.22;
  block(labels.purpose, sheet.purpose, false);
  block(labels.scope, sheet.scope, false);
  block(labels.method, sheet.method, true);
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.procedure), left, pos.y);
  pos.y += 0.16;
  (sheet.sections || []).forEach((section, index) => {
    pos.y = ensure(0.18);
    doc.setFont('times', 'bold');
    doc.setFontSize(10);
    r18PdfResetStroke(doc);
    doc.text((index + 1) + '. ' + pdfSafe(section.heading), left, pos.y);
    pos.y += 0.14;
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    (section.steps || []).forEach(step => {
      const lines = doc.splitTextToSize('\u2022 ' + pdfSafe(step), width - 0.2);
      pos.y = ensure(lines.length * 0.13 + 0.02);
      doc.text(lines, left + 0.16, pos.y);
      pos.y += lines.length * 0.13 + 0.02;
    });
  });
  pos.y += 0.06;
  pos.y = ensure(0.2);
  doc.setFont('times', 'bold');
  doc.setFontSize(11);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.log), left, pos.y);
  pos.y += 0.22;
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  r18PdfResetStroke(doc);
  doc.text(pdfSafe(labels.calipers) + ':', left, pos.y);
  if (data.calipers) doc.text(pdfSafe(data.calipers), left + 0.95, pos.y);
  else doc.line(left + 0.95, pos.y, left + 3.2, pos.y);
  pos.y += 0.2;
  const headers = [sheet.columns.serial, sheet.columns.diameter, sheet.columns.length, sheet.columns.initials, sheet.columns.pf];
  const cols = [2.0, 1.6, 1.6, 1.1, 1.1];
  const blank = () => ['', '', '', '', ''];
  const tableRows = r18PdfPadRows(tampRowIds(sheet, data).map(id => {
    const row = (data.rows && data.rows[id]) || {};
    return [row.serial || '', row.diameter || '', row.length || '', row.initials || '', row.pf || ''];
  }), R18_PDF_MIN_LOG_ROWS, blank);
  pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: cols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: 0.32, rowH: 0.26 });
  pos.y += 0.24;
  block(labels.responsibilities, sheet.responsibilities, true);
  block(labels.frequency, sheet.frequency, true);
  block(labels.references, sheet.references, true);
  block(labels.notes, sheet.notesPrompt, false);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  pos.y += R18_PDF_GAP;
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  return doc;
}
window.r18_leaveTampForm = (equipmentId, back) => {
  const root = document.getElementById('r18-tamp-form');
  const dirty = root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(readTampForm()) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_saveTampForm = async (mode) => {
  const root = document.getElementById('r18-tamp-form');
  if (!root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = readTampForm();
  data.sheet = sheetForTamp(currentTampDataFromStore());
  if (mode === 'complete') {
    const err = tampCompleteError(data);
    if (err) return toast(err);
  } else if (!tampHasEntry(data)) {
    return toast('Enter the inspector or a measurement before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? tampResult(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: TAMP_FORM_ID, status: mode === 'complete' ? 'complete' : 'draft', revision: 'tamping-rod' }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'tamp-save-complete' : 'tamp-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(readTampForm());
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_editTampRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  openTampForm(proc, eq, 'equipment', record, { editing: true });
};
window.r18_approveTampRecord = async (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById('tamp-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_exportTampPdf = async () => {
  const data = currentTampData();
  if (!data) return;
  const btn = document.getElementById('tamp-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeTampPdf(data).save(tampPdfName(data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function tampFormLibraryCard() {
  const saved = tampTemplateRecord();
  const sheet = tampSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Tamping rod verification</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + sheet.rows.length + ' log lines' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">A tamping rod opens this sheet. Edit the whole form when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editTampSheet()">Edit form</button></div></div>';
}
function tampEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setTampEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function tampEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function paintTampSheetEditor(sheet) {
  const sections = document.getElementById('r18-tamp-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full tamp-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampStep(' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampStep(' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeTampStep(' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field tamp-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full tamp-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampSection(' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampSection(' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeTampSection(' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addTampStep(' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="tamp-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  const rows = document.getElementById('r18-tamp-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field tamp-line"><div class="r18-fb-top"><div class="grow text-sm ink">Log line ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampRow(' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_moveTampRow(' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_removeTampRow(' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="tamp-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readTampSheetEditor() {
  const sections = [];
  document.querySelectorAll('#r18-tamp-sections .tamp-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.tamp-step').forEach(step => steps.push(step.value));
    sections.push({
      id: (el.querySelector('.tamp-section-id') || {}).value || '',
      heading: (el.querySelector('.tamp-section-heading') || {}).value || '',
      steps: steps,
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-tamp-rows .tamp-line').forEach(el => {
    rows.push({
      id: (el.querySelector('.tamp-line-id') || {}).value || '',
    });
  });
  const label = (id) => tampEditorValue(id).trim();
  return {
    formKey: TAMP_FORM_ID,
    title: tampEditorValue('tamp-sheet-title'),
    subtitle: tampEditorValue('tamp-sheet-sub'),
    organization: tampEditorValue('tamp-sheet-org'),
    documentTitle: tampEditorValue('tamp-sheet-doc'),
    purpose: tampEditorValue('tamp-purpose'),
    scope: tampEditorValue('tamp-scope'),
    method: tampEditorValue('tamp-method'),
    responsibilities: tampEditorValue('tamp-responsibilities'),
    frequency: tampEditorValue('tamp-frequency'),
    references: tampEditorValue('tamp-references'),
    notesPrompt: tampEditorValue('tamp-notes-prompt'),
    labels: {
      documentTitle: label('tamp-lab-doc'),
      date: label('tamp-lab-date'),
      nextDue: label('tamp-lab-next'),
      inspector: label('tamp-lab-inspector'),
      approved: label('tamp-lab-approved'),
      approvedDate: label('tamp-lab-approved-date'),
      calipers: label('tamp-lab-calipers'),
      signature: label('tamp-lab-signature'),
      purpose: label('tamp-lab-purpose'),
      scope: label('tamp-lab-scope'),
      method: label('tamp-lab-method'),
      procedure: label('tamp-lab-procedure'),
      log: label('tamp-lab-log'),
      responsibilities: label('tamp-lab-responsibilities'),
      frequency: label('tamp-lab-frequency'),
      references: label('tamp-lab-references'),
      notes: label('tamp-lab-notes'),
    },
    columns: {
      serial: label('tamp-col-serial'),
      diameter: label('tamp-col-diameter'),
      length: label('tamp-col-length'),
      initials: label('tamp-col-initials'),
      pf: label('tamp-col-pf'),
    },
    sections: sections,
    rows: rows,
  };
}
function tampSheetEditorHtml(sheet) {
  const labels = sheet.labels;
  const cols = sheet.columns;
  const area = (id, caption, value) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><textarea class="input w-full" id="' + id + '" rows="3">' + escapeHtml(value || '') + '</textarea></div>';
  return '<div class="p-5" id="r18-tamp-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Tamping rod sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a tamping rod is verified. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreTampSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeTampSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="tamp-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-sheet-sub', 'Subtitle', sheet.subtitle) + tampEditorLabel('tamp-sheet-org', 'Organization line', sheet.organization) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-doc', 'Document title label', labels.documentTitle) + tampEditorLabel('tamp-sheet-doc', 'Document title', sheet.documentTitle) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-date', 'Last verification', labels.date) + tampEditorLabel('tamp-lab-next', 'Next due', labels.nextDue) + tampEditorLabel('tamp-lab-inspector', 'Inspector', labels.inspector) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-approved', 'Approved by', labels.approved) + tampEditorLabel('tamp-lab-approved-date', 'Date approved', labels.approvedDate) + tampEditorLabel('tamp-lab-signature', 'Signature', labels.signature) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-calipers', 'Calipers', labels.calipers) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-purpose', 'Purpose heading', labels.purpose) + tampEditorLabel('tamp-lab-scope', 'Scope heading', labels.scope) + tampEditorLabel('tamp-lab-method', 'Method heading', labels.method) + '</div></div>' +
    area('tamp-purpose', 'Purpose', sheet.purpose) +
    area('tamp-scope', 'Scope', sheet.scope) +
    area('tamp-method', 'Verification method, one line per bullet', sheet.method) +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-procedure', 'Procedure heading', labels.procedure) + '</div></div>' +
    '<div id="r18-tamp-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addTampSection()">+ Add section</button>' +
    '<div class="text-sm font-medium ink mt-4">Verification log</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-log', 'Log heading', labels.log) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-col-serial', 'Serial column', cols.serial) + tampEditorLabel('tamp-col-diameter', 'Diameter column', cols.diameter) + tampEditorLabel('tamp-col-length', 'Length column', cols.length) + tampEditorLabel('tamp-col-initials', 'Initials column', cols.initials) + tampEditorLabel('tamp-col-pf', 'Pass/Fail column', cols.pf) + '</div></div>' +
    '<div id="r18-tamp-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addTampRow()">+ Add log line</button>' +
    '<div class="text-sm font-medium ink mt-4">Closing</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + tampEditorLabel('tamp-lab-responsibilities', 'Responsibilities heading', labels.responsibilities) + tampEditorLabel('tamp-lab-frequency', 'Frequency heading', labels.frequency) + tampEditorLabel('tamp-lab-references', 'References heading', labels.references) + tampEditorLabel('tamp-lab-notes', 'Notes heading', labels.notes) + '</div></div>' +
    area('tamp-responsibilities', 'Responsibilities, one line per bullet', sheet.responsibilities) +
    area('tamp-frequency', 'Frequency', sheet.frequency) +
    area('tamp-references', 'References', sheet.references) +
    area('tamp-notes-prompt', 'Sentence above the notes', sheet.notesPrompt) +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveTampSheet()">Save form</button></div></div>';
}
window.r18_editTampSheet = () => {
  const open = document.getElementById('r18-tamp-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readTampForm()) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    tampSheetReturn = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else tampSheetReturn = null;
  const sheet = tampSheetDefinition();
  showModal(tampSheetEditorHtml(sheet), { wide: true, sheet: true, onMount: () => paintTampSheetEditor(sheet) });
};
window.r18_addTampSection = () => {
  const draft = readTampSheetEditor();
  if (draft.sections.length >= 8) return toast('This sheet holds eight procedure sections.');
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
  paintTampSheetEditor(draft);
};
window.r18_removeTampSection = (index) => {
  const draft = readTampSheetEditor();
  if (draft.sections.length <= 1) return toast('Keep at least one procedure section.');
  draft.sections.splice(index, 1);
  paintTampSheetEditor(draft);
};
window.r18_moveTampSection = (index, dir) => {
  const draft = readTampSheetEditor();
  if (sieveEditorListMove(draft.sections, index, dir)) paintTampSheetEditor(draft);
};
window.r18_addTampStep = (index) => {
  const draft = readTampSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length >= 12) return toast('This section holds twelve steps.');
  section.steps.push('');
  paintTampSheetEditor(draft);
};
window.r18_removeTampStep = (index, stepIndex) => {
  const draft = readTampSheetEditor();
  const section = draft.sections[index];
  if (!section) return;
  if (section.steps.length <= 1) return toast('Keep at least one step in this section.');
  section.steps.splice(stepIndex, 1);
  paintTampSheetEditor(draft);
};
window.r18_moveTampStep = (index, stepIndex, dir) => {
  const draft = readTampSheetEditor();
  const section = draft.sections[index];
  if (section && sieveEditorListMove(section.steps, stepIndex, dir)) paintTampSheetEditor(draft);
};
window.r18_addTampRow = () => {
  const draft = readTampSheetEditor();
  if (draft.rows.length >= TAMP_MAX_RODS) return toast('This sheet holds ' + TAMP_MAX_RODS + ' log lines.');
  const used = {};
  draft.rows.forEach(row => { used[row.id] = true; });
  let n = draft.rows.length + 1;
  while (used['r' + n]) n += 1;
  draft.rows.push({ id: 'r' + n });
  paintTampSheetEditor(draft);
};
window.r18_removeTampRow = (index) => {
  const draft = readTampSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one log line.');
  draft.rows.splice(index, 1);
  paintTampSheetEditor(draft);
};
window.r18_moveTampRow = (index, dir) => {
  const draft = readTampSheetEditor();
  if (sieveEditorListMove(draft.rows, index, dir)) paintTampSheetEditor(draft);
};
window.r18_restoreTampSheet = () => {
  const sheet = defaultTampSheet();
  const labels = sheet.labels;
  const cols = sheet.columns;
  setTampEditorValue('tamp-sheet-title', sheet.title);
  setTampEditorValue('tamp-sheet-sub', sheet.subtitle);
  setTampEditorValue('tamp-sheet-org', sheet.organization);
  setTampEditorValue('tamp-sheet-doc', sheet.documentTitle);
  setTampEditorValue('tamp-purpose', sheet.purpose);
  setTampEditorValue('tamp-scope', sheet.scope);
  setTampEditorValue('tamp-method', sheet.method);
  setTampEditorValue('tamp-responsibilities', sheet.responsibilities);
  setTampEditorValue('tamp-frequency', sheet.frequency);
  setTampEditorValue('tamp-references', sheet.references);
  setTampEditorValue('tamp-notes-prompt', sheet.notesPrompt);
  setTampEditorValue('tamp-lab-doc', labels.documentTitle);
  setTampEditorValue('tamp-lab-date', labels.date);
  setTampEditorValue('tamp-lab-next', labels.nextDue);
  setTampEditorValue('tamp-lab-inspector', labels.inspector);
  setTampEditorValue('tamp-lab-approved', labels.approved);
  setTampEditorValue('tamp-lab-approved-date', labels.approvedDate);
  setTampEditorValue('tamp-lab-calipers', labels.calipers);
  setTampEditorValue('tamp-lab-signature', labels.signature);
  setTampEditorValue('tamp-lab-purpose', labels.purpose);
  setTampEditorValue('tamp-lab-scope', labels.scope);
  setTampEditorValue('tamp-lab-method', labels.method);
  setTampEditorValue('tamp-lab-procedure', labels.procedure);
  setTampEditorValue('tamp-lab-log', labels.log);
  setTampEditorValue('tamp-lab-responsibilities', labels.responsibilities);
  setTampEditorValue('tamp-lab-frequency', labels.frequency);
  setTampEditorValue('tamp-lab-references', labels.references);
  setTampEditorValue('tamp-lab-notes', labels.notes);
  setTampEditorValue('tamp-col-serial', cols.serial);
  setTampEditorValue('tamp-col-diameter', cols.diameter);
  setTampEditorValue('tamp-col-length', cols.length);
  setTampEditorValue('tamp-col-initials', cols.initials);
  setTampEditorValue('tamp-col-pf', cols.pf);
  paintTampSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeTampSheetEditor = () => {
  const back = tampSheetReturn;
  tampSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveTampSheet = async () => {
  const draft = readTampSheetEditor();
  const sections = (draft.sections || []).map(section => Object.assign({}, section, {
    steps: (section.steps || []).map(step => String(step).trim()).filter(Boolean),
  })).filter(section => section.steps.length);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  if (!sections.length) return toast('Add at least one procedure step.');
  if (!draft.rows.length) return toast('Add at least one log line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = tampTemplateRecord();
  const sheet = normalizeTampSheet(Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Tamping rod verification',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!tampTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Tamping rod form saved');
  const back = tampSheetReturn;
  tampSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- R-18 LOG SHEETS: shared engine for the mechanical shaker, oven and cone & tamper sheets ----------
   Each sheet is a config (R18_LS[key]) with its own form ID, matcher, DelDOT wording, header fields, one or
   more logs and its complete checks and result. Drafts, records, the sheet editor and the PDF work the same
   way as the LA abrasion / tamping rod sheets. */
const R18_LS = {};
const r18LsReturn = {};
function r18LsNum(value) {
  const text = String(value == null ? '' : value).replace(/,/g, '').trim();
  if (!text) return NaN;
  const n = Number(text);
  return isFinite(n) ? n : NaN;
}
function r18LsRows(count) {
  const list = [];
  for (let i = 1; i <= count; i++) list.push({ id: 'r' + i });
  return list;
}
function r18LsNormalizeRows(raw, base, max) {
  const fallback = (base || []).map(row => ({ id: row.id }));
  if (!Array.isArray(raw) || !raw.length) return fallback;
  const seen = {};
  const list = [];
  raw.slice(0, max || 24).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'r' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    list.push({ id: id });
  });
  return list.length ? list : fallback;
}
function r18LsNormalizeSections(raw, base) {
  if (!Array.isArray(raw) || !raw.length) return base;
  const seen = {};
  const list = [];
  raw.slice(0, 8).forEach((item, index) => {
    let id = caliperToken(item && item.id, 'sec' + (index + 1));
    while (seen[id]) id = id + 'x';
    seen[id] = true;
    const steps = Array.isArray(item && item.steps) ? item.steps.map(step => String(step).replace(/<[^>]+>/g, '').trim()).filter(Boolean).slice(0, 12) : [];
    if (!steps.length) return;
    list.push({ id: id, heading: caliperCleanText(item && item.heading, 'Section ' + (index + 1)), steps: steps });
  });
  return list.length ? list : base;
}
function r18LsNormalize(cfg, raw) {
  const base = cfg.defaults();
  const src = raw && typeof raw === 'object' ? raw : {};
  const text = (value, fallback) => (value == null ? fallback : String(value).replace(/<[^>]+>/g, '').trim());
  const line = (value, fallback) => (value == null ? fallback : caliperCleanText(value, ''));
  const srcLabels = src.labels && typeof src.labels === 'object' ? src.labels : {};
  const srcTexts = src.texts && typeof src.texts === 'object' ? src.texts : {};
  const labels = {};
  Object.keys(base.labels).forEach(key => { labels[key] = caliperCleanText(srcLabels[key], base.labels[key]); });
  const texts = {};
  Object.keys(base.texts).forEach(key => { texts[key] = text(srcTexts[key], base.texts[key]); });
  const columns = {};
  const logs = {};
  cfg.logs.forEach(log => {
    const baseCols = base.columns[log.key];
    const srcCols = (src.columns && src.columns[log.key]) || {};
    columns[log.key] = {};
    Object.keys(baseCols).forEach(key => { columns[log.key][key] = caliperCleanText(srcCols[key], baseCols[key]); });
    logs[log.key] = r18LsNormalizeRows(src.logs && src.logs[log.key], base.logs[log.key], log.max);
  });
  return {
    formKey: cfg.formId,
    title: caliperCleanText(src.title, base.title),
    subtitle: line(src.subtitle, base.subtitle),
    organization: line(src.organization, base.organization),
    documentTitle: line(src.documentTitle, base.documentTitle),
    labels: labels,
    texts: texts,
    columns: columns,
    sections: r18LsNormalizeSections(src.sections, base.sections),
    logs: logs,
  };
}
function r18LsTemplateRecord(cfg) {
  return (state.formTemplates || []).find(t => {
    const def = definitionObject(t);
    return def && def.formKey === cfg.formId;
  }) || null;
}
function r18LsSheetDefinition(cfg) {
  const saved = r18LsTemplateRecord(cfg);
  const def = saved ? definitionObject(saved) : null;
  return r18LsNormalize(cfg, def && def.formKey === cfg.formId ? def : null);
}
function r18LsSheetFor(cfg, data) {
  if (data && data.sheet && data.sheet.formKey === cfg.formId) return r18LsNormalize(cfg, data.sheet);
  return r18LsSheetDefinition(cfg);
}
function r18LsDraft(cfg, procedureId) {
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === cfg.formId && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function r18LsBlankRow(log) {
  const row = {};
  log.columns.forEach(col => { if (col.type !== 'calc') row[col.key] = ''; });
  return row;
}
function r18LsRowIds(cfg, sheet, log, src) {
  const order = src && Array.isArray(src[log.key + 'Order']) ? src[log.key + 'Order'] : null;
  if (order && order.length) {
    const seen = {};
    const ids = [];
    order.slice(0, log.max).forEach((id, index) => {
      let key = caliperToken(id, 'r' + (index + 1));
      while (seen[key]) key = key + 'x';
      seen[key] = true;
      ids.push(key);
    });
    return ids;
  }
  return ((sheet && sheet.logs && sheet.logs[log.key]) || []).map(row => row.id);
}
function r18LsDefaults(cfg, eq, proc, sheet) {
  const today = todayInput();
  const next = proc && proc.frequencyValue
    ? addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10)
    : (isoDay(proc && proc.nextDueAt) || '');
  const out = { date: today, nextDue: next, inspector: viewerName(), approvedBy: '', approvedDate: '', signature: '', notes: '' };
  cfg.header.concat(cfg.extras || []).forEach(f => { if (f.type !== 'static' && !(f.key in out)) out[f.key] = ''; });
  if (cfg.prefill) Object.assign(out, cfg.prefill(eq || {}, proc || {}) || {});
  cfg.logs.forEach(log => {
    const ids = r18LsRowIds(cfg, sheet, log, null);
    const rows = {};
    ids.forEach(id => { rows[id] = r18LsBlankRow(log); });
    out[log.key] = rows;
    out[log.key + 'Order'] = ids;
  });
  return out;
}
function r18LsDataFrom(cfg, raw, eq, proc, sheet) {
  const active = sheet || r18LsSheetDefinition(cfg);
  const base = r18LsDefaults(cfg, eq, proc, active);
  const src = raw || {};
  const merged = Object.assign(base, src);
  cfg.logs.forEach(log => {
    const ids = r18LsRowIds(cfg, active, log, src);
    const rows = {};
    ids.forEach(id => { rows[id] = Object.assign(r18LsBlankRow(log), (src[log.key] && src[log.key][id]) || {}); });
    merged[log.key] = rows;
    merged[log.key + 'Order'] = ids;
  });
  return merged;
}
function r18LsTextHtml(kind, label, text) {
  if (!String(text || '').trim()) return '';
  if (kind === 'inline') return '<div class="r18-note" style="margin:10px 0"><p><strong>' + escapeHtml(label) + ':</strong> ' + escapeHtml(text) + '</p></div>';
  if (kind === 'small') return '<div class="text-xs ink-3 mt-3">' + escapeHtml(text) + '</div>';
  const items = String(text).split(/\n/).map(line => line.trim()).filter(Boolean);
  const head = label ? '<div class="r18-paper-h">' + escapeHtml(label) + '</div>' : '';
  if (kind === 'bullets') return head + '<ul class="r18-paper-steps r18-sieve-steps">' + items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ul>';
  if (kind === 'numbered') return head + '<ol class="r18-paper-steps">' + items.map(line => '<li>' + escapeHtml(line) + '</li>').join('') + '</ol>';
  return head + '<div class="r18-note">' + items.map(line => '<p>' + escapeHtml(line) + '</p>').join('') + '</div>';
}
function r18LsSectionsHtml(cfg, sheet) {
  const head = '<div class="r18-paper-h">' + escapeHtml(sheet.labels.procedure) + '</div>';
  if (cfg.flatProcedure) {
    const steps = (sheet.sections || []).reduce((all, section) => all.concat(section.steps || []), []);
    return head + '<ol class="r18-paper-steps">' + steps.map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ol>';
  }
  const items = (sheet.sections || []).map(section =>
    '<li><strong>' + escapeHtml(section.heading) + '</strong><ul class="r18-paper-steps r18-sieve-steps">' +
    (section.steps || []).map(step => '<li>' + escapeHtml(step) + '</li>').join('') + '</ul></li>'
  ).join('');
  return head + '<ol class="r18-paper-steps">' + items + '</ol>';
}
function r18LsCellHtml(cfg, log, col, rowId, row, readonly) {
  const id = cfg.key + '-' + log.key + '-' + rowId + '-' + col.key;
  if (col.type === 'calc') {
    const shown = col.calc(row) || '';
    return readonly ? escapeHtml(shown) : '<span id="' + id + '" data-ls-calc="' + col.key + '">' + escapeHtml(shown) + '</span>';
  }
  const value = row[col.key] || '';
  if (readonly) return escapeHtml(value);
  if (col.type === 'pf') {
    const opt = (v, label) => '<option value="' + v + '"' + (value === v ? ' selected' : '') + '>' + label + '</option>';
    return '<select class="r18-cell-select" id="' + id + '" data-ls-key="' + col.key + '">' + opt('', '\u2014') + opt('P', 'P') + opt('F', 'F') + '</select>';
  }
  const hook = log.columns.some(c => c.type === 'calc') ? ' oninput="r18_lsRecalc(this)"' : '';
  return '<input class="r18-cell-input" id="' + id + '" data-ls-key="' + col.key + '" type="text"' + (col.type === 'num' ? ' inputmode="decimal"' : '') + ' value="' + escapeHtml(value) + '" autocomplete="off"' + hook + ' />';
}
function r18LsRowHtml(cfg, log, rowId, row, readonly) {
  const r = row || r18LsBlankRow(log);
  return '<tr data-ls-log="' + escapeHtml(log.key) + '" data-ls-row="' + escapeHtml(rowId) + '">' +
    log.columns.map(col => '<td>' + r18LsCellHtml(cfg, log, col, rowId, r, readonly) + '</td>').join('') + '</tr>';
}
function r18LsTableHtml(cfg, sheet, log, data, readonly) {
  const cols = sheet.columns[log.key];
  const ids = r18LsRowIds(cfg, sheet, log, data);
  const body = ids.map(id => r18LsRowHtml(cfg, log, id, (data[log.key] || {})[id], readonly)).join('');
  const head = '<tr>' + log.columns.map(col => '<th>' + escapeHtml(cols[col.key]) + '</th>').join('') + '</tr>';
  const add = readonly ? '' : '<button type="button" class="btn btn-ghost text-xs mt-2" id="' + cfg.key + '-add-' + log.key + '" onclick="r18_lsAddLogRow(\'' + cfg.key + '\',\'' + log.key + '\')">' + escapeHtml(log.addLabel) + '</button>';
  const label = log.label ? sheet.labels[log.label] : '';
  const heading = label ? '<div class="r18-paper-h">' + escapeHtml(label) + '</div>' : '<div style="height:12px"></div>';
  return heading + '<div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody id="' + cfg.key + '-log-' + log.key + '">' + body + '</tbody></table></div>' + add;
}
window.r18_lsAddLogRow = (key, logKey) => {
  const cfg = R18_LS[key];
  const log = cfg && cfg.logs.find(l => l.key === logKey);
  const body = document.getElementById(key + '-log-' + logKey);
  if (!log || !body) return;
  const trs = body.querySelectorAll('[data-ls-row]');
  if (trs.length >= log.max) return toast('This log holds ' + log.max + ' lines.');
  const used = {};
  trs.forEach(tr => { used[tr.getAttribute('data-ls-row')] = true; });
  let n = trs.length + 1;
  while (used['r' + n]) n += 1;
  body.insertAdjacentHTML('beforeend', r18LsRowHtml(cfg, log, 'r' + n, r18LsBlankRow(log), false));
  const first = body.querySelector('[data-ls-row="r' + n + '"] [data-ls-key]');
  if (first && typeof first.focus === 'function') first.focus();
};
window.r18_lsRecalc = (el) => {
  const tr = el && el.closest ? el.closest('tr[data-ls-row]') : null;
  const root = tr ? tr.closest('[data-ls-form]') : null;
  const cfg = root ? R18_LS[root.getAttribute('data-ls-form')] : null;
  const log = cfg ? cfg.logs.find(l => l.key === tr.getAttribute('data-ls-log')) : null;
  if (!log) return;
  const row = r18LsBlankRow(log);
  tr.querySelectorAll('[data-ls-key]').forEach(input => { row[input.getAttribute('data-ls-key')] = String(input.value || '').trim(); });
  log.columns.filter(col => col.type === 'calc').forEach(col => {
    const span = tr.querySelector('[data-ls-calc="' + col.key + '"]');
    if (span) span.textContent = col.calc(row) || '';
  });
};
function r18LsFieldHtml(cfg, sheet, f, data, readonly) {
  const id = cfg.key + '-f-' + f.key;
  const label = sheet.labels[f.key] || f.key;
  if (f.type === 'static') return '<label class="r18-paper-field"><span>' + escapeHtml(label) + '</span><div class="r18-paper-value">' + escapeHtml(sheet.texts[f.text] || '\u2014') + '</div></label>';
  if (f.type === 'select') {
    if (readonly) return '<label class="r18-paper-field"><span>' + escapeHtml(label) + '</span><div class="r18-paper-value">' + escapeHtml(data[f.key] || '\u2014') + '</div></label>';
    return '<label class="r18-paper-field"><span>' + escapeHtml(label) + '</span><select class="r18-paper-input" id="' + id + '">' +
      [''].concat(f.options).map(o => '<option value="' + escapeHtml(o) + '"' + ((data[f.key] || '') === o ? ' selected' : '') + '>' + escapeHtml(o || '\u2014') + '</option>').join('') + '</select></label>';
  }
  return paperField(label, id, data[f.key], f.type === 'date' ? 'date' : 'text', readonly);
}
function r18LsFormHtml(cfg, eq, proc, data, opts) {
  const k = cfg.key;
  const readonly = !!(opts && opts.readonly);
  const back = (opts && opts.back) || 'equipment';
  const recordId = (opts && opts.recordId) || '';
  const sheet = r18LsSheetFor(cfg, data);
  const labels = sheet.labels;
  const result = readonly ? (data.result || '') : '';
  const leave = "r18_lsLeave('" + k + "','" + (eq && eq.id ? eq.id : '') + "','" + back + "')";
  const grid = (list) => list.length ? '<div class="r18-paper-grid" style="margin-bottom:10px">' + list.map(f => r18LsFieldHtml(cfg, sheet, f, data, readonly)).join('') + '</div>' : '';
  const texts = (list) => (list || []).map(t => r18LsTextHtml(t.kind, labels[t.key] || '', sheet.texts[t.key])).join('');
  const extras = (where) => grid((cfg.extras || []).filter(f => f.where === where));
  const notes = readonly
    ? '<div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap;">' + escapeHtml(data.notes || '\u2014') + '</div>'
    : '<textarea class="r18-paper-area" id="' + k + '-f-notes">' + escapeHtml(data.notes || '') + '</textarea>';
  const approve = readonly && !data.approvedBy
    ? '<div class="r18-form-actions"><label class="r18-paper-field" style="min-width:220px"><span>' + escapeHtml(labels.approvedBy) + '</span><input class="r18-paper-input" id="' + k + '-approve-name" value="' + escapeHtml(viewerName()) + '" autocomplete="off" /></label><button type="button" class="btn btn-primary" onclick="r18_lsApprove(\'' + k + '\',\'' + recordId + '\')">Approve</button></div>'
    : '';
  const actions = readonly
    ? ''
    : (opts && opts.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="' + k + '-save-complete" onclick="r18_lsSave(\'' + k + '\',\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="' + k + '-save-progress" onclick="r18_lsSave(\'' + k + '\',\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="' + k + '-save-complete" onclick="r18_lsSave(\'' + k + '\',\'complete\')">Save and Complete</button></div>');
  const sub = (text, extra) => text ? '<div class="r18-paper-sub"' + (extra || '') + '>' + escapeHtml(text) + '</div>' : '';
  return '<div class="p-5" id="r18-' + k + '-form" data-ls-form="' + k + '" data-procedure-id="' + escapeHtml(proc && proc.id) + '" data-record-id="' + escapeHtml(recordId) + '" data-readonly="' + (readonly ? '1' : '0') + '" data-back="' + escapeHtml(back) + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Verification Procedure</div><h2 class="text-xl serif font-semibold ink">' + escapeHtml(sheet.title) + (result ? ' \u00b7 ' + escapeHtml(result) : '') + '</h2><div class="text-sm ink-2">' + escapeHtml((eq && eq.name) || '') + '</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" id="' + k + '-export-pdf" onclick="r18_lsExportPdf(\'' + k + '\')">Export PDF</button>' +
    (readonly && recordId ? '<button type="button" class="btn btn-primary" onclick="r18_lsEditRecord(\'' + k + '\',\'' + recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_lsEditSheet(\'' + k + '\')">Edit form</button>' +
    '<button type="button" class="btn btn-ghost" onclick="' + leave + '">Close</button></div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(eq, proc) + '<div><div class="r18-paper" id="' + k + '-paper">' +
    '<div class="r18-paper-title">' + escapeHtml(sheet.title) + '</div>' +
    sub(sheet.subtitle) + sub(sheet.organization) + sub(sheet.documentTitle) + '<div style="height:12px"></div>' +
    grid(cfg.header.filter(f => !f.bottom)) +
    texts(cfg.textsBefore) +
    r18LsSectionsHtml(cfg, sheet) +
    extras('beforeLog') +
    cfg.logs.map(log => r18LsTableHtml(cfg, sheet, log, data, readonly)).join('') +
    texts(cfg.textsAfter) +
    extras('afterLog') +
    '<div class="r18-paper-h">' + escapeHtml(labels.notes) + '</div>' + (sheet.texts.notesPrompt ? '<div class="text-xs ink-3 mb-2">' + escapeHtml(sheet.texts.notesPrompt) + '</div>' : '') + notes +
    (cfg.header.some(f => f.bottom) ? '<div style="height:12px"></div>' + grid(cfg.header.filter(f => f.bottom)) : '') +
    texts(cfg.textsFooter) +
    '</div>' + actions + approve + '</div></div>' +
    '<textarea id="r18-' + k + '-data" hidden readonly>' + JSON.stringify(data).replace(/</g, '\\u003c') + '</textarea></div>';
}
function r18LsOpenForm(cfg, proc, eq, back, record, options) {
  const editing = !!(options && options.editing);
  const source = record || r18LsDraft(cfg, proc.id);
  const bag = source ? formBag(source) : null;
  const complete = !!(bag && bag.status === 'complete');
  const sheet = complete ? r18LsNormalize(cfg, bag.sheet || null) : r18LsSheetDefinition(cfg);
  const data = r18LsDataFrom(cfg, bag, eq, proc, sheet);
  if (source && source.result) data.result = source.result;
  data.sheet = sheet;
  showModal(r18LsFormHtml(cfg, eq, proc, data, { back: back, recordId: source ? source.id : '', readonly: complete && !editing, editing: complete && editing }), {
    form: true,
    lock: true,
    onMount: () => {
      const root = document.getElementById('r18-' + cfg.key + '-form');
      if (root && document.getElementById(cfg.key + '-f-inspector')) root._initial = JSON.stringify(r18LsReadForm(cfg));
    },
  });
}
function r18LsShowRecord(cfg, r, bag, proc, eq) {
  const sheet = r18LsNormalize(cfg, bag.sheet || null);
  const data = r18LsDataFrom(cfg, bag, eq, proc, sheet);
  data.result = r.result || '';
  data.sheet = sheet;
  showModal(r18LsFormHtml(cfg, eq || {}, proc || { id: r.procedureId, name: cfg.recordTitle }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
}
function r18LsReadForm(cfg) {
  const v = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value || '').trim() : '';
  };
  const out = {};
  cfg.header.concat(cfg.extras || []).forEach(f => { if (f.type !== 'static') out[f.key] = v(cfg.key + '-f-' + f.key); });
  out.notes = v(cfg.key + '-f-notes');
  cfg.logs.forEach(log => {
    const rows = {};
    const order = [];
    document.querySelectorAll('#r18-' + cfg.key + '-form tr[data-ls-log="' + log.key + '"]').forEach(tr => {
      const id = tr.getAttribute('data-ls-row');
      const row = r18LsBlankRow(log);
      tr.querySelectorAll('[data-ls-key]').forEach(el => { row[el.getAttribute('data-ls-key')] = String(el.value || '').trim(); });
      rows[id] = row;
      order.push(id);
    });
    out[log.key] = rows;
    out[log.key + 'Order'] = order;
  });
  return out;
}
function r18LsRowStarted(log, row) {
  return !!(row && log.columns.some(col => col.type !== 'calc' && String(row[col.key] || '').trim()));
}
function r18LsFilledRows(log, data) {
  const bag = (data && data[log.key]) || {};
  const order = data && Array.isArray(data[log.key + 'Order']) && data[log.key + 'Order'].length ? data[log.key + 'Order'] : Object.keys(bag);
  return order.map((id, index) => ({ id: id, index: index, row: bag[id] })).filter(item => r18LsRowStarted(log, item.row));
}
function r18LsAnyFail(cfg, data) {
  return cfg.logs.some(log => r18LsFilledRows(log, data).some(item => String(item.row.pf || '').trim().toUpperCase() === 'F'));
}
function r18LsCompleteError(cfg, data) {
  const labels = r18LsNormalize(cfg, data && data.sheet && data.sheet.formKey === cfg.formId ? data.sheet : null).labels;
  const need = ['inspector', 'date', 'nextDue'].concat(cfg.required || []);
  for (let i = 0; i < need.length; i++) {
    if (!String(data[need[i]] || '').trim()) return 'Fill in ' + (labels[need[i]] || need[i]) + '.';
  }
  let filled = 0;
  for (let i = 0; i < cfg.logs.length; i++) {
    const log = cfg.logs[i];
    const rows = r18LsFilledRows(log, data);
    filled += rows.length;
    for (let j = 0; j < rows.length; j++) {
      const err = cfg.rowError(log, rows[j].row, rows[j].index + 1);
      if (err) return err;
    }
  }
  if (!filled) return cfg.emptyMessage || 'Fill in at least one line in the log.';
  return cfg.completeError ? cfg.completeError(data) : '';
}
function r18LsHasEntry(cfg, data) {
  if (data.inspector || data.notes) return true;
  if ((cfg.extras || []).some(f => f.type !== 'static' && String(data[f.key] || '').trim())) return true;
  return cfg.logs.some(log => r18LsFilledRows(log, data).length > 0);
}
function r18LsDataFromStore(cfg) {
  const stored = document.getElementById('r18-' + cfg.key + '-data');
  if (!stored) return null;
  try { return JSON.parse(stored.value || stored.textContent); } catch (e) { return null; }
}
function r18LsCurrentData(cfg) {
  if (document.getElementById(cfg.key + '-f-inspector')) {
    const live = r18LsReadForm(cfg);
    const stored = r18LsDataFromStore(cfg);
    if (stored && stored.sheet) live.sheet = stored.sheet;
    return live;
  }
  return r18LsDataFromStore(cfg);
}
function r18LsPdfName(cfg, data) {
  const day = (data && (data.date || data.nextDue)) || todayInput();
  return cfg.fileBase + '-' + day + '.pdf';
}
function r18LsPdfText(value) {
  return pdfSafe(String(value == null ? '' : value)
    .replace(/\(\u00b0\s*C\)/g, '(deg C)')
    .replace(/\u00b0\s*C/g, ' deg C')
    .replace(/\u00b0/g, ' deg')
    .replace(/\u00bd/g, '1/2'));
}
function r18LsWritePdf(cfg, data) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.42);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.2, 0.5);
  const sheet = r18LsSheetFor(cfg, data);
  const labels = sheet.labels;
  const T = r18LsPdfText;
  r18PdfResetStroke(doc);
  const center = (text, size) => {
    doc.setFont('times', 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(T(text) || ' ', width);
    pos.y = ensure(lines.length * 0.18 + 0.04);
    doc.text(lines, head.titleX, pos.y, { align: 'center' });
    pos.y += lines.length * 0.16 + 0.04;
  };
  const heading = (text, size) => {
    pos.y = ensure(0.22);
    doc.setFont('times', 'bold');
    doc.setFontSize(size || 11);
    r18PdfResetStroke(doc);
    doc.text(T(text) || ' ', left, pos.y);
    pos.y += 0.16;
  };
  const para = (line, indent, size) => {
    doc.setFont('times', 'normal');
    doc.setFontSize(size || 9);
    r18PdfResetStroke(doc);
    const lines = doc.splitTextToSize(line, width - (indent || 0));
    pos.y = ensure(lines.length * 0.14 + 0.02);
    doc.text(lines, left + (indent || 0), pos.y);
    pos.y += lines.length * 0.14 + 0.02;
  };
  const textBlock = (t) => {
    const text = sheet.texts[t.key];
    if (!String(text || '').trim()) return;
    const label = labels[t.key] || '';
    if (t.kind === 'inline') {
      pos.y = ensure(0.2);
      doc.setFont('times', 'bold');
      doc.setFontSize(10);
      r18PdfResetStroke(doc);
      doc.text(T(label) + ':', left, pos.y);
      doc.setFont('times', 'normal');
      doc.text(T(text), left + 1.55, pos.y);
      pos.y += 0.22;
      return;
    }
    if (t.kind === 'small') {
      pos.y += 0.06;
      para(T(text), 0, 7);
      return;
    }
    if (label) heading(label);
    String(text).split(/\n/).map(line => line.trim()).filter(Boolean).forEach((line, index) => {
      const mark = t.kind === 'bullets' ? '\u2022 ' : (t.kind === 'numbered' ? (index + 1) + '. ' : '');
      para(mark + T(line), 0);
    });
    pos.y += 0.03;
  };
  const fieldGrid = (all) => {
    const list = all.filter(f => f.pdf !== false);
    if (!list.length) return;
    for (let i = 0; i < list.length; i += 2) {
      pos.y = ensure(0.22);
      doc.setFont('times', 'normal');
      doc.setFontSize(10);
      r18PdfResetStroke(doc);
      [list[i], list[i + 1]].forEach((f, j) => {
        if (!f) return;
        const x = left + j * 3.75;
        const raw = f.type === 'static' ? sheet.texts[f.text] : data[f.key];
        const value = f.type === 'date' ? r18PdfDate(raw) : raw;
        const label = T(labels[f.key] || f.key) + ':';
        const measured = typeof doc.getTextWidth === 'function' ? doc.getTextWidth(label) + 0.12 : 0;
        const vx = x + Math.min(2.6, Math.max(1.75, measured));
        doc.text(label, x, pos.y);
        if (value) doc.text(T(value), vx, pos.y);
        else doc.line(vx, pos.y + 0.02, x + 3.55, pos.y + 0.02);
      });
      pos.y += 0.22;
    }
    pos.y += 0.04;
  };
  center(sheet.title, 14);
  if (sheet.subtitle) center(sheet.subtitle, 11);
  if (sheet.organization) center(sheet.organization, 10);
  if (sheet.documentTitle) center(sheet.documentTitle, 11);
  pos.y = Math.max(pos.y + 0.1, 1.3);
  fieldGrid(cfg.header.filter(f => !f.bottom));
  (cfg.textsBefore || []).forEach(textBlock);
  heading(labels.procedure);
  if (cfg.flatProcedure) {
    (sheet.sections || []).reduce((all, section) => all.concat(section.steps || []), []).forEach((step, index) => para((index + 1) + '. ' + T(step), 0.16));
  } else {
    (sheet.sections || []).forEach((section, index) => {
      heading((index + 1) + '. ' + section.heading, 10);
      (section.steps || []).forEach(step => para('\u2022 ' + T(step), 0.16));
    });
  }
  pos.y += 0.08;
  fieldGrid((cfg.extras || []).filter(f => f.where === 'beforeLog'));
  cfg.logs.forEach(log => {
    const label = log.label ? labels[log.label] : '';
    if (label) heading(label);
    else pos.y += 0.06;
    const cols = sheet.columns[log.key];
    const headers = log.columns.map(col => T(cols[col.key]));
    const blank = () => log.columns.map(() => '');
    const tableRows = r18PdfPadRows(r18LsRowIds(cfg, sheet, log, data).map(id => {
      const row = (data[log.key] && data[log.key][id]) || {};
      return log.columns.map(col => T(col.type === 'calc' ? (r18LsRowStarted(log, row) ? col.calc(row) : '') : (row[col.key] || '')));
    }), log.pdfPad || R18_PDF_MIN_LOG_ROWS, blank);
    pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: log.pdfCols, headers: headers, rows: tableRows, ensure: ensure, headerSize: 8, rowSize: 9, headerH: log.pdfHeaderH || 0.32, rowH: 0.22 });
    pos.y += 0.2;
  });
  (cfg.textsAfter || []).forEach(textBlock);
  fieldGrid((cfg.extras || []).filter(f => f.where === 'afterLog'));
  pos.y = ensure(1.05); // keep the notes heading, its prompt and the box together
  heading(labels.notes);
  if (sheet.texts.notesPrompt) para(T(sheet.texts.notesPrompt), 0);
  pos.y = r18PdfNoteBox(doc, left, pos.y, width, data.notes, ensure);
  pos.y += R18_PDF_GAP + 0.06;
  fieldGrid(cfg.header.filter(f => f.bottom));
  pos.y = r18PdfSignatureBlock(doc, left, pos.y, width, labels.signature, data.signature, data.inspector, data.date, ensure);
  (cfg.textsFooter || []).forEach(textBlock);
  return doc;
}
window.r18_lsLeave = (key, equipmentId, back) => {
  const cfg = R18_LS[key];
  const root = document.getElementById('r18-' + key + '-form');
  const dirty = cfg && root && root.dataset.readonly !== '1' && root._initial && JSON.stringify(r18LsReadForm(cfg)) !== root._initial;
  if (dirty && !confirm('Leave this verification without saving?')) return;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_lsSave = async (key, mode) => {
  const cfg = R18_LS[key];
  const root = document.getElementById('r18-' + key + '-form');
  if (!cfg || !root) return;
  const proc = state.procedures.find(p => p.id === root.dataset.procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const data = r18LsReadForm(cfg);
  data.sheet = r18LsSheetFor(cfg, r18LsDataFromStore(cfg));
  if (mode === 'complete') {
    const err = r18LsCompleteError(cfg, data);
    if (err) return toast(err);
  } else if (!r18LsHasEntry(cfg, data)) {
    return toast('Enter the inspector or a reading before saving progress.');
  }
  const day = data.date || todayInput();
  const completedAt = new Date(day + 'T12:00:00').toISOString();
  const nextDueAt = data.nextDue
    ? new Date(data.nextDue + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const result = mode === 'complete' ? cfg.result(data) : null;
  const previous = (state.procedureRecords || []).find(r => r.id === root.dataset.recordId);
  const record = {
    id: root.dataset.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: data.inspector,
    result: result,
    notes: data.notes,
    certificateNumber: '',
    formData: Object.assign({ formId: cfg.formId, status: mode === 'complete' ? 'complete' : 'draft', revision: cfg.revision }, data),
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(key + (mode === 'complete' ? '-save-complete' : '-save-progress'));
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(saveFailureText(e));
    return;
  }
  root.dataset.recordId = record.id;
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    root._initial = JSON.stringify(r18LsReadForm(cfg));
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  let scheduleSaved = true;
  try {
    await repo.put('procedures', procedureSchedulePayload(proc, completedAt, nextDueAt));
    if (proc.procedureType === 'calibration' && eq) await repo.put('equipment', equipmentCalibrationPayload(eq, completedAt, nextDueAt));
  } catch (e) {
    scheduleSaved = false;
    console.error(e);
  }
  upsertById(state.procedures, Object.assign({}, proc, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  if (proc.procedureType === 'calibration' && eq) upsertById(state.equipment, Object.assign({}, eq, { lastCalibration: completedAt, nextCalibration: nextDueAt }));
  try { await refreshAll(); } catch (e) { console.warn(e); }
  renderView();
  window.r18_openEquipmentDetail(proc.equipmentId);
  toast(scheduleSaved
    ? 'Saved in the lab database. Next due ' + (fmtDateNum(data.nextDue) || fmtDateShort(nextDueAt))
    : 'The sheet is in the lab database. The next due date could not be updated.');
};
window.r18_lsEditRecord = (key, recordId) => {
  const cfg = R18_LS[key];
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!cfg || !record) return;
  const proc = state.procedures.find(p => p.id === record.procedureId);
  const eq = equipmentById(record.equipmentId) || {};
  if (!proc) return toast('This procedure is no longer on the equipment.');
  r18LsOpenForm(cfg, proc, eq, 'equipment', record, { editing: true });
};
window.r18_lsApprove = async (key, recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const input = document.getElementById(key + '-approve-name');
  const name = input ? input.value.trim() : '';
  if (!name) return toast('Enter who approved this verification.');
  const bag = Object.assign({}, formBag(record), { approvedBy: name, approvedDate: todayInput() });
  const next = Object.assign({}, record, { formData: bag });
  try {
    if (!db) throw new Error('Connect Supabase before saving this verification.');
    await repo.put('procedure_records', calibrationRecordPayload(next));
  } catch (e) {
    console.error(e);
    toast('Could not save the approval.');
    return;
  }
  upsertById(state.procedureRecords, next);
  window.r18_openProcedureRecordDetail(record.id);
  toast('Approval saved.');
};
window.r18_lsExportPdf = async (key) => {
  const cfg = R18_LS[key];
  const data = cfg ? r18LsCurrentData(cfg) : null;
  if (!data) return;
  const btn = document.getElementById(key + '-export-pdf');
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') return toast('PDF export is still loading. Try again in a moment.');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    r18LsWritePdf(cfg, data).save(r18LsPdfName(cfg, data));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};
function r18LsLibraryCard(cfg) {
  const saved = r18LsTemplateRecord(cfg);
  const sheet = r18LsSheetDefinition(cfg);
  const lines = cfg.logs.reduce((n, log) => n + (sheet.logs[log.key] || []).length, 0);
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">' + escapeHtml(cfg.name) + '</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' \u00b7 ' + lines + ' log lines' + (saved ? ' \u00b7 saved for this lab' : ' \u00b7 DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">' + escapeHtml(cfg.opensFor) + ' opens this sheet. Edit the whole form when the paper changes. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEditSheet(\'' + cfg.key + '\')">Edit form</button></div></div>';
}
function r18LsEditorInput(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function r18LsEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function r18LsEditorHtml(cfg, sheet) {
  const k = cfg.key;
  const base = cfg.defaults();
  const rowsOf3 = (items) => {
    let out = '';
    for (let i = 0; i < items.length; i += 3) out += '<div class="r18-fb-field"><div class="r18-fb-top">' + items.slice(i, i + 3).join('') + '</div></div>';
    return out;
  };
  const labelInputs = Object.keys(base.labels).map(key => r18LsEditorInput(k + '-lab-' + key, (cfg.labelCaptions && cfg.labelCaptions[key]) || (base.labels[key] ? base.labels[key] + ' (label)' : key + ' (label)'), sheet.labels[key]));
  const area = (key) => '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml((cfg.textCaptions && cfg.textCaptions[key]) || key) + '</div><textarea class="input w-full" id="' + k + '-text-' + key + '" rows="3">' + escapeHtml(sheet.texts[key] || '') + '</textarea></div>';
  const logs = cfg.logs.map(log => {
    const cols = log.columns.map(col => r18LsEditorInput(k + '-col-' + log.key + '-' + col.key, base.columns[log.key][col.key] + ' (column)', sheet.columns[log.key][col.key]));
    return '<div class="text-sm font-medium ink mt-4">' + escapeHtml(log.editorTitle) + '</div>' + rowsOf3(cols) +
      '<div id="r18-' + k + '-rows-' + log.key + '"></div>' +
      '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_lsEdAddRow(\'' + k + '\',\'' + log.key + '\')">+ Add log line</button>';
  }).join('');
  return '<div class="p-5" id="r18-' + k + '-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">' + escapeHtml(cfg.short) + ' sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time ' + escapeHtml(cfg.editorWhen) + '. A signed verification stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_lsRestoreSheet(\'' + k + '\')">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_lsCloseSheet(\'' + k + '\')">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="' + k + '-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    rowsOf3([r18LsEditorInput(k + '-sheet-sub', 'Subtitle', sheet.subtitle), r18LsEditorInput(k + '-sheet-org', 'Organization line', sheet.organization), r18LsEditorInput(k + '-sheet-doc', 'Document title', sheet.documentTitle)]) +
    '<div class="text-sm font-medium ink mt-4">Headings and field labels</div>' + rowsOf3(labelInputs) +
    '<div class="text-sm font-medium ink mt-4">Wording</div>' + Object.keys(base.texts).map(area).join('') +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div id="r18-' + k + '-sections"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_lsEdAddSection(\'' + k + '\')">+ Add section</button>' +
    logs +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_lsSaveSheet(\'' + k + '\')">Save form</button></div></div>';
}
function r18LsPaintEditor(cfg, sheet) {
  const k = cfg.key;
  const q = "'" + k + "'";
  const sections = document.getElementById('r18-' + k + '-sections');
  if (sections) {
    sections.innerHTML = (sheet.sections || []).map((section, index) => {
      const steps = (section.steps || []).map((step, stepIndex) =>
        '<div class="r18-fb-top mt-2"><label class="grow"><textarea class="input w-full ls-step" rows="2">' + escapeHtml(step) + '</textarea></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveStep(' + q + ',' + index + ',' + stepIndex + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveStep(' + q + ',' + index + ',' + stepIndex + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdRemoveStep(' + q + ',' + index + ',' + stepIndex + ')">Remove</button></div>'
      ).join('');
      return '<div class="r18-fb-field ls-section"><div class="r18-fb-top"><label class="grow"><div class="text-xs font-medium ink-2 mb-1">Procedure section</div><input class="input w-full ls-section-heading" value="' + escapeHtml(section.heading || '') + '"></label>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveSection(' + q + ',' + index + ',-1)">Up</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveSection(' + q + ',' + index + ',1)">Down</button>' +
        '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdRemoveSection(' + q + ',' + index + ')">Remove</button></div>' +
        steps + '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_lsEdAddStep(' + q + ',' + index + ')">+ Add step</button>' +
        '<input type="hidden" class="ls-section-id" value="' + escapeHtml(section.id || '') + '"></div>';
    }).join('');
  }
  cfg.logs.forEach(log => {
    const box = document.getElementById('r18-' + k + '-rows-' + log.key);
    if (!box) return;
    const lq = "'" + log.key + "'";
    box.innerHTML = ((sheet.logs && sheet.logs[log.key]) || []).map((row, index) =>
      '<div class="r18-fb-field ls-line"><div class="r18-fb-top"><div class="grow text-sm ink">' + escapeHtml(log.editorLine) + ' ' + (index + 1) + '</div>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveRow(' + q + ',' + lq + ',' + index + ',-1)">Up</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdMoveRow(' + q + ',' + lq + ',' + index + ',1)">Down</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_lsEdRemoveRow(' + q + ',' + lq + ',' + index + ')">Remove</button></div>' +
      '<input type="hidden" class="ls-line-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  });
}
function r18LsReadEditor(cfg) {
  const k = cfg.key;
  const base = cfg.defaults();
  const sections = [];
  document.querySelectorAll('#r18-' + k + '-sections .ls-section').forEach(el => {
    const steps = [];
    el.querySelectorAll('.ls-step').forEach(step => steps.push(step.value));
    sections.push({ id: (el.querySelector('.ls-section-id') || {}).value || '', heading: (el.querySelector('.ls-section-heading') || {}).value || '', steps: steps });
  });
  const labels = {};
  Object.keys(base.labels).forEach(key => { labels[key] = r18LsEditorValue(k + '-lab-' + key).trim(); });
  const texts = {};
  Object.keys(base.texts).forEach(key => { texts[key] = r18LsEditorValue(k + '-text-' + key); });
  const columns = {};
  const logs = {};
  cfg.logs.forEach(log => {
    columns[log.key] = {};
    log.columns.forEach(col => { columns[log.key][col.key] = r18LsEditorValue(k + '-col-' + log.key + '-' + col.key).trim(); });
    logs[log.key] = [];
    document.querySelectorAll('#r18-' + k + '-rows-' + log.key + ' .ls-line').forEach(el => { logs[log.key].push({ id: (el.querySelector('.ls-line-id') || {}).value || '' }); });
  });
  return {
    formKey: cfg.formId,
    title: r18LsEditorValue(k + '-sheet-title'),
    subtitle: r18LsEditorValue(k + '-sheet-sub'),
    organization: r18LsEditorValue(k + '-sheet-org'),
    documentTitle: r18LsEditorValue(k + '-sheet-doc'),
    labels: labels,
    texts: texts,
    columns: columns,
    sections: sections,
    logs: logs,
  };
}
window.r18_lsEditSheet = (key) => {
  const cfg = R18_LS[key];
  if (!cfg) return;
  const open = document.getElementById('r18-' + key + '-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(r18LsReadForm(cfg)) !== open._initial;
    if (dirty && !confirm('Leave this verification and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    r18LsReturn[key] = { procedureId: open.dataset.procedureId || '', recordId: open.dataset.recordId || '', back: open.dataset.back || '' };
  } else r18LsReturn[key] = null;
  const sheet = r18LsSheetDefinition(cfg);
  showModal(r18LsEditorHtml(cfg, sheet), { wide: true, sheet: true, onMount: () => r18LsPaintEditor(cfg, sheet) });
};
function r18LsEditDraft(key, change) {
  const cfg = R18_LS[key];
  if (!cfg) return;
  const draft = r18LsReadEditor(cfg);
  if (change(draft, cfg) !== false) r18LsPaintEditor(cfg, draft);
}
window.r18_lsEdAddSection = (key) => r18LsEditDraft(key, (draft) => {
  if (draft.sections.length >= 8) { toast('This sheet holds eight procedure sections.'); return false; }
  draft.sections.push({ id: 'sec' + (draft.sections.length + 1), heading: 'Section', steps: [''] });
});
window.r18_lsEdRemoveSection = (key, index) => r18LsEditDraft(key, (draft) => {
  if (draft.sections.length <= 1) { toast('Keep at least one procedure section.'); return false; }
  draft.sections.splice(index, 1);
});
window.r18_lsEdMoveSection = (key, index, dir) => r18LsEditDraft(key, (draft) => sieveEditorListMove(draft.sections, index, dir) ? true : false);
window.r18_lsEdAddStep = (key, index) => r18LsEditDraft(key, (draft) => {
  const section = draft.sections[index];
  if (!section) return false;
  if (section.steps.length >= 12) { toast('This section holds twelve steps.'); return false; }
  section.steps.push('');
});
window.r18_lsEdRemoveStep = (key, index, stepIndex) => r18LsEditDraft(key, (draft) => {
  const section = draft.sections[index];
  if (!section) return false;
  if (section.steps.length <= 1) { toast('Keep at least one step in this section.'); return false; }
  section.steps.splice(stepIndex, 1);
});
window.r18_lsEdMoveStep = (key, index, stepIndex, dir) => r18LsEditDraft(key, (draft) => {
  const section = draft.sections[index];
  return section && sieveEditorListMove(section.steps, stepIndex, dir) ? true : false;
});
window.r18_lsEdAddRow = (key, logKey) => r18LsEditDraft(key, (draft, cfg) => {
  const log = cfg.logs.find(l => l.key === logKey);
  const rows = draft.logs[logKey] || [];
  if (rows.length >= log.max) { toast('This log holds ' + log.max + ' lines.'); return false; }
  const used = {};
  rows.forEach(row => { used[row.id] = true; });
  let n = rows.length + 1;
  while (used['r' + n]) n += 1;
  rows.push({ id: 'r' + n });
  draft.logs[logKey] = rows;
});
window.r18_lsEdRemoveRow = (key, logKey, index) => r18LsEditDraft(key, (draft) => {
  const rows = draft.logs[logKey] || [];
  if (rows.length <= 1) { toast('Keep at least one log line.'); return false; }
  rows.splice(index, 1);
});
window.r18_lsEdMoveRow = (key, logKey, index, dir) => r18LsEditDraft(key, (draft) => sieveEditorListMove(draft.logs[logKey] || [], index, dir) ? true : false);
window.r18_lsRestoreSheet = (key) => {
  const cfg = R18_LS[key];
  const root = document.getElementById('r18-' + key + '-editor');
  if (!cfg || !root) return;
  const sheet = r18LsNormalize(cfg, null);
  root.outerHTML = r18LsEditorHtml(cfg, sheet);
  r18LsPaintEditor(cfg, sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_lsCloseSheet = (key) => {
  const back = r18LsReturn[key];
  r18LsReturn[key] = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_lsSaveSheet = async (key) => {
  const cfg = R18_LS[key];
  if (!cfg) return;
  const draft = r18LsReadEditor(cfg);
  if (!String(draft.title || '').trim()) return toast('Enter the title on the sheet.');
  const sections = draft.sections.map(section => ({ id: section.id, heading: section.heading, steps: section.steps.map(step => String(step).trim()).filter(Boolean) })).filter(section => section.steps.length);
  if (!sections.length) return toast('Add at least one procedure step.');
  if (cfg.logs.some(log => !(draft.logs[log.key] || []).length)) return toast('Add at least one log line.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = r18LsTemplateRecord(cfg);
  const sheet = r18LsNormalize(cfg, Object.assign({}, draft, { sections: sections }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: cfg.name,
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!r18LsTemplateRecord(cfg)) upsertById(state.formTemplates, row);
  toast(cfg.short + ' form saved');
  const back = r18LsReturn[key];
  r18LsReturn[key] = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};


/* ---------- MECHANICAL SHAKER (THOROUGHNESS) VERIFICATION (AASHTO T 27) ---------- */
// Mechanical shakers. Coarse aggregate / Gilson / agg shakers use the aggregate shaker sheet.
const SHAKER_LIMIT_PCT = 0.5;
function shakerPct(row) {
  const passing = r18LsNum(row && row.passing);
  const total = r18LsNum(row && row.total);
  if (!(total > 0) || isNaN(passing)) return '';
  return (passing / total * 100).toFixed(2);
}
function shakerIdFrom(eq) {
  const fields = [eq && eq.serialNumber, eq && eq.refId, eq && eq.assetId, eq && eq.name, eq && eq.nickname, eq && eq.modelNumber];
  let m = null;
  for (const v of fields) { m = shakerIdKey(v).match(SHAKER_ID_RE); if (m) break; }
  return m ? 'TS1-' + m[2] : '';
}
function defaultShakerSheet() {
  return {
    formKey: SHAKER_FORM_ID,
    title: 'Mechanical Shaker (Thoroughness) Verification Procedure',
    subtitle: 'AASHTO T 27',
    organization: '',
    documentTitle: 'Equipment Calibration Record',
    labels: {
      date: 'Date',
      inspector: 'Calibrated By',
      previous: 'Previous Calibration Date',
      nextDue: 'Next Due',
      approvedBy: 'Approved By',
      approvedDate: 'Date Approved',
      signature: 'Signature',
      equipmentChecked: 'Equipment Checked',
      purpose: 'Purpose',
      equipment: 'Inspection Equipment Required',
      tolerance: 'Tolerance',
      procedure: 'Procedure',
      frequency: 'Frequency',
      action: 'Action Recommended',
      actionOther: 'Other',
      calEquipment: 'Calibration Equipment',
      shakerSerial: 'Serial Number',
      minutes: 'Minutes Shaken',
      notes: 'Notes',
    },
    texts: {
      equipmentChecked: 'Coarse & Fine Screen Shakers',
      purpose: 'This method provides instructions for checking the thoroughness of sieving of mechanical shaker.',
      equipment: 'Set of 8\u201d sieves 1 \u00bd\u201d to No. 200\nBalance, readable to 0.1 g, 20,000 g capacity',
      tolerance: 'The tolerance of thoroughness of sieving can be found in the test methods listed above.',
      frequency: '12 Months',
      notesPrompt: '',
    },
    columns: {
      rows: {
        sieveSerial: 'Cover/Serial No.',
        sieveSize: 'Sieve Size',
        passing: '(B) Weight Passing Hand Shaking',
        total: '(A) Total Wt.',
        pct: 'AASHTO 0.5% Max (B/A)x100',
      },
    },
    sections: [
      { id: 'proc', heading: 'Procedure', steps: [
        'Place an appropriate size sample into the shaker being checked. Record total weight of Sample (A). Set the timer for required time (approximately 10-15 min.) to meet specifications (not more than 0.5% by weight of the total sample passes a given sieve in 1 minute).',
        'Remove a screen from the shaker if it is a Gilson.',
        'Place the material from the screen into a 8\u201d diameter sieve, (do not overload) with the same opening size and strike the side of the sieve sharply and with an upward motion against the heel of the other hand at the rate of about 150 times per minute, turn the sieve about one sixth of a revolution at intervals of about 25 strokes. Weigh and record the weight of material that has passed (B).',
        'Calculate thoroughness on the Calibration Record Form to determine if the 15 minute trial is adequate.',
        'In determining the sufficiency of sieving for sizes larger than the #4 sieve, limit the material on the sieve to a single layer of particles.',
      ] },
    ],
    logs: { rows: r18LsRows(10) },
  };
}
R18_LS.shk = {
  key: 'shk',
  formId: SHAKER_FORM_ID,
  name: 'Mechanical shaker verification',
  short: 'Mechanical shaker',
  recordTitle: 'Mechanical Shaker (Thoroughness) Verification',
  revision: 'mech-shaker-t27',
  fileBase: 'Mechanical-Shaker-Verification',
  opensFor: 'A mechanical shaker',
  editorWhen: 'a mechanical shaker is verified',
  defaults: defaultShakerSheet,
  flatProcedure: true,
  header: [
    { key: 'date', type: 'date' },
    { key: 'inspector', type: 'text' },
    { key: 'previous', type: 'date' },
    { key: 'nextDue', type: 'date' },
    { key: 'approvedBy', type: 'text' },
    { key: 'approvedDate', type: 'date' },
    { key: 'signature', type: 'text' },
  ],
  extras: [
    { key: 'frequency', type: 'static', text: 'frequency', where: 'beforeLog' },
    { key: 'action', type: 'select', options: ['Repair', 'Replace', 'None', 'Other'], where: 'beforeLog' },
    { key: 'actionOther', type: 'text', where: 'beforeLog' },
    { key: 'calEquipment', type: 'text', where: 'beforeLog' },
    { key: 'shakerSerial', type: 'text', where: 'beforeLog' },
    { key: 'minutes', type: 'text', where: 'beforeLog' },
  ],
  required: ['minutes'],
  textsBefore: [
    { key: 'equipmentChecked', kind: 'inline' },
    { key: 'purpose', kind: 'para' },
    { key: 'equipment', kind: 'numbered' },
    { key: 'tolerance', kind: 'para' },
  ],
  textsAfter: [],
  textsFooter: [],
  textCaptions: {
    equipmentChecked: 'Equipment checked',
    purpose: 'Purpose',
    equipment: 'Inspection equipment required, one line per item',
    tolerance: 'Tolerance',
    frequency: 'Frequency',
    notesPrompt: 'Sentence above the notes (blank for none)',
  },
  logs: [{
    key: 'rows',
    label: null,
    addLabel: '+ Add sieve',
    editorTitle: 'Calibration record log',
    editorLine: 'Sieve line',
    max: 24,
    columns: [
      { key: 'sieveSerial', type: 'text' },
      { key: 'sieveSize', type: 'text' },
      { key: 'passing', type: 'num' },
      { key: 'total', type: 'num' },
      { key: 'pct', type: 'calc', calc: shakerPct },
    ],
    pdfCols: [1.3, 1.2, 1.8, 1.4, 1.7],
    pdfHeaderH: 0.4,
  }],
  prefill: (eq, proc) => ({
    calEquipment: 'Mechanical Shaker',
    shakerSerial: shakerIdFrom(eq) || eq.serialNumber || eq.refId || '',
    previous: isoDay(proc && proc.lastCompletedAt) || '',
  }),
  rowError: (log, row, n) => {
    if (!String(row.sieveSize || '').trim()) return 'Enter the sieve size on log line ' + n + '.';
    if (isNaN(r18LsNum(row.passing))) return 'Enter (B), the weight passing by hand shaking, on log line ' + n + '.';
    if (!(r18LsNum(row.total) > 0)) return 'Enter (A), the total weight, on log line ' + n + '.';
    return '';
  },
  emptyMessage: 'Fill in at least one sieve in the log.',
  result: (data) => r18LsFilledRows(R18_LS.shk.logs[0], data).some(item => Number(shakerPct(item.row)) > SHAKER_LIMIT_PCT) ? 'fail' : 'pass',
};
function normalizeShakerSheet(raw) { return r18LsNormalize(R18_LS.shk, raw); }
function shakerDataFrom(raw, eq, proc, sheet) { return r18LsDataFrom(R18_LS.shk, raw, eq, proc, sheet); }
function shakerFormHtml(eq, proc, data, opts) { return r18LsFormHtml(R18_LS.shk, eq, proc, data, opts); }
function openShakerForm(proc, eq, back, record, options) { return r18LsOpenForm(R18_LS.shk, proc, eq, back, record, options); }
function shakerCompleteError(data) { return r18LsCompleteError(R18_LS.shk, data); }
function shakerResult(data) { return R18_LS.shk.result(data); }
function writeShakerPdf(data) {
  // r18PdfBegin, r18PdfResetStroke, r18PdfTable, r18PdfPadRows(R18_PDF_MIN_LOG_ROWS) and the signature block run in r18LsWritePdf.
  return r18LsWritePdf(R18_LS.shk, data);
}
function shakerFormLibraryCard() { return r18LsLibraryCard(R18_LS.shk); }
window.r18_editShakerSheet = () => window.r18_lsEditSheet('shk');


/* ---------- AGGREGATE SHAKER VERIFICATION (AASHTO T 27) ---------- */
// Agg Shaker / Gilson / coarse aggregate shaker. Same DelDOT paper as the thoroughness
// sheet; a separate form so mechanical shakers keep mech_shaker_thoroughness.
function defaultAggShakerSheet() {
  const sheet = defaultShakerSheet();
  sheet.formKey = AGG_SHAKER_FORM_ID;
  sheet.texts.purpose = 'This method provides instructions for checking the thoroughness of sieving of mechanical shakers.';
  // The aggregate shaker is a Gilson: it holds Gilson screens, not 8\u201d sieves. The 8\u201d sieve in
  // step 3 stays; it is the hand sieve used to check the material taken off a Gilson screen.
  sheet.texts.equipment = 'Set of Gilson screens\nBalance, readable to 0.1 g., 20,000 g. capacity';
  sheet.sections[0].steps[1] = 'Remove a Gilson screen from the shaker.';
  sheet.labels.shakerSerial = 'Mechanical Shaker Serial Number';
  sheet.columns.rows.sieveSerial = 'Sieve Serial No.';
  sheet.columns.rows.passing = '(B) Weight Passing, Hand Shaking';
  sheet.columns.rows.pct = 'AASHTO 0.5% Max (B/A) 100';
  return sheet;
}
R18_LS.agg = {
  key: 'agg',
  formId: AGG_SHAKER_FORM_ID,
  name: 'Aggregate shaker verification',
  short: 'Aggregate shaker',
  recordTitle: 'Aggregate Shaker Verification',
  revision: 'agg-shaker-t27',
  fileBase: 'Aggregate-Shaker-Verification',
  opensFor: 'An aggregate shaker (Gilson / coarse agg)',
  editorWhen: 'an aggregate shaker is verified',
  defaults: defaultAggShakerSheet,
  flatProcedure: true,
  header: R18_LS.shk.header,
  extras: R18_LS.shk.extras,
  required: R18_LS.shk.required,
  textsBefore: R18_LS.shk.textsBefore,
  textsAfter: R18_LS.shk.textsAfter,
  textsFooter: R18_LS.shk.textsFooter,
  textCaptions: R18_LS.shk.textCaptions,
  logs: R18_LS.shk.logs,
  prefill: R18_LS.shk.prefill,
  rowError: R18_LS.shk.rowError,
  emptyMessage: R18_LS.shk.emptyMessage,
  result: (data) => r18LsFilledRows(R18_LS.agg.logs[0], data).some(item => Number(shakerPct(item.row)) > SHAKER_LIMIT_PCT) ? 'fail' : 'pass',
};
function normalizeAggShakerSheet(raw) { return r18LsNormalize(R18_LS.agg, raw); }
function aggShakerDataFrom(raw, eq, proc, sheet) { return r18LsDataFrom(R18_LS.agg, raw, eq, proc, sheet); }
function aggShakerFormHtml(eq, proc, data, opts) { return r18LsFormHtml(R18_LS.agg, eq, proc, data, opts); }
function openAggShakerForm(proc, eq, back, record, options) { return r18LsOpenForm(R18_LS.agg, proc, eq, back, record, options); }
function aggShakerCompleteError(data) { return r18LsCompleteError(R18_LS.agg, data); }
function aggShakerResult(data) { return R18_LS.agg.result(data); }
function writeAggShakerPdf(data) {
  return r18LsWritePdf(R18_LS.agg, data);
}
function aggShakerFormLibraryCard() { return r18LsLibraryCard(R18_LS.agg); }
window.r18_editAggShakerSheet = () => window.r18_lsEditSheet('agg');


/* ---------- OVEN TEMPERATURE VERIFICATION ---------- */
const OVEN_TOLERANCE_C = 3;
function defaultOvenSheet() {
  return {
    formKey: OVEN_FORM_ID,
    title: 'Oven Temperature Verification Form',
    subtitle: '',
    organization: 'Delaware Department of Transportation \u2013 Materials and Research Section, Dover',
    documentTitle: 'Annual Verification of Oven Temperature',
    labels: {
      date: 'Date',
      lastDone: 'Last Done',
      nextDue: 'Next Due',
      inspector: 'Inspector/Verifier',
      approvedBy: 'Approved By',
      approvedDate: 'Date Approved',
      signature: 'Signature',
      purpose: 'Purpose',
      scope: 'Scope',
      method: 'Verification Method',
      procedure: 'Procedure',
      log: 'Oven Temperature Verification Log',
      notesList: 'Notes',
      thermometerNo: 'Thermometer No.',
      notes: 'Comments',
    },
    texts: {
      purpose: 'This form documents the annual verification of oven temperature stability, ensuring compliance with departmental standards for material testing, with a focus on sand bath calibration using a verified thermometer.',
      scope: 'This form applies to all ovens maintained by the Delaware DOT Materials and Research Section for temperature-sensitive testing.',
      method: 'Use a calibrated, verified thermometer placed in a sand bath within the oven to measure temperature stability.\nEnsure the oven reaches and maintains the specified temperature setting.\nRecord temperature readings at multiple intervals to verify consistency.',
      notesList: 'Conduct verification annually or when put into service.\nUse a sand bath to ensure consistent temperature measurement.',
      notesPrompt: 'Note any repairs, replacements, or deviations from standards.',
    },
    columns: {
      rows: {
        ovenNo: 'Oven #',
        reading: 'Thermometer Reading (\u00b0C)',
        setting: 'Oven Setting (\u00b0C)',
        time: 'Test Time (min)',
        pf: 'Pass/Fail',
      },
    },
    sections: [
      { id: 'steps', heading: 'Verification Steps', steps: [
        'Clean the oven interior to remove any debris, dust, or residue that may affect temperature accuracy. Ensure the oven is free from damage or distortion.',
        'Place a verified thermometer in a sand bath inside the oven.',
        'Set the oven to the desired temperature setting and allow it to equilibrate.',
        'Record the temperature reading after stabilization (approximately 1 hour).',
        'Check and record the temperature at regular intervals (e.g., every 15 minutes) for at least 1 hour to confirm stability.',
        'Adjust the oven setting if necessary to match the thermometer reading.',
      ] },
      { id: 'accept', heading: 'Acceptance Criteria', steps: [
        'The oven temperature must be within \u00b13\u00b0C of the specified setting.',
        'No significant fluctuations or deviations beyond tolerance.',
        'Reject ovens that fail these criteria and flag for repair or replacement.',
      ] },
      { id: 'docs', heading: 'Documentation', steps: [
        'Record verification results in the Oven Temperature Verification Log below.',
        'Note any repairs, replacements, or deviations from standards.',
        'Obtain supervisor approval for verified ovens.',
      ] },
    ],
    logs: { rows: r18LsRows(8) },
  };
}
R18_LS.oven = {
  key: 'oven',
  formId: OVEN_FORM_ID,
  name: 'Oven temperature verification',
  short: 'Oven temperature',
  recordTitle: 'Oven Temperature Verification',
  revision: 'oven-temperature',
  fileBase: 'Oven-Temperature-Verification',
  opensFor: 'An oven',
  editorWhen: 'an oven is verified',
  defaults: defaultOvenSheet,
  flatProcedure: false,
  header: [
    { key: 'date', type: 'date' },
    { key: 'lastDone', type: 'date' },
    { key: 'nextDue', type: 'date' },
    { key: 'inspector', type: 'text' },
    { key: 'approvedBy', type: 'text' },
    { key: 'approvedDate', type: 'date' },
    { key: 'signature', type: 'text' },
  ],
  extras: [
    { key: 'thermometerNo', type: 'text', where: 'afterLog' },
  ],
  textsBefore: [
    { key: 'purpose', kind: 'para' },
    { key: 'scope', kind: 'para' },
    { key: 'method', kind: 'bullets' },
  ],
  textsAfter: [
    { key: 'notesList', kind: 'bullets' },
  ],
  textsFooter: [],
  textCaptions: {
    purpose: 'Purpose',
    scope: 'Scope',
    method: 'Verification method, one line per bullet',
    notesList: 'Notes under the log, one line per bullet',
    notesPrompt: 'Sentence above the comments box',
  },
  logs: [{
    key: 'rows',
    label: 'log',
    addLabel: '+ Add reading',
    editorTitle: 'Verification log',
    editorLine: 'Log line',
    max: 24,
    columns: [
      { key: 'ovenNo', type: 'text' },
      { key: 'reading', type: 'num' },
      { key: 'setting', type: 'num' },
      { key: 'time', type: 'num' },
      { key: 'pf', type: 'pf' },
    ],
    pdfCols: [1.2, 2.0, 1.7, 1.4, 1.1],
  }],
  prefill: (eq, proc) => ({ lastDone: isoDay(proc && proc.lastCompletedAt) || '' }),
  rowError: (log, row, n) => {
    if (!String(row.ovenNo || '').trim()) return 'Enter the oven number on log line ' + n + '.';
    const reading = r18LsNum(row.reading);
    const setting = r18LsNum(row.setting);
    if (isNaN(reading)) return 'Enter the thermometer reading on log line ' + n + '.';
    if (isNaN(setting)) return 'Enter the oven setting on log line ' + n + '.';
    const pf = String(row.pf || '').trim().toUpperCase();
    if (pf !== 'P' && pf !== 'F') return 'Choose Pass or Fail on log line ' + n + '.';
    if (pf === 'P' && Math.abs(reading - setting) > OVEN_TOLERANCE_C) return 'Log line ' + n + ' is more than \u00b13\u00b0C from the setting. Mark it F or recheck the reading.';
    return '';
  },
  emptyMessage: 'Fill in at least one oven reading in the log.',
  result: (data) => (r18LsAnyFail(R18_LS.oven, data) ? 'fail' : 'pass'),
};
function normalizeOvenSheet(raw) { return r18LsNormalize(R18_LS.oven, raw); }
function ovenDataFrom(raw, eq, proc, sheet) { return r18LsDataFrom(R18_LS.oven, raw, eq, proc, sheet); }
function ovenFormHtml(eq, proc, data, opts) { return r18LsFormHtml(R18_LS.oven, eq, proc, data, opts); }
function openOvenForm(proc, eq, back, record, options) { return r18LsOpenForm(R18_LS.oven, proc, eq, back, record, options); }
function ovenCompleteError(data) { return r18LsCompleteError(R18_LS.oven, data); }
function ovenResult(data) { return R18_LS.oven.result(data); }
function writeOvenPdf(data) {
  // r18PdfBegin, r18PdfResetStroke, r18PdfTable, r18PdfPadRows(R18_PDF_MIN_LOG_ROWS) and the signature block run in r18LsWritePdf.
  return r18LsWritePdf(R18_LS.oven, data);
}
function ovenFormLibraryCard() { return r18LsLibraryCard(R18_LS.oven); }
window.r18_editOvenSheet = () => window.r18_lsEditSheet('oven');


/* ---------- CONICAL MOLD AND TAMPER VERIFICATION ---------- */
function coneOutside(value, min, max) {
  const n = r18LsNum(value);
  return !isNaN(n) && (n < min || n > max);
}
function defaultConeSheet() {
  return {
    formKey: CONE_FORM_ID,
    title: 'Conical Mold and Tamper Verification',
    subtitle: '',
    organization: 'Delaware Department of Transportation, Materials and Research, Dover, Delaware',
    documentTitle: '',
    labels: {
      reason: 'Reason',
      date: 'Date',
      balance: 'Balance',
      previous: 'Previous',
      caliper: 'Caliper',
      nextDue: 'Next Due',
      moldSerial: 'Serial No. Mold',
      tamperSerial: 'Serial No. Tamper',
      procedure: 'Procedure',
      molds: '',
      tampers: '',
      notes: 'Remarks',
      inspector: 'Verified By',
      approvedBy: 'Approved',
      approvedDate: 'Date Approved',
      signature: 'Signature',
    },
    texts: {
      notesPrompt: '',
      footer: 'MOLD&TAMP2.DOC   September 8, 2002',
    },
    columns: {
      molds: {
        moldNo: 'Mold No.',
        top: 'Top 40+/-3mm',
        base: 'Base 90+/-3mm',
        side: 'Side min .8mm',
        pf: 'Pass/Fail',
      },
      tampers: {
        tamperNo: 'Tamper No.',
        wt: 'Wt, 340+/-15g',
        face: 'Face dia, 25+/-3mm',
        pf: 'Pass/Fail',
      },
    },
    sections: [
      { id: 'proc', heading: 'Procedure', steps: [
        'Verify every 24 months or when put into service.',
        'Measure appropriate dimensions with the caliper.  For the mold it is the inside diameter.',
        'Weigh the tamper +/- 0.1g.',
        'Remove from service units that fail.',
      ] },
    ],
    logs: { molds: r18LsRows(2), tampers: r18LsRows(2) },
  };
}
R18_LS.cone = {
  key: 'cone',
  formId: CONE_FORM_ID,
  name: 'Conical mold and tamper verification',
  short: 'Cone & tamper',
  recordTitle: 'Conical Mold and Tamper Verification',
  revision: 'cone-tamper',
  fileBase: 'Conical-Mold-Tamper-Verification',
  opensFor: 'A conical mold and tamper',
  editorWhen: 'a conical mold and tamper are verified',
  defaults: defaultConeSheet,
  flatProcedure: true,
  header: [
    { key: 'reason', type: 'text' },
    { key: 'date', type: 'date' },
    { key: 'balance', type: 'text' },
    { key: 'previous', type: 'date' },
    { key: 'caliper', type: 'text' },
    { key: 'nextDue', type: 'date' },
    { key: 'moldSerial', type: 'text' },
    { key: 'tamperSerial', type: 'text' },
    { key: 'inspector', type: 'text', bottom: true },
    { key: 'approvedBy', type: 'text', bottom: true },
    { key: 'approvedDate', type: 'date', bottom: true },
    { key: 'signature', type: 'text', bottom: true, pdf: false },
  ],
  extras: [],
  textsBefore: [],
  textsAfter: [],
  textsFooter: [{ key: 'footer', kind: 'small' }],
  textCaptions: {
    notesPrompt: 'Sentence above the remarks (blank for none)',
    footer: 'Form number line at the bottom',
  },
  logs: [{
    key: 'molds',
    label: 'molds',
    addLabel: '+ Add mold',
    editorTitle: 'Mold table',
    editorLine: 'Mold line',
    max: 12,
    pdfPad: R18_PDF_MIN_LOG_ROWS / 2,
    columns: [
      { key: 'moldNo', type: 'text' },
      { key: 'top', type: 'num' },
      { key: 'base', type: 'num' },
      { key: 'side', type: 'num' },
      { key: 'pf', type: 'pf' },
    ],
    pdfCols: [1.6, 1.5, 1.5, 1.5, 1.3],
  }, {
    key: 'tampers',
    label: 'tampers',
    addLabel: '+ Add tamper',
    editorTitle: 'Tamper table',
    editorLine: 'Tamper line',
    max: 12,
    pdfPad: R18_PDF_MIN_LOG_ROWS / 2,
    columns: [
      { key: 'tamperNo', type: 'text' },
      { key: 'wt', type: 'num' },
      { key: 'face', type: 'num' },
      { key: 'pf', type: 'pf' },
    ],
    pdfCols: [1.9, 1.9, 1.9, 1.7],
  }],
  prefill: (eq, proc) => ({ previous: isoDay(proc && proc.lastCompletedAt) || '' }),
  rowError: (log, row, n) => {
    const pf = String(row.pf || '').trim().toUpperCase();
    if (log.key === 'molds') {
      if (!String(row.moldNo || '').trim()) return 'Enter the mold number on mold line ' + n + '.';
      if (pf !== 'P' && pf !== 'F') return 'Choose Pass or Fail on mold line ' + n + '.';
      const side = r18LsNum(row.side);
      if (pf === 'P' && (coneOutside(row.top, 37, 43) || coneOutside(row.base, 87, 93) || (!isNaN(side) && side < 0.8))) return 'Mold line ' + n + ' is outside the form\u2019s tolerances. Mark it F or recheck the readings.';
      return '';
    }
    if (!String(row.tamperNo || '').trim()) return 'Enter the tamper number on tamper line ' + n + '.';
    if (pf !== 'P' && pf !== 'F') return 'Choose Pass or Fail on tamper line ' + n + '.';
    if (pf === 'P' && (coneOutside(row.wt, 325, 355) || coneOutside(row.face, 22, 28))) return 'Tamper line ' + n + ' is outside the form\u2019s tolerances. Mark it F or recheck the readings.';
    return '';
  },
  emptyMessage: 'Fill in at least one mold or tamper line.',
  result: (data) => (r18LsAnyFail(R18_LS.cone, data) ? 'fail' : 'pass'),
};
function normalizeConeSheet(raw) { return r18LsNormalize(R18_LS.cone, raw); }
function coneDataFrom(raw, eq, proc, sheet) { return r18LsDataFrom(R18_LS.cone, raw, eq, proc, sheet); }
function coneFormHtml(eq, proc, data, opts) { return r18LsFormHtml(R18_LS.cone, eq, proc, data, opts); }
function openConeForm(proc, eq, back, record, options) { return r18LsOpenForm(R18_LS.cone, proc, eq, back, record, options); }
function coneCompleteError(data) { return r18LsCompleteError(R18_LS.cone, data); }
function coneResult(data) { return R18_LS.cone.result(data); }
function writeConePdf(data) {
  // r18PdfBegin, r18PdfResetStroke, r18PdfTable, r18PdfPadRows(R18_PDF_MIN_LOG_ROWS / 2 per table) and the signature block run in r18LsWritePdf.
  return r18LsWritePdf(R18_LS.cone, data);
}
function coneFormLibraryCard() { return r18LsLibraryCard(R18_LS.cone); }
window.r18_editConeSheet = () => window.r18_lsEditSheet('cone');


/* ---------- CUSTOM PROCEDURE FORMS ---------- */
let customFormSession = null;
const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'longtext', 'yesno', 'passfail', 'section', 'note', 'table'];
const CUSTOM_FORMS_SQL = [
  'CREATE TABLE IF NOT EXISTS public.r18_form_templates (',
  '  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),',
  '  lab_id UUID NOT NULL REFERENCES public.r18_labs(id) ON DELETE CASCADE,',
  '  name TEXT NOT NULL,',
  '  definition JSONB NOT NULL DEFAULT \'{}\'::jsonb,',
  '  active BOOLEAN NOT NULL DEFAULT TRUE,',
  '  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),',
  '  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()',
  ');',
  'ALTER TABLE public.r18_procedures ADD COLUMN IF NOT EXISTS form_template_id UUID REFERENCES public.r18_form_templates(id) ON DELETE SET NULL;',
  'ALTER TABLE public.r18_form_templates ENABLE ROW LEVEL SECURITY;',
  'DROP POLICY IF EXISTS "r18_form_templates authenticated read" ON public.r18_form_templates;',
  'DROP POLICY IF EXISTS "r18_form_templates authenticated write" ON public.r18_form_templates;',
  'CREATE POLICY "r18_form_templates authenticated read" ON public.r18_form_templates FOR SELECT TO authenticated USING (public.st_current_role() IS NOT NULL);',
  'CREATE POLICY "r18_form_templates authenticated write" ON public.r18_form_templates FOR ALL TO authenticated USING (public.st_current_role() IS NOT NULL) WITH CHECK (public.st_current_role() IS NOT NULL);',
  'GRANT SELECT, INSERT, UPDATE, DELETE ON public.r18_form_templates TO authenticated;',
].join('\n');

function customFormsSchemaMissing(error) {
  if (!error) return false;
  const msg = String(error.message || '') + ' ' + String(error.details || '') + ' ' + String(error.code || '');
  return error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204' || /does not exist|schema cache|form_template/i.test(msg);
}
async function loadFormTemplates() {
  if (!db) {
    state.formTemplates = [];
    state.customFormsReady = false;
    state.customFormsSchemaError = false;
    return;
  }
  const table = await db.from('r18_form_templates').select('id').limit(1);
  if (table.error) {
    state.formTemplates = [];
    state.customFormsReady = false;
    state.customFormsSchemaError = customFormsSchemaMissing(table.error);
    return;
  }
  const col = await db.from('r18_procedures').select('form_template_id').limit(1);
  if (col.error) {
    state.formTemplates = [];
    state.customFormsReady = false;
    state.customFormsSchemaError = customFormsSchemaMissing(col.error);
    return;
  }
  state.customFormsReady = true;
  state.customFormsSchemaError = false;
  state.formTemplates = (await repo.query('form_templates', 'labId', state.currentLabId)).filter(Boolean);
}
function customFieldId() {
  return 'f' + Math.random().toString(36).slice(2, 10);
}
function customPrefillAllowed(type, prefill) {
  if (!prefill) return true;
  if (type === 'date') return prefill === 'today' || prefill === 'previous' || prefill === 'nextDue';
  if (type === 'text' || type === 'number' || type === 'longtext') return prefill === 'equipmentName' || prefill === 'serial' || prefill === 'viewer' || prefill === 'procedureName';
  return false;
}
function normalizeCustomField(raw) {
  const type = raw && CUSTOM_FIELD_TYPES.indexOf(raw.type) >= 0 ? raw.type : 'text';
  const field = {
    id: (raw && raw.id) || customFieldId(),
    type: type,
    label: String((raw && raw.label) || ''),
    required: !!(raw && raw.required) && type !== 'section' && type !== 'note',
    prefill: customPrefillAllowed(type, raw && raw.prefill) ? (raw.prefill || '') : '',
    text: type === 'note' ? String((raw && raw.text) || '') : '',
  };
  if (type === 'table') {
    const cols = Array.isArray(raw && raw.columns) ? raw.columns : [];
    field.columns = (cols.length ? cols : [{ label: 'Value', kind: 'text' }]).slice(0, 8).map(col => ({
      id: (col && col.id) || customFieldId(),
      label: String((col && col.label) || 'Column'),
      kind: col && col.kind === 'passfail' ? 'passfail' : 'text',
    }));
    field.rows = Math.max(1, Math.min(12, parseInt(raw && raw.rows, 10) || 2));
  }
  return field;
}
function blankCustomField(type) {
  if (type === 'table') {
    return normalizeCustomField({
      type: 'table',
      label: 'Measurements',
      rows: 2,
      columns: [
        { label: 'Standard', kind: 'text' },
        { label: 'Reading', kind: 'text' },
        { label: 'Pass/Fail', kind: 'passfail' },
      ],
    });
  }
  if (type === 'note') return normalizeCustomField({ type: 'note', label: 'Procedure', text: '' });
  if (type === 'section') return normalizeCustomField({ type: 'section', label: 'Section' });
  if (type === 'passfail') return normalizeCustomField({ type: 'passfail', label: 'Result', required: true });
  if (type === 'yesno') return normalizeCustomField({ type: 'yesno', label: 'Yes / No' });
  if (type === 'longtext') return normalizeCustomField({ type: 'longtext', label: 'Remarks' });
  if (type === 'date') return normalizeCustomField({ type: 'date', label: 'Date' });
  if (type === 'number') return normalizeCustomField({ type: 'number', label: 'Reading' });
  return normalizeCustomField({ type: 'text', label: '' });
}
function defaultCustomFields() {
  return [
    normalizeCustomField({ type: 'text', label: 'Instrument', prefill: 'equipmentName' }),
    normalizeCustomField({ type: 'date', label: 'Date', prefill: 'today', required: true }),
    normalizeCustomField({ type: 'text', label: 'Serial number', prefill: 'serial' }),
    normalizeCustomField({ type: 'date', label: 'Previous', prefill: 'previous' }),
    normalizeCustomField({ type: 'date', label: 'Next due', prefill: 'nextDue' }),
    normalizeCustomField({ type: 'longtext', label: 'Remarks' }),
    normalizeCustomField({ type: 'text', label: 'Verified by', prefill: 'viewer', required: true }),
    normalizeCustomField({ type: 'passfail', label: 'Result', required: true }),
  ];
}
function templateDefinition(template) {
  let def = template && template.definition;
  if (typeof def === 'string') {
    try { def = JSON.parse(def); } catch (e) { def = {}; }
  }
  if (!def || typeof def !== 'object') def = {};
  return {
    title: def.title || (template && template.name) || 'Procedure form',
    footer: def.footer || '',
    fields: Array.isArray(def.fields) ? def.fields.map(normalizeCustomField) : [],
  };
}
function procedureTemplate(proc) {
  if (!proc || !proc.formTemplateId) return null;
  const found = (state.formTemplates || []).find(t => t.id === proc.formTemplateId && t.active !== false) || null;
  if (!found) return null;
  const def = definitionObject(found);
  if (isDedicatedSheetDef(def)) return null;
  return found;
}
function procedureFormLabel(proc) {
  const explicit = procedureBuiltinFormKey(proc);
  if (explicit) {
    const form = r18BuiltinFormById(explicit);
    return form ? form.short : '';
  }
  const template = procedureTemplate(proc);
  if (template) return template.name;
  const eq = equipmentById(proc && proc.equipmentId);
  const form = r18BuiltinFormByKind(procedureSheetKind(eq, proc));
  return form ? form.short : '';
}
function procedureChoiceLabel(proc) {
  const eq = equipmentById(proc.equipmentId);
  return (eq && eq.name ? eq.name + ' — ' : '') + (proc.name || 'Procedure');
}
function customDraft(procedureId, templateId) {
  if (!templateId) return null;
  const rows = (state.procedureRecords || []).filter(r => {
    const bag = formBag(r);
    return r && r.procedureId === procedureId && bag.formId === 'custom' && bag.templateId === templateId && bag.status === 'draft';
  });
  rows.sort((a, b) => String(b.updatedAt || b.completedAt || '').localeCompare(String(a.updatedAt || a.completedAt || '')));
  return rows[0] || null;
}
function customBlankRow(field) {
  const row = {};
  (field && field.columns || []).forEach(col => { row[col.id] = ''; });
  return row;
}
function customPrefill(field, eq, proc) {
  const key = field.prefill || '';
  if (key === 'equipmentName') return (eq && (eq.manufacturer || eq.modelNumber || eq.name)) || '';
  if (key === 'serial') return (eq && (eq.serialNumber || eq.refId)) || '';
  if (key === 'today') return todayInput();
  if (key === 'previous') return isoDay(proc && proc.lastCompletedAt) || isoDay(eq && eq.lastCalibration);
  if (key === 'nextDue') {
    const today = todayInput();
    if (proc && proc.frequencyValue) return addFrequency(today + 'T12:00:00', proc.frequencyValue, proc.frequencyUnit).slice(0, 10);
    return isoDay(proc && proc.nextDueAt) || isoDay(eq && eq.nextCalibration);
  }
  if (key === 'viewer') return viewerName();
  if (key === 'procedureName') return (proc && proc.name) || '';
  return '';
}
function customStartingValues(fields, eq, proc, stored) {
  const values = {};
  (fields || []).forEach(field => {
    if (field.type === 'section' || field.type === 'note') return;
    if (field.type === 'table') {
      const rows = stored && Array.isArray(stored[field.id]) ? stored[field.id] : [];
      const count = Math.max(field.rows || 1, rows.length || 0, 1);
      const filled = [];
      for (let i = 0; i < Math.min(count, 30); i++) filled.push(Object.assign(customBlankRow(field), rows[i] || {}));
      values[field.id] = filled;
      return;
    }
    if (stored) values[field.id] = stored[field.id] != null ? String(stored[field.id]) : '';
    else values[field.id] = customPrefill(field, eq, proc);
  });
  return values;
}
function customFieldValue(fields, values, pred) {
  const field = (fields || []).find(pred);
  return field ? String((values && values[field.id]) || '').trim() : '';
}
function customCompletedBy(fields, values) {
  return customFieldValue(fields, values, f => f.prefill === 'viewer' || /verified|completed by|technician/i.test(f.label || '')) || viewerName();
}
function customDateValue(fields, values) {
  return customFieldValue(fields, values, f => f.type === 'date' && (f.prefill === 'today' || /^date$/i.test((f.label || '').trim())))
    || customFieldValue(fields, values, f => f.type === 'date');
}
function customNextDueValue(fields, values) {
  return customFieldValue(fields, values, f => f.prefill === 'nextDue');
}
function customNotes(fields, values) {
  return (fields || []).filter(f => f.type === 'longtext').map(f => {
    const value = String((values && values[f.id]) || '').trim();
    return value ? ((f.label ? f.label + ': ' : '') + value) : '';
  }).filter(Boolean).join('\n');
}
function customCompleteError(fields, values) {
  for (const field of fields || []) {
    if (field.type === 'section' || field.type === 'note') continue;
    if (field.type === 'table') {
      const rows = values[field.id] || [];
      const any = rows.some(row => (field.columns || []).some(col => String((row && row[col.id]) || '').trim()));
      if (field.required && !any) return 'Enter at least one value in ' + (field.label || 'the table') + '.';
      continue;
    }
    if (field.required && !String(values[field.id] || '').trim()) return 'Enter ' + (field.label || 'the required field') + '.';
  }
  return '';
}
function customResult(fields, values) {
  let fail = false;
  (fields || []).forEach(field => {
    if (field.type === 'passfail' && values[field.id] === 'F') fail = true;
    if (field.type === 'table') {
      (values[field.id] || []).forEach(row => {
        (field.columns || []).forEach(col => {
          if (col.kind === 'passfail' && row && row[col.id] === 'F') fail = true;
        });
      });
    }
  });
  return fail ? 'fail' : 'pass';
}
function procedureCorePayload(proc, extra) {
  const row = {
    id: proc.id,
    labId: proc.labId,
    equipmentId: proc.equipmentId,
    procedureType: proc.procedureType,
    name: proc.name,
    frequencyValue: proc.frequencyValue || 1,
    frequencyUnit: proc.frequencyUnit || 'months',
    lastCompletedAt: extra.lastCompletedAt,
    nextDueAt: extra.nextDueAt,
    instructions: proc.instructions || '',
    active: proc.active !== false,
  };
  if (proc.createdAt) row.createdAt = proc.createdAt;
  return row;
}
function customRecordPayload(record) {
  const row = {
    id: record.id,
    labId: record.labId,
    equipmentId: record.equipmentId,
    procedureId: record.procedureId,
    completedAt: record.completedAt,
    completedBy: record.completedBy || '',
    result: record.result,
    notes: record.notes || '',
    certificateNumber: record.certificateNumber || '',
    formData: record.formData || {},
    nextDueAt: record.nextDueAt || null,
  };
  if (record.createdAt) row.createdAt = record.createdAt;
  return row;
}
function customFormsSchemaHtml() {
  if (!state.customFormsSchemaError) {
    return '<div class="card mt-4 p-5"><div class="text-sm ink">The form list could not be loaded.</div><button class="btn btn-primary text-xs mt-3" onclick="r18_recheckCustomForms()">Check again</button></div>';
  }
  return '<div class="r18-schema"><div class="text-sm font-semibold ink">One database update turns on custom forms</div>' +
    '<p class="text-sm ink-2 mt-2">Run this once in the Supabase SQL editor, then click Check again. The same script is in supabase/migrations/20261110_r18_form_templates.sql. After that, new sheets are built here. Nothing else has to be added in code.</p>' +
    '<pre>' + escapeHtml(CUSTOM_FORMS_SQL) + '</pre>' +
    '<button class="btn btn-primary text-xs mt-3" onclick="r18_recheckCustomForms()">Check again</button></div>';
}
function renderProcedureFormsHtml() {
  if (state.customFormsReady == null) {
    loadFormTemplates().then(() => {
      if (state.currentTab === 'inventory' && state.inventorySubTab === 'procedure_forms') renderView();
    });
    return '<div class="p-8 text-sm ink-2">Checking the lab database…</div>';
  }
  if (!state.customFormsReady) return customFormsSchemaHtml();
  const forms = (state.formTemplates || []).filter(t => {
    if (t.active === false) return false;
    const def = definitionObject(t);
    return !isDedicatedSheetDef(def);
  });
  const procs = state.procedures || [];
  const options = procs.map(p => '<option value="' + p.id + '">' + escapeHtml(procedureChoiceLabel(p)) + '</option>').join('');
  const rows = forms.map(t => {
    const def = templateDefinition(t);
    const used = procs.filter(p => p.formTemplateId === t.id).length;
    return '<div class="px-4 py-3 border-b border-line-2 last:border-0">' +
      '<div class="flex justify-between gap-3 flex-wrap items-start">' +
      '<div><div class="text-sm font-medium ink">' + escapeHtml(t.name) + '</div>' +
      '<div class="text-xs ink-2">' + escapeHtml(def.title) + ' · ' + def.fields.length + ' fields · attached to ' + used + '</div></div>' +
      '<div class="flex gap-1 flex-wrap"><button type="button" class="btn btn-ghost text-xs" onclick="r18_openFormBuilder(\'' + t.id + '\')">Edit</button>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_duplicateCustomForm(\'' + t.id + '\')">Duplicate</button>' +
      '<button type="button" class="btn btn-danger text-xs" onclick="r18_deleteCustomForm(\'' + t.id + '\')">Delete</button></div></div>' +
      (procs.length
        ? '<div class="flex gap-2 mt-2 flex-wrap items-center"><select class="select" id="attach-' + t.id + '" style="max-width:420px"><option value="">Attach to a procedure…</option>' + options + '</select><button type="button" class="btn btn-primary text-xs" onclick="r18_attachCustomForm(\'' + t.id + '\')">Attach</button></div>'
        : '<div class="text-xs ink-2 mt-2">Add a procedure on a piece of equipment, then come back and attach this form.</div>') +
      '</div>';
  }).join('');
  return caliperFormLibraryCard() + sieveFormLibraryCard() + grooveFormLibraryCard() + hydroFormLibraryCard() + glassFormLibraryCard() + pycFormLibraryCard() + unitwtFormLibraryCard() + laFormLibraryCard() + laspFormLibraryCard() + tampFormLibraryCard() + shakerFormLibraryCard() + aggShakerFormLibraryCard() + ovenFormLibraryCard() + coneFormLibraryCard() + '<div class="card mt-4"><div class="px-4 py-3 border-b border-line-2 flex justify-between items-center gap-3 flex-wrap">' +
    '<div><div class="text-sm font-semibold ink">Procedure forms (' + forms.length + ')</div>' +
    '<div class="text-xs ink-2">Build a sheet once, attach it to any procedure, and Perform Procedure opens it for the tech.</div></div>' +
    '<button type="button" class="btn btn-primary text-xs" onclick="r18_openFormBuilder()">+ New form</button></div>' +
    (rows || '<div class="p-8 text-center text-sm ink-2">No forms yet. New form starts with the usual header. Add the instructions and the readings table from the paper sheet.</div>') +
    '</div>';
}
function formBuilderTypeOptions(selected) {
  const types = [
    ['text', 'Short text'], ['number', 'Number'], ['date', 'Date'], ['longtext', 'Long text'],
    ['yesno', 'Yes / No'], ['passfail', 'Pass / Fail'], ['section', 'Section heading'],
    ['note', 'Instructions'], ['table', 'Table'],
  ];
  return types.map(pair => '<option value="' + pair[0] + '"' + (selected === pair[0] ? ' selected' : '') + '>' + pair[1] + '</option>').join('');
}
function formBuilderPrefillOptions(type, selected) {
  const all = [
    ['', 'No prefill'],
    ['equipmentName', 'Equipment name'],
    ['serial', 'Serial or reference ID'],
    ['viewer', 'Person signed in'],
    ['procedureName', 'Procedure name'],
    ['today', "Today's date"],
    ['previous', 'Previous completion'],
    ['nextDue', 'Next due date'],
  ];
  return all.filter(opt => !opt[0] || customPrefillAllowed(type, opt[0])).map(opt =>
    '<option value="' + opt[0] + '"' + (selected === opt[0] ? ' selected' : '') + '>' + escapeHtml(opt[1]) + '</option>'
  ).join('');
}
function formBuilderFieldHtml(field, index, total) {
  const fillable = field.type !== 'section' && field.type !== 'note';
  const prefill = fillable && field.type !== 'yesno' && field.type !== 'passfail' && field.type !== 'table'
    ? '<label class="text-xs ink-2">Prefill<select class="select fb-prefill" onchange="r18_formBuilderType()">' + formBuilderPrefillOptions(field.type, field.prefill) + '</select></label>'
    : '';
  const required = fillable
    ? '<label class="text-xs ink-2" style="display:flex;align-items:center;gap:6px;padding-bottom:8px"><input type="checkbox" class="fb-required"' + (field.required ? ' checked' : '') + ' /> Required</label>'
    : '';
  let extra = '';
  if (field.type === 'note') {
    extra = '<textarea class="textarea fb-note" rows="3" placeholder="Steps the tech reads on the sheet">' + escapeHtml(field.text || '') + '</textarea>';
  }
  if (field.type === 'table') {
    const cols = (field.columns || []).map(col =>
      '<div class="r18-fb-col" data-col-id="' + col.id + '"><input class="input fb-col-label" value="' + escapeHtml(col.label || '') + '" placeholder="Column name" />' +
      '<select class="select fb-col-kind"><option value="text"' + (col.kind !== 'passfail' ? ' selected' : '') + '>Text</option><option value="passfail"' + (col.kind === 'passfail' ? ' selected' : '') + '>Pass / Fail</option></select>' +
      '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderRemoveCol(\'' + field.id + '\',\'' + col.id + '\')">Remove</button></div>'
    ).join('');
    extra = '<div class="r18-fb-cols"><div class="text-xs ink-2">Columns</div>' + cols +
      '<div class="flex gap-2 items-center mt-2 flex-wrap"><button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAddCol(\'' + field.id + '\')">Add column</button>' +
      '<label class="text-xs ink-2">Starting rows <input class="input fb-rows" type="number" min="1" max="12" value="' + (field.rows || 2) + '" style="width:80px;display:inline-block" /></label></div></div>';
  }
  return '<div class="r18-fb-field" data-field-id="' + field.id + '"><div class="r18-fb-top">' +
    '<label class="grow text-xs ink-2">' + (field.type === 'note' ? 'Heading' : 'Label') + '<input class="input fb-label" value="' + escapeHtml(field.label || '') + '" /></label>' +
    '<label class="text-xs ink-2">Type<select class="select fb-type" onchange="r18_formBuilderType()">' + formBuilderTypeOptions(field.type) + '</select></label>' +
    prefill + required +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderMove(\'' + field.id + '\',-1)"' + (index === 0 ? ' disabled' : '') + '>Up</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderMove(\'' + field.id + '\',1)"' + (index === total - 1 ? ' disabled' : '') + '>Down</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderRemove(\'' + field.id + '\')">Remove</button>' +
    '</div>' + extra + '</div>';
}
function paintFormBuilder(draft) {
  const fields = (draft.fields || []).map((field, index) => formBuilderFieldHtml(field, index, draft.fields.length)).join('');
  showModal(
    '<div class="p-5" id="r18-form-builder"><div class="r18-form-top"><div><div class="r18-form-kicker">Procedure form</div>' +
    '<h2 class="text-xl serif font-semibold ink">' + (draft.id ? 'Edit form' : 'New form') + '</h2>' +
    '<div class="text-sm ink-2">Add the blanks the tech fills in. A saved sheet keeps the fields it was filled with.</div></div>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeModal()">Close</button></div>' +
    '<input type="hidden" id="fb-id" value="' + escapeHtml(draft.id || '') + '" />' +
    '<div class="grid grid-cols-2 gap-3"><div><label class="label">Form name</label><input class="input" id="fb-name" value="' + escapeHtml(draft.name || '') + '" placeholder="Balance verification" /></div>' +
    '<div><label class="label">Title on the sheet</label><input class="input" id="fb-title" value="' + escapeHtml(draft.title || '') + '" placeholder="Calibration of Balances" /></div></div>' +
    '<div class="mt-3"><label class="label">Footer</label><input class="input" id="fb-footer" value="' + escapeHtml(draft.footer || '') + '" placeholder="Optional line at the bottom of the sheet" /></div>' +
    '<div class="text-sm font-semibold ink mt-4">Fields</div>' + (fields || '<div class="text-sm ink-2 mt-2">Add a field to start the sheet.</div>') +
    '<div class="flex flex-wrap gap-2 mt-3">' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'text\')">Short text</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'number\')">Number</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'date\')">Date</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'longtext\')">Long text</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'passfail\')">Pass / fail</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'yesno\')">Yes / no</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'section\')">Heading</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'note\')">Instructions</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_formBuilderAdd(\'table\')">Table</button>' +
    '</div><div class="flex justify-end gap-2 mt-4">' +
    '<button type="button" class="btn btn-ghost" onclick="r18_previewCustomForm()">Preview</button>' +
    '<button type="button" class="btn btn-primary" id="fb-save" onclick="r18_saveFormBuilder()">Save form</button></div></div>',
    { form: true, lock: true }
  );
}
function readFormBuilder() {
  const fields = [];
  document.querySelectorAll('#r18-form-builder [data-field-id]').forEach(row => {
    const type = row.querySelector('.fb-type') ? row.querySelector('.fb-type').value : 'text';
    const raw = {
      id: row.dataset.fieldId,
      type: type,
      label: row.querySelector('.fb-label') ? row.querySelector('.fb-label').value : '',
      required: !!(row.querySelector('.fb-required') && row.querySelector('.fb-required').checked),
      prefill: row.querySelector('.fb-prefill') ? row.querySelector('.fb-prefill').value : '',
      text: row.querySelector('.fb-note') ? row.querySelector('.fb-note').value : '',
    };
    if (type === 'table') {
      raw.columns = [];
      row.querySelectorAll('[data-col-id]').forEach(col => {
        raw.columns.push({
          id: col.dataset.colId,
          label: col.querySelector('.fb-col-label') ? col.querySelector('.fb-col-label').value : '',
          kind: col.querySelector('.fb-col-kind') ? col.querySelector('.fb-col-kind').value : 'text',
        });
      });
      raw.rows = row.querySelector('.fb-rows') ? row.querySelector('.fb-rows').value : 2;
    }
    fields.push(normalizeCustomField(raw));
  });
  return {
    id: document.getElementById('fb-id') ? document.getElementById('fb-id').value : '',
    name: document.getElementById('fb-name') ? document.getElementById('fb-name').value.trim() : '',
    title: document.getElementById('fb-title') ? document.getElementById('fb-title').value.trim() : '',
    footer: document.getElementById('fb-footer') ? document.getElementById('fb-footer').value.trim() : '',
    fields: fields,
  };
}
window.r18_recheckCustomForms = async () => {
  state.customFormsReady = null;
  await loadFormTemplates();
  state.inventorySubTab = 'procedure_forms';
  renderView();
};
window.r18_openFormBuilder = (id) => {
  if (!state.customFormsReady) return toast('Custom forms are not available until the database update is in place.');
  const existing = id ? (state.formTemplates || []).find(t => t.id === id) : null;
  if (id && !existing) return toast('That form is no longer in this lab.');
  const existingDef = existing ? definitionObject(existing) : null;
  if (existingDef && existingDef.formKey === CALIPER_FORM_ID) return window.r18_editCaliperSheet();
  if (existingDef && existingDef.formKey === SIEVE_FORM_ID) return window.r18_editSieveSheet();
  if (existingDef && existingDef.formKey === GROOVE_FORM_ID) return window.r18_editGrooveSheet();
  if (existingDef && existingDef.formKey === HYDRO_FORM_ID) return window.r18_editHydroSheet();
  if (existingDef && existingDef.formKey === GLASS_FORM_ID) return window.r18_editGlassSheet();
  if (existingDef && existingDef.formKey === PYC_FORM_ID) return window.r18_editPycSheet();
  if (existingDef && existingDef.formKey === UNITWT_FORM_ID) return window.r18_editUnitWtSheet();
  if (existingDef && existingDef.formKey === LA_FORM_ID) return window.r18_editLaSheet();
  if (existingDef && existingDef.formKey === LASP_FORM_ID) return window.r18_editLaSpheresSheet();
  if (existingDef && existingDef.formKey === TAMP_FORM_ID) return window.r18_editTampSheet();
  if (existingDef && existingDef.formKey === SHAKER_FORM_ID) return window.r18_editShakerSheet();
  if (existingDef && existingDef.formKey === AGG_SHAKER_FORM_ID) return window.r18_editAggShakerSheet();
  if (existingDef && existingDef.formKey === OVEN_FORM_ID) return window.r18_editOvenSheet();
  if (existingDef && existingDef.formKey === CONE_FORM_ID) return window.r18_editConeSheet();
  const def = existing ? templateDefinition(existing) : { title: '', footer: '', fields: defaultCustomFields() };
  paintFormBuilder({
    id: existing ? existing.id : '',
    name: existing ? existing.name : '',
    title: existing ? def.title : '',
    footer: def.footer,
    fields: def.fields,
  });
};
window.r18_formBuilderType = () => { paintFormBuilder(readFormBuilder()); };
window.r18_formBuilderAdd = (type) => {
  const draft = readFormBuilder();
  if (draft.fields.length >= 40) return toast('A form can have 40 fields.');
  draft.fields.push(blankCustomField(type));
  paintFormBuilder(draft);
};
window.r18_formBuilderRemove = (id) => {
  const draft = readFormBuilder();
  draft.fields = draft.fields.filter(field => field.id !== id);
  paintFormBuilder(draft);
};
window.r18_formBuilderMove = (id, dir) => {
  const draft = readFormBuilder();
  const index = draft.fields.findIndex(field => field.id === id);
  const next = index + dir;
  if (index < 0 || next < 0 || next >= draft.fields.length) return;
  const swap = draft.fields[index];
  draft.fields[index] = draft.fields[next];
  draft.fields[next] = swap;
  paintFormBuilder(draft);
};
window.r18_formBuilderAddCol = (fieldId) => {
  const draft = readFormBuilder();
  const field = draft.fields.find(item => item.id === fieldId);
  if (!field || field.type !== 'table') return;
  if ((field.columns || []).length >= 8) return toast('A table can have 8 columns.');
  field.columns.push({ id: customFieldId(), label: 'Column', kind: 'text' });
  paintFormBuilder(draft);
};
window.r18_formBuilderRemoveCol = (fieldId, colId) => {
  const draft = readFormBuilder();
  const field = draft.fields.find(item => item.id === fieldId);
  if (!field || !field.columns || field.columns.length <= 1) return toast('Keep at least one column.');
  field.columns = field.columns.filter(col => col.id !== colId);
  paintFormBuilder(draft);
};
window.r18_saveFormBuilder = async () => {
  const draft = readFormBuilder();
  if (!draft.name) return toast('Name this form.');
  if (!draft.fields.some(field => field.type !== 'section' && field.type !== 'note')) return toast('Add a field the tech can fill in.');
  if (!state.currentLabId) return toast('Open a lab first.');
  const existing = draft.id ? (state.formTemplates || []).find(t => t.id === draft.id) : null;
  const row = {
    id: draft.id || uuid(),
    labId: state.currentLabId,
    name: draft.name,
    definition: { title: draft.title || draft.name, footer: draft.footer || '', fields: draft.fields },
    active: existing ? existing.active !== false : true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  const btn = document.getElementById('fb-save');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    const msg = String((e && (e.message || e.details)) || '');
    if (/form_template|schema cache|does not exist/i.test(msg)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = true;
      closeModal();
      renderView();
      toast('Run the one-time database update on this page, then build the form again.');
      return;
    }
    toast('Could not save this form.');
    return;
  }
  closeModal();
  await refreshAll();
  state.currentTab = 'inventory';
  state.inventorySubTab = 'procedure_forms';
  renderTabs();
  renderView();
  toast('Form saved. Attach it to a procedure below.');
};
window.r18_duplicateCustomForm = async (id) => {
  const src = (state.formTemplates || []).find(t => t.id === id);
  if (!src) return;
  const def = templateDefinition(src);
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', {
      id: uuid(),
      labId: state.currentLabId,
      name: src.name + ' copy',
      definition: { title: def.title, footer: def.footer, fields: def.fields },
      active: true,
    });
  } catch (e) {
    console.error(e);
    toast('Could not copy this form.');
    return;
  }
  await refreshAll();
  renderView();
  toast('Form copied.');
};
window.r18_deleteCustomForm = async (id) => {
  const src = (state.formTemplates || []).find(t => t.id === id);
  if (!src) return;
  const used = (state.procedures || []).filter(p => p.formTemplateId === id);
  const noun = used.length === 1 ? 'procedure' : 'procedures';
  if (!confirm('Delete "' + src.name + '"?' + (used.length ? ' It is attached to ' + used.length + ' ' + noun + '. Those procedures keep their schedule.' : ''))) return;
  try {
    if (!db) throw new Error('Connect Supabase before deleting this form.');
    for (const proc of used) {
      const next = procedureCorePayload(proc, { lastCompletedAt: proc.lastCompletedAt || null, nextDueAt: proc.nextDueAt || null });
      next.formTemplateId = null;
      await repo.put('procedures', next);
    }
    await repo.delete('form_templates', id);
  } catch (e) {
    console.error(e);
    toast('Could not delete this form.');
    return;
  }
  await refreshAll();
  renderView();
  toast('Form deleted.');
};
window.r18_attachCustomForm = async (templateId) => {
  const select = document.getElementById('attach-' + templateId);
  const procId = select ? select.value : '';
  if (!procId) return toast('Choose a procedure.');
  const proc = (state.procedures || []).find(p => p.id === procId);
  if (!proc) return;
  const next = procedureCorePayload(proc, { lastCompletedAt: proc.lastCompletedAt || null, nextDueAt: proc.nextDueAt || null });
  next.formTemplateId = templateId;
  try {
    if (!db) throw new Error('Connect Supabase before attaching this form.');
    await repo.put('procedures', next);
  } catch (e) {
    console.error(e);
    toast('Could not attach this form.');
    return;
  }
  await refreshAll();
  renderView();
  toast('Form attached to ' + proc.name + '.');
};
function customTableHtml(field, rows, readonly) {
  const cols = field.columns || [];
  const data = Array.isArray(rows) && rows.length ? rows : [customBlankRow(field)];
  const head = '<tr>' + cols.map(col => '<th>' + escapeHtml(col.label || '') + '</th>').join('') + (readonly ? '' : '<th></th>') + '</tr>';
  const body = data.map((row, index) => {
    const cells = cols.map(col => {
      const val = row && row[col.id] ? row[col.id] : '';
      if (readonly) return '<td>' + escapeHtml(val) + '</td>';
      if (col.kind === 'passfail') {
        return '<td><select class="r18-cell-select" data-col="' + col.id + '">' +
          [['', '—'], ['P', 'P'], ['F', 'F']].map(opt => '<option value="' + opt[0] + '"' + (val === opt[0] ? ' selected' : '') + '>' + opt[1] + '</option>').join('') +
          '</select></td>';
      }
      return '<td><input class="r18-cell-input" data-col="' + col.id + '" value="' + escapeHtml(val) + '" autocomplete="off" /></td>';
    }).join('');
    const remove = readonly ? '' : '<td><button type="button" class="btn btn-ghost text-xs" onclick="r18_customRemoveRow(\'' + field.id + '\',' + index + ')">Remove</button></td>';
    return '<tr>' + cells + remove + '</tr>';
  }).join('');
  const add = readonly ? '' : '<button type="button" class="btn btn-ghost text-xs" style="margin-top:8px" onclick="r18_customAddRow(\'' + field.id + '\')">Add row</button>';
  return '<div class="r18-paper-h">' + escapeHtml(field.label || 'Table') + '</div><div class="r18-cal-table-wrap"><table class="r18-cal-table"><thead>' + head + '</thead><tbody id="cf-table-' + field.id + '">' + body + '</tbody></table></div>' + add;
}
function customControlHtml(field, value, readonly) {
  if (field.type === 'section') return '<div class="r18-paper-h">' + escapeHtml(field.label || '') + '</div>';
  if (field.type === 'note') {
    return (field.label ? '<div class="r18-paper-h">' + escapeHtml(field.label) + '</div>' : '') + '<div class="r18-note">' + escapeHtml(field.text || '') + '</div>';
  }
  if (field.type === 'table') return customTableHtml(field, value, readonly);
  const id = 'cf-' + field.id;
  if (readonly) {
    const shown = field.type === 'date' ? (fmtDateNum(value) || '—') : (field.type === 'passfail' ? (value === 'P' ? 'Pass' : (value === 'F' ? 'Fail' : '—')) : (value || '—'));
    if (field.type === 'longtext') return '<div class="r18-paper-h">' + escapeHtml(field.label || '') + '</div><div class="r18-paper-value" style="min-height:48px;white-space:pre-wrap">' + escapeHtml(value || '—') + '</div>';
    return '<label class="r18-paper-field"><span>' + escapeHtml(field.label || '') + '</span><div class="r18-paper-value">' + escapeHtml(shown) + '</div></label>';
  }
  if (field.type === 'longtext') return '<div class="r18-paper-h">' + escapeHtml(field.label || '') + '</div><textarea class="r18-paper-area" id="' + id + '">' + escapeHtml(value || '') + '</textarea>';
  if (field.type === 'yesno' || field.type === 'passfail') {
    const opts = field.type === 'yesno' ? [['', '—'], ['Yes', 'Yes'], ['No', 'No']] : [['', '—'], ['P', 'Pass'], ['F', 'Fail']];
    return '<label class="r18-paper-field"><span>' + escapeHtml(field.label || '') + '</span><select class="r18-paper-input" id="' + id + '">' +
      opts.map(opt => '<option value="' + opt[0] + '"' + (value === opt[0] ? ' selected' : '') + '>' + opt[1] + '</option>').join('') + '</select></label>';
  }
  const inputType = field.type === 'date' ? 'date' : (field.type === 'number' ? 'number' : 'text');
  return '<label class="r18-paper-field"><span>' + escapeHtml(field.label || '') + '</span><input class="r18-paper-input" id="' + id + '" type="' + inputType + '" value="' + escapeHtml(value || '') + '" autocomplete="off" /></label>';
}
function customFormBodyHtml(session) {
  const fields = session.fields || [];
  let html = '';
  let pair = [];
  const flush = () => {
    if (!pair.length) return;
    html += '<div class="r18-paper-grid">' + pair.join('') + (pair.length === 1 ? '<div></div>' : '') + '</div>';
    pair = [];
  };
  fields.forEach(field => {
    const short = field.type === 'text' || field.type === 'number' || field.type === 'date' || field.type === 'yesno' || field.type === 'passfail';
    const piece = customControlHtml(field, session.values[field.id], session.readonly);
    if (short) {
      pair.push(piece);
      if (pair.length === 2) flush();
    } else {
      flush();
      html += piece;
    }
  });
  flush();
  return html;
}
function readCustomForm(fields) {
  const values = {};
  (fields || []).forEach(field => {
    if (field.type === 'section' || field.type === 'note') return;
    if (field.type === 'table') {
      const body = document.getElementById('cf-table-' + field.id);
      const rows = [];
      if (body) {
        body.querySelectorAll('tr').forEach(tr => {
          const row = {};
          (field.columns || []).forEach(col => {
            const input = tr.querySelector('[data-col="' + col.id + '"]');
            row[col.id] = input ? input.value : '';
          });
          rows.push(row);
        });
      }
      values[field.id] = rows;
      return;
    }
    const el = document.getElementById('cf-' + field.id);
    values[field.id] = el ? el.value : '';
  });
  return values;
}
function equipmentLabels(eq) {
  return [eq && eq.name, eq && eq.nickname, eq && eq.alias].map(value => String(value || '').trim().toLowerCase()).filter(Boolean);
}
function isEquipmentLabel(eq, text) {
  const value = String(text || '').trim().toLowerCase();
  return !!value && equipmentLabels(eq).indexOf(value) >= 0;
}
function customPreviewHeading(session) {
  const procedure = session.proc && String(session.proc.name || '').trim();
  const procedureOk = procedure && !isEquipmentLabel(session.eq, procedure);
  let title = String(session.title || '').trim();
  if (!title || isEquipmentLabel(session.eq, title)) title = procedureOk ? procedure : 'Procedure form';
  const note = procedureOk && procedure.toLowerCase() !== title.toLowerCase() ? procedure : '';
  return { title: title, note: note };
}
function customFormHtml() {
  const session = customFormSession;
  if (!session) return '';
  const lab = (state.labs || []).find(l => l.id === state.currentLabId);
  const heading = session.preview
    ? customPreviewHeading(session)
    : { title: session.templateName || session.title || 'Procedure form', note: (session.eq && session.eq.name) || '' };
  const buttons = '<button type="button" class="btn btn-ghost" onclick="r18_exportCustomPdf()">Export PDF</button>' +
    (session.readonly && session.recordId ? '<button type="button" class="btn btn-primary" onclick="r18_editCustomRecord(\'' + session.recordId + '\')">Edit</button>' : '') +
    '<button type="button" class="btn btn-ghost" onclick="r18_leaveCustomForm()">Close</button>';
  let actions = '';
  if (!session.preview && !session.readonly) {
    actions = session.editing
      ? '<div class="r18-form-actions"><button type="button" class="btn btn-primary" id="cf-save-complete" onclick="r18_saveCustomForm(\'complete\')">Save changes</button></div>'
      : '<div class="r18-form-actions"><button type="button" class="btn btn-ghost" id="cf-save-progress" onclick="r18_saveCustomForm(\'draft\')">Save Progress</button><button type="button" class="btn btn-primary" id="cf-save-complete" onclick="r18_saveCustomForm(\'complete\')">Save and Complete</button></div>';
  }
  const result = session.readonly && session.result ? ' · ' + session.result : '';
  return '<div class="p-5" id="r18-custom-form" data-readonly="' + (session.readonly ? '1' : '0') + '">' +
    '<div class="r18-form-top"><div><div class="r18-form-kicker">Procedure form</div><h2 class="text-xl serif font-semibold ink" id="r18-form-heading">' + escapeHtml(heading.title) + escapeHtml(result) + '</h2>' +
    (heading.note ? '<div class="text-sm ink-2" id="r18-form-heading-note">' + escapeHtml(heading.note) + '</div>' : '') +
    '</div><div class="flex gap-2 flex-wrap">' + buttons + '</div></div>' +
    '<div class="r18-perform-layout">' + caliperSideHtml(session.eq, session.proc) + '<div><div class="r18-paper">' +
    '<div class="r18-paper-org">' + LT_TENANT.agencyName + '</div>' +
    '<div class="r18-paper-sub">' + escapeHtml((lab && lab.name) || 'Materials & Research') + '</div>' +
    '<div class="r18-paper-title">' + escapeHtml(session.preview ? heading.title : (session.title || session.templateName || 'Procedure form')) + '</div>' +
    customFormBodyHtml(session) +
    (session.footer ? '<div class="r18-paper-foot">' + escapeHtml(session.footer) + '</div>' : '') +
    '</div>' + actions + '</div></div></div>';
}
function openCustomForm(proc, eq, back, record, options) {
  const opts = options || {};
  const bag = record ? formBag(record) : null;
  let fields, title, footer, templateId, templateName;
  if (bag && bag.formId === 'custom' && Array.isArray(bag.fields) && bag.fields.length) {
    fields = bag.fields.map(normalizeCustomField);
    title = bag.title || 'Procedure form';
    footer = bag.footer || '';
    templateId = bag.templateId || '';
    templateName = bag.templateName || title;
  } else if (opts.previewDefinition) {
    const def = opts.previewDefinition;
    fields = (def.fields || []).map(normalizeCustomField);
    title = def.title || 'Procedure form';
    footer = def.footer || '';
    templateId = '';
    templateName = title;
  } else {
    const template = procedureTemplate(proc);
    if (!template) return;
    const def = templateDefinition(template);
    fields = def.fields;
    title = def.title;
    footer = def.footer;
    templateId = template.id;
    templateName = template.name;
  }
  const stored = bag && bag.values && typeof bag.values === 'object' ? bag.values : null;
  const values = customStartingValues(fields, eq, proc, record ? stored : null);
  customFormSession = {
    proc: proc || {},
    eq: eq || {},
    back: back || 'equipment',
    recordId: record && record.id ? record.id : '',
    fields: fields,
    values: values,
    title: title,
    footer: footer,
    templateId: templateId,
    templateName: templateName,
    readonly: !!opts.readonly,
    editing: !!opts.editing,
    preview: !!opts.preview,
    result: record && record.result ? record.result : '',
    initial: JSON.stringify(values),
  };
  showModal(customFormHtml(), { form: true, lock: true });
}
function syncCustomSessionFromDom() {
  const root = document.getElementById('r18-custom-form');
  if (!customFormSession || !root || root.dataset.readonly === '1') return;
  customFormSession.values = readCustomForm(customFormSession.fields);
}
window.r18_customAddRow = (fieldId) => {
  syncCustomSessionFromDom();
  if (!customFormSession) return;
  const field = customFormSession.fields.find(item => item.id === fieldId);
  if (!field) return;
  const rows = customFormSession.values[fieldId] || [];
  if (rows.length >= 30) return toast('This table already has 30 rows.');
  rows.push(customBlankRow(field));
  customFormSession.values[fieldId] = rows;
  showModal(customFormHtml(), { form: true, lock: true });
};
window.r18_customRemoveRow = (fieldId, index) => {
  syncCustomSessionFromDom();
  if (!customFormSession) return;
  const field = customFormSession.fields.find(item => item.id === fieldId);
  const rows = (customFormSession.values[fieldId] || []).slice();
  if (rows.length <= 1) {
    customFormSession.values[fieldId] = [customBlankRow(field)];
  } else {
    rows.splice(index, 1);
    customFormSession.values[fieldId] = rows;
  }
  showModal(customFormHtml(), { form: true, lock: true });
};
window.r18_previewCustomForm = () => {
  const draft = readFormBuilder();
  if (!draft.fields.length) return toast('Add a field before previewing.');
  state._formBuilderReturn = draft;
  const eq = (state.equipment || [])[0] || { name: 'Example equipment', refId: 'REF-1', serialNumber: 'SN-1' };
  const proc = { name: String(draft.name || '').trim(), frequencyValue: 12, frequencyUnit: 'months', equipmentId: eq.id };
  const sheetTitle = String(draft.title || '').trim();
  const title = sheetTitle && !isEquipmentLabel(eq, sheetTitle) ? sheetTitle : (proc.name && !isEquipmentLabel(eq, proc.name) ? proc.name : 'Procedure form');
  openCustomForm(proc, eq, 'equipment', null, {
    preview: true,
    previewDefinition: { title: title, footer: draft.footer, fields: draft.fields },
  });
};
window.r18_leaveCustomForm = () => {
  const session = customFormSession;
  if (!session) return closeModal();
  if (session.preview) {
    customFormSession = null;
    if (state._formBuilderReturn) paintFormBuilder(state._formBuilderReturn);
    else closeModal();
    return;
  }
  if (!session.readonly) {
    syncCustomSessionFromDom();
    if (JSON.stringify(session.values) !== session.initial && !confirm('Leave this form without saving?')) return;
  }
  const back = session.back;
  const equipmentId = session.eq && session.eq.id;
  customFormSession = null;
  if (back === 'list' && equipmentId) window.r18_openPerformProcedures(equipmentId);
  else if (equipmentId) window.r18_openEquipmentDetail(equipmentId);
  else closeModal();
};
window.r18_editCustomRecord = (recordId) => {
  const record = (state.procedureRecords || []).find(r => r.id === recordId);
  if (!record) return;
  const bag = formBag(record);
  const proc = (state.procedures || []).find(p => p.id === record.procedureId) || {
    id: record.procedureId,
    name: bag.templateName || 'Procedure',
    equipmentId: record.equipmentId,
    labId: record.labId,
    frequencyValue: 12,
    frequencyUnit: 'months',
  };
  openCustomForm(proc, equipmentById(record.equipmentId) || {}, 'equipment', record, { editing: true });
};
window.r18_saveCustomForm = async (mode) => {
  const session = customFormSession;
  if (!session) return;
  syncCustomSessionFromDom();
  const values = session.values;
  if (mode === 'complete') {
    const err = customCompleteError(session.fields, values);
    if (err) return toast(err);
  } else {
    const any = (session.fields || []).some(field => {
      if (field.type === 'section' || field.type === 'note') return false;
      if (field.type === 'table') return (values[field.id] || []).some(row => (field.columns || []).some(col => String((row && row[col.id]) || '').trim()));
      return !!String(values[field.id] || '').trim();
    });
    if (!any) return toast('Enter something before saving progress.');
  }
  const dateValue = customDateValue(session.fields, values) || todayInput();
  const completedAt = new Date(dateValue + 'T12:00:00').toISOString();
  const nextRaw = customNextDueValue(session.fields, values);
  const proc = session.proc || {};
  const nextDueAt = nextRaw
    ? new Date(nextRaw + 'T12:00:00').toISOString()
    : addFrequency(completedAt, proc.frequencyValue || 12, proc.frequencyUnit || 'months');
  const previous = (state.procedureRecords || []).find(r => r.id === session.recordId);
  const result = mode === 'complete' ? customResult(session.fields, values) : null;
  const record = {
    id: session.recordId || uuid(),
    labId: state.currentLabId || proc.labId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt: completedAt,
    completedBy: customCompletedBy(session.fields, values),
    result: result,
    notes: customNotes(session.fields, values),
    certificateNumber: '',
    formData: {
      formId: 'custom',
      templateId: session.templateId,
      templateName: session.templateName,
      title: session.title,
      footer: session.footer,
      status: mode === 'complete' ? 'complete' : 'draft',
      fields: session.fields,
      values: values,
    },
    nextDueAt: nextDueAt,
    createdAt: previous && previous.createdAt,
  };
  const btn = document.getElementById(mode === 'complete' ? 'cf-save-complete' : 'cf-save-progress');
  if (btn) btn.disabled = true;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('procedure_records', customRecordPayload(record));
  } catch (e) {
    if (btn) btn.disabled = false;
    console.error(e);
    toast(e && e.message && e.message.indexOf('Supabase') >= 0 ? e.message : 'Could not save this form to the lab database.');
    return;
  }
  session.recordId = record.id;
  session.initial = JSON.stringify(values);
  upsertById(state.procedureRecords, record);
  if (mode !== 'complete') {
    if (btn) btn.disabled = false;
    toast('Progress saved in the lab database.');
    return;
  }
  const live = (state.procedures || []).find(p => p.id === proc.id);
  const eq = live ? equipmentById(live.equipmentId) : null;
  let scheduleSaved = true;
  if (live) {
    try {
      await repo.put('procedures', procedureCorePayload(live, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
      if (live.procedureType === 'calibration' && eq) {
        const nextEq = {};
        Object.keys(eq).forEach(key => {
          if (key === 'updatedAt' || key === 'photo' || eq[key] === undefined) return;
          nextEq[key] = eq[key];
        });
        nextEq.id = eq.id;
        nextEq.lastCalibration = completedAt;
        nextEq.nextCalibration = nextDueAt;
        await repo.put('equipment', nextEq);
      }
    } catch (e) {
      scheduleSaved = false;
      console.error(e);
    }
    upsertById(state.procedures, Object.assign({}, live, { lastCompletedAt: completedAt, nextDueAt: nextDueAt }));
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  customFormSession = null;
  renderView();
  if (proc.equipmentId) window.r18_openEquipmentDetail(proc.equipmentId);
  else closeModal();
  if (!scheduleSaved) {
    toast('The sheet is in the lab database. The next due date could not be updated.');
    return;
  }
  toast(result === 'fail'
    ? 'Saved in the lab database as a fail.'
    : 'Saved in the lab database. Next due ' + (fmtDateNum(nextRaw) || fmtDateShort(nextDueAt)));
};
function pdfSafe(value) {
  return String(value == null ? '' : value)
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u00b1/g, '+/-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, '');
}
function customPdfName(session) {
  const serial = customFieldValue(session.fields, session.values, f => f.prefill === 'serial');
  const date = customDateValue(session.fields, session.values) || todayInput();
  const base = String(session.templateName || session.title || 'procedure-form').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'procedure-form';
  const extra = String(serial).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
  return base + (extra ? '-' + extra : '') + '-' + date + '.pdf';
}
function writeCustomPdf(session) {
  const doc = new window.jspdf.jsPDF({ unit: 'in', format: 'letter' });
  const left = 0.55;
  const width = 7.4;
  const head = r18PdfBegin(doc, 0.52);
  const pos = { y: head.y };
  const ensure = r18PdfMakeEnsure(doc, pos, 10.55, 0.55);
  const center = (text, size, style) => {
    doc.setFont('times', style || 'bold');
    doc.setFontSize(size);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(text) || ' ', head.titleX, pos.y, { align: 'center' });
    pos.y += size / 72 + 0.08;
  };
  const lab = (state.labs || []).find(l => l.id === state.currentLabId);
  center(LT_TENANT.agencyName, 14, 'bold');
  center((lab && lab.name) || 'Materials & Research', 10, 'normal');
  pos.y += 0.02;
  center(session.title || session.templateName || 'Procedure form', 13, 'bold');
  pos.y += 0.08;
  const display = (field, value) => {
    if (field.type === 'date') return r18PdfDate(value);
    if (field.type === 'passfail') return value === 'P' ? 'Pass' : (value === 'F' ? 'Fail' : '');
    return value || '';
  };
  const drawShort = (x, field, colW) => {
    r18PdfResetStroke(doc);
    doc.setFont('times', 'bold');
    doc.setFontSize(8);
    doc.text(pdfSafe(field.label || 'Field').toUpperCase(), x, pos.y);
    doc.setFont('times', 'normal');
    doc.setFontSize(11);
    const shown = display(field, session.values[field.id]);
    if (shown) {
      const lines = doc.splitTextToSize(pdfSafe(shown) || ' ', colW);
      doc.text(lines.slice(0, 2), x, pos.y + 0.18);
    }
    doc.setDrawColor(0);
    doc.setLineWidth(0.01);
    doc.line(x, pos.y + 0.24, x + colW, pos.y + 0.24);
  };
  const isShort = (field) => field && (field.type === 'text' || field.type === 'number' || field.type === 'date' || field.type === 'yesno' || field.type === 'passfail');
  const fields = session.fields || [];
  let index = 0;
  while (index < fields.length) {
    const field = fields[index];
    if (isShort(field) && isShort(fields[index + 1])) {
      pos.y = ensure(0.46);
      const colW = width / 2 - 0.18;
      drawShort(left, field, colW);
      drawShort(left + width / 2 + 0.08, fields[index + 1], colW);
      pos.y += 0.46;
      index += 2;
      continue;
    }
    if (isShort(field)) {
      pos.y = ensure(0.46);
      drawShort(left, field, width / 2 - 0.18);
      pos.y += 0.46;
      index += 1;
      continue;
    }
    if (field.type === 'section' || (field.type === 'note' && field.label)) {
      pos.y = ensure(0.28);
      pos.y += 0.04;
      doc.setFont('times', 'bold');
      doc.setFontSize(field.type === 'section' ? 12 : 11);
      r18PdfResetStroke(doc);
      doc.text(pdfSafe(field.label || ' '), left, pos.y);
      pos.y += 0.2;
      if (field.type === 'section') { index += 1; continue; }
    }
    if (field.type === 'note') {
      const lines = doc.splitTextToSize(pdfSafe(field.text || ' '), width);
      const need = lines.length * 0.15 + 0.08;
      pos.y = ensure(Math.min(need, 2.5));
      doc.setFont('times', 'normal');
      doc.setFontSize(9);
      doc.text(lines, left, pos.y);
      pos.y += need;
      index += 1;
      continue;
    }
    if (field.type === 'longtext') {
      pos.y = ensure(0.3);
      doc.setFont('times', 'bold');
      doc.setFontSize(10);
      r18PdfResetStroke(doc);
      doc.text(pdfSafe(field.label || 'Notes'), left, pos.y);
      pos.y += R18_PDF_GAP;
      pos.y = r18PdfNoteBox(doc, left, pos.y, width, session.values[field.id], ensure);
      pos.y += 0.16;
      index += 1;
      continue;
    }
    if (field.type === 'table') {
      const cols = field.columns || [];
      if (!cols.length) { index += 1; continue; }
      pos.y = ensure(0.3);
      doc.setFont('times', 'bold');
      doc.setFontSize(11);
      r18PdfResetStroke(doc);
      doc.text(pdfSafe(field.label || 'Table'), left, pos.y);
      pos.y += R18_PDF_GAP;
      const colW = width / cols.length;
      const widths = cols.map(() => colW);
      const cellOf = (row, col) => {
        const value = row && row[col.id] ? row[col.id] : '';
        if (col.kind === 'passfail') return value === 'P' ? 'Pass' : (value === 'F' ? 'Fail' : '');
        if (col.kind === 'date') return r18PdfDate(value);
        return value;
      };
      const rawRows = (session.values && session.values[field.id]) || [];
      const tableRows = r18PdfPadRows((rawRows.length ? rawRows : [customBlankRow(field)]).map(row => cols.map(col => cellOf(row, col))), R18_PDF_MIN_LOG_ROWS, () => cols.map(() => ''));
      pos.y = r18PdfTable(doc, { left: left, y: pos.y, cols: widths, headers: cols.map(col => col.label || ''), rows: tableRows, ensure: ensure, headerSize: cols.length > 6 ? 7 : 8, rowSize: cols.length > 6 ? 7 : 9, headerH: 0.34, rowH: 0.24 });
      pos.y += R18_PDF_GAP;
      index += 1;
      continue;
    }
    index += 1;
  }
  if (session.footer) {
    pos.y += 0.06;
    pos.y = ensure(0.24);
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    r18PdfResetStroke(doc);
    doc.text(pdfSafe(session.footer), head.titleX, pos.y, { align: 'center' });
  }
  return doc;
}
window.r18_exportCustomPdf = async () => {
  if (!customFormSession) return;
  syncCustomSessionFromDom();
  if (!window.jspdf || typeof window.jspdf.jsPDF !== 'function') {
    toast('PDF export is still loading. Try again in a moment.');
    return;
  }
  const btn = document.querySelector('#r18-custom-form button');
  if (btn) btn.disabled = true;
  try {
    await r18PdfLoadLogo();
    writeCustomPdf(customFormSession).save(customPdfName(customFormSession));
    toast('PDF downloaded.');
  } catch (e) {
    console.error(e);
    toast('Could not create the PDF.');
  } finally {
    if (btn) btn.disabled = false;
  }
};

function caliperFormLibraryCard() {
  const saved = caliperTemplateRecord();
  const sheet = caliperSheetDefinition();
  return '<div class="card mt-4"><div class="px-4 py-3 flex justify-between gap-3 flex-wrap items-start">' +
    '<div><div class="text-sm font-medium ink">Caliper calibration</div>' +
    '<div class="text-xs ink-2">' + escapeHtml(sheet.title) + ' · ' + sheet.steps.length + ' steps · ±' + escapeHtml(formatCaliperTol(sheet.tolerance)) +
    (saved ? ' · saved for this lab' : ' · DelDOT wording') + '</div>' +
    '<div class="text-xs ink-3 mt-1">Calipers and micrometers open this sheet. Edit the whole sheet when the paper form changes. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="r18_editCaliperSheet()">Edit form</button></div></div>';
}
function caliperEditorValue(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '') : '';
}
function setCaliperEditorValue(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value == null ? '' : String(value);
}
function caliperEditorLabel(id, caption, value) {
  return '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">' + escapeHtml(caption) + '</div><input class="input w-full" id="' + id + '" value="' + escapeHtml(value || '') + '"></label>';
}
function caliperEditorMoveButtons(moveName, removeName, index) {
  return '<div class="flex gap-1"><button type="button" class="btn btn-ghost text-xs" onclick="' + moveName + '(' + index + ',-1)">Up</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="' + moveName + '(' + index + ',1)">Down</button>' +
    '<button type="button" class="btn btn-ghost text-xs" onclick="' + removeName + '(' + index + ')">Remove</button></div>';
}
function nextCaliperEditorId(list, prefix) {
  const used = {};
  (list || []).forEach(item => { if (item && item.id) used[item.id] = true; });
  let n = (list || []).length + 1;
  while (used[prefix + n]) n += 1;
  return prefix + n;
}
function nextCaliperEditorKey(columns, prefix) {
  const used = { pf: true };
  (columns || []).forEach(col => {
    if (col && col.valueKey) used[col.valueKey] = true;
    if (col && col.measureKey) used[col.measureKey] = true;
  });
  let n = 1;
  while (used[prefix + n]) n += 1;
  return prefix + n;
}
function paintCaliperSheetEditor(sheet) {
  const steps = document.getElementById('r18-caliper-steps');
  if (steps) {
    steps.innerHTML = (sheet.steps || []).map((step, index) =>
      '<div class="r18-fb-field"><div class="r18-fb-top"><div class="text-xs font-medium ink-2">Step ' + (index + 1) + '</div>' +
      caliperEditorMoveButtons('r18_moveCaliperStep', 'r18_removeCaliperStep', index) + '</div>' +
      '<textarea class="input w-full cal-step" rows="2">' + escapeHtml(step) + '</textarea></div>'
    ).join('');
  }
  const gauges = document.getElementById('r18-caliper-gauges');
  if (gauges) {
    gauges.innerHTML = (sheet.gauges || []).map((gauge, index) =>
      '<div class="r18-fb-field cal-gauge-item"><div class="r18-fb-top">' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Gauge ' + (index + 1) + ' name</div><input class="input w-full cal-gauge-label" value="' + escapeHtml(gauge.label || '') + '"></label>' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Serial number label</div><input class="input w-full cal-gauge-serial-label" value="' + escapeHtml(gauge.serialLabel || '') + '"></label>' +
      caliperEditorMoveButtons('r18_moveCaliperGauge', 'r18_removeCaliperGauge', index) +
      '</div><input type="hidden" class="cal-gauge-id" value="' + escapeHtml(gauge.id || '') + '"></div>'
    ).join('');
  }
  const columns = document.getElementById('r18-caliper-columns');
  if (columns) {
    columns.innerHTML = (sheet.columns || []).map((col, index) =>
      '<div class="r18-fb-field cal-col-item"><div class="r18-fb-top">' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Gage value ' + (index + 1) + '</div><input class="input w-full cal-col-value-label" value="' + escapeHtml(col.valueLabel || '') + '"></label>' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Measure ' + (index + 1) + '</div><input class="input w-full cal-col-measure-label" value="' + escapeHtml(col.measureLabel || '') + '"></label>' +
      caliperEditorMoveButtons('r18_moveCaliperColumn', 'r18_removeCaliperColumn', index) +
      '</div><input type="hidden" class="cal-col-id" value="' + escapeHtml(col.id || '') + '">' +
      '<input type="hidden" class="cal-col-value-key" value="' + escapeHtml(col.valueKey || '') + '">' +
      '<input type="hidden" class="cal-col-measure-key" value="' + escapeHtml(col.measureKey || '') + '"></div>'
    ).join('');
  }
  const rows = document.getElementById('r18-caliper-rows');
  if (rows) {
    rows.innerHTML = (sheet.rows || []).map((row, index) =>
      '<div class="r18-fb-field cal-row-item"><div class="r18-fb-top">' +
      '<label class="grow"><div class="text-xs font-medium ink-2 mb-1">Row ' + (index + 1) + '</div><input class="input w-full cal-row-label" value="' + escapeHtml(row.label || '') + '"></label>' +
      caliperEditorMoveButtons('r18_moveCaliperRow', 'r18_removeCaliperRow', index) +
      '</div><input type="hidden" class="cal-row-id" value="' + escapeHtml(row.id || '') + '"></div>'
    ).join('');
  }
}
function readCaliperSheetEditor() {
  const steps = [];
  document.querySelectorAll('#r18-caliper-steps .cal-step').forEach(el => steps.push(el.value));
  const gauges = [];
  document.querySelectorAll('#r18-caliper-gauges .cal-gauge-item').forEach(el => {
    gauges.push({
      id: (el.querySelector('.cal-gauge-id') || {}).value || '',
      label: (el.querySelector('.cal-gauge-label') || {}).value || '',
      serialLabel: (el.querySelector('.cal-gauge-serial-label') || {}).value || '',
    });
  });
  const columns = [];
  document.querySelectorAll('#r18-caliper-columns .cal-col-item').forEach(el => {
    columns.push({
      id: (el.querySelector('.cal-col-id') || {}).value || '',
      valueKey: (el.querySelector('.cal-col-value-key') || {}).value || '',
      measureKey: (el.querySelector('.cal-col-measure-key') || {}).value || '',
      valueLabel: (el.querySelector('.cal-col-value-label') || {}).value || '',
      measureLabel: (el.querySelector('.cal-col-measure-label') || {}).value || '',
    });
  });
  const rows = [];
  document.querySelectorAll('#r18-caliper-rows .cal-row-item').forEach(el => {
    rows.push({
      id: (el.querySelector('.cal-row-id') || {}).value || '',
      label: (el.querySelector('.cal-row-label') || {}).value || '',
    });
  });
  const label = (id) => caliperEditorValue(id).trim();
  return {
    title: label('cal-sheet-title'),
    footer: label('cal-sheet-foot'),
    note: caliperEditorValue('cal-sheet-note'),
    tolerance: parseFloat(caliperEditorValue('cal-sheet-tol')),
    corner: label('cal-sheet-corner'),
    passLabel: label('cal-sheet-pass'),
    labels: {
      procedure: label('cal-lab-procedure'),
      calibration: label('cal-lab-calibration'),
      remarks: label('cal-lab-remarks'),
      instrument: label('cal-lab-instrument'),
      date: label('cal-lab-date'),
      serial: label('cal-lab-serial'),
      previous: label('cal-lab-previous'),
      reason: label('cal-lab-reason'),
      nextDue: label('cal-lab-nextdue'),
      verified: label('cal-lab-verified'),
      approved: label('cal-lab-approved'),
      approvedDate: label('cal-lab-approved-date'),
    },
    gauges: gauges,
    columns: columns,
    rows: rows,
    steps: steps,
  };
}
function caliperSheetEditorHtml(sheet) {
  const labels = sheet.labels || defaultCaliperLabels();
  return '<div class="p-5" id="r18-caliper-editor"><div class="r18-form-top"><div><div class="r18-form-kicker">Caliper sheet</div>' +
    '<h2 class="text-xl serif font-semibold ink">Edit form</h2>' +
    '<div class="text-sm ink-2">This changes the whole sheet the next time a caliper or micrometer procedure is performed. A signed calibration stays on the sheet it was signed with.</div></div>' +
    '<div class="flex gap-2 flex-wrap"><button type="button" class="btn btn-ghost" onclick="r18_restoreCaliperSheet()">Restore DelDOT wording</button>' +
    '<button type="button" class="btn btn-ghost" onclick="r18_closeCaliperSheetEditor()">Close</button></div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Title on the sheet</div><input class="input w-full" id="cal-sheet-title" value="' + escapeHtml(sheet.title) + '"></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Tolerance the checker uses</div><input class="input w-full" id="cal-sheet-tol" inputmode="decimal" value="' + escapeHtml(formatCaliperTol(sheet.tolerance)) + '">' +
    '<div class="text-xs ink-3 mt-1">0.002 means each measurement must be within ±0.002 of the gage block.</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Header on the sheet</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-instrument', 'Instrument', labels.instrument) + caliperEditorLabel('cal-lab-date', 'Date', labels.date) + caliperEditorLabel('cal-lab-serial', 'Serial number', labels.serial) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-previous', 'Previous', labels.previous) + caliperEditorLabel('cal-lab-reason', 'Reason', labels.reason) + caliperEditorLabel('cal-lab-nextdue', 'Next due', labels.nextDue) + '</div></div>' +
    '<div class="text-sm font-medium ink mt-4">Procedure</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-procedure', 'Section heading', labels.procedure) + '</div></div>' +
    '<div id="r18-caliper-steps"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addCaliperStep()">+ Add step</button>' +
    '<div class="text-sm font-medium ink mt-4">Calibration</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-calibration', 'Section heading', labels.calibration) + '</div></div>' +
    '<div class="text-xs ink-3 mt-2">Gauge lines sit above the readings table. Each line has a name and a serial number.</div>' +
    '<div id="r18-caliper-gauges"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addCaliperGauge()">+ Add gauge</button>' +
    '<div class="text-xs ink-3 mt-3">Readings table. Zero and Block are the starting rows. Each gage column has a value and a measure.</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-sheet-corner', 'Corner heading', sheet.corner) + caliperEditorLabel('cal-sheet-pass', 'Pass / Fail heading', sheet.passLabel) + '</div></div>' +
    '<div id="r18-caliper-columns"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addCaliperColumn()">+ Add gage column</button>' +
    '<div id="r18-caliper-rows"></div>' +
    '<button type="button" class="btn btn-ghost text-xs mt-2" onclick="r18_addCaliperRow()">+ Add row</button>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Sentence under the readings</div><textarea class="input w-full" id="cal-sheet-note" rows="2">' + escapeHtml(sheet.note) + '</textarea></div>' +
    '<div class="text-sm font-medium ink mt-4">Remarks and signatures</div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-remarks', 'Remarks heading', labels.remarks) + caliperEditorLabel('cal-lab-verified', 'Verified by', labels.verified) + '</div></div>' +
    '<div class="r18-fb-field"><div class="r18-fb-top">' + caliperEditorLabel('cal-lab-approved', 'Approved by', labels.approved) + caliperEditorLabel('cal-lab-approved-date', 'Date', labels.approvedDate) + '</div></div>' +
    '<div class="r18-fb-field"><div class="text-xs font-medium ink-2 mb-1">Footer</div><input class="input w-full" id="cal-sheet-foot" value="' + escapeHtml(sheet.footer) + '"></div>' +
    '<div class="r18-form-actions"><button type="button" class="btn btn-primary" onclick="r18_saveCaliperSheet()">Save form</button></div></div>';
}
window.r18_editCaliperSheet = () => {
  const open = document.getElementById('r18-cal-form');
  if (open) {
    const dirty = open.dataset.readonly !== '1' && open._initial && JSON.stringify(readCaliperForm()) !== open._initial;
    if (dirty && !confirm('Leave this calibration and edit the form? Readings on this screen will be kept only if you saved them.')) return;
    caliperSheetReturn = {
      procedureId: open.dataset.procedureId || '',
      recordId: open.dataset.recordId || '',
      back: open.dataset.back || '',
    };
  } else caliperSheetReturn = null;
  const sheet = caliperSheetDefinition();
  showModal(caliperSheetEditorHtml(sheet), {
    wide: true, sheet: true,
    onMount: () => paintCaliperSheetEditor(sheet),
  });
};
window.r18_addCaliperStep = () => {
  const draft = readCaliperSheetEditor();
  draft.steps.push('');
  paintCaliperSheetEditor(draft);
};
window.r18_removeCaliperStep = (index) => {
  const draft = readCaliperSheetEditor();
  draft.steps.splice(index, 1);
  paintCaliperSheetEditor(draft);
};
window.r18_moveCaliperStep = (index, dir) => {
  const draft = readCaliperSheetEditor();
  const next = index + dir;
  if (next < 0 || next >= draft.steps.length) return;
  const moved = draft.steps.splice(index, 1)[0];
  draft.steps.splice(next, 0, moved);
  paintCaliperSheetEditor(draft);
};
function moveCaliperEditorItem(key, index, dir) {
  const draft = readCaliperSheetEditor();
  const list = draft[key] || [];
  const next = index + dir;
  if (next < 0 || next >= list.length) return;
  const moved = list.splice(index, 1)[0];
  list.splice(next, 0, moved);
  paintCaliperSheetEditor(draft);
}
window.r18_addCaliperGauge = () => {
  const draft = readCaliperSheetEditor();
  if (draft.gauges.length >= 4) return toast('This sheet holds four gauge lines.');
  const n = draft.gauges.length + 1;
  draft.gauges.push({ id: nextCaliperEditorId(draft.gauges, 'g'), label: 'Gauge ' + n, serialLabel: 'Serial Number' });
  paintCaliperSheetEditor(draft);
};
window.r18_removeCaliperGauge = (index) => {
  const draft = readCaliperSheetEditor();
  if (draft.gauges.length <= 1) return toast('Keep at least one gauge line.');
  draft.gauges.splice(index, 1);
  paintCaliperSheetEditor(draft);
};
window.r18_moveCaliperGauge = (index, dir) => moveCaliperEditorItem('gauges', index, dir);
window.r18_addCaliperColumn = () => {
  const draft = readCaliperSheetEditor();
  if (draft.columns.length >= 4) return toast('This sheet holds four gage columns.');
  const n = draft.columns.length + 1;
  draft.columns.push({
    id: nextCaliperEditorId(draft.columns, 'c'),
    valueKey: nextCaliperEditorKey(draft.columns, 'g'),
    measureKey: nextCaliperEditorKey(draft.columns, 'm'),
    valueLabel: 'Gauge ' + n + ' Value',
    measureLabel: 'Measure ' + n,
  });
  paintCaliperSheetEditor(draft);
};
window.r18_removeCaliperColumn = (index) => {
  const draft = readCaliperSheetEditor();
  if (draft.columns.length <= 1) return toast('Keep at least one gage column.');
  draft.columns.splice(index, 1);
  paintCaliperSheetEditor(draft);
};
window.r18_moveCaliperColumn = (index, dir) => moveCaliperEditorItem('columns', index, dir);
window.r18_addCaliperRow = () => {
  const draft = readCaliperSheetEditor();
  if (draft.rows.length >= 8) return toast('This sheet holds eight reading rows.');
  draft.rows.push({ id: nextCaliperEditorId(draft.rows, 'r'), label: 'Row ' + (draft.rows.length + 1) });
  paintCaliperSheetEditor(draft);
};
window.r18_removeCaliperRow = (index) => {
  const draft = readCaliperSheetEditor();
  if (draft.rows.length <= 1) return toast('Keep at least one readings row.');
  draft.rows.splice(index, 1);
  paintCaliperSheetEditor(draft);
};
window.r18_moveCaliperRow = (index, dir) => moveCaliperEditorItem('rows', index, dir);
window.r18_restoreCaliperSheet = () => {
  const sheet = defaultCaliperSheet();
  const labels = sheet.labels;
  setCaliperEditorValue('cal-sheet-title', sheet.title);
  setCaliperEditorValue('cal-sheet-foot', sheet.footer);
  setCaliperEditorValue('cal-sheet-note', sheet.note);
  setCaliperEditorValue('cal-sheet-tol', formatCaliperTol(sheet.tolerance));
  setCaliperEditorValue('cal-sheet-corner', sheet.corner);
  setCaliperEditorValue('cal-sheet-pass', sheet.passLabel);
  setCaliperEditorValue('cal-lab-procedure', labels.procedure);
  setCaliperEditorValue('cal-lab-calibration', labels.calibration);
  setCaliperEditorValue('cal-lab-remarks', labels.remarks);
  setCaliperEditorValue('cal-lab-instrument', labels.instrument);
  setCaliperEditorValue('cal-lab-date', labels.date);
  setCaliperEditorValue('cal-lab-serial', labels.serial);
  setCaliperEditorValue('cal-lab-previous', labels.previous);
  setCaliperEditorValue('cal-lab-reason', labels.reason);
  setCaliperEditorValue('cal-lab-nextdue', labels.nextDue);
  setCaliperEditorValue('cal-lab-verified', labels.verified);
  setCaliperEditorValue('cal-lab-approved', labels.approved);
  setCaliperEditorValue('cal-lab-approved-date', labels.approvedDate);
  paintCaliperSheetEditor(sheet);
  toast('DelDOT wording is back in the editor. Save form to use it.');
};
window.r18_closeCaliperSheetEditor = () => {
  const back = caliperSheetReturn;
  caliperSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else closeModal();
};
window.r18_saveCaliperSheet = async () => {
  const draft = readCaliperSheetEditor();
  const steps = draft.steps.map(step => String(step).trim()).filter(Boolean);
  if (!draft.title) return toast('Enter the title on the sheet.');
  if (!steps.length) return toast('Add at least one procedure step.');
  if (!draft.gauges.length) return toast('Add at least one gauge line.');
  if (!draft.columns.length) return toast('Add at least one gage column.');
  if (!draft.rows.length) return toast('Add at least one readings row.');
  if (!Number.isFinite(draft.tolerance) || draft.tolerance <= 0) return toast('Enter the tolerance, such as 0.002.');
  if (!state.currentLabId) return toast('Choose a lab first.');
  const existing = caliperTemplateRecord();
  const sheet = normalizeCaliperSheet(Object.assign({}, draft, { steps: steps, note: String(draft.note || '').trim() }));
  const row = {
    id: existing ? existing.id : uuid(),
    labId: state.currentLabId,
    name: 'Caliper calibration',
    definition: sheet,
    active: true,
  };
  if (existing && existing.createdAt) row.createdAt = existing.createdAt;
  try {
    if (!db) throw new Error('Connect Supabase before saving this form.');
    await repo.put('form_templates', row);
    upsertById(state.formTemplates, row);
    state.customFormsReady = true;
    state.customFormsSchemaError = '';
  } catch (e) {
    const raw = String((e && (e.message || e.details)) || '');
    const text = saveFailureText(e);
    if (/form_templates|schema cache|relation|does not exist/i.test(raw + ' ' + text)) {
      state.customFormsReady = false;
      state.customFormsSchemaError = text;
      toast('The lab database needs the procedure-forms update before this sheet can be saved. Inventory, Procedure Forms has the one-time SQL.');
      return;
    }
    return toast('Could not save the form. ' + text);
  }
  try { await refreshAll(); } catch (e) { console.warn(e); }
  if (!caliperTemplateRecord()) upsertById(state.formTemplates, row);
  toast('Caliper form saved');
  const back = caliperSheetReturn;
  caliperSheetReturn = null;
  if (back && back.recordId) window.r18_openProcedureRecordDetail(back.recordId);
  else if (back && back.procedureId) window.r18_openCompleteProcedureModal(back.procedureId, back.back);
  else {
    closeModal();
    state.currentTab = 'inventory';
    state.inventorySubTab = 'procedure_forms';
    renderView();
  }
};
window.r18_openCompleteProcedureModal = (procedureId, back) => {
  const proc = state.procedures.find(p => p.id === procedureId);
  if (!proc) return;
  const eq = equipmentById(proc.equipmentId);
  const explicit = procedureBuiltinFormKey(proc);
  const template = explicit ? null : procedureTemplate(proc);
  const sheetKind = procedureSheetKind(eq, proc);
  if (proc.formTemplateId && !template && !explicit) {
    toast('The form on this procedure is no longer available. Attach another under Inventory → Procedure Forms.');
  } else if (template) {
    openCustomForm(proc, eq || {}, back || 'equipment', customDraft(proc.id, template.id), {});
    return;
  }
  if (sheetKind === 'Shaker') {
    openShakerForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'AggShaker') {
    openAggShakerForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Oven') {
    openOvenForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'ConeTamper') {
    openConeForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'TampingRod') {
    openTampForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'LaSpheres') {
    openLaSpheresForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'La') {
    openLaForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'UnitWt') {
    openUnitWtForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Pycnometer') {
    openPycForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Glass') {
    openGlassForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Hydrometer') {
    openHydroForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Grooving') {
    openGrooveForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Sieve') {
    openSieveForm(proc, eq || {}, back || 'equipment');
    return;
  }
  if (sheetKind === 'Caliper') {
    openCaliperForm(proc, eq || {}, back || 'equipment');
    return;
  }
  const userOpts = state.users.filter(u => u.active).map(u =>
    `<option value="${escapeHtml(u.name)}">${escapeHtml(u.name)}</option>`
  ).join('');
  const cancel = back === 'list' && eq
    ? "r18_openPerformProcedures('" + eq.id + "')"
    : 'r18_closeModal()';
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Complete Procedure</h2>
      <div class="text-sm ink-2 mb-4">${escapeHtml(eq?.name || '')} · ${escapeHtml(PROCEDURE_TYPE_LABEL[proc.procedureType])} — ${escapeHtml(proc.name)}</div>
      <div class="text-sm ink-2 mb-4">This procedure does not have a form yet. Build one under Inventory → Procedure Forms, or record the result here.</div>
      ${stripBuiltinFormMarker(proc.instructions) ? `<div class="text-sm bg-paper-2 p-3 rounded mb-4 ink-2">${escapeHtml(stripBuiltinFormMarker(proc.instructions))}</div>` : ''}
      <div class="grid gap-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Completed Date</label><input type="date" class="input" id="comp-date" value="${fmtDateInput(now())}" /></div>
          <div><label class="label">Completed By</label>
            <select class="select" id="comp-by"><option value="">— select —</option>${userOpts}</select>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Result</label>
            <select class="select" id="comp-result">
              <option value="pass">Pass</option>
              <option value="acceptable">Acceptable</option>
              <option value="fail">Fail</option>
              <option value="na">N/A</option>
            </select>
          </div>
          <div><label class="label">Certificate #</label><input class="input" id="comp-cert" placeholder="optional" /></div>
        </div>
        <div><label class="label">Notes / Observations</label><textarea class="textarea" id="comp-notes" rows="3" placeholder="As-found / as-left readings, adjustments, etc."></textarea></div>
      </div>
      <div class="flex justify-end gap-2 mt-5">
        <button class="btn btn-ghost" onclick="${cancel}">Cancel</button>
        <button class="btn btn-primary" onclick="r18_saveProcedureCompletion('${proc.id}')">Save Completion</button>
      </div>
    </div>
  `, { wide: true });
};

window.r18_saveProcedureCompletion = async (procedureId) => {
  const proc = state.procedures.find(p => p.id === procedureId);
  if (!proc) return;
  const completedRaw = document.getElementById('comp-date').value;
  if (!completedRaw) return toast('Completed date required');
  const completedAt = new Date(completedRaw).toISOString();
  const completedBy = document.getElementById('comp-by').value.trim();
  const nextDueAt = addFrequency(completedAt, proc.frequencyValue, proc.frequencyUnit);
  const record = {
    id: uuid(),
    labId: state.currentLabId,
    equipmentId: proc.equipmentId,
    procedureId: proc.id,
    completedAt,
    completedBy,
    result: document.getElementById('comp-result').value,
    notes: document.getElementById('comp-notes').value.trim(),
    certificateNumber: document.getElementById('comp-cert').value.trim(),
    formData: {},
    nextDueAt,
  };
  await repo.put('procedure_records', record);
  await repo.put('procedures', {
    ...proc,
    lastCompletedAt: completedAt,
    nextDueAt,
  });
  closeModal();
  await refreshAll();
  renderView();
  toast('Procedure completed — next due ' + fmtDateShort(nextDueAt));
};

window.r18_openProcedureRecordDetail = (recordId) => {
  const r = state.procedureRecords.find(x => x.id === recordId);
  if (!r) return;
  const bag = formBag(r);
  const proc = state.procedures.find(p => p.id === r.procedureId);
  const eq = equipmentById(r.equipmentId);
  const lsCfg = Object.keys(R18_LS).map(key => R18_LS[key]).find(cfg => cfg.formId === bag.formId);
  if (lsCfg && bag.status === 'draft') {
    if (proc) r18LsOpenForm(lsCfg, proc, eq || {}, 'equipment');
    return;
  }
  if (lsCfg) {
    r18LsShowRecord(lsCfg, r, bag, proc, eq);
    return;
  }
  if (bag.formId === TAMP_FORM_ID && bag.status === 'draft') {
    if (proc) openTampForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === TAMP_FORM_ID) {
    const sheet = bag.sheet ? normalizeTampSheet(bag.sheet) : defaultTampSheet();
    const data = tampDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(tampFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Tamping Rod Verification' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === LASP_FORM_ID && bag.status === 'draft') {
    if (proc) openLaSpheresForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === LASP_FORM_ID) {
    const sheet = bag.sheet ? normalizeLaSpheresSheet(bag.sheet) : defaultLaSpheresSheet();
    const data = laspDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(laspFormHtml(eq || {}, proc || { id: r.procedureId, name: 'LA Abrasion Steel Spheres' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === LA_FORM_ID && bag.status === 'draft') {
    if (proc) openLaForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === LA_FORM_ID) {
    const sheet = bag.sheet ? normalizeLaSheet(bag.sheet) : defaultLaSheet();
    const data = laDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(laFormHtml(eq || {}, proc || { id: r.procedureId, name: 'LA Abrasion Machine Verification' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === UNITWT_FORM_ID && bag.status === 'draft') {
    if (proc) openUnitWtForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === UNITWT_FORM_ID) {
    const sheet = bag.sheet ? normalizeUnitWtSheet(bag.sheet) : defaultUnitWtSheet();
    const data = unitwtDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(unitwtFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Unit Weight Measure Calibration' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === PYC_FORM_ID && bag.status === 'draft') {
    if (proc) openPycForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === PYC_FORM_ID) {
    const sheet = bag.sheet ? normalizePycSheet(bag.sheet) : defaultPycSheet();
    const data = pycDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(pycFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Pycnometer Calibration' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === GLASS_FORM_ID && bag.status === 'draft') {
    if (proc) openGlassForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === GLASS_FORM_ID) {
    const sheet = bag.sheet ? normalizeGlassSheet(bag.sheet) : defaultGlassSheet();
    const data = glassDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(glassFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Glass Plate Inspection' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === HYDRO_FORM_ID && bag.status === 'draft') {
    if (proc) openHydroForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === HYDRO_FORM_ID) {
    const sheet = bag.sheet ? normalizeHydroSheet(bag.sheet) : defaultHydroSheet();
    const data = hydroDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(hydroFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Hydrometer Verification' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === GROOVE_FORM_ID && bag.status === 'draft') {
    if (proc) openGrooveForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === GROOVE_FORM_ID) {
    const sheet = bag.sheet ? normalizeGrooveSheet(bag.sheet) : defaultGrooveSheet();
    const data = grooveDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(grooveFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Grooving Tool Verification' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === SIEVE_FORM_ID && bag.status === 'draft') {
    if (proc) openSieveForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === SIEVE_FORM_ID) {
    const sheet = bag.sheet ? normalizeSieveSheet(bag.sheet) : defaultSieveSheet();
    const data = sieveDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(sieveFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Sieve Inspection' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === CALIPER_FORM_ID && bag.status === 'draft') {
    if (proc) openCaliperForm(proc, eq || {}, 'equipment');
    return;
  }
  if (bag.formId === CALIPER_FORM_ID) {
    const sheet = bag.sheet ? normalizeCaliperSheet(bag.sheet) : defaultCaliperSheet();
    const data = caliperDataFrom(bag, eq, proc, sheet);
    data.result = r.result || '';
    data.sheet = sheet;
    showModal(caliperFormHtml(eq || {}, proc || { id: r.procedureId, name: 'Caliper Calibration' }, data, { readonly: true, recordId: r.id, back: 'equipment' }), { form: true, lock: true });
    return;
  }
  if (bag.formId === 'custom' && Array.isArray(bag.fields)) {
    const stub = proc || { id: r.procedureId, name: bag.templateName || 'Procedure', equipmentId: r.equipmentId, labId: r.labId, frequencyValue: 12, frequencyUnit: 'months' };
    openCustomForm(stub, eq || {}, 'equipment', r, { readonly: bag.status === 'complete' });
    return;
  }
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Procedure Record</h2>
      <div class="text-sm ink-2 mb-4">${escapeHtml(eq?.name || '')} · ${fmtDate(r.completedAt)}</div>
      <div class="grid grid-cols-2 gap-3 text-sm mb-4">
        <div><div class="label">Procedure</div><div class="ink">${escapeHtml(PROCEDURE_TYPE_LABEL[proc?.procedureType] || '')} — ${escapeHtml(proc?.name || '')}</div></div>
        <div><div class="label">Completed By</div><div class="ink">${escapeHtml(r.completedBy || '—')}</div></div>
        <div><div class="label">Result</div><div class="ink">${escapeHtml(r.result || '—')}</div></div>
        <div><div class="label">Certificate #</div><div class="ink mono">${escapeHtml(r.certificateNumber || '—')}</div></div>
        <div><div class="label">Next Due (at completion)</div><div class="ink mono">${fmtDateShort(r.nextDueAt)}</div></div>
      </div>
      ${r.notes ? `<div class="label">Notes</div><div class="text-sm ink bg-paper-2 p-3 rounded mb-4 whitespace-pre-wrap">${escapeHtml(r.notes)}</div>` : ''}
      <div class="flex justify-end"><button class="btn btn-ghost" onclick="r18_closeModal()">Close</button></div>
    </div>
  `, { wide: true });
};

/* ---------- EQUIPMENT MODAL (shared by Inventory) ---------- */
window.r18_openEquipmentModal = (id, defaultCategory = 'measurement_standard') => {
  const eq = id ? state.equipment.find(e => e.id === id) : null;
  const isEdit = !!eq;
  const cat = eq?.category || defaultCategory;
  const firstProc = eq ? firstProcedureForEquipment(eq.id) : null;
  const selectedForm = firstProc ? procedureBuiltinFormKey(firstProc) : '';
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">${isEdit ? 'Edit' : 'Add'} ${cat === 'measurement_standard' ? 'Measurement Standard' : 'Equipment'}</h2>
      <div class="text-sm ink-2 mb-4">${isEdit ? `Editing record ${escapeHtml(eq.refId || '')}` : 'Add a new equipment record to this lab.'}</div>
      <div class="grid gap-3">
        <div class="flex gap-3 items-end">
          <div class="equip-thumb" id="eq-thumb" style="width: 80px; height: 80px;">
            ${eq?.photo ? `<img src="${eq.photo}" alt="" />` : `<span class="equip-thumb-empty">▭</span>`}
          </div>
          <div class="flex-1">
            <label class="label">Photo (stored locally as base64)</label>
            <input type="file" accept="image/*" id="eq-photo" class="input" onchange="r18_handlePhotoUpload(event)" />
          </div>
        </div>
        <div><label class="label">Name</label><input class="input" id="eq-name" value="${escapeHtml(eq?.name || '')}" placeholder="e.g. A&E Traceable Stop Watch" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Reference ID / Serial</label><input class="input" id="eq-refid" value="${escapeHtml(eq?.refId || '')}" /></div>
          <div><label class="label">Manufacturer</label><input class="input" id="eq-mfr" value="${escapeHtml(eq?.manufacturer || '')}" /></div>
          <div><label class="label">Model Number</label><input class="input" id="eq-model" value="${escapeHtml(eq?.modelNumber || '')}" /></div>
          <div><label class="label">Sub-Lab</label><input class="input" id="eq-sublab" value="${escapeHtml(eq?.subLab || '')}" placeholder="e.g. Soil Lab" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Last Calibration</label><input type="date" class="input" id="eq-lastcal" value="${fmtDateInput(eq?.lastCalibration)}" /></div>
          <div><label class="label">Next Calibration Due</label><input type="date" class="input" id="eq-nextcal" value="${fmtDateInput(eq?.nextCalibration)}" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label">Status</label>
            <select class="select" id="eq-status">
              <option value="in_service" ${eq?.status === 'in_service' ? 'selected' : ''}>In Service</option>
              <option value="out_of_service" ${eq?.status === 'out_of_service' ? 'selected' : ''}>Out of Service</option>
            </select>
          </div>
          <div>
            <label class="label">Category</label>
            <select class="select" id="eq-cat">
              <option value="measurement_standard" ${cat === 'measurement_standard' ? 'selected' : ''}>Measurement Standard</option>
              <option value="lab_equipment" ${cat === 'lab_equipment' ? 'selected' : ''}>Lab Equipment</option>
            </select>
          </div>
        </div>
        <div><label class="label">Notes</label><textarea class="textarea" id="eq-notes" rows="2">${escapeHtml(eq?.notes || '')}</textarea></div>
        <div>
          <label class="label">R-18 procedure form</label>
          ${builtinFormPickerHtml(selectedForm, { id: 'eq-form' })}
          <div class="text-xs ink-2 mt-1">${escapeHtml(builtinFormHint(eq || { name: '' }, firstProc || { name: eq?.name || '' }, selectedForm))} An explicit pick is saved on the first procedure and wins over the name.</div>
        </div>
      </div>
      <div class="flex justify-between gap-2 mt-5">
        <div>${isEdit ? `<button class="btn btn-danger" onclick="r18_deleteEquipment('${eq.id}')">Delete</button>` : ''}</div>
        <div class="flex gap-2">
          <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
          <button class="btn btn-primary" onclick="r18_saveEquipment('${eq?.id || ''}')">${isEdit ? 'Save Changes' : 'Add Equipment'}</button>
        </div>
      </div>
    </div>
  `, { onMount: () => { window._pendingPhoto = eq?.photo || null; } });
};

window.r18_handlePhotoUpload = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    window._pendingPhoto = ev.target.result;
    const thumb = document.getElementById('eq-thumb');
    if (thumb) thumb.innerHTML = `<img src="${ev.target.result}" alt="" />`;
  };
  reader.readAsDataURL(file);
};

window.r18_saveEquipment = async (id) => {
  const isEdit = !!id;
  const existing = isEdit ? state.equipment.find(e => e.id === id) : null;
  const eq = {
    id: id || uuid(),
    labId: state.currentLabId,
    name: document.getElementById('eq-name').value.trim(),
    refId: document.getElementById('eq-refid').value.trim(),
    manufacturer: document.getElementById('eq-mfr').value.trim(),
    modelNumber: document.getElementById('eq-model').value.trim(),
    subLab: document.getElementById('eq-sublab').value.trim(),
    lastCalibration: document.getElementById('eq-lastcal').value ? new Date(document.getElementById('eq-lastcal').value).toISOString() : null,
    nextCalibration: document.getElementById('eq-nextcal').value ? new Date(document.getElementById('eq-nextcal').value).toISOString() : null,
    status: document.getElementById('eq-status').value,
    category: document.getElementById('eq-cat').value,
    notes: document.getElementById('eq-notes').value,
    photo: window._pendingPhoto !== undefined ? window._pendingPhoto : (existing?.photo || null),
    createdAt: existing?.createdAt,
  };
  if (!eq.name) return toast('Name required');
  const formEl = document.getElementById('eq-form');
  const formKey = formEl ? String(formEl.value || '') : '';
  await repo.put('equipment', eq);
  try {
    if (formKey || isEdit) await syncEquipmentBuiltinForm(eq, formKey);
  } catch (e) {
    console.error(e);
    const msg = String((e && (e.message || e.details)) || '');
    if (/form_template/i.test(msg)) {
      toast(isEdit ? 'Equipment updated, but the form needs a one-time database update. Open Inventory → Procedure Forms.' : 'Equipment added, but the form needs a one-time database update. Open Inventory → Procedure Forms.');
      window._pendingPhoto = undefined;
      closeModal();
      await refreshAll();
      renderView();
      return;
    }
    toast(isEdit ? 'Equipment updated, but the procedure form could not be saved.' : 'Equipment added, but the procedure form could not be saved.');
    window._pendingPhoto = undefined;
    closeModal();
    await refreshAll();
    renderView();
    return;
  }
  window._pendingPhoto = undefined;
  closeModal();
  await refreshAll();
  renderView();
  toast(isEdit ? 'Equipment updated' : 'Equipment added');
};

window.r18_deleteEquipment = async (id) => {
  const eq = state.equipment.find(e => e.id === id);
  if (!eq) return;
  if (!confirm(`Delete "${eq.name}" (${eq.refId})?`)) return;
  await repo.delete('equipment', id);
  closeModal();
  await refreshAll();
  renderView();
  toast('Equipment deleted');
};

/* ---------- EQUIPMENT CSV IMPORT ---------- */
function r18SplitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function r18ImportSection(text) {
  const s = String(text || '').trim().toLowerCase();
  if (s.startsWith('active equipment')) return 'active';
  if (s.startsWith('measurement standard')) return 'measurement';
  if (s.startsWith('inactive equipment')) return 'inactive';
  return '';
}

function r18ParseImportDate(value) {
  const s = String(value || '').trim();
  if (!s || /^n\/?a$/i.test(s)) return '';
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return '';
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  return String(year) + '-' + String(m[1]).padStart(2, '0') + '-' + String(m[2]).padStart(2, '0');
}

function r18ParseFrequency(value) {
  const m = String(value || '').match(/(\d+)\s*(day|week|month|year)/i);
  if (!m) return { value: 12, unit: 'months' };
  const unit = { day: 'days', week: 'weeks', month: 'months', year: 'years' }[m[2].toLowerCase()] || 'months';
  return { value: Number(m[1]), unit };
}

function r18ParseProcType(value) {
  const s = String(value || '').trim().toLowerCase();
  if (s.startsWith('cal')) return 'calibration';
  if (s.startsWith('stand')) return 'standardization';
  if (s.startsWith('maint')) return 'maintenance';
  return 'check';
}

function r18ImportIso(day) {
  return day ? day + 'T12:00:00.000Z' : null;
}

function r18CleanImportText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function r18ParseEquipmentCsv(text) {
  const items = new Map();
  let section = 'active';
  String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach(raw => {
    if (!raw.trim()) return;
    const cells = r18SplitCsvLine(raw);
    const filled = cells.filter(Boolean);
    if (!filled.length) return;
    if (filled.length === 1) {
      const next = r18ImportSection(filled[0]);
      if (next) { section = next; return; }
    }
    if (/^equipment name$/i.test(cells[0] || '')) return;
    const name = r18CleanImportText(cells[0]);
    if (!name) return;
    const refId = r18CleanImportText(cells[1]);
    const key = name.toLowerCase() + '|' + refId.toLowerCase();
    let item = items.get(key);
    if (!item) {
      item = { name, refId, category: 'lab_equipment', status: 'in_service', outDate: '', procedures: [] };
      items.set(key, item);
    }
    if (section === 'measurement') item.category = 'measurement_standard';
    if (section === 'inactive') {
      item.status = 'out_of_service';
      item.outDate = r18ParseImportDate(cells[2]) || item.outDate;
    }
    const procName = r18CleanImportText(cells[4]);
    if (!procName || item.procedures.some(p => p.name.toLowerCase() === procName.toLowerCase())) return;
    const freq = r18ParseFrequency(cells[9]);
    const completedBy = r18CleanImportText(cells[7]);
    item.procedures.push({
      name: procName,
      procedureType: r18ParseProcType(cells[5]),
      nextDue: r18ParseImportDate(cells[6]),
      completedBy: /^n\/?a$/i.test(completedBy) ? '' : completedBy,
      lastCompleted: r18ParseImportDate(cells[8]),
      frequencyValue: freq.value,
      frequencyUnit: freq.unit,
    });
  });
  return [...items.values()];
}
window.r18_parseEquipmentCsv = r18ParseEquipmentCsv;

window.r18_openEquipmentImport = () => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.csv,text/csv';
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => r18_previewEquipmentImport(String(reader.result || ''));
    reader.readAsText(file);
  };
  input.click();
};

function r18_previewEquipmentImport(text) {
  const rows = r18ParseEquipmentCsv(text);
  if (!rows.length) return toast('No equipment rows found in that file.');
  if (!state.currentLabId) return toast('Open a lab before importing equipment.');
  state.equipmentImportRows = rows;
  const lab = state.labs.find(l => l.id === state.currentLabId);
  const procs = rows.reduce((sum, row) => sum + row.procedures.length, 0);
  const count = (pred) => rows.filter(pred).length;
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">Import equipment</h2>
      <div class="text-sm ink-2 mb-4">These records go on ${escapeHtml(lab?.name || 'this lab')}. A name and serial already on the lab is updated. Measurement standards listed twice are kept once.</div>
      <div class="grid gap-2 text-sm ink mb-4">
        <div><strong>${count(r => r.status === 'in_service' && r.category !== 'measurement_standard')}</strong> lab equipment in service</div>
        <div><strong>${count(r => r.category === 'measurement_standard')}</strong> measurement standards</div>
        <div><strong>${count(r => r.status === 'out_of_service')}</strong> out of service</div>
        <div><strong>${procs}</strong> procedures, with the last completed date when the file has one</div>
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
        <button class="btn btn-primary" id="r18-import-go" onclick="r18_applyEquipmentImport()">Add to this lab</button>
      </div>
    </div>
  `);
}
window.r18_previewEquipmentImport = r18_previewEquipmentImport;

window.r18_applyEquipmentImport = async () => {
  const rows = state.equipmentImportRows || [];
  if (!rows.length || !state.currentLabId) return;
  const btn = document.getElementById('r18-import-go');
  if (btn) btn.disabled = true;
  let added = 0;
  let updated = 0;
  try {
    for (const row of rows) {
      const existing = state.equipment.find(e =>
        r18CleanImportText(e.name).toLowerCase() === row.name.toLowerCase() &&
        r18CleanImportText(e.refId).toLowerCase() === row.refId.toLowerCase()
      );
      const calibration = row.procedures.find(p => p.procedureType === 'calibration' && (p.nextDue || p.lastCompleted));
      const eq = {
        id: existing?.id || uuid(),
        labId: state.currentLabId,
        name: row.name,
        refId: row.refId,
        manufacturer: existing?.manufacturer || '',
        modelNumber: existing?.modelNumber || '',
        subLab: existing?.subLab || 'Soil and Aggregate Lab',
        lastCalibration: calibration && calibration.lastCompleted ? r18ImportIso(calibration.lastCompleted) : (existing?.lastCalibration || null),
        nextCalibration: calibration && calibration.nextDue ? r18ImportIso(calibration.nextDue) : (existing?.nextCalibration || null),
        status: row.status,
        category: row.category,
        notes: row.outDate ? ('Out of service ' + row.outDate) : (existing?.notes || ''),
        photo: existing?.photo || null,
        createdAt: existing?.createdAt,
      };
      await repo.put('equipment', eq);
      if (existing) updated++; else added++;
      if (!existing) state.equipment.push(eq);
      for (const proc of row.procedures) {
        const prev = state.procedures.find(p => p.equipmentId === eq.id && r18CleanImportText(p.name).toLowerCase() === proc.name.toLowerCase());
        const saved = {
          id: prev?.id || uuid(),
          labId: state.currentLabId,
          equipmentId: eq.id,
          procedureType: proc.procedureType,
          name: proc.name,
          frequencyValue: proc.frequencyValue,
          frequencyUnit: proc.frequencyUnit,
          lastCompletedAt: proc.lastCompleted ? r18ImportIso(proc.lastCompleted) : (prev?.lastCompletedAt || null),
          nextDueAt: proc.nextDue ? r18ImportIso(proc.nextDue) : (prev?.nextDueAt || null),
          instructions: prev?.instructions || '',
          active: prev?.active !== false,
          createdAt: prev?.createdAt,
        };
        await repo.put('procedures', saved);
        if (!prev) state.procedures.push(saved);
        else Object.assign(prev, saved);
        if (proc.lastCompleted && proc.completedBy) {
          const dup = state.procedureRecords.some(r => r.procedureId === saved.id && String(r.completedAt || '').slice(0, 10) === proc.lastCompleted);
          if (!dup) {
            const record = {
              id: uuid(),
              labId: state.currentLabId,
              equipmentId: eq.id,
              procedureId: saved.id,
              completedAt: r18ImportIso(proc.lastCompleted),
              completedBy: proc.completedBy,
              result: 'pass',
              notes: 'Imported from equipment records',
              certificateNumber: '',
              formData: {},
              nextDueAt: proc.nextDue ? r18ImportIso(proc.nextDue) : null,
            };
            await repo.put('procedure_records', record);
            state.procedureRecords.push(record);
          }
        }
      }
    }
    closeModal();
    await refreshAll();
    state.inventorySearch = '';
    state.currentTab = 'inventory';
    renderView();
    toast(added + ' added, ' + updated + ' updated.');
  } catch (e) {
    if (btn) btn.disabled = false;
    toast('Import stopped before it finished. Check the connection and try again.');
  }
};

/* ====================================================================
   SECTION ROSTER
   People stay on the R18 user. Methods stay on Training & Evals.
   ==================================================================== */
const ROSTER_SECTIONS = [
  { id: 'soil', label: 'Soil', hubs: ['soillab', 'labhub'] },
  { id: 'concrete', label: 'Concrete', hubs: ['concrete', 'conchub'] },
  { id: 'hotmix', label: 'Hot Mix', hubs: ['hotmix'] },
  { id: 'chem', label: 'Chem Lab', hubs: ['chemlab'] },
  { id: 'field', label: 'Field', hubs: ['fieldhub', 'fieldcontrol'] },
  { id: 'precast', label: 'Pre-Cast', hubs: ['precast'] },
];
const ROSTER_SQL = `-- Roster fields on the R18 person. Run once.
ALTER TABLE public.r18_users
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS section TEXT,
  ADD COLUMN IF NOT EXISTS hire_date DATE,
  ADD COLUMN IF NOT EXISTS labtrak_user_id TEXT,
  ADD COLUMN IF NOT EXISTS assigned_equipment JSONB NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
`;

function rosterViewerRole() {
  return (typeof currentUser === 'object' && currentUser && currentUser.role) || '';
}

function rosterAllowedSectionIds() {
  if (rosterViewerRole() !== 'section_admin') return null;
  const hubs = (currentUser && currentUser.restricted_hubs) || [];
  if (!hubs.length) return null;
  return ROSTER_SECTIONS.filter(s => s.hubs.some(h => hubs.includes(h))).map(s => s.id);
}

function rosterCanEditPerson(user) {
  const role = rosterViewerRole();
  if (role === 'admin') return true;
  if (role !== 'section_admin') return false;
  const allowed = rosterAllowedSectionIds();
  if (!allowed) return true;
  if (!user) return allowed.length > 0;
  return !!user.section && allowed.includes(user.section);
}

function rosterSectionChoices() {
  const allowed = rosterAllowedSectionIds();
  return ROSTER_SECTIONS.filter(s => !allowed || allowed.includes(s.id));
}

function rosterYears(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(start.getTime())) return '';
  const now = new Date();
  let years = now.getFullYear() - start.getFullYear();
  const monthDelta = now.getMonth() - start.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < start.getDate())) years--;
  if (years >= 1) return years === 1 ? '1 year' : years + ' years';
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (now.getDate() < start.getDate()) months--;
  if (months >= 1) return months === 1 ? '1 month' : months + ' months';
  if (start.getTime() > now.getTime()) return '';
  return 'Less than a month';
}

function rosterHireLabel(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function rosterServiceLine(user) {
  const years = rosterYears(user.hireDate);
  const hired = rosterHireLabel(user.hireDate);
  if (years && hired) return years + ' · hired ' + hired;
  if (hired) return 'Hired ' + hired;
  return '';
}

function rosterCertState(training) {
  return rosterDatePast(training && training.expiresDate) ? 'expired' : 'current';
}

function catalogMethods() {
  return (state.methods || []).filter(m => m && m.active !== false)
    .slice()
    .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || String(a.code || '').localeCompare(String(b.code || '')));
}

function personMethodRows(user) {
  const M = window.R18Methods;
  if (!M || !user) return [];
  const methods = catalogMethods();
  if (!methods.length) return [];
  return M.certRows({
    methods,
    trainings: (state.trainings || []).filter(t => t.userId === user.id),
    today: rosterTodayKey()
  });
}

async function loadMethodCatalog() {
  const labId = state.currentLabId;
  if (!labId) {
    state.methods = [];
    return;
  }
  const rows = await repo.query('test_methods', 'labId', labId);
  state.methods = (rows || []).filter(Boolean);
  if (state.methods.length) {
    state.methodsColumns = true;
    return;
  }
  if (state.methodsColumns === false) return;
  const seed = window.R18Methods ? window.R18Methods.seedRecords(labId) : [];
  if (!seed.length) {
    state.methodsColumns = false;
    return;
  }
  try {
    for (const rec of seed) await repo.put('test_methods', rec);
    state.methods = seed;
    state.methodsColumns = true;
  } catch (e) {
    state.methods = [];
    state.methodsColumns = false;
  }
}

function rosterDateKey(value) {
  const m = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function rosterTodayKey() {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

function rosterDatePast(value) {
  const key = rosterDateKey(value);
  return !!key && key < rosterTodayKey();
}

function rosterGearIds(user) {
  let raw = user && user.assignedEquipment;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch (e) { raw = []; }
  }
  return Array.isArray(raw) ? raw.map(id => String(id)).filter(Boolean) : [];
}

function rosterGearCatalog() {
  const labId = state.currentLabId;
  const raw = (state.equipment && state.equipment.length)
    ? state.equipment
    : (state.allEquipment || []);
  const scoped = labId
    ? raw.filter(e => e && (!e.labId || String(e.labId) === String(labId)))
    : (raw || []).filter(Boolean);
  const M = window.R18Methods;
  return (M && M.uniqueEquipment) ? M.uniqueEquipment(scoped) : scoped;
}

function rosterGearProcedures(equipmentId) {
  const procs = state.allProcedures || state.procedures || [];
  return procs.filter(p => p.equipmentId === equipmentId && p.active !== false);
}

function rosterGearStatus(eq) {
  if (!eq) return { out: false, noInterval: true, due: '' };
  const dates = [];
  if (eq.nextCalibration) dates.push(eq.nextCalibration);
  rosterGearProcedures(eq.id).forEach(p => { if (p.nextDueAt) dates.push(p.nextDueAt); });
  if (!dates.length) return { out: false, noInterval: true, due: '' };
  const past = dates.filter(rosterDatePast).sort();
  if (past.length) return { out: true, noInterval: false, due: past[0] };
  return { out: false, noInterval: false, due: dates.slice().sort()[0] };
}

function rosterPersonFlagged(user) {
  const rows = personMethodRows(user);
  if (rows.some(r => r.statusKey === 'expired')) return true;
  if (!rows.length && state.trainings.some(t => t.userId === user.id && rosterCertState(t) === 'expired')) return true;
  const catalog = rosterGearCatalog();
  return rosterGearIds(user).some(id => rosterGearStatus(catalog.find(e => String(e.id) === id)).out);
}

function rosterGearLine(user) {
  const ids = rosterGearIds(user);
  if (!ids.length) return '';
  const catalog = rosterGearCatalog();
  const items = ids.map(id => catalog.find(e => String(e.id) === id)).filter(Boolean);
  const outCount = items.filter(e => rosterGearStatus(e).out).length;
  const names = items.slice(0, 3).map(e => e.name || e.refId || 'Equipment');
  let text = names.length ? names.join(', ') : (ids.length + ' assigned');
  const extra = items.length - names.length;
  if (names.length && extra > 0) text += ' +' + extra;
  if (outCount) text += ' · ' + (outCount === 1 ? '1 out of interval' : outCount + ' out of interval');
  return `<div class="r18-roster-service">${escapeHtml(text)}</div>`;
}

function rosterLabtrakLine(user) {
  if (!user || !user.labtrakUserId) return '';
  const match = (state.labtrakUsers || []).find(u => String(u.id) === String(user.labtrakUserId));
  return `<div class="r18-roster-service">LabTrak user: ${escapeHtml(match ? (match.name || 'linked') : 'linked')}</div>`;
}

function rosterLabtrakOptions(selected) {
  const rows = (state.labtrakUsers || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  return '<option value="">Not linked</option>' + rows.map(u =>
    `<option value="${escapeHtml(u.id)}" ${String(selected || '') === String(u.id) ? 'selected' : ''}>${escapeHtml(u.name || u.id)}</option>`
  ).join('');
}

function rosterGearChecks(selectedIds) {
  const selected = new Set((selectedIds || []).map(String));
  const catalog = rosterGearCatalog().slice().sort((a, b) => {
    const name = String(a.name || '').localeCompare(String(b.name || ''));
    return name || String(a.refId || '').localeCompare(String(b.refId || ''));
  });
  if (!catalog.length) return '<div class="r18-cert-empty">No equipment is in the R18 inventory yet.</div>';
  return catalog.map(eq => {
    const status = rosterGearStatus(eq);
    const note = status.out ? ' · out of interval' : (status.noInterval ? ' · no interval' : '');
    const ref = eq.refId ? ' · ' + eq.refId : '';
    return `<label><input type="checkbox" name="u-gear" value="${escapeHtml(eq.id)}" ${selected.has(String(eq.id)) ? 'checked' : ''} /><span>${escapeHtml((eq.name || 'Equipment') + ref + note)}</span></label>`;
  }).join('');
}

async function rosterLabtrakUsers() {
  if (Array.isArray(state.labtrakUsers)) return state.labtrakUsers;
  if (typeof db !== 'undefined' && db) {
    try {
      const { data, error } = await db.from('st_users').select('id,name,role').order('name', { ascending: true });
      if (!error) {
        state.labtrakUsers = data || [];
        return state.labtrakUsers;
      }
    } catch (e) {}
  }
  state.labtrakUsers = [];
  return state.labtrakUsers;
}

function ensureRosterPack() {
  if (state.rosterPack) return state.rosterPack;
  state.rosterPack = (async () => {
    try {
      if (typeof repo !== 'undefined' && repo && typeof repo.getAll === 'function') {
        const [equipment, procedures] = await Promise.all([
          repo.getAll('equipment'),
          repo.getAll('procedures'),
        ]);
        state.allEquipment = equipment || [];
        state.allProcedures = procedures || [];
      }
      await rosterLabtrakUsers();
    } catch (e) {
      state.allEquipment = state.allEquipment || state.equipment || [];
      state.allProcedures = state.allProcedures || state.procedures || [];
      if (!Array.isArray(state.labtrakUsers)) state.labtrakUsers = [];
    }
    state.rosterPackReady = true;
  })();
  return state.rosterPack;
}

const rosterColumnError = /PGRST204|42703|hire_date|labtrak_user_id|assigned_equipment|schema cache|does not exist/i;

function rosterHireInput(value) {
  const m = String(value || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

async function ensureRosterColumns() {
  if (state.rosterColumns === true) return true;
  if (typeof db === 'undefined' || !db) return false;
  try {
    const { error } = await db.from('r18_users').select('section,title,hire_date,labtrak_user_id,assigned_equipment').limit(1);
    if (!error) {
      state.rosterColumns = true;
      return true;
    }
    const blob = JSON.stringify(error);
    if (rosterColumnError.test(blob)) state.rosterColumns = false;
    return false;
  } catch (e) {
    return false;
  }
}

window.r18_copyRosterSql = () => {
  const done = () => toast('Copied. Paste it into the Supabase SQL editor and click Run. Once is enough.');
  const failed = () => {
    const pre = document.getElementById('r18RosterSql');
    if (pre) pre.style.display = 'block';
    toast('Could not copy automatically. Select the SQL in the note.');
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(ROSTER_SQL).then(done).catch(() => {
      if (typeof copyTextFallback === 'function' && copyTextFallback(ROSTER_SQL)) done();
      else failed();
    });
    return;
  }
  if (typeof copyTextFallback === 'function' && copyTextFallback(ROSTER_SQL)) done();
  else failed();
};

window.r18_setRosterSection = (id) => {
  state.rosterSection = id || 'all';
  renderView();
};

window.r18_recheckRosterColumns = () => {
  state.rosterColumns = null;
  renderView();
};

function rosterSectionLabel(id) {
  const found = ROSTER_SECTIONS.find(s => s.id === id);
  return found ? found.label : (id ? String(id) : '');
}

function orgChartContentObject(row) {
  let content = row && row.content;
  if (typeof content === 'string') {
    let parsed = null;
    try { parsed = JSON.parse(content); } catch (e) {}
    content = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : (content ? { note: content } : {});
  }
  if (!content || typeof content !== 'object' || Array.isArray(content)) content = {};
  return Object.assign({}, content);
}

function orgChartConfig() {
  const rows = (state.sections || []).filter(s => s && String(s.sectionNumber) === '5.3.3' && (!s.labId || s.labId === state.currentLabId));
  const row = rows.find(s => s.labId === state.currentLabId) || rows[0] || null;
  const content = orgChartContentObject(row);
  const hiddenIds = Array.isArray(content.hiddenIds) ? content.hiddenIds.map(String) : [];
  const links = {};
  if (content.links && typeof content.links === 'object' && !Array.isArray(content.links)) {
    Object.keys(content.links).forEach(key => {
      const value = content.links[key];
      if (typeof value === 'string' && value) links[String(key)] = value;
    });
  }
  return { row, hiddenIds, links };
}

function orgShownPeople(hiddenIds) {
  const hidden = new Set(hiddenIds || []);
  return splitLabPeople().roster.filter(u => !hidden.has(String(u.id)));
}

function orgByName(a, b) {
  return String(a.name || '').localeCompare(String(b.name || ''));
}

function orgDefaultParent(user, shown) {
  const id = String(user.id);
  if (user.role === 'primary_lab_manager') return 'lab';
  const section = user.section || 'unassigned';
  const members = shown.filter(u => u.role !== 'primary_lab_manager' && (u.section || 'unassigned') === section);
  const leads = members.filter(u => u.role === 'lab_manager');
  if (leads.length === 1 && String(leads[0].id) !== id) return String(leads[0].id);
  return 'section:' + section;
}

function orgSectionParent(sectionId, shown) {
  const managers = shown.filter(u => u.role === 'primary_lab_manager');
  if (managers.length === 1) return String(managers[0].id);
  return 'lab';
}

function orgParentMap(shown, links) {
  const ids = new Set(shown.map(u => String(u.id)));
  const map = {};
  shown.forEach(u => {
    const id = String(u.id);
    const saved = links && links[id];
    const savedOk = saved === 'lab' || (typeof saved === 'string' && saved.indexOf('section:') === 0 && saved.length > 8) || (saved && ids.has(String(saved)));
    map[id] = savedOk ? String(saved) : orgDefaultParent(u, shown);
  });
  let guard = shown.length + 2;
  let changed = true;
  while (changed && guard > 0) {
    changed = false;
    guard -= 1;
    shown.forEach(u => {
      const id = String(u.id);
      const seen = new Set([id]);
      let cursor = map[id];
      while (cursor && ids.has(cursor)) {
        if (seen.has(cursor)) {
          map[id] = orgDefaultParent(u, shown);
          changed = true;
          return;
        }
        seen.add(cursor);
        cursor = map[cursor];
      }
    });
  }
  return map;
}

function orgDescendants(id, map) {
  const out = new Set();
  Object.keys(map).forEach(key => {
    if (map[key] === id && !out.has(key)) {
      out.add(key);
      orgDescendants(key, map).forEach(child => out.add(child));
    }
  });
  return out;
}

function orgApplyMove(shown, links, draggedId, targetId, insert) {
  const before = orgParentMap(shown, links);
  const map = Object.assign({}, before);
  const dragged = String(draggedId);
  const target = String(targetId);
  if (!map[dragged] || dragged === target) return null;
  const desc = orgDescendants(dragged, map);
  if (desc.has(target)) return null;
  if (insert) {
    const childIds = Object.keys(map).filter(key => map[key] === target && key !== dragged && !desc.has(key));
    if (!childIds.length) return null;
    map[dragged] = target;
    childIds.forEach(key => { map[key] = dragged; });
  } else {
    const targetOk = target === 'lab' || target.indexOf('section:') === 0 || shown.some(u => String(u.id) === target);
    if (!targetOk) return null;
    map[dragged] = target;
  }
  if (shown.every(u => map[String(u.id)] === before[String(u.id)])) return null;
  return map;
}

function orgNextLinks(shown, previous, map) {
  const next = Object.assign({}, previous || {});
  shown.forEach(u => { delete next[String(u.id)]; });
  shown.forEach(u => {
    const id = String(u.id);
    const parent = map[id];
    if (parent && parent !== orgDefaultParent(u, shown)) next[id] = parent;
  });
  return next;
}

function orgVisibleSections(shown, map) {
  const ids = [];
  shown.forEach(u => {
    const parent = map[String(u.id)];
    if (parent && parent.indexOf('section:') === 0) {
      const id = parent.slice('section:'.length);
      if (id && ids.indexOf(id) < 0) ids.push(id);
    }
  });
  ids.sort((a, b) => {
    const order = ROSTER_SECTIONS.map(s => s.id);
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  return ids;
}

function orgPersonBox(user, mode) {
  const editable = mode !== 'read' && mode !== 'top-read';
  const title = qmPositionName(user);
  const section = mode === 'top' || mode === 'top-read' ? rosterSectionLabel(user.section) : '';
  const subtitle = [title, section].filter(Boolean).join(' · ');
  const button = editable ? `<button type="button" class="btn btn-danger text-xs r18-org-remove" onclick="r18_orgChartHide('${qmJs(user.id)}')">Remove</button>` : '';
  return `<div class="r18-org-box${editable ? ' person' : ''}" data-user-id="${escapeHtml(String(user.id))}">
    <div class="r18-org-name">${escapeHtml(user.name || '')}</div>
    ${subtitle ? `<div class="r18-org-title">${escapeHtml(subtitle)}</div>` : ''}
    ${button}
  </div>`;
}

function orgNode(boxHtml, childrenHtml) {
  return `<div class="r18-org-node">${boxHtml}${childrenHtml || ''}</div>`;
}

function orgRenderKey(key, boxHtml, shown, map, editable) {
  const people = shown.filter(u => map[String(u.id)] === key).sort(orgByName);
  const sections = orgVisibleSections(shown, map).filter(id => orgSectionParent(id, shown) === key);
  const peopleHtml = people.map(u => {
    const mode = editable
      ? (u.role === 'primary_lab_manager' ? 'top' : 'edit')
      : (u.role === 'primary_lab_manager' ? 'top-read' : 'read');
    return orgRenderKey(String(u.id), orgPersonBox(u, mode), shown, map, editable);
  }).join('');
  const sectionHtml = sections.map(id => {
    const label = id === 'unassigned' ? 'Unassigned' : rosterSectionLabel(id);
    const box = `<div class="r18-org-box section" data-drop-id="section:${escapeHtml(id)}">${escapeHtml(label)}</div>`;
    return orgRenderKey('section:' + id, box, shown, map, editable);
  }).join('');
  const children = sectionHtml + peopleHtml;
  const childWrap = children ? `<div class="r18-org-children" data-parent="${escapeHtml(key)}">${children}</div>` : '';
  return orgNode(boxHtml, childWrap);
}

function orgChartMarkup(lab, opts) {
  const editable = !!(opts && opts.editable);
  const cfg = orgChartConfig();
  const split = splitLabPeople();
  const shown = orgShownPeople(cfg.hiddenIds);
  const removed = split.roster.filter(u => cfg.hiddenIds.indexOf(String(u.id)) >= 0);
  const map = orgParentMap(shown, cfg.links);
  const labBox = `<div class="r18-org-box lab" data-drop-id="lab">${escapeHtml(lab.name || 'Laboratory')}</div>`;
  const tree = shown.length
    ? `<div class="r18-org-tree">${orgRenderKey('lab', labBox, shown, map, editable)}</div>`
    : '<div class="stub-card">No one is on the chart yet. Add a person on the Roster and set their section.</div>';
  const removedHtml = editable && removed.length ? `
    <div class="r18-org-extra">
      <h2>Removed from the chart</h2>
      <p class="r18-org-note">They are still on the roster.</p>
      ${removed.map(u => `<div class="r18-org-extra-row"><div><div class="r18-org-name">${escapeHtml(u.name || '')}</div><div class="r18-org-title">${escapeHtml(qmPositionName(u) || rosterSectionLabel(u.section) || '')}</div></div><button type="button" class="btn btn-ghost" onclick="r18_orgChartRestore('${qmJs(u.id)}')">Put back</button></div>`).join('')}
    </div>` : '';
  const extrasHtml = editable && split.extras.length ? `
    <div class="r18-org-extra">
      <h2>Not on the roster</h2>
      <p class="r18-org-note">These names are saved on this lab, but they are not a roster card. A second copy of someone already on the roster lands here, and so does a starter name that was never given a section. Training was listing them. Remove deletes that extra card.</p>
      ${split.extras.map(u => {
        const same = split.roster.some(r => personNameKey(r.name) === personNameKey(u.name));
        const why = same ? 'Same name as the roster card already on the chart.' : 'No section, title, hire date, or LabTrak link.';
        return `<div class="r18-org-extra-row"><div><div class="r18-org-name">${escapeHtml(u.name || '')}</div><div class="r18-org-title">${escapeHtml(why)}</div></div><button type="button" class="btn btn-danger" onclick="r18_deleteUser('${qmJs(u.id)}')">Remove</button></div>`;
      }).join('')}
    </div>` : '';
  return `<div class="r18-org">${tree}${removedHtml}${extrasHtml}</div>`;
}

function orgHitElement(root, x, y) {
  const ghost = root.querySelector('.r18-org-ghost');
  if (ghost) ghost.style.display = 'none';
  const el = document.elementFromPoint(x, y);
  if (ghost) ghost.style.display = 'block';
  return el && root.contains(el) ? el : null;
}
function orgDropTarget(root, draggedId, x, y) {
  const el = orgHitElement(root, x, y);
  if (!el) return null;
  const card = el.closest('.r18-org-box');
  if (!card || !root.contains(card)) return null;
  const target = card.getAttribute('data-user-id') || card.getAttribute('data-drop-id');
  if (target && orgApplyMove(orgShownPeople(orgChartConfig().hiddenIds), orgChartConfig().links, draggedId, target, false)) return { draggedId: draggedId, id: target, insert: false, el: card };
  return null;
}
function orgNewBoxTarget(root, x, y) {
  const el = orgHitElement(root, x, y);
  if (!el) return null;
  const card = el.closest('.r18-org-box.person');
  if (!card || !root.contains(card)) return null;
  const personId = card.getAttribute('data-user-id');
  const cfg = orgChartConfig();
  const shown = orgShownPeople(cfg.hiddenIds);
  const parent = orgParentMap(shown, cfg.links)[String(personId)];
  if (!parent || !orgApplyMove(shown, cfg.links, personId, parent, true)) return null;
  return { draggedId: String(personId), id: parent, insert: true, el: card };
}

function bindOrgChartDrag(root) {
  root.addEventListener('pointerdown', (e) => {
    if (e.button != null && e.button !== 0) return;
    const fresh = e.target.closest('.r18-org-newbox');
    const box = fresh ? null : e.target.closest('.r18-org-box.person');
    if (!fresh && (!box || e.target.closest('button'))) return;
    const draggedId = box ? box.getAttribute('data-user-id') : '';
    if (box && !draggedId) return;
    e.preventDefault();
    const source = fresh || box;
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    const ghost = document.createElement('div');
    ghost.className = 'r18-org-ghost';
    ghost.textContent = fresh ? 'New box' : ((box.querySelector('.r18-org-name') || {}).textContent || '');
    ghost.style.display = 'none';
    root.appendChild(ghost);
    const paint = (x, y) => {
      root.querySelectorAll('.hot').forEach(el => el.classList.remove('hot'));
      const hit = fresh ? orgNewBoxTarget(root, x, y) : orgDropTarget(root, draggedId, x, y);
      ghost.style.left = (x + 14) + 'px';
      ghost.style.top = (y + 14) + 'px';
      if (hit) hit.el.classList.add('hot');
      return hit;
    };
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      moved = true;
      source.classList.add('dragging');
      ghost.style.display = 'block';
      paint(ev.clientX, ev.clientY);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const hit = moved ? paint(ev.clientX, ev.clientY) : null;
      const released = moved && fresh && !hit ? orgHitElement(root, ev.clientX, ev.clientY) : null;
      const releasedOnPerson = !!(released && released.closest('.r18-org-box.person'));
      ghost.remove();
      source.classList.remove('dragging');
      root.querySelectorAll('.hot').forEach(el => el.classList.remove('hot'));
      if (hit) window.r18_orgChartMove(hit.draggedId, hit.id, hit.insert);
      else if (moved && fresh && releasedOnPerson) toast('Drop New box on someone who has others beside them.');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}

function renderOrgChart(lab, root) {
  const custom = Object.keys(orgChartConfig().links).length > 0;
  const others = (state.labs || []).filter(l => l && l.id !== lab.id).length;
  root.innerHTML = `
    <h1 class="r18-page-title">Organizational Chart</h1>
    <p class="r18-org-note">This chart belongs to ${escapeHtml(lab.name || 'this lab')}. Each lab has its own chart${others ? ', and the lab switcher in the header opens the others' : ''}. People come from this lab’s roster, once each.</p>
    <p class="r18-org-note">Drag New box onto the person who should sit between their supervisor and the others. Drop a person on a card to report to that person. Remove takes someone off this chart and leaves them on the roster.</p>
    <div class="r18-org-actions"><div class="r18-org-newbox">New box</div>${custom ? '<button type="button" class="btn btn-ghost text-xs" onclick="r18_orgChartReset()">Reset to roster layout</button>' : ''}</div>
    ${orgChartMarkup(lab, { editable: true })}
  `;
  bindOrgChartDrag(root);
}

async function orgChartWrite(patch) {
  const found = orgChartConfig();
  const content = orgChartContentObject(found.row);
  content.hiddenIds = patch && patch.hiddenIds ? patch.hiddenIds.map(String) : found.hiddenIds.slice();
  content.links = patch && patch.links ? patch.links : Object.assign({}, found.links);
  let row = found.row ? Object.assign({}, found.row) : null;
  if (!row) {
    row = {
      id: uuid(),
      labId: state.currentLabId,
      sectionNumber: '5.3.3',
      title: 'Organizational Chart',
      contentType: 'chart',
      isStandard: true,
      syncedFromPrimary: false,
    };
  }
  row.labId = state.currentLabId;
  row.sectionNumber = '5.3.3';
  row.title = row.title || 'Organizational Chart';
  row.contentType = 'chart';
  row.content = content;
  row.lastRevisedBy = 'Organizational chart';
  row.lastRevisedAt = now();
  await repo.put('sections', row);
  await refreshAll();
  renderView();
}

window.r18_orgChartHide = async (id) => {
  const person = (state.users || []).find(u => String(u.id) === String(id));
  if (!person) return;
  if (!confirm('Remove ' + (person.name || 'this person') + ' from the organizational chart? They stay on the roster.')) return;
  const ids = orgChartConfig().hiddenIds.filter(x => x !== String(id));
  ids.push(String(id));
  try {
    await orgChartWrite({ hiddenIds: ids });
    toast('Removed from the chart');
  } catch (e) {
    toast('Could not update the chart.');
  }
};

window.r18_orgChartRestore = async (id) => {
  const ids = orgChartConfig().hiddenIds.filter(x => x !== String(id));
  try {
    await orgChartWrite({ hiddenIds: ids });
    toast('Put back on the chart');
  } catch (e) {
    toast('Could not update the chart.');
  }
};

window.r18_orgChartReset = async () => {
  if (!Object.keys(orgChartConfig().links).length) return;
  if (!confirm('Put everyone back where the roster places them? People removed from the chart stay off it.')) return;
  try {
    await orgChartWrite({ links: {} });
    toast('Chart reset');
  } catch (e) {
    toast('Could not update the chart.');
  }
};

window.r18_orgChartMove = async (draggedId, targetId, insert) => {
  const cfg = orgChartConfig();
  const shown = orgShownPeople(cfg.hiddenIds);
  const map = orgApplyMove(shown, cfg.links, draggedId, targetId, !!insert);
  if (!map) return;
  try {
    await orgChartWrite({ links: orgNextLinks(shown, cfg.links, map) });
    toast('Chart updated');
  } catch (e) {
    toast('Could not update the chart.');
  }
};

function renderRoster(lab, root) {
  if (state.rosterColumns == null || state.rosterPackReady !== true) {
    if (!state.rosterProbe) {
      state.rosterProbe = Promise.all([ensureRosterColumns(), ensureRosterPack()]).then(([ok]) => {
        state.rosterProbe = null;
        if (!ok && state.rosterColumns == null) state.rosterColumns = false;
        if (state.currentTab === 'roster') renderView();
      });
    }
    root.innerHTML = '<div class="r18-roster-intro">Loading roster…</div>';
    return;
  }
  const allowed = rosterAllowedSectionIds();
  const choices = rosterSectionChoices();
  const filter = state.rosterSection && (state.rosterSection === 'all' || choices.some(s => s.id === state.rosterSection))
    ? state.rosterSection
    : 'all';
  state.rosterSection = filter;
  const people = state.users
    .filter(u => u.active !== false)
    .filter(u => !allowed || allowed.includes(u.section))
    .slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  const sections = choices.filter(s => filter === 'all' || s.id === filter);
  const showUnassigned = !allowed && filter === 'all';
  const columnsReady = state.rosterColumns === true;
  const canAdd = rosterCanEditPerson(null);

  const pills = [{ id: 'all', label: 'All' }].concat(choices).map(s =>
    `<button type="button" class="${filter === s.id ? 'active' : ''}" onclick="r18_setRosterSection('${s.id}')">${escapeHtml(s.label)}</button>`
  ).join('');

  const banner = columnsReady ? '' : `
    <div class="r18-roster-note">
      Section, title, hire date, the LabTrak user link, and assigned equipment need one SQL update. Copy it, paste it into the Supabase SQL editor, and click Run. Once is enough.
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button type="button" class="btn btn-primary" onclick="r18_copyRosterSql()">Copy roster SQL</button>
        <button type="button" class="btn btn-ghost" onclick="r18_recheckRosterColumns()">Check again</button>
      </div>
      <pre id="r18RosterSql">${escapeHtml(ROSTER_SQL)}</pre>
    </div>`;

  const certsFor = (user) => {
    const rows = personMethodRows(user);
    if (rows.length) {
      const rank = { expired: 0, missing: 1, current: 2 };
      const ordered = rows.slice().sort((a, b) => (rank[a.statusKey] - rank[b.statusKey]) || String(a.code || '').localeCompare(String(b.code || '')));
      const shown = ordered.slice(0, 12);
      const more = ordered.length - shown.length;
      return `<div class="r18-cert-row">${shown.map(r => {
        const cls = r.statusKey === 'expired' ? ' expired' : (r.statusKey === 'missing' ? ' missing' : '');
        const label = r.code + (r.statusKey === 'expired' ? ' · expired' : (r.statusKey === 'missing' ? ' · missing' : ''));
        return `<button type="button" class="r18-cert${cls}" onclick="r18_openTrainingsModal('${user.id}')">${escapeHtml(label)}</button>`;
      }).join('')}${more > 0 ? `<button type="button" class="r18-cert" onclick="r18_openTrainingsModal('${user.id}')">+${more} more</button>` : ''}</div>`;
    }
    const legacy = state.trainings.filter(t => t.userId === user.id).slice().sort((a, b) => {
      const aRank = rosterCertState(a) === 'current' ? 0 : 1;
      const bRank = rosterCertState(b) === 'current' ? 0 : 1;
      return aRank - bRank || String(a.testMethod || '').localeCompare(String(b.testMethod || ''));
    });
    if (!legacy.length) {
      return `<button type="button" class="r18-cert-empty" onclick="r18_openTrainingsModal('${user.id}')">No methods on file</button>`;
    }
    const shown = legacy.slice(0, 12);
    const more = legacy.length - shown.length;
    return `<div class="r18-cert-row">${shown.map(t => {
      const expired = rosterCertState(t) === 'expired';
      const label = (t.testMethod || 'Method') + (expired ? ' · expired' : '');
      return `<button type="button" class="r18-cert${expired ? ' expired' : ''}" onclick="r18_openTrainingsModal('${user.id}')">${escapeHtml(label)}</button>`;
    }).join('')}${more > 0 ? `<button type="button" class="r18-cert" onclick="r18_openTrainingsModal('${user.id}')">+${more} more</button>` : ''}</div>`;
  };

  const card = (user) => {
    const service = rosterServiceLine(user);
    const roleName = roleLabel(user.role);
    const titleBits = user.title && user.title !== roleName ? (user.title + ' · ' + roleName) : (user.title || roleName);
    const canEdit = rosterCanEditPerson(user);
    const edit = canEdit
      ? `<button type="button" class="btn btn-ghost" onclick="r18_openUserModal('${user.id}')">Edit</button>`
      : '';
    const gearBtn = canEdit
      ? `<button type="button" class="btn btn-ghost" onclick="r18_openUserModal('${user.id}','','gear')">Assigned equipment</button>`
      : '';
    const flagged = rosterPersonFlagged(user);
    return `<article class="r18-roster-card${flagged ? ' flagged' : ''}" data-person="${escapeHtml(user.id)}">
      <div class="r18-roster-top">
        <div class="user-avatar">${initials(user.name)}</div>
        <div class="r18-roster-id">
          <button type="button" class="r18-roster-name" onclick="r18_openTrainingsModal('${user.id}')">${escapeHtml(user.name)}</button>
          ${titleBits ? `<div class="r18-roster-title">${escapeHtml(titleBits)}</div>` : ''}
        </div>
        ${edit}
      </div>
      <div class="r18-roster-service${service ? '' : ' missing'}">${service ? escapeHtml(service) : 'Hire date not set'}</div>
      ${rosterLabtrakLine(user)}
      ${rosterGearLine(user)}
      ${flagged ? '<div class="r18-roster-flag">Out of interval</div>' : ''}
      ${certsFor(user)}
      ${gearBtn}
    </article>`;
  };

  const block = (id, label, members) => `
    <section class="r18-roster-block" data-section="${escapeHtml(id)}">
      <h2>${escapeHtml(label)}</h2>
      <div class="r18-roster-count">${members.length === 1 ? '1 person' : members.length + ' people'}</div>
      ${members.length
        ? `<div class="r18-roster-grid">${members.map(card).join('')}</div>`
        : '<div class="r18-roster-count">No one assigned yet.</div>'}
    </section>`;

  const blocks = sections.map(s => {
    const members = people.filter(u => u.section === s.id);
    if (filter === 'all' && !members.length) return '';
    return block(s.id, s.label, members);
  }).join('');
  const unassigned = showUnassigned ? people.filter(u => !u.section) : [];
  const unassignedHtml = showUnassigned && unassigned.length
    ? block('unassigned', 'Unassigned', unassigned)
    : '';
  const empty = !people.length
    ? '<div class="stub-card">No one is on this roster yet. Add a person and set their section. Methods are recorded in Training &amp; Evals.</div>'
    : '';

  root.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-end;flex-wrap:wrap;">
      <div>
        <h1 class="r18-page-title">Roster</h1>
        <p class="r18-roster-intro">Current staff for ${escapeHtml(lab.name)}. Methods are the accredited AASHTO list from Training &amp; Evals (current, expired, or missing). A report only lists certs and equipment for the methods on that report.</p>
      </div>
      ${canAdd ? `<button type="button" class="btn btn-primary" onclick="r18_openUserModal('', '${filter !== 'all' ? filter : ''}')">Add person</button>` : ''}
    </div>
    ${banner}
    <div class="r18-section-pills">${pills}</div>
    ${empty || (blocks + unassignedHtml)}
  `;
}

/* ====================================================================
   TRAINING & EVALUATIONS
   ==================================================================== */
function renderTrainingEvals(lab, root) {
  const split = splitLabPeople();
  const active = split.roster;
  const selected = state.trainingSelectedUsers || [];
  const step = state.trainingStep || 1;
  const sub = state.trainingSubTab === 'methods' ? 'methods' : state.trainingSubTab === 'checklists' ? 'checklists' : 'people';
  const methodsReady = state.methodsColumns === true;
  const sqlBanner = methodsReady ? '' : `
    <div class="r18-roster-note">
      Accredited methods, training, and evaluations need one SQL update. In Settings, Programs, choose Copy R-18 SQL, paste it into the Supabase SQL editor, and click Run. Once is enough.
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
        <button type="button" class="btn btn-primary" onclick="copyR18Sql()">Copy R-18 SQL</button>
        <button type="button" class="btn btn-ghost" onclick="r18_recheckMethods()">Check again</button>
      </div>
    </div>`;
  const tabs = `
    <div class="border-b border-line mb-6 flex gap-1 flex-wrap">
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${sub === 'people' ? 'tab-active' : 'border-transparent ink-2'}" onclick="r18_setTrainingSubTab('people')">People</button>
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${sub === 'methods' ? 'tab-active' : 'border-transparent ink-2'}" onclick="r18_setTrainingSubTab('methods')">Accredited methods</button>
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${sub === 'checklists' ? 'tab-active' : 'border-transparent ink-2'}" onclick="r18_setTrainingSubTab('checklists')">Checklists</button>
    </div>`;

  if (sub === 'checklists') {
    root.innerHTML = `
      <h1 class="r18-page-title mb-2">Training & Evaluations</h1>
      <p class="r18-roster-intro">Check off each step on the iPad while the tech runs the test. Signing locks the record and it becomes the supporting document. No paper scan needed.</p>
      ${tabs}
      <div id="r18cl-mount"></div>`;
    if (window.R18ChecklistUI) window.R18ChecklistUI.renderTab(document.getElementById('r18cl-mount'));
    return;
  }

  if (sub === 'methods') {
    const all = (state.methods || []).slice().sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) || String(a.code || '').localeCompare(String(b.code || '')));
    const sections = (window.R18Methods && window.R18Methods.SECTIONS) || [];
    root.innerHTML = `
      <h1 class="r18-page-title mb-2">Training & Evaluations</h1>
      <p class="r18-roster-intro">AASHTO methods this lab is accredited for. Training and evaluations on People use this list. Certification on reports is current, expired, or missing for the methods on that report, and only the equipment linked to those methods.</p>
      ${tabs}
      ${sqlBanner}
      ${all.length ? `<table class="r18-method-table"><thead><tr><th>Method</th><th>Title</th><th>Section</th><th>Equipment</th><th></th></tr></thead><tbody>
        ${all.map(m => {
          const gear = (window.R18Methods && window.R18Methods.equipmentKindLabelsForCode)
            ? window.R18Methods.equipmentKindLabelsForCode(m.code)
            : [];
          return `
          <tr>
            <td><div class="font-medium ink">${escapeHtml(m.designation || m.code)}</div><div class="text-xs ink-3">${escapeHtml(m.code)}${m.active === false ? ' · off' : ''}</div></td>
            <td>${escapeHtml(m.title || '')}</td>
            <td>${escapeHtml((window.R18Methods && window.R18Methods.sectionLabel(m.section)) || m.section || '')}</td>
            <td class="text-xs ink-2">${gear.length ? escapeHtml(gear.join(', ')) : '—'}</td>
            <td>${m.active === false
              ? `<button class="btn btn-ghost text-xs" onclick="r18_setMethodActive('${m.id}', true)">Turn on</button>`
              : `<button class="btn btn-ghost text-xs" onclick="r18_setMethodActive('${m.id}', false)">Turn off</button>`}</td>
          </tr>`;
        }).join('')}
      </tbody></table>` : '<div class="stub-card">No accredited methods yet. Run Copy R-18 SQL, then open this tab again.</div>'}
      <div class="rule-thin" style="margin:18px 0;"></div>
      <div class="text-sm font-semibold ink mb-2">Add an accredited method</div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="label">Code</label><input class="input" id="m-code" placeholder="T-88" /></div>
        <div><label class="label">Designation</label><input class="input" id="m-designation" placeholder="AASHTO T 88" /></div>
        <div class="col-span-2"><label class="label">Title</label><input class="input" id="m-title" placeholder="Particle Size Analysis of Soils" /></div>
        <div><label class="label">Section</label>
          <select class="select" id="m-section">${sections.map(s => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join('')}</select>
        </div>
      </div>
      <div class="flex justify-end mt-4">
        <button class="btn btn-primary" onclick="r18_saveMethod()">Add method</button>
      </div>
    `;
    return;
  }

  if (step === 1) {
    root.innerHTML = `
      <h1 class="r18-page-title mb-2">Training & Evaluations</h1>
      <p class="r18-roster-intro">Record training and competency evaluations against the accredited AASHTO methods. Certification is current, expired, or missing — not a notes list.</p>
      ${tabs}
      ${sqlBanner}
      <div class="text-sm font-semibold ink mb-1">Select people</div>
      <div class="text-sm ink-2 mb-4">These are the roster cards, one row per person. Select one or more to add training or evaluations.</div>
      ${split.extras.length ? `<div class="r18-roster-note">This lab also has ${split.extras.length === 1 ? 'a name' : split.extras.length + ' names'} that ${split.extras.length === 1 ? 'is' : 'are'} not on the roster, so ${split.extras.length === 1 ? 'it is' : 'they are'} not listed here. Remove ${split.extras.length === 1 ? 'it' : 'them'} on the Org Chart.</div>` : ''}
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
        ${active.map(u => {
          const rows = personMethodRows(u);
          const sum = window.R18Methods ? window.R18Methods.certSummary(rows) : { current: 0, expired: 0, missing: rows.length };
          const sel = selected.includes(u.id);
          const subLine = rows.length
            ? `${sum.current} current · ${sum.expired} expired · ${sum.missing} missing`
            : 'No methods on file';
          return `
            <div class="r18-user-pick ${sel ? 'selected' : ''}" onclick="r18_toggleTrainingUser('${u.id}')">
              <input type="checkbox" ${sel ? 'checked' : ''} onclick="event.stopPropagation();r18_toggleTrainingUser('${u.id}')" style="pointer-events:none" />
              <div class="name">${escapeHtml(u.name)}</div>
              <div class="sub">${escapeHtml(subLine)}</div>
            </div>`;
        }).join('')}
      </div>
      <div class="flex justify-between items-center">
        <button class="btn btn-ghost" onclick="r18_openUserModal()">+ New User</button>
        <button class="btn btn-primary ${selected.length === 0 ? 'opacity-50' : ''}" ${selected.length === 0 ? 'disabled' : ''}
          onclick="r18_state.trainingStep=2; r18_renderView();">BEGIN</button>
      </div>
    `;
    return;
  }

  const picked = active.filter(u => selected.includes(u.id));
  root.innerHTML = `
    <h1 class="r18-page-title mb-2">Training & Evaluations</h1>
    ${tabs}
    ${sqlBanner}
    <div class="text-sm font-semibold ink mb-4">Trainings and evaluations for ${picked.length} person${picked.length === 1 ? '' : 's'}</div>
    <div class="space-y-2 mb-6">
      ${picked.map(u => {
        const rows = personMethodRows(u);
        const sum = window.R18Methods ? window.R18Methods.certSummary(rows) : { current: 0, expired: 0, missing: 0 };
        const line = rows.length
          ? `${sum.current} current · ${sum.expired} expired · ${sum.missing} missing`
          : 'No accredited methods on file';
        return `
        <div class="user-row">
          <div class="user-avatar">${initials(u.name)}</div>
          <div class="flex-1"><div class="text-sm font-medium ink">${escapeHtml(u.name)}</div>
          <div class="text-xs ink-2">${escapeHtml(line)}</div></div>
          <button class="btn btn-view" onclick="r18_openTrainingsModal('${u.id}')">TRAININGS</button>
        </div>`;
      }).join('')}
    </div>
    <button class="btn btn-ghost" onclick="r18_state.trainingStep=1; r18_renderView();"><i class="lti lti-arrow-left" aria-hidden="true"></i> Back to user selection</button>
  `;
}

window.r18_toggleTrainingUser = (userId) => {
  const sel = state.trainingSelectedUsers || [];
  const i = sel.indexOf(userId);
  if (i >= 0) sel.splice(i, 1); else sel.push(userId);
  state.trainingSelectedUsers = sel;
  renderView();
};

window.r18_setTrainingSubTab = (tab) => {
  state.trainingSubTab = tab === 'methods' || tab === 'checklists' ? tab : 'people';
  if (tab === 'people') state.trainingStep = 1;
  renderView();
};
window.r18_openMethodCatalog = () => {
  state.trainingSubTab = 'methods';
  state.currentTab = 'training-evals';
  if (typeof window.r18_openTab === 'function') window.r18_openTab('training-evals');
  else renderView();
};

window.r18_recheckMethods = async () => {
  state.methodsColumns = null;
  await loadMethodCatalog();
  renderView();
};

window.r18_saveMethod = async () => {
  const code = window.R18Methods ? window.R18Methods.normalizeCode(document.getElementById('m-code').value) : String(document.getElementById('m-code').value || '').trim().toUpperCase();
  if (!code) return toast('Method code required');
  const designation = document.getElementById('m-designation').value.trim() || ('AASHTO ' + code.replace('-', ' '));
  const title = document.getElementById('m-title').value.trim();
  const section = document.getElementById('m-section') ? document.getElementById('m-section').value : 'soil';
  const rec = {
    id: 'meth-' + String(state.currentLabId) + '-' + code,
    labId: state.currentLabId,
    code,
    designation,
    title,
    section,
    reportKeys: [],
    active: true,
    sortOrder: (state.methods || []).length + 1,
  };
  try {
    await repo.put('test_methods', rec);
  } catch (e) {
    state.methodsColumns = false;
    return toast('Could not save the method. Run Copy R-18 SQL once.');
  }
  state.methodsColumns = true;
  await refreshAll();
  state.trainingSubTab = 'methods';
  renderView();
  toast('Method added');
};

window.r18_setMethodActive = async (id, active) => {
  const method = (state.methods || []).find(m => m.id === id);
  if (!method) return;
  try {
    await repo.put('test_methods', Object.assign({}, method, { active: !!active }));
  } catch (e) {
    return toast('Could not update the method. Run Copy R-18 SQL once.');
  }
  await refreshAll();
  state.trainingSubTab = 'methods';
  renderView();
};

window.r18_methodKindChanged = () => {
  const kind = document.getElementById('t-kind');
  const wrap = document.getElementById('t-result-wrap');
  if (!kind || !wrap) return;
  wrap.style.display = kind.value === 'evaluation' ? '' : 'none';
};

const roleClass = (role) => role === 'primary_lab_manager' ? 'badge-primary' : (role === 'lab_manager' ? 'badge-active' : 'badge-secondary');
const roleLabel = (role) => ({ primary_lab_manager: 'Primary Lab Manager', lab_manager: 'Lab Manager', lab_technician: 'Lab Technician' }[role] || role);

window.r18_personTab = (tab) => {
  const which = tab === 'gear' ? 'gear' : 'profile';
  const profile = document.getElementById('u-profile');
  const gear = document.getElementById('u-gear');
  if (profile) profile.style.display = which === 'gear' ? 'none' : '';
  if (gear) gear.style.display = which === 'gear' ? '' : 'none';
  document.querySelectorAll('#r18-modal-root .r18-person-tabs button').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === which);
  });
};

window.r18_openUserModal = (id, presetSection, tab) => {
  const u = id ? state.users.find(x => x.id === id) : null;
  const isEdit = !!u;
  const choices = rosterSectionChoices();
  const selectedSection = u?.section || presetSection || '';
  const allowUnassigned = !rosterAllowedSectionIds();
  const sectionOptions = (allowUnassigned ? '<option value="">Unassigned</option>' : '') + choices.map(s =>
    `<option value="${s.id}" ${selectedSection === s.id ? 'selected' : ''}>${escapeHtml(s.label)}</option>`
  ).join('');
  const gearIds = rosterGearIds(u || {});
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">${isEdit ? 'Edit' : 'New'} User</h2>
      <div class="text-sm ink-2 mb-4">${isEdit ? 'Link the LabTrak login and the equipment this person uses. Methods stay under Trainings.' : 'Assign to the current lab. Methods are added from Trainings.'}</div>
      <div class="r18-person-tabs">
        <button type="button" data-tab="profile" class="active" onclick="r18_personTab('profile')">Profile</button>
        <button type="button" data-tab="gear" onclick="r18_personTab('gear')">Assigned equipment</button>
      </div>
      <div id="u-profile" class="grid gap-3">
        <div><label class="label">Full Name</label><input class="input" id="u-name" value="${escapeHtml(u?.name || '')}" placeholder="e.g. Jennifer Pinkerton" /></div>
        <div><label class="label">Email</label><input class="input" id="u-email" value="${escapeHtml(u?.email || '')}" placeholder="optional" /></div>
        <div><label class="label">Title</label><input class="input" id="u-title" value="${escapeHtml(u?.title || '')}" placeholder="Senior Lab Technician" /></div>
        <div><label class="label">Section</label>
          <select class="select" id="u-section">${sectionOptions}</select>
        </div>
        <div><label class="label">Hire date</label><input type="date" class="input" id="u-hire" value="${rosterHireInput(u?.hireDate)}" /></div>
        <div><label class="label">LabTrak user</label>
          <select class="select" id="u-labtrak">${rosterLabtrakOptions(u?.labtrakUserId || '')}</select>
        </div>
        <div><label class="label">Role</label>
          <select class="select" id="u-role">
            <option value="lab_technician" ${u?.role === 'lab_technician' ? 'selected' : ''}>Lab Technician</option>
            <option value="lab_manager" ${u?.role === 'lab_manager' ? 'selected' : ''}>Lab Manager</option>
            <option value="primary_lab_manager" ${u?.role === 'primary_lab_manager' ? 'selected' : ''}>Primary Lab Manager</option>
          </select>
        </div>
        <div><label class="label">Status</label>
          <select class="select" id="u-active">
            <option value="true" ${u?.active !== false ? 'selected' : ''}>Active</option>
            <option value="false" ${u?.active === false ? 'selected' : ''}>Inactive</option>
          </select>
        </div>
      </div>
      <div id="u-gear" style="display:none;">
        <div class="text-sm ink-2 mb-2">Check the equipment this person uses. Each piece is listed once for this lab. A report only prints the gear linked to the methods on that report.</div>
        <div class="r18-gear-list" id="u-gear-list">${rosterGearChecks(gearIds)}</div>
      </div>
      <div class="flex justify-between gap-2 mt-5">
        <div>${isEdit ? `<button class="btn btn-danger" onclick="r18_deleteUser('${u.id}')">Delete</button>` : ''}</div>
        <div class="flex gap-2">
          <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
          <button class="btn btn-primary" onclick="r18_saveUser('${u?.id || ''}')">${isEdit ? 'Save' : 'Add User'}</button>
        </div>
      </div>
    </div>
  `);
  window.r18_personTab(tab === 'gear' ? 'gear' : 'profile');
  rosterLabtrakUsers().then(rows => {
    const sel = document.getElementById('u-labtrak');
    if (!sel || sel.options.length > 1 || !(rows || []).length) return;
    sel.innerHTML = rosterLabtrakOptions(u?.labtrakUserId || '');
  }).catch(() => {});
  if (!(state.equipment || []).length && typeof repo !== 'undefined' && repo && typeof repo.query === 'function' && state.currentLabId) {
    repo.query('equipment', 'labId', state.currentLabId).then(rows => {
      state.equipment = rows || [];
      const box = document.getElementById('u-gear-list');
      if (box) box.innerHTML = rosterGearChecks(gearIds);
    }).catch(() => {});
  }
};

window.r18_saveUser = async (id) => {
  const existing = id ? state.users.find(u => u.id === id) : null;
  const name = document.getElementById('u-name').value.trim();
  if (!name) return toast('Name required');
  const hireRaw = document.getElementById('u-hire') ? document.getElementById('u-hire').value : '';
  const labtrakEl = document.getElementById('u-labtrak');
  const gearBoxes = Array.from(document.querySelectorAll('#u-gear-list input[name="u-gear"]'));
  const seenGear = {};
  const assignedEquipment = (gearBoxes.length
    ? gearBoxes.filter(el => el.checked).map(el => el.value)
    : rosterGearIds(existing || {})
  ).filter(id => {
    const k = String(id || '').trim();
    if (!k || seenGear[k]) return false;
    seenGear[k] = true;
    return true;
  });
  const user = {
    id: id || uuid(),
    labId: state.currentLabId,
    name,
    email: document.getElementById('u-email').value.trim(),
    title: document.getElementById('u-title') ? document.getElementById('u-title').value.trim() : (existing?.title || ''),
    section: document.getElementById('u-section') ? document.getElementById('u-section').value : (existing?.section || ''),
    hireDate: hireRaw || null,
    labtrakUserId: (labtrakEl ? labtrakEl.value : (existing?.labtrakUserId || '')) || null,
    assignedEquipment,
    role: document.getElementById('u-role').value,
    active: document.getElementById('u-active').value === 'true',
    createdAt: existing?.createdAt,
  };
  const ready = await ensureRosterColumns();
  const baseUser = Object.assign({}, user);
  delete baseUser.title;
  delete baseUser.section;
  delete baseUser.hireDate;
  delete baseUser.labtrakUserId;
  delete baseUser.assignedEquipment;
  try {
    if (ready) await repo.put('users', user);
    else await repo.put('users', baseUser);
  } catch (err) {
    const blob = JSON.stringify(err || {});
    if (!rosterColumnError.test(blob)) {
      toast('Could not save this person.');
      return;
    }
    state.rosterColumns = false;
    try { await repo.put('users', baseUser); }
    catch (e2) { toast('Could not save this person.'); return; }
  }
  closeModal();
  await refreshAll();
  renderView();
  if (!ready || state.rosterColumns === false) {
    toast('Saved the name. Run the roster SQL once, then edit this person to keep the section, LabTrak link, and equipment.');
    return;
  }
  toast(id ? 'User updated' : 'User added');
};

window.r18_deleteUser = async (id) => {
  const u = state.users.find(x => x.id === id);
  if (!u || !confirm(`Delete user "${u.name}" and all their training records?`)) return;
  const trainings = await repo.query('trainings', 'userId', id);
  for (const t of trainings) await repo.delete('trainings', t.id);
  await repo.delete('users', id);
  closeModal();
  await refreshAll();
  renderView();
  toast('User deleted');
};

window.r18_openTrainingsModal = async (userId) => {
  const user = state.users.find(u => u.id === userId);
  const trainings = (await repo.query('trainings', 'userId', userId)).sort((a, b) => new Date(b.completedDate || 0) - new Date(a.completedDate || 0));
  if (window.R18ChecklistUI) { try { await window.R18ChecklistUI.load(); } catch (e) {} }
  const methods = catalogMethods();
  const rows = personMethodRows(user);
  const methodOptions = methods.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.designation || m.code)}</option>`).join('');
  const matrix = rows.length ? `<table class="r18-method-table"><thead><tr><th>Method</th><th>Training</th><th>Evaluation</th><th>Status</th></tr></thead><tbody>
    ${rows.map(r => {
      const tr = r.training;
      const ev = r.evaluation;
      const trLine = tr ? `${fmtDateShort(tr.completedDate)}${tr.certifiedBy ? ' · ' + escapeHtml(tr.certifiedBy) : ''}` : '—';
      const evLine = ev ? `${fmtDateShort(ev.completedDate)}${ev.certifiedBy ? ' · ' + escapeHtml(ev.certifiedBy) : ''}${ev.result ? ' · ' + escapeHtml(ev.result) : ''}` : '—';
      return `<tr>
        <td><div class="font-medium ink">${escapeHtml(r.name)}</div><div class="text-xs ink-3">${escapeHtml(r.title || '')}</div></td>
        <td class="text-xs ink-2">${trLine}</td>
        <td class="text-xs ink-2">${evLine}</td>
        <td><span class="r18-method-st ${r.statusKey}">${escapeHtml(r.statusKey)}</span></td>
      </tr>`;
    }).join('')}
  </tbody></table>` : '<div class="text-sm ink-2 italic">No accredited methods on file. Add them under Accredited methods after Copy R-18 SQL.</div>';
  const records = trainings.length ? `<div class="text-sm font-semibold ink mt-4 mb-2">Records</div>
    ${trainings.map(t => {
      const days = daysFromNow(t.expiresDate);
      const expBadge = days == null ? '' : (days < 0 ? '<span class="badge badge-danger">expired</span>' : days < 60 ? `<span class="badge badge-warn">expires ${days}d</span>` : '<span class="badge badge-active">current</span>');
      const kind = String(t.kind || 'training');
      return `
        <div class="flex items-center justify-between p-3 bg-paper-2 rounded mb-2">
          <div class="flex-1 min-w-0">
            <div class="text-sm font-medium ink">${escapeHtml(t.testMethod || 'Method')} · ${escapeHtml(kind)}</div>
            <div class="text-xs ink-2 mt-0.5">Completed ${fmtDateShort(t.completedDate)}${t.certifiedBy ? ' · by ' + escapeHtml(t.certifiedBy) : ''}${t.expiresDate ? ' · expires ' + fmtDateShort(t.expiresDate) : ''}${t.result ? ' · ' + escapeHtml(t.result) : ''}</div>
          </div>
          <div class="flex items-center gap-2">${expBadge}${t.evaluationId
            ? `<button class="btn btn-view text-xs" onclick="r18cl_openEval('${t.evaluationId}')">Checklist</button>`
            : `<button class="btn btn-danger text-xs" onclick="r18_deleteTraining('${t.id}', '${userId}')">Del</button>`}</div>
        </div>`;
    }).join('')}` : '';
  showModal(`
    <div class="p-5">
      <div class="flex items-center gap-3 mb-4">
        <div class="user-avatar">${initials(user.name)}</div>
        <div>
          <h2 class="text-xl serif font-semibold ink">${escapeHtml(user.name)}</h2>
          <div class="text-sm ink-2">${roleLabel(user.role)} · accredited methods current, expired, or missing</div>
        </div>
      </div>
      ${matrix}
      ${records}
      ${window.R18ChecklistUI ? window.R18ChecklistUI.trainingsBlock(userId) : ''}
      <div class="rule-thin mb-4 mt-4"></div>
      <div class="text-sm font-semibold ink mb-2">Add training or evaluation</div>
      <div class="grid grid-cols-2 gap-3">
        <div class="col-span-2"><label class="label">Accredited method</label>
          <select class="select" id="t-method-id">${methodOptions || '<option value="">Run Copy R-18 SQL first</option>'}</select>
        </div>
        <div><label class="label">Kind</label>
          <select class="select" id="t-kind" onchange="r18_methodKindChanged()">
            <option value="training">Training</option>
            <option value="evaluation">Evaluation</option>
          </select>
        </div>
        <div id="t-result-wrap" style="display:none;"><label class="label">Result</label>
          <select class="select" id="t-result">
            <option value="pass">Pass</option>
            <option value="fail">Fail</option>
          </select>
        </div>
        <div><label class="label">Completed Date</label><input type="date" class="input" id="t-completed" /></div>
        <div><label class="label">Expires Date</label><input type="date" class="input" id="t-expires" /></div>
        <div class="col-span-2"><label class="label">Certified / evaluated by</label><input class="input" id="t-by" placeholder="Supervisor, AMRL, NICET" /></div>
      </div>
      <div class="flex justify-end gap-2 mt-4">
        <button class="btn btn-ghost" onclick="r18_closeModal()">Close</button>
        <button class="btn btn-primary" onclick="r18_saveTraining('${userId}')">Add record</button>
      </div>
    </div>
  `, { wide: true });
};

window.r18_saveTraining = async (userId) => {
  const methodId = document.getElementById('t-method-id') ? document.getElementById('t-method-id').value : '';
  const method = catalogMethods().find(m => String(m.id) === String(methodId));
  if (!method) return toast('Pick an accredited method');
  const kind = document.getElementById('t-kind') ? document.getElementById('t-kind').value : 'training';
  const resultEl = document.getElementById('t-result');
  const rec = {
    id: uuid(),
    userId,
    methodId: method.id,
    testMethod: method.designation || method.code,
    kind: kind === 'evaluation' ? 'evaluation' : 'training',
    result: kind === 'evaluation' && resultEl ? resultEl.value : '',
    completedDate: document.getElementById('t-completed').value ? new Date(document.getElementById('t-completed').value).toISOString() : null,
    expiresDate: document.getElementById('t-expires').value ? new Date(document.getElementById('t-expires').value).toISOString() : null,
    certifiedBy: document.getElementById('t-by').value.trim(),
    notes: '',
  };
  const base = Object.assign({}, rec);
  delete base.methodId;
  delete base.kind;
  delete base.result;
  try {
    if (state.methodsColumns === false) await repo.put('trainings', base);
    else await repo.put('trainings', rec);
  } catch (err) {
    const blob = JSON.stringify(err || {});
    if (!/method_id|PGRST204|schema cache/i.test(blob)) {
      toast('Could not save this record.');
      return;
    }
    state.methodsColumns = false;
    try { await repo.put('trainings', base); }
    catch (e2) { toast('Could not save this record. Run Copy R-18 SQL once.'); return; }
  }
  await refreshAll();
  window.r18_openTrainingsModal(userId);
  toast(kind === 'evaluation' ? 'Evaluation added' : 'Training added');
};

window.r18_deleteTraining = async (id, userId) => {
  await repo.delete('trainings', id);
  await refreshAll();
  window.r18_openTrainingsModal(userId);
  toast('Training removed');
};

/* ====================================================================
   REPORTS — six sub-tabs, each a simple list
   ==================================================================== */
const REPORT_TYPES = [
  { id: 'external_assessments', label: 'External Assessments' },
  { id: 'customer_complaints',  label: 'Customer Complaints' },
  { id: 'psp_reports',          label: 'PSP Reports' },
  { id: 'corrective_actions',   label: 'Corrective Actions' },
  { id: 'internal_audits',      label: 'Internal Audit Reports' },
  { id: 'management_reviews',   label: 'Management Reviews' },
];

function renderReports(lab, root) {
  const sub = state.reportSubtab;
  const statusF = state.reportStatusFilter;
  const allOfType = state.reports.filter(r => r.type === sub);
  const completed = allOfType.filter(r => (r.status || '').toLowerCase() === 'closed' || (r.status || '').toLowerCase() === 'complete' || (r.status || '').toLowerCase() === 'completed');
  const incomplete = allOfType.filter(r => !completed.includes(r));
  const filtered = (statusF === 'completed' ? completed : incomplete).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const subLabel = REPORT_TYPES.find(r => r.id === sub).label;

  root.innerHTML = `
    <div class="mb-6 flex items-center justify-between flex-wrap gap-3">
      <h1 class="r18-page-title">Reports</h1>
      <button class="btn btn-primary text-xs" onclick="r18_openReportModal()">+ New ${subLabel.replace(/s$/, '')}</button>
    </div>

    <div class="border-b border-line mb-4 flex gap-1 flex-wrap overflow-x-auto">
      ${REPORT_TYPES.map(rt => `
        <button class="px-4 py-2 text-sm font-medium border-b-2 whitespace-nowrap ${sub === rt.id ? 'tab-active' : 'border-transparent ink-2'}"
          onclick="r18_state.reportSubtab='${rt.id}'; r18_renderView();">${rt.label}</button>
      `).join('')}
    </div>

    <div class="border-b border-line mb-4 flex gap-1">
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${statusF === 'completed' ? 'tab-active' : 'border-transparent ink-2'}"
        onclick="r18_state.reportStatusFilter='completed'; r18_renderView();">Completed ${subLabel} (${completed.length})</button>
      <button class="px-4 py-2 text-sm font-medium border-b-2 ${statusF === 'incomplete' ? 'tab-active' : 'border-transparent ink-2'}"
        onclick="r18_state.reportStatusFilter='incomplete'; r18_renderView();">Incomplete ${subLabel} (${incomplete.length})</button>
    </div>

    ${filtered.length === 0 ? `<div class="p-12 text-center text-sm ink-2">None on file.</div>` : `
      <div class="card">
        ${filtered.map(r => `
          <div class="px-4 py-3 border-b border-line-2 last:border-0 hover:bg-paper-2 cursor-pointer flex items-center justify-between" onclick="r18_openReportModal('${r.id}')">
            <div class="flex-1 min-w-0">
              <div class="text-sm font-medium ink truncate">${escapeHtml(r.title)}</div>
              <div class="text-xs ink-3 mt-0.5">${fmtDateShort(r.date)}${r.status ? ' · ' + escapeHtml(r.status) : ''}</div>
            </div>
            <button class="btn btn-view text-xs" onclick="event.stopPropagation();r18_openReportModal('${r.id}')">VIEW</button>
          </div>
        `).join('')}
      </div>
    `}
  `;
}

window.r18_openReportModal = (id) => {
  const r = id ? state.reports.find(x => x.id === id) : null;
  const sub = state.reportSubtab;
  showModal(`
    <div class="p-5">
      <h2 class="text-xl serif font-semibold mb-1 ink">${id ? 'Edit' : 'New'} ${REPORT_TYPES.find(rt => rt.id === sub).label} Entry</h2>
      <div class="text-sm ink-2 mb-4">Recorded against ${escapeHtml(state.labs.find(l => l.id === state.currentLabId).name)}</div>
      <div class="grid gap-3">
        <div><label class="label">Title</label><input class="input" id="r-title" value="${escapeHtml(r?.title || '')}" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Date</label><input type="date" class="input" id="r-date" value="${fmtDateInput(r?.date)}" /></div>
          <div><label class="label">Status</label><input class="input" id="r-status" value="${escapeHtml(r?.status || '')}" placeholder="e.g. Open, Closed, Resolved" /></div>
        </div>
        <div><label class="label">Content / Notes</label><textarea class="textarea" id="r-content" rows="5">${escapeHtml(r?.content || '')}</textarea></div>
      </div>
      <div class="flex justify-between gap-2 mt-5">
        <div>${id ? `<button class="btn btn-danger" onclick="r18_deleteReport('${id}')">Delete</button>` : ''}</div>
        <div class="flex gap-2">
          <button class="btn btn-ghost" onclick="r18_closeModal()">Cancel</button>
          <button class="btn btn-primary" onclick="r18_saveReport('${id || ''}')">Save</button>
        </div>
      </div>
    </div>
  `);
};

window.r18_saveReport = async (id) => {
  const existing = id ? state.reports.find(r => r.id === id) : null;
  const rec = {
    id: id || uuid(),
    labId: state.currentLabId,
    type: state.reportSubtab,
    title: document.getElementById('r-title').value.trim(),
    date: document.getElementById('r-date').value ? new Date(document.getElementById('r-date').value).toISOString() : null,
    status: document.getElementById('r-status').value.trim(),
    content: document.getElementById('r-content').value,
    createdAt: existing?.createdAt,
  };
  if (!rec.title) return toast('Title required');
  await repo.put('reports', rec);
  closeModal();
  await refreshAll();
  renderView();
  toast('Report saved');
};

window.r18_deleteReport = async (id) => {
  if (!confirm('Delete this report entry?')) return;
  await repo.delete('reports', id);
  closeModal();
  await refreshAll();
  renderView();
  toast('Report deleted');
};

/* ---------- R18 BOOT / INIT ---------- */
let _r18_inited = false;
let _r18_initFlight = null;

window.r18Init = async function() {
  if (_r18_initFlight) return _r18_initFlight;
  let releaseFlight;
  const flight = new Promise((resolve) => { releaseFlight = resolve; });
  _r18_initFlight = flight;
  try {
  // Always paint the tab bar immediately so navigation is visible even while data loads.
  renderTabs();

  const _setContent = (html) => {
    const el = document.getElementById('r18-view-root');
    if (el) el.innerHTML = html;
    const ldg = document.getElementById('r18-loading-msg');
    if (ldg) ldg.style.display = 'none';
  };

  if (!db) {
    const hint = (typeof ccrlAssessor === 'function' && ccrlAssessor())
      ? 'R-18 is not connected yet. Ask a LabTrak administrator to connect the database.'
      : 'Connect Supabase in the setup screen first, then return here.';
    _setContent(
      '<div style="padding:64px;text-align:center;font-family:Inter,system-ui,sans-serif;color:#5a6a82;">' +
      '<div style="font-size:48px;margin-bottom:12px;">&#128274;</div>' +
      '<div style="font-size:16px;font-weight:600;color:#0f1d2e;margin-bottom:6px;">Supabase Not Connected</div>' +
      '<div style="font-size:13px;">' + hint + '</div>' +
      '</div>'
    );
    return;
  }

  if (!_r18_inited) {
    _r18_inited = true;
    try {
      await init();
      // Clear loading message (init calls renderView which replaces content)
      const ldg = document.getElementById('r18-loading-msg');
      if (ldg) ldg.style.display = 'none';
    } catch (e) {
      console.error('R18 init error:', e);
      const isTableMissing = e && (e.code === '42P01' || (e.message && e.message.includes('does not exist')));
      _setContent(
        '<div style="padding:48px 24px;max-width:640px;margin:0 auto;font-family:Inter,system-ui,sans-serif;">' +
        (isTableMissing
          ? '<div style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:24px;margin-bottom:20px;">' +
            '<div style="font-size:15px;font-weight:700;color:#92400e;margin-bottom:8px;">&#9888; Supabase Tables Not Found</div>' +
            '<div style="font-size:13px;color:#78350f;line-height:1.6;">The R-18 module requires 9 tables in Supabase (including r18_procedures and r18_procedure_records).<br>' +
            'Run <code>supabase/migrations/20260617_r18_procedures.sql</code> in your <strong>Supabase SQL Editor</strong>, then refresh and open R-18 again.</div>' +
            '</div>'
          : '<div style="background:#fee2e2;border:1px solid #ef4444;border-radius:8px;padding:24px;margin-bottom:20px;">' +
            '<div style="font-size:15px;font-weight:700;color:#b91c1c;margin-bottom:8px;">R-18 Init Error</div>' +
            '<div style="font-size:12px;color:#991b1b;font-family:monospace;">' + (e.message || String(e)) + '</div>' +
            '</div>'
        ) +
        '<button onclick="location.reload()" style="padding:8px 16px;background:#1e4d8c;color:white;border:none;border-radius:4px;cursor:pointer;font-size:13px;font-family:inherit;">Retry (after running SQL)</button>' +
        '</div>'
      );
      renderTabs();
      _r18_inited = false; // Allow retry
    }
  } else {
    try {
      await refreshAll();
      renderTabs();
      renderView();
    } catch(e) {
      console.warn('R18 refresh error:', e);
      renderTabs();
    }
  }
  } finally {
    releaseFlight();
    _r18_initFlight = null;
  }
};

window.r18_prepareCompliance = async () => {
  try {
    const [people, trainings, equipment, procedures, methods] = await Promise.all([
      repo.getAll('users'),
      repo.getAll('trainings'),
      repo.getAll('equipment'),
      repo.getAll('procedures'),
      repo.getAll('test_methods'),
    ]);
    state.allEquipment = equipment || [];
    state.allProcedures = procedures || [];
    const labtrakRows = await rosterLabtrakUsers();
    window.__r18Compliance = {
      people: people || [],
      trainings: trainings || [],
      equipment: equipment || [],
      procedures: (procedures || []).filter(p => p.active !== false),
      methods: (methods || []).filter(m => m && m.active !== false),
      labtrak: (labtrakRows || []).map(u => ({ id: u.id, name: u.name })),
    };
  } catch (e) {
    window.__r18Compliance = window.__r18Compliance || { people: [], trainings: [], equipment: [], procedures: [], methods: [], labtrak: [] };
  }
  return window.__r18Compliance;
};

/* Expose state and render helpers for onclick="" handlers */
window.r18_state = state;
window.r18_renderView = renderView;
window.r18_renderTabs = renderTabs;
window.r18_writeCaliperPdf = writeCaliperPdf;
window.r18_writeSievePdf = writeSievePdf;
window.r18_writeGroovePdf = writeGroovePdf;
window.r18_writeHydroPdf = writeHydroPdf;
window.r18_writeGlassPdf = writeGlassPdf;
window.r18_writePycPdf = writePycPdf;
window.r18_writeUnitWtPdf = writeUnitWtPdf;
window.r18_writeLaPdf = writeLaPdf;
window.r18_writeLaSpheresPdf = writeLaSpheresPdf;
window.r18_writeTampPdf = writeTampPdf;
window.r18_writeShakerPdf = writeShakerPdf;
window.r18_writeAggShakerPdf = writeAggShakerPdf;
window.r18_writeOvenPdf = writeOvenPdf;
window.r18_writeConePdf = writeConePdf;
// Test hook: the complete checks and pass/fail result of the shared log sheets (shk, oven, cone).
window.r18_lsCheck = (key, data) => ({ error: r18LsCompleteError(R18_LS[key], data), result: R18_LS[key].result(data) });
window.r18_builtinForms = () => R18_BUILTIN_FORMS.slice();
window.r18_procedureSheetKind = procedureSheetKind;
window.r18_procedureBuiltinFormKey = procedureBuiltinFormKey;
window.r18_applyBuiltinForm = applyBuiltinFormToProcedure;
window.r18_builtinFormPickerHtml = builtinFormPickerHtml;
window.r18_stripBuiltinFormMarker = stripBuiltinFormMarker;
window.r18_writeCustomPdf = writeCustomPdf;
window.r18PdfLoadLogo = r18PdfLoadLogo;
window.r18PdfResetLogoCache = r18PdfResetLogoCache;
window.r18PdfSetLogoCache = r18PdfSetLogoCache;

})(); // end R18 IIFE


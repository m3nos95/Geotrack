'use strict';
// Unit tests for per-source report email recipient policy and external-email audit.
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

(async () => {
  const modPath = pathToFileURL(path.join(__dirname, '..', 'supabase/functions/send-report-email/recipient-policy.js')).href;
  const {
    normalizeKey,
    parseEmailList,
    resolveSampleCompany,
    authorizeReportSend,
    findExternalProjectEmails,
  } = await import(modPath);

  const companies = [
    { id: 'c-am', name: 'Allan Myers', name_key: 'allan myers', active: true },
    { id: 'c-penn', name: 'Penn MD', name_key: 'penn md', active: true },
    { id: 'c-ellis', name: 'Ellis Farms', name_key: 'ellis farms', active: true },
  ];
  const companyMap = [
    { stockpile_key: 'allan myers - cedar hill', company_id: 'c-am' },
    { stockpile_key: 'allan myers - elk mills', company_id: 'c-am' },
    { stockpile_key: 'penn md', company_id: 'c-penn' },
    { stockpile_key: 'ellis farms', company_id: 'c-ellis' },
  ];
  const contacts = [
    { company_id: 'c-am', email: 'qc@allanmyers.example', active: true },
    { company_id: 'c-am', email: 'old@allanmyers.example', active: false },
    { company_id: 'c-penn', email: 'qc@pennmd.example', active: true },
  ];
  const labList = ['lab-results@agency.gov', 'qa@agency.gov'];
  const internalAllowed = [...labList, 'pm.les@agency.gov'];

  // 1. Sample resolution: aggregate uses supplied_by, soil uses source
  const amSample = { id: 's-1', test_category: 'aggregate', supplied_by: 'Allan Myers - Cedar Hill' };
  const resolvedAm = resolveSampleCompany(amSample, companyMap, companies);
  assert.strictEqual(resolvedAm.company.id, 'c-am');

  const soilSample = { id: 's-2', test_category: 'soil', source: 'Penn MD' };
  const resolvedPenn = resolveSampleCompany(soilSample, companyMap, companies);
  assert.strictEqual(resolvedPenn.company.id, 'c-penn');

  const unmappedSample = { id: 's-3', test_category: 'aggregate', supplied_by: 'Unknown Quarry' };
  const resolvedUnknown = resolveSampleCompany(unmappedSample, companyMap, companies);
  assert.strictEqual(resolvedUnknown.company, null);
  assert.strictEqual(resolvedUnknown.reason, 'unmapped_source');

  // 2. Allan Myers report can go to active Allan Myers contact + lab CC
  const okAm = authorizeReportSend({
    version: 'source',
    requestedTo: ['qc@allanmyers.example'],
    requestedCc: ['lab-results@agency.gov'],
    internalAllowed,
    company: resolvedAm.company,
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(okAm.ok, true);
  assert.deepStrictEqual(okAm.to, ['qc@allanmyers.example']);
  assert.deepStrictEqual(okAm.cc, ['lab-results@agency.gov']);

  // 3. Allan Myers report MUST NEVER go to a Penn MD contact (To or CC)
  const leakTo = authorizeReportSend({
    version: 'source',
    requestedTo: ['qc@allanmyers.example', 'qc@pennmd.example'],
    requestedCc: [],
    internalAllowed,
    company: resolvedAm.company,
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(leakTo.ok, false);
  assert.strictEqual(leakTo.status, 403);
  assert.strictEqual(leakTo.code, 'unauthorized_recipient');

  const leakCc = authorizeReportSend({
    version: 'source',
    requestedTo: ['qc@allanmyers.example'],
    requestedCc: ['qc@pennmd.example'],
    internalAllowed,
    company: resolvedAm.company,
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(leakCc.ok, false);
  assert.strictEqual(leakCc.status, 403);
  assert.strictEqual(leakCc.code, 'unauthorized_cc');

  // 4. Inactive contact rejected
  const inactiveRes = authorizeReportSend({
    version: 'source',
    requestedTo: ['old@allanmyers.example'],
    requestedCc: [],
    internalAllowed,
    company: resolvedAm.company,
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(inactiveRes.ok, false);
  assert.strictEqual(inactiveRes.status, 403);

  // 5. Unmapped sample blocked from source send, allowed for internal only
  const unmappedSource = authorizeReportSend({
    version: 'source',
    requestedTo: ['qc@allanmyers.example'],
    requestedCc: [],
    internalAllowed,
    company: resolvedUnknown.company,
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(unmappedSource.ok, false);
  assert.strictEqual(unmappedSource.status, 422);
  assert.strictEqual(unmappedSource.code, 'skipped_no_company');

  const unmappedInternal = authorizeReportSend({
    version: 'internal',
    requestedTo: ['lab-results@agency.gov', 'pm.les@agency.gov'],
    requestedCc: [],
    internalAllowed,
  });
  assert.strictEqual(unmappedInternal.ok, true);
  assert.deepStrictEqual(unmappedInternal.to, ['lab-results@agency.gov', 'pm.les@agency.gov']);

  // 6. Company with no contacts returns skipped_no_contact
  const noContact = authorizeReportSend({
    version: 'source',
    requestedTo: ['someone@ellis.example'],
    requestedCc: [],
    internalAllowed,
    company: companies[2],
    companyContacts: contacts,
    ccLabAllowed: labList,
  });
  assert.strictEqual(noContact.ok, false);
  assert.strictEqual(noContact.status, 422);
  assert.strictEqual(noContact.code, 'skipped_no_contact');

  // 7. Internal send rejects unauthorized external address
  const badInternal = authorizeReportSend({
    version: 'internal',
    requestedTo: ['lab-results@agency.gov', 'qc@allanmyers.example'],
    requestedCc: [],
    internalAllowed,
  });
  assert.strictEqual(badInternal.ok, false);
  assert.strictEqual(badInternal.status, 403);

  // 8. External project email audit flags non-agency addresses
  const flagged = findExternalProjectEmails([
    { id: 'p1', contract: 'T202601', road: 'SR 1', email_distribution: 'lab@agency.gov, qc@allanmyers.example, pm@agency.gov' },
    { id: 'p2', contract: 'T202602', road: 'SR 2', email_distribution: 'pennmd@pennmd.example' },
  ], ['agency.gov']);
  assert.strictEqual(flagged.length, 2);
  assert.strictEqual(flagged[0].email, 'qc@allanmyers.example');
  assert.strictEqual(flagged[1].email, 'pennmd@pennmd.example');

  assert.strictEqual(normalizeKey('  Allan   Myers - Cedar Hill '), 'allan myers - cedar hill');
  assert.deepStrictEqual(parseEmailList('A@b.com, a@b.com; bad, C@d.org'), ['a@b.com', 'c@d.org']);

  console.log('ok sos-per-source-email: all recipient-policy tests passed');
})().catch(err => { console.error(err); process.exit(1); });

// Pure recipient-authorization and company-resolution logic for per-source report emails.
// Imported by supabase/functions/send-report-email/index.ts (Deno) and js/sos-per-source-email.test.js (Node).

export function normalizeKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function parseEmailList(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[,;\n\r]+/);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const email = String(item || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue;
    if (seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

export function sampleSourceName(sample) {
  if (!sample) return '';
  const isAgg = sample.test_category === 'aggregate';
  const raw = isAgg
    ? (sample.supplied_by || sample.source || '')
    : (sample.source || sample.supplied_by || '');
  return String(raw || '').trim();
}

export function resolveSampleCompany(sample, companyMap, companies) {
  const rawSource = sampleSourceName(sample);
  if (!rawSource) {
    return { company: null, rawSource: '', stockpileKey: '', reason: 'no_source_on_sample' };
  }
  const stockpileKey = normalizeKey(rawSource);
  const activeCompanies = (companies || []).filter(c => c && c.active !== false);
  const byId = new Map(activeCompanies.map(c => [String(c.id), c]));

  // 1. Explicit pit/stockpile mapping
  const mapHit = (companyMap || []).find(m => m && normalizeKey(m.stockpile_key) === stockpileKey);
  if (mapHit && byId.has(String(mapHit.company_id))) {
    return { company: byId.get(String(mapHit.company_id)), rawSource, stockpileKey, reason: 'mapped' };
  }

  // 2. Direct match on company name_key
  const direct = activeCompanies.find(c => normalizeKey(c.name_key || c.name) === stockpileKey);
  if (direct) {
    return { company: direct, rawSource, stockpileKey, reason: 'direct_company' };
  }

  return { company: null, rawSource, stockpileKey, reason: 'unmapped_source' };
}

export function authorizeReportSend({
  version,
  requestedTo,
  requestedCc,
  internalAllowed,
  company,
  companyContacts,
  ccLabAllowed,
}) {
  if (version === 'internal') {
    const allowed = new Set(parseEmailList(internalAllowed));
    const to = parseEmailList(requestedTo);
    if (!to.length) {
      return { ok: false, status: 400, code: 'no_recipients', error: 'No internal recipients specified' };
    }
    const unauthorized = to.filter(e => !allowed.has(e));
    if (unauthorized.length) {
      return {
        ok: false,
        status: 403,
        code: 'unauthorized_recipient',
        error: 'Recipient not authorized for internal report distribution: ' + unauthorized.join(', '),
        unauthorized,
      };
    }
    return { ok: true, to, cc: [] };
  }

  if (version === 'source') {
    if (!company || !company.id) {
      return {
        ok: false,
        status: 422,
        code: 'skipped_no_company',
        error: 'No source company mapped for this sample',
      };
    }
    const activeContacts = parseEmailList(
      (companyContacts || [])
        .filter(c => c && c.active !== false && String(c.company_id) === String(company.id))
        .map(c => c.email)
    );
    if (!activeContacts.length) {
      return {
        ok: false,
        status: 422,
        code: 'skipped_no_contact',
        error: 'No active contacts on file for ' + (company.name || 'this company'),
      };
    }
    const allowedTo = new Set(activeContacts);
    const to = parseEmailList(requestedTo);
    if (!to.length) {
      return { ok: false, status: 400, code: 'no_recipients', error: 'No source recipients specified' };
    }
    const unauthorizedTo = to.filter(e => !allowedTo.has(e));
    if (unauthorizedTo.length) {
      return {
        ok: false,
        status: 403,
        code: 'unauthorized_recipient',
        error: 'Recipient does not belong to ' + (company.name || 'this company') + ': ' + unauthorizedTo.join(', '),
        unauthorized: unauthorizedTo,
      };
    }
    const allowedCc = new Set(parseEmailList(ccLabAllowed));
    const cc = parseEmailList(requestedCc);
    const unauthorizedCc = cc.filter(e => !allowedCc.has(e));
    if (unauthorizedCc.length) {
      return {
        ok: false,
        status: 403,
        code: 'unauthorized_cc',
        error: 'CC address is not on the internal lab distribution list: ' + unauthorizedCc.join(', '),
        unauthorized: unauthorizedCc,
      };
    }
    return { ok: true, to, cc };
  }

  return { ok: false, status: 400, code: 'invalid_version', error: 'Unknown report version: ' + String(version || '') };
}

export function findExternalProjectEmails(projects, internalDomains) {
  const allowedDomains = new Set(
    (internalDomains || [])
      .map(d => String(d || '').trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean)
  );
  const flagged = [];
  for (const p of (projects || [])) {
    if (!p || p.deleted_at || !p.email_distribution) continue;
    for (const email of parseEmailList(p.email_distribution)) {
      const domain = email.split('@')[1] || '';
      const isInternal = allowedDomains.size > 0
        ? (allowedDomains.has(domain) || domain.endsWith('.gov'))
        : domain.endsWith('.gov');
      if (!isInternal) {
        flagged.push({
          projectId: p.id || null,
          contract: p.contract || '',
          road: p.road || '',
          email,
        });
      }
    }
  }
  return flagged;
}

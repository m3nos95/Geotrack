// In-page Supabase stand-in for the R-18 checklist smoke test. Tables are arrays; the
// r18_eval_* RPCs mirror supabase/migrations/20261214_r18_eval_checklists.sql (the real
// rules are proven against Postgres separately). Test-only; never loaded by the app.
(() => {
  const T = window.__r18clTables = window.__r18clTables || {};
  const tbl = n => (T[n] = T[n] || []);
  let n = 0; const id = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
  const now = () => window.__r18clNow || '2026-12-11T15:04:00.000Z';
  const audit = (eid, action, detail) => tbl('r18_evaluation_audit').push({ id: tbl('r18_evaluation_audit').length + 1, evaluation_id: eid, action, actor_name: (window.currentUser && currentUser.name) || 'test', at: now(), detail: detail || {} });
  function q(name) {
    const f = []; let ord = null, lim = null, op = 'select', payload = null, single = false;
    const run = () => {
      if (window.__r18clFail) return { data: null, error: { message: 'TypeError: Failed to fetch' } };
      const rows = tbl(name);
      const hit = r => f.every(([c, v]) => v === null ? (r[c] === null || r[c] === undefined) : String(r[c]) === String(v));
      const role = () => (typeof currentUser !== 'undefined' && currentUser ? currentUser.role : '');
      const adminish = () => role() === 'admin' || role() === 'section_admin';
      if (op === 'update') {
        const out = [];
        rows.forEach(r => { if (hit(r)) {
          if (name === 'r18_evaluations' && r.status !== 'draft') return;
          Object.assign(r, payload, { updated_at: now() }); out.push(r);
        } });
        return { data: JSON.parse(JSON.stringify(out)), error: null };
      }
      if (op === 'upsert' || op === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const out = list.map(p => {
          const row = Object.assign({}, p);
          if (name === 'r18_inhouse_methods') {
            const role = typeof currentUser !== 'undefined' && currentUser ? currentUser.role : '';
            if (role !== 'admin' && role !== 'section_admin') return { error: { message: 'new row violates row-level security policy for table "r18_inhouse_methods"' } };
            if (!row.id) { const ex = rows.find(r => r.lab_id === row.lab_id && r.method_code === row.method_code); if (ex) row.id = ex.id; }
          }
          if (name === 'r18_test_methods' || name === 'r18_catalog_sync_log') {
            if (!adminish() && !(name === 'r18_test_methods' && role() === 'lab')) return { error: { message: 'new row violates row-level security policy for table "' + name + '"' } };
          }
          if (name === 'r18_test_methods') {
            if (rows.some(r => r.id === row.id || (r.lab_id === row.lab_id && r.code === row.code))) return { error: { message: 'duplicate key value violates unique constraint', code: '23505' } };
          }
          if (name === 'r18_catalog_sync_log') { row.actor_name = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'test'; row.at = now(); }
          if (!row.id) row.id = id();
          const i = rows.findIndex(r => r.id === row.id);
          if (name === 'r18_evaluations' && i >= 0 && rows[i].status !== 'draft') return { error: { message: 'r18cl: this evaluation is signed and locked.' } };
          if (i >= 0) { rows[i] = Object.assign(rows[i], row, { updated_at: now() }); if (name === 'r18_evaluations') audit(row.id, 'edit_draft'); return rows[i]; }
          row.created_at = row.created_at || now(); row.updated_at = now();
          if (name === 'r18_evaluations') { row.status = 'draft'; row.revision = row.revision || 1; audit(row.id, 'create'); }
          rows.push(row); return row;
        });
        const err = out.find(o => o && o.error); return err ? { data: null, error: err.error } : { data: out, error: null };
      }
      if (op === 'delete') { const keep = rows.filter(r => !hit(r)); T[name] = keep; return { data: null, error: null }; }
      let out = rows.filter(hit);
      if (ord) out = out.slice().sort((a, b) => String(a[ord.c] ?? '').localeCompare(String(b[ord.c] ?? '')) * (ord.asc ? 1 : -1));
      if (lim != null) out = out.slice(0, lim);
      out = JSON.parse(JSON.stringify(out));
      return { data: single ? (out[0] || null) : out, error: null };
    };
    const b = {
      select() { return b; }, eq(c, v) { f.push([c, v]); return b; }, is(c, v) { f.push([c, v === null ? null : v]); return b; }, order(c, o) { ord = { c, asc: !o || o.ascending !== false }; return b; },
      limit(x) { lim = x; return b; }, maybeSingle() { single = true; return b; }, single() { single = true; return b; },
      upsert(p) { op = 'upsert'; payload = p; return b; }, insert(p) { op = 'insert'; payload = p; return b; },
      update(p) { op = 'update'; payload = p; return b; }, delete() { op = 'delete'; return b; },
      then(res, rej) { try { return Promise.resolve(run()).then(res, rej); } catch (e) { return Promise.reject(e).then(res, rej); } }
    };
    return b;
  }
  const evs = () => tbl('r18_evaluations');
  const rpc = async (fn, a) => {
    const e = evs().find(x => x.id === a.p_id);
    const err = m => ({ data: null, error: { message: 'r18cl: ' + m } });
    if (fn === 'r18_eval_sign') {
      if (!e || e.status !== 'draft') return err('already signed.');
      const bad = e.steps.filter(s => !['pass', 'fail', 'na'].includes(s.result)).length;
      if (bad) return err(bad + ' step(s) still need pass, fail, or N/A.');
      if (e.steps.some(s => s.result === 'fail') && e.overall === 'pass') return err('a failed step means the overall result is fail.');
      e.status = 'signed'; e.signed_at = now();
      e.next_due = e.overall === 'pass' ? (e.next_due || R18Checklists.addMonths(e.eval_date, e.template_snapshot.interval_months || 24)) : null;
      e.evaluator_signature = Object.assign({}, a.p_signature, { signed_at: now() });
      e.content_hash = 'c0ffee'.repeat(10) + 'beef';
      if (e.revision_of) { const o = evs().find(x => x.id === e.revision_of); if (o) { o.status = 'superseded'; o.superseded_by = e.id; audit(o.id, 'supersede'); } }
      audit(e.id, 'sign'); return { data: [JSON.parse(JSON.stringify(e))], error: null };
    }
    if (fn === 'r18_eval_acknowledge') { e.tech_ack = Object.assign({}, a.p_ack, { how: 'own_login', acked_at: now() }); audit(e.id, 'acknowledge'); return { data: [e], error: null }; }
    if (fn === 'r18_eval_revise') {
      const nid = id(); evs().push(Object.assign(JSON.parse(JSON.stringify(e)), { id: nid, status: 'draft', revision: e.revision + 1, revision_of: e.id, revision_reason: a.p_reason, evaluator_signature: null, signed_at: null, content_hash: null, tech_ack: null }));
      audit(nid, 'revise'); return { data: nid, error: null };
    }
    if (fn === 'r18_eval_link_training') { e.training_id = a.p_training_id; audit(e.id, 'link_training'); return { data: null, error: null }; }
    return err('unknown rpc ' + fn);
  };
  window.__r18clMockDb = { from: q, rpc, auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
})();

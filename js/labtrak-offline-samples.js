/**
 * Offline LabTrak sample and concrete drafts.
 * A field tech can save a new sample or cylinder set with no cell. The draft
 * stays on this device until a successful push to Supabase. The tech types the
 * sample number or Set ID on create; that number stays on the draft. Push uses
 * the typed number and does not invent one if they left it empty. A collision
 * in the lab keeps the draft. Queued drafts are not the live lab list.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LabTrakOfflineSamples = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const SAMPLE_NUMBER_TABLES = { samples: true, field_tests: true };
  const SET_NUMBER_TABLES = { concrete_sets: true };
  const CONCRETE_SET_ID_RE = /^CON-/i;

  function newId() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    } catch (e) { /* fall through */ }
    let bytes;
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
      }
    } catch (e2) { bytes = null; }
    if (!bytes) {
      bytes = [];
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [];
    for (let i = 0; i < 16; i++) hex.push(('0' + bytes[i].toString(16)).slice(-2));
    return (
      hex.slice(0, 4).join('') + '-' +
      hex.slice(4, 6).join('') + '-' +
      hex.slice(6, 8).join('') + '-' +
      hex.slice(8, 10).join('') + '-' +
      hex.slice(10, 16).join('')
    );
  }

  function isStableId(id) {
    return UUID_RE.test(String(id || '').trim());
  }

  function isTempId(id) {
    const s = String(id || '');
    return s.indexOf('OFFLINE_') === 0 || s.indexOf('id_') === 0;
  }

  function shouldQueueWrite(opts) {
    opts = opts || {};
    if (opts.online === false) return true;
    if (!opts.dbReady) return true;
    if (opts.networkFailed) return true;
    return false;
  }

  function hasSampleNumber(row) {
    if (!row) return false;
    const n = row.test_no;
    if (n == null) return false;
    return String(n).trim() !== '';
  }

  function sampleNumberLabel(row) {
    if (!hasSampleNumber(row)) return '';
    return String(row.test_no).trim();
  }

  function isDraftRow(row) {
    if (!row) return false;
    if (row._offline || row._awaiting_test_no || row._awaiting_set_no) return true;
    return false;
  }

  function usesLabSampleNumber(table) {
    return !!SAMPLE_NUMBER_TABLES[table];
  }

  function usesSetNumber(table) {
    return !!SET_NUMBER_TABLES[table];
  }

  function hasSetNumber(row) {
    if (!row) return false;
    const n = row.setNo != null ? row.setNo : row.set_no;
    if (n == null) return false;
    return String(n).trim() !== '';
  }

  function setNumberLabel(row) {
    if (hasSetNumber(row)) return String(row.setNo != null ? row.setNo : row.set_no).trim();
    const id = String(row && row.id || '').trim();
    if (CONCRETE_SET_ID_RE.test(id)) return id;
    return '';
  }

  function stripQueuedSampleNumber(payload) {
    const next = Object.assign({}, payload || {});
    next._offline = true;
    return next;
  }

  function duplicateNumberError(kind, number) {
    const n = String(number || '').trim();
    const label = kind === 'set' ? 'Set ID' : 'Sample number';
    const err = new Error(n
      ? (label + ' ' + n + ' is already in the lab. This draft stayed on this device — change the number and try again.')
      : (label + ' is already in the lab. This draft stayed on this device — change the number and try again.'));
    err._labtrakDuplicateNumber = n;
    err._labtrakDuplicateKind = kind === 'set' ? 'set' : 'sample';
    return err;
  }

  function prepareQueuedInsert(table, payload, opts) {
    opts = opts || {};
    const body = Object.assign({}, payload || {});
    const existing = body.id;
    if (!isStableId(existing)) body.id = (opts.id || newId());
    if (usesLabSampleNumber(table)) {
      body._offline = true;
      if (hasSampleNumber(body)) body.test_no = sampleNumberLabel(body);
      else delete body.test_no;
    }
    if (usesSetNumber(table)) {
      body._offline = true;
      if (hasSetNumber(body)) body.setNo = setNumberLabel(body);
      else {
        delete body.setNo;
        delete body.set_no;
      }
    }
    if (opts.group) body._draft_group = opts.group;
    return body;
  }

  function preparePushInsert(payload, assignedTestNo) {
    const body = Object.assign({}, payload || {});
    delete body._offline;
    delete body._awaiting_test_no;
    delete body._awaiting_set_no;
    delete body._fc_table;
    delete body._fc_intent;
    delete body._draft_group;
    if (!isStableId(body.id)) delete body.id;
    if (assignedTestNo != null && String(assignedTestNo).trim() !== '') {
      body.test_no = String(assignedTestNo).trim();
    } else {
      delete body.test_no;
    }
    return body;
  }

  function preparePushConcreteInsert(payload, assignedSetNo) {
    const body = Object.assign({}, payload || {});
    delete body._offline;
    delete body._awaiting_test_no;
    delete body._awaiting_set_no;
    delete body._draft_group;
    if (!isStableId(body.id) && !CONCRETE_SET_ID_RE.test(String(body.id || ''))) delete body.id;
    if (assignedSetNo != null && String(assignedSetNo).trim() !== '') {
      body.setNo = String(assignedSetNo).trim();
    } else {
      delete body.setNo;
    }
    return body;
  }

  function keepIdOnPush(id) {
    return isStableId(id);
  }

  function isDraftInsert(op) {
    if (!op || op.op !== 'insert') return false;
    const p = op.payload || {};
    if (usesSetNumber(op.table)) {
      if (p._offline || p._awaiting_set_no) return true;
      if (isTempId(op.tempId || op.matchId || p.id)) return true;
      if (hasSetNumber(p) || CONCRETE_SET_ID_RE.test(String(p.id || ''))) return false;
      return true;
    }
    if (!usesLabSampleNumber(op.table)) return false;
    if (p._offline || p._awaiting_test_no) return true;
    if (isTempId(op.tempId || op.matchId || p.id)) return true;
    return !hasSampleNumber(p);
  }

  function draftIdsFromQueue(ops) {
    const ids = new Set();
    (ops || []).forEach(function (op) {
      if (!isDraftInsert(op)) return;
      const p = op.payload || {};
      [p.id, op.tempId, op.matchId].forEach(function (id) {
        if (id) ids.add(String(id));
      });
    });
    return ids;
  }

  function pendingLiveUpserts(ops, table) {
    const want = table || 'samples';
    const draftIds = draftIdsFromQueue(ops);
    const map = {};
    (ops || []).forEach(function (op) {
      if (!op || op.table !== want || op.op === 'delete' || !op.payload) return;
      if (op.op === 'insert') return;
      const id = op.payload.id || op.matchId;
      if (!id || draftIds.has(String(id)) || isTempId(id)) return;
      if (isDraftRow(op.payload)) return;
      map[id] = op.payload;
    });
    return map;
  }

  function queuedDraftRows(ops, table) {
    const want = table || 'samples';
    return (ops || []).filter(function (op) {
      return op && op.op === 'insert' && op.table === want && isDraftInsert(op);
    }).map(function (op) {
      const row = Object.assign({}, op.payload || {});
      row.id = row.id || op.tempId || op.matchId;
      row._queued_at = op._queued_at;
      row._draft_group = row._draft_group || op.group;
      return row;
    });
  }

  function applyPushedSampleNumber(localRow, pushedRow) {
    const next = Object.assign({}, localRow || {});
    const remote = pushedRow || {};
    if (remote.id) next.id = remote.id;
    if (hasSampleNumber(remote)) next.test_no = sampleNumberLabel(remote);
    else delete next.test_no;
    delete next._offline;
    delete next._awaiting_test_no;
    delete next._awaiting_set_no;
    return next;
  }

  function applyPushedSetNumber(localRow, pushedRow) {
    const next = Object.assign({}, localRow || {});
    const remote = pushedRow || {};
    if (remote.id) next.id = remote.id;
    if (hasSetNumber(remote)) next.setNo = setNumberLabel(remote);
    else if (remote.setNo) next.setNo = String(remote.setNo).trim();
    else delete next.setNo;
    delete next._offline;
    delete next._awaiting_set_no;
    delete next._awaiting_test_no;
    return next;
  }

  function numberForDraftGroup(group, assignedByGroup, nextNumber) {
    const key = String(group || '');
    if (key && assignedByGroup && assignedByGroup[key]) return assignedByGroup[key];
    const n = nextNumber == null ? '' : String(nextNumber);
    if (key && assignedByGroup && n) assignedByGroup[key] = n;
    return n;
  }

  function liveListExcludesDrafts(rows) {
    return (rows || []).filter(function (row) { return !isDraftRow(row); });
  }

  return {
    newId: newId,
    isStableId: isStableId,
    isTempId: isTempId,
    shouldQueueWrite: shouldQueueWrite,
    hasSampleNumber: hasSampleNumber,
    sampleNumberLabel: sampleNumberLabel,
    hasSetNumber: hasSetNumber,
    setNumberLabel: setNumberLabel,
    isDraftRow: isDraftRow,
    usesLabSampleNumber: usesLabSampleNumber,
    usesSetNumber: usesSetNumber,
    stripQueuedSampleNumber: stripQueuedSampleNumber,
    duplicateNumberError: duplicateNumberError,
    prepareQueuedInsert: prepareQueuedInsert,
    preparePushInsert: preparePushInsert,
    preparePushConcreteInsert: preparePushConcreteInsert,
    keepIdOnPush: keepIdOnPush,
    isDraftInsert: isDraftInsert,
    draftIdsFromQueue: draftIdsFromQueue,
    pendingLiveUpserts: pendingLiveUpserts,
    queuedDraftRows: queuedDraftRows,
    applyPushedSampleNumber: applyPushedSampleNumber,
    applyPushedSetNumber: applyPushedSetNumber,
    numberForDraftGroup: numberForDraftGroup,
    liveListExcludesDrafts: liveListExcludesDrafts
  };
});

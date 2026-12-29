const CONTRAK_SOS_PAGE = 1000;
const CONTRAK_SOS_PAGE_MIN = 20;
function contrakSosRangeNotAllowed(err) {
  const msg = String((err && (err.message || err.details || err.code || err)) || '');
  return /PGRST103|416|not satisfiable|max.rows|requested range|range header/i.test(msg);
}
async function fetchAllContrakSosRows(makeQuery, pageSize, orderCol) {
  let size = pageSize || CONTRAK_SOS_PAGE;
  const col = orderCol || 'id';
  const rows = [];
  const seen = new Set();
  let from = 0;
  while (from < 500000) {
    let res;
    try {
      res = await makeQuery().order(col, { ascending: true }).range(from, from + size - 1);
    } catch (err) {
      if (contrakSosRangeNotAllowed(err) && size > CONTRAK_SOS_PAGE_MIN) {
        size = Math.max(CONTRAK_SOS_PAGE_MIN, Math.floor(size / 2));
        continue;
      }
      throw err;
    }
    if (res.error) {
      if (contrakSosRangeNotAllowed(res.error) && size > CONTRAK_SOS_PAGE_MIN) {
        size = Math.max(CONTRAK_SOS_PAGE_MIN, Math.floor(size / 2));
        continue;
      }
      throw res.error;
    }
    const batch = res.data || [];
    if (!batch.length) break;
    const key = (batch[0] && batch[0].id != null) ? 'id' : ((batch[0] && batch[0].user_id != null) ? 'user_id' : col);
    if (batch[0] && batch[0][key] != null) {
      let added = 0;
      batch.forEach(row => {
        if (!row || row[key] == null || seen.has(row[key])) return;
        seen.add(row[key]);
        rows.push(row);
        added++;
      });
      if (!added) break;
    } else {
      rows.push(...batch);
    }
    from += batch.length;
  }
  return rows;
}

const CONTRAK_ACCESS_KEY = 'labtrak_contrak_access';
const CONTRAK_SQL = `-- ConTrak + Source of Supply source of truth. Run once in the Supabase SQL editor.
-- ConTrak books/access and Source of Supply letters/workspace/projects live here.
-- This is the only copy that counts for every device and every LabTrak login.
-- Browser storage is only a cache. If this database is unreachable, ConTrak and
-- Source of Supply show an error instead of treating the device cache as the
-- working list.
-- Adds created_by / updated_by / updated_at where they were missing.
-- Auth and RLS stay LabTrak: labtrak_sb_url / labtrak_sb_anon_key, st_current_role().
-- BoreLog tables are not changed here. GeoTrak ~4GB reference layers stay on Google Drive.
-- Safe to run again. Existing rows are kept.

CREATE OR REPLACE FUNCTION public.st_current_role()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT role FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION public.st_current_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.st_app_user_id()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT app_user_id FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.st_profile_name()
RETURNS TEXT
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT display_name FROM public.st_user_profiles
  WHERE auth_user_id = auth.uid() AND active = TRUE
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.project_visible_to_current_pm(manager TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() = 'pm'
    AND manager IS NOT NULL
    AND btrim(manager) <> ''
    AND (
      manager = public.st_app_user_id()
      OR lower(btrim(manager)) = lower(btrim(COALESCE(public.st_profile_name(), '')))
    )
$$;

GRANT EXECUTE ON FUNCTION public.st_app_user_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.st_profile_name() TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_visible_to_current_pm(TEXT) TO authenticated;

CREATE TABLE IF NOT EXISTS public.contrak_access (
  user_id TEXT PRIMARY KEY,
  contrak_role TEXT NOT NULL DEFAULT 'none',
  contrak_scope TEXT NOT NULL DEFAULT 'own',
  view_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.contrak_books (
  user_id TEXT PRIMARY KEY,
  state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.contrak_access
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.contrak_books
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.sos_letters (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract     TEXT NOT NULL,
  title        TEXT NOT NULL DEFAULT '',
  contractor   TEXT NOT NULL DEFAULT '',
  district     TEXT NOT NULL DEFAULT '',
  contact      TEXT NOT NULL DEFAULT '',
  letter_date  DATE,
  doc_kind     TEXT NOT NULL DEFAULT '',
  revision     INTEGER,
  sources      JSONB NOT NULL DEFAULT '[]'::jsonb,
  cc           JSONB NOT NULL DEFAULT '[]'::jsonb,
  letter_text  TEXT NOT NULL DEFAULT '',
  letter_html  TEXT NOT NULL DEFAULT '',
  saved_by     TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT '',
  updated_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);

ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.sos_letters
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS public.labtrak_shared (
  id          TEXT PRIMARY KEY,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by  TEXT NOT NULL DEFAULT ''
);

ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS created_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS updated_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.labtrak_shared
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_sos_letters_contract ON public.sos_letters (contract);
CREATE INDEX IF NOT EXISTS idx_sos_letters_created ON public.sos_letters (created_at DESC);

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_contrak_access_updated_at ON public.contrak_access';
    EXECUTE 'CREATE TRIGGER trg_contrak_access_updated_at BEFORE UPDATE ON public.contrak_access FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_contrak_books_updated_at ON public.contrak_books';
    EXECUTE 'CREATE TRIGGER trg_contrak_books_updated_at BEFORE UPDATE ON public.contrak_books FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_sos_letters_updated_at ON public.sos_letters';
    EXECUTE 'CREATE TRIGGER trg_sos_letters_updated_at BEFORE UPDATE ON public.sos_letters FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
    EXECUTE 'DROP TRIGGER IF EXISTS trg_labtrak_shared_updated_at ON public.labtrak_shared';
    EXECUTE 'CREATE TRIGGER trg_labtrak_shared_updated_at BEFORE UPDATE ON public.labtrak_shared FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()';
  END IF;
END $$;

ALTER TABLE public.contrak_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contrak_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sos_letters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.labtrak_shared ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.contrak_can_read_user(target TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR (target IS NOT NULL AND target = public.st_app_user_id())
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND (
            a.contrak_role = 'admin'
            OR a.contrak_scope = 'all'
            OR jsonb_exists(COALESCE(a.view_ids, '[]'::jsonb), target)
          )
      )
    )
$$;

CREATE OR REPLACE FUNCTION public.contrak_can_write_access()
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND a.contrak_role = 'admin'
      )
    )
$$;

CREATE OR REPLACE FUNCTION public.contrak_can_write_book(target TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (
      public.st_is_admin()
      OR target = public.st_app_user_id()
      OR EXISTS (
        SELECT 1 FROM public.contrak_access AS a
        WHERE a.user_id = public.st_app_user_id()
          AND a.contrak_role = 'admin'
      )
    )
$$;

DROP POLICY IF EXISTS "contrak_access_all" ON public.contrak_access;
DROP POLICY IF EXISTS "contrak_books_all" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_access read" ON public.contrak_access;
DROP POLICY IF EXISTS "contrak_access write" ON public.contrak_access;
CREATE POLICY "contrak_access read" ON public.contrak_access
  FOR SELECT TO authenticated USING (public.contrak_can_read_user(user_id));
CREATE POLICY "contrak_access write" ON public.contrak_access
  FOR ALL TO authenticated
  USING (public.contrak_can_write_access())
  WITH CHECK (public.contrak_can_write_access());

DROP POLICY IF EXISTS "contrak_books read" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_books insert" ON public.contrak_books;
DROP POLICY IF EXISTS "contrak_books update" ON public.contrak_books;
CREATE POLICY "contrak_books read" ON public.contrak_books
  FOR SELECT TO authenticated USING (public.contrak_can_read_user(user_id));
CREATE POLICY "contrak_books insert" ON public.contrak_books
  FOR INSERT TO authenticated WITH CHECK (public.contrak_can_write_book(user_id));
CREATE POLICY "contrak_books update" ON public.contrak_books
  FOR UPDATE TO authenticated
  USING (public.contrak_can_write_book(user_id))
  WITH CHECK (public.contrak_can_write_book(user_id));

DROP POLICY IF EXISTS "sos_letters staff read" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff insert" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters staff update" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters office insert" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters office update" ON public.sos_letters;
DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
DROP POLICY IF EXISTS "labtrak_sos_letters_all" ON public.sos_letters;
CREATE POLICY "sos_letters staff read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
  );
CREATE POLICY "sos_letters office insert" ON public.sos_letters
  FOR INSERT TO authenticated WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'));
CREATE POLICY "sos_letters office update" ON public.sos_letters
  FOR UPDATE TO authenticated
  USING (public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  WITH CHECK (public.st_current_role() IN ('admin', 'section_admin', 'lab'));

CREATE OR REPLACE FUNCTION public.contract_key(c TEXT)
RETURNS TEXT LANGUAGE SQL IMMUTABLE
AS $$ SELECT lower(regexp_replace(COALESCE(c, ''), '[\s\-]', '', 'g')) $$;
GRANT EXECUTE ON FUNCTION public.contract_key(TEXT) TO authenticated;

DROP POLICY IF EXISTS "sos_letters pm read" ON public.sos_letters;
CREATE POLICY "sos_letters pm read" ON public.sos_letters
  FOR SELECT TO authenticated USING (
    public.st_current_role() = 'pm'
    AND deleted_at IS NULL
    AND public.contract_key(contract) <> ''
    AND public.contract_key(contract) IN (
      SELECT public.contract_key(p.contract)
      FROM public.projects p
      WHERE p.deleted_at IS NULL
        AND p.contract IS NOT NULL
        AND public.project_visible_to_current_pm(p.project_manager)
    )
  );

DROP POLICY IF EXISTS "labtrak_shared staff all" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared_all" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff read" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff insert" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff update" ON public.labtrak_shared;
DROP POLICY IF EXISTS "labtrak_shared staff delete" ON public.labtrak_shared;
CREATE POLICY "labtrak_shared staff read" ON public.labtrak_shared
  FOR SELECT TO authenticated USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff insert" ON public.labtrak_shared
  FOR INSERT TO authenticated WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );
CREATE POLICY "labtrak_shared staff update" ON public.labtrak_shared
  FOR UPDATE TO authenticated
  USING (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  )
  WITH CHECK (
    public.st_current_role() IS NOT NULL
    AND public.st_current_role() NOT IN ('pm', 'supplier', 'ccrl')
    AND (id <> 'sos' OR public.st_current_role() IN ('admin', 'section_admin', 'lab'))
  );

REVOKE ALL ON TABLE public.contrak_access FROM anon;
REVOKE ALL ON TABLE public.contrak_books FROM anon;
REVOKE ALL ON TABLE public.sos_letters FROM anon;
REVOKE ALL ON TABLE public.labtrak_shared FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.contrak_access TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.contrak_books TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.sos_letters TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.labtrak_shared TO authenticated;

NOTIFY pgrst, 'reload schema';
`;

const CONTRAK_BOOKS_CACHE_KEY = 'contrak_books_v1';
const CONTRAK_OFFLINE_NOTE = 'offline, showing last saved access';
let _contrakAccessMem = null;
let _contrakAccessOffline = false;
let _contrakBooksMem = null;

function readContrakAccessMap() {
  try { return JSON.parse(localStorage.getItem(CONTRAK_ACCESS_KEY) || '{}'); }
  catch (e) { return {}; }
}
function writeContrakAccessMap(map) {
  localStorage.setItem(CONTRAK_ACCESS_KEY, JSON.stringify(map || {}));
}
function readContrakBooksCache() {
  try { return JSON.parse(localStorage.getItem(CONTRAK_BOOKS_CACHE_KEY) || '{}'); }
  catch (e) { return {}; }
}
function writeContrakBooksCache(books) {
  localStorage.setItem(CONTRAK_BOOKS_CACHE_KEY, JSON.stringify(books || {}));
}
function liveContrakAccessMap() {
  if (_contrakAccessMem) return _contrakAccessMem;
  return readContrakAccessMap();
}
function liveContrakBooksMap() {
  if (_contrakBooksMem) return _contrakBooksMem;
  return readContrakBooksCache();
}
function contrakDeviceOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}
function paintContrakOfflineNote() {
  const show = !!_contrakAccessOffline;
  const note = typeof document !== 'undefined' && document.getElementById
    ? document.getElementById('contrakAccessNote') : null;
  if (note && show) note.textContent = CONTRAK_OFFLINE_NOTE;
  let el = typeof document !== 'undefined' && document.getElementById
    ? document.getElementById('contrakOfflineNote') : null;
  if (!el && typeof document !== 'undefined' && document.createElement) {
    const grid = document.querySelector && document.querySelector('#home-view .home-app-grid');
    el = document.createElement('div');
    el.id = 'contrakOfflineNote';
    el.setAttribute('role', 'status');
    el.style.cssText = 'font-family:var(--mono);font-size:10px;color:var(--muted);margin:0 0 10px;letter-spacing:0.02em;';
    if (grid && grid.parentNode) grid.insertAdjacentElement('beforebegin', el);
    else if (typeof document.body !== 'undefined' && document.body) document.body.appendChild(el);
  }
  if (el) {
    el.hidden = !show;
    el.textContent = show ? CONTRAK_OFFLINE_NOTE : '';
  }
}
function setContrakAccessOffline(offline) {
  _contrakAccessOffline = !!offline;
  paintContrakOfflineNote();
}
function contrakRowsToAccessMap(rows) {
  const map = {};
  (rows || []).forEach(row => {
    if (!row || !row.user_id) return;
    map[row.user_id] = {
      role: row.contrak_role || 'none',
      scope: row.contrak_scope || 'own',
      viewIds: Array.isArray(row.view_ids) ? row.view_ids : []
    };
  });
  return map;
}
function contrakRowsToBooksMap(rows) {
  const books = {};
  (rows || []).forEach(row => {
    if (!row || !row.user_id) return;
    books[row.user_id] = { state: row.state || {} };
  });
  return books;
}

async function loadContrakAccess() {
  const noClient = typeof db === 'undefined' || !db;
  if (noClient || contrakDeviceOffline()) {
    _contrakAccessMem = readContrakAccessMap();
    _contrakBooksMem = readContrakBooksCache();
    setContrakAccessOffline(true);
    return _contrakAccessMem;
  }
  let accessErr = null;
  let booksErr = null;
  let map = null;
  let books = null;
  try {
    const rows = await fetchAllContrakSosRows(
      () => db.from('contrak_access').select('user_id,contrak_role,contrak_scope,view_ids'),
      null,
      'user_id'
    );
    map = contrakRowsToAccessMap(rows);
  } catch (e) {
    accessErr = e;
  }
  try {
    const rows = await fetchAllContrakSosRows(
      () => db.from('contrak_books').select('user_id,state'),
      null,
      'user_id'
    );
    books = contrakRowsToBooksMap(rows);
  } catch (e) {
    booksErr = e;
  }
  if (!accessErr) {
    _contrakAccessMem = map;
    writeContrakAccessMap(map);
    window.__contrakSqlNeeded = false;
  } else {
    window.__contrakSqlNeeded = true;
    _contrakAccessMem = readContrakAccessMap();
  }
  if (!booksErr) {
    _contrakBooksMem = books;
    writeContrakBooksCache(books);
  } else {
    _contrakBooksMem = readContrakBooksCache();
  }
  setContrakAccessOffline(!!(accessErr || booksErr));
  return _contrakAccessMem;
}

function contrakGrantFor(user) {
  if (!user || !user.id) return null;
  if (_contrakAccessOffline) paintContrakOfflineNote();
  const row = liveContrakAccessMap()[user.id];
  if (row && row.role === 'none') return null;
  if (row && (row.role === 'admin' || row.role === 'user')) return row;
  if (user.role === 'admin') return { role: 'admin', scope: 'all', viewIds: [] };
  return null;
}
function userCanOpenConTrak(user) {
  return !!contrakGrantFor(user || (typeof currentUser === 'object' ? currentUser : null));
}
function userCanAssignConTrak(user) {
  const u = user || currentUser;
  if (!u) return false;
  if (u.role === 'admin') return true;
  const g = contrakGrantFor(u);
  return !!(g && g.role === 'admin');
}
function refreshContrakTile() {
  const tile = document.getElementById('home-app-contrak');
  if (tile) tile.hidden = !userCanOpenConTrak(currentUser);
}
function openConTrak() {
  if (currentUser?.role === 'ccrl' || currentUser?.role === 'consultant') return;
  if (!userCanOpenConTrak(currentUser)) return;
  window.location.href = 'psa/';
}

function ctEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function contrakSelectValue(row) {
  if (!row || !row.role || row.role === 'none') return 'none';
  if (row.role === 'admin') return 'admin';
  if (row.scope === 'all') return 'all';
  return 'own';
}
function displayedContrakGrant(user, map) {
  if (map && map[user.id]) return map[user.id];
  if (user.role === 'admin') return { role: 'admin', scope: 'all', viewIds: [] };
  return { role: 'none', scope: 'own', viewIds: [] };
}

function contrakManagedCodes(userId) {
  const codes = [];
  const seen = {};
  try {
    const books = liveContrakBooksMap();
    Object.keys(books || {}).forEach(uid => {
      const contracts = books[uid] && books[uid].state && books[uid].state.contracts;
      (contracts || []).forEach(c => {
        if (!c || String(c.managerId || '') !== String(userId || '')) return;
        const code = c.code || c.id;
        if (!code || seen[code]) return;
        seen[code] = true;
        codes.push(code);
      });
    });
  } catch (e) {}
  return codes;
}

async function renderContrakAccess() {
  const el = document.getElementById('contrakAccessList');
  if (!el) return;
  const users = (await getUsers()).filter(u => u && u.role !== 'supplier' && u.role !== 'ccrl');
  const map = liveContrakAccessMap();
  if (!users.length) {
    el.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">No people yet.</div>';
    return;
  }
  el.innerHTML = users.map(u => {
    const grant = displayedContrakGrant(u, map);
    const value = contrakSelectValue(grant);
    const managed = contrakManagedCodes(u.id);
    const opts = [
      ['none', 'No ConTrak'],
      ['own', 'Their contracts'],
      ['all', 'All M/R contracts'],
      ['admin', 'ConTrak admin']
    ].map(([v, label]) => '<option value="' + v + '"' + (v === value ? ' selected' : '') + '>' + label + '</option>').join('');
    return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px;margin-bottom:10px;">' +
      '<div style="font-family:var(--mono);font-size:12px;font-weight:700;color:var(--accent2);">' + ctEsc(u.name || u.id) + '</div>' +
      '<div style="font-family:var(--mono);font-size:9px;color:var(--muted);margin-bottom:8px;">' + ctEsc((ROLE_DEFS[u.role] || {}).label || u.role || '') +
      (managed.length ? ' · Contract manager · ' + ctEsc(managed.join(', ')) : '') + '</div>' +
      '<select data-ct-user="' + ctEsc(u.id) + '" data-ct-name="' + ctEsc(u.name || u.id) + '" data-ct-role="' + ctEsc(u.role || '') + '" onchange="contrakAccessScopeChanged()" ' +
      'style="width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:8px;font-family:var(--mono);font-size:11px;">' +
      opts + '</select>' +
      '<div data-ct-views="' + ctEsc(u.id) + '" style="margin-top:8px;"></div>' +
      '</div>';
  }).join('');
  const checks = {};
  users.forEach(u => {
    const g = displayedContrakGrant(u, map);
    checks[u.id] = Array.isArray(g.viewIds) ? g.viewIds.slice() : [];
  });
  el._ctChecks = checks;
  contrakAccessScopeChanged();
  const note = document.getElementById('contrakAccessNote');
  if (note) {
    if (_contrakAccessOffline) note.textContent = CONTRAK_OFFLINE_NOTE;
    else note.textContent = window.__contrakSqlNeeded
      ? 'Saved on this browser. Copy the ConTrak SQL and run it once so a boss on another computer can open these books, and so the books stay closed until someone signs in to LabTrak.'
      : 'Copy the ConTrak SQL and run it once more in Supabase so the books stay closed until someone signs in to LabTrak. Save still copies this list to the server.';
  }
}

function contrakAccessScopeChanged() {
  const root = document.getElementById('contrakAccessList');
  if (!root) return;
  const selects = Array.from(root.querySelectorAll('select[data-ct-user]'));
  const prev = root._ctChecks || {};
  selects.forEach(sel => {
    const id = sel.getAttribute('data-ct-user');
    const box = root.querySelector('[data-ct-views="' + id + '"]');
    if (!box) return;
    const own = sel.value === 'own';
    box.hidden = !own;
    if (!own) { box.innerHTML = ''; return; }
    const checked = new Set(prev[id] || []);
    box.querySelectorAll('input[data-ct-target]').forEach(cb => {
      if (cb.checked) checked.add(cb.getAttribute('data-ct-target'));
      else checked.delete(cb.getAttribute('data-ct-target'));
    });
    prev[id] = Array.from(checked);
    const targets = selects.filter(s => s !== sel && s.value !== 'none');
    box.innerHTML = targets.length
      ? '<div style="font-family:var(--mono);font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:4px;">CAN OPEN</div>' +
        targets.map(s => {
          const tid = s.getAttribute('data-ct-user');
          const on = checked.has(tid) ? ' checked' : '';
          return '<label style="display:flex;align-items:center;gap:6px;font-family:var(--mono);font-size:11px;padding:3px 0;cursor:pointer;">' +
            '<input type="checkbox" data-ct-view="' + ctEsc(id) + '" data-ct-target="' + ctEsc(tid) + '"' + on + ' style="accent-color:var(--gold);"> ' +
            ctEsc(s.getAttribute('data-ct-name') || tid) + '</label>';
        }).join('')
      : '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);">Nobody else has ConTrak yet.</div>';
  });
  root._ctChecks = prev;
}

async function saveContrakAccess() {
  const root = document.getElementById('contrakAccessList');
  if (!root) return;
  contrakAccessScopeChanged();
  const map = {};
  root.querySelectorAll('select[data-ct-user]').forEach(sel => {
    const id = sel.getAttribute('data-ct-user');
    const v = sel.value;
    if (v === 'none') {
      if (sel.getAttribute('data-ct-role') === 'admin') map[id] = { role: 'none', scope: 'own', viewIds: [] };
      return;
    }
    if (v === 'admin') map[id] = { role: 'admin', scope: 'all', viewIds: [] };
    else if (v === 'all') map[id] = { role: 'user', scope: 'all', viewIds: [] };
    else {
      const viewIds = [];
      root.querySelectorAll('input[data-ct-view="' + id + '"]:checked').forEach(cb => {
        const tid = cb.getAttribute('data-ct-target');
        if (tid) viewIds.push(tid);
      });
      map[id] = { role: 'user', scope: 'own', viewIds: viewIds };
    }
  });
  const pushed = await pushContrakAccess(map);
  if (!pushed) {
    const note = document.getElementById('contrakAccessNote');
    if (note) note.textContent = 'Could not save ConTrak access. The list on this device was not changed.';
    if (typeof showToast === 'function') showToast('Could not save ConTrak access', 'error');
    return;
  }
  _contrakAccessMem = map;
  writeContrakAccessMap(map);
  setContrakAccessOffline(false);
  await loadContrakAccess();
  refreshContrakTile();
  if (typeof applyRoleUI === 'function' && currentUser) applyRoleUI(currentUser.role);
  const note = document.getElementById('contrakAccessNote');
  if (note && !_contrakAccessOffline) {
    note.textContent = 'Saved. Assigned people see ConTrak on the home screen.';
  }
  if (typeof showToast === 'function') showToast('ConTrak access saved', 'success');
}

async function pushContrakAccess(map) {
  if (typeof db === 'undefined' || !db) return false;
  try {
    const now = new Date().toISOString();
    const actor = (typeof currentUser === 'object' && currentUser && currentUser.id) || '';
    const rows = Object.keys(map).map(id => ({
      user_id: id,
      contrak_role: map[id].role,
      contrak_scope: map[id].scope || 'own',
      view_ids: Array.isArray(map[id].viewIds) ? map[id].viewIds : [],
      updated_at: now,
      updated_by: actor,
      created_by: actor
    }));
    const existingRows = await fetchAllContrakSosRows(() => db.from('contrak_access').select('user_id'), null, 'user_id');
    const keep = new Set(Object.keys(map));
    const drop = (existingRows || []).map(r => r.user_id).filter(id => !keep.has(id));
    if (drop.length) await db.from('contrak_access').delete().in('user_id', drop);
    if (rows.length) {
      let up = await db.from('contrak_access').upsert(rows, { onConflict: 'user_id' });
      if (up.error && /created_by|updated_by|schema cache|PGRST204/i.test(String(up.error.message || ''))) {
        const stripped = rows.map(row => ({
          user_id: row.user_id,
          contrak_role: row.contrak_role,
          contrak_scope: row.contrak_scope,
          view_ids: row.view_ids,
          updated_at: row.updated_at
        }));
        up = await db.from('contrak_access').upsert(stripped, { onConflict: 'user_id' });
      }
      if (up.error) { window.__contrakSqlNeeded = true; return false; }
    }
    window.__contrakSqlNeeded = false;
    return true;
  } catch (e) {
    window.__contrakSqlNeeded = true;
    return false;
  }
}

async function pullContrakAccess() {
  return loadContrakAccess();
}

function showContrakAccessSection() {
  const sect = document.getElementById('contrakAccessSection');
  if (!sect) return;
  const show = userCanAssignConTrak(currentUser);
  sect.style.display = show ? 'block' : 'none';
  if (show) {
    renderContrakAccess();
    loadContrakAccess().then(() => { if (userCanAssignConTrak(currentUser)) renderContrakAccess(); });
  }
}

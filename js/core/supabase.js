
// ══════════════════════════════════════════════
// SUPABASE
// ══════════════════════════════════════════════
const SB_URL_STORAGE_KEY = 'labtrak_sb_url';
const SB_KEY_STORAGE_KEY = 'labtrak_sb_anon_key';
const SB_URL_DEFAULT = LT_TENANT.supabase.url;
const SB_KEY_DEFAULT = LT_TENANT.supabase.anonKey;
const AUTH_MODE_KEY = 'labtrak_auth_mode'; // auto | required

let _supabaseAuthSession = null;
let _authProfile = null;
window._anonBlocked = false;

function readStoredSbUrl() {
  try {
    return localStorage.getItem(SB_URL_STORAGE_KEY) || SB_URL_DEFAULT;
  } catch (_) { return SB_URL_DEFAULT; }
}
function readStoredSbKey() {
  try {
    return localStorage.getItem(SB_KEY_STORAGE_KEY) || SB_KEY_DEFAULT;
  } catch (_) { return SB_KEY_DEFAULT; }
}
function friendlyAuthNetworkError(err, url) {
  const raw = (err && (err.message || String(err))) || 'Sign-in failed';
  const low = String(raw).toLowerCase();
  if (low.includes('failed to fetch') || low.includes('networkerror') || low.includes('load failed') || low.includes('network request failed')) {
    const host = (url || readStoredSbUrl() || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (host && host.indexOf(LT_TENANT.supabase.url.split('//').pop().split('.')[0]) < 0) {
      return 'Cannot reach ' + host + '. LabTrak needs the LabTrak Supabase project — open Settings → Database, set URL to ' + SB_URL_DEFAULT + ' (and the matching anon key), Save, then try again. Or hard-refresh and clear a bad GeoTrak connection.';
    }
    return 'Cannot reach Supabase (' + (host || 'no URL') + '). Check internet/VPN, then Settings → Database → reconnect. Hard-refresh if you just changed projects.';
  }
  if (low.includes('invalid login') || low.includes('invalid credentials')) {
    const host = (url || readStoredSbUrl() || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (host && host.indexOf(LT_TENANT.supabase.url.split('//').pop().split('.')[0]) < 0) {
      return 'Wrong email/password for project ' + host + '. That is not the LabTrak project — restore LabTrak URL/key in Settings → Database.';
    }
    return 'Wrong email or password.';
  }
  return raw;
}

function getAuthMode() {
  if (localStorage.getItem(AUTH_MODE_KEY) !== 'required') {
    localStorage.setItem(AUTH_MODE_KEY, 'required');
  }
  return 'required';
}

function saveAuthModeSetting() {
  localStorage.setItem(AUTH_MODE_KEY, 'required');
  const sel = document.getElementById('authModeSelect');
  if (sel) sel.value = 'required';
  updateAuthStatusLine();
  showToast('Sign-in stays required', 'success');
}

function isAuthRequired() {
  if (getAuthMode() === 'required') return true;
  return !!window._anonBlocked;
}

function createSupabaseClient(url, key) {
  return supabase.createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
      storage: localStorage,
    },
  });
}

const AUTH_CALLBACK_KEY = 'labtrak_auth_callback';
const AUTH_LINK_TYPES = ['invite', 'magiclink', 'signup', 'recovery', 'email'];

function readAuthParamsFromString(raw) {
  const out = {};
  if (!raw) return out;
  try {
    new URLSearchParams(String(raw).replace(/^[?#]/, '')).forEach((value, key) => {
      if (value) out[key] = value;
    });
  } catch (e) {}
  return out;
}

function currentAuthCallbackParams() {
  const search = readAuthParamsFromString(location.search || '');
  const hash = readAuthParamsFromString((location.hash || '').replace(/^#/, ''));
  return Object.assign({}, search, hash);
}

function authCallbackRecord(params) {
  const type = String(params.type || '').toLowerCase();
  const tokenHash = params.token_hash || (AUTH_LINK_TYPES.indexOf(type) >= 0 ? (params.token || '') : '');
  return {
    access_token: params.access_token || '',
    refresh_token: params.refresh_token || '',
    token_hash: tokenHash,
    type,
    code: params.code || '',
    error: params.error || '',
    error_description: params.error_description || '',
    error_code: params.error_code || '',
  };
}

function authCallbackIsActionable(record) {
  if (!record) return false;
  if (record.access_token && record.refresh_token) return true;
  if (record.token_hash && record.type) return true;
  if (record.code) return true;
  if (record.error || record.error_description || record.error_code) return true;
  return false;
}

function stashAuthCallbackFromLocation() {
  const record = authCallbackRecord(currentAuthCallbackParams());
  if (!authCallbackIsActionable(record)) return;
  record.savedAt = Date.now();
  try { sessionStorage.setItem(AUTH_CALLBACK_KEY, JSON.stringify(record)); } catch (e) {}
  if (record.type === 'invite' || record.type === 'magiclink' || record.type === 'signup' || record.type === 'recovery') {
    try { sessionStorage.setItem('labtrak_set_password', '1'); } catch (e) {}
  }
}

function takeStashedAuthCallback() {
  try {
    const raw = sessionStorage.getItem(AUTH_CALLBACK_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(AUTH_CALLBACK_KEY);
    const parsed = JSON.parse(raw);
    if (parsed.savedAt && Date.now() - parsed.savedAt > 10 * 60 * 1000) return null;
    return authCallbackIsActionable(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

function mergeAuthCallback(fallback, primary) {
  const out = Object.assign({}, fallback || {});
  Object.keys(primary || {}).forEach(key => {
    if (primary[key]) out[key] = primary[key];
  });
  return out;
}

function stripAuthCallbackFromUrl() {
  try {
    const url = new URL(location.href);
    ['token_hash', 'token', 'type', 'code', 'error', 'error_description', 'error_code', 'access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type'].forEach(key => {
      url.searchParams.delete(key);
    });
    url.hash = '';
    const next = url.pathname + (url.search || '') + (url.hash || '');
    history.replaceState(history.state, '', next);
  } catch (e) {}
}

function labtrakAuthLinkError(record, err) {
  const raw = (err && (err.message || String(err))) || record?.error_description || record?.error || '';
  const code = (err && (err.code || err.error_code)) || record?.error_code || '';
  const text = (raw + ' ' + code).toLowerCase();
  if (/expired|otp_expired|already been used|already used/.test(text)) {
    return 'This sign-in link has expired or was already opened. Send a new sign-in link from Invite a concrete supplier.';
  }
  if (/pkce|code verifier/.test(text)) {
    return 'This sign-in link could not be finished in this browser. Send a new sign-in link.';
  }
  if (raw) return raw;
  return 'Could not open the sign-in link. Send a new one.';
}

async function consumeLabtrakAuthCallback() {
  stashAuthCallbackFromLocation();
  const live = authCallbackRecord(currentAuthCallbackParams());
  const stashed = takeStashedAuthCallback();
  const record = mergeAuthCallback(stashed, authCallbackIsActionable(live) ? live : null);
  if (!authCallbackIsActionable(record) || !db?.auth) return { handled: false, error: '' };
  stripAuthCallbackFromUrl();
  try {
    if (record.access_token && record.refresh_token) {
      const { data, error } = await db.auth.setSession({
        access_token: record.access_token,
        refresh_token: record.refresh_token,
      });
      if (error || !data?.session) return { handled: true, error: labtrakAuthLinkError(record, error) };
      _supabaseAuthSession = data.session;
      window._authLinkConsumed = true;
      if (data.session.user?.email) rememberSignInEmail(data.session.user.email);
      return { handled: true, error: '', session: data.session };
    }
    if (record.token_hash && record.type) {
      const { data, error } = await db.auth.verifyOtp({
        token_hash: record.token_hash,
        type: record.type,
      });
      if (error || !data?.session) return { handled: true, error: labtrakAuthLinkError(record, error) };
      _supabaseAuthSession = data.session;
      window._authLinkConsumed = true;
      if (data.session.user?.email) rememberSignInEmail(data.session.user.email);
      return { handled: true, error: '', session: data.session };
    }
    if (record.code) {
      const { data, error } = await db.auth.exchangeCodeForSession(record.code);
      if (error || !data?.session) return { handled: true, error: labtrakAuthLinkError(record, error) };
      _supabaseAuthSession = data.session;
      window._authLinkConsumed = true;
      if (data.session.user?.email) rememberSignInEmail(data.session.user.email);
      return { handled: true, error: '', session: data.session };
    }
    return { handled: true, error: labtrakAuthLinkError(record, null) };
  } catch (e) {
    return { handled: true, error: labtrakAuthLinkError(record, e) };
  }
}

async function probeAnonAccess() {
  if (!db) {
    window._anonBlocked = false;
    return true;
  }
  try {
    const { error } = await db.from('samples').select('id').limit(1);
    if (!error) {
      const { error: projErr } = await db.from('projects').select('id').limit(1);
      if (projErr && isDbRlsError(projErr)) {
        window._anonBlocked = true;
        return false;
      }
      window._anonBlocked = false;
      return true;
    }
    const msg = (error.message || '').toLowerCase();
    if (error.code === '42501' || error.code === 'PGRST301' || msg.includes('permission') || msg.includes('policy') || msg.includes('jwt')) {
      window._anonBlocked = true;
      return false;
    }
    window._anonBlocked = false;
    return true;
  } catch {
    window._anonBlocked = false;
    return true;
  }
}

let _authListenerRegistered = false;

async function restoreSupabaseAuthSession() {
  if (!db?.auth) return null;
  if (!_authListenerRegistered) {
    db.auth.onAuthStateChange((_event, sess) => {
      _supabaseAuthSession = sess;
      refreshSessionActionsUI();
    });
    _authListenerRegistered = true;
  }
  const { data: { session } } = await db.auth.getSession();
  _supabaseAuthSession = session;
  if (session?.user?.email) rememberSignInEmail(session.user.email);
  return session;
}

async function authSignIn(email, password) {
  if (!db?.auth) throw new Error('Database not connected');
  const { data, error } = await db.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  _supabaseAuthSession = data.session;
  return data.session;
}

async function authSignOut() {
  if (db?.auth) {
    try { await db.auth.signOut(); } catch (e) { console.warn('authSignOut:', e); }
  }
  _supabaseAuthSession = null;
  _authProfile = null;
  currentUser = null;
  sessionStorage.removeItem('st_current_user');
}

async function loadAuthProfile() {
  if (!_supabaseAuthSession?.user?.id) return null;
  const { data, error } = await db.from('st_user_profiles')
    .select('*')
    .eq('auth_user_id', _supabaseAuthSession.user.id)
    .eq('active', true)
    .maybeSingle();
  if (error) throw error;
  _authProfile = data;
  return data;
}

async function resolveUserFromAuth() {
  const profile = await loadAuthProfile();
  if (!profile) return null;
  let stUser = null;
  if (profile.app_user_id) {
    const users = await getUsers();
    stUser = users.find(u => u.id === profile.app_user_id) || null;
  }
  const rd = ROLE_DEFS[profile.role] || ROLE_DEFS.field;
  const merged = stUser ? _mergeHubRestrictions([stUser])[0] : null;
  return {
    id: profile.app_user_id || profile.id,
    auth_user_id: profile.auth_user_id,
    profile_id: profile.id,
    name: (profile.display_name && profile.display_name.trim()) || merged?.name || _supabaseAuthSession.user.email?.split('@')[0] || 'User',
    role: profile.role,
    can_approve_reports: !!(profile.can_approve_reports || profile.role === 'admin'),
    initials: merged?.initials,
    color: merged?.color || rd.color,
    pin_hash: merged?.pin_hash,
    recovery: merged?.recovery,
    restricted_hubs: merged?.restricted_hubs,
    assigned_tech_ids: merged?.assigned_tech_ids,
    _fromAuth: true,
  };
}

function isDbRlsError(err) {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || String(err)).toLowerCase();
  return code === '42501' || code === 'PGRST301' || msg.includes('row-level security') || msg.includes('policy');
}

function canManageProjects() {
  const role = _authProfile?.role || currentUser?.role;
  if (role !== 'admin' && role !== 'section_admin') return false;
  if (isAuthRequired() || window._anonBlocked) return !!_supabaseAuthSession?.user;
  return !!currentUser;
}

async function ensureWritableDbSession() {
  if (!db) return { ok: false, needAuth: false, message: 'Not connected to database' };
  if (!isAuthRequired() && !window._anonBlocked) return { ok: true };

  let session = _supabaseAuthSession;
  if (!session && db.auth) {
    const { data: { session: s } } = await db.auth.getSession();
    session = s;
    _supabaseAuthSession = s;
  }
  if (!session?.user) {
    return {
      ok: false,
      needAuth: true,
      message: 'Sign in with your LabTrak email and password to save (not PIN tiles only).',
    };
  }
  if (session.expires_at && session.expires_at * 1000 < Date.now() + 60000 && db.auth) {
    const { data, error } = await db.auth.refreshSession();
    if (error || !data.session) {
      return { ok: false, needAuth: true, message: 'Session expired — please sign in again.' };
    }
    _supabaseAuthSession = data.session;
    session = data.session;
  }
  try {
    if (!_authProfile) await loadAuthProfile();
  } catch (e) {
    console.warn('loadAuthProfile:', e);
  }
  return { ok: true, session };
}

function formatDbRlsError(table, err) {
  const msg = err?.message || String(err);
  if (!isDbRlsError(err)) return msg;
  if (!_supabaseAuthSession?.user) {
    return 'Database security blocked this action — sign in with email/password under Settings, then retry.';
  }
  const role = _authProfile?.role || currentUser?.role || 'unknown';
  if (table === 'projects') {
    if (role !== 'admin' && role !== 'section_admin') {
      return 'Only administrators can manage projects (you are signed in as ' + role + ').';
    }
    return 'Permission denied — your Supabase account may not be linked as admin. Settings → Provision sign-in, or ask an administrator.';
  }
  return msg;
}

function refreshProjectAdminUI() {
  const btn = document.getElementById('btnNewProject');
  if (btn) btn.style.display = canManageProjects() ? '' : 'none';
  refreshPmPortalChrome();
}

function hideAllLoginPanels() {
  ['authSignInPanel', 'supplierPasswordPanel', 'labPickerPanel', 'userSelectPanel'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

const REMEMBERED_EMAIL_KEY = 'labtrak_remembered_email';

function rememberedSignInEmail() {
  try { return (localStorage.getItem(REMEMBERED_EMAIL_KEY) || '').trim(); } catch (e) { return ''; }
}

function rememberSignInEmail(email) {
  const value = String(email || '').trim();
  if (!value || value.indexOf('@') < 0) return;
  try { localStorage.setItem(REMEMBERED_EMAIL_KEY, value); } catch (e) {}
}

function fillRememberedSignInEmail() {
  const input = document.getElementById('authEmail');
  const note = document.getElementById('authEmailRemembered');
  if (!input) return false;
  if (!input.value.trim()) {
    const saved = rememberedSignInEmail();
    if (saved) input.value = saved;
  }
  const filled = !!input.value.trim();
  if (note) note.style.display = filled && input.value.trim() === rememberedSignInEmail() ? '' : 'none';
  return filled;
}

function showAuthSignInPanel(message) {
  document.getElementById('userOverlay')?.classList.add('open');
  hideAllLoginPanels();
  const panel = document.getElementById('authSignInPanel');
  if (panel) panel.style.display = 'block';
  const err = document.getElementById('authSignInErr');
  if (err) err.textContent = message || '';
  const pass = document.getElementById('authPassword');
  if (pass) pass.value = '';
  const hasEmail = fillRememberedSignInEmail();
  setTimeout(() => (hasEmail ? document.getElementById('authPassword') : document.getElementById('authEmail'))?.focus(), 150);
}

const LABTRAK_AUTH_REDIRECT = LT_TENANT.site.authRedirect;

function labtrakAuthRedirectTo() {
  try {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      const host = location.hostname;
      const local = host === 'localhost' || host === '127.0.0.1';
      const pages = host === LT_TENANT.site.host;
      if (local || pages) return location.origin + location.pathname;
    }
  } catch (e) {}
  return LABTRAK_AUTH_REDIRECT;
}

function friendlyResetLinkError(e, fallback) {
  const raw = String((e && (e.message || e)) || fallback || '');
  if (/redirect/i.test(raw)) {
    return ('Add ' + LT_TENANT.site.redirectPattern + ' under Supabase Authentication → URL Configuration → Redirect URLs, then try again.');
  }
  return raw || 'Could not send the reset.';
}

async function requestPasswordReset() {
  const errEl = document.getElementById('authSignInErr');
  const note = document.getElementById('authResetNote');
  if (errEl) errEl.textContent = '';
  if (note) note.style.display = 'none';
  const email = document.getElementById('authEmail')?.value.trim();
  if (!email || email.indexOf('@') < 0) {
    if (errEl) errEl.textContent = 'Enter the email you sign in with.';
    return;
  }
  if (!db?.auth?.resetPasswordForEmail) {
    if (errEl) errEl.textContent = 'Database not connected.';
    return;
  }
  const btn = document.getElementById('authForgotBtn');
  if (btn) btn.disabled = true;
  try {
    const redirectTo = labtrakAuthRedirectTo();
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    rememberSignInEmail(email);
    if (note) {
      note.textContent = 'If that email has a LabTrak sign-in, a reset link is on its way. Open it on this device and choose a new password.';
      note.style.display = '';
    }
  } catch (e) {
    const url = document.getElementById('sbUrl')?.value.trim() || readStoredSbUrl();
    if (errEl) errEl.textContent = friendlyResetLinkError(e, friendlyAuthNetworkError(e, url));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function submitAuthSignIn() {
  const email = document.getElementById('authEmail')?.value.trim();
  const password = document.getElementById('authPassword')?.value || '';
  const errEl = document.getElementById('authSignInErr');
  if (errEl) errEl.textContent = '';
  if (!email || !password) {
    if (errEl) errEl.textContent = 'Enter email and password.';
    return;
  }
  try {
    await authSignIn(email, password);
    rememberSignInEmail(email);
    await completeAuthLogin();
  } catch (e) {
    const url = document.getElementById('sbUrl')?.value.trim() || readStoredSbUrl();
    if (errEl) errEl.textContent = friendlyAuthNetworkError(e, url);
  }
}

async function completeAuthLogin() {
  try {
    const user = await resolveUserFromAuth();
    if (!user) {
      const msg = window._authLinkConsumed
        ? 'The sign-in link opened, but this email is not linked to a plant yet. Run the role SQL in Supabase, then send the sign-in link again.'
        : 'No LabTrak profile is linked to this account. Ask an administrator to provision your sign-in in Settings.';
      await authSignOut();
      showAuthSignInPanel(msg);
      return;
    }
    await loginUser(user);
  } catch (e) {
    document.getElementById('userOverlay')?.classList.add('open');
    const errEl = document.getElementById('authSignInErr');
    if (errEl) errEl.textContent = e.message || 'Could not load your profile.';
    else showToast(e.message || 'Could not load profile', 'error');
  }
}

let _pendingSupplierUser = null;
let _supplierPasswordJustSet = '';
let _supplierPasswordStamp = 0;

function supplierPasswordSetKey(authUserId) {
  return 'labtrak_password_set_' + authUserId;
}

function supplierHasChosenPassword(authUser) {
  if (!authUser?.id) return false;
  const meta = authUser.user_metadata || {};
  if (meta.password_set === true || meta.password_set === 'true') return true;
  if (_supplierPasswordJustSet && _supplierPasswordJustSet === authUser.id) return true;
  try {
    if (localStorage.getItem(supplierPasswordSetKey(authUser.id)) === '1') return true;
  } catch (e) {}
  return false;
}

function passwordResetPending() {
  try { return sessionStorage.getItem('labtrak_set_password') === '1'; } catch (e) { return false; }
}

function supplierMustSetPassword(user) {
  if (!user) return false;
  const authUser = _supabaseAuthSession?.user;
  if (!authUser) return false;
  if (passwordResetPending()) return true;
  if (user.role !== 'supplier' && user.role !== 'pm' && user.role !== 'ccrl' && user.role !== 'consultant') return false;
  return !supplierHasChosenPassword(authUser);
}

function markSupplierPasswordSet(authUserId) {
  _supplierPasswordJustSet = authUserId || '';
  _supplierPasswordStamp += 1;
  if (!authUserId) return;
  try { localStorage.setItem(supplierPasswordSetKey(authUserId), '1'); } catch (e) {}
  try { sessionStorage.removeItem('labtrak_set_password'); } catch (e) {}
}

function showSupplierPasswordPanel(user) {
  _pendingSupplierUser = user || _pendingSupplierUser;
  hideAllLoginPanels();
  const panel = document.getElementById('supplierPasswordPanel');
  if (panel) panel.style.display = 'block';
  document.getElementById('userOverlay')?.classList.add('open');
  const email = _supabaseAuthSession?.user?.email || '';
  const emailEl = document.getElementById('supplierPasswordEmail');
  if (emailEl) emailEl.textContent = email;
  const hint = document.getElementById('supplierPasswordHint');
  const title = document.getElementById('supplierPasswordTitle');
  if (passwordResetPending()) {
    if (title) title.textContent = 'Choose a new password';
    if (hint) hint.textContent = 'This replaces the password you forgot. Next time, sign in here with this email and the new password.';
  } else {
    if (title) title.textContent = 'Choose a password';
    if (hint) {
      hint.textContent = user?.role === 'pm'
        ? 'Pick a password for this account. Next time, open LabTrak and sign in with this email and password. You will see the projects linked to you as project manager.'
        : user?.role === 'ccrl'
        ? 'Pick a password for this account. Next time, open LabTrak and sign in with this email and password. You will see R-18 only, and you cannot change records.'
        : user?.role === 'consultant'
        ? 'Pick a password for this account. Next time, open LabTrak and sign in with this email and password. You will see source letters and completed reports for your assigned projects.'
        : 'Pick a password for this plant. Next time, open LabTrak and sign in with this email and password. You do not need a new email link to submit mix designs.';
    }
  }
  const err = document.getElementById('supplierPasswordErr');
  if (err) err.textContent = '';
  if (!passwordResetPending()) stampSupplierPasswordRequired();
  setTimeout(() => document.getElementById('supplierNewPassword')?.focus(), 150);
}

async function stampSupplierPasswordRequired() {
  const authUser = _supabaseAuthSession?.user;
  if (!db?.auth || !authUser || supplierHasChosenPassword(authUser)) return;
  const meta = authUser.user_metadata || {};
  if (meta.must_set_password === true || meta.must_set_password === 'true') return;
  const stamp = ++_supplierPasswordStamp;
  try {
    const { data, error } = await db.auth.updateUser({ data: { must_set_password: true } });
    if (stamp !== _supplierPasswordStamp) return;
    if (error || !data?.user || !_supabaseAuthSession) return;
    if (supplierHasChosenPassword(data.user) || supplierHasChosenPassword(_supabaseAuthSession.user)) return;
    _supabaseAuthSession = Object.assign({}, _supabaseAuthSession, { user: data.user });
  } catch (e) {}
}

async function submitSupplierPassword() {
  const errEl = document.getElementById('supplierPasswordErr');
  if (errEl) errEl.textContent = '';
  const next = document.getElementById('supplierNewPassword')?.value || '';
  const confirm = document.getElementById('supplierConfirmPassword')?.value || '';
  if (next.length < 8) {
    if (errEl) errEl.textContent = 'Use at least 8 characters.';
    return;
  }
  if (next !== confirm) {
    if (errEl) errEl.textContent = 'The passwords do not match.';
    return;
  }
  const authUser = _supabaseAuthSession?.user;
  if (!db?.auth || !authUser) {
    if (errEl) errEl.textContent = 'Open the sign-in link from your email, then choose a password.';
    return;
  }
  const btn = document.getElementById('supplierPasswordBtn');
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.auth.updateUser({
      password: next,
      data: { password_set: true, must_set_password: false },
    });
    if (error) throw error;
    if (data?.user) {
      _supabaseAuthSession = Object.assign({}, _supabaseAuthSession, { user: data.user });
    }
    markSupplierPasswordSet(authUser.id);
    ['supplierNewPassword', 'supplierConfirmPassword'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const pending = _pendingSupplierUser;
    _pendingSupplierUser = null;
    const panel = document.getElementById('supplierPasswordPanel');
    if (panel) panel.style.display = 'none';
    if (pending) await loginUser(pending);
  } catch (e) {
    if (errEl) errEl.textContent = e.message || 'Could not save the password.';
  } finally {
    if (btn) btn.disabled = false;
  }
}

function myRecoveryEmail() {
  const cached = (_stUsersCache || []).find(u => u.id === currentUser?.id);
  return String((cached && cached.recovery) || currentUser?.recovery || '').trim();
}

function toggleMyRecoveryEmail() {
  const on = document.getElementById('acctRecoveryOn')?.checked;
  const form = document.getElementById('acctRecoveryForm');
  if (form) form.style.display = on ? '' : 'none';
}

function refreshMyAccountSecurity() {
  const email = _supabaseAuthSession?.user?.email || '';
  const passNote = document.getElementById('acctPasswordNote');
  const passForm = document.getElementById('acctPasswordForm');
  if (passNote && passForm) {
    if (email) {
      passForm.style.display = '';
      passNote.textContent = 'Signed in as ' + email + '. This replaces the temporary password. Supabase Auth stores it for this email, so no new table is needed.';
    } else {
      passForm.style.display = 'none';
      passNote.textContent = 'Sign in with email and password before changing it.';
    }
  }
  const rec = myRecoveryEmail();
  const on = document.getElementById('acctRecoveryOn');
  const form = document.getElementById('acctRecoveryForm');
  const input = document.getElementById('acctRecoveryEmail');
  if (on) on.checked = !!rec;
  if (form) form.style.display = rec || (on && on.checked) ? '' : 'none';
  if (input && !input.value) input.value = rec;
}

async function saveMyRecoveryEmail() {
  const msg = document.getElementById('acctRecoveryMsg');
  if (msg) msg.textContent = '';
  if (!db?.rpc) {
    if (msg) msg.textContent = 'Connect to the lab database first.';
    return;
  }
  const on = document.getElementById('acctRecoveryOn')?.checked;
  const raw = on ? (document.getElementById('acctRecoveryEmail')?.value || '') : '';
  const email = String(raw).trim().toLowerCase();
  if (on && (!email || email.indexOf('@') < 1)) {
    if (msg) msg.textContent = 'Enter a recovery email, or uncheck the box.';
    return;
  }
  try {
    const { data, error } = await db.rpc('st_set_my_recovery_email', { p_email: email });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    const saved = (row && row.recovery_email) || email;
    if (currentUser) currentUser.recovery = saved;
    if (_stUsersCache && currentUser?.id) {
      _stUsersCache = _stUsersCache.map(u => u.id === currentUser.id ? { ...u, recovery: saved } : u);
    }
    if (msg) msg.textContent = saved
      ? 'Recovery email saved. Forgot password will email ' + saved + '.'
      : 'Recovery email cleared.';
    showToast(saved ? 'Recovery email saved.' : 'Recovery email cleared.', 'success');
    refreshMyAccountSecurity();
  } catch (e) {
    const rawErr = e.message || String(e);
    const missing = /could not find|does not exist|schema cache|PGRST202|42883/i.test(rawErr);
    if (msg) msg.textContent = missing
      ? 'The people directory SQL has not been run yet. An administrator copies it under People and runs it once in the Supabase SQL editor.'
      : rawErr;
  }
}

async function changeMyPassword() {
  const msg = document.getElementById('acctPasswordMsg');
  if (msg) msg.textContent = '';
  const email = _supabaseAuthSession?.user?.email || '';
  const current = document.getElementById('acctCurrentPassword')?.value || '';
  const next = document.getElementById('acctNewPassword')?.value || '';
  const confirm = document.getElementById('acctConfirmPassword')?.value || '';
  if (!email || !db?.auth) {
    if (msg) msg.textContent = 'Sign in with email and password before changing it.';
    return;
  }
  if (!current || !next) {
    if (msg) msg.textContent = 'Enter your current password and a new one.';
    return;
  }
  if (next.length < 8) {
    if (msg) msg.textContent = 'Use at least 8 characters.';
    return;
  }
  if (next !== confirm) {
    if (msg) msg.textContent = 'The new passwords do not match.';
    return;
  }
  if (next === current) {
    if (msg) msg.textContent = 'Choose a password that is different from the current one.';
    return;
  }
  try {
    const { error: checkErr } = await db.auth.signInWithPassword({ email, password: current });
    if (checkErr) throw new Error('Current password is wrong.');
    const { error } = await db.auth.updateUser({ password: next });
    if (error) throw error;
    ['acctCurrentPassword', 'acctNewPassword', 'acctConfirmPassword'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    if (msg) msg.textContent = 'Password updated. Use it the next time you sign in.';
    showToast('Password updated.', 'success');
  } catch (e) {
    if (msg) msg.textContent = e.message || 'Could not update the password.';
  }
}

function updateAuthStatusLine() {
  const el = document.getElementById('authStatusLine');
  if (!el) return;
  const mode = getAuthMode();
  const modeLabel = { auto: 'Auto', required: 'Required' }[mode] || mode;
  let line = 'Mode: ' + modeLabel;
  if (mode === 'auto' && window._anonBlocked) line += ' · database requires sign-in';
  if (_supabaseAuthSession?.user?.email) line += ' · signed in as ' + _supabaseAuthSession.user.email;
  else if (isAuthRequired()) line += ' · not signed in';
  el.textContent = line;
  el.style.color = isAuthRequired() && !_supabaseAuthSession ? 'var(--gold)' : 'var(--muted)';
}

async function refreshAuthProvisionUI() {
  const section = document.getElementById('authProvisionSection');
  const inviteSection = document.getElementById('supplierInviteSection');
  const pmInviteSection = document.getElementById('pmInviteSection');
  const consultantInviteSection = document.getElementById('consultantInviteSection');
  const ccrlInviteSection = document.getElementById('ccrlInviteSection');
  const sel = document.getElementById('authModeSelect');
  if (sel) sel.value = getAuthMode();
  updateAuthStatusLine();
  const isAdmin = currentUser?.role === 'admin';
  const showAdminCloud = isAdmin && window._dbConnected;
  if (inviteSection) inviteSection.style.display = showAdminCloud ? 'block' : 'none';
  if (pmInviteSection) pmInviteSection.style.display = showAdminCloud ? 'block' : 'none';
  if (consultantInviteSection) consultantInviteSection.style.display = showAdminCloud ? 'block' : 'none';
  if (ccrlInviteSection) ccrlInviteSection.style.display = showAdminCloud ? 'block' : 'none';
  if (!section) return;
  section.style.display = showAdminCloud ? 'block' : 'none';
  const appSel = document.getElementById('ap_app_user');
  if (!appSel || !isAdmin) return;
  const users = await getUsers();
  appSel.innerHTML = '<option value="">— Link to LabTrak user (optional) —</option>' +
    users.map(u => '<option value="' + u.id + '">' + u.name + ' (' + (ROLE_DEFS[u.role]?.label || u.role) + ')</option>').join('');
}

function setSupplierActionMsg(id, text, kind) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text || '';
  el.classList.remove('ok', 'bad', 'wait');
  if (kind) el.classList.add(kind);
}
function loadSupabaseSettings() {
  const urlEl = document.getElementById('sbUrl');
  const keyEl = document.getElementById('sbKey');
  if (!urlEl || !keyEl) return;
  urlEl.value = readStoredSbUrl();
  keyEl.value = readStoredSbKey();
  const authSel = document.getElementById('authModeSelect');
  if (authSel) authSel.value = getAuthMode();
}

function persistSupabaseSettings() {
  const url = (document.getElementById('sbUrl')?.value.trim() || SB_URL_DEFAULT).replace(/\/$/, '');
  const key = document.getElementById('sbKey')?.value.trim() || SB_KEY_DEFAULT;
  if (url) {
    localStorage.setItem(SB_URL_STORAGE_KEY, url);
    localStorage.setItem('geotrak_sb_url', url);
  }
  if (key) {
    localStorage.setItem(SB_KEY_STORAGE_KEY, key);
    localStorage.setItem('geotrak_sb_anon_key', key);
  }
}

function updateSupabaseStatus() {
  const el = document.getElementById('sbConnStatus');
  if (!el) return;
  const synced = window._dbConnected && navigator.onLine;
  const url = document.getElementById('sbUrl')?.value.trim() || '';
  const host = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (window._syncInProgress) {
    el.textContent = '↻ Syncing with database…';
    el.style.color = '#93c5fd';
  } else if (synced && host) {
    el.textContent = '✓ Synced to ' + host;
    el.style.color = 'var(--green2)';
  } else if (!navigator.onLine) {
    el.textContent = 'Local mode — data saved on this device until connected';
    el.style.color = 'var(--muted)';
  } else {
    el.textContent = 'Local mode — connect URL and key in Settings';
    el.style.color = 'var(--muted)';
  }
}

function getPendingSyncBreakdown() {
  const read = (key) => {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  };
  const readTickets = () => {
    const out = [];
    const seen = {};
    const add = (arr) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((item) => {
        const id = item && item.client_op_id;
        if (id && seen[id]) return;
        if (id) seen[id] = true;
        out.push(item);
      });
    };
    add(read('labtrak_ticket_queue'));
    try {
      const uid = (typeof currentUser === 'object' && currentUser && (currentUser.id || currentUser.app_user_id)) || '';
      if (uid) add(read('labtrak_ticket_queue:' + String(uid).trim()));
    } catch (e) {}
    return out;
  };
  return {
    offline: read('labtrak_offline_queue'),
    history: read('labtrak_history_queue'),
    concrete: read('st_concrete_sync_queue'),
    tickets: readTickets(),
  };
}

function getPendingSyncCount() {
  const b = getPendingSyncBreakdown();
  return b.offline.length + b.history.length + b.concrete.length + (b.tickets ? b.tickets.length : 0);
}

function isValidUuid(v) {
  return typeof v === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
}

function isPermanentDbError(err) {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || String(err)).toLowerCase();
  if (['22P02', '42501', 'PGRST301', '23503'].includes(code)) return true;
  if (msg.includes('row-level security') || msg.includes('permission denied')) return true;
  if (msg.includes('invalid input syntax for type uuid')) return true;
  return false;
}

function isRetryableHistoryError(err) {
  if (!err) return false;
  if (isPermanentDbError(err)) return false;
  const msg = (err.message || String(err)).toLowerCase();
  return msg.includes('fetch') || msg.includes('network') || msg.includes('failed to fetch');
}

function sanitizeHistoryEntry(entry) {
  const row = { ...entry };
  delete row.created_at;
  if (row.sample_id && !isValidUuid(row.sample_id)) row.sample_id = null;
  return row;
}

function describePendingSyncQueues() {
  const b = getPendingSyncBreakdown();
  const parts = [];
  if (b.offline.length) parts.push(b.offline.length + ' data change' + (b.offline.length !== 1 ? 's' : ''));
  if (b.history.length) parts.push(b.history.length + ' audit log' + (b.history.length !== 1 ? 's' : ''));
  if (b.concrete.length) parts.push(b.concrete.length + ' concrete record' + (b.concrete.length !== 1 ? 's' : ''));
  if (b.tickets && b.tickets.length) parts.push(b.tickets.length + ' ticket action' + (b.tickets.length !== 1 ? 's' : ''));
  return parts.join(', ');
}

function setDbConnected(connected) {
  window._dbConnected = !!connected;
  const dot = document.getElementById('connDot');
  if (dot) dot.classList.toggle('off', !connected);
  updateSyncStatusChip();
  if (connected) pullSharedOfficeSettings();
}

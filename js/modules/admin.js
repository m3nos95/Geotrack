function saveEmailSettings() {
  const gmail = (document.getElementById('sl_gmail_user')?.value || '').trim();
  const appPass = (document.getElementById('sl_gmail_app_password')?.value || '').replace(/\s+/g, '');
  const statusEl = document.getElementById('emailSettingsStatus');
  if (typeof scSaveInternalConfig === 'function') {
    const internalEmails = (document.getElementById('sl_internal_dist')?.value || '').trim();
    const ccEl = document.getElementById('sl_cc_lab_source');
    scSaveInternalConfig({
      emails: internalEmails,
      ccLabOnSourceCopies: ccEl ? !!ccEl.checked : true,
    });
    if (typeof scRenderExternalEmailAudit === 'function') scRenderExternalEmailAudit('sl_external_email_audit');
  }
  if (!gmail) {
    localStorage.removeItem('sl_gmail_from');
    localStorage.removeItem('sl_gmail_app_password');
    sharedOfficeSave('gmail', { from: '' });
    if (statusEl) statusEl.textContent = '';
    showToast('Gmail settings cleared', 'info');
    return;
  }
  localStorage.setItem('sl_gmail_from', gmail);
  sharedOfficeSave('gmail', { from: gmail });
  if (appPass) {
    if (!isValidAppPassword(appPass)) {
      showToast('App password must be exactly 16 characters (not your regular Gmail password)', 'error');
      return;
    }
    localStorage.setItem('sl_gmail_app_password', appPass);
    if (statusEl) statusEl.textContent = '✓ Gmail configured: ' + gmail;
    showToast('Gmail settings saved ✓', 'success');
  } else {
    localStorage.removeItem('sl_gmail_app_password');
    if (statusEl) statusEl.textContent = '✓ ' + gmail + ' — using app password from Supabase secrets';
    showToast('Address saved — will use Supabase GMAIL_APP_PASSWORD secret if set', 'success');
  }
}

async function testGmailSettings() {
  if (!db) { showToast('Connect to Supabase first', 'error'); return; }
  const { user, pass } = getGmailCredentials();
  if (!user) { showToast('Enter your Gmail address first', 'error'); return; }
  showToast('Sending test email to ' + user + '…', 'info');
  const body = {
    to: user,
    subject: 'LabTrak Gmail test',
    filename: 'test.pdf',
    pdfBase64: 'JVBERi0xLjQKJeLjz9MKMSAwIG9iago8PAovVHlwZSAvQ2F0YWxvZwovUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9iago8PAovVHlwZSAvUGFnZXMKL0NvdW50IDEKL0tpZHMgWzMgMCBSXQo+PgplbmRvYmoKMyAwIG9iago8PAovVHlwZSAvUGFnZQovUGFyZW50IDIgMCBSCi9NZWRpYUJveCBbMCAwIDYxMiA3OTJdCi9Db250ZW50cyA0IDAgUgo+PgplbmRvYmoKNCAwIG9iago8PAovTGVuZ3RoIDQ0Cj4+CnN0cmVhbQpCVAovRjEgMjQgVGYKNzAgNzIwIFRkCihUZXN0KSBUagpFVAplbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA1CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAxNSAwMDAwMCBuIAowMDAwMDAwMDc0IDAwMDAwIG4gCjAwMDAwMDAxMjAgMDAwMDAgbiAKMDAwMDAwMDE5MyAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDUKL1Jvb3QgMSAwIFIKPj4Kc3RhcnR4cmVmCjI5NAolJUVPRgo=',
    gmailUser: user,
    reportType: 'Test',
    contract: '—', testNo: '—', material: '—', location: '—',
    dateSampled: '—', dateTested: '—', result: 'TEST', reportedBy: 'LabTrak',
    road: '—', contractor: '—',
  };
  if (isValidAppPassword(pass)) body.gmailAppPassword = pass;
  try {
    const { data, error } = await db.functions.invoke('send-report-email', { body });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    showToast('Test email sent to ' + user + ' ✓', 'success');
  } catch (e) {
    const parsed = await parseInvokeError(e);
    showToast('Test failed: ' + formatEmailSendError(parsed), 'error');
  }
}

function sqlBlobText(id) {
  const el = document.getElementById(id);
  if (!el) return '';
  if (el.tagName === 'TEMPLATE') return (el.textContent || el.innerHTML || '').trim();
  return (el.textContent || '').trim();
}

// The SQL behind the copy buttons lives in sql/*.sql. It is fetched on click
// (labtrak-sw.js precaches every file, so it also works offline) and written into
// the page's empty <template>/<pre>, so the copy and show-on-failure code below
// reads it the same way it read the inlined SQL.
const _sqlFileText = {};
async function loadSqlFile(name) {
  if (_sqlFileText[name]) return _sqlFileText[name];
  try {
    const res = await fetch('sql/' + name + '?v=' + APP_BUILD);
    if (!res.ok) return '';
    const text = (await res.text()).trim();
    if (text) _sqlFileText[name] = text;
    return text;
  } catch (e) {
    return '';
  }
}

async function fillSqlBlob(id, name) {
  const text = await loadSqlFile(name);
  const el = document.getElementById(id);
  if (el && text && !(el.textContent || '').trim()) el.textContent = text;
  return text;
}

function markSupplierSqlCopy(ok, text) {
  const btn = document.getElementById('siCopySqlBtn');
  setSupplierActionMsg('siCopyMsg', text, ok ? 'ok' : 'bad');
  if (btn) {
    btn.textContent = ok ? 'Copied' : 'Copy role SQL';
    btn.classList.toggle('si-copied', !!ok);
  }
  showToast(text, ok ? 'success' : 'error');
  if (ok && btn) {
    setTimeout(() => {
      if (btn.textContent === 'Copied') {
        btn.textContent = 'Copy role SQL';
        btn.classList.remove('si-copied');
      }
    }, 5000);
  }
}

function markSupplierSetupCopy(btnId, idleLabel, msgId, ok, text) {
  const btn = document.getElementById(btnId);
  setSupplierActionMsg(msgId, text, ok ? 'ok' : 'bad');
  if (btn) {
    btn.textContent = ok ? 'Copied' : idleLabel;
    btn.classList.toggle('si-copied', !!ok);
  }
  showToast(text, ok ? 'success' : 'error');
  if (ok && btn) {
    setTimeout(() => {
      if (btn.textContent === 'Copied') {
        btn.textContent = idleLabel;
        btn.classList.remove('si-copied');
      }
    }, 5000);
  }
}

function copySupplierEmailTemplate() {
  const template = sqlBlobText('siEmailTemplate');
  if (!template || template.indexOf('{{ .TokenHash }}') < 0) {
    markSupplierSetupCopy('siCopyEmailBtn', 'Copy email template', 'siEmailMsg', false, 'The email template is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyEmailBtn', 'Copy email template', 'siEmailMsg', true, 'Copied. Paste the Invite user block and the Magic link block into Supabase Authentication → Emails, then save both.');
  const failed = () => {
    markSupplierSetupCopy('siCopyEmailBtn', 'Copy email template', 'siEmailMsg', false, 'Could not copy automatically. Try again, or paste from the page source.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(template).then(copied).catch(() => {
      if (copyTextFallback(template)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(template)) copied();
  else failed();
}

async function copySupplierRoleSql() {
  await fillSqlBlob('siRoleSql', 'supplier-role.sql');
  const sql = sqlBlobText('siRoleSql');
  if (!sql) {
    markSupplierSqlCopy(false, 'The role SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSqlCopy(true, 'Copied. Paste it into the Supabase SQL editor and click Run.');
  const failed = () => {
    markSupplierSqlCopy(false, 'Could not copy automatically. Try again.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function copyMixDesignSql() {
  await fillSqlBlob('siMixSql', 'mix-designs.sql');
  const sql = sqlBlobText('siMixSql');
  if (!sql || sql.indexOf('CREATE TABLE IF NOT EXISTS public.mix_designs') < 0) {
    markSupplierSetupCopy('siCopyMixBtn', 'Copy mix design SQL', 'siMixMsg', false, 'The mix design SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyMixBtn', 'Copy mix design SQL', 'siMixMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run. Once is enough.');
  const failed = () => {
    markSupplierSetupCopy('siCopyMixBtn', 'Copy mix design SQL', 'siMixMsg', false, 'Could not copy automatically. Try again.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function copyMixCompanySql() {
  await fillSqlBlob('siMixCompanySql', 'mix-company.sql');
  const sql = sqlBlobText('siMixCompanySql');
  if (!sql || sql.indexOf('UPDATE public.mix_designs AS m') < 0) {
    markSupplierSetupCopy('siCopyMixCompanyBtn', 'Copy mix company SQL', 'siMixCompanyMsg', false, 'The mix company SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyMixCompanyBtn', 'Copy mix company SQL', 'siMixCompanyMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run. Once is enough. Safe to run again. Do not re-run 20261220.');
  const failed = () => {
    markSupplierSetupCopy('siCopyMixCompanyBtn', 'Copy mix company SQL', 'siMixCompanyMsg', false, 'Could not copy automatically. Open supabase/migrations/20261222_mix_company_attach.sql and paste it into the SQL editor.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function copyTicketSql() {
  await fillSqlBlob('siTicketSql', 'concrete-tickets.sql');
  const sql = sqlBlobText('siTicketSql');
  if (!sql || sql.indexOf('CREATE TABLE IF NOT EXISTS public.concrete_tickets') < 0) {
    markSupplierSetupCopy('siCopyTicketBtn', 'Copy ticket SQL', 'siTicketMsg', false, 'The ticket SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyTicketBtn', 'Copy ticket SQL', 'siTicketMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run. Once is enough.');
  const failed = () => {
    markSupplierSetupCopy('siCopyTicketBtn', 'Copy ticket SQL', 'siTicketMsg', false, 'Could not copy automatically. Try again.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function copyEticketUpgradeSql() {
  await fillSqlBlob('siEticketUpgradeSql', 'eticket-upgrade.sql');
  const sql = sqlBlobText('siEticketUpgradeSql');
  if (!sql || sql.indexOf('ticket_apply_spec_fields') < 0) {
    markSupplierSetupCopy('siCopyEticketUpgradeBtn', 'Copy e-ticket upgrade SQL', 'siEticketUpgradeMsg', false, 'The e-ticket upgrade SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyEticketUpgradeBtn', 'Copy e-ticket upgrade SQL', 'siEticketUpgradeMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run before this merge. Once is enough. Safe to run again.');
  const failed = () => {
    markSupplierSetupCopy('siCopyEticketUpgradeBtn', 'Copy e-ticket upgrade SQL', 'siEticketUpgradeMsg', false, 'Could not copy automatically. Open supabase/migrations/20261220_eticket_deldot.sql and paste it into the SQL editor.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function copyEticketReviewSql() {
  await fillSqlBlob('siEticketReviewSql', 'eticket-review.sql');
  const sql = sqlBlobText('siEticketReviewSql');
  if (!sql || sql.indexOf('ticket_packages_staff_select') < 0) {
    markSupplierSetupCopy('siCopyEticketReviewBtn', 'Copy e-ticket review SQL', 'siEticketReviewMsg', false, 'The e-ticket review SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyEticketReviewBtn', 'Copy e-ticket review SQL', 'siEticketReviewMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run. Once is enough. Safe to run again. Do not re-run 20261220 or 20261222.');
  const failed = () => {
    markSupplierSetupCopy('siCopyEticketReviewBtn', 'Copy e-ticket review SQL', 'siEticketReviewMsg', false, 'Could not copy automatically. Open supabase/migrations/20261223_eticket_review_fixes.sql and paste it into the SQL editor.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}


async function copySupplierProfileSql() {
  await fillSqlBlob('siProfileSql', 'supplier-profiles.sql');
  const sql = sqlBlobText('siProfileSql');
  if (!sql || sql.indexOf('CREATE TABLE IF NOT EXISTS public.supplier_profiles') < 0) {
    markSupplierSetupCopy('siCopyProfileBtn', 'Copy company profile SQL', 'siProfileMsg', false, 'The company profile SQL is missing from this page.');
    return;
  }
  const copied = () => markSupplierSetupCopy('siCopyProfileBtn', 'Copy company profile SQL', 'siProfileMsg', true, 'Copied. Paste it into the Supabase SQL editor and click Run. Once is enough.');
  const failed = () => {
    markSupplierSetupCopy('siCopyProfileBtn', 'Copy company profile SQL', 'siProfileMsg', false, 'Could not copy automatically. Try again.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(copied).catch(() => {
      if (copyTextFallback(sql)) copied();
      else failed();
    });
    return;
  }
  if (copyTextFallback(sql)) copied();
  else failed();
}

async function inviteProjectManager() {
  const btn = document.getElementById('pmInviteBtn');
  const fail = (text) => {
    setSupplierActionMsg('pmInviteMsg', text, 'bad');
    showToast(text.length > 140 ? 'Invite failed. See the note under the form.' : text, 'error');
  };
  setSupplierActionMsg('pmInviteMsg', '', '');
  if (currentUser?.role !== 'admin') {
    fail('Admin only');
    return;
  }
  if (!db || !window._dbConnected) {
    fail('Connect to Supabase first');
    return;
  }
  const name = document.getElementById('pm_name')?.value.trim() || '';
  const email = document.getElementById('pm_email')?.value.trim() || '';
  if (name.length < 2 || !email) {
    fail('Enter the project manager name and email');
    return;
  }
  if (!_supabaseAuthSession) {
    fail('Sign in with your admin email first. This sends the link without signing you out.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
  }
  setSupplierActionMsg('pmInviteMsg', 'Sending the sign-in link…', 'wait');
  let sent = false;
  try {
    const redirectTo = (location.protocol === 'http:' || location.protocol === 'https:')
      ? (location.origin + location.pathname)
      : LT_TENANT.site.authRedirect;
    const { data, error } = await db.functions.invoke('invite-supplier', {
      body: { name, email, role: 'pm', redirectTo },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    const note = data?.needsPassword === false
      ? name + ' already has a password. They sign in with ' + email + ' and that password.'
      : 'Sign-in link sent to ' + email + '. The first time they open it, they choose a password. After that they sign in here with that email and password. Their portal shows projects where they are the project manager.';
    setSupplierActionMsg('pmInviteMsg', note, 'ok');
    showToast('Sign-in link sent to ' + email, 'success');
    sent = true;
    const nameEl = document.getElementById('pm_name');
    const emailEl = document.getElementById('pm_email');
    if (nameEl) nameEl.value = '';
    if (emailEl) emailEl.value = '';
    _stUsersCache = null;
    await getUsers();
    if (typeof umRenderUsers === 'function') umRenderUsers();
  } catch (e) {
    let parsed = await parseInvokeError(e);
    if (/failed to send a request|function was not found|not found|404/i.test(parsed)) {
      parsed = 'Invite service is not deployed yet. From the project folder run: supabase functions deploy invite-supplier';
    }
    fail(parsed);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = sent ? 'Link sent' : 'Send sign-in link';
      if (sent) {
        setTimeout(() => {
          if (btn.textContent === 'Link sent') btn.textContent = 'Send sign-in link';
        }, 5000);
      }
    }
  }
}

async function inviteConsultant() {
  const btn = document.getElementById('consultantInviteBtn');
  const fail = (text) => {
    setSupplierActionMsg('consultantInviteMsg', text, 'bad');
    showToast(text.length > 140 ? 'Invite failed. See the note under the form.' : text, 'error');
  };
  setSupplierActionMsg('consultantInviteMsg', '', '');
  if (currentUser?.role !== 'admin') {
    fail('Admin only');
    return;
  }
  if (!db || !window._dbConnected) {
    fail('Connect to Supabase first');
    return;
  }
  const name = document.getElementById('consultant_name')?.value.trim() || '';
  const email = document.getElementById('consultant_email')?.value.trim() || '';
  if (name.length < 2 || !email) {
    fail('Enter the consultant name and email');
    return;
  }
  if (!_supabaseAuthSession) {
    fail('Sign in with your admin email first. This sends the link without signing you out.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
  }
  setSupplierActionMsg('consultantInviteMsg', 'Sending the sign-in link…', 'wait');
  let sent = false;
  try {
    const redirectTo = window.location.href.split('#')[0].split('?')[0];
    const { data, error } = await db.functions.invoke('invite-supplier', {
      body: { name, email, role: 'consultant', redirectTo },
    });
    if (error) throw error;
    if (data && data.error) throw new Error(data.error);
    const note = data?.resent
      ? 'Sign-in link resent to ' + email + '. Assign their projects in the People directory below.'
      : 'Sign-in link sent to ' + email + '. Assign their projects in the People directory below.';
    setSupplierActionMsg('consultantInviteMsg', note, 'ok');
    showToast('Sign-in link sent to ' + email, 'success');
    sent = true;
    const nameEl = document.getElementById('consultant_name');
    const emailEl = document.getElementById('consultant_email');
    if (nameEl) nameEl.value = '';
    if (emailEl) emailEl.value = '';
    _stUsersCache = null;
    await getUsers();
    if (typeof umRenderUsers === 'function') umRenderUsers();
  } catch (e) {
    let parsed = await parseInvokeError(e);
    if (/failed to send a request|function was not found|not found|404/i.test(parsed)) {
      parsed = 'Invite service is not deployed yet. From the project folder run: supabase functions deploy invite-supplier';
    }
    fail(parsed);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = sent ? 'Link sent' : 'Send sign-in link';
      if (sent) {
        setTimeout(() => {
          if (btn.textContent === 'Link sent') btn.textContent = 'Send sign-in link';
        }, 5000);
      }
    }
  }
}

async function inviteCcrlAssessor() {
  const btn = document.getElementById('ccrlInviteBtn');
  const fail = (text) => {
    setSupplierActionMsg('ccrlInviteMsg', text, 'bad');
    showToast(text.length > 140 ? 'Invite failed. See the note under the form.' : text, 'error');
  };
  setSupplierActionMsg('ccrlInviteMsg', '', '');
  if (currentUser?.role !== 'admin') {
    fail('Admin only');
    return;
  }
  if (!db || !window._dbConnected) {
    fail('Connect to Supabase first');
    return;
  }
  const name = document.getElementById('ccrl_name')?.value.trim() || '';
  const email = document.getElementById('ccrl_email')?.value.trim() || '';
  if (name.length < 2 || !email) {
    fail('Enter the assessor name and email');
    return;
  }
  if (!_supabaseAuthSession) {
    fail('Sign in with your admin email first. This sends the link without signing you out.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
  }
  setSupplierActionMsg('ccrlInviteMsg', 'Sending the sign-in link…', 'wait');
  let sent = false;
  try {
    const redirectTo = (location.protocol === 'http:' || location.protocol === 'https:')
      ? (location.origin + location.pathname)
      : LT_TENANT.site.authRedirect;
    const { data, error } = await db.functions.invoke('invite-supplier', {
      body: { name, email, role: 'ccrl', redirectTo },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    const note = data?.needsPassword === false
      ? name + ' already has a password. They sign in with ' + email + ' and that password. Their portal is R-18 only.'
      : 'Sign-in link sent to ' + email + '. The first time they open it, they choose a password. After that they sign in here with that email and password. They see R-18 only and cannot change records.';
    setSupplierActionMsg('ccrlInviteMsg', note, 'ok');
    showToast('Sign-in link sent to ' + email, 'success');
    sent = true;
    const nameEl = document.getElementById('ccrl_name');
    const emailEl = document.getElementById('ccrl_email');
    if (nameEl) nameEl.value = '';
    if (emailEl) emailEl.value = '';
    _stUsersCache = null;
    await getUsers();
    if (typeof umRenderUsers === 'function') umRenderUsers();
  } catch (e) {
    let parsed = await parseInvokeError(e);
    if (/failed to send a request|function was not found|not found|404/i.test(parsed)) {
      parsed = 'Invite service is not deployed yet. From the project folder run: supabase functions deploy invite-supplier';
    }
    fail(parsed);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = sent ? 'Link sent' : 'Send sign-in link';
      if (sent) {
        setTimeout(() => {
          if (btn.textContent === 'Link sent') btn.textContent = 'Send sign-in link';
        }, 5000);
      }
    }
  }
}

async function inviteConcreteSupplier() {
  const btn = document.getElementById('siInviteBtn');
  const fail = (text) => {
    setSupplierActionMsg('siInviteMsg', text, 'bad');
    showToast(text.length > 140 ? 'Invite failed. See the note under the form.' : text, 'error');
  };
  setSupplierActionMsg('siInviteMsg', '', '');
  if (currentUser?.role !== 'admin') {
    fail('Admin only');
    return;
  }
  if (!db || !window._dbConnected) {
    fail('Connect to Supabase first');
    return;
  }
  const name = document.getElementById('si_name')?.value.trim() || '';
  const email = document.getElementById('si_email')?.value.trim() || '';
  if (name.length < 2 || !email) {
    fail('Enter the plant name and email');
    return;
  }
  if (!_supabaseAuthSession) {
    fail('Sign in with your admin email first. This sends the plant a link without signing you out.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Sending…';
  }
  setSupplierActionMsg('siInviteMsg', 'Sending the sign-in link…', 'wait');
  let sent = false;
  try {
    const redirectTo = (location.protocol === 'http:' || location.protocol === 'https:')
      ? (location.origin + location.pathname)
      : LT_TENANT.site.authRedirect;
    const { data, error } = await db.functions.invoke('invite-supplier', {
      body: { name, email, redirectTo },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    let note;
    if (data?.needsPassword === false) {
      note = name + ' already has a password. They sign in any time with ' + email + ' and that password. A sign-in link was also emailed in case they need it.';
    } else if (data?.alreadyExisted) {
      note = 'Sign-in link sent to ' + email + '. The first time they open it, they choose a password. After that they sign in with this email and password.';
    } else {
      note = 'Sign-in link sent to ' + email + '. The first time they open it, they choose a password. After that they sign in here with that email and password. They do not need another link.';
    }
    setSupplierActionMsg('siInviteMsg', note, 'ok');
    showToast('Sign-in link sent to ' + email, 'success');
    sent = true;
    const nameEl = document.getElementById('si_name');
    const emailEl = document.getElementById('si_email');
    if (nameEl) nameEl.value = '';
    if (emailEl) emailEl.value = '';
    _stUsersCache = null;
    await getUsers();
    if (typeof umRenderUsers === 'function') umRenderUsers();
  } catch (e) {
    let parsed = await parseInvokeError(e);
    if (/failed to send a request|function was not found|not found|404/i.test(parsed)) {
      parsed = 'Invite service is not deployed yet. From the project folder run: supabase functions deploy invite-supplier';
    }
    fail(parsed);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = sent ? 'Link sent' : 'Send sign-in link';
      if (sent) {
        setTimeout(() => {
          if (btn.textContent === 'Link sent') btn.textContent = 'Send sign-in link';
        }, 5000);
      }
    }
  }
}

async function adminProvisionAuthUser() {
  const msgEl = document.getElementById('apProvisionMsg');
  if (msgEl) msgEl.textContent = '';
  if (currentUser?.role !== 'admin') {
    showToast('Admin only', 'error');
    return;
  }
  const email = document.getElementById('ap_email')?.value.trim();
  const password = document.getElementById('ap_password')?.value || '';
  const role = document.getElementById('ap_role')?.value || 'field';
  const appUserId = document.getElementById('ap_app_user')?.value || '';
  const displayName = document.getElementById('ap_display_name')?.value.trim() || '';
  const existingAuthId = document.getElementById('ap_auth_uuid')?.value.trim() || '';
  let linkedName = displayName;
  if (appUserId) {
    const users = await getUsers();
    const linked = users.find(u => u.id === appUserId);
    if (linked && !linkedName) linkedName = linked.name;
  }
  const profileRow = (authUserId) => ({
    auth_user_id: authUserId,
    app_user_id: appUserId || null,
    display_name: linkedName || (email ? email.split('@')[0] : 'User'),
    role,
    can_approve_reports: role === 'admin',
    active: true,
  });
  try {
    if (existingAuthId) {
      const { error: pErr } = await db.from('st_user_profiles').upsert(profileRow(existingAuthId), { onConflict: 'auth_user_id' });
      if (pErr) throw pErr;
      if (msgEl) msgEl.textContent = 'Profile linked to Auth user ' + existingAuthId.slice(0, 8) + '…';
      showToast('Auth profile linked ✓', 'success');
      return;
    }
    if (isAuthRequired() && _supabaseAuthSession) {
      throw new Error('Create the user in Supabase Dashboard → Authentication, paste their UUID above, then click link. (Sign-up from here would sign you out.)');
    }
    if (!email || !password) {
      showToast('Enter email and password, or paste an Auth user UUID', 'error');
      return;
    }
    if (password.length < 8) {
      showToast('Password must be at least 8 characters', 'error');
      return;
    }
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: { data: { labtrak_role: role } },
    });
    if (error) throw error;
    const authUserId = data.user?.id;
    if (!authUserId) throw new Error('Sign-up did not return a user id.');
    const { error: pErr } = await db.from('st_user_profiles').upsert(profileRow(authUserId), { onConflict: 'auth_user_id' });
    if (pErr) throw pErr;
    const note = data.session
      ? email + ' provisioned ✓'
      : email + ' created — confirm email in Supabase if required, then sign in.';
    if (msgEl) msgEl.textContent = note;
    showToast('Auth account provisioned ✓', 'success');
    ['ap_email', 'ap_password', 'ap_display_name', 'ap_auth_uuid'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const appSel = document.getElementById('ap_app_user');
    if (appSel) appSel.value = '';
  } catch (e) {
    const msg = e.message || 'Provisioning failed';
    if (msgEl) msgEl.textContent = msg;
    showToast(msg, 'error');
  }
}

function showSetup() {
  if (typeof ccrlAssessor === 'function' && ccrlAssessor()) {
    showToast('CCRL assessors can look at R-18. Settings stay with LabTrak administrators.');
    return;
  }
  document.getElementById('setupOverlay').style.display = 'flex';
  navUpdateBackButton();
  loadSupabaseSettings();
  renderAppBuildStamp();
  updateSupabaseStatus();
  refreshAuthProvisionUI();
  refreshSessionActionsUI();
  renderSkinPicker();
  updateComfortModeUI();
  const isAdmin = currentUser && currentUser.role === 'admin';

  ['peopleDirectorySection','userMgmtSection','emailSettingsSection','manageTeamsSection','hubRestrictSection','approvalPathSection','teamAssignSection','contrakAccessSection','geotrakAccessSection','sosSqlSection','borelogSqlSection','labtrakSourceSqlSection']
    .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });

  if (!isAdmin) { const pdr = document.getElementById('peopleDirectoryRoot'); if (pdr) { pdr.innerHTML = ''; pdr.removeAttribute('data-pd-ready'); } const pdo = document.getElementById('pdOverlay'); if (pdo) pdo.remove(); }
  showDataMaintenancePanel(isAdmin);

  if (isAdmin) applyPermissionUnlockUI();
  else { showContrakAccessSection(); showGeoTrakAccessSection(); }

  const acct = document.getElementById('myAccountSection');
  if (acct) {
    acct.style.display = isAppSignedIn() ? 'block' : 'none';
    const nameEl = document.getElementById('myAccountName');
    if (nameEl && isAppSignedIn()) {
      const role = currentUser?.role || _authProfile?.role || '';
      nameEl.textContent = getDisplayFullName() + (role ? ' · ' + role.toUpperCase() : '');
    }
    refreshMyAccountSecurity();
  }

  initSetupCollapsibles();
  refreshSettingsGroupButtons();
}

const SETUP_COLLAPSE_KEY = 'labtrak_setup_collapse';

function setSetupSectionOpen(section, open) {
  if (!section) return;
  section.classList.toggle('is-open', open);
  const btn = section.querySelector('.setup-collapse-hdr');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function toggleSetupSection(btn) {
  const section = btn?.closest('.setup-collapse');
  if (!section || section.style.display === 'none') return;
  setSetupSectionOpen(section, !section.classList.contains('is-open'));
  saveSetupCollapseState();
  if (['userMgmtSection', 'manageTeamsSection', 'teamAssignSection'].indexOf(section.id) >= 0) {
    paintPeopleSettingsLists();
  }
}

function peopleSettingsSectionOpen(id) {
  const s = document.getElementById(id);
  return !!(s && s.style.display !== 'none' && s.classList.contains('is-open'));
}

function paintPeopleSettingsLists() {
  if (peopleSettingsSectionOpen('userMgmtSection') && typeof umRenderUsers === 'function') umRenderUsers();
  else { const el = document.getElementById('umUserList'); if (el) el.innerHTML = ''; if (typeof _umShown === 'number') _umShown = 40; }
  if (peopleSettingsSectionOpen('manageTeamsSection') && typeof renderCustomTeamList === 'function') renderCustomTeamList();
  else { const el = document.getElementById('customTeamList'); if (el) el.innerHTML = ''; }
  if (peopleSettingsSectionOpen('teamAssignSection') && typeof renderTeamAssignments === 'function') renderTeamAssignments();
  else { const el = document.getElementById('teamAssignList'); if (el) el.innerHTML = ''; }
}

function releasePeopleSettingsDom() {
  const pdr = document.getElementById('peopleDirectoryRoot');
  if (pdr) { pdr.innerHTML = ''; pdr.removeAttribute('data-pd-ready'); }
  ['umUserList', 'customTeamList', 'teamAssignList'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  const o = document.getElementById('pdOverlay');
  if (o) o.remove();
}

function collapsePeopleHeavySections() {
  // 583 stopped force-open but kept saved collapse. Aaron still had invite SQL,
  // user tiles, and the approver×tech grid all open from that session.
  ['supplierInviteSection', 'pmInviteSection', 'consultantInviteSection', 'ccrlInviteSection', 'authProvisionSection',
    'userMgmtSection', 'manageTeamsSection', 'teamAssignSection'].forEach(function (id) {
    const s = document.getElementById(id);
    if (s) setSetupSectionOpen(s, false);
  });
  const dir = document.getElementById('peopleDirectorySection');
  if (dir && dir.style.display !== 'none') setSetupSectionOpen(dir, true);
}

function initSetupCollapsibles() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETUP_COLLAPSE_KEY) || '{}'); } catch (e) { saved = {}; }
  document.querySelectorAll('#setupOverlay .setup-collapse, #settingsGroupOverlay .setup-collapse').forEach(section => {
    const id = section.id;
    let open;
    if (id && saved[id] !== undefined) open = !!saved[id];
    else open = section.dataset.setupOpen !== 'false';
    setSetupSectionOpen(section, open);
  });
}

function saveSetupCollapseState() {
  const state = {};
  document.querySelectorAll('#setupOverlay .setup-collapse, #settingsGroupOverlay .setup-collapse').forEach(section => {
    if (section.id) state[section.id] = section.classList.contains('is-open');
  });
  try { localStorage.setItem(SETUP_COLLAPSE_KEY, JSON.stringify(state)); } catch (e) {}
}

function unlockPermissions() {
  if (currentUser?.role === 'admin') applyPermissionUnlockUI();
}

function applyPermissionUnlockUI() {
  const isAdmin = currentUser && currentUser.role === 'admin';
  const mgmt = document.getElementById('userMgmtSection');
  if (mgmt && isAdmin) mgmt.style.display = 'block';
  const peopleDir = document.getElementById('peopleDirectorySection');
  if (peopleDir && isAdmin) peopleDir.style.display = 'block';
  else if (!isAdmin) { const pdr = document.getElementById('peopleDirectoryRoot'); if (pdr) { pdr.innerHTML = ''; pdr.removeAttribute('data-pd-ready'); } }

  const emailSect = document.getElementById('emailSettingsSection');
  if (emailSect && isAdmin) {
    emailSect.style.display = 'block';
    const gmailEl = document.getElementById('sl_gmail_user');
    if (gmailEl) gmailEl.value = localStorage.getItem('sl_gmail_from') || '';
    const gmailPassEl = document.getElementById('sl_gmail_app_password');
    if (gmailPassEl) gmailPassEl.value = localStorage.getItem('sl_gmail_app_password') || '';
    if (typeof scLoadInternalConfig === 'function') {
      scLoadInternalConfig().then(cfg => {
        const distEl = document.getElementById('sl_internal_dist');
        if (distEl) distEl.value = (cfg.emails || []).join(', ');
        const ccEl = document.getElementById('sl_cc_lab_source');
        if (ccEl) ccEl.checked = cfg.ccLabOnSourceCopies !== false;
        if (typeof scRenderExternalEmailAudit === 'function') scRenderExternalEmailAudit('sl_external_email_audit');
      });
    }
    const statusEl = document.getElementById('emailSettingsStatus');
    if (statusEl) {
      const { user, pass } = getGmailCredentials();
      if (user && pass) statusEl.textContent = '✓ Gmail configured: ' + user;
      else if (user) statusEl.textContent = '✓ ' + user + ' — using app password from Supabase secrets';
      else statusEl.textContent = '';
    }
  }

  const mteamSect = document.getElementById('manageTeamsSection');
  if (mteamSect && isAdmin) { mteamSect.style.display = 'block'; umRoleDropdownChanged(); }

  showDataMaintenancePanel(isAdmin);
  refreshAuthProvisionUI();

  const hubSect = document.getElementById('hubRestrictSection');
  if (hubSect && isAdmin) { hubSect.style.display = 'block'; renderHubRestrictions(); }

  const pathSect = document.getElementById('approvalPathSection');
  if (pathSect && isAdmin) { pathSect.style.display = 'block'; renderApprovalPaths(); }

  const teamSect = document.getElementById('teamAssignSection');
  if (teamSect && isAdmin) teamSect.style.display = 'block';

  showContrakAccessSection();
  showGeoTrakAccessSection();
  showSosSqlSection();
  showBorelogSqlSection();
  showLabtrakSourceSqlSection();
  showR18SqlSection();
  showGlossarySection();
}


function showSosSqlSection() {
  const sect = document.getElementById('sosSqlSection');
  if (!sect) return;
  sect.style.display = (currentUser && currentUser.role === 'admin') ? 'block' : 'none';
}

function showBorelogSqlSection() {
  const sect = document.getElementById('borelogSqlSection');
  if (!sect) return;
  sect.style.display = (currentUser && currentUser.role === 'admin') ? 'block' : 'none';
}

async function copyBorelogSql() {
  const pre = document.getElementById('borelogSql');
  await fillSqlBlob('borelogSql', 'borelog.sql');
  const sql = (pre && pre.textContent || '').trim();
  const done = () => { if (typeof showToast === 'function') showToast('BoreLog SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.', 'success'); };
  const failed = () => { if (pre) pre.style.display = 'block'; done(); };
  if (!sql || sql.indexOf('CREATE TABLE IF NOT EXISTS public.borelog_projects') < 0) {
    if (typeof showToast === 'function') showToast('The BoreLog SQL is missing from this page.', 'error');
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(sql).then(done).catch(() => {
      if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
      else failed();
    });
    return;
  }
  if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
  else failed();
}

function showLabtrakSourceSqlSection() {
  const sect = document.getElementById('labtrakSourceSqlSection');
  if (!sect) return;
  sect.style.display = (currentUser && currentUser.role === 'admin') ? 'block' : 'none';
}

function showR18SqlSection() {
  const sect = document.getElementById('r18SqlSection');
  if (!sect) return;
  sect.style.display = (currentUser && currentUser.role === 'admin') ? 'block' : 'none';
}

async function copyR18Sql() {
  const pre = document.getElementById('r18Sql');
  await fillSqlBlob('r18Sql', 'r18.sql');
  const sql = (pre && pre.textContent || '').trim();
  if (!sql || sql.indexOf('CREATE TABLE IF NOT EXISTS public.r18_test_methods') < 0) {
    if (typeof showToast === 'function') showToast('The R-18 SQL is missing from this page.', 'error');
    return;
  }
  copySqlText(
    sql,
    'R-18 SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.',
    'The R-18 SQL is missing from this page.',
    pre
  );
}
window.copyR18Sql = copyR18Sql;
window.showR18SqlSection = showR18SqlSection;

async function copyLabtrakSourceSql() {
  const pre = document.getElementById('labtrakSourceSql');
  await fillSqlBlob('labtrakSourceSql', 'labtrak-source.sql');
  const sql = (pre && pre.textContent || '').trim();
  if (
    !sql
    || sql.indexOf('CREATE TABLE IF NOT EXISTS public.supplier_profiles') < 0
    || sql.indexOf('ENABLE ROW LEVEL SECURITY') < 0
    || sql.indexOf('ADD COLUMN IF NOT EXISTS created_by') < 0
  ) {
    if (typeof showToast === 'function') showToast('The LabTrak SQL is missing from this page.', 'error');
    return;
  }
  copySqlText(
    sql,
    'LabTrak SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.',
    'The LabTrak SQL is missing from this page.',
    pre
  );
}

window.LabTrakGlossaryRows = window.LabTrakGlossaryRows || [];

function glossaryWho() {
  return (typeof currentUser === 'object' && currentUser && (currentUser.name || currentUser.id)) || '';
}

function glossaryKindLabel(id) {
  const G = window.LabTrakGlossary;
  if (G && G.KINDS) {
    const hit = G.KINDS.find(function (k) { return k.id === id; });
    if (hit) return hit.label;
  }
  return id || '';
}

function hideSetup() {
  closeGlossaryScreen();
  closeSettingsGroup();
  const el = document.getElementById('setupOverlay');
  if (el) el.style.display = 'none';
  if (typeof navUpdateBackButton === 'function') navUpdateBackButton();
}

function isGlossaryScreenOpen() {
  return !!document.getElementById('glossaryOverlay')?.classList.contains('open');
}

function isSettingsGroupOpen() {
  return !!document.getElementById('settingsGroupOverlay')?.classList.contains('open');
}

function settingsGroupVisible(vis) {
  if (vis === 'always') return true;
  if (vis === 'signedIn') return typeof isAppSignedIn === 'function' && isAppSignedIn();
  if (vis === 'admin') return !!(typeof currentUser === 'object' && currentUser && currentUser.role === 'admin');
  if (vis === 'access') {
    const admin = !!(typeof currentUser === 'object' && currentUser && currentUser.role === 'admin');
    const c = typeof userCanAssignConTrak === 'function' && userCanAssignConTrak(currentUser);
    const g = typeof userCanAssignGeoTrak === 'function' && userCanAssignGeoTrak(currentUser);
    return !!(admin || c || g);
  }
  return false;
}

function refreshSettingsGroupButtons() {
  document.querySelectorAll('#settingsGroupList [data-settings-group]').forEach(function (wrap) {
    const vis = wrap.getAttribute('data-settings-vis') || 'always';
    wrap.style.display = settingsGroupVisible(vis) ? 'block' : 'none';
  });
}

function openSettingsGroup(id) {
  if (id === 'glossary') {
    openGlossaryScreen();
    return;
  }
  const ov = document.getElementById('settingsGroupOverlay');
  const panel = document.getElementById('settingsGroup-' + id);
  if (!ov || !panel) return;
  closeGlossaryScreen();
  ov.querySelectorAll('.settings-group-panel').forEach(function (p) { p.hidden = true; });
  panel.hidden = false;
  const title = document.getElementById('settingsGroupTitle');
  const sub = document.getElementById('settingsGroupSub');
  if (title) title.textContent = panel.getAttribute('data-settings-title') || 'Settings';
  if (sub) sub.textContent = panel.getAttribute('data-settings-sub') || '';
  // Directory only. Saved is-open from 583 still laid out invite SQL, user tiles,
  // and the approver×tech grid. Close those; paint their lists only if opened.
  if (id === 'people') {
    collapsePeopleHeavySections();
    saveSetupCollapseState();
    paintPeopleSettingsLists();
    if (typeof renderPeopleDirectory === 'function') renderPeopleDirectory();
  } else {
    releasePeopleSettingsDom();
  }
  ov.classList.add('open');
  ov.setAttribute('aria-hidden', 'false');
  const back = ov.querySelector('.glossary-screen-back');
  if (back) back.focus();
  if (typeof navUpdateBackButton === 'function') navUpdateBackButton();
}

function closeSettingsGroup() {
  const ov = document.getElementById('settingsGroupOverlay');
  if (!ov) return;
  ov.classList.remove('open');
  ov.setAttribute('aria-hidden', 'true');
  ov.querySelectorAll('.settings-group-panel').forEach(function (p) { p.hidden = true; });
  releasePeopleSettingsDom();
  if (typeof navUpdateBackButton === 'function') navUpdateBackButton();
}

function openGlossaryScreen() {
  const ov = document.getElementById('glossaryOverlay');
  if (!ov) return;
  closeSettingsGroup();
  ov.classList.add('open');
  ov.setAttribute('aria-hidden', 'false');
  pullLabTrakGlossary().then(function () { renderGlossaryList(); });
  const back = ov.querySelector('.glossary-screen-back');
  if (back) back.focus();
  if (typeof navUpdateBackButton === 'function') navUpdateBackButton();
}

function closeGlossaryScreen() {
  const ov = document.getElementById('glossaryOverlay');
  if (!ov) return;
  ov.classList.remove('open');
  ov.setAttribute('aria-hidden', 'true');
  if (typeof navUpdateBackButton === 'function') navUpdateBackButton();
}

document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape') return;
  if (isSettingsGroupOpen()) {
    e.preventDefault();
    closeSettingsGroup();
  } else if (isGlossaryScreenOpen()) {
    e.preventDefault();
    closeGlossaryScreen();
  }
});

function showGlossarySection() {
  refreshSettingsGroupButtons();
  if (!(typeof currentUser === 'object' && currentUser && currentUser.role === 'admin')) {
    closeGlossaryScreen();
  }
}

function copySqlText(sql, okMsg, missingMsg, pre) {
  const done = () => { if (typeof showToast === 'function') showToast(okMsg, 'success'); };
  const failed = () => { if (pre) pre.style.display = 'block'; done(); };
  if (!sql) {
    if (typeof showToast === 'function') showToast(missingMsg, 'error');
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(sql).then(done).catch(() => {
      if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
      else failed();
    });
    return;
  }
  if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
  else failed();
}

async function fetchGlossarySqlPart(path, marker, fallback) {
  try {
    const res = await fetch(path, { cache: 'no-store' });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (marker && text.indexOf(marker) >= 0) return text;
      if (!marker && text) return text;
    }
  } catch (e) {}
  return (fallback || '').trim();
}

async function copyGlossarySql() {
  const pre = document.getElementById('glossarySql');
  const preProject = document.getElementById('glossaryProjectSql');
  await fillSqlBlob('glossarySql', 'glossary.sql');
  await fillSqlBlob('glossaryProjectSql', 'glossary-project.sql');
  const tableSql = await fetchGlossarySqlPart(
    'supabase/migrations/20261204_labtrak_glossary.sql',
    'CREATE TABLE IF NOT EXISTS public.labtrak_glossary',
    pre && pre.textContent
  );
  const projectSql = await fetchGlossarySqlPart(
    'supabase/migrations/20261208_labtrak_glossary_project.sql',
    'labtrak_glossary_from_project',
    preProject && preProject.textContent
  );
  if (!tableSql || tableSql.indexOf('CREATE TABLE IF NOT EXISTS public.labtrak_glossary') < 0) {
    if (typeof showToast === 'function') showToast('The glossary SQL is missing from this page.', 'error');
    return;
  }
  const sql = projectSql ? (tableSql.replace(/\s+$/, '') + '\n\n' + projectSql) : tableSql;
  copySqlText(
    sql,
    'Glossary SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.',
    'The glossary SQL is missing from this page.',
    pre
  );
}

async function pullLabTrakGlossary() {
  if (typeof db === 'undefined' || !db) return window.LabTrakGlossaryRows || [];
  try {
    const res = await db.from('labtrak_glossary')
      .select('id,kind,term,term_norm,origin,active,updated_at')
      .eq('active', true)
      .order('kind')
      .order('term');
    if (res.error) {
      window.__glossarySqlNeeded = true;
      const note = document.getElementById('glossarySqlNote');
      if (note) note.textContent = 'Copy the glossary SQL and run it once so every login shares this list.';
      return window.LabTrakGlossaryRows || [];
    }
    window.__glossarySqlNeeded = false;
    window.LabTrakGlossaryRows = (res.data || []).filter(function (row) {
      const G = window.LabTrakGlossary;
      return !G || !G.looksLikeStation || !G.looksLikeStation(row && row.term);
    });
    const note = document.getElementById('glossarySqlNote');
    if (note) {
      const n = window.LabTrakGlossaryRows.length;
      note.textContent = n
        ? n + ' known term' + (n === 1 ? '' : 's') + '. Shared for every login.'
        : 'No terms yet. Refresh from LabTrak data, or add a term below.';
    }
    return window.LabTrakGlossaryRows;
  } catch (e) {
    window.__glossarySqlNeeded = true;
    return window.LabTrakGlossaryRows || [];
  }
}

function renderGlossaryList() {
  const el = document.getElementById('glossaryTermList');
  if (!el) return;
  const q = String((document.getElementById('gl_filter') || {}).value || '').trim().toLowerCase();
  const G = window.LabTrakGlossary;
  const rows = (window.LabTrakGlossaryRows || []).filter(function (row) {
    if (!row || row.active === false) return false;
    if (G && G.looksLikeStation && G.looksLikeStation(row.term)) return false;
    if (!q) return true;
    return String(row.term || '').toLowerCase().indexOf(q) >= 0
      || String(row.kind || '').toLowerCase().indexOf(q) >= 0
      || glossaryKindLabel(row.kind).toLowerCase().indexOf(q) >= 0;
  });
  if (!rows.length) {
    el.innerHTML = '<div style="font-family:var(--mono);font-size:10px;color:var(--muted);padding:6px 0;">No matching terms.</div>';
    return;
  }
  el.innerHTML = rows.map(function (row) {
    const id = encodeURIComponent(row.id || '');
    return '<div class="gl-term-row">' +
      '<div class="gl-term-kind">' + ctEsc(glossaryKindLabel(row.kind)) + '</div>' +
      '<div class="gl-term-text">' + ctEsc(row.term) + '</div>' +
      '<div class="gl-term-origin">' + ctEsc(row.origin || '') + '</div>' +
      '<button type="button" class="um-del" onclick="glossaryEditTerm(decodeURIComponent(\'' + id + '\'))" title="Edit" aria-label="Edit"><i class="lti lti-pencil" aria-hidden="true"></i></button>' +
      '<button type="button" class="um-del" onclick="glossaryDeleteTerm(decodeURIComponent(\'' + id + '\'))" title="Remove" aria-label="Remove"><i class="lti lti-x" aria-hidden="true"></i></button>' +
      '</div>';
  }).join('');
}

async function glossaryUpsertRows(rows, opts) {
  const G = window.LabTrakGlossary;
  const keep = (rows || []).filter(function (row) {
    return row && !(G && G.looksLikeStation && G.looksLikeStation(row.term));
  });
  if (!keep.length) return { ok: true };
  if (typeof db === 'undefined' || !db) return { ok: false, error: 'not connected' };
  const payload = keep.map(function (row) {
    return {
      id: row.id,
      kind: row.kind,
      term: row.term,
      term_norm: row.term_norm,
      origin: row.origin || 'seeded',
      active: row.active !== false,
      updated_at: new Date().toISOString(),
      updated_by: row.updated_by || glossaryWho()
    };
  });
  const up = await db.from('labtrak_glossary').upsert(payload, {
    onConflict: 'kind,term_norm',
    ignoreDuplicates: !!(opts && opts.ignoreDuplicates)
  });
  if (up.error) {
    window.__glossarySqlNeeded = true;
    return { ok: false, error: up.error };
  }
  window.__glossarySqlNeeded = false;
  return { ok: true };
}

async function glossaryAddTerm() {
  const G = window.LabTrakGlossary;
  const kindEl = document.getElementById('gl_kind');
  const termEl = document.getElementById('gl_term');
  const kind = kindEl && kindEl.value;
  const term = termEl && termEl.value;
  if (G && G.looksLikeStation && G.looksLikeStation(term)) {
    if (typeof showToast === 'function') showToast('Station point locations are not glossary terms.', 'error');
    return;
  }
  const row = G && G.makeRow ? G.makeRow(kind, term, 'manual') : null;
  if (!row) {
    if (typeof showToast === 'function') showToast('Enter a known term of at least two characters.', 'error');
    return;
  }
  row.updated_by = glossaryWho();
  const res = await glossaryUpsertRows([row], { ignoreDuplicates: false });
  if (!res.ok) {
    if (typeof showToast === 'function') showToast('Copy the glossary SQL and run it once, then add the term again.', 'error');
    return;
  }
  if (termEl) termEl.value = '';
  await pullLabTrakGlossary();
  renderGlossaryList();
  if (typeof showToast === 'function') showToast('Glossary term saved for every login', 'success');
}

async function glossaryEditTerm(id) {
  const rows = window.LabTrakGlossaryRows || [];
  const row = rows.find(function (r) { return r.id === id; });
  if (!row) return;
  const next = window.prompt('Edit glossary term', row.term);
  if (next == null) return;
  const G = window.LabTrakGlossary;
  if (G && G.looksLikeStation && G.looksLikeStation(next)) {
    if (typeof showToast === 'function') showToast('Station point locations are not glossary terms.', 'error');
    return;
  }
  const updated = G && G.makeRow ? G.makeRow(row.kind, next, row.origin === 'seeded' ? 'manual' : (row.origin || 'manual')) : null;
  if (!updated) {
    if (typeof showToast === 'function') showToast('That term is too short.', 'error');
    return;
  }
  updated.updated_by = glossaryWho();
  if (updated.id !== row.id && typeof db !== 'undefined' && db) {
    await db.from('labtrak_glossary').delete().eq('id', row.id);
  }
  const res = await glossaryUpsertRows([updated], { ignoreDuplicates: false });
  if (!res.ok) {
    if (typeof showToast === 'function') showToast('Could not save that term.', 'error');
    return;
  }
  await pullLabTrakGlossary();
  renderGlossaryList();
  if (typeof showToast === 'function') showToast('Glossary term updated', 'success');
}

async function glossaryDeleteTerm(id) {
  const rows = window.LabTrakGlossaryRows || [];
  const row = rows.find(function (r) { return r.id === id; });
  if (!row) return;
  if (!window.confirm('Remove “' + row.term + '” from the shared glossary?')) return;
  if (typeof db === 'undefined' || !db) return;
  const res = await db.from('labtrak_glossary').delete().eq('id', id);
  if (res.error) {
    const hide = await db.from('labtrak_glossary').update({ active: false, updated_at: new Date().toISOString(), updated_by: glossaryWho() }).eq('id', id);
    if (hide.error) {
      if (typeof showToast === 'function') showToast('Could not remove that term.', 'error');
      return;
    }
  }
  await pullLabTrakGlossary();
  renderGlossaryList();
  if (typeof showToast === 'function') showToast('Glossary term removed', 'success');
}

function glossaryStoresFromPage() {
  const users = (typeof _stUsersCache !== 'undefined' && _stUsersCache) ? _stUsersCache : [];
  const mixes = (typeof mixDesigns === 'function') ? (mixDesigns() || [])
    : ((typeof mixDesigns !== 'undefined' && Array.isArray(mixDesigns)) ? mixDesigns : []);
  const sets = (typeof loadConcreteSets === 'function') ? (loadConcreteSets() || []) : [];
  const sources = (typeof srcStockpiles !== 'undefined' && srcStockpiles && srcStockpiles.length)
    ? srcStockpiles.map(function (name) { return { stockpile_location: name }; })
    : [];
  return {
    projects: (typeof allProjects !== 'undefined' && allProjects) ? allProjects : [],
    samples: (typeof allSamples !== 'undefined' && allSamples) ? allSamples : [],
    fieldTests: (typeof window !== 'undefined' && window.allFieldTests) ? window.allFieldTests : [],
    cores: (typeof window !== 'undefined' && window.allCoreDrills) ? window.allCoreDrills : [],
    sources: sources,
    materials: (typeof srcMaterials !== 'undefined' && srcMaterials) ? srcMaterials : [],
    users: users,
    concreteSets: sets,
    mixes: mixes
  };
}

function glossaryStripMissingColumn(error, columns) {
  const msg = String((error && error.message) || '');
  const m = msg.match(/'([a-z_][a-z0-9_]*)'\s+column/i)
    || msg.match(/column\s+"([a-z_][a-z0-9_]*)"/i)
    || msg.match(/column\s+'([a-z_][a-z0-9_]*)'/i);
  if (!m) return '';
  const col = m[1];
  const list = String(columns || '').split(',').map(function (c) { return c.trim(); }).filter(Boolean);
  if (list.indexOf(col) < 0) return '';
  return list.filter(function (c) { return c !== col; }).join(',');
}

async function glossarySelectPages(table, columns, apply) {
  const out = [];
  if (typeof db === 'undefined' || !db) return { rows: out, ok: false };
  let cols = columns;
  let from = 0;
  const size = 1000;
  while (from < 8000) {
    let q = db.from(table).select(cols).range(from, from + size - 1);
    if (apply) q = apply(q);
    const res = await q;
    if (res.error) {
      const next = glossaryStripMissingColumn(res.error, cols);
      if (next && next !== cols) {
        cols = next;
        from = 0;
        out.length = 0;
        continue;
      }
      return { rows: out, ok: false, error: res.error };
    }
    const rows = res.data || [];
    out.push.apply(out, rows);
    if (rows.length < size) break;
    from += size;
  }
  return { rows: out, ok: true };
}

function glossaryMergeRows(fetched, local) {
  const a = fetched && fetched.ok ? (fetched.rows || []) : [];
  const b = local || [];
  if (!a.length) return b;
  if (!b.length) return a;
  return a.concat(b);
}

async function glossaryFetchReportStores() {
  const local = glossaryStoresFromPage();
  if (typeof db === 'undefined' || !db) return local;
  const sampleCols = 'contract,fa_project,contractor,road,location,source,material_type,sampled_by,supplied_by,reported_by,reviewed_by,qa_supervisor,ia_supervisor,geo_engineer,sample_type,lab_data,nuclear_data,density_data,deleted_at,test_category';
  const fieldCols = 'contract,fa_project,contractor,road,location,material_type,sampled_by,nuclear_data,density_data,field_workflow';
  const coreCols = 'contract,road,location,station,layer_type,sampled_by';
  const concreteCols = 'contract,fa_project,contractor,subcontractor,supplier,mix_design,pour_location,sampled_by,concrete_class,county,plant,materials';
  const cylCols = 'tech_break,set_id';
  let samples, fieldTests, cores, concrete, cylinders, projects, sources;
  try {
    const fetched = await Promise.all([
      glossarySelectPages('samples', sampleCols, function (q) { return q.is('deleted_at', null); }),
      glossarySelectPages('field_tests', fieldCols),
      glossarySelectPages('core_drills', coreCols),
      glossarySelectPages('concrete_sets', concreteCols),
      glossarySelectPages('concrete_cylinders', cylCols),
      glossarySelectPages('projects', 'contract,fa_project,contractor,road,description,material_type,reported_by,reviewed_by,qa_supervisor,geo_engineer,deleted_at', function (q) { return q.is('deleted_at', null); }),
      glossarySelectPages('approved_sources', 'stockpile_location,material_type')
    ]);
    samples = fetched[0];
    fieldTests = fetched[1];
    cores = fetched[2];
    concrete = fetched[3];
    cylinders = fetched[4];
    projects = fetched[5];
    sources = fetched[6];
  } catch (e) {
    return local;
  }
  const sets = glossaryMergeRows(concrete, local.concreteSets);
  if (cylinders && cylinders.ok && cylinders.rows && cylinders.rows.length) {
    const bySet = {};
    cylinders.rows.forEach(function (row) {
      if (!row || !row.set_id) return;
      if (!bySet[row.set_id]) bySet[row.set_id] = [];
      bySet[row.set_id].push(row);
    });
    sets.forEach(function (set) {
      if (!set) return;
      const extra = bySet[set.id];
      if (extra && extra.length) set.cylinders = (set.cylinders || []).concat(extra);
    });
  }
  return {
    projects: glossaryMergeRows(projects, local.projects),
    samples: glossaryMergeRows(samples, local.samples),
    fieldTests: glossaryMergeRows(fieldTests, local.fieldTests),
    cores: glossaryMergeRows(cores, local.cores),
    sources: glossaryMergeRows(sources, local.sources),
    materials: local.materials,
    users: local.users,
    concreteSets: sets,
    mixes: local.mixes
  };
}

async function glossaryRefreshFromLabTrak() {
  const G = window.LabTrakGlossary;
  const note = document.getElementById('glossarySqlNote');
  if (note) note.textContent = 'Refreshing from saved soil, field, and concrete reports…';
  let rpcOk = false;
  if (typeof db !== 'undefined' && db && db.rpc) {
    try {
      const rpc = await db.rpc('labtrak_glossary_refresh', { p_updated_by: glossaryWho() });
      if (!rpc.error) rpcOk = true;
    } catch (e) {}
  }
  const stores = await glossaryFetchReportStores();
  const collected = G && G.collectFromLabTrak ? G.collectFromLabTrak(stores) : [];
  if (collected.length) {
    const res = await glossaryUpsertRows(collected, { ignoreDuplicates: true });
    if (!res.ok && !rpcOk) {
      if (typeof showToast === 'function') showToast('Copy the glossary SQL and run it once, then refresh again.', 'error');
      if (note) note.textContent = 'Copy the glossary SQL and run it once so every login shares this list.';
      return;
    }
  } else if (!rpcOk && window.__glossarySqlNeeded) {
    if (typeof showToast === 'function') showToast('Copy the glossary SQL and run it once, then refresh again.', 'error');
    return;
  }
  const rows = await pullLabTrakGlossary();
  renderGlossaryList();
  if (typeof showToast === 'function') showToast('Glossary refreshed from soil, field, and concrete reports (' + (rows.length || 0) + ' terms)', 'success');
}

window.glossaryRememberReport = async function (values) {
  const G = window.LabTrakGlossary;
  if (!G || !values) return;
  const rows = [];
  Object.keys(values).forEach(function (id) {
    const kind = G.kindForField(id);
    const row = kind ? G.makeRow(kind, values[id], 'report') : null;
    if (row) {
      row.updated_by = glossaryWho();
      rows.push(row);
    }
  });
  if (!rows.length) return;
  await glossaryUpsertRows(rows, { ignoreDuplicates: true });
  await pullLabTrakGlossary();
};

window.glossaryRememberProject = async function (project) {
  const G = window.LabTrakGlossary;
  if (!G || !G.collectFromProject || !project) return;
  const rows = G.collectFromProject(project).map(function (row) {
    const copy = Object.assign({}, row);
    copy.updated_by = glossaryWho();
    copy.origin = copy.origin || 'seeded';
    return copy;
  });
  if (!rows.length) return;
  if (G.mergeTermRows) window.LabTrakGlossaryRows = G.mergeTermRows(window.LabTrakGlossaryRows || [], rows);
  else window.LabTrakGlossaryRows = (window.LabTrakGlossaryRows || []).concat(rows);
  await glossaryUpsertRows(rows, { ignoreDuplicates: true });
  await pullLabTrakGlossary();
};

window.glossaryStoresFromPage = glossaryStoresFromPage;
window.pullLabTrakGlossary = pullLabTrakGlossary;
window.copyGlossarySql = copyGlossarySql;
window.glossaryAddTerm = glossaryAddTerm;
window.glossaryEditTerm = glossaryEditTerm;
window.glossaryDeleteTerm = glossaryDeleteTerm;
window.glossaryRefreshFromLabTrak = glossaryRefreshFromLabTrak;
window.renderGlossaryList = renderGlossaryList;
window.showGlossarySection = showGlossarySection;
window.openGlossaryScreen = openGlossaryScreen;
window.closeGlossaryScreen = closeGlossaryScreen;
window.openSettingsGroup = openSettingsGroup;
window.closeSettingsGroup = closeSettingsGroup;
window.refreshSettingsGroupButtons = refreshSettingsGroupButtons;
window.hideSetup = hideSetup;

async function copyGeoTrakSql() {
  const pre = document.getElementById('geotrakSql');
  let sql = (pre && pre.textContent || '').trim() || (typeof GEOTRAK_SQL === 'string' ? GEOTRAK_SQL.trim() : '');
  try {
    const res = await fetch('supabase/migrations/20261207_geotrak_source.sql', { cache: 'no-store' });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (text.indexOf('ADD COLUMN IF NOT EXISTS created_by') >= 0) sql = text;
    }
  } catch (e) {}
  if (!sql || sql.indexOf('ADD COLUMN IF NOT EXISTS created_by') < 0) {
    if (typeof showToast === 'function') showToast('The GeoTrak SQL is missing from this page.', 'error');
    return;
  }
  copySqlText(
    sql,
    'GeoTrak SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.',
    'The GeoTrak SQL is missing from this page.',
    pre
  );
}

async function copyContrakSosSourceSql(kind) {
  const label = kind === 'sos' ? 'SoS' : 'ConTrak';
  const pre = document.getElementById(kind === 'sos' ? 'sosSourceSql' : 'contrakSql');
  let sql = (pre && pre.textContent || '').trim() || (typeof CONTRAK_SQL === 'string' ? CONTRAK_SQL.trim() : '');
  try {
    const res = await fetch('supabase/migrations/20261207_contrak_sos_source.sql', { cache: 'no-store' });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (text.indexOf('ADD COLUMN IF NOT EXISTS created_by') >= 0) sql = text;
    }
  } catch (e) {}
  if (!sql || sql.indexOf('ADD COLUMN IF NOT EXISTS created_by') < 0) {
    if (typeof showToast === 'function') showToast('The ' + label + ' SQL is missing from this page.', 'error');
    return;
  }
  if (pre) pre.textContent = sql;
  const done = () => { if (typeof showToast === 'function') showToast(label + ' SQL copied. Paste it into the Supabase SQL editor and click Run. Once is enough.', 'success'); };
  const failed = () => { if (pre) pre.style.display = 'block'; done(); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(sql).then(done).catch(() => {
      if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
      else failed();
    });
    return;
  }
  if (typeof copyTextFallback === 'function' && copyTextFallback(sql)) done();
  else failed();
}
function copyContrakSql() { return copyContrakSosSourceSql('contrak'); }
function copySosSql() { return copyContrakSosSourceSql('sos'); }

// ── User management (config overlay) ──────────────────────────
let _pdBusy = false;
async function renderPeopleDirectory(force) {
  const root = document.getElementById('peopleDirectoryRoot');
  // js/people-directory.js is lazy (js/core/lazy.js): load it the first time the admin opens it.
  if (root && currentUser?.role === 'admin' && !window.LabTrakPeopleDirectory && typeof ltLoadModule === 'function') {
    try { await ltLoadModule('people'); } catch (e) { return; }
  }
  if (!root || currentUser?.role !== 'admin' || !window.LabTrakPeopleDirectory) return;
  if (_pdBusy) {
    if (!force) return;
    for (let n = 0; n < 100 && _pdBusy; n++) await new Promise(r => setTimeout(r, 20));
  }
  if (!force && root.getAttribute('data-pd-ready') === '1' && root.querySelector('#pdList')) return;
  if (_pdBusy) return;
  if (!db) { root.innerHTML = '<p class="mix-phone-count">Connect to the lab database to see people.</p>'; root.removeAttribute('data-pd-ready'); return; }
  _pdBusy = true;
  try {
    await window.LabTrakPeopleDirectory.mount(root, {
      db,
      toast: (m) => showToast(m, 'success'),
      copyFallback: copyTextFallback,
      resetPassword: async (email) => {
        if (!db?.auth?.resetPasswordForEmail) throw new Error('Database not connected.');
        const redirectTo = labtrakAuthRedirectTo();
        const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw new Error(friendlyResetLinkError(error));
      }
    });
    if (root.querySelector('#pdList')) root.setAttribute('data-pd-ready', '1');
    else root.removeAttribute('data-pd-ready');
  } finally {
    _pdBusy = false;
  }
}

async function copyPeopleDirectorySql() {
  await fillSqlBlob('peopleDirectorySql', 'people-directory.sql');
  const sql = sqlBlobText('peopleDirectorySql');
  const msg = document.getElementById('pdSqlMsg');
  const say = (t) => { if (msg) msg.textContent = t; };
  if (!sql || sql.indexOf('st_write_recovery_email') < 0) { say('The people directory SQL is missing from this page.'); return; }
  const ok = () => say('Copied. Paste it into the Supabase SQL editor and click Run. Once is enough. Do not rerun 20261218.');
  const fail = () => { say('Could not copy automatically. Try again.'); };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(sql).then(ok).catch(() => { if (copyTextFallback(sql)) ok(); else fail(); });
    return;
  }
  if (copyTextFallback(sql)) ok(); else fail();
}

function copyResetEmailTemplate() {
  const template = sqlBlobText('pdResetEmailTemplate');
  const msg = document.getElementById('pdSqlMsg');
  const say = (t) => { if (msg) msg.textContent = t; };
  if (!template || template.indexOf('{{ .ConfirmationURL }}') < 0 || template.indexOf('{{ .TokenHash }}') < 0) {
    say('The reset email template is missing from this page.');
    return;
  }
  const ok = () => say('Copied. Paste it into Supabase Authentication → Emails → Reset password → Body, then save.');
  const fail = () => {
    say('Could not copy automatically. Try again.');
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(template).then(ok).catch(() => { if (copyTextFallback(template)) ok(); else fail(); });
    return;
  }
  if (copyTextFallback(template)) ok(); else fail();
}

let _umShown = 40;
function umShowMoreUsers() {
  _umShown += 40;
  umRenderUsers();
}
async function umRenderUsers() {
  const users = await getUsers();
  const el = document.getElementById('umUserList');
  if (!el) return;
  if (!users.length) { el.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:11px;margin-bottom:8px;">No users yet.</div>'; return; }
  const cap = Math.min(users.length, _umShown);
  const vis = users.slice(0, cap);
  el.innerHTML = vis.map(u => {
    const rd = ROLE_DEFS[u.role] || ROLE_DEFS.admin;
    const isApprover = u.role === 'admin' || (!!(u.can_approve_reports) && u.role !== 'ccrl' && u.role !== 'consultant');
    const lockApprover = u.role === 'admin' || u.role === 'ccrl' || u.role === 'consultant';
    return `<div class="um-user-row" style="flex-wrap:wrap;gap:6px;">
      <div class="um-av" style="background:${u.color || rd.color};">${u.initials || u.name[0]}</div>
      <div class="um-info" style="flex:1;min-width:120px;">
        <div class="um-name">${u.name}</div>
        <div class="um-role">${rd.label}</div>
      </div>
      <label style="display:flex;align-items:center;gap:5px;font-family:var(--mono);font-size:10px;color:var(--muted);cursor:pointer;white-space:nowrap;" title="Allow this user to approve reports before email distribution">
        <input type="checkbox" ${isApprover ? 'checked' : ''} ${lockApprover ? 'disabled' : ''}
          onchange="umToggleApprover('${u.id}', this.checked)"
          style="accent-color:var(--gold);width:13px;height:13px;">
        Can approve reports
      </label>
      <button class="um-del" onclick="umDeleteUser('${u.id}')" title="Delete"><i class="lti lti-x" aria-hidden="true"></i></button>
    </div>`;
  }).join('') + (users.length > cap
    ? '<button type="button" class="btn-um-add" onclick="umShowMoreUsers()" style="width:100%;margin-top:6px;background:transparent;border:1px solid var(--border);color:var(--muted);">Show more users (' + (users.length - cap) + ' left)</button>'
    : '');
}

async function umAddUser() {
  const name     = document.getElementById('um_name')?.value.trim();
  const role     = document.getElementById('um_role')?.value || 'field';
  if (!name) { showToast('Enter a name', 'error'); return; }
  const rd = ROLE_DEFS[role] || ROLE_DEFS.field;
  const words = name.split(' ');
  const initials = words.length >= 2 ? (words[0][0] + words[words.length-1][0]).toUpperCase() : name.slice(0,2).toUpperCase();
  const newUser = { id: 'u_' + Date.now(), name, role, initials, color: rd.color, can_approve_reports: false };
  const users = [...await getUsers(), newUser];
  const saved = await saveUsers(users);
  if (!saved.ok) {
    showToast('Could not save ' + name + '. They were not added.', 'error');
    return;
  }
  await umRenderUsers();
  const nameEl = document.getElementById('um_name');
  if (nameEl) nameEl.value = '';
  showToast(name + ' added ✓', 'success');
}

// ══════════════════════════════════════════════════════════════
// CUSTOM TEAMS MANAGEMENT
// ══════════════════════════════════════════════════════════════

function renderCustomTeamList() {
  const container = document.getElementById('customTeamList');
  if (!container) return;
  const teams = loadCustomTeams();
  if (!teams.length) {
    container.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:10px;margin-bottom:8px;">No custom teams yet.</div>';
    return;
  }
  const HUB_LABELS = { home:'Dashboard', fieldhub:'Field Control', fieldcontrol:'Field Control', labhub:'Lab Hub',
    soillab:'Soil Lab', conchub:'Concrete', concrete:'Concrete', hotmix:'Hot Mix',
    precast:'Pre-Cast', chemlab:'Chem Lab', r18:'R-18', scan:'Scan QR' };
  container.innerHTML = teams.map(function(t) {
    const hubList = (t.tabs||[]).map(function(h){ return HUB_LABELS[h]||h; }).join(' · ') || 'No hubs assigned';
    const c = t.color || '#94a3b8';
    return '<div style="background:var(--surface);border:1px solid var(--border);border-left:3px solid '+c+';'
         + 'border-radius:8px;padding:10px 12px;margin-bottom:8px;display:flex;align-items:flex-start;gap:10px;">'
         + '<div style="flex:1;">'
         + '<div style="font-family:var(--mono);font-size:11px;font-weight:700;color:var(--accent2);">'+t.name+'</div>'
         + '<div style="font-family:var(--mono);font-size:9px;color:var(--muted);margin-top:2px;">'+hubList+'</div>'
         + '</div>'
         + '<button onclick="deleteCustomTeam(\'' + t.id + '\')" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:14px;padding:0 4px;">\u2715</button>'
         + '</div>';
  }).join('');
}

function addCustomTeam() {
  const name = (document.getElementById('ct_name')?.value || '').trim();
  if (!name) { showToast('Enter a team name', 'error'); return; }
  const tabs = [...document.querySelectorAll('#ct_hub_checkboxes input:checked')].map(cb => cb.value);
  const id = 'ct_' + name.toLowerCase().replace(/[^a-z0-9]/g,'_').slice(0,20) + '_' + Date.now().toString(36);
  const colors = ['#f472b6','#a78bfa','#34d399','#60a5fa','#fb923c','#fbbf24','#4ade80','#f87171'];
  const color = colors[Math.floor(Math.random() * colors.length)];
  const teams = loadCustomTeams();
  teams.push({ id, name, color, tabs });
  localStorage.setItem('st_custom_teams', JSON.stringify(teams));
  sharedOfficeSave('custom_teams', { teams: teams });
  ROLE_DEFS[id] = { label: name, color, tabs, custom: true };
  ROLE_HOME[id] = 'home';
  const nameEl = document.getElementById('ct_name');
  if (nameEl) nameEl.value = '';
  document.querySelectorAll('#ct_hub_checkboxes input').forEach(cb => cb.checked = false);
  renderCustomTeamList();
  umRoleDropdownChanged();
  showToast(name + ' team added ✓', 'success');
}

function deleteCustomTeam(id) {
  const teams = loadCustomTeams().filter(t => t.id !== id);
  localStorage.setItem('st_custom_teams', JSON.stringify(teams));
  sharedOfficeSave('custom_teams', { teams: teams });
  delete ROLE_DEFS[id];
  renderCustomTeamList();
  umRoleDropdownChanged();
  showToast('Team removed', 'info');
}

function umRoleDropdownChanged() {
  const optgroup = document.getElementById('um_custom_role_options');
  if (!optgroup) return;
  const teams = loadCustomTeams();
  optgroup.innerHTML = teams.map(t => '<option value="' + t.id + '">' + t.name + '</option>').join('');
}

// ══════════════════════════════════════════════════════════════
// HUB ACCESS RESTRICTIONS
// ══════════════════════════════════════════════════════════════

const ALL_HUBS_LIST = [
  {id:'home',label:'Dashboard'},{id:'fieldhub',label:'Field Control'},{id:'fieldcontrol',label:'Field Control'},
  {id:'labhub',label:'Lab Hub'},{id:'soillab',label:'Soil Lab'},{id:'conchub',label:'Concrete'},
  {id:'concrete',label:'Concrete'},{id:'etickets',label:'E-Ticketing'},{id:'hotmix',label:'Hot Mix'},{id:'precast',label:'Pre-Cast'},
  {id:'chemlab',label:'Chem Lab'},{id:'r18',label:'R-18'},{id:'scan',label:'Scan QR'},
  {id:'coredrill',label:'Core Drill'},
];

async function renderHubRestrictions() {
  const container = document.getElementById('hubRestrictList');
  if (!container) return;
  const users = await getUsers();
  const admins = users.filter(u => u.role === 'admin' || u.role === 'section_admin');
  if (!admins.length) { container.innerHTML = '<div style="color:var(--muted);font-family:var(--mono);font-size:10px;">No admins found.</div>'; return; }
  container.innerHTML = admins.map(u => {
    const restricted = u.restricted_hubs || [];
    const rd = ROLE_DEFS[u.role] || ROLE_DEFS.admin;
    const hubs = ALL_HUBS_LIST.map(h => {
      const chk = restricted.includes(h.id) ? 'checked' : '';
      return '<label style="display:flex;align-items:center;gap:5px;font-family:var(--mono);font-size:10px;cursor:pointer;padding:3px 0;"><input type="checkbox" ' + chk + ' data-user="' + u.id + '" data-hub="' + h.id + '" style="accent-color:var(--gold);width:13px;height:13px;"> ' + h.label + '</label>';
    }).join('');
    const statusTxt = restricted.length ? restricted.length + ' hubs restricted' : 'Full access';
    return '<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:12px;"><div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;"><div class="um-av" style="background:' + (u.color||rd.color) + ';width:26px;height:26px;font-size:10px;">' + (u.initials||u.name[0]) + '</div><div><div style="font-family:var(--mono);font-size:12px;font-weight:700;color:var(--accent2);">' + u.name + '</div><div style="font-family:var(--mono);font-size:9px;color:var(--muted);">' + rd.label + ' · ' + statusTxt + '</div></div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:2px;">' + hubs + '</div></div>';
  }).join('');
}

async function saveHubRestrictions() {
  try {
    const users = await getUsers();
    const checkboxes = document.querySelectorAll('#hubRestrictList input[type="checkbox"]');

    if (!checkboxes.length) {
      await renderHubRestrictions();
      showToast('Please try saving again', 'info');
      return;
    }

    // Build map: userId → array of checked hub ids
    const map = _getHubRestrictStore(); // start with existing
    // Reset entries for all visible admins
    users.filter(u => u.role === 'admin' || u.role === 'section_admin')
         .forEach(u => { map[u.id] = []; });

    checkboxes.forEach(cb => {
      const uid = cb.getAttribute('data-user');
      const hub = cb.getAttribute('data-hub');
      if (!uid || !hub) return;
      if (!map[uid]) map[uid] = [];
      if (cb.checked) map[uid].push(hub);
    });

    // Persist to localStorage (no SQL migration needed)
    _saveHubRestrictStore(map);

    // Update in-memory cache so it takes effect immediately
    _stUsersCache = _mergeHubRestrictions(users);

    // Update currentUser live if their own restrictions changed
    if (currentUser && map.hasOwnProperty(currentUser.id)) {
      currentUser = { ...currentUser, restricted_hubs: map[currentUser.id] };
      sessionStorage.setItem('st_current_user', JSON.stringify(currentUser));
      applyRoleUI(currentUser.role);
    }

    await renderHubRestrictions();
    showToast('Hub restrictions saved ✓', 'success');
  } catch(e) {
    console.error('saveHubRestrictions error:', e);
    showToast('Save failed: ' + e.message, 'error');
  }
}

// ══════════════════════════════════════════════════════════════
// TEAM ASSIGNMENTS
// ══════════════════════════════════════════════════════════════

async function renderTeamAssignments() {
  const container = document.getElementById('teamAssignList');
  if (!container) return;
  const users = await getUsers();

  // Approvers = admins + anyone with can_approve_reports
  const approvers = users.filter(u => u.role === 'admin' || u.can_approve_reports);
  // Technicians = everyone else (or even everyone, so admins can assign any user)
  const techs = users.filter(u => u.role !== 'admin' && !u.can_approve_reports);

  if (!approvers.length) {
    container.innerHTML = '<div style="color:var(--muted);font-size:11px;font-family:var(--mono);">No approvers found. Add admin users in User Management.</div>';
    return;
  }
  if (!techs.length) {
    container.innerHTML = '<div style="color:var(--muted);font-size:11px;font-family:var(--mono);">No technicians found. Add non-admin users in User Management.</div>';
    return;
  }

  const ROLE_LABELS = { field: 'Field Tech', lab: 'Lab Tech', concrete: 'Concrete Tech', admin: 'Admin' };

  container.innerHTML = approvers.map(approver => {
    const assigned = approver.assigned_tech_ids || [];
    const techBoxes = techs.map(t => {
      const checked = assigned.includes(t.id) ? 'checked' : '';
      const rd = ROLE_DEFS[t.role] || ROLE_DEFS.field;
      return `<label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.04);">
        <input type="checkbox" ${checked}
          data-approver="${approver.id}" data-tech="${t.id}"
          style="accent-color:var(--gold);width:14px;height:14px;flex-shrink:0;">
        <div class="um-av" style="background:${t.color||rd.color};width:22px;height:22px;font-size:8px;flex-shrink:0;">${t.initials||t.name[0]}</div>
        <div style="flex:1;">
          <div style="font-family:var(--mono);font-size:11px;color:var(--text);">${t.name}</div>
          <div style="font-family:var(--mono);font-size:9px;color:var(--muted);">${ROLE_LABELS[t.role]||t.role}</div>
        </div>
      </label>`;
    }).join('');

    const rdA = ROLE_DEFS[approver.role] || ROLE_DEFS.admin;
    const assignedCount = assigned.filter(id => techs.find(t => t.id === id)).length;
    return `<div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:12px;">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
        <div class="um-av" style="background:${approver.color||rdA.color};width:28px;height:28px;font-size:10px;">${approver.initials||approver.name[0]}</div>
        <div>
          <div style="font-family:var(--mono);font-size:12px;font-weight:700;color:var(--accent2);">${approver.name}</div>
          <div style="font-family:var(--mono);font-size:9px;color:var(--muted);">${rdA.label} · ${assignedCount ? assignedCount + ' assigned' : 'No technician filter'}</div>
        </div>
      </div>
      ${techBoxes}
    </div>`;
  }).join('');
}

async function saveTeamAssignments() {
  try {
    const users = await getUsers();
    const checkboxes = document.querySelectorAll('#teamAssignList input[type="checkbox"][data-approver]');

    if (!checkboxes.length) {
      showToast('No checkboxes found — reopen settings and try again', 'error');
      return;
    }

    // Build map: approverId → array of assigned tech IDs
    const assignMap = {};
    checkboxes.forEach(cb => {
      const aid = cb.dataset.approver;
      const tid = cb.dataset.tech;
      if (!assignMap[aid]) assignMap[aid] = [];
      if (cb.checked) assignMap[aid].push(tid);
    });

    // Save back to users
    const updated = users.map(u => {
      if (assignMap.hasOwnProperty(u.id)) {
        return { ...u, assigned_tech_ids: assignMap[u.id] };
      }
      return u;
    });

    const saved = await saveUsers(updated);
    if (!saved.ok) {
      showToast('Could not save team assignments.', 'error');
      return;
    }

    // Update currentUser if their assignments changed
    if (currentUser && assignMap.hasOwnProperty(currentUser.id)) {
      currentUser = { ...currentUser, assigned_tech_ids: assignMap[currentUser.id] };
      sessionStorage.setItem('st_current_user', JSON.stringify(currentUser));
    }

    await renderTeamAssignments();
    refreshApprovalBadge();
    showToast('Team assignments saved ✓', 'success');
  } catch(e) {
    console.error('saveTeamAssignments error:', e);
    showToast('Save failed: ' + (e.message || 'unknown error'), 'error');
  }
}

function describeApprovalRoute(route) {
  const mats = route?.materials || [];
  const def = approvalPathDef(route?.id);
  let matLabel = def?.title || 'Reports';
  if (route?.id === 'soil-aggregate') {
    matLabel = mats.includes('soil') && mats.includes('aggregate') ? 'Soil and aggregate'
      : mats.includes('aggregate') ? 'Aggregate'
      : mats.includes('soil') ? 'Soil'
      : '';
  }
  const section = approverNameById(route?.section_approver_id) || 'the section reviewer';
  const finalName = approverNameById(route?.final_approver_id) || 'the final approver';
  if (!mats.length) return 'Choose soil, aggregate, or both.';
  if (!route?.section_approver_id && !route?.final_approver_id) {
    return `${matLabel} has no reviewers yet. Choose both people to turn this path on.`;
  }
  if (!route?.section_approver_id || !route?.final_approver_id) {
    return `${matLabel} needs both a section reviewer and a final approver. Email is sent only by the final approver.`;
  }
  if (route?.id === 'field-compaction') {
    return `Compaction goes to ${section} first. ${finalName} signs off and sends the email. Lab samples Field Control collects stay on the soil and aggregate path.`;
  }
  if (route?.id === 'concrete') {
    return `Concrete reports go to ${section} first. ${finalName} gives final approval and sends the email. Nobody else can skip that step.`;
  }
  return `${matLabel} reports go to ${section} first. ${finalName} gives final approval and sends the email. Bags Field Control collects for the lab stay on this path.`;
}

function approvalUserOptions(users, selectedId) {
  const list = [...(users || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
  const opts = ['<option value="">Choose a person</option>'];
  let saw = !selectedId;
  list.forEach(user => {
    const selected = user.id === selectedId ? ' selected' : '';
    if (user.id === selectedId) saw = true;
    opts.push(`<option value="${approvalEsc(user.id)}"${selected}>${approvalEsc(user.name || 'Unnamed')}</option>`);
  });
  if (selectedId && !saw) opts.push(`<option value="${approvalEsc(selectedId)}" selected>Saved approver</option>`);
  return opts.join('');
}

function approvalPathDraftsFromForm() {
  return APPROVAL_PATHS.map(def => {
    let materials = def.materials.slice();
    if (def.id === 'soil-aggregate') {
      materials = [];
      if (document.getElementById('approvalMatSoil')?.checked) materials.push('soil');
      if (document.getElementById('approvalMatAggregate')?.checked) materials.push('aggregate');
    }
    return {
      id: def.id,
      materials,
      section_approver_id: document.getElementById('approvalSection-' + def.id)?.value || '',
      final_approver_id: document.getElementById('approvalFinal-' + def.id)?.value || '',
    };
  });
}

function approvalPathPreview() {
  approvalPathDraftsFromForm().forEach(draft => {
    const el = document.getElementById('approvalPathSummary-' + draft.id);
    if (!el) return;
    const section = document.getElementById('approvalSection-' + draft.id)?.selectedOptions?.[0];
    const finalOpt = document.getElementById('approvalFinal-' + draft.id)?.selectedOptions?.[0];
    let summary = describeApprovalRoute(draft);
    if (section && draft.section_approver_id) summary = summary.replaceAll('the section reviewer', section.textContent);
    if (finalOpt && draft.final_approver_id) summary = summary.replaceAll('the final approver', finalOpt.textContent);
    el.textContent = summary;
  });
}

async function renderApprovalPaths() {
  const container = document.getElementById('approvalPathEditor');
  if (!container) return;
  await loadApprovalRoutes();
  const users = await getUsers();
  const routes = _approvalRoutes?.routes || [];
  const cards = APPROVAL_PATHS.map(def => {
    const route = routes.find(r => r.id === def.id) || {
      id: def.id,
      materials: def.materials.slice(),
      section_approver_id: '',
      final_approver_id: '',
    };
    const soilBoxes = def.id !== 'soil-aggregate' ? '' : `
          <div class="approval-mat-row">
            <label><input type="checkbox" id="approvalMatSoil" ${route.materials.includes('soil') ? 'checked' : ''} onchange="approvalPathPreview()"> Soil</label>
            <label><input type="checkbox" id="approvalMatAggregate" ${route.materials.includes('aggregate') ? 'checked' : ''} onchange="approvalPathPreview()"> Aggregate</label>
          </div>`;
    return `
      <section class="approval-path-card">
        <h3>${approvalEsc(def.title)}</h3>
        <p class="approval-path-note">${approvalEsc(def.note)}</p>
        <p class="approval-path-lead" id="approvalPathSummary-${def.id}"></p>
        ${soilBoxes}
        <div class="approval-path-steps">
          <div class="approval-path-step">
            <div class="approval-path-num">1</div>
            <div>
              <h4>Section review</h4>
              <p>${approvalEsc(def.sectionHelp)}</p>
              <select id="approvalSection-${def.id}" onchange="approvalPathPreview()">${approvalUserOptions(users, route.section_approver_id)}</select>
            </div>
          </div>
          <div class="approval-path-step">
            <div class="approval-path-num">2</div>
            <div>
              <h4>Final approval and distribution</h4>
              <p>This person is the only one who can send the email.</p>
              <select id="approvalFinal-${def.id}" onchange="approvalPathPreview()">${approvalUserOptions(users, route.final_approver_id)}</select>
            </div>
          </div>
        </div>
      </section>`;
  }).join('');
  container.innerHTML = cards;
  approvalPathPreview();
}

async function ensureApproverFlag(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const users = await getUsers();
  let changed = false;
  const updated = users.map(user => {
    if (!ids.includes(user.id)) return user;
    if (user.role === 'admin' || user.can_approve_reports) return user;
    changed = true;
    return { ...user, can_approve_reports: true };
  });
  if (!changed) return true;
  const saved = await saveUsers(updated);
  if (!saved?.ok) return false;
  if (currentUser && ids.includes(currentUser.id) && currentUser.role !== 'admin') {
    currentUser = { ...currentUser, can_approve_reports: true };
    try { sessionStorage.setItem('st_current_user', JSON.stringify(currentUser)); } catch (e) {}
  }
  return true;
}

async function saveApprovalPaths() {
  const drafts = approvalPathDraftsFromForm();
  const soil = drafts.find(draft => draft.id === 'soil-aggregate');
  if (!soil?.materials.length) { showToast('Choose soil, aggregate, or both.', 'error'); return; }
  if (!soil.section_approver_id || !soil.final_approver_id) {
    showToast('Choose who reviews soil and aggregate, and who gives final approval.', 'error');
    return;
  }
  for (const draft of drafts) {
    if (draft.id === 'soil-aggregate') continue;
    const hasSection = !!draft.section_approver_id;
    const hasFinal = !!draft.final_approver_id;
    if (hasSection !== hasFinal) {
      const title = approvalPathDef(draft.id)?.title || 'that path';
      showToast(`Choose both people for ${title}, or leave both blank.`, 'error');
      return;
    }
  }
  const ids = drafts.flatMap(draft => [draft.section_approver_id, draft.final_approver_id]);
  const granted = await ensureApproverFlag(ids);
  if (!granted) { showToast('Could not give those people approval access.', 'error'); return; }
  const ok = await persistApprovalRoutes({ routes: drafts });
  if (!ok) return;
  await renderApprovalPaths();
  refreshApprovalBadge();
  showToast('Approval paths saved.', 'success');
}

async function umToggleApprover(userId, checked) {
  const users = await getUsers();
  const target = users.find(u => u.id === userId);
  if (target && (target.role === 'ccrl' || target.role === 'consultant')) {
    showToast(target.role === 'consultant' ? 'Consultants cannot approve records.' : 'CCRL assessors cannot approve records.');
    await umRenderUsers();
    return;
  }
  const updated = users.map(u => u.id === userId ? { ...u, can_approve_reports: checked } : u);
  const saved = await saveUsers(updated);
  if (!saved.ok) {
    showToast('Could not save that approval setting.', 'error');
    await umRenderUsers();
    return;
  }
  // If the current user just had their own permissions changed, update live
  if (currentUser && currentUser.id === userId) {
    currentUser = { ...currentUser, can_approve_reports: checked };
    sessionStorage.setItem('st_current_user', JSON.stringify(currentUser));
    refreshApprovalBadge();
  }
  showToast(checked ? 'Report approval access granted ✓' : 'Report approval access removed', 'info');
}

async function umDeleteUser(id) {
  _stUsersCache = null;
  if (db) {
    try {
      const { error } = await db.from('st_users').delete().eq('id', id);
      if (error) throw error;
    } catch (e) {
      console.error('umDeleteUser:', e);
      showToast('Delete failed', 'error');
      return;
    }
  } else {
    // localStorage fallback
    const users = JSON.parse(localStorage.getItem('st_users') || '[]').filter(u => u.id !== id);
    localStorage.setItem('st_users', JSON.stringify(users));
  }
  await umRenderUsers();
}


// Zero-dependency headless-Chrome page driver for LabTrak tests (Node 22+, global WebSocket).
// Serves the repo over http://127.0.0.1, blocks all external hosts (hermetic + offline-like),
// records uncaught errors / console.error / local 404s, and lets the caller evaluate code.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

export function findChrome() {
  const c = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
  return c.find(p => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };

export async function withLabtrakPage(root, fn, { page = 'deldot-sampletrack.html', settleMs = 4000, allowNetwork = !!process.env.SMOKE_ALLOW_NETWORK, preScript = '' } = {}) {
  const chromePath = findChrome();
  if (!chromePath || typeof WebSocket === 'undefined') return { skipped: 'no Chrome or no global WebSocket (need Node 22+)' };
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, u === '/' ? page : u);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'labtrak-cdp-'));
  const chrome = spawn(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  let ws;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const t = setTimeout(() => reject(new Error('Chrome did not start')), 20000);
      chrome.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]); } });
    });
    ws = new WebSocket(wsUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let nextId = 1; const pending = new Map(); const listeners = [];
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); }
      else listeners.forEach(f => f(msg));
    };
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = nextId++; pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
    const errors = []; const blocked = new Set(); const missing404 = [];
    let failOrigin = false;
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    listeners.push((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails;
        errors.push(`uncaught: ${(d.exception && d.exception.description) || d.text} @${(d.url || '').replace(origin, '')}:${d.lineNumber + 1}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        errors.push('console.error: ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' '));
      } else if (msg.method === 'Network.responseReceived' && msg.params.response.url.startsWith(origin) && msg.params.response.status >= 400) {
        missing404.push(msg.params.response.status + ' ' + msg.params.response.url.slice(origin.length));
      } else if (msg.method === 'Fetch.requestPaused') {
        const { requestId, request } = msg.params;
        const localish = request.url.startsWith(origin) || /^(data|blob):/.test(request.url);
        if (localish && !(failOrigin && request.url.startsWith(origin))) send('Fetch.continueRequest', { requestId }, sessionId).catch(() => {});
        else { blocked.add(new URL(request.url).host); send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' }, sessionId).catch(() => {}); }
      }
    });
    await send('Runtime.enable', {}, sessionId);
    await send('Network.enable', {}, sessionId);
    await send('Page.enable', {}, sessionId);
    if (!allowNetwork) await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
    if (preScript) await send('Page.addScriptToEvaluateOnNewDocument', { source: preScript }, sessionId);
    await send('Page.navigate', { url: `${origin}/${page}` }, sessionId);
    await new Promise(r => setTimeout(r, settleMs));
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (r.exceptionDetails) throw new Error('evaluate failed: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result.value;
    };
    const goOffline = () => { failOrigin = true; };
    const reload = async () => {
      const loaded = new Promise((resolve) => {
        const fn = (msg) => {
          if (msg.sessionId !== sessionId) return;
          if (msg.method === 'Page.loadEventFired') {
            const i = listeners.indexOf(fn);
            if (i >= 0) listeners.splice(i, 1);
            resolve();
          }
        };
        listeners.push(fn);
      });
      await send('Page.reload', {}, sessionId);
      await Promise.race([loaded, new Promise(r => setTimeout(r, 15000))]);
    };
    const value = await fn({ evaluate, errors, blocked, missing404, origin, goOffline, reload, send: (m, p) => send(m, p, sessionId) });
    return { value, errors, blocked: [...blocked].sort(), missing404 };
  } finally {
    try { ws && ws.close(); } catch {}
    chrome.kill('SIGKILL'); server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  }
}

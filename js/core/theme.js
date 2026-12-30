function renderAppBuildStamp() {
  const el = document.getElementById('appBuildStamp');
  if (el) el.textContent = 'LabTrak build ' + APP_BUILD;
}

const SKIN_STORAGE_KEY = 'st_app_skin';
const THEME_KEY = 'labtrak_theme';

const APP_THEMES = {
  dark: {
    label: 'Dark',
    light: false,
    preview: '#071321'
  },
  light: {
    label: 'Light',
    light: true,
    preview: '#eef1f4'
  }
};

const APP_SKINS = APP_THEMES;

const LEGACY_INLINE_VARS = [
  '--bg', '--surface', '--panel', '--panel-2', '--border', '--border-2',
  '--accent', '--accent2', '--accent3', '--gold', '--on-accent',
  '--green', '--green2', '--red', '--red2', '--blue', '--blue2',
  '--text', '--text-2', '--muted', '--muted-2',
  '--sans', '--display', '--mono',
  '--metal-gold', '--metal-subtle', '--metal-border', '--metal-glow', '--metal-glow-sm'
];

function normalizeThemeId(raw) {
  if (!raw) return 'dark';
  const v = String(raw).toLowerCase();
  if (v === 'light' || v === 'paper' || v === 'sun') return 'light';
  return 'dark';
}

function getActiveThemeId() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved) return normalizeThemeId(saved);
    const old = localStorage.getItem(SKIN_STORAGE_KEY);
    if (old) return normalizeThemeId(old);
  } catch (e) {}
  return 'dark';
}

function getActiveSkinId() {
  return getActiveThemeId();
}

function applyAppearance() {
  const themeId = getActiveThemeId();
  const root = document.documentElement;
  for (let i = 0; i < LEGACY_INLINE_VARS.length; i++) {
    root.style.removeProperty(LEGACY_INLINE_VARS[i]);
  }
  root.dataset.theme = themeId;
  delete root.dataset.skin;
  delete root.dataset.color;
  delete root.dataset.font;
  root.classList.remove('type-large', 'comfort-mode');
  if (document.body) {
    document.body.style.backgroundColor = '';
    document.body.style.backgroundImage = '';
  }
  try {
    localStorage.setItem(THEME_KEY, themeId);
    localStorage.setItem(SKIN_STORAGE_KEY, themeId);
  } catch (e) {}
  renderSkinPicker();
}

function setAppTheme(id) {
  const themeId = normalizeThemeId(id);
  try { localStorage.setItem(THEME_KEY, themeId); } catch (e) {}
  applyAppearance();
}

function toggleAppTheme() {
  setAppTheme(getActiveThemeId() === 'light' ? 'dark' : 'light');
}

function applySkin(skinId) {
  setAppTheme(skinId);
}

function setAppearance(group, id) {
  if (group !== 'theme') return;
  setAppTheme(id);
}

function renderSkinPicker() {
  const themeId = getActiveThemeId();
  const themes = document.getElementById('themePicker');
  if (themes) {
    themes.innerHTML = Object.entries(APP_THEMES).map(([id, theme]) => {
      const dot = '<span class="appear-dot" style="background:' + theme.preview + '"></span>';
      return '<button type="button" class="appear-chip' + (id === themeId ? ' on' : '') + '" data-theme-choice="' + id + '" onclick="setAppTheme(\'' + id + '\')" aria-pressed="' + (id === themeId ? 'true' : 'false') + '">' + dot + theme.label + '</button>';
    }).join('');
  }
  const nextLabel = themeId === 'light' ? 'Dark mode' : 'Light mode';
  document.querySelectorAll('[data-lt-theme-toggle]').forEach(btn => {
    const lbl = btn.querySelector('.lt-theme-toggle-label');
    if (lbl) lbl.textContent = nextLabel;
    else btn.textContent = nextLabel;
    btn.setAttribute('aria-pressed', themeId === 'light' ? 'true' : 'false');
    btn.setAttribute('title', 'Switch to ' + nextLabel);
  });
}

function initAppSkin() {
  applyAppearance();
}

function isComfortMode() { return false; }
function applyComfortColors() {}
function applyComfortVisuals() { applyAppearance(); }
function setComfortMode() {}
function toggleComfortMode() {}
function updateComfortModeUI() {}
function initComfortMode() {
  document.documentElement.classList.remove('comfort-mode', 'type-large');
}

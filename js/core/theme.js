function renderAppBuildStamp() {
  const el = document.getElementById('appBuildStamp');
  if (el) el.textContent = 'LabTrak build ' + APP_BUILD;
}

const SKIN_STORAGE_KEY = 'st_app_skin';
const THEME_KEY = 'labtrak_theme';
const COLOR_KEY = 'labtrak_color';
const FONT_KEY = 'labtrak_font';
const SIZE_KEY = 'labtrak_type_size';

const RETRO_SKIN = {
  label: '8-Bit',
  desc: 'Konami unlock',
  hidden: true,
  light: false,
  preview: '#101050',
  bodyBg: 'linear-gradient(180deg, #000088 0%, #101050 48%, #000044 100%)',
  vars: {
    '--bg': '#101050', '--surface': '#0000BC', '--panel': '#0058F8', '--panel-2': '#2038EC',
    '--border': '#FCFCFC', '--border-2': '#BCBCBC',
    '--accent': '#D82800', '--accent2': '#F83800', '--accent3': '#F8B800', '--gold': '#F8D878',
    '--on-accent': '#101050',
    '--green': '#007800', '--green2': '#44D800', '--red': '#A80000', '--red2': '#FC7460',
    '--blue': '#0044CC', '--blue2': '#3CBCFC',
    '--text': '#FCFCFC', '--text-2': '#BCBCBC', '--muted': '#7474FC', '--muted-2': '#5858D8'
  }
};

const APP_THEMES = {
  night: {
    label: 'Night',
    light: false,
    preview: '#0d1524',
    bodyBg: 'radial-gradient(ellipse at 18% 0%, rgba(46,224,200,0.06) 0%, transparent 42%)',
    vars: {
      '--bg': '#0d1524', '--surface': '#121b2c', '--panel': '#182433', '--panel-2': '#1e2c3e',
      '--border': '#2a3a52', '--border-2': '#3a4d68',
      '--text': '#eef3f8', '--text-2': '#c5d0de', '--muted': '#8ea0b5', '--muted-2': '#6d7f96',
      '--green': '#145c3a', '--green2': '#3dd68c', '--red': '#7f1d1d', '--red2': '#f07171',
      '--blue': '#1d4ed8', '--blue2': '#7cb3f0'
    }
  },
  paper: {
    label: 'Paper',
    light: true,
    preview: '#f3efe6',
    bodyBg: 'none',
    vars: {
      '--bg': '#f3efe6', '--surface': '#fffdf8', '--panel': '#ffffff', '--panel-2': '#f6f1e8',
      '--border': '#e2d8c8', '--border-2': '#cfc3ae',
      '--text': '#1c1915', '--text-2': '#3f3830', '--muted': '#6f675e', '--muted-2': '#8a8176',
      '--green': '#166534', '--green2': '#15803d', '--red': '#991b1b', '--red2': '#b91c1c',
      '--blue': '#1d4ed8', '--blue2': '#1d4ed8'
    }
  },
  sun: {
    label: 'Sun',
    light: true,
    preview: '#fff7d6',
    bodyBg: 'none',
    vars: {
      '--bg': '#fff7d6', '--surface': '#fffdf2', '--panel': '#ffffff', '--panel-2': '#fff3bf',
      '--border': '#1c1915', '--border-2': '#1c1915',
      '--text': '#111111', '--text-2': '#1c1915', '--muted': '#3f3a32', '--muted-2': '#57534e',
      '--green': '#14532d', '--green2': '#166534', '--red': '#7f1d1d', '--red2': '#991b1b',
      '--blue': '#1e3a8a', '--blue2': '#1e40af'
    }
  },
  ink: {
    label: 'Ink',
    light: false,
    preview: '#050505',
    bodyBg: 'none',
    vars: {
      '--bg': '#050505', '--surface': '#0e0e0e', '--panel': '#161616', '--panel-2': '#1f1f1f',
      '--border': '#2e2e2e', '--border-2': '#454545',
      '--text': '#f7f7f7', '--text-2': '#d4d4d4', '--muted': '#a3a3a3', '--muted-2': '#737373',
      '--green': '#166534', '--green2': '#4ade80', '--red': '#7f1d1d', '--red2': '#f87171',
      '--blue': '#1d4ed8', '--blue2': '#93c5fd'
    }
  },
  retro: RETRO_SKIN
};

const APP_COLORS = {
  teal: {
    label: 'Teal', swatch: '#2ee0c8',
    dark: { '--accent': '#0f766e', '--accent2': '#2ee0c8', '--accent3': '#99f6e4', '--gold': '#2ee0c8', '--on-accent': '#04222a' },
    light: { '--accent': '#0f766e', '--accent2': '#0f766e', '--accent3': '#115e59', '--gold': '#0f766e', '--on-accent': '#ffffff' }
  },
  copper: {
    label: 'Copper', swatch: '#e08a3c',
    dark: { '--accent': '#c2410c', '--accent2': '#f0a05a', '--accent3': '#fdba74', '--gold': '#f0a05a', '--on-accent': '#1a0f00' },
    light: { '--accent': '#9a3412', '--accent2': '#9a3412', '--accent3': '#7c2d12', '--gold': '#9a3412', '--on-accent': '#ffffff' }
  },
  blue: {
    label: 'Blue', swatch: '#60a5fa',
    dark: { '--accent': '#2563eb', '--accent2': '#60a5fa', '--accent3': '#bfdbfe', '--gold': '#60a5fa', '--on-accent': '#041018' },
    light: { '--accent': '#1d4ed8', '--accent2': '#1d4ed8', '--accent3': '#1e3a8a', '--gold': '#1d4ed8', '--on-accent': '#ffffff' }
  },
  green: {
    label: 'Green', swatch: '#4ade80',
    dark: { '--accent': '#15803d', '--accent2': '#4ade80', '--accent3': '#bbf7d0', '--gold': '#4ade80', '--on-accent': '#052e16' },
    light: { '--accent': '#166534', '--accent2': '#166534', '--accent3': '#14532d', '--gold': '#166534', '--on-accent': '#ffffff' }
  },
  rose: {
    label: 'Rose', swatch: '#fb7185',
    dark: { '--accent': '#be123c', '--accent2': '#fb7185', '--accent3': '#fecdd3', '--gold': '#fb7185', '--on-accent': '#1a0508' },
    light: { '--accent': '#9f1239', '--accent2': '#9f1239', '--accent3': '#881337', '--gold': '#9f1239', '--on-accent': '#ffffff' }
  }
};

const APP_FONTS = {
  plain: { label: 'Plain', sans: "'Inter', sans-serif", display: "'Roboto Condensed', sans-serif", mono: "'DM Mono', monospace" },
  shop: { label: 'Shop', sans: "'Barlow', sans-serif", display: "'Barlow', sans-serif", mono: "'DM Mono', monospace" },
  instrument: { label: 'Instrument', sans: "'IBM Plex Sans', sans-serif", display: "'IBM Plex Sans', sans-serif", mono: "'IBM Plex Mono', monospace" },
  condensed: { label: 'Condensed', sans: "'Roboto Condensed', sans-serif", display: "'Roboto Condensed', sans-serif", mono: "'DM Mono', monospace" }
};

const APP_SIZES = {
  regular: { label: 'Regular' },
  large: { label: 'Large' }
};

const APP_SKINS = APP_THEMES;

function metalVars(accent, highlight) {
  return {
    '--metal-gold': 'linear-gradient(135deg, ' + accent + ' 0%, ' + highlight + ' 50%, ' + accent + ' 100%)',
    '--metal-subtle': 'linear-gradient(135deg, ' + accent + '33 0%, ' + highlight + '55 50%, ' + accent + '33 100%)',
    '--metal-border': 'linear-gradient(135deg, ' + accent + ', ' + highlight + ', ' + accent + ')',
    '--metal-glow': '0 0 16px ' + accent + '66',
    '--metal-glow-sm': '0 0 10px ' + accent + '44'
  };
}

function getActiveThemeId() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved && APP_THEMES[saved]) return saved;
    const old = localStorage.getItem(SKIN_STORAGE_KEY);
    if (old === 'retro') return 'retro';
    if (old === 'light') return 'paper';
    if (old === 'midnight') return 'ink';
  } catch (e) {}
  return 'night';
}

function getActiveColorId() {
  try {
    const saved = localStorage.getItem(COLOR_KEY);
    if (saved && APP_COLORS[saved]) return saved;
  } catch (e) {}
  return 'teal';
}

function getActiveFontId() {
  try {
    const saved = localStorage.getItem(FONT_KEY);
    if (saved && APP_FONTS[saved]) return saved;
  } catch (e) {}
  return 'plain';
}

function getActiveSizeId() {
  try {
    const saved = localStorage.getItem(SIZE_KEY);
    if (saved && APP_SIZES[saved]) return saved;
    if (localStorage.getItem('labtrak_comfort_mode') === '1') return 'large';
  } catch (e) {}
  return 'regular';
}

function getActiveSkinId() {
  return getActiveThemeId();
}

function applyAppearance() {
  const themeId = getActiveThemeId();
  const colorId = getActiveColorId();
  const fontId = getActiveFontId();
  const sizeId = getActiveSizeId();
  const theme = APP_THEMES[themeId] || APP_THEMES.night;
  const color = APP_COLORS[colorId] || APP_COLORS.teal;
  const font = APP_FONTS[fontId] || APP_FONTS.plain;
  const root = document.documentElement;
  const retro = themeId === 'retro';
  const vars = Object.assign({}, theme.vars);
  if (!retro) {
    Object.assign(vars, theme.light ? color.light : color.dark);
    Object.assign(vars, metalVars(vars['--accent'], vars['--accent3']));
    vars['--sans'] = font.sans;
    vars['--display'] = font.display;
    vars['--mono'] = font.mono;
  }
  Object.entries(vars).forEach(([key, val]) => root.style.setProperty(key, val));
  root.dataset.skin = retro ? 'retro' : themeId;
  root.dataset.theme = themeId;
  root.dataset.color = colorId;
  root.dataset.font = fontId;
  root.classList.toggle('type-large', !retro && sizeId === 'large');
  root.classList.remove('comfort-mode');
  if (document.body) {
    document.body.style.backgroundColor = vars['--bg'];
    document.body.style.backgroundImage = theme.bodyBg || 'none';
  }
  try {
    localStorage.setItem(THEME_KEY, themeId);
    localStorage.setItem(COLOR_KEY, colorId);
    localStorage.setItem(FONT_KEY, fontId);
    localStorage.setItem(SIZE_KEY, sizeId);
    localStorage.setItem(SKIN_STORAGE_KEY, themeId);
  } catch (e) {}
  renderSkinPicker();
}

function applySkin(skinId) {
  const map = { deldot: 'night', slate: 'night', light: 'paper', midnight: 'ink', retro: 'retro' };
  const themeId = APP_THEMES[skinId] ? skinId : (map[skinId] || 'night');
  try { localStorage.setItem(THEME_KEY, themeId); } catch (e) {}
  applyAppearance();
}

function setAppearance(group, id) {
  const keys = { theme: THEME_KEY, color: COLOR_KEY, font: FONT_KEY, size: SIZE_KEY };
  const catalogs = { theme: APP_THEMES, color: APP_COLORS, font: APP_FONTS, size: APP_SIZES };
  if (!keys[group] || !catalogs[group][id]) return;
  if (group === 'theme' && id === 'retro' && !isKonamiUnlocked()) return;
  try { localStorage.setItem(keys[group], id); } catch (e) {}
  applyAppearance();
}

function appearChip(group, id, label, on, extra) {
  return '<button type="button" class="appear-chip' + (on ? ' on' : '') + '" style="' + (extra || '') + '" onclick="setAppearance(\'' + group + '\',\'' + id + '\')" aria-pressed="' + (on ? 'true' : 'false') + '">' + label + '</button>';
}

function renderSkinPicker() {
  const themeId = getActiveThemeId();
  const themes = document.getElementById('themePicker');
  const colors = document.getElementById('colorPicker');
  const fonts = document.getElementById('fontPicker');
  const sizes = document.getElementById('sizePicker');
  if (themes) {
    themes.innerHTML = Object.entries(APP_THEMES).filter(([id, theme]) => !theme.hidden || isKonamiUnlocked() || id === themeId).map(([id, theme]) => {
      const dot = '<span class="appear-dot" style="background:' + theme.preview + '"></span>';
      return '<button type="button" class="appear-chip' + (id === themeId ? ' on' : '') + '" onclick="setAppearance(\'theme\',\'' + id + '\')" aria-pressed="' + (id === themeId) + '">' + dot + theme.label + '</button>';
    }).join('');
  }
  if (colors) {
    const active = getActiveColorId();
    colors.innerHTML = Object.entries(APP_COLORS).map(([id, color]) => {
      return '<button type="button" class="appear-chip' + (id === active ? ' on' : '') + '" onclick="setAppearance(\'color\',\'' + id + '\')" aria-pressed="' + (id === active) + '"><span class="appear-dot" style="background:' + color.swatch + '"></span>' + color.label + '</button>';
    }).join('');
  }
  if (fonts) {
    const active = getActiveFontId();
    fonts.innerHTML = Object.entries(APP_FONTS).map(([id, font]) => {
      return '<button type="button" class="appear-chip' + (id === active ? ' on' : '') + '" style="font-family:' + font.sans + '" onclick="setAppearance(\'font\',\'' + id + '\')" aria-pressed="' + (id === active) + '">' + font.label + '</button>';
    }).join('');
  }
  if (sizes) {
    const active = getActiveSizeId();
    sizes.innerHTML = Object.entries(APP_SIZES).map(([id, size]) => {
      return '<button type="button" class="appear-chip' + (id === active ? ' on' : '') + '" onclick="setAppearance(\'size\',\'' + id + '\')" aria-pressed="' + (id === active) + '">' + size.label + '</button>';
    }).join('');
  }
}

function initAppSkin() {
  applyAppearance();
}

const COMFORT_STORAGE_KEY = 'labtrak_comfort_mode';
function isComfortMode() { return getActiveSizeId() === 'large'; }
function applyComfortColors() {}
function applyComfortVisuals() { applyAppearance(); }
function setComfortMode(on) { setAppearance('size', on ? 'large' : 'regular'); }
function toggleComfortMode() { setAppearance('size', isComfortMode() ? 'regular' : 'large'); }
function updateComfortModeUI() {}
function initComfortMode() {
  document.documentElement.classList.remove('comfort-mode');
}

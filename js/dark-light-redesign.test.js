'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, readLabtrakHtml, readLabtrakCss } = require('./test-support/labtrak-source');

const html = readLabtrakHtml();
const css = readLabtrakCss();
const ltCss = fs.readFileSync(path.join(ROOT, 'css', 'lt-theme.css'), 'utf8');
const themeSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'theme.js'), 'utf8');

// 1. Only dark and light themes exist; no color/font/size pickers or retro skin
assert.ok(!/APP_COLORS|APP_FONTS|APP_SIZES|RETRO_SKIN|isKonamiUnlocked/.test(themeSrc), 'legacy theme catalogs removed from theme.js');
assert.ok(!/id="colorPicker"|id="fontPicker"|id="sizePicker"/.test(html), 'extra appearance pickers removed from HTML');
assert.ok(/id="themePicker"/.test(html), 'dark/light themePicker present in Settings -> Appearance');

// 2. Execute theme.js in a sandbox to test default, legacy migration, and toggle persistence
function makeSandbox(initialStorage) {
  const store = Object.assign({}, initialStorage);
  const removedProps = [];
  const classes = new Set(['type-large', 'comfort-mode']);
  const dataset = { skin: 'retro', color: 'teal', font: 'shop' };
  const themePicker = { innerHTML: '' };
  const toggleBtn = {
    attrs: {},
    lbl: { textContent: '' },
    querySelector(sel) { return sel === '.lt-theme-toggle-label' ? this.lbl : null; },
    setAttribute(k, v) { this.attrs[k] = v; },
  };
  const sandbox = {
    APP_BUILD: '2026.12.102-sos-per-source',
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    },
    document: {
      documentElement: {
        dataset,
        style: { removeProperty: p => removedProps.push(p) },
        classList: { remove: (...cs) => cs.forEach(c => classes.delete(c)) },
      },
      body: { style: { backgroundColor: '#000', backgroundImage: 'none' } },
      getElementById: id => (id === 'themePicker' ? themePicker : null),
      querySelectorAll: sel => (sel === '[data-lt-theme-toggle]' ? [toggleBtn] : []),
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(themeSrc + '; this.__APP_THEMES = APP_THEMES;', sandbox);
  return { sandbox, store, dataset, classes, themePicker, toggleBtn };
}

// Default is dark
{
  const { sandbox, store, dataset, classes, themePicker, toggleBtn } = makeSandbox({});
  assert.deepStrictEqual(Object.keys(sandbox.__APP_THEMES), ['dark', 'light'], 'only dark and light exist');
  sandbox.applyAppearance();
  assert.strictEqual(dataset.theme, 'dark', 'defaults to dark');
  assert.strictEqual(store.labtrak_theme, 'dark', 'persists dark');
  assert.strictEqual(dataset.skin, undefined, 'clears legacy data-skin');
  assert.strictEqual(dataset.color, undefined, 'clears legacy data-color');
  assert.strictEqual(dataset.font, undefined, 'clears legacy data-font');
  assert.ok(!classes.has('type-large') && !classes.has('comfort-mode'), 'clears legacy classes');
  assert.strictEqual(toggleBtn.lbl.textContent, 'Light mode', 'toggle offers Light mode when in dark');
  assert.ok(themePicker.innerHTML.includes('Dark') && themePicker.innerHTML.includes('Light'), 'picker has Dark and Light');
  assert.ok(!/Night|Paper|Sun|Ink|8-Bit/.test(themePicker.innerHTML), 'picker has no legacy themes');

  // Toggle to light and verify persistence
  sandbox.toggleAppTheme();
  assert.strictEqual(dataset.theme, 'light', 'toggles to light');
  assert.strictEqual(store.labtrak_theme, 'light', 'persists light');
  assert.strictEqual(toggleBtn.lbl.textContent, 'Dark mode', 'toggle offers Dark mode when in light');

  // Toggle back to dark
  sandbox.toggleAppTheme();
  assert.strictEqual(dataset.theme, 'dark', 'toggles back to dark');
  assert.strictEqual(store.labtrak_theme, 'dark', 'persists dark again');
}

// Legacy saved theme migrations
for (const [oldVal, expected] of [
  ['paper', 'light'], ['sun', 'light'], ['light', 'light'],
  ['night', 'dark'], ['ink', 'dark'], ['retro', 'dark'], ['deldot', 'dark'], ['unknown', 'dark']
]) {
  const { sandbox, dataset } = makeSandbox({ labtrak_theme: oldVal });
  sandbox.applyAppearance();
  assert.strictEqual(dataset.theme, expected, 'migrates ' + oldVal + ' -> ' + expected);
}

// 3. CSS defines approved Dark & Light palette tokens
assert.ok(ltCss.includes('--lt-bg: #071321') && ltCss.includes(':root[data-theme="light"]') && ltCss.includes('--lt-bg: #eef1f4'), 'lt-theme.css defines dark & light tokens');
assert.ok(css.includes('--bg:      #071321') && css.includes(':root[data-theme="light"]') && css.includes('--bg:      #eef1f4'), 'labtrak.css defines dark & light tokens');

// 4. Soil Lab: results up front, phone sticky Save, Display toggle, NO test tabs / NO Next button
const slView = html.split('id="soillab-view"')[1].split('id="fieldhub-view"')[0];
['sl_moist_pct', 'sl_ll_box_val', 'sl_pl_box_val', 'sl_sum_ll', 'sl_sum_pl', 'sl_sum_pi', 'sl_phone_save_bar', 'data-lt-theme-toggle'].forEach(tok => {
  assert.ok(slView.includes(tok), 'Soil Lab includes ' + tok);
});
assert.ok(!/sl-test-tabs|phone-next|Next &rarr;/.test(slView), 'Soil Lab has no test tabs and no Next button');

console.log('ok dark-light-redesign');

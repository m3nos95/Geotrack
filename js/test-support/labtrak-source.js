'use strict';
// Shared reader for tests that inspect LabTrak source text.
//
// LabTrak is being split out of deldot-sampletrack.html into js/core/*, js/modules/*
// and config/*. Tests used to read the HTML file directly. readLabtrakSource() returns
// the HTML with every split-out <script src="js/(core|modules|config)/..."> tag replaced
// by the file's contents inside a plain <script> tag, so the text matches the
// pre-split monolith and existing regex/indexOf/extractFn assertions keep working.
//
// EXPECTED_APP_BUILD / EXPECTED_BORELOG_BUILD are the single place a PR bumps the
// expected build strings (instead of 9+ test files).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'deldot-sampletrack.html');

const EXPECTED_APP_BUILD = '2026.12.81-qr-sticker-select';
const EXPECTED_BORELOG_BUILD = '2026.12.09-drive';

// Only these folders are "split-out LabTrak source". Older standalone helpers such as
// js/hand-sheet.js stay as-is so negative assertions on the HTML do not change meaning.
const SPLIT_TAG = /<script src="((?:js\/core|js\/modules|config)\/[^"?]+\.js)(?:\?v=([^"]*))?"><\/script>/g;

function splitScripts(html) {
  const out = [];
  let m;
  SPLIT_TAG.lastIndex = 0;
  while ((m = SPLIT_TAG.exec(html))) out.push({ tag: m[0], file: m[1], version: m[2] || '' });
  return out;
}

function readLabtrakHtml() {
  return fs.readFileSync(PAGE, 'utf8');
}

// Lazy modules (js/core/lazy.js) are not script-tagged; the page keeps a marker where the tag
// used to be: <!-- lt-lazy:<module> <file> -->.
const LAZY_MARKER = /<!-- lt-lazy:([\w-]+) (\S+\.js) -->/g;

function lazyMarkers(html) {
  const out = [];
  let m;
  LAZY_MARKER.lastIndex = 0;
  while ((m = LAZY_MARKER.exec(html))) out.push({ marker: m[0], module: m[1], file: m[2] });
  return out;
}

// The page text as if every script were still inline in deldot-sampletrack.html. Lazy-module
// markers expand at their original position (split-out folders inline, js/*.js back to the
// cache-busted tag), so existing source assertions keep their meaning.
function readLabtrakSource() {
  const html = readLabtrakHtml().replace(LAZY_MARKER, (marker, mod, file) =>
    '<script src="' + file + '?v=' + EXPECTED_APP_BUILD + '"></script>');
  return html.replace(SPLIT_TAG, (tag, file) => {
    const body = fs.readFileSync(path.join(ROOT, file), 'utf8');
    return '<script>\n' + body + '</script>';
  });
}

function readLabtrakCss() {
  return fs.readFileSync(path.join(ROOT, 'css', 'labtrak.css'), 'utf8') +
    '\n' + fs.readFileSync(path.join(ROOT, 'css', 'motion.css'), 'utf8');
}

module.exports = {
  ROOT,
  PAGE,
  EXPECTED_APP_BUILD,
  EXPECTED_BORELOG_BUILD,
  readLabtrakHtml,
  readLabtrakSource,
  readLabtrakCss,
  splitScripts,
  lazyMarkers,
};

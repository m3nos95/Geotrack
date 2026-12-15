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

const EXPECTED_APP_BUILD = '2026.12.59-concrete-split';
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

function readLabtrakSource() {
  const html = readLabtrakHtml();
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
};

'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readLabtrakSource, readLabtrakCss } = require('./test-support/labtrak-source');

const html = readLabtrakSource();
const css = readLabtrakCss();
const hub = html.split('id="setupOverlay"')[1].split('id="settingsGroupOverlay"')[0];
const groups = html.split('id="settingsGroupOverlay"')[1].split('id="glossaryOverlay"')[0];
const glossary = html.split('id="glossaryOverlay"')[1].split('id="userOverlay"')[0];

assert.ok(/id="settingsGroupList"/.test(hub), 'Settings hub lists groups');
assert.ok(/id="btnOpenGlossary"/.test(hub), 'Report glossary still opens from Settings');
assert.ok(/openGlossaryScreen\(\)/.test(hub));
assert.ok(/Open/.test(hub));

const groupIds = [
  'connection', 'sheets', 'people', 'access', 'lab', 'programs', 'help', 'appearance', 'account'
];
for (const id of groupIds) {
  assert.ok(new RegExp('openSettingsGroup\\(\'' + id + '\'\\)').test(hub), 'hub opens ' + id);
  assert.ok(new RegExp('id="settingsGroup-' + id + '"').test(groups), 'screen exists for ' + id);
  assert.ok(!new RegExp('id="settingsGroup-' + id + '"').test(hub), id + ' screen is not embedded in Settings hub');
}

assert.ok(!/id="setupDbSection"/.test(hub), 'Database options leave the hub');
assert.ok(!/id="sbUrl"/.test(hub));
assert.ok(!/id="aiKey"/.test(hub));
assert.ok(!/id="userMgmtSection"/.test(hub));
assert.ok(!/id="appearanceSection"/.test(hub));
assert.ok(!/id="myAccountSection"/.test(hub));
assert.ok(!/id="glossaryTermList"/.test(hub));
assert.ok(!/id="gl_term"/.test(hub));

assert.ok(/id="setupDbSection"/.test(groups));
assert.ok(/id="sbUrl"/.test(groups));
assert.ok(/id="setupAuthSection"/.test(groups));
assert.ok(/id="setupHandSheetSection"/.test(groups));
assert.ok(/id="aiKey"/.test(groups));
assert.ok(/id="supplierInviteSection"/.test(groups));
assert.ok(/id="userMgmtSection"/.test(groups));
assert.ok(/id="contrakAccessSection"/.test(groups));
assert.ok(/id="geotrakAccessSection"/.test(groups));
assert.ok(/id="dataMaintenanceSection"/.test(groups));
assert.ok(/id="sosSqlSection"/.test(groups));
assert.ok(/id="borelogSqlSection"/.test(groups));
assert.ok(/id="helpSection"/.test(groups));
assert.ok(/id="appearanceSection"/.test(groups));
assert.ok(/id="myAccountSection"/.test(groups));
assert.ok(/id="acctRecoveryOn"/.test(groups) && /id="acctRecoveryEmail"/.test(groups), 'My account can set recovery email');
assert.ok(/id="sessionActionsSection"/.test(groups));
assert.ok(/closeSettingsGroup\(\)/.test(groups), 'group screens go back to Settings');
assert.ok(/labtrak-lockup/.test(groups));
// Step 10: the lockup alt text comes from config/tenant.js (logo.alt).
assert.ok(/data-lt-alt="\{logo\.alt\}"/.test(groups));
assert.ok(!/LabTrak\/R-18|SampleTrack/.test(groups.split('id="settingsGroupTitle"')[0]));

assert.ok(/id="glossaryTermList"/.test(glossary));
assert.ok(/id="gl_term"/.test(glossary));
assert.ok(!/id="setupDbSection"/.test(glossary));

assert.ok(/function openSettingsGroup/.test(html));
assert.ok(/function closeSettingsGroup/.test(html));
const openFn = html.slice(html.indexOf('function openSettingsGroup'), html.indexOf('function closeSettingsGroup'));
assert.ok(!/setSetupSectionOpen\(section, true\)/.test(openFn), 'a settings group keeps collapse state instead of opening every section');
assert.ok(/id === 'people'/.test(openFn) && /renderPeopleDirectory/.test(openFn), 'People loads its directory when that screen opens');
assert.ok(/collapsePeopleHeavySections/.test(openFn), 'People closes leftover invite/SQL/user sections before painting');
assert.ok(/<template id="siTicketSql">/.test(groups) && /<template id="peopleDirectorySql">/.test(groups), 'Copy SQL lives in inert templates, not live pres');
assert.ok(/function refreshSettingsGroupButtons/.test(html));
assert.ok(/#settingsGroupOverlay/.test(html));
assert.ok(/settingsGroupOverlay/.test(html.split('NAV_OVERLAY_IDS')[1].split(']')[0]));

assert.ok(!/guideVoice|Speak/.test(hub), 'Speak stays off Settings hub');
assert.ok(!/guideVoice|Speak/.test(groups), 'Speak stays off group screens');
assert.ok(!/guideVoice|Speak/.test(glossary), 'Speak stays off glossary screen');
assert.ok(/Settings does not show a Speak control/.test(html));
assert.ok(/localStorage\.setItem\(GUIDE_SPEAK_KEY, '0'\)/.test(html));
assert.ok(!css.includes('.guide-voice-fab'), 'old guide voice FAB CSS removed');

assert.ok(/@media print \{[\s\S]*#phoneTabBar[\s\S]*display:\s*none !important/.test(css));
assert.ok(/#app\.on-home #phoneTabBar/.test(css));
assert.ok(/#setupOverlay, #glossaryOverlay, #settingsGroupOverlay, #userOverlay/.test(css));
assert.ok(/#glossaryOverlay,\s*\n\s*#settingsGroupOverlay/.test(css));
assert.ok(/background: #041428/.test(css));

console.log('labtrak-settings-groups tests passed');

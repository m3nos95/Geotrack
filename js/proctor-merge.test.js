'use strict';
const assert = require('assert');
const vm = require('vm');
const { readLabtrakSource } = require('./test-support/labtrak-source');

const html = readLabtrakSource();

function extractFn(src, sig) {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'missing ' + sig);
  const b = src.indexOf('{', i);
  let depth = 0;
  for (let j = b; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error('unclosed ' + sig);
}

const prelude = [
  extractFn(html, 'function fcIsoMs(iso)'),
  extractFn(html, 'function fcMergeLists(local, remote)'),
  extractFn(html, 'function fcTombstone(id, prev)'),
].join('\n');

const ctx = {};
vm.createContext(ctx);
vm.runInContext(prelude + `
this.fcIsoMs = fcIsoMs;
this.fcMergeLists = fcMergeLists;
this.fcTombstone = fcTombstone;
`, ctx);

// two writers add different proctors → both kept
{
  const local = [{ id: 'a', name: 'A', updatedAt: '2026-12-10T10:00:00.000Z' }];
  const remote = [{ id: 'b', name: 'B', updatedAt: '2026-12-10T11:00:00.000Z' }];
  const m = ctx.fcMergeLists(local, remote);
  assert.strictEqual(m.length, 2);
  assert.ok(m.some(x => x.id === 'a') && m.some(x => x.id === 'b'));
}

// edit vs older remote → newer kept
{
  const local = [{ id: 'a', name: 'local-new', updatedAt: '2026-12-10T12:00:00.000Z' }];
  const remote = [{ id: 'a', name: 'remote-old', updatedAt: '2026-12-10T11:00:00.000Z' }];
  const m = ctx.fcMergeLists(local, remote);
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m[0].name, 'local-new');
}

// delete tombstone beats an older edit
{
  const local = [{ id: 'a', deletedAt: '2026-12-10T13:00:00.000Z', updatedAt: '2026-12-10T13:00:00.000Z' }];
  const remote = [{ id: 'a', name: 'still-there', updatedAt: '2026-12-10T12:00:00.000Z' }];
  const m = ctx.fcMergeLists(local, remote);
  assert.strictEqual(m.length, 1);
  assert.ok(m[0].deletedAt);
}

// newer edit beats older tombstone
{
  const local = [{ id: 'a', name: 'restored', updatedAt: '2026-12-10T14:00:00.000Z' }];
  const remote = [{ id: 'a', deletedAt: '2026-12-10T13:00:00.000Z', updatedAt: '2026-12-10T13:00:00.000Z' }];
  const m = ctx.fcMergeLists(local, remote);
  assert.strictEqual(m[0].name, 'restored');
  assert.ok(!m[0].deletedAt);
}

// legacy rows without updatedAt = epoch, lose to any dated row
{
  const local = [{ id: 'a', name: 'legacy' }];
  const remote = [{ id: 'a', name: 'dated', updatedAt: '2026-01-01T00:00:00.000Z' }];
  const m = ctx.fcMergeLists(local, remote);
  assert.strictEqual(m[0].name, 'dated');
}

// two legacy adds of different ids both kept
{
  const m = ctx.fcMergeLists([{ id: 'x', name: 'X' }], [{ id: 'y', name: 'Y' }]);
  assert.strictEqual(m.length, 2);
  assert.ok(m.some(x => x.id === 'x') && m.some(x => x.id === 'y'));
}

console.log('proctor-merge.test.js ok');

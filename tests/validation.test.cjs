const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const ctx = vm.createContext({ TextEncoder, TextDecoder, btoa, atob, URLSearchParams });
vm.runInContext(fs.readFileSync(path.join(root, 'vendor/libphonenumber.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'shared.js'), 'utf8'), ctx);
const valid = { t: 'Lunch 🎉', s: '2026-12-05T04:00:00Z', e: '2026-12-05T06:00:00Z', h: '6737123456' };
test('BN, MY, SG local and international phone formats', () => {
  for (const [raw, cc, expected] of [
    ['7123456', '673', '6737123456'], ['+673 7123456', '', '6737123456'],
    ['006737123456', '', '6737123456'], ['6737123456', '673', '6737123456'],
    ['0123456789', '60', '60123456789'], ['81234567', '65', '6581234567'],
  ]) assert.equal(ctx.normalizePhone(raw, cc), expected);
  for (const raw of ['1', 'abc1234567', '+000123456', '7123456 ext 1']) assert.equal(ctx.normalizePhone(raw, '673'), '');
  assert.equal(ctx.normalizePhone('7123456', ''), '');
});
test('invalid payloads fail before calendar generation', () => {
  for (const ev of [null, [], { t: 'Title only' }, {...valid, s: 'bad'}, {...valid, e: valid.s}, {...valid, e: '2026-12-04T04:00:00Z'}, {...valid, m: {}}, {...valid, h:'1'}]) {
    assert.ok(ctx.eventErrors(ev).length);
    assert.throws(() => ctx.buildIcs(ev));
  }
});
test('overnight dates, optional end and Unicode round trip', () => {
  const overnight = {...valid, e: '2026-12-06T01:00:00Z'};
  assert.equal(ctx.eventErrors(overnight).length, 0);
  assert.match(ctx.buildIcs(overnight), /DTEND:20261206T010000Z/);
  assert.match(ctx.buildIcs({...valid, e:''}), /DTEND:20261205T060000Z/);
  assert.equal(ctx.decodeEvent(ctx.encodeEvent(valid)).t, valid.t);
});

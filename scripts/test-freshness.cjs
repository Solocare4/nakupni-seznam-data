const assert = require('node:assert/strict');
const { assess, summary, failedKey } = require('./freshness.cjs');

const offer = (validFrom, validTo) => ({ validFrom, validTo });
const catalogs = {
  'a.json': { offers: [offer('2026-11-25', '2026-12-08')] },
  'b.json': { offers: [offer('2026-11-04', '2026-11-10')] },
  'c.json': { offers: [offer('2026-11-25', '2026-12-01')] },
  'd.json': { offers: [offer('2026-11-30', '2026-12-06')] },
};
const manifest = { catalogs: {
  penny: { path: 'a.json', validTo: '2026-12-08' },
  albert: { path: 'b.json', validTo: '2026-11-10' },
  billa: { path: 'c.json', validTo: '2026-12-01' },
  lidl: { path: 'd.json', validTo: '2026-12-06' },
  'kaufland/CZ3300': { path: 'd.json', validTo: '2026-12-06' },
} };
const run = failures => assess({ manifest, readCatalog: file => catalogs[file], failures, today: '2026-12-01', tomorrow: '2026-12-02' });
const status = (result, key) => result.rows.find(row => row.key === key).status;

assert.equal(failedKey('Error: penny: generator failed: x'), 'penny');
assert.equal(failedKey('kaufland/CZ3300: HTTP 500'), 'kaufland/CZ3300');
assert.equal(failedKey('albert branches: Albert coverage HTTP 400'), 'albert');

// Expired catalog fails the run even when its generator "succeeded".
let result = run([]);
assert.equal(status(result, 'albert'), 'stale');
assert.equal(result.ok, false);

// Source failure while the catalog is still valid tomorrow: warning only.
catalogs['b.json'].offers = [offer('2026-11-25', '2026-12-08')];
result = run(['lidl: PDF unavailable', 'kaufland/CZ3300: HTTP 500']);
assert.equal(status(result, 'lidl'), 'source-failed');
assert.equal(status(result, 'kaufland/CZ3300'), 'source-failed');
assert.equal(result.ok, true);

// Last valid day and the source failed: fail before the app goes empty.
result = run(['billa: BILLA: chybějící nebo nejednoznačný leták velky-letak']);
assert.equal(status(result, 'billa'), 'expiring');
assert.equal(result.ok, false);
assert.match(summary(result, '2026-12-01'), /billa .*končí a zdroj selhal/);

// Last valid day without a failure is normal (next leaflet not out yet).
assert.equal(run([]).ok, true);
console.log('OK: catalog freshness gate (stale, expiring, warnings)');

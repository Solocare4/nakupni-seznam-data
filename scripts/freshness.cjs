// Catalog freshness gate for the publishing workflow.
//
// Fails (and so triggers GitHub's failure e-mail) only when the app would show
// nothing current for a retailer: a published catalog has no offer valid today,
// or its source failed in this run and nothing will be valid tomorrow. A source
// failure while the catalog is still valid is reported as a warning instead,
// so a failed run always means real work and no longer hides among noise.
const fs = require('node:fs');
const path = require('node:path');

const pragueDay = (offsetDays = 0, now = new Date()) => {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

// "penny: generator failed", "kaufland/CZ3300: HTTP 500", "albert branches: …"
function failedKey(message) {
  const match = /^(?:Error:\s*)?([a-z]+(?:\/[A-Za-z0-9-]+)?)(?:\s+branches)?:/.exec(String(message));
  return match ? match[1] : null;
}

function assess({ manifest, readCatalog, failures = [], today = pragueDay(), tomorrow = pragueDay(1) }) {
  const failed = new Map();
  for (const message of failures) {
    const key = failedKey(message);
    if (key) failed.set(key, [...(failed.get(key) ?? []), String(message)]);
  }
  const rows = [];
  for (const [key, entry] of Object.entries(manifest.catalogs).sort(([a], [b]) => a.localeCompare(b))) {
    const offers = readCatalog(entry.path)?.offers ?? [];
    const valid = day => offers.filter(o => o.validFrom <= day && o.validTo >= day).length;
    const current = valid(today), next = valid(tomorrow);
    const errors = failed.get(key) ?? failed.get(key.split('/')[0]) ?? [];
    const status = current === 0 ? 'stale' : errors.length && next === 0 ? 'expiring' : errors.length ? 'source-failed' : 'ok';
    rows.push({ key, status, current, tomorrow: next, validTo: entry.validTo, errors });
  }
  const unmatched = failures.filter(message => !failedKey(message) || !rows.some(row => row.key === failedKey(message) || row.key.split('/')[0] === failedKey(message)));
  return { rows, unmatched, ok: rows.every(row => row.status === 'ok' || row.status === 'source-failed') };
}

function summary({ rows, unmatched }, today) {
  const label = { ok: '✅ OK', 'source-failed': '⚠️ zdroj selhal, katalog ještě platí', expiring: '❌ končí a zdroj selhal', stale: '❌ žádná platná akce' };
  const groups = new Map();
  for (const row of rows) {
    const name = row.key.split('/')[0];
    groups.set(name, [...(groups.get(name) ?? []), row]);
  }
  const lines = [`## Čerstvost katalogů (${today})`, '', '| Zdroj | Stav | Platné dnes | Platné zítra | Do |', '| --- | --- | ---: | ---: | --- |'];
  for (const [name, list] of groups) {
    const worst = ['stale', 'expiring', 'source-failed', 'ok'].find(status => list.some(row => row.status === status));
    const sum = field => list.reduce((total, row) => total + row[field], 0);
    const scope = list.length > 1 ? ` (${list.length} poboček${worst !== 'ok' ? `, problém: ${list.filter(row => row.status !== 'ok').map(row => row.key.split('/')[1]).join(', ')}` : ''})` : '';
    lines.push(`| ${name}${scope} | ${label[worst]} | ${sum('current')} | ${sum('tomorrow')} | ${list.map(row => row.validTo).sort().at(-1)} |`);
  }
  const errors = rows.flatMap(row => row.errors.map(error => `- \`${row.key}\`: ${error.slice(0, 300)}`));
  if (errors.length || unmatched.length) lines.push('', '### Chyby zdrojů', ...errors, ...unmatched.map(error => `- ${String(error).slice(0, 300)}`));
  return lines.join('\n') + '\n';
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const read = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const manifest = read(path.join(root, 'public/manifest.json'));
  const report = read(path.join(root, 'update-report.json')) ?? { failures: [] };
  const today = pragueDay();
  const result = assess({ manifest, readCatalog: file => read(path.join(root, 'public', file)), failures: report.failures, today, tomorrow: pragueDay(1) });
  const text = summary(result, today);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  for (const row of result.rows) {
    if (row.status === 'source-failed') console.log(`::warning title=${row.key}::Zdroj selhal, katalog platí do ${row.validTo}: ${row.errors.join(' | ').slice(0, 500)}`);
    if (row.status === 'stale' || row.status === 'expiring') console.log(`::error title=${row.key}::${row.status === 'stale' ? 'Žádná akce platná dnes' : 'Zítra nebude platná žádná akce a zdroj selhal'} (platí do ${row.validTo})`);
  }
  for (const message of result.unmatched) console.log(`::warning::${String(message).slice(0, 500)}`);
  if (!result.ok) process.exitCode = 1;
}

module.exports = { assess, summary, failedKey, pragueDay };

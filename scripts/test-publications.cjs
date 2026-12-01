// Publication discovery regressions (12/2026): every current leaflet must be found.
const assert = require('node:assert/strict');

// PENNY lists the weekly leaflet, next week's leaflet and seasonal catalogues
// with suffixed folder names; the first match on the page used to be taken.
const penny = require('./update-penny.cjs');
const pennyHtml = ['25_11_2026_katalog_vanoce/', '25_11_2026_kvod/', '02_12_2026_cp', '11_11_2026/', '16_12_2026/']
  .map(root => `"https://files.rewe.co.at/PennyIntLeaflet/CZ/${root}"`).join(' ');
const roots = penny.selectLeafletRoots(pennyHtml, '2026-12-01');
assert.deepEqual(roots.map(r => r.root.split('/CZ/')[1]), ['25_11_2026_kvod/', '25_11_2026_katalog_vanoce/', '02_12_2026_cp/']);
assert.equal(penny.parseGlobalValidity('https://files.rewe.co.at/PennyIntLeaflet/CZ/25_11_2026_katalog_vanoce/').validTo, '2026-12-01');
assert.throws(() => penny.selectLeafletRoots('"https://files.rewe.co.at/PennyIntLeaflet/CZ/25_11_2026_katalog_vanoce/"', '2026-12-01'), /platný pro dnešní den/);
console.log('OK: PENNY weekly, upcoming and catalogue publications');

// Lidl: Monday and Thursday leaflets, not brochures the layout parser misreads.
const lidl = require('./update-lidl.cjs');
const flyer = (id, name, from, to) => ({ id, name, title: '', offerStartDate: from, offerEndDate: to, pdfUrl: `https://assets.leaflets.schwarz/leaflets/pdfs/${id}/x.pdf` });
const flyers = [
  flyer('mon', 'Akční leták OD PONDĚLÍ', '2026-11-30', '2026-12-06'),
  flyer('thu', 'Akční leták OD ČTVRTKA', '2026-12-03', '2026-12-06'),
  flyer('next', 'Akční leták OD PONDĚLÍ', '2026-12-07', '2026-12-13'),
  flyer('old', 'Akční leták OD PONDĚLÍ', '2026-11-23', '2026-11-29'),
  flyer('far', 'Akční leták OD PONDĚLÍ', '2026-12-14', '2026-12-20'),
  flyer('nonfood', 'Spotřební zboží', '2026-11-30', '2026-12-06'),
  flyer('hits', 'Hity týdne se slevou až 50 %', '2026-11-30', '2026-12-06'),
  flyer('online', 'Online magazín prosinec lidl.cz', '2026-11-30', '2026-12-13'),
];
assert.deepEqual(lidl.chooseActive(flyers, '2026-12-01').map(f => f.id), ['mon', 'thu', 'next']);
console.log('OK: Lidl regular Monday/Thursday leaflets');

// Albert: named GraphQL operation; regular leaflets first, catalogues and store variants kept.
const albert = require('./albert-publications.cjs');
const leaflet = (slug, from, to) => ({ viewUrl: `https://letaky.albert.cz/${slug}/`, validityStartDateFormatted: from, validityEndDateFormatted: to });
const publications = albert.albertPublications({
  hypermarket: { leaflets: [leaflet('49hm_akcni_katalog_deli', '02.12.2026', '03.01.2027'), leaflet('49hm_akcni_letak_melnik', '02.12.2026', '08.12.2026'), leaflet('49hm_akcni_letak', '02.12.2026', '08.12.2026')] },
  supermarket: { leaflets: [leaflet('49sm_akcni_letak', '02.12.2026', '08.12.2026'), { viewUrl: 'https://www.albert.cz/jine' }] },
});
assert.deepEqual(publications.map(p => p.publication), ['49hm_akcni_letak', '49sm_akcni_letak', '49hm_akcni_katalog_deli', '49hm_akcni_letak_melnik']);
assert.throws(() => albert.albertPublications({ hypermarket: { leaflets: [leaflet('49hm_akcni_katalog_deli', '02.12.2026', '03.01.2027')] }, supermarket: { leaflets: [] } }), /No regular/);
const source = require('node:fs').readFileSync(require.resolve('./albert-publications.cjs'), 'utf8');
assert.match(source, /X-Apollo-Operation-Name/);
console.log('OK: Albert catalogues, store variants and named overview query');

// pdf-reader must work with the PDF.js version pinned in package.json.
require('./pdf-reader.cjs').getDocument({ data: new Uint8Array([37, 80, 68, 70]) }).promise
  .then(() => assert.fail('invalid PDF accepted'), error => { assert.notEqual(error.code, 'ERR_MODULE_NOT_FOUND'); console.log('OK: PDF reader loads the installed PDF.js'); });

// BILLA lists next week's leaflet next to the current one from about Friday.
const billa = require('./update-billa.cjs');
const billaHtml = ['velky-letak-25-11-1-12-2026', 'velky-letak-2-12-8-12-2026', 'maly-letak-25-11-1-12-2026']
  .map(slug => `https://view.publitas.com/billa-cz/${slug}/page/1`).join(' ');
const large = 'https://www.billa.cz/letaky-billa?tab=letaky-billa/velky-letak';
assert.equal(billa.selectPublicationSlug(billaHtml, large, '2026-12-01'), 'velky-letak-25-11-1-12-2026');
assert.equal(billa.selectUpcomingSlug(billaHtml, large, '2026-12-01'), 'velky-letak-2-12-8-12-2026');
assert.equal(billa.selectPublicationSlug(billaHtml, large, '2026-12-02'), 'velky-letak-2-12-8-12-2026');
assert.equal(billa.selectUpcomingSlug(billaHtml, large, '2026-12-02'), null);
assert.throws(() => billa.selectPublicationSlug(billaHtml, large, '2026-12-20'), /nejednoznačný/);
console.log('OK: BILLA current and next large leaflet');

// BILLA club-only discounts: published as loyalty prices only when provable.
const clubText = 'Hrozny révy vinné / balení, 500 g / 100 g = 10,98 Kč s Klubem/ / 13,98 Kč bez Klubu / -21% / běžná cena 69,90';
const club = billa.clubUnitPrice(clubText);
assert.deepEqual(club, { basis: 100, unit: 'g', price: 10.98 });
assert.equal(billa.clubPriceMatches(club, { quantity: 500, unit: 'g' }, 54.9), true);
assert.equal(billa.clubPriceMatches(club, { quantity: 500, unit: 'g' }, 69.9), false);
assert.equal(billa.clubPriceMatches(club, { quantity: 1, unit: 'ks' }, 54.9), false);
assert.equal(billa.clubUnitPrice('Šunka / 100 g = 10,98 Kč s Klubem'), null, 'needs the printed non-club price too');
console.log('OK: BILLA club prices verified by printed unit price');

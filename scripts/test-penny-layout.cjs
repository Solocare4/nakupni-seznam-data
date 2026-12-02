// PENNY layout pairing: synthetic vector layer with two tile types per page.
const assert = require('node:assert/strict');
const L = require('./penny-layout.cjs');

const text = (x, y, size, content, xs) => `<svg:text transform="matrix(${size} 0 0 ${size} ${x} ${y}) scale(1, -1)" xml:space="preserve"><svg:tspan y="0" x="${(xs ?? [...content].map((_, i) => i * 0.6)).join(' ')}" font-family="g_d0_f1" font-size="1px">${content}</svg:tspan></svg:text>`;
// Tile type A: title left, price 120 pt to the right, same band.
// Tile type B: title above, price 90 pt lower.
const tilesA = [['MÁSLO KARLOVA KORUNA', 34], ['MLÉKO ČERSTVÉ', 19], ['BANÁNY', 21]];
const tilesB = [['KÁVA TCHIBO', 199], ['ŠUNKA OD KOSTI', 16], ['RÝŽE PENNY', 24]];
let body = '';
tilesA.forEach(([title, price], i) => { body += text(20, 700 - i * 150, 5.4, title) + text(20, 693 - i * 150, 5.4, 'cena za 1 kg') + text(140, 705 - i * 150, 20, `${price}Ǻ`); });
tilesB.forEach(([title, price], i) => { body += text(260, 700 - i * 150, 5.4, title) + text(262, 610 - i * 150, 20, `${price}Ǻ`); });
// Two neighbouring titles merged into one run with a large horizontal jump.
body += text(20, 150, 5.4, 'SALÁTOVÁ OKURKAPÓREK', [...'SALÁTOVÁ OKURKA'].map((_, i) => i * 0.6).concat([...'PÓREK'].map((_, i) => 44.4 + i * 0.6)));
body += text(140, 155, 20, '14Ǻ') + text(380, 155, 20, '12Ǻ');
// Rotated badge text is ignored.
body += '<svg:text transform="matrix(0 8 -8 0 300 300) scale(1, -1)"><svg:tspan y="0" x="0" font-family="g" font-size="1px">Super Cena!</svg:tspan></svg:text>';
const svg = `<svg:svg width="476.22px" height="841.89px">${body}</svg:svg>`;

const layout = L.pageLayout(svg);
assert.equal(layout.prices.length, 8);
assert.ok(layout.prices.some(p => Math.abs(p.price - 199.9) < 1e-9));
const titles = layout.blocks.map(b => b.title);
assert.ok(titles.includes('MÁSLO KARLOVA KORUNA') && titles.includes('PÓREK') && titles.includes('SALÁTOVÁ OKURKA'));
assert.ok(!titles.some(t => /Super/i.test(t)));

// Calibration from proven offers recovers the rest; both tile types coexist.
const known = [{ name: 'MÁSLO KARLOVA KORUNA', price: 34.9 }, { name: 'MLÉKO ČERSTVÉ', price: 19.9 }, { name: 'KÁVA TCHIBO', price: 199.9 }, { name: 'ŠUNKA OD KOSTI', price: 16.9 }];
const result = L.calibratedPairs(layout, known);
assert.equal(result.trusted, true);
const priceOf = name => result.pairs.find(p => L.sameTitle(p.title, name))?.price;
assert.equal(priceOf('BANÁNY'), 21.9);
assert.equal(priceOf('RÝŽE PENNY'), 24.9);
assert.equal(priceOf('SALÁTOVÁ OKURKA'), 14.9);

// Too few anchors: nothing is trusted.
assert.equal(L.calibratedPairs(layout, known.slice(0, 2)).trusted, false);
// A price printed twice cannot anchor (it could belong to a neighbour).
const repeated = L.pageLayout(svg.replace('>19Ǻ<', '>34Ǻ<'));
assert.equal(L.calibratedPairs(repeated, [{ name: 'MÁSLO KARLOVA KORUNA', price: 34.9 }, ...known.slice(2)]).anchors, 2);
// Exact title match only.
assert.equal(L.sameTitle('RÝŽE PENNY', 'RÝŽE PENNY PARBOILED'), false);
assert.equal(L.sameTitle('KÁVA TCHIBO*', 'Káva Tchibo'), true);

// Packages: single pack, unit-price proof, derived 100 g, rejected variants.
assert.deepEqual(L.layoutPackage('NIVA 50 % tuku v s. 100 g', 'NIVA', 23.9), { packageText: '100 g', unitPriceText: '' });
assert.deepEqual(L.layoutPackage('BANÁNY cena za 1 kg', 'BANÁNY', 21.9), { packageText: '1 kg', unitPriceText: '' });
assert.equal(L.layoutPackage('ŠLEHAČKA 200 g 100 g 17,45 Kč', 'ŠLEHAČKA', 34.9).packageText, '200 g');
assert.equal(L.layoutPackage('ŠLEHAČKA 200 g 100 g 17,45 Kč', 'ŠLEHAČKA', 29.9), null);
assert.equal(L.layoutPackage('PANGASIUS FILET cena za 1 kg 229 Kč', 'PANGASIUS FILET', 22.9).packageText, '100 g');
assert.equal(L.layoutPackage('JOGURT 109/107 g 100 g 12,75/12,99 Kč', 'JOGURT', 13.9), null);
assert.equal(L.layoutPackage('ROMADUR 100 g 4 ks/balení 400 g 500 g', 'ROMADUR', 23.9), null);
assert.equal(L.layoutPackage('NESCAFÉ různé druhy 1 balení < 49,90 Kč', 'NESCAFÉ', 49.9).packageText, '1 ks');
assert.equal(L.layoutPackage('ČOKOLÁDA 100 g v nabídce také další druhy od 19,90 Kč', 'ČOKOLÁDA', 14.9), null);

// Importer integration: only unresolved blocks on a trusted single-validity page.
const page = {
  offers: known.map(k => ({ ...k, validFrom: '2026-12-02', validTo: '2026-12-08' })),
  rejected: [
    { name: 'BANÁNY', text: 'BANÁNY cena za 1 kg', reason: 'package-or-unit-price' },
    { name: 'RÝŽE PENNY', text: 'RÝŽE PENNY dlouhozrnná 1 kg', reason: 'package-or-unit-price' },
    { name: 'PÓREK', text: 'PÓREK cena za 1 ks', reason: 'purchase-condition' },
  ],
};
const added = L.layoutOffers(page, svg, item => item);
assert.deepEqual(added.map(o => [o.name, o.price, o.packageText]), [['BANÁNY', 21.9, '1 kg'], ['RÝŽE PENNY', 24.9, '1 kg']]);
assert.equal(page.rejected[2].resolvedBy, undefined, 'purchase conditions stay excluded');
const mixed = { ...page, offers: [...page.offers, { name: 'X', price: 1, validFrom: '2026-12-04', validTo: '2026-12-06' }] };
assert.equal(L.layoutOffers(mixed, svg, item => item).length, 0, 'pages with several validity periods are skipped');
console.log('OK: PENNY layout prices, page calibration, anchors, exact titles, packages and importer guard');

// Whole publication: a trusted page lends its offsets to pages without proven offers,
// and a proven offer that the layout prices differently is removed as contradicted.
{
  const pageSvg = tiles => `<svg:svg>${tiles.map(([title, price, kind, i]) => kind === 'A'
    ? text(20, 700 - i * 150, 5.4, title) + text(140, 705 - i * 150, 20, `${price}Ǻ`)
    : text(260, 700 - i * 150, 5.4, title) + text(262, 610 - i * 150, 20, `${price}Ǻ`)).join('')}</svg:svg>`;
  const proven = (name, price) => ({ name, price, validFrom: '2026-12-02', validTo: '2026-12-08', verification: 'unit-price-arithmetic' });
  const pages = [
    { pageNumber: 1, svg, validity: { validFrom: '2026-12-02', validTo: '2026-12-08' }, offers: known.map(k => proven(k.name, k.price)), rejected: [{ name: 'BANÁNY', text: 'BANÁNY cena za 1 kg', reason: 'package-or-unit-price' }], stats: {} },
    { pageNumber: 2, svg: pageSvg([['KACHNA', 79, 'A', 0], ['CIBULE', 12, 'A', 1], ['MRKEV', 9, 'A', 2], ['ZELÍ BÍLÉ', 14, 'B', 0], ['CELER', 19, 'B', 1]]), validity: { validFrom: '2026-12-02', validTo: '2026-12-08' }, offers: [proven('CIBULE', 89.9)],
      rejected: ['KACHNA', 'MRKEV', 'ZELÍ BÍLÉ', 'CELER'].map(name => ({ name, text: `${name} cena za 1 kg`, reason: 'package-or-unit-price' })), stats: {} },
  ];
  const result = L.layoutPublication(pages, item => item);
  const added = Object.fromEntries(result.added.map(o => [o.name, `${o.price}|${o.verification}`]));
  assert.equal(added['BANÁNY'], '21.9|layout-calibrated');
  assert.equal(added['KACHNA'], '79.9|layout-borrowed');
  assert.equal(added['CELER'], '19.9|layout-borrowed');
  assert.equal(result.removed.map(o => `${o.name} ${o.price}`).join(), 'CIBULE 89.9', 'arithmetic offer contradicted by the layout');
  assert.ok(pages[1].rejected.some(r => r.reason === 'layout-conflict'));
  // Without a trusted page nothing is borrowed.
  const lonely = [{ ...pages[1], offers: [], rejected: [{ name: 'KACHNA', text: 'KACHNA cena za 1 kg', reason: 'package-or-unit-price' }] }];
  assert.equal(L.layoutPublication(lonely, item => item).added.length, 0);
  console.log('OK: PENNY publication layout – borrowed offsets, validity without offers, contradicted arithmetic removed');
}

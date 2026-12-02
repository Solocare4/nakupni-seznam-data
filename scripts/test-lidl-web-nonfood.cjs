const assert = require('node:assert/strict');
const W = require('./lidl-web-nonfood.cjs');

const tile = (data) => `<div data-grid-data="${JSON.stringify(data).replace(/"/g, '&quot;')}" data-country="CZ"></div>`;
const at = day => Date.parse(`${day}T00:00:00+01:00`) / 1000;
const badge = (type, from, to) => ({ badges: [{ type }], validFrom: at(from), validUntil: at(to) + 86399 });
const html = [
  tile({ productId: 1, fullTitle: 'LIVARNO® Ložní povlečení z jemného flanelu, 200 x 220 cm', store: true, category: 'Kategorie/Bydlení', canonicalUrl: '/p/povleceni/p1', price: { price: 399.9, oldPrice: 549.9 }, stockAvailability: { badgeInfoV2: [badge('ALSO_IN_STORE_PAST_DATE_RANGE', '2026-11-30', '2026-12-06')] } }),
  tile({ productId: 2, fullTitle: 'ESMARA® Dámské úpletové šaty', store: true, category: 'Kategorie/Móda', canonicalUrl: '/p/saty/p2', price: { price: 299.9 }, stockAvailability: { badgeInfoV2: [badge('IN_STORE_PAST_DATE_RANGE', '2026-11-30', '2026-12-06')] } }),
  tile({ productId: 3, fullTitle: 'Vařená šunka', store: true, category: 'Food', canonicalUrl: '/p/sunka/p3', price: { price: 19.9 }, stockAvailability: { badgeInfoV2: [badge('IN_STORE_PAST_DATE_RANGE', '2026-11-30', '2026-12-02')] } }),
  tile({ productId: 4, fullTitle: 'SANITAS Vyhřívaná deka', store: false, category: 'Kategorie/Zdraví', canonicalUrl: '/p/deka/p4', price: { price: 999 } }),
  tile({ productId: 5, fullTitle: 'PARKSIDE Vrtačka', store: true, category: 'Kategorie/Dílna', canonicalUrl: '/p/vrtacka/p5', price: { price: 599 }, stockAvailability: { badgeInfoV2: [badge('AVAILABLE_ONLINE', '2026-11-30', '2026-12-06')] } }),
  tile({ productId: 6, fullTitle: 'TRONIC® Meteostanice', store: true, category: 'Kategorie/Multimédia', canonicalUrl: '/p/meteo/p6', lidlPlus: [{ price: 249.9 }], price: { price: 299.9 }, stockAvailability: { badgeInfoV2: [badge('IN_STORE_PAST_DATE_RANGE', '2026-11-30', '2026-12-06')] } }),
].join('');

const tiles = W.parseTiles(html);
assert.deepEqual(tiles.map(t => t.id), ['1', '2'], 'food, online-only, no in-store date and Lidl Plus tiles are skipped');
assert.equal(tiles[0].title, 'LIVARNO Ložní povlečení z jemného flanelu, 200 x 220 cm');
assert.equal(tiles[0].regularPrice, 549.9);
assert.equal(JSON.stringify(tiles[0].ranges), JSON.stringify([{ validFrom: '2026-11-30', validTo: '2026-12-06' }]));

const pages = [
  { number: 3, text: 'Od pondělí 30. 11. LIVARNO Flanelové ložní povlečení souprava 399,90 Kč 399.90' },
  { number: 8, text: 'ESMARA Úpletové šaty materiál: viskóza 299.90 -50 Kč 349.90' },
  { number: 9, text: 'ESMARA Dámské úpletové šaty 299.90' },
];
assert.equal(W.leafletPage(tiles[0], pages), 3, 'word stems match "Flanelové" and "flanelu"');
assert.equal(W.leafletPage(tiles[1], pages), 9, 'both "dámské" and "úpletové" must appear');
assert.equal(W.leafletPage({ ...tiles[1], price: 199.9 }, pages), null, 'price must be on the page');

const leaflet = { validFrom: '2026-11-30', validTo: '2026-12-06', pdfUrl: 'https://assets.leaflets.schwarz/leaflets/pdfs/x/Spotrebni.pdf', pages };
const result = W.webOffers(tiles, leaflet);
assert.equal(result.offers.length, 2);
const [offer] = result.offers;
assert.equal(offer.flyerUrl, `${leaflet.pdfUrl}#page=3`);
assert.equal(offer.sourceUrl, 'https://www.lidl.cz/p/povleceni/p1');
assert.equal(offer.quantity, 1);
assert.equal(offer.unit, 'ks');
assert.equal(offer.verification, 'lidl-web');
assert.ok(offer.id.startsWith('lidl-web-') && offer.productKey.startsWith('lidl-web-'));
// Outside the leaflet period: not published.
assert.equal(W.webOffers(tiles, { ...leaflet, validFrom: '2026-12-07', validTo: '2026-12-13' }).offers.length, 0);
console.log('OK: Lidl non-food web tiles, in-store dates, leaflet verification and offer shape');

// Leaflet wording differs from the web title: a distinctive word next to the price identifies it.
{
  const tile = { title: 'LIVARNO Prošívaná přikrývka, 140 x 200 cm', price: 299.9 };
  const pages = [
    { number: 3, text: 'Přikrývka 499.90', items: [{ str: 'Přikrývka', x: 10, y: 10 }, { str: '499.90', x: 50, y: 20 }, { str: '299.90', x: 900, y: 900 }] },
    { number: 5, text: 'LIVARNO Celoroční přikrývka 299.90', items: [{ str: 'LIVARNO Celoroční přikrývka', x: 100, y: 400 }, { str: '299.90', x: 180, y: 320 }] },
  ];
  assert.equal(W.leafletPage(tile, pages), null, 'one shared word is not enough without positions');
  assert.equal(W.nearbyPage(tile, pages), 5);
  assert.equal(W.nearbyPage(tile, [{ ...pages[1], items: [{ str: 'Celoroční přikrývka', x: 0, y: 0 }, { str: '299.90', x: 400, y: 400 }] }]), null, 'too far apart');
  assert.equal(W.nearbyPage({ title: 'ESMARA Dámský kardigan', price: 279.9 }, [{ number: 1, items: [{ str: 'Dámský svetr', x: 0, y: 0 }, { str: '279.90', x: 10, y: 10 }] }]), null, 'generic words do not identify a product');
  const twin = { id: '9', title: 'LIVARNO Povlečení', price: 199.9, ranges: [{ validFrom: '2026-11-30', validTo: '2026-12-06' }], url: 'https://www.lidl.cz/p/x/p9' };
  const result = W.webOffers([twin, { ...twin, id: '10' }], { validFrom: '2026-11-30', validTo: '2026-12-06', pdfUrl: 'https://assets.leaflets.schwarz/x.pdf', pages: [{ number: 2, text: 'LIVARNO povlečení 199.90', items: [{ str: 'povlečení', x: 0, y: 0 }, { str: '199.90', x: 5, y: 5 }] }] });
  assert.equal(result.offers.length, 1, 'colour variants with the same title and price are one offer');
  console.log('OK: Lidl leaflet proximity matching, generic words, distance limit and variant de-duplication');
}

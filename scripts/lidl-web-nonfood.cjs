// Lidl non-food offers from lidl.cz product tiles, verified against the
// national "Spotřební zboží" leaflet.
//
// The PDF layout parser misreads non-food brochures (titles split into
// material/size fragments, "300 l" for a fan). lidl.cz lists the same
// in-store offers as structured tiles (data-grid-data: exact title, price,
// previous price, in-store date range). A tile is published only when the
// leaflet page text contains its price and words of its title, which also
// ties it to the national leaflet for branch coverage.

const crypto = require('node:crypto');

const LIDL = 'https://www.lidl.cz';
const START_PAGES = [`${LIDL}/`, `${LIDL}/c/akcni-letak/s10008644`, `${LIDL}/c/hity-tydne/a10004407`];
const FOOD = /^(?:food|f\+v)$/i;

const decode = value => String(value)
  .replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const plain = value => String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = value => plain(value).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(word => word.length >= 5 && !/^(livarno|esmara|parkside|silvercrest|crivit|lupilu|pepperts|tronic|ernesto|meradiso|mexx)$/.test(word));
const stem = word => word.slice(0, 5);
const pragueDay = epochSeconds => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(epochSeconds * 1000));

/** In-store, priced non-food tiles of one lidl.cz page. */
function parseTiles(html) {
  const tiles = [];
  for (const match of String(html).matchAll(/data-grid-data="([\s\S]*?)"\s+data-country=/gi)) {
    let data;
    try { data = JSON.parse(decode(match[1])); } catch { continue; }
    const price = data?.price?.price;
    if (data?.store !== true || FOOD.test(String(data.category ?? '')) || typeof price !== 'number' || !(price > 0)) continue;
    // Member-only prices are left to the Lidl Plus handling of the leaflet import.
    if (data.lidlPlus) continue;
    const ranges = (data.stockAvailability?.badgeInfoV2 ?? [])
      .filter(entry => Number.isFinite(entry?.validFrom) && Number.isFinite(entry?.validUntil) && (entry.badges ?? []).some(badge => /(?:^|_)IN_STORE_/.test(String(badge?.type))))
      .map(entry => ({ validFrom: pragueDay(entry.validFrom), validTo: pragueDay(entry.validUntil) }));
    const title = String(data.fullTitle ?? '').replace(/[®™]/g, '').replace(/\s+/g, ' ').trim();
    if (!title || !ranges.length || typeof data.canonicalUrl !== 'string' || !data.canonicalUrl.startsWith('/p/')) continue;
    const oldPrice = data.price?.oldPrice;
    const image = JSON.stringify(data).match(/https:\/\/imgproxy-retcat\.assets\.schwarz\/[^"\\\s]+/)?.[0];
    tiles.push({ id: String(data.productId ?? data.itemId ?? data.canonicalUrl), title, price: Math.round(price * 100) / 100, regularPrice: typeof oldPrice === 'number' && oldPrice > price ? Math.round(oldPrice * 100) / 100 : undefined, ranges, url: LIDL + data.canonicalUrl, imageUrl: image });
  }
  return tiles;
}

/** Bounded crawl of lidl.cz offer pages (/c/…/aNNN). */
async function crawlTiles(fetchText, { maxPages = 60 } = {}) {
  const queue = [...START_PAGES], seen = new Set(), tiles = new Map();
  while (queue.length && seen.size < maxPages) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    let html;
    try { html = await fetchText(url); } catch { continue; }
    for (const tile of parseTiles(html)) if (!tiles.has(tile.id)) tiles.set(tile.id, tile);
    for (const match of html.matchAll(/href=["']((?:https:\/\/www\.lidl\.cz)?\/c\/[^"'#?]+\/a\d+)["']/gi)) {
      const next = new URL(decode(match[1]), LIDL).href;
      if (!seen.has(next) && !queue.includes(next)) queue.push(next);
    }
  }
  return { pages: seen.size, tiles: [...tiles.values()] };
}

/**
 * Leaflet page holding the tile: its price (as printed, "399.90" or "399,90")
 * and at least two title word stems (one for short titles) on the same page.
 */
function leafletPage(tile, pages) {
  const price = tile.price.toFixed(2);
  const stems = [...new Set(words(tile.title).map(stem))];
  const needed = Math.min(2, stems.length);
  if (!needed) return null;
  const hits = pages.filter(page => {
    const text = plain(page.text);
    if (!text.includes(price) && !text.includes(price.replace('.', ','))) return false;
    const pageStems = new Set(words(page.text).map(stem));
    return stems.filter(s => pageStems.has(s)).length >= needed;
  });
  return hits.length === 1 ? hits[0].number : null;
}

// Words describing who or how rather than what; they cannot identify a product.
const GENERIC = new Set(['damsk', 'pansk', 'detsk', 'divci', 'chlap', 'unise', 'mater', 'velik', 'barev', 'ruzne', 'sezon', 'jemne', 'jemny', 'podil', 'stylo', 'moder']);
const NEAR = 160; // points; a leaflet tile's title and price sit within this distance

/**
 * Leaflets often name a product differently than lidl.cz ("Celoroční
 * přikrývka" vs "Prošívaná přikrývka"), and common prices appear on many
 * pages. With text positions, a distinctive title word printed next to the
 * exact price identifies the tile. Returns the page number or null.
 */
function nearbyPage(tile, pages) {
  const price = tile.price.toFixed(2);
  const stems = [...new Set(words(tile.title).map(stem))].filter(s => !GENERIC.has(s));
  let best = null;
  for (const page of pages) {
    if (!Array.isArray(page.items)) continue;
    const priceItems = page.items.filter(item => { const s = plain(item.str).replace(/\s/g, ''); return s === price || s === price.replace('.', ','); });
    if (!priceItems.length) continue;
    for (const item of page.items) {
      if (!words(item.str).some(word => stems.includes(stem(word)))) continue;
      for (const at of priceItems) {
        const distance = Math.hypot(at.x - item.x, at.y - item.y);
        if (distance <= NEAR && (!best || distance < best.distance)) best = { page: page.number, distance };
      }
    }
  }
  return best ? best.page : null;
}

/** Offers for tiles valid within the national non-food leaflet's period. */
function webOffers(tiles, leaflet) {
  const offers = [], rejected = [], seen = new Set();
  for (const tile of tiles) {
    // lidl.cz lists colour variants as separate tiles with the same title and price.
    const variant = `${plain(tile.title)}|${tile.price}`;
    if (seen.has(variant)) continue;
    seen.add(variant);
    const range = tile.ranges.find(r => r.validFrom >= leaflet.validFrom && r.validTo <= leaflet.validTo);
    if (!range) continue;
    const page = leafletPage(tile, leaflet.pages) ?? nearbyPage(tile, leaflet.pages);
    if (!page) { rejected.push({ title: tile.title, price: tile.price, reason: 'not-in-leaflet' }); continue; }
    const key = crypto.createHash('sha1').update(`${tile.id}|${tile.title}`).digest('hex').slice(0, 14);
    offers.push({
      id: `lidl-web-${key}-${range.validFrom}`,
      productKey: `lidl-web-${key}`,
      retailer: 'Lidl',
      productName: tile.title,
      category: 'home',
      subcategory: '',
      price: tile.price,
      ...(tile.regularPrice ? { regularPrice: tile.regularPrice } : {}),
      quantity: 1,
      unit: 'ks',
      validFrom: range.validFrom,
      validTo: range.validTo,
      source: 'lidl',
      sourceUrl: tile.url,
      flyerUrl: `${leaflet.pdfUrl}#page=${page}`,
      flyerPage: page,
      storeName: 'Lidl · spotřební zboží',
      description: `Cena z lidl.cz, ověřená v letáku Spotřební zboží (strana ${page}).`,
      ...(tile.imageUrl ? { imageUrl: tile.imageUrl } : {}),
      verification: 'lidl-web',
    });
  }
  return { offers, rejected };
}

module.exports = { parseTiles, crawlTiles, leafletPage, nearbyPage, webOffers, words };

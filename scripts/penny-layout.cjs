// PENNY leaflet layout from the FlippingBook vector layer
// (files/assets/common/page-vectorlayers/NNNN.svg).
//
// The HTML text of a page has no positions, so the main importer can only pair
// a price with a product through unit-price arithmetic. Products sold "per kg",
// "per piece" or without a printed unit price stay unresolved. The vector layer
// has every glyph with coordinates: product titles (bold capitals, 1–3 lines)
// and big prices ("109Ǻ" = 109,90 Kč) sit in the same tile, the price to the
// right of the title. This module extracts both and pairs them only when the
// pairing is mutually unambiguous.

const decode = value => String(value)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));

const normal = value => String(value).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

/** Text runs with page coordinates (y grows upwards, as in the source). */
function textRuns(svg) {
  const runs = [];
  const texts = /<svg:text transform="matrix\(([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)\)[^>]*>([\s\S]*?)<\/svg:text>/g;
  for (const [, a, b, c, d, e, f, body] of svg.matchAll(texts)) {
    // Rotated badges ("Super Cena!", "nabídka") are decoration, never titles or prices.
    if (Math.abs(Number(b)) > 1e-6 || Math.abs(Number(c)) > 1e-6) continue;
    const scale = Number(a);
    if (!(scale > 0) || Number(d) <= 0) continue;
    for (const [, dy, xList, font, raw] of body.matchAll(/<svg:tspan y="([-\d.e]+)" x="([-\d.e ]+)"[^>]*font-family="([^"]+)"[^>]*>([^<]*)<\/svg:tspan>/g)) {
      const text = decode(raw);
      const xs = xList.trim().split(/\s+/).map(Number);
      if (!text.trim() || xs.length !== [...text].length || xs.some(x => !Number.isFinite(x))) continue;
      const chars = [...text];
      let start = 0;
      for (let i = 1; i <= chars.length; i++) {
        // Glyph advances are below ~1 em; a larger jump starts text of another tile.
        if (i < chars.length && xs[i] - xs[i - 1] <= 1.5) continue;
        const part = chars.slice(start, i);
        if (part.join('').trim()) runs.push({ text: part, xs: xs.slice(start, i).map(x => Number(e) + scale * x), y: Number(f) - Number(d) * Number(dy), size: scale, font });
        start = i;
      }
    }
  }
  return runs;
}

/** Big prices: an integer followed by the ",90"-style ligature glyph Ǻ. */
function prices(runs, minimumSize = 15) {
  const result = [];
  for (const run of runs) {
    if (run.size < minimumSize) continue;
    const chars = run.text;
    for (let i = 0; i < chars.length; i++) {
      if (!/\d/.test(chars[i]) || (i > 0 && /\d/.test(chars[i - 1]))) continue;
      let j = i;
      while (j < chars.length && /\d/.test(chars[j])) j++;
      if (chars[j] !== 'Ǻ' || j - i > 4) continue;
      result.push({ price: Number(chars.slice(i, j).join('')) + 0.9, x: run.xs[i], right: run.xs[j] + run.size * 0.5, y: run.y, size: run.size });
    }
  }
  return result;
}

/** Title lines: bold capitals at body size, grouped into blocks per tile. */
function titleBlocks(runs) {
  const lines = runs
    .filter(run => run.size >= 4.5 && run.size <= 9)
    .map(run => ({ text: run.text.join('').trim(), x: run.xs[0], y: run.y, size: run.size, end: run.xs[run.xs.length - 1] + run.size * 0.6 }))
    .filter(line => line.text);
  const isTitle = text => {
    const letters = text.replace(/[^\p{L}]/gu, '');
    return letters.length >= 2 && letters === letters.toUpperCase() && !/^(?:CENA ZA|ILUSTRA|PLATNOST|NAB[ÍI]DKA)/i.test(text);
  };
  const used = new Set();
  const blocks = [];
  const sorted = [...lines].sort((a, b) => b.y - a.y);
  for (const start of sorted) {
    if (used.has(start) || !isTitle(start.text)) continue;
    const block = [start];
    used.add(start);
    // Following lines of the same tile: same left edge, one line height lower.
    let last = start;
    for (;;) {
      const next = sorted.find(line => !used.has(line) && Math.abs(line.x - last.x) < 1.5 && last.y - line.y > 3 && last.y - line.y < last.size * 1.6);
      if (!next) break;
      used.add(next);
      block.push(next);
      last = next;
    }
    const title = block.filter(line => isTitle(line.text));
    // A block must open with its title lines; description lines follow.
    const titleCount = block.findIndex(line => !isTitle(line.text));
    const titleLines = titleCount < 0 ? title : block.slice(0, titleCount);
    blocks.push({
      title: titleLines.map(line => line.text).join(' ').replace(/\s+/g, ' ').trim(),
      details: block.slice(titleLines.length).map(line => line.text).join(' | '),
      x: start.x,
      top: start.y,
      bottom: last.y,
      right: Math.max(...block.map(line => line.end)),
    });
  }
  return blocks;
}

/**
 * Pair titles with prices. A price belongs to the title whose tile it shares:
 * to the right of the title's left edge, within the title block's vertical band.
 * Only mutual best matches are kept; anything contested stays unresolved.
 */
function pairTitlesWithPrices(blocks, priceList) {
  const cost = (block, price) => {
    const dx = price.x - block.x;
    const below = block.bottom - price.y, above = price.y - block.top;
    if (dx < 20 || dx > 260 || below > 30 || above > 40) return Infinity;
    return dx + 3 * Math.max(0, below, above);
  };
  const bestPrice = blocks.map(block => {
    const ranked = priceList.map((price, index) => ({ index, value: cost(block, price) })).filter(c => Number.isFinite(c.value)).sort((a, b) => a.value - b.value);
    return ranked.length ? ranked : [];
  });
  const pairs = [];
  blocks.forEach((block, blockIndex) => {
    const ranked = bestPrice[blockIndex];
    if (!ranked.length) return;
    // Clear winner: the runner-up price must be markedly further away.
    if (ranked[1] && ranked[1].value - ranked[0].value < 25) return;
    const priceIndex = ranked[0].index;
    const rivals = blocks.map((other, otherIndex) => otherIndex !== blockIndex ? cost(other, priceList[priceIndex]) : Infinity);
    if (rivals.some(value => value <= ranked[0].value + 25)) return;
    pairs.push({ ...block, price: priceList[priceIndex].price, priceX: priceList[priceIndex].x, priceY: priceList[priceIndex].y });
  });
  return pairs;
}

function pageLayout(svg) {
  const runs = textRuns(svg);
  const priceList = prices(runs);
  const blocks = titleBlocks(runs);
  return { prices: priceList, blocks, pairs: pairTitlesWithPrices(blocks, priceList) };
}

module.exports = { decode, normal, textRuns, prices, titleBlocks, pairTitlesWithPrices, pageLayout };

// Exact match only: "RÝŽE PENNY" must not claim "RÝŽE PENNY PARBOILED".
const sameTitle = (a, b) => { const x = normal(a), y = normal(b); return Boolean(x) && x === y; };

/**
 * Page-calibrated pairing. `known` are products whose price the importer
 * already proved by unit-price arithmetic. Their title→price offsets describe
 * this page's tile layout; an unresolved title gets the price found at the
 * offset of its nearest anchor. A page is trusted only when every anchor is
 * recovered from the others (leave-one-out) and at least three anchors exist.
 */
function calibratedPairs(layout, known, { minimumAnchors = 3, radius = Number(process.env.PL_RADIUS || 18), support = Number(process.env.PL_SUPPORT || 1) } = {}) {
  const { blocks, prices: priceList } = layout;
  const anchors = [];
  for (const item of known) {
    const matches = blocks.filter(block => sameTitle(block.title, item.name));
    if (matches.length !== 1) continue;
    const block = matches[0];
    // Only a price printed once on the page identifies its tile; a repeated
    // value could belong to a neighbour and would teach a wrong offset.
    const candidates = priceList.filter(price => Math.abs(price.price - item.price) < 0.005);
    if (candidates.length !== 1) continue;
    const nearest = candidates[0];
    if (anchors.some(anchor => anchor.block === block || anchor.price === nearest)) continue;
    anchors.push({ block, price: nearest, dx: nearest.x - block.x, dy: nearest.y - block.top });
  }
  // A page can mix tile types (title left of / above the price), so every
  // anchor offset is tried; the prediction must hit exactly one free price.
  const predict = (block, pool, claimed) => {
    const hits = new Set();
    const others = pool.filter(anchor => anchor.block !== block);
    for (const anchor of others) {
      // An offset counts only when enough anchors share it (one-off layouts are not trusted).
      if (others.filter(other => Math.hypot(other.dx - anchor.dx, other.dy - anchor.dy) <= radius).length < support) continue;
      const x = block.x + anchor.dx, y = block.top + anchor.dy;
      for (const price of priceList) if (!claimed.has(price) && Math.hypot(price.x - x, price.y - y) <= radius) hits.add(price);
    }
    if (hits.size !== 1) return null;
    // Reverse check: no other title on the page may fit this price better.
    const price = [...hits][0];
    const fit = candidate => Math.min(...others.map(anchor => Math.hypot(candidate.x + anchor.dx - price.x, candidate.top + anchor.dy - price.y)));
    const own = fit(block);
    if (blocks.some(other => other !== block && fit(other) < own)) return null;
    return price;
  };
  const report = { anchors: anchors.length, trusted: false, pairs: [] };
  if (anchors.length < minimumAnchors) return report;
  // Leave-one-out: a wrong prediction for any anchor rejects the page; an
  // abstention (no unique price) is safe but at least two must be recovered.
  let recovered = 0;
  for (const anchor of anchors) {
    const others = anchors.filter(other => other !== anchor);
    const claimed = new Set(others.map(other => other.price));
    const predicted = predict(anchor.block, others, claimed);
    if (predicted && predicted !== anchor.price) return report;
    if (predicted) recovered++;
  }
  report.recovered = recovered;
  if (recovered < 2) return report;
  report.trusted = true;
  report.offsets = anchors.map(anchor => ({ dx: anchor.dx, dy: anchor.dy }));
  const claimed = new Set(anchors.map(anchor => anchor.price));
  const anchored = new Set(anchors.map(anchor => anchor.block));
  const predicted = [];
  for (const block of blocks) {
    if (anchored.has(block) || blocks.some(other => other !== block && sameTitle(other.title, block.title))) continue;
    const price = predict(block, anchors, claimed);
    if (price) predicted.push({ block, price });
  }
  // A price predicted for two titles is ambiguous for both.
  for (const item of predicted) {
    if (predicted.filter(other => other.price === item.price).length > 1) continue;
    report.pairs.push({ ...item.block, price: item.price.price });
  }
  return report;
}

module.exports.sameTitle = sameTitle;
module.exports.calibratedPairs = calibratedPairs;

const amount = value => Number(String(value).replace(',', '.'));
const toBase = (quantity, unit) => unit === 'kg' ? [quantity * 1000, 'g'] : unit === 'l' ? [quantity * 1000, 'ml'] : [quantity, unit];
const fromBase = (quantity, unit) => unit === 'g' && quantity >= 1000 ? [quantity / 1000, 'kg'] : unit === 'ml' && quantity >= 1000 ? [quantity / 1000, 'l'] : [quantity, unit];
const label = (quantity, unit) => `${String(Math.round(quantity * 1000) / 1000).replace('.', ',')} ${unit}`;

/**
 * Package for a layout-priced product from its printed block text. Accepts a
 * single unambiguous pack ("100 g", "1 kg", "cena za 1 kg", "1 balení"), or a
 * pack proven by the printed unit price. Ranges, variants ("109/107 g",
 * "50–57 g") and text spilling over from neighbouring tiles are rejected.
 */
function layoutPackage(blockText, name, price) {
  let rest = String(blockText ?? '');
  const at = rest.indexOf(name);
  if (at >= 0) rest = rest.slice(at + name.length);
  rest = rest.replace(/<\s*\d[\d\s]*(?:,\d{1,2})?\s*Kč/g, ' ').replace(/\*/g, ' ');
  if (/\d\s*[/–-]\s*\d|;|\bod\s+\d|v nabídce|ilustrační|platná|běžně|\+/i.test(rest)) return null;
  const unitPattern = /(?:cena za\s*)?(\d+(?:,\d+)?)\s*(g|kg|ml|l|ks)\s+(\d+(?:,\d{1,2})?)\s*Kč/gi;
  const units = [...rest.matchAll(unitPattern)];
  const packs = [...rest.replace(unitPattern, ' ').matchAll(/(?:cena za\s*)?(\d+(?:,\d+)?)\s*(g|kg|ml|l|ks|balení)(?![\p{L}])/giu)]
    .map(match => match[2].toLowerCase() === 'balení' ? (amount(match[1]) === 1 ? [1, 'ks'] : null) : [amount(match[1]), match[2].toLowerCase()]);
  if (packs.some(pack => !pack) || units.length > 1) return null;
  const distinct = [...new Map(packs.map(pack => [toBase(...pack).join(' '), pack])).values()];
  if (distinct.length > 1) return null;
  if (units.length === 1) {
    const [unitQuantity, unitBase] = toBase(amount(units[0][1]), units[0][2].toLowerCase());
    const unitPrice = amount(units[0][3]);
    if (!(unitQuantity > 0) || !(unitPrice > 0)) return null;
    const unitText = `${units[0][1]} ${units[0][2]} ${units[0][3]} Kč`;
    if (distinct.length === 1) {
      const [quantity, base] = toBase(...distinct[0]);
      if (base !== unitBase || Math.abs(quantity / unitQuantity * unitPrice - price) > Math.max(0.05, price * 0.01)) return null;
      return { packageText: label(...distinct[0]), unitPriceText: unitText };
    }
    // "cena za 1 kg 229 Kč" next to a 22,90 Kč tile price: the tile is 100 g.
    const derived = price / unitPrice * unitQuantity;
    const rounded = unitBase === 'ks' ? Math.round(derived) : Math.round(derived);
    if (!(rounded > 0) || Math.abs(rounded - derived) > Math.max(0.5, derived * 0.01)) return null;
    return { packageText: label(...fromBase(rounded, unitBase)), unitPriceText: unitText };
  }
  if (distinct.length !== 1) return null;
  return { packageText: label(...distinct[0]), unitPriceText: '' };
}

/**
 * Adds layout-priced offers for blocks the importer left unresolved on one
 * page. `page` is the importer's page result; `svg` that page's vector layer.
 */
function layoutOffers(page, svg, makeOffer) {
  const added = [];
  if (!page.offers.length) return added;
  const validity = new Set(page.offers.map(offer => `${offer.validFrom}|${offer.validTo}`));
  if (validity.size !== 1) return added;
  const layout = pageLayout(svg);
  const calibrated = calibratedPairs(layout, page.offers.map(offer => ({ name: offer.name, price: offer.price })));
  if (!calibrated.trusted) return added;
  for (const rejected of page.rejected ?? []) {
    if (!['package-or-unit-price', 'unmatched-price'].includes(rejected.reason)) continue;
    if (page.offers.some(offer => sameTitle(offer.name, rejected.name)) || added.some(offer => sameTitle(offer.name, rejected.name))) continue;
    const pairs = calibrated.pairs.filter(pair => sameTitle(pair.title, rejected.name));
    if (pairs.length !== 1) continue;
    const pack = layoutPackage(rejected.text, rejected.name, pairs[0].price);
    if (!pack) continue;
    const [validFrom, validTo] = [...validity][0].split('|');
    added.push(makeOffer({ name: rejected.name, price: pairs[0].price, ...pack, validFrom, validTo }));
    rejected.resolvedBy = 'layout-calibrated';
  }
  return added;
}

module.exports.layoutPackage = layoutPackage;
module.exports.layoutOffers = layoutOffers;

/**
 * Pages without proven offers (fresh meat, fruit, non-food) cannot calibrate
 * themselves. Tile layouts repeat across a leaflet, so offsets learned on its
 * trusted pages are borrowed. Stricter than calibratedPairs: every accepted
 * price must be the only free price hit by the title, owned by no better
 * fitting title, used once, and the page must pair most of its titles
 * consistently; otherwise nothing is returned.
 */
function borrowedPairs(layout, offsets, { radius = 14, minimumPairs = 3, minimumShare = 0.6 } = {}) {
  const { blocks, prices: priceList } = layout;
  if (!offsets.length || !blocks.length) return [];
  const fit = (block, price) => Math.min(...offsets.map(o => Math.hypot(block.x + o.dx - price.x, block.top + o.dy - price.y)));
  const chosen = new Map();
  for (const block of blocks) {
    if (blocks.some(other => other !== block && sameTitle(other.title, block.title))) continue;
    const hits = priceList.filter(price => fit(block, price) <= radius);
    if (hits.length !== 1) continue;
    const price = hits[0];
    if (blocks.some(other => other !== block && fit(other, price) < fit(block, price))) continue;
    chosen.set(block, price);
  }
  const uses = new Map();
  for (const price of chosen.values()) uses.set(price, (uses.get(price) ?? 0) + 1);
  const pairs = [...chosen].filter(([, price]) => uses.get(price) === 1).map(([block, price]) => ({ ...block, price: price.price }));
  const titled = blocks.filter(block => !blocks.some(other => other !== block && sameTitle(other.title, block.title))).length;
  return pairs.length >= minimumPairs && pairs.length / titled >= minimumShare ? pairs : [];
}

module.exports.borrowedPairs = borrowedPairs;

const UNRESOLVED = ['package-or-unit-price', 'unmatched-price'];

/**
 * Layout pass over one whole publication. `pages` are importer page results
 * ({ pageNumber, offers, rejected, validity, stats }) with their vector layer
 * `svg`. Pass 1 calibrates every page on its proven offers and collects the
 * offsets of trusted pages; pass 2 prices unresolved blocks — on trusted
 * pages with their own calibration, elsewhere with the borrowed offsets.
 * A proven offer the layout prices differently on a borrowed page is
 * removed as contradicted (unit-price arithmetic can pair a pack with a
 * neighbour's unit price).
 */
function layoutPublication(pages, makeOffer) {
  for (const page of pages) {
    page.layout = page.svg ? pageLayout(page.svg) : null;
    const known = page.offers.filter(offer => offer.verification !== 'layout-calibrated' && offer.verification !== 'layout-borrowed');
    page.calibrated = page.layout && known.length ? calibratedPairs(page.layout, known.map(offer => ({ name: offer.name, price: offer.price }))) : { trusted: false };
  }
  const offsets = pages.filter(page => page.calibrated.trusted).flatMap(page => page.calibrated.offsets);
  const added = [], removed = [];
  for (const page of pages) {
    if (!page.layout) continue;
    const validities = new Set(page.offers.map(offer => `${offer.validFrom}|${offer.validTo}`));
    const validity = validities.size === 1 ? [...validities][0].split('|') : validities.size === 0 && page.validity ? [page.validity.validFrom, page.validity.validTo] : null;
    if (!validity) continue;
    const mode = page.calibrated.trusted ? 'layout-calibrated' : 'layout-borrowed';
    const pairs = page.calibrated.trusted ? page.calibrated.pairs : borrowedPairs(page.layout, offsets);
    if (!pairs.length) continue;
    if (mode === 'layout-borrowed') {
      for (const offer of [...page.offers]) {
        const pair = pairs.filter(item => sameTitle(item.title, offer.name));
        if (pair.length !== 1 || Math.abs(pair[0].price - offer.price) < 0.005) continue;
        page.offers.splice(page.offers.indexOf(offer), 1);
        page.rejected = [...(page.rejected ?? []), { name: offer.name, reason: 'layout-conflict', text: `arithmetic ${offer.price}, layout ${pair[0].price}` }];
        removed.push(offer);
      }
    }
    for (const rejected of page.rejected ?? []) {
      if (!UNRESOLVED.includes(rejected.reason) || rejected.resolvedBy) continue;
      if (page.offers.some(offer => sameTitle(offer.name, rejected.name))) continue;
      const matches = pairs.filter(pair => sameTitle(pair.title, rejected.name));
      if (matches.length !== 1) continue;
      const pack = layoutPackage(rejected.text, rejected.name, matches[0].price);
      if (!pack) continue;
      const offer = makeOffer({ name: rejected.name, price: matches[0].price, ...pack, validFrom: validity[0], validTo: validity[1], page: page.pageNumber, verification: mode });
      page.offers.push(offer);
      added.push(offer);
      rejected.resolvedBy = mode;
    }
  }
  return { added, removed, trustedPages: pages.filter(page => page.calibrated.trusted).length, borrowedPages: pages.filter(page => !page.calibrated.trusted && page.offers.some(offer => offer.verification === 'layout-borrowed')).length };
}

module.exports.layoutPublication = layoutPublication;

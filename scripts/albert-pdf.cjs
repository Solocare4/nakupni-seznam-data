const pdfjs = require('./pdf-reader.cjs');
const {extractPage} = require('./albert-layout.cjs');
const {restoreAlbertCatalog} = require('./runtime/services/offers/albert/parse.js');
const {categoryFor} = require('./runtime/services/offers/penny/parse.js');
const {catalogDay} = require('./runtime/services/offers/catalogPolicy.js');
const {albertPublications,fetchAlbertOverview} = require('./albert-publications.cjs');
async function read(url, kind='json') {
  let failure;
  for(let n=0;n<3;n++) {try {const r=await fetch(url,{signal:AbortSignal.timeout(90000),headers:{'User-Agent':'NakupniSeznamCatalog/1.0'}});if(!r.ok)throw Error(`HTTP ${r.status}`);return await r[kind]();}catch(e){failure=e;}}
  throw failure;
}
const regular = publication => /^\d{1,2}(?:sm|hm)_akcni_letak$/.test(publication);
const regional = publication => /^\d{1,2}(?:sm|hm)_akcni_letak_/.test(publication);
const offerKey = o => [o.productName.toLocaleLowerCase('cs-CZ'),o.price,o.quantity,o.unit,o.validFrom,o.validTo].join('|');
async function fetchPublication({publication,...dates}, fetchedAt) {
  const base={version:1,source:'albert',fetchedAt,scope:'CZ-ALL',publication,skipped:0,pipelineVersion:2};
  const metadata=await read(`https://api.publitas.com/v1/groups/albert/publications/${publication}.json`);
  const url=new URL(metadata.config.downloadPdfUrl,'https://view.publitas.com').href;
  if(!url.startsWith('https://view.publitas.com/'))throw Error('Unexpected PDF host');
  const pdf=await pdfjs.getDocument({ isEvalSupported: false,data:new Uint8Array(await read(url,'arrayBuffer')),disableFontFace:true}).promise;
  const offers=[];
  try {for(let i=1;i<=pdf.numPages;i++) {
    const page=await pdf.getPage(i),viewport=page.getViewport({scale:1}),content=await page.getTextContent();
    const items=content.items.filter(t=>t.str?.trim()).map(t=>({t:t.str,x:t.transform[4],y:viewport.height-t.transform[5],w:t.width,h:t.height,f:t.fontName}));
    offers.push(...extractPage({items,height:viewport.height,number:i},dates,publication).map(o=>({...o,category:categoryFor(o.productName),flyerUrl:`${url}#page=${i}`,flyerPage:i})));
  }}finally{await pdf.destroy();}
  console.log(`Albert ${publication}: ${offers.length} PDF offers`);
  return {...base,offers};
}
exports.fetchAlbertPdfCatalog = async () => {
  const today = catalogDay();
  const publications = albertPublications(await fetchAlbertOverview()).filter(p => p.validTo >= today);
  const fetchedAt = new Date().toISOString();
  // Large PDFs: parse a few at a time instead of all publications at once.
  const results = [];
  for (let i = 0; i < publications.length; i += 3)
    results.push(...await Promise.allSettled(publications.slice(i, i + 3).map(p => fetchPublication(p, fetchedAt))));
  results.forEach((r, i) => { if (r.status === 'rejected') console.warn(`Albert ${publications[i].publication}: ${r.reason?.message}`); });
  const catalogs=results.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
  // Store-specific variants repeat the national leaflet; keep only their extra offers.
  // Those are mapped to the variant's own stores by branch coverage.
  const national=new Set(catalogs.filter(c=>regular(c.publication)).flatMap(c=>c.offers.map(offerKey)));
  for (const c of catalogs) if (regional(c.publication)) {
    const before=c.offers.length;
    c.offers=c.offers.filter(o=>!national.has(offerKey(o)));
    console.log(`Albert ${c.publication}: ${c.offers.length} offers not in the national leaflet (of ${before})`);
  }
  const primary=catalogs.find(c=>regular(c.publication));
  if(!primary)throw Error(`Albert PDFs unavailable: ${results.map(r=>r.reason?.message).filter(Boolean).join('; ')}`);
  const catalog={...primary,scope:'CZ-ALL',partial:results.some(r=>r.status==='rejected'),offers:catalogs.flatMap(c=>c.offers),
    publications:catalogs.map(c=>({publication:c.publication,offers:c.offers.length})),
    publicationIssues:results.flatMap((r,i)=>r.status==='rejected'?[{publication:publications[i].publication,reason:String(r.reason?.message??r.reason)}]:[])};
  if(!restoreAlbertCatalog(catalog))throw Error('Albert PDF validation failed');
  return catalog;
};

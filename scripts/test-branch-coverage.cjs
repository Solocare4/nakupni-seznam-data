const assert=require('node:assert/strict');
const {albertCoverage}=require('./branch-coverage.cjs');
const branches=[{retailer:'Albert',id:'albert-341',name:'Albert Benešov, Červené Vršky'},{retailer:'Albert',id:'albert-504',name:'Albert Adamov, Nádražní'}];
const offer={sourceUrl:'https://letaky.albert.cz/37hm_akcni_letak/page/1',validFrom:'2026-09-09',validTo:'2026-09-15'};
const leaflet={viewUrl:'https://letaky.albert.cz/37hm_akcni_letak/',validityStartDateFormatted:'09.09.2026',validityEndDateFormatted:'15.09.2026',stores:[{localizedName:'Benešov, Červené Vršky'}]};
const data={hypermarket:{leaflets:[leaflet]},supermarket:{leaflets:[]}};
assert.deepEqual(albertCoverage([offer],data,branches)[0].applicableBranchIds,['albert-341']);
assert.deepEqual(albertCoverage([{...offer,sourceUrl:'https://letaky.albert.cz/37sm_akcni_letak/page/1'}],data,branches)[0].applicableBranchIds,[]);
assert.deepEqual(albertCoverage([{...offer,validTo:'2026-09-16'}],data,branches)[0].applicableBranchIds,[]);
assert.throws(()=>albertCoverage([offer],{},branches));
console.log('OK: official Albert publication, dates and named branches match; unrelated branches excluded');
const {billaCoverage}=require('./branch-coverage.cjs');
const page=values=>'<script id="__NUXT_DATA__">'+JSON.stringify(values)+'</script>';
const billaPage=page(['Leták neplatí pro prodejny: BILLA Viva; BILLA Stop &amp; Shop; Praha: Radimova','https://view.publitas.com/1/2/pdfs/test.pdf']);
const storesPage=page([{storeId:1,brand:2,city:5,street:6},'82-1','BILLA,',{storeId:4,brand:2,city:7,street:8},'82-2','Benešov','Tyršova 1','Praha 6','Radimova 2322/40']);
const billaBranches=[{id:'billa-82-1',retailer:'Billa',city:'Benešov'},{id:'billa-82-2',retailer:'Billa',city:'Praha 6'}];
assert.deepEqual(billaCoverage([{flyerUrl:'https://view.publitas.com/1/2/pdfs/test.pdf#page=1'}],billaPage,storesPage,billaBranches)[0].applicableBranchIds,['billa-82-1']);
assert.deepEqual(billaCoverage([{flyerUrl:'https://view.publitas.com/1/2/pdfs/other.pdf#page=1'}],billaPage,storesPage,billaBranches)[0].applicableBranchIds,[]);
assert.throws(()=>billaCoverage([],page([]),storesPage,billaBranches));
// Current and next leaflet each carry the rule: identical lists are fine, differing ones are ambiguous.
const rule='Leták neplatí pro prodejny: BILLA Viva; BILLA Stop &amp; Shop; Praha: Radimova';
assert.deepEqual(billaCoverage([{flyerUrl:'https://view.publitas.com/1/2/pdfs/test.pdf#page=1'}],page([rule,rule,'https://view.publitas.com/1/2/pdfs/test.pdf']),storesPage,billaBranches)[0].applicableBranchIds,['billa-82-1']);
assert.throws(()=>billaCoverage([],page([rule,rule.replace('Radimova','Tyršova'),'https://view.publitas.com/1/2/pdfs/test.pdf']),storesPage,billaBranches),/ambiguous/);
console.log('OK: BILLA current PDF, regular branch and excluded city; missing rules fail closed');
const {lidlCoverage,pennyCoverage}=require('./branch-coverage.cjs');
const lidlOffer={flyerUrl:'https://assets.leaflets.schwarz/a.pdf#page=1',validFrom:'2026-09-10',validTo:'2026-09-13'};
const flyer={pdfUrl:'https://assets.leaflets.schwarz/a.pdf',offerStartDate:'2026-09-10',offerEndDate:'2026-09-13',regions:[{type:'national',code:'0'}]};
const overview=f=>({success:true,categories:[{subcategories:[{flyers:[f]}]}]});
const lb=[{id:'lidl-benesov',retailer:'Lidl',name:'Lidl Benešov'}];
assert.deepEqual(lidlCoverage([lidlOffer],overview(flyer),lb)[0].applicableBranchIds,['lidl-benesov']);
for(const f of [{...flyer,regions:[]},{...flyer,regions:[{type:'regional',code:'1'}]},{...flyer,pdfUrl:'https://assets.leaflets.schwarz/other.pdf'},{...flyer,offerEndDate:'2026-09-12'}])assert.deepEqual(lidlCoverage([lidlOffer],overview(f),lb)[0].applicableBranchIds,[]);
const pb=[{id:'penny-benesov',retailer:'Penny',city:'Benešov'},{id:'penny-praha',retailer:'Penny',city:'Praha 6'}];
const base='https://files.rewe.co.at/PennyIntLeaflet/CZ/09_09_2026_zs/';
const pages={1:'Produkt. Nabídka z této strany je pro vybrané prodejny omezena.',28:'PRO TYTO PRODEJNY JE NABÍDKA Z KAPACITNÍCH A JINÝCH LOGISTICKÝCH DŮVODŮ OMEZENA: PRAHA – UL. DĚLNICKÁ; BEROUN – TŘÍDA MÍRU. Chyby v tisku vyhrazeny.'};
assert.deepEqual(pennyCoverage([{sourceUrl:base+'1/'}],pages,pb,base)[0].applicableBranchIds,['penny-benesov']);
assert.deepEqual(pennyCoverage([{sourceUrl:base+'99/'}],pages,pb,base)[0].applicableBranchIds,[]);
assert.throws(()=>pennyCoverage([],{},pb,base));
console.log('OK: Lidl exact publication/date/national scope and PENNY exceptions exclude unrelated branches');

assert.deepEqual(pennyCoverage([{sourceUrl:base+'2/'}],{...pages,2:'Běžná nabídka'},pb,base)[0].applicableBranchIds,['penny-benesov','penny-praha']);

const {billaExcludedStores}=require('./branch-coverage.cjs');
const bs=[{id:'radimova',city:'Praha 6',street:'Radimova 2322/40',name:'PRAHA MARKETA'}, {id:'petriny',city:'Praha 6',street:'Na Petřinách 1945/55',name:'PRAHA PETRINY'}, {id:'blox',city:'Praha Blox',street:'Evropská 2758/11',name:'PRAHA EVROPSKÁ BLOX'}, {id:'sarka',city:'Praha 6',street:'Evropská 695/73',name:'SARKA'}, {id:'opletal',city:'České Budějovice',street:'Jana Opletala 926/20',name:'BILLA'}, {id:'manes',city:'České Budějovice',street:'Mánesova 1948',name:'BILLA'}];
assert.deepEqual([...billaExcludedStores(['praha: radimova, blox – evropska','ceske budejovice: j. opletala'],bs)].sort(),['blox','opletal','radimova']);
assert.throws(()=>billaCoverage([],billaPage,page([{storeId:1,brand:2},'82-1','BILLA,']),billaBranches));
console.log('OK: BILLA street exceptions, initials, named centres and missing-address guard');


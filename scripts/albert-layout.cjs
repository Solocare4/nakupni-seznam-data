const normal = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clean = s => s.replace(/\s+/g, ' ').trim();
const number = s => Number(s.replace(',', '.'));
const factor = u => ['g', 'ml'].includes(u) ? 0.001 : 1;
const dimension = u => ['g', 'kg'].includes(u) ? 'kg' : ['l', 'ml'].includes(u) ? 'l' : 'ks';

function packageInfo(text) {
  const parts = text.split('•').map(clean);
  const packs = parts.flatMap(p => {
    const m = p.match(/^(cena za )?(?:(\d+)\s*[x×]\s*)?(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)$/i);
    if (!m) return [];
    const quantity = (m[2] ? number(m[2]) : 1) * number(m[3]);
    return quantity > 0 && quantity <= 10000 ? [{quantity, unit:m[4].toLowerCase(), soldByWeight:Boolean(m[1]) && ['g','kg'].includes(m[4])}] : [];
  });
  return packs.length === 1 ? packs[0] : null;
}

function priceLabels(items) {
  const labels = [];
  for (const item of items) {
    if (item.h < 14) continue;
    if (/^\d{1,5},-$/.test(item.t) && item.h >= 24) {
      labels.push({...item,price:Number(item.t.slice(0,-2))});
      continue;
    }
    if (!/^\d{1,5}$/.test(item.t)) continue;
    const cents = items.filter(c => /^\d{2}$/.test(c.t) && c.f === item.f &&
      Math.abs(c.x - item.x - item.w) < 2 && c.y < item.y &&
      item.y - c.y < item.h * 0.4 && c.h > item.h * 0.45 && c.h < item.h * 0.75);
    if (cents.length === 1) labels.push({...item,w:item.w+cents[0].w,price:Number(item.t)+Number(cents[0].t)/100});
  }
  return labels;
}

function productBlocks(items, pageHeight) {
  const titleItems = items.filter(t => t.h >= 10 && t.h <= 18 && /[a-zá-ž]/i.test(t.t) && !/[•=]|Kč/.test(t.t));
  const used = new Set();
  const blocks = [];
  for (const start of [...titleItems].sort((a,b)=>a.y-b.y)) {
    if (used.has(start)) continue;
    const title = [start];
    let last = start;
    while (true) {
      const next = titleItems.find(t => !used.has(t) && t.f === start.f && Math.abs(t.x-start.x)<2 && t.y>last.y+2 && t.y-last.y<=start.h*1.4);
      if (!next) break;
      title.push(next); used.add(next); last=next;
    }
    const body=[];
    let baseline=last.y;
    for (let n=0;n<15;n++) {
      const first=items.filter(t=>t.h>=6 && t.h<10 && Math.abs(t.x-start.x)<2 && t.y>baseline+2 && t.y-baseline<15 && t.y<pageHeight*0.965).sort((a,b)=>a.y-b.y)[0];
      if (!first) break;
      const row=items.filter(t=>t.h>=6&&t.h<10&&Math.abs(t.y-first.y)<1.3&&t.x>=first.x-1).sort((a,b)=>a.x-b.x);
      let right=first.x;
      const line=[];
      for (const token of row) { if(token.x-right>9)break;line.push(token.t);right=Math.max(right,token.x+token.w); }
      body.push(clean(line.join(' ')));baseline=first.y;
    }
    const text=body.join(' ');
    if (!text.startsWith('•')) continue;
    const name=clean(title.map(t=>t.t).join(' '));
    if (name.length<3 || /neporazitelne|nejnizsi|kvalita cena|super cena|vice akci|aplikac|plat[ií] pouze/i.test(normal(name))) continue;
    blocks.push({name,text,x:start.x,y:start.y,end:baseline,w:Math.max(...title.map(t=>t.w))});
  }
  return blocks;
}

function datedLowerSection(page, dates) {
  const width=Math.max(...page.items.map(t=>t.x+t.w));
  const headers=page.items.filter(t=>normal(clean(t.t))==='plati'&&t.h>=20&&t.x<width*.3);
  if(headers.length!==1)return null;
  const header=headers[0];
  if(!page.items.some(t=>normal(clean(t.t))==='pouze'&&t.h>=20&&Math.abs(t.x-header.x)<20&&t.y>header.y&&t.y-header.y<60))return null;
  const found=page.items.flatMap(t=>{
    if(Math.abs(t.y-header.y)>65||t.x<width*.55)return [];
    const m=/^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})$/.exec(clean(t.t));
    if(!m)return [];
    const value=`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
    return Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value?[value]:[];
  });
  const sorted=[...new Set(found)].sort();
  if(sorted.length!==2||sorted[0]<dates.validFrom||sorted[1]>dates.validTo)return null;
  return {y:header.y-header.h,dates:{validFrom:sorted[0],validTo:sorted[1]}};
}

function extractPage(page, dates, publication, audit) {
  const text=clean(page.items.map(t=>t.t).join(' '));
  // The standard footer repeats the weekly validity. It is not a shorter page promotion.
  let withoutWeeklyFooter=normal(text).replace(/ceny vsech produktu plati pouze v terminu od (\d{1,2})\.\s*(\d{1,2})\.\s*do (\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4}),?\s*neni-li uvedeno jinak\.?/g,
    (match,d1,m1,d2,m2,y)=>{
      const iso=(d,m)=>`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
      return iso(d1,m1)===dates.validFrom&&iso(d2,m2)===dates.validTo?'':match;
    });
  const staffedCounter=/tato nabidka plati pouze pro prodejny s obsluhovanym usekem\./.test(withoutWeeklyFooter);
  if(staffedCounter)withoutWeeklyFooter=withoutWeeklyFooter.replace(/\*?tato nabidka plati pouze pro prodejny s obsluhovanym usekem\./g,'');
  const lower=datedLowerSection(page,dates);
  if(lower)withoutWeeklyFooter=withoutWeeklyFooter.replace(/plati\s+pouze/,'');
  // A page with a shorter promotion needs explicit product-region dates. Do not apply the weekly dates.
  const record=(block,reason)=>audit?.({page:page.number,name:block.name,text:block.text,x:block.x,y:block.y,reason});
  const blocks=productBlocks(page.items,page.height);
  if (/plati\s+pouze|pouze\s+od|jen\s+od/.test(withoutWeeklyFooter)) {
    blocks.forEach(block=>record(block,'regional-validity-required'));
    if(!blocks.length)record({name:'',text,x:0,y:0},'page-review-required');
    return [];
  }
  const prices=priceLabels(page.items);
  if(!blocks.length)record({name:'',text,x:0,y:0},'page-review-required');
  const offers=[];
  for(const block of blocks) {
    if(staffedCounter&&block.name.includes('*')){record(block,'store-feature-required');continue;}
    const productDates=lower&&block.y>=lower.y?lower.dates:dates;
    const condition=normal(block.text);
    if(/pri\s+(koupi|nakupu)|kupon|\d+\s*\+\s*\d+|body navic|od\s+\d+\s*(ks|kus)|plati do/.test(condition)){record(block,'purchase-condition');continue;}
    const pack=packageInfo(block.text);
    if(!pack){record(block,'package');continue;}
    const rates=[...block.text.matchAll(/(\d+(?:[,.]\d+)?)\s*(kg|g|ml|l|ks)\s*(?:=|od)\s*(\d+(?:[,.]\d+)?)\s*Kč(?:\s*(bez Aplikace))?/gi)];
    const publicRate = rates.find(r=>r[4]) ?? (!/aplikac/i.test(block.text) && rates.length===1 ? rates[0] : null);
    const explicit=[...block.text.matchAll(/(?:^|•)\s*(\d+(?:[,.]\d+)?)\s*Kč(?=\s*(?:•|$))/gi)].map(m=>number(m[1]));
    if(!publicRate && (explicit.length!==1 || /aplikac/i.test(block.text))){record(block,'public-price');continue;}
    if(publicRate && dimension(pack.unit)!==dimension(publicRate[2].toLowerCase())){record(block,'unit-mismatch');continue;}
    const nearby=prices.filter(p=>p.x>=block.x-60 && p.x<=block.x+Math.max(block.w,110)+30 && p.y>=block.y-100 && p.y<=block.end+125);
    const matching=nearby.filter(p=>{
      if(!publicRate)return Math.abs(p.price-explicit[0])<0.001;
      const actual=p.price * number(publicRate[1])*factor(publicRate[2].toLowerCase())/(pack.quantity*factor(pack.unit));
      const printed=number(publicRate[3]);
      // Unit rates in these flyers round up. Validate a displayed total; never manufacture a total from a rate.
      return actual<=printed+0.0051 && actual>=printed-0.0101;
    });
    const values=[...new Set(matching.map(p=>p.price))];
    if(values.length!==1){record(block,'printed-price-match');continue;}
    const slug=normal(block.name).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,100);
    const key=`${slug}-${pack.quantity}${pack.unit}${pack.packageQuantityUnknown ? '-variant-'+normal(pack.packageText).replace(/[^a-z0-9]+/g,'-') : ''}`;
    offers.push({id:`albert-${publication}-${key}`,productKey:`albert-${key}`,retailer:'Albert',productName:block.name,
      category:'pantry',subcategory:'',price:values[0],...pack,...(pack.packageQuantityUnknown?{quantity:1,unit:'ks'}:{}),...productDates,source:'albert',
      sourceUrl:`https://letaky.albert.cz/${publication}/page/${page.number}`,
      storeName:`${publication.includes('hm_')?'Albert hypermarket':'Albert supermarket'} · ${/_katalog/.test(publication)?'katalog':/_letak_/.test(publication)?'místní leták':'celostátní leták'}`,
      description:'Cena bez aplikace ověřená podle polohy v PDF a uvedeného balení. Nabídka platí pro uvedený formát prodejny.',
      verification:'pdf-layout-v1'});
    record(block,'accepted');
  }
  return offers;
}

module.exports={extractPage,packageInfo,priceLabels,productBlocks,datedLowerSection};

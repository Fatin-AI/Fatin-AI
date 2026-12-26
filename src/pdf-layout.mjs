// Spatial text extraction, independent of PDF content-stream ordering.
// PDF.js already normalizes each text item's bidi string; do not reverse characters.
const AR=/[\u0621-\u063A\u0641-\u064A\u066E-\u06D3\u06FA-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/gu;
const LAT=/[A-Za-z]/g;
export const scriptCounts=text=>({ar:(String(text).match(AR)||[]).length,en:(String(text).match(LAT)||[]).length,bad:(String(text).match(/[\uFFFD\uE000-\uF8FF]/g)||[]).length});
const clean=s=>String(s).normalize('NFKC').replace(/[\u0000\u200B-\u200F\u2060\uFEFF\u202A-\u202E\u064B-\u0652]/g,'');
// Runs of isolated Arabic characters indicate a broken text layer. We never guess
// the missing word boundaries; the rendered page is a more trustworthy source.
export function fragmentedArabic(value){
 const text=clean(value).replace(/\[العمود العربي — يمين\]|\[عناصر مشتركة\]|\[صفحة \d+\]/g,'');
 const word=/^[\u0621-\u063A\u0641-\u064A\u066E-\u06D3\u06FA-\u06FF]+$/u;
 let singles=0,total=0,run=0,longest=0,mixed=0;
 // Invalid font encodings may replace Arabic ligatures with Latin/extended Latin
 // glyphs inside an otherwise Arabic word. A single mixed identifier is common;
 // repeated intra-word script changes are a strong sign of corrupted PDF text.
 const mixedWord=/[\p{Script=Arabic}][\p{Script=Latin}]+[\p{Script=Arabic}]/u;
 for(const token of text.split(/\s+/)){
  const t=token.replace(/^[،؛.:()\[\]«»]+|[،؛.:()\[\]«»]+$/g,'');
  if(mixedWord.test(t))mixed++;
  if(word.test(t)){total++;if(t.length===1){singles++;run++;longest=Math.max(longest,run);}else run=0;}else run=0;
 }
 return mixed>=2||longest>=5||(singles>=8&&singles/Math.max(1,total)>.55);
}
function points(items,viewport){
 return items.filter(i=>typeof i.str==='string'&&clean(i.str)&&Array.isArray(i.transform)).map(i=>{
  const [a,b,c,d,x,y]=i.transform,scale=Math.hypot(a,b)||1,w=Math.abs(i.width||0);
  const p=viewport.convertToViewportPoint(x,y),q=viewport.convertToViewportPoint(x+a/scale*w,y+b/scale*w);
  const text=clean(i.str), counts=scriptCounts(text);
  return {text,x:Math.min(p[0],q[0]),right:Math.max(p[0],q[0]),y:(p[1]+q[1])/2,h:Math.max(2,(i.height||Math.hypot(c,d)||10)*viewport.scale),...counts};
 }).filter(i=>Number.isFinite(i.x)&&Number.isFinite(i.y)&&Number.isFinite(i.right));
}
function readingRows(items,direction='auto'){
 const rows=[];
 for(const v of [...items].sort((a,b)=>a.y-b.y||a.x-b.x)){
  const last=rows.at(-1),tol=Math.max(2,Math.min(9,v.h*.45));
  if(last&&Math.abs(v.y-last.y)<=tol){last.items.push(v);last.y=(last.y*(last.items.length-1)+v.y)/last.items.length;}
  else rows.push({y:v.y,items:[v]});
 }
 return rows.map(r=>{
  const counts=r.items.reduce((a,v)=>({ar:a.ar+v.ar,en:a.en+v.en}),{ar:0,en:0});
  const rtl=direction==='rtl'||(direction==='auto'&&counts.ar>counts.en*.45);
  const sorted=r.items.sort((a,b)=>rtl?b.x-a.x||(b.right-b.x)-(a.right-a.x):a.x-b.x);
  // Reverse only contiguous LTR text chunks (not adjacent Arabic punctuation).
  const isLTR=v=>!!v&&!v.ar&&/[A-Za-z0-9]/.test(v.text||"");
  if(rtl){for(let start=0;start<sorted.length;){if(!isLTR(sorted[start])){start++;continue;}let end=start+1;while(end<sorted.length&&(isLTR(sorted[end])||(/^\s+$/.test(sorted[end].text)&&isLTR(sorted[end+1]||{}))))end++;if(end-start>1)sorted.splice(start,end-start,...sorted.slice(start,end).reverse());start=end;}}
  let line='',prev=null;
  for(const v of sorted){
   const gap=prev?Math.max(0,rtl?prev.x-v.right:v.x-prev.right):0;
   // PDF.js may emit each Arabic presentation-form glyph separately. Geometry
   // and literal space glyphs recover words without inserting arbitrary spaces.
   const sep=prev&&!/\s$/.test(line)&&!/^\s/.test(v.text)&&gap>Math.max(1.5,Math.min(prev.h,v.h)*.16)?' ':'';
   line+=sep+v.text;prev=v;
  }
  return line.replace(/\s+/g,' ').trim();
 }).filter(Boolean).join('\n');
}
export function columnText(right,left,shared=''){
 const sections=[];
 if(shared.trim())sections.push('[عناصر مشتركة]\n'+shared.trim());
 if(right.trim())sections.push('[العمود العربي — يمين]\n'+right.trim());
 if(left.trim())sections.push('[English column — left]\n'+left.trim());
 return sections.join('\n\n');
}
export function extractSpatial(items,viewport,{layout='auto'}={}){
 const pos=points(items,viewport);
 const fallback=items.filter(i=>typeof i.str==='string').map(i=>clean(i.str)+(i.hasEOL?'\n':' ')).join('').trim();
 if(!pos.length)return {text:fallback,bilingual:false,needsOcr:true,split:0.5};
 if(layout==='single'){const text=readingRows(pos);const c=scriptCounts(text);return {text,bilingual:false,needsOcr:fragmentedArabic(text)||text.length<24||c.bad>Math.max(3,(c.ar+c.en)*.08),split:.5};}
 let best=null;
 for(let i=42;i<=58;i+=2){
  const cut=viewport.width*i/100;
  const left=pos.filter(v=>v.right<=cut+1),right=pos.filter(v=>v.x>=cut-1);
  const shared=pos.filter(v=>v.x<cut-1&&v.right>cut+1);
  const lc=scriptCounts(left.map(v=>v.text).join(' ')),rc=scriptCounts(right.map(v=>v.text).join(' '));
  const signal=rc.ar>=10&&lc.en>=15&&rc.ar>=rc.en*.5&&lc.en>=lc.ar*.8;
  const score=Math.min(rc.ar,lc.en)-shared.reduce((n,v)=>n+v.text.length,0)*.22-Math.abs(i-50)*.8;
  if(!best||score>best.score)best={left,right,shared,lc,rc,signal,score,split:i/100};
 }
 if(layout==='bilingual'||best.signal){
  const right=readingRows(best.right,'rtl'),left=readingRows(best.left,'ltr'),shared=readingRows(best.shared);
  const text=columnText(right,left,shared),sc=scriptCounts(text);
  return {text,bilingual:true,split:best.split,needsOcr:fragmentedArabic(right)||fragmentedArabic(shared)||best.rc.ar<8||best.lc.en<8||best.rc.bad>Math.max(3,best.rc.ar*.08)||best.lc.bad>Math.max(3,best.lc.en*.08)||sc.bad>5};
 }
 const text=readingRows(pos),c=scriptCounts(text);
 return {text,bilingual:false,split:.5,needsOcr:fragmentedArabic(text)||text.length<24||c.bad>Math.max(3,(c.ar+c.en)*.08)};
}
// The raster split is only an estimate. Explicit two-column mode falls back to the centre.
export function detectRasterGutter(rgba,w,h){
 const start=Math.floor(h*.12),end=Math.max(start+1,Math.floor(h*.88));
 const density=new Float32Array(w);
 for(let y=start;y<end;y++)for(let x=0;x<w;x++){
  const j=(y*w+x)*4;if(rgba[j+3]>64&&(rgba[j]+rgba[j+1]+rgba[j+2])/3<170)density[x]++;
 }
 const avg=(a,b)=>{let n=0;for(let x=Math.max(0,a);x<Math.min(w,b);x++)n+=density[x];return n/Math.max(1,b-a);};
 const l=avg(Math.floor(w*.1),Math.floor(w*.42)),r=avg(Math.floor(w*.58),Math.floor(w*.9)),baseline=Math.min(l,r);
 let best={score:Infinity,ratio:.5};const half=Math.max(2,Math.round(w*.018));
 for(let x=Math.round(w*.43);x<=w*.57;x++){
  const score=avg(x-half,x+half)+baseline*.12*Math.abs(x/w-.5);
  if(score<best.score)best={score,ratio:x/w};
 }
 return {split:best.ratio,bilingual:baseline>2&&best.score<baseline*.19};
}

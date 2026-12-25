import {extractSpatial,scriptCounts,columnText,detectRasterGutter,fragmentedArabic} from './pdf-layout.mjs';
// Document extraction is strictly browser-local. All loaders use assets hosted on the same site.
const asset=(p)=>new URL('/local-assets/'+p,window.location.origin).href;
const PAGE_LIMIT=40,SCAN_LIMIT=12,MAX_FILE=15*1024*1024;
// Inspect the ZIP central directory without decompressing, to bound oversized DOCX payloads.
function checkDocxZip(buffer){
 const v=new DataView(buffer);let e=-1;
 for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65557);i--){if(v.getUint32(i,true)===0x06054b50){e=i;break;}}
 if(e<0)throw new Error('ملف Word غير صالح أو مشفر.');
 const entries=v.getUint16(e+10,true),offset=v.getUint32(e+16,true);if(entries>2000||offset>=e)throw new Error('بنية Word كبيرة أو غير مدعومة.');
 let p=offset,total=0,found=false;const decoder=new TextDecoder();
 for(let i=0;i<entries;i++){if(p+46>e||v.getUint32(p,true)!==0x02014b50)throw new Error('بنية Word غير صالحة.');
 const flags=v.getUint16(p+8,true),size=v.getUint32(p+24,true),n=v.getUint16(p+28,true),ex=v.getUint16(p+30,true),co=v.getUint16(p+32,true);
 if(flags&1||size===0xffffffff||p+46+n+ex+co>e)throw new Error('ملف Word مشفر أو غير مدعوم.');
 total+=size;if(total>40*1024*1024)throw new Error('حجم Word بعد فك الضغط كبير جدًا.');
 const name=decoder.decode(new Uint8Array(buffer,p+46,n));if(name==='word/document.xml')found=true;p+=46+n+ex+co;
 }if(!found)throw new Error('الملف ليس مستند Word DOCX صالحًا.');
}
export function fileKind(file){
 const n=file.name.toLowerCase();
 if(n.endsWith('.pdf')||file.type==='application/pdf')return 'pdf';
 if(n.endsWith('.docx')||file.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document')return 'docx';
 if(n.endsWith('.txt')||file.type==='text/plain')return 'txt';
 if(/\.(?:png|jpe?g|webp)$/i.test(n)||/^image\/(?:png|jpeg|webp)$/.test(file.type))return 'image';
 return null;
}
async function getPdf(file){
 const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const worker=await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
 pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
 return pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,enableXfa:false,
  cMapUrl:asset('pdf/cmaps/'),cMapPacked:true,standardFontDataUrl:asset('pdf/standard_fonts/'),wasmUrl:asset('pdf/wasm/'),
  iccUrl:asset('pdf/iccs/'),useSystemFonts:true,stopAtErrors:false});
}
async function ocrWorker(progress){
 const {createWorker}=await import('tesseract.js');
 return createWorker(['ara','eng'],1,{workerPath:asset('ocr/worker.min.js'),corePath:asset('ocr/core/'),langPath:asset('ocr/lang/'),
   cacheMethod:'none',workerBlobURL:false,logger:m=>{if(m.status==='recognizing text')progress('جاري قراءة الصورة… '+Math.round((m.progress||0)*100)+'٪');}});
}
async function imageCanvas(file){
 const img=await createImageBitmap(file);
 const ratio=Math.min(1,3000/Math.max(img.width,img.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();return canvas;
}
async function ocrCanvas(worker,canvas,layout,splitHint){
 const w=canvas.width,h=canvas.height;
 const probe=document.createElement('canvas');probe.width=240;probe.height=Math.max(1,Math.round(h*240/w));
 const ctx=probe.getContext('2d',{willReadFrequently:true});ctx.drawImage(canvas,0,0,probe.width,probe.height);
 const detected=detectRasterGutter(ctx.getImageData(0,0,probe.width,probe.height).data,probe.width,probe.height);
 probe.width=probe.height=0;
 const bilingual=layout==='bilingual'||(layout==='auto'&&detected.bilingual);
 if(!bilingual){
  await worker.reinitialize(['ara','eng'],1);
  await worker.setParameters({tessedit_pageseg_mode:'3'});
  const r=await worker.recognize(canvas);
  const text=(r.data?.text||'').trim();return {text,bilingual:false,needsOcr:fragmentedArabic(text)||text.length<20};
 }
 // Separate the two physical columns before recognition; no whole-page interleaving.
 const ratio=Number.isFinite(splitHint)?splitHint:detected.bilingual?detected.split:.5;
 const mid=Math.round(w*ratio),right={left:mid,top:0,width:w-mid,height:h},left={left:0,top:0,width:mid,height:h};
 await worker.reinitialize('ara',1);await worker.setParameters({tessedit_pageseg_mode:'4'});
 const ar=await worker.recognize(canvas,{rectangle:right});
 await worker.reinitialize('eng',1);await worker.setParameters({tessedit_pageseg_mode:'4'});
 const en=await worker.recognize(canvas,{rectangle:left});
 const a=(ar.data?.text||'').trim(),e=(en.data?.text||'').trim(),ac=scriptCounts(a),ec=scriptCounts(e);
 return {text:columnText(a,e),bilingual:true,needsOcr:fragmentedArabic(a)||ac.ar<8||ec.en<8||ar.data.confidence<35||en.data.confidence<35};
}
export async function extractDocument(file,{ocr=false,layout='auto',progress=()=>{}}={}){
 const kind=fileKind(file);
 if(!kind)throw new Error('الملف غير مدعوم. استخدم PDF أو Word DOCX أو TXT أو صورة PNG/JPG/WebP.');
 if(file.size>MAX_FILE)throw new Error('حجم الملف يتجاوز 15 ميجابايت. قسّمه إلى ملفات صغيرة.');
 if(kind==='txt')return {text:await file.text(),pages:null,scanned:0,kind};
 if(kind==='docx'){
  progress('استخراج نص مستند Word داخل جهازك…');
  const mammoth=await import('mammoth/mammoth.browser.js');
  const fn=mammoth.extractRawText||mammoth.default?.extractRawText;
  const buffer=await file.arrayBuffer();checkDocxZip(buffer);
  const r=await fn({arrayBuffer:buffer});
  return {text:r.value||'',pages:null,scanned:0,kind,warning:'ملف Word: راجع ترتيب النص المستخرج. إذا كانت الأعمدة مختلطة، احفظ المستند PDF واختر تنسيق عمودين.'};
 }
 if(kind==='image'){
  progress('جاري القراءة الضوئية التلقائية للصورة داخل جهازك…');
  let worker;const canvas=await imageCanvas(file);
  try{
   worker=await ocrWorker(progress);const r=await ocrCanvas(worker,canvas,layout);
   return {text:'[صفحة 1]\n'+r.text,pages:1,scanned:r.needsOcr?1:0,kind,bilingual:r.bilingual,warning:r.needsOcr?'لم تكتمل القراءة؛ تحقق من النص والصورة واكتب الناقص قبل الفحص.':'تمت القراءة الضوئية'+(r.bilingual?' للعمود العربي والإنجليزي منفصلين':'')+'؛ راجع الأرقام والكلمات قبل الفحص.'};
  }finally{canvas.width=canvas.height=0;if(worker)await worker.terminate();}
 }
 const loadingTask=await getPdf(file);
 let worker;
 try{
  const pdf=await loadingTask.promise;
  if(pdf.numPages>PAGE_LIMIT)throw new Error('المستند يتجاوز 40 صفحة؛ قسّمه للمحافظة على جودة الفحص.');
  const pages=[];let missing=0,processedOcr=0,attemptedOcr=0,bilingualPages=0,ocrFailed=0;
  for(let i=1;i<=pdf.numPages;i++){
   progress('صفحة '+i+' من '+pdf.numPages+' — استخراج النص محليًا');
   const pg=await pdf.getPage(i),orig=pg.getViewport({scale:1});
   const tc=await pg.getTextContent();
   let result=extractSpatial(tc.items,orig,{layout});
   if((ocr||result.needsOcr)&&attemptedOcr<SCAN_LIMIT){
    attemptedOcr++;
    progress('صفحة '+i+' — جاري إصلاح النص العربي بالقراءة الضوئية المحلية…');
    const v=pg.getViewport({scale:Math.min(3.5,3000/Math.max(orig.width,orig.height))});
    const canvas=document.createElement('canvas');canvas.width=Math.round(v.width);canvas.height=Math.round(v.height);
    try{
     if(!worker)worker=await ocrWorker(progress);
     await pg.render({canvasContext:canvas.getContext('2d'),viewport:v,canvas}).promise;
     const scanned=await ocrCanvas(worker,canvas,layout==='auto'&&result.bilingual?'bilingual':layout,result.bilingual?result.split:undefined);
     processedOcr++;
     if(!scanned.needsOcr){result=scanned;}else if(result.needsOcr&&scanned.text.length>result.text.length&&!fragmentedArabic(scanned.text)){result=scanned;}
    }catch{ocrFailed++;if(worker){try{await worker.terminate();}catch{}worker=null;}}finally{canvas.width=canvas.height=0;}
   }
   if(result.needsOcr)missing++;
   if(result.bilingual)bilingualPages++;
   pages.push('[صفحة '+i+']\n'+result.text.trim());pg.cleanup();
  }
  const warning=(bilingualPages?'تم فصل الأعمدة العربية والإنجليزية في '+bilingualPages+' صفحة. ':'')+(processedOcr?'أعيدت قراءة '+processedOcr+' صفحة ضوئيًا'+(!ocr?' تلقائيًا':'')+'. ':'')+(ocrFailed?'تعذرت القراءة الضوئية في '+ocrFailed+' صفحة على هذا الجهاز. ':'')+(missing?'بقيت '+missing+' صفحة بنص ناقص أو حروف عربية مقطّعة. قسّم الملف أو صحّح النص يدويًا قبل الفحص.':'راجع النص والأرقام قبل الفحص؛ لا تعتمد على OCR وحده.');
  return {text:pages.join('\n\n'),pages:pdf.numPages,scanned:missing,kind,bilingual:bilingualPages>0,warning};
 }finally{await loadingTask.destroy();if(worker)await worker.terminate();}
}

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
 const ratio=Math.min(1,2100/Math.max(img.width,img.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
 canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);img.close();return canvas;
}
export async function extractDocument(file,{ocr=false,progress=()=>{}}={}){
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
  return {text:r.value||'',pages:null,scanned:0,kind,warning:'ملف Word: قد تختلف أرقام الصفحات؛ راجع ترتيب النص المستخرج.'};
 }
 if(kind==='image'){
  if(!ocr)return {text:'',pages:1,scanned:1,kind,warning:'هذه صورة. استخدم زر استخراج النص من الصور محليًا.'};
  let worker;const canvas=await imageCanvas(file);
  try{worker=await ocrWorker(progress);const r=await worker.recognize(canvas);return {text:'[صفحة 1]\n'+(r.data?.text||''),pages:1,scanned:0,kind,warning:'نتيجة OCR تقديرية؛ صحّح أي أرقام أو كلمات قبل الفحص.'};}
  finally{canvas.width=canvas.height=0;if(worker)await worker.terminate();}
 }
 const loadingTask=await getPdf(file);
 let worker;
 try{
  const pdf=await loadingTask.promise;
  if(pdf.numPages>PAGE_LIMIT)throw new Error('المستند يتجاوز 40 صفحة؛ قسّمه للمحافظة على جودة الفحص.');
  const pages=[];let scanned=0,processedOcr=0;
  for(let i=1;i<=pdf.numPages;i++){
   progress('صفحة '+i+' من '+pdf.numPages+' — استخراج النص محليًا');
   const pg=await pdf.getPage(i);
   const tc=await pg.getTextContent();let text='';
   for(const item of tc.items){if(typeof item.str==='string')text+=item.str+(item.hasEOL?'\n':' ');}
   if(text.trim().length<24){
    scanned++;
    if(ocr&&processedOcr<SCAN_LIMIT){
     if(!worker)worker=await ocrWorker(progress);
     const orig=pg.getViewport({scale:1});const v=pg.getViewport({scale:Math.min(2.4,2000/Math.max(orig.width,orig.height))});
     const canvas=document.createElement('canvas');canvas.width=Math.round(v.width);canvas.height=Math.round(v.height);
     try{await pg.render({canvasContext:canvas.getContext('2d'),viewport:v,canvas}).promise;const r=await worker.recognize(canvas);text=r.data?.text||'';processedOcr++;}
     finally{canvas.width=canvas.height=0;}
    }else if(ocr)text='[لم تتم قراءة هذه الصفحة؛ تجاوزت الحد المسموح لمجموعة الصور]';
   }
   pages.push('[صفحة '+i+']\n'+text.trim());pg.cleanup();
  }
  const warning=scanned?ocr?'استُخدم OCR لقراءة '+processedOcr+' صفحة؛ راجع دقته. '+(scanned>processedOcr?'بعض الصفحات لم تُقرأ؛ قسّم الملف.':''):'عُثر على '+scanned+' صفحة بلا نص كافٍ. استخرج النص من الصور قبل الفحص.':'راجع ترتيب النص المستخرج؛ خاصة الجداول والعقود ثنائية اللغة.';
  return {text:pages.join('\n\n'),pages:pdf.numPages,scanned:ocr?Math.max(0,scanned-processedOcr):scanned,kind,warning};
 }finally{await loadingTask.destroy();if(worker)await worker.terminate();}
}

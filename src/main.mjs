import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './style.css';
import {localAnalyze,SAMPLE_CONTRACT,redactPersonal,validateInput,MAX_CHARS,MIN_CHARS,AI_MAX_CHARS,AI_MIN_CHARS} from '../lib/engine.mjs';
import {RULES,RULE_MAP,GROUPS,OFFICIAL_SOURCES,REVIEWED_ON} from '../lib/rules.mjs';
import {extractDocument} from './extract.mjs';
import {fragmentedArabic} from './pdf-layout.mjs';
const $=id=>document.getElementById(id);
const ar=new Intl.NumberFormat('ar-SA',{numberingSystem:'arab'});
const resultEl=$('results'), formText=$('contract'), localBtn=$('localBtn'), aiBtn=$('aiBtn');
let selectedFile=null,extraction=null,busy=false,seq=0,lastResult=null,filter='all',availability={aiAvailable:false,requiresCode:false},isDemo=false;
const ctx=()=>({scope:$('scope').value,nationality:$('nationality').value,type:$('contractType').value,payCycle:$('payCycle').value,tenure:$('tenure').value});
const E=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined&&text!==null)x.textContent=String(text);return x;};
function officialLink(ref,label){const a=E('a','',label||ref.name+' ↗');a.href=ref.url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function note(id,message,type=''){const el=$(id);el.hidden=!message;el.className='notice'+(type?' '+type:'');el.textContent=message||'';}
function update(){
 const len=formText.value.length;
 $('counter').textContent=len.toLocaleString('en-US')+' / '+MAX_CHARS.toLocaleString('en-US');
 $('counter').classList.toggle('over',len>MAX_CHARS);
 localBtn.disabled=busy;
 aiBtn.disabled=busy||!availability.aiAvailable||!$('consent').checked;
 $('fileLayout').disabled=busy;$('chooseFile').disabled=busy;$('redactBtn').disabled=busy;$('clearBtn').disabled=busy;$('removeFile').disabled=busy;$('ocrBtn').disabled=busy;
 $('scopeNote').hidden=['private','unknown'].includes($('scope').value);
}
function invalidate(){lastResult=null;resultEl.hidden=true;isDemo=false;note('analysisStatus','');}
function updateAiStatus(){
 $('aiStatus').textContent=availability.aiAvailable?(availability.requiresCode?'متاح للمراجعين التجريبيين':'متاح بموافقة صريحة'):'غير متاح حاليًا؛ الفحص المحلي يعمل دون حساب';
 $('codeLabel').hidden=!availability.requiresCode;
 update();
}
async function getAvailability(){
 try{
  const r=await fetch('/api/analyze',{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(r.ok){const o=await r.json();availability={aiAvailable:o.aiAvailable===true,requiresCode:o.requiresCode===true};}
 }catch{}
 updateAiStatus();
}
function busySet(value){busy=value;update();}
function resetFile(){selectedFile=null;extraction=null;$('fileInput').value='';$('fileMeta').hidden=true;$('ocrBtn').hidden=true;note('fileMessage','');}
function showFileName(file){$('fileMeta').hidden=false;$('fileName').textContent=file.name+' · '+(file.size/1024/1024).toFixed(2)+' MB';}
async function readFile(file,ocr=false){
 if(!file)return;
 if(busy)return;
 const ticket=++seq;busySet(true);
 invalidate();$('consent').checked=false;formText.value='';update();
 selectedFile=file;showFileName(file);$('ocrBtn').hidden=true;
 note('fileMessage',ocr?'تحميل محرك القراءة الضوئية المحلي… قد تستغرق القراءة بعض الوقت.':'استخراج النص داخل المتصفح…');
 try{
  const data=await extractDocument(file,{ocr,layout:$('fileLayout').value,progress:p=>{if(seq===ticket)note('fileMessage',p);}});
  if(seq!==ticket)return;
  extraction=data;formText.value=data.text||'';update();
  const meaningful=formText.value.replace(/\[صفحة \d+\]/g,'').trim().length;
  const needsOcr=data.scanned>0;
  $('ocrBtn').hidden=!(data.kind==='pdf'||data.kind==='image');
  if(needsOcr)note('fileMessage',data.warning||'عُثر على صور تحتاج قراءة ضوئية؛ استخدم زر OCR قبل الفحص.','warning');
  else if(meaningful<MIN_CHARS)note('fileMessage','النص المستخرج غير كافٍ. راجع الملف أو استخدم النص اليدوي.','warning');
  else note('fileMessage',data.warning||'تم استخراج النص بنجاح. راجعه ثم اختر الفحص.','');
 }catch(err){if(seq===ticket){selectedFile=null;extraction=null;note('fileMessage',err.message||'تعذر استخراج النص. جرب TXT أو الصق النص.','error');}}
 finally{if(seq===ticket){busySet(false);}}
}
$('chooseFile').addEventListener('click',()=>$('fileInput').click());
$('fileInput').addEventListener('change',e=>readFile(e.target.files?.[0]));
const zone=$('dropzone');
for(const ev of ['dragenter','dragover'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.add('dragover');});
for(const ev of ['dragleave','drop'])zone.addEventListener(ev,e=>{e.preventDefault();zone.classList.remove('dragover');});
zone.addEventListener('drop',e=>readFile(e.dataTransfer.files?.[0]));
$('ocrBtn').addEventListener('click',()=>readFile(selectedFile,true));
$('fileLayout').addEventListener('change',()=>{if(selectedFile&&!busy)readFile(selectedFile,false);});
$('removeFile').addEventListener('click',()=>{if(busy)return;seq++;resetFile();formText.value='';invalidate();update();});
$('clearBtn').addEventListener('click',()=>{if(busy)return;seq++;resetFile();formText.value='';$('consent').checked=false;$('accessCode').value='';note('redactNote','');invalidate();update();});
formText.addEventListener('input',()=>{extraction=null;invalidate();$('consent').checked=false;note('redactNote','');update();});
for(const id of ['scope','nationality','contractType','payCycle','tenure'])$(id).addEventListener('change',()=>{invalidate();update();});
$('consent').addEventListener('change',update);
$('redactBtn').addEventListener('click',()=>{if(busy)return;const r=redactPersonal(formText.value);formText.value=r.text;invalidate();$('consent').checked=false;update();note('redactNote','تم إخفاء '+ar.format(r.count)+' مؤشر محتمل لبيانات شخصية. راجع الأسماء والعناوين والأرقام والبيانات السرية المتبقية يدويًا؛ الإخفاء الآلي ليس ضمانًا.','warning');});

const RISK={high:{label:'مؤشرات عالية الأولوية',cls:'high'},review:{label:'بنود تحتاج تحققًا',cls:'review'},no_explicit_flags:{label:'لا مؤشرات صريحة في القواعد المشمولة',cls:'clear'},unknown:{label:'لا يمكن تقييم العقد ضمن النطاق',cls:'unknown'}};
const SV={high:'أولوية عالية',medium:'أولوية متوسطة',low:'أولوية منخفضة'};
function displayRef(parent,r){const row=E('div','ref-row');row.append(officialLink(r.reference,'المصدر الرسمي · '+r.article+' ↗'));if(r.additional)row.append(officialLink(r.additional,r.additional.name+' ↗'));parent.append(row);}
function renderFindings(){
 const list=$('findings');list.replaceChildren();
 if(!lastResult)return;
 const all=lastResult.findings||[],filtered=all.filter(x=>filter==='all'||(filter==='high'&&x.severity==='high')||(filter==='review'&&x.kind==='needs_review'));
 $('findingsCount').textContent=ar.format(filtered.length)+' من '+ar.format(all.length);
 if(!filtered.length){list.append(E('div','empty',all.length?'لا توجد ملاحظات ضمن هذا المرشح.':'لا توجد مؤشرات ضمن القواعد الآلية التي تم فحصها. راجع قائمة الاكتمال والمصادر؛ عدم ظهور مخالفة ليس ضمانًا.'));return;}
 filtered.forEach((f,i)=>{
  const card=E('article','finding '+f.severity);const h=E('div','finding-title');
  h.append(E('h4','',ar.format(i+1)+'. '+f.title),E('span','finding-badge',f.kind==='needs_review'?'يحتاج تحققًا · '+SV[f.severity]:'مخالفة محتملة · '+SV[f.severity]));card.append(h);
  const loc=f.page?'الصفحة '+ar.format(f.page):'السطر '+ar.format(f.line||1);
  card.append(E('span','line-label','مقتطف العقد · '+loc),E('blockquote','quote','«'+f.evidence+'»'),E('span','line-label','سبب التنبيه'),E('p','',f.detail),E('span','line-label','القاعدة النظامية · '+f.article),E('p','',f.legal),E('span','line-label','مقترح للمراجعة أو التفاوض'),E('p','action-p',f.recommendation));displayRef(card,f);
  card.append(E('div','meta-info',(f.source==='ai'?'مؤشر اقترحه الذكاء الاصطناعي وارتبط بمصدر محدد':'مؤشر من القواعد المحلية')+(f.amendment?' · '+f.amendment:'')+' · مراجعة المصادر: '+REVIEWED_ON));
  list.append(card);
 });
}
function renderChecklist(result){
 const list=$('checklist');list.replaceChildren();
 for(const item of result.checklist||[]){
  const d=E('article','check-item'+(item.status==='not_found'?' missing':''));
  d.append(E('b','',item.title),E('span','check-status'+(item.status==='not_assessed'?' unknown':''),item.status==='mentioned'?'مذكور في النص — ليس اعتمادًا':item.status==='not_found'?'لم نعثر عليه — تحقق من النسخة الكاملة':'لم يُقيّم لنطاق العقد'));
  if(item.evidence)d.append(E('small','',((item.page?'صفحة '+ar.format(item.page)+' · ':'')+item.evidence)));
  d.append(officialLink(item.reference,'المرجع '+item.article+' ↗'));list.append(d);
 }
}
function renderRelated(result){
 const list=$('relatedRules');list.replaceChildren();
 const ids=new Set([...(result.findings||[]).map(f=>f.rule_id),...(result.relevantRuleIds||[])]);
 if(!ids.size){list.append(E('p','muted','ستظهر القواعد ذات الصلة عندما يتحدد نطاق العقد وبنوده.'));return;}
 for(const id of ids){const r=RULE_MAP[id];if(!r)continue;const card=E('div','related-item');card.append(E('b','',r.title+' · '+r.article),E('p','',r.summary),officialLink(r.source));list.append(card);}
}
function renderReport(result){
 lastResult=result;filter='all';document.querySelectorAll('.filter').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all'));
 const risk=RISK[result.risk]||RISK.unknown;
 $('resultMode').textContent=(isDemo?'عقد افتراضي للتجربة — ':'')+(result.mode==='hybrid'?'قواعد محلية + مؤشرات من الذكاء الاصطناعي':'فحص محلي بالقواعد النظامية')+' · '+new Date().toLocaleDateString('ar-SA',{calendar:'gregory'});
 const card=$('summaryCard');card.className='summary-card '+risk.cls;card.replaceChildren(E('h3','',risk.label),E('p','',result.summary));
 const stats=$('resultStats');stats.replaceChildren();
 const total=(result.findings||[]).length,high=(result.findings||[]).filter(f=>f.severity==='high').length;
 for(const [label,val] of [['المؤشرات',ar.format(total)],['عالية الأولوية',ar.format(high)],['البنود المذكورة',result.scope==='in'?ar.format(result.covered)+' / '+ar.format(result.total):'—']]){
  const s=E('div','stat-box');s.append(E('b','',val),E('span','',label));stats.append(s);
 }
 renderFindings();renderChecklist(result);renderRelated(result);
 $('resultDisclaimer').textContent=result.disclaimer+' تاريخ مراجعة المصادر: '+REVIEWED_ON+'.';
 resultEl.hidden=false;resultEl.focus({preventScroll:true});resultEl.scrollIntoView({behavior:'smooth',block:'start'});
}
function inputError(deep=false){
 const err=validateInput(formText.value,deep?{minChars:AI_MIN_CHARS,maxChars:AI_MAX_CHARS}:{});
 if(err==='INVALID_INPUT')return deep?'أدخل ٨٠ حرفًا على الأقل للفحص المعمق، أو استخدم الفحص المحلي.':'أدخل بندًا أو عقد عمل واضحًا (٢٠ حرفًا على الأقل). النص القصير قد لا يكفي لتحديد نطاق العقد.';
 if(err==='TEXT_TOO_LONG')return deep?'الفحص المعمق يستوعب ٣٠ ألف حرف؛ يمكنك فحص العقد الأطول محليًا دون تقسيم.':'نص العقد أطول من ٢٥٠ ألف حرف؛ قسّمه إلى أجزاء مترابطة، وراجع العقد كاملاً لتجنب الاستنتاجات الناقصة.';
 if(extraction?.scanned>0||fragmentedArabic(formText.value))return 'النص العربي غير مكتمل أو حروفه مقطّعة. أعد القراءة الضوئية أو صحّح النص قبل الفحص حتى لا تحصل على نتيجة مضللة.';
 return null;
}
function localRun(){
 const err=inputError();if(err){note('analysisStatus',err,'warning');return;}
 try{note('analysisStatus','');renderReport(localAnalyze(formText.value,ctx()));}
 catch{note('analysisStatus','تعذر فحص النص. تحقق من طوله وحاول مرة أخرى.','error');}
}
$('localBtn').addEventListener('click',localRun);
$('aiBtn').addEventListener('click',async()=>{
 if(busy||!availability.aiAvailable||!$('consent').checked)return;
 const err=inputError(true);if(err){note('analysisStatus',err,'warning');return;}
 if(availability.requiresCode&&!$('accessCode').value.trim()){note('analysisStatus','أدخل رمز الوصول التجريبي.','warning');return;}
 // The user sees the redacted version before any transfer if automated masking changes anything.
 const masked=redactPersonal(formText.value);
 if(masked.count){formText.value=masked.text;$('consent').checked=false;update();note('analysisStatus','أخفينا '+ar.format(masked.count)+' بيانات محتملة. راجع النص المنقح وأكد موافقتك من جديد قبل الإرسال.','warning');return;}
 busySet(true);note('analysisStatus','جاري الفحص المعمق. قد يستغرق أقل من دقيقة…');
 const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),45_000);
 try{
  const r=await fetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contractText:masked.text,profile:ctx(),consent:true,code:$('accessCode').value.trim()}),signal:ctrl.signal});
  const x=await r.json();if(!r.ok)throw new Error(x.error||'فشل التحليل المعمق.');
  if(x.aiStatus==='completed')note('analysisStatus','اكتمل الفحص المعمق.');
  else note('analysisStatus','عرضنا الفحص المحلي الآمن؛ لم تضف خدمة الذكاء الاصطناعي مؤشرات في هذا الطلب.','warning');
  renderReport(x);
 }catch(e){note('analysisStatus',(e.name==='AbortError'?'انتهت مهلة التحليل.':e.message)+' يمكنك استخدام الفحص المحلي دون إرسال العقد.','error');}
 finally{clearTimeout(timer);busySet(false);$('accessCode').value='';$('consent').checked=false;update();}
});
function demo(){
 if(busy)return;seq++;resetFile();$('scope').value='private';$('nationality').value='saudi';$('contractType').value='fixed';$('payCycle').value='monthly';$('tenure').value='underFive';
 formText.value=SAMPLE_CONTRACT;isDemo=true;update();localRun();
}
$('heroDemo').addEventListener('click',demo);$('workspaceDemo').addEventListener('click',demo);
$('filters').addEventListener('click',e=>{const b=e.target.closest('button[data-filter]');if(!b)return;filter=b.dataset.filter;document.querySelectorAll('.filter').forEach(el=>el.classList.toggle('active',el===b));renderFindings();});
function reportText(){
 if(!lastResult)return '';
 const r=lastResult,lines=['فطن AI — تقرير مراجعة أولية لعقد العمل',isDemo?'نموذج افتراضي للتجربة':'',RISK[r.risk]?.label||'غير محدد','المصادر راجعت في: '+REVIEWED_ON,'',r.summary,''];
 for(const [i,f] of r.findings.entries()){
  lines.push((i+1)+'. '+f.title+' ['+SV[f.severity]+']', 'المقتطف: '+f.evidence,'المؤشر: '+f.detail,'القاعدة: '+f.legal,'المصدر ('+f.article+'): '+f.reference.url,'المقترح: '+f.recommendation,'');
 }
 lines.push('مراجعة اكتمال البيانات:');
 for(const item of r.checklist)lines.push('- '+item.title+': '+(item.status==='mentioned'?'مذكور؛ يحتاج مراجعة':item.status==='not_found'?'لم نعثر عليه':'لم يقيّم'));
 lines.push('',r.disclaimer,'هذا التقرير توعوي وليس اعتمادًا نهائيًا أو استشارة فردية.');
 return lines.join('\n');
}
$('printBtn').addEventListener('click',()=>window.print());
$('copyBtn').addEventListener('click',async()=>{const old=$('copyBtn').textContent;try{await navigator.clipboard.writeText(reportText());$('copyBtn').textContent='تم النسخ ✓';}catch{$('copyBtn').textContent='تعذر النسخ';}setTimeout(()=>$('copyBtn').textContent=old,2000);});
$('downloadBtn').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob(['\uFEFF'+reportText()],{type:'text/plain;charset=utf-8'}));const a=E('a');a.href=url;a.download='fatin-contract-review.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('lawDate').textContent=REVIEWED_ON;
for(const [g,label] of GROUPS){const item=E('div','group-row');item.append(E('b','',label),E('span','',ar.format(RULES.filter(r=>r.group===g).length)+' قاعدة'));$('groupPreview').append(item);}
for(const ref of OFFICIAL_SOURCES){const item=E('article','source-card');item.append(E('b','',ref.name),E('p','',ref.detail),officialLink(ref,'فتح المصدر الرسمي ↗'));$('sourcesList').append(item);}
update();getAvailability();

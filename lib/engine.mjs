import {RULES,RULE_MAP,GROUPS,REVIEWED_ON,OFFICIAL_SOURCES} from './rules.mjs';

export const MAX_CHARS=250000;
export const MIN_CHARS=20;
export const AI_MAX_CHARS=30000;
export const AI_MIN_CHARS=80;
export function normalize(value=''){
 return String(value).normalize('NFKC').replace(/[\u064B-\u065F\u0670\u200C-\u200F\u202A-\u202E]/g,'')
 .replace(/ـ/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
 .replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
 .replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
 .toLowerCase().replace(/\s+/g,' ').trim();
}
export function validateInput(text,{minChars=MIN_CHARS,maxChars=MAX_CHARS}={}){
 if(typeof text!=='string')return 'INVALID_INPUT';
 const n=text.trim().length;
 return n<minChars?'INVALID_INPUT':n>maxChars?'TEXT_TOO_LONG':null;
}
export const SAMPLE_CONTRACT=`[صفحة 1]
عقد عمل محدد المدة - نموذج افتراضي للتجربة فقط
الطرف الأول: شركة تجريبية خيالية
الطرف الثاني: عامل تجريبي، الجنسية سعودي
تاريخ المباشرة: 1 يناير 2027، مدة العقد: سنة واحدة.
المسمى الوظيفي: مساعد إداري، مكان العمل: الرياض.
الأجر الشهري: 6000 ريال شامل البدلات، يصرف في نهاية كل شهر.
فترة التجربة 240 يومًا، ويحق للطرفين الإنهاء خلالها.
ساعات العمل الفعلية 10 ساعات يوميًا، ولا يدفع أي أجر عن العمل الإضافي.
الإجازة السنوية 14 يومًا بأجر كامل.
[صفحة 2]
يتنازل العامل عن جميع حقوقه النظامية أثناء سريان عقد العمل.
يلتزم العامل بعدم المنافسة لمدة 5 سنوات بعد انتهاء العقد داخل المملكة.
لا يستحق العامل مكافأة نهاية الخدمة في جميع الأحوال.
التأمين الصحي غير مشمول خلال فترة التجربة.
التوقيع: نموذج غير حقيقي.`;

export function splitClauses(text){
 let page=null, idx=0;
 const result=[];
 for(const [lineIndex,line] of String(text).replace(/\r\n?/g,'\n').split('\n').entries()){
  const pm=line.match(/^\s*[\[【]?\s*(?:صفحة|page)\s*([0-9٠-٩۰-۹]+)\s*[\]】]?\s*$/i);
  if(pm){page=Number(normalize(pm[1]));continue;}
  for(const part of line.split(/(?<=[.!?؟؛])\s+|(?=البند\s+[\d٠-٩]+\s*[:\-])/g)){
   const raw=part.trim();if(raw){result.push({id:++idx,page,line:lineIndex+1,raw,n:normalize(raw)});}
  }
 }
 return result;
}
function has(text,words){return words.some(w=>text.includes(normalize(w)));}
function countryScope(text,profile){
 const n=normalize(text);
 if(profile.scope && !['private','unknown'].includes(profile.scope))return 'out';
 // Explicitly exclude other regulatory regimes when the contract title identifies one.
 if(/(?:عقد عمل|عقد توظيف)\s+(?:عماله منزليه|عامل منزلي|عامله منزليه|سائق خاص|حكومي|بحري|رياضي)/.test(n))return 'out';
 const signals=[['عقد عمل','employment contract','عقد توظيف'],['صاحب العمل','employer','الطرف الاول'],['العامل','employee','الموظف','الطرف الثاني'],['اجر','راتب','salary','wage'],['المباشره','الوظيفه','المسمي','الدوام','probation','working hours']];
 const present=signals.filter(w=>has(n,w)).length;
 return present>=3?'in':'unknown';
}
const patterns={
 number:'(\\d{1,4}(?:\\.\\d+)?)',
 day:'(?:يوم(?:ا|ً)?|ايام|days?)',
 month:'(?:شهر(?:ا)?|اشهر|months?)',
 year:'(?:سنه|سنوات|عام(?:ا)?|اعوام|years?)'
};
function durationIn(n,kind){
 const expr=new RegExp(patterns.number+'\\s*'+patterns[kind]+'(?=\\s|[.,،؛:)]|$)','i');
 const m=n.match(expr);return m?Number(m[1]):null;
}
function within(n,words){return has(n,words);}
function durationBefore(n,token,kind,max=65){
 const m=n.match(new RegExp('(?:'+token+')[^؛.]{0,'+max+'}?'+patterns.number+'\\s*'+patterns[kind]+'(?=\\s|[.,،؛:)]|$)','i'));
 return m?Number(m[1]):null;
}
function matchCandidate(ruleId,clause,detail,kind='possible_conflict',severity){
 const rule=RULE_MAP[ruleId];if(!rule)return null;
 return {rule_id:rule.id,title:rule.title,group:rule.group,severity:severity||rule.severity,kind,source:'rule',
  evidence:clause.raw.slice(0,600),page:clause.page,line:clause.line,detail,legal:rule.summary,article:rule.article,
  reference:rule.source,additional:rule.additional,amendment:rule.amendment,recommendation:rule.recommendation};
}
function evaluate(c,profile){
 const n=c.n;let out=[];
 const add=(id,text,kind,severity)=>out.push(matchCandidate(id,c,text,kind,severity));
 const fixed=profile.type==='fixed', indefinite=profile.type==='indefinite';
 if(within(n,['فترة التجربة','مدة التجربة','probation period','trial period'])){
  const days=durationBefore(n,'فتره التجربه|مده التجربه|probation(?: period)?|trial(?: period)?','day');
  const months=durationBefore(n,'فتره التجربه|مده التجربه|probation(?: period)?|trial(?: period)?','month');
  if((days!==null&&days>180)||(months!==null&&months>6))add('L53','المدة المكتوبة تبدو أكبر من الحد النظامي للتجربة. راجع طريقة الحساب والاستثناءات.');
  if(within(n,['لا يحق للعامل انهاء','صاحب العمل وحده','لصاحب العمل فقط انهاء','only employer may terminate']))add('L53','يبدو أن البند يقصر حق الإنهاء أثناء التجربة على طرف واحد.','possible_conflict','high');
 }
 if(within(n,['إجازة سنوية','الاجازة السنوية','annual leave','vacation'])){
  const days=durationBefore(n,'اجازه سنويه|الاجازه السنويه|annual leave|vacation','day');
  if(days!==null&&days<21&&!/(?:يوم|ايام)\s*عمل|working days?|جزء من السنه|part.year/.test(n))add('L109','عدد أيام الإجازة المكتوب أقل من الحد الأدنى المعتاد للعامل المشمول بالنظام.');
  else if(days!==null&&profile.tenure==='five'&&days<30&&!/(?:يوم|ايام)\s*عمل|working days?/.test(n))add('L109','ذكرت أن الخدمة خمس سنوات متصلة على الأقل؛ راجع رفع الحد الأدنى للإجازة إلى 30 يومًا.');
  if(within(n,['غير مدفوعة','دون اجر','بلا اجر','لا يستحق إجازة','unpaid annual leave'])&&!within(n,['اجازة اضافية','اضافية','extra leave']))add('L109','يبدو أن الإجازة السنوية الأساسية غير مدفوعة أو ملغاة.');
 }
 if(/(?:يتنازل|يتنازلان|يسقط|يتخلي|يبرئ|waiv(?:e|es|er))[^.؛]{0,75}(?:حقوق|حقه|حقوقه|entitlements|statutory rights)/.test(n)){
  if(!/(?:بعد انتهاء|عند انتهاء|اكثر فائده|more beneficial)/.test(n))add('L08','قد يتضمن النص تنازلًا عن حقوق العامل أثناء العقد. يلزم التحقق من طبيعة الحق والاستثناء الأكثر فائدة.');
 }
 if(within(n,['عدم المنافسة','عدم منافسة','non-compete','noncompete','non compete'])){
  const years=durationBefore(n,'عدم المنافسه|عدم منافسه|(?:non[- ]?compete)'+ '|مده','year');
  const months=durationBefore(n,'عدم المنافسه|عدم منافسه|(?:non[- ]?compete)|مده','month');
  if(years!==null&&years>2||months!==null&&months>24)add('L83','مدة عدم المنافسة المذكورة تتجاوز سنتين على ظاهر النص.', 'possible_conflict','high');
  else add('L83','تحقق من أن المصلحة المشروعة والنشاط والمكان والمدة محددة، وألا يخلط العقد بين المنافسة والسرية.','needs_review','medium');
 }
 if(/(?:لا يستحق|لا يحق|يحرم|يتنازل|no |not entitled to )[^.؛]{0,55}(?:مكافاه نهايه الخدمه|نهايه الخدمه|end of service|gratuity)/.test(n)&&!/(?:التجربه|probation|الماده\s*80|الماده الثمانون|اقل من سنتين|قبل سنتين|less than two years|before two years)/.test(n)){
  add('L84','يبدو أن العقد يسقط مكافأة نهاية الخدمة دون بيان حالة نظامية محددة.');
 }
 if(/(?:لا يدفع|لا يستحق|لا يحق|دون اجر|بدون مقابل|بدون اجر|no overtime|unpaid overtime)[^.؛]{0,70}(?:اضافي|اضافيه|overtime)|(?:العمل الاضافي|الساعات الاضافيه|overtime)[^.؛]{0,40}(?:دون اجر|بدون مقابل|بدون اجر|غير مدفوع)/.test(n)&&!/(?:اجازه تعويضيه|compensatory leave)/.test(n)){
  add('L107','يظهر في النص نفي مقابل العمل الإضافي؛ يلزم مراعاة الأجر أو الإجازة التعويضية وفق الضوابط.');
 }
 if(within(n,['ساعات العمل','الدوام','working hours','hours per day'])){
  const m=n.match(/(?:ساعات العمل(?: الفعليه)?|الدوام|working hours)[^.؛]{0,45}?(\d{1,2})\s*(?:ساعه|ساعات|hours?)\s*(?:يوميا|في اليوم|per day|daily|اسبوعيا|في الاسبوع|weekly|per week)/);
  if(m){
   const daily=/(?:يوميا|في اليوم|daily|per day)/.test(m[0]), cap=daily?8:48;
   if(Number(m[1])>cap)add('L98','الساعات المكتوبة أعلى من المعيار العام؛ تحقّق من الساعات الفعلية وفئة العامل والاستثناءات النظامية.','needs_review','medium');
  }
 }
 if(within(n,['التأمين الصحي','تامين صحي','تأمين طبي','تامين طبي','health insurance','medical insurance'])
 && /(?:غير مشمول|لا يوفر|لا يلتزم|بدون تامين|لا يوجد|غير متاح|not provided|no health insurance)/.test(n))add('CHI','يبدو أن التغطية الصحية مستبعدة صراحة؛ حتى فترة التجربة لا تنفي الاستحقاق للعامل المشمول.');
 if(within(n,['التأمينات الاجتماعية','التامينات','gosi','social insurance'])&&/(?:لا يسجل|لا يلتزم بالتسجيل|غير مشترك|لا يشترك|not registered|no social insurance)/.test(n))
 add('GOSI','يظهر استبعاد التسجيل؛ تحقق من انطباق نظام التأمينات على العامل.');
 if(profile.nationality==='nonSaudi'&&within(n,['غير محدد المدة','غير محدد','indefinite','unlimited contract'])&&!/ليس|لا يعتبر|لا يتحول/.test(n))
 add('L37','ذكرت أن العامل غير سعودي، ويظهر وصف العقد بأنه غير محدد المدة. راجع شرط المدة.');
 if(profile.nationality==='nonSaudi'&&/(?:يتحمل العامل|على العامل دفع|يلتزم العامل بدفع|employee (?:shall )?pay)[^.؛]{0,85}(?:رسوم الاقامه|رسوم رخصه العمل|رسوم الاستقدام|visa fee|work permit fee|recruitment fee)/.test(n))
 add('L40','يبدو تحميل العامل رسومًا تقع على صاحب العمل في الأصل.');
 if(within(n,['اشعار','اخطار','notice period','notice'])&&!fixed){
  const days=durationBefore(n,'اشعار|اخطار|notice(?: period)?','day');
  if(days!==null){
   if(indefinite&&profile.payCycle==='monthly'&&within(n,['صاحب العمل','employer'])&&days<60)add('L75','مدة إشعار صاحب العمل المذكورة تبدو أقل من 60 يومًا في غير المحدد الشهري الأجر.');
   else if(indefinite&&days<30)add('L75','مدة الإشعار المذكورة تبدو أقل من الحد النظامي في العقد غير محدد المدة.');
   else if(!indefinite)add('L75','حدد نوع العقد ودورية الأجر والطرف المنهي قبل تطبيق مهلة الإشعار.','needs_review','medium');
  }
 }
 if(/(?:يحق|يجوز)[^.؛]{0,60}(?:فصل|فسخ|انهاء)[^.؛]{0,60}(?:دون تعويض|دون اشعار|دون مكافاه|بلا حقوق)/.test(n)&&!/(?:الماده\s*80|الماده الثمانون|حالات النظام|فتره التجربه)/.test(n)){
  add('L80','قد يمنح البند صلاحية فسخ واسعة دون بيان الحالات أو الإجراءات النظامية.');
 }
 if(/(?:لا يستحق|لا يحق|لا يوجد|دون اجر|بدون اجر)[^.؛]{0,35}(?:اجازه مرضيه|اجازات مرضيه|sick leave)|(?:اجازه مرضيه|sick leave)[^.؛]{0,35}(?:غير مدفوعه|بدون اجر)/.test(n)&&!/(?:الثلاثين|30|60|بعد|التاليه)/.test(n))
 add('L117','يظهر تقييد عام للإجازة المرضية أو أجرها؛ راجع التدرج النظامي.');
 return out.filter(Boolean);
}
const CORE_FIELDS=[
 ['employer','تعريف صاحب العمل',['صاحب العمل','الطرف الاول','employer'], 'L52'],
 ['worker','تعريف العامل',['العامل','الموظف','الطرف الثاني','employee'],'L52'],
 ['title','نوع العمل والمسمى',['المسمي الوظيفي','نوع العمل','الوظيفه','المهام','job title','position'],'L52'],
 ['location','مكان العمل',['مكان العمل','مقر العمل','مدينه','الرياض','جده','الدمام','location','workplace'],'L52'],
 ['start','تاريخ المباشرة',['تاريخ المباشره','تاريخ بدء','بدايه العقد','تاريخ الالتحاق','start date','commencement'],'L52'],
 ['wage','الأجر والبدلات',['الاجر','الراتب','بدل','salary','wage'],'L52'],
 ['term','مدة العقد أو نوعه',['مده العقد','محدد المده','غير محدد','سنه واحده','fixed term','indefinite'],'L52'],
 ['documentation','التوثيق',['توثيق','موثق','قوي','qiwa','documented'],'L51'],
 ['probation','التجربة عند الاتفاق عليها',['تجربه','probation'],'L53'],
 ['hours','ساعات العمل',['ساعات العمل','الدوام','working hours','hours per week'],'L98'],
 ['leave','الإجازة السنوية',['اجازه سنويه','annual leave','vacation'],'L109'],
 ['termination','الإنهاء والإشعار',['انهاء العقد','فسخ','استقاله','اشعار','termination','notice'],'L74'],
 ['insurance','التأمين الصحي والاجتماعي',['تامين صحي','تامين طبي','تامينات','insurance','gosi'],'CHI']
];
function distinct(items){
 const seen=new Set();return items.filter(i=>{const sig=i.rule_id+'|'+i.line+'|'+i.kind+'|'+i.detail;if(seen.has(sig))return false;seen.add(sig);return true;});
}
const ORDER={high:0,medium:1,low:2};
export function deriveRisk(findings,scope){
 if(scope!=='in')return 'unknown';
 if(findings.some(f=>f.kind==='possible_conflict'&&f.severity==='high'))return 'high';
 if(findings.length)return 'review';
 return 'no_explicit_flags';
}
export function localAnalyze(text,profile={}){
 const error=validateInput(text);if(error)throw new Error(error);
 if(profile.scope&&profile.scope!=='private'&&profile.scope!=='unknown')profile={...profile,scope:'out'};
 const clauses=splitClauses(text),n=normalize(text),scope=countryScope(text,profile);
 let findings=scope==='in'?distinct(clauses.flatMap(cl=>evaluate(cl,profile))):[];
 findings.sort((a,b)=>ORDER[a.severity]-ORDER[b.severity]||a.line-b.line);
 const checklist=CORE_FIELDS.map(([id,title,words,rid])=>{
  const rule=RULE_MAP[rid],match=scope==='in'?clauses.find(cl=>has(cl.n,words)):null;
  return {id,title,status:scope!=='in'?'not_assessed':match?'mentioned':'not_found',
   evidence:match?match.raw.slice(0,180):null,page:match?.page??null,line:match?.line??null,
   rule_id:rid,article:rule.article,reference:rule.source};
 });
 const mentioned=checklist.filter(x=>x.status==='mentioned').length;
 const ruleIds=scope==='in'?RULES.filter(r=>(!r.requires||profile.nationality!=='saudi')&&has(n,r.words)).map(r=>r.id):[];
 const risk=deriveRisk(findings,scope);
 return {scope,risk,findings,checklist,covered:scope==='in'?mentioned:0,total:checklist.length,
   relevantRuleIds:ruleIds,mode:'local',sourceDate:REVIEWED_ON,
   summary:scope==='out'?'هذا النوع خارج نطاق فحص عقود العمل الاعتيادية للقطاع الخاص؛ لا تطبق عليه هذه القواعد تلقائيًا.':scope==='unknown'?'لم نتأكد من أن النص عقد عمل كامل. أرفق نسخة أوضح أو راجع نوع العقد.':findings.length?'تم رصد مؤشرات تحتاج مراجعة. استعرض كل ملاحظة مع مقتطف البند ومصدرها الرسمي.':'لم تكشف القواعد الآلية مؤشرات صريحة ضمن النص المتاح. هذا لا يعني سلامة العقد؛ راجع البنود الناقصة والنطاق.',
   disclaimer:'مراجعة أولية استرشادية محدودة بالنص المرسل والمصادر الموثقة أدناه؛ لا تعد اعتمادًا نظاميًا ولا بديلًا عن مراجعة مختص. عدم رصد مخالفة ليس إقرارًا بصحة العقد.'};
}
export function redactPersonal(text){
 let count=0;
 const rep=label=>()=>{count++;return '['+label+' محذوف]';};
 let s=String(text)
 .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,rep('بريد إلكتروني'))
 .replace(/\bSA(?:[\s-]*\d){22}\b/gi,rep('آيبان'))
 .replace(/(?<![\d٠-٩])(?:\+?966|00966|٠٠٩٦٦|٩٦٦)[\s-]*(?:5|٥)(?:[\s-]*[\d٠-٩]){8}(?![\d٠-٩])/g,rep('هاتف'))
 .replace(/(?<![\d٠-٩])(?:05|٠٥)(?:[\s-]*[\d٠-٩]){8}(?![\d٠-٩])/g,rep('هاتف'))
 .replace(/(?<![\d٠-٩])(?:[12١٢])(?:[\d٠-٩]){9}(?![\d٠-٩])/g,rep('رقم هوية أو إقامة'))
 // Mask clearly labelled names, addresses, and passport number fields (review manually in all cases).
 .replace(/((?:اسم العامل|اسم الموظف|اسم صاحب العمل|اسم الطرف الأول|اسم الطرف الثاني|العنوان|رقم الجواز|Employee name|Employer name|Passport(?: number)?)\s*[:：]\s*)[^\n؛]{2,100}/gi,(_m,p)=>{count++;return p+'[بيانات محذوفة]';});
 return {text:s,count};
}
export function buildAiContext(text,profile,base){
 const allowed=RULES.filter(r=>!r.requires||profile.nationality!=='saudi');
 // send only an approved versioned rule library, not arbitrary legal text from the model.
 return allowed.map(r=>({id:r.id,article:r.article,summary:r.summary,group:r.group})); 
}
export function validateAndMergeAi(text,profile,base,raw){
 // AI findings are only review leads: cannot claim a verified legal conclusion or supply links on its own.
 if(base.scope!=='in'||!raw||!Array.isArray(raw.findings))return {...base,aiStatus:'unavailable'};
 const clauses=splitClauses(text),seen=new Set(base.findings.map(x=>x.rule_id+'|'+x.line));
 const ai=[];
 for(const f of raw.findings.slice(0,30)){
  const rule=RULE_MAP[String(f?.rule_id||'')];
  if(!rule||(rule.requires&&profile.nationality==='saudi')||typeof f?.evidence!=='string')continue;
  const q=f.evidence.trim(),qn=normalize(q);if(qn.length<12||qn.length>400)continue;
  const cl=clauses.find(x=>x.n.includes(qn));if(!cl||seen.has(rule.id+'|'+cl.line))continue;
  seen.add(rule.id+'|'+cl.line);
  const m=matchCandidate(rule.id,cl,'اختار النموذج هذا البند من العقد؛ قارن مقتطفه بالقاعدة النظامية أدناه قبل اعتماد النتيجة.','needs_review','medium');
  ai.push({...m,source:'ai'});
 }
 const findings=[...base.findings,...ai].sort((a,b)=>ORDER[a.severity]-ORDER[b.severity]||a.line-b.line);
 return {...base,mode:'hybrid',aiStatus:'completed',findings,risk:deriveRisk(findings,base.scope),
  summary:ai.length?'أضيفت مؤشرات مقترحة من الذكاء الاصطناعي مرتبطة بمقتطفات موجودة في العقد. راجع النص النظامي قبل الاعتماد.':base.summary};
}

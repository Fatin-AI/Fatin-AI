import test from 'node:test';
import assert from 'node:assert/strict';
import {localAnalyze,normalize,SAMPLE_CONTRACT,redactPersonal,validateAndMergeAi,validateInput,splitClauses,deriveRisk,buildAiContext} from '../lib/engine.mjs';
import {RULE_MAP,RULES,OFFICIAL_SOURCES} from '../lib/rules.mjs';
const profile={scope:'private',nationality:'saudi',type:'indefinite',payCycle:'monthly',tenure:'underFive'};
const prefix='عقد عمل بين صاحب العمل شركة تجريبية والعامل موظف تجريبي. المسمى الوظيفي مساعد إداري. الأجر الشهري 6000 ريال، تاريخ المباشرة 1 يناير 2027، مكان العمل الرياض.\n';
const analyze=(s,p=profile)=>localAnalyze(prefix+s,p);
const ids=(r)=>r.findings.map(f=>f.rule_id);
test('sample has grounded indicators, no legal compliance score',()=>{
 const r=localAnalyze(SAMPLE_CONTRACT,profile);assert.equal(r.scope,'in');assert.equal(r.risk,'high');
 for(const id of ['L53','L107','L109','L08','L83','L84','CHI'])assert.ok(ids(r).includes(id),id);
 assert.ok(!Object.hasOwn(r,'score'));assert.ok(r.findings.every(f=>RULE_MAP[f.rule_id]&&f.reference.url.startsWith('https://')));
 assert.ok(r.findings.some(f=>f.page===2));
});
test('Arabic and Persian digits normalize',()=>assert.equal(normalize('إجازة ١٤ يوماً و۲۴۰'), 'اجازه 14 يوما و240'));
test('probation 180 days is not flagged as over limit',()=>assert.ok(!ids(analyze('فترة التجربة ١٨٠ يومًا ويحق للطرفين إنهاء العقد خلالها.')).includes('L53')));
test('probation 181 days flags issue',()=>assert.ok(ids(analyze('فترة التجربة ١٨١ يومًا.')).includes('L53')));
test('annual leave 21 before five years and 30 after',()=>{
 assert.ok(!ids(analyze('الإجازة السنوية 21 يومًا بأجر كامل.')).includes('L109'));
 assert.ok(ids(analyze('الإجازة السنوية 21 يومًا بأجر كامل.',{...profile,tenure:'five'})).includes('L109'));
 assert.ok(!ids(analyze('الإجازة السنوية 30 يومًا بأجر كامل.',{...profile,tenure:'five'})).includes('L109'));
 assert.ok(!ids(analyze('الإجازة السنوية 15 يوم عمل.')).includes('L109'));
});
test('monthly notice by employer 30 days flags, fixed term does not use article 75',()=>{
 const clause='مهلة إشعار صاحب العمل 30 يومًا قبل الإنهاء.';
 assert.ok(ids(analyze(clause)).includes('L75'));
 assert.ok(!ids(analyze(clause,{...profile,type:'fixed'})).includes('L75'));
});
test('non-Saudi indefinite contract flag applies only to identified profile',()=>{
 const clause='عقد غير محدد المدة.';
 assert.ok(ids(analyze(clause,{...profile,nationality:'nonSaudi'})).includes('L37'));
 assert.ok(!ids(analyze(clause,profile)).includes('L37'));
});
test('noncompete 5 years is flagged; confidentiality alone is not noncompete',()=>{
 assert.ok(ids(analyze('يلتزم العامل بعدم المنافسة لمدة 5 سنوات.')).includes('L83'));
 assert.ok(!ids(analyze('يلتزم العامل بالسرية المهنية لمدة 5 سنوات.')).includes('L83'));
});
test('lawful trial termination exception does not flag blanket EOS waiver',()=>{
 assert.ok(!ids(analyze('لا يستحق العامل مكافأة نهاية الخدمة إذا انتهى العقد خلال فترة التجربة.')).includes('L84'));
});
test('domestic and nonemployment contracts never use ordinary employment rules',()=>{
 let r=analyze('فترة التجربة 240 يوما.',{...profile,scope:'domestic'});assert.equal(r.scope,'out');assert.equal(r.risk,'unknown');assert.equal(r.findings.length,0);
 r=localAnalyze('اتفاقية بيع سيارة بين الطرف الاول والثاني. وصف السيارة ومبلغ البيع والدفع ومكان التسليم وتاريخ التسليم.',{scope:'private'});assert.equal(r.scope,'unknown');assert.equal(r.findings.length,0);
});
test('no explicit indicators never says legally safe',()=>{
 const r=analyze('الإجازة السنوية 21 يومًا بأجر كامل. فترة التجربة 90 يومًا.');assert.equal(r.risk,'no_explicit_flags');assert.match(r.disclaimer,/ليس إقرارًا/);
});
test('input bound and page markers',()=>{
 assert.equal(validateInput('س'),'INVALID_INPUT');assert.equal(validateInput('س'.repeat(250001)),'TEXT_TOO_LONG');assert.equal(validateInput('س'.repeat(30001)),null);assert.equal(validateInput('س'.repeat(20)),null);assert.equal(validateInput('س'.repeat(19)),'INVALID_INPUT');assert.equal(validateInput('س'.repeat(30001),{minChars:80,maxChars:30000}),'TEXT_TOO_LONG');
 assert.equal(splitClauses('[صفحة 2]\nمدة العقد سنة.')[0].page,2);
});
test('local redaction removes identifiers, not ordinary salary',()=>{
 const s=redactPersonal('اسم العامل: اسم اختباري\nهوية ١٢٣٤٥٦٧٨٩٠\nabc@example.com\n+966501234567\nSA1234567890123456789012\nراتب 6000');
 assert.ok(s.count>=5);assert.ok(!s.text.includes('example.com'));assert.ok(!s.text.includes('اسم اختباري'));assert.ok(s.text.includes('6000'));
});
test('AI output must contain rule ID and exact evidence; no confidence laundering',()=>{
 const t=prefix+'يحق لصاحب العمل تغيير طبيعة عمل العامل جوهريًا في أي وقت.';
 const base=localAnalyze(t,profile);
 const raw={score:99,overall_risk:'low',findings:[
  {rule_id:'FAKE999',evidence:'يحق لصاحب العمل تغيير طبيعة عمل العامل جوهريًا في أي وقت.'},
  {rule_id:'L60',evidence:'مقتطف مختلق لا يوجد في النص الأصلي أبدًا'},
  {rule_id:'L60',evidence:'يحق لصاحب العمل تغيير طبيعة عمل العامل جوهريًا في أي وقت.',severity:'high'}]};
 const r=validateAndMergeAi(t,profile,base,raw);
 assert.equal(r.findings.length,1);assert.equal(r.findings[0].rule_id,'L60');assert.equal(r.findings[0].kind,'needs_review');assert.equal(r.risk,'review');assert.ok(!Object.hasOwn(r,'score'));
});
test('high deterministic risk cannot be downgraded by model output',()=>{
 const r=localAnalyze(SAMPLE_CONTRACT,profile);const m=validateAndMergeAi(SAMPLE_CONTRACT,profile,r,{score:100,risk:'low',findings:[]});assert.equal(m.risk,'high');assert.equal(m.findings.length,r.findings.length);
});
test('source IDs are unique and reference HTTPS official domains',()=>{
 assert.equal(new Set(RULES.map(r=>r.id)).size,RULES.length);
 for(const r of RULES){const u=new URL(r.source.url);assert.ok(u.protocol==='https:');assert.ok(/(?:hrsd\.gov\.sa|gosi\.gov\.sa|chi\.gov\.sa)$/.test(u.host));}
 for(const r of OFFICIAL_SOURCES)assert.ok(new URL(r.url).protocol==='https:');
});


test('long local contract retains findings at the end without truncating',()=>{const text='عقد عمل. صاحب العمل الطرف الأول. العامل الطرف الثاني. راتب شهري.\n'+('تفاصيل إدارية إضافية عن تنظيم العمل والمراسلات.\n'.repeat(4000))+'فترة التجربة 240 يومًا.';assert.ok(text.length>30000&&text.length<250000);const r=localAnalyze(text,{scope:'private'});assert.ok(r.findings.some(f=>f.rule_id==='L53'&&f.line>4000));});

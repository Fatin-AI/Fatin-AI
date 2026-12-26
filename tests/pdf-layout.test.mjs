import test from 'node:test';import assert from 'node:assert/strict';
import {extractSpatial,detectRasterGutter} from '../src/pdf-layout.mjs';
import {localAnalyze} from '../lib/engine.mjs';
const viewport={width:800,scale:1,convertToViewportPoint:(x,y)=>[x,800-y]};
const it=(str,x,y,width)=>({str,transform:[18,0,0,18,x,y],width,height:18});
test('bilingual extraction orders independent columns and preserves Arabic words, spaces and digits',()=>{
 const items=[it('Employment contract',40,730,210), it('Employer: Demo company',40,700,230),it('Employee: Test Worker',40,670,200),it('Probation period: 240 days.',40,640,245),
 it('ﻞ',690,730,8),it('ﻤ',698,730,8),it('ﻋ',706,730,8),it(' ',714,730,5),it('ﺪ',719,730,8),it('ﻘ',727,730,8),it('ﻋ',735,730,8),
 it('صاحب العمل: شركة تجريبية',570,700,170),it('العامل: موظف تجريبي',600,670,140),it('فترة التجربة',650,640,90),it(' ',645,640,5),it('240',615,640,30),it(' ',610,640,5),it('يومًا.',570,640,40)];
 const result=extractSpatial(items,viewport);
 assert.equal(result.bilingual,true);assert.equal(result.needsOcr,false);assert.match(result.text,/عقد عمل/);assert.match(result.text,/فترة التجربة 240 يوما/);assert.ok(result.text.indexOf('عقد عمل')<result.text.indexOf('Employment contract'));assert.equal(localAnalyze('[صفحة 1]\n'+result.text,{scope:'private'}).risk,'high');
});
test('explicit bilingual mode signals missing Arabic instead of silently accepting English',()=>{const r=extractSpatial([it('Employment contract',40,730,210),it('Employee salary',40,700,150)],viewport,{layout:'bilingual'});assert.equal(r.needsOcr,true);});
test('single-column text is not split unnecessarily',()=>{const r=extractSpatial([it('عقد عمل بين صاحب العمل والعامل',220,700,520),it('فترة التجربة 180 يوما.',520,660,220)],viewport);assert.equal(r.bilingual,false);assert.match(r.text,/عقد عمل/);});
test('raster gutter recognizes a persistent central gap',()=>{const w=100,h=100,a=new Uint8ClampedArray(w*h*4).fill(255);for(let y=15;y<85;y++){for(let x=10;x<40;x++){const i=(y*w+x)*4;a[i]=a[i+1]=a[i+2]=0;}for(let x=60;x<90;x++){const i=(y*w+x)*4;a[i]=a[i+1]=a[i+2]=0;}}assert.equal(detectRasterGutter(a,w,h).bilingual,true);});
test('a text layer with spaced Arabic glyphs requires OCR instead of false review',()=>{
 const r=extractSpatial([it('ع ق د ع م ل م ح د د ا ل م د ة',440,700,330),it('Employment contract',30,700,210),it('Employer: Demo',30,670,160)],viewport,{layout:'bilingual'});
 assert.equal(r.bilingual,true);assert.equal(r.needsOcr,true);
});
test('ordinary Arabic and isolated list lettering do not trigger the fragmentation check',async()=>{
 const {fragmentedArabic}=await import('../src/pdf-layout.mjs');
 assert.equal(fragmentedArabic('عقد عمل محدد المدة. أ ب ج د\nفترة التجربة 240 يوما.'),false);
 assert.equal(fragmentedArabic('ع ق د ع م ل م ح د د ا ل م د ة'),true);
 assert.equal(fragmentedArabic('ع\u200cق\u200cد عمل محدد المدة'),false);
});
test('repeated embedded foreign glyphs in Arabic words trigger automatic OCR',async()=>{
 const {fragmentedArabic}=await import('../src/pdf-layout.mjs');
 const damaged='عقد عمل محدد اDŽمدة\nمدة اDŽتجربة 240 يوما.\nاƾجر اDŽشهري 5000 ريال.';
 assert.equal(fragmentedArabic(damaged),true);
 assert.equal(fragmentedArabic('عقد عمل بصيغة PDF ورقم AB123 وتاريخ 2026'),false);
 const r=extractSpatial([it(damaged,425,700,320)],viewport,{layout:'single'});
 assert.equal(r.needsOcr,true);
});

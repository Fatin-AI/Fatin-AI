import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/analyze.js';
import {SAMPLE_CONTRACT} from '../lib/engine.mjs';
const profile={scope:'private',nationality:'saudi',type:'fixed',payCycle:'monthly'};
function req(method,body,headers={}){
 return new Promise((resolve,reject)=>{const h={};const res={statusCode:200,setHeader(k,v){h[k]=v},end(s){let data;try{data=JSON.parse(s)}catch{data=s}resolve({status:this.statusCode,headers:h,data});}};
  Promise.resolve(handler({method,body,headers:{host:'fatin.test','content-type':'application/json',...headers},socket:{remoteAddress:'127.0.0.1'}},res)).catch(reject);
 });
}
test('all production guards run before provider; mock only',async()=>{
 const saved={...process.env};const originalFetch=global.fetch;let calls=0;
 global.fetch=async(url,options)=>{calls++;throw Error('Unexpected network');};
 try{
  process.env.FATIN_AI_MODE='disabled';process.env.GROQ_API_KEY='fake-test-no-network';
  let r=await req('GET');assert.equal(r.data.aiAvailable,false);assert.equal(r.data.localAvailable,true);assert.ok(!('apiKeyConfigured' in r.data));assert.ok(!('configuredModels' in r.data));
  r=await req('POST',{contractText:SAMPLE_CONTRACT,profile});assert.equal(r.status,400);assert.equal(r.data.code,'CONSENT_REQUIRED');
  r=await req('POST',{contractText:SAMPLE_CONTRACT,consent:true,profile},{origin:'https://external.example'});assert.equal(r.status,403);
  r=await req('POST',{contractText:SAMPLE_CONTRACT,consent:true,profile});assert.equal(r.status,200);assert.equal(r.data.aiStatus,'disabled');assert.equal(r.data.risk,'high');assert.equal(calls,0);
  process.env.FATIN_AI_MODE='public';delete process.env.FATIN_RATE_LIMIT_URL;delete process.env.FATIN_RATE_LIMIT_TOKEN;
  r=await req('GET');assert.equal(r.data.aiAvailable,false);
  process.env.FATIN_AI_MODE='beta';process.env.FATIN_BETA_CODE='test-only-beta-code';
  r=await req('POST',{contractText:SAMPLE_CONTRACT,consent:true,profile,code:'wrong'});assert.equal(r.status,403);assert.equal(calls,0);
  global.fetch=async(url,options)=>{
    calls++;assert.ok(url.includes('api.groq.com'));const b=JSON.parse(options.body);assert.ok(!b.messages[1].content.includes('1234567890'));assert.ok(!b.messages[1].content.includes('private@example.com'));
    return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({findings:[{rule_id:'L60',evidence:'مقتطف غير موجود في العقد'}]})}}]})};
  };
  r=await req('POST',{contractText:SAMPLE_CONTRACT+'\n1234567890 private@example.com',consent:true,profile,code:'test-only-beta-code'});
  assert.equal(r.status,200);assert.equal(r.data.aiStatus,'completed');assert.equal(r.data.risk,'high');assert.equal(calls,1);assert.ok(!JSON.stringify(r.data).includes('private@example.com'));
  assert.equal(r.headers['Cache-Control'],'no-store');
 }finally{global.fetch=originalFetch;process.env=saved;}
});

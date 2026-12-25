import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const manifest=JSON.parse(await readFile(new URL('../lib/source-manifest.json',import.meta.url),'utf8'));
let failed=false;
for(const source of manifest.sources){
 try{const r=await fetch(source.url,{signal:AbortSignal.timeout(30_000)});if(!r.ok)throw Error('HTTP '+r.status);const sha=createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex');const same=sha===source.sha256;console.log(source.id,same?'unchanged':'CHANGED — manual legal review required');if(!same)failed=true;}
 catch(e){console.log(source.id,'verification unavailable:',e.message);failed=true;}
}
if(failed)process.exitCode=1;

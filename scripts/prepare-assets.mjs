import {mkdir,cp,copyFile} from 'node:fs/promises';
import path from 'node:path';
const root='public/local-assets';
await mkdir(root+'/pdf',{recursive:true});await mkdir(root+'/ocr/core',{recursive:true});await mkdir(root+'/ocr/lang',{recursive:true});
for(const dir of ['cmaps','standard_fonts','wasm','iccs'])await cp('node_modules/pdfjs-dist/'+dir,root+'/pdf/'+dir,{recursive:true});
await copyFile('node_modules/tesseract.js/dist/worker.min.js',root+'/ocr/worker.min.js');
for(const file of ['tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm','tesseract-core-relaxedsimd-lstm.wasm.js','tesseract-core-relaxedsimd-lstm.wasm'])await copyFile('node_modules/tesseract.js-core/'+file,root+'/ocr/core/'+file);
for(const lang of ['ara','eng'])await copyFile('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',root+'/ocr/lang/'+lang+'.traineddata.gz');
console.log('OCR / PDF runtime and language files prepared on this site only.');

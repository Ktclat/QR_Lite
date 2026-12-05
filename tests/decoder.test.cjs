const {test}=require('node:test');
const {strict:assert}=require('node:assert');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const jsQR=require('../vendor/jsQR.js');
const decodeQr=require('../decoder.js');
const read=name=>readFileSync(path.join(__dirname,name),'utf8');
function img(name,invert=false) {
  const rows=read(name).trim().split('\n');
  const scale=4, width=rows[0].length*scale, height=rows.length*scale;
  const bytes=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const i=(x+y*width)*4, dark=rows[Math.floor(y/scale)][Math.floor(x/scale)]==='1';
    bytes[i]=bytes[i+1]=bytes[i+2]=dark===invert?255:0;
    bytes[i+3]=255;
  }
  return [bytes,width,height];
}
test('bundled decoder reads Chinese, multiline text, and URLs exactly',()=>{
  assert.equal(jsQR(...img('demo-matrix.txt')).data,read('payload.txt'));
  assert.equal(jsQR(...img('demo-matrix.txt',true),{inversionAttempts:'attemptBoth'}).data,read('payload.txt'));
});
test('decodes script-looking content as plain text without running it',()=>{
  assert.equal(jsQR(...img('text-only-matrix.txt')).data,'javascript:alert("仍然只作为文本")');
});
test('returns no result for a blank image',()=>{
  assert.equal(jsQR(new Uint8ClampedArray(128*128*4).fill(255),128,128),null);
});

test('retries tightly cropped low-contrast QR codes with padding',()=>{
  const rows=read('demo-matrix.txt').trim().split('\n').slice(4,-4).map(r=>r.slice(4,-4));
  const scale=3, width=rows[0].length*scale, height=rows.length*scale;
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=(x+y*width)*4, dark=rows[Math.floor(y/scale)][Math.floor(x/scale)]==='1';
    pixels[i]=pixels[i+1]=pixels[i+2]=dark?114:131;
    pixels[i+3]=255;
  }
  // Force the retry after the initial raw scan, then use the real decoder.
  let calls=0;
  const result=decodeQr(pixels,width,height,(...args)=>++calls===1?null:jsQR(...args));
  assert.ok(calls>=2);
  assert.equal(result,read('payload.txt'));
});

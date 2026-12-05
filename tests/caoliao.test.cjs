const {test}=require('node:test');
const assert=require('node:assert/strict');
const decode=require('../caoliao.js');
const png=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
test('POST sends only the selected PNG to the documented endpoint',async()=>{
  const result=await decode(png,async(url,options)=>{
    assert.equal(url,'https://api.2dcode.biz/v1/read-qr-code');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.deepEqual([...options.body.keys()],['file']);
    assert.equal(options.body.get('file').name,'qrcode.png');
    assert.equal(options.body.get('file').size,png.size);
    return json({code:0,data:{contents:['中文','javascript:alert(1)']}});
  });
  assert.deepEqual(result,{kind:'found',value:'中文\n\njavascript:alert(1)',source:'caoliao',count:2});
});
test('handles no QR and invalid, excessive or unavailable responses',async()=>{
  const cases=[
    [json({code:0,data:{contents:[]}}),'none'],
    [json({code:1,data:{contents:[]}}),'service-error'],
    [json({code:0,data:{contents:[null]}}),'service-error'],
    [json({code:0,data:{contents:['x'.repeat(33000)]}}),'result-too-large'],
    [new Response('x'.repeat(270000)), 'service-error'],
    [new Response('',{status:429}),'service-error']
  ];
  for(const [response,kind] of cases) assert.equal((await decode(png,async()=>response)).kind,kind);
  assert.equal((await decode(png,async()=>{throw Error('network')})).kind,'service-error');
});
test('does not send images which are oversized, empty, or not PNG',async()=>{
  let requests=0;
  const send=async()=>{requests++};
  const huge=new Blob([new Uint8Array(6*1024*1024+1)],{type:'image/png'});
  assert.equal((await decode(huge,send)).kind,'too-large');
  assert.equal((await decode(new Blob([],{type:'image/png'}),send)).kind,'limited');
  assert.equal((await decode(new Blob(['pixels'],{type:'image/jpeg'}),send)).kind,'limited');
  assert.equal(requests,0);
});

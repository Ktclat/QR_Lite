const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const js=readFileSync(path.join(__dirname,'../result.js'),'utf8');
async function page(record, throws=false) {
  const ids=Object.fromEntries(['heading','detail','payload','feedback','copy','response'].map(id=>[id,{
    hidden:true,textContent:'',value:'', addEventListener(_,fn){this.click=fn}, focus(){},select(){this.selected=true}
  }]));
  const writes=[];
  const context=vm.createContext({document:{getElementById:id=>ids[id]},navigator:{clipboard:{async writeText(text){if(throws)throw Error();writes.push(text)}}},
   location:{hash:'#11111111-2222-3333-4444-555555555555'},chrome:{storage:{session:{async get(key){return {[key]:record}}}}}});
  vm.runInContext(js,context);
  await new Promise(resolve=>setImmediate(resolve));
  return {ids,writes};
}
test('shows arbitrary payload literally, and only copies after an explicit click', async()=>{
  const value='<script>alert(1)</script>\njavascript:alert(1)';
  const {ids,writes}=await page({kind:'found',value,createdAt:Date.now()});
  assert.equal(ids.payload.value,value);
  assert.equal(ids.response.hidden,false);
  assert.deepEqual(writes,[]);
  await ids.copy.click();
  assert.deepEqual(writes,[value]);
  assert.equal(ids.feedback.textContent,'已复制。');
});
test('expired results are withheld and clipboard rejection gives manual fallback',async()=>{
  const {ids}=await page({kind:'found',value:'old',createdAt:0});
  assert.equal(ids.heading.textContent,'结果已过期');
  assert.equal(ids.payload.value,'');
  const {ids:fallback}=await page({kind:'found',value:'new',createdAt:Date.now()},true);
  await fallback.copy.click();
  assert.equal(fallback.payload.selected,true);
  assert.match(fallback.feedback.textContent,/Ctrl\+C/);
});

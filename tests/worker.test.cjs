const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../worker.js'),'utf8');
const manifest = require('../manifest.json');
const tab = {id: 1, windowId: 2, index: 3, url: 'https://fixture.test/index'};
const info = {menuItemId: 'read-qr-image', srcUrl: 'https://fixture.test/qr.png'};
const box = {x:0,y:0,w:64,h:64,vw:100,vh:100};
function setup({image = {original:'PNG', box}, after = tab, decode = '文字', secondBox = box, bubble = false, provider = {kind:'found',value:'草料',source:'caoliao',count:1}}={}) {
  let installed, clicked, n = 0;
  const screenshots = [], tabs = [], overlays = [], menus = [], uploads = [], stored = {};
  const ch = {
    runtime:{onInstalled:{addListener(fn){installed=fn}},onMessage:{addListener(){}}, getURL:p=>'chrome-extension://test/'+p},
    contextMenus:{removeAll(fn){fn()},create(value,done){menus.push(value);done()},onClicked:{addListener(fn){clicked=fn}}},
    scripting:{async executeScript({args,target}){
      if(target.documentIds){overlays.push({args,target});return [{result:bubble}]}
      return [{documentId:'first',result:args[1]?image:{box:secondBox}}]
    }},
    tabs:{async query(){return [n++===0?tab:after]},async captureVisibleTab(){screenshots.push(1);return 'SCREENSHOT'},async create(value){tabs.push(value)}},
    storage:{session:{async get(){return stored},async set(value){Object.assign(stored,value)},async remove(){}}}
  };
  const context = vm.createContext({chrome:ch,importScripts(){},displayBubble(){},atob,Blob,decodeWithCaoliao:async blob=>{uploads.push(blob);return provider},console,crypto:{randomUUID:()=> 'one'}});
  vm.runInContext(source, context);
  // Replace only the binary decoder: browser smoke tests cover real image data.
  context.tryDecode=async () => decode;
  return {inspect:(i=info)=>context.inspectImage(i,tab),handle:(i=info)=>context.handleMenu(i,tab),registered:()=>{installed();return menus},clicked:()=>clicked,screenshots,tabs,overlays,uploads,stored};
}
test('uses image-only menu and scoped permissions', () => {
  const menus=setup().registered();
  assert.equal(menus.length,2);
  assert.equal(menus[0].title,'解析二维码');
  assert.equal(menus[1].title,'本地解析二维码');
  for(const m of menus) assert.deepEqual(Array.from(m.contexts),['image']);
  assert.deepEqual(manifest.host_permissions,['https://api.2dcode.biz/*']);
  assert.equal(manifest.content_scripts, undefined);
  assert.match(manifest.content_security_policy.extension_pages, /connect-src https:\/\/api\.2dcode\.biz$/);
});
test('decodes original without screenshot and opens a local result', async () => {
  const t=setup(); await t.handle(); assert.equal(t.screenshots.length,0);
  assert.equal(t.stored['qr-result:one'].value,'文字');
  assert.equal(t.tabs[0].url,'chrome-extension://test/result.html#one');
});
test('only uses screenshot when tab and crop remain unchanged', async () => {
  const allowed=setup({image:{original:null,box}});
  assert.equal((await allowed.inspect()).kind,'found');
  assert.equal(allowed.screenshots.length,1);
  const changed=setup({image:{original:null,box},after:{...tab,id:99}});
  assert.equal((await changed.inspect()).kind,'limited');
  const moved=setup({image:{original:null,box},secondBox:{...box,x:5}});
  assert.equal((await moved.inspect()).kind,'limited');
});
test('does not capture a different frame or accept a non-image scheme',async () => {
  const t=setup({image:{original:null,box}});
  assert.equal((await t.inspect({...info,frameId:1})).kind,'limited');
  assert.equal((await t.inspect({...info,srcUrl:'javascript:alert(1)'})).kind,'limited');
  assert.equal(t.screenshots.length,0);
});

test('shows successful result in the exact source document, with no new tab',async()=>{
  const t=setup({bubble:true}); await t.handle();
  assert.equal(t.overlays.length,1);
  assert.equal(t.overlays[0].target.documentIds[0],'first');
  assert.equal(t.overlays[0].args[0].value,'文字');
  assert.equal(t.tabs.length,0);
  assert.deepEqual(t.stored,{});
});

const cloudInfo={...info,menuItemId:'read-qr-image-caoliao'};
const original={original:'data:image/png;base64,AA==',box};

test('cloud action sends only the original; a protected image falls back locally without upload', async()=>{
  const blocked=setup({image:{original:null,box},bubble:true});
  await blocked.handle(cloudInfo);
  assert.equal(blocked.overlays[0].args[0].source,'local-fallback');
  assert.equal(blocked.overlays[0].args[0].value,'文字');
  assert.equal(blocked.screenshots.length,1);
  assert.equal(blocked.uploads.length,0);
  assert.equal(blocked.tabs.length,0);
  const t=setup({image:original});
  assert.equal((await t.inspect(cloudInfo)).value,'草料');
  assert.equal(t.uploads[0].type,'image/png');
  await t.inspect();
  assert.equal(t.uploads.length,1);
  assert.equal(t.screenshots.length,0);
});

test('first cloud click reads the image and shows the result without a settings page', async()=>{
  const t=setup({image:original,bubble:true});
  await t.handle(cloudInfo);
  assert.equal(t.uploads.length,1);
  assert.equal(t.overlays[0].args[0].value,'草料');
  assert.equal(t.tabs.length,0);
  assert.equal(manifest.options_ui,undefined);
});

test('cloud failure returns the same image local result without taking a screenshot', async()=>{
  const t=setup({image:original,provider:{kind:'service-error',source:'caoliao'}});
  const r=await t.inspect(cloudInfo);
  assert.equal(r.kind,'found');
  assert.equal(r.source,'local-fallback');
  assert.equal(t.screenshots.length,0);
  assert.equal(t.uploads.length,1);
});

test('does not upload screenshots or capture other frames in either menu', async()=>{
  for (const pick of [info,cloudInfo]) {
    const t=setup({image:{original:null,box}});
    assert.equal((await t.inspect({...pick,frameId:4})).kind,'limited');
    assert.equal(t.screenshots.length,0);
    assert.equal(t.uploads.length,0);
  }
});

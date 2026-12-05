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
function setup({image = {original:'PNG', box}, after = tab, decode = '文字', secondBox = box, bubble = false, consent = false}={}) {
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
    storage:{local:{async get(key){return {[key]:consent}}},session:{async get(){return stored},async set(value){Object.assign(stored,value)},async remove(){}}}
  };
  const context = vm.createContext({chrome:ch,importScripts(){},displayBubble(){},atob,Blob,decodeWithCaoliao:async blob=>{uploads.push(blob);return {kind:"found",value:"草料",source:"caoliao",count:1}},console,crypto:{randomUUID:()=> 'one'}});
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

test('cloud sends only original pixels; local mode never calls the provider', async()=>{
  const cloudInfo={...info,menuItemId:'read-qr-image-caoliao'};
  const blocked=setup({image:{original:null,box}});
  assert.equal((await blocked.inspect(cloudInfo)).kind,'limited');
  assert.equal(blocked.screenshots.length,0);
  assert.equal(blocked.uploads.length,0);
  const t=setup({image:{original:'data:image/png;base64,AA==',box}});
  assert.equal((await t.inspect(cloudInfo)).value,'草料');
  assert.equal(t.uploads[0].type,'image/png');
  await t.inspect();
  assert.equal(t.uploads.length,1);
  assert.equal(t.screenshots.length,0);
});

test('the renamed menu opens trusted consent before reading or transmitting any image',async()=>{
  const cloudInfo={...info,menuItemId:'read-qr-image-caoliao'};
  const image={original:'data:image/png;base64,AA==',box};
  const unopened=setup({image});
  await unopened.handle(cloudInfo);
  assert.equal(unopened.uploads.length,0);
  assert.equal(unopened.screenshots.length,0);
  assert.equal(unopened.overlays.length,0);
  assert.equal(unopened.tabs[0].url,'chrome-extension://test/settings.html?first=1');
  const allowed=setup({image, consent:true});
  await allowed.handle(cloudInfo);
  assert.equal(allowed.uploads.length,1);
  assert.equal(allowed.tabs[0].url,'chrome-extension://test/result.html#one');
});

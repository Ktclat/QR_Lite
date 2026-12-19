"""Chromium integration smoke. Run with Playwright and its bundled Chromium installed.

This simulates dispatch at the background handler, not a native menu click.
Loopback host access is injected into a temporary copy for the synthetic event;
capture authorization is similarly supplied by a test-only <all_urls> grant.
The shipped extension does not include either host permissions or test hooks.
"""
import contextlib
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlsplit
import json
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from time import sleep
from playwright.sync_api import Error, sync_playwright

root = Path(__file__).resolve().parent.parent
expected = (root / 'tests/payload.txt').read_text(encoding='utf-8')
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=root))
requests = []
class RemoteImage(SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).query == 'cors=1':
            requests.append((self.headers.get('Origin'), self.headers.get('Cookie'), self.headers.get('Referer')))
        super().do_GET()
    def end_headers(self):
        if urlsplit(self.path).query == 'cors=1':
            self.send_header('Access-Control-Allow-Origin','*')
            self.send_header('Cache-Control','no-store')
        super().end_headers()
other = ThreadingHTTPServer(('127.0.0.1', 0), partial(RemoteImage, directory=root))
for item in (server, other):
    Thread(target=item.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}'
other_url = f'http://127.0.0.1:{other.server_port}/tests/demo-qr.png'

with TemporaryDirectory() as temp, sync_playwright() as p:
    temp = Path(temp)
    def browser(ext, profile):
        return p.chromium.launch_persistent_context(
            user_data_dir=profile, channel="chromium",
            headless=os.getenv('QR_HEADED') != '1', viewport={'width':1000,'height':800},
            ignore_default_args=['--disable-extensions'],
            args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}', '--disable-background-networking', '--enable-unsafe-extension-debugging', '--enable-logging=stderr'])
    print('Playwright bundled Chromium:', p.chromium.executable_path, flush=True)

    def find_worker(context, ext):
        if context.service_workers:
            return context.service_workers[0]
        session = context.browser.new_browser_cdp_session()
        # Running through a pipe makes Extensions.loadUnpacked available.
        loaded = session.send('Extensions.loadUnpacked', {'path':str(ext)})
        print('Loaded extension',loaded,flush=True)
        workers = context.service_workers
        if workers:
            return workers[0]
        try:
            settings = context.new_page()
            settings.goto('chrome-extension://' + loaded['id'] + '/result.html')
            with contextlib.suppress(Exception):
                print('Extension page handshake:',settings.evaluate(
                    """() => Promise.race([
                        chrome.runtime.sendMessage({type:'qr-lite:ready'}),
                        new Promise((_, reject) => setTimeout(
                            () => reject(new Error('No worker handshake within 3 seconds')), 3000))
                    ])"""),flush=True)
            settings.close()
            workers = context.service_workers
            return workers[0] if workers else context.wait_for_event('serviceworker', timeout=12000)
        except Exception:
            diag=context.new_page()
            diag.goto('chrome://extensions')
            try:
                details=diag.evaluate('''async () => {
                    if (!chrome?.developerPrivate?.getExtensionsInfo) return 'Developer details unavailable';
                    return await new Promise(resolve=>chrome.developerPrivate.getExtensionsInfo(
                       {includeDisabled:true,includeTerminated:true},
                       items=>resolve((items??[]).map(x=>({
                         id:x.id,name:x.name,state:x.state,
                         runtimeErrors:x.runtimeErrors,manifestErrors:x.manifestErrors,installWarnings:x.installWarnings
                       })))));
                }''')
                print('Browser extension diagnostics:',json.dumps(details,ensure_ascii=False),flush=True)
            except Exception as exc:
                print('Browser diagnostics unavailable:',str(exc),flush=True)
            print('Browser targets:',json.dumps(session.send('Target.getTargets')),flush=True)
            raise

    def evaluate_at_worker_startup(worker, expression):
        # Playwright's worker handle survives a restart; the next evaluate
        # waits for the new execution context. Only use this for idempotent
        # startup reads or initial test setup, never replay a QR action.
        for attempt in range(3):
            try:
                return worker.evaluate(expression)
            except Error as exc:
                if 'Service worker restarted' not in str(exc) or attempt == 2:
                    raise
                print('Retrying after a Chromium worker startup restart', flush=True)
                sleep(0.25)

    with browser(root, temp / 'unmodified') as installed:
        worker = find_worker(installed, root)
        permissions, menu_api = evaluate_at_worker_startup(
            worker, '() => [chrome.runtime.getManifest().host_permissions, typeof chrome.contextMenus.create]'
        )
        assert permissions == ['https://api.2dcode.biz/*']
        assert menu_api == 'function'
        print('PASS shipped extension service worker loads with only the official API host', flush=True)

    ext = temp / 'integration-ext'
    shutil.copytree(root, ext)
    manifest = json.loads((ext / 'manifest.json').read_text(encoding='utf-8'))
    manifest['host_permissions'] = ['<all_urls>']
    (ext / 'manifest.json').write_text(json.dumps(manifest), encoding='utf-8')

    with browser(ext, temp / 'integration') as context:
        worker = find_worker(context, ext)
        page = context.pages[0]
        page.goto(f'{base}/tests/qr-demo.html')
        snapshots = os.environ.get('QR_SMOKE_OUTPUT')
        cdp = context.new_cdp_session(page)
        def tree(node):
            yield node
            for branch in ('children', 'shadowRoots'):
                for child in node.get(branch, []):
                    yield from tree(child)
        def rendered():
            document=cdp.send('DOM.getDocument', {'depth':-1,'pierce':True})['root']
            return [
                child
                for node in tree(document)
                if node.get('shadowRootType') == 'closed'
                for child in tree(node)
            ]
        evaluate_at_worker_startup(worker, '''() => {
            globalThis.apiPosts = [];
            globalThis.fetch = globalThis.qrSmokeFetch = async (url, opts) => {
                const image = opts.body.get('file');
                const bitmap = await createImageBitmap(image);
                apiPosts.push([String(url), opts.method, opts.credentials, image.type, bitmap.width, bitmap.height]);
                bitmap.close();
                return new Response(JSON.stringify({code:0,data:{contents:['cloud fixture']}}));
            };
        }''')
        def snapshot(suffix=''):
            if snapshots:
                target = Path(snapshots)
                page.screenshot(path=target.with_name(target.stem + suffix + target.suffix))
        def dispatch(src, kind, value=None, online=False, badge=None, posts=0, preview=None, check_copy=False):
            page.locator('#qr').evaluate("""async (img,src)=>{
                img.src=src; await img.decode();
                await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
            }""", src)
            page.bring_to_front()
            before=len(context.pages)
            worker.evaluate("""async ({srcUrl,online})=>{
                const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
                if (!globalThis.qrSmokeFetch || globalThis.fetch !== globalThis.qrSmokeFetch) {
                    throw new Error('Synthetic fetch stub was lost; not dispatching a QR action');
                }
                return handleMenu({menuItemId: online ? 'read-qr-image-caoliao' : 'read-qr-image', srcUrl, frameId:0},tab);
            }""", {'srcUrl':src,'online':online})
            nodes=rendered()
            assert worker.evaluate('apiPosts.length') == posts
            if badge is not None:
                assert any(badge in n['nodeValue'] for n in nodes if n.get('nodeValue')), (badge,[n['nodeValue'] for n in nodes if n.get('nodeValue')])
            assert len(context.pages)==before, 'result fell back to a new tab'
            assert any(n['nodeValue']==kind for n in nodes), str(nodes)[:1200]
            if value is not None:
                field=next(n for n in nodes if n['nodeName']=='TEXTAREA')
                obj=cdp.send('DOM.resolveNode', {'nodeId':field['nodeId']})['object']['objectId']
                payload=cdp.send('Runtime.callFunctionOn', {
                    'objectId':obj,
                    'functionDeclaration':'function(){return this.value}',
                    'returnByValue':True
                })['result']['value']
                assert payload==value,(payload,value)
                assert not any(n['nodeName']=='A' for n in nodes)
                card = next(n for n in nodes if n['nodeName']=='SECTION')
                bounds = cdp.send('DOM.getBoxModel', {'nodeId':card['nodeId']})['model']['border']
                assert min(bounds[::2]) >= 0 and max(bounds[::2]) <= page.viewport_size['width']
                assert min(bounds[1::2]) >= 0 and max(bounds[1::2]) <= page.viewport_size['height']
                if preview is not None:
                    snapshot(preview)
                if check_copy:
                    context.grant_permissions(['clipboard-read', 'clipboard-write'], origin=base)
                    button = next(n for n in nodes if n['nodeName']=='BUTTON'
                                  and any(k.get('nodeValue')=='复制内容' for k in tree(n)))
                    box = cdp.send('DOM.getBoxModel', {'nodeId':button['nodeId']})['model']['border']
                    page.mouse.click((box[0]+box[4])/2, (box[1]+box[5])/2)
                    page.wait_for_function(
                        'async expected => (await navigator.clipboard.readText()) === expected',
                        arg=value, timeout=5000,
                    )
            else:
                assert not any(n['nodeName']=='TEXTAREA' for n in nodes)
            page.keyboard.press('Escape')
            assert not rendered(), 'Escape did not close the bubble'
            print('PASS',src,kind,flush=True)
        # The hosted Windows headless job supplies native-font screenshots.
        # Its clipboard isn't stable; verify exact clipboard text in the Linux job.
        dispatch(base+'/tests/demo-qr.png','已解析二维码',expected,preview='',check_copy=sys.platform != 'win32')
        dispatch(other_url,'已解析二维码',expected)
        dispatch(base+'/tests/text-only-qr.png','已解析二维码','javascript:alert("仍然只作为文本")')
        dispatch(base+'/tests/no-qr.png','没有识别到二维码')
        dispatch(base+'/tests/demo-qr.png','已解析二维码','cloud fixture',online=True,badge='草料解析',posts=1)
        dispatch(other_url+'?cors=1','已解析二维码','cloud fixture',online=True,badge='草料解析',posts=2)
        # Synthetic dispatches are much faster than native clicks. The browser
        # limits captureVisibleTab to two calls per second; prior fixtures can
        # already have consumed that budget.
        page.wait_for_timeout(1050)
        dispatch(other_url,'已解析二维码',expected,online=True,badge='已改用本地识别',posts=2)
        for post in worker.evaluate('apiPosts'):
            assert post[:4]==['https://api.2dcode.biz/v1/read-qr-code','POST','omit','image/png']
            assert post[4:]==[360,360], post
        assert any(origin==base and cookie is None and referer is None for origin,cookie,referer in requests), requests

        page.set_viewport_size({'width':320,'height':560})
        page.emulate_media(color_scheme='dark')
        dispatch(base+'/tests/demo-qr.png','已解析二维码',expected,posts=2,preview='-dark-narrow')
        page.set_viewport_size({'width':1000,'height':800})
        page.emulate_media(color_scheme='light')

        # A browser-internal tab blocks script injection. Keep the permission
        # failure visible via the isolated extension result tab.
        page.goto('chrome://version')
        page.bring_to_front()
        with context.expect_page(timeout=10000) as new_result:
            worker.evaluate("""async srcUrl=>{
                const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
                return handleMenu({menuItemId:'read-qr-image',srcUrl,frameId:0},tab);
            }""", base+'/tests/demo-qr.png')
        view=new_result.value
        view.get_by_role('heading',name='无法读取这张图片').wait_for()
        if snapshots:
            target = Path(snapshots)
            view.screenshot(path=target.with_name(target.stem + '-standalone' + target.suffix))
        print('PASS browser-internal page falls back to the isolated result tab',flush=True)

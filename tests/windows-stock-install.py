"""Windows smoke test: install the published ZIP through stock browsers' real UI."""
import ctypes, http.server, json, os, pathlib, socket, subprocess, threading, time, urllib.parse
import sys

ctypes.windll.shcore.SetProcessDpiAwareness(2)
from PIL import ImageGrab
from playwright.sync_api import sync_playwright
from pywinauto import Desktop, mouse
from pywinauto.keyboard import send_keys

out = pathlib.Path('evidence').resolve()
out.mkdir(exist_ok=True)
temp = pathlib.Path(os.environ['RUNNER_TEMP'])
root = pathlib.Path(sys.argv[1]).resolve()
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
product = os.environ['QR_STOCK_BROWSER']
extension_page = product + '://extensions/'
binary_path = ('Google/Chrome/Application/chrome.exe' if product == 'chrome'
               else 'Microsoft/Edge/Application/msedge.exe')
binary = next(p for k in ['ProgramFiles', 'ProgramFiles(x86)']
              if (p := pathlib.Path(os.environ[k]) / binary_path).exists())
print('Browser executable:', binary, flush=True)
desk = Desktop(backend='uia')
def shot(name):
    ImageGrab.grab(all_screens=True).save(out / (name + '.png'))
def wait(f, limit=15):
    end = time.monotonic() + limit
    while time.monotonic() < end:
        v = f()
        if v:
            return v
        time.sleep(.25)
    raise RuntimeError('UI element or state did not appear: ' + f.__name__)
def read_clip():
    return subprocess.check_output(['pwsh', '-NoProfile', '-Command',
        '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Write((Get-Clipboard -Raw))']).decode('utf-8').replace('\r\n','\n')
def uia(name, kind):
    for w in desk.windows(process=proc.pid, visible_only=True):
        if w.element_info.name == name and w.element_info.control_type == kind:
            return w
        for e in w.descendants(control_type=kind):
            if e.element_info.name == name and e.is_visible() and e.rectangle().width() > 0:
                return e
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):
        super().__init__(*a,directory=str(root/'tests'),**kw)
server = http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    port = sock.getsockname()[1]
url = f'http://127.0.0.1:{port}'
proc = subprocess.Popen([str(binary), '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--force-renderer-accessibility', '--lang=en-US',
    '--start-maximized', '--remote-debugging-address=127.0.0.1', f'--remote-debugging-port={port}',
    f'--user-data-dir={temp / "qr-stock-profile"}', extension_page])
phase = 'foreground'
try:
    window = wait(lambda: next((w for w in desk.windows(process=proc.pid, visible_only=True)
                                if w.class_name().startswith('Chrome_WidgetWin')), None))
    window.set_focus()
    if ctypes.windll.user32.GetForegroundWindow() != window.handle:
        raise RuntimeError('No foreground desktop; not an extension failure')
    shot('01-stock-browser')
    with sync_playwright() as pw:
        browser = pw.chromium.connect_over_cdp(url,timeout=20000)
        phase = 'install via extensions page'
        print('Browser version:', browser.version, flush=True)
        ctx = browser.contexts[0]
        page = next((p for p in ctx.pages if p.url.startswith(extension_page.rstrip('/'))),None) or ctx.new_page()
        if not page.url.startswith(extension_page.rstrip('/')):
            page.goto(extension_page)
        page.bring_to_front()
        if product == 'edge':
            # The runner screenshots establish this exact compact sidebar layout.
            # Match the screen size rather than click on another layout.
            assert ImageGrab.grab(all_screens=True).size == (1024,768)
            mouse.click(coords=(33,120))
            time.sleep(.5)
            shot('01b-extensions-sidebar')
            mouse.click(coords=(281,659))
            time.sleep(.5)
            shot('01c-extensions-developer-mode')
            # The compact layout renders Load unpacked as the first icon.
            # Close the sidebar so it cannot intercept the actual click.
            mouse.click(coords=(33,120))
            time.sleep(.35)
            mouse.move(coords=(780,270))
            time.sleep(.8)
            shot('01d-load-unpacked-icon')
            mouse.click(coords=(780,270))
        else:
            dev = page.locator('#devMode')
            dev.wait_for(timeout=10000)
            if dev.get_attribute('aria-pressed') != 'true' and dev.get_attribute('aria-checked') != 'true':
                dev.click(timeout=10000)
            page.locator('#loadUnpacked').click(timeout=10000,no_wait_after=True)
        folder = wait(lambda: uia('Select Folder','Button'))
        def get_dialog():
            hwnd = ctypes.windll.user32.GetForegroundWindow()
            klass = ctypes.create_unicode_buffer(256)
            ctypes.windll.user32.GetClassNameW(hwnd,klass,256)
            return hwnd if klass.value == '#32770' else None
        dialog = wait(get_dialog)
        shot('02a-folder-before')
        subprocess.run(['pwsh','-NoProfile','-Command','Set-Clipboard -Value $env:QR_PATH'],
                       env={**os.environ,'QR_PATH':str(root)}, check=True)
        assert get_dialog() == dialog, 'Folder dialog not active; not an extension failure'
        send_keys('%d',pause=.2)
        time.sleep(.35)
        assert get_dialog() == dialog
        send_keys('^v{ENTER}',pause=.2)
        time.sleep(1)
        assert get_dialog() == dialog
        shot('02b-folder-at-target')
        wait(lambda: uia('Select Folder','Button')).click_input()
        cdp = browser.new_browser_cdp_session()
        if product == 'edge':
            def worker_id():
                for t in cdp.send('Target.getTargets')['targetInfos']:
                    u = urllib.parse.urlsplit(t['url'])
                    if t['type'] == 'service_worker' and u.scheme == 'chrome-extension' and u.path == '/worker.js':
                        return u.hostname
            ext_id = wait(worker_id)
            assert cdp.send('Target.getTargets')['targetInfos']
        else:
            item = page.locator('extensions-item').filter(has_text='QR Lite')
            item.wait_for(timeout=12000)
            ext_id = item.evaluate("e => e.data?.id || e.id")
        assert len(ext_id) == 32 and all('a' <= c <= 'p' for c in ext_id), ext_id
        result_page = ctx.new_page()
        result_page.goto(f'chrome-extension://{ext_id}/result.html')
        assert result_page.evaluate('chrome.runtime.getManifest().version') == manifest['version']
        result_page.close()
        page.bring_to_front()
        shot('02-loaded')
        print('PASS: unmodified ZIP loaded through browser extensions page',flush=True)

        phase = 'native image menu'
        page.goto(f'http://127.0.0.1:{server.server_port}/qr-demo.html')
        page.locator('#qr').wait_for(timeout=10000)
        page.bring_to_front()
        def open_menu(label, prefix):
            screen = page.locator('#qr').evaluate('''e => {
              const r = e.getBoundingClientRect(), d = devicePixelRatio;
              return [Math.round((screenX+(outerWidth-innerWidth)/2+r.x+r.width/2)*d),
                Math.round((screenY+outerHeight-innerHeight+r.y+r.height/2)*d)];
            }''')
            mouse.click(button='right',coords=tuple(screen))
            time.sleep(.7)
            shot(prefix+'-menu')
            direct = uia(label,'MenuItem')
            if not direct:
                parent = wait(lambda: uia('QR Lite · 二维码右键解析','MenuItem'))
                mid = parent.rectangle().mid_point()
                mouse.move(coords=(mid.x,mid.y))
                direct = wait(lambda: uia(label,'MenuItem'))
            shot(prefix+'-choice')
            direct.click_input()
        open_menu('本地解析二维码','03-local')
        phase = 'result copy and dismiss'
        copy = wait(lambda: uia('复制内容','Button'))
        shot('04-result')
        copy.click_input()
        expected = '本地解析演示\nhttps://example.com/demo\n<二维码内容只是文字>'
        assert wait(lambda: read_clip() == expected), 'Clipboard differed from original three-line payload'
        send_keys('{ESC}')
        assert wait(lambda: uia('复制内容','Button') is None), 'Esc did not close result'
        print('PASS: native local menu, visible copy button, exact clipboard, Esc',flush=True)
except Exception:
    print('Failed phase:', phase, flush=True)
    shot('99-failed-phase')
    raise
finally:
    for w in desk.windows(process=proc.pid, visible_only=True):
        try:
            w.close()
        except Exception:
            pass
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(5)
    server.shutdown()

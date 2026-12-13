/* SPDX-License-Identifier: MIT */
'use strict';

// Serialized by chrome.scripting; keep this function self-contained.
function displayBubble(result, anchor) {
  const key = Symbol.for('qr-lite.active-bubble');
  globalThis[key]?.();
  if (!document.documentElement || innerWidth < 220 || innerHeight < 140) return false;
  const host = document.createElement('div');
  const shadow = host.attachShadow({mode: 'closed'});
  const listeners = new AbortController();
  const signal = listeners.signal;
  const remove = () => {
    listeners.abort();
    host.remove();
    if (globalThis[key] === remove) delete globalThis[key];
  };

  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host{all:initial!important;position:fixed!important;inset:var(--qr-lite-top,10px) auto auto var(--qr-lite-left,10px)!important;margin:0!important;border:0!important;padding:0!important;width:auto!important;height:auto!important;background:transparent!important;z-index:2147483647!important;color-scheme:light dark!important}
      *,*::before,*::after{box-sizing:border-box}
      .card{--surface:#fff;--text:#1e2034;--muted:#585f79;--line:#dbdef0;--field:#f6f7fd;--accent:#473acc;--on:#fff;color-scheme:light dark;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:16px;box-shadow:0 12px 36px #14133544;width:min(354px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;padding:14px 15px;font:14px/1.5 system-ui,sans-serif;text-align:start;direction:ltr}
      @media (prefers-color-scheme:dark){.card{--surface:#202238;--text:#f4f4ff;--muted:#bdc3dd;--line:#3d4262;--field:#16182c;--accent:#b9b3ff;--on:#22194d}}
      header{display:flex;align-items:center;gap:9px}
      .mark{display:grid;place-items:center;width:26px;height:26px;border-radius:7px;background:var(--accent);color:var(--on);font-size:14px;font-weight:700}
      h2{flex:1;font:700 15px/1.3 system-ui,sans-serif;margin:0}
      p{margin:9px 0 0;color:var(--muted);font-size:13px}
      textarea{display:block;width:100%;margin:10px 0 0;padding:8px 9px;border:1px solid var(--line);border-radius:8px;resize:none;background:var(--field);color:var(--text);font:13px/1.4 ui-monospace,monospace}
      .actions{display:flex;align-items:center;gap:8px;margin-top:9px;min-height:28px}
      button{appearance:none;border:0;border-radius:7px;font:650 13px/1.4 system-ui,sans-serif;padding:5px 10px;cursor:pointer;background:var(--accent);color:var(--on)}
      .close{background:transparent;color:var(--muted);padding:2px 7px;font-size:20px}
      .status{color:var(--muted);font-size:12px}
      :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    `);
    shadow.adoptedStyleSheets = [sheet];

    const make = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const card = make('section','card');
    card.setAttribute('role','region');
    card.setAttribute('aria-label','QR Lite 二维码解析结果');
    const head = make('header');
    const mark = make('span','mark','QR');
    mark.setAttribute('aria-hidden','true');
    const found = result.kind === 'found' && typeof result.value === 'string';
    const title = make('h2',null,found ? '已解析二维码' : result.kind === 'none' ? '没有识别到二维码' : result.kind === 'service-error' ? '草料解析暂不可用' : result.kind === 'too-large' || result.kind === 'result-too-large' ? '超出解析大小限制' : '无法读取图片');
    title.setAttribute('role', 'status');
    const close = make('button','close','×');
    close.type = 'button';
    close.setAttribute('aria-label','关闭结果');
    close.addEventListener('click', remove, {signal});
    head.append(mark, title, close);
    card.append(head);

    if (found) {
      const out = make('textarea');
      out.readOnly = true;
      out.spellcheck = false;
      out.dir = 'auto';
      out.rows = result.value.length > 66 || result.value.includes('\n') ? 4 : 2;
      out.setAttribute('aria-label','二维码内容');
      out.value = result.value;
      const actions = make('div','actions');
      const copy = make('button',null,'复制内容');
      copy.type = 'button';
      const status = make('span','status');
      status.setAttribute('role','status');
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(result.value);
          status.textContent = '已复制';
        } catch {
          out.focus();
          out.select();
          let copied = false;
          try { copied = document.execCommand('copy'); } catch {}
          status.textContent = copied ? '已复制' : '请按 Ctrl+C 复制';
        }
      }, {signal});
      actions.append(copy,status);
      if (result.source === 'caoliao') {
        card.append(make('p',null, result.count > 1 ? '草料解析 · 共 ' + result.count + ' 个二维码' : '草料解析 · 链接不自动打开'));
      } else if (result.source === 'local-fallback') {
        card.append(make('p',null, '已改用本地识别'));
      }
      card.append(out,actions);
    } else {
      const hint = result.kind === 'none' ? (result.source === 'local-fallback' ? '原图不能上传，已尝试本地识别。请让整张二维码和白边显示在网页内再试。' : '试试更清晰的原图，保留二维码四周的空白。') :
        result.kind === 'service-error' ? '草料接口未返回可用结果。可稍后再试，或选择本地解析。' :
        result.kind === 'too-large' ? '这张图超出 6 MB 上传限制，没有上传。可选用本地解析。' :
        result.kind === 'result-too-large' ? '草料返回内容过多，未展示截断结果。可以逐个二维码解析。' :
        result.source === 'caoliao' ? '浏览器不允许读取此图片，且不能从页面内识别。没有上传。' :
        '试试在普通网页中单独打开图片原图。';
      card.append(make('p',null,hint));
    }

    shadow.append(card);
    document.documentElement.append(host);
    globalThis[key] = remove;
    if (typeof host.showPopover === 'function') {
      host.popover = 'manual';
      try { host.showPopover(); } catch { host.removeAttribute('popover'); }
    }
    const place = () => {
      const {width,height} = card.getBoundingClientRect();
      if (width < 100 || height < 20 || getComputedStyle(host).position !== 'fixed') return false;
      const clamp = (val, lo, hi) => Math.min(Math.max(lo, val), Math.max(lo, hi));
      const x = anchor ? anchor.x + anchor.w + 10 : (innerWidth - width) / 2;
      const y = anchor ? anchor.y : 18;
      const left = anchor && x + width > innerWidth - 10 ? anchor.x - width - 10 : x;
      host.style.setProperty('--qr-lite-left', Math.round(clamp(left, 10, innerWidth - width - 10)) + 'px', 'important');
      host.style.setProperty('--qr-lite-top', Math.round(clamp(y, 10, innerHeight - height - 10)) + 'px', 'important');
      return true;
    };
    if (!place()) { remove(); return false; }

    document.addEventListener('pointerdown', event => {
      if (!event.composedPath().includes(host)) remove();
    }, {capture: true, signal});
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') remove();
    }, {capture: true, signal});
    window.addEventListener('resize', place, {signal});
    return true;
  } catch {
    remove();
    return false;
  }
}

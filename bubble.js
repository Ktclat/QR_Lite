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
      .card{--surface:#fff;--text:#18181b;--muted:#52525b;--line:#e4e4e7;--field:#f5f5f7;--accent:#5142bc;--on:#fff;--tint:#efedfe;--hover:#f4f4f6;color-scheme:light dark;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:15px;box-shadow:0 12px 28px #18172522,0 2px 6px #18172512;width:min(352px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;padding:14px;font:14px/1.5 system-ui,sans-serif;text-align:start;direction:ltr}
      @media(prefers-color-scheme:dark){.card{--surface:#202027;--text:#fafafa;--muted:#c4c4ce;--line:#41414b;--field:#17171d;--accent:#bcb3ff;--on:#20183b;--tint:#342c51;--hover:#303039;box-shadow:0 12px 30px #0006,0 2px 8px #0005}}
      header{display:grid;grid-template-columns:34px minmax(0,1fr) 32px;align-items:center;gap:10px}
      .mark{display:grid;place-items:center;width:34px;height:34px;border-radius:9px;background:var(--tint);color:var(--accent)}
      h2{font:700 14px/1.35 system-ui,sans-serif;margin:0;overflow-wrap:anywhere}
      .label{margin:2px 0 0;color:var(--muted);font-size:11px;line-height:1.4}
      .hint{margin:11px 0 0;color:var(--muted);font-size:13px;overflow-wrap:anywhere}
      textarea{display:block;width:100%;margin:12px 0 0;padding:9px 10px;border:1px solid var(--line);border-radius:9px;resize:none;background:var(--field);color:var(--text);font:13px/1.5 ui-monospace,monospace;min-height:40px}
      .actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:10px}
      button{appearance:none;border:0;border-radius:8px;font:650 13px/1.4 system-ui,sans-serif;cursor:pointer}
      .copy{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:6px 11px;background:var(--accent);color:var(--on)}
      .copy:hover{filter:brightness(.92)}
      .close{display:grid;place-items:center;width:32px;height:32px;padding:0;background:transparent;color:var(--muted)}
      .close:hover{background:var(--hover);color:var(--text)}
      .status{flex:1;color:var(--muted);font-size:12px}
      .status:empty{display:none}
      @media(forced-colors:active){.copy,.close{border:1px solid ButtonText}}
      :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
    `);
    shadow.adoptedStyleSheets = [sheet];

    const make = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const icon = path => {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '16');
      svg.setAttribute('height', '16');
      svg.setAttribute('aria-hidden', 'true');
      const stroke = document.createElementNS(ns, 'path');
      stroke.setAttribute('d', path);
      stroke.setAttribute('fill', 'none');
      stroke.setAttribute('stroke', 'currentColor');
      stroke.setAttribute('stroke-width', '1.7');
      stroke.setAttribute('stroke-linecap', 'round');
      stroke.setAttribute('stroke-linejoin', 'round');
      svg.append(stroke);
      return svg;
    };
    const card = make('section','card');
    card.setAttribute('role','region');
    card.setAttribute('aria-label','QR Lite 二维码解析结果');
    const head = make('header');
    const mark = make('span','mark');
    mark.append(icon('M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m5-3h8'));
    const found = result.kind === 'found' && typeof result.value === 'string';
    const title = make('h2',null,found ? '已解析二维码' : result.kind === 'none' ? '没有识别到二维码' : result.kind === 'service-error' ? '草料解析暂不可用' : result.kind === 'too-large' || result.kind === 'result-too-large' ? '超出解析大小限制' : '无法读取图片');
    title.setAttribute('role', 'status');
    const heading = make('div');
    const source = found && result.source === 'caoliao'
      ? (result.count > 1 ? '草料解析 · 共 ' + result.count + ' 个二维码' : '草料解析')
      : found && result.source === 'local-fallback' ? '已改用本地识别'
      : found ? '本地解析' : 'QR Lite';
    heading.append(title, make('p','label',source));
    const close = make('button','close');
    close.append(icon('m6 6 12 12M18 6 6 18'));
    close.type = 'button';
    close.setAttribute('aria-label','关闭结果');
    close.addEventListener('click', remove, {signal});
    head.append(mark, heading, close);
    card.append(head);

    if (found) {
      const out = make('textarea');
      out.readOnly = true;
      out.spellcheck = false;
      out.dir = 'auto';
      out.rows = result.value.includes('\n') ? Math.min(5,result.value.split('\n').length) : result.value.length > 90 ? 3 : result.value.length > 34 ? 2 : 1;
      out.setAttribute('aria-label','二维码内容');
      out.value = result.value;
      const actions = make('div','actions');
      const copy = make('button','copy');
      copy.append(icon('M8 8h11v12H8zM5 16H4V4h11v1'), make('span',null,'复制内容'));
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
      actions.append(status,copy);
      card.append(out,actions);
    } else {
      const hint = result.kind === 'none' ? (result.source === 'local-fallback' ? '已尝试本地识别。请让整张二维码和白边显示在网页内再试。' : '试试更清晰的原图，保留二维码四周的空白。') :
        result.kind === 'service-error' ? '草料接口未返回可用结果。可稍后再试，或选择本地解析。' :
        result.kind === 'too-large' ? '这张图超出 6 MB 上传限制，没有上传。可选用本地解析。' :
        result.kind === 'result-too-large' ? '草料返回内容过多，未展示截断结果。可以逐个二维码解析。' :
        result.source === 'caoliao' ? '浏览器不允许读取此图片，且不能从页面内识别。没有上传。' :
        '试试在普通网页中单独打开图片原图。';
      card.append(make('p','hint',hint));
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
      const gap = 10;
      let x = (innerWidth - width) / 2, y = 18;
      if (anchor) {
        const right = anchor.x + anchor.w + gap;
        const left = anchor.x - width - gap;
        if (right + width <= innerWidth - gap || left >= gap) {
          x = right + width <= innerWidth - gap ? right : left;
          y = anchor.y;
        } else {
          x = anchor.x + (anchor.w - width) / 2;
          const below = anchor.y + anchor.h + gap;
          const belowRoom = innerHeight - gap - below;
          const aboveRoom = anchor.y - 2 * gap;
          y = belowRoom >= height || belowRoom >= aboveRoom
            ? below : anchor.y - gap - height;
        }
      }
      host.style.setProperty('--qr-lite-left', Math.round(clamp(x, gap, innerWidth - width - gap)) + 'px', 'important');
      host.style.setProperty('--qr-lite-top', Math.round(clamp(y, gap, innerHeight - height - gap)) + 'px', 'important');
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

/* SPDX-License-Identifier: MIT */
'use strict';
importScripts('vendor/jsQR.js', 'decoder.js', 'bubble.js', 'caoliao.js');

const MENU = 'read-qr-image';
const CLOUD_MENU = 'read-qr-image-caoliao';
const CLOUD_CONSENT = 'caoliaoEnabled';
const TTL = 10 * 60 * 1000;
const PREFIX = 'qr-result:';
const LIMITED = {kind: 'limited'};
const NONE = {kind: 'none'};
const MAX_SIDE = 1800;
const MAX_DECODED = 8192;

chrome.runtime.onInstalled.addListener(() => {
  // onInstalled also fires on updates. Register a single item each time.
  chrome.contextMenus.removeAll(() => {
    if (chrome.runtime.lastError) {
      console.error('Could not refresh the QR menu.');
      return;
    }
    for (const [id, title] of [[CLOUD_MENU, '解析二维码'], [MENU, '本地解析二维码']]) {
      chrome.contextMenus.create({id, title, contexts: ['image']}, () => {
        if (chrome.runtime.lastError) console.error('Could not register a QR menu.');
      });
    }
  });
});

// An extension page can check whether the background worker is reachable.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id === chrome.runtime.id &&
      sender.url === chrome.runtime.getURL('settings.html') &&
      message?.type === 'qr-lite:ready') reply({ready:true});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (![MENU, CLOUD_MENU].includes(info.menuItemId) || !Number.isInteger(tab?.id)) return;
  void handleMenu(info, tab).catch(() => console.error('Could not display the QR result.'));
});

async function handleMenu(info, tab) {
  if (info.menuItemId === CLOUD_MENU) {
    const settings = await chrome.storage.local.get(CLOUD_CONSENT);
    if (settings[CLOUD_CONSENT] !== true) {
      // The consent page is an extension page, not hosted or influenced by
      // the image's website. No image is read, staged or sent at this step.
      await chrome.tabs.create({
        windowId: tab.windowId, index: tab.index + 1,
        url: chrome.runtime.getURL('settings.html') + '?first=1'
      });
      return;
    }
  }
  let inspection;
  try {
    inspection = await inspectImage(info, tab);
  } catch {
    inspection = info.menuItemId === CLOUD_MENU ? {...LIMITED, source:'caoliao'} : LIMITED;
  }
  const {documentId, box, ...result} = inspection;
  // Pin injection to the document that was read, never a replacement page.
  if (documentId) {
    try {
      const [current] = await chrome.tabs.query({active: true, windowId: tab.windowId});
      if (matchesActive(tab, current)) {
        const [injection] = await chrome.scripting.executeScript({
          target: {tabId: tab.id, documentIds: [documentId]},
          func: displayBubble, args: [result, box ?? null]
        });
        if (injection?.result === true) return;
      }
    } catch { /* Browser-internal pages and restricted frames use the result tab. */ }
  }
  await showResult(result, tab);
}

function matchesActive(tab, current) {
  return current?.id === tab.id && (!tab.url || current.url === tab.url);
}

async function inspectImage(info, tab) {
  const cloud = info.menuItemId === CLOUD_MENU;
  const limited = cloud ? {...LIMITED, source:'caoliao'} : LIMITED;
  if (typeof info.srcUrl !== 'string' || !/^(?:https?:|data:image\/|blob:|file:)/i.test(info.srcUrl)) {
    return limited;
  }

  const frameId = Number.isInteger(info.frameId) ? info.frameId : 0;
  const [injection] = await chrome.scripting.executeScript({
    target: {tabId: tab.id, frameIds: [frameId]},
    func: collectImage, args: [info.srcUrl, true, MAX_SIDE]
  });
  const image = injection?.result;
  const location = {documentId: injection?.documentId, box: image?.box};
  if (!image) return {...limited, ...location};
  if (cloud) {
    // Never send a tab screenshot, source URL, or protected page content.
    if (!image.original) return {...limited, ...location};
    const result = await decodeWithCaoliao(pngBlob(image.original));
    return {...result, ...location};
  }

  if (image.original) {
    const value = await tryDecode(image.original);
    if (value !== null) return {kind: 'found', value, ...location};
  }

  // A cross-origin image can taint a canvas. Use its visible pixels without
  // fetching the image or asking for access to every website.
  if (frameId !== 0 || !image.box) return {...(image.original ? NONE : LIMITED), ...location};
  const [active] = await chrome.tabs.query({active: true, windowId: tab.windowId});
  if (!matchesActive(tab, active)) return LIMITED;
  const shot = await chrome.tabs.captureVisibleTab(tab.windowId, {format: 'png'});
  const [after] = await chrome.tabs.query({active: true, windowId: tab.windowId});
  if (!matchesActive(tab, after)) return LIMITED;
  const [recheck] = await chrome.scripting.executeScript({
    target: {tabId: tab.id, frameIds: [frameId]},
    func: collectImage, args: [info.srcUrl, false, MAX_SIDE]
  });
  if (recheck?.documentId !== injection.documentId ||
      JSON.stringify(recheck?.result?.box) !== JSON.stringify(image.box)) return LIMITED;
  const value = await tryDecode(shot, image.box);
  return value !== null ? {kind: 'found', value, ...location} : {...NONE, ...location};
}

// Runs on demand in an isolated script world, not as a persistent content script.
function collectImage(src, includeOriginal, maxSide) {
  const list = Array.from(document.images);
  // Include open shadow roots, e.g. images within web components.
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    const root = walker.currentNode.shadowRoot;
    if (root) {
      list.push(...root.querySelectorAll('img'));
      let queue = [...root.querySelectorAll('*')];
      while (queue.length) {
        const sub = queue.pop().shadowRoot;
        if (sub) {
          list.push(...sub.querySelectorAll('img'));
          queue = queue.concat(Array.from(sub.querySelectorAll('*')));
        }
      }
    }
  }
  const matches = list.filter(img => img.complete && img.naturalWidth > 0 &&
    (img.currentSrc || img.src) === src);
  if (!matches.length) return null;
  const viewport = window.visualViewport;
  const boxWidth = innerWidth, boxHeight = innerHeight;
  let box = null;
  if (!viewport || (viewport.scale === 1 && !viewport.offsetLeft && !viewport.offsetTop)) {
    const boxes = matches.flatMap(img => {
      const r = img.getBoundingClientRect();
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      const w = Math.min(boxWidth, r.right) - x, h = Math.min(boxHeight, r.bottom) - y;
      if (w < 24 || h < 24 || getComputedStyle(img).visibility !== 'visible') return [];
      const hit = img.getRootNode().elementFromPoint(x + w / 2, y + h / 2);
      return hit === img ? [{x, y, w, h, vw: boxWidth, vh: boxHeight}] : [];
    });
    if (boxes.length === 1) box = boxes[0];
  }
  let original = null;
  if (includeOriginal) {
    // A picture/srcset may set .src to a fallback different from what was clicked.
    // Only attempt originals whose actual loaded resource matches the click.
    for (const img of matches.slice(0, 3)) {
      try {
        const ratio = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * ratio));
        c.height = Math.max(1, Math.round(img.naturalHeight * ratio));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        original = c.toDataURL('image/png');
        break;
      } catch { /* A tainted canvas intentionally falls back to visible pixels. */ }
    }
  }
  return {original, box};
}

function pngBlob(data) {
  const prefix = 'data:image/png;base64,';
  if (typeof data !== 'string' || !data.startsWith(prefix)) throw new Error('Expected image pixels');
  const decoded = atob(data.slice(prefix.length));
  const bytes = Uint8Array.from(decoded, c => c.charCodeAt(0));
  return new Blob([bytes], {type: 'image/png'});
}

async function tryDecode(data, box) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(pngBlob(data));
    const sw = bitmap.width, sh = bitmap.height;
    const x = box ? Math.max(0, Math.ceil(box.x * sw / box.vw)) : 0;
    const y = box ? Math.max(0, Math.ceil(box.y * sh / box.vh)) : 0;
    const w = box ? Math.min(sw - x, Math.floor((box.x + box.w) * sw / box.vw) - x) : sw;
    const h = box ? Math.min(sh - y, Math.floor((box.y + box.h) * sh / box.vh) - y) : sh;
    if (!(w > 0 && h > 0)) return null;
    // Decode the exact crop only. The full screenshot is never persisted.
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, x, y, w, h, 0, 0, canvas.width, canvas.height);
    const {data: pixels} = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = decodeQr(pixels, canvas.width, canvas.height);
    return typeof result === 'string' && result.length <= MAX_DECODED ? result : null;
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

async function showResult(result, tab) {
  const now = Date.now();
  const entries = Object.entries(await chrome.storage.session.get(null));
  const old = entries.filter(([k]) => k.startsWith(PREFIX))
    .sort((a, b) => b[1].createdAt - a[1].createdAt);
  const drop = old.filter(([, entry], index) => index >= 7 || now - entry.createdAt > TTL);
  if (drop.length) await chrome.storage.session.remove(drop.map(([k]) => k));
  const token = crypto.randomUUID();
  await chrome.storage.session.set({[PREFIX + token]: {...result, createdAt: now}});
  await chrome.tabs.create({
    windowId: tab.windowId,
    index: tab.index + 1,
    url: chrome.runtime.getURL('result.html') + '#' + token
  });
}

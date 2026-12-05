/* SPDX-License-Identifier: MIT */
'use strict';

const CAOLIAO_ENDPOINT = 'https://api.2dcode.biz/v1/read-qr-code';
const MAX_CLOUD_IMAGE = 6 * 1024 * 1024;
const MAX_CLOUD_JSON = 256 * 1024;

async function readBoundedJson(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing response body');
  const utf8 = new TextDecoder('utf-8', {fatal: true});
  let length = 0, json = '';
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) return JSON.parse(json + utf8.decode());
      length += value.byteLength;
      if (length > MAX_CLOUD_JSON) throw new Error('Response too large');
      json += utf8.decode(value, {stream: true});
    }
  } finally {
    try { await reader.cancel(); } catch {}
  }
}

async function decodeWithCaoliao(image, send = fetch) {
  const source = 'caoliao';
  if (!image || image.type !== 'image/png' || image.size === 0) return {kind:'limited', source};
  if (image.size > MAX_CLOUD_IMAGE) return {kind:'too-large', source};

  const form = new FormData();
  // Use a fixed name. Do not disclose the source URL, page cookies, or file name.
  form.append('file', image, 'qrcode.png');
  try {
    const response = await send(CAOLIAO_ENDPOINT, {
      method:'POST', body:form, credentials:'omit', redirect:'error',
      referrerPolicy:'no-referrer', cache:'no-store', signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) return {kind:'service-error', source};
    const body = await readBoundedJson(response);
    const contents = body?.data?.contents;
    if (body?.code !== 0 || !Array.isArray(contents) ||
        !contents.every(value => typeof value === 'string')) return {kind:'service-error', source};
    if (!contents.length) return {kind:'none', source};
    const value = contents.join('\n\n');
    if (contents.length > 32 || value.length > 32768) return {kind:'result-too-large', source};
    return {kind:'found', value, count:contents.length, source};
  } catch {
    return {kind:'service-error', source};
  }
}

if (typeof module === 'object' && module.exports) module.exports = decodeWithCaoliao;

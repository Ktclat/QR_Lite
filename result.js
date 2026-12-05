/* SPDX-License-Identifier: MIT */
'use strict';

const heading = document.getElementById('heading');
const detail = document.getElementById('detail');
const payload = document.getElementById('payload');
const feedback = document.getElementById('feedback');

document.getElementById('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(payload.value);
    feedback.textContent = '已复制。';
  } catch {
    payload.focus();
    payload.select();
    feedback.textContent = '请按 Ctrl+C 手动复制。';
  }
});

async function render() {
  const token = location.hash.slice(1);
  const key = 'qr-result:' + token;
  const record = /^[0-9a-f-]{36}$/.test(token) ?
    (await chrome.storage.session.get(key))[key] : undefined;
  if (!record || Date.now() - record.createdAt > 10 * 60 * 1000) {
    heading.textContent = '结果已过期';
    detail.textContent = '请回到原网页，重新右键解析图片。';
    return;
  }
  if (record.kind === 'found' && typeof record.value === 'string') {
    heading.textContent = '已解析二维码';
    detail.textContent = '结果按纯文本展示。若内容是链接，请先确认来源。';
    payload.value = record.value;
    document.getElementById('response').hidden = false;
  } else if (record.kind === 'none') {
    heading.textContent = '没有识别到二维码';
    detail.textContent = '请试试更清晰的原图，或让整张二维码和白边完整显示后再解析。';
  } else {
    heading.textContent = '无法读取这张图片';
    detail.textContent = '请尝试在普通网页中打开图片原图。受限浏览器页面、部分嵌入页面或被遮挡的图片可能无法读取。';
  }
}

void render().catch(() => {
  heading.textContent = '无法读取结果';
  detail.textContent = '请回到原网页重新解析。';
});

/* SPDX-License-Identifier: MIT */
'use strict';

const key = 'caoliaoEnabled';
const toggle = document.getElementById('toggle');
const feedback = document.getElementById('feedback');
let enabled = false;

function refresh() {
  toggle.textContent = enabled ? '关闭草料在线解析' : '同意并开启';
  toggle.disabled = false;
}

toggle.addEventListener('click', async () => {
  toggle.disabled = true;
  try {
    await chrome.storage.local.set({[key]: !enabled});
    enabled = !enabled;
    feedback.textContent = enabled ?
      '已开启。回到原网页，再右键点击「解析二维码」即可。' :
      '已关闭。仍可使用「本地解析二维码」。';
  } catch {
    feedback.textContent = '设置保存失败，请重试。';
  }
  refresh();
});

document.getElementById('close').addEventListener('click', async () => {
  const tab = await chrome.tabs.getCurrent();
  if (Number.isInteger(tab?.id)) await chrome.tabs.remove(tab.id);
});

void chrome.storage.local.get(key).then(record => {
  enabled = record[key] === true;
  refresh();
}, () => {
  feedback.textContent = '暂时无法读取设置，请重新打开此页。';
});

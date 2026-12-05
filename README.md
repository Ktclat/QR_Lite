# QR Lite · 二维码右键解析

开源的 Chrome / Edge 浏览器扩展。右键网页中的二维码图片，在 **QR Lite** 菜单里选择：

- **解析二维码**：调用[草料二维码公开解码 API](https://cli.im/open-api/qrcode-api/read-qr-code.html)。首次使用先在扩展页面同意开启，再回到网页右键解析；之后直接显示结果。需要联网，不需要草料账号。
- **本地解析二维码**：用内置 jsQR 解码，适合登录码、支付码、私人文件等敏感内容。

通常在原网页图片旁显示气泡，可复制内容。按 Esc、点击气泡外或点关闭按钮即可收起。受限页面使用独立结果页。二维码里的链接只显示为文本，不自动打开。

## 在 Windows 上安装

1. 打开 [GitHub Actions](https://github.com/Ktclat/QR_Lite/actions/workflows/test.yml)，在成功运行的「Package extension」任务对应的 Artifacts 中下载 `QR_Lite-<版本>`，再解压其中的 `QR_Lite-<版本>.zip`。也可以直接下载源码 ZIP 并解压。
2. 打开 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions`。
3. 开启「开发者模式」，点击「加载已解压的扩展程序」，选择直接包含 `manifest.json` 的目录。安装后不要移动目录。
4. 从 0.2.0 升级时，到扩展管理页重载。新版新增了对草料 API 域名的访问权限。
5. 想先试用，可打开包内 `tests/qr-demo.html`。浏览器打开这个文件前，在扩展详情页开启「允许访问文件网址」。普通网页不用开启。

## 图片与隐私

- 点本地选项不会联网。解码失败时会尝试补白边、提高对比度；部分跨站图片会使用只在内存裁切的可见区截图。
- 已同意开启且点「解析二维码」才会向 `https://api.2dcode.biz/v1/read-qr-code` 发请求。发送的是所选图片重新编码后的 PNG（不超过 6 MiB），不发送网页地址、原图 URL、图片文件名、Cookies 或标签页截图。不保证草料不保留收到的图片；敏感二维码请选本地。
- 跨站图片若无法安全读取原图，**不会上传截图代替**。可单独在标签页打开原图后重试，或者使用本地解析。一张图里有多个码时，草料模式会显示返回的多个结果。
- 没有常驻页面脚本。除草料 API 域名外不申请网站访问范围。后台只在你选择右键菜单后读取当前页；不会因本地识别失败而自动上传。可随时从扩展管理页的「扩展程序选项」关闭草料在线解析。
- 无法直接识别视频、CSS 背景和 Canvas。独立结果页会暂存结果于浏览器会话内存，十分钟后重新打开结果页不会再显示旧内容。气泡关闭后不保存。QR Lite 是独立扩展，不是草料官方扩展。

## 开发与许可证

安装不需要编译。每次推送到 `main` 都会在单元测试通过后打包 ZIP 和 SHA-256 校验文件；也可从 Actions 手动运行。浏览器回归独立报告，不把「打包成功」当成「浏览器验证通过」。运行 `node --test tests/*.test.cjs` 执行单元测试。浏览器回归可在安装 Python Playwright 和 Chromium 后运行 `python tests/browser-smoke.py`；它模拟右键事件并检查实际浏览器里的气泡，不等同于在 Windows 上实点菜单。

项目使用 [MIT 许可证](LICENSE)。内置的 [jsQR 1.4.0](https://github.com/cozmo/jsQR/tree/v1.4.0) 使用 Apache-2.0，见 `vendor/jsQR.LICENSE`。未复制或嵌入草料网页代码，云端解析只使用其公开 API。

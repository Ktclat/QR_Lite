# QR Lite

Chrome / Edge 桌面扩展。右键网页中的二维码图片，选择 **QR Lite → 解析二维码**，即可在页面内查看并复制结果。二维码里的链接不会自动打开。

## 安装与升级

1. 打开 [GitHub Actions](https://github.com/Ktclat/QR_Lite/actions/workflows/test.yml?query=branch%3Amain)，在 `main` 最新成功运行的 **Artifacts** 中下载 `QR_Lite-<版本>.zip`。
2. 将 ZIP **解压一次**到固定位置。打开 `chrome://extensions` 或 `edge://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」。
3. 选择**直接包含 `manifest.json` 的文件夹**，不要选择 ZIP 文件。

**升级：** ZIP 安装版不会自动更新。将新版解压后的文件覆盖到**原安装目录**，再点原 QR Lite 卡片上的「重新加载」。不要移动或改名原目录，也不要再次加载新版目录，以免出现两个副本。

## 解析与隐私

- **解析二维码**：将所选图片发送给[草料二维码](https://cli.im/open-api/qrcode-api/read-qr-code.html)识别。无法读取原图时改用本地解析，不上传网页截图。
- **本地解析二维码**：在浏览器内识别，不上传图片。登录码、支付码等敏感内容建议用这项。

不直接识别 视频、CSS 背景或 Canvas。部分受限页面会在独立结果页显示。QR Lite 不是草料官方扩展。

## 开发与许可证

运行 `node --test tests/*.test.cjs` 执行单元测试。项目采用 [MIT](LICENSE) 许可证；内置 jsQR 采用 [Apache-2.0](vendor/jsQR.LICENSE)。

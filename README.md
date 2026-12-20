# QR Lite

Chrome / Edge 桌面扩展。右键网页中的二维码图片，选择 **QR Lite → 解析二维码**，即可在页面内查看并复制结果。二维码里的链接不会自动打开。

## 安装与升级

1. 打开 [GitHub Actions](https://github.com/Ktclat/QR_Lite/actions/workflows/test.yml?query=branch%3Amain)，在 `main` 最新成功运行的 **Artifacts** 中下载 `QR_Lite-<版本>.zip`。
2. 将 ZIP **解压一次**到固定位置。打开 `chrome://extensions` 或 `edge://extensions`，启用「开发者模式」，点击「加载已解压的扩展程序」。
3. 选择**直接包含 `manifest.json` 的文件夹**，不要选择 ZIP 文件。

**升级：** ZIP 版不会自动更新。在扩展管理页核对原卡片使用的目录，把新版文件覆盖到**原安装目录**，然后点同一张卡片的「重新加载」。不要再点「加载已解压的扩展程序」。没有固定 ID 的解包扩展会因目录不同而装成两份，不会随浏览器账号同步。如果已有两份，先在扩展管理页确认要保留的卡片和目录，再手动移除另一份。

<details>
<summary>可选：Windows 原地升级工具</summary>

从同一次 Actions 运行下载 `Update-QR-Lite.ps1` 和 ZIP，使用运行摘要中的 ZIP SHA-256。在下载目录打开 PowerShell，替换下面的目录和校验值：

```powershell
& ".\Update-QR-Lite.ps1" -InstallDir "C:\扩展\QR Lite" -ZipPath ".\QR_Lite-0.3.6.zip" -Sha256 "填写 Actions 摘要中的 SHA-256"
```

工具核对 ZIP、保留原目录路径，并把旧文件备份在相邻目录。成功后仍需点原卡片的「重新加载」。若策略不允许运行脚本，使用上面的手动升级，不要更改安全策略。

</details>

## 解析与隐私

- **解析二维码**：将所选图片发送给[草料二维码](https://cli.im/open-api/qrcode-api/read-qr-code.html)识别。无法读取原图时改用本地解析，不上传网页截图。
- **本地解析二维码**：在浏览器内识别，不上传图片。登录码、支付码等敏感内容建议用这项。

不直接识别视频、CSS 背景或 Canvas。部分受限页面会在独立结果页显示。QR Lite 不是草料官方扩展。[完整隐私说明](https://github.com/Ktclat/QR_Lite/blob/main/PRIVACY.md)。

## 开发与许可证

运行 `node --test tests/*.test.cjs` 执行单元测试。项目自有内容采用 [MITNC-1.0](LICENSE)；内置 jsQR 采用 [Apache-2.0](vendor/jsQR.LICENSE)。

本仓库中 Ktclat 有权重新授权的原创内容，自本次变更起采用 [MITNC-1.0](LICENSE)（MIT + NO CLAUDE，排除 Anthropic 及其相关方，不是 OSI 开源许可证）。第三方内容仍适用各自原许可；已按 MIT 发布的历史版本不受影响。

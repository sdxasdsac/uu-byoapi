# UU 模拟器 · 自接 API（自带密钥版）

针对 `https://uu.yonsai.cn/`（UU 模拟器 / UU Game）的 **自接 API** 用户脚本与可选本地代理版。

- 用你自己的 OpenAI 兼容 **API Key、Base URL、模型 ID** 游玩
- 走官方 `bring_own` 模式，由你的 API 网关余额付费，**不扣平台 UU 币对话费**
- 左下角面板一键配置、拉取模型列表、查询中转站余额、停用/清除密钥

在线安装页（GitHub Pages）：<https://sdxasdsac.github.io/uu-byoapi/>

直接安装脚本：<https://sdxasdsac.github.io/uu-byoapi/uu-byoapi.user.js>

安卓 APK 下载：<https://sdxasdsac.github.io/uu-byoapi/uu-byoapi-android.apk>

## 目录

| 路径 | 说明 |
| --- | --- |
| [`docs/index.html`](docs/index.html) | GitHub Pages 首页：安装按钮与使用说明 |
| [`docs/uu-byoapi-android.apk`](docs/uu-byoapi-android.apk) | 安卓 App 安装包（约 62 KB，Android 7.0+） |
| [`docs/uu-byoapi.user.js`](docs/uu-byoapi.user.js) | Pages 托管的用户脚本安装文件 |
| [`android/`](android/) | 安卓 App 完整源码（Java + WebView，不依赖第三方库） |
| [`uu-byoapi/uu-byoapi.user.js`](uu-byoapi/uu-byoapi.user.js) | 用户脚本源码（与 docs 版本一致） |
| [`uu-byoapi/server.js`](uu-byoapi/server.js) | 零依赖本地代理版（端口 8788） |
| [`uu-byoapi/README.md`](uu-byoapi/README.md) | 详细使用说明、官方规则与安全提示 |
| [`uu-byoapi/test/`](uu-byoapi/test/) | 单元测试与代理集成测试 |
| [`.github/workflows/pages.yml`](.github/workflows/pages.yml) | 推送 `main` 后自动部署 `docs/` 到 GitHub Pages |

## 安卓手机（推荐，不用装扩展）

1. 手机打开 <https://sdxasdsac.github.io/uu-byoapi/> 或直接下载 <https://sdxasdsac.github.io/uu-byoapi/uu-byoapi-android.apk>。
2. 点击安装 APK；系统提示「未知来源」时，允许浏览器/文件管理器安装。
3. 打开桌面上的「UU自接API」（紫色钥匙图标，包名 `com.sdxasdsac.uubyoapi`，支持 Android 7.0+）。
4. App 内置 WebView 会自动打开 `https://uu.yonsai.cn/`，登录后点左下角「自接 API」徽标填写 Key / Base URL / 模型 ID，保存并启用。
5. 配置保存在 App 自己的 WebView 存储里，下次打开仍在；卸载 App 或清除应用数据会一并清除。

App 只申请 `INTERNET` 权限；支持返回键、文件选择器上传图片、Cookie 持久化，第三方链接交给系统浏览器。

## 用户脚本使用方式

1. 安装 Tampermonkey / Violentmonkey。
2. 打开 <https://sdxasdsac.github.io/uu-byoapi/>，点「安装用户脚本」。
3. 登录 <https://uu.yonsai.cn/>，点左下角「自接 API」徽标，填写 Key / Base URL / 模型 ID，保存并启用。

详细说明见 [`uu-byoapi/README.md`](uu-byoapi/README.md)。

## 本地代理版

```powershell
git clone https://github.com/sdxasdsac/uu-byoapi.git
cd uu-byoapi/uu-byoapi
node server.js
# 浏览器打开 http://127.0.0.1:8788 并登录，左下角出现「自接 API」徽标
```

GitHub Pages 只托管静态页面和脚本，不能运行 Node 反向代理；代理版需在本地运行。

## 官方规则与边界

- 使用自接 API 时剧情对话由你的接口生成，**不扣平台 UU 币**，费用由你的 API 网关余额承担。
- 每部公开剧本可 **免费试玩 20 个 AI 回合**；之后按官方规则一次性解锁（常规/同人 1000 UU 币，签约原创 1000～6000 UU 币买断价）。
- **主创作者游玩自己的作品无需付费解锁，也没有试玩回合限制。**
- 试玩次数与解锁状态由服务器判定。本脚本只负责配置并强制启用官方自接 API 模式、补请求头，不伪造服务器解锁或生成结果。
- API Key 仅保存在本机浏览器 localStorage，并随游玩请求发送给 UU 官方网关；请使用可信 API 网关，公共电脑上使用后点「清除密钥」。

## 测试

```powershell
cd uu-byoapi
node test/run.js
```

非官方项目，与 UU 模拟器官方无关。脚本仅供学习与个人使用。

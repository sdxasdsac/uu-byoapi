# UU模拟器 · 自接 API（自带密钥版）

针对 `https://uu.yonsai.cn/` 的「自接 API / bring_own」客户端版本：用你自己的 OpenAI 兼容 API Key、模型 ID 与 Base URL 游玩，剧情对话不再扣平台 UU币，费用走你的 API 余额。

提供两种用法：
1. **Tampermonkey 用户脚本**（推荐）
2. **本地代理版**（零依赖 Node 脚本，不需要浏览器扩展）

## 它做了什么

- 左下角新增 `自接 API` 徽标与配置面板，可填写 **API Key**、**Base URL（可选，留空默认 DeepSeek 官方 API）**、**模型 ID**
- 直接复用官方接口 `POST /api/game/bring-own-models` 拉取网关模型列表，`POST /api/game/bring-own-balance` 查询中转站余额
- 保存时写入官方使用的本地设置字段：
  - `aiEngineSource: "bring_own"`
  - `bringOwnApiKey`
  - `bringOwnApiBaseUrl`（可选）
  - `bringOwnModelId`
- 通过 `Storage.prototype.getItem / setItem` 钩子，让页面每次读写 `uu-game-settings` 与 `uu-game-settings:pending-write` 时都强制带上自接字段，不会被平台模式覆盖
- 给包含非空 `bringOwnApiKey` 的请求自动补上官方要求的 `x-uu-engine-source: bring_own` 请求头（官方原本已有类似处理，脚本再做一层保险）
- 可随时「停用（恢复平台）」或「清除密钥」；停用后设置恢复为 `aiEngineSource: "platform"` 并删除 `bringOwn*` 字段

## 方式一：Tampermonkey 用户脚本

1. 在 Chrome / Edge 安装 **Tampermonkey** 或 **Violentmonkey**。
2. 打开扩展 → **添加新脚本**，粘贴 `uu-byoapi.user.js` 全部内容并保存。
3. 打开 <https://uu.yonsai.cn/> 并登录。
4. 左下角出现 `自接 API · 未配置（点此设置）`，点击它：
   - 填写你的 `API Key`
   - `Base URL` 留空则使用 DeepSeek 官方 API；使用中转站/OpenAI 兼容网关时填写对应地址
   - 点击 **获取模型列表**，从下拉框选择模型；也可以手动输入模型 ID
   - 可选：点击 **查询余额** 确认中转站额度
   - 点击 **保存并启用**，页面会自动刷新
5. 徽标变成紫色 `自接 API · 已启用 · 模型名` 即生效。进入剧本游玩时请求会携带你的密钥，按你的 API 余额计费，不扣平台 UU币对话费。

脚本同时匹配 `https://play.uugame.ai/*`（国际版）。

## 方式二：本地代理版

需要 Node.js 18+，无需安装依赖：

```powershell
cd uu-byoapi
node server.js
```

看到输出后用浏览器打开提示地址（默认 <http://127.0.0.1:8788/>）并登录，左下角同样会出现 `自接 API` 徽标，配置方法与上面一致。

代理会：

- 在每个 HTML 的 `<head>` 最前面注入 `uu-byoapi.user.js`
- 把登录 Cookie 存在进程内存里并自动带上（浏览器端看不到；重启代理后需要重新登录）
- 把 `Origin` / `Referer` 改写为上游域名，把上游绝对重定向改写成本地代理地址
- 其余请求（包括自接网关的模型、余额、生成流）原样转发，不修改响应内容

可选环境变量：`PORT`（默认 `8788`）、`HOST`（默认 `127.0.0.1`）。代理只监听本机回环地址。

> 可以和前一个「无限币」版同时使用：8787 是无限币版，8788 是自接 API 版；两个用户脚本的徽标也会上下错开显示。

## 测试

```powershell
cd uu-byoapi
node test/run.js
```

已覆盖：配置校验、官方设置字段合并/恢复、已有官方自接配置导入、清除密钥、`fetch` 自接请求头注入、不覆盖已有头、空密钥/跨站不处理、`Storage` 钩子（localStorage + sessionStorage pending）、代理 HTML 注入、Cookie 罐、POST 头重写、重定向改写等。

## 官方规则与边界（重要）

以下规则来自 UU 官网 FAQ（可在 <https://uu.yonsai.cn/faq> 的「五、自接 API」查看）：

- 开启自接 API 后，剧情对话由你自己配置的接口生成，**不按轮扣减平台 UU币**，费用由你的 API 网关余额承担。
- 每部公开剧本可 **免费试玩 20 个 AI 回合**；试玩结束后，常规/同人作品固定 **1000 UU币一次性解锁**，签约原创作品按作者设置的 1000～6000 UU币买断价解锁。每部剧本单独解锁，同一剧本重开永久有效。
- **主创作者游玩自己的作品无需付费解锁，也没有试玩回合限制。**
- 上述试玩次数与解锁状态由 **服务器判定和扣费**。本脚本只负责配置并强制启用官方自接 API 模式、复用官方接口、补请求头，**不能也不会伪造服务器上的解锁状态或生成结果**；公开剧本用尽 20 回合后仍会按官方规则弹出解锁。

## 安全提示

- 你的 API Key 只写入当前浏览器 `localStorage` 的 `uu-byoapi:config` 与 `uu-game-settings`，并在游玩时随请求发送给 UU 官方网关（`uu.yonsai.cn`），由网关调用你的 API；脚本不会把 Key 发往其它站点。
- 本地代理不记录、不打印、不落盘 Cookie 或 API Key。
- 请使用可信的 API 网关；在公共电脑上使用后请点「清除密钥」，或清理浏览器站点数据。

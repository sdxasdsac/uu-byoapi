# UU自接API · 安卓版源码

一个极简的 Android WebView 封装：打开 `https://uu.yonsai.cn/`，并在每个页面加载完成后注入 `assets/uu-byoapi.user.js`。不依赖 AndroidX / Gradle，体积约 62 KB。

## 特性

- 包名：`com.sdxasdsac.uubyoapi`，应用名：`UU自接API`
- 最低 Android 7.0（API 24），targetSdk 35
- 仅申请 `INTERNET` 权限
- WebView 开启 JavaScript、DOM Storage、Cookie 持久化、媒体播放
- 支持返回键、`<input type=file>` 文件选择器、第三方链接交给系统浏览器
- 页面加载完成后注入自接 API 用户脚本，左下角出现「自接 API」徽标；保存后写入官方 `uu-game-settings` 并自动刷新

## 目录

| 路径 | 说明 |
| --- | --- |
| `src/com/sdxasdsac/uubyoapi/MainActivity.java` | 主 Activity：WebView、文件选择、脚本注入 |
| `assets/uu-byoapi.user.js` | 内置的自接 API 用户脚本（与主项目一致） |
| `res/` | 图标、应用名、主题 |
| `AndroidManifest.xml` | 清单文件 |
| `build_apk.ps1` | Windows 手动构建脚本（aapt2 → javac → d8 → zipalign → apksigner） |
| `tools/combine_apk.py` | 把 `classes.dex` 合并进资源 APK |

## 自行构建

需要 JDK 17、Android SDK Platform 35、Build-Tools 35.0.0、Python 3（Pillow 仅重新生成图标时需要）。

```powershell
$env:ANDROID_SDK_ROOT = "C:\Android\Sdk"
.\build_apk.ps1
```

输出 `uu-byoapi-android.apk`。首次构建会在 `build/uu-byoapi.keystore` 生成自签名密钥（口令 `uuandroid`）；后续升级请保留同一个 keystore，否则无法覆盖安装。

> 仓库不包含私有签名密钥；正式分发请使用自己的密钥并妥善保存。

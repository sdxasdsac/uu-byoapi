param(
    [string]$SdkRoot = $env:ANDROID_SDK_ROOT,
    [string]$Output = "uu-byoapi-android.apk"
)

$ErrorActionPreference = "Stop"
if (-not $SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
if (-not $SdkRoot) { throw "请设置 ANDROID_SDK_ROOT / ANDROID_HOME，或传入 -SdkRoot" }

$bt = Join-Path $SdkRoot "build-tools\35.0.0"
$androidJar = Join-Path $SdkRoot "platforms\android-35\android.jar"
if (-not (Test-Path $androidJar)) { throw "缺少 $androidJar" }
if (-not (Test-Path (Join-Path $bt "aapt2.exe"))) { throw "缺少 build-tools 35.0.0" }

Push-Location $PSScriptRoot
try {
    New-Item -ItemType Directory -Force -Path "build\gen", "build\classes", "build\dex" | Out-Null

    & (Join-Path $bt "aapt2.exe") compile --dir res -o build\res.zip
    if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

    & (Join-Path $bt "aapt2.exe") link -o build\base-unsigned.apk -I $androidJar `
        --manifest AndroidManifest.xml -R build\res.zip --java build\gen `
        --min-sdk-version 24 --target-sdk-version 35 --version-code 1 --version-name 1.0.0 `
        --auto-add-overlay -A assets
    if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

    javac --release 8 -encoding UTF-8 -classpath $androidJar -d build\classes `
        build\gen\com\sdxasdsac\uubyoapi\R.java src\com\sdxasdsac\uubyoapi\MainActivity.java
    if ($LASTEXITCODE -ne 0) { throw "javac failed" }

    jar cf build\classes.jar -C build\classes .
    & (Join-Path $bt "d8.bat") --lib $androidJar --min-api 24 --output build\dex build\classes.jar
    if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

    python tools\combine_apk.py build\base-unsigned.apk build\dex\classes.dex build\unsigned.apk
    if ($LASTEXITCODE -ne 0) { throw "combine_apk failed" }

    & (Join-Path $bt "zipalign.exe") -f -p 4 build\unsigned.apk build\aligned.apk
    if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

    if (-not (Test-Path "build\uu-byoapi.keystore")) {
        keytool -genkeypair -keystore build\uu-byoapi.keystore -storetype PKCS12 `
            -storepass uuandroid -keypass uuandroid -alias uu -keyalg RSA -keysize 2048 -validity 10000 `
            -dname "CN=UU BYOAPI, OU=Personal, O=Local, L=Local, ST=Local, C=CN"
        if ($LASTEXITCODE -ne 0) { throw "keytool failed" }
    }

    & (Join-Path $bt "apksigner.bat") sign --ks build\uu-byoapi.keystore --ks-key-alias uu `
        --ks-pass pass:uuandroid --key-pass pass:uuandroid --out $Output build\aligned.apk
    if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed" }

    & (Join-Path $bt "apksigner.bat") verify --verbose $Output
    if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }
    Write-Host "APK 输出: $(Join-Path $PSScriptRoot $Output)"
} finally {
    Pop-Location
}

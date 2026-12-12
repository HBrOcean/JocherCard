# JocherCard 一键构建脚本 —— 前端(esbuild) + Java 后端(javac/jar) + jpackage 打包 exe
# 用法: powershell -ExecutionPolicy Bypass -File build.ps1   (或直接双击 build.bat)
# 说明: 本机未装 Maven/系统 JDK, 项目自带的 JDK 在 ..\.tools\jdk-21.0.13+9。

$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
$tools = Join-Path (Split-Path $root -Parent) ".tools"
$jdkBin = Join-Path $tools "jdk-21.0.13+9\bin"

# 定位 JDK: 优先用项目内 .tools, 否则回退到 PATH 里的 java
if (-not (Test-Path (Join-Path $jdkBin "javac.exe"))) {
    $javaCmd = Get-Command java -ErrorAction SilentlyContinue
    if ($javaCmd) { $jdkBin = Split-Path $javaCmd.Source }
    else { throw "未找到 JDK。请将 JDK 21+ 放到 .tools 目录或加入 PATH。" }
}

Write-Host "==> [1/4] 构建前端 (esbuild) ..." -ForegroundColor Cyan
$frontend = Join-Path $root "frontend"
if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Host "    安装前端依赖 (npm install --ignore-scripts) ..."
    Push-Location $frontend
    try {
        npm install --ignore-scripts --cache (Join-Path $tools "npm-cache") --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE -ne 0) { throw "npm install 失败" }
    } finally { Pop-Location }
}
$esbuild = Join-Path $frontend "node_modules\@esbuild\win32-x64\esbuild.exe"
if (-not (Test-Path $esbuild)) { throw "未找到 esbuild 二进制: $esbuild" }
Push-Location $frontend
try {
    & $esbuild "src/main.js" --bundle --sourcemap --outfile="dist/app.js" --log-level=info
    if ($LASTEXITCODE -ne 0) { throw "esbuild 构建失败" }
    Copy-Item "src/index.html" "dist/index.html" -Force
    Copy-Item "src/style.css" "dist/style.css" -Force
} finally { Pop-Location }

Write-Host "==> [2/4] 编译 Java 后端 ..." -ForegroundColor Cyan
$classes = Join-Path $root "target\classes"
if (Test-Path $classes) { Remove-Item $classes -Recurse -Force }
New-Item -ItemType Directory -Path $classes -Force | Out-Null
$src = Get-ChildItem (Join-Path $root "src\main\java") -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName
& (Join-Path $jdkBin "javac.exe") --release 21 -encoding UTF-8 -d $classes $src
if ($LASTEXITCODE -ne 0) { throw "javac 编译失败" }

Write-Host "==> [3/4] 打包 jar ..." -ForegroundColor Cyan
$web = Join-Path $classes "web"
if (Test-Path $web) { Remove-Item $web -Recurse -Force }
New-Item -ItemType Directory -Path $web -Force | Out-Null
Copy-Item (Join-Path $frontend "dist\*") -Destination $web -Recurse -Force
$mf = Join-Path $root "target\MANIFEST.MF"
Set-Content -Path $mf -Encoding ASCII -Value @("Manifest-Version: 1.0", "Main-Class: com.jochercard.Main", "")
$jar = Join-Path $root "target\jochercard.jar"
if (Test-Path $jar) { Remove-Item $jar -Force }
& (Join-Path $jdkBin "jar.exe") cfm $jar $mf -C $classes .
if ($LASTEXITCODE -ne 0) { throw "jar 打包失败" }

Write-Host "==> [4/4] 打包 exe (jpackage app-image, 自包含便携目录) ..." -ForegroundColor Cyan
$pkg = Join-Path $root "target\pkg"
if (Test-Path $pkg) { Remove-Item $pkg -Recurse -Force }
New-Item -ItemType Directory -Path $pkg -Force | Out-Null
Copy-Item $jar -Destination $pkg
$dest = Join-Path $root "dist"
if (Test-Path (Join-Path $dest "JocherCard")) { Remove-Item (Join-Path $dest "JocherCard") -Recurse -Force }
New-Item -ItemType Directory -Path $dest -Force | Out-Null
$jptmp = Join-Path $root ".tools-jp-temp"
if (Test-Path $jptmp) { Remove-Item $jptmp -Recurse -Force }
& (Join-Path $jdkBin "jpackage.exe") --type app-image --name JocherCard --input $pkg --main-jar jochercard.jar --dest $dest --temp $jptmp --win-console --app-version 0.1.0 --vendor JocherCard
if ($LASTEXITCODE -ne 0) {
    Write-Warning "jpackage 打包 exe 失败(退出码 $LASTEXITCODE)。若在 DSH 沙箱内运行，属预期现象：沙箱 DACL 会让 Java Files.isWritable 误判。请退出沙箱后正常双击 build.bat 运行。"
} else {
    $exe = Join-Path $dest "JocherCard\JocherCard.exe"
    Write-Host "exe 已生成: $exe" -ForegroundColor Green
    Write-Host "运行时双击该 exe 即可(会打开浏览器)。" -ForegroundColor Green
}

Write-Host ""
Write-Host "jar 已生成: $jar" -ForegroundColor Green
Write-Host "运行 jar: java -jar $jar [--port 18321] [--workspace 目录]"
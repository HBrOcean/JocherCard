@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "QUICK=0"
if /i "%~1"=="quick" set "QUICK=1"

echo ==================================================
echo   JocherCard 构建
echo ==================================================
echo.

where dotnet >nul 2>nul
if errorlevel 1 goto NO_DOTNET

for /f "tokens=*" %%v in ('dotnet --version') do set "SDKVER=%%v"
echo [环境] .NET SDK !SDKVER!
if not exist "JocherCard\JocherCard.csproj" goto NO_PROJECT
echo.

echo [0/5] 检查 TypeScript 执行引擎...
if not exist "JocherCard\Engine\engine.js" goto NO_ENGINE
where node >nul 2>nul
if errorlevel 1 goto ENGINE_READY
if not exist "engine\node_modules" goto ENGINE_READY
pushd "engine"
call npm run build
if errorlevel 1 (
  echo       [警告] 引擎重建失败，沿用仓库内的 engine.js
)
popd
goto ENGINE_READY
:NO_ENGINE
echo [错误] 缺少 JocherCard\Engine\engine.js
echo        请安装 Node 后在 engine 目录执行: npm install ^&^& npm run build
exit /b 1
:ENGINE_READY

echo [1/5] 还原依赖并编译（Release）...
dotnet build "JocherCard\JocherCard.csproj" -c Release
if errorlevel 1 goto BUILD_FAIL

echo.
echo [2/5] 无界面自检（代码生成 / 双引擎对照 / 时序 / 序列化）...
dotnet run --project "JocherCard\JocherCard.csproj" -c Release --no-build -- --selftest "selftest-out"
if errorlevel 1 goto TEST_FAIL

echo.
if "%QUICK%"=="1" (
  echo [3/5] quick 模式：跳过打包
  goto DONE
)

echo [3/5] 打包自包含单文件 exe（win-x64）...
if exist "publish" rmdir /s /q "publish"
dotnet publish "JocherCard\JocherCard.csproj" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o "publish"
if errorlevel 1 goto PUBLISH_FAIL

echo.
echo [4/5] 生成压缩包...
if exist "JocherCard-win-x64.zip" del /q "JocherCard-win-x64.zip"
powershell -NoProfile -Command "Compress-Archive -Path 'publish\*' -DestinationPath 'JocherCard-win-x64.zip' -Force"
if errorlevel 1 (
  echo [提示] 压缩失败，但 publish 目录已可用。
)

goto DONE

:NO_DOTNET
echo.
echo [错误] 没找到 dotnet 命令。
echo        请先安装 .NET SDK（8.0 或 11.0 均可）：https://dotnet.microsoft.com/download
goto FAIL_END

:NO_PROJECT
echo.
echo [错误] 找不到 JocherCard\JocherCard.csproj
echo        请在仓库根目录运行本脚本。
goto FAIL_END

:BUILD_FAIL
echo.
echo [错误] 编译失败，请看上面的错误信息。
goto FAIL_END

:TEST_FAIL
echo.
echo [错误] 自检未通过，请看上面的检查结果。
goto FAIL_END

:PUBLISH_FAIL
echo.
echo [错误] 打包失败。
echo        常见原因：网络无法下载 win-x64 运行时包，或磁盘空间不足。
goto FAIL_END

:DONE
echo.
echo ==================================================
echo   完成
if exist "%~dp0publish\JocherCard.exe" echo   可执行文件：%~dp0publish\JocherCard.exe
if exist "%~dp0JocherCard-win-x64.zip" echo   压缩包：  %~dp0JocherCard-win-x64.zip
echo ==================================================
if /i not "%~2"=="nopause" pause
exit /b 0

:FAIL_END
echo.
if /i not "%~2"=="nopause" pause
exit /b 1

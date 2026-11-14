@echo off
chcp 936 >nul 2>nul
setlocal EnableExtensions DisableDelayedExpansion
title BlockForge 构建

REM ===========================================================================
REM  BlockForge 积木代码工坊 —— Windows 一键构建脚本（纯批处理实现）
REM  不依赖 PowerShell、不依赖 Maven，只需要：
REM    - JDK 17+（javac / jar / jpackage），优先使用随包的 ..\.tools\jdk-*
REM    - 可选 Node.js + npm：仅当前端依赖缺失且需要重新打包前端时才用到
REM  用法：
REM    build.bat              完整构建：前端 + jar + exe 便携版
REM    build.bat nopkg        只构建 jar，跳过 exe 打包（速度快）
REM    build.bat run          构建 jar 后立即启动，可追加参数
REM                           例：build.bat run --port 18321 --workspace D:\demo
REM    build.bat clean        清理 target 与 dist
REM    build.bat help         查看帮助
REM  说明：默认在结束前暂停，方便双击运行时查看结果；设 BF_NOPAUSE=1 可取消暂停
REM ===========================================================================

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
pushd "%ROOT%" || (echo [错误] 无法进入目录: %ROOT% & exit /b 1)

set "RC=0"
set "MODE=%~1"
set "EXTRA="
set "EXE="
set "BF_PAUSE=1"
if "%BF_NOPAUSE%"=="1" set "BF_PAUSE=0"

if /i "%MODE%"=="help" goto :usage
if /i "%MODE%"=="-h" goto :usage
if /i "%MODE%"=="/?" goto :usage
if /i "%MODE%"=="--help" goto :usage
if /i "%MODE%"=="clean" goto :clean
if /i "%MODE%"=="run" goto :collect_args

:start_build
echo ============================================================
echo   BlockForge 积木代码工坊 - 构建
echo   项目目录: %ROOT%
echo ============================================================
echo.

REM ---------- [1/5] 定位 JDK ----------
call :find_jdk
if not defined JDK_HOME goto :err_jdk
call :detect_java_version
if %BF_MAJOR% LSS 17 goto :err_jdk_old
set "RELEASE=--release 17"
if %BF_MAJOR% GEQ 21 set "RELEASE=--release 21"
echo [1/5] JDK %JAVAC_VER%  %JDK_HOME%
echo.

REM ---------- [2/5] 前端 ----------
echo [2/5] 构建前端 Blockly 编辑器
set "FE=%ROOT%\frontend"
set "FE_DIST=%FE%\dist"
if not exist "%FE%\package.json" goto :err_frontend
set "ESBUILD=%FE%\node_modules\@esbuild\win32-x64\esbuild.exe"
if exist "%ESBUILD%" goto :fe_build
call :find_npm
if defined NPM goto :fe_npm
if exist "%FE_DIST%\index.html" goto :fe_skip
goto :err_frontend_tool

:fe_npm
echo     未安装前端依赖，执行 npm install 请稍候
pushd "%FE%"
call "%NPM%" install --no-audit --no-fund --ignore-scripts --loglevel=error
set "NPM_RC=%ERRORLEVEL%"
popd
if not "%NPM_RC%"=="0" (
    echo     [警告] npm install 失败，退出码 %NPM_RC%
    if exist "%FE_DIST%\index.html" goto :fe_skip
    goto :err_frontend_tool
)
if exist "%ESBUILD%" goto :fe_build
if exist "%FE_DIST%\index.html" goto :fe_skip
goto :err_frontend_tool

:fe_build
echo     esbuild: %ESBUILD%
pushd "%FE%"
"%ESBUILD%" src\main.js --bundle --sourcemap --outfile=dist\app.js --log-level=warning
set "FE_RC=%ERRORLEVEL%"
popd
if not "%FE_RC%"=="0" goto :err_frontend_build
copy /y "%FE%\src\index.html" "%FE_DIST%\index.html" >nul
copy /y "%FE%\src\style.css" "%FE_DIST%\style.css" >nul
echo     前端产物: %FE_DIST%\app.js
goto :step_java

:fe_skip
echo     [跳过] 没有可用的 esbuild 或 npm，沿用已有 frontend\dist 产物
if not exist "%FE_DIST%\index.html" goto :err_frontend_build
goto :step_java

REM ---------- [3/5] 编译 Java ----------
:step_java
echo.
echo [3/5] 编译 Java 后端
set "SRC=%ROOT%\src\main\java"
set "CLASSES=%ROOT%\target\classes"
if not exist "%SRC%\com\blockforge\Main.java" goto :err_java
if exist "%CLASSES%" rmdir /s /q "%CLASSES%"
mkdir "%CLASSES%" 2>nul
set "SRCLIST=%TEMP%\blockforge_src_%RANDOM%.txt"
if exist "%SRCLIST%" del /q "%SRCLIST%" >nul 2>nul
call :write_srclist
"%JDK_HOME%\bin\javac.exe" %RELEASE% -encoding UTF-8 -d "%CLASSES%" "@%SRCLIST%"
set "JAVAC_RC=%ERRORLEVEL%"
if exist "%SRCLIST%" del /q "%SRCLIST%" >nul 2>nul
if not "%JAVAC_RC%"=="0" goto :err_java
echo     编译输出: %CLASSES%
echo.

REM ---------- [4/5] 打包 jar ----------
echo [4/5] 打包 jar 包含前端静态资源
if not exist "%FE_DIST%\index.html" goto :err_frontend_build
set "WEB=%CLASSES%\web"
if exist "%WEB%" rmdir /s /q "%WEB%"
mkdir "%WEB%" 2>nul
xcopy "%FE_DIST%\*" "%WEB%" /E /I /Y /Q >nul
del /q "%WEB%\*.map" >nul 2>nul
set "MANIFEST=%ROOT%\target\MANIFEST.MF"
> "%MANIFEST%" (
echo Manifest-Version: 1.0
echo Main-Class: com.blockforge.Main
echo.
)
set "JAR=%ROOT%\target\blockforge.jar"
if exist "%JAR%" del /q "%JAR%"
"%JDK_HOME%\bin\jar.exe" cfm "%JAR%" "%MANIFEST%" -C "%CLASSES%" .
if errorlevel 1 goto :err_jar
echo     jar: %JAR%
echo.

REM ---------- [5/5] 打包 exe ----------
if /i "%MODE%"=="nopkg" goto :done
if /i "%MODE%"=="run" goto :done
echo [5/5] 打包 exe 便携版 自包含 JRE
set "PKG=%ROOT%\target\pkg"
if exist "%PKG%" rmdir /s /q "%PKG%"
mkdir "%PKG%" 2>nul
copy /y "%JAR%" "%PKG%\blockforge.jar" >nul
set "DEST=%ROOT%\dist"
if exist "%DEST%\BlockForge" rmdir /s /q "%DEST%\BlockForge"
if not exist "%DEST%" mkdir "%DEST%" 2>nul
set "JPTMP=%ROOT%\target\jpackage-temp"
if exist "%JPTMP%" rmdir /s /q "%JPTMP%"
"%JDK_HOME%\bin\jpackage.exe" --type app-image --name BlockForge --input "%PKG%" --main-jar blockforge.jar --main-class com.blockforge.Main --dest "%DEST%" --temp "%JPTMP%" --win-console --app-version 0.1.0 --vendor BlockForge --java-options "-Dfile.encoding=UTF-8"
if errorlevel 1 goto :warn_exe
set "EXE=%DEST%\BlockForge\BlockForge.exe"
echo     exe: %EXE%
echo.
goto :done

:warn_exe
echo     [警告] jpackage 打包 exe 失败，jar 已生成可正常使用
echo     常见原因: 目标目录被占用、杀毒软件拦截、磁盘空间不足
echo.
goto :done

REM ---------- 完成 ----------
:done
echo ============================================================
echo   构建完成
echo ============================================================
echo   jar : %JAR%
if defined EXE echo   exe : %EXE%
echo.
echo   运行方式
if defined EXE echo     1 双击 %EXE%
echo     2 命令行: "%JDK_HOME%\bin\java.exe" -jar "%JAR%" --port 18321
echo   启动后浏览器自动打开 http://localhost:18321/
echo   首次运行如弹出 Windows 防火墙提示，选择允许即可
echo.
if /i "%MODE%"=="run" goto :do_run
goto :end

:do_run
echo 正在启动 BlockForge，按 Ctrl+C 退出
echo.
"%JDK_HOME%\bin\java.exe" -jar "%JAR%" %EXTRA%
set "RC=%ERRORLEVEL%"
goto :end

REM ---------- 清理 ----------
:clean
echo 清理构建产物 target 与 dist
if exist "%ROOT%\target" rmdir /s /q "%ROOT%\target"
if exist "%ROOT%\dist" rmdir /s /q "%ROOT%\dist"
echo 已清理完毕
set "RC=0"
goto :end

REM ---------- 帮助 ----------
:usage
echo BlockForge 构建脚本用法
echo.
echo   build.bat              完整构建：前端 + jar + exe 便携版
echo   build.bat nopkg        只构建 jar，跳过 exe 打包
echo   build.bat run          构建 jar 后立即启动，可追加参数
echo                          例: build.bat run --port 18321 --workspace D:\demo
echo   build.bat clean        清理 target 与 dist
echo   build.bat help         显示本帮助
echo.
echo 说明
echo   - JDK 查找顺序: JAVA_HOME - 项目上层 .tools\jdk-* - 系统 PATH - 常见安装目录
echo   - 前端依赖 frontend\node_modules 已随包提供时无需 Node.js 与网络
echo   - 输出: target\blockforge.jar 与 dist\BlockForge\BlockForge.exe
set "RC=0"
goto :end

REM ---------- 错误处理 ----------
:err_jdk
echo.
echo [错误] 未找到 JDK 中的 javac.exe
echo   请任选一种方式解决
echo     a 安装 JDK 17 或更高版本，推荐 https://adoptium.net
echo     b 把 JDK 解压到 %ROOT%\..\.tools\ 下，例如 .tools\jdk-21
echo     c 设置环境变量 JAVA_HOME 指向 JDK 根目录
set "RC=1"
goto :end

:err_jdk_old
echo.
echo [错误] JDK 版本过低: %JAVAC_VER%，需要 17 或更高
set "RC=1"
goto :end

:err_frontend
echo.
echo [错误] 未找到 frontend\package.json，请确认脚本位于 blockforge 目录内
set "RC=1"
goto :end

:err_frontend_tool
echo.
echo [错误] 前端依赖缺失，且没有可用的 npm 来安装
echo   解决: 安装 Node.js 后重新运行，或把已构建好的 frontend\dist 目录放回原处
set "RC=1"
goto :end

:err_frontend_build
echo.
echo [错误] 前端构建失败，缺少 frontend\dist\index.html
set "RC=1"
goto :end

:err_java
echo.
echo [错误] Java 编译失败，请查看上方 javac 报错信息
set "RC=1"
goto :end

:err_jar
echo.
echo [错误] jar 打包失败
set "RC=1"
goto :end

REM ---------- 收尾 ----------
:end
popd
if /i "%MODE%"=="run" goto :end_run
if /i "%MODE%"=="help" goto :end_pause
if /i "%MODE%"=="-h" goto :end_pause
if /i "%MODE%"=="/?" goto :end_pause
if /i "%MODE%"=="--help" goto :end_pause
if /i "%MODE%"=="clean" goto :end_pause
if "%RC%"=="0" (
    echo [build.bat] 构建成功
) else (
    echo [build.bat] 构建失败，退出码 %RC%
)
goto :end_pause

:end_run
echo [build.bat] BlockForge 已退出，退出码 %RC%

:end_pause
echo.
if "%BF_PAUSE%"=="1" pause
endlocal & exit /b %RC%

REM ---------- 子过程 ----------
REM run 模式：收集 --port 等附加参数后回到主流程
:collect_args
shift
if "%~1"=="" goto :start_build
set "EXTRA=%EXTRA% %1"
goto :collect_args

:find_jdk
set "JDK_HOME="
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\javac.exe" set "JDK_HOME=%JAVA_HOME%"
if not defined JDK_HOME call :scan_jdk "%ROOT%\..\.tools"
if not defined JDK_HOME call :scan_jdk "%ROOT%\.tools"
if not defined JDK_HOME call :scan_jdk "%ROOT%\..\..\.tools"
if not defined JDK_HOME call :scan_jdk "%ROOT%\..\..\..\.tools"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\Java"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\Eclipse Adoptium"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\Microsoft"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\Zulu"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\Amazon Corretto"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles%\BellSoft"
if not defined JDK_HOME call :scan_jdk "%ProgramFiles(x86)%\Java"
if not defined JDK_HOME call :scan_jdk "%LOCALAPPDATA%\Programs\Java"
if not defined JDK_HOME call :scan_jdk "%USERPROFILE%\.jdks"
if not defined JDK_HOME (
    for /f "delims=" %%P in ('where javac 2^>nul') do (
        if not defined JDK_HOME set "JDK_HOME=%%~dpP"
    )
)
if defined JDK_HOME if "%JDK_HOME:~-1%"=="\" set "JDK_HOME=%JDK_HOME:~0,-1%"
goto :eof

:scan_jdk
if not exist "%~1\" goto :eof
for /d %%D in ("%~1\*") do (
    if not defined JDK_HOME if exist "%%~fD\bin\javac.exe" set "JDK_HOME=%%~fD"
)
goto :eof

REM javac 的 @argfile 会把反斜杠当转义符，这里统一写成正斜杠
:write_srclist
setlocal EnableDelayedExpansion
> "%SRCLIST%" (
    for /r "%SRC%" %%F in (*.java) do (
        set "P=%%~fF"
        set "P=!P:\=/!"
        echo "!P!"
    )
)
endlocal
goto :eof

:detect_java_version
set "JAVAC_VER=unknown"
set "BF_MAJOR=0"
for /f "tokens=2" %%V in ('"%JDK_HOME%\bin\javac.exe" -version 2^>^&1') do set "JAVAC_VER=%%V"
set "V1="
for /f "tokens=1 delims=." %%M in ("%JAVAC_VER%") do set "V1=%%M"
if not defined V1 goto :eof
if "%V1%"=="1" for /f "tokens=2 delims=." %%M in ("%JAVAC_VER%") do set "V1=%%M"
for /f "delims=0123456789" %%X in ("%V1%") do goto :eof
set "BF_MAJOR=%V1%"
goto :eof

:find_npm
set "NPM="
for /f "delims=" %%P in ('where npm.cmd 2^>nul') do (
    if not defined NPM set "NPM=%%P"
)
if not defined NPM if exist "%ProgramFiles%\nodejs\npm.cmd" set "NPM=%ProgramFiles%\nodejs\npm.cmd"
if not defined NPM if exist "%LOCALAPPDATA%\Programs\nodejs\npm.cmd" set "NPM=%LOCALAPPDATA%\Programs\nodejs\npm.cmd"
if not defined NPM if exist "%APPDATA%\npm\npm.cmd" set "NPM=%APPDATA%\npm\npm.cmd"
goto :eof

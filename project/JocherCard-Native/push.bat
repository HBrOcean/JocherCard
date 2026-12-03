@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "MSG=%*"
set "MSG=%MSG:"=%"
if "%MSG%"=="" set "MSG=更新 %DATE% %TIME%"

echo ==================================================
echo   JocherCard 提交并推送
echo ==================================================
echo.

git rev-parse --is-inside-work-tree >nul 2>nul
if errorlevel 1 goto NO_GIT

rem 检查远程仓库
for /f "tokens=*" %%r in ('git remote') do set "HAS_REMOTE=1"
if not defined HAS_REMOTE goto NO_REMOTE

for /f "tokens=*" %%u in ('git remote get-url origin 2^>nul') do set "ORIGIN=%%u"
echo [仓库] !ORIGIN!

git add -A
if errorlevel 1 goto FAIL

git diff --cached --quiet
if not errorlevel 1 (
  echo [信息] 没有需要提交的改动。
  goto END
)

echo [提交] %MSG%
git commit -m "%MSG%"
if errorlevel 1 goto FAIL

echo [推送] 正在推送到远程...
git push -u origin HEAD
if errorlevel 1 goto PUSH_FAIL

echo.
echo ==================================================
echo   推送完成
echo ==================================================
echo.
echo 想发版本（会自动触发云打包并生成 Release）：
echo     git tag v1.0.0
echo     git push origin v1.0.0
echo.
goto END

:NO_GIT
echo [错误] 当前目录不是 git 仓库。
echo        先执行： git init
echo        再执行： git remote add origin https://github.com/HBrOcean/JocherCard.git
pause
exit /b 1

:NO_REMOTE
echo [错误] 没有配置远程仓库。
echo        执行： git remote add origin https://github.com/HBrOcean/JocherCard.git
pause
exit /b 1

:FAIL
echo.
echo [错误] 提交失败。
pause
exit /b 1

:PUSH_FAIL
echo.
echo [错误] 推送失败，常见原因：
echo        1. 网络 / 代理问题
echo        2. 没有登录凭据（可用 GitHub Desktop 或 Personal Access Token）
echo        3. 远程有新提交，先执行 git pull --rebase
pause
exit /b 1

:END
if /i not "%~2"=="nopause" pause
exit /b 0

@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist ".git" (
  echo 이 폴더는 GitHub와 연결되어 있지 않아요. git clone 으로 다시 받아 주세요.
  pause & exit /b
)
echo [album] 업데이트 시작
git pull --ff-only
call npm install --omit=dev --no-audit --no-fund
echo [album] 업데이트 완료 (통합서버에서 재시작하면 적용)
timeout /t 3 >nul

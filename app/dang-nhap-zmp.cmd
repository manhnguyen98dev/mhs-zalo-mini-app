@echo off
chcp 65001 >nul
rem Dang nhap lai Zalo Mini App (zmp) va cap nhat secret ZMP_ACCESS_TOKEN tren GitHub.
rem Bam dup file nay khi bot / Claude bao "Permission denied" luc dua app len.
cd /d "%~dp0"
echo == Buoc 1: quet ma QR bang Zalo de dang nhap ==
call zmp.cmd login
if errorlevel 1 (echo Dang nhap loi. & pause & exit /b 1)
for /f "tokens=1,* delims==" %%a in ('findstr /b "ZMP_TOKEN=" .env') do set "TOK=%%b"
if "%TOK%"=="" (echo Khong thay ZMP_TOKEN trong app\.env & pause & exit /b 1)
where gh >nul 2>nul
if %errorlevel%==0 (
  echo == Buoc 2: cap nhat secret tren GitHub ==
  echo %TOK%| gh secret set ZMP_ACCESS_TOKEN -R manhnguyen98dev/mhs-zalo-mini-app
  if not errorlevel 1 (
    gh workflow run deploy.yml -R manhnguyen98dev/mhs-zalo-mini-app -f target=app
    echo Xong. Da cap nhat token va chay lai ban app.
    pause & exit /b 0
  )
)
echo == Buoc 2: token da copy vao clipboard, dan vao secret ZMP_ACCESS_TOKEN tren trang vua mo ==
echo|set /p="%TOK%"| clip
start https://github.com/manhnguyen98dev/mhs-zalo-mini-app/settings/secrets/actions/ZMP_ACCESS_TOKEN
pause

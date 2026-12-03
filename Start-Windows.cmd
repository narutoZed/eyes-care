@echo off
setlocal DisableDelayedExpansion
set "EYE_APP=%~dp0windows"
set "EYE_ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "EYE_ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%EYE_ARCH%"=="AMD64" set "EYE_ARCH=x64"
if /i "%EYE_ARCH%"=="ARM64" set "EYE_ARCH=arm64"
if /i "%EYE_ARCH%"=="x64" goto supported
if /i "%EYE_ARCH%"=="arm64" goto supported
echo This app requires 64-bit Windows 10 or 11.
exit /b 1

:supported
set "EYE_VERSION="
set "EYE_ID="
for /f "usebackq delims=" %%V in (`powershell.exe -NoProfile -NonInteractive -Command "(Get-Content -Raw -LiteralPath (Join-Path $env:EYE_APP 'runtime.json') | ConvertFrom-Json).version"`) do set "EYE_VERSION=%%V"
if not defined EYE_VERSION goto failed
set "EYE_CACHE=%LOCALAPPDATA%\eye-care\runtime"
set "EYE_ROOT=%EYE_CACHE%\%EYE_VERSION%-%EYE_ARCH%"
if exist "%EYE_ROOT%\verified" if exist "%EYE_ROOT%\electron.exe" goto ready

echo Preparing the Windows runtime. Internet access is required on the first launch.
if not exist "%EYE_CACHE%" mkdir "%EYE_CACHE%"
for /f %%I in ('powershell.exe -NoProfile -NonInteractive -Command "[guid]::NewGuid().ToString()"') do set "EYE_ID=%%I"
if not defined EYE_ID goto failed
set "EYE_STAGE=%EYE_CACHE%\%EYE_ID%"
set "EYE_ZIP=%EYE_STAGE%.zip"
set "EYE_URL=https://github.com/electron/electron/releases/download/v%EYE_VERSION%/electron-v%EYE_VERSION%-win32-%EYE_ARCH%.zip"

powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -UseBasicParsing -Uri $env:EYE_URL -OutFile $env:EYE_ZIP"
if errorlevel 1 goto cleanup
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $config=Get-Content -Raw -LiteralPath (Join-Path $env:EYE_APP 'runtime.json') | ConvertFrom-Json; $expected=$config.sha256.($env:EYE_ARCH); if ((Get-FileHash -Algorithm SHA256 -LiteralPath $env:EYE_ZIP).Hash -ne $expected) { throw 'Runtime checksum mismatch' }"
if errorlevel 1 goto cleanup
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Expand-Archive -LiteralPath $env:EYE_ZIP -DestinationPath $env:EYE_STAGE"
if errorlevel 1 goto cleanup
if not exist "%EYE_STAGE%\electron.exe" goto cleanup
echo %EYE_VERSION%>"%EYE_STAGE%\verified"
rem Publish the complete runtime atomically. A concurrent launch can finish first.
powershell.exe -NoProfile -NonInteractive -Command "try { [IO.Directory]::Move($env:EYE_STAGE,$env:EYE_ROOT) } catch { if (!(Test-Path -LiteralPath (Join-Path $env:EYE_ROOT 'verified'))) { throw } }"

:cleanup
if exist "%EYE_ZIP%" del /q "%EYE_ZIP%"
if exist "%EYE_STAGE%" rmdir /s /q "%EYE_STAGE%"
if not exist "%EYE_ROOT%\verified" goto failed
if not exist "%EYE_ROOT%\electron.exe" goto failed
:ready
if /i "%~1"=="--prepare-only" exit /b 0
start "" "%EYE_ROOT%\electron.exe" "%EYE_APP%"
exit /b %errorlevel%
:failed
echo Could not prepare the runtime. Check the network connection and retry.
if /i not "%~1"=="--prepare-only" pause
exit /b 1

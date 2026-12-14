@echo off
setlocal
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"

set "NEED_INSTALL=0"
if not exist "%ROOT_DIR%\runtime\venv\Scripts\python.exe" set "NEED_INSTALL=1"
if not exist "%ROOT_DIR%\runtime\node\node.exe" set "NEED_INSTALL=1"
if not exist "%ROOT_DIR%\runtime\ffmpeg\ffmpeg.exe" set "NEED_INSTALL=1"
if not exist "%ROOT_DIR%\runtime\ffmpeg\ffprobe.exe" set "NEED_INSTALL=1"
if exist "%ROOT_DIR%\frontend\package.json" if not exist "%ROOT_DIR%\frontend\node_modules" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
    echo Runtime components missing. Running install.bat --gpu first...
    call "%ROOT_DIR%\install.bat" --gpu --no-pause
    if errorlevel 1 (
        echo Setup failed. Cannot launch StudioOS.
        pause
        exit /b 1
    )
)
"%ROOT_DIR%\runtime\venv\Scripts\python.exe" "%ROOT_DIR%\scripts\launch.py" --device cuda %*
pause

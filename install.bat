@echo off
setlocal

:: Detect Fstudio root folder dynamically (no hardcoded paths)
set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "NODE_VERSION=v22.14.0"

:: Parse optional flags: --cpu, --gpu, --no-pause
set "MODE=auto"
set "NO_PAUSE=0"
:parse_args
if "%~1"=="" goto done_args
if /I "%~1"=="--cpu" set "MODE=cpu"
if /I "%~1"=="--gpu" set "MODE=gpu"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"
shift
goto parse_args
:done_args

:: Ensure all local folders exist after a fresh git clone
mkdir "%ROOT_DIR%\projects" "%ROOT_DIR%\data" "%ROOT_DIR%\models" "%ROOT_DIR%\modules" "%ROOT_DIR%\runtime\bin" "%ROOT_DIR%\runtime\python" "%ROOT_DIR%\runtime\ffmpeg" "%ROOT_DIR%\cache\uv" "%ROOT_DIR%\cache\hf" "%ROOT_DIR%\cache\npm" "%ROOT_DIR%\cache\previews" "%ROOT_DIR%\cache\tmp" 2>nul

:: Create local .env from template if missing
if not exist "%ROOT_DIR%\.env" copy "%ROOT_DIR%\.env.example" "%ROOT_DIR%\.env" >nul

:: Download standalone portable uv inside runtime\bin
set "UV_BIN=%ROOT_DIR%\runtime\bin\uv.exe"
if not exist "%UV_BIN%" (
    echo Downloading portable uv...
    powershell -ExecutionPolicy ByPass -Command "$ErrorActionPreference='Stop'; $env:UV_INSTALL_DIR='%ROOT_DIR%\runtime\bin'; $env:UV_NO_MODIFY_PATH='1'; irm https://astral.sh/uv/install.ps1 | iex"
    if errorlevel 1 goto fail
)

:: Keep all downloaded Python binaries and caches inside Fstudio\
set "UV_CACHE_DIR=%ROOT_DIR%\cache\uv"
set "UV_PYTHON_INSTALL_DIR=%ROOT_DIR%\runtime\python"
set "TMP=%ROOT_DIR%\cache\tmp"
set "TEMP=%ROOT_DIR%\cache\tmp"

:: Auto-download portable Python 3.12 and create relocatable venv if missing
if not exist "%ROOT_DIR%\runtime\venv\Scripts\python.exe" (
    echo Setting up portable Python 3.12 and virtual environment...
    "%UV_BIN%" venv "%ROOT_DIR%\runtime\venv" --python 3.12 --python-preference only-managed --relocatable
    if errorlevel 1 goto fail
)

:: Install core backend packages (works on all CPU and GPU machines)
echo Installing core backend packages...
"%UV_BIN%" pip install --python "%ROOT_DIR%\runtime\venv\Scripts\python.exe" -r "%ROOT_DIR%\backend\requirements.txt"
if errorlevel 1 goto fail

:: Install NVIDIA CUDA libraries only if requested or an NVIDIA GPU is detected
set "INSTALL_GPU=0"
if /I "%MODE%"=="gpu" (
    set "INSTALL_GPU=1"
) else if /I "%MODE%"=="auto" (
    nvidia-smi >nul 2>&1 && set "INSTALL_GPU=1"
)

if "%INSTALL_GPU%"=="1" (
    echo NVIDIA GPU detected. Installing GPU acceleration packages...
    "%UV_BIN%" pip install --python "%ROOT_DIR%\runtime\venv\Scripts\python.exe" -r "%ROOT_DIR%\backend\requirements-gpu.txt"
    if errorlevel 1 goto fail
) else (
    echo CPU mode selected or no NVIDIA GPU found. Skipping CUDA packages.
)

:: Auto-download portable Node.js inside runtime\node
set "NODE_DIR=%ROOT_DIR%\runtime\node"
if not exist "%NODE_DIR%\node.exe" (
    echo Downloading portable Node.js %NODE_VERSION%...
    powershell -ExecutionPolicy ByPass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $ver='%NODE_VERSION%'; $tmp='%ROOT_DIR%\cache\tmp'; $dest='%NODE_DIR%'; $zip=Join-Path $tmp 'node.zip'; Invoke-WebRequest -Uri ('https://nodejs.org/dist/' + $ver + '/node-' + $ver + '-win-x64.zip') -OutFile $zip; Expand-Archive -Path $zip -DestinationPath $tmp -Force; if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }; Move-Item (Join-Path $tmp ('node-' + $ver + '-win-x64')) $dest; Remove-Item $zip -Force"
    if errorlevel 1 goto fail
)

:: Auto-download pinned, SHA-256-verified portable FFmpeg & FFprobe inside runtime\ffmpeg
set "FFMPEG_DIR=%ROOT_DIR%\runtime\ffmpeg"
echo Checking portable FFmpeg and FFprobe...
"%ROOT_DIR%\runtime\venv\Scripts\python.exe" "%ROOT_DIR%\scripts\fetch_ffmpeg.py"
if errorlevel 1 goto fail

:: Put portable Node.js and FFmpeg first in PATH
set "PATH=%NODE_DIR%;%FFMPEG_DIR%;%PATH%"

:: Sync frontend dependencies if React app exists
if exist "%ROOT_DIR%\frontend\package.json" (
    echo Installing frontend packages...
    set "npm_config_cache=%ROOT_DIR%\cache\npm"
    pushd "%ROOT_DIR%\frontend"
    call "%NODE_DIR%\npm.cmd" install
    if errorlevel 1 (
        popd
        goto fail
    )
    popd
)

echo Fstudio setup complete!
if "%NO_PAUSE%"=="0" pause
exit /b 0

:fail
echo ERROR: Fstudio setup failed. See the output above for details.
if "%NO_PAUSE%"=="0" pause
exit /b 1

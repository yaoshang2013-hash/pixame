@echo off
chcp 65001 >nul
setlocal DisableDelayedExpansion
cd /d "%~dp0"

where git >nul 2>nul
if errorlevel 1 if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
where git >nul 2>nul
if errorlevel 1 (
    echo ERROR: Git is not available on PATH.
    goto :failed
)
git rev-parse --is-inside-work-tree >nul 2>nul
if errorlevel 1 (
    echo ERROR: This folder is not a Git repository.
    goto :failed
)
set "currentBranch="
for /f %%B in ('git branch --show-current') do set "currentBranch=%%B"
if not "%currentBranch%"=="main" (
    echo ERROR: Switch to the main branch before updating.
    goto :failed
)
git rev-parse --verify refs/remotes/origin/main >nul 2>nul
if errorlevel 1 (
    echo ERROR: origin/main is unavailable. Check your remote before updating.
    goto :failed
)

if exist "save-data\." (
    call :backup
    if errorlevel 1 goto :failed
)

git diff --cached --quiet -- ":(icase)save-data" ":(icase)save-data/**"
if errorlevel 1 (
    echo ERROR: Save data is already staged. Unstage it before updating.
    goto :failed
)
node "tools\check-update-files.js"
if errorlevel 1 goto :failed
call :checkOutgoing
if errorlevel 1 goto :failed

git add -A -- . ":(exclude,icase)save-data/**"
if errorlevel 1 (
    echo ERROR: Could not stage project changes.
    goto :failed
)
git diff --cached --quiet -- ":(icase)save-data" ":(icase)save-data/**"
if errorlevel 1 (
    echo ERROR: Save data is staged. No commit was performed.
    goto :failed
)
node "tools\check-update-files.js"
if errorlevel 1 goto :failed
git diff --cached --quiet
if errorlevel 2 (
    echo ERROR: Could not check staged changes.
    goto :failed
)
if errorlevel 1 (
    set "msg="
    set /p "msg=Update description (Enter for auto update): "
    call :commit
    if errorlevel 1 goto :failed
)
call :checkOutgoing
if errorlevel 1 goto :failed
node "tools\check-update-files.js"
if errorlevel 1 goto :failed
git push origin main
if errorlevel 1 (
    echo ERROR: Push failed.
    goto :failed
)
echo Update completed. Local save data was not staged.
pause
exit /b 0

:checkOutgoing
set "saveCommits="
for /f %%C in ('git rev-list --count origin/main..HEAD -- ":(icase)save-data" ":(icase)save-data/**"') do set "saveCommits=%%C"
if not defined saveCommits (
    echo ERROR: Could not check outgoing commits.
    exit /b 1
)
if not "%saveCommits%"=="0" (
    echo ERROR: Outgoing commits contain save data. No push was performed.
    echo Ask for help removing private save data from the outgoing history.
    exit /b 1
)
exit /b 0

:backup
for /f %%T in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss_fff"') do set "backupTime=%%T"
if not defined backupTime (
    echo ERROR: Could not create a backup timestamp.
    exit /b 1
)
set "backupDir=%USERPROFILE%\PixameBackups\%backupTime%"
if exist "%backupDir%" (
    echo ERROR: Backup destination already exists.
    exit /b 1
)
mkdir "%backupDir%"
if errorlevel 1 (
    echo ERROR: Could not create backup directory.
    exit /b 1
)
robocopy "save-data" "%backupDir%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
    echo ERROR: Save backup failed. No update was performed.
    exit /b 1
)
echo Save backup created at "%backupDir%".
exit /b 0

:commit
if not defined msg set "msg=auto update"
git commit -m "%msg%"
if errorlevel 1 (
    echo ERROR: Commit failed.
    exit /b 1
)
exit /b 0

:failed
echo Update stopped. No further changes were made by the script.
pause
exit /b 1

@echo off
rem Template Editor. Double-click with no argument: start page with Load... + recent files.
rem Drag a .lpproj onto this file to open that project directly (same as before).
cd /d "%~dp0"
set "PROJ=%~1"
if not "%PROJ%"=="" (
  echo Opening %PROJ%
  py -3 -I editor\editor_server.py "%PROJ%"
) else (
  echo No project given - the editor will open on its start page. Click Load... there.
  py -3 -I editor\editor_server.py
)
pauseProce

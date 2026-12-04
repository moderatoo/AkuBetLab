@echo off
rem Uruchamia AkuBetLab. Za pierwszym razem sam przygotowuje srodowisko (kilka minut, potrzebny internet).
title AkuBetLab
cd /d "%~dp0"
set "VENV=%LOCALAPPDATA%\akubetlab\venv"
if exist "%VENV%\Scripts\python.exe" goto libs
echo Przygotowuje program, to potrwa kilka minut...
py -3 -m venv "%VENV%" 2>nul || python -m venv "%VENV%" 2>nul
if exist "%VENV%\Scripts\python.exe" goto libs
echo.
echo Brakuje Pythona. Pobierz go z https://www.python.org/downloads/
echo W instalatorze zaznacz "Add python.exe to PATH", a potem uruchom ten plik ponownie.
pause
exit /b 1

:libs
fc /b requirements.txt "%VENV%\zainstalowane.txt" >nul 2>&1
if not errorlevel 1 goto run
echo Instaluje potrzebne biblioteki...
"%VENV%\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt
if errorlevel 1 (
  echo.
  echo Instalacja sie nie udala. Sprawdz internet i uruchom ten plik ponownie.
  pause
  exit /b 1
)
copy /y requirements.txt "%VENV%\zainstalowane.txt" >nul

:run
"%VENV%\Scripts\python.exe" api.py
if errorlevel 1 pause

@echo off
title EmiteJa
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao esta instalado.
  echo Instale a versao LTS em https://nodejs.org e abra o EmiteJa de novo.
  pause
  exit /b 1
)
node emiteja.mjs
if errorlevel 1 pause

@echo off
setlocal
chcp 65001 >nul
title EmiteJá
rem pushd funciona também quando o programa está numa pasta de rede (\\servidor\...)
pushd "%~dp0"

if exist "programa\node.exe" if exist "programa\emiteja.cjs" goto abrir
echo.
echo  Não achei a pasta "programa" com o node.exe e o emiteja.cjs ao lado deste arquivo.
echo  Extraia o zip do EmiteJá de novo nesta pasta. A pasta "dados" não é apagada.
echo.
pause
goto fim

:abrir
rem A pasta "dados" fica ao lado deste .bat, como ficava ao lado do EmiteJa.exe.
set "EMITEJA_BASE=%~dp0"
if "%EMITEJA_BASE:~-1%"=="\" set "EMITEJA_BASE=%EMITEJA_BASE:~0,-1%"
echo  Abrindo o EmiteJá. Ele aparece no navegador em alguns segundos.
echo  Deixe esta janela aberta enquanto usa. Para fechar o EmiteJá, feche esta janela.
echo.
"%~dp0programa\node.exe" "%~dp0programa\emiteja.cjs"
if errorlevel 1 (
  echo.
  echo  O EmiteJá parou com erro. Tire um print desta janela e mande para o suporte.
  pause
)

:fim
popd
endlocal

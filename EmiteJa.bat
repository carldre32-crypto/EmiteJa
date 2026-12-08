@echo off
setlocal
chcp 65001 >nul
title EmiteJá
rem pushd funciona também quando o programa está numa pasta de rede (\\servidor\...)
pushd "%~dp0"

if exist "programa\emiteja.cjs" goto temcodigo
echo.
echo  Não achei o arquivo programa\emiteja.cjs ao lado deste arquivo.
echo  Extraia o zip do EmiteJá (ou o "Download ZIP" do GitHub) inteiro nesta pasta,
echo  com a pasta "programa" junto. A pasta "dados" não é apagada.
echo.
pause
goto fim

:temcodigo
if exist "programa\node.exe" goto abrir
rem Primeira vez sem o node.exe: baixa o Node portátil oficial (nodejs.org), confere a assinatura SHA-256
rem e guarda só o node.exe em "programa". Não instala nada no Windows. Fica para todos que abrirem desta pasta.
echo.
echo  Primeira vez: baixando o Node portátil do site oficial (nodejs.org, cerca de 35 MB).
echo  Não instala nada no Windows. Isso só acontece uma vez.
echo.
set "NODEZIP=%TEMP%\emiteja-node.zip"
set "NODETMP=%TEMP%\emiteja-node"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri 'https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip' -OutFile '%NODEZIP%'; if((Get-FileHash -Algorithm SHA256 -LiteralPath '%NODEZIP%').Hash -ne '4A191082E9706866830379D577D2CC8A50C776FCD9436A8D061B063ED0D9A0E3'){throw 'O arquivo baixado não confere com o oficial.'}; if(Test-Path '%NODETMP%'){Remove-Item -Recurse -Force '%NODETMP%'}; Expand-Archive -LiteralPath '%NODEZIP%' -DestinationPath '%NODETMP%' -Force; Copy-Item -LiteralPath '%NODETMP%\node-v22.23.5-win-x64\node.exe' -Destination '%~dp0programa\node.exe' -Force"
if exist "%NODEZIP%" del /f /q "%NODEZIP%" >nul 2>&1
if exist "%NODETMP%" rd /s /q "%NODETMP%" >nul 2>&1
if exist "programa\node.exe" goto abrir
echo.
echo  Não consegui baixar o Node. Confira a internet e tente de novo,
echo  ou use o zip completo do EmiteJá, que já traz o programa\node.exe.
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

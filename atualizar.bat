@echo off
chcp 65001 >nul
setlocal
title Atualizar EmiteJá

rem O git reescreve este próprio arquivo durante a atualização. Para não quebrar no meio,
rem ele se copia para a pasta temporária e roda de lá, apontando para a pasta do programa.
if /i "%~1"=="--rodar" goto rodar
copy /y "%~f0" "%TEMP%\emiteja-atualizar.bat" >nul
"%TEMP%\emiteja-atualizar.bat" --rodar "%~dp0."

:rodar
rem pushd funciona também quando o programa está numa pasta de rede (\\servidor\...)
pushd "%~2"
if errorlevel 1 (
  echo Não consegui abrir a pasta do programa: %~2
  pause
  exit /b
)

echo.
echo  ===== Atualizar o EmiteJá pelo GitHub =====
echo.
echo  Pasta: %~2
echo  A pasta "dados" (empresas, certificados, senhas e notas) e o programa\node.exe não são tocados.
echo.
echo Buscando a versão mais nova no GitHub...

where git >nul 2>nul
if not errorlevel 1 goto temgit
echo Instalando o Git...
winget install -e --id Git.Git --accept-package-agreements --accept-source-agreements
set "PATH=%PATH%;C:\Program Files\Git\cmd"
where git >nul 2>nul
if not errorlevel 1 goto temgit
echo.
echo Não consegui instalar o Git. Instale pelo site https://git-scm.com e rode de novo.
goto fim

:temgit
rem safe.directory=*: a pasta no servidor pertence a outro usuário do Windows, e o git recusaria sem isto.
set "G=git -c safe.directory=* -c core.autocrlf=false"
if exist ".git" goto buscar
rem Primeira vez nesta pasta: cria o .git sem apagar nada. Os arquivos que já existem e são do
rem programa são trocados pela versão do GitHub; "dados" e o resto ficam como estão.
%G% init -q -b main
%G% remote add origin https://github.com/carldre32-crypto/EmiteJa

:buscar
%G% remote set-url origin https://github.com/carldre32-crypto/EmiteJa
%G% fetch origin main
if not errorlevel 1 goto baixou
echo.
echo Não consegui baixar. Se abriu uma janela do GitHub, faça o login e rode de novo.
goto fim

:baixou
rem reset --hard só troca os arquivos do programa (os que estão no GitHub).
rem Arquivos que não estão no GitHub, como "dados" e programa\node.exe, não são apagados.
%G% reset -q --hard origin/main
if errorlevel 1 (
  echo.
  echo Não consegui trocar os arquivos. Feche o EmiteJá em todos os computadores e rode de novo.
  goto fim
)

rem O EmiteJa.exe antigo não é mais usado: renomeia para ninguém abrir a versão velha sem querer.
if exist "EmiteJa.exe" ren "EmiteJa.exe" "EmiteJa-antigo.exe" >nul 2>&1

echo.
%G% --no-pager log -1 "--format=Versão instalada: %%cd - %%s" --date=format:%%d/%%m/%%Y
echo.
echo Pronto! A pasta "dados" (empresas, certificados, senhas e notas) foi mantida.
echo Quem estiver com o EmiteJá aberto precisa fechar e abrir de novo.
echo Agora abra o EmiteJa.bat
if exist "EmiteJa.exe" echo Aviso: o EmiteJa.exe antigo está aberto em algum computador. Feche-o e apague o arquivo.

:fim
echo.
pause
popd
endlocal
exit /b

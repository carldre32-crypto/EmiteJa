@echo off
setlocal
chcp 65001 >nul
title Atualizar EmiteJá
rem pushd funciona também quando o programa está numa pasta de rede (\\servidor\...)
pushd "%~dp0"

echo.
echo  ===== Atualizar o EmiteJá =====
echo.
echo  Este atualizador troca só o EmiteJa.exe e o LEIA-ME.
echo  A pasta "dados" (empresas, certificados, senhas e notas) não é tocada.
echo.

rem --- 1. Achar o zip: o que foi arrastado para cima deste arquivo, ou o mais novo em Downloads / nesta pasta
set "ZIP=%~1"
if defined ZIP goto temzip
set "ACHOU=%TEMP%\emiteja-zip.txt"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=@(); try{$p+=(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path}catch{}; $p+=(Join-Path $env:USERPROFILE 'Downloads'); $p+='%~dp0'.TrimEnd('\'); $z=Get-ChildItem -LiteralPath ($p|Select-Object -Unique|Where-Object{Test-Path -LiteralPath $_}) -Filter 'EmiteJa-windows*.zip' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if($z){$z.FullName}" > "%ACHOU%"
set /p ZIP=<"%ACHOU%"
del "%ACHOU%" >nul 2>&1
if defined ZIP goto temzip
echo  Não achei nenhum EmiteJa-windows*.zip em Downloads nem nesta pasta.
echo  Baixe o zip novo e rode de novo, ou arraste o zip para cima do atualizar.bat.
goto fim

:temzip
if not exist "%ZIP%" (
  echo  Arquivo não encontrado: "%ZIP%"
  goto fim
)
for %%A in ("%ZIP%") do echo  Versão nova: %%~nxA  ^(baixada em %%~tA^)
echo  Instalar em: %~dp0
echo.
choice /c SN /m " Instalar agora"
if errorlevel 2 goto fim

rem --- 2. Extrair numa pasta temporária
set "TMPX=%TEMP%\EmiteJa-atualizacao"
if exist "%TMPX%" rd /s /q "%TMPX%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '%ZIP%' -DestinationPath '%TMPX%' -Force"
set "NOVO="
for /r "%TMPX%" %%F in (EmiteJa.exe) do if exist "%%F" set "NOVO=%%F"
if defined NOVO goto extraiu
echo  O zip não tem o EmiteJa.exe. Nada foi alterado.
goto limpar

:extraiu
rem --- 3. Guardar a versão atual como EmiteJa-anterior.exe (dá para renomear mesmo com o programa aberto)
if exist "EmiteJa-anterior.exe" del /f /q "EmiteJa-anterior.exe" >nul 2>&1
if exist "EmiteJa-anterior.exe" ren "EmiteJa-anterior.exe" "EmiteJa-anterior-%RANDOM%.exe" >nul 2>&1
if not exist "EmiteJa.exe" goto copiar
ren "EmiteJa.exe" "EmiteJa-anterior.exe" >nul 2>&1
if not exist "EmiteJa.exe" goto copiar
echo  Não consegui trocar o EmiteJa.exe porque ele está em uso.
echo  Feche o EmiteJá em todos os computadores do escritório e rode de novo.
echo  Nada foi alterado.
goto limpar

:copiar
copy /y "%NOVO%" "EmiteJa.exe" >nul
if not errorlevel 1 goto copiou
echo  Falhou ao copiar a versão nova. Voltando a versão anterior.
if exist "EmiteJa-anterior.exe" ren "EmiteJa-anterior.exe" "EmiteJa.exe"
goto limpar

:copiou
for %%F in ("%NOVO%") do if exist "%%~dpFLEIA-ME.md" copy /y "%%~dpFLEIA-ME.md" "LEIA-ME.md" >nul
echo.
echo  Pronto, EmiteJá atualizado.
echo  A versão antiga ficou guardada como EmiteJa-anterior.exe.
echo  Quem estiver com o EmiteJá aberto precisa fechar e abrir de novo para pegar a versão nova.
echo.
choice /c SN /m " Abrir o EmiteJá agora"
if errorlevel 2 goto limpar
start "" "%~dp0EmiteJa.exe"

:limpar
if exist "%TMPX%" rd /s /q "%TMPX%" >nul 2>&1

:fim
echo.
pause
popd
endlocal

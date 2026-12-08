@echo off
setlocal
chcp 65001 >nul
title Atualizar EmiteJá
rem pushd funciona também quando o programa está numa pasta de rede (\\servidor\...)
pushd "%~dp0"
set "ABRIR="
set "ORIG="

echo.
echo  ===== Atualizar o EmiteJá =====
echo.
echo  Este atualizador troca só os arquivos do programa (pasta "programa", EmiteJa.bat e LEIA-ME).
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

rem --- 2. Extrair numa pasta temporária e achar programa\emiteja.cjs
set "TMPX=%TEMP%\EmiteJa-atualizacao"
if exist "%TMPX%" rd /s /q "%TMPX%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '%ZIP%' -DestinationPath '%TMPX%' -Force"
set "NOVO="
for /r "%TMPX%" %%F in (emiteja.cjs) do if exist "%%F" set "NOVO=%%~dpF"
if defined NOVO goto extraiu
echo  Este zip não tem a pasta "programa" (deve ser um zip antigo, do EmiteJa.exe). Nada foi alterado.
goto limpar

:extraiu
rem NOVO = ...\programa\   ORIG = pasta acima dela (onde ficam EmiteJa.bat e LEIA-ME)
for %%D in ("%NOVO:~0,-1%") do set "ORIG=%%~dpD"
if not exist "programa" mkdir "programa"

rem --- 3. Código do programa: guarda o atual como emiteja-anterior.cjs (dá para trocar com o EmiteJá aberto)
if exist "programa\emiteja.cjs" copy /y "programa\emiteja.cjs" "programa\emiteja-anterior.cjs" >nul
copy /y "%NOVO%emiteja.cjs" "programa\emiteja.cjs" >nul
if not errorlevel 1 goto node
echo  Falhou ao copiar o programa novo. Voltando a versão anterior.
if exist "programa\emiteja-anterior.cjs" copy /y "programa\emiteja-anterior.cjs" "programa\emiteja.cjs" >nul
goto limpar

:node
rem --- 4. node.exe: só troca se mudou (quase nunca muda)
set "NODEPEND="
rem Um zip só com o código (sem node.exe) também serve: aí o node.exe atual fica.
if not exist "%NOVO%node.exe" goto extras
if not exist "programa\node.exe" goto copianode
fc /b "%NOVO%node.exe" "programa\node.exe" >nul 2>&1
if not errorlevel 1 goto extras
if exist "programa\node-anterior.exe" del /f /q "programa\node-anterior.exe" >nul 2>&1
if exist "programa\node-anterior.exe" ren "programa\node-anterior.exe" "node-anterior-%RANDOM%.exe" >nul 2>&1
ren "programa\node.exe" "node-anterior.exe" >nul 2>&1
if not exist "programa\node.exe" goto copianode
set "NODEPEND=1"
goto extras

:copianode
copy /y "%NOVO%node.exe" "programa\node.exe" >nul
if errorlevel 1 if exist "programa\node-anterior.exe" ren "programa\node-anterior.exe" "node.exe"

:extras
rem --- 5. EmiteJa.bat e LEIA-ME
if exist "%ORIG%EmiteJa.bat" copy /y "%ORIG%EmiteJa.bat" "EmiteJa.bat" >nul
if exist "%ORIG%LEIA-ME.md" copy /y "%ORIG%LEIA-ME.md" "LEIA-ME.md" >nul
if exist "%NOVO%LICENSE-node.txt" copy /y "%NOVO%LICENSE-node.txt" "programa\LICENSE-node.txt" >nul

rem --- 6. O EmiteJa.exe antigo não é mais usado: renomeia para ninguém abrir a versão velha sem querer
set "EXEVELHO="
if exist "EmiteJa.exe" ren "EmiteJa.exe" "EmiteJa-antigo.exe" >nul 2>&1
if exist "EmiteJa.exe" set "EXEVELHO=1"

echo.
echo  Pronto, EmiteJá atualizado.
echo  Para abrir, use o EmiteJa.bat (dois cliques). A versão anterior ficou em programa\emiteja-anterior.cjs.
if defined NODEPEND echo  Aviso: o node.exe estava em uso e não foi trocado. Feche o EmiteJá em todos os computadores e rode o atualizar.bat de novo.
if defined EXEVELHO echo  Aviso: o EmiteJa.exe antigo está aberto em algum computador. Feche-o e apague o EmiteJa.exe; use só o EmiteJa.bat.
echo  Quem estiver com o EmiteJá aberto precisa fechar e abrir de novo para pegar a versão nova.
echo.
set "ABRIR="
choice /c SN /m " Abrir o EmiteJá agora"
if not errorlevel 2 set "ABRIR=1"

:limpar
rem --- 7. Troca o próprio atualizar.bat por último (o bloco entre parênteses é lido inteiro antes de rodar)
set "NOVOATU="
if defined ORIG if exist "%ORIG%atualizar.bat" set "NOVOATU=%ORIG%atualizar.bat"
popd
(
  if defined ABRIR start "" "%~dp0EmiteJa.bat"
  if defined NOVOATU copy /y "%NOVOATU%" "%~f0" >nul
  if exist "%TMPX%" rd /s /q "%TMPX%" >nul 2>&1
  echo.
  pause
  endlocal
  goto :eof
)

:fim
echo.
pause
popd
endlocal

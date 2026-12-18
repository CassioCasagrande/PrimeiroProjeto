@echo off
chcp 65001 >nul
title Sistema do Sitio de Eventos
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto semnode

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 goto nodeantigo

if exist node_modules goto iniciar
echo Instalando dependencias - so na primeira vez, aguarde...
call npm install
if errorlevel 1 goto falhainstalar

:iniciar
echo.
echo Iniciando o sistema. NAO feche esta janela enquanto estiver usando.
echo O navegador vai abrir em http://localhost:3000
echo Login inicial: admin   Senha: admin
echo.
start "" cmd /c "timeout /t 3 >nul & start http://localhost:3000"
node --no-warnings src\server.js
echo.
echo O sistema parou. Veja a mensagem acima.
pause
exit /b 0

:semnode
echo Node.js nao esta instalado.
echo Instale a versao LTS em https://nodejs.org e depois rode este arquivo de novo.
start "" https://nodejs.org
pause
exit /b 1

:nodeantigo
echo O Node.js instalado e antigo. E preciso a versao 22.13 ou mais nova.
echo Instale a versao LTS em https://nodejs.org e depois rode este arquivo de novo.
start "" https://nodejs.org
pause
exit /b 1

:falhainstalar
echo Nao foi possivel instalar as dependencias. Verifique a internet e tente de novo.
pause
exit /b 1

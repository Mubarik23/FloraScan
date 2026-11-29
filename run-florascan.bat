@echo off
title FloraScan - Full Stack Launcher
echo ========================================================
echo        FloraScan: Cloudflare Workers + React + MongoDB
echo ========================================================
echo.

echo Starting Backend API at http://127.0.0.1:8787 ...
start "FloraScan Backend" cmd /k "cd florascan\server && node src/server.js"

echo Starting Frontend Client at http://localhost:5173 ...
start "FloraScan Frontend" cmd /k "cd florascan\client && npm run dev"

timeout /t 2 >nul
start "" "http://localhost:5173"

echo.
echo ========================================================
echo All services launched!
echo - Frontend: http://localhost:5173
echo - Backend API: http://127.0.0.1:8787
echo ========================================================
pause

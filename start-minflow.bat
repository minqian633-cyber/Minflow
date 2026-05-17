@echo off
chcp 65001 >nul
title Minflow Canvas
cd /d D:\AI\Suju\Minflow
start "" powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:3020/canvas/projects'"
npm run dev
pause

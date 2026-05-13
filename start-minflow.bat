@echo off
title Minflow Canvas
cd /d D:\AI\Suju\Minflow
start "" powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:3020/studio/workflow'"
npm run dev
pause

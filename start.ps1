# 든든한끼 실행: 기록 서버(8000)와 화면(5173)을 각각 새 창으로 켠다
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\server'; .\.venv\Scripts\python -m uvicorn main:app --host 127.0.0.1 --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\web'; npm run dev -- --host"
Start-Sleep -Seconds 4
Start-Process "http://localhost:5173"

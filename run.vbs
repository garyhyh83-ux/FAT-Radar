Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)

sh.CurrentDirectory = base
sh.Run "docker compose up -d redis", 0, True

sh.CurrentDirectory = base & "\backend"
sh.Run "python -m uvicorn app.main:app --host 0.0.0.0 --port 8000", 0, False

sh.CurrentDirectory = base & "\frontend"
sh.Run "cmd /c npm run dev", 0, False

MsgBox "FAT-Radar started. Open http://localhost:5173/", 64, "FAT-Radar"

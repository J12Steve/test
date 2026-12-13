@echo off
chcp 65001 >nul
set "TARGET=%~dp0index.html"
set "SHORTCUT=%USERPROFILE%\Desktop\Song Anh Kids Coffee.lnk"
powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT%'); $s.TargetPath = '%TARGET%'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'Phan mem tich diem khu vui choi Song Anh Kids Coffee'; $s.Save()"
echo Da tao shortcut ngoai Desktop: %SHORTCUT%
pause

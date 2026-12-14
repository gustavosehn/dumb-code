run:
	npm start
background:
	powershell -NoProfile -Command "Start-Process cmd.exe -ArgumentList '/c npm start' -WorkingDirectory (Get-Location) -WindowStyle Hidden"
build:
	npm run build
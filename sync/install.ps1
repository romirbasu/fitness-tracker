# Installs the sync in %USERPROFILE%\.fitness-dashboard\app and runs it every hour.
# Safe to run again after changing the code. Undo: Unregister-ScheduledTask 'Fitness tracker sync'
$ErrorActionPreference = 'Stop'
$source = Split-Path $PSScriptRoot
$app = Join-Path $env:USERPROFILE '.fitness-dashboard\app'

New-Item -ItemType Directory -Force "$app\sync", "$app\data\nutrition" | Out-Null
Copy-Item "$source\sync\*.py", "$source\sync\*.txt", "$source\sync\*.json" "$app\sync"
Copy-Item "$source\.env" $app
if (-not (Test-Path "$app\data\state.json")) { Copy-Item "$source\data\state.json" "$app\data" }
if (-not (Test-Path "$app\.venv")) {
    & "$source\.venv\Scripts\python.exe" -m pip freeze | Out-File "$app\installed.txt" -Encoding ascii
    python -m venv "$app\.venv"
    & "$app\.venv\Scripts\python.exe" -m pip install -q --no-deps --disable-pip-version-check -r "$app\installed.txt"
}
# Adds what a newer version needs; everything already there stays as it is.
& "$app\.venv\Scripts\python.exe" -m pip install -q --no-deps --disable-pip-version-check -r "$app\sync\requirements.txt"
if ($LASTEXITCODE) { throw 'Installing the Python packages failed' }

$action = New-ScheduledTaskAction -Execute "$app\.venv\Scripts\pythonw.exe" -Argument 'sync\auto.py' -WorkingDirectory $app
$triggers = New-ScheduledTaskTrigger -Once -At '00:00' -RepetitionInterval (New-TimeSpan -Hours 1)
# A run missed while the PC was off happens soon after it is back on.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask 'Fitness tracker sync' -Action $action -Trigger $triggers -Settings $settings -Force | Out-Null
Write-Output "Installed in $app"

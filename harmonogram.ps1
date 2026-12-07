# Zadanie "akubetlab" w Harmonogramie zadan Windows (biezacy uzytkownik, bez hasla i bez okna): kupony z Inspiracji i zbieranie danych.
#   harmonogram.ps1                        codziennie o 10:00
#   harmonogram.ps1 -Times "10:00,17:30"   kilka razy dziennie
#   harmonogram.ps1 -Off                   zapisuje godziny, ale wylacza zadanie
#   harmonogram.ps1 -Remove                usuwa zadanie
#   harmonogram.ps1 -Show                  niczego nie zmienia
# Zawsze wypisuje stan jako JSON; korzysta z tego zakladka Automaty. -Exe: program z gotowej paczki. Bez niego Python: ze srodowiska programu (AkuBetLab.bat), a bez niego z PATH.
param([string]$Times = "10:00", [switch]$Off, [switch]$Remove, [switch]$Show, [string]$Exe = "")
$ErrorActionPreference = "Stop"
if ($Remove) {
    Get-ScheduledTask | Where-Object { $_.TaskName -eq "akubetlab" } | Unregister-ScheduledTask -Confirm:$false
} elseif (-not $Show) {
    if ($Exe) {
        if (-not (Test-Path $Exe)) { throw "Nie ma pliku: $Exe" }
        $action = New-ScheduledTaskAction -Execute "`"$Exe`"" -Argument "codziennie" -WorkingDirectory (Split-Path $Exe)
    } else {
    $python = "$env:LOCALAPPDATA\akubetlab\venv\Scripts\pythonw.exe"
    if (-not (Test-Path $python)) { $python = python -c "import sys, pathlib; print(pathlib.Path(sys.base_prefix, 'pythonw.exe'))" }
    if (-not (Test-Path $python)) { throw "Nie ma pythonw.exe: $python" }
    $action = New-ScheduledTaskAction -Execute $python -Argument "collect.py codziennie" -WorkingDirectory $PSScriptRoot
    }
    $triggers = @($Times.Split(",") | ForEach-Object {
        $at = [datetime]::ParseExact($_.Trim(), "HH:mm", [cultureinfo]::InvariantCulture)
        if ($at -lt (Get-Date)) { $at = $at.AddDays(1) }  # godzina, ktora dzis minela, nie jest zaleglym uruchomieniem
        New-ScheduledTaskTrigger -Daily -At $at
    })
    # wylaczony komputer o tej godzinie: zadanie rusza po wlaczeniu i zalogowaniu
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
    $settings.Enabled = -not $Off
    Register-ScheduledTask -TaskName "akubetlab" -Action $action -Trigger $triggers -Settings $settings -Force `
        -Description "AkuBetLab: kupony z Inspiracji, kursy i wyniki, rozliczenie kuponow, symulator" | Out-Null
}
$task = Get-ScheduledTask | Where-Object { $_.TaskName -eq "akubetlab" }
if (-not $task) { '{"exists":false,"enabled":false,"running":false,"times":[],"next":null}'; exit 0 }
$next = ($task | Get-ScheduledTaskInfo).NextRunTime
[ordered]@{
    exists = $true
    enabled = $task.Settings.Enabled
    running = "$($task.State)" -eq "Running"
    times = @($task.Triggers | ForEach-Object { $_.StartBoundary.Substring(11, 5) } | Sort-Object)
    next = if ($next -and $task.Settings.Enabled) { $next.ToString("yyyy-MM-ddTHH:mm:ss") } else { $null }
} | ConvertTo-Json -Compress

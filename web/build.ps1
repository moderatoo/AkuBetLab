# Buduje front poza OneDrive (node_modules to dziesiatki tysiecy plikow); w projekcie zostaje tylko web\dist.
$ErrorActionPreference = "Stop"
$work = "$env:LOCALAPPDATA\akubetlab\web"
robocopy $PSScriptRoot $work /MIR /XD node_modules dist .git /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy: $LASTEXITCODE" }
Push-Location $work
try {
    npm ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw "npm ci" }
    npm run build
    if ($LASTEXITCODE) { throw "npm run build" }
    robocopy "$work\dist" "$PSScriptRoot\dist" /MIR /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy: $LASTEXITCODE" }
} finally { Pop-Location }
Write-Host "Gotowe: web\dist"
exit 0

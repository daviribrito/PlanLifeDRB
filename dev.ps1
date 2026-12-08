# Inicia a API e o front do PlanLifeDRB com o Node portátil — funciona de qualquer pasta:
#   & "C:\...\PlanLifeDRB\dev.ps1"      ou, na raiz do projeto:  .\dev.ps1
# A API abre numa janela separada; o front roda nesta. Feche com Ctrl+C.
$root = $PSScriptRoot
$env:PATH = "$root\.tools\node;$env:PATH"
Set-Location $root
if (-not (Test-Path "$root\node_modules")) { npm install }

$apiUp = $false
try { $apiUp = (Invoke-RestMethod http://127.0.0.1:3333/api/health -TimeoutSec 2).status -eq 'ok' } catch {}
if (-not $apiUp) {
  Start-Process powershell -ArgumentList '-NoExit', '-Command', "`$env:PATH='$root\.tools\node;'+`$env:PATH; Set-Location '$root'; npm run dev:api"
}
Write-Host "`n  Abra http://localhost:5173`n" -ForegroundColor Cyan
npm run dev:web

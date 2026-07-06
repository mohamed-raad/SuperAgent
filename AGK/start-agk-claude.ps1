$ErrorActionPreference = "Continue"

Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  Autonomous Gateway Kernel + Claude Code" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

# Load API keys from .env (only provider keys, NOT ANTHROPIC_*)
$envFile = Join-Path $PSScriptRoot ".env"
if (Test-Path $envFile) {
    Get-Content $envFile | ForEach-Object {
        if ($_ -match "^(CEREBRAS|GROQ|GEMINI|NVIDIA|MISTRAL)_API_KEY=(.*)$") {
            [System.Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
        }
    }
    Write-Host "[OK] Loaded provider API keys" -ForegroundColor Green
}

# Check if server is running
$serverRunning = $false
try {
    $response = Invoke-RestMethod -Uri "http://localhost:8080/health" -TimeoutSec 2 -ErrorAction Stop
    if ($response.status -eq "ok") { $serverRunning = $true }
} catch {}

if (-not $serverRunning) {
    Write-Host "[...] Starting AGK server..." -ForegroundColor Yellow
    $serverProcess = Start-Process -FilePath "npm" -ArgumentList "run", "dev" -WorkingDirectory $PSScriptRoot -PassThru -WindowStyle Minimized

    $maxWait = 15; $waited = 0
    while ($waited -lt $maxWait) {
        Start-Sleep -Seconds 1; $waited++
        try {
            $r = Invoke-RestMethod -Uri "http://localhost:8080/health" -TimeoutSec 1 -ErrorAction Stop
            if ($r.status -eq "ok") { Write-Host "[OK] Server started" -ForegroundColor Green; break }
        } catch {}
    }
    if ($waited -ge $maxWait) { Write-Host "[!!] Server may not have started" -ForegroundColor Red }
} else {
    Write-Host "[OK] Server already running" -ForegroundColor Green
}

Write-Host ""
Write-Host "  Backend:  http://localhost:8080" -ForegroundColor DarkGray
Write-Host "  Model:    agk/agk" -ForegroundColor DarkGray
Write-Host ""

$settings = '{"env":{"ANTHROPIC_BASE_URL":"http://localhost:8080","ANTHROPIC_AUTH_TOKEN":"agk","ANTHROPIC_API_KEY":"","CLAUDE_CODE_ATTRIBUTION_HEADER":"0","CLAUDE_CODE_ENABLE_TELEMETRY":"0"}}'
claude --settings $settings --model agk/agk --bare --exclude-dynamic-system-prompt-sections @args

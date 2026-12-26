param(
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectDir

# Ensure Node.js is available in PATH
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  if (Test-Path 'C:\Program Files\nodejs\node.exe') {
    $env:PATH = "C:\Program Files\nodejs;$env:PATH"
  } else {
    Write-Host '[ERROR] Node.js not found. Please install Node.js LTS first.' -ForegroundColor Red
    Read-Host 'Press Enter to exit'
    exit 1
  }
}

# Resolve PORT from .env.local -> .env -> default 3000
$port = 3000
foreach ($envFile in @('.env.local', '.env')) {
  $fullEnvPath = Join-Path $projectDir $envFile
  if (Test-Path -LiteralPath $fullEnvPath) {
    $match = Select-String -LiteralPath $fullEnvPath -Pattern '^\s*PORT\s*=\s*"?(\d+)"?' | Select-Object -First 1
    if ($match) {
      $port = [int]$match.Matches[0].Groups[1].Value
      break
    }
  }
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host '  AIS RAN Pulse - 1-Click Refresh & Start Server' -ForegroundColor Green
Write-Host "  Project : $projectDir" -ForegroundColor DarkGray
Write-Host "  Node.js : $(node -v) | Port: $port" -ForegroundColor DarkGray
Write-Host '============================================================' -ForegroundColor Cyan
Write-Host ''

# Step 1: Stop any existing process listening on $port (fast netstat lookup)
Write-Host "[1/3] Checking for existing server on port $port..." -ForegroundColor Yellow
$pidsToKill = @()
$netstatLines = netstat -ano -p TCP 2>$null | Select-String ":$port\s+.*LISTENING\s+(\d+)\s*$"
foreach ($line in $netstatLines) {
  $pidsToKill += [int]$line.Matches[0].Groups[1].Value
}
$pidsToKill = $pidsToKill | Select-Object -Unique

if ($pidsToKill.Count -gt 0) {
  foreach ($procId in $pidsToKill) {
    if ($procId -gt 0 -and $procId -ne $PID) {
      try {
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        Write-Host "      Stopping PID $procId ($($proc.ProcessName))..." -ForegroundColor DarkYellow
        Stop-Process -Id $procId -Force -ErrorAction Stop
      } catch {
        Write-Host "      Could not stop PID ${procId}: $($_.Exception.Message)" -ForegroundColor Red
      }
    }
  }
  Start-Sleep -Milliseconds 800
  Write-Host '      Previous server stopped.' -ForegroundColor Green
} else {
  Write-Host "      Port $port is free." -ForegroundColor Green
}

# Step 2: Check node_modules
$tsxCli = Join-Path $projectDir 'node_modules\tsx\dist\cli.mjs'
if (-not (Test-Path -LiteralPath $tsxCli)) {
  Write-Host '[ERROR] node_modules not found. Please run npm.cmd install first.' -ForegroundColor Red
  Read-Host 'Press Enter to exit'
  exit 1
}

if ($DryRun) {
  Write-Host "[DRY-RUN OK] Resolved dir, Node $(node -v), port $port, and tsx CLI." -ForegroundColor Green
  exit 0
}

# Step 3: Schedule browser auto-open once server responds
Write-Host "[2/3] Starting RAN Pulse server on http://localhost:$port ..." -ForegroundColor Yellow
$url = "http://localhost:$port/"
Start-Job -ScriptBlock {
  param($targetPort, $targetUrl)
  $deadline = (Get-Date).AddSeconds(25)
  while ((Get-Date) -lt $deadline) {
    try {
      $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$targetPort/api/v1/auth/identities" -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) {
        Start-Process $targetUrl
        break
      }
    } catch {
      Start-Sleep -Milliseconds 400
    }
  }
} -ArgumentList $port, $url | Out-Null

Write-Host "[3/3] Browser will open automatically at $url (Press Ctrl+C to stop)" -ForegroundColor Green
Write-Host ''

& node $tsxCli 'server.ts'
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
  Write-Host ''
  Write-Host "[ERROR] Server exited with code $exitCode." -ForegroundColor Red
  Read-Host 'Press Enter to close'
}
exit $exitCode

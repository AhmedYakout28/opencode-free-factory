<#
.SYNOPSIS
    Starts the Ultimate Free AI Factory - initializes all services, verifies health, launches OpenCode.
    
.DESCRIPTION
    This script:
    1. Starts Ollama server with optimal context length
    2. Starts LM Studio server (if available)
    3. Verifies all API keys are configured
    4. Runs health checks on all providers
    5. Shows status dashboard
    6. Launches OpenCode with the factory config
#>

param(
    [switch]$NoOpenCode,
    [switch]$LocalOnly,
    [switch]$SkipHealthCheck
)

$ErrorActionPreference = 'Continue'

Write-Host "╔══════════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║     🏭 ULTIMATE FREE AI FACTORY - STARTUP SEQUENCE          ║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════════════════════╝" -ForegroundColor Cyan

$basePath = "$env:USERPROFILE\.config\opencode"
$workflowPath = "$basePath\workflow"

# --- 1. Start Ollama ---
Write-Host "`n[1/6] Starting Ollama server..." -ForegroundColor Yellow
$ollamaRunning = Get-Process ollama -ErrorAction SilentlyContinue
if (-not $ollamaRunning) {
    $env:OLLAMA_CONTEXT_LENGTH = "65536"
    $ollamaProcess = Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden -PassThru
    Start-Sleep 3
    Write-Host "  ✅ Ollama started (PID: $($ollamaProcess.Id))" -ForegroundColor Green
} else {
    Write-Host "  ✅ Ollama already running (PID: $($ollamaRunning.Id))" -ForegroundColor Green
}

# Verify Ollama
try {
    $tags = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -ErrorAction Stop
    $modelCount = $tags.models.Count
    Write-Host "  📦 $modelCount models available" -ForegroundColor Cyan
    $tags.models | ForEach-Object {
        $gpu = if ($_.details -and $_.details.parameter_size) { "✓" } else { "?" }
        Write-Host "    $gpu $($_.name) - $([math]::Round($_.size/1GB, 1)) GB" -ForegroundColor Gray
    }
} catch {
    Write-Host "  ⚠️  Ollama not responding yet" -ForegroundColor Yellow
}

# --- 2. Start LM Studio (if installed) ---
Write-Host "`n[2/6] Checking LM Studio..." -ForegroundColor Yellow
$lmsPath = "$env:LOCALAPPDATA\Programs\LM Studio\lms.exe"
if (Test-Path $lmsPath) {
    $lmsRunning = Get-Process "lms" -ErrorAction SilentlyContinue
    if (-not $lmsRunning) {
        Write-Host "  Starting LM Studio server..." -ForegroundColor Yellow
        Start-Process $lmsPath -ArgumentList "server start --port 1234" -WindowStyle Hidden
        Start-Sleep 2
    }
    try {
        $models = Invoke-RestMethod -Uri "http://127.0.0.1:1234/v1/models" -ErrorAction Stop
        Write-Host "  ✅ LM Studio running - $($models.data.Count) models loaded" -ForegroundColor Green
    } catch {
        Write-Host "  ⚠️  LM Studio server not responding" -ForegroundColor Yellow
    }
} else {
    Write-Host "  ℹ️  LM Studio not installed (optional)" -ForegroundColor Gray
}

# --- 3. Check vLLM ---
Write-Host "`n[3/6] Checking vLLM..." -ForegroundColor Yellow
try {
    $vllm = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -ErrorAction Stop
    Write-Host "  ✅ vLLM running" -ForegroundColor Green
} catch {
    Write-Host "  ℹ️  vLLM not running (optional - for high-throughput local)" -ForegroundColor Gray
}

# --- 4. Verify API Keys ---
Write-Host "`n[4/6] Verifying API Keys..." -ForegroundColor Yellow
$requiredKeys = @(
    "OPENROUTER_API_KEY",
    "GOOGLE_API_KEY",
    "GROQ_API_KEY",
    "REQUESTY_API_KEY",
    "UNOROUTER_API_KEY",
    "KILO_API_KEY",
    "NVIDIA_API_KEY",
    "CLOUDFLARE_API_KEY",
    "CLOUDFLARE_ACCOUNT_ID",
    "GITHUB_COPILOT_TOKEN"
)

$configured = 0
$missing = @()
foreach ($key in $requiredKeys) {
    $val = [Environment]::GetEnvironmentVariable($key, "User")
    if ($val) {
        $configured++
        Write-Host "  ✅ $key" -ForegroundColor Green
    } else {
        $missing += $key
        Write-Host "  ❌ $key" -ForegroundColor Red
    }
}
Write-Host "  Configured: $configured / $($requiredKeys.Count)" -ForegroundColor Cyan
if ($missing.Count -gt 0) {
    Write-Host "`n  ⚠️  Missing keys (optional but recommended for full fallback):" -ForegroundColor Yellow
    $missing | ForEach-Object { Write-Host "    $_" -ForegroundColor Gray }
    Write-Host "`n  Set with: [Environment]::SetEnvironmentVariable('KEY_NAME', 'value', 'User')" -ForegroundColor Gray
}

# --- 5. Health Check Providers ---
if (-not $SkipHealthCheck) {
    Write-Host "`n[5/6] Health Checking Providers..." -ForegroundColor Yellow
    
    $providers = @(
        @{ Name="OpenRouter"; Url="https://openrouter.ai/api/v1/models"; Key=$env:OPENROUTER_API_KEY },
        @{ Name="Google AI"; Url="https://generativelanguage.googleapis.com/v1beta/models"; Key=$env:GOOGLE_API_KEY },
        @{ Name="Groq"; Url="https://api.groq.com/openai/v1/models"; Key=$env:GROQ_API_KEY },
        @{ Name="Requesty"; Url="https://router.requesty.ai/v1/models"; Key=$env:REQUESTY_API_KEY },
        @{ Name="UnoRouter"; Url="https://api.unorouter.com/v1/models"; Key=$env:UNOROUTER_API_KEY }
    )
    
    foreach ($p in $providers) {
        if (-not $p.Key) {
            Write-Host "  ⏭️  $($p.Name) - No API key" -ForegroundColor Gray
            continue
        }
        try {
            $headers = @{ Authorization = "Bearer $($p.Key)" }
            $resp = Invoke-RestMethod -Uri $p.Url -Headers $headers -TimeoutSec 10 -ErrorAction Stop
            $modelCount = if ($resp.data) { $resp.data.Count } elseif ($resp.models) { $resp.models.Count } else { "?" }
            Write-Host "  ✅ $($p.Name) - $modelCount models accessible" -ForegroundColor Green
        } catch {
            Write-Host "  ❌ $($p.Name) - Failed: $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

# --- 6. Show Factory Status ---
Write-Host "`n[6/6] Factory Status Dashboard" -ForegroundColor Yellow
Write-Host "═══════════════════════════════" -ForegroundColor Cyan

# Check config files
$configs = @(
    "opencode.json",
    "opencode-model-router.overrides.jsonc",
    "opencode-fallback.jsonc",
    "free-model-router.json"
)
foreach ($c in $configs) {
    $path = "$basePath\$c"
    if (Test-Path $path) {
        Write-Host "  ✅ $c" -ForegroundColor Green
    } else {
        Write-Host "  ❌ $c MISSING" -ForegroundColor Red
    }
}

# Show agent config
$cfg = Get-Content "$basePath\opencode.json" -Raw | ConvertFrom-Json -Depth 10
Write-Host "`n  Agents:" -ForegroundColor Cyan
foreach ($a in @('maestro', 'planner', 'critic', 'executor', 'verifier')) {
    $m = $cfg.agent.$a.model
    Write-Host "    $a → $m" -ForegroundColor Gray
}

# Show router config
$router = Get-Content "$basePath\opencode-model-router.overrides.jsonc" -Raw -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
Write-Host "`n  Router:" -ForegroundColor Cyan
Write-Host "    Preset: $($router.activePreset)" -ForegroundColor Gray
Write-Host "    Mode:   $($router.activeMode)" -ForegroundColor Gray

# Fallback chain depth
$fallback = Get-Content "$basePath\opencode-fallback.jsonc" -Raw -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
Write-Host "`n  Fallback Depth:" -ForegroundColor Cyan
Write-Host "    Global: $($fallback.fallback_models.Count) models" -ForegroundColor Gray
foreach ($a in @('maestro', 'planner', 'critic', 'executor', 'verifier')) {
    $len = $fallback.agents.$a.fallback_models.Count
    Write-Host "    ${a}: $len models" -ForegroundColor Gray
}

# --- Launch OpenCode ---
if (-not $NoOpenCode) {
    Write-Host "`n🚀 Launching OpenCode..." -ForegroundColor Cyan
    if ($LocalOnly) {
        Write-Host "   Mode: LOCAL ONLY (preset: local-unlimited)" -ForegroundColor Yellow
        $env:OPENCODE_MODEL = "ollama/qwen3.8-27b-65536"
    }
    
    # Check if opencode is in PATH
    if (Get-Command opencode -ErrorAction SilentlyContinue) {
        Write-Host "`n   Starting OpenCode... (Ctrl+C to stop)" -ForegroundColor Green
        opencode
    } else {
        Write-Host "   ❌ 'opencode' not in PATH. Install with: npm install -g opencode-ai" -ForegroundColor Red
        Write-Host "   Or run: curl -fsSL https://opencode.ai/install | bash" -ForegroundColor Yellow
    }
} else {
    Write-Host "`n✅ Factory initialized. Run 'opencode' manually to start." -ForegroundColor Green
}

Write-Host "`n══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "QUICK COMMANDS IN OPENCODE:" -ForegroundColor Cyan
Write-Host "  /build <task>        - Run full workflow (plan→critic→execute→verify)" -ForegroundColor Gray
Write-Host "  /resume              - Resume from last checkpoint" -ForegroundColor Gray
Write-Host "  /tiers               - Show model router tiers" -ForegroundColor Gray
Write-Host "  /router status       - Show routing status" -ForegroundColor Gray
Write-Host "  /budget budget|quality|deep|local-only" -ForegroundColor Gray
Write-Host "  /preset <name>       - Switch provider preset" -ForegroundColor Gray
Write-Host "  /free on|off|auto    - Free model router toggle" -ForegroundColor Gray
Write-Host "  @free <model> <task> - One-shot free model" -ForegroundColor Gray
Write-Host "`nEXTERNAL CONTROL:" -ForegroundColor Cyan
Write-Host "  .\switch-models.ps1 -List                    # Show current config" -ForegroundColor Gray
Write-Host "  .\switch-models.ps1 -Preset local-unlimited  # Force local only" -ForegroundColor Gray
Write-Host "  .\setup-local-models.ps1 -Auto               # Setup best local models" -ForegroundColor Gray
Write-Host "══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
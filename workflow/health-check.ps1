<#
.SYNOPSIS
    Comprehensive health check for the Ultimate Free AI Factory.
    Verifies all components, fallback chains, and measures performance.
#>

param(
    [switch]$Full,
    [switch]$Benchmark
)

$ErrorActionPreference = 'Continue'

Write-Host "╔══════════════════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║     🏥 ULTIMATE FREE AI FACTORY - HEALTH CHECK              ║" -ForegroundColor Cyan
Write-Host "╚══════════════════════════════════════════════════════════════╝" -ForegroundColor Cyan

$basePath = "$env:USERPROFILE\.config\opencode"
$passed = 0
$failed = 0
$warnings = 0

function Test-Item($name, $scriptBlock, $critical = $true) {
    Write-Host "`n  Testing: $name..." -NoNewline -ForegroundColor Yellow
    try {
        $result = & $scriptBlock
        if ($result) {
            Write-Host " ✅ PASS" -ForegroundColor Green
            $global:passed++
            return $true
        } else {
            Write-Host " ❌ FAIL" -ForegroundColor Red
            $global:failed++
            return $false
        }
    } catch {
        Write-Host " ⚠️  ERROR: $($_.Exception.Message)" -ForegroundColor Yellow
        $global:warnings++
        return $false
    }
}

# --- 1. Config Files ---
Test-Item "Master Config (opencode.json)" {
    $cfg = Get-Content "$basePath\opencode.json" -Raw -ErrorAction Stop | ConvertFrom-Json -Depth 10
    $cfg.plugins -and $cfg.providers -and $cfg.agent
}

Test-Item "Model Router Overrides" {
    $cfg = Get-Content "$basePath\opencode-model-router.overrides.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $cfg.activePreset -and $cfg.presets -and $cfg.fallback -and $cfg.agents
}

Test-Item "Runtime Fallback Config" {
    $cfg = Get-Content "$basePath\opencode-fallback.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $cfg.enabled -and $cfg.fallback_models.Count -gt 10 -and $cfg.agents
}

Test-Item "Free Model Router Config" {
    $cfg = Get-Content "$basePath\free-model-router.json" -Raw -ErrorAction Stop | ConvertFrom-Json -Depth 10
    $cfg.prefer -and $cfg.mode -eq 'zdr-only'
}

# --- 2. Local Infrastructure ---
Test-Item "Ollama Server" {
    $resp = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -ErrorAction Stop
    $resp.models.Count -gt 0
}

Test-Item "Ollama Context Length (64K+)" {
    $ps = ollama ps
    $ps -match '65536|131072|262144|1048576'
}

Test-Item "Ollama GPU Usage (100% GPU)" {
    $ps = ollama ps
    $ps -match '100% GPU'
}

Test-Item "LM Studio Server" {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:1234/v1/models" -ErrorAction Stop
        $true
    } catch { $false }
} $false

Test-Item "vLLM Server" {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health" -ErrorAction Stop
        $true
    } catch { $false }
} $false

# --- 3. Cloud Providers ---
$cloudProviders = @(
    @{ Name="OpenRouter"; Key=$env:OPENROUTER_API_KEY; Url="https://openrouter.ai/api/v1/models" },
    @{ Name="Google AI Studio"; Key=$env:GOOGLE_API_KEY; Url="https://generativelanguage.googleapis.com/v1beta/models" },
    @{ Name="Groq"; Key=$env:GROQ_API_KEY; Url="https://api.groq.com/openai/v1/models" },
    @{ Name="Requesty"; Key=$env:REQUESTY_API_KEY; Url="https://router.requesty.ai/v1/models" },
    @{ Name="UnoRouter"; Key=$env:UNOROUTER_API_KEY; Url="https://api.unorouter.com/v1/models" },
    @{ Name="Kilo"; Key=$env:KILO_API_KEY; Url="https://api.kilo.ai/v1/models" },
    @{ Name="NVIDIA Build"; Key=$env:NVIDIA_API_KEY; Url="https://integrate.api.nvidia.com/v1/models" },
    @{ Name="Cloudflare Workers AI"; Key=$env:CLOUDFLARE_API_KEY; Url="https://api.cloudflare.com/client/v4/accounts/$env:CLOUDFLARE_ACCOUNT_ID/ai/v1/models" }
)

foreach ($p in $cloudProviders) {
    Test-Item "$($p.Name) API" {
        if (-not $p.Key) { return $false }
        $headers = @{ Authorization = "Bearer $($p.Key)" }
        $resp = Invoke-RestMethod -Uri $p.Url -Headers $headers -TimeoutSec 10 -ErrorAction Stop
        $true
    } $false
}

# --- 4. Fallback Chain Integrity ---
Test-Item "Global Fallback Chain Depth (>15)" {
    $cfg = Get-Content "$basePath\opencode-fallback.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $cfg.fallback_models.Count -ge 15
}

Test-Item "Per-Agent Fallback Chains" {
    $cfg = Get-Content "$basePath\opencode-fallback.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $agents = @('maestro', 'planner', 'critic', 'executor', 'verifier')
    $allOk = $true
    foreach ($a in $agents) {
        if (-not $cfg.agents.$a -or $cfg.agents.$a.fallback_models.Count -lt 5) {
            $allOk = $false
        }
    }
    $allOk
}

Test-Item "Local Models in Final Fallback" {
    $cfg = Get-Content "$basePath\opencode-fallback.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $lastModels = $cfg.fallback_models | Select-Object -Last 10
    $hasLocal = $false
    foreach ($m in $lastModels) {
        if ($m -match '^ollama/|^lmstudio/|^vllm/') { $hasLocal = $true; break }
    }
    $hasLocal
}

# --- 5. Model Router Tiers ---
Test-Item "Three Tiers Configured (fast/medium/heavy)" {
    $cfg = Get-Content "$basePath\opencode-model-router.overrides.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $preset = $cfg.presets.$cfg.activePreset
    $preset.fast -and $preset.medium -and $preset.heavy
}

Test-Item "Agent-Tier Mapping" {
    $cfg = Get-Content "$basePath\opencode-model-router.overrides.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $cfg.agents.maestro.tier -eq 'medium' -and
    $cfg.agents.planner.tier -eq 'fast' -and
    $cfg.agents.critic.tier -eq 'heavy' -and
    $cfg.agents.executor.tier -eq 'medium' -and
    $cfg.agents.verifier.tier -eq 'medium'
}

Test-Item "Provider Fallback Chains" {
    $cfg = Get-Content "$basePath\opencode-model-router.overrides.jsonc" -Raw -ErrorAction Stop -replace '(?s)/\*.*?\*/', '' -replace '(?m)^\s*//.*$', '' | ConvertFrom-Json -Depth 10
    $cfg.fallback.global.Count -gt 5
}

# --- 6. Workflow Agents ---
Test-Item "Workflow Agent Files Exist" {
    $agents = @('maestro.md', 'planner.md', 'critic.md', 'executor.md', 'verifier.md')
    $allExist = $true
    foreach ($a in $agents) {
        if (-not (Test-Path "$basePath\agents\$a")) { $allExist = $false }
    }
    $allExist
} $false

Test-Item "Workflow Commands Exist" {
    Test-Path "$basePath\commands\build.md" -and Test-Path "$basePath\commands\resume.md"
} $false

Test-Item "State Persistence Directory" {
    Test-Path "$basePath\work"
} $false

# --- Summary ---
Write-Host "`n══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "HEALTH CHECK SUMMARY" -ForegroundColor Cyan
Write-Host "══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  ✅ Passed:  $passed" -ForegroundColor Green
Write-Host "  ❌ Failed:  $failed" -ForegroundColor Red
Write-Host "  ⚠️  Warnings: $warnings" -ForegroundColor Yellow

$total = $passed + $failed + $warnings
$score = if ($total -gt 0) { [math]::Round($passed / $total * 100) } else { 0 }
Write-Host "`n  Factory Health Score: $score%" -ForegroundColor (if ($score -ge 80) { "Green" } elseif ($score -ge 60) { "Yellow" } else { "Red" })

if ($score -ge 90) {
    Write-Host "`n🎉 EXCELLENT - Factory is fully operational!" -ForegroundColor Green
} elseif ($score -ge 70) {
    Write-Host "`n✅ GOOD - Minor issues, but factory will work" -ForegroundColor Yellow
} elseif ($score -ge 50) {
    Write-Host "`n⚠️  DEGRADED - Several components need attention" -ForegroundColor Yellow
} else {
    Write-Host "`n❌ CRITICAL - Factory not ready, fix failed items" -ForegroundColor Red
}

# --- Benchmark Mode ---
if ($Benchmark) {
    Write-Host "`n══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
    Write-Host "RUNNING BENCHMARKS..." -ForegroundColor Cyan
    Write-Host "══════════════════════════════════════════════════════════════" -ForegroundColor Cyan
    
    $testPrompt = "Write a hello world function in Python"
    $modelsToTest = @(
        "ollama/qwen3.8-27b-65536",
        "ollama/qwen3-coder-30b-65536",
        "ollama/flint-40b-65536",
        "ollama/mimo-v2.6-9b-65536"
    )
    
    foreach ($model in $modelsToTest) {
        Write-Host "`n  Benchmarking $model..." -ForegroundColor Yellow
        try {
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            $result = ollama run $model $testPrompt
            $sw.Stop()
            $tokens = $result.Length / 4  # rough estimate
            $tps = [math]::Round($tokens / $sw.Elapsed.TotalSeconds, 1)
            Write-Host "    Time: $($sw.Elapsed.TotalSeconds)s | Est. tokens: $tokens | Speed: $tps tok/s" -ForegroundColor Green
        } catch {
            Write-Host "    Failed: $($_.Exception.Message)" -ForegroundColor Red
        }
    }
}

exit $failed
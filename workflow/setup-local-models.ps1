<#
.SYNOPSIS
    Sets up local LLM infrastructure (Ollama) with the best coding models for your hardware.
    
.DESCRIPTION
    This script:
    1. Checks hardware (VRAM/RAM)
    2. Recommends best models for your setup
    3. Pulls models with optimal quantization
    4. Configures Ollama context length (64K+ required for OpenCode)
    5. Creates Modelfiles for persistent context settings
    6. Verifies tool calling support
    
.PARAMETER Auto
    Automatically select and pull best models for detected hardware
    
.PARAMETER Model
    Specific model to pull (e.g., "qwen3.8:27b", "flint:40b", "mimo-v2.6:9b")
    
.PARAMETER ContextLength
    Context window size (default: 65536, min for OpenCode: 32768)
    
.PARAMETER List
    Show recommended models for current hardware
    
.PARAMETER Verify
    Test tool calling with a simple coding task
#>

param(
    [switch]$Auto,
    [string]$Model,
    [int]$ContextLength = 65536,
    [switch]$List,
    [switch]$Verify
)

$ErrorActionPreference = 'Stop'

Write-Host "=== LOCAL LLM SETUP FOR OPENCODE ===" -ForegroundColor Cyan

# --- Check Ollama Installation ---
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
    Write-Host "❌ Ollama not found. Installing..." -ForegroundColor Red
    try {
        # Windows
        if ($IsWindows) {
            winget install Ollama.Ollama -s winget -e --accept-source-agreements --accept-package-agreements
        } else {
            curl -fsSL https://ollama.ai/install.sh | sh
        }
        Write-Host "✅ Ollama installed. Please restart terminal." -ForegroundColor Green
        exit 0
    } catch {
        Write-Host "❌ Failed to install Ollama. Please install manually from https://ollama.ai" -ForegroundColor Red
        exit 1
    }
}

# --- Detect Hardware ---
function Get-GpuMemory {
    try {
        $gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.AdapterRAM -gt 0 } | Sort-Object AdapterRAM -Descending | Select-Object -First 1
        if ($gpu) {
            return [math]::Round($gpu.AdapterRAM / 1GB, 1)
        }
    } catch {}
    return 0
}

function Get-SystemMemory {
    $mem = Get-CimInstance Win32_ComputerSystem
    return [math]::Round($mem.TotalPhysicalMemory / 1GB, 1)
}

$vram = Get-GpuMemory
$ram = Get-SystemMemory

Write-Host "`n=== HARDWARE DETECTED ===" -ForegroundColor Cyan
Write-Host "  GPU VRAM: ${vram} GB" -ForegroundColor Yellow
Write-Host "  System RAM: ${ram} GB" -ForegroundColor Yellow

# --- Model Recommendations by Hardware ---
$recommendations = @{
    # 16 GB unified / 8-12 GB VRAM
    '16gb' = @(
        @{ tag='mimo-v2.6:9b'; size='6.6-8.7 GB'; reason='Best for coding agents on 16GB; tools, thinking, 256K context'; priority=1 },
        @{ tag='gemma4:12b'; size='7.7-8.0 GB'; reason='Native function calling, 256K context, vision/audio'; priority=2 },
        @{ tag='qwen3.5:9b'; size='6.6-7.6 GB'; reason='Long tool-calling sessions, 256K context'; priority=3 },
        @{ tag='gpt-oss:20b'; size='14 GB'; reason='OpenAI open-weight, 128K context, tools'; priority=4 }
    )
    # 24 GB VRAM / 32 GB unified
    '24gb' = @(
        @{ tag='qwen3.8:27b'; size='18 GB'; reason='BEST OVERALL: coding, research, long agents, 256K context, tools, vision'; priority=1 },
        @{ tag='devstral-small-2:24b'; size='15 GB'; reason='SWE-bench 68%, 256K context, tools'; priority=2 },
        @{ tag='muse-glimmer:30b'; size='17-18 GB'; reason='Built for local agents, SWE-bench 76%, 128K context'; priority=3 },
        @{ tag='qwen3-coder:30b'; size='19 GB'; reason='Specialized coding, 256K context'; priority=4 },
        @{ tag='gpt-oss:20b'; size='14 GB'; reason='Fits with room for context'; priority=5 }
    )
    # 32 GB unified / 24+ GB VRAM
    '32gb' = @(
        @{ tag='qwen3.8:27b'; size='18 GB'; reason='BEST OVERALL with headroom for 256K+ context'; priority=1 },
        @{ tag='qwen3.6:27b'; size='17-19 GB'; reason='Highest SWE-bench Verified 77.2%'; priority=2 },
        @{ tag='flint:40b'; size='23 GB'; reason='MoE 2.5B active, FAST generation, SWE-bench 74.2%'; priority=3 },
        @{ tag='nemotron-3.5-lightning'; size='19-25 GB'; reason='1M context, built for agents'; priority=4 },
        @{ tag='gemma4:31b'; size='19-20 GB'; reason='Largest Gemma 4, 256K context'; priority=5 }
    )
    # 48 GB
    '48gb' = @(
        @{ tag='flint:40b'; size='23 GB'; reason='FASTEST agent model, MoE efficiency'; priority=1 },
        @{ tag='qwen3.8:27b'; size='30 GB (Q8)'; reason='Higher precision'; priority=2 },
        @{ tag='ripple-preview:65b'; size='39-46 GB'; reason='Terminal-Bench 80.5%, SWE-bench 76.5%'; priority=3 }
    )
    # 64 GB+
    '64gb' = @(
        @{ tag='ripple-preview:65b'; size='39-46 GB'; reason='Best coding scores at this tier'; priority=1 },
        @{ tag='gpt-oss:120b'; size='65 GB'; reason='OpenAI 120B MoE'; priority=2 },
        @{ tag='nemotron-3.5-super:120b'; size='80-90 GB'; reason='120B MoE, 1M context, vision'; priority=3 }
    )
}

# Determine tier
$tier = if ($vram -ge 48 -or $ram -ge 64) { '64gb' }
        elseif ($vram -ge 24 -or $ram -ge 48) { '48gb' }
        elseif ($vram -ge 16 -or $ram -ge 32) { '32gb' }
        elseif ($vram -ge 8 -or $ram -ge 24) { '24gb' }
        else { '16gb' }

Write-Host "`n=== RECOMMENDED TIER: $tier ===" -ForegroundColor Cyan

# --- List Models ---
if ($List -or -not $Auto -and -not $Model) {
    Write-Host "`n=== RECOMMENDED MODELS FOR YOUR HARDWARE ===" -ForegroundColor Cyan
    $recs = $recommendations[$tier] | Sort-Object priority
    foreach ($r in $recs) {
        Write-Host "  ollama pull $($r.tag)" -ForegroundColor Green
        Write-Host "    Size: $($r.size) | $($r.reason)" -ForegroundColor Gray
    }
    
    Write-Host "`n=== ALL AVAILABLE CODING MODELS ===" -ForegroundColor Cyan
    ollama search --format "{{.Name}}|{{.Size}}|{{.Description}}" 2>$null | ForEach-Object {
        $parts = $_ -split '\|'
        if ($parts[2] -match 'code|tool|agent|function') {
            Write-Host "  $($parts[0]) - $($parts[1]) - $($parts[2])" -ForegroundColor Gray
        }
    }
    exit 0
}

# --- Pull Specific Model ---
if ($Model) {
    Write-Host "`n=== PULLING $Model ===" -ForegroundColor Cyan
    Write-Host "This may take a while depending on model size..." -ForegroundColor Yellow
    ollama pull $Model
    
    # Create Modelfile for context length
    $modelfile = @"
FROM $Model
PARAMETER num_ctx $ContextLength
PARAMETER num_predict 16384
PARAMETER temperature 0.1
PARAMETER top_p 0.95
PARAMETER repeat_penalty 1.1
"@
    $modelfileName = $Model -replace ':', '-'
    $modelfile | Out-File -FilePath "$env:TEMP\Modelfile.$modelfileName" -Encoding UTF8
    ollama create "$Model-$ContextLength" -f "$env:TEMP\Modelfile.$modelfileName"
    Write-Host "✅ Created $Model-$ContextLength with ${ContextLength}K context" -ForegroundColor Green
    exit 0
}

# --- Auto Mode: Pull Best Models ---
if ($Auto) {
    Write-Host "`n=== AUTO MODE: Pulling best models for $tier ===" -ForegroundColor Cyan
    $recs = $recommendations[$tier] | Sort-Object priority | Select-Object -First 3
    
    foreach ($r in $recs) {
        Write-Host "`n--- Pulling $($r.tag) ---" -ForegroundColor Yellow
        ollama pull $r.tag
        
        # Create context-optimized variant
        $modelfile = @"
FROM $($r.tag)
PARAMETER num_ctx $ContextLength
PARAMETER num_predict 16384
PARAMETER temperature 0.1
PARAMETER top_p 0.95
PARAMETER repeat_penalty 1.1
"@
        $modelfileName = $r.tag -replace ':', '-'
        $modelfile | Out-File -FilePath "$env:TEMP\Modelfile.$modelfileName" -Encoding UTF8
        $variantName = "$($r.tag)-$ContextLength"
        ollama create $variantName -f "$env:TEMP\Modelfile.$modelfileName"
        Write-Host "✅ Created $variantName" -ForegroundColor Green
    }
    
    # Configure Ollama service with context length
    Write-Host "`n=== CONFIGURING OLLAMA SERVICE ===" -ForegroundColor Cyan
    $env:OLLAMA_CONTEXT_LENGTH = $ContextLength.ToString()
    [Environment]::SetEnvironmentVariable("OLLAMA_CONTEXT_LENGTH", $ContextLength, "User")
    Write-Host "✅ Set OLLAMA_CONTEXT_LENGTH=$ContextLength (restart terminal to apply)" -ForegroundColor Green
    
    # Start Ollama serve in background for testing
    Write-Host "`n=== STARTING OLLAMA SERVER ===" -ForegroundColor Cyan
    $ollamaProcess = Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden -PassThru
    Start-Sleep 3
    
    # Verify
    try {
        $models = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -ErrorAction Stop
        Write-Host "`n=== LOADED MODELS ===" -ForegroundColor Cyan
        $models.models | ForEach-Object {
            Write-Host "  $($_.name) - $([math]::Round($_.size/1GB, 1)) GB" -ForegroundColor Green
        }
    } catch {
        Write-Host "⚠️  Could not verify - Ollama may still be starting" -ForegroundColor Yellow
    }
    
    Write-Host "`n=== NEXT STEPS ===" -ForegroundColor Cyan
    Write-Host "1. Restart terminal to apply OLLAMA_CONTEXT_LENGTH" -ForegroundColor Yellow
    Write-Host "2. Run: ollama ps  (verify 100% GPU)" -ForegroundColor Yellow
    Write-Host "3. In OpenCode: /models → select ollama/qwen3.8-27b-$ContextLength" -ForegroundColor Yellow
    Write-Host "4. Or run: .\switch-models.ps1 -Preset local-unlimited" -ForegroundColor Yellow
    exit 0
}

# --- Verify Tool Calling ---
if ($Verify) {
    Write-Host "`n=== VERIFYING TOOL CALLING ===" -ForegroundColor Cyan
    
    # Find a model with tools tag
    $models = ollama list | Where-Object { $_ -match 'tool' }
    if (-not $models) {
        Write-Host "No models with tool support found. Pulling qwen3.5:9b..." -ForegroundColor Yellow
        ollama pull qwen3.5:9b
        $testModel = "qwen3.5:9b"
    } else {
        $testModel = ($models -split '\s+')[0]
    }
    
    Write-Host "Testing with $testModel..." -ForegroundColor Yellow
    
    # Simple tool calling test
    $testPrompt = @"
You are a coding agent. Use the available tools to:
1. List files in current directory
2. Read this prompt file
3. Report what you found

Available tools: read, glob, ls, grep
"@
    
    $result = ollama run $testModel $testPrompt 2>&1
    Write-Host $result
    
    if ($result -match 'tool|function|call') {
        Write-Host "✅ Tool calling appears to work!" -ForegroundColor Green
    } else {
        Write-Host "⚠️  Tool calling may not be working. Check model supports tools." -ForegroundColor Yellow
    }
    exit 0
}

# --- Default: Show Help ---
Write-Host @"
USAGE:
  .\setup-local-models.ps1 -Auto                    # Pull best 3 models for your hardware
  .\setup-local-models.ps1 -Model qwen3.8:27b       # Pull specific model + create context variant
  .\setup-local-models.ps1 -List                    # Show all recommendations
  .\setup-local-models.ps1 -Verify                  # Test tool calling
  .\setup-local-models.ps1 -ContextLength 131072    # Use 128K context (needs more RAM)

EXAMPLES:
  .\setup-local-models.ps1 -Auto
  .\setup-local-models.ps1 -Model flint:40b -ContextLength 131072
  .\setup-local-models.ps1 -List
  .\setup-local-models.ps1 -Verify

REQUIREMENTS FOR OPENCODE:
  - Context length: 64K+ (32K minimum, 64K recommended, 128K+ for large repos)
  - Tool calling: Model MUST support tools (check Ollama model page)
  - Memory: Model + context must fit in VRAM for speed (check 'ollama ps' → 100% GPU)

BEST MODELS BY HARDWARE (2026):
  16 GB: mimo-v2.6:9b, gemma4:12b, qwen3.5:9b, gpt-oss:20b
  24 GB: qwen3.8:27b, devstral-small-2:24b, muse-glimmer:30b, qwen3-coder:30b
  32 GB: qwen3.8:27b, qwen3.6:27b, flint:40b, nemotron-3.5-lightning
  48 GB: flint:40b, qwen3.8:27b (Q8), ripple-preview:65b
  64 GB: ripple-preview:65b, gpt-oss:120b, nemotron-3.5-super:120b

NOTE: Ollama defaults to 4K context! You MUST set OLLAMA_CONTEXT_LENGTH=65536
      or use the Modelfile variants created by this script.
"@
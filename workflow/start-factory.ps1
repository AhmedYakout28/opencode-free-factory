<#
.SYNOPSIS
    Validates environment health, prints OpenCode Free Factory v2 dashboard, and launches OpenCode.
#>

param(
    [string]$ConfigRoot,
    [ValidateNotNullOrEmpty()][string]$Run,
    [switch]$SyncProviders,
    [switch]$NoOpenCode,
    [switch]$SkipHealthCheck
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

if (-not $ConfigRoot) {
    $liveDefault = Join-Path (Get-OpenCodeHomeDir) '.config\opencode'
    if (-not $Run -and (Test-Path (Join-Path $liveDefault 'workflow\allowlist.json'))) {
        $ConfigRoot = $liveDefault
    } else {
        $ConfigRoot = Split-Path -Parent $PSScriptRoot
    }
}
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)
if ($Run -and -not $NoOpenCode) {
    $env:OPENCODE_CONFIG_DIR = (Resolve-Path -LiteralPath $ConfigRoot).Path
}
$psExe = Resolve-PowerShellExecutable
$psBaseArgs = Get-PowerShellBaseArgs

Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host '       OPENCODE FREE FACTORY v2 - CLOUD-ONLY STARTUP          ' -ForegroundColor Cyan
Write-Host '==============================================================' -ForegroundColor Cyan
Write-Host "ConfigRoot: $ConfigRoot"

if ($SyncProviders) {
    Write-Host ''
    $syncPath = Join-Path $ConfigRoot 'workflow\sync-providers.ps1'
    & $psExe @psBaseArgs -File $syncPath -ConfigRoot $ConfigRoot
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[FAIL] Provider sync failed.' -ForegroundColor Red
        exit 1
    }
}

if (-not $SkipHealthCheck) {
    Write-Host ''
    $hcPath = Join-Path $ConfigRoot 'workflow\health-check.ps1'
    & $psExe @psBaseArgs -File $hcPath -ConfigRoot $ConfigRoot
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[FAIL] Health check failed. Fix reported issues before launching.' -ForegroundColor Red
        exit 1
    }
}

if ($Run -and -not $NoOpenCode) {
    $cli = Resolve-OpenCodeCli
    $oldEncoding = [Console]::OutputEncoding
    $OutputEncoding = Get-Utf8NoBomEncoding
    $sid = $reply = $runError = $null
    $invalid = $false
    try {
        [Console]::OutputEncoding = $OutputEncoding
        $Run | & $cli run --standalone --format json --agent maestro -m opencode/auto | ForEach-Object {
            try { $event = $_ | ConvertFrom-Json -ErrorAction Stop }
            catch { $invalid = $true; Write-Warning 'Unexpected OpenCode output. Exit code will be preserved.'; return }
            if (-not $sid) { $sid = $event.sessionID }
            if ($event.sessionID -cne $sid) { $invalid = $true }
            if ($event.type -eq 'text' -and $event.part.text) {
                $reply = $event.part.messageID
                Write-Output $event.part.text
            } elseif ($event.type -eq 'error') {
                if ($runError) { $invalid = $true }
                $runError = $event.error
            }
        }
        $code = $LASTEXITCODE
        if ($code -eq 1 -and -not $invalid -and $sid -cmatch '^ses_[A-Za-z0-9]+$' -and $runError) {
            try {
                # The CLI can close its event stream before printing the resumed answer.
                $saved = (& $cli session export --standalone $sid | Out-String) | ConvertFrom-Json -ErrorAction Stop
                $lastReply = $saved.messages | Where-Object { $_.type -eq 'assistant' } | Select-Object -Last 1
                $text = ($lastReply.content | Where-Object { $_.type -eq 'text' } | ForEach-Object { $_.text }) -join ''
                if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($text) -and
                    (Test-FactoryRunRecovery -Session $saved -SessionId $sid -MessageId $lastReply.id -ErrorType $runError.type)) {
                    if ($reply -cne $lastReply.id) { Write-Output $text }
                    Write-Host "[RECOVERED] $sid completed after automatic recovery." -ForegroundColor Green
                    $code = 0
                }
            } catch { Write-Warning 'Could not verify recovery. Keeping original exit code.' }
        }
        if ($code -ne 0 -and $runError) { [Console]::Error.WriteLine([string]$runError.message) }
        exit $code
    } finally {
        [Console]::OutputEncoding = $oldEncoding
    }
}

$opencodeCfg = Read-JsonFile -Path (Join-Path $ConfigRoot 'opencode.json')
$fallbackCfg = Read-JsoncFile -Path (Join-Path $ConfigRoot 'opencode-fallback.jsonc')
$primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
$cli = Resolve-OpenCodeCli

Write-Host ''
Write-Host '=== FACTORY STATUS DASHBOARD ===' -ForegroundColor Cyan
Write-Host "  Plugins      : $((Get-ConfiguredPluginPackages -OpencodeCfg $opencodeCfg) -join ', ')"
Write-Host "  ActivePreset : $($fallbackCfg.active_preset)"
Write-Host "  DefaultModel : $($opencodeCfg.model)"
Write-Host "  SmallModel   : $($opencodeCfg.small_model)"
Write-Host "  MaxAttempts  : $($fallbackCfg.max_fallback_attempts)"
Write-Host "  GlobalChain  : $(@($fallbackCfg.fallback_models).Count) models"
Write-Host ''
Write-Host '  Agents (from agents/*.md):' -ForegroundColor Cyan
foreach ($a in @('maestro', 'executor', 'auditor')) {
    $len = if ($fallbackCfg.agents.$a.fallback_models) { @($fallbackCfg.agents.$a.fallback_models).Count } else { 0 }
    Write-Host ("    {0,-9} -> {1,-42} (fallback={2})" -f $a, $primaries[$a], $len)
}

Write-Host ''
Write-Host '[NOTICE] Cloud Privacy: opencode/*-free and openrouter/*:free are NOT enterprise ZDR.' -ForegroundColor Yellow
Write-Host '         Do not paste API tokens, customer secrets, or regulated PII into prompts.' -ForegroundColor Yellow

if (-not $NoOpenCode) {
    Write-Host ''
    Write-Host "[INFO] Launching OpenCode via '$cli'..." -ForegroundColor Green
    & $cli
    exit $LASTEXITCODE
} else {
    Write-Host ''
    Write-Host "[PASS] Factory dashboard ready. Run '& `"$cli`"' or omit -NoOpenCode to launch." -ForegroundColor Green
    exit 0
}

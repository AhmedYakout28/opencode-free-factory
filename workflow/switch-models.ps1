<#
.SYNOPSIS
    Inspect or safely update agent primary models and fallback presets for OpenCode Free Factory v2.
#>

param(
    [string]$ConfigRoot = (Split-Path -Parent $PSScriptRoot),
    [switch]$List,
    [ValidateSet('maestro', 'executor', 'auditor')]
    [string]$Agent,
    [string]$Model,
    [ValidateSet('strict-free-no-copilot', 'free-plus-dev-tiers', 'free-plus-copilot', 'free-plus-google', 'free-plus-copilot-and-google')]
    [string]$Preset,
    [switch]$AllowSharedPrimary,
    [switch]$SkipLiveCatalogCheck
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)

if (-not $List -and -not $Preset -and -not ($Agent -and $Model)) {
    Write-Host '[INFO] Usage:' -ForegroundColor Cyan
    Write-Host '  .\workflow\switch-models.ps1 -List'
    Write-Host '  .\workflow\switch-models.ps1 -Agent executor -Model opencode/deepseek-v4.1-flash-free'
    Write-Host '  .\workflow\switch-models.ps1 -Preset strict-free-no-copilot'
    exit 1
}

$allowlist = Get-Allowlist -ConfigRoot $ConfigRoot
$fallbackPath = Join-Path $ConfigRoot 'opencode-fallback.jsonc'
$opencodePath = Join-Path $ConfigRoot 'opencode.json'

if ($List) {
    $opencodeCfg = Read-JsonFile -Path $opencodePath
    $fallbackCfg = Read-JsoncFile -Path $fallbackPath
    $activePreset = $fallbackCfg.active_preset

    Write-Host '=== OPENCODE FREE FACTORY v2 MODEL STATUS ===' -ForegroundColor Cyan
    Write-Host "ConfigRoot   : $ConfigRoot"
    Write-Host "ActivePreset : $activePreset"
    Write-Host "DefaultModel : $($opencodeCfg.model)"
    Write-Host "SmallModel   : $($opencodeCfg.small_model)"
    Write-Host "MaxAttempts  : $($fallbackCfg.max_fallback_attempts)"
    Write-Host "GlobalChain  : $(@($fallbackCfg.fallback_models).Count) models"
    Write-Host ''
    Write-Host 'Agents (from agents/*.md frontmatter):' -ForegroundColor Cyan

    $primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
    foreach ($name in $primaries.Keys) {
        $m = $primaries[$name]
        $chk = Test-AllowedModelRef -ModelRef $m -Allowlist $allowlist -PresetName $activePreset
        $chainCount = if ($fallbackCfg.agents.$name.fallback_models) { @($fallbackCfg.agents.$name.fallback_models).Count } else { 0 }
        $classTag = if ($chk.Valid) { $chk.CostClass } else { "INVALID: $($chk.Reason)" }
        Write-Host ("  {0,-9} -> {1,-44} [{2}] (fallback={3})" -f $name, $m, $classTag, $chainCount)
    }
    exit 0
}

if ($Preset) {
    try {
        $written = New-PresetFallbackConfig -ConfigRoot $ConfigRoot -Allowlist $allowlist -PresetName $Preset
        $fb = Read-JsoncFile -Path $written
        Write-Host "[PASS] Switched fallback preset to '$Preset' in $written" -ForegroundColor Green
        Write-Host "       Global chain: $(@($fb.fallback_models).Count) | max_fallback_attempts: $($fb.max_fallback_attempts)"
        exit 0
    } catch {
        Write-Host "[FAIL] $($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }
}

if ($Agent -or $Model) {
    if (-not $Agent -or -not $Model) {
        Write-Host '[FAIL] Both -Agent and -Model are required together.' -ForegroundColor Red
        exit 1
    }

    $fallbackCfg = Read-JsoncFile -Path $fallbackPath
    $activePreset = $fallbackCfg.active_preset

    $check = Test-AllowedModelRef -ModelRef $Model -Allowlist $allowlist -PresetName $activePreset
    if (-not $check.Valid) {
        Write-Host "[FAIL] Model rejected before editing any file: $($check.Reason)" -ForegroundColor Red
        exit 1
    }

    if (-not $AllowSharedPrimary) {
        $targetEntryProp = $allowlist.models.PSObject.Properties[$check.Parts.BaseId]
        $targetEntry = if ($targetEntryProp) { $targetEntryProp.Value } else { $null }
        if ($targetEntry -and $targetEntry.PSObject.Properties['is_auto_router'] -and $targetEntry.is_auto_router -eq $true) {
            Write-Host "[FAIL] Cross-family diversity rule: opaque auto-router '$($check.Parts.BaseId)' cannot be set as a fixed primary. Pass -AllowSharedPrimary to override." -ForegroundColor Red
            exit 1
        }
        $targetFamily = if ($targetEntry -and $targetEntry.PSObject.Properties['family']) { ([string]$targetEntry.family).ToLowerInvariant() } else { '' }

        $primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
        foreach ($otherName in $primaries.Keys) {
            if ($otherName -eq $Agent) { continue }
            $otherBase = (Split-ModelRef -ModelRef $primaries[$otherName]).BaseId
            if ($otherBase -eq $check.Parts.BaseId) {
                Write-Host "[FAIL] Cross-family diversity rule: '$otherName' already uses '$otherBase'. Pass -AllowSharedPrimary to override." -ForegroundColor Red
                exit 1
            }
            $otherProp = $allowlist.models.PSObject.Properties[$otherBase]
            $otherFamily = if ($otherProp -and $otherProp.Value.PSObject.Properties['family']) { ([string]$otherProp.Value.family).ToLowerInvariant() } else { '' }
            if ($targetFamily -and $otherFamily -and ($targetFamily -eq $otherFamily)) {
                Write-Host "[FAIL] Cross-family diversity rule: '$otherName' ($otherBase) already uses family '$otherFamily'. Pass -AllowSharedPrimary to override." -ForegroundColor Red
                exit 1
            }
        }
    }

    if (-not $SkipLiveCatalogCheck) {
        $cli = Resolve-OpenCodeCli
        $snapshot = Get-LiveCatalogSnapshot -CliPath $cli
        if (-not $snapshot.Set.Contains($check.Parts.BaseId)) {
            Write-Host "[FAIL] Base model '$($check.Parts.BaseId)' was not found in live 'opencode-cli.exe models --standalone'." -ForegroundColor Red
            exit 1
        }
    }

    $agentFile = Join-Path $ConfigRoot "agents\$Agent.md"
    $prevModel = Get-AgentFrontmatterModel -AgentFilePath $agentFile
    Set-AgentFrontmatterModel -AgentFilePath $agentFile -NewModel $check.Parts.Raw

    try {
        [void](New-PresetFallbackConfig -ConfigRoot $ConfigRoot -Allowlist $allowlist -PresetName $activePreset)
    } catch {
        Set-AgentFrontmatterModel -AgentFilePath $agentFile -NewModel $prevModel
        Write-Host "[FAIL] Reverted change to '$agentFile': $($_.Exception.Message)" -ForegroundColor Red
        exit 1
    }

    Write-Host "[PASS] Updated $Agent ($prevModel -> $($check.Parts.Raw)) and rebuilt fallback chains for preset '$activePreset'." -ForegroundColor Green
    exit 0
}

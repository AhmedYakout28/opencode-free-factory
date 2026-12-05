<#
.SYNOPSIS
    Dynamically discovers newly connected zero-billing providers from live OpenCode catalog + models.json,
    optionally smoke-probes new candidates, updates workflow/allowlist.json, and rebuilds interleaved chains.
#>

param(
    [string]$ConfigRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$ModelsCachePath,
    [int]$MaxModelsPerProvider = 5,
    [switch]$ProbeLive,
    [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)

if (-not $ModelsCachePath) {
    $ModelsCachePath = Join-Path (Get-OpenCodeHomeDir) '.cache\opencode\models.json'
}

$allowlistPath = Join-Path $ConfigRoot 'workflow\allowlist.json'
$allowlist = Read-JsonFile -Path $allowlistPath
$fallbackCfg = Read-JsoncFile -Path (Join-Path $ConfigRoot 'opencode-fallback.jsonc')
$activePreset = [string]$fallbackCfg.active_preset
$cli = Resolve-OpenCodeCli
$snapshot = Get-LiveCatalogSnapshot -CliPath $cli

if (-not (Test-Path $ModelsCachePath)) {
    throw "OpenCode models cache not found at '$ModelsCachePath'. Start OpenCode once to populate it."
}
$modelsDb = Read-JsonFile -Path $ModelsCachePath

# Group live catalog models by provider
$liveByProvider = @{}
foreach ($baseId in $snapshot.Models) {
    try {
        $p = (Split-ModelRef -ModelRef $baseId).Provider
    } catch { continue }
    if (-not $liveByProvider.ContainsKey($p)) {
        $liveByProvider[$p] = [System.Collections.Generic.List[string]]::new()
    }
    $liveByProvider[$p].Add($baseId)
}

Write-Host "=== DYNAMIC PROVIDER SYNC (Connected providers: $($liveByProvider.Keys.Count)) ===" -ForegroundColor Cyan
foreach ($prov in ($liveByProvider.Keys | Sort-Object)) {
    Write-Host ("  Connected: {0,-20} ({1} live catalog models)" -f $prov, $liveByProvider[$prov].Count)
}

$nonAutoProviders = @('opencode', 'github-copilot', 'google')
$nonTextRegex = '(?i)(whisper|tts|audio|speech|image|flux|paligemma|lyria|embed|rerank|guard|moderation|streampetr|sparsedrive|bevformer|detector|voice)'
$codingBonusRegex = '(?i)(coder|code|kimi|glm|deepseek|qwen|flint|minimax|nemotron|mistral)'

$newlyAdmitted = [System.Collections.Generic.List[string]]::new()
$newlyExcluded = [System.Collections.Generic.List[string]]::new()

foreach ($prov in ($liveByProvider.Keys | Sort-Object)) {
    if ($nonAutoProviders -contains $prov) { continue }
    $isForbidden = $false
    foreach ($pref in @($allowlist.forbidden_runtime_prefixes)) {
        if ("$prov/".StartsWith($pref, [System.StringComparison]::OrdinalIgnoreCase)) {
            $isForbidden = $true
            break
        }
    }
    if ($isForbidden) { continue }

    $provEntry = $modelsDb.PSObject.Properties[$prov]
    if (-not $provEntry -or -not $provEntry.Value.models) { continue }
    $provModels = $provEntry.Value.models

    $candidates = [System.Collections.Generic.List[object]]::new()
    foreach ($baseId in $liveByProvider[$prov]) {
        if ($prov -eq 'openrouter' -and ($baseId -notmatch ':free$')) { continue }
        if ($allowlist.excluded_broken_models.PSObject.Properties[$baseId]) { continue }
        if ($allowlist.models.PSObject.Properties[$baseId]) { continue }

        $modelSlug = $baseId.Substring($prov.Length + 1)
        if ($modelSlug -match $nonTextRegex) { continue }

        $mProp = $provModels.PSObject.Properties[$modelSlug]
        if (-not $mProp) { continue }
        $m = $mProp.Value
        if (-not ($m.cost -and $m.cost.input -eq 0 -and $m.cost.output -eq 0)) { continue }
        if ($m.tool_call -ne $true) { continue }

        $score = 0
        if ($m.reasoning -eq $true) { $score += 1000 }
        if ($m.limit -and $m.limit.context) { $score += [Math]::Min(500, [int]([double]$m.limit.context / 1000)) }
        if ($modelSlug -match $codingBonusRegex) { $score += 300 }

        $candidates.Add([pscustomobject]@{ BaseId = $baseId; Score = $score })
    }

    $topCandidates = @($candidates | Sort-Object -Property @{ Expression = 'Score'; Descending = $true }, @{ Expression = 'BaseId'; Descending = $false } | Select-Object -First $MaxModelsPerProvider)
    foreach ($cand in $topCandidates) {
        if ($ProbeLive -and -not $WhatIf) {
            $probe = Invoke-OpenCodeCaptured -CliPath $cli `
                -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', $cand.BaseId, 'Reply with the single word PONG and nothing else.') `
                -WorkingDirectory $ConfigRoot -TimeoutSeconds 25
            $ok = (-not $probe.TimedOut) -and ($probe.ExitCode -eq 0) -and ($probe.StdOut -match '"cost":0') -and ($probe.StdOut -match 'PONG')
            if ($ok) {
                $allowlist.models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]@{
                    cost_class = 'zero_billing'
                    tier       = 2
                    notes      = "Auto-synced & live-verified `$0/0 tool-call model ($($probe.ElapsedMs)ms)"
                }) -Force
                $newlyAdmitted.Add($cand.BaseId)
                Write-Host "[PASS] Admitted synced free model: $($cand.BaseId) ($($probe.ElapsedMs)ms)" -ForegroundColor Green
            } else {
                $allowlist.excluded_broken_models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value "Failed live probe during sync-providers (exit=$($probe.ExitCode), timedOut=$($probe.TimedOut))" -Force
                $newlyExcluded.Add($cand.BaseId)
                Write-Host "[WARN] Excluded failing synced candidate: $($cand.BaseId)" -ForegroundColor Yellow
            }
        } else {
            Write-Host "[INFO] Candidate ready (pass -ProbeLive to admit): $($cand.BaseId) (score=$($cand.Score))" -ForegroundColor Gray
            if (-not $WhatIf -and -not $ProbeLive) {
                $allowlist.models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]@{
                    cost_class = 'zero_billing'
                    tier       = 2
                    notes      = "Auto-synced `$0/0 tool-call model (unprobed; run smoke/ProbeLive to verify completion)"
                }) -Force
                $newlyAdmitted.Add($cand.BaseId)
            }
        }
    }
}

$allowlist.catalog_snapshot.captured_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$allowlist.catalog_snapshot.model_count = $snapshot.Count
$allowlist.catalog_snapshot.sha256 = $snapshot.Sha256

if ($WhatIf) {
    Write-Host "[WHATIF] Would update catalog_snapshot (count=$($snapshot.Count)), admit=$($newlyAdmitted.Count), exclude=$($newlyExcluded.Count), and rebuild preset '$activePreset'." -ForegroundColor Cyan
    exit 0
}

Write-Utf8NoBom -Path $allowlistPath -Content (($allowlist | ConvertTo-Json -Depth 10) + "`n")
[void](New-PresetFallbackConfig -ConfigRoot $ConfigRoot -Allowlist $allowlist -PresetName $activePreset)

Write-Host "[PASS] Synced allowlist (admitted=$($newlyAdmitted.Count), excluded=$($newlyExcluded.Count)) and rebuilt interleaved preset '$activePreset'." -ForegroundColor Green
exit 0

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
    [switch]$IncludeDevFreeTiers,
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
$devTierProviders = @('groq', 'sambanova', 'mistral')
$devTierConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -eq 'true')
$nonTextRegex = '(?i)(whisper|tts|audio|speech|image|flux|paligemma|lyria|embed|rerank|guard|moderation|streampetr|sparsedrive|bevformer|detector|voice)'
$codingBonusRegex = '(?i)(coder|code|kimi|glm|deepseek|qwen|flint|minimax|nemotron|mistral)'

function Get-BenchmarkRoleScores {
    param(
        [Parameter(Mandatory = $true)][string]$BaseId,
        $ModelMeta
    )
    $slug = ($BaseId -split '/', 2)[1].ToLowerInvariant()
    $family = 'other'
    $eff = 'medium'
    $m = 74; $e = 74; $a = 74

    if ($slug -match 'deepseek-v4') { $family = 'deepseek'; $eff = 'high'; $m = 96; $e = 92; $a = 93 }
    elseif ($slug -match 'kimi-k3') { $family = 'kimi'; $eff = 'high'; $m = 94; $e = 93; $a = 91 }
    elseif ($slug -match 'qwen3-coder-next') { $family = 'qwen'; $eff = 'high'; $m = 86; $e = 94; $a = 86 }
    elseif ($slug -match 'qwen3-coder') { $family = 'qwen'; $eff = 'high'; $m = 85; $e = 94; $a = 86 }
    elseif ($slug -match 'qwen3\.6-35b') { $family = 'qwen'; $eff = 'high'; $m = 88; $e = 89; $a = 88 }
    elseif ($slug -match 'qwen(3\.8|4)-max') { $family = 'qwen'; $eff = 'high'; $m = 93; $e = 91; $a = 92 }
    elseif ($slug -match 'qwen3-235b.*thinking') { $family = 'qwen'; $eff = 'medium'; $m = 91; $e = 88; $a = 92 }
    elseif ($slug -match 'qwen3\.8-flash|qwen3\.8-27b|qwen-3\.8-27b') { $family = 'qwen'; $eff = 'high'; $m = 86; $e = 89; $a = 86 }
    elseif ($slug -match 'minimax-m3') { $family = 'minimax'; $eff = 'high'; $m = 89; $e = 95; $a = 88 }
    elseif ($slug -match 'minimax-m2\.7') { $family = 'minimax'; $eff = 'medium'; $m = 87; $e = 92; $a = 86 }
    elseif ($slug -match 'mistral-large-4') { $family = 'mistral'; $eff = 'medium'; $m = 92; $e = 90; $a = 93 }
    elseif ($slug -match 'nemotron-3-ultra') { $family = 'nemotron'; $eff = 'medium'; $m = 93; $e = 88; $a = 94 }
    elseif ($slug -match 'nemotron-3(\.5)?-super') { $family = 'nemotron'; $eff = 'high'; $m = 89; $e = 90; $a = 88 }
    elseif ($slug -match 'nemotron-3\.5-lightning') { $family = 'nemotron'; $eff = 'high'; $m = 76; $e = 83; $a = 75 }
    elseif ($slug -match 'nemotron-3-nano') { $family = 'nemotron'; $eff = 'high'; $m = 80; $e = 82; $a = 82 }
    elseif ($slug -match 'glm-5\.(2|3|4)') { $family = 'glm'; $eff = 'medium'; $m = 88; $e = 91; $a = 89 }
    elseif ($slug -match 'glm-4\.(5|6|7)') { $family = 'glm'; $eff = 'high'; $m = 82; $e = 84; $a = 83 }
    elseif ($slug -match 'gpt-oss-120b') { $family = 'gpt-oss'; $eff = 'high'; $m = 84; $e = 86; $a = 85 }
    elseif ($slug -match 'north-mini-code|codestral') { $family = 'code-spec'; $eff = 'high'; $m = 78; $e = 88; $a = 81 }
    elseif ($slug -match 'command-a') { $family = 'cohere'; $eff = 'medium'; $m = 86; $e = 83; $a = 87 }
    elseif ($slug -match 'gemma-4-31b') { $family = 'gemma'; $eff = 'medium'; $m = 81; $e = 82; $a = 83 }
    elseif ($slug -match 'gemma-4-26b') { $family = 'gemma'; $eff = 'high'; $m = 77; $e = 80; $a = 79 }
    elseif ($slug -match 'flint') { $family = 'flint'; $eff = 'high'; $m = 83; $e = 91; $a = 81 }
    elseif ($slug -match 'orcarouter/free') { $family = 'orcarouter'; $eff = 'high'; $m = 85; $e = 86; $a = 85 }
    elseif ($slug -match 'ernie-5\.5') { $family = 'ernie'; $eff = 'high'; $m = 82; $e = 83; $a = 82 }
    elseif ($slug -match 'beam-contributor') { $family = 'beam'; $eff = 'high'; $m = 84; $e = 85; $a = 84 }
    elseif ($slug -match 'laguna-xs') { $family = 'poolside'; $eff = 'high'; $m = 80; $e = 84; $a = 80 }
    elseif ($slug -match 'kilo-auto/free|kilo-auto') { $family = 'kilo'; $eff = 'high'; $m = 84; $e = 86; $a = 84 }
    elseif ($slug -match 'step-5|mimo|llama-3\.3-70b') {
        $family = 'open-weight'; $eff = 'high'
        $m = 81; $e = 84; $a = 81
    } else {
        if ($ModelMeta -and $ModelMeta.reasoning -eq $true) { $m += 5; $a += 5; $e += 2 }
        if ($ModelMeta -and $ModelMeta.limit -and $ModelMeta.limit.context -ge 256000) { $m += 3; $e += 2 }
        if ($slug -match 'flash|mini|nano|instant|8b|3b|1\.7b') { $eff = 'high' }
    }

    return [pscustomobject]@{
        family     = $family
        efficiency = $eff
        role_scores = [ordered]@{
            maestro  = $m
            executor = $e
            auditor  = $a
        }
    }
}

$newlyAdmitted = [System.Collections.Generic.List[string]]::new()
$newlyExcluded = [System.Collections.Generic.List[string]]::new()

$probeDir = $null
if ($ProbeLive -and -not $WhatIf) {
    $probeDir = Join-Path $env:TEMP ("ocf-sync-probe-" + [guid]::NewGuid().ToString('N'))
    $probeOcDir = Join-Path $probeDir '.opencode'
    New-Item -ItemType Directory -Force -Path $probeOcDir | Out-Null
    Write-Utf8NoBom -Path (Join-Path $probeOcDir 'opencode-fallback.jsonc') -Content '{"enabled":false}'
}

try {
foreach ($prov in ($liveByProvider.Keys | Sort-Object)) {
    if ($nonAutoProviders -contains $prov) { continue }
    $isDevTier = ($devTierProviders -contains $prov)
    if ($isDevTier -and (-not $IncludeDevFreeTiers -or -not $devTierConfirmed)) {
        Write-Host "[INFO] Skipping dev-tier provider '$prov' (pass -IncludeDevFreeTiers with `$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED='true' to admit)." -ForegroundColor Gray
        continue
    }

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
        if (-not $isDevTier) {
            if (-not ($m.cost -and $m.cost.input -eq 0 -and $m.cost.output -eq 0)) { continue }
        }
        if ($m.tool_call -ne $true) { continue }

        $bm = Get-BenchmarkRoleScores -BaseId $baseId -ModelMeta $m
        $score = [int](($bm.role_scores.maestro + $bm.role_scores.executor + $bm.role_scores.auditor) / 3)
        if ($m.reasoning -eq $true) { $score += 10 }
        if ($m.limit -and $m.limit.context) { $score += [Math]::Min(10, [int]([double]$m.limit.context / 100000)) }

        $candidates.Add([pscustomobject]@{ BaseId = $baseId; Score = $score; ModelMeta = $m; Bench = $bm })
    }

    $limitForProv = if ($isDevTier) { [Math]::Min($MaxModelsPerProvider, 3) } else { $MaxModelsPerProvider }
    $targetCostClass = if ($isDevTier) { 'dev_free_tier_only' } else { 'zero_billing' }
    $topCandidates = @($candidates | Sort-Object -Property @{ Expression = 'Score'; Descending = $true }, @{ Expression = 'BaseId'; Descending = $false } | Select-Object -First $limitForProv)
    foreach ($cand in $topCandidates) {
        if ($ProbeLive -and -not $WhatIf) {
            $probe = Invoke-OpenCodeCaptured -CliPath $cli `
                -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', $cand.BaseId, 'Reply with the single word PONG and nothing else.') `
                -WorkingDirectory $probeDir -TimeoutSeconds 25
            $baseOk = (-not $probe.TimedOut) -and ($probe.ExitCode -eq 0) -and ($probe.StdOut -match 'PONG')
            $ok = if ($isDevTier) { $baseOk } else { $baseOk -and ($probe.StdOut -match '"cost":0') }
            if ($ok) {
                $notes = if ($isDevTier) {
                    "Auto-synced & live-verified dev_free_tier_only tool-call model ($($probe.ElapsedMs)ms)"
                } else {
                    "Auto-synced & live-verified `$0/0 tool-call model ($($probe.ElapsedMs)ms)"
                }
                $allowlist.models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]@{
                    cost_class  = $targetCostClass
                    tier        = 2
                    family      = $cand.Bench.family
                    efficiency  = $cand.Bench.efficiency
                    role_scores = $cand.Bench.role_scores
                    notes       = $notes
                }) -Force
                $newlyAdmitted.Add($cand.BaseId)
                Write-Host "[PASS] Admitted synced model ($targetCostClass): $($cand.BaseId) ($($probe.ElapsedMs)ms)" -ForegroundColor Green
            } else {
                $allowlist.excluded_broken_models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value "Failed live probe during sync-providers (exit=$($probe.ExitCode), timedOut=$($probe.TimedOut))" -Force
                $newlyExcluded.Add($cand.BaseId)
                Write-Host "[WARN] Excluded failing synced candidate: $($cand.BaseId)" -ForegroundColor Yellow
            }
        } else {
            Write-Host "[INFO] Candidate ready (pass -ProbeLive to admit): $($cand.BaseId) (score=$($cand.Score), class=$targetCostClass)" -ForegroundColor Gray
            if (-not $WhatIf -and -not $ProbeLive) {
                $notes = if ($isDevTier) {
                    'Auto-synced dev_free_tier_only tool-call model (unprobed; run smoke/ProbeLive to verify completion)'
                } else {
                    "Auto-synced `$0/0 tool-call model (unprobed; run smoke/ProbeLive to verify completion)"
                }
                $allowlist.models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]@{
                    cost_class  = $targetCostClass
                    tier        = 2
                    family      = $cand.Bench.family
                    efficiency  = $cand.Bench.efficiency
                    role_scores = $cand.Bench.role_scores
                    notes       = $notes
                }) -Force
                $newlyAdmitted.Add($cand.BaseId)
            }
        }
    }
}
} finally {
    if ($probeDir -and (Test-Path $probeDir)) {
        Remove-Item -Recurse -Force $probeDir -ErrorAction SilentlyContinue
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

<#
.SYNOPSIS
    Dynamically discovers newly connected zero-billing providers from live OpenCode catalog + models.json,
    validates all pricing components, requires -ProbeLive for active admission, tracks unprobed candidates
    separately in pending_unverified_candidates, and atomically updates allowlist.json + fallback chains.
#>

param(
    [string]$ConfigRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$ModelsCachePath,
    [string]$CliPath,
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

$allowlistPath = [System.IO.Path]::GetFullPath((Join-Path $ConfigRoot 'workflow\allowlist.json'))
$fallbackPath = [System.IO.Path]::GetFullPath((Join-Path $ConfigRoot 'opencode-fallback.jsonc'))
$allowlist = Read-JsonFile -Path $allowlistPath
if (-not $allowlist.PSObject.Properties['pending_unverified_candidates'] -or $null -eq $allowlist.pending_unverified_candidates) {
    $allowlist | Add-Member -MemberType NoteProperty -Name 'pending_unverified_candidates' -Value ([pscustomobject]@{}) -Force
}

$fallbackCfg = Read-JsoncFile -Path $fallbackPath
$activePreset = [string]$fallbackCfg.active_preset
$cli = if ($CliPath) { $CliPath } else { Resolve-OpenCodeCli }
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
$devTierProviders = @('groq')
$devTierConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -eq 'true')
$nonTextRegex = '(?i)(whisper|tts|audio|speech|image|flux|paligemma|lyria|embed|rerank|guard|moderation|streampetr|sparsedrive|bevformer|detector|voice)'

<#
Heuristic routing score formula (NOT a measured SWE-bench or LiveCodeBench score):
  - Starts from a curated family/series prior (maestro, executor, auditor in 74..96).
  - Unmatched models start at baseline 74 across roles, plus:
      +5 maestro/auditor and +2 executor when models.json reasoning == true
      +3 maestro and +2 executor when models.json context >= 256,000
  - Efficiency classification ('high' vs 'medium') penalizes known verbose thinkers so lean
    high-intelligence models rank above verbose equivalents for quota preservation, and
    qwen3-coder-next stays capped at executor=89 so tight-quota gateways rank below
    high-throughput sustained gateways (nvidia minimax-m3=94, tokenharbor deepseek-v4.1=93, kilo flint=86).
  - Candidate sort key in sync-providers adds +10 for reasoning and up to +10 for context (cap 1M).
#>
function Get-HeuristicRoleScores {
    param(
        [Parameter(Mandatory = $true)][string]$BaseId,
        $ModelMeta
    )
    $slug = ($BaseId -split '/', 2)[1].ToLowerInvariant()
    $family = 'other'
    $eff = 'medium'
    $m = 74; $e = 74; $a = 74
    $pubBench = 'none (stealth/unpublished)'
    $hasPublished = $false
    $isAutoRouter = ($slug -eq 'kilo-auto/free' -or $slug -eq 'openrouter/free' -or $slug -eq 'orcarouter/free' -or $slug -eq 'orcarouter/auto')

    if ($slug -match 'deepseek-v4\.1') { $family = 'deepseek'; $eff = 'high'; $m = 96; $e = 93; $a = 93; $pubBench = 'DeepSeek-V4 series ~80.6% SWE-bench Verified class (published card/leaderboard range)'; $hasPublished = $true }
    elseif ($slug -match 'deepseek-v4') { $family = 'deepseek'; $eff = 'high'; $m = 94; $e = 91; $a = 91; $pubBench = 'DeepSeek-V4 series ~80.6% SWE-bench Verified class (published card/leaderboard range)'; $hasPublished = $true }
    elseif ($slug -match 'kimi-k3') { $family = 'kimi'; $eff = 'high'; $m = 94; $e = 92; $a = 92; $pubBench = 'Kimi-K3 series ~76.8-80.2% SWE-bench Verified range (published card)'; $hasPublished = $true }
    elseif ($slug -match 'devstral-2') { $family = 'mistral'; $eff = 'high'; $m = 86; $e = 92; $a = 85; $pubBench = 'Devstral-2-123B 72.2% SWE-bench Verified (published Mistral card)'; $hasPublished = $true }
    elseif ($slug -match 'qwen3-coder-next') { $family = 'qwen'; $eff = 'high'; $m = 86; $e = 89; $a = 86; $pubBench = 'Qwen3-Coder series ~66.5-73.4% SWE-bench Verified range (published leaderboards)'; $hasPublished = $true }
    elseif ($slug -match 'qwen3-coder') { $family = 'qwen'; $eff = 'high'; $m = 85; $e = 94; $a = 86; $pubBench = 'Qwen3-Coder series ~66.5-73.4% SWE-bench Verified range (published leaderboards)'; $hasPublished = $true }
    elseif ($slug -match 'qwen3\.6-35b') { $family = 'qwen'; $eff = 'high'; $m = 88; $e = 90; $a = 88; $pubBench = 'Qwen3.6 MoE family baseline (published Qwen series card)'; $hasPublished = $true }
    elseif ($slug -match 'qwen(3\.8|4)-max') { $family = 'qwen'; $eff = 'high'; $m = 93; $e = 91; $a = 92; $pubBench = 'Qwen Max series baseline (published Qwen card)'; $hasPublished = $true }
    elseif ($slug -match 'qwen3-235b.*thinking') { $family = 'qwen'; $eff = 'medium'; $m = 91; $e = 88; $a = 92; $pubBench = 'Qwen3 235B Thinking card prior'; $hasPublished = $true }
    elseif ($slug -match 'qwen3\.8-flash|qwen3\.8-27b|qwen-3\.8-27b') { $family = 'qwen'; $eff = 'high'; $m = 86; $e = 89; $a = 86; $pubBench = 'Qwen3.8 Flash/27B card prior'; $hasPublished = $true }
    elseif ($slug -match 'minimax-m3') { $family = 'minimax'; $eff = 'high'; $m = 90; $e = 94; $a = 89; $pubBench = 'MiniMax M3 series ~76.1-80.2% SWE-bench range (published card)'; $hasPublished = $true }
    elseif ($slug -match 'minimax-m2\.7') { $family = 'minimax'; $eff = 'medium'; $m = 87; $e = 92; $a = 86; $pubBench = 'MiniMax M2.7 card prior'; $hasPublished = $true }
    elseif ($slug -match 'mistral-large-4') { $family = 'mistral'; $eff = 'medium'; $m = 92; $e = 90; $a = 93; $pubBench = 'Mistral Large 4 up to ~77.6% SWE-bench Verified class (published Mistral card)'; $hasPublished = $true }
    elseif ($slug -match 'nemotron-3-ultra') { $family = 'nemotron'; $eff = 'medium'; $m = 93; $e = 88; $a = 94; $pubBench = 'Nemotron-3 Ultra/Super up to ~71.1% SWE-bench Verified class (published NVIDIA card)'; $hasPublished = $true }
    elseif ($slug -match 'nemotron-3(\.5)?-super') { $family = 'nemotron'; $eff = 'high'; $m = 89; $e = 90; $a = 88; $pubBench = 'Nemotron-3.5 Super up to ~71.1% SWE-bench Verified class (published NVIDIA card)'; $hasPublished = $true }
    elseif ($slug -match 'nemotron-3\.5-lightning') { $family = 'nemotron'; $eff = 'high'; $m = 76; $e = 83; $a = 75; $pubBench = 'Nemotron-3.5 Lightning ~51.5% SWE-bench class (published NVIDIA card)'; $hasPublished = $true }
    elseif ($slug -match 'nemotron-3-nano') { $family = 'nemotron'; $eff = 'high'; $m = 80; $e = 82; $a = 82; $pubBench = 'Nemotron-3 Nano 30B class (published open-weight specs)'; $hasPublished = $true }
    elseif ($slug -match 'glm-5\.(2|3|4)') { $family = 'glm'; $eff = 'medium'; $m = 88; $e = 91; $a = 89; $pubBench = 'GLM-5 series ~72.8-77.8% SWE-bench range (published card; high verbosity)'; $hasPublished = $true }
    elseif ($slug -match 'glm-4\.(5|6|7)') { $family = 'glm'; $eff = 'high'; $m = 82; $e = 84; $a = 83; $pubBench = 'GLM-4 series prior (legacy free overflow tier)'; $hasPublished = $true }
    elseif ($slug -match 'gpt-oss-120b') { $family = 'gpt-oss'; $eff = 'high'; $m = 84; $e = 86; $a = 85; $pubBench = 'GPT-OSS-120B 62.4% SWE-bench Verified (OpenAI model card)'; $hasPublished = $true }
    elseif ($slug -match 'north-mini-code|codestral') { $family = 'code-spec'; $eff = 'high'; $m = 78; $e = 89; $a = 81 }
    elseif ($slug -match 'command-a') { $family = 'cohere'; $eff = 'medium'; $m = 86; $e = 83; $a = 87 }
    elseif ($slug -match 'gemma-4-31b') { $family = 'gemma'; $eff = 'medium'; $m = 81; $e = 82; $a = 83; $pubBench = 'Gemma-4 open-weight card baseline'; $hasPublished = $true }
    elseif ($slug -match 'gemma-4-26b') { $family = 'gemma'; $eff = 'high'; $m = 77; $e = 80; $a = 79; $pubBench = 'Gemma-4 26B open-weight card baseline'; $hasPublished = $true }
    elseif ($slug -match 'flint') { $family = 'flint'; $eff = 'high'; $m = 82; $e = 86; $a = 81 }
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

    if ($BaseId -like 'cohere/*') {
        # Non-commercial Trial key capped at 1,000 req/month; keep scores conservative for overflow backup only.
        $m = [Math]::Min($m, 68)
        $e = [Math]::Min($e, 68)
        $a = [Math]::Min($a, 69)
    }

    return [pscustomobject]@{
        family              = $family
        efficiency          = $eff
        published_benchmark = $pubBench
        has_published       = $hasPublished
        is_auto_router      = $isAutoRouter
        role_scores         = [pscustomobject][ordered]@{
            maestro  = $m
            executor = $e
            auditor  = $a
        }
    }
}

$newlyAdmitted = [System.Collections.Generic.List[string]]::new()
$newlyPending = [System.Collections.Generic.List[string]]::new()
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

    $provAdmission = Get-ProviderAdmission -Allowlist $allowlist -Provider $prov -CheckEnv
    if ($provAdmission.Status -ne 'Admitted') {
        Write-Host "[INFO] Skipping provider '$prov': $($provAdmission.Reason)" -ForegroundColor Gray
        continue
    }

    $provEntry = $modelsDb.PSObject.Properties[$prov]
    if (-not $provEntry -or -not $provEntry.Value.models) { continue }
    $provModels = $provEntry.Value.models
    $provPolicyProp = if ($allowlist.PSObject.Properties['provider_policies'] -and $allowlist.provider_policies) { $allowlist.provider_policies.PSObject.Properties[$prov] } else { $null }
    $provExcludedPaid = if ($provPolicyProp -and $provPolicyProp.Value -and $provPolicyProp.Value.PSObject.Properties['excluded_paid_models'] -and $provPolicyProp.Value.excluded_paid_models) {
        @($provPolicyProp.Value.excluded_paid_models)
    } else { @() }

    $candidates = [System.Collections.Generic.List[object]]::new()
    foreach ($baseId in $liveByProvider[$prov]) {
        if ($prov -eq 'inferdex' -and $baseId -cnotmatch ':free$') { continue }
        if (($prov -eq 'openrouter' -or $prov -eq 'unorouter') -and ($baseId -notmatch ':free$')) { continue }
        if ($prov -eq 'orcarouter' -and ($baseId -notmatch '(:free|/free|-free)$')) { continue }
        if ($prov -eq 'aihubmix' -and ($baseId -notmatch '(:free|-free)$')) { continue }
        $canonBase = ConvertTo-CanonicalModelAlias -ModelRef $baseId
        $isExcludedAlias = $false
        foreach ($exProp in @($allowlist.excluded_broken_models.PSObject.Properties)) {
            if ($exProp.Name -ieq $baseId -or (ConvertTo-CanonicalModelAlias -ModelRef ([string]$exProp.Name)) -eq $canonBase) {
                $isExcludedAlias = $true
                break
            }
        }
        if ($isExcludedAlias) { continue }
        foreach ($exm in $provExcludedPaid) {
            $exStr = [string]$exm
            if (-not $exStr) { continue }
            $exFull = if ($exStr.Contains('/') -and $exStr.ToLowerInvariant().StartsWith("$($prov.ToLowerInvariant())/")) { $exStr } else { "$prov/$exStr" }
            if ($baseId -ieq $exFull -or (ConvertTo-CanonicalModelAlias -ModelRef $exFull) -eq $canonBase) {
                $isExcludedAlias = $true
                break
            }
        }
        if ($isExcludedAlias) { continue }
        $alreadyListed = $false
        foreach ($mp in @($allowlist.models.PSObject.Properties)) {
            if ($mp.Name -ieq $baseId -or (ConvertTo-CanonicalModelAlias -ModelRef ([string]$mp.Name)) -eq $canonBase) {
                $alreadyListed = $true
                break
            }
        }
        if ($alreadyListed) { continue }

        $modelSlug = $baseId.Substring($prov.Length + 1)
        if ($modelSlug -match $nonTextRegex) { continue }

        $mProp = $provModels.PSObject.Properties[$modelSlug]
        if (-not $mProp) { continue }
        $m = $mProp.Value
        if (-not (Test-ZeroCostMetadata -CostObj $m.cost)) { continue }
        # Reject candidate if another model under the same provider shares its canonical alias (collision/paid alias protection)
        $hasCanonicalCollision = $false
        foreach ($otherProp in @($provModels.PSObject.Properties)) {
            $otherSlug = [string]$otherProp.Name
            if ($otherSlug -ceq $modelSlug) { continue }
            if ((ConvertTo-CanonicalModelAlias -ModelRef "$prov/$otherSlug") -eq $canonBase) {
                $hasCanonicalCollision = $true
                break
            }
        }
        if ($hasCanonicalCollision) { continue }
        if ($m.tool_call -ne $true) { continue }

        $bm = Get-HeuristicRoleScores -BaseId $baseId -ModelMeta $m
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
            $probeCfgDir = Join-Path $env:TEMP ('ocf-probe-cfg-' + [guid]::NewGuid().ToString('N'))
            $prevProbeCfgEnv = [Environment]::GetEnvironmentVariable('OPENCODE_CONFIG_DIR')
            try {
                New-Item -ItemType Directory -Path $probeCfgDir -Force | Out-Null
                Write-Utf8NoBom -Path (Join-Path $probeCfgDir 'opencode.json') -Content '{"plugins":[]}'
                $env:OPENCODE_CONFIG_DIR = $probeCfgDir
                $probe = Invoke-OpenCodeCaptured -CliPath $cli `
                    -Arguments @('run', '--standalone', '--auto', '--archived', '--format', 'json', '-m', $cand.BaseId, 'Reply with the single word PONG and nothing else.') `
                    -WorkingDirectory $probeDir -TimeoutSeconds 25
            } finally {
                if ($null -eq $prevProbeCfgEnv) {
                    Remove-Item Env:OPENCODE_CONFIG_DIR -ErrorAction SilentlyContinue
                } else {
                    $env:OPENCODE_CONFIG_DIR = $prevProbeCfgEnv
                }
                if (Test-Path $probeCfgDir) {
                    Remove-Item -Path $probeCfgDir -Recurse -Force -ErrorAction SilentlyContinue
                }
            }
            $probeVerdict = Test-LiveProbeZeroCostResult -Probe $probe -CandidateBaseId $cand.BaseId
            $ok = [bool]$probeVerdict.Valid
            if ($ok) {
                if ($allowlist.pending_unverified_candidates.PSObject.Properties[$cand.BaseId]) {
                    $allowlist.pending_unverified_candidates.PSObject.Properties.Remove($cand.BaseId)
                }
                $notes = if ($isDevTier) {
                    "Auto-synced & live-verified dev_free_tier_only tool-call model ($($probe.ElapsedMs)ms)"
                } else {
                    "Auto-synced & live-verified `$0/0 tool-call model ($($probe.ElapsedMs)ms)"
                }
                $provType = if ($cand.Bench.has_published) { 'published_benchmark_plus_heuristic' } else { 'live_probe_plus_heuristic' }
                $modelTier = if ($prov -eq 'cohere') { 3 } else { 2 }
                $modelObj = [ordered]@{
                    cost_class           = $targetCostClass
                    tier                 = $modelTier
                    family               = $cand.Bench.family
                    efficiency           = $cand.Bench.efficiency
                    role_scores          = $cand.Bench.role_scores
                    score_provenance     = [ordered]@{
                        type                = $provType
                        published_benchmark = $cand.Bench.published_benchmark
                        live_probe          = "PONG verified ($($probe.ElapsedMs)ms, cost=0)"
                        role_score_basis    = 'heuristic_routing_weight_not_measured_benchmark'
                    }
                    live_verified_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
                    notes                = $notes
                }
                if ($cand.Bench.is_auto_router) {
                    $modelObj['is_auto_router'] = $true
                }
                $allowlist.models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]$modelObj) -Force
                $newlyAdmitted.Add($cand.BaseId)
                Write-Host "[PASS] Admitted synced model ($targetCostClass): $($cand.BaseId) ($($probe.ElapsedMs)ms)" -ForegroundColor Green
            } elseif ($probeVerdict.Reason -eq 'missing_model_identity') {
                # Keep unverified-identity candidate pending and out of allowlist.models / fallback chains
                $pendingObj = [ordered]@{
                    discovered_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
                    cost_class        = $targetCostClass
                    tier              = 2
                    family            = $cand.Bench.family
                    efficiency        = $cand.Bench.efficiency
                    role_scores       = $cand.Bench.role_scores
                    score_provenance  = [ordered]@{
                        type                = 'heuristic_estimate'
                        published_benchmark = $cand.Bench.published_benchmark
                        live_probe          = 'pending_missing_model_identity'
                        role_score_basis    = 'heuristic_routing_weight_not_measured_benchmark'
                    }
                }
                $allowlist.pending_unverified_candidates | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]$pendingObj) -Force
                $newlyPending.Add($cand.BaseId)
                Write-Host "[WARN] Keeping candidate pending (unverified model identity): $($cand.BaseId)" -ForegroundColor Yellow
            } else {
                if ($allowlist.pending_unverified_candidates.PSObject.Properties[$cand.BaseId]) {
                    $allowlist.pending_unverified_candidates.PSObject.Properties.Remove($cand.BaseId)
                }
                $allowlist.excluded_broken_models | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value "Failed live probe during sync-providers (reason=$($probeVerdict.Reason), exit=$($probe.ExitCode), timedOut=$($probe.TimedOut))" -Force
                $newlyExcluded.Add($cand.BaseId)
                Write-Host "[WARN] Excluded failing synced candidate: $($cand.BaseId) ($($probeVerdict.Reason))" -ForegroundColor Yellow
            }
        } else {
            Write-Host "[INFO] Pending unverified candidate (pass -ProbeLive to verify and admit): $($cand.BaseId) (score=$($cand.Score), class=$targetCostClass)" -ForegroundColor Gray
            if (-not $WhatIf -and -not $ProbeLive) {
                $pendingObj = [ordered]@{
                    discovered_at_utc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
                    cost_class        = $targetCostClass
                    tier              = 2
                    family            = $cand.Bench.family
                    efficiency        = $cand.Bench.efficiency
                    role_scores       = $cand.Bench.role_scores
                    score_provenance  = [ordered]@{
                        type                = 'heuristic_estimate'
                        published_benchmark = $cand.Bench.published_benchmark
                        live_probe          = 'unprobed_pending'
                        role_score_basis    = 'heuristic_routing_weight_not_measured_benchmark'
                    }
                    notes             = 'Discovered metadata-only candidate (unprobed; NOT active in fallback chains until -ProbeLive passes)'
                }
                if ($cand.Bench.is_auto_router) {
                    $pendingObj['is_auto_router'] = $true
                }
                $allowlist.pending_unverified_candidates | Add-Member -MemberType NoteProperty -Name $cand.BaseId -Value ([pscustomobject]$pendingObj) -Force
                $newlyPending.Add($cand.BaseId)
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
    Write-Host "[WHATIF] Would update catalog_snapshot (count=$($snapshot.Count)), admit=$($newlyAdmitted.Count), pending=$($newlyPending.Count), exclude=$($newlyExcluded.Count), and rebuild preset '$activePreset'." -ForegroundColor Cyan
    exit 0
}

$origAllowlistRaw = [System.IO.File]::ReadAllText($allowlistPath, [System.Text.Encoding]::UTF8)
$origFallbackRaw = if (Test-Path $fallbackPath) { [System.IO.File]::ReadAllText($fallbackPath, [System.Text.Encoding]::UTF8) } else { $null }

try {
    Write-Utf8NoBom -Path $allowlistPath -Content (($allowlist | ConvertTo-Json -Depth 10) + "`n")
    [void](New-PresetFallbackConfig -ConfigRoot $ConfigRoot -Allowlist $allowlist -PresetName $activePreset)
} catch {
    Write-Utf8NoBom -Path $allowlistPath -Content $origAllowlistRaw
    if ($null -ne $origFallbackRaw) {
        Write-Utf8NoBom -Path $fallbackPath -Content $origFallbackRaw
    } elseif (Test-Path $fallbackPath) {
        Remove-Item -Path $fallbackPath -Force -ErrorAction SilentlyContinue
    }
    throw
}

Write-Host "[PASS] Synced allowlist (admitted=$($newlyAdmitted.Count), pending=$($newlyPending.Count), excluded=$($newlyExcluded.Count)) and rebuilt interleaved preset '$activePreset'." -ForegroundColor Green
exit 0

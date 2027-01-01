<#
.SYNOPSIS
    Runs the 12-check v2 health, allowlist, fallback, secret, and catalog validation suite.
#>

param(
    [string]$ConfigRoot = (Split-Path -Parent $PSScriptRoot),
    [switch]$OfflineCatalogOnly,
    [switch]$AllowDisconnectedProviders
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)

$script:PassCount = 0
$script:WarnCount = 0
$script:FailCount = 0

function Report-Check {
    param(
        [ValidateSet('PASS', 'WARN', 'FAIL')][string]$Status,
        [string]$Label,
        [string]$Detail
    )
    switch ($Status) {
        'PASS' { $script:PassCount++; $color = 'Green' }
        'WARN' { $script:WarnCount++; $color = 'Yellow' }
        'FAIL' { $script:FailCount++; $color = 'Red' }
    }
    Write-Host ("[{0}] {1}: {2}" -f $Status, $Label, $Detail) -ForegroundColor $color
}

Write-Host "=== OPENCODE FREE FACTORY v2 HEALTH CHECK ($ConfigRoot) ===" -ForegroundColor Cyan

# Check 1: Required v2 files present
$requiredFiles = @(
    'AGENTS.md',
    'opencode.json',
    'opencode-fallback.jsonc',
    'package.json',
    'lib\cooldown-fallback.js',
    'lib\workspace-guard.js',
    'lib\executor-guard.js',
    'lib\telemetry.js',
    'lib\checkpoint.js',
    'lib\watchdog.js',
    'lib\skill-router.js',
    'lib\task-graph.js',
    'lib\adaptive-ranking.js',
    'lib\output-compressor.js',
    'lib\status-footer.js',
    'lib\verification-receipt.js',
    'lib\workspace-snapshot.js',
    'plugins\factory-auto-router.js',
    'workflow\allowlist.json',
    'workflow\browser-qa.mjs',
    'workflow\compression-benchmark.mjs',
    'workflow\model-benchmark.mjs',
    'workflow\MODEL-BENCHMARK-RESULTS.md',
    'workflow\model-benchmark-results.json',
    'workflow\PROVIDER-ERROR-POLICY.md',
    'workflow\common.ps1',
    'workflow\switch-models.ps1',
    'workflow\health-check.ps1',
    'workflow\update.ps1',
    'workflow\factory-status.ps1',
    'workflow\v24-feature-proof.ps1',
    'workflow\deploy.ps1',
    'workflow\test-deploy.ps1',
    'workflow\smoke-test.ps1',
    'workflow\start-factory.ps1',
    'workflow\sync-providers.ps1',
    'workflow\connect-free-providers.ps1',
    'workflow\install-community-skills.ps1',
    'workflow\PROVIDERS-CATALOG.md',
    'workflow\MODEL-BENCHMARKS-GUIDE.md',
    'workflow\SKILLS-AND-PLUGINS-GUIDE.md',
    'workflow\README.md',
    'skills\concise-output\SKILL.md',
    'skills\systematic-debugging\SKILL.md',
    'skills\strict-verification\SKILL.md',
    'skills\arabic-web-design-media\SKILL.md',
    'skills\caveman-mode\SKILL.md',
    'skills\private-mode\SKILL.md',
    'skills\grilling\SKILL.md',
    'skills\clean-code-guard\SKILL.md',
    'skills\test-guard\SKILL.md',
    'skills\docs-guard\SKILL.md',
    'skills\ponytail\SKILL.md',
    'skills\anthropic-hillclimb\SKILL.md',
    'skills\design-hillclimb\SKILL.md',
    'skills\rtk\SKILL.md',
    'skills\caveman\SKILL.md',
    'skills\graphify\SKILL.md',
    'skills\superpowers\SKILL.md',
    'skills\prompt-master\SKILL.md',
    'agents\maestro.md',
    'agents\executor.md',
    'agents\auditor.md',
    'commands\build.md',
    'commands\resume.md',
    'commands\brainstorm.md',
    'commands\factory-status.md',
    'commands\private.md',
    'commands\stop.md'
)
$missingReq = @($requiredFiles | Where-Object { -not (Test-Path (Join-Path $ConfigRoot $_)) })
if ($missingReq.Count -eq 0) {
    Report-Check -Status 'PASS' -Label '01-RequiredFiles' -Detail "All $($requiredFiles.Count) v2.4 managed files present."
} else {
    Report-Check -Status 'FAIL' -Label '01-RequiredFiles' -Detail ("Missing: " + ($missingReq -join ', '))
}

# Check 2: Obsolete v1 / retired split-role files absent
$obsoleteFiles = @(
    'opencode.jsonc',
    'opencode-model-router.overrides.jsonc',
    'free-model-router.json',
    'plugins\free-model-router.ts',
    'commands\free.md',
    'workflow\setup-local-models.ps1',
    'agents\planner.md',
    'agents\critic.md',
    'agents\verifier.md'
)
$foundObsolete = @($obsoleteFiles | Where-Object { Test-Path (Join-Path $ConfigRoot $_) })
if ($foundObsolete.Count -eq 0) {
    Report-Check -Status 'PASS' -Label '02-ObsoleteV1Files' -Detail 'Zero obsolete v1 files found.'
} else {
    Report-Check -Status 'FAIL' -Label '02-ObsoleteV1Files' -Detail ("Obsolete v1 files present: " + ($foundObsolete -join ', '))
}

# Check 3: JSON/JSONC parse and single-plugin invariant
$opencodeCfg = $null
$fallbackCfg = $null
$allowlist = $null
try {
    $opencodeCfg = Read-JsonFile -Path (Join-Path $ConfigRoot 'opencode.json')
    $fallbackCfg = Read-JsoncFile -Path (Join-Path $ConfigRoot 'opencode-fallback.jsonc')
    $allowlist = Get-Allowlist -ConfigRoot $ConfigRoot
    $pluginPkgs = @(Get-ConfiguredPluginPackages -OpencodeCfg $opencodeCfg)
    $allowedPlugins = @('opencode-dcp')
    $unknownPlugins = @($pluginPkgs | Where-Object { $allowedPlugins -notcontains $_ })
    $hasDualFallbackPlugin = ($pluginPkgs -contains 'opencode-runtime-fallback')
    $hasUnifiedRouter = (Test-Path (Join-Path $ConfigRoot 'plugins\factory-auto-router.js')) -and (Test-Path (Join-Path $ConfigRoot 'lib\cooldown-fallback.js'))
    $hasRetryOnErrors = ($null -ne $fallbackCfg.PSObject.Properties['retry_on_errors']) -and (@($fallbackCfg.retry_on_errors).Count -gt 0)
    $hasLegacyStatusKey = ($null -ne $fallbackCfg.PSObject.Properties['retryable_status_codes'])
    if ($hasDualFallbackPlugin) {
        Report-Check -Status 'FAIL' -Label '03-ConfigSyntaxAndPlugin' -Detail "Dual fallback ownership detected: remove 'opencode-runtime-fallback' from opencode.json; factory-auto-router owns unified fallback and cooldown dispatch."
    } elseif (-not $hasUnifiedRouter) {
        Report-Check -Status 'FAIL' -Label '03-ConfigSyntaxAndPlugin' -Detail "Unified fallback engine missing: expected plugins/factory-auto-router.js and lib/cooldown-fallback.js."
    } elseif ($unknownPlugins.Count -gt 0 -or -not ($pluginPkgs -contains 'opencode-dcp')) {
        Report-Check -Status 'FAIL' -Label '03-ConfigSyntaxAndPlugin' -Detail ("Unexpected plugins: [" + ($pluginPkgs -join ', ') + "]; expected=[opencode-dcp] + local plugins/factory-auto-router.js")
    } elseif ($hasLegacyStatusKey -or -not $hasRetryOnErrors) {
        Report-Check -Status 'FAIL' -Label '03-ConfigSyntaxAndPlugin' -Detail "Fallback config must define non-empty 'retry_on_errors' and must NOT contain 'retryable_status_codes'."
    } else {
        Report-Check -Status 'PASS' -Label '03-ConfigSyntaxAndPlugin' -Detail ("Valid JSON/JSONC; unified owner=factory-auto-router; npm_plugins=[" + ($pluginPkgs -join ', ') + "]; retry_on_errors=" + (@($fallbackCfg.retry_on_errors) -join ','))
    }
} catch {
    Report-Check -Status 'FAIL' -Label '03-ConfigSyntaxAndPlugin' -Detail $_.Exception.Message
}

$activePreset = if ($fallbackCfg -and $fallbackCfg.active_preset) { [string]$fallbackCfg.active_preset } else { '' }
$primaries = $null
try {
    $primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
} catch {
    Report-Check -Status 'FAIL' -Label '03b-AgentFrontmatter' -Detail $_.Exception.Message
}

# Collect all configured model strings
$allConfigured = [System.Collections.Generic.List[object]]::new()
if ($opencodeCfg) {
    $allConfigured.Add([pscustomobject]@{ Source = 'opencode.json:model'; Ref = [string]$opencodeCfg.model })
    if ($opencodeCfg.small_model) {
        $allConfigured.Add([pscustomobject]@{ Source = 'opencode.json:small_model'; Ref = [string]$opencodeCfg.small_model })
    }
}
if ($primaries) {
    foreach ($k in $primaries.Keys) {
        $allConfigured.Add([pscustomobject]@{ Source = "agents/$k.md"; Ref = [string]$primaries[$k] })
    }
}
if ($fallbackCfg) {
    foreach ($m in @($fallbackCfg.fallback_models)) {
        $allConfigured.Add([pscustomobject]@{ Source = 'fallback:global'; Ref = [string]$m })
    }
    if ($fallbackCfg.agents) {
        foreach ($prop in $fallbackCfg.agents.PSObject.Properties) {
            foreach ($m in @($prop.Value.fallback_models)) {
                $allConfigured.Add([pscustomobject]@{ Source = "fallback:$($prop.Name)"; Ref = [string]$m })
            }
        }
    }
}

# Check 4: Preset definition & fail-closed billing gates (Copilot AI Credits + Google AI Studio)
$presetValid = $false
if ($allowlist -and $activePreset) {
    $presetProp = $allowlist.presets.PSObject.Properties[$activePreset]
    if ($presetProp) {
        $presetObj = $presetProp.Value
        $reqEnvs = @(Get-PresetRequiredEnvs -PresetObj $presetObj)
        $googleRefs = @($allConfigured | Where-Object { $_.Ref.StartsWith('google/', [System.StringComparison]::OrdinalIgnoreCase) })
        $copilotRefs = @($allConfigured | Where-Object { $_.Ref.StartsWith('github-copilot/', [System.StringComparison]::OrdinalIgnoreCase) })
        $devTierRefs = @($allConfigured | Where-Object { $_.Ref -match '^(?i)(groq|sambanova|mistral)/' })
        $missingEnvs = @($reqEnvs | Where-Object { [Environment]::GetEnvironmentVariable($_) -ne 'true' })

        if ($missingEnvs.Count -gt 0) {
            Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail ("Preset '$activePreset' blocked: set " + (($missingEnvs | ForEach-Object { "`$env:$_='true'" }) -join ' and ') + '.')
        } elseif ($copilotRefs.Count -gt 0 -and ([Environment]::GetEnvironmentVariable('OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED') -ne 'true')) {
            Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail "Found github-copilot/* models without `$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED='true'."
        } elseif ($googleRefs.Count -gt 0 -and ([Environment]::GetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED') -ne 'true')) {
            Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail "Found google/* models without `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED='true'."
        } elseif ($devTierRefs.Count -gt 0 -and ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -ne 'true')) {
            Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail "Found dev-free-tier models (groq/sambanova/mistral) without `$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED='true'."
        } else {
            $presetValid = $true
            $gateDesc = if ($reqEnvs.Count -gt 0) { "confirmed via " + ($reqEnvs -join ',') } else { 'zero gated Copilot/Google/DevTier routes' }
            Report-Check -Status 'PASS' -Label '04-PresetAndBillingGates' -Detail "Preset '$activePreset' valid ($gateDesc)."
            if ($copilotRefs.Count -gt 0 -or $googleRefs.Count -gt 0 -or $devTierRefs.Count -gt 0 -or $reqEnvs.Count -gt 0) {
                Report-Check -Status 'WARN' -Label '04b-AccountBillingUnverifiable' -Detail 'Account-level billing settings ($0 Copilot AI Credits additional-usage stop / GCP free-tier detachment / zero-card dev-tier accounts) cannot be verified automatically; relying on operator confirmation env vars.'
            }
        }
    } else {
        Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail "Unknown active_preset '$activePreset'."
    }
} else {
    Report-Check -Status 'FAIL' -Label '04-PresetAndBillingGates' -Detail 'Missing allowlist or active_preset.'
}

# Check 5: Explicit strict-free-no-copilot contract verification
if ($allowlist) {
    $strictProp = $allowlist.presets.PSObject.Properties['strict-free-no-copilot']
    $strictContractOk = $strictProp -and (@($strictProp.Value.allowed_cost_classes).Count -eq 1) -and ($strictProp.Value.allowed_cost_classes[0] -eq 'zero_billing')
    if (-not $strictContractOk) {
        Report-Check -Status 'FAIL' -Label '05-StrictFreeContract' -Detail "allowlist.presets['strict-free-no-copilot'] must allow only zero_billing."
    } elseif ($activePreset -eq 'strict-free-no-copilot') {
        $disallowedInStrict = @($allConfigured | Where-Object {
            $_.Ref.StartsWith('github-copilot/', [System.StringComparison]::OrdinalIgnoreCase) -or
            $_.Ref.StartsWith('google/', [System.StringComparison]::OrdinalIgnoreCase) -or
            $_.Ref -match '^(?i)(groq|sambanova|mistral)/'
        })
        if ($disallowedInStrict.Count -eq 0) {
            Report-Check -Status 'PASS' -Label '05-StrictFreeContract' -Detail 'strict-free-no-copilot active: zero github-copilot/* and zero google/* entries verified.'
        } else {
            Report-Check -Status 'FAIL' -Label '05-StrictFreeContract' -Detail ("Strict preset leaked forbidden models: " + (($disallowedInStrict | ForEach-Object { "$($_.Source)=$($_.Ref)" }) -join '; '))
        }
    } else {
        Report-Check -Status 'PASS' -Label '05-StrictFreeContract' -Detail "strict-free-no-copilot contract verified in allowlist.json (current preset: $activePreset)."
    }
}

# Check 6: Allowlist & cost_class check on every configured model
$allowFailures = [System.Collections.Generic.List[string]]::new()
if ($allowlist -and $presetValid) {
    foreach ($item in $allConfigured) {
        $isPrimaryItem = ($item.Source -match '^agents/' -or $item.Source -eq 'opencode.json:model' -or $item.Source -eq 'opencode.json:small_model')
        if ($isPrimaryItem) {
            $chk = Test-AllowedModelRef -ModelRef $item.Ref -Allowlist $allowlist -PresetName $activePreset -IsPrimary
        } else {
            $chk = Test-AllowedModelRef -ModelRef $item.Ref -Allowlist $allowlist -PresetName $activePreset
        }
        if (-not $chk.Valid) {
            $allowFailures.Add("$($item.Source) '$($item.Ref)': $($chk.Reason)")
        }
    }
}
if ($allowFailures.Count -eq 0 -and $presetValid) {
    Report-Check -Status 'PASS' -Label '06-AllowlistCompliance' -Detail "All $($allConfigured.Count) configured model references passed allowlist and cost_class checks."
} else {
    $msg = if ($allowFailures.Count -gt 0) { $allowFailures -join ' | ' } else { 'Skipped due to preset failure.' }
    Report-Check -Status 'FAIL' -Label '06-AllowlistCompliance' -Detail $msg
}

# Check 6b: Provider admission registry (v2.5 fail-closed gates)
$admissionIssues = [System.Collections.Generic.List[string]]::new()
if ($allowlist -and $allowlist.PSObject.Properties['provider_policies']) {
    $validAdmission = @('admitted', 'candidate', 'pending', 'rejected', 'excluded')
    foreach ($pp in $allowlist.provider_policies.PSObject.Properties) {
        $pv = $pp.Value
        $admProp = $pv.PSObject.Properties['admission']
        $adm = if ($admProp -and ($admProp.Value -is [string])) { $admProp.Value.ToLowerInvariant() } else { '' }
        if ($validAdmission -notcontains $adm) { $admissionIssues.Add("$($pp.Name): missing/unknown admission '$adm'") }
        foreach ($bf in @('hard_stop_verified', 'card_required', 'billing_required')) {
            $bfp = $pv.PSObject.Properties[$bf]
            if (-not $bfp -or -not ($bfp.Value -is [bool])) {
                $admissionIssues.Add("$($pp.Name): '$bf' must be a strict boolean")
            }
        }
        if ($adm -eq 'admitted' -and $pv.card_required -eq $true) {
            $admissionIssues.Add("$($pp.Name): admitted provider cannot have card_required=true")
        }
        $st = Get-ProviderAdmission -Allowlist $allowlist -Provider $pp.Name
        if ($adm -eq 'admitted' -and $st.Status -ne 'Admitted') { $admissionIssues.Add("$($pp.Name): $($st.Reason)") }
    }
    foreach ($mp in $allowlist.models.PSObject.Properties) {
        $prov = ($mp.Name -split '/')[0]
        $st = Get-ProviderAdmission -Allowlist $allowlist -Provider $prov
        if ($st.Status -ne 'Admitted') { $admissionIssues.Add("model '$($mp.Name)': $($st.Reason)") }
    }
    foreach ($perm in @('axforge', 'aion', 'siliconflow-cn', 'mistral', 'huggingface', 'ollama-cloud', 'cerebras', 'github-models', 'agy', 'kiro', 't3-web', 'logfare', 'sambanova')) {
        if ((Get-ProviderAdmission -Allowlist $allowlist -Provider $perm).Status -ne 'Blocked') { $admissionIssues.Add("$perm must stay permanently excluded") }
    }
}
if ($admissionIssues.Count -eq 0) {
    Report-Check -Status 'PASS' -Label '06b-ProviderAdmission' -Detail 'Provider admission registry valid: no model from a pending/excluded provider; permanent exclusions enforced.'
} else {
    Report-Check -Status 'FAIL' -Label '06b-ProviderAdmission' -Detail ($admissionIssues -join ' | ')
}
# Check 7: Variant normalization, duplicate BaseId, primary exclusion, cross-family & interleaving
$dupFailures = [System.Collections.Generic.List[string]]::new()
if ($primaries) {
    $primaryBaseSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    $primaryFamilyMap = @{}
    foreach ($pRole in $primaries.Keys) {
        $pBase = (Split-ModelRef -ModelRef $primaries[$pRole]).BaseId
        if (-not $primaryBaseSet.Add($pBase)) {
            $dupFailures.Add("cross-family violation: duplicate primary BaseId '$pBase' on '$pRole'")
        }
        if ($allowlist -and $allowlist.models) {
            $pEntryProp = $allowlist.models.PSObject.Properties[$pBase]
            if ($pEntryProp) {
                $pEntry = $pEntryProp.Value
                if ($pEntry.PSObject.Properties['is_auto_router'] -and $pEntry.is_auto_router -eq $true) {
                    $dupFailures.Add("cross-family violation: opaque auto-router '$pBase' cannot be a fixed primary for '$pRole'")
                }
                if ($pEntry.PSObject.Properties['family'] -and -not [string]::IsNullOrWhiteSpace([string]$pEntry.family)) {
                    $fam = ([string]$pEntry.family).ToLowerInvariant()
                    if ($primaryFamilyMap.ContainsKey($fam)) {
                        $dupFailures.Add("cross-family violation: duplicate primary family '$fam' on '$pRole' (already used by '$($primaryFamilyMap[$fam])')")
                    } else {
                        $primaryFamilyMap[$fam] = $pRole
                    }
                }
            }
        }
    }
}
if ($fallbackCfg) {
    $gModels = @($fallbackCfg.fallback_models)
    $gSeen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    foreach ($m in $gModels) {
        try {
            $b = (Split-ModelRef -ModelRef $m).BaseId
            if (-not $gSeen.Add($b)) {
                $dupFailures.Add("global duplicate BaseId '$b'")
            }
        } catch {
            $dupFailures.Add("global invalid '$m'")
        }
    }
    $gRr = Test-RoundRobinProviderOrder -Chain $gModels
    if (-not $gRr.Valid) {
        $dupFailures.Add("global: $($gRr.Reason)")
    }

    if ($fallbackCfg.agents -and $primaries) {
        foreach ($prop in $fallbackCfg.agents.PSObject.Properties) {
            $aName = $prop.Name
            $aModels = @($prop.Value.fallback_models)
            $aSeen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
            $primaryBase = $null
            if ($primaries.Contains($aName)) {
                $primaryBase = (Split-ModelRef -ModelRef $primaries[$aName]).BaseId
            } elseif ($aName -eq 'build' -and $opencodeCfg) {
                $primaryBase = (Split-ModelRef -ModelRef $opencodeCfg.model).BaseId
            } elseif ($aName -eq 'plan' -and $primaries.Contains('maestro')) {
                $primaryBase = (Split-ModelRef -ModelRef $primaries['maestro']).BaseId
            }

            foreach ($m in $aModels) {
                try {
                    $b = (Split-ModelRef -ModelRef $m).BaseId
                    if (-not $aSeen.Add($b)) {
                        $dupFailures.Add("${aName}: duplicate BaseId '$b'")
                    }
                    if ($primaryBase -and $b -eq $primaryBase) {
                        $dupFailures.Add("${aName}: fallback contains primary BaseId '$b'")
                    }
                } catch {
                    $dupFailures.Add("${aName}: invalid '$m'")
                }
            }
            $aRr = Test-RoundRobinProviderOrder -Chain $aModels
            if (-not $aRr.Valid) {
                $dupFailures.Add("${aName}: $($aRr.Reason)")
            }
        }
    }
}
if ($dupFailures.Count -eq 0 -and $fallbackCfg) {
    Report-Check -Status 'PASS' -Label '07-ChainUniqueness' -Detail 'Cross-family primaries distinct, chains provider-interleaved, zero duplicate BaseIds or self-fallbacks.'
} else {
    Report-Check -Status 'FAIL' -Label '07-ChainUniqueness' -Detail ($dupFailures -join ' | ')
}

# Check 8: Fallback depth vs max_fallback_attempts
if ($fallbackCfg) {
    $maxAttempts = [int]$fallbackCfg.max_fallback_attempts
    $longest = @($fallbackCfg.fallback_models).Count
    $longestName = 'global'
    if ($fallbackCfg.agents) {
        foreach ($prop in $fallbackCfg.agents.PSObject.Properties) {
            $len = @($prop.Value.fallback_models).Count
            if ($len -gt $longest) {
                $longest = $len
                $longestName = $prop.Name
            }
        }
    }
    if ($maxAttempts -ge $longest -and $longest -gt 0) {
        Report-Check -Status 'PASS' -Label '08-FallbackReachability' -Detail "max_fallback_attempts ($maxAttempts) >= max chain length ($longest on '$longestName')."
    } else {
        Report-Check -Status 'FAIL' -Label '08-FallbackReachability' -Detail "max_fallback_attempts ($maxAttempts) < chain length ($longest on '$longestName')."
    }
} else {
    Report-Check -Status 'FAIL' -Label '08-FallbackReachability' -Detail 'Fallback config missing.'
}

# Check 9: Scoped forbidden-provider content scan (runtime files only; excludes ai-collab/**, README, allowlist, .gitignore)
$runtimeFilesToScan = [System.Collections.Generic.List[string]]::new()
foreach ($rel in @('opencode.json', 'opencode-fallback.jsonc', 'lib\cooldown-fallback.js', 'lib\workspace-guard.js', 'lib\executor-guard.js', 'lib\telemetry.js', 'lib\output-compressor.js', 'lib\status-footer.js', 'lib\verification-receipt.js', 'lib\workspace-snapshot.js', 'lib\checkpoint.js', 'lib\watchdog.js', 'lib\skill-router.js', 'lib\task-graph.js', 'lib\adaptive-ranking.js', 'plugins\factory-auto-router.js', 'workflow\start-factory.ps1', 'workflow\switch-models.ps1', 'workflow\factory-status.ps1', 'workflow\deploy.ps1', 'workflow\smoke-test.ps1', 'workflow\sync-providers.ps1', 'workflow\connect-free-providers.ps1', 'workflow\install-community-skills.ps1')) {
    $p = Join-Path $ConfigRoot $rel
    if (Test-Path $p) { $runtimeFilesToScan.Add($p) }
}
foreach ($dirName in @('agents', 'commands')) {
    $d = Join-Path $ConfigRoot $dirName
    if (Test-Path $d) {
        Get-ChildItem -Path $d -Filter '*.md' -File | ForEach-Object { $runtimeFilesToScan.Add($_.FullName) }
    }
}
$badPattern = '(?i)(ollama/|lmstudio/|vllm/|openrouter/anthropic/|big-pickle)'
$scanHits = [System.Collections.Generic.List[string]]::new()
foreach ($f in $runtimeFilesToScan) {
    $matches = Select-String -Path $f -Pattern $badPattern -AllMatches
    foreach ($m in $matches) {
        $relPath = $f.Substring($ConfigRoot.Length).TrimStart('\', '/')
        $scanHits.Add("${relPath}:$($m.LineNumber)")
    }
}
$omniConfigFiles = [System.Collections.Generic.List[string]]::new()
foreach ($rel in @('opencode.json', 'opencode-fallback.jsonc')) {
    $p = Join-Path $ConfigRoot $rel
    if (Test-Path $p) { $omniConfigFiles.Add($p) }
}
$agentsDirForScan = Join-Path $ConfigRoot 'agents'
if (Test-Path $agentsDirForScan) {
    Get-ChildItem -Path $agentsDirForScan -Filter '*.md' -File | ForEach-Object { $omniConfigFiles.Add($_.FullName) }
}
$omniHits = [System.Collections.Generic.List[string]]::new()
foreach ($f in $omniConfigFiles) {
    $oMatches = Select-String -Path $f -Pattern '(?i)omniroute/' -AllMatches
    foreach ($m in $oMatches) {
        $relPath = $f.Substring($ConfigRoot.Length).TrimStart('\', '/')
        $omniHits.Add("${relPath}:$($m.LineNumber)")
    }
}
$omniConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_OMNIROUTE_FREE_CONFIRMED') -eq 'true')
if ($scanHits.Count -gt 0) {
    Report-Check -Status 'FAIL' -Label '09-ForbiddenRuntimeScan' -Detail ("Hits: " + ($scanHits -join ', '))
} elseif ($omniHits.Count -gt 0 -and -not $omniConfirmed) {
    Report-Check -Status 'FAIL' -Label '09-ForbiddenRuntimeScan' -Detail ("omniroute/ cloud proxy referenced without OPENCODE_OMNIROUTE_FREE_CONFIRMED=true opt-in: " + ($omniHits -join ', '))
} elseif ($omniHits.Count -gt 0 -and $omniConfirmed) {
    Report-Check -Status 'PASS' -Label '09-ForbiddenRuntimeScan' -Detail "Scanned $($runtimeFilesToScan.Count) runtime files; optional cloud proxy omniroute/ permitted via OPENCODE_OMNIROUTE_FREE_CONFIRMED=true; local GPU servers ollama/lmstudio/vllm remain banned."
} else {
    Report-Check -Status 'PASS' -Label '09-ForbiddenRuntimeScan' -Detail "Scanned $($runtimeFilesToScan.Count) runtime files; zero ollama/lmstudio/vllm/anthropic/big-pickle hits."
}

# Check 10: Secret & sensitive artifact hygiene
$isGitRepo = Test-Path (Join-Path $ConfigRoot '.git')
if ($isGitRepo) {
    $gitignorePath = Join-Path $ConfigRoot '.gitignore'
    $giContent = if (Test-Path $gitignorePath) { [System.IO.File]::ReadAllText($gitignorePath) } else { '' }
    $missingGi = @(@('service.json', '*.log', '*.jsonl', 'telemetry/', '*.state.json', '.env') | Where-Object { $giContent -notmatch [regex]::Escape($_) })

    $wtForbidden = Get-ChildItem -Path $ConfigRoot -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object {
        $_.FullName -notmatch '\\\.git\\' -and
        $_.FullName -notmatch '\\node_modules\\' -and
        (
            $_.Name -eq 'service.json' -or
            $_.Name -like '*.log' -or
            $_.Name -like '*.jsonl' -or
            $_.Name -like '*.state.json' -or
            $_.Name -eq '.env' -or
            ($_.Name -like '.env.*' -and $_.Name -ne '.env.example')
        )
    }

    $trackedForbidden = @()
    $secretHits = [System.Collections.Generic.List[string]]::new()
    $portabilityHits = [System.Collections.Generic.List[string]]::new()
    $gitScanCompleted = $false
    $gitScanError = $null
    $gitCmd = Get-Command git -ErrorAction SilentlyContinue
    if (-not $gitCmd) {
        $gitScanError = "Git executable is unavailable; cannot verify tracked and untracked files."
    } else {
        Push-Location $ConfigRoot
        try {
            $lsTracked = @(git ls-files)
            if ($LASTEXITCODE -ne 0) {
                $gitScanError = "git ls-files exited $LASTEXITCODE."
            } else {
                $lsOthers = @(git ls-files --others --exclude-standard)
                if ($LASTEXITCODE -ne 0) {
                    $gitScanError = "git ls-files --others exited $LASTEXITCODE."
                } else {
                    $gitScanCompleted = $true
                    $trackedForbidden = @($lsTracked | Where-Object {
                        $_ -match '(^|/)service\.json$' -or
                        $_ -match '\.log$' -or
                        $_ -match '\.jsonl$' -or
                        $_ -match '\.state\.json$' -or
                        ($_ -match '(^|/)\.env(\.|$)' -and $_ -notmatch '\.env\.example$')
                    })
                    $secretRegex = '(github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-or-v1-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z\-_]{35}|gsk_[A-Za-z0-9]{20,}|nvapi-[A-Za-z0-9\-_]{20,})'
                    foreach ($rel in ($lsTracked + $lsOthers | Select-Object -Unique)) {
                        $full = Join-Path $ConfigRoot $rel
                        if ((Test-Path $full) -and $rel -ne 'workflow\health-check.ps1' -and $rel -ne 'workflow/health-check.ps1') {
                            $hits = Select-String -Path $full -Pattern $secretRegex -ErrorAction SilentlyContinue
                            foreach ($h in $hits) {
                                $secretHits.Add("${rel}:$($h.LineNumber)")
                            }
                        }
                    }

                    $markdownFiles = @($lsTracked + $lsOthers | Select-Object -Unique | Where-Object { $_ -match '\.md$' })
                    $personalLeakRegex = '(?i)(?:[A-Z]:[\\/]Users[\\/](?!<)(?![%$])[A-Za-z0-9._-]+|D:[\\/]Projects|C:[\\/]AIClipAgent|(?<![A-Za-z0-9_.:/-])/(?:Users|home)/(?!<)(?![$%])[A-Za-z0-9._-]+)'
                    foreach ($pRel in $markdownFiles) {
                        $pFull = Join-Path $ConfigRoot $pRel
                        if (Test-Path $pFull) {
                            $pHits = Select-String -Path $pFull -Pattern $personalLeakRegex -ErrorAction SilentlyContinue
                            foreach ($ph in $pHits) {
                                $portabilityHits.Add("${pRel}:$($ph.LineNumber)")
                            }
                        }
                    }

                    $repoAgentsPath = Join-Path $ConfigRoot 'AGENTS.md'
                    if (Test-Path $repoAgentsPath) {
                        $repoAgentsText = [System.IO.File]::ReadAllText($repoAgentsPath, [System.Text.Encoding]::UTF8)
                        if ($repoAgentsText -match '<!--\s*AUTO-DISCOVERED LOCAL SKILLS\s*-->') {
                            $portabilityHits.Add('AGENTS.md:AUTO_DISCOVERED_MARKER')
                        }
                        if ($repoAgentsText -match 'bdk-\*' -or $repoAgentsText -match '\bgame-development\b') {
                            $portabilityHits.Add('AGENTS.md:HOST_SPECIFIC_SKILLS')
                        }
                    }
                }
            }
        } finally {
            Pop-Location
        }
    }

    if ($gitScanCompleted -and $missingGi.Count -eq 0 -and @($wtForbidden).Count -eq 0 -and $trackedForbidden.Count -eq 0 -and $secretHits.Count -eq 0 -and $portabilityHits.Count -eq 0) {
        Report-Check -Status 'PASS' -Label '10-SecretAndGitHygiene' -Detail 'Git index and worktree clean: zero service.json, logs, state files, token patterns, or personal portability leaks.'
    } else {
        $parts = @()
        if ($gitScanError) { $parts += $gitScanError }
        if ($missingGi.Count -gt 0) { $parts += "Missing .gitignore: $($missingGi -join ',')" }
        if (@($wtForbidden).Count -gt 0) { $parts += "Worktree forbidden: $((@($wtForbidden) | ForEach-Object { $_.Name }) -join ',')" }
        if ($trackedForbidden.Count -gt 0) { $parts += "Tracked forbidden: $($trackedForbidden -join ',')" }
        if ($secretHits.Count -gt 0) { $parts += "Secret matches: $($secretHits -join ',')" }
        if ($portabilityHits.Count -gt 0) { $parts += "Portability leaks: $($portabilityHits -join ',')" }
        Report-Check -Status 'FAIL' -Label '10-SecretAndGitHygiene' -Detail ($parts -join ' | ')
    }
} else {
    $hasSvc = Test-Path (Join-Path $ConfigRoot 'service.json')
    Report-Check -Status 'PASS' -Label '10-SecretAndGitHygiene' -Detail "Live/temp target (non-git). service.json preserved=$hasSvc."
}

# Check 11: OpenCode CLI resolution
$cliPath = $null
try {
    $cliPath = Resolve-OpenCodeCli
    $ver = (& $cliPath --version 2>&1 | Out-String).Trim()
    Report-Check -Status 'PASS' -Label '11-OpenCodeCli' -Detail "Resolved '$cliPath' ($ver)."
} catch {
    if ($OfflineCatalogOnly) {
        Report-Check -Status 'WARN' -Label '11-OpenCodeCli' -Detail "CLI check skipped/unavailable in OfflineCatalogOnly mode: $($_.Exception.Message)"
    } else {
        Report-Check -Status 'FAIL' -Label '11-OpenCodeCli' -Detail $_.Exception.Message
    }
}

# Check 12: Live catalog availability vs snapshot drift separation
if ($OfflineCatalogOnly) {
    Report-Check -Status 'WARN' -Label '12-LiveCatalogCheck' -Detail 'Skipped because -OfflineCatalogOnly was specified.'
} elseif ($cliPath -and $allowlist) {
    try {
        $previousConfigDir = $env:OPENCODE_CONFIG_DIR
        try {
            $env:OPENCODE_CONFIG_DIR = (Resolve-Path -LiteralPath $ConfigRoot).Path
            $snap = Get-LiveCatalogSnapshot -CliPath $cliPath
        } finally {
            $env:OPENCODE_CONFIG_DIR = $previousConfigDir
        }
        $missingLive = [System.Collections.Generic.List[string]]::new()
        $checkedBases = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
        $absentProviders = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        $catalogProviders = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        foreach ($m in $snap.Set) { [void]$catalogProviders.Add(($m -split '/', 2)[0]) }
        $verifiedLive = 0
        foreach ($item in $allConfigured) {
            try {
                $b = (Split-ModelRef -ModelRef $item.Ref).BaseId
                if (-not $checkedBases.Add($b)) { continue }
                if ($snap.Set.Contains($b)) {
                    $verifiedLive++
                } else {
                    $provider = ($b -split '/', 2)[0]
                    if ($AllowDisconnectedProviders -and $provider -ne 'opencode' -and -not $catalogProviders.Contains($provider)) {
                        [void]$absentProviders.Add($provider)
                    } else {
                        $missingLive.Add("$($item.Source)='$b'")
                    }
                }
            } catch {}
        }
        if ($absentProviders.Count) {
            Report-Check -Status 'WARN' -Label '12a-DisconnectedProviders' -Detail ("Provider catalogs unavailable; connect the relevant providers to enable their routes: " + (($absentProviders | Sort-Object) -join ', '))
        }
        if ($missingLive.Count -gt 0) {
            Report-Check -Status 'FAIL' -Label '12-LiveCatalogCheck' -Detail ("Configured models missing from live catalog: " + ($missingLive -join ', '))
        } else {
            Report-Check -Status 'PASS' -Label '12-LiveCatalogCheck' -Detail "Verified $verifiedLive connected configured BaseIds in the live catalog ($($snap.Count) models)."
        }

        $pinnedHash = [string]$allowlist.catalog_snapshot.sha256
        if ($pinnedHash -and $snap.Sha256 -ne $pinnedHash) {
            Report-Check -Status 'WARN' -Label '12b-CatalogDrift' -Detail "Upstream catalog drift detected (live count=$($snap.Count) sha=$($snap.Sha256.Substring(0,12)); pinned count=$($allowlist.catalog_snapshot.model_count) sha=$($pinnedHash.Substring(0,12))). Not a config failure."
        } else {
            Report-Check -Status 'PASS' -Label '12b-CatalogDrift' -Detail "Live catalog matches pinned snapshot ($($snap.Count) models)."
        }
    } catch {
        Report-Check -Status 'FAIL' -Label '12-LiveCatalogCheck' -Detail $_.Exception.Message
    }
}

Write-Host ''
Write-Host ("SUMMARY: PASS={0} WARN={1} FAIL={2}" -f $script:PassCount, $script:WarnCount, $script:FailCount) -ForegroundColor Cyan
if ($script:FailCount -gt 0) {
    exit 1
}
exit 0

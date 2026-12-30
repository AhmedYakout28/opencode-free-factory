<#
.SYNOPSIS
    Read-only Factory Status & Doctor report for OpenCode Free Factory v2.4.
    Inspects runtime compatibility, active routes, cooldowns, executor leases,
    verified checkpoints, and redacted JSONL telemetry without mutating files.
#>

param(
    [string]$ConfigRoot,
    [string]$ProjectDir = (Get-Location).Path,
    [int]$RecentEvents = 10,
    [string]$SessionId = '',
    [string]$Model = '',
    [switch]$Json,
    [switch]$OfflineCatalogOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

if (-not $ConfigRoot) {
    $homeLiveRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode'
    if (Test-Path (Join-Path $homeLiveRoot 'opencode.json')) {
        $ConfigRoot = $homeLiveRoot
    } else {
        $ConfigRoot = (Split-Path -Parent $PSScriptRoot)
    }
}

[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)
$psExe = Resolve-PowerShellExecutable

function Convert-EpochToIso {
    param([double]$EpochMs)
    if ($EpochMs -le 0) { return $null }
    try {
        return ([DateTimeOffset]::FromUnixTimeMilliseconds([long]$EpochMs)).UtcDateTime.ToString('o')
    } catch {
        return $null
    }
}

$diagnostics = [System.Collections.Generic.List[object]]::new()
function Add-Diagnostic {
    param(
        [ValidateSet('info', 'warn', 'error')][string]$Severity,
        [string]$Code,
        [string]$Message,
        [string]$Action = ''
    )
    $diagnostics.Add([pscustomobject]@{
        severity = $Severity
        code     = $Code
        message  = $Message
        action   = $Action
    })
}

# 1. Runtime & config inspection
$cliPath = $null
$cliVersion = $null
if (-not $OfflineCatalogOnly) {
    try {
        $cliPath = Resolve-OpenCodeCli
        $cliVersion = (& $cliPath --version 2>&1 | Out-String).Trim()
    } catch {
        Add-Diagnostic -Severity 'warn' -Code 'CLI_MISSING' -Message $_.Exception.Message -Action 'Install OpenCode Desktop/CLI or ensure opencode-cli.exe is discoverable.'
    }
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeVersion = $null
if ($nodeCmd) {
    try {
        $nodeVersion = (& $nodeCmd.Source --version 2>&1 | Out-String).Trim()
    } catch {}
} else {
    Add-Diagnostic -Severity 'warn' -Code 'NODE_MISSING' -Message 'Node.js executable not found on PATH.' -Action 'Install Node.js >= 22 for factory-auto-router, browser-qa, and checkpoint tools.'
}

$opencodeJsonPath = Join-Path $ConfigRoot 'opencode.json'
$fallbackJsonPath = Join-Path $ConfigRoot 'opencode-fallback.jsonc'
$opencodeCfg = $null
$fallbackCfg = $null
$hasCriticalConfigError = $false

if (Test-Path $opencodeJsonPath) {
    try {
        $opencodeCfg = Read-JsonFile -Path $opencodeJsonPath
    } catch {
        $hasCriticalConfigError = $true
        Add-Diagnostic -Severity 'error' -Code 'OPENCODE_JSON_INVALID' -Message $_.Exception.Message -Action 'Fix or redeploy opencode.json.'
    }
} else {
    $hasCriticalConfigError = $true
    Add-Diagnostic -Severity 'error' -Code 'OPENCODE_JSON_MISSING' -Message "Missing $opencodeJsonPath" -Action 'Run .\workflow\deploy.ps1 to deploy managed files.'
}

if (Test-Path $fallbackJsonPath) {
    try {
        $fallbackCfg = Read-JsoncFile -Path $fallbackJsonPath
    } catch {
        $hasCriticalConfigError = $true
        Add-Diagnostic -Severity 'error' -Code 'FALLBACK_JSONC_INVALID' -Message $_.Exception.Message -Action 'Run .\workflow\switch-models.ps1 or .\workflow\deploy.ps1.'
    }
} else {
    $hasCriticalConfigError = $true
    Add-Diagnostic -Severity 'error' -Code 'FALLBACK_JSONC_MISSING' -Message "Missing $fallbackJsonPath" -Action 'Run .\workflow\deploy.ps1 to generate opencode-fallback.jsonc.'
}

$configuredPlugins = @()
if ($opencodeCfg) {
    $configuredPlugins = @(Get-ConfiguredPluginPackages -OpencodeCfg $opencodeCfg)
    if ($configuredPlugins -contains 'opencode-runtime-fallback') {
        Add-Diagnostic -Severity 'error' -Code 'DUAL_ROUTER_CONFLICT' -Message 'opencode-runtime-fallback is still listed in opencode.json plugins.' -Action 'Remove opencode-runtime-fallback; factory-auto-router owns routing & failover.'
    }
}

$dcpMaxContext = $null
if ($opencodeCfg -and $opencodeCfg.plugins) {
    foreach ($pl in @($opencodeCfg.plugins)) {
        if ($pl -is [pscustomobject] -and $pl.package -eq 'opencode-dcp' -and $pl.options -and $pl.options.maxContextLimit) {
            $dcpMaxContext = [string]$pl.options.maxContextLimit
        }
    }
}

# Required runtime assets check
$reqAssets = @(
    'lib\cooldown-fallback.js',
    'lib\workspace-guard.js',
    'lib\executor-guard.js',
    'lib\telemetry.js',
    'lib\output-compressor.js',
    'lib\checkpoint.js',
    'lib\watchdog.js',
    'lib\skill-router.js',
    'plugins\factory-auto-router.js',
    'workflow\allowlist.json'
)
$missingAssets = @($reqAssets | Where-Object { -not (Test-Path (Join-Path $ConfigRoot $_)) })
if ($missingAssets.Count -gt 0) {
    Add-Diagnostic -Severity 'error' -Code 'RUNTIME_ASSETS_MISSING' -Message ("Missing asset(s): " + ($missingAssets -join ', ')) -Action 'Run .\workflow\deploy.ps1 from the repo root.'
}

# 2. Routing, primaries & billing gates (never log raw secret keys; boolean confirmations only)
$primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
$activePreset = if ($fallbackCfg -and $fallbackCfg.active_preset) { [string]$fallbackCfg.active_preset } else { 'unknown' }
$globalChainLen = if ($fallbackCfg -and $fallbackCfg.fallback_models) { @($fallbackCfg.fallback_models).Count } else { 0 }
$billingGates = [ordered]@{
    copilotConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED') -eq 'true')
    googleConfirmed  = ([Environment]::GetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED') -eq 'true')
    devTierConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -eq 'true')
}
if ($activePreset -eq 'free-plus-google' -and -not $billingGates.googleConfirmed) {
    Add-Diagnostic -Severity 'warn' -Code 'GOOGLE_GATE_ENV_UNSET' -Message "Preset 'free-plus-google' active while OPENCODE_GOOGLE_FREE_TIER_CONFIRMED is not 'true' in current shell." -Action 'Verify billing is disabled on the GCP project and set OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true before deploy/health-check.'
}

# 3. Cooldowns
$nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$activeCooldowns = [System.Collections.Generic.List[object]]::new()
$cdPath = Join-Path $ConfigRoot 'factory-auto-cooldown.state.json'
if (Test-Path $cdPath) {
    try {
        $cdRaw = [System.IO.File]::ReadAllText($cdPath, [System.Text.Encoding]::UTF8)
        $cdObj = $cdRaw | ConvertFrom-Json
        $mapNode = if ($cdObj.cooldowns) { $cdObj.cooldowns } else { $cdObj }
        if ($mapNode) {
            foreach ($prop in $mapNode.PSObject.Properties) {
                $exp = 0.0
                if ($prop.Value -is [pscustomobject] -and $null -ne $prop.Value.expiresAtMs) {
                    $exp = [double]$prop.Value.expiresAtMs
                } elseif ($null -ne $prop.Value -and ($prop.Value -is [int] -or $prop.Value -is [long] -or $prop.Value -is [double])) {
                    $exp = [double]$prop.Value
                }
                if ($exp -gt $nowMs) {
                    $remSec = [int][Math]::Ceiling(($exp - $nowMs) / 1000.0)
                    $reason = if ($prop.Value -is [pscustomobject] -and $prop.Value.reason) { [string]$prop.Value.reason } else { 'cooldown' }
                    $activeCooldowns.Add([pscustomobject]@{
                        target           = $prop.Name
                        remainingSeconds = $remSec
                        expiresAt        = (Convert-EpochToIso -EpochMs $exp)
                        reason           = $reason
                    })
                }
            }
        }
    } catch {
        Add-Diagnostic -Severity 'warn' -Code 'COOLDOWN_STATE_CORRUPT' -Message "Unable to parse $cdPath" -Action 'Inspect or remove corrupt cooldown state if fallback routes appear stuck.'
    }
}

# 4. Executor Lease
$leaseSummary = [ordered]@{
    active      = $false
    stale       = $false
    agent       = $null
    pid         = $null
    sessionID   = $null
    description = $null
    startedAt   = $null
}
$lockPath = Join-Path $ConfigRoot 'factory-executor-lock.state.json'
if (Test-Path $lockPath) {
    try {
        $lockObj = ([System.IO.File]::ReadAllText($lockPath, [System.Text.Encoding]::UTF8)) | ConvertFrom-Json
        if ($lockObj -and ($lockObj.leaseId -or $lockObj.sessionID -or $lockObj.pid)) {
            $lockPid = if ($null -ne $lockObj.pid) { [int]$lockObj.pid } else { 0 }
            $alive = $false
            if ($lockPid -gt 0) {
                $proc = Get-Process -Id $lockPid -ErrorAction SilentlyContinue
                $alive = ($null -ne $proc)
            }
            $leaseSummary.active = $alive
            $leaseSummary.stale = (-not $alive)
            $leaseSummary.agent = $lockObj.agent
            $leaseSummary.pid = if ($lockPid -gt 0) { $lockPid } else { $null }
            $leaseSummary.sessionID = $lockObj.sessionID
            $leaseSummary.description = $lockObj.description
            if ($lockObj.startedAt) {
                $leaseSummary.startedAt = Convert-EpochToIso -EpochMs ([double]$lockObj.startedAt)
            }
            if ($leaseSummary.stale) {
                Add-Diagnostic -Severity 'warn' -Code 'STALE_EXECUTOR_LEASE' -Message "Executor lock exists for dead PID $lockPid." -Action 'factory-auto-router will auto-reclaim on next executor launch.'
            }
        }
    } catch {
        Add-Diagnostic -Severity 'warn' -Code 'EXECUTOR_LOCK_CORRUPT' -Message "Unable to parse $lockPath" -Action 'Check factory-executor-lock.state.json.'
    }
}

# 5. Active workflows & Checkpoint 2.0 progress under ProjectDir/.opencode/work/*
$checkpoints = [System.Collections.Generic.List[object]]::new()
$workRoot = Join-Path $ProjectDir '.opencode\work'
$cpScript = Join-Path $ConfigRoot 'lib\checkpoint.js'
if (Test-Path $workRoot) {
    $slugDirs = @(Get-ChildItem -Path $workRoot -Directory -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
    foreach ($sd in $slugDirs) {
        if ($nodeCmd -and (Test-Path $cpScript)) {
            try {
                $cpRaw = (& $nodeCmd.Source $cpScript 'inspect' $sd.FullName '--project' $ProjectDir '--json' 2>&1 | Out-String)
                if ($LASTEXITCODE -eq 0 -and $cpRaw.Trim()) {
                    $cpInfo = $cpRaw | ConvertFrom-Json
                    $checkpoints.Add($cpInfo)
                    continue
                }
            } catch {}
        }
        $hasState = Test-Path (Join-Path $sd.FullName 'STATE.md')
        $checkpoints.Add([pscustomobject]@{
            slug         = $sd.Name
            source       = if ($hasState) { 'state_md_only' } else { 'dir_only' }
            currentStage = 'unknown'
        })
    }
}

# 6. Structured Telemetry JSONL summary (fallback to factory-auto-router.log tail)
$telemetryPath = Join-Path $ConfigRoot 'telemetry\events.jsonl'
$legacyLogPath = Join-Path $ConfigRoot 'factory-auto-router.log'
$parsedEvents = [System.Collections.Generic.List[object]]::new()
$eventLimit = [Math]::Max(1, $RecentEvents)

$sourceFile = if (Test-Path $telemetryPath) { $telemetryPath } elseif (Test-Path $legacyLogPath) { $legacyLogPath } else { $null }
if ($sourceFile) {
    try {
        $tailLines = @(Get-Content -Path $sourceFile -Tail ([Math]::Max($eventLimit, 50)) -ErrorAction SilentlyContinue)
        foreach ($ln in $tailLines) {
            if ([string]::IsNullOrWhiteSpace($ln)) { continue }
            try {
                $parsedEvents.Add(($ln | ConvertFrom-Json))
            } catch {}
        }
    } catch {}
}

$byCategory = @{}
$recentIssues = [System.Collections.Generic.List[object]]::new()
$recentRoutes = [System.Collections.Generic.List[object]]::new()
$watchdogAlerts = [System.Collections.Generic.List[object]]::new()
$fallbackEvents = 0
$guardBlocks = 0
foreach ($ev in $parsedEvents) {
    $cat = if ($ev.category) { [string]$ev.category } else { 'legacy' }
    if (-not $byCategory.ContainsKey($cat)) { $byCategory[$cat] = 0 }
    $byCategory[$cat] = [int]$byCategory[$cat] + 1
    $evName = [string]$ev.event
    $evLvl = if ($ev.level) { [string]$ev.level } else { 'info' }
    if ($cat -eq 'fallback' -or $evName -like 'fallback*' -or $evName -like 'subagent_fallback*') { $fallbackEvents++ }
    if ($evName -like '*containment_blocked*' -or $evName -like 'executor_concurrency*') { $guardBlocks++ }
    if ($evName -in @('auto_route', 'auto_route_inherited', 'cooldown_preempt') -or $cat -eq 'routing') {
        $recentRoutes.Add($ev)
    }
    if ($evName -eq 'watchdog_stall_detected') {
        $watchdogAlerts.Add($ev)
    }
    if ($evLvl -eq 'error' -or $evLvl -eq 'warn' -or $evName -like '*error*' -or $evName -like '*failed*' -or $evName -like '*blocked*') {
        $recentIssues.Add($ev)
    }
}
$recentList = @($parsedEvents | Select-Object -Last $eventLimit)
$recentErrorsList = @($recentIssues | Select-Object -Last 5)
$recentRoutesList = @($recentRoutes | Select-Object -Last 5)
$watchdogAlertsList = @($watchdogAlerts | Select-Object -Last 5)

# 6b. Output compression savings (v2.5; estimate = chars/4, read from a wider telemetry tail)
$compression = [ordered]@{ events = 0; charsBefore = 0; charsAfter = 0; tokens_saved_estimate = 0; compression_ratio = 0.0 }
if (Test-Path $telemetryPath) {
    try {
        foreach ($ln in @(Get-Content -Path $telemetryPath -Tail 2000 -ErrorAction SilentlyContinue | Where-Object { $_ -like '*tool_output_compressed*' })) {
            try {
                $cev = $ln | ConvertFrom-Json
                if ($cev.event -eq 'tool_output_compressed' -and $cev.data) {
                    $compression.events++
                    $compression.charsBefore += [int64]$cev.data.charsBefore
                    $compression.charsAfter += [int64]$cev.data.charsAfter
                    $compression.tokens_saved_estimate += [int64]$cev.data.tokens_saved_estimate
                }
            } catch {}
        }
    } catch {}
}
if ($compression.charsBefore -gt 0) {
    $compression.compression_ratio = [Math]::Round(($compression.charsBefore - $compression.charsAfter) / $compression.charsBefore, 4)
}

# 6c. Approximate daily quota usage vs documented provider limits (v2.5 final remediation)
# Streams ALL rotated telemetry files (events.5..1.jsonl -> events.jsonl) with invariant UTC normalization
# so PS 5.1 & PS 7 match lib/telemetry.js identically (no 5,000-line tail undercounting or DateTime locale bugs).
function ConvertTo-UtcDayString {
    param($Value)
    if ($null -eq $Value) { return $null }
    try {
        if ($Value -is [DateTimeOffset]) {
            return $Value.ToUniversalTime().ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
        }
        if ($Value -is [DateTime]) {
            return $Value.ToUniversalTime().ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
        }
        if ($Value -is [double] -or $Value -is [int64] -or $Value -is [int]) {
            return ([DateTimeOffset]::FromUnixTimeMilliseconds([int64]$Value)).UtcDateTime.ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
        }
        $s = ([string]$Value).Trim()
        if ([string]::IsNullOrWhiteSpace($s)) { return $null }
        if ($s -match '^\d{4}-\d{2}-\d{2}$') { return $s }
        $dto = [DateTimeOffset]::MinValue
        if ([DateTimeOffset]::TryParse($s, [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::AdjustToUniversal -bor [System.Globalization.DateTimeStyles]::AssumeUniversal, [ref]$dto)) {
            return $dto.ToUniversalTime().ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
        }
    } catch {}
    return $null
}

$todayUtc = [DateTimeOffset]::UtcNow.ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
$docLimits = @{
    openrouter = @{ rpd = 50 }
    vaaya      = @{ tpd = 200000; rpm = 30 }
    inferall   = @{ rpd = 50 }
    groq       = @{ rpd = 1000; tpd = 200000; rpm = 30 }
    ovhcloud   = @{ rpm = 2 }
}
$alPathForQuota = Join-Path $ConfigRoot 'workflow\allowlist.json'
if (Test-Path $alPathForQuota) {
    try {
        $alQ = Read-JsonFile -Path $alPathForQuota
        if ($alQ -and $alQ.PSObject.Properties['provider_policies'] -and $alQ.provider_policies) {
            foreach ($pp in $alQ.provider_policies.PSObject.Properties) {
                if ($pp.Value -and $pp.Value.PSObject.Properties['limits'] -and $pp.Value.limits) {
                    $lo = $pp.Value.limits
                    $entry = @{}
                    if ($lo.PSObject.Properties['tokens_per_day'] -and $lo.tokens_per_day) { $entry.tpd = [int64]$lo.tokens_per_day }
                    elseif ($lo.PSObject.Properties['tpd'] -and $lo.tpd) { $entry.tpd = [int64]$lo.tpd }
                    if ($lo.PSObject.Properties['requests_per_day'] -and $lo.requests_per_day) { $entry.rpd = [int64]$lo.requests_per_day }
                    elseif ($lo.PSObject.Properties['rpd'] -and $lo.rpd) { $entry.rpd = [int64]$lo.rpd }
                    if ($lo.PSObject.Properties['rpm'] -and $lo.rpm) { $entry.rpm = [int64]$lo.rpm }
                    elseif ($lo.PSObject.Properties['rpm_per_model'] -and $lo.rpm_per_model) { $entry.rpm = [int64]$lo.rpm_per_model }
                    if ($lo.PSObject.Properties['monthly_request_cap'] -and $lo.monthly_request_cap) { $entry.monthlyRequestCap = [int64]$lo.monthly_request_cap }
                    elseif ($lo.PSObject.Properties['monthlyRequestCap'] -and $lo.monthlyRequestCap) { $entry.monthlyRequestCap = [int64]$lo.monthlyRequestCap }
                    if ($lo.PSObject.Properties['neurons_per_day'] -and $lo.neurons_per_day) { $entry.neuronsPerDay = [int64]$lo.neurons_per_day }
                    elseif ($lo.PSObject.Properties['neuronsPerDay'] -and $lo.neuronsPerDay) { $entry.neuronsPerDay = [int64]$lo.neuronsPerDay }
                    if ($entry.Count -gt 0) { $docLimits[$pp.Name.ToLowerInvariant()] = $entry }
                }
            }
        }
    } catch {}
}

$dailyByProv = @{}
$dailyReqs = 0
$dailySteps = 0
$dailyEstTok = [int64]0
$dailySavedTok = [int64]0
$coverageComplete = $true
$allTelEvents = [System.Collections.Generic.List[object]]::new()
$telDir = Split-Path -Parent $telemetryPath
$telFiles = [System.Collections.Generic.List[object]]::new()
for ($rot = 5; $rot -ge 1; $rot--) {
    $rotPath = Join-Path $telDir "events.$rot.jsonl"
    if (Test-Path $rotPath) { $telFiles.Add([pscustomobject]@{ Path = $rotPath; IsOldest = ($rot -eq 5) }) }
}
if (Test-Path $telemetryPath) { $telFiles.Add([pscustomobject]@{ Path = $telemetryPath; IsOldest = $false }) }

foreach ($tf in $telFiles) {
    $earliestDay = $null
    try {
        foreach ($ln in [System.IO.File]::ReadLines($tf.Path, [System.Text.Encoding]::UTF8)) {
            if ([string]::IsNullOrWhiteSpace($ln)) { continue }
            try {
                $qev = $ln | ConvertFrom-Json
                if ($null -eq $qev) { continue }
                $allTelEvents.Add($qev)
                if ($null -eq $qev.ts) { continue }
                $evDay = ConvertTo-UtcDayString -Value $qev.ts
                if (-not $evDay) { continue }
                if ($null -eq $earliestDay -or $evDay -lt $earliestDay) { $earliestDay = $evDay }
                if ($evDay -ne $todayUtc) { continue }
                $qd = $qev.data
                $qName = [string]$qev.event
                $qProv = $null
                if ($qd -and $qd.PSObject.Properties['provider'] -and $qd.provider) {
                    $qProv = ([string]$qd.provider).Trim().ToLowerInvariant()
                } else {
                    foreach ($fld in @('target', 'model', 'newModel')) {
                        if ($qd -and $qd.PSObject.Properties[$fld] -and $qd.$fld -and ([string]$qd.$fld).Contains('/')) {
                            $qProv = ([string]$qd.$fld).Split('/')[0].Trim().ToLowerInvariant()
                            if ($qProv) { break }
                        }
                    }
                }
                if ($qName -eq 'tool_output_compressed' -and $qd) {
                    $sv = [int64]0
                    if ($qd.PSObject.Properties['tokens_saved_estimate'] -and $qd.tokens_saved_estimate) { $sv = [int64]$qd.tokens_saved_estimate }
                    $dailySavedTok += $sv
                    if ($qProv) {
                        if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; steps = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                        $dailyByProv[$qProv].tokensSavedEstimate += $sv
                    }
                    continue
                }
                if ($qd) {
                    $tTotal = if ($qd.PSObject.Properties['totalTokens'] -and $qd.totalTokens) { [int64]$qd.totalTokens } else { [int64]0 }
                    $tIn = if ($qd.PSObject.Properties['inputTokens'] -and $qd.inputTokens) { [int64]$qd.inputTokens } else { [int64]0 }
                    $tOut = if ($qd.PSObject.Properties['outputTokens'] -and $qd.outputTokens) { [int64]$qd.outputTokens } else { [int64]0 }
                    $tEst = if ($qd.PSObject.Properties['tokens_used_estimate'] -and $qd.tokens_used_estimate) { [int64]$qd.tokens_used_estimate } else { [int64]0 }
                    $qt = if ($tTotal -gt 0) { $tTotal } elseif (($tIn + $tOut) -gt 0) { $tIn + $tOut } else { $tEst }
                    if ($qt -gt 0) {
                        $dailyEstTok += $qt
                        if ($qProv) {
                            if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; steps = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                            $dailyByProv[$qProv].estimatedTokens += $qt
                        }
                    }
                }
                if ($qName -in @('auto_route', 'auto_route_inherited', 'fallback_dispatched', 'cooldown_preempt')) {
                    $dailyReqs++
                    if ($qProv) {
                        if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; steps = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                        $dailyByProv[$qProv].requests++
                    }
                } elseif ($qName -eq 'session_step_completed') {
                    $dailySteps++
                    if ($qProv) {
                        if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; steps = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                        $dailyByProv[$qProv].steps++
                    }
                }
            } catch {
                $coverageComplete = $false
            }
        }
    } catch {
        $coverageComplete = $false
    }
    if ($tf.IsOldest -and $earliestDay -eq $todayUtc) {
        $coverageComplete = $false
    }
}
foreach ($pk in @($dailyByProv.Keys)) {
    if ($docLimits.ContainsKey($pk)) {
        $lm = $docLimits[$pk]
        $dailyByProv[$pk]['limits'] = $lm
        if ($lm.ContainsKey('rpd') -and $lm.rpd -gt 0) {
            $dailyByProv[$pk]['pctOfDailyRequests'] = [Math]::Round(($dailyByProv[$pk].requests / $lm.rpd) * 100, 1)
        }
        if ($lm.ContainsKey('tpd') -and $lm.tpd -gt 0) {
            $dailyByProv[$pk]['pctOfDailyTokens'] = [Math]::Round(($dailyByProv[$pk].estimatedTokens / $lm.tpd) * 100, 1)
        }
    }
}
$dailyQuota = [ordered]@{
    dayUtc           = $todayUtc
    approximate      = $true
    coverageComplete = $coverageComplete
    disclaimer       = 'Approximate client-side telemetry estimate; verify authoritative quota on provider consoles.'
    totals           = [ordered]@{
        requests            = $dailyReqs
        steps               = $dailySteps
        estimatedTokens     = $dailyEstTok
        tokensSavedEstimate = $dailySavedTok
    }
    byProvider       = $dailyByProv
}

# 6d. Current Session Token Breakdown (Parent + Child Subagents) & Paid-Equivalent USD Estimate (v2.8)
function Get-PaidEquivalentUsd {
    param([hashtable]$TokTotals)
    if ($null -eq $TokTotals) { return $null }
    $rIn = 3.0; $rOut = 15.0; $rReas = 15.0; $rCr = 0.3; $rCw = 3.75
    $inT = [double]$TokTotals.inputTokens
    $outT = [double]$TokTotals.outputTokens
    $reasT = [double]$TokTotals.reasoningTokens
    $crT = [double]$TokTotals.cacheReadTokens
    $cwT = [double]$TokTotals.cacheWriteTokens
    $totT = [double]$TokTotals.totalTokens
    $compSum = $inT + $outT + $reasT + $crT + $cwT
    if ($compSum -le 0 -and $totT -le 0) { return $null }
    if ($compSum -gt 0) {
        $usd = ($inT * $rIn + $outT * $rOut + $reasT * $rReas + $crT * $rCr + $cwT * $rCw) / 1000000.0
        $basis = 'exact_token_components'
    } else {
        $usd = ($totT * 0.75 * $rIn + $totT * 0.25 * $rOut) / 1000000.0
        $basis = 'blended_total_fallback'
    }
    return [ordered]@{
        estimatedUsd    = [Math]::Round($usd, 4, [System.MidpointRounding]::AwayFromZero)
        actualDbCostUsd = 0
        isEstimate      = $true
        referenceTier   = 'frontier_sonnet_reference'
        basis           = $basis
        rates           = [ordered]@{
            inputPer1M      = $rIn
            outputPer1M     = $rOut
            reasoningPer1M  = $rReas
            cacheReadPer1M  = $rCr
            cacheWritePer1M = $rCw
        }
    }
}

$routeOrStepNames = @('session_step_completed', 'auto_route', 'auto_route_inherited', 'fallback_dispatched', 'cooldown_preempt')
$parentMap = @{}
$childrenMap = @{}
foreach ($ev in $allTelEvents) {
    if (-not $ev.PSObject.Properties['correlation'] -or -not $ev.correlation) { continue }
    $cSid = if ($ev.correlation.PSObject.Properties['sessionID'] -and $ev.correlation.sessionID) { ([string]$ev.correlation.sessionID).Trim() } else { '' }
    $cPid = if ($ev.correlation.PSObject.Properties['parentSessionID'] -and $ev.correlation.parentSessionID) { ([string]$ev.correlation.parentSessionID).Trim() } else { '' }
    if ($cSid -and $cPid -and $cSid -ne $cPid) {
        if (-not $parentMap.ContainsKey($cSid)) { $parentMap[$cSid] = $cPid }
        if (-not $childrenMap.ContainsKey($cPid)) { $childrenMap[$cPid] = [System.Collections.Generic.HashSet[string]]::new() }
        [void]$childrenMap[$cPid].Add($cSid)
    }
}

function Resolve-RootSessionId {
    param([string]$StartId)
    $cur = if ($StartId) { $StartId.Trim() } else { '' }
    if (-not $cur) { return $null }
    $seen = [System.Collections.Generic.HashSet[string]]::new()
    [void]$seen.Add($cur)
    while ($parentMap.ContainsKey($cur)) {
        $nxt = $parentMap[$cur]
        if (-not $nxt -or $seen.Contains($nxt)) { break }
        [void]$seen.Add($nxt)
        $cur = $nxt
    }
    return $cur
}

$rootSid = $null
if (-not [string]::IsNullOrWhiteSpace($SessionId)) {
    $rootSid = Resolve-RootSessionId -StartId $SessionId
} else {
    for ($idx = $allTelEvents.Count - 1; $idx -ge 0; $idx--) {
        $ev = $allTelEvents[$idx]
        if ([string]$ev.event -notin $routeOrStepNames) { continue }
        if ($ev.PSObject.Properties['correlation'] -and $ev.correlation -and $ev.correlation.PSObject.Properties['sessionID'] -and $ev.correlation.sessionID) {
            $rootSid = Resolve-RootSessionId -StartId ([string]$ev.correlation.sessionID)
            break
        }
    }
}

$sessIncluded = [System.Collections.Generic.HashSet[string]]::new()
$sessIncludedList = [System.Collections.Generic.List[string]]::new()
$sessByRole = [ordered]@{}
$sessTotals = @{
    steps            = 0
    inputTokens      = [int64]0
    outputTokens     = [int64]0
    reasoningTokens  = [int64]0
    cacheReadTokens  = [int64]0
    cacheWriteTokens = [int64]0
    totalTokens      = [int64]0
}
$sessActiveModel = $null
$sessActiveProv = $null
$sessUsdRaw = [double]0.0
$sessSawExact = $false
$sessSawBlended = $false
$sessRoleUsdRaw = @{}

if ($rootSid) {
    $q = [System.Collections.Generic.Queue[string]]::new()
    [void]$sessIncluded.Add($rootSid)
    $sessIncludedList.Add($rootSid)
    $q.Enqueue($rootSid)
    while ($q.Count -gt 0) {
        $cur = $q.Dequeue()
        if (-not $childrenMap.ContainsKey($cur)) { continue }
        foreach ($kid in $childrenMap[$cur]) {
            if ($sessIncluded.Add($kid)) {
                $sessIncludedList.Add($kid)
                $q.Enqueue($kid)
            }
        }
    }

    foreach ($ev in $allTelEvents) {
        if (-not $ev.PSObject.Properties['correlation'] -or -not $ev.correlation -or -not $ev.correlation.PSObject.Properties['sessionID']) { continue }
        $eSid = ([string]$ev.correlation.sessionID).Trim()
        if (-not $sessIncluded.Contains($eSid)) { continue }
        $eName = [string]$ev.event
        $ed = if ($ev.PSObject.Properties['data'] -and $ev.data) { $ev.data } else { $null }

        if ($eName -in $routeOrStepNames -and $ed) {
            $mCand = $null
            foreach ($mf in @('model', 'target', 'newModel')) {
                if ($ed.PSObject.Properties[$mf] -and $ed.$mf) {
                    $mCand = ([string]$ed.$mf).Trim()
                    if ($mCand) { break }
                }
            }
            if ($mCand) {
                $hi = $mCand.IndexOf('#')
                $sessActiveModel = if ($hi -ge 0) { $mCand.Substring(0, $hi).Trim() } else { $mCand }
            }
            if ($ed.PSObject.Properties['provider'] -and $ed.provider) {
                $sessActiveProv = ([string]$ed.provider).Trim().ToLowerInvariant()
            } elseif ($sessActiveModel -and $sessActiveModel.Contains('/')) {
                $sessActiveProv = $sessActiveModel.Split('/')[0].Trim().ToLowerInvariant()
            }
        }

        if ($eName -ne 'session_step_completed' -or -not $ed) { continue }
        $rawRole = ''
        if ($ed.PSObject.Properties['agent'] -and $ed.agent) { $rawRole = ([string]$ed.agent).Trim().ToLowerInvariant() }
        elseif ($ed.PSObject.Properties['role'] -and $ed.role) { $rawRole = ([string]$ed.role).Trim().ToLowerInvariant() }
        $roleKey = if ($rawRole -in @('maestro', 'plan')) { 'maestro' }
            elseif ($rawRole -in @('executor', 'build')) { 'executor' }
            elseif ($rawRole -eq 'auditor') { 'auditor' }
            else { 'other' }
        if (-not $sessByRole.Contains($roleKey)) {
            $sessByRole[$roleKey] = @{
                steps             = 0
                inputTokens       = [int64]0
                outputTokens      = [int64]0
                reasoningTokens   = [int64]0
                cacheReadTokens   = [int64]0
                cacheWriteTokens  = [int64]0
                totalTokens       = [int64]0
                paidEquivalentUsd = $null
            }
        }
        $iT = if ($ed.PSObject.Properties['inputTokens'] -and $ed.inputTokens -gt 0) { [int64]$ed.inputTokens } else { [int64]0 }
        $oT = if ($ed.PSObject.Properties['outputTokens'] -and $ed.outputTokens -gt 0) { [int64]$ed.outputTokens } else { [int64]0 }
        $rT = if ($ed.PSObject.Properties['reasoningTokens'] -and $ed.reasoningTokens -gt 0) { [int64]$ed.reasoningTokens } else { [int64]0 }
        $crT = if ($ed.PSObject.Properties['cacheReadTokens'] -and $ed.cacheReadTokens -gt 0) { [int64]$ed.cacheReadTokens } else { [int64]0 }
        $cwT = if ($ed.PSObject.Properties['cacheWriteTokens'] -and $ed.cacheWriteTokens -gt 0) { [int64]$ed.cacheWriteTokens } else { [int64]0 }
        $rawTotT = if ($ed.PSObject.Properties['totalTokens'] -and $ed.totalTokens -gt 0) { [int64]$ed.totalTokens } else { [int64]0 }
        $compSumT = $iT + $oT + $rT + $crT + $cwT
        $totT = if ($rawTotT -gt 0) { $rawTotT } else { $compSumT }

        $sessByRole[$roleKey].steps++
        $sessByRole[$roleKey].inputTokens += $iT
        $sessByRole[$roleKey].outputTokens += $oT
        $sessByRole[$roleKey].reasoningTokens += $rT
        $sessByRole[$roleKey].cacheReadTokens += $crT
        $sessByRole[$roleKey].cacheWriteTokens += $cwT
        $sessByRole[$roleKey].totalTokens += $totT

        $sessTotals.steps++
        $sessTotals.inputTokens += $iT
        $sessTotals.outputTokens += $oT
        $sessTotals.reasoningTokens += $rT
        $sessTotals.cacheReadTokens += $crT
        $sessTotals.cacheWriteTokens += $cwT
        $sessTotals.totalTokens += $totT

        if (-not $sessRoleUsdRaw.ContainsKey($roleKey)) { $sessRoleUsdRaw[$roleKey] = [double]0.0 }
        if ($compSumT -gt 0) {
            $evUsd = ([double]$iT * 3.0 + [double]$oT * 15.0 + [double]$rT * 15.0 + [double]$crT * 0.3 + [double]$cwT * 3.75) / 1000000.0
            $sessRoleUsdRaw[$roleKey] += $evUsd
            $sessUsdRaw += $evUsd
            $sessSawExact = $true
        } elseif ($totT -gt 0) {
            $evUsd = ([double]$totT * 0.75 * 3.0 + [double]$totT * 0.25 * 15.0) / 1000000.0
            $sessRoleUsdRaw[$roleKey] += $evUsd
            $sessUsdRaw += $evUsd
            $sessSawBlended = $true
        }
    }

    foreach ($rk in @($sessByRole.Keys)) {
        $sessByRole[$rk].paidEquivalentUsd = if ($sessByRole[$rk].totalTokens -gt 0) { [Math]::Round([double]$sessRoleUsdRaw[$rk], 4, [System.MidpointRounding]::AwayFromZero) } else { $null }
    }
}

$sessPaidEquiv = if ($sessTotals.totalTokens -gt 0) {
    $sessBasis = if ($sessSawExact -and $sessSawBlended) { 'mixed_event_components_and_blended' }
        elseif ($sessSawBlended) { 'blended_total_fallback' }
        else { 'exact_token_components' }
    [ordered]@{
        estimatedUsd    = [Math]::Round($sessUsdRaw, 4, [System.MidpointRounding]::AwayFromZero)
        actualDbCostUsd = 0
        isEstimate      = $true
        referenceTier   = 'frontier_sonnet_reference'
        basis           = $sessBasis
        rates           = [ordered]@{
            inputPer1M      = 3.0
            outputPer1M     = 15.0
            reasoningPer1M  = 15.0
            cacheReadPer1M  = 0.3
            cacheWritePer1M = 3.75
        }
    }
} else {
    $null
}
$sessionUsage = [ordered]@{
    sessionID          = $rootSid
    includedSessionIDs = @($sessIncludedList)
    childSessionCount  = [Math]::Max(0, $sessIncludedList.Count - 1)
    hasTokenData       = ($sessTotals.totalTokens -gt 0)
    activeModel        = $sessActiveModel
    activeProvider     = $sessActiveProv
    byRole             = $sessByRole
    totals             = [ordered]@{
        steps            = $sessTotals.steps
        inputTokens      = $sessTotals.inputTokens
        outputTokens     = $sessTotals.outputTokens
        reasoningTokens  = $sessTotals.reasoningTokens
        cacheReadTokens  = $sessTotals.cacheReadTokens
        cacheWriteTokens = $sessTotals.cacheWriteTokens
        totalTokens      = $sessTotals.totalTokens
    }
    paidEquivalent     = $sessPaidEquiv
    actualDbCostUsd    = 0
    disclaimer         = 'Paid-equivalent USD is a reference-rate estimate (saved); actual local DB cost is $0.00.'
}

# 6e. Active Model & Provider Remaining Quota (v2.8)
$aqModelRaw = if (-not [string]::IsNullOrWhiteSpace($Model)) {
    $Model.Trim()
} elseif ($sessActiveModel) {
    $sessActiveModel
} elseif ($primaries['executor']) {
    [string]$primaries['executor']
} elseif ($opencodeCfg -and $opencodeCfg.model) {
    [string]$opencodeCfg.model
} else {
    $null
}
$aqModel = $null
if ($aqModelRaw) {
    $ahi = $aqModelRaw.IndexOf('#')
    $aqModel = if ($ahi -ge 0) { $aqModelRaw.Substring(0, $ahi).Trim() } else { $aqModelRaw }
}
$aqProv = if ($aqModel -and $aqModel.Contains('/')) {
    $aqModel.Split('/')[0].Trim().ToLowerInvariant()
} elseif ($sessActiveProv) {
    $sessActiveProv
} else {
    $null
}
$aqLimits = if ($aqProv -and $docLimits.ContainsKey($aqProv)) { $docLimits[$aqProv] } else { $null }
$aqUsedReqs = [int64]0
$aqUsedSteps = [int64]0
$aqUsedTok = [int64]0
if ($aqProv -and $dailyByProv.ContainsKey($aqProv)) {
    $aqUsedReqs = [int64]$dailyByProv[$aqProv].requests
    $aqUsedSteps = [int64]$dailyByProv[$aqProv].steps
    $aqUsedTok = [int64]$dailyByProv[$aqProv].estimatedTokens
}
$aqEffectiveReqs = [Math]::Max($aqUsedReqs, $aqUsedSteps)
$aqRpd = if ($aqLimits -and $aqLimits.ContainsKey('rpd') -and $aqLimits.rpd -gt 0) { [int64]$aqLimits.rpd } else { $null }
$aqTpd = if ($aqLimits -and $aqLimits.ContainsKey('tpd') -and $aqLimits.tpd -gt 0) { [int64]$aqLimits.tpd } else { $null }
$aqRemReqs = if ($null -ne $aqRpd) { [Math]::Max([int64]0, $aqRpd - $aqEffectiveReqs) } else { $null }
$aqPctRemReqs = if ($null -ne $aqRpd) { [Math]::Round(($aqRemReqs / $aqRpd) * 100, 1, [System.MidpointRounding]::AwayFromZero) } else { $null }
$aqRemTok = if ($null -ne $aqTpd) { [Math]::Max([int64]0, $aqTpd - $aqUsedTok) } else { $null }
$aqPctRemTok = if ($null -ne $aqTpd) { [Math]::Round(($aqRemTok / $aqTpd) * 100, 1, [System.MidpointRounding]::AwayFromZero) } else { $null }

$aqInCd = $false
$aqCdRemSec = 0
$aqCdTarget = $null
foreach ($cd in $activeCooldowns) {
    if (($aqModelRaw -and $cd.target -eq $aqModelRaw) -or ($aqModel -and $cd.target -eq $aqModel) -or ($aqProv -and $cd.target -eq "provider:$aqProv")) {
        if ($cd.remainingSeconds -gt $aqCdRemSec) {
            $aqInCd = $true
            $aqCdRemSec = [int]$cd.remainingSeconds
            $aqCdTarget = [string]$cd.target
        }
    }
}
$aqNote = if ($null -ne $aqRpd -or $null -ne $aqTpd) {
    'Client-side UTC daily estimate vs documented provider limits; verify authoritative quota on provider console.'
} elseif ($aqLimits -and $aqLimits.ContainsKey('monthlyRequestCap') -and $aqLimits.monthlyRequestCap -gt 0) {
    "Documented monthly cap (~$($aqLimits.monthlyRequestCap) req/mo); no daily cap documented. Client-side count today: $aqUsedReqs req / $aqUsedTok tok."
} elseif ($aqLimits -and $aqLimits.ContainsKey('rpm') -and $aqLimits.rpm -gt 0) {
    "Rate-limited ($($aqLimits.rpm) RPM); no daily cap documented. Client-side count today: $aqUsedReqs req / $aqUsedTok tok."
} else {
    $pvLbl = if ($aqProv) { $aqProv } else { 'unknown' }
    "No documented daily cap for provider '$pvLbl'; client-side count today: $aqUsedReqs req / $aqUsedTok tok (verify provider console)."
}
$activeQuota = [ordered]@{
    activeModel              = $aqModel
    activeProvider           = $aqProv
    usedRequestsToday        = $aqUsedReqs
    usedStepsToday           = $aqUsedSteps
    usedTokensToday          = $aqUsedTok
    limits                   = $aqLimits
    remainingRequests        = $aqRemReqs
    pctRequestsRemaining     = $aqPctRemReqs
    remainingTokens          = $aqRemTok
    pctTokensRemaining       = $aqPctRemTok
    inCooldown               = $aqInCd
    cooldownRemainingSeconds = $aqCdRemSec
    cooldownTarget           = $aqCdTarget
    approximate              = $true
    statusNote               = $aqNote
}

$privacyGlobalEnv = ([Environment]::GetEnvironmentVariable('OPENCODE_PRIVACY_MODE') -eq 'true')
$privacySummary = [ordered]@{
    available             = $true
    corrupt               = $false
    globalEnv             = $privacyGlobalEnv
    mode                  = $(if ($privacyGlobalEnv) { 'PRIVATE' } else { 'NORMAL' })
    sessionID             = $rootSid
    sessionPrivate        = $false
    activePrivateSessions = 0
}
$privPath = Join-Path $ConfigRoot 'factory-privacy.state.json'
if (Test-Path $privPath) {
    try {
        $privRaw = [System.IO.File]::ReadAllText($privPath, [System.Text.Encoding]::UTF8)
        $privObj = $privRaw | ConvertFrom-Json
        if ($null -eq $privObj -or $privObj -is [array] -or ($privObj -isnot [pscustomobject])) {
            throw 'Invalid privacy state root object.'
        }
        $sessNode = if ($privObj.PSObject.Properties['sessions']) { $privObj.sessions } else { $privObj }
        if ($null -eq $sessNode -or $sessNode -is [array] -or ($sessNode -isnot [pscustomobject])) {
            throw 'Invalid privacy state sessions object.'
        }
        $activePrivIds = [System.Collections.Generic.HashSet[string]]::new()
        foreach ($prop in $sessNode.PSObject.Properties) {
            if ([string]::IsNullOrWhiteSpace($prop.Name)) { continue }
            $pExp = 0.0
            if ([double]::TryParse([string]$prop.Value, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$pExp)) {
                if ($pExp -gt $nowMs) { [void]$activePrivIds.Add($prop.Name.Trim()) }
            }
        }
        $privacySummary.activePrivateSessions = $activePrivIds.Count
        $queriedPrivSid = if (-not [string]::IsNullOrWhiteSpace($SessionId)) { $SessionId.Trim() } elseif ($rootSid) { $rootSid } else { $null }
        $privacySummary.sessionID = $queriedPrivSid
        $privacySummary.sessionPrivate = ($null -ne $queriedPrivSid -and $activePrivIds.Contains($queriedPrivSid))
        $privacySummary.mode = if ($privacyGlobalEnv -or $privacySummary.sessionPrivate) { 'PRIVATE' } else { 'NORMAL' }
    } catch {
        $privacySummary.available = $false
        $privacySummary.corrupt = $true
        $privacySummary.mode = 'FAIL_CLOSED'
        $privacySummary.sessionPrivate = $null
        $privacySummary.activePrivateSessions = $null
        Add-Diagnostic -Severity 'warn' -Code 'PRIVACY_STATE_CORRUPT' -Message "Unable to parse $privPath (routing fails closed until fixed)." -Action 'Inspect or remove corrupt factory-privacy.state.json.'
    }
}

$overallStatus = 'HEALTHY'
if (@($diagnostics | Where-Object { $_.severity -eq 'error' }).Count -gt 0) {
    $overallStatus = 'ERROR'
} elseif (@($diagnostics | Where-Object { $_.severity -eq 'warn' }).Count -gt 0 -or $activeCooldowns.Count -gt 0) {
    $overallStatus = 'DEGRADED'
}

$report = [ordered]@{
    schemaVersion = 1
    generatedAt   = ([DateTimeOffset]::UtcNow.ToString('o'))
    status        = $overallStatus
    runtime       = [ordered]@{
        configRoot      = $ConfigRoot
        projectDir      = $ProjectDir
        powershell      = "$($PSVersionTable.PSEdition) $($PSVersionTable.PSVersion)"
        powershellExe   = $psExe
        opencodeCli     = $cliPath
        opencodeVersion = $cliVersion
        nodeVersion     = $nodeVersion
        defaultModel    = if ($opencodeCfg) { [string]$opencodeCfg.model } else { $null }
        smallModel      = if ($opencodeCfg) { [string]$opencodeCfg.small_model } else { $null }
        npmPlugins      = $configuredPlugins
        dcpContextLimit = $dcpMaxContext
    }
    routing       = [ordered]@{
        activePreset      = $activePreset
        globalChainLength = $globalChainLen
        primaries         = [ordered]@{
            maestro  = $primaries['maestro']
            executor = $primaries['executor']
            auditor  = $primaries['auditor']
        }
        billingGates      = $billingGates
        billingDisclaimer = 'Local DB cost ($0.0000) does not prove zero external billing; free-tier vs billed status must be enforced on provider consoles.'
    }
    privacy       = $privacySummary
    cooldowns     = @($activeCooldowns)
    executorLease = $leaseSummary
    checkpoints   = @($checkpoints)
    telemetry     = [ordered]@{
        sourcePath     = $sourceFile
        sampledEvents  = $parsedEvents.Count
        byCategory     = $byCategory
        fallbackCount  = $fallbackEvents
        guardBlocks    = $guardBlocks
        recentEvents   = $recentList
        recentIssues   = $recentErrorsList
        recentRoutes   = $recentRoutesList
        watchdogAlerts = $watchdogAlertsList
        compression    = $compression
        dailyQuota     = $dailyQuota
        sessionUsage   = $sessionUsage
        activeQuota    = $activeQuota
    }
    diagnostics   = @($diagnostics)
}

if ($Json) {
    $report | ConvertTo-Json -Depth 8
} else {
    Write-Host "=== OPENCODE FREE FACTORY STATUS ($overallStatus) ===" -ForegroundColor Cyan
    Write-Host ("ConfigRoot : {0}" -f $report.runtime.configRoot)
    Write-Host ("ProjectDir : {0}" -f $report.runtime.projectDir)
    try {
        $pkgUpd = $null
        $pkgPathUpd = Join-Path $ConfigRoot 'package.json'
        if (Test-Path $pkgPathUpd) { $pkgUpd = Get-Content -Path $pkgPathUpd -Raw -Encoding UTF8 | ConvertFrom-Json }
        $curVerUpd = if ($pkgUpd -and $pkgUpd.version) { ([string]$pkgUpd.version).Trim().TrimStart('v', 'V') } else { $null }
        $updCachePath = Join-Path $ConfigRoot 'factory-update.state.json'
        $updAvailable = $false
        $latestVerUpd = $null
        if ($curVerUpd -and (Test-Path $updCachePath)) {
            $updCache = Get-Content -Path $updCachePath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($updCache -and $updCache.latestVersion) {
                $candVer = ([string]$updCache.latestVersion).Trim().TrimStart('v', 'V')
                if ($candVer -match '^\d+\.\d+\.\d+$' -and $curVerUpd -match '^\d+\.\d+\.\d+$') {
                    if ([version]$candVer -gt [version]$curVerUpd) {
                        $updAvailable = $true
                        $latestVerUpd = $candVer
                    }
                }
            }
        }
        if ($updAvailable) {
            Write-Host ("Factory Update: v{0} -> v{1} available (run & ""`$env:USERPROFILE\.config\opencode\workflow\update.ps1"")" -f $curVerUpd, $latestVerUpd) -ForegroundColor Yellow
        } elseif ($curVerUpd) {
            Write-Host ("Factory Version: v{0}" -f $curVerUpd)
        }
    } catch {}
    Write-Host ("Runtime    : PS={0} | Node={1} | OpenCode={2}" -f $report.runtime.powershell, $(if ($nodeVersion) { $nodeVersion } else { 'N/A' }), $(if ($cliVersion) { $cliVersion } else { 'Offline/Skipped' }))
    Write-Host ("Preset     : {0} (global chain={1} | dcp={2})" -f $activePreset, $globalChainLen, $(if ($dcpMaxContext) { $dcpMaxContext } else { 'N/A' }))
    if ($privacySummary.corrupt) {
        Write-Host 'Privacy    : FAIL_CLOSED (corrupt factory-privacy.state.json; routing blocked until fixed)' -ForegroundColor Red
    } elseif ($privacySummary.mode -eq 'PRIVATE') {
        Write-Host ("Privacy    : PRIVATE (globalEnv={0} | sessionPrivate={1} | activePrivateSessions={2})" -f $privacySummary.globalEnv, $privacySummary.sessionPrivate, $privacySummary.activePrivateSessions) -ForegroundColor Cyan
    } else {
        Write-Host ("Privacy    : NORMAL (globalEnv=false | activePrivateSessions={0})" -f $privacySummary.activePrivateSessions)
    }
    Write-Host ("Primaries  : planner(maestro)={0} | coder(executor)={1} | reviewer(auditor)={2}" -f $primaries['maestro'], $primaries['executor'], $primaries['auditor'])
    Write-Host ("Lease      : active={0} stale={1} agent={2} pid={3}" -f $leaseSummary.active, $leaseSummary.stale, $(if ($leaseSummary.agent) { $leaseSummary.agent } else { '-' }), $(if ($leaseSummary.pid) { $leaseSummary.pid } else { '-' }))
    Write-Host ("Cooldowns  : {0} active" -f $activeCooldowns.Count)
    foreach ($cd in $activeCooldowns) {
        Write-Host ("  - {0} ({1}s left | {2})" -f $cd.target, $cd.remainingSeconds, $cd.reason) -ForegroundColor Yellow
    }
    Write-Host ("Workflows  : {0} checkpoint(s) under .opencode/work" -f $checkpoints.Count)
    foreach ($cp in $checkpoints) {
        $verCount = if ($cp.verifiedPhases) { @($cp.verifiedPhases).Count } else { 0 }
        $unCount = if ($cp.unauditedPhases) { @($cp.unauditedPhases).Count } else { 0 }
        $totCount = if ($null -ne $cp.totalPhases) { $cp.totalPhases } else { '?' }
        $nextAct = if ($cp.resumePlan -and $cp.resumePlan.nextAction) { $cp.resumePlan.nextAction } else { 'unknown' }
        Write-Host ("  - {0}: stage={1} | verified={2}/{3} unaudited={4} | next={5}" -f $cp.slug, $cp.currentStage, $verCount, $totCount, $unCount, $nextAct)
    }
    Write-Host ("Telemetry  : {0} sampled event(s) | fallbacks={1} | guardBlocks={2} | watchdogAlerts={3}" -f $parsedEvents.Count, $fallbackEvents, $guardBlocks, $watchdogAlertsList.Count)
    Write-Host ("Compression: {0} output(s) | ~{1} tokens saved (estimate) | {2:P0} smaller" -f $compression.events, $compression.tokens_saved_estimate, $compression.compression_ratio)
    Write-Host ("DailyQuota : {0} | reqs={1} | estTokens={2} | saved=~{3} tok (approx; verify provider consoles)" -f $dailyQuota.dayUtc, $dailyQuota.totals.requests, $dailyQuota.totals.estimatedTokens, $dailyQuota.totals.tokensSavedEstimate)
    if ($sessionUsage.hasTokenData) {
        $mTok = if ($sessionUsage.byRole.Contains('maestro')) { $sessionUsage.byRole['maestro'].totalTokens } else { 0 }
        $eTok = if ($sessionUsage.byRole.Contains('executor')) { $sessionUsage.byRole['executor'].totalTokens } else { 0 }
        $aTok = if ($sessionUsage.byRole.Contains('auditor')) { $sessionUsage.byRole['auditor'].totalTokens } else { 0 }
        $oTok = if ($sessionUsage.byRole.Contains('other')) { $sessionUsage.byRole['other'].totalTokens } else { 0 }
        Write-Host ("SessionTok : {0} | total={1} tok (planner={2} coder={3} reviewer={4} other={5} | children={6})" -f $sessionUsage.sessionID, $sessionUsage.totals.totalTokens, $mTok, $eTok, $aTok, $oTok, $sessionUsage.childSessionCount)
        Write-Host ("PaidEquiv  : ~`${0:F4} est. saved ({1}) | `$0.0000 actual DB cost" -f $sessionUsage.paidEquivalent.estimatedUsd, $sessionUsage.paidEquivalent.referenceTier)
    } else {
        Write-Host ("SessionTok : {0} | n/a (no numeric token events)" -f $(if ($sessionUsage.sessionID) { $sessionUsage.sessionID } else { 'none' }))
        Write-Host "PaidEquiv  : n/a (no numeric token events) | `$0.0000 actual DB cost"
    }
    $reqLeftLbl = if ($null -ne $activeQuota.remainingRequests -and $activeQuota.limits -and $activeQuota.limits.rpd) { "{0}/{1} ({2}%)" -f $activeQuota.remainingRequests, $activeQuota.limits.rpd, $activeQuota.pctRequestsRemaining } else { 'n/a' }
    $tokLeftLbl = if ($null -ne $activeQuota.remainingTokens -and $activeQuota.limits -and $activeQuota.limits.tpd) { "{0}/{1} ({2}%)" -f $activeQuota.remainingTokens, $activeQuota.limits.tpd, $activeQuota.pctTokensRemaining } else { 'n/a' }
    $cdLbl = if ($activeQuota.inCooldown) { "{0}s" -f $activeQuota.cooldownRemainingSeconds } else { 'none' }
    Write-Host ("ActiveQuota: {0} ({1}) | reqLeft={2} | tokLeft={3} | cooldown={4} (client-side est.)" -f $(if ($activeQuota.activeModel) { $activeQuota.activeModel } else { 'n/a' }), $(if ($activeQuota.activeProvider) { $activeQuota.activeProvider } else { 'n/a' }), $reqLeftLbl, $tokLeftLbl, $cdLbl)
    if ($recentRoutesList.Count -gt 0) {
        $lastRt = $recentRoutesList[$recentRoutesList.Count - 1]
        $rtData = if ($lastRt.data) { $lastRt.data } else { $lastRt }
        Write-Host ("LastRoute  : event={0} role={1} target={2} score={3}" -f $lastRt.event, $rtData.role, $rtData.target, $(if ($null -ne $rtData.score) { $rtData.score } else { '-' }))
    }
    if ($diagnostics.Count -gt 0) {
        Write-Host 'Diagnostics:' -ForegroundColor Yellow
        foreach ($d in $diagnostics) {
            Write-Host ("  [{0}] {1}: {2}" -f $d.severity.ToUpper(), $d.code, $d.message)
        }
    }
    Write-Host ("BillingNote: {0}" -f $report.routing.billingDisclaimer) -ForegroundColor Gray
}

if ($hasCriticalConfigError) {
    exit 1
}
exit 0

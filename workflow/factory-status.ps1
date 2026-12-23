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

# 6c. Approximate daily quota usage vs documented provider limits (v2.5)
$todayUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')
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
                    if ($lo.PSObject.Properties['tokens_per_day']) { $entry.tpd = [int64]$lo.tokens_per_day }
                    if ($lo.PSObject.Properties['requests_per_day']) { $entry.rpd = [int64]$lo.requests_per_day }
                    if ($lo.PSObject.Properties['rpm']) { $entry.rpm = [int64]$lo.rpm }
                    if ($lo.PSObject.Properties['rpm_per_model']) { $entry.rpm = [int64]$lo.rpm_per_model }
                    if ($entry.Count -gt 0) { $docLimits[$pp.Name.ToLowerInvariant()] = $entry }
                }
            }
        }
    } catch {}
}
$dailyByProv = @{}
$dailyReqs = 0
$dailyEstTok = [int64]0
$dailySavedTok = [int64]0
if (Test-Path $telemetryPath) {
    try {
        foreach ($ln in @(Get-Content -Path $telemetryPath -Tail 5000 -ErrorAction SilentlyContinue)) {
            if ([string]::IsNullOrWhiteSpace($ln) -or ($ln -notlike "*$todayUtc*")) { continue }
            try {
                $qev = $ln | ConvertFrom-Json
                if (-not $qev.ts -or -not ([string]$qev.ts).StartsWith($todayUtc)) { continue }
                $qd = $qev.data
                $qName = [string]$qev.event
                $qProv = $null
                if ($qd -and $qd.provider) { $qProv = ([string]$qd.provider).ToLowerInvariant() }
                elseif ($qd -and $qd.target -and ([string]$qd.target).Contains('/')) { $qProv = ([string]$qd.target).Split('/')[0].ToLowerInvariant() }
                elseif ($qd -and $qd.newModel -and ([string]$qd.newModel).Contains('/')) { $qProv = ([string]$qd.newModel).Split('/')[0].ToLowerInvariant() }
                if ($qName -eq 'tool_output_compressed' -and $qd) {
                    $sv = [int64]$qd.tokens_saved_estimate
                    $dailySavedTok += $sv
                    if ($qProv) {
                        if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                        $dailyByProv[$qProv].tokensSavedEstimate += $sv
                    }
                    continue
                }
                if ($qName -in @('auto_route', 'auto_route_inherited', 'fallback_dispatched', 'session_step_completed')) {
                    if ($qName -eq 'session_step_completed' -and -not $qProv) { continue }
                    $dailyReqs++
                    if ($qProv) {
                        if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                        $dailyByProv[$qProv].requests++
                    }
                }
                if ($qd) {
                    $qt = [int64]0
                    if ($qd.PSObject.Properties['totalTokens'] -and $qd.totalTokens) { $qt = [int64]$qd.totalTokens }
                    elseif ($qd.PSObject.Properties['tokens_used_estimate'] -and $qd.tokens_used_estimate) { $qt = [int64]$qd.tokens_used_estimate }
                    if ($qt -gt 0) {
                        $dailyEstTok += $qt
                        if ($qProv) {
                            if (-not $dailyByProv.ContainsKey($qProv)) { $dailyByProv[$qProv] = [ordered]@{ requests = 0; estimatedTokens = [int64]0; tokensSavedEstimate = [int64]0 } }
                            $dailyByProv[$qProv].estimatedTokens += $qt
                        }
                    }
                }
            } catch {}
        }
    } catch {}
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
    dayUtc      = $todayUtc
    approximate = $true
    disclaimer  = 'Approximate client-side telemetry estimate; verify authoritative quota on provider consoles.'
    totals      = [ordered]@{
        requests            = $dailyReqs
        estimatedTokens     = $dailyEstTok
        tokensSavedEstimate = $dailySavedTok
    }
    byProvider  = $dailyByProv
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
    }
    diagnostics   = @($diagnostics)
}

if ($Json) {
    $report | ConvertTo-Json -Depth 8
} else {
    Write-Host "=== OPENCODE FREE FACTORY STATUS ($overallStatus) ===" -ForegroundColor Cyan
    Write-Host ("ConfigRoot : {0}" -f $report.runtime.configRoot)
    Write-Host ("ProjectDir : {0}" -f $report.runtime.projectDir)
    Write-Host ("Runtime    : PS={0} | Node={1} | OpenCode={2}" -f $report.runtime.powershell, $(if ($nodeVersion) { $nodeVersion } else { 'N/A' }), $(if ($cliVersion) { $cliVersion } else { 'Offline/Skipped' }))
    Write-Host ("Preset     : {0} (global chain={1} | dcp={2})" -f $activePreset, $globalChainLen, $(if ($dcpMaxContext) { $dcpMaxContext } else { 'N/A' }))
    Write-Host ("Primaries  : maestro={0} | executor={1} | auditor={2}" -f $primaries['maestro'], $primaries['executor'], $primaries['auditor'])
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

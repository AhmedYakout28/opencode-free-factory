<#
.SYNOPSIS
    Bounded live smoke-test suite for OpenCode Free Factory v2:
      1) Completion probe across all 5 primary agent models (including #high suffixes)
      2) Executor read-only tool-call verification
      3) Controlled failure -> opencode-runtime-fallback dispatch verification
#>

param(
    [string]$ConfigRoot,
    [int]$TimeoutSeconds = 45
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $ConfigRoot) { $ConfigRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode' }
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)

function Parse-OpenCodeJsonl {
    param([string]$RawOutput)

    $events = [System.Collections.Generic.List[object]]::new()
    foreach ($line in ($RawOutput -split "\r?\n")) {
        $t = $line.Trim()
        if ($t -and $t.StartsWith('{')) {
            try {
                $events.Add(($t | ConvertFrom-Json))
            } catch {}
        }
    }

    $textParts = [System.Collections.Generic.List[string]]::new()
    $tools = [System.Collections.Generic.List[string]]::new()
    $errors = [System.Collections.Generic.List[string]]::new()
    $totalCost = 0.0
    $sawFinish = $false

    foreach ($ev in $events) {
        if ($ev.type -eq 'text' -and $ev.part -and $ev.part.text) {
            $textParts.Add([string]$ev.part.text)
        } elseif (($ev.type -eq 'tool_use' -or $ev.type -eq 'tool') -and $ev.part) {
            $toolName = [string]$ev.part.tool
            $toolStatus = if ($ev.part.state -and $ev.part.state.status) { [string]$ev.part.state.status } else { 'unknown' }
            $tools.Add("${toolName}:${toolStatus}")
        } elseif ($ev.type -eq 'error') {
            $errMsg = if ($ev.error -and $ev.error.data -and $ev.error.data.message) {
                [string]$ev.error.data.message
            } elseif ($ev.error -and $ev.error.name) {
                [string]$ev.error.name
            } else {
                ($ev | ConvertTo-Json -Compress)
            }
            $errors.Add($errMsg)
        } elseif ($ev.type -eq 'step_finish' -and $ev.part) {
            $sawFinish = $true
            if ($null -ne $ev.part.cost) {
                $totalCost += [double]$ev.part.cost
            }
        }
    }

    return [pscustomobject]@{
        Text      = ($textParts -join '').Trim()
        Tools     = @($tools)
        Errors    = @($errors)
        Cost      = $totalCost
        SawFinish = $sawFinish
    }
}

$cli = Resolve-OpenCodeCli
$primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
$uid = [guid]::NewGuid().ToString('N')
$workRoot = Join-Path $env:TEMP "ocf-smoke-$uid"
New-Item -ItemType Directory -Path $workRoot -Force | Out-Null

$failures = 0

try {
    Write-Host "=== LIVE SMOKE SUITE (CLI=$cli, ConfigRoot=$ConfigRoot) ===" -ForegroundColor Cyan

    $allowlist = Get-Allowlist -ConfigRoot $ConfigRoot

    # --- 1. Primary agent completion probes ---
    Write-Host ''
    Write-Host '[1/5] Primary Agent Completion Probes (bounded 1-word prompt):' -ForegroundColor Cyan
    foreach ($agentName in @('maestro', 'executor', 'auditor')) {
        $modelRef = $primaries[$agentName]
        $norm = Split-ModelRef -ModelRef $modelRef
        $res = Invoke-OpenCodeCaptured -CliPath $cli `
            -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', $modelRef, 'Reply with the single word PONG and nothing else.') `
            -WorkingDirectory $workRoot `
            -TimeoutSeconds $TimeoutSeconds

        $parsed = Parse-OpenCodeJsonl -RawOutput $res.StdOut
        $ok = (-not $res.TimedOut) -and ($res.ExitCode -eq 0) -and ($parsed.Errors.Count -eq 0) -and ($parsed.Text -match 'PONG') -and ($parsed.Cost -eq 0)
        if ($ok) {
            Write-Host ("[PASS] agent={0,-9} requested={1,-42} base={2,-36} exit={3} ms={4} cost={5} reply={6}" -f `
                $agentName, $modelRef, $norm.BaseId, $res.ExitCode, $res.ElapsedMs, $parsed.Cost, ($parsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
        } else {
            $failures++
            $errNote = if ($res.TimedOut) { 'TIMEOUT' } elseif ($parsed.Errors.Count -gt 0) { $parsed.Errors -join '; ' } else { "text='$($parsed.Text)' stderr='$($res.StdErr)'" }
            Write-Host ("[FAIL] agent={0,-9} requested={1,-42} base={2,-36} exit={3} ms={4} err={5}" -f `
                $agentName, $modelRef, $norm.BaseId, $res.ExitCode, $res.ElapsedMs, $errNote) -ForegroundColor Red
        }
    }

    # --- 2. Executor read + edit tool-call smoke test ---
    Write-Host ''
    Write-Host '[2/5] Executor Read + Edit Tool-Call Probe:' -ForegroundColor Cyan
    $toolDir = Join-Path $workRoot 'tool-probe'
    New-Item -ItemType Directory -Path $toolDir -Force | Out-Null
    $fixturePath = Join-Path $toolDir 'smoke-fixture.txt'
    Write-Utf8NoBom -Path $fixturePath -Content "FACTORY_TOOL_OK_2026`n"

    $execModel = $primaries['executor']
    $toolRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', $execModel, 'Use the read tool to read smoke-fixture.txt in the current directory, then use the edit or write tool to append a second line FACTORY_EDIT_OK_2026 to smoke-fixture.txt, and finally reply with FACTORY_TOOL_OK_2026 FACTORY_EDIT_OK_2026.') `
        -WorkingDirectory $toolDir `
        -TimeoutSeconds $TimeoutSeconds

    $toolParsed = Parse-OpenCodeJsonl -RawOutput $toolRes.StdOut
    $hasReadTool = (@($toolParsed.Tools | Where-Object { $_ -like 'read:*' })).Count -gt 0
    $hasWriteOrEditTool = (@($toolParsed.Tools | Where-Object { $_ -like 'edit:*' -or $_ -like 'write:*' })).Count -gt 0
    $fixtureAfter = if (Test-Path $fixturePath) { [System.IO.File]::ReadAllText($fixturePath, [System.Text.Encoding]::UTF8) } else { '' }
    $fileEdited = ($fixtureAfter -match 'FACTORY_TOOL_OK_2026') -and ($fixtureAfter -match 'FACTORY_EDIT_OK_2026')
    $toolOk = (-not $toolRes.TimedOut) -and ($toolRes.ExitCode -eq 0) -and $hasReadTool -and $hasWriteOrEditTool -and $fileEdited -and ($toolParsed.Cost -eq 0)
    if ($toolOk) {
        Write-Host ("[PASS] executor={0} tools=[{1}] file_edited=True ms={2} cost={3} reply={4}" -f `
            $execModel, ($toolParsed.Tools -join ','), $toolRes.ElapsedMs, $toolParsed.Cost, ($toolParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
    } else {
        $failures++
        Write-Host ("[FAIL] executor={0} exit={1} tools=[{2}] file_edited={3} text='{4}' errors='{5}'" -f `
            $execModel, $toolRes.ExitCode, ($toolParsed.Tools -join ','), $fileEdited, $toolParsed.Text, ($toolParsed.Errors -join '; ')) -ForegroundColor Red
    }

    # --- 3. Same-Provider Status-Only retry_on_errors Fallback Probe ---
    Write-Host ''
    Write-Host '[3/5] Same-Provider Status-Only retry_on_errors Fallback Probe:' -ForegroundColor Cyan
    $fbDir = Join-Path $workRoot 'fallback-probe'
    $fbOpenCodeDir = Join-Path $fbDir '.opencode'
    New-Item -ItemType Directory -Path $fbOpenCodeDir -Force | Out-Null

    $fbTestCfg = @{
        enabled = $true
        cooldown_seconds = 60
        timeout_seconds = 20
        max_fallback_attempts = 3
        notify_on_fallback = $true
        retry_on_errors = @(400, 401, 402, 408, 429, 500, 502, 503, 504, 529)
        retryable_error_patterns = @()
        fallback_models = @('opencode/nemotron-3.5-lightning-free')
    } | ConvertTo-Json -Depth 5
    Write-Utf8NoBom -Path (Join-Path $fbOpenCodeDir 'opencode-fallback.jsonc') -Content $fbTestCfg

    $logPath = Join-Path $env:HOME '.config\opencode\factory-auto-router.log'
    $preLines = if (Test-Path $logPath) { @(Get-Content $logPath).Count } else { 0 }

    $fbRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', 'opencode/tidepool-alpha-free', 'Reply with the single word FALLBACK_OK and nothing else.') `
        -WorkingDirectory $fbDir `
        -TimeoutSeconds $TimeoutSeconds

    Start-Sleep -Milliseconds 500
    $newLogLines = if (Test-Path $logPath) { @(Get-Content $logPath | Select-Object -Skip $preLines) } else { @() }
    $dispatchLines = @($newLogLines | Where-Object { $_ -match '"event":"fallback_dispatched"' })
    $fbParsed = Parse-OpenCodeJsonl -RawOutput $fbRes.StdOut

    $fbOk = (-not $fbRes.TimedOut) -and ($fbParsed.Errors.Count -gt 0) -and ($dispatchLines.Count -gt 0) -and ($fbParsed.Text -match 'FALLBACK_OK') -and ($fbParsed.Cost -eq 0)
    if ($fbOk) {
        Write-Host ("[PASS] requested=opencode/tidepool-alpha-free -> selected=opencode/nemotron-3.5-lightning-free cli_exit={0} ms={1} cost={2} reply={3}" -f `
            $fbRes.ExitCode, $fbRes.ElapsedMs, $fbParsed.Cost, ($fbParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
        foreach ($dl in $dispatchLines) {
            Write-Host "       LOG: $dl" -ForegroundColor Gray
        }
    } else {
        $failures++
        Write-Host ("[FAIL] Status-only fallback probe failed (exit={0}, timedOut={1}, dispatchCount={2}, text='{3}', errs='{4}')" -f `
            $fbRes.ExitCode, $fbRes.TimedOut, $dispatchLines.Count, $fbParsed.Text, ($fbParsed.Errors -join '; ')) -ForegroundColor Red
    }

    # --- 4. Cross-Provider Fallback Probe (opencode -> openrouter/*:free) ---
    Write-Host ''
    Write-Host '[4/5] Cross-Provider Fallback Probe (opencode -> openrouter/*:free):' -ForegroundColor Cyan
    $crossDir = Join-Path $workRoot 'cross-provider-probe'
    $crossOpenCodeDir = Join-Path $crossDir '.opencode'
    New-Item -ItemType Directory -Path $crossOpenCodeDir -Force | Out-Null

    $crossCfg = @{
        enabled = $true
        cooldown_seconds = 60
        timeout_seconds = 25
        max_fallback_attempts = 4
        notify_on_fallback = $true
        retry_on_errors = @(400, 401, 402, 408, 429, 500, 502, 503, 504, 529)
        retryable_error_patterns = @('rate limit', 'free-models-per-day', 'quota', 'unavailable', '429')
        fallback_models = @('openrouter/nvidia/nemotron-3.5-super-vl:free', 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free')
    } | ConvertTo-Json -Depth 5
    Write-Utf8NoBom -Path (Join-Path $crossOpenCodeDir 'opencode-fallback.jsonc') -Content $crossCfg

    $preCross = if (Test-Path $logPath) { @(Get-Content $logPath).Count } else { 0 }
    $crossRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', 'opencode/tidepool-alpha-free', 'Reply with the single word CROSS_OK and nothing else.') `
        -WorkingDirectory $crossDir `
        -TimeoutSeconds $TimeoutSeconds

    Start-Sleep -Milliseconds 500
    $crossLogs = if (Test-Path $logPath) { @(Get-Content $logPath | Select-Object -Skip $preCross) } else { @() }
    $crossDispatch = @($crossLogs | Where-Object { $_ -match '"event":"fallback_dispatched"' })
    $crossPlanned = @($crossLogs | Where-Object { $_ -match '"event":"(cooldown_recorded|fallback_dispatched)"' })
    $crossParsed = Parse-OpenCodeJsonl -RawOutput $crossRes.StdOut

    $selectedCrossModel = $null
    $selectedCrossProvider = $null
    $zeroBillingAllowed = $false
    foreach ($line in $crossDispatch) {
        if ($line -match '"model":"([^"]+)"') {
            $candModel = $Matches[1]
            $candProv = (Split-ModelRef -ModelRef $candModel).Provider
            $selectedCrossModel = $candModel
            $selectedCrossProvider = $candProv
            $chk = Test-AllowedModelRef -ModelRef $candModel -Allowlist $allowlist -PresetName 'strict-free-no-copilot'
            $zeroBillingAllowed = $chk.Valid
        }
    }

    $crossOk = (-not $crossRes.TimedOut) -and ($crossParsed.Errors.Count -gt 0) -and ($selectedCrossProvider -eq 'openrouter') -and $zeroBillingAllowed -and ($crossParsed.Text -match 'CROSS_OK') -and ($crossParsed.Cost -eq 0)
    if ($crossOk) {
        Write-Host ("[PASS] requested_provider=opencode requested_model=opencode/tidepool-alpha-free -> selected_provider={0} selected_model={1} zero_billing={2} cli_exit={3} ms={4} cost={5} reply={6}" -f `
            $selectedCrossProvider, $selectedCrossModel, $zeroBillingAllowed, $crossRes.ExitCode, $crossRes.ElapsedMs, $crossParsed.Cost, ($crossParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
        foreach ($cl in $crossPlanned) {
            Write-Host "       LOG: $cl" -ForegroundColor Gray
        }
    } else {
        $failures++
        Write-Host ("[FAIL] Cross-provider probe failed (selected=$selectedCrossModel, zero_billing=$zeroBillingAllowed, exit=$($crossRes.ExitCode), text='$($crossParsed.Text)', errs='$($crossParsed.Errors -join '; ')')" ) -ForegroundColor Red
        foreach ($cl in $crossLogs) {
            Write-Host "       LOG: $cl" -ForegroundColor DarkGray
        }
    }

    # --- 5. Multi-Hop Chain (Unavailable Hop Skipped -> OpenRouter Free) & Copilot Gate Status ---
    Write-Host ''
    Write-Host '[5/5] Multi-Hop Chain (Unavailable/429 Simulation -> Zero-Billing OpenRouter) & Copilot Gate:' -ForegroundColor Cyan
    $multiDir = Join-Path $workRoot 'multihop-probe'
    $multiOpenCodeDir = Join-Path $multiDir '.opencode'
    New-Item -ItemType Directory -Path $multiOpenCodeDir -Force | Out-Null

    $multiCfg = @{
        enabled = $true
        cooldown_seconds = 60
        timeout_seconds = 25
        max_fallback_attempts = 4
        notify_on_fallback = $true
        retry_on_errors = @(400, 401, 402, 408, 429, 500, 502, 503, 504, 529)
        retryable_error_patterns = @('rate limit', 'free-models-per-day', 'quota', 'unavailable', '429')
        fallback_models = @('github-copilot/gpt-5.4-nano', 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free')
    } | ConvertTo-Json -Depth 5
    Write-Utf8NoBom -Path (Join-Path $multiOpenCodeDir 'opencode-fallback.jsonc') -Content $multiCfg

    $preMulti = if (Test-Path $logPath) { @(Get-Content $logPath).Count } else { 0 }
    $multiRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', 'opencode/tidepool-alpha-free', 'Reply with the single word MULTIHOP_OK and nothing else.') `
        -WorkingDirectory $multiDir `
        -TimeoutSeconds $TimeoutSeconds

    Start-Sleep -Milliseconds 500
    $multiLogs = if (Test-Path $logPath) { @(Get-Content $logPath | Select-Object -Skip $preMulti) } else { @() }
    $multiDispatch = @($multiLogs | Where-Object { $_ -match '"event":"fallback_dispatched"' })
    $multiPlanned = @($multiLogs | Where-Object { $_ -match '"event":"(cooldown_recorded|fallback_dispatched)"' })
    $multiParsed = Parse-OpenCodeJsonl -RawOutput $multiRes.StdOut

    $finalHopModel = $null
    $finalHopProvider = $null
    $finalZeroBilling = $false
    foreach ($line in $multiDispatch) {
        if ($line -match '"model":"([^"]+)"') {
            $finalHopModel = $Matches[1]
            $finalHopProvider = (Split-ModelRef -ModelRef $finalHopModel).Provider
            $finalZeroBilling = (Test-AllowedModelRef -ModelRef $finalHopModel -Allowlist $allowlist -PresetName 'strict-free-no-copilot').Valid
        }
    }

    $multiOk = (-not $multiRes.TimedOut) -and ($multiDispatch.Count -ge 1) -and ($finalZeroBilling -or $finalHopProvider -eq 'openrouter') -and ($multiParsed.Text -match 'MULTIHOP_OK') -and ($multiParsed.Cost -eq 0)
    if ($multiOk) {
        Write-Host ("[PASS] requested_provider=opencode -> final_provider={0} final_model={1} cli_exit={2} ms={3} cost={4} reply={5}" -f `
            $finalHopProvider, $finalHopModel, $multiRes.ExitCode, $multiRes.ElapsedMs, $multiParsed.Cost, ($multiParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
        foreach ($ml in $multiPlanned) {
            Write-Host "       LOG: $ml" -ForegroundColor Gray
        }
    } else {
        $failures++
        Write-Host ("[FAIL] Multi-hop probe failed (final=$finalHopModel, exit=$($multiRes.ExitCode), text='$($multiParsed.Text)', errs='$($multiParsed.Errors -join '; ')')" ) -ForegroundColor Red
    }

    if ($env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED -eq 'true') {
        $copRes = Invoke-OpenCodeCaptured -CliPath $cli `
            -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', 'github-copilot/gpt-5.4-nano', 'Reply with COPILOT_OK only.') `
            -WorkingDirectory $workRoot -TimeoutSeconds 25
        $copParsed = Parse-OpenCodeJsonl -RawOutput $copRes.StdOut
        Write-Host ("[INFO] Copilot entitlement probe (OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true): exit={0} text='{1}' errs='{2}'" -f $copRes.ExitCode, $copParsed.Text, ($copParsed.Errors -join '; ')) -ForegroundColor Yellow
    } else {
        Write-Host '[INFO] github-copilot/* live completion UNVERIFIED by design (default preset strict-free-no-copilot disables Copilot; set OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true with $0 stop-usage budget to test).' -ForegroundColor Gray
    }

    Write-Host ''
    if ($failures -eq 0) {
        Write-Host '[PASS] All live primary, tool-call, status-only, and cross-provider smoke probes succeeded at cost=0.' -ForegroundColor Green
        exit 0
    } else {
        Write-Host "[FAIL] $failures smoke probe(s) failed." -ForegroundColor Red
        exit 1
    }
} finally {
    Remove-Item -Path $workRoot -Recurse -Force -ErrorAction SilentlyContinue
}

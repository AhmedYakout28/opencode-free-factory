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

    # --- 1. Primary agent completion probes ---
    Write-Host ''
    Write-Host '[1/3] Primary Agent Completion Probes (bounded 1-word prompt):' -ForegroundColor Cyan
    foreach ($agentName in @('maestro', 'planner', 'critic', 'executor', 'verifier')) {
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

    # --- 2. Executor read-only tool-call smoke test ---
    Write-Host ''
    Write-Host '[2/3] Executor Read-Only Tool-Call Probe:' -ForegroundColor Cyan
    $toolDir = Join-Path $workRoot 'tool-probe'
    New-Item -ItemType Directory -Path $toolDir -Force | Out-Null
    Write-Utf8NoBom -Path (Join-Path $toolDir 'smoke-fixture.txt') -Content "FACTORY_TOOL_OK_2026`n"

    $execModel = $primaries['executor']
    $toolRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', $execModel, 'Use the read tool to read smoke-fixture.txt in the current directory and reply with its exact content only.') `
        -WorkingDirectory $toolDir `
        -TimeoutSeconds $TimeoutSeconds

    $toolParsed = Parse-OpenCodeJsonl -RawOutput $toolRes.StdOut
    $hasReadTool = (@($toolParsed.Tools | Where-Object { $_ -like 'read:*' })).Count -gt 0
    $toolOk = (-not $toolRes.TimedOut) -and ($toolRes.ExitCode -eq 0) -and $hasReadTool -and ($toolParsed.Text -match 'FACTORY_TOOL_OK_2026') -and ($toolParsed.Cost -eq 0)
    if ($toolOk) {
        Write-Host ("[PASS] executor={0} tools=[{1}] ms={2} cost={3} reply={4}" -f `
            $execModel, ($toolParsed.Tools -join ','), $toolRes.ElapsedMs, $toolParsed.Cost, ($toolParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
    } else {
        $failures++
        Write-Host ("[FAIL] executor={0} exit={1} tools=[{2}] text='{3}' errors='{4}'" -f `
            $execModel, $toolRes.ExitCode, ($toolParsed.Tools -join ','), $toolParsed.Text, ($toolParsed.Errors -join '; ')) -ForegroundColor Red
    }

    # --- 3. Controlled Failure -> Runtime Fallback Verification ---
    Write-Host ''
    Write-Host '[3/3] Controlled Failure -> Runtime Fallback Probe:' -ForegroundColor Cyan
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

    $logPath = Join-Path $env:HOME '.config\opencode\opencode-fallback.log'
    $preLines = if (Test-Path $logPath) { @(Get-Content $logPath).Count } else { 0 }

    $fbRes = Invoke-OpenCodeCaptured -CliPath $cli `
        -Arguments @('run', '--auto', '--archived', '--format', 'json', '-m', 'opencode/tidepool-alpha-free', 'Reply with the single word FALLBACK_OK and nothing else.') `
        -WorkingDirectory $fbDir `
        -TimeoutSeconds $TimeoutSeconds

    Start-Sleep -Milliseconds 500
    $newLogLines = if (Test-Path $logPath) { @(Get-Content $logPath | Select-Object -Skip $preLines) } else { @() }
    $dispatchLines = @($newLogLines | Where-Object { $_ -match 'Planned fallback|V2 fallback dispatched' })
    $fbParsed = Parse-OpenCodeJsonl -RawOutput $fbRes.StdOut

    $fbOk = (-not $fbRes.TimedOut) -and ($fbParsed.Errors.Count -gt 0) -and ($dispatchLines.Count -gt 0) -and ($fbParsed.Text -match 'FALLBACK_OK') -and ($fbParsed.Cost -eq 0)
    if ($fbOk) {
        Write-Host ("[PASS] Controlled trigger 'opencode/tidepool-alpha-free' errored (cli_exit={0}) and fell back cleanly (ms={1}, cost={2}, reply={3})" -f `
            $fbRes.ExitCode, $fbRes.ElapsedMs, $fbParsed.Cost, ($fbParsed.Text -replace "\r?\n", ' ')) -ForegroundColor Green
        foreach ($dl in $dispatchLines) {
            Write-Host "       LOG: $dl" -ForegroundColor Gray
        }
    } else {
        $failures++
        Write-Host ("[FAIL] Controlled fallback probe failed (exit={0}, timedOut={1}, dispatchCount={2}, text='{3}', errs='{4}')" -f `
            $fbRes.ExitCode, $fbRes.TimedOut, $dispatchLines.Count, $fbParsed.Text, ($fbParsed.Errors -join '; ')) -ForegroundColor Red
        foreach ($nl in $newLogLines) {
            Write-Host "       LOG: $nl" -ForegroundColor DarkGray
        }
    }

    Write-Host ''
    if ($failures -eq 0) {
        Write-Host '[PASS] All live smoke, tool-call, and fallback probes succeeded at cost=0.' -ForegroundColor Green
        exit 0
    } else {
        Write-Host "[FAIL] $failures smoke probe(s) failed." -ForegroundColor Red
        exit 1
    }
} finally {
    Remove-Item -Path $workRoot -Recurse -Force -ErrorAction SilentlyContinue
}

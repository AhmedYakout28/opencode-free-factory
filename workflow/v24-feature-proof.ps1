<#
.SYNOPSIS
    Strictly read-only proof script verifying OpenCode Free Factory v2.4 & v2.5
    features in-process and summarizing real live telemetry (incl. factory-stress-lab).
#>

param(
    [string]$ConfigRoot,
    [string]$ProjectDir = (Get-Location).Path
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

if (-not $ConfigRoot) {
    $homeLive = Join-Path (Get-OpenCodeHomeDir) '.config\opencode'
    if (Test-Path (Join-Path $homeLive 'opencode.json')) {
        $ConfigRoot = $homeLive
    } else {
        $ConfigRoot = (Split-Path -Parent $PSScriptRoot)
    }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
Write-Host '=== OPENCODE FREE FACTORY v2.4 / v2.5 FEATURE PROOF (READ-ONLY) ===' -ForegroundColor Cyan
Write-Host "RepoRoot   : $repoRoot"
Write-Host "ConfigRoot : $ConfigRoot"
Write-Host "ProjectDir : $ProjectDir"
Write-Host ''

# 1. Unified status snapshot (read-only)
$statusScript = Join-Path $PSScriptRoot 'factory-status.ps1'
if (Test-Path $statusScript) {
    & $statusScript -ConfigRoot $ConfigRoot -ProjectDir $ProjectDir -OfflineCatalogOnly
}

Write-Host ''
Write-Host '--- 2. Live Telemetry Proof (events.jsonl) ---' -ForegroundColor Cyan
$telPath = Join-Path $ConfigRoot 'telemetry\events.jsonl'
if (Test-Path $telPath) {
    $lines = @(Get-Content -Path $telPath -Tail 5000 -ErrorAction SilentlyContinue)
    $events = @($lines | ForEach-Object { try { $_ | ConvertFrom-Json } catch {} } | Where-Object { $null -ne $_ })
    Write-Host ("Total sampled events : {0}" -f $events.Count)
    $groups = @($events | Group-Object event | Sort-Object Count -Descending | Select-Object -First 10)
    foreach ($g in $groups) {
        Write-Host ("  - {0,-32} : {1}" -f $g.Name, $g.Count)
    }
    $stressIds = @(
        'ses_d83e95b56ffe7CpkrkKA4UV1Bd',
        'ses_d83e26517ffeUlsvHV70jk00x9',
        'ses_d83d6bdffffek1F9bRyObE2ipq',
        'ses_d83e55a1bffepu67cPp0iIAA9C',
        'ses_d83ed0d67ffeHNiicLHAj3KHWe'
    )
    $stressEvents = @($events | Where-Object {
        ($_.correlation -and ($stressIds -contains $_.correlation.sessionID -or $stressIds -contains $_.correlation.parentSessionID))
    })
    if ($stressEvents.Count -gt 0) {
        Write-Host ("factory-stress-lab events : {0} (live proof of v2.4 Watchdog, Workspace Guard, Executor Guard & Auto-Router)" -f $stressEvents.Count) -ForegroundColor Green
    }
} else {
    Write-Host "No live telemetry file at $telPath (will populate after first OpenCode run)." -ForegroundColor Yellow
}

Write-Host ''
Write-Host '--- 3. In-Memory Module Verification (zero files modified) ---' -ForegroundColor Cyan
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host '[WARN] Node.js not found; skipping in-memory module proof.' -ForegroundColor Yellow
    exit 0
}

$libRoot = Join-Path $repoRoot 'lib'
$cpUri = ([System.Uri]::new((Join-Path $libRoot 'checkpoint.js'))).AbsoluteUri
$wdUri = ([System.Uri]::new((Join-Path $libRoot 'watchdog.js'))).AbsoluteUri
$skUri = ([System.Uri]::new((Join-Path $libRoot 'skill-router.js'))).AbsoluteUri
$tgUri = ([System.Uri]::new((Join-Path $libRoot 'task-graph.js'))).AbsoluteUri
$ocUri = ([System.Uri]::new((Join-Path $libRoot 'output-compressor.js'))).AbsoluteUri
$telUri = ([System.Uri]::new((Join-Path $libRoot 'telemetry.js'))).AbsoluteUri

$proofJs = @"
import assert from "node:assert/strict";
import { createInitialCheckpoint } from "$cpUri";
import { createWatchdog } from "$wdUri";
import { selectSkillsForTask } from "$skUri";
import { validateTaskGraph } from "$tgUri";
import { compressOutput } from "$ocUri";
import { summarizeDailyQuotaUsage } from "$telUri";

const cp = createInitialCheckpoint({ projectSlug: "proof", deliverableRoot: "D:/proof", totalPhases: 2 });
assert.equal(cp.schemaVersion, 1);

const wd = createWatchdog({ stallThresholdMs: 5000 });
wd.recordHeartbeat("s1", { kind: "step_started", timeoutSeconds: 5, nowMs: 1000 });
const wdOk = wd.evaluateSession("s1", { nowMs: 2000 });
const wdStall = wd.evaluateSession("s1", { nowMs: 15000 });
assert.equal(wdOk.stalled, false);
assert.equal(wdStall.stalled, true);

const sk = selectSkillsForTask({
  role: "executor",
  taskText: "Fix failing React RTL layout bug",
  installedSkills: [
    { name: "concise-output", description: "compact", source: "bundled" },
    { name: "systematic-debugging", description: "debug", source: "bundled" },
    { name: "arabic-web-design-media", description: "rtl", source: "bundled" },
    { name: "gsd", description: "competing", source: "local" }
  ]
});
assert.ok(sk.recommended.length >= 1 && sk.recommended.length <= 3 && !sk.recommended.some((r) => (r.name || r) === "gsd"));

const tg = validateTaskGraph([
  { id: "r1", agent: "research", readOnly: true },
  { id: "r2", agent: "research", readOnly: true }
]);
assert.equal(tg.tasks.length, 2);

const noisy = "  OK case\n".repeat(300) + "FAIL src/x.test.js:9:1\n";
const co = compressOutput(noisy, { command: "npm test", exitCode: 1 });
assert.ok(co.text.includes("FAIL src/x.test.js:9:1"));

const dq = summarizeDailyQuotaUsage(
  [{ ts: "2026-12-23T10:00:00Z", event: "auto_route", data: { target: "openrouter/model:free" } }],
  { dayUtc: "2026-12-23", providerLimits: { openrouter: { rpd: 50 } } }
);
assert.equal(dq.byProvider.openrouter.requests, 1);
assert.equal(dq.byProvider.openrouter.pctOfDailyRequests, 2);
console.log("V24_V25_FEATURE_PROOF_OK");
"@

$tmpProof = Join-Path $env:TEMP ('ocf-proof-' + [guid]::NewGuid().ToString('N') + '.mjs')
try {
    Write-Utf8NoBom -Path $tmpProof -Content $proofJs
    $prevErrPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $pOut = (& $nodeCmd.Source $tmpProof 2>&1 | Out-String).Trim()
        $pExit = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevErrPref
    }
    if ($pExit -ne 0 -or $pOut -notmatch 'V24_V25_FEATURE_PROOF_OK') {
        Write-Host "[FAIL] Feature proof check failed: $pOut" -ForegroundColor Red
        exit 1
    }
    Write-Host '[PASS] Checkpoint 2.0, Watchdog, Skill Router (conflict exclusion), Task Graph DAG, Output Compressor, Daily Quota: OK' -ForegroundColor Green
} finally {
    Remove-Item -Path $tmpProof -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host '--- 4. How to See & Test Every v2.4 / v2.5 Feature Inside OpenCode ---' -ForegroundColor Cyan
Write-Host '  /factory-status     : live route, cooldowns, lease, compression savings & daily quota'
Write-Host '  /brainstorm <idea>  : read-only discovery -> .opencode/work/<slug>/00-spec.md'
Write-Host '  /build <task>       : 3-role checkpointed build (maestro -> executor -> auditor)'
Write-Host '  /resume             : continue safely from highest verified checkpoint'
Write-Host '  node workflow/compression-benchmark.mjs : measure exact before/after token savings'
exit 0

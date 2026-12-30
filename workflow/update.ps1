<#
.SYNOPSIS
    Incremental 1-command updater for OpenCode Free Factory (git pull --ff-only + deploy).
.DESCRIPTION
    Downloads ONLY changed commits from the remote repository instead of re-cloning,
    refuses to overwrite tracked uncommitted local edits, and deploys cleanly while
    preserving service.json, node_modules/, and any live running executor session.
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [switch]$NoReload,
    [string]$Remote = 'origin',
    [string]$Branch = 'main',
    [string]$RepoDir = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = if ($RepoDir) { (Resolve-Path -Path $RepoDir).Path } else { Split-Path -Parent $PSScriptRoot }

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
if (-not $gitCmd) {
    Write-Host '[FAIL] git is required for incremental updates.' -ForegroundColor Red
    exit 1
}

$prevErrPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    $insideOut = (& $gitCmd.Source -C $repoRoot rev-parse --is-inside-work-tree 2>&1 | Out-String).Trim()
    $insideExit = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $prevErrPref
}
if ($insideExit -ne 0 -or $insideOut -ne 'true') {
    Write-Host ("[FAIL] Not a git repository: " + $repoRoot) -ForegroundColor Red
    exit 1
}

function Get-FactoryPackageVersion {
    param([string]$Root)
    $pkgPath = Join-Path $Root 'package.json'
    if (-not (Test-Path $pkgPath)) { return 'unknown' }
    try {
        $pkg = Get-Content -Path $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($pkg -and $pkg.version) { return ([string]$pkg.version).Trim() }
    } catch {}
    return 'unknown'
}

$localVer = Get-FactoryPackageVersion -Root $repoRoot
$localSha = (& $gitCmd.Source -C $repoRoot rev-parse --short HEAD 2>$null | Out-String).Trim()

$prevErrPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    $fetchOut = (& $gitCmd.Source -C $repoRoot fetch --quiet $Remote $Branch 2>&1 | Out-String)
    $fetchExit = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $prevErrPref
}
if ($fetchExit -ne 0) {
    Write-Host ("[FAIL] Failed to fetch " + $Remote + "/" + $Branch + ": " + $fetchOut.Trim()) -ForegroundColor Red
    exit 1
}

$behindRaw = (& $gitCmd.Source -C $repoRoot rev-list --count ("HEAD.." + $Remote + "/" + $Branch) 2>$null | Out-String).Trim()
$behind = 0
if (-not [int]::TryParse($behindRaw, [ref]$behind)) {
    Write-Host ("[FAIL] Could not determine commit delta against " + $Remote + "/" + $Branch + ".") -ForegroundColor Red
    exit 1
}

if ($behind -le 0) {
    Write-Host ("[PASS] OpenCode Free Factory is already up to date (v" + $localVer + " @ " + $localSha + ").") -ForegroundColor Green
    exit 0
}

if ($CheckOnly) {
    Write-Host ("[UPDATE] " + $behind + " new commit(s) available on " + $Remote + "/" + $Branch + " (current: v" + $localVer + " @ " + $localSha + "):") -ForegroundColor Cyan
    $logOut = (& $gitCmd.Source -C $repoRoot log --oneline -n 5 ("HEAD.." + $Remote + "/" + $Branch) 2>$null | Out-String).Trim()
    if ($logOut) { Write-Host $logOut }
    Write-Host 'Run .\workflow\update.ps1 to pull only the diff and deploy.' -ForegroundColor Cyan
    exit 0
}

$dirtyLines = @()
$statusRaw = (& $gitCmd.Source -C $repoRoot status --porcelain 2>$null | Out-String)
foreach ($line in ($statusRaw -split "\r?\n")) {
    if (-not $line) { continue }
    $entryPath = $line.Substring([Math]::Min(3, $line.Length)).Trim()
    if ($entryPath -eq 'graphify-out/' -or $entryPath -like 'graphify-out/*') { continue }
    $dirtyLines += $line
}
if ($dirtyLines.Count -gt 0) {
    Write-Host '[FAIL] Uncommitted local changes detected; commit or stash before updating.' -ForegroundColor Red
    $dirtyLines | Select-Object -First 10 | ForEach-Object { Write-Host ("  " + $_) -ForegroundColor Yellow }
    exit 1
}

Write-Host ("[INFO] Pulling " + $behind + " new commit(s) from " + $Remote + "/" + $Branch + " (fast-forward diff only)...") -ForegroundColor Cyan
$prevErrPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
    $pullOut = (& $gitCmd.Source -C $repoRoot pull --ff-only $Remote $Branch 2>&1 | Out-String)
    $pullExit = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $prevErrPref
}
if ($pullExit -ne 0) {
    Write-Host ("[FAIL] git pull --ff-only failed: " + $pullOut.Trim()) -ForegroundColor Red
    exit 1
}

$newVer = Get-FactoryPackageVersion -Root $repoRoot
$newSha = (& $gitCmd.Source -C $repoRoot rev-parse --short HEAD 2>$null | Out-String).Trim()

$deployScript = Join-Path $repoRoot 'workflow\deploy.ps1'
if (-not (Test-Path $deployScript)) {
    Write-Host ("[FAIL] Missing deploy script: " + $deployScript) -ForegroundColor Red
    exit 1
}

$shouldReload = -not $NoReload
$configRoot = Join-Path $env:USERPROFILE '.config\opencode'
$lockPath = Join-Path $configRoot 'factory-executor-lock.state.json'
if ($shouldReload -and (Test-Path $lockPath)) {
    try {
        $lockObj = Get-Content -Path $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $lockPid = 0
        if ($lockObj -and $lockObj.pid -and [int]::TryParse([string]$lockObj.pid, [ref]$lockPid) -and $lockPid -gt 0) {
            if (Get-Process -Id $lockPid -ErrorAction SilentlyContinue) {
                $shouldReload = $false
                Write-Host ("[WARN] Active executor lease held by PID " + $lockPid + "; deploying without -ReloadService.") -ForegroundColor Yellow
            }
        }
    } catch {
        $shouldReload = $false
        Write-Host '[WARN] Could not inspect executor lock; deploying without -ReloadService.' -ForegroundColor Yellow
    }
}

$deployArgs = @()
if ($shouldReload) { $deployArgs += '-ReloadService' }
& $deployScript @deployArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host '[FAIL] Deploy after update failed; use deploy.ps1 -Rollback latest if needed.' -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host ("[PASS] Updated OpenCode Free Factory: v" + $localVer + " (" + $localSha + ") -> v" + $newVer + " (" + $newSha + ").") -ForegroundColor Green
Write-Host 'Rollback snapshot is saved under ~/.config/opencode-backups/ if you ever need to revert.'
exit 0

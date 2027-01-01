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
    [switch]$Redeploy,
    [switch]$NoReload,
    [string]$Remote = 'origin',
    [string]$Branch = 'main',
    [string]$RepoDir = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Test-ValidFactoryRepo {
    param([string]$Candidate)
    if (-not $Candidate) { return $false }
    $package = Join-Path $Candidate 'package.json'
    if (-not (Test-Path -LiteralPath (Join-Path $Candidate '.git')) -or
        -not (Test-Path -LiteralPath (Join-Path $Candidate 'workflow\deploy.ps1')) -or
        -not (Test-Path -LiteralPath $package)) { return $false }
    try { return ((Get-Content -LiteralPath $package -Raw -Encoding UTF8 | ConvertFrom-Json).name -eq 'opencode-free-factory') } catch { return $false }
}

function Resolve-FactoryRepoRoot {
    param(
        [string]$ExplicitRepoDir,
        [string]$ScriptDir
    )
    if ($ExplicitRepoDir) {
        return (Resolve-Path -Path $ExplicitRepoDir).Path
    }
    $parent = if ($ScriptDir) { Split-Path -Parent $ScriptDir } else { '' }
    if (Test-ValidFactoryRepo -Candidate $parent) { return $parent }

    $stateDirs = @($parent, (Join-Path $env:USERPROFILE '.config\opencode')) | Select-Object -Unique
    foreach ($dir in $stateDirs) {
        if (-not $dir) { continue }
        $statePath = Join-Path $dir 'factory-source-repo.state.json'
        if (Test-Path $statePath) {
            try {
                $obj = Get-Content -Path $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($obj -and $obj.sourceRoot -and (Test-ValidFactoryRepo -Candidate ([string]$obj.sourceRoot))) {
                    return ([string]$obj.sourceRoot)
                }
            } catch {}
        }
    }
    $current = (Get-Location).ProviderPath
    while ($current) {
        if (Test-ValidFactoryRepo -Candidate $current) { return $current }
        $previous = $current
        $current = Split-Path -Parent $current
        if ($current -eq $previous) { break }
    }


    $commonRoots = @(
        'D:\Projects\opencode-free-factory',
        'C:\Projects\opencode-free-factory',
        (Join-Path $env:USERPROFILE 'opencode-free-factory'),
        (Join-Path $env:USERPROFILE 'Projects\opencode-free-factory'),
        (Join-Path $env:USERPROFILE 'Desktop\opencode-free-factory'),
        (Join-Path $env:USERPROFILE 'Documents\opencode-free-factory'),
        (Join-Path $env:USERPROFILE 'Downloads\opencode-free-factory'),
        (Join-Path $env:USERPROFILE 'source\repos\opencode-free-factory')
    )
    foreach ($cand in $commonRoots) {
        if (Test-ValidFactoryRepo -Candidate $cand) {
            return $cand
        }
    }

    $scanBases = @($env:USERPROFILE, 'D:\', 'C:\', 'E:\')
    foreach ($base in $scanBases) {
        if (-not $base -or -not (Test-Path $base)) { continue }
        $found = Get-ChildItem -Path $base -Directory -Filter 'opencode-free-factory' -Depth 2 -ErrorAction SilentlyContinue |
            Where-Object { Test-ValidFactoryRepo -Candidate $_.FullName } |
            Select-Object -First 1
        if ($found) {
            return $found.FullName
        }
    }

    return $null
}

$scriptParent = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { '' }
$repoRoot = Resolve-FactoryRepoRoot -ExplicitRepoDir $RepoDir -ScriptDir $PSScriptRoot
if (-not $repoRoot) {
    Write-Host '[FAIL] Could not locate your opencode-free-factory git clone. Pass -RepoDir <path> or cd into the repo first.' -ForegroundColor Red
    exit 1
}
if (-not $RepoDir -and ($repoRoot -ne $scriptParent)) {
    Write-Host ("[INFO] Repo: " + $repoRoot) -ForegroundColor Cyan
}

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

if ($behind -le 0 -and ($CheckOnly -or -not $Redeploy)) {
    Write-Host ("[PASS] OpenCode Free Factory is already up to date (v" + $localVer + " @ " + $localSha + ").") -ForegroundColor Green
    exit 0
}

if ($CheckOnly) {
    Write-Host ("[UPDATE] " + $behind + " new commit(s) available on " + $Remote + "/" + $Branch + " (current: v" + $localVer + " @ " + $localSha + "):") -ForegroundColor Cyan
    $logOut = (& $gitCmd.Source -C $repoRoot log --oneline -n 5 ("HEAD.." + $Remote + "/" + $Branch) 2>$null | Out-String).Trim()
    if ($logOut) { Write-Host $logOut }
    Write-Host 'Run & "$env:USERPROFILE\.config\opencode\workflow\update.ps1" to pull only the diff and deploy.' -ForegroundColor Cyan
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

if ($behind -gt 0) {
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
} else {
    Write-Host '[INFO] Reapplying the installed configuration from the current checkout.' -ForegroundColor Cyan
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

$deployArgs = @{ AllowDisconnectedProviders = $true }
if ($shouldReload) { $deployArgs.ReloadService = $true }
& $deployScript @deployArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host '[FAIL] Deploy after update failed; use deploy.ps1 -Rollback latest if needed.' -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host ("[PASS] Updated OpenCode Free Factory: v" + $localVer + " (" + $localSha + ") -> v" + $newVer + " (" + $newSha + ").") -ForegroundColor Green
Write-Host 'Rollback snapshot is saved under ~/.config/opencode-backups/ if you ever need to revert.'
exit 0

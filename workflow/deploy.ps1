<#
.SYNOPSIS
    Pre-validated, reversible deployment of OpenCode Free Factory v2 to ~/.config/opencode.
    Preserves service.json and node_modules/ in place across both deploy and rollback.
#>

param(
    [string]$SourceRoot = (Split-Path -Parent $PSScriptRoot),
    [string]$TargetRoot,
    [string]$BackupRoot,
    [string[]]$SkillScanRoots,
    [switch]$WhatIf,
    [string]$Rollback,
    [switch]$ReloadService,
    [switch]$OfflineCatalogOnly,
    [switch]$AllowDisconnectedProviders,
    [switch]$IncludeGeminiSkills
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $TargetRoot) { $TargetRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode' }
if (-not $BackupRoot) { $BackupRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode-backups' }
[void](Initialize-OpenCodeEnv -TargetConfigRoot $TargetRoot)
$psExe = Resolve-PowerShellExecutable
$psBaseArgs = Get-PowerShellBaseArgs

$managedFiles = @(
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
    'agents\maestro.md',
    'agents\executor.md',
    'agents\auditor.md',
    'commands\build.md',
    'commands\resume.md',
    'commands\brainstorm.md',
    'commands\factory-status.md',
    'commands\private.md',
    'commands\stop.md',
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
    'skills\prompt-master\SKILL.md'
)

$v1ObsoleteFiles = @(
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

function Copy-FileEnsuringDir {
    param(
        [Parameter(Mandatory = $true)][string]$Src,
        [Parameter(Mandatory = $true)][string]$Dst
    )
    $fullSrc = [System.IO.Path]::GetFullPath($Src)
    $fullDst = [System.IO.Path]::GetFullPath($Dst)
    if ($fullSrc -ieq $fullDst) {
        return
    }
    $parent = Split-Path -Parent $Dst
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    Copy-Item -Path $Src -Destination $Dst -Force
}

if ($Rollback) {
    if ($Rollback -eq 'latest') {
        if (-not (Test-Path $BackupRoot)) {
            Write-Host "[FAIL] BackupRoot '$BackupRoot' does not exist." -ForegroundColor Red
            exit 1
        }
        $latest = Get-ChildItem -Path $BackupRoot -Directory | Where-Object { $_.Name -like 'backup-*' } | Sort-Object Name -Descending | Select-Object -First 1
        if (-not $latest) {
            Write-Host "[FAIL] No backup-* directories found under '$BackupRoot'." -ForegroundColor Red
            exit 1
        }
        $backupDir = $latest.FullName
    } else {
        $backupDir = $Rollback
        if (-not (Test-Path $backupDir)) {
            Write-Host "[FAIL] Rollback directory not found: $backupDir" -ForegroundColor Red
            exit 1
        }
    }

    Write-Host "=== ROLLBACK FROM: $backupDir ===" -ForegroundColor Cyan
    if ($WhatIf) {
        Write-Host "[WHATIF] Would restore backed-up config files into '$TargetRoot' while preserving service.json and node_modules/."
        exit 0
    }

    # Remove currently deployed managed + obsolete files before restoring backup snapshot
    foreach ($rel in ($managedFiles + $v1ObsoleteFiles | Select-Object -Unique)) {
        $dst = Join-Path $TargetRoot $rel
        if (Test-Path $dst) {
            Remove-Item -Path $dst -Force
        }
    }

    # Restore every file from backupDir except service.json / node_modules (which remain untouched in place)
    $backupFiles = Get-ChildItem -Path $backupDir -Recurse -File
    foreach ($bf in $backupFiles) {
        $rel = $bf.FullName.Substring($backupDir.Length).TrimStart('\', '/')
        if ($rel -eq 'service.json' -or $rel -like 'node_modules\*' -or $rel -like 'node_modules/*') {
            continue
        }
        Copy-FileEnsuringDir -Src $bf.FullName -Dst (Join-Path $TargetRoot $rel)
    }

    if ($ReloadService) {
        try {
            $cli = Resolve-OpenCodeCli
            $r = Invoke-OpenCodeCaptured -CliPath $cli -Arguments @('reload') -TimeoutSeconds 20
            Write-Host "[INFO] opencode reload exited $($r.ExitCode)"
        } catch {
            Write-Host "[WARN] Reload failed: $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }

    Write-Host "[PASS] Rollback completed into '$TargetRoot' (service.json and node_modules/ preserved)." -ForegroundColor Green
    exit 0
}

# --- Deploy Mode ---
Write-Host "=== VALIDATING SOURCE TREE BEFORE DEPLOY ($SourceRoot) ===" -ForegroundColor Cyan
$missingManaged = @($managedFiles | Where-Object { -not (Test-Path (Join-Path $SourceRoot $_)) })
if ($missingManaged.Count -gt 0) {
    Write-Host ("[FAIL] Managed source file(s) missing before deploy: " + ($missingManaged -join ', ')) -ForegroundColor Red
    exit 1
}

$hcPath = Join-Path $SourceRoot 'workflow\health-check.ps1'
$hcArgs = $psBaseArgs + @('-File', $hcPath, '-ConfigRoot', $SourceRoot)
if ($OfflineCatalogOnly) { $hcArgs += '-OfflineCatalogOnly' }
if ($AllowDisconnectedProviders) { $hcArgs += '-AllowDisconnectedProviders' }
& $psExe @hcArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host '[FAIL] Source health-check failed. Aborting deployment before touching target or backup.' -ForegroundColor Red
    exit 1
}

if ($WhatIf) {
    Write-Host ''
    Write-Host "=== DEPLOY DRY-RUN (-WhatIf) ===" -ForegroundColor Cyan
    Write-Host "SourceRoot : $SourceRoot"
    Write-Host "TargetRoot : $TargetRoot"
    Write-Host "BackupRoot : $BackupRoot"
    Write-Host "Preserve   : service.json, node_modules/, telemetry/, *.log, *.jsonl, *.state.json, bun.lock, package-lock.json"
    Write-Host "CopyCount  : $($managedFiles.Count) files"
    Write-Host "RemoveV1   : $($v1ObsoleteFiles -join ', ')"
    Write-Host '[PASS] Dry-run complete. Zero files modified.' -ForegroundColor Green
    exit 0
}

if (-not (Test-Path $TargetRoot)) {
    New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null
}

# Create external timestamped backup before mutating TargetRoot
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backupDir = Join-Path $BackupRoot "backup-$stamp"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

$backupCandidates = @($managedFiles + $v1ObsoleteFiles + @('plugins\free-model-router.ts') | Select-Object -Unique)
$backedUpCount = 0
foreach ($rel in $backupCandidates) {
    $existing = Join-Path $TargetRoot $rel
    if (Test-Path $existing) {
        Copy-FileEnsuringDir -Src $existing -Dst (Join-Path $backupDir $rel)
        $backedUpCount++
    }
}
Write-Host "[PASS] Created backup snapshot '$backupDir' ($backedUpCount existing files archived; service.json & node_modules/ untouched in place)." -ForegroundColor Green

# Remove obsolete v1 files in target
foreach ($rel in $v1ObsoleteFiles) {
    $oldPath = Join-Path $TargetRoot $rel
    if (Test-Path $oldPath) {
        Remove-Item -Path $oldPath -Force
        Write-Host "[INFO] Removed obsolete v1 file: $rel"
    }
}
$pluginsDir = Join-Path $TargetRoot 'plugins'
if ((Test-Path $pluginsDir) -and (@(Get-ChildItem -Path $pluginsDir -Force)).Count -eq 0) {
    Remove-Item -Path $pluginsDir -Force
}

# Copy validated v2 files into TargetRoot
foreach ($rel in $managedFiles) {
    $src = Join-Path $SourceRoot $rel
    if (-not (Test-Path $src)) {
        Write-Host "[FAIL] Expected source file missing: $src" -ForegroundColor Red
        exit 1
    }
    Copy-FileEnsuringDir -Src $src -Dst (Join-Path $TargetRoot $rel)
}
Write-Host "[PASS] Deployed $($managedFiles.Count) v2 files to '$TargetRoot'." -ForegroundColor Green

if (Test-Path (Join-Path $SourceRoot '.git')) {
    $srcMeta = [ordered]@{
        sourceRoot = $SourceRoot
        updatedAt  = (Get-Date).ToUniversalTime().ToString('o')
    } | ConvertTo-Json -Depth 3
    Write-Utf8NoBom -Path (Join-Path $TargetRoot 'factory-source-repo.state.json') -Content ($srcMeta + "`n")
}

if ($IncludeGeminiSkills) {
    $effectiveHome = Initialize-OpenCodeEnv -TargetConfigRoot $TargetRoot
    $geminiSkillsRoot = Join-Path $effectiveHome '.gemini\config\skills'
    $targetSkillsDir = Join-Path $TargetRoot 'skills'
    $curatedBridge = @(
        'karpathy-skills', 'ponytail', 'archify', 'graphify', 'understand-anything',
        'playwright-skill', 'awesome-design-md', 'diagram-design', 'humanizer', 'rtk',
        'cloudflare-security-audit', 'caveman', 'design-hillclimb', 'anthropic-hillclimb'
    )
    if (Test-Path $geminiSkillsRoot) {
        $mirrored = 0
        foreach ($gName in $curatedBridge) {
            $srcSkillDir = Join-Path $geminiSkillsRoot $gName
            $srcSkillMd = Join-Path $srcSkillDir 'SKILL.md'
            $dstDir = Join-Path $targetSkillsDir $gName
            $dstSkillMd = Join-Path $dstDir 'SKILL.md'
            if (Test-Path $srcSkillMd) {
                $gMeta = Get-SkillFrontmatterMetadata -SkillFilePath $srcSkillMd
                if ($gMeta.Valid -and -not (Test-DormantLocalSkill -SkillName $gMeta.Name -FolderName $gName)) {
                    $didCopy = $false
                    if (-not (Test-Path $dstSkillMd)) {
                        Copy-FileEnsuringDir -Src $srcSkillMd -Dst $dstSkillMd
                        $didCopy = $true
                    }
                    foreach ($companion in @('scripts', 'references', 'assets')) {
                        $cSrc = Join-Path $srcSkillDir $companion
                        $cDst = Join-Path $dstDir $companion
                        if ((Test-Path $cSrc) -and -not (Test-Path $cDst)) {
                            New-Item -ItemType Directory -Path $cDst -Force | Out-Null
                            Copy-Item -Path (Join-Path $cSrc '*') -Destination $cDst -Recurse -Force
                            $didCopy = $true
                        }
                    }
                    if ($didCopy) { $mirrored++ }
                }
            }
        }
        Write-Host "[PASS] Gemini Skill Bridge mirrored $mirrored curated skill(s) into '$targetSkillsDir'." -ForegroundColor Green
    }
}

# Dynamic Skill Auto-Discovery (injects into deployed AGENTS.md only; repo AGENTS.md stays untouched)
if (-not $SkillScanRoots) {
    $effectiveHomeBridge = Initialize-OpenCodeEnv -TargetConfigRoot $TargetRoot
    $targetSkillsDirBridge = Join-Path $TargetRoot 'skills'
    $linkedBridgeCount = 0
    if (Test-Path $targetSkillsDirBridge) {
        $bridgeSources = @(
            (Join-Path $effectiveHomeBridge '.agents\skills'),
            (Join-Path $effectiveHomeBridge '.claude\skills')
        )
        $bundledBridgeSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        foreach ($bn in @('concise-output', 'systematic-debugging', 'strict-verification', 'arabic-web-design-media', 'caveman-mode', 'private-mode', 'grilling', 'clean-code-guard', 'test-guard', 'docs-guard', 'ponytail', 'anthropic-hillclimb', 'design-hillclimb', 'rtk', 'caveman', 'graphify', 'superpowers')) {
            [void]$bundledBridgeSet.Add($bn)
        }
        $curatedBridgeIds = @(
            'ui-ux-pro-max', 'impeccable', 'frontend-design', 'taste-skill', 'diagram-design',
            'design-hillclimb', 'anthropic-hillclimb', 'web-design-guidelines', 'react-best-practices',
            'composition-patterns', 'test-driven-development', 'karpathy-skills', 'caveman',
            'brainstorming', 'archify', 'graphify', 'understand-anything', 'playwright-skill',
            'awesome-design-md', 'humanizer', 'rtk', 'cloudflare-security-audit'
        )
        foreach ($cid in $curatedBridgeIds) {
            if ($bundledBridgeSet.Contains($cid)) { continue }
            $dstSkillDir = Join-Path $targetSkillsDirBridge $cid
            if (Test-Path (Join-Path $dstSkillDir 'SKILL.md')) { continue }
            foreach ($bSrcRoot in $bridgeSources) {
                $srcSkillDir = Join-Path $bSrcRoot $cid
                $srcSkillMd = Join-Path $srcSkillDir 'SKILL.md'
                if (-not (Test-Path $srcSkillMd)) { continue }
                $bMeta = Get-SkillFrontmatterMetadata -SkillFilePath $srcSkillMd
                if (-not $bMeta.Valid -or (Test-DormantLocalSkill -SkillName $bMeta.Name -FolderName $cid)) { continue }
                if (Test-Path $dstSkillDir) { break }
                $linkedOk = $false
                if ($env:OS -eq 'Windows_NT') {
                    cmd /c "mklink /J `"$dstSkillDir`" `"$srcSkillDir`"" 2>$null | Out-Null
                    if ($LASTEXITCODE -eq 0 -and (Test-Path (Join-Path $dstSkillDir 'SKILL.md'))) {
                        $linkedOk = $true
                    }
                }
                if (-not $linkedOk) {
                    New-Item -ItemType Directory -Path $dstSkillDir -Force | Out-Null
                    Copy-Item -Path (Join-Path $srcSkillDir '*') -Destination $dstSkillDir -Recurse -Force
                }
                $linkedBridgeCount++
                break
            }
        }
    }
    if ($linkedBridgeCount -gt 0) {
        Write-Host "[PASS] Cross-Root Skill Bridge: linked $linkedBridgeCount existing local skill(s) without re-downloading." -ForegroundColor Green
    }
}
if ($SkillScanRoots -and $SkillScanRoots.Count -gt 0) {
    $disc = Get-DiscoveredLocalSkills -TargetRoot $TargetRoot -SkillScanRoots $SkillScanRoots
} else {
    $disc = Get-DiscoveredLocalSkills -TargetRoot $TargetRoot
}
Update-DeployedAgentsMdWithLocalSkills -AgentsMdPath (Join-Path $TargetRoot 'AGENTS.md') -Discovery $disc
Write-Host "[PASS] Dynamic Skill Auto-Discovery: injected $($disc.ActiveSkills.Count) local skill(s) into deployed AGENTS.md (ignored $($disc.DormantNames.Count) dormant skill(s))." -ForegroundColor Green

# Post-deploy health check on target
$targetHc = Join-Path $TargetRoot 'workflow\health-check.ps1'
$targetHcArgs = $psBaseArgs + @('-File', $targetHc, '-ConfigRoot', $TargetRoot)
if ($OfflineCatalogOnly) { $targetHcArgs += '-OfflineCatalogOnly' }
if ($AllowDisconnectedProviders) { $targetHcArgs += '-AllowDisconnectedProviders' }
& $psExe @targetHcArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FAIL] Post-deploy health check failed on '$TargetRoot'. You can restore via: .\workflow\deploy.ps1 -Rollback '$backupDir'" -ForegroundColor Red
    exit 1
}

if ($ReloadService) {
    $cli = Resolve-OpenCodeCli
    if (-not $OfflineCatalogOnly) {
        $dcpCacheDir = Join-Path (Get-OpenCodeHomeDir) '.cache\opencode\npm\opencode-dcp@latest'
        $hasDcp = (Test-Path $dcpCacheDir) -and (@(Get-ChildItem -Path $dcpCacheDir -Filter '.staging-*' -ErrorAction SilentlyContinue)).Count -eq 0
        if (-not $hasDcp) {
            Write-Host '[INFO] Installing opencode-dcp plugin cache...'
            [void](Invoke-OpenCodeCaptured -CliPath $cli -Arguments @('plugin', 'add', 'opencode-dcp') -WorkingDirectory $TargetRoot -TimeoutSeconds 110)
        }
    }
    $reloadRes = Invoke-OpenCodeCaptured -CliPath $cli -Arguments @('reload') -WorkingDirectory $TargetRoot -TimeoutSeconds 20
    if ($reloadRes.TimedOut -or $reloadRes.ExitCode -ne 0) {
        Write-Host "[WARN] OpenCode reload returned exit=$($reloadRes.ExitCode) timedOut=$($reloadRes.TimedOut): $($reloadRes.StdErr)" -ForegroundColor Yellow
    } else {
        Write-Host "[PASS] OpenCode background service reloaded cleanly ($($reloadRes.ElapsedMs)ms)." -ForegroundColor Green
    }
}

Write-Host "[PASS] Deployment verified. Rollback snapshot: $backupDir" -ForegroundColor Green
exit 0

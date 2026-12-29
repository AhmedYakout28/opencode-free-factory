<#
.SYNOPSIS
    Optional curated community skills installer for OpenCode Free Factory v2.2.
    Installs verified high-signal community skills into ~/.config/opencode/skills/
    using git sparse-checkout (or raw SKILL.md fallback) without pulling repo bloat.
#>

param(
    [string]$TargetSkillsRoot,
    [string[]]$ExistingSkillRoots,
    [string[]]$Skills,
    [ValidateSet('All', 'CoreQuality', 'PlanningArch', 'DesignUI', 'ReactWeb', 'QADocs', 'Capability')]
    [string[]]$Pack,
    [switch]$Force,
    [switch]$List,
    [switch]$WhatIf,
    [switch]$SkillMdOnly,
    [string]$GitBaseUrl = 'https://github.com',
    [string]$RawBaseUrl = 'https://raw.githubusercontent.com'
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv)

if (-not $TargetSkillsRoot) {
    $TargetSkillsRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode\skills'
}
if (-not $ExistingSkillRoots -or $ExistingSkillRoots.Count -eq 0) {
    $homeForExisting = Get-OpenCodeHomeDir
    $ExistingSkillRoots = @(
        (Join-Path $homeForExisting '.config\opencode\skills'),
        (Join-Path $homeForExisting '.agents\skills'),
        (Join-Path $homeForExisting '.claude\skills'),
        (Join-Path $homeForExisting '.gemini\config\skills'),
        (Join-Path $homeForExisting '.gemini\config\plugins\obsidian\skills'),
        (Join-Path $homeForExisting '.gemini\config\plugins\context7\skills'),
        (Join-Path (Split-Path -Parent $PSScriptRoot) 'skills')
    )
}

$bundledProtected = @('concise-output', 'systematic-debugging', 'strict-verification', 'arabic-web-design-media', 'caveman-mode')

$catalog = @(
    [pscustomobject]@{
        Id       = 'ui-ux-pro-max'
        Name     = 'ui-ux-pro-max'
        Repo     = 'nextlevelbuilder/ui-ux-pro-max-skill'
        Branch   = 'main'
        Subpath  = '.claude/skills/ui-ux-pro-max'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Design intelligence: 80 styles, 194 palettes, 74 font pairings, 141 UX rules'
    },
    [pscustomobject]@{
        Id       = 'impeccable'
        Name     = 'impeccable'
        Repo     = 'pbakaus/impeccable'
        Branch   = 'main'
        Subpath  = '.opencode/skills/impeccable'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Native OpenCode design vocabulary, critique, polish, and anti-slop craft'
    },
    [pscustomobject]@{
        Id       = 'frontend-design'
        Name     = 'frontend-design'
        Repo     = 'anthropics/skills'
        Branch   = 'main'
        Subpath  = 'skills/frontend-design'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Distinctive intentional aesthetic direction and typography'
    },
    [pscustomobject]@{
        Id       = 'taste-skill'
        Name     = 'design-taste-frontend'
        Repo     = 'Leonxlnx/taste-skill'
        Branch   = 'main'
        Subpath  = 'skills/taste-skill'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Anti-slop art direction and layout taste (frontmatter name: design-taste-frontend)'
    },
    [pscustomobject]@{
        Id       = 'diagram-design'
        Name     = 'diagram-design'
        Repo     = 'cathrynlavery/diagram-design'
        Branch   = 'main'
        Subpath  = 'skills/diagram-design'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Crisp editorial HTML + SVG architecture and flow diagrams'
    },
    [pscustomobject]@{
        Id       = 'design-hillclimb'
        Name     = 'design-hillclimb'
        Repo     = 'amElnagdy/design-hillclimb'
        Branch   = 'main'
        Subpath  = 'skills/design-hillclimb'
        Pack     = 'DesignUI'
        Category = 'Design'
        Note     = 'Iterative UI screenshot council hill-climbing (revert on loss; use free judges)'
    },
    [pscustomobject]@{
        Id       = 'web-design-guidelines'
        Name     = 'web-design-guidelines'
        Repo     = 'vercel-labs/agent-skills'
        Branch   = 'main'
        Subpath  = 'skills/web-design-guidelines'
        Pack     = 'ReactWeb'
        Category = 'React/Web'
        Note     = 'Vercel Web Interface Guidelines UI and accessibility audit'
    },
    [pscustomobject]@{
        Id       = 'react-best-practices'
        Name     = 'vercel-react-best-practices'
        Repo     = 'vercel-labs/agent-skills'
        Branch   = 'main'
        Subpath  = 'skills/react-best-practices'
        Pack     = 'ReactWeb'
        Category = 'React/Web'
        Note     = '70 React and Next.js performance optimization rules'
    },
    [pscustomobject]@{
        Id       = 'composition-patterns'
        Name     = 'vercel-composition-patterns'
        Repo     = 'vercel-labs/agent-skills'
        Branch   = 'main'
        Subpath  = 'skills/composition-patterns'
        Pack     = 'ReactWeb'
        Category = 'React/Web'
        Note     = 'Scalable React component composition and React 19 patterns'
    },
    [pscustomobject]@{
        Id       = 'test-driven-development'
        Name     = 'test-driven-development'
        Repo     = 'obra/superpowers'
        Branch   = 'main'
        Subpath  = 'skills/test-driven-development'
        Pack     = 'CoreQuality'
        Category = 'Engineering'
        Note     = 'Red-Green-Refactor TDD discipline before implementation'
    },
    [pscustomobject]@{
        Id       = 'karpathy-skills'
        Name     = 'karpathy-guidelines'
        Repo     = 'forrestchang/andrej-karpathy-skills'
        Branch   = 'main'
        Subpath  = 'skills/karpathy-guidelines'
        Pack     = 'CoreQuality'
        Category = 'Engineering'
        Note     = 'Simplicity first, surgical minimal diffs, goal-driven verification'
    },
    [pscustomobject]@{
        Id       = 'ponytail'
        Name     = 'ponytail'
        Repo     = 'DietrichGebert/ponytail'
        Branch   = 'main'
        Subpath  = 'skills/ponytail'
        Pack     = 'CoreQuality'
        Category = 'Engineering'
        Note     = 'YAGNI discipline: smallest complete change, zero bloat'
    },
    [pscustomobject]@{
        Id       = 'caveman'
        Name     = 'caveman'
        Repo     = 'JuliusBrussee/caveman'
        Branch   = 'main'
        Subpath  = 'skills/caveman'
        Pack     = 'CoreQuality'
        Category = 'Efficiency'
        Note     = 'Ultra-terse output mode saving ~65% output tokens'
    },
    [pscustomobject]@{
        Id       = 'brainstorming'
        Name     = 'brainstorming'
        Repo     = 'obra/superpowers'
        Branch   = 'main'
        Subpath  = 'skills/brainstorming'
        Pack     = 'PlanningArch'
        Category = 'Planning'
        Note     = 'Requirement discovery and creative design alignment before coding'
    },
    [pscustomobject]@{
        Id       = 'grilling'
        Name     = 'grilling'
        Repo     = 'mattpocock/skills'
        Branch   = 'main'
        Subpath  = 'skills/productivity/grilling'
        Pack     = 'PlanningArch'
        Category = 'Planning'
        Note     = 'Design-tree interview to resolve requirements and trade-offs'
    },
    [pscustomobject]@{
        Id       = 'archify'
        Name     = 'archify'
        Repo     = 'tt-a1i/archify'
        Branch   = 'main'
        Subpath  = 'archify'
        Pack     = 'PlanningArch'
        Category = 'Architecture'
        Note     = 'Codebase architecture diagnosis and visual walkthroughs'
    },
    [pscustomobject]@{
        Id       = 'graphify'
        Name     = 'graphify'
        Repo     = 'Graphify-Labs/graphify'
        Branch   = 'v8'
        Subpath  = 'skills/graphify'
        Pack     = 'PlanningArch'
        Category = 'Architecture'
        Note     = 'AST knowledge graph mapping before broad raw file scans'
    },
    [pscustomobject]@{
        Id         = 'playwright-skill'
        Name       = 'playwright-skill'
        Repo       = 'lackeyjb/playwright-skill'
        Branch     = 'main'
        Subpath    = 'skills/playwright-skill'
        Pack       = 'QADocs'
        AliasPacks = @('Capability')
        Category   = 'QA'
        Note       = 'Browser E2E automation beyond smoke checks (also in Capability pack)'
    },
    [pscustomobject]@{
        Id       = 'clean-code-guard'
        Name     = 'clean-code-guard'
        Repo     = 'amElnagdy/guard-skills'
        Branch   = 'main'
        Subpath  = 'skills/clean-code-guard'
        Pack     = 'CoreQuality'
        Category = 'Audit'
        Note     = 'On-Demand for auditor: Clean Code, SOLID, DRY, KISS, YAGNI & AI failure-mode checks'
    },
    [pscustomobject]@{
        Id       = 'test-guard'
        Name     = 'test-guard'
        Repo     = 'amElnagdy/guard-skills'
        Branch   = 'main'
        Subpath  = 'skills/test-guard'
        Pack     = 'CoreQuality'
        Category = 'Audit'
        Note     = 'On-Demand for auditor: Behavioral test quality gate preventing bloated or tautological tests'
    },
    [pscustomobject]@{
        Id       = 'docs-guard'
        Name     = 'docs-guard'
        Repo     = 'amElnagdy/guard-skills'
        Branch   = 'main'
        Subpath  = 'skills/docs-guard'
        Pack     = 'QADocs'
        Category = 'Audit'
        Note     = 'On-Demand for auditor: Verifies doc claims, symbols, flags, and samples against real code'
    },
    [pscustomobject]@{
        Id       = 'humanizer'
        Name     = 'humanizer'
        Repo     = 'blader/humanizer'
        Branch   = 'main'
        Subpath  = 'skills/humanizer'
        Pack     = 'QADocs'
        Category = 'Docs'
        Note     = 'Removes AI writing cliches and filler from docs and copy'
    },
    [pscustomobject]@{
        Id       = 'agent-reach'
        Name     = 'agent-reach'
        Repo     = 'Panniantong/Agent-Reach'
        Branch   = 'main'
        Subpath  = 'agent_reach/skill'
        Pack     = 'Capability'
        Category = 'Research'
        Note     = 'On-Demand: $0 web, X/Twitter, Reddit, YouTube, GitHub & RSS search CLI'
    },
    [pscustomobject]@{
        Id       = 'defuddle'
        Name     = 'defuddle'
        Repo     = 'kepano/obsidian-skills'
        Branch   = 'main'
        Subpath  = 'skills/defuddle'
        Pack     = 'Capability'
        Category = 'Research'
        Note     = 'On-Demand: Clean HTML-to-Markdown extraction via Defuddle CLI'
    },
    [pscustomobject]@{
        Id       = 'context7-mcp'
        Name     = 'context7-mcp'
        Repo     = 'upstash/context7'
        Branch   = 'master'
        Subpath  = 'skills/context7-mcp'
        Pack     = 'Capability'
        Category = 'Docs'
        Note     = 'On-Demand: Live library & framework documentation lookup via Context7'
    },
    [pscustomobject]@{
        Id       = 'context-mode'
        Name     = 'context-mode'
        Repo     = 'mksglu/context-mode'
        Branch   = 'main'
        Subpath  = 'skills/context-mode'
        Pack     = 'Capability'
        Category = 'Efficiency'
        Note     = 'On-Demand: Sandbox execution and indexed search for bulky logs/JSON'
    }
)

$selected = @($catalog)
if ($Pack -and $Pack.Count -gt 0 -and -not ($Pack -contains 'All')) {
    $packSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($p in $Pack) {
        if (-not [string]::IsNullOrWhiteSpace($p)) { [void]$packSet.Add($p.Trim()) }
    }
    $selected = @($selected | Where-Object {
        $packSet.Contains($_.Pack) -or (
            $_.PSObject.Properties['AliasPacks'] -and
            @($_.AliasPacks | Where-Object { $packSet.Contains($_) }).Count -gt 0
        )
    })
}

if ($List) {
    $listTarget = if ($Pack -and $Pack.Count -gt 0 -and -not ($Pack -contains 'All')) { $selected } else { $catalog }
    Write-Host "=== CURATED COMMUNITY SKILLS CATALOG ($($listTarget.Count) VERIFIED SKILLS / 6 PACKS) ===" -ForegroundColor Cyan
    Write-Host ("{0,-24} | {1,-13} | {2,-36} | {3}" -f 'Folder Id', 'Pack', 'GitHub Repo', 'Notes')
    Write-Host ('-' * 116)
    foreach ($item in $listTarget) {
        Write-Host ("{0,-24} | {1,-13} | {2,-36} | {3}" -f $item.Id, $item.Pack, $item.Repo, $item.Note)
    }
    exit 0
}

if ($Skills -and $Skills.Count -gt 0) {
    $filterSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($s in $Skills) {
        if (-not [string]::IsNullOrWhiteSpace($s)) { [void]$filterSet.Add($s.Trim()) }
    }
    $selected = @($selected | Where-Object { $filterSet.Contains($_.Id) -or $filterSet.Contains($_.Name) })
    if ($selected.Count -eq 0) {
        Write-Host ("[FAIL] No curated skills matched: " + ($Skills -join ', ')) -ForegroundColor Red
        exit 1
    }
}

if ($WhatIf) {
    Write-Host '=== COMMUNITY SKILLS INSTALL DRY-RUN (-WhatIf) ===' -ForegroundColor Cyan
    Write-Host "TargetSkillsRoot : $TargetSkillsRoot"
    Write-Host "Mode             : $(if ($SkillMdOnly) { 'SkillMdOnly (raw HTTPS)' } else { 'Git sparse-checkout (with raw fallback)' })"
    Write-Host "ForceOverwrite   : $([bool]$Force)"
    foreach ($item in $selected) {
        Write-Host ("  [WHATIF] {0} <- https://github.com/{1} ({2})" -f $item.Id, $item.Repo, $item.Subpath)
    }
    Write-Host '[PASS] Dry-run complete. Zero files written.' -ForegroundColor Green
    exit 0
}

if (-not (Test-Path $TargetSkillsRoot)) {
    New-Item -ItemType Directory -Path $TargetSkillsRoot -Force | Out-Null
}

$gitCmd = Get-Command git -ErrorAction SilentlyContinue
$useGitSparse = (-not $SkillMdOnly) -and ($null -ne $gitCmd)

$uid = [guid]::NewGuid().ToString('N')
$tempWork = Join-Path $env:TEMP "ocf-comm-skills-$uid"
$installedCount = 0
$linkedCount = 0
$skippedCount = 0
$failedCount = 0

function Install-SkillViaRawFallback {
    param(
        [Parameter(Mandatory = $true)]$SkillItem,
        [Parameter(Mandatory = $true)][string]$DestDir,
        [Parameter(Mandatory = $true)][string]$RawBase
    )
    if (-not (Test-Path $DestDir)) {
        New-Item -ItemType Directory -Path $DestDir -Force | Out-Null
    }
    $cleanRawBase = $RawBase.TrimEnd('/')
    $rawUrl = "$cleanRawBase/$($SkillItem.Repo)/$($SkillItem.Branch)/$($SkillItem.Subpath)/SKILL.md"
    $destMd = Join-Path $DestDir 'SKILL.md'
    if ($rawUrl -match '^(?i)file://') {
        $localSrc = ([System.Uri]$rawUrl).LocalPath
        if (-not (Test-Path $localSrc)) {
            throw "Local raw file not found: $localSrc"
        }
        $body = [System.IO.File]::ReadAllText($localSrc, [System.Text.Encoding]::UTF8)
    } else {
        $resp = Invoke-WebRequest -Uri $rawUrl -Headers @{ 'User-Agent' = 'opencode-free-factory' } -TimeoutSec 25 -UseBasicParsing
        $body = if ($resp.Content -is [byte[]]) {
            [System.Text.Encoding]::UTF8.GetString($resp.Content)
        } else {
            [string]$resp.Content
        }
    }
    Write-Utf8NoBom -Path $destMd -Content $body
}

try {
    $toProcess = [System.Collections.Generic.List[object]]::new()
    foreach ($item in $selected) {
        if ($bundledProtected -contains $item.Id) {
            Write-Host "[SKIP] Protected bundled Tier-S skill '$($item.Id)' left untouched." -ForegroundColor Yellow
            $skippedCount++
            continue
        }
        $destDir = Join-Path $TargetSkillsRoot $item.Id
        $destMd = Join-Path $destDir 'SKILL.md'
        if ((Test-Path $destMd) -and -not $Force) {
            $meta = Get-SkillFrontmatterMetadata -SkillFilePath $destMd
            if ($meta.Valid) {
                Write-Host "[SKIP] $($item.Id) already installed and valid (pass -Force to overwrite)." -ForegroundColor Gray
                $skippedCount++
                continue
            }
        }
        if (-not $Force) {
            $normTargetRoot = [System.IO.Path]::GetFullPath($TargetSkillsRoot).TrimEnd('\', '/')
            $foundExistingDir = $null
            foreach ($exRoot in $ExistingSkillRoots) {
                if ([string]::IsNullOrWhiteSpace($exRoot) -or -not (Test-Path $exRoot)) { continue }
                $normExRoot = [System.IO.Path]::GetFullPath($exRoot).TrimEnd('\', '/')
                if ($normExRoot -ieq $normTargetRoot) { continue }
                foreach ($candName in @($item.Id, $item.Name) | Select-Object -Unique) {
                    $candDir = Join-Path $normExRoot $candName
                    $candMd = Join-Path $candDir 'SKILL.md'
                    if (Test-Path $candMd) {
                        $candMeta = Get-SkillFrontmatterMetadata -SkillFilePath $candMd
                        if ($candMeta.Valid -and ($candMeta.Name -ieq $item.Name -or $candMeta.Name -ieq $item.Id)) {
                            $foundExistingDir = $candDir
                            break
                        }
                    }
                }
                if ($foundExistingDir) { break }
            }
            if ($foundExistingDir) {
                if (Test-Path $destDir) {
                    Write-Host "[SKIP] Destination '$destDir' already exists without -Force; leaving existing files untouched." -ForegroundColor Yellow
                    $skippedCount++
                    continue
                }
                $linkedOk = $false
                if ($env:OS -eq 'Windows_NT') {
                    cmd /c "mklink /J `"$destDir`" `"$foundExistingDir`"" 2>$null | Out-Null
                    if ($LASTEXITCODE -eq 0 -and (Test-Path $destMd)) {
                        $linkedOk = $true
                    }
                }
                if (-not $linkedOk) {
                    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                    Copy-Item -Path (Join-Path $foundExistingDir '*') -Destination $destDir -Recurse -Force
                }
                Write-Host "[LINKED] $($item.Id) reused from '$foundExistingDir' (zero re-download)." -ForegroundColor Cyan
                $linkedCount++
                continue
            }
        }
        $toProcess.Add($item)
    }

    if ($toProcess.Count -gt 0) {
        New-Item -ItemType Directory -Path $tempWork -Force | Out-Null
        $groups = @($toProcess | Group-Object -Property Repo)
        $repoIdx = 0

        foreach ($grp in $groups) {
            $repoIdx++
            $repoName = $grp.Name
            $repoBranch = $grp.Group[0].Branch
            $cloneOk = $false
            $cloneDir = Join-Path $tempWork ("repo-$repoIdx")

            if ($useGitSparse) {
                $subpaths = @($grp.Group | ForEach-Object { $_.Subpath })
                $cleanGitBase = $GitBaseUrl.TrimEnd('/')
                $repoUrl = "$cleanGitBase/$repoName.git"
                Write-Host "[INFO] Fetching $repoName ($($subpaths.Count) skill(s)) via git sparse-checkout..." -ForegroundColor Cyan
                $prevErrPref = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try {
                    $null = (& $gitCmd.Source clone --depth 1 --filter=blob:none --no-checkout --sparse --branch $repoBranch $repoUrl $cloneDir 2>&1 | Out-String)
                    $cExit = $LASTEXITCODE
                    if ($cExit -eq 0) {
                        $scArgs = @('-C', $cloneDir, 'sparse-checkout', 'set', '--cone') + $subpaths
                        $null = (& $gitCmd.Source @scArgs 2>&1 | Out-String)
                        $sExit = $LASTEXITCODE
                        if ($sExit -eq 0) {
                            $null = (& $gitCmd.Source -C $cloneDir checkout 2>&1 | Out-String)
                            if ($LASTEXITCODE -eq 0) {
                                $cloneOk = $true
                            }
                        }
                    }
                } finally {
                    $ErrorActionPreference = $prevErrPref
                }
                if (-not $cloneOk) {
                    Write-Host "[WARN] Sparse-checkout failed for $repoName; falling back to direct raw SKILL.md fetch." -ForegroundColor Yellow
                }
            }

            foreach ($item in $grp.Group) {
                $destDir = Join-Path $TargetSkillsRoot $item.Id
                $destMd = Join-Path $destDir 'SKILL.md'
                if (-not $Force -and (Test-Path $destDir)) {
                    Write-Host "[SKIP] Destination '$destDir' already exists without -Force; leaving existing files untouched." -ForegroundColor Yellow
                    $skippedCount++
                    continue
                }
                $srcRel = $item.Subpath.Replace('/', '\')
                $srcDir = Join-Path $cloneDir $srcRel
                $stageDir = Join-Path $tempWork ("stage-$($item.Id)")
                $stageMd = Join-Path $stageDir 'SKILL.md'

                try {
                    if (Test-Path $stageDir) {
                        Remove-Item -Path $stageDir -Recurse -Force
                    }

                    if ($cloneOk -and (Test-Path (Join-Path $srcDir 'SKILL.md'))) {
                        New-Item -ItemType Directory -Path $stageDir -Force | Out-Null
                        Copy-Item -Path (Join-Path $srcDir '*') -Destination $stageDir -Recurse -Force
                    } else {
                        Install-SkillViaRawFallback -SkillItem $item -DestDir $stageDir -RawBase $RawBaseUrl
                    }

                    $meta = Get-SkillFrontmatterMetadata -SkillFilePath $stageMd
                    if (-not $meta.Valid) {
                        throw "Invalid or missing YAML frontmatter in staged '$stageMd'."
                    }

                    $hadExisting = Test-Path $destDir
                    $rollbackDir = Join-Path $TargetSkillsRoot (".rollback-$($item.Id)-$uid")
                    if (Test-Path $rollbackDir) {
                        Remove-Item -Path $rollbackDir -Recurse -Force
                    }
                    if ($hadExisting) {
                        Move-Item -Path $destDir -Destination $rollbackDir -Force
                    }

                    try {
                        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                        Copy-Item -Path (Join-Path $stageDir '*') -Destination $destDir -Recurse -Force
                        if (-not (Test-Path $destMd)) {
                            throw "Missing '$destMd' after staged swap."
                        }
                        if ($hadExisting -and (Test-Path $rollbackDir)) {
                            Remove-Item -Path $rollbackDir -Recurse -Force
                        }
                    } catch {
                        if (Test-Path $destDir) {
                            Remove-Item -Path $destDir -Recurse -Force -ErrorAction SilentlyContinue
                        }
                        if ($hadExisting -and (Test-Path $rollbackDir)) {
                            Move-Item -Path $rollbackDir -Destination $destDir -Force
                        }
                        throw
                    }

                    Write-Host ("[PASS] Installed {0} (frontmatter name='{1}') -> {2}" -f $item.Id, $meta.Name, $destDir) -ForegroundColor Green
                    $installedCount++
                } catch {
                    Write-Host ("[FAIL] {0} ({1}): {2}" -f $item.Id, $item.Repo, $_.Exception.Message) -ForegroundColor Red
                    $failedCount++
                }
            }
        }
    }
} finally {
    if (Test-Path $tempWork) {
        Remove-Item -Path $tempWork -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ''
Write-Host ("SUMMARY: INSTALLED={0} LINKED={1} SKIPPED={2} FAILED={3} TARGET={4}" -f $installedCount, $linkedCount, $skippedCount, $failedCount, $TargetSkillsRoot) -ForegroundColor Cyan
if ($failedCount -gt 0) {
    exit 1
}
exit 0

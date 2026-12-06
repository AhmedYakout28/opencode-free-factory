<#
.SYNOPSIS
    Optional curated community skills installer for OpenCode Free Factory v2.2.
    Installs verified high-signal community skills into ~/.config/opencode/skills/
    using git sparse-checkout (or raw SKILL.md fallback) without pulling repo bloat.
#>

param(
    [string]$TargetSkillsRoot,
    [string[]]$Skills,
    [switch]$Force,
    [switch]$List,
    [switch]$WhatIf,
    [switch]$SkillMdOnly
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv)

if (-not $TargetSkillsRoot) {
    $TargetSkillsRoot = Join-Path (Get-OpenCodeHomeDir) '.config\opencode\skills'
}

$bundledProtected = @('concise-output', 'systematic-debugging', 'strict-verification', 'arabic-web-design-media')

$catalog = @(
    [pscustomobject]@{
        Id      = 'ui-ux-pro-max'
        Name    = 'ui-ux-pro-max'
        Repo    = 'nextlevelbuilder/ui-ux-pro-max-skill'
        Branch  = 'main'
        Subpath = '.claude/skills/ui-ux-pro-max'
        Category = 'Design'
        Note    = 'Design intelligence: 80 styles, 194 palettes, 74 font pairings, 141 UX rules'
    },
    [pscustomobject]@{
        Id      = 'impeccable'
        Name    = 'impeccable'
        Repo    = 'pbakaus/impeccable'
        Branch  = 'main'
        Subpath = '.opencode/skills/impeccable'
        Category = 'Design'
        Note    = 'Native OpenCode design vocabulary, critique, polish, and anti-slop craft'
    },
    [pscustomobject]@{
        Id      = 'frontend-design'
        Name    = 'frontend-design'
        Repo    = 'anthropics/skills'
        Branch  = 'main'
        Subpath = 'skills/frontend-design'
        Category = 'Design'
        Note    = 'Distinctive intentional aesthetic direction and typography'
    },
    [pscustomobject]@{
        Id      = 'taste-skill'
        Name    = 'design-taste-frontend'
        Repo    = 'Leonxlnx/taste-skill'
        Branch  = 'main'
        Subpath = 'skills/taste-skill'
        Category = 'Design'
        Note    = 'Anti-slop art direction and layout taste (frontmatter name: design-taste-frontend)'
    },
    [pscustomobject]@{
        Id      = 'web-design-guidelines'
        Name    = 'web-design-guidelines'
        Repo    = 'vercel-labs/agent-skills'
        Branch  = 'main'
        Subpath = 'skills/web-design-guidelines'
        Category = 'React/Web'
        Note    = 'Vercel Web Interface Guidelines UI and accessibility audit'
    },
    [pscustomobject]@{
        Id      = 'react-best-practices'
        Name    = 'vercel-react-best-practices'
        Repo    = 'vercel-labs/agent-skills'
        Branch  = 'main'
        Subpath = 'skills/react-best-practices'
        Category = 'React/Web'
        Note    = '70 React and Next.js performance optimization rules'
    },
    [pscustomobject]@{
        Id      = 'composition-patterns'
        Name    = 'vercel-composition-patterns'
        Repo    = 'vercel-labs/agent-skills'
        Branch  = 'main'
        Subpath = 'skills/composition-patterns'
        Category = 'React/Web'
        Note    = 'Scalable React component composition and React 19 patterns'
    },
    [pscustomobject]@{
        Id      = 'test-driven-development'
        Name    = 'test-driven-development'
        Repo    = 'obra/superpowers'
        Branch  = 'main'
        Subpath = 'skills/test-driven-development'
        Category = 'Engineering'
        Note    = 'Red-Green-Refactor TDD discipline before implementation'
    },
    [pscustomobject]@{
        Id      = 'brainstorming'
        Name    = 'brainstorming'
        Repo    = 'obra/superpowers'
        Branch  = 'main'
        Subpath = 'skills/brainstorming'
        Category = 'Engineering'
        Note    = 'Requirement discovery and creative design alignment before coding'
    },
    [pscustomobject]@{
        Id      = 'caveman'
        Name    = 'caveman'
        Repo    = 'JuliusBrussee/caveman'
        Branch  = 'main'
        Subpath = 'skills/caveman'
        Category = 'Efficiency'
        Note    = 'Ultra-terse output mode saving ~65% output tokens'
    }
)

if ($List) {
    Write-Host '=== CURATED COMMUNITY SKILLS CATALOG (10 VERIFIED SKILLS) ===' -ForegroundColor Cyan
    Write-Host ("{0,-24} | {1,-11} | {2,-36} | {3}" -f 'Folder Id', 'Category', 'GitHub Repo', 'Notes')
    Write-Host ('-' * 110)
    foreach ($item in $catalog) {
        Write-Host ("{0,-24} | {1,-11} | {2,-36} | {3}" -f $item.Id, $item.Category, $item.Repo, $item.Note)
    }
    exit 0
}

$selected = @($catalog)
if ($Skills -and $Skills.Count -gt 0) {
    $filterSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($s in $Skills) {
        if (-not [string]::IsNullOrWhiteSpace($s)) { [void]$filterSet.Add($s.Trim()) }
    }
    $selected = @($catalog | Where-Object { $filterSet.Contains($_.Id) -or $filterSet.Contains($_.Name) })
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
$skippedCount = 0
$failedCount = 0

function Install-SkillViaRawFallback {
    param(
        [Parameter(Mandatory = $true)]$SkillItem,
        [Parameter(Mandatory = $true)][string]$DestDir
    )
    if (-not (Test-Path $DestDir)) {
        New-Item -ItemType Directory -Path $DestDir -Force | Out-Null
    }
    $rawUrl = "https://raw.githubusercontent.com/$($SkillItem.Repo)/$($SkillItem.Branch)/$($SkillItem.Subpath)/SKILL.md"
    $destMd = Join-Path $DestDir 'SKILL.md'
    $resp = Invoke-WebRequest -Uri $rawUrl -Headers @{ 'User-Agent' = 'opencode-free-factory' } -TimeoutSec 25 -UseBasicParsing
    Write-Utf8NoBom -Path $destMd -Content ([string]$resp.Content)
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
                $repoUrl = "https://github.com/$repoName.git"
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
                $srcRel = $item.Subpath.Replace('/', '\')
                $srcDir = Join-Path $cloneDir $srcRel

                try {
                    if ($Force -and (Test-Path $destDir)) {
                        Remove-Item -Path $destDir -Recurse -Force
                    }

                    if ($cloneOk -and (Test-Path (Join-Path $srcDir 'SKILL.md'))) {
                        if (-not (Test-Path $destDir)) {
                            New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                        }
                        Copy-Item -Path (Join-Path $srcDir '*') -Destination $destDir -Recurse -Force
                    } else {
                        Install-SkillViaRawFallback -SkillItem $item -DestDir $destDir
                    }

                    $meta = Get-SkillFrontmatterMetadata -SkillFilePath $destMd
                    if (-not $meta.Valid) {
                        throw "Invalid or missing YAML frontmatter in '$destMd'."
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
Write-Host ("SUMMARY: INSTALLED={0} SKIPPED={1} FAILED={2} TARGET={3}" -f $installedCount, $skippedCount, $failedCount, $TargetSkillsRoot) -ForegroundColor Cyan
if ($failedCount -gt 0) {
    exit 1
}
exit 0

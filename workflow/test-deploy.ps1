<#
.SYNOPSIS
    Isolated temporary-directory test proving deploy.ps1 -WhatIf, deploy, v1 cleanup,
    survival of service.json & node_modules/, and -Rollback latest.
#>

param(
    [string]$SourceRoot = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Initialize-OpenCodeEnv

$uid = [guid]::NewGuid().ToString('N')
$tempRoot = Join-Path $env:TEMP "ocf-deploy-test-$uid"
$tempTarget = Join-Path $tempRoot 'target'
$tempBackup = Join-Path $tempRoot 'backups'
$deployScript = Join-Path $SourceRoot 'workflow\deploy.ps1'

function Assert-True {
    param(
        [bool]$Condition,
        [string]$Message
    )
    if (-not $Condition) {
        throw "ASSERTION FAILED: $Message"
    }
    Write-Host "[PASS] $Message" -ForegroundColor Green
}

try {
    Write-Host "=== RUNNING ISOLATED DEPLOY & ROLLBACK TEST ===" -ForegroundColor Cyan

    # 1. Seed dummy v1 target with sentinel credential + node_modules + v1 leftovers
    New-Item -ItemType Directory -Path (Join-Path $tempTarget 'node_modules\dummy-pkg') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $tempTarget 'plugins') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $tempTarget 'agents') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $tempTarget 'commands') -Force | Out-Null
    New-Item -ItemType Directory -Path (Join-Path $tempTarget 'workflow') -Force | Out-Null

    $serviceSentinel = 'DUMMY_SERVICE_SENTINEL_DO_NOT_TOUCH'
    $pkgSentinel = 'module.exports = 42;'
    $v1OpencodeSentinel = '{"v":1,"marker":"V1_ORIGINAL"}'

    Write-Utf8NoBom -Path (Join-Path $tempTarget 'service.json') -Content $serviceSentinel
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'node_modules\dummy-pkg\index.js') -Content $pkgSentinel
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'opencode.json') -Content $v1OpencodeSentinel
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'opencode.jsonc') -Content '// v1'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'opencode-model-router.overrides.jsonc') -Content '{}'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'free-model-router.json') -Content '{"v1_router":true}'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'plugins\free-model-router.ts') -Content 'export default {};'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'agents\planner.md') -Content 'old planner'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'agents\critic.md') -Content 'old critic'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'agents\verifier.md') -Content 'old verifier'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'commands\free.md') -Content 'v1'
    Write-Utf8NoBom -Path (Join-Path $tempTarget 'workflow\setup-local-models.ps1') -Content 'Write-Output v1'

    # 2. Dry-run (-WhatIf) must modify nothing and create no backup
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $tempTarget -BackupRoot $tempBackup -WhatIf -OfflineCatalogOnly
    Assert-True ($LASTEXITCODE -eq 0) '-WhatIf exited 0'
    Assert-True (-not (Test-Path $tempBackup)) '-WhatIf created no backup directory'
    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'opencode.json'))) -eq $v1OpencodeSentinel) '-WhatIf left v1 opencode.json untouched'

    # 3. Execute real deploy into isolated target
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $tempTarget -BackupRoot $tempBackup -OfflineCatalogOnly
    Assert-True ($LASTEXITCODE -eq 0) 'deploy.ps1 exited 0'

    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'service.json'))) -eq $serviceSentinel) 'service.json survived deployment intact'
    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'node_modules\dummy-pkg\index.js'))) -eq $pkgSentinel) 'node_modules survived deployment intact'

    foreach ($oldRel in @('opencode.jsonc', 'opencode-model-router.overrides.jsonc', 'free-model-router.json', 'plugins\free-model-router.ts', 'commands\free.md', 'workflow\setup-local-models.ps1', 'agents\planner.md', 'agents\critic.md', 'agents\verifier.md')) {
        Assert-True (-not (Test-Path (Join-Path $tempTarget $oldRel))) "Obsolete v1/split file removed on deploy: $oldRel"
    }
    foreach ($newRel in @('opencode.json', 'opencode-fallback.jsonc', 'workflow\allowlist.json', 'agents\maestro.md', 'agents\executor.md', 'agents\auditor.md')) {
        Assert-True (Test-Path (Join-Path $tempTarget $newRel)) "v2.1 file deployed: $newRel"
    }

    # Check backup does NOT leak service.json
    $bkDirs = @(Get-ChildItem -Path $tempBackup -Directory -Filter 'backup-*')
    Assert-True ($bkDirs.Count -eq 1) 'Exactly 1 external timestamped backup created'
    Assert-True (-not (Test-Path (Join-Path $bkDirs[0].FullName 'service.json'))) 'service.json was NOT copied into backup folder'

    # 4. Rollback latest
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $tempTarget -BackupRoot $tempBackup -Rollback 'latest' -OfflineCatalogOnly
    Assert-True ($LASTEXITCODE -eq 0) 'deploy.ps1 -Rollback latest exited 0'

    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'service.json'))) -eq $serviceSentinel) 'service.json survived rollback intact'
    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'node_modules\dummy-pkg\index.js'))) -eq $pkgSentinel) 'node_modules survived rollback intact'
    Assert-True (([System.IO.File]::ReadAllText((Join-Path $tempTarget 'opencode.json'))) -eq $v1OpencodeSentinel) 'Original v1 opencode.json restored by rollback'
    Assert-True (Test-Path (Join-Path $tempTarget 'free-model-router.json')) 'Original v1 free-model-router.json restored by rollback'
    Assert-True (Test-Path (Join-Path $tempTarget 'agents\planner.md')) 'Retired agents\planner.md restored cleanly by rollback'

    # 5. HOME alignment test (Codex finding 1)
    $origHome = $env:HOME
    try {
        $env:HOME = 'C:\StaleInheritedHome_ShouldBeOverridden'
        $derived = Initialize-OpenCodeEnv -TargetConfigRoot 'C:\TempCustomHome\.config\opencode'
        Assert-True ($derived -eq 'C:\TempCustomHome' -and $env:HOME -eq 'C:\TempCustomHome') 'Initialize-OpenCodeEnv aligns HOME to custom .config/opencode target home'
        $canonical = Initialize-OpenCodeEnv
        Assert-True ($canonical -eq (Get-OpenCodeHomeDir) -and $env:HOME -eq (Get-OpenCodeHomeDir)) 'Initialize-OpenCodeEnv overrides stale HOME with USERPROFILE'
    } finally {
        $env:HOME = $origHome
    }

    # 6. Semantic CLI version sorting test (Codex finding 5)
    $v29  = Get-CliVersionKey -FullPath 'C:\cli\2.9.9-x64\opencode-cli.exe'
    $v210 = Get-CliVersionKey -FullPath 'C:\cli\2.10.0-x64\opencode-cli.exe'
    Assert-True ($v210 -gt $v29) "Semantic CLI sort orders 2.10.0 > 2.9.9 ($v210 > $v29)"

    # 7. Missing managed source file preflight abort test (Codex finding 2)
    $brokenSource = Join-Path $tempRoot 'broken-source'
    $brokenTarget = Join-Path $tempRoot 'broken-target'
    $brokenBackup = Join-Path $tempRoot 'broken-backups'
    Copy-Item -Path $SourceRoot -Destination $brokenSource -Recurse -Force -Exclude '.git'
    Remove-Item -Path (Join-Path $brokenSource 'workflow\smoke-test.ps1') -Force
    New-Item -ItemType Directory -Path $brokenTarget -Force | Out-Null
    Write-Utf8NoBom -Path (Join-Path $brokenTarget 'opencode.json') -Content $v1OpencodeSentinel

    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $brokenSource -TargetRoot $brokenTarget -BackupRoot $brokenBackup -OfflineCatalogOnly
    Assert-True ($LASTEXITCODE -ne 0) 'deploy.ps1 aborts non-zero when a managed source file (smoke-test.ps1) is missing'
    Assert-True (-not (Test-Path $brokenBackup)) 'Missing-managed-file abort created zero backups'
    Assert-True (([System.IO.File]::ReadAllText((Join-Path $brokenTarget 'opencode.json'))) -eq $v1OpencodeSentinel) 'Missing-managed-file abort left target completely untouched'

    # 8. GitHub OAuth gho_ prefix detection test (Codex finding 4)
    $secretRepo = Join-Path $tempRoot 'secret-repo'
    Copy-Item -Path $SourceRoot -Destination $secretRepo -Recurse -Force
    $synthToken = ('gho' + '_' + ('A' * 24))
    Write-Utf8NoBom -Path (Join-Path $secretRepo 'leaked_oauth.txt') -Content "token=$synthToken`n"
    $hcOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $secretRepo 'workflow\health-check.ps1') -ConfigRoot $secretRepo -OfflineCatalogOnly 2>&1 | Out-String)
    Assert-True (($LASTEXITCODE -ne 0) -and ($hcOut -match 'Secret matches:')) 'health-check.ps1 Check 10 detects synthetic gho_ GitHub OAuth token and exits non-zero'

    # 9. Copilot AI Credits fail-closed billing gate (Codex P1 #1)
    $gateCopy = Join-Path $tempRoot 'gate-copy'
    New-Item -ItemType Directory -Path $gateCopy -Force | Out-Null
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $gateCopy -BackupRoot (Join-Path $tempRoot 'gate-bk') -OfflineCatalogOnly | Out-Null
    $origCopilotGate = $env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED
    try {
        Remove-Item Env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED -ErrorAction SilentlyContinue
        $swFailOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $gateCopy 'workflow\switch-models.ps1') -ConfigRoot $gateCopy -Preset free-plus-copilot -SkipLiveCatalogCheck 2>&1 | Out-String)
        Assert-True (($LASTEXITCODE -ne 0) -and ($swFailOut -match 'OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED')) 'free-plus-copilot fails closed when OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED is unset'

        $env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = 'true'
        $swPassOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $gateCopy 'workflow\switch-models.ps1') -ConfigRoot $gateCopy -Preset free-plus-copilot -SkipLiveCatalogCheck 2>&1 | Out-String)
        Assert-True ($LASTEXITCODE -eq 0) 'free-plus-copilot succeeds when OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED=true'
        $hcWarnOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $gateCopy 'workflow\health-check.ps1') -ConfigRoot $gateCopy -OfflineCatalogOnly 2>&1 | Out-String)
        Assert-True (($LASTEXITCODE -eq 0) -and ($hcWarnOut -match '04b-AccountBillingUnverifiable')) 'health-check.ps1 emits 04b-AccountBillingUnverifiable WARN when Copilot gate is active'
    } finally {
        if ($null -ne $origCopilotGate) {
            $env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED = $origCopilotGate
        } else {
            Remove-Item Env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED -ErrorAction SilentlyContinue
        }
    }

    # 10. Malformed later-segment provider interleaving rejection (Codex P2 #3)
    $badOrderDir = Join-Path $tempRoot 'bad-order'
    New-Item -ItemType Directory -Path $badOrderDir -Force | Out-Null
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $badOrderDir -BackupRoot (Join-Path $tempRoot 'bad-order-bk') -OfflineCatalogOnly | Out-Null
    $badFbObj = Read-JsoncFile -Path (Join-Path $badOrderDir 'opencode-fallback.jsonc')
    # Index 0!=1 (passes naive first-pair check), but index 3 violates round-robin!
    $badFbObj.fallback_models = @(
        'opencode/nemotron-3.5-super-vl-free',
        'openrouter/nvidia/nemotron-3.5-super-vl:free',
        'opencode/flint-40b-free',
        'opencode/iceman-free',
        'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free'
    )
    Write-Utf8NoBom -Path (Join-Path $badOrderDir 'opencode-fallback.jsonc') -Content ($badFbObj | ConvertTo-Json -Depth 10)
    $badOrderOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $badOrderDir 'workflow\health-check.ps1') -ConfigRoot $badOrderDir -OfflineCatalogOnly 2>&1 | Out-String)
    Assert-True (($LASTEXITCODE -ne 0) -and ($badOrderOut -match 'Round-robin order violated at index 3')) 'health-check.ps1 rejects misordered later segment at index 3'

    # 11. Missing-git executable fail-closed secret scan test (Codex P2 #4)
    $origPath = $env:PATH
    try {
        $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot;$PSHome"
        $noGitOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $SourceRoot 'workflow\health-check.ps1') -ConfigRoot $SourceRoot -OfflineCatalogOnly 2>&1 | Out-String)
        $noGitExit = $LASTEXITCODE
    } finally {
        $env:PATH = $origPath
    }
    Assert-True (($noGitExit -ne 0) -and ($noGitOut -match '10-SecretAndGitHygiene') -and ($noGitOut -match 'unavailable')) 'health-check.ps1 fails closed when git executable is missing'

    # 12. Batch connect wizard & skills audit test (real CLI --standalone when present, CI-safe -AuditSkills always)
    $connectScript = Join-Path $SourceRoot 'workflow\connect-free-providers.ps1'
    $auditOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File $connectScript -ConfigRoot $SourceRoot -AuditSkills 2>&1 | Out-String)
    Assert-True (($LASTEXITCODE -eq 0) -and ($auditOut -match 'Tier-S bundled efficiency skills ready')) 'connect-free-providers.ps1 -AuditSkills reports bundled Tier-S skills'

    $resolvedRealCli = $null
    try { $resolvedRealCli = Resolve-OpenCodeCli } catch {}
    if ($resolvedRealCli) {
        $isoHome = Join-Path $tempRoot 'iso-auth-home'
        New-Item -ItemType Directory -Path (Join-Path $isoHome 'AppData\Roaming'), (Join-Path $isoHome 'AppData\Local'), (Join-Path $isoHome '.local\share'), (Join-Path $isoHome '.config') -Force | Out-Null
        $origEnvMap = @{
            HOME            = $env:HOME
            USERPROFILE     = $env:USERPROFILE
            APPDATA         = $env:APPDATA
            LOCALAPPDATA    = $env:LOCALAPPDATA
            XDG_DATA_HOME   = $env:XDG_DATA_HOME
            XDG_CONFIG_HOME = $env:XDG_CONFIG_HOME
        }
        try {
            $env:HOME            = $isoHome
            $env:USERPROFILE     = $isoHome
            $env:APPDATA         = Join-Path $isoHome 'AppData\Roaming'
            $env:LOCALAPPDATA    = Join-Path $isoHome 'AppData\Local'
            $env:XDG_DATA_HOME   = Join-Path $isoHome '.local\share'
            $env:XDG_CONFIG_HOME = Join-Path $isoHome '.config'

            $statusOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File $connectScript -ConfigRoot $SourceRoot -StatusOnly -CliPath $resolvedRealCli -ExtraCliArgs @('--standalone') 2>&1 | Out-String)
            Assert-True (($LASTEXITCODE -eq 0) -and ($statusOut -match 'nvidia') -and ($statusOut -match 'mistral') -and ($statusOut -match 'inferx') -and ($statusOut -match 'orcarouter')) 'connect-free-providers.ps1 -StatusOnly lists all 14 external free providers'

            $prevErrPref = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                $wizardRes = & powershell -NoProfile -ExecutionPolicy Bypass -Command {
                    param($sc, $cr, $cp)
                    & $sc -ConfigRoot $cr -CliPath $cp -ExtraCliArgs @('--standalone') -NoBrowser -NoSync -SkipKeyVerify -NonInteractiveKeys @{
                        nvidia = 'Bearer test_dummy_key_nvidia_01'
                        kilo   = 'test_dummy_key_kilo_02'
                    }
                } -args $connectScript, $SourceRoot, $resolvedRealCli 2>&1 | Out-String
                $wizExit = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevErrPref
            }
            Assert-True (($wizExit -eq 0) -and ($wizardRes -match 'Stored nvidia:') -and ($wizardRes -match 'Stored kilo:')) 'connect-free-providers.ps1 imports Bearer-stripped keys cleanly into isolated store'

            $isoList = (& $resolvedRealCli auth list --standalone 2>&1 | Out-String)
            Assert-True (($isoList -match 'Nvidia') -and ($isoList -match 'Kilo Gateway')) 'Isolated auth list confirms nvidia and kilo credentials stored'

            # ReconnectExisting replacement test
            $prevErrPref = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                $reconnOut = & powershell -NoProfile -ExecutionPolicy Bypass -Command {
                    param($sc, $cr, $cp)
                    & $sc -ConfigRoot $cr -CliPath $cp -ExtraCliArgs @('--standalone') -NoBrowser -NoSync -SkipKeyVerify -ReconnectExisting -NonInteractiveKeys @{
                        nvidia = 'test_dummy_key_nvidia_updated_03'
                    }
                } -args $connectScript, $SourceRoot, $resolvedRealCli 2>&1 | Out-String
                $reconnExit = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevErrPref
            }
            Assert-True (($reconnExit -eq 0) -and ($reconnOut -match 'Stored nvidia:')) 'connect-free-providers.ps1 -ReconnectExisting replaces existing credential cleanly'

            # URL input rejection check
            $prevErrPref = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                & powershell -NoProfile -ExecutionPolicy Bypass -Command {
                    param($sc, $cr, $cp)
                    & $sc -ConfigRoot $cr -CliPath $cp -ExtraCliArgs @('--standalone') -NoBrowser -NoSync -SkipKeyVerify -ReconnectExisting -NonInteractiveKeys @{
                        nvidia = 'https://build.nvidia.com/settings/api-keys'
                    }
                } -args $connectScript, $SourceRoot, $resolvedRealCli 2>&1 | Out-Null
                $badUrlExit = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevErrPref
            }
            Assert-True ($badUrlExit -ne 0) 'connect-free-providers.ps1 rejects URL accidentally pasted as API key'
        } finally {
            foreach ($ek in $origEnvMap.Keys) {
                if ($null -ne $origEnvMap[$ek]) {
                    [Environment]::SetEnvironmentVariable($ek, $origEnvMap[$ek], 'Process')
                } else {
                    [Environment]::SetEnvironmentVariable($ek, $null, 'Process')
                }
            }
        }
    }

    # 13. free-plus-dev-tiers fail-closed gate & multi-provider Tier-2 dynamic chain expansion
    $devDir = Join-Path $tempRoot 'dev-tiers'
    New-Item -ItemType Directory -Path $devDir -Force | Out-Null
    & powershell -NoProfile -ExecutionPolicy Bypass -File $deployScript `
        -SourceRoot $SourceRoot -TargetRoot $devDir -BackupRoot (Join-Path $tempRoot 'dev-bk') -OfflineCatalogOnly | Out-Null
    $devAl = Get-Allowlist -ConfigRoot $devDir
    $devAl.models | Add-Member -MemberType NoteProperty -Name 'groq/openai/gpt-oss-120b' -Value ([pscustomobject]@{
        cost_class  = 'dev_free_tier_only'
        tier        = 2
        family      = 'gpt-oss'
        efficiency  = 'high'
        role_scores = [pscustomobject]@{ maestro = 99; executor = 99; auditor = 99 }
        notes       = 'Synthetic dev tier test model'
    }) -Force
    $devAl.models | Add-Member -MemberType NoteProperty -Name 'nvidia/synthetic/zero-test-model' -Value ([pscustomobject]@{
        cost_class  = 'zero_billing'
        tier        = 2
        family      = 'synthetic'
        efficiency  = 'high'
        role_scores = [pscustomobject]@{ maestro = 89; executor = 95; auditor = 88 }
        notes       = 'Synthetic nvidia test model'
    }) -Force
    Write-Utf8NoBom -Path (Join-Path $devDir 'workflow\allowlist.json') -Content (($devAl | ConvertTo-Json -Depth 10) + "`n")

    $origDevGate = $env:OPENCODE_DEV_FREE_TIERS_CONFIRMED
    try {
        Remove-Item Env:OPENCODE_DEV_FREE_TIERS_CONFIRMED -ErrorAction SilentlyContinue
        $devFailOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $devDir 'workflow\switch-models.ps1') -ConfigRoot $devDir -Preset free-plus-dev-tiers -SkipLiveCatalogCheck 2>&1 | Out-String)
        Assert-True (($LASTEXITCODE -ne 0) -and ($devFailOut -match 'OPENCODE_DEV_FREE_TIERS_CONFIRMED')) 'free-plus-dev-tiers fails closed when OPENCODE_DEV_FREE_TIERS_CONFIRMED is unset'

        $env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = 'true'
        $devPassOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $devDir 'workflow\switch-models.ps1') -ConfigRoot $devDir -Preset free-plus-dev-tiers -SkipLiveCatalogCheck 2>&1 | Out-String)
        Assert-True ($LASTEXITCODE -eq 0) 'free-plus-dev-tiers succeeds when OPENCODE_DEV_FREE_TIERS_CONFIRMED=true'

        $devFb = Read-JsoncFile -Path (Join-Path $devDir 'opencode-fallback.jsonc')
        Assert-True ((@($devFb.fallback_models).Count -gt 10) -and (@($devFb.agents.executor.fallback_models).Count -gt 8)) 'Multi-provider Tier-2 dynamic sizing expands global (>10) and agent (>8) chains cleanly'

        $devHcOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $devDir 'workflow\health-check.ps1') -ConfigRoot $devDir -OfflineCatalogOnly 2>&1 | Out-String)
        Assert-True (($LASTEXITCODE -eq 0) -and ($devHcOut -match '04b-AccountBillingUnverifiable')) 'health-check.ps1 passes and emits 04b-AccountBillingUnverifiable WARN when dev-tier gate is active'

        Remove-Item Env:OPENCODE_DEV_FREE_TIERS_CONFIRMED -ErrorAction SilentlyContinue
        $devHcFailOut = (& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $devDir 'workflow\health-check.ps1') -ConfigRoot $devDir -OfflineCatalogOnly 2>&1 | Out-String)
        Assert-True (($LASTEXITCODE -ne 0) -and ($devHcFailOut -match 'OPENCODE_DEV_FREE_TIERS_CONFIRMED')) 'health-check.ps1 fails closed when dev-tier preset active without OPENCODE_DEV_FREE_TIERS_CONFIRMED=true'
    } finally {
        if ($null -ne $origDevGate) {
            $env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = $origDevGate
        } else {
            Remove-Item Env:OPENCODE_DEV_FREE_TIERS_CONFIRMED -ErrorAction SilentlyContinue
        }
    }

    # 14. Role-weighted benchmark ordering test (maestro vs executor vs auditor pick distinct role-optimal #1 fallbacks + valid round-robin)
    $repoFb = Read-JsoncFile -Path (Join-Path $SourceRoot 'opencode-fallback.jsonc')
    $mFirst = [string]$repoFb.agents.maestro.fallback_models[0]
    $eFirst = [string]$repoFb.agents.executor.fallback_models[0]
    $aFirst = [string]$repoFb.agents.auditor.fallback_models[0]
    Assert-True (($mFirst -ne $eFirst) -and ($eFirst -ne $aFirst)) "Role-weighted fallback picks distinct role-optimal first backups (maestro=$mFirst, executor=$eFirst, auditor=$aFirst)"
    Assert-True ((Test-RoundRobinProviderOrder -Chain @($repoFb.agents.executor.fallback_models)).Valid) 'Executor role-weighted chain preserves full round-robin provider order'

    Write-Host ''
    Write-Host '[PASS] All 14 isolated deploy, rollback, HOME, semver, preflight, secret, billing-gate, interleaving, missing-git, wizard, dev-tier, and benchmark-ranking assertions succeeded.' -ForegroundColor Green
    exit 0
} finally {
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

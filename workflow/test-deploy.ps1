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

    Write-Host ''
    Write-Host '[PASS] All isolated deploy, rollback, HOME, semver, preflight, and secret assertions succeeded.' -ForegroundColor Green
    exit 0
} finally {
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

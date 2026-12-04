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

    foreach ($oldRel in @('opencode.jsonc', 'opencode-model-router.overrides.jsonc', 'free-model-router.json', 'plugins\free-model-router.ts', 'commands\free.md', 'workflow\setup-local-models.ps1')) {
        Assert-True (-not (Test-Path (Join-Path $tempTarget $oldRel))) "Obsolete v1 file removed on deploy: $oldRel"
    }
    foreach ($newRel in @('opencode.json', 'opencode-fallback.jsonc', 'workflow\allowlist.json', 'agents\critic.md')) {
        Assert-True (Test-Path (Join-Path $tempTarget $newRel)) "v2 file deployed: $newRel"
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

    Write-Host ''
    Write-Host '[PASS] All isolated deploy and rollback assertions succeeded.' -ForegroundColor Green
    exit 0
} finally {
    Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}

# Shared helpers for OpenCode Free Factory v2 (Windows PowerShell 5.1 compatible, ASCII-only)

function Get-OpenCodeHomeDir {
    if ($env:USERPROFILE -and -not [string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
        return $env:USERPROFILE
    }
    return [Environment]::GetFolderPath('UserProfile')
}

function Initialize-OpenCodeEnv {
    param(
        [string]$TargetConfigRoot
    )
    if ($TargetConfigRoot) {
        try {
            $norm = [System.IO.Path]::GetFullPath($TargetConfigRoot).TrimEnd('\', '/')
            $parent = Split-Path -Parent $norm
            $leaf = Split-Path -Leaf $norm
            if ($leaf -ieq 'opencode' -and $parent -and ((Split-Path -Leaf $parent) -ieq '.config')) {
                $derivedHome = Split-Path -Parent $parent
                if ($derivedHome) {
                    $env:HOME = $derivedHome
                    return $env:HOME
                }
            }
        } catch {}
    }

    $canonicalHome = Get-OpenCodeHomeDir
    $env:HOME = $canonicalHome
    return $env:HOME
}

function Get-CliVersionKey {
    param(
        [Parameter(Mandatory = $true)][string]$FullPath
    )
    $dirName = Split-Path -Leaf (Split-Path -Parent $FullPath)
    $m = [regex]::Match($dirName, '^(\d+(?:\.\d+){1,3})')
    if ($m.Success) {
        try {
            return [version]$m.Groups[1].Value
        } catch {}
    }
    return [version]'0.0.0'
}

function Get-Utf8NoBomEncoding {
    return (New-Object System.Text.UTF8Encoding($false))
}

function Write-Utf8NoBom {
    param(
        [Parameter(Mandatory = $true)][string]$Path,
        [Parameter(Mandatory = $true)][AllowEmptyString()][string]$Content
    )
    $parent = Split-Path -Parent $Path
    if ($parent -and -not (Test-Path $parent)) {
        New-Item -ItemType Directory -Path $parent -Force | Out-Null
    }
    [System.IO.File]::WriteAllText($Path, $Content, (Get-Utf8NoBomEncoding))
}

function Resolve-OpenCodeCli {
    $candidates = [System.Collections.Generic.List[string]]::new()

    foreach ($cmdName in @('opencode-cli.exe', 'opencode', 'opencode.exe')) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source)) {
            $candidates.Add($cmd.Source)
        }
    }

    $cliSearchRoots = @(
        (Join-Path $env:APPDATA 'rune-opencode.stable\cli'),
        (Join-Path $env:APPDATA 'ai.opencode.desktop\cli')
    )
    $foundDesktopClis = [System.Collections.Generic.List[object]]::new()
    foreach ($dRoot in $cliSearchRoots) {
        if (Test-Path $dRoot) {
            foreach ($f in @(Get-ChildItem -Path $dRoot -Filter 'opencode-cli.exe' -Recurse -File -ErrorAction SilentlyContinue)) {
                $foundDesktopClis.Add($f)
            }
        }
    }
    if ($foundDesktopClis.Count -gt 0) {
        $sortedClis = $foundDesktopClis |
            Sort-Object -Property @{ Expression = { Get-CliVersionKey -FullPath $_.FullName }; Descending = $true }, @{ Expression = { $_.FullName }; Descending = $true }
        foreach ($f in $sortedClis) {
            $candidates.Add($f.FullName)
        }
    }

    $localBin = Join-Path $env:LOCALAPPDATA 'OpenCode\opencode-cli.exe'
    if (Test-Path $localBin) {
        $candidates.Add($localBin)
    }

    foreach ($c in $candidates) {
        if (Test-Path $c) {
            return $c
        }
    }

    throw "OpenCode CLI not found. Checked PATH, '$($cliSearchRoots -join "', '")', and '$localBin'."
}

function Read-SharedTempText {
    param(
        [Parameter(Mandatory = $true)][string]$Path
    )
    if (-not (Test-Path $Path)) { return '' }
    for ($attempt = 0; $attempt -lt 6; $attempt++) {
        try {
            $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete))
            try {
                $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8, $true)
                try {
                    return $sr.ReadToEnd()
                } finally {
                    $sr.Dispose()
                }
            } finally {
                $fs.Dispose()
            }
        } catch [System.IO.IOException] {
            if ($attempt -eq 5) { return '' }
            Start-Sleep -Milliseconds 100
        }
    }
    return ''
}

function Test-FactoryRunRecovery {
    param($Session, [string]$SessionId, [string]$MessageId, [string]$ErrorType)

    # A standalone run can emit its original error after the recovery reply.
    # Only trust OpenCode's persisted sequence for this exact session and reply.
    if (-not $SessionId -or $Session.info.id -cne $SessionId -or -not $MessageId) { return $false }
    if ($ErrorType -cnotmatch '^(provider\.|compaction\.failed$)') { return $false }
    $failed = $false
    $resumed = $false
    $completed = $false
    $success = $false
    foreach ($msg in $Session.messages) {
        if ($msg.type -eq 'model-switched') { continue }
        if ($success) { return $false }
        if ($msg.type -eq 'idle') {
            if ($msg.outcome -eq 'failed') {
                $failed = $failed -or ($msg.error.type -ceq $ErrorType)
                $resumed = $completed = $false
            } elseif ($msg.outcome -eq 'succeeded' -and $completed -and -not $msg.error) {
                $success = $true
            } else { return $false }
        } elseif ($msg.type -eq 'user') {
            $resumed = $failed -and ($msg.metadata.'factory-auto-router' -is [bool]) -and $msg.metadata.'factory-auto-router'
            if (-not $resumed) { $failed = $false }
            $completed = $false
        } elseif ($msg.type -eq 'assistant') {
            $completed = $resumed -and $msg.id -ceq $MessageId -and $msg.finish -eq 'stop' -and
                $msg.time.completed -and -not $msg.error
        } elseif ($completed -or $msg.type -eq 'interrupted') { return $false }
    }
    return $success
}

function Invoke-OpenCodeCaptured {
    param(
        [Parameter(Mandatory = $true)][string]$CliPath,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [string]$WorkingDirectory = (Get-Location).Path,
        [int]$TimeoutSeconds = 45
    )

    Initialize-OpenCodeEnv
    $uid = [guid]::NewGuid().ToString('N')
    $inFile = Join-Path $env:TEMP "ocf_in_$uid.txt"
    $outFile = Join-Path $env:TEMP "ocf_out_$uid.txt"
    $errFile = Join-Path $env:TEMP "ocf_err_$uid.txt"

    try {
        Write-Utf8NoBom -Path $inFile -Content ''
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $proc = Start-Process -FilePath $CliPath `
            -ArgumentList $Arguments `
            -WorkingDirectory $WorkingDirectory `
            -RedirectStandardInput $inFile `
            -RedirectStandardOutput $outFile `
            -RedirectStandardError $errFile `
            -NoNewWindow `
            -PassThru

        # Force .NET Process to retain native handle in PS 5.1 so WaitForExit/ExitCode work reliably
        $procHandle = $proc.Handle
        $finished = $proc.WaitForExit($TimeoutSeconds * 1000)
        $sw.Stop()

        if (-not $finished) {
            try {
                & taskkill /T /F /PID $proc.Id 2>$null | Out-Null
            } catch {
                try { $proc.Kill() } catch {}
            }
            Start-Sleep -Milliseconds 100
            return [pscustomobject]@{
                TimedOut   = $true
                ExitCode   = 124
                ElapsedMs  = $sw.ElapsedMilliseconds
                StdOut     = (Read-SharedTempText -Path $outFile)
                StdErr     = (Read-SharedTempText -Path $errFile)
            }
        }

        $proc.WaitForExit()
        $stdout = Read-SharedTempText -Path $outFile
        $stderr = Read-SharedTempText -Path $errFile

        return [pscustomobject]@{
            TimedOut  = $false
            ExitCode  = $proc.ExitCode
            ElapsedMs = $sw.ElapsedMilliseconds
            StdOut    = $stdout
            StdErr    = $stderr
        }
    } finally {
        Remove-Item $inFile, $outFile, $errFile -Force -ErrorAction SilentlyContinue
    }
}

function Strip-JsoncComments {
    param(
        [Parameter(Mandatory = $true)][string]$Text
    )

    $sb = New-Object System.Text.StringBuilder($Text.Length)
    $len = $Text.Length
    $i = 0
    $inString = $false
    $escaped = $false
    $inLineComment = $false
    $inBlockComment = $false

    while ($i -lt $len) {
        $ch = $Text[$i]
        $next = if ($i + 1 -lt $len) { $Text[$i + 1] } else { [char]0 }

        if ($inLineComment) {
            if ($ch -eq "`r" -or $ch -eq "`n") {
                $inLineComment = $false
                [void]$sb.Append($ch)
            }
            $i++
            continue
        }

        if ($inBlockComment) {
            if ($ch -eq '*' -and $next -eq '/') {
                $inBlockComment = $false
                $i += 2
                continue
            }
            if ($ch -eq "`r" -or $ch -eq "`n") {
                [void]$sb.Append($ch)
            }
            $i++
            continue
        }

        if ($inString) {
            [void]$sb.Append($ch)
            if ($escaped) {
                $escaped = $false
            } elseif ($ch -eq '\') {
                $escaped = $true
            } elseif ($ch -eq '"') {
                $inString = $false
            }
            $i++
            continue
        }

        if ($ch -eq '"') {
            $inString = $true
            [void]$sb.Append($ch)
            $i++
            continue
        }

        if ($ch -eq '/' -and $next -eq '/') {
            $inLineComment = $true
            $i += 2
            continue
        }

        if ($ch -eq '/' -and $next -eq '*') {
            $inBlockComment = $true
            $i += 2
            continue
        }

        [void]$sb.Append($ch)
        $i++
    }

    return $sb.ToString()
}

function Read-JsonFile {
    param(
        [Parameter(Mandatory = $true)][string]$Path
    )
    if (-not (Test-Path $Path)) {
        throw "JSON file not found: $Path"
    }
    $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    return ($raw | ConvertFrom-Json)
}

function Read-JsoncFile {
    param(
        [Parameter(Mandatory = $true)][string]$Path
    )
    if (-not (Test-Path $Path)) {
        throw "JSONC file not found: $Path"
    }
    $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
    $stripped = Strip-JsoncComments -Text $raw
    return ($stripped | ConvertFrom-Json)
}

function Split-ModelRef {
    param(
        [Parameter(Mandatory = $true)][string]$ModelRef
    )
    $trimmed = $ModelRef.Trim()
    $slashIdx = $trimmed.IndexOf('/')
    if ($slashIdx -lt 1 -or $slashIdx -ge ($trimmed.Length - 1)) {
        throw "Invalid model reference '$ModelRef' (expected provider/model[#variant])."
    }

    $provider = $trimmed.Substring(0, $slashIdx)
    $rest = $trimmed.Substring($slashIdx + 1)
    $hashIdx = $rest.IndexOf('#')

    if ($hashIdx -ge 0) {
        $modelId = $rest.Substring(0, $hashIdx)
        $variant = $rest.Substring($hashIdx + 1)
    } else {
        $modelId = $rest
        $variant = $null
    }

    if ([string]::IsNullOrWhiteSpace($modelId)) {
        throw "Invalid model reference '$ModelRef' (empty model id)."
    }

    return [pscustomobject]@{
        Raw      = $trimmed
        BaseId   = "$provider/$modelId"
        Provider = $provider
        ModelId  = $modelId
        Variant  = if ([string]::IsNullOrWhiteSpace($variant)) { $null } else { $variant }
    }
}

function Get-Allowlist {
    param(
        [Parameter(Mandatory = $true)][string]$ConfigRoot
    )
    $allowlistPath = Join-Path $ConfigRoot 'workflow\allowlist.json'
    return (Read-JsonFile -Path $allowlistPath)
}

function Get-PresetRequiredEnvs {
    param(
        [Parameter(Mandatory = $true)]$PresetObj
    )
    $list = [System.Collections.Generic.List[string]]::new()
    if ($PresetObj.PSObject.Properties['requires_envs'] -and $PresetObj.requires_envs) {
        foreach ($ev in @($PresetObj.requires_envs)) {
            if (-not [string]::IsNullOrWhiteSpace([string]$ev)) {
                $list.Add([string]$ev)
            }
        }
    } elseif ($PresetObj.PSObject.Properties['requires_env'] -and $PresetObj.requires_env) {
        $list.Add([string]$PresetObj.requires_env)
    }
    return @($list)
}

function Test-RoundRobinProviderOrder {
    param(
        [string[]]$Chain
    )
    if (-not $Chain -or $Chain.Count -le 1) {
        return [pscustomobject]@{ Valid = $true; Reason = 'OK' }
    }

    $actual = [System.Collections.Generic.List[string]]::new()
    $providerOrder = [System.Collections.Generic.List[string]]::new()
    $remaining = @{}

    foreach ($ref in $Chain) {
        try {
            $prov = (Split-ModelRef -ModelRef $ref).Provider
        } catch {
            return [pscustomobject]@{ Valid = $false; Reason = $_.Exception.Message }
        }
        $actual.Add($prov)
        if (-not $remaining.ContainsKey($prov)) {
            $providerOrder.Add($prov)
            $remaining[$prov] = 0
        }
        $remaining[$prov] = [int]$remaining[$prov] + 1
    }

    if ($providerOrder.Count -le 1) {
        return [pscustomobject]@{ Valid = $true; Reason = 'OK' }
    }

    $expected = [System.Collections.Generic.List[string]]::new()
    while ($expected.Count -lt $actual.Count) {
        foreach ($prov in $providerOrder) {
            if ($remaining[$prov] -gt 0) {
                $expected.Add($prov)
                $remaining[$prov] = [int]$remaining[$prov] - 1
            }
        }
    }

    for ($i = 0; $i -lt $actual.Count; $i++) {
        if ($actual[$i] -ne $expected[$i]) {
            return [pscustomobject]@{
                Valid  = $false
                Reason = "Round-robin order violated at index ${i}: expected provider '$($expected[$i])' but found '$($actual[$i])'"
            }
        }
    }

    return [pscustomobject]@{ Valid = $true; Reason = 'OK' }
}

function Get-ProviderAdmission {
    param(
        [Parameter(Mandatory = $true)]$Allowlist,
        [Parameter(Mandatory = $true)][string]$Provider,
        [switch]$CheckEnv
    )

    if ([string]::IsNullOrWhiteSpace($Provider)) {
        return [pscustomobject]@{ Provider = $Provider; Status = 'Blocked'; Reason = 'empty provider id (default-deny)' }
    }
    $provNorm = $Provider.Trim().ToLowerInvariant()
    $permanentExclusions = @(
        'axforge', 'aion', 'siliconflow-cn', 'mistral', 'huggingface',
        'ollama-cloud', 'cerebras', 'github-models', 'agy', 'kiro',
        't3-web', 'logfare', 'sambanova', 'modelscope', 'bothub', 'runcrate'
    )
    if ($permanentExclusions -contains $provNorm) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' is permanently excluded" }
    }

    if ($null -eq $Allowlist -or -not $Allowlist.PSObject.Properties['provider_policies'] -or -not $Allowlist.provider_policies) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "missing provider_policies for '$provNorm' (default-deny)" }
    }

    $prop = $Allowlist.provider_policies.PSObject.Properties[$provNorm]
    if (-not $prop -or $null -eq $prop.Value -or -not ($prop.Value -is [pscustomobject])) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "unknown provider '$provNorm' has no policy (default-deny)" }
    }
    $policy = $prop.Value

    foreach ($boolField in @('hard_stop_verified', 'card_required', 'billing_required')) {
        $bfProp = $policy.PSObject.Properties[$boolField]
        if (-not $bfProp -or -not ($bfProp.Value -is [bool])) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' field '$boolField' must be a strict boolean" }
        }
    }
    if ($policy.PSObject.Properties['kyc_required']) {
        if (-not ($policy.kyc_required -is [bool])) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' field 'kyc_required' must be a strict boolean" }
        }
        if ($policy.kyc_required -eq $true) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' requires KYC" }
        }
    }
    if ($policy.PSObject.Properties['retired']) {
        if (-not ($policy.retired -is [bool])) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' field 'retired' must be a strict boolean" }
        }
        if ($policy.retired -eq $true) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' is retired" }
        }
    }

    $admissionProp = $policy.PSObject.Properties['admission']
    $tosProp = $policy.PSObject.Properties['tos_policy']
    if (-not $admissionProp -or -not ($admissionProp.Value -is [string]) -or [string]::IsNullOrWhiteSpace($admissionProp.Value)) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' missing valid string 'admission' (default-deny)" }
    }
    if (-not $tosProp -or -not ($tosProp.Value -is [string]) -or [string]::IsNullOrWhiteSpace($tosProp.Value)) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' missing valid string 'tos_policy' (default-deny)" }
    }

    $admission = $admissionProp.Value.Trim().ToLowerInvariant()
    $tos = $tosProp.Value.Trim().ToLowerInvariant()
    $classification = if ($policy.PSObject.Properties['classification'] -and ($policy.classification -is [string])) { $policy.classification.Trim().ToLowerInvariant() } else { '' }

    if ($tos -eq 'avoid') {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "tos_policy=avoid for provider '$provNorm'" }
    }
    if ($admission -eq 'excluded' -or $admission -eq 'rejected') {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' is $admission (see provider_policies notes)" }
    }
    if ($classification -in @('retired', 'prepaid_or_paid', 'excluded')) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' classification '$classification' is ineligible" }
    }
    if ($policy.card_required -eq $true) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' requires a payment card" }
    }
    if ($admission -eq 'pending' -or $admission -eq 'candidate') {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Pending'; Reason = "provider '$provNorm' is ${admission}: needs live probe + hard_stop_verified before admission" }
    }
    if ($admission -ne 'admitted') {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' has unknown admission value '$admission'" }
    }
    if ($tos -ne 'allowed' -or $policy.hard_stop_verified -ne $true) {
        return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' admitted without tos_policy=allowed and hard_stop_verified=true" }
    }

    if ($policy.billing_required -eq $true) {
        $isEntitlement = ($classification -eq 'subscription_entitlement') -and
            $policy.PSObject.Properties['entitlement_only'] -and ($policy.entitlement_only -is [bool]) -and ($policy.entitlement_only -eq $true) -and
            $policy.PSObject.Properties['requires_env'] -and ($policy.requires_env -is [string]) -and (-not [string]::IsNullOrWhiteSpace($policy.requires_env))
        if (-not $isEntitlement) {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' requires billing without strict entitlement_only zero-overage gate" }
        }
    }

    if ($CheckEnv -and $policy.PSObject.Properties['requires_env'] -and ($policy.requires_env -is [string]) -and (-not [string]::IsNullOrWhiteSpace($policy.requires_env))) {
        $reqEnv = $policy.requires_env.Trim()
        if ([Environment]::GetEnvironmentVariable($reqEnv) -ne 'true') {
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' requires `$env:$reqEnv='true'" }
        }
    }

    if ($CheckEnv -and ([Environment]::GetEnvironmentVariable('OPENCODE_PRIVACY_MODE') -ieq 'true')) {
        $trainsProp = $policy.PSObject.Properties['trains_on_data']
        if (-not $trainsProp -or -not ($trainsProp.Value -is [bool]) -or $trainsProp.Value -ne $false) {
            $todStr = if (-not $trainsProp) { 'missing' } else { [string]$trainsProp.Value }
            return [pscustomobject]@{ Provider = $provNorm; Status = 'Blocked'; Reason = "provider '$provNorm' blocked by OPENCODE_PRIVACY_MODE=true (trains_on_data=$todStr)" }
        }
    }

    return [pscustomobject]@{ Provider = $provNorm; Status = 'Admitted'; Reason = 'verified' }
}

function ConvertTo-CanonicalModelAlias {
    param(
        [Parameter(Mandatory = $true)][string]$ModelRef
    )
    $raw = $ModelRef.Trim()
    if (-not $raw) { return '' }
    $hashIdx = $raw.IndexOf('#')
    if ($hashIdx -ge 0) {
        $raw = $raw.Substring(0, $hashIdx)
    }
    $slashIdx = $raw.IndexOf('/')
    $prov = ''
    $rest = $raw
    if ($slashIdx -gt 0) {
        $prov = $raw.Substring(0, $slashIdx).Trim().ToLowerInvariant()
        $rest = $raw.Substring($slashIdx + 1)
    }
    $colonIdx = $rest.IndexOf(':')
    $slugPart = $rest
    $suffix = ''
    if ($colonIdx -ge 0) {
        $slugPart = $rest.Substring(0, $colonIdx)
        $suffix = $rest.Substring($colonIdx).ToLowerInvariant()
    }
    $segs = @($slugPart.Split('/') | ForEach-Object {
        $seg = $_.ToLowerInvariant()
        $prev = $null
        while ($seg -ne $prev) {
            $prev = $seg
            $seg = [regex]::Replace($seg, '([0-9])-([0-9])', '$1.$2')
        }
        $seg
    })
    $normPath = ($segs -join '/') + $suffix
    if ($prov) { return "$prov/$normPath" }
    return $normPath
}

function Test-StrictNumericZero {
    param($Value)
    if ($null -eq $Value) { return $false }
    if ($Value -is [bool] -or $Value -is [string] -or $Value -is [char]) { return $false }
    if (-not (
        $Value -is [int] -or $Value -is [int64] -or $Value -is [uint32] -or $Value -is [uint64] -or
        $Value -is [double] -or $Value -is [single] -or $Value -is [decimal] -or
        $Value -is [byte] -or $Value -is [sbyte] -or $Value -is [int16] -or $Value -is [uint16]
    )) {
        return $false
    }
    try {
        $d = [double]$Value
        if ([double]::IsNaN($d) -or [double]::IsInfinity($d)) { return $false }
        return ($d -eq 0.0)
    } catch {
        return $false
    }
}

function Get-ProbeModelIdentities {
    param($Container)
    $results = [System.Collections.Generic.List[object]]::new()
    if ($null -eq $Container -or -not ($Container -is [System.Management.Automation.PSCustomObject])) {
        return $results
    }

    # Collect EVERY direct provider field and EVERY direct model string field (never break on first hit).
    $directProvs = [System.Collections.Generic.List[string]]::new()
    foreach ($pf in @('providerID', 'provider_id', 'provider')) {
        if ($Container.PSObject.Properties[$pf] -and ($Container.$pf -is [string]) -and $Container.$pf.Trim()) {
            $directProvs.Add($Container.$pf.Trim())
        }
    }
    $directModels = [System.Collections.Generic.List[string]]::new()
    foreach ($mf in @('modelID', 'model_id', 'model')) {
        if ($Container.PSObject.Properties[$mf] -and ($Container.$mf -is [string]) -and $Container.$mf.Trim()) {
            $directModels.Add($Container.$mf.Trim())
        }
    }
    if ($directProvs.Count -gt 0 -and $directModels.Count -gt 0) {
        foreach ($dp in $directProvs) {
            foreach ($dm in $directModels) {
                $results.Add([pscustomobject]@{ Provider = $dp; ModelRef = $dm })
            }
        }
    } elseif ($directProvs.Count -gt 0) {
        foreach ($dp in $directProvs) {
            $results.Add([pscustomobject]@{ Provider = $dp; ModelRef = $null })
        }
    } elseif ($directModels.Count -gt 0) {
        foreach ($dm in $directModels) {
            $results.Add([pscustomobject]@{ Provider = $null; ModelRef = $dm })
        }
    }

    # Inspect EVERY nested object container (model, info, metadata) exhaustively.
    foreach ($nf in @('model', 'info', 'metadata')) {
        if (-not $Container.PSObject.Properties[$nf]) { continue }
        $nested = $Container.$nf
        if ($null -eq $nested -or -not ($nested -is [System.Management.Automation.PSCustomObject])) { continue }
        $nProvs = [System.Collections.Generic.List[string]]::new()
        foreach ($pf in @('providerID', 'provider_id', 'provider')) {
            if ($nested.PSObject.Properties[$pf] -and ($nested.$pf -is [string]) -and $nested.$pf.Trim()) {
                $nProvs.Add($nested.$pf.Trim())
            }
        }
        $nModels = [System.Collections.Generic.List[string]]::new()
        foreach ($mf in @('id', 'modelID', 'model_id', 'model', 'name')) {
            if ($nested.PSObject.Properties[$mf] -and ($nested.$mf -is [string]) -and $nested.$mf.Trim()) {
                $nModels.Add($nested.$mf.Trim())
            }
        }
        if ($nProvs.Count -gt 0 -and $nModels.Count -gt 0) {
            foreach ($np in $nProvs) {
                foreach ($nm in $nModels) {
                    $results.Add([pscustomobject]@{ Provider = $np; ModelRef = $nm })
                }
            }
        } elseif ($nProvs.Count -gt 0) {
            foreach ($np in $nProvs) {
                $results.Add([pscustomobject]@{ Provider = $np; ModelRef = $null })
            }
        } elseif ($nModels.Count -gt 0) {
            foreach ($nm in $nModels) {
                $results.Add([pscustomobject]@{ Provider = $null; ModelRef = $nm })
            }
        }
    }
    return $results
}

function Get-ProbeCorrelationIds {
    param(
        [Parameter(Mandatory = $true)]$EventObj,
        $PartObj,
        [Parameter(Mandatory = $true)][string[]]$FieldNames
    )
    $ids = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    $containers = [System.Collections.Generic.List[object]]::new()
    if ($EventObj -is [System.Management.Automation.PSCustomObject]) {
        $containers.Add($EventObj)
        foreach ($nf in @('info', 'metadata')) {
            if ($EventObj.PSObject.Properties[$nf] -and ($EventObj.$nf -is [System.Management.Automation.PSCustomObject])) {
                $containers.Add($EventObj.$nf)
            }
        }
    }
    if ($PartObj -is [System.Management.Automation.PSCustomObject]) {
        $containers.Add($PartObj)
        foreach ($nf in @('info', 'metadata')) {
            if ($PartObj.PSObject.Properties[$nf] -and ($PartObj.$nf -is [System.Management.Automation.PSCustomObject])) {
                $containers.Add($PartObj.$nf)
            }
        }
    }
    foreach ($c in $containers) {
        foreach ($fn in $FieldNames) {
            if ($c.PSObject.Properties[$fn] -and ($c.$fn -is [string]) -and $c.$fn.Trim()) {
                [void]$ids.Add($c.$fn.Trim())
            }
        }
    }
    return $ids
}

function Test-ProbeCostContainers {
    param($Container)
    if ($null -eq $Container) {
        return [pscustomobject]@{ SawCost = $false; Valid = $true; Reason = '' }
    }
    $saw = $false
    $stack = [System.Collections.Generic.Stack[object]]::new()
    $stack.Push($Container)
    $depth = 0
    while ($stack.Count -gt 0 -and $depth -lt 256) {
        $depth++
        $cur = $stack.Pop()
        if ($null -eq $cur -or $cur -is [string] -or $cur -is [ValueType]) { continue }
        if ($cur -is [System.Management.Automation.PSCustomObject]) {
            foreach ($prop in $cur.PSObject.Properties) {
                $pName = [string]$prop.Name
                $pVal = $prop.Value
                if ($pName -ieq 'cost') {
                    $saw = $true
                    if (-not (Test-StrictNumericZero -Value $pVal)) {
                        return [pscustomobject]@{ SawCost = $true; Valid = $false; Reason = 'invalid_or_nonzero_cost' }
                    }
                } elseif ($null -ne $pVal -and -not ($pVal -is [string]) -and -not ($pVal -is [ValueType])) {
                    $stack.Push($pVal)
                }
            }
        } elseif ($cur -is [System.Collections.IDictionary]) {
            foreach ($dk in $cur.Keys) {
                $kName = [string]$dk
                $kVal = $cur[$dk]
                if ($kName -ieq 'cost') {
                    $saw = $true
                    if (-not (Test-StrictNumericZero -Value $kVal)) {
                        return [pscustomobject]@{ SawCost = $true; Valid = $false; Reason = 'invalid_or_nonzero_cost' }
                    }
                } elseif ($null -ne $kVal -and -not ($kVal -is [string]) -and -not ($kVal -is [ValueType])) {
                    $stack.Push($kVal)
                }
            }
        } elseif ($cur -is [System.Collections.IEnumerable]) {
            foreach ($item in $cur) {
                if ($null -ne $item -and -not ($item -is [string]) -and -not ($item -is [ValueType])) {
                    $stack.Push($item)
                }
            }
        }
    }
    return [pscustomobject]@{ SawCost = $saw; Valid = $true; Reason = '' }
}

function Test-LiveProbeZeroCostResult {
    param(
        [Parameter(Mandatory = $true)]$Probe,
        [Parameter(Mandatory = $true)][string]$CandidateBaseId
    )
    if ($null -eq $Probe) {
        return [pscustomobject]@{ Valid = $false; Reason = 'missing_probe_result' }
    }
    if ($Probe.TimedOut -eq $true) {
        return [pscustomobject]@{ Valid = $false; Reason = 'probe_timed_out' }
    }
    if ($Probe.ExitCode -ne 0) {
        return [pscustomobject]@{ Valid = $false; Reason = "nonzero_exit:$($Probe.ExitCode)" }
    }
    $stdout = [string]$Probe.StdOut
    if ([string]::IsNullOrWhiteSpace($stdout)) {
        return [pscustomobject]@{ Valid = $false; Reason = 'empty_stdout' }
    }

    $candCanon = ConvertTo-CanonicalModelAlias -ModelRef $CandidateBaseId
    $candParts = $CandidateBaseId.Split('/', 2)
    $candProv = $candParts[0].Trim().ToLowerInvariant()
    $candSlug = if ($candParts.Count -gt 1) { $candParts[1].Trim() } else { '' }
    $candSlugCanon = ConvertTo-CanonicalModelAlias -ModelRef $candSlug

    $nonZeroCostTokenRe = '"cost"\s*:\s*"?\s*[-+]?(?:0*[1-9]\d*(?:\.\d+)?|0*\.0*[1-9]\d*)(?:[eE][-+]?\d+)?\s*"?'
    $pongEvents = [System.Collections.Generic.List[object]]::new()
    $finishEvents = [System.Collections.Generic.List[object]]::new()
    $sawCostField = $false

    $lines = $stdout -split "\r?\n"
    foreach ($ln in $lines) {
        $trimmed = $ln.Trim()
        if (-not $trimmed) { continue }
        if ($trimmed -match $nonZeroCostTokenRe) {
            return [pscustomobject]@{ Valid = $false; Reason = 'nonzero_cost_token' }
        }
        $obj = $null
        try {
            $obj = $trimmed | ConvertFrom-Json
        } catch {
            return [pscustomobject]@{ Valid = $false; Reason = 'malformed_json' }
        }
        if ($null -eq $obj -or -not ($obj -is [System.Management.Automation.PSCustomObject])) {
            return [pscustomobject]@{ Valid = $false; Reason = 'non_object_json_event' }
        }

        $evtType = if ($obj.PSObject.Properties['type'] -and ($obj.type -is [string])) { $obj.type.Trim().ToLowerInvariant() } else { '' }
        $evtRole = if ($obj.PSObject.Properties['role'] -and ($obj.role -is [string])) { $obj.role.Trim().ToLowerInvariant() } else { '' }
        if ($evtType -eq 'error') {
            return [pscustomobject]@{ Valid = $false; Reason = 'error_event' }
        }
        if ($obj.PSObject.Properties['error'] -and $null -ne $obj.error) {
            return [pscustomobject]@{ Valid = $false; Reason = 'event_contains_error' }
        }

        $partObj = if ($obj.PSObject.Properties['part'] -and ($obj.part -is [System.Management.Automation.PSCustomObject])) { $obj.part } else { $null }
        $usageObj = if ($obj.PSObject.Properties['usage'] -and ($obj.usage -is [System.Management.Automation.PSCustomObject])) { $obj.usage } else { $null }

        # Validate ALL direct and nested provider/model identities against the requested candidate.
        # Support slash-bearing model slugs (e.g. org/free-coder) when a separate provider ID matches candidate namespace.
        $evtIdentities = [System.Collections.Generic.List[object]]::new()
        $evtSawMatchingProv = $false
        foreach ($container in @($obj, $partObj, $usageObj)) {
            if ($null -eq $container) { continue }
            foreach ($ident in (Get-ProbeModelIdentities -Container $container)) {
                $evtIdentities.Add($ident)
                if ($ident.Provider) {
                    $idProvLow = $ident.Provider.ToLowerInvariant()
                    if ($idProvLow -ne $candProv) {
                        return [pscustomobject]@{ Valid = $false; Reason = "wrong_provider:$idProvLow" }
                    }
                    $evtSawMatchingProv = $true
                }
            }
        }
        $evtHasVerifiedIdentity = $false
        foreach ($ident in $evtIdentities) {
            $idModel = $ident.ModelRef
            if (-not $idModel) { continue }
            $mCanon = ConvertTo-CanonicalModelAlias -ModelRef $idModel
            $idProvLow = if ($ident.Provider) { $ident.Provider.ToLowerInvariant() } else { '' }
            if ($idProvLow -eq $candProv -or $evtSawMatchingProv) {
                $prefixedCanon = ConvertTo-CanonicalModelAlias -ModelRef "$candProv/$idModel"
                if ($mCanon -eq $candCanon -or $prefixedCanon -eq $candCanon) {
                    $evtHasVerifiedIdentity = $true
                } else {
                    return [pscustomobject]@{ Valid = $false; Reason = "wrong_model:$idModel" }
                }
            } elseif ($idModel.Contains('/')) {
                if ($mCanon -eq $candCanon) {
                    $evtHasVerifiedIdentity = $true
                } else {
                    return [pscustomobject]@{ Valid = $false; Reason = "wrong_model:$idModel" }
                }
            } else {
                if ($mCanon -ne $candSlugCanon) {
                    return [pscustomobject]@{ Valid = $false; Reason = "wrong_model_slug:$idModel" }
                }
            }
        }

        # Cost check: EVERY cost field present ANYWHERE must be strict finite numeric zero
        $costCheck = Test-ProbeCostContainers -Container $obj
        if ($costCheck.SawCost) { $sawCostField = $true }
        if (-not $costCheck.Valid) {
            return [pscustomobject]@{ Valid = $false; Reason = $costCheck.Reason }
        }

        # Exhaustive session/message correlation ID extraction (reject top-level vs nested conflicts on same event)
        $evtSessIds = Get-ProbeCorrelationIds -EventObj $obj -PartObj $partObj -FieldNames @('sessionID', 'session_id')
        if ($evtSessIds.Count -gt 1) {
            return [pscustomobject]@{ Valid = $false; Reason = 'conflicting_session_id' }
        }
        $sessId = ''
        foreach ($sv in $evtSessIds) { $sessId = $sv; break }

        $evtMsgIds = Get-ProbeCorrelationIds -EventObj $obj -PartObj $partObj -FieldNames @('assistantMessageID', 'messageID', 'message_id')
        if ($evtMsgIds.Count -gt 1) {
            return [pscustomobject]@{ Valid = $false; Reason = 'conflicting_message_id' }
        }
        $msgId = ''
        foreach ($mv in $evtMsgIds) { $msgId = $mv; break }

        # Authoritative assistant PONG ONLY from supported assistant text/message events.
        # Explicitly reject text marked as user/system/tool/input role, direction, source, or part.type.
        $partRole = if ($partObj -and $partObj.PSObject.Properties['role'] -and ($partObj.role -is [string])) { $partObj.role.Trim().ToLowerInvariant() } else { '' }
        $partType = if ($partObj -and $partObj.PSObject.Properties['type'] -and ($partObj.type -is [string])) { $partObj.type.Trim().ToLowerInvariant() } else { '' }
        $evtDir = if ($obj.PSObject.Properties['direction'] -and ($obj.direction -is [string])) { $obj.direction.Trim().ToLowerInvariant() } else { '' }
        $partDir = if ($partObj -and $partObj.PSObject.Properties['direction'] -and ($partObj.direction -is [string])) { $partObj.direction.Trim().ToLowerInvariant() } else { '' }
        $evtSrc = if ($obj.PSObject.Properties['source'] -and ($obj.source -is [string])) { $obj.source.Trim().ToLowerInvariant() } else { '' }
        $partSrc = if ($partObj -and $partObj.PSObject.Properties['source'] -and ($partObj.source -is [string])) { $partObj.source.Trim().ToLowerInvariant() } else { '' }
        $isNonAssistant = (
            ($evtRole -in @('user', 'system', 'tool', 'input')) -or
            ($partRole -in @('user', 'system', 'tool', 'input')) -or
            ($partType -in @('user', 'input')) -or
            ($evtDir -eq 'input') -or ($partDir -eq 'input') -or
            ($evtSrc -eq 'user') -or ($partSrc -eq 'user')
        )

        $isPong = $false
        if (-not $isNonAssistant) {
            if ($evtType -eq 'text' -and $partObj -and $partObj.PSObject.Properties['text'] -and ($partObj.text -is [string])) {
                if ($partObj.text -match '(?i)\bPONG\b') { $isPong = $true }
            } elseif ($evtType -eq 'message' -and $evtRole -eq 'assistant') {
                if ($obj.PSObject.Properties['text'] -and ($obj.text -is [string]) -and ($obj.text -match '(?i)\bPONG\b')) { $isPong = $true }
                if ($obj.PSObject.Properties['content'] -and ($obj.content -is [string]) -and ($obj.content -match '(?i)\bPONG\b')) { $isPong = $true }
            }
        }
        if ($isPong) {
            $pongEvents.Add([pscustomobject]@{
                SessionID = $sessId
                MessageID = $msgId
                HasIdentity = $evtHasVerifiedIdentity
            })
        }

        # Authoritative completion & zero-cost proof ONLY from assistant step_finish event with strict numeric zero cost
        if ($evtType -eq 'step_finish') {
            if ($isNonAssistant) {
                return [pscustomobject]@{ Valid = $false; Reason = 'non_assistant_finish' }
            }
            $hasFinishZeroCost = $false
            if ($partObj -and $partObj.PSObject.Properties['cost'] -and (Test-StrictNumericZero -Value $partObj.cost)) {
                $hasFinishZeroCost = $true
            } elseif ($obj.PSObject.Properties['cost'] -and (Test-StrictNumericZero -Value $obj.cost)) {
                $hasFinishZeroCost = $true
            } elseif ($usageObj -and $usageObj.PSObject.Properties['cost'] -and (Test-StrictNumericZero -Value $usageObj.cost)) {
                $hasFinishZeroCost = $true
            }
            if ($hasFinishZeroCost) {
                $finishEvents.Add([pscustomobject]@{
                    SessionID = $sessId
                    MessageID = $msgId
                    HasIdentity = $evtHasVerifiedIdentity
                })
            }
        }
    }

    if (-not $sawCostField -or $finishEvents.Count -eq 0) {
        return [pscustomobject]@{ Valid = $false; Reason = 'missing_authoritative_zero_cost' }
    }
    if ($pongEvents.Count -eq 0) {
        return [pscustomobject]@{ Valid = $false; Reason = 'missing_assistant_pong' }
    }

    # Check sessionID / messageID consistency across all correlated inference events
    $allSessIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    $allMsgIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    foreach ($pe in $pongEvents) {
        if ($pe.SessionID) { [void]$allSessIds.Add($pe.SessionID) }
        if ($pe.MessageID) { [void]$allMsgIds.Add($pe.MessageID) }
    }
    foreach ($fe in $finishEvents) {
        if ($fe.SessionID) { [void]$allSessIds.Add($fe.SessionID) }
        if ($fe.MessageID) { [void]$allMsgIds.Add($fe.MessageID) }
    }
    if ($allSessIds.Count -gt 1) {
        return [pscustomobject]@{ Valid = $false; Reason = 'conflicting_session_id' }
    }
    if ($allMsgIds.Count -gt 1) {
        return [pscustomobject]@{ Valid = $false; Reason = 'conflicting_message_id' }
    }
    $correlatedPairFound = $false
    $correlatedHasIdentity = $false
    foreach ($pe in $pongEvents) {
        foreach ($fe in $finishEvents) {
            if (($pe.SessionID -and $fe.SessionID -and $pe.SessionID -ne $fe.SessionID) -or
                ($pe.SessionID -and -not $fe.SessionID) -or
                ($fe.SessionID -and -not $pe.SessionID)) {
                continue
            }
            if (($pe.MessageID -and $fe.MessageID -and $pe.MessageID -ne $fe.MessageID) -or
                ($pe.MessageID -and -not $fe.MessageID) -or
                ($fe.MessageID -and -not $pe.MessageID)) {
                continue
            }
            $correlatedPairFound = $true
            if ($pe.HasIdentity -or $fe.HasIdentity) {
                $correlatedHasIdentity = $true
            }
        }
    }
    if (-not $correlatedPairFound) {
        return [pscustomobject]@{ Valid = $false; Reason = 'conflicting_session_id' }
    }

    if (-not $correlatedHasIdentity) {
        return [pscustomobject]@{ Valid = $false; Reason = 'missing_model_identity' }
    }
    return [pscustomobject]@{ Valid = $true; Reason = 'verified_zero_cost_pong' }
}

function Resolve-CanonicalAllowlistModel {
    param(
        [Parameter(Mandatory = $true)]$Allowlist,
        [Parameter(Mandatory = $true)]$Parts
    )
    if ($null -eq $Allowlist -or $null -eq $Allowlist.models -or $null -eq $Parts -or -not $Parts.Provider -or -not $Parts.BaseId) {
        return [pscustomobject]@{ Valid = $false; Code = 'MODEL_NOT_ALLOWLISTED'; Entry = $null; Count = 0 }
    }
    $canonBase = ConvertTo-CanonicalModelAlias -ModelRef $Parts.BaseId
    $matches = [System.Collections.Generic.List[object]]::new()
    foreach ($mp in @($Allowlist.models.PSObject.Properties)) {
        $mk = [string]$mp.Name
        $mSlash = $mk.IndexOf('/')
        if ($mSlash -lt 1) { continue }
        $mProv = $mk.Substring(0, $mSlash)
        if ($mProv -ieq $Parts.Provider -and (ConvertTo-CanonicalModelAlias -ModelRef $mk) -eq $canonBase) {
            $matches.Add($mp)
        }
    }
    if ($matches.Count -eq 0) {
        return [pscustomobject]@{ Valid = $false; Code = 'MODEL_NOT_ALLOWLISTED'; Entry = $null; Count = 0 }
    }
    if ($matches.Count -gt 1) {
        return [pscustomobject]@{ Valid = $false; Code = 'AMBIGUOUS_MODEL_ALIAS'; Entry = $null; Count = $matches.Count }
    }
    return [pscustomobject]@{ Valid = $true; Code = $null; Entry = $matches[0]; Count = 1 }
}

function Test-AllowedModelRef {
    param(
        [Parameter(Mandatory = $true)][string]$ModelRef,
        [Parameter(Mandatory = $true)]$Allowlist,
        [Parameter(Mandatory = $true)][string]$PresetName,
        [switch]$IsPrimary
    )

    try {
        $parts = Split-ModelRef -ModelRef $ModelRef
    } catch {
        return [pscustomobject]@{ Valid = $false; Reason = $_.Exception.Message; Parts = $null }
    }

    $canonBase = ConvertTo-CanonicalModelAlias -ModelRef $parts.BaseId

    if ($parts.Variant) {
        $allowedVars = @($Allowlist.allowed_variants)
        if ($allowedVars -notcontains $parts.Variant) {
            return [pscustomobject]@{ Valid = $false; Reason = "Variant '#$($parts.Variant)' is not in allowlist.allowed_variants."; Parts = $parts }
        }
    }

    foreach ($prefix in @($Allowlist.forbidden_runtime_prefixes)) {
        if ($parts.BaseId.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' uses forbidden prefix '$prefix'."; Parts = $parts }
        }
    }

    # Exclusions ALWAYS take precedence over positive alias matches
    foreach ($exProp in @($Allowlist.excluded_broken_models.PSObject.Properties)) {
        $exKey = [string]$exProp.Name
        if ($exKey -ieq $parts.BaseId -or (ConvertTo-CanonicalModelAlias -ModelRef $exKey) -eq $canonBase) {
            return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' is excluded: $($exProp.Value)"; Parts = $parts }
        }
    }

    $providerAdmission = Get-ProviderAdmission -Allowlist $Allowlist -Provider $parts.Provider -CheckEnv
    if ($providerAdmission.Status -ne 'Admitted') {
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' blocked: $($providerAdmission.Reason)."; Parts = $parts }
    }

    if ($parts.Provider -eq 'inferdex' -and $parts.BaseId -cnotmatch ':free$') {
        return [pscustomobject]@{ Valid = $false; Reason = 'InferDex requires an explicit :free model ID.'; Parts = $parts }
    }
    if ($parts.Provider -eq 'literouter' -and $parts.BaseId -cnotmatch ':free$') {
        return [pscustomobject]@{ Valid = $false; Reason = 'LiteRouter requires an explicit :free model ID.'; Parts = $parts }
    }
    if ($parts.Provider -eq 'openrouter' -and ($parts.BaseId -notmatch ':free$')) {
        return [pscustomobject]@{ Valid = $false; Reason = "OpenRouter model '$($parts.BaseId)' does not end with ':free'."; Parts = $parts }
    }

    if ($parts.Provider -eq 'omniroute' -and ([Environment]::GetEnvironmentVariable('OPENCODE_OMNIROUTE_FREE_CONFIRMED') -ne 'true')) {
        return [pscustomobject]@{ Valid = $false; Reason = "OmniRoute model '$($parts.BaseId)' requires `$env:OPENCODE_OMNIROUTE_FREE_CONFIRMED='true'."; Parts = $parts }
    }

    $provPolicyProp = if ($Allowlist.PSObject.Properties['provider_policies'] -and $Allowlist.provider_policies) { $Allowlist.provider_policies.PSObject.Properties[$parts.Provider] } else { $null }
    if ($provPolicyProp -and $provPolicyProp.Value) {
        $pv = $provPolicyProp.Value
        if ($IsPrimary -and $pv.PSObject.Properties['allow_primary'] -and ($pv.allow_primary -is [bool]) -and ($pv.allow_primary -eq $false)) {
            return [pscustomobject]@{ Valid = $false; Reason = "Provider '$($parts.Provider)' is emergency-tail only and cannot be selected as primary."; Parts = $parts }
        }
        if ($pv.PSObject.Properties['excluded_paid_models'] -and $pv.excluded_paid_models) {
            $slug = $parts.BaseId.Substring($parts.Provider.Length + 1)
            foreach ($exm in @($pv.excluded_paid_models)) {
                $exStr = [string]$exm
                if (-not $exStr) { continue }
                $exFull = if ($exStr.Contains('/')) {
                    if ($exStr.ToLowerInvariant().StartsWith("$($parts.Provider.ToLowerInvariant())/")) { $exStr } else { "$($parts.Provider)/$exStr" }
                } else {
                    "$($parts.Provider)/$exStr"
                }
                if ($slug -ieq $exStr -or $parts.BaseId -ieq $exFull -or (ConvertTo-CanonicalModelAlias -ModelRef $exFull) -eq $canonBase) {
                    return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' is a Workers-Paid-only excluded model."; Parts = $parts }
                }
            }
        }
    }

    $canonMatch = Resolve-CanonicalAllowlistModel -Allowlist $Allowlist -Parts $parts
    if (-not $canonMatch.Valid) {
        if ($canonMatch.Code -eq 'AMBIGUOUS_MODEL_ALIAS') {
            return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' matches multiple ambiguous aliases in allowlist.json."; Parts = $parts }
        }
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' is not in workflow/allowlist.json."; Parts = $parts }
    }
    $modelEntry = $canonMatch.Entry

    $presetProp = $Allowlist.presets.PSObject.Properties[$PresetName]
    if (-not $presetProp) {
        return [pscustomobject]@{ Valid = $false; Reason = "Preset '$PresetName' is not defined in allowlist.json."; Parts = $parts }
    }
    $presetObj = $presetProp.Value

    foreach ($reqEnv in @(Get-PresetRequiredEnvs -PresetObj $presetObj)) {
        $envVal = [Environment]::GetEnvironmentVariable($reqEnv)
        if ($envVal -ne 'true') {
            return [pscustomobject]@{ Valid = $false; Reason = "Preset '$PresetName' requires `$env:$reqEnv='true'."; Parts = $parts }
        }
    }

    $costClass = $modelEntry.Value.cost_class
    if ($costClass -eq 'copilot_entitlement' -and ([Environment]::GetEnvironmentVariable('OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED') -ne 'true')) {
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' requires `$env:OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED='true' confirming `$0 additional-usage stop-usage budget."; Parts = $parts }
    }
    if ($costClass -eq 'google_free_tier_only' -and ([Environment]::GetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED') -ne 'true')) {
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' requires `$env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED='true' confirming unbilled AI Studio project."; Parts = $parts }
    }
    if ($costClass -eq 'dev_free_tier_only' -and ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -ne 'true')) {
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' requires `$env:OPENCODE_DEV_FREE_TIERS_CONFIRMED='true' confirming zero-card developer free-tier accounts."; Parts = $parts }
    }

    if (@($presetObj.allowed_cost_classes) -notcontains $costClass) {
        return [pscustomobject]@{ Valid = $false; Reason = "Model '$($parts.BaseId)' has cost_class '$costClass', which is disallowed by preset '$PresetName'."; Parts = $parts }
    }

    return [pscustomobject]@{
        Valid     = $true
        Reason    = 'OK'
        Parts     = $parts
        CostClass = $costClass
        Tier      = [int]$modelEntry.Value.tier
    }
}

function Get-AgentFrontmatterModel {
    param(
        [Parameter(Mandatory = $true)][string]$AgentFilePath
    )
    if (-not (Test-Path $AgentFilePath)) {
        throw "Agent markdown not found: $AgentFilePath"
    }
    $text = [System.IO.File]::ReadAllText($AgentFilePath, [System.Text.Encoding]::UTF8)
    $m = [regex]::Match($text, '\A---\r?\n([\s\S]*?)\r?\n---')
    if (-not $m.Success) {
        throw "Missing YAML frontmatter in $AgentFilePath"
    }
    $fm = $m.Groups[1].Value
    $lineMatch = [regex]::Match($fm, '(?m)^model:\s*(.+?)\s*$')
    if (-not $lineMatch.Success) {
        throw "Missing 'model:' field in frontmatter of $AgentFilePath"
    }
    return $lineMatch.Groups[1].Value.Trim().Trim('"', "'")
}

function Set-AgentFrontmatterModel {
    param(
        [Parameter(Mandatory = $true)][string]$AgentFilePath,
        [Parameter(Mandatory = $true)][string]$NewModel
    )
    if (-not (Test-Path $AgentFilePath)) {
        throw "Agent markdown not found: $AgentFilePath"
    }
    $text = [System.IO.File]::ReadAllText($AgentFilePath, [System.Text.Encoding]::UTF8)
    $newline = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    $m = [regex]::Match($text, '\A(---\r?\n)([\s\S]*?)(\r?\n---)')
    if (-not $m.Success) {
        throw "Missing YAML frontmatter in $AgentFilePath"
    }
    $fm = $m.Groups[2].Value
    if (-not [regex]::IsMatch($fm, '(?m)^model:\s*.+$')) {
        throw "Missing 'model:' field in frontmatter of $AgentFilePath"
    }
    $updatedFm = [regex]::Replace($fm, '(?m)^model:\s*.+$', ("model: $NewModel"), 1)
    $updatedText = $m.Groups[1].Value + $updatedFm + $m.Groups[3].Value + $text.Substring($m.Length)
    $updatedText = $updatedText -replace "`r`n", "`n"
    if ($newline -eq "`r`n") {
        $updatedText = $updatedText -replace "`n", "`r`n"
    }
    Write-Utf8NoBom -Path $AgentFilePath -Content $updatedText
}

function Get-PrimaryAgentModels {
    param(
        [Parameter(Mandatory = $true)][string]$ConfigRoot
    )
    $map = [ordered]@{}
    foreach ($agentName in @('maestro', 'executor', 'auditor')) {
        $path = Join-Path $ConfigRoot "agents\$agentName.md"
        $map[$agentName] = Get-AgentFrontmatterModel -AgentFilePath $path
    }
    return $map
}

function Get-ConfiguredPluginPackages {
    param(
        [Parameter(Mandatory = $true)]$OpencodeCfg
    )
    $pkgs = [System.Collections.Generic.List[string]]::new()
    if ($OpencodeCfg -and $OpencodeCfg.plugins) {
        foreach ($entry in @($OpencodeCfg.plugins)) {
            if ($entry -is [string]) {
                $pkgs.Add($entry)
            } elseif ($entry -and $entry.package) {
                $pkgs.Add([string]$entry.package)
            }
        }
    }
    return @($pkgs)
}

function Get-ModelRoleScore {
    param(
        [Parameter(Mandatory = $true)]$ModelMeta,
        [string]$Role = 'global',
        $ProviderPolicy = $null
    )
    $score = 70
    $resolved = $false
    # Prefer measured benchmark_evidence scores once sample threshold (>= 5) is met
    $be = $null
    if ($ModelMeta -is [System.Collections.IDictionary]) {
        if ($ModelMeta.Contains('benchmark_evidence')) { $be = $ModelMeta['benchmark_evidence'] }
    } elseif ($ModelMeta -and $ModelMeta.PSObject.Properties['benchmark_evidence']) {
        $be = $ModelMeta.benchmark_evidence
    }
    if ($be) {
        $sc = 0
        $blocked = $false
        $ms = $null
        if ($be -is [System.Collections.IDictionary]) {
            if ($be.Contains('sample_count')) { $sc = [int]$be['sample_count'] }
            if ($be.Contains('stage2_quota_blocked')) { $blocked = [bool]$be['stage2_quota_blocked'] }
            if ($be.Contains('measured_scores')) { $ms = $be['measured_scores'] }
        } else {
            if ($be.PSObject.Properties['sample_count']) { $sc = [int]$be.sample_count }
            if ($be.PSObject.Properties['stage2_quota_blocked']) { $blocked = [bool]$be.stage2_quota_blocked }
            if ($be.PSObject.Properties['measured_scores']) { $ms = $be.measured_scores }
        }
        if ($sc -ge 5 -and (-not $blocked) -and $ms) {
            if ($Role -in @('maestro', 'executor', 'auditor')) {
                $rKey = "${Role}_score"
                $rv = if ($ms -is [System.Collections.IDictionary]) {
                    if ($ms.Contains($rKey)) { $ms[$rKey] } else { $null }
                } else {
                    $p = $ms.PSObject.Properties[$rKey]; if ($p) { $p.Value } else { $null }
                }
                if ($null -ne $rv) { $score = [int][Math]::Round([double]$rv); $resolved = $true }
            } else {
                $vals = @()
                foreach ($rk in @('maestro_score', 'executor_score', 'auditor_score')) {
                    $v = if ($ms -is [System.Collections.IDictionary]) {
                        if ($ms.Contains($rk)) { $ms[$rk] } else { $null }
                    } else {
                        $p = $ms.PSObject.Properties[$rk]; if ($p) { $p.Value } else { $null }
                    }
                    if ($null -ne $v) { $vals += [double]$v }
                }
                if ($vals.Count -gt 0) {
                    $score = [int][Math]::Round((($vals | Measure-Object -Average).Average))
                    $resolved = $true
                }
            }
        }
    }

    if (-not $resolved) {
        $rs = $null
        if ($ModelMeta -is [System.Collections.IDictionary]) {
            if ($ModelMeta.Contains('role_scores')) { $rs = $ModelMeta['role_scores'] }
        } elseif ($ModelMeta -and $ModelMeta.PSObject.Properties['role_scores']) {
            $rs = $ModelMeta.role_scores
        }
        if ($rs) {
            if ($rs -is [System.Collections.IDictionary]) {
                if ($Role -in @('maestro', 'executor', 'auditor')) {
                    if ($rs.Contains($Role) -and $null -ne $rs[$Role]) {
                        $score = [int]$rs[$Role]
                    }
                } else {
                    $mVal = if ($rs.Contains('maestro') -and $null -ne $rs['maestro']) { [double]$rs['maestro'] } else { 70.0 }
                    $eVal = if ($rs.Contains('executor') -and $null -ne $rs['executor']) { [double]$rs['executor'] } else { 70.0 }
                    $aVal = if ($rs.Contains('auditor') -and $null -ne $rs['auditor']) { [double]$rs['auditor'] } else { 70.0 }
                    $score = [int][Math]::Round(($mVal + $eVal + $aVal) / 3.0)
                }
            } else {
                if ($Role -in @('maestro', 'executor', 'auditor')) {
                    $rp = $rs.PSObject.Properties[$Role]
                    if ($rp -and $null -ne $rp.Value) {
                        $score = [int]$rp.Value
                    }
                } else {
                    $mVal = if ($rs.PSObject.Properties['maestro']) { [double]$rs.maestro } else { 70.0 }
                    $eVal = if ($rs.PSObject.Properties['executor']) { [double]$rs.executor } else { 70.0 }
                    $aVal = if ($rs.PSObject.Properties['auditor']) { [double]$rs.auditor } else { 70.0 }
                    $score = [int][Math]::Round(($mVal + $eVal + $aVal) / 3.0)
                }
            }
        }
        # Shrink optimistic, unmeasured weights towards neutral. Match the JS router.
        $unreliable = if ($ModelMeta -is [System.Collections.IDictionary]) {
            $ModelMeta.Contains('tool_call_reliable') -and $ModelMeta['tool_call_reliable'] -eq $false
        } else {
            $ModelMeta -and $ModelMeta.PSObject.Properties['tool_call_reliable'] -and $ModelMeta.tool_call_reliable -eq $false
        }
        if ($score -gt 70 -and -not $unreliable) {
            $weight = if ($be -and $blocked -and $Role -ne 'maestro') { 0.25 } else { 0.5 }
            $score = 70 + [int][Math]::Floor(($score - 70) * $weight)
        }
    }

    # Enforce explicit model & non-commercial Trial caps AFTER measured_scores
    $maxCap = $null
    if ($ModelMeta -is [System.Collections.IDictionary]) {
        if ($ModelMeta.Contains('max_role_score') -and $null -ne $ModelMeta['max_role_score']) { $maxCap = [int][Math]::Round([double]$ModelMeta['max_role_score']) }
    } elseif ($ModelMeta -and $ModelMeta.PSObject.Properties['max_role_score'] -and $null -ne $ModelMeta.max_role_score) {
        $maxCap = [int][Math]::Round([double]$ModelMeta.max_role_score)
    }
    if ($null -ne $maxCap -and $score -gt $maxCap) { $score = $maxCap }
    if ($ProviderPolicy) {
        $isTrial = $false
        if ($ProviderPolicy -is [System.Collections.IDictionary]) {
            if ($ProviderPolicy.Contains('non_commercial_trial') -and $ProviderPolicy['non_commercial_trial'] -eq $true) { $isTrial = $true }
        } elseif ($ProviderPolicy.PSObject.Properties['non_commercial_trial'] -and $ProviderPolicy.non_commercial_trial -eq $true) {
            $isTrial = $true
        }
        if ($isTrial -and $score -gt 69) { $score = 69 }
    }
    # Demote models flagged tool_call_reliable=false so tool-heavy chains prefer reliable callers
    $toolRel = $null
    if ($ModelMeta -is [System.Collections.IDictionary]) {
        if ($ModelMeta.Contains('tool_call_reliable')) { $toolRel = $ModelMeta['tool_call_reliable'] }
    } elseif ($ModelMeta -and $ModelMeta.PSObject.Properties['tool_call_reliable']) {
        $toolRel = $ModelMeta.tool_call_reliable
    }
    if ($toolRel -eq $false) {
        if ($Role -in @('executor', 'auditor')) { $score = [Math]::Max(1, $score - 25) }
        elseif ($Role -eq 'maestro') { $score = [Math]::Max(1, $score - 15) }
    }
    return $score
}

function Get-ModelLatencyP95 {
    param([Parameter(Mandatory = $true)]$ModelMeta)
    $be = $null
    if ($ModelMeta -is [System.Collections.IDictionary]) {
        if ($ModelMeta.Contains('benchmark_evidence')) { $be = $ModelMeta['benchmark_evidence'] }
    } elseif ($ModelMeta -and $ModelMeta.PSObject.Properties['benchmark_evidence']) {
        $be = $ModelMeta.benchmark_evidence
    }
    if ($be) {
        $lat = if ($be -is [System.Collections.IDictionary]) {
            if ($be.Contains('latency_ms')) { $be['latency_ms'] } else { $null }
        } else {
            $p = $be.PSObject.Properties['latency_ms']; if ($p) { $p.Value } else { $null }
        }
        if ($lat) {
            $p95 = if ($lat -is [System.Collections.IDictionary]) {
                if ($lat.Contains('p95')) { $lat['p95'] } else { $null }
            } else {
                $p2 = $lat.PSObject.Properties['p95']; if ($p2) { $p2.Value } else { $null }
            }
            if ($null -ne $p95) {
                $n = 0.0
                if ([double]::TryParse([string]$p95, [ref]$n) -and $n -gt 0) {
                    return $n
                }
            }
        }
    }
    return [double]::PositiveInfinity
}

function Build-ChainForPool {
    param(
        [Parameter(Mandatory = $true)]$Allowlist,
        [Parameter(Mandatory = $true)][string]$PresetName,
        [Parameter(Mandatory = $true)][string]$ExcludeBaseId,
        [hashtable]$TierQuotas = @{ '1' = 4; '2' = 2; '3' = 2; '4' = 0 },
        [int]$MaxLength = 8,
        [string]$Role = 'global'
    )

    $presetObj = $Allowlist.presets.PSObject.Properties[$PresetName].Value
    $allowedClasses = @($presetObj.allowed_cost_classes)
    $byTier = @{ 1 = @(); 2 = @(); 3 = @(); 4 = @() }
    $scoreByBase = @{}
    $latByBase = @{}
    $isAutoByBase = @{}
    $quotaWaveByProv = @{}

    foreach ($prop in $Allowlist.models.PSObject.Properties) {
        $baseId = $prop.Name
        $meta = $prop.Value
        if ($baseId -eq $ExcludeBaseId) { continue }
        if ($allowedClasses -notcontains $meta.cost_class) { continue }
        $provForScore = (Split-ModelRef -ModelRef $baseId).Provider
        if ($meta.PSObject.Properties['tool_call_reliable'] -and $meta.tool_call_reliable -eq $false) { continue }
        $provPolForScore = if ($Allowlist.PSObject.Properties['provider_policies'] -and $Allowlist.provider_policies -and $Allowlist.provider_policies.PSObject.Properties[$provForScore]) {
            $Allowlist.provider_policies.PSObject.Properties[$provForScore].Value
        } else { $null }
        if (-not $quotaWaveByProv.ContainsKey($provForScore)) {
            $qTier = if ($provPolForScore -and $provPolForScore.PSObject.Properties['quota_tier'] -and $provPolForScore.quota_tier) {
                [string]$provPolForScore.quota_tier
            } else { '' }
            if ($provPolForScore -and $provPolForScore.PSObject.Properties['quota_tier_by_role']) {
                $override = $provPolForScore.quota_tier_by_role.PSObject.Properties[$Role]
                if ($override) { $qTier = [string]$override.Value }
            }
            $isTrial = ($provPolForScore -and $provPolForScore.PSObject.Properties['non_commercial_trial'] -and ($provPolForScore.non_commercial_trial -eq $true))
            $quotaWaveByProv[$provForScore] = if ($qTier -in @('scarce', 'trial') -or $isTrial) { 1 } else { 0 }
        }
        $isAutoByBase[$baseId] = if ($meta.PSObject.Properties['is_auto_router'] -and ($meta.is_auto_router -eq $true)) { 1 } else { 0 }
        $scoreByBase[$baseId] = Get-ModelRoleScore -ModelMeta $meta -Role $Role -ProviderPolicy $provPolForScore
        $latByBase[$baseId] = Get-ModelLatencyP95 -ModelMeta $meta
        $t = [int]$meta.tier
        if (-not $byTier.ContainsKey($t)) { $byTier[$t] = @() }
        $byTier[$t] += $baseId
    }

    # Pre-interleave within each tier: Wave 0 high-headroom providers first, concrete models before auto-routers
    foreach ($tierKey in @($byTier.Keys)) {
        $tierList = @($byTier[$tierKey])
        if ($tierList.Count -le 1) { continue }
        $tBucketsRaw = @{}
        foreach ($cand in $tierList) {
            $prov = (Split-ModelRef -ModelRef $cand).Provider
            if (-not $tBucketsRaw.ContainsKey($prov)) {
                $tBucketsRaw[$prov] = [System.Collections.Generic.List[string]]::new()
            }
            $tBucketsRaw[$prov].Add($cand)
        }
        $tProvStats = [System.Collections.Generic.List[object]]::new()
        $tBuckets = @{}
        foreach ($prov in $tBucketsRaw.Keys) {
            $sortedProvCands = @($tBucketsRaw[$prov] | Sort-Object -Property @{ Expression = { $isAutoByBase[$_] }; Descending = $false }, @{ Expression = { $scoreByBase[$_] }; Descending = $true }, @{ Expression = { $latByBase[$_] }; Descending = $false }, @{ Expression = { $_ }; Descending = $false })
            $topScore = [int]$scoreByBase[$sortedProvCands[0]]
            $topLat = [double]$latByBase[$sortedProvCands[0]]
            $qWave = if ($quotaWaveByProv.ContainsKey($prov)) { [int]$quotaWaveByProv[$prov] } else { 0 }
            $tProvStats.Add([pscustomobject]@{ Prov = $prov; QuotaWave = $qWave; TopScore = $topScore; TopLat = $topLat })
            $q = [System.Collections.Generic.Queue[string]]::new()
            foreach ($sc in $sortedProvCands) { $q.Enqueue($sc) }
            $tBuckets[$prov] = $q
        }
        $tProvOrder = @($tProvStats | Sort-Object -Property @{ Expression = 'QuotaWave'; Descending = $false }, @{ Expression = 'TopScore'; Descending = $true }, @{ Expression = 'TopLat'; Descending = $false }, @{ Expression = 'Prov'; Descending = $false } | ForEach-Object { $_.Prov })
        $tierMixed = [System.Collections.Generic.List[string]]::new()
        foreach ($wave in @(0, 1)) {
            $waveProvs = @($tProvOrder | Where-Object { ([int]$quotaWaveByProv[$_]) -eq $wave })
            if ($waveProvs.Count -eq 0) { continue }
            $added = $true
            while ($added) {
                $added = $false
                foreach ($prov in $waveProvs) {
                    if ($tBuckets[$prov].Count -gt 0) {
                        $tierMixed.Add($tBuckets[$prov].Dequeue())
                        $added = $true
                    }
                }
            }
        }
        $byTier[$tierKey] = @($tierMixed)
    }

    $selected = [System.Collections.Generic.List[string]]::new()
    $seen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)

    foreach ($tierNum in @(1, 2, 4, 3)) {
        $quota = if ($TierQuotas.ContainsKey("$tierNum")) { [int]$TierQuotas["$tierNum"] } else { 0 }
        if ($quota -le 0) { continue }
        $taken = 0
        foreach ($candidate in $byTier[$tierNum]) {
            if ($taken -ge $quota -or $selected.Count -ge $MaxLength) { break }
            if ($seen.Add($candidate)) {
                $selected.Add($candidate)
                $taken++
            }
        }
    }

    foreach ($tierNum in @(1, 2, 4, 3)) {
        if ($selected.Count -ge $MaxLength) { break }
        foreach ($candidate in $byTier[$tierNum]) {
            if ($selected.Count -ge $MaxLength) { break }
            if ($seen.Add($candidate)) {
                $selected.Add($candidate)
            }
        }
    }

    # Round-robin interleave by provider: Wave 0 high-headroom providers first, Wave 1 scarce/trial reserve last
    $bucketsRaw = @{}
    foreach ($item in $selected) {
        $prov = (Split-ModelRef -ModelRef $item).Provider
        if (-not $bucketsRaw.ContainsKey($prov)) {
            $bucketsRaw[$prov] = [System.Collections.Generic.List[string]]::new()
        }
        $bucketsRaw[$prov].Add($item)
    }
    $provStats = [System.Collections.Generic.List[object]]::new()
    $buckets = @{}
    foreach ($prov in $bucketsRaw.Keys) {
        $sortedItems = @($bucketsRaw[$prov] | Sort-Object -Property @{ Expression = { $isAutoByBase[$_] }; Descending = $false }, @{ Expression = { $scoreByBase[$_] }; Descending = $true }, @{ Expression = { $latByBase[$_] }; Descending = $false }, @{ Expression = { $_ }; Descending = $false })
        $topScore = [int]$scoreByBase[$sortedItems[0]]
        $topLat = [double]$latByBase[$sortedItems[0]]
        $qWave = if ($quotaWaveByProv.ContainsKey($prov)) { [int]$quotaWaveByProv[$prov] } else { 0 }
        $provStats.Add([pscustomobject]@{ Prov = $prov; QuotaWave = $qWave; TopScore = $topScore; TopLat = $topLat })
        $q = [System.Collections.Generic.Queue[string]]::new()
        foreach ($si in $sortedItems) { $q.Enqueue($si) }
        $buckets[$prov] = $q
    }
    $providerOrder = @($provStats | Sort-Object -Property @{ Expression = 'QuotaWave'; Descending = $false }, @{ Expression = 'TopScore'; Descending = $true }, @{ Expression = 'TopLat'; Descending = $false }, @{ Expression = 'Prov'; Descending = $false } | ForEach-Object { $_.Prov })

    $interleaved = [System.Collections.Generic.List[string]]::new()
    # Prefer headroom within each round, but visit every provider before its second model.
    do {
        $added = $false
        foreach ($prov in $providerOrder) {
            if ($buckets[$prov].Count -gt 0) {
                $interleaved.Add($buckets[$prov].Dequeue())
                $added = $true
            }
        }
    } while ($added)

    return @($interleaved)
}

function New-PresetFallbackConfig {
    param(
        [Parameter(Mandatory = $true)][string]$ConfigRoot,
        [Parameter(Mandatory = $true)]$Allowlist,
        [Parameter(Mandatory = $true)][string]$PresetName
    )

    $presetProp = $Allowlist.presets.PSObject.Properties[$PresetName]
    if (-not $presetProp) {
        throw "Unknown preset '$PresetName'."
    }
    $presetObj = $presetProp.Value

    foreach ($reqEnv in @(Get-PresetRequiredEnvs -PresetObj $presetObj)) {
        $envVal = [Environment]::GetEnvironmentVariable($reqEnv)
        if ($envVal -ne 'true') {
            throw "Preset '$PresetName' blocked: set `$env:$reqEnv = 'true' before enabling gated billing/quota routes."
        }
    }

    $opencodeCfg = Read-JsonFile -Path (Join-Path $ConfigRoot 'opencode.json')
    $defaultCheck = Test-AllowedModelRef -ModelRef $opencodeCfg.model -Allowlist $Allowlist -PresetName $PresetName
    if (-not $defaultCheck.Valid) {
        throw "Default model '$($opencodeCfg.model)' in opencode.json violates preset '$PresetName': $($defaultCheck.Reason)"
    }
    if ($opencodeCfg.small_model) {
        $smallCheck = Test-AllowedModelRef -ModelRef $opencodeCfg.small_model -Allowlist $Allowlist -PresetName $PresetName
        if (-not $smallCheck.Valid) {
            throw "small_model '$($opencodeCfg.small_model)' in opencode.json violates preset '$PresetName': $($smallCheck.Reason)"
        }
    }

    $primaries = Get-PrimaryAgentModels -ConfigRoot $ConfigRoot
    foreach ($agentName in $primaries.Keys) {
        $check = Test-AllowedModelRef -ModelRef $primaries[$agentName] -Allowlist $Allowlist -PresetName $PresetName
        if (-not $check.Valid) {
            throw "Agent '$agentName' primary model '$($primaries[$agentName])' violates preset '$PresetName': $($check.Reason)"
        }
    }

    switch ($PresetName) {
        'strict-free-no-copilot' {
            $globalQuotas = @{ '1' = 5; '2' = 5; '3' = 0; '4' = 0 }
            $agentQuotas = @{ '1' = 4; '2' = 4; '3' = 0; '4' = 0 }
        }
        'free-plus-dev-tiers' {
            $globalQuotas = @{ '1' = 5; '2' = 5; '3' = 0; '4' = 0 }
            $agentQuotas = @{ '1' = 4; '2' = 4; '3' = 0; '4' = 0 }
        }
        'free-plus-copilot' {
            $globalQuotas = @{ '1' = 5; '2' = 3; '3' = 2; '4' = 0 }
            $agentQuotas = @{ '1' = 3; '2' = 3; '3' = 2; '4' = 0 }
        }
        'free-plus-google' {
            $globalQuotas = @{ '1' = 4; '2' = 4; '4' = 2; '3' = 0 }
            $agentQuotas = @{ '1' = 3; '2' = 3; '4' = 2; '3' = 0 }
        }
        'free-plus-copilot-and-google' {
            $globalQuotas = @{ '1' = 4; '2' = 3; '4' = 2; '3' = 1 }
            $agentQuotas = @{ '1' = 3; '2' = 2; '4' = 2; '3' = 1 }
        }
        default {
            throw "Unsupported preset '$PresetName'."
        }
    }
    # Cover the complete eligible catalog. Runtime still filters by inventory, privacy and cooldown.
    $globalMaxLen = @($Allowlist.models.PSObject.Properties).Count
    $agentMaxLen = $globalMaxLen

    $defaultBase = (Split-ModelRef -ModelRef $opencodeCfg.model).BaseId
    $globalChain = Build-ChainForPool -Allowlist $Allowlist -PresetName $PresetName -ExcludeBaseId $defaultBase -TierQuotas $globalQuotas -MaxLength $globalMaxLen -Role 'global'

    $roleTimeouts = @{ maestro = 90; executor = 60; auditor = 75; build = 60; plan = 90 }
    # Each candidate gets its full first-token timeout plus dispatch overhead.
    $budget = [Math]::Min(86400, [Math]::Max(240, $globalChain.Count * 105))
    $agentsSection = [ordered]@{}
    foreach ($agentName in @('maestro', 'executor', 'auditor')) {
        $primaryBase = (Split-ModelRef -ModelRef $primaries[$agentName]).BaseId
        $agentsSection[$agentName] = [ordered]@{
            timeout_seconds             = $roleTimeouts[$agentName]
            max_total_fallback_seconds  = $budget
            fallback_models             = @(Build-ChainForPool -Allowlist $Allowlist -PresetName $PresetName -ExcludeBaseId $primaryBase -TierQuotas $agentQuotas -MaxLength $agentMaxLen -Role $agentName)
        }
    }
    $agentsSection['build'] = [ordered]@{
        timeout_seconds             = $roleTimeouts['build']
        max_total_fallback_seconds  = $budget
        fallback_models             = @(Build-ChainForPool -Allowlist $Allowlist -PresetName $PresetName -ExcludeBaseId $defaultBase -TierQuotas $agentQuotas -MaxLength $agentMaxLen -Role 'executor')
    }
    $maestroBase = (Split-ModelRef -ModelRef $primaries['maestro']).BaseId
    $agentsSection['plan'] = [ordered]@{
        timeout_seconds             = $roleTimeouts['plan']
        max_total_fallback_seconds  = $budget
        fallback_models             = @(Build-ChainForPool -Allowlist $Allowlist -PresetName $PresetName -ExcludeBaseId $maestroBase -TierQuotas $agentQuotas -MaxLength $agentMaxLen -Role 'maestro')
    }

    $maxLen = $globalChain.Count
    foreach ($k in $agentsSection.Keys) {
        if ($agentsSection[$k].fallback_models.Count -gt $maxLen) {
            $maxLen = $agentsSection[$k].fallback_models.Count
        }
    }

    $obj = [ordered]@{
        enabled                    = $true
        active_preset              = $PresetName
        cooldown_seconds           = 180
        timeout_seconds            = 90
        max_total_fallback_seconds = $budget
        max_fallback_attempts      = [Math]::Max(10, $maxLen * 2)
        notify_on_fallback     = $true
        retry_on_errors        = @(401, 402, 408, 429, 500, 502, 503, 504, 529)
        retryable_error_patterns = @(
            'rate_limit',
            'rate limit',
            'too many requests',
            'quota',
            'quota exceeded',
            'quotaexceeded',
            'tenant',
            'free usage limit reached',
            'free-models-per-day',
            'overloaded',
            'capacity',
            'unavailable',
            'model is unavailable',
            'endpoint is unavailable',
            'upstream request failed',
            'timeout',
            'timed out',
            'connection',
            '503',
            '529',
            '429'
        )
        fallback_models        = @($globalChain)
        agents                 = $agentsSection
    }

    $header = @(
        '// Generated deterministically by workflow/common.ps1 (New-PresetFallbackConfig).',
        "// Active preset: $PresetName",
        '// All models validated against workflow/allowlist.json (no paid/local/broken endpoints).'
    ) -join "`n"

    $jsonBody = $obj | ConvertTo-Json -Depth 10
    $fullContent = "$header`n$jsonBody`n"
    $targetPath = Join-Path $ConfigRoot 'opencode-fallback.jsonc'
    Write-Utf8NoBom -Path $targetPath -Content $fullContent
    return $targetPath
}

function Get-LiveCatalogSnapshot {
    param(
        [Parameter(Mandatory = $true)][string]$CliPath
    )
    $res = Invoke-OpenCodeCaptured -CliPath $CliPath -Arguments @('models', '--standalone') -TimeoutSeconds 30
    if ($res.TimedOut -or $res.ExitCode -ne 0) {
        throw "Failed to fetch live catalog via '$CliPath models --standalone' (exit=$($res.ExitCode), err=$($res.StdErr))."
    }

    $models = $res.StdOut -split "\r?\n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' -and $_ -ne 'opencode/auto' } | Sort-Object -CaseSensitive
    $joined = ($models -join "`n")
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($joined)
    $sha = ([System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash($bytes)) -replace '-', '').ToLowerInvariant()
    $set = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::Ordinal)
    foreach ($m in $models) {
        [void]$set.Add($m)
    }

    return [pscustomobject]@{
        Models = @($models)
        Set    = $set
        Count  = $models.Count
        Sha256 = $sha
    }
}

function Test-ZeroCostNode {
    param(
        $Node,
        [bool]$InTierEntry = $false,
        [string]$ParentKey = ''
    )

    if ($null -eq $Node) {
        return $true
    }

    if ($Node -is [int] -or $Node -is [int64] -or $Node -is [double] -or $Node -is [decimal] -or $Node -is [single] -or
        $Node -is [uint32] -or $Node -is [uint64] -or $Node -is [byte] -or $Node -is [sbyte] -or $Node -is [int16] -or $Node -is [uint16]) {
        $d = [double]$Node
        if ([double]::IsNaN($d) -or [double]::IsInfinity($d)) {
            return $false
        }
        return ($d -eq 0.0)
    }

    $strictCostKeys = @('input', 'output', 'cache_read', 'cache_write', 'cost', 'reasoning')
    if ($Node -is [System.Collections.IDictionary]) {
        if ($Node.Count -eq 0 -and ($strictCostKeys -contains $ParentKey)) {
            return $false
        }
        foreach ($k in $Node.Keys) {
            $ks = [string]$k
            $v = $Node[$k]
            if ($InTierEntry -and $ks -eq 'tier') {
                $tierMetaKeys = @('type', 'size', 'context', 'threshold', 'min', 'max')
                $isThresholdObj = $false
                if ($v -is [System.Collections.IDictionary] -and $v.Count -gt 0) {
                    $isThresholdObj = $true
                    foreach ($tk in $v.Keys) {
                        if ($tierMetaKeys -notcontains ([string]$tk)) { $isThresholdObj = $false; break }
                    }
                } elseif ($v -is [pscustomobject] -and @($v.PSObject.Properties).Count -gt 0) {
                    $isThresholdObj = $true
                    foreach ($tp in $v.PSObject.Properties) {
                        if ($tierMetaKeys -notcontains $tp.Name) { $isThresholdObj = $false; break }
                    }
                }
                if ($isThresholdObj) { continue }
            }
            if (-not (Test-ZeroCostNode -Node $v -InTierEntry $InTierEntry -ParentKey $ks)) {
                return $false
            }
        }
        return $true
    }

    if ($Node -is [pscustomobject]) {
        if (@($Node.PSObject.Properties).Count -eq 0 -and ($strictCostKeys -contains $ParentKey)) {
            return $false
        }
        foreach ($p in $Node.PSObject.Properties) {
            $ks = $p.Name
            $v = $p.Value
            if ($InTierEntry -and $ks -eq 'tier') {
                $tierMetaKeys = @('type', 'size', 'context', 'threshold', 'min', 'max')
                $isThresholdObj = $false
                if ($v -is [System.Collections.IDictionary] -and $v.Count -gt 0) {
                    $isThresholdObj = $true
                    foreach ($tk in $v.Keys) {
                        if ($tierMetaKeys -notcontains ([string]$tk)) { $isThresholdObj = $false; break }
                    }
                } elseif ($v -is [pscustomobject] -and @($v.PSObject.Properties).Count -gt 0) {
                    $isThresholdObj = $true
                    foreach ($tp in $v.PSObject.Properties) {
                        if ($tierMetaKeys -notcontains $tp.Name) { $isThresholdObj = $false; break }
                    }
                }
                if ($isThresholdObj) { continue }
            }
            if (-not (Test-ZeroCostNode -Node $v -InTierEntry $InTierEntry -ParentKey $ks)) {
                return $false
            }
        }
        return $true
    }

    if (($Node -is [System.Collections.IEnumerable]) -and -not ($Node -is [string])) {
        $childTierFlag = ($ParentKey -eq 'tiers') -or $InTierEntry
        foreach ($elem in $Node) {
            if (-not (Test-ZeroCostNode -Node $elem -InTierEntry $childTierFlag -ParentKey $ParentKey)) {
                return $false
            }
        }
        return $true
    }

    # Any non-numeric, non-null scalar (for example a string price) fails closed
    return $false
}

function Test-ZeroCostMetadata {
    param(
        $CostObj
    )
    if ($null -eq $CostObj) {
        return $false
    }

    $inVal = $null
    $outVal = $null
    $hasInput = $false
    $hasOutput = $false
    if ($CostObj -is [System.Collections.IDictionary]) {
        $hasInput = $CostObj.Contains('input') -and ($null -ne $CostObj['input'])
        $hasOutput = $CostObj.Contains('output') -and ($null -ne $CostObj['output'])
        if ($hasInput) { $inVal = $CostObj['input'] }
        if ($hasOutput) { $outVal = $CostObj['output'] }
    } elseif ($CostObj -is [pscustomobject]) {
        $ip = $CostObj.PSObject.Properties['input']
        $op = $CostObj.PSObject.Properties['output']
        $hasInput = ($null -ne $ip) -and ($null -ne $ip.Value)
        $hasOutput = ($null -ne $op) -and ($null -ne $op.Value)
        if ($hasInput) { $inVal = $ip.Value }
        if ($hasOutput) { $outVal = $op.Value }
    }

    if (-not $hasInput -or -not $hasOutput) {
        return $false
    }
    if (-not (Test-StrictNumericZero -Value $inVal) -or -not (Test-StrictNumericZero -Value $outVal)) {
        return $false
    }

    return (Test-ZeroCostNode -Node $CostObj -InTierEntry $false -ParentKey '')
}

function Get-SkillFrontmatterMetadata {
    param(
        [Parameter(Mandatory = $true)][string]$SkillFilePath
    )

    $folderName = Split-Path -Leaf (Split-Path -Parent $SkillFilePath)
    if (-not (Test-Path $SkillFilePath)) {
        return [pscustomobject]@{ Valid = $false; Name = $folderName; Description = '' }
    }

    $raw = [System.IO.File]::ReadAllText($SkillFilePath, [System.Text.Encoding]::UTF8)
    $fmMatch = [regex]::Match($raw, '\A---\r?\n([\s\S]*?)\r?\n---')
    if (-not $fmMatch.Success) {
        return [pscustomobject]@{ Valid = $false; Name = $folderName; Description = '' }
    }

    $fm = $fmMatch.Groups[1].Value
    $name = $folderName
    $nameMatch = [regex]::Match($fm, '(?m)^name:\s*(.+?)\s*$')
    if ($nameMatch.Success) {
        $candName = $nameMatch.Groups[1].Value.Trim().Trim('"', "'")
        if (-not [string]::IsNullOrWhiteSpace($candName)) {
            $name = $candName
        }
    }

    $desc = ''
    $lines = $fm -split "\r?\n"
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        if ($line -match '^description:\s*(.*)$') {
            $firstRest = $matches[1].Trim()
            $parts = [System.Collections.Generic.List[string]]::new()
            $collectMultiline = $false
            if ($firstRest -match '^[>|][+-]?$' -or [string]::IsNullOrWhiteSpace($firstRest)) {
                $collectMultiline = $true
            } else {
                $parts.Add($firstRest)
                if (($firstRest.StartsWith('"') -and -not ($firstRest.Length -ge 2 -and $firstRest.EndsWith('"'))) -or
                    ($firstRest.StartsWith("'") -and -not ($firstRest.Length -ge 2 -and $firstRest.EndsWith("'")))) {
                    $collectMultiline = $true
                }
            }

            if ($collectMultiline) {
                for ($j = $i + 1; $j -lt $lines.Count; $j++) {
                    $sub = $lines[$j]
                    if ($sub -match '^\s+(.*)$') {
                        $trimmedSub = $matches[1].Trim()
                        if (-not [string]::IsNullOrWhiteSpace($trimmedSub)) {
                            $parts.Add($trimmedSub)
                        }
                    } elseif ([string]::IsNullOrWhiteSpace($sub)) {
                        continue
                    } else {
                        break
                    }
                }
            }

            $joined = ($parts -join ' ').Trim()
            $joined = [regex]::Replace($joined, '\s+', ' ')
            if ($joined.Length -ge 2) {
                if (($joined.StartsWith('"') -and $joined.EndsWith('"')) -or ($joined.StartsWith("'") -and $joined.EndsWith("'"))) {
                    $joined = $joined.Substring(1, $joined.Length - 2).Trim()
                }
            }
            $joined = $joined.Replace('|', '/')
            if ($joined.Length -gt 140) {
                $joined = $joined.Substring(0, 137).TrimEnd() + '...'
            }
            $desc = $joined
            break
        }
    }

    $isValid = (-not [string]::IsNullOrWhiteSpace($name)) -and (-not [string]::IsNullOrWhiteSpace($desc))
    return [pscustomobject]@{
        Valid       = $isValid
        Name        = $name
        Description = $desc
    }
}

function Test-DormantLocalSkill {
    param(
        [string]$SkillName = '',
        [string]$FolderName = ''
    )

    $exactSet = @(
        'origin', 'new-repo', 'share', 'canvas', 'env-setup', 'subscribe', 'sdk',
        'statusline', 'walkthrough-artifacts', 'rename-chat', 'shell',
        'gsd', 'bmad-method', 'addy-agent-skills', 'ecc',
        'blender-skills', 'career-ops', 'ffmpeg-skill', 'lemo-opuscar', 'ppt-master'
    )
    $prefixes = @('bdk-', 'cursor-', 'migrate-', 'create-', 'update-cursor-', 'update-cli-')

    foreach ($cand in @($SkillName, $FolderName)) {
        if ([string]::IsNullOrWhiteSpace($cand)) { continue }
        $low = $cand.Trim().ToLowerInvariant()
        if ($exactSet -contains $low) { return $true }
        if ($low.Contains('cursor')) { return $true }
        if ($low -match '^update-.+-settings$') { return $true }
        foreach ($pfx in $prefixes) {
            if ($low.StartsWith($pfx, [System.StringComparison]::OrdinalIgnoreCase)) {
                return $true
            }
        }
    }
    return $false
}

function Get-DiscoveredLocalSkills {
    param(
        [Parameter(Mandatory = $true)][string]$TargetRoot,
        [string[]]$SkillScanRoots,
        [string[]]$BundledSkillNames = @('concise-output', 'systematic-debugging', 'strict-verification', 'arabic-web-design-media', 'caveman-mode', 'private-mode', 'grilling', 'clean-code-guard', 'test-guard', 'docs-guard', 'ponytail', 'anthropic-hillclimb', 'design-hillclimb', 'rtk', 'caveman', 'graphify', 'superpowers')
    )

    $rootsWithTags = [System.Collections.Generic.List[object]]::new()
    if ($SkillScanRoots -and $SkillScanRoots.Count -gt 0) {
        foreach ($r in $SkillScanRoots) {
            if ([string]::IsNullOrWhiteSpace($r)) { continue }
            $normR = [System.IO.Path]::GetFullPath($r).TrimEnd('\', '/')
            $tag = 'opencode'
            if ($normR -match '(?i)[\\/]\.agents[\\/]skills$') { $tag = 'agents' }
            elseif ($normR -match '(?i)[\\/]\.claude[\\/]skills$') { $tag = 'claude' }
            $rootsWithTags.Add([pscustomobject]@{ Path = $normR; Source = $tag })
        }
    } else {
        $effectiveHome = Initialize-OpenCodeEnv -TargetConfigRoot $TargetRoot
        $rootsWithTags.Add([pscustomobject]@{ Path = [System.IO.Path]::GetFullPath((Join-Path $TargetRoot 'skills')).TrimEnd('\', '/'); Source = 'opencode' })
        $rootsWithTags.Add([pscustomobject]@{ Path = [System.IO.Path]::GetFullPath((Join-Path $effectiveHome '.agents\skills')).TrimEnd('\', '/'); Source = 'agents' })
        $rootsWithTags.Add([pscustomobject]@{ Path = [System.IO.Path]::GetFullPath((Join-Path $effectiveHome '.claude\skills')).TrimEnd('\', '/'); Source = 'claude' })
    }

    $bundledSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    foreach ($bn in $BundledSkillNames) {
        if (-not [string]::IsNullOrWhiteSpace($bn)) { [void]$bundledSet.Add($bn.Trim()) }
    }

    $seenRoots = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    $seenNames = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    $activeList = [System.Collections.Generic.List[object]]::new()
    $dormantSet = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

    foreach ($rt in $rootsWithTags) {
        if (-not $seenRoots.Add($rt.Path)) { continue }
        if (-not (Test-Path $rt.Path)) { continue }

        $dirs = @(Get-ChildItem -Path $rt.Path -Directory -ErrorAction SilentlyContinue | Sort-Object Name)
        foreach ($d in $dirs) {
            $skillMd = Join-Path $d.FullName 'SKILL.md'
            if (-not (Test-Path $skillMd)) { continue }

            $meta = Get-SkillFrontmatterMetadata -SkillFilePath $skillMd
            if (-not $meta.Valid) { continue }

            $canonName = $meta.Name.Trim()
            if ($bundledSet.Contains($canonName) -or $bundledSet.Contains($d.Name)) {
                continue
            }

            if (Test-DormantLocalSkill -SkillName $canonName -FolderName $d.Name) {
                [void]$dormantSet.Add($canonName)
                continue
            }

            if (-not $seenNames.Add($canonName)) {
                continue
            }

            $activeList.Add([pscustomobject]@{
                Name        = $canonName
                Folder      = $d.Name
                Source      = $rt.Source
                Description = $meta.Description
            })
        }
    }

    $sortedActive = @($activeList | Sort-Object -Property @{ Expression = 'Name'; Descending = $false })
    $sortedDormant = @($dormantSet | Sort-Object)
    return [pscustomobject]@{
        ActiveSkills = $sortedActive
        DormantNames = $sortedDormant
    }
}

function Update-DeployedAgentsMdWithLocalSkills {
    param(
        [Parameter(Mandatory = $true)][string]$AgentsMdPath,
        [Parameter(Mandatory = $true)]$Discovery
    )

    if (-not (Test-Path $AgentsMdPath)) {
        throw "Deployed AGENTS.md not found: $AgentsMdPath"
    }

    $raw = [System.IO.File]::ReadAllText($AgentsMdPath, [System.Text.Encoding]::UTF8)
    $cleaned = [regex]::Replace($raw, '\r?\n*<!-- AUTO-DISCOVERED LOCAL SKILLS -->[\s\S]*?<!-- END AUTO-DISCOVERED LOCAL SKILLS -->\r?\n*', "`n")
    $cleaned = $cleaned.TrimEnd()

    $sb = [System.Text.StringBuilder]::new()
    [void]$sb.AppendLine($cleaned)
    [void]$sb.AppendLine('')
    [void]$sb.AppendLine('<!-- AUTO-DISCOVERED LOCAL SKILLS -->')
    [void]$sb.AppendLine('## Auto-Discovered Local Skills (Generated by deploy.ps1)')
    [void]$sb.AppendLine('')

    $active = @($Discovery.ActiveSkills)
    $dormant = @($Discovery.DormantNames)

    if ($active.Count -gt 0) {
        [void]$sb.AppendLine('| Skill | Source | Purpose / Trigger |')
        [void]$sb.AppendLine('|---|---|---|')
        foreach ($s in $active) {
            $safeDesc = ([string]$s.Description).Replace('|', '/').Trim()
            [void]$sb.AppendLine(('| `{0}` | `{1}` | {2} |' -f $s.Name, $s.Source, $safeDesc))
        }
    } else {
        [void]$sb.AppendLine('No additional local/community skills were detected during deploy. Run `.\workflow\install-community-skills.ps1` to install the curated community skill pack, then re-run `.\workflow\deploy.ps1`.')
    }

    if ($dormant.Count -gt 0) {
        $bdkItems = @($dormant | Where-Object { $_ -like 'bdk-*' })
        $otherDormant = @($dormant | Where-Object { $_ -notlike 'bdk-*' })
        $summaryTokens = [System.Collections.Generic.List[string]]::new()
        if ($bdkItems.Count -gt 0) {
            $summaryTokens.Add(('`bdk-*` ({0})' -f $bdkItems.Count))
        }
        foreach ($od in $otherDormant) {
            $summaryTokens.Add(('`{0}`' -f $od))
        }
        [void]$sb.AppendLine('')
        [void]$sb.AppendLine(('_Dormant IDE/platform skills ignored unless explicitly requested ({0}): {1}._' -f $dormant.Count, ($summaryTokens -join ', ')))
    }

    [void]$sb.AppendLine('<!-- END AUTO-DISCOVERED LOCAL SKILLS -->')
    Write-Utf8NoBom -Path $AgentsMdPath -Content $sb.ToString()
}

function Resolve-PowerShellExecutable {
    $candidates = [System.Collections.Generic.List[string]]::new()

    if ($PSHome -and -not [string]::IsNullOrWhiteSpace($PSHome)) {
        if ($PSVersionTable.PSEdition -eq 'Core') {
            $candidates.Add((Join-Path $PSHome 'pwsh.exe'))
            $candidates.Add((Join-Path $PSHome 'pwsh'))
        } else {
            $candidates.Add((Join-Path $PSHome 'powershell.exe'))
        }
    }

    try {
        $procFile = [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
        if ($procFile -and ((Split-Path -Leaf $procFile) -match '^(?i)(pwsh|powershell)(\.exe)?$')) {
            $candidates.Add($procFile)
        }
    } catch {}

    if ($env:SystemRoot -and -not [string]::IsNullOrWhiteSpace($env:SystemRoot)) {
        $candidates.Add((Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'))
    }

    foreach ($c in $candidates) {
        if ($c -and (Test-Path $c)) {
            return $c
        }
    }

    foreach ($cmdName in @('pwsh', 'powershell')) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source -and (Test-Path $cmd.Source)) {
            return $cmd.Source
        }
    }

    throw 'PowerShell executable not found via $PSHome, current process, SystemRoot, or PATH.'
}

function Get-PowerShellBaseArgs {
    if ($env:OS -eq 'Windows_NT' -or ([System.Environment]::OSVersion.Platform -eq [System.PlatformID]::Win32NT)) {
        return @('-NoProfile', '-ExecutionPolicy', 'Bypass')
    }
    return @('-NoProfile')
}

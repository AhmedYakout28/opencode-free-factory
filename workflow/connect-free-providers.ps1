<#
.SYNOPSIS
    Interactive batch wizard to connect recommended free and opt-in free-tier OpenCode providers,
    validate and import API keys safely without exposing secrets, probe models, and deploy live.
#>

param(
    [string]$ConfigRoot = (Split-Path -Parent $PSScriptRoot),
    [string[]]$Providers,
    [ValidateSet('All', 'StrictZeroOnly', 'DevTiersOnly', 'ExtraGateways', 'GoogleOnly', 'OmniRoute')]
    [string]$Group = 'All',
    [string]$OmniRouteEndpoint = 'http://localhost:20128/v1',
    [switch]$ReconnectExisting,
    [switch]$StatusOnly,
    [switch]$AuditSkills,
    [switch]$NoBrowser,
    [switch]$NoSync,
    [switch]$SkipKeyVerify,
    [string]$CliPath,
    [string[]]$ExtraCliArgs = @(),
    [hashtable]$NonInteractiveKeys,
    [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
[void](Initialize-OpenCodeEnv -TargetConfigRoot $ConfigRoot)
$psExe = Resolve-PowerShellExecutable
$psBaseArgs = Get-PowerShellBaseArgs

if (-not $CliPath -and (-not ($AuditSkills -and -not $StatusOnly))) {
    $CliPath = Resolve-OpenCodeCli
}

$providerCatalog = @(
    [pscustomobject]@{
        Order       = 1
        Id          = 'nvidia'
        Label       = 'Nvidia'
        CostClass   = 'zero_billing'
        EnvName     = 'NVIDIA_API_KEY'
        PrefixHint  = 'nvapi-'
        KeyUrl      = 'https://build.nvidia.com/settings/api-keys'
        SampleModel = 'nvidia/minimaxai/minimax-m3.1-flash'
        Hint        = 'Sign in -> click Generate API Key -> copy nvapi-... key (~40 RPM, 31 $0/0 models).'
    },
    [pscustomobject]@{
        Order       = 2
        Id          = 'openrouter'
        Label       = 'OpenRouter'
        CostClass   = 'zero_billing'
        EnvName     = 'OPENROUTER_API_KEY'
        PrefixHint  = 'sk-or-v1-'
        KeyUrl      = 'https://openrouter.ai/settings/keys'
        SampleModel = 'openrouter/nvidia/nemotron-3.5-super-vl:free'
        Hint        = 'Sign in -> Keys -> Create Key (only :free models used, 50 req/day without $10 credit).'
    },
    [pscustomobject]@{
        Order       = 3
        Id          = 'kilo'
        Label       = 'Kilo Gateway'
        CostClass   = 'zero_billing'
        EnvName     = 'KILO_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://app.kilo.ai/'
        SampleModel = 'kilo/kilo-auto/free'
        Hint        = 'Sign in -> Profile (personal account) -> scroll to bottom -> copy API Key.'
    },
    [pscustomobject]@{
        Order       = 4
        Id          = 'aihubmix'
        Label       = 'AIHubMix'
        CostClass   = 'zero_billing'
        EnvName     = 'AIHUBMIX_API_KEY'
        PrefixHint  = 'sk-'
        KeyUrl      = 'https://aihubmix.com/'
        SampleModel = 'aihubmix/coding-glm-5.3-free'
        Hint        = 'Log in -> Console / Dashboard -> API Keys -> Create New Secret Key (live-verified coding-glm-5.3/5.2-free).'
    },
    [pscustomobject]@{
        Order       = 6
        Id          = 'zai'
        Label       = 'Z.AI'
        CostClass   = 'zero_billing'
        EnvName     = 'ZHIPU_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://z.ai/manage-apikey/apikey-list'
        SampleModel = 'zai/glm-4.7-flash'
        Hint        = 'Sign in -> Create API Key (free GLM Flash models).'
    },
    [pscustomobject]@{
        Order       = 7
        Id          = 'cohere'
        Label       = 'Cohere'
        CostClass   = 'zero_billing'
        EnvName     = 'COHERE_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://dashboard.cohere.com/api-keys'
        SampleModel = 'cohere/command-a-plus-05-2026'
        Hint        = 'Sign in -> API Keys -> copy non-commercial Trial key (1,000 req/month cap, no credit card; overflow backup only).'
    },
    [pscustomobject]@{
        Order       = 8
        Id          = 'groq'
        Label       = 'Groq'
        CostClass   = 'dev_free_tier_only'
        EnvName     = 'GROQ_API_KEY'
        PrefixHint  = 'gsk_'
        KeyUrl      = 'https://console.groq.com/keys'
        SampleModel = 'groq/openai/gpt-oss-120b'
        Hint        = 'Sign in (Free Developer tier, no card) -> API Keys -> Create API Key.'
    },
    [pscustomobject]@{
        Order       = 9
        Id          = 'inferx'
        Label       = 'InferX'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'INFERX_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://model.inferx.net/catalog/endpoints'
        SampleModel = 'inferx/Qwen3-Coder-Next-FP8-no-thinking'
        Hint        = 'Sign up on inferx.net -> Dashboard -> API Keys (11 $0/0 tool-call models).'
    },
    [pscustomobject]@{
        Order       = 12
        Id          = 'tokenharbor'
        Label       = 'Token Harbor'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'TOKENHARBOR_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://tokenharbor.ai/'
        SampleModel = 'tokenharbor/deepseek-v4.1-flash:free'
        Hint        = 'Sign up -> Dashboard -> API Keys (deepseek-v4.1-flash:free, mimo-v2.6-flash:free).'
    },
    [pscustomobject]@{
        Order       = 13
        Id          = 'orcarouter'
        Label       = 'OrcaRouter'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'ORCAROUTER_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://www.orcarouter.ai/'
        SampleModel = 'orcarouter/free'
        Hint        = 'Sign up (no card, Hacker free tier) -> Dashboard -> API Keys.'
    },
    [pscustomobject]@{
        Order       = 14
        Id          = 'unorouter'
        Label       = 'UnoRouter'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'UNOROUTER_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://unorouter.com/'
        SampleModel = 'unorouter/nemotron-3-ultra-550b-a55b:free'
        Hint        = 'Sign up -> Dashboard -> API Keys (free rotating models).'
    },
    [pscustomobject]@{
        Order       = 15
        Id          = 'amd-tokenlab'
        Label       = 'AMD Token Lab'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'AMD_TOKENLAB_API_KEY'
        PrefixHint  = 'tl-'
        KeyUrl      = 'https://notebooks.amd.com/tokenlab'
        SampleModel = 'amd-tokenlab/DeepSeek-V4.1-Flash'
        Hint        = 'Join AMD AI Developer Program (no card, 30-day points budget, 20 RPM) -> Token Lab -> create API key (tl-...).'
    },
    [pscustomobject]@{
        Order       = 16
        Id          = 'inferall'
        Label       = 'InferAll'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'INFERALL_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://inferall.ai/'
        SampleModel = 'inferall/nvidia/nemotron-3.5-super-vl-120b-a12b'
        Hint        = 'Sign up (no card: 25 free trial calls, then 25-50 open-NIM req/day; returns HTTP 402 if trial/billing state blocks) -> API Keys.'
    },
    [pscustomobject]@{
        Order       = 17
        Id          = 'pendra'
        Label       = 'Pendra'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'PENDRA_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://pendra.ai/'
        SampleModel = 'pendra/deepseek-v4-flash'
        Hint        = 'Personal-use restricted; worker models vary by account (press Enter to skip unless personal-use eligibility and working models are verified).'
    },
    [pscustomobject]@{
        Order       = 18
        Id          = 'google'
        Label       = 'Google AI Studio'
        CostClass   = 'google_free_tier_only'
        Tag         = 'GoogleFreeTier'
        EnvName     = 'GEMINI_API_KEY'
        PrefixHint  = 'AIza'
        KeyUrl      = 'https://aistudio.google.com/apikey'
        SampleModel = 'google/gemini-3.5-flash-lite'
        Hint        = 'Create GEMINI_API_KEY in Google AI Studio on a project with GCP Billing DISABLED (free-tier RPM/TPM/RPD quotas; prompts may be used by Google to improve products).'
    },
    [pscustomobject]@{
        Order       = 19
        Id          = 'omniroute'
        Label       = 'OmniRoute Cloud Proxy (Opt-In)'
        CostClass   = 'omniroute_free_proxy'
        Tag         = 'OmniRoute'
        EnvName     = 'OMNIROUTE_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'http://localhost:20128'
        SampleModel = 'omniroute/free-stack'
        Hint        = 'OPTIONAL local cloud proxy gateway. Enable freeAccessPolicy=strict or Free Stack ($0) combos ONLY in OmniRoute and set OPENCODE_OMNIROUTE_FREE_CONFIRMED=true.'
    },
    [pscustomobject]@{
        Order       = 20
        Id          = 'llm7'
        Label       = 'LLM7.io (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'LLM7_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://llm7.io/'
        SampleModel = 'llm7/default'
        Hint        = 'OPTIONAL zero-card candidate (trains_on_data=unknown). Requires -ProbeLive and hard_stop_verified before admission into active routing.'
    },
    [pscustomobject]@{
        Order       = 21
        Id          = 'agnes'
        Label       = 'Agnes AI (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'AGNES_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://agnes-ai.com/en/docs/overview'
        SampleModel = 'agnes/agnes-2.5-flash'
        Hint        = 'OPTIONAL zero-card candidate (WARNING: trains_on_data=true; automatically excluded under OPENCODE_PRIVACY_MODE=true). Requires -ProbeLive and hard_stop_verified before admission.'
    },
    [pscustomobject]@{
        Order       = 22
        Id          = 'vaaya'
        Label       = 'Vaaya (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'VAAYA_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://vaaya.ai/'
        SampleModel = 'vaaya/default:free'
        Hint        = 'OPTIONAL zero-card candidate (GitHub sign-in >=90d, 200K TPD / 30 RPM, :free models only). Requires -ProbeLive and hard_stop_verified before admission.'
    },
    [pscustomobject]@{
        Order       = 23
        Id          = 'ovhcloud'
        Label       = 'OVHcloud AI Endpoints (Keyless Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'OVHCLOUD_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://endpoints.ai.cloud.ovh.net/'
        SampleModel = 'ovhcloud/default'
        Hint        = 'OPTIONAL keyless anonymous emergency tail fallback (2 RPM/model; send NO Authorization header). Requires -ProbeLive and hard_stop_verified before admission.'
    },
    [pscustomobject]@{
        Order       = 24
        Id          = 'cloudflare-ai'
        Label       = 'Cloudflare Workers AI (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'CLOUDFLARE_API_TOKEN'
        PrefixHint  = ''
        KeyUrl      = 'https://dash.cloudflare.com/'
        SampleModel = 'cloudflare-ai/default'
        Hint        = 'OPTIONAL zero-card candidate (10K Neurons/day hard-stop; excludes the 7 Workers-Paid-only models). Requires -ProbeLive and hard_stop_verified before admission.'
    },
    [pscustomobject]@{
        Order       = 25
        Id          = 'tokenrouter'
        Label       = 'TokenRouter (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'TOKENROUTER_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://tokenrouter.com/'
        SampleModel = 'tokenrouter/z-ai/glm-5.3-free'
        Hint        = 'OPTIONAL email-only zero-card candidate (z-ai/glm-5.3-free $0/0 tool-call). Requires -ProbeLive and hard_stop_verified before admission.'
    },
    [pscustomobject]@{
        Order       = 26
        Id          = 'kenari'
        Label       = 'Kenari (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'KENARI_API_KEY'
        PrefixHint  = 'kn-'
        KeyUrl      = 'https://kenari.id/'
        SampleModel = 'kenari/glm-4-7-flash:free'
        Hint        = 'OPTIONAL zero-card candidate (~50 RPD, kn- prefix, :free models: nemotron-3-ultra-550b-a55b:free, glm-4-7-flash:free). Requires -ProbeLive and hard_stop_verified.'
    },
    [pscustomobject]@{
        Order       = 27
        Id          = 'zenmux'
        Label       = 'ZenMux (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'ZENMUX_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://zenmux.ai/'
        SampleModel = 'zenmux/z-ai/glm-4.7-flash-free'
        Hint        = 'OPTIONAL email-only zero-card candidate (z-ai/glm-4.7-flash-free, z-ai/glm-4.6v-flash-free). Requires -ProbeLive and hard_stop_verified.'
    },
    [pscustomobject]@{
        Order       = 29
        Id          = 'requesty'
        Label       = 'Requesty (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'REQUESTY_API_KEY'
        PrefixHint  = ''
        KeyUrl      = 'https://app.requesty.ai/api-keys'
        SampleModel = 'requesty/gemma-4-31b-it'
        Hint        = 'OPTIONAL unified gateway candidate (nemotron-3-ultra-550b-a55b, gemma-4-31b-it). Requires -ProbeLive and hard_stop_verified.'
    },
    [pscustomobject]@{
        Order       = 30
        Id          = 'meganova'
        Label       = 'MegaNova (Optional Candidate)'
        CostClass   = 'zero_billing'
        Tag         = 'ExtraGateway'
        EnvName     = 'MEGANOVA_API_KEY'
        PrefixHint  = 'sk-'
        KeyUrl      = 'https://meganova.ai/'
        SampleModel = 'meganova/mistralai/Mistral-Small-3.2-24B-Instruct-2506'
        Hint        = 'OPTIONAL zero-card Tier-1 free open-weight models (<100B, $0/0 models only). Requires -ProbeLive and hard_stop_verified.'
    }
)

function Test-OmniRouteModelsProbe {
    param(
        [string]$Endpoint = 'http://localhost:20128/v1',
        [int]$TimeoutSec = 5
    )
    $cleanEndpoint = if ($Endpoint) { $Endpoint.TrimEnd('/') } else { 'http://localhost:20128/v1' }
    $modelsUrl = "$cleanEndpoint/models"
    try {
        $resp = Invoke-RestMethod -Uri $modelsUrl -Method Get -TimeoutSec $TimeoutSec -ErrorAction Stop
        $models = @()
        if ($resp -is [System.Array]) {
            $models = @($resp)
        } elseif ($null -ne $resp -and $resp.PSObject.Properties['data'] -and $null -ne $resp.data) {
            $models = @($resp.data)
        }
        return [pscustomobject]@{
            Reachable  = $true
            Endpoint   = $cleanEndpoint
            ModelCount = $models.Count
            Models     = $models
            Error      = $null
        }
    } catch {
        return [pscustomobject]@{
            Reachable  = $false
            Endpoint   = $cleanEndpoint
            ModelCount = 0
            Models     = @()
            Error      = $_.Exception.Message
        }
    }
}

function Get-ExportedCredentialsSafe {
    param(
        [string]$Cli,
        [string[]]$ExtraArgs = @()
    )
    $prevErr = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $raw = (& $Cli auth export @ExtraArgs 2>$null) -join "`n"
    } finally {
        $ErrorActionPreference = $prevErr
    }
    if ([string]::IsNullOrWhiteSpace($raw)) {
        return @{}
    }
    $parsed = $null
    try {
        $parsed = ConvertFrom-Json -InputObject $raw
    } catch {
        return @{}
    }
    $map = @{}
    foreach ($item in @($parsed)) {
        if (-not $item -or -not $item.integrationID) { continue }
        $pid0 = [string]$item.integrationID
        if (-not $map.ContainsKey($pid0)) {
            $map[$pid0] = [System.Collections.Generic.List[object]]::new()
        }
        $vType = if ($item.value -and $item.value.type) { [string]$item.value.type } else { 'unknown' }
        $map[$pid0].Add([pscustomobject]@{
            Id     = [string]$item.id
            Label  = [string]$item.label
            Active = [bool]$item.active
            Type   = $vType
        })
    }
    return $map
}

function Convert-SecureStringToPlainText {
    param(
        [Parameter(Mandatory = $true)][System.Security.SecureString]$SecureValue
    )
    $bstr = [IntPtr]::Zero
    try {
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
        if ($bstr -ne [IntPtr]::Zero) {
            [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
        }
    }
}

function Format-CleanedApiKey {
    param(
        [AllowEmptyString()][string]$RawInput,
        [string]$EnvName
    )
    if ($null -eq $RawInput) {
        return [pscustomobject]@{ Valid = $false; Reason = 'Empty input.'; CleanKey = ''; MaskedPreview = '' }
    }
    $k = $RawInput.Trim()
    $k = $k.Trim('"', "'")
    if ($k -match '^(?i)export\s+(.+)$') {
        $k = $matches[1].Trim()
    }
    if ($EnvName -and $k.StartsWith("$EnvName=", [System.StringComparison]::OrdinalIgnoreCase)) {
        $k = $k.Substring($EnvName.Length + 1).Trim().Trim('"', "'")
    }
    if ($k -match '^(?i)bearer\s+(.+)$') {
        $k = $matches[1].Trim()
    }
    if ([string]::IsNullOrWhiteSpace($k)) {
        return [pscustomobject]@{ Valid = $false; Reason = 'API key is empty.'; CleanKey = ''; MaskedPreview = '' }
    }
    if ($k -match '^(?i)https?://') {
        return [pscustomobject]@{ Valid = $false; Reason = 'Input looks like a URL, not an API key.'; CleanKey = ''; MaskedPreview = '' }
    }
    if ($k -match '\s') {
        return [pscustomobject]@{ Valid = $false; Reason = 'API key contains whitespace or line breaks.'; CleanKey = ''; MaskedPreview = '' }
    }
    if ($k -match '[^\x21-\x7E]') {
        return [pscustomobject]@{ Valid = $false; Reason = 'API key contains non-ASCII or control characters.'; CleanKey = ''; MaskedPreview = '' }
    }
    if ($k.Length -lt 10) {
        return [pscustomobject]@{ Valid = $false; Reason = "API key looks too short ($($k.Length) chars)."; CleanKey = ''; MaskedPreview = '' }
    }

    $head = $k.Substring(0, [Math]::Min(4, $k.Length))
    $tail = if ($k.Length -ge 6) { $k.Substring($k.Length - 2) } else { '' }
    $masked = "${head}****${tail} [len=$($k.Length)]"
    return [pscustomobject]@{
        Valid         = $true
        Reason        = 'OK'
        CleanKey      = $k
        MaskedPreview = $masked
    }
}

function Remove-ProviderCredentials {
    param(
        [string]$Cli,
        [string]$ProviderId,
        [array]$ExistingCreds,
        [string[]]$ExtraArgs = @()
    )
    foreach ($cred in @($ExistingCreds)) {
        if (-not $cred.Id) { continue }
        $prevErr = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $logoutOut = (& $Cli auth logout $ProviderId $cred.Id @ExtraArgs 2>&1 | Out-String)
            $code = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevErr
        }
        if ($code -ne 0) {
            throw "Failed to remove existing credential '$($cred.Id)' for '$ProviderId': $($logoutOut.Trim())"
        }
    }
}

function Import-ProviderApiKey {
    param(
        [string]$Cli,
        [string]$ProviderId,
        [string]$Label,
        [string]$CleanKey,
        [string[]]$ExtraArgs = @()
    )
    $credId = 'cred_' + ([guid]::NewGuid().ToString('N').Substring(0, 24))
    $credObj = [pscustomobject]@{
        id            = $credId
        integrationID = $ProviderId
        label         = $Label
        active        = $true
        value         = [pscustomobject]@{
            type = 'key'
            key  = $CleanKey
        }
    }
    # Force JSON array wrapper explicitly because PS 5.1 unwraps single-item arrays in ConvertTo-Json
    $jsonPayload = '[' + ($credObj | ConvertTo-Json -Depth 5 -Compress) + ']'
    $prevOutEnc = $OutputEncoding
    $prevErr = $ErrorActionPreference
    $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $ErrorActionPreference = 'Continue'
    try {
        $impOut = ($jsonPayload | & $Cli auth import @ExtraArgs 2>&1 | Out-String)
        $code = $LASTEXITCODE
    } finally {
        $OutputEncoding = $prevOutEnc
        $ErrorActionPreference = $prevErr
    }
    if ($code -ne 0) {
        throw "auth import failed for '$ProviderId' (exit=$code): $($impOut.Trim())"
    }
    return $credId
}

function Test-ProviderAuthFailureOutput {
    param(
        [string]$Text
    )
    if ([string]::IsNullOrEmpty($Text)) { return $false }
    return ($Text -match '(?i)(\bHTTP(?:\/[\d.]+)?\s+401\b|\bstatus(?:Code)?["'']?\s*[:=]\s*401\b|\bunauthorized\b|invalid[_\s-]*api[_\s-]*key|authentication\s*failed|invalid\s*token)')
}

function Test-StoredProviderKey {
    param(
        [string]$Cli,
        [string]$SampleModel,
        [string[]]$ExtraArgs = @()
    )
    $argsList = @('run', '--standalone', '--auto', '--archived', '--format', 'json', '-m', $SampleModel, 'Reply with the single word PONG and nothing else.')
    if ($ExtraArgs -and $ExtraArgs.Count -gt 0) {
        $argsList += $ExtraArgs
    }
    $probeCfgDir = Join-Path $env:TEMP ('ocf-probe-cfg-' + [guid]::NewGuid().ToString('N'))
    $prevProbeCfgEnv = [Environment]::GetEnvironmentVariable('OPENCODE_CONFIG_DIR')
    try {
        New-Item -ItemType Directory -Path $probeCfgDir -Force | Out-Null
        Write-Utf8NoBom -Path (Join-Path $probeCfgDir 'opencode.json') -Content '{"plugins":[]}'
        $env:OPENCODE_CONFIG_DIR = $probeCfgDir
        $probe = Invoke-OpenCodeCaptured -CliPath $Cli -Arguments $argsList -WorkingDirectory $ConfigRoot -TimeoutSeconds 18
    } catch {
        return [pscustomobject]@{
            AuthFailed = $false
            ProbeOk    = $false
            Detail     = "Stored (probe skipped after local IO warning: $($_.Exception.Message))"
        }
    } finally {
        if ($null -eq $prevProbeCfgEnv) {
            Remove-Item Env:OPENCODE_CONFIG_DIR -ErrorAction SilentlyContinue
        } else {
            $env:OPENCODE_CONFIG_DIR = $prevProbeCfgEnv
        }
        if (Test-Path $probeCfgDir) {
            Remove-Item -Path $probeCfgDir -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    $combined = "$($probe.StdOut)`n$($probe.StdErr)"
    if (Test-ProviderAuthFailureOutput -Text $combined) {
        return [pscustomobject]@{ AuthFailed = $true; ProbeOk = $false; Detail = 'Provider returned an authentication error.' }
    }
    $zeroCheck = Test-LiveProbeZeroCostResult -Probe $probe -CandidateBaseId $SampleModel
    $ok = $zeroCheck.Valid
    return [pscustomobject]@{
        AuthFailed = $false
        ProbeOk    = $ok
        Detail     = if ($ok) { "Live zero-cost PONG verified ($($probe.ElapsedMs)ms)" } else { "Stored (probe deferred: $($zeroCheck.Reason))" }
    }
}

function Invoke-SkillsAndPluginsAudit {
    param(
        [Parameter(Mandatory = $true)][string]$RootDir
    )
    Write-Host ''
    Write-Host '=== SKILLS, PLUGINS & EFFICIENCY AUDIT ===' -ForegroundColor Cyan

    $ocPath = Join-Path $RootDir 'opencode.json'
    if (Test-Path $ocPath) {
        try {
            $ocCfg = Read-JsonFile -Path $ocPath
            $pkgs = @(Get-ConfiguredPluginPackages -OpencodeCfg $ocCfg)
            Write-Host ("  Active Plugins ({0}): {1}" -f $pkgs.Count, ($pkgs -join ', ')) -ForegroundColor Green
        } catch {
            Write-Host ("  [WARN] Could not inspect opencode.json plugins: {0}" -f $_.Exception.Message) -ForegroundColor Yellow
        }
    }

    $homeDir = Get-OpenCodeHomeDir
    $skillRoots = @(
        [pscustomobject]@{ Label = 'Repo Bundled'; Path = (Join-Path $RootDir 'skills') },
        [pscustomobject]@{ Label = 'OpenCode Live'; Path = (Join-Path $homeDir '.config\opencode\skills') },
        [pscustomobject]@{ Label = 'Host .agents'; Path = (Join-Path $homeDir '.agents\skills') },
        [pscustomobject]@{ Label = 'Host .claude'; Path = (Join-Path $homeDir '.claude\skills') }
    )
    foreach ($sr in $skillRoots) {
        if (Test-Path $sr.Path) {
            $names = @(Get-ChildItem -Path $sr.Path -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path (Join-Path $_.FullName 'SKILL.md') } | Select-Object -ExpandProperty Name | Sort-Object)
            Write-Host ("  {0,-14} ({1,2} skills): {2}" -f $sr.Label, $names.Count, ($names -join ', ')) -ForegroundColor Gray
        } else {
            Write-Host ("  {0,-14} ( 0 skills): <not created>" -f $sr.Label) -ForegroundColor DarkGray
        }
    }

    $tierS = @('concise-output', 'systematic-debugging', 'strict-verification', 'arabic-web-design-media', 'caveman-mode')
    $repoSkillsDir = Join-Path $RootDir 'skills'
    $missingTierS = @($tierS | Where-Object { -not (Test-Path (Join-Path $repoSkillsDir "$_\SKILL.md")) })
    if ($missingTierS.Count -eq 0) {
        Write-Host ("  [PASS] Tier-S bundled efficiency skills ready: {0}" -f ($tierS -join ', ')) -ForegroundColor Green
    } else {
        Write-Host ("  [WARN] Missing Tier-S bundled skills: {0}" -f ($missingTierS -join ', ')) -ForegroundColor Yellow
    }

    Write-Host '  Top GitHub Additions (see workflow\SKILLS-AND-PLUGINS-GUIDE.md):' -ForegroundColor Cyan
    Write-Host '    - JuliusBrussee/caveman (~65% output token savings on verbose models)'
    Write-Host '    - rtk-ai/rtk (60-90% terminal output token compression)'
    Write-Host '    - obra/superpowers (selective TDD & brainstorming skills)'
    Write-Host '  Guides: workflow\MODEL-BENCHMARKS-GUIDE.md | workflow\SKILLS-AND-PLUGINS-GUIDE.md' -ForegroundColor Gray
}

if ($AuditSkills -and -not $StatusOnly) {
    Invoke-SkillsAndPluginsAudit -RootDir $ConfigRoot
    exit 0
}

$credsByProvider = Get-ExportedCredentialsSafe -Cli $CliPath -ExtraArgs $ExtraCliArgs

$totalProviders = $providerCatalog.Count

if ($StatusOnly) {
    $googleGateConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED') -eq 'true')
    Write-Host '=== OPENCODE FREE PROVIDERS CONNECTION STATUS ===' -ForegroundColor Cyan
    Write-Host ("  00. {0,-12} | {1,-16} | {2,-21} | Built-in free models (no key required; resetting 00:00 UTC)" -f 'opencode', 'BUILT-IN ACTIVE', 'zero_billing') -ForegroundColor Green
    foreach ($p in $providerCatalog) {
        $isConn = $credsByProvider.ContainsKey($p.Id)
        $statusText = if ($isConn) { 'CONNECTED' } else { 'NOT CONNECTED' }
        $color = if ($isConn) { 'Green' } else { 'Yellow' }
        $extraNote = ''
        if ($p.Id -eq 'google') {
            $gateStr = if ($googleGateConfirmed) { 'OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true' } else { 'gate=LOCKED (strict-free-no-copilot default)' }
            $extraNote = " [$gateStr]"
        } elseif ($p.Id -eq 'omniroute') {
            $orGate = ([Environment]::GetEnvironmentVariable('OPENCODE_OMNIROUTE_FREE_CONFIRMED') -eq 'true')
            $orStr = if ($orGate) { 'OPENCODE_OMNIROUTE_FREE_CONFIRMED=true' } else { 'gate=LOCKED (opt-in cloud proxy; freeAccessPolicy=strict required)' }
            $extraNote = " [$orStr]"
        }
        Write-Host ("  {0,2}. {1,-12} | {2,-16} | {3,-21} | {4}{5}" -f $p.Order, $p.Id, $statusText, $p.CostClass, $p.KeyUrl, $extraNote) -ForegroundColor $color
    }
    Write-Host ''
    Write-Host '  Note: Google Free Tier requires Billing DISABLED on the GCP project and explicit OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true opt-in.' -ForegroundColor Gray
    Write-Host '  Note: foxswat/opencode-qwen-auth v0.3.4 targets OpenCode v1 SDK (@opencode-ai/plugin ^1.0.150); not compatible with v2.4.5 plugins[].' -ForegroundColor Gray
    if ($AuditSkills) {
        Invoke-SkillsAndPluginsAudit -RootDir $ConfigRoot
    }
    exit 0
}

$normalizedProviders = @()
if ($Providers -and $Providers.Count -gt 0) {
    $normalizedProviders = @(
        $Providers |
        ForEach-Object { ([string]$_) -split '[,;]' } |
        ForEach-Object { $_.Trim().ToLowerInvariant() } |
        Where-Object { $_ } |
        Select-Object -Unique
    )
}
$explicitProvidersRequested = ($normalizedProviders.Count -gt 0)
$effectiveReconnect = ($ReconnectExisting -or $explicitProvidersRequested)
$validProviderIds = @($providerCatalog | ForEach-Object { $_.Id })
if ($explicitProvidersRequested) {
    $unknownProviders = @($normalizedProviders | Where-Object { $validProviderIds -notcontains $_ })
    if ($unknownProviders.Count -gt 0) {
        Write-Host ("[WARN] Unknown provider(s): {0}. Valid IDs: {1}" -f ($unknownProviders -join ', '), ($validProviderIds -join ', ')) -ForegroundColor Yellow
    }
}

$selected = @($providerCatalog | Where-Object {
    if ($_.Id -eq 'omniroute' -and $Group -ne 'OmniRoute' -and ($normalizedProviders -notcontains 'omniroute')) { return $false }
    if ($Group -eq 'StrictZeroOnly' -and $_.CostClass -ne 'zero_billing') { return $false }
    if ($Group -eq 'DevTiersOnly' -and $_.CostClass -ne 'dev_free_tier_only') { return $false }
    if ($Group -eq 'ExtraGateways' -and $_.Tag -ne 'ExtraGateway') { return $false }
    if ($Group -eq 'GoogleOnly' -and $_.Id -ne 'google') { return $false }
    if ($Group -eq 'OmniRoute' -and $_.Id -ne 'omniroute') { return $false }
    if ($explicitProvidersRequested) { return ($normalizedProviders -contains $_.Id) }
    return $true
})

if ($selected.Count -eq 0) {
    if ($explicitProvidersRequested) {
        Write-Host ("[FAIL] No valid providers matched: {0}" -f ($normalizedProviders -join ', ')) -ForegroundColor Red
        exit 1
    }
    Write-Host '[WARN] No matching providers selected.' -ForegroundColor Yellow
    exit 0
}

$hasOmniRouteSelected = (@($selected | Where-Object { $_.Id -eq 'omniroute' }).Count -gt 0)
if ($hasOmniRouteSelected) {
    Write-Host '[WARN] OmniRoute is an OPTIONAL local cloud proxy (http://localhost:20128/v1). You MUST enable freeAccessPolicy=strict or Free Stack ($0) combos ONLY inside OmniRoute to prevent paid spillover.' -ForegroundColor Yellow
    $omniConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_OMNIROUTE_FREE_CONFIRMED') -eq 'true')
    if (-not $omniConfirmed) {
        Write-Host "[FAIL] OmniRoute opt-in blocked (fail-closed): set `$env:OPENCODE_OMNIROUTE_FREE_CONFIRMED='true' after confirming freeAccessPolicy=strict / `$0 combos only." -ForegroundColor Red
        exit 1
    }
    $omniProbe = Test-OmniRouteModelsProbe -Endpoint $OmniRouteEndpoint
    if ((-not $omniProbe.Reachable) -or ($omniProbe.ModelCount -le 0)) {
        Write-Host ("[FAIL] OmniRoute live probe failed at {0}/models ({1}; models={2}). Start OmniRoute with free combos enabled first." -f $OmniRouteEndpoint.TrimEnd('/'), $omniProbe.Error, $omniProbe.ModelCount) -ForegroundColor Red
        exit 1
    }
    Write-Host ("[PASS] OmniRoute live /v1/models probe succeeded ({0} model(s) discovered at {1})." -f $omniProbe.ModelCount, $OmniRouteEndpoint) -ForegroundColor Green
    if ($WhatIf -and -not $NonInteractiveKeys) {
        Write-Host '[WHATIF] OmniRoute opt-in confirmed and live probe passed; zero config modified.' -ForegroundColor Cyan
        exit 0
    }
}

Write-Host '======================================================================' -ForegroundColor Cyan
Write-Host ("   OPENCODE FREE PROVIDERS BATCH SETUP WIZARD ({0} PROVIDERS)          " -f $totalProviders) -ForegroundColor Cyan
Write-Host '======================================================================' -ForegroundColor Cyan
Write-Host "CLI: $CliPath"
Write-Host "Target Group: $Group ($($selected.Count) providers)"
if (-not $NonInteractiveKeys) {
    Write-Host 'Tips: Keys are masked on input. Type "c" + Enter to paste from Clipboard, Enter to skip, or "q" to finish.' -ForegroundColor Gray
    Write-Host 'Tip: To replace an existing key for specific provider(s), run: .\workflow\connect-free-providers.ps1 -Providers <id1>,<id2>' -ForegroundColor Gray
}
Write-Host ''

$storedNow = [System.Collections.Generic.List[string]]::new()
$skippedNow = [System.Collections.Generic.List[string]]::new()
$quitEarly = $false

foreach ($prov in $selected) {
    if ($quitEarly) { break }

    $alreadyConn = $credsByProvider.ContainsKey($prov.Id)
    if ($alreadyConn -and -not $effectiveReconnect) {
        Write-Host ("[SKIP] {0}/{1} {2,-12} already connected in OpenCode." -f $prov.Order, $totalProviders, $prov.Id) -ForegroundColor Green
        $skippedNow.Add($prov.Id)
        continue
    }

    if ($NonInteractiveKeys) {
        if (-not $NonInteractiveKeys.ContainsKey($prov.Id)) {
            $skippedNow.Add($prov.Id)
            continue
        }
        $rawKey = [string]$NonInteractiveKeys[$prov.Id]
        $cleaned = Format-CleanedApiKey -RawInput $rawKey -EnvName $prov.EnvName
        if (-not $cleaned.Valid) {
            throw "Invalid key supplied for '$($prov.Id)': $($cleaned.Reason)"
        }
        if ($WhatIf) {
            Write-Host "[WHATIF] Would import credential for '$($prov.Id)' ($($cleaned.MaskedPreview))." -ForegroundColor Cyan
            continue
        }
        if ($alreadyConn) {
            Remove-ProviderCredentials -Cli $CliPath -ProviderId $prov.Id -ExistingCreds $credsByProvider[$prov.Id] -ExtraArgs $ExtraCliArgs
        }
        $newCredId = Import-ProviderApiKey -Cli $CliPath -ProviderId $prov.Id -Label $prov.Label -CleanKey $cleaned.CleanKey -ExtraArgs $ExtraCliArgs
        if (-not $SkipKeyVerify) {
            $ver = Test-StoredProviderKey -Cli $CliPath -SampleModel $prov.SampleModel -ExtraArgs $ExtraCliArgs
            if ($ver.AuthFailed) {
                Remove-ProviderCredentials -Cli $CliPath -ProviderId $prov.Id -ExistingCreds @([pscustomobject]@{ Id = $newCredId }) -ExtraArgs $ExtraCliArgs
                throw "Provider '$($prov.Id)' rejected the supplied API key (authentication error)."
            }
        }
        Write-Host "[PASS] Stored $($prov.Id): $($cleaned.MaskedPreview)" -ForegroundColor Green
        $storedNow.Add($prov.Id)
        $credsByProvider = Get-ExportedCredentialsSafe -Cli $CliPath -ExtraArgs $ExtraCliArgs
        continue
    }

    Write-Host '----------------------------------------------------------------------' -ForegroundColor DarkCyan
    Write-Host ("[{0}/{1}] Provider: {2} ({3}) | Policy: {4}" -f $prov.Order, $totalProviders, $prov.Id, $prov.Label, $prov.CostClass) -ForegroundColor Cyan
    if ($alreadyConn -and $effectiveReconnect) {
        Write-Host "  [INFO] Reconnecting '$($prov.Id)' (replacing existing key; press Enter to keep current key)." -ForegroundColor Yellow
    }
    Write-Host "  Key URL : $($prov.KeyUrl)"
    Write-Host "  Steps   : $($prov.Hint)"
    if ($prov.CostClass -eq 'dev_free_tier_only') {
        Write-Host '  Notice  : Ensure you use a zero-card Free Developer account (no paid overage enabled).' -ForegroundColor Yellow
    } elseif ($prov.CostClass -eq 'google_free_tier_only') {
        Write-Host '  BILLING SAFETY DISCLOSURE (Google AI Studio Free Tier):' -ForegroundColor Yellow
        Write-Host '    1. The GCP project backing this key MUST have Billing DISABLED (scripts cannot query GCP billing status via API).' -ForegroundColor Yellow
        Write-Host '    2. Strict per-project RPM/TPM/RPD free-tier quota limits apply (resets Pacific midnight).' -ForegroundColor Yellow
        Write-Host '    3. On Google AI Studio Free Tier, prompts & responses may be used by Google to improve its products.' -ForegroundColor Yellow
    }

    if ($WhatIf) {
        Write-Host "[WHATIF] Would open browser URL and prompt for $($prov.EnvName)." -ForegroundColor Cyan
        continue
    }

    if (-not $NoBrowser) {
        try {
            Start-Process $prov.KeyUrl | Out-Null
            Write-Host '  [INFO] Opened key page in your default browser.' -ForegroundColor Gray
        } catch {
            Write-Host "  [WARN] Could not auto-open browser; open URL manually: $($prov.KeyUrl)" -ForegroundColor Yellow
        }
    }

    while ($true) {
        $sec = Read-Host -Prompt "  Paste $($prov.EnvName) (masked), 'c' for Clipboard, Enter to skip, 'q' to finish" -AsSecureString
        $plain = Convert-SecureStringToPlainText -SecureValue $sec
        $trimmedCmd = $plain.Trim()

        if ([string]::IsNullOrWhiteSpace($trimmedCmd)) {
            Write-Host "  [SKIP] Skipped $($prov.Id)." -ForegroundColor Gray
            $skippedNow.Add($prov.Id)
            break
        }
        if ($trimmedCmd -ieq 'q') {
            $quitEarly = $true
            Write-Host '  [INFO] Stopping wizard loop and proceeding to sync/deploy.' -ForegroundColor Cyan
            break
        }

        $candidateInput = $plain
        if ($trimmedCmd -ieq 'c') {
            try {
                $candidateInput = Get-Clipboard -Raw
            } catch {
                Write-Host '  [WARN] Clipboard is empty or not text. Copy the key first or paste directly.' -ForegroundColor Yellow
                continue
            }
        }

        $cleaned = Format-CleanedApiKey -RawInput $candidateInput -EnvName $prov.EnvName
        if (-not $cleaned.Valid) {
            Write-Host "  [WARN] $($cleaned.Reason) Try again (or press Enter to skip)." -ForegroundColor Yellow
            continue
        }

        if ($prov.PrefixHint -and -not $cleaned.CleanKey.StartsWith($prov.PrefixHint, [System.StringComparison]::Ordinal)) {
            $ans = Read-Host -Prompt "  [WARN] Key does not start with expected prefix '$($prov.PrefixHint)'. Save anyway? [y/N]"
            if ($ans -notmatch '^(?i)y') {
                Write-Host '  [INFO] Retry pasting the key or press Enter to skip.' -ForegroundColor Gray
                continue
            }
        }

        if ($alreadyConn) {
            Remove-ProviderCredentials -Cli $CliPath -ProviderId $prov.Id -ExistingCreds $credsByProvider[$prov.Id] -ExtraArgs $ExtraCliArgs
        }
        $newCredId = Import-ProviderApiKey -Cli $CliPath -ProviderId $prov.Id -Label $prov.Label -CleanKey $cleaned.CleanKey -ExtraArgs $ExtraCliArgs

        $gateRequiredEnv = $null
        if ($prov.CostClass -eq 'google_free_tier_only' -or $prov.Id -eq 'google') {
            $gateRequiredEnv = 'OPENCODE_GOOGLE_FREE_TIER_CONFIRMED'
        } elseif ($prov.CostClass -eq 'dev_free_tier_only' -or $prov.Id -eq 'groq') {
            $gateRequiredEnv = 'OPENCODE_DEV_FREE_TIERS_CONFIRMED'
        }
        $gateOk = (-not $gateRequiredEnv) -or ([Environment]::GetEnvironmentVariable($gateRequiredEnv) -eq 'true')

        if (-not $SkipKeyVerify -and -not $gateOk) {
            Write-Host "  [PASS] Stored $($prov.Id): $($cleaned.MaskedPreview) | Stored (live probe skipped until $gateRequiredEnv=true)" -ForegroundColor Yellow
        } elseif (-not $SkipKeyVerify) {
            Write-Host "  [INFO] Verifying key against $($prov.SampleModel)..." -ForegroundColor Gray
            $ver = Test-StoredProviderKey -Cli $CliPath -SampleModel $prov.SampleModel -ExtraArgs $ExtraCliArgs
            if ($ver.AuthFailed) {
                Remove-ProviderCredentials -Cli $CliPath -ProviderId $prov.Id -ExistingCreds @([pscustomobject]@{ Id = $newCredId }) -ExtraArgs $ExtraCliArgs
                Write-Host "  [WARN] $($prov.Id) rejected this API key (401/Unauthorized). Credential removed so you can re-paste." -ForegroundColor Yellow
                $alreadyConn = $false
                continue
            }
            Write-Host "  [PASS] Stored $($prov.Id): $($cleaned.MaskedPreview) | $($ver.Detail)" -ForegroundColor Green
        } else {
            Write-Host "  [PASS] Stored $($prov.Id): $($cleaned.MaskedPreview)" -ForegroundColor Green
        }

        $storedNow.Add($prov.Id)
        $credsByProvider = Get-ExportedCredentialsSafe -Cli $CliPath -ExtraArgs $ExtraCliArgs
        break
    }
}

Write-Host ''
Write-Host ("=== SUMMARY: stored=$($storedNow.Count) skipped=$($skippedNow.Count) ===") -ForegroundColor Cyan

if ($WhatIf) {
    Write-Host '[WHATIF] Skipping sync-providers and deploy.' -ForegroundColor Cyan
    exit 0
}

if (-not $NoSync) {
    $devProviderIds = @('groq')
    $hasDevConnected = $false
    foreach ($dp in $devProviderIds) {
        if ($credsByProvider.ContainsKey($dp)) {
            $hasDevConnected = $true
            break
        }
    }

    $devConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED') -eq 'true')
    if ($hasDevConnected -and -not $devConfirmed -and -not $NonInteractiveKeys) {
        Write-Host ''
        $confirmAns = Read-Host -Prompt 'Confirm your Groq account is a zero-card FREE developer tier (no paid overage)? [y/N]'
        if ($confirmAns -match '^(?i)y') {
            $env:OPENCODE_DEV_FREE_TIERS_CONFIRMED = 'true'
            [Environment]::SetEnvironmentVariable('OPENCODE_DEV_FREE_TIERS_CONFIRMED', 'true', 'User')
            $devConfirmed = $true
            Write-Host '[PASS] Saved OPENCODE_DEV_FREE_TIERS_CONFIRMED=true in User environment.' -ForegroundColor Green
        } else {
            Write-Host '[INFO] Keeping dev-tier providers disabled (strict $0/0 routes only).' -ForegroundColor Gray
        }
    }

    $googleConfirmed = ([Environment]::GetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED') -eq 'true')
    if ($credsByProvider.ContainsKey('google') -and -not $googleConfirmed -and -not $NonInteractiveKeys) {
        Write-Host ''
        Write-Host '=== GOOGLE AI STUDIO FREE-TIER BILLING SAFETY OPT-IN ===' -ForegroundColor Yellow
        Write-Host '  - Confirm GCP Billing is DISABLED on your AI Studio project (no script can verify this automatically).'
        Write-Host '  - Confirm you accept free-tier RPM/TPM/RPD limits and Google free-tier product-improvement data terms.'
        Write-Host '  - Default preset strict-free-no-copilot will NOT be changed automatically.'
        $gAns = Read-Host -Prompt 'Confirm Google AI Studio Billing is DISABLED and save OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true? [y/N]'
        if ($gAns -match '^(?i)y') {
            $env:OPENCODE_GOOGLE_FREE_TIER_CONFIRMED = 'true'
            [Environment]::SetEnvironmentVariable('OPENCODE_GOOGLE_FREE_TIER_CONFIRMED', 'true', 'User')
            $googleConfirmed = $true
            Write-Host '[PASS] Saved OPENCODE_GOOGLE_FREE_TIER_CONFIRMED=true in User environment.' -ForegroundColor Green
            Write-Host '  To enable free-plus-google on your live OpenCode profile (never repo default), run:' -ForegroundColor Cyan
            Write-Host '    .\workflow\switch-models.ps1 -ConfigRoot "$env:USERPROFILE\.config\opencode" -Preset free-plus-google' -ForegroundColor Cyan
        } else {
            Write-Host '[INFO] Google key remains safely gated behind strict-free-no-copilot (not enabled in routing).' -ForegroundColor Gray
        }
    }

    Write-Host ''
    Write-Host '=== AUTO-SYNCING NEW MODELS & REBUILDING FALLBACK CHAINS ===' -ForegroundColor Cyan
    $syncScript = Join-Path $ConfigRoot 'workflow\sync-providers.ps1'
    if ($hasDevConnected -and $devConfirmed) {
        & $psExe @psBaseArgs -File $syncScript -ConfigRoot $ConfigRoot -ProbeLive -IncludeDevFreeTiers
    } else {
        & $psExe @psBaseArgs -File $syncScript -ConfigRoot $ConfigRoot -ProbeLive
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[FAIL] sync-providers.ps1 failed.' -ForegroundColor Red
        exit 1
    }

    if ($hasDevConnected -and $devConfirmed) {
        $alAfter = Read-JsonFile -Path (Join-Path $ConfigRoot 'workflow\allowlist.json')
        $hasDevModelAdmitted = $false
        foreach ($mp in $alAfter.models.PSObject.Properties) {
            if ($mp.Value.cost_class -eq 'dev_free_tier_only') {
                $hasDevModelAdmitted = $true
                break
            }
        }
        $fbNow = Read-JsoncFile -Path (Join-Path $ConfigRoot 'opencode-fallback.jsonc')
        if ($hasDevModelAdmitted -and $fbNow.active_preset -eq 'strict-free-no-copilot') {
            $swScript = Join-Path $ConfigRoot 'workflow\switch-models.ps1'
            & $psExe @psBaseArgs -File $swScript -ConfigRoot $ConfigRoot -Preset 'free-plus-dev-tiers'
            if ($LASTEXITCODE -ne 0) {
                Write-Host '[FAIL] switch-models.ps1 -Preset free-plus-dev-tiers failed.' -ForegroundColor Red
                exit 1
            }
        }
    }

    Write-Host ''
    Write-Host '=== DEPLOYING UPDATED CONFIG TO LIVE OPENCODE ===' -ForegroundColor Cyan
    $deployScript = Join-Path $ConfigRoot 'workflow\deploy.ps1'
    & $psExe @psBaseArgs -File $deployScript -SourceRoot $ConfigRoot -ReloadService
    if ($LASTEXITCODE -ne 0) {
        Write-Host '[FAIL] deploy.ps1 failed.' -ForegroundColor Red
        exit 1
    }

    Invoke-SkillsAndPluginsAudit -RootDir $ConfigRoot
}

exit 0

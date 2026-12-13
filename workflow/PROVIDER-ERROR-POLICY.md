# OpenCode Free Factory — Provider Error Policy & Quota Taxonomy

> **Scope**: Defines how `plugins/factory-auto-router.js`, `lib/cooldown-fallback.js`, and operator scripts interpret HTTP status codes, reset headers, and provider/model quota scopes without conflating credential/billing errors with transient network outages.

---

## 1. HTTP Status Code Policy Matrix

| HTTP Status | Meaning | Failure Category | Retry / Fallback Eligibility | Cooldown Scope | Action Taken |
|---:|---|---|---|---|---|
| **400** | Bad Request / malformed tool schema or unsupported variant | Client / Schema Error | **Do NOT blindly retry same payload** *(not in `retry_on_errors`)* | None (or variant fallback only) | Inspect tool call / variant compatibility; verify live `variants` before sending `#medium`/`#high`. |
| **401** | Unauthorized / invalid or revoked API key | Authentication Failure | Configured fallback only across **other** providers (`retry_on_errors`) | **`provider:<id>` (`providerWide: true`)** | Immediately quarantine broken provider key (`providerWide`), fail over to a healthy provider, notify operator to re-run `connect-free-providers.ps1`. **Never classify as network glitch.** |
| **402** | Payment Required / free trial exhausted / credits required | Billing / Allowance Lockout | Fail over away from locked provider (`retry_on_errors`) | **`provider:<id>` (`providerWide: true`, long lockout)** | Treat as non-transient allowance/billing wall (e.g., Mistral web-only free mode, InferAll 25-call trial exhaustion). Lock entire provider and route away immediately. |
| **403** | Forbidden / model tier or region blocked | Permission / Access Restriction | Fallback only to other permitted providers/models | `provider:<id>` or model-specific depending on message | Do not loop retries on the blocked provider; re-check account tier or geographic availability. |
| **404** | Model or endpoint removed / renamed | Missing Resource | Fallback to next healthy model | Model-specific (`baseId`) | Refresh live catalog (`.\workflow\sync-providers.ps1`) and remove stale `baseId` from active chains (e.g., `opencode/flint-40b-free` -> `flint-v1.1-free`). |
| **408** | Request Timeout / first-token deadline exceeded | Timeout | Retryable on next provider | Model-specific (`baseId`, `cooldown_seconds`) | Arm bounded per-role timeout (`executor: 60s`, `auditor: 75s`, `maestro: 90s`) and bounded total fallback budget. |
| **413** | Payload Too Large / prompt exceeds provider TPM cap | Request Size / TPM Cap | **Not fixed by retrying same large prompt on low-TPM gateway** | Model/provider (`request_too_large`) | Observed live on Groq Free Tier (`8,000 TPM` vs ~`11.8K` OpenCode first-turn prompt). Route large contexts to `>= 128K` context / higher-TPM providers. |
| **429** | Too Many Requests / RPM, TPM, RPD, or shared free-pool quota | Rate Limit or Quota Exhaustion | Retryable across **distinct** providers | **Scoped by reason** (see Section 2) | Parse `Retry-After` (seconds/date), `retryAfterMs`, or reset headers; switch to an unrelated provider instead of hammering the same gateway. |
| **500 / 502 / 503 / 504 / 529** | Upstream crash, gateway reset, overload, or queue saturation | Transient Service / Capacity Error | Retryable (`retry_on_errors`) | Model/gateway short cooldown (`>= 180s`) | Fail over immediately via round-robin chain; re-evaluate model if `p95 > 45s` or sustained saturation occurs. |

---

## 2. Quota & Failure Scopes (Distinguishing `429` and Lockouts)

Not all `429` or limit errors have the same blast radius:

| Scope | Trigger Examples | Recommended Blast Radius | Notes |
|---|---|---|---|
| **Account-Wide Quota** | Google AI Studio per-project RPM/TPM/RPD; OpenRouter 50 req/day (`:free`); Groq org-level TPM/TPD | `provider:<id>` (`providerWide: true`) | Multiple keys in the same org/project share one quota pool. Switching models on the same provider rarely helps for shared daily pools. |
| **Provider-Wide Quota** | `provider.free-limit`, `FreeUsageLimitError`, `free-models-per-day`, `tenant <id> quota exceeded` | `provider:<id>` (`providerWide: true`) | Pre-empt both primary sessions and subagent children off every model from that provider until `expiresAtMs`. |
| **Model-Specific Quota** | `tokenharbor` per-model `deepseek-v4.1-flash:free` vs `deepseek-v4-flash:free`; per-model NVIDIA RPM throttling | `baseId` (`providerWide: false`) | Other models on the same provider remain eligible! Preserves gateway diversity without unnecessary blackouts. |
| **Requests-Per-Minute (RPM)** | NVIDIA `~40 RPM`, AMD Token Lab `~20 RPM`, OpenRouter `20 RPM`, Google Flash-Lite RPM bursts | Short backoff (`3m` or header `Retry-After`) | Concurrent subagents must serialize per-provider probes or spread across distinct providers. |
| **Tokens-Per-Minute / Day (TPM/TPD)** | Groq `8,000 TPM` / `200,000 TPD` (`413` or token `429`) | Route large agent prompts away from low-TPM endpoints | Even at `30 RPM`, an `11.8K`-token OpenCode system prompt fails immediately against an `8K TPM` ceiling. |
| **Daily Usage Exhaustion** | UTC midnight reset (`opencode`, `openrouter`, `inferall`) or Pacific midnight (`google`) | Persisted long cooldown up to `12h` (`MAX_COOLDOWN_MS`) | Stored atomically in `factory-auto-cooldown.state.json` so restarts do not repeat exhausted calls. |
| **Temporary Overload (`503`/`529`)** | Upstream capacity spike / heavy queue throttling | `180s` cooldown + latency demotion if persistent | Heavy latency throttling (e.g., `60s–623s` observed on throttled endpoints) must be demoted via measured `p95` evidence. |
| **Invalid Credentials (`401`)** | Revoked/malformed key (`invalid_api_key`, `authentication failed`) | `provider:<id>` (`providerWide: true`) | Requires operator key replacement; never classified as transient connectivity loss. |
| **Missing Model Access (`404`)** | Retired/renamed upstream ID or ungranted preview model | `baseId` removal (`excluded` / catalog sync) | Re-run `.\workflow\sync-providers.ps1 -ProbeLive` and `.\workflow\health-check.ps1`. |

---

## 3. Header & Reset Window Parsing

When providers return reset hints, `lib/cooldown-fallback.js` checks in order:
1. Numeric `retryAfterMs` / `retry_after_ms` fields on structured OpenCode error payloads.
2. Standard HTTP `Retry-After` seconds (`headers["retry-after"]`, `retryAfterSeconds`, or `Retry-After: <seconds>`) — converted to milliseconds (`seconds * 1000`).
3. Daily UTC-reset lockouts (`00:00 UTC`, `free-models-per-day`, `free calls used today`) compute remaining time until the next UTC midnight, and HTTP `401`/`402` failures without a `Retry-After` header enforce a `60m` (`3,600,000ms`) provider-wide lockout floor; all other errors use the default floor (`cooldown_seconds = 180` -> `180,000ms`), clamped to `MAX_COOLDOWN_MS` (`12h`).
4. Bounded per-role total fallback budget (`max_total_fallback_seconds`: `executor = 180s`, `auditor = 210s`, `maestro = 240s`) prevents sequential timeouts across 19 backups from hanging a turn for 20+ minutes.

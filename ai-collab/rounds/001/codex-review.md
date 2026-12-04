# Codex Review Archive — PR #1

- **PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Reviewer**: `chatgpt-codex-connector[bot]`
- **Review ID**: `PRR_kwDOWHI41c8AAAABcT6a4Q` (2026-12-04T18:53:02Z)

## Review Summary

<!-- codex-review-receipt:v1 -->


### 💡 Codex Review

Here are some automated review suggestions for this pull request.

**Reviewed commit:** `ea2959d961`
    

<details> <summary>ℹ️ About Codex in GitHub</summary>
<br/>

[Your team has set up Codex to review pull requests in this repo](https://chatgpt.com/codex/cloud/settings/general). Reviews are triggered when you
- Open a pull request for review
- Mark a draft as ready
- Comment "@codex review".

If Codex has suggestions, it will comment; otherwise it will react with 👍.




Codex can also answer questions or update the PR. Try commenting "@codex address that feedback".
            
</details>

## Inline Findings (7)

### Finding 1 — `ai-collab/rounds/001/plan.md:48`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419002
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub>  Require free-tier-only Google credentials before claiming zero spend**

If the configured Google key is attached to a paid Gemini API project, these `google/*` fallbacks can incur charges even though their model IDs exist in the catalog. The planned checks validate catalog membership and auth, while the paid-model patterns omit Google; Gemini API has distinct free and paid tiers ([pricing](https://ai.google.dev/gemini-api/docs/pricing)). Require a free-tier-only credential or fail closed when billing status cannot be verified.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 2 — `ai-collab/rounds/001/plan.md:16`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419015
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P1 Badge](https://img.shields.io/badge/P1-orange?style=flat)</sub></sub>  Raise the fallback cap to cover all planned provider tiers**

The plugin defines `max_fallback_attempts` as the maximum number of fallback models to try before giving up ([config reference](https://github.com/youngbinkim0/opencode-fallback/blob/main/README.md#full-config-reference)). With the cap at 5 and 16 alternatives listed below, an outage or quota error affecting the OpenCode tier exhausts the attempts before the sixth OpenCode model and never reaches OpenRouter, Google, or Copilot. Raise the cap to cover the chain or shorten/reorder the chain so later tiers remain reachable.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 3 — `ai-collab/rounds/001/plan.md:48`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419025
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow?style=flat)</sub></sub>  Smoke-test the configured models before accepting Stage B**

`CONTEXT.md:65` marks live completions across the free models as unverified, but this health check only verifies catalog presence and auth, and the other acceptance criteria do not send a model request. A catalog-listed model that fails actual completion can therefore pass Stage B while remaining unusable in the primary or fallback chain; add bounded completion smoke tests for the selected models, including a tool-call check for the executor.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 4 — `ai-collab/rounds/001/plan.md:15`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419035
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow?style=flat)</sub></sub>  Remove the startup dashboard's deleted-router dependency**

The v1 `workflow/start-factory.ps1:151-162` still lists both router configs as required, then unconditionally reads `opencode-model-router.overrides.jsonc` at line 175. Removing those files as planned will make the dashboard report them missing and emit an error on startup; the start-factory changes should also replace or remove this stale status block.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 5 — `ai-collab/rounds/001/plan.md:56`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419050
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow?style=flat)</sub></sub>  Scope the forbidden-artifact scan to avoid self-matches**

Taken as a repo-wide text regex, this criterion will match `service.json` and `ollama/` in the new plan/context docs, and `service.json` must also remain in `.gitignore` per line 48. Separate filename checks for forbidden artifacts from content scans, and scope content scans to runtime config/source so valid documentation and ignore rules do not make the acceptance test fail.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 6 — `ai-collab/rounds/001/plan.md:55`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419065
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow?style=flat)</sub></sub>  Assert that the preset actually removes Copilot fallbacks**

The planned health-check assertions validate catalog IDs, auth, and paid-model patterns, but do not check whether `github-copilot/*` entries are absent for `strict-free-no-copilot`. Since those IDs are valid and not covered by the paid patterns, a preset that leaves them in the chains can still pass the claimed verification; add an explicit expected-chain assertion.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

### Finding 7 — `ai-collab/rounds/001/plan.md:49`

- **Comment URL**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1#discussion_r4804419076
- **Created**: `2026-12-04T18:53:02Z`

**<sub><sub>![P2 Badge](https://img.shields.io/badge/P2-yellow?style=flat)</sub></sub>  Test deployment preserves the live credential and plugin dependencies**

The deployment is required to preserve `service.json` and `node_modules/`, but none of the acceptance criteria runs it against an isolated config or verifies those paths survive. The `.gitignore` check does not prove deployment safety; add a temporary-home deployment test that confirms the credential and installed fallback plugin dependencies remain intact.

Useful? React with 👍 / 👎.

<!-- codex-code-review-finding:v1 -->

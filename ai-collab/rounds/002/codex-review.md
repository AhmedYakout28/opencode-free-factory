# Codex Review Archive (Relayed by Project Owner) — Round 002 / Commit `62c4330`

- **PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Source**: Relayed verbatim by Project Owner from Codex / ChatGPT review of commit `62c4330` (archived locally and logged on GitHub per quota-saving relayed review protocol without invoking `@codex review`).

---

```markdown
## Review Verdict: REQUEST CHANGES

The Round 002 architecture is a substantial improvement. The 3-role design, DCP integration, adaptive triage, deployment safeguards, and live OpenCode smoke tests are all positive changes.

However, the current implementation still has the following issues that should be addressed before approval.

### P1 — Copilot entitlement does not guarantee zero additional billing
**Files:** workflow/allowlist.json:33-38, 122-134; workflow/README.md:3, 26

The default free-plus-copilot preset classifies GitHub Copilot models as copilot_entitlement and describes the configuration as zero-billing. GitHub moved Copilot to AI Credits usage-based billing in June 2026. Included credits can be exhausted, after which additional usage may be billed depending on account settings.

OAuth availability or an active Copilot subscription does not prove that additional usage is disabled.

Required:
- Explicitly document that Copilot fallbacks are limited to the account's included allowance.
- Require a zero-dollar additional-usage budget with stop-usage behavior, or otherwise fail closed when paid overage cannot be ruled out.
- Avoid describing the default preset as unconditionally zero-billing.
- Make the health check verify the declared policy or clearly report that account-level billing cannot be verified automatically.

### P1 — Cross-provider fallback is not actually smoke-tested
**File:** workflow/smoke-test.ps1:85-160

The current live tests verify the three primary OpenCode agents and a controlled fallback from an unavailable OpenCode model to another OpenCode model.

They do not demonstrate that the configured fallback chain successfully transitions from OpenCode to OpenRouter and then GitHub Copilot. Catalog presence and stored authentication do not prove successful live completions or correct quota/error handling.

Required:
- Add a bounded cross-provider fallback test.
- Demonstrate an actual OpenRouter fallback and, where the account has an eligible entitlement, a Copilot fallback.
- Record requested provider, selected fallback provider/model, exit code, and dispatch log evidence.
- Test 429/quota exhaustion and ensure no paid route can be selected.
- Do not describe the entire multi-provider chain as live-verified until these probes pass.

### P2 — Chain interleaving validation checks only the first pair
**File:** workflow/health-check.ps1:230-230, 264-264

The global and per-agent checks only compare provider index 0 with index 1. A malformed sequence later in the chain can therefore pass the health check even when provider interleaving has regressed.

Required:
- Validate the complete generated chain against the expected round-robin provider ordering.
- Include a test fixture with an intentionally misordered later segment and prove the health check rejects it.

### P2 — Secret scan silently skips when Git is unavailable
**File:** workflow/health-check.ps1:350

When Get-Command git returns nothing, the tracked/untracked repository scan is skipped. The empty result collections can then allow the overall secret-hygiene check to report PASS despite the scan not having run.

Required:
- Explicitly fail or warn when Git is unavailable in a Git repository.
- Never report the secret scan as PASS unless both tracked and untracked file scans actually completed.
- Add a test for the missing-Git case.

### P2 — Add automated Windows CI
The PR currently has no GitHub Actions runs or status checks. The verification evidence is recorded in decision.md, but future commits will not automatically rerun it.

Required:
- Add a Windows CI workflow using Windows PowerShell 5.1.
- Run health-check.ps1 in OfflineCatalogOnly mode and test-deploy.ps1.
- Keep live provider smoke tests opt-in and avoid exposing credentials in CI.

## Positive Findings
- The 3-role architecture is simpler and more quota-conscious.
- The DCP plugin is installed and configured.
- The earlier HOME, deployment preflight, semantic CLI version sorting, retry_on_errors, and gho_ findings appear to have been addressed.
- The deployment test covers backup, rollback, service.json, node_modules, and missing-source preflight.
- The live OpenCode completion and tool-call probes provide useful evidence.

## Final Recommendation
Do not approve yet. Address the two P1 issues first, then strengthen the health-check guards and add Windows CI. Re-run the tests and provide evidence for actual cross-provider fallback before requesting final approval.
```

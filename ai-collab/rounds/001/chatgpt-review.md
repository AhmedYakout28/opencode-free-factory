# ChatGPT Plan Review Archive — PR #1

- **PR**: https://github.com/AhmedYakout28/opencode-free-factory/pull/1
- **Author**: `AhmedYakout28` (ChatGPT Plan Review)
- **Review ID**: `PRR_kwDOWHI41c8AAAABcT1yBw`
- **Submitted**: `2026-12-04T18:48:08Z`

---

## Plan review — v2 before Stage B

The direction is sound: it removes the known paid/unavailable v1 entries, drops the local-model path that cannot run on this hardware, and correctly treats the free-cloud setup as non-ZDR. The following items should be resolved in `decision.md` before implementation.

### BLOCKER

1. **“Zero-paid-spend” is not enforced for every retained provider.** The proposed checker only bans non-`:free` OpenRouter IDs and direct `anthropic/`/`openai/` IDs. It allows every `google/*` and `github-copilot/*` catalog entry, while the context only establishes that credentials/OAuth exist—not that the selected models are free for this account or that billing/premium fallback cannot occur. A model being listed by `models --standalone` proves availability, not price.

   Define the cost contract mechanically before Stage B: either (a) make the supported guarantee “no paid OpenRouter/direct-provider IDs” and document that Google/Copilot may consume account quota/premium entitlement, or (b) use an explicit provider/model allowlist that is validated against the account’s zero-cost policy and fail closed. The health check and both presets must validate the same allowlist; a text regex is insufficient.

2. **The acceptance criteria still do not prove that the configured routes work.** `CONTEXT.md` explicitly says actual chat completion is `UNVERIFIED`; the current tests only prove catalog presence, auth-list output, and config syntax. That can pass even if an API key is invalid, a provider rejects the selected model, `#high` is unsupported, or the fallback plugin does not load the JSONC as expected.

   Add a bounded, opt-in smoke-test mode (one minimal prompt per selected primary/provider, with timeouts and redacted output) plus a controlled failure case that demonstrates fallback selection. Record provider, normalized requested model, resolved model, exit code, and whether a fallback was used. Do not claim “verified” until these pass.

### SHOULD FIX

1. **Resolve `#high` semantics before writing the new chains.** The plan already flags an ambiguity: catalog IDs are bare names while primaries append `#high`. Normalize IDs (strip/parse the effort suffix) consistently for catalog validation, duplicate detection, and fallback exclusion; then prove with a smoke test that `opencode-runtime-fallback@0.3.1` neither rejects the suffix nor falls back immediately to the identical base model. If that behavior cannot be demonstrated, omit `#high` from the initial rollout.

2. **Make the fallback budget deterministic per agent.** “5-step” conflicts with the listed tier pools (6 + 4 + 2 + 4 candidates) and the plan does not say which exact five models each agent receives, whether the primary is repeated in its chain, or how cooldown interacts with a phase. Specify generated per-agent arrays, reject duplicates after normalization, cap attempts at the number of unique candidates, and test both presets preserve the no-paid policy.

3. **Treat deployment as a reversible migration, not just a copy.** `deploy.ps1` should validate the staged tree first, default to a timestamped backup outside the source tree, support `-WhatIf`/dry-run and a documented rollback, and refuse to overwrite an existing live configuration unless the backup succeeds. Add a test that verifies `service.json` and `node_modules/` survive both deployment and rollback.

### OPTIONAL

1. Pin the catalog snapshot (CLI version, command, timestamp, and full machine-readable result or hash) used to generate the allowlist. The live catalog is volatile; a future `health-check` should report drift separately from a configuration defect.

2. For the public-repo secret gate, scan tracked content with a real secret scanner or at minimum validate the index as well as the working tree. `.gitignore` prevents new untracked files from being added, but cannot protect a credential already tracked or present in git history.

No approval/merge action is intended by this review.


---

## Stage B Follow-Up Review (Human-Relayed After Commit `ab99302`, 2026-12-05)

- **Source**: Relayed verbatim by Project Owner from ChatGPT review of PR #1 (`ab99302`) — archived directly to save reviewer write quota without invoking `@codex review`.

```text
لسه مش جاهز للموافقة.

الـPlanner عالج فعلاً الملاحظات الأصلية الـ14، وأضاف اختبارات تشغيلية ونسخة احتياطية واسترجاع. لكن المراجعة الآلية الأخيرة على آخر commit (`ab9930…`) وجدت 5 ملاحظات جديدة، وكلها ما زالت مفتوحة:

- `HOME` قد يشير لمسار مختلف عن مسار النشر، فيقرأ الـplugin إعدادات قديمة.
- `deploy.ps1` لا يتحقق من كل ملفات المصدر قبل أن يبدأ الحذف/النسخ، مما قد يترك نشرًا جزئيًا.
- الإعداد يستخدم `retryable_status_codes` بينما الـplugin يتوقع `retry_on_errors`؛ بالتالي fallback لبعض أخطاء HTTP قد لا يعمل.
- فحص الأسرار لا يلتقط prefix الخاص بـGitHub OAuth: `gho_`.
- اختيار نسخة الـCLI يرتب أرقام الإصدارات كنص؛ وقد يختار `2.9` بدل `2.10`.

أهمها عمليًا هو نقطة `retry_on_errors`، وهي ظاهرة أيضًا في ملف الإعداد الحالي. إذن ردي: يصلح هذه الخمس، يشغّل الاختبارات مرة أخرى، ثم يطلب مراجعة نهائية. لا أوافق على الدمج الآن.
```

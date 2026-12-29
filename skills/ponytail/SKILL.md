---
name: ponytail
description: YAGNI discipline for executor and auditor: ship the smallest complete change, cut bloat, and avoid unrequested abstractions.
---

# Ponytail (YAGNI & Minimal Diffs)

Keep implementations lean, direct, and easy to verify.

## Rules
- Make the **smallest complete change** that solves the actual request with no leftover TODOs or speculative scaffolding.
- Prefer standard library and existing repo helpers over new dependencies or wrapper layers.
- Do not refactor unrelated working code in the same diff.
- Delete dead branches and unused variables introduced by your edit before finishing.
- On audits, explicitly flag unnecessary complexity or over-engineering alongside correctness bugs.

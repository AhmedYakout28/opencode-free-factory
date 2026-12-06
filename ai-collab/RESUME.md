# Resume Checkpoint — Model-Agnostic GitHub Handoff

Any new agent session (Claude, GPT/Codex, Gemini, OpenCode) taking over this repository MUST read files in this exact order before making changes:

1. [`ai-collab/PROTOCOL.md`](./PROTOCOL.md)
2. [`ai-collab/ROLES.md`](./ROLES.md)
3. [`ai-collab/STATE.md`](./STATE.md)
4. [`ai-collab/rounds/004/codex-review.md`](./rounds/004/codex-review.md)
5. [`ai-collab/rounds/004/codex-review-brief.md`](./rounds/004/codex-review-brief.md)
6. [`ai-collab/rounds/004/decision.md`](./rounds/004/decision.md)

## Quick Facts

- **Active Repository**: `https://github.com/AhmedYakout28/opencode-free-factory` (Public, MIT)
- **Local Repo Path**: `<workspace-root>/opencode-free-factory`
- **Active Branch**: `ai/round-004` / PR `#2` (base: `main` @ `a7e03ef`)
- **Live OpenCode Config Target**: `<user-home>/.config/opencode`
- **Core Regression Gate**: `.\workflow\health-check.ps1` (must show `FAIL=0 WARN=0` across `23` check groups)
- **Rules**: Never push directly to `main`, never merge PR `#2`, never fabricate telemetry (`UNVERIFIED` when absent), and keep Gate 2 runtime edits locked until Codex signs off on `v2.3` Gate 1 (`ai/round-004`).

## Current Checkpoint

- **Gate 1 Package Updated (Awaiting Final Codex Sign-Off on PR `#2`)**:
  - Forensic baseline (`ses_db4c9be06ffe35x7xK2xkHNU6i`, `588.8m`, `19` sessions, `2,086` msgs, `134.76M` tokens, `db_cost = $0.0000`, `41` `cooldown_preempt`, `37` `V2 fallback dispatched`), deliverable audit, P0 ping-pong + workspace containment root-causes, and controlled A/B plans are recorded under [`ai-collab/rounds/004/`](./rounds/004/).
  - Gate 2 runtime PRs (`PR-A` P0 fixes, `PR-B` contract checks + browser/layout QA harness, `PR-C` telemetry + `/brainstorm`) remain **unstarted** per Gate-1 review discipline.

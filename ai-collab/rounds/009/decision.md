# Round `009` Decision Log — `v2.6`

| ID | Decision | Rationale | Status |
|---|---|---|---|
| `D1` | Keep `FAST-TRACK` zero-pause; gate `FULL-2-GATE` after `PLAN_AUDIT` (`3–6` lines + user OK unless `auto` / `"نفّذ على طول"`). | Transparency on risky multi-file work without slowing down trivial fixes. | `ACCEPTED` |
| `D2` | Generate Live Status Footer strictly in `lib/status-footer.js` from `checkpoint.v1.json` + `telemetry/events.jsonl`. | Prevents models from hallucinating token savings, phase counts, or quota numbers. | `ACCEPTED` |
| `D3` | Build `lib/workspace-snapshot.js` with file blobs + baseline untracked tracking instead of `git worktree`. | Avoids `node_modules` deletion and NTFS junction traversal bugs on Windows. | `ACCEPTED` |
| `D4` | Fail-closed `OPENCODE_PRIVACY_MODE=true` requiring boolean `trains_on_data === false`. | Protects private codebases when any provider trains on data or policy is `unknown`. | `ACCEPTED` |
| `D5` | Raise `skill-router.js` cap to `4`; make `caveman-mode` opt-in; raise compressor threshold to `> 150` lines (or `>= 8000` chars). | Keeps default sessions lean, avoids compression overhead on short commands, preserves power on complex tasks. | `ACCEPTED` |
| `D6` | Register `clean-code-guard`, `test-guard`, `docs-guard` (`amElnagdy/guard-skills`) strictly On-Demand for `auditor`. | Keeps `executor` focused on shipping minimal diffs while strengthening `auditor` reviews. | `ACCEPTED` |
| `D7` | Add `llm7` (`trains_on_data: "unknown"`) & `agnes` (`trains_on_data: true`) as optional `candidate` providers behind `-ProbeLive`. | Preserves strict `$0` and Privacy Mode guarantees; zero unprobed auto-admission. | `ACCEPTED` |
| `D8` | Defer Node.js CLI, standalone Arabic RTL QA, and Capability Pack to `v3.0`. | Keeps `v2.6` small, shippable, and independently verifiable in 4 clean PRs. | `ACCEPTED` |

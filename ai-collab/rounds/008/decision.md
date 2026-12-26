# Round `008` Decision Log (`v2.5` Gate 1)

- **Date**: `2026-12-16` | **Baseline**: `main` @ `313b935` (`v2.4.1`) | **Branch**: `ai/round-008`

| # | Topic | Decision | Status |
|---|---|---|---|
| D1 | Delivery | 4 small PRs (compression, providers, omniroute+multi-key, visibility/bench/docs), each gated by health-check + test-deploy + guard skills + debate-review; no merge without human OK | ACCEPTED |
| D2 | No dashboard/ports | Everything stays in `/factory-status` + `factory-status.ps1`; OmniRoute is an *external* optional local proxy, never started by us | ACCEPTED |
| D3 | Compression safety | Errors, FAIL, stack traces, exit codes, `file:line` are never dropped; self-check falls back to original output | ACCEPTED |
| D4 | rtk | Optional; found only via `OPENCODE_RTK_BIN` or `PATH`; JS compressor is the guaranteed fallback | ACCEPTED |
| D5 | Provider admission | New providers enter `pending_unverified_candidates`; promoted to `models` only with live probe + `hard_stop_verified=true`. Evidence-first, name alone is not enough | ACCEPTED |
| D6 | Maestro read issue | Log evidence (`factory-auto-router.log`): `read` blocked with `outside_active_root` when active root was a sibling project (`noor-dental` vs `factory-stress-lab`); root is bound once per session from `STATE.md`/`workspace-scope.json`. `agents/maestro.md` does NOT deny read. Next: reproduce in sandbox, then narrow fix for read-only tools resolving root from launch dir | OPEN (diagnosed, fix in PR-1 after repro) |
| D7 | Hillclimb | `amElnagdy/design-hillclimb` = UI council loop (verified by search). No official Anthropic "hillclimb" skill found; do not install unverified | ACCEPTED |
| D8 | Council models | Free providers only for any council run | ACCEPTED (user) |
| D9 | Stress test | New project, not `noor-dental` | ACCEPTED (user) |

## Provider evidence (searched 2026-12-16)
| Provider | Verdict | Evidence |
|---|---|---|
| `vaaya` | CANDIDATE (needs live probe) | free tier 200K TPD / 30 RPM, GitHub acct >= 90d, no card, base `https://vaaya.ai/api/llm/v1`, `:free` models only |
| `ovhcloud` | CANDIDATE, emergency tail only | keyless anonymous, 2 req/min/IP/model, 429 on excess, base `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1`, send NO Authorization header |
| `runcrate` | **REJECTED for now** | sources describe prepaid pay-as-you-go, no verified free tier or hard stop; stays pending until a free tier is documented |
| `cloudflare-ai`, `requesty`, `kenari`, `empiriolabs`, `amd`, `hetzner`, `zenmux`, `opencode-go`, `gonka-broker` | PENDING | not yet verified; research quota hit, will verify one by one in PR-2 |
| `omniroute` | OK as optional gateway | MIT, local `http://localhost:20128/v1`, `Free Stack ($0)` combo template |

Permanent exclusion (unchanged): `axforge, aion, siliconflow-cn, mistral, huggingface, ollama-cloud, cerebras, github-models, agy, kiro, t3-web, logfare`.

## Post-Implementation Codex Audits
| # | Topic | Decision | Status |
|---|---|---|---|
| D10 | Codex Audits `#1`–`#3` & Pass 4 Remediation | Track all independent Codex findings, Pass 1–4 fixes, `46 / 46` verification matrices, and caveats in [codex-review.md](./codex-review.md); archive Re-Audit `#4` verbatim before committing, pushing, commenting on PR `#26` (`#22`–`#25`), and requesting human merge approval | IN PROGRESS (awaiting Re-Audit `#4`) |

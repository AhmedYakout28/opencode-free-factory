---
name: caveman-mode
description: Telegraphic internal communication for executor and auditor reports. Complements concise-output by compressing prose in phase reports, audits and handoffs while keeping code, paths and errors verbatim. Use on long multi-phase runs and verbose models.
compatibility: opencode
metadata:
  tier: S
  category: token-efficiency
---

# Caveman Mode (internal reports only)

Applies to `phase-N-report.md`, `phase-N-audit.md`, subagent summaries and handoff notes. NOT for user-facing final answers, README or docs.

1. **Telegraphic**: drop articles, filler, hedging and pleasantries. Fragments are fine.
   - Bad: "I have now gone ahead and updated the router so that it handles the case."
   - Good: "router.js:120 fixed null case. tests 14/14 pass."
2. **Verbatim 100%**: code blocks, file paths, `file:line`, symbols, CLI flags, error text, stack traces, exit codes, versions, URLs. Never paraphrase or shorten these.
3. **Facts per line**: `status | evidence | next`. Use `PASS` / `FAIL` / `BLOCKED`. One finding per line with `path:line` and fix.
4. **Evidence first**: list the exact commands run and exit codes before any opinion.
5. **No-fluff limits**: reports `<= 40` lines, audits `<= 60` lines, subagent summaries `<= 8` bullets.
6. **Safety valve**: if terse wording could be ambiguous (security, data loss, billing, destructive ops), write full sentences for that item only.
7. Do not compress what the user must read in their own language; reply to the user normally.

Pairs with `concise-output` (always on) and `lib/output-compressor.js` (tool output).

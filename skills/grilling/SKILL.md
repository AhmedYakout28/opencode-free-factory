---
name: grilling
description: Focused design-tree interview to resolve requirements, open trade-offs, and hidden assumptions before multi-file implementation.
---

# Grilling (Pre-Build Design Alignment)

Use before `FULL-2-GATE` multi-file builds or ambiguous specs. Skip for trivial 1-file edits or when the user explicitly says `auto` / "نفّذ على طول".

## Procedure
1. Read the relevant code/context first so you never ask questions the repo already answers.
2. Ask **2–4 sharp, numbered questions** covering only genuinely open decisions (scope, UX/RTL, data contract, failure behavior, or billing/privacy constraints).
3. Attach a **recommended default** to every question so the user can reply quickly (e.g. `1 default, 2 B`).
4. Stop grilling the moment decisions converge, summarize the locked plan in 3–6 bullets, and proceed.
5. Never stall on trivial implementation details the engineer can decide safely.

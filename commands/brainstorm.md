---
description: Read-only interactive requirements discovery and spec creation before /build
agent: maestro
---

Run a strictly READ-ONLY brainstorming & requirements discovery session for:

$ARGUMENTS

## Rules
1. **Strictly Read-Only on Source Code**: Inspect only what is needed with `read`, `grep`, or `glob`. NEVER modify production files, NEVER run implementation shell commands, and NEVER launch `executor` during `/brainstorm`. You may only write `.opencode/work/<slug>/00-spec.md`.
2. **Workspace Safety**: Never create new project directories directly inside `~`, `$HOME`, or `%USERPROFILE%`. Agree on a dedicated `Deliverable Root` inside a project directory and record it in `00-spec.md`.
3. **Selective Skills (Max 1–3)**: Keep `concise-output` active; load `brainstorming` or `grilling` only when requirements or design trade-offs need structured discovery.
4. **Understand & Clarify**:
   - Restate the core goal concisely in the user's language.
   - If scope, domain terms, target stack, or acceptance criteria are clear already, skip unnecessary questions.
   - When ambiguities exist, ask focused questions (**at most 2–4 crisp bullets per turn**, proposing a recommended default for each).
5. **Explore Options**:
   - Compare **2–3 practical approaches** (architectural complexity, trade-offs, risks) and recommend the simplest YAGNI option.
6. **Emit Ready Spec & Handoff**:
   - Once requirements align, write `.opencode/work/<slug>/00-spec.md` (`<= 120` lines) with:
     - `Goal` & `Non-Goals`
     - `Deliverable Root`
     - `Chosen Approach` & `Key Decisions`
     - `Acceptance Criteria` (verifiable outcomes + commands/checks where applicable)
     - `Risks`
   - Do **NOT** auto-implement. Conclude cleanly and tell the user they can approve execution by running `/build` (which consumes `.opencode/work/<slug>/00-spec.md`).

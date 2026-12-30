---
name: prompt-master
description: "Writes crisp, token-efficient inter-agent delegation briefs and optimizes single, production-ready prompts for Claude, GPT/o3, Gemini, Grok, DeepSeek, Qwen, and open-weight models."
---

# prompt-master

Use this skill in two focused modes: (1) crisp inter-agent delegation briefs inside OpenCode Free Factory, and (2) crafting or refining user prompts for a specific AI tool. Zero filler, zero hidden chain-of-thought requests, zero wasted tokens.

## Mode 1: Inter-Agent Delegation Brief (Maestro -> Coder / Reviewer)

Keep every delegation prompt under ~25 lines using this exact structure:

```text
Role: executor | auditor (Mode: PLAN_AUDIT | PLAN_REBUTTAL | PHASE_AUDIT | PHASE_REBUTTAL)
Deliverable Root: <absolute project dir>
Phase / Goal: <one concrete sentence>
References: <exact path:line list>
Scope & Non-Goals: <what MUST and MUST NOT change>
Acceptance Checks:
  - <exact executable command expecting exit 0>
Report Path: .opencode/work/<slug>/<phase-N-report.md | phase-N-audit.md> (cap <= 80 lines)
```

Rules for delegation briefs:
- Pass exact `path:line` anchors instead of pasting whole files or essays.
- Use binary, executable acceptance checks (never vague "looks good").
- Never pass manual `model` overrides to subagents or weaken safety/billing guards.
- Ask for conclusions, exact command output, and exit codes — never hidden reasoning traces.

## Mode 2: User Prompt Engineering

### 1. Silent Intent Extraction
Before writing a prompt, extract the critical dimensions (ask at most 3 short clarifying questions if target tool, task, or output format is ambiguous):
- **Task**: convert vague verbs into concrete operations.
- **Target tool**: exact product/surface (API vs chat vs coding agent).
- **Output format**: shape, length, language, and file/code format.
- **Constraints & scope**: what must and must not happen.
- **Input / Context**: provided data, repo state, or prior decisions.
- **Success criteria**: binary pass/fail check when the task is complex.

### 2. Hard Rules
- Never request hidden chain-of-thought or verbatim internal reasoning; ask for conclusions, assumptions, evidence, and verification results.
- Prefer direct structure (role, context, examples, grounding anchors, binary verification) over simulated multi-persona or branching tricks (fake MoE / ToT / GoT / self-consistency).
- Verify current model slugs and controls when browsing is available; never invent parameters or capabilities.
- Output format: one ready-to-paste prompt block, then one line naming the target tool and what was optimized. Add at most 1-2 lines of setup instructions only if required.

### 3. Durable Model-Family Guidance
- **Claude**: clear direct instructions, XML tags (`<context>`, `<task>`, `<constraints>`, `<output_format>`) for mixed inputs, positive target wording, effort control instead of manual reasoning scripts.
- **GPT / Codex**: state domain context, approval boundaries, tool expectations, and acceptance criteria; keep prompts lean and specify output length explicitly.
- **Reasoning models (o3, o4-mini, DeepSeek-R1, Qwen3 thinking)**: short clean goal + constraints + output format only; never add "think step by step" scaffolding.
- **Gemini**: leverage long context, add grounding locks ("Base your response only on the provided context") and citation checks ("If uncertain, say [uncertain]") plus explicit format examples.
- **Grok**: outcome-focused (Goal, Context, Constraints, Tools, Done); explicitly require web/X search when current facts are needed.
- **Qwen instruct / Llama / Mistral / open-weight**: flat simple structure, explicit role assignment, tight scope, and concrete JSON/output schema examples.

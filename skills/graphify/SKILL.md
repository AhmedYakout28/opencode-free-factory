---
name: graphify
description: AST knowledge-graph navigation (GRAPH_REPORT.md, def, callers, outline, update) to map unfamiliar repos and cut raw file-reading tokens.
---

# Graphify (AST Codebase Navigation)

Use before reading dozens of raw files in large or unfamiliar repositories.

## Workflow
1. **Check Existing Graph First**: If `graphify-out/GRAPH_REPORT.md` exists, read it first instead of blindly scanning the whole tree.
2. **Targeted Lookups**: Use terse structural queries (`graphify def <symbol>`, `graphify callers <symbol>`, `graphify outline <file>`) to jump straight to exact `file:line` ranges.
3. **Check Freshness**: Compare the graph against `git rev-parse HEAD`; remember uncommitted edits may not be indexed yet — cross-check with targeted text search when needed.
4. **Refresh After Edits**: Run `graphify update .` (no LLM needed for code AST) after meaningful code changes.
5. **Fallback Cleanly**: If `graphify` CLI is unavailable, use targeted ripgrep/search and narrow line-range reads instead of bulk dumps.

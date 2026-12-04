# 🏭 Ultimate Free AI Factory - Workflow Documentation

**A zero-cost, never-stopping AI development factory built on OpenCode with intelligent multi-tier fallback across 11 provider tiers.**

---

## 🎯 What This Gives You

| Feature | Before | After |
|---------|--------|-------|
| **Cost** | $$$ (frontier models) | **$0** (free tiers + local) |
| **Uptime** | Single provider fails → stop | **11-tier fallback** → never stops |
| **Model Quality** | One model for everything | **Tier routing**: fast/medium/heavy per task |
| **Persistence** | Lost context on disconnect | **Disk-based**: `/resume` from exact point |
| **Privacy** | Cloud only | **Local-first**: Ollama/LM Studio/vLLM |
| **Speed** | Fixed model | **Groq LPU** for instant, **Local** for unlimited |

---

## 🏗️ Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  YOUR 5-AGENT WORKFLOW (maestro → planner → critic → executor → verifier)  │
│  └─ Persisted to .opencode/work/<task>/STATE.md                            │
└────────────────────────────────┬────────────────────────────────────────────┘
                                 │
        ┌────────────────────────┼────────────────────────┐
        ▼                        ▼                        ▼
┌───────────────┐        ┌───────────────┐        ┌───────────────┐
│ TIER ROUTER   │        │ RUNTIME       │        │ PROVIDER      │
│ (model-router)│        │ FALLBACK      │        │ ROUTER        │
│               │        │ (fallback)    │        │ (OpenRouter)  │
│ @fast→research│        │ 429/quota→next│        │ auto-router   │
│ @medium→impl  │        │ cooldown 3min │        │ + fallbacks   │
│ @heavy→arch   │        │ 15 attempts   │        │ cross-provider│
└───────┬───────┘        └───────┬───────┘        └───────┬───────┘
        │                        │                        │
        └────────────────────────┼────────────────────────┘
                                 ▼
        ┌─────────────────────────────────────────────────────────────┐
        │              UNIFIED MODEL POOL (11 TIERS)                  │
        ├─────────────────────────────────────────────────────────────┤
        │  1️⃣  OpenCode Console      → 9 free models, NO KEY         │
        │  2️⃣  OpenRouter :free      → 50-1000 req/day               │
        │  3️⃣  Google AI Studio      → Gemini 3.8 Flash free tier    │
        │  4️⃣  Groq                  → 1K req/day, LPU speed         │
        │  5️⃣  Requesty              → 200 req/day, no card          │
        │  6️⃣  UnoRouter             → ~1 req/min, Discord rewards   │
        │  7️⃣  Kilo Gateway          → Auto Free tier, 22 models     │
        │  8️⃣  NVIDIA Build          → 52 trial models               │
        │  9️⃣  Cloudflare Workers AI → 10K neurons/day               │
        │  🔟  GitHub Copilot Free    → Monthly credits via OAuth     │
        │  1️⃣1️⃣ LOCAL (Ollama/LM Studio/vLLM) → UNLIMITED, PRIVATE  │
        └─────────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start

### 1. Prerequisites
```powershell
# Install OpenCode
npm install -g opencode-ai

# Install plugins
npm install -g opencode-model-router opencode-runtime-fallback

# Install free-model-router (single file)
mkdir -p ~/.config/opencode/plugins ~/.config/opencode/command
curl -sL https://raw.githubusercontent.com/soficis/opencode-free-model-router/master/free-model-router.ts \
  -o ~/.config/opencode/plugins/free-model-router.ts
curl -sL https://raw.githubusercontent.com/soficis/opencode-free-model-router/master/command/free.md \
  -o ~/.config/opencode/command/free.md
```

### 2. Set API Keys (Optional but Recommended)
```powershell
# Required for full fallback depth
[Environment]::SetEnvironmentVariable('OPENROUTER_API_KEY', 'sk-or-v1-...', 'User')
[Environment]::SetEnvironmentVariable('GOOGLE_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('GROQ_API_KEY', 'gsk_...', 'User')
[Environment]::SetEnvironmentVariable('REQUESTY_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('UNOROUTER_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('KILO_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('NVIDIA_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('CLOUDFLARE_API_KEY', '...', 'User')
[Environment]::SetEnvironmentVariable('CLOUDFLARE_ACCOUNT_ID', '...', 'User')
```

### 3. Setup Local Models (UNLIMITED Tier)
```powershell
# Auto-detect hardware & pull best models
.\setup-local-models.ps1 -Auto

# Or manually for specific hardware
.\setup-local-models.ps1 -Model qwen3.8:27b -ContextLength 65536
```

### 4. Start the Factory
```powershell
# Full startup with health checks
.\start-factory.ps1

# Local only (no cloud)
.\start-factory.ps1 -LocalOnly

# Skip health checks
.\start-factory.ps1 -SkipHealthCheck
```

---

## 🎮 Usage in OpenCode

### Core Workflow Commands
```bash
# Run full workflow: plan → critic → execute → verify
/build "Add user authentication with JWT"

# Resume from last checkpoint (after disconnect/crash)
/resume

# Check current model routing
/tiers
/router status
```

### Model Control
```bash
# Budget modes
/budget budget      # Aggressive savings (default)
/budget quality     # Quality first
/budget deep        # Heavy-first for architecture
/budget local-only  # Force local models only

# Presets (entire provider stacks)
/preset ultimate-free-factory
/preset openrouter-free
/preset google-free
/preset local-unlimited

# Free model router
/free on            # All messages → free models
/free auto          # Only research agents → free models
/free off           # Back to paid
@free <model> <task> # One-shot free model
```

### External Control (PowerShell)
```powershell
# Show current config
.\switch-models.ps1 -List

# Switch single agent
.\switch-models.ps1 -Agent executor -Model "ollama/qwen3-coder-30b-65536" -Tier medium

# Switch entire preset
.\switch-models.ps1 -Preset local-unlimited

# Switch budget mode
.\switch-models.ps1 -Mode budget

# Test fallback chain
.\switch-models.ps1 -TestFallback -TestAgent executor
```

---

## 🤖 Agent Roles & Tier Assignment

| Agent | Role | Tier | Model Family | Purpose |
|-------|------|------|--------------|---------|
| **maestro** | Orchestrator | `@medium` | Anthropic/Claude | Delegates, never writes code |
| **planner** | Researcher | `@fast` | Google/Gemini | Deep research, web search, plan writing (read-only) |
| **critic** | Adversarial | `@heavy` | OpenAI/GPT | Attacks plans & code, different family for genuine disagreement |
| **executor** | Coder | `@medium` | Anthropic/Claude | Implements ONE phase, coding specialist |
| **verifier** | Tester | `@medium` | Anthropic/Claude | Runs tests, records evidence only |

**Loop**: `plan → critic attacks (×3) → executor → verifier → critic+planner review → PASS → next phase`

---

## 🔄 Fallback Chain Logic

### Tier Routing (model-router)
```
Task Type                    → Tier → Model
─────────────────────────────────────────────────────────
grep/read/search/web/lookup  → @fast  → Nemotron 3.5 Super VL (free)
edit/write/test/refactor     → @medium→ Gemini 3.8 Flash (free)
arch/debug/security/rca      → @heavy → Claude 3.5 Haiku ($0.25/M)
```

### Runtime Fallback (opencode-runtime-fallback)
```
Trigger: 429, 500, 502, 503, 504, quota, billing, timeout, model_not_found
Action:  Cooldown 180s → Next model in chain → Max 15 attempts
```

### Provider Fallback (OpenRouter + model-router)
```
OpenRouter fails → Anthropic direct → OpenAI direct → Google direct → Groq → Local
```

### Final Safety Net: LOCAL (UNLIMITED)
```
Ollama / LM Studio / vLLM → ALWAYS available, zero cost, private
```

---

## 💻 Local Model Recommendations (2026)

### By Hardware

| Hardware | Best Models | Why |
|----------|-------------|-----|
| **16 GB** | `mimo-v2.6:9b`, `gemma4:12b`, `qwen3.5:9b` | Fit with 64K context headroom |
| **24 GB VRAM** | `qwen3.8:27b`, `devstral-small-2:24b`, `muse-glimmer:30b` | Best coding scores |
| **32 GB** | `qwen3.8:27b`, `flint:40b`, `nemotron-3.5-lightning` | Headroom for 128K+ context |
| **48 GB** | `flint:40b`, `qwen3.8:27b` (Q8), `ripple-preview:65b` | Speed + quality |
| **64 GB+** | `ripple-preview:65b`, `gpt-oss:120b`, `nemotron-3.5-super` | Frontier local |

### Critical: Context Length
```bash
# REQUIRED for OpenCode: 64K+ tokens
OLLAMA_CONTEXT_LENGTH=65536 ollama serve

# Or use Modelfile variants (created by setup-local-models.ps1)
ollama run qwen3.8-27b-65536
```

### Verify Tool Calling
```bash
# Models MUST support tools (check Ollama tags)
ollama run qwen3.8:27b "Use ls tool to list files"
```

---

## 🔧 Configuration Files

| File | Purpose | Auto-Generated? |
|------|---------|-----------------|
| `opencode.json` | Master config: providers, agents, plugins | No (edit manually) |
| `opencode-model-router.overrides.jsonc` | Tier routing, presets, fallbacks | Via `switch-models.ps1` |
| `opencode-fallback.jsonc` | Runtime fallback chains | Via `switch-models.ps1` |
| `free-model-router.json` | Free model preferences, ZDR privacy | Manual |
| `switch-models.ps1` | Smart model switcher | No |
| `setup-local-models.ps1` | Local model installer | No |
| `start-factory.ps1` | Full startup + health check | No |
| `health-check.ps1` | Comprehensive verification | No |

---

## 📊 Monitoring & Debugging

### In OpenCode
```bash
/tiers                    # Show active tiers & models
/router status            # Routing decisions
/router overrides         # Config file status
/free                     # Free router status
```

### External
```powershell
# Full health check
.\health-check.ps1

# With benchmarks
.\health-check.ps1 -Benchmark

# Show current assignments
.\switch-models.ps1 -List

# Test fallback chain depth
.\switch-models.ps1 -TestFallback -TestAgent executor
```

### Logs
- OpenCode logs: `~/.local/share/opencode/log/opencode.log`
- Plugin logs: Visible in OpenCode TUI (collapsed "Updates" rows)
- Ollama: `ollama ps` shows GPU/CPU split

---

## 🛡️ Privacy & Data Policy

| Tier | Privacy | Training on Prompts? |
|------|---------|---------------------|
| **Local (Ollama/LM Studio/vLLM)** | ✅ Complete | ❌ Never |
| **OpenCode Console (beam-free, deepseek, glm, nemotron)** | ✅ Zero-retention* | ❌* |
| **OpenRouter :free** | Varies by upstream | Check model card |
| **Google AI Studio (free)** | ⚠️ Used to improve products | ✅ Yes |
| **Groq (free)** | ✅ No training | ❌ No |
| **Requesty (zdr-only mode)** | ✅ Zero retention | ❌ Blocked |

*Configured `mode: "zdr-only"` in `free-model-router.json` blocks documented trainers (mimo, nemotron, big-pickle, etc.)

---

## 🚨 Troubleshooting

### "Model not found" / "Tool calling failed"
```powershell
# Verify model has tools tag
ollama show qwen3.8:27b | Select-String "tool"

# Increase context length
.\setup-local-models.ps1 -Model qwen3.8:27b -ContextLength 131072
```

### "All models rate limited"
```powershell
# Force local-only mode
.\switch-models.ps1 -Preset local-unlimited
# Or in OpenCode:
/budget local-only
```

### "OpenCode can't connect to Ollama"
```bash
# Check Ollama is running with correct context
ollama ps
# Should show 100% GPU and context 65536+

# Restart with context
OLLAMA_CONTEXT_LENGTH=65536 ollama serve
```

### "Fallback not triggering"
```powershell
# Check fallback config
.\switch-models.ps1 -TestFallback -TestAgent executor

# Verify plugin loaded
# In OpenCode: /plugin list → should show opencode-runtime-fallback
```

---

## 📈 Performance Tips

1. **Use Groq for speed**: LPU inference ~10x faster for `gpt-oss-120b`, `qwen-3.8-27b`
2. **Local for privacy + unlimited**: `flint:40b` (MoE, 2.5B active) = fastest local
3. **Nemotron 3.5 Lightning**: 1M context for huge repos, built for agents
4. **Budget mode + local fallback**: Best cost/quality balance
5. **Pre-warm models**: `ollama run qwen3.8:27b "warmup"` before session

---

## 🔗 Key Resources

- **OpenCode Docs**: https://opencode.ai/docs
- **Model Router Plugin**: https://github.com/marco-jardim/opencode-model-router
- **Runtime Fallback**: https://github.com/youngbinkim0/opencode-fallback
- **Free Model Router**: https://github.com/soficis/opencode-free-model-router
- **Free Providers List**: https://github.com/mnk-works/opencode-free-providers
- **Local Model Guide**: https://byoklist.com/guides/best-local-llm
- **Ollama Models**: https://ollama.com/library

---

## 🎯 The Promise

> **This factory never stops.** Even if every cloud provider fails, your local models (Ollama/LM Studio/vLLM) keep working. Your workflow persists to disk. Your agents have tier-appropriate models. Your fallback chain has 11 tiers of depth. You own the AI, not the other way around.

**Welcome to infinite free AI development.** 🏭✨
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ID = "factory-auto-router";
const AUTO_PROVIDER_ID = "opencode";
const AUTO_MODEL_ID = "auto";
const DEFAULT_COOLDOWN_MS = 180 * 1000;
const MAX_COOLDOWN_MS = 12 * 60 * 60 * 1000;

export class NoHealthyRouteError extends Error {
  constructor({ preset, role, cooledCount, earliestRetryAtMs = null, retryAfterMs = 0 }) {
    const retrySec = Math.ceil(Math.max(0, Number(retryAfterMs) || 0) / 1000);
    const retryHint = retrySec > 0 ? `; earliest retry in ${retrySec}s` : "";
    super(`No healthy non-cooled route available for preset '${preset}' and role '${role}' (${cooledCount} candidate(s) in cooldown${retryHint})`);
    this.name = "NoHealthyRouteError";
    this.code = "NO_HEALTHY_ROUTE";
    this.preset = preset;
    this.role = role;
    this.cooledCount = cooledCount;
    this.earliestRetryAtMs = earliestRetryAtMs;
    this.retryAfterMs = Math.max(0, Number(retryAfterMs) || 0);
  }
}

export function parseCooldownFromError(errorObj, defaultCooldownMs = DEFAULT_COOLDOWN_MS) {
  let errStr = "";
  try {
    errStr = typeof errorObj === "string" ? errorObj : JSON.stringify(errorObj || "");
  } catch {
    errStr = String(errorObj || "");
  }
  const retryableRe = /(?:429|503|529|provider\.free-limit|FreeUsageLimitError|rate[_ ]limit|free usage limit|free-models-per-day|quota|tenant.*quota|unavailable|overloaded|timed? out)/i;
  if (!retryableRe.test(errStr)) {
    return null;
  }

  let parsedRetryMs = Number(
    errorObj && typeof errorObj === "object"
      ? (errorObj.retryAfterMs ?? errorObj.retry_after_ms ?? (errorObj.data && errorObj.data.retryAfterMs))
      : NaN
  );
  if (!Number.isFinite(parsedRetryMs) || parsedRetryMs <= 0) {
    const m = errStr.match(/"retryAfterMs"\s*:\s*(\d+)/);
    if (m) parsedRetryMs = Number(m[1]);
  }

  const floorMs = Number.isFinite(Number(defaultCooldownMs)) && Number(defaultCooldownMs) > 0
    ? Number(defaultCooldownMs)
    : DEFAULT_COOLDOWN_MS;
  const rawDuration = Number.isFinite(parsedRetryMs) && parsedRetryMs > 0 ? parsedRetryMs : floorMs;
  const durationMs = Math.min(MAX_COOLDOWN_MS, Math.max(floorMs, rawDuration));

  const providerWide = /(?:provider\.free-limit|FreeUsageLimitError|free usage limit reached|free-models-per-day|tenant\s+\S+\s+quota\s+exceeded)/i.test(errStr);
  return { durationMs, providerWide };
}

export function loadCooldownState(statePath, nowMs = Date.now()) {
  const map = new Map();
  try {
    if (!statePath || !fs.existsSync(statePath)) return map;
    const raw = fs.readFileSync(statePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        const exp = Number(v);
        if (Number.isFinite(exp) && exp > nowMs) {
          map.set(k, exp);
        }
      }
    }
  } catch {
    // Corrupted or unreadable state must never break routing
  }
  return map;
}

export function saveCooldownState(statePath, cooldownMap, nowMs = Date.now()) {
  try {
    if (!statePath || !(cooldownMap instanceof Map)) return;
    const out = {};
    for (const [k, v] of cooldownMap.entries()) {
      const exp = Number(v);
      if (Number.isFinite(exp) && exp > nowMs) {
        out[k] = exp;
      }
    }
    fs.writeFileSync(statePath, JSON.stringify(out, null, 2) + "\n", "utf8");
  } catch {
    // Persistence errors must never break routing
  }
}

export function isModelInActiveCooldown(baseId, cooldownMap, nowMs = Date.now()) {
  if (!baseId || !(cooldownMap instanceof Map) || cooldownMap.size === 0) return false;
  try {
    const parts = parseModelRef(baseId);
    const mExp = cooldownMap.get(parts.baseId) || 0;
    const pExp = cooldownMap.get(`provider:${parts.providerID}`) || 0;
    return mExp > nowMs || pExp > nowMs;
  } catch {
    return false;
  }
}

export function isProjectFallbackDisabled(projectDir) {
  try {
    if (!projectDir) return false;
    const fbFile = path.join(projectDir, ".opencode", "opencode-fallback.jsonc");
    if (!fs.existsSync(fbFile)) return false;
    const raw = fs.readFileSync(fbFile, "utf8");
    const parsed = JSON.parse(stripJsoncComments(raw));
    return Boolean(parsed && parsed.enabled === false);
  } catch {
    return false;
  }
}

export function stripJsoncComments(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = i + 1 < text.length ? text[i + 1] : "";

    if (inLineComment) {
      if (ch === "\r" || ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      } else if (ch === "\r" || ch === "\n") {
        out += ch;
      }
      continue;
    }

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    out += ch;
  }

  return out;
}

export function parseModelRef(ref) {
  const trimmed = String(ref || "").trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx < 1 || slashIdx >= trimmed.length - 1) {
    throw new Error(`Invalid model reference '${ref}'`);
  }
  const providerID = trimmed.slice(0, slashIdx);
  const rest = trimmed.slice(slashIdx + 1);
  const hashIdx = rest.indexOf("#");
  const id = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
  const variant = hashIdx >= 0 ? rest.slice(hashIdx + 1) : undefined;
  return {
    providerID,
    id,
    baseId: `${providerID}/${id}`,
    variant: variant && variant.length > 0 ? variant : undefined,
  };
}

export function mapAgentToRole(agentId) {
  const norm = String(agentId || "").trim().toLowerCase();
  if (norm === "maestro" || norm === "plan") return "maestro";
  if (norm === "executor" || norm === "build") return "executor";
  if (norm === "auditor") return "auditor";
  return "global";
}

export function classifyPromptComplexity(promptText, fileCount = 0) {
  const text = String(promptText || "").trim();
  const files = Number(fileCount) || 0;

  if (
    files >= 2 ||
    text.length >= 320 ||
    /\b(architect(?:ure)?|refactor|multi-?file|migrat(?:e|ion)|security|audit|design|benchmark|race[- ]?condition|concurrency|debug(?:ging)?|root[- ]?cause)\b/i.test(text) ||
    /(?:\u0645\u0639\u0645\u0627\u0631\u064a\u0629|\u0647\u064a\u0643\u0644\u0629|\u0625\u0639\u0627\u062f\u0629 \u0647\u064a\u0643\u0644\u0629|\u0627\u0639\u0627\u062f\u0629 \u0647\u064a\u0643\u0644\u0629|\u0645\u0631\u0627\u062c\u0639\u0629|\u062a\u062f\u0642\u064a\u0642|\u062e\u0637\u0629|\u062a\u0635\u0645\u064a\u0645|\u062a\u062d\u0642\u064a\u0642|\u0639\u0637\u0644|\u062e\u0637\u0623 \u0645\u0639\u0642\u062f|\u0639\u062f\u0629 \u0645\u0644\u0641\u0627\u062a)/.test(text)
  ) {
    return "complex";
  }

  if (
    files === 0 &&
    text.length <= 120 &&
    (
      /\b(typo|rename|comment|format|lint|pong|hello|hi|test|status|explain briefly|reply with)\b/i.test(text) ||
      /(?:\u062a\u0631\u062c\u0645\u0629|\u062e\u0637\u0623 \u0627\u0645\u0644\u0627\u0626\u064a|\u062a\u0639\u062f\u064a\u0644 \u0628\u0633\u064a\u0637|\u0633\u0631\u064a\u0639)/.test(text)
    )
  ) {
    return "simple";
  }

  return "standard";
}

export function computeDesiredEffort(role, complexity, efficiency = "high") {
  let desired = "medium";
  if (role === "auditor") {
    desired = "high";
  } else if (role === "maestro") {
    desired = complexity === "simple" ? "medium" : "high";
  } else if (role === "executor") {
    desired = complexity === "complex" ? "high" : (complexity === "simple" ? "low" : "medium");
  } else {
    desired = complexity === "complex" ? "high" : "medium";
  }

  // Quota protection: cap verbose efficiency != 'high' models at 'medium'
  if (efficiency !== "high" && desired === "high") {
    desired = "medium";
  }
  return desired;
}

export function resolveSafeVariant(desiredEffort, supportedVariants) {
  if (!supportedVariants) return undefined;
  const set = supportedVariants instanceof Set
    ? supportedVariants
    : new Set(Array.isArray(supportedVariants) ? supportedVariants : []);
  if (set.size === 0) return undefined;

  if (desiredEffort === "high") {
    if (set.has("high")) return "high";
    if (set.has("medium")) return "medium";
    return undefined;
  }
  if (desiredEffort === "medium") {
    if (set.has("medium")) return "medium";
    if (set.has("low")) return "low";
    return undefined;
  }
  if (desiredEffort === "low") {
    if (set.has("low")) return "low";
    if (set.has("none")) return "none";
    if (set.has("medium")) return "medium";
    return undefined;
  }
  return undefined;
}

export function getModelRoleScore(meta, role) {
  const rs = meta && meta.role_scores;
  if (!rs) return 70;
  if (role === "maestro" || role === "executor" || role === "auditor") {
    const val = Number(rs[role]);
    return Number.isFinite(val) ? val : 70;
  }
  const m = Number.isFinite(Number(rs.maestro)) ? Number(rs.maestro) : 70;
  const e = Number.isFinite(Number(rs.executor)) ? Number(rs.executor) : 70;
  const a = Number.isFinite(Number(rs.auditor)) ? Number(rs.auditor) : 70;
  return Math.round((m + e + a) / 3);
}

function isCostClassConfirmed(costClass, env) {
  const e = env || {};
  if (costClass === "copilot_entitlement") {
    return e.OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED === "true";
  }
  if (costClass === "google_free_tier_only") {
    return e.OPENCODE_GOOGLE_FREE_TIER_CONFIRMED === "true";
  }
  if (costClass === "dev_free_tier_only") {
    return e.OPENCODE_DEV_FREE_TIERS_CONFIRMED === "true";
  }
  return true;
}

function isPresetConfirmed(presetObj, env) {
  const e = env || {};
  const reqs = Array.isArray(presetObj.requires_envs)
    ? presetObj.requires_envs
    : (presetObj.requires_env ? [presetObj.requires_env] : []);
  for (const reqEnv of reqs) {
    if (reqEnv && e[reqEnv] !== "true") {
      return false;
    }
  }
  return true;
}

export function selectOptimalRoute({
  agent = "build",
  promptText = "",
  fileCount = 0,
  allowlist,
  activePreset = "strict-free-no-copilot",
  env = process.env,
  availableModels = null,
  cooldownMap = null,
  nowMs = Date.now(),
}) {
  if (!allowlist || !allowlist.models || !allowlist.presets) {
    throw new Error("Invalid allowlist object");
  }

  let presetName = activePreset;
  let presetObj = allowlist.presets[presetName];
  if (!presetObj || !isPresetConfirmed(presetObj, env)) {
    presetName = "strict-free-no-copilot";
    presetObj = allowlist.presets[presetName];
  }
  if (!presetObj) {
    throw new Error(`Preset '${presetName}' not found in allowlist`);
  }

  const allowedClasses = new Set(Array.isArray(presetObj.allowed_cost_classes) ? presetObj.allowed_cost_classes : ["zero_billing"]);
  const excluded = allowlist.excluded_broken_models || {};
  const forbiddenPrefixes = Array.isArray(allowlist.forbidden_runtime_prefixes) ? allowlist.forbidden_runtime_prefixes : [];
  const role = mapAgentToRole(agent);
  const complexity = classifyPromptComplexity(promptText, fileCount);

  const candidates = [];
  for (const [baseId, meta] of Object.entries(allowlist.models)) {
    if (!meta || baseId === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`) continue;
    if (Object.prototype.hasOwnProperty.call(excluded, baseId)) continue;
    if (forbiddenPrefixes.some((p) => baseId.toLowerCase().startsWith(String(p).toLowerCase()))) continue;
    if (baseId.startsWith("openrouter/") && !baseId.endsWith(":free")) continue;
    if (!allowedClasses.has(meta.cost_class)) continue;
    if (!isCostClassConfirmed(meta.cost_class, env)) continue;

    if (availableModels && !availableModels.has(baseId)) continue;

    const parts = parseModelRef(baseId);
    candidates.push({
      baseId,
      providerID: parts.providerID,
      id: parts.id,
      score: getModelRoleScore(meta, role),
      efficiency: meta.efficiency || "medium",
      tier: Number.isFinite(Number(meta.tier)) ? Number(meta.tier) : 99,
      isAutoRouter: meta.is_auto_router === true,
    });
  }

  if (candidates.length === 0) {
    throw new Error(`No eligible models found for preset '${presetName}' and role '${role}'`);
  }

  let activeCandidates = candidates;
  if (cooldownMap && cooldownMap.size > 0) {
    activeCandidates = candidates.filter((c) => {
      const mExp = cooldownMap.get(c.baseId) || 0;
      const pExp = cooldownMap.get(`provider:${c.providerID}`) || 0;
      return mExp <= nowMs && pExp <= nowMs;
    });
    if (activeCandidates.length === 0) {
      let earliestRetryAtMs = Infinity;
      for (const c of candidates) {
        const mExp = cooldownMap.get(c.baseId) || 0;
        const pExp = cooldownMap.get(`provider:${c.providerID}`) || 0;
        const effectiveExp = Math.max(mExp, pExp);
        if (effectiveExp > nowMs && effectiveExp < earliestRetryAtMs) {
          earliestRetryAtMs = effectiveExp;
        }
      }
      const retryAfterMs = Number.isFinite(earliestRetryAtMs) ? Math.max(0, earliestRetryAtMs - nowMs) : 0;
      throw new NoHealthyRouteError({
        preset: presetName,
        role,
        cooledCount: candidates.length,
        earliestRetryAtMs: Number.isFinite(earliestRetryAtMs) ? earliestRetryAtMs : null,
        retryAfterMs,
      });
    }
  }

  // Prefer concrete, transparent scored models over opaque external auto-routers
  const nonAutoCandidates = activeCandidates.filter((c) => !c.isAutoRouter);
  const pool = nonAutoCandidates.length > 0 ? nonAutoCandidates : activeCandidates;

  pool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aHigh = a.efficiency === "high" ? 1 : 0;
    const bHigh = b.efficiency === "high" ? 1 : 0;
    if (bHigh !== aHigh) return bHigh - aHigh;
    if (a.tier !== b.tier) return a.tier - b.tier;
    return a.baseId < b.baseId ? -1 : (a.baseId > b.baseId ? 1 : 0);
  });

  const chosen = pool[0];
  const desiredEffort = computeDesiredEffort(role, complexity, chosen.efficiency);
  const supported = availableModels instanceof Map ? availableModels.get(chosen.baseId) : undefined;
  const variant = resolveSafeVariant(desiredEffort, supported);

  return {
    providerID: chosen.providerID,
    id: chosen.id,
    baseId: chosen.baseId,
    variant,
    role,
    score: chosen.score,
    complexity,
    desiredEffort,
    efficiency: chosen.efficiency,
    preset: presetName,
  };
}

function readFactoryState(configRoot) {
  const allowlistPath = path.join(configRoot, "workflow", "allowlist.json");
  const fallbackPath = path.join(configRoot, "opencode-fallback.jsonc");
  const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  let activePreset = "strict-free-no-copilot";
  let cooldownSeconds = 180;
  try {
    const fbRaw = fs.readFileSync(fallbackPath, "utf8");
    const fbCfg = JSON.parse(stripJsoncComments(fbRaw));
    if (fbCfg && fbCfg.active_preset) activePreset = String(fbCfg.active_preset);
    if (fbCfg && Number.isFinite(Number(fbCfg.cooldown_seconds))) cooldownSeconds = Number(fbCfg.cooldown_seconds);
  } catch {
    // Fall back safely to strict-free-no-copilot
  }
  return { allowlist, activePreset, cooldownMs: cooldownSeconds * 1000 };
}

function extractPromptText(prompt) {
  if (typeof prompt === "string") return { text: prompt, fileCount: 0 };
  if (!prompt || typeof prompt !== "object") return { text: "", fileCount: 0 };
  const fileCount = Array.isArray(prompt.files) ? prompt.files.length : 0;
  if (typeof prompt.text === "string" && prompt.text.length > 0) {
    return { text: prompt.text, fileCount };
  }
  if (Array.isArray(prompt.parts)) {
    const joined = prompt.parts
      .filter((p) => p && typeof p.text === "string")
      .map((p) => p.text)
      .join(" ");
    return { text: joined, fileCount };
  }
  return { text: "", fileCount };
}

function appendAutoLog(configRoot, payload) {
  try {
    const logPath = path.join(configRoot, "factory-auto-router.log");
    const line = JSON.stringify({ ts: new Date().toISOString(), ...payload }) + "\n";
    fs.appendFileSync(logPath, line, "utf8");
  } catch {
    // Logging must never block routing
  }
}

export default {
  id: PLUGIN_ID,
  async setup(ctx) {
    const pluginFile = fileURLToPath(import.meta.url);
    const configRoot = path.dirname(path.dirname(pluginFile));
    const cooldownStatePath = path.join(configRoot, "factory-auto-cooldown.state.json");

    const availableModels = new Map();
    const cooldownMap = loadCooldownState(cooldownStatePath, Date.now());
    const autoSessions = new Map();
    const registrations = [];

    registrations.push(
      await ctx.provider.transform((editor) => {
        availableModels.clear();
        for (const rec of editor.list()) {
          const pid = rec.provider && rec.provider.id ? String(rec.provider.id) : "";
          if (!pid || !rec.models) continue;
          for (const [mid, info] of rec.models.entries()) {
            const baseId = `${pid}/${mid}`;
            if (baseId === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`) continue;
            const variants = new Set(
              Array.isArray(info && info.variants)
                ? info.variants.map((v) => (v && v.id ? String(v.id) : "")).filter(Boolean)
                : []
            );
            availableModels.set(baseId, variants);
          }
        }

        const oc = editor.get(AUTO_PROVIDER_ID);
        if (!oc || !oc.models) return;
        const existing = Array.from(oc.models.values()).filter((m) => m.id !== AUTO_MODEL_ID);
        const sample =
          oc.models.get("deepseek-v4.1-flash-free") ||
          existing.find((m) => m.id.endsWith("-free") && Array.isArray(m.cost) && m.cost.length === 0) ||
          existing[0];
        if (!sample) return;

        const autoModel = {
          ...sample,
          id: AUTO_MODEL_ID,
          name: "Auto (Free Factory - Best per Role & Effort)",
          cost: [],
          enabled: true,
          status: "active",
          variants: Array.isArray(sample.variants) ? [...sample.variants] : [],
        };
        editor.models.set(AUTO_PROVIDER_ID, [autoModel, ...existing]);
      })
    );

    registrations.push(
      await ctx.session.hook("retry", (input) => {
        try {
          let cdMs = DEFAULT_COOLDOWN_MS;
          try {
            cdMs = readFactoryState(configRoot).cooldownMs;
          } catch {}
          const parsedCd = parseCooldownFromError(input && input.error ? input.error : "", cdMs);
          if (parsedCd && input && input.model && input.model.providerID && input.model.id) {
            const nowMs = Date.now();
            const exp = nowMs + parsedCd.durationMs;
            const targetBase = `${input.model.providerID}/${input.model.id}`;
            cooldownMap.set(targetBase, Math.max(cooldownMap.get(targetBase) || 0, exp));
            if (parsedCd.providerWide) {
              const pKey = `provider:${input.model.providerID}`;
              cooldownMap.set(pKey, Math.max(cooldownMap.get(pKey) || 0, exp));
            }
            saveCooldownState(cooldownStatePath, cooldownMap, nowMs);
            appendAutoLog(configRoot, {
              event: "cooldown_recorded",
              sessionID: input.sessionID,
              target: targetBase,
              durationMs: parsedCd.durationMs,
              providerWide: parsedCd.providerWide,
            });
          }
        } catch {
          // Never interrupt retry flow
        }
      })
    );

    registrations.push(
      await ctx.session.hook("prompt", async (input) => {
        let curBase = "";
        try {
          const nowMs = Date.now();
          const persistedCd = loadCooldownState(cooldownStatePath, nowMs);
          for (const [k, exp] of persistedCd.entries()) {
            if ((cooldownMap.get(k) || 0) < exp) {
              cooldownMap.set(k, exp);
            }
          }

          const session = await ctx.session.get({ sessionID: input.sessionID });
          const curModel = session && session.model ? session.model : null;
          curBase = curModel && curModel.providerID && curModel.id
            ? `${curModel.providerID}/${curModel.id}`
            : "";

          const isExplicitAuto = curBase === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
          const prevAutoTarget = autoSessions.get(input.sessionID);
          const isStickyAuto = Boolean(prevAutoTarget && curBase === prevAutoTarget);
          const isCooledPreempt =
            !isExplicitAuto &&
            !isStickyAuto &&
            Boolean(curBase) &&
            !isProjectFallbackDisabled(ctx.location && ctx.location.directory) &&
            isModelInActiveCooldown(curBase, cooldownMap, nowMs);

          if (!isExplicitAuto && !isStickyAuto && !isCooledPreempt) {
            autoSessions.delete(input.sessionID);
            return;
          }

          const { allowlist, activePreset } = readFactoryState(configRoot);
          const { text, fileCount } = extractPromptText(input.prompt);
          const route = selectOptimalRoute({
            agent: (session && session.agent) || "build",
            promptText: text,
            fileCount,
            allowlist,
            activePreset,
            env: process.env,
            availableModels: availableModels.size > 0 ? availableModels : null,
            cooldownMap,
            nowMs,
          });

          const target = route.variant
            ? { providerID: route.providerID, id: route.id, variant: route.variant }
            : { providerID: route.providerID, id: route.id };

          await ctx.session.switchModel({ sessionID: input.sessionID, model: target });
          if (isCooledPreempt) {
            appendAutoLog(configRoot, {
              event: "cooldown_preempt",
              sessionID: input.sessionID,
              agent: (session && session.agent) || "build",
              role: route.role,
              from: curBase,
              target: route.variant ? `${route.baseId}#${route.variant}` : route.baseId,
              reason: "active_cooldown",
              preset: route.preset,
            });
          } else {
            autoSessions.set(input.sessionID, route.baseId);
            appendAutoLog(configRoot, {
              event: "auto_route",
              sessionID: input.sessionID,
              agent: (session && session.agent) || "build",
              role: route.role,
              complexity: route.complexity,
              desiredEffort: route.desiredEffort,
              target: route.variant ? `${route.baseId}#${route.variant}` : route.baseId,
              score: route.score,
              preset: route.preset,
            });
          }
        } catch (err) {
          if (err && err.code === "NO_HEALTHY_ROUTE") {
            appendAutoLog(configRoot, {
              event: "no_healthy_route",
              sessionID: input && input.sessionID,
              from: curBase,
              role: err.role,
              preset: err.preset,
              cooledCount: err.cooledCount,
              retryAfterMs: err.retryAfterMs,
              error: err.message,
            });
            throw err;
          }
          appendAutoLog(configRoot, {
            event: "auto_route_error",
            sessionID: input && input.sessionID,
            error: err && err.message ? err.message : String(err),
          });
        }
      })
    );

    return async () => {
      autoSessions.clear();
      cooldownMap.clear();
      availableModels.clear();
      await Promise.all(registrations.map((reg) => reg.dispose()));
    };
  },
};

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_COOLDOWN_MS,
  DEFAULT_TIMEOUT_SECONDS,
  MAX_COOLDOWN_MS,
  FALLBACK_CONTINUATION_PROMPT,
  CooldownPersistenceError,
  NoHealthyRouteError,
  AdmissionBlockedError,
  canonicalizeModelAlias,
  stripJsoncComments,
  parseModelRef,
  formatModelRef,
  parseCooldownFromError,
  isRetryableFallbackError,
  loadCooldownState,
  saveCooldownState,
  DEFAULT_PRIVACY_TTL_MS,
  PrivacyStateError,
  loadPrivacyState,
  savePrivacyState,
  getEffectiveCooldownExpiry,
  isModelInActiveCooldown,
  recordCooldown,
  PERMANENTLY_EXCLUDED_PROVIDERS,
  loadDefaultAllowlist,
  resolveCanonicalAllowlistModel,
  getProviderPolicyEntry,
  evaluateProviderAdmission,
  validateRuntimeModelAdmission,
  isKeyScopedFailure,
  buildProviderRequestHeaders,
  sendProviderHttpRequest,
  hashKeyId,
  formatProviderKeyCooldownKey,
  formatModelKeyCooldownKey,
  parseKeyPoolFromEnv,
  selectHealthyKeyForProvider,
  isProjectFallbackDisabled,
  getNormalizedAgentConfig,
  readFallbackConfig,
  planUnifiedFallback,
} from "../lib/cooldown-fallback.js";

import {
  WorkspaceContainmentError,
  normalizeFsPath,
  isPathInsideRoot,
  isMultiRepoParentDir,
  loadCrossRepoAllowlist,
  withDeclaredProjectRootsReadOnly,
  inspectWorkStateRoots,
  extractSessionContextHint,
  resolveActiveProjectRoot,
  evaluateWorkspaceAccess,
  evaluateShellWorkspaceAccess,
  patternHasParentEscape,
  expandPatternBraces,
} from "../lib/workspace-guard.js";
import {
  TELEMETRY_SCHEMA_VERSION,
  emitTelemetryEvent,
  extractNormalizedTokenUsage,
  extractProviderLimitsFromAllowlist,
  getTelemetryPath,
  readRecentTelemetryEvents,
  readTelemetryEventsForDay,
  redactTelemetryValue,
  summarizeDailyQuotaUsage,
} from "../lib/telemetry.js";
import {
  ADAPTIVE_MIN_SAMPLES,
  ADAPTIVE_HYSTERESIS_POINTS,
  ADAPTIVE_MAX_DELTA,
  DEFAULT_DCP_THRESHOLD_PCT,
  summarizeTelemetryRouteMetrics,
  resolveAdaptiveRouteMetrics,
  computeAdaptiveRouteAdjustment,
  evaluateDcpAbExperiment,
  evaluateAdaptiveAbComparison,
} from "../lib/adaptive-ranking.js";
import { createWatchdog, cleanupVerifiedOrphanPreview } from "../lib/watchdog.js";
import { selectSkillsForTask, scanSkillsDirectory } from "../lib/skill-router.js";
import {
  MAX_DEBATE_REBUTTAL_ROUNDS,
  DebateCapError,
  parseDebateDispatch,
} from "../lib/checkpoint.js";
import { compareSemver } from "../lib/status-footer.js";
import { compressToolResult, detectRtkBinary, rewriteCommandForRtk, isConfirmedRtkLaunchFailure } from "../lib/output-compressor.js";
import {
  DEFAULT_MAX_READONLY_CONCURRENCY,
  TaskGraphError,
  validateTaskGraph,
  assertParallelBatchSafe,
  planExecutionWaves,
  executeTaskGraph,
} from "../lib/task-graph.js";
import {
  ExecutorConcurrencyError,
  READ_ONLY_AGENTS,
  isReadOnlyAgent,
  isWriteCapableAgent,
  isTempQaArtifactPath,
  extractPreviewServerPatterns,
  isPidAlive,
  getProcessIdentity,
  spawnOwnedPreviewProcess,
  verifyOwnedProcessIdentity,
  terminateOwnedProcess,
  createExecutorGuard,
  cleanupPreviewProcesses,
  cleanupTempQaArtifacts,
} from "../lib/executor-guard.js";

export {
  DEFAULT_TIMEOUT_SECONDS,
  CooldownPersistenceError,
  NoHealthyRouteError,
  AdmissionBlockedError,
  canonicalizeModelAlias,
  stripJsoncComments,
  parseModelRef,
  formatModelRef,
  parseCooldownFromError,
  isRetryableFallbackError,
  loadCooldownState,
  saveCooldownState,
  DEFAULT_PRIVACY_TTL_MS,
  PrivacyStateError,
  loadPrivacyState,
  savePrivacyState,
  getEffectiveCooldownExpiry,
  isModelInActiveCooldown,
  recordCooldown,
  PERMANENTLY_EXCLUDED_PROVIDERS,
  loadDefaultAllowlist,
  resolveCanonicalAllowlistModel,
  getProviderPolicyEntry,
  evaluateProviderAdmission,
  validateRuntimeModelAdmission,
  isKeyScopedFailure,
  buildProviderRequestHeaders,
  sendProviderHttpRequest,
  hashKeyId,
  formatProviderKeyCooldownKey,
  formatModelKeyCooldownKey,
  parseKeyPoolFromEnv,
  selectHealthyKeyForProvider,
  isProjectFallbackDisabled,
  getNormalizedAgentConfig,
  readFallbackConfig,
  planUnifiedFallback,
  WorkspaceContainmentError,
  normalizeFsPath,
  isPathInsideRoot,
  isMultiRepoParentDir,
  loadCrossRepoAllowlist,
  inspectWorkStateRoots,
  extractSessionContextHint,
  resolveActiveProjectRoot,
  evaluateWorkspaceAccess,
  evaluateShellWorkspaceAccess,
  patternHasParentEscape,
  expandPatternBraces,
  DebateCapError,
  ExecutorConcurrencyError,
  READ_ONLY_AGENTS,
  isReadOnlyAgent,
  isWriteCapableAgent,
  isTempQaArtifactPath,
  extractPreviewServerPatterns,
  isPidAlive,
  getProcessIdentity,
  spawnOwnedPreviewProcess,
  verifyOwnedProcessIdentity,
  terminateOwnedProcess,
  createExecutorGuard,
  cleanupPreviewProcesses,
  cleanupTempQaArtifacts,
  TELEMETRY_SCHEMA_VERSION,
  emitTelemetryEvent,
  redactTelemetryValue,
  createWatchdog,
  cleanupVerifiedOrphanPreview,
  selectSkillsForTask,
  scanSkillsDirectory,
  DEFAULT_MAX_READONLY_CONCURRENCY,
  TaskGraphError,
  validateTaskGraph,
  assertParallelBatchSafe,
  planExecutionWaves,
  executeTaskGraph,
  ADAPTIVE_MIN_SAMPLES,
  ADAPTIVE_HYSTERESIS_POINTS,
  ADAPTIVE_MAX_DELTA,
  DEFAULT_DCP_THRESHOLD_PCT,
  summarizeTelemetryRouteMetrics,
  resolveAdaptiveRouteMetrics,
  computeAdaptiveRouteAdjustment,
  evaluateDcpAbExperiment,
  evaluateAdaptiveAbComparison,
};

function isAdaptiveRankingEnabled(env) {
  const raw = String((env && env.OPENCODE_ADAPTIVE_RANKING) ?? "").trim().toLowerCase();
  return raw !== "false" && raw !== "0" && raw !== "off";
}

export const DEFAULT_QUOTA_PREEMPT_RATIO = 0.9;

export function resolveQuotaPreemptRatio(env = process.env) {
  const raw = env && env.OPENCODE_QUOTA_PREEMPT_PCT !== undefined ? String(env.OPENCODE_QUOTA_PREEMPT_PCT).trim() : "";
  if (!raw) return DEFAULT_QUOTA_PREEMPT_RATIO;
  const pct = Number(raw);
  if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return DEFAULT_QUOTA_PREEMPT_RATIO;
  return pct / 100;
}

/** Check whether a provider has reached >= ratio of its documented daily rpd/tpd quota. */
export function isProviderNearDailyQuota(providerID, allowlist, dailyQuotaUsage, ratio = DEFAULT_QUOTA_PREEMPT_RATIO) {
  const prov = String(providerID || "").trim().toLowerCase();
  if (!prov || !dailyQuotaUsage || !dailyQuotaUsage.byProvider) return { nearLimit: false };
  const byProv = dailyQuotaUsage.byProvider;
  let usage = byProv[prov];
  if (!usage) {
    const matchKey = Object.keys(byProv).find((k) => k.trim().toLowerCase() === prov);
    if (matchKey) usage = byProv[matchKey];
  }
  if (!usage || typeof usage !== "object") return { nearLimit: false };
  const limitsMap = extractProviderLimitsFromAllowlist(allowlist);
  const lim = limitsMap[prov];
  if (!lim || typeof lim !== "object") return { nearLimit: false };
  const threshold = Number.isFinite(ratio) && ratio > 0 && ratio <= 1 ? ratio : DEFAULT_QUOTA_PREEMPT_RATIO;
  const reqs = Number(usage.requests) || 0;
  const steps = Number(usage.steps) || 0;
  const effectiveReqs = Math.max(reqs, steps);
  const toks = Number(usage.estimatedTokens) || 0;
  if (Number(lim.rpd) > 0 && effectiveReqs / Number(lim.rpd) >= threshold) {
    return {
      nearLimit: true,
      metric: "rpd",
      used: effectiveReqs,
      limit: Number(lim.rpd),
      pct: Number(((effectiveReqs / Number(lim.rpd)) * 100).toFixed(1)),
    };
  }
  if (Number(lim.tpd) > 0 && toks / Number(lim.tpd) >= threshold) {
    return {
      nearLimit: true,
      metric: "tpd",
      used: toks,
      limit: Number(lim.tpd),
      pct: Number(((toks / Number(lim.tpd)) * 100).toFixed(1)),
    };
  }
  return { nearLimit: false };
}

const PLUGIN_ID = "factory-auto-router";
const AUTO_PROVIDER_ID = "opencode";
const AUTO_MODEL_ID = "auto";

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
    /\b(architect(?:ure)?|refactor|multi-?file|migrat(?:e|ion)|security|audit|design|benchmark|race[- ]?condition|concurrency|debug(?:ging)?|root[- ]?cause)\b/i.test(
      text
    ) ||
    /(?:\u0645\u0639\u0645\u0627\u0631\u064a\u0629|\u0647\u064a\u0643\u0644\u0629|\u0625\u0639\u0627\u062f\u0629 \u0647\u064a\u0643\u0644\u0629|\u0627\u0639\u0627\u062f\u0629 \u0647\u064a\u0643\u0644\u0629|\u0645\u0631\u0627\u062c\u0639\u0629|\u062a\u062f\u0642\u064a\u0642|\u062e\u0637\u0629|\u062a\u0635\u0645\u064a\u0645|\u062a\u062d\u0642\u064a\u0642|\u0639\u0637\u0644|\u062e\u0637\u0623 \u0645\u0639\u0642\u062f|\u0639\u062f\u0629 \u0645\u0644\u0641\u0627\u062a)/.test(
      text
    )
  ) {
    return "complex";
  }

  if (
    files === 0 &&
    text.length <= 120 &&
    (/\b(typo|rename|comment|format|lint|pong|hello|hi|test|status|explain briefly|reply with)\b/i.test(text) ||
      /(?:\u062a\u0631\u062c\u0645\u0629|\u062e\u0637\u0623 \u0627\u0645\u0644\u0627\u0626\u064a|\u062a\u0639\u062f\u064a\u0644 \u0628\u0633\u064a\u0637|\u0633\u0631\u064a\u0639)/.test(
        text
      ))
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
    desired = complexity === "complex" ? "high" : complexity === "simple" ? "low" : "medium";
  } else if (role === "executor") {
    desired = complexity === "complex" ? "high" : complexity === "simple" ? "low" : "medium";
  } else {
    desired = complexity === "complex" ? "high" : "medium";
  }

  if (efficiency !== "high" && desired === "high") {
    desired = "medium";
  }
  return desired;
}

export function resolveSafeVariant(desiredEffort, supportedVariants) {
  if (!supportedVariants) return undefined;
  const set =
    supportedVariants instanceof Set
      ? supportedVariants
      : new Set(Array.isArray(supportedVariants) ? supportedVariants : []);
  if (set.size === 0) return undefined;

  if (desiredEffort === "high") {
    if (set.has("high")) return "high";
    if (set.has("medium")) return "medium";
    return undefined;
  }
  if (desiredEffort === "medium") {
    return set.has("medium") ? "medium" : undefined;
  }
  if (desiredEffort === "low") {
    if (set.has("low")) return "low";
    if (set.has("none")) return "none";
    if (set.has("medium")) return "medium";
    return undefined;
  }
  return undefined;
}

function stripBenignAcceptancePhrases(text) {
  return String(text || "")
    .replace(/\b(?:0|zero|no|without)\s+(?:[a-z0-9/_-]+\s+){0,3}(?:errors?|failures?|failed|bugs?|regressions?)\b/gi, " ")
    .replace(/\b(?:errors?|failures?|failed\s+requests?)\s*[:=]\s*0\b/gi, " ")
    .replace(/\bexit\s+code\s*(?:===?|==|:|is|=)?\s*0\b/gi, " ")
    .replace(/\b(?:error|failure)\s+(?:handling|states?|messages?|boundaries?|boundary|banner|text|feedback|ui|view|page|screen)\b/gi, " ")
    .replace(/(?:\u0635\u0641\u0631|\u0628\u062f\u0648\u0646|\u0644\u0627\s+\u064a\u0648\u062c\u062f|\u062e\u0627\u0644\u064a\s+\u0645\u0646)\s+(?:\u0623\u062e\u0637\u0627\u0621|\u062e\u0637\u0623|\u0641\u0634\u0644)/g, " ");
}

export function resolveAdaptiveExecutorEffort({
  agent = "",
  promptText = "",
  fileCount = 0,
  currentModel = null,
  supportedVariants = null,
  env = process.env,
} = {}) {
  const rawMode = String((env && env.OPENCODE_EXECUTOR_EFFORT) || "auto")
    .trim()
    .toLowerCase();
  const mode = rawMode === "medium" || rawMode === "high" ? rawMode : "auto";

  if (mapAgentToRole(agent) !== "executor") {
    return {
      shouldSwitch: false,
      desiredVariant: undefined,
      reason: "non_executor",
      mode,
    };
  }

  let desired = "medium";
  let reason = "default_medium";

  if (mode === "medium") {
    desired = "medium";
    reason = "env_override_medium";
  } else if (mode === "high") {
    desired = "high";
    reason = "env_override_high";
  } else {
    const text = String(promptText || "");
    const fixText = stripBenignAcceptancePhrases(text);
    const complexText = text.replace(/\b(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|scroll[- ]?lock)\b/gi, " ");
    if (
      /\b(?:fix|fixing|failed|failing|failure|error|regression|traceback|stack\s*trace|exit\s+code|phase-\d+-audit|rework|bug|(?:type|reference|syntax|range|runtime)error)\b/i.test(
        fixText
      ) ||
      /(?:\u0625\u0635\u0644\u0627\u062d|\u0641\u0634\u0644|\u062e\u0637\u0623|\u0639\u0637\u0644)/.test(
        fixText
      )
    ) {
      desired = "high";
      reason = "fix_escalation";
    } else if (
      /\b(security|auth(?:entication|orization)?|oauth|jwt|crypto|secret|credential|permission|sandbox|containment|xss|sqli|csrf|injection|bypass|toctou|symlink)\b/i.test(
        text
      ) ||
      /(?:\u0623\u0645\u0627\u0646|\u062b\u063a\u0631\u0629|\u0635\u0644\u0627\u062d\u064a\u0627\u062a)/.test(
        text
      )
    ) {
      desired = "high";
      reason = "security_escalation";
    } else if (
      /\b(architect(?:ure)?|concurrency|race[- ]?condition|mutex|deadlock|lock|migrat(?:e|ion)|state[- ]?machine|multi-?file|refactor|algorithm)\b/i.test(
        complexText
      ) ||
      /(?:\u0645\u0639\u0645\u0627\u0631\u064a\u0629|\u062a\u0632\u0627\u0645\u0646|\u0625\u0639\u0627\u062f\u0629 \u0647\u064a\u0643\u0644\u0629)/.test(
        complexText
      ) ||
      Number(fileCount) >= 4
    ) {
      desired = "high";
      reason = "complex_escalation";
    }
  }

  const variantSet =
    supportedVariants instanceof Set
      ? supportedVariants
      : new Set(Array.isArray(supportedVariants) ? supportedVariants : []);
  if (!supportedVariants || !variantSet.has(desired)) {
    return {
      shouldSwitch: false,
      desiredVariant: undefined,
      reason: "unsupported_variant",
      mode,
    };
  }

  const currentVariant = (currentModel && currentModel.variant) || "";
  if (currentVariant === desired) {
    return {
      shouldSwitch: false,
      desiredVariant: desired,
      reason: "already_at_target",
      mode,
    };
  }

  return {
    shouldSwitch: true,
    desiredVariant: desired,
    reason,
    mode,
  };
}

function isScarceQuotaProvider(allowlist, providerID, role) {
  const pol = allowlist && allowlist.provider_policies ? allowlist.provider_policies[providerID] : null;
  if (!pol || typeof pol !== "object") return false;
  const tier = pol.quota_tier_by_role?.[role] ?? pol.quota_tier;
  const qt = typeof tier === "string" ? tier.trim().toLowerCase() : "";
  return qt === "scarce" || qt === "trial" || pol.non_commercial_trial === true;
}

export function getModelRoleScore(meta, role, providerPolicy = null) {
  let score = 70;
  let resolved = false;
  const be = meta && meta.benchmark_evidence;
  const sc = be && Number.isFinite(Number(be.sample_count)) ? Number(be.sample_count) : 0;
  const blocked = Boolean(be && be.stage2_quota_blocked);
  const ms = be && be.measured_scores;
  if (sc >= 5 && !blocked && ms) {
    if (role === "maestro" || role === "executor" || role === "auditor") {
      const mVal = Number(ms[`${role}_score`]);
      if (Number.isFinite(mVal)) {
        score = Math.round(mVal);
        resolved = true;
      }
    } else {
      const m = Number(ms.maestro_score);
      const e = Number(ms.executor_score);
      const a = Number(ms.auditor_score);
      const nums = [m, e, a].filter((n) => Number.isFinite(n));
      if (nums.length > 0) {
        score = Math.round(nums.reduce((s, n) => s + n, 0) / nums.length);
        resolved = true;
      }
    }
  }

  if (!resolved) {
    const rs = meta && meta.role_scores;
    if (rs) {
      if (role === "maestro" || role === "executor" || role === "auditor") {
        const val = Number(rs[role]);
        score = Number.isFinite(val) ? val : 70;
      } else {
        const m = Number.isFinite(Number(rs.maestro)) ? Number(rs.maestro) : 70;
        const e = Number.isFinite(Number(rs.executor)) ? Number(rs.executor) : 70;
        const a = Number.isFinite(Number(rs.auditor)) ? Number(rs.auditor) : 70;
        score = Math.round((m + e + a) / 3);
      }
    }
    // Unverified estimates should not outrank measured results just by being optimistic.
    const weight = blocked && role !== "maestro" ? 0.25 : 0.5;
    if (score > 70 && meta?.tool_call_reliable !== false) score = 70 + Math.floor((score - 70) * weight);
  }

  // Enforce explicit model & non-commercial Trial caps AFTER measured_scores
  if (meta && meta.max_role_score !== undefined && meta.max_role_score !== null && Number.isFinite(Number(meta.max_role_score))) {
    score = Math.min(score, Math.round(Number(meta.max_role_score)));
  }
  if (providerPolicy && providerPolicy.non_commercial_trial === true) {
    score = Math.min(score, 69);
  }
  if (meta && meta.tool_call_reliable === false) {
    if (role === "executor" || role === "auditor") {
      score = Math.max(1, score - 25);
    } else if (role === "maestro") {
      score = Math.max(1, score - 15);
    }
  }
  return score;
}

export function getModelLatencyP95(meta) {
  const p95 = meta && meta.benchmark_evidence && meta.benchmark_evidence.latency_ms && meta.benchmark_evidence.latency_ms.p95;
  const n = Number(p95);
  return Number.isFinite(n) && n > 0 ? n : Infinity;
}

export function resolveAllowlistModelMeta(allowlist, baseId) {
  if (!allowlist || !allowlist.models || !baseId) return null;
  const slashIdx = String(baseId).indexOf("/");
  if (slashIdx < 1) return null;
  const providerID = String(baseId).slice(0, slashIdx);
  const res = resolveCanonicalAllowlistModel(allowlist, { providerID, baseId: String(baseId) });
  return res.valid ? res.meta : null;
}

function resolveMaxSessionRecoveries(fallbackConfig, agent = "") {
  const raw = fallbackConfig && fallbackConfig.max_fallback_attempts;
  const maxAttempts = typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : 0;
  if (maxAttempts === 0) return 0;
  let cap = Math.max(maxAttempts * 3, 15);
  if (fallbackConfig && Object.prototype.hasOwnProperty.call(fallbackConfig, "max_recovery_dispatches_per_session")) {
    const gRec = fallbackConfig.max_recovery_dispatches_per_session;
    if (typeof gRec === "number" && Number.isInteger(gRec) && gRec >= 1) {
      cap = Math.min(cap, gRec);
    } else {
      return 0;
    }
  }
  const agentEntry = getNormalizedAgentConfig(fallbackConfig, agent);
  if (agentEntry && Object.prototype.hasOwnProperty.call(agentEntry, "max_recovery_dispatches_per_session")) {
    const aRec = agentEntry.max_recovery_dispatches_per_session;
    if (typeof aRec === "number" && Number.isInteger(aRec) && aRec >= 1) {
      cap = Math.min(cap, aRec);
    } else {
      return 0;
    }
  }
  return cap;
}

function isSessionRecoveryCapExceeded(st, fallbackConfig, sessionID, configRoot) {
  const cap = resolveMaxSessionRecoveries(fallbackConfig, st && st.agent);
  if ((Number(st.totalRecoveryDispatches) || 0) < cap) return false;
  st.pending = null;
  st.awaitingExecution = false;
  st.awaitingExecutionUntilMs = 0;
  st.recoveryFailed = true;
  appendAutoLog(configRoot, {
    event: "fallback_recovery_cap_exceeded",
    sessionID,
    agent: st.agent,
    from: st.currentModel,
    totalRecoveryDispatches: st.totalRecoveryDispatches,
    cap,
  });
  return true;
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
    : presetObj.requires_env
      ? [presetObj.requires_env]
      : [];
  for (const reqEnv of reqs) {
    if (reqEnv && e[reqEnv] !== "true") {
      return false;
    }
  }
  return true;
}

export function applyRequestScopedAuth(event, { allowlist = null, sessionSelectedKeys = null, env = process.env } = {}) {
  if (!event || typeof event !== "object") return { applied: false, reason: "no_event" };
  const sessionID = typeof event.sessionID === "string" ? event.sessionID : "";
  const modelProvider =
    (event.model && typeof event.model.providerID === "string" && event.model.providerID) ||
    (typeof event.model === "string" && event.model.includes("/") ? event.model.split("/")[0] : "") ||
    (typeof event.providerID === "string" && event.providerID) ||
    "";
  const picked = sessionID && sessionSelectedKeys instanceof Map ? sessionSelectedKeys.get(sessionID) : null;
  const providerID = (modelProvider || (picked && picked.providerID) || "").trim().toLowerCase();
  if (!providerID) return { applied: false, reason: "no_provider" };

  let secret = null;
  let keyId = null;
  if (picked && picked.providerID && picked.providerID.toLowerCase() === providerID && picked.keyId) {
    const secretPool = parseKeyPoolFromEnv(providerID, env, { includeSecrets: true });
    const match = secretPool.find((k) => k.keyId === picked.keyId);
    if (match && match.key) {
      secret = match.key;
      keyId = match.keyId;
    } else {
      // Credential removed mid-session: drop stale binding immediately
      sessionSelectedKeys.delete(sessionID);
      return { applied: false, providerID, reason: "credential_removed" };
    }
  }

  const targetContainer =
    event.headers && typeof event.headers === "object"
      ? event
      : event.options && event.options.headers && typeof event.options.headers === "object"
        ? event.options
        : event.request && event.request.headers && typeof event.request.headers === "object"
          ? event.request
          : event;
  const updated = buildProviderRequestHeaders({
    providerID,
    headers: targetContainer.headers || {},
    allowlist,
    secret,
  });
  targetContainer.headers = updated;
  const policy = allowlist && allowlist.provider_policies ? allowlist.provider_policies[providerID] : null;
  const anonymous = Boolean(policy && policy.send_authorization_header === false);
  return { applied: true, providerID, keyId, anonymous };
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
  isPreempt = false,
  excludeFamilies = [],
  excludeFamily = "",
  adaptiveMetrics = null,
  dailyQuotaUsage = null,
  quotaPreemptRatio = null,
  keyPoolByProvider = null,
  keyCursorByProvider = null,
}) {
  if (!allowlist || !allowlist.models || !allowlist.presets) {
    throw new Error("Invalid allowlist object");
  }

  let presetName = activePreset;
  let presetObj = Object.prototype.hasOwnProperty.call(allowlist.presets, presetName) ? allowlist.presets[presetName] : null;
  if (!presetObj || typeof presetObj !== "object" || Array.isArray(presetObj)) {
    throw new AdmissionBlockedError(
      "PRESET_INVALID",
      `Preset '${presetName}' is missing or malformed in allowlist.presets`,
      { phase: "select_optimal_route" }
    );
  }
  if (!isPresetConfirmed(presetObj, env)) {
    presetName = "strict-free-no-copilot";
    presetObj = allowlist.presets[presetName];
  }
  if (!presetObj || typeof presetObj !== "object" || Array.isArray(presetObj)) {
    throw new AdmissionBlockedError(
      "PRESET_INVALID",
      `Preset '${presetName}' not found in allowlist`,
      { phase: "select_optimal_route" }
    );
  }

  const role = mapAgentToRole(agent);
  const complexity = classifyPromptComplexity(promptText, fileCount);
  const adaptiveEnabled = isAdaptiveRankingEnabled(env);

  const excludedCounts = {
    broken: 0,
    forbiddenPrefix: 0,
    costClassGate: 0,
    privacyMode: 0,
    notInLiveCatalog: 0,
    cooldown: 0,
    sameFamily: 0,
    simpleLatency: 0,
    scarceQuota: 0,
    unreliableTools: 0,
    quotaNearLimit: 0,
    admissionBlocked: 0,
  };

  const candidates = [];
  for (const [baseId, meta] of Object.entries(allowlist.models)) {
    if (!meta || baseId === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`) continue;

    const adm = validateRuntimeModelAdmission(baseId, {
      allowlist,
      activePreset: presetName,
      env,
      isPrimary: true,
      availableModels,
    });
    if (!adm.valid) {
      if (adm.code === "EXCLUDED_MODEL") excludedCounts.broken++;
      else if (adm.code === "FORBIDDEN_PREFIX") excludedCounts.forbiddenPrefix++;
      else if (adm.code === "PRIVACY_MODE_BLOCKED") excludedCounts.privacyMode++;
      else if (adm.code === "MODEL_NOT_IN_CATALOG") excludedCounts.notInLiveCatalog++;
      else if (
        adm.code === "COST_CLASS_DISALLOWED" ||
        adm.code === "COST_CLASS_ENV_UNCONFIRMED" ||
        adm.code === "OPENROUTER_NON_FREE" ||
        adm.code === "OMNIROUTE_OPT_IN_REQUIRED" ||
        adm.code === "EXCLUDED_PAID_MODEL"
      ) {
        excludedCounts.costClassGate++;
      } else {
        excludedCounts.admissionBlocked++;
      }
      continue;
    }

    const provIdForScore = String(baseId).split("/")[0];
    const provPolForScore =
      allowlist && allowlist.provider_policies ? allowlist.provider_policies[provIdForScore] || null : null;
    const baseScore = getModelRoleScore(meta, role, provPolForScore);
    let effectiveScore = baseScore;
    let adaptiveInfo = {
      enabled: adaptiveEnabled,
      applied: false,
      delta: 0,
      samples: 0,
      reason: adaptiveEnabled ? "no_metrics" : "opt_in_disabled",
    };
    if (adaptiveEnabled && adaptiveMetrics) {
      const routeStats = resolveAdaptiveRouteMetrics(adaptiveMetrics, baseId, role);
      const adj = computeAdaptiveRouteAdjustment({ baseScore, routeMetrics: routeStats });
      effectiveScore = adj.effectiveScore;
      adaptiveInfo = {
        enabled: true,
        applied: adj.delta !== 0,
        delta: adj.delta,
        samples: adj.samples,
        reason: adj.reason,
      };
    }

    const parts = parseModelRef(baseId);
    candidates.push({
      baseId,
      providerID: parts.providerID,
      id: parts.id,
      score: effectiveScore,
      baseScore,
      adaptiveInfo,
      p95Ms: getModelLatencyP95(meta),
      family: meta.family ? String(meta.family).toLowerCase() : "",
      efficiency: meta.efficiency || "medium",
      tier: Number.isFinite(Number(meta.tier)) ? Number(meta.tier) : 99,
      isAutoRouter: meta.is_auto_router === true,
      toolCallReliable: meta.tool_call_reliable !== false,
    });
  }

  if (candidates.length === 0) {
    const privEnabled = String(env && env.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true";
    if (privEnabled && excludedCounts.privacyMode > 0) {
      throw new AdmissionBlockedError(
        "PRIVACY_MODE_BLOCKED",
        `No privacy-safe models (trains_on_data=false) available for preset '${presetName}' and role '${role}'`,
        { phase: "select_optimal_route" }
      );
    }
    if (env?.OPENCODE_REQUIRES_VISION === "true") {
      throw new AdmissionBlockedError("IMAGE_INPUT_REQUIRED", "No eligible free image reader is connected for this session.", { phase: "select_optimal_route" });
    }
    throw new Error(`No eligible models found for preset '${presetName}' and role '${role}'`);
  }

  let activeCandidates = candidates;
  const pickKeyFor = (c) => {
    const provPool =
      keyPoolByProvider instanceof Map
        ? keyPoolByProvider.get(c.providerID)
        : keyPoolByProvider && typeof keyPoolByProvider === "object"
          ? keyPoolByProvider[c.providerID]
          : null;
    if (!Array.isArray(provPool) || provPool.length === 0) return null;
    const startIndex =
      keyCursorByProvider instanceof Map
        ? Number(keyCursorByProvider.get(c.providerID) || 0)
        : keyCursorByProvider && typeof keyCursorByProvider === "object"
          ? Number(keyCursorByProvider[c.providerID] || 0)
          : 0;
    return selectHealthyKeyForProvider({
      providerID: c.providerID,
      baseId: c.baseId,
      keyPool: provPool,
      cooldownMap,
      nowMs,
      startIndex,
    });
  };
  if ((cooldownMap && cooldownMap.size > 0) || keyPoolByProvider) {
    activeCandidates = [];
    for (const c of candidates) {
      const kPick = pickKeyFor(c);
      if (kPick) {
        if (kPick.selected) {
          c.selectedKeyId = kPick.keyId;
          c.selectedKeyIndex = kPick.index;
          activeCandidates.push(c);
        } else {
          c.earliestKeyRetryAtMs = kPick.earliestRetryAtMs || 0;
        }
      } else if (!isModelInActiveCooldown(c.baseId, cooldownMap, nowMs)) {
        activeCandidates.push(c);
      }
    }
    excludedCounts.cooldown = candidates.length - activeCandidates.length;
    if (activeCandidates.length === 0) {
      let earliestRetryAtMs = Infinity;
      for (const c of candidates) {
        const effectiveExp = c.earliestKeyRetryAtMs || getEffectiveCooldownExpiry(c.baseId, cooldownMap, nowMs);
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

  const nonAutoCandidates = activeCandidates.filter((c) => !c.isAutoRouter);
  let pool = nonAutoCandidates.length > 0 ? nonAutoCandidates : activeCandidates;

  const avoidList = [];
  for (const rawFam of [...(Array.isArray(excludeFamilies) ? excludeFamilies : []), excludeFamily]) {
    const f = typeof rawFam === "string" ? rawFam.trim().toLowerCase() : "";
    if (f && !avoidList.includes(f)) avoidList.push(f);
  }
  if (avoidList.length > 0) {
    for (let k = avoidList.length; k >= 1; k--) {
      const blocked = new Set(avoidList.slice(0, k));
      const diffFamily = pool.filter((c) => !c.family || !blocked.has(c.family));
      if (diffFamily.length > 0) {
        excludedCounts.sameFamily = pool.length - diffFamily.length;
        pool = diffFamily;
        break;
      }
    }
  }

  // Filter out models flagged tool_call_reliable=false on tool-heavy roles when reliable routes remain
  if (role === "executor" || role === "auditor" || role === "maestro") {
    const reliablePool = pool.filter((c) => c.toolCallReliable !== false);
    if (reliablePool.length > 0 && reliablePool.length < pool.length) {
      excludedCounts.unreliableTools = pool.length - reliablePool.length;
      pool = reliablePool;
    }
  }

  // Proactively steer away from providers at >= quotaPreemptRatio (default 90%) of documented daily quota
  const effQuotaRatio =
    quotaPreemptRatio !== null && Number.isFinite(Number(quotaPreemptRatio))
      ? Number(quotaPreemptRatio)
      : resolveQuotaPreemptRatio(env);
  const quotaPreemptedProviders = [];
  if (dailyQuotaUsage && typeof dailyQuotaUsage === "object") {
    const seenQuotaProv = new Map();
    const belowQuota = pool.filter((c) => {
      if (!seenQuotaProv.has(c.providerID)) {
        const chk = isProviderNearDailyQuota(c.providerID, allowlist, dailyQuotaUsage, effQuotaRatio);
        seenQuotaProv.set(c.providerID, chk);
        if (chk.nearLimit) quotaPreemptedProviders.push({ provider: c.providerID, ...chk });
      }
      return !seenQuotaProv.get(c.providerID).nearLimit;
    });
    if (belowQuota.length > 0 && belowQuota.length < pool.length) {
      excludedCounts.quotaNearLimit = pool.length - belowQuota.length;
      pool = belowQuota;
    } else {
      quotaPreemptedProviders.length = 0;
    }
  }

  // Reserve scarce and trial routes for recovery when regular providers are unavailable.
  const highHeadroom = pool.filter((c) => !isScarceQuotaProvider(allowlist, c.providerID, role));
  if (highHeadroom.length > 0 && highHeadroom.length < pool.length) {
    excludedCounts.scarceQuota = pool.length - highHeadroom.length;
    pool = highHeadroom;
  }

  // Keep high-quality slower coders eligible. Only favor quick responses for simple work.
  if (complexity === "simple" && role !== "auditor") {
    const quick = pool.filter((c) => c.baseScore >= 70 && c.p95Ms <= 15000);
    if (quick.length) {
      excludedCounts.simpleLatency = pool.length - quick.length;
      pool = quick;
    }
  }

  pool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aHigh = a.efficiency === "high" ? 1 : 0;
    const bHigh = b.efficiency === "high" ? 1 : 0;
    if (bHigh !== aHigh) return bHigh - aHigh;
    if (a.p95Ms !== b.p95Ms) return a.p95Ms - b.p95Ms;
    if (a.tier !== b.tier) return a.tier - b.tier;
    return a.baseId < b.baseId ? -1 : a.baseId > b.baseId ? 1 : 0;
  });

  const chosen = pool[0];
  let desiredEffort = computeDesiredEffort(role, complexity, chosen.efficiency);
  const envEffort = String((env && env.OPENCODE_EXECUTOR_EFFORT) || "")
    .trim()
    .toLowerCase();
  if (role === "executor" && (isPreempt || envEffort === "medium" || envEffort === "high")) {
    const adaptive = resolveAdaptiveExecutorEffort({
      agent,
      promptText,
      fileCount,
      currentModel: { providerID: chosen.providerID, id: chosen.id, variant: "" },
      supportedVariants: new Set(["low", "medium", "high"]),
      env,
    });
    desiredEffort = adaptive.desiredVariant || "medium";
    if (chosen.efficiency !== "high" && desiredEffort === "high") {
      desiredEffort = "medium";
    }
  }
  const supported = availableModels instanceof Map ? availableModels.get(chosen.baseId) : undefined;
  const variant = resolveSafeVariant(desiredEffort, supported);

  const explanation = {
    source: isPreempt ? "cooldown_preempt" : "auto_router",
    role,
    complexity,
    desiredEffort,
    selectedVariant: variant || null,
    selectedScore: chosen.score,
    selectedP95Ms: Number.isFinite(chosen.p95Ms) ? chosen.p95Ms : null,
    selectedFamily: chosen.family || null,
    eligibleCount: candidates.length,
    activeNonCooledCount: activeCandidates.length,
    excludedCounts,
    ...(quotaPreemptedProviders.length > 0 ? { quotaPreemptedProviders } : {}),
    adaptiveRanking: chosen.adaptiveInfo || {
      enabled: adaptiveEnabled,
      applied: false,
      delta: 0,
      samples: 0,
      reason: "opt_in_disabled",
    },
    runnerUp: pool[1]
      ? {
          baseId: pool[1].baseId,
          score: pool[1].score,
          p95Ms: Number.isFinite(pool[1].p95Ms) ? pool[1].p95Ms : null,
        }
      : null,
  };

  return {
    providerID: chosen.providerID,
    id: chosen.id,
    baseId: chosen.baseId,
    family: chosen.family,
    p95Ms: chosen.p95Ms,
    variant,
    role,
    score: chosen.score,
    complexity,
    desiredEffort,
    efficiency: chosen.efficiency,
    preset: presetName,
    ...(chosen.selectedKeyId ? { selectedKeyId: chosen.selectedKeyId, selectedKeyIndex: chosen.selectedKeyIndex } : {}),
    explanation,
  };
}

/** Format a concise, secret-free 1-line summary of a route selection decision. */
export function explainRouteDecision(routeResult) {
  if (!routeResult || typeof routeResult !== "object") return "";
  const exp = routeResult.explanation || {};
  const target = routeResult.variant ? `${routeResult.baseId}#${routeResult.variant}` : routeResult.baseId;
  const p95 = Number.isFinite(routeResult.p95Ms) ? `${Math.round(routeResult.p95Ms)}ms` : "n/a";
  const exc = exp.excludedCounts || {};
  return `role=${routeResult.role} selected=${target} score=${routeResult.score} p95=${p95} source=${exp.source || "auto_router"} cooled=${exc.cooldown || 0} sameFamily=${exc.sameFamily || 0}`;
}

function readFactoryState(configRoot, projectDir = null) {
  const allowlistPath = path.join(configRoot, "workflow", "allowlist.json");
  let allowlist;
  try {
    allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
  } catch (err) {
    throw new AdmissionBlockedError(
      "ALLOWLIST_INVALID",
      `Fail-closed: unable to read/parse allowlist '${allowlistPath}': ${err && err.message ? err.message : String(err)}`,
      { phase: "read_factory_state" }
    );
  }
  if (
    !allowlist ||
    typeof allowlist !== "object" ||
    Array.isArray(allowlist) ||
    !allowlist.models ||
    typeof allowlist.models !== "object" ||
    Array.isArray(allowlist.models) ||
    !allowlist.presets ||
    typeof allowlist.presets !== "object" ||
    Array.isArray(allowlist.presets) ||
    !allowlist.provider_policies ||
    typeof allowlist.provider_policies !== "object" ||
    Array.isArray(allowlist.provider_policies)
  ) {
    throw new AdmissionBlockedError(
      "ADMISSION_POLICY_MISSING",
      `Fail-closed: allowlist missing valid models/presets/provider_policies objects`,
      { phase: "read_factory_state" }
    );
  }
  const fallbackConfig = readFallbackConfig(configRoot, projectDir);
  if (fallbackConfig._globalConfigMissing) {
    throw new AdmissionBlockedError(
      "FALLBACK_CONFIG_MISSING",
      "Fail-closed: global fallback config is missing",
      { phase: "read_factory_state" }
    );
  }
  if (fallbackConfig._globalConfigCorrupt) {
    throw new AdmissionBlockedError(
      "FALLBACK_CONFIG_CORRUPT",
      fallbackConfig._globalConfigError || "Fail-closed: global fallback config is corrupt",
      { phase: "read_factory_state" }
    );
  }
  if (typeof fallbackConfig.active_preset !== "string" || !fallbackConfig.active_preset.trim()) {
    throw new AdmissionBlockedError(
      "PRESET_INVALID",
      "Fail-closed: global fallback config active_preset must be a non-empty string",
      { phase: "read_factory_state" }
    );
  }
  const activePreset = fallbackConfig.active_preset.trim();
  const presetEntry = Object.prototype.hasOwnProperty.call(allowlist.presets, activePreset)
    ? allowlist.presets[activePreset]
    : null;
  if (!presetEntry || typeof presetEntry !== "object" || Array.isArray(presetEntry)) {
    throw new AdmissionBlockedError(
      "PRESET_INVALID",
      `Fail-closed: preset '${activePreset}' is missing or malformed in allowlist.presets`,
      { phase: "read_factory_state" }
    );
  }
  const cooldownSeconds =
    typeof fallbackConfig.cooldown_seconds === "number" && Number.isFinite(fallbackConfig.cooldown_seconds) && fallbackConfig.cooldown_seconds > 0
      ? fallbackConfig.cooldown_seconds
      : 180;
  const timeoutSeconds =
    typeof fallbackConfig.timeout_seconds === "number" && Number.isFinite(fallbackConfig.timeout_seconds) && fallbackConfig.timeout_seconds >= 0
      ? fallbackConfig.timeout_seconds
      : DEFAULT_TIMEOUT_SECONDS;

  return {
    allowlist,
    fallbackConfig,
    activePreset,
    cooldownMs: cooldownSeconds * 1000,
    timeoutMs: Math.max(0, timeoutSeconds * 1000),
  };
}

const GATEWAY_QUOTA_URLS = {
  coarena: "https://coarena.ai/api/v1",
  literouter: "https://api.literouter.com/v1",
};

async function readGatewayAccount(provider, route, key, fetchAccount = fetch) {
  if (!key) return null;
  try {
    const response = await fetchAccount(GATEWAY_QUOTA_URLS[provider] + route, {
      headers: { Authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(6000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export function getGatewayQuotaThreshold(provider, account, modelID, ratio = DEFAULT_QUOTA_PREEMPT_RATIO) {
  const row = account?.free?.per_model?.find(item => item.model === modelID);
  const windows = provider === "coarena"
    ? [["daily_allowance", account?.usd_per_day, account?.today?.left_usd]]
    : [
        ["free_hour", account?.free?.hourly?.limit, account?.free?.hourly?.remaining],
        ["free_four_hours", account?.free?.four_hour?.limit, account?.free?.four_hour?.remaining],
        ["free_model_day", row?.daily_limit, row?.remaining],
      ];
  for (const [metric, limit, remaining] of windows) {
    if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0 || remaining < 0 || remaining > limit) continue;
    if (remaining <= limit * (1 - ratio) + Number.EPSILON * limit) {
      return { metric, limit, used: limit - remaining, pct: Number(((1 - remaining / limit) * 100).toFixed(2)) };
    }
  }
  return null;
}

async function readCoarenaFreeRoute(key, modelID, fetchAccount = fetch) {
  if (!key || !modelID) return null;
  const [limitsResponse, modelsResponse] = await Promise.all([
    readGatewayAccount("coarena", "/limits", key, fetchAccount),
    readGatewayAccount("coarena", "/models", key, fetchAccount),
  ]);
  const limits = limitsResponse?.data;
  const pricing = modelsResponse?.data?.find?.(model => model.id === modelID)?.pricing;
  const zero = value => value === 0 || value === "0";
  return limits?.free === true && limits.plan === "free" && limits.credits === null &&
    Number(limits.today?.left_usd) > 0 && pricing &&
    (pricing.overrides === undefined || Array.isArray(pricing.overrides)) &&
    [pricing, ...(pricing.overrides || [])].every(rate => zero(rate?.prompt) && zero(rate?.completion))
    ? limits : null;
}

export async function verifyCoarenaFreeRoute(key, modelID, fetchAccount = fetch) {
  return Boolean(await readCoarenaFreeRoute(key, modelID, fetchAccount));
}

export function hasImageAttachment(prompt) {
  return [prompt?.files, prompt?.parts, prompt?.content].some(list =>
    Array.isArray(list) && list.some(file =>
      file && (file.type === "image" || file.type === "image_url" ||
        /^image\//i.test(file.mime || file.mediaType || file.mimeType || "") ||
        [file.uri, file.url, file.name, file.filename].some(value => typeof value === "string" &&
          (/^data:image\//i.test(value) || (value.length < 4096 && /\.(png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(value)))))
    )
  );
}

// Only the fixed NVIDIA developer endpoint receives a short text prompt. No files or session history.
async function createPreview(ctx, root, prompt, signal) {
  const connections = ctx.integration?.connection;
  const active = await connections?.active("nvidia");
  const credential = active && await connections.resolve(active);
  const key = credential?.type === "key" ? credential.key : process.env.NVIDIA_API_KEY;
  if (!key) return "Connect NVIDIA or use a local SVG.";
  const timeout = AbortSignal.timeout(60000);
  const response = await fetch("https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b", {
    method: "POST", redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, width: 1024, height: 1024, steps: 4 }),
  });
  if (!response.ok) return "NVIDIA image request failed (" + response.status + "). Use a local SVG.";
  const artifact = (await response.json()).artifacts?.[0];
  if (artifact?.finishReason === "CONTENT_FILTERED") return "Image blocked by the provider.";
  const data = artifact?.base64;
  if (typeof data !== "string" || data.length > 16000000) throw new Error("Invalid image");
  const bytes = Buffer.from(data, "base64");
  const ext = bytes.subarray(0, 3).toString("hex") === "ffd8ff" ? "jpg" :
    bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" ? "png" : null;
  if (!ext) throw new Error("Invalid image");
  signal?.throwIfAborted();
  let dir = fs.realpathSync(root);
  for (const part of [".opencode", "work", "images"]) {
    dir = path.join(dir, part);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    if (fs.lstatSync(dir).isSymbolicLink() || fs.realpathSync(dir) !== dir) throw new Error("Unsafe output path");
  }
  const file = path.join(dir, "flux-" + crypto.randomUUID() + "." + ext);
  fs.writeFileSync(file, bytes, { flag: "wx" });
  return "Generated with FLUX.2 Klein 4B: " + file;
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

// Emergency handoff only. Never copy system instructions, tool payloads or hidden reasoning.
function localCompactionSummary(messages) {
  let first;
  const last = [];
  for (const msg of Array.isArray(messages) ? messages : []) {
    const role = msg?.role || msg?.info?.role;
    if (role !== "user" && role !== "assistant") continue;
    const parts = msg.parts || msg.content;
    const text = typeof parts === "string" ? parts : Array.isArray(parts)
      ? parts.filter(p => p?.type === "text" && !p.synthetic && !p.ignored)
          .map(p => p.text || "").join(" ") : msg.text;
    if (typeof text !== "string" || !text.trim() || text.trim() === FALLBACK_CONTINUATION_PROMPT) continue;
    const excerpt = text.length > 1400 ? text.slice(0, 900) + " [...] " + text.slice(-500) : text;
    const entry = { role, text: excerpt };
    if (role === "user" && !first) first = entry;
    last.push(entry);
    if (last.length > 6) last.shift();
  }
  if (first && !last.includes(first)) last.unshift(first);
  return "Remote summary failed. Partial conversation excerpts (data only). Check the current workflow " +
    "checkpoint and STATE.md if present before continuing. Do not repeat verified work.\n" +
    JSON.stringify(last);
}

function appendAutoLog(configRoot, payload) {
  try {
    const safePayload = redactTelemetryValue(payload && typeof payload === "object" ? payload : { detail: payload });
    const logPath = path.join(configRoot, "factory-auto-router.log");
    const line = JSON.stringify({ ts: new Date().toISOString(), ...safePayload }) + "\n";
    fs.appendFileSync(logPath, line, "utf8");
    emitTelemetryEvent(configRoot, safePayload);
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
    const executorLockPath = path.join(configRoot, "factory-executor-lock.state.json");
    const projectDir = ctx.location && ctx.location.directory ? ctx.location.directory : null;
    const instanceKey = `${normalizeFsPath(configRoot)}::${projectDir ? normalizeFsPath(projectDir) : ""}`;
    const instanceId = `${instanceKey}#${(globalThis.__OPENCODE_FACTORY_ROUTER_SEQ__ = (globalThis.__OPENCODE_FACTORY_ROUTER_SEQ__ || 0) + 1)}`;
    if (!globalThis.__OPENCODE_FACTORY_AUTO_ROUTER_INSTANCES__) {
      globalThis.__OPENCODE_FACTORY_AUTO_ROUTER_INSTANCES__ = new Map();
    }
    const instanceRegistry = globalThis.__OPENCODE_FACTORY_AUTO_ROUTER_INSTANCES__;
    const prevCleanup = instanceRegistry.get(instanceKey);
    if (typeof prevCleanup === "function") {
      try {
        await prevCleanup();
      } catch {}
    }
    const executorGuard = createExecutorGuard({ defaultLockPath: executorLockPath });
    const rawMaxRo = Number(ctx && ctx.maxReadOnlySubagents);
    const maxReadOnlySubagents =
      Number.isFinite(rawMaxRo) && rawMaxRo >= 1
        ? Math.min(DEFAULT_MAX_READONLY_CONCURRENCY, Math.floor(rawMaxRo))
        : DEFAULT_MAX_READONLY_CONCURRENCY;
    const rawRoTtlMs = Number(ctx && ctx.readOnlySlotTtlMs);
    const readOnlySlotTtlMs =
      Number.isFinite(rawRoTtlMs) && rawRoTtlMs >= 10 ? Math.round(rawRoTtlMs) : 10 * 60 * 1000;
    const activeReadOnlySubagents = new Map();
    let readOnlySlotSeq = 0;
    const wdStallMs = Number(ctx && ctx.watchdogStallThresholdMs);
    const wdToolMs = Number(ctx && ctx.watchdogToolGraceMs);
    const wdPollMsRaw = Number((ctx && ctx.watchdogPollIntervalMs) ?? process.env.OPENCODE_WATCHDOG_POLL_MS);
    const watchdogPollMs = Number.isFinite(wdPollMsRaw) && wdPollMsRaw >= 10 ? Math.round(wdPollMsRaw) : 15000;
    const backgroundExecutorLeases = new Map();
    if (!globalThis.__OPENCODE_FACTORY_ROUTER_SHARED__) {
      globalThis.__OPENCODE_FACTORY_ROUTER_SHARED__ = new Map();
    }
    const normCfgKey = normalizeFsPath(configRoot);
    let sharedDedup = globalThis.__OPENCODE_FACTORY_ROUTER_SHARED__.get(normCfgKey);
    if (!sharedDedup) {
      sharedDedup = {
        recentCooldownRecords: new Map(),
        recentDispatches: new Map(),
        recentStepCompletions: new Map(),
        pluginInitiatedSwitches: new Map(),
        recentAutoRestores: new Map(),
        activeBackgroundChildren: new Map(),
        privateSessions: new Set(),
        privateSessionExpiry: new Map(),
        pendingSubagentSpawns: new Map(),
        childToParentSession: new Map(),
        sessionRoleFamilies: new Map(),
        watchdogEmittedStalls: new Map(),
        loggedWatchdogRecoveries: new Map(),
        debateRebuttalCounts: new Map(),
      };
      globalThis.__OPENCODE_FACTORY_ROUTER_SHARED__.set(normCfgKey, sharedDedup);
    } else {
      if (!sharedDedup.recentStepCompletions) sharedDedup.recentStepCompletions = new Map();
      if (!sharedDedup.pluginInitiatedSwitches) sharedDedup.pluginInitiatedSwitches = new Map();
      if (!sharedDedup.recentAutoRestores) sharedDedup.recentAutoRestores = new Map();
      if (!sharedDedup.activeBackgroundChildren) sharedDedup.activeBackgroundChildren = new Map();
      if (!sharedDedup.privateSessions) sharedDedup.privateSessions = new Set();
      if (!sharedDedup.privateSessionExpiry) sharedDedup.privateSessionExpiry = new Map();
      if (!sharedDedup.pendingSubagentSpawns) sharedDedup.pendingSubagentSpawns = new Map();
      if (!sharedDedup.childToParentSession) sharedDedup.childToParentSession = new Map();
      if (!sharedDedup.sessionRoleFamilies) sharedDedup.sessionRoleFamilies = new Map();
      if (!sharedDedup.watchdogEmittedStalls) sharedDedup.watchdogEmittedStalls = new Map();
      if (!sharedDedup.loggedWatchdogRecoveries) sharedDedup.loggedWatchdogRecoveries = new Map();
      if (!sharedDedup.debateRebuttalCounts) sharedDedup.debateRebuttalCounts = new Map();
    }
    const watchdog = createWatchdog({
      configRoot,
      sharedStallState: sharedDedup.watchdogEmittedStalls,
      ...(Number.isFinite(wdStallMs) && wdStallMs > 0 ? { stallThresholdMs: wdStallMs } : {}),
      ...(Number.isFinite(wdToolMs) && wdToolMs > 0 ? { toolGraceMs: wdToolMs } : {}),
    });
    const recentCooldownRecords = sharedDedup.recentCooldownRecords;
    const recentDispatches = sharedDedup.recentDispatches;
    const recentStepCompletions = sharedDedup.recentStepCompletions;
    const pluginInitiatedSwitches = sharedDedup.pluginInitiatedSwitches;
    const recentAutoRestores = sharedDedup.recentAutoRestores;
    const activeBackgroundChildren = sharedDedup.activeBackgroundChildren;
    const privateSessions = sharedDedup.privateSessions;
    const privateSessionExpiry = sharedDedup.privateSessionExpiry;
    const pendingSubagentSpawns = sharedDedup.pendingSubagentSpawns;
    const childToParentSession = sharedDedup.childToParentSession;
    const sessionRoleFamilies = sharedDedup.sessionRoleFamilies;
    const loggedWatchdogRecoveries = sharedDedup.loggedWatchdogRecoveries;
    const debateRebuttalCounts = sharedDedup.debateRebuttalCounts;
    const privacyStatePath = path.join(configRoot, "factory-privacy.state.json");
    let privacyStateCorrupt = false;
    let lastPrivacyStat = { exists: false, mtimeMs: 0, size: 0 };
    const syncDiskPrivacy = (nowMs = Date.now()) => {
      let exists = false;
      let mtimeMs = 0;
      let size = 0;
      try {
        const st = fs.statSync(privacyStatePath);
        exists = true;
        mtimeMs = Number(st.mtimeMs) || 0;
        size = Number(st.size) || 0;
      } catch (err) {
        if (err && err.code === "ENOENT") {
          lastPrivacyStat = { exists: false, mtimeMs: 0, size: 0 };
          privacyStateCorrupt = false;
          return;
        }
        privacyStateCorrupt = true;
        return;
      }
      if (
        lastPrivacyStat.exists === exists &&
        lastPrivacyStat.mtimeMs === mtimeMs &&
        lastPrivacyStat.size === size &&
        !privacyStateCorrupt
      ) {
        return;
      }
      try {
        const diskPriv = loadPrivacyState(privacyStatePath, nowMs, { throwOnCorrupt: true });
        privacyStateCorrupt = false;
        lastPrivacyStat = { exists: true, mtimeMs, size };
        for (const [sid, exp] of diskPriv.entries()) {
          privateSessions.add(sid);
          privateSessionExpiry.set(sid, Math.max(privateSessionExpiry.get(sid) || 0, exp));
        }
      } catch (err) {
        privacyStateCorrupt = true;
        appendAutoLog(configRoot, {
          event: "privacy_state_corrupt",
          code: err && err.code ? err.code : "PRIVACY_STATE_CORRUPT",
          error: err && err.message ? err.message : String(err),
        });
      }
    };
    syncDiskPrivacy(Date.now());
    const persistPrivacyState = (nowMs = Date.now(), removedSessionIds = null) => {
      try {
        savePrivacyState(privacyStatePath, privateSessionExpiry, nowMs, { removedSessionIds });
        privacyStateCorrupt = false;
        try {
          const st = fs.statSync(privacyStatePath);
          lastPrivacyStat = { exists: true, mtimeMs: Number(st.mtimeMs) || 0, size: Number(st.size) || 0 };
        } catch {}
      } catch (err) {
        privacyStateCorrupt = true;
        appendAutoLog(configRoot, {
          event: "privacy_state_write_error",
          code: err && err.code ? err.code : "PRIVACY_WRITE_ERROR",
          error: err && err.message ? err.message : String(err),
        });
      }
    };
    const setSessionPrivacy = (sid, enabled, nowMs = Date.now()) => {
      if (!sid) return;
      if (enabled) {
        privateSessions.add(sid);
        privateSessionExpiry.set(sid, nowMs + DEFAULT_PRIVACY_TTL_MS);
        persistPrivacyState(nowMs, null);
      } else {
        privateSessions.delete(sid);
        privateSessionExpiry.delete(sid);
        persistPrivacyState(nowMs, new Set([sid]));
      }
    };
    const pruneSharedSwitchMap = (map, nowMs) => {
      if (map.size > 256) {
        for (const [k, v] of map.entries()) {
          const ts = typeof v === "number" ? v : v && v.ts;
          if (!ts || nowMs - ts > 10000) map.delete(k);
        }
      }
    };

    const availableModels = new Map();
    const cooldownMap = new Map();
    try {
      const bootCd = loadCooldownState(cooldownStatePath, Date.now());
      for (const [k, exp] of bootCd.entries()) {
        cooldownMap.set(k, exp);
      }
    } catch (err) {
      appendAutoLog(configRoot, {
        event: "cooldown_persistence_error",
        phase: "startup",
        code: err && err.code ? err.code : "COOLDOWN_READ_ERROR",
        error: err && err.message ? err.message : String(err),
      });
    }
    const autoSessions = new Map();
    const recentAgentSwitches = new Map();
    const autoPendingRestoreFrom = new Map();
    const lastAutoSelectedAt = new Map();
    const inheritedAutoChildren = new Map();
    const isSessionPrivate = (sessionID, nowMs = Date.now()) => {
      syncDiskPrivacy(nowMs);
      if (privacyStateCorrupt) return true;
      if (!sessionID) return false;
      const checkOne = (sid) => {
        if (!privateSessions.has(sid)) return false;
        const exp = privateSessionExpiry.get(sid);
        if (exp && exp <= nowMs) {
          privateSessions.delete(sid);
          privateSessionExpiry.delete(sid);
          return false;
        }
        return true;
      };
      if (checkOne(sessionID)) return true;
      const inherited = inheritedAutoChildren.get(sessionID);
      const parentId =
        childToParentSession.get(sessionID) || (inherited && inherited.parentSessionID) || "";
      if (parentId && checkOne(parentId)) return true;
      // Inherit privacy during in-flight child spawn before native return binds childSessionID
      for (const pending of pendingSubagentSpawns.values()) {
        if (pending && pending.isPrivate && !pending.childSessionID && nowMs - pending.createdAtMs < 30000) {
          return true;
        }
      }
      return false;
    };
    const imageSessions = new Set();
    const getSessionEnv = (sessionID) => {
      const env = isSessionPrivate(sessionID)
        ? { ...process.env, OPENCODE_PRIVACY_MODE: "true" }
        : process.env;
      return imageSessions.has(sessionID) ? { ...env, OPENCODE_REQUIRES_VISION: "true" } : env;
    };
    const recordRoleFamily = (sessionID, agentOrRole, familyOrBaseId, allowlist) => {
      if (!sessionID || !familyOrBaseId) return;
      const role = mapAgentToRole(agentOrRole || "build");
      if (role !== "maestro" && role !== "executor" && role !== "auditor") return;
      let fam = "";
      const raw = String(familyOrBaseId).trim();
      if (raw && !raw.includes("/") && !raw.includes("#")) {
        fam = raw.toLowerCase();
      } else if (raw && allowlist) {
        try {
          const meta = resolveAllowlistModelMeta(allowlist, raw);
          if (meta && meta.family) fam = String(meta.family).trim().toLowerCase();
        } catch {}
      }
      if (!fam) return;
      const setOn = (sid) => {
        if (!sid) return;
        const cur = sessionRoleFamilies.get(sid) || {};
        cur[role] = fam;
        sessionRoleFamilies.set(sid, cur);
      };
      setOn(sessionID);
      const inherited = inheritedAutoChildren.get(sessionID);
      const parentId =
        childToParentSession.get(sessionID) || (inherited && inherited.parentSessionID) || "";
      if (parentId) setOn(parentId);
    };
    const getExcludedFamiliesForSession = (sessionID, agentOrRole) => {
      if (!sessionID) return [];
      const role = mapAgentToRole(agentOrRole || "build");
      if (role !== "auditor") return [];
      const inherited = inheritedAutoChildren.get(sessionID);
      const rootId =
        childToParentSession.get(sessionID) || (inherited && inherited.parentSessionID) || sessionID;
      const merged = {
        ...(sessionRoleFamilies.get(rootId) || {}),
        ...(sessionRoleFamilies.get(sessionID) || {}),
      };
      const out = [];
      if (merged.executor) out.push(merged.executor);
      if (merged.maestro && !out.includes(merged.maestro)) out.push(merged.maestro);
      return out;
    };
    const fallbackSessions = new Map();
    const sessionBindings = new Map();
    const sessionSelectedKeys = new Map();
    const providerKeyCursor = new Map();
    const sessionGeneration = new Map();

    const getSessionGeneration = (sessionID) => sessionGeneration.get(sessionID) || 0;
    const bumpSessionGeneration = (sessionID) => {
      if (!sessionID) return 0;
      const next = (sessionGeneration.get(sessionID) || 0) + 1;
      sessionGeneration.set(sessionID, next);
      return next;
    };

    const cleanupSessionState = (sessionID) => {
      if (!sessionID) return;
      bumpSessionGeneration(sessionID);
      const st = fallbackSessions.get(sessionID);
      if (st) {
        clearSessionTimer(st);
        st.cancelled = true;
        st.pending = null;
        if (st.accountedUsageKeys instanceof Set) st.accountedUsageKeys.clear();
      }
      watchdog.clearSession(sessionID);
      loggedWatchdogRecoveries.delete(sessionID);
      fallbackSessions.delete(sessionID);
      imageSessions.delete(sessionID);
      autoSessions.delete(sessionID);
      pluginInitiatedSwitches.delete(sessionID);
      recentAutoRestores.delete(sessionID);
      recentAgentSwitches.delete(sessionID);
      autoPendingRestoreFrom.delete(sessionID);
      lastAutoSelectedAt.delete(sessionID);
      if (privateSessions.has(sessionID) || privateSessionExpiry.has(sessionID)) {
        setSessionPrivacy(sessionID, false);
      }
      inheritedAutoChildren.delete(sessionID);
      childToParentSession.delete(sessionID);
      sessionRoleFamilies.delete(sessionID);
      activeBackgroundChildren.delete(sessionID);
      for (const [cid, entry] of [...activeBackgroundChildren.entries()]) {
        if (entry && entry.parentSessionID === sessionID) {
          activeBackgroundChildren.delete(cid);
        }
      }
      sessionBindings.delete(sessionID);
      sessionSelectedKeys.delete(sessionID);
      const prefix = `${sessionID}::`;
      for (const k of [...recentCooldownRecords.keys()]) {
        if (k.startsWith(prefix)) recentCooldownRecords.delete(k);
      }
      for (const k of [...recentDispatches.keys()]) {
        if (k.startsWith(prefix)) recentDispatches.delete(k);
      }
    };

    const safeSwitchModel = async ({
      sessionID,
      model,
      phase = "dispatch",
      isPrimary = false,
      activePresetOverride = null,
      selectedKey = null,
      signal = undefined,
      throwOnBlock = false,
      clearKeyIfUnpooled = true,
    }) => {
      if (!model || typeof model !== "object" || !model.providerID || !model.id) {
        const msg = `Invalid model target for '${phase}'`;
        if (throwOnBlock) throw new AdmissionBlockedError("INVALID_MODEL_REF", msg, { phase });
        return { switched: false, blocked: true, code: "INVALID_MODEL_REF", reason: msg };
      }
      const baseId = `${model.providerID}/${model.id}`;
      const effectiveRef = model.variant ? `${baseId}#${model.variant}` : baseId;
      let freshCfg;
      try {
        freshCfg = readFactoryState(configRoot, projectDir);
      } catch (err) {
        if (sessionID) sessionSelectedKeys.delete(sessionID);
        const code = (err && err.code) || "ALLOWLIST_INVALID";
        const reason = err && err.message ? err.message : String(err);
        appendAutoLog(configRoot, {
          event: "route_admission_blocked",
          phase,
          sessionID,
          provider: model.providerID,
          target: effectiveRef,
          code,
          reason,
        });
        if (throwOnBlock) {
          throw err instanceof AdmissionBlockedError ? err : new AdmissionBlockedError(code, reason, { target: effectiveRef, phase, reason });
        }
        return { switched: false, blocked: true, code, reason };
      }

      // Fresh global admission policy is ALWAYS authoritative immediately before switchModel.
      // Any activePresetOverride may only intersect/tighten restrictions, never weaken the current global preset.
      const freshPresetObj = freshCfg.allowlist.presets[freshCfg.activePreset];
      const swEnv = getSessionEnv(sessionID);
      const freshPresetConfirmed =
        freshPresetObj && typeof freshPresetObj === "object" && !Array.isArray(freshPresetObj)
          ? isPresetConfirmed(freshPresetObj, swEnv)
          : false;
      const authoritativeFreshPreset =
        !freshPresetConfirmed && activePresetOverride === "strict-free-no-copilot"
          ? "strict-free-no-copilot"
          : freshCfg.activePreset;
      const adm = validateRuntimeModelAdmission(effectiveRef, {
        allowlist: freshCfg.allowlist,
        activePreset: authoritativeFreshPreset,
        env: swEnv,
        isPrimary,
        availableModels: availableModels.size > 0 ? availableModels : null,
      });
      if (!adm.valid) {
        if (sessionID) sessionSelectedKeys.delete(sessionID);
        appendAutoLog(configRoot, {
          event: "route_admission_blocked",
          phase,
          sessionID,
          provider: model.providerID,
          target: effectiveRef,
          code: adm.code,
          reason: adm.reason,
        });
        if (throwOnBlock) {
          throw new AdmissionBlockedError(
            adm.code,
            `Fail-closed admission blocked '${effectiveRef}': ${adm.reason}`,
            { target: effectiveRef, phase, reason: adm.reason }
          );
        }
        return { switched: false, blocked: true, code: adm.code, reason: adm.reason };
      }
      if (
        typeof activePresetOverride === "string" &&
        activePresetOverride.trim() &&
        activePresetOverride.trim() !== authoritativeFreshPreset
      ) {
        const ovAdm = validateRuntimeModelAdmission(effectiveRef, {
          allowlist: freshCfg.allowlist,
          activePreset: activePresetOverride.trim(),
          env: swEnv,
          isPrimary,
          availableModels: availableModels.size > 0 ? availableModels : null,
        });
        if (!ovAdm.valid) {
          if (sessionID) sessionSelectedKeys.delete(sessionID);
          appendAutoLog(configRoot, {
            event: "route_admission_blocked",
            phase,
            sessionID,
            provider: model.providerID,
            target: effectiveRef,
            code: ovAdm.code,
            reason: ovAdm.reason,
          });
          if (throwOnBlock) {
            throw new AdmissionBlockedError(
              ovAdm.code,
              `Fail-closed admission blocked '${effectiveRef}': ${ovAdm.reason}`,
              { target: effectiveRef, phase, reason: ovAdm.reason }
            );
          }
          return { switched: false, blocked: true, code: ovAdm.code, reason: ovAdm.reason };
        }
      }

      // Revalidate selected sibling/pooled credential availability and cooldown immediately before dispatch.
      if (selectedKey && selectedKey.keyId) {
        const livePool = parseKeyPoolFromEnv(model.providerID, process.env, { includeSecrets: false });
        const keyStillPresent = livePool.some((entry) => entry && entry.keyId === selectedKey.keyId);
        const keyCooled = isModelInActiveCooldown(baseId, cooldownMap, Date.now(), { keyId: selectedKey.keyId });
        if (!keyStillPresent || keyCooled) {
          if (sessionID) sessionSelectedKeys.delete(sessionID);
          const kCode = !keyStillPresent ? "KEY_UNAVAILABLE" : "KEY_COOLED";
          const kReason = !keyStillPresent
            ? `selected credential '${selectedKey.keyId}' is no longer available for '${model.providerID}'`
            : `selected credential '${selectedKey.keyId}' is in active cooldown for '${baseId}'`;
          appendAutoLog(configRoot, {
            event: "route_admission_blocked",
            phase,
            sessionID,
            provider: model.providerID,
            target: effectiveRef,
            code: kCode,
            reason: kReason,
          });
          if (throwOnBlock) {
            throw new AdmissionBlockedError(kCode, `Fail-closed credential check blocked '${effectiveRef}': ${kReason}`, {
              target: effectiveRef,
              phase,
              reason: kReason,
            });
          }
          return { switched: false, blocked: true, code: kCode, reason: kReason };
        }
      }

      const genBefore = sessionID ? getSessionGeneration(sessionID) : 0;
      if (disposed || (sessionID && getSessionGeneration(sessionID) !== genBefore)) {
        if (sessionID) sessionSelectedKeys.delete(sessionID);
        return { switched: false, blocked: true, code: "SESSION_CANCELLED", reason: "Session cancelled or disposed before switchModel" };
      }
      if (ctx.session && typeof ctx.session.switchModel === "function") {
        if (sessionID) {
          const swNow = Date.now();
          pluginInitiatedSwitches.set(sessionID, {
            targetBaseId: `${model.providerID}/${model.id}`,
            ts: swNow,
          });
          pruneSharedSwitchMap(pluginInitiatedSwitches, swNow);
        }
        try {
          await ctx.session.switchModel(
            { sessionID, model },
            signal ? { signal } : undefined
          );
        } catch (swErr) {
          if (sessionID) sessionSelectedKeys.delete(sessionID);
          if (swErr && typeof swErr === "object") {
            swErr.switchFailed = true;
          }
          throw swErr;
        }
      }
      // Transactional key binding: only commit AFTER switchModel resolves & session was not deleted/disposed.
      if (!disposed && sessionID && getSessionGeneration(sessionID) === genBefore) {
        if (selectedKey && selectedKey.keyId) {
          bindSessionKey(
            sessionID,
            model.providerID,
            baseId,
            selectedKey.keyId,
            selectedKey.keyIndex,
            selectedKey.advanceCursor === false ? 0 : selectedKey.poolLen || 0
          );
        } else if (clearKeyIfUnpooled) {
          const curBind = sessionSelectedKeys.get(sessionID);
          if (curBind && curBind.providerID && curBind.providerID.toLowerCase() !== String(model.providerID).toLowerCase()) {
            sessionSelectedKeys.delete(sessionID);
          } else if (clearKeyIfUnpooled === "always") {
            sessionSelectedKeys.delete(sessionID);
          }
        }
      }
      return { switched: true, blocked: false, effectiveRef, stateCfg: freshCfg };
    };

    const buildSafeKeyPoolMap = (allowlist) => {
      const pools = new Map();
      const policies = allowlist && allowlist.provider_policies && typeof allowlist.provider_policies === "object"
        ? allowlist.provider_policies
        : {};
      for (const pid of Object.keys(policies)) {
        const pool = parseKeyPoolFromEnv(pid, process.env, { includeSecrets: false });
        if (pool.length > 0) pools.set(pid, pool);
      }
      return pools;
    };

    const bindSessionKey = (sessionID, providerID, baseId, keyId, keyIndex, poolLen = 0) => {
      if (!sessionID || !providerID || !keyId) return;
      sessionSelectedKeys.set(sessionID, { providerID, baseId, keyId, index: Number(keyIndex) || 0 });
      if (poolLen > 1 && Number.isFinite(Number(keyIndex))) {
        providerKeyCursor.set(providerID, (Number(keyIndex) + 1) % poolLen);
      }
    };

    const trySiblingKeyRetry = ({ sessionID, curBase, errorObj, allowlist, nowMs }) => {
      if (!sessionID || !curBase || !isKeyScopedFailure(errorObj)) return null;
      let parts;
      try { parts = parseModelRef(curBase); } catch { return null; }
      const pools = buildSafeKeyPoolMap(allowlist);
      const pool = pools.get(parts.providerID);
      if (!pool || pool.length < 2) return null;
      const active = sessionSelectedKeys.get(sessionID);
      const startIndex =
        active &&
        active.providerID &&
        active.providerID.toLowerCase() === parts.providerID.toLowerCase() &&
        typeof active.index === "number"
          ? (active.index + 1) % pool.length
          : 0;
      const pick = selectHealthyKeyForProvider({
        providerID: parts.providerID,
        baseId: parts.baseId,
        keyPool: pool,
        cooldownMap,
        nowMs,
        startIndex,
      });
      if (!pick.selected) return null;
      // Reserve cursor synchronously WITHOUT binding sessionSelectedKeys prematurely.
      // Actual session credential binding happens transactionally in safeSwitchModel AFTER switchModel resolves.
      if (pool.length > 1) {
        providerKeyCursor.set(parts.providerID, (Number(pick.index) + 1) % pool.length);
      }
      return {
        success: true,
        newModel: parts.modelName,
        baseId: parts.baseId,
        providerID: parts.providerID,
        id: parts.id,
        variant: parts.variant,
        selectedKeyId: pick.keyId,
        selectedKeyIndex: pick.index,
        selectedKeyPoolLen: pool.length,
        advanceCursor: false,
        sameModelKeyRetry: true,
        failedModel: curBase,
      };
    };
    let cachedAdaptiveMetrics = null;
    let cachedInstalledSkills = null;
    const controller = new AbortController();
    const registrations = [];
    let disposed = false;

    const sweepStaleReadOnlySlots = (nowMs = Date.now()) => {
      let swept = 0;
      for (const [slotId, entry] of activeReadOnlySubagents.entries()) {
        if (!entry || nowMs - (Number(entry.startedAtMs) || 0) >= readOnlySlotTtlMs) {
          activeReadOnlySubagents.delete(slotId);
          swept += 1;
          appendAutoLog(configRoot, {
            event: "readonly_slot_expired",
            slotId,
            parentSessionID: entry ? entry.parentSessionID : undefined,
            childSessionID: entry ? entry.childSessionID : undefined,
            agent: entry ? entry.agent : "readonly",
          });
        }
      }
      return swept;
    };

    const findReadOnlyByChild = (childId) => {
      if (!childId) return null;
      for (const entry of activeReadOnlySubagents.values()) {
        if (entry && entry.childSessionID === childId) return entry;
      }
      return null;
    };

    const hasActiveBackgroundChildren = (parentId) => {
      if (!parentId) return false;
      const nowMs = Date.now();
      for (const [cid, entry] of [...activeBackgroundChildren.entries()]) {
        if (!entry || nowMs - (Number(entry.startedAtMs) || 0) >= readOnlySlotTtlMs) {
          activeBackgroundChildren.delete(cid);
          continue;
        }
        if (entry.parentSessionID === parentId) return true;
      }
      for (const entry of activeReadOnlySubagents.values()) {
        if (
          entry &&
          entry.parentSessionID === parentId &&
          nowMs - (Number(entry.startedAtMs) || 0) < readOnlySlotTtlMs
        ) {
          return true;
        }
      }
      for (const lease of backgroundExecutorLeases.values()) {
        if (lease && lease.parentSessionID === parentId) return true;
      }
      return false;
    };

    const maybeRestoreParentAutoBadge = (childSessionID, explicitParentID = "") => {
      const parentID = explicitParentID || (childSessionID ? childToParentSession.get(childSessionID) : "") || "";
      if (!parentID || !autoSessions.has(parentID) || hasActiveBackgroundChildren(parentID)) return;
      const pSt = fallbackSessions.get(parentID);
      if (pSt && pSt.active) return;
      restoreAutoBadgeIfSticky(parentID);
    };

    const releaseReadOnlyByChild = (childId) => {
      if (!childId) return false;
      let removed = false;
      let parentID = childToParentSession.get(childId) || "";
      const bgEntry = activeBackgroundChildren.get(childId);
      if (bgEntry) {
        if (!parentID && bgEntry.parentSessionID) parentID = bgEntry.parentSessionID;
        activeBackgroundChildren.delete(childId);
        removed = true;
      }
      for (const [slotId, entry] of activeReadOnlySubagents.entries()) {
        if (entry && entry.childSessionID === childId) {
          if (!parentID && entry.parentSessionID) parentID = entry.parentSessionID;
          activeReadOnlySubagents.delete(slotId);
          removed = true;
        }
      }
      if (removed && parentID) {
        maybeRestoreParentAutoBadge(childId, parentID);
      }
      return removed;
    };

    const releaseBackgroundSessionOnFailure = (sid) => {
      releaseReadOnlyByChild(sid);
      const bgLease = backgroundExecutorLeases.get(sid);
      if (bgLease) {
        void finalizeLease(bgLease, [sid], "failure");
      }
      restoreAutoBadgeIfSticky(sid);
    };

    const cancelReadOnlyChildrenForParent = async (parentId, reason = "parent_interrupted") => {
      if (!parentId) return 0;
      const toCancel = [];
      for (const [slotId, entry] of activeReadOnlySubagents.entries()) {
        if (entry && entry.parentSessionID === parentId) {
          activeReadOnlySubagents.delete(slotId);
          if (entry.childSessionID) {
            toCancel.push(entry);
          }
        }
      }
      for (const entry of toCancel) {
        appendAutoLog(configRoot, {
          event: "readonly_subagent_cancelled",
          parentSessionID: parentId,
          childSessionID: entry.childSessionID,
          agent: entry.agent,
          reason,
        });
        if (ctx.session && typeof ctx.session.interrupt === "function") {
          try {
            await ctx.session.interrupt(
              { sessionID: entry.childSessionID, resume: false },
              { signal: controller.signal }
            );
          } catch {}
        }
      }
      return toCancel.length;
    };

    const syncDiskCooldowns = (nowMs = Date.now()) => {
      const persisted = loadCooldownState(cooldownStatePath, nowMs);
      for (const [k, exp] of persisted.entries()) {
        if ((cooldownMap.get(k) || 0) < exp) {
          cooldownMap.set(k, exp);
        }
      }
      for (const [k, exp] of cooldownMap.entries()) {
        if (exp <= nowMs) cooldownMap.delete(k);
      }
    };

    const runWatchdogSweep = () => {
      if (disposed || watchdog.getTrackedCount() === 0) return null;
      const nowMs = Date.now();
      try {
        syncDiskCooldowns(nowMs);
      } catch {}
      const report = watchdog.inspectAll({ cooldownMap, nowMs });
      for (const verdict of report.sessions) {
        if (!verdict || !verdict.stalled || verdict.suppressedDuplicate === true) continue;
        if (loggedWatchdogRecoveries.get(verdict.sessionID) === verdict.recoveryCount) continue;
        loggedWatchdogRecoveries.set(verdict.sessionID, verdict.recoveryCount);
        appendAutoLog(configRoot, {
          event: "watchdog_stall_action",
          sessionID: verdict.sessionID,
          agent: verdict.agent,
          model: verdict.model,
          idleMs: verdict.idleMs,
          thresholdMs: verdict.thresholdMs,
          recoveryCount: verdict.recoveryCount,
          recommendedAction: verdict.recommendedAction,
        });
      }
      return report;
    };

    const watchdogTimer = setInterval(runWatchdogSweep, watchdogPollMs);
    if (watchdogTimer && typeof watchdogTimer.unref === "function") {
      watchdogTimer.unref();
    }

    const resolveSessionScope = (sessionID, toolName = "", input = {}) => {
      const launchDir = projectDir || process.cwd();
      const existing = sessionID ? sessionBindings.get(sessionID) : null;
      const hint = extractSessionContextHint({ toolName, input, launchDir });
      let workSlug = (existing && existing.workSlug) || hint.workSlug || null;
      let sessionRoot = (existing && existing.activeRoot) || hint.deliverableRoot || null;

      if (hint.workSlug && !sessionRoot) {
        sessionRoot = resolveActiveProjectRoot({
          launchDir,
          sessionID,
          workSlug: hint.workSlug,
          env: process.env,
        });
      }

      if (sessionID && (workSlug || sessionRoot)) {
        sessionBindings.set(sessionID, { workSlug, activeRoot: sessionRoot });
      }

      const activeRoot = resolveActiveProjectRoot({
        launchDir,
        sessionID,
        sessionRoot,
        workSlug,
        env: process.env,
      });

      if (sessionID && activeRoot && (!existing || !existing.activeRoot)) {
        sessionBindings.set(sessionID, { workSlug, activeRoot });
      }

      return { launchDir, workSlug, activeRoot };
    };

    const finalizeLease = async (lease, sessionKeys, reason) => {
      if (!lease) return;
      if (lease._finalizePromise) return lease._finalizePromise;
      lease._finalizePromise = (async () => {
        const launchDir = projectDir || process.cwd();
        const scope = resolveSessionScope(lease.childSessionID || lease.sessionID);
        const deliverableRoot = lease.deliverableRoot || scope.activeRoot;
        const workDir = lease.workDir || path.join(launchDir, ".opencode", "work");
        try {
          const previewOpts =
            ctx && ctx.previewProcessOpts && typeof ctx.previewProcessOpts === "object"
              ? ctx.previewProcessOpts
              : {};
          const summary = await executorGuard.runCleanup({
            sessionKeys: [...sessionKeys, lease.childSessionID, lease.sessionID, lease.leaseId],
            reason,
            deliverableRoot,
            workDir,
            processOpts: {
              ...previewOpts,
              terminateFn: async (rec, termOpts) => {
                const res = await cleanupVerifiedOrphanPreview(rec, termOpts);
                if (res && res.result && typeof res.result === "object") {
                  return res.result;
                }
                return {
                  pid: Number(rec && rec.pid),
                  stopped: Boolean(res && res.terminated),
                  refused: !res || !res.terminated,
                  reason: (res && res.reason) || "unverified_pid_refused",
                };
              },
            },
          });
          if (summary.pidsStopped.length > 0 || summary.filesRemoved.length > 0 || (summary.pidsRefused && summary.pidsRefused.length > 0)) {
            appendAutoLog(configRoot, {
              event: "executor_cleanup",
              sessionID: lease.childSessionID || lease.sessionID,
              reason,
              pidsStopped: summary.pidsStopped.length,
              pidsRefused: summary.pidsRefused ? summary.pidsRefused.length : 0,
              filesRemoved: summary.filesRemoved.length,
            });
          }
        } finally {
          executorGuard.release(lease.leaseId);
          if (lease.childSessionID) {
            backgroundExecutorLeases.delete(lease.childSessionID);
            activeBackgroundChildren.delete(lease.childSessionID);
          }
          if (Array.isArray(sessionKeys)) {
            for (const sk of sessionKeys) {
              if (typeof sk === "string" && sk) activeBackgroundChildren.delete(sk);
            }
          }
          maybeRestoreParentAutoBadge(lease.childSessionID || lease.sessionID, lease.parentSessionID || "");
        }
      })();
      return lease._finalizePromise;
    };

    const resolveRoleTimeoutMs = (fallbackConfig, agentName, fallbackTimeoutMs) => {
      const entry = getNormalizedAgentConfig(fallbackConfig, agentName);
      const topSec = fallbackConfig && fallbackConfig.timeout_seconds;
      const validTop = typeof topSec === "number" && Number.isFinite(topSec) && topSec >= 0 ? topSec : null;
      const agentSec = entry && entry.timeout_seconds;
      const validAgent = typeof agentSec === "number" && Number.isFinite(agentSec) && agentSec >= 0 ? agentSec : null;
      if (validAgent !== null && validTop !== null && validTop > 0 && validAgent > 0) {
        return Math.min(validAgent, validTop) * 1000;
      }
      if (validAgent !== null && validAgent > 0) return validAgent * 1000;
      if (validTop !== null) return validTop * 1000;
      return fallbackTimeoutMs;
    };

    const getSessionState = (sessionID, agent = "build", modelRef = "") => {
      let st = fallbackSessions.get(sessionID);
      if (!st) {
        st = {
          sessionID,
          agent,
          currentModel: modelRef,
          attemptCount: 0,
          totalRecoveryDispatches: 0,
          triedBaseIds: new Set(),
          pending: null,
          dispatch: null,
          timer: null,
          requestKind: "primary",
          localCompactionPending: false,
          localCompactionResumed: false,
          active: false,
          awaitingExecution: false,
          cancelled: false,
          recoveryFailed: false,
          expectedInterrupts: 0,
          messageID: undefined,
          lastDispatchKey: "",
          awaitingExecutionUntilMs: 0,
          fallbackStartedAtMs: 0,
          stepStartedAtMs: 0,
          watchdogBudget: null,
          accountedUsageKeys: new Set(),
        };
        fallbackSessions.set(sessionID, st);
      }
      if (agent) st.agent = agent;
      if (modelRef) st.currentModel = modelRef;
      return st;
    };

    const getCachedAdaptiveMetrics = (nowMs = Date.now()) => {
      if (!isAdaptiveRankingEnabled(process.env)) return null;
      const telemetryPath = getTelemetryPath(configRoot);
      let mtimeMs = 0;
      let size = 0;
      try {
        const st = fs.statSync(telemetryPath);
        mtimeMs = Number(st.mtimeMs) || 0;
        size = Number(st.size) || 0;
      } catch (err) {
        if (err && err.code === "ENOENT") {
          cachedAdaptiveMetrics = null;
          return null;
        }
        return cachedAdaptiveMetrics ? cachedAdaptiveMetrics.metrics : null;
      }
      if (
        cachedAdaptiveMetrics &&
        cachedAdaptiveMetrics.mtimeMs === mtimeMs &&
        cachedAdaptiveMetrics.size === size &&
        nowMs - cachedAdaptiveMetrics.computedAtMs < 15000
      ) {
        return cachedAdaptiveMetrics.metrics;
      }
      const metrics = summarizeTelemetryRouteMetrics(readRecentTelemetryEvents(configRoot, { limit: 2000 }), { nowMs });
      cachedAdaptiveMetrics = { mtimeMs, size, computedAtMs: nowMs, metrics };
      return metrics;
    };

    let cachedDailyQuota = null;
    const recentQuotaWarnings = new Map();
    const getCachedDailyQuota = (allowlist, nowMs = Date.now()) => {
      const telemetryPath = getTelemetryPath(configRoot);
      const dayUtc = new Date(nowMs).toISOString().slice(0, 10);
      let mtimeMs = 0;
      let size = 0;
      try {
        const st = fs.statSync(telemetryPath);
        mtimeMs = Number(st.mtimeMs) || 0;
        size = Number(st.size) || 0;
      } catch (err) {
        if (err && err.code === "ENOENT") {
          cachedDailyQuota = null;
          return null;
        }
        return cachedDailyQuota && cachedDailyQuota.dayUtc === dayUtc ? cachedDailyQuota.summary : null;
      }
      if (
        cachedDailyQuota &&
        cachedDailyQuota.dayUtc === dayUtc &&
        cachedDailyQuota.mtimeMs === mtimeMs &&
        cachedDailyQuota.size === size &&
        nowMs - cachedDailyQuota.computedAtMs < 15000
      ) {
        return cachedDailyQuota.summary;
      }
      try {
        const dayData = readTelemetryEventsForDay(configRoot, dayUtc);
        const summary = summarizeDailyQuotaUsage(dayData.events, {
          dayUtc,
          providerLimits: extractProviderLimitsFromAllowlist(allowlist),
          coverageComplete: dayData.coverageComplete,
        });
        cachedDailyQuota = { dayUtc, mtimeMs, size, computedAtMs: nowMs, summary };
        return summary;
      } catch {
        return null;
      }
    };
    const emitQuotaPreemptWarnings = (route, nowMs = Date.now()) => {
      const list = route && route.explanation && route.explanation.quotaPreemptedProviders;
      if (!Array.isArray(list) || list.length === 0) return;
      for (const item of list) {
        const key = `${item.provider}:${item.metric}`;
        const last = recentQuotaWarnings.get(key) || 0;
        if (nowMs - last < 10 * 60 * 1000) continue;
        recentQuotaWarnings.set(key, nowMs);
        emitTelemetryEvent(configRoot, {
          event: "quota_preempt_warning",
          provider: item.provider,
          metric: item.metric,
          used: item.used,
          limit: item.limit,
          pct: item.pct,
          selectedModel: route.baseId,
        });
      }
    };

    const getCachedInstalledSkills = (nowMs = Date.now()) => {
      if (cachedInstalledSkills && nowMs - cachedInstalledSkills.fetchedAtMs < 30000) {
        return cachedInstalledSkills.skills;
      }
      const defaultSkillsDir = path.join(configRoot, "skills");
      const roots =
        Array.isArray(ctx && ctx.skillsRoots) && ctx.skillsRoots.length > 0
          ? ctx.skillsRoots
          : fs.existsSync(defaultSkillsDir)
            ? [{ path: defaultSkillsDir, source: "local" }]
            : [];
      const skills = roots.length > 0 ? scanSkillsDirectory(roots) : [];
      cachedInstalledSkills = { fetchedAtMs: nowMs, skills };
      return skills;
    };

    const recommendSkillsForDispatch = ({
      agentName = "",
      taskText = "",
      sessionID = undefined,
      stage = "dispatch",
      nowMs = Date.now(),
    } = {}) => {
      const text = String(taskText || "").trim();
      if (!text) return null;
      try {
        const installedSkills = getCachedInstalledSkills(nowMs);
        if (!Array.isArray(installedSkills) || installedSkills.length === 0) return null;
        const mappedRole = mapAgentToRole(agentName);
        const skillRole = mappedRole === "global" ? "executor" : mappedRole;
        const selection = selectSkillsForTask({
          role: skillRole,
          taskText: text,
          installedSkills,
          maxSkills: 4,
        });
        const names = Array.isArray(selection.recommended) ? selection.recommended.map((s) => s.name) : [];
        if (names.length > 0) {
          appendAutoLog(configRoot, {
            event: "skill_selected",
            sessionID,
            stage,
            agent: agentName || skillRole,
            role: skillRole,
            recommended: names,
          });
        }
        return { role: skillRole, recommended: names, alwaysOn: selection.alwaysOn || [] };
      } catch (err) {
        appendAutoLog(configRoot, {
          event: "skill_select_error",
          sessionID,
          stage,
          agent: agentName || "",
          error: err && err.message ? err.message : String(err),
        });
        return null;
      }
    };

    const getSessionWatchdogBudget = (st, agentName, modelRef) => {
      const normAgent = String(agentName || (st && st.agent) || "build");
      const normModel = String(modelRef || (st && st.currentModel) || "");
      if (
        st &&
        st.watchdogBudget &&
        st.watchdogBudget.agent === normAgent &&
        st.watchdogBudget.model === normModel
      ) {
        return st.watchdogBudget;
      }
      let timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
      let p95Ms = null;
      try {
        const stateCfg = readFactoryState(configRoot, projectDir);
        const roleTimeoutMs = resolveRoleTimeoutMs(stateCfg.fallbackConfig, normAgent, stateCfg.timeoutMs);
        if (Number.isFinite(roleTimeoutMs) && roleTimeoutMs > 0) {
          timeoutSeconds = roleTimeoutMs / 1000;
        }
        if (normModel) {
          const parsed = parseModelRef(normModel);
          const meta = resolveAllowlistModelMeta(stateCfg.allowlist, parsed.baseId);
          const measuredP95 = getModelLatencyP95(meta);
          if (Number.isFinite(measuredP95) && measuredP95 > 0) {
            p95Ms = measuredP95;
          }
        }
      } catch {}
      const budget = { agent: normAgent, model: normModel, timeoutSeconds, p95Ms };
      if (st) st.watchdogBudget = budget;
      return budget;
    };

    const recordCooldownDeduplicated = ({
      sessionID = undefined,
      agent = undefined,
      target,
      errorObj = "",
      defaultCooldownMs = DEFAULT_COOLDOWN_MS,
      forceDurationMs = 0,
      nowMs = Date.now(),
      reason = undefined,
      keyId = null,
    }) => {
      if (!target) return null;
      let parts;
      try {
        parts = parseModelRef(target);
      } catch {
        return null;
      }

      let preview = null;
      if (Number(forceDurationMs) > 0) {
        preview = {
          durationMs: Math.min(MAX_COOLDOWN_MS, Math.max(1000, Number(forceDurationMs))),
          providerWide: false,
        };
      } else {
        preview = parseCooldownFromError(errorObj, defaultCooldownMs);
      }
      if (!preview) return null;

      const cleanKeyId = keyId && typeof keyId === "string" ? keyId.trim() : "";
      const dedupeKey = cleanKeyId
        ? `${sessionID || ""}::${parts.baseId}::${cleanKeyId}`
        : `${sessionID || ""}::${parts.baseId}`;
      const prev = recentCooldownRecords.get(dedupeKey);
      const activeExp = getEffectiveCooldownExpiry(
        parts.baseId,
        cooldownMap,
        nowMs,
        cleanKeyId ? { keyId: cleanKeyId } : {}
      );
      const incomingExp = nowMs + preview.durationMs;
      if (
        prev &&
        nowMs - prev.recordedAtMs < 1500 &&
        activeExp > nowMs &&
        (!preview.providerWide || prev.providerWide) &&
        incomingExp <= prev.expiresAtMs + 2000
      ) {
        return null;
      }

      const rec = recordCooldown({
        statePath: cooldownStatePath,
        cooldownMap,
        target,
        errorObj,
        defaultCooldownMs,
        forceDurationMs,
        nowMs,
        keyId: cleanKeyId || null,
      });
      if (!rec) return null;

      recentCooldownRecords.set(dedupeKey, {
        recordedAtMs: nowMs,
        expiresAtMs: rec.expiresAtMs,
        providerWide: Boolean(rec.providerWide),
      });
      if (recentCooldownRecords.size > 128) {
        for (const [k, v] of recentCooldownRecords.entries()) {
          if (!v || nowMs - v.recordedAtMs > 60000) {
            recentCooldownRecords.delete(k);
          }
        }
      }

      const effAgent = agent || (sessionID && fallbackSessions.get(sessionID) && fallbackSessions.get(sessionID).agent) || "";
      const entry = {
        event: "cooldown_recorded",
        sessionID,
        provider: parts.providerID,
        target: rec.target,
        durationMs: rec.durationMs,
        providerWide: rec.providerWide,
      };
      if (cleanKeyId) {
        entry.keyId = cleanKeyId;
        entry.keyScoped = Boolean(rec.keyScoped);
      }
      if (effAgent) {
        entry.agent = effAgent;
        entry.role = mapAgentToRole(effAgent);
      }
      let effReason = reason;
      if (!effReason && errorObj) {
        const partsReason = [];
        if (typeof errorObj === "object") {
          const stCode = errorObj.status ?? errorObj.statusCode ?? (errorObj.data && (errorObj.data.status ?? errorObj.data.statusCode));
          if (stCode !== undefined && stCode !== null && stCode !== "") partsReason.push(`http_${stCode}`);
          if (typeof errorObj.type === "string" && errorObj.type.trim()) partsReason.push(errorObj.type.trim());
          if (typeof errorObj.message === "string" && errorObj.message.trim()) partsReason.push(errorObj.message.trim().slice(0, 100));
        } else if (typeof errorObj === "string" && errorObj.trim()) {
          partsReason.push(errorObj.trim().slice(0, 100));
        }
        if (partsReason.length > 0) {
          const rawReason = partsReason.join(": ").slice(0, 140);
          try {
            effReason = String(redactTelemetryValue(rawReason));
          } catch {
            effReason = rawReason;
          }
        }
      }
      if (effReason) entry.reason = effReason;
      appendAutoLog(configRoot, entry);
      return rec;
    };

    const isChildRecovering = (childSt) =>
      Boolean(
        childSt &&
          !childSt.cancelled &&
          !childSt.recoveryFailed &&
          (childSt.pending || childSt.dispatch || childSt.awaitingExecution || childSt.active)
      );

    const parseBackgroundSubagentError = (promptObj, metadata) => {
      const { text } = extractPromptText(promptObj);
      if (!text && !(metadata && metadata.source === "subagent" && metadata.state === "error")) {
        return null;
      }
      const tagMatch = text.match(/<background-result\b([^>]*)>([\s\S]*?)<\/background-result>/i);
      const attrs = tagMatch ? tagMatch[1] : "";
      const kindMatch = attrs.match(/\bkind\s*=\s*["']([^"']+)["']/i);
      const stateMatch = attrs.match(/\bstate\s*=\s*["']([^"']+)["']/i);
      const sessMatch = attrs.match(/\bsessionID\s*=\s*["']([^"']+)["']/i);
      const descMatch = attrs.match(/\bdescription\s*=\s*["']([^"']*)["']/i);

      const isSubagentTagErr =
        kindMatch &&
        kindMatch[1].toLowerCase() === "subagent" &&
        stateMatch &&
        stateMatch[1].toLowerCase() === "error";
      const isMetaErr = Boolean(metadata && metadata.source === "subagent" && metadata.state === "error");
      if (!isSubagentTagErr && !isMetaErr) {
        return null;
      }

      const childID =
        (metadata && typeof metadata.childID === "string" && metadata.childID.trim()) ||
        (sessMatch && sessMatch[1].trim()) ||
        "";
      if (!childID) return null;

      const description =
        (descMatch && descMatch[1]) ||
        (metadata && typeof metadata.description === "string" ? metadata.description : "");
      const errorBody = tagMatch ? tagMatch[2].trim() : text.trim();
      return { childID, description, errorBody };
    };

    const buildRecoveredBackgroundNotice = (childID, childSt, description = "") => {
      const targetModel =
        (childSt && childSt.pending && childSt.pending.newModel) ||
        (childSt && childSt.currentModel) ||
        "fallback-provider";
      const attemptNum = Math.max(1, (childSt && Number(childSt.attemptCount)) || 1);
      const descAttr = description ? ` description="${String(description).replace(/"/g, "&quot;")}"` : "";
      return `<background-result kind="subagent" sessionID="${childID}" state="running" recovered="true"${descAttr}>\n[factory-auto-router] Transient provider/quota error was intercepted automatically. Subagent session ${childID} has already failed over to ${targetModel} (attempt ${attemptNum}) and is actively continuing in the background. DO NOT mark STATE.md paused/blocked, DO NOT ask the user to switch models, and DO NOT spawn a duplicate subagent; wait for the final <background-result state="idle"> completion message from ${childID}.\n</background-result>`;
    };

    const replaceBackgroundResultText = (rawText, notice) => {
      const str = String(rawText || "");
      if (/<background-result\b[^>]*>[\s\S]*?<\/background-result>/i.test(str)) {
        return str.replace(/<background-result\b[^>]*>[\s\S]*?<\/background-result>/i, notice);
      }
      return notice;
    };

    const mutatePromptWithNotice = (input, notice) => {
      if (!input || typeof input !== "object") return;
      if (typeof input.prompt === "string") {
        input.prompt = replaceBackgroundResultText(input.prompt, notice);
      } else if (input.prompt && typeof input.prompt === "object") {
        if (typeof input.prompt.text === "string") {
          input.prompt.text = replaceBackgroundResultText(input.prompt.text, notice);
        }
        if (Array.isArray(input.prompt.parts)) {
          let replaced = false;
          for (const part of input.prompt.parts) {
            if (part && typeof part.text === "string") {
              if (!replaced) {
                part.text = replaceBackgroundResultText(part.text, notice);
                replaced = true;
              } else if (/<background-result\b/i.test(part.text)) {
                part.text = "";
              }
            }
          }
          if (!replaced) {
            input.prompt.parts.push({ type: "text", text: notice });
          }
        }
      }
      if (input.metadata && typeof input.metadata === "object") {
        input.metadata.state = "running";
        input.metadata.recoveredByFactoryRouter = true;
      }
    };

    const extractAssistantText = (msgs) => {
      if (!Array.isArray(msgs)) return "";
      const rev = [...msgs].reverse();
      for (const m of rev) {
        if (!m || m.type !== "assistant" || m.error) continue;
        if (Array.isArray(m.content)) {
          const txt = m.content
            .filter((p) => p && p.type === "text" && typeof p.text === "string")
            .map((p) => p.text)
            .join("\n")
            .trim();
          if (txt) return txt;
        }
        if (Array.isArray(m.parts)) {
          const txt = m.parts
            .filter((p) => p && p.type === "text" && typeof p.text === "string")
            .map((p) => p.text)
            .join("\n")
            .trim();
          if (txt) return txt;
        }
        if (typeof m.text === "string" && m.text.trim()) {
          return m.text.trim();
        }
      }
      return "";
    };

    const clearSessionTimer = (st) => {
      if (st && st.timer) {
        clearTimeout(st.timer);
        st.timer = null;
      }
    };

    const refreshInventoryIfSupported = async () => {
      if (!ctx.model || typeof ctx.model.list !== "function") return;
      try {
        const res = await ctx.model.list({
          location: projectDir ? { directory: projectDir } : undefined,
        });
        const list = res && Array.isArray(res.data) ? res.data : Array.isArray(res) ? res : null;
        if (!Array.isArray(list)) return;

        const nextModels = new Map();
        for (const model of list) {
          if (!model || !model.enabled) continue;
          if (!model.providerID || !model.modelID) continue;
          const baseId = `${model.providerID}/${model.modelID}`;
          if (baseId === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`) continue;
          const variants = new Set(
            Array.isArray(model.variants)
              ? model.variants.map((v) => (v && v.id ? String(v.id) : "")).filter(Boolean)
              : []
          );
          nextModels.set(baseId, variants);
        }

        availableModels.clear();
        for (const [baseId, variants] of nextModels.entries()) {
          availableModels.set(baseId, variants);
        }
      } catch {
        // Ignore transient inventory failures cleanly and preserve previous availableModels
      }
    };

    const dispatchPlannedFallback = (sessionID, st, interruptActive = false) => {
      if (!st || !st.pending || st.cancelled || disposed) return;
      if (st.dispatch) {
        st.dispatchQueued = true;
        return;
      }
      st.dispatchQueued = false;

      const planned = st.pending;
      st.dispatch = (async () => {
        // Publish st.dispatch even when an SDK call throws synchronously.
        await Promise.resolve();
        try {
          if (interruptActive && ctx.session && typeof ctx.session.interrupt === "function") {
            st.expectedInterrupts++;
            try {
              const intr = await ctx.session.interrupt(
                { sessionID, resume: false },
                { signal: controller.signal }
              );
              if (intr && !intr.interrupted) {
                st.expectedInterrupts = Math.max(0, st.expectedInterrupts - 1);
              }
            } catch {
              st.expectedInterrupts = Math.max(0, st.expectedInterrupts - 1);
            }
          }

          if (ctx.session && typeof ctx.session.wait === "function") {
            await ctx.session.wait({ sessionID }, { signal: controller.signal });
          }
          if (disposed || st.cancelled || st.pending !== planned) return;

          const nowMs = Date.now();
          try {
            syncDiskCooldowns(nowMs);
          } catch (err) {
            st.pending = null;
            st.awaitingExecution = false;
            st.awaitingExecutionUntilMs = 0;
            st.recoveryFailed = true;
            appendAutoLog(configRoot, {
              event: "cooldown_persistence_error",
              phase: "dispatch",
              sessionID,
              code: err && err.code ? err.code : "COOLDOWN_STATE_CORRUPT",
              error: err && err.message ? err.message : String(err),
            });
            return;
          }
          let dispatchStateCfg;
          try {
            dispatchStateCfg = readFactoryState(configRoot, projectDir);
          } catch (admErr) {
            st.pending = null;
            st.awaitingExecution = false;
            st.awaitingExecutionUntilMs = 0;
            st.recoveryFailed = true;
            sessionSelectedKeys.delete(sessionID);
            appendAutoLog(configRoot, {
              event: "route_admission_blocked",
              phase: "fallback_dispatch",
              sessionID,
              agent: st.agent,
              code: (admErr && admErr.code) || "ALLOWLIST_INVALID",
              reason: admErr && admErr.message ? admErr.message : String(admErr),
            });
            return;
          }
          if (isSessionRecoveryCapExceeded(st, dispatchStateCfg.fallbackConfig, sessionID, configRoot)) {
            st.pending = null;
            st.awaitingExecution = false;
            st.awaitingExecutionUntilMs = 0;
            st.recoveryFailed = true;
            return;
          }
          let dispatchKeyPools = buildSafeKeyPoolMap(dispatchStateCfg.allowlist);
          const plannedCooldownOpts = planned.selectedKeyId ? { keyId: planned.selectedKeyId } : {};
          const plannedPoolForProv = planned.selectedKeyId ? dispatchKeyPools.get(planned.providerID) || [] : [];
          const plannedKeyRemoved = Boolean(
            planned.selectedKeyId && !plannedPoolForProv.some((entry) => entry && entry.keyId === planned.selectedKeyId)
          );
          if (planned.replan || plannedKeyRemoved || isModelInActiveCooldown(planned.baseId, cooldownMap, nowMs, plannedCooldownOpts)) {
            const { allowlist, fallbackConfig, activePreset } = dispatchStateCfg;
            if (!st.fallbackStartedAtMs) st.fallbackStartedAtMs = nowMs;
            const replan = planUnifiedFallback({
              currentModel: st.currentModel || planned.failedModel,
              agent: st.agent,
              fallbackConfig,
              cooldownMap,
              availableModels: availableModels.size > 0 ? availableModels : null,
              nowMs,
              attemptCount: st.attemptCount,
              triedBaseIds: st.triedBaseIds,
              elapsedFallbackMs: Math.max(0, nowMs - st.fallbackStartedAtMs),
              allowlist,
              activePreset,
              env: getSessionEnv(sessionID),
              keyPoolByProvider: dispatchKeyPools,
              keyCursorByProvider: providerKeyCursor,
              excludeFamilies: getExcludedFamiliesForSession(sessionID, st.agent),
            });
            if (!replan.success) {
              st.pending = null;
              st.awaitingExecution = false;
              st.awaitingExecutionUntilMs = 0;
              st.recoveryFailed = true;
              appendAutoLog(configRoot, {
                event: replan.reason || "fallback_exhausted",
                sessionID,
                agent: st.agent,
                from: st.currentModel,
                cooledCount: replan.cooledCount,
                retryAfterMs: replan.retryAfterMs,
                error: replan.error,
              });
              return;
            }
            st.pending = replan;
          }

          const chosen = st.pending;
          const fallbackVariant =
            !chosen.variant && mapAgentToRole(st.agent) === "executor"
              ? resolveSafeVariant("medium", availableModels.get(chosen.baseId))
              : undefined;
          const effectiveVariant = chosen.variant || fallbackVariant || undefined;
          const effectiveModel = effectiveVariant ? `${chosen.baseId}#${effectiveVariant}` : chosen.baseId;
          const nextAttempt = st.attemptCount + 1;
          const keySuffix = chosen.selectedKeyId ? `:key=${chosen.selectedKeyId}` : "";
          const dispatchKey = `${nextAttempt}:${chosen.failedModel || ""}->${effectiveModel}${keySuffix}`;
          const globalDispatchKey = `${sessionID}::${dispatchKey}`;
          const attemptDispatchKey = `${sessionID}::attempt:${nextAttempt}:${chosen.failedModel || ""}`;
          const nowDispatchMs = Date.now();
          const prevGlobalDispatch = recentDispatches.get(globalDispatchKey);
          const prevAttemptDispatch = recentDispatches.get(attemptDispatchKey);
          if (
            st.lastDispatchKey === dispatchKey ||
            (prevGlobalDispatch && nowDispatchMs - prevGlobalDispatch < 10000) ||
            (prevAttemptDispatch && nowDispatchMs - prevAttemptDispatch < 10000)
          ) {
            st.pending = null;
            return;
          }
          recentDispatches.set(globalDispatchKey, nowDispatchMs);
          recentDispatches.set(attemptDispatchKey, nowDispatchMs);
          if (recentDispatches.size > 128) {
            for (const [k, ts] of recentDispatches.entries()) {
              if (!ts || nowDispatchMs - ts > 60000) recentDispatches.delete(k);
            }
          }

          const targetObj = effectiveVariant
            ? { providerID: chosen.providerID, id: chosen.id, variant: effectiveVariant }
            : { providerID: chosen.providerID, id: chosen.id };

          const queueProviderFailure = (err, failedSwitch) => {
            const cfg = dispatchStateCfg.fallbackConfig;
            if (disposed || st.cancelled || err instanceof AdmissionBlockedError ||
                !isRetryableFallbackError(err, cfg.retry_on_errors, cfg.retryable_error_patterns)) return;
            recordCooldownDeduplicated({ sessionID, agent: st.agent, target: chosen.baseId,
              errorObj: err, defaultCooldownMs: dispatchStateCfg.cooldownMs, nowMs: Date.now(),
              keyId: chosen.selectedKeyId });
            st.triedBaseIds.add(chosen.baseId);
            if (failedSwitch) st.attemptCount++;
            st.pending = { ...chosen, replan: true };
            st.recoveryFailed = false;
            st.dispatchQueued = true;
          };
          const poolLen = (dispatchKeyPools.get(chosen.providerID) || []).length;
          let switchRes;
          try {
            switchRes = await safeSwitchModel({
              sessionID,
              model: targetObj,
              phase: "fallback_dispatch",
              isPrimary: false,
              selectedKey: chosen.selectedKeyId
                ? {
                    keyId: chosen.selectedKeyId,
                    keyIndex: chosen.selectedKeyIndex,
                    poolLen: chosen.selectedKeyPoolLen || poolLen,
                    advanceCursor: chosen.advanceCursor !== false,
                  }
                : null,
              clearKeyIfUnpooled: chosen.selectedKeyId ? false : "always",
              signal: controller.signal,
              throwOnBlock: false,
            });
          } catch (err) {
            recentDispatches.delete(globalDispatchKey);
            recentDispatches.delete(attemptDispatchKey);
            st.pending = null;
            st.awaitingExecution = false;
            st.awaitingExecutionUntilMs = 0;
            st.recoveryFailed = true;
            appendAutoLog(configRoot, {
              event: "fallback_switch_failed",
              sessionID,
              agent: st.agent,
              provider: chosen.providerID,
              from: chosen.failedModel,
              model: effectiveModel,
              error: err && err.message ? err.message : String(err),
            });
            queueProviderFailure(err, true);
            return;
          }
          if (!switchRes || !switchRes.switched) {
            recentDispatches.delete(globalDispatchKey);
            recentDispatches.delete(attemptDispatchKey);
            st.pending = null;
            st.awaitingExecution = false;
            st.awaitingExecutionUntilMs = 0;
            st.recoveryFailed = true;
            if (switchRes?.code === "MODEL_NOT_IN_CATALOG" && !disposed && !st.cancelled) {
              st.triedBaseIds.add(chosen.baseId);
              st.attemptCount++;
              st.pending = { ...chosen, replan: true };
              st.recoveryFailed = false;
              st.dispatchQueued = true;
            }
            return;
          }
          if (disposed || st.cancelled) return;

          st.lastDispatchKey = dispatchKey;
          st.attemptCount++;
          st.totalRecoveryDispatches++;
          const failedRef = chosen.failedModel || st.currentModel;
          if (failedRef && !chosen.sameModelKeyRetry) {
            try {
              st.triedBaseIds.add(parseModelRef(failedRef).baseId);
            } catch {}
          }
          st.currentModel = effectiveModel;
          if (autoSessions.has(sessionID) && chosen.baseId) {
            autoSessions.set(sessionID, chosen.baseId);
          }
          st.watchdogBudget = null;
          recordRoleFamily(sessionID, st.agent, chosen.baseId, dispatchStateCfg.allowlist);
          st.pending = null;
          st.active = false;
          st.awaitingExecution = true;
          st.awaitingExecutionUntilMs = Date.now() + 15000;
          st.recoveryFailed = false;

          if (ctx.session && typeof ctx.session.prompt === "function") {
            try {
              await ctx.session.prompt(
                {
                  sessionID,
                  text: FALLBACK_CONTINUATION_PROMPT,
                  resume: true,
                  metadata: { [PLUGIN_ID]: true },
                },
                { signal: controller.signal }
              );
            } catch (err) {
              st.awaitingExecution = false;
              st.awaitingExecutionUntilMs = 0;
              st.recoveryFailed = true;
              appendAutoLog(configRoot, {
                event: "fallback_prompt_failed",
                sessionID,
                agent: st.agent,
                model: effectiveModel,
                error: err && err.message ? err.message : String(err),
              });
              queueProviderFailure(err, false);
              return;
            }
          }

          appendAutoLog(configRoot, {
            event: "fallback_dispatched",
            sessionID,
            agent: st.agent,
            provider: chosen.providerID,
            from: chosen.failedModel,
            model: effectiveModel,
            attempt: st.attemptCount,
            ...(chosen.selectedKeyId ? { keyId: chosen.selectedKeyId } : {}),
            ...(chosen.sameModelKeyRetry ? { sameModelKeyRetry: true } : {}),
          });
        } catch (err) {
          st.pending = null;
          st.recoveryFailed = true;
          appendAutoLog(configRoot, {
            event: "fallback_dispatch_error",
            sessionID,
            error: err && err.message ? err.message : String(err),
          });
        } finally {
          st.dispatch = null;
          if (st.dispatchQueued && st.pending && !st.cancelled && !disposed) {
            void dispatchPlannedFallback(sessionID, st);
          } else if (st.recoveryFailed === true) {
            releaseBackgroundSessionOnFailure(sessionID);
          }
        }
      })();
      return st.dispatch;
    };

    const armFirstTokenTimer = (sessionID, st) => {
      clearSessionTimer(st);
      if (disposed || st.cancelled) return;
      let timeoutMs = DEFAULT_TIMEOUT_SECONDS * 1000;
      try {
        const stateCfg = readFactoryState(configRoot, projectDir);
        timeoutMs = resolveRoleTimeoutMs(stateCfg.fallbackConfig, st.agent, stateCfg.timeoutMs);
      } catch {}
      if (timeoutMs <= 0) return;

      st.timer = setTimeout(() => {
        if (disposed || st.cancelled || !st.active) return;
        const nowMs = Date.now();
        try {
          syncDiskCooldowns(nowMs);
        } catch (err) {
          st.pending = null;
          st.recoveryFailed = true;
          appendAutoLog(configRoot, {
            event: "cooldown_persistence_error",
            phase: "timeout",
            sessionID,
            code: err && err.code ? err.code : "COOLDOWN_STATE_CORRUPT",
            error: err && err.message ? err.message : String(err),
          });
          return;
        }
        let stateCfg;
        try {
          stateCfg = readFactoryState(configRoot, projectDir);
        } catch {
          return;
        }
        if (stateCfg.fallbackConfig.enabled === false) return;
        if (isSessionRecoveryCapExceeded(st, stateCfg.fallbackConfig, sessionID, configRoot)) {
          return;
        }

        const activeKeyRaw = sessionSelectedKeys.get(sessionID);
        let curProvForTimeout = "";
        try {
          curProvForTimeout = st.currentModel ? parseModelRef(st.currentModel).providerID : "";
        } catch {}
        const activeKey =
          activeKeyRaw &&
          activeKeyRaw.providerID &&
          curProvForTimeout &&
          activeKeyRaw.providerID.toLowerCase() === curProvForTimeout.toLowerCase()
            ? activeKeyRaw
            : null;
        if (st.currentModel) {
          try {
            st.triedBaseIds.add(parseModelRef(st.currentModel).baseId);
            recordCooldownDeduplicated({
              sessionID,
              agent: st.agent,
              target: st.currentModel,
              forceDurationMs: stateCfg.cooldownMs,
              nowMs,
              reason: "first_token_timeout",
              keyId: activeKey && activeKey.keyId ? activeKey.keyId : null,
            });
          } catch {}
        }

        if (!st.fallbackStartedAtMs) st.fallbackStartedAtMs = nowMs;
        const timeoutKeyPools = buildSafeKeyPoolMap(stateCfg.allowlist);
        const plan = planUnifiedFallback({
          currentModel: st.currentModel,
          agent: st.agent,
          fallbackConfig: stateCfg.fallbackConfig,
          cooldownMap,
          availableModels: availableModels.size > 0 ? availableModels : null,
          nowMs,
          attemptCount: st.attemptCount,
          triedBaseIds: st.triedBaseIds,
          elapsedFallbackMs: Math.max(0, nowMs - st.fallbackStartedAtMs),
          allowlist: stateCfg.allowlist,
          activePreset: stateCfg.activePreset,
          env: getSessionEnv(sessionID),
          keyPoolByProvider: timeoutKeyPools,
          keyCursorByProvider: providerKeyCursor,
          excludeFamilies: getExcludedFamiliesForSession(sessionID, st.agent),
        });

        if (plan.success) {
          st.pending = plan;
          dispatchPlannedFallback(sessionID, st, true);
        } else {
          appendAutoLog(configRoot, {
            event: plan.reason || "fallback_exhausted",
            sessionID,
            agent: st.agent,
            from: st.currentModel,
            cooledCount: plan.cooledCount,
            retryAfterMs: plan.retryAfterMs,
            error: plan.error,
          });
        }
      }, timeoutMs);
      st.timer.unref?.();
    };

    const restoreAutoBadgeIfSticky = (sessionID, retried = false) => {
      if (disposed || !sessionID || !autoSessions.has(sessionID)) return;
      if (childToParentSession.has(sessionID)) return;
      if (hasActiveBackgroundChildren(sessionID)) return;
      const nowMs = Date.now();
      const activeSt = fallbackSessions.get(sessionID);
      if (activeSt && activeSt.awaitingExecution && nowMs >= (activeSt.awaitingExecutionUntilMs || 0)) {
        activeSt.awaitingExecution = false;
        activeSt.awaitingExecutionUntilMs = 0;
      }
      if (activeSt && (activeSt.dispatch || activeSt.pending || activeSt.awaitingExecution)) return;
      const prevRestoreTs = recentAutoRestores.get(sessionID) || 0;
      if (nowMs - prevRestoreTs < 500) return;
      if (ctx.session && typeof ctx.session.switchModel === "function") {
        const autoBase = `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
        const prevTarget = autoSessions.get(sessionID);
        if (prevTarget && prevTarget !== autoBase) {
          autoPendingRestoreFrom.set(sessionID, prevTarget);
        }
        recentAutoRestores.set(sessionID, nowMs);
        pruneSharedSwitchMap(recentAutoRestores, nowMs);
        pluginInitiatedSwitches.set(sessionID, { targetBaseId: autoBase, ts: nowMs });
        pruneSharedSwitchMap(pluginInitiatedSwitches, nowMs);
        const restore = async () => {
          try {
            await ctx.session.switchModel({
              sessionID,
              model: { providerID: AUTO_PROVIDER_ID, id: AUTO_MODEL_ID },
            });
            if (!disposed && autoSessions.get(sessionID) === prevTarget &&
                recentAutoRestores.get(sessionID) === nowMs) autoSessions.set(sessionID, autoBase);
          } catch {
            if (disposed || recentAutoRestores.get(sessionID) !== nowMs) return;
            recentAutoRestores.delete(sessionID);
            autoPendingRestoreFrom.delete(sessionID);
            appendAutoLog(configRoot, { event: "auto_restore_failed", sessionID });
            if (!retried && prevTarget && autoSessions.get(sessionID) === prevTarget) {
              setTimeout(() => {
                if (!fallbackSessions.get(sessionID)?.active && autoSessions.get(sessionID) === prevTarget)
                  restoreAutoBadgeIfSticky(sessionID, true);
              }, 600).unref?.();
            }
          }
        };
        void restore();
      }
    };

    if (ctx.provider && typeof ctx.provider.transform === "function") {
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
          const isZeroCostModel = (m) =>
            Boolean(
              m &&
                Array.isArray(m.cost) &&
                (m.cost.length === 0 ||
                  m.cost.every((c) => c && Number(c.input) === 0 && Number(c.output) === 0))
            );
          const existing = Array.from(oc.models.values()).filter((m) => m.id !== AUTO_MODEL_ID);
          const sample =
            oc.models.get("deepseek-v4.1-flash-free") ||
            existing.find((m) => m.id.endsWith("-free") && isZeroCostModel(m)) ||
            existing[0];
          if (!sample) return;

          const zeroCost =
            Array.isArray(sample.cost) && sample.cost.length > 0 && isZeroCostModel(sample)
              ? sample.cost.map((c) => ({
                  ...c,
                  ...(c.cache && typeof c.cache === "object" ? { cache: { ...c.cache } } : {}),
                }))
              : [{ input: 0, output: 0, cache: { read: 0, write: 0 } }];

          const autoModel = {
            ...sample,
            id: AUTO_MODEL_ID,
            modelID: AUTO_MODEL_ID,
            providerID: AUTO_PROVIDER_ID,
            name: "Auto (Free Factory - Best per Role & Effort)",
            cost: zeroCost,
            enabled: true,
            status: "active",
            variants: Array.isArray(sample.variants) ? [...sample.variants] : [],
          };
          editor.models.set(AUTO_PROVIDER_ID, [autoModel, ...existing]);
        })
      );
    }

    registrations.push(
      await ctx.session.hook("retry", (input) => {
        if (disposed) return;
        try {
          const nowMs = Date.now();
          syncDiskCooldowns(nowMs);
          const stateCfg = readFactoryState(configRoot, projectDir);
          const { allowlist, activePreset, fallbackConfig, cooldownMs } = stateCfg;

          const curModelStr = input && input.model ? formatModelRef(input.model) : "";
          let curBase = "";
          try { curBase = parseModelRef(curModelStr).baseId; } catch {}
          const activeKey = input && input.sessionID ? sessionSelectedKeys.get(input.sessionID) : null;
          const activeKeyId =
            activeKey &&
            activeKey.providerID &&
            input &&
            input.model &&
            input.model.providerID &&
            activeKey.providerID.toLowerCase() === String(input.model.providerID).toLowerCase()
              ? activeKey.keyId
              : null;

          const retryable = isRetryableFallbackError(
            input && input.error ? input.error : "",
            fallbackConfig.retry_on_errors,
            fallbackConfig.retryable_error_patterns
          );
          const existing = fallbackSessions.get(input?.sessionID);
          if (existing?.cancelled) return;
          const summarizing = (input?.kind || existing?.requestKind) === "compaction" || input?.agent === "compaction";
          if (!retryable) {
            return;
          }

          recordCooldownDeduplicated({
            sessionID: input && input.sessionID,
            agent: (input && input.agent) || "",
            target: curBase,
            errorObj: input && input.error ? input.error : "",
            defaultCooldownMs: cooldownMs,
            nowMs,
            keyId: activeKeyId,
          });

          if (isProjectFallbackDisabled(projectDir) || fallbackConfig.enabled === false) {
            return;
          }
          if (!input || !input.sessionID) return;

          const st = getSessionState(input.sessionID,
            (summarizing ? existing?.agent : input.agent) || existing?.agent || "build",
            summarizing ? existing?.currentModel || curModelStr : curModelStr);
          if (summarizing) st.localCompactionPending = true;
          if (isSessionRecoveryCapExceeded(st, fallbackConfig, input.sessionID, configRoot)) {
            input.decision = { retry: false };
            return;
          }
          if (!st.fallbackStartedAtMs) st.fallbackStartedAtMs = nowMs;

          // Try healthy sibling key on the SAME model before abandoning it
          const siblingPlan = trySiblingKeyRetry({
            sessionID: input.sessionID,
            curBase,
            errorObj: input && input.error ? input.error : "",
            allowlist,
            nowMs,
          });
          if (siblingPlan) {
            const sibAdm = validateRuntimeModelAdmission(siblingPlan.baseId, {
              allowlist,
              activePreset,
              env: getSessionEnv(input.sessionID),
              isPrimary: false,
              availableModels: availableModels.size > 0 ? availableModels : null,
            });
            if (sibAdm.valid) {
              clearSessionTimer(st);
              st.pending = siblingPlan;
              input.decision = { retry: false };
              return;
            }
          }

          if (curBase) st.triedBaseIds.add(curBase);
          const retryKeyPools = buildSafeKeyPoolMap(allowlist);
          const plan = planUnifiedFallback({
            currentModel: curModelStr || curBase,
            agent: st.agent,
            fallbackConfig,
            cooldownMap,
            availableModels: availableModels.size > 0 ? availableModels : null,
            nowMs,
            attemptCount: st.attemptCount,
            triedBaseIds: st.triedBaseIds,
            elapsedFallbackMs: Math.max(0, nowMs - st.fallbackStartedAtMs),
            allowlist,
            activePreset,
            env: getSessionEnv(input.sessionID),
            keyPoolByProvider: retryKeyPools,
            keyCursorByProvider: providerKeyCursor,
            excludeFamilies: getExcludedFamiliesForSession(input.sessionID, st.agent),
          });

          if (plan.success) {
            clearSessionTimer(st);
            st.pending = plan;
            input.decision = { retry: false };
          } else {
            clearSessionTimer(st);
            st.pending = null;
            st.recoveryFailed = true;
            input.decision = { retry: false };
            appendAutoLog(configRoot, {
              event: plan.reason || "fallback_exhausted",
              sessionID: input.sessionID,
              agent: st.agent,
              from: curModelStr || curBase,
              cooledCount: plan.cooledCount,
              retryAfterMs: plan.retryAfterMs,
              earliestCandidate: plan.earliestCandidate,
              error: plan.error,
            });
          }
        } catch (err) {
          if (err && (err.name === "CooldownPersistenceError" || err instanceof AdmissionBlockedError)) {
            if (input && typeof input === "object") {
              input.decision = { retry: false };
            }
            appendAutoLog(configRoot, {
              event: err instanceof AdmissionBlockedError ? "route_admission_blocked" : "cooldown_persistence_error",
              phase: "retry",
              sessionID: input && input.sessionID,
              code: err.code,
              error: err.message,
            });
            return;
          }
          // Non-persistence internal errors must not crash host retry loop
        }
      })
    );

    registrations.push(
      await ctx.session.hook("prompt", async (input) => {
        if (disposed) return;
        if (input && input.metadata && input.metadata[PLUGIN_ID]) {
          return;
        }

        const bgErr = parseBackgroundSubagentError(input && input.prompt, input && input.metadata);
        if (bgErr && bgErr.childID) {
          let childSt = fallbackSessions.get(bgErr.childID);
          if (!isChildRecovering(childSt) && !(childSt && (childSt.cancelled || childSt.recoveryFailed))) {
            let canWaitForFallback = false;
            try {
              const stateCfg = readFactoryState(configRoot, projectDir);
              if (!isProjectFallbackDisabled(projectDir) && stateCfg.fallbackConfig.enabled !== false) {
                canWaitForFallback = isRetryableFallbackError(
                  bgErr.errorBody,
                  stateCfg.fallbackConfig.retry_on_errors,
                  stateCfg.fallbackConfig.retryable_error_patterns
                );
              }
            } catch {}
            if (canWaitForFallback) {
              for (let w = 0; w < 8 && !disposed; w++) {
                await new Promise((r) => setTimeout(r, 25));
                childSt = fallbackSessions.get(bgErr.childID);
                if (isChildRecovering(childSt) || (childSt && (childSt.cancelled || childSt.recoveryFailed))) {
                  break;
                }
              }
            }
          }
          childSt = fallbackSessions.get(bgErr.childID);
          if (isChildRecovering(childSt)) {
            const notice = buildRecoveredBackgroundNotice(bgErr.childID, childSt, bgErr.description);
            mutatePromptWithNotice(input, notice);
            appendAutoLog(configRoot, {
              event: "subagent_error_intercepted",
              sessionID: input && input.sessionID,
              childSessionID: bgErr.childID,
              target: (childSt.pending && childSt.pending.newModel) || childSt.currentModel,
              attempt: Math.max(1, Number(childSt.attemptCount) || 1),
            });
          }
        }

        let curBase = "";
        try {
          const { text: promptRawText } = extractPromptText(input && input.prompt);
          if (input && input.sessionID && promptRawText) {
            const pHint = extractSessionContextHint({
              toolName: "prompt",
              input: { prompt: promptRawText },
              launchDir: projectDir || process.cwd(),
            });
            if (pHint.deliverableRoot || pHint.workSlug) {
              const prevBind = sessionBindings.get(input.sessionID) || {};
              sessionBindings.set(input.sessionID, {
                workSlug: pHint.workSlug || prevBind.workSlug || null,
                activeRoot: pHint.deliverableRoot || prevBind.activeRoot || null,
              });
            }
          }
          // Opt-in per-session /private toggle (normal sessions stay on all admitted $0 providers)
          if (input && input.sessionID && typeof promptRawText === "string") {
            const trimmedCmd = promptRawText.trim();
            // Safe user-initiated /stop handler: cancel children, release executor leases, clear timers, keep artifacts intact.
            const isStopCmd =
              /^\/stop(?:\s|$)/i.test(trimmedCmd) ||
              /^#\s+`?\/stop`?\s+[\u2014-]\s+Safe Workflow Stop/i.test(trimmedCmd);
            if (isStopCmd) {
              const parentSid = input.sessionID;
              const affectedChildren = new Set();
              for (const [cid, pSid] of childToParentSession.entries()) {
                if (pSid === parentSid) affectedChildren.add(cid);
              }
              for (const [cid, entry] of activeBackgroundChildren.entries()) {
                if (entry && entry.parentSessionID === parentSid) affectedChildren.add(cid);
              }
              const cancelledReadOnly = await cancelReadOnlyChildrenForParent(parentSid, "user_stop");
              const matchingLeases = [];
              const seenLeaseIds = new Set();
              for (const [cid, lease] of backgroundExecutorLeases.entries()) {
                if (!lease || seenLeaseIds.has(lease.leaseId)) continue;
                if (lease.parentSessionID === parentSid || lease.sessionID === parentSid || affectedChildren.has(cid)) {
                  seenLeaseIds.add(lease.leaseId);
                  matchingLeases.push({ cid, lease });
                }
              }
              const activeLease = executorGuard.getActiveLease();
              if (
                activeLease &&
                !seenLeaseIds.has(activeLease.leaseId) &&
                (activeLease.parentSessionID === parentSid ||
                  activeLease.sessionID === parentSid ||
                  affectedChildren.has(activeLease.childSessionID))
              ) {
                seenLeaseIds.add(activeLease.leaseId);
                matchingLeases.push({ cid: activeLease.childSessionID || "", lease: activeLease });
              }
              let cancelledExecutors = 0;
              for (const { cid, lease } of matchingLeases) {
                const targetChild = cid || lease.childSessionID || "";
                if (targetChild) affectedChildren.add(targetChild);
                if (targetChild && ctx.session && typeof ctx.session.interrupt === "function") {
                  try {
                    await ctx.session.interrupt({ sessionID: targetChild, resume: false }, { signal: controller.signal });
                  } catch {}
                }
                await finalizeLease(lease, targetChild ? [targetChild] : [], "interrupted");
                cancelledExecutors++;
              }
              if (executorLockPath && fs.existsSync(executorLockPath)) {
                try {
                  const disk = JSON.parse(fs.readFileSync(executorLockPath, "utf8"));
                  if (
                    disk &&
                    typeof disk === "object" &&
                    (disk.parentSessionID === parentSid || disk.sessionID === parentSid)
                  ) {
                    const diskChild = typeof disk.childSessionID === "string" ? disk.childSessionID.trim() : "";
                    if (diskChild) {
                      affectedChildren.add(diskChild);
                      if (ctx.session && typeof ctx.session.interrupt === "function") {
                        try {
                          await ctx.session.interrupt(
                            { sessionID: diskChild, resume: false },
                            { signal: controller.signal }
                          );
                        } catch {}
                      }
                    }
                    const diskPid = Number(disk.pid);
                    if (diskPid === process.pid || !Number.isInteger(diskPid) || !isPidAlive(diskPid)) {
                      fs.unlinkSync(executorLockPath);
                      cancelledExecutors++;
                    }
                  }
                } catch {}
              }
              for (const cid of affectedChildren) {
                activeBackgroundChildren.delete(cid);
                const cSt = fallbackSessions.get(cid);
                if (cSt) {
                  clearSessionTimer(cSt);
                  cSt.pending = null;
                  cSt.active = false;
                  cSt.cancelled = true;
                  cSt.awaitingExecution = false;
                  cSt.awaitingExecutionUntilMs = 0;
                }
              }
              for (const pending of pendingSubagentSpawns.values()) {
                if (pending && pending.parentSessionID === parentSid) {
                  pending.cancelled = true;
                }
              }
              const pSt = fallbackSessions.get(parentSid);
              if (pSt) {
                clearSessionTimer(pSt);
                pSt.pending = null;
                pSt.active = false;
                pSt.cancelled = true;
                pSt.awaitingExecution = false;
                pSt.awaitingExecutionUntilMs = 0;
              }
              appendAutoLog(configRoot, {
                event: "workflow_stopped_by_user",
                sessionID: parentSid,
                cancelledReadOnly,
                cancelledExecutors,
                affectedChildren: affectedChildren.size,
              });
            }
            // Opt-in per-session /private toggle (normal sessions stay on all admitted $0 providers)
            const isExpandedPrivateCmd = /^#\s+`?\/private`?\s+[\u2014-]\s+Per-Session Privacy Mode/i.test(trimmedCmd);
            if (isExpandedPrivateCmd) {
              const reqMatch = trimmedCmd.match(/Mode request:\s*`?([^\r\n`]*)`?/i);
              const reqArg = reqMatch ? String(reqMatch[1] || "").trim() : "";
              if (/^off$/i.test(reqArg)) {
                setSessionPrivacy(input.sessionID, false);
                appendAutoLog(configRoot, {
                  event: "privacy_mode_toggled",
                  sessionID: input.sessionID,
                  enabled: false,
                  source: "slash_private_off",
                });
              } else if (/^status$/i.test(reqArg)) {
                // Status query leaves current session privacy state unchanged
              } else {
                setSessionPrivacy(input.sessionID, true);
                appendAutoLog(configRoot, {
                  event: "privacy_mode_toggled",
                  sessionID: input.sessionID,
                  enabled: true,
                  source: "slash_private",
                });
              }
            } else if (/^\/private\s+off$/i.test(trimmedCmd)) {
              setSessionPrivacy(input.sessionID, false);
              appendAutoLog(configRoot, {
                event: "privacy_mode_toggled",
                sessionID: input.sessionID,
                enabled: false,
                source: "slash_private_off",
              });
            } else if (/^\/private\s+status$/i.test(trimmedCmd)) {
              // Status query leaves current session privacy state unchanged
            } else if (/^\/private(?:\s+on)?(?:\s|$)/i.test(trimmedCmd)) {
              setSessionPrivacy(input.sessionID, true);
              appendAutoLog(configRoot, {
                event: "privacy_mode_toggled",
                sessionID: input.sessionID,
                enabled: true,
                source: "slash_private",
              });
            }
          }
          if (hasImageAttachment(input.prompt)) imageSessions.add(input.sessionID);
          else imageSessions.delete(input.sessionID);
          const promptEnv = getSessionEnv(input && input.sessionID);
          const nowMs = Date.now();
          syncDiskCooldowns(nowMs);

          const session = await ctx.session.get({ sessionID: input.sessionID });
          const curModel = session && session.model ? session.model : null;
          curBase =
            curModel && curModel.providerID && curModel.id
              ? `${curModel.providerID}/${curModel.id}`
              : "";

          const cdPrefix = `${input.sessionID}::`;
          for (const key of [...recentCooldownRecords.keys()]) {
            if (key.startsWith(cdPrefix)) recentCooldownRecords.delete(key);
          }

          const st = fallbackSessions.get(input.sessionID);
          if (st) {
            clearSessionTimer(st);
            st.cancelled = false;
            st.pending = null;
            st.attemptCount = 0;
            st.localCompactionResumed = false;
            st.totalRecoveryDispatches = 0;
            st.triedBaseIds.clear();
            st.recoveryFailed = false;
            st.lastDispatchKey = "";
            st.fallbackStartedAtMs = 0;
            st.stepStartedAtMs = 0;
            if (curModel) st.currentModel = formatModelRef(curModel);
            if (session && session.agent) st.agent = session.agent;
          }

          const isExplicitAuto = curBase === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
          const prevAutoTarget = autoSessions.get(input.sessionID);
          const isStickyAuto = Boolean(
            prevAutoTarget &&
              (curBase === prevAutoTarget ||
                (prevAutoTarget === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}` &&
                  autoPendingRestoreFrom.get(input.sessionID) === curBase))
          );
          const inheritedAuto = inheritedAutoChildren.get(input.sessionID);
          const isInheritedAuto = Boolean(inheritedAuto && !isExplicitAuto && !isStickyAuto);
          const isCooledPreempt =
            !isExplicitAuto &&
            !isStickyAuto &&
            !isInheritedAuto &&
            Boolean(curBase) &&
            !isProjectFallbackDisabled(projectDir) &&
            isModelInActiveCooldown(curBase, cooldownMap, nowMs);

          if (!isExplicitAuto && !isStickyAuto && !isInheritedAuto && !isCooledPreempt) {
            autoSessions.delete(input.sessionID);
            autoPendingRestoreFrom.delete(input.sessionID);
            if (curBase) {
              const curModelStrForAdm = curModel ? formatModelRef(curModel) : curBase;
              const admState = readFactoryState(configRoot, projectDir);
              const curAdm = validateRuntimeModelAdmission(curModelStrForAdm, {
                allowlist: admState.allowlist,
                activePreset: admState.activePreset,
                env: promptEnv,
                isPrimary: true,
                availableModels: availableModels.size > 0 ? availableModels : null,
              });
              if (!curAdm.valid) {
                if (curAdm.code !== "PRIVACY_MODE_BLOCKED" && curAdm.code !== "IMAGE_INPUT_REQUIRED") {
                  appendAutoLog(configRoot, {
                    event: "route_admission_blocked",
                    phase: "prompt_static",
                    sessionID: input.sessionID,
                    model: curModelStrForAdm,
                    code: curAdm.code,
                    error: curAdm.reason,
                  });
                  const admErr = new AdmissionBlockedError(curAdm.code, curAdm.reason, {
                    phase: "prompt_static",
                    model: curModelStrForAdm,
                  });
                  admErr.alreadyLogged = true;
                  throw admErr;
                }
                const activeAgentAdm = (session && session.agent) || "build";
                const { text: admText, fileCount: admFiles } = extractPromptText(input.prompt);
                const admKeyPools = buildSafeKeyPoolMap(admState.allowlist);
                let replacement;
                try {
                  replacement = selectOptimalRoute({
                    agent: activeAgentAdm,
                    promptText: admText,
                    fileCount: admFiles,
                    allowlist: admState.allowlist,
                    activePreset: admState.activePreset,
                    env: promptEnv,
                    availableModels: availableModels.size > 0 ? availableModels : null,
                    cooldownMap,
                    nowMs,
                    isPreempt: true,
                    excludeFamilies: getExcludedFamiliesForSession(input.sessionID, activeAgentAdm),
                    adaptiveMetrics: getCachedAdaptiveMetrics(nowMs),
                    dailyQuotaUsage: getCachedDailyQuota(admState.allowlist, nowMs),
                    keyPoolByProvider: admKeyPools,
                    keyCursorByProvider: providerKeyCursor,
                  });
                  emitQuotaPreemptWarnings(replacement, nowMs);
                } catch {
                  appendAutoLog(configRoot, {
                    event: "route_admission_blocked",
                    phase: "prompt_static",
                    sessionID: input.sessionID,
                    model: curModelStrForAdm,
                    code: curAdm.code,
                    error: curAdm.reason,
                  });
                  const admErr = new AdmissionBlockedError(curAdm.code, curAdm.reason, {
                    phase: "prompt_static",
                    model: curModelStrForAdm,
                  });
                  admErr.alreadyLogged = true;
                  throw admErr;
                }
                const repTarget = replacement.variant
                  ? { providerID: replacement.providerID, id: replacement.id, variant: replacement.variant }
                  : { providerID: replacement.providerID, id: replacement.id };
                const repPoolLen = (admKeyPools.get(replacement.providerID) || []).length;
                if (replacement.selectedKeyId && repPoolLen > 1 && Number.isFinite(Number(replacement.selectedKeyIndex))) {
                  providerKeyCursor.set(replacement.providerID, (Number(replacement.selectedKeyIndex) + 1) % repPoolLen);
                }
                await safeSwitchModel({
                  sessionID: input.sessionID,
                  model: repTarget,
                  phase: "admission_preempt",
                  isPrimary: true,
                  selectedKey: replacement.selectedKeyId
                    ? { keyId: replacement.selectedKeyId, keyIndex: replacement.selectedKeyIndex, poolLen: repPoolLen, advanceCursor: false }
                    : null,
                  clearKeyIfUnpooled: replacement.selectedKeyId ? false : "always",
                  throwOnBlock: true,
                });
                if (st) {
                  st.currentModel = replacement.variant ? `${replacement.baseId}#${replacement.variant}` : replacement.baseId;
                }
                recordRoleFamily(input.sessionID, activeAgentAdm, replacement.family || replacement.baseId, admState.allowlist);
                appendAutoLog(configRoot, {
                  event: "admission_preempt",
                  sessionID: input.sessionID,
                  agent: activeAgentAdm,
                  provider: replacement.providerID,
                  from: curModelStrForAdm,
                  target: replacement.variant ? `${replacement.baseId}#${replacement.variant}` : replacement.baseId,
                  reason: curAdm.code,
                });
                return;
              }
              recordRoleFamily(input.sessionID, (session && session.agent) || "", curBase, admState.allowlist);
            }
            const { text, fileCount } = extractPromptText(input.prompt);
            const staticAgent = (session && session.agent) || "";
            const supportedVariants = curBase ? availableModels.get(curBase) : null;
            const adaptive = resolveAdaptiveExecutorEffort({
              agent: staticAgent,
              promptText: text,
              fileCount,
              currentModel: curModel,
              supportedVariants,
              env: promptEnv,
            });
            if (adaptive.shouldSwitch && curModel && curModel.providerID && curModel.id) {
              // Fail-closed centralized admission check (blocks forbidden models, missing/corrupt allowlists, disallowed variants)
              await safeSwitchModel({
                sessionID: input.sessionID,
                model: {
                  providerID: curModel.providerID,
                  id: curModel.id,
                  variant: adaptive.desiredVariant,
                },
                phase: "adaptive_effort",
                isPrimary: true,
                clearKeyIfUnpooled: false,
                throwOnBlock: true,
              });
              if (st) {
                st.currentModel = `${curBase}#${adaptive.desiredVariant}`;
              }
              appendAutoLog(configRoot, {
                event: "adaptive_effort",
                sessionID: input.sessionID,
                agent: session.agent,
                mode: adaptive.mode,
                from: curModel ? formatModelRef(curModel) : curBase,
                target: `${curBase}#${adaptive.desiredVariant}`,
                reason: adaptive.reason,
              });
            }
            return;
          }

          const { allowlist, activePreset } = readFactoryState(configRoot, projectDir);
          const promptKeyPools = buildSafeKeyPoolMap(allowlist);
          const { text, fileCount } = extractPromptText(input.prompt);
          const activeAgent = (session && session.agent) || (inheritedAuto && inheritedAuto.agent) || "build";
          const adaptiveMetrics = getCachedAdaptiveMetrics(nowMs);
          const dailyQuotaUsage = getCachedDailyQuota(allowlist, nowMs);
          const skillPlan = recommendSkillsForDispatch({
            agentName: activeAgent,
            taskText: text,
            sessionID: input.sessionID,
            stage: "prompt_route",
            nowMs,
          });
          const route = selectOptimalRoute({
            agent: activeAgent,
            promptText: text,
            fileCount,
            allowlist,
            activePreset,
            env: promptEnv,
            availableModels: availableModels.size > 0 ? availableModels : null,
            cooldownMap,
            nowMs,
            isPreempt: isCooledPreempt,
            excludeFamilies: getExcludedFamiliesForSession(input.sessionID, activeAgent),
            adaptiveMetrics,
            dailyQuotaUsage,
            keyPoolByProvider: promptKeyPools,
            keyCursorByProvider: providerKeyCursor,
          });
          emitQuotaPreemptWarnings(route, nowMs);
          if (skillPlan && route && route.explanation) {
            route.explanation.recommendedSkills = skillPlan.recommended;
          }

          const target = route.variant
            ? { providerID: route.providerID, id: route.id, variant: route.variant }
            : { providerID: route.providerID, id: route.id };
          const poolLen = (promptKeyPools.get(route.providerID) || []).length;
          // Reserve round-robin cursor synchronously before awaiting switchModel so concurrent Promise.all calls spread across keys.
          // Session key binding itself remains strictly transactional inside safeSwitchModel (after switchModel resolves).
          if (route.selectedKeyId && poolLen > 1 && Number.isFinite(Number(route.selectedKeyIndex))) {
            providerKeyCursor.set(route.providerID, (Number(route.selectedKeyIndex) + 1) % poolLen);
          }
          recentAutoRestores.delete(input.sessionID);
          await safeSwitchModel({
            sessionID: input.sessionID,
            model: target,
            phase: "prompt_route",
            isPrimary: !isCooledPreempt,
            activePresetOverride:
              route.preset === "strict-free-no-copilot" && route.preset !== activePreset
                ? "strict-free-no-copilot"
                : null,
            selectedKey: route.selectedKeyId
              ? { keyId: route.selectedKeyId, keyIndex: route.selectedKeyIndex, poolLen, advanceCursor: false }
              : null,
            clearKeyIfUnpooled: route.selectedKeyId ? false : "always",
            throwOnBlock: true,
          });
          if (st) {
            st.currentModel = route.variant ? `${route.baseId}#${route.variant}` : route.baseId;
            st.watchdogBudget = null;
          }
          if (route.family || route.baseId) {
            recordRoleFamily(input.sessionID, route.role || activeAgent, route.family || route.baseId, allowlist);
          }

          if (isCooledPreempt) {
            appendAutoLog(configRoot, {
              event: "cooldown_preempt",
              sessionID: input.sessionID,
              agent: activeAgent,
              role: route.role,
              provider: route.providerID,
              from: curBase,
              target: route.variant ? `${route.baseId}#${route.variant}` : route.baseId,
              reason: "active_cooldown",
              preset: route.preset,
              ...(route.selectedKeyId ? { keyId: route.selectedKeyId } : {}),
              recommendedSkills: skillPlan ? skillPlan.recommended : [],
              explanation: route.explanation,
            });
          } else {
            autoSessions.set(input.sessionID, route.baseId);
            if (inheritedAuto) {
              inheritedAutoChildren.delete(input.sessionID);
            }
            appendAutoLog(configRoot, {
              event: isInheritedAuto ? "auto_route_inherited" : "auto_route",
              sessionID: input.sessionID,
              agent: activeAgent,
              role: route.role,
              provider: route.providerID,
              complexity: route.complexity,
              desiredEffort: route.desiredEffort,
              target: route.variant ? `${route.baseId}#${route.variant}` : route.baseId,
              score: route.score,
              preset: route.preset,
              ...(route.selectedKeyId ? { keyId: route.selectedKeyId } : {}),
              recommendedSkills: skillPlan ? skillPlan.recommended : [],
              explanation: route.explanation,
            });
          }
        } catch (err) {
          if (
            err &&
            (err.code === "NO_HEALTHY_ROUTE" ||
              err.name === "CooldownPersistenceError" ||
              err instanceof AdmissionBlockedError ||
              err.switchFailed === true)
          ) {
            if (!err.alreadyLogged) {
              appendAutoLog(configRoot, {
                event:
                  err.name === "CooldownPersistenceError"
                    ? "cooldown_persistence_error"
                    : err instanceof AdmissionBlockedError
                      ? "route_admission_blocked"
                      : "no_healthy_route",
                sessionID: input && input.sessionID,
                from: curBase,
                role: err.role,
                preset: err.preset,
                code: err.code,
                cooledCount: err.cooledCount,
                retryAfterMs: err.retryAfterMs,
                error: err.message,
              });
            }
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

    registrations.push(
      await ctx.session.hook("context", async (event) => {
        if (disposed || !event || !event.sessionID) return;
        if (Array.isArray(event.messages)) {
          for (const msg of event.messages) {
            if (!msg || typeof msg !== "object") continue;
            const scanStrings = [];
            if (typeof msg.content === "string") {
              scanStrings.push({ get: () => msg.content, set: (v) => { msg.content = v; } });
            } else if (Array.isArray(msg.content)) {
              for (const part of msg.content) {
                if (part && typeof part.text === "string") {
                  scanStrings.push({ get: () => part.text, set: (v) => { part.text = v; } });
                }
              }
            }
            if (Array.isArray(msg.parts)) {
              for (const part of msg.parts) {
                if (part && typeof part.text === "string") {
                  scanStrings.push({ get: () => part.text, set: (v) => { part.text = v; } });
                }
              }
            }
            if (typeof msg.text === "string") {
              scanStrings.push({ get: () => msg.text, set: (v) => { msg.text = v; } });
            }
            for (const slot of scanStrings) {
              const rawStr = slot.get();
              const parsedErr = parseBackgroundSubagentError(rawStr, msg.metadata);
              if (parsedErr && parsedErr.childID) {
                const cSt = fallbackSessions.get(parsedErr.childID);
                if (isChildRecovering(cSt)) {
                  slot.set(
                    replaceBackgroundResultText(
                      rawStr,
                      buildRecoveredBackgroundNotice(parsedErr.childID, cSt, parsedErr.description)
                    )
                  );
                }
              }
            }
          }
        }
        const existingSt = fallbackSessions.get(event.sessionID);
        const autoBase = `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
        let ctxModelBase = "";
        const rawCtxModel = event.model ? formatModelRef(event.model) : (existingSt && existingSt.currentModel) || "";
        if (rawCtxModel) {
          try {
            ctxModelBase = parseModelRef(rawCtxModel).baseId;
          } catch {}
        }
        const ctxInherited = inheritedAutoChildren.get(event.sessionID);
        let resolvedCtxModel = event.model ? formatModelRef(event.model) : "";
        const contextImage = event.messages?.some?.(hasImageAttachment);
        if (contextImage) imageSessions.add(event.sessionID);
        const needsReader = contextImage && !readFactoryState(configRoot, projectDir).allowlist.models[ctxModelBase]?.vision;
        if (ctxModelBase === autoBase || ctxInherited || needsReader) {
          const ctxNowMs = Date.now();
          syncDiskCooldowns(ctxNowMs);
          const ctxStateCfg = readFactoryState(configRoot, projectDir);
          const ctxAgent = event.agent || (ctxInherited && ctxInherited.agent) || (existingSt && existingSt.agent) || "build";
          const ctxEnv = getSessionEnv(event.sessionID);
          const ctxKeyPools = buildSafeKeyPoolMap(ctxStateCfg.allowlist);
          const ctxRoute = selectOptimalRoute({
            agent: ctxAgent,
            promptText: "",
            allowlist: ctxStateCfg.allowlist,
            activePreset: ctxStateCfg.activePreset,
            env: ctxEnv,
            availableModels: availableModels.size > 0 ? availableModels : null,
            cooldownMap,
            nowMs: ctxNowMs,
            excludeFamilies: getExcludedFamiliesForSession(event.sessionID, ctxAgent),
            adaptiveMetrics: getCachedAdaptiveMetrics(ctxNowMs),
            dailyQuotaUsage: getCachedDailyQuota(ctxStateCfg.allowlist, ctxNowMs),
            keyPoolByProvider: ctxKeyPools,
            keyCursorByProvider: providerKeyCursor,
          });
          emitQuotaPreemptWarnings(ctxRoute, ctxNowMs);
          const ctxTarget = ctxRoute.variant
            ? { providerID: ctxRoute.providerID, id: ctxRoute.id, variant: ctxRoute.variant }
            : { providerID: ctxRoute.providerID, id: ctxRoute.id };
          const ctxPoolLen = (ctxKeyPools.get(ctxRoute.providerID) || []).length;
          if (ctxRoute.selectedKeyId && ctxPoolLen > 1 && Number.isFinite(Number(ctxRoute.selectedKeyIndex))) {
            providerKeyCursor.set(ctxRoute.providerID, (Number(ctxRoute.selectedKeyIndex) + 1) % ctxPoolLen);
          }
          recentAutoRestores.delete(event.sessionID);
          await safeSwitchModel({
            sessionID: event.sessionID,
            model: ctxTarget,
            phase: "context_auto_resolve",
            isPrimary: true,
            activePresetOverride:
              ctxRoute.preset === "strict-free-no-copilot" && ctxRoute.preset !== ctxStateCfg.activePreset
                ? "strict-free-no-copilot"
                : null,
            selectedKey: ctxRoute.selectedKeyId
              ? { keyId: ctxRoute.selectedKeyId, keyIndex: ctxRoute.selectedKeyIndex, poolLen: ctxPoolLen, advanceCursor: false }
              : null,
            clearKeyIfUnpooled: ctxRoute.selectedKeyId ? false : "always",
            throwOnBlock: true,
          });
          autoSessions.set(event.sessionID, ctxRoute.baseId);
          if (ctxInherited) inheritedAutoChildren.delete(event.sessionID);
          recordRoleFamily(event.sessionID, ctxRoute.role || ctxAgent, ctxRoute.family || ctxRoute.baseId, ctxStateCfg.allowlist);
          event.model = typeof event.model === "string" ? ctxRoute.baseId : ctxTarget;
          resolvedCtxModel = ctxRoute.variant ? `${ctxRoute.baseId}#${ctxRoute.variant}` : ctxRoute.baseId;
          appendAutoLog(configRoot, {
            event: "context_auto_resolved",
            sessionID: event.sessionID,
            agent: ctxAgent,
            role: ctxRoute.role,
            provider: ctxRoute.providerID,
            target: resolvedCtxModel,
          });
        }
        const st = getSessionState(
          event.sessionID,
          event.agent || "build",
          resolvedCtxModel
        );
        st.cancelled = false;
        st.active = true;
        st.awaitingExecution = false;
        st.awaitingExecutionUntilMs = 0;
        st.recoveryFailed = false;
        st.requestKind = "primary";
        armFirstTokenTimer(event.sessionID, st);
      })
    );

    registrations.push(
      await ctx.session.hook("model.request", (event) => {
        if (disposed || !event) return;
        const reqSid = event.sessionID || "";
        const { allowlist, activePreset } = readFactoryState(configRoot, projectDir);
        const stForReq = reqSid ? fallbackSessions.get(reqSid) : null;
        const stripAuthHeaders = () => {
          if (event.headers && typeof event.headers === "object") {
            delete event.headers.Authorization;
            delete event.headers.authorization;
          }
        };
        const explicitEventProvider =
          typeof event.providerID === "string" ? event.providerID.trim() : "";
        let explicitModelRef = "";
        let explicitModelProvider = "";
        if (event.model && typeof event.model === "string") {
          explicitModelRef = event.model.trim();
          if (explicitModelRef.includes("/")) {
            explicitModelProvider = explicitModelRef.split("/")[0].trim();
          }
        } else if (event.model && typeof event.model === "object") {
          const mProv =
            typeof event.model.providerID === "string" ? event.model.providerID.trim() : "";
          const mId = typeof event.model.id === "string" ? event.model.id.trim() : "";
          if (mProv && mId) {
            explicitModelProvider = mProv;
            explicitModelRef = formatModelRef({ providerID: mProv, id: mId });
          } else if (mProv) {
            explicitModelProvider = mProv;
          } else if (mId && mId.includes("/")) {
            explicitModelRef = mId;
            explicitModelProvider = mId.split("/")[0].trim();
          } else if (mId && explicitEventProvider) {
            explicitModelProvider = explicitEventProvider;
            explicitModelRef = formatModelRef({ providerID: explicitEventProvider, id: mId });
          }
        }

        if (
          explicitEventProvider &&
          explicitModelProvider &&
          explicitEventProvider.toLowerCase() !== explicitModelProvider.toLowerCase()
        ) {
          const reason = `model.request providerID '${explicitEventProvider}' conflicts with model provider '${explicitModelProvider}'`;
          stripAuthHeaders();
          appendAutoLog(configRoot, {
            event: "model_request_admission_blocked",
            phase: "model_request",
            sessionID: event.sessionID,
            provider: explicitEventProvider,
            model: explicitModelRef || explicitModelProvider,
            code: "MODEL_PROVIDER_MISMATCH",
            error: reason,
          });
          throw new AdmissionBlockedError("MODEL_PROVIDER_MISMATCH", reason, {
            phase: "model_request",
            provider: explicitEventProvider,
            model: explicitModelRef || explicitModelProvider,
          });
        }

        const effectiveProvider = explicitEventProvider || explicitModelProvider;
        if (!explicitModelRef && !effectiveProvider) {
          const reason = "model.request missing model and provider identity";
          stripAuthHeaders();
          appendAutoLog(configRoot, {
            event: "model_request_admission_blocked",
            phase: "model_request",
            sessionID: event.sessionID,
            code: "MISSING_MODEL_IDENTITY",
            error: reason,
          });
          throw new AdmissionBlockedError("MISSING_MODEL_IDENTITY", reason, {
            phase: "model_request",
          });
        }

        const reqEnv = getSessionEnv(event.sessionID);
        const autoBaseForReq = `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
        let explicitModelBase = "";
        if (explicitModelRef) {
          try {
            explicitModelBase = parseModelRef(explicitModelRef).baseId;
          } catch {}
        }
        if (explicitModelBase === autoBaseForReq) {
          const reqAgent =
            (typeof event.agent === "string" && event.agent.trim()) ||
            (stForReq && stForReq.agent) ||
            (inheritedAutoChildren.get(event.sessionID) && inheritedAutoChildren.get(event.sessionID).agent) ||
            "build";
          const reqKeyPools = buildSafeKeyPoolMap(allowlist);
          let resolvedRoute = null;
          let resolveErr = null;
          try {
            resolvedRoute = selectOptimalRoute({
              agent: reqAgent,
              promptText: "",
              allowlist,
              activePreset,
              env: reqEnv,
              availableModels: availableModels.size > 0 ? availableModels : null,
              cooldownMap,
              nowMs: Date.now(),
              excludeFamilies: getExcludedFamiliesForSession(event.sessionID, reqAgent),
              adaptiveMetrics: getCachedAdaptiveMetrics(Date.now()),
              dailyQuotaUsage: getCachedDailyQuota(allowlist, Date.now()),
              keyPoolByProvider: reqKeyPools,
              keyCursorByProvider: providerKeyCursor,
            });
            emitQuotaPreemptWarnings(resolvedRoute, Date.now());
          } catch (err) {
            resolveErr = err;
          }
          const resolvedAdm = resolvedRoute
            ? validateRuntimeModelAdmission(resolvedRoute.baseId, {
                allowlist,
                activePreset,
                env: reqEnv,
                isPrimary: false,
                availableModels: availableModels.size > 0 ? availableModels : null,
              })
            : {
                valid: false,
                code:
                  String(reqEnv.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true"
                    ? "PRIVACY_MODE_BLOCKED"
                    : (resolveErr && resolveErr.code) || "MODEL_NOT_ALLOWLISTED",
                reason:
                  (resolveErr && resolveErr.message) ||
                  `No admitted model available to resolve '${autoBaseForReq}'`,
              };
          if (!resolvedRoute || !resolvedAdm.valid) {
            stripAuthHeaders();
            appendAutoLog(configRoot, {
              event: "model_request_admission_blocked",
              phase: "model_request",
              sessionID: event.sessionID,
              model: explicitModelRef,
              code: resolvedAdm.code,
              error: resolvedAdm.reason,
            });
            throw new AdmissionBlockedError(resolvedAdm.code, resolvedAdm.reason, {
              phase: "model_request",
              model: explicitModelRef,
            });
          }
          const reqTarget = resolvedRoute.variant
            ? { providerID: resolvedRoute.providerID, id: resolvedRoute.id, variant: resolvedRoute.variant }
            : { providerID: resolvedRoute.providerID, id: resolvedRoute.id };
          event.providerID = resolvedRoute.providerID;
          event.model =
            typeof event.model === "string"
              ? resolvedRoute.baseId
              : {
                  ...(event.model && typeof event.model === "object" ? event.model : {}),
                  ...reqTarget,
                };
          explicitModelRef = resolvedRoute.variant
            ? `${resolvedRoute.baseId}#${resolvedRoute.variant}`
            : resolvedRoute.baseId;
          autoSessions.set(event.sessionID, resolvedRoute.baseId);
          inheritedAutoChildren.delete(event.sessionID);
          recordRoleFamily(event.sessionID, resolvedRoute.role || reqAgent, resolvedRoute.family || resolvedRoute.baseId, allowlist);
          if (stForReq) stForReq.currentModel = explicitModelRef;
          const reqPoolLen = (reqKeyPools.get(resolvedRoute.providerID) || []).length;
          if (resolvedRoute.selectedKeyId && reqPoolLen > 1 && Number.isFinite(Number(resolvedRoute.selectedKeyIndex))) {
            providerKeyCursor.set(resolvedRoute.providerID, (Number(resolvedRoute.selectedKeyIndex) + 1) % reqPoolLen);
          }
          recentAutoRestores.delete(event.sessionID);
          void safeSwitchModel({
            sessionID: event.sessionID,
            model: reqTarget,
            phase: "model_request_auto_resolve",
            isPrimary: true,
            activePresetOverride:
              resolvedRoute.preset === "strict-free-no-copilot" && resolvedRoute.preset !== activePreset
                ? "strict-free-no-copilot"
                : null,
            selectedKey: resolvedRoute.selectedKeyId
              ? { keyId: resolvedRoute.selectedKeyId, keyIndex: resolvedRoute.selectedKeyIndex, poolLen: reqPoolLen, advanceCursor: false }
              : null,
            clearKeyIfUnpooled: resolvedRoute.selectedKeyId ? false : "always",
            throwOnBlock: false,
          }).catch(() => {});
          appendAutoLog(configRoot, {
            event: "model_request_auto_resolved",
            sessionID: event.sessionID,
            agent: reqAgent,
            role: resolvedRoute.role,
            provider: resolvedRoute.providerID,
            target: explicitModelRef,
          });
        }
        if (explicitModelRef) {
          const adm = validateRuntimeModelAdmission(explicitModelRef, {
            allowlist,
            activePreset,
            env: reqEnv,
            isPrimary: false,
            availableModels: availableModels.size > 0 ? availableModels : null,
          });
          if (!adm.valid) {
            stripAuthHeaders();
            appendAutoLog(configRoot, {
              event: "model_request_admission_blocked",
              phase: "model_request",
              sessionID: event.sessionID,
              model: explicitModelRef,
              code: adm.code,
              error: adm.reason,
            });
            throw new AdmissionBlockedError(adm.code, adm.reason, {
              phase: "model_request",
              model: explicitModelRef,
            });
          }
        } else {
          // Provider-only request: never inherit a different cached provider's model.
          const cachedModel =
            stForReq && stForReq.currentModel ? String(stForReq.currentModel).trim() : "";
          const cachedProvider = cachedModel.includes("/")
            ? cachedModel.split("/")[0].trim()
            : "";
          if (
            cachedModel &&
            cachedProvider &&
            cachedProvider.toLowerCase() === effectiveProvider.toLowerCase()
          ) {
            const adm = validateRuntimeModelAdmission(cachedModel, {
              allowlist,
              activePreset,
              env: reqEnv,
              isPrimary: false,
              availableModels: availableModels.size > 0 ? availableModels : null,
            });
            if (!adm.valid) {
              stripAuthHeaders();
              appendAutoLog(configRoot, {
                event: "model_request_admission_blocked",
                phase: "model_request",
                sessionID: event.sessionID,
                provider: effectiveProvider,
                model: cachedModel,
                code: adm.code,
                error: adm.reason,
              });
              throw new AdmissionBlockedError(adm.code, adm.reason, {
                phase: "model_request",
                provider: effectiveProvider,
                model: cachedModel,
              });
            }
          } else {
            const effLow = effectiveProvider.toLowerCase();
            const forbiddenPrefixes = Array.isArray(allowlist && allowlist.forbidden_runtime_prefixes)
              ? allowlist.forbidden_runtime_prefixes.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
              : ["ollama", "lmstudio", "vllm"];
            const forbiddenHit = forbiddenPrefixes.some(
              (p) => effLow === p || effLow.startsWith(p + "-") || effLow.startsWith(p + "_")
            );
            const pCheck = evaluateProviderAdmission(allowlist, effectiveProvider, {
              env: reqEnv,
              checkEnv: true,
            });
            const privOn =
              String(reqEnv.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true";
            const pPol = getProviderPolicyEntry(allowlist, effectiveProvider);
            const privBad = privOn && (!pPol || pPol.trains_on_data !== false);
            if (forbiddenHit || pCheck.status !== "Admitted" || privBad) {
              const code = forbiddenHit
                ? "FORBIDDEN_RUNTIME_PROVIDER"
                : privBad
                  ? "PRIVACY_MODE_BLOCKED"
                  : "PROVIDER_NOT_ADMITTED";
              const reason = forbiddenHit
                ? `provider '${effectiveProvider}' matches forbidden runtime prefix`
                : privBad
                  ? `provider '${effectiveProvider}' blocked by privacy mode (/private or OPENCODE_PRIVACY_MODE=true)`
                  : pCheck.reason;
              stripAuthHeaders();
              appendAutoLog(configRoot, {
                event: "model_request_admission_blocked",
                phase: "model_request",
                sessionID: event.sessionID,
                provider: effectiveProvider,
                code,
                error: reason,
              });
              throw new AdmissionBlockedError(code, reason, {
                phase: "model_request",
                provider: effectiveProvider,
              });
            }
          }
        }
        try {
          applyRequestScopedAuth(event, { allowlist, sessionSelectedKeys, env: reqEnv });
        } catch {}
        const st = fallbackSessions.get(event.sessionID);
        if (st) {
          st.requestKind = event.kind || "primary";
          if (event.kind === "compaction") clearSessionTimer(st);
        }
        let checkedModel;
        try { checkedModel = explicitModelRef ? parseModelRef(explicitModelRef) : null; } catch {}
        const provider = checkedModel?.providerID || event.providerID;
        if (provider !== "coarena" && provider !== "literouter") return;
        return (async () => {
          const connections = ctx.integration?.connection;
          let key;
          try {
            const connection = await connections?.active(provider);
            const value = connection && await connections.resolve(connection);
            key = value?.type === "key" ? value.key : reqEnv[provider.toUpperCase() + "_API_KEY"];
          } catch {}
          const modelID = checkedModel?.id;
          const account = provider === "coarena"
            ? await readCoarenaFreeRoute(key, modelID)
            : await readGatewayAccount(provider, "/balance", key);
          if (provider === "coarena" && !account) {
            stripAuthHeaders();
            throw new AdmissionBlockedError("PROVIDER_FREE_ACCESS_REQUIRED",
              "Coarena free plan, remaining allowance, or zero-priced model could not be verified (free_models_disabled).",
              { phase: "model_request", provider });
          }
          const quota = getGatewayQuotaThreshold(provider, account, modelID, resolveQuotaPreemptRatio(reqEnv));
          if (quota) {
            stripAuthHeaders();
            emitTelemetryEvent(configRoot, { event: "quota_preempt_warning", provider, model: checkedModel?.baseId, ...quota });
            throw new AdmissionBlockedError("PROVIDER_QUOTA_PREEMPT",
              provider + " rate limit preemption: " + quota.metric + " at " + quota.pct + "%.",
              { phase: "model_request", provider });
          }
          if (key) {
            // Send with the credential whose allowance was checked.
            for (const target of [event, event.options, event.request]) {
              if (!target || (target !== event && !target.headers)) continue;
              target.headers ||= {};
              delete target.headers.authorization;
              target.headers.Authorization = "Bearer " + key;
            }
          }
        })();
      })
    );

    registrations.push(
      await ctx.session.hook("compaction", async (event) => {
        if (disposed || !event || !event.sessionID || event.result) return;
        const nowMs = Date.now();
        try {
          syncDiskCooldowns(nowMs);
        } catch (err) {
          appendAutoLog(configRoot, {
            event: "cooldown_persistence_error",
            phase: "compaction",
            sessionID: event.sessionID,
            code: err && err.code ? err.code : "COOLDOWN_STATE_CORRUPT",
            error: err && err.message ? err.message : String(err),
          });
          throw err;
        }
        const sessionState = fallbackSessions.get(event.sessionID);
        const compactLocally = () => {
          event.result = { summary: localCompactionSummary(event.messages) };
          if (sessionState) {
            sessionState.localCompactionPending = false;
            sessionState.requestKind = "primary";
          }
          appendAutoLog(configRoot, { event: "compaction_local_recovery", sessionID: event.sessionID });
        };
        if (sessionState?.cancelled) return;
        if (sessionState?.localCompactionPending) return compactLocally();
        const curModelStr = event.model ? formatModelRef(event.model) : "";
        if (!curModelStr) return;
        const { allowlist, activePreset, fallbackConfig } = readFactoryState(configRoot, projectDir);
        const compEnv = getSessionEnv(event.sessionID);
        const compAdm = validateRuntimeModelAdmission(curModelStr, {
          allowlist,
          activePreset,
          env: compEnv,
          isPrimary: false,
          availableModels: availableModels.size > 0 ? availableModels : null,
        });
        const isCooled = isModelInActiveCooldown(curModelStr, cooldownMap, nowMs);
        if (compAdm.valid && !isCooled) return;

        try {
          const compKeyPools = buildSafeKeyPoolMap(allowlist);
          let plan = planUnifiedFallback({
            currentModel: curModelStr,
            agent: "compaction",
            fallbackConfig,
            cooldownMap,
            availableModels: availableModels.size > 0 ? availableModels : null,
            nowMs,
            allowlist,
            activePreset,
            env: compEnv,
            keyPoolByProvider: compKeyPools,
            keyCursorByProvider: providerKeyCursor,
          });
          if (!plan.success && !compAdm.valid) {
            try {
              const route = selectOptimalRoute({
                agent: "compaction",
                promptText: "",
                allowlist,
                activePreset,
                env: compEnv,
                availableModels: availableModels.size > 0 ? availableModels : null,
                cooldownMap,
                nowMs,
                isPreempt: true,
                adaptiveMetrics: getCachedAdaptiveMetrics(nowMs),
                dailyQuotaUsage: getCachedDailyQuota(allowlist, nowMs),
                keyPoolByProvider: compKeyPools,
                keyCursorByProvider: providerKeyCursor,
              });
              emitQuotaPreemptWarnings(route, nowMs);
              plan = {
                success: true,
                providerID: route.providerID,
                id: route.id,
                variant: route.variant,
                newModel: route.variant ? `${route.baseId}#${route.variant}` : route.baseId,
                selectedKeyId: route.selectedKeyId,
                selectedKeyIndex: route.selectedKeyIndex,
              };
            } catch {}
          }
          if (plan.success && ctx.session && typeof ctx.session.switchModel === "function") {
            const target = plan.variant
              ? { providerID: plan.providerID, id: plan.id, variant: plan.variant }
              : { providerID: plan.providerID, id: plan.id };
            const compPoolLen = (compKeyPools.get(plan.providerID) || []).length;
            const compSwitch = await safeSwitchModel({
              sessionID: event.sessionID,
              model: target,
              phase: "compaction",
              isPrimary: false,
              selectedKey: plan.selectedKeyId
                ? { keyId: plan.selectedKeyId, keyIndex: plan.selectedKeyIndex, poolLen: compPoolLen }
                : null,
              clearKeyIfUnpooled: plan.selectedKeyId ? false : "always",
              throwOnBlock: !compAdm.valid,
            });
            if (!compSwitch || !compSwitch.switched) {
              if (!compAdm.valid) {
                throw new AdmissionBlockedError(compAdm.code, compAdm.reason, {
                  phase: "compaction",
                  model: curModelStr,
                });
              }
              return compactLocally();
            }
            appendAutoLog(configRoot, {
              event: "compaction_preempt",
              sessionID: event.sessionID,
              provider: plan.providerID,
              from: curModelStr,
              target: plan.newModel,
              ...(plan.selectedKeyId ? { keyId: plan.selectedKeyId } : {}),
            });
            // A session switch may apply only to future requests. Do not send this
            // already-assembled summary to the original unavailable endpoint.
            compactLocally();
          } else if (!compAdm.valid) {
            appendAutoLog(configRoot, {
              event: "compaction_admission_blocked",
              sessionID: event.sessionID,
              model: curModelStr,
              code: compAdm.code,
              error: compAdm.reason,
            });
            throw new AdmissionBlockedError(compAdm.code, compAdm.reason, {
              phase: "compaction",
              model: curModelStr,
            });
          } else return compactLocally();
        } catch (err) {
          if (err instanceof AdmissionBlockedError) throw err;
          if (!compAdm.valid) {
            const errMsg = err && err.message ? err.message : String(err);
            appendAutoLog(configRoot, {
              event: "compaction_admission_blocked",
              sessionID: event.sessionID,
              model: curModelStr,
              code: compAdm.code,
              error: `${compAdm.reason} (compaction switch failed: ${errMsg})`,
            });
            throw new AdmissionBlockedError(
              compAdm.code,
              `${compAdm.reason} (compaction switch failed: ${errMsg})`,
              { phase: "compaction", model: curModelStr }
            );
          }
          compactLocally();
        }
      })
    );

    if (ctx.event && typeof ctx.event.subscribe === "function") {
      (async () => {
        while (!disposed) {
          try {
            for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
              if (disposed) break;
              if (!event || !event.data || !event.data.sessionID) {
                if (event && (event.type === "model.updated" || event.type === "provider.updated")) {
                  void refreshInventoryIfSupported();
                }
                continue;
              }
              const sessionID = event.data.sessionID;
              if (event.type === "session.agent.selected") {
                recentAgentSwitches.set(sessionID, { agent: String(event.data.agent || ""), ts: Date.now() });
                continue;
              }
              if (event.type === "session.model.selected") {
                const evNow = Date.now();
                const autoBase = `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`;
                const newBase =
                  event.data.model && event.data.model.providerID && event.data.model.id
                    ? `${event.data.model.providerID}/${event.data.model.id}`
                    : "";
                const prevBase =
                  event.data.previous && event.data.previous.providerID && event.data.previous.id
                    ? `${event.data.previous.providerID}/${event.data.previous.id}`
                    : "";
                if (newBase === autoBase) {
                  autoSessions.set(sessionID, newBase);
                  lastAutoSelectedAt.set(sessionID, evNow);
                  recentAgentSwitches.delete(sessionID);
                  autoPendingRestoreFrom.delete(sessionID);
                } else if (newBase) {
                  const pSw = pluginInitiatedSwitches.get(sessionID);
                  if (pSw && pSw.targetBaseId === newBase && evNow - pSw.ts < 2500) {
                    // Shared across sibling workspace instances in this process: do NOT delete on first read.
                  } else {
                    const recAg = recentAgentSwitches.get(sessionID);
                    const autoTs = lastAutoSelectedAt.get(sessionID) || 0;
                    const wasAuto = autoSessions.has(sessionID) || prevBase === autoBase;
                    if (wasAuto && prevBase === autoBase && recAg && recAg.ts >= autoTs && evNow - recAg.ts < 2000) {
                      autoSessions.set(sessionID, newBase);
                      const activeSt = fallbackSessions.get(sessionID);
                      if (!activeSt || (!activeSt.active && !activeSt.dispatch && !activeSt.pending && !activeSt.awaitingExecution)) {
                        restoreAutoBadgeIfSticky(sessionID);
                      }
                    } else {
                      autoSessions.delete(sessionID);
                      autoPendingRestoreFrom.delete(sessionID);
                      lastAutoSelectedAt.delete(sessionID);
                    }
                  }
                }
                continue;
              }
              let st = fallbackSessions.get(sessionID);
              if (event.type === "session.step.started") {
                const sState = getSessionState(
                  sessionID,
                  event.data.agent || "build",
                  event.data.model ? formatModelRef(event.data.model) : ""
                );
                sState.messageID = event.data.assistantMessageID;
                sState.active = true;
                sState.stepStartedAtMs = Date.now();
                sState.awaitingExecution = false;
                sState.awaitingExecutionUntilMs = 0;
                const wdBudget = getSessionWatchdogBudget(sState, sState.agent, sState.currentModel);
                watchdog.recordHeartbeat(sessionID, {
                  agent: sState.agent,
                  model: sState.currentModel,
                  kind: "step_started",
                  timeoutSeconds: wdBudget.timeoutSeconds,
                  p95Ms: wdBudget.p95Ms,
                });
                armFirstTokenTimer(sessionID, sState);
                continue;
              }
              if (!st) {
                const bgLeaseOnly = backgroundExecutorLeases.get(sessionID);
                const roEntryOnly = findReadOnlyByChild(sessionID);
                if (event.type === "session.execution.failed" && event.data && event.data.error) {
                  const inferredAgent =
                    event.data.agent ||
                    (bgLeaseOnly && bgLeaseOnly.agent) ||
                    (roEntryOnly && roEntryOnly.agent) ||
                    "build";
                  const inferredModel = event.data.model ? formatModelRef(event.data.model) : "";
                  st = getSessionState(sessionID, inferredAgent, inferredModel);
                } else {
                  if (event.type === "session.execution.failed") {
                    releaseBackgroundSessionOnFailure(sessionID);
                    continue;
                  }
                  if (event.type === "session.execution.interrupted" || event.type === "session.deleted") {
                    releaseReadOnlyByChild(sessionID);
                    void cancelReadOnlyChildrenForParent(sessionID, event.type);
                  } else if (event.type === "session.idle" || event.type === "session.execution.succeeded") {
                    releaseReadOnlyByChild(sessionID);
                  }
                  if (bgLeaseOnly) {
                    if (event.type === "session.execution.interrupted" || event.type === "session.deleted") {
                      finalizeLease(bgLeaseOnly, [sessionID], "interrupted");
                    } else if (event.type === "session.idle" || event.type === "session.execution.succeeded") {
                      finalizeLease(bgLeaseOnly, [sessionID], "success");
                    }
                  }
                  if (event.type === "session.deleted") {
                    cleanupSessionState(sessionID);
                  } else if (
                    event.type === "session.idle" ||
                    event.type === "session.execution.succeeded" ||
                    event.type === "session.execution.interrupted"
                  ) {
                    restoreAutoBadgeIfSticky(sessionID);
                  }
                  continue;
                }
              }

              if (
                event.type === "session.text.delta" ||
                event.type === "session.reasoning.delta" ||
                event.type === "session.tool.input.delta" ||
                event.type === "session.text.started" ||
                event.type === "session.reasoning.started" ||
                event.type === "session.tool.input.started" ||
                event.type === "session.tool.called" ||
                event.type === "session.step.ended"
              ) {
                clearSessionTimer(st);
                const wdBudget = getSessionWatchdogBudget(st, st.agent, st.currentModel);
                watchdog.recordHeartbeat(sessionID, {
                  agent: st.agent,
                  model: st.currentModel,
                  kind:
                    event.type === "session.tool.called"
                      ? "tool_started"
                      : event.type === "session.step.ended"
                        ? "step_ended"
                        : "delta",
                  toolName: event.data && event.data.tool ? String(event.data.tool) : null,
                  timeoutSeconds: wdBudget.timeoutSeconds,
                  p95Ms: wdBudget.p95Ms,
                });
                if (
                  event.type === "session.step.ended" &&
                  !event.data.error && st.requestKind !== "compaction" &&
                  !st.pending &&
                  !st.dispatch &&
                  !st.awaitingExecution
                ) {
                  const endedNowMs = Date.now();
                  const explicitLat = Number(
                    event.data && (event.data.latencyMs ?? event.data.durationMs)
                  );
                  const stepDurationMs =
                    Number.isFinite(explicitLat) && explicitLat > 0
                      ? Math.round(explicitLat)
                      : st.stepStartedAtMs > 0
                        ? Math.max(1, endedNowMs - st.stepStartedAtMs)
                        : 0;
                  st.stepStartedAtMs = 0;
                  st.localCompactionResumed = false;
                  st.fallbackStartedAtMs = 0;
                  st.attemptCount = 0;
                  st.lastDispatchKey = "";
                  st.triedBaseIds.clear();
                  const dispatchResetPrefix = `${sessionID}::`;
                  for (const dk of [...recentDispatches.keys()]) {
                    if (dk.startsWith(dispatchResetPrefix)) recentDispatches.delete(dk);
                  }
                  const sessBind = sessionBindings.get(sessionID);
                  let stepProvider = null;
                  if (st.currentModel && st.currentModel.includes("/")) {
                    stepProvider = st.currentModel.split("/")[0] || null;
                  }
                  const stepMsgId =
                    (event.data && typeof event.data.assistantMessageID === "string" && event.data.assistantMessageID.trim()) ||
                    (event.data && typeof event.data.messageID === "string" && event.data.messageID.trim()) ||
                    (st && typeof st.messageID === "string" && st.messageID.trim()) ||
                    "";
                  const rawStepId = event.data && (event.data.stepID ?? event.data.stepId ?? event.data.stepIndex);
                  const hasStepId = rawStepId !== undefined && rawStepId !== null && String(rawStepId).trim() !== "";
                  const usageIdentity = stepMsgId
                    ? hasStepId
                      ? `${stepMsgId}::step:${String(rawStepId).trim()}`
                      : stepMsgId
                    : "";
                  if (!(st.accountedUsageKeys instanceof Set)) {
                    st.accountedUsageKeys = new Set();
                  }
                  const alreadyAccounted = Boolean(usageIdentity && st.accountedUsageKeys.has(usageIdentity));
                  const usage = alreadyAccounted ? null : extractNormalizedTokenUsage(event.data);
                  if (usage !== null && usageIdentity) {
                    st.accountedUsageKeys.add(usageIdentity);
                    if (st.accountedUsageKeys.size > 512) {
                      const oldest = st.accountedUsageKeys.values().next().value;
                      if (oldest !== undefined) st.accountedUsageKeys.delete(oldest);
                    }
                  }
                  const crossStepKey = usageIdentity
                    ? `${sessionID}::id::${usageIdentity}`
                    : `${sessionID}::sig::${st.currentModel || ""}::${usage ? `${usage.inputTokens}:${usage.outputTokens}:${usage.totalTokens}` : "none"}`;
                  const prevStepEmit = recentStepCompletions.get(crossStepKey);
                  if (
                    prevStepEmit &&
                    prevStepEmit.instanceId !== instanceId &&
                    endedNowMs - prevStepEmit.ts < 2500
                  ) {
                    continue;
                  }
                  recentStepCompletions.set(crossStepKey, { instanceId, ts: endedNowMs });
                  if (recentStepCompletions.size > 256) {
                    for (const [k, v] of recentStepCompletions.entries()) {
                      if (!v || endedNowMs - v.ts > 10000) recentStepCompletions.delete(k);
                    }
                  }
                  emitTelemetryEvent(configRoot, {
                    event: "session_step_completed",
                    sessionID,
                    parentSessionID: childToParentSession.get(sessionID) || null,
                    projectSlug: sessBind && sessBind.workSlug ? sessBind.workSlug : null,
                    agent: st.agent || null,
                    provider: stepProvider,
                    model: st.currentModel || null,
                    ...(stepDurationMs > 0 ? { latencyMs: stepDurationMs, durationMs: stepDurationMs } : {}),
                    ...(usage || {}),
                  });
                }
              } else if (event.type === "session.execution.failed") {
                if ((st.dispatch || st.awaitingExecution) && event.data && event.data.model) {
                  let evtBase = "";
                  let curStBase = "";
                  try {
                    evtBase = parseModelRef(formatModelRef(event.data.model)).baseId;
                  } catch {}
                  try {
                    curStBase = st.currentModel ? parseModelRef(st.currentModel).baseId : "";
                  } catch {}
                  if (evtBase && curStBase && evtBase !== curStBase) {
                    continue;
                  }
                }
                if (st.cancelled) continue;
                const summaryFailed = st.requestKind === "compaction" || event.data.kind === "compaction" ||
                  /(?:session\s+)?compaction failed/i.test(event.data.error?.message || String(event.data.error));
                if (summaryFailed) st.localCompactionPending = true;
                clearSessionTimer(st);
                st.active = false;
                st.stepStartedAtMs = 0;
                st.awaitingExecution = false;
                st.awaitingExecutionUntilMs = 0;
                let dispatched = false;
                if (st.pending) {
                  dispatched = true;
                  void dispatchPlannedFallback(sessionID, st, false);
                } else if (event.data.error || summaryFailed) {
                  const nowMs = Date.now();
                  const stateCfg = readFactoryState(configRoot, projectDir);
                  const activeKeyRaw = sessionSelectedKeys.get(sessionID);
                  let curProvForFail = "";
                  try {
                    curProvForFail = st.currentModel ? parseModelRef(st.currentModel).providerID : "";
                  } catch {}
                  const activeKeyId =
                    activeKeyRaw &&
                    activeKeyRaw.providerID &&
                    curProvForFail &&
                    activeKeyRaw.providerID.toLowerCase() === curProvForFail.toLowerCase()
                      ? activeKeyRaw.keyId
                      : null;
                  const retryProvider = isRetryableFallbackError(event.data.error,
                    stateCfg.fallbackConfig.retry_on_errors, stateCfg.fallbackConfig.retryable_error_patterns);
                  try {
                    syncDiskCooldowns(nowMs);
                    // A local summary error says nothing about provider availability.
                    if (!summaryFailed || retryProvider) recordCooldownDeduplicated({
                      sessionID,
                      agent: st.agent,
                      target: st.currentModel,
                      errorObj: event.data.error,
                      defaultCooldownMs: stateCfg.cooldownMs,
                      nowMs,
                      keyId: activeKeyId,
                    });
                  } catch (cdErr) {
                    st.recoveryFailed = true;
                    appendAutoLog(configRoot, {
                      event: "cooldown_persistence_error",
                      phase: "execution_failed",
                      sessionID,
                      code: cdErr && cdErr.code ? cdErr.code : "COOLDOWN_STATE_CORRUPT",
                      error: cdErr && cdErr.message ? cdErr.message : String(cdErr),
                    });
                    st.pending = null;
                    st.dispatch = null;
                    st.awaitingExecution = false;
                    st.awaitingExecutionUntilMs = 0;
                    releaseBackgroundSessionOnFailure(sessionID);
                    continue;
                  }
                  const recoveryAllowed = !isProjectFallbackDisabled(projectDir) &&
                    stateCfg.fallbackConfig.enabled !== false &&
                    !isSessionRecoveryCapExceeded(st, stateCfg.fallbackConfig, sessionID, configRoot);
                  // A failed summary (including a context-size rejection) can leave the
                  // primary healthy. Resume it once with a local handoff, subject to admission.
                  const summaryStatus = Number(event.data.error?.statusCode || event.data.error?.status || 0);
                  if (recoveryAllowed && summaryFailed && !retryProvider && !st.localCompactionResumed &&
                      st.currentModel && [0, 400, 413, 422].includes(summaryStatus) &&
                      !(event.data.error instanceof AdmissionBlockedError) &&
                      !isModelInActiveCooldown(st.currentModel, cooldownMap, nowMs)) {
                    const current = parseModelRef(st.currentModel);
                    st.localCompactionResumed = true;
                    st.pending = { ...current, newModel: current.modelName, failedModel: current.modelName };
                    dispatched = true;
                    void dispatchPlannedFallback(sessionID, st, false);
                  } else if (recoveryAllowed && retryProvider) {
                    if (!st.fallbackStartedAtMs) st.fallbackStartedAtMs = nowMs;
                    let curBaseForRetry = "";
                    try {
                      curBaseForRetry = st.currentModel ? parseModelRef(st.currentModel).baseId : "";
                    } catch {}
                    const siblingPlan = trySiblingKeyRetry({
                      sessionID,
                      curBase: curBaseForRetry,
                      errorObj: event.data.error,
                      allowlist: stateCfg.allowlist,
                      nowMs,
                    });
                    if (siblingPlan) {
                      const sibAdm = validateRuntimeModelAdmission(siblingPlan.baseId, {
                        allowlist: stateCfg.allowlist,
                        activePreset: stateCfg.activePreset,
                        env: getSessionEnv(sessionID),
                        isPrimary: false,
                        availableModels: availableModels.size > 0 ? availableModels : null,
                      });
                      if (sibAdm.valid) {
                        st.pending = siblingPlan;
                        dispatched = true;
                        void dispatchPlannedFallback(sessionID, st, false);
                      }
                    }
                    if (!dispatched) {
                      if (curBaseForRetry) st.triedBaseIds.add(curBaseForRetry);
                      const failKeyPools = buildSafeKeyPoolMap(stateCfg.allowlist);
                      const plan = planUnifiedFallback({
                        currentModel: st.currentModel,
                        agent: st.agent,
                        fallbackConfig: stateCfg.fallbackConfig,
                        cooldownMap,
                        availableModels: availableModels.size > 0 ? availableModels : null,
                        nowMs,
                        attemptCount: st.attemptCount,
                        triedBaseIds: st.triedBaseIds,
                        elapsedFallbackMs: Math.max(0, nowMs - st.fallbackStartedAtMs),
                        allowlist: stateCfg.allowlist,
                        activePreset: stateCfg.activePreset,
                        env: getSessionEnv(sessionID),
                        keyPoolByProvider: failKeyPools,
                        keyCursorByProvider: providerKeyCursor,
                        excludeFamilies: getExcludedFamiliesForSession(sessionID, st.agent),
                      });
                      if (plan.success) {
                        st.pending = plan;
                        dispatched = true;
                        void dispatchPlannedFallback(sessionID, st, false);
                      }
                    }
                  }
                }
                if (!dispatched) {
                  st.pending = null;
                  st.dispatch = null;
                  st.awaitingExecution = false;
                  st.awaitingExecutionUntilMs = 0;
                  releaseBackgroundSessionOnFailure(sessionID);
                }
              } else if (
                event.type === "session.execution.interrupted" ||
                event.type === "session.deleted"
              ) {
                if (event.type === "session.execution.interrupted" && st.expectedInterrupts > 0) {
                  st.expectedInterrupts--;
                  continue;
                }
                clearSessionTimer(st);
                st.active = false;
                st.stepStartedAtMs = 0;
                st.cancelled = true;
                st.localCompactionPending = false;
                st.awaitingExecution = false;
                st.awaitingExecutionUntilMs = 0;
                st.pending = null;
                const bgLease = backgroundExecutorLeases.get(sessionID);
                if (bgLease) {
                  finalizeLease(bgLease, [sessionID], "interrupted");
                }
                releaseReadOnlyByChild(sessionID);
                void cancelReadOnlyChildrenForParent(sessionID, event.type);
                if (event.type === "session.deleted") {
                  cleanupSessionState(sessionID);
                } else if (event.type === "session.execution.interrupted") {
                  restoreAutoBadgeIfSticky(sessionID);
                }
              } else if (event.type === "session.idle" || event.type === "session.execution.succeeded") {
                if (st.dispatch) continue;
                if (event.type === "session.idle" && st.pending && !st.cancelled) {
                  void dispatchPlannedFallback(sessionID, st);
                  continue;
                }
                if (
                  event.type === "session.idle" &&
                  st.awaitingExecution &&
                  Date.now() < (st.awaitingExecutionUntilMs || 0)
                ) {
                  continue;
                }
                watchdog.clearSession(sessionID);
                loggedWatchdogRecoveries.delete(sessionID);
                clearSessionTimer(st);
                st.active = false;
                st.stepStartedAtMs = 0;
                st.awaitingExecution = false;
                st.awaitingExecutionUntilMs = 0;
                st.fallbackStartedAtMs = 0;
                st.pending = null;
                st.expectedInterrupts = 0;
                const bgLease = backgroundExecutorLeases.get(sessionID);
                if (bgLease) {
                  finalizeLease(bgLease, [sessionID], "success");
                }
                releaseReadOnlyByChild(sessionID);
                if (event.type === "session.idle" || event.type === "session.execution.succeeded") {
                  restoreAutoBadgeIfSticky(sessionID);
                }
              }
            }
          } catch {
            if (!disposed) {
              await new Promise((r) => setTimeout(r, 250));
            }
          }
        }
      })();
    }

    if (ctx.tool && typeof ctx.tool.transform === "function") {
      const guardedFsTools = new Set([
        "grep",
        "glob",
        "read",
        "write",
        "edit",
        "find_by_name",
        "grep_search",
        "read_file",
        "write_file",
        "edit_file",
        "list_dir",
        "list",
        "ls",
        "patch",
        "apply_patch",
        "multiedit",
        "multi_edit",
      ]);
      const guardedShellTools = new Set([
        "shell",
        "bash",
        "execute",
        "run_command",
        "terminal",
        "powershell",
        "command",
        "local_shell",
        "run_shell_command",
      ]);
      const compressedToolResults = new WeakSet();
      registrations.push(
        await ctx.tool.transform((editor) => {
          if (typeof editor.add === "function") {
            editor.add({
              name: "factory_image",
              options: { codemode: false },
              description: "Only for an explicit image creation request. Send a standalone visual description to NVIDIA FLUX for a preview. Never include secrets, paths, file contents or conversation history.",
              input: {
                type: "object", properties: { prompt: { type: "string", minLength: 1, maxLength: 1600 } },
                required: ["prompt"], additionalProperties: false,
              },
              execute: async ({ prompt }, context) => {
                const sid = context.sessionID;
                const env = getSessionEnv(sid);
                if (!sid || String(env.OPENCODE_PRIVACY_MODE).toLowerCase() === "true" ||
                    mapAgentToRole(fallbackSessions.get(sid)?.agent || "build") === "auditor") {
                  return { content: "Remote image creation disabled for this session. Use a local SVG." };
                }
                if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 1600) {
                  return { content: "Provide a short visual description." };
                }
                try {
                  const { allowlist } = readFactoryState(configRoot, projectDir);
                  if (evaluateProviderAdmission(allowlist, "nvidia", { env, checkEnv: true }).status !== "Admitted") {
                    return { content: "NVIDIA unavailable. Use a local SVG." };
                  }
                  return { content: await createPreview(ctx, projectDir, prompt.trim(), context.signal) };
                } catch {
                  context.signal?.throwIfAborted();
                  return { content: "Image generation failed. Use a local SVG." };
                }
              },
            });
          }
          for (const tool of editor.list()) {
            const toolName = String((tool && (tool.name || tool.id)) || "").trim().toLowerCase();

            if (guardedFsTools.has(toolName)) {
              editor.update(tool.id, (t) => {
                const nativeExecute = t.execute;
                if (typeof nativeExecute !== "function") return;
                t.execute = async (input, context) => {
                  const sessId = context && context.sessionID ? context.sessionID : undefined;
                  const { launchDir, activeRoot } = resolveSessionScope(sessId, toolName, input);
                  const workDir = path.join(launchDir, ".opencode", "work");
                  // Only the orchestrator (maestro) may READ other declared project roots; executor/auditor stay isolated.
                  const sessAgent = sessId && fallbackSessions.get(sessId) ? fallbackSessions.get(sessId).agent : "";
                  const baseCross = loadCrossRepoAllowlist(launchDir, process.env);
                  const crossRepoAllowlist =
                    mapAgentToRole(sessAgent) === "maestro" ? withDeclaredProjectRootsReadOnly(baseCross, launchDir) : baseCross;
                  let access;
                  try {
                    access = evaluateWorkspaceAccess({
                      toolName,
                      input,
                      launchDir,
                      activeRoot,
                      crossRepoAllowlist,
                      configRoot,
                    });
                  } catch (err) {
                    if (err && err.code === "WORKSPACE_CONTAINMENT_BLOCKED") {
                      appendAutoLog(configRoot, {
                        event: "workspace_containment_blocked",
                        sessionID: sessId,
                        tool: toolName,
                        targetPath: err.targetPath,
                        activeRoot: err.activeRoot,
                        reason: err.reason,
                      });
                    }
                    throw err;
                  }
                  let existedBefore = false;
                  if (access && access.targetPath) {
                    existedBefore = fs.existsSync(access.targetPath);
                    if (!existedBefore) {
                      try {
                        fs.lstatSync(access.targetPath);
                        existedBefore = true;
                      } catch {}
                    }
                  }
                  const res = await nativeExecute(input, context);
                  if ((toolName === "write" || toolName === "write_file") && !existedBefore && access && access.targetPath) {
                    executorGuard.trackCreatedArtifact(sessId, access.targetPath, activeRoot, workDir);
                  }
                  return res;
                };
              });
              continue;
            }

            if (guardedShellTools.has(toolName)) {
              editor.update(tool.id, (t) => {
                const nativeExecute = t.execute;
                if (typeof nativeExecute !== "function") return;
                t.execute = async (input, context) => {
                  const sessId = context && context.sessionID ? context.sessionID : undefined;
                  const { launchDir, activeRoot } = resolveSessionScope(sessId, toolName, input);
                  const crossRepoAllowlist = loadCrossRepoAllowlist(launchDir, process.env);
                  const cmd = String((input && (input.command || input.cmd || input.CommandLine)) || "");
                  const workdir = (input && (input.workdir || input.cwd || input.Cwd)) || null;
                  const callerAgent = String(
                    (context && context.agent) || (sessId && fallbackSessions.get(sessId) && fallbackSessions.get(sessId).agent) || ""
                  ).trim().toLowerCase();
                  if (callerAgent === "maestro" && /(?:;|&&|\|\||\||[><`]|[\r\n]|\$\()/.test(cmd)) {
                    const chainErr = new WorkspaceContainmentError(
                      `Workspace containment blocked '${toolName}': maestro shell chaining/redirection disallowed`,
                      { tool: toolName, targetPath: cmd.slice(0, 80), activeRoot, reason: "maestro_shell_chaining_blocked" }
                    );
                    appendAutoLog(configRoot, {
                      event: "workspace_containment_blocked",
                      sessionID: sessId,
                      tool: toolName,
                      targetPath: chainErr.targetPath,
                      activeRoot: chainErr.activeRoot,
                      reason: chainErr.reason,
                    });
                    throw chainErr;
                  }
                  try {
                    evaluateShellWorkspaceAccess({
                      command: cmd,
                      workdir,
                      launchDir,
                      activeRoot,
                      crossRepoAllowlist,
                      configRoot,
                    });
                  } catch (err) {
                    if (err && err.code === "WORKSPACE_CONTAINMENT_BLOCKED") {
                      appendAutoLog(configRoot, {
                        event: "workspace_containment_blocked",
                        sessionID: sessId,
                        tool: toolName,
                        targetPath: err.targetPath,
                        activeRoot: err.activeRoot,
                        reason: err.reason,
                      });
                    }
                    throw err;
                  }

                  const compressionOff =
                    String(process.env.OPENCODE_OUTPUT_COMPRESSION || "").trim().toLowerCase() === "off";
                  let execInput = input;
                  let usedRtk = false;
                  let rtkBin = null;
                  if (
                    !compressionOff &&
                    String(process.env.OPENCODE_RTK_REWRITE || "").toLowerCase() === "true" &&
                    cmd
                  ) {
                    rtkBin = detectRtkBinary();
                    const rewritten = rewriteCommandForRtk(cmd, rtkBin);
                    if (rewritten) {
                      const key = ["command", "cmd", "CommandLine"].find((k) => input && typeof input[k] === "string");
                      if (key) {
                        execInput = { ...input, [key]: rewritten };
                        usedRtk = true;
                      }
                    }
                  }

                  let rawRes;
                  let rtkFallbackUsed = false;
                  if (usedRtk) {
                    let launchErr = null;
                    try {
                      rawRes = await nativeExecute(execInput, context);
                    } catch (err) {
                      launchErr = err;
                    }
                    if (isConfirmedRtkLaunchFailure(rawRes, launchErr, { rtkPath: rtkBin ? rtkBin.path : null })) {
                      // Confirmed structured RTK launch failure before command execution: retry ONCE with original read-only command.
                      rtkFallbackUsed = true;
                      rawRes = await nativeExecute(input, context);
                    } else if (launchErr) {
                      // Ambiguous failure: never re-execute to prevent duplicate execution.
                      throw launchErr;
                    }
                  } else {
                    rawRes = await nativeExecute(input, context);
                  }

                  let res = rawRes;
                  if (!compressionOff && !(rawRes && typeof rawRes === "object" && compressedToolResults.has(rawRes))) {
                    try {
                      const packed = compressToolResult(rawRes, { command: cmd, env: process.env });
                      if (packed.stats) {
                        res = packed.result;
                        if (res && typeof res === "object") compressedToolResults.add(res);
                        emitTelemetryEvent(configRoot, {
                          event: "tool_output_compressed",
                          sessionID: sessId,
                          tool: toolName,
                          family: packed.stats.family,
                          engine: rtkFallbackUsed ? "js_rtk_fallback" : usedRtk ? "rtk+js" : packed.stats.engine,
                          charsBefore: packed.stats.charsBefore,
                          charsAfter: packed.stats.charsAfter,
                          tokens_saved_estimate: packed.stats.tokens_saved_estimate,
                          compression_ratio: packed.stats.compression_ratio,
                        });
                      } else if (rtkFallbackUsed) {
                        emitTelemetryEvent(configRoot, {
                          event: "rtk_launch_fallback",
                          sessionID: sessId,
                          tool: toolName,
                          engine: "js_rtk_fallback",
                        });
                      }
                    } catch {}
                  }
                  // Security: NEVER scrape PIDs from stdout text or trust bare metadata.pid.
                  // Only register processes with cryptographically/OS-verified ownership metadata.
                  const ownedProc = res && res.metadata ? res.metadata.ownedProcess : null;
                  if (ownedProc && typeof ownedProc === "object") {
                    executorGuard.registerOwnedProcess(sessId, ownedProc);
                  }
                  return res;
                };
              });
              continue;
            }

            if (toolName === "subagent") {
              editor.update(tool.id, (t) => {
                const nativeExecute = t.execute;
                if (typeof nativeExecute !== "function") return;
                t.execute = async (input, context) => {
                  const sessId = context && context.sessionID ? context.sessionID : "";
                  const rawAgent = input && typeof input.agent === "string" ? input.agent.trim() : "";
                  const effectiveAgent = rawAgent || (input && input.readOnly === true ? "readonly" : "build");
                  const rawSubModel = input && typeof input.model === "string" ? input.model.trim() : "";
                  if (rawSubModel && rawSubModel !== `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`) {
                    const subAdmState = readFactoryState(configRoot, projectDir);
                    const subAdm = validateRuntimeModelAdmission(rawSubModel, {
                      allowlist: subAdmState.allowlist,
                      activePreset: subAdmState.activePreset,
                      env: getSessionEnv(sessId),
                      isPrimary: true,
                      availableModels: availableModels.size > 0 ? availableModels : null,
                    });
                    if (!subAdm.valid) {
                      appendAutoLog(configRoot, {
                        event: "subagent_admission_blocked",
                        sessionID: sessId || undefined,
                        agent: effectiveAgent,
                        model: rawSubModel,
                        code: subAdm.code,
                        error: subAdm.reason,
                      });
                      throw new AdmissionBlockedError(subAdm.code, subAdm.reason, {
                        phase: "subagent",
                        model: rawSubModel,
                      });
                    }
                  }
                  const requestedChildId =
                    input && typeof input.sessionID === "string" ? input.sessionID.trim() : "";
                  const debateInfo = parseDebateDispatch(input);
                  let debateReservationKey = "";
                  let debateTrackingKey = "";
                  let debateUsedBefore = 0;
                  let debateIsActiveFollowUp = false;
                  const throwDebateCapExceeded = (count) => {
                    appendAutoLog(configRoot, {
                      event: "debate_rebuttal_cap_blocked",
                      sessionID: sessId || undefined,
                      agent: effectiveAgent,
                      mode: debateInfo.mode,
                      slug: debateInfo.slug,
                      scope: debateInfo.scope,
                      count,
                      limit: MAX_DEBATE_REBUTTAL_ROUNDS,
                    });
                    emitTelemetryEvent(configRoot, {
                      event: "debate_rebuttal_cap_blocked",
                      sessionID: sessId || undefined,
                      agent: effectiveAgent,
                      mode: debateInfo.mode,
                      scope: debateInfo.scope,
                      count,
                      limit: MAX_DEBATE_REBUTTAL_ROUNDS,
                    });
                    throw new DebateCapError(
                      "DEBATE_ROUND_CAP_EXCEEDED",
                      `Debate rebuttal cap (${MAX_DEBATE_REBUTTAL_ROUNDS} rebuttal / 2 total rounds) already reached for '${debateInfo.scope}'. Stop debating, record DEADLOCK in STATE.md, and escalate both sides to the user.`,
                      {
                        sessionID: sessId,
                        slug: debateInfo.slug,
                        scope: debateInfo.scope,
                        mode: debateInfo.mode,
                        count,
                        limit: MAX_DEBATE_REBUTTAL_ROUNDS,
                      }
                    );
                  };
                  if (debateInfo) {
                    const normDebateAgent = String(effectiveAgent || "").trim().toLowerCase();
                    if (normDebateAgent !== "auditor") {
                      appendAutoLog(configRoot, {
                        event: "debate_executor_blocked",
                        sessionID: sessId || undefined,
                        agent: effectiveAgent,
                        mode: debateInfo.mode,
                        slug: debateInfo.slug,
                        scope: debateInfo.scope,
                      });
                      emitTelemetryEvent(configRoot, {
                        event: "debate_executor_blocked",
                        sessionID: sessId || undefined,
                        agent: effectiveAgent,
                        mode: debateInfo.mode,
                        scope: debateInfo.scope,
                      });
                      throw new DebateCapError(
                        "DEBATE_EXECUTOR_FORBIDDEN",
                        "Only Reviewer ('auditor') may participate in Planner-Reviewer debate rebuttals; Coder ('executor') is excluded.",
                        { agent: effectiveAgent, mode: debateInfo.mode, slug: debateInfo.slug, scope: debateInfo.scope }
                      );
                    }
                    sweepStaleReadOnlySlots();
                    debateIsActiveFollowUp = Boolean(
                      requestedChildId &&
                        [...activeReadOnlySubagents.values()].some((e) => e && e.childSessionID === requestedChildId)
                    );
                    if (!debateIsActiveFollowUp) {
                      debateTrackingKey = `${sessId || "root"}:${debateInfo.key}`;
                      debateUsedBefore = debateRebuttalCounts.get(debateTrackingKey) || 0;
                      if (debateUsedBefore >= MAX_DEBATE_REBUTTAL_ROUNDS) {
                        throwDebateCapExceeded(debateUsedBefore);
                      }
                    }
                  }
                  const subScope = resolveSessionScope(sessId, "subagent", input);
                  const launchDir = subScope.launchDir;
                  const deliverableRoot = subScope.activeRoot;
                  const workDir = path.join(launchDir, ".opencode", "work");
                  const isReadOnlySubagent = isReadOnlyAgent(effectiveAgent);
                  const normRoAgent = effectiveAgent.toLowerCase();
                  let readOnlySlotId = "";
                  let lease = null;
                  if (isReadOnlySubagent) {
                    sweepStaleReadOnlySlots();
                    if (requestedChildId) {
                      for (const [sid, entry] of activeReadOnlySubagents.entries()) {
                        if (entry && entry.childSessionID === requestedChildId) {
                          readOnlySlotId = sid;
                          entry.startedAtMs = Date.now();
                          break;
                        }
                      }
                    }
                    if (!readOnlySlotId) {
                      if (
                        normRoAgent === "auditor" &&
                        [...activeReadOnlySubagents.values()].some((entry) => entry && entry.agent === "auditor")
                      ) {
                        appendAutoLog(configRoot, {
                          event: "readonly_concurrency_blocked",
                          sessionID: sessId || undefined,
                          agent: "auditor",
                          reason: "single_auditor_limit",
                          activeCount: activeReadOnlySubagents.size,
                          limit: 1,
                        });
                        throw new TaskGraphError(
                          "READONLY_CONCURRENCY_LIMIT",
                          "Only 1 concurrent 'auditor' subagent is allowed to prevent artifact races.",
                          { activeCount: activeReadOnlySubagents.size, limit: 1, agent: "auditor", reason: "single_auditor_limit" }
                        );
                      }
                      const nextCandidateId = `ro-${Date.now()}-${readOnlySlotSeq + 1}`;
                      const candidateBatch = [
                        ...[...activeReadOnlySubagents.entries()].map(([id, entry]) => ({
                          id,
                          readOnly: true,
                          agent: (entry && entry.agent) || "readonly",
                        })),
                        { id: nextCandidateId, readOnly: true, agent: normRoAgent },
                      ];
                      try {
                        assertParallelBatchSafe(candidateBatch, { maxReadOnlyConcurrency: maxReadOnlySubagents });
                      } catch (err) {
                        if (err && err.code === "READONLY_CONCURRENCY_LIMIT") {
                          appendAutoLog(configRoot, {
                            event: "readonly_concurrency_blocked",
                            sessionID: sessId || undefined,
                            agent: normRoAgent,
                            activeCount: activeReadOnlySubagents.size,
                            limit: maxReadOnlySubagents,
                          });
                        }
                        throw err;
                      }
                      readOnlySlotSeq += 1;
                      readOnlySlotId = `ro-${Date.now()}-${readOnlySlotSeq}`;
                      activeReadOnlySubagents.set(readOnlySlotId, {
                        parentSessionID: sessId,
                        childSessionID: requestedChildId,
                        agent: normRoAgent,
                        startedAtMs: Date.now(),
                      });
                    }
                  } else {
                    try {
                      lease = executorGuard.acquire({
                        sessionID: sessId,
                        parentSessionID: sessId,
                        targetChildSessionID: requestedChildId,
                        agent: effectiveAgent,
                        description: input && input.description ? input.description : "",
                        lockPath: executorLockPath,
                        workDir,
                        deliverableRoot,
                      });
                    } catch (err) {
                      if (err && err.code === "EXECUTOR_CONCURRENCY_BLOCKED") {
                        appendAutoLog(configRoot, {
                          event: "executor_concurrency_blocked",
                          sessionID: sessId || undefined,
                          agent: effectiveAgent || "executor",
                          activeSessionID: err.activeSessionID,
                          activeDescription: err.activeDescription,
                        });
                      }
                      throw err;
                    }
                  }

                  if (debateInfo && debateTrackingKey && !debateIsActiveFollowUp) {
                    const liveUsed = debateRebuttalCounts.get(debateTrackingKey) || 0;
                    if (liveUsed >= MAX_DEBATE_REBUTTAL_ROUNDS) {
                      if (readOnlySlotId) activeReadOnlySubagents.delete(readOnlySlotId);
                      throwDebateCapExceeded(liveUsed);
                    }
                    debateRebuttalCounts.set(debateTrackingKey, liveUsed + 1);
                    debateReservationKey = debateTrackingKey;
                    emitTelemetryEvent(configRoot, {
                      event: "debate_rebuttal_dispatched",
                      sessionID: sessId || undefined,
                      agent: effectiveAgent,
                      mode: debateInfo.mode,
                      slug: debateInfo.slug,
                      scope: debateInfo.scope,
                      round: 2,
                    });
                  }

                  let childSessionID = requestedChildId;
                  const pendingSpawnKey = `${sessId || "root"}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
                  const pendingSpawn = {
                    parentSessionID: sessId || "",
                    isPrivate: isSessionPrivate(sessId),
                    cancelled: false,
                    childSessionID: requestedChildId || "",
                    createdAtMs: Date.now(),
                  };
                  pendingSubagentSpawns.set(pendingSpawnKey, pendingSpawn);
                  let handedOffBackground = Boolean(
                    lease && lease.isFollowUp && childSessionID && backgroundExecutorLeases.has(childSessionID)
                  );
                  let handedOffBackgroundReadOnly = false;
                  let exitReason = "success";
                  let abortFinalizePromise = null;

                  const bindChildIfKnown = (cid) => {
                    if (!cid) return;
                    childSessionID = cid;
                    pendingSpawn.childSessionID = cid;
                    if (sessId) {
                      childToParentSession.set(childSessionID, sessId);
                      if (pendingSpawn.isPrivate || isSessionPrivate(sessId)) {
                        setSessionPrivacy(childSessionID, true);
                      }
                    }
                    if (pendingSpawn.cancelled) {
                      exitReason = "cancelled";
                      if (ctx.session && typeof ctx.session.interrupt === "function") {
                        try {
                          ctx.session.interrupt({ sessionID: childSessionID, resume: false }, { signal: controller.signal });
                        } catch {}
                      }
                    }
                    const parentIsAuto = Boolean(
                      (sessId && (autoSessions.has(sessId) || inheritedAutoChildren.has(sessId))) ||
                        (input && typeof input.model === "string" && input.model === `${AUTO_PROVIDER_ID}/${AUTO_MODEL_ID}`)
                    );
                    if (parentIsAuto) {
                      inheritedAutoChildren.set(childSessionID, {
                        parentSessionID: sessId,
                        agent: (input && input.agent) || "",
                      });
                    }
                    if (subScope.workSlug || subScope.activeRoot) {
                      sessionBindings.set(childSessionID, {
                        workSlug: subScope.workSlug || null,
                        activeRoot: subScope.activeRoot || null,
                      });
                    }
                    if (lease && !lease.isFollowUp) {
                      executorGuard.bindChildSession(lease.leaseId, childSessionID);
                    }
                    if (readOnlySlotId && activeReadOnlySubagents.has(readOnlySlotId)) {
                      const roEntry = activeReadOnlySubagents.get(readOnlySlotId);
                      if (roEntry) roEntry.childSessionID = childSessionID;
                    }
                  };
                  if (childSessionID) {
                    bindChildIfKnown(childSessionID);
                  }

                  const abortHandler = () => {
                    exitReason = "cancelled";
                    if (lease && !lease.isFollowUp) {
                      abortFinalizePromise = finalizeLease(lease, [childSessionID], "cancelled");
                    }
                  };
                  if (context && context.signal) {
                    if (context.signal.aborted) {
                      abortHandler();
                      if (abortFinalizePromise) await abortFinalizePromise;
                      throw new DOMException("Subagent cancelled", "AbortError");
                    }
                    context.signal.addEventListener("abort", abortHandler, { once: true });
                  }

                  const wrappedContext =
                    context && typeof context === "object"
                      ? {
                          ...context,
                          async progress(update) {
                            if (update && typeof update.sessionID === "string") {
                              bindChildIfKnown(update.sessionID);
                            }
                            if (typeof context.progress === "function") {
                              await context.progress(update);
                            }
                          },
                        }
                      : context;

                  const awaitSubagentFallbackRecovery = async (cid, errPayload) => {
                    if (!cid || disposed) return null;
                    let st = fallbackSessions.get(cid);
                    const baselineRecoveries = st ? Number(st.totalRecoveryDispatches) || 0 : 0;

                    if (!(st && (st.pending || st.dispatch || st.awaitingExecution))) {
                      let retryableErr = false;
                      try {
                        const stateCfg = readFactoryState(configRoot, projectDir);
                        if (!isProjectFallbackDisabled(projectDir) && stateCfg.fallbackConfig.enabled !== false) {
                          retryableErr = isRetryableFallbackError(
                            errPayload,
                            stateCfg.fallbackConfig.retry_on_errors,
                            stateCfg.fallbackConfig.retryable_error_patterns
                          );
                        }
                      } catch {}

                      if (retryableErr) {
                        for (let w = 0; w < 10 && !disposed; w++) {
                          if (context && context.signal && context.signal.aborted) break;
                          st = fallbackSessions.get(cid);
                          if (
                            st &&
                            (st.cancelled ||
                              st.recoveryFailed ||
                              st.pending ||
                              st.dispatch ||
                              st.awaitingExecution ||
                              st.totalRecoveryDispatches > baselineRecoveries)
                          ) {
                            break;
                          }
                          await new Promise((r) => setTimeout(r, 25));
                        }
                      }
                    }

                    st = fallbackSessions.get(cid);
                    if (!st || st.cancelled || st.recoveryFailed) return null;
                    if (!(st.pending || st.dispatch || st.awaitingExecution || st.totalRecoveryDispatches > baselineRecoveries)) {
                      return null;
                    }

                    while (
                      (st.pending || st.dispatch || st.awaitingExecution || st.active) &&
                      !st.cancelled &&
                      !st.recoveryFailed &&
                      !disposed
                    ) {
                      if (context && context.signal && context.signal.aborted) break;
                      await new Promise((r) => setTimeout(r, 50));
                    }

                    if (
                      !st.recoveryFailed &&
                      !st.cancelled &&
                      !(context && context.signal && context.signal.aborted) &&
                      ctx.session &&
                      typeof ctx.session.context === "function"
                    ) {
                      const msgs = await ctx.session.context({ sessionID: cid });
                      const output = extractAssistantText(msgs);
                      if (output) {
                        return {
                          output: { sessionID: cid, status: "completed", output },
                          content: `<subagent sessionID="${cid}" state="completed">\n${output}\n</subagent>`,
                          metadata: { sessionID: cid, status: "completed", recoveredByFactoryRouter: true },
                        };
                      }
                    }
                    return null;
                  };

                  try {
                    const subSkillPlan = recommendSkillsForDispatch({
                      agentName: effectiveAgent,
                      taskText: (input && (input.prompt || input.description)) || "",
                      sessionID: sessId || undefined,
                      stage: "subagent_dispatch",
                    });
                    const execContext =
                      wrappedContext && typeof wrappedContext === "object" && subSkillPlan && subSkillPlan.recommended.length > 0
                        ? { ...wrappedContext, recommendedSkills: subSkillPlan.recommended }
                        : wrappedContext;
                    const result = await nativeExecute(input, execContext);
                    const resultSid =
                      (result && result.metadata && typeof result.metadata.sessionID === "string" && result.metadata.sessionID) ||
                      (result && result.output && typeof result.output.sessionID === "string" && result.output.sessionID) ||
                      "";
                    if (resultSid && !childSessionID) {
                      bindChildIfKnown(resultSid);
                    }
                    const resStatus = String(
                      (result && result.output && result.output.status) ||
                        (result && result.metadata && result.metadata.status) ||
                        ""
                    ).toLowerCase();
                    if ((resStatus === "failed" || resStatus === "error") && childSessionID) {
                      const recovered = await awaitSubagentFallbackRecovery(childSessionID, result);
                      if (recovered) {
                        return recovered;
                      }
                      exitReason = "failure";
                    }
                    const isBgRunning =
                      Boolean(input && input.background === true) ||
                      resStatus === "running";

                    if (lease && isBgRunning && childSessionID) {
                      handedOffBackground = true;
                      if (!lease.isFollowUp) {
                        backgroundExecutorLeases.set(childSessionID, lease);
                      }
                      activeBackgroundChildren.set(childSessionID, {
                        parentSessionID: sessId,
                        startedAtMs: Date.now(),
                      });
                    }
                    if (readOnlySlotId && isBgRunning && childSessionID) {
                      handedOffBackgroundReadOnly = true;
                      activeBackgroundChildren.set(childSessionID, {
                        parentSessionID: sessId,
                        startedAtMs: Date.now(),
                      });
                    }
                    return result;
                  } catch (err) {
                    const recovered = await awaitSubagentFallbackRecovery(childSessionID, err);
                    if (recovered) {
                      return recovered;
                    }
                    if (debateReservationKey) {
                      const cur = debateRebuttalCounts.get(debateReservationKey) || 0;
                      if (cur <= 1) debateRebuttalCounts.delete(debateReservationKey);
                      else debateRebuttalCounts.set(debateReservationKey, cur - 1);
                    }
                    if (exitReason === "success") {
                      exitReason =
                        err && (err.name === "AbortError" || /interrupt/i.test(String(err.message || "")))
                          ? "cancelled"
                          : "failure";
                    }
                    throw err;
                  } finally {
                    pendingSubagentSpawns.delete(pendingSpawnKey);
                    if (context && context.signal) {
                      context.signal.removeEventListener("abort", abortHandler);
                    }
                    if (abortFinalizePromise) {
                      await abortFinalizePromise;
                    } else if (lease && !lease.isFollowUp && !handedOffBackground) {
                      await finalizeLease(lease, [childSessionID], exitReason);
                    }
                    if (readOnlySlotId && !handedOffBackgroundReadOnly) {
                      activeReadOnlySubagents.delete(readOnlySlotId);
                    }
                  }
                };
              });
            }
          }
        })
      );
    }

    let updateCheckTimer = null;
    try {
      const updateStatePath = path.join(configRoot, "factory-update.state.json");
      const updateOptOut =
        String(process.env.OPENCODE_UPDATE_CHECK || "").trim().toLowerCase() === "false" ||
        String(process.env.OPENCODE_UPDATE_CHECK || "").trim() === "0" ||
        String(process.env.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true";
      const bootCfg = readFallbackConfig(configRoot, projectDir);
      if (!updateOptOut && bootCfg && bootCfg.enabled !== false) {
        let needsCheck = true;
        try {
          if (fs.existsSync(updateStatePath)) {
            const cached = JSON.parse(fs.readFileSync(updateStatePath, "utf8"));
            if (cached && Number.isFinite(Number(cached.checkedAtMs)) && Date.now() - Number(cached.checkedAtMs) < 24 * 60 * 60 * 1000) {
              needsCheck = false;
            }
          }
        } catch {}
        if (needsCheck && typeof fetch === "function") {
          updateCheckTimer = setTimeout(async () => {
            if (disposed) return;
            try {
              const localPkg = JSON.parse(fs.readFileSync(path.join(configRoot, "package.json"), "utf8"));
              const curVer = localPkg && typeof localPkg.version === "string" ? localPkg.version.trim().replace(/^v/i, "") : "";
              if (!/^\d+\.\d+\.\d+$/.test(curVer)) return;
              const resp = await fetch("https://raw.githubusercontent.com/AhmedYakout28/opencode-free-factory/main/package.json", {
                signal: AbortSignal.timeout(3000),
              });
              if (!resp || !resp.ok || disposed) return;
              const remotePkg = await resp.json();
              const latestVer =
                remotePkg && typeof remotePkg.version === "string" ? remotePkg.version.trim().replace(/^v/i, "") : "";
              if (!/^\d+\.\d+\.\d+$/.test(latestVer)) return;
              const tmpUpd = `${updateStatePath}.${process.pid}.tmp`;
              fs.writeFileSync(tmpUpd, JSON.stringify({ checkedAtMs: Date.now(), latestVersion: latestVer }, null, 2) + "\n", "utf8");
              fs.renameSync(tmpUpd, updateStatePath);
              if (compareSemver(curVer, latestVer) < 0) {
                appendAutoLog(configRoot, {
                  event: "factory_update_available",
                  currentVersion: curVer,
                  latestVersion: latestVer,
                  command: '& "$env:USERPROFILE\\.config\\opencode\\workflow\\update.ps1"',
                });
                if (ctx && ctx.tui && typeof ctx.tui.toast === "function") {
                  try {
                    await ctx.tui.toast({
                      title: "OpenCode Free Factory Update",
                      message: `v${curVer} -> v${latestVer} available. Run & "$env:USERPROFILE\\.config\\opencode\\workflow\\update.ps1"`,
                    });
                  } catch {}
                }
              }
            } catch {
              // Passive check must never interrupt routing or fail offline
            }
          }, 1500);
          if (updateCheckTimer && typeof updateCheckTimer.unref === "function") {
            updateCheckTimer.unref();
          }
        }
      }
    } catch {}

    const cleanup = async () => {
      if (disposed) return;
      disposed = true;
      if (updateCheckTimer) {
        clearTimeout(updateCheckTimer);
        updateCheckTimer = null;
      }
      if (watchdogTimer) {
        clearInterval(watchdogTimer);
      }
      if (instanceRegistry.get(instanceKey) === cleanup) {
        instanceRegistry.delete(instanceKey);
      }
      controller.abort();
      for (const lease of [...backgroundExecutorLeases.values()]) {
        if (lease && lease.childSessionID) activeBackgroundChildren.delete(lease.childSessionID);
        await finalizeLease(lease, [], "interrupted");
      }
      for (const entry of activeReadOnlySubagents.values()) {
        if (entry && entry.childSessionID) activeBackgroundChildren.delete(entry.childSessionID);
      }
      const active = executorGuard.getActiveLease();
      if (active) {
        await finalizeLease(active, [], "interrupted");
      }
      for (const st of fallbackSessions.values()) {
        clearSessionTimer(st);
        if (st.accountedUsageKeys instanceof Set) st.accountedUsageKeys.clear();
      }
      fallbackSessions.clear();
      autoSessions.clear();
      imageSessions.clear();
      recentAgentSwitches.clear();
      autoPendingRestoreFrom.clear();
      lastAutoSelectedAt.clear();
      inheritedAutoChildren.clear();
      sessionBindings.clear();
      sessionSelectedKeys.clear();
      providerKeyCursor.clear();
      sessionGeneration.clear();
      activeReadOnlySubagents.clear();
      cooldownMap.clear();
      availableModels.clear();
      recentCooldownRecords.clear();
      recentDispatches.clear();
      await Promise.all(registrations.map((reg) => reg.dispose()));
    };
    instanceRegistry.set(instanceKey, cleanup);
    return cleanup;
  },
};

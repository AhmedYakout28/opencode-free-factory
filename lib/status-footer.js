// Zero-dependency deterministic Live Status Footer generator (v2.6).
// Reads real phase state from checkpoint.v1.json and real counters from telemetry/events.jsonl.
// Never invents savings, percentages, or quota numbers.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deriveWorkflowProgress, readCheckpoint } from "./checkpoint.js";
import { loadCooldownState, loadPrivacyState, readFallbackConfig } from "./cooldown-fallback.js";
import { isPidAlive } from "./executor-guard.js";
import {
  extractProviderLimitsFromAllowlist,
  readRecentTelemetryEvents,
  readTelemetryEventsForDay,
  redactTelemetryString,
  summarizeActiveQuotaRemaining,
  summarizeDailyQuotaUsage,
  summarizeSessionTokenUsage,
  summarizeTelemetry,
} from "./telemetry.js";

const BILLING_DISCLAIMER =
  "Local DB cost ($0.0000) does not prove zero external billing; free-tier vs billed status must be enforced on provider consoles.";

/** Compare two semver strings (ignoring optional leading 'v'). Returns -1, 0, or 1. */
export function compareSemver(a, b) {
  const parse = (v) => {
    const clean = String(v || "").trim().replace(/^v/i, "").split("-")[0];
    if (!/^\d+\.\d+\.\d+$/.test(clean)) return null;
    return clean.split(".").map((n) => Number.parseInt(n, 10));
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

/** Read local package.json version and passive cached factory-update.state.json safely. */
export function readUpdateNotice(configRoot, { nowMs = Date.now(), maxAgeMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
  let currentVersion = null;
  let latestVersion = null;
  let checkedAtMs = null;
  if (configRoot) {
    const pkg = readJsonFileSafe(path.join(configRoot, "package.json"));
    if (pkg && typeof pkg.version === "string" && pkg.version.trim()) {
      currentVersion = pkg.version.trim().replace(/^v/i, "");
    }
    const cache = readJsonFileSafe(path.join(configRoot, "factory-update.state.json"));
    if (cache && typeof cache.latestVersion === "string" && cache.latestVersion.trim()) {
      const candidate = cache.latestVersion.trim().replace(/^v/i, "");
      if (/^\d+\.\d+\.\d+$/.test(candidate)) {
        const ts = Number(cache.checkedAtMs);
        if (Number.isFinite(ts) && ts > 0 && nowMs - ts <= maxAgeMs) {
          latestVersion = candidate;
          checkedAtMs = ts;
        }
      }
    }
  }
  const updateAvailable = Boolean(currentVersion && latestVersion && compareSemver(currentVersion, latestVersion) < 0);
  return {
    currentVersion,
    latestVersion,
    checkedAtMs,
    updateAvailable,
  };
}

function resolveRealPathSafe(filePath) {
  try {
    return fs.realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

function readJsonFileSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function resolveDefaultConfigRootForFull() {
  try {
    const inferred = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    if (fs.existsSync(path.join(inferred, "opencode-fallback.jsonc"))) {
      return inferred;
    }
  } catch {}
  return null;
}

function inspectWorkflowsReadOnly({ projectDir = null, workDir = null, nowMs = Date.now() } = {}) {
  const results = [];
  const targets = [];
  if (workDir && typeof workDir === "string" && fs.existsSync(workDir)) {
    targets.push(path.resolve(workDir));
  } else if (projectDir && typeof projectDir === "string") {
    const workRoot = path.join(path.resolve(projectDir), ".opencode", "work");
    if (fs.existsSync(workRoot)) {
      try {
        const entries = fs.readdirSync(workRoot, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isDirectory()) continue;
          targets.push(path.join(workRoot, ent.name));
        }
      } catch {}
    }
  }
  for (const dir of targets) {
    try {
      const progress = deriveWorkflowProgress(dir, { projectDir, nowMs });
      results.push({
        slug: progress.slug || path.basename(dir),
        source: progress.source || "unknown",
        currentStage: progress.currentStage || "unknown",
        currentPhase: progress.currentPhase ?? 0,
        totalPhases: progress.totalPhases ?? 0,
        verifiedCount: Array.isArray(progress.verifiedPhases) ? progress.verifiedPhases.length : 0,
        unauditedCount: Array.isArray(progress.unauditedPhases) ? progress.unauditedPhases.length : 0,
        blockingConditions: Array.isArray(progress.blockingConditions) ? progress.blockingConditions : [],
      });
    } catch {
      const loaded = (() => {
        try {
          return readCheckpoint(dir);
        } catch {
          return { checkpoint: null, source: "none" };
        }
      })();
      const hasStateMd = fs.existsSync(path.join(dir, "STATE.md"));
      results.push({
        slug: (loaded.checkpoint && loaded.checkpoint.slug) || path.basename(dir),
        source: loaded.source !== "none" ? loaded.source : hasStateMd ? "state_md_only" : "dir_only",
        currentStage: (loaded.checkpoint && loaded.checkpoint.currentStage) || "unknown",
        currentPhase: (loaded.checkpoint && Number.isFinite(Number(loaded.checkpoint.currentPhase)))
          ? Number(loaded.checkpoint.currentPhase)
          : 0,
        totalPhases: loaded.checkpoint && Array.isArray(loaded.checkpoint.phases)
          ? loaded.checkpoint.phases.length
          : 0,
        verifiedCount: 0,
        unauditedCount: 0,
        blockingConditions: [],
      });
    }
  }
  return results;
}

/**
 * Build a strictly read-only full factory status report from config/state/telemetry.
 * Never reads service.json, auth files, or raw API keys. Degrades missing/corrupt sections to n/a.
 */
export function buildFullFactoryStatus({
  configRoot = null,
  projectDir = null,
  workDir = null,
  sessionID = null,
  activeModel = null,
  dayUtc = null,
  nowMs = Date.now(),
  env = process.env,
} = {}) {
  const effectiveConfigRoot = configRoot ? path.resolve(configRoot) : resolveDefaultConfigRootForFull();
  const effectiveProjectDir = projectDir ? path.resolve(projectDir) : process.cwd();
  const effectiveDayUtc = dayUtc || new Date(nowMs).toISOString().slice(0, 10);

  let routing = {
    available: false,
    activePreset: null,
    globalChainLength: null,
    agentChains: {},
    error: null,
  };
  let allowlist = null;
  let providerLimits = null;
  let cooldowns = { available: false, active: [], error: null };
  const cooldownMapPlain = {};
  let lease = {
    available: false,
    active: false,
    stale: false,
    agent: null,
    pid: null,
    sessionID: null,
    error: null,
  };

  if (effectiveConfigRoot) {
    try {
      const fb = readFallbackConfig(effectiveConfigRoot, effectiveProjectDir);
      if (fb && !fb._globalConfigMissing && !fb._globalConfigCorrupt) {
        const agentChains = {};
        if (fb.agents && typeof fb.agents === "object") {
          for (const [k, v] of Object.entries(fb.agents)) {
            if (v && Array.isArray(v.fallback_models)) {
              agentChains[k] = v.fallback_models.length;
            }
          }
        }
        routing = {
          available: true,
          activePreset: fb.active_preset || null,
          globalChainLength: Array.isArray(fb.fallback_models) ? fb.fallback_models.length : 0,
          agentChains,
          error: null,
        };
      } else {
        routing.error = fb && fb._globalConfigMissing ? "missing" : "corrupt";
      }
    } catch {
      routing.error = "unreadable";
    }

    try {
      allowlist = readJsonFileSafe(path.join(effectiveConfigRoot, "workflow", "allowlist.json"));
      if (allowlist) {
        providerLimits = extractProviderLimitsFromAllowlist(allowlist);
      }
    } catch {
      allowlist = null;
      providerLimits = null;
    }

    try {
      const cdPath = path.join(effectiveConfigRoot, "factory-auto-cooldown.state.json");
      const cdMap = loadCooldownState(cdPath, nowMs);
      const activeList = [];
      for (const [target, expiresAtMs] of cdMap.entries()) {
        if (Number.isFinite(expiresAtMs) && expiresAtMs > nowMs) {
          cooldownMapPlain[target] = expiresAtMs;
          activeList.push({
            target,
            expiresAtMs,
            remainingSeconds: Math.ceil((expiresAtMs - nowMs) / 1000),
            reason: "cooldown",
          });
        }
      }
      activeList.sort((a, b) => b.remainingSeconds - a.remainingSeconds);
      cooldowns = { available: true, active: activeList, error: null };
    } catch {
      cooldowns = { available: false, active: [], error: "corrupt" };
    }

    try {
      const lockPath = path.join(effectiveConfigRoot, "factory-executor-lock.state.json");
      if (!fs.existsSync(lockPath)) {
        lease.available = true;
      } else {
        const lockObj = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        if (lockObj && typeof lockObj === "object" && (lockObj.leaseId || lockObj.sessionID || lockObj.pid)) {
          const lockPid = Number.isInteger(Number(lockObj.pid)) && Number(lockObj.pid) > 0 ? Number(lockObj.pid) : null;
          const alive = lockPid !== null ? isPidAlive(lockPid) : false;
          lease = {
            available: true,
            active: alive,
            stale: !alive,
            agent: typeof lockObj.agent === "string" ? lockObj.agent : null,
            pid: lockPid,
            sessionID: typeof lockObj.sessionID === "string" ? lockObj.sessionID : null,
            error: null,
          };
        } else {
          lease.available = true;
        }
      }
    } catch {
      lease = { available: false, active: false, stale: false, agent: null, pid: null, sessionID: null, error: "corrupt" };
    }
  }

  const workflows = inspectWorkflowsReadOnly({ projectDir: effectiveProjectDir, workDir, nowMs });
  const update = readUpdateNotice(effectiveConfigRoot, { nowMs });

  let telemetryAvailable = false;
  let dailyQuota = null;
  let compression = null;
  let sessionTokens = null;
  let activeQuota = null;
  let sampledCount = 0;
  let fallbacks = 0;
  let guardBlocks = 0;
  let watchdogAlerts = 0;
  let lastRoute = null;
  let recentIssues = [];
  let coverageComplete = true;
  let resolvedDayUtc = effectiveDayUtc;

  if (effectiveConfigRoot) {
    try {
      const dayData = readTelemetryEventsForDay(effectiveConfigRoot, {
        dayUtc: effectiveDayUtc,
        includeAllEvents: true,
      });
      resolvedDayUtc = dayData.dayUtc;
      coverageComplete = dayData.coverageComplete;
      telemetryAvailable = dayData.filesScanned > 0 && dayData.validLines > 0;
      const allEvents = Array.isArray(dayData.allEvents) ? dayData.allEvents : [];

      if (telemetryAvailable) {
        dailyQuota = summarizeDailyQuotaUsage(dayData.events, {
          dayUtc: dayData.dayUtc,
          providerLimits,
          coverageComplete: dayData.coverageComplete,
        });
        compression = summarizeTelemetry(allEvents, {
          dayUtc: dayData.dayUtc,
          providerLimits,
          coverageComplete: dayData.coverageComplete,
        }).compression;
        sessionTokens = summarizeSessionTokenUsage(allEvents, { sessionID });
      }

      const sampled = allEvents.length > 0 ? allEvents.slice(-50) : readRecentTelemetryEvents(effectiveConfigRoot, { limit: 50 });
      sampledCount = sampled.length;
      const routeEvents = new Set(["auto_route", "auto_route_inherited", "cooldown_preempt", "fallback_dispatched"]);
      for (const ev of sampled) {
        if (!ev || typeof ev !== "object") continue;
        const name = String(ev.event || "");
        const cat = String(ev.category || "");
        const lvl = String(ev.level || "info");
        if (cat === "fallback" || name.startsWith("fallback") || name.startsWith("subagent_fallback")) fallbacks++;
        if (name.includes("containment_blocked") || name.startsWith("executor_concurrency")) guardBlocks++;
        if (name === "watchdog_stall_detected") watchdogAlerts++;
        if (routeEvents.has(name)) {
          const d = ev.data && typeof ev.data === "object" ? ev.data : {};
          lastRoute = {
            event: name,
            role: d.role || d.agent || null,
            target: d.target || d.model || d.newModel || null,
            score: Number.isFinite(Number(d.score)) ? Number(d.score) : null,
          };
        }
        if (lvl === "error" || lvl === "warn" || name.includes("error") || name.includes("failed") || name.includes("blocked")) {
          const d = ev.data && typeof ev.data === "object" ? ev.data : {};
          const detailRaw = d.reason || d.code || d.error || d.message || null;
          recentIssues.push({
            ts: ev.ts || null,
            level: lvl,
            event: name,
            detail: detailRaw ? redactTelemetryString(String(detailRaw)).slice(0, 160) : null,
          });
        }
      }
      recentIssues = recentIssues.slice(-5);
    } catch {
      telemetryAvailable = false;
    }
  }

  const resolvedActiveModel =
    (typeof activeModel === "string" && activeModel.trim() ? activeModel.trim() : null) ||
    (sessionTokens && sessionTokens.activeModel) ||
    (lastRoute && lastRoute.target) ||
    null;
  const resolvedActiveProvider =
    (sessionTokens && sessionTokens.activeProvider) ||
    (resolvedActiveModel && resolvedActiveModel.includes("/") ? resolvedActiveModel.split("/")[0].toLowerCase() : null);

  if (resolvedActiveModel || resolvedActiveProvider) {
    activeQuota = summarizeActiveQuotaRemaining({
      dailyQuota,
      activeModel: resolvedActiveModel,
      activeProvider: resolvedActiveProvider,
      cooldownMap: cooldownMapPlain,
      allowlist,
      providerLimits,
      nowMs,
    });
  }

  const globalEnv = String((env && env.OPENCODE_PRIVACY_MODE) || "").trim().toLowerCase() === "true";
  const queriedSessionId = (typeof sessionID === "string" && sessionID.trim())
    ? sessionID.trim()
    : (sessionTokens && sessionTokens.sessionID) || null;
  let privacy = {
    available: true,
    corrupt: false,
    globalEnv,
    mode: globalEnv ? "PRIVATE" : "NORMAL",
    sessionID: queriedSessionId,
    sessionPrivate: false,
    activePrivateSessions: 0,
  };
  if (effectiveConfigRoot) {
    try {
      const privPath = path.join(effectiveConfigRoot, "factory-privacy.state.json");
      const privMap = loadPrivacyState(privPath, nowMs, { throwOnCorrupt: true });
      const activePrivateSessions = privMap.size;
      const sessionPrivate = Boolean(queriedSessionId && privMap.has(queriedSessionId));
      privacy = {
        available: true,
        corrupt: false,
        globalEnv,
        mode: globalEnv || sessionPrivate ? "PRIVATE" : "NORMAL",
        sessionID: queriedSessionId,
        sessionPrivate,
        activePrivateSessions,
      };
    } catch {
      privacy = {
        available: false,
        corrupt: true,
        globalEnv,
        mode: "FAIL_CLOSED",
        sessionID: queriedSessionId,
        sessionPrivate: null,
        activePrivateSessions: null,
      };
    }
  }

  const billingGates = {
    copilotConfirmed: Boolean(env && env.OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED === "true"),
    googleConfirmed: Boolean(env && env.OPENCODE_GOOGLE_FREE_TIER_CONFIRMED === "true"),
    devTierConfirmed: Boolean(env && env.OPENCODE_DEV_FREE_TIERS_CONFIRMED === "true"),
  };

  return {
    schemaVersion: 1,
    generatedAt: new Date(nowMs).toISOString(),
    configRoot: effectiveConfigRoot,
    projectDir: effectiveProjectDir,
    dayUtc: resolvedDayUtc,
    routing,
    privacy,
    billingGates,
    lease,
    cooldowns,
    workflows,
    update,
    telemetry: {
      available: telemetryAvailable,
      coverageComplete,
      sampledEvents: sampledCount,
      fallbacks,
      guardBlocks,
      watchdogAlerts,
      lastRoute,
      recentIssues,
    },
    compression,
    dailyQuota,
    sessionTokens,
    activeQuota,
    billingNote: BILLING_DISCLAIMER,
  };
}

/**
 * Format a full factory status report cleanly for chat/CLI output without inventing values.
 */
export function formatFullFactoryStatus(report) {
  const r = report && typeof report === "object" ? report : buildFullFactoryStatus();
  const lines = [];
  lines.push(`=== OPENCODE FREE FACTORY STATUS ===`);
  lines.push(`ConfigRoot : ${r.configRoot || "n/a"}`);
  lines.push(`ProjectDir : ${r.projectDir || "n/a"}`);
  if (r.update && r.update.updateAvailable) {
    lines.push(
      `Factory Update: v${r.update.currentVersion} -> v${r.update.latestVersion} available (run & "$env:USERPROFILE\\.config\\opencode\\workflow\\update.ps1")`
    );
  } else if (r.update && r.update.currentVersion) {
    lines.push(`Factory Version: v${r.update.currentVersion}`);
  }

  if (r.routing && r.routing.available) {
    const agentPart = Object.entries(r.routing.agentChains || {})
      .map(([k, n]) => `${k}=${n}`)
      .join(", ");
    lines.push(
      `Preset     : ${r.routing.activePreset || "unknown"} (global chain=${r.routing.globalChainLength}${agentPart ? ` | ${agentPart}` : ""})`
    );
  } else {
    lines.push(`Preset     : n/a${r.routing && r.routing.error ? ` (${r.routing.error})` : ""}`);
  }

  if (r.privacy && r.privacy.corrupt) {
    lines.push(`Privacy    : FAIL_CLOSED (corrupt factory-privacy.state.json; routing blocked until fixed)`);
  } else if (r.privacy && r.privacy.mode === "PRIVATE") {
    lines.push(
      `Privacy    : PRIVATE (globalEnv=${Boolean(r.privacy.globalEnv)} | sessionPrivate=${Boolean(r.privacy.sessionPrivate)} | activePrivateSessions=${r.privacy.activePrivateSessions ?? 0})`
    );
  } else if (r.privacy) {
    const others = Number(r.privacy.activePrivateSessions) || 0;
    lines.push(
      `Privacy    : NORMAL (globalEnv=false | activePrivateSessions=${others}${others > 0 ? " other" : ""})`
    );
  }

  if (r.lease && r.lease.available) {
    lines.push(
      `Lease      : active=${r.lease.active} stale=${r.lease.stale} agent=${r.lease.agent || "-"} pid=${r.lease.pid ?? "-"}`
    );
  } else {
    lines.push(`Lease      : n/a${r.lease && r.lease.error ? ` (${r.lease.error})` : ""}`);
  }

  if (r.cooldowns && r.cooldowns.available) {
    lines.push(`Cooldowns  : ${r.cooldowns.active.length} active`);
    for (const cd of r.cooldowns.active) {
      lines.push(`  - ${cd.target} (${cd.remainingSeconds}s left | ${cd.reason})`);
    }
  } else {
    lines.push(`Cooldowns  : n/a${r.cooldowns && r.cooldowns.error ? ` (${r.cooldowns.error})` : ""}`);
  }

  const wfList = Array.isArray(r.workflows) ? r.workflows : [];
  lines.push(`Workflows  : ${wfList.length} under .opencode/work`);
  for (const wf of wfList) {
    lines.push(
      `  - ${wf.slug}: stage=${wf.currentStage} | verified=${wf.verifiedCount}/${wf.totalPhases} unaudited=${wf.unauditedCount}`
    );
  }

  const t = r.telemetry || {};
  lines.push(
    `Telemetry  : ${t.available ? `${t.sampledEvents} sampled event(s)` : "n/a"} | fallbacks=${t.fallbacks ?? 0} | guardBlocks=${t.guardBlocks ?? 0} | watchdogAlerts=${t.watchdogAlerts ?? 0}`
  );

  if (r.compression && t.available) {
    const pct = Math.round((Number(r.compression.compression_ratio) || 0) * 100);
    lines.push(
      `Compression: ${r.compression.events} output(s) | ~${r.compression.tokens_saved_estimate} tokens saved (estimate) | ${pct}% smaller`
    );
  } else {
    lines.push(`Compression: n/a`);
  }

  if (r.dailyQuota && t.available) {
    const covTag = r.dailyQuota.coverageComplete === false ? " [partial]" : "";
    lines.push(
      `DailyQuota : ${r.dailyQuota.dayUtc} | reqs=${r.dailyQuota.totals.requests} | estTokens=${r.dailyQuota.totals.estimatedTokens} | saved=~${r.dailyQuota.totals.tokensSavedEstimate} tok (approx; verify provider consoles)${covTag}`
    );
  } else {
    lines.push(`DailyQuota : ${r.dayUtc || "n/a"} | n/a`);
  }

  if (r.sessionTokens && r.sessionTokens.hasTokenData) {
    const byRole = r.sessionTokens.byRole || {};
    const mTok = byRole.maestro ? byRole.maestro.totalTokens : 0;
    const eTok = byRole.executor ? byRole.executor.totalTokens : 0;
    const aTok = byRole.auditor ? byRole.auditor.totalTokens : 0;
    const oTok = byRole.other ? byRole.other.totalTokens : 0;
    lines.push(
      `SessionTok : ${r.sessionTokens.sessionID} | total=${r.sessionTokens.totals.totalTokens} tok (planner=${mTok} coder=${eTok} reviewer=${aTok} other=${oTok} | children=${r.sessionTokens.childSessionCount})`
    );
    const eq = r.sessionTokens.paidEquivalent;
    if (eq && Number.isFinite(eq.estimatedUsd)) {
      lines.push(`PaidEquiv  : ~$${eq.estimatedUsd.toFixed(4)} est. saved (${eq.referenceTier}) | $0.0000 actual DB cost`);
    } else {
      lines.push(`PaidEquiv  : n/a | $0.0000 actual DB cost`);
    }
  } else {
    lines.push(`SessionTok : n/a (no numeric token events)`);
    lines.push(`PaidEquiv  : n/a (no numeric token events) | $0.0000 actual DB cost`);
  }

  if (r.activeQuota && (r.activeQuota.activeModel || r.activeQuota.activeProvider)) {
    const reqLeftLbl =
      r.activeQuota.remainingRequests !== null && r.activeQuota.limits && r.activeQuota.limits.rpd
        ? `${r.activeQuota.remainingRequests}/${r.activeQuota.limits.rpd} (${r.activeQuota.pctRequestsRemaining}%)`
        : "n/a";
    const tokLeftLbl =
      r.activeQuota.remainingTokens !== null && r.activeQuota.limits && r.activeQuota.limits.tpd
        ? `${r.activeQuota.remainingTokens}/${r.activeQuota.limits.tpd} (${r.activeQuota.pctTokensRemaining}%)`
        : "n/a";
    const cdLbl = r.activeQuota.inCooldown
      ? `${Math.ceil(r.activeQuota.cooldownRemainingMs / 1000)}s`
      : "none";
    lines.push(
      `ActiveQuota: ${r.activeQuota.activeModel || "n/a"} (${r.activeQuota.activeProvider || "n/a"}) | reqLeft=${reqLeftLbl} | tokLeft=${tokLeftLbl} | cooldown=${cdLbl} (client-side est.)`
    );
  } else {
    lines.push(`ActiveQuota: n/a`);
  }

  if (t.lastRoute) {
    lines.push(
      `LastRoute  : event=${t.lastRoute.event} role=${t.lastRoute.role || "-"} target=${t.lastRoute.target || "-"} score=${t.lastRoute.score ?? "-"}`
    );
  }

  lines.push(`BillingNote: ${r.billingNote || BILLING_DISCLAIMER}`);
  return lines.join("\n");
}

/**
 * Build a deterministic runtime snapshot from checkpoint and daily telemetry.
 */
export function buildLiveStatusSnapshot({
  workDir = null,
  checkpoint = null,
  configRoot = null,
  activeModel = null,
  activeSkillsCount = 0,
  dayUtc = null,
  providerLimits = null,
} = {}) {
  let cp = checkpoint;
  let checkpointSource = checkpoint ? "supplied" : "none";
  if (!cp && workDir) {
    const loaded = readCheckpoint(workDir);
    cp = loaded.checkpoint;
    checkpointSource = loaded.source;
  }

  const phases = cp && Array.isArray(cp.phases) ? cp.phases : [];
  const totalPhases = phases.length;
  const verifiedPhases = phases.filter((p) => p && p.status === "auditor_passed").length;
  const currentPhase = cp && Number.isFinite(Number(cp.currentPhase)) ? Number(cp.currentPhase) : 0;
  const stage = cp && typeof cp.currentStage === "string" && cp.currentStage.trim()
    ? cp.currentStage.trim()
    : "unknown";
  const modelLabel = typeof activeModel === "string" && activeModel.trim()
    ? activeModel.trim()
    : "unknown";
  const skillsCount = Number.isFinite(Number(activeSkillsCount)) && Number(activeSkillsCount) >= 0
    ? Math.floor(Number(activeSkillsCount))
    : 0;

  let requests = null;
  let estimatedTokens = null;
  let telemetryAvailable = false;
  let compressedEvents = 0;
  let tokensSavedEstimate = 0;
  let compressionRatioPct = null;
  let coverageComplete = true;
  let resolvedDayUtc = dayUtc || new Date().toISOString().slice(0, 10);

  if (configRoot) {
    const dayData = readTelemetryEventsForDay(configRoot, { dayUtc });
    resolvedDayUtc = dayData.dayUtc;
    coverageComplete = dayData.coverageComplete;
    if (dayData.filesScanned > 0 && dayData.validLines > 0) {
      telemetryAvailable = true;
      const quota = summarizeDailyQuotaUsage(dayData.events, {
        dayUtc: dayData.dayUtc,
        providerLimits,
        coverageComplete: dayData.coverageComplete,
      });
      const summary = summarizeTelemetry(dayData.events, {
        dayUtc: dayData.dayUtc,
        providerLimits,
        coverageComplete: dayData.coverageComplete,
      });
      requests = quota.totals.requests;
      estimatedTokens = quota.totals.estimatedTokens;
      compressedEvents = summary.compression.events;
      tokensSavedEstimate = summary.compression.tokens_saved_estimate;
      compressionRatioPct =
        compressedEvents > 0 && summary.compression.charsBefore > 0
          ? Number((summary.compression.compression_ratio * 100).toFixed(1))
          : null;
    }
  }

  return {
    dayUtc: resolvedDayUtc,
    checkpointSource,
    stage,
    currentPhase,
    totalPhases,
    verifiedPhases,
    activeModel: modelLabel,
    activeSkillsCount: skillsCount,
    dailyQuota: {
      available: telemetryAvailable,
      requests,
      estimatedTokens,
      approximate: true,
      coverageComplete,
    },
    compression: {
      compressedEvents,
      compressionRatioPct,
      tokensSavedEstimate,
    },
  };
}

/**
 * Format a deterministic single-line Live Status Footer string from a snapshot.
 */
export function formatLiveStatusFooter(snapshot) {
  const s = snapshot && typeof snapshot === "object" ? snapshot : buildLiveStatusSnapshot();
  const phasePart =
    s.totalPhases > 0
      ? `phase ${s.currentPhase}/${s.totalPhases} (verified ${s.verifiedPhases})`
      : `phase ${s.currentPhase || "-"}`;
  const covTag = s.dailyQuota && s.dailyQuota.coverageComplete === false ? " [partial]" : "";
  const quotaPart =
    s.dailyQuota && s.dailyQuota.available === true && s.dailyQuota.requests !== null
      ? `quota(${s.dayUtc}): ${s.dailyQuota.requests} req / ~${s.dailyQuota.estimatedTokens} tok (approx)${covTag}`
      : `quota(${s.dayUtc}): n/a`;
  const compPart =
    s.compression && s.compression.compressedEvents > 0 && s.compression.compressionRatioPct !== null
      ? `${s.compression.compressionRatioPct}% (~${s.compression.tokensSavedEstimate} tok saved)`
      : "n/a";
  return [
    `[Status]`,
    `${s.stage} ${phasePart}`,
    `model: ${s.activeModel}`,
    `skills: ${s.activeSkillsCount}`,
    quotaPart,
    `compression: ${compPart}`,
  ].join(" | ");
}

/** Convenience wrapper returning both snapshot and formatted footer line. */
export function renderLiveStatusFooter(options = {}) {
  const snapshot = buildLiveStatusSnapshot(options);
  return { snapshot, footer: formatLiveStatusFooter(snapshot) };
}

function runCli() {
  const args = process.argv.slice(2);
  let workDir = null;
  let configRoot = null;
  let projectDir = null;
  let sessionID = null;
  let activeModel = null;
  let activeSkillsCount = 0;
  let dayUtc = null;
  const jsonMode = args.includes("--json");
  const fullMode = args.includes("--full");

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--work-dir" && args[i + 1]) workDir = args[++i];
    else if (args[i] === "--config-root" && args[i + 1]) configRoot = args[++i];
    else if (args[i] === "--project-dir" && args[i + 1]) projectDir = args[++i];
    else if (args[i] === "--session" && args[i + 1]) sessionID = args[++i];
    else if (args[i] === "--model" && args[i + 1]) activeModel = args[++i];
    else if (args[i] === "--skills" && args[i + 1]) activeSkillsCount = Number(args[++i]);
    else if (args[i] === "--day" && args[i + 1]) dayUtc = args[++i];
  }

  if (fullMode) {
    const report = buildFullFactoryStatus({
      configRoot,
      projectDir,
      workDir,
      sessionID,
      activeModel,
      dayUtc,
    });
    console.log(jsonMode ? JSON.stringify(report, null, 2) : formatFullFactoryStatus(report));
    return;
  }

  const out = renderLiveStatusFooter({
    workDir,
    configRoot,
    activeModel,
    activeSkillsCount,
    dayUtc,
  });
  if (jsonMode) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(out.footer);
  }
}

const isMainModule = (() => {
  if (!process.argv[1]) return false;
  const selfReal = resolveRealPathSafe(fileURLToPath(import.meta.url));
  const argReal = resolveRealPathSafe(process.argv[1]);
  return process.platform === "win32"
    ? selfReal.toLowerCase() === argReal.toLowerCase()
    : selfReal === argReal;
})();

if (isMainModule) {
  runCli();
}

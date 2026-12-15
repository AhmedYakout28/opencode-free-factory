import { isModelInActiveCooldown } from "./cooldown-fallback.js";
import { verifyOwnedProcessIdentity, terminateOwnedProcess } from "./executor-guard.js";
import { emitTelemetryEvent } from "./telemetry.js";

export const DEFAULT_STALL_THRESHOLD_MS = 150000;
export const DEFAULT_TOOL_GRACE_MS = 180000;
export const DEFAULT_MAX_WATCHDOG_RECOVERIES = 2;
export const TIMEOUT_GRACE_FACTOR = 1.5;

function computeExpectedTimeoutMs({ stallThresholdMs, timeoutSeconds, p95Ms }) {
  const secMs = Math.round((Number(timeoutSeconds) || 90) * 1000 * TIMEOUT_GRACE_FACTOR);
  const p95Budget = Number.isFinite(p95Ms) && p95Ms > 0 ? Math.round(p95Ms * 2) : 0;
  return Math.max(stallThresholdMs, secMs, p95Budget);
}

/**
 * Create a lightweight, event-driven Watchdog that distinguishes slow models,
 * active provider cooldowns, and long-running tools from genuine stalls.
 */
export function createWatchdog({
  configRoot = null,
  stallThresholdMs = DEFAULT_STALL_THRESHOLD_MS,
  toolGraceMs = DEFAULT_TOOL_GRACE_MS,
  maxRecoveriesPerSession = DEFAULT_MAX_WATCHDOG_RECOVERIES,
} = {}) {
  const sessions = new Map();

  function recordHeartbeat(
    sessionID,
    {
      agent = "build",
      model = "",
      kind = "activity",
      toolName = null,
      timeoutSeconds = 90,
      p95Ms = null,
      nowMs = Date.now(),
    } = {}
  ) {
    if (!sessionID) return null;
    const prev = sessions.get(sessionID) || {
      sessionID,
      agent,
      model,
      lastActivityMs: nowMs,
      lastKind: kind,
      activeTool: null,
      expectedTimeoutMs: stallThresholdMs,
      stalledAlertActive: false,
      recoveryCount: 0,
      lastVerdict: null,
    };

    if (agent) prev.agent = agent;
    if (model) prev.model = model;
    prev.lastActivityMs = nowMs;
    prev.lastKind = kind;
    if (kind === "tool_started") {
      prev.activeTool = toolName || "tool";
    } else if (kind === "tool_finished" || kind === "step_ended" || kind === "step_started" || kind === "delta") {
      prev.activeTool = null;
    }
    prev.expectedTimeoutMs = computeExpectedTimeoutMs({
      stallThresholdMs,
      timeoutSeconds,
      p95Ms,
    });
    prev.stalledAlertActive = false;
    prev.lastVerdict = null;
    sessions.set(sessionID, prev);
    return { ...prev };
  }

  function clearSession(sessionID) {
    if (!sessionID) return false;
    return sessions.delete(sessionID);
  }

  function evaluateSession(sessionID, { cooldownMap = null, nowMs = Date.now() } = {}) {
    const st = sessions.get(sessionID);
    if (!st) {
      return { stalled: false, reason: "session_not_tracked", sessionID };
    }

    const idleMs = Math.max(0, nowMs - st.lastActivityMs);
    if (st.model && cooldownMap && isModelInActiveCooldown(st.model, cooldownMap, nowMs)) {
      return { stalled: false, reason: "provider_cooldown_active", sessionID, model: st.model, idleMs };
    }

    const activeToolBudget = Math.max(toolGraceMs, st.expectedTimeoutMs);
    if (st.activeTool && idleMs < activeToolBudget) {
      return {
        stalled: false,
        reason: "active_tool_execution",
        sessionID,
        activeTool: st.activeTool,
        idleMs,
        thresholdMs: activeToolBudget,
      };
    }

    const thresholdMs = st.activeTool ? activeToolBudget : st.expectedTimeoutMs;
    if (idleMs < thresholdMs) {
      return {
        stalled: false,
        reason: "within_model_budget",
        sessionID,
        agent: st.agent,
        model: st.model,
        idleMs,
        thresholdMs,
      };
    }

    if (st.stalledAlertActive && st.lastVerdict) {
      return { ...st.lastVerdict, idleMs };
    }

    st.stalledAlertActive = true;
    st.recoveryCount += 1;
    const canRecover = st.recoveryCount <= maxRecoveriesPerSession;
    const verdict = {
      stalled: true,
      reason: "session_stalled",
      sessionID,
      agent: st.agent,
      model: st.model,
      idleMs,
      thresholdMs,
      recoveryCount: st.recoveryCount,
      recommendedAction: canRecover ? "notify_maestro_and_resume_checkpoint" : "escalate_to_user",
    };
    st.lastVerdict = verdict;

    if (configRoot) {
      emitTelemetryEvent(configRoot, {
        event: "watchdog_stall_detected",
        sessionID,
        agent: st.agent,
        model: st.model,
        idleMs,
        thresholdMs,
        recoveryCount: st.recoveryCount,
        recommendedAction: verdict.recommendedAction,
      });
    }
    return verdict;
  }

  function inspectAll({ cooldownMap = null, nowMs = Date.now() } = {}) {
    const results = [];
    for (const sid of sessions.keys()) {
      results.push(evaluateSession(sid, { cooldownMap, nowMs }));
    }
    return {
      checkedAt: new Date(nowMs).toISOString(),
      sessions: results,
      stalledCount: results.filter((r) => r.stalled).length,
    };
  }

  return {
    recordHeartbeat,
    clearSession,
    evaluateSession,
    inspectAll,
    getTrackedCount: () => sessions.size,
  };
}

/** Strictly verify process identity before terminating any orphan preview server. */
export async function cleanupVerifiedOrphanPreview(record, opts = {}) {
  const check = verifyOwnedProcessIdentity(record, opts);
  if (!check || !check.verified) {
    return {
      terminated: false,
      reason: "unverified_pid_refused",
      detail: check ? check.reason : "invalid_record",
    };
  }
  const pid = Number(record.pid);
  const res = await terminateOwnedProcess(record, opts);
  const terminated = Boolean(res && res.stopped);
  return {
    terminated,
    reason: terminated ? "terminated_verified_preview" : (res && res.reason) || "terminate_failed",
    pid,
    result: res || null,
  };
}

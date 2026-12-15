export const ADAPTIVE_MIN_SAMPLES = 10;
export const ADAPTIVE_HYSTERESIS_POINTS = 4;
export const ADAPTIVE_MAX_DELTA = 12;
export const DEFAULT_DCP_THRESHOLD_PCT = 65;

function stripModelVariant(modelRef) {
  const raw = typeof modelRef === "string" ? modelRef.trim() : "";
  if (!raw || !raw.includes("/")) return "";
  const hash = raw.indexOf("#");
  return hash >= 0 ? raw.slice(0, hash) : raw;
}

function calcP95(values) {
  const sorted = values
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1));
  return Math.round(sorted[idx]);
}

function normalizeEventRole(rawAgent) {
  const norm = String(rawAgent || "").trim().toLowerCase();
  if (!norm) return "";
  if (norm === "maestro" || norm === "plan") return "maestro";
  if (norm === "executor" || norm === "build") return "executor";
  if (norm === "auditor") return "auditor";
  return "";
}

function getOrCreateRouteBucket(map, key, baseId, role = "") {
  let b = map.get(key);
  if (!b) {
    b = {
      key,
      baseId,
      role,
      samples: 0,
      successCount: 0,
      failureCount: 0,
      fallbackCount: 0,
      cooldownCount: 0,
      unattributedCooldownCount: 0,
      stallCount: 0,
      auditFirstPassCount: 0,
      auditReworkCount: 0,
      latenciesMs: [],
    };
    map.set(key, b);
  }
  return b;
}

function recordBucketEvent(buckets, baseId, role, updater) {
  updater(getOrCreateRouteBucket(buckets, baseId, baseId, ""));
  if (role) {
    updater(getOrCreateRouteBucket(buckets, `${baseId}::${role}`, baseId, role));
  }
}

/**
 * Aggregate rolling per-(provider/model) quality and latency metrics from v:1 telemetry events.
 * Stores both baseId rollups and role-isolated `${baseId}::${role}` buckets when role metadata exists.
 */
export function summarizeTelemetryRouteMetrics(
  events = [],
  { maxAgeMs = 7 * 24 * 60 * 60 * 1000, nowMs = Date.now() } = {}
) {
  const buckets = new Map();
  const minTsMs = Number.isFinite(maxAgeMs) && maxAgeMs > 0 ? nowMs - maxAgeMs : -Infinity;

  for (const ev of Array.isArray(events) ? events : []) {
    if (!ev || typeof ev !== "object") continue;
    if (ev.ts) {
      const parsedTs = Date.parse(ev.ts);
      if (Number.isFinite(parsedTs) && parsedTs < minTsMs) continue;
    }

    const name = String(ev.event || "");
    const data = ev.data && typeof ev.data === "object" ? ev.data : {};
    const role = normalizeEventRole(data.role || data.agent);

    if (name === "session_step_completed") {
      const baseId = stripModelVariant(data.model);
      if (!baseId) continue;
      const lat = Number(data.latencyMs ?? data.durationMs);
      recordBucketEvent(buckets, baseId, role, (b) => {
        b.samples += 1;
        b.successCount += 1;
        if (Number.isFinite(lat) && lat > 0) b.latenciesMs.push(lat);
      });
    } else if (name === "fallback_dispatched") {
      const baseId = stripModelVariant(data.from);
      if (!baseId) continue;
      recordBucketEvent(buckets, baseId, role, (b) => {
        b.samples += 1;
        b.failureCount += 1;
        b.fallbackCount += 1;
      });
    } else if (name === "cooldown_recorded") {
      const baseId = stripModelVariant(data.target);
      if (!baseId) continue;
      recordBucketEvent(buckets, baseId, role, (b) => {
        b.cooldownCount += 1;
        if (!role && !b.role) b.unattributedCooldownCount += 1;
      });
    } else if (name === "watchdog_stall_detected") {
      const baseId = stripModelVariant(data.model);
      if (!baseId) continue;
      recordBucketEvent(buckets, baseId, role, (b) => {
        b.samples += 1;
        b.failureCount += 1;
        b.stallCount += 1;
      });
    } else if (name === "route_outcome") {
      const baseId = stripModelVariant(data.baseId || data.model);
      if (!baseId) continue;
      const lat = Number(data.latencyMs ?? data.durationMs);
      recordBucketEvent(buckets, baseId, role, (b) => {
        b.samples += 1;
        if (data.ok === false) b.failureCount += 1;
        else b.successCount += 1;
        if (data.auditFirstPass === true) b.auditFirstPassCount += 1;
        else if (data.auditFirstPass === false) b.auditReworkCount += 1;
        if (Number.isFinite(lat) && lat > 0) b.latenciesMs.push(lat);
      });
    }
  }

  const out = {};
  for (const [key, b] of buckets.entries()) {
    const auditTotal = b.auditFirstPassCount + b.auditReworkCount;
    out[key] = {
      baseId: b.baseId,
      role: b.role || null,
      samples: b.samples,
      successCount: b.successCount,
      failureCount: b.failureCount,
      fallbackCount: b.fallbackCount,
      cooldownCount: b.cooldownCount,
      unattributedCooldownCount: b.unattributedCooldownCount,
      stallCount: b.stallCount,
      auditFirstPassCount: b.auditFirstPassCount,
      auditReworkCount: b.auditReworkCount,
      successRate: b.samples > 0 ? Number((b.successCount / b.samples).toFixed(4)) : 0,
      fallbackRate: b.samples > 0 ? Number((b.fallbackCount / b.samples).toFixed(4)) : 0,
      cooldownRate: b.samples > 0 ? Number((b.cooldownCount / b.samples).toFixed(4)) : 0,
      stallRate: b.samples > 0 ? Number((b.stallCount / b.samples).toFixed(4)) : 0,
      auditFirstPassRate: auditTotal > 0 ? Number((b.auditFirstPassCount / auditTotal).toFixed(4)) : null,
      p95LatencyMs: calcP95(b.latenciesMs),
      eligibleForAdaptive: b.samples >= ADAPTIVE_MIN_SAMPLES,
    };
  }
  return out;
}

export function resolveAdaptiveRouteMetrics(adaptiveMetrics, baseId, role = "", minSamples = ADAPTIVE_MIN_SAMPLES) {
  if (!adaptiveMetrics || !baseId) return null;
  const baseMetrics = adaptiveMetrics[baseId] || null;
  if (role) {
    const roleMetrics = adaptiveMetrics[`${baseId}::${role}`];
    if (roleMetrics && (Number(roleMetrics.samples) || 0) >= minSamples) {
      const roleCooldowns = Number(roleMetrics.cooldownCount) || 0;
      const hasUnattributedField = baseMetrics && Number.isFinite(Number(baseMetrics.unattributedCooldownCount));
      const extraCooldowns = hasUnattributedField
        ? Number(baseMetrics.unattributedCooldownCount) || 0
        : baseMetrics && (Number(baseMetrics.cooldownCount) || 0) > roleCooldowns
          ? Math.max(0, (Number(baseMetrics.cooldownCount) || 0) - roleCooldowns)
          : 0;
      if (extraCooldowns > 0) {
        const mergedCooldownCount = roleCooldowns + extraCooldowns;
        const roleRate = Number(roleMetrics.cooldownRate) || 0;
        const baseSamples = hasUnattributedField
          ? Math.max(Number(baseMetrics.samples) || 0, Number(roleMetrics.samples) || 0, 1)
          : Math.max(Number(roleMetrics.samples) || 0, Number(baseMetrics.samples) || 0, 1);
        const mergedCooldownRate = hasUnattributedField
          ? Number(Math.min(1, roleRate + extraCooldowns / baseSamples).toFixed(4))
          : Number(Math.max(roleRate, mergedCooldownCount / baseSamples).toFixed(4));
        return {
          ...roleMetrics,
          cooldownCount: mergedCooldownCount,
          cooldownRate: mergedCooldownRate,
        };
      }
      return roleMetrics;
    }
  }
  return baseMetrics;
}

/**
 * Compute bounded, hysteresis-damped adaptive score adjustment from measured route outcomes.
 * Inactive below minSamples and zero-delta inside hysteresis band to prevent ranking oscillation.
 */
export function computeAdaptiveRouteAdjustment({
  baseScore = 70,
  routeMetrics = null,
  minSamples = ADAPTIVE_MIN_SAMPLES,
  maxDelta = ADAPTIVE_MAX_DELTA,
  hysteresis = ADAPTIVE_HYSTERESIS_POINTS,
} = {}) {
  const base = Number.isFinite(Number(baseScore)) ? Math.round(Number(baseScore)) : 70;
  const samples = routeMetrics ? Number(routeMetrics.samples) || 0 : 0;

  if (!routeMetrics || samples < minSamples) {
    return {
      active: false,
      delta: 0,
      effectiveScore: base,
      reason: "insufficient_samples",
      samples,
    };
  }

  const successRate = Number(routeMetrics.successRate) || 0;
  const fallbackRate = Number(routeMetrics.fallbackRate) || 0;
  const cooldownRate = Number.isFinite(Number(routeMetrics.cooldownRate))
    ? Number(routeMetrics.cooldownRate)
    : (Number(routeMetrics.cooldownCount) || 0) / Math.max(1, samples);
  const stallRate = Number(routeMetrics.stallRate) || 0;
  const hasAudit = Number.isFinite(routeMetrics.auditFirstPassRate);

  const successComponent = (successRate - 0.85) * 30;
  const fallbackPenalty = fallbackRate * 15;
  const cooldownPenalty = Math.min(10, cooldownRate * 14);
  const stallPenalty = stallRate * 20;
  const auditComponent = hasAudit ? (Number(routeMetrics.auditFirstPassRate) - 0.85) * 20 : 0;

  const rawDelta = Math.round(
    Math.max(-maxDelta, Math.min(maxDelta, successComponent + auditComponent - fallbackPenalty - cooldownPenalty - stallPenalty))
  );

  if (Math.abs(rawDelta) < hysteresis) {
    return {
      active: true,
      delta: 0,
      effectiveScore: base,
      reason: "within_hysteresis_band",
      samples,
      rawDelta,
    };
  }

  const effectiveScore = Math.max(0, Math.min(100, base + rawDelta));
  return {
    active: true,
    delta: effectiveScore - base,
    effectiveScore,
    reason: rawDelta > 0 ? "measured_boost" : "measured_demotion",
    samples,
    rawDelta,
  };
}

function summarizeDcpArm(runs) {
  const n = runs.length;
  let tokenSum = 0;
  let tokenCount = 0;
  let rereadSum = 0;
  let reworkSum = 0;
  let auditPass = 0;
  let auditTotal = 0;

  for (const r of runs) {
    const tok = Number.isFinite(Number(r.totalTokens))
      ? Number(r.totalTokens)
      : (Number(r.inputTokens) || 0) + (Number(r.outputTokens) || 0);
    if (Number.isFinite(tok) && tok > 0) {
      tokenSum += tok;
      tokenCount += 1;
    }
    rereadSum += Number(r.rereadCount) || 0;
    reworkSum += Number(r.reworkCount) || 0;
    if (typeof r.auditFirstPass === "boolean") {
      auditTotal += 1;
      if (r.auditFirstPass) auditPass += 1;
    }
  }

  return {
    samples: n,
    avgTotalTokens: tokenCount > 0 ? Math.round(tokenSum / tokenCount) : null,
    avgRereadCount: n > 0 ? Number((rereadSum / n).toFixed(2)) : 0,
    avgReworkCount: n > 0 ? Number((reworkSum / n).toFixed(2)) : 0,
    auditFirstPassRate: auditTotal > 0 ? Number((auditPass / auditTotal).toFixed(4)) : null,
  };
}

/**
 * Evaluate controlled A/B runs across opencode-dcp maxContextLimit thresholds (e.g., 55/65/75%).
 * Preserves baselinePct (65%) unless a candidate achieves >=5% token savings without quality loss.
 */
export function evaluateDcpAbExperiment(
  runs = [],
  { baselinePct = DEFAULT_DCP_THRESHOLD_PCT, minSamplesPerArm = 5 } = {}
) {
  const byPct = new Map();
  for (const r of Array.isArray(runs) ? runs : []) {
    if (!r || typeof r !== "object") continue;
    const pct = Number(r.dcpThresholdPct);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) continue;
    if (!byPct.has(pct)) byPct.set(pct, []);
    byPct.get(pct).push(r);
  }

  const arms = {};
  for (const [pct, list] of [...byPct.entries()].sort((a, b) => a[0] - b[0])) {
    arms[String(pct)] = summarizeDcpArm(list);
  }

  const baseArm = arms[String(baselinePct)] || null;
  if (!baseArm || baseArm.samples < minSamplesPerArm || !baseArm.avgTotalTokens) {
    return {
      baselinePct,
      recommendChange: false,
      recommendedThresholdPct: baselinePct,
      reason: "insufficient_baseline_samples",
      arms,
    };
  }
  if (baseArm.auditFirstPassRate === null) {
    return {
      baselinePct,
      recommendChange: false,
      recommendedThresholdPct: baselinePct,
      reason: "missing_baseline_audit_quality_data",
      arms,
    };
  }

  const qualifiers = [];
  for (const [pctKey, arm] of Object.entries(arms)) {
    const pct = Number(pctKey);
    if (pct === baselinePct) continue;
    if (arm.samples < minSamplesPerArm || !arm.avgTotalTokens) continue;
    const tokenDeltaPct = Number((((arm.avgTotalTokens - baseArm.avgTotalTokens) / baseArm.avgTotalTokens) * 100).toFixed(2));
    arm.tokenDeltaPct = tokenDeltaPct;
    const auditOk =
      arm.auditFirstPassRate !== null &&
      arm.auditFirstPassRate >= baseArm.auditFirstPassRate;
    const reworkOk = arm.avgReworkCount <= baseArm.avgReworkCount;
    if (tokenDeltaPct <= -5 && auditOk && reworkOk) {
      qualifiers.push({ pct, tokenDeltaPct, avgRereadCount: arm.avgRereadCount });
    }
  }
  baseArm.tokenDeltaPct = 0;

  if (qualifiers.length === 0) {
    return {
      baselinePct,
      recommendChange: false,
      recommendedThresholdPct: baselinePct,
      reason: "no_arm_improved_tokens_without_quality_loss",
      arms,
    };
  }

  qualifiers.sort((a, b) => a.tokenDeltaPct - b.tokenDeltaPct || a.avgRereadCount - b.avgRereadCount);
  const winner = qualifiers[0];
  return {
    baselinePct,
    recommendChange: true,
    recommendedThresholdPct: winner.pct,
    reason: "verified_token_savings_with_preserved_quality",
    tokenDeltaPct: winner.tokenDeltaPct,
    arms,
  };
}

function summarizeOutcomeArm(runs = []) {
  const list = Array.isArray(runs) ? runs.filter((r) => r && typeof r === "object") : [];
  const n = list.length;
  let passed = 0;
  let fallbacks = 0;
  let auditPass = 0;
  let auditTotal = 0;
  const latencies = [];

  for (const r of list) {
    if (r.ok === true || r.status === "pass") passed += 1;
    fallbacks += Number(r.fallbacks ?? r.fallbackCount) || 0;
    if (typeof r.auditFirstPass === "boolean") {
      auditTotal += 1;
      if (r.auditFirstPass) auditPass += 1;
    }
    const lat = Number(r.latencyMs ?? r.durationMs);
    if (Number.isFinite(lat) && lat > 0) latencies.push(lat);
  }

  return {
    samples: n,
    taskPassRate: n > 0 ? Number((passed / n).toFixed(4)) : 0,
    fallbackRate: n > 0 ? Number((fallbacks / n).toFixed(4)) : 0,
    auditFirstPassRate: auditTotal > 0 ? Number((auditPass / auditTotal).toFixed(4)) : null,
    p95LatencyMs: calcP95(latencies),
  };
}

/**
 * Evaluate controlled A/B comparison between static routing and opt-in adaptive ranking.
 * Requires >= minSamplesPerArm per arm and blocks promotion on any quality regression.
 */
export function evaluateAdaptiveAbComparison(
  staticRuns = [],
  adaptiveRuns = [],
  { minSamplesPerArm = ADAPTIVE_MIN_SAMPLES } = {}
) {
  const staticArm = summarizeOutcomeArm(staticRuns);
  const adaptiveArm = summarizeOutcomeArm(adaptiveRuns);

  if (staticArm.samples < minSamplesPerArm || adaptiveArm.samples < minSamplesPerArm) {
    return {
      eligible: false,
      recommendEnable: false,
      reason: "insufficient_samples",
      staticArm,
      adaptiveArm,
    };
  }
  if (staticArm.auditFirstPassRate === null || adaptiveArm.auditFirstPassRate === null) {
    return {
      eligible: false,
      recommendEnable: false,
      reason: "missing_audit_quality_data",
      staticArm,
      adaptiveArm,
    };
  }

  const qualityPreserved =
    adaptiveArm.taskPassRate >= staticArm.taskPassRate &&
    adaptiveArm.auditFirstPassRate >= staticArm.auditFirstPassRate;

  const improved =
    adaptiveArm.taskPassRate > staticArm.taskPassRate ||
    adaptiveArm.fallbackRate < staticArm.fallbackRate ||
    (adaptiveArm.p95LatencyMs !== null &&
      staticArm.p95LatencyMs !== null &&
      adaptiveArm.p95LatencyMs < staticArm.p95LatencyMs);

  return {
    eligible: true,
    recommendEnable: Boolean(qualityPreserved && improved),
    reason: !qualityPreserved
      ? "quality_regression_detected"
      : improved
        ? "verified_net_improvement"
        : "no_measurable_improvement",
    staticArm,
    adaptiveArm,
  };
}

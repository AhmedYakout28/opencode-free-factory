// Zero-dependency deterministic Live Status Footer generator (v2.6).
// Reads real phase state from checkpoint.v1.json and real counters from telemetry/events.jsonl.
// Never invents savings, percentages, or quota numbers.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCheckpoint } from "./checkpoint.js";
import {
  readTelemetryEventsForDay,
  summarizeDailyQuotaUsage,
  summarizeTelemetry,
} from "./telemetry.js";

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
  let activeModel = null;
  let activeSkillsCount = 0;
  let dayUtc = null;
  const jsonMode = args.includes("--json");

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--work-dir" && args[i + 1]) workDir = args[++i];
    else if (args[i] === "--config-root" && args[i + 1]) configRoot = args[++i];
    else if (args[i] === "--model" && args[i + 1]) activeModel = args[++i];
    else if (args[i] === "--skills" && args[i + 1]) activeSkillsCount = Number(args[++i]);
    else if (args[i] === "--day" && args[i + 1]) dayUtc = args[++i];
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}

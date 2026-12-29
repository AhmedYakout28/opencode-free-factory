import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isPidAlive, syncSleepMs } from "./executor-guard.js";

export const CHECKPOINT_SCHEMA_VERSION = 1;
export const MAX_DEBATE_REBUTTAL_ROUNDS = 1;
export const VALID_PHASE_STATUSES = Object.freeze([
  "pending",
  "running",
  "executor_done_unaudited",
  "auditor_fix_required",
  "auditor_passed",
  "blocked",
  "failed",
]);

const DEFAULT_RESUME_LOCK_TTL_MS = 5 * 60 * 1000;
const EMPTY_LOCK_GRACE_MS = 5000;

export class DebateCapError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "DebateCapError";
    this.code = code;
    this.details = details;
  }
}

/**
 * Parse the latest Verdict from a single- or multi-round audit Markdown file.
 * Prefers structured heading/bullet Verdict lines before falling back to inline mentions.
 */
export function parseLatestAuditVerdict(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const structuredRe =
    /^\s*(?:#{1,6}\s*|-\s*)?\*{0,2}Verdict\*{0,2}\s*:\s*\*{0,2}(PASS|FIX|APPROVE|REVISE|DEADLOCK)\*{0,2}\b/gim;
  let last = null;
  let m;
  while ((m = structuredRe.exec(text)) !== null) {
    last = m[1].toUpperCase();
  }
  if (last) return last;

  const fallbackRe = /\bVerdict\s*:\s*(PASS|FIX|APPROVE|REVISE|DEADLOCK)\b/gi;
  while ((m = fallbackRe.exec(text)) !== null) {
    last = m[1].toUpperCase();
  }
  return last;
}

/**
 * Detect whether a subagent dispatch invokes a Planner-Reviewer rebuttal round
 * (`PLAN_REBUTTAL` or `PHASE_REBUTTAL`) and return its scoped tracking key.
 */
export function parseDebateDispatch(input) {
  const desc = input && typeof input.description === "string" ? input.description : "";
  const prompt = input && typeof input.prompt === "string" ? input.prompt : "";
  const combined = `${desc}\n${prompt}`;

  let mode = null;
  const headerMatch = combined.match(
    /^\s*(?:[-*]\s*)?\*{0,2}Mode\*{0,2}\s*:\s*`?(PLAN_REBUTTAL|PHASE_REBUTTAL|PLAN_AUDIT|PHASE_AUDIT)`?\b/im
  );
  if (headerMatch) {
    const h = headerMatch[1].toUpperCase();
    if (h === "PLAN_AUDIT" || h === "PHASE_AUDIT") return null;
    mode = h;
  } else {
    const inlineModeMatch = combined.match(/\bMode\s*:\s*`?(PLAN_REBUTTAL|PHASE_REBUTTAL)`?\b/i);
    if (inlineModeMatch) {
      mode = inlineModeMatch[1].toUpperCase();
    } else {
      const descMatch = desc.match(/\b(PLAN_REBUTTAL|PHASE_REBUTTAL)\b/i);
      if (descMatch) mode = descMatch[1].toUpperCase();
    }
  }
  if (!mode) return null;

  const slugMatch = combined.match(/\.opencode[\\/]+work[\\/]+([a-z0-9._-]+)/i);
  const slug = slugMatch ? slugMatch[1].toLowerCase() : "default";

  let scope = "plan";
  if (mode === "PHASE_REBUTTAL") {
    const phaseMatch = combined.match(/\bphase[\s_-]*(\d+)\b/i);
    scope = phaseMatch ? `phase-${Number(phaseMatch[1])}` : "phase-current";
  }

  return { isRebuttal: true, mode, slug, scope, key: `${slug}:${scope}` };
}

export class CheckpointResumeLockError extends Error {
  constructor(message, { lockPath = "", ownerId = "", pid = 0 } = {}) {
    super(message);
    this.name = "CheckpointResumeLockError";
    this.code = "CHECKPOINT_RESUME_LOCKED";
    this.lockPath = lockPath;
    this.ownerId = ownerId;
    this.pid = pid;
  }
}

/** Return standard paths for Checkpoint 2.0 files inside an .opencode/work/<slug> dir. */
export function getCheckpointPaths(workDir) {
  return {
    primary: path.join(workDir, "checkpoint.v1.json"),
    backup: path.join(workDir, "checkpoint.v1.json.bak"),
    lock: path.join(workDir, "checkpoint.resume.lock"),
    stateMd: path.join(workDir, "STATE.md"),
  };
}

/** Read current Git HEAD commit SHA cleanly, or null if not a git repo. */
export function getGitHeadSha(dir) {
  if (!dir || typeof dir !== "string") return null;
  try {
    if (!fs.existsSync(dir)) return null;
    const out = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const sha = String(out || "").trim();
    return /^[0-9a-f]{7,40}$/i.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** Compute SHA-256 and byte size of a checkpointed artifact file. */
export function hashArtifactFile(filePath) {
  if (!filePath || typeof filePath !== "string") {
    return { exists: false, sha256: null, bytes: 0 };
  }
  try {
    if (!fs.existsSync(filePath)) {
      return { exists: false, sha256: null, bytes: 0 };
    }
    const buf = fs.readFileSync(filePath);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    return { exists: true, sha256, bytes: buf.length };
  } catch {
    return { exists: false, sha256: null, bytes: 0 };
  }
}

function normalizePhaseEntry(entry, idx) {
  const num = Number(entry && entry.phase) || idx + 1;
  const rawStatus = entry && entry.status ? String(entry.status) : "pending";
  const status = VALID_PHASE_STATUSES.includes(rawStatus) ? rawStatus : "pending";
  return {
    phase: num,
    title: entry && entry.title ? String(entry.title) : `Phase ${num}`,
    status,
    startedAt: entry && entry.startedAt ? entry.startedAt : null,
    completedAt: entry && entry.completedAt ? entry.completedAt : null,
    durationMs: entry && Number.isFinite(entry.durationMs) ? entry.durationMs : null,
    reworkCount: entry && Number.isFinite(entry.reworkCount) ? entry.reworkCount : 0,
    debateRounds: entry && Number.isFinite(entry.debateRounds) ? Math.max(0, Math.floor(entry.debateRounds)) : 0,
    blockingReason: entry && entry.blockingReason ? String(entry.blockingReason) : null,
    executorSessionID: entry && entry.executorSessionID ? String(entry.executorSessionID) : null,
    auditorSessionID: entry && entry.auditorSessionID ? String(entry.auditorSessionID) : null,
    artifacts: {
      report: entry && entry.artifacts && entry.artifacts.report ? entry.artifacts.report : null,
      reportSha256: entry && entry.artifacts && entry.artifacts.reportSha256 ? entry.artifacts.reportSha256 : null,
      audit: entry && entry.artifacts && entry.artifacts.audit ? entry.artifacts.audit : null,
      auditSha256: entry && entry.artifacts && entry.artifacts.auditSha256 ? entry.artifacts.auditSha256 : null,
    },
  };
}

/** Build a fresh v1 checkpoint state object for a workflow slug. */
export function createInitialCheckpoint({
  workDir,
  slug = null,
  deliverableRoot = null,
  triageMode = "FULL-2-GATE",
  phases = [],
  gitHeadSha = null,
  workflowId = null,
  startedAt = null,
  nowIso = new Date().toISOString(),
} = {}) {
  const resolvedSlug = slug || (workDir ? path.basename(workDir) : "workflow");
  const normalizedPhases = Array.isArray(phases)
    ? phases.map((p, i) => normalizePhaseEntry(typeof p === "string" ? { phase: i + 1, title: p } : p, i))
    : [];

  return {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    workflowId: workflowId || crypto.randomUUID(),
    slug: resolvedSlug,
    deliverableRoot: deliverableRoot || null,
    triageMode: triageMode === "FAST-TRACK" ? "FAST-TRACK" : "FULL-2-GATE",
    startedAt: startedAt || nowIso,
    updatedAt: nowIso,
    gitHeadSha: gitHeadSha || getGitHeadSha(deliverableRoot),
    currentStage: "plan",
    currentPhase: normalizedPhases.length > 0 ? normalizedPhases[0].phase : 1,
    activeAgent: "maestro",
    planArtifact: null,
    planSha256: null,
    planAuditArtifact: null,
    planAuditVerdict: null,
    lastVerifiedCheckpoint: null,
    phases: normalizedPhases,
  };
}

function validateCheckpointObject(obj) {
  return Boolean(
    obj &&
      typeof obj === "object" &&
      Number(obj.schemaVersion) === CHECKPOINT_SCHEMA_VERSION &&
      Array.isArray(obj.phases)
  );
}

/** Render a concise human-readable STATE.md synchronized with checkpoint state. */
export function renderStateMarkdown(checkpoint) {
  const lines = [
    `# Workflow State — ${checkpoint.slug || "workflow"}`,
    "",
  ];
  if (checkpoint.deliverableRoot) {
    lines.push(`Deliverable Root: ${checkpoint.deliverableRoot}`);
  }
  lines.push(
    `- **Workflow ID**: \`${checkpoint.workflowId || "unknown"}\``,
    `- **Triage Mode**: \`${checkpoint.triageMode || "FULL-2-GATE"}\``,
    `- **Current Stage**: \`${checkpoint.currentStage || "plan"}\``,
    `- **Current Phase**: \`${checkpoint.currentPhase ?? 1}\``,
    `- **Active Agent**: \`${checkpoint.activeAgent || "maestro"}\``,
    `- **Git HEAD**: \`${checkpoint.gitHeadSha || "none"}\``,
    `- **Last Verified**: \`${checkpoint.lastVerifiedCheckpoint ? `Phase ${checkpoint.lastVerifiedCheckpoint.phase} @ ${checkpoint.lastVerifiedCheckpoint.at}` : "none"}\``,
    `- **Started At**: \`${checkpoint.startedAt || checkpoint.updatedAt || ""}\``,
    `- **Updated At**: \`${checkpoint.updatedAt || ""}\``,
    "",
    "| Phase | Title | Status | Report | Audit |",
    "|---:|---|---|---|---|"
  );
  for (const p of checkpoint.phases || []) {
    const rep = p.artifacts && p.artifacts.report ? p.artifacts.report : "-";
    const aud = p.artifacts && p.artifacts.audit ? p.artifacts.audit : "-";
    lines.push(`| ${p.phase} | ${p.title || ""} | \`${p.status}\` | \`${rep}\` | \`${aud}\` |`);
  }
  lines.push("");
  return `${lines.join("\n")}`;
}

function writeAtomicTextFile(targetPath, content) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, content, "utf8");
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = err && err.code;
      const retryable = code === "EPERM" || code === "EBUSY";
      if (!retryable || attempt === maxAttempts - 1) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {}
        throw err;
      }
      syncSleepMs(15 * (attempt + 1));
    }
  }
}

/**
 * Atomically persist checkpoint.v1.json (with .bak snapshot of previous valid state)
 * and keep STATE.md in sync with Deliverable Root intact for workspace-guard.
 */
export function writeCheckpointAtomic(workDir, checkpoint, { syncStateMd = true } = {}) {
  if (!validateCheckpointObject(checkpoint)) {
    throw new Error("Invalid checkpoint object: missing schemaVersion=1 or phases[]");
  }
  fs.mkdirSync(workDir, { recursive: true });
  const { primary, backup, stateMd } = getCheckpointPaths(workDir);

  if (fs.existsSync(primary)) {
    try {
      const existing = JSON.parse(fs.readFileSync(primary, "utf8"));
      if (validateCheckpointObject(existing)) {
        writeAtomicTextFile(backup, `${JSON.stringify(existing, null, 2)}\n`);
      }
    } catch {
      // Do not overwrite good backup with corrupt primary
    }
  }

  const next = {
    ...checkpoint,
    updatedAt: new Date().toISOString(),
  };
  writeAtomicTextFile(primary, `${JSON.stringify(next, null, 2)}\n`);
  if (syncStateMd) {
    writeAtomicTextFile(stateMd, renderStateMarkdown(next));
  }
  return next;
}

function parseDeliverableRootFromStateMd(stateText) {
  if (!stateText) return null;
  const m = stateText.match(/Deliverable\s+Root\s*:\s*(.+)/i);
  return m && m[1] ? m[1].trim().replace(/[`'"]/g, "") : null;
}

function parseWorkflowIdFromStateMd(stateText) {
  if (!stateText) return null;
  const m = stateText.match(/Workflow\s+ID\*\*\s*:\s*`?([^`\r\n]+)`?/i);
  const val = m && m[1] ? m[1].trim() : "";
  if (!val || val.toLowerCase() === "unknown") return null;
  return val;
}

function parseStartedAtFromStateMd(stateText) {
  if (!stateText) return null;
  const m = stateText.match(/Started\s+At\*\*\s*:\s*`?([^`\r\n]+)`?/i);
  const val = m && m[1] ? m[1].trim() : "";
  if (!val || Number.isNaN(Date.parse(val))) return null;
  return val;
}

/** Derive best-effort fallback startedAt from earliest artifact mtime when STATE.md lacks Started At. */
function deriveFallbackStartIsoFromArtifacts(workDir, stateMdPath, files) {
  let minMtimeMs = Infinity;
  const candidates = [];
  if (stateMdPath && fs.existsSync(stateMdPath)) candidates.push(stateMdPath);
  for (const f of files || []) {
    if (f === "01-plan.md" || f === "02-plan-audit.md" || /^phase-\d+-(?:report|audit)\.md$/i.test(f)) {
      candidates.push(path.join(workDir, f));
    }
  }
  for (const fp of candidates) {
    try {
      const mt = fs.statSync(fp).mtimeMs;
      if (Number.isFinite(mt) && mt > 0 && mt < minMtimeMs) minMtimeMs = mt;
    } catch {}
  }
  if (!Number.isFinite(minMtimeMs)) {
    try {
      const dirMt = fs.statSync(workDir).mtimeMs;
      if (Number.isFinite(dirMt) && dirMt > 0) minMtimeMs = dirMt;
    } catch {}
  }
  return Number.isFinite(minMtimeMs) ? new Date(minMtimeMs).toISOString() : new Date().toISOString();
}

function reconstructFromMarkdown(workDir) {
  const slug = path.basename(workDir);
  const { stateMd } = getCheckpointPaths(workDir);
  const stateText = fs.existsSync(stateMd) ? fs.readFileSync(stateMd, "utf8") : "";
  const deliverableRoot = parseDeliverableRootFromStateMd(stateText);
  const parsedWorkflowId = parseWorkflowIdFromStateMd(stateText);
  const stableWorkflowId =
    parsedWorkflowId ||
    `reconstructed-${crypto.createHash("sha256").update(path.resolve(workDir)).digest("hex").slice(0, 12)}`;

  let files = [];
  try {
    files = fs.readdirSync(workDir);
  } catch {}

  const phaseNums = new Set();
  for (const f of files) {
    const m = f.match(/^phase-(\d+)-(?:report|audit)\.md$/i);
    if (m) phaseNums.add(Number(m[1]));
  }
  const sortedNums = [...phaseNums].sort((a, b) => a - b);

  const phases = sortedNums.map((num) => {
    const repName = `phase-${num}-report.md`;
    const audName = `phase-${num}-audit.md`;
    const repPath = path.join(workDir, repName);
    const audPath = path.join(workDir, audName);
    const hasRep = fs.existsSync(repPath);
    const hasAud = fs.existsSync(audPath);
    const repHash = hasRep ? hashArtifactFile(repPath) : { sha256: null };
    const audHash = hasAud ? hashArtifactFile(audPath) : { sha256: null };

    let status = "pending";
    let blockingReason = null;
    let debateRounds = 0;
    if (hasAud) {
      const audText = fs.readFileSync(audPath, "utf8");
      const latestVerdict = parseLatestAuditVerdict(audText);
      if (latestVerdict === "PASS") {
        status = "auditor_passed";
      } else if (latestVerdict === "FIX") {
        status = "auditor_fix_required";
      } else if (latestVerdict === "DEADLOCK") {
        status = "blocked";
        blockingReason = "Planner-Reviewer debate deadlocked after Round 2; user decision required.";
        debateRounds = 2;
      }
    } else if (hasRep) {
      status = "executor_done_unaudited";
    }

    return normalizePhaseEntry(
      {
        phase: num,
        title: `Phase ${num}`,
        status,
        debateRounds,
        blockingReason,
        artifacts: {
          report: hasRep ? repName : null,
          reportSha256: repHash.sha256,
          audit: hasAud ? audName : null,
          auditSha256: audHash.sha256,
        },
      },
      num - 1
    );
  });

  const hasPlan = files.includes("01-plan.md");
  const hasPlanAudit = files.includes("02-plan-audit.md");
  const stableStartedAt =
    parseStartedAtFromStateMd(stateText) || deriveFallbackStartIsoFromArtifacts(workDir, stateMd, files);
  const cp = createInitialCheckpoint({
    workDir,
    slug,
    deliverableRoot,
    phases,
    workflowId: stableWorkflowId,
    startedAt: stableStartedAt,
  });
  cp.planArtifact = hasPlan ? "01-plan.md" : null;
  cp.planAuditArtifact = hasPlanAudit ? "02-plan-audit.md" : null;
  if (hasPlanAudit) {
    try {
      cp.planAuditVerdict = parseLatestAuditVerdict(fs.readFileSync(path.join(workDir, "02-plan-audit.md"), "utf8"));
    } catch {}
  }
  cp.currentStage = hasPlan ? (phases.length > 0 ? "execute" : "plan-audit") : "plan";
  return cp;
}

/**
 * Load checkpoint.v1.json safely with fallback to .bak and conservative markdown reconstruction.
 * Never trusts an unaudited executor report as DONE.
 */
export function readCheckpoint(workDir) {
  const { primary, backup } = getCheckpointPaths(workDir);

  if (fs.existsSync(primary)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(primary, "utf8"));
      if (validateCheckpointObject(parsed)) {
        return { checkpoint: parsed, source: "primary", recoveredFromBackup: false, warning: null };
      }
    } catch {}
  }

  if (fs.existsSync(backup)) {
    try {
      const parsedBak = JSON.parse(fs.readFileSync(backup, "utf8"));
      if (validateCheckpointObject(parsedBak)) {
        return {
          checkpoint: parsedBak,
          source: "backup",
          recoveredFromBackup: true,
          warning: "Primary checkpoint.v1.json missing or corrupt; recovered from checkpoint.v1.json.bak.",
        };
      }
    } catch {}
  }

  const reconstructed = reconstructFromMarkdown(workDir);
  return {
    checkpoint: reconstructed,
    source: "reconstructed",
    recoveredFromBackup: false,
    warning: "No valid checkpoint.v1.json found; conservatively reconstructed state from markdown artifacts.",
  };
}

function findOrCreatePhase(checkpoint, phaseNum) {
  const n = Number(phaseNum);
  let idx = checkpoint.phases.findIndex((p) => Number(p.phase) === n);
  if (idx === -1) {
    checkpoint.phases.push(normalizePhaseEntry({ phase: n }, checkpoint.phases.length));
    idx = checkpoint.phases.length - 1;
  }
  return checkpoint.phases[idx];
}

/** Mark phase execution started by Executor. */
export function markPhaseStarted(checkpoint, phaseNum, { agent = "executor", sessionID = null, nowIso = new Date().toISOString() } = {}) {
  const p = findOrCreatePhase(checkpoint, phaseNum);
  p.status = "running";
  if (!p.startedAt) p.startedAt = nowIso;
  p.blockingReason = null;
  if (sessionID) p.executorSessionID = sessionID;
  checkpoint.currentStage = "execute";
  checkpoint.currentPhase = p.phase;
  checkpoint.activeAgent = agent;
  return checkpoint;
}

/**
 * Mark Executor phase report complete. Always records `executor_done_unaudited`,
 * never `auditor_passed`, so unverified phases cannot skip Auditor review.
 */
export function markExecutorCompleted(
  checkpoint,
  phaseNum,
  { workDir, reportRelPath, sessionID = null, nowIso = new Date().toISOString() } = {}
) {
  const p = findOrCreatePhase(checkpoint, phaseNum);
  const absReport = workDir && reportRelPath ? path.join(workDir, reportRelPath) : null;
  const hash = hashArtifactFile(absReport);
  if (!hash.exists) {
    throw new Error(`Cannot record executor completion without report artifact: ${reportRelPath}`);
  }
  p.status = "executor_done_unaudited";
  if (!p.startedAt) p.startedAt = nowIso;
  p.artifacts.report = reportRelPath;
  p.artifacts.reportSha256 = hash.sha256;
  if (sessionID) p.executorSessionID = sessionID;
  checkpoint.currentStage = "phase-audit";
  checkpoint.currentPhase = p.phase;
  checkpoint.activeAgent = "auditor";
  return checkpoint;
}

/** Record independent Auditor verdict (`PASS`, `FIX`, or `DEADLOCK`) with artifact hash verification. */
export function markAuditorVerdict(
  checkpoint,
  phaseNum,
  { workDir, auditRelPath, verdict, gitHeadSha = null, sessionID = null, blockingReason = null, debateRounds = null, nowIso = new Date().toISOString() } = {}
) {
  const p = findOrCreatePhase(checkpoint, phaseNum);
  const normVerdict = String(verdict || "").toUpperCase();
  const absAudit = workDir && auditRelPath ? path.join(workDir, auditRelPath) : null;
  const hash = hashArtifactFile(absAudit);

  if (normVerdict === "PASS" && !hash.exists) {
    throw new Error(`Cannot mark phase ${phaseNum} PASS without existing audit artifact: ${auditRelPath}`);
  }
  if (hash.exists) {
    p.artifacts.audit = auditRelPath;
    p.artifacts.auditSha256 = hash.sha256;
  }
  if (sessionID) p.auditorSessionID = sessionID;

  if (normVerdict === "PASS") {
    if (Number.isFinite(Number(debateRounds)) && Number(debateRounds) > 0) {
      p.debateRounds = Math.max(Number(p.debateRounds) || 0, Math.floor(Number(debateRounds)));
    }
    p.status = "auditor_passed";
    p.completedAt = nowIso;
    p.blockingReason = null;
    if (p.startedAt) {
      const dur = Date.parse(nowIso) - Date.parse(p.startedAt);
      if (Number.isFinite(dur) && dur >= 0) p.durationMs = dur;
    }
    checkpoint.gitHeadSha = gitHeadSha || getGitHeadSha(checkpoint.deliverableRoot) || checkpoint.gitHeadSha;
    checkpoint.lastVerifiedCheckpoint = {
      phase: p.phase,
      at: nowIso,
      audit: auditRelPath,
      gitHeadSha: checkpoint.gitHeadSha,
    };

    const nextPending = checkpoint.phases.find((item) => item.status !== "auditor_passed");
    if (nextPending) {
      checkpoint.currentPhase = nextPending.phase;
      checkpoint.currentStage = nextPending.status === "executor_done_unaudited" ? "phase-audit" : "execute";
      checkpoint.activeAgent = nextPending.status === "executor_done_unaudited" ? "auditor" : "maestro";
    } else {
      checkpoint.currentStage = "done";
      checkpoint.activeAgent = "maestro";
    }
  } else if (normVerdict === "FIX") {
    if (Number.isFinite(Number(debateRounds)) && Number(debateRounds) > 0) {
      p.debateRounds = Math.max(Number(p.debateRounds) || 0, Math.floor(Number(debateRounds)));
    }
    p.status = "auditor_fix_required";
    p.reworkCount = (Number(p.reworkCount) || 0) + 1;
    p.blockingReason = blockingReason || "Auditor requested fixes";
    checkpoint.currentStage = "execute";
    checkpoint.currentPhase = p.phase;
    checkpoint.activeAgent = "executor";
  } else if (normVerdict === "DEADLOCK") {
    p.status = "blocked";
    p.debateRounds = Math.max(Number(p.debateRounds) || 0, Number.isFinite(Number(debateRounds)) && Number(debateRounds) > 0 ? Math.floor(Number(debateRounds)) : 2);
    p.blockingReason = blockingReason || "Planner-Reviewer debate deadlocked after Round 2; user decision required.";
    checkpoint.currentStage = "blocked";
    checkpoint.currentPhase = p.phase;
    checkpoint.activeAgent = "maestro";
  } else {
    throw new Error(`Unsupported auditor verdict: ${verdict}`);
  }
  return checkpoint;
}

/** Validate recorded artifacts & git HEAD, returning an exact non-repeating resume plan. */
export function validateCheckpointForResume(workDir, { projectDir = null } = {}) {
  const readRes = readCheckpoint(workDir);
  const cp = JSON.parse(JSON.stringify(readRes.checkpoint));
  const issues = [];
  if (readRes.warning) {
    issues.push({ code: readRes.source === "backup" ? "recovered_from_backup" : "reconstructed_from_markdown", phase: null, detail: readRes.warning });
  }

  for (const p of cp.phases || []) {
    if (p.artifacts && p.artifacts.report) {
      const repInfo = hashArtifactFile(path.join(workDir, p.artifacts.report));
      if (!repInfo.exists) {
        issues.push({ code: "artifact_missing", phase: p.phase, artifact: p.artifacts.report });
        if (p.status === "executor_done_unaudited") p.status = "pending";
      } else if (p.artifacts.reportSha256 && repInfo.sha256 !== p.artifacts.reportSha256) {
        issues.push({ code: "artifact_drifted", phase: p.phase, artifact: p.artifacts.report });
      }
    }
    if (p.artifacts && p.artifacts.audit) {
      const audInfo = hashArtifactFile(path.join(workDir, p.artifacts.audit));
      if (!audInfo.exists) {
        issues.push({ code: "artifact_missing", phase: p.phase, artifact: p.artifacts.audit });
        if (p.status === "auditor_passed") {
          p.status = p.artifacts.report && hashArtifactFile(path.join(workDir, p.artifacts.report)).exists
            ? "executor_done_unaudited"
            : "pending";
        }
      } else if (p.artifacts.auditSha256 && audInfo.sha256 !== p.artifacts.auditSha256) {
        issues.push({ code: "artifact_drifted", phase: p.phase, artifact: p.artifacts.audit });
        if (p.status === "auditor_passed") {
          p.status = "executor_done_unaudited";
        }
      }
    }
  }

  const liveGitSha = getGitHeadSha(projectDir || cp.deliverableRoot);
  if (cp.gitHeadSha && liveGitSha && cp.gitHeadSha !== liveGitSha) {
    issues.push({
      code: "git_head_drifted",
      phase: null,
      expectedSha: cp.gitHeadSha,
      actualSha: liveGitSha,
    });
  }

  const skippedVerifiedPhases = [];
  let nextAction = "plan";
  let nextPhase = null;
  let reason = "No phases recorded yet; start or verify planning.";

  if (cp.phases && cp.phases.length > 0) {
    let target = null;
    for (const p of cp.phases) {
      if (p.status === "auditor_passed") {
        skippedVerifiedPhases.push(p.phase);
        continue;
      }
      target = p;
      break;
    }

    if (!target) {
      nextAction = "done";
      reason = `All ${cp.phases.length} phase(s) are auditor_passed with verified artifacts.`;
    } else {
      nextPhase = target.phase;
      if (target.status === "executor_done_unaudited") {
        nextAction = "phase-audit";
        reason = `Phase ${target.phase} report exists without auditor PASS; resume at Auditor verification.`;
      } else if (target.status === "blocked") {
        nextAction = "blocked";
        reason = target.blockingReason || `Phase ${target.phase} is blocked.`;
      } else {
        nextAction = "execute";
        reason = `Resume Phase ${target.phase} (${target.status}) without repeating verified phases [${skippedVerifiedPhases.join(", ")}].`;
      }
    }
  } else if (cp.planArtifact && hashArtifactFile(path.join(workDir, cp.planArtifact)).exists) {
    if (cp.triageMode === "FULL-2-GATE" && !cp.planAuditArtifact) {
      nextAction = "plan-audit";
      reason = "01-plan.md exists without 02-plan-audit.md; run 1-pass Auditor PLAN_AUDIT.";
    } else if (cp.planAuditArtifact && cp.planAuditVerdict === "DEADLOCK") {
      nextAction = "blocked";
      reason = "Plan debate deadlocked after Round 2; user decision required before execution.";
    } else if (cp.planAuditArtifact && cp.planAuditVerdict === "REVISE") {
      nextAction = "plan-audit";
      reason = "02-plan-audit.md returned REVISE; resolve or rebut blocking issues before execution.";
    } else {
      nextAction = "execute";
      nextPhase = 1;
      reason = "Plan ready; start Phase 1 execution.";
    }
  }

  return {
    checkpoint: cp,
    source: readRes.source,
    liveGitSha,
    issues,
    resumePlan: {
      nextAction,
      nextPhase,
      skippedVerifiedPhases,
      reason,
      issues,
    },
  };
}

function readLockPayloadWithRetry(lockPath) {
  for (let i = 0; i < 3; i++) {
    try {
      const raw = fs.readFileSync(lockPath, "utf8");
      if (raw && raw.trim()) {
        return { parsed: JSON.parse(raw), vanished: false };
      }
    } catch (err) {
      if (err && err.code === "ENOENT") return { parsed: null, vanished: true };
    }
    if (i < 2) syncSleepMs(15);
  }
  return { parsed: null, vanished: false };
}

/** Acquire exclusive atomic lock to prevent duplicate `/resume` execution on the same slug. */
export function acquireResumeLock(
  workDir,
  { ownerId, pid = process.pid, ttlMs = DEFAULT_RESUME_LOCK_TTL_MS, emptyGraceMs = EMPTY_LOCK_GRACE_MS } = {}
) {
  fs.mkdirSync(workDir, { recursive: true });
  const { lock: lockPath } = getCheckpointPaths(workDir);
  const id = typeof ownerId === "string" && ownerId.trim() ? ownerId.trim() : crypto.randomUUID();
  const payload = {
    ownerId: id,
    pid,
    acquiredAtMs: Date.now(),
    expiresAtMs: Date.now() + Math.max(1000, Number(ttlMs) || DEFAULT_RESUME_LOCK_TTL_MS),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      try {
        fs.writeFileSync(fd, JSON.stringify(payload), "utf8");
      } finally {
        fs.closeSync(fd);
      }
      return { lockPath, ...payload };
    } catch (err) {
      if (!err || err.code !== "EEXIST") throw err;
      const { parsed: existing, vanished } = readLockPayloadWithRetry(lockPath);
      if (vanished) continue;

      let deadOwner = false;
      let existingPid = 0;
      if (!existing) {
        try {
          const st = fs.statSync(lockPath);
          deadOwner = Date.now() - st.mtimeMs >= emptyGraceMs;
        } catch (statErr) {
          if (statErr && statErr.code === "ENOENT") continue;
        }
      } else {
        existingPid = Number(existing.pid) ? Number(existing.pid) : 0;
        const expired = Number(existing.expiresAtMs) > 0 && Date.now() > Number(existing.expiresAtMs);
        deadOwner = expired || (existingPid > 0 && !isPidAlive(existingPid));
      }

      if (deadOwner) {
        try {
          fs.unlinkSync(lockPath);
          continue;
        } catch {}
      }
      throw new CheckpointResumeLockError(
        `Workflow resume already locked by owner '${existing && existing.ownerId ? existing.ownerId : "unknown"}' (pid=${existingPid})`,
        { lockPath, ownerId: existing ? existing.ownerId : "", pid: existingPid }
      );
    }
  }
  throw new CheckpointResumeLockError("Failed to acquire checkpoint resume lock", { lockPath });
}

/** Release checkpoint resume lock only if held by the caller's ownerId. */
export function releaseResumeLock(workDir, ownerId) {
  const normOwner = typeof ownerId === "string" ? ownerId.trim() : "";
  if (!normOwner) return false;
  const { lock: lockPath } = getCheckpointPaths(workDir);
  try {
    if (!fs.existsSync(lockPath)) return false;
    const parsed = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    if (!parsed || parsed.ownerId !== normOwner) {
      return false;
    }
    fs.unlinkSync(lockPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Derive verified workflow progress strictly from checkpoint state and artifact checks.
 * Never invents progress percentages or estimated ETAs.
 */
export function deriveWorkflowProgress(workDir, { projectDir = null, nowMs = Date.now() } = {}) {
  const validation = validateCheckpointForResume(workDir, { projectDir });
  const cp = validation.checkpoint;
  const phases = cp.phases || [];

  const verifiedPhases = phases.filter((p) => p.status === "auditor_passed").map((p) => p.phase);
  const unauditedPhases = phases.filter((p) => p.status === "executor_done_unaudited").map((p) => p.phase);
  const fixRequiredPhases = phases.filter((p) => p.status === "auditor_fix_required").map((p) => p.phase);
  const blockedPhases = phases.filter((p) => p.status === "blocked" || p.status === "failed").map((p) => p.phase);
  const pendingPhases = phases.filter((p) => p.status === "pending" || p.status === "running").map((p) => p.phase);

  const startedMs = cp.startedAt ? Date.parse(cp.startedAt) : NaN;
  const elapsedMs = Number.isFinite(startedMs) && nowMs >= startedMs ? nowMs - startedMs : null;

  const phaseDurations = {};
  for (const p of phases) {
    if (Number.isFinite(p.durationMs)) {
      phaseDurations[p.phase] = p.durationMs;
    } else if (p.startedAt && p.status === "running") {
      const s = Date.parse(p.startedAt);
      if (Number.isFinite(s) && nowMs >= s) phaseDurations[p.phase] = nowMs - s;
    }
  }

  const blockingConditions = [];
  for (const p of phases) {
    if (p.blockingReason) blockingConditions.push(`Phase ${p.phase}: ${p.blockingReason}`);
  }
  for (const iss of validation.issues) {
    blockingConditions.push(`${iss.code}${iss.phase ? ` (Phase ${iss.phase})` : ""}${iss.artifact ? `: ${iss.artifact}` : ""}`);
  }

  return {
    slug: cp.slug,
    workflowId: cp.workflowId,
    source: validation.source,
    triageMode: cp.triageMode,
    currentStage: cp.currentStage,
    currentPhase: cp.currentPhase,
    activeAgent: cp.activeAgent,
    totalPhases: phases.length,
    verifiedPhases,
    unauditedPhases,
    fixRequiredPhases,
    blockedPhases,
    pendingPhases,
    elapsedMs,
    phaseDurations,
    lastVerifiedCheckpoint: cp.lastVerifiedCheckpoint,
    blockingConditions,
    resumePlan: validation.resumePlan,
  };
}

function parseCliFlags(args) {
  const flags = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      flags._.push(a);
    }
  }
  return flags;
}

function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  const workDir = args[1];
  const usage =
    "Usage: node lib/checkpoint.js <inspect|resume-plan|init|mark-started|mark-executor|mark-auditor|lock|unlock> <workDir> [options] [--json]";
  if (!cmd || !workDir || cmd.startsWith("-")) {
    console.error(usage);
    process.exit(1);
  }

  const flags = parseCliFlags(args.slice(2));
  const asJson = flags.json === true;
  const projectDir = typeof flags.project === "string" ? flags.project : null;

  try {
    let out;
    if (cmd === "inspect") {
      out = deriveWorkflowProgress(workDir, { projectDir });
    } else if (cmd === "resume-plan") {
      out = validateCheckpointForResume(workDir, { projectDir }).resumePlan;
    } else if (cmd === "init") {
      const phases = typeof flags.phases === "string"
        ? flags.phases.split(",").map((t) => t.trim()).filter(Boolean)
        : [];
      const cp = createInitialCheckpoint({
        workDir,
        slug: typeof flags.slug === "string" ? flags.slug : null,
        deliverableRoot: typeof flags.deliverable === "string" ? flags.deliverable : projectDir,
        triageMode: typeof flags.triage === "string" ? flags.triage : "FULL-2-GATE",
        phases,
      });
      out = writeCheckpointAtomic(workDir, cp);
    } else if (cmd === "mark-started") {
      const phaseNum = Number(flags.phase);
      if (!Number.isInteger(phaseNum) || phaseNum < 1) throw new Error("--phase <N> is required");
      const { checkpoint } = readCheckpoint(workDir);
      markPhaseStarted(checkpoint, phaseNum, {
        agent: typeof flags.agent === "string" ? flags.agent : "executor",
        sessionID: typeof flags.session === "string" ? flags.session : null,
      });
      out = writeCheckpointAtomic(workDir, checkpoint);
    } else if (cmd === "mark-executor") {
      const phaseNum = Number(flags.phase);
      if (!Number.isInteger(phaseNum) || phaseNum < 1) throw new Error("--phase <N> is required");
      if (typeof flags.report !== "string" || !flags.report) throw new Error("--report <relPath> is required");
      const { checkpoint } = readCheckpoint(workDir);
      markExecutorCompleted(checkpoint, phaseNum, {
        workDir,
        reportRelPath: flags.report,
        sessionID: typeof flags.session === "string" ? flags.session : null,
      });
      out = writeCheckpointAtomic(workDir, checkpoint);
    } else if (cmd === "mark-auditor") {
      const phaseNum = Number(flags.phase);
      if (!Number.isInteger(phaseNum) || phaseNum < 1) throw new Error("--phase <N> is required");
      if (typeof flags.audit !== "string" || !flags.audit) throw new Error("--audit <relPath> is required");
      if (typeof flags.verdict !== "string" || !flags.verdict) throw new Error("--verdict <PASS|FIX|DEADLOCK> is required");
      const { checkpoint } = readCheckpoint(workDir);
      markAuditorVerdict(checkpoint, phaseNum, {
        workDir,
        auditRelPath: flags.audit,
        verdict: flags.verdict,
        gitHeadSha: typeof flags["git-head"] === "string" ? flags["git-head"] : null,
        blockingReason: typeof flags.reason === "string" ? flags.reason : null,
        sessionID: typeof flags.session === "string" ? flags.session : null,
      });
      out = writeCheckpointAtomic(workDir, checkpoint);
    } else if (cmd === "lock") {
      out = acquireResumeLock(workDir, {
        ownerId: typeof flags.owner === "string" && flags.owner.trim() ? flags.owner.trim() : undefined,
        ttlMs: flags["ttl-ms"] ? Number(flags["ttl-ms"]) : undefined,
      });
    } else if (cmd === "unlock") {
      if (typeof flags.owner !== "string" || !flags.owner.trim()) {
        throw new Error("--owner <id> is required");
      }
      out = { released: releaseResumeLock(workDir, flags.owner.trim()) };
    } else {
      console.error(`Unknown subcommand '${cmd}'.\n${usage}`);
      process.exit(1);
    }

    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`Workflow: ${out.slug || path.basename(workDir)} | Stage: ${out.currentStage || out.nextAction || cmd}`);
      if (out.ownerId) {
        console.log(`Lock Owner: ${out.ownerId}`);
      }
      if (out.verifiedPhases) {
        console.log(`Verified: [${out.verifiedPhases.join(", ")}] | Unaudited: [${out.unauditedPhases.join(", ")}] | Pending: [${out.pendingPhases.join(", ")}]`);
      }
      if (out.reason) console.log(`Resume: ${out.nextAction} -> ${out.reason}`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : String(err));
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}

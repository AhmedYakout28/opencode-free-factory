import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { isPathInsideRoot, normalizeFsPath } from "./workspace-guard.js";

const WRITE_CAPABLE_AGENTS = new Set(["executor", "build"]);

const TEMP_QA_BASENAME_PATTERNS = [
  /^qa-[a-z0-9._-]+\.(?:mjs|js|cjs)$/i,
  /^test_[a-z0-9._-]+\.(?:mjs|js|cjs)$/i,
  /^apply-fixes\.(?:mjs|js|cjs)$/i,
  /^phase-\d+-(?:audit|report)\.md$/i,
  /^\d{2}-remaining-fixes\.md$/i,
  /^verify_tmp_[a-z0-9._-]+\.(?:mjs|js|cjs|html)$/i,
];

export class ExecutorConcurrencyError extends Error {
  constructor(
    message,
    { activeSessionID = "", activeDescription = "", startedAt = 0, agent = "executor" } = {}
  ) {
    super(message);
    this.name = "ExecutorConcurrencyError";
    this.code = "EXECUTOR_CONCURRENCY_BLOCKED";
    this.activeSessionID = activeSessionID;
    this.activeDescription = activeDescription;
    this.startedAt = startedAt;
    this.agent = agent;
  }
}

export function isWriteCapableAgent(agent) {
  return WRITE_CAPABLE_AGENTS.has(String(agent || "").trim().toLowerCase());
}

export function extractPreviewServerPatterns(command) {
  const cmd = String(command || "");
  if (!cmd.trim()) return [];
  const patterns = [
    { name: "python-http-server", re: /\bpython(?:3(?:\.\d+)?)?\s+(?:-\w+\s+)*-m\s+http\.server\b/i },
    { name: "http-server", re: /\b(?:npx(?:\s+--yes)?\s+)?http-server\b/i },
    { name: "npx-serve", re: /\bnpx(?:\s+--yes)?\s+serve\b/i },
  ];
  return patterns.filter((p) => p.re.test(cmd)).map((p) => p.name);
}

export function isTempQaArtifactPath(filePath, deliverableRoot = null, workDir = null) {
  if (!filePath || typeof filePath !== "string") return false;
  const norm = normalizeFsPath(filePath);
  if (workDir && isPathInsideRoot(norm, workDir)) {
    return false;
  }
  if (deliverableRoot) {
    const toolsDir = path.join(deliverableRoot, "tools");
    const assetsDir = path.join(deliverableRoot, "assets");
    const srcDir = path.join(deliverableRoot, "src");
    if (isPathInsideRoot(norm, toolsDir) || isPathInsideRoot(norm, assetsDir) || isPathInsideRoot(norm, srcDir)) {
      return false;
    }
  }
  const base = path.basename(norm);
  return TEMP_QA_BASENAME_PATTERNS.some((re) => re.test(base));
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    if (err && err.code === "EPERM") return true;
    return false;
  }
}

export function terminatePid(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return { pid: n, stopped: true, alreadyDead: true };
  if (!isPidAlive(n)) return { pid: n, stopped: true, alreadyDead: true };

  if (process.platform === "win32") {
    try {
      execFileSync("taskkill", ["/T", "/F", "/PID", String(n)], { stdio: "ignore", windowsHide: true });
    } catch {
      try {
        process.kill(n, "SIGKILL");
      } catch {}
    }
  } else {
    try {
      process.kill(n, "SIGTERM");
    } catch {}
    if (isPidAlive(n)) {
      try {
        process.kill(n, "SIGKILL");
      } catch {}
    }
  }

  return { pid: n, stopped: !isPidAlive(n), alreadyDead: false };
}

export function cleanupPreviewProcesses(pids = []) {
  const results = [];
  const seen = new Set();
  for (const raw of pids) {
    const pid = Number(raw);
    if (!Number.isInteger(pid) || pid <= 0 || seen.has(pid)) continue;
    seen.add(pid);
    results.push(terminatePid(pid));
  }
  return results;
}

export function cleanupTempQaArtifacts({ trackedPaths = [], deliverableRoot = null, workDir = null } = {}) {
  const removed = [];
  const skipped = [];
  const candidates = new Set();

  for (const p of trackedPaths) {
    if (p && typeof p === "string") candidates.add(normalizeFsPath(p));
  }

  if (deliverableRoot && fs.existsSync(deliverableRoot)) {
    try {
      const entries = fs.readdirSync(deliverableRoot, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isFile()) continue;
        const full = normalizeFsPath(path.join(deliverableRoot, ent.name));
        if (isTempQaArtifactPath(full, deliverableRoot, workDir)) {
          candidates.add(full);
        }
      }
    } catch {}
  }

  for (const cand of candidates) {
    if (!isTempQaArtifactPath(cand, deliverableRoot, workDir)) {
      skipped.push(cand);
      continue;
    }
    try {
      if (fs.existsSync(cand)) {
        fs.unlinkSync(cand);
        removed.push(cand);
      }
    } catch {
      skipped.push(cand);
    }
  }

  return { removed, skipped };
}

function writeLockAtomic(lockPath, data) {
  const dir = path.dirname(lockPath);
  if (dir && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${lockPath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
  const payload = JSON.stringify(data, null, 2) + "\n";
  try {
    fs.writeFileSync(tmpPath, payload, "utf8");
    fs.renameSync(tmpPath, lockPath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    fs.writeFileSync(lockPath, payload, "utf8");
  }
}

export function createExecutorGuard({ defaultLockPath = null } = {}) {
  let activeLease = null;
  const sessionArtifacts = new Map();
  const sessionPids = new Map();

  const ensureSet = (map, key) => {
    if (!key) return null;
    let s = map.get(key);
    if (!s) {
      s = new Set();
      map.set(key, s);
    }
    return s;
  };

  const readDiskLock = (lockPath) => {
    try {
      if (!lockPath || !fs.existsSync(lockPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  };

  const acquire = ({
    leaseId = crypto.randomUUID(),
    sessionID = "",
    parentSessionID = "",
    agent = "",
    description = "",
    lockPath = defaultLockPath,
    nowMs = Date.now(),
    workDir = null,
    deliverableRoot = null,
  } = {}) => {
    if (!isWriteCapableAgent(agent)) {
      return null;
    }

    if (activeLease) {
      if (activeLease.pid && activeLease.pid !== process.pid && !isPidAlive(activeLease.pid)) {
        activeLease = null;
      } else {
        throw new ExecutorConcurrencyError(
          `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): write-capable '${activeLease.agent}' (${activeLease.childSessionID || activeLease.sessionID || activeLease.leaseId}) is already active.`,
          {
            activeSessionID: activeLease.childSessionID || activeLease.sessionID || activeLease.leaseId,
            activeDescription: activeLease.description,
            startedAt: activeLease.startedAt,
            agent: activeLease.agent,
          }
        );
      }
    }

    if (lockPath) {
      const disk = readDiskLock(lockPath);
      if (disk && disk.leaseId) {
        if (disk.pid && !isPidAlive(disk.pid)) {
          try {
            fs.unlinkSync(lockPath);
          } catch {}
        } else {
          throw new ExecutorConcurrencyError(
            `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): lock held by active '${disk.agent || "executor"}' (${disk.childSessionID || disk.sessionID || disk.leaseId}).`,
            {
              activeSessionID: disk.childSessionID || disk.sessionID || disk.leaseId,
              activeDescription: disk.description || "",
              startedAt: Number(disk.startedAt) || 0,
              agent: disk.agent || "executor",
            }
          );
        }
      }
    }

    activeLease = {
      leaseId,
      sessionID: String(sessionID || ""),
      childSessionID: "",
      parentSessionID: String(parentSessionID || sessionID || ""),
      agent: String(agent).trim().toLowerCase(),
      description: String(description || ""),
      pid: process.pid,
      startedAt: nowMs,
      lockPath: lockPath || null,
      workDir: workDir ? normalizeFsPath(workDir) : null,
      deliverableRoot: deliverableRoot ? normalizeFsPath(deliverableRoot) : null,
    };

    if (lockPath) {
      writeLockAtomic(lockPath, {
        leaseId: activeLease.leaseId,
        sessionID: activeLease.sessionID,
        childSessionID: activeLease.childSessionID,
        parentSessionID: activeLease.parentSessionID,
        agent: activeLease.agent,
        description: activeLease.description,
        pid: activeLease.pid,
        startedAt: activeLease.startedAt,
      });
    }

    return { ...activeLease };
  };

  const bindChildSession = (leaseId, childSessionID) => {
    if (!activeLease || activeLease.leaseId !== leaseId || !childSessionID) return;
    activeLease.childSessionID = String(childSessionID);
    if (activeLease.lockPath) {
      writeLockAtomic(activeLease.lockPath, {
        leaseId: activeLease.leaseId,
        sessionID: activeLease.sessionID,
        childSessionID: activeLease.childSessionID,
        parentSessionID: activeLease.parentSessionID,
        agent: activeLease.agent,
        description: activeLease.description,
        pid: activeLease.pid,
        startedAt: activeLease.startedAt,
      });
    }
  };

  const trackCreatedArtifact = (sessionKey, filePath, deliverableRoot = null, workDir = null) => {
    if (!filePath || typeof filePath !== "string") return false;
    const effRoot = deliverableRoot || (activeLease && activeLease.deliverableRoot) || null;
    const effWork = workDir || (activeLease && activeLease.workDir) || null;
    if (!isTempQaArtifactPath(filePath, effRoot, effWork)) return false;
    const norm = normalizeFsPath(filePath);
    const key = String(sessionKey || (activeLease && (activeLease.childSessionID || activeLease.leaseId)) || "__global__");
    ensureSet(sessionArtifacts, key).add(norm);
    return true;
  };

  const registerPreviewPid = (sessionKey, pid) => {
    const n = Number(pid);
    if (!Number.isInteger(n) || n <= 0) return false;
    const key = String(sessionKey || (activeLease && (activeLease.childSessionID || activeLease.leaseId)) || "__global__");
    ensureSet(sessionPids, key).add(n);
    return true;
  };

  const runCleanup = ({
    sessionKeys = [],
    reason = "success",
    deliverableRoot = null,
    workDir = null,
  } = {}) => {
    const keys = new Set(
      (Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys]).filter(Boolean).map(String)
    );
    if (activeLease) {
      if (activeLease.leaseId) keys.add(activeLease.leaseId);
      if (activeLease.childSessionID) keys.add(activeLease.childSessionID);
      if (activeLease.sessionID) keys.add(activeLease.sessionID);
    }

    const pids = [];
    const artifacts = [];
    for (const k of keys) {
      const pSet = sessionPids.get(k);
      if (pSet) {
        pids.push(...pSet);
        sessionPids.delete(k);
      }
      const aSet = sessionArtifacts.get(k);
      if (aSet) {
        artifacts.push(...aSet);
        sessionArtifacts.delete(k);
      }
    }

    const effRoot = deliverableRoot || (activeLease && activeLease.deliverableRoot) || null;
    const effWork = workDir || (activeLease && activeLease.workDir) || null;
    const pidResults = cleanupPreviewProcesses(pids);
    const fileResults = cleanupTempQaArtifacts({
      trackedPaths: artifacts,
      deliverableRoot: effRoot,
      workDir: effWork,
    });

    return {
      reason,
      pidsStopped: pidResults.filter((r) => r.stopped).map((r) => r.pid),
      pidResults,
      filesRemoved: fileResults.removed,
      filesSkipped: fileResults.skipped,
    };
  };

  const release = (leaseId) => {
    if (!activeLease) return false;
    if (leaseId && activeLease.leaseId !== leaseId) return false;
    const lockPath = activeLease.lockPath;
    activeLease = null;
    if (lockPath && fs.existsSync(lockPath)) {
      try {
        const disk = readDiskLock(lockPath);
        if (!disk || !leaseId || disk.leaseId === leaseId) {
          fs.unlinkSync(lockPath);
        }
      } catch {}
    }
    return true;
  };

  const getActiveLease = () => (activeLease ? { ...activeLease } : null);

  return {
    acquire,
    bindChildSession,
    trackCreatedArtifact,
    registerPreviewPid,
    runCleanup,
    release,
    getActiveLease,
  };
}

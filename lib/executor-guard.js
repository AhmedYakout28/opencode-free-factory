import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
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

function syncSleepMs(ms) {
  const dur = Math.max(1, Number(ms) || 1);
  try {
    const sab = new SharedArrayBuffer(4);
    const view = new Int32Array(sab);
    Atomics.wait(view, 0, 0, dur);
  } catch {
    const until = Date.now() + dur;
    while (Date.now() < until) {
      // Fallback yield
    }
  }
}

const defaultAsyncSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function getProcessIdentity(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  if (!isPidAlive(n)) return null;

  try {
    if (process.platform === "win32") {
      const winPs = path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe"
      );
      const psExe = fs.existsSync(winPs) ? winPs : "powershell";
      const script = `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${n}'; if($p){[pscustomobject]@{pid=[int]$p.ProcessId;creationTime=([datetime]$p.CreationDate).ToUniversalTime().ToString('o');commandLine=[string]$p.CommandLine}|ConvertTo-Json -Compress}`;
      const out = execFileSync(psExe, ["-NoProfile", "-NonInteractive", "-Command", script], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
      }).trim();
      if (!out) return null;
      const parsed = JSON.parse(out);
      return parsed && parsed.creationTime
        ? {
            pid: n,
            creationTime: String(parsed.creationTime),
            commandLine: String(parsed.commandLine || ""),
          }
        : null;
    }

    const out = execFileSync("ps", ["-o", "lstart=,args=", "-p", String(n)], {
      encoding: "utf8",
      timeout: 5000,
    }).trim();
    if (!out) return null;
    // POSIX `lstart` is 5 whitespace-separated fields (e.g. `Mon Dec  7 01:30:00 2026`), followed by `args`
    const m = out.match(/^([A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4})\s+([\s\S]*)$/);
    if (m) {
      return {
        pid: n,
        creationTime: m[1].replace(/\s+/g, " ").trim(),
        commandLine: m[2].trim(),
      };
    }
    return { pid: n, creationTime: out.slice(0, 24).trim(), commandLine: out.slice(24).trim() };
  } catch {
    return null;
  }
}

export function spawnOwnedPreviewProcess({
  command = process.execPath,
  args = [],
  cwd = process.cwd(),
  env = process.env,
  commandFingerprint = "",
  ownershipToken = crypto.randomUUID(),
  identityFn = getProcessIdentity,
} = {}) {
  const child = spawn(command, args, {
    cwd,
    env: {
      ...env,
      OPENCODE_PREVIEW_OWNER_TOKEN: ownershipToken,
    },
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();

  let identity = identityFn(child.pid);
  if (!identity && isPidAlive(child.pid)) {
    syncSleepMs(50);
    identity = identityFn(child.pid);
  }
  const derivedFingerprint =
    commandFingerprint ||
    (Array.isArray(args) && args.length > 0 ? String(args[args.length - 1]).slice(0, 64) : path.basename(command));

  return {
    pid: child.pid,
    owned: Boolean(identity && identity.creationTime),
    ownershipToken,
    processCreationTime: identity ? identity.creationTime : "",
    commandFingerprint: derivedFingerprint,
    startedAt: Date.now(),
  };
}

export function verifyOwnedProcessIdentity(record, { identityFn = getProcessIdentity } = {}) {
  if (!record || typeof record !== "object") {
    return { verified: false, reason: "invalid_record" };
  }
  if (record.owned !== true || !record.ownershipToken || !record.processCreationTime || !record.commandFingerprint) {
    return { verified: false, reason: "missing_ownership_metadata" };
  }
  const n = Number(record.pid);
  if (!Number.isInteger(n) || n <= 0) {
    return { verified: false, reason: "invalid_pid" };
  }

  const live = identityFn(n);
  if (!live || !live.creationTime) {
    return { verified: false, reason: "process_not_found" };
  }
  if (String(live.creationTime) !== String(record.processCreationTime)) {
    return { verified: false, reason: "creation_time_mismatch" };
  }
  if (!String(live.commandLine || "").includes(String(record.commandFingerprint))) {
    return { verified: false, reason: "command_fingerprint_mismatch" };
  }
  return { verified: true, live };
}

function defaultSignalKill(pid, signal, platform = process.platform) {
  if (platform === "win32") {
    if (signal === "SIGTERM") {
      try {
        execFileSync("taskkill", ["/T", "/PID", String(pid)], { stdio: "ignore", windowsHide: true });
      } catch {}
      return;
    }
    try {
      execFileSync("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore", windowsHide: true });
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
    return;
  }

  try {
    process.kill(pid, signal);
  } catch (err) {
    if (!err || err.code !== "ESRCH") throw err;
  }
}

export async function terminateOwnedProcess(
  record,
  {
    graceMs = 1000,
    pollMs = 50,
    platform = process.platform,
    identityFn = getProcessIdentity,
    killFn = defaultSignalKill,
    isAliveFn = isPidAlive,
    sleepFn = defaultAsyncSleep,
  } = {}
) {
  const n = Number(record && record.pid);
  const check = verifyOwnedProcessIdentity(record, { identityFn });
  if (!check.verified) {
    return { pid: n, stopped: false, refused: true, reason: check.reason };
  }

  if (!isAliveFn(n)) {
    return { pid: n, stopped: true, refused: false, alreadyDead: true };
  }

  // Send graceful shutdown first and allow a real grace period before forced kill
  killFn(n, "SIGTERM", platform);

  const effectiveGrace = platform === "win32" ? Math.min(Math.max(0, graceMs), 350) : Math.max(0, graceMs);
  const deadline = Date.now() + effectiveGrace;
  let alive = isAliveFn(n);
  while (alive && Date.now() < deadline) {
    await sleepFn(Math.min(pollMs, Math.max(1, deadline - Date.now())));
    alive = isAliveFn(n);
  }

  if (!alive) {
    return { pid: n, stopped: true, refused: false, signal: "SIGTERM", escalated: false };
  }

  // Re-verify process identity right before SIGKILL/force to prevent PID-reuse mistakes
  const reverify = verifyOwnedProcessIdentity(record, { identityFn });
  if (!reverify.verified) {
    return { pid: n, stopped: false, refused: true, reason: `reverify_${reverify.reason}` };
  }

  killFn(n, "SIGKILL", platform);
  const killDeadline = Date.now() + 400;
  alive = isAliveFn(n);
  while (alive && Date.now() < killDeadline) {
    await sleepFn(25);
    alive = isAliveFn(n);
  }

  return { pid: n, stopped: !alive, refused: false, signal: "SIGKILL", escalated: true };
}

export async function cleanupPreviewProcesses(ownedRecords = [], opts = {}) {
  const results = [];
  const seen = new Set();
  for (const rec of ownedRecords) {
    if (!rec || typeof rec !== "object") continue;
    const key = `${rec.pid}:${rec.ownershipToken || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(await terminateOwnedProcess(rec, opts));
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

export function createExecutorGuard({ defaultLockPath = null } = {}) {
  let activeLease = null;
  const sessionArtifacts = new Map();
  const sessionOwnedProcs = new Map();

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
    nonce = crypto.randomUUID(),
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

    const leaseData = {
      leaseId,
      nonce,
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
      const dir = path.dirname(lockPath);
      if (dir && !fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let acquiredFile = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        let fd = null;
        try {
          fd = fs.openSync(lockPath, "wx");
          try {
            const payload =
              JSON.stringify(
                {
                  leaseId: leaseData.leaseId,
                  nonce: leaseData.nonce,
                  sessionID: leaseData.sessionID,
                  childSessionID: leaseData.childSessionID,
                  parentSessionID: leaseData.parentSessionID,
                  agent: leaseData.agent,
                  description: leaseData.description,
                  pid: leaseData.pid,
                  startedAt: leaseData.startedAt,
                },
                null,
                2
              ) + "\n";
            fs.writeSync(fd, payload, 0, "utf8");
            if (typeof fs.fsyncSync === "function") {
              fs.fsyncSync(fd);
            }
          } finally {
            fs.closeSync(fd);
          }
          acquiredFile = true;
          break;
        } catch (err) {
          if (!err || err.code !== "EEXIST") {
            throw err;
          }

          let stat = null;
          try {
            stat = fs.statSync(lockPath);
          } catch {
            // Lock vanished between openSync(wx) and statSync -> retry cleanly
            continue;
          }

          const disk = readDiskLock(lockPath);
          // Never steal an initializing lockfile written <2s ago before JSON flush
          if (!disk && Date.now() - stat.mtimeMs < 2000) {
            throw new ExecutorConcurrencyError(
              `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): another process is initializing lockfile.`,
              { activeSessionID: "initializing", activeDescription: "", startedAt: stat.mtimeMs, agent: "executor" }
            );
          }

          if (disk && disk.pid && isPidAlive(disk.pid)) {
            throw new ExecutorConcurrencyError(
              `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): lock held by active '${disk.agent || "executor"}' pid=${disk.pid} (${disk.childSessionID || disk.sessionID || disk.leaseId}).`,
              {
                activeSessionID: disk.childSessionID || disk.sessionID || disk.leaseId,
                activeDescription: disk.description || "",
                startedAt: Number(disk.startedAt) || 0,
                agent: disk.agent || "executor",
              }
            );
          }

          // Confirmed dead PID or orphaned corrupt >2s stale lock -> race-safe rename quarantine
          const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
          try {
            fs.renameSync(lockPath, staleClaim);
            try {
              const claimed = readDiskLock(staleClaim);
              if (!claimed || !claimed.pid || !isPidAlive(claimed.pid)) {
                fs.unlinkSync(staleClaim);
              }
            } catch {}
            continue;
          } catch {
            // Another racer quarantined or recreated lockPath first -> brief pause before retry
            syncSleepMs(5);
          }
        }
      }

      if (!acquiredFile) {
        const disk = readDiskLock(lockPath);
        throw new ExecutorConcurrencyError(
          `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): lock held by active contender.`,
          {
            activeSessionID: (disk && (disk.childSessionID || disk.sessionID || disk.leaseId)) || "contended",
            activeDescription: (disk && disk.description) || "",
            startedAt: (disk && Number(disk.startedAt)) || 0,
            agent: (disk && disk.agent) || "executor",
          }
        );
      }
    }

    activeLease = leaseData;
    return { ...activeLease };
  };

  const bindChildSession = (leaseId, childSessionID) => {
    if (!activeLease || activeLease.leaseId !== leaseId || !childSessionID) return;
    activeLease.childSessionID = String(childSessionID);
    if (!activeLease.lockPath || !fs.existsSync(activeLease.lockPath)) return;

    try {
      const disk = readDiskLock(activeLease.lockPath);
      if (!disk || disk.leaseId !== activeLease.leaseId || disk.nonce !== activeLease.nonce || disk.pid !== process.pid) {
        return;
      }
      const payload =
        JSON.stringify(
          {
            leaseId: activeLease.leaseId,
            nonce: activeLease.nonce,
            sessionID: activeLease.sessionID,
            childSessionID: activeLease.childSessionID,
            parentSessionID: activeLease.parentSessionID,
            agent: activeLease.agent,
            description: activeLease.description,
            pid: activeLease.pid,
            startedAt: activeLease.startedAt,
          },
          null,
          2
        ) + "\n";
      const fd = fs.openSync(activeLease.lockPath, "r+");
      try {
        fs.ftruncateSync(fd, 0);
        fs.writeSync(fd, payload, 0, "utf8");
        if (typeof fs.fsyncSync === "function") {
          fs.fsyncSync(fd);
        }
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      // Never delete or replace another owner's lockfile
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

  const registerOwnedProcess = (sessionKey, record) => {
    if (
      !record ||
      typeof record !== "object" ||
      record.owned !== true ||
      !record.ownershipToken ||
      !record.processCreationTime ||
      !record.commandFingerprint ||
      !Number.isInteger(Number(record.pid))
    ) {
      return false;
    }
    const key = String(sessionKey || (activeLease && (activeLease.childSessionID || activeLease.leaseId)) || "__global__");
    ensureSet(sessionOwnedProcs, key).add({
      pid: Number(record.pid),
      owned: true,
      ownershipToken: String(record.ownershipToken),
      processCreationTime: String(record.processCreationTime),
      commandFingerprint: String(record.commandFingerprint),
    });
    return true;
  };

  const runCleanup = async ({
    sessionKeys = [],
    reason = "success",
    deliverableRoot = null,
    workDir = null,
    processOpts = {},
  } = {}) => {
    const keys = new Set(
      (Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys]).filter(Boolean).map(String)
    );
    if (activeLease) {
      if (activeLease.leaseId) keys.add(activeLease.leaseId);
      if (activeLease.childSessionID) keys.add(activeLease.childSessionID);
      if (activeLease.sessionID) keys.add(activeLease.sessionID);
    }

    const ownedProcs = [];
    const artifacts = [];
    for (const k of keys) {
      const pSet = sessionOwnedProcs.get(k);
      if (pSet) {
        ownedProcs.push(...pSet);
        sessionOwnedProcs.delete(k);
      }
      const aSet = sessionArtifacts.get(k);
      if (aSet) {
        artifacts.push(...aSet);
        sessionArtifacts.delete(k);
      }
    }

    const effRoot = deliverableRoot || (activeLease && activeLease.deliverableRoot) || null;
    const effWork = workDir || (activeLease && activeLease.workDir) || null;
    const pidResults = await cleanupPreviewProcesses(ownedProcs, processOpts);
    const fileResults = cleanupTempQaArtifacts({
      trackedPaths: artifacts,
      deliverableRoot: effRoot,
      workDir: effWork,
    });

    return {
      reason,
      pidsStopped: pidResults.filter((r) => r.stopped && !r.refused).map((r) => r.pid),
      pidsRefused: pidResults.filter((r) => r.refused),
      pidResults,
      filesRemoved: fileResults.removed,
      filesSkipped: fileResults.skipped,
    };
  };

  const release = (leaseId) => {
    if (!activeLease) return false;
    if (leaseId && activeLease.leaseId !== leaseId) return false;
    const effLeaseId = activeLease.leaseId;
    const effNonce = activeLease.nonce;
    const lockPath = activeLease.lockPath;
    activeLease = null;
    if (lockPath && fs.existsSync(lockPath)) {
      try {
        const disk = readDiskLock(lockPath);
        if (disk && disk.leaseId === effLeaseId && disk.nonce === effNonce && disk.pid === process.pid) {
          fs.unlinkSync(lockPath);
        }
      } catch {
        // Never unlink another process's lockfile
      }
    }
    return true;
  };

  const getActiveLease = () => (activeLease ? { ...activeLease } : null);

  return {
    acquire,
    bindChildSession,
    trackCreatedArtifact,
    registerOwnedProcess,
    runCleanup,
    release,
    getActiveLease,
  };
}

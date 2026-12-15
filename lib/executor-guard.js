import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { isPathInsideRoot, normalizeFsPath } from "./workspace-guard.js";

export const EXPLICIT_WRITE_AGENTS = new Set(["executor", "build"]);

export const READ_ONLY_AGENTS = new Set([
  "auditor",
  "research",
  "readonly",
  "read-only",
  "explore",
  "explorer",
  "maestro",
  "plan",
  "planner",
  "reviewer",
  "critic",
]);

const TEMP_QA_BASENAME_PATTERNS = [
  /^qa-[a-z0-9._-]+\.(?:mjs|js|cjs)$/i,
  /^test_[a-z0-9._-]+\.(?:mjs|js|cjs)$/i,
  /^apply-fixes\.(?:mjs|js|cjs)$/i,
  /^phase-\d+-(?:audit|report)\.md$/i,
  /^\d{2}-remaining-fixes\.md$/i,
  /^verify_tmp_[a-z0-9._-]+\.(?:mjs|js|cjs|html)$/i,
];

const PROTECTED_PROJECT_SUBDIRS = new Set([
  "scripts",
  "tools",
  "assets",
  "src",
  "tests",
  "test",
  "e2e",
  "lib",
  "bin",
  "public",
]);

function cmpFsPath(p) {
  const norm = normalizeFsPath(p);
  return process.platform === "win32" ? norm.toLowerCase() : norm;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isReferencedInPackageJsonScripts(deliverableRoot, normFilePath) {
  if (!deliverableRoot) return false;
  try {
    const pkgPath = path.join(deliverableRoot, "package.json");
    if (!fs.existsSync(pkgPath)) return false;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    const scripts = pkg && typeof pkg.scripts === "object" && pkg.scripts ? Object.values(pkg.scripts) : [];
    if (scripts.length === 0) return false;
    const rel = path.relative(deliverableRoot, normFilePath).replace(/\\/g, "/").toLowerCase();
    const base = path.basename(normFilePath).toLowerCase();
    const tokens = Array.from(new Set([rel, base].filter(Boolean)));
    for (const rawVal of scripts) {
      if (typeof rawVal !== "string" || !rawVal) continue;
      const val = rawVal.replace(/\\/g, "/").toLowerCase();
      for (const tok of tokens) {
        const re = new RegExp(`(?:^|[\\s"'\\/;=])${escapeRegExp(tok)}(?:$|[\\s"';|&)])`, "i");
        if (re.test(val)) return true;
      }
    }
  } catch {}
  return false;
}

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

export function isExplicitWriteAgent(agent) {
  const norm = String(agent || "").trim().toLowerCase();
  return EXPLICIT_WRITE_AGENTS.has(norm);
}

export function isReadOnlyAgent(agent) {
  const norm = String(agent || "").trim().toLowerCase();
  return Boolean(norm && READ_ONLY_AGENTS.has(norm));
}

export function isWriteCapableAgent(agent) {
  return !isReadOnlyAgent(agent);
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

function isSymlinkPath(filePath) {
  try {
    const resolved = path.resolve(filePath);
    return fs.lstatSync(resolved).isSymbolicLink();
  } catch {
    return false;
  }
}

export function isTempQaArtifactPath(filePath, deliverableRoot = null, workDir = null) {
  if (!filePath || typeof filePath !== "string") return false;
  if (isSymlinkPath(filePath)) return false;
  const norm = normalizeFsPath(filePath);
  if (deliverableRoot && !isPathInsideRoot(norm, deliverableRoot)) {
    return false;
  }
  if (workDir && isPathInsideRoot(norm, workDir)) {
    return false;
  }
  if (deliverableRoot) {
    const normRoot = normalizeFsPath(deliverableRoot);
    // Only auto-clean top-level scratch artifacts directly in deliverableRoot; never delete files inside project subdirectories
    if (cmpFsPath(path.dirname(norm)) !== cmpFsPath(normRoot)) {
      return false;
    }
    if (isReferencedInPackageJsonScripts(normRoot, norm)) {
      return false;
    }
  } else if (PROTECTED_PROJECT_SUBDIRS.has(path.basename(path.dirname(norm)).toLowerCase())) {
    return false;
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

export function syncSleepMs(ms) {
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

let cachedSelfIdentity = null;

/**
 * Returns cached process identity (pid, creationTime, commandLine) for the current Node process.
 */
export function getSelfProcessIdentity() {
  if (cachedSelfIdentity && cachedSelfIdentity.pid === process.pid) {
    return cachedSelfIdentity;
  }
  const live = getProcessIdentity(process.pid);
  cachedSelfIdentity =
    live && live.creationTime
      ? live
      : {
          pid: process.pid,
          creationTime: "",
          commandLine: "",
        };
  return cachedSelfIdentity;
}

function peekSelfProcessIdentity(selfIdentityFn = getSelfProcessIdentity) {
  if (selfIdentityFn === getSelfProcessIdentity) {
    return cachedSelfIdentity && cachedSelfIdentity.pid === process.pid ? cachedSelfIdentity : null;
  }
  return selfIdentityFn();
}

function readJsonLockSafe(lockPath, fsOps = fs) {
  try {
    if (!lockPath || !fsOps.existsSync(lockPath)) return null;
    const parsed = JSON.parse(fsOps.readFileSync(lockPath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function hasValidLockPid(holder) {
  if (!holder || typeof holder !== "object") return false;
  const pid = Number(holder.pid);
  return Number.isInteger(pid) && pid > 0;
}

export const DEFAULT_PID_REUSE_CHECK_MIN_AGE_MS = 10000;

function getLockBirthMs(holder, lockStat = null) {
  if (holder && typeof holder === "object") {
    const createdAt = Number(holder.createdAt);
    if (Number.isFinite(createdAt) && createdAt > 0) return createdAt;
    const startedAt = Number(holder.startedAt);
    if (Number.isFinite(startedAt) && startedAt > 0) return startedAt;
  }
  if (lockStat && Number.isFinite(lockStat.mtimeMs) && lockStat.mtimeMs > 0) {
    return lockStat.mtimeMs;
  }
  return 0;
}

/**
 * Checks whether a lock record's owner process is alive and not a PID-reused replacement.
 */
export function isLockOwnerAlive(
  holder,
  {
    identityFn = getProcessIdentity,
    selfIdentityFn = getSelfProcessIdentity,
    lockStat = null,
    minAgeForIdentityCheckMs = DEFAULT_PID_REUSE_CHECK_MIN_AGE_MS,
  } = {}
) {
  if (!hasValidLockPid(holder)) return false;
  const pid = Number(holder.pid);
  if (!isPidAlive(pid)) return false;

  const recordedCreationTime = String(
    holder.processCreationTime || holder.creationTime || (holder.identity && holder.identity.creationTime) || ""
  );

  if (pid === process.pid) {
    if (recordedCreationTime) {
      const selfIdent = selfIdentityFn();
      if (selfIdent && selfIdent.creationTime && String(selfIdent.creationTime) !== recordedCreationTime) {
        return false;
      }
    }
    return true;
  }

  if (recordedCreationTime) {
    // Skip expensive OS process-identity probing (e.g. Windows CIM PowerShell) on fresh live locks;
    // still run custom injected identityFn unconditionally so unit tests stay deterministic.
    if (identityFn === getProcessIdentity && minAgeForIdentityCheckMs > 0) {
      const birthMs = getLockBirthMs(holder, lockStat);
      if (birthMs > 0 && Math.max(0, Date.now() - birthMs) < minAgeForIdentityCheckMs) {
        return true;
      }
    }
    const live = identityFn(pid);
    if (live && live.creationTime) {
      return String(live.creationTime) === recordedCreationTime;
    }
    if (!isPidAlive(pid)) return false;
    return true;
  }

  return true;
}

/**
 * Unlinks a lock file only if its on-disk nonce, pid, and optional leaseId still match the caller's.
 */
export function safeUnlinkOwnedLock(targetPath, { nonce, pid, leaseId = undefined, fsOps = fs } = {}) {
  if (!targetPath) return false;
  try {
    const parsed = readJsonLockSafe(targetPath, fsOps);
    if (!parsed) return false;
    if (parsed.nonce !== nonce || Number(parsed.pid) !== Number(pid)) return false;
    if (leaseId !== undefined && parsed.leaseId !== leaseId) return false;
    fsOps.unlinkSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

function writeExclusiveLockFile(filePath, payloadObj, fsOps = fs) {
  const fd = fsOps.openSync(filePath, "wx");
  try {
    const payload = JSON.stringify(payloadObj, null, 2) + "\n";
    fsOps.writeSync(fd, payload, 0, "utf8");
    if (typeof fsOps.fsyncSync === "function") {
      fsOps.fsyncSync(fd);
    }
  } finally {
    fsOps.closeSync(fd);
  }
}

function cleanupDeadRecoverLock(
  recoverLockPath,
  { fsOps = fs, initGraceMs = 2500, identityFn = getProcessIdentity, selfIdentityFn = getSelfProcessIdentity } = {}
) {
  const cleanPath = `${recoverLockPath}.clean`;
  const selfIdent = peekSelfProcessIdentity(selfIdentityFn);
  const cleanNonce = `${process.pid}-${crypto.randomUUID()}`;
  try {
    writeExclusiveLockFile(
      cleanPath,
      {
        pid: process.pid,
        nonce: cleanNonce,
        createdAt: Date.now(),
        processCreationTime: selfIdent && selfIdent.creationTime ? String(selfIdent.creationTime) : "",
      },
      fsOps
    );
  } catch (err) {
    if (err && err.code === "EEXIST") {
      try {
        const cleanSt = fsOps.statSync ? fsOps.statSync(cleanPath) : null;
        const cleanHolder = readJsonLockSafe(cleanPath, fsOps);
        const cleanCorruptExpired =
          !hasValidLockPid(cleanHolder) && cleanSt && Date.now() - cleanSt.mtimeMs >= initGraceMs;
        const cleanDead =
          hasValidLockPid(cleanHolder) &&
          !isLockOwnerAlive(cleanHolder, { identityFn, selfIdentityFn, lockStat: cleanSt });
        if (cleanDead || cleanCorruptExpired) {
          fsOps.unlinkSync(cleanPath);
        }
      } catch {}
    }
    return false;
  }

  try {
    let recSt = null;
    try {
      recSt = fsOps.statSync ? fsOps.statSync(recoverLockPath) : null;
    } catch {
      return true;
    }
    const recHolder = readJsonLockSafe(recoverLockPath, fsOps);
    const recCorruptExpired = !hasValidLockPid(recHolder) && recSt && Date.now() - recSt.mtimeMs >= initGraceMs;
    const recDead =
      hasValidLockPid(recHolder) && !isLockOwnerAlive(recHolder, { identityFn, selfIdentityFn, lockStat: recSt });
    if (recDead || recCorruptExpired) {
      try {
        fsOps.unlinkSync(recoverLockPath);
      } catch {}
    }
    return true;
  } finally {
    safeUnlinkOwnedLock(cleanPath, { nonce: cleanNonce, pid: process.pid, fsOps });
  }
}

/**
 * Acquires an exclusive `${lockPath}.recover.lock` mutex with dead-PID cleanup before running `fn`.
 */
export function withRecoveryMutex(
  lockPath,
  fn,
  {
    fsOps = fs,
    initGraceMs = 2500,
    identityFn = getProcessIdentity,
    selfIdentityFn = getSelfProcessIdentity,
    maxAttempts = 3,
    sleepMs = 15,
  } = {}
) {
  const recoverLockPath = `${lockPath}.recover.lock`;
  const selfIdent = peekSelfProcessIdentity(selfIdentityFn);
  const recoverNonce = `${process.pid}-${crypto.randomUUID()}`;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      writeExclusiveLockFile(
        recoverLockPath,
        {
          pid: process.pid,
          nonce: recoverNonce,
          createdAt: Date.now(),
          processCreationTime: selfIdent && selfIdent.creationTime ? String(selfIdent.creationTime) : "",
        },
        fsOps
      );
    } catch (err) {
      if (!err || err.code !== "EEXIST") {
        return { acquired: false, contended: false, error: err };
      }

      let recSt = null;
      try {
        recSt = fsOps.statSync ? fsOps.statSync(recoverLockPath) : null;
      } catch {
        continue;
      }
      const recHolder = readJsonLockSafe(recoverLockPath, fsOps);
      if (hasValidLockPid(recHolder)) {
        if (isLockOwnerAlive(recHolder, { identityFn, selfIdentityFn, lockStat: recSt })) {
          if (attempt + 1 < maxAttempts) syncSleepMs(sleepMs);
          continue;
        }
        cleanupDeadRecoverLock(recoverLockPath, { fsOps, initGraceMs, identityFn, selfIdentityFn });
        continue;
      }

      if (recSt && Date.now() - recSt.mtimeMs >= initGraceMs) {
        cleanupDeadRecoverLock(recoverLockPath, { fsOps, initGraceMs, identityFn, selfIdentityFn });
        continue;
      }

      if (attempt + 1 < maxAttempts) syncSleepMs(sleepMs);
      continue;
    }

    try {
      return { acquired: true, result: fn() };
    } finally {
      safeUnlinkOwnedLock(recoverLockPath, { nonce: recoverNonce, pid: process.pid, fsOps });
    }
  }

  return { acquired: false, contended: true };
}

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
  const termFn = typeof opts.terminateFn === "function" ? opts.terminateFn : terminateOwnedProcess;
  for (const rec of ownedRecords) {
    if (!rec || typeof rec !== "object") continue;
    const key = `${rec.pid}:${rec.ownershipToken || ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(await termFn(rec, opts));
  }
  return results;
}

export function cleanupTempQaArtifacts({ trackedPaths = [], deliverableRoot = null, workDir = null } = {}) {
  const removed = [];
  const skipped = [];
  const seen = new Set();
  const items = trackedPaths && typeof trackedPaths[Symbol.iterator] === "function" ? trackedPaths : [];

  for (const p of items) {
    if (!p || typeof p !== "string") continue;
    if (isSymlinkPath(p)) {
      const resolved = path.resolve(p);
      if (!seen.has(resolved)) {
        seen.add(resolved);
        skipped.push(resolved);
      }
      continue;
    }

    const cand = normalizeFsPath(p);
    if (!cand || seen.has(cand)) continue;
    seen.add(cand);

    if (!deliverableRoot || !isPathInsideRoot(cand, deliverableRoot) || !isTempQaArtifactPath(cand, deliverableRoot, workDir)) {
      skipped.push(cand);
      continue;
    }

    try {
      const st = fs.lstatSync(cand);
      if (!st.isFile() || st.isSymbolicLink()) {
        skipped.push(cand);
        continue;
      }
      fs.unlinkSync(cand);
      removed.push(cand);
    } catch (err) {
      if (!err || err.code !== "ENOENT") {
        skipped.push(cand);
      }
    }
  }

  return { removed, skipped };
}

export function createExecutorGuard({
  defaultLockPath = null,
  identityFn = getProcessIdentity,
  selfIdentityFn = getSelfProcessIdentity,
  initGraceMs = 2500,
} = {}) {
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

  const readDiskLock = (lockPath) => readJsonLockSafe(lockPath, fs);

  const serializeLeaseLock = (lease) => ({
    leaseId: lease.leaseId,
    nonce: lease.nonce,
    sessionID: lease.sessionID,
    childSessionID: lease.childSessionID,
    parentSessionID: lease.parentSessionID,
    agent: lease.agent,
    description: lease.description,
    pid: lease.pid,
    processCreationTime: lease.processCreationTime || "",
    startedAt: lease.startedAt,
  });

  const writeLockUpdate = (targetLease) => {
    if (!targetLease || !targetLease.lockPath || !fs.existsSync(targetLease.lockPath)) return;
    try {
      const disk = readDiskLock(targetLease.lockPath);
      if (!disk || disk.leaseId !== targetLease.leaseId || disk.nonce !== targetLease.nonce || disk.pid !== process.pid) {
        return;
      }
      const payload = JSON.stringify(serializeLeaseLock(targetLease), null, 2) + "\n";
      const fd = fs.openSync(targetLease.lockPath, "r+");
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

  const acquire = ({
    leaseId = crypto.randomUUID(),
    nonce = crypto.randomUUID(),
    sessionID = "",
    parentSessionID = "",
    targetChildSessionID = "",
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

    const targetChild = String(targetChildSessionID || "").trim();
    if (activeLease) {
      if (activeLease.pid && activeLease.pid !== process.pid && !isLockOwnerAlive(activeLease, { identityFn, selfIdentityFn })) {
        activeLease = null;
      } else if (targetChild && activeLease.childSessionID && activeLease.childSessionID === targetChild) {
        return { ...activeLease, isFollowUp: true };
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

    const initialIdent = peekSelfProcessIdentity(selfIdentityFn);
    const leaseData = {
      leaseId,
      nonce,
      sessionID: String(sessionID || ""),
      childSessionID: "",
      parentSessionID: String(parentSessionID || sessionID || ""),
      agent: String(agent).trim().toLowerCase(),
      description: String(description || ""),
      pid: process.pid,
      processCreationTime: initialIdent && initialIdent.creationTime ? String(initialIdent.creationTime) : "",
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
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          writeExclusiveLockFile(lockPath, serializeLeaseLock(leaseData), fs);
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
          if (!hasValidLockPid(disk)) {
            if (Date.now() - stat.mtimeMs < initGraceMs) {
              throw new ExecutorConcurrencyError(
                `Blocked concurrent '${agent}' launch ('${description || "unnamed"}'): another process is initializing lockfile.`,
                { activeSessionID: "initializing", activeDescription: "", startedAt: stat.mtimeMs, agent: "executor" }
              );
            }

            const recRes = withRecoveryMutex(
              lockPath,
              () => {
                let curStat = null;
                try {
                  curStat = fs.statSync(lockPath);
                } catch {
                  return false;
                }
                const current = readDiskLock(lockPath);
                if (hasValidLockPid(current) || Date.now() - curStat.mtimeMs < initGraceMs) {
                  return false;
                }
                const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
                fs.renameSync(lockPath, staleClaim);
                try {
                  fs.unlinkSync(staleClaim);
                } catch {}
                return true;
              },
              { initGraceMs, identityFn, selfIdentityFn, maxAttempts: 2 }
            );
            if (!recRes.acquired && recRes.contended) {
              syncSleepMs(15);
            }
            continue;
          }

          if (isLockOwnerAlive(disk, { identityFn, selfIdentityFn, lockStat: stat })) {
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

          const inspectedLeaseId = disk.leaseId;
          const inspectedNonce = disk.nonce;
          const inspectedPid = Number(disk.pid);
          const recRes = withRecoveryMutex(
            lockPath,
            () => {
              let curStat = null;
              try {
                curStat = fs.statSync(lockPath);
              } catch {}
              const current = readDiskLock(lockPath);
              if (
                !current ||
                current.nonce !== inspectedNonce ||
                current.leaseId !== inspectedLeaseId ||
                Number(current.pid) !== inspectedPid ||
                isLockOwnerAlive(current, { identityFn, selfIdentityFn, lockStat: curStat })
              ) {
                return false;
              }
              const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
              fs.renameSync(lockPath, staleClaim);
              try {
                fs.unlinkSync(staleClaim);
              } catch {}
              return true;
            },
            { initGraceMs, identityFn, selfIdentityFn, maxAttempts: 2 }
          );
          if (!recRes.acquired && recRes.contended) {
            syncSleepMs(15);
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

    // Populate and cache process identity once per Node process after lock acquisition
    // so concurrent contenders see the live lock immediately without waiting on subprocess lookup.
    if (!leaseData.processCreationTime) {
      const resolvedIdent = selfIdentityFn();
      if (resolvedIdent && resolvedIdent.creationTime) {
        leaseData.processCreationTime = String(resolvedIdent.creationTime);
        if (lockPath) {
          writeLockUpdate(leaseData);
        }
      }
    }

    activeLease = leaseData;
    return { ...activeLease };
  };

  const bindChildSession = (leaseId, childSessionID) => {
    if (!activeLease || activeLease.leaseId !== leaseId || !childSessionID) return;
    activeLease.childSessionID = String(childSessionID);
    writeLockUpdate(activeLease);
  };

  const trackCreatedArtifact = (sessionKey, filePath, deliverableRoot = null, workDir = null) => {
    if (!filePath || typeof filePath !== "string" || isSymlinkPath(filePath)) return false;
    const effRoot = deliverableRoot || (activeLease && activeLease.deliverableRoot) || null;
    if (!effRoot) return false;
    const effWork = workDir || (activeLease && activeLease.workDir) || null;
    const norm = normalizeFsPath(filePath);
    if (!isPathInsideRoot(norm, effRoot)) return false;
    if (!isTempQaArtifactPath(norm, effRoot, effWork)) return false;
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

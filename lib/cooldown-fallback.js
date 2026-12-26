import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  getProcessIdentity,
  getSelfProcessIdentity,
  isLockOwnerAlive,
  isPidAlive,
  withRecoveryMutex,
  safeUnlinkOwnedLock,
  syncSleepMs,
} from "./executor-guard.js";

export const DEFAULT_COOLDOWN_MS = 180 * 1000;
export const AUTH_OR_BILLING_COOLDOWN_MS = 60 * 60 * 1000;
export const DEFAULT_TIMEOUT_SECONDS = 90;
export const DEFAULT_MAX_TOTAL_FALLBACK_SECONDS = 210;
export const MAX_COOLDOWN_MS = 12 * 60 * 60 * 1000;
export const FALLBACK_CONTINUATION_PROMPT =
  "Continue the existing task from where it stopped. Follow the original instructions and constraints, use completed tool results, and do not repeat completed work.";

export const DEFAULT_RETRY_ON_ERRORS = [401, 402, 408, 429, 500, 502, 503, 504, 529];

export class CooldownPersistenceError extends Error {
  constructor(code, message, { statePath = "", cause = undefined } = {}) {
    super(message);
    this.name = "CooldownPersistenceError";
    this.code = code;
    this.statePath = statePath;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

export class NoHealthyRouteError extends Error {
  constructor({ preset, role, cooledCount, earliestRetryAtMs = null, retryAfterMs = 0 }) {
    const retrySec = Math.ceil(Math.max(0, Number(retryAfterMs) || 0) / 1000);
    const retryHint = retrySec > 0 ? `; earliest retry in ${retrySec}s` : "";
    super(
      `No healthy non-cooled route available for preset '${preset}' and role '${role}' (${cooledCount} candidate(s) in cooldown${retryHint})`
    );
    this.name = "NoHealthyRouteError";
    this.code = "NO_HEALTHY_ROUTE";
    this.preset = preset;
    this.role = role;
    this.cooledCount = cooledCount;
    this.earliestRetryAtMs = earliestRetryAtMs;
    this.retryAfterMs = Math.max(0, Number(retryAfterMs) || 0);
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
  if (!id) {
    throw new Error(`Invalid model reference '${ref}'`);
  }
  const variant = hashIdx >= 0 ? rest.slice(hashIdx + 1) : undefined;
  const cleanVariant = variant && variant.length > 0 && variant !== "default" ? variant : undefined;
  return {
    providerID,
    id,
    baseId: `${providerID}/${id}`,
    variant: cleanVariant,
    modelName: cleanVariant ? `${providerID}/${id}#${cleanVariant}` : `${providerID}/${id}`,
  };
}

export function formatModelRef(model) {
  if (!model) return "";
  if (typeof model === "string") {
    try {
      return parseModelRef(model).modelName;
    } catch {
      return model;
    }
  }
  if (!model.providerID || !model.id) return "";
  const v = model.variant && model.variant !== "default" ? `#${model.variant}` : "";
  return `${model.providerID}/${model.id}${v}`;
}

function stringifyErrorForMatch(errorObj) {
  if (!errorObj) return "";
  if (typeof errorObj === "string") return errorObj;
  let jsonPart = "";
  try {
    jsonPart = JSON.stringify(errorObj) || "";
  } catch {
    jsonPart = String(errorObj || "");
  }
  if (errorObj instanceof Error || typeof errorObj.message === "string" || typeof errorObj.name === "string") {
    const metaParts = [
      errorObj.name ? String(errorObj.name) : "",
      errorObj.message ? String(errorObj.message) : "",
      jsonPart === "{}" ? "" : jsonPart,
    ].filter(Boolean);
    if (metaParts.length > 0) {
      return metaParts.join(" ");
    }
  }
  return jsonPart;
}

function msUntilNextUtcMidnight(nowMs = Date.now()) {
  const t = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const d = new Date(t);
  const nextMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return Math.max(0, nextMidnight - t);
}

export function parseCooldownFromError(errorObj, defaultCooldownMs = DEFAULT_COOLDOWN_MS, nowMs = Date.now()) {
  const errStr = stringifyErrorForMatch(errorObj);
  const retryableRe =
    /(?:401|402|403|413|429|503|529|provider\.free-limit|FreeUsageLimitError|rate[_ ]limit|free usage limit|free-models-per-day|quota|tenant.*quota|payment required|insufficient_quota|unauthorized|invalid[_\s-]*api[_\s-]*key|unavailable|overloaded|timed? out|provider\.transport|model.?not.?found|missing.?api.?key)/i;
  if (!retryableRe.test(errStr)) {
    return null;
  }

  let parsedRetryMs = Number(
    errorObj && typeof errorObj === "object"
      ? errorObj.retryAfterMs ?? errorObj.retry_after_ms ?? (errorObj.data && errorObj.data.retryAfterMs)
      : NaN
  );
  if (!Number.isFinite(parsedRetryMs) || parsedRetryMs <= 0) {
    const retryAfterSec = Number(
      errorObj && typeof errorObj === "object"
        ? errorObj.retryAfterSeconds ??
          errorObj.retry_after ??
          (errorObj.headers && (errorObj.headers["retry-after"] ?? errorObj.headers["Retry-After"])) ??
          (errorObj.data && errorObj.data.retryAfterSeconds)
        : NaN
    );
    if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
      parsedRetryMs = retryAfterSec * 1000;
    }
  }
  if (!Number.isFinite(parsedRetryMs) || parsedRetryMs <= 0) {
    const m = errStr.match(/"retryAfterMs"\s*:\s*(\d+)/);
    if (m) parsedRetryMs = Number(m[1]);
  }
  if (!Number.isFinite(parsedRetryMs) || parsedRetryMs <= 0) {
    const mSec = errStr.match(/\bretry[-_ ]after\s*[:=]\s*(\d+(?:\.\d+)?)\b/i);
    if (mSec) parsedRetryMs = Number(mSec[1]) * 1000;
  }

  const explicitStatus = extractExplicitHttpStatusCode(errorObj, errStr);
  const floorMs =
    Number.isFinite(Number(defaultCooldownMs)) && Number(defaultCooldownMs) > 0
      ? Number(defaultCooldownMs)
      : DEFAULT_COOLDOWN_MS;
  let rawDuration;
  if (Number.isFinite(parsedRetryMs) && parsedRetryMs > 0) {
    rawDuration = parsedRetryMs;
  } else if (/(?:00:00\s*UTC|free-models-per-day|free calls used today|daily\s+(?:limit|quota)|per[- ]day)/i.test(errStr)) {
    rawDuration = msUntilNextUtcMidnight(nowMs);
  } else if (explicitStatus === 401 || explicitStatus === 402) {
    rawDuration = AUTH_OR_BILLING_COOLDOWN_MS;
  } else {
    rawDuration = floorMs;
  }
  const durationMs = Math.min(MAX_COOLDOWN_MS, Math.max(floorMs, rawDuration));

  const providerWide =
    explicitStatus === 401 ||
    explicitStatus === 402 ||
    explicitStatus === 403 ||
    /(?:provider\.free-limit|FreeUsageLimitError|free usage limit reached|free-models-per-day|free calls used today|tenant\s+\S+\s+quota\s+exceeded|workspace\s+input\s+tokens?\s+per\s+minute|payment\s+required|insufficient_quota|missing.?api.?key|invalid.?api.?key|unauthorized)/i.test(
      errStr
    );
  return { durationMs, providerWide };
}

function parseValidHttpStatus(val) {
  if (typeof val === "number") {
    return Number.isInteger(val) && val >= 100 && val <= 599 ? val : null;
  }
  if (typeof val === "string") {
    const m = val.trim().match(/^([1-5]\d{2})$/);
    if (m) return Number(m[1]);
  }
  return null;
}

function extractExplicitHttpStatusCode(errorObj, errStr) {
  if (errorObj && typeof errorObj === "object") {
    const candidates = [
      errorObj.statusCode,
      errorObj.status,
      errorObj.code,
      errorObj.data && errorObj.data.statusCode,
      errorObj.data && errorObj.data.status,
      errorObj.data && errorObj.data.code,
      errorObj.error && errorObj.error.statusCode,
      errorObj.error && errorObj.error.status,
      errorObj.error && errorObj.error.code,
      errorObj.response && errorObj.response.statusCode,
      errorObj.response && errorObj.response.status,
      errorObj.cause && errorObj.cause.statusCode,
      errorObj.cause && errorObj.cause.status,
      errorObj.cause && errorObj.cause.code,
    ];
    for (const c of candidates) {
      const parsed = parseValidHttpStatus(c);
      if (parsed !== null) return parsed;
    }
  }

  if (errStr) {
    const patterns = [
      /\bHTTP(?:\/\d(?:\.\d)?)?\s+(?:status(?:\s+code)?\s*[:=]?\s*)?([1-5]\d{2})\b/i,
      /(?:"(?:statusCode|status|httpStatus|code)"|\b(?:statusCode|status_code|http_status|httpStatus|status(?:\s+code)?))\s*(?:[:=]|\s)\s*"?([1-5]\d{2})\b/i,
      /\b([45]\d{2})\s+(?:Bad Request|Unauthorized|Payment Required|Forbidden|Not Found|Request Timeout|Too Many Requests|Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out|Overloaded)\b/i,
      /\b(?:failed\s+with|returned|received|got|error(?:\s+code)?|code)\s*[:=]?\s*([45]\d{2})\b/i,
      /^\s*([1-5]\d{2})\s*$/,
    ];
    for (const re of patterns) {
      const m = errStr.match(re);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isInteger(parsed) && parsed >= 100 && parsed <= 599) {
          return parsed;
        }
      }
    }
  }

  return null;
}

export function isRetryableFallbackError(
  errorObj,
  retryOnErrors = DEFAULT_RETRY_ON_ERRORS,
  retryablePatterns = []
) {
  if (!errorObj) return false;
  const codes = Array.isArray(retryOnErrors)
    ? retryOnErrors.map((c) => Number(c)).filter((n) => Number.isInteger(n) && n >= 100 && n <= 599)
    : DEFAULT_RETRY_ON_ERRORS;

  const errStr = stringifyErrorForMatch(errorObj);

  // retry_on_errors is authoritative whenever an explicit HTTP status code is present
  const httpStatus = extractExplicitHttpStatusCode(errorObj, errStr);
  if (httpStatus !== null) {
    return codes.includes(httpStatus);
  }

  if (
    /(?:provider\.free-limit|provider\.quota|provider\.rate-limit|provider\.transport|FreeUsageLimitError|rate[_ -]?limit|too many requests|quota|free-models-per-day|free usage limit|unavailable|overloaded|capacity|timed? out|connection|model\s+not\s+found|missing.?api.?key)/i.test(
      errStr
    )
  ) {
    return true;
  }

  if (Array.isArray(retryablePatterns)) {
    for (const pat of retryablePatterns) {
      if (!pat || typeof pat !== "string") continue;
      try {
        if (new RegExp(pat, "i").test(errStr)) return true;
      } catch {}
    }
  }

  return false;
}

export function loadCooldownState(statePath, nowMs = Date.now(), { fsOps = fs } = {}) {
  const map = new Map();
  if (!statePath) return map;

  let exists = false;
  try {
    exists = fsOps.existsSync(statePath);
  } catch (err) {
    throw new CooldownPersistenceError(
      "COOLDOWN_READ_ERROR",
      `Failed to stat cooldown state file '${statePath}': ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }
  if (!exists) return map;

  let raw;
  try {
    raw = fsOps.readFileSync(statePath, "utf8");
  } catch (err) {
    throw new CooldownPersistenceError(
      "COOLDOWN_READ_ERROR",
      `Failed to read cooldown state file '${statePath}': ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new CooldownPersistenceError(
      "COOLDOWN_STATE_CORRUPT",
      `Cooldown state file '${statePath}' contains invalid JSON: ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new CooldownPersistenceError(
      "COOLDOWN_STATE_CORRUPT",
      `Cooldown state file '${statePath}' must be a JSON object mapping model keys to numeric expiry timestamps.`,
      { statePath }
    );
  }

  for (const [k, v] of Object.entries(parsed)) {
    if (typeof k !== "string" || !k.trim() || typeof v !== "number" || !Number.isFinite(v) || v <= 0) {
      throw new CooldownPersistenceError(
        "COOLDOWN_STATE_CORRUPT",
        `Cooldown state file '${statePath}' has invalid entry for key '${k}'.`,
        { statePath }
      );
    }
    if (v > nowMs) {
      map.set(k, v);
    }
  }

  return map;
}

function readSidecarHolder(lockPath, fsOps) {
  try {
    const raw = fsOps.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    if (err && err.code === "ENOENT") return undefined;
    return null;
  }
}

function isValidSidecarHolder(holder) {
  if (!holder || typeof holder !== "object") return false;
  const pid = Number(holder.pid);
  return Number.isInteger(pid) && pid > 0 && typeof holder.nonce === "string" && holder.nonce.length > 0;
}

function acquireSidecarLock(
  statePath,
  {
    fsOps = fs,
    lockTimeoutMs = 8000,
    initGraceMs = 2500,
    identityFn = getProcessIdentity,
    selfIdentityFn = getSelfProcessIdentity,
  } = {}
) {
  const lockPath = `${statePath}.lock`;
  const ownerNonce = `${process.pid}-${crypto.randomUUID()}`;
  const selfIdent = selfIdentityFn();
  const processCreationTime = selfIdent && selfIdent.creationTime ? String(selfIdent.creationTime) : "";
  const deadline = Date.now() + lockTimeoutMs;
  let firstCorruptSeenAt = 0;
  let lastIdentityVerifiedKey = "";
  let lastIdentityVerifiedAt = 0;

  while (true) {
    let fd = null;
    try {
      fd = fsOps.openSync(lockPath, "wx");
      try {
        fsOps.writeSync(
          fd,
          JSON.stringify({
            pid: process.pid,
            nonce: ownerNonce,
            createdAt: Date.now(),
            processCreationTime,
          }) + "\n",
          0,
          "utf8"
        );
        if (typeof fsOps.fsyncSync === "function") {
          fsOps.fsyncSync(fd);
        }
      } finally {
        fsOps.closeSync(fd);
      }
      return { lockPath, ownerNonce };
    } catch (err) {
      if (err && err.code !== "EEXIST") {
        throw new CooldownPersistenceError(
          "COOLDOWN_WRITE_ERROR",
          `Failed to acquire cooldown sidecar lock '${lockPath}': ${err.message || String(err)}`,
          { statePath, cause: err }
        );
      }

      let st = null;
      let vanished = false;
      try {
        st = fsOps.statSync ? fsOps.statSync(lockPath) : null;
      } catch (statErr) {
        if (statErr && statErr.code === "ENOENT") {
          vanished = true;
        }
      }
      if (vanished) {
        firstCorruptSeenAt = 0;
        continue;
      }

      const holder = readSidecarHolder(lockPath, fsOps);
      if (holder === undefined) {
        firstCorruptSeenAt = 0;
        continue;
      }

      if (isValidSidecarHolder(holder)) {
        firstCorruptSeenAt = 0;
        const holderKey = `${Number(holder.pid)}:${holder.nonce}`;
        let ownerAlive = isPidAlive(holder.pid);
        if (ownerAlive) {
          const isCustomIdentityFn = identityFn !== getProcessIdentity;
          const birthMs =
            Number.isFinite(Number(holder.createdAt)) && Number(holder.createdAt) > 0
              ? Number(holder.createdAt)
              : st && Number.isFinite(st.mtimeMs)
                ? st.mtimeMs
                : 0;
          const ageMs = birthMs > 0 ? Math.max(0, Date.now() - birthMs) : Infinity;
          const recentlyVerified =
            !isCustomIdentityFn &&
            Number(holder.pid) !== process.pid &&
            ageMs >= 10000 &&
            lastIdentityVerifiedKey === holderKey &&
            Date.now() - lastIdentityVerifiedAt < 2000;
          if (!recentlyVerified) {
            ownerAlive = isLockOwnerAlive(holder, {
              identityFn,
              selfIdentityFn,
              lockStat: st,
              minAgeForIdentityCheckMs: 10000,
            });
            if (ownerAlive && !isCustomIdentityFn && Number(holder.pid) !== process.pid && ageMs >= 10000) {
              lastIdentityVerifiedKey = holderKey;
              lastIdentityVerifiedAt = Date.now();
            }
          }
        }
        // Never treat a lock as stale merely by age while its owner PID/identity is alive
        if (!ownerAlive) {
          const inspectedPid = Number(holder.pid);
          const inspectedNonce = holder.nonce;
          const rec = withRecoveryMutex(
            lockPath,
            () => {
              let curSt = null;
              try {
                curSt = fsOps.statSync ? fsOps.statSync(lockPath) : null;
              } catch {}
              const current = readSidecarHolder(lockPath, fsOps);
              if (
                !isValidSidecarHolder(current) ||
                current.nonce !== inspectedNonce ||
                Number(current.pid) !== inspectedPid ||
                isLockOwnerAlive(current, {
                  identityFn,
                  selfIdentityFn,
                  lockStat: curSt,
                  minAgeForIdentityCheckMs: 10000,
                })
              ) {
                return false;
              }
              const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
              fsOps.renameSync(lockPath, staleClaim);
              try {
                fsOps.unlinkSync(staleClaim);
              } catch {}
              return true;
            },
            { fsOps, initGraceMs, identityFn, selfIdentityFn, maxAttempts: 1 }
          );
          if (rec.acquired && rec.result) {
            continue;
          }
        }
      } else {
        let ageMs = 0;
        if (st && Number.isFinite(st.mtimeMs)) {
          ageMs = Date.now() - st.mtimeMs;
        } else {
          if (!firstCorruptSeenAt) firstCorruptSeenAt = Date.now();
          ageMs = Date.now() - firstCorruptSeenAt;
        }

        if (ageMs >= initGraceMs) {
          const rec = withRecoveryMutex(
            lockPath,
            () => {
              let curSt = null;
              try {
                curSt = fsOps.statSync ? fsOps.statSync(lockPath) : null;
              } catch (statErr) {
                if (statErr && statErr.code === "ENOENT") return false;
              }
              const current = readSidecarHolder(lockPath, fsOps);
              if (current === undefined || isValidSidecarHolder(current)) {
                return false;
              }
              if (curSt && Number.isFinite(curSt.mtimeMs) && Date.now() - curSt.mtimeMs < initGraceMs) {
                return false;
              }
              const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
              fsOps.renameSync(lockPath, staleClaim);
              try {
                fsOps.unlinkSync(staleClaim);
              } catch {}
              return true;
            },
            { fsOps, initGraceMs, identityFn, selfIdentityFn, maxAttempts: 1 }
          );
          if (rec.acquired && rec.result) {
            firstCorruptSeenAt = 0;
            continue;
          }
        }
      }

      if (Date.now() >= deadline) {
        throw new CooldownPersistenceError(
          "COOLDOWN_LOCK_TIMEOUT",
          `Timed out waiting for cooldown persistence lock '${lockPath}'.`,
          { statePath }
        );
      }
      syncSleepMs(10);
    }
  }
}

function releaseSidecarLock(lockInfo, { fsOps = fs } = {}) {
  if (!lockInfo || !lockInfo.lockPath) return;
  safeUnlinkOwnedLock(lockInfo.lockPath, {
    nonce: lockInfo.ownerNonce,
    pid: process.pid,
    fsOps,
  });
}

export function saveCooldownState(
  statePath,
  cooldownMap,
  nowMs = Date.now(),
  {
    fsOps = fs,
    lockTimeoutMs = 8000,
    initGraceMs = 2500,
    identityFn = getProcessIdentity,
    selfIdentityFn = getSelfProcessIdentity,
  } = {}
) {
  if (!statePath || !(cooldownMap instanceof Map)) return;
  const dir = path.dirname(statePath);
  if (dir && !fsOps.existsSync(dir)) {
    fsOps.mkdirSync(dir, { recursive: true });
  }

  const lockInfo = acquireSidecarLock(statePath, {
    fsOps,
    lockTimeoutMs,
    initGraceMs,
    identityFn,
    selfIdentityFn,
  });
  const tmpPath = `${statePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    // Fail closed if existing persisted state on disk is corrupt or unreadable
    const merged = loadCooldownState(statePath, nowMs, { fsOps });
    for (const [k, v] of cooldownMap.entries()) {
      const exp = Number(v);
      if (Number.isFinite(exp) && exp > nowMs) {
        merged.set(k, Math.max(merged.get(k) || 0, exp));
      }
    }

    const out = {};
    for (const [k, v] of merged.entries()) {
      if (v > nowMs) out[k] = v;
    }

    const payload = JSON.stringify(out, null, 2) + "\n";
    let fd = null;
    try {
      fd = fsOps.openSync(tmpPath, "wx");
      fsOps.writeSync(fd, payload, 0, "utf8");
      if (typeof fsOps.fsyncSync === "function") {
        fsOps.fsyncSync(fd);
      }
    } catch (err) {
      throw new CooldownPersistenceError(
        "COOLDOWN_WRITE_ERROR",
        `Failed to write staged cooldown state '${tmpPath}': ${err && err.message ? err.message : String(err)}`,
        { statePath, cause: err }
      );
    } finally {
      if (fd !== null) {
        try {
          fsOps.closeSync(fd);
        } catch {}
      }
    }

    let renameErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fsOps.renameSync(tmpPath, statePath);
        renameErr = null;
        break;
      } catch (err) {
        renameErr = err;
        const code = err && err.code;
        if ((code === "EPERM" || code === "EACCES" || code === "EBUSY") && attempt < 4) {
          syncSleepMs(15);
          continue;
        }
        break;
      }
    }
    if (renameErr) {
      throw new CooldownPersistenceError(
        "COOLDOWN_RENAME_ERROR",
        `Failed to atomically commit cooldown state '${statePath}': ${renameErr.message || String(renameErr)}`,
        { statePath, cause: renameErr }
      );
    }
  } finally {
    try {
      if (fsOps.existsSync(tmpPath)) {
        fsOps.unlinkSync(tmpPath);
      }
    } catch {}
    releaseSidecarLock(lockInfo, { fsOps });
  }
}

export function hashKeyId(rawKey) {
  if (typeof rawKey !== "string" || !rawKey.trim()) return null;
  const digest = crypto.createHash("sha256").update(rawKey.trim()).digest("hex").slice(0, 10);
  return `k_${digest}`;
}

export function formatProviderKeyCooldownKey(providerID, keyId) {
  return `provider:${providerID}#key:${keyId}`;
}

export function formatModelKeyCooldownKey(baseId, keyId) {
  return `${baseId}#key:${keyId}`;
}

export function parseKeyPoolFromEnv(
  providerID,
  env = process.env,
  { baseEnvName = null, includeSecrets = false } = {}
) {
  if (!providerID || typeof providerID !== "string") return [];
  const srcEnv = env && typeof env === "object" ? env : {};
  const provNorm = providerID.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  const baseName = baseEnvName && typeof baseEnvName === "string" ? baseEnvName : `${provNorm}_API_KEY`;
  const rawKeys = [];

  const poolVal = srcEnv[`OPENCODE_KEY_POOL_${provNorm}`];
  if (typeof poolVal === "string" && poolVal.trim()) {
    for (const part of poolVal.split(/[,;\r\n]+/)) {
      const trimmed = part.trim();
      if (trimmed) rawKeys.push(trimmed);
    }
  }

  for (let i = 1; i <= 20; i++) {
    const v = srcEnv[`${baseName}_${i}`];
    if (typeof v === "string" && v.trim()) {
      rawKeys.push(v.trim());
    }
  }

  const singleVal = srcEnv[baseName];
  if (typeof singleVal === "string" && singleVal.trim()) {
    rawKeys.push(singleVal.trim());
  }

  const seen = new Set();
  const pool = [];
  for (const k of rawKeys) {
    if (seen.has(k)) continue;
    seen.add(k);
    const entry = {
      keyId: hashKeyId(k),
      index: pool.length,
      providerID,
    };
    if (includeSecrets) {
      entry.key = k;
    }
    pool.push(entry);
  }
  return pool;
}

export function getEffectiveCooldownExpiry(modelRef, cooldownMap, nowMs = Date.now(), { keyId = null } = {}) {
  if (!modelRef || !(cooldownMap instanceof Map) || cooldownMap.size === 0) return 0;
  try {
    const parts = parseModelRef(modelRef);
    const mExp = Number(cooldownMap.get(parts.baseId) || 0);
    const pExp = Number(cooldownMap.get(`provider:${parts.providerID}`) || 0);
    let maxExp = Math.max(mExp > nowMs ? mExp : 0, pExp > nowMs ? pExp : 0);
    if (keyId && typeof keyId === "string" && keyId.trim()) {
      const k = keyId.trim();
      const mkExp = Number(cooldownMap.get(formatModelKeyCooldownKey(parts.baseId, k)) || 0);
      const pkExp = Number(cooldownMap.get(formatProviderKeyCooldownKey(parts.providerID, k)) || 0);
      maxExp = Math.max(maxExp, mkExp > nowMs ? mkExp : 0, pkExp > nowMs ? pkExp : 0);
    }
    return maxExp > nowMs ? maxExp : 0;
  } catch {
    return 0;
  }
}

export function isModelInActiveCooldown(baseId, cooldownMap, nowMs = Date.now(), opts = {}) {
  return getEffectiveCooldownExpiry(baseId, cooldownMap, nowMs, opts) > nowMs;
}

export function selectHealthyKeyForProvider({
  providerID,
  baseId = null,
  keyPool = [],
  cooldownMap = null,
  nowMs = Date.now(),
  startIndex = 0,
}) {
  const normalized = [];
  for (const item of Array.isArray(keyPool) ? keyPool : []) {
    const id = typeof item === "string" ? item.trim() : item && typeof item.keyId === "string" ? item.keyId.trim() : "";
    if (id) normalized.push(id);
  }
  if (normalized.length === 0) {
    return { selected: false, reason: "empty_pool" };
  }

  const ref = baseId && baseId.includes("/") ? baseId : `${providerID}/_`;
  const len = normalized.length;
  const offset = ((Math.floor(Number(startIndex) || 0) % len) + len) % len;
  let earliest = Infinity;
  let cooledCount = 0;

  for (let i = 0; i < len; i++) {
    const idx = (offset + i) % len;
    const keyId = normalized[idx];
    const exp = getEffectiveCooldownExpiry(ref, cooldownMap, nowMs, { keyId });
    if (exp > nowMs) {
      cooledCount++;
      if (exp < earliest) earliest = exp;
      continue;
    }
    return { selected: true, keyId, index: idx };
  }

  return {
    selected: false,
    reason: "all_keys_cooled",
    cooledCount,
    earliestRetryAtMs: Number.isFinite(earliest) ? earliest : 0,
    retryAfterMs: Number.isFinite(earliest) ? Math.max(0, earliest - nowMs) : 0,
  };
}

export function recordCooldown({
  statePath,
  cooldownMap,
  target,
  errorObj,
  defaultCooldownMs = DEFAULT_COOLDOWN_MS,
  forceDurationMs = 0,
  nowMs = Date.now(),
  fsOps = fs,
  keyId = null,
}) {
  if (!target || !(cooldownMap instanceof Map)) return null;
  let parts;
  try {
    parts = parseModelRef(target);
  } catch {
    return null;
  }

  let durationMs = 0;
  let providerWide = false;
  if (Number(forceDurationMs) > 0) {
    durationMs = Math.min(MAX_COOLDOWN_MS, Math.max(1000, Number(forceDurationMs)));
  } else {
    const parsed = parseCooldownFromError(errorObj, defaultCooldownMs);
    if (!parsed) return null;
    durationMs = parsed.durationMs;
    providerWide = parsed.providerWide;
  }

  const exp = nowMs + durationMs;
  const cleanKeyId = keyId && typeof keyId === "string" ? keyId.trim() : "";
  const scopedTarget = cleanKeyId ? formatModelKeyCooldownKey(parts.baseId, cleanKeyId) : parts.baseId;
  const providerKey = providerWide
    ? cleanKeyId
      ? formatProviderKeyCooldownKey(parts.providerID, cleanKeyId)
      : `provider:${parts.providerID}`
    : null;

  cooldownMap.set(scopedTarget, Math.max(cooldownMap.get(scopedTarget) || 0, exp));
  if (providerKey) {
    cooldownMap.set(providerKey, Math.max(cooldownMap.get(providerKey) || 0, exp));
  }
  if (statePath) {
    saveCooldownState(statePath, cooldownMap, nowMs, { fsOps });
  }
  return {
    recorded: true,
    target: parts.baseId,
    ...(cleanKeyId ? { keyId: cleanKeyId, scopedTarget } : {}),
    providerKey,
    durationMs,
    providerWide,
    expiresAtMs: exp,
  };
}

export function isProjectFallbackDisabled(projectDir) {
  try {
    if (!projectDir) return false;
    for (const name of ["opencode-fallback.jsonc", "opencode-fallback.json"]) {
      const fbFile = path.join(projectDir, ".opencode", name);
      if (fs.existsSync(fbFile)) {
        const raw = fs.readFileSync(fbFile, "utf8");
        const parsed = JSON.parse(stripJsoncComments(raw));
        return Boolean(parsed && parsed.enabled === false);
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function readFallbackConfig(configRoot, projectDir = null) {
  const defaults = {
    enabled: true,
    active_preset: "strict-free-no-copilot",
    cooldown_seconds: 180,
    timeout_seconds: DEFAULT_TIMEOUT_SECONDS,
    max_total_fallback_seconds: DEFAULT_MAX_TOTAL_FALLBACK_SECONDS,
    max_fallback_attempts: 19,
    notify_on_fallback: true,
    retry_on_errors: [...DEFAULT_RETRY_ON_ERRORS],
    retryable_error_patterns: [],
    fallback_models: [],
    agents: {},
  };

  const candidates = [];
  if (projectDir) {
    candidates.push(
      path.join(projectDir, ".opencode", "opencode-fallback.jsonc"),
      path.join(projectDir, ".opencode", "opencode-fallback.json")
    );
  }
  if (configRoot) {
    candidates.push(
      path.join(configRoot, "opencode-fallback.jsonc"),
      path.join(configRoot, "opencode-fallback.json")
    );
  }

  for (const filePath of candidates) {
    try {
      if (!filePath || !fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(stripJsoncComments(raw));
      if (parsed && typeof parsed === "object") {
        return { ...defaults, ...parsed };
      }
    } catch {
      // Ignore malformed candidate and try next fallback file
    }
  }

  return defaults;
}

function isModelAvailableInMap(parsedRef, availableModels) {
  if (!availableModels || availableModels.size === 0) return true;
  const variants = availableModels.get(parsedRef.baseId);
  if (variants === undefined) return false;
  if (!parsedRef.variant || parsedRef.variant === "default") return true;
  if (variants instanceof Set && variants.size > 0) {
    return variants.has(parsedRef.variant);
  }
  return true;
}

export function planUnifiedFallback({
  currentModel,
  agent = "build",
  fallbackConfig,
  cooldownMap = null,
  availableModels = null,
  nowMs = Date.now(),
  attemptCount = 0,
  triedBaseIds = null,
  elapsedFallbackMs = 0,
  maxTotalFallbackMs = null,
  keyPoolByProvider = null,
}) {
  if (!fallbackConfig || fallbackConfig.enabled === false) {
    return { success: false, reason: "disabled", error: "Fallback is disabled" };
  }

  let currentParsed = null;
  try {
    currentParsed = parseModelRef(currentModel);
  } catch {}

  const normAgent = String(agent || "build").trim().toLowerCase();
  const agentsMap = fallbackConfig.agents && typeof fallbackConfig.agents === "object" ? fallbackConfig.agents : {};
  const agentEntry = agentsMap[normAgent] || agentsMap[String(agent || "").trim()];

  const resolvedBudgetMs =
    Number.isFinite(Number(maxTotalFallbackMs)) && Number(maxTotalFallbackMs) > 0
      ? Number(maxTotalFallbackMs)
      : Number.isFinite(Number(agentEntry && agentEntry.max_total_fallback_seconds))
        ? Number(agentEntry.max_total_fallback_seconds) * 1000
        : Number.isFinite(Number(fallbackConfig.max_total_fallback_seconds))
          ? Number(fallbackConfig.max_total_fallback_seconds) * 1000
          : DEFAULT_MAX_TOTAL_FALLBACK_SECONDS * 1000;
  if (resolvedBudgetMs > 0 && Number(elapsedFallbackMs) >= resolvedBudgetMs) {
    return {
      success: false,
      reason: "fallback_budget_exceeded",
      elapsedFallbackMs: Number(elapsedFallbackMs),
      maxTotalFallbackMs: resolvedBudgetMs,
      error: `Total fallback execution budget exceeded (${Math.round(Number(elapsedFallbackMs) / 1000)}s >= ${Math.round(
        resolvedBudgetMs / 1000
      )}s)`,
    };
  }

  const maxAttempts = Number.isFinite(Number(fallbackConfig.max_fallback_attempts))
    ? Number(fallbackConfig.max_fallback_attempts)
    : 19;
  if (attemptCount >= maxAttempts) {
    return {
      success: false,
      reason: "max_attempts_reached",
      attemptCount,
      error: "Max fallback attempts reached",
    };
  }

  const rawList =
    agentEntry && Array.isArray(agentEntry.fallback_models) && agentEntry.fallback_models.length > 0
      ? agentEntry.fallback_models
      : Array.isArray(fallbackConfig.fallback_models)
        ? fallbackConfig.fallback_models
        : [];

  if (rawList.length === 0) {
    return { success: false, reason: "no_candidates", error: "No fallback models configured" };
  }

  const seenBaseIds = new Set();
  const cooledEligible = [];
  let eligibleCount = 0;

  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i];
    if (typeof raw !== "string" || !raw.trim()) continue;
    let parsed;
    try {
      parsed = parseModelRef(raw);
    } catch {
      continue;
    }
    if (seenBaseIds.has(parsed.baseId)) continue;
    seenBaseIds.add(parsed.baseId);

    if (currentParsed && parsed.baseId === currentParsed.baseId) continue;
    if (triedBaseIds && triedBaseIds.has(parsed.baseId)) continue;
    if (!isModelAvailableInMap(parsed, availableModels)) continue;

    eligibleCount++;
    const provPool =
      keyPoolByProvider instanceof Map
        ? keyPoolByProvider.get(parsed.providerID)
        : keyPoolByProvider && typeof keyPoolByProvider === "object"
          ? keyPoolByProvider[parsed.providerID]
          : null;
    if (Array.isArray(provPool) && provPool.length > 0) {
      const keyPick = selectHealthyKeyForProvider({
        providerID: parsed.providerID,
        baseId: parsed.baseId,
        keyPool: provPool,
        cooldownMap,
        nowMs,
      });
      if (!keyPick.selected) {
        cooledEligible.push({
          chainIdx: i,
          modelRef: parsed.modelName,
          baseId: parsed.baseId,
          providerID: parsed.providerID,
          id: parsed.id,
          variant: parsed.variant,
          expiresAtMs: keyPick.earliestRetryAtMs || 0,
        });
        continue;
      }
      return {
        success: true,
        newModel: parsed.modelName,
        baseId: parsed.baseId,
        providerID: parsed.providerID,
        id: parsed.id,
        variant: parsed.variant,
        selectedKeyId: keyPick.keyId,
        failedModel: currentParsed ? currentParsed.modelName : String(currentModel || ""),
      };
    }

    const exp = getEffectiveCooldownExpiry(parsed.baseId, cooldownMap, nowMs);
    if (exp > nowMs) {
      cooledEligible.push({
        chainIdx: i,
        modelRef: parsed.modelName,
        baseId: parsed.baseId,
        providerID: parsed.providerID,
        id: parsed.id,
        variant: parsed.variant,
        expiresAtMs: exp,
      });
      continue;
    }

    return {
      success: true,
      newModel: parsed.modelName,
      baseId: parsed.baseId,
      providerID: parsed.providerID,
      id: parsed.id,
      variant: parsed.variant,
      failedModel: currentParsed ? currentParsed.modelName : String(currentModel || ""),
    };
  }

  if (cooledEligible.length > 0) {
    cooledEligible.sort(
      (a, b) =>
        a.expiresAtMs - b.expiresAtMs ||
        a.chainIdx - b.chainIdx ||
        (a.baseId < b.baseId ? -1 : a.baseId > b.baseId ? 1 : 0)
    );
    const earliest = cooledEligible[0];
    return {
      success: false,
      reason: "all_candidates_cooled",
      cooledCount: cooledEligible.length,
      earliestRetryAtMs: earliest.expiresAtMs,
      retryAfterMs: Math.max(0, earliest.expiresAtMs - nowMs),
      earliestCandidate: earliest.baseId,
      error: `All ${cooledEligible.length} fallback candidate(s) are in cooldown; earliest retry in ${Math.ceil(
        Math.max(0, earliest.expiresAtMs - nowMs) / 1000
      )}s (${earliest.baseId})`,
    };
  }

  return {
    success: false,
    reason: eligibleCount === 0 && triedBaseIds && triedBaseIds.size > 0 ? "exhausted" : "no_candidates",
    error: "No available fallback candidates",
  };
}

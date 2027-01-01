import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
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
export const BILLING_GATE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_TIMEOUT_SECONDS = 90;
export const DEFAULT_MAX_TOTAL_FALLBACK_SECONDS = 210;
export const MAX_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const FREE_ACCESS_DISABLED_RE =
  /\bfree[\s_-]+models?\s+(?:are|is)\s+(?:turned\s+off|disabled)\b|\bfree_models_disabled\b/i;
const MODEL_OR_FUNCTION_NOT_FOUND_RE =
  /(?:function\s+['"]?[0-9a-f-]{8,}['"]?\s*:\s*not\s+found(?:\s+for\s+account)?|not\s+found\s+for\s+account|model[\s._-]+not[\s._-]+found|the\s+model\s+[`'"]?[^\s`'"]+[`'"]?\s+does\s+not\s+exist|no\s+endpoints?\s+found\s+for\s+|unknown\s+model\b|model_not_found|endpoint\s+not\s+found)/i;
const BILLING_OR_RECHARGE_GATE_RE =
  /(?:not\s+been\s+recharged|please\s+recharge|need\s+to\s+recharge|top[\s_-]?up|console\.aihubmix\.com\/topup|can\s+only\s+try\s+\d+\s+times|insufficient[\s_]+(?:balance|credits?|funds?|quota)|credit[\s_]+balance|balance\s+(?:is\s+)?(?:too\s+)?low|organization'?s\s+balance|low\s+(?:account\s+|credit\s+)?balance|zero\s+balance|billing\s+(?:limit|required|suspended)|out\s+of\s+credits?|trial[\s_]+(?:limit|expired|exhausted)|account\s+requires?\s+(?:recharge|billing|payment|top[\s_-]?up)|payment\s+required)/i;
const UPSTREAM_UNAVAILABLE_RE =
  /(?:upstream\s+request\s+failed|endpoint\s+(?:is\s+)?(?:temporarily\s+)?unavailable|model\s+(?:is\s+)?(?:temporarily\s+)?unavailable|deployment\s+(?:is\s+)?unavailable|backend\s+(?:is\s+)?unavailable|service\s+(?:is\s+)?(?:temporarily\s+)?unavailable|no\s+healthy\s+(?:upstream|endpoint|backend))/i;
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

export class AdmissionBlockedError extends Error {
  constructor(code, message, { target = "", phase = "", reason = "" } = {}) {
    super(message);
    this.name = "AdmissionBlockedError";
    this.code = code || "ADMISSION_BLOCKED";
    this.target = target;
    this.phase = phase;
    this.reason = reason || message;
  }
}

/**
 * Canonical model alias normalization (exact mirror of PowerShell ConvertTo-CanonicalModelAlias).
 * Preserves provider boundary, nested namespaces, and :suffix (e.g. :free), while normalizing
 * adjacent numeric version separators (1-2-3 -> 1.2.3, 1-2-3-4 -> 1.2.3.4) until stable.
 */
export function canonicalizeModelAlias(modelRef) {
  let raw = String(modelRef || "").trim();
  if (!raw) return "";
  const hashIdx = raw.indexOf("#");
  if (hashIdx >= 0) raw = raw.slice(0, hashIdx);
  const slashIdx = raw.indexOf("/");
  let prov = "";
  let rest = raw;
  if (slashIdx > 0) {
    prov = raw.slice(0, slashIdx).trim().toLowerCase();
    rest = raw.slice(slashIdx + 1);
  }
  const colonIdx = rest.indexOf(":");
  const slugPart = colonIdx >= 0 ? rest.slice(0, colonIdx) : rest;
  const suffix = colonIdx >= 0 ? rest.slice(colonIdx).toLowerCase() : "";
  const segs = slugPart.split("/").map((segment) => {
    let seg = segment.toLowerCase();
    let prev = null;
    while (seg !== prev) {
      prev = seg;
      seg = seg.replace(/([0-9])-([0-9])/g, "$1.$2");
    }
    return seg;
  });
  const normPath = `${segs.join("/")}${suffix}`;
  return prov ? `${prov}/${normPath}` : normPath;
}

function isStrictFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

function parseStrictIntCeiling(v, { min = 1, max = 1000 } = {}) {
  if (!isStrictFiniteNumber(v) || !Number.isInteger(v)) return null;
  if (v < min || v > max) return null;
  return v;
}

function parseStrictPositiveNum(v, { min = 0.001, max = 86400 } = {}) {
  if (!isStrictFiniteNumber(v)) return null;
  if (v < min || v > max) return null;
  return v;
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
  const isModelNotFound = MODEL_OR_FUNCTION_NOT_FOUND_RE.test(errStr);
  const isBillingGate = BILLING_OR_RECHARGE_GATE_RE.test(errStr) || FREE_ACCESS_DISABLED_RE.test(errStr);
  const isUpstreamUnavailable = UPSTREAM_UNAVAILABLE_RE.test(errStr);
  const retryableRe =
    /(?:401|402|403|413|429|503|529|provider\.free-limit|FreeUsageLimitError|rate[_ ]limit|free usage limit|free-models-per-day|quota|tenant.*quota|payment required|insufficient_quota|unauthorized|invalid[_\s-]*api[_\s-]*key|unavailable|overloaded|timed? out|provider\.transport|model.?not.?found|missing.?api.?key)/i;
  if (!retryableRe.test(errStr) && !isModelNotFound && !isBillingGate && !isUpstreamUnavailable) {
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
  } else if (isBillingGate) {
    rawDuration = BILLING_GATE_COOLDOWN_MS;
  } else if (/(?:00:00\s*UTC|free-models-per-day|free calls used today|daily\s+(?:limit|quota)|per[- ]day)/i.test(errStr)) {
    rawDuration = msUntilNextUtcMidnight(nowMs);
  } else if (explicitStatus === 401 || explicitStatus === 402 || isModelNotFound) {
    rawDuration = AUTH_OR_BILLING_COOLDOWN_MS;
  } else {
    rawDuration = floorMs;
  }
  const durationMs = Math.min(MAX_COOLDOWN_MS, Math.max(floorMs, rawDuration));

  const providerWide =
    isBillingGate ||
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
  // Account opt-in required. Skip this provider without treating arbitrary 403s as transient.
  if (FREE_ACCESS_DISABLED_RE.test(errStr)) return true;

  // retry_on_errors is authoritative whenever an explicit HTTP status code is present
  const httpStatus = extractExplicitHttpStatusCode(errorObj, errStr);
  if (httpStatus !== null) {
    if (codes.includes(httpStatus)) return true;
    if (httpStatus === 404 && MODEL_OR_FUNCTION_NOT_FOUND_RE.test(errStr)) {
      return true;
    }
    if ((httpStatus === 400 || httpStatus === 403 || httpStatus === 422) && BILLING_OR_RECHARGE_GATE_RE.test(errStr)) {
      return true;
    }
    if ((httpStatus === 400 || httpStatus === 404 || httpStatus === 422) && UPSTREAM_UNAVAILABLE_RE.test(errStr)) {
      return true;
    }
    return false;
  }

  if (
    MODEL_OR_FUNCTION_NOT_FOUND_RE.test(errStr) ||
    BILLING_OR_RECHARGE_GATE_RE.test(errStr) ||
    UPSTREAM_UNAVAILABLE_RE.test(errStr) ||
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
  let transientOpenRetries = 0;
  const MAX_TRANSIENT_OPEN_RETRIES = 25;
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
      const isTransientLockOpenErr = Boolean(
        err &&
          (err.code === "EBUSY" ||
            (process.platform === "win32" && (err.code === "EPERM" || err.code === "EACCES")))
      );
      if (isTransientLockOpenErr && transientOpenRetries < MAX_TRANSIENT_OPEN_RETRIES && Date.now() < deadline) {
        transientOpenRetries += 1;
        syncSleepMs(15);
        continue;
      }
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

export const DEFAULT_PRIVACY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class PrivacyStateError extends Error {
  constructor(code, message, { statePath = "", cause = undefined } = {}) {
    super(message);
    this.name = "PrivacyStateError";
    this.code = code;
    this.statePath = statePath;
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * Load persisted per-session /private state with TTL pruning.
 * By default fails closed by throwing PrivacyStateError when the state file exists but is corrupt/unreadable.
 */
export function loadPrivacyState(statePath, nowMs = Date.now(), { fsOps = fs, throwOnCorrupt = true } = {}) {
  const map = new Map();
  if (!statePath) return map;
  let exists = false;
  try {
    exists = fsOps.existsSync(statePath);
  } catch (err) {
    if (!throwOnCorrupt) return new Map();
    throw new PrivacyStateError(
      "PRIVACY_READ_ERROR",
      `Failed to stat privacy state file '${statePath}': ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }
  if (!exists) return map;

  let raw;
  try {
    raw = fsOps.readFileSync(statePath, "utf8");
  } catch (err) {
    if (!throwOnCorrupt) return new Map();
    throw new PrivacyStateError(
      "PRIVACY_READ_ERROR",
      `Failed to read privacy state file '${statePath}': ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    if (!throwOnCorrupt) return new Map();
    throw new PrivacyStateError(
      "PRIVACY_STATE_CORRUPT",
      `Privacy state file '${statePath}' contains invalid JSON: ${err && err.message ? err.message : String(err)}`,
      { statePath, cause: err }
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    if (!throwOnCorrupt) return new Map();
    throw new PrivacyStateError(
      "PRIVACY_STATE_CORRUPT",
      `Privacy state file '${statePath}' must be a JSON object.`,
      { statePath }
    );
  }
  const sessions =
    parsed.sessions !== undefined ? parsed.sessions : parsed;
  if (!sessions || typeof sessions !== "object" || Array.isArray(sessions)) {
    if (!throwOnCorrupt) return new Map();
    throw new PrivacyStateError(
      "PRIVACY_STATE_CORRUPT",
      `Privacy state file '${statePath}' sessions field must be a JSON object.`,
      { statePath }
    );
  }
  for (const [k, v] of Object.entries(sessions)) {
    if (typeof k !== "string" || !k.trim()) continue;
    const exp = Number(v);
    if (Number.isFinite(exp) && exp > nowMs) {
      map.set(k.trim(), exp);
    }
  }
  return map;
}

/**
 * Atomically merge and persist per-session /private expiry timestamps to disk under a sidecar lock
 * so concurrent OpenCode workers never overwrite each other's privacy flags.
 */
export function savePrivacyState(
  statePath,
  sessionExpiryMap,
  nowMs = Date.now(),
  {
    fsOps = fs,
    removedSessionIds = null,
    lockTimeoutMs = 8000,
    initGraceMs = 2500,
    identityFn = getProcessIdentity,
    selfIdentityFn = getSelfProcessIdentity,
  } = {}
) {
  if (!statePath || !(sessionExpiryMap instanceof Map)) return;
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
    const merged = loadPrivacyState(statePath, nowMs, { fsOps, throwOnCorrupt: true });
    if (removedSessionIds) {
      for (const rmId of removedSessionIds) {
        if (typeof rmId === "string" && rmId.trim()) merged.delete(rmId.trim());
      }
    }
    for (const [k, v] of sessionExpiryMap.entries()) {
      if (typeof k !== "string" || !k.trim()) continue;
      const key = k.trim();
      if (removedSessionIds && removedSessionIds.has && removedSessionIds.has(key)) continue;
      const exp = Number(v);
      if (Number.isFinite(exp) && exp > nowMs) {
        merged.set(key, Math.max(merged.get(key) || 0, exp));
      }
    }
    const sessions = {};
    for (const [k, v] of merged.entries()) {
      if (v > nowMs) sessions[k] = v;
    }
    const payload =
      JSON.stringify({ schemaVersion: 1, updatedAt: nowMs, sessions }, null, 2) + "\n";
    let fd = null;
    try {
      fd = fsOps.openSync(tmpPath, "wx");
      fsOps.writeSync(fd, payload, 0, "utf8");
      if (typeof fsOps.fsyncSync === "function") {
        fsOps.fsyncSync(fd);
      }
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
    if (renameErr) throw renameErr;
  } finally {
    try {
      if (fsOps.existsSync(tmpPath)) fsOps.unlinkSync(tmpPath);
    } catch {}
    releaseSidecarLock(lockInfo, { fsOps });
  }
}

export const PERMANENTLY_EXCLUDED_PROVIDERS = new Set([
  "axforge",
  "aion",
  "siliconflow-cn",
  "mistral",
  "huggingface",
  "ollama-cloud",
  "cerebras",
  "github-models",
  "agy",
  "kiro",
  "t3-web",
  "logfare",
  "sambanova",
  "modelscope",
  "bothub",
  "runcrate",
]);

const COST_CLASS_ENV_GATES = Object.freeze({
  copilot_entitlement: "OPENCODE_COPILOT_ZERO_OVERAGE_CONFIRMED",
  google_free_tier_only: "OPENCODE_GOOGLE_FREE_TIER_CONFIRMED",
  dev_free_tier_only: "OPENCODE_DEV_FREE_TIERS_CONFIRMED",
  omniroute_free_proxy: "OPENCODE_OMNIROUTE_FREE_CONFIRMED",
});

export function loadDefaultAllowlist() {
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const alPath = path.join(here, "..", "workflow", "allowlist.json");
    if (!fs.existsSync(alPath)) return null;
    return JSON.parse(fs.readFileSync(alPath, "utf8"));
  } catch {
    return null;
  }
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function getProviderPolicyEntry(allowlist, providerID) {
  if (!isPlainObject(allowlist) || !isPlainObject(allowlist.provider_policies)) return null;
  const raw = typeof providerID === "string" ? providerID.trim() : "";
  if (!raw) return null;
  const low = raw.toLowerCase();
  const policies = allowlist.provider_policies;
  if (Object.prototype.hasOwnProperty.call(policies, low)) return policies[low];
  if (Object.prototype.hasOwnProperty.call(policies, raw)) return policies[raw];
  for (const [k, v] of Object.entries(policies)) {
    if (k.toLowerCase() === low) return v;
  }
  return null;
}

/**
 * Strict fail-closed provider admission check (JS parity with PowerShell Get-ProviderAdmission).
 * Unknown, missing, malformed, non-boolean, card-required, KYC, retired, paid-only,
 * tos_policy=avoid, and permanently excluded providers are denied.
 */
export function evaluateProviderAdmission(allowlist, providerID, { env = process.env, checkEnv = true } = {}) {
  const e = env && typeof env === "object" ? env : {};
  const provNorm = typeof providerID === "string" ? providerID.trim().toLowerCase() : "";
  if (!provNorm) {
    return { provider: provNorm, status: "Blocked", reason: "empty provider id (default-deny)" };
  }
  if (PERMANENTLY_EXCLUDED_PROVIDERS.has(provNorm)) {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' is permanently excluded` };
  }
  if (!isPlainObject(allowlist) || !isPlainObject(allowlist.provider_policies)) {
    return { provider: provNorm, status: "Blocked", reason: `missing provider_policies for '${provNorm}' (default-deny)` };
  }
  const policy = getProviderPolicyEntry(allowlist, provNorm);
  if (!isPlainObject(policy)) {
    return { provider: provNorm, status: "Blocked", reason: `unknown provider '${provNorm}' has no policy (default-deny)` };
  }

  for (const field of ["hard_stop_verified", "card_required", "billing_required"]) {
    if (typeof policy[field] !== "boolean") {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' field '${field}' must be a strict boolean` };
    }
  }
  if (Object.prototype.hasOwnProperty.call(policy, "kyc_required")) {
    if (typeof policy.kyc_required !== "boolean") {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' field 'kyc_required' must be a strict boolean` };
    }
    if (policy.kyc_required === true) {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' requires KYC` };
    }
  }
  if (Object.prototype.hasOwnProperty.call(policy, "retired")) {
    if (typeof policy.retired !== "boolean") {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' field 'retired' must be a strict boolean` };
    }
    if (policy.retired === true) {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' is retired` };
    }
  }

  if (typeof policy.admission !== "string" || !policy.admission.trim()) {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' missing valid string 'admission' (default-deny)` };
  }
  if (typeof policy.tos_policy !== "string" || !policy.tos_policy.trim()) {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' missing valid string 'tos_policy' (default-deny)` };
  }

  const admission = policy.admission.trim().toLowerCase();
  const tos = policy.tos_policy.trim().toLowerCase();
  const classification = typeof policy.classification === "string" ? policy.classification.trim().toLowerCase() : "";

  if (tos === "avoid") {
    return { provider: provNorm, status: "Blocked", reason: `tos_policy=avoid for provider '${provNorm}'` };
  }
  if (admission === "excluded" || admission === "rejected") {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' is ${admission}` };
  }
  if (classification === "retired" || classification === "prepaid_or_paid" || classification === "excluded") {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' classification '${classification}' is ineligible` };
  }
  if (policy.card_required === true) {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' requires a payment card` };
  }
  if (admission === "pending" || admission === "candidate") {
    return {
      provider: provNorm,
      status: "Pending",
      reason: `provider '${provNorm}' is ${admission}: needs live probe and hard_stop_verified before admission`,
    };
  }
  if (admission !== "admitted") {
    return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' has unknown admission value '${admission}'` };
  }
  if (tos !== "allowed" || policy.hard_stop_verified !== true) {
    return {
      provider: provNorm,
      status: "Blocked",
      reason: `provider '${provNorm}' admitted without tos_policy=allowed and hard_stop_verified=true`,
    };
  }
  if (policy.billing_required === true) {
    const isEntitlement =
      classification === "subscription_entitlement" &&
      policy.entitlement_only === true &&
      typeof policy.requires_env === "string" &&
      policy.requires_env.trim().length > 0;
    if (!isEntitlement) {
      return {
        provider: provNorm,
        status: "Blocked",
        reason: `provider '${provNorm}' requires billing without strict entitlement_only zero-overage gate`,
      };
    }
  }
  if (checkEnv && typeof policy.requires_env === "string" && policy.requires_env.trim()) {
    const reqEnv = policy.requires_env.trim();
    if (e[reqEnv] !== "true") {
      return { provider: provNorm, status: "Blocked", reason: `provider '${provNorm}' requires env ${reqEnv}=true` };
    }
  }
  if (checkEnv && String(e.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true") {
    const tod = policy.trains_on_data;
    if (tod !== false) {
      return {
        provider: provNorm,
        status: "Blocked",
        code: "PRIVACY_MODE_BLOCKED",
        reason: `provider '${provNorm}' blocked by OPENCODE_PRIVACY_MODE=true (trains_on_data=${tod === undefined ? "missing" : String(tod)})`,
      };
    }
  }
  return { provider: provNorm, status: "Admitted", reason: "verified" };
}

function getPresetRequiredEnvList(presetObj) {
  if (!isPlainObject(presetObj)) return [];
  if (Array.isArray(presetObj.requires_envs)) return presetObj.requires_envs.filter((x) => typeof x === "string" && x.trim());
  if (typeof presetObj.requires_env === "string" && presetObj.requires_env.trim()) return [presetObj.requires_env.trim()];
  return [];
}

/**
 * Resolve a model reference strictly within its provider-scoped canonical alias group.
 * Rejects ambiguous collisions BEFORE any exact-key metadata match can succeed.
 */
export function resolveCanonicalAllowlistModel(allowlist, parts) {
  if (!allowlist || !isPlainObject(allowlist.models) || !parts || !parts.providerID || !parts.baseId) {
    return { valid: false, code: "MODEL_NOT_ALLOWLISTED", key: null, meta: null, matches: [] };
  }
  const provLow = String(parts.providerID).toLowerCase();
  const canonBase = canonicalizeModelAlias(parts.baseId);
  const matches = [];
  for (const [mk, mv] of Object.entries(allowlist.models)) {
    const mSlash = mk.indexOf("/");
    if (mSlash < 1) continue;
    if (mk.slice(0, mSlash).toLowerCase() === provLow && canonicalizeModelAlias(mk) === canonBase) {
      matches.push({ key: mk, meta: mv });
    }
  }
  if (matches.length === 0) {
    return { valid: false, code: "MODEL_NOT_ALLOWLISTED", key: null, meta: null, matches };
  }
  if (matches.length > 1) {
    return { valid: false, code: "AMBIGUOUS_MODEL_ALIAS", key: null, meta: null, matches };
  }
  return { valid: true, code: null, key: matches[0].key, meta: matches[0].meta, matches };
}

/**
 * Centralized fail-closed runtime admission gate for primary routing, fallback planning,
 * replanning, and immediate pre-dispatch revalidation.
 */
export function validateRuntimeModelAdmission(
  modelRef,
  {
    allowlist,
    activePreset = "strict-free-no-copilot",
    env = process.env,
    isPrimary = false,
    availableModels = null,
    requireCatalog = false,
  } = {}
) {
  const e = env && typeof env === "object" ? env : {};
  if (!isPlainObject(allowlist) || !isPlainObject(allowlist.models) || !isPlainObject(allowlist.presets) || !isPlainObject(allowlist.provider_policies)) {
    return { valid: false, code: "ADMISSION_POLICY_MISSING", reason: "missing or malformed allowlist (models/presets/provider_policies)" };
  }
  let parts;
  try {
    parts = parseModelRef(modelRef);
  } catch (err) {
    return { valid: false, code: "INVALID_MODEL_REF", reason: err && err.message ? err.message : "invalid model ref" };
  }

  if (parts.variant) {
    const allowedVars = Array.isArray(allowlist.allowed_variants) ? allowlist.allowed_variants : null;
    if (allowedVars && !allowedVars.includes(parts.variant)) {
      return { valid: false, code: "VARIANT_NOT_ALLOWED", reason: `variant '#${parts.variant}' is not in allowlist.allowed_variants` };
    }
  }

  const forbiddenPrefixes = Array.isArray(allowlist.forbidden_runtime_prefixes) ? allowlist.forbidden_runtime_prefixes : [];
  const lowBase = parts.baseId.toLowerCase();
  for (const pref of forbiddenPrefixes) {
    if (pref && lowBase.startsWith(String(pref).toLowerCase())) {
      return { valid: false, code: "FORBIDDEN_PREFIX", reason: `model '${parts.baseId}' matches forbidden prefix '${pref}'` };
    }
  }

  const canonBase = canonicalizeModelAlias(parts.baseId);

  // Exclusions ALWAYS take precedence over positive alias matches
  if (isPlainObject(allowlist.excluded_broken_models)) {
    for (const exKey of Object.keys(allowlist.excluded_broken_models)) {
      if (exKey.toLowerCase() === lowBase || canonicalizeModelAlias(exKey) === canonBase) {
        return { valid: false, code: "EXCLUDED_MODEL", reason: `model '${parts.baseId}' is excluded as broken` };
      }
    }
  }

  const provCheck = evaluateProviderAdmission(allowlist, parts.providerID, { env: e, checkEnv: true });
  if (provCheck.status !== "Admitted") {
    return { valid: false, code: provCheck.code || "PROVIDER_NOT_ADMITTED", reason: provCheck.reason };
  }

  if (parts.providerID === "inferdex" && !parts.baseId.endsWith(":free")) {
    return { valid: false, code: "INFERDEX_NON_FREE", reason: "InferDex requires an explicit :free model ID" };
  }
  if (parts.providerID === "literouter" && !parts.baseId.endsWith(":free")) {
    return { valid: false, code: "LITEROUTER_NON_FREE", reason: "LiteRouter requires an explicit :free model ID" };
  }
  if (parts.providerID === "openrouter" && !parts.baseId.endsWith(":free")) {
    return { valid: false, code: "OPENROUTER_NON_FREE", reason: `OpenRouter model '${parts.baseId}' must end with ':free'` };
  }
  if (parts.providerID === "omniroute" && e.OPENCODE_OMNIROUTE_FREE_CONFIRMED !== "true") {
    return { valid: false, code: "OMNIROUTE_OPT_IN_REQUIRED", reason: `OmniRoute requires OPENCODE_OMNIROUTE_FREE_CONFIRMED=true` };
  }

  const provPolicy = getProviderPolicyEntry(allowlist, parts.providerID);
  if (String(e.OPENCODE_PRIVACY_MODE || "").trim().toLowerCase() === "true") {
    const tod = isPlainObject(provPolicy) ? provPolicy.trains_on_data : undefined;
    if (tod !== false) {
      return {
        valid: false,
        code: "PRIVACY_MODE_BLOCKED",
        reason: `provider '${parts.providerID}' blocked by OPENCODE_PRIVACY_MODE=true (trains_on_data=${tod === undefined ? "missing" : String(tod)})`,
      };
    }
  }
  if (isPlainObject(provPolicy)) {
    if (isPrimary && provPolicy.allow_primary === false) {
      return { valid: false, code: "EMERGENCY_TAIL_ONLY", reason: `provider '${parts.providerID}' is emergency-tail only and cannot be primary` };
    }
    if (Array.isArray(provPolicy.excluded_paid_models)) {
      const slugLow = parts.id.toLowerCase();
      for (const ex of provPolicy.excluded_paid_models) {
        const exStr = typeof ex === "string" ? ex.trim() : "";
        if (!exStr) continue;
        const exLow = exStr.toLowerCase();
        const exFull =
          exStr.includes("/") && exLow.startsWith(`${parts.providerID.toLowerCase()}/`)
            ? exStr
            : `${parts.providerID}/${exStr}`;
        if (slugLow === exLow || lowBase === exFull.toLowerCase() || canonicalizeModelAlias(exFull) === canonBase) {
          return { valid: false, code: "EXCLUDED_PAID_MODEL", reason: `model '${parts.baseId}' is excluded as paid-only` };
        }
      }
    }
  }

  const canonicalMatch = resolveCanonicalAllowlistModel(allowlist, parts);
  if (!canonicalMatch.valid) {
    if (canonicalMatch.code === "AMBIGUOUS_MODEL_ALIAS") {
      return { valid: false, code: "AMBIGUOUS_MODEL_ALIAS", reason: `model '${parts.baseId}' matches multiple ambiguous aliases in allowlist.models` };
    }
    return { valid: false, code: "MODEL_NOT_ALLOWLISTED", reason: `model '${parts.baseId}' is not explicitly in allowlist.models` };
  }
  const meta = canonicalMatch.meta;
  if (!isPlainObject(meta)) {
    return { valid: false, code: "MODEL_NOT_ALLOWLISTED", reason: `model '${parts.baseId}' metadata is invalid in allowlist.models` };
  }

  if (e.OPENCODE_REQUIRES_VISION === "true" && meta.vision !== true) {
    return { valid: false, code: "IMAGE_INPUT_REQUIRED", reason: "This request needs a free model with image input." };
  }

  const resolvedPreset =
    activePreset === undefined
      ? "strict-free-no-copilot"
      : typeof activePreset === "string" && activePreset.trim()
        ? activePreset.trim()
        : "";
  if (!resolvedPreset) {
    return { valid: false, code: "PRESET_INVALID", reason: "activePreset must be a non-empty string" };
  }
  const presetObj = allowlist.presets[resolvedPreset];
  if (!isPlainObject(presetObj)) {
    return { valid: false, code: "PRESET_INVALID", reason: `preset '${resolvedPreset}' is not defined in allowlist.presets` };
  }
  const reqPresetEnvs = getPresetRequiredEnvList(presetObj);
  for (const rEnv of reqPresetEnvs) {
    if (e[rEnv] !== "true") {
      return { valid: false, code: "PRESET_ENV_UNCONFIRMED", reason: `preset '${resolvedPreset}' requires env ${rEnv}=true` };
    }
  }

  const costClass = typeof meta.cost_class === "string" ? meta.cost_class : "";
  if (!costClass) {
    return { valid: false, code: "COST_CLASS_MISSING", reason: `model '${parts.baseId}' missing cost_class` };
  }
  const allowedClasses = Array.isArray(presetObj.allowed_cost_classes) ? presetObj.allowed_cost_classes : [];
  if (!allowedClasses.includes(costClass)) {
    return { valid: false, code: "COST_CLASS_DISALLOWED", reason: `model '${parts.baseId}' cost_class '${costClass}' disallowed by preset '${resolvedPreset}'` };
  }
  const classGateEnv = COST_CLASS_ENV_GATES[costClass];
  if (classGateEnv && e[classGateEnv] !== "true") {
    return { valid: false, code: "COST_CLASS_ENV_UNCONFIRMED", reason: `cost_class '${costClass}' requires env ${classGateEnv}=true` };
  }

  if (requireCatalog && !(availableModels instanceof Map && availableModels.size > 0)) {
    return { valid: false, code: "CATALOG_UNAVAILABLE", reason: `live catalog unavailable while requireCatalog=true for '${parts.baseId}'` };
  }
  if (availableModels instanceof Map && availableModels.size > 0 && !isModelAvailableInMap(parts, availableModels)) {
    return { valid: false, code: "MODEL_NOT_IN_CATALOG", reason: `model '${parts.baseId}' not present in live catalog` };
  }

  return { valid: true, parts, meta, preset: resolvedPreset };
}

/**
 * Determine if a failure is key-scoped (401/402/429/rate/quota) vs a genuine provider outage.
 */
export function isKeyScopedFailure(errorObj) {
  const status = extractExplicitHttpStatusCode(errorObj);
  if (status === 401 || status === 402 || status === 429) return true;
  if (status === 500 || status === 502 || status === 503 || status === 504 || status === 529) return false;
  const text = stringifyErrorForMatch(errorObj);
  return /(?:rate[-_ ]?limit|too many requests|quota|free[-_ ]?limit|free[-_ ]?models[-_ ]?per[-_ ]?day|unauthorized|invalid api key|insufficient[-_ ]?credit|billing)/i.test(text);
}

/**
 * Build request-scoped HTTP headers for a provider.
 * For anonymous providers (send_authorization_header === false, e.g. OVHcloud),
 * strips all Authorization / Proxy-Authorization / x-api-key headers unconditionally.
 */
export function buildProviderRequestHeaders({ providerID, headers = {}, allowlist = null, secret = null } = {}) {
  const out = {};
  if (headers && typeof headers === "object") {
    for (const [k, v] of Object.entries(headers)) {
      if (v === undefined || v === null) continue;
      out[k] = String(v);
    }
  }
  const provNorm = typeof providerID === "string" ? providerID.trim().toLowerCase() : "";
  const policy = getProviderPolicyEntry(allowlist, provNorm);
  const anonymousOnly = Boolean(policy && policy.send_authorization_header === false);

  const deleteCaseInsensitive = (targetLower) => {
    for (const k of Object.keys(out)) {
      if (k.toLowerCase() === targetLower) delete out[k];
    }
  };

  if (anonymousOnly) {
    deleteCaseInsensitive("authorization");
    deleteCaseInsensitive("proxy-authorization");
    deleteCaseInsensitive("x-api-key");
    deleteCaseInsensitive("x-goog-api-key");
    return out;
  }

  if (typeof secret === "string" && secret.trim()) {
    if (provNorm === "google") {
      deleteCaseInsensitive("x-goog-api-key");
      out["x-goog-api-key"] = secret.trim();
    } else {
      deleteCaseInsensitive("authorization");
      out.Authorization = `Bearer ${secret.trim()}`;
    }
  }
  return out;
}

/**
 * Transport wrapper enforcing anonymous header stripping (OVHcloud) and request-scoped auth.
 */
export async function sendProviderHttpRequest({
  url,
  providerID,
  allowlist = null,
  headers = {},
  body = undefined,
  method = "POST",
  secret = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch implementation unavailable");
  }
  const finalHeaders = buildProviderRequestHeaders({ providerID, headers, allowlist, secret });
  const init = { method, headers: finalHeaders };
  if (body !== undefined && body !== null) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return fetchImpl(url, init);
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
  const keyScoped = cleanKeyId ? isKeyScopedFailure(errorObj) || Number(forceDurationMs) > 0 : false;
  const scopedTarget = cleanKeyId ? formatModelKeyCooldownKey(parts.baseId, cleanKeyId) : parts.baseId;
  const providerKey = providerWide
    ? cleanKeyId && keyScoped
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
    ...(cleanKeyId ? { keyId: cleanKeyId, scopedTarget, keyScoped } : {}),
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

/**
 * Case-insensitive agent config lookup (merges multiple case variants using strictest safety ceilings).
 */
export function getNormalizedAgentConfig(fallbackConfig, agent) {
  if (!fallbackConfig || !isPlainObject(fallbackConfig.agents)) return null;
  const target = String(agent || "build").trim().toLowerCase();
  const matched = [];
  for (const [k, v] of Object.entries(fallbackConfig.agents)) {
    if (String(k).trim().toLowerCase() === target && isPlainObject(v)) {
      matched.push(v);
    }
  }
  if (matched.length === 0) return null;
  if (matched.length === 1) return matched[0];
  const merged = {};
  for (const entry of matched) {
    if (Array.isArray(entry.fallback_models) && !merged.fallback_models) {
      merged.fallback_models = entry.fallback_models;
    }
    for (const minKey of ["max_fallback_attempts", "max_total_fallback_seconds", "timeout_seconds", "max_recovery_dispatches_per_session"]) {
      if (Object.prototype.hasOwnProperty.call(entry, minKey)) {
        const cur = merged[minKey];
        const inc = entry[minKey];
        if (typeof cur === "number" && Number.isFinite(cur) && typeof inc === "number" && Number.isFinite(inc)) {
          merged[minKey] = Math.min(cur, inc);
        } else if (cur === undefined) {
          merged[minKey] = inc;
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(entry, "cooldown_seconds")) {
      const cur = merged.cooldown_seconds;
      const inc = entry.cooldown_seconds;
      if (typeof cur === "number" && Number.isFinite(cur) && typeof inc === "number" && Number.isFinite(inc)) {
        merged.cooldown_seconds = Math.max(cur, inc);
      } else if (cur === undefined) {
        merged.cooldown_seconds = inc;
      }
    }
  }
  return merged;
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

  const failClosedGlobal = (reason) => ({
    enabled: false,
    active_preset: "",
    cooldown_seconds: defaults.cooldown_seconds,
    timeout_seconds: defaults.timeout_seconds,
    max_total_fallback_seconds: 0,
    max_fallback_attempts: 0,
    notify_on_fallback: true,
    retry_on_errors: [...DEFAULT_RETRY_ON_ERRORS],
    retryable_error_patterns: [],
    fallback_models: [],
    agents: {},
    _globalConfigCorrupt: true,
    _globalConfigError: reason,
  });

  const clampAgentMap = (baseAgents, projAgents, maxAttemptsCeiling, maxBudgetSecCeiling, timeoutSecCeiling, maxRecoveryCeiling, stripInheritedChains) => {
    const out = {};
    if (isPlainObject(baseAgents)) {
      for (const [k, v] of Object.entries(baseAgents)) {
        if (!isPlainObject(v)) continue;
        const normKey = String(k).trim().toLowerCase();
        if (!normKey) continue;
        const prev = out[normKey] || null;
        const entry = { ...(prev || {}), ...v };
        if (stripInheritedChains) {
          delete entry.fallback_models;
        }
        if (Object.prototype.hasOwnProperty.call(v, "max_fallback_attempts")) {
          const parsedAtt = parseStrictIntCeiling(v.max_fallback_attempts, { min: 1, max: 1000 });
          const nextAtt = parsedAtt !== null ? (maxAttemptsCeiling > 0 ? Math.min(parsedAtt, maxAttemptsCeiling) : 0) : 0;
          entry.max_fallback_attempts = prev && Object.prototype.hasOwnProperty.call(prev, "max_fallback_attempts") ? Math.min(prev.max_fallback_attempts, nextAtt) : nextAtt;
        }
        if (Object.prototype.hasOwnProperty.call(v, "max_total_fallback_seconds")) {
          const parsedBud = parseStrictPositiveNum(v.max_total_fallback_seconds, { min: 0.001, max: 86400 });
          const nextBud = parsedBud !== null ? (maxBudgetSecCeiling > 0 ? Math.min(parsedBud, maxBudgetSecCeiling) : 0) : 0;
          entry.max_total_fallback_seconds = prev && Object.prototype.hasOwnProperty.call(prev, "max_total_fallback_seconds") ? Math.min(prev.max_total_fallback_seconds, nextBud) : nextBud;
        }
        if (Object.prototype.hasOwnProperty.call(v, "timeout_seconds")) {
          let nextTo;
          if (timeoutSecCeiling > 0) {
            const parsedTo = parseStrictPositiveNum(v.timeout_seconds, { min: 0.001, max: 86400 });
            nextTo = parsedTo !== null ? Math.min(parsedTo, timeoutSecCeiling) : timeoutSecCeiling;
          } else {
            const parsedTo = parseStrictPositiveNum(v.timeout_seconds, { min: 0, max: 86400 });
            nextTo = parsedTo !== null ? parsedTo : 0;
          }
          entry.timeout_seconds = prev && Object.prototype.hasOwnProperty.call(prev, "timeout_seconds") ? Math.min(prev.timeout_seconds, nextTo) : nextTo;
        }
        if (Object.prototype.hasOwnProperty.call(v, "cooldown_seconds")) {
          const parsedCd = parseStrictPositiveNum(v.cooldown_seconds, { min: 1, max: MAX_COOLDOWN_MS / 1000 });
          const nextCd = parsedCd !== null ? parsedCd : defaults.cooldown_seconds;
          entry.cooldown_seconds = prev && Object.prototype.hasOwnProperty.call(prev, "cooldown_seconds") ? Math.max(prev.cooldown_seconds, nextCd) : nextCd;
        }
        if (Object.prototype.hasOwnProperty.call(v, "max_recovery_dispatches_per_session")) {
          const recCeiling = maxRecoveryCeiling !== null ? maxRecoveryCeiling : 1000;
          const parsedRec = parseStrictIntCeiling(v.max_recovery_dispatches_per_session, { min: 1, max: 1000 });
          const nextRec = recCeiling > 0 && parsedRec !== null ? Math.min(parsedRec, recCeiling) : 0;
          entry.max_recovery_dispatches_per_session = prev && Object.prototype.hasOwnProperty.call(prev, "max_recovery_dispatches_per_session") ? Math.min(prev.max_recovery_dispatches_per_session, nextRec) : nextRec;
        } else if (prev && Object.prototype.hasOwnProperty.call(prev, "max_recovery_dispatches_per_session")) {
          entry.max_recovery_dispatches_per_session = prev.max_recovery_dispatches_per_session;
        }
        out[normKey] = entry;
      }
    }
    if (!isPlainObject(projAgents)) return out;
    for (const [rawKey, pVal] of Object.entries(projAgents)) {
      if (!isPlainObject(pVal)) continue;
      const canonicalKey = String(rawKey).trim().toLowerCase();
      if (!canonicalKey) continue;
      const gVal = out[canonicalKey] || null;
      const agentOut = gVal ? { ...gVal } : {};
      if (Array.isArray(pVal.fallback_models)) {
        agentOut.fallback_models = pVal.fallback_models.filter((x) => typeof x === "string" && x.trim());
      } else if (stripInheritedChains) {
        delete agentOut.fallback_models;
      }
      const gAttRaw = gVal && Object.prototype.hasOwnProperty.call(gVal, "max_fallback_attempts") ? gVal.max_fallback_attempts : null;
      const gAttCap = gAttRaw !== null ? (gAttRaw === 0 ? 0 : Math.min(maxAttemptsCeiling, gAttRaw)) : maxAttemptsCeiling;
      if (Object.prototype.hasOwnProperty.call(pVal, "max_fallback_attempts")) {
        const pAtt = parseStrictIntCeiling(pVal.max_fallback_attempts, { min: 1, max: 1000 });
        agentOut.max_fallback_attempts = gAttCap === 0 ? 0 : pAtt !== null && gAttCap > 0 ? Math.min(gAttCap, pAtt) : gAttCap;
      } else if (gVal && gAttRaw !== null) {
        agentOut.max_fallback_attempts = gAttCap;
      }
      const gBudRaw = gVal && Object.prototype.hasOwnProperty.call(gVal, "max_total_fallback_seconds") ? gVal.max_total_fallback_seconds : null;
      const gBudCap = gBudRaw !== null ? (gBudRaw === 0 ? 0 : Math.min(maxBudgetSecCeiling, gBudRaw)) : maxBudgetSecCeiling;
      if (Object.prototype.hasOwnProperty.call(pVal, "max_total_fallback_seconds")) {
        const pBud = parseStrictPositiveNum(pVal.max_total_fallback_seconds, { min: 0.001, max: 86400 });
        agentOut.max_total_fallback_seconds = gBudCap === 0 ? 0 : pBud !== null && gBudCap > 0 ? Math.min(gBudCap, pBud) : gBudCap;
      } else if (gVal && gBudRaw !== null) {
        agentOut.max_total_fallback_seconds = gBudCap;
      }
      const gToRaw = gVal && Object.prototype.hasOwnProperty.call(gVal, "timeout_seconds") ? gVal.timeout_seconds : null;
      const gToCap = gToRaw !== null ? Math.min(timeoutSecCeiling > 0 ? timeoutSecCeiling : 86400, gToRaw) : timeoutSecCeiling;
      if (Object.prototype.hasOwnProperty.call(pVal, "timeout_seconds")) {
        const pTo = parseStrictPositiveNum(pVal.timeout_seconds, { min: 0.001, max: 86400 });
        agentOut.timeout_seconds = pTo !== null && gToCap > 0 ? Math.min(gToCap, pTo) : gToCap;
      }
      if (Object.prototype.hasOwnProperty.call(pVal, "cooldown_seconds")) {
        const gCd = gVal && parseStrictPositiveNum(gVal.cooldown_seconds, { min: 1, max: MAX_COOLDOWN_MS / 1000 }) !== null ? gVal.cooldown_seconds : 1;
        const pCd = parseStrictPositiveNum(pVal.cooldown_seconds, { min: 1, max: MAX_COOLDOWN_MS / 1000 });
        agentOut.cooldown_seconds = pCd !== null ? Math.max(gCd, pCd) : gCd;
      }
      const gRecRaw = gVal && Object.prototype.hasOwnProperty.call(gVal, "max_recovery_dispatches_per_session") ? gVal.max_recovery_dispatches_per_session : null;
      const gRecCap = gRecRaw !== null
        ? (gRecRaw === 0 ? 0 : maxRecoveryCeiling !== null ? Math.min(maxRecoveryCeiling, gRecRaw) : gRecRaw)
        : (maxRecoveryCeiling !== null ? maxRecoveryCeiling : 1000);
      if (Object.prototype.hasOwnProperty.call(pVal, "max_recovery_dispatches_per_session")) {
        const pRec = parseStrictIntCeiling(pVal.max_recovery_dispatches_per_session, { min: 1, max: 1000 });
        agentOut.max_recovery_dispatches_per_session = gRecCap === 0 ? 0 : pRec !== null && gRecCap > 0 ? Math.min(gRecCap, pRec) : gRecCap;
      } else if (gVal && gRecRaw !== null) {
        agentOut.max_recovery_dispatches_per_session = gRecCap;
      }
      out[canonicalKey] = agentOut;
    }
    return out;
  };

  let globalCfg = null;
  if (configRoot) {
    for (const name of ["opencode-fallback.jsonc", "opencode-fallback.json"]) {
      const filePath = path.join(configRoot, name);
      if (!fs.existsSync(filePath)) continue;
      let parsed;
      try {
        const raw = fs.readFileSync(filePath, "utf8");
        parsed = JSON.parse(stripJsoncComments(raw));
      } catch (err) {
        return failClosedGlobal(`Malformed global fallback config '${name}': ${err && err.message ? err.message : String(err)}`);
      }
      if (!isPlainObject(parsed)) {
        return failClosedGlobal(`Global fallback config '${name}' must be a JSON object`);
      }
      const enabled = Object.prototype.hasOwnProperty.call(parsed, "enabled")
        ? parsed.enabled === true
        : defaults.enabled;
      if (!Object.prototype.hasOwnProperty.call(parsed, "active_preset") || typeof parsed.active_preset !== "string" || !parsed.active_preset.trim()) {
        return failClosedGlobal(`Global fallback config '${name}' missing or invalid active_preset`);
      }
      const activePreset = parsed.active_preset.trim();
      const maxAttempts = Object.prototype.hasOwnProperty.call(parsed, "max_fallback_attempts")
        ? parseStrictIntCeiling(parsed.max_fallback_attempts, { min: 1, max: 1000 }) ?? 0
        : defaults.max_fallback_attempts;
      const maxBudgetSec = Object.prototype.hasOwnProperty.call(parsed, "max_total_fallback_seconds")
        ? parseStrictPositiveNum(parsed.max_total_fallback_seconds, { min: 0.001, max: 86400 }) ?? 0
        : defaults.max_total_fallback_seconds;
      const cooldownSec = Object.prototype.hasOwnProperty.call(parsed, "cooldown_seconds")
        ? parseStrictPositiveNum(parsed.cooldown_seconds, { min: 1, max: MAX_COOLDOWN_MS / 1000 }) ?? defaults.cooldown_seconds
        : defaults.cooldown_seconds;
      const timeoutSec = Object.prototype.hasOwnProperty.call(parsed, "timeout_seconds")
        ? parseStrictPositiveNum(parsed.timeout_seconds, { min: 0, max: 86400 }) ?? defaults.timeout_seconds
        : defaults.timeout_seconds;
      const retryOnErrors = Array.isArray(parsed.retry_on_errors)
        ? parsed.retry_on_errors.filter((n) => parseStrictIntCeiling(n, { min: 100, max: 599 }) !== null)
        : [...defaults.retry_on_errors];
      const retryablePatterns = Array.isArray(parsed.retryable_error_patterns)
        ? parsed.retryable_error_patterns.filter((s) => typeof s === "string" && s.trim())
        : [];
      const fallbackModels = Array.isArray(parsed.fallback_models)
        ? parsed.fallback_models.filter((s) => typeof s === "string" && s.trim())
        : [];
      const hasGlobalRecCap = Object.prototype.hasOwnProperty.call(parsed, "max_recovery_dispatches_per_session");
      const globalRecCap = hasGlobalRecCap
        ? parseStrictIntCeiling(parsed.max_recovery_dispatches_per_session, { min: 1, max: 1000 }) ?? 0
        : null;
      globalCfg = {
        enabled,
        active_preset: activePreset,
        cooldown_seconds: cooldownSec,
        timeout_seconds: timeoutSec,
        max_total_fallback_seconds: maxBudgetSec,
        max_fallback_attempts: maxAttempts,
        ...(globalRecCap !== null ? { max_recovery_dispatches_per_session: globalRecCap } : {}),
        notify_on_fallback: typeof parsed.notify_on_fallback === "boolean" ? parsed.notify_on_fallback : defaults.notify_on_fallback,
        retry_on_errors: retryOnErrors,
        retryable_error_patterns: retryablePatterns,
        fallback_models: fallbackModels,
        agents: clampAgentMap(parsed.agents, null, maxAttempts, maxBudgetSec, timeoutSec, globalRecCap, false),
      };
      break;
    }
  }
  const baseCfg = globalCfg || { ...defaults, _globalConfigMissing: true };

  if (projectDir) {
    for (const name of ["opencode-fallback.jsonc", "opencode-fallback.json"]) {
      const filePath = path.join(projectDir, ".opencode", name);
      if (!fs.existsSync(filePath)) continue;
      let parsed;
      try {
        const raw = fs.readFileSync(filePath, "utf8");
        parsed = JSON.parse(stripJsoncComments(raw));
      } catch {
        // Ignore malformed project candidate and keep strict global config
        continue;
      }
      if (!isPlainObject(parsed)) continue;

      // Explicit constrained merge: project config may ONLY tighten global safety ceilings, never loosen them.
      const effEnabled = baseCfg.enabled === false ? false : parsed.enabled === false ? false : true;
      const effAttempts = Object.prototype.hasOwnProperty.call(parsed, "max_fallback_attempts")
        ? (() => {
            const pAtt = parseStrictIntCeiling(parsed.max_fallback_attempts, { min: 1, max: 1000 });
            return pAtt !== null && baseCfg.max_fallback_attempts > 0
              ? Math.min(baseCfg.max_fallback_attempts, pAtt)
              : baseCfg.max_fallback_attempts;
          })()
        : baseCfg.max_fallback_attempts;
      const effBudgetSec = Object.prototype.hasOwnProperty.call(parsed, "max_total_fallback_seconds")
        ? (() => {
            const pBud = parseStrictPositiveNum(parsed.max_total_fallback_seconds, { min: 0.001, max: 86400 });
            return pBud !== null && baseCfg.max_total_fallback_seconds > 0
              ? Math.min(baseCfg.max_total_fallback_seconds, pBud)
              : baseCfg.max_total_fallback_seconds;
          })()
        : baseCfg.max_total_fallback_seconds;
      const effTimeoutSec = Object.prototype.hasOwnProperty.call(parsed, "timeout_seconds")
        ? (() => {
            const pTo = parseStrictPositiveNum(parsed.timeout_seconds, { min: 0.001, max: 86400 });
            return pTo !== null && baseCfg.timeout_seconds > 0
              ? Math.min(baseCfg.timeout_seconds, pTo)
              : baseCfg.timeout_seconds;
          })()
        : baseCfg.timeout_seconds;
      const effCooldownSec = Object.prototype.hasOwnProperty.call(parsed, "cooldown_seconds")
        ? (() => {
            const pCd = parseStrictPositiveNum(parsed.cooldown_seconds, { min: 1, max: MAX_COOLDOWN_MS / 1000 });
            return pCd !== null ? Math.max(baseCfg.cooldown_seconds, pCd) : baseCfg.cooldown_seconds;
          })()
        : baseCfg.cooldown_seconds;

      const baseRecCap = Object.prototype.hasOwnProperty.call(baseCfg, "max_recovery_dispatches_per_session")
        ? baseCfg.max_recovery_dispatches_per_session
        : null;
      const effRecCap = Object.prototype.hasOwnProperty.call(parsed, "max_recovery_dispatches_per_session")
        ? (() => {
            const pRec = parseStrictIntCeiling(parsed.max_recovery_dispatches_per_session, { min: 1, max: 1000 });
            if (baseRecCap === 0) return 0;
            if (baseRecCap !== null) return pRec !== null ? Math.min(baseRecCap, pRec) : baseRecCap;
            return pRec !== null ? pRec : null;
          })()
        : baseRecCap;

      // Separate inherited safety limits from replacement model chains: NEVER wipe inherited per-agent caps.
      const stripInheritedChains = Array.isArray(parsed.fallback_models);
      const effAgents = clampAgentMap(baseCfg.agents, parsed.agents, effAttempts, effBudgetSec, effTimeoutSec, effRecCap, stripInheritedChains);

      return {
        enabled: effEnabled,
        active_preset: baseCfg.active_preset,
        cooldown_seconds: effCooldownSec,
        timeout_seconds: effTimeoutSec,
        max_total_fallback_seconds: effBudgetSec,
        max_fallback_attempts: effAttempts,
        ...(effRecCap !== null ? { max_recovery_dispatches_per_session: effRecCap } : {}),
        notify_on_fallback: typeof parsed.notify_on_fallback === "boolean" ? parsed.notify_on_fallback : baseCfg.notify_on_fallback,
        retry_on_errors: Array.isArray(parsed.retry_on_errors)
          ? parsed.retry_on_errors.filter((n) => parseStrictIntCeiling(n, { min: 100, max: 599 }) !== null)
          : [...baseCfg.retry_on_errors],
        retryable_error_patterns: Array.isArray(parsed.retryable_error_patterns)
          ? parsed.retryable_error_patterns.filter((s) => typeof s === "string" && s.trim())
          : [...baseCfg.retryable_error_patterns],
        fallback_models: Array.isArray(parsed.fallback_models)
          ? parsed.fallback_models.filter((s) => typeof s === "string" && s.trim())
          : [...baseCfg.fallback_models],
        agents: effAgents,
        ...(baseCfg._globalConfigMissing ? { _globalConfigMissing: true } : {}),
      };
    }
  }

  return baseCfg;
}

function isModelAvailableInMap(parsedRef, availableModels) {
  if (!availableModels || availableModels.size === 0) return true;
  const provLow = parsedRef.providerID.toLowerCase();
  const canonBase = canonicalizeModelAlias(parsedRef.baseId);
  const matches = [];
  for (const [k, v] of availableModels.entries()) {
    const slashIdx = k.indexOf("/");
    if (slashIdx < 1) continue;
    if (k.slice(0, slashIdx).toLowerCase() === provLow && canonicalizeModelAlias(k) === canonBase) {
      matches.push(v);
    }
  }
  if (matches.length !== 1) return false;
  const variants = matches[0];
  if (!parsedRef.variant || parsedRef.variant === "default") return true;
  if (variants instanceof Set && variants.size > 0) {
    return variants.has(parsedRef.variant);
  }
  return true;
}

function normalizeExcludedFamilies(excludeFamilies, excludeFamily) {
  const out = [];
  if (Array.isArray(excludeFamilies)) {
    for (const raw of excludeFamilies) {
      const f = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (f && !out.includes(f)) out.push(f);
    }
  }
  if (typeof excludeFamily === "string") {
    const f = excludeFamily.trim().toLowerCase();
    if (f && !out.includes(f)) out.push(f);
  }
  return out;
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
  keyCursorByProvider = null,
  allowlist = undefined,
  activePreset = null,
  env = process.env,
  excludeFamilies = [],
  excludeFamily = "",
}) {
  if (!fallbackConfig || fallbackConfig.enabled === false) {
    return { success: false, reason: "disabled", error: "Fallback is disabled" };
  }

  if (fallbackConfig._globalConfigCorrupt) {
    return {
      success: false,
      reason: "invalid_safety_config",
      error: fallbackConfig._globalConfigError || "Fail-closed: global fallback config is corrupt",
    };
  }
  if (fallbackConfig._globalConfigMissing) {
    return {
      success: false,
      reason: "admission_policy_missing",
      error: "Fail-closed: global fallback config is missing",
    };
  }

  const effectiveAllowlist = allowlist === undefined ? loadDefaultAllowlist() : allowlist;
  if (
    !isPlainObject(effectiveAllowlist) ||
    !isPlainObject(effectiveAllowlist.models) ||
    !isPlainObject(effectiveAllowlist.presets) ||
    !isPlainObject(effectiveAllowlist.provider_policies)
  ) {
    return {
      success: false,
      reason: "admission_policy_missing",
      error: "Fail-closed: valid allowlist with provider_policies is required for fallback planning",
    };
  }
  let effectivePreset = "strict-free-no-copilot";
  if (activePreset !== null && activePreset !== undefined) {
    if (typeof activePreset !== "string" || !activePreset.trim()) {
      return { success: false, reason: "preset_invalid", error: "Fail-closed: invalid activePreset" };
    }
    effectivePreset = activePreset.trim();
  } else if (Object.prototype.hasOwnProperty.call(fallbackConfig, "active_preset")) {
    if (typeof fallbackConfig.active_preset !== "string" || !fallbackConfig.active_preset.trim()) {
      return { success: false, reason: "preset_invalid", error: "Fail-closed: missing or invalid active_preset" };
    }
    effectivePreset = fallbackConfig.active_preset.trim();
  }

  let currentParsed = null;
  try {
    currentParsed = parseModelRef(currentModel);
  } catch {}

  const normAgent = String(agent || "build").trim().toLowerCase();
  const agentEntry = getNormalizedAgentConfig(fallbackConfig, normAgent);

  const hasGlobalBudget = Object.prototype.hasOwnProperty.call(fallbackConfig, "max_total_fallback_seconds");
  const globalBudgetSec = hasGlobalBudget
    ? parseStrictPositiveNum(fallbackConfig.max_total_fallback_seconds, { min: 0.001, max: 86400 })
    : DEFAULT_MAX_TOTAL_FALLBACK_SECONDS;
  if (globalBudgetSec === null) {
    return {
      success: false,
      reason: "invalid_safety_config",
      error: "Fail-closed: max_total_fallback_seconds must be a strict positive finite number",
    };
  }
  const hasAgentBudget = agentEntry && Object.prototype.hasOwnProperty.call(agentEntry, "max_total_fallback_seconds");
  const agentBudgetSec = hasAgentBudget
    ? parseStrictPositiveNum(agentEntry.max_total_fallback_seconds, { min: 0.001, max: 86400 })
    : null;
  if (hasAgentBudget && agentBudgetSec === null) {
    return {
      success: false,
      reason: "invalid_safety_config",
      error: "Fail-closed: agent max_total_fallback_seconds must be a strict positive finite number",
    };
  }
  const callerBudgetMs =
    maxTotalFallbackMs !== null && maxTotalFallbackMs !== undefined
      ? parseStrictPositiveNum(maxTotalFallbackMs, { min: 1, max: 86400 * 1000 })
      : null;
  const effSecBudget = agentBudgetSec !== null ? Math.min(globalBudgetSec, agentBudgetSec) : globalBudgetSec;
  const resolvedBudgetMs =
    callerBudgetMs !== null ? Math.min(effSecBudget * 1000, callerBudgetMs) : effSecBudget * 1000;
  if (Number(elapsedFallbackMs) >= resolvedBudgetMs) {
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

  const hasGlobalAttempts = Object.prototype.hasOwnProperty.call(fallbackConfig, "max_fallback_attempts");
  const globalAttempts = hasGlobalAttempts
    ? parseStrictIntCeiling(fallbackConfig.max_fallback_attempts, { min: 1, max: 1000 })
    : 19;
  if (globalAttempts === null) {
    return {
      success: false,
      reason: "invalid_safety_config",
      error: "Fail-closed: max_fallback_attempts must be a strict positive integer",
    };
  }
  const hasAgentAttempts = agentEntry && Object.prototype.hasOwnProperty.call(agentEntry, "max_fallback_attempts");
  const agentAttempts = hasAgentAttempts
    ? parseStrictIntCeiling(agentEntry.max_fallback_attempts, { min: 1, max: 1000 })
    : null;
  if (hasAgentAttempts && agentAttempts === null) {
    return {
      success: false,
      reason: "invalid_safety_config",
      error: "Fail-closed: agent max_fallback_attempts must be a strict positive integer",
    };
  }
  const maxAttempts = agentAttempts !== null ? Math.min(globalAttempts, agentAttempts) : globalAttempts;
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
  // Reach a different provider before cycling through aliases on a failing gateway.
  const triedProviders = new Set();
  if (currentParsed) triedProviders.add(currentParsed.providerID);
  for (const base of triedBaseIds || []) triedProviders.add(String(base).split("/")[0]);
  let sameProviderBackup = null;
  const cooledEligible = [];
  const rejectedReasons = [];
  const avoidList = normalizeExcludedFamilies(excludeFamilies, excludeFamily);
  let bestDeferred = null;
  let rejectedCount = 0;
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

    // Fail-closed runtime billing & provider admission check BEFORE catalog or cooldowns
    const adm = validateRuntimeModelAdmission(raw, {
      allowlist: effectiveAllowlist,
      activePreset: effectivePreset,
      env,
      isPrimary: false,
      availableModels,
    });
    if (!adm.valid) {
      rejectedCount++;
      if (rejectedReasons.length < 10) {
        rejectedReasons.push({ baseId: parsed.baseId, code: adm.code, reason: adm.reason });
      }
      continue;
    }

    eligibleCount++;
    let selectedKeyMeta = null;
    const provPool =
      keyPoolByProvider instanceof Map
        ? keyPoolByProvider.get(parsed.providerID)
        : keyPoolByProvider && typeof keyPoolByProvider === "object"
          ? keyPoolByProvider[parsed.providerID]
          : null;
    if (Array.isArray(provPool) && provPool.length > 0) {
      const startIndex =
        keyCursorByProvider instanceof Map
          ? Number(keyCursorByProvider.get(parsed.providerID) || 0)
          : keyCursorByProvider && typeof keyCursorByProvider === "object"
            ? Number(keyCursorByProvider[parsed.providerID] || 0)
            : 0;
      const keyPick = selectHealthyKeyForProvider({
        providerID: parsed.providerID,
        baseId: parsed.baseId,
        keyPool: provPool,
        cooldownMap,
        nowMs,
        startIndex,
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
      selectedKeyMeta = {
        selectedKeyId: keyPick.keyId,
        selectedKeyIndex: keyPick.index,
      };
    } else {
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
    }

    const candResult = {
      success: true,
      newModel: parsed.modelName,
      baseId: parsed.baseId,
      providerID: parsed.providerID,
      id: parsed.id,
      variant: parsed.variant,
      ...(selectedKeyMeta || {}),
      rejectedCount,
      failedModel: currentParsed ? currentParsed.modelName : String(currentModel || ""),
    };

    if (avoidList.length === 0) {
      if (!triedProviders.has(parsed.providerID)) return candResult;
      if (!sameProviderBackup) sameProviderBackup = candResult;
      continue;
    }

    const metaRes = resolveCanonicalAllowlistModel(effectiveAllowlist, parsed);
    const candFamily =
      metaRes && metaRes.meta && metaRes.meta.family
        ? String(metaRes.meta.family).trim().toLowerCase()
        : "";
    const avoidIdx = candFamily ? avoidList.indexOf(candFamily) : -1;
    if (avoidIdx === -1) {
      if (!triedProviders.has(parsed.providerID)) return candResult;
      if (!sameProviderBackup) sameProviderBackup = candResult;
      continue;
    }
    if (!bestDeferred || avoidIdx > bestDeferred.avoidIdx) {
      bestDeferred = { avoidIdx, result: candResult };
    }
  }

  if (sameProviderBackup) return sameProviderBackup;
  if (bestDeferred) {
    return bestDeferred.result;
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
      rejectedCount,
      rejectedReasons,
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
    reason: eligibleCount === 0 && triedBaseIds && triedBaseIds.size > 0 ? "exhausted" : rejectedCount > 0 && eligibleCount === 0 ? "all_candidates_rejected" : "no_candidates",
    rejectedCount,
    rejectedReasons,
    error: rejectedCount > 0 && eligibleCount === 0 ? "All fallback candidates failed runtime billing/admission policy" : "No available fallback candidates",
  };
}

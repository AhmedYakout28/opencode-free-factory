import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const DEFAULT_COOLDOWN_MS = 180 * 1000;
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

function syncSleepMs(ms) {
  const dur = Math.max(1, Number(ms) || 1);
  try {
    const sab = new SharedArrayBuffer(4);
    const view = new Int32Array(sab);
    Atomics.wait(view, 0, 0, dur);
  } catch {
    const until = Date.now() + dur;
    while (Date.now() < until) {
      // Fallback yield loop only if Atomics.wait is restricted
    }
  }
}

function isPidAliveCheck(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === "EPERM");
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

export function parseCooldownFromError(errorObj, defaultCooldownMs = DEFAULT_COOLDOWN_MS) {
  let errStr = "";
  try {
    errStr = typeof errorObj === "string" ? errorObj : JSON.stringify(errorObj || "");
  } catch {
    errStr = String(errorObj || "");
  }
  const retryableRe =
    /(?:429|503|529|provider\.free-limit|FreeUsageLimitError|rate[_ ]limit|free usage limit|free-models-per-day|quota|tenant.*quota|unavailable|overloaded|timed? out|provider\.transport|model.?not.?found|missing.?api.?key)/i;
  if (!retryableRe.test(errStr)) {
    return null;
  }

  let parsedRetryMs = Number(
    errorObj && typeof errorObj === "object"
      ? errorObj.retryAfterMs ?? errorObj.retry_after_ms ?? (errorObj.data && errorObj.data.retryAfterMs)
      : NaN
  );
  if (!Number.isFinite(parsedRetryMs) || parsedRetryMs <= 0) {
    const m = errStr.match(/"retryAfterMs"\s*:\s*(\d+)/);
    if (m) parsedRetryMs = Number(m[1]);
  }

  const floorMs =
    Number.isFinite(Number(defaultCooldownMs)) && Number(defaultCooldownMs) > 0
      ? Number(defaultCooldownMs)
      : DEFAULT_COOLDOWN_MS;
  const rawDuration = Number.isFinite(parsedRetryMs) && parsedRetryMs > 0 ? parsedRetryMs : floorMs;
  const durationMs = Math.min(MAX_COOLDOWN_MS, Math.max(floorMs, rawDuration));

  const providerWide =
    /(?:provider\.free-limit|FreeUsageLimitError|free usage limit reached|free-models-per-day|tenant\s+\S+\s+quota\s+exceeded|workspace\s+input\s+tokens?\s+per\s+minute|missing.?api.?key|invalid.?api.?key)/i.test(
      errStr
    );
  return { durationMs, providerWide };
}

export function isRetryableFallbackError(
  errorObj,
  retryOnErrors = DEFAULT_RETRY_ON_ERRORS,
  retryablePatterns = []
) {
  if (!errorObj) return false;
  const codes = Array.isArray(retryOnErrors) && retryOnErrors.length > 0 ? retryOnErrors : DEFAULT_RETRY_ON_ERRORS;

  if (typeof errorObj === "object") {
    const sc = Number(errorObj.statusCode ?? errorObj.status ?? errorObj.data?.statusCode);
    if (Number.isFinite(sc) && codes.includes(sc)) return true;
  }

  let errStr = "";
  try {
    errStr = typeof errorObj === "string" ? errorObj : JSON.stringify(errorObj || "");
  } catch {
    errStr = String(errorObj || "");
  }

  if (
    /(?:401|402|408|429|500|502|503|504|529|provider\.free-limit|provider\.quota|provider\.rate-limit|provider\.transport|FreeUsageLimitError|rate[_ -]?limit|too many requests|quota|free-models-per-day|free usage limit|unavailable|overloaded|capacity|timed? out|connection|model\s+not\s+found|missing.?api.?key)/i.test(
      errStr
    )
  ) {
    return true;
  }

  const codeMatch = errStr.match(/\b(\d{3})\b/g);
  if (codeMatch && codeMatch.some((c) => codes.includes(Number(c)))) {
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

function acquireSidecarLock(statePath, { fsOps = fs, lockTimeoutMs = 2000, staleLockMs = 10000 } = {}) {
  const lockPath = `${statePath}.lock`;
  const ownerNonce = `${process.pid}-${crypto.randomUUID()}`;
  const deadline = Date.now() + lockTimeoutMs;

  while (true) {
    let fd = null;
    try {
      fd = fsOps.openSync(lockPath, "wx");
      try {
        fsOps.writeSync(
          fd,
          JSON.stringify({ pid: process.pid, nonce: ownerNonce, createdAt: Date.now() }) + "\n",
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

      // Check whether existing sidecar lock is stale from a dead process
      try {
        const st = fsOps.statSync ? fsOps.statSync(lockPath) : null;
        let holder = null;
        try {
          holder = JSON.parse(fsOps.readFileSync(lockPath, "utf8"));
        } catch {}

        const deadPid = holder && holder.pid && !isPidAliveCheck(holder.pid);
        const agedEnough = st && Date.now() - st.mtimeMs > staleLockMs;
        if (deadPid || agedEnough) {
          const staleClaim = `${lockPath}.stale.${process.pid}.${crypto.randomUUID()}`;
          try {
            fsOps.renameSync(lockPath, staleClaim);
            try {
              fsOps.unlinkSync(staleClaim);
            } catch {}
            continue;
          } catch {
            // Another contender claimed or released it first
          }
        }
      } catch {
        // Lock disappeared between EEXIST and stat -> retry immediately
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
  try {
    if (!fsOps.existsSync(lockInfo.lockPath)) return;
    const raw = fsOps.readFileSync(lockInfo.lockPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && parsed.nonce === lockInfo.ownerNonce && parsed.pid === process.pid) {
      fsOps.unlinkSync(lockInfo.lockPath);
    }
  } catch {
    // Do not unlink lock owned by another process
  }
}

export function saveCooldownState(
  statePath,
  cooldownMap,
  nowMs = Date.now(),
  { fsOps = fs, lockTimeoutMs = 2000 } = {}
) {
  if (!statePath || !(cooldownMap instanceof Map)) return;
  const dir = path.dirname(statePath);
  if (dir && !fsOps.existsSync(dir)) {
    fsOps.mkdirSync(dir, { recursive: true });
  }

  const lockInfo = acquireSidecarLock(statePath, { fsOps, lockTimeoutMs });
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

export function getEffectiveCooldownExpiry(modelRef, cooldownMap, nowMs = Date.now()) {
  if (!modelRef || !(cooldownMap instanceof Map) || cooldownMap.size === 0) return 0;
  try {
    const parts = parseModelRef(modelRef);
    const mExp = Number(cooldownMap.get(parts.baseId) || 0);
    const pExp = Number(cooldownMap.get(`provider:${parts.providerID}`) || 0);
    const maxExp = Math.max(mExp > nowMs ? mExp : 0, pExp > nowMs ? pExp : 0);
    return maxExp > nowMs ? maxExp : 0;
  } catch {
    return 0;
  }
}

export function isModelInActiveCooldown(baseId, cooldownMap, nowMs = Date.now()) {
  return getEffectiveCooldownExpiry(baseId, cooldownMap, nowMs) > nowMs;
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
  cooldownMap.set(parts.baseId, Math.max(cooldownMap.get(parts.baseId) || 0, exp));
  if (providerWide) {
    const pKey = `provider:${parts.providerID}`;
    cooldownMap.set(pKey, Math.max(cooldownMap.get(pKey) || 0, exp));
  }
  if (statePath) {
    saveCooldownState(statePath, cooldownMap, nowMs, { fsOps });
  }
  return {
    recorded: true,
    target: parts.baseId,
    providerKey: providerWide ? `provider:${parts.providerID}` : null,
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
    timeout_seconds: 45,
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
}) {
  if (!fallbackConfig || fallbackConfig.enabled === false) {
    return { success: false, reason: "disabled", error: "Fallback is disabled" };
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

  let currentParsed = null;
  try {
    currentParsed = parseModelRef(currentModel);
  } catch {}

  const normAgent = String(agent || "build").trim().toLowerCase();
  const agentsMap = fallbackConfig.agents && typeof fallbackConfig.agents === "object" ? fallbackConfig.agents : {};
  const agentEntry = agentsMap[normAgent] || agentsMap[String(agent || "").trim()];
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

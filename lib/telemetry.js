import fs from "node:fs";
import path from "node:path";

export const TELEMETRY_SCHEMA_VERSION = 1;
export const DEFAULT_TELEMETRY_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_TELEMETRY_MAX_FILES = 5;

const MAX_STRING_LENGTH = 1000;
const TRUNCATION_SUFFIX = "...[truncated]";
const MAX_REDACT_DEPTH = 8;
const ROTATE_LOCK_STALE_MS = 5000;
const ensuredTelemetryDirs = new Set();

const SENSITIVE_KEY_RE =
  /(?:api[_-]?key|token|secret|password|passwd|authorization|cookie|credential|private[_-]?key|x-goog-api-key|bearer)/i;

// Numeric usage counters (never secrets) that merely contain the word "token".
const SAFE_NUMERIC_METRIC_KEY_RE =
  /^(?:tokens_(?:saved|today|used|estimate)[a-z_]*|(?:input|output|total|reasoning|cacheRead|cacheWrite|cachedInput)Tokens)$/i;

function isSensitiveKey(key) {
  if (!key) return false;
  return (
    SENSITIVE_KEY_RE.test(key) ||
    /(?:^|[_-])auth(?:$|[_-])/i.test(key) ||
    /^auth[A-Z]/.test(key) ||
    /[a-z]Auth(?:$|[A-Z_0-9-])/.test(key)
  );
}

const TOKEN_PATTERNS = [
  /(\bAuthorization\s*:\s*Bearer\s+)[^\s"',;]+/gi,
  /(\bBearer\s+)[A-Za-z0-9._\-]{12,}/gi,
  /(\bx-goog-api-key\s*[:=]\s*)[^\s"',;]+/gi,
  /(\b(?:api[_-]?key|access[_-]?token|secret)\s*[:=]\s*["']?)[^\s"',;]+/gi,
  new RegExp(`\\b${"AI"}za[0-9A-Za-z\\-_]{20,}`, "g"),
  new RegExp(`\\b${"sk"}-or-v1-[0-9A-Za-z\\-_]{16,}`, "g"),
  new RegExp(`\\b${"sk"}-[0-9A-Za-z\\-_]{20,}`, "g"),
  new RegExp(`\\b${"github"}_pat_[0-9A-Za-z_]{16,}`, "g"),
  new RegExp(`\\b${"gh"}[pousr]_[0-9A-Za-z]{16,}`, "g"),
  new RegExp(`\\b${"gsk"}_[0-9A-Za-z]{16,}`, "g"),
  new RegExp(`\\b${"nv"}api-[0-9A-Za-z\\-_]{16,}`, "g"),
  new RegExp(`\\b${"tl"}-[0-9A-Za-z\\-_]{16,}`, "g"),
  new RegExp(`\\b${"ifu"}_[0-9A-Za-z\\-_]{16,}`, "g"),
  new RegExp(`\\b${"pdr"}_[0-9A-Za-z\\-_]{16,}`, "g"),
];

/** Return the primary JSONL telemetry path under configRoot. */
export function getTelemetryPath(configRoot) {
  return path.join(configRoot, "telemetry", "events.jsonl");
}

/** Redact credential patterns and truncate oversized text in telemetry strings. */
export function redactTelemetryString(str) {
  if (typeof str !== "string") return "";
  let out = str;
  for (let i = 0; i < TOKEN_PATTERNS.length; i++) {
    const re = TOKEN_PATTERNS[i];
    out = out.replace(re, (match, prefix) => (prefix ? `${prefix}[REDACTED]` : "[REDACTED]"));
  }
  if (out.length > MAX_STRING_LENGTH) {
    const keepLen = Math.max(0, MAX_STRING_LENGTH - TRUNCATION_SUFFIX.length);
    out = `${out.slice(0, keepLen)}${TRUNCATION_SUFFIX}`;
  }
  return out;
}

/** Recursively redact sensitive keys and token-like values safely with cycle/depth guards. */
export function redactTelemetryValue(val, depth = 0, seen = new WeakSet()) {
  if (val === null || val === undefined) return val;
  if (typeof val === "string") return redactTelemetryString(val);
  if (typeof val === "number" || typeof val === "boolean") return val;
  if (typeof val !== "object") return String(val);

  if (seen.has(val) || depth >= MAX_REDACT_DEPTH) {
    return "[TruncatedObject]";
  }
  seen.add(val);
  try {
    if (val instanceof Error) {
      return {
        name: val.name || "Error",
        message: redactTelemetryString(val.message || ""),
        code: val.code ? String(val.code) : undefined,
      };
    }

    if (Array.isArray(val)) {
      return val.map((item) => redactTelemetryValue(item, depth + 1, seen));
    }

    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (isSensitiveKey(k)) {
        if (typeof v === "number" && Number.isFinite(v) && SAFE_NUMERIC_METRIC_KEY_RE.test(k)) {
          out[k] = v;
          continue;
        }
        out[k] = v === undefined || v === null || v === "" ? v : "[REDACTED]";
        continue;
      }
      out[k] = redactTelemetryValue(v, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(val);
  }
}

/** Map an event name and payload into a normalized telemetry category and severity level. */
export function classifyTelemetryEvent(eventName, payload = {}) {
  const name = String(eventName || "").toLowerCase();
  const explicitLevel = typeof payload.level === "string" ? payload.level.toLowerCase() : "";

  let category = "system";
  if (name.startsWith("cooldown")) category = "cooldown";
  else if (name.startsWith("fallback") || name.startsWith("subagent_fallback")) category = "fallback";
  else if (name.startsWith("checkpoint")) category = "checkpoint";
  else if (name.startsWith("workspace_containment") || name.startsWith("executor")) category = "guard";
  else if (name.includes("route") || name.includes("model")) category = "routing";
  else if (name.startsWith("session_step") || name.startsWith("phase_")) category = "progress";
  else if (name.includes("watchdog")) category = "watchdog";
  else if (name.includes("skill")) category = "skills";
  else if (name.includes("compress")) category = "compression";
  else if (name.includes("browser_qa")) category = "verification";

  let level = explicitLevel;
  if (!level) {
    if (name.endsWith("_error") || name.endsWith("_failed") || name.includes("cap_exceeded") || name.includes("budget_exceeded")) {
      level = "error";
    } else if (name.includes("blocked") || name.includes("cooldown_recorded") || name.includes("stall") || name.includes("warn")) {
      level = "warn";
    } else {
      level = "info";
    }
  }
  return { category, level };
}

function tryAcquireRotateLock(lockPath) {
  const now = Date.now();
  try {
    const fd = fs.openSync(lockPath, "wx");
    try {
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: now }), "utf8");
    } finally {
      fs.closeSync(fd);
    }
    return true;
  } catch (err) {
    if (err && err.code === "EEXIST") {
      try {
        const st = fs.statSync(lockPath);
        if (now - st.mtimeMs > ROTATE_LOCK_STALE_MS) {
          fs.unlinkSync(lockPath);
          const fd = fs.openSync(lockPath, "wx");
          try {
            fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: now }), "utf8");
          } finally {
            fs.closeSync(fd);
          }
          return true;
        }
      } catch {}
    }
    return false;
  }
}

/** Rotate events.jsonl -> events.1.jsonl .. events.<maxFiles>.jsonl when maxBytes is reached. */
export function rotateTelemetryIfNeeded(
  telemetryPath,
  { maxBytes = DEFAULT_TELEMETRY_MAX_BYTES, maxFiles = DEFAULT_TELEMETRY_MAX_FILES } = {}
) {
  try {
    if (!fs.existsSync(telemetryPath)) return false;
    const stat = fs.statSync(telemetryPath);
    if (!stat || stat.size < maxBytes) return false;

    const lockPath = `${telemetryPath}.rotate.lock`;
    if (!tryAcquireRotateLock(lockPath)) return false;

    try {
      const recheck = fs.existsSync(telemetryPath) ? fs.statSync(telemetryPath) : null;
      if (!recheck || recheck.size < maxBytes) return false;

      const dir = path.dirname(telemetryPath);
      const ext = path.extname(telemetryPath) || ".jsonl";
      const stem = path.basename(telemetryPath, ext);
      const keep = Math.max(1, Number(maxFiles) || DEFAULT_TELEMETRY_MAX_FILES);

      const oldest = path.join(dir, `${stem}.${keep}${ext}`);
      if (fs.existsSync(oldest)) {
        fs.unlinkSync(oldest);
      }
      for (let i = keep - 1; i >= 1; i--) {
        const src = path.join(dir, `${stem}.${i}${ext}`);
        const dst = path.join(dir, `${stem}.${i + 1}${ext}`);
        if (fs.existsSync(src)) {
          fs.renameSync(src, dst);
        }
      }
      fs.renameSync(telemetryPath, path.join(dir, `${stem}.1${ext}`));
      return true;
    } finally {
      try {
        fs.unlinkSync(lockPath);
      } catch {}
    }
  } catch {
    return false;
  }
}

function appendJsonLineWithRetry(filePath, line) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.appendFileSync(filePath, line, "utf8");
      return true;
    } catch (err) {
      const code = err && err.code;
      if (code === "ENOENT") {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
      } else if (code !== "EPERM" && code !== "EBUSY") {
        return false;
      }
    }
  }
  return false;
}

/**
 * Emit a schema-versioned, redacted telemetry JSONL record to telemetry/events.jsonl.
 * Never throws so observability overhead cannot break routing execution.
 */
export function emitTelemetryEvent(configRoot, payload = {}, options = {}) {
  try {
    if (!configRoot || typeof configRoot !== "string") return false;
    const telemetryPath = getTelemetryPath(configRoot);
    const telemetryDir = path.dirname(telemetryPath);
    if (!ensuredTelemetryDirs.has(telemetryDir)) {
      fs.mkdirSync(telemetryDir, { recursive: true });
      ensuredTelemetryDirs.add(telemetryDir);
    }

    const eventName = String((payload && payload.event) || "event");
    const { category, level } = classifyTelemetryEvent(eventName, payload);

    const correlationRaw = {
      workflowId: payload.workflowId || (payload.correlation && payload.correlation.workflowId) || null,
      projectSlug: payload.projectSlug || payload.workSlug || (payload.correlation && payload.correlation.projectSlug) || null,
      phase: payload.phase !== undefined ? payload.phase : payload.correlation ? payload.correlation.phase : null,
      sessionID: payload.sessionID || (payload.correlation && payload.correlation.sessionID) || null,
      parentSessionID: payload.parentSessionID || (payload.correlation && payload.correlation.parentSessionID) || null,
    };

    const dataRaw = {};
    for (const [k, v] of Object.entries(payload || {})) {
      if (
        k === "event" ||
        k === "ts" ||
        k === "v" ||
        k === "category" ||
        k === "level" ||
        k === "correlation" ||
        k === "workflowId" ||
        k === "projectSlug" ||
        k === "workSlug" ||
        k === "sessionID" ||
        k === "parentSessionID"
      ) {
        continue;
      }
      dataRaw[k] = v;
    }

    const record = {
      v: TELEMETRY_SCHEMA_VERSION,
      ts: payload.ts || new Date().toISOString(),
      event: redactTelemetryString(eventName),
      category,
      level,
      correlation: redactTelemetryValue(correlationRaw),
      data: redactTelemetryValue(dataRaw),
    };

    rotateTelemetryIfNeeded(telemetryPath, options);
    return appendJsonLineWithRetry(telemetryPath, `${JSON.stringify(record)}\n`);
  } catch {
    return false;
  }
}

function parseJsonLinesSafe(rawText) {
  if (!rawText) return [];
  const items = [];
  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed));
    } catch {
      // Ignore partial or malformed tail line
    }
  }
  return items;
}

/** Read up to `limit` most recent telemetry events (oldest -> newest order). */
export function readRecentTelemetryEvents(configRoot, { limit = 50 } = {}) {
  const maxItems = Math.max(1, Number(limit) || 50);
  const telemetryPath = getTelemetryPath(configRoot);
  const dir = path.dirname(telemetryPath);
  const ext = path.extname(telemetryPath) || ".jsonl";
  const stem = path.basename(telemetryPath, ext);

  const candidates = [telemetryPath, path.join(dir, `${stem}.1${ext}`)];
  let collected = [];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    try {
      const parsed = parseJsonLinesSafe(fs.readFileSync(p, "utf8"));
      collected = p === telemetryPath ? [...collected, ...parsed] : [...parsed, ...collected];
      if (collected.length >= maxItems) break;
    } catch {}
  }
  return collected.slice(-maxItems);
}

/** Normalize ISO strings, Date objects, or epoch ms to UTC YYYY-MM-DD (null on invalid). */
export function toUtcDayString(ts) {
  if (ts === null || ts === undefined || ts === "") return null;
  let d = null;
  if (ts instanceof Date) {
    d = ts;
  } else if (typeof ts === "number" && Number.isFinite(ts)) {
    d = new Date(ts);
  } else if (typeof ts === "string") {
    const trimmed = ts.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    const ms = Date.parse(trimmed);
    if (!Number.isFinite(ms)) return null;
    d = new Date(ms);
  } else {
    return null;
  }
  const time = d.getTime();
  if (!Number.isFinite(time)) return null;
  return d.toISOString().slice(0, 10);
}

function readFiniteNonNegNumber(obj, keys) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const v = obj[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  }
  return null;
}

/**
 * Extract strict finite non-negative numeric token counters from supported OpenCode V2 event shapes.
 * Returns null when the host did not report any numeric token usage (never fabricates usage).
 */
export function extractNormalizedTokenUsage(eventData) {
  if (!eventData || typeof eventData !== "object") return null;
  const containers = [
    eventData,
    eventData.usage,
    eventData.tokens,
    eventData.part && typeof eventData.part === "object" ? eventData.part.tokens : null,
    eventData.message && typeof eventData.message === "object" ? eventData.message.tokens : null,
  ].filter((c) => c && typeof c === "object");

  let inputTokens = null;
  let outputTokens = null;
  let reasoningTokens = null;
  let cacheReadTokens = null;
  let cacheWriteTokens = null;
  let totalTokens = null;

  for (const c of containers) {
    if (inputTokens === null) inputTokens = readFiniteNonNegNumber(c, ["inputTokens", "input", "promptTokens", "prompt_tokens"]);
    if (outputTokens === null) outputTokens = readFiniteNonNegNumber(c, ["outputTokens", "output", "completionTokens", "completion_tokens"]);
    if (reasoningTokens === null) reasoningTokens = readFiniteNonNegNumber(c, ["reasoningTokens", "reasoning"]);
    if (cacheReadTokens === null) {
      cacheReadTokens = readFiniteNonNegNumber(c, ["cacheReadTokens", "cachedInputTokens", "cache_read_input_tokens"]);
      if (cacheReadTokens === null && c.cache && typeof c.cache === "object") {
        cacheReadTokens = readFiniteNonNegNumber(c.cache, ["read"]);
      }
    }
    if (cacheWriteTokens === null) {
      cacheWriteTokens = readFiniteNonNegNumber(c, ["cacheWriteTokens", "cache_creation_input_tokens"]);
      if (cacheWriteTokens === null && c.cache && typeof c.cache === "object") {
        cacheWriteTokens = readFiniteNonNegNumber(c.cache, ["write"]);
      }
    }
    if (totalTokens === null) totalTokens = readFiniteNonNegNumber(c, ["totalTokens", "total", "total_tokens"]);
  }

  const sawAny =
    inputTokens !== null ||
    outputTokens !== null ||
    reasoningTokens !== null ||
    cacheReadTokens !== null ||
    cacheWriteTokens !== null ||
    totalTokens !== null;
  if (!sawAny) return null;

  const out = {};
  if (inputTokens !== null) out.inputTokens = inputTokens;
  if (outputTokens !== null) out.outputTokens = outputTokens;
  if (reasoningTokens !== null) out.reasoningTokens = reasoningTokens;
  if (cacheReadTokens !== null) out.cacheReadTokens = cacheReadTokens;
  if (cacheWriteTokens !== null) out.cacheWriteTokens = cacheWriteTokens;
  if (totalTokens !== null) {
    out.totalTokens = totalTokens;
  } else if (inputTokens !== null || outputTokens !== null || reasoningTokens !== null) {
    out.totalTokens = (inputTokens ?? 0) + (outputTokens ?? 0) + (reasoningTokens ?? 0);
  }
  return out;
}

/** Extract provider ID from real runtime telemetry fields (provider, target, model, newModel). */
export function extractTelemetryProvider(data) {
  if (!data || typeof data !== "object") return null;
  if (typeof data.provider === "string" && data.provider.trim()) {
    return data.provider.trim().toLowerCase();
  }
  for (const field of ["target", "model", "newModel"]) {
    const val = data[field];
    if (typeof val === "string" && val.includes("/")) {
      const prov = val.split("/")[0].trim().toLowerCase();
      if (prov) return prov;
    }
  }
  return null;
}

/**
 * Scan all rotated telemetry JSONL files (oldest -> newest) for one UTC calendar day
 * with bounded per-day filtering (no fixed 5,000-line tail undercounting).
 */
export function readTelemetryEventsForDay(
  configRoot,
  { dayUtc = null, maxFiles = DEFAULT_TELEMETRY_MAX_FILES } = {}
) {
  const targetDay = toUtcDayString(dayUtc) || new Date().toISOString().slice(0, 10);
  const telemetryPath = getTelemetryPath(configRoot);
  const dir = path.dirname(telemetryPath);
  const ext = path.extname(telemetryPath) || ".jsonl";
  const stem = path.basename(telemetryPath, ext);
  const keep = Math.max(1, Number(maxFiles) || DEFAULT_TELEMETRY_MAX_FILES);

  const orderedFiles = [];
  for (let i = keep; i >= 1; i--) {
    const p = path.join(dir, `${stem}.${i}${ext}`);
    if (fs.existsSync(p)) orderedFiles.push({ path: p, isOldestSlot: i === keep });
  }
  if (fs.existsSync(telemetryPath)) orderedFiles.push({ path: telemetryPath, isOldestSlot: false });

  const events = [];
  let coverageComplete = true;
  let malformedLines = 0;
  let validLines = 0;
  let unreadableFiles = 0;

  for (const fileInfo of orderedFiles) {
    let raw = "";
    try {
      raw = fs.readFileSync(fileInfo.path, "utf8");
    } catch {
      unreadableFiles++;
      coverageComplete = false;
      continue;
    }
    let earliestDayInFile = null;
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let ev;
      try {
        ev = JSON.parse(trimmed);
      } catch {
        malformedLines++;
        coverageComplete = false;
        continue;
      }
      if (!ev || typeof ev !== "object") continue;
      const evDay = toUtcDayString(ev.ts);
      if (!evDay) continue;
      validLines++;
      if (earliestDayInFile === null || evDay < earliestDayInFile) {
        earliestDayInFile = evDay;
      }
      if (evDay === targetDay) {
        events.push(ev);
      }
    }
    if (fileInfo.isOldestSlot && earliestDayInFile === targetDay) {
      coverageComplete = false;
    }
  }

  return { dayUtc: targetDay, events, coverageComplete, malformedLines, validLines, unreadableFiles, filesScanned: orderedFiles.length };
}

/**
 * Summarize approximate daily usage (UTC calendar day) per provider against documented limits.
 * Separates routing/dispatch requests from step completions to prevent duplicate counting.
 */
export function summarizeDailyQuotaUsage(
  events = [],
  { dayUtc = null, providerLimits = null, coverageComplete = true } = {}
) {
  const list = Array.isArray(events) ? events : [];
  const targetDay = toUtcDayString(dayUtc) || new Date().toISOString().slice(0, 10);
  const limitsMap = providerLimits && typeof providerLimits === "object" ? providerLimits : {};
  const requestEvents = new Set(["auto_route", "auto_route_inherited", "fallback_dispatched", "cooldown_preempt"]);
  const byProvider = {};
  let totalRequests = 0;
  let totalSteps = 0;
  let totalEstimatedTokens = 0;
  let totalTokensSavedEstimate = 0;

  const ensureProv = (prov) => {
    if (!byProvider[prov]) {
      byProvider[prov] = { requests: 0, steps: 0, estimatedTokens: 0, tokensSavedEstimate: 0 };
    }
    return byProvider[prov];
  };

  for (const ev of list) {
    if (!ev || typeof ev !== "object") continue;
    const evDay = toUtcDayString(ev.ts);
    if (evDay !== targetDay) continue;
    const d = ev.data && typeof ev.data === "object" ? ev.data : {};
    const name = String(ev.event || "");
    const provider = extractTelemetryProvider(d);

    if (name === "tool_output_compressed") {
      const saved = Number(d.tokens_saved_estimate) || 0;
      totalTokensSavedEstimate += saved;
      if (provider) ensureProv(provider).tokensSavedEstimate += saved;
      continue;
    }

    const totalTok = Number(d.totalTokens) || 0;
    const inOutTok = (Number(d.inputTokens) || 0) + (Number(d.outputTokens) || 0);
    const estTok = Number(d.tokens_used_estimate) || 0;
    const tok = totalTok > 0 ? totalTok : inOutTok > 0 ? inOutTok : estTok;
    if (tok > 0) {
      totalEstimatedTokens += tok;
      if (provider) ensureProv(provider).estimatedTokens += tok;
    }

    if (requestEvents.has(name)) {
      totalRequests++;
      if (provider) ensureProv(provider).requests++;
    } else if (name === "session_step_completed") {
      totalSteps++;
      if (provider) ensureProv(provider).steps++;
    }
  }

  for (const [prov, stats] of Object.entries(byProvider)) {
    const lim = limitsMap[prov];
    if (lim && typeof lim === "object") {
      stats.limits = { ...lim };
      if (Number(lim.rpd) > 0) {
        stats.pctOfDailyRequests = Number(((stats.requests / Number(lim.rpd)) * 100).toFixed(1));
      }
      if (Number(lim.tpd) > 0) {
        stats.pctOfDailyTokens = Number(((stats.estimatedTokens / Number(lim.tpd)) * 100).toFixed(1));
      }
    }
  }

  return {
    dayUtc: targetDay,
    approximate: true,
    coverageComplete: coverageComplete !== false,
    disclaimer: "Approximate client-side telemetry estimate; verify authoritative quota on provider consoles.",
    totals: {
      requests: totalRequests,
      steps: totalSteps,
      estimatedTokens: totalEstimatedTokens,
      tokensSavedEstimate: totalTokensSavedEstimate,
    },
    byProvider,
  };
}

/** Produce a compact machine-readable summary from an array of telemetry events. */
export function summarizeTelemetry(events = [], options = {}) {
  const list = Array.isArray(events) ? events : [];
  const byCategory = {};
  const byLevel = {};
  const byEvent = {};
  const recentErrors = [];
  let fallbackCount = 0;
  let cooldownCount = 0;
  let guardBlocks = 0;
  const compression = { events: 0, charsBefore: 0, charsAfter: 0, tokens_saved_estimate: 0, compression_ratio: 0 };

  for (const ev of list) {
    if (!ev || typeof ev !== "object") continue;
    const cat = ev.category || "system";
    const lvl = ev.level || "info";
    const name = ev.event || "unknown";
    byCategory[cat] = (byCategory[cat] || 0) + 1;
    byLevel[lvl] = (byLevel[lvl] || 0) + 1;
    byEvent[name] = (byEvent[name] || 0) + 1;

    if (name === "tool_output_compressed" && ev.data) {
      compression.events++;
      compression.charsBefore += Number(ev.data.charsBefore) || 0;
      compression.charsAfter += Number(ev.data.charsAfter) || 0;
      compression.tokens_saved_estimate += Number(ev.data.tokens_saved_estimate) || 0;
    }
    if (cat === "fallback") fallbackCount++;
    if (name === "cooldown_recorded" || name === "cooldown_preempt") cooldownCount++;
    if (cat === "guard" && (name.includes("blocked") || lvl === "warn" || lvl === "error")) guardBlocks++;

    if (lvl === "error" || lvl === "warn") {
      recentErrors.push({
        ts: ev.ts || null,
        event: name,
        level: lvl,
        category: cat,
        sessionID: ev.correlation ? ev.correlation.sessionID : null,
        detail: ev.data && (ev.data.error || ev.data.reason || ev.data.code || ev.data.message) || null,
      });
    }
  }

  return {
    totalEvents: list.length,
    byCategory,
    byLevel,
    byEvent,
    fallbackCount,
    cooldownCount,
    guardBlocks,
    compression: {
      ...compression,
      compression_ratio:
        compression.charsBefore > 0
          ? Number(((compression.charsBefore - compression.charsAfter) / compression.charsBefore).toFixed(4))
          : 0,
    },
    recentErrors: recentErrors.slice(-10),
    dailyQuota: summarizeDailyQuotaUsage(list, options),
  };
}

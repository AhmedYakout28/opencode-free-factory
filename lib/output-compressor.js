// Zero-dependency shell-output compressor (v2.5 final remediation).
// Safety contract: errors, failures, stack traces, exit statuses, diff hunks/additions/deletions,
// and file:line references (incl. extensionless files & ANSI-colored diagnostics) are NEVER dropped
// or truncated, with exact duplicate occurrences and order preserved.
// If the ordered occurrence-aware self-check cannot prove that, the ORIGINAL text is returned unchanged.
import fs from "node:fs";
import path from "node:path";

export const MIN_COMPRESS_CHARS = 1500;
export const MIN_COMPRESS_LINES = 80;
export const LARGE_OUTPUT_CHARS = 4000;
const MAX_LINE_CHARS = 300;
const CONTEXT_RADIUS = 3;

const ANSI_ESCAPE_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const PROTECTED_WORDS =
  /error|fail|fatal|exception|panic|assertion|traceback|warn|denied|refused|timed?\s?out|unable|cannot|not found|ERR!/i;
// Matches Makefile:37, file:45, src/a.ts:12:5, C:\a\b.c:9, foo.js(12,5) without matching 12:34:56 timestamps
const FILE_LINE =
  /(?:[A-Za-z]:[\\/])?(?:[\w.@~+-]+[\\/])*[A-Za-z_][\w.@~+-]*(?:\(\d+(?:,\d+)?\)|:\d+(?::\d+)?)/;
const STACK_AT = /^\s*at\s+\S+/;
const PY_FILE = /^\s*File\s+".+",\s+line\s+\d+/;
const EXIT_CODE =
  /\bexit(?:ed)?(?:\s+(?:with\s+)?)?(?:(?:code|status)\s*[:=]?\s*-?\d+|[:=]\s*-?\d+|\s+-?\d+)\b|\bexit_code\s*[:=]\s*-?\d+\b|\bexit\s+code\b|\bstatus\s*[:=]\s*[1-9]\d*\b/i;
const MARKERS =
  /^\s*(?:FAIL\b|✗|✖|×|Caused by:|@@(?:\s|$)|diff --git |\+\+\+ |--- |index [0-9a-f]+\.\.[0-9a-f]+|new file mode|deleted file mode|rename (?:from|to) |Binary files |GIT binary patch|\\ No newline at end of file)/;
const DIFF_CHANGE = /^[+-]/;
const NOISE =
  /^\s*(?:\d{1,3}%|[#=>\-.\s|\\/*]{8,}$|(?:Counting|Compressing|Receiving|Resolving|Enumerating|Writing) (?:objects|deltas)|Downloading\b|Fetching\b|[\u280B\u2819\u2839\u2838\u283C\u2834\u2826\u2827\u2807\u280F])/;
const PASS_NOISE = /^\s*(?:✓|√|✔|ok\s+\d+\b|PASS\s)/;

export function stripAnsi(str) {
  return String(str).replace(ANSI_ESCAPE_RE, "");
}

/** True for lines that must always survive compression unmodified and in exact order. */
export function isProtectedLine(line, { family = "other" } = {}) {
  const s = stripAnsi(line);
  if (family === "git-diff" && DIFF_CHANGE.test(s)) return true;
  return (
    PROTECTED_WORDS.test(s) ||
    FILE_LINE.test(s) ||
    STACK_AT.test(s) ||
    PY_FILE.test(s) ||
    EXIT_CODE.test(s) ||
    MARKERS.test(s)
  );
}

export function estimateTokens(chars) {
  return Math.ceil(Math.max(0, Number(chars) || 0) / 4);
}

/** Map a shell command to a compression family, or "other" (not compressed). */
export function classifyCommand(command) {
  const c = String(command || "").toLowerCase();
  if (!c.trim()) return "other";
  if (/\bgit\s+(?:-\S+\s+)*(?:diff|show)\b/.test(c)) return "git-diff";
  if (/\bgit\s+(?:-\S+\s+)*log\b.*(?:^|\s)(?:-p|--patch)(?:\s|$)/.test(c)) return "git-diff";
  if (/\bgit\s+(?:-\S+\s+)*(?:status|log|branch|stash|blame|ls-files|grep|rev-list)\b/.test(c)) return "git";
  const isPureFileDump =
    /^\s*(?:get-content|gc|type|cat)\b/.test(c) &&
    !/\b(?:browser-qa|test-deploy|health-check|factory-status|vitest|jest|pytest|pester|measure-object|test-path)\b/.test(c);
  if (
    !isPureFileDump &&
    /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|t|check|typecheck|verify|qa)\b|\b(?:npx\s+)?(?:vitest|jest|pytest|mocha|playwright)\b|\bpython3?\s+(?:-m\s+pytest|\S*(?:test|check|verify)\S*)\b|\bnode\s+--(?:test|check)\b|\bnode\s+["']?[^\s"']*(?:qa|check|verify|test)[^\s"']*|\bgo\s+test\b|\bcargo\s+test\b|\bdotnet\s+test\b|\b(?:pwsh|powershell)(?:\.exe)?\b.*(?:browser-qa|test-deploy|health-check|factory-status|vitest|jest|pytest|pester|measure-object|test-path)/.test(
      c
    )
  )
    return "test";
  if (/\b(?:npm|pnpm|yarn)\s+(?:install|ci|i)\b|\bpip3?\s+install\b/.test(c)) return "install";
  if (
    /\b(?:npx\s+)?(?:tsc|tsgo|eslint|biome|oxlint|ruff|mypy|flake8|pylint|clippy)\b|\bvite\s+build\b|\bwebpack\b|\bnext\s+build\b|\bcargo\s+build\b|\bgo\s+build\b|\bdotnet\s+build\b|\b(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:build|lint)\b/.test(
      c
    )
  )
    return "build";
  if (
    /\b(?:npm|pnpm|yarn)\s+(?:ls|list|outdated|audit)\b/.test(c) ||
    /(?:^|[\s;&|])(?:ls|dir|find|tree|get-childitem|gci|get-process|gps|tasklist|rg|ripgrep|grep|select-string)(?:\s|$)/.test(c)
  )
    return "list";
  return "other";
}

const CAPS = {
  default: { cap: 30, head: 10, tail: 5 },
  git: { cap: 60, head: 30, tail: 10 },
  list: { cap: 100, head: 60, tail: 20 },
  "git-diff": { cap: 400, head: 250, tail: 60 },
};

function splitExactLines(text) {
  const s = String(text);
  const records = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\r" && s[i + 1] === "\n") {
      records.push({ raw: s.slice(start, i), eol: "\r\n" });
      i++;
      start = i + 1;
    } else if (ch === "\n") {
      records.push({ raw: s.slice(start, i), eol: "\n" });
      start = i + 1;
    }
  }
  if (start < s.length) {
    records.push({ raw: s.slice(start), eol: "" });
  }
  return records;
}

function collapseDuplicateRecords(records) {
  const out = [];
  let i = 0;
  while (i < records.length) {
    if (records[i].pinned || records[i].raw.trim() === "") {
      out.push(records[i++]);
      continue;
    }
    let j = i + 1;
    while (j < records.length && !records[j].pinned && records[j].raw === records[i].raw) j++;
    const count = j - i;
    out.push(records[i]);
    if (count >= 3) {
      out.push({ raw: `[output-compressor: previous line repeated ${count - 1} more times]`, eol: records[i].eol || "\n", pinned: false });
    } else {
      for (let k = 1; k < count; k++) out.push(records[i + k]);
    }
    i = j;
  }
  return out;
}

function dropContextForDiffRecords(records) {
  const isChanged = records.map((r) => {
    const clean = stripAnsi(r.raw);
    return /^[+-]/.test(clean) && !/^(?:\+\+\+|---) /.test(clean);
  });
  return records.filter((r, i) => {
    if (r.pinned) return true;
    if (!r.raw.startsWith(" ")) return true;
    for (let k = Math.max(0, i - CONTEXT_RADIUS); k <= Math.min(records.length - 1, i + CONTEXT_RADIUS); k++) {
      if (isChanged[k]) return true;
    }
    return false;
  });
}

function capRecordRuns(records, family) {
  const { cap, head, tail } = CAPS[family] || CAPS.default;
  const out = [];
  let i = 0;
  while (i < records.length) {
    if (records[i].pinned) {
      out.push(records[i++]);
      continue;
    }
    let j = i;
    while (j < records.length && !records[j].pinned) j++;
    const len = j - i;
    if (len > cap) {
      out.push(...records.slice(i, i + head));
      out.push({ raw: `[output-compressor: ${len - head - tail} lines omitted]`, eol: records[i].eol || "\n", pinned: false });
      out.push(...records.slice(j - tail, j));
    } else {
      out.push(...records.slice(i, j));
    }
    i = j;
  }
  return out;
}

/** Ordered, occurrence-aware subsequence check: every protected input line must appear in exact unmodified form & order. */
function verifyProtectedSubsequence(mustKeep, outLines) {
  let pos = 0;
  for (let i = 0; i < mustKeep.length; i++) {
    const needle = mustKeep[i];
    let found = false;
    while (pos < outLines.length) {
      if (outLines[pos++] === needle) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

/**
 * Compress shell output. Never throws. Returns the original text when compression
 * is unsafe, pointless, or unsupported.
 * @returns {{text:string, compressed:boolean, engine:string, family:string, reason?:string,
 *   charsBefore:number, charsAfter:number, compression_ratio:number, tokens_saved_estimate:number}}
 */
export function compressOutput(text, { command = "", exitCode = null, hasStderr = false } = {}) {
  const original = typeof text === "string" ? text : "";
  const family = classifyCommand(command);
  const result = (out, compressed, reason) => {
    const charsAfter = out.length;
    const saved = Math.max(0, original.length - charsAfter);
    return {
      text: out,
      compressed,
      engine: "js",
      family,
      ...(reason ? { reason } : {}),
      charsBefore: original.length,
      charsAfter,
      compression_ratio: original.length > 0 ? Number((saved / original.length).toFixed(4)) : 0,
      tokens_saved_estimate: estimateTokens(saved),
    };
  };

  try {
    if (family === "other") return result(original, false, "unsupported_command");
    if (original.length < MIN_COMPRESS_CHARS) return result(original, false, "below_min_size");

    const protCheck = (line) => isProtectedLine(line, { family });
    const records = splitExactLines(original);
    if (records.length <= MIN_COMPRESS_LINES && original.length < LARGE_OUTPUT_CHARS) {
      return result(original, false, "below_min_lines");
    }
    const conservative = (Number.isFinite(exitCode) && exitCode !== 0) || hasStderr === true;

    // Establish protected lines AND +/-3 original context windows BEFORE any filtering, dedup, or trimming.
    const isProt = records.map((r) => protCheck(r.raw));
    const pinned = new Array(records.length).fill(false);
    for (let i = 0; i < records.length; i++) {
      if (!isProt[i]) continue;
      for (let k = Math.max(0, i - CONTEXT_RADIUS); k <= Math.min(records.length - 1, i + CONTEXT_RADIUS); k++) {
        pinned[k] = true;
      }
    }
    const annotated = records.map((r, i) => ({ raw: r.raw, eol: r.eol, pinned: pinned[i] }));
    const mustKeepExact = annotated.filter((r) => r.pinned).map((r) => r.raw);

    let working = annotated.filter((r) => {
      if (r.pinned) return true;
      const clean = stripAnsi(r.raw);
      return !(NOISE.test(clean) || (family === "test" && PASS_NOISE.test(clean)));
    });
    working = working.filter((r, i) => !( !r.pinned && r.raw === "" && (i === 0 || working[i - 1].raw === "")));
    if (!conservative) {
      if (family === "git-diff") working = dropContextForDiffRecords(working);
      working = collapseDuplicateRecords(working);
      working = capRecordRuns(working, family);
      working = working.map((r) => {
        if (r.pinned) return r;
        const clean = stripAnsi(r.raw);
        if (clean.length > MAX_LINE_CHARS) {
          return {
            raw: `${r.raw.slice(0, MAX_LINE_CHARS)} [+${r.raw.length - MAX_LINE_CHARS} chars cut]`,
            eol: r.eol,
            pinned: false,
          };
        }
        return r;
      });
    }

    if (!verifyProtectedSubsequence(mustKeepExact, working.map((r) => r.raw))) {
      return result(original, false, "self_check_failed");
    }
    const out = working.map((r) => `${r.raw}${r.eol}`).join("");
    if (out.length >= original.length * 0.95) return result(original, false, "no_gain");
    return result(out, true);
  } catch {
    return result(original, false, "compressor_error");
  }
}

const WIN_EXEC_EXTS = new Set([".exe", ".cmd", ".bat", ".com"]);

function isUsableExecutable(candidate, { platform = process.platform, statSync = fs.statSync, accessSync = fs.accessSync } = {}) {
  if (!candidate || typeof candidate !== "string" || !candidate.trim()) return false;
  try {
    const st = statSync(candidate);
    if (!st || typeof st.isFile !== "function" || !st.isFile()) return false;
    if (platform === "win32") {
      const ext = path.extname(candidate).toLowerCase();
      return WIN_EXEC_EXTS.has(ext);
    }
    if (typeof accessSync === "function") {
      accessSync(candidate, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

/** Find an optional executable rtk binary via OPENCODE_RTK_BIN then PATH. Rejects directories & unusable paths. */
export function detectRtkBinary({
  env = process.env,
  platform = process.platform,
  statSync = fs.statSync,
  accessSync = fs.accessSync,
} = {}) {
  const explicit = env && env.OPENCODE_RTK_BIN ? String(env.OPENCODE_RTK_BIN).trim() : "";
  if (explicit) {
    if (isUsableExecutable(explicit, { platform, statSync, accessSync })) {
      return { path: path.resolve(explicit), source: "env" };
    }
    return null;
  }
  const pathVar = (env && (env.PATH || env.Path)) || "";
  const names = platform === "win32" ? ["rtk.exe", "rtk.cmd", "rtk.bat"] : ["rtk"];
  for (const dir of String(pathVar).split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isUsableExecutable(candidate, { platform, statSync, accessSync })) {
        return { path: path.resolve(candidate), source: "path" };
      }
    }
  }
  return null;
}

// Strict read-only simple commands where RTK preserves all required diagnostics.
// git diff/show intentionally stay on the JS compressor so every addition/deletion/hunk header is guaranteed.
const RTK_SAFE_COMMAND = /^\s*(?:git\s+(?:status|log)|ls|tree)(?:\s+[\w./=:@~^,-]+)*\s*$/;
const RTK_FORBIDDEN_FLAG_RE = /(?:^|\s)(?:--output(?:=|\s|$)|-o(?:\s|$)|-c(?:\s|$)|--config-env(?:=|\s|$)|--exec(?:=|\s|$)|--ext-diff(?:\s|$)|--textconv(?:\s|$))/i;
const SHELL_META_RE = /[;|&><`\r\n]|\$\(|%/;
const STRUCTURED_LAUNCH_CODES = new Set(["ENOENT", "EACCES", "EPERM", "EISDIR", "ENOEXEC"]);

function matchesExactExecutablePath(candidate, rtkPath, platform = process.platform) {
  if (!rtkPath || !candidate || typeof rtkPath !== "string" || typeof candidate !== "string") return false;
  const cTrim = candidate.trim();
  const rTrim = rtkPath.trim();
  if (!cTrim || !rTrim) return false;
  const isAbsWin = (p) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]+[\\/][^\\]+/.test(p);
  const isAbs = (p) => (platform === "win32" ? isAbsWin(p) : p.startsWith("/"));
  if (!isAbs(cTrim) || !isAbs(rTrim)) return false;
  const pathMod = platform === "win32" ? path.win32 : path.posix;
  const cNorm = pathMod.normalize(pathMod.resolve(cTrim));
  const rNorm = pathMod.normalize(pathMod.resolve(rTrim));
  if (platform === "win32" || platform === "darwin") {
    return cNorm.toLowerCase() === rNorm.toLowerCase();
  }
  return cNorm === rNorm;
}

function quoteExecutableForShell(binPath, platform = process.platform) {
  if (platform === "win32") {
    const escaped = String(binPath).replace(/'/g, "''");
    return `& '${escaped}'`;
  }
  const escaped = String(binPath).replace(/'/g, "'\\''");
  return `'${escaped}'`;
}

/**
 * Optional: rewrite a strictly read-only simple command to run through the resolved rtk binary.
 * Handles spaces safely across Windows PowerShell and POSIX shells.
 */
export function rewriteCommandForRtk(command, rtk, { platform = process.platform } = {}) {
  if (!rtk || !rtk.path || typeof rtk.path !== "string" || typeof command !== "string") return null;
  const trimmedPath = rtk.path.trim();
  if (!trimmedPath || trimmedPath === "." || trimmedPath === ".." || /[\r\n]/.test(trimmedPath)) return null;
  const trimmedCmd = command.trim();
  if (!trimmedCmd || SHELL_META_RE.test(trimmedCmd)) return null;
  if (!RTK_SAFE_COMMAND.test(trimmedCmd)) return null;
  if (RTK_FORBIDDEN_FLAG_RE.test(trimmedCmd)) return null;
  if (rtk.source === "path" && !/\s/.test(trimmedPath) && !trimmedPath.includes("'") && !trimmedPath.includes('"')) {
    return `${trimmedPath} ${trimmedCmd}`;
  }
  return `${quoteExecutableForShell(trimmedPath, platform)} ${trimmedCmd}`;
}

/**
 * True ONLY when structured host evidence proves the RTK executable itself failed to launch
 * before the wrapped command started. Never retries exit=0, text fragments, or bare 126/127/9009.
 */
export function isConfirmedRtkLaunchFailure(res, err = null, { rtkPath = null, platform = process.platform } = {}) {
  if (!rtkPath || typeof rtkPath !== "string" || !rtkPath.trim()) return false;
  if (err && typeof err === "object") {
    const code = String(err.code || "").toUpperCase();
    if (!STRUCTURED_LAUNCH_CODES.has(code)) return false;
    // Require exact launch-stage syscall (spawn, spawnSync, or "spawn <path>").
    const trimmedSyscall = typeof err.syscall === "string" ? err.syscall.trim() : "";
    if (!/^spawn(?:sync)?(?:\s+.*)?$/i.test(trimmedSyscall)) {
      return false;
    }
    // Require exact normalized absolute executable identity matching the resolved RTK binary.
    const candPath =
      (typeof err.path === "string" && err.path.trim()) ||
      (typeof err.spawnfile === "string" && err.spawnfile.trim()) ||
      "";
    if (!matchesExactExecutablePath(candPath, rtkPath, platform)) {
      return false;
    }
    return true;
  }
  if (!res || typeof res !== "object") return false;
  const meta = res.metadata && typeof res.metadata === "object" ? res.metadata : {};
  const rawExit = [meta.exit, meta.exitCode, meta.code].find((v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)));
  const exitCode = rawExit === undefined ? null : Number(rawExit);
  if (exitCode === 0 || exitCode === null) return false;
  const explicitFlag = meta.launchFailed === true || meta.spawnError === true;
  if (!explicitFlag) return false;
  const errCode = String(meta.errorCode || "").toUpperCase();
  if (!STRUCTURED_LAUNCH_CODES.has(errCode)) return false;
  const trimmedMetaSyscall = typeof meta.syscall === "string" ? meta.syscall.trim() : "";
  if (!/^spawn(?:sync)?(?:\s+.*)?$/i.test(trimmedMetaSyscall)) {
    return false;
  }
  if (meta.stage !== undefined && (typeof meta.stage !== "string" || !/^(?:launch|spawn)$/i.test(meta.stage.trim()))) {
    return false;
  }
  if (typeof meta.executable !== "string" || !matchesExactExecutablePath(meta.executable, rtkPath, platform)) {
    return false;
  }
  return true;
}

/**
 * Apply compression to a tool result across supported host shapes:
 * string, { output: string }, { output: { stdout: string } }, { stdout: string },
 * { content: string }, or { content: Array<{ type: "text", text: string }> }.
 * Preserves original metadata, exit code, and stderr untouched.
 */
export function compressToolResult(res, { command = "", env = process.env } = {}) {
  if (String((env && env.OPENCODE_OUTPUT_COMPRESSION) || "").toLowerCase() === "off") return { result: res, stats: null };
  const isString = typeof res === "string";
  const meta = !isString && res && typeof res === "object" && res.metadata && typeof res.metadata === "object" ? res.metadata : {};
  const outObj = !isString && res && typeof res === "object" && res.output && typeof res.output === "object" ? res.output : {};
  const exitCandidates = !isString && res && typeof res === "object"
    ? [meta.exit, meta.exitCode, meta.code, res.exit, res.exitCode, res.code, outObj.exit, outObj.exitCode, outObj.code]
    : [];
  const rawExit = exitCandidates.find((v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)));
  const exitCode = rawExit === undefined ? null : Number(rawExit);
  const hasStderr = Boolean(
    (!isString && res && typeof res.stderr === "string" && res.stderr.trim().length > 0) ||
      (!isString && res && res.output && typeof res.output === "object" && typeof res.output.stderr === "string" && res.output.stderr.trim().length > 0) ||
      (typeof meta.stderr === "string" && meta.stderr.trim().length > 0)
  );
  const opts = { command, exitCode, hasStderr };

  if (isString) {
    const stats = compressOutput(res, opts);
    return stats.compressed ? { result: stats.text, stats } : { result: res, stats: null };
  }
  if (!res || typeof res !== "object") return { result: res, stats: null };

  if (typeof res.output === "string") {
    const stats = compressOutput(res.output, opts);
    return stats.compressed ? { result: { ...res, output: stats.text }, stats } : { result: res, stats: null };
  }
  if (res.output && typeof res.output === "object" && typeof res.output.stdout === "string") {
    const stats = compressOutput(res.output.stdout, opts);
    return stats.compressed
      ? { result: { ...res, output: { ...res.output, stdout: stats.text } }, stats }
      : { result: res, stats: null };
  }
  if (res.output && typeof res.output === "object" && typeof res.output.text === "string") {
    const stats = compressOutput(res.output.text, opts);
    return stats.compressed
      ? { result: { ...res, output: { ...res.output, text: stats.text } }, stats }
      : { result: res, stats: null };
  }
  if (typeof res.stdout === "string") {
    const stats = compressOutput(res.stdout, opts);
    return stats.compressed ? { result: { ...res, stdout: stats.text }, stats } : { result: res, stats: null };
  }
  if (typeof res.content === "string") {
    const stats = compressOutput(res.content, opts);
    return stats.compressed ? { result: { ...res, content: stats.text }, stats } : { result: res, stats: null };
  }
  if (typeof res.text === "string") {
    const stats = compressOutput(res.text, opts);
    return stats.compressed ? { result: { ...res, text: stats.text }, stats } : { result: res, stats: null };
  }
  if (typeof res.result === "string") {
    const stats = compressOutput(res.result, opts);
    return stats.compressed ? { result: { ...res, result: stats.text }, stats } : { result: res, stats: null };
  }
  const compressTextPartsArray = (parts, keyName) => {
    let anyCompressed = false;
    let totalBefore = 0;
    let totalAfter = 0;
    let family = "other";
    let engine = "js";
    const nextParts = parts.map((part) => {
      if (part && typeof part === "object" && part.type === "text" && typeof part.text === "string") {
        const stats = compressOutput(part.text, opts);
        if (stats.compressed) {
          anyCompressed = true;
          totalBefore += stats.charsBefore;
          totalAfter += stats.charsAfter;
          family = stats.family;
          engine = stats.engine;
          return { ...part, text: stats.text };
        }
        totalBefore += part.text.length;
        totalAfter += part.text.length;
      }
      return part;
    });
    if (!anyCompressed) return { result: res, stats: null };
    const tokensBefore = estimateTokens(totalBefore);
    const tokensAfter = estimateTokens(totalAfter);
    const aggStats = {
      compressed: true,
      reason: null,
      family,
      engine,
      charsBefore: totalBefore,
      charsAfter: totalAfter,
      tokens_saved_estimate: Math.max(0, tokensBefore - tokensAfter),
      compression_ratio: totalBefore > 0 ? Number(((totalBefore - totalAfter) / totalBefore).toFixed(4)) : 0,
    };
    return { result: { ...res, [keyName]: nextParts }, stats: aggStats };
  };
  if (Array.isArray(res.content)) {
    return compressTextPartsArray(res.content, "content");
  }
  if (Array.isArray(res.parts)) {
    return compressTextPartsArray(res.parts, "parts");
  }
  return { result: res, stats: null };
}

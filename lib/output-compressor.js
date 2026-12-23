// Zero-dependency shell-output compressor (v2.5 Phase 1).
// Safety contract: errors, failures, stack traces, exit codes and file:line references are NEVER dropped.
// If the self-check cannot prove that, the ORIGINAL text is returned unchanged.
import fs from "node:fs";
import path from "node:path";

export const MIN_COMPRESS_CHARS = 1500;
const MAX_LINE_CHARS = 300;

const PROTECTED_WORDS =
  /error|fail|fatal|exception|panic|assertion|traceback|warn|denied|refused|timed?\s?out|unable|cannot|not found|ERR!/i;
const FILE_LINE = /(?:[A-Za-z]:)?[\w.\\/@~+-]+\.[A-Za-z0-9]{1,8}:\d+(?::\d+)?/;
const STACK_AT = /^\s*at\s+\S+/;
const PY_FILE = /^\s*File\s+".+",\s+line\s+\d+/;
const EXIT_CODE = /\bexit(?:ed)?\s*(?:with\s*)?(?:code|status)\b|\bexit\s+code\b/i;
const MARKERS = /^\s*(?:FAIL\b|✗|✖|×|Caused by:|@@ |diff --git |\+\+\+ |--- )/;
const NOISE =
  /^\s*(?:\d{1,3}%|[#=>\-.\s|\\/*]{8,}$|(?:Counting|Compressing|Receiving|Resolving|Enumerating|Writing) (?:objects|deltas)|Downloading\b|Fetching\b|[\u280B\u2819\u2839\u2838\u283C\u2834\u2826\u2827\u2807\u280F])/;
const PASS_NOISE = /^\s*(?:✓|√|✔|ok\s+\d+\b|PASS\s)/;

/** True for lines that must always survive compression. */
export function isProtectedLine(line) {
  const s = String(line);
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
  if (/\bgit\s+(?:-\S+\s+)*(?:status|log|branch|stash|blame)\b/.test(c)) return "git";
  if (
    /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|t)\b|\b(?:vitest|jest|pytest|mocha)\b|\bgo\s+test\b|\bcargo\s+test\b|\bdotnet\s+test\b|\bplaywright\s+test\b|\bnode\s+--test\b/.test(
      c
    )
  )
    return "test";
  if (/\b(?:npm|pnpm|yarn)\s+(?:install|ci|i)\b|\bpip\s+install\b/.test(c)) return "install";
  if (
    /\btsc\b|\beslint\b|\bvite\s+build\b|\bwebpack\b|\bnext\s+build\b|\bcargo\s+build\b|\bgo\s+build\b|\bdotnet\s+build\b|\b(?:npm|pnpm|yarn)\s+(?:run\s+)?(?:build|lint)\b/.test(
      c
    )
  )
    return "build";
  if (/(?:^|[\s;&|])(?:ls|dir|find|tree|get-childitem|gci)(?:\s|$)/.test(c)) return "list";
  return "other";
}

const CAPS = {
  default: { cap: 30, head: 10, tail: 5 },
  git: { cap: 60, head: 30, tail: 10 },
  list: { cap: 100, head: 60, tail: 20 },
  "git-diff": { cap: 400, head: 250, tail: 60 },
};

function collapseDuplicates(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    let j = i + 1;
    while (j < lines.length && lines[j] === lines[i] && lines[i].trim() !== "") j++;
    const count = j - i;
    out.push(lines[i]);
    if (count >= 3) out.push(`[output-compressor: previous line repeated ${count - 1} more times]`);
    else for (let k = 1; k < count; k++) out.push(lines[i]);
    i = j;
  }
  return out;
}

function dropContextForDiff(lines) {
  const changed = lines.map((l) => /^[+-]/.test(l) && !/^(?:\+\+\+|---) /.test(l));
  return lines.filter((l, i) => {
    if (!l.startsWith(" ")) return true;
    return Boolean(changed[i - 1] || changed[i + 1]) || isProtectedLine(l);
  });
}

function capRuns(lines, family) {
  const { cap, head, tail } = CAPS[family] || CAPS.default;
  const prot = lines.map(isProtectedLine);
  const near = lines.map((_, i) => prot[i] || prot[i - 1] || prot[i + 1]);
  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (near[i]) {
      out.push(lines[i++]);
      continue;
    }
    let j = i;
    while (j < lines.length && !near[j]) j++;
    const len = j - i;
    if (len > cap) {
      out.push(...lines.slice(i, i + head));
      out.push(`[output-compressor: ${len - head - tail} lines omitted]`);
      out.push(...lines.slice(j - tail, j));
    } else {
      out.push(...lines.slice(i, j));
    }
    i = j;
  }
  return out;
}

/**
 * Compress shell output. Never throws. Returns the original text when compression
 * is unsafe, pointless, or unsupported.
 * @returns {{text:string, compressed:boolean, engine:string, family:string, reason?:string,
 *   charsBefore:number, charsAfter:number, compression_ratio:number, tokens_saved_estimate:number}}
 */
export function compressOutput(text, { command = "", exitCode = null } = {}) {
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

    const eol = original.includes("\r\n") ? "\r\n" : "\n";
    const rawLines = original.split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
    const conservative = Number.isFinite(exitCode) && exitCode !== 0;
    const mustKeep = rawLines.filter((l) => l !== "" && isProtectedLine(l));

    let lines = rawLines.filter((l) => isProtectedLine(l) || !(NOISE.test(l) || (family === "test" && PASS_NOISE.test(l))));
    lines = lines.filter((l, i) => !(l === "" && (i === 0 || lines[i - 1] === "")));
    if (family === "git-diff" && !conservative) lines = dropContextForDiff(lines);
    lines = collapseDuplicates(lines);
    if (!conservative) lines = capRuns(lines, family);
    lines = lines.map((l) =>
      !isProtectedLine(l) && l.length > MAX_LINE_CHARS ? `${l.slice(0, MAX_LINE_CHARS)} [+${l.length - MAX_LINE_CHARS} chars cut]` : l
    );

    const outSet = new Set(lines);
    for (const keep of mustKeep) {
      if (!outSet.has(keep)) return result(original, false, "self_check_failed");
    }
    const out = lines.join(eol);
    if (out.length >= original.length * 0.95) return result(original, false, "no_gain");
    return result(out, true);
  } catch {
    return result(original, false, "compressor_error");
  }
}

const SAFE_BIN = /^[A-Za-z0-9_./:\\-]+$/;

/** Find an optional rtk binary via OPENCODE_RTK_BIN then PATH. Never uses hardcoded locations. */
export function detectRtkBinary({
  env = process.env,
  platform = process.platform,
  existsSync = fs.existsSync,
} = {}) {
  const explicit = env && env.OPENCODE_RTK_BIN ? String(env.OPENCODE_RTK_BIN).trim() : "";
  if (explicit && existsSync(explicit)) return { path: explicit, source: "env" };
  const pathVar = (env && (env.PATH || env.Path)) || "";
  const names = platform === "win32" ? ["rtk.exe", "rtk.cmd", "rtk.bat"] : ["rtk"];
  for (const dir of String(pathVar).split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return { path: candidate, source: "path" };
    }
  }
  return null;
}

const RTK_SAFE_COMMAND = /^\s*(?:git\s+(?:status|diff|log|show)|ls|tree)(?:\s+[\w./=:@~^,-]+)*\s*$/;

/**
 * Optional: rewrite a strictly read-only simple command to run through rtk.
 * Returns the new command string or null (caller keeps the original command).
 */
export function rewriteCommandForRtk(command, rtk) {
  if (!rtk || !rtk.path || typeof command !== "string") return null;
  if (!RTK_SAFE_COMMAND.test(command)) return null;
  let bin = "rtk";
  if (rtk.source !== "path") {
    if (!SAFE_BIN.test(rtk.path)) return null;
    bin = rtk.path;
  }
  return `${bin} ${command.trim()}`;
}

/**
 * Apply compression to a tool result (string or object with string `output`).
 * Returns { result, stats } where stats is null when nothing changed.
 */
export function compressToolResult(res, { command = "", env = process.env } = {}) {
  if (String(env && env.OPENCODE_OUTPUT_COMPRESSION || "").toLowerCase() === "off") return { result: res, stats: null };
  const isString = typeof res === "string";
  const text = isString ? res : res && typeof res.output === "string" ? res.output : null;
  if (text === null) return { result: res, stats: null };
  const meta = !isString && res.metadata && typeof res.metadata === "object" ? res.metadata : {};
  const rawExit = [meta.exit, meta.exitCode, meta.code].find((v) => Number.isFinite(Number(v)) && v !== null && v !== "");
  const exitCode = rawExit === undefined ? null : Number(rawExit);
  const stats = compressOutput(text, { command, exitCode });
  if (!stats.compressed) return { result: res, stats: null };
  return { result: isString ? stats.text : { ...res, output: stats.text }, stats };
}

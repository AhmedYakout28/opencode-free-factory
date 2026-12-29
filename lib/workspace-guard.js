import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT_MARKERS = [
  ".git",
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "opencode.json",
  "index.html",
];

export class WorkspaceContainmentError extends Error {
  constructor(message, { tool = "", targetPath = "", activeRoot = "", reason = "outside_workspace" } = {}) {
    super(message);
    this.name = "WorkspaceContainmentError";
    this.code = "WORKSPACE_CONTAINMENT_BLOCKED";
    this.tool = tool;
    this.targetPath = targetPath;
    this.activeRoot = activeRoot;
    this.reason = reason;
  }
}

function realpathNative(target) {
  return typeof fs.realpathSync.native === "function"
    ? fs.realpathSync.native(target)
    : fs.realpathSync(target);
}

export function normalizeFsPath(p) {
  if (!p || typeof p !== "string") return "";
  let resolved = path.resolve(p);
  try {
    if (fs.existsSync(resolved)) {
      resolved = realpathNative(resolved);
    } else {
      const parts = [];
      let cur = resolved;
      while (cur && !fs.existsSync(cur)) {
        const parent = path.dirname(cur);
        if (parent === cur) break;
        parts.unshift(path.basename(cur));
        cur = parent;
      }
      if (cur && fs.existsSync(cur)) {
        resolved = path.join(realpathNative(cur), ...parts);
      }
    }
  } catch {
    // Fallback to path.resolve if realpath fails
  }
  return path.normalize(resolved);
}

function cmpPath(p) {
  const n = normalizeFsPath(p);
  return process.platform === "win32" ? n.toLowerCase() : n;
}

export function isPathInsideRoot(candidatePath, rootDir) {
  if (!candidatePath || !rootDir) return false;
  const cand = cmpPath(candidatePath);
  const root = cmpPath(rootDir);
  if (cand === root) return true;
  const rel = path.relative(root, cand);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

const MAX_BRACE_DEPTH = 8;
const MAX_BRACE_BRANCHES = 256;
const MAX_PATTERN_LENGTH = 4096;

const OPENCODE_READONLY_FILES = new Set([
  "opencode-fallback.jsonc",
  "opencode-fallback.json",
  "workspace-allowlist.json",
]);

const RECOGNIZED_PATH_KEYS = new Set([
  "path",
  "filepath",
  "file_path",
  "file",
  "directory",
  "dir",
  "cwd",
  "workdir",
  "targetpath",
  "target_path",
  "targetfile",
  "target_file",
  "absolutepath",
  "absolute_path",
  "searchpath",
  "search_path",
  "searchdirectory",
  "search_directory",
  "targetdirectory",
  "target_directory",
  "directorypath",
  "directory_path",
]);

const RECOGNIZED_PATH_ARRAY_KEYS = new Set([
  "filepaths",
  "file_paths",
  "paths",
  "files",
  "targets",
  "targetpaths",
  "target_paths",
]);

const NON_PATH_CONTENT_KEYS = new Set([
  "pattern",
  "glob",
  "include",
  "includes",
  "query",
  "regex",
  "content",
  "text",
  "oldstring",
  "old_string",
  "newstring",
  "new_string",
  "replacement",
  "replace",
  "description",
  "prompt",
  "agent",
  "command",
  "cmd",
  "patch",
  "patchtext",
  "patch_text",
  "diff",
  "input",
]);

function isUserHomeRoot(dirPath) {
  const home = os.homedir();
  return Boolean(home && cmpPath(dirPath) === cmpPath(home));
}

function isFsRoot(dirPath) {
  if (!dirPath || typeof dirPath !== "string") return false;
  const norm = normalizeFsPath(dirPath);
  return Boolean(norm && path.dirname(norm) === norm);
}

function isValidDerivedRoot(candidateRoot, launchDir, { allowCrossRepo = false } = {}) {
  if (!candidateRoot || typeof candidateRoot !== "string") return false;
  const norm = normalizeFsPath(candidateRoot);
  if (!norm || isFsRoot(norm) || isUserHomeRoot(norm)) return false;

  if (launchDir) {
    const normLaunch = normalizeFsPath(launchDir);
    const normOpenCode = normalizeFsPath(path.join(normLaunch, ".opencode"));
    if (isPathInsideRoot(norm, normOpenCode)) return false;

    if (isPathInsideRoot(norm, normLaunch)) {
      if (isMultiRepoParentDir(normLaunch) && cmpPath(norm) === cmpPath(normLaunch)) {
        return false;
      }
      return true;
    }

    if (allowCrossRepo) {
      const allowlist = loadCrossRepoAllowlist(normLaunch);
      return allowlist.some((e) => e && e.path && isPathInsideRoot(norm, e.path) && !isFsRoot(e.path) && !isUserHomeRoot(e.path));
    }

    return false;
  }

  return true;
}

function hasAnyMarker(dirPath) {
  for (const marker of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(dirPath, marker))) return true;
  }
  return false;
}

export function isMultiRepoParentDir(dirPath) {
  if (!dirPath || typeof dirPath !== "string") return false;
  const norm = normalizeFsPath(dirPath);
  if (!fs.existsSync(norm)) return false;
  if (isUserHomeRoot(norm)) return true;
  if (hasAnyMarker(norm)) return false;

  try {
    const entries = fs.readdirSync(norm, { withFileTypes: true });
    let repoChildren = 0;
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith(".")) continue;
      const childPath = path.join(norm, ent.name);
      if (hasAnyMarker(childPath)) {
        repoChildren++;
        if (repoChildren >= 2) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Read-only visibility for sibling projects declared in each work-slug STATE.md under .opencode/work
 * (Deliverable Root). A session can be bound to one project while the orchestrator must
 * still READ another declared project. Entries are readOnly, so write tools stay
 * blocked outside the bound project (reason cross_repo_readonly).
 */
export function withDeclaredProjectRootsReadOnly(allowlist, launchDir) {
  const base = Array.isArray(allowlist) ? [...allowlist] : [];
  if (!launchDir) return base;
  try {
    const seen = new Set(base.map((e) => e && e.path && cmpPath(e.path)));
    for (const item of inspectWorkStateRoots(launchDir)) {
      const key = cmpPath(item.deliverableRoot);
      if (seen.has(key)) continue;
      seen.add(key);
      base.push({ path: item.deliverableRoot, readOnly: true });
    }
  } catch {}
  return base;
}

export function loadCrossRepoAllowlist(launchDir, env = process.env) {
  const entries = [];
  const pushEntry = (rawPath, readOnly = true) => {
    if (!rawPath || typeof rawPath !== "string" || !rawPath.trim()) return;
    const base = launchDir || process.cwd();
    const resolved = path.isAbsolute(rawPath.trim()) ? rawPath.trim() : path.resolve(base, rawPath.trim());
    entries.push({ path: normalizeFsPath(resolved), readOnly: readOnly !== false });
  };

  if (launchDir) {
    const filePath = path.join(launchDir, ".opencode", "workspace-allowlist.json");
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
        const list = Array.isArray(parsed)
          ? parsed
          : parsed && Array.isArray(parsed.allowedPaths)
            ? parsed.allowedPaths
            : [];
        for (const item of list) {
          if (typeof item === "string") {
            pushEntry(item, true);
          } else if (item && typeof item === "object" && typeof item.path === "string") {
            pushEntry(item.path, item.readOnly !== false);
          }
        }
      } catch {}
    }
  }

  const envRaw = env && env.OPENCODE_ALLOWED_CROSS_REPO_PATHS;
  if (typeof envRaw === "string" && envRaw.trim()) {
    for (const seg of envRaw.split(path.delimiter)) {
      pushEntry(seg, true);
    }
  }

  return entries;
}

function parseDeliverableRootFromState(stateFilePath, launchDir) {
  if (!stateFilePath || !fs.existsSync(stateFilePath)) return null;
  try {
    const txt = fs.readFileSync(stateFilePath, "utf8");
    let m = txt.match(
      /^\s*[-*]?\s*(?:\*\*)?(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Target\s+Directory)(?:\*\*)?\s*:\s*(.+)$/im
    );
    if (!m || !m[1]) {
      m = txt.match(
        /^\s*#{1,6}\s+(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Target\s+Directory)\s*:?\s*(?:\r?\n)+\s*[-*]?\s*([^\r\n#]+)$/im
      );
    }
    if (!m || !m[1]) return null;
    const cleaned = m[1].trim().replace(/^['"`]|['"`]$/g, "");
    if (!cleaned) return null;
    const base = launchDir || process.cwd();
    const resolved = normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
    if (!isValidDerivedRoot(resolved, launchDir, { allowCrossRepo: false })) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

export function inspectWorkStateRoots(launchDir) {
  const results = [];
  if (!launchDir) return results;
  const workRoot = path.join(normalizeFsPath(launchDir), ".opencode", "work");
  if (!fs.existsSync(workRoot)) return results;

  try {
    for (const d of fs.readdirSync(workRoot, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const stPath = path.join(workRoot, d.name, "STATE.md");
      const root = parseDeliverableRootFromState(stPath, launchDir);
      if (root) {
        results.push({ slug: d.name, statePath: stPath, deliverableRoot: root });
      }
    }
  } catch {}
  return results;
}

export function extractSessionContextHint({ toolName = "", input = {}, launchDir = "" } = {}) {
  const hints = { workSlug: null, deliverableRoot: null };
  const obj = input && typeof input === "object" ? input : {};
  const rawPath = obj.path || obj.filePath || obj.file || obj.dir || obj.directory || "";

  if (typeof rawPath === "string" && rawPath) {
    const m = rawPath.match(/\.opencode[\\/]+work[\\/]+([a-zA-Z0-9._-]+)/i);
    if (m && m[1]) {
      hints.workSlug = m[1];
      if (launchDir) {
        const stPath = path.join(normalizeFsPath(launchDir), ".opencode", "work", hints.workSlug, "STATE.md");
        hints.deliverableRoot = parseDeliverableRootFromState(stPath, launchDir);
      }
    }
  }

  const tLower = String(toolName || "").toLowerCase();
  if ((tLower === "subagent" || tLower === "prompt") && typeof obj.prompt === "string") {
    const pm = obj.prompt.match(/\.opencode[\\/]+work[\\/]+([a-zA-Z0-9._-]+)/i);
    if (pm && pm[1]) {
      hints.workSlug = pm[1];
      if (launchDir) {
        const stPath = path.join(normalizeFsPath(launchDir), ".opencode", "work", pm[1], "STATE.md");
        hints.deliverableRoot = parseDeliverableRootFromState(stPath, launchDir);
      }
    }
    const rm = obj.prompt.match(
      /(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Create\s+everything\s+under)\s*:?\s*['"`]?([A-Za-z]:[\\/][^\s'"`]*|\/[^\s'"`]*|[a-zA-Z0-9._-]+(?:[\\/][a-zA-Z0-9._-]+)*)/i
    );
    if (rm && rm[1] && !hints.deliverableRoot) {
      const rawMatched = rm[1].replace(/[.,;:!?)}\]]+$/, "");
      const cleaned = rawMatched === "/" ? "/" : rawMatched.replace(/[\\/]+$/, "");
      const base = launchDir || process.cwd();
      const candidate = normalizeFsPath(
        path.isAbsolute(cleaned) || /^[A-Za-z]:$/.test(cleaned)
          ? (cleaned.endsWith(":") ? `${cleaned}${path.sep}` : cleaned)
          : path.resolve(base, cleaned)
      );
      if (isValidDerivedRoot(candidate, launchDir, { allowCrossRepo: true })) {
        hints.deliverableRoot = candidate;
      }
    }
    if (!hints.deliverableRoot && launchDir) {
      const normLaunch = normalizeFsPath(launchDir);
      const pathRe =
        process.platform === "win32"
          ? /([A-Za-z]:[\\/][^\s'"`()<>]+)/g
          : /(?:^|[\s'"`(])(\/[^\s'"`()<>]+)/g;
      for (const mPath of obj.prompt.matchAll(pathRe)) {
        const rawTok = String(mPath[1] || "").replace(/[.,;:!?)}\]]+$/, "").replace(/[\\/]+$/, "");
        if (!rawTok || /\.opencode(?:[\\/]|$)/i.test(rawTok)) continue;
        const cand = normalizeFsPath(rawTok);
        if (
          cmpPath(path.dirname(cand)) === cmpPath(normLaunch) &&
          isValidDerivedRoot(cand, normLaunch, { allowCrossRepo: false })
        ) {
          hints.deliverableRoot = cand;
          break;
        }
      }
    }
  }

  return hints;
}

export function resolveActiveProjectRoot({
  launchDir,
  sessionID = null,
  sessionRoot = null,
  workSlug = null,
  explicitRoot = null,
  env = process.env,
} = {}) {
  const resolveRel = (raw) => {
    if (!raw || typeof raw !== "string" || !raw.trim()) return null;
    const cleaned = raw.trim().replace(/^['"`]|['"`]$/g, "");
    if (!cleaned) return null;
    const base = launchDir || process.cwd();
    return normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
  };

  if (sessionRoot) {
    const resolvedSessionRoot = resolveRel(sessionRoot);
    if (resolvedSessionRoot && isValidDerivedRoot(resolvedSessionRoot, launchDir, { allowCrossRepo: true })) {
      return resolvedSessionRoot;
    }
  }
  if (explicitRoot) return resolveRel(explicitRoot);
  if (env && env.OPENCODE_ACTIVE_PROJECT_ROOT) return resolveRel(env.OPENCODE_ACTIVE_PROJECT_ROOT);
  if (!launchDir) return null;

  const normLaunch = normalizeFsPath(launchDir);

  if (workSlug) {
    const slugRoot = parseDeliverableRootFromState(
      path.join(normLaunch, ".opencode", "work", String(workSlug), "STATE.md"),
      normLaunch
    );
    if (slugRoot) return slugRoot;
  }

  const scopeFile = path.join(normLaunch, ".opencode", "workspace-scope.json");
  if (fs.existsSync(scopeFile)) {
    try {
      const scope = JSON.parse(fs.readFileSync(scopeFile, "utf8"));
      if (scope && sessionID && scope.sessions && typeof scope.sessions[sessionID] === "string") {
        const sRoot = resolveRel(scope.sessions[sessionID]);
        if (sRoot && isValidDerivedRoot(sRoot, normLaunch, { allowCrossRepo: false })) return sRoot;
      }
      if (scope && typeof scope.activeProjectRoot === "string" && scope.activeProjectRoot.trim()) {
        const pRoot = resolveRel(scope.activeProjectRoot);
        if (pRoot && isValidDerivedRoot(pRoot, normLaunch, { allowCrossRepo: false })) return pRoot;
      }
    } catch {}
  }

  // Only auto-resolve from STATE.md when there is a single unambiguous deliverable root.
  // If multiple active work projects exist under one multi-repo parent, refuse to guess by newest mtime.
  const allWorkRoots = inspectWorkStateRoots(normLaunch);
  const distinctRoots = [];
  const seenCmp = new Set();
  for (const item of allWorkRoots) {
    const key = cmpPath(item.deliverableRoot);
    if (!seenCmp.has(key)) {
      seenCmp.add(key);
      distinctRoots.push(item.deliverableRoot);
    }
  }
  if (distinctRoots.length === 1) {
    return distinctRoots[0];
  }
  if (distinctRoots.length >= 2) {
    return null;
  }

  if (isMultiRepoParentDir(normLaunch)) {
    return null;
  }

  return normLaunch;
}

function looksLikePathValue(val) {
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (!s || s.length > 4096) return false;
  if (/^https?:\/\//i.test(s)) return false;
  return (
    s.includes("/") ||
    s.includes("\\") ||
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(s) ||
    /^[A-Za-z]:/.test(s) ||
    /^~(?:[\\/]|$)/.test(s) ||
    /^\.[A-Za-z0-9_-]+/.test(s)
  );
}

function parsePatchFilePaths(patchText) {
  const found = [];
  if (typeof patchText !== "string" || !patchText.trim()) return found;
  for (const m of patchText.matchAll(/^\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*(.+)$/gm)) {
    const p = m[1].trim();
    if (p) found.push(p);
  }
  for (const m of patchText.matchAll(/^\*\*\*\s+Move\s+to:\s*(.+)$/gm)) {
    const p = m[1].trim();
    if (p) found.push(p);
  }
  for (const m of patchText.matchAll(/^(?:---|\+\+\+)\s+(?:[ab][\\/])?([^\r\n\t]+)$/gm)) {
    const p = m[1].trim();
    if (p && p !== "/dev/null" && p !== "dev/null") {
      found.push(p);
    }
  }
  return found;
}

function collectNestedPathStrings(val, out, depth = 0) {
  if (depth > 4 || val == null) return;
  if (typeof val === "string") {
    if (looksLikePathValue(val)) out.push(val.trim());
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      collectNestedPathStrings(item, out, depth + 1);
    }
    return;
  }
  if (typeof val === "object") {
    for (const v of Object.values(val)) {
      collectNestedPathStrings(v, out, depth + 1);
    }
  }
}

function extractTargetInput(toolName, input = {}) {
  const tool = String(toolName || "").trim().toLowerCase();
  const obj = input && typeof input === "object" ? input : {};
  const isSearchTool =
    tool === "grep" ||
    tool === "glob" ||
    tool === "find_by_name" ||
    tool === "grep_search" ||
    tool === "list_dir" ||
    tool === "list" ||
    tool === "ls";
  const isWriteTool =
    tool === "write" ||
    tool === "edit" ||
    tool === "write_file" ||
    tool === "edit_file" ||
    tool === "patch" ||
    tool === "apply_patch" ||
    tool === "multiedit" ||
    tool === "multi_edit";
  const isPatchTool = tool === "patch" || tool === "apply_patch";

  const rawPaths = [];
  const pushRaw = (v) => {
    if (typeof v === "string" && v.trim()) {
      rawPaths.push(v.trim());
    }
  };

  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (RECOGNIZED_PATH_KEYS.has(lk)) {
      pushRaw(v);
    } else if (RECOGNIZED_PATH_ARRAY_KEYS.has(lk) && Array.isArray(v)) {
      for (const item of v) {
        if (typeof item === "string") {
          pushRaw(item);
        } else if (item && typeof item === "object") {
          for (const [ik, iv] of Object.entries(item)) {
            if (RECOGNIZED_PATH_KEYS.has(ik.toLowerCase())) pushRaw(iv);
          }
        }
      }
    }
  }

  if (Array.isArray(obj.edits)) {
    for (const ed of obj.edits) {
      if (ed && typeof ed === "object") {
        for (const [ek, ev] of Object.entries(ed)) {
          if (RECOGNIZED_PATH_KEYS.has(ek.toLowerCase())) pushRaw(ev);
        }
      }
    }
  }

  if (isPatchTool) {
    for (const key of ["patchText", "patch_text", "patch", "diff", "content", "input", "text"]) {
      if (typeof obj[key] === "string") {
        for (const p of parsePatchFilePaths(obj[key])) {
          pushRaw(p);
        }
      }
    }
  }

  let suspiciousUnknownPath = null;
  if (rawPaths.length === 0) {
    const unknownCandidates = [];
    for (const [k, v] of Object.entries(obj)) {
      const lk = k.toLowerCase();
      if (RECOGNIZED_PATH_KEYS.has(lk) || RECOGNIZED_PATH_ARRAY_KEYS.has(lk)) continue;
      if (isSearchTool && NON_PATH_CONTENT_KEYS.has(lk)) continue;
      collectNestedPathStrings(v, unknownCandidates);
    }
    if (unknownCandidates.length > 0) {
      suspiciousUnknownPath = unknownCandidates[0];
    }
  }

  const pattern = typeof obj.pattern === "string" ? obj.pattern : "";
  const isContentRegexTool = tool === "grep" || tool === "grep_search";
  const searchPatterns = [];
  const searchEntries = [];
  if (pattern) {
    searchPatterns.push(pattern);
    searchEntries.push({ value: pattern, isContentRegex: isContentRegexTool });
  }
  for (const pKey of ["glob", "include", "includes"]) {
    const val = obj[pKey];
    if (typeof val === "string" && val) {
      searchPatterns.push(val);
      searchEntries.push({ value: val, isContentRegex: false });
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === "string" && item) {
          searchPatterns.push(item);
          searchEntries.push({ value: item, isContentRegex: false });
        }
      }
    }
  }

  const missingPatchTarget = isPatchTool && rawPaths.length === 0;
  return {
    tool,
    rawPath: rawPaths[0] || null,
    rawPaths,
    pattern,
    searchPatterns,
    searchEntries,
    isContentRegexTool,
    isSearchTool,
    isWriteTool,
    suspiciousUnknownPath,
    missingPatchTarget,
  };
}

export function expandPatternBraces(
  pattern,
  { maxDepth = MAX_BRACE_DEPTH, maxBranches = MAX_BRACE_BRANCHES, maxLength = MAX_PATTERN_LENGTH } = {}
) {
  if (typeof pattern !== "string") return [];
  if (!pattern) return [""];
  if (pattern.length > maxLength) return null;

  const combine = (prefixes, suffixes) => {
    if (prefixes.length * suffixes.length > maxBranches) return null;
    const out = [];
    for (const p of prefixes) {
      for (const s of suffixes) {
        out.push(p + s);
      }
    }
    return out;
  };

  const parseSeq = (pos, depth, stopAtCommaOrClose) => {
    let parts = [""];
    while (pos < pattern.length) {
      const ch = pattern[pos];
      if (stopAtCommaOrClose && (ch === "," || ch === "}")) {
        return { branches: parts, nextPos: pos };
      }
      if (ch === "}") {
        return null;
      }
      if (ch === "{") {
        if (depth + 1 > maxDepth) return null;
        let cur = pos + 1;
        const altBranches = [];
        let closed = false;
        while (cur <= pattern.length) {
          const parsed = parseSeq(cur, depth + 1, true);
          if (!parsed) return null;
          for (const b of parsed.branches) {
            if (altBranches.length >= maxBranches) return null;
            altBranches.push(b);
          }
          cur = parsed.nextPos;
          if (cur >= pattern.length) return null;
          if (pattern[cur] === ",") {
            cur++;
            continue;
          }
          if (pattern[cur] === "}") {
            cur++;
            closed = true;
            break;
          }
        }
        if (!closed) return null;
        parts = combine(parts, altBranches);
        if (!parts) return null;
        pos = cur;
        continue;
      }

      let end = pos + 1;
      while (end < pattern.length) {
        const c = pattern[end];
        if (c === "{" || c === "}" || (stopAtCommaOrClose && c === ",")) break;
        end++;
      }
      const lit = pattern.slice(pos, end);
      parts = parts.map((p) => p + lit);
      pos = end;
    }
    if (stopAtCommaOrClose) return null;
    return { branches: parts, nextPos: pos };
  };

  const res = parseSeq(0, 0, false);
  return res ? res.branches : null;
}

function isLeadingRegexEscapeBranch(branch) {
  if (!branch || branch.startsWith("\\\\") || branch.includes("..")) return false;
  if (/^\\(?:[.$\[\](){}^+*?|]|(?:d|D|w|W|s|S)(?![A-Za-z0-9_])|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/.test(branch)) {
    return true;
  }
  const bMatch = branch.match(/^\\b([A-Za-z0-9_]*)(.*)$/);
  if (!bMatch) return false;
  const tail = bMatch[2];
  if (!tail) return true;
  if (tail[0] === "/") return false;
  if (tail[0] === "\\") {
    if (
      !/^\\(?:[.$\[\](){}^+*?|]|(?:b|d|D|w|W|s|S)(?![A-Za-z0-9_\\/])|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/.test(
        tail
      )
    ) {
      return false;
    }
  }
  if (/\\(?!(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})\b)[A-Za-z][A-Za-z0-9_]+/.test(tail)) {
    return false;
  }
  return true;
}

function branchHasEscape(branch, { isContentRegex = false } = {}) {
  if (!branch) return false;
  if (
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(branch) ||
    /^[A-Za-z]:/.test(branch) ||
    /^~(?:[\\/]|$)/.test(branch)
  ) {
    return true;
  }
  if (isContentRegex && isLeadingRegexEscapeBranch(branch)) {
    return false;
  }
  return path.isAbsolute(branch);
}

export function patternHasParentEscape(pattern, { isContentRegex = false } = {}) {
  if (!pattern) return false;
  const branches = expandPatternBraces(pattern);
  if (!branches) return true;
  return branches.some((b) => branchHasEscape(b, { isContentRegex }));
}

function isSensitiveOpenCodeSegment(seg) {
  const lower = String(seg || "").trim().toLowerCase();
  if (!lower) return false;
  return (
    lower === "secrets.json" ||
    lower === "credentials.json" ||
    lower === "id_rsa" ||
    lower === "id_ed25519" ||
    lower === ".env" ||
    lower.startsWith(".env.") ||
    lower === "service.json" ||
    lower === "auth.json" ||
    lower.endsWith(".key") ||
    lower.endsWith(".pem") ||
    lower.endsWith(".p12") ||
    lower.endsWith(".pfx")
  );
}

function evaluateOpenCodeSubSegments(sub, { tool, targetPath, activeRoot, isWriteTool }) {
  if (sub.length === 0) {
    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': direct access to '.opencode' directory '${targetPath}' is blocked`,
      { tool, targetPath, activeRoot, reason: "opencode_blocked" }
    );
  }
  if (sub.some(isSensitiveOpenCodeSegment)) {
    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': sensitive file under '.opencode' ('${targetPath}') is blocked`,
      { tool, targetPath, activeRoot, reason: "opencode_sensitive_blocked" }
    );
  }
  const first = sub[0].toLowerCase();
  if (first === "work") {
    return { allowed: true, targetPath, scope: "work_artifacts" };
  }
  if (sub.length === 1 && OPENCODE_READONLY_FILES.has(first)) {
    if (isWriteTool) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': '.opencode/${sub[0]}' is read-only`,
        { tool, targetPath, activeRoot, reason: "opencode_readonly_config" }
      );
    }
    return { allowed: true, targetPath, scope: "opencode_config" };
  }
  throw new WorkspaceContainmentError(
    `Workspace containment blocked '${tool}': non-allowlisted '.opencode/${sub.join("/")}' path is blocked`,
    { tool, targetPath, activeRoot, reason: "opencode_blocked" }
  );
}

function checkOpenCodeTargetPolicy(resolvedTarget, { tool, normLaunch, normActive, isWriteTool }) {
  const roots = [];
  if (normLaunch) roots.push(normLaunch);
  if (normActive && cmpPath(normActive) !== cmpPath(normLaunch)) roots.push(normActive);

  for (const root of roots) {
    if (!isPathInsideRoot(resolvedTarget, root)) continue;
    const rel = path.relative(root, resolvedTarget);
    if (!rel) continue;
    const segments = rel.split(/[\\/]+/).filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === ".opencode");
    if (idx !== -1) {
      const sub = segments.slice(idx + 1);
      return evaluateOpenCodeSubSegments(sub, {
        tool,
        targetPath: resolvedTarget,
        activeRoot: normActive || normLaunch,
        isWriteTool,
      });
    }
  }
  return null;
}

function checkPatternOpenCodeAccess(pat, { tool, isWriteTool, activeRoot }) {
  if (!pat) return;
  const branches = expandPatternBraces(pat);
  if (!branches) {
    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': search pattern '${pat}' has unbalanced or excessive braces`,
      { tool, targetPath: pat, activeRoot, reason: "pattern_traversal" }
    );
  }
  for (const branch of branches) {
    const segments = branch.split(/[\\/]+/).filter(Boolean);
    if (segments.some(isSensitiveOpenCodeSegment)) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': search pattern '${pat}' targets sensitive file name`,
        { tool, targetPath: pat, activeRoot, reason: "opencode_sensitive_blocked" }
      );
    }
    const idx = segments.findIndex((s) => {
      const lower = s.toLowerCase();
      return lower === ".opencode" || /^\.open[\*\?\[]/i.test(lower);
    });
    if (idx !== -1) {
      const sub = segments.slice(idx + 1);
      evaluateOpenCodeSubSegments(sub, {
        tool,
        targetPath: pat,
        activeRoot,
        isWriteTool,
      });
    }
  }
}

function isAbsolutePatternInsideAllowedRoots(pat, allowedRoots, { tool, isWriteTool, activeRoot }) {
  const branches = expandPatternBraces(pat);
  if (!branches || branches.length === 0) return false;
  for (const branch of branches) {
    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(branch)) return false;
    if (/^~(?:[\\/]|$)/.test(branch)) return false;
    if (!path.isAbsolute(branch)) return false;
    const inside = allowedRoots.some((r) => r && isPathInsideRoot(branch, r));
    if (!inside) return false;
    const segments = branch.split(/[\\/]+/).filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === ".opencode");
    if (idx !== -1) {
      evaluateOpenCodeSubSegments(segments.slice(idx + 1), {
        tool,
        targetPath: branch,
        activeRoot,
        isWriteTool,
      });
    }
  }
  return true;
}

function expandAllowedHomeRef(rawCand, homeDir = os.homedir()) {
  if (!rawCand || typeof rawCand !== "string" || !homeDir) return null;
  const trimmed = rawCand.trim().replace(/^['"`]|['"`]$/g, "");
  const m = trimmed.match(
    /^(?:~|\$\{HOME\}|\$HOME|\$env:(?:USERPROFILE|HOME)|%(?:USERPROFILE|HOME)%)[\\/]+(.+)$/i
  );
  if (!m || !m[1]) return null;
  const rest = m[1];
  if (/[*?[\]{}]/.test(rest)) return null;
  const segments = rest.split(/[\\/]+/).filter(Boolean);
  if (segments.length === 0 || segments.some((s) => s === "..")) return null;
  return normalizeFsPath(path.join(homeDir, ...segments));
}

function checkFactoryRuntimeAssetPolicy(
  resolvedTarget,
  { tool, activeRoot = "", isWriteTool = false, isSearchTool = false, configRoot = null, homeDir = os.homedir(), env = process.env, shellCmd = "" } = {}
) {
  if (!resolvedTarget) return null;

  const assetRelPaths = [
    path.join("workflow", "browser-qa.mjs"),
    path.join("lib", "workspace-snapshot.js"),
    path.join("lib", "verification-receipt.js"),
    path.join("lib", "status-footer.js"),
  ];
  const qaTargets = [];
  const configRootTargets = [];
  if (homeDir) {
    const homeCfg = path.join(homeDir, ".config", "opencode");
    configRootTargets.push(homeCfg);
    for (const rel of assetRelPaths) qaTargets.push(path.join(homeCfg, rel));
  }
  if (configRoot) {
    configRootTargets.push(configRoot);
    for (const rel of assetRelPaths) qaTargets.push(path.join(configRoot, rel));
  }

  const cmpTarget = cmpPath(resolvedTarget);
  if (qaTargets.some((q) => cmpPath(q) === cmpTarget)) {
    if (isWriteTool) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': factory runtime asset '${resolvedTarget}' is read-only`,
        { tool, targetPath: resolvedTarget, activeRoot, reason: "factory_asset_readonly" }
      );
    }
    if (tool === "shell" && shellCmd) {
      const isBrowserQa = /browser-qa\.mjs\b/i.test(String(shellCmd));
      const hasChainOrSubst = /(?:;|&&|\|\||\||`|\$\(|[\r\n])/.test(String(shellCmd));
      const hasRedir = /[><]/.test(String(shellCmd));
      if (hasChainOrSubst || (!isBrowserQa && hasRedir)) {
        throw new WorkspaceContainmentError(
          `Workspace containment blocked '${tool}': shell chaining/redirection disallowed on factory runtime asset`,
          { tool, targetPath: resolvedTarget, activeRoot, reason: "factory_asset_chaining_blocked" }
        );
      }
    }
    return { allowed: true, targetPath: resolvedTarget, scope: "factory_runtime_asset" };
  }

  if (
    tool === "shell" &&
    !isWriteTool &&
    !isSearchTool &&
    configRootTargets.some((cr) => cmpPath(cr) === cmpTarget) &&
    /status-footer\.js\b/i.test(String(shellCmd || "")) &&
    /--config-root\b/i.test(String(shellCmd || ""))
  ) {
    if (/(?:;|&&|\|\||\||[><`]|[\r\n]|\$\()/.test(String(shellCmd || ""))) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': shell chaining/redirection disallowed on factory runtime asset`,
        { tool, targetPath: resolvedTarget, activeRoot, reason: "factory_asset_chaining_blocked" }
      );
    }
    return { allowed: true, targetPath: resolvedTarget, scope: "factory_runtime_asset" };
  }

  const shellDirs = [];
  if (homeDir) {
    shellDirs.push(path.join(homeDir, ".local", "share", "opencode", "shell"));
  }
  if (env && env.XDG_DATA_HOME) {
    shellDirs.push(path.join(env.XDG_DATA_HOME, "opencode", "shell"));
  }

  if (
    shellDirs.some((sd) => cmpPath(sd) !== cmpTarget && isPathInsideRoot(resolvedTarget, sd)) &&
    /\.out$/i.test(resolvedTarget)
  ) {
    if (isWriteTool) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': shell output spillover '${resolvedTarget}' is read-only`,
        { tool, targetPath: resolvedTarget, activeRoot, reason: "opencode_shell_output_readonly" }
      );
    }
    if (isSearchTool) return null;
    return { allowed: true, targetPath: resolvedTarget, scope: "opencode_shell_output" };
  }

  const pwDirs = [];
  if (env && env.LOCALAPPDATA) {
    pwDirs.push(path.join(env.LOCALAPPDATA, "ms-playwright"));
  }
  if (homeDir) {
    pwDirs.push(
      path.join(homeDir, "AppData", "Local", "ms-playwright"),
      path.join(homeDir, ".cache", "ms-playwright"),
      path.join(homeDir, "Library", "Caches", "ms-playwright")
    );
  }
  if (pwDirs.some((pd) => cmpPath(pd) === cmpTarget)) {
    if (isWriteTool) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': Playwright cache directory '${resolvedTarget}' is read-only`,
        { tool, targetPath: resolvedTarget, activeRoot, reason: "playwright_browser_readonly" }
      );
    }
    if (isSearchTool) return null;
    return { allowed: true, targetPath: resolvedTarget, scope: "playwright_cache_dir" };
  }
  const pwBinName = path.basename(resolvedTarget);
  if (
    pwDirs.some((pd) => cmpPath(pd) !== cmpTarget && isPathInsideRoot(resolvedTarget, pd)) &&
    /^(?:chrome(?:\.exe)?|headless_shell(?:\.exe)?|msedge(?:\.exe)?|chromium|google chrome for testing)$/i.test(
      pwBinName
    )
  ) {
    if (isWriteTool) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': Playwright browser binary '${resolvedTarget}' is read-only`,
        { tool, targetPath: resolvedTarget, activeRoot, reason: "playwright_browser_readonly" }
      );
    }
    if (isSearchTool) return null;
    return { allowed: true, targetPath: resolvedTarget, scope: "playwright_browser_binary" };
  }

  return null;
}

function evaluateSingleTarget({
  tool,
  rawPath,
  resolvedTarget,
  pattern,
  isContentRegexTool = false,
  isSearchTool,
  isWriteTool,
  normLaunch,
  normWorkRoot,
  normActive,
  crossRepoAllowlist,
  tempDir,
  configRoot,
}) {
  const openCodeRes = checkOpenCodeTargetPolicy(resolvedTarget, {
    tool,
    normLaunch,
    normActive,
    isWriteTool,
  });
  if (openCodeRes) {
    if (
      openCodeRes.scope === "work_artifacts" &&
      patternHasParentEscape(pattern, { isContentRegex: isContentRegexTool })
    ) {
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': search pattern '${pattern}' traverses outside active workspace`,
        {
          tool,
          targetPath: pattern,
          activeRoot: normActive || normLaunch,
          reason: "pattern_traversal",
        }
      );
    }
    return openCodeRes;
  }

  if (!(normActive && isPathInsideRoot(resolvedTarget, normActive))) {
    const runtimeAssetRes = checkFactoryRuntimeAssetPolicy(resolvedTarget, {
      tool,
      activeRoot: normActive || normLaunch,
      isWriteTool,
      isSearchTool,
      configRoot,
    });
    if (runtimeAssetRes) {
      return runtimeAssetRes;
    }
  }

  if (
    tempDir &&
    isPathInsideRoot(resolvedTarget, tempDir) &&
    !patternHasParentEscape(pattern, { isContentRegex: isContentRegexTool })
  ) {
    return { allowed: true, targetPath: resolvedTarget, scope: "temp_sandbox" };
  }

  if (normActive) {
    if (isPathInsideRoot(resolvedTarget, normActive)) {
      return { allowed: true, targetPath: resolvedTarget, scope: "active_project" };
    }

    for (const allowEntry of crossRepoAllowlist || []) {
      if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
        if (isWriteTool && allowEntry.readOnly !== false) {
          throw new WorkspaceContainmentError(
            `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
            {
              tool,
              targetPath: resolvedTarget,
              activeRoot: normActive,
              reason: "cross_repo_readonly",
            }
          );
        }
        return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
      }
    }

    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': target '${resolvedTarget}' is outside active project root '${normActive}'`,
      {
        tool,
        targetPath: resolvedTarget,
        activeRoot: normActive,
        reason: "outside_active_root",
      }
    );
  }

  if (isMultiRepoParentDir(normLaunch)) {
    const workRoots = inspectWorkStateRoots(normLaunch);
    const ambiguousMsg =
      workRoots.length >= 2
        ? `Multiple active projects detected under '${normLaunch}' (${workRoots.map((w) => w.slug).join(", ")}); bind session/workSlug before running '${tool}'.`
        : `Multi-repo parent containment blocked unbounded '${tool}' on '${normLaunch}'. Target a specific project subdirectory or bind active project root.`;

    if (isSearchTool && (!rawPath || cmpPath(resolvedTarget) === cmpPath(normLaunch))) {
      throw new WorkspaceContainmentError(ambiguousMsg, {
        tool,
        targetPath: resolvedTarget,
        activeRoot: normLaunch,
        reason: workRoots.length >= 2 ? "ambiguous_multi_project" : "multi_repo_parent_unbounded_search",
      });
    }

    if (!isPathInsideRoot(resolvedTarget, normLaunch)) {
      for (const allowEntry of crossRepoAllowlist || []) {
        if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
          if (isWriteTool && allowEntry.readOnly !== false) {
            throw new WorkspaceContainmentError(
              `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
              {
                tool,
                targetPath: resolvedTarget,
                activeRoot: normLaunch,
                reason: "cross_repo_readonly",
              }
            );
          }
          return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
        }
      }
      throw new WorkspaceContainmentError(
        `Workspace containment blocked '${tool}': target '${resolvedTarget}' escapes multi-repo root '${normLaunch}'`,
        {
          tool,
          targetPath: resolvedTarget,
          activeRoot: normLaunch,
          reason: "outside_parent_root",
        }
      );
    }

    return { allowed: true, targetPath: resolvedTarget, scope: "unlocked_child_subdir" };
  }

  if (isPathInsideRoot(resolvedTarget, normLaunch)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "launch_project" };
  }

  for (const allowEntry of crossRepoAllowlist || []) {
    if (allowEntry && allowEntry.path && isPathInsideRoot(resolvedTarget, allowEntry.path)) {
      if (isWriteTool && allowEntry.readOnly !== false) {
        throw new WorkspaceContainmentError(
          `Workspace containment blocked '${tool}': '${resolvedTarget}' is read-only under cross-repo allowlist`,
          {
            tool,
            targetPath: resolvedTarget,
            activeRoot: normLaunch,
            reason: "cross_repo_readonly",
          }
        );
      }
      return { allowed: true, targetPath: resolvedTarget, scope: "cross_repo_allowlist" };
    }
  }

  throw new WorkspaceContainmentError(
    `Workspace containment blocked '${tool}': target '${resolvedTarget}' is outside workspace '${normLaunch}'`,
    {
      tool,
      targetPath: resolvedTarget,
      activeRoot: normLaunch,
      reason: "outside_launch_root",
    }
  );
}

export function evaluateWorkspaceAccess({
  toolName,
  input = {},
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
  configRoot = null,
} = {}) {
  const {
    tool,
    rawPaths,
    pattern,
    searchEntries,
    isContentRegexTool,
    isSearchTool,
    isWriteTool,
    suspiciousUnknownPath,
    missingPatchTarget,
  } = extractTargetInput(toolName, input);
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : normalizeFsPath(process.cwd());
  const normWorkRoot = normalizeFsPath(path.join(normLaunch, ".opencode", "work"));
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const effectiveBase = normActive || normLaunch;

  if (missingPatchTarget) {
    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': no target file paths could be extracted from patch input`,
      {
        tool,
        targetPath: "",
        activeRoot: effectiveBase,
        reason: "patch_missing_target",
      }
    );
  }

  if (suspiciousUnknownPath) {
    throw new WorkspaceContainmentError(
      `Workspace containment blocked '${tool}': unrecognized path parameter '${suspiciousUnknownPath}'`,
      {
        tool,
        targetPath: suspiciousUnknownPath,
        activeRoot: effectiveBase,
        reason: "unrecognized_path_parameter",
      }
    );
  }

  const allowedPatternRoots = [];
  if (normActive) allowedPatternRoots.push(normActive);
  else if (!isMultiRepoParentDir(normLaunch)) allowedPatternRoots.push(normLaunch);
  allowedPatternRoots.push(normWorkRoot);

  for (const patEntry of searchEntries) {
    const pat = patEntry.value;
    checkPatternOpenCodeAccess(pat, {
      tool,
      isWriteTool,
      activeRoot: effectiveBase,
    });
    if (isSearchTool && patternHasParentEscape(pat, { isContentRegex: patEntry.isContentRegex })) {
      const allowedFromPattern = isAbsolutePatternInsideAllowedRoots(pat, allowedPatternRoots, {
        tool,
        isWriteTool,
        activeRoot: effectiveBase,
      });
      if (!allowedFromPattern) {
        throw new WorkspaceContainmentError(
          `Workspace containment blocked '${tool}': search pattern '${pat}' traverses outside active workspace`,
          {
            tool,
            targetPath: pat,
            activeRoot: effectiveBase,
            reason: "pattern_traversal",
          }
        );
      }
    }
  }

  const targetsToEvaluate = rawPaths.length > 0 ? rawPaths : [null];
  let firstResult = null;
  const resolvedTargets = [];

  for (const candidateRaw of targetsToEvaluate) {
    const resolvedTarget = candidateRaw
      ? normalizeFsPath(path.isAbsolute(candidateRaw) ? candidateRaw : path.resolve(effectiveBase, candidateRaw))
      : effectiveBase;
    const res = evaluateSingleTarget({
      tool,
      rawPath: candidateRaw,
      resolvedTarget,
      pattern,
      isContentRegexTool,
      isSearchTool,
      isWriteTool,
      normLaunch,
      normWorkRoot,
      normActive,
      crossRepoAllowlist,
      tempDir,
      configRoot,
    });
    if (!firstResult) firstResult = res;
    resolvedTargets.push(res.targetPath);
  }

  return {
    ...firstResult,
    targetPaths: resolvedTargets,
  };
}

function getSiblingRepoDirs(launchDir, activeRoot) {
  const dirs = [];
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : null;
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const scanBase =
    normLaunch && isMultiRepoParentDir(normLaunch)
      ? normLaunch
      : normActive && isMultiRepoParentDir(path.dirname(normActive))
        ? path.dirname(normActive)
        : null;

  if (!scanBase || !fs.existsSync(scanBase)) return dirs;
  try {
    for (const ent of fs.readdirSync(scanBase, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      const full = normalizeFsPath(path.join(scanBase, ent.name));
      if (normActive && cmpPath(full) === cmpPath(normActive)) continue;
      if (hasAnyMarker(full)) {
        dirs.push({ name: ent.name, fullPath: full });
      }
    }
  } catch {}
  return dirs;
}

function collectQuotedLiterals(text, out, depth = 0) {
  if (!text || depth > 2) return;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch !== '"' && ch !== "'") {
      i++;
      continue;
    }
    const quote = ch;
    let j = i + 1;
    let closed = false;
    while (j < text.length) {
      const c = text[j];
      if (c === "\\" && j + 1 < text.length) {
        if (text[j + 1] === "\\" || (text[j + 1] === quote && depth > 0)) {
          j += 2;
          continue;
        }
        if (text[j + 1] === quote && quote === '"') {
          const rest = text.slice(j + 2);
          const hasMoreQuote = rest.includes('"');
          const looksLikePathEnd = /^[\s;|&><)]/.test(rest) || rest.length === 0;
          if (hasMoreQuote && !looksLikePathEnd) {
            j += 2;
            continue;
          }
        }
      }
      if (c === quote) {
        closed = true;
        break;
      }
      j++;
    }
    if (closed) {
      const inner = text.slice(i + 1, j);
      const trimmed = inner.trim();
      if (trimmed) {
        out.push(trimmed);
        if (/[\s(;'"`]/.test(inner)) {
          collectQuotedLiterals(inner, out, depth + 1);
        }
      }
      i = j + 1;
    } else {
      i++;
    }
  }
}

function isNullDeviceSink(raw) {
  const s = String(raw || "").trim().replace(/^['"`]|['"`]$/g, "");
  return /^(?:\/dev\/null|\\\\\.\\nul|nul|\$null)$/i.test(s);
}

function stripInlineJsRegexLiterals(text) {
  return String(text || "").replace(
    /((?:[=(,:!~?&|]|\breturn)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\r\n])*\]|[^/\\\r\n])+\/[dgimsuvy]+(?=\s*(?:[),;.\]}?:!&|\r\n]|$))/g,
    "$1 "
  );
}

function extractShellPathCandidates(command) {
  const candidates = [];
  const cmd = String(command || "");
  if (!cmd.trim()) return candidates;

  // 1. Capture balanced double- and single-quoted literals (plus nested literals inside inline scripts)
  collectQuotedLiterals(cmd, candidates, 0);

  // 2. Capture bare path-like tokens on a copy with non-file URLs and JS regex literals stripped
  const cmdForBare = stripInlineJsRegexLiterals(
    cmd.replace(/\b(?:https?|wss?|chrome|devtools):\/\/[^\s"'`;,|&)><`]+/gi, " ")
  );
  const bareTokenRe =
    /(?:^|[\s=,(;><|&`])((?:[A-Za-z]:[\\/][^\s"'`;,|&)><`]*)|(?:\\\\[^\s"'`;,|&)><`]+)|(?:\.\.(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:[\\/][a-zA-Z0-9._-][^\s"'`;,|&)><`]*)|(?:~(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:\$(?:\{?HOME\}?|env:(?:USERPROFILE|HOME|APPDATA|LOCALAPPDATA))\b[^\s"'`;,|&)><`]*)|(?:%(?:USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA)%[^\s"'`;,|&)><`]*)|(?:(?:\.[\\/]+)*\.opencode(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:[^\s"'`;,|&)><`]*\{[^\s"'`;|&)><`]*\}[^\s"'`;,|&)><`]*))/gi;
  for (const m of cmdForBare.matchAll(bareTokenRe)) {
    if (m[1] === "~" && m.index != null && cmdForBare[m.index] === "=") continue;
    // Skip simple HTML/XML closing tags such as </mermaid>, </div>, </h1> while keeping real `< /path` or `</dir/file>` redirections.
    if (
      /^\/[A-Za-z][A-Za-z0-9:_-]*$/.test(m[1]) &&
      m.index != null &&
      cmdForBare[m.index] === "<" &&
      cmdForBare[m.index + m[0].length] === ">"
    ) {
      continue;
    }
    candidates.push(m[1].trim());
  }

  return candidates;
}

function shellHasWriteIntent(cmd) {
  const withoutFdRedirects = String(cmd || "")
    .replace(/(?:^|[\s;|&])\d*>&\d+/g, " ")
    .replace(/(^|[^=<>])\d*>{1,2}\s*["']?(?:\/dev\/null|\\\\\.\\nul|nul|\$null)["']?(?=$|[\s;|&)])/gi, "$1 ");
  return (
    /(?:^|[^=])>{1,2}/.test(withoutFdRedirects) ||
    /\b(?:tee|mv|cp|rm|rmdir|del|erase|ren|rename|move|copy|touch|truncate|chmod|chown|install|dd|ln|unlink|mkdir)\b/i.test(cmd) ||
    /\bsed\s+-i/i.test(cmd) ||
    /\bperl\s+-[a-z]*i/i.test(cmd) ||
    /\b(?:Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i.test(cmd) ||
    /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|unlinkSync|unlink|renameSync|rename|copyFileSync|copyFile|rmSync|openSync|truncateSync)\b/.test(cmd) ||
    /\bopen\s*\([^)]*,\s*['"][wax+]/i.test(cmd)
  );
}

function shellTargetsCandidateForWrite(cmd, rawCand) {
  const text = String(cmd || "");
  if (!text.trim()) return false;
  if (isNullDeviceSink(rawCand)) return false;
  if (!shellHasWriteIntent(text)) return false;

  const candLower = String(rawCand || "").trim().toLowerCase();
  const isWinDriveRootless =
    process.platform === "win32" &&
    /^[\\/](?![\\/])/.test(candLower) &&
    !/^\/[a-z]\//i.test(candLower);
  const baseLower = candLower ? path.basename(candLower.replace(/[\\/]+$/, "")) : "";
  const segments = text.split(/(?:&&|\|\||;|\r?\n)+/);
  const matching = segments.filter((seg) => {
    const sl = seg.toLowerCase();
    if (isWinDriveRootless) {
      const esc = candLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[\\s"'=(>])${esc}(?:$|[\\s"')\\\`,;|&<>])`).test(sl);
    }
    return (candLower && sl.includes(candLower)) || (baseLower && sl.includes(baseLower));
  });
  if (isWinDriveRootless && matching.length === 0) return false;
  const toInspect = matching.length > 0 ? matching : [text];

  for (const seg of toInspect) {
    const segNoFd = seg.replace(/(?:^|[\s;|&])\d*>&\d+/g, " ");
    if (
      /\b(?:tee|mv|cp|rm|rmdir|del|erase|ren|rename|move|copy|touch|truncate|chmod|chown|install|dd|ln|unlink|mkdir)\b/i.test(seg) ||
      /\bsed\s+-i/i.test(seg) ||
      /\bperl\s+-[a-z]*i/i.test(seg) ||
      /\b(?:Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i.test(seg) ||
      /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|unlinkSync|unlink|renameSync|rename|copyFileSync|copyFile|rmSync|openSync|truncateSync)\b/.test(seg) ||
      /\bopen\s*\([^)]*,\s*['"][wax+]/i.test(seg)
    ) {
      return true;
    }
    for (const m of segNoFd.matchAll(/>{1,2}\s*["']?([^\s"'`;,|&]+)/g)) {
      if (isNullDeviceSink(m[1])) continue;
      const redirTarget = m[1].toLowerCase();
      if (
        isWinDriveRootless
          ? redirTarget === candLower || redirTarget.endsWith(candLower)
          : (candLower && (redirTarget === candLower || redirTarget.includes(candLower))) ||
            (baseLower && redirTarget.endsWith(baseLower))
      ) {
        return true;
      }
    }
  }
  return false;
}

function isHomeOrEnvReference(cand) {
  if (/^~(?:[\\/]|$)/.test(cand)) return true;
  if (/^\$(?:\{?HOME\}?|env:(?:USERPROFILE|HOME|APPDATA|LOCALAPPDATA))\b/i.test(cand)) return true;
  if (/^%(?:USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA)%/i.test(cand)) return true;
  return false;
}

function validateShellOpenCodeRef(rawRef, { normLaunch, normActive, effectiveBase, isWrite }) {
  const cleaned = String(rawRef || "").trim().replace(/^['"`]|['"`]$/g, "");
  if (!cleaned) return;

  if (/[*?[\]]/.test(cleaned)) {
    const segments = cleaned.split(/[\\/]+/).filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === ".opencode");
    if (idx !== -1) {
      evaluateOpenCodeSubSegments(segments.slice(idx + 1), {
        tool: "shell",
        targetPath: cleaned,
        activeRoot: effectiveBase,
        isWriteTool: isWrite,
      });
    }
    return;
  }

  const baseForRel =
    /^(?:\.[\\/]+)*\.opencode(?:[\\/]|$)/i.test(cleaned) && normActive && cmpPath(normActive) !== cmpPath(normLaunch)
      ? normActive
      : effectiveBase;
  const resolved = path.isAbsolute(cleaned)
    ? normalizeFsPath(cleaned)
    : normalizeFsPath(path.resolve(baseForRel, cleaned));

  const res = checkOpenCodeTargetPolicy(resolved, {
    tool: "shell",
    normLaunch,
    normActive,
    isWriteTool: isWrite,
  });
  if (!res) {
    const segments = cleaned.split(/[\\/]+/).filter(Boolean);
    const idx = segments.findIndex((s) => s.toLowerCase() === ".opencode");
    if (idx !== -1) {
      evaluateOpenCodeSubSegments(segments.slice(idx + 1), {
        tool: "shell",
        targetPath: resolved,
        activeRoot: effectiveBase,
        isWriteTool: isWrite,
      });
    }
  }
}

function isWindowsInlineRegexToken(tok) {
  if (process.platform !== "win32" || typeof tok !== "string") return false;
  if (tok.length > 160 || tok.includes("..")) return false;
  if (!tok.startsWith("/") || tok.startsWith("//")) return false;
  if (/^\/[a-zA-Z]\//.test(tok)) return false; // Never bypass MSYS drive paths (/d/...)
  if (!/^\/[^\s]+\/[gimsuy]*$/.test(tok)) return false;
  if (fs.existsSync(tok)) return false;
  const firstSeg = tok.slice(1).split(/[\\/]+/)[0];
  if (firstSeg && /^[a-zA-Z0-9._-]+$/.test(firstSeg)) {
    const sysRoot = process.env.SystemDrive ? `${process.env.SystemDrive}\\` : "C:\\";
    if (fs.existsSync(path.join(sysRoot, firstSeg))) return false;
  }
  return true;
}

export function evaluateShellWorkspaceAccess({
  command,
  workdir = null,
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
  configRoot = null,
} = {}) {
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : normalizeFsPath(process.cwd());
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const normWorkRoot = normalizeFsPath(path.join(normLaunch, ".opencode", "work"));
  const effectiveBase = normActive || normLaunch;

  if (workdir) {
    evaluateWorkspaceAccess({
      toolName: "read",
      input: { path: workdir },
      launchDir: normLaunch,
      activeRoot: normActive,
      crossRepoAllowlist,
      tempDir,
      configRoot,
    });
  }

  const cmd = String(command || "");
  if (!cmd.trim()) {
    return { allowed: true, scope: "empty_command" };
  }

  const isWrite = shellHasWriteIntent(cmd);
  const siblings = getSiblingRepoDirs(normLaunch, normActive);
  const candidates = extractShellPathCandidates(cmd);
  const isMultilineOrBlockComment = (s) => typeof s === "string" && (/[\r\n]/.test(s) || /^\/\*/.test(s));

  for (const m of cmd.matchAll(/(?:[^\s"'`;,|&)><`(]*\.opencode(?:[\\/][^\s"'`;,|&)><`)]*)?)/gi)) {
    if (m[0]) candidates.push(m[0].trim());
  }

  const isAllowedResolvedPath = (normPath, rawCand = "") => {
    const openCodeCheck = checkOpenCodeTargetPolicy(normPath, {
      tool: "shell",
      normLaunch,
      normActive,
      isWriteTool: isWrite,
    });
    if (openCodeCheck) return true;
    const runtimeAssetCheck = checkFactoryRuntimeAssetPolicy(normPath, {
      tool: "shell",
      activeRoot: effectiveBase,
      isWriteTool: shellTargetsCandidateForWrite(cmd, rawCand || normPath),
      configRoot,
      shellCmd: cmd,
    });
    if (runtimeAssetCheck) return true;
    return (
      (normActive && isPathInsideRoot(normPath, normActive)) ||
      (!normActive && !isMultiRepoParentDir(normLaunch) && isPathInsideRoot(normPath, normLaunch)) ||
      isPathInsideRoot(normPath, normWorkRoot) ||
      (tempDir && isPathInsideRoot(normPath, tempDir)) ||
      (crossRepoAllowlist || []).some((e) => e && e.path && isPathInsideRoot(normPath, e.path))
    );
  };

  for (const rawCand of candidates) {
    if (!rawCand) continue;
    if (isNullDeviceSink(rawCand)) continue;

    // Skip non-file URIs and Windows slash switches like /F /PID /s
    if (/^(?:https?|wss?|chrome|devtools):\/\//i.test(rawCand)) continue;
    if (/^\/[a-zA-Z]{1,6}$/.test(rawCand) && !fs.existsSync(rawCand)) continue;

    // Allow read-only factory runtime assets referenced via $HOME / ~ / %USERPROFILE%; block all other home/profile traversal
    if (isHomeOrEnvReference(rawCand)) {
      const expandedHome = expandAllowedHomeRef(rawCand);
      if (expandedHome) {
        const assetRes = checkFactoryRuntimeAssetPolicy(expandedHome, {
          tool: "shell",
          activeRoot: effectiveBase,
          isWriteTool: shellTargetsCandidateForWrite(cmd, rawCand),
          configRoot,
          shellCmd: cmd,
        });
        if (assetRes) continue;
      }
      throw new WorkspaceContainmentError(
        `Shell workspace containment blocked home/profile path reference '${rawCand}'`,
        {
          tool: "shell",
          targetPath: rawCand,
          activeRoot: effectiveBase,
          reason: "shell_home_traversal",
        }
      );
    }

    // Check brace-expanded path expressions in shell (skip benign code blocks/CSS comments without path escapes/.opencode)
    if (!isMultilineOrBlockComment(rawCand) && (rawCand.includes("{") || rawCand.includes("}"))) {
      const expanded = expandPatternBraces(rawCand);
      if (!expanded) {
        if (rawCand.includes("..") || /\.opencode/i.test(rawCand)) {
          throw new WorkspaceContainmentError(
            `Shell workspace containment blocked malformed brace path '${rawCand}'`,
            {
              tool: "shell",
              targetPath: rawCand,
              activeRoot: effectiveBase,
              reason: "shell_parent_traversal",
            }
          );
        }
      } else if (expanded.length > 1 || (rawCand.includes("{") && rawCand.includes("}"))) {
        for (const branch of expanded) {
          if (isHomeOrEnvReference(branch)) {
            throw new WorkspaceContainmentError(
              `Shell workspace containment blocked home path in brace expression '${rawCand}'`,
              { tool: "shell", targetPath: branch, activeRoot: effectiveBase, reason: "shell_home_traversal" }
            );
          }
          if (/\.opencode/i.test(branch)) {
            validateShellOpenCodeRef(branch, { normLaunch, normActive, effectiveBase, isWrite });
          }
          if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(branch)) {
            const resolvedBr = normalizeFsPath(path.resolve(effectiveBase, branch));
            if (!isAllowedResolvedPath(resolvedBr, branch)) {
              throw new WorkspaceContainmentError(
                `Shell workspace containment blocked brace parent traversal '${rawCand}' -> '${resolvedBr}'`,
                { tool: "shell", targetPath: resolvedBr, activeRoot: effectiveBase, reason: "shell_parent_traversal" }
              );
            }
          }
          if (
            !isMultilineOrBlockComment(branch) &&
            !isWindowsInlineRegexToken(branch) &&
            !(process.platform === "win32" && branch.startsWith("/") && /[:"<>|?*();,=]/.test(branch)) &&
            path.isAbsolute(branch)
          ) {
            const normBr = normalizeFsPath(branch);
            if (!isAllowedResolvedPath(normBr, branch)) {
              throw new WorkspaceContainmentError(
                `Shell workspace containment blocked brace absolute path '${normBr}'`,
                { tool: "shell", targetPath: normBr, activeRoot: effectiveBase, reason: "shell_outside_active_root" }
              );
            }
          }
        }
      }
    }

    // Enforce strict .opencode access policy
    if (/(?:^|[\\/]|["'])\.opencode(?:[\\/]|$|["']|\*|\{)/i.test(rawCand) || /\.opencode(?:[\\/]|$)/i.test(rawCand)) {
      validateShellOpenCodeRef(rawCand, { normLaunch, normActive, effectiveBase, isWrite });
    }

    // Check explicit sibling repo name in path segment when embedded inside code or shell args
    const lowerCand = rawCand.replace(/\\/g, "/").toLowerCase();
    for (const sib of siblings) {
      const sibLower = sib.name.toLowerCase();
      if (
        lowerCand === sibLower ||
        lowerCand.startsWith(`../${sibLower}`) ||
        lowerCand.startsWith(`${sibLower}/`) ||
        lowerCand.includes(`/${sibLower}/`) ||
        lowerCand.endsWith(`/${sibLower}`)
      ) {
        const resolvedSibTarget = path.isAbsolute(rawCand)
          ? normalizeFsPath(rawCand)
          : rawCand.startsWith("..")
            ? normalizeFsPath(path.resolve(effectiveBase, rawCand))
            : sib.fullPath;
        const allowedByCross = (crossRepoAllowlist || []).some(
          (e) => e && e.path && isPathInsideRoot(resolvedSibTarget, e.path)
        );
        if (!allowedByCross) {
          throw new WorkspaceContainmentError(
            `Shell workspace containment blocked access to sibling repository '${sib.name}' in command`,
            {
              tool: "shell",
              targetPath: resolvedSibTarget,
              activeRoot: effectiveBase,
              reason: "shell_sibling_traversal",
            }
          );
        }
      }
    }

    // Check relative parent escapes (e.g. `../secret.js`, `cd ..`, `open('../other')`)
    const candNoRegex = stripInlineJsRegexLiterals(rawCand);
    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(candNoRegex)) {
      const resolvedEsc = normalizeFsPath(path.resolve(effectiveBase, rawCand));
      if (!isAllowedResolvedPath(resolvedEsc, rawCand)) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked parent traversal '${rawCand}' -> '${resolvedEsc}' outside active root '${effectiveBase}'`,
          {
            tool: "shell",
            targetPath: resolvedEsc,
            activeRoot: effectiveBase,
            reason: "shell_parent_traversal",
          }
        );
      }
    }

    // Windows-specific absolute-path & inline-escape disambiguation (keeps Linux/macOS POSIX rules strict)
    if (process.platform === "win32") {
      // Skip inline string escapes that look like drive letters (e.g. `s:\n` from "sections:\n")
      if (/^[A-Za-z]:\\(?:n|r|t|r\\n|0|"|'|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})$/.test(rawCand) && !fs.existsSync(rawCand)) {
        continue;
      }
      // Translate MSYS/Git-Bash drive paths (/d/Projects/foo -> D:\Projects\foo) before checking
      const msysMatch = rawCand.match(/^\/([a-zA-Z])\/(.+)$/);
      if (msysMatch) {
        const winCand = normalizeFsPath(`${msysMatch[1].toUpperCase()}:\\${msysMatch[2].replace(/\//g, "\\")}`);
        if (!isAllowedResolvedPath(winCand, rawCand)) {
          throw new WorkspaceContainmentError(
            `Shell workspace containment blocked MSYS path '${rawCand}' ('${winCand}') outside active root '${effectiveBase}'`,
            {
              tool: "shell",
              targetPath: winCand,
              activeRoot: effectiveBase,
              reason: "shell_outside_active_root",
            }
          );
        }
        continue;
      }
      // Skip ONLY genuine short double-backslash escapes (e.g. `\\n`, `\\t`, `\\s`) when not targeted for write
      if (
        /^\\\\(?:n|r|t|0|s|d|w|b|S|D|W|B|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|"|'|\\)$/.test(rawCand) &&
        !shellTargetsCandidateForWrite(cmd, rawCand) &&
        !fs.existsSync(rawCand)
      ) {
        continue;
      }
      // Disambiguate drive-rootless leading `/` or `\` tokens (web routes, regex literals, escape sequences vs real rooted dirs)
      if (/^[\\/]/.test(rawCand) && !rawCand.startsWith("\\\\")) {
        if (/^\/+$/.test(rawCand) || rawCand === "\\") continue;
        if (isWindowsInlineRegexToken(rawCand)) continue;
        if (
          rawCand.startsWith("\\") &&
          (/^\\(?:(?:n|r|t|0|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|s|d|w|b|S|D|W|B)(?![a-zA-Z0-9_])|"|'|\.|\\)/.test(rawCand) ||
            /["<>|*?();,=:]/.test(rawCand))
        ) {
          continue;
        }
        if (rawCand.startsWith("/") && /[:"<>|?*();,=]/.test(rawCand)) {
          continue;
        }
        const isInputRedir =
          rawCand.length <= 260 &&
          new RegExp(`<\\s*["']?${rawCand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(cmd);
        if (!shellTargetsCandidateForWrite(cmd, rawCand) && !isInputRedir) {
          const relPart = rawCand.replace(/^[\\/]+/, "");
          if (!relPart) continue;
          const firstSeg = relPart.split(/[\\/]+/)[0];
          const rootsToCheck = Array.from(
            new Set(
              [
                path.parse(effectiveBase).root,
                path.parse(process.cwd()).root,
                process.env.SystemDrive ? `${process.env.SystemDrive}\\` : null,
                os.homedir() ? path.parse(normalizeFsPath(os.homedir())).root : null,
              ].filter(Boolean)
            )
          );
          const existsOnDriveRoot = rootsToCheck.some(
            (rt) =>
              fs.existsSync(path.join(rt, relPart)) ||
              (Boolean(firstSeg) && fs.existsSync(path.join(rt, firstSeg)))
          );
          if (!existsOnDriveRoot) continue;
        }
      }
    }

    // Check absolute paths explicitly referencing files outside activeRoot (skip multiline CSS/JS literals & block comments)
    if (!isMultilineOrBlockComment(rawCand) && path.isAbsolute(rawCand)) {
      const normAbs = normalizeFsPath(rawCand);
      if (!isAllowedResolvedPath(normAbs, rawCand)) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked absolute path '${normAbs}' outside active root '${effectiveBase}'`,
          {
            tool: "shell",
            targetPath: normAbs,
            activeRoot: effectiveBase,
            reason: "shell_outside_active_root",
          }
        );
      }
    }
  }

  // Also scan bare command tokens for unquoted sibling references (e.g. `find midad-agency -name ...`, `grep -r x ../midad-agency`)
  for (const sib of siblings) {
    const escapedSib = sib.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const bareSibRe = new RegExp(`(?:^|[\\s/"'\\\\=])${escapedSib}(?:$|[\\s/"'\\\\])`, "i");
    if (bareSibRe.test(cmd)) {
      const allowedByCross = (crossRepoAllowlist || []).some(
        (e) => e && e.path && isPathInsideRoot(e.path, sib.fullPath)
      );
      if (!allowedByCross) {
        throw new WorkspaceContainmentError(
          `Shell workspace containment blocked sibling repository reference '${sib.name}' in command`,
          {
            tool: "shell",
            targetPath: sib.fullPath,
            activeRoot: effectiveBase,
            reason: "shell_sibling_reference",
          }
        );
      }
    }
  }

  // If still unlocked inside a multi-repo parent, reject recursive discovery commands on the parent dir
  if (!normActive && isMultiRepoParentDir(normLaunch)) {
    const isRecursiveSearch =
      /\b(?:grep|rg|ag|fd|find)\b/i.test(cmd) ||
      /\bGet-ChildItem\b[^\r\n]*-Recurse\b/i.test(cmd) ||
      /\bdir\s+[^\r\n]*\/s\b/i.test(cmd) ||
      /\bls\s+-[a-zA-Z]*R\b/.test(cmd);

    if (isRecursiveSearch) {
      throw new WorkspaceContainmentError(
        `Shell containment blocked recursive search command inside multi-repo parent '${normLaunch}' without an active project root.`,
        {
          tool: "shell",
          targetPath: normLaunch,
          activeRoot: normLaunch,
          reason: "shell_unbounded_multi_repo_search",
        }
      );
    }
  }

  return { allowed: true, scope: normActive ? "shell_active_project" : "shell_launch_project" };
}

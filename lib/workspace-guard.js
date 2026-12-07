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

export function normalizeFsPath(p) {
  if (!p || typeof p !== "string") return "";
  let resolved = path.resolve(p);
  try {
    if (fs.existsSync(resolved)) {
      resolved = fs.realpathSync(resolved);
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
        resolved = path.join(fs.realpathSync(cur), ...parts);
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
    const m = txt.match(
      /^\s*[-*]?\s*(?:\*\*)?(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Target\s+Directory)(?:\*\*)?\s*:\s*(.+)$/im
    );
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

  if (String(toolName || "").toLowerCase() === "subagent" && typeof obj.prompt === "string") {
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
      const rawMatched = rm[1];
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
  const searchPatterns = [];
  if (pattern) searchPatterns.push(pattern);
  for (const pKey of ["glob", "include", "includes"]) {
    const val = obj[pKey];
    if (typeof val === "string" && val) {
      searchPatterns.push(val);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === "string" && item) searchPatterns.push(item);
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

function branchHasEscape(branch) {
  if (!branch) return false;
  return (
    /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(branch) ||
    path.isAbsolute(branch) ||
    /^[A-Za-z]:/.test(branch) ||
    /^~(?:[\\/]|$)/.test(branch)
  );
}

export function patternHasParentEscape(pattern) {
  if (!pattern) return false;
  const branches = expandPatternBraces(pattern);
  if (!branches) return true;
  return branches.some(branchHasEscape);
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

function evaluateSingleTarget({
  tool,
  rawPath,
  resolvedTarget,
  pattern,
  isSearchTool,
  isWriteTool,
  normLaunch,
  normWorkRoot,
  normActive,
  crossRepoAllowlist,
  tempDir,
}) {
  const openCodeRes = checkOpenCodeTargetPolicy(resolvedTarget, {
    tool,
    normLaunch,
    normActive,
    isWriteTool,
  });
  if (openCodeRes) {
    if (openCodeRes.scope === "work_artifacts" && patternHasParentEscape(pattern)) {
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

  if (tempDir && isPathInsideRoot(resolvedTarget, tempDir) && !patternHasParentEscape(pattern)) {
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
} = {}) {
  const {
    tool,
    rawPaths,
    pattern,
    searchPatterns,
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

  for (const pat of searchPatterns) {
    checkPatternOpenCodeAccess(pat, {
      tool,
      isWriteTool,
      activeRoot: effectiveBase,
    });
    if (isSearchTool && patternHasParentEscape(pat)) {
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
      isSearchTool,
      isWriteTool,
      normLaunch,
      normWorkRoot,
      normActive,
      crossRepoAllowlist,
      tempDir,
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

function extractShellPathCandidates(command) {
  const candidates = [];
  const cmd = String(command || "");
  if (!cmd.trim()) return candidates;

  // 1. Capture double- and single-quoted string literals separately so nested quotes are preserved
  for (const m of cmd.matchAll(/"([^"\r\n]+)"/g)) {
    candidates.push(m[1].trim());
  }
  for (const m of cmd.matchAll(/'([^'\r\n]+)'/g)) {
    candidates.push(m[1].trim());
  }

  // 2. Capture bare path-like tokens (Windows drives, UNC, POSIX absolute, .., ~, home env vars, .opencode, braces)
  const bareTokenRe =
    /(?:^|[\s=,(;><|&`])((?:[A-Za-z]:[\\/][^\s"'`;,|&)><`]*)|(?:\\\\[^\s"'`;,|&)><`]+)|(?:\.\.(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:\/[a-zA-Z0-9._-][^\s"'`;,|&)><`]*)|(?:~(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:\$(?:\{?HOME\}?|env:(?:USERPROFILE|HOME|APPDATA|LOCALAPPDATA))\b[^\s"'`;,|&)><`]*)|(?:%(?:USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA)%[^\s"'`;,|&)><`]*)|(?:(?:\.[\\/]+)*\.opencode(?:[\\/][^\s"'`;,|&)><`]*)?)|(?:[^\s"'`;,|&)><`]*\{[^\s"'`;|&)><`]*\}[^\s"'`;,|&)><`]*))/gi;
  for (const m of cmd.matchAll(bareTokenRe)) {
    if (m[1] === "~" && m.index != null && cmd[m.index] === "=") continue;
    candidates.push(m[1].trim());
  }

  return candidates;
}

function shellHasWriteIntent(cmd) {
  return (
    /(?:^|[^=])>{1,2}/.test(cmd) ||
    /\b(?:tee|mv|cp|rm|rmdir|del|erase|ren|rename|move|copy|touch|truncate|chmod|chown|install|dd|ln|unlink|mkdir)\b/i.test(cmd) ||
    /\bsed\s+-i/i.test(cmd) ||
    /\bperl\s+-[a-z]*i/i.test(cmd) ||
    /\b(?:Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\b/i.test(cmd) ||
    /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|createWriteStream|unlinkSync|unlink|renameSync|rename|copyFileSync|copyFile|rmSync|openSync|truncateSync)\b/.test(cmd) ||
    /\bopen\s*\([^)]*,\s*['"][wax+]/i.test(cmd)
  );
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

export function evaluateShellWorkspaceAccess({
  command,
  workdir = null,
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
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
    });
  }

  const cmd = String(command || "");
  if (!cmd.trim()) {
    return { allowed: true, scope: "empty_command" };
  }

  const isWrite = shellHasWriteIntent(cmd);
  const siblings = getSiblingRepoDirs(normLaunch, normActive);
  const candidates = extractShellPathCandidates(cmd);

  for (const m of cmd.matchAll(/(?:[^\s"'`;,|&)><`(]*\.opencode(?:[\\/][^\s"'`;,|&)><`)]*)?)/gi)) {
    if (m[0]) candidates.push(m[0].trim());
  }

  const isAllowedResolvedPath = (normPath) => {
    const openCodeCheck = checkOpenCodeTargetPolicy(normPath, {
      tool: "shell",
      normLaunch,
      normActive,
      isWriteTool: isWrite,
    });
    if (openCodeCheck) return true;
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

    // Skip URLs (http://, https://) and Windows slash switches like /F /PID /s
    if (/^https?:\/\//i.test(rawCand)) continue;
    if (/^\/[a-zA-Z]{1,6}$/.test(rawCand) && !fs.existsSync(rawCand)) continue;

    // Block home (~) and home env-var ($HOME, %USERPROFILE%, $env:USERPROFILE) traversal
    if (isHomeOrEnvReference(rawCand)) {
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

    // Check brace-expanded path expressions in shell (skip benign code blocks without path escapes/.opencode)
    if (rawCand.includes("{") || rawCand.includes("}")) {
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
            if (!isAllowedResolvedPath(resolvedBr)) {
              throw new WorkspaceContainmentError(
                `Shell workspace containment blocked brace parent traversal '${rawCand}' -> '${resolvedBr}'`,
                { tool: "shell", targetPath: resolvedBr, activeRoot: effectiveBase, reason: "shell_parent_traversal" }
              );
            }
          }
          if (path.isAbsolute(branch)) {
            const normBr = normalizeFsPath(branch);
            if (!isAllowedResolvedPath(normBr)) {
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
    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(rawCand)) {
      const resolvedEsc = normalizeFsPath(path.resolve(effectiveBase, rawCand));
      if (!isAllowedResolvedPath(resolvedEsc)) {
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

    // Check absolute paths explicitly referencing files outside activeRoot
    if (path.isAbsolute(rawCand)) {
      const normAbs = normalizeFsPath(rawCand);
      if (!isAllowedResolvedPath(normAbs)) {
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

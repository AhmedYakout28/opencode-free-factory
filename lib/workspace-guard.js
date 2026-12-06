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
      // Canonicalize nearest existing ancestor to normalize Windows 8.3 short paths or symlinks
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
    // Fallback to path.resolve result if realpath fails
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

function isUserHomeRoot(dirPath) {
  const home = os.homedir();
  return Boolean(home && cmpPath(dirPath) === cmpPath(home));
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
      } catch {
        // Ignore malformed optional allowlist file cleanly
      }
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

export function resolveActiveProjectRoot({ launchDir, explicitRoot = null, env = process.env } = {}) {
  const resolveRel = (raw) => {
    if (!raw || typeof raw !== "string" || !raw.trim()) return null;
    const cleaned = raw.trim().replace(/^['"`]|['"`]$/g, "");
    if (!cleaned) return null;
    const base = launchDir || process.cwd();
    return normalizeFsPath(path.isAbsolute(cleaned) ? cleaned : path.resolve(base, cleaned));
  };

  if (explicitRoot) return resolveRel(explicitRoot);
  if (env && env.OPENCODE_ACTIVE_PROJECT_ROOT) return resolveRel(env.OPENCODE_ACTIVE_PROJECT_ROOT);
  if (!launchDir) return null;

  const normLaunch = normalizeFsPath(launchDir);

  // 1. Explicit workspace-scope.json written by maestro or operator
  const scopeFile = path.join(normLaunch, ".opencode", "workspace-scope.json");
  if (fs.existsSync(scopeFile)) {
    try {
      const scope = JSON.parse(fs.readFileSync(scopeFile, "utf8"));
      if (scope && typeof scope.activeProjectRoot === "string" && scope.activeProjectRoot.trim()) {
        return resolveRel(scope.activeProjectRoot);
      }
    } catch {}
  }

  // 2. Latest .opencode/work/<slug>/STATE.md declaring Deliverable Root / Project Root / Target Dir
  const workRoot = path.join(normLaunch, ".opencode", "work");
  if (fs.existsSync(workRoot)) {
    try {
      const slugs = fs
        .readdirSync(workRoot, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => {
          const stPath = path.join(workRoot, d.name, "STATE.md");
          const exists = fs.existsSync(stPath);
          const mtimeMs = exists ? fs.statSync(stPath).mtimeMs : 0;
          return { stPath, exists, mtimeMs };
        })
        .filter((x) => x.exists)
        .sort((a, b) => b.mtimeMs - a.mtimeMs);

      for (const item of slugs) {
        const txt = fs.readFileSync(item.stPath, "utf8");
        const m = txt.match(
          /^\s*[-*]?\s*(?:\*\*)?(?:Deliverable\s+Root|Project\s+Root|Target\s+Root|Target\s+Directory)(?:\*\*)?\s*:\s*(.+)$/im
        );
        if (m && m[1]) {
          const parsed = resolveRel(m[1]);
          if (parsed) return parsed;
        }
      }
    } catch {}
  }

  // 3. If launched inside a multi-repo parent or home root without lock yet, leave unresolved (strictly guarded)
  if (isMultiRepoParentDir(normLaunch)) {
    return null;
  }

  return normLaunch;
}

function extractTargetInput(toolName, input = {}) {
  const tool = String(toolName || "").trim().toLowerCase();
  const obj = input && typeof input === "object" ? input : {};
  const rawPath =
    obj.path ||
    obj.filePath ||
    obj.file ||
    obj.directory ||
    obj.dir ||
    obj.cwd ||
    obj.targetPath ||
    null;
  const pattern = typeof obj.pattern === "string" ? obj.pattern : "";
  const isSearchTool = tool === "grep" || tool === "glob" || tool === "find_by_name" || tool === "grep_search";
  const isWriteTool = tool === "write" || tool === "edit" || tool === "write_file" || tool === "edit_file";
  return { tool, rawPath, pattern, isSearchTool, isWriteTool };
}

function patternHasParentEscape(pattern) {
  if (!pattern) return false;
  return /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(pattern) || path.isAbsolute(pattern);
}

export function evaluateWorkspaceAccess({
  toolName,
  input = {},
  launchDir,
  activeRoot = null,
  crossRepoAllowlist = [],
  tempDir = path.join(os.tmpdir(), "opencode"),
} = {}) {
  const { tool, rawPath, pattern, isSearchTool, isWriteTool } = extractTargetInput(toolName, input);
  const normLaunch = launchDir ? normalizeFsPath(launchDir) : normalizeFsPath(process.cwd());
  const normWorkRoot = normalizeFsPath(path.join(normLaunch, ".opencode", "work"));
  const normOpenCodeMeta = normalizeFsPath(path.join(normLaunch, ".opencode"));
  const normActive = activeRoot ? normalizeFsPath(activeRoot) : null;
  const effectiveBase = normActive || normLaunch;

  const resolvedTarget = rawPath
    ? normalizeFsPath(path.isAbsolute(rawPath) ? rawPath : path.resolve(effectiveBase, rawPath))
    : effectiveBase;

  // Always allow .opencode/work/** artifacts under launchDir
  if (isPathInsideRoot(resolvedTarget, normWorkRoot) && !patternHasParentEscape(pattern)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "work_artifacts" };
  }

  // Allow reading .opencode/workspace-scope.json & workspace-allowlist.json metadata under launchDir
  if (!isWriteTool && !isSearchTool && isPathInsideRoot(resolvedTarget, normOpenCodeMeta)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "opencode_meta" };
  }

  // Allow scoped temp helper folder inside OS temp when explicitly targeted (not search over parent)
  if (tempDir && isPathInsideRoot(resolvedTarget, tempDir) && !patternHasParentEscape(pattern)) {
    return { allowed: true, targetPath: resolvedTarget, scope: "temp_sandbox" };
  }

  // Block path-escaping glob/grep patterns (e.g. ../sibling/** or absolute pattern outside root)
  if (isSearchTool && patternHasParentEscape(pattern)) {
    const allowedFromPattern =
      path.isAbsolute(pattern) &&
      ((normActive && isPathInsideRoot(pattern, normActive)) || isPathInsideRoot(pattern, normWorkRoot));
    if (!allowedFromPattern) {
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
  }

  // Case 1: Locked activeRoot exists -> strict boundary inside activeRoot or explicit allowlist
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

  // Case 2: Multi-repo parent launch with no activeRoot locked yet
  if (isMultiRepoParentDir(normLaunch)) {
    if (isSearchTool && (!rawPath || cmpPath(resolvedTarget) === cmpPath(normLaunch))) {
      throw new WorkspaceContainmentError(
        `Multi-repo parent containment blocked unbounded '${tool}' on '${normLaunch}'. Target a specific project subdirectory or declare Deliverable Root in .opencode/work/<slug>/STATE.md.`,
        {
          tool,
          targetPath: resolvedTarget,
          activeRoot: normLaunch,
          reason: "multi_repo_parent_unbounded_search",
        }
      );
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

  // Case 3: Standard single-project launch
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

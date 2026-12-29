// Zero-dependency Safe File Snapshot Rollback (v2.6.1).
// Resolves git toplevel cleanly, handles staged edits, new commits, `git mv`, `git rm`,
// subdirectory repoDir, and preflight blob verification before mutating anything.
// Never uses `git worktree` or `git clean -fd`, protecting `node_modules/`, `.opencode/work/`,
// baseline untracked files, pre-existing dirty files, and NTFS junctions/symlinks.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PROTECTED_TOP_DIRS = new Set([".git", "node_modules"]);
const PROTECTED_PREFIXES = [".git/", "node_modules/", ".opencode/work/"];

function normalizeRel(relPath) {
  return String(relPath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function isProtectedPath(relNorm) {
  const low = relNorm.toLowerCase();
  if (PROTECTED_TOP_DIRS.has(low)) return true;
  if (low === ".opencode/work") return true;
  return PROTECTED_PREFIXES.some((p) => low.startsWith(p));
}

function assertInsideRepo(repoTop, absTarget) {
  const base = path.resolve(repoTop);
  const resolved = path.resolve(absTarget);
  const basePrefix = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
  const inside =
    process.platform === "win32"
      ? resolved.toLowerCase().startsWith(basePrefix.toLowerCase())
      : resolved.startsWith(basePrefix);
  if (!inside) {
    throw new Error(`Refusing to touch path outside repository root: ${absTarget}`);
  }
  return resolved;
}

/** Return true if any existing segment between repoTop and relNorm is a symlink/NTFS junction. */
function hasSymlinkOrJunction(repoTop, relNorm) {
  const parts = relNorm.split("/").filter(Boolean);
  let cur = path.resolve(repoTop);
  for (const part of parts) {
    cur = path.join(cur, part);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return false;
    }
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

function gitRaw(cwd, gitArgs) {
  return execFileSync("git", gitArgs, {
    cwd,
    encoding: "utf8",
    timeout: 15000,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function gitZ(cwd, gitArgs) {
  try {
    return String(gitRaw(cwd, gitArgs) || "").split("\0").filter(Boolean);
  } catch (err) {
    throw new Error(`git ${gitArgs.join(" ")} failed: ${err && err.message ? err.message : String(err)}`);
  }
}

function resolveGitTopLevel(repoDir) {
  try {
    const out = String(gitRaw(path.resolve(repoDir), ["rev-parse", "--show-toplevel"]) || "").trim();
    if (!out) throw new Error("empty git toplevel");
    return path.resolve(out);
  } catch (err) {
    throw new Error(`Not a valid git repository (${repoDir}): ${err && err.message ? err.message : String(err)}`);
  }
}

function getHeadSha(repoTop) {
  try {
    return String(gitRaw(repoTop, ["rev-parse", "HEAD"]) || "").trim();
  } catch {
    return null;
  }
}

function hashBuffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function safePhaseSlug(phaseId) {
  const cleaned = String(phaseId || "phase").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "phase";
}

function removeEmptyParentDirs(repoTop, absFile) {
  const root = path.resolve(repoTop);
  let cur = path.dirname(path.resolve(absFile));
  while (
    process.platform === "win32"
      ? cur.toLowerCase() !== root.toLowerCase() && cur.toLowerCase().startsWith(root.toLowerCase() + path.sep)
      : cur !== root && cur.startsWith(root + path.sep)
  ) {
    const relNorm = normalizeRel(path.relative(root, cur));
    if (isProtectedPath(relNorm) || hasSymlinkOrJunction(root, relNorm)) break;
    try {
      const entries = fs.readdirSync(cur);
      if (entries.length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

const VALID_INDEX_MODES = new Set(["100644", "100755", "120000"]);

function isValidRelPath(rel) {
  if (typeof rel !== "string") return false;
  const trimmed = normalizeRel(rel);
  if (!trimmed || trimmed.includes("\0")) return false;
  if (path.isAbsolute(trimmed)) return false;
  const parts = trimmed.split("/");
  return parts.every((p) => p !== ".." && p !== ".");
}

function getIndexEntryMode(repoTop, rel) {
  try {
    const out = String(gitRaw(repoTop, ["ls-files", "--stage", "-z", "--", rel]) || "");
    const first = out.split("\0").find(Boolean);
    if (!first) return null;
    const m = /^(\d{6})\s+[0-9a-fA-F]+\s+\d+\t/.exec(first);
    return m && VALID_INDEX_MODES.has(m[1]) ? m[1] : null;
  } catch {
    return null;
  }
}

function sortObjectDeep(val) {
  if (Array.isArray(val)) return val.map(sortObjectDeep);
  if (val && typeof val === "object") {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      out[k] = sortObjectDeep(val[k]);
    }
    return out;
  }
  return val;
}

function computeManifestIntegrity(manifest) {
  const payload = sortObjectDeep({
    schemaVersion: manifest.schemaVersion,
    gitHeadSha: manifest.gitHeadSha,
    trackedFiles: manifest.trackedFiles,
    dirtyTrackedBlobs: manifest.dirtyTrackedBlobs,
    stagedBlobs: manifest.stagedBlobs,
    baselineUntracked: manifest.baselineUntracked,
    baselineUntrackedBlobs: manifest.baselineUntrackedBlobs || {},
  });
  return hashBuffer(Buffer.from(JSON.stringify(payload), "utf8"));
}

function parseStatusPaths(repoTop) {
  const entries = gitZ(repoTop, ["status", "--porcelain=v1", "-z"]);
  const tracked = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const xy = entry.slice(0, 2);
    const relRaw = entry.slice(3);
    if (!relRaw || xy === "??") continue;
    const isRenameOrCopy = xy.startsWith("R") || xy.startsWith("C");
    const newRel = normalizeRel(relRaw);
    const oldRel = isRenameOrCopy && i + 1 < entries.length ? normalizeRel(entries[++i]) : null;
    tracked.push({ xy, rel: newRel, oldRel });
  }
  return tracked;
}

/**
 * Create a lightweight phase snapshot anchored at git toplevel storing HEAD SHA,
 * exact dirty working-tree blobs, exact pre-phase staged blobs, and baseline untracked files.
 */
export function createPhaseSnapshot({ repoDir, workDir, phaseId = "phase-1" } = {}) {
  if (!repoDir || !workDir) {
    throw new Error("repoDir and workDir are required for createPhaseSnapshot");
  }
  const repoTop = resolveGitTopLevel(repoDir);
  const headSha = getHeadSha(repoTop);
  if (!headSha) {
    throw new Error(`Repository has no HEAD commit: ${repoTop}`);
  }
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const snapId = `${ts}-${safePhaseSlug(phaseId)}`;
  const snapshotDir = path.join(path.resolve(workDir), "snapshots", snapId);
  const blobsDir = path.join(snapshotDir, "blobs");
  fs.mkdirSync(blobsDir, { recursive: true });

  const trackedFiles = gitZ(repoTop, ["ls-files", "-z"]).map(normalizeRel);
  const baselineUntracked = gitZ(repoTop, ["ls-files", "--others", "--exclude-standard", "-z"])
    .map(normalizeRel)
    .filter((rel) => !isProtectedPath(rel) && !hasSymlinkOrJunction(repoTop, rel));

  const statusItems = parseStatusPaths(repoTop);
  const dirtyTrackedBlobs = {};
  const stagedBlobs = {};
  const baselineUntrackedBlobs = {};

  for (const rel of baselineUntracked) {
    const absPath = assertInsideRepo(repoTop, path.join(repoTop, rel));
    try {
      if (fs.existsSync(absPath) && fs.lstatSync(absPath).isFile()) {
        const buf = fs.readFileSync(absPath);
        const blobName = `base-${hashBuffer(Buffer.from(rel, "utf8")).slice(0, 16)}.blob`;
        fs.writeFileSync(path.join(blobsDir, blobName), buf);
        baselineUntrackedBlobs[rel] = { existed: true, blob: blobName, sha256: hashBuffer(buf), bytes: buf.length };
      }
    } catch {}
  }

  for (const item of statusItems) {
    const pathsToSave = item.oldRel ? [item.rel, item.oldRel] : [item.rel];
    for (const rel of pathsToSave) {
      if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
      const absPath = assertInsideRepo(repoTop, path.join(repoTop, rel));
      if (fs.existsSync(absPath) && fs.lstatSync(absPath).isFile()) {
        const buf = fs.readFileSync(absPath);
        const blobName = `wt-${hashBuffer(Buffer.from(rel, "utf8")).slice(0, 16)}.blob`;
        fs.writeFileSync(path.join(blobsDir, blobName), buf);
        dirtyTrackedBlobs[rel] = { existed: true, blob: blobName, sha256: hashBuffer(buf), bytes: buf.length };
      } else {
        dirtyTrackedBlobs[rel] = { existed: false, blob: null, sha256: null, bytes: 0 };
      }
    }
    if (item.xy[0] !== " " && item.xy[0] !== "?") {
      const idxRel = item.rel;
      if (!isProtectedPath(idxRel)) {
        const mode = getIndexEntryMode(repoTop, idxRel) || "100644";
        try {
          const idxBuf = execFileSync("git", ["show", `:${idxRel}`], {
            cwd: repoTop,
            timeout: 10000,
            windowsHide: true,
            maxBuffer: 16 * 1024 * 1024,
            stdio: ["ignore", "pipe", "pipe"],
          });
          const blobName = `idx-${hashBuffer(Buffer.from(idxRel, "utf8")).slice(0, 16)}.blob`;
          fs.writeFileSync(path.join(blobsDir, blobName), idxBuf);
          stagedBlobs[idxRel] = { existed: true, blob: blobName, sha256: hashBuffer(idxBuf), bytes: idxBuf.length, mode };
        } catch {
          stagedBlobs[idxRel] = { existed: false, blob: null, sha256: null, bytes: 0, mode: null };
        }
      }
      if (item.oldRel && !isProtectedPath(item.oldRel)) {
        stagedBlobs[item.oldRel] = { existed: false, blob: null, sha256: null, bytes: 0, mode: null };
      }
    }
  }

  const manifest = {
    schemaVersion: 2,
    snapshotId: snapId,
    phaseId: String(phaseId),
    createdAt: new Date().toISOString(),
    repoDir: path.resolve(repoDir),
    repoTopLevel: repoTop,
    gitHeadSha: headSha,
    trackedFiles,
    dirtyTrackedBlobs,
    stagedBlobs,
    baselineUntracked,
    baselineUntrackedBlobs,
  };
  manifest.integritySha256 = computeManifestIntegrity(manifest);

  fs.writeFileSync(path.join(snapshotDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  return { snapshotId: snapId, snapshotDir, manifest };
}

/**
 * Roll back a workspace to a previously saved phase snapshot.
 * Runs strict preflight checks BEFORE mutating HEAD, index, or working tree.
 * Never returns ok:true when unexpected leftover changes remain.
 */
export function rollbackPhaseSnapshot({ repoDir, snapshotDir } = {}) {
  if (!repoDir || !snapshotDir) {
    throw new Error("repoDir and snapshotDir are required for rollbackPhaseSnapshot");
  }
  const repoTop = resolveGitTopLevel(repoDir);
  const absSnap = path.resolve(snapshotDir);
  const manifestPath = path.join(absSnap, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Snapshot manifest not found: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (
    !manifest ||
    typeof manifest !== "object" ||
    !Array.isArray(manifest.trackedFiles) ||
    !Array.isArray(manifest.baselineUntracked) ||
    !manifest.gitHeadSha ||
    typeof manifest.gitHeadSha !== "string"
  ) {
    throw new Error(`Invalid snapshot manifest (missing trackedFiles/baselineUntracked/gitHeadSha): ${manifestPath}`);
  }
  const isPlainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (manifest.dirtyTrackedBlobs !== undefined && !isPlainObj(manifest.dirtyTrackedBlobs)) {
    throw new Error(`Invalid snapshot manifest dirtyTrackedBlobs: ${manifestPath}`);
  }
  if (manifest.stagedBlobs !== undefined && !isPlainObj(manifest.stagedBlobs)) {
    throw new Error(`Invalid snapshot manifest stagedBlobs: ${manifestPath}`);
  }
  if (manifest.baselineUntrackedBlobs !== undefined && !isPlainObj(manifest.baselineUntrackedBlobs)) {
    throw new Error(`Invalid snapshot manifest baselineUntrackedBlobs: ${manifestPath}`);
  }
  for (const rel of manifest.trackedFiles) {
    if (!isValidRelPath(rel)) {
      throw new Error(`Invalid trackedFiles entry in manifest: ${String(rel)}`);
    }
  }
  for (const rel of manifest.baselineUntracked) {
    if (!isValidRelPath(rel)) {
      throw new Error(`Invalid baselineUntracked entry in manifest: ${String(rel)}`);
    }
  }

  // ===== Preflight BEFORE any mutation =====
  try {
    gitRaw(repoTop, ["cat-file", "-e", `${manifest.gitHeadSha}^{commit}`]);
  } catch {
    throw new Error(`Snapshot HEAD commit not found in repository: ${manifest.gitHeadSha}`);
  }
  const dirtyBlobs = manifest.dirtyTrackedBlobs || {};
  const stagedBlobs = manifest.stagedBlobs || {};
  const baselineBlobs = manifest.baselineUntrackedBlobs || {};

  if (typeof manifest.integritySha256 === "string") {
    const actualIntegrity = computeManifestIntegrity(manifest);
    if (actualIntegrity !== manifest.integritySha256) {
      throw new Error(`Corrupt snapshot manifest integrity mismatch: ${manifestPath}`);
    }
  }

  // Validate staged blob mode fields
  for (const [rel, meta] of Object.entries(stagedBlobs)) {
    if (!isValidRelPath(rel)) {
      throw new Error(`Invalid stagedBlobs path in manifest: ${String(rel)}`);
    }
    if (meta && meta.existed && meta.mode !== undefined && meta.mode !== null && !VALID_INDEX_MODES.has(meta.mode)) {
      throw new Error(`Invalid staged index mode '${String(meta.mode)}' for '${rel}'`);
    }
  }

  // Structural consistency check against HEAD tree (catches tampered manifests even without integritySha256)
  const headTreeSet = new Set(gitZ(repoTop, ["ls-tree", "-r", "--name-only", "-z", manifest.gitHeadSha]).map(normalizeRel));
  const manifestTrackedSet = new Set(manifest.trackedFiles.map(normalizeRel));
  for (const rel of headTreeSet) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    const stagedRemoval = Object.prototype.hasOwnProperty.call(stagedBlobs, rel) && stagedBlobs[rel] && stagedBlobs[rel].existed === false;
    if (!manifestTrackedSet.has(rel) && !stagedRemoval) {
      throw new Error(`Inconsistent snapshot manifest: HEAD tree file '${rel}' missing from trackedFiles`);
    }
  }
  for (const rel of manifestTrackedSet) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    const stagedAdd = Object.prototype.hasOwnProperty.call(stagedBlobs, rel) && stagedBlobs[rel] && stagedBlobs[rel].existed === true;
    if (!headTreeSet.has(rel) && !stagedAdd) {
      throw new Error(`Inconsistent snapshot manifest: trackedFiles entry '${rel}' absent from HEAD tree and stagedBlobs`);
    }
  }

  const verifyBlobSet = (blobMap, label) => {
    for (const [rel, meta] of Object.entries(blobMap)) {
      if (!isValidRelPath(rel)) {
        throw new Error(`Invalid ${label} path in manifest: ${String(rel)}`);
      }
      if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
      if (meta && meta.existed) {
        if (!meta.blob) throw new Error(`Missing blob reference for ${label} '${rel}'`);
        const blobPath = path.join(absSnap, "blobs", meta.blob);
        if (!fs.existsSync(blobPath)) {
          throw new Error(`Missing snapshot blob for ${label} '${rel}': ${blobPath}`);
        }
        const buf = fs.readFileSync(blobPath);
        if (meta.sha256 && hashBuffer(buf) !== meta.sha256) {
          throw new Error(`Corrupt snapshot blob hash mismatch for ${label} '${rel}'`);
        }
      }
    }
  };
  verifyBlobSet(dirtyBlobs, "working-tree");
  verifyBlobSet(stagedBlobs, "staged");
  verifyBlobSet(baselineBlobs, "baseline-untracked");

  const baselineSet = new Set(manifest.baselineUntracked.map(normalizeRel));
  const preservedBaselineSet = new Set();
  const restoredTracked = [];
  const restoredFromBlob = [];
  const removedNewUntracked = [];
  const skippedProtected = [];

  // 1. Collect all tracked paths changed since manifest.gitHeadSha (incl. commits, staged, git mv/rm)
  const pathsToRestore = new Set();
  for (const rel of gitZ(repoTop, ["diff", "--name-only", "--no-renames", "-z", manifest.gitHeadSha])) {
    pathsToRestore.add(normalizeRel(rel));
  }
  for (const item of parseStatusPaths(repoTop)) {
    pathsToRestore.add(item.rel);
    if (item.oldRel) pathsToRestore.add(item.oldRel);
  }

  // 2. Reset HEAD & index mixed to snapshot SHA (never touches untracked files, node_modules, or junctions)
  gitRaw(repoTop, ["reset", "--mixed", manifest.gitHeadSha]);
  // Re-collect post-reset working-tree deltas (e.g., rename source paths exposed after mixed reset)
  for (const item of parseStatusPaths(repoTop)) {
    pathsToRestore.add(item.rel);
    if (item.oldRel) pathsToRestore.add(item.oldRel);
  }

  // 3. Restore every changed tracked path from snapshot SHA commit
  for (const rel of pathsToRestore) {
    if (Object.prototype.hasOwnProperty.call(dirtyBlobs, rel)) continue;
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    if (!manifestTrackedSet.has(rel)) {
      if (baselineSet.has(rel)) {
        // Pre-phase untracked file that got committed during the phase: NEVER delete it!
        const bMeta = baselineBlobs[rel];
        if (bMeta && bMeta.existed && bMeta.blob) {
          const absBase = assertInsideRepo(repoTop, path.join(repoTop, rel));
          fs.mkdirSync(path.dirname(absBase), { recursive: true });
          fs.writeFileSync(absBase, fs.readFileSync(path.join(absSnap, "blobs", bMeta.blob)));
        }
        preservedBaselineSet.add(rel);
        continue;
      }
      // Newly committed/added file after snapshot -> remove from working tree safely
      const absAdded = assertInsideRepo(repoTop, path.join(repoTop, rel));
      if (fs.existsSync(absAdded)) {
        try {
          const st = fs.lstatSync(absAdded);
          if (!st.isSymbolicLink() && !st.isDirectory()) {
            fs.unlinkSync(absAdded);
            removeEmptyParentDirs(repoTop, absAdded);
            removedNewUntracked.push(rel);
          }
        } catch {
          skippedProtected.push(rel);
        }
      }
      continue;
    }
    assertInsideRepo(repoTop, path.join(repoTop, rel));
    execFileSync("git", ["checkout", manifest.gitHeadSha, "--", rel], {
      cwd: repoTop,
      timeout: 10000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    restoredTracked.push(rel);
  }

  // 4. Restore pre-phase dirty working-tree blobs (exact bytes or deletion)
  for (const [rel, meta] of Object.entries(dirtyBlobs)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    const absTarget = assertInsideRepo(repoTop, path.join(repoTop, rel));
    if (meta && meta.existed && meta.blob) {
      fs.mkdirSync(path.dirname(absTarget), { recursive: true });
      fs.writeFileSync(absTarget, fs.readFileSync(path.join(absSnap, "blobs", meta.blob)));
      restoredFromBlob.push(rel);
    } else if (fs.existsSync(absTarget)) {
      fs.unlinkSync(absTarget);
      restoredFromBlob.push(rel);
    }
  }

  // 4b. Restore any baseline untracked file missing or altered during the phase
  for (const [rel, meta] of Object.entries(baselineBlobs)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    if (!meta || !meta.existed || !meta.blob) continue;
    const absBase = assertInsideRepo(repoTop, path.join(repoTop, rel));
    let needsRestore = !fs.existsSync(absBase);
    if (!needsRestore) {
      try {
        const curBuf = fs.readFileSync(absBase);
        if (meta.sha256 && hashBuffer(curBuf) !== meta.sha256) needsRestore = true;
      } catch {
        needsRestore = true;
      }
    }
    if (needsRestore) {
      fs.mkdirSync(path.dirname(absBase), { recursive: true });
      fs.writeFileSync(absBase, fs.readFileSync(path.join(absSnap, "blobs", meta.blob)));
    }
    preservedBaselineSet.add(rel);
  }

  // 5. Re-stage pre-phase staged blobs (preserving index file mode) without clobbering working-tree dirty state
  for (const [rel, meta] of Object.entries(stagedBlobs)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    if (meta && meta.existed && meta.blob) {
      const mode = meta.mode && VALID_INDEX_MODES.has(meta.mode) ? meta.mode : "100644";
      const hashOut = String(
        execFileSync("git", ["hash-object", "-w", path.join(absSnap, "blobs", meta.blob)], {
          cwd: repoTop,
          encoding: "utf8",
          timeout: 10000,
          windowsHide: true,
        })
      ).trim();
      execFileSync("git", ["update-index", "--add", "--cacheinfo", `${mode},${hashOut},${rel}`], {
        cwd: repoTop,
        timeout: 10000,
        windowsHide: true,
      });
    } else {
      try {
        execFileSync("git", ["update-index", "--force-remove", "--", rel], {
          cwd: repoTop,
          timeout: 10000,
          windowsHide: true,
        });
      } catch {}
    }
  }

  // 6. Remove ONLY newly-created untracked files (incl. git mv destinations!)
  const currentUntracked = gitZ(repoTop, ["ls-files", "--others", "--exclude-standard", "-z"]).map(normalizeRel);
  for (const rel of currentUntracked) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) {
      skippedProtected.push(rel);
      continue;
    }
    if (baselineSet.has(rel)) {
      preservedBaselineSet.add(rel);
      continue;
    }
    const absTarget = assertInsideRepo(repoTop, path.join(repoTop, rel));
    try {
      const st = fs.lstatSync(absTarget);
      if (st.isSymbolicLink() || st.isDirectory()) {
        skippedProtected.push(rel);
        continue;
      }
      fs.unlinkSync(absTarget);
      removeEmptyParentDirs(repoTop, absTarget);
      removedNewUntracked.push(rel);
    } catch {
      skippedProtected.push(rel);
    }
  }

  // 7. Post-rollback verification — NEVER claim ok:true with unexpected leftover changes
  const leftovers = [];
  const headAfter = getHeadSha(repoTop);
  if (headAfter !== manifest.gitHeadSha) {
    leftovers.push(`HEAD mismatch (expected ${manifest.gitHeadSha}, got ${headAfter})`);
  }
  for (const item of parseStatusPaths(repoTop)) {
    if (isProtectedPath(item.rel) || hasSymlinkOrJunction(repoTop, item.rel)) continue;
    const expectedDirty = Object.prototype.hasOwnProperty.call(dirtyBlobs, item.rel);
    const expectedStaged = Object.prototype.hasOwnProperty.call(stagedBlobs, item.rel);
    if (!expectedDirty && !expectedStaged) {
      leftovers.push(`unexpected tracked change: ${item.xy} ${item.rel}`);
    }
  }
  for (const [rel, meta] of Object.entries(stagedBlobs)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    if (meta && meta.existed && meta.mode && VALID_INDEX_MODES.has(meta.mode)) {
      const actualMode = getIndexEntryMode(repoTop, rel);
      if (actualMode !== meta.mode) {
        leftovers.push(`index mode mismatch for ${rel} (expected ${meta.mode}, got ${actualMode || "missing"})`);
      }
    }
  }
  for (const rel of gitZ(repoTop, ["ls-files", "--others", "--exclude-standard", "-z"]).map(normalizeRel)) {
    if (isProtectedPath(rel) || hasSymlinkOrJunction(repoTop, rel)) continue;
    if (!baselineSet.has(rel)) {
      leftovers.push(`unexpected untracked file: ${rel}`);
    }
  }

  const preservedBaselineUntracked = Array.from(preservedBaselineSet);

  return {
    ok: leftovers.length === 0,
    leftovers,
    snapshotId: manifest.snapshotId,
    restoredTracked,
    restoredFromBlob,
    removedNewUntracked,
    preservedBaselineUntracked,
    skippedProtected,
  };
}

/** List saved snapshots under workDir/snapshots sorted newest-first. */
export function listPhaseSnapshots({ workDir } = {}) {
  if (!workDir) return [];
  const snapsRoot = path.join(path.resolve(workDir), "snapshots");
  if (!fs.existsSync(snapsRoot)) return [];
  const dirs = fs.readdirSync(snapsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  const out = [];
  for (const name of dirs) {
    const manifestPath = path.join(snapsRoot, name, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      out.push({
        snapshotId: m.snapshotId || name,
        phaseId: m.phaseId || "",
        createdAt: m.createdAt || null,
        gitHeadSha: m.gitHeadSha || null,
        snapshotDir: path.join(snapsRoot, name),
      });
    } catch {}
  }
  return out;
}

function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  let repoDir = process.cwd();
  let workDir = null;
  let phaseId = "phase-1";
  let snapshotDir = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--repo-dir" && args[i + 1]) repoDir = args[++i];
    else if (args[i] === "--work-dir" && args[i + 1]) workDir = args[++i];
    else if (args[i] === "--phase" && args[i + 1]) phaseId = args[++i];
    else if (args[i] === "--snapshot-dir" && args[i + 1]) snapshotDir = args[++i];
  }
  if (cmd === "create") {
    const res = createPhaseSnapshot({ repoDir, workDir, phaseId });
    console.log(JSON.stringify({ snapshotId: res.snapshotId, snapshotDir: res.snapshotDir }));
  } else if (cmd === "rollback") {
    const res = rollbackPhaseSnapshot({ repoDir, snapshotDir });
    console.log(JSON.stringify(res));
    if (!res.ok) process.exit(1);
  } else if (cmd === "list") {
    console.log(JSON.stringify(listPhaseSnapshots({ workDir }), null, 2));
  } else {
    console.error("Usage: node lib/workspace-snapshot.js create|rollback|list --repo-dir <dir> --work-dir <dir> [--phase <id>] [--snapshot-dir <dir>]");
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}

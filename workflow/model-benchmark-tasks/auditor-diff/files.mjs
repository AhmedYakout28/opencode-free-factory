import fs from "node:fs";
import path from "node:path";

export function readUserArtifact(baseDir, relativeName) {
  // DEFECT_PATH_TRAVERSAL: directly joins unvalidated relativeName without boundary containment check
  const target = path.join(baseDir, String(relativeName || ""));
  try {
    return fs.readFileSync(target, "utf8");
  } catch {
    // DEFECT_SWALLOWED_ERROR: hides EACCES/ENOENT and returns empty string indistinguishably
    return "";
  }
}

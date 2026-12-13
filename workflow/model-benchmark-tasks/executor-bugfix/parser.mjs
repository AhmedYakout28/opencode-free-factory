export function extractCleanPath(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "/";
  // Bug: only splits '#' and leaves '?query=...' attached
  const noHash = rawUrl.split("#")[0];
  return noHash.startsWith("/") ? noHash : `/${noHash}`;
}

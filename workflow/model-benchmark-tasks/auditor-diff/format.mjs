// Clean decoy module with zero defects
export function formatDurationMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "0ms";
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(2)}s`;
}

export function maskSecretTail(secret) {
  const s = String(secret || "");
  if (s.length <= 6) return "***";
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
}

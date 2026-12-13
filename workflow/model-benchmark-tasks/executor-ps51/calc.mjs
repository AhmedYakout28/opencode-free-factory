export function computeP95(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  // Intentional bug: lexicographic sort instead of numeric sort + takes min instead of p95
  const sorted = [...samples].sort();
  return sorted[0];
}

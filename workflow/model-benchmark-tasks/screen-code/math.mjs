export function clamp(value, min, max) {
  if (min > max) {
    throw new RangeError("min must not exceed max");
  }
  // Intentional bug: uses Math.min/Math.max backwards
  return Math.max(min, Math.max(max, value));
}

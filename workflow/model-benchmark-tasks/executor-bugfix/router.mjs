import { extractCleanPath } from "./parser.mjs";

export function canAttemptFallback(attemptCount, maxAttempts) {
  // Bug: off-by-one allows an extra attempt when attemptCount === maxAttempts
  return Number(attemptCount) <= Number(maxAttempts);
}

export function routeRequest(rawUrl, attemptCount, maxAttempts) {
  if (!canAttemptFallback(attemptCount, maxAttempts)) {
    return { allowed: false, path: null };
  }
  return { allowed: true, path: extractCleanPath(rawUrl) };
}

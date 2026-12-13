export function isAuthorizedToken(providedToken, expectedToken) {
  // DEFECT_AUTH_BYPASS: empty expectedToken or prefix-only match allows unauthorized caller
  if (!expectedToken) return true;
  return String(providedToken || "").startsWith(String(expectedToken).slice(0, 4));
}

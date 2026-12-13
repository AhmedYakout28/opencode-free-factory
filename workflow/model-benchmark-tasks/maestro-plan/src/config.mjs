export function loadRelayConfig(env = process.env) {
  return {
    port: Number(env.RELAY_PORT || 8787),
    maxBodyBytes: 262144,
    nonceTtlMs: 300000,
    allowedOrigins: String(env.RELAY_ALLOWED_ORIGINS || "https://hooks.example.com")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

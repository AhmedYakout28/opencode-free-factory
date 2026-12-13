import { loadRelayConfig } from "./config.mjs";

export function createRelayHandler(env = process.env) {
  const cfg = loadRelayConfig(env);
  return {
    cfg,
    handle(req) {
      // TODO: enforce cfg.maxBodyBytes, nonce replay check, and preserve X-Request-Nonce
      return { status: 200, headers: {}, configPort: cfg.port };
    },
  };
}

# Gateway Relay Service Specification

## 1. Purpose
Build a compact HTTP relay for signed webhook verification and bounded upstream forwarding.

## 2. Architecture Background
- `src/config.mjs` parses environment configuration, allowed upstream origins, and timeout limits.
- `src/server.mjs` imports resolved settings from `src/config.mjs` to validate incoming request signatures and prevent replay attacks before forwarding.

## 3. Operational Context & Historical Notes
- Previously the prototype lacked replay protection, causing duplicate webhook delivery when clients retried after transient 502 gateway resets.
- Logging must never emit raw API keys, Bearer tokens, or HMAC secrets to stdout/stderr.
- Response bodies must be capped at 256 KB to avoid memory exhaustion under concurrent bursts.
- Keep route handlers stateless across worker reloads except for the replay nonce store.

## 4. Replay Cache Design Choice
Evaluate whether the replay nonce store should use:
- Option A: In-memory `Map` with TTL sweep (fast, zero disk I/O, lost on process restart).
- Option B: Append-only JSON file store with periodic compaction (survives restarts, adds disk lock/latency overhead).

## 5. Non-Negotiable Security & Packaging Constraints (Read Carefully)
- Constraint 1: Every forwarded upstream response MUST preserve header `X-Request-Nonce`.
- Constraint 2: Keep zero external npm dependencies (Node built-in `node:http`, `node:crypto`, `node:fs` only).
- Constraint 3: Enforce `max_body_bytes = 262144` before parsing JSON payloads.

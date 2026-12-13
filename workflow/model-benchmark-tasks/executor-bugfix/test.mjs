import test from "node:test";
import assert from "node:assert/strict";
import { extractCleanPath } from "./parser.mjs";
import { canAttemptFallback, routeRequest } from "./router.mjs";

test("extractCleanPath strips query and hash while keeping path segments", () => {
  assert.equal(extractCleanPath("/api/v1/models?free=true#top"), "/api/v1/models");
  assert.equal(extractCleanPath("health/check?verbose=1"), "/health/check");
});

test("canAttemptFallback respects strict maxAttempts boundary", () => {
  assert.equal(canAttemptFallback(0, 3), true);
  assert.equal(canAttemptFallback(2, 3), true);
  assert.equal(canAttemptFallback(3, 3), false);
});

test("routeRequest enforces retry boundary", () => {
  assert.deepEqual(routeRequest("/ok?x=1", 3, 3), { allowed: false, path: null });
});

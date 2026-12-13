import test from "node:test";
import assert from "node:assert/strict";
import { clamp } from "./math.mjs";

test("clamp bounds inside range", () => {
  assert.equal(clamp(5, 1, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(25, 0, 10), 10);
});

test("clamp validates min <= max", () => {
  assert.throws(() => clamp(5, 10, 1), RangeError);
});

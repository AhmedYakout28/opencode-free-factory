import test from "node:test";
import assert from "node:assert/strict";
import { computeP95 } from "./calc.mjs";

test("computeP95 returns numeric 95th percentile and null on empty", () => {
  assert.equal(computeP95([]), null);
  assert.equal(computeP95([10, 2, 100, 30, 50]), 100);
  assert.equal(computeP95([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]), 1000);
});

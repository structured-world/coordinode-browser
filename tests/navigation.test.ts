import { test } from "node:test";
import assert from "node:assert/strict";
import { WheelGain } from "../src/graph/navigation.ts";

// A fast series of notches should gain speed and stop accelerating after a pause or reversal.
test("wheel bursts accelerate only in one direction", () => {
  const wheel = new WheelGain();
  const first = wheel.step(-100, 0, false, 0);
  const second = wheel.step(-100, 0, false, 28);
  assert.ok(second > first && first > 0);
  assert.equal(wheel.step(100, 0, false, 45), -first);
  assert.equal(wheel.step(100, 0, false, 300), -first);
  wheel.reset();
  assert.equal(wheel.step(100, 0, false, 320), -first);
});

// Precision scrolling and browser pinch deltas must not inherit a preceding wheel burst.
test("small deltas and pinch stay proportional across input speeds", () => {
  const wheel = new WheelGain();
  wheel.step(3, 1, false, 0);
  wheel.step(3, 1, false, 10);
  assert.equal(wheel.step(1, 0, false, 12) * 2, wheel.step(2, 0, false, 14));
  assert.equal(wheel.step(5, 0, true, 16), -0.05);
  assert.equal(wheel.step(5, 0, true, 18), -0.05);
  assert.equal(wheel.step(0, 0, false, 20), 0);
  assert.equal(wheel.step(-10000, 2, false, 30), 0.55);
});

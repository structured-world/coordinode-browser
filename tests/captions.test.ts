import test from "node:test";
import assert from "node:assert/strict";
import {
  captionSize,
  CaptionSpace,
  centered,
  placeCard,
} from "../src/graph/captions.ts";

// Skip distant unselected nodes before the label becomes too small to read.
test("captions respect the screen size range regardless of depth", () => {
  assert.equal(captionSize(4, false), 0);
  assert.equal(captionSize(4, true), 12);
  assert.equal(captionSize(5, false), 12);
  assert.equal(captionSize(20, false), 14);
  assert.equal(captionSize(500, false), 16);
});

// An orbit can align two centers. Reuse the clearer slot as they separate.
test("stack coincident captions without crossing the node or each other", () => {
  const space = new CaptionSpace();
  const point = { x: 128, y: 120, r: 12 };
  space.reserve(centered(point.x, point.y, 34, 34));
  const card = () => placeCard(space, 260, 240, point, 92, 24);
  const a = card(),
    b = card();
  assert.ok(a && b);
  assert.ok(a.y - 12 > point.y + point.r && b.y + 12 < point.y - point.r);
  const next = placeCard(
    new CaptionSpace(),
    260,
    240,
    { ...point, x: 129 },
    92,
    24,
    b.slot,
  );
  assert.equal(next?.y, b.y);
});

// A clipped label is more misleading than no caption when every slot is blocked.
test("choose another side at a corner or omit the label if it cannot fit", () => {
  const corner = { x: 8, y: 8, r: 8 };
  const space = new CaptionSpace();
  const card = placeCard(space, 240, 160, corner, 94, 24);
  assert.ok(card && card.x > 47 && card.y > 12);
  assert.equal(placeCard(space, 90, 160, corner, 94, 24), undefined);
});

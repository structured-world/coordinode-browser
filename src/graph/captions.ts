export type Box = { x1: number; x2: number; y1: number; y2: number };

// All distances are CSS pixels. Index only nearby obstacles during camera motion.
export class CaptionSpace {
  private cells = new Map<string, Box[]>();

  reserve(box: Box) {
    this.visit(box, true);
  }

  private visit(box: Box, insert: boolean) {
    const { x1, y1, x2, y2 } = box;
    if (![x1, x2, y1, y2].every(Number.isFinite)) return false;
    for (let x = Math.floor(x1 / 64); x <= Math.floor(x2 / 64); x++) {
      for (let y = Math.floor(y1 / 64); y <= Math.floor(y2 / 64); y++) {
        const key = x + ":" + y;
        const cell = this.cells.get(key);
        if (insert) {
          if (cell) cell.push(box);
          else this.cells.set(key, [box]);
        } else if (cell) {
          for (const other of cell) {
            if (
              other.x2 > x1 &&
              other.x1 < x2 &&
              other.y2 > y1 &&
              other.y1 < y2
            )
              return false;
          }
        }
      }
    }
    return true;
  }

  place(box: Box) {
    if (!this.visit(box, false)) return false;
    this.reserve(box);
    return true;
  }
}

export function centered(x: number, y: number, w: number, h: number): Box {
  return { x1: x - w / 2, y1: y - h / 2, x2: x + w / 2, y2: y + h / 2 };
}

export function captionSize(projectedRadius: number, important: boolean) {
  if (projectedRadius < 5 && !important) return 0;
  return Math.min(16, 12 + Math.max(0, Math.floor((projectedRadius - 10) / 5)));
}

// Try adjacent slots before stacking. Retain the previous slot while orbiting
// if it still fits, so a clear caption does not jump between sides.
export function placeCard(
  space: CaptionSpace,
  width: number,
  height: number,
  node: { x: number; y: number; r: number },
  w: number,
  h: number,
  previous?: number,
) {
  const { x, y, r } = node;
  const dx = r + w / 2 + 9,
    dy = r + h / 2 + 8;
  const slots = [
    [0, dy],
    [0, -dy],
    [dx, 0],
    [-dx, 0],
    [dx, dy],
    [-dx, dy],
    [dx, -dy],
    [-dx, -dy],
    [0, dy + h + 6],
    [0, -dy - h - 6],
  ];
  for (let i = previous === undefined ? 0 : -1; i < slots.length; i++) {
    if (i === previous) continue;
    const slot = i < 0 ? previous! : i;
    const delta = slots[slot]!;
    const cx = x + delta[0]!,
      cy = y + delta[1]!;
    const box = centered(cx, cy, w + 6, h + 6);
    if (box.x1 < 0 || box.x2 > width || box.y1 < 0 || box.y2 > height) continue;
    if (space.place(box)) return { x: cx, y: cy, slot };
  }
}

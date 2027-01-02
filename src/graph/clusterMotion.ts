import type { Group } from "./scene";

// Animate membership changes in screen space without changing layout coordinates,
// pinning, hit testing or the records returned by graph export.
export function clusterMotion(container: HTMLElement) {
  const layer = document.createElement("canvas");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText =
    "position:absolute;inset:0;pointer-events:none;z-index:1";
  const context = layer.getContext("2d")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  type Offset = { x: number; y: number };
  type Move = { start: number; from: Offset; to: Offset; color: string };
  const offsets = new Map<string, Offset & { revision: number }>();
  let revision = 0;
  const moving = new Map<string, Move>();
  let frame = 0;
  function paint(now: number) {
    frame = 0;
    context.clearRect(0, 0, layer.width, layer.height);
    for (const [id, m] of moving) {
      const t = Math.max(0, (now - m.start) / 190);
      if (t >= 1) {
        moving.delete(id);
        continue;
      }
      const u = t * t * (3 - 2 * t);
      const x = m.from.x + (m.to.x - m.from.x) * u;
      const y = m.from.y + (m.to.y - m.from.y) * u;
      context.globalAlpha = 0.9 * (1 - u);
      context.fillStyle = m.color;
      context.beginPath();
      context.arc(x, y, 7 - 3 * u, 0, Math.PI * 2);
      context.fill();
    }
    if (moving.size) frame = requestAnimationFrame(paint);
    else layer.remove();
  }
  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    moving.clear();
    offsets.clear();
    revision = 0;
    layer.remove();
  }
  function update(groups: Group[]) {
    if (reduced.matches) {
      clear();
      return;
    }
    const now = performance.now();
    revision++;
    const w = container.clientWidth,
      h = container.clientHeight;
    for (const g of groups) {
      for (const p of g.members) {
        const prev = offsets.get(p.id);
        const grouped = g.members.length > 1;
        if (grouped) {
          if (prev) {
            prev.x = g.x - p.x;
            prev.y = g.y - p.y;
            prev.revision = revision;
          } else offsets.set(p.id, { x: g.x - p.x, y: g.y - p.y, revision });
        }
        const active = moving.get(p.id);
        if ((prev && !grouped) || (!prev && grouped && revision > 1)) {
          if (
            Math.max(g.x, p.x) < 0 ||
            Math.min(g.x, p.x) > w ||
            Math.max(g.y, p.y) < 0 ||
            Math.min(g.y, p.y) > h
          )
            continue;
          moving.set(p.id, {
            start: now,
            from: prev
              ? { x: p.x + prev.x, y: p.y + prev.y }
              : { x: p.x, y: p.y },
            to: g,
            color: p.color,
          });
        } else if (active) {
          active.from.x += g.x - active.to.x;
          active.from.y += g.y - active.to.y;
          active.to = g;
        }
      }
    }
    for (const [id, offset] of offsets)
      if (offset.revision !== revision) offsets.delete(id);
    if (!moving.size) return;
    if (!layer.parentNode) container.append(layer);
    if (layer.width !== w) layer.width = w;
    if (layer.height !== h) layer.height = h;
    if (!frame) frame = requestAnimationFrame(paint);
  }
  return { update, reset: clear };
}

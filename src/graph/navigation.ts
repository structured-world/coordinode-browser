type Pixel = { x: number; y: number };
export class WheelGain {
  private last = -Infinity;
  private direction = 0;
  private burst = 0;
  reset() {
    this.last = -Infinity;
    this.burst = 0;
  }
  step(delta: number, mode: number, pinch: boolean, time: number) {
    if (!delta) return 0;
    const sign = Math.sign(delta);
    const gap = time - this.last;
    this.last = time;
    const pixels = delta * (mode === 1 ? 32 : mode === 2 ? 240 : 1);
    // Precision scroll and trackpad pinch already carry their own velocity.
    const notch = !pinch && (mode !== 0 || Math.abs(delta) >= 60);
    this.burst =
      notch && sign === this.direction && gap >= 0 && gap < 120
        ? Math.min(1, this.burst * 0.8 + (120 - gap) / 240)
        : 0;
    this.direction = notch ? sign : 0;
    const amount = Math.abs(pixels) * (pinch ? 0.01 : 0.00165);
    return -sign * Math.min(0.55, amount * (1 + this.burst));
  }
}

export function navigation(
  element: HTMLElement,
  scale: (factor: number, at: Pixel) => void,
) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const events = new AbortController();
  const gain = new WheelGain();
  let frame = 0,
    remaining = 0,
    last = 0;
  let anchor: Pixel;
  function stop() {
    cancelAnimationFrame(frame);
    frame = remaining = 0;
    gain.reset();
  }
  function advance(time: number) {
    const dt = Math.max(0, time - last);
    last = time;
    const step =
      reduced.matches || Math.abs(remaining) < 0.0005
        ? remaining
        : remaining * -Math.expm1(-dt / 48);
    remaining -= step;
    frame = remaining ? requestAnimationFrame(advance) : 0;
    scale(Math.exp(step), anchor);
  }
  function enqueue(amount: number, at: Pixel) {
    if (!amount) return;
    if (!remaining) stopAnimation();
    if (remaining * amount < 0) remaining = 0;
    anchor = at;
    remaining = Math.max(-1.5, Math.min(1.5, remaining + amount));
    if (!frame) {
      last = performance.now();
      if (reduced.matches) advance(last);
      else frame = requestAnimationFrame(advance);
    }
  }
  function stopAnimation() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function animate(ms: number, apply: (fraction: number) => void) {
    stop();
    if (reduced.matches) {
      apply(1);
      return;
    }
    const start = performance.now();
    function tick(time: number) {
      const t = Math.max(0, Math.min(1, (time - start) / ms));
      frame = t < 1 ? requestAnimationFrame(tick) : 0;
      apply(t);
    }
    frame = requestAnimationFrame(tick);
  }
  const options = { capture: true, signal: events.signal };
  element.addEventListener("pointerdown", stop, options);
  element.addEventListener(
    "wheel",
    (e) => {
      if (!e.deltaY) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height) return;
      enqueue(gain.step(e.deltaY, e.deltaMode, e.ctrlKey, e.timeStamp), {
        x: ((e.clientX - box.left) * element.clientWidth) / box.width,
        y: ((e.clientY - box.top) * element.clientHeight) / box.height,
      });
    },
    { ...options, passive: false },
  );
  return {
    stop,
    zoom(factor: number) {
      enqueue(Math.log(factor), {
        x: element.clientWidth / 2,
        y: element.clientHeight / 2,
      });
    },
    fly(apply: (fraction: number) => void) {
      animate(420, (t) => apply(t * t * (3 - 2 * t)));
    },
    coast(vx: number, vy: number, move: (delta: Pixel) => void) {
      if (reduced.matches || Math.hypot(vx, vy) < 0.05) return;
      const duration = Math.min(52, 85 / Math.hypot(vx, vy));
      let previous = 0;
      animate(270, (t) => {
        const to = duration * (1 - Math.exp(-5 * t));
        move({ x: vx * (to - previous), y: vy * (to - previous) });
        previous = to;
      });
    },
    dispose() {
      stop();
      events.abort();
    },
  };
}

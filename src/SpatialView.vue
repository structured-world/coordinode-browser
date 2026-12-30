<script setup lang="ts">
import { ref, shallowRef, watch, onMounted, onBeforeUnmount } from "vue";
import {
  PerspectiveCamera,
  Vector3,
  WebGLRenderer,
  Scene,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  SphereGeometry,
  MeshStandardMaterial,
  Matrix4,
  Color,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
} from "d3-force-3d";
import { aggregate, type Group, type Point } from "./scene";
import type { Item } from "./graph";

const props = defineProps<{
  items: Item[];
  shown: Set<string>;
  selected: string;
  radius: number;
  pinned: Map<string, unknown>;
  styleOf: (i: Item) => { color: string; text: string; size: number };
  route: string[];
}>();
const emit = defineEmits<{
  choose: [string];
  expand: [string];
  error: [string];
  clusters: [number];
}>();
const root = ref<HTMLElement>(),
  stage = ref<HTMLCanvasElement>();
const camera = new PerspectiveCamera(45, 1, 0.1, 100000);
const scene = new Scene();
const sun = new DirectionalLight(0xfffaf1, 2.7);
sun.position.set(-4, 7, 5);
scene.add(sun, new HemisphereLight(0xe4f6ff, 0x8097cb, 1.9));
const positions = new Map<string, Vector3>();
let renderer: WebGLRenderer,
  orbit: OrbitControls,
  balls: InstancedMesh,
  observer: ResizeObserver;
const geometry = new SphereGeometry(1, 24, 16),
  material = new MeshStandardMaterial({ roughness: 0.38 });
const marks = shallowRef<
  (Group & {
    r: number;
    label: string | undefined;
    fill: string;
    ring: string;
    depth: number;
  })[]
>([]);
const lines = shallowRef<
  {
    id: string;
    path: string;
    x: number;
    y: number;
    label: string;
    color: string;
    width: number;
    virtual: boolean;
  }[]
>([]);
let frame = 0,
  width = 0,
  height = 0;
function invalidate() {
  if (!frame && renderer) frame = requestAnimationFrame(draw);
}
function fit() {
  if (!orbit || !positions.size) return;
  const center = new Vector3();
  let n = 0;
  for (const [id, p] of positions)
    if (props.shown.has(id)) {
      center.add(p);
      n++;
    }
  if (!n) return;
  center.divideScalar(n);
  let radius = 24;
  for (const [id, p] of positions)
    if (props.shown.has(id)) radius = Math.max(radius, p.distanceTo(center));
  const dist =
    ((radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.1) /
    Math.min(1, camera.aspect);
  orbit.target.copy(center);
  camera.position.copy(center).add(new Vector3(0, 0, dist));
  orbit.update();
  invalidate();
}
function zoom(factor: number, center = orbit.target) {
  const vector = camera.position.clone().sub(orbit.target);
  orbit.target.copy(center);
  camera.position.copy(center).add(vector.multiplyScalar(1 / factor));
  orbit.update();
  invalidate();
}
function open(g: Group) {
  if (g.members.length === 1) {
    emit("choose", g.id);
    return;
  }
  const center = new Vector3();
  for (const p of g.members) center.add(positions.get(p.id)!);
  zoom(2.4, center.divideScalar(g.members.length));
}
function layout() {
  if (!renderer) return;
  const nodes = props.items
    .filter((i) => !i.source)
    .map(({ id }) => {
      const fixed = props.pinned.has(id) ? positions.get(id) : undefined;
      return {
        id,
        x: NaN,
        y: NaN,
        z: NaN,
        ...(fixed ? { fx: fixed.x, fy: fixed.y, fz: fixed.z } : {}),
      };
    });
  const links = props.items
    .filter((i) => i.source)
    .map((i) => ({ source: i.source!, target: i.target! }));
  const simulation = forceSimulation(nodes, 3)
    .stop()
    .force(
      "links",
      forceLink<(typeof nodes)[number]>(links)
        .id((n) => n.id)
        .distance(98),
    )
    .force("charge", forceManyBody().strength(-250))
    .force("center", forceCenter())
    .force("spacing", forceCollide(32));
  simulation.tick(85);
  positions.clear();
  for (const { id, x, y, z } of nodes) positions.set(id, new Vector3(x, y, z));
  if (balls) {
    scene.remove(balls);
    balls.dispose();
  }
  balls = new InstancedMesh(geometry, material, Math.max(nodes.length, 1));
  balls.frustumCulled = false;
  scene.add(balls);
  fit();
  invalidate();
}
function draw() {
  frame = 0;
  if (!width || !height || !balls) return;
  camera.updateMatrixWorld();
  const lookup = new Map(props.items.map((i) => [i.id, i]));
  const points: Point[] = [];
  for (const [id, world] of positions) {
    if (!props.shown.has(id)) continue;
    const pos = world.clone().project(camera);
    if (pos.z > 1 || pos.z < -1) continue;
    points.push({
      id,
      x: ((pos.x + 1) * width) / 2,
      y: ((1 - pos.y) * height) / 2,
      z: pos.z,
      color: props.styleOf(lookup.get(id)!).color,
      fixed: id === props.selected || props.pinned.has(id),
    });
  }
  const { groups, arcs } = aggregate(
    points,
    props.items.filter((i) => props.shown.has(i.id)),
    props.radius,
  );
  const pxScale = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
  const matrix = new Matrix4();
  balls.count = groups.length;
  const rendered = groups.map((g, index) => {
    const count = g.members.length;
    const world = new Vector3();
    for (const p of g.members) world.add(positions.get(p.id)!);
    world.divideScalar(count);
    const depth = -world.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const screen = world.clone().project(camera);
    const style = count === 1 ? props.styleOf(lookup.get(g.id)!) : undefined;
    const radius = style
      ? Math.min(30, Math.max(6, (style.size * 0.33) / (pxScale * depth)))
      : 18 + Math.min(10, Math.log2(count));
    const scale = radius * depth * pxScale;
    const colors = [...g.colors].sort((a, b) => b[1] - a[1]);
    const fill = colors[0]![0];
    balls.setMatrixAt(
      index,
      matrix.makeScale(scale, scale, scale).setPosition(world),
    );
    balls.setColorAt(index, new Color(count === 1 ? fill : "#294353"));
    let stop = 0;
    const ring = colors
      .map(
        ([color, n]) =>
          color + " " + stop + "% " + (stop += (100 * n) / count) + "%",
      )
      .join(",");
    return {
      ...g,
      x: ((screen.x + 1) * width) / 2,
      y: ((1 - screen.y) * height) / 2,
      r: radius,
      label: style?.text,
      depth,
      fill,
      ring: "conic-gradient(" + ring + ")",
    };
  });
  balls.instanceMatrix.needsUpdate = true;
  if (balls.instanceColor) balls.instanceColor.needsUpdate = true;
  renderer.render(scene, camera);
  marks.value = rendered.sort((a, b) => b.depth - a.depth);
  emit("clusters", rendered.filter((g) => g.members.length > 1).length);
  const coords = new Map(rendered.map((g) => [g.id, g]));
  const parallels = new Map<string, number>();
  lines.value = arcs.map(({ source, target, edges }) => {
    const a = coords.get(source)!,
      b = coords.get(target)!;
    const key = JSON.stringify([source, target]);
    const lane = parallels.get(key) ?? 0;
    parallels.set(key, lane + 1);
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy) || 1;
    const bend = 14 + lane * 38;
    const cx = (a.x + b.x) / 2 - (dy * bend) / len,
      cy = (a.y + b.y) / 2 + (dx * bend) / len;
    const dist = Math.hypot(b.x - cx, b.y - cy) || 1;
    const ex = b.x + ((cx - b.x) * (b.r + 4)) / dist,
      ey = b.y + ((cy - b.y) * (b.r + 4)) / dist;
    const e = edges[0]!,
      style = props.styleOf(e);
    const loop = a === b,
      offset = a.r + 35 + lane * 18;
    return {
      id: e.id,
      path: loop
        ? "M" +
          a.x +
          " " +
          a.y +
          "c" +
          -offset +
          " " +
          -offset * 1.6 +
          " " +
          offset +
          " " +
          -offset * 1.6 +
          " " +
          a.r +
          " " +
          -a.r
        : "M" + a.x + " " + a.y + "Q" + cx + " " + cy + " " + ex + " " + ey,
      x: loop ? a.x : (a.x + 2 * cx + b.x) / 4,
      y: loop ? a.y - offset * 1.25 : (a.y + 2 * cy + b.y) / 4,
      label:
        edges.length > 1
          ? "×" + edges.length
          : len - a.r - b.r < 6 * style.text.length &&
              e.id !== props.selected &&
              !loop
            ? ""
            : style.text,
      virtual: !!e.via,
      color: props.route.includes(e.id)
        ? "#e18c0e"
        : e.via
          ? "#7559b8"
          : style.color,
      width: e.id === props.selected ? 4 : Math.min(5, style.size),
    };
  });
}
function resize() {
  width = root.value!.clientWidth;
  height = root.value!.clientHeight;
  if (width && height) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    invalidate();
  }
}
onMounted(() => {
  try {
    renderer = new WebGLRenderer({
      canvas: stage.value!,
      alpha: true,
      antialias: true,
    });
  } catch {
    emit("error", "3D needs WebGL 2. Enable hardware acceleration or use 2D.");
    return;
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  orbit = new OrbitControls(camera, root.value!);
  orbit.minDistance = 10;
  orbit.maxDistance = 50000;
  orbit.addEventListener("change", invalidate);
  observer = new ResizeObserver(resize);
  observer.observe(root.value!);
  resize();
  layout();
});
watch(() => props.items, layout);
watch(
  () => [props.shown, props.radius, props.selected, props.route, props.pinned],
  invalidate,
  { deep: true },
);
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  observer?.disconnect();
  orbit?.dispose();
  balls?.dispose();
  geometry.dispose();
  material.dispose();
  renderer?.dispose();
});
async function snapshot(format: "png" | "svg") {
  const svg = root
    .value!.querySelector("svg")!
    .cloneNode(true) as SVGSVGElement;
  const defs = svg.querySelector("defs")!;
  const element = (
    parent: Element,
    tag: string,
    attrs: Record<string, string | number>,
  ) => {
    const el = document.createElementNS(svg.namespaceURI, tag);
    for (const [key, value] of Object.entries(attrs))
      el.setAttribute(key, String(value));
    parent.append(el);
    return el;
  };
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("font-family", "system-ui");
  svg.setAttribute("font-size", "11");
  svg.prepend(element(svg, "rect", { width, height, fill: "#f6fafb" }));
  marks.value.forEach((g, i) => {
    const count = g.members.length;
    const gradient = element(defs, "radialGradient", {
      id: "s" + i,
      cx: "34%",
      cy: "24%",
      r: "76%",
    });
    element(gradient, "stop", { offset: "0%", "stop-color": "#fff" });
    element(gradient, "stop", {
      offset: "27%",
      "stop-color": count > 1 ? "#294353" : g.fill,
    });
    element(gradient, "stop", { offset: "100%", "stop-color": "#092037" });
    const circle = { cx: g.x, cy: g.y, r: g.r };
    element(svg, "circle", {
      ...circle,
      fill: "url(#s" + i + ")",
      stroke: g.id === props.selected ? "#00b4a2" : "white",
      "stroke-width": 2,
    });
    let offset = 0;
    if (count > 1)
      for (const [color, n] of g.colors) {
        element(svg, "circle", {
          ...circle,
          r: g.r + 1,
          pathLength: count,
          "stroke-width": 4,
          stroke: color,
          fill: "none",
          "stroke-dasharray": n + " " + (count - n),
          "stroke-dashoffset": -offset,
        });
        offset += n;
      }
    element(svg, "text", {
      x: g.x,
      y: g.y + (count > 1 ? 4 : g.r + 15),
      "text-anchor": "middle",
      fill: count > 1 ? "white" : "#163543",
      "font-weight": 600,
    }).textContent = count > 1 ? String(count) : g.label!;
  });
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], {
    type: "image/svg+xml",
  });
  if (format === "svg") return blob;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    const ratio = Math.min(2, 4096 / Math.max(width, height));
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  } finally {
    URL.revokeObjectURL(url);
  }
}
defineExpose({ zoom, fit, layout, invalidate, snapshot });
</script>
<template>
  <div ref="root" class="space" aria-label="3D graph">
    <svg width="100%" height="100%">
      <defs>
        <marker
          id="cn-tip"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M0 0L10 5L0 10Z" fill="#728695" />
        </marker>
      </defs>
      <g
        v-for="line in lines"
        :key="line.id"
        @pointerdown.stop
        @click="emit('choose', line.id)"
      >
        <path
          :d="line.path"
          fill="none"
          :stroke="line.color"
          :stroke-dasharray="line.virtual ? '6 4' : undefined"
          :stroke-width="line.width"
          marker-end="url(#cn-tip)"
          opacity=".7"
        />
        <text :x="line.x" :y="line.y" text-anchor="middle" v-if="line.label">
          {{ line.label }}
        </text>
      </g>
    </svg>
    <canvas ref="stage" />
    <button
      v-for="g in marks"
      :key="g.id"
      :class="{
        cluster: g.members.length > 1,
        active: g.id === selected,
        pinned: pinned.has(g.id),
        route: route.includes(g.id),
      }"
      :aria-label="
        g.members.length > 1
          ? 'Zoom into ' + g.members.length + ' nodes'
          : g.label || g.id
      "
      :style="{
        left: g.x + 'px',
        top: g.y + 'px',
        width: 2 * g.r + 'px',
        height: 2 * g.r + 'px',
        '--ring': g.ring,
      }"
      :title="
        g.members.length > 1
          ? g.members.length + ' nodes, ' + g.internal + ' internal links'
          : g.label
      "
      @pointerdown.stop
      @click="open(g)"
      @dblclick="g.members.length === 1 && emit('expand', g.id)"
    >
      <b v-if="g.members.length > 1">{{ g.members.length }}</b><span v-else>{{
        g.label
      }}</span>
    </button>
    <small>Orbit · drag &nbsp; Pan · right drag &nbsp; Zoom · scroll</small>
  </div>
</template>
<style scoped>
.space {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: radial-gradient(ellipse at center, #fff, #eaf2f4);
  touch-action: none;
}
canvas,
svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
canvas,
small {
  pointer-events: none;
}
button {
  position: absolute;
  transform: translate(-50%, -50%);
  border: 0;
  border-radius: 50%;
  background: none;
  color: #fff;
  cursor: pointer;
  padding: 0;
  display: grid;
  place-items: center;
}
.cluster:after {
  content: "";
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  background: var(--ring);
  mask: radial-gradient(closest-side, transparent 83%, black 85%);
}
button:hover,
.active,
button:focus-visible {
  outline: 3px solid #00b4a2;
  outline-offset: 4px;
}
.pinned,
.route {
  box-shadow: 0 0 0 4px #f4ba4b;
}
span,
small {
  position: absolute;
  white-space: nowrap;
  pointer-events: none;
}
span {
  top: calc(100% + 4px);
  color: #163543;
  font: 600 12px system-ui;
  text-shadow:
    0 0 3px #fff,
    0 0 4px #fff;
}
small {
  top: 10px;
  left: 14px;
  color: #527080;
  font: 12px system-ui;
}
g {
  cursor: pointer;
}
text {
  fill: #4a6674;
  font: 10px system-ui;
  paint-order: stroke;
  stroke: #f6fafb;
  stroke-width: 4;
}
</style>

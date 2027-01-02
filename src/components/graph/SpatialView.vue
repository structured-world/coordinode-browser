<script setup lang="ts">
import {
  computed,
  ref,
  shallowRef,
  watch,
  onMounted,
  onBeforeUnmount,
} from "vue";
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
import { navigation } from "../../graph/navigation";
import { clusterMotion } from "../../graph/clusterMotion";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide,
} from "d3-force-3d";
import { aggregate, type Group, type Point } from "../../graph/scene";
import {
  CaptionSpace,
  captionSize,
  centered,
  placeCard,
} from "../../graph/captions";
import type { Item } from "../../graph/graph";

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
// Camera frames change the projection, not the underlying labels or colors.
const visibleScene = computed(() => {
  const styles = new Map<string, ReturnType<typeof props.styleOf>>();
  const edges: Item[] = [];
  for (const item of props.items) {
    if (!props.shown.has(item.id)) continue;
    styles.set(item.id, props.styleOf(item));
    if (item.source) edges.push(item);
  }
  return { styles, edges };
});
let motion: ReturnType<typeof navigation>;
let transitions: ReturnType<typeof clusterMotion>;
const orientation = camera.quaternion.clone();
let settling = false;
function interruptOrbit() {
  if (!settling) return;
  settling = false;
  orbit.saveState();
  orbit.reset();
}
function changed() {
  const pivot = positions.get(props.selected);
  if (
    pivot &&
    props.shown.has(props.selected) &&
    !orientation.equals(camera.quaternion)
  ) {
    // Rotate the pan offset too, so selecting a pivot never snaps it to center.
    const turn = camera.quaternion
      .clone()
      .multiply(orientation.clone().invert());
    const offset = orbit.target.clone().sub(pivot);
    const shift = offset.clone().applyQuaternion(turn).sub(offset);
    orbit.target.add(shift);
    camera.position.add(shift);
  }
  orientation.copy(camera.quaternion);
  invalidate();
}
function projectZoom(factor: number, at: { x: number; y: number }) {
  if (!width || !height) return;
  interruptOrbit();
  const old = camera.zoom;
  const next = Math.max(0.1, Math.min(64, old * factor));
  const hit = marks.value.findLast(
    (g) => Math.hypot(g.x - at.x, g.y - at.y) <= g.r + 4,
  );
  const depth = hit?.depth ?? camera.position.distanceTo(orbit.target);
  const unit =
    ((2 * depth * Math.tan((camera.fov * Math.PI) / 360)) / height) *
    (1 / old - 1 / next);
  const shift = new Vector3(at.x - width / 2, height / 2 - at.y, 0)
    .multiplyScalar(unit)
    .applyQuaternion(camera.quaternion);
  camera.position.add(shift);
  orbit.target.add(shift);
  setZoom(next);
}
function setZoom(value: number) {
  camera.zoom = value;
  orbit.panSpeed = 1 / value;
  camera.updateProjectionMatrix();
  invalidate();
}
let renderer: WebGLRenderer,
  orbit: OrbitControls,
  balls: InstancedMesh,
  observer: ResizeObserver;
const geometry = new SphereGeometry(1, 24, 16),
  material = new MeshStandardMaterial({ roughness: 0.38 });
const measure = document.createElement("canvas").getContext("2d")!;
const cards = shallowRef<
  {
    id: string;
    text: string;
    color: string;
    font: number;
    x: number;
    y: number;
    w: number;
    h: number;
    slot: number;
    anchorX: number;
    anchorY: number;
  }[]
>([]);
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
  motion.stop();
  interruptOrbit();
  const visible: Vector3[] = [];
  for (const [id, p] of positions) if (props.shown.has(id)) visible.push(p);
  frameNodes(visible);
}
function frameNodes(points: Vector3[], fly = false) {
  if (!points.length || !width || !height) {
    invalidate();
    return;
  }
  cards.value = [];
  const center = new Vector3();
  for (const p of points) center.add(p);
  center.divideScalar(points.length);
  const direction = new Vector3(0, 0, 1);
  const halfFov = (camera.fov * Math.PI) / 360;
  let distance: number;
  if (points.length === 2) {
    // View the pair broadside. Both centers then have equal depth even
    // when the original camera was looking straight down the link.
    const delta = points[1]!.clone().sub(points[0]!);
    const across = Math.hypot(delta.x, delta.z);
    if (across) direction.set(-delta.z, 0, delta.x).normalize();
    const horizontal = Math.min(
      height * 0.82,
      Math.max(width * 0.4, width - 220),
    );
    const vertical = Math.max(height * 0.4, height - 136);
    distance =
      (height / (2 * Math.tan(halfFov))) *
      Math.max(across / horizontal, Math.abs(delta.y) / vertical);
  } else {
    let radius = 24;
    for (const p of points) radius = Math.max(radius, p.distanceTo(center));
    distance =
      ((radius / Math.sin(halfFov)) * 1.1) / Math.min(1, camera.aspect);
  }
  // Keep the entire scene in front of the camera when framing a subgroup.
  const framingDistance = Math.max(orbit.minDistance, distance);
  let eyeDistance = framingDistance;
  for (const [id, point] of positions)
    if (props.shown.has(id))
      eyeDistance = Math.max(
        eyeDistance,
        point.distanceTo(center) + orbit.minDistance,
      );
  const from = orbit.target.clone();
  const startDistance = camera.position.distanceTo(from);
  const startZoom = camera.zoom;
  if (fly && points.length !== 2)
    direction.copy(camera.position).sub(from).normalize();
  const start = camera.quaternion.clone();
  const end = camera.clone();
  end.position.copy(center).add(direction);
  end.lookAt(center);
  function apply(t: number) {
    orbit.target.lerpVectors(from, center, t);
    camera.quaternion.slerpQuaternions(start, end.quaternion, t);
    orientation.copy(camera.quaternion);
    camera.position
      .set(0, 0, startDistance * (1 - t) + eyeDistance * t)
      .applyQuaternion(camera.quaternion)
      .add(orbit.target);
    setZoom(startZoom * (eyeDistance / framingDistance / startZoom) ** t);
    if (t === 1) orbit.update();
  }
  if (fly) motion.fly(apply);
  else apply(1);
}
function zoom(factor: number) {
  motion.zoom(factor);
}
function open(g: Group) {
  if (g.members.length === 1) {
    emit("choose", g.id);
    return;
  }
  zoomTo(g.members.map((p) => p.id));
}
function zoomTo(ids: string[]) {
  interruptOrbit();
  frameNodes(
    ids.flatMap((id) => positions.get(id) ?? []),
    true,
  );
}
function focus(event: MouseEvent, id: string) {
  if (event.shiftKey) emit("expand", id);
  else zoomTo([id]);
}
function layout() {
  if (!renderer) return;
  transitions.reset();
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
  if (settling) settling = orbit.update();
  camera.updateMatrixWorld();
  const { styles, edges } = visibleScene.value;
  const pos = new Vector3();
  const points: Point[] = [];
  for (const [id, world] of positions) {
    const style = styles.get(id);
    if (!style) continue;
    pos.copy(world).project(camera);
    if (pos.z > 1 || pos.z < -1) continue;
    points.push({
      id,
      x: ((pos.x + 1) * width) / 2,
      y: ((1 - pos.y) * height) / 2,
      z: pos.z,
      color: style.color,
      fixed: id === props.selected || props.pinned.has(id),
    });
  }
  const { groups, arcs } = aggregate(points, edges, props.radius);
  const pxScale =
    (2 * Math.tan((camera.getEffectiveFOV() * Math.PI) / 360)) / height;
  const matrix = new Matrix4();
  balls.count = groups.length;
  const rendered = groups.map((g, index) => {
    const count = g.members.length;
    const world = new Vector3();
    for (const p of g.members) world.add(positions.get(p.id)!);
    world.divideScalar(count);
    const depth = -world.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const screen = world.clone().project(camera);
    const style = count === 1 ? styles.get(g.id)! : undefined;
    const projectedRadius = style ? (style.size * 0.33) / (pxScale * depth) : 0;
    const radius = style
      ? Math.min(30, Math.max(6, projectedRadius))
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
      font: captionSize(
        projectedRadius,
        g.id === props.selected || props.pinned.has(g.id),
      ),
      label: style?.text,
      depth,
      fill,
      ring: "conic-gradient(" + ring + ")",
    };
  });
  transitions.update(rendered);
  balls.instanceMatrix.needsUpdate = true;
  if (balls.instanceColor) balls.instanceColor.needsUpdate = true;
  renderer.render(scene, camera);
  marks.value = rendered.sort((a, b) => b.depth - a.depth);
  const space = new CaptionSpace();
  space.reserve({ x1: 0, y1: 0, x2: 280, y2: 32 });
  space.reserve({ x1: 0, y1: height - 62, x2: 200, y2: height });
  space.reserve({ x1: width - 140, y1: height - 62, x2: width, y2: height });
  for (const g of rendered) {
    const size = 2 * g.r + 10;
    space.reserve(centered(g.x, g.y, size, size));
  }
  const previous = new Map(cards.value.map((c) => [c.id, c.slot]));
  const placed: typeof cards.value = [];
  for (let i = rendered.length - 1; i >= 0; i--) {
    const g = rendered[i]!;
    if (!g.label || !g.font) continue;
    measure.font = "600 " + g.font + "px system-ui";
    const w = Math.ceil(measure.measureText(g.label).width) + 24;
    const h = g.font + 12;
    const pos = placeCard(space, width, height, g, w, h, previous.get(g.id));
    if (!pos) continue;
    placed.push({
      ...pos,
      w,
      h,
      id: g.id,
      text: g.label,
      font: g.font,
      color: g.fill,
      anchorX: g.x,
      anchorY: g.y,
    });
  }
  cards.value = placed;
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
      style = styles.get(e.id)!;
    const loop = a === b,
      offset = a.r + 35 + lane * 18;
    const x = loop ? a.x : (a.x + 2 * cx + b.x) / 4;
    const y = loop ? a.y - offset * 1.25 : (a.y + 2 * cy + b.y) / 4;
    const text = edges.length > 1 ? "×" + edges.length : style.text;
    measure.font = "12px system-ui";
    const box = centered(x, y, measure.measureText(text).width + 8, 18);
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
      x,
      y,
      label:
        text &&
        box.x1 >= 0 &&
        box.y1 >= 0 &&
        box.x2 <= width &&
        box.y2 <= height &&
        space.place(box)
          ? text
          : "",
      virtual: !!e.via,
      color: props.route.includes(e.id) ? "#e18c0e" : style.color,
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
  motion = navigation(root.value!, projectZoom);
  transitions = clusterMotion(root.value!.parentElement!);
  orbit = new OrbitControls(camera, root.value!);
  orbit.minDistance = 10;
  orbit.maxDistance = 50000;
  // OrbitControls handles native two-finger and middle-button gestures.
  orbit.zoomToCursor = true;
  orbit.enableDamping = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  orbit.dampingFactor = 0.24;
  orbit.addEventListener("start", () => {
    motion.stop();
    settling = orbit.enableDamping;
  });
  orbit.addEventListener("end", () => {
    settling = orbit.enableDamping;
    invalidate();
  });
  orbit.addEventListener("change", changed);
  observer = new ResizeObserver(resize);
  observer.observe(root.value!);
  resize();
  layout();
});
watch([() => props.items, () => props.shown], ([items], [before]) => {
  if (items !== before) layout();
  else fit();
});
watch(
  () => [props.radius, props.selected, props.route, props.pinned],
  invalidate,
  { deep: true },
);
onBeforeUnmount(() => {
  motion?.dispose();
  transitions?.reset();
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
    if (count > 1)
      element(svg, "text", {
        x: g.x,
        y: g.y + 4,
        "text-anchor": "middle",
        fill: "white",
        "font-weight": 600,
      }).textContent = String(count);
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
function clusters() {
  return marks.value
    .filter((g) => g.members.length > 1)
    .map((g) => g.members.map((p) => p.id));
}
defineExpose({ zoom, fit, layout, invalidate, snapshot, clusters, zoomTo });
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
        <text
          :x="line.x"
          :y="line.y"
          text-anchor="middle"
          dominant-baseline="central"
          font-size="12"
          font-family="system-ui"
          fill="#415f70"
          paint-order="stroke"
          stroke="#f6fafb"
          stroke-width="4"
          v-if="line.label"
        >
          {{ line.label }}
        </text>
      </g>
      <line
        v-for="card in cards"
        :key="'leader:' + card.id"
        :x1="card.anchorX"
        :y1="card.anchorY"
        :x2="card.x"
        :y2="card.y"
        :stroke="card.color"
        stroke-width="1.25"
        opacity=".75"
        pointer-events="none"
      />
      <g
        v-for="card in cards"
        :key="'name:' + card.id"
        class="nameplate"
        @pointerdown.stop
        @click="emit('choose', card.id)"
        @dblclick="focus($event, card.id)"
      >
        <rect
          :x="card.x - card.w / 2"
          :y="card.y - card.h / 2"
          :width="card.w"
          :height="card.h"
          :rx="card.h / 2"
          fill="white"
          fill-opacity=".97"
          :stroke="card.color"
          :stroke-opacity="card.id === selected ? 1 : 0.45"
          :stroke-width="card.id === selected ? 2 : 1"
        />
        <circle
          :cx="card.x - card.w / 2 + 9"
          :cy="card.y"
          r="3.5"
          :fill="card.color"
        />
        <text
          :x="card.x + 4"
          :y="card.y"
          text-anchor="middle"
          dominant-baseline="central"
          font-weight="600"
          font-family="system-ui"
          :font-size="card.font"
          fill="#163543"
        >
          {{ card.text }}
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
      @dblclick="g.members.length === 1 && focus($event, g.id)"
    >
      <b v-if="g.members.length > 1">{{ g.members.length }}</b>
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
  user-select: none;
  -webkit-user-select: none;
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
small {
  position: absolute;
  white-space: nowrap;
  pointer-events: none;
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
.nameplate:hover rect {
  stroke-opacity: 1;
  stroke-width: 2;
}
</style>

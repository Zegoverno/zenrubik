// The cube on screen: draws a state from core/cube.js, animates turns, lets the player orbit.
// It never decides anything about the cube: a state goes in (setState), turns to play go in (play), and
// the picture ends up exactly on the state the model has.
import {
  AmbientLight, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Quaternion, Raycaster, RingGeometry,
  Scene, Shape, ShapeGeometry, CanvasTexture, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, MathUtils,
} from 'three';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { FACES, STICKERS, solved, toString } from '../core/cube.js';
import { CUBIES, turnOf } from './turn.js';

/** U R F D L B: white, red, green, yellow, orange, blue. */
export const COLORS = ['#f2f2ee', '#d62f26', '#1a9b52', '#f4c20d', '#f57a1a', '#1f5fc4'];
const INK = ['#1b1b1d', '#ffffff', '#ffffff', '#1b1b1d', '#1b1b1d', '#ffffff'];
const FIT = 3.16;                         // radius of the sphere the cube must fit in, with room to turn
const HOME = new Vector3(1, 0.85, 1.25).normalize();

const roundedSquare = (size, r) => {
  const h = size / 2, s = new Shape();
  s.moveTo(-h + r, -h); s.lineTo(h - r, -h); s.quadraticCurveTo(h, -h, h, -h + r); s.lineTo(h, h - r); s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h); s.quadraticCurveTo(-h, h, -h, h - r); s.lineTo(-h, -h + r); s.quadraticCurveTo(-h, -h, -h + r, -h);
  const g = new ShapeGeometry(s, 6), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / size + 0.5, p.getY(i) / size + 0.5);
  return g;
};

function letterTexture(letter, bg, ink) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 128, 128);
  x.fillStyle = ink; x.font = '700 78px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(letter, 64, 70);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

const slotKey = (pos, normal) => `${pos}|${normal}`;
const slots = new Map(STICKERS.map(({ pos, normal }, i) => [slotKey(pos, normal), i]));
const grid = v => v.toArray().map(Math.round);

const facingCorner = camera => camera.position.toArray().map(v => v < 0 ? -1 : 1);

const ease = t => (1 - Math.cos(Math.PI * t)) / 2;

export class CubeScene {
  #loop = now => this.#frame(now);

  /**
   * @param {HTMLElement} host   where the canvas goes
   * @param {{ onIdle?: () => void, onShown?: (state: string) => void, reducedMotion?: () => boolean }} opts
   */
  constructor(host, opts = {}) {
    this.host = host; this.opts = opts;
    this.queue = []; this.turning = null; this.active = false; this.now = 0; this.labels = false; this.dirty = true; this.dead = false;

    const r = this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.canvas = r.domElement;
    host.appendChild(this.canvas);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(32, 1, 0.1, 100);
    this.scene.add(new AmbientLight('#ffffff', 1.1), new HemisphereLight('#ffffff', '#8a8f98', 1.0));
    const key = new DirectionalLight('#ffffff', 1.5); key.position.set(4, 7, 5);
    const fill = new DirectionalLight('#ffffff', 0.6); fill.position.set(-5, -2, -4);
    this.scene.add(key, fill);

    this.#build();
    const shaftGeometry = new CylinderGeometry(0.055, 0.055, 0.20, 24);
    const tipGeometry = new ConeGeometry(0.128, 0.22, 32);
    this.sideMarkers = [...FACES].map((face, i) => {
      const normal = new Vector3(...turnOf(face).axis);
      const color = new Color(COLORS[i]);
      const surface = new MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.12, roughness: 0.52,
      });
      const mesh = new Group();
      const shaft = new Mesh(shaftGeometry, surface);
      shaft.position.y = -0.095;
      const tip = new Mesh(tipGeometry, surface);
      tip.position.y = 0.105;
      mesh.add(shaft, tip);
      this.scene.add(mesh);
      return { normal, mesh };
    });
    this.selectionNormal = new Vector3(0, 0, 1);
    this.selection = new Group();
    // Four small corner marks, inset so the selected face keeps its silhouette.
    const mark = (width, color, z) => {
      const length = 0.27, half = width / 2;
      const shape = new Shape();
      shape.moveTo(-half, -half); shape.lineTo(length, -half);
      shape.lineTo(length, half); shape.lineTo(half, half);
      shape.lineTo(half, length); shape.lineTo(-half, length); shape.closePath();
      const geometry = new ShapeGeometry(shape);
      const material = new MeshBasicMaterial({ color });
      for (let i = 0; i < 4; i++) {
        const corner = new Mesh(geometry, material);
        corner.position.set(...[[-1.34, -1.34], [1.34, -1.34], [1.34, 1.34], [-1.34, 1.34]][i], z);
        corner.rotation.z = i * Math.PI / 2;
        this.selection.add(corner);
      }
    };
    mark(0.062, '#202325', 0);
    mark(0.026, '#f6f5f1', 0.003);
    this.scene.add(this.selection);
    this.forceMarker = new Group();
    for (const [radius, color, z] of [[0.081, '#202325', 0], [0.046, '#f6f5f1', 0.003]]) {
      const dot = new Mesh(new CircleGeometry(radius, 24), new MeshBasicMaterial({ color }));
      dot.position.z = z;
      this.forceMarker.add(dot);
    }
    this.scene.add(this.forceMarker);

    this.oppositeHost = opts.oppositeHost;
    if (this.oppositeHost) {
      this.oppositeCamera = new PerspectiveCamera(this.camera.fov, 1, 0.1, 100);
      this.oppositeRenderer = new WebGLRenderer({ antialias: true, alpha: true });
      this.oppositeRenderer.setPixelRatio(r.getPixelRatio());
      this.oppositeHost.appendChild(this.oppositeRenderer.domElement);
    }

    this.controls = new TrackballControls(this.camera, this.canvas);
    Object.assign(this.controls, { noPan: true, noZoom: true, staticMoving: true, rotateSpeed: 3.0 });
    this.controls.addEventListener('change', () => { this.dirty = true; });
    this.canvas.style.touchAction = 'none';

    this.resize = this.resize.bind(this);
    this.ro = new ResizeObserver(this.resize); this.ro.observe(host);
    this.resetView();
    this.resize();
    this.raf = requestAnimationFrame(this.#loop);
  }

  #build() {
    this.root = new Group(); this.scene.add(this.root);
    const bodyGeo = new RoundedBoxGeometry(0.94, 0.94, 0.94, 3, 0.08);
    const dark = new MeshStandardMaterial({ color: '#16171a', roughness: 0.7, metalness: 0 });
    // No fixed inner box: its corners poke through the gap beside a turning layer.
    const plain = COLORS.map(c => new MeshBasicMaterial({ color: new Color(c) }));
    const lettered = COLORS.map((c, i) => new MeshBasicMaterial({ map: letterTexture(FACES[i], c, INK[i]) }));
    this.mats = { plain, lettered };
    const tile = roundedSquare(0.8, 0.14);
    this.cubies = new Map();
    for (const pos of CUBIES) {
      const g = new Group(); g.position.set(...pos);
      g.add(new Mesh(bodyGeo, dark));
      this.cubies.set(pos.join(), g); this.root.add(g);
    }
    const edgeRing = new RingGeometry(0.27, 0.31, 36);
    const rim = new MeshBasicMaterial({ color: '#242424' });
    const innerRing = new RingGeometry(0.28, 0.30, 36);
    const highlight = new MeshBasicMaterial({ color: '#fff5d1' });
    this.stickers = STICKERS.map(({ pos, normal }, i) => {
      const m = new Mesh(tile, this.mats.plain[0]);
      m.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...normal));
      m.position.set(...normal).multiplyScalar(0.48);
      this.cubies.get(pos.join()).add(m);
      const marker = new Mesh(edgeRing, rim);
      const inner = new Mesh(innerRing, highlight);
      inner.position.z = 0.001;
      marker.add(inner);
      marker.position.z = 0.004;
      marker.visible = false;
      m.add(marker);
      return { mesh: m, marker, normal: new Vector3(...normal), color: Math.floor(i / 9) };
    });
    this.homeCubies = [...this.cubies.values()];
    this.#paint();
  }

  #paint() {
    const set = this.labels ? this.mats.lettered : this.mats.plain;
    this.stickers.forEach(({ mesh, color }) => { mesh.material = set[color]; });
    this.dirty = true;
  }

  // Read the settled picture from each sticker's actual cubie transform.
  get shown() {
    const facelets = new Uint8Array(54);
    for (const { mesh, normal, color } of this.stickers) {
      const cubie = mesh.parent;
      const key = slotKey(grid(cubie.position), grid(normal.clone().applyQuaternion(cubie.quaternion)));
      facelets[slots.get(key)] = color;
    }
    return toString(facelets);
  }
  setGuideTarget(colors) {
    const target = colors?.length ? this.stickers.find(({ mesh, color }) => {
      if (color !== colors[0]) return false;
      const piece = this.stickers.filter(s => s.mesh.parent === mesh.parent);
      return piece.length === colors.length && colors.every(c => piece.some(s => s.color === c));
    }) : null;
    let changed = false;
    for (const { mesh, marker } of this.stickers) {
      const visible = Boolean(target && mesh.parent === target.mesh.parent);
      if (visible !== marker.visible) { marker.visible = visible; changed = true; }
    }
    if (changed) this.dirty = true;
  }

  get busy() { return !!this.turning || this.queue.length > 0; }

  /** Snap to a state: drops any turns in flight. */
  setState(state = solved()) {
    this.#finishTurn(false);
    this.queue = []; this.active = false;
    this.cubies.clear();
    this.homeCubies.forEach((cubie, i) => {
      cubie.position.set(...CUBIES[i]);
      cubie.quaternion.identity();
      this.cubies.set(CUBIES[i].join(), cubie);
    });
    // The saved game stores facelets, not mesh identities. Seed the visual pieces
    // on load/reset; ordinary turns never change a sticker's color.
    this.stickers.forEach((sticker, i) => { sticker.color = state[i]; });
    this.#paint();
    this.#shown();
  }

  /** Animate these moves one after another, from the state being shown; `ms` is one turn's time. */
  play(moves, ms = this.opts.turnMs ?? 1050) {
    for (const move of moves) this.queue.push({ move, ms });
    if (moves.length) this.active = true;
    this.dirty = true;
  }

  setLabels(on) { this.labels = !!on; this.#paint(); }

  selectFace(face) {
    this.selectionNormal.set(...turnOf(face).axis);
    this.selection.position.copy(this.selectionNormal).multiplyScalar(1.5);
    this.selection.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), this.selectionNormal);
    this.dirty = true;
  }

  /** Follow the two edges meeting at the visible corner of the selected face. */
  arrowDirections(face) {
    const normal = turnOf(face).axis;
    const axis = new Vector3(...normal);
    const camera = axis.dot(this.camera.position) >= 0 ? this.camera : this.oppositeCamera ?? this.camera;
    if (camera !== this.camera) {
      camera.position.copy(this.camera.position).negate();
      camera.up.copy(this.camera.up);
      camera.lookAt(0, 0, 0);
    }
    camera.updateMatrixWorld();

    const eye = camera.position.toArray();
    const corner = facingCorner(camera);
    const edges = [0, 1, 2].filter(i => normal[i] === 0)
      .sort((a, b) => Math.abs(eye[b]) - Math.abs(eye[a]));
    const motions = edges.map(i => {
      // Project a short counterclockwise step at the midpoint of this edge.
      const from = axis.clone().multiplyScalar(1.5);
      from.setComponent(i, corner[i] * 1.5);
      const to = from.clone().applyAxisAngle(axis, 0.02);
      const delta = to.project(camera).sub(from.project(camera));
      return new Vector2(delta.x * camera.aspect, delta.y);
    });
    const [near, far] = motions;
    const component = key => Math.abs(near[key]) >= near.length() * 0.22 ? near[key] : far[key];
    const mirrorY = camera === this.oppositeCamera ? -1 : 1;
    const vertical = (face === 'D' ? -1 : 1) * mirrorY * component('y');
    return [component('x') >= 0 ? 'ArrowRight' : 'ArrowLeft', vertical >= 0 ? 'ArrowUp' : 'ArrowDown'];
  }

  /** The world-facing side of the sticker tapped in the viewport. */
  faceAt(x, y, opposite = false) {
    if (this.busy) return null;
    const canvas = opposite ? this.oppositeRenderer?.domElement : this.canvas;
    const camera = opposite ? this.oppositeCamera : this.camera;
    if (!canvas || !camera) return null;
    const box = canvas.getBoundingClientRect();
    const ray = new Raycaster();
    const sy = 1 - 2 * (y - box.top) / box.height;
    ray.setFromCamera(new Vector2(2 * (x - box.left) / box.width - 1, opposite ? -sy : sy), camera);
    // Test cubie bodies too so a ray cannot see through a dark border to a sticker behind it.
    const hit = ray.intersectObject(this.root, true)[0];
    if (!hit?.face) return null;
    const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    const axes = [n.y, n.x, n.z, -n.y, -n.x, -n.z];
    const best = Math.max(...axes);
    return best > 0.85 ? FACES[axes.indexOf(best)] : null;
  }

  centerCorner() {
    this.controls.update();
    const distance = this.camera.position.length();
    this.camera.position.set(...facingCorner(this.camera)).setLength(distance);
    this.camera.lookAt(0, 0, 0);
    this.controls.update();
    this.dirty = true;
  }

  resetView() {
    this.controls?.update();
    this.controls?.reset();
    this.camera.up.set(0, 1, 0);
    this.camera.position.copy(HOME).multiplyScalar(this.distance ?? 9);
    this.controls?.target.set(0, 0, 0);
    this.camera.lookAt(0, 0, 0);
    this.controls?.update();
    this.dirty = true;
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%'; this.canvas.style.height = '100%';
    this.camera.aspect = w / h;
    // distance at which the whole cube fits the narrower of the two fields of view
    const vfov = MathUtils.degToRad(this.camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    this.distance = FIT / Math.sin(Math.min(vfov, hfov) / 2);
    this.camera.position.setLength(this.distance);
    this.camera.updateProjectionMatrix();
    this.controls?.handleResize();
    if (this.oppositeRenderer) {
      const side = Math.max(1, this.oppositeHost.clientWidth);
      this.oppositeRenderer.setSize(side, side, false);
    }
    this.dirty = true;
  }

  #startTurn() {
    const next = this.queue.shift();
    if (!next) return;
    const { move, ms } = next, t = turnOf(move);
    this.opts.onTurn?.(move, ms);
    const pivot = new Group(); this.root.add(pivot);
    for (const pos of t.cubies) pivot.add(this.cubies.get(pos.join()));
    this.turning = { t, pivot, start: this.now, ms: Math.max(60, ms), axis: new Vector3(...t.axis) };
    if (this.opts.reducedMotion?.() || ms <= 0) this.#finishTurn();
  }

  #finishTurn(apply_ = true) {
    const k = this.turning; if (!k) return;
    this.turning = null;
    const pieces = [...k.pivot.children];
    if (apply_) {
      const rotation = new Quaternion().setFromAxisAngle(k.axis, k.t.angle);
      for (const c of pieces) this.cubies.delete(c.position.toArray().join());
      for (const c of pieces) {
        c.position.applyQuaternion(rotation).round();
        c.quaternion.premultiply(rotation).normalize();
        this.cubies.set(c.position.toArray().join(), c);
      }
    }
    for (const c of pieces) this.root.add(c);
    this.root.remove(k.pivot);
    this.dirty = true;
  }

  #shown() { this.opts.onShown?.(this.shown); }

  #frame(now) {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.#loop);
    this.now = now;
    const k = this.turning;
    if (k) {
      const p = Math.min(1, (now - k.start) / k.ms);
      k.pivot.quaternion.setFromAxisAngle(k.axis, k.t.angle * ease(p));
      this.dirty = true;
      if (p >= 1) this.#finishTurn();
    }
    while (!this.turning && this.queue.length) this.#startTurn();   // reduced motion drains here, in one go
    if (this.active && !this.turning && !this.queue.length) { this.active = false; this.#shown(); this.opts.onIdle?.(); }
    this.controls.update();
    if (this.dirty) {
      this.dirty = false;
      this.opts.onOrientation?.(this.#mapOrientation());
      this.#placeSideMarkers(this.camera);
      this.#renderView(this.renderer, this.camera);
      if (this.oppositeRenderer) {
        const camera = this.oppositeCamera;
        camera.position.copy(this.camera.position).negate();
        camera.up.copy(this.camera.up);
        camera.lookAt(0, 0, 0);
        this.#renderView(this.oppositeRenderer, camera);
      }
    }
  }

  /** The nearest corner, laid out as top/left/right, then its opposite. */
  #mapOrientation() {
    const [x, y, z] = facingCorner(this.camera);
    const facing = new Vector3(x, y, z).normalize();
    const right = this.camera.up.clone().cross(facing).normalize();
    const up = facing.clone().cross(right);
    const faces = [
      { face: x > 0 ? 'R' : 'L', normal: new Vector3(x, 0, 0) },
      { face: y > 0 ? 'U' : 'D', normal: new Vector3(0, y, 0) },
      { face: z > 0 ? 'F' : 'B', normal: new Vector3(0, 0, z) },
    ];
    faces.sort((a, b) => up.dot(b.normal) - up.dot(a.normal));
    const top = faces.shift();
    faces.sort((a, b) => right.dot(a.normal) - right.dot(b.normal));
    const near = [top, ...faces].map(({ face }) => face).join('');
    const opposite = { U: 'D', D: 'U', F: 'B', B: 'F', R: 'L', L: 'R' };
    return near + [...near].map(face => opposite[face]).join('');
  }

  #placeSideMarkers(camera) {
    const sight = camera.position.clone().normalize();
    const right = camera.up.clone().cross(sight).normalize();
    const up = sight.clone().cross(right);
    const used = [];
    // Position opposite colors as pairs. Even an axis pointing straight
    // into the camera gets two separated markers instead of disappearing.
    for (let i = 0; i < 3; i++) {
      const { normal, mesh } = this.sideMarkers[i];
      const x = normal.dot(right), y = normal.dot(up);
      const base = x * x + y * y > 0.0025 ? Math.atan2(y, x) : Math.PI / 4;
      let angle = base;
      for (const offset of [0, 0.19, -0.19, 0.38, -0.38, 0.57, -0.57]) {
        angle = base + offset;
        if (used.every(a => Math.abs(Math.sin(angle - a)) >= 0.17)) break;
      }
      used.push(angle);
      mesh.position.copy(right).multiplyScalar(2.87 * Math.cos(angle))
        .addScaledVector(up, 2.87 * Math.sin(angle));
      this.sideMarkers[i + 3].mesh.position.copy(mesh.position).negate();
    }
  }

  #renderView(renderer, camera) {
    // All markers point inward. A hidden face keeps its landmark, but its
    // arrow leans away in depth instead of reversing on the screen.
    camera.updateMatrixWorld();
    const showArrows = camera !== this.oppositeCamera || !this.opts.compactOpposite?.();
    for (const { mesh, normal } of this.sideMarkers) {
      mesh.visible = showArrows;
      if (!showArrows) continue;
      const from = mesh.position.clone().project(camera);
      const visible = normal.dot(camera.position) > 1.49;
      const direction = visible
        ? normal.clone().multiplyScalar(1.5).project(camera).sub(from)
        : from.negate();
      const angle = Math.atan2(direction.y, direction.x * camera.aspect);
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(angle - Math.PI / 2);
      mesh.rotateX(visible ? 0.20 : -0.36);
      mesh.scale.setScalar(visible ? 1 : 0.90);
    }
    this.selection.visible = !this.busy && this.selectionNormal.dot(camera.position) > 1.5;
    this.forceMarker.visible = this.selection.visible;
    if (this.forceMarker.visible) {
      const corner = facingCorner(camera);
      const normal = this.selectionNormal.toArray();
      this.forceMarker.position.set(...normal.map((n, i) => n ? n * 1.505 : corner[i] * 1.20));
      this.forceMarker.quaternion.copy(this.selection.quaternion);
    }
    renderer.render(this.scene, camera);
  }

  dispose() {
    this.oppositeRenderer?.dispose();
    this.oppositeRenderer?.domElement.remove();
    this.dead = true; cancelAnimationFrame(this.raf); this.ro.disconnect(); this.controls.dispose(); this.renderer.dispose(); this.canvas.remove();
  }
}

import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { clamp, mix, pointAt, type Path, type XZ } from './path.ts';

interface Grid { w: number; h: number; x0: number; z0: number; x1: number; z1: number }
export interface Terrain { near: Grid; far: Grid; nearH: Uint16Array; farH: Uint16Array }
export type Zone = [number, number, 'e' | 'm' | 'h'];

/** One moment of the climb. `over` and `top` blend towards the whole-mountain and the summit view. */
export interface View { s: number; alt: number; az: number; over: number; top: number; look: number }

const U = 0.01; // one scene unit is 100 m
const smooth = (t: number) => t * t * (3 - 2 * t);

export function heights(t: Terrain): (x: number, z: number) => number {
  const read = (g: Grid, d: Uint16Array, x: number, z: number) => {
    const fx = clamp(((x - g.x0) / (g.x1 - g.x0)) * (g.w - 1), 0, g.w - 1.001);
    const fz = clamp(((z - g.z0) / (g.z1 - g.z0)) * (g.h - 1), 0, g.h - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.w + i;
    return (mix(mix(d[k], d[k + 1], u), mix(d[k + g.w], d[k + g.w + 1], u), v)) / 10;
  };
  const n = t.near;
  return (x, z) => { // the detailed middle melts into the rough surroundings over its outer 500 m
    const edge = Math.min(x - n.x0, n.x1 - x, z - n.z0, n.z1 - z);
    if (edge >= 500) return read(n, t.nearH, x, z);
    const far = read(t.far, t.farH, x, z);
    if (edge <= 0) return far;
    return mix(far, read(n, t.nearH, x, z), smooth(edge / 500));
  };
}

// Sky by sun height in degrees. Dawn colours are sampled from the photos taken at Yaw 4 on 31 December 2026.
// Order: horizon, just above it, low, middle, high, overhead, then the haze below the horizon.
const SKY: [number, string[]][] = [
  [-30, ['#0c1019', '#0b0f18', '#0a0d16', '#090c14', '#080a11', '#06080e', '#07090d']],
  [-15, ['#1b1c26', '#171a25', '#131722', '#10131d', '#0d1019', '#0a0c13', '#0a0b10']],
  [-8, ['#cf6a30', '#aa8a62', '#7c8479', '#585e64', '#31343b', '#1a1a20', '#15161a']],
  [-4.5, ['#e08a3e', '#e6d29c', '#bcafa9', '#8b8c9f', '#5b6680', '#3b475e', '#565a62']],
  [-0.8, ['#e8853f', '#e5c187', '#d3c4a6', '#bebcb5', '#a1a7ad', '#868e9b', '#777a80']],
  [2, ['#f0a052', '#f9d692', '#d6d4ca', '#b9c0c4', '#949caa', '#7c8495', '#85878d']],
  [10, ['#e3d6bd', '#d9d9d0', '#c0cfd8', '#a3bfd3', '#80a8c8', '#5f8db6', '#a3a9a8']],
  [30, ['#d2dde2', '#c0d3de', '#a5c5d9', '#86b1cf', '#669cc4', '#4a84b4', '#b3bfc2']],
];

function skyAt(alt: number): THREE.Color[] {
  let i = 1;
  while (i < SKY.length - 1 && SKY[i][0] < alt) i++;
  const [a, ca] = SKY[i - 1], [b, cb] = SKY[i];
  const t = clamp((alt - a) / (b - a));
  return ca.map((c, k) => new THREE.Color(c).lerp(new THREE.Color(cb[k]), t));
}

const ZONE = { e: '#ffffff', m: '#ffd23f', h: '#ff4d3d' };

export class Scene {
  readonly labels: { at: THREE.Vector3; el: HTMLElement; s: number }[] = [];
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(52, 1, 0.02, 900);
  private readonly h: (x: number, z: number) => number;
  private readonly sun = new THREE.DirectionalLight('#fff', 0);
  private readonly sky = new THREE.HemisphereLight('#fff', '#222', 0.2);
  private readonly moon = new THREE.DirectionalLight('#8fa9d8', 0); // a half moon was high in the south
  private readonly lamp = new THREE.SpotLight('#ffd9b8', 0, 5, 0.62, 0.9, 1.2);
  private readonly dome: THREE.ShaderMaterial;
  private readonly contour = { value: 0 };
  private readonly dot: THREE.Sprite;
  private readonly stars: THREE.Points;
  private path!: Path;
  private dirs: XZ[] = [];
  private lines: { full: Line2; done: Line2 } | null = null;
  private segs = 0;
  private readonly mats: LineMaterial[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, terrain: Terrain) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.h = heights(terrain);
    this.scene.fog = new THREE.FogExp2('#000', 0.01);
    this.scene.add(this.ground(terrain.near, terrain.nearH, null), this.ground(terrain.far, terrain.farH, terrain.near));
    this.scene.add(this.sun, this.sun.target, this.sky, this.moon, this.moon.target, this.lamp, this.lamp.target);

    this.dome = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { c: { value: skyAt(-30) }, dir: { value: new THREE.Vector3(0, -1, 0) }, disc: { value: 0 } },
      vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec3 d;uniform vec3 c[7];uniform vec3 dir;uniform float disc;
        void main(){vec3 n=normalize(d);float e=degrees(asin(clamp(n.y,-1.,1.)));
        float side=.5+.5*dot(normalize(n.xz+1e-5),normalize(dir.xz+1e-5));
        float x=e+1.;
        vec3 k=mix(c[0],c[1],smoothstep(0.,4.,x));k=mix(k,c[2],smoothstep(4.,10.,x));k=mix(k,c[3],smoothstep(10.,20.,x));k=mix(k,c[4],smoothstep(20.,38.,x));k=mix(k,c[5],smoothstep(38.,70.,x));
        k=mix(mix(c[3],c[4],smoothstep(0.,40.,x)),k,mix(.35,1.,smoothstep(.25,.9,side)));
        k=mix(c[6],k,smoothstep(-1.2,.5,x));
        float a=degrees(acos(clamp(dot(n,dir),-1.,1.)));
        k=mix(k,vec3(1.,.86,.62),disc*(1.-smoothstep(.55,.7,a)));
        k=mix(k,vec3(1.,.36,.12),disc*.55*(1.-smoothstep(.6,2.4,a))*step(.6,a));
        gl_FragColor=vec4(k,1.);
        #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 32), this.dome);
    dome.renderOrder = -2;
    dome.onBeforeRender = () => dome.position.copy(this.camera.position);
    dome.frustumCulled = false;

    const p: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 700; i++) {
      const a = rnd() * Math.PI * 2, y = 0.04 + rnd() * 0.96, r = Math.sqrt(1 - y * y);
      p.push(Math.cos(a) * r * 700, y * 700, Math.sin(a) * r * 700);
    }
    this.stars = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)),
      new THREE.PointsMaterial({ color: '#dfe6f2', size: 1.7, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }),
    );
    this.stars.renderOrder = -1;
    this.stars.frustumCulled = false;

    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 30, 0, 7); g.fill();
    g.fillStyle = '#2f6fed'; g.beginPath(); g.arc(32, 32, 20, 0, 7); g.fill();
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.dot = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, fog: false, sizeAttenuation: false }));
    this.dot.renderOrder = 5;
    this.scene.add(dome, this.stars, this.dot);
    this.resize();
  }

  private ground(g: Grid, d: Uint16Array, hole: Grid | null): THREE.Mesh {
    const pos = new Float32Array(g.w * g.h * 3), col = new Float32Array(g.w * g.h * 3), idx: number[] = [];
    const dx = (g.x1 - g.x0) / (g.w - 1), dz = (g.z1 - g.z0) / (g.h - 1);
    const low = new THREE.Color('#5d6b3a'), mid = new THREE.Color('#3f5a35'), high = new THREE.Color('#4c5f3c'), rock = new THREE.Color('#75654a'), c = new THREE.Color();
    for (let j = 0; j < g.h; j++) for (let i = 0; i < g.w; i++) {
      const k = j * g.w + i, x = g.x0 + i * dx, z = g.z0 + j * dz;
      let y = this.h(x, z);
      const sx = (d[j * g.w + Math.min(g.w - 1, i + 1)] - d[j * g.w + Math.max(0, i - 1)]) / 20 / dx;
      const sz = (d[Math.min(g.h - 1, j + 1) * g.w + i] - d[Math.max(0, j - 1) * g.w + i]) / 20 / dz;
      c.copy(low).lerp(mid, clamp((y - 400) / 450)).lerp(high, clamp((y - 1000) / 350)).lerp(rock, clamp((Math.hypot(sx, sz) - 0.55) / 0.6) * 0.6);
      if (hole && x > hole.x0 + dx && x < hole.x1 - dx && z > hole.z0 + dz && z < hole.z1 - dz) y -= 160;
            pos.set([x * U, y * U, z * U], k * 3);
      col.set([c.r, c.g, c.b], k * 3);
      if (i < g.w - 1 && j < g.h - 1) idx.push(k, k + g.w, k + 1, k + 1, k + g.w, k + g.w + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (!hole) mat.onBeforeCompile = (s) => { // 50 m height lines, like a paper map
      s.uniforms.lineK = this.contour;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;varying float vE;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvY=position.y;vE=min(min(position.x-(${(g.x0 * U).toFixed(2)}),${(g.x1 * U).toFixed(2)}-position.x),min(position.z-(${(g.z0 * U).toFixed(2)}),${(g.z1 * U).toFixed(2)}-position.z));`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY;varying float vE;uniform float lineK;')
        .replace('#include <opaque_fragment>', `float q=vY*2.;float w=fwidth(q);float l=1.-smoothstep(0.,1.3,abs(fract(q-.5)-.5)/max(w,1e-4));outgoingLight+=vec3(.16,.27,.36)*l*lineK*smoothstep(1.,6.,vE)*(1.-smoothstep(.3,.8,w));\n#include <opaque_fragment>`);
    };
    return new THREE.Mesh(geo, mat);
  }

  /** Puts a walk on the mountain. Zones colour the trail; without them it is orange. */
  setPath(path: Path, zones: Zone[] | null): void {
    if (this.lines) for (const l of Object.values(this.lines)) { this.scene.remove(l); l.geometry.dispose(); }
    this.path = path;
    const n = Math.max(2, Math.min(1400, Math.round(path.length / 8))), pos: number[] = [], bright: number[] = [], dim: number[] = [], c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), [x, z] = pointAt(path, f * path.length);
      pos.push(x * U, this.h(x, z) * U + 0.07, z * U);
      c.set(zones ? ZONE[(zones.find((q) => f <= q[1] + 1e-6) ?? zones[zones.length - 1])[2]] : '#ff8a3d');
      bright.push(c.r, c.g, c.b);
      c.multiplyScalar(0.3);
      dim.push(c.r, c.g, c.b);
    }
    this.segs = n - 1;
    const make = (colors: number[], w: number, lift = 0) => {
      const m = new LineMaterial({ linewidth: w, vertexColors: true, fog: false });
      const l = new Line2(new LineGeometry().setPositions(pos.map((v, i) => (i % 3 === 1 ? v + lift : v))).setColors(colors), m);
      l.frustumCulled = false;
      this.mats.push(m);
      this.scene.add(l);
      return l;
    };
    this.mats.length = 0;
    this.lines = { full: make(dim, 3), done: make(bright, 5, 0.03) };
    this.lines.done.renderOrder = 2;
    // walking direction, averaged over a long stretch so the camera never whips around a bend
    const raw = Array.from({ length: 121 }, (_, i) => {
      const s = (i / 120) * path.length, a = pointAt(path, s - 350), b = pointAt(path, s + 350), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as XZ;
    });
    this.dirs = raw.map((_, i) => {
      let x = 0, z = 0;
      for (let k = -9; k <= 9; k++) { const q = raw[Math.min(120, Math.max(0, i + k))]; x += q[0]; z += q[1]; }
      const l = Math.hypot(x, z);
      return l > 0.5 ? [x / l, z / l] : raw[i];
    });
    this.resize();
  }

  heightAt(s: number): number { return this.h(...pointAt(this.path, s)); }

  addLabel(el: HTMLElement, s: number): void {
    const [x, z] = pointAt(this.path, s);
    this.labels.push({ el, s, at: new THREE.Vector3(x * U, this.h(x, z) * U + 0.25, z * U) });
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const m of this.mats) m.resolution.set(w, h);
  }

  render(v: View): void {
    const { camera, path } = this, portrait = camera.aspect < 0.8;
    const s = clamp(v.s, 0, path.length), [x, z] = pointAt(path, s), y = this.h(x, z), P = new THREE.Vector3(x * U, y * U, z * U);
    const f = path.length ? (s / path.length) * 120 : 0, i = Math.min(119, Math.floor(f)), a = this.dirs[i], b = this.dirs[i + 1], t = f - i;
    const ang = Math.atan2(mix(a[1], b[1], t), mix(a[0], b[0], t)) + v.look, dx = Math.cos(ang), dz = Math.sin(ang);

    // behind and above the walker
    const back = portrait ? 8.2 : 6.4, up = portrait ? 4.2 : 3.1;
    const eye = new THREE.Vector3(P.x - dx * back, P.y + up, P.z - dz * back), aim = new THREE.Vector3(P.x + dx * 2.5, P.y + 0.1, P.z + dz * 2.5);
    // the whole mountain, from the south-west
    const box = new THREE.Box3().setFromPoints(Array.from({ length: 24 }, (_, k) => { const q = pointAt(path, (k / 23) * path.length); return new THREE.Vector3(q[0] * U, 10, q[1] * U); }));
    const mid = box.getCenter(new THREE.Vector3()), size = Math.max(14, box.getSize(new THREE.Vector3()).length()) * (portrait ? 1.75 : 0.95), oa = 2.35 + v.look;
    const o = smooth(clamp(v.over)), tp = smooth(clamp(v.top));
    eye.lerp(new THREE.Vector3(mid.x + Math.cos(oa) * size * 0.8, 10 + size * 0.52, mid.z + Math.sin(oa) * size * 0.8), o);
    eye.y += Math.sin(Math.PI * o) * 7; // fly over the ridge, not through it
    aim.lerp(new THREE.Vector3(mid.x, portrait ? 6.5 : 7.5, mid.z), o);
    // standing at the end of the trail, looking at the sun
    const sa = THREE.MathUtils.degToRad(v.az - 90) + v.look, pitch = -0.12 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const stand = new THREE.Vector3(P.x + Math.cos(sa) * 0.2, P.y + 0.42, P.z + Math.sin(sa) * 0.2);
    eye.lerp(stand, tp);
    aim.lerp(new THREE.Vector3(stand.x + Math.cos(sa) * 10, stand.y + pitch * 10, stand.z + Math.sin(sa) * 10), tp);
    eye.y = Math.max(eye.y, this.h(eye.x / U, eye.z / U) * U + 0.35);
    camera.position.copy(eye);
    camera.lookAt(aim);

    // light
    const sky = skyAt(v.alt), day = clamp((v.alt + 7) / 12), az = THREE.MathUtils.degToRad(v.az), al = THREE.MathUtils.degToRad(v.alt);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(al), Math.sin(al), -Math.cos(az) * Math.cos(al));
    this.dome.uniforms.c.value = sky;
    this.dome.uniforms.dir.value = dir;
    this.dome.uniforms.disc.value = clamp((v.alt + 1.9) / 0.5);
    (this.scene.fog as THREE.FogExp2).color.copy(sky[6]);
    (this.scene.fog as THREE.FogExp2).density = mix(mix(0.011, 0.02, clamp((v.alt + 10) / 6)), 0.0075, clamp((v.alt - 3) / 22));
    this.sun.position.copy(P).addScaledVector(new THREE.Vector3(dir.x, Math.max(0.09, dir.y), dir.z), 50);
    this.sun.target.position.copy(P);
    this.sun.color.set('#ffa860').lerp(new THREE.Color('#fff1dc'), clamp((v.alt - 5) / 25));
    this.sun.intensity = mix(0, 3.6, clamp((v.alt + 2) / 9));
    this.sky.color.copy(sky[4]).lerp(new THREE.Color('#9fb4d6'), 0.45);
    this.sky.groundColor.copy(sky[6]);
    this.sky.intensity = mix(0.55, 1.45, day);
    this.contour.value = mix(0.55, 0.1, day) * (1 - tp);
    this.moon.position.set(P.x - 14, P.y + 26, P.z + 34);
    this.moon.target.position.copy(P);
    this.moon.intensity = 1.15 * (1 - clamp((v.alt + 9) / 7));
    (this.stars.material as THREE.PointsMaterial).opacity = clamp((-v.alt - 6) / 7) * 0.9;
    this.stars.visible = v.alt < -6;
    const night = clamp((-v.alt - 3) / 5) * (1 - o * 0.85) * (1 - tp);
    this.lamp.intensity = night * 7;
    this.lamp.position.set(P.x - Math.cos(ang) * 0.25, P.y + 1.1, P.z - Math.sin(ang) * 0.25);
    this.lamp.target.position.set(P.x + Math.cos(ang) * 1.3, P.y, P.z + Math.sin(ang) * 1.3);

    const k = Math.round((s / (path.length || 1)) * this.segs);
    this.lines!.done.geometry.instanceCount = Math.max(1, k);
    this.lines!.done.visible = k > 0 && tp < 0.6;
    this.lines!.full.visible = tp < 0.6;
    this.dot.position.set(P.x, P.y + 0.07, P.z);
    this.dot.scale.setScalar(26 / this.canvas.clientHeight * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2);
    this.dot.visible = tp < 0.6;
    this.renderer.render(this.scene, camera);

    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, q = new THREE.Vector3();
    for (const l of this.labels) {
      q.copy(l.at).project(camera);
      const near = o > 0.6 || (Math.abs(l.s - s) < 1100 && Math.abs(l.s - s) > 60), on = near && tp < 0.2 && q.z < 1 && Math.abs(q.x) < 0.86 && q.y > -0.5 && q.y < 0.72;
      l.el.style.opacity = on ? '1' : '0';
      l.el.style.transform = `translate(${(((q.x + 1) / 2) * w).toFixed(1)}px,${(((1 - q.y) / 2) * h).toFixed(1)}px) translate(-50%,-100%)`;
    }
  }
}

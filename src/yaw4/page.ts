import { buildPath, clamp, GpxError, mix, parseGpx, sun, timeAt, toXZ, type Path } from './path.ts';
import type { Scene, Terrain, View, Zone } from './scene.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const CHECKPOINT = 1265; // metres from the park office to the trail checkpoint
const DAY = Date.parse('2026-12-31T00:00:00+07:00');
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(Math.floor(min % 60)).padStart(2, '0')}`;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let scene: Scene | null = null;
let climb: Path;
let zones: Zone[];
let replay: { path: Path; t: number; playing: boolean; last: number } | null = null;
let shown: View | null = null;
let look = 0;
let queued = false;

const stops = [...document.querySelectorAll<HTMLElement>('[data-s]')].map((el) => ({
  el, s: Number(el.dataset.s), min: Number(el.dataset.min), over: Number(el.dataset.over ?? 0), top: Number(el.dataset.top ?? 0),
}));

function target(): View & { min: number } {
  const y = scrollY + innerHeight / 2;
  const mid = stops.map(({ el }) => { const r = el.getBoundingClientRect(); return r.top + scrollY + r.height / 2; });
  let i = 1;
  while (i < stops.length - 1 && mid[i] < y) i++;
  const a = stops[i - 1], b = stops[i], t = clamp((y - mid[i - 1]) / (mid[i] - mid[i - 1] || 1)), min = mix(a.min, b.min, t);
  const { alt, az } = sun(DAY + min * 6e4);
  return { s: Math.max(0, mix(a.s, b.s, t) - CHECKPOINT), alt, az, over: mix(a.over, b.over, t), top: mix(a.top, b.top, t), look, min };
}

function hud(metres: number, text: string, atTop: boolean) {
  // the height grid smooths the peak, so at the top show the height on the sign
  $('alt').textContent = `${atTop ? '1,373' : (Math.round(metres / 10) * 10).toLocaleString('en-US')} m`;
  $('clock').textContent = text;
}

function frame() {
  queued = false;
  if (!scene) return;
  if (replay) return playFrame();
  const goal = target();
  const k = calm || !shown ? 1 : 0.14;
  if (!shown) shown = { ...goal };
  let far = 0;
  for (const key of ['s', 'alt', 'az', 'over', 'top', 'look'] as const) {
    const d = goal[key] - shown[key];
    shown[key] += d * k;
    far = Math.max(far, Math.abs(d) / (key === 's' ? 400 : key === 'alt' || key === 'az' ? 8 : 1));
  }
  scene.render(shown);
  hud(scene.heightAt(shown.s), clock(goal.min), shown.s > climb.length - 60);
  const photo = $('real').getBoundingClientRect();
  $('stage').style.visibility = photo.top < 1 ? 'hidden' : 'visible';
  document.body.classList.toggle('past', photo.top <= 60);
  if (far > 0.0005 && photo.top >= 1) ask();
}
const ask = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };

// ---- replay a recorded walk ----
const SECONDS = 36;
function playFrame() {
  const r = replay!, now = performance.now();
  if (r.playing) r.t = Math.min(1, r.t + Math.min(100, now - r.last) / 1000 / SECONDS);
  r.last = now;
  const walk = clamp((r.t - 0.08) / 0.84), s = walk * r.path.length, ms = timeAt(r.path, s);
  const light = ms == null ? { alt: 8, az: 118 } : sun(ms);
  // whole mountain first, then the walk, then the whole mountain again
  const over = Math.max(1 - r.t / 0.08, (r.t - 0.92) / 0.08, 0);
  scene!.render({ s, ...light, over, top: 0, look });
  $('alt').textContent = `${Math.round(scene!.heightAt(s)).toLocaleString('en-US')} m`;
  $('clock').textContent = ms == null ? 'no time in file' : new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  $('rk').textContent = `${(s / 1000).toFixed(2)} km`;
  $<HTMLInputElement>('seek').value = String(Math.round(r.t * 1000));
  if (r.t >= 1) r.playing = false;
  let action = 'Play';
  if (r.playing) action = 'Pause';
  else if (r.t >= 1) action = 'Play again';
  $('play').textContent = action;
  if (r.playing) ask();
}

function open(path: Path) {
  if (!scene) throw new GpxError('This browser cannot show the 3D mountain.');
  const inside = path.pts.filter(([x, z]) => x > -2000 && x < 4850 && z > -2300 && z < 2200).length / path.pts.length;
  if (inside < 0.6) throw new GpxError('This walk is not on Doi Khun Tan, so there is no mountain to put it on.');
  if (path.length < 200) throw new GpxError('This walk is too short to play.');
  scene.setPath(path, null);
  replay = { path, t: 0, playing: !calm, last: performance.now() };
  const took = path.times ? (path.times[path.times.length - 1] - path.times[0]) / 6e4 : 0;
  $('rs').textContent = `${(path.length / 1000).toFixed(1)} km${took ? `, ${Math.floor(took / 60)} h ${String(Math.round(took % 60)).padStart(2, '0')} min` : ''}`;
  document.body.classList.add('replaying');
  $('stage').style.visibility = 'visible';
  $('player').hidden = false;
  $('play').focus();
  ask();
}
function close() {
  if (!replay) return;
  replay = null;
  shown = null;
  scene!.setPath(climb, zones);
  document.body.classList.remove('replaying');
  $('player').hidden = true;
  ask();
  $('pick').focus();
}
const fail = (e: unknown) => { $('err').textContent = e instanceof GpxError ? e.message : 'Could not read this file. Use a GPX file.'; };
async function read(file: File | undefined) {
  if (!file) return;
  $('err').textContent = '';
  try {
    if (file.size > 15e6) throw new GpxError('This file is too big. Use one walk at a time.');
    open(parseGpx(await file.text()));
  } catch (e) { fail(e); }
}

/** A walk recorded with /yaw4/map on this same phone. */
function recorded(): Path | null {
  try {
    const r = JSON.parse(localStorage.getItem('yaw4-rec') ?? 'null');
    if (!r || r.p.length < 2 || r.p[r.p.length - 1][3] < 200) return null;
    return buildPath(r.p.map((p: number[]) => toXZ(p[0], p[1])), r.p.map((p: number[]) => r.t0 + p[2] * 1000));
  } catch { return null; }
}

async function start() {
  const file = $<HTMLInputElement>('gpx');
  $('pick').onclick = () => file.click();
  file.onchange = () => { void read(file.files?.[0]); file.value = ''; };
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => { e.preventDefault(); void read(e.dataTransfer?.files[0]); });
  $('play').onclick = () => { if (!replay) return; if (replay.t >= 1) replay.t = 0; replay.playing = !replay.playing; replay.last = performance.now(); ask(); };
  $('seek').oninput = () => { if (!replay) return; replay.t = Number($<HTMLInputElement>('seek').value) / 1000; replay.playing = false; ask(); };
  $('close').onclick = close;
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const mine = $('mine');
  mine.hidden = !recorded();
  mine.onclick = () => { try { open(recorded()!); } catch (e) { fail(e); } };

  try {
    const get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r; };
    const [meta, near, far, mod] = await Promise.all([
      get('/yaw4/trail.json').then((r) => r.json()), get('/yaw4/near.bin').then((r) => r.arrayBuffer()), get('/yaw4/far.bin').then((r) => r.arrayBuffer()), import('./scene.ts'),
    ]);
    const terrain: Terrain = { near: meta.near, far: meta.far, nearH: new Uint16Array(near), farH: new Uint16Array(far) };
    const all = buildPath(meta.trail.map((p: number[]) => toXZ(p[0], p[1])));
    const from = all.cum.findIndex((c) => c >= CHECKPOINT);
    climb = buildPath(all.pts.slice(from));
    zones = meta.zones.map(([a, b, c]: Zone) => [(a * all.length - CHECKPOINT) / climb.length, (b * all.length - CHECKPOINT) / climb.length, c]);
    scene = new mod.Scene($<HTMLCanvasElement>('sky'), terrain);
    scene.setPath(climb, zones);
    for (const el of document.querySelectorAll<HTMLElement>('[data-label]')) scene.addLabel(el, Number(el.dataset.label) - CHECKPOINT);
    document.body.classList.add('ready');
  } catch (e) {
    console.warn('3D mountain not available', e);
    document.body.classList.add('flat');
    return;
  }
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', () => { scene!.resize(); ask(); });
  // drag sideways to look around; scrolling brings the view back
  let from: number | null = null;
  addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('a,button,input')) from = e.clientX - look * -300; });
  addEventListener('pointermove', (e) => { if (from != null && (e.pointerType !== 'mouse' || e.buttons)) { look = clamp((from - e.clientX) / 300, -1.4, 1.4); ask(); } });
  for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { from = null; });
  addEventListener('scroll', () => { look = 0; from = null; }, { passive: true });
  $('sky').addEventListener('webglcontextlost', (e) => { e.preventDefault(); document.body.classList.add('flat'); });
  ask();
  if (location.hash === '#play' && !mine.hidden) mine.click();
}
void start();

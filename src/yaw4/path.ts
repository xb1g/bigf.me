// Positions are metres: x east and z south of 18.5 N, 99.27 E.
export type XZ = [number, number];
export interface Path { pts: XZ[]; cum: number[]; length: number; times: number[] | null }

export function clamp(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}
export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

const KY = 111195;
const KX = Math.cos((18.5 * Math.PI) / 180) * KY;
export const toXZ = (lat: number, lon: number): XZ => [(lon - 99.27) * KX, -(lat - 18.5) * KY];

export function buildPath(pts: XZ[], times: number[] | null = null): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, length: cum[cum.length - 1] ?? 0, times };
}

function locate(path: Path, s: number): [number, number] {
  const { cum } = path;
  const d = clamp(s, 0, path.length);
  let lo = 1;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  return [lo, (d - cum[lo - 1]) / (cum[lo] - cum[lo - 1] || 1)];
}

export function pointAt(path: Path, s: number): XZ {
  const [i, f] = locate(path, s);
  const a = path.pts[i - 1];
  const b = path.pts[i];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

export function timeAt(path: Path, s: number): number | null {
  if (!path.times) return null;
  const [i, f] = locate(path, s);
  return path.times[i - 1] + (path.times[i] - path.times[i - 1]) * f;
}

export class GpxError extends Error {}

/** Reads the track points of a GPX file. Works on Strava, Garmin and Apple exports, and on the /yaw4/map file. */
export function parseGpx(text: string): Path {
  const pts: XZ[] = [];
  const times: number[] = [];
  for (const m of text.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) {
    const lat = Number(/\blat\s*=\s*["']([^"']+)/.exec(m[1])?.[1]);
    const lon = Number(/\blon\s*=\s*["']([^"']+)/.exec(m[1])?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const p = toXZ(lat, lon);
    const last = pts[pts.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 4) continue;
    pts.push(p);
    times.push(Date.parse(/<time>\s*([^<]+?)\s*<\/time>/.exec(m[2] ?? '')?.[1] ?? ''));
  }
  if (pts.length < 2) throw new GpxError('No route found in this file. Use a GPX file.');
  const timed = times.every((t, i) => Number.isFinite(t) && (!i || t >= times[i - 1]));
  return buildPath(pts, timed ? times : null);
}

/** Sun height and compass direction in degrees at Doi Khun Tan. Good to about a quarter of a degree. */
export function sun(ms: number, lat = 18.5, lon = 99.29): { alt: number; az: number } {
  const r = Math.PI / 180;
  const n = ms / 864e5 - 10957.5; // days since J2000
  const g = (357.528 + 0.9856003 * n) * r;
  const L = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const e = 23.439 * r;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const H = (((18.697374558 + 24.06570982441908 * n) * 15 + lon) * r - ra);
  const alt = Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(lat * r) - Math.sin(lat * r) * Math.cos(H));
  return { alt: alt / r, az: ((az / r) % 360 + 360) % 360 };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPath, GpxError, parseGpx, pointAt, sun, timeAt, toXZ } from './path.ts';

const pt = (lat: number, lon: number, t?: string) => `<trkpt lon="${lon}" lat="${lat}">${t ? `<ele>900</ele><time>${t}</time>` : ''}</trkpt>`;

test('walks along a path by distance', () => {
  const p = buildPath([[0, 0], [100, 0], [100, 50]], [0, 1000, 3000]);
  assert.equal(p.length, 150);
  assert.deepEqual(pointAt(p, 125), [100, 25]);
  assert.deepEqual(pointAt(p, 999), [100, 50]);
  assert.equal(timeAt(p, 125), 2000);
});

test('reads GPX in any attribute order, with or without time', () => {
  const a = parseGpx(pt(18.5, 99.28, '2026-12-31T00:30:00Z') + pt(18.501, 99.28, '2026-12-31T00:32:00Z'));
  assert.ok(Math.abs(a.length - 111.2) < 0.5);
  assert.equal(a.times?.[1], Date.parse('2026-12-31T00:32:00Z'));
  assert.equal(parseGpx(pt(18.5, 99.28) + pt(18.501, 99.28)).times, null);
  assert.equal(parseGpx("<trkpt lat='18.5' lon='99.28'/><trkpt lat='18.501' lon='99.28'/>").pts.length, 2);
});

test('refuses files without a route', () => {
  assert.throws(() => parseGpx('<gpx></gpx>'), GpxError);
  assert.throws(() => parseGpx(pt(18.5, 99.28)), GpxError);
});

test('puts the 31 December sunrise at 06:54, east-southeast', () => {
  const s = sun(Date.parse('2026-12-31T06:54:00+07:00'));
  assert.ok(Math.abs(s.alt + 0.83) < 0.4, `alt ${s.alt}`);
  assert.ok(Math.abs(s.az - 114) < 1.5, `az ${s.az}`);
  assert.ok(sun(Date.parse('2026-12-31T12:27:00+07:00')).alt > 47);
});

test('places Yaw 4 east and south of the origin', () => {
  const [x, z] = toXZ(18.4910275, 99.3028966);
  assert.ok(Math.abs(x - 3469) < 5 && Math.abs(z - 998) < 5);
});

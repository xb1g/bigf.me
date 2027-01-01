import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { buildPath, toXZ } from './path.ts';

const read = (f: string) => readFileSync(new URL(`../../public/yaw4/${f}`, import.meta.url), 'utf8');
const trail = JSON.parse(read('trail.json'));

test('height files match their grid sizes', () => {
  for (const name of ['near', 'far']) {
    assert.equal(statSync(new URL(`../../public/yaw4/${name}.bin`, import.meta.url)).size, trail[name].w * trail[name].h * 2);
  }
});

test('the trail is about 6.2 km and its zones cover all of it', () => {
  const length = buildPath(trail.trail.map((p: number[]) => toXZ(p[0], p[1]))).length;
  assert.ok(Math.abs(length - 6233) < 20, `${length}`);
  assert.equal(trail.zones[0][0], 0);
  assert.equal(trail.zones.at(-1)[1], 1);
  for (let i = 1; i < trail.zones.length; i++) assert.equal(trail.zones[i][0], trail.zones[i - 1][1]);
});

test('the map checks for the same saved copy that its service worker makes', () => {
  const cache = /const N='([^']+)'/.exec(read('map/sw.js'))?.[1];
  assert.ok(cache);
  assert.ok(read('map/index.html').includes(`caches.open('${cache}')`));
});

test('no private details in the public map', () => {
  assert.doesNotMatch(read('map/index.html'), /\bhouse\b|\.ts\.net|localhost|127\.0\.0\.1/i);
});

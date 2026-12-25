// Encrypts the flood wall page so it can live in this public repo. It shares the landscape page's
// password and salt, so opening one page in a browser tab also opens the other.
// Usage: BID_PASS='...' node scripts/bid-wall-seal.mjs <web dir>
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { deriveKey, password, sealBytes } from './bid-crypto.mjs';

const web = process.argv[2];
const pass = password();
if (!web) {
  console.error('Usage: BID_PASS=... node scripts/bid-wall-seal.mjs <web dir>');
  process.exit(1);
}
const landscape = 'public/bid/landscape';
const out = 'public/bid/wall';

const salt = readFileSync(`${landscape}/salt.json`, 'utf8');
const key = await deriveKey(pass, Buffer.from(JSON.parse(salt).salt, 'base64'));
const probe = readFileSync(`${landscape}/data.bin`);
await crypto.subtle.decrypt({ name: 'AES-GCM', iv: probe.subarray(0, 12) }, key, probe.subarray(12)).catch(() => {
  console.error('This password does not open the landscape page. Use the same one.');
  process.exit(1);
});

rmSync(`${out}/drawings`, { recursive: true, force: true });
mkdirSync(`${out}/drawings`, { recursive: true });
writeFileSync(`${out}/salt.json`, salt);
writeFileSync(`${out}/data.bin`, await sealBytes(key, gzipSync(readFileSync(`${web}/sealed.html`), { level: 9 })));
for (const file of readdirSync(`${web}/public/drawings`)) {
  const name = file.replace('.jpg', '');
  writeFileSync(`${out}/drawings/${name}.bin`, await sealBytes(key, readFileSync(`${web}/public/drawings/${file}`)));
}
console.log('Sealed the flood wall page.');

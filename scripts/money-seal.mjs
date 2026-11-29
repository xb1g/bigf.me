// Encrypts a private money JSON file so it can live in this public repo.
// Usage: MONEY_PASS='...' node scripts/money-seal.mjs <in.json> <out.sealed.json>
// The page decrypts in the browser with the same password (PBKDF2-SHA256 + AES-256-GCM).
import { readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const [input, output] = process.argv.slice(2);
const pass = process.env.MONEY_PASS;
if (!input || !output || !pass) {
  console.error('Usage: MONEY_PASS=... node scripts/money-seal.mjs <in.json> <out.sealed.json>');
  process.exit(1);
}
if (pass.length < 12 && process.env.MONEY_ALLOW_SHORT !== '1') {
  console.error('Password must be at least 12 characters (set MONEY_ALLOW_SHORT=1 to override; short passwords can be brute-forced offline).');
  process.exit(1);
}

const ITER = 600_000;
const plain = new TextEncoder().encode(JSON.stringify(JSON.parse(readFileSync(input, 'utf8'))));
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
  base,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt'],
);
const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
const b64 = (u) => Buffer.from(u).toString('base64');
writeFileSync(output, JSON.stringify({ v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }) + '\n');
console.log(`Sealed ${input} -> ${output} (${ct.length} bytes)`);

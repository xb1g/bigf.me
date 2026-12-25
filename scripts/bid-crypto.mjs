// Shared by bid-seal.mjs and bid-files.mjs: one password-derived key for everything on a bid page.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';

const ITER = 600_000;

export function password() {
  const pass = process.env.BID_PASS;
  if (!pass || pass.length < 16) {
    console.error('Set BID_PASS to at least 16 characters: the sealed files are public and can be attacked offline.');
    process.exit(1);
  }
  return pass;
}

export async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Encrypts to: 12-byte IV, then ciphertext. `label` ties a piece to its place, so pieces can't be swapped. */
export async function sealBytes(key, bytes, label) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algorithm = label ? { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(label) } : { name: 'AES-GCM', iv };
  return Buffer.concat([iv, new Uint8Array(await crypto.subtle.encrypt(algorithm, key, bytes))]);
}

/** Returns the page's key. A new password gets a new salt, and `fresh` is true: everything must be sealed again. */
export async function pageKey(pass, out) {
  const saltFile = `${out}/salt.json`;
  if (existsSync(saltFile) && existsSync(`${out}/data.bin`)) {
    const key = await deriveKey(pass, Buffer.from(JSON.parse(readFileSync(saltFile, 'utf8')).salt, 'base64'));
    const sealed = readFileSync(`${out}/data.bin`);
    const opens = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12)).then(() => true, () => false);
    if (opens) return { key, fresh: false };
  }
  const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  writeFileSync(saltFile, JSON.stringify({ iter: ITER, salt: salt.toString('base64') }) + '\n');
  return { key: await deriveKey(pass, salt), fresh: true };
}

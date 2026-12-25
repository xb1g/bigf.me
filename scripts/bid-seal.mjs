// Encrypts a bid page so it can live in this public repo.
// Usage: BID_PASS='...' node scripts/bid-seal.mjs <web dir> <progress.json> <out dir>
// Everything readable (page text, prices, site plan) goes into the sealed files; the lock page
// in <out dir>/index.html decrypts them in the browser (PBKDF2-SHA256 + AES-256-GCM).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { webcrypto as crypto } from 'node:crypto';
import { gzipSync } from 'node:zlib';

const [web, progressFile, out] = process.argv.slice(2);
const pass = process.env.BID_PASS;
if (!web || !progressFile || !out || !pass) {
  console.error('Usage: BID_PASS=... node scripts/bid-seal.mjs <web dir> <progress.json> <out dir>');
  process.exit(1);
}
if (pass.length < 16) {
  console.error('Password must be at least 16 characters: the sealed files are public and can be attacked offline.');
  process.exit(1);
}

const text = (name) => readFileSync(`${web}/${name}`, 'utf8');
const json = (name) => JSON.parse(text(name));

// The local page polls a server for updates. The published copy is a snapshot, so point it at the sealed data.
function snapshot(html, stateFile, updated) {
  const swap = (from, to) => {
    if (html.split(from).length !== 2) throw new Error(`Expected exactly one: ${from}`);
    html = html.replace(from, () => to);
  };
  swap("await (await fetch('api/progress')).json()", 'window.BID.progress');
  swap(`await (await fetch('${stateFile}?v='+p.v)).json()`, 'window.BID.state');
  swap("fetch('pool.json').then(r=>r.json())", 'Promise.resolve(window.BID.pool)');
  swap("load('plan.jpg')", 'load(window.BID.plan)');
  swap("async id=>'pages/'+id+'.webp'", 'window.BID.page');
  swap('tick(); setInterval(tick,3000);', 'tick();');
  html = html.replace(/\$\('live'\)\.lastElementChild\.textContent='[^']*'\+new Date\(\)\.toLocaleTimeString\('[^']*'\);/, () => `$('live').lastElementChild.textContent=${JSON.stringify(updated)};`);
  if (!html.includes(updated)) throw new Error('Could not set the updated time');
  html = html.replaceAll('./vendor/', '/bid/vendor/').replace('href="zh.html"', 'href="?lang=zh"').replace('href="./" lang="th"', 'href="?lang=th" lang="th"');
  if (/fetch\(|\.html"/.test(html)) throw new Error('The page still loads a local file');
  return html;
}

const built = new Date(json('state.json').built * 1000);
const when = (locale) => built.toLocaleString(locale, { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const data = {
  th: { html: snapshot(text('index.html'), 'state.json', `อัปเดต ${when('th-TH')}`), state: json('state.json') },
  zh: { html: snapshot(text('zh.html'), 'state.zh.json', `更新于 ${when('zh-CN')}`), state: json('state.zh.json') },
  pool: json('pool.json'),
  progress: JSON.parse(readFileSync(progressFile, 'utf8')),
};

const ITER = 600_000;
const saltFile = `${out}/salt.json`;
const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
const derive = (salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const opens = async (key, file) => {
  const sealed = readFileSync(file);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12)).then(() => true, () => false);
};

// A new password must not leave any file readable with the old one: start again with a new salt and seal everything.
let salt = existsSync(saltFile) ? Buffer.from(JSON.parse(readFileSync(saltFile, 'utf8')).salt, 'base64') : null;
let key = salt && (await derive(salt));
const samePassword = key && existsSync(`${out}/data.bin`) && (await opens(key, `${out}/data.bin`));
if (!samePassword) {
  salt = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  key = await derive(salt);
  console.log('New password: sealing every file again. Old versions stay in git history.');
}
async function seal(name, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  writeFileSync(`${out}/${name}`, Buffer.concat([iv, ct]));
  console.log(`${name}: ${ct.length} bytes`);
}
writeFileSync(saltFile, JSON.stringify({ iter: ITER, salt: salt.toString('base64') }) + '\n');
await seal('data.bin', gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 }));
// Images rarely change. Sealing them again would add megabytes to git, so only new ones are written (BID_IMAGES=1 redoes all).
const redo = !samePassword || process.env.BID_IMAGES === '1';
if (redo || !existsSync(`${out}/plan.bin`)) await seal('plan.bin', readFileSync(`${web}/plan.jpg`));
mkdirSync(`${out}/pages`, { recursive: true });
const pages = new Set(readdirSync(`${web}/pages`).map((file) => file.replace('.webp', '')));
for (const page of pages) {
  if (redo || !existsSync(`${out}/pages/${page}.bin`)) await seal(`pages/${page}.bin`, readFileSync(`${web}/pages/${page}.webp`));
}
for (const file of readdirSync(`${out}/pages`)) {
  if (!pages.has(file.replace('.bin', ''))) rmSync(`${out}/pages/${file}`);
}

// Encrypts a bid page so it can live in this public repo.
// Usage: BID_PASS='...' node scripts/bid-seal.mjs <web dir> <progress.json> <out dir>
// Everything readable (page text, prices, site plan) goes into the sealed files; the lock page
// in <out dir>/index.html decrypts them in the browser (PBKDF2-SHA256 + AES-256-GCM).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pageKey, password, sealBytes } from './bid-crypto.mjs';

const [web, progressFile, out] = process.argv.slice(2);
const pass = password();
if (!web || !progressFile || !out) {
  console.error('Usage: BID_PASS=... node scripts/bid-seal.mjs <web dir> <progress.json> <out dir>');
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
  swap("await (await fetch('files.json')).json()", 'window.BID.files');
  swap("async f=>'files/'+f.name", 'window.BID.file');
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
  files: existsSync(`${web}/files.json`) ? json('files.json') : [],
};

const { key, fresh } = await pageKey(pass, out);
if (fresh) console.log('New password: sealing every file again. Old versions stay in git history. Run bid-files.mjs again too.');
async function seal(name, bytes) {
  const sealed = await sealBytes(key, bytes);
  writeFileSync(`${out}/${name}`, sealed);
  console.log(`${name}: ${sealed.length} bytes`);
}
await seal('data.bin', gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 }));
// Images rarely change. Sealing them again would add megabytes to git, so only new ones are written (BID_IMAGES=1 redoes all).
const redo = fresh || process.env.BID_IMAGES === '1';
if (redo || !existsSync(`${out}/plan.bin`)) await seal('plan.bin', readFileSync(`${web}/plan.jpg`));
mkdirSync(`${out}/pages`, { recursive: true });
const pages = new Set(readdirSync(`${web}/pages`).map((file) => file.replace('.webp', '')));
for (const page of pages) {
  if (redo || !existsSync(`${out}/pages/${page}.bin`)) await seal(`pages/${page}.bin`, readFileSync(`${web}/pages/${page}.webp`));
}
for (const file of readdirSync(`${out}/pages`)) {
  if (!pages.has(file.replace('.bin', ''))) rmSync(`${out}/pages/${file}`);
}

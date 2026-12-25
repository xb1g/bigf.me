// Seals files for download from a bid page and uploads them to the site's B2 bucket in 8 MB pieces.
// Usage: BID_PASS='...' node --env-file=.env scripts/bid-files.mjs <files.json> <manifest out> <page dir>
// Add --prune after the new page is live: it removes the pieces that no page uses any more.
// files.json: [{ "path", "name", ...labels }]. Names and labels go only into the manifest, which bid-seal.mjs seals.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DeleteObjectCommand, ListObjectVersionsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { pageKey, password, sealBytes } from './bid-crypto.mjs';

const [listFile, manifestFile, page] = process.argv.slice(2);
if (!listFile || !manifestFile || !page) {
  console.error('Usage: BID_PASS=... node --env-file=.env scripts/bid-files.mjs <files.json> <manifest out> <page dir>');
  process.exit(1);
}
const { B2_ENDPOINT, B2_KEY_ID, B2_APP_KEY, B2_BUCKET_NAME } = process.env;
const s3 = new S3Client({ endpoint: B2_ENDPOINT, region: 'us-east-005', credentials: { accessKeyId: B2_KEY_ID, secretAccessKey: B2_APP_KEY } });
const PIECE = 8 * 1024 * 1024;
const TYPES = { pdf: 'application/pdf', zip: 'application/zip', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12' };

const { key } = await pageKey(password(), page);
const { salt } = JSON.parse(readFileSync(`${page}/salt.json`, 'utf8'));

// Which upload belongs to which file. Stays on this computer. The salt changes with the password, so old uploads retire.
const ledgerFile = `${listFile}.uploads.json`;
const ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : { uploads: {}, retired: [] };
const save = () => writeFileSync(ledgerFile, JSON.stringify(ledger, null, 1));
const used = new Set();
const manifest = [];
for (const { path, ...file } of JSON.parse(readFileSync(listFile, 'utf8'))) {
  const bytes = readFileSync(path);
  const entry = `${salt}:${createHash('sha256').update(bytes).digest('hex')}`;
  const upload = (ledger.uploads[entry] ??= { id: randomBytes(16).toString('hex'), done: 0 });
  const { id } = upload;
  used.add(entry);
  const parts = Math.ceil(bytes.length / PIECE);
  const before = upload.done;
  for (let n = before; n < parts; n++) {
    const Key = `bid/${id}/${n}`;
    const Body = await sealBytes(key, bytes.subarray(n * PIECE, (n + 1) * PIECE), `${id}/${n}/${parts}`);
    await s3.send(new PutObjectCommand({ Bucket: B2_BUCKET_NAME, Key, Body, ContentType: 'application/octet-stream' }));
    upload.done = n + 1;
    save();
  }
  manifest.push({ ...file, id, parts, size: bytes.length, type: TYPES[file.name.split('.').pop()] ?? 'application/octet-stream' });
  console.log(`${file.name}: ${parts} pieces, ${parts - before} uploaded`);
}
writeFileSync(manifestFile, JSON.stringify(manifest));
for (const [entry, { id }] of Object.entries(ledger.uploads)) {
  if (used.has(entry)) continue;
  ledger.retired.push(id);
  delete ledger.uploads[entry];
}
save();

if (process.argv.includes('--prune')) {
  for (const id of [...ledger.retired]) {
    if (!/^[0-9a-f]{32}$/.test(id)) throw new Error(`Not an upload id: ${id}`);
    const { Versions = [], DeleteMarkers = [] } = await s3.send(new ListObjectVersionsCommand({ Bucket: B2_BUCKET_NAME, Prefix: `bid/${id}/` }));
    for (const { Key, VersionId } of [...Versions, ...DeleteMarkers]) await s3.send(new DeleteObjectCommand({ Bucket: B2_BUCKET_NAME, Key, VersionId }));
    ledger.retired = ledger.retired.filter((old) => old !== id);
    save();
    console.log(`Removed old upload ${id.slice(0, 8)}`);
  }
}

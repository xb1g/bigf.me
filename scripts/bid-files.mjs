// Seals files for download from a bid page and uploads them to the site's B2 bucket in 8 MB pieces.
// Usage: BID_PASS='...' node --env-file=.env scripts/bid-files.mjs <files.json> <manifest out> <page dir>
// files.json: [{ "path", "name", ...labels }]. Names and labels go only into the manifest, which bid-seal.mjs seals.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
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

const pass = password();
const { key } = await pageKey(pass, page);
const manifest = [];
for (const { path, ...file } of JSON.parse(readFileSync(listFile, 'utf8'))) {
  const bytes = readFileSync(path);
  // The password is part of the id, so a new password means new objects and the id reveals nothing about the file.
  const id = createHash('sha256').update(pass).update(bytes).digest('hex').slice(0, 32);
  const parts = Math.ceil(bytes.length / PIECE);
  let sent = 0;
  for (let n = 0; n < parts; n++) {
    const Key = `bid/${id}/${n}`;
    const there = await s3.send(new HeadObjectCommand({ Bucket: B2_BUCKET_NAME, Key })).then(() => true, () => false);
    if (there) continue;
    const Body = await sealBytes(key, bytes.subarray(n * PIECE, (n + 1) * PIECE), `${id}/${n}/${parts}`);
    await s3.send(new PutObjectCommand({ Bucket: B2_BUCKET_NAME, Key, Body, ContentType: 'application/octet-stream' }));
    sent++;
  }
  manifest.push({ ...file, id, parts, size: bytes.length, type: TYPES[file.name.split('.').pop()] ?? 'application/octet-stream' });
  console.log(`${file.name}: ${parts} pieces, ${sent} uploaded`);
}
writeFileSync(manifestFile, JSON.stringify(manifest));

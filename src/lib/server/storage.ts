import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { env } from '$env/dynamic/private';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';

const bucket = env.R2_BUCKET;
const s3 = env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
  ? new S3Client({ region: 'auto', endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } })
  : null;
const localRoot = resolve(env.LOCAL_UPLOAD_DIR || './uploads');
function localPath(key: string) {
  const path = resolve(localRoot, key);
  const rel = relative(localRoot, path);
  if (!rel || rel === '..' || rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) || isAbsolute(rel)) throw new Error('Invalid upload path.');
  return path;
}

export async function putFile(key: string, body: Uint8Array, contentType: string) {
  if (s3 && bucket) { await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType })); return { storage: 'r2' as const, key }; }
  const path = localPath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
  return { storage: 'local' as const, key };
}

export async function getFile(key: string, storage: 'r2' | 'local') {
  if (storage === 'r2' && s3 && bucket) {
    const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return new Uint8Array(await response.Body!.transformToByteArray());
  }
  return new Uint8Array(await readFile(localPath(key)));
}

export async function deleteFile(key: string, storage: 'r2' | 'local') {
  if (storage === 'r2' && s3 && bucket) { await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })); return; }
  await unlink(localPath(key));
}

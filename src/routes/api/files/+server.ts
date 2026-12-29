import { randomUUID } from 'node:crypto';
import { error, json } from '@sveltejs/kit';
import { putFile } from '$lib/server/storage';
import type { RequestHandler } from './$types';

const allowed = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const maxBytes = 8 * 1024 * 1024;
export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user) error(401, 'Sign in to upload a file.');
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File) || !allowed.has(file.type) || file.size > maxBytes) error(400, 'Upload a PNG, JPEG or PDF file up to 8 MB.');
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'pdf';
  const result = await putFile(`${locals.user.sub}/${randomUUID()}.${ext}`, new Uint8Array(await file.arrayBuffer()), file.type);
  return json(result, { status: 201 });
};

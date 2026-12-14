/* Photos the admin adds to project updates and to news: the browser shrinks them and PUTs each one straight to storage. */
import crypto from 'node:crypto';
import { send, clean } from './common.js';
import { signedUploadUrl, objectExists } from './db.js';

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;
export const LOST = 'A photo did not finish uploading. Please try again.';
export const today = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);            // the date in India

/* POST { step:'image', contentType, size } → { uploadUrl, path } */
export async function photoUpload(b, res, dir) {
  const ext = TYPES[clean(b.contentType, 60)], size = Number(b.size) || 0;
  if (!ext) return send(res, 400, { error: 'Photos must be JPG, PNG or WEBP.' });
  if (size <= 0 || size > 8 * 1024 * 1024) return send(res, 400, { error: 'Photos must be smaller than 8 MB.' });
  const path = `${dir}${crypto.randomUUID()}.${ext}`;
  return send(res, 200, { path, uploadUrl: await signedUploadUrl(path) });
}
/* the photo paths of a form → { photos } or { error } */
export function readPhotos(list, dir, max) {
  const photos = [...new Set(Array.isArray(list) ? list.map(p => clean(p, 200)) : [])];
  if (photos.length > max) return { error: `Add at most ${max} photos.` };
  return photos.every(p => p.startsWith(dir) && NAME.test(p.slice(dir.length))) ? { photos } : { error: 'Invalid photo' };
}
export const uploaded = async paths => (await Promise.all(paths.map(objectExists))).every(Boolean);

/* GET    /api/admin/submissions          — every enquiry, newest first
   DELETE /api/admin/submissions?id=<id>  — remove one enquiry */
import { list, del } from '@vercel/blob';
import { send, onlyMethods, requireAdmin, readJson, clean, SUBMISSIONS } from '../_lib/common.js';

async function allSubmissionBlobs() {
  const blobs = [];
  let cursor;
  do {
    const page = await list({ prefix: SUBMISSIONS, cursor, limit: 1000 });
    blobs.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return blobs;
}

/* read blobs a few at a time */
async function readAll(blobs, width = 12) {
  const out = [];
  for (let i = 0; i < blobs.length; i += width) {
    const chunk = await Promise.all(blobs.slice(i, i + width).map(b => readJson(b.pathname).catch(() => null)));
    out.push(...chunk.filter(Boolean));
  }
  return out;
}

export default async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'DELETE'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  if (s.usingDefault) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  const blobs = await allSubmissionBlobs();

  if (req.method === 'DELETE') {
    const id = clean(req.query?.id, 60);
    if (!/^[0-9a-f-]{36}$/.test(id)) return send(res, 400, { error: 'Invalid id' });
    const hit = blobs.find(b => b.pathname.endsWith(`-${id}.json`));
    if (!hit) return send(res, 404, { error: 'Not found' });
    await del(hit.pathname);
    return send(res, 200, { ok: true });
  }

  const items = await readAll(blobs);
  items.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
  send(res, 200, { items });
}

/* GET /api/user/document?id=<docId>[&download=1] — short-lived link to one of the investor's own documents. */
import { send, onlyMethods, withErrors, isUuid } from '../_lib/common.js';
import { db, signedDownloadUrl, T_DOCUMENTS, DATA_ENV } from '../_lib/db.js';
import { requireUser } from '../_lib/investor.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;
  if (u.usingDefault) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  const id = req.query?.id;
  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
  // the user_id filter is what stops one investor opening another investor's file
  const [d] = await db('GET', `${T_DOCUMENTS}?select=file_path,file_name&id=eq.${id}&user_id=eq.${u.id}&env=eq.${DATA_ENV}`);
  if (!d) return send(res, 404, { error: 'Document not found' });
  send(res, 200, { url: await signedDownloadUrl(d.file_path, req.query.download ? d.file_name : null) });
});

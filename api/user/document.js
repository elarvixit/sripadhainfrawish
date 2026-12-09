/* GET /api/user/document?id=<docId> — a very short-lived link the portal's viewer uses to show one of the
   investor's own documents. Investors can view only: there is no download option, the link expires in
   60 seconds, and only PDFs and images (which the viewer can display) are served. */
import { send, onlyMethods, withErrors, isUuid } from '../_lib/common.js';
import { db, signedDownloadUrl, T_DOCUMENTS, DATA_ENV } from '../_lib/db.js';
import { requireUser, sharedWith } from '../_lib/investor.js';
import { VIEWABLE } from './me.js';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const u = await requireUser(req, res); if (!u) return;
  if (u.mustReset) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  const id = req.query?.id;
  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
  // the user_id filter is what stops one investor opening another investor's file
  // (investors who share this login, such as a spouse on the same mobile number, are included)
  const owners = [u.id, ...(await sharedWith(u)).map(p => p.id)];
  const [d] = await db('GET', `${T_DOCUMENTS}?select=file_path,content_type&id=eq.${id}&user_id=in.(${owners.join(',')})&env=eq.${DATA_ENV}`);
  if (!d) return send(res, 404, { error: 'Document not found' });
  if (!VIEWABLE.includes(d.content_type)) return send(res, 415, { error: 'This document can be viewed only at the Sripadha office. Please contact our team.' });

  res.setHeader('Cache-Control', 'no-store');
  send(res, 200, { url: await signedDownloadUrl(d.file_path, null, 60), type: d.content_type });
});

/* GET  /api/user/document?id=<docId>             — a very short-lived link the portal's viewer uses to show one of the
                                                    investor's own documents (60 seconds; PDFs and images only).
   POST /api/user/document { id }                  — the investor asks to download that document. The office approves or
                                                    rejects the request on the admin page.
   GET  /api/user/document?id=<docId>&download=1   — a 2-minute download link, given only after the office has approved
                                                    this login's request for this document. */
import { send, onlyMethods, withErrors, isUuid, jsonBody } from '../_lib/common.js';
import { db, signedDownloadUrl, T_DOCUMENTS, T_REQUESTS, DATA_ENV } from '../_lib/db.js';
import { requireUser, sharedWith } from '../_lib/investor.js';
import { notifyAdmins } from '../_lib/push.js';
import { VIEWABLE } from './me.js';

const noTable = e => e && (e.status === 404 || /does not exist|PGRST205|schema cache/i.test(e.message || ''));
const NOT_YET = 'Download requests are not available yet. Please contact our team.';

export default withErrors(async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET', 'POST'])) return;
  const u = await requireUser(req, res); if (!u) return;
  if (u.mustReset) return send(res, 403, { error: 'Please set a new password first.', mustReset: true });

  let id = req.query?.id;
  if (req.method === 'POST') { const b = jsonBody(req, res); if (!b) return; id = b.id; }
  if (!isUuid(id)) return send(res, 400, { error: 'Invalid id' });
  // the user_id filter is what stops one investor opening another investor's file
  // (investors who share this login, such as a spouse on the same mobile number, are included)
  const owners = [u.id, ...(await sharedWith(u)).map(p => p.id)];
  const [d] = await db('GET', `${T_DOCUMENTS}?select=title,file_path,file_name,content_type&id=eq.${id}&user_id=in.(${owners.join(',')})&env=eq.${DATA_ENV}`);
  if (!d) return send(res, 404, { error: 'Document not found' });
  res.setHeader('Cache-Control', 'no-store');

  const mine = `${T_REQUESTS}?user_id=eq.${u.id}&document_id=eq.${id}&env=eq.${DATA_ENV}`;

  if (req.method === 'POST') {
    try {
      const [have] = await db('GET', `${mine}&select=id,status`);
      if (have && have.status !== 'rejected') return send(res, 200, { ok: true, status: have.status });
      if (have) await db('PATCH', `${T_REQUESTS}?id=eq.${have.id}`, { status: 'pending', requested_at: new Date().toISOString(), decided_at: null }, { Prefer: 'return=minimal' });
      else await db('POST', T_REQUESTS, { env: DATA_ENV, user_id: u.id, document_id: id, status: 'pending' }, { Prefer: 'return=minimal' });
    } catch (e) { if (noTable(e)) return send(res, 503, { error: NOT_YET }); throw e; }
    await notifyAdmins({ title: 'Download request', body: `${u.name || 'An investor'} asked to download "${d.title}"`, url: '/admin' });
    return send(res, 200, { ok: true, status: 'pending' });
  }

  if (req.query?.download) {
    let ok;
    try { [ok] = await db('GET', `${mine}&status=eq.approved&select=id`); }
    catch (e) { if (noTable(e)) return send(res, 503, { error: NOT_YET }); throw e; }
    if (!ok) return send(res, 403, { error: 'Our team has not approved this download yet.' });
    // the portal stamps the investor's name and the date on the file before saving it
    return send(res, 200, { url: await signedDownloadUrl(d.file_path, d.file_name || 'document', 120), fileName: d.file_name || 'document', type: d.content_type });
  }

  if (!VIEWABLE.includes(d.content_type)) return send(res, 415, { error: 'This document can be viewed only at the Sripadha office. Please contact our team.' });
  send(res, 200, { url: await signedDownloadUrl(d.file_path, null, 60), type: d.content_type });
});

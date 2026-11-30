/* GET /api/admin/me — who is signed in, and whether the default password still needs replacing. */
import { send, onlyMethods, requireAdmin } from '../_lib/common.js';

export default async function handler(req, res) {
  if (!onlyMethods(req, res, ['GET'])) return;
  const s = await requireAdmin(req, res);
  if (!s) return;
  send(res, 200, { email: s.email, mustReset: s.usingDefault, passwordUpdatedAt: s.cred?.updatedAt || null });
}

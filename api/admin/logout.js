/* POST /api/admin/logout */
import { send, onlyMethods, clearSession } from '../_lib/common.js';

export default function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  clearSession(req, res);
  send(res, 200, { ok: true });
}

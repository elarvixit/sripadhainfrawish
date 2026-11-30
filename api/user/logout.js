/* POST /api/user/logout */
import { send, onlyMethods, clearUserSession } from '../_lib/common.js';

export default function handler(req, res) {
  if (!onlyMethods(req, res, ['POST'])) return;
  clearUserSession(req, res);
  send(res, 200, { ok: true });
}

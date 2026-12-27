import {
  ensureDbOrRespond,
  ensureSafeAuthOrRespond,
  findSessionUserByToken,
  logoutAndCreateGuestSession,
  parseCookies,
  setNoStore,
  setSessionCookie,
  toPublicProfile,
  type VercelApiRequest,
} from '../_workspace.js';
import type { NodeApiResponse } from '../_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  if (!ensureSafeAuthOrRespond(req, res)) return;
  try {
    const cookies = parseCookies(req);
    const existingToken = cookies['sr_session'] || '';
    const existingUser = existingToken ? await findSessionUserByToken(existingToken) : null;
    const { user, rawToken } = await logoutAndCreateGuestSession(existingUser?.id || null);
    setSessionCookie(req, res, rawToken);
    res.status(200).json({ ok: true, userId: user.id, profile: toPublicProfile(user) });
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to log out.';
    res.status(500).json({ error: raw });
  }
}

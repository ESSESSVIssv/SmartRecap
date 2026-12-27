import {
  ensureDbOrRespond,
  ensureSafeAuthOrRespond,
  findSessionUserByToken,
  parseBody,
  parseCookies,
  registerLocalAccount,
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
    const body = parseBody(req.body);
    const { user, rawToken } = await registerLocalAccount({
      currentSessionUserId: existingUser?.id || null,
      email: body.email,
      password: body.password,
      displayName: body.displayName,
    });
    setSessionCookie(req, res, rawToken);
    res.status(201).json({ userId: user.id, profile: toPublicProfile(user) });
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to create account.';
    if (raw.startsWith('VALIDATION:')) {
      res.status(400).json({ error: raw.slice('VALIDATION:'.length) });
      return;
    }
    if (raw.startsWith('CONFLICT:')) {
      res.status(409).json({ error: raw.slice('CONFLICT:'.length) });
      return;
    }
    res.status(500).json({ error: raw });
  }
}

import {
  ensureDbOrRespond,
  ensureSafeAuthOrRespond,
  loginLocalAccount,
  parseBody,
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
    const body = parseBody(req.body);
    const { user, rawToken } = await loginLocalAccount({
      email: body.email,
      password: body.password,
    });
    setSessionCookie(req, res, rawToken);
    res.status(200).json({ userId: user.id, profile: toPublicProfile(user) });
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to sign in.';
    if (raw.startsWith('AUTH:')) {
      res.status(401).json({ error: raw.slice('AUTH:'.length) });
      return;
    }
    res.status(500).json({ error: raw });
  }
}

import {
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  parseBody,
  requireSessionOrRespond,
  setNoStore,
  toPublicProfile,
  updateSessionProfile,
  type VercelApiRequest,
} from './_workspace.js';
import type { NodeApiResponse } from './_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'PATCH') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  if (!ensureSafeMutationOrRespond(req, res)) return;
  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    const updated = await updateSessionProfile(user.id, parseBody(req.body));
    res.status(200).json({ profile: toPublicProfile(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update profile.';
    res.status(500).json({ error: message });
  }
}

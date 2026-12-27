import {
  clearSessionCookie,
  deleteAllWorkspaceData,
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  requireSessionOrRespond,
  setNoStore,
  type VercelApiRequest,
} from './_workspace.js';
import type { NodeApiResponse } from './_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  if (!ensureSafeMutationOrRespond(req, res)) return;
  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    await deleteAllWorkspaceData(user.id);
    clearSessionCookie(req, res);
    res.status(200).json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to permanently delete workspace data.';
    res.status(500).json({ error: message });
  }
}

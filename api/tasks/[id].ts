import {
  deleteWorkspaceActionItem,
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  getRouteParamId,
  parseBody,
  requireSessionOrRespond,
  setNoStore,
  updateWorkspaceActionItem,
  type VercelApiRequest,
} from '../_workspace.js';
import type { NodeApiResponse } from '../_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'PATCH' && req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  if (!ensureSafeMutationOrRespond(req, res)) return;

  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    const itemId = getRouteParamId(req);

    if (req.method === 'DELETE') {
      const deleted = await deleteWorkspaceActionItem(user.id, itemId);
      if (!deleted) {
        res.status(404).json({ error: 'Action item not found in your workspace.' });
        return;
      }
      res.status(200).json({ ok: true });
      return;
    }

    const updated = await updateWorkspaceActionItem(user.id, itemId, parseBody(req.body));
    if (!updated) {
      res.status(404).json({ error: 'Action item not found in your workspace.' });
      return;
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to update action item.';
    if (message.includes('cannot be empty')) {
      res.status(400).json({ error: message });
      return;
    }
    res.status(500).json({ error: message });
  }
}

import {
  createWorkspaceActionItem,
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  parseBody,
  requireSessionOrRespond,
  setNoStore,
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
  if (!ensureSafeMutationOrRespond(req, res)) return;
  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    const created = await createWorkspaceActionItem(user.id, parseBody(req.body));
    res.status(201).json({ ok: true, id: created.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to create action item.';
    if (message.includes('required')) {
      res.status(400).json({ error: message });
      return;
    }
    if (message.includes('not found in your workspace')) {
      res.status(404).json({ error: message });
      return;
    }
    res.status(500).json({ error: message });
  }
}

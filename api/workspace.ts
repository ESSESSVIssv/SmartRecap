import {
  ensureDbOrRespond,
  listWorkspaceActionItems,
  listWorkspaceMeetings,
  requireSessionOrRespond,
  setNoStore,
  toPublicProfile,
  type VercelApiRequest,
} from './_workspace.js';
import type { NodeApiResponse } from './_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    const [meetings, actionItems] = await Promise.all([
      listWorkspaceMeetings(user.id),
      listWorkspaceActionItems(user.id),
    ]);
    res.status(200).json({
      profile: toPublicProfile(user),
      meetings,
      actionItems,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load workspace data.';
    res.status(500).json({ error: message });
  }
}

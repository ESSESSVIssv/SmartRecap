import {
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  importWorkspaceBackup,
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
    const body = parseBody(req.body);
    if (
      body.app !== 'SmartRecap' ||
      body.version !== 1 ||
      !Array.isArray(body.meetings) ||
      !Array.isArray(body.actionItems)
    ) {
      res.status(400).json({ error: 'Invalid SmartRecap v1 backup format.' });
      return;
    }
    if (body.meetings.length > 200 || body.actionItems.length > 500) {
      res.status(400).json({
        error: 'Backup exceeds safe import limits (max 200 meetings, 500 action items).',
      });
      return;
    }
    const result = await importWorkspaceBackup(
      user.id,
      body.meetings as Array<Record<string, unknown>>,
      body.actionItems as Array<Record<string, unknown>>
    );
    res.status(200).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to import backup.';
    res.status(500).json({ error: message });
  }
}

import {
  deleteWorkspaceMeeting,
  ensureDbOrRespond,
  ensureSafeMutationOrRespond,
  getRouteParamId,
  parseBody,
  requireSessionOrRespond,
  setNoStore,
  upsertMeetingWithActionItems,
  type VercelApiRequest,
} from '../_workspace.js';
import type { NodeApiResponse } from '../_shared.js';

export default async function handler(req: VercelApiRequest, res: NodeApiResponse): Promise<void> {
  setNoStore(res);
  if (req.method !== 'PUT' && req.method !== 'DELETE') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  if (!ensureDbOrRespond(res)) return;
  if (!ensureSafeMutationOrRespond(req, res)) return;

  try {
    const user = await requireSessionOrRespond(req, res);
    if (!user) return;
    const meetingId = getRouteParamId(req);

    if (req.method === 'DELETE') {
      const deleted = await deleteWorkspaceMeeting(user.id, meetingId);
      if (!deleted) {
        res.status(404).json({ error: 'Meeting not found in your workspace.' });
        return;
      }
      res.status(200).json({ ok: true });
      return;
    }

    const body = parseBody(req.body);
    const meetingInput =
      body.meeting && typeof body.meeting === 'object' && !Array.isArray(body.meeting)
        ? { ...(body.meeting as Record<string, unknown>) }
        : {};
    meetingInput.id = meetingId;
    const result = await upsertMeetingWithActionItems(
      user.id,
      meetingInput,
      body.draftItems,
      body.existingItemIds
    );
    res.status(200).json({ ok: true, meetingId: result.meetingId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save meeting.';
    if (message.includes('access denied')) {
      res.status(403).json({ error: message });
      return;
    }
    res.status(500).json({ error: message });
  }
}

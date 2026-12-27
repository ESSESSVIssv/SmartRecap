import {
  getOrCreateSession,
  isDatabaseConfigured,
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
  if (!isDatabaseConfigured()) {
    res.status(200).json({
      mode: 'local',
      userId: null,
      profile: null,
      isNew: false,
    });
    return;
  }
  try {
    const { user, isNew } = await getOrCreateSession(req, res);
    res.status(200).json({
      mode: 'cloud',
      userId: user.id,
      profile: toPublicProfile(user),
      isNew,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to initialize workspace session.';
    res.status(500).json({ error: message });
  }
}

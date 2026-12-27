import { getHealthPayload, type NodeApiRequest, type NodeApiResponse } from './_shared.js';

export default function handler(req: NodeApiRequest, res: NodeApiResponse): void {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }
  const result = getHealthPayload();
  res.status(result.status).json(result.body);
}

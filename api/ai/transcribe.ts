import {
  handleAuthedVercelPost,
  runTranscribe,
  type NodeApiRequest,
  type NodeApiResponse,
} from '../_shared.js';

export default async function handler(req: NodeApiRequest, res: NodeApiResponse): Promise<void> {
  await handleAuthedVercelPost(req, res, runTranscribe);
}

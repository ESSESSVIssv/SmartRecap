import {
  handleProtectedVercelPost,
  runSummarize,
  type NodeApiRequest,
  type NodeApiResponse,
} from '../_shared.js';

export default async function handler(req: NodeApiRequest, res: NodeApiResponse): Promise<void> {
  await handleProtectedVercelPost(req, res, runSummarize);
}

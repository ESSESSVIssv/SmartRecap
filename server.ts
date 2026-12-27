import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  getHealthPayload,
  runMemorySearch,
  runSummarize,
  verifySafeRequest,
} from './api/_shared.ts';
import { isDatabaseConfigured } from './src/db/index.ts';
import {
  createAnonymousSession,
  createWorkspaceActionItem,
  deleteAllWorkspaceData,
  deleteWorkspaceActionItem,
  deleteWorkspaceMeeting,
  findSessionUserByToken,
  importWorkspaceBackup,
  listWorkspaceActionItems,
  listWorkspaceMeetings,
  loginLocalAccount,
  logoutLocalAccount,
  registerLocalAccount,
  updateSessionProfile,
  updateWorkspaceActionItem,
  upsertMeetingWithActionItems,
  type SessionUser,
} from './src/db/repository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SESSION_COOKIE_NAME = 'sr_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 365; // 1 year

interface SessionRequest extends express.Request {
  sessionUser?: SessionUser;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
  if (proto && proto.split(',')[0].trim().toLowerCase() === 'https') return true;
  return false;
}

function setSessionCookie(req: express.Request, res: express.Response, rawToken: string): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function toPublicProfile(user: SessionUser) {
  return {
    uid: user.id,
    displayName: user.displayName,
    email: user.accountEmail || 'Private anonymous workspace',
    accountEmail: user.accountEmail || '',
    isRegistered: Boolean(user.isRegistered),
    roleTitle: user.roleTitle,
    organization: user.organization,
    aiConsentAcknowledged: user.aiConsentAcknowledged,
    createdAtMs: user.createdAt.getTime(),
  };
}

function requireDatabaseConfigured(
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'Cloud workspace storage is currently unavailable. Please refresh to continue in your browser workspace.',
    });
    return;
  }
  next();
}

function protectMutation(bucket: 'ai' | 'data', maxRequests: number, errorLabel: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const guard = verifySafeRequest(req.headers, req.ip || req.socket?.remoteAddress, {
      bucket,
      maxRequests,
      errorLabel,
    });
    if (!('ok' in guard)) {
      if (guard.headers) {
        for (const [k, v] of Object.entries(guard.headers)) res.setHeader(k, v);
      }
      res.status(guard.status).json(guard.body);
      return;
    }
    next();
  };
}

const protectAiRoute = protectMutation('ai', 20, 'AI');
const protectAuthRoute = protectMutation('data', 20, 'authentication');
const protectDataMutation = protectMutation('data', 120, 'workspace');

async function requireSession(
  req: SessionRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME] || '';
  if (!rawToken) {
    res.status(401).json({ error: 'Workspace session missing. Refresh the page to initialize a session.' });
    return;
  }
  try {
    const user = await findSessionUserByToken(rawToken);
    if (!user) {
      res.status(401).json({ error: 'Workspace session expired or not found. Refresh to start a session.' });
      return;
    }
    req.sessionUser = user;
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to verify workspace session.';
    res.status(500).json({ error: message });
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Prevent caching of private session/workspace API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    const result = getHealthPayload();
    res.status(result.status).json(result.body);
  });

  // Anonymous session bootstrap: maintains existing HttpOnly cloud session, or signals local mode if DB isn't configured
  app.get('/api/session', async (req, res) => {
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
      const cookies = parseCookies(req.headers.cookie);
      const existingToken = cookies[SESSION_COOKIE_NAME] || '';
      if (existingToken) {
        const existingUser = await findSessionUserByToken(existingToken);
        if (existingUser) {
          res.status(200).json({
            mode: 'cloud',
            userId: existingUser.id,
            profile: toPublicProfile(existingUser),
            isNew: false,
          });
          return;
        }
      }

      const { user, rawToken } = await createAnonymousSession();
      setSessionCookie(req, res, rawToken);
      res.status(200).json({
        mode: 'cloud',
        userId: user.id,
        profile: toPublicProfile(user),
        isNew: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to initialize workspace session.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/auth/register', requireDatabaseConfigured, protectAuthRoute, async (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const existingToken = cookies[SESSION_COOKIE_NAME] || '';
      const existingUser = existingToken ? await findSessionUserByToken(existingToken) : null;
      const body = (req.body || {}) as Record<string, unknown>;
      const { user, rawToken } = await registerLocalAccount({
        currentSessionUserId: existingUser?.id || null,
        email: body.email,
        password: body.password,
        displayName: body.displayName,
      });
      setSessionCookie(req, res, rawToken);
      res.status(201).json({ userId: user.id, profile: toPublicProfile(user) });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Unable to create account.';
      if (raw.startsWith('VALIDATION:')) {
        res.status(400).json({ error: raw.slice('VALIDATION:'.length) });
        return;
      }
      if (raw.startsWith('CONFLICT:')) {
        res.status(409).json({ error: raw.slice('CONFLICT:'.length) });
        return;
      }
      res.status(500).json({ error: raw });
    }
  });

  app.post('/api/auth/login', requireDatabaseConfigured, protectAuthRoute, async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const { user, rawToken } = await loginLocalAccount({
        email: body.email,
        password: body.password,
      });
      setSessionCookie(req, res, rawToken);
      res.status(200).json({ userId: user.id, profile: toPublicProfile(user) });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Unable to sign in.';
      if (raw.startsWith('AUTH:')) {
        res.status(401).json({ error: raw.slice('AUTH:'.length) });
        return;
      }
      res.status(500).json({ error: raw });
    }
  });

  app.post('/api/auth/logout', requireDatabaseConfigured, protectAuthRoute, async (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const existingToken = cookies[SESSION_COOKIE_NAME] || '';
      if (existingToken) {
        const existingUser = await findSessionUserByToken(existingToken);
        if (existingUser) {
          await logoutLocalAccount(existingUser.id);
        }
      }
      // Seamlessly open a fresh empty guest workspace so the app remains usable immediately
      const { user, rawToken } = await createAnonymousSession();
      setSessionCookie(req, res, rawToken);
      res.status(200).json({ ok: true, userId: user.id, profile: toPublicProfile(user) });
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Unable to log out.';
      res.status(500).json({ error: raw });
    }
  });

  app.get('/api/workspace', requireDatabaseConfigured, requireSession, async (req: SessionRequest, res) => {
    try {
      const user = req.sessionUser!;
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
  });

  app.patch(
    '/api/profile',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const updated = await updateSessionProfile(req.sessionUser!.id, {
          displayName: body.displayName,
          roleTitle: body.roleTitle,
          organization: body.organization,
          aiConsentAcknowledged: body.aiConsentAcknowledged,
        });
        res.status(200).json({ profile: toPublicProfile(updated) });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to update profile.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.put(
    '/api/meetings/:id',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const body = (req.body || {}) as {
          meeting?: Record<string, unknown>;
          draftItems?: unknown;
          existingItemIds?: unknown;
        };
        const meetingInput =
          body.meeting && typeof body.meeting === 'object' ? { ...body.meeting } : {};
        meetingInput.id = req.params.id;
        const result = await upsertMeetingWithActionItems(
          req.sessionUser!.id,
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
  );

  app.delete(
    '/api/meetings/:id',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const deleted = await deleteWorkspaceMeeting(req.sessionUser!.id, String(req.params.id || ''));
        if (!deleted) {
          res.status(404).json({ error: 'Meeting not found in your workspace.' });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to delete meeting.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/tasks',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const created = await createWorkspaceActionItem(req.sessionUser!.id, body);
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
  );

  app.patch(
    '/api/tasks/:id',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const body = (req.body || {}) as Record<string, unknown>;
        const updated = await updateWorkspaceActionItem(
          req.sessionUser!.id,
          String(req.params.id || ''),
          body
        );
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
  );

  app.delete(
    '/api/tasks/:id',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const deleted = await deleteWorkspaceActionItem(req.sessionUser!.id, String(req.params.id || ''));
        if (!deleted) {
          res.status(404).json({ error: 'Action item not found in your workspace.' });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to delete action item.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/backup/import',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        const body = (req.body || {}) as {
          app?: unknown;
          version?: unknown;
          meetings?: unknown;
          actionItems?: unknown;
        };
        if (body.app !== 'SmartRecap' || body.version !== 1 || !Array.isArray(body.meetings) || !Array.isArray(body.actionItems)) {
          res.status(400).json({ error: 'Invalid SmartRecap v1 backup format.' });
          return;
        }
        if (body.meetings.length > 200 || body.actionItems.length > 500) {
          res.status(400).json({ error: 'Backup exceeds safe import limits (max 200 meetings, 500 action items).' });
          return;
        }
        const result = await importWorkspaceBackup(
          req.sessionUser!.id,
          body.meetings as Array<Record<string, unknown>>,
          body.actionItems as Array<Record<string, unknown>>
        );
        res.status(200).json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to import backup.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/account',
    requireDatabaseConfigured,
    protectDataMutation,
    requireSession,
    async (req: SessionRequest, res) => {
      try {
        await deleteAllWorkspaceData(req.sessionUser!.id);
        clearSessionCookie(req, res);
        res.status(200).json({ ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to permanently delete workspace data.';
        res.status(500).json({ error: message });
      }
    }
  );

  const requireSessionIfDbConfigured = (
    req: SessionRequest,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (!isDatabaseConfigured()) {
      next();
      return;
    }
    void requireSession(req, res, next);
  };

  app.post('/api/ai/summarize', protectAiRoute, requireSessionIfDbConfigured, async (req, res) => {
    const result = await runSummarize(req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/ai/memory-search', protectAiRoute, requireSessionIfDbConfigured, async (req, res) => {
    const result = await runMemorySearch(req.body);
    res.status(result.status).json(result.body);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SmartRecap server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SmartRecap server:', err);
  process.exit(1);
});

import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import {
  verifySafeRequest,
  type NodeApiRequest,
  type NodeApiResponse,
} from './_shared.js';

export interface VercelApiRequest extends NodeApiRequest {
  query?: Record<string, string | string[] | undefined>;
  secure?: boolean;
  ip?: string;
}

interface StoredDecision {
  id: string;
  text: string;
  status: 'Confirmed' | 'Proposed' | 'Needs Confirmation';
  rationale: string;
}

const anonymousUsers = pgTable('anonymous_users', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  displayName: text('display_name').notNull().default('Personal Workspace'),
  roleTitle: text('role_title').notNull().default(''),
  organization: text('organization').notNull().default(''),
  aiConsentAcknowledged: boolean('ai_consent_acknowledged').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
});

const localAccounts = pgTable('local_accounts', {
  email: text('email').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => anonymousUsers.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

const meetings = pgTable(
  'meetings',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => anonymousUsers.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    dateTime: text('date_time').notNull(),
    participants: jsonb('participants').$type<string[]>().notNull().default([]),
    category: text('category').notNull().default('Other'),
    description: text('description').notNull().default(''),
    transcript: text('transcript').notNull().default(''),
    sourceType: text('source_type').notNull().default('paste'),
    status: text('status').notNull().default('Draft'),
    aiConsentGranted: boolean('ai_consent_granted').notNull().default(false),
    aiConsentAt: text('ai_consent_at').notNull().default(''),
    aiError: text('ai_error').notNull().default(''),
    executiveSummary: text('executive_summary').notNull().default(''),
    detailedSummary: text('detailed_summary').notNull().default(''),
    keyDiscussionPoints: jsonb('key_discussion_points').$type<string[]>().notNull().default([]),
    decisions: jsonb('decisions').$type<StoredDecision[]>().notNull().default([]),
    unresolvedQuestions: jsonb('unresolved_questions').$type<string[]>().notNull().default([]),
    risksAndBlockers: jsonb('risks_and_blockers').$type<string[]>().notNull().default([]),
    importantFollowUps: jsonb('important_follow_ups').$type<string[]>().notNull().default([]),
    approvedAt: text('approved_at').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('meetings_user_id_idx').on(table.userId)]
);

const actionItems = pgTable(
  'action_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => anonymousUsers.id, { onDelete: 'cascade' }),
    meetingId: text('meeting_id')
      .notNull()
      .references(() => meetings.id, { onDelete: 'cascade' }),
    meetingTitle: text('meeting_title').notNull(),
    meetingDate: text('meeting_date').notNull(),
    description: text('description').notNull(),
    assignee: text('assignee').notNull().default('Not specified'),
    deadline: text('deadline').notNull().default('Not specified'),
    priority: text('priority').notNull().default('Medium'),
    status: text('status').notNull().default('Pending'),
    evidenceQuote: text('evidence_quote').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('action_items_user_id_idx').on(table.userId),
    index('action_items_meeting_id_idx').on(table.meetingId),
  ]
);

const schema = { anonymousUsers, localAccounts, meetings, actionItems };

declare global {
  var _srVercelPool: Pool | undefined;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME']
  );
}

function getDb() {
  if (!global._srVercelPool) {
    global._srVercelPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      ...(process.env['SQL_SSL'] === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
      max: 5,
      connectionTimeoutMillis: 15000,
    });
    global._srVercelPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return drizzle(global._srVercelPool, { schema });
}

export interface SessionUser {
  id: string;
  displayName: string;
  roleTitle: string;
  organization: string;
  aiConsentAcknowledged: boolean;
  accountEmail?: string | null;
  isRegistered?: boolean;
  createdAt: Date;
}

const SESSION_COOKIE_NAME = 'sr_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 365;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

const MAX_STR = {
  id: 128,
  displayName: 120,
  roleTitle: 120,
  organization: 120,
  title: 200,
  dateTime: 64,
  category: 40,
  description: 2000,
  transcript: 120000,
  sourceType: 24,
  status: 24,
  aiError: 1000,
  executiveSummary: 5000,
  detailedSummary: 15000,
  taskDescription: 1000,
  assignee: 150,
  deadline: 64,
  evidenceQuote: 500,
} as const;

function clamp(val: unknown, max: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function cleanList(val: unknown, maxItems = 100, maxItemLen = 1000): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((v) => (typeof v === 'string' ? v.trim().slice(0, maxItemLen) : ''))
    .filter(Boolean)
    .slice(0, maxItems);
}

function cleanDecisions(val: unknown): StoredDecision[] {
  if (!Array.isArray(val)) return [];
  const validStatuses = new Set(['Confirmed', 'Proposed', 'Needs Confirmation']);
  return val
    .slice(0, 100)
    .map((d) => {
      const rec = (d || {}) as Record<string, unknown>;
      const rawStatus = typeof rec.status === 'string' ? rec.status : 'Needs Confirmation';
      const id =
        typeof rec.id === 'string' && ID_PATTERN.test(rec.id)
          ? rec.id
          : `dec_${crypto.randomUUID().replace(/-/g, '')}`;
      return {
        id,
        text: clamp(rec.text, 1000),
        status: (validStatuses.has(rawStatus) ? rawStatus : 'Needs Confirmation') as StoredDecision['status'],
        rationale: clamp(rec.rationale, 1000) || 'Not specified',
      };
    })
    .filter((d) => d.text.length > 0);
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function generateSafeRecordId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`.slice(0, MAX_STR.id);
}

export function setNoStore(res: NodeApiResponse): void {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
  }
}

export function parseBody(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function getRouteParamId(req: VercelApiRequest): string {
  const raw = req.query?.id;
  if (Array.isArray(raw)) return String(raw[0] || '');
  return typeof raw === 'string' ? raw : '';
}

function getHeader(req: VercelApiRequest, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(req.headers || {})) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] || '' : v || '';
    }
  }
  return '';
}

export function parseCookies(req: VercelApiRequest): Record<string, string> {
  const cookieHeader = getHeader(req, 'cookie');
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

function isHttpsRequest(req: VercelApiRequest): boolean {
  if (req.secure) return true;
  const proto = getHeader(req, 'x-forwarded-proto');
  if (proto && proto.split(',')[0].trim().toLowerCase() === 'https') return true;
  return false;
}

export function setSessionCookie(req: VercelApiRequest, res: NodeApiResponse, rawToken: string): void {
  if (typeof res.setHeader !== 'function') return;
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) attrs.push('Secure', 'Partitioned');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: VercelApiRequest, res: NodeApiResponse): void {
  if (typeof res.setHeader !== 'function') return;
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) attrs.push('Secure', 'Partitioned');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function toPublicProfile(user: SessionUser) {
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

export function ensureDbOrRespond(res: NodeApiResponse): boolean {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'Cloud workspace storage is currently unavailable. Please refresh to continue in your browser workspace.',
    });
    return false;
  }
  return true;
}

export function ensureSafeMutationOrRespond(req: VercelApiRequest, res: NodeApiResponse): boolean {
  const guard = verifySafeRequest(req.headers, req.ip || req.socket?.remoteAddress, {
    bucket: 'data',
    maxRequests: 120,
    errorLabel: 'workspace',
  });
  if (!('ok' in guard)) {
    if (guard.headers && typeof res.setHeader === 'function') {
      for (const [k, v] of Object.entries(guard.headers)) res.setHeader(k, v);
    }
    res.status(guard.status).json(guard.body);
    return false;
  }
  return true;
}

export async function findSessionUserByToken(rawToken: string): Promise<SessionUser | null> {
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) return null;
  const db = getDb();
  const tokenHash = hashSessionToken(rawToken);
  try {
    const rows = await db
      .select({
        id: anonymousUsers.id,
        displayName: anonymousUsers.displayName,
        roleTitle: anonymousUsers.roleTitle,
        organization: anonymousUsers.organization,
        aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
        createdAt: anonymousUsers.createdAt,
      })
      .from(anonymousUsers)
      .where(eq(anonymousUsers.tokenHash, tokenHash))
      .limit(1);

    const user = rows[0];
    if (!user) return null;

    const linked = await db
      .select({ email: localAccounts.email })
      .from(localAccounts)
      .where(eq(localAccounts.userId, user.id))
      .limit(1);

    await db
      .update(anonymousUsers)
      .set({ lastSeenAt: new Date() })
      .where(eq(anonymousUsers.id, user.id));

    return {
      ...user,
      accountEmail: linked[0]?.email || null,
      isRegistered: Boolean(linked[0]?.email),
    };
  } catch (error) {
    console.error('Database session lookup failed:', error);
    throw new Error('Unable to access session storage. Please try again later.', { cause: error });
  }
}

export async function requireSessionOrRespond(
  req: VercelApiRequest,
  res: NodeApiResponse
): Promise<SessionUser | null> {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME] || '';
  if (!rawToken) {
    res.status(401).json({ error: 'Workspace session missing. Refresh the page to initialize a session.' });
    return null;
  }
  const user = await findSessionUserByToken(rawToken);
  if (!user) {
    res.status(401).json({ error: 'Workspace session expired or not found. Refresh to start a session.' });
    return null;
  }
  return user;
}

export async function getOrCreateSession(req: VercelApiRequest, res: NodeApiResponse) {
  const cookies = parseCookies(req);
  const existingToken = cookies[SESSION_COOKIE_NAME] || '';
  if (existingToken) {
    const existing = await findSessionUserByToken(existingToken);
    if (existing) {
      return { user: existing, isNew: false };
    }
  }

  const db = getDb();
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const id = `anon_${crypto.randomUUID().replace(/-/g, '')}`;
  try {
    const inserted = await db
      .insert(anonymousUsers)
      .values({
        id,
        tokenHash,
        displayName: 'Personal Workspace',
        roleTitle: '',
        organization: '',
        aiConsentAcknowledged: false,
      })
      .returning({
        id: anonymousUsers.id,
        displayName: anonymousUsers.displayName,
        roleTitle: anonymousUsers.roleTitle,
        organization: anonymousUsers.organization,
        aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
        createdAt: anonymousUsers.createdAt,
      });

    setSessionCookie(req, res, rawToken);
    return { user: inserted[0], isNew: true };
  } catch (error) {
    console.error('Database anonymous session creation failed:', error);
    throw new Error('Unable to initialize workspace session. Please try again later.', { cause: error });
  }
}

export async function updateSessionProfile(userId: string, updates: Record<string, unknown>): Promise<SessionUser> {
  const db = getDb();
  const patch: Partial<typeof anonymousUsers.$inferInsert> = { lastSeenAt: new Date() };
  if (updates.displayName !== undefined) {
    patch.displayName = clamp(updates.displayName, MAX_STR.displayName) || 'Personal Workspace';
  }
  if (updates.roleTitle !== undefined) patch.roleTitle = clamp(updates.roleTitle, MAX_STR.roleTitle);
  if (updates.organization !== undefined) patch.organization = clamp(updates.organization, MAX_STR.organization);
  if (updates.aiConsentAcknowledged !== undefined) {
    patch.aiConsentAcknowledged = Boolean(updates.aiConsentAcknowledged);
  }

  try {
    const updated = await db
      .update(anonymousUsers)
      .set(patch)
      .where(eq(anonymousUsers.id, userId))
      .returning({
        id: anonymousUsers.id,
        displayName: anonymousUsers.displayName,
        roleTitle: anonymousUsers.roleTitle,
        organization: anonymousUsers.organization,
        aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
        createdAt: anonymousUsers.createdAt,
      });
    if (!updated[0]) throw new Error('Session user not found.');
    return updated[0];
  } catch (error) {
    console.error('Database profile update failed:', error);
    throw new Error('Unable to update workspace profile. Please try again later.', { cause: error });
  }
}

export async function listWorkspaceMeetings(userId: string) {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(meetings)
      .where(eq(meetings.userId, userId))
      .orderBy(desc(meetings.dateTime), desc(meetings.updatedAt));

    return rows.map((m) => ({
      id: m.id,
      ownerId: m.userId,
      title: m.title,
      dateTime: m.dateTime,
      participants: Array.isArray(m.participants) ? m.participants : [],
      category: m.category,
      description: m.description,
      transcript: m.transcript,
      sourceType: m.sourceType,
      recordingDurationSec: 0,
      status: m.status,
      aiConsentGranted: m.aiConsentGranted,
      aiConsentAt: m.aiConsentAt,
      aiError: m.aiError,
      executiveSummary: m.executiveSummary,
      detailedSummary: m.detailedSummary,
      keyDiscussionPoints: Array.isArray(m.keyDiscussionPoints) ? m.keyDiscussionPoints : [],
      decisions: Array.isArray(m.decisions) ? m.decisions : [],
      unresolvedQuestions: Array.isArray(m.unresolvedQuestions) ? m.unresolvedQuestions : [],
      risksAndBlockers: Array.isArray(m.risksAndBlockers) ? m.risksAndBlockers : [],
      importantFollowUps: Array.isArray(m.importantFollowUps) ? m.importantFollowUps : [],
      approvedAt: m.approvedAt,
      createdAtMs: m.createdAt.getTime(),
      updatedAtMs: m.updatedAt.getTime(),
    }));
  } catch (error) {
    console.error('Database meeting list failed:', error);
    throw new Error('Unable to load meetings. Please try again later.', { cause: error });
  }
}

export async function listWorkspaceActionItems(userId: string) {
  const db = getDb();
  try {
    const rows = await db
      .select()
      .from(actionItems)
      .where(eq(actionItems.userId, userId))
      .orderBy(desc(actionItems.updatedAt));

    return rows.map((t) => ({
      id: t.id,
      ownerId: t.userId,
      meetingId: t.meetingId,
      meetingTitle: t.meetingTitle,
      meetingDate: t.meetingDate,
      description: t.description,
      assignee: t.assignee,
      deadline: t.deadline,
      priority: t.priority,
      status: t.status,
      evidenceQuote: t.evidenceQuote,
      createdAtMs: t.createdAt.getTime(),
      updatedAtMs: t.updatedAt.getTime(),
    }));
  } catch (error) {
    console.error('Database action item list failed:', error);
    throw new Error('Unable to load action items. Please try again later.', { cause: error });
  }
}

export async function upsertMeetingWithActionItems(
  userId: string,
  meetingInput: Record<string, unknown>,
  draftItemsInput: unknown,
  existingItemIdsInput: unknown
): Promise<{ meetingId: string }> {
  const db = getDb();
  const rawId = clamp(meetingInput.id, MAX_STR.id);
  const meetingId = rawId && ID_PATTERN.test(rawId) ? rawId : generateSafeRecordId('mtg');
  const title = clamp(meetingInput.title, MAX_STR.title) || 'Untitled Meeting';
  const dateTime = clamp(meetingInput.dateTime, MAX_STR.dateTime) || new Date().toISOString().slice(0, 16);
  const now = new Date();

  const validStatuses = new Set(['Draft', 'Processing', 'Failed', 'Saved']);
  const status = validStatuses.has(String(meetingInput.status)) ? String(meetingInput.status) : 'Draft';
  const validSources = new Set(['paste', 'manual', 'recording', 'upload']);
  const sourceType = validSources.has(String(meetingInput.sourceType)) ? String(meetingInput.sourceType) : 'paste';
  const validCategories = new Set([
    'Team Sync', 'Product', 'Planning', 'Client', 'Research', 'Study Group', '1-on-1', 'Other',
  ]);
  const category = validCategories.has(String(meetingInput.category)) ? String(meetingInput.category) : 'Other';

  const cleanValues = {
    title,
    dateTime,
    participants: cleanList(meetingInput.participants, 50, 120),
    category,
    description: clamp(meetingInput.description, MAX_STR.description),
    transcript: clamp(meetingInput.transcript, MAX_STR.transcript),
    sourceType,
    status,
    aiConsentGranted: Boolean(meetingInput.aiConsentGranted),
    aiConsentAt: clamp(meetingInput.aiConsentAt, 64),
    aiError: clamp(meetingInput.aiError, MAX_STR.aiError),
    executiveSummary: clamp(meetingInput.executiveSummary, MAX_STR.executiveSummary),
    detailedSummary: clamp(meetingInput.detailedSummary, MAX_STR.detailedSummary),
    keyDiscussionPoints: cleanList(meetingInput.keyDiscussionPoints),
    decisions: cleanDecisions(meetingInput.decisions),
    unresolvedQuestions: cleanList(meetingInput.unresolvedQuestions),
    risksAndBlockers: cleanList(meetingInput.risksAndBlockers),
    importantFollowUps: cleanList(meetingInput.importantFollowUps),
    approvedAt: clamp(meetingInput.approvedAt, 64),
    updatedAt: now,
  };

  try {
    await db.transaction(async (tx) => {
      const existingOwner = await tx
        .select({ userId: meetings.userId })
        .from(meetings)
        .where(eq(meetings.id, meetingId))
        .limit(1);

      if (existingOwner[0] && existingOwner[0].userId !== userId) {
        throw new Error('Meeting ID conflict: access denied.');
      }

      if (existingOwner[0]) {
        await tx
          .update(meetings)
          .set(cleanValues)
          .where(and(eq(meetings.id, meetingId), eq(meetings.userId, userId)));
      } else {
        await tx.insert(meetings).values({ id: meetingId, userId, ...cleanValues, createdAt: now });
      }

      const existingIds = Array.isArray(existingItemIdsInput)
        ? existingItemIdsInput.filter((v): v is string => typeof v === 'string' && ID_PATTERN.test(v)).slice(0, 200)
        : [];
      const draftItems = Array.isArray(draftItemsInput) ? draftItemsInput.slice(0, 200) : [];
      const keptIds = new Set<string>();
      const validPriorities = new Set(['Not specified', 'Low', 'Medium', 'High']);
      const validTaskStatuses = new Set(['Pending', 'In Progress', 'Completed']);

      for (const rawItem of draftItems) {
        const t = (rawItem || {}) as Record<string, unknown>;
        const descText = clamp(t.description, MAX_STR.taskDescription);
        if (!descText) continue;

        const rawTaskId = clamp(t.id, MAX_STR.id);
        const taskId = rawTaskId && ID_PATTERN.test(rawTaskId) ? rawTaskId : generateSafeRecordId('tsk');
        const priority = validPriorities.has(String(t.priority)) ? String(t.priority) : 'Not specified';
        const taskStatus = validTaskStatuses.has(String(t.status)) ? String(t.status) : 'Pending';

        const taskExisting = await tx
          .select({ userId: actionItems.userId })
          .from(actionItems)
          .where(eq(actionItems.id, taskId))
          .limit(1);

        if (taskExisting[0] && taskExisting[0].userId !== userId) continue;

        keptIds.add(taskId);
        if (taskExisting[0]) {
          await tx
            .update(actionItems)
            .set({
              meetingTitle: title,
              meetingDate: dateTime,
              description: descText,
              assignee: clamp(t.assignee, MAX_STR.assignee) || 'Not specified',
              deadline: clamp(t.deadline, MAX_STR.deadline) || 'Not specified',
              priority,
              status: taskStatus,
              evidenceQuote: clamp(t.evidenceQuote, MAX_STR.evidenceQuote),
              updatedAt: now,
            })
            .where(and(eq(actionItems.id, taskId), eq(actionItems.userId, userId)));
        } else {
          await tx.insert(actionItems).values({
            id: taskId,
            userId,
            meetingId,
            meetingTitle: title,
            meetingDate: dateTime,
            description: descText,
            assignee: clamp(t.assignee, MAX_STR.assignee) || 'Not specified',
            deadline: clamp(t.deadline, MAX_STR.deadline) || 'Not specified',
            priority,
            status: taskStatus,
            evidenceQuote: clamp(t.evidenceQuote, MAX_STR.evidenceQuote),
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      const toDelete = existingIds.filter((id) => !keptIds.has(id));
      if (toDelete.length > 0) {
        await tx
          .delete(actionItems)
          .where(and(eq(actionItems.userId, userId), eq(actionItems.meetingId, meetingId), inArray(actionItems.id, toDelete)));
      }
    });

    return { meetingId };
  } catch (error) {
    if (error instanceof Error && error.message.includes('access denied')) throw error;
    console.error('Database save meeting failed:', error);
    throw new Error('Unable to save meeting. Please try again later.', { cause: error });
  }
}

export async function deleteWorkspaceMeeting(userId: string, meetingId: string): Promise<boolean> {
  if (!ID_PATTERN.test(meetingId)) return false;
  const db = getDb();
  try {
    const deleted = await db
      .delete(meetings)
      .where(and(eq(meetings.id, meetingId), eq(meetings.userId, userId)))
      .returning({ id: meetings.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database delete meeting failed:', error);
    throw new Error('Unable to delete meeting. Please try again later.', { cause: error });
  }
}

export async function createWorkspaceActionItem(
  userId: string,
  input: Record<string, unknown>
): Promise<{ id: string }> {
  const meetingId = clamp(input.meetingId, MAX_STR.id);
  const description = clamp(input.description, MAX_STR.taskDescription);
  if (!meetingId || !ID_PATTERN.test(meetingId)) throw new Error('Valid related meeting is required.');
  if (!description) throw new Error('Task description is required.');

  const validPriorities = new Set(['Not specified', 'Low', 'Medium', 'High']);
  const validStatuses = new Set(['Pending', 'In Progress', 'Completed']);
  const priority = validPriorities.has(String(input.priority)) ? String(input.priority) : 'Not specified';
  const status = validStatuses.has(String(input.status)) ? String(input.status) : 'Pending';
  const db = getDb();

  try {
    const parent = await db
      .select({ id: meetings.id, title: meetings.title, dateTime: meetings.dateTime })
      .from(meetings)
      .where(and(eq(meetings.id, meetingId), eq(meetings.userId, userId)))
      .limit(1);
    if (!parent[0]) throw new Error('Related meeting not found in your workspace.');

    const id = generateSafeRecordId('tsk');
    const now = new Date();
    await db.insert(actionItems).values({
      id,
      userId,
      meetingId: parent[0].id,
      meetingTitle: parent[0].title,
      meetingDate: parent[0].dateTime,
      description,
      assignee: clamp(input.assignee, MAX_STR.assignee) || 'Not specified',
      deadline: clamp(input.deadline, MAX_STR.deadline) || 'Not specified',
      priority,
      status,
      evidenceQuote: clamp(input.evidenceQuote, MAX_STR.evidenceQuote),
      createdAt: now,
      updatedAt: now,
    });
    return { id };
  } catch (error) {
    if (error instanceof Error && error.message.includes('not found in your workspace')) throw error;
    console.error('Database create action item failed:', error);
    throw new Error('Unable to create action item. Please try again later.', { cause: error });
  }
}

export async function updateWorkspaceActionItem(
  userId: string,
  itemId: string,
  updates: Record<string, unknown>
): Promise<boolean> {
  if (!ID_PATTERN.test(itemId)) return false;
  const patch: Partial<typeof actionItems.$inferInsert> = { updatedAt: new Date() };
  if (updates.description !== undefined) {
    const descVal = clamp(updates.description, MAX_STR.taskDescription);
    if (!descVal) throw new Error('Task description cannot be empty.');
    patch.description = descVal;
  }
  if (updates.assignee !== undefined) patch.assignee = clamp(updates.assignee, MAX_STR.assignee) || 'Not specified';
  if (updates.deadline !== undefined) patch.deadline = clamp(updates.deadline, MAX_STR.deadline) || 'Not specified';
  if (updates.priority !== undefined && ['Not specified', 'Low', 'Medium', 'High'].includes(String(updates.priority))) {
    patch.priority = String(updates.priority);
  }
  if (updates.status !== undefined && ['Pending', 'In Progress', 'Completed'].includes(String(updates.status))) {
    patch.status = String(updates.status);
  }
  if (updates.evidenceQuote !== undefined) patch.evidenceQuote = clamp(updates.evidenceQuote, MAX_STR.evidenceQuote);

  const db = getDb();
  try {
    const updated = await db
      .update(actionItems)
      .set(patch)
      .where(and(eq(actionItems.id, itemId), eq(actionItems.userId, userId)))
      .returning({ id: actionItems.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Database update action item failed:', error);
    throw new Error('Unable to update action item. Please try again later.', { cause: error });
  }
}

export async function deleteWorkspaceActionItem(userId: string, itemId: string): Promise<boolean> {
  if (!ID_PATTERN.test(itemId)) return false;
  const db = getDb();
  try {
    const deleted = await db
      .delete(actionItems)
      .where(and(eq(actionItems.id, itemId), eq(actionItems.userId, userId)))
      .returning({ id: actionItems.id });
    return deleted.length > 0;
  } catch (error) {
    console.error('Database delete action item failed:', error);
    throw new Error('Unable to delete action item. Please try again later.', { cause: error });
  }
}

export async function importWorkspaceBackup(
  userId: string,
  backupMeetings: Array<Record<string, unknown>>,
  backupTasks: Array<Record<string, unknown>>
): Promise<{ importedMeetings: number; importedTasks: number }> {
  const db = getDb();
  const safeMeetings = backupMeetings.slice(0, 200);
  const safeTasks = backupTasks.slice(0, 500);
  const tasksByMeeting = new Map<string, Array<Record<string, unknown>>>();

  for (const t of safeTasks) {
    const mid = clamp(t.meetingId, MAX_STR.id);
    if (!mid) continue;
    const arr = tasksByMeeting.get(mid) || [];
    arr.push(t);
    tasksByMeeting.set(mid, arr);
  }

  let importedMeetings = 0;
  let importedTasks = 0;

  for (const m of safeMeetings) {
    const origId = clamp(m.id, MAX_STR.id);
    const linkedTasks = tasksByMeeting.get(origId) || [];
    let targetMeetingId = origId && ID_PATTERN.test(origId) ? origId : generateSafeRecordId('mtg');

    const existing = await db
      .select({ userId: meetings.userId })
      .from(meetings)
      .where(eq(meetings.id, targetMeetingId))
      .limit(1);
    if (existing[0] && existing[0].userId !== userId) {
      targetMeetingId = generateSafeRecordId('mtg');
    }

    const remappedTasks = linkedTasks.map((t) => ({
      ...t,
      id: generateSafeRecordId('tsk'),
      meetingId: targetMeetingId,
    }));

    await upsertMeetingWithActionItems(userId, { ...m, id: targetMeetingId }, remappedTasks, []);
    importedMeetings += 1;
    importedTasks += remappedTasks.length;
  }

  return { importedMeetings, importedTasks };
}

export async function deleteAllWorkspaceData(userId: string): Promise<void> {
  const db = getDb();
  try {
    await db.delete(anonymousUsers).where(eq(anonymousUsers.id, userId));
  } catch (error) {
    console.error('Database account deletion failed:', error);
    throw new Error('Unable to permanently delete workspace data. Please try again later.', { cause: error });
  }
}

export function ensureSafeAuthOrRespond(req: VercelApiRequest, res: NodeApiResponse): boolean {
  const guard = verifySafeRequest(req.headers, req.ip || req.socket?.remoteAddress, {
    bucket: 'auth',
    maxRequests: 20,
    errorLabel: 'authentication',
  });
  if (!('ok' in guard)) {
    if (guard.headers && typeof res.setHeader === 'function') {
      for (const [k, v] of Object.entries(guard.headers)) res.setHeader(k, v);
    }
    res.status(guard.status).json(guard.body);
    return false;
  }
  return true;
}

const ACCOUNT_ID_PATTERN = /^[a-z0-9._@+-]{3,120}$/;

function normalizeAccountIdentifier(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 120);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export async function registerLocalAccount(input: {
  currentSessionUserId?: string | null;
  email: unknown;
  password: unknown;
  displayName?: unknown;
}): Promise<{ user: SessionUser; rawToken: string }> {
  const email = normalizeAccountIdentifier(input.email);
  const password = typeof input.password === 'string' ? input.password : '';
  const displayName = clamp(input.displayName, MAX_STR.displayName);

  if (!email || !ACCOUNT_ID_PATTERN.test(email)) {
    throw new Error('VALIDATION:Enter a valid email address or username (3–120 characters, letters, numbers, . _ @ + -).');
  }
  if (password.length < 8 || password.length > 128) {
    throw new Error('VALIDATION:Password must be between 8 and 128 characters.');
  }

  const db = getDb();
  const passwordHash = hashPassword(password);
  const newRawToken = generateSessionToken();
  const newTokenHash = hashSessionToken(newRawToken);

  try {
    const existingEmail = await db
      .select({ email: localAccounts.email })
      .from(localAccounts)
      .where(eq(localAccounts.email, email))
      .limit(1);
    if (existingEmail[0]) {
      throw new Error('CONFLICT:An account with that email or username already exists.');
    }

    let targetUserId = '';
    if (input.currentSessionUserId) {
      const alreadyLinked = await db
        .select({ email: localAccounts.email })
        .from(localAccounts)
        .where(eq(localAccounts.userId, input.currentSessionUserId))
        .limit(1);
      if (!alreadyLinked[0]) {
        const ownsRow = await db
          .select({ id: anonymousUsers.id })
          .from(anonymousUsers)
          .where(eq(anonymousUsers.id, input.currentSessionUserId))
          .limit(1);
        if (ownsRow[0]) targetUserId = ownsRow[0].id;
      }
    }

    const user = await db.transaction(async (tx) => {
      let row: {
        id: string;
        displayName: string;
        roleTitle: string;
        organization: string;
        aiConsentAcknowledged: boolean;
        createdAt: Date;
      };
      if (targetUserId) {
        const updated = await tx
          .update(anonymousUsers)
          .set({ tokenHash: newTokenHash, lastSeenAt: new Date(), ...(displayName ? { displayName } : {}) })
          .where(eq(anonymousUsers.id, targetUserId))
          .returning({
            id: anonymousUsers.id,
            displayName: anonymousUsers.displayName,
            roleTitle: anonymousUsers.roleTitle,
            organization: anonymousUsers.organization,
            aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
            createdAt: anonymousUsers.createdAt,
          });
        row = updated[0];
      } else {
        const id = `anon_${crypto.randomUUID().replace(/-/g, '')}`;
        const inserted = await tx
          .insert(anonymousUsers)
          .values({
            id,
            tokenHash: newTokenHash,
            displayName: displayName || email.split('@')[0] || 'Personal Workspace',
            roleTitle: '',
            organization: '',
            aiConsentAcknowledged: false,
          })
          .returning({
            id: anonymousUsers.id,
            displayName: anonymousUsers.displayName,
            roleTitle: anonymousUsers.roleTitle,
            organization: anonymousUsers.organization,
            aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
            createdAt: anonymousUsers.createdAt,
          });
        row = inserted[0];
      }
      await tx.insert(localAccounts).values({ email, userId: row.id, passwordHash });
      return row;
    });

    return { user: { ...user, accountEmail: email, isRegistered: true }, rawToken: newRawToken };
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith('VALIDATION:') || error.message.startsWith('CONFLICT:'))) {
      throw error;
    }
    const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      throw new Error('CONFLICT:An account with that email or username already exists.');
    }
    console.error('Local account registration failed:', error);
    throw new Error('Unable to create account right now. Please try again later.', { cause: error });
  }
}

export async function loginLocalAccount(input: {
  email: unknown;
  password: unknown;
}): Promise<{ user: SessionUser; rawToken: string }> {
  const email = normalizeAccountIdentifier(input.email);
  const password = typeof input.password === 'string' ? input.password : '';
  if (!email || !password || password.length > 128) {
    throw new Error('AUTH:Invalid email/username or password.');
  }

  const db = getDb();
  try {
    const accountRows = await db
      .select({ email: localAccounts.email, userId: localAccounts.userId, passwordHash: localAccounts.passwordHash })
      .from(localAccounts)
      .where(eq(localAccounts.email, email))
      .limit(1);

    const account = accountRows[0];
    if (!account || !verifyPassword(password, account.passwordHash)) {
      throw new Error('AUTH:Invalid email/username or password.');
    }

    const newRawToken = generateSessionToken();
    const newTokenHash = hashSessionToken(newRawToken);
    const updated = await db
      .update(anonymousUsers)
      .set({ tokenHash: newTokenHash, lastSeenAt: new Date() })
      .where(eq(anonymousUsers.id, account.userId))
      .returning({
        id: anonymousUsers.id,
        displayName: anonymousUsers.displayName,
        roleTitle: anonymousUsers.roleTitle,
        organization: anonymousUsers.organization,
        aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
        createdAt: anonymousUsers.createdAt,
      });
    if (!updated[0]) throw new Error('AUTH:Invalid email/username or password.');
    return { user: { ...updated[0], accountEmail: account.email, isRegistered: true }, rawToken: newRawToken };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('AUTH:')) throw error;
    console.error('Local account sign-in failed:', error);
    throw new Error('Unable to sign in right now. Please try again later.', { cause: error });
  }
}

export async function logoutAndCreateGuestSession(currentUserId: string | null) {
  const db = getDb();
  if (currentUserId) {
    const revokedHash = hashSessionToken(`revoked_${crypto.randomBytes(32).toString('hex')}`);
    await db
      .update(anonymousUsers)
      .set({ tokenHash: revokedHash })
      .where(eq(anonymousUsers.id, currentUserId));
  }
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const id = `anon_${crypto.randomUUID().replace(/-/g, '')}`;
  const inserted = await db
    .insert(anonymousUsers)
    .values({
      id,
      tokenHash,
      displayName: 'Personal Workspace',
      roleTitle: '',
      organization: '',
      aiConsentAcknowledged: false,
    })
    .returning({
      id: anonymousUsers.id,
      displayName: anonymousUsers.displayName,
      roleTitle: anonymousUsers.roleTitle,
      organization: anonymousUsers.organization,
      aiConsentAcknowledged: anonymousUsers.aiConsentAcknowledged,
      createdAt: anonymousUsers.createdAt,
    });
  return { user: inserted[0], rawToken };
}

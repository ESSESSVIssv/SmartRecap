import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  actionItems,
  anonymousUsers,
  localAccounts,
  meetings,
  type StoredDecision,
} from './schema.ts';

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

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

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

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateSafeRecordId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`.slice(0, MAX_STR.id);
}

export async function findSessionUserByToken(rawToken: string): Promise<SessionUser | null> {
  if (!rawToken || rawToken.length < 20 || rawToken.length > 256) return null;
  const tokenHash = hashSessionToken(rawToken);
  try {
    const userRows = await db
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

    const user = userRows[0];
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

export async function createAnonymousSession(): Promise<{ user: SessionUser; rawToken: string }> {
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

    return { user: inserted[0], rawToken };
  } catch (error) {
    console.error('Database anonymous session creation failed:', error);
    throw new Error('Unable to initialize workspace session. Please try again later.', {
      cause: error,
    });
  }
}

export async function updateSessionProfile(
  userId: string,
  updates: {
    displayName?: unknown;
    roleTitle?: unknown;
    organization?: unknown;
    aiConsentAcknowledged?: unknown;
  }
): Promise<SessionUser> {
  try {
    const patch: Partial<typeof anonymousUsers.$inferInsert> = {
      lastSeenAt: new Date(),
    };
    if (updates.displayName !== undefined) {
      patch.displayName = clamp(updates.displayName, MAX_STR.displayName) || 'Personal Workspace';
    }
    if (updates.roleTitle !== undefined) {
      patch.roleTitle = clamp(updates.roleTitle, MAX_STR.roleTitle);
    }
    if (updates.organization !== undefined) {
      patch.organization = clamp(updates.organization, MAX_STR.organization);
    }
    if (updates.aiConsentAcknowledged !== undefined) {
      patch.aiConsentAcknowledged = Boolean(updates.aiConsentAcknowledged);
    }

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

    if (!updated[0]) {
      throw new Error('Session user not found.');
    }
    return updated[0];
  } catch (error) {
    console.error('Database profile update failed:', error);
    throw new Error('Unable to update workspace profile. Please try again later.', { cause: error });
  }
}

export async function listWorkspaceMeetings(userId: string) {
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
  const rawId = clamp(meetingInput.id, MAX_STR.id);
  const meetingId = rawId && ID_PATTERN.test(rawId) ? rawId : generateSafeRecordId('mtg');
  const title = clamp(meetingInput.title, MAX_STR.title) || 'Untitled Meeting';
  const dateTime = clamp(meetingInput.dateTime, MAX_STR.dateTime) || new Date().toISOString().slice(0, 16);
  const now = new Date();

  const validStatuses = new Set(['Draft', 'Processing', 'Failed', 'Saved']);
  const rawStatus = typeof meetingInput.status === 'string' ? meetingInput.status : 'Draft';
  const status = validStatuses.has(rawStatus) ? rawStatus : 'Draft';

  const validSources = new Set(['paste', 'manual', 'recording', 'upload']);
  const rawSource = typeof meetingInput.sourceType === 'string' ? meetingInput.sourceType : 'paste';
  const sourceType = validSources.has(rawSource) ? rawSource : 'paste';

  const validCategories = new Set([
    'Team Sync',
    'Product',
    'Planning',
    'Client',
    'Research',
    'Study Group',
    '1-on-1',
    'Other',
  ]);
  const rawCategory = typeof meetingInput.category === 'string' ? meetingInput.category : 'Other';
  const category = validCategories.has(rawCategory) ? rawCategory : 'Other';

  const cleanMeetingValues = {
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
      // Ensure we never overwrite a meeting belonging to a different anonymous user!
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
          .set(cleanMeetingValues)
          .where(and(eq(meetings.id, meetingId), eq(meetings.userId, userId)));
      } else {
        await tx.insert(meetings).values({
          id: meetingId,
          userId,
          ...cleanMeetingValues,
          createdAt: now,
        });
      }

      // Sync linked action items belonging strictly to this user + meeting.
      const existingIds = Array.isArray(existingItemIdsInput)
        ? existingItemIdsInput
            .filter((v): v is string => typeof v === 'string' && ID_PATTERN.test(v))
            .slice(0, 200)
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

        if (taskExisting[0] && taskExisting[0].userId !== userId) {
          continue; // Never touch another user's task row
        }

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
          .where(
            and(
              eq(actionItems.userId, userId),
              eq(actionItems.meetingId, meetingId),
              inArray(actionItems.id, toDelete)
            )
          );
      }
    });

    return { meetingId };
  } catch (error) {
    if (error instanceof Error && error.message.includes('access denied')) {
      throw error;
    }
    console.error('Database save meeting failed:', error);
    throw new Error('Unable to save meeting. Please try again later.', { cause: error });
  }
}

export async function deleteWorkspaceMeeting(userId: string, meetingId: string): Promise<boolean> {
  if (!ID_PATTERN.test(meetingId)) return false;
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
  if (!meetingId || !ID_PATTERN.test(meetingId)) {
    throw new Error('Valid related meeting is required.');
  }
  if (!description) {
    throw new Error('Task description is required.');
  }

  const validPriorities = new Set(['Not specified', 'Low', 'Medium', 'High']);
  const validStatuses = new Set(['Pending', 'In Progress', 'Completed']);
  const priority = validPriorities.has(String(input.priority)) ? String(input.priority) : 'Not specified';
  const status = validStatuses.has(String(input.status)) ? String(input.status) : 'Pending';

  try {
    // Verify the referenced meeting belongs to this exact anonymous user!
    const parent = await db
      .select({ id: meetings.id, title: meetings.title, dateTime: meetings.dateTime })
      .from(meetings)
      .where(and(eq(meetings.id, meetingId), eq(meetings.userId, userId)))
      .limit(1);

    if (!parent[0]) {
      throw new Error('Related meeting not found in your workspace.');
    }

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
    if (error instanceof Error && error.message.includes('not found in your workspace')) {
      throw error;
    }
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

  const patch: Partial<typeof actionItems.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (updates.description !== undefined) {
    const descVal = clamp(updates.description, MAX_STR.taskDescription);
    if (!descVal) throw new Error('Task description cannot be empty.');
    patch.description = descVal;
  }
  if (updates.assignee !== undefined) {
    patch.assignee = clamp(updates.assignee, MAX_STR.assignee) || 'Not specified';
  }
  if (updates.deadline !== undefined) {
    patch.deadline = clamp(updates.deadline, MAX_STR.deadline) || 'Not specified';
  }
  if (updates.priority !== undefined) {
    const p = String(updates.priority);
    if (['Not specified', 'Low', 'Medium', 'High'].includes(p)) patch.priority = p;
  }
  if (updates.status !== undefined) {
    const s = String(updates.status);
    if (['Pending', 'In Progress', 'Completed'].includes(s)) patch.status = s;
  }
  if (updates.evidenceQuote !== undefined) {
    patch.evidenceQuote = clamp(updates.evidenceQuote, MAX_STR.evidenceQuote);
  }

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
  const safeMeetings = backupMeetings.slice(0, 200);
  const safeTasks = backupTasks.slice(0, 500);
  const tasksByMeeting = new Map<string, Array<Record<string, unknown>>>();

  // Group tasks per original meeting ID.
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

    // Remap meeting ID if another user already owns that exact ID.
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
  try {
    // ON DELETE CASCADE on anonymous_users deletes local_accounts, meetings & action items automatically.
    await db.delete(anonymousUsers).where(eq(anonymousUsers.id, userId));
  } catch (error) {
    console.error('Database account deletion failed:', error);
    throw new Error('Unable to permanently delete workspace data. Please try again later.', {
      cause: error,
    });
  }
}

const ACCOUNT_ID_PATTERN = /^[a-z0-9._@+-]{3,120}$/;

function normalizeAccountIdentifier(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 120);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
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

    // Upgrade the current anonymous session in-place so existing meetings/tasks stay intact!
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
        if (ownsRow[0]) {
          targetUserId = ownsRow[0].id;
        }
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
          .set({
            tokenHash: newTokenHash,
            lastSeenAt: new Date(),
            ...(displayName ? { displayName } : {}),
          })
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

      await tx.insert(localAccounts).values({
        email,
        userId: row.id,
        passwordHash,
      });

      return row;
    });

    return {
      user: { ...user, accountEmail: email, isRegistered: true },
      rawToken: newRawToken,
    };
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

  try {
    const accountRows = await db
      .select({
        email: localAccounts.email,
        userId: localAccounts.userId,
        passwordHash: localAccounts.passwordHash,
      })
      .from(localAccounts)
      .where(eq(localAccounts.email, email))
      .limit(1);

    const account = accountRows[0];
    if (!account || !verifyPassword(password, account.passwordHash)) {
      throw new Error('AUTH:Invalid email/username or password.');
    }

    // Rotate session token on every sign-in to prevent session fixation.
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

    if (!updated[0]) {
      throw new Error('AUTH:Invalid email/username or password.');
    }

    return {
      user: { ...updated[0], accountEmail: account.email, isRegistered: true },
      rawToken: newRawToken,
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('AUTH:')) {
      throw error;
    }
    console.error('Local account sign-in failed:', error);
    throw new Error('Unable to sign in right now. Please try again later.', { cause: error });
  }
}

export async function logoutLocalAccount(currentUserId: string): Promise<void> {
  try {
    // Rotate server token hash to an unissued random hash so the old cookie is permanently revoked.
    const revokedHash = hashSessionToken(`revoked_${crypto.randomBytes(32).toString('hex')}`);
    await db
      .update(anonymousUsers)
      .set({ tokenHash: revokedHash })
      .where(eq(anonymousUsers.id, currentUserId));
  } catch (error) {
    console.error('Local account logout failed:', error);
    throw new Error('Unable to log out right now. Please try again later.', { cause: error });
  }
}

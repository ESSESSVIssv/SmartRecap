import type {
  ActionItemDraft,
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  MeetingRecord,
  SmartRecapBackup,
  UserProfile,
} from '../types';
import {
  clampStr,
  generateSafeId,
  LIMITS,
  sanitizeStringList,
} from './validation';

const LOCAL_PROFILE_KEY = 'smartrecap_local_v1_profile';
const LOCAL_MEETINGS_KEY = 'smartrecap_local_v1_meetings';
const LOCAL_TASKS_KEY = 'smartrecap_local_v1_tasks';
const LOCAL_ACCOUNTS_KEY = 'smartrecap_local_accounts_v1';
const LOCAL_ACTIVE_ACCOUNT_KEY = 'smartrecap_local_active_account_v1';
export const LOCAL_UID = 'local_workspace';

interface LocalAccountRecord {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string; // pbkdf2$<saltHex>$<hashHex>
  createdAtMs: number;
}

const ACCOUNT_ID_PATTERN = /^[a-z0-9._@+-]{3,120}$/;

function createLocalAnonymousId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `anon_local_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `anon_local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
}

function getActiveAccountId(): string | null {
  try {
    const id = localStorage.getItem(LOCAL_ACTIVE_ACCOUNT_KEY);
    return id && id.length > 0 ? id : null;
  } catch {
    return null;
  }
}

function getStorageKeys(accountId?: string | null) {
  const active = accountId !== undefined ? accountId : getActiveAccountId();
  if (active) {
    return {
      profileKey: `smartrecap_acct_${active}_profile`,
      meetingsKey: `smartrecap_acct_${active}_meetings`,
      tasksKey: `smartrecap_acct_${active}_tasks`,
      accountId: active,
    };
  }
  return {
    profileKey: LOCAL_PROFILE_KEY,
    meetingsKey: LOCAL_MEETINGS_KEY,
    tasksKey: LOCAL_TASKS_KEY,
    accountId: null,
  };
}

function readLocalAccounts(): LocalAccountRecord[] {
  const list = readJson<LocalAccountRecord[]>(LOCAL_ACCOUNTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function hashLocalPassword(password: string): Promise<string> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const derivedBits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    256
  );
  return `pbkdf2$${toHex(saltBytes)}$${toHex(new Uint8Array(derivedBits))}`;
}

async function verifyLocalPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex) return false;
  try {
    const saltBytes = fromHex(saltHex);
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]);
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes as BufferSource,
        iterations: 100000,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    const derivedHex = toHex(new Uint8Array(derivedBits));
    if (derivedHex.length !== expectedHex.length) return false;
    let diff = 0;
    for (let i = 0; i < derivedHex.length; i += 1) {
      diff |= derivedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function getLocalProfile(): UserProfile {
  const { profileKey, accountId } = getStorageKeys();
  const existing = readJson<UserProfile | null>(profileKey, null);
  if (existing && typeof existing.uid === 'string' && existing.uid.length > 0) {
    if (accountId) {
      return { ...existing, isRegistered: true };
    }
    const uid = existing.uid === LOCAL_UID ? createLocalAnonymousId() : existing.uid;
    if (uid !== existing.uid) {
      const upgraded: UserProfile = {
        ...existing,
        uid,
        email: 'Private browser workspace',
        accountEmail: '',
        isRegistered: false,
      };
      writeJson(profileKey, upgraded);
      return upgraded;
    }
    return { ...existing, isRegistered: false, accountEmail: '' };
  }
  const fresh: UserProfile = {
    uid: accountId || createLocalAnonymousId(),
    displayName: 'Personal Workspace',
    email: 'Private browser workspace',
    accountEmail: '',
    isRegistered: Boolean(accountId),
    roleTitle: '',
    organization: '',
    aiConsentAcknowledged: false,
  };
  writeJson(profileKey, fresh);
  return fresh;
}

export function updateLocalProfile(
  updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
): UserProfile {
  const { profileKey } = getStorageKeys();
  const current = getLocalProfile();
  const next: UserProfile = {
    ...current,
    displayName:
      updates.displayName !== undefined
        ? clampStr(updates.displayName, LIMITS.displayName) || 'Personal Workspace'
        : current.displayName,
    roleTitle: updates.roleTitle !== undefined ? clampStr(updates.roleTitle, LIMITS.roleTitle) : current.roleTitle,
    organization:
      updates.organization !== undefined ? clampStr(updates.organization, LIMITS.organization) : current.organization,
    aiConsentAcknowledged:
      updates.aiConsentAcknowledged !== undefined
        ? Boolean(updates.aiConsentAcknowledged)
        : current.aiConsentAcknowledged,
  };
  writeJson(profileKey, next);
  return next;
}

export function listLocalMeetings(): MeetingRecord[] {
  const { meetingsKey } = getStorageKeys();
  const list = readJson<MeetingRecord[]>(meetingsKey, []);
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => (new Date(b.dateTime).getTime() || 0) - (new Date(a.dateTime).getTime() || 0));
}

export function listLocalActionItems(): ActionItemRecord[] {
  const { tasksKey } = getStorageKeys();
  const list = readJson<ActionItemRecord[]>(tasksKey, []);
  return Array.isArray(list) ? list : [];
}

export function listLegacyGuestMeetings(): MeetingRecord[] {
  const list = readJson<MeetingRecord[]>(LOCAL_MEETINGS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function listLegacyGuestActionItems(): ActionItemRecord[] {
  const list = readJson<ActionItemRecord[]>(LOCAL_TASKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export async function registerLocalBrowserAccount(input: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<UserProfile> {
  const email = input.email.trim().toLowerCase().slice(0, 120);
  const password = input.password;
  const displayName = clampStr(input.displayName || '', LIMITS.displayName);

  if (!email || !ACCOUNT_ID_PATTERN.test(email)) {
    throw new Error('Enter a valid email address or username (3–120 characters, letters, numbers, . _ @ + -).');
  }
  if (password.length < 8 || password.length > 128) {
    throw new Error('Password must be between 8 and 128 characters.');
  }

  const accounts = readLocalAccounts();
  if (accounts.some((a) => a.email === email)) {
    throw new Error('An account with that email or username already exists.');
  }

  const activeId = getActiveAccountId();
  const guestMeetings = !activeId ? readJson<MeetingRecord[]>(LOCAL_MEETINGS_KEY, []) : [];
  const guestTasks = !activeId ? readJson<ActionItemRecord[]>(LOCAL_TASKS_KEY, []) : [];
  const guestProfile = !activeId ? readJson<UserProfile | null>(LOCAL_PROFILE_KEY, null) : null;

  const accountId = createLocalAnonymousId();
  const passwordHash = await hashLocalPassword(password);
  const finalName = displayName || guestProfile?.displayName || email.split('@')[0] || 'Personal Workspace';

  const newAccount: LocalAccountRecord = {
    id: accountId,
    email,
    displayName: finalName,
    passwordHash,
    createdAtMs: Date.now(),
  };

  writeJson(LOCAL_ACCOUNTS_KEY, [...accounts, newAccount]);
  const targetKeys = getStorageKeys(accountId);
  const newProfile: UserProfile = {
    uid: accountId,
    displayName: finalName,
    email,
    accountEmail: email,
    isRegistered: true,
    roleTitle: guestProfile?.roleTitle || '',
    organization: guestProfile?.organization || '',
    aiConsentAcknowledged: Boolean(guestProfile?.aiConsentAcknowledged),
  };

  writeJson(targetKeys.profileKey, newProfile);
  // Move current guest meetings & tasks cleanly into the newly created account (nothing lost!)
  writeJson(
    targetKeys.meetingsKey,
    Array.isArray(guestMeetings) ? guestMeetings.map((m) => ({ ...m, ownerId: accountId })) : []
  );
  writeJson(
    targetKeys.tasksKey,
    Array.isArray(guestTasks) ? guestTasks.map((t) => ({ ...t, ownerId: accountId })) : []
  );
  if (!activeId) {
    localStorage.removeItem(LOCAL_MEETINGS_KEY);
    localStorage.removeItem(LOCAL_TASKS_KEY);
    localStorage.removeItem(LOCAL_PROFILE_KEY);
  }
  localStorage.setItem(LOCAL_ACTIVE_ACCOUNT_KEY, accountId);
  return newProfile;
}

export async function loginLocalBrowserAccount(input: {
  email: string;
  password: string;
}): Promise<UserProfile> {
  const email = input.email.trim().toLowerCase().slice(0, 120);
  const password = input.password;
  if (!email || !password) {
    throw new Error('Invalid email/username or password.');
  }

  const accounts = readLocalAccounts();
  const matched = accounts.find((a) => a.email === email);
  if (!matched || !(await verifyLocalPassword(password, matched.passwordHash))) {
    throw new Error('Invalid email/username or password.');
  }

  localStorage.setItem(LOCAL_ACTIVE_ACCOUNT_KEY, matched.id);
  const profile = getLocalProfile();
  return {
    ...profile,
    uid: matched.id,
    displayName: profile.displayName || matched.displayName,
    email: matched.email,
    accountEmail: matched.email,
    isRegistered: true,
  };
}

export function logoutLocalBrowserAccount(): UserProfile {
  localStorage.removeItem(LOCAL_ACTIVE_ACCOUNT_KEY);
  return getLocalProfile();
}

export function saveLocalMeetingWithItems(
  meeting: MeetingRecord,
  draftItems: ActionItemDraft[],
  existingItemIdsForMeeting: string[] = []
): void {
  const { meetingsKey, tasksKey, accountId } = getStorageKeys();
  const ownerId = accountId || getLocalProfile().uid;
  const meetings = listLocalMeetings();
  const tasks = listLocalActionItems();
  const nowMs = Date.now();
  const meetingId = meeting.id || generateSafeId('mtg');

  const cleanMeeting: MeetingRecord = {
    ...meeting,
    id: meetingId,
    ownerId,
    title: clampStr(meeting.title, LIMITS.title) || 'Untitled Meeting',
    dateTime: clampStr(meeting.dateTime, LIMITS.dateTime) || new Date().toISOString().slice(0, 16),
    participants: sanitizeStringList(meeting.participants, LIMITS.participants, 120),
    description: clampStr(meeting.description, LIMITS.description),
    transcript: clampStr(meeting.transcript, LIMITS.transcript),
    executiveSummary: clampStr(meeting.executiveSummary, LIMITS.executiveSummary),
    detailedSummary: clampStr(meeting.detailedSummary, LIMITS.detailedSummary),
    keyDiscussionPoints: sanitizeStringList(meeting.keyDiscussionPoints),
    unresolvedQuestions: sanitizeStringList(meeting.unresolvedQuestions),
    risksAndBlockers: sanitizeStringList(meeting.risksAndBlockers),
    importantFollowUps: sanitizeStringList(meeting.importantFollowUps),
    updatedAtMs: nowMs,
    createdAtMs: meeting.createdAtMs || nowMs,
  };

  const existingIdx = meetings.findIndex((m) => m.id === meetingId);
  if (existingIdx >= 0) {
    meetings[existingIdx] = cleanMeeting;
  } else {
    meetings.unshift(cleanMeeting);
  }

  const removedIds = new Set(existingItemIdsForMeeting);
  const keptTasks = tasks.filter((t) => {
    if (t.meetingId !== meetingId) return true;
    return !removedIds.has(t.id);
  });

  const updatedTasks: ActionItemRecord[] = draftItems.map((draft) => {
    const id = draft.id && draft.id.length <= LIMITS.id ? draft.id : generateSafeId('tsk');
    const prior = tasks.find((t) => t.id === id);
    return {
      id,
      ownerId,
      meetingId,
      meetingTitle: cleanMeeting.title,
      meetingDate: cleanMeeting.dateTime,
      description: clampStr(draft.description, LIMITS.taskDescription) || 'Follow up',
      assignee: clampStr(draft.assignee, LIMITS.assignee) || 'Not specified',
      deadline: clampStr(draft.deadline, LIMITS.deadline) || 'Not specified',
      priority: draft.priority,
      status: draft.status,
      evidenceQuote: clampStr(draft.evidenceQuote, LIMITS.evidenceQuote),
      createdAtMs: prior?.createdAtMs || nowMs,
      updatedAtMs: nowMs,
    };
  });

  writeJson(meetingsKey, meetings);
  writeJson(tasksKey, [...updatedTasks, ...keptTasks]);
}

export function createLocalActionItem(item: {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  description: string;
  assignee: string;
  deadline: string;
  priority: ActionPriority;
  status: ActionStatus;
  evidenceQuote?: string;
}): ActionItemRecord {
  const { tasksKey, accountId } = getStorageKeys();
  const ownerId = accountId || getLocalProfile().uid;
  const tasks = listLocalActionItems();
  const nowMs = Date.now();
  const created: ActionItemRecord = {
    id: generateSafeId('tsk'),
    ownerId,
    meetingId: item.meetingId,
    meetingTitle: item.meetingTitle,
    meetingDate: item.meetingDate,
    description: clampStr(item.description, LIMITS.taskDescription) || 'Follow up',
    assignee: clampStr(item.assignee, LIMITS.assignee) || 'Not specified',
    deadline: clampStr(item.deadline, LIMITS.deadline) || 'Not specified',
    priority: item.priority,
    status: item.status,
    evidenceQuote: clampStr(item.evidenceQuote || '', LIMITS.evidenceQuote),
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
  writeJson(tasksKey, [created, ...tasks]);
  return created;
}

export function updateLocalActionItem(
  itemId: string,
  updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
): void {
  const { tasksKey } = getStorageKeys();
  const tasks = listLocalActionItems();
  const next = tasks.map((t) => {
    if (t.id !== itemId) return t;
    return {
      ...t,
      description:
        updates.description !== undefined ? clampStr(updates.description, LIMITS.taskDescription) || t.description : t.description,
      assignee: updates.assignee !== undefined ? clampStr(updates.assignee, LIMITS.assignee) || 'Not specified' : t.assignee,
      deadline: updates.deadline !== undefined ? clampStr(updates.deadline, LIMITS.deadline) || 'Not specified' : t.deadline,
      priority: updates.priority ?? t.priority,
      status: updates.status ?? t.status,
      evidenceQuote: updates.evidenceQuote !== undefined ? clampStr(updates.evidenceQuote, LIMITS.evidenceQuote) : t.evidenceQuote,
      updatedAtMs: Date.now(),
    };
  });
  writeJson(tasksKey, next);
}

export function deleteLocalActionItem(itemId: string): void {
  const { tasksKey } = getStorageKeys();
  const tasks = listLocalActionItems().filter((t) => t.id !== itemId);
  writeJson(tasksKey, tasks);
}

export function deleteLocalMeetingAndItems(meetingId: string, linkedItemIds: string[]): void {
  const { meetingsKey, tasksKey } = getStorageKeys();
  const meetings = listLocalMeetings().filter((m) => m.id !== meetingId);
  const removed = new Set(linkedItemIds);
  const tasks = listLocalActionItems().filter((t) => t.meetingId !== meetingId && !removed.has(t.id));
  writeJson(meetingsKey, meetings);
  writeJson(tasksKey, tasks);
}

export function importLocalBackup(backup: SmartRecapBackup): { importedMeetings: number; importedTasks: number } {
  const { meetingsKey, tasksKey, accountId } = getStorageKeys();
  const ownerId = accountId || getLocalProfile().uid;
  const meetingMap = new Map<string, MeetingRecord>();
  for (const m of listLocalMeetings()) meetingMap.set(m.id, m);
  for (const m of backup.meetings) {
    meetingMap.set(m.id, { ...m, ownerId, updatedAtMs: Date.now() });
  }

  const taskMap = new Map<string, ActionItemRecord>();
  for (const t of listLocalActionItems()) taskMap.set(t.id, t);
  for (const t of backup.actionItems) {
    taskMap.set(t.id, { ...t, ownerId, updatedAtMs: Date.now() });
  }

  writeJson(meetingsKey, Array.from(meetingMap.values()));
  writeJson(tasksKey, Array.from(taskMap.values()));
  return {
    importedMeetings: backup.meetings.length,
    importedTasks: backup.actionItems.length,
  };
}

export function clearAllLocalData(): void {
  const { profileKey, meetingsKey, tasksKey, accountId } = getStorageKeys();
  localStorage.removeItem(profileKey);
  localStorage.removeItem(meetingsKey);
  localStorage.removeItem(tasksKey);
  if (accountId) {
    const remaining = readLocalAccounts().filter((a) => a.id !== accountId);
    writeJson(LOCAL_ACCOUNTS_KEY, remaining);
    localStorage.removeItem(LOCAL_ACTIVE_ACCOUNT_KEY);
    localStorage.removeItem(`smartrecap_draft_${accountId}`);
  }
  localStorage.removeItem(`smartrecap_draft_${LOCAL_UID}`);
}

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
export const LOCAL_UID = 'local_workspace';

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

export function getLocalProfile(): UserProfile {
  const existing = readJson<UserProfile | null>(LOCAL_PROFILE_KEY, null);
  if (existing && typeof existing.uid === 'string' && existing.uid.length > 0) {
    const uid = existing.uid === LOCAL_UID ? createLocalAnonymousId() : existing.uid;
    if (uid !== existing.uid) {
      const upgraded: UserProfile = {
        ...existing,
        uid,
        email: 'Private browser workspace',
      };
      writeJson(LOCAL_PROFILE_KEY, upgraded);
      return upgraded;
    }
    return existing;
  }
  const fresh: UserProfile = {
    uid: createLocalAnonymousId(),
    displayName: 'Personal Workspace',
    email: 'Private browser workspace',
    roleTitle: '',
    organization: '',
    aiConsentAcknowledged: false,
  };
  writeJson(LOCAL_PROFILE_KEY, fresh);
  return fresh;
}

export function updateLocalProfile(
  updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
): UserProfile {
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
  writeJson(LOCAL_PROFILE_KEY, next);
  return next;
}

export function listLocalMeetings(): MeetingRecord[] {
  const list = readJson<MeetingRecord[]>(LOCAL_MEETINGS_KEY, []);
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => (new Date(b.dateTime).getTime() || 0) - (new Date(a.dateTime).getTime() || 0));
}

export function listLocalActionItems(): ActionItemRecord[] {
  const list = readJson<ActionItemRecord[]>(LOCAL_TASKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveLocalMeetingWithItems(
  meeting: MeetingRecord,
  draftItems: ActionItemDraft[],
  existingItemIdsForMeeting: string[] = []
): void {
  const meetings = listLocalMeetings();
  const tasks = listLocalActionItems();
  const nowMs = Date.now();
  const meetingId = meeting.id || generateSafeId('mtg');

  const cleanMeeting: MeetingRecord = {
    ...meeting,
    id: meetingId,
    ownerId: LOCAL_UID,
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
      ownerId: LOCAL_UID,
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

  writeJson(LOCAL_MEETINGS_KEY, meetings);
  writeJson(LOCAL_TASKS_KEY, [...updatedTasks, ...keptTasks]);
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
  const tasks = listLocalActionItems();
  const nowMs = Date.now();
  const created: ActionItemRecord = {
    id: generateSafeId('tsk'),
    ownerId: LOCAL_UID,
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
  writeJson(LOCAL_TASKS_KEY, [created, ...tasks]);
  return created;
}

export function updateLocalActionItem(
  itemId: string,
  updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
): void {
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
  writeJson(LOCAL_TASKS_KEY, next);
}

export function deleteLocalActionItem(itemId: string): void {
  const tasks = listLocalActionItems().filter((t) => t.id !== itemId);
  writeJson(LOCAL_TASKS_KEY, tasks);
}

export function deleteLocalMeetingAndItems(meetingId: string, linkedItemIds: string[]): void {
  const meetings = listLocalMeetings().filter((m) => m.id !== meetingId);
  const removed = new Set(linkedItemIds);
  const tasks = listLocalActionItems().filter((t) => t.meetingId !== meetingId && !removed.has(t.id));
  writeJson(LOCAL_MEETINGS_KEY, meetings);
  writeJson(LOCAL_TASKS_KEY, tasks);
}

export function importLocalBackup(backup: SmartRecapBackup): { importedMeetings: number; importedTasks: number } {
  const meetingMap = new Map<string, MeetingRecord>();
  for (const m of listLocalMeetings()) meetingMap.set(m.id, m);
  for (const m of backup.meetings) {
    meetingMap.set(m.id, { ...m, ownerId: LOCAL_UID, updatedAtMs: Date.now() });
  }

  const taskMap = new Map<string, ActionItemRecord>();
  for (const t of listLocalActionItems()) taskMap.set(t.id, t);
  for (const t of backup.actionItems) {
    taskMap.set(t.id, { ...t, ownerId: LOCAL_UID, updatedAtMs: Date.now() });
  }

  writeJson(LOCAL_MEETINGS_KEY, Array.from(meetingMap.values()));
  writeJson(LOCAL_TASKS_KEY, Array.from(taskMap.values()));
  return {
    importedMeetings: backup.meetings.length,
    importedTasks: backup.actionItems.length,
  };
}

export function clearAllLocalData(): void {
  localStorage.removeItem(LOCAL_PROFILE_KEY);
  localStorage.removeItem(LOCAL_MEETINGS_KEY);
  localStorage.removeItem(LOCAL_TASKS_KEY);
  localStorage.removeItem(`smartrecap_draft_${LOCAL_UID}`);
}

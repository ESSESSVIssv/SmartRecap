import type {
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  DecisionStatus,
  MeetingCategory,
  MeetingRecord,
  MeetingSourceType,
  MeetingStatus,
  SmartRecapBackup,
} from '../types';

export const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const MEETING_CATEGORIES: MeetingCategory[] = [
  'Team Sync',
  'Product',
  'Planning',
  'Client',
  'Research',
  'Study Group',
  '1-on-1',
  'Other',
];

export const MEETING_SOURCES: MeetingSourceType[] = ['recording', 'paste', 'upload', 'manual'];
export const MEETING_STATUSES: MeetingStatus[] = ['Draft', 'Processing', 'Failed', 'Saved'];
export const DECISION_STATUSES: DecisionStatus[] = ['Confirmed', 'Proposed', 'Needs Confirmation'];
export const ACTION_PRIORITIES: ActionPriority[] = ['Low', 'Medium', 'High'];
export const ACTION_STATUSES: ActionStatus[] = ['Pending', 'In Progress', 'Completed'];

export const LIMITS = {
  id: 128,
  displayName: 120,
  email: 254,
  roleTitle: 120,
  organization: 120,
  title: 200,
  dateTime: 64,
  description: 2000,
  transcript: 120000,
  participants: 50,
  aiError: 1000,
  executiveSummary: 5000,
  detailedSummary: 15000,
  listItems: 100,
  taskDescription: 1000,
  assignee: 150,
  deadline: 64,
  evidenceQuote: 500,
} as const;

export function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.slice(0, LIMITS.id);
}

export function clampStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function sanitizeStringList(val: unknown, maxItems: number = LIMITS.listItems, maxItemLen: number = 1000): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === 'string' ? item.trim().slice(0, maxItemLen) : ''))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export function isOverdue(deadline: string, status: ActionStatus): boolean {
  if (status === 'Completed') return false;
  const trimmed = (deadline || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'not specified') return false;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!isoMatch) return false;
  const due = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 23, 59, 59);
  return due.getTime() < Date.now();
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return 'Not specified';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(dateStr: string): string {
  if (!dateStr) return 'Not specified';
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function toLocalDateTimeInput(date = new Date()): string {
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

export function validateBackupJson(raw: unknown): {
  valid: boolean;
  error?: string;
  backup?: SmartRecapBackup;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.app !== 'SmartRecap' || obj.version !== 1) {
    return { valid: false, error: 'File is not a recognized SmartRecap v1 JSON backup.' };
  }
  if (!Array.isArray(obj.meetings) || !Array.isArray(obj.actionItems)) {
    return { valid: false, error: 'Backup must include both "meetings" and "actionItems" arrays.' };
  }
  if (obj.meetings.length > 200 || obj.actionItems.length > 500) {
    return { valid: false, error: 'Backup exceeds safe import size limits (200 meetings / 500 action items).' };
  }

  const meetingIds = new Set<string>();
  const meetings: MeetingRecord[] = [];
  for (let i = 0; i < obj.meetings.length; i++) {
    const m = obj.meetings[i] as Record<string, unknown>;
    if (!m || typeof m !== 'object') {
      return { valid: false, error: `Meeting at index ${i} is invalid.` };
    }
    const id = clampStr(m.id, LIMITS.id);
    const title = clampStr(m.title, LIMITS.title);
    const dateTime = clampStr(m.dateTime, LIMITS.dateTime);
    if (!id || !ID_PATTERN.test(id)) {
      return { valid: false, error: `Meeting at index ${i} has an invalid ID.` };
    }
    if (!title || !dateTime) {
      return { valid: false, error: `Meeting "${id}" is missing a required title or dateTime.` };
    }
    const category = MEETING_CATEGORIES.includes(m.category as MeetingCategory)
      ? (m.category as MeetingCategory)
      : 'Other';
    const sourceType = MEETING_SOURCES.includes(m.sourceType as MeetingSourceType)
      ? (m.sourceType as MeetingSourceType)
      : 'paste';
    const status = MEETING_STATUSES.includes(m.status as MeetingStatus)
      ? (m.status as MeetingStatus)
      : 'Draft';

    const decisions = Array.isArray(m.decisions)
      ? m.decisions
          .slice(0, LIMITS.listItems)
          .map((d) => {
            const dr = (d || {}) as Record<string, unknown>;
            return {
              id: ID_PATTERN.test(String(dr.id || '')) ? String(dr.id) : generateSafeId('dec'),
              text: clampStr(dr.text, 1000),
              status: DECISION_STATUSES.includes(dr.status as DecisionStatus)
                ? (dr.status as DecisionStatus)
                : 'Needs Confirmation',
              rationale: clampStr(dr.rationale, 1000) || 'Not specified',
            };
          })
          .filter((d) => d.text.length > 0)
      : [];

    meetingIds.add(id);
    meetings.push({
      id,
      ownerId: '',
      title,
      dateTime,
      participants: sanitizeStringList(m.participants, LIMITS.participants, 120),
      category,
      description: clampStr(m.description, LIMITS.description),
      transcript: clampStr(m.transcript, LIMITS.transcript),
      sourceType,
      recordingDurationSec:
        typeof m.recordingDurationSec === 'number' && Number.isFinite(m.recordingDurationSec)
          ? Math.max(0, Math.min(36000, Math.round(m.recordingDurationSec)))
          : 0,
      status,
      aiConsentGranted: Boolean(m.aiConsentGranted),
      aiConsentAt: clampStr(m.aiConsentAt, 64),
      aiError: clampStr(m.aiError, LIMITS.aiError),
      executiveSummary: clampStr(m.executiveSummary, LIMITS.executiveSummary),
      detailedSummary: clampStr(m.detailedSummary, LIMITS.detailedSummary),
      keyDiscussionPoints: sanitizeStringList(m.keyDiscussionPoints),
      decisions,
      unresolvedQuestions: sanitizeStringList(m.unresolvedQuestions),
      risksAndBlockers: sanitizeStringList(m.risksAndBlockers),
      importantFollowUps: sanitizeStringList(m.importantFollowUps),
      approvedAt: clampStr(m.approvedAt, 64),
    });
  }

  const actionItems: ActionItemRecord[] = [];
  for (let i = 0; i < obj.actionItems.length; i++) {
    const t = obj.actionItems[i] as Record<string, unknown>;
    if (!t || typeof t !== 'object') {
      return { valid: false, error: `Action item at index ${i} is invalid.` };
    }
    const id = clampStr(t.id, LIMITS.id);
    const meetingId = clampStr(t.meetingId, LIMITS.id);
    const description = clampStr(t.description, LIMITS.taskDescription);
    if (!id || !ID_PATTERN.test(id)) {
      return { valid: false, error: `Action item at index ${i} has an invalid ID.` };
    }
    if (!meetingId || !meetingIds.has(meetingId)) {
      return {
        valid: false,
        error: `Action item "${id}" references a meeting (${meetingId}) not included in this backup.`,
      };
    }
    if (!description) {
      return { valid: false, error: `Action item "${id}" is missing a description.` };
    }
    const priority = ACTION_PRIORITIES.includes(t.priority as ActionPriority)
      ? (t.priority as ActionPriority)
      : 'Medium';
    const status = ACTION_STATUSES.includes(t.status as ActionStatus)
      ? (t.status as ActionStatus)
      : 'Pending';

    actionItems.push({
      id,
      ownerId: '',
      meetingId,
      meetingTitle: clampStr(t.meetingTitle, LIMITS.title) || 'Imported Meeting',
      meetingDate: clampStr(t.meetingDate, LIMITS.dateTime) || 'Not specified',
      description,
      assignee: clampStr(t.assignee, LIMITS.assignee) || 'Not specified',
      deadline: clampStr(t.deadline, LIMITS.deadline) || 'Not specified',
      priority,
      status,
      evidenceQuote: clampStr(t.evidenceQuote, LIMITS.evidenceQuote),
    });
  }

  return {
    valid: true,
    backup: {
      app: 'SmartRecap',
      version: 1,
      exportedAt: clampStr(obj.exportedAt, 64) || new Date().toISOString(),
      meetings,
      actionItems,
    },
  };
}

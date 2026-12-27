import type {
  ActionItemDraft,
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  MeetingRecord,
  SmartRecapBackup,
  UserProfile,
} from '../types';

const MUTATION_HEADERS = {
  'Content-Type': 'application/json',
  'X-Requested-With': 'SmartRecap',
};

async function readErrorMessage(resp: Response, fallback: string): Promise<string> {
  const data = (await resp.json().catch(() => ({}))) as { error?: string };
  return data.error || `${fallback} (HTTP ${resp.status}).`;
}

export type SessionPayload =
  | {
      mode: 'cloud';
      userId: string;
      profile: UserProfile;
      isNew: boolean;
    }
  | {
      mode: 'local';
    };

export interface WorkspacePayload {
  profile: UserProfile;
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
}

export async function initAnonymousSession(): Promise<SessionPayload> {
  const resp = await fetch('/api/session', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (resp.status === 404 || resp.status === 503) {
    return { mode: 'local' };
  }
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to initialize private workspace session'));
  }
  const data = (await resp.json().catch(() => ({}))) as {
    mode?: string;
    userId?: string;
    profile?: UserProfile;
    isNew?: boolean;
  };
  if (data.mode === 'local' || !data.userId || !data.profile) {
    return { mode: 'local' };
  }
  return {
    mode: 'cloud',
    userId: data.userId,
    profile: data.profile,
    isNew: Boolean(data.isNew),
  };
}

export async function fetchWorkspaceData(): Promise<WorkspacePayload> {
  const resp = await fetch('/api/workspace', {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to load workspace records'));
  }
  return resp.json() as Promise<WorkspacePayload>;
}

export async function updateCloudProfile(
  updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
): Promise<UserProfile> {
  const resp = await fetch('/api/profile', {
    method: 'PATCH',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(updates),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to update workspace profile'));
  }
  const data = (await resp.json()) as { profile: UserProfile };
  return data.profile;
}

export async function saveCloudMeetingWithItems(
  meeting: MeetingRecord,
  draftItems: ActionItemDraft[],
  existingItemIds: string[] = []
): Promise<{ meetingId: string }> {
  const safeId = encodeURIComponent(meeting.id);
  const resp = await fetch(`/api/meetings/${safeId}`, {
    method: 'PUT',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify({
      meeting,
      draftItems,
      existingItemIds,
    }),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to save meeting to cloud workspace'));
  }
  return resp.json() as Promise<{ meetingId: string }>;
}

export async function deleteCloudMeeting(meetingId: string): Promise<void> {
  const resp = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: MUTATION_HEADERS,
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to delete meeting'));
  }
}

export async function createCloudActionItem(item: {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  description: string;
  assignee: string;
  deadline: string;
  priority: ActionPriority;
  status: ActionStatus;
  evidenceQuote?: string;
}): Promise<{ id: string }> {
  const resp = await fetch('/api/tasks', {
    method: 'POST',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(item),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to create action item'));
  }
  return resp.json() as Promise<{ id: string }>;
}

export async function updateCloudActionItem(
  itemId: string,
  updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
): Promise<void> {
  const resp = await fetch(`/api/tasks/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(updates),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to update action item'));
  }
}

export async function deleteCloudActionItem(itemId: string): Promise<void> {
  const resp = await fetch(`/api/tasks/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: MUTATION_HEADERS,
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to delete action item'));
  }
}

export async function importCloudBackup(
  backup: SmartRecapBackup
): Promise<{ importedMeetings: number; importedTasks: number }> {
  const resp = await fetch('/api/backup/import', {
    method: 'POST',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(backup),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to import backup into cloud workspace'));
  }
  return resp.json() as Promise<{ importedMeetings: number; importedTasks: number }>;
}

export async function deleteAllCloudData(): Promise<void> {
  const resp = await fetch('/api/account', {
    method: 'DELETE',
    credentials: 'include',
    headers: MUTATION_HEADERS,
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to permanently delete cloud workspace'));
  }
}

export async function registerCloudAccount(input: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ userId: string; profile: UserProfile }> {
  const resp = await fetch('/api/auth/register', {
    method: 'POST',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to create account'));
  }
  return resp.json() as Promise<{ userId: string; profile: UserProfile }>;
}

export async function loginCloudAccount(input: {
  email: string;
  password: string;
}): Promise<{ userId: string; profile: UserProfile }> {
  const resp = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'include',
    headers: MUTATION_HEADERS,
    body: JSON.stringify(input),
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to sign in'));
  }
  return resp.json() as Promise<{ userId: string; profile: UserProfile }>;
}

export async function logoutCloudAccount(): Promise<{ userId: string; profile: UserProfile }> {
  const resp = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: MUTATION_HEADERS,
  });
  if (!resp.ok) {
    throw new Error(await readErrorMessage(resp, 'Unable to log out'));
  }
  return resp.json() as Promise<{ userId: string; profile: UserProfile }>;
}

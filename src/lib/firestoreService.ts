import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  clampStr,
  DECISION_STATUSES,
  generateSafeId,
  LIMITS,
  MEETING_CATEGORIES,
  MEETING_SOURCES,
  MEETING_STATUSES,
  sanitizeStringList,
} from './validation';
import type {
  ActionItemDraft,
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  DecisionStatus,
  MeetingCategory,
  MeetingRecord,
  MeetingSourceType,
  MeetingStatus,
  SmartRecapBackup,
  UserProfile,
} from '../types';

function tsToMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const displayName =
      clampStr(user.displayName, LIMITS.displayName) ||
      clampStr(user.email?.split('@')[0], LIMITS.displayName) ||
      'SmartRecap User';
    const profilePayload = {
      uid: user.uid,
      displayName,
      email: clampStr(user.email || 'user@example.com', LIMITS.email),
      roleTitle: '',
      organization: '',
      aiConsentAcknowledged: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.emailVerified) {
      await setDoc(ref, profilePayload);
    }
    return {
      uid: profilePayload.uid,
      displayName: profilePayload.displayName,
      email: profilePayload.email,
      roleTitle: '',
      organization: '',
      aiConsentAcknowledged: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'roleTitle' | 'organization' | 'aiConsentAcknowledged'>>
): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      payload.displayName = clampStr(updates.displayName, LIMITS.displayName) || 'SmartRecap User';
    }
    if (updates.roleTitle !== undefined) {
      payload.roleTitle = clampStr(updates.roleTitle, LIMITS.roleTitle);
    }
    if (updates.organization !== undefined) {
      payload.organization = clampStr(updates.organization, LIMITS.organization);
    }
    if (updates.aiConsentAcknowledged !== undefined) {
      payload.aiConsentAcknowledged = Boolean(updates.aiConsentAcknowledged);
    }
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function buildMeetingDocPayload(
  uid: string,
  meeting: MeetingRecord,
  isCreate: boolean
): Record<string, unknown> {
  const safeCategory: MeetingCategory = MEETING_CATEGORIES.includes(meeting.category)
    ? meeting.category
    : 'Other';
  const safeSource: MeetingSourceType = MEETING_SOURCES.includes(meeting.sourceType)
    ? meeting.sourceType
    : 'paste';
  const safeStatus: MeetingStatus = MEETING_STATUSES.includes(meeting.status)
    ? meeting.status
    : 'Draft';

  const safeDecisions = (meeting.decisions || []).slice(0, LIMITS.listItems).map((d) => ({
    id: clampStr(d.id, LIMITS.id) || generateSafeId('dec'),
    text: clampStr(d.text, 1000) || 'Not specified',
    status: (DECISION_STATUSES.includes(d.status) ? d.status : 'Needs Confirmation') as DecisionStatus,
    rationale: clampStr(d.rationale, 1000) || 'Not specified',
  }));

  const payload: Record<string, unknown> = {
    id: clampStr(meeting.id, LIMITS.id),
    ownerId: uid,
    title: clampStr(meeting.title, LIMITS.title) || 'Untitled Meeting',
    dateTime: clampStr(meeting.dateTime, LIMITS.dateTime) || new Date().toISOString().slice(0, 16),
    participants: sanitizeStringList(meeting.participants, LIMITS.participants, 120),
    category: safeCategory,
    description: clampStr(meeting.description, LIMITS.description),
    transcript: clampStr(meeting.transcript, LIMITS.transcript),
    sourceType: safeSource,
    recordingDurationSec: Math.max(0, Math.min(36000, Math.round(meeting.recordingDurationSec || 0))),
    status: safeStatus,
    aiConsentGranted: Boolean(meeting.aiConsentGranted),
    aiConsentAt: clampStr(meeting.aiConsentAt, 64),
    aiError: clampStr(meeting.aiError, LIMITS.aiError),
    executiveSummary: clampStr(meeting.executiveSummary, LIMITS.executiveSummary),
    detailedSummary: clampStr(meeting.detailedSummary, LIMITS.detailedSummary),
    keyDiscussionPoints: sanitizeStringList(meeting.keyDiscussionPoints),
    decisions: safeDecisions,
    unresolvedQuestions: sanitizeStringList(meeting.unresolvedQuestions),
    risksAndBlockers: sanitizeStringList(meeting.risksAndBlockers),
    importantFollowUps: sanitizeStringList(meeting.importantFollowUps),
    approvedAt: clampStr(meeting.approvedAt, 64),
    updatedAt: serverTimestamp(),
  };

  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

function buildActionItemPayload(
  uid: string,
  item: {
    id: string;
    meetingId: string;
    meetingTitle: string;
    meetingDate: string;
    description: string;
    assignee: string;
    deadline: string;
    priority: ActionPriority;
    status: ActionStatus;
    evidenceQuote: string;
  },
  isCreate: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: clampStr(item.id, LIMITS.id),
    ownerId: uid,
    meetingId: clampStr(item.meetingId, LIMITS.id),
    meetingTitle: clampStr(item.meetingTitle, LIMITS.title) || 'Untitled Meeting',
    meetingDate: clampStr(item.meetingDate, LIMITS.dateTime) || 'Not specified',
    description: clampStr(item.description, LIMITS.taskDescription) || 'Follow up',
    assignee: clampStr(item.assignee, LIMITS.assignee) || 'Not specified',
    deadline: clampStr(item.deadline, LIMITS.deadline) || 'Not specified',
    priority: ACTION_PRIORITIES.includes(item.priority) ? item.priority : 'Medium',
    status: ACTION_STATUSES.includes(item.status) ? item.status : 'Pending',
    evidenceQuote: clampStr(item.evidenceQuote, LIMITS.evidenceQuote),
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export async function listUserMeetings(uid: string): Promise<MeetingRecord[]> {
  const path = `users/${uid}/meetings`;
  try {
    const q = query(
      collection(db, 'users', uid, 'meetings'),
      where('ownerId', '==', uid),
      orderBy('dateTime', 'desc'),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as MeetingRecord;
      return {
        ...data,
        id: d.id,
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserActionItems(uid: string): Promise<ActionItemRecord[]> {
  const path = `users/${uid}/actionItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'actionItems'),
      where('ownerId', '==', uid),
      limit(400)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as ActionItemRecord;
      return {
        ...data,
        id: d.id,
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMeetingWithActionItems(
  uid: string,
  meeting: MeetingRecord,
  draftItems: ActionItemDraft[],
  existingItemIdsForMeeting: string[] = []
): Promise<void> {
  const meetingId = meeting.id || generateSafeId('mtg');
  const meetingPath = `users/${uid}/meetings/${meetingId}`;
  const meetingRef = doc(db, 'users', uid, 'meetings', meetingId);

  try {
    const existingSnap = await getDoc(meetingRef);
    const isCreate = !existingSnap.exists();
    const batch = writeBatch(db);

    if (isCreate) {
      batch.set(meetingRef, buildMeetingDocPayload(uid, { ...meeting, id: meetingId }, true));
    } else {
      const updatePayload = buildMeetingDocPayload(uid, { ...meeting, id: meetingId }, false);
      delete updatePayload.id;
      delete updatePayload.ownerId;
      batch.update(meetingRef, updatePayload);
    }

    const retainedIds = new Set<string>();
    for (const draft of draftItems) {
      const itemId = draft.id && draft.id.length <= LIMITS.id ? draft.id : generateSafeId('tsk');
      retainedIds.add(itemId);
      const itemRef = doc(db, 'users', uid, 'actionItems', itemId);
      const wasExisting = existingItemIdsForMeeting.includes(itemId);
      const itemPayload = buildActionItemPayload(
        uid,
        {
          id: itemId,
          meetingId,
          meetingTitle: meeting.title,
          meetingDate: meeting.dateTime,
          description: draft.description,
          assignee: draft.assignee,
          deadline: draft.deadline,
          priority: draft.priority,
          status: draft.status,
          evidenceQuote: draft.evidenceQuote,
        },
        !wasExisting
      );
      if (!wasExisting) {
        batch.set(itemRef, itemPayload);
      } else {
        delete itemPayload.id;
        delete itemPayload.ownerId;
        delete itemPayload.meetingId;
        batch.update(itemRef, itemPayload);
      }
    }

    // Delete removed action items that belonged to this meeting
    for (const oldId of existingItemIdsForMeeting) {
      if (!retainedIds.has(oldId)) {
        batch.delete(doc(db, 'users', uid, 'actionItems', oldId));
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, meetingPath);
  }
}

export async function updateActionItem(
  uid: string,
  itemId: string,
  updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
): Promise<void> {
  const path = `users/${uid}/actionItems/${itemId}`;
  const ref = doc(db, 'users', uid, 'actionItems', itemId);
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.status !== undefined && ACTION_STATUSES.includes(updates.status)) {
      payload.status = updates.status;
    }
    if (updates.description !== undefined) {
      payload.description = clampStr(updates.description, LIMITS.taskDescription) || 'Follow up';
    }
    if (updates.assignee !== undefined) {
      payload.assignee = clampStr(updates.assignee, LIMITS.assignee) || 'Not specified';
    }
    if (updates.deadline !== undefined) {
      payload.deadline = clampStr(updates.deadline, LIMITS.deadline) || 'Not specified';
    }
    if (updates.priority !== undefined && ACTION_PRIORITIES.includes(updates.priority)) {
      payload.priority = updates.priority;
    }
    if (updates.evidenceQuote !== undefined) {
      payload.evidenceQuote = clampStr(updates.evidenceQuote, LIMITS.evidenceQuote);
    }
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createStandaloneActionItem(
  uid: string,
  item: {
    meetingId: string;
    meetingTitle: string;
    meetingDate: string;
    description: string;
    assignee: string;
    deadline: string;
    priority: ActionPriority;
    status: ActionStatus;
    evidenceQuote?: string;
  }
): Promise<ActionItemRecord> {
  const id = generateSafeId('tsk');
  const path = `users/${uid}/actionItems/${id}`;
  const ref = doc(db, 'users', uid, 'actionItems', id);
  try {
    const payload = buildActionItemPayload(
      uid,
      {
        id,
        ...item,
        evidenceQuote: item.evidenceQuote || '',
      },
      true
    );
    await setDoc(ref, payload);
    return {
      id,
      ownerId: uid,
      meetingId: item.meetingId,
      meetingTitle: item.meetingTitle,
      meetingDate: item.meetingDate,
      description: String(payload.description),
      assignee: String(payload.assignee),
      deadline: String(payload.deadline),
      priority: payload.priority as ActionPriority,
      status: payload.status as ActionStatus,
      evidenceQuote: String(payload.evidenceQuote),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteActionItem(uid: string, itemId: string): Promise<void> {
  const path = `users/${uid}/actionItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'actionItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteMeetingAndItems(
  uid: string,
  meetingId: string,
  linkedItemIds: string[]
): Promise<void> {
  const path = `users/${uid}/meetings/${meetingId}`;
  try {
    const batch = writeBatch(db);
    for (const itemId of linkedItemIds) {
      batch.delete(doc(db, 'users', uid, 'actionItems', itemId));
    }
    batch.delete(doc(db, 'users', uid, 'meetings', meetingId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importBackupRecords(
  uid: string,
  backup: SmartRecapBackup
): Promise<{ importedMeetings: number; importedTasks: number }> {
  const path = `users/${uid}/meetings`;
  try {
    // Check existing meeting/task IDs so we never accidentally overwrite immutable fields
    const existingMeetings = await listUserMeetings(uid);
    const existingMeetingSet = new Set(existingMeetings.map((m) => m.id));
    const existingTasks = await listUserActionItems(uid);
    const existingTaskSet = new Set(existingTasks.map((t) => t.id));

    const ops: Array<{ type: 'set' | 'update'; path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    for (const m of backup.meetings) {
      const mRef = doc(db, 'users', uid, 'meetings', m.id);
      const isCreate = !existingMeetingSet.has(m.id);
      const payload = buildMeetingDocPayload(uid, m, isCreate);
      if (!isCreate) {
        delete payload.id;
        delete payload.ownerId;
      }
      ops.push({ type: isCreate ? 'set' : 'update', path: `users/${uid}/meetings/${m.id}`, ref: mRef, data: payload });
    }

    for (const t of backup.actionItems) {
      const tRef = doc(db, 'users', uid, 'actionItems', t.id);
      const isCreate = !existingTaskSet.has(t.id);
      const payload = buildActionItemPayload(uid, t, isCreate);
      if (!isCreate) {
        delete payload.id;
        delete payload.ownerId;
        delete payload.meetingId;
      }
      ops.push({ type: isCreate ? 'set' : 'update', path: `users/${uid}/actionItems/${t.id}`, ref: tRef, data: payload });
    }

    // Commit in safe batches <= 400 operations (keeping meetings first so existsAfter resolves)
    const chunkSize = 400;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + chunkSize);
      for (const op of slice) {
        if (op.type === 'set') {
          batch.set(op.ref, op.data);
        } else {
          batch.update(op.ref, op.data);
        }
      }
      await batch.commit();
    }

    return {
      importedMeetings: backup.meetings.length,
      importedTasks: backup.actionItems.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteAllUserData(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const tasks = await listUserActionItems(uid);
    const meetings = await listUserMeetings(uid);

    const refs = [
      ...tasks.map((t) => doc(db, 'users', uid, 'actionItems', t.id)),
      ...meetings.map((m) => doc(db, 'users', uid, 'meetings', m.id)),
    ];

    const chunkSize = 400;
    for (let i = 0; i < refs.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + chunkSize)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const profileRef = doc(db, 'users', uid);
    await deleteDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getCurrentIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('You must be signed in to use AI features.');
  }
  return user.getIdToken();
}

export type MeetingCategory =
  | 'Team Sync'
  | 'Product'
  | 'Planning'
  | 'Client'
  | 'Research'
  | 'Study Group'
  | '1-on-1'
  | 'Other';

export type MeetingSourceType = 'recording' | 'paste' | 'upload' | 'manual';

export type MeetingStatus = 'Draft' | 'Processing' | 'Failed' | 'Saved';

export type DecisionStatus = 'Confirmed' | 'Proposed' | 'Needs Confirmation';

export type ActionPriority = 'Not specified' | 'Low' | 'Medium' | 'High';

export type ActionStatus = 'Pending' | 'In Progress' | 'Completed';

export interface MeetingDecision {
  id: string;
  text: string;
  status: DecisionStatus;
  rationale: string;
}

export interface ActionItemDraft {
  id: string;
  description: string;
  assignee: string;
  deadline: string;
  priority: ActionPriority;
  status: ActionStatus;
  evidenceQuote: string;
}

export interface MeetingRecord {
  id: string;
  ownerId: string;
  title: string;
  dateTime: string;
  participants: string[];
  category: MeetingCategory;
  description: string;
  transcript: string;
  sourceType: MeetingSourceType;
  recordingDurationSec: number;
  status: MeetingStatus;
  aiConsentGranted: boolean;
  aiConsentAt: string;
  aiError: string;
  executiveSummary: string;
  detailedSummary: string;
  keyDiscussionPoints: string[];
  decisions: MeetingDecision[];
  unresolvedQuestions: string[];
  risksAndBlockers: string[];
  importantFollowUps: string[];
  approvedAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface ActionItemRecord {
  id: string;
  ownerId: string;
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  description: string;
  assignee: string;
  deadline: string;
  priority: ActionPriority;
  status: ActionStatus;
  evidenceQuote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  accountEmail?: string;
  isRegistered?: boolean;
  roleTitle: string;
  organization: string;
  aiConsentAcknowledged: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiSummaryResponse {
  executiveSummary: string;
  detailedSummary: string;
  keyDiscussionPoints: string[];
  decisions: Array<{
    text: string;
    status: DecisionStatus;
    rationale: string;
  }>;
  actionItems: Array<{
    description: string;
    assignee: string;
    deadline: string;
    priority: ActionPriority;
    evidenceQuote: string;
  }>;
  unresolvedQuestions: string[];
  risksAndBlockers: string[];
  importantFollowUps: string[];
  generatedAt: string;
  model: string;
}

export interface MemorySearchReference {
  meetingId: string;
  meetingTitle: string;
  meetingDate: string;
  excerpt: string;
}

export interface MemorySearchResponse {
  answer: string;
  found: boolean;
  references: MemorySearchReference[];
}

export interface ServerHealth {
  ok: boolean;
  aiConfigured: boolean;
  dbConfigured?: boolean;
  summaryModel: string;
  storage: string;
}

export type AppPage =
  | 'dashboard'
  | 'capture'
  | 'library'
  | 'meeting-detail'
  | 'tasks'
  | 'search'
  | 'exports'
  | 'settings';

export interface SmartRecapBackup {
  app: 'SmartRecap';
  version: 1;
  exportedAt: string;
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
}

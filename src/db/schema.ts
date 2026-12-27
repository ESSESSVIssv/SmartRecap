import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface StoredDecision {
  id: string;
  text: string;
  status: 'Confirmed' | 'Proposed' | 'Needs Confirmation';
  rationale: string;
}

export const anonymousUsers = pgTable('anonymous_users', {
  id: text('id').primaryKey(), // e.g. anon_<uuid>
  tokenHash: text('token_hash').notNull().unique(), // SHA-256 hex digest of HttpOnly session cookie
  displayName: text('display_name').notNull().default('Personal Workspace'),
  roleTitle: text('role_title').notNull().default(''),
  organization: text('organization').notNull().default(''),
  aiConsentAcknowledged: boolean('ai_consent_acknowledged').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
});

export const localAccounts = pgTable('local_accounts', {
  email: text('email').primaryKey(), // Normalized lowercased email or username
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => anonymousUsers.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(), // scrypt$<saltHex>$<hashHex>
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const meetings = pgTable(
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

export const actionItems = pgTable(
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

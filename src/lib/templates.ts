import type { MeetingCategory } from '../types';
import type { EditableMeetingNotes } from '../components/MeetingReviewEditor';

export interface MeetingTemplate {
  id: string;
  name: string;
  category: MeetingCategory;
  shortHint: string;
  description: string;
  defaultNotes: EditableMeetingNotes;
}

export const MEETING_TEMPLATES: MeetingTemplate[] = [
  {
    id: 'standup',
    name: 'Daily Standup',
    category: 'Team Sync',
    shortHint: 'Progress, plan, blockers',
    description: 'Quick check-in covering completed work, next priorities, and blockers.',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [
        'Completed since last check-in: ',
        'Focus for today: ',
        'Dependencies or blockers: ',
      ],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: [],
    },
  },
  {
    id: 'one-on-one',
    name: '1-on-1 Check-in',
    category: '1-on-1',
    shortHint: 'Priorities, feedback, growth',
    description: 'Personal check-in for alignment, candid feedback, and next-step commitments.',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [
        'Top priorities and workload: ',
        'Wins and challenges: ',
        'Feedback or support needed: ',
      ],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: ['Schedule follow-up check-in'],
    },
  },
  {
    id: 'client',
    name: 'Client Call',
    category: 'Client',
    shortHint: 'Goals, scope, next steps',
    description: 'Discovery or status call capturing client goals, agreed scope, timelines, and risks.',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [
        'Client goals and success criteria: ',
        'Scope, deliverables, and constraints: ',
        'Timeline and budget notes: ',
      ],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: ['Send recap email with confirmed next steps'],
    },
  },
  {
    id: 'planning',
    name: 'Project Planning',
    category: 'Planning',
    shortHint: 'Options, trade-offs, owners',
    description: 'Decision-focused session comparing options, trade-offs, milestones, and ownership.',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [
        'Objective and target outcome: ',
        'Options and trade-offs reviewed: ',
        'Key milestones and dependencies: ',
      ],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: [],
    },
  },
  {
    id: 'research',
    name: 'Research Notes',
    category: 'Research',
    shortHint: 'Observations and insights',
    description: 'User interview or study note capturing direct observations, quotes, and open questions.',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [
        'Participant context: ',
        'Core pain points observed: ',
        'Surprising takeaways: ',
      ],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: [],
    },
  },
  {
    id: 'blank',
    name: 'Blank',
    category: 'Other',
    shortHint: 'Start from scratch',
    description: '',
    defaultNotes: {
      executiveSummary: '',
      detailedSummary: '',
      keyDiscussionPoints: [],
      decisions: [],
      actionItems: [],
      unresolvedQuestions: [],
      risksAndBlockers: [],
      importantFollowUps: [],
    },
  },
];

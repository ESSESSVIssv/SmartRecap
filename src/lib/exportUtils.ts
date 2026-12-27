import type { ActionItemRecord, MeetingRecord, SmartRecapBackup } from '../types';
import { formatDateTime } from './validation';

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slugifyFilename(title: string): string {
  return (title || 'meeting')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'meeting';
}

export function meetingToMarkdown(meeting: MeetingRecord, actionItems: ActionItemRecord[]): string {
  const lines: string[] = [];
  lines.push(`# ${meeting.title}`);
  lines.push('');
  lines.push(`- **Date & Time:** ${formatDateTime(meeting.dateTime)}`);
  lines.push(`- **Category:** ${meeting.category}`);
  lines.push(`- **Status:** ${meeting.status}`);
  lines.push(`- **Participants:** ${meeting.participants.length > 0 ? meeting.participants.join(', ') : 'Not specified'}`);
  if (meeting.description) {
    lines.push(`- **Description:** ${meeting.description}`);
  }
  lines.push('');

  lines.push('## 1. Executive Summary');
  lines.push(meeting.executiveSummary || 'Not specified');
  lines.push('');

  lines.push('## 2. Detailed Meeting Summary');
  lines.push(meeting.detailedSummary || 'Not specified');
  lines.push('');

  lines.push('## 3. Key Discussion Points');
  if (meeting.keyDiscussionPoints?.length) {
    for (const pt of meeting.keyDiscussionPoints) lines.push(`- ${pt}`);
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  lines.push('## 4. Decisions Made');
  if (meeting.decisions?.length) {
    for (const d of meeting.decisions) {
      lines.push(`- **[${d.status}]** ${d.text}`);
      if (d.rationale && d.rationale !== 'Not specified') {
        lines.push(`  - *Rationale:* ${d.rationale}`);
      }
    }
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  lines.push('## 5. Action Items, Owners & Deadlines');
  if (actionItems.length > 0) {
    lines.push('| Task | Owner | Deadline | Priority | Status |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const t of actionItems) {
      const cleanDesc = t.description.replace(/\|/g, '\\|');
      lines.push(`| ${cleanDesc} | ${t.assignee || 'Not specified'} | ${t.deadline || 'Not specified'} | ${t.priority} | ${t.status} |`);
    }
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  lines.push('## 6. Unresolved Questions');
  if (meeting.unresolvedQuestions?.length) {
    for (const q of meeting.unresolvedQuestions) lines.push(`- ${q}`);
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  lines.push('## 7. Risks and Blockers');
  if (meeting.risksAndBlockers?.length) {
    for (const r of meeting.risksAndBlockers) lines.push(`- ${r}`);
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  lines.push('## 8. Important Follow-ups');
  if (meeting.importantFollowUps?.length) {
    for (const f of meeting.importantFollowUps) lines.push(`- ${f}`);
  } else {
    lines.push('- Not specified');
  }
  lines.push('');

  if (meeting.transcript) {
    lines.push('## Original Transcript');
    lines.push('');
    lines.push(meeting.transcript);
    lines.push('');
  }

  return lines.join('\n');
}

export function buildBackupPayload(
  meetings: MeetingRecord[],
  actionItems: ActionItemRecord[]
): SmartRecapBackup {
  return {
    app: 'SmartRecap',
    version: 1,
    exportedAt: new Date().toISOString(),
    meetings: meetings.map(({ createdAt: _c, updatedAt: _u, createdAtMs: _cm, updatedAtMs: _um, ...rest }) => rest),
    actionItems: actionItems.map(({ createdAt: _c, updatedAt: _u, createdAtMs: _cm, updatedAtMs: _um, ...rest }) => rest),
  };
}

export function actionItemsToCsv(actionItems: ActionItemRecord[]): string {
  const esc = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
  const headers = ['Task', 'Related Meeting', 'Meeting Date', 'Owner', 'Deadline', 'Priority', 'Status', 'Evidence Quote'];
  const rows = actionItems.map((t) =>
    [
      esc(t.description),
      esc(t.meetingTitle),
      esc(t.meetingDate),
      esc(t.assignee),
      esc(t.deadline),
      esc(t.priority),
      esc(t.status),
      esc(t.evidenceQuote),
    ].join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

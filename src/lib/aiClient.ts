import { getCurrentIdToken } from './firestoreService';
import type {
  ActionItemRecord,
  AiSummaryResponse,
  MeetingRecord,
  MemorySearchResponse,
  ServerHealth,
} from '../types';

export async function fetchServerHealth(): Promise<ServerHealth> {
  const resp = await fetch('/api/health');
  if (!resp.ok) {
    throw new Error('Unable to check server health.');
  }
  return resp.json() as Promise<ServerHealth>;
}

export async function requestMeetingSummary(input: {
  title: string;
  dateTime: string;
  participants: string[];
  category: string;
  description: string;
  transcript: string;
  consentAccepted: boolean;
}): Promise<AiSummaryResponse> {
  const token = await getCurrentIdToken();
  const resp = await fetch('/api/ai/summarize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const data = (await resp.json().catch(() => ({}))) as AiSummaryResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `AI summary request failed (HTTP ${resp.status}).`);
  }
  return data;
}

export async function requestAudioTranscription(input: {
  audioBase64: string;
  mimeType: string;
  consentAccepted: boolean;
}): Promise<{ transcript: string; model: string }> {
  const token = await getCurrentIdToken();
  const resp = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    transcript?: string;
    model?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Audio transcription failed (HTTP ${resp.status}).`);
  }
  return {
    transcript: data.transcript || '',
    model: data.model || 'gemini-3.5-transcribe',
  };
}

export async function requestMemorySearch(input: {
  question: string;
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  consentAccepted: boolean;
}): Promise<MemorySearchResponse> {
  const token = await getCurrentIdToken();
  const tasksByMeeting = new Map<string, ActionItemRecord[]>();
  for (const item of input.actionItems) {
    const existing = tasksByMeeting.get(item.meetingId) || [];
    existing.push(item);
    tasksByMeeting.set(item.meetingId, existing);
  }

  const compactMeetings = input.meetings
    .filter((m) => m.status === 'Saved' || m.executiveSummary || m.transcript)
    .slice(0, 80)
    .map((m) => ({
      id: m.id,
      title: m.title,
      dateTime: m.dateTime,
      participants: m.participants,
      executiveSummary: m.executiveSummary,
      decisions: m.decisions,
      unresolvedQuestions: m.unresolvedQuestions,
      risksAndBlockers: m.risksAndBlockers,
      transcript: m.transcript.slice(0, 2500),
      actionItems: (tasksByMeeting.get(m.id) || []).map((t) => ({
        description: t.description,
        assignee: t.assignee,
        deadline: t.deadline,
        priority: t.priority,
        status: t.status,
      })),
    }));

  const resp = await fetch('/api/ai/memory-search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      question: input.question,
      meetings: compactMeetings,
      consentAccepted: input.consentAccepted,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as MemorySearchResponse & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Memory search failed (HTTP ${resp.status}).`);
  }
  return data;
}

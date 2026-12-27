import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowUpRight, Loader2, Search } from 'lucide-react';
import type { ActionItemRecord, MeetingRecord, MemorySearchResponse, ServerHealth } from '../types';
import { requestMemorySearch } from '../lib/aiClient';
import { formatDateTime } from '../lib/validation';
import { AiConsentModal } from '../components/AiConsentModal';

interface MemorySearchPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  serverHealth: ServerHealth | null;
  onOpenMeeting: (meetingId: string) => void;
}

const EXAMPLE_QUESTIONS = [
  'What did we decide about the project?',
  'Who was responsible for the presentation?',
  'What tasks are still pending?',
  'What did we discuss in our previous meeting?',
  'Which deadlines are approaching?',
  'Did we previously discuss this problem?',
];

function runLocalGroundedSearch(
  question: string,
  meetings: MeetingRecord[],
  actionItems: ActionItemRecord[]
): MemorySearchResponse {
  const stopWords = new Set([
    'what', 'did', 'we', 'the', 'about', 'for', 'who', 'was', 'are', 'still',
    'have', 'has', 'not', 'yet', 'been', 'this', 'that', 'with', 'from', 'in',
    'on', 'of', 'to', 'and', 'or', 'is', 'any', 'our', 'my',
  ]);
  const tokens = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  const refs: MemorySearchResponse['references'] = [];
  const wantsPending = /pending|open|todo|task|action/i.test(question);
  const wantsDecisions = /decid|decision|agreed|confirm/i.test(question);
  const wantsDeadlines = /deadline|due|approaching|overdue/i.test(question);
  const wantsPrevious = /previous meeting|last meeting|recent meeting/i.test(question);

  if (wantsPrevious && meetings.length > 0) {
    const latest = [...meetings].sort(
      (a, b) => (new Date(b.dateTime).getTime() || 0) - (new Date(a.dateTime).getTime() || 0)
    )[0];
    return {
      found: true,
      answer: `Your most recent saved meeting is "${latest.title}" (${formatDateTime(latest.dateTime)}). ${latest.executiveSummary || 'Open the meeting below to view its notes and decisions.'}`,
      references: [
        {
          meetingId: latest.id,
          meetingTitle: latest.title,
          meetingDate: formatDateTime(latest.dateTime),
          excerpt: (latest.executiveSummary || latest.keyDiscussionPoints?.join('; ') || latest.transcript || '').slice(0, 260),
        },
      ],
    };
  }

  if (wantsDeadlines) {
    const withDeadlines = actionItems
      .filter((t) => t.status !== 'Completed' && t.deadline && t.deadline.toLowerCase() !== 'not specified')
      .sort((a, b) => (new Date(a.deadline).getTime() || 0) - (new Date(b.deadline).getTime() || 0));
    if (withDeadlines.length > 0) {
      return {
        found: true,
        answer: `Found ${withDeadlines.length} open action item(s) with deadlines in your saved meetings.`,
        references: withDeadlines.slice(0, 10).map((t) => ({
          meetingId: t.meetingId,
          meetingTitle: t.meetingTitle,
          meetingDate: formatDateTime(t.meetingDate),
          excerpt: `${t.description} — Due: ${t.deadline} (Owner: ${t.assignee || 'Not specified'}, Status: ${t.status})`,
        })),
      };
    }
  }

  for (const m of meetings) {
    const linkedTasks = actionItems.filter((t) => t.meetingId === m.id);
    const segments: string[] = [
      m.title,
      m.executiveSummary,
      m.detailedSummary,
      ...(m.keyDiscussionPoints || []),
      ...(m.decisions || []).map((d) => `[${d.status}] ${d.text} ${d.rationale}`),
      ...(m.unresolvedQuestions || []),
      ...(m.risksAndBlockers || []),
      ...linkedTasks.map((t) => `[${t.status}] ${t.description} (Owner: ${t.assignee})`),
      m.transcript,
    ].filter(Boolean);

    if (wantsPending) {
      const pending = linkedTasks.filter((t) => t.status !== 'Completed');
      if (pending.length > 0 && tokens.length <= 2) {
        refs.push({
          meetingId: m.id,
          meetingTitle: m.title,
          meetingDate: formatDateTime(m.dateTime),
          excerpt: pending.map((t) => `${t.description} (${t.status}, owner: ${t.assignee})`).join('; ').slice(0, 260),
        });
        continue;
      }
    }

    if (wantsDecisions && (m.decisions || []).length > 0 && tokens.length <= 2) {
      refs.push({
        meetingId: m.id,
        meetingTitle: m.title,
        meetingDate: formatDateTime(m.dateTime),
        excerpt: m.decisions.map((d) => `[${d.status}] ${d.text}`).join('; ').slice(0, 260),
      });
      continue;
    }

    const matchSeg = segments.find((seg) => {
      const lower = seg.toLowerCase();
      return tokens.length > 0 && tokens.some((tok) => lower.includes(tok));
    });

    if (matchSeg) {
      refs.push({
        meetingId: m.id,
        meetingTitle: m.title,
        meetingDate: formatDateTime(m.dateTime),
        excerpt: matchSeg.slice(0, 260),
      });
    }
  }

  if (refs.length === 0) {
    return {
      found: false,
      answer:
        'That information was not found in your saved meetings. Try a specific topic, decision keyword, or participant name.',
      references: [],
    };
  }

  return {
    found: true,
    answer: `Found ${refs.length} matching meeting record(s) in your local workspace. Open any referenced meeting below to review the full context.`,
    references: refs.slice(0, 12),
  };
}

export function MemorySearchPage({
  meetings,
  actionItems,
  serverHealth,
  onOpenMeeting,
}: MemorySearchPageProps) {
  const [question, setQuestion] = useState('');
  const [consentOpen, setConsentOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<MemorySearchResponse | null>(null);
  const [lastAsked, setLastAsked] = useState('');
  const [usedMode, setUsedMode] = useState<'local' | 'ai'>('ai');

  const aiReady = serverHealth === null ? true : serverHealth.aiConfigured;

  const runInstantLocal = () => {
    setError('');
    setNotice('');
    if (question.trim().length < 2) {
      setError('Please enter a question or keyword to search your meeting memory.');
      return;
    }
    setUsedMode('local');
    setLastAsked(question.trim());
    if (meetings.length === 0) {
      setResult({
        answer: 'You do not have any saved meetings yet. Create and save a meeting first so SmartRecap can search your records.',
        found: false,
        references: [],
      });
      return;
    }
    setResult(runLocalGroundedSearch(question.trim(), meetings, actionItems));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (question.trim().length < 2) {
      setError('Please enter a question or keyword to search your meeting memory.');
      return;
    }
    if (meetings.length === 0) {
      setUsedMode('local');
      setLastAsked(question.trim());
      setResult({
        answer: 'You do not have any saved meetings yet. Create and save a meeting first so SmartRecap can search your records.',
        found: false,
        references: [],
      });
      return;
    }
    if (!aiReady) {
      runInstantLocal();
      return;
    }
    setConsentOpen(true);
  };

  const runAiSearch = async () => {
    setConsentOpen(false);
    setLoading(true);
    setError('');
    setNotice('');
    setUsedMode('ai');
    setLastAsked(question.trim());
    try {
      const response = await requestMemorySearch({
        question: question.trim(),
        meetings,
        actionItems,
        consentAccepted: true,
      });
      setResult(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Memory search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Ask SmartRecap</h1>
        <p className="text-sm text-slate-500 mt-1">
          Ask questions about your saved meetings. Every answer cites supporting meetings and never invents past facts.
        </p>
      </div>

      {!aiReady && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700">
          Using instant <strong>Keyword Search</strong> across your saved meetings right now. AI-generated answers are temporarily unavailable.
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about your past meetings..."
            className="w-full pl-10 pr-4 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Searching {meetings.length} saved meeting(s) · {actionItems.length} action item(s)
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={runInstantLocal}
              disabled={loading}
              className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Local Keyword Search
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {loading ? 'Searching...' : aiReady ? 'Ask with Gemini AI' : 'Search Saved Meetings'}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100">
          <p className="text-xs font-medium text-slate-500 mb-2">Try asking:</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQuestion(q)}
                className="text-left px-3 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700">
          {notice}
        </div>
      )}

      {result && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs text-slate-500 mb-1">
              Query: <span className="text-slate-700">{lastAsked || question}</span>
              <span aria-hidden="true"> · </span>
              <span>{usedMode === 'ai' ? 'Gemini AI Search' : 'Local Keyword Search'}</span>
            </p>
            <p
              className={`text-xs font-semibold mb-2 ${
                result.found ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {result.found ? 'Found in your meeting records' : 'Not found in stored records'}
            </p>
            <p className="text-sm text-[#0F172A] leading-relaxed whitespace-pre-wrap">
              {result.answer}
            </p>
          </div>

          {result.references && result.references.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <h2 className="text-xs font-semibold text-slate-700">Referenced meetings</h2>
              <div className="divide-y divide-slate-100">
                {result.references.map((ref, idx) => (
                  <div key={`${ref.meetingId}_${idx}`} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#0F172A]">{ref.meetingTitle}</p>
                        <p className="text-xs text-slate-500">{ref.meetingDate}</p>
                      </div>
                      {meetings.some((m) => m.id === ref.meetingId) && (
                        <button
                          type="button"
                          onClick={() => onOpenMeeting(ref.meetingId)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#5B42C6] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Open record
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {ref.excerpt && (
                      <p className="text-xs text-slate-600 mt-1.5 italic leading-relaxed">
                        &ldquo;{ref.excerpt}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <AiConsentModal
        open={consentOpen}
        purpose="memory-search"
        dataPreview={`Question: "${question.trim()}" across ${meetings.length} saved meeting(s)`}
        onAccept={runAiSearch}
        onDecline={() => {
          setConsentOpen(false);
          setNotice('Memory search cancelled. No meeting records were sent to Gemini AI.');
        }}
      />
    </div>
  );
}

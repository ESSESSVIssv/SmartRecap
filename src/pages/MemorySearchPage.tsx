import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowUpRight, Loader2, Search } from 'lucide-react';
import type { ActionItemRecord, MeetingRecord, MemorySearchResponse } from '../types';
import { requestMemorySearch } from '../lib/aiClient';
import { AiConsentModal } from '../components/AiConsentModal';

interface MemorySearchPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  onOpenMeeting: (meetingId: string) => void;
}

const EXAMPLE_QUESTIONS = [
  'What did we decide about the product launch?',
  'Who was responsible for the website redesign?',
  'What tasks are still pending?',
  'What did we discuss in the previous meeting?',
  'Which decisions have not yet been confirmed?',
];

export function MemorySearchPage({
  meetings,
  actionItems,
  onOpenMeeting,
}: MemorySearchPageProps) {
  const [question, setQuestion] = useState('');
  const [consentOpen, setConsentOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [result, setResult] = useState<MemorySearchResponse | null>(null);
  const [lastAsked, setLastAsked] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (question.trim().length < 2) {
      setError('Please enter a question to search your meeting memory.');
      return;
    }
    if (meetings.length === 0) {
      setResult({
        answer: 'You do not have any saved meetings yet. Capture and save a meeting first so SmartRecap can search your records.',
        found: false,
        references: [],
      });
      return;
    }
    setConsentOpen(true);
  };

  const runSearch = async () => {
    setConsentOpen(false);
    setLoading(true);
    setError('');
    setNotice('');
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
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">AI Meeting Memory Search</h1>
        <p className="text-sm text-slate-500 mt-1">
          Ask natural-language questions grounded strictly in your saved meetings, decisions, and tasks.
        </p>
      </div>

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
            Searching {meetings.length} stored meeting(s) · {actionItems.length} action item(s)
          </p>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            {loading ? 'Searching...' : 'Ask Meeting Memory'}
          </button>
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
              Question: <span className="text-slate-700">{lastAsked || question}</span>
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
        onAccept={runSearch}
        onDecline={() => {
          setConsentOpen(false);
          setNotice('Memory search cancelled. No meeting records were sent to Gemini AI.');
        }}
      />
    </div>
  );
}

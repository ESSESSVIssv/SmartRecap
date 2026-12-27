import { useMemo, useState } from 'react';
import { ArrowUpDown, Plus, Search } from 'lucide-react';
import type { ActionItemRecord, MeetingCategory, MeetingRecord, MeetingStatus } from '../types';
import { formatDateTime, MEETING_CATEGORIES, MEETING_STATUSES } from '../lib/validation';

interface LibraryPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  loading: boolean;
  onOpenMeeting: (meetingId: string) => void;
  onCaptureNew: () => void;
}

export function LibraryPage({
  meetings,
  actionItems,
  loading,
  onOpenMeeting,
  onCaptureNew,
}: LibraryPageProps) {
  const [queryText, setQueryText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | MeetingStatus>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | MeetingCategory>('All');
  const [participantFilter, setParticipantFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');

  const tasksByMeeting = useMemo(() => {
    const map = new Map<string, ActionItemRecord[]>();
    for (const t of actionItems) {
      const arr = map.get(t.meetingId) || [];
      arr.push(t);
      map.set(t.meetingId, arr);
    }
    return map;
  }, [actionItems]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const p = participantFilter.trim().toLowerCase();
    const fromTs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;

    const list = meetings.filter((m) => {
      if (statusFilter !== 'All' && m.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && m.category !== categoryFilter) return false;

      if (p) {
        const hasParticipant = m.participants.some((name) => name.toLowerCase().includes(p));
        if (!hasParticipant) return false;
      }

      if (fromTs !== null || toTs !== null) {
        const mTs = new Date(m.dateTime).getTime();
        if (Number.isNaN(mTs)) return false;
        if (fromTs !== null && mTs < fromTs) return false;
        if (toTs !== null && mTs > toTs) return false;
      }

      if (q) {
        const linkedTasks = tasksByMeeting.get(m.id) || [];
        const haystack = [
          m.title,
          m.category,
          m.participants.join(' '),
          m.description,
          m.transcript,
          m.executiveSummary,
          m.detailedSummary,
          ...(m.decisions || []).map((d) => `${d.text} ${d.rationale}`),
          ...(m.unresolvedQuestions || []),
          ...(m.risksAndBlockers || []),
          ...linkedTasks.map((t) => `${t.description} ${t.assignee}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return list.sort((a, b) => {
      const ta = new Date(a.dateTime).getTime() || 0;
      const tb = new Date(b.dateTime).getTime() || 0;
      return sortOrder === 'newest' ? tb - ta : ta - tb;
    });
  }, [meetings, tasksByMeeting, queryText, statusFilter, categoryFilter, participantFilter, dateFrom, dateTo, sortOrder]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Meeting Memory</h1>
          <p className="text-sm text-slate-500 mt-1">
            Search titles, participants, notes, decisions, unresolved questions, and tasks across saved meetings.
          </p>
        </div>
        <button
          type="button"
          onClick={onCaptureNew}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Meeting
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search by meeting title, participant, decision, unresolved question, or task..."
            className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | MeetingCategory)}
            className="px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg"
          >
            <option value="All">All categories</option>
            {MEETING_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | MeetingStatus)}
            className="px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg"
          >
            <option value="All">All statuses</option>
            {MEETING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label="Filter by participant"
            value={participantFilter}
            onChange={(e) => setParticipantFilter(e.target.value)}
            placeholder="Filter by participant"
            className="px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
          />

          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
          />

          <input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-3 py-2 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
          />

          <button
            type="button"
            onClick={() => setSortOrder((o) => (o === 'newest' ? 'oldest' : 'newest'))}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            {sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
          </button>
        </div>
      </div>

      {/* Archive List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading meetings...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              {meetings.length === 0 ? 'Your meeting library is empty' : 'No meetings match your filters'}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              {meetings.length === 0
                ? 'Create and save a meeting to start building your searchable memory.'
                : 'Try adjusting your search keywords, category, date range, or status filter.'}
            </p>
            {meetings.length === 0 && (
              <button
                type="button"
                onClick={onCaptureNew}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create First Meeting
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((m) => {
              const linkedCount = tasksByMeeting.get(m.id)?.length || 0;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenMeeting(m.id)}
                  className="w-full text-left px-6 py-4 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F172A] truncate">{m.title}</p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
                        <span>{formatDateTime(m.dateTime)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{m.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            m.status === 'Saved'
                              ? 'text-emerald-700 font-medium'
                              : m.status === 'Failed'
                                ? 'text-red-700 font-medium'
                                : 'text-amber-700 font-medium'
                          }
                        >
                          {m.status}
                        </span>
                        {m.participants.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-xs">{m.participants.join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 shrink-0 font-mono tabular-nums">
                      <span>{m.decisions?.length || 0} decisions</span>
                      <span aria-hidden="true">·</span>
                      <span>{linkedCount} tasks</span>
                      {(m.unresolvedQuestions?.length || 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{m.unresolvedQuestions.length} open</span>
                        </>
                      )}
                    </div>
                  </div>

                  {m.executiveSummary && (
                    <p className="text-xs text-slate-600 mt-2 line-clamp-2 leading-relaxed">
                      {m.executiveSummary}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

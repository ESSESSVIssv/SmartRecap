import { useMemo } from 'react';
import { ArrowRight, Calendar, CheckSquare, Plus } from 'lucide-react';
import type { ActionItemRecord, MeetingRecord } from '../types';
import { formatDateTime, formatShortDate, isOverdue } from '../lib/validation';

interface DashboardPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  loading: boolean;
  onCaptureNew: () => void;
  onOpenMeeting: (meetingId: string) => void;
  onGoToTasks: () => void;
  onGoToLibrary: () => void;
}

function getStartOfWeek(): number {
  const now = new Date();
  const day = now.getDay();
  const diff = now.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(now.getFullYear(), now.getMonth(), diff, 0, 0, 0, 0);
  return monday.getTime();
}

export function DashboardPage({
  meetings,
  actionItems,
  loading,
  onCaptureNew,
  onOpenMeeting,
  onGoToTasks,
  onGoToLibrary,
}: DashboardPageProps) {
  const metrics = useMemo(() => {
    const weekStart = getStartOfWeek();
    const meetingsThisWeek = meetings.filter((m) => {
      const ts = new Date(m.dateTime).getTime();
      return Number.isFinite(ts) && ts >= weekStart;
    }).length;
    const pendingTasks = actionItems.filter((t) => t.status !== 'Completed').length;
    const completedTasks = actionItems.filter((t) => t.status === 'Completed').length;
    return {
      totalMeetings: meetings.length,
      meetingsThisWeek,
      pendingTasks,
      completedTasks,
    };
  }, [meetings, actionItems]);

  const recentMeetings = useMemo(() => meetings.slice(0, 5), [meetings]);

  const upcomingDeadlines = useMemo(() => {
    return actionItems
      .filter((t) => t.status !== 'Completed' && t.deadline && t.deadline.toLowerCase() !== 'not specified')
      .sort((a, b) => {
        const ta = new Date(a.deadline).getTime();
        const tb = new Date(b.deadline).getTime();
        if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
        if (Number.isNaN(ta)) return 1;
        if (Number.isNaN(tb)) return -1;
        return ta - tb;
      })
      .slice(0, 5);
  }, [actionItems]);

  const recentDecisions = useMemo(() => {
    const rows: Array<{
      id: string;
      text: string;
      status: string;
      meetingId: string;
      meetingTitle: string;
      meetingDate: string;
    }> = [];
    for (const m of meetings) {
      if (m.status !== 'Saved') continue;
      for (const d of m.decisions || []) {
        rows.push({
          id: `${m.id}_${d.id}`,
          text: d.text,
          status: d.status,
          meetingId: m.id,
          meetingTitle: m.title,
          meetingDate: m.dateTime,
        });
      }
      if (rows.length >= 6) break;
    }
    return rows.slice(0, 6);
  }, [meetings]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 bg-white border border-slate-200 rounded-xl" />
          <div className="lg:col-span-5 h-72 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">
            Real-time overview of your saved meetings, decisions, and commitments.
          </p>
        </div>
        <button
          type="button"
          onClick={onCaptureNew}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Quick Capture Meeting
        </button>
      </div>

      {/* Real KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total meetings', value: metrics.totalMeetings },
          { label: 'Meetings this week', value: metrics.meetingsThisWeek },
          { label: 'Pending action items', value: metrics.pendingTasks },
          { label: 'Completed action items', value: metrics.completedTasks },
        ].map((stat) => (
          <div key={stat.label} className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">{stat.label}</p>
            <p className="text-3xl font-bold text-[#0F172A] mt-2 font-mono tabular-nums">
              {stat.value}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Meetings */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[#0F172A]">Recent meetings</h2>
            {meetings.length > 0 && (
              <button
                type="button"
                onClick={onGoToLibrary}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5B42C6] hover:underline cursor-pointer whitespace-nowrap"
              >
                View library
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {recentMeetings.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-medium text-[#0F172A]">No meetings saved yet</p>
              <p className="text-xs text-slate-500 mt-1 mb-5 max-w-sm mx-auto">
                Capture your first meeting by recording audio, uploading a clip, or pasting a transcript.
              </p>
              <button
                type="button"
                onClick={onCaptureNew}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Capture First Meeting
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentMeetings.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenMeeting(m.id)}
                  className="w-full text-left px-6 py-4 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] truncate">{m.title}</p>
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
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0 font-mono tabular-nums">
                      {m.decisions?.length || 0} decisions
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Upcoming Deadlines */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[#0F172A]">Upcoming deadlines</h2>
            {actionItems.length > 0 && (
              <button
                type="button"
                onClick={onGoToTasks}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5B42C6] hover:underline cursor-pointer whitespace-nowrap"
              >
                Manage tasks
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {upcomingDeadlines.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <CheckSquare className="w-8 h-8 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-medium text-[#0F172A]">No upcoming deadlines</p>
              <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                Action items with specific deadlines from your meetings will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingDeadlines.map((t) => {
                const overdue = isOverdue(t.deadline, t.status);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={onGoToTasks}
                    className="w-full text-left px-6 py-3.5 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <p className="text-sm font-medium text-[#0F172A] line-clamp-1">{t.description}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
                      <span className={overdue ? 'text-red-700 font-medium' : 'font-mono tabular-nums'}>
                        {overdue ? `Overdue · ${formatShortDate(t.deadline)}` : formatShortDate(t.deadline)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{t.assignee || 'Not specified'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{t.status}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Recent Decisions */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-[#0F172A]">Recent decisions</h2>
        </div>

        {recentDecisions.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm text-slate-500">
              No decisions recorded yet. Decisions extracted and approved during meeting review appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentDecisions.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => onOpenMeeting(d.meetingId)}
                className="w-full text-left px-6 py-4 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <p className="text-sm text-[#0F172A] leading-relaxed">{d.text}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1.5">
                  <span
                    className={
                      d.status === 'Confirmed'
                        ? 'text-emerald-700 font-medium'
                        : 'text-amber-700 font-medium'
                    }
                  >
                    {d.status}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{d.meetingTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatShortDate(d.meetingDate)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

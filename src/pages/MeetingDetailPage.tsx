import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Edit3,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ActionItemRecord, MeetingRecord } from '../types';
import { formatDateTime, formatDuration, generateSafeId } from '../lib/validation';
import {
  meetingToMarkdown,
  slugifyFilename,
  triggerFileDownload,
} from '../lib/exportUtils';
import {
  deleteMeetingAndItems,
  saveMeetingWithActionItems,
} from '../lib/firestoreService';
import { requestMeetingSummary } from '../lib/aiClient';
import { AiConsentModal } from '../components/AiConsentModal';
import {
  MeetingReviewEditor,
  type EditableMeetingNotes,
} from '../components/MeetingReviewEditor';

interface MeetingDetailPageProps {
  uid: string;
  meeting: MeetingRecord;
  actionItems: ActionItemRecord[];
  onBack: () => void;
  onUpdated: () => Promise<void>;
  onDeleted: () => Promise<void>;
}

export function MeetingDetailPage({
  uid,
  meeting,
  actionItems,
  onBack,
  onUpdated,
  onDeleted,
}: MeetingDetailPageProps) {
  const [editing, setEditing] = useState(meeting.status !== 'Saved');
  const [title, setTitle] = useState(meeting.title);
  const [transcript, setTranscript] = useState(meeting.transcript || '');
  const [notes, setNotes] = useState<EditableMeetingNotes>({
    executiveSummary: meeting.executiveSummary || '',
    detailedSummary: meeting.detailedSummary || '',
    keyDiscussionPoints: meeting.keyDiscussionPoints || [],
    decisions: meeting.decisions || [],
    actionItems: actionItems.map((t) => ({
      id: t.id,
      description: t.description,
      assignee: t.assignee,
      deadline: t.deadline,
      priority: t.priority,
      status: t.status,
      evidenceQuote: t.evidenceQuote || '',
    })),
    unresolvedQuestions: meeting.unresolvedQuestions || [],
    risksAndBlockers: meeting.risksAndBlockers || [],
    importantFollowUps: meeting.importantFollowUps || [],
  });

  const [saving, setSaving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showTranscript, setShowTranscript] = useState(false);

  const handleSave = async (approveAsSaved: boolean) => {
    setError('');
    setNotice('');
    if (!title.trim()) {
      setError('Meeting title cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      const updatedRecord: MeetingRecord = {
        ...meeting,
        title: title.trim(),
        transcript: transcript.trim(),
        status: approveAsSaved ? 'Saved' : meeting.status,
        aiError: approveAsSaved ? '' : meeting.aiError,
        executiveSummary: notes.executiveSummary.trim(),
        detailedSummary: notes.detailedSummary.trim(),
        keyDiscussionPoints: notes.keyDiscussionPoints.map((s) => s.trim()).filter(Boolean),
        decisions: notes.decisions.filter((d) => d.text.trim().length > 0),
        unresolvedQuestions: notes.unresolvedQuestions.map((s) => s.trim()).filter(Boolean),
        risksAndBlockers: notes.risksAndBlockers.map((s) => s.trim()).filter(Boolean),
        importantFollowUps: notes.importantFollowUps.map((s) => s.trim()).filter(Boolean),
        approvedAt: approveAsSaved ? new Date().toISOString() : meeting.approvedAt,
      };
      const cleanTasks = notes.actionItems.filter((t) => t.description.trim().length > 0);
      await saveMeetingWithActionItems(
        uid,
        updatedRecord,
        cleanTasks,
        actionItems.map((t) => t.id)
      );
      await onUpdated();
      setEditing(false);
      setNotice(approveAsSaved ? 'Meeting approved and saved.' : 'Changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update meeting.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunAi = async () => {
    setConsentOpen(false);
    setError('');
    setNotice('');
    if (transcript.trim().length < 10) {
      setError('Add at least 10 characters of transcript before running AI extraction.');
      return;
    }
    setProcessing(true);
    try {
      const result = await requestMeetingSummary({
        title: title.trim() || meeting.title,
        dateTime: meeting.dateTime,
        participants: meeting.participants,
        category: meeting.category,
        description: meeting.description,
        transcript: transcript.trim(),
        consentAccepted: true,
      });
      setNotes({
        executiveSummary: result.executiveSummary || 'Not specified',
        detailedSummary: result.detailedSummary || 'Not specified',
        keyDiscussionPoints: result.keyDiscussionPoints || [],
        decisions: (result.decisions || []).map((d) => ({
          id: generateSafeId('dec'),
          text: d.text,
          status: d.status,
          rationale: d.rationale || 'Not specified',
        })),
        actionItems: (result.actionItems || []).map((t) => ({
          id: generateSafeId('tsk'),
          description: t.description,
          assignee: t.assignee || 'Not specified',
          deadline: t.deadline || 'Not specified',
          priority: t.priority || 'Medium',
          status: 'Pending',
          evidenceQuote: t.evidenceQuote || '',
        })),
        unresolvedQuestions: result.unresolvedQuestions || [],
        risksAndBlockers: result.risksAndBlockers || [],
        importantFollowUps: result.importantFollowUps || [],
      });
      setEditing(true);
      setNotice('AI extraction complete. Review your updates and click Approve & Save.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI processing failed.');
    } finally {
      setProcessing(false);
    }
  };

  const handleExportMd = () => {
    const md = meetingToMarkdown(meeting, actionItems);
    triggerFileDownload(`${slugifyFilename(meeting.title)}.md`, md, 'text/markdown;charset=utf-8');
  };

  const handleExportJson = () => {
    const payload = {
      app: 'SmartRecap',
      version: 1,
      exportedAt: new Date().toISOString(),
      meetings: [
        {
          id: meeting.id,
          title: meeting.title,
          dateTime: meeting.dateTime,
          participants: meeting.participants,
          category: meeting.category,
          description: meeting.description,
          transcript: meeting.transcript,
          sourceType: meeting.sourceType,
          recordingDurationSec: meeting.recordingDurationSec,
          status: meeting.status,
          aiConsentGranted: meeting.aiConsentGranted,
          aiConsentAt: meeting.aiConsentAt,
          aiError: meeting.aiError,
          executiveSummary: meeting.executiveSummary,
          detailedSummary: meeting.detailedSummary,
          keyDiscussionPoints: meeting.keyDiscussionPoints,
          decisions: meeting.decisions,
          unresolvedQuestions: meeting.unresolvedQuestions,
          risksAndBlockers: meeting.risksAndBlockers,
          importantFollowUps: meeting.importantFollowUps,
          approvedAt: meeting.approvedAt,
        },
      ],
      actionItems: actionItems.map((t) => ({
        id: t.id,
        meetingId: t.meetingId,
        meetingTitle: t.meetingTitle,
        meetingDate: t.meetingDate,
        description: t.description,
        assignee: t.assignee,
        deadline: t.deadline,
        priority: t.priority,
        status: t.status,
        evidenceQuote: t.evidenceQuote,
      })),
    };
    triggerFileDownload(
      `${slugifyFilename(meeting.title)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      await deleteMeetingAndItems(
        uid,
        meeting.id,
        actionItems.map((t) => t.id)
      );
      await onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete meeting.');
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0F172A] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to library
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportMd}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Markdown
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      </div>

      {confirmDelete && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-red-900">
            Permanently delete <strong>{meeting.title}</strong> and its {actionItems.length} linked action item(s)? This cannot be undone.
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleDelete}
              className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
            >
              {deleting ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Header card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            {editing ? (
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full text-xl font-bold text-[#0F172A] px-3 py-1.5 border border-slate-300 rounded-lg"
              />
            ) : (
              <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">{meeting.title}</h1>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-2">
              <span>{formatDateTime(meeting.dateTime)}</span>
              <span aria-hidden="true">·</span>
              <span>{meeting.category}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  meeting.status === 'Saved'
                    ? 'text-emerald-700 font-medium'
                    : meeting.status === 'Failed'
                      ? 'text-red-700 font-medium'
                      : 'text-amber-700 font-medium'
                }
              >
                {meeting.status}
              </span>
              {meeting.recordingDurationSec > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Audio {formatDuration(meeting.recordingDurationSec)}
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-600 mt-2">
              Participants:{' '}
              {meeting.participants.length > 0 ? meeting.participants.join(', ') : 'Not specified'}
            </p>
            {meeting.description && (
              <p className="text-sm text-slate-600 mt-3 leading-relaxed">{meeting.description}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={processing}
              onClick={() => setConsentOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#5B42C6] bg-[#F3F0FC] border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Re-run AI Notes
            </button>

            {editing ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                Approve &amp; Save
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Notes
              </button>
            )}
          </div>
        </div>

        {meeting.aiError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
            Previous AI error: {meeting.aiError}
          </div>
        )}
      </section>

      {/* Structured 10 sections */}
      <MeetingReviewEditor notes={notes} onChange={setNotes} readOnly={!editing} />

      {/* Transcript viewer/editor */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTranscript((v) => !v)}
          className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <span className="text-sm font-semibold text-[#0F172A]">
            Source Transcript ({transcript.length.toLocaleString()} characters)
          </span>
          <span className="text-xs font-medium text-[#5B42C6]">
            {showTranscript ? 'Hide' : 'Show'}
          </span>
        </button>

        {showTranscript && (
          <div className="px-6 pb-6 border-t border-slate-100 pt-4">
            {editing ? (
              <textarea
                rows={10}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg"
              />
            ) : (
              <pre className="text-xs font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
                {transcript || 'No transcript recorded for this meeting.'}
              </pre>
            )}
          </div>
        )}
      </section>

      <AiConsentModal
        open={consentOpen}
        purpose="summarize"
        dataPreview={`${title} · ${transcript.slice(0, 180)}`}
        onAccept={handleRunAi}
        onDecline={() => {
          setConsentOpen(false);
          setNotice('AI re-analysis cancelled. No data was sent.');
        }}
      />
    </div>
  );
}

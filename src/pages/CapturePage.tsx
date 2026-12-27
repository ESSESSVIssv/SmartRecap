import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import type {
  ActionItemDraft,
  MeetingCategory,
  MeetingRecord,
  MeetingSourceType,
  MeetingStatus,
  ServerHealth,
} from '../types';
import {
  generateSafeId,
  MEETING_CATEGORIES,
  toLocalDateTimeInput,
} from '../lib/validation';
import { MEETING_TEMPLATES, type MeetingTemplate } from '../lib/templates';
import { requestMeetingSummary } from '../lib/aiClient';
import { AiConsentModal } from '../components/AiConsentModal';
import {
  MeetingReviewEditor,
  type EditableMeetingNotes,
} from '../components/MeetingReviewEditor';

interface CapturePageProps {
  uid: string;
  workspaceMode: 'local' | 'cloud';
  emailVerified: boolean;
  serverHealth: ServerHealth | null;
  onSaveMeeting: (meeting: MeetingRecord, draftItems: ActionItemDraft[]) => Promise<void>;
  onSaved: (meetingId: string) => void;
  onOpenAuth?: () => void;
}

interface DraftSnapshot {
  meetingId: string;
  title: string;
  dateTime: string;
  participantsText: string;
  category: MeetingCategory;
  description: string;
  transcript: string;
  sourceType: MeetingSourceType;
  status: MeetingStatus;
  aiError: string;
  notes: EditableMeetingNotes;
  hasGeneratedNotes: boolean;
  savedAt: string;
}

const EMPTY_NOTES: EditableMeetingNotes = {
  executiveSummary: '',
  detailedSummary: '',
  keyDiscussionPoints: [],
  decisions: [],
  actionItems: [],
  unresolvedQuestions: [],
  risksAndBlockers: [],
  importantFollowUps: [],
};

export function CapturePage({
  uid,
  workspaceMode,
  emailVerified,
  serverHealth,
  onSaveMeeting,
  onSaved,
  onOpenAuth,
}: CapturePageProps) {
  const storageKey = `smartrecap_draft_${uid}`;
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('blank');

  const [meetingId, setMeetingId] = useState<string>(() => generateSafeId('mtg'));
  const [title, setTitle] = useState('');
  const [dateTime, setDateTime] = useState(() => toLocalDateTimeInput());
  const [participantsText, setParticipantsText] = useState('');
  const [category, setCategory] = useState<MeetingCategory>('Team Sync');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [sourceType, setSourceType] = useState<MeetingSourceType>('paste');

  const [status, setStatus] = useState<MeetingStatus>('Draft');
  const [aiError, setAiError] = useState('');
  const [uiError, setUiError] = useState('');
  const [notice, setNotice] = useState('');
  const [recoveredBanner, setRecoveredBanner] = useState(false);

  const [aiConsentGranted, setAiConsentGranted] = useState(false);
  const [aiConsentAt, setAiConsentAt] = useState('');
  const [consentModalOpen, setConsentModalOpen] = useState(false);

  const [notes, setNotes] = useState<EditableMeetingNotes>(EMPTY_NOTES);
  const [hasGeneratedNotes, setHasGeneratedNotes] = useState(false);
  const [saving, setSaving] = useState(false);

  // Recover unsaved draft on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DraftSnapshot;
      if (parsed && (parsed.title || parsed.transcript || parsed.hasGeneratedNotes)) {
        setMeetingId(parsed.meetingId || generateSafeId('mtg'));
        setTitle(parsed.title || '');
        setDateTime(parsed.dateTime || toLocalDateTimeInput());
        setParticipantsText(parsed.participantsText || '');
        setCategory(parsed.category || 'Team Sync');
        setDescription(parsed.description || '');
        setTranscript(parsed.transcript || '');
        setSourceType(parsed.sourceType === 'manual' ? 'manual' : 'paste');
        setStatus(parsed.status === 'Processing' ? 'Draft' : parsed.status || 'Draft');
        setAiError(parsed.aiError || '');
        setNotes(parsed.notes || EMPTY_NOTES);
        setHasGeneratedNotes(Boolean(parsed.hasGeneratedNotes));
        setRecoveredBanner(true);
      }
    } catch {
      // Ignore corrupt draft
    }
  }, [storageKey]);

  // Persist unsaved draft in browser localStorage for refresh recovery
  useEffect(() => {
    if (!title && !transcript && !description && !hasGeneratedNotes) return;
    const snap: DraftSnapshot = {
      meetingId,
      title,
      dateTime,
      participantsText,
      category,
      description,
      transcript,
      sourceType,
      status: status === 'Processing' ? 'Draft' : status,
      aiError,
      notes,
      hasGeneratedNotes,
      savedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(snap));
    } catch {
      // Ignore storage quota errors
    }
  }, [
    storageKey,
    meetingId,
    title,
    dateTime,
    participantsText,
    category,
    description,
    transcript,
    sourceType,
    status,
    aiError,
    notes,
    hasGeneratedNotes,
  ]);

  const handleClearDraft = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors
    }
    setMeetingId(generateSafeId('mtg'));
    setTitle('');
    setDateTime(toLocalDateTimeInput());
    setParticipantsText('');
    setCategory('Team Sync');
    setDescription('');
    setTranscript('');
    setSourceType('paste');
    setSelectedTemplateId('blank');
    setStatus('Draft');
    setAiError('');
    setUiError('');
    setNotice('');
    setNotes(EMPTY_NOTES);
    setHasGeneratedNotes(false);
    setRecoveredBanner(false);
  };

  const parseParticipants = (): string[] =>
    participantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);

  const applyTemplate = (tpl: MeetingTemplate) => {
    setSelectedTemplateId(tpl.id);
    setCategory(tpl.category);
    if (!description.trim() || MEETING_TEMPLATES.some((t) => t.description === description)) {
      setDescription(tpl.description);
    }
    if (!hasGeneratedNotes || tpl.id === 'blank') {
      setNotes({
        ...tpl.defaultNotes,
        keyDiscussionPoints: [...tpl.defaultNotes.keyDiscussionPoints],
        importantFollowUps: [...tpl.defaultNotes.importantFollowUps],
      });
      if (tpl.id !== 'blank') {
        setHasGeneratedNotes(true);
        if (!transcript.trim()) setSourceType('manual');
      }
    }
  };

  const openConsent = () => {
    setUiError('');
    setNotice('');
    if (workspaceMode === 'local') {
      setUiError(
        'Gemini AI analysis requires signing in with Cloud Sync. In Local Workspace mode, use a template or click Write Notes Manually to edit and save everything privately in this browser.'
      );
      return;
    }
    if (transcript.trim().length < 10) {
      setUiError(
        'Please paste at least 10 characters of meeting notes or transcript before running Gemini AI analysis.'
      );
      return;
    }
    setConsentModalOpen(true);
  };

  const handleConsentDeclined = () => {
    setConsentModalOpen(false);
    setNotice(
      'AI analysis cancelled because consent was declined. Your draft stays untouched—you can edit notes manually or approve consent anytime.'
    );
  };

  const handleConsentAccepted = async () => {
    setConsentModalOpen(false);
    const consentTime = new Date().toISOString();
    setAiConsentGranted(true);
    setAiConsentAt(consentTime);
    setUiError('');
    setAiError('');
    setNotice('');

    setStatus('Processing');
    try {
      const result = await requestMeetingSummary({
        title: title.trim() || 'Untitled Meeting',
        dateTime,
        participants: parseParticipants(),
        category,
        description: description.trim(),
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
      setHasGeneratedNotes(true);
      setStatus('Draft');
      setNotice(
        'AI analysis complete. Review every section below, edit as needed, and click Approve & Save Meeting to commit this record.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI analysis failed.';
      setAiError(msg);
      setStatus('Failed');
    }
  };

  const handleSave = async (finalStatus: MeetingStatus) => {
    setUiError('');
    setNotice('');
    if (!title.trim()) {
      setUiError('Please enter a meeting title before saving.');
      return;
    }
    if (workspaceMode === 'cloud' && !emailVerified) {
      setUiError(
        'Your email address must be verified before saving to Firestore. Please sign in with Google or click the verification link sent to your email.'
      );
      return;
    }
    if (finalStatus === 'Saved' && status === 'Failed' && !hasGeneratedNotes && !notes.executiveSummary.trim()) {
      setUiError('Resolve the failed processing state or add notes before marking this meeting as Saved.');
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const record: MeetingRecord = {
        id: meetingId,
        ownerId: uid,
        title: title.trim(),
        dateTime,
        participants: parseParticipants(),
        category,
        description: description.trim(),
        transcript: transcript.trim(),
        sourceType: transcript.trim() ? 'paste' : 'manual',
        recordingDurationSec: 0,
        status: finalStatus,
        aiConsentGranted,
        aiConsentAt,
        aiError: finalStatus === 'Saved' ? '' : aiError,
        executiveSummary: notes.executiveSummary.trim(),
        detailedSummary: notes.detailedSummary.trim(),
        keyDiscussionPoints: notes.keyDiscussionPoints.map((s) => s.trim()).filter(Boolean),
        decisions: notes.decisions.filter((d) => d.text.trim().length > 0),
        unresolvedQuestions: notes.unresolvedQuestions.map((s) => s.trim()).filter(Boolean),
        risksAndBlockers: notes.risksAndBlockers.map((s) => s.trim()).filter(Boolean),
        importantFollowUps: notes.importantFollowUps.map((s) => s.trim()).filter(Boolean),
        approvedAt: finalStatus === 'Saved' ? nowIso : '',
      };

      const cleanTasks = notes.actionItems.filter((t) => t.description.trim().length > 0);
      await onSaveMeeting(record, cleanTasks);
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // Ignore storage errors
      }
      onSaved(meetingId);
    } catch (err) {
      setUiError(err instanceof Error ? err.message : 'Unable to save meeting.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Create Meeting</h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
            <span>
              State:{' '}
              <strong
                className={
                  status === 'Saved'
                    ? 'text-emerald-700'
                    : status === 'Failed'
                      ? 'text-red-700'
                      : status === 'Processing'
                        ? 'text-[#5B42C6]'
                        : 'text-amber-700'
                }
              >
                {status}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>Unsaved drafts auto-save in this browser</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClearDraft}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Draft
        </button>
      </div>

      {recoveredBanner && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-900">
          <span>Recovered your unsaved meeting draft from this browser so you did not lose your work.</span>
          <button
            type="button"
            onClick={handleClearDraft}
            className="font-medium text-indigo-700 hover:underline cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            Discard draft
          </button>
        </div>
      )}

      {workspaceMode === 'local' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700">
          <span>
            <strong>Local Workspace mode:</strong> Meetings save privately in this browser&apos;s <span className="font-mono">localStorage</span> with no sign-in needed. Sign in when you want cloud sync and server-side Gemini AI analysis.
          </span>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] cursor-pointer whitespace-nowrap self-start sm:self-auto"
            >
              Sign In for AI &amp; Sync
            </button>
          )}
        </div>
      )}

      {workspaceMode === 'cloud' && serverHealth && !serverHealth.aiConfigured && (
        <div className="flex items-start gap-2.5 p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Gemini AI key is not yet configured on the server. You can still paste meeting notes, enter structured notes manually, and save meetings—or configure <span className="font-mono">GEMINI_API_KEY</span> in your server environment variables to enable AI analysis.
          </span>
        </div>
      )}

      {/* Meeting Templates */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Quick templates</h2>
          <span className="text-xs text-slate-400">Optional starting structure</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {MEETING_TEMPLATES.map((tpl) => {
            const active = selectedTemplateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplate(tpl)}
                className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F3F0FC] border-[#5B42C6] text-[#0F172A]'
                    : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <p className="text-xs font-semibold truncate">{tpl.name}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{tpl.shortHint}</p>
              </button>
            );
          })}
        </div>
      </section>

      {uiError && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span className="break-words">{uiError}</span>
        </div>
      )}

      {aiError && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">AI analysis failed (Meeting NOT marked as Saved)</p>
            <p>{aiError}</p>
          </div>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Meeting Metadata */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#0F172A]">Meeting details</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="mtg-title" className="block text-xs font-medium text-slate-700 mb-1">
              Meeting title *
            </label>
            <input
              id="mtg-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Spring Club Event Planning"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            />
          </div>

          <div>
            <label htmlFor="mtg-datetime" className="block text-xs font-medium text-slate-700 mb-1">
              Date and time
            </label>
            <input
              id="mtg-datetime"
              type="datetime-local"
              value={dateTime}
              onChange={(e) => setDateTime(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            />
          </div>

          <div>
            <label htmlFor="mtg-category" className="block text-xs font-medium text-slate-700 mb-1">
              Category
            </label>
            <select
              id="mtg-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as MeetingCategory)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            >
              {MEETING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mtg-participants" className="block text-xs font-medium text-slate-700 mb-1">
              Participants (comma-separated)
            </label>
            <input
              id="mtg-participants"
              type="text"
              value={participantsText}
              onChange={(e) => setParticipantsText(e.target.value)}
              placeholder="e.g., Maya Patel, Jordan Lee, Chris Kim"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mtg-desc" className="block text-xs font-medium text-slate-700 mb-1">
              Meeting description (optional)
            </label>
            <textarea
              id="mtg-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief goal or agenda of the meeting..."
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            />
          </div>
        </div>
      </section>

      {/* Text Notes & Transcript Editor */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Meeting notes or transcript</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste raw meeting notes, minutes, chat logs, or a full text transcript.
            </p>
          </div>
          {transcript.trim() && (
            <button
              type="button"
              onClick={() => setTranscript('')}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer whitespace-nowrap"
            >
              Clear text
            </button>
          )}
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label htmlFor="mtg-transcript" className="sr-only">
              Meeting notes or transcript
            </label>
            <textarea
              id="mtg-transcript"
              rows={12}
              value={transcript}
              onChange={(e) => {
                setTranscript(e.target.value);
                if (sourceType === 'manual') setSourceType('paste');
              }}
              placeholder="Paste your meeting notes or full transcript here (include speaker names, decisions, and dates if available)..."
              className="w-full px-3.5 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
            />
            <div className="flex items-center justify-between text-xs text-slate-400 mt-2 font-mono tabular-nums">
              <span>{transcript.length.toLocaleString()} / 120,000 characters</span>
              <span>{transcript.trim() ? transcript.trim().split(/\s+/).length : 0} words</span>
            </div>
          </div>

          {/* Action bar to analyze with AI or write structured notes manually */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={status === 'Processing'}
                onClick={openConsent}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {status === 'Processing' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {status === 'Processing' ? 'Analyzing Notes...' : 'Analyze with Gemini AI'}
              </button>

              {!hasGeneratedNotes && (
                <button
                  type="button"
                  onClick={() => {
                    setHasGeneratedNotes(true);
                    setSourceType(transcript.trim() ? 'paste' : 'manual');
                  }}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Write Notes Manually
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={saving || status === 'Processing'}
              onClick={() => handleSave('Draft')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              Save as Draft
            </button>
          </div>
        </div>
      </section>

      {/* Review and Approval Workspace */}
      {hasGeneratedNotes && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
            <div>
              <h2 className="text-lg font-bold text-[#0F172A]">Review Before Saving</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Verify summaries, decisions, responsible people, and deadlines. Nothing is saved as confirmed knowledge until you approve it.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Saved')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {saving ? 'Saving...' : 'Approve & Save Meeting'}
            </button>
          </div>

          <MeetingReviewEditor notes={notes} onChange={setNotes} />

          <div className="flex items-center justify-end gap-3 pt-2 pb-6">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Draft')}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave('Saved')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              Approve &amp; Save Meeting
            </button>
          </div>
        </section>
      )}

      <AiConsentModal
        open={consentModalOpen}
        purpose="summarize"
        dataPreview={`${title || 'Untitled Meeting'} · ${transcript.slice(0, 180)}${transcript.length > 180 ? '...' : ''}`}
        onAccept={handleConsentAccepted}
        onDecline={handleConsentDeclined}
      />
    </div>
  );
}

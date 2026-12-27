import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileAudio,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Upload,
} from 'lucide-react';
import type {
  MeetingCategory,
  MeetingRecord,
  MeetingSourceType,
  MeetingStatus,
  ServerHealth,
} from '../types';
import {
  formatDuration,
  generateSafeId,
  MEETING_CATEGORIES,
  toLocalDateTimeInput,
} from '../lib/validation';
import { requestAudioTranscription, requestMeetingSummary } from '../lib/aiClient';
import { saveMeetingWithActionItems } from '../lib/firestoreService';
import { AiConsentModal } from '../components/AiConsentModal';
import {
  MeetingReviewEditor,
  type EditableMeetingNotes,
} from '../components/MeetingReviewEditor';

interface CapturePageProps {
  uid: string;
  emailVerified: boolean;
  serverHealth: ServerHealth | null;
  onSaved: (meetingId: string) => void;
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
  recordingDurationSec: number;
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

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio data.'));
    reader.readAsDataURL(blob);
  });
}

export function CapturePage({ uid, emailVerified, serverHealth, onSaved }: CapturePageProps) {
  const storageKey = `smartrecap_draft_${uid}`;

  const [meetingId, setMeetingId] = useState<string>(() => generateSafeId('mtg'));
  const [title, setTitle] = useState('');
  const [dateTime, setDateTime] = useState(() => toLocalDateTimeInput());
  const [participantsText, setParticipantsText] = useState('');
  const [category, setCategory] = useState<MeetingCategory>('Team Sync');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [sourceType, setSourceType] = useState<MeetingSourceType>('paste');
  const [inputMode, setInputMode] = useState<'paste' | 'record' | 'upload'>('paste');

  const [status, setStatus] = useState<MeetingStatus>('Draft');
  const [aiError, setAiError] = useState('');
  const [uiError, setUiError] = useState('');
  const [notice, setNotice] = useState('');
  const [recoveredBanner, setRecoveredBanner] = useState(false);

  const [aiConsentGranted, setAiConsentGranted] = useState(false);
  const [aiConsentAt, setAiConsentAt] = useState('');
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [consentPurpose, setConsentPurpose] = useState<'summarize' | 'transcribe'>('summarize');

  const [notes, setNotes] = useState<EditableMeetingNotes>(EMPTY_NOTES);
  const [hasGeneratedNotes, setHasGeneratedNotes] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  // Real microphone recording state
  const [recState, setRecState] = useState<'idle' | 'recording' | 'paused' | 'stopped'>('idle');
  const [recSeconds, setRecSeconds] = useState(0);
  const [recError, setRecError] = useState('');
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioMime, setAudioMime] = useState<string>('audio/webm');
  const [uploadedFileName, setUploadedFileName] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const recorderSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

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
        setSourceType(parsed.sourceType || 'paste');
        setRecSeconds(parsed.recordingDurationSec || 0);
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

  // Persist draft locally whenever key fields change (crash/refresh recovery)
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
      recordingDurationSec: recSeconds,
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
    recSeconds,
    status,
    aiError,
    notes,
    hasGeneratedNotes,
  ]);

  // Clean up audio stream/object URL on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const startTimer = () => {
    stopTimer();
    timerRef.current = window.setInterval(() => {
      setRecSeconds((s) => s + 1);
    }, 1000);
  };

  const startRecording = async () => {
    setRecError('');
    setUiError('');
    if (!recorderSupported) {
      setRecError(
        'Audio recording is not supported in this browser. Please paste a transcript or upload an audio file instead.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const chosenMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        setAudioBlob(blob);
        setAudioMime(mime);
        setAudioUrl(URL.createObjectURL(blob));
        setSourceType('recording');
        setRecState('stopped');
        stopTimer();
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      };

      mediaRecorderRef.current = recorder;
      setRecSeconds(0);
      recorder.start(1000);
      setRecState('recording');
      startTimer();
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setRecError(
          'Microphone permission was denied. Enable microphone access in your browser settings, or paste a transcript / upload audio.'
        );
      } else if (name === 'NotFoundError') {
        setRecError('No microphone device was detected. Connect a microphone or paste a transcript instead.');
      } else {
        setRecError(`Unable to start recording: ${err instanceof Error ? err.message : String(err)}`);
      }
      setRecState('idle');
    }
  };

  const pauseRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === 'recording' && typeof rec.pause === 'function') {
      rec.pause();
      stopTimer();
      setRecState('paused');
    }
  };

  const resumeRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state === 'paused' && typeof rec.resume === 'function') {
      rec.resume();
      startTimer();
      setRecState('recording');
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleFileUpload = (file: File | undefined) => {
    setRecError('');
    setUiError('');
    if (!file) return;
    if (file.size > 13 * 1024 * 1024) {
      setRecError('Audio file exceeds the 13 MB upload limit. Please compress or split it, or paste a transcript.');
      return;
    }
    const allowedExt = /\.(mp3|wav|webm|m4a|mp4|ogg|flac)$/i;
    if (!file.type.startsWith('audio/') && !allowedExt.test(file.name)) {
      setRecError('Unsupported file type. Please choose an MP3, WAV, WebM, M4A, OGG, or FLAC audio file.');
      return;
    }
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioBlob(file);
    setAudioMime(file.type || 'audio/mp3');
    setAudioUrl(URL.createObjectURL(file));
    setUploadedFileName(file.name);
    setSourceType('upload');
    setRecState('stopped');
  };

  const handleClearDraft = () => {
    localStorage.removeItem(storageKey);
    setMeetingId(generateSafeId('mtg'));
    setTitle('');
    setDateTime(toLocalDateTimeInput());
    setParticipantsText('');
    setCategory('Team Sync');
    setDescription('');
    setTranscript('');
    setSourceType('paste');
    setStatus('Draft');
    setAiError('');
    setUiError('');
    setNotice('');
    setNotes(EMPTY_NOTES);
    setHasGeneratedNotes(false);
    setRecoveredBanner(false);
    setRecSeconds(0);
    setAudioBlob(null);
    setUploadedFileName('');
    setRecState('idle');
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl('');
    }
  };

  const parseParticipants = (): string[] =>
    participantsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);

  const openConsent = (purpose: 'summarize' | 'transcribe') => {
    setUiError('');
    setNotice('');
    if (purpose === 'transcribe') {
      if (!audioBlob) {
        setRecError('Record or upload an audio clip first.');
        return;
      }
    } else {
      if (transcript.trim().length < 10) {
        setUiError('Please enter or transcribe at least 10 characters of meeting transcript before generating notes.');
        return;
      }
    }
    setConsentPurpose(purpose);
    setConsentModalOpen(true);
  };

  const handleConsentDeclined = () => {
    setConsentModalOpen(false);
    setNotice(
      consentPurpose === 'transcribe'
        ? 'Audio transcription cancelled. No audio was sent to Gemini AI.'
        : 'AI processing cancelled because consent was declined. Your draft stays safely untouched—you can edit notes manually or approve consent anytime.'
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

    if (consentPurpose === 'transcribe') {
      if (!audioBlob) return;
      setTranscribing(true);
      setStatus('Processing');
      try {
        const base64 = await blobToBase64(audioBlob);
        const result = await requestAudioTranscription({
          audioBase64: base64,
          mimeType: audioMime,
          consentAccepted: true,
        });
        setTranscript(result.transcript);
        setInputMode('paste');
        setStatus('Draft');
        setNotice('Audio transcribed successfully. Review the transcript and click Generate AI Notes when ready.');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Transcription failed.';
        setAiError(msg);
        setStatus('Failed');
      } finally {
        setTranscribing(false);
      }
      return;
    }

    // Summarize transcript with Gemini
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
        'AI notes generated. Review every section below, make any edits needed, then click Approve & Save Meeting.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI summary generation failed.';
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
    if (!emailVerified) {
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
        sourceType,
        recordingDurationSec: recSeconds,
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
      await saveMeetingWithActionItems(uid, record, cleanTasks, []);
      localStorage.removeItem(storageKey);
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
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Capture Meeting</h1>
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
            <span>Drafts auto-save locally for refresh recovery</span>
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

      {serverHealth && !serverHealth.aiConfigured && (
        <div className="flex items-start gap-2.5 p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Gemini AI key is not yet configured on the server. You can still record audio, paste transcripts, enter structured notes manually, and save meetings—or configure <span className="font-mono">GEMINI_API_KEY</span> in Settings &gt; Secrets to enable AI extraction.
          </span>
        </div>
      )}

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
            <p className="font-semibold">AI processing failed (Meeting NOT marked as Saved)</p>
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
              placeholder="e.g., Q1 Product Launch Planning"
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
              Optional description or context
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

      {/* Capture Source Workspace */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Capture input</h2>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {[
              { id: 'paste' as const, label: 'Paste Transcript' },
              { id: 'record' as const, label: 'Record Audio' },
              { id: 'upload' as const, label: 'Upload Audio' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInputMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === tab.id
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {inputMode === 'paste' && (
            <div>
              <label htmlFor="mtg-transcript" className="block text-xs font-medium text-slate-700 mb-1.5">
                Meeting transcript
              </label>
              <textarea
                id="mtg-transcript"
                rows={10}
                value={transcript}
                onChange={(e) => {
                  setTranscript(e.target.value);
                  if (sourceType === 'manual') setSourceType('paste');
                }}
                placeholder="Paste your meeting transcript here (including speaker labels if available)..."
                className="w-full px-3.5 py-3 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
              />
              <div className="flex items-center justify-between text-xs text-slate-400 mt-2 font-mono tabular-nums">
                <span>{transcript.length.toLocaleString()} / 120,000 characters</span>
                <span>{transcript.trim() ? transcript.trim().split(/\s+/).length : 0} words</span>
              </div>
            </div>
          )}

          {inputMode === 'record' && (
            <div className="space-y-4">
              {!recorderSupported && (
                <div className="flex items-start gap-2.5 p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Your browser does not support MediaRecorder audio capture. Switch to Paste Transcript or Upload Audio.
                  </span>
                </div>
              )}

              {recError && (
                <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{recError}</span>
                </div>
              )}

              <div className="border border-slate-200 rounded-xl p-6 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                    <Mic
                      className={`w-4 h-4 ${
                        recState === 'recording' ? 'text-red-600' : 'text-slate-600'
                      }`}
                    />
                    <span>
                      {recState === 'idle' && 'Ready to record'}
                      {recState === 'recording' && 'Recording microphone audio'}
                      {recState === 'paused' && 'Recording paused'}
                      {recState === 'stopped' && 'Recording complete'}
                    </span>
                  </div>
                  <p className="font-mono text-2xl font-medium text-[#0F172A] mt-2 tabular-nums">
                    {formatDuration(recSeconds)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {(recState === 'idle' || recState === 'stopped') && (
                    <button
                      type="button"
                      onClick={startRecording}
                      disabled={!recorderSupported}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <Mic className="w-4 h-4" />
                      {recState === 'stopped' ? 'Record Again' : 'Start Recording'}
                    </button>
                  )}

                  {recState === 'recording' && (
                    <button
                      type="button"
                      onClick={pauseRecording}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      <Pause className="w-4 h-4" />
                      Pause
                    </button>
                  )}

                  {recState === 'paused' && (
                    <button
                      type="button"
                      onClick={resumeRecording}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-4 h-4" />
                      Resume
                    </button>
                  )}

                  {(recState === 'recording' || recState === 'paused') && (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer whitespace-nowrap"
                    >
                      <Square className="w-4 h-4" />
                      Stop
                    </button>
                  )}
                </div>
              </div>

              {audioUrl && sourceType === 'recording' && (
                <div className="space-y-3 pt-2">
                  <audio controls src={audioUrl} className="w-full" />
                  <button
                    type="button"
                    disabled={transcribing}
                    onClick={() => openConsent('transcribe')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {transcribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileAudio className="w-4 h-4" />
                    )}
                    {transcribing ? 'Transcribing audio...' : 'Transcribe Recording with Gemini AI'}
                  </button>
                </div>
              )}
            </div>
          )}

          {inputMode === 'upload' && (
            <div className="space-y-4">
              {recError && (
                <div className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{recError}</span>
                </div>
              )}

              <label className="block border border-dashed border-slate-300 rounded-xl p-8 text-center bg-slate-50/60 hover:bg-slate-50 transition-colors cursor-pointer">
                <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-[#0F172A]">
                  {uploadedFileName || 'Click to choose an audio file'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Supported: MP3, WAV, WebM, M4A, OGG, FLAC (max 13 MB)
                </p>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.webm,.m4a,.mp4,.ogg,.flac"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0])}
                />
              </label>

              {audioUrl && sourceType === 'upload' && (
                <div className="space-y-3 pt-1">
                  <audio controls src={audioUrl} className="w-full" />
                  <button
                    type="button"
                    disabled={transcribing}
                    onClick={() => openConsent('transcribe')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {transcribing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileAudio className="w-4 h-4" />
                    )}
                    {transcribing ? 'Transcribing audio...' : 'Transcribe Uploaded Audio with Gemini AI'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Action bar to generate AI summary or toggle manual notes */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={status === 'Processing' || transcribing}
                onClick={() => openConsent('summarize')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {status === 'Processing' && !transcribing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {status === 'Processing' && !transcribing ? 'Analyzing Transcript...' : 'Generate AI Notes'}
              </button>

              {!hasGeneratedNotes && (
                <button
                  type="button"
                  onClick={() => {
                    setHasGeneratedNotes(true);
                    setSourceType(transcript.trim() ? sourceType : 'manual');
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
              <h2 className="text-lg font-bold text-[#0F172A]">Review and Approve Meeting Record</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Verify summaries, decisions, owners, and deadlines before saving to your permanent meeting memory.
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
        purpose={consentPurpose}
        dataPreview={
          consentPurpose === 'transcribe'
            ? `Audio file (${audioMime}, ${audioBlob ? Math.round(audioBlob.size / 1024) : 0} KB)`
            : `${title || 'Untitled Meeting'} · ${transcript.slice(0, 180)}${transcript.length > 180 ? '...' : ''}`
        }
        onAccept={handleConsentAccepted}
        onDecline={handleConsentDeclined}
      />
    </div>
  );
}

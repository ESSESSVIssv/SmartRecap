import { ShieldCheck, X } from 'lucide-react';

interface AiConsentModalProps {
  open: boolean;
  purpose: 'summarize' | 'transcribe' | 'memory-search';
  dataPreview: string;
  onAccept: () => void;
  onDecline: () => void;
}

const COPY_BY_PURPOSE = {
  summarize: {
    title: 'Consent to send transcript to Gemini AI',
    whatIsSent: 'Your meeting title, date, category, listed participants, optional description, and the transcript text.',
    whySent:
      'To extract an editable structured summary, discussion points, confirmed vs. proposed decisions, action items, owners, deadlines, risks, and unresolved questions strictly from what you supplied.',
    actionLabel: 'Agree and Generate Notes',
  },
  transcribe: {
    title: 'Consent to transcribe audio with Gemini AI',
    whatIsSent: 'The audio clip you recorded or uploaded (sent securely to our server and forwarded to Gemini transcription).',
    whySent: 'To convert your meeting recording into an editable verbatim transcript before summary generation.',
    actionLabel: 'Agree and Transcribe Audio',
  },
  'memory-search': {
    title: 'Consent to search your meeting records with Gemini AI',
    whatIsSent:
      'Your question along with summaries, decisions, action items, unresolved questions, risks, and transcript excerpts from your saved meetings.',
    whySent:
      'To answer your natural-language question strictly from your stored meeting history with citations to meeting titles and dates.',
    actionLabel: 'Agree and Search Memory',
  },
};

export function AiConsentModal({
  open,
  purpose,
  dataPreview,
  onAccept,
  onDecline,
}: AiConsentModalProps) {
  if (!open) return null;
  const copy = COPY_BY_PURPOSE[purpose];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consent-title"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#5B42C6] shrink-0" />
            <h2 id="ai-consent-title" className="text-base font-semibold text-slate-900">
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onDecline}
            aria-label="Close consent dialog"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-4 text-sm text-slate-600 leading-relaxed">
          <div>
            <p className="font-medium text-slate-900 mb-1">What will be sent</p>
            <p>{copy.whatIsSent}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900 mb-1">Why it is processed</p>
            <p>{copy.whySent}</p>
          </div>
          <div>
            <p className="font-medium text-slate-900 mb-1">Retention and privacy</p>
            <p>
              Requests run through SmartRecap&apos;s server with stateless processing (<span className="font-mono text-xs text-slate-700">store: false</span>), so inputs are not retained by SmartRecap&apos;s AI session layer. Your saved meeting records stay in your private Firebase Firestore account. Nothing is saved until you review and approve it.
            </p>
          </div>
          {dataPreview && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
              <p className="text-xs font-medium text-slate-500 mb-1">Preview of data leaving your device</p>
              <p className="text-xs text-slate-700 font-mono line-clamp-3 break-words">{dataPreview}</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-slate-50 border-t border-slate-200">
          <button
            type="button"
            onClick={onDecline}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={onAccept}
            className="px-4 py-2 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] transition-colors cursor-pointer whitespace-nowrap"
          >
            {copy.actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

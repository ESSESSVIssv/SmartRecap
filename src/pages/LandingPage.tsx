import { useState } from 'react';
import { ArrowRight, CheckSquare, FileText, FolderOpen, Search, Shield } from 'lucide-react';

interface LandingPageProps {
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onEnterLocal: () => void;
}

const HERO_IMAGE = '/src/assets/images/hero_meeting_memory_1798394673976.jpg';
const WORKSPACE_IMAGE = '/src/assets/images/workspace_desk_editorial_1798394674142.jpg';
const PRIVACY_IMAGE = '/src/assets/images/privacy_vault_editorial_1798394674334.jpg';

export function LandingPage({ onOpenAuth, onEnterLocal }: LandingPageProps) {
  const [heroBroken, setHeroBroken] = useState(false);
  const [workspaceBroken, setWorkspaceBroken] = useState(false);
  const [privacyBroken, setPrivacyBroken] = useState(false);

  return (
    <div className="min-h-screen bg-[#FAF9F7] text-[#0F172A]">
      {/* Top Bar Contract: Brand wordmark — 4 concise links — 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            SmartRecap
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              How it works
            </a>
            <a href="#features" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#memory" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Memory
            </a>
            <a href="#privacy" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Privacy
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('signup')}
            className="px-4 py-2 text-sm font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Get Started
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-sm font-medium text-[#5B42C6] mb-4">
                Your meetings. Your decisions. Your memory.
              </p>
              <h1
                className="font-display font-bold tracking-tight text-[#0F172A] leading-[1.08] mb-6"
                style={{ fontSize: 'clamp(2.35rem, 4.1vw, 3.6rem)' }}
              >
                Turn every conversation into a searchable record of decisions.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-xl mb-8">
                SmartRecap turns pasted meeting notes and transcripts into a structured, searchable memory of decisions, owners, and deadlines—with explicit AI consent before analysis and review before anything is saved.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onEnterLocal}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Open Local Workspace
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signin')}
                  className="px-6 py-3 text-sm font-medium text-[#0F172A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Sign In for Cloud Sync
                </button>
              </div>
              <p className="text-xs text-slate-500 mt-3">
                Local Workspace works instantly in this browser with no account required.
              </p>

              <div className="mt-10 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span>Startup teams</span>
                <span aria-hidden="true">·</span>
                <span>Project managers</span>
                <span aria-hidden="true">·</span>
                <span>Students &amp; clubs</span>
                <span aria-hidden="true">·</span>
                <span>Independent consultants</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative w-full h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {!heroBroken ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Sunlit modern meeting room with oak table and linen notebook"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroBroken(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-10 bg-slate-900 text-white text-center">
                    <FileText className="w-10 h-10 text-slate-300 mb-3" />
                    <p className="text-lg font-semibold">Structured Meeting Memory</p>
                    <p className="text-sm text-slate-300 mt-1">Decisions, owners, deadlines, and evidence quotes.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* How it works — clean editorial numbering */}
        <section id="how-it-works" className="border-t border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="max-w-2xl mb-14">
              <p className="text-xs font-medium text-slate-500 mb-2">Workflow</p>
              <h2 className="text-3xl font-bold tracking-tight text-[#0F172A]">
                How SmartRecap preserves what was actually agreed upon
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                {
                  num: '01.',
                  title: 'Paste notes or transcript',
                  body: 'Create a meeting with title, date, participants, and category, then paste raw notes, minutes, or a text transcript. Drafts auto-save in this browser if you refresh.',
                },
                {
                  num: '02.',
                  title: 'Review AI consent',
                  body: 'Before any meeting text is processed by Gemini AI, a clear consent screen explains exactly what leaves your device and why.',
                },
                {
                  num: '03.',
                  title: 'Edit and approve',
                  body: 'SmartRecap extracts 10 structured sections without inventing facts. Edit summaries, separate confirmed decisions from suggestions, and approve before saving.',
                },
                {
                  num: '04.',
                  title: 'Recall and track',
                  body: 'Search titles, transcripts, decisions, and tasks across your private archive—or ask natural-language questions grounded strictly in saved records.',
                },
              ].map((step) => (
                <div key={step.num} className="pt-6 border-t border-slate-200">
                  <span className="font-mono text-sm text-[#5B42C6] tabular-nums">{step.num}</span>
                  <h3 className="text-lg font-semibold text-[#0F172A] mt-3 mb-2">{step.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features — asymmetric bento split */}
        <section id="features" className="border-t border-slate-200 bg-[#FAF9F7]">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-5 flex flex-col">
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[4/3] lg:h-full">
                  {!workspaceBroken ? (
                    <img
                      src={WORKSPACE_IMAGE}
                      alt="Minimalist desk with dark navy notebook and laptop for structured meeting notes"
                      referrerPolicy="no-referrer"
                      onError={() => setWorkspaceBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-slate-100 text-slate-700">
                      <FileText className="w-8 h-8 mb-2" />
                      <p className="text-sm font-medium">Text-first notes &amp; review</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 sm:col-span-2">
                  <div className="flex items-center gap-2.5 text-[#0F172A] mb-2">
                    <FileText className="w-4 h-4 text-[#5B42C6]" />
                    <h3 className="text-base font-semibold">Ten-section structured intelligence</h3>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Every processed transcript produces an executive summary, detailed narrative, key discussion points, confirmed vs. proposed decisions, action items, responsible owners, deadlines, unresolved questions, risks and blockers, and follow-ups—writing &ldquo;Not specified&rdquo; wherever facts are missing.
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2.5 text-[#0F172A] mb-2">
                    <FolderOpen className="w-4 h-4 text-[#5B42C6]" />
                    <h3 className="text-base font-semibold">Searchable meeting archive</h3>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Filter saved meetings by category, date, participant, or status—and search across titles, notes, decisions, unresolved questions, and tasks.
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex items-center gap-2.5 text-[#0F172A] mb-2">
                    <CheckSquare className="w-4 h-4 text-[#5B42C6]" />
                    <h3 className="text-base font-semibold">Action item tracking</h3>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Move commitments across Pending, In Progress, and Completed. Overdue items are calculated directly from real deadlines.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Memory Search showcase */}
        <section id="memory" className="border-t border-slate-200 bg-[#0F172A] text-white">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-6">
                <p className="text-xs font-medium text-indigo-300 mb-3">Grounded Memory Search</p>
                <h2 className="text-3xl font-bold tracking-tight mb-4">
                  Ask what was decided instead of skimming old notes.
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed mb-6">
                  Every answer cites the exact meeting title and date from your stored records. If a topic does not appear in your archive, SmartRecap tells you plainly instead of guessing.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#0F172A] bg-white rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Start Building Your Memory
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="lg:col-span-6 bg-[#1E293B] border border-slate-700 rounded-xl p-6 space-y-3">
                <div className="flex items-center gap-2.5 text-slate-300 text-xs pb-3 border-b border-slate-700">
                  <Search className="w-4 h-4 text-indigo-300" />
                  <span>Example questions you can ask once your meetings are saved</span>
                </div>
                {[
                  'What did we decide about the project?',
                  'Who was responsible for the presentation?',
                  'What tasks are still pending?',
                  'What did we discuss in our previous meeting?',
                  'Which deadlines are approaching?',
                ].map((q) => (
                  <div
                    key={q}
                    className="py-2.5 border-b border-slate-700/70 last:border-b-0 text-sm text-slate-100"
                  >
                    {q}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Privacy section */}
        <section id="privacy" className="border-t border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div className="flex items-center gap-2 text-[#5B42C6] text-xs font-medium">
                  <Shield className="w-4 h-4" />
                  <span>Privacy &amp; Data Ownership</span>
                </div>
                <h2 className="text-3xl font-bold tracking-tight text-[#0F172A]">
                  Explicit consent, strict account isolation, and full portability.
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                  SmartRecap supports both a zero-login Local Browser Workspace (stored in <span className="font-mono">localStorage</span>) and private Firebase Firestore cloud sync scoped strictly to your signed-in account. Unsaved drafts stay in your browser for refresh recovery. Server-side Gemini AI calls only run after you accept the consent screen and request stateless processing so inputs are not retained by the AI session layer.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4">
                  <div className="pt-4 border-t border-slate-200">
                    <h3 className="text-sm font-semibold text-[#0F172A] mb-1">Per-user isolation</h3>
                    <p className="text-sm text-slate-600">
                      Firestore security rules enforce that only your verified account ID can read or modify your records.
                    </p>
                  </div>
                  <div className="pt-4 border-t border-slate-200">
                    <h3 className="text-sm font-semibold text-[#0F172A] mb-1">Export or erase anytime</h3>
                    <p className="text-sm text-slate-600">
                      Download Markdown summaries, CSV action items, or full JSON backups—and permanently delete meetings or account data whenever you choose.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-square">
                  {!privacyBroken ? (
                    <img
                      src={PRIVACY_IMAGE}
                      alt="Minimalist frosted glass and navy slate still life symbolizing privacy"
                      referrerPolicy="no-referrer"
                      onError={() => setPrivacyBroken(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-slate-100 text-slate-700">
                      <Shield className="w-8 h-8 mb-2" />
                      <p className="text-sm font-medium">Private account isolation</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-[#FAF9F7]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display font-semibold text-[#0F172A]">SmartRecap</span>
            <span aria-hidden="true">·</span>
            <span>Your meetings. Your decisions. Your memory.</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#how-it-works" className="hover:text-[#0F172A] transition-colors">How it works</a>
            <a href="#privacy" className="hover:text-[#0F172A] transition-colors">Privacy</a>
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

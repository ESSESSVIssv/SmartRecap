import { Plus, Trash2 } from 'lucide-react';
import type {
  ActionItemDraft,
  ActionPriority,
  ActionStatus,
  DecisionStatus,
  MeetingDecision,
} from '../types';
import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  DECISION_STATUSES,
  generateSafeId,
} from '../lib/validation';

export interface EditableMeetingNotes {
  executiveSummary: string;
  detailedSummary: string;
  keyDiscussionPoints: string[];
  decisions: MeetingDecision[];
  actionItems: ActionItemDraft[];
  unresolvedQuestions: string[];
  risksAndBlockers: string[];
  importantFollowUps: string[];
}

interface MeetingReviewEditorProps {
  notes: EditableMeetingNotes;
  onChange: (next: EditableMeetingNotes) => void;
  readOnly?: boolean;
}

function EditableStringList({
  label,
  hint,
  items,
  placeholder,
  onChange,
  readOnly,
}: {
  label: string;
  hint: string;
  items: string[];
  placeholder: string;
  onChange: (next: string[]) => void;
  readOnly?: boolean;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A]">{label}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={() => onChange([...items, ''])}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add item
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-xs text-slate-400 italic py-1">Not specified</p>
      ) : (
        <div className="space-y-2">
          {items.map((val, idx) => (
            <div key={idx} className="flex items-start gap-2">
              {readOnly ? (
                <p className="text-sm text-slate-700 leading-relaxed py-1">• {val || 'Not specified'}</p>
              ) : (
                <>
                  <input
                    type="text"
                    value={val}
                    placeholder={placeholder}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = e.target.value;
                      onChange(next);
                    }}
                    className="flex-1 px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                  />
                  <button
                    type="button"
                    aria-label="Remove item"
                    onClick={() => onChange(items.filter((_, i) => i !== idx))}
                    className="p-2 text-slate-400 hover:text-red-600 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MeetingReviewEditor({ notes, onChange, readOnly = false }: MeetingReviewEditorProps) {
  const updateDecision = (id: string, patch: Partial<MeetingDecision>) => {
    onChange({
      ...notes,
      decisions: notes.decisions.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    });
  };

  const updateActionItem = (id: string, patch: Partial<ActionItemDraft>) => {
    onChange({
      ...notes,
      actionItems: notes.actionItems.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    });
  };

  return (
    <div className="space-y-5">
      {/* 1. Executive Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <label className="block text-sm font-semibold text-[#0F172A] mb-1">
          1. Executive Summary
        </label>
        <p className="text-xs text-slate-500 mb-3">
          Concise overview grounded strictly in the transcript.
        </p>
        {readOnly ? (
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
            {notes.executiveSummary || 'Not specified'}
          </p>
        ) : (
          <textarea
            rows={3}
            value={notes.executiveSummary}
            onChange={(e) => onChange({ ...notes, executiveSummary: e.target.value })}
            placeholder="Not specified"
            className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
          />
        )}
      </div>

      {/* 2. Detailed Meeting Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <label className="block text-sm font-semibold text-[#0F172A] mb-1">
          2. Detailed Meeting Summary
        </label>
        <p className="text-xs text-slate-500 mb-3">
          Complete breakdown of context, discussion, and outcomes.
        </p>
        {readOnly ? (
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
            {notes.detailedSummary || 'Not specified'}
          </p>
        ) : (
          <textarea
            rows={6}
            value={notes.detailedSummary}
            onChange={(e) => onChange({ ...notes, detailedSummary: e.target.value })}
            placeholder="Not specified"
            className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
          />
        )}
      </div>

      {/* 3. Key Discussion Points */}
      <EditableStringList
        label="3. Key Discussion Points"
        hint="Core topics covered in the conversation."
        items={notes.keyDiscussionPoints}
        placeholder="Add a key discussion point..."
        onChange={(next) => onChange({ ...notes, keyDiscussionPoints: next })}
        readOnly={readOnly}
      />

      {/* 4. Decisions Made */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">4. Decisions Made</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Separate confirmed decisions from tentative suggestions or items needing confirmation.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...notes,
                  decisions: [
                    ...notes.decisions,
                    { id: generateSafeId('dec'), text: '', status: 'Needs Confirmation', rationale: 'Not specified' },
                  ],
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add decision
            </button>
          )}
        </div>

        {notes.decisions.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-1">Not specified</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {notes.decisions.map((d) => (
              <div key={d.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                {readOnly ? (
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs mb-1">
                      <span
                        className={
                          d.status === 'Confirmed'
                            ? 'text-emerald-700 font-semibold'
                            : d.status === 'Proposed'
                              ? 'text-[#5B42C6] font-semibold'
                              : 'text-amber-700 font-semibold'
                        }
                      >
                        {d.status}
                      </span>
                    </div>
                    <p className="text-sm text-[#0F172A] leading-relaxed">{d.text}</p>
                    {d.rationale && d.rationale !== 'Not specified' && (
                      <p className="text-xs text-slate-500 mt-1">Evidence / rationale: {d.rationale}</p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-start gap-2">
                      <input
                        type="text"
                        value={d.text}
                        placeholder="Describe the decision or proposal..."
                        onChange={(e) => updateDecision(d.id, { text: e.target.value })}
                        className="flex-1 px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                      />
                      <select
                        value={d.status}
                        onChange={(e) => updateDecision(d.id, { status: e.target.value as DecisionStatus })}
                        className="px-2.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                      >
                        {DECISION_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-label="Remove decision"
                        onClick={() =>
                          onChange({ ...notes, decisions: notes.decisions.filter((x) => x.id !== d.id) })
                        }
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={d.rationale}
                      placeholder="Rationale or evidence quote (or Not specified)"
                      onChange={(e) => updateDecision(d.id, { rationale: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5, 6, 7. Action Items, Responsible Person & Deadlines */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              5–7. Action Items, Responsible Person &amp; Deadlines
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Confirm owners and due dates before saving. Missing info should remain &ldquo;Not specified&rdquo;.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...notes,
                  actionItems: [
                    ...notes.actionItems,
                    {
                      id: generateSafeId('tsk'),
                      description: '',
                      assignee: 'Not specified',
                      deadline: 'Not specified',
                      priority: 'Not specified',
                      status: 'Pending',
                      evidenceQuote: '',
                    },
                  ],
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add task
            </button>
          )}
        </div>

        {notes.actionItems.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-1">Not specified</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {notes.actionItems.map((t) => (
              <div key={t.id} className="py-3 first:pt-0 last:pb-0 space-y-2.5">
                {readOnly ? (
                  <div>
                    <p className="text-sm font-medium text-[#0F172A]">{t.description}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1">
                      <span>Owner: {t.assignee || 'Not specified'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Deadline: {t.deadline || 'Not specified'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t.priority && t.priority !== 'Not specified'
                          ? `${t.priority} priority`
                          : 'Priority: Not specified'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{t.status}</span>
                    </div>
                    {t.evidenceQuote && (
                      <p className="text-xs text-slate-400 mt-1 italic">&ldquo;{t.evidenceQuote}&rdquo;</p>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      <input
                        type="text"
                        value={t.description}
                        placeholder="Describe the action item..."
                        onChange={(e) => updateActionItem(t.id, { description: e.target.value })}
                        className="flex-1 px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#5B42C6]/25 focus:border-[#5B42C6]"
                      />
                      <button
                        type="button"
                        aria-label="Remove action item"
                        onClick={() =>
                          onChange({
                            ...notes,
                            actionItems: notes.actionItems.filter((x) => x.id !== t.id),
                          })
                        }
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Owner</label>
                        <input
                          type="text"
                          value={t.assignee}
                          placeholder="Not specified"
                          onChange={(e) => updateActionItem(t.id, { assignee: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Deadline (YYYY-MM-DD)</label>
                        <input
                          type="text"
                          value={t.deadline}
                          placeholder="Not specified"
                          onChange={(e) => updateActionItem(t.id, { deadline: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Priority</label>
                        <select
                          value={t.priority}
                          onChange={(e) => updateActionItem(t.id, { priority: e.target.value as ActionPriority })}
                          className="w-full px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                        >
                          {ACTION_PRIORITIES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">Status</label>
                        <select
                          value={t.status}
                          onChange={(e) => updateActionItem(t.id, { status: e.target.value as ActionStatus })}
                          className="w-full px-2.5 py-1.5 text-xs text-slate-800 bg-white border border-slate-300 rounded-lg"
                        >
                          {ACTION_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Evidence quote (optional)</label>
                      <input
                        type="text"
                        value={t.evidenceQuote}
                        placeholder="Short verbatim quote supporting the task, owner, or deadline"
                        onChange={(e) => updateActionItem(t.id, { evidenceQuote: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
                      />
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 8, 9, 10 */}
      <EditableStringList
        label="8. Unresolved Questions"
        hint="Open questions or ambiguous points not finalized in the transcript."
        items={notes.unresolvedQuestions}
        placeholder="Add an unresolved question..."
        onChange={(next) => onChange({ ...notes, unresolvedQuestions: next })}
        readOnly={readOnly}
      />

      <EditableStringList
        label="9. Risks and Blockers"
        hint="Dependencies, delays, or constraints mentioned in the meeting."
        items={notes.risksAndBlockers}
        placeholder="Add a risk or blocker..."
        onChange={(next) => onChange({ ...notes, risksAndBlockers: next })}
        readOnly={readOnly}
      />

      <EditableStringList
        label="10. Important Follow-ups"
        hint="Next meetings, check-ins, or items to revisit."
        items={notes.importantFollowUps}
        placeholder="Add a follow-up item..."
        onChange={(next) => onChange({ ...notes, importantFollowUps: next })}
        readOnly={readOnly}
      />
    </div>
  );
}

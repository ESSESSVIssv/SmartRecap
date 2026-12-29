import { useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import type {
  ActionItemRecord,
  ActionPriority,
  ActionStatus,
  MeetingRecord,
} from '../types';
import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  formatShortDate,
  isOverdue,
} from '../lib/validation';

interface TasksPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  onCreateTask: (item: {
    meetingId: string;
    meetingTitle: string;
    meetingDate: string;
    description: string;
    assignee: string;
    deadline: string;
    priority: ActionPriority;
    status: ActionStatus;
  }) => Promise<void>;
  onUpdateTask: (
    itemId: string,
    updates: Partial<Pick<ActionItemRecord, 'description' | 'assignee' | 'deadline' | 'priority' | 'status' | 'evidenceQuote'>>
  ) => Promise<void>;
  onDeleteTask: (itemId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenMeeting: (meetingId: string) => void;
}

export function TasksPage({
  meetings,
  actionItems,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onRefresh,
  onOpenMeeting,
}: TasksPageProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | 'Overdue' | ActionStatus>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | ActionPriority>('All');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    description: '',
    assignee: '',
    deadline: '',
    priority: 'Not specified' as ActionPriority,
    status: 'Pending' as ActionStatus,
  });

  const [showAdd, setShowAdd] = useState(false);
  const [newTask, setNewTask] = useState({
    meetingId: meetings[0]?.id || '',
    description: '',
    assignee: 'Not specified',
    deadline: 'Not specified',
    priority: 'Not specified' as ActionPriority,
  });

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return actionItems.filter((t) => {
      if (statusFilter === 'Overdue') {
        if (!isOverdue(t.deadline, t.status)) return false;
      } else if (statusFilter !== 'All' && t.status !== statusFilter) {
        return false;
      }
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.description} ${t.assignee} ${t.meetingTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [actionItems, statusFilter, priorityFilter, search]);

  const overdueCount = useMemo(
    () => actionItems.filter((t) => isOverdue(t.deadline, t.status)).length,
    [actionItems]
  );

  const handleStatusChange = async (item: ActionItemRecord, nextStatus: ActionStatus) => {
    setBusyId(item.id);
    setError('');
    try {
      await onUpdateTask(item.id, { status: nextStatus });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (item: ActionItemRecord) => {
    setEditingId(item.id);
    setEditDraft({
      description: item.description,
      assignee: item.assignee,
      deadline: item.deadline,
      priority: item.priority,
      status: item.status,
    });
  };

  const saveEdit = async (itemId: string) => {
    if (!editDraft.description.trim()) {
      setError('Task description cannot be empty.');
      return;
    }
    setBusyId(itemId);
    setError('');
    try {
      await onUpdateTask(itemId, editDraft);
      setEditingId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save task edits.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (itemId: string) => {
    setBusyId(itemId);
    setError('');
    try {
      await onDeleteTask(itemId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete action item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const targetMeeting = meetings.find((m) => m.id === (newTask.meetingId || meetings[0]?.id));
    if (!targetMeeting) {
      setError('Save at least one meeting before adding an action item.');
      return;
    }
    if (!newTask.description.trim()) {
      setError('Please enter a task description.');
      return;
    }
    setBusyId('new');
    try {
      await onCreateTask({
        meetingId: targetMeeting.id,
        meetingTitle: targetMeeting.title,
        meetingDate: targetMeeting.dateTime,
        description: newTask.description.trim(),
        assignee: newTask.assignee.trim() || 'Not specified',
        deadline: newTask.deadline.trim() || 'Not specified',
        priority: newTask.priority,
        status: 'Pending',
      });
      setShowAdd(false);
      setNewTask({
        meetingId: targetMeeting.id,
        description: '',
        assignee: 'Not specified',
        deadline: 'Not specified',
        priority: 'Not specified',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create action item.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Action Items</h1>
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-1 font-mono tabular-nums">
            <span>{actionItems.length} total</span>
            <span aria-hidden="true">·</span>
            <span className={overdueCount > 0 ? 'text-red-700 font-medium' : ''}>
              {overdueCount} overdue
            </span>
          </div>
        </div>
        <button
          type="button"
          disabled={meetings.length === 0}
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Action Item
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {showAdd && meetings.length > 0 && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#0F172A]">New action item</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Task description *</label>
              <input
                type="text"
                value={newTask.description}
                onChange={(e) => setNewTask({ ...newTask, description: e.target.value })}
                placeholder="e.g., Share updated launch checklist"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Related meeting</label>
              <select
                value={newTask.meetingId || meetings[0]?.id}
                onChange={(e) => setNewTask({ ...newTask, meetingId: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {meetings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Owner</label>
              <input
                type="text"
                value={newTask.assignee}
                onChange={(e) => setNewTask({ ...newTask, assignee: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Deadline (YYYY-MM-DD)</label>
              <input
                type="text"
                value={newTask.deadline}
                onChange={(e) => setNewTask({ ...newTask, deadline: e.target.value })}
                placeholder="YYYY-MM-DD or Not specified"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
              <select
                value={newTask.priority}
                onChange={(e) => setNewTask({ ...newTask, priority: e.target.value as ActionPriority })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {ACTION_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'new'}
              className="px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] cursor-pointer"
            >
              {busyId === 'new' ? 'Adding...' : 'Save Action Item'}
            </button>
          </div>
        </form>
      )}

      {/* Filter toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tasks, owners, or meetings..."
          className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
        />
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'All' | 'Overdue' | ActionStatus)}
          className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
        >
          <option value="All">All statuses</option>
          <option value="Overdue">Overdue only</option>
          {ACTION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as 'All' | ActionPriority)}
          className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
        >
          <option value="All">All priorities</option>
          {ACTION_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {/* Tasks List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle2 className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-medium text-[#0F172A]">
              {actionItems.length === 0 ? 'No action items yet' : 'No matching action items'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {actionItems.length === 0
                ? 'Approved tasks from your meetings will show up here for tracking.'
                : 'Adjust your search or status filter to view more items.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((t) => {
              const overdue = isOverdue(t.deadline, t.status);
              const isEditing = editingId === t.id;
              return (
                <div key={t.id} className="p-5">
                  {isEditing ? (
                    <div className="space-y-3">
                      <input
                        type="text"
                        value={editDraft.description}
                        onChange={(e) => setEditDraft({ ...editDraft, description: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <input
                          type="text"
                          value={editDraft.assignee}
                          onChange={(e) => setEditDraft({ ...editDraft, assignee: e.target.value })}
                          placeholder="Owner"
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                        <input
                          type="text"
                          value={editDraft.deadline}
                          onChange={(e) => setEditDraft({ ...editDraft, deadline: e.target.value })}
                          placeholder="YYYY-MM-DD"
                          className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                        />
                        <select
                          value={editDraft.priority}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, priority: e.target.value as ActionPriority })
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {ACTION_PRIORITIES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        <select
                          value={editDraft.status}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, status: e.target.value as ActionStatus })
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {ACTION_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 text-xs text-slate-600 border border-slate-300 rounded-lg cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => saveEdit(t.id)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F172A] rounded-lg cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium ${
                            t.status === 'Completed'
                              ? 'line-through text-slate-400'
                              : 'text-[#0F172A]'
                          }`}
                        >
                          {t.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 mt-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenMeeting(t.meetingId)}
                            className="text-[#5B42C6] hover:underline cursor-pointer"
                          >
                            {t.meetingTitle}
                          </button>
                          <span aria-hidden="true">·</span>
                          <span>Owner: {t.assignee || 'Not specified'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={overdue ? 'text-red-700 font-semibold' : 'font-mono tabular-nums'}>
                            {overdue ? `Overdue (${formatShortDate(t.deadline)})` : formatShortDate(t.deadline)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {t.priority && t.priority !== 'Not specified'
                              ? `${t.priority} priority`
                              : 'Priority: Not specified'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label="Update task status"
                          disabled={busyId === t.id}
                          value={t.status}
                          onChange={(e) => handleStatusChange(t, e.target.value as ActionStatus)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg cursor-pointer"
                        >
                          {ACTION_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => startEdit(t)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          aria-label="Delete action item"
                          disabled={busyId === t.id}
                          onClick={() => handleDelete(t.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

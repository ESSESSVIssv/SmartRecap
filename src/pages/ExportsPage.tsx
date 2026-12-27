import { useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Upload } from 'lucide-react';
import type { ActionItemRecord, MeetingRecord, SmartRecapBackup } from '../types';
import {
  actionItemsToCsv,
  buildBackupPayload,
  meetingToMarkdown,
  slugifyFilename,
  triggerFileDownload,
} from '../lib/exportUtils';
import { formatShortDate, validateBackupJson } from '../lib/validation';

interface ExportsPageProps {
  meetings: MeetingRecord[];
  actionItems: ActionItemRecord[];
  onImportBackup: (backup: SmartRecapBackup) => Promise<{ importedMeetings: number; importedTasks: number }>;
  onImported: () => Promise<void>;
}

export function ExportsPage({ meetings, actionItems, onImportBackup, onImported }: ExportsPageProps) {
  const [selectedMeetingId, setSelectedMeetingId] = useState(meetings[0]?.id || '');
  const [pendingBackup, setPendingBackup] = useState<SmartRecapBackup | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeMeeting =
    meetings.find((m) => m.id === selectedMeetingId) || meetings[0] || null;

  const handleExportMeetingMd = () => {
    if (!activeMeeting) return;
    const linked = actionItems.filter((t) => t.meetingId === activeMeeting.id);
    const md = meetingToMarkdown(activeMeeting, linked);
    triggerFileDownload(
      `${slugifyFilename(activeMeeting.title)}.md`,
      md,
      'text/markdown;charset=utf-8'
    );
    setNotice(`Exported "${activeMeeting.title}" as Markdown.`);
  };

  const handleExportMeetingJson = () => {
    if (!activeMeeting) return;
    const linked = actionItems.filter((t) => t.meetingId === activeMeeting.id);
    const payload = buildBackupPayload([activeMeeting], linked);
    triggerFileDownload(
      `${slugifyFilename(activeMeeting.title)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    setNotice(`Exported "${activeMeeting.title}" as JSON.`);
  };

  const handleExportTasksCsv = () => {
    const csv = actionItemsToCsv(actionItems);
    triggerFileDownload('smartrecap-action-items.csv', csv, 'text/csv;charset=utf-8');
    setNotice(`Exported ${actionItems.length} action item(s) as CSV.`);
  };

  const handleExportFullBackup = () => {
    const backup = buildBackupPayload(meetings, actionItems);
    triggerFileDownload(
      `smartrecap-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
      'application/json;charset=utf-8'
    );
    setNotice(
      `Downloaded full JSON backup (${meetings.length} meetings, ${actionItems.length} action items).`
    );
  };

  const handleFileSelect = async (file: File | undefined) => {
    setError('');
    setNotice('');
    setPendingBackup(null);
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const check = validateBackupJson(parsed);
      if (!check.valid || !check.backup) {
        setError(check.error || 'Backup file failed validation.');
        return;
      }
      setPendingBackup(check.backup);
    } catch {
      setError('Selected file is not valid JSON. Existing records were not modified.');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingBackup) return;
    setImporting(true);
    setError('');
    setNotice('');
    try {
      const res = await onImportBackup(pendingBackup);
      setPendingBackup(null);
      await onImported();
      setNotice(
        `Imported ${res.importedMeetings} meeting(s) and ${res.importedTasks} action item(s) safely.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Reports &amp; Export</h1>
        <p className="text-sm text-slate-500 mt-1">
          Download individual records, export action item sheets, or back up and restore your SmartRecap archive.
        </p>
      </div>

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

      {/* Export single meeting */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[#0F172A]">Export a single meeting</h2>
        {meetings.length === 0 ? (
          <p className="text-xs text-slate-500">Save a meeting first to export it as Markdown or JSON.</p>
        ) : (
          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={activeMeeting?.id || ''}
              onChange={(e) => setSelectedMeetingId(e.target.value)}
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} · {formatShortDate(m.dateTime)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportMeetingMd}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Markdown
            </button>
            <button
              type="button"
              onClick={handleExportMeetingJson}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
          </div>
        )}
      </section>

      {/* Export action items & full backup */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Export all action items</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Download all {actionItems.length} action items with owners, deadlines, priorities, statuses, and meeting references as a spreadsheet-ready CSV file.
          </p>
          <button
            type="button"
            disabled={actionItems.length === 0}
            onClick={handleExportTasksCsv}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Complete JSON backup</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Download all {meetings.length} meetings and {actionItems.length} action items in a validated SmartRecap v1 backup file.
          </p>
          <button
            type="button"
            onClick={handleExportFullBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#5B42C6] rounded-lg hover:bg-[#4A33AC] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Backup JSON
          </button>
        </section>
      </div>

      {/* Import backup */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Import JSON backup</h2>
          <p className="text-xs text-slate-500 mt-1">
            Files are validated before any existing records are modified. Invalid backups are rejected safely.
          </p>
        </div>

        <label className="block border border-dashed border-slate-300 rounded-xl p-6 text-center bg-slate-50/70 hover:bg-slate-50 cursor-pointer">
          <Upload className="w-5 h-5 text-slate-400 mx-auto mb-2" />
          <p className="text-xs font-medium text-[#0F172A]">Choose a SmartRecap v1 JSON backup file</p>
          <input
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => handleFileSelect(e.target.files?.[0])}
          />
        </label>

        {pendingBackup && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-emerald-900">
              <p className="font-semibold">Backup validated successfully</p>
              <p className="mt-0.5">
                Ready to import {pendingBackup.meetings.length} meeting(s) and{' '}
                {pendingBackup.actionItems.length} action item(s).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleConfirmImport}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#0F172A] rounded-lg hover:bg-[#1E293B] cursor-pointer"
              >
                {importing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {importing ? 'Importing...' : 'Import Backup'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

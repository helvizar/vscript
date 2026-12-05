import { exportBackup, recordBackupTime } from './storageAdapter.js';

// Shared by Settings > Workspace Backup and the Ctrl+K command "Export Workspace Backup".
// Downloads vscript-backup-YYYY-MM-DD.json and records the "Last backed up" time. Throws a readable Error on failure.
export function downloadWorkspaceBackup() {
  const blob = new Blob([exportBackup()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  a.download = `vscript-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`; // local date, not UTC
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return recordBackupTime();
}

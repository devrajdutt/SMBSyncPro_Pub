import React from 'react';
import { AlertTriangle, Trash2, ShieldCheck } from 'lucide-react';
import { useSync } from '../context/SyncContext';

export const MirrorDeleteConfirmModal: React.FC = () => {
  const { pendingMirrorDeleteConfirm, resolveMirrorDeleteConfirm } = useSync();

  if (!pendingMirrorDeleteConfirm) return null;

  const { deleteCount, totalRemoteCount, percentLabel, samplePaths, jobName } =
    pendingMirrorDeleteConfirm;
  const remaining = Math.max(0, deleteCount - samplePaths.length);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mirror-delete-confirm-title"
    >
      <div className="w-full max-w-lg bg-slate-900 border border-amber-500/60 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-start space-x-3 pb-3 border-b border-slate-800">
          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h3 id="mirror-delete-confirm-title" className="font-bold text-white text-base">
              Confirm Large Mirror Removal ({percentLabel})
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {jobName ? `"${jobName}"` : 'This Mirror sync'} would remove{' '}
              <strong className="text-amber-300">{deleteCount}</strong> of{' '}
              <strong className="text-white">{totalRemoteCount}</strong> remote files ({percentLabel}),
              which exceeds the 10% safety limit.
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
          <div className="text-[11px] font-semibold text-slate-300 flex items-center space-x-1.5">
            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Files that would be moved to .smb_trash (timestamped, never overwritten):</span>
          </div>
          <ul className="space-y-1 max-h-40 overflow-y-auto font-mono text-[11px] text-slate-300">
            {samplePaths.map((p) => (
              <li key={p} className="truncate">
                {p}
              </li>
            ))}
          </ul>
          {remaining > 0 && (
            <p className="text-[11px] text-slate-400">…and {remaining} more file(s).</p>
          )}
        </div>

        <p className="text-[11px] text-slate-300 leading-relaxed flex items-start space-x-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            Removed files are preserved inside <span className="font-mono text-slate-100">.smb_trash/</span> with their original folder paths and UTC timestamps so you can recover them anytime.
          </span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
          <button
            type="button"
            onClick={() => resolveMirrorDeleteConfirm(false)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold border border-slate-700 transition"
          >
            Keep Remote Files (Skip Deletions)
          </button>
          <button
            type="button"
            onClick={() => resolveMirrorDeleteConfirm(true)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold transition shadow-sm"
          >
            Move {deleteCount} File{deleteCount === 1 ? '' : 's'} to .smb_trash
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  Download,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  GitBranch,
  Smartphone,
  Sparkles,
  Info,
} from 'lucide-react';
import { useSync } from '../context/SyncContext';
import { formatBytes } from '../utils/syncEngine';
import { parseGitHubRepoSlug } from '../utils/appUpdater';
import { DEFAULT_GITHUB_REPO } from '../version';

export const AppUpdatesPanel: React.FC = () => {
  const {
    updateConfig,
    updateUpdateConfig,
    installedVersionInfo,
    latestUpdateCheck,
    isCheckingUpdate,
    updateInstallFeedback,
    checkForAppUpdates,
    installLatestAppUpdate,
  } = useSync();

  const [repoInput, setRepoInput] = useState<string>(updateConfig.githubRepo || DEFAULT_GITHUB_REPO);

  useEffect(() => {
    setRepoInput(updateConfig.githubRepo || DEFAULT_GITHUB_REPO);
  }, [updateConfig.githubRepo]);

  const handleCheckUpdates = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const normalized = parseGitHubRepoSlug(repoInput);
    if (normalized) {
      setRepoInput(normalized);
      updateUpdateConfig({ updateSource: 'github', githubRepo: normalized });
    }
    await checkForAppUpdates({ source: 'github', target: repoInput });
  };

  const normalizedSlug = parseGitHubRepoSlug(repoInput);
  const release = latestUpdateCheck?.latestRelease;

  return (
    <section
      aria-labelledby="app-updates-heading"
      className="p-6 rounded-2xl bg-slate-800/90 border border-slate-700 shadow-sm space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-700/70">
        <div>
          <h3 id="app-updates-heading" className="font-bold text-white text-sm flex items-center space-x-2">
            <GitBranch className="w-4 h-4 text-cyan-400" />
            <span>App Updates (GitHub Releases)</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Update directly over your existing APK from your GitHub repository&apos;s published releases (same signing key).
          </p>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-mono text-slate-200">
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              v{installedVersionInfo.versionName} &bull; Build {installedVersionInfo.versionCode}
            </span>
          </span>
        </div>
      </div>

      {/* Repository Input & Check Action */}
      <form onSubmit={handleCheckUpdates} className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label htmlFor="github-update-repo-input" className="text-xs font-medium text-slate-300 block mb-1.5">
              GitHub Repository (<span className="font-mono text-cyan-300">owner/repo</span> or full URL)
            </label>
            <input
              id="github-update-repo-input"
              type="text"
              value={repoInput}
              onChange={e => {
                setRepoInput(e.target.value);
                updateUpdateConfig({ updateSource: 'github', githubRepo: e.target.value });
              }}
              placeholder={`e.g. ${DEFAULT_GITHUB_REPO}`}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          <button
            type="submit"
            disabled={isCheckingUpdate}
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center justify-center space-x-2 transition disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
            <span>{isCheckingUpdate ? 'Checking GitHub...' : 'Check for Updates'}</span>
          </button>
        </div>

        {/* Auto-update preferences */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="flex items-start space-x-2.5 p-3 rounded-xl bg-slate-900/60 border border-slate-700/70 cursor-pointer hover:border-slate-600 transition">
            <input
              type="checkbox"
              checked={updateConfig.autoCheckOnLaunch}
              onChange={e =>
                updateUpdateConfig({
                  updateSource: 'github',
                  autoCheckOnLaunch: e.target.checked,
                  ...(e.target.checked ? {} : { autoDownloadAndPromptInstall: false }),
                })
              }
              className="mt-0.5 rounded text-cyan-500"
            />
            <div>
              <span className="font-semibold text-white block">Check Automatically on Launch</span>
              <span className="text-[11px] text-slate-400 leading-snug">
                Checks GitHub Releases once when SMB SyncPro starts.
              </span>
            </div>
          </label>

          <label className="flex items-start space-x-2.5 p-3 rounded-xl bg-slate-900/60 border border-slate-700/70 cursor-pointer hover:border-slate-600 transition">
            <input
              type="checkbox"
              checked={updateConfig.autoDownloadAndPromptInstall}
              onChange={e =>
                updateUpdateConfig({
                  updateSource: 'github',
                  autoDownloadAndPromptInstall: e.target.checked,
                  ...(e.target.checked ? { autoCheckOnLaunch: true } : {}),
                })
              }
              className="mt-0.5 rounded text-emerald-500"
            />
            <div>
              <span className="font-semibold text-white block">Auto-Download &amp; Prompt Install</span>
              <span className="text-[11px] text-slate-400 leading-snug">
                Downloads the newer APK automatically and opens Android&apos;s update prompt.
              </span>
            </div>
          </label>
        </div>
      </form>

      {/* Check Status Result */}
      {latestUpdateCheck && (
        <div className="space-y-3">
          {latestUpdateCheck.updateAvailable && release && release.apkAsset ? (
            <div className="p-4 rounded-xl bg-emerald-950/35 border border-emerald-500/45 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center space-x-2 text-emerald-300 font-bold text-xs">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  <span>
                    New Update Available: {release.releaseName} ({release.tagName})
                  </span>
                </div>
                {release.publishedAt && (
                  <span className="text-[11px] font-mono text-slate-400">
                    Published {new Date(release.publishedAt).toLocaleDateString()}
                  </span>
                )}
              </div>

              <div className="text-xs text-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono bg-slate-950/60 px-3 py-2 rounded-lg border border-slate-800">
                <span className="text-emerald-300">{release.apkAsset.name}</span>
                {release.apkAsset.size > 0 && (
                  <span className="text-slate-400">({formatBytes(release.apkAsset.size)})</span>
                )}
              </div>

              {release.body && (
                <p className="text-[11px] text-slate-300 whitespace-pre-line line-clamp-4 leading-relaxed">
                  {release.body}
                </p>
              )}

              {latestUpdateCheck.signingKeyMismatch && (
                <div className="p-2.5 rounded-lg bg-amber-950/50 border border-amber-500/40 text-[11px] text-amber-200 flex items-start space-x-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Your currently installed APK uses an older temporary signing key. Export your configuration first if needed, uninstall once, and install this build—all future updates will upgrade in place automatically.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={installLatestAppUpdate}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center space-x-2 transition cursor-pointer shadow-lg shadow-emerald-600/20"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {installedVersionInfo.isNativeAndroid
                      ? 'Download & Install Update'
                      : 'Download Updated APK'}
                  </span>
                </button>

                {release.htmlUrl && (
                  <a
                    href={release.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-xs font-medium inline-flex items-center space-x-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
                    <span>View Release on GitHub</span>
                  </a>
                )}
              </div>
            </div>
          ) : latestUpdateCheck.success && !latestUpdateCheck.error ? (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2"
            >
              <div className="flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  You are up to date (installed <strong>v{latestUpdateCheck.installedVersion}</strong>
                  {release ? ` · latest ${release.tagName}` : ''}).
                </span>
              </div>
              {release?.htmlUrl && (
                <a
                  href={release.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] text-cyan-300 hover:text-cyan-200 underline shrink-0"
                >
                  Release Notes
                </a>
              )}
            </div>
          ) : (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/35 text-amber-200 text-xs flex items-start space-x-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{latestUpdateCheck.error || 'Could not retrieve update metadata.'}</span>
            </div>
          )}
        </div>
      )}

      {/* Install/Download feedback */}
      {updateInstallFeedback && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-start space-x-2 ${
            updateInstallFeedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : updateInstallFeedback.type === 'info'
              ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{updateInstallFeedback.message}</span>
        </div>
      )}

      {/* Source Footnote */}
      <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-700/60 text-[11px] text-slate-400 space-y-1 leading-relaxed">
        <div className="flex items-center justify-between gap-2 text-slate-300 font-medium">
          <span>GitHub Actions APK Release Pipeline</span>
          {updateConfig.lastCheckedAt && (
            <span className="font-mono text-[10px] text-slate-500">
              Last checked: {new Date(updateConfig.lastCheckedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
        <p>
          Pushing to <span className="font-mono text-slate-200">main</span> or tagging <span className="font-mono text-slate-200">v*</span> triggers <span className="font-mono text-cyan-300">.github/workflows/release-apk.yml</span> to publish APKs under GitHub Releases
          {normalizedSlug ? (
            <>
              {' '}(
              <a
                href={`https://github.com/${normalizedSlug}/releases`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-400 hover:text-cyan-300 underline"
              >
                github.com/{normalizedSlug}/releases
              </a>
              ).
            </>
          ) : (
            '.'
          )}
        </p>
      </div>
    </section>
  );
};

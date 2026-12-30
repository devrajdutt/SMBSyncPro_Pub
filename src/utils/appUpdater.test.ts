import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareVersions,
  normalizeAiStudioBaseUrl,
  normalizeAiStudioManifestPayload,
  normalizeGitHubReleasePayload,
  parseGitHubRepoSlug,
  parseVersionTuple,
  resolveUpdateConfig,
  sanitizeHttpsUrl,
  selectApkReleaseAsset,
  triggerNativeOrBrowserApkUpdate,
} from './appUpdater';

test('parseGitHubRepoSlug normalizes owner/repo slugs and full GitHub URLs', () => {
  assert.equal(parseGitHubRepoSlug('devrajdutt/smb-syncpro'), 'devrajdutt/smb-syncpro');
  assert.equal(parseGitHubRepoSlug('https://github.com/devrajdutt/smb-syncpro'), 'devrajdutt/smb-syncpro');
  assert.equal(parseGitHubRepoSlug('https://github.com/devrajdutt/smb-syncpro.git/'), 'devrajdutt/smb-syncpro');
  assert.equal(parseGitHubRepoSlug('git@github.com:devrajdutt/smb-syncpro.git'), 'devrajdutt/smb-syncpro');
  assert.equal(parseGitHubRepoSlug('not-a-repo'), null);
  assert.equal(parseGitHubRepoSlug(''), null);
});

test('normalizeAiStudioBaseUrl normalizes public AI Studio URLs and rejects insecure protocols', () => {
  assert.equal(
    normalizeAiStudioBaseUrl('https://smb-syncpro-phone-to-netwrok-sync.ai.studio/'),
    'https://smb-syncpro-phone-to-netwrok-sync.ai.studio'
  );
  assert.equal(
    normalizeAiStudioBaseUrl('smb-syncpro-phone-to-netwrok-sync.ai.studio'),
    'https://smb-syncpro-phone-to-netwrok-sync.ai.studio'
  );
  assert.equal(normalizeAiStudioBaseUrl('http://example.com'), null);
  assert.equal(normalizeAiStudioBaseUrl(''), null);
});

test('normalizeAiStudioManifestPayload resolves APK URL with build cache-buster and metadata', () => {
  const release = normalizeAiStudioManifestPayload(
    {
      appName: 'SMB SyncPro',
      version: '2.5.2',
      versionCode: 207,
      apkFileName: 'SMB_SyncPro_v2.4.apk',
      apkUrl: '/SMB_SyncPro_v2.4.apk',
      apkSize: 7915000,
      signingCertSha256: 'AABBCCDD11223344',
      builtAt: '2026-12-06T16:00:00Z',
      releaseNotes: 'Direct AI Studio release',
    },
    'https://smb-syncpro-phone-to-netwrok-sync.ai.studio'
  );
  assert.equal(release?.source, 'ai_studio');
  assert.equal(release?.version, '2.5.2');
  assert.equal(release?.versionCode, 207);
  assert.equal(release?.signingCertSha256, 'aabbccdd11223344');
  assert.equal(
    release?.apkAsset?.browserDownloadUrl,
    'https://smb-syncpro-phone-to-netwrok-sync.ai.studio/SMB_SyncPro_v2.4.apk?v=207'
  );
});

test('resolveUpdateConfig always resolves updateSource to GitHub Releases', () => {
  const fresh = resolveUpdateConfig({});
  assert.equal(fresh.updateSource, 'github');
  assert.equal(fresh.githubRepo, 'devrajdutt/SMBSyncPro_Pub');

  const retiredImplicit = resolveUpdateConfig({ updateSource: 'ai_studio' });
  assert.equal(retiredImplicit.updateSource, 'github');
  assert.equal(retiredImplicit.githubRepo, 'devrajdutt/SMBSyncPro_Pub');

  const retiredExplicit = resolveUpdateConfig({
    updateSource: 'ai_studio',
    aiStudioUrl: 'https://smb-syncpro-phone-to-netwrok-sync.ai.studio/',
  });
  assert.equal(retiredExplicit.updateSource, 'github');
  assert.equal(retiredExplicit.githubRepo, 'devrajdutt/SMBSyncPro_Pub');

  const legacyCustomUrl = resolveUpdateConfig({
    updateSource: 'ai_studio',
    aiStudioUrl: 'https://updates.example.com',
  });
  assert.equal(legacyCustomUrl.updateSource, 'github');
  assert.equal(legacyCustomUrl.githubRepo, 'devrajdutt/SMBSyncPro_Pub');

  const customGithub = resolveUpdateConfig({ githubRepo: 'devrajdutt/smb-syncpro' });
  assert.equal(customGithub.updateSource, 'github');
  assert.equal(customGithub.githubRepo, 'devrajdutt/smb-syncpro');
});

test('parseVersionTuple and compareVersions compare semver and build tags accurately', () => {
  assert.deepEqual(parseVersionTuple('v2.5.1'), { major: 2, minor: 5, patch: 1, build: 0 });
  assert.deepEqual(parseVersionTuple('v2.5.0-build.14'), { major: 2, minor: 5, patch: 0, build: 14 });

  assert.ok(compareVersions('v2.5.1', '2.5.0') > 0);
  assert.ok(compareVersions('v2.6.0', '2.5.9') > 0);
  assert.ok(compareVersions('v2.5.0-build.12', '2.5.0') > 0);
  assert.equal(compareVersions('v2.5.0', '2.5.0'), 0);
  assert.ok(compareVersions('v2.4.9', '2.5.0') < 0);
});

test('selectApkReleaseAsset and normalizeGitHubReleasePayload extract APK asset cleanly', () => {
  const asset = selectApkReleaseAsset([
    { name: 'checksums.txt', size: 120, browser_download_url: 'https://example.com/checksums.txt' },
    { name: 'SMB_SyncPro-latest.apk', size: 7800000, browser_download_url: 'https://github.com/a/b/releases/download/v2.5.1/SMB_SyncPro-latest.apk' },
    { name: 'SMB_SyncPro_v2.5.1.apk', size: 7800000, browser_download_url: 'https://github.com/a/b/releases/download/v2.5.1/SMB_SyncPro_v2.5.1.apk' },
  ]);
  assert.equal(asset?.name, 'SMB_SyncPro_v2.5.1.apk');

  const release = normalizeGitHubReleasePayload({
    tag_name: 'v2.5.1',
    name: 'SMB SyncPro v2.5.1',
    body: 'Fix scheduled backups',
    published_at: '2026-12-06T12:00:00Z',
    html_url: 'https://github.com/a/b/releases/tag/v2.5.1',
    assets: [
      {
        name: 'SMB_SyncPro_v2.5.1.apk',
        size: 7890000,
        browser_download_url: 'https://github.com/a/b/releases/download/v2.5.1/SMB_SyncPro_v2.5.1.apk',
      },
    ],
  });

  assert.equal(release?.version, '2.5.1');
  assert.equal(release?.apkAsset?.name, 'SMB_SyncPro_v2.5.1.apk');
  assert.equal(release?.apkAsset?.size, 7890000);
});

test('appUpdater rejects javascript:, data:, and http: URLs in release metadata and downloads', async () => {
  assert.equal(sanitizeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpsUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeHttpsUrl('http://github.com/a/b/releases/download/v2.5.1/app.apk'), null);
  assert.equal(
    sanitizeHttpsUrl('https://github.com/a/b/releases/download/v2.5.1/app.apk'),
    'https://github.com/a/b/releases/download/v2.5.1/app.apk'
  );

  const rejectedRelease = normalizeGitHubReleasePayload({
    tag_name: 'v2.9.9',
    html_url: 'javascript:alert(1)',
    assets: [
      { name: 'evil.apk', size: 1000, browser_download_url: 'http://evil.example/evil.apk' },
      { name: 'xss.apk', size: 1000, browser_download_url: 'javascript:alert(2)' },
    ],
  });
  assert.equal(rejectedRelease?.htmlUrl, '');
  assert.equal(rejectedRelease?.apkAsset, null);

  const blocked = await triggerNativeOrBrowserApkUpdate(
    { name: 'evil.apk', size: 1000, browserDownloadUrl: 'javascript:alert(1)' },
    'v2.9.9'
  );
  assert.equal(blocked.started, false);
  assert.match(blocked.message, /HTTPS/i);
});

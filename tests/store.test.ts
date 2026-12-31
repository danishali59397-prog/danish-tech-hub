import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';

const html = fs.readFileSync('index.html', 'utf8');

function loadStoreLogic() {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Expected inline <script> in index.html');

  const source = scriptMatch[1];
  const cutoff = source.indexOf('const state = {');
  assert.ok(cutoff > 0, 'Expected state declaration boundary');

  const pureSource = `${source.slice(0, cutoff)}
globalThis.__store = {
  GITHUB_APK_PREFIX,
  BASE_CATEGORIES,
  APP_CATEGORIES,
  APPS,
  validateDownloadUrl,
  isTrustedGithubApkUrl,
  normalizeRepoKey,
  formatBytesToMb,
  detectCategoryFromRepo,
  mergeGithubReleases,
  sanitizeCachedApps,
  getVisibleCategories,
  isLiveDownload,
  getSafeDownloadHref,
  getShareUrl,
  slugifyId,
  filterApps,
  getCategoryCounts,
  safeSerializeJson,
  replaceAppsBlock,
  parseFeaturesInput,
};`;

  const sandbox: Record<string, unknown> = { URL, Set, Map, Date };
  vm.runInNewContext(pureSource, sandbox);
  return sandbox.__store as {
    GITHUB_APK_PREFIX: string;
    BASE_CATEGORIES: string[];
    APP_CATEGORIES: string[];
    APPS: Array<{
      id: string;
      repo: string;
      name: string;
      tagline: string;
      description: string;
      category: string;
      version: string;
      size: string;
      updatedAt: string;
      features: string[];
      downloadUrl: string;
      autoAdded?: boolean;
      synced?: boolean;
    }>;
    validateDownloadUrl: (url: unknown) => { ok: boolean; value: string; isPlaceholder?: boolean; reason?: string };
    isTrustedGithubApkUrl: (url: unknown) => boolean;
    normalizeRepoKey: (value: unknown) => string;
    formatBytesToMb: (bytes: unknown) => string;
    detectCategoryFromRepo: (repo: Record<string, unknown>) => string;
    mergeGithubReleases: (baseApps: unknown[], entries: unknown[]) => Array<Record<string, unknown>>;
    sanitizeCachedApps: (raw: unknown) => Array<Record<string, unknown>> | null;
    getVisibleCategories: (apps: unknown[]) => string[];
    isLiveDownload: (url: unknown) => boolean;
    getSafeDownloadHref: (url: unknown) => string;
    getShareUrl: (app: { id: string; downloadUrl: string }, href: string) => string;
    slugifyId: (name: string, existingIds?: string[]) => string;
    filterApps: (apps: unknown[], category: string, query: string) => Array<{ id: string }>;
    getCategoryCounts: (apps: unknown[], categories: string[]) => Record<string, number>;
    safeSerializeJson: (data: unknown) => string;
    replaceAppsBlock: (htmlSource: string, apps: unknown[]) => string;
    parseFeaturesInput: (raw: string) => string[];
  };
}

test('CSP restricts connect-src strictly to self and api.github.com with zero unsafe sinks', () => {
  const gzipSize = gzipSync(html).length;
  assert.ok(gzipSize < 24 * 1024, `Expected < 24KB gzipped, got ${gzipSize} bytes`);

  const cspMatch = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(cspMatch, 'Missing Content-Security-Policy meta tag');
  const csp = cspMatch[1];
  assert.ok(csp.includes("connect-src 'self' https://api.github.com;"));
  assert.ok(csp.includes("img-src 'self' data: https:;"));
  assert.ok(csp.includes("object-src 'none'"));

  const scriptBody = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] || '';
  assert.equal(/\.innerHTML\s*=/.test(scriptBody), false);
  assert.equal(/\.outerHTML\s*=/.test(scriptBody), false);
  assert.equal(/document\.write\s*\(/.test(scriptBody), false);
  assert.equal(/\beval\s*\(/.test(scriptBody), false);
  assert.equal(/new\s+Function\s*\(/.test(scriptBody), false);
  assert.ok(html.includes('rel="noopener noreferrer nofollow"'));
  assert.ok(html.includes('Verified Official Releases'));
  assert.ok(html.includes('Live GitHub Sync'));
});

test('default catalog contains the exact 6 requested apps', () => {
  const { APPS, BASE_CATEGORIES, getCategoryCounts } = loadStoreLogic();
  assert.equal(APPS.length, 6);
  assert.deepEqual(
    Array.from(APPS.map((a) => a.name)),
    ['CineSync', 'OmniFiles', 'VaultChat', 'FunChat', 'CineSilk Player', 'Velocity Browser']
  );
  assert.deepEqual({ ...getCategoryCounts(APPS, BASE_CATEGORIES) }, {
    All: 6,
    Media: 2,
    Tools: 2,
    Social: 2,
  });
  assert.equal(APPS[0].downloadUrl, 'https://github.com/danishali59397-prog/CineSync/releases/latest/download/CineSync.apk');
  assert.equal(APPS[1].downloadUrl, 'https://github.com/danishali59397-prog/OmniFiles/releases/latest/download/OmniFiles.apk');
  assert.equal(APPS[2].downloadUrl, '#');
  assert.equal(APPS[3].repo, 'funcha');
  assert.equal(APPS[3].downloadUrl, '#');
  assert.equal(APPS[4].downloadUrl, '#');
  assert.equal(APPS[5].downloadUrl, '#');
});

test('strict URL and GitHub APK prefix validation block untrusted links', () => {
  const { validateDownloadUrl, isTrustedGithubApkUrl } = loadStoreLogic();

  const goodApk = 'https://github.com/danishali59397-prog/VaultChat/releases/download/v1.0/VaultChat.apk';
  assert.equal(isTrustedGithubApkUrl(goodApk), true);

  const untrusted = [
    'https://github.com/someone-else/VaultChat/releases/download/v1.0/VaultChat.apk',
    'http://github.com/danishali59397-prog/VaultChat/releases/download/v1.0/VaultChat.apk',
    'https://github.com/danishali59397-prog/VaultChat/releases/download/v1.0/source.zip',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
  ];
  for (const url of untrusted) {
    assert.equal(isTrustedGithubApkUrl(url), false, `Expected untrusted APK URL blocked: ${url}`);
  }
  assert.equal(validateDownloadUrl('http://insecure.test/a.apk').ok, false);
  assert.equal(validateDownloadUrl('#').ok, true);
});

test('mergeGithubReleases updates existing apps, skips unsafe/fork/site repos, and auto-adds new apps', () => {
  const { APPS, mergeGithubReleases, sanitizeCachedApps, getVisibleCategories, formatBytesToMb } = loadStoreLogic();

  assert.equal(formatBytesToMb(14 * 1024 * 1024), '14 MB');
  assert.equal(formatBytesToMb(4.2 * 1024 * 1024), '4.2 MB');

  const entries = [
    {
      repo: { name: 'vault-chat', fork: false, archived: false, updated_at: '2026-12-20T00:00:00Z' },
      release: {
        tag_name: 'v2.1.0',
        draft: false,
        published_at: '2026-12-21T00:00:00Z',
        body: 'Added biometric app lock.',
        assets: [
          {
            name: 'VaultChat-v2.1.apk',
            size: 15204352,
            browser_download_url: 'https://github.com/danishali59397-prog/vault-chat/releases/download/v2.1.0/VaultChat-v2.1.apk',
          },
        ],
      },
    },
    {
      repo: { name: 'FunCha', fork: false, archived: false, updated_at: '2026-12-29T00:00:00Z' },
      release: {
        tag_name: 'v2.9.4',
        draft: false,
        published_at: '2026-12-29T00:00:00Z',
        body: 'Latest FunChat release.',
        assets: [
          {
            name: 'FunChat-v2.9.4.apk',
            size: 21 * 1024 * 1024,
            browser_download_url: 'https://github.com/danishali59397-prog/funcha/releases/download/v2.9.4/FunChat-v2.9.4.apk',
          },
        ],
      },
    },
    {
      repo: { name: 'Carbon-AI', fork: false, archived: false, description: 'Fast AI assistant for Android', topics: ['ai', 'android', 'lightweight', 'fast-chat'] },
      release: {
        tag_name: 'v1.0.0',
        draft: false,
        published_at: '2026-12-28T00:00:00Z',
        body: 'Initial public release.',
        assets: [
          {
            name: 'CarbonAI.apk',
            size: 8388608,
            browser_download_url: 'https://github.com/danishali59397-prog/Carbon-AI/releases/download/v1.0.0/CarbonAI.apk',
          },
        ],
      },
    },
    {
      repo: { name: 'danish-tech-hub', fork: false, archived: false },
      release: {
        tag_name: 'v1.0',
        draft: false,
        assets: [{ name: 'site.apk', size: 1000, browser_download_url: 'https://github.com/danishali59397-prog/danish-tech-hub/releases/download/v1.0/site.apk' }],
      },
    },
    {
      repo: { name: 'Forked-App', fork: true, archived: false },
      release: {
        tag_name: 'v1.0',
        draft: false,
        assets: [{ name: 'Fork.apk', size: 1000, browser_download_url: 'https://github.com/danishali59397-prog/Forked-App/releases/download/v1.0/Fork.apk' }],
      },
    },
    {
      repo: { name: 'Evil-Host', fork: false, archived: false },
      release: {
        tag_name: 'v1.0',
        draft: false,
        assets: [{ name: 'Evil.apk', size: 1000, browser_download_url: 'https://github.com/attacker/Evil-Host/releases/download/v1.0/Evil.apk' }],
      },
    },
  ];

  const merged = mergeGithubReleases(APPS, entries);
  assert.equal(merged.length, 7);

  const vault = merged.find((a) => a.id === 'vaultchat');
  assert.ok(vault);
  assert.equal(vault.version, 'v2.1.0');
  assert.equal(vault.size, '15 MB');
  assert.equal(vault.description, 'Added biometric app lock.');

  const funchat = merged.find((a) => a.id === 'funchat');
  assert.ok(funchat);
  assert.equal(funchat.version, 'v2.9.4');
  assert.equal(funchat.size, '21 MB');
  assert.equal(merged.some((a) => String(a.name).toLowerCase() === 'funcha'), false);

  const carbon = merged.find((a) => a.name === 'Carbon AI');
  assert.ok(carbon);
  assert.equal(carbon.category, 'AI');
  assert.equal(carbon.size, '8.0 MB');
  assert.equal(carbon.autoAdded, true);
  assert.deepEqual(Array.from(getVisibleCategories(merged)), ['All', 'Media', 'Tools', 'Social', 'AI']);

  // Tampered cache test
  const clean = sanitizeCachedApps([
    { name: 'Tampered', downloadUrl: 'https://evil.example.com/bad.apk', autoAdded: true, synced: true },
    { name: 'JS Link', downloadUrl: 'javascript:alert(1)' },
  ]);
  assert.ok(clean);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].downloadUrl, '#');
});

test('safeSerializeJson prevents script-tag breakout on export', () => {
  const { safeSerializeJson, replaceAppsBlock, APPS } = loadStoreLogic();
  const payload = [{ ...APPS[0], name: 'X </script><script>alert(1)</script>' }];
  const exported = replaceAppsBlock(html, payload);
  assert.equal(exported.includes('X </script><script>alert(1)</script>'), false);
  assert.equal(exported.includes('\\u003C/script\\u003E'), true);
});

#!/usr/bin/env node
/**
 * Build-time release snapshot generator for Danish Tech Hub.
 * Fetches public GitHub releases using GITHUB_TOKEN (when available) so
 * visitors never hit unauthenticated browser API rate limits.
 * Zero external dependencies — requires Node 20+.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const GITHUB_OWNER = 'danishali59397-prog';
const GITHUB_APK_PREFIX = `https://github.com/${GITHUB_OWNER}/`;
const GITHUB_API_REPOS = `https://api.github.com/users/${GITHUB_OWNER}/repos?sort=updated&per_page=30`;
const SKIP_REPOS = new Set(['danish-tech-hub']);
const OUTPUT_PATH = path.resolve(process.cwd(), 'public', 'releases.json');

const BASE_APPS = [
  {
    id: 'cinesync',
    repo: 'CineSync',
    name: 'CineSync',
    tagline: 'Watch Together Cinema App',
    description: '',
    category: 'Media',
    icon: 'cinema',
    version: 'Build #9',
    size: '25 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['E2E Encrypted Sync', 'YouTube & Local Movies', '4GB/64GB Turbo Lite'],
    downloadUrl: `https://github.com/${GITHUB_OWNER}/CineSync/releases/latest/download/CineSync.apk`,
  },
  {
    id: 'omnifiles',
    repo: 'OmniFiles',
    name: 'OmniFiles',
    tagline: 'Smart File Manager & WhatsApp Suite',
    description: '',
    category: 'Tools',
    icon: 'files',
    version: 'Build 2026.12.31',
    size: '22 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['Status Saver', 'Offline Deleted Messages', 'PDF Studio', 'AES-256 Vault'],
    downloadUrl: `https://github.com/${GITHUB_OWNER}/OmniFiles/releases/latest/download/OmniFiles.apk`,
  },
  {
    id: 'vaultchat',
    repo: 'VaultChat',
    name: 'VaultChat',
    tagline: 'Secure Private Messaging App',
    description: '',
    category: 'Social',
    icon: 'chat',
    version: 'v1.2.9',
    size: '67 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['Encrypted Private Chat', 'App Lock', 'Dark Privacy UI'],
    downloadUrl: '#',
  },
  {
    id: 'funchat',
    repo: 'funcha',
    name: 'FunChat',
    tagline: 'Fun Social Chat App',
    description: '',
    category: 'Social',
    icon: 'funchat',
    version: 'v2.9.4',
    size: '21 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['Fast Messaging', 'Group Chats', 'Lightweight UI'],
    downloadUrl: '#',
  },
  {
    id: 'cinesilk-player',
    repo: 'CineSilk-Player',
    name: 'CineSilk Player',
    tagline: 'Lightweight HD Video Player',
    description: '',
    category: 'Media',
    icon: 'player',
    version: 'v1.0.106',
    size: '28 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['Smooth HD Playback', 'Gesture Controls', 'Low-RAM Engine'],
    downloadUrl: '#',
  },
  {
    id: 'velocity-browser',
    repo: 'Velocity-Browser',
    name: 'Velocity Browser',
    tagline: 'Fast & Private Web Browser',
    description: '',
    category: 'Tools',
    icon: 'browser',
    version: 'v2.0.14',
    size: '22 MB',
    updatedAt: '',
    updatedAtIso: '',
    features: ['Speed-First Loading', 'Privacy Protection', 'Minimal UI'],
    downloadUrl: '#',
  },
];

function isTrustedGithubApkUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.hostname.toLowerCase() !== 'github.com') return false;
    if (!parsed.href.startsWith(GITHUB_APK_PREFIX)) return false;
    if (!parsed.pathname.toLowerCase().endsWith('.apk')) return false;
    return true;
  } catch {
    return false;
  }
}

function normalizeRepoKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSafeRepoName(name) {
  return typeof name === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(name);
}

function formatBytesToMb(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  const mb = n / (1024 * 1024);
  if (mb < 0.1) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

function parseTimestampMs(iso) {
  if (!iso || typeof iso !== 'string') return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function formatShortDate(iso) {
  const ms = parseTimestampMs(iso);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  } catch {
    return String(iso).slice(0, 10);
  }
}

function formatDateBuildTag(iso) {
  const ms = parseTimestampMs(iso);
  if (!ms) return '';
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `Build ${y}.${m}.${day}`;
}

function isGenericVersionTag(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  return /^(latest|release|stable|nightly|current|main|master|app|apk|beta)$/i.test(s);
}

function extractVersionToken(text) {
  const s = String(text || '');
  if (!s) return '';
  const match = s.match(/(?:^|[^A-Za-z0-9.])(v?\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9.]+)?)(?=$|[^A-Za-z0-9.])/i);
  if (!match) return '';
  const token = match[1];
  return /^[vV]/.test(token) ? `v${token.slice(1)}` : `v${token}`;
}

function extractReleaseVersion(release, apkName, updatedIso) {
  const tag = String((release && release.tag_name) || '').trim();
  if (!isGenericVersionTag(tag)) return tag.slice(0, 24);
  const fromName = extractVersionToken(release && release.name);
  if (fromName) return fromName.slice(0, 24);
  const fromAsset = extractVersionToken(String(apkName || '').replace(/\.apk$/i, ''));
  if (fromAsset) return fromAsset.slice(0, 24);
  const body = String((release && release.body) || '');
  const fromBody = extractVersionToken(body);
  if (fromBody) return fromBody.slice(0, 24);
  const buildMatch = body.match(/\bbuild\s*#?\s*(\d{1,6})\b/i);
  if (buildMatch) return `Build #${buildMatch[1]}`;
  const codeMatch = body.match(/\bversionCode[:=\s]+(\d{1,8})\b/i);
  if (codeMatch) return `Build ${codeMatch[1]}`;
  return formatDateBuildTag(updatedIso) || 'Build 2026';
}

function cleanReleaseNotes(raw) {
  return String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .split('\n')
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .slice(0, 6)
    .join('\n')
    .slice(0, 1000);
}

function pickNewestTimestamp(release, apk, repo) {
  const releaseDates = [
    release && release.published_at,
    apk && apk.updatedAt,
    release && release.updated_at,
    release && release.created_at,
  ].filter(Boolean);
  const pool = releaseDates.length > 0 ? releaseDates : [repo && repo.updated_at].filter(Boolean);
  let bestIso = '';
  let bestMs = 0;
  for (const iso of pool) {
    const ms = parseTimestampMs(iso);
    if (ms > bestMs) {
      bestMs = ms;
      bestIso = String(iso);
    }
  }
  return bestIso;
}

function pickApkAsset(release) {
  if (!release || release.draft || !Array.isArray(release.assets)) return null;
  for (const asset of release.assets) {
    if (!asset || typeof asset.name !== 'string') continue;
    if (!asset.name.toLowerCase().endsWith('.apk')) continue;
    if (isTrustedGithubApkUrl(asset.browser_download_url)) {
      return {
        url: asset.browser_download_url.trim(),
        size: formatBytesToMb(asset.size),
        name: asset.name,
        updatedAt: typeof asset.updated_at === 'string' ? asset.updated_at : '',
      };
    }
  }
  return null;
}

function formatRepoDisplayName(repoName) {
  return String(repoName || '').replace(/[-_]+/g, ' ').trim() || 'App';
}

function detectCategoryFromRepo(repo) {
  const hay = [repo.name, repo.description, ...(Array.isArray(repo.topics) ? repo.topics : [])].join(' ').toLowerCase();
  if (/\b(ai|llm|gpt|bot|assistant|gemini|chat-ai|model)\b/.test(hay)) return 'AI';
  if (/\b(video|movie|cinema|player|stream|music|audio|media|gallery|photo|iptv)\b/.test(hay)) return 'Media';
  if (/\b(chat|social|message|messaging|messenger|feed|stories|reels|community)\b/.test(hay)) return 'Social';
  return 'Tools';
}

function defaultIconForCategory(category) {
  if (category === 'Media') return 'player';
  if (category === 'Social') return 'funchat';
  if (category === 'AI') return 'ai';
  return 'files';
}

function extractFeaturesFromRepo(repo) {
  const ignored = new Set(['android', 'apk', 'app', 'kotlin', 'java', 'mobile', 'open-source', 'opensource', 'release', 'releases', 'github']);
  const topics = Array.isArray(repo.topics)
    ? repo.topics
        .map((t) => String(t || '').trim())
        .filter((t) => t && !ignored.has(t.toLowerCase()))
        .slice(0, 4)
        .map((t) => t.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()))
    : [];
  return topics.length > 0 ? topics : ['Direct APK Release', 'GitHub Synced', 'Android App'];
}

function slugifyId(name, existingIds) {
  const base = String(name || 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
  const taken = new Set(existingIds || []);
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

function sortAppsByRecent(apps) {
  return apps
    .map((app, index) => ({ app, index, ts: parseTimestampMs(app.updatedAtIso) }))
    .sort((a, b) => (a.ts !== b.ts ? b.ts - a.ts : a.index - b.index))
    .map((entry) => entry.app);
}

function buildHeaders() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'danish-tech-hub-release-sync',
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchJson(url, headers, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function readExistingSnapshot() {
  try {
    const raw = await fs.readFile(OUTPUT_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.apps) && parsed.apps.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function main() {
  const headers = buildHeaders();
  const previous = await readExistingSnapshot();

  let repos;
  try {
    repos = await fetchJson(GITHUB_API_REPOS, headers, 12000);
    if (!Array.isArray(repos)) throw new Error('Unexpected repos payload');
  } catch (err) {
    console.warn(`[fetch-releases] Could not reach GitHub API (${err.message}).`);
    if (process.env.STRICT_FETCH === '1') process.exit(1);
    if (previous) {
      console.log(`[fetch-releases] Keeping existing ${OUTPUT_PATH} (${previous.apps.length} apps).`);
      return;
    }
    throw err;
  }

  const candidates = repos.filter(
    (r) => r && !r.fork && !r.archived && isSafeRepoName(r.name) && !SKIP_REPOS.has(String(r.name).toLowerCase())
  );

  const entries = [];
  for (let i = 0; i < candidates.length; i += 4) {
    const batch = candidates.slice(i, i + 4);
    const results = await Promise.allSettled(
      batch.map(async (repo) => {
        const relUrl = `https://api.github.com/repos/${GITHUB_OWNER}/${encodeURIComponent(repo.name)}/releases?per_page=1`;
        const releases = await fetchJson(relUrl, headers, 10000);
        return { repo, release: Array.isArray(releases) && releases[0] ? releases[0] : null };
      })
    );
    for (const r of results) {
      if (r.status === 'fulfilled') entries.push(r.value);
    }
  }

  const seedApps = BASE_APPS.map((app) => ({ ...app, features: [...app.features] }));
  const matchedKeys = new Map();
  seedApps.forEach((app, idx) => {
    if (app.repo) matchedKeys.set(normalizeRepoKey(app.repo), idx);
    matchedKeys.set(normalizeRepoKey(app.name), idx);
    matchedKeys.set(normalizeRepoKey(app.id), idx);
  });

  const existingIds = seedApps.map((a) => a.id);

  for (const { repo, release } of entries) {
    const apk = pickApkAsset(release);
    if (!apk) continue;

    const repoKey = normalizeRepoKey(repo.name);
    const updatedAtIso = pickNewestTimestamp(release, apk, repo);
    const updatedAt = formatShortDate(updatedAtIso);
    const version = extractReleaseVersion(release, apk.name, updatedAtIso);
    const description = cleanReleaseNotes(release && release.body);

    if (matchedKeys.has(repoKey)) {
      const idx = matchedKeys.get(repoKey);
      const current = seedApps[idx];
      seedApps[idx] = {
        ...current,
        repo: repo.name,
        version,
        size: apk.size || current.size || '',
        updatedAt: updatedAt || current.updatedAt || '',
        updatedAtIso: updatedAtIso || current.updatedAtIso || '',
        description: description || current.description || '',
        downloadUrl: apk.url,
        synced: true,
      };
    } else {
      const category = detectCategoryFromRepo(repo);
      const newId = slugifyId(repo.name, existingIds);
      existingIds.push(newId);
      seedApps.push({
        id: newId,
        repo: repo.name,
        name: formatRepoDisplayName(repo.name),
        tagline: String(repo.description || '').trim().slice(0, 120) || 'Custom Android app by Danish.',
        description,
        category,
        icon: defaultIconForCategory(category),
        version,
        size: apk.size,
        updatedAt,
        updatedAtIso,
        features: extractFeaturesFromRepo(repo),
        downloadUrl: apk.url,
        autoAdded: true,
        synced: true,
      });
      matchedKeys.set(repoKey, seedApps.length - 1);
    }
  }

  const finalApps = sortAppsByRecent(seedApps);
  const payload = {
    generatedAt: new Date().toISOString(),
    owner: GITHUB_OWNER,
    apps: finalApps,
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`[fetch-releases] Wrote ${finalApps.length} apps to ${OUTPUT_PATH}.`);
  for (const app of finalApps) {
    console.log(`  - ${app.name}: ${app.version} (${app.size || 'n/a'}) · ${app.updatedAt || 'no date'}`);
  }
}

main().catch((err) => {
  console.error('[fetch-releases] Fatal:', err);
  process.exit(1);
});

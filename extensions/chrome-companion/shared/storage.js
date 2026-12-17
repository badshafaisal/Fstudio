import { DEFAULTS } from './constants.js';

export function normalizeBaseUrl(raw, fallback) {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return fallback;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return fallback;
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') return fallback;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return fallback;
  }
}

export async function getConfig() {
  const data = await chrome.storage.local.get(['apiUrl', 'appUrl', 'theme', 'activeProject']);
  return {
    apiUrl: normalizeBaseUrl(data.apiUrl, DEFAULTS.apiUrl),
    appUrl: normalizeBaseUrl(data.appUrl, DEFAULTS.appUrl),
    theme: data.theme === 'light' ? 'light' : 'dark',
    activeProject: typeof data.activeProject === 'string' ? data.activeProject : '',
  };
}

export async function saveConfig(partial) {
  const current = await getConfig();
  const next = { ...current };
  if ('apiUrl' in partial) next.apiUrl = normalizeBaseUrl(partial.apiUrl, DEFAULTS.apiUrl);
  if ('appUrl' in partial) next.appUrl = normalizeBaseUrl(partial.appUrl, DEFAULTS.appUrl);
  if ('theme' in partial) next.theme = partial.theme === 'light' ? 'light' : 'dark';
  if ('activeProject' in partial) next.activeProject = String(partial.activeProject || '');
  await chrome.storage.local.set(next);
  return next;
}

export async function getAllBookmarks() {
  const { projectBookmarks } = await chrome.storage.local.get('projectBookmarks');
  return projectBookmarks && typeof projectBookmarks === 'object' ? projectBookmarks : {};
}

export async function getProjectBookmarks(projectPath) {
  if (!projectPath) return [];
  const all = await getAllBookmarks();
  const list = all[projectPath];
  return Array.isArray(list) ? list : [];
}

export async function addProjectBookmark(projectPath, { title, url }) {
  if (!projectPath) throw new Error('Select a project first.');
  const cleanUrl = String(url || '').trim();
  let parsed;
  try {
    parsed = new URL(cleanUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// or https:// links can be pinned.');
    }
  } catch {
    throw new Error('Enter a valid http:// or https:// URL.');
  }
  const cleanTitle = String(title || '').trim() || parsed.hostname.replace(/^www\./, '');
  const all = await getAllBookmarks();
  const list = Array.isArray(all[projectPath]) ? [...all[projectPath]] : [];
  const existingIdx = list.findIndex((item) => item.url === parsed.href);
  if (existingIdx >= 0) {
    list[existingIdx] = { ...list[existingIdx], title: cleanTitle, updatedAt: Date.now() };
  } else {
    list.unshift({
      id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: cleanTitle,
      url: parsed.href,
      createdAt: Date.now(),
    });
  }
  all[projectPath] = list.slice(0, 100);
  await chrome.storage.local.set({ projectBookmarks: all });
  return all[projectPath];
}

export async function removeProjectBookmark(projectPath, bookmarkId) {
  if (!projectPath) return [];
  const all = await getAllBookmarks();
  const list = Array.isArray(all[projectPath]) ? all[projectPath] : [];
  all[projectPath] = list.filter((item) => item.id !== bookmarkId);
  await chrome.storage.local.set({ projectBookmarks: all });
  return all[projectPath];
}

export async function setPendingClip(clip) {
  await chrome.storage.local.set({
    pendingClip: {
      text: String(clip?.text || ''),
      sourceUrl: String(clip?.sourceUrl || ''),
      sourceTitle: String(clip?.sourceTitle || ''),
      mode: clip?.mode || 'auto',
      ts: Date.now(),
    },
  });
}

export async function consumePendingClip() {
  const { pendingClip } = await chrome.storage.local.get('pendingClip');
  if (!pendingClip) return null;
  await chrome.storage.local.remove('pendingClip');
  return pendingClip;
}

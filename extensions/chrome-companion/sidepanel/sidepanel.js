import { checkHealth, getActiveProject, getProjectsTree } from '../shared/api.js';
import { consumePendingClip, getConfig, saveConfig } from '../shared/storage.js';
import { $, IS_FLOATING_WINDOW, createToaster, openOrFocusUrl } from './dom.js';
import { initClipTab } from './tab-clip.js';
import { initDownloadTab } from './tab-download.js';
import { initLicensedBox } from './tab-licensed.js';
import { initLinksTab } from './tab-links.js';
import { initMediaTab } from './tab-media.js';
import { initScriptsTab } from './tab-scripts.js';
import { initSnipBar } from './snip-bar.js';

const statusPill = $('status-pill');
const statusText = $('status-text');
const btnTheme = $('btn-theme');
const themeIcon = $('theme-icon');
const btnOpenApp = $('btn-open-app');
const btnSettings = $('btn-settings');
const settingsDrawer = $('settings-drawer');
const inputApiUrl = $('input-api-url');
const inputAppUrl = $('input-app-url');
const btnSettingsSave = $('btn-settings-save');
const btnSettingsCancel = $('btn-settings-cancel');
const activeProjectPill = $('active-project-pill');
const activeProjectName = $('active-project-name');
const activeProjectBadge = $('active-project-badge');
const btnRefresh = $('btn-refresh');
const offlineBanner = $('offline-banner');
const offlineMsg = $('offline-msg');
const btnRetry = $('btn-retry');
const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
const dropOverlay = $('global-drop-overlay');
const overlayDropNormal = $('overlay-drop-normal');
const overlayDropLicensed = $('overlay-drop-licensed');
const toast = createToaster($('toast'));

const state = {
  config: { apiUrl: 'http://127.0.0.1:8000', appUrl: 'http://127.0.0.1:5173', theme: 'dark', activeProject: '' },
  online: false,
  features: new Set(),
  projects: [],
  activeProject: '',
  currentTab: null,
  activeTabId: 'links',
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark');
  themeIcon.textContent = theme === 'light' ? '☀' : '☾';
}

function setStatus(online, label, errorText = '') {
  state.online = online;
  statusPill.classList.remove('status-checking', 'status-online', 'status-offline');
  statusPill.classList.add(online ? 'status-online' : 'status-offline');
  statusText.textContent = label;
  offlineBanner.classList.toggle('hidden', online);
  if (errorText) offlineMsg.textContent = errorText;
}

function switchTab(tabId) {
  state.activeTabId = tabId;
  for (const btn of tabBtns) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const id of ['links', 'clip', 'scripts', 'download']) {
    $(`panel-${id}`).classList.toggle('hidden', id !== tabId);
  }
  if (tabId === 'download') tabs.download.refreshQueue();
}

const ctx = {
  state,
  toast,
  hasFeature: (name) => state.features.has(name),
  getActiveProjectNode: () => state.projects.find((p) => p.path === state.activeProject) || null,
  refreshTree: () => loadProjects(),
  refreshActiveTab: () => refreshActiveTab(),
  sendUrlToDownloader: (url) => {
    tabs.download.setUrl(url);
    switchTab('download');
  },
  sendTextToClip: (payload) => {
    tabs.clip.loadClip(payload);
    switchTab('clip');
  },
  attachSnipAsProof: async (file, sourceUrl) => {
    switchTab('clip');
    tabs.clip.setMode('media');
    await tabs.licensed.attachProofFromFile(file, sourceUrl);
  },
};

const tabs = {
  links: initLinksTab(ctx),
  clip: initClipTab(ctx),
  media: initMediaTab(ctx),
  licensed: initLicensedBox(ctx),
  scripts: initScriptsTab(ctx),
  download: initDownloadTab(ctx),
  snip: null,
};
tabs.snip = initSnipBar(ctx);

async function notifyProjectChange() {
  await tabs.links.onProjectChange();
  tabs.clip.onProjectChange();
  tabs.media.onProjectChange();
  tabs.scripts.onProjectChange();
  tabs.download.onProjectChange();
}

function renderActiveProjectPill() {
  activeProjectPill.classList.remove('project-sync-live', 'project-sync-empty');
  if (!state.online) {
    activeProjectPill.classList.add('project-sync-empty');
    activeProjectName.textContent = 'Fstudio Offline';
    activeProjectBadge.textContent = 'Offline';
    return;
  }
  const node = state.projects.find((p) => p.path === state.activeProject);
  if (node) {
    activeProjectPill.classList.add('project-sync-live');
    activeProjectName.textContent = node.name;
    activeProjectBadge.textContent = 'Synced';
    activeProjectPill.title = `Locked to open Fstudio project "${node.name}". Switch projects inside Fstudio to change.`;
  } else {
    activeProjectPill.classList.add('project-sync-empty');
    activeProjectName.textContent = 'Open a project in Fstudio';
    activeProjectBadge.textContent = 'No Project';
    activeProjectPill.title = 'No project is open in Fstudio. Click to open Fstudio and select a project.';
  }
}

async function loadProjects(preferredActivePath = null) {
  if (!state.online) {
    state.projects = [];
    state.activeProject = '';
    renderActiveProjectPill();
    await notifyProjectChange();
    return;
  }
  const [tree, activeResp] = await Promise.all([
    getProjectsTree(state.config.apiUrl),
    preferredActivePath !== null
      ? Promise.resolve({ project_path: preferredActivePath })
      : getActiveProject(state.config.apiUrl).catch(() => ({ project_path: '' })),
  ]);
  state.projects = (tree?.items || []).filter((item) => item.type === 'folder');
  const serverPath = String(activeResp?.project_path || '').trim();
  const matched = state.projects.find((p) => p.path === serverPath)?.path || '';
  state.activeProject = matched;
  if (matched !== state.config.activeProject) {
    state.config = await saveConfig({ activeProject: matched });
  }
  renderActiveProjectPill();
  await notifyProjectChange();
}

async function pollActiveProjectSync() {
  if (!state.online || document.visibilityState !== 'visible') return;
  try {
    const resp = await getActiveProject(state.config.apiUrl);
    const nextPath = String(resp?.project_path || '').trim();
    if (nextPath === state.activeProject) return;
    const existsLocally = !nextPath || state.projects.some((p) => p.path === nextPath);
    if (!existsLocally) {
      await loadProjects(nextPath);
    } else {
      state.activeProject = nextPath;
      state.config = await saveConfig({ activeProject: nextPath });
      renderActiveProjectPill();
      await notifyProjectChange();
    }
    if (nextPath) {
      const node = state.projects.find((p) => p.path === nextPath);
      toast(`Synced → ${node?.name || nextPath}`);
    }
  } catch {
    // Ignore transient sync poll errors
  }
}

async function connectAndRefresh() {
  statusText.textContent = 'Checking…';
  try {
    const health = await checkHealth(state.config.apiUrl);
    state.features = new Set(Array.isArray(health?.loaded_features) ? health.loaded_features : []);
    const ver = health?.core_version ? `v${health.core_version}` : 'Online';
    setStatus(true, ver);
    await loadProjects(typeof health?.active_project === 'string' ? health.active_project : null);
  } catch (err) {
    state.features = new Set();
    setStatus(false, 'Offline', err.message);
    await loadProjects('');
  }
  tabs.clip.onHealthChange();
  tabs.media.onHealthChange();
  tabs.licensed.onHealthChange();
  tabs.scripts.onHealthChange();
  tabs.snip?.onHealthChange();
  await tabs.download.onHealthChange();
}

async function refreshActiveTab() {
  try {
    if (IS_FLOATING_WINDOW) {
      const extOrigin = `chrome-extension://${chrome.runtime.id}`;
      const activeTabs = (await chrome.tabs.query({ active: true })).filter(
        (t) => typeof t.url === 'string' && !t.url.startsWith(extOrigin)
      );
      const normalIds = new Set(
        (await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => [])).map((w) => w.id)
      );
      state.currentTab = activeTabs.find((t) => normalIds.has(t.windowId)) || activeTabs[0] || null;
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      state.currentTab = tab || null;
    }
    tabs.links.onTabChange(state.currentTab);
  } catch {
    state.currentTab = null;
  }
}

async function checkPendingClip() {
  const clip = await consumePendingClip();
  if (!clip || !clip.text) return;
  tabs.clip.loadClip({
    text: clip.text,
    sourceLabel: clip.sourceTitle || clip.sourceUrl || 'Web selection',
    forceMode: clip.mode || 'auto',
  });
  switchTab('clip');
}

for (const btn of tabBtns) {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
}

activeProjectPill.addEventListener('click', () => {
  if (!state.activeProject) {
    btnOpenApp.click();
  } else {
    pollActiveProjectSync();
  }
});

btnRefresh.addEventListener('click', () => connectAndRefresh());
statusPill.addEventListener('click', () => connectAndRefresh());
btnRetry.addEventListener('click', () => connectAndRefresh());

btnTheme.addEventListener('click', async () => {
  const next = state.config.theme === 'dark' ? 'light' : 'dark';
  state.config = await saveConfig({ theme: next });
  applyTheme(next);
});

btnOpenApp.addEventListener('click', async () => {
  const q = state.activeProject ? `/?project=${encodeURIComponent(state.activeProject)}` : '/';
  const url = `${state.config.appUrl}${q}`;
  let origin = '';
  try {
    origin = new URL(state.config.appUrl).origin;
  } catch {
    origin = '';
  }
  await openOrFocusUrl(url, { matchOrigin: origin }).catch(() => {});
});

btnSettings.addEventListener('click', () => {
  inputApiUrl.value = state.config.apiUrl;
  inputAppUrl.value = state.config.appUrl;
  settingsDrawer.classList.toggle('hidden');
});

btnSettingsCancel.addEventListener('click', () => settingsDrawer.classList.add('hidden'));

btnSettingsSave.addEventListener('click', async () => {
  state.config = await saveConfig({ apiUrl: inputApiUrl.value, appUrl: inputAppUrl.value });
  inputApiUrl.value = state.config.apiUrl;
  inputAppUrl.value = state.config.appUrl;
  settingsDrawer.classList.add('hidden');
  toast('Saved local URLs');
  await connectAndRefresh();
});

// Smart Dual Drop Routing:
// - When already on Save/Drop -> Image/File, NEVER cover Box 1 & Box 2 with an overlay (drop directly into either box!).
// - When on another tab, show a split 2-half overlay so user chooses Normal Asset vs Licensed Asset cleanly.
let dragDepth = 0;
function hasImageOrFilePayload(dt) {
  if (!dt?.types) return false;
  return (
    dt.types.includes('Files') ||
    dt.types.includes('text/uri-list') ||
    dt.types.includes('text/html')
  );
}

function isOnMediaSubtab() {
  return state.activeTabId === 'clip' && tabs.clip.getMode() === 'media';
}

function hideOverlay() {
  dragDepth = 0;
  dropOverlay.classList.add('hidden');
  overlayDropNormal.classList.remove('drop-overlay-hover');
  overlayDropLicensed.classList.remove('drop-overlay-hover');
}

window.addEventListener('dragenter', (e) => {
  if (!hasImageOrFilePayload(e.dataTransfer)) return;
  dragDepth += 1;
  if (!isOnMediaSubtab()) {
    dropOverlay.classList.remove('hidden');
  }
});

window.addEventListener('dragover', (e) => {
  if (!hasImageOrFilePayload(e.dataTransfer)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (e) => {
  if (e.relatedTarget === null) {
    hideOverlay();
    return;
  }
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) hideOverlay();
});

window.addEventListener('dragend', hideOverlay);

overlayDropNormal.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  overlayDropNormal.classList.add('drop-overlay-hover');
});
overlayDropNormal.addEventListener('dragleave', () => overlayDropNormal.classList.remove('drop-overlay-hover'));
overlayDropNormal.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  hideOverlay();
  switchTab('clip');
  tabs.clip.setMode('media');
  await tabs.media.handleDrop(e.dataTransfer);
});

overlayDropLicensed.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  overlayDropLicensed.classList.add('drop-overlay-hover');
});
overlayDropLicensed.addEventListener('dragleave', () => overlayDropLicensed.classList.remove('drop-overlay-hover'));
overlayDropLicensed.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  hideOverlay();
  switchTab('clip');
  tabs.clip.setMode('media');
  await tabs.licensed.handleDrop(e.dataTransfer);
});

window.addEventListener('drop', (e) => {
  hideOverlay();
  if (!hasImageOrFilePayload(e.dataTransfer)) return;
  e.preventDefault();
  if (isOnMediaSubtab()) {
    toast('Drop directly inside Box 1 (Normal) or Box 2 (Licensed)', 'err');
  }
});

window.addEventListener('paste', async (e) => {
  const items = Array.from(e.clipboardData?.items || []);
  const imageFiles = items
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (imageFiles.length === 0) return;
  e.preventDefault();
  if (tabs.licensed.isOpen() && tabs.licensed.acceptPastedImage(imageFiles[0])) {
    return;
  }
  switchTab('clip');
  tabs.clip.setMode('media');
  await tabs.media.uploadPastedFiles(imageFiles);
});

chrome.tabs.onActivated.addListener(() => refreshActiveTab());
chrome.tabs.onUpdated.addListener((_id, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.title || changeInfo.status === 'complete')) {
    refreshActiveTab();
  }
});
if (chrome.windows?.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener(() => refreshActiveTab());
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  if (changes.pendingClip?.newValue) {
    await checkPendingClip();
  }
  if (changes.projectBookmarks) {
    await tabs.links.onBookmarksChanged();
  }
  if (changes.activeProject?.newValue !== undefined && changes.activeProject.newValue !== state.activeProject) {
    state.activeProject = changes.activeProject.newValue;
    renderActiveProjectPill();
    await notifyProjectChange();
  }
});

window.setInterval(() => pollActiveProjectSync(), 2500);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pollActiveProjectSync();
});
window.addEventListener('focus', () => pollActiveProjectSync());

async function bootstrap() {
  state.config = await getConfig();
  state.activeProject = state.config.activeProject;
  applyTheme(state.config.theme);
  await refreshActiveTab();
  await connectAndRefresh();
  await checkPendingClip();
}

bootstrap();

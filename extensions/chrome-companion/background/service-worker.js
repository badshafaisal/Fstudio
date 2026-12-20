import { BADGE_CLEAR_ALARM } from '../shared/constants.js';
import {
  addProjectBookmark,
  getConfig,
  saveConfig,
  setPendingClip,
} from '../shared/storage.js';
import {
  createFileUnique,
  findPreferredFolder,
  getActiveProject,
  getProjectsTree,
  saveResearchItem,
  startDownload,
} from '../shared/api.js';

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: false })
  .catch(() => {});

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    const parentId = 'fstudio-root';
    chrome.contextMenus.create({
      id: parentId,
      title: 'Fstudio Companion',
      contexts: ['page', 'selection', 'link', 'image', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'open-panel',
      parentId,
      title: 'Open Fstudio Side Panel',
      contexts: ['page', 'selection', 'link', 'image', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'save-selection-clip',
      parentId,
      title: 'Save / Import selection in Panel…',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'save-selection-quick',
      parentId,
      title: 'Quick-save selection to Scripts',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'sep-1',
      parentId,
      type: 'separator',
      contexts: ['page', 'link', 'image', 'video', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'save-research',
      parentId,
      title: 'Save to Research Hub (Auto-Categorize)',
      contexts: ['page', 'link', 'video'],
    });
    chrome.contextMenus.create({
      id: 'pin-page-link',
      parentId,
      title: 'Pin page / chat to Project Links',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: 'dl-video',
      parentId,
      title: 'Queue video download in Fstudio',
      contexts: ['page', 'link', 'video'],
    });
    chrome.contextMenus.create({
      id: 'dl-audio',
      parentId,
      title: 'Queue audio (WAV) in Fstudio',
      contexts: ['page', 'link', 'audio'],
    });
    chrome.contextMenus.create({
      id: 'dl-image',
      parentId,
      title: 'Save image to Fstudio',
      contexts: ['image'],
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: false })
    .catch(() => {});
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === BADGE_CLEAR_ALARM) {
    await chrome.action.setBadgeText({ text: '' }).catch(() => {});
  }
});

async function flashBadge(text, color) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color });
    await chrome.action.setBadgeText({ text });
    await chrome.alarms.clear(BADGE_CLEAR_ALARM);
    chrome.alarms.create(BADGE_CLEAR_ALARM, { delayInMinutes: 0.5 });
  } catch {
    // Ignore badge errors
  }
}

function notify(title, message) {
  chrome.notifications.create(`fs_${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title,
    message: String(message || '').slice(0, 220),
  });
}

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function resolveActiveProjectNode(apiUrl) {
  const [tree, activeResp] = await Promise.all([
    getProjectsTree(apiUrl),
    getActiveProject(apiUrl).catch(() => ({ project_path: '' })),
  ]);
  const projects = (tree.items || []).filter((item) => item.type === 'folder');
  if (projects.length === 0) {
    throw new Error('No Fstudio projects found. Create a project in Fstudio first.');
  }
  const serverPath = String(activeResp?.project_path || '').trim();
  const found = projects.find((p) => p.path === serverPath);
  if (!found) {
    throw new Error('No project is open in Fstudio. Open a project in Fstudio first before saving.');
  }
  await saveConfig({ activeProject: found.path });
  return found;
}

function isHttpUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function openFloatingCompanionWindow(sourceWindowId) {
  const popupUrl = chrome.runtime.getURL('sidepanel/sidepanel.html?mode=window');
  const allTabs = await chrome.tabs.query({});
  const existing = allTabs.find((t) => typeof t.url === 'string' && t.url.startsWith(popupUrl));
  if (existing?.windowId) {
    await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    if (existing.id) await chrome.tabs.update(existing.id, { active: true }).catch(() => {});
    return;
  }
  const createOpts = {
    url: popupUrl,
    type: 'popup',
    width: 390,
    height: 780,
    focused: true,
  };
  if (sourceWindowId) {
    try {
      const win = await chrome.windows.get(sourceWindowId);
      if (typeof win.left === 'number' && typeof win.width === 'number') {
        createOpts.left = Math.max(0, win.left + win.width - 10);
      }
      if (typeof win.top === 'number') {
        createOpts.top = Math.max(0, win.top);
      }
      if (typeof win.height === 'number' && win.height >= 480) {
        createOpts.height = Math.min(920, win.height);
      }
    } catch {
      // Use default popup placement
    }
  }
  await chrome.windows.create(createOpts);
}

// Call sidePanel.open synchronously inside the user gesture before any await.
// Chrome does not support sidePanel inside installed PWA ("app") windows,
// so if sidePanel.open rejects we open a floating companion popup beside it.
function openCompanionPanel(tab) {
  const windowId = tab?.windowId;
  if (!windowId) return openFloatingCompanionWindow(undefined);
  try {
    return chrome.sidePanel.open({ windowId }).catch(() => openFloatingCompanionWindow(windowId));
  } catch {
    return openFloatingCompanionWindow(windowId);
  }
}

chrome.action.onClicked.addListener((tab) => {
  openCompanionPanel(tab).catch(() => {});
});

async function readLiveVideoSeconds(tab) {
  if (!tab?.id || !isHttpUrl(tab.url || '')) return 0;
  try {
    const u = new URL(tab.url);
    if (!u.hostname.includes('youtube.com') && !u.hostname.includes('youtu.be')) return 0;
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const v = document.querySelector('video');
        return v && Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : 0;
      },
    });
    return Number(results?.[0]?.result || 0);
  } catch {
    return 0;
  }
}

async function quickSaveUrlToResearch(url, title, tab = null) {
  if (!isHttpUrl(url)) throw new Error('Only http/https webpages can be saved to Research Hub.');
  const config = await getConfig();
  const startSec = tab && tab.url === url ? await readLiveVideoSeconds(tab) : 0;
  try {
    const project = await resolveActiveProjectNode(config.apiUrl, config.activeProject);
    const res = await saveResearchItem(config.apiUrl, {
      project_path: project.path,
      url,
      title: title || '',
      start_sec: startSec > 0 ? startSec : null,
      fetch_metadata: true,
    });
    const cat = String(res?.item?.source_category || 'web').toUpperCase();
    await flashBadge('RES', '#14b8a6');
    notify(
      res?.duplicate ? 'Updated in Research Hub' : `Saved to Research Hub (${cat})`,
      `${project.name}: ${res?.item?.title || title || url}`
    );
  } catch {
    // Graceful offline fallback: still keep the link in local project bookmarks!
    const fallbackProject = config.activeProject || 'default';
    await addProjectBookmark(fallbackProject, { title: title || url, url });
    await flashBadge('PIN', '#f5b947');
    notify('Saved Locally (Fstudio offline)', title || url);
  }
}

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'open-side-panel') {
    openCompanionPanel(tab).catch(() => {});
    return;
  }
  if (command === 'save-to-research') {
    try {
      let targetTab = tab;
      if (!targetTab?.url) {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        targetTab = active;
      }
      await quickSaveUrlToResearch(targetTab?.url || '', targetTab?.title || '', targetTab);
    } catch (err) {
      await flashBadge('ERR', '#f67373');
      notify('Research Save Failed', err?.message || 'Could not save current tab.');
    }
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const id = info.menuItemId;

  if (id === 'open-panel') {
    await openCompanionPanel(tab).catch(() => {});
    return;
  }

  if (id === 'save-selection-clip') {
    const openPromise = openCompanionPanel(tab).catch(() => {});
    await setPendingClip({
      text: info.selectionText || '',
      sourceUrl: info.pageUrl || tab?.url || '',
      sourceTitle: tab?.title || '',
      mode: 'auto',
    });
    await openPromise;
    return;
  }

  try {
    const config = await getConfig();

    if (id === 'save-selection-quick') {
      const text = String(info.selectionText || '').trim();
      if (!text) throw new Error('No text selected.');
      const project = await resolveActiveProjectNode(config.apiUrl, config.activeProject);
      const folder = findPreferredFolder(project, ['01_Scripts_and_Prompts', 'Scripts', '']);
      const saved = await createFileUnique(config.apiUrl, folder, `clip_${timestampSlug()}`, '.md', text);
      await flashBadge('OK', '#14b8a6');
      notify('Saved to Fstudio', saved.path || `Saved in ${folder}`);
      return;
    }

    if (id === 'save-research') {
      const targetUrl = info.linkUrl || info.srcUrl || tab?.url || info.pageUrl || '';
      const targetTitle = info.linkUrl ? '' : tab?.title || '';
      await quickSaveUrlToResearch(targetUrl, targetTitle, tab);
      return;
    }

    if (id === 'pin-page-link') {
      const pageUrl = tab?.url || info.pageUrl || '';
      if (!isHttpUrl(pageUrl)) throw new Error('Only http/https pages can be pinned.');
      const projectPath = config.activeProject || (await resolveActiveProjectNode(config.apiUrl, '')).path;
      await addProjectBookmark(projectPath, { title: tab?.title || pageUrl, url: pageUrl });
      await flashBadge('PIN', '#14b8a6');
      notify('Pinned to Project', `${projectPath}: ${tab?.title || pageUrl}`);
      return;
    }

    if (id === 'dl-video' || id === 'dl-audio' || id === 'dl-image') {
      const targetUrl =
        id === 'dl-image'
          ? info.srcUrl
          : info.linkUrl || info.srcUrl || info.pageUrl || tab?.url || '';
      if (!isHttpUrl(targetUrl)) throw new Error('No valid http/https media URL found.');
      const project = await resolveActiveProjectNode(config.apiUrl, config.activeProject);
      const mediaType = id === 'dl-video' ? 'video' : id === 'dl-audio' ? 'audio' : 'image';
      const preferred =
        mediaType === 'video'
          ? ['02_Videos/Downloads', '02_Videos', '']
          : mediaType === 'audio'
          ? ['03_Audio/Music', '03_Audio', '']
          : ['04_Images_and_Thumbnails', '04_Images', ''];
      const folder = findPreferredFolder(project, preferred);
      const mode = mediaType === 'audio' ? 'audio_wav' : mediaType === 'image' ? 'image_auto' : null;
      await startDownload(config.apiUrl, {
        url: targetUrl,
        media_type: mediaType,
        target_folder: folder,
        create_subfolder: '',
        mode,
        quality: 'best',
        keep_original: false,
      });
      await flashBadge('DL', '#53b8ff');
      notify('Queued in Fstudio', `${mediaType.toUpperCase()} → ${folder}`);
    }
  } catch (err) {
    await flashBadge('ERR', '#f67373');
    notify('Fstudio Companion Error', err?.message || 'Action failed.');
  }
});

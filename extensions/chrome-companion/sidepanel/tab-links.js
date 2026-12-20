import {
  deleteResearchItem,
  listResearchItems,
  saveResearchItem,
} from '../shared/api.js';
import { AI_SITES } from '../shared/constants.js';
import {
  addProjectBookmark,
  getProjectBookmarks,
  removeProjectBookmark,
} from '../shared/storage.js';
import { $, clear, el, openOrFocusUrl } from './dom.js';

const CAT_BADGE = {
  youtube: 'YT',
  wikipedia: 'WIKI',
  archives: 'ARCH',
  social: 'SOC',
  ai_chat: 'AI',
  website: 'WEB',
};

function isHttp(url) {
  return typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'));
}

function shortHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function readYoutubeCurrentSec(tab) {
  if (!tab?.id || !isHttp(tab.url || '')) return 0;
  try {
    const h = new URL(tab.url).hostname.toLowerCase();
    if (!h.includes('youtube.com') && !h.includes('youtu.be')) return 0;
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const v = document.querySelector('video');
        return v && Number.isFinite(v.currentTime) ? Math.floor(v.currentTime) : 0;
      },
    });
    return Number(res?.[0]?.result || 0);
  } catch {
    return 0;
  }
}

export function initLinksTab(ctx) {
  const aiGrid = $('ai-launch-grid');
  const curTitle = $('current-tab-title');
  const curUrl = $('current-tab-url');
  const inputQuickNote = $('input-research-quick-note');
  const selectQuickCat = $('select-research-quick-cat');
  const selectFilterCat = $('select-links-cat-filter');
  const btnPin = $('btn-pin-current');
  const btnSendDl = $('btn-send-current-dl');
  const formAdd = $('form-add-link');
  const inputTitle = $('input-link-title');
  const inputUrl = $('input-link-url');
  const listEl = $('bookmarks-list');
  const countEl = $('links-count');

  for (const site of AI_SITES) {
    aiGrid.appendChild(
      el('button', {
        type: 'button',
        className: 'ai-pill',
        text: site.label,
        title: `Open ${site.url} (Shift+click for new tab)`,
        onClick: async (e) => {
          try {
            await openOrFocusUrl(site.url, { matchHost: site.match, forceNew: e.shiftKey });
          } catch {
            // Ignore tab open errors
          }
        },
      })
    );
  }

  function researchApiReady() {
    return Boolean(ctx.state.online && ctx.state.activeProject && ctx.hasFeature('research_hub'));
  }

  function renderCurrentTab(tab) {
    const url = tab?.url || '';
    const valid = isHttp(url);
    curTitle.textContent = valid ? tab.title || shortHost(url) : 'No webpage active';
    curUrl.textContent = valid ? url : 'Open YouTube, Wikipedia, Gemini, or any http(s) tab';
    curUrl.title = valid ? url : '';
    btnPin.disabled = !valid || !ctx.state.activeProject;
    btnSendDl.disabled = !valid || !ctx.state.activeProject;
  }

  let renderSeq = 0;

  async function renderLinks() {
    const seq = ++renderSeq;
    const project = ctx.state.activeProject;
    if (!project) {
      clear(listEl);
      countEl.textContent = '0';
      listEl.appendChild(el('div', { className: 'empty-state', text: 'Select a project to save Research links.' }));
      return;
    }

    const catFilter = selectFilterCat.value || 'all';
    let items = [];
    let usingResearchApi = false;

    if (researchApiReady()) {
      try {
        const res = await listResearchItems(ctx.state.config.apiUrl, project, catFilter);
        items = Array.isArray(res?.items) ? res.items : [];
        usingResearchApi = true;
      } catch {
        usingResearchApi = false;
      }
    }

    if (!usingResearchApi) {
      const local = await getProjectBookmarks(project);
      items = local.map((b) => ({
        id: b.id,
        title: b.title,
        url: b.url,
        domain: shortHost(b.url),
        source_category: 'website',
        media_subtype: 'link',
        _localOnly: true,
      }));
    }

    if (seq !== renderSeq || project !== ctx.state.activeProject) return;
    clear(listEl);
    countEl.textContent = String(items.length);

    if (items.length === 0) {
      listEl.appendChild(
        el('div', {
          className: 'empty-state',
          text:
            catFilter === 'all'
              ? 'No research links yet. Open any YouTube video, Wikipedia page, or site and click "+ Save to Research".'
              : `No saved links in "${catFilter}" yet.`,
        })
      );
      return;
    }

    for (const item of items.slice(0, 40)) {
      const catTag = item._localOnly
        ? 'LOCAL'
        : item.media_subtype === 'short'
        ? 'SHORT'
        : CAT_BADGE[item.source_category] || 'WEB';

      const row = el('div', { className: 'list-item' }, [
        el(
          'button',
          {
            type: 'button',
            className: 'list-item-btn',
            title: item.url,
            onClick: async (e) => {
              try {
                await openOrFocusUrl(item.url, { forceNew: e.shiftKey });
              } catch {
                // Ignore
              }
            },
          },
          [
            el('div', { className: 'text-strong truncate', text: item.title || item.domain || item.url }),
            el('div', {
              className: 'muted-xs mono truncate',
              text: `[${catTag}] ${item.author || item.domain || shortHost(item.url)}`,
            }),
          ]
        ),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '×',
          title: 'Remove link',
          'aria-label': `Remove ${item.title || item.url}`,
          onClick: async () => {
            try {
              if (item._localOnly) await removeProjectBookmark(project, item.id);
              else await deleteResearchItem(ctx.state.config.apiUrl, item.id);
              await renderLinks();
              ctx.toast('Removed from Research Hub');
            } catch (err) {
              ctx.toast(err.message, 'err');
            }
          },
        }),
      ]);
      listEl.appendChild(row);
    }
  }

  async function saveLinkUnified({ url, title = '', notes = '', sourceCategory = null, tab = null }) {
    if (!ctx.state.activeProject) {
      ctx.toast('Select a project first', 'err');
      return;
    }
    if (!isHttp(url)) {
      ctx.toast('Only http(s) URLs can be saved', 'err');
      return;
    }
    if (researchApiReady()) {
      const startSec = tab && tab.url === url ? await readYoutubeCurrentSec(tab) : 0;
      const res = await saveResearchItem(ctx.state.config.apiUrl, {
        project_path: ctx.state.activeProject,
        url,
        title,
        notes,
        source_category: sourceCategory || null,
        start_sec: startSec > 0 ? startSec : null,
        fetch_metadata: true,
      });
      const cat = String(res?.item?.source_category || 'web').toUpperCase();
      ctx.toast(
        res?.duplicate
          ? `Already saved — updated (${cat})`
          : `Saved to Research Hub (${cat})${startSec > 0 ? ` @${startSec}s` : ''}!`
      );
      await renderLinks();
      return;
    }
    // Graceful fallback if offline or before Fstudio restarts with research_hub
    await addProjectBookmark(ctx.state.activeProject, { title: title || shortHost(url), url });
    await renderLinks();
    ctx.toast(
      ctx.state.online
        ? 'Pinned locally (restart Fstudio to enable Research Hub sync)'
        : 'Saved locally (Fstudio offline)'
    );
  }

  btnPin.addEventListener('click', async () => {
    if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
    const tab = ctx.state.currentTab;
    if (!tab?.url || !isHttp(tab.url)) return;
    btnPin.disabled = true;
    btnPin.textContent = 'Saving…';
    try {
      await saveLinkUnified({
        url: tab.url,
        title: tab.title || '',
        notes: inputQuickNote.value.trim(),
        sourceCategory: selectQuickCat.value || null,
        tab,
      });
      inputQuickNote.value = '';
      selectQuickCat.value = '';
    } catch (err) {
      ctx.toast(err.message, 'err');
    } finally {
      btnPin.disabled = false;
      btnPin.textContent = '+ Save to Research';
    }
  });

  btnSendDl.addEventListener('click', () => {
    const url = ctx.state.currentTab?.url;
    if (isHttp(url)) ctx.sendUrlToDownloader(url);
  });

  selectFilterCat.addEventListener('change', () => renderLinks());

  formAdd.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveLinkUnified({
        url: inputUrl.value.trim(),
        title: inputTitle.value.trim(),
      });
      inputTitle.value = '';
      inputUrl.value = '';
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  });

  return {
    onProjectChange: async () => {
      renderCurrentTab(ctx.state.currentTab);
      await renderLinks();
    },
    onTabChange: (tab) => renderCurrentTab(tab),
    onBookmarksChanged: () => renderLinks(),
  };
}

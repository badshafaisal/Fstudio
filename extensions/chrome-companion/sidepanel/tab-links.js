import { AI_SITES } from '../shared/constants.js';
import {
  addProjectBookmark,
  getProjectBookmarks,
  removeProjectBookmark,
} from '../shared/storage.js';
import { $, clear, el, openOrFocusUrl } from './dom.js';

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

export function initLinksTab(ctx) {
  const aiGrid = $('ai-launch-grid');
  const curTitle = $('current-tab-title');
  const curUrl = $('current-tab-url');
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
        onClick: (e) => {
          openOrFocusUrl(site.url, { matchHost: site.match, forceNew: e.shiftKey }).catch(() => {});
        },
      })
    );
  }

  function renderCurrentTab(tab) {
    const url = tab?.url || '';
    const valid = isHttp(url);
    curTitle.textContent = valid ? tab.title || shortHost(url) : 'No webpage active';
    curUrl.textContent = valid ? url : 'Open Gemini, ChatGPT, or any http(s) tab';
    curUrl.title = valid ? url : '';
    btnPin.disabled = !valid || !ctx.state.activeProject;
    btnSendDl.disabled = !valid || !ctx.state.activeProject;
  }

  let renderSeq = 0;

  async function renderBookmarks() {
    const seq = ++renderSeq;
    const project = ctx.state.activeProject;
    if (!project) {
      clear(listEl);
      countEl.textContent = '0';
      listEl.appendChild(el('div', { className: 'empty-state', text: 'Select a project to pin AI chats & links.' }));
      return;
    }
    const items = await getProjectBookmarks(project);
    if (seq !== renderSeq || project !== ctx.state.activeProject) return;
    clear(listEl);
    countEl.textContent = String(items.length);
    if (items.length === 0) {
      listEl.appendChild(
        el('div', {
          className: 'empty-state',
          text: 'No pinned links yet. Open a Gemini or ChatGPT chat and click "+ Pin to Project".',
        })
      );
      return;
    }
    for (const item of items) {
      const row = el('div', { className: 'list-item' }, [
        el(
          'button',
          {
            type: 'button',
            className: 'list-item-btn',
            title: item.url,
            onClick: (e) => openOrFocusUrl(item.url, { forceNew: e.shiftKey }).catch(() => {}),
          },
          [
            el('div', { className: 'text-strong truncate', text: item.title }),
            el('div', { className: 'muted-xs mono truncate', text: shortHost(item.url) }),
          ]
        ),
        el('button', {
          type: 'button',
          className: 'icon-btn',
          text: '×',
          title: 'Remove link',
          'aria-label': `Remove ${item.title}`,
          onClick: async () => {
            await removeProjectBookmark(project, item.id);
            await renderBookmarks();
            ctx.toast('Removed link');
          },
        }),
      ]);
      listEl.appendChild(row);
    }
  }

  btnPin.addEventListener('click', async () => {
    const tab = ctx.state.currentTab;
    if (!tab?.url || !isHttp(tab.url)) return;
    try {
      await addProjectBookmark(ctx.state.activeProject, {
        title: tab.title || shortHost(tab.url),
        url: tab.url,
      });
      await renderBookmarks();
      ctx.toast('Pinned to project');
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  });

  btnSendDl.addEventListener('click', () => {
    const url = ctx.state.currentTab?.url;
    if (isHttp(url)) {
      ctx.sendUrlToDownloader(url);
    }
  });

  formAdd.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await addProjectBookmark(ctx.state.activeProject, {
        title: inputTitle.value,
        url: inputUrl.value,
      });
      inputTitle.value = '';
      inputUrl.value = '';
      await renderBookmarks();
      ctx.toast('Link added');
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  });

  return {
    onProjectChange: async () => {
      renderCurrentTab(ctx.state.currentTab);
      await renderBookmarks();
    },
    onTabChange: (tab) => renderCurrentTab(tab),
    onBookmarksChanged: () => renderBookmarks(),
  };
}

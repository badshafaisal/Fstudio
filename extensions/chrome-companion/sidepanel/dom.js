export function $(id) {
  return document.getElementById(id);
}

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function populateSelect(selectEl, options, selectedValue = '') {
  clear(selectEl);
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    selectEl.appendChild(o);
  }
  if (selectedValue && options.some((o) => o.value === selectedValue)) {
    selectEl.value = selectedValue;
  } else if (options.length > 0) {
    selectEl.value = options[0].value;
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1000) return `${n} B`;
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)} KB`;
  return `${(n / 1_000_000).toFixed(2)} MB`;
}

export function createToaster(toastEl) {
  let timer = null;
  return (message, tone = 'ok', ms = 3200) => {
    toastEl.textContent = String(message || '');
    toastEl.className = `toast ${tone === 'err' ? 'toast-err' : 'toast-ok'}`;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, ms);
  };
}

export const IS_FLOATING_WINDOW = new URLSearchParams(location.search).get('mode') === 'window';

export async function openOrFocusUrl(targetUrl, { matchHost = '', matchOrigin = '', forceNew = false } = {}) {
  const extOrigin = `chrome-extension://${chrome.runtime.id}`;
  const query = IS_FLOATING_WINDOW ? {} : { currentWindow: true };

  if (!forceNew) {
    const tabs = (await chrome.tabs.query(query)).filter(
      (t) => typeof t.url === 'string' && !t.url.startsWith(extOrigin)
    );
    const focusTab = async (tab) => {
      await chrome.tabs.update(tab.id, { active: true });
      if (IS_FLOATING_WINDOW && tab.windowId) {
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
    };
    const exact = tabs.find((t) => t.url === targetUrl);
    if (exact?.id) return focusTab(exact);
    if (matchOrigin) {
      const byOrigin = tabs.find((t) => t.url.startsWith(`${matchOrigin}/`) || t.url === matchOrigin);
      if (byOrigin?.id) return focusTab(byOrigin);
    }
    if (matchHost) {
      const byHost = tabs.find((t) => {
        try {
          return new URL(t.url).hostname === matchHost;
        } catch {
          return false;
        }
      });
      if (byHost?.id) return focusTab(byHost);
    }
  }

  if (IS_FLOATING_WINDOW) {
    const normals = await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
    if (normals.length > 0 && normals[0].id) {
      await chrome.tabs.create({ windowId: normals[0].id, url: targetUrl, active: true });
      await chrome.windows.update(normals[0].id, { focused: true }).catch(() => {});
      return;
    }
    await chrome.windows.create({ url: targetUrl, type: 'normal', focused: true });
    return;
  }

  await chrome.tabs.create({ url: targetUrl, active: true });
}

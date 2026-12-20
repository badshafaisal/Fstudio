/**
 * Direct bridge between Fstudio Companion Side Panel and live AI chat tabs
 * (Gemini, ChatGPT, Claude, Google AI Studio, Perplexity).
 * Falls back cleanly to clipboard copy when the active tab is not a supported chat page.
 */

function isInjectableUrl(url = '') {
  return typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'));
}

export async function insertTextIntoAiChat(tab, text) {
  const payload = String(text || '');
  if (!payload.trim()) return { ok: false, mode: 'empty' };

  if (tab?.id && isInjectableUrl(tab.url)) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [payload],
        func: (incoming) => {
          const selectors = [
            // Gemini
            'rich-textarea div.ql-editor[contenteditable="true"]',
            'div.ql-editor[contenteditable="true"]',
            // ChatGPT
            '#prompt-textarea',
            'div#prompt-textarea[contenteditable="true"]',
            // Claude / ProseMirror
            'div.ProseMirror[contenteditable="true"]',
            // Google AI Studio / Perplexity / generic
            'textarea[placeholder*="Enter" i]',
            'textarea[placeholder*="Ask" i]',
            'textarea[placeholder*="Message" i]',
            'textarea[aria-label*="prompt" i]',
            '[contenteditable="true"][role="textbox"]',
            'textarea',
          ];

          const isVisible = (node) => {
            if (!node) return false;
            const rect = node.getBoundingClientRect();
            return rect.width > 40 && rect.height > 16;
          };

          let target = null;
          for (const sel of selectors) {
            const match = Array.from(document.querySelectorAll(sel)).find(isVisible);
            if (match) {
              target = match;
              break;
            }
          }
          if (!target) return { injected: false };

          target.focus();
          if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
            const existing = target.value || '';
            const next = existing.trim() ? `${existing}\n\n${incoming}` : incoming;
            const proto = Object.getPrototypeOf(target);
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(target, next);
            else target.value = next;
            target.dispatchEvent(new Event('input', { bubbles: true }));
            target.dispatchEvent(new Event('change', { bubbles: true }));
            return { injected: true };
          }

          // ContentEditable rich editor (Gemini / ChatGPT / Claude)
          const sel = window.getSelection();
          if (sel) {
            const range = document.createRange();
            range.selectNodeContents(target);
            range.collapse(false);
            sel.removeAllRanges();
            sel.addRange(range);
          }
          const existing = (target.innerText || '').trim();
          const toInsert = existing ? `\n\n${incoming}` : incoming;
          const ok = document.execCommand && document.execCommand('insertText', false, toInsert);
          if (!ok) {
            target.textContent = existing ? `${existing}\n\n${incoming}` : incoming;
            target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: toInsert }));
          }
          return { injected: true };
        },
      });
      if (results?.[0]?.result?.injected) {
        return { ok: true, mode: 'injected' };
      }
    } catch {
      // Fall through to clipboard fallback
    }
  }

  try {
    await navigator.clipboard.writeText(payload);
    return { ok: true, mode: 'clipboard' };
  } catch {
    return { ok: false, mode: 'failed' };
  }
}

export async function grabLatestAiReply(tab) {
  if (!tab?.id || !isInjectableUrl(tab.url)) {
    throw new Error('Open Gemini, ChatGPT, or Claude in your active tab first.');
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const host = location.hostname.toLowerCase();
      const selectorGroups = host.includes('gemini.google.com')
        ? ['model-response .markdown', 'message-content .markdown', '.model-response-text', 'model-response']
        : host.includes('chatgpt.com') || host.includes('openai.com')
        ? ['[data-message-author-role="assistant"] .markdown', '[data-message-author-role="assistant"]']
        : host.includes('claude.ai')
        ? ['.font-claude-message', '[data-testid="chat-message-content"]']
        : ['[data-message-author-role="assistant"]', '.model-response-text', 'article .prose', '.markdown'];

      for (const sel of selectorGroups) {
        const nodes = Array.from(document.querySelectorAll(sel));
        for (let i = nodes.length - 1; i >= 0; i -= 1) {
          const text = (nodes[i].innerText || '').trim();
          if (text.length >= 12) {
            return { text, source: host };
          }
        }
      }
      return { text: '', source: host };
    },
  });
  const res = results?.[0]?.result;
  if (!res?.text) {
    throw new Error('No AI reply found on the active tab. Open a Gemini/ChatGPT conversation first.');
  }
  return res;
}

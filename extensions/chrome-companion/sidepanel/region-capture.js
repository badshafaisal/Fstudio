/**
 * Universal Webpage Screenshot Engine (Fstudio Companion v1.5.1).
 * Works identically on BOTH standard window-scrolling websites AND modern inner-scroll
 * SPAs (NARA, Gemini, ChatGPT, Angular/React app shells):
 * - Auto-detects the real primary scrollable container (never leaves blank white slices!).
 * - Safely hides ONLY small top/bottom fixed/sticky navbars after frame 0 (never hides
 *   the page content wrapper or scroller!).
 * - Respects Chrome's MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND quota automatically.
 */

import { injectScrollableRegionSelector } from './page-selector.js';
import { dataUrlToFile } from './proof-stamp.js';

const CAPTURE_MIN_INTERVAL_MS = 580;
const MAX_STITCH_SLICES = 25;
const MAX_CANVAS_HEIGHT_PX = 16000;

let lastCaptureAtMs = 0;

function isCapturableUrl(url) {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return false;
  try {
    const u = new URL(url);
    if (u.hostname === 'chrome.google.com' || u.hostname === 'chromewebstore.google.com') return false;
    return true;
  } catch {
    return false;
  }
}

function timestampSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function throttledCaptureVisibleTab(windowId) {
  const wait = CAPTURE_MIN_INTERVAL_MS - (Date.now() - lastCaptureAtMs);
  if (wait > 0) await delay(wait);
  lastCaptureAtMs = Date.now();
  return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
}

export async function requestCapturePermission() {
  try {
    return await chrome.permissions.contains({ origins: ['<all_urls>'] });
  } catch {
    return true;
  }
}

async function decodeImage(blob) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob);
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode captured image'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export function computeCropPixels(rect, bitmapW, bitmapH) {
  const vw = Math.max(1, Number(rect.viewportW) || bitmapW);
  const vh = Math.max(1, Number(rect.viewportH) || bitmapH);
  const scaleX = bitmapW / vw;
  const scaleY = bitmapH / vh;

  const sx = Math.max(0, Math.min(bitmapW - 1, Math.round((Number(rect.x) || 0) * scaleX)));
  const sy = Math.max(0, Math.min(bitmapH - 1, Math.round((Number(rect.y) || 0) * scaleY)));
  const sw = Math.max(1, Math.min(bitmapW - sx, Math.round((Number(rect.width) || 0) * scaleX)));
  const sh = Math.max(1, Math.min(bitmapH - sy, Math.round((Number(rect.height) || 0) * scaleY)));
  return { sx, sy, sw, sh };
}

/**
 * Pure vertical slice planner (exported for automated unit testing).
 * Guarantees zero overlap and zero gaps even on the final clamped scroll slice.
 */
export function computeStitchSlices(docY, selH, viewportH, docH) {
  const vh = Math.max(1, Math.floor(viewportH));
  const totalH = Math.max(1, Math.floor(docH));
  const startY = Math.max(0, Math.min(totalH - 1, Math.floor(docY)));
  const endY = Math.max(startY + 1, Math.min(totalH, Math.ceil(docY + selH)));
  const maxScrollY = Math.max(0, totalH - vh);

  const slices = [];
  let cursor = startY;
  while (cursor < endY && slices.length < MAX_STITCH_SLICES) {
    const scrollY = Math.min(cursor, maxScrollY);
    const sliceTopInVp = cursor - scrollY;
    const sliceEndDoc = Math.min(endY, scrollY + vh);
    const sliceHeight = sliceEndDoc - cursor;
    if (sliceHeight <= 0) break;
    slices.push({
      scrollY,
      docStartY: cursor,
      sliceTopInVp,
      sliceHeight,
      destOffsetY: cursor - startY,
    });
    cursor = sliceEndDoc;
  }
  return slices;
}

/**
 * Detects and tags the page's primary scrollable container (`window` OR inner SPA container).
 * Self-contained for chrome.scripting.executeScript.
 */
function initScrollerAndReadMetrics() {
  const TAG = 'data-fstudio-scroller';
  const prev = document.querySelector(`[${TAG}]`);
  if (prev) prev.removeAttribute(TAG);

  const docEl = document.scrollingElement || document.documentElement;
  const htmlOv = getComputedStyle(document.documentElement).overflowY;
  const bodyOv = document.body ? getComputedStyle(document.body).overflowY : 'visible';
  const docOverflow = Math.max(0, docEl.scrollHeight - window.innerHeight);
  const docScrollable = docOverflow > 20 && htmlOv !== 'hidden' && bodyOv !== 'hidden';

  let bestInner = null;
  let bestInnerOverflow = 0;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const all = document.querySelectorAll('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el === document.documentElement) continue;
    if (el === document.body && docScrollable && docEl === document.body) continue;
    const ov = el.scrollHeight - el.clientHeight;
    if (ov <= 40) continue;
    const st = getComputedStyle(el);
    if (st.overflowY !== 'auto' && st.overflowY !== 'scroll' && st.overflowY !== 'overlay') continue;
    const r = el.getBoundingClientRect();
    if (r.width < vw * 0.45 || r.height < vh * 0.35) continue;
    if (ov > bestInnerOverflow) {
      bestInnerOverflow = ov;
      bestInner = el;
    }
  }

  if (bestInner && (!docScrollable || bestInnerOverflow > docOverflow + 60)) {
    bestInner.setAttribute(TAG, '1');
    const r = bestInner.getBoundingClientRect();
    const vpLeft = Math.max(0, Math.round(r.left));
    const vpTop = Math.max(0, Math.round(r.top));
    const vpW = Math.max(1, Math.min(Math.round(r.width), vw - vpLeft));
    const vpH = Math.max(1, Math.min(Math.round(r.height), vh - vpTop));
    return {
      isWindow: false,
      origScrollX: bestInner.scrollLeft,
      origScrollY: bestInner.scrollTop,
      winW: vw,
      winH: vh,
      vpLeft,
      vpTop,
      vpW,
      vpH,
      contentW: Math.max(bestInner.scrollWidth, vpW),
      contentH: Math.max(bestInner.scrollHeight, vpH),
      dpr: window.devicePixelRatio || 1,
    };
  }

  return {
    isWindow: true,
    origScrollX: window.scrollX,
    origScrollY: window.scrollY,
    winW: vw,
    winH: vh,
    vpLeft: 0,
    vpTop: 0,
    vpW: vw,
    vpH: vh,
    contentW: Math.max(docEl.scrollWidth, vw),
    contentH: Math.max(docEl.scrollHeight, vh),
    dpr: window.devicePixelRatio || 1,
  };
}

/**
 * Scrolls the tagged scroller (window OR inner SPA container) and hides ONLY small
 * fixed/sticky navbars/footers on frames > 0 (never hides the scroller or its ancestors!).
 */
function scrollAndPrepFrame(targetX, targetY, hideBars) {
  return new Promise((resolve) => {
    const TAG = 'data-fstudio-scroller';
    const MARK = 'data-fstudio-prev-vis';
    const inner = document.querySelector(`[${TAG}]`);

    if (hideBars) {
      const vh = window.innerHeight;
      const all = document.querySelectorAll('*');
      for (let i = 0; i < all.length; i += 1) {
        const el = all[i];
        if (el.hasAttribute(MARK)) continue;
        if (inner && (el === inner || el.contains(inner))) continue;
        const pos = getComputedStyle(el).position;
        if (pos !== 'fixed' && pos !== 'sticky') continue;
        const r = el.getBoundingClientRect();
        const isSmallEdgeBar =
          r.height > 0 &&
          r.height <= Math.min(160, vh * 0.25) &&
          (r.top <= 48 || r.bottom >= vh - 48);
        if (isSmallEdgeBar) {
          el.setAttribute(MARK, el.style.visibility || '');
          el.style.visibility = 'hidden';
        }
      }
    }

    if (inner) {
      inner.scrollLeft = targetX;
      inner.scrollTop = targetY;
    } else {
      window.scrollTo({ left: targetX, top: targetY, behavior: 'instant' });
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setTimeout(() => {
          if (inner) {
            const r = inner.getBoundingClientRect();
            resolve({
              scrollX: inner.scrollLeft,
              scrollY: inner.scrollTop,
              winW: window.innerWidth,
              winH: window.innerHeight,
              vpLeft: Math.max(0, r.left),
              vpTop: Math.max(0, r.top),
              vpW: Math.max(1, Math.min(r.width, window.innerWidth - Math.max(0, r.left))),
              vpH: Math.max(1, Math.min(r.height, window.innerHeight - Math.max(0, r.top))),
            });
          } else {
            resolve({
              scrollX: window.scrollX,
              scrollY: window.scrollY,
              winW: window.innerWidth,
              winH: window.innerHeight,
              vpLeft: 0,
              vpTop: 0,
              vpW: window.innerWidth,
              vpH: window.innerHeight,
            });
          }
        }, 70);
      });
    });
  });
}

function restorePageAfterCapture(origX, origY) {
  const TAG = 'data-fstudio-scroller';
  const MARK = 'data-fstudio-prev-vis';
  const hidden = document.querySelectorAll(`[${MARK}]`);
  for (let i = 0; i < hidden.length; i += 1) {
    const el = hidden[i];
    el.style.visibility = el.getAttribute(MARK) || '';
    el.removeAttribute(MARK);
  }
  const inner = document.querySelector(`[${TAG}]`);
  if (inner) {
    inner.scrollLeft = origX;
    inner.scrollTop = origY;
    inner.removeAttribute(TAG);
  } else {
    window.scrollTo({ left: origX, top: origY, behavior: 'instant' });
  }
}

export async function captureScrollableRect(
  tab,
  selRect,
  { prefix = 'capture', includeTopHeader = false, onProgress = null } = {}
) {
  if (!tab?.id || !tab?.windowId || !isCapturableUrl(tab.url || '')) {
    throw new Error('Open a normal http(s) webpage tab first.');
  }

  const [{ result: m }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: initScrollerAndReadMetrics,
  });

  const targetX = Math.max(0, Math.min(m.contentW - 1, Math.floor(selRect.x || 0)));
  const targetW = Math.max(1, Math.min(m.vpW, Math.ceil(selRect.width || m.vpW)));
  const targetY = Math.max(0, Math.min(m.contentH - 1, Math.floor(selRect.y || 0)));
  const maxCssH = Math.floor(MAX_CANVAS_HEIGHT_PX / Math.max(1, m.dpr));
  const targetH = Math.max(1, Math.min(m.contentH - targetY, maxCssH, Math.ceil(selRect.height || m.contentH)));
  const headerCssH = includeTopHeader && !m.isWindow && m.vpTop > 0 ? m.vpTop : 0;

  const slices = computeStitchSlices(targetY, targetH, m.vpH, m.contentH);
  if (slices.length === 0) throw new Error('Could not compute capture area');

  let outCanvas = null;
  let outCtx = null;
  let scaleX = 1;
  let scaleY = 1;
  let headerPx = 0;
  let actualDrawnBottomPx = 0;

  try {
    for (let i = 0; i < slices.length; i += 1) {
      const s = slices[i];
      if (slices.length > 1) onProgress?.(i + 1, slices.length);

      const [{ result: actual }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: scrollAndPrepFrame,
        args: [targetX, s.scrollY, i > 0],
      });

      const dataUrl = await throttledCaptureVisibleTab(tab.windowId);
      const frameFile = dataUrlToFile(dataUrl, `slice_${i}.png`);
      if (!frameFile) throw new Error('Could not decode captured frame');
      const bitmap = await decodeImage(frameFile);

      try {
        if (!outCanvas) {
          scaleX = bitmap.width / Math.max(1, actual.winW);
          scaleY = bitmap.height / Math.max(1, actual.winH);
          headerPx = Math.round(headerCssH * scaleY);
          outCanvas = document.createElement('canvas');
          outCanvas.width = Math.max(1, Math.round(targetW * scaleX));
          outCanvas.height = Math.max(
            1,
            Math.min(MAX_CANVAS_HEIGHT_PX, headerPx + Math.round(targetH * scaleY))
          );
          outCtx = outCanvas.getContext('2d');
          if (!outCtx) throw new Error('Canvas unavailable');

          if (headerPx > 0) {
            const hx = Math.max(0, Math.round(actual.vpLeft * scaleX));
            const hw = Math.min(outCanvas.width, bitmap.width - hx);
            outCtx.drawImage(bitmap, hx, 0, hw, headerPx, 0, 0, hw, headerPx);
            actualDrawnBottomPx = headerPx;
          }
        }

        // Guard: if page refused to scroll further past what is visible in the container, stop cleanly!
        const sliceTopInContainer = s.docStartY - actual.scrollY;
        if (sliceTopInContainer >= actual.vpH - 1) break;

        const visibleAvailCss = Math.min(s.sliceHeight, actual.vpH - Math.max(0, sliceTopInContainer));
        if (visibleAvailCss <= 0) break;

        const sx = Math.max(
          0,
          Math.min(bitmap.width - 1, Math.round((actual.vpLeft + Math.max(0, targetX - actual.scrollX)) * scaleX))
        );
        const sy = Math.max(
          0,
          Math.min(bitmap.height - 1, Math.round((actual.vpTop + Math.max(0, sliceTopInContainer)) * scaleY))
        );
        const sw = Math.max(1, Math.min(bitmap.width - sx, outCanvas.width));
        const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(visibleAvailCss * scaleY)));
        const dy = headerPx + Math.round(s.destOffsetY * scaleY);
        const dh = Math.min(sh, outCanvas.height - dy);
        if (dh > 0) {
          outCtx.drawImage(bitmap, sx, sy, sw, dh, 0, dy, sw, dh);
          actualDrawnBottomPx = Math.max(actualDrawnBottomPx, dy + dh);
        }
      } finally {
        if (bitmap && typeof bitmap.close === 'function') bitmap.close();
      }
    }
  } finally {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: restorePageAfterCapture,
        args: [m.origScrollX, m.origScrollY],
      });
    } catch {
      // Ignore if tab closed mid-capture
    }
  }

  // Trim any undrawn bottom margin cleanly (never output blank white tail!)
  let finalCanvas = outCanvas;
  if (actualDrawnBottomPx > 0 && actualDrawnBottomPx < outCanvas.height - 2) {
    finalCanvas = document.createElement('canvas');
    finalCanvas.width = outCanvas.width;
    finalCanvas.height = actualDrawnBottomPx;
    finalCanvas.getContext('2d')?.drawImage(outCanvas, 0, 0, outCanvas.width, actualDrawnBottomPx, 0, 0, outCanvas.width, actualDrawnBottomPx);
  }

  const blob = await canvasToPngBlob(finalCanvas);
  if (!blob) throw new Error('Could not encode stitched screenshot');
  const file = new File([blob], `${prefix}_${timestampSlug()}.png`, { type: 'image/png' });
  return {
    cancelled: false,
    tooSmall: false,
    file,
    width: finalCanvas.width,
    height: finalCanvas.height,
    sizeBytes: file.size,
    slicesCount: slices.length,
    tabUrl: tab.url || '',
  };
}

export async function captureFullPage(tab, { prefix = 'fullpage', onProgress = null } = {}) {
  if (!tab?.id || !tab?.windowId || !isCapturableUrl(tab.url || '')) {
    throw new Error('Open a normal http(s) webpage tab first.');
  }
  const [{ result: m }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: initScrollerAndReadMetrics,
  });
  return captureScrollableRect(
    tab,
    { x: 0, y: 0, width: m.vpW, height: m.contentH },
    { prefix, includeTopHeader: true, onProgress }
  );
}

export async function captureTabRegion(tab, { prefix = 'capture', onProgress = null } = {}) {
  if (!tab?.id || !tab?.windowId || !isCapturableUrl(tab.url || '')) {
    throw new Error('Open a normal http(s) webpage tab first (Chrome internal pages cannot be captured).');
  }
  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: injectScrollableRegionSelector,
  });
  const sel = results?.[0]?.result;
  if (!sel || sel.cancelled) return { cancelled: true };
  if (sel.tooSmall) return { tooSmall: true };
  if (sel.fullPage) {
    return captureFullPage(tab, { prefix, onProgress });
  }
  return captureScrollableRect(tab, sel, { prefix, onProgress });
}

export async function captureFullVisibleTab(tab, { prefix = 'tab_capture' } = {}) {
  if (!tab?.windowId || !isCapturableUrl(tab.url || '')) {
    throw new Error('Open a normal http(s) webpage tab first.');
  }
  const fullDataUrl = await throttledCaptureVisibleTab(tab.windowId);
  const file = dataUrlToFile(fullDataUrl, `${prefix}_${timestampSlug()}.png`);
  if (!file) throw new Error('Could not encode tab screenshot');
  return { file, tabUrl: tab.url || '' };
}

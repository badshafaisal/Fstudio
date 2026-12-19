/**
 * Universal Scrollable Region Selector (Fstudio Companion v1.5.1).
 * - Uses a viewport-locked `position: fixed` host (NEVER inflates documentHeight or
 *   causes empty blue/white void on 100vh Angular/React SPAs like NARA, Gemini, ChatGPT!).
 * - Auto-detects the page's real primary scroller (window OR inner overflow-y container).
 * - Tracks selection in scroller-content coordinates, projects smoothly onto viewport on
 *   scroll, forwards mouse-wheel events straight to the scroller, and provides top/bottom/
 *   left/right handles to extend tall selections across multiple screens effortlessly.
 */
export function injectScrollableRegionSelector() {
  return new Promise((resolve) => {
    const HOST_ID = '__fstudio_region_selector__';
    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();

    // Detect whether the page scrolls on window OR inside an inner SPA container (NARA, Gemini, body-scroll, custom tags)
    const findPrimaryScroller = () => {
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
        if (el === document.documentElement || el.id === HOST_ID) continue;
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
        return { isWindow: false, el: bestInner };
      }
      return { isWindow: true, el: docEl };
    };

    const scroller = findPrimaryScroller();
    const getScrollX = () => (scroller.isWindow ? window.scrollX : scroller.el.scrollLeft);
    const getScrollY = () => (scroller.isWindow ? window.scrollY : scroller.el.scrollTop);
    const scrollTargetBy = (dx, dy) => {
      if (scroller.isWindow) window.scrollBy(dx, dy);
      else {
        scroller.el.scrollLeft += dx;
        scroller.el.scrollTop += dy;
      }
    };
    const getVpBounds = () => {
      if (scroller.isWindow) {
        return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
      }
      const r = scroller.el.getBoundingClientRect();
      const left = Math.max(0, r.left);
      const top = Math.max(0, r.top);
      return {
        left,
        top,
        width: Math.max(1, Math.min(r.width, window.innerWidth - left)),
        height: Math.max(1, Math.min(r.height, window.innerHeight - top)),
      };
    };
    const getContentW = () =>
      scroller.isWindow
        ? Math.max(scroller.el.scrollWidth, window.innerWidth)
        : Math.max(scroller.el.scrollWidth, scroller.el.clientWidth);
    const getContentH = () =>
      scroller.isWindow
        ? Math.max(scroller.el.scrollHeight, window.innerHeight)
        : Math.max(scroller.el.scrollHeight, scroller.el.clientHeight);

    const root = document.createElement('div');
    root.id = HOST_ID;
    root.style.cssText = [
      'all: initial',
      'position: fixed',
      'top: 0',
      'left: 0',
      'width: 100vw',
      'height: 100vh',
      'z-index: 2147483646',
      'cursor: crosshair',
      'user-select: none',
      'background: rgba(8, 12, 18, 0.24)',
      'overflow: hidden',
      'font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    ].join(';');

    const hud = document.createElement('div');
    hud.style.cssText = [
      'position: fixed',
      'top: 14px',
      'left: 50%',
      'transform: translateX(-50%)',
      'z-index: 2147483647',
      'display: flex',
      'align-items: center',
      'gap: 8px',
      'padding: 7px 12px',
      'border-radius: 9999px',
      'background: rgba(12, 16, 22, 0.95)',
      'border: 1px solid rgba(34, 211, 197, 0.6)',
      'color: #f2f2f6',
      'font-size: 12px',
      'font-weight: 600',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45)',
      'cursor: default',
      'white-space: nowrap',
    ].join(';');

    const makeBtn = (label, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        primary
          ? 'background: #14b8a6; color: #041d1b; border: 1px solid #22d3c5'
          : 'background: rgba(255,255,255,0.09); color: #f2f2f6; border: 1px solid rgba(255,255,255,0.2)',
        'border-radius: 6px',
        'padding: 3px 9px',
        'font-size: 11px',
        'font-weight: 700',
        'cursor: pointer',
      ].join(';');
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      return b;
    };

    const hudText = document.createElement('span');
    hudText.textContent = 'Drag to select (wheel or drag edge to scroll) · Esc to cancel';
    const btnConfirm = makeBtn('✓ Capture', true);
    btnConfirm.style.display = 'none';
    const btnRedraw = makeBtn('Redraw', false);
    btnRedraw.style.display = 'none';
    const btnFullPage = makeBtn('Full Page', false);
    const btnCancel = makeBtn('Cancel', false);

    hud.appendChild(hudText);
    hud.appendChild(btnConfirm);
    hud.appendChild(btnRedraw);
    hud.appendChild(btnFullPage);
    hud.appendChild(btnCancel);

    // Selection box projected onto fixed viewport (never stretches page height!)
    const box = document.createElement('div');
    box.style.cssText = [
      'position: fixed',
      'display: none',
      'border: 2px solid #22d3c5',
      'background: rgba(34, 211, 197, 0.10)',
      'box-sizing: border-box',
      'cursor: move',
    ].join(';');

    const dimPill = document.createElement('div');
    dimPill.style.cssText = [
      'position: absolute',
      'right: 6px',
      'top: 6px',
      'padding: 2px 7px',
      'border-radius: 4px',
      'background: rgba(12, 16, 22, 0.92)',
      'border: 1px solid rgba(34, 211, 197, 0.6)',
      'color: #22d3c5',
      'font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      'font-size: 11px',
      'font-weight: 700',
      'pointer-events: none',
      'white-space: nowrap',
    ].join(';');
    box.appendChild(dimPill);

    const handles = {};
    const handleSpecs = [
      ['n', 'top: -6px; left: 50%; transform: translateX(-50%); width: 48px; height: 10px; cursor: ns-resize'],
      ['s', 'bottom: -6px; left: 50%; transform: translateX(-50%); width: 48px; height: 10px; cursor: ns-resize'],
      ['w', 'left: -6px; top: 50%; transform: translateY(-50%); width: 10px; height: 48px; cursor: ew-resize'],
      ['e', 'right: -6px; top: 50%; transform: translateY(-50%); width: 10px; height: 48px; cursor: ew-resize'],
    ];
    for (const [edge, posCss] of handleSpecs) {
      const h = document.createElement('div');
      h.dataset.edge = edge;
      h.style.cssText = [
        'position: absolute',
        posCss,
        'background: #22d3c5',
        'border: 1px solid #041d1b',
        'border-radius: 9999px',
        'box-shadow: 0 2px 6px rgba(0,0,0,0.45)',
      ].join(';');
      box.appendChild(h);
      handles[edge] = h;
    }

    root.appendChild(box);
    root.appendChild(hud);
    document.documentElement.appendChild(root);

    // Coordinates stored relative to the detected primary scroller's content!
    let rect = { left: 0, top: 0, right: 0, bottom: 0 };
    let hasBox = false;
    let mode = '';
    let anchorX = 0;
    let anchorY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let startRect = null;
    let scrollRaf = 0;
    let settled = false;

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    const clientToContent = (clientX, clientY) => {
      const vp = getVpBounds();
      return {
        x: clamp(clientX - vp.left + getScrollX(), 0, getContentW()),
        y: clamp(clientY - vp.top + getScrollY(), 0, getContentH()),
      };
    };

    const renderBox = () => {
      const vp = getVpBounds();
      const l = Math.min(rect.left, rect.right);
      const t = Math.min(rect.top, rect.bottom);
      const w = Math.abs(rect.right - rect.left);
      const h = Math.abs(rect.bottom - rect.top);
      const screenL = vp.left + l - getScrollX();
      const screenT = vp.top + t - getScrollY();
      box.style.display = 'block';
      box.style.left = `${screenL}px`;
      box.style.top = `${screenT}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
      dimPill.textContent = `${Math.round(w)} × ${Math.round(h)} px`;
      // Keep dimPill visible inside viewport when top of box scrolls off-screen
      const pillOffset = screenT < 54 ? Math.min(Math.max(0, 54 - screenT), Math.max(0, h - 28)) : 6;
      dimPill.style.top = `${pillOffset}px`;
    };

    const stopAutoScroll = () => {
      if (scrollRaf) {
        cancelAnimationFrame(scrollRaf);
        scrollRaf = 0;
      }
    };

    const applyPointerAt = (clientX, clientY) => {
      lastClientX = clientX;
      lastClientY = clientY;
      const pt = clientToContent(clientX, clientY);
      if (mode === 'draw') {
        rect = { left: anchorX, top: anchorY, right: pt.x, bottom: pt.y };
      } else if (mode === 'n') {
        rect.top = clamp(pt.y, 0, rect.bottom - 12);
      } else if (mode === 's') {
        rect.bottom = clamp(pt.y, rect.top + 12, getContentH());
      } else if (mode === 'w') {
        rect.left = clamp(pt.x, 0, rect.right - 12);
      } else if (mode === 'e') {
        rect.right = clamp(pt.x, rect.left + 12, getContentW());
      } else if (mode === 'move' && startRect) {
        const dx = pt.x - anchorX;
        const dy = pt.y - anchorY;
        const w = startRect.right - startRect.left;
        const h = startRect.bottom - startRect.top;
        const nl = clamp(startRect.left + dx, 0, Math.max(0, getContentW() - w));
        const nt = clamp(startRect.top + dy, 0, Math.max(0, getContentH() - h));
        rect = { left: nl, top: nt, right: nl + w, bottom: nt + h };
      }
      renderBox();
    };

    const tickAutoScroll = () => {
      if (!mode) {
        scrollRaf = 0;
        return;
      }
      const vp = getVpBounds();
      const edgeZone = 60;
      let dy = 0;
      if (lastClientY > vp.top + vp.height - edgeZone) {
        dy = Math.ceil(((lastClientY - (vp.top + vp.height - edgeZone)) / edgeZone) * 22) + 5;
      } else if (lastClientY < vp.top + edgeZone) {
        dy = -Math.ceil(((vp.top + edgeZone - lastClientY) / edgeZone) * 22) - 5;
      }
      if (dy !== 0) {
        scrollTargetBy(0, dy);
        applyPointerAt(lastClientX, lastClientY);
      }
      scrollRaf = requestAnimationFrame(tickAutoScroll);
    };

    const onAnyScroll = () => {
      if (hasBox || mode) renderBox();
    };

    const onWheel = (e) => {
      // Forward wheel scrolling seamlessly even when cursor is over the overlay or dragging!
      e.preventDefault();
      scrollTargetBy(e.deltaX, e.deltaY);
      if (mode) applyPointerAt(lastClientX, lastClientY);
      else if (hasBox) renderBox();
    };

    const cleanup = (result) => {
      if (settled) return;
      settled = true;
      stopAutoScroll();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('scroll', onAnyScroll, true);
      root.remove();
      resolve(result);
    };

    const confirmCurrentBox = () => {
      const l = Math.min(rect.left, rect.right);
      const t = Math.min(rect.top, rect.bottom);
      const w = Math.abs(rect.right - rect.left);
      const h = Math.abs(rect.bottom - rect.top);
      if (!hasBox || w < 8 || h < 8) {
        cleanup({ tooSmall: true });
        return;
      }
      cleanup({
        cancelled: false,
        fullPage: false,
        x: Math.round(l),
        y: Math.round(t),
        width: Math.round(w),
        height: Math.round(h),
      });
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cleanup({ cancelled: true });
      } else if (e.key === 'Enter' && hasBox) {
        e.preventDefault();
        e.stopPropagation();
        confirmCurrentBox();
      }
    };

    const onPointerMove = (e) => {
      if (!mode) return;
      applyPointerAt(e.clientX, e.clientY);
    };

    const onPointerUp = (e) => {
      if (!mode) return;
      applyPointerAt(e.clientX, e.clientY);
      mode = '';
      stopAutoScroll();
      const l = Math.min(rect.left, rect.right);
      const t = Math.min(rect.top, rect.bottom);
      const r = Math.max(rect.left, rect.right);
      const b = Math.max(rect.top, rect.bottom);
      rect = { left: l, top: t, right: r, bottom: b };
      if (r - l >= 8 && b - t >= 8) {
        hasBox = true;
        renderBox();
        root.style.pointerEvents = 'none';
        root.style.background = 'transparent';
        box.style.pointerEvents = 'auto';
        hud.style.pointerEvents = 'auto';
        btnConfirm.style.display = 'inline-block';
        btnRedraw.style.display = 'inline-block';
        hudText.textContent = 'Scroll & drag edges to extend, then ✓ Capture (or Enter)';
      } else {
        box.style.display = 'none';
      }
    };

    root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || hud.contains(e.target)) return;
      e.preventDefault();
      const edge = e.target?.dataset?.edge;
      const pt = clientToContent(e.clientX, e.clientY);
      anchorX = pt.x;
      anchorY = pt.y;
      if (edge && handles[edge]) {
        mode = edge;
      } else if (hasBox && e.target === box) {
        mode = 'move';
        startRect = { ...rect };
      } else {
        mode = 'draw';
        hasBox = false;
        rect = { left: anchorX, top: anchorY, right: anchorX, bottom: anchorY };
      }
      applyPointerAt(e.clientX, e.clientY);
      stopAutoScroll();
      scrollRaf = requestAnimationFrame(tickAutoScroll);
    });

    root.addEventListener('wheel', onWheel, { passive: false });
    box.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      cleanup({ cancelled: true });
    });

    btnConfirm.addEventListener('click', (e) => {
      e.stopPropagation();
      confirmCurrentBox();
    });
    btnRedraw.addEventListener('click', (e) => {
      e.stopPropagation();
      hasBox = false;
      box.style.display = 'none';
      btnConfirm.style.display = 'none';
      btnRedraw.style.display = 'none';
      root.style.pointerEvents = 'auto';
      root.style.background = 'rgba(8, 12, 18, 0.24)';
      hudText.textContent = 'Drag to select (wheel or drag edge to scroll) · Esc to cancel';
    });
    btnFullPage.addEventListener('click', (e) => {
      e.stopPropagation();
      cleanup({ cancelled: false, fullPage: true });
    });
    btnCancel.addEventListener('click', (e) => {
      e.stopPropagation();
      cleanup({ cancelled: true });
    });

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('scroll', onAnyScroll, true);
  });
}

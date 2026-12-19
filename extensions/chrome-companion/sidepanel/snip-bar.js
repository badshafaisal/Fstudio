/**
 * Quick Screenshot Snip Bar controller for Fstudio Companion v1.4.0.
 * Lets user drag-select any webpage region and immediately:
 * - Copy to clipboard (paste into Gemini/ChatGPT/Docs)
 * - Save original PNG directly into active Fstudio project Assets/
 * - Send directly to Box 2 Licensed Proof (auto-stamps URL + UTC WebP!)
 * - Download .png file locally
 */

import { findPreferredFolder, uploadFiles } from '../shared/api.js';
import { $ } from './dom.js';
import {
  captureFullPage,
  captureTabRegion,
  requestCapturePermission,
} from './region-capture.js';

const DEFAULT_ASSET_FOLDERS = ['04_Images_and_Thumbnails/Assets', '04_Images_and_Thumbnails'];

export function initSnipBar(ctx) {
  const btnTopSnip = $('btn-quick-snip');
  const btnTopFullPage = $('btn-quick-fullpage');
  const btnMediaSnip = $('btn-media-snip');
  const btnMediaFullPage = $('btn-media-fullpage');
  const card = $('snip-preview-card');
  const thumb = $('snip-preview-img');
  const metaLabel = $('snip-preview-meta');
  const btnClose = $('btn-snip-close');
  const btnAgain = $('btn-snip-again');
  const btnCopy = $('btn-snip-copy');
  const btnSaveAsset = $('btn-snip-save');
  const btnUseProof = $('btn-snip-proof');
  const btnDownload = $('btn-snip-download');

  let currentFile = null;
  let currentUrl = '';
  let previewObjUrl = '';
  let busy = false;

  function clearPreview() {
    if (previewObjUrl) URL.revokeObjectURL(previewObjUrl);
    previewObjUrl = '';
    currentFile = null;
    currentUrl = '';
    thumb.removeAttribute('src');
    card.classList.add('hidden');
  }

  function showPreview(result) {
    if (previewObjUrl) URL.revokeObjectURL(previewObjUrl);
    currentFile = result.file;
    currentUrl = result.tabUrl || '';
    previewObjUrl = URL.createObjectURL(result.file);
    thumb.src = previewObjUrl;
    const kb = Math.max(1, Math.round(result.sizeBytes / 1024));
    metaLabel.textContent = `${result.width}×${result.height} · ${kb} KB`;
    btnSaveAsset.disabled = !(ctx.state.online && ctx.state.activeProject);
    card.classList.remove('hidden');
  }

  async function runCapture(mode = 'region') {
    if (busy) return;
    const granted = await requestCapturePermission();
    if (!granted) {
      ctx.toast('Reload extension and allow "On all sites" access to capture pages', 'err');
      return;
    }

    busy = true;
    try {
      if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
      const tab = ctx.state.currentTab;
      const onProgress = (cur, total) => ctx.toast(`Capturing full page (${cur}/${total})…`);
      const result =
        mode === 'fullpage'
          ? await captureFullPage(tab, { prefix: 'fullpage', onProgress })
          : await captureTabRegion(tab, { prefix: 'snip', onProgress });
      if (result.cancelled) return;
      if (result.tooSmall) {
        ctx.toast('Selection too small — drag a box around the area', 'err');
        return;
      }
      showPreview(result);
      ctx.toast(`Captured ${result.width}×${result.height} — Copy, Save, or Use as Proof!`);
    } catch (err) {
      ctx.toast(err.message || 'Could not capture webpage', 'err');
    } finally {
      busy = false;
    }
  }

  async function copySnipToClipboard() {
    if (!currentFile) return;
    try {
      const pngBlob = currentFile.type === 'image/png'
        ? currentFile
        : new Blob([await currentFile.arrayBuffer()], { type: 'image/png' });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      ctx.toast('Copied screenshot to clipboard!');
    } catch {
      ctx.toast('Clipboard blocked — click Download or Save Asset instead', 'err');
    }
  }

  async function saveSnipToProject() {
    if (!currentFile) return;
    if (!ctx.state.online || !ctx.state.activeProject) {
      ctx.toast('Connect to Fstudio & select a project first', 'err');
      return;
    }
    btnSaveAsset.disabled = true;
    btnSaveAsset.textContent = 'Saving…';
    try {
      const projectNode = ctx.getActiveProjectNode();
      const folder = findPreferredFolder(projectNode, DEFAULT_ASSET_FOLDERS) || ctx.state.activeProject;
      await uploadFiles(ctx.state.config.apiUrl, folder, [currentFile]);
      ctx.toast(`Saved screenshot to Assets/: ${currentFile.name}`);
      await ctx.refreshTree();
    } catch (err) {
      ctx.toast(err.message || 'Could not save screenshot', 'err');
    } finally {
      btnSaveAsset.disabled = !(ctx.state.online && ctx.state.activeProject);
      btnSaveAsset.textContent = 'Save Asset';
    }
  }

  async function sendSnipToProof() {
    if (!currentFile || !ctx.attachSnipAsProof) return;
    const file = currentFile;
    const url = currentUrl;
    clearPreview();
    await ctx.attachSnipAsProof(file, url);
  }

  function downloadSnipLocally() {
    if (!currentFile) return;
    const dlUrl = URL.createObjectURL(currentFile);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = currentFile.name || 'screenshot.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 3000);
    ctx.toast(`Downloaded ${currentFile.name}`);
  }

  btnTopSnip.addEventListener('click', () => runCapture('region'));
  btnTopFullPage.addEventListener('click', () => runCapture('fullpage'));
  btnMediaSnip.addEventListener('click', (e) => {
    e.stopPropagation();
    runCapture('region');
  });
  btnMediaFullPage.addEventListener('click', (e) => {
    e.stopPropagation();
    runCapture('fullpage');
  });
  btnAgain.addEventListener('click', () => runCapture('region'));
  btnClose.addEventListener('click', clearPreview);
  btnCopy.addEventListener('click', copySnipToClipboard);
  btnSaveAsset.addEventListener('click', saveSnipToProject);
  btnUseProof.addEventListener('click', sendSnipToProof);
  btnDownload.addEventListener('click', downloadSnipLocally);

  return {
    onHealthChange: () => {
      btnSaveAsset.disabled = !(ctx.state.online && ctx.state.activeProject);
    },
  };
}

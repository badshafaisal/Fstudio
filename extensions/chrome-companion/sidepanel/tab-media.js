import {
  collectFolders,
  collectImageFiles,
  findPreferredFolder,
  getExistingFileNamesInFolder,
  startDownload,
  uploadFiles,
} from '../shared/api.js';
import { $, clear, el, openOrFocusUrl, populateSelect } from './dom.js';

const MIME_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
};

function tsSlug() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function sanitizeStem(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 70);
}

function splitNameExt(filename, mime) {
  const name = String(filename || '').trim();
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    return { stem: sanitizeStem(name.slice(0, dot)), ext: name.slice(dot).toLowerCase() };
  }
  const cleanMime = String(mime || '').split(';')[0].trim().toLowerCase();
  return { stem: sanitizeStem(name) || `image_${tsSlug()}`, ext: MIME_EXT[cleanMime] || '.bin' };
}

function makeUniqueFiles(rawFiles, existingNames, prefixRaw) {
  const used = new Set(existingNames);
  const prefix = sanitizeStem(prefixRaw);
  const out = [];
  rawFiles.forEach((file, idx) => {
    const parsed = splitNameExt(file.name, file.type);
    let stem = prefix
      ? rawFiles.length > 1
        ? `${prefix}_${idx + 1}`
        : prefix
      : !parsed.stem || parsed.stem.toLowerCase() === 'image'
      ? `image_${tsSlug()}`
      : parsed.stem;
    const ext = parsed.ext;
    let candidate = `${stem}${ext}`;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${stem}_${n}${ext}`;
      n += 1;
    }
    used.add(candidate.toLowerCase());
    out.push(candidate === file.name ? file : new File([file], candidate, { type: file.type || 'application/octet-stream' }));
  });
  return out;
}

function normalizeDroppedUrl(raw, baseUrl = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('data:image/')) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  if (baseUrl && (baseUrl.startsWith('http://') || baseUrl.startsWith('https://'))) {
    try {
      return new URL(s, baseUrl).href;
    } catch {
      return '';
    }
  }
  return '';
}

function extractDroppedUrl(dt, baseUrl = '') {
  const html = dt.getData('text/html') || '';
  if (html) {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const img = doc.querySelector('img');
      const src = img?.getAttribute('src') || img?.getAttribute('data-src') || '';
      const norm = normalizeDroppedUrl(src, baseUrl);
      if (norm) return norm;
    } catch {
      // Ignore malformed HTML
    }
  }
  const uriList = dt.getData('text/uri-list') || '';
  for (const line of uriList.split(/\r?\n/)) {
    const norm = normalizeDroppedUrl(line, baseUrl);
    if (norm && !line.trim().startsWith('#')) return norm;
  }
  const plain = dt.getData('text/plain') || '';
  return normalizeDroppedUrl(plain, baseUrl);
}

function dataUrlToFile(dataUrl) {
  const match = dataUrl.match(/^data:([^;,]+);base64,(.+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const ext = MIME_EXT[mime] || '.png';
  return new File([bytes], `image_${tsSlug()}${ext}`, { type: mime });
}

async function copyImageUrlToClipboard(rawUrl) {
  const res = await fetch(rawUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  let pngBlob = blob;
  if (blob.type !== 'image/png') {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close();
    pngBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}

export function initMediaTab(ctx) {
  const dropzone = $('media-dropzone');
  const fileInput = $('input-media-files');
  const btnBrowse = $('btn-media-browse');
  const btnPasteImg = $('btn-media-paste');
  const selectFolder = $('select-media-folder');
  const inputPrefix = $('input-media-prefix');
  const hintEl = $('media-hint');
  const statusEl = $('media-upload-status');
  const galleryCount = $('media-gallery-count');
  const galleryGrid = $('media-gallery-grid');

  let uploading = false;
  let gallerySeq = 0;

  function setStatus(text, isError = false) {
    if (!text) {
      statusEl.classList.add('hidden');
      statusEl.textContent = '';
      return;
    }
    statusEl.textContent = text;
    statusEl.className = isError ? 'danger-xs mt-1' : 'muted-xs mt-1';
  }

  function showHint(text) {
    if (!text) {
      hintEl.classList.add('hidden');
      hintEl.textContent = '';
      return;
    }
    hintEl.textContent = text;
    hintEl.classList.remove('hidden');
  }

  function updateControls() {
    const disabled = uploading || !ctx.state.online || !ctx.state.activeProject;
    btnBrowse.disabled = disabled;
    btnPasteImg.disabled = disabled;
  }

  function refreshFolders() {
    const project = ctx.getActiveProjectNode();
    if (!project) {
      populateSelect(selectFolder, [{ value: '', label: 'Select a project first' }]);
      updateControls();
      return;
    }
    const folders = collectFolders(project).map((f) => ({ value: f.path, label: f.label }));
    const preferred = findPreferredFolder(project, [
      '04_Images_and_Thumbnails/Assets',
      '04_Images_and_Thumbnails',
      '04_Images',
      '',
    ]);
    populateSelect(selectFolder, folders, preferred);
    updateControls();
  }

  function renderGallery() {
    const seq = ++gallerySeq;
    const project = ctx.getActiveProjectNode();
    if (seq !== gallerySeq) return;
    clear(galleryGrid);
    if (!project || !ctx.state.online) {
      galleryCount.textContent = '0';
      galleryGrid.appendChild(
        el('div', {
          className: 'empty-state',
          style: { gridColumn: '1 / -1' },
          text: project ? 'Connect to Fstudio to view images.' : 'Select a project to view its images.',
        })
      );
      return;
    }
    const images = collectImageFiles(project);
    galleryCount.textContent = String(images.length);
    if (images.length === 0) {
      galleryGrid.appendChild(
        el('div', {
          className: 'empty-state',
          style: { gridColumn: '1 / -1' },
          text: 'No images in this project yet. Drop or paste one above!',
        })
      );
      return;
    }
    for (const img of images.slice(0, 30)) {
      if (img.path.includes('/license_proof/')) continue;
      const isLicensed = img.path.includes('/Licensed_Assets/');
      const rawUrl = `${ctx.state.config.apiUrl}/api/projects/raw?path=${encodeURIComponent(img.path)}`;
      const tile = el('div', { className: 'img-tile', title: `${img.name} (${img.folderLabel})` }, [
        el('img', {
          src: rawUrl,
          alt: img.name,
          loading: 'lazy',
          className: 'img-thumb',
          onClick: () => openOrFocusUrl(rawUrl, { forceNew: true }).catch(() => {}),
        }),
        isLicensed ? el('span', { className: 'img-lic-pill', text: 'LIC' }) : null,
        el('button', {
          type: 'button',
          className: 'img-copy-btn',
          text: 'Copy',
          title: 'Copy PNG to clipboard — paste straight into Gemini or ChatGPT',
          onClick: async (e) => {
            e.stopPropagation();
            const btn = e.currentTarget;
            btn.textContent = '…';
            try {
              await copyImageUrlToClipboard(rawUrl);
              btn.textContent = 'Copied';
              ctx.toast(`Copied ${img.name} — press Ctrl+V in Gemini/ChatGPT!`);
              setTimeout(() => {
                btn.textContent = 'Copy';
              }, 1500);
            } catch (err) {
              btn.textContent = 'Copy';
              ctx.toast(`Could not copy image: ${err.message}`, 'err');
            }
          },
        }),
        el('div', { className: 'img-name truncate', text: img.name }),
      ]);
      galleryGrid.appendChild(tile);
    }
  }

  async function doUpload(fileList) {
    const rawFiles = Array.from(fileList || []).filter(Boolean);
    if (rawFiles.length === 0) return;
    if (!ctx.state.online || !ctx.state.activeProject) {
      ctx.toast('Connect to Fstudio and select a project first.', 'err');
      return;
    }
    showHint('');
    const project = ctx.getActiveProjectNode();
    const folder = selectFolder.value || project?.path || ctx.state.activeProject;
    const existing = getExistingFileNamesInFolder(project, folder);
    const uniqueFiles = makeUniqueFiles(rawFiles, existing, inputPrefix.value);

    uploading = true;
    updateControls();
    setStatus(`Uploading ${uniqueFiles.length} file${uniqueFiles.length === 1 ? '' : 's'}…`);
    try {
      const res = await uploadFiles(ctx.state.config.apiUrl, folder, uniqueFiles);
      const count = Array.isArray(res?.uploaded) ? res.uploaded.length : uniqueFiles.length;
      inputPrefix.value = '';
      setStatus(`Saved ${count} file${count === 1 ? '' : 's'} to ${folder}`);
      ctx.toast(`Uploaded ${count} file${count === 1 ? '' : 's'}!`);
      await ctx.refreshTree();
    } catch (err) {
      setStatus(err.message, true);
      ctx.toast(err.message, 'err');
    } finally {
      uploading = false;
      updateControls();
    }
  }

  async function handleDataTransfer(dt) {
    if (!dt) return false;
    if (dt.files && dt.files.length > 0) {
      await doUpload(dt.files);
      return true;
    }
    const url = extractDroppedUrl(dt, ctx.state.currentTab?.url || '');
    if (!url) return false;
    if (url.startsWith('data:image/')) {
      const file = dataUrlToFile(url);
      if (file) {
        await doUpload([file]);
        return true;
      }
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      showHint('');
      setStatus('Fetching dropped image…');
      try {
        const res = await fetch(url);
        if (res.ok) {
          const blob = await res.blob();
          if (blob.type && !blob.type.startsWith('text/html')) {
            const urlName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
            const file = new File([blob], urlName || `image_${tsSlug()}.png`, { type: blob.type });
            await doUpload([file]);
            return true;
          }
        }
      } catch {
        // Cross-origin blocked; try backend downloader next
      }
      if (ctx.hasFeature('downloader') && ctx.state.online && ctx.state.activeProject) {
        try {
          const folder = selectFolder.value || ctx.state.activeProject;
          await startDownload(ctx.state.config.apiUrl, {
            url,
            media_type: 'image',
            target_folder: folder,
            create_subfolder: '',
            mode: 'image_auto',
            quality: 'best',
            keep_original: false,
          });
          setStatus(`Queued image download → ${folder}`);
          ctx.toast('Queued image in URL Downloader!');
          return true;
        } catch {
          // Fall through to private-image hint
        }
      }
    }
    setStatus('');
    showHint('This site blocks direct drag (private/login image). Right-click the image → "Copy image", then click "Paste Image" or press Ctrl+V here.');
    ctx.toast('Use Copy image → Ctrl+V for private images', 'err');
    return true;
  }

  async function handleClipboardButton() {
    if (!navigator.clipboard?.read) {
      ctx.toast('Press Ctrl+V to paste an image', 'err');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      const files = [];
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          files.push(new File([blob], `image_${tsSlug()}${MIME_EXT[imgType] || '.png'}`, { type: imgType }));
        }
      }
      if (files.length === 0) {
        ctx.toast('No image in clipboard — right-click an image and click "Copy image"', 'err');
        return;
      }
      await doUpload(files);
    } catch {
      ctx.toast('Clipboard read blocked — press Ctrl+V anywhere in this panel', 'err');
    }
  }

  btnBrowse.addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  dropzone.addEventListener('click', () => {
    if (!btnBrowse.disabled) fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    if (fileInput.files?.length) {
      await doUpload(fileInput.files);
      fileInput.value = '';
    }
  });
  btnPasteImg.addEventListener('click', handleClipboardButton);

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    dropzone.classList.add('dropzone-active');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dropzone-active'));
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove('dropzone-active');
    await handleDataTransfer(e.dataTransfer);
  });

  return {
    onProjectChange: () => {
      refreshFolders();
      renderGallery();
    },
    onHealthChange: () => {
      updateControls();
      renderGallery();
    },
    handleDrop: handleDataTransfer,
    uploadPastedFiles: doUpload,
  };
}

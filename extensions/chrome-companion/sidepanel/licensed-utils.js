/**
 * Pure URL, drop, clipboard, and metadata-merge utilities for tab-licensed.js.
 */

export const MIME_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

export function todayIso() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isHttpUrl(raw) {
  return typeof raw === 'string' && (raw.startsWith('http://') || raw.startsWith('https://'));
}

export function sameUrlLoosely(a, b) {
  if (!a || !b) return false;
  return String(a).trim().replace(/\/+$/, '') === String(b).trim().replace(/\/+$/, '');
}

export function isDirectImageUrl(rawUrl) {
  const s = String(rawUrl || '').trim().toLowerCase();
  if (!s.startsWith('http://') && !s.startsWith('https://')) return false;
  try {
    const u = new URL(s);
    if (u.hostname === 'upload.wikimedia.org') return true;
    if (u.hostname.endsWith('wikimedia.org') && u.pathname.includes('/wiki/file:')) return false;
    return /\.(jpg|jpeg|png|webp|gif|tif|tiff|bmp|avif)$/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function isLocalAppUrl(rawUrl) {
  const s = String(rawUrl || '').trim().toLowerCase();
  if (!s) return true;
  if (!s.startsWith('http://') && !s.startsWith('https://')) return true;
  try {
    const h = new URL(s).hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h.endsWith('.local');
  } catch {
    return true;
  }
}

export function sameHost(urlA, urlB) {
  try {
    return new URL(urlA).hostname.toLowerCase() === new URL(urlB).hostname.toLowerCase();
  } catch {
    return false;
  }
}

export function sameBaseDomain(urlA, urlB) {
  try {
    const base = (u) => {
      const parts = new URL(u).hostname.toLowerCase().split('.').filter(Boolean);
      return parts.length >= 2 ? parts.slice(-2).join('.') : parts.join('.');
    };
    return base(urlA) === base(urlB);
  } catch {
    return false;
  }
}

export function extractFileNameFromUrl(rawUrl) {
  try {
    return decodeURIComponent(new URL(rawUrl).pathname.split('/').pop() || '');
  } catch {
    return '';
  }
}

export async function readClipboardImageFile(onToast) {
  if (!navigator.clipboard?.read) {
    onToast?.('Press Ctrl+V to paste image', 'err');
    return null;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const imgType = item.types.find((t) => t.startsWith('image/'));
      if (imgType) {
        const blob = await item.getType(imgType);
        return new File([blob], `pasted_${Date.now()}${MIME_EXT[imgType] || '.png'}`, { type: imgType });
      }
    }
    onToast?.('No image found in clipboard', 'err');
    return null;
  } catch {
    onToast?.('Click box and press Ctrl+V to paste', 'err');
    return null;
  }
}

export function buildLicensedCaptureFormData(fields) {
  const fd = new FormData();
  fd.append('project_path', fields.projectPath);
  if (fields.imageFile) fd.append('image_file', fields.imageFile, fields.imageFile.name || 'image.jpg');
  if (fields.proofFile) fd.append('proof_file', fields.proofFile, fields.proofFile.name || 'proof.webp');
  fd.append('file_name', fields.fileName);
  fd.append('video_time', fields.videoTime);
  fd.append('source_page_url', fields.sourcePageUrl);
  fd.append('original_source', fields.originalSource);
  fd.append('license_type', fields.licenseType);
  fd.append('download_date', fields.downloadDate);
  fd.append('author', fields.author);
  fd.append('changes_made', fields.changesMade);
  fd.append('proof_already_stamped', fields.proofAlreadyStamped ? 'true' : 'false');
  fd.append('image_download_url', fields.imageFile ? '' : fields.imageDownloadUrl);
  return fd;
}

export function applyMetaToLicensedInputs(meta, inputs, forceReplace) {
  if (meta.source_page_url) inputs.pageUrl.value = meta.source_page_url;
  if (meta.original_source && (forceReplace || !inputs.source.value.trim())) {
    inputs.source.value = meta.original_source;
  }
  if (forceReplace) {
    // Never retain stale license from a previous tab when switching to an unknown site
    inputs.license.value = meta.license_type || '';
  } else if (meta.license_type && !inputs.license.value.trim()) {
    inputs.license.value = meta.license_type;
  }
  if (meta.author && (forceReplace || !inputs.author.value.trim())) {
    inputs.author.value = meta.author;
  }
  const curName = inputs.fileName.value.trim();
  const isGenericName =
    !curName ||
    /^\d+px-/.test(curName) ||
    /^(pasted_|image_|licensed_image|snip_|capture_)/i.test(curName);
  if (meta.suggested_filename && isGenericName) {
    inputs.fileName.value = meta.suggested_filename;
  }
}

export function normalizeUrl(raw, baseUrl = '') {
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

export function normalizeManualPageUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  if (s.startsWith('//')) return `https:${s}`;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return `https://${s}`;
  return s;
}

export function extractDroppedImageUrl(dt, baseUrl = '') {
  const html = dt.getData('text/html') || '';
  if (html) {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const img = doc.querySelector('img');
      const src = img?.getAttribute('src') || img?.getAttribute('data-src') || '';
      const norm = normalizeUrl(src, baseUrl);
      if (norm) return norm;
    } catch {
      // Ignore malformed HTML
    }
  }
  const uri = (dt.getData('text/uri-list') || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#'));
  const normUri = normalizeUrl(uri, baseUrl);
  if (normUri) return normUri;
  return normalizeUrl(dt.getData('text/plain') || '', baseUrl);
}

export async function tryBrowserFetchImage(url, fallbackName = 'licensed_image.jpg') {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type || blob.type.startsWith('text/html') || blob.type.startsWith('application/json')) return null;
    let name = fallbackName;
    try {
      const urlName = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      if (urlName && urlName.includes('.')) name = urlName;
    } catch {
      // Keep fallback
    }
    if (!name.includes('.')) name = `${name}${MIME_EXT[blob.type] || '.jpg'}`;
    return new File([blob], name, { type: blob.type });
  } catch {
    return null;
  }
}

export function mergeDomAndApiMeta(domMeta, apiMeta, fallbackUrl) {
  const d = domMeta || {};
  const a = apiMeta || {};
  const license = d.license_type || a.license_type || '';
  const provider = a.provider || (d.parser ? d.parser.replace(/_dom$/, '') : 'generic');
  const warning = license
    ? d.warning || a.warning || ''
    : d.warning || a.warning || 'Website URL captured — License left Unverified (select or type manually).';
  return {
    provider,
    source_page_url: a.source_page_url || d.source_page_url || fallbackUrl,
    original_source: d.original_source || a.original_source || '',
    license_type: license,
    author: d.author || a.author || '',
    image_download_url: a.image_download_url || d.image_download_url || '',
    suggested_filename: a.suggested_filename || d.suggested_filename || '',
    warning,
  };
}

import { IMAGE_EXTS, SCRIPT_EXTS } from './constants.js';

export function formatApiError(data, fallback = 'Request failed') {
  const detail = data?.detail;
  if (!detail) return data?.message || fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .slice(0, 3)
      .map((item) => {
        const loc = Array.isArray(item?.loc) ? item.loc.filter((x) => x !== 'body').join('.') : '';
        return loc ? `${loc}: ${item?.msg || ''}` : item?.msg || 'Validation error';
      })
      .join(' · ');
  }
  return detail.message || fallback;
}

async function apiFetch(apiUrl, endpoint, options = {}) {
  let res;
  try {
    res = await fetch(`${apiUrl}${endpoint}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error(`Cannot reach Fstudio at ${apiUrl}. Make sure Fstudio is running.`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const err = new Error(formatApiError(data, `HTTP ${res.status}`));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function checkHealth(apiUrl) {
  return apiFetch(apiUrl, '/api/system/health', { method: 'GET' });
}

export async function getActiveProject(apiUrl) {
  return apiFetch(apiUrl, '/api/system/active-project', { method: 'GET' });
}

export async function getProjectsTree(apiUrl) {
  return apiFetch(apiUrl, '/api/projects/tree', { method: 'GET' });
}

export async function readRawTextFile(apiUrl, relPath) {
  let res;
  try {
    res = await fetch(`${apiUrl}/api/projects/raw?path=${encodeURIComponent(relPath)}`);
  } catch {
    throw new Error(`Cannot reach Fstudio at ${apiUrl}.`);
  }
  if (!res.ok) {
    throw new Error(`Could not open file (HTTP ${res.status}).`);
  }
  return res.text();
}

export async function createFileUnique(apiUrl, folderPath, baseName, ext, content) {
  const safeStem =
    String(baseName || '')
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 80) || 'clip';
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  const stem = safeStem.toLowerCase().endsWith(cleanExt.toLowerCase())
    ? safeStem.slice(0, -cleanExt.length)
    : safeStem;
  const prefix = folderPath ? `${folderPath.replace(/\/+$/, '')}/` : '';

  for (let i = 1; i <= 50; i += 1) {
    const candidate = `${prefix}${i === 1 ? stem : `${stem}_${i}`}${cleanExt}`;
    try {
      return await apiFetch(apiUrl, '/api/projects/file', {
        method: 'POST',
        body: JSON.stringify({ path: candidate, content: String(content || '') }),
      });
    } catch (err) {
      if (err.status === 409) continue;
      throw err;
    }
  }
  throw new Error('Too many files with that name. Choose a different filename.');
}

export async function saveExistingScript(apiUrl, relPath, content) {
  return apiFetch(apiUrl, '/api/scripts/text', {
    method: 'PUT',
    body: JSON.stringify({ path: relPath, content: String(content || '') }),
  });
}

export async function listProjectScripts(apiUrl, projectPath) {
  return apiFetch(apiUrl, `/api/scripts/list?project=${encodeURIComponent(projectPath)}`, {
    method: 'GET',
  });
}

export async function listMasterScripts(apiUrl) {
  return apiFetch(apiUrl, '/api/scripts/master', { method: 'GET' });
}

export async function readMasterScript(apiUrl, name) {
  return apiFetch(apiUrl, `/api/scripts/master/text?name=${encodeURIComponent(name)}`, {
    method: 'GET',
  });
}

export async function saveMasterScript(apiUrl, name, content, createOnly = false) {
  return apiFetch(apiUrl, '/api/scripts/master', {
    method: createOnly ? 'POST' : 'PUT',
    body: JSON.stringify({ name, content: String(content || '') }),
  });
}

export async function deleteMasterScript(apiUrl, name) {
  return apiFetch(apiUrl, `/api/scripts/master?name=${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
}

export async function promoteScriptToMaster(apiUrl, path, masterName = '') {
  return apiFetch(apiUrl, '/api/scripts/promote-to-master', {
    method: 'POST',
    body: JSON.stringify({ path, master_name: masterName }),
  });
}

export async function uploadFiles(apiUrl, folderPath, files) {
  const form = new FormData();
  form.append('folder', folderPath || '');
  for (const file of files) {
    form.append('files', file, file.name || 'upload.bin');
  }
  let res;
  try {
    res = await fetch(`${apiUrl}/api/projects/upload`, {
      method: 'POST',
      body: form,
    });
  } catch {
    throw new Error(`Cannot reach Fstudio at ${apiUrl}. Make sure Fstudio is running.`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const err = new Error(formatApiError(data, `Upload failed (HTTP ${res.status})`));
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function importSubtitlePresets(apiUrl, payload, replaceExisting = false) {
  return apiFetch(apiUrl, '/api/subtitles/presets/import', {
    method: 'POST',
    body: JSON.stringify({ payload, replace_existing: Boolean(replaceExisting) }),
  });
}

export async function getDownloaderSettings(apiUrl) {
  return apiFetch(apiUrl, '/api/downloader/settings', { method: 'GET' });
}

export async function startDownload(apiUrl, body) {
  return apiFetch(apiUrl, '/api/downloader/start', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function listDownloadJobs(apiUrl) {
  return apiFetch(apiUrl, '/api/downloader/jobs', { method: 'GET' });
}

export async function cancelDownloadJob(apiUrl, jobId) {
  return apiFetch(apiUrl, `/api/downloader/cancel/${encodeURIComponent(jobId)}`, {
    method: 'POST',
  });
}

export async function clearDownloadJobs(apiUrl) {
  return apiFetch(apiUrl, '/api/downloader/jobs/clear', { method: 'DELETE' });
}

export async function resolveLicenseUrl(apiUrl, url) {
  return apiFetch(apiUrl, '/api/licenses/resolve-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export async function checkDuplicateLicense(apiUrl, projectPath, url) {
  const qs = `project=${encodeURIComponent(projectPath)}&url=${encodeURIComponent(url)}`;
  return apiFetch(apiUrl, `/api/licenses/check-duplicate?${qs}`, { method: 'GET' });
}

export async function listResearchItems(apiUrl, projectPath, category = 'all') {
  const qs = `project=${encodeURIComponent(projectPath)}&category=${encodeURIComponent(category)}`;
  return apiFetch(apiUrl, `/api/research/list?${qs}`, { method: 'GET' });
}

export async function saveResearchItem(apiUrl, body) {
  return apiFetch(apiUrl, '/api/research/items', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function deleteResearchItem(apiUrl, itemId) {
  return apiFetch(apiUrl, `/api/research/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

export async function captureLicensedAsset(apiUrl, formData) {
  let res;
  try {
    res = await fetch(`${apiUrl}/api/licenses/capture`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(`Cannot reach Fstudio at ${apiUrl}. Make sure Fstudio is running.`);
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const err = new Error(formatApiError(data, `Save failed (HTTP ${res.status})`));
    err.status = res.status;
    throw err;
  }
  return data;
}

export function collectFolders(projectNode) {
  if (!projectNode) return [];
  const list = [{ label: `${projectNode.name} (Root)`, path: projectNode.path }];
  const walk = (node, prefix = '') => {
    for (const child of node.children || []) {
      if (child.type !== 'folder' || child.name.startsWith('.')) continue;
      const label = prefix ? `${prefix}/${child.name}` : child.name;
      list.push({ label, path: child.path });
      walk(child, label);
    }
  };
  walk(projectNode);
  return list;
}

export function collectScriptFiles(projectNode) {
  if (!projectNode) return [];
  const files = [];
  const walk = (node, folderLabel = '') => {
    for (const child of node.children || []) {
      if (child.type === 'folder' && !child.name.startsWith('.') && child.name !== 'license_proof') {
        walk(child, folderLabel ? `${folderLabel}/${child.name}` : child.name);
      } else if (child.type === 'file') {
        const dot = child.name.lastIndexOf('.');
        const ext = dot >= 0 ? child.name.slice(dot).toLowerCase() : '';
        if (SCRIPT_EXTS.has(ext) || child.kind === 'text' || child.kind === 'subtitle') {
          files.push({ ...child, folderLabel: folderLabel || 'Root', ext });
        }
      }
    }
  };
  walk(projectNode);
  return files.sort((a, b) => (b.modified || 0) - (a.modified || 0));
}

export function collectImageFiles(projectNode) {
  if (!projectNode) return [];
  const files = [];
  const walk = (node, folderLabel = '') => {
    for (const child of node.children || []) {
      if (
        child.type === 'folder' &&
        !child.name.startsWith('.') &&
        child.name !== 'license_proof' &&
        child.name !== 'Licensed_Assets'
      ) {
        walk(child, folderLabel ? `${folderLabel}/${child.name}` : child.name);
      } else if (child.type === 'file') {
        const dot = child.name.lastIndexOf('.');
        const ext = dot >= 0 ? child.name.slice(dot).toLowerCase() : '';
        if (IMAGE_EXTS.has(ext) || child.kind === 'image') {
          files.push({ ...child, folderLabel: folderLabel || 'Root', ext });
        }
      }
    }
  };
  walk(projectNode);
  return files.sort((a, b) => (b.modified || 0) - (a.modified || 0));
}

export function getExistingFileNamesInFolder(projectNode, folderPath) {
  const names = new Set();
  if (!projectNode) return names;
  const walk = (node) => {
    if (node.path === folderPath) {
      for (const child of node.children || []) {
        if (child.type === 'file') names.add(child.name.toLowerCase());
      }
      return true;
    }
    for (const child of node.children || []) {
      if (child.type === 'folder' && walk(child)) return true;
    }
    return false;
  };
  walk(projectNode);
  return names;
}

export function findPreferredFolder(projectNode, preferredRelativePaths) {
  if (!projectNode) return '';
  const all = new Set(collectFolders(projectNode).map((f) => f.path));
  for (const rel of preferredRelativePaths) {
    const full = rel ? `${projectNode.path}/${rel}` : projectNode.path;
    if (all.has(full)) return full;
  }
  return projectNode.path;
}

export function stripJsonFences(raw) {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

export function looksLikeSubtitlePresetJson(raw) {
  const cleaned = stripJsonFences(raw);
  if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) return false;
  return (
    cleaned.includes('subtitle_preset') ||
    (cleaned.includes('"typography"') && cleaned.includes('"config"'))
  );
}

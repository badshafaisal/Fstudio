import { SAVE_EXT_OPTIONS } from '../shared/constants.js';
import {
  collectFolders,
  createFileUnique,
  findPreferredFolder,
  importSubtitlePresets,
  looksLikeSubtitlePresetJson,
  saveMasterScript,
  stripJsonFences,
} from '../shared/api.js';
import { grabLatestAiReply } from './ai-bridge.js';
import { $, populateSelect } from './dom.js';

function slugFromTitle(title) {
  const cleaned = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  if (!cleaned) return `clip_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
  return cleaned;
}

export function initClipTab(ctx) {
  const btnModeScript = $('clip-mode-script');
  const btnModeMedia = $('clip-mode-media');
  const btnModePreset = $('clip-mode-preset');
  const textWrap = $('clip-text-wrap');
  const mediaFields = $('clip-media-fields');
  const sourceChip = $('clip-source-chip');
  const sourceText = $('clip-source-text');
  const sourceClear = $('clip-source-clear');
  const btnGrabAi = $('btn-clip-grab-ai');
  const btnPaste = $('btn-clip-paste');
  const btnClear = $('btn-clip-clear');
  const metricsEl = $('clip-metrics');
  const jsonHint = $('clip-json-hint');
  const btnSwitchPreset = $('btn-switch-preset');
  const textarea = $('textarea-clip');
  const scriptFields = $('clip-script-fields');
  const presetFields = $('clip-preset-fields');
  const selectFolder = $('select-clip-folder');
  const inputFilename = $('input-clip-filename');
  const selectExt = $('select-clip-ext');
  const btnSave = $('btn-clip-save');
  const btnSaveMaster = $('btn-clip-save-master');
  const checkReplace = $('check-preset-replace');
  const btnImport = $('btn-preset-import');

  let mode = 'script';
  populateSelect(
    selectExt,
    SAVE_EXT_OPTIONS.map((ext) => ({ value: ext, label: ext })),
    '.md'
  );

  function setMode(next) {
    mode = next === 'preset' ? 'preset' : next === 'media' ? 'media' : 'script';
    btnModeScript.classList.toggle('active', mode === 'script');
    btnModeMedia.classList.toggle('active', mode === 'media');
    btnModePreset.classList.toggle('active', mode === 'preset');
    textWrap.classList.toggle('hidden', mode === 'media');
    mediaFields.classList.toggle('hidden', mode !== 'media');
    scriptFields.classList.toggle('hidden', mode !== 'script');
    presetFields.classList.toggle('hidden', mode !== 'preset');
    textarea.classList.toggle('mono', mode === 'preset');
    updateMetrics();
  }

  function updateMetrics() {
    const val = textarea.value || '';
    const words = val.trim() ? val.trim().split(/\s+/).length : 0;
    metricsEl.textContent = `${words} words · ${val.length} chars`;
    const isPreset = mode === 'script' && looksLikeSubtitlePresetJson(val);
    jsonHint.classList.toggle('hidden', !isPreset);
    updateButtons();
  }

  function updateButtons() {
    const hasText = Boolean(textarea.value.trim());
    const online = ctx.state.online;
    btnSave.disabled = !online || !ctx.state.activeProject || !hasText;
    if (btnSaveMaster) btnSaveMaster.disabled = !online || !ctx.hasFeature('script_editor') || !hasText;
    btnImport.disabled = !online || !hasText;
  }

  function refreshFolders() {
    const project = ctx.getActiveProjectNode();
    if (!project) {
      populateSelect(selectFolder, [{ value: '', label: 'Select a project first' }]);
      updateButtons();
      return;
    }
    const folders = collectFolders(project).map((f) => ({ value: f.path, label: f.label }));
    const preferred = findPreferredFolder(project, ['01_Scripts_and_Prompts', 'Scripts', '']);
    populateSelect(selectFolder, folders, preferred);
    updateButtons();
  }

  function setSource(label) {
    if (!label) {
      sourceChip.classList.add('hidden');
      sourceText.textContent = '';
      return;
    }
    sourceText.textContent = `From: ${label}`;
    sourceChip.classList.remove('hidden');
  }

  btnModeScript.addEventListener('click', () => setMode('script'));
  btnModeMedia.addEventListener('click', () => setMode('media'));
  btnModePreset.addEventListener('click', () => setMode('preset'));
  btnSwitchPreset.addEventListener('click', () => setMode('preset'));
  sourceClear.addEventListener('click', () => setSource(''));
  textarea.addEventListener('input', updateMetrics);

  if (btnGrabAi) {
    btnGrabAi.addEventListener('click', async () => {
      btnGrabAi.disabled = true;
      try {
        await ctx.refreshActiveTab?.();
        const res = await grabLatestAiReply(ctx.state.currentTab);
        textarea.value = res.text;
        setSource(`AI Reply (${res.source})`);
        if (looksLikeSubtitlePresetJson(res.text)) setMode('preset');
        else updateMetrics();
        if (!inputFilename.value.trim()) {
          inputFilename.value = slugFromTitle(ctx.state.currentTab?.title || 'gemini_script');
        }
        ctx.toast('Grabbed latest AI reply!');
      } catch (err) {
        ctx.toast(err.message || 'Could not grab AI reply', 'err');
      } finally {
        btnGrabAi.disabled = false;
      }
    });
  }

  btnPaste.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        ctx.toast('Clipboard is empty', 'err');
        return;
      }
      textarea.value = text;
      setSource('Clipboard');
      if (looksLikeSubtitlePresetJson(text)) {
        setMode('preset');
      } else {
        updateMetrics();
      }
      if (!inputFilename.value.trim()) {
        inputFilename.value = slugFromTitle(ctx.state.currentTab?.title || 'gemini_note');
      }
      ctx.toast('Pasted from clipboard');
    } catch {
      textarea.focus();
      ctx.toast('Clipboard blocked — press Ctrl+V to paste', 'err');
    }
  });

  btnClear.addEventListener('click', () => {
    textarea.value = '';
    setSource('');
    updateMetrics();
  });

  btnSave.addEventListener('click', async () => {
    const content = textarea.value;
    if (!content.trim()) return;
    const folder = selectFolder.value || ctx.state.activeProject;
    const name = inputFilename.value.trim() || slugFromTitle(ctx.state.currentTab?.title || 'note');
    const ext = selectExt.value || '.md';
    btnSave.disabled = true;
    btnSave.textContent = 'Saving…';
    try {
      const saved = await createFileUnique(ctx.state.config.apiUrl, folder, name, ext, content);
      ctx.toast(`Saved: ${saved.path || name + ext}`);
      inputFilename.value = '';
      await ctx.refreshTree();
    } catch (err) {
      ctx.toast(err.message, 'err');
    } finally {
      btnSave.textContent = 'Save to Project';
      updateButtons();
    }
  });

  if (btnSaveMaster) {
    btnSaveMaster.addEventListener('click', async () => {
      const content = textarea.value;
      if (!content.trim()) return;
      const stem = inputFilename.value.trim() || slugFromTitle(ctx.state.currentTab?.title || 'master_prompt');
      const ext = selectExt.value || '.md';
      const fname = stem.includes('.') ? stem : `${stem}${ext}`;
      btnSaveMaster.disabled = true;
      try {
        const saved = await saveMasterScript(ctx.state.config.apiUrl, fname, content, false);
        ctx.toast(`Saved "${saved.name}" to Master Library!`);
        inputFilename.value = '';
        await ctx.refreshTree();
      } catch (err) {
        ctx.toast(err.message, 'err');
      } finally {
        updateButtons();
      }
    });
  }

  btnImport.addEventListener('click', async () => {
    const cleaned = stripJsonFences(textarea.value);
    if (!cleaned) return;
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      ctx.toast(`Invalid JSON: ${err.message}`, 'err');
      return;
    }
    btnImport.disabled = true;
    btnImport.textContent = 'Importing…';
    try {
      const res = await importSubtitlePresets(ctx.state.config.apiUrl, parsed, checkReplace.checked);
      const count =
        typeof res?.imported === 'number'
          ? res.imported
          : typeof res?.count === 'number'
          ? res.count
          : Array.isArray(res?.presets)
          ? res.presets.length
          : 1;
      ctx.toast(`Imported ${count} subtitle preset${count === 1 ? '' : 's'}!`);
    } catch (err) {
      if (err.status === 404) {
        ctx.toast('Subtitle Studio module is not installed.', 'err');
      } else {
        ctx.toast(err.message, 'err');
      }
    } finally {
      btnImport.textContent = 'Import to Subtitle Studio';
      updateButtons();
    }
  });

  return {
    onProjectChange: refreshFolders,
    onHealthChange: updateButtons,
    setMode,
    getMode: () => mode,
    loadClip: ({ text, sourceLabel = '', suggestedName = '', forceMode = 'auto' }) => {
      textarea.value = String(text || '');
      setSource(sourceLabel);
      if (suggestedName) inputFilename.value = suggestedName;
      if (forceMode === 'preset' || (forceMode === 'auto' && looksLikeSubtitlePresetJson(textarea.value))) {
        setMode('preset');
      } else {
        setMode('script');
      }
      if (!inputFilename.value.trim()) {
        inputFilename.value = slugFromTitle(sourceLabel || 'clip');
      }
      textarea.focus();
    },
  };
}

import { PROMPT_TEMPLATES } from '../shared/constants.js';
import { collectScriptFiles, readRawTextFile, saveExistingScript } from '../shared/api.js';
import { $, clear, el, formatBytes, populateSelect } from './dom.js';

export function initScriptsTab(ctx) {
  const listView = $('scripts-list-view');
  const editorView = $('scripts-editor-view');
  const countEl = $('scripts-count');
  const searchInput = $('input-scripts-search');
  const listEl = $('scripts-list');
  const btnBack = $('btn-script-back');
  const dirtyBadge = $('script-editor-dirty');
  const nameEl = $('script-editor-name');
  const pathEl = $('script-editor-path');
  const selectPrompt = $('select-prompt-template');
  const btnCopy = $('btn-script-copy');
  const editor = $('textarea-script-editor');
  const btnSave = $('btn-script-save');
  const btnToClip = $('btn-script-to-clip');
  const readonlyNote = $('script-readonly-note');

  let allFiles = [];
  let activeFile = null;
  let originalContent = '';

  populateSelect(
    selectPrompt,
    PROMPT_TEMPLATES.map((t) => ({ value: t.id, label: t.label })),
    'raw'
  );

  function updateEditorState() {
    const canEdit = ctx.hasFeature('script_editor');
    const isDirty = Boolean(activeFile) && editor.value !== originalContent;
    dirtyBadge.classList.toggle('hidden', !isDirty);
    readonlyNote.classList.toggle('hidden', canEdit);
    btnSave.disabled = !ctx.state.online || !canEdit || !isDirty;
  }

  function showList() {
    activeFile = null;
    editorView.classList.add('hidden');
    listView.classList.remove('hidden');
    renderList();
  }

  async function openFile(file) {
    try {
      const content = await readRawTextFile(ctx.state.config.apiUrl, file.path);
      activeFile = file;
      originalContent = content;
      nameEl.textContent = file.name;
      pathEl.textContent = file.path;
      pathEl.title = file.path;
      editor.value = content;
      listView.classList.add('hidden');
      editorView.classList.remove('hidden');
      updateEditorState();
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  }

  function renderList() {
    clear(listEl);
    const project = ctx.getActiveProjectNode();
    if (!project) {
      countEl.textContent = '0';
      listEl.appendChild(el('div', { className: 'empty-state', text: 'Select a project to view its scripts.' }));
      return;
    }
    const q = searchInput.value.trim().toLowerCase();
    const filtered = q
      ? allFiles.filter(
          (f) => f.name.toLowerCase().includes(q) || f.folderLabel.toLowerCase().includes(q)
        )
      : allFiles;
    countEl.textContent = String(filtered.length);
    if (filtered.length === 0) {
      listEl.appendChild(
        el('div', {
          className: 'empty-state',
          text: allFiles.length === 0 ? 'No text/script files in this project yet.' : 'No matching files.',
        })
      );
      return;
    }
    for (const file of filtered) {
      listEl.appendChild(
        el('div', { className: 'list-item' }, [
          el(
            'button',
            {
              type: 'button',
              className: 'list-item-btn',
              title: file.path,
              onClick: () => openFile(file),
            },
            [
              el('div', { className: 'text-strong truncate', text: file.name }),
              el('div', {
                className: 'muted-xs mono truncate',
                text: `${file.folderLabel} · ${formatBytes(file.size)}`,
              }),
            ]
          ),
          el('span', { className: 'badge', text: file.ext || 'txt' }),
        ])
      );
    }
  }

  function refreshFiles() {
    const project = ctx.getActiveProjectNode();
    allFiles = project ? collectScriptFiles(project) : [];
    if (activeFile && (!project || !activeFile.path.startsWith(`${project.path}/`))) {
      activeFile = null;
      editorView.classList.add('hidden');
      listView.classList.remove('hidden');
    }
    renderList();
    if (activeFile) updateEditorState();
  }

  searchInput.addEventListener('input', renderList);
  btnBack.addEventListener('click', showList);
  editor.addEventListener('input', updateEditorState);

  btnCopy.addEventListener('click', async () => {
    const tpl = PROMPT_TEMPLATES.find((t) => t.id === selectPrompt.value) || PROMPT_TEMPLATES[0];
    const out = tpl.wrap(editor.value);
    try {
      await navigator.clipboard.writeText(out);
      ctx.toast(tpl.id === 'raw' ? 'Copied script to clipboard!' : 'Copied with prompt — paste in AI!');
    } catch {
      ctx.toast('Copy failed — select and press Ctrl+C', 'err');
    }
  });

  btnSave.addEventListener('click', async () => {
    if (!activeFile) return;
    btnSave.disabled = true;
    btnSave.textContent = 'Saving…';
    try {
      await saveExistingScript(ctx.state.config.apiUrl, activeFile.path, editor.value);
      originalContent = editor.value;
      ctx.toast(`Saved ${activeFile.name}`);
      await ctx.refreshTree();
    } catch (err) {
      ctx.toast(err.message, 'err');
    } finally {
      btnSave.textContent = 'Save Changes';
      updateEditorState();
    }
  });

  btnToClip.addEventListener('click', () => {
    if (!activeFile) return;
    ctx.sendTextToClip({
      text: editor.value,
      sourceLabel: activeFile.name,
      suggestedName: activeFile.name.replace(/\.[^.]+$/, '') + '_copy',
      forceMode: 'script',
    });
  });

  return {
    onProjectChange: refreshFiles,
    onHealthChange: updateEditorState,
  };
}

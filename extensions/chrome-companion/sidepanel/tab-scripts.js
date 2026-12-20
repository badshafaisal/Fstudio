import { PROMPT_TEMPLATES } from '../shared/constants.js';
import {
  collectScriptFiles,
  listMasterScripts,
  listProjectScripts,
  promoteScriptToMaster,
  readMasterScript,
  readRawTextFile,
  saveExistingScript,
  saveMasterScript,
} from '../shared/api.js';
import { insertTextIntoAiChat } from './ai-bridge.js';
import { $, clear, el, formatBytes, populateSelect } from './dom.js';

export function initScriptsTab(ctx) {
  const listView = $('scripts-list-view');
  const editorView = $('scripts-editor-view');
  const countEl = $('scripts-count');
  const btnScopeMaster = $('scripts-scope-master');
  const btnScopeProject = $('scripts-scope-project');
  const btnNewMaster = $('btn-new-master');
  const searchInput = $('input-scripts-search');
  const listEl = $('scripts-list');
  const btnBack = $('btn-script-back');
  const scopeBadge = $('script-editor-scope');
  const dirtyBadge = $('script-editor-dirty');
  const nameEl = $('script-editor-name');
  const pathEl = $('script-editor-path');
  const selectPrompt = $('select-prompt-template');
  const btnInsertAi = $('btn-script-insert-ai');
  const btnCopy = $('btn-script-copy');
  const editor = $('textarea-script-editor');
  const btnSave = $('btn-script-save');
  const btnPromote = $('btn-script-promote');
  const btnToClip = $('btn-script-to-clip');
  const readonlyNote = $('script-readonly-note');

  let scope = 'master'; // 'master' | 'project'
  let masterFiles = [];
  let projectFiles = [];
  let activeFile = null;
  let originalContent = '';

  populateSelect(
    selectPrompt,
    PROMPT_TEMPLATES.map((t) => ({ value: t.id, label: t.label })),
    'raw'
  );

  function setScope(next) {
    scope = next === 'project' ? 'project' : 'master';
    btnScopeMaster.classList.toggle('active', scope === 'master');
    btnScopeProject.classList.toggle('active', scope === 'project');
    renderList();
  }

  function updateEditorState() {
    const canEdit = ctx.hasFeature('script_editor');
    const isDirty = Boolean(activeFile) && editor.value !== originalContent;
    dirtyBadge.classList.toggle('hidden', !isDirty);
    readonlyNote.classList.toggle('hidden', canEdit);
    btnSave.disabled = !ctx.state.online || !canEdit || !isDirty;
    btnPromote.classList.toggle('hidden', !activeFile || activeFile.source === 'master' || !canEdit);
  }

  function showList() {
    activeFile = null;
    editorView.classList.add('hidden');
    listView.classList.remove('hidden');
    renderList();
  }

  async function fetchFullText(file) {
    if (file.source === 'master') {
      const data = await readMasterScript(ctx.state.config.apiUrl, file.name);
      return data?.content || '';
    }
    return readRawTextFile(ctx.state.config.apiUrl, file.path);
  }

  async function openFile(file) {
    try {
      const content = await fetchFullText(file);
      activeFile = file;
      originalContent = content;
      scopeBadge.textContent = file.source === 'master' ? '★ Master' : 'Project';
      nameEl.textContent = file.name;
      pathEl.textContent = file.source === 'master' ? `Master Library / ${file.name}` : file.path;
      pathEl.title = pathEl.textContent;
      editor.value = content;
      listView.classList.add('hidden');
      editorView.classList.remove('hidden');
      updateEditorState();
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  }

  async function quickCopy(file) {
    try {
      const content = await fetchFullText(file);
      await navigator.clipboard.writeText(content);
      ctx.toast(`Copied ${file.name}!`);
    } catch (err) {
      ctx.toast(err.message || 'Copy failed', 'err');
    }
  }

  async function quickInsertAi(file) {
    try {
      await ctx.refreshActiveTab?.();
      const content = await fetchFullText(file);
      const res = await insertTextIntoAiChat(ctx.state.currentTab, content);
      if (res.mode === 'injected') ctx.toast(`Inserted "${file.name}" into AI chat!`);
      else if (res.mode === 'clipboard') ctx.toast(`Copied "${file.name}" — paste in Gemini/ChatGPT!`);
      else ctx.toast('Could not insert or copy script', 'err');
    } catch (err) {
      ctx.toast(err.message || 'Insert failed', 'err');
    }
  }

  function renderList() {
    clear(listEl);
    if (!ctx.state.online) {
      countEl.textContent = '0';
      listEl.appendChild(el('div', { className: 'empty-state', text: 'Fstudio is offline.' }));
      return;
    }

    const pool = scope === 'master' ? masterFiles : projectFiles;
    if (scope === 'project' && !ctx.getActiveProjectNode()) {
      countEl.textContent = '0';
      listEl.appendChild(
        el('div', { className: 'empty-state', text: 'Open a project in Fstudio to view project scripts (Master Library is always available!).' })
      );
      return;
    }

    const q = searchInput.value.trim().toLowerCase();
    const filtered = q
      ? pool.filter(
          (f) =>
            f.name.toLowerCase().includes(q) ||
            (f.snippet || '').toLowerCase().includes(q) ||
            (f.folderLabel || f.folder_label || '').toLowerCase().includes(q)
        )
      : pool;
    countEl.textContent = String(filtered.length);

    if (filtered.length === 0) {
      listEl.appendChild(
        el('div', {
          className: 'empty-state',
          text:
            scope === 'master'
              ? 'No Master Scripts yet. Click "+ Master" to create reusable prompts/scripts.'
              : pool.length === 0
              ? 'No text/script files in this project yet.'
              : 'No matching scripts.',
        })
      );
      return;
    }

    for (const file of filtered) {
      const preview = (file.lines && file.lines.length > 0 ? file.lines.slice(0, 2).join(' · ') : file.snippet || '').trim();
      const meta = `${file.folder_label || file.folderLabel || 'Root'} · ${
        file.words ? `${file.words}w` : formatBytes(file.size)
      }`;
      listEl.appendChild(
        el('div', { className: 'list-item' }, [
          el(
            'button',
            {
              type: 'button',
              className: 'list-item-btn',
              title: `Click to edit ${file.name}`,
              onClick: () => openFile(file),
            },
            [
              el('div', { className: 'text-strong truncate', text: file.name }),
              preview
                ? el('div', { className: 'muted-xs truncate', text: preview })
                : null,
              el('div', { className: 'muted-xs mono truncate', text: meta }),
            ].filter(Boolean)
          ),
          el('div', { className: 'row-gap', style: 'flex-shrink: 0;' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-primary btn-xxs',
              text: '→ AI',
              title: 'Insert directly into Gemini / ChatGPT / Claude chat',
              onClick: () => quickInsertAi(file),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-subtle btn-xxs',
              text: 'Copy',
              title: 'Copy full text',
              onClick: () => quickCopy(file),
            }),
          ]),
        ])
      );
    }
  }

  async function refreshAll() {
    if (!ctx.state.online) {
      masterFiles = [];
      projectFiles = [];
      renderList();
      return;
    }

    if (ctx.hasFeature('script_editor')) {
      try {
        const mData = await listMasterScripts(ctx.state.config.apiUrl);
        masterFiles = (mData?.items || []).map((x) => ({ ...x, source: 'master' }));
      } catch {
        masterFiles = [];
      }
    } else {
      masterFiles = [];
    }

    const project = ctx.getActiveProjectNode();
    if (project) {
      if (ctx.hasFeature('script_editor')) {
        try {
          const pData = await listProjectScripts(ctx.state.config.apiUrl, project.path);
          projectFiles = (pData?.items || []).map((x) => ({ ...x, source: 'project' }));
        } catch {
          projectFiles = collectScriptFiles(project).map((x) => ({ ...x, source: 'project' }));
        }
      } else {
        projectFiles = collectScriptFiles(project).map((x) => ({ ...x, source: 'project' }));
      }
    } else {
      projectFiles = [];
    }

    if (activeFile && activeFile.source === 'project' && (!project || !activeFile.path.startsWith(`${project.path}/`))) {
      activeFile = null;
      editorView.classList.add('hidden');
      listView.classList.remove('hidden');
    }
    renderList();
    if (activeFile) updateEditorState();
  }

  btnScopeMaster.addEventListener('click', () => setScope('master'));
  btnScopeProject.addEventListener('click', () => setScope('project'));
  searchInput.addEventListener('input', renderList);
  btnBack.addEventListener('click', showList);
  editor.addEventListener('input', updateEditorState);

  btnNewMaster.addEventListener('click', async () => {
    if (!ctx.state.online || !ctx.hasFeature('script_editor')) {
      ctx.toast('Fstudio Script Editor must be online to create Master Scripts.', 'err');
      return;
    }
    const raw = window.prompt('New Master Script / Prompt filename:', 'Master_Prompt.md');
    if (!raw || !raw.trim()) return;
    try {
      const created = await saveMasterScript(
        ctx.state.config.apiUrl,
        raw.trim(),
        `# ${raw.trim().replace(/\.[^.]+$/, '')}\n\n`,
        true
      );
      await refreshAll();
      setScope('master');
      await openFile({ name: created.name, path: created.name, source: 'master' });
      ctx.toast(`Created Master Script "${created.name}"`);
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  });

  btnCopy.addEventListener('click', async () => {
    const tpl = PROMPT_TEMPLATES.find((t) => t.id === selectPrompt.value) || PROMPT_TEMPLATES[0];
    const out = tpl.wrap(editor.value);
    try {
      await navigator.clipboard.writeText(out);
      ctx.toast(tpl.id === 'raw' ? 'Copied to clipboard!' : 'Copied with prompt — paste in AI!');
    } catch {
      ctx.toast('Copy failed — select and press Ctrl+C', 'err');
    }
  });

  btnInsertAi.addEventListener('click', async () => {
    const tpl = PROMPT_TEMPLATES.find((t) => t.id === selectPrompt.value) || PROMPT_TEMPLATES[0];
    const out = tpl.wrap(editor.value);
    await ctx.refreshActiveTab?.();
    const res = await insertTextIntoAiChat(ctx.state.currentTab, out);
    if (res.mode === 'injected') ctx.toast('Inserted directly into AI chat!');
    else if (res.mode === 'clipboard') ctx.toast('Copied to clipboard — paste in AI chat!');
    else ctx.toast('Could not insert into chat', 'err');
  });

  btnSave.addEventListener('click', async () => {
    if (!activeFile) return;
    btnSave.disabled = true;
    btnSave.textContent = 'Saving…';
    try {
      if (activeFile.source === 'master') {
        await saveMasterScript(ctx.state.config.apiUrl, activeFile.name, editor.value, false);
      } else {
        await saveExistingScript(ctx.state.config.apiUrl, activeFile.path, editor.value);
      }
      originalContent = editor.value;
      ctx.toast(`Saved ${activeFile.name}`);
      await refreshAll();
      if (activeFile.source !== 'master') await ctx.refreshTree();
    } catch (err) {
      ctx.toast(err.message, 'err');
    } finally {
      btnSave.textContent = 'Save Changes';
      updateEditorState();
    }
  });

  btnPromote.addEventListener('click', async () => {
    if (!activeFile || activeFile.source === 'master') return;
    try {
      const saved = await promoteScriptToMaster(ctx.state.config.apiUrl, activeFile.path);
      await refreshAll();
      ctx.toast(`Saved "${saved.name}" to Master Library!`);
    } catch (err) {
      ctx.toast(err.message, 'err');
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
    onProjectChange: refreshAll,
    onHealthChange: () => {
      updateEditorState();
      refreshAll();
    },
  };
}

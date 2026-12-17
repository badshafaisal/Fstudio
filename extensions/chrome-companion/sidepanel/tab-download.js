import { AUDIO_FORMATS, QUALITY_OPTIONS, VIDEO_FORMATS } from '../shared/constants.js';
import {
  cancelDownloadJob,
  clearDownloadJobs,
  collectFolders,
  findPreferredFolder,
  getDownloaderSettings,
  listDownloadJobs,
  startDownload,
} from '../shared/api.js';
import { $, clear, el, populateSelect } from './dom.js';

const ACTIVE_STATUSES = new Set(['queued', 'waiting', 'downloading', 'converting', 'proxying']);

function statusBadge(status) {
  if (status === 'completed') return { label: 'Saved', cls: 'badge badge-accent' };
  if (status === 'downloading') return { label: 'DL', cls: 'badge badge-info' };
  if (status === 'converting' || status === 'proxying') return { label: 'Conv', cls: 'badge badge-warn' };
  if (status === 'error') return { label: 'Err', cls: 'badge badge-danger' };
  if (status === 'cancelled') return { label: 'Stop', cls: 'badge' };
  return { label: status || 'Queue', cls: 'badge' };
}

export function initDownloadTab(ctx) {
  const missingBanner = $('dl-missing-banner');
  const form = $('form-download');
  const btnUseTab = $('btn-dl-use-tab');
  const inputUrl = $('input-dl-url');
  const typeBtns = Array.from(form.querySelectorAll('[data-dl-type]'));
  const formatRow = $('dl-format-row');
  const selectFormat = $('select-dl-format');
  const qualityRow = $('dl-quality-row');
  const selectQuality = $('select-dl-quality');
  const inputSub = $('input-dl-subfolder');
  const selectFolder = $('select-dl-folder');
  const keepRow = $('dl-keep-row');
  const checkKeep = $('check-dl-keep');
  const btnSubmit = $('btn-dl-submit');
  const queueCount = $('dl-queue-count');
  const btnClear = $('btn-dl-clear');
  const queueList = $('dl-queue-list');

  let mediaType = 'video';
  let videoMode = 'davinci_dnxhr';
  let audioMode = 'audio_wav';
  let pollTimer = null;
  let settingsSynced = false;

  populateSelect(selectQuality, QUALITY_OPTIONS, 'best');

  function syncTypeUI() {
    for (const btn of typeBtns) {
      btn.classList.toggle('active', btn.dataset.dlType === mediaType);
    }
    if (mediaType === 'video') {
      formatRow.classList.remove('hidden');
      qualityRow.classList.remove('hidden');
      populateSelect(selectFormat, VIDEO_FORMATS, videoMode);
      keepRow.classList.toggle('hidden', videoMode === 'original_mp4');
    } else if (mediaType === 'audio') {
      formatRow.classList.remove('hidden');
      qualityRow.classList.add('hidden');
      populateSelect(selectFormat, AUDIO_FORMATS, audioMode);
      keepRow.classList.add('hidden');
    } else {
      formatRow.classList.add('hidden');
      qualityRow.classList.add('hidden');
      keepRow.classList.add('hidden');
    }
    refreshFolders();
  }

  function refreshFolders() {
    const project = ctx.getActiveProjectNode();
    if (!project) {
      populateSelect(selectFolder, [{ value: '', label: 'Select a project first' }]);
      return;
    }
    const folders = collectFolders(project).map((f) => ({ value: f.path, label: f.label }));
    const preferred =
      mediaType === 'video'
        ? ['02_Videos/Downloads', '02_Videos', '']
        : mediaType === 'audio'
        ? ['03_Audio/Music', '03_Audio', '']
        : ['04_Images_and_Thumbnails', '04_Images', ''];
    populateSelect(selectFolder, folders, findPreferredFolder(project, preferred));
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function ensurePolling(hasActive) {
    if (hasActive && !pollTimer && ctx.state.online) {
      pollTimer = setInterval(() => {
        refreshQueue().catch(() => {});
      }, 2000);
    } else if (!hasActive) {
      stopPolling();
    }
  }

  function renderQueue(jobs) {
    clear(queueList);
    queueCount.textContent = String(jobs.length);
    const hasFinished = jobs.some((j) => ['completed', 'error', 'cancelled'].includes(j.status));
    btnClear.classList.toggle('hidden', !hasFinished);
    if (jobs.length === 0) {
      queueList.appendChild(el('div', { className: 'empty-state', text: 'No downloads in queue.' }));
      return;
    }
    for (const job of jobs.slice(0, 12)) {
      const running = ACTIVE_STATUSES.has(job.status);
      const pct = Math.max(0, Math.min(100, Number(job.percent || 0)));
      const b = statusBadge(job.status);
      const card = el('div', { className: 'list-item', style: { flexDirection: 'column', alignItems: 'stretch' } }, [
        el('div', { className: 'row-between' }, [
          el('div', { className: 'text-strong truncate flex-1', text: job.title || job.url, title: job.title || job.url }),
          el('div', { className: 'row-gap' }, [
            running ? el('span', { className: 'muted-xs mono', text: `${pct.toFixed(0)}%` }) : null,
            el('span', { className: b.cls, text: b.label }),
            running
              ? el('button', {
                  type: 'button',
                  className: 'chip-x',
                  text: '×',
                  title: 'Cancel download',
                  onClick: async () => {
                    try {
                      await cancelDownloadJob(ctx.state.config.apiUrl, job.job_id);
                      await refreshQueue();
                    } catch (err) {
                      ctx.toast(err.message, 'err');
                    }
                  },
                })
              : null,
          ]),
        ]),
        running || job.status === 'completed'
          ? el('div', { className: 'progress-track' }, [
              el('div', { className: 'progress-fill', style: { width: `${pct}%` } }),
            ])
          : null,
        job.error ? el('div', { className: 'danger-xs truncate mt-1', text: job.error, title: job.error }) : null,
      ]);
      queueList.appendChild(card);
    }
  }

  async function refreshQueue() {
    if (!ctx.state.online || !ctx.hasFeature('downloader')) {
      stopPolling();
      return;
    }
    try {
      const data = await listDownloadJobs(ctx.state.config.apiUrl);
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      renderQueue(jobs);
      ensurePolling(jobs.some((j) => ACTIVE_STATUSES.has(j.status)));
    } catch {
      stopPolling();
    }
  }

  async function syncAvailability() {
    const installed = ctx.hasFeature('downloader');
    missingBanner.classList.toggle('hidden', !ctx.state.online || installed);
    btnSubmit.disabled = !ctx.state.online || !installed || !ctx.state.activeProject;
    if (ctx.state.online && installed && !settingsSynced) {
      settingsSynced = true;
      try {
        const s = await getDownloaderSettings(ctx.state.config.apiUrl);
        if (VIDEO_FORMATS.some((f) => f.value === s?.default_mode)) {
          videoMode = s.default_mode;
          if (mediaType === 'video') syncTypeUI();
        }
        checkKeep.checked = Boolean(s?.keep_original_file);
      } catch {
        // Ignore settings sync failure
      }
    }
    if (!ctx.state.online) settingsSynced = false;
    await refreshQueue();
  }

  for (const btn of typeBtns) {
    btn.addEventListener('click', () => {
      mediaType = btn.dataset.dlType;
      syncTypeUI();
    });
  }

  selectFormat.addEventListener('change', () => {
    if (mediaType === 'video') {
      videoMode = selectFormat.value;
      keepRow.classList.toggle('hidden', videoMode === 'original_mp4');
    } else if (mediaType === 'audio') {
      audioMode = selectFormat.value;
    }
  });

  btnUseTab.addEventListener('click', () => {
    const url = ctx.state.currentTab?.url || '';
    if (url.startsWith('http://') || url.startsWith('https://')) {
      inputUrl.value = url;
    } else {
      ctx.toast('Active tab is not an http(s) URL', 'err');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = inputUrl.value.trim();
    if (!url) return;
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Queueing…';
    try {
      const mode =
        mediaType === 'video' ? videoMode : mediaType === 'audio' ? audioMode : 'image_auto';
      await startDownload(ctx.state.config.apiUrl, {
        url,
        media_type: mediaType,
        target_folder: selectFolder.value || ctx.state.activeProject,
        create_subfolder: inputSub.value.trim(),
        mode,
        quality: selectQuality.value || 'best',
        keep_original: mediaType === 'video' && videoMode !== 'original_mp4' ? checkKeep.checked : false,
      });
      inputUrl.value = '';
      inputSub.value = '';
      ctx.toast('Added to Fstudio Download Queue!');
      await refreshQueue();
    } catch (err) {
      ctx.toast(err.message, 'err');
    } finally {
      btnSubmit.textContent = '+ Queue Download';
      btnSubmit.disabled = !ctx.state.online || !ctx.hasFeature('downloader') || !ctx.state.activeProject;
    }
  });

  btnClear.addEventListener('click', async () => {
    try {
      await clearDownloadJobs(ctx.state.config.apiUrl);
      await refreshQueue();
    } catch (err) {
      ctx.toast(err.message, 'err');
    }
  });

  window.addEventListener('unload', stopPolling);
  syncTypeUI();

  return {
    onProjectChange: () => {
      refreshFolders();
      btnSubmit.disabled = !ctx.state.online || !ctx.hasFeature('downloader') || !ctx.state.activeProject;
    },
    onHealthChange: syncAvailability,
    setUrl: (url) => {
      inputUrl.value = url;
      inputUrl.focus();
    },
    refreshQueue,
  };
}

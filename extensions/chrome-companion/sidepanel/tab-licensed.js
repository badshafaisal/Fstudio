import {
  captureLicensedAsset,
  checkDuplicateLicense,
  resolveLicenseUrl,
} from '../shared/api.js';
import { $ } from './dom.js';
import {
  LICENSE_PRESETS,
  buildWaybackUrl,
  extractActiveTabMetadata,
  isRiskyLicenseText,
} from './dom-parsers.js';
import { dataUrlToFile, stampAndCompressProof } from './proof-stamp.js';
import {
  captureFullPage,
  captureFullVisibleTab,
  captureTabRegion,
  requestCapturePermission,
} from './region-capture.js';
import {
  applyMetaToLicensedInputs,
  buildLicensedCaptureFormData,
  extractDroppedImageUrl,
  extractFileNameFromUrl,
  isDirectImageUrl,
  isHttpUrl,
  isLocalAppUrl,
  mergeDomAndApiMeta,
  normalizeManualPageUrl,
  readClipboardImageFile,
  sameBaseDomain,
  sameHost,
  sameUrlLoosely,
  todayIso,
  tryBrowserFetchImage,
} from './licensed-utils.js';

export function initLicensedBox(ctx) {
  const dropBox = $('licensed-dropzone');
  const fileInput = $('input-licensed-img');
  const btnOpen = $('btn-licensed-open');
  const form = $('form-licensed');
  const btnClose = $('btn-licensed-close');
  const imgThumb = $('licensed-img-thumb');
  const imgLabel = $('licensed-img-label');
  const btnPasteImg = $('btn-licensed-paste-img');
  const btnPickImg = $('btn-licensed-pick-img');
  const proofSlot = $('licensed-proof-slot');
  const proofThumb = $('licensed-proof-thumb');
  const proofLabel = $('licensed-proof-label');
  const proofInput = $('input-licensed-proof');
  const btnCaptureArea = $('btn-licensed-capture-area');
  const btnCaptureFullPage = $('btn-licensed-capture-fullpage');
  const btnCaptureTab = $('btn-licensed-capture-tab');
  const btnPasteProof = $('btn-licensed-paste-proof');
  const btnBrowseProof = $('btn-licensed-browse-proof');
  const inputPageUrl = $('input-licensed-page-url');
  const linkWayback = $('link-licensed-wayback');
  const btnUseTabUrl = $('btn-licensed-use-tab');
  const btnAutoFill = $('btn-licensed-autofill');
  const inputFileName = $('input-licensed-filename');
  const inputSource = $('input-licensed-source');
  const inputLicense = $('input-licensed-type');
  const inputTime = $('input-licensed-time');
  const inputAuthor = $('input-licensed-author');
  const inputChanges = $('input-licensed-changes');
  const riskyBox = $('licensed-risky-warn');
  const dupBox = $('licensed-dup-warn');
  const warnBox = $('licensed-warn');
  const btnSave = $('btn-licensed-save');
  const datalist = $('ext-license-presets');

  for (const preset of LICENSE_PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset;
    datalist.appendChild(opt);
  }

  let imageFile = null;
  let imageObjUrl = '';
  let imageDownloadUrl = '';
  let imageFromLocalDrop = false;
  let proofFile = null;
  let proofObjUrl = '';
  let proofAlreadyStamped = false;
  let formVisible = false;

  function setNoteBox(el, msg) {
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
  }

  function updateWaybackAndRiskUi() {
    const wb = buildWaybackUrl(normalizeManualPageUrl(inputPageUrl.value));
    if (wb) {
      linkWayback.href = wb;
      linkWayback.classList.remove('hidden');
    } else {
      linkWayback.removeAttribute('href');
      linkWayback.classList.add('hidden');
    }
    if (isRiskyLicenseText(inputLicense.value)) {
      setNoteBox(
        riskyBox,
        'Risky / Avoid license (CC BY-SA, NonCommercial, NoDerivatives, or Restricted). Verify before using on YouTube!'
      );
    } else {
      setNoteBox(riskyBox, '');
    }
  }

  async function runDuplicateCheck(url) {
    const clean = normalizeManualPageUrl(url || inputPageUrl.value);
    if (!isHttpUrl(clean) || !ctx.state.online || !ctx.state.activeProject || !ctx.hasFeature('license_tracker')) {
      setNoteBox(dupBox, '');
      return;
    }
    try {
      const res = await checkDuplicateLicense(ctx.state.config.apiUrl, ctx.state.activeProject, clean);
      if (res?.duplicate && Array.isArray(res.matches) && res.matches.length > 0) {
        const names = res.matches.map((m) => m.file_name).join(', ');
        setNoteBox(dupBox, `Duplicate URL: already logged in this project as ${names}`);
      } else {
        setNoteBox(dupBox, '');
      }
    } catch {
      setNoteBox(dupBox, '');
    }
  }

  function setImage(file, dlUrl = '', isLocal = false) {
    if (imageObjUrl) URL.revokeObjectURL(imageObjUrl);
    imageFile = file || null;
    imageDownloadUrl = dlUrl || '';
    imageFromLocalDrop = Boolean(file && isLocal);
    if (imageFile) {
      imageObjUrl = URL.createObjectURL(imageFile);
      imgThumb.src = imageObjUrl;
      imgThumb.classList.remove('hidden');
      imgLabel.textContent = imageFile.name;
      if (!inputFileName.value.trim()) inputFileName.value = imageFile.name;
    } else if (imageDownloadUrl) {
      imageObjUrl = '';
      imgThumb.src = imageDownloadUrl;
      imgThumb.classList.remove('hidden');
      imgLabel.textContent = 'Ready from page ✓';
    } else {
      imageObjUrl = '';
      imgThumb.classList.add('hidden');
      imgLabel.textContent = 'Drop/pick image';
    }
  }

  function applyProofFile(file, stamped = false) {
    if (proofObjUrl) URL.revokeObjectURL(proofObjUrl);
    proofFile = file || null;
    proofAlreadyStamped = Boolean(file && stamped);
    if (proofFile) {
      proofObjUrl = URL.createObjectURL(proofFile);
      proofThumb.src = proofObjUrl;
      proofThumb.classList.remove('hidden');
      const kb = Math.max(1, Math.round(proofFile.size / 1024));
      proofLabel.textContent = stamped ? `Stamped WebP · ${kb} KB ✓` : `Proof · ${kb} KB ✓`;
    } else {
      proofObjUrl = '';
      proofThumb.classList.add('hidden');
      proofLabel.textContent = 'No proof yet';
    }
  }

  async function setProofStamped(rawFileOrDataUrl) {
    if (!rawFileOrDataUrl) {
      applyProofFile(null, false);
      return;
    }
    const stampUrl = normalizeManualPageUrl(inputPageUrl.value) || ctx.state.currentTab?.url || '';
    const processed = await stampAndCompressProof(rawFileOrDataUrl, stampUrl);
    applyProofFile(processed.file, processed.stamped);
  }

  function clearFormFields() {
    setImage(null, '', false);
    applyProofFile(null, false);
    for (const el of [inputPageUrl, inputFileName, inputSource, inputLicense, inputTime, inputAuthor, inputChanges]) {
      el.value = '';
    }
    for (const box of [warnBox, dupBox, riskyBox]) setNoteBox(box, '');
  }

  function openFreshFormWithActiveTab(clearPrevious = false) {
    if (clearPrevious) clearFormFields();
    formVisible = true;
    form.classList.remove('hidden');
    const tabUrl = ctx.state.currentTab?.url || '';
    if (
      isHttpUrl(tabUrl) &&
      !isLocalAppUrl(tabUrl) &&
      !isDirectImageUrl(tabUrl) &&
      (clearPrevious || !inputPageUrl.value.trim())
    ) {
      inputPageUrl.value = tabUrl;
    }
    updateWaybackAndRiskUi();
  }

  function resetForm() {
    clearFormFields();
    updateWaybackAndRiskUi();
    formVisible = false;
    form.classList.add('hidden');
  }

  async function runAutoFill({ forceReplace = false, silentMissing = false } = {}) {
    if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
    const activeTab = ctx.state.currentTab;
    const activeTabUrl = activeTab?.url || '';

    let normalized = normalizeManualPageUrl(inputPageUrl.value);
    // If Source Page URL is empty or accidentally holds a direct .jpg/.webp CDN link while a real webpage tab is open,
    // upgrade it automatically to the active tab's real webpage URL (works for ANY website + CDN subdomains!).
    if (
      isHttpUrl(activeTabUrl) &&
      !isLocalAppUrl(activeTabUrl) &&
      !isDirectImageUrl(activeTabUrl) &&
      (!normalized ||
        (isDirectImageUrl(normalized) &&
          (sameHost(normalized, activeTabUrl) || sameBaseDomain(normalized, activeTabUrl) || normalized === imageDownloadUrl)))
    ) {
      normalized = activeTabUrl;
      inputPageUrl.value = normalized;
    } else if (normalized) {
      inputPageUrl.value = normalized;
    }
    updateWaybackAndRiskUi();

    if (!isHttpUrl(normalized)) {
      if (!silentMissing) ctx.toast('Enter a valid http(s) Page URL first', 'err');
      return;
    }

    // 1. Site-specific active-tab DOM parser FIRST (reads live SPA DOM for NARA, Wikimedia, LOC)
    const tabMatches = activeTab && sameUrlLoosely(activeTabUrl, normalized);
    const domMeta = tabMatches ? await extractActiveTabMetadata(activeTab) : null;

    if (!ctx.state.online) {
      if (domMeta) {
        applyResolvedMeta(domMeta, forceReplace);
        setNoteBox(warnBox, 'Fstudio is offline — filled from page DOM. Start Fstudio to save.');
      } else {
        setNoteBox(warnBox, 'Fstudio is offline — start Fstudio first.');
      }
      if (!silentMissing) ctx.toast('Fstudio is offline', 'err');
      return;
    }
    if (!ctx.hasFeature('license_tracker')) {
      setNoteBox(warnBox, 'License Tracker module is not active yet — restart Fstudio once.');
      if (!silentMissing) ctx.toast('Restart Fstudio to activate License Tracker', 'err');
      return;
    }

    btnAutoFill.disabled = true;
    btnAutoFill.textContent = '…';
    setNoteBox(warnBox, '');
    try {
      let apiMeta = null;
      try {
        apiMeta = await resolveLicenseUrl(ctx.state.config.apiUrl, normalized);
      } catch {
        apiMeta = null;
      }

      const merged = mergeDomAndApiMeta(domMeta, apiMeta, normalized);
      applyResolvedMeta(merged, forceReplace);

      // Single-record archives (Wikimedia/LOC/NARA): upgrade dragged thumbnail to full-res image.
      // Generic websites (news/blogs/etc.): NEVER overwrite a specific image the user already dragged/picked/pasted!
      const isArchiveUpgrade = ['wikimedia', 'loc', 'nara'].includes(merged.provider);
      const shouldPopulateImg =
        Boolean(merged.image_download_url) &&
        !imageFromLocalDrop &&
        (isArchiveUpgrade || (!imageFile && !imageDownloadUrl));
      if (shouldPopulateImg) {
        const fetched = await tryBrowserFetchImage(
          merged.image_download_url,
          merged.suggested_filename || 'licensed_image.jpg'
        );
        if (fetched) setImage(fetched, merged.image_download_url, false);
        else if (!imageFile) setImage(null, merged.image_download_url, false);
      }

      if (merged.warning) {
        setNoteBox(warnBox, merged.warning);
      }
      updateWaybackAndRiskUi();
      await runDuplicateCheck(inputPageUrl.value);

      if (!silentMissing) {
        ctx.toast(
          merged.license_type
            ? 'Auto-filled metadata (verify & edit freely)'
            : 'Unknown site — License left Unverified (fill manually)'
        );
      }
    } catch (err) {
      setNoteBox(warnBox, err.message || 'Auto-Fill failed — fill fields manually.');
      if (!silentMissing) ctx.toast(err.message, 'err');
    } finally {
      btnAutoFill.disabled = false;
      btnAutoFill.textContent = 'Auto-Fill';
    }
  }

  function applyResolvedMeta(meta, forceReplace) {
    applyMetaToLicensedInputs(meta, { pageUrl: inputPageUrl, source: inputSource, license: inputLicense, author: inputAuthor, fileName: inputFileName }, forceReplace);
    updateWaybackAndRiskUi();
  }

  async function handleDroppedIntoLicensed(dt) {
    // Capture DataTransfer payload synchronously BEFORE any await (browsers clear dt after async tick)
    const droppedFile = dt?.files?.[0] || null;
    const initialBaseUrl = ctx.state.currentTab?.url || '';
    const droppedUrl = droppedFile ? '' : extractDroppedImageUrl(dt, initialBaseUrl);

    if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
    openFreshFormWithActiveTab(true);

    if (droppedFile) {
      setImage(droppedFile, '', true);
      ctx.toast(`Loaded ${droppedFile.name} — running Auto-Fill…`);
      await runAutoFill({ forceReplace: true, silentMissing: false, requestPermission: false });
      return;
    }

    if (droppedUrl.startsWith('data:image/')) {
      const f = dataUrlToFile(droppedUrl, 'licensed_image.png');
      if (f) setImage(f, '', true);
      await runAutoFill({ forceReplace: true, silentMissing: false, requestPermission: false });
      return;
    }

    if (isHttpUrl(droppedUrl)) {
      const cleanName = extractFileNameFromUrl(droppedUrl);
      if (cleanName && !/^\d+px-/.test(cleanName)) inputFileName.value = cleanName;
      setImage(null, droppedUrl, false);
      const browserBlob = await tryBrowserFetchImage(droppedUrl, cleanName || 'licensed_image.jpg');
      if (browserBlob) setImage(browserBlob, droppedUrl, false);
      if (!inputPageUrl.value.trim()) inputPageUrl.value = droppedUrl;
      await runAutoFill({ forceReplace: true, silentMissing: false, requestPermission: false });
      return;
    }

    setNoteBox(
      warnBox,
      'Could not read dropped image directly. Right-click the image → "Copy image", then click "Paste Img" above.'
    );
    ctx.toast('Use "Copy image" → "Paste Img" for this site', 'err');
  }

  async function captureProofFromTab(mode = 'region') {
    const granted = await requestCapturePermission();
    if (!granted) {
      ctx.toast('Reload extension with "On all sites" access, or use Paste (Ctrl+V)', 'err');
      return;
    }
    try {
      if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
      const tab = ctx.state.currentTab;
      const onProgress = (cur, total) => {
        proofLabel.textContent = `Stitching ${cur}/${total}…`;
      };
      if (mode === 'region') {
        const res = await captureTabRegion(tab, { prefix: 'proof', onProgress });
        if (res.cancelled) return;
        if (res.tooSmall) {
          ctx.toast('Selection too small — drag a box around the license info', 'err');
          return;
        }
        await setProofStamped(res.file);
        ctx.toast(`Captured ${res.width}×${res.height} & stamped WebP proof!`);
      } else if (mode === 'fullpage') {
        const res = await captureFullPage(tab, { prefix: 'proof_full', onProgress });
        await setProofStamped(res.file);
        ctx.toast(`Captured full page (${res.width}×${res.height}) & stamped WebP proof!`);
      } else {
        const res = await captureFullVisibleTab(tab, { prefix: 'proof' });
        await setProofStamped(res.file);
        ctx.toast('Captured visible screen & stamped WebP proof!');
      }
    } catch (err) {
      ctx.toast(`Capture unavailable (${err.message}). Use Ctrl+V Paste instead.`, 'err');
    }
  }

  btnOpen.addEventListener('click', (e) => {
    e.stopPropagation();
    openFreshFormWithActiveTab(true);
    runAutoFill({ forceReplace: true, silentMissing: false, requestPermission: true });
  });

  dropBox.addEventListener('click', () => {
    openFreshFormWithActiveTab(false);
    fileInput.click();
  });

  btnPickImg.addEventListener('click', () => fileInput.click());
  btnPasteImg.addEventListener('click', async () => {
    const f = await readClipboardImageFile(ctx.toast);
    if (f) {
      setImage(f, '', true);
      ctx.toast('Pasted image into Licensed form!');
    }
  });

  dropBox.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    dropBox.classList.add('dropzone-active');
  });
  dropBox.addEventListener('dragleave', () => dropBox.classList.remove('dropzone-active'));
  dropBox.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropBox.classList.remove('dropzone-active');
    await handleDroppedIntoLicensed(e.dataTransfer);
  });

  form.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  form.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.target && proofSlot.contains(e.target) && e.dataTransfer?.files?.[0]) {
      await setProofStamped(e.dataTransfer.files[0]);
      ctx.toast('Attached & stamped proof screenshot (WebP)!');
      return;
    }
    await handleDroppedIntoLicensed(e.dataTransfer);
  });

  fileInput.addEventListener('change', async () => {
    if (fileInput.files?.[0]) {
      openFreshFormWithActiveTab(false);
      setImage(fileInput.files[0], '', true);
      fileInput.value = '';
      await runAutoFill({ forceReplace: false, silentMissing: true, requestPermission: false });
    }
  });

  inputPageUrl.addEventListener('input', updateWaybackAndRiskUi);
  inputPageUrl.addEventListener('blur', () => runDuplicateCheck(inputPageUrl.value));
  inputLicense.addEventListener('input', updateWaybackAndRiskUi);

  btnClose.addEventListener('click', resetForm);
  btnUseTabUrl.addEventListener('click', async () => {
    if (ctx.refreshActiveTab) await ctx.refreshActiveTab();
    const u = ctx.state.currentTab?.url || '';
    if (isHttpUrl(u) && !isLocalAppUrl(u)) {
      inputPageUrl.value = u;
      runAutoFill({ forceReplace: true, silentMissing: false });
    } else if (isLocalAppUrl(u)) {
      ctx.toast('Switch to the source website tab first (active tab is Fstudio)', 'err');
    } else {
      ctx.toast('Active tab has no http(s) URL', 'err');
    }
  });
  btnAutoFill.addEventListener('click', () =>
    runAutoFill({ forceReplace: true, silentMissing: false, requestPermission: true })
  );
  btnCaptureArea.addEventListener('click', () => captureProofFromTab('region'));
  btnCaptureFullPage.addEventListener('click', () => captureProofFromTab('fullpage'));
  btnCaptureTab.addEventListener('click', () => captureProofFromTab('visible'));
  btnPasteProof.addEventListener('click', async () => {
    const f = await readClipboardImageFile(ctx.toast);
    if (f) {
      await setProofStamped(f);
      ctx.toast('Pasted & stamped proof screenshot (WebP)!');
    }
  });
  btnBrowseProof.addEventListener('click', () => proofInput.click());
  proofInput.addEventListener('change', async () => {
    if (proofInput.files?.[0]) {
      await setProofStamped(proofInput.files[0]);
      proofInput.value = '';
      ctx.toast('Attached & stamped proof (WebP)!');
    }
  });
  proofSlot.addEventListener('paste', async (e) => {
    const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
    if (item) {
      e.preventDefault();
      e.stopPropagation();
      await setProofStamped(item.getAsFile());
      ctx.toast('Pasted & stamped proof screenshot (WebP)!');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!ctx.state.online || !ctx.state.activeProject) {
      ctx.toast('Connect to Fstudio & select a project first', 'err');
      return;
    }
    if (!ctx.hasFeature('license_tracker')) {
      ctx.toast('Restart Fstudio so the License Tracker module loads', 'err');
      return;
    }
    if (!imageFile && !imageDownloadUrl) {
      ctx.toast('Drop, paste, or pick an image first (or click Auto-Fill)', 'err');
      return;
    }
    btnSave.disabled = true;
    btnSave.textContent = 'Saving…';
    setNoteBox(warnBox, '');
    try {
      const fd = buildLicensedCaptureFormData({
        projectPath: ctx.state.activeProject,
        imageFile,
        proofFile,
        fileName: inputFileName.value.trim(),
        videoTime: inputTime.value.trim(),
        sourcePageUrl: normalizeManualPageUrl(inputPageUrl.value),
        originalSource: inputSource.value.trim(),
        licenseType: inputLicense.value.trim(),
        downloadDate: todayIso(),
        author: inputAuthor.value.trim(),
        changesMade: inputChanges.value.trim(),
        proofAlreadyStamped,
        imageDownloadUrl,
      });

      const res = await captureLicensedAsset(ctx.state.config.apiUrl, fd);
      ctx.toast(
        res.deduplicated
          ? `Updated existing licensed image (no duplicate): ${res.row?.file_name || 'done'}`
          : `Saved to Licensed_Assets & CSV: ${res.row?.file_name || 'done'}`
      );
      resetForm();
      await ctx.refreshTree();
    } catch (err) {
      setNoteBox(warnBox, err.message);
      ctx.toast(err.message, 'err');
    } finally {
      btnSave.disabled = false;
      btnSave.textContent = 'Save to Licensed_Assets & CSV';
    }
  });

  return {
    isOpen: () => formVisible,
    hasImage: () => Boolean(imageFile || imageDownloadUrl),
    handleDrop: handleDroppedIntoLicensed,
    attachProofFromFile: async (file, sourceUrl = '') => {
      openFreshFormWithActiveTab(false);
      if (isHttpUrl(sourceUrl) && !inputPageUrl.value.trim()) {
        inputPageUrl.value = sourceUrl;
        updateWaybackAndRiskUi();
      }
      await setProofStamped(file);
      ctx.toast('Attached cropped screenshot as stamped WebP Proof!');
    },
    acceptPastedImage: (file) => {
      if (!formVisible) return false;
      if (!imageFile && !imageDownloadUrl) {
        setImage(file, '', true);
        ctx.toast('Added image to Licensed form');
      } else {
        setProofStamped(file);
        ctx.toast('Pasted & stamped proof screenshot (WebP)!');
      }
      return true;
    },
    onHealthChange: () => {
      const ready = ctx.state.online && ctx.state.activeProject;
      btnSave.disabled = !ready;
      btnOpen.disabled = !ready;
    },
  };
}

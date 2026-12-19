/**
 * Proof screenshot smart compressor & legal footer stamper (Fstudio Companion v1.3.0).
 * - Applies ONLY to proof screenshots (never touches main media assets!).
 * - Converts to WebP (quality 0.82), max width 1500px (never shrinks below 1200px).
 * - Extends canvas height by +34px at the bottom (never covers webpage text) and burns:
 *     URL: https://...   |   Captured: YYYY-MM-DD HH:MM UTC
 */

const MAX_PROOF_WIDTH = 1500;
const FOOTER_HEIGHT = 34;
const WEBP_QUALITY = 0.82;

export function dataUrlToFile(dataUrl, filename) {
  const match = String(dataUrl || '').match(/^data:([^;,]+);base64,(.+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], filename, { type: mime });
}

function formatUtcStamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${p(date.getUTCMonth() + 1)}-${p(date.getUTCDate())} ${p(date.getUTCHours())}:${p(date.getUTCMinutes())} UTC`;
}

function fitText(ctx, text, maxWidth) {
  if (maxWidth <= 20) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo)}…` : '';
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

async function decodeBitmap(blob) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob);
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode proof image'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function stampAndCompressProof(fileOrDataUrl, sourcePageUrl = '') {
  const srcFile =
    typeof fileOrDataUrl === 'string'
      ? dataUrlToFile(fileOrDataUrl, `proof_${Date.now()}.png`)
      : fileOrDataUrl;
  if (!srcFile) throw new Error('Invalid proof image');

  let bitmap = null;
  try {
    bitmap = await decodeBitmap(srcFile);
    const origW = bitmap.width || 0;
    const origH = bitmap.height || 0;
    if (origW <= 0 || origH <= 0) {
      return { file: srcFile, stamped: false, sizeBytes: srcFile.size };
    }

    let targetW = origW;
    let targetH = origH;
    if (origW > MAX_PROOF_WIDTH) {
      targetW = MAX_PROOF_WIDTH;
      targetH = Math.max(1, Math.round((origH * MAX_PROOF_WIDTH) / origW));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH + FOOTER_HEIGHT;

    const ctx = canvas.getContext('2d');
    if (!ctx) return { file: srcFile, stamped: false, sizeBytes: srcFile.size };

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    // Legal proof footer bar (extends below image, never overlaps screenshot)
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(0, targetH, targetW, FOOTER_HEIGHT);
    ctx.fillStyle = '#22d3c5';
    ctx.fillRect(0, targetH, targetW, 1);

    const fontSize = targetW >= 900 ? 12 : 11;
    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    const textY = targetH + Math.round(FOOTER_HEIGHT / 2) + 1;

    const rightText = `Captured: ${formatUtcStamp()}`;
    const rightWidth = ctx.measureText(rightText).width;
    ctx.fillStyle = '#9ca3af';
    ctx.fillText(rightText, Math.max(10, targetW - rightWidth - 12), textY);

    const cleanUrl = String(sourcePageUrl || '').trim() || 'Manual proof capture';
    const leftAvail = targetW - rightWidth - 36;
    if (leftAvail > 60) {
      const leftText = fitText(ctx, `URL: ${cleanUrl}`, leftAvail);
      ctx.fillStyle = '#f2f2f6';
      ctx.fillText(leftText, 12, textY);
    }

    let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
    let ext = '.webp';
    if (!blob || !blob.type) {
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
      ext = '.jpg';
    }
    if (!blob) return { file: srcFile, stamped: false, sizeBytes: srcFile.size };

    const stem = (srcFile.name || `proof_${Date.now()}`).replace(/\.[^.]+$/, '');
    const outFile = new File([blob], `${stem}${ext}`, { type: blob.type });
    return {
      file: outFile,
      stamped: true,
      width: canvas.width,
      height: canvas.height,
      sizeBytes: outFile.size,
    };
  } catch {
    return { file: srcFile, stamped: false, sizeBytes: srcFile.size };
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

/**
 * Site-specific DOM metadata extractor for Fstudio Companion v1.3.0.
 * - Parses structured DOM on Wikimedia Commons, Library of Congress, and NARA.
 * - On unknown websites, reads ONLY document.title, author meta, and explicit
 *   rel="license" links — NEVER guesses Public Domain or CC0 from page prose.
 */

export const LICENSE_PRESETS = [
  'Public Domain (Pre-1931)',
  'Public Domain (PD-USGov / PD NASA)',
  'Public Domain (PD-Harris-Ewing)',
  'Public Domain (LOC · No known restrictions)',
  'Public Domain (NARA · Unrestricted)',
  'CC0 1.0 Public Domain',
  'CC BY 4.0 (Attribution Required)',
  'CC BY 3.0 (Attribution Required)',
  'CC BY-SA 4.0 (ShareAlike — Risky for YouTube)',
  'CC BY-NC 4.0 (NonCommercial — Avoid)',
  'Licensed / Paid Stock',
  'Free Commercial License (Pixabay/Unsplash/Pexels)',
  'AI Generated (Original)',
  'Fair Use / Editorial',
];

const RISKY_LICENSE_RE =
  /\b(by-sa|by-nc|by-nd|sharealike|share-alike|noncommercial|non-commercial|no\s*derivatives?|possibly\s+restricted|all\s+rights\s+reserved|copyrighted)\b/i;

export function isRiskyLicenseText(licenseType) {
  const txt = String(licenseType || '').trim();
  if (!txt) return false;
  const low = txt.toLowerCase();
  if (low.includes('no known restrictions') || low.includes('no known copyright restrictions')) {
    return false;
  }
  if (low.includes('unrestricted')) return false;
  return RISKY_LICENSE_RE.test(txt);
}

export function buildWaybackUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s.startsWith('http://') && !s.startsWith('https://')) return '';
  return `https://web.archive.org/save/${s}`;
}

function isScriptableTabUrl(url) {
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return false;
  try {
    const u = new URL(url);
    if (u.hostname === 'chrome.google.com' || u.hostname === 'chromewebstore.google.com') return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Self-contained DOM extractor injected via chrome.scripting.executeScript.
 * Must NOT reference any outer variables or imports.
 */
function extractPageLicenseDom() {
  const clean = (s, max = 240) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const absUrl = (href) => {
    if (!href) return '';
    try {
      return new URL(href, location.href).href;
    } catch {
      return '';
    }
  };
  const metaContent = (sel) => clean(document.querySelector(sel)?.getAttribute('content') || '');

  const host = location.hostname.toLowerCase();
  const pageUrl = location.href;
  const out = {
    source_page_url: pageUrl,
    original_source: '',
    license_type: '',
    author: '',
    image_download_url: '',
    suggested_filename: '',
    warning: '',
    parser: 'generic',
  };

  // 1. Wikimedia Commons structured DOM
  if (host.endsWith('wikimedia.org') && /\/wiki\/file:/i.test(location.pathname)) {
    out.parser = 'wikimedia_dom';
    const rawFile = location.pathname.split(/\/wiki\/file:/i)[1] || '';
    if (rawFile) {
      try {
        out.suggested_filename = decodeURIComponent(rawFile).replace(/\s+/g, '_');
      } catch {
        out.suggested_filename = rawFile;
      }
    }

    const shortNodes = Array.from(document.querySelectorAll('.licensetpl_short'));
    const shorts = [...new Set(shortNodes.map((n) => clean(n.textContent, 80)).filter(Boolean))];
    const longText = clean(document.querySelector('.licensetpl_long')?.textContent || '', 260);
    const shortJoin = shorts.join(' / ');
    if (shortJoin) {
      out.license_type = /public\s+domain|\bpd\b/i.test(shortJoin) && !/^public\s+domain$/i.test(shortJoin)
        ? `Public Domain (${shortJoin})`
        : shortJoin;
    } else if (/public\s+domain/i.test(longText)) {
      out.license_type = 'Public Domain';
    }

    const autCell = document.querySelector('#fileinfotpl_aut + td, td#fileinfotpl_aut ~ td');
    const srcCell = document.querySelector('#fileinfotpl_src + td, td#fileinfotpl_src ~ td');
    if (autCell) out.author = clean(autCell.textContent, 160);
    if (srcCell) out.original_source = clean(srcCell.textContent, 200);

    const fullLink =
      document.querySelector('.fullMedia a.internal') ||
      document.querySelector('.fullImageLink a') ||
      document.querySelector('a.internal[href*="upload.wikimedia.org"]');
    if (fullLink?.getAttribute('href')) {
      out.image_download_url = absUrl(fullLink.getAttribute('href'));
    }
    return out;
  }

  // 2. Library of Congress (loc.gov)
  if (host === 'loc.gov' || host.endsWith('.loc.gov')) {
    out.parser = 'loc_dom';
    const map = {};
    const dts = Array.from(document.querySelectorAll('dt, th'));
    for (const dt of dts) {
      const k = clean(dt.textContent, 60).toLowerCase();
      const dd = dt.nextElementSibling;
      if (k && dd) map[k] = clean(dd.textContent, 240);
    }
    const rights =
      map['rights advisory'] ||
      clean(document.querySelector('#rights-and-access, .rights-advisory')?.textContent || '', 240);
    const lowR = rights.toLowerCase();
    if (lowR.includes('no known restrictions')) {
      out.license_type = 'Public Domain (LOC · No known restrictions)';
    } else if (lowR.includes('restricted') || lowR.includes('copyright')) {
      out.license_type = 'Possibly Restricted (Check LOC Rights Advisory)';
      out.warning = 'Library of Congress indicates possible rights restrictions — verify before use.';
    }
    out.author = map['contributor names'] || map['creator'] || map['created / published'] || '';
    const refId = map['reproduction number'] || map['digital id'] || map['call number'] || '';
    out.original_source = refId ? `Library of Congress (${refId})` : 'Library of Congress';
    const ogImg = metaContent('meta[property="og:image"]');
    if (ogImg) out.image_download_url = absUrl(ogImg);
    return out;
  }

  // 3. US National Archives (catalog.archives.gov)
  if (host === 'catalog.archives.gov') {
    out.parser = 'nara_dom';
    const idMatch = location.pathname.match(/\/id\/(\d+)/i);
    const naid = idMatch ? idMatch[1] : '';
    const bodyText = document.body?.innerText || '';

    // Modern NARA Angular UI shows "Use: Unrestricted" / "Use: Restricted" / "Use: Specific Use Restriction"
    // Older UI / details views may show "Use Restriction(s): Unrestricted"
    const useMatch =
      bodyText.match(/(?:^|\n)\s*Use\s*:\s*([^\n]{3,140})/i) ||
      bodyText.match(/Use\s+Restriction\(s\)[\s:]+([^\n]{3,140})/i);
    const restrVal = clean(useMatch ? useMatch[1] : '', 140);
    const lowRestr = restrVal.toLowerCase();

    // Extract Record Group & Series from "Part of" cards
    const rgMatch = bodyText.match(/Record\s+Group\s+(\d+)\s*[\r\n]+\s*([^\n]{3,140})/i);
    const rgNum = rgMatch ? rgMatch[1] : '';
    const rgTitle = rgMatch ? clean(rgMatch[2], 120) : '';

    // Extract Creator strictly AFTER the "Creator" section heading so we never grab text above it
    let creator = '';
    const creatorBlock = bodyText.match(/(?:^|\n)\s*Creator(?:\(s\)|s)?\s*[\r\n]+([\s\S]{1,420})/i);
    if (creatorBlock) {
      const lines = creatorBlock[1]
        .split(/\r?\n/)
        .map((l) => clean(l, 160))
        .filter(
          (l) =>
            l &&
            !/^(most\s+recent|contributor|explore\s+this|show\s+more|view\s+all|contact|details|scope\s*&|\d{4}\s*[–-]\s*\d{4}|ca\.\s*\d{4})/i.test(
              l
            )
        );
      if (lines.length > 0) creator = lines[0];
    }
    if (!creator && rgTitle) {
      creator = rgTitle.replace(/^Records\s+of\s+(the\s+)?/i, '').trim() || rgTitle;
    }
    out.author = creator;

    const govHint = `${creator} ${rgTitle} ${rgNum ? 'Record Group' : ''}`;
    const isUsGov =
      /record\s+group|army|navy|air\s+force|war\s+department|department\s+of|nasa|naca|u\.s\.|united\s+states|federal|coast\s+guard|marine\s+corps|office\s+of\s+war|bureau\s+of|national\s+park|national\s+archives|signal\s+corps/i.test(
        govHint
      );

    if (
      lowRestr &&
      lowRestr.includes('unrestricted') &&
      !lowRestr.includes('specific') &&
      !lowRestr.includes('copyright') &&
      !lowRestr.includes('donor')
    ) {
      if (isUsGov) {
        out.license_type = 'Public Domain (NARA · PD-USGov · Unrestricted)';
      } else {
        out.license_type = 'Public Domain (NARA · Unrestricted — Verify Creator)';
        out.warning = 'NARA shows Use: Unrestricted — verify Creator is US Gov or pre-1931 (not a private copyright holder).';
      }
    } else if (
      lowRestr &&
      (/\brestricted\b/.test(lowRestr) ||
        lowRestr.includes('specific') ||
        lowRestr.includes('copyright') ||
        lowRestr.includes('donor'))
    ) {
      out.license_type = `Possibly Restricted (NARA: ${restrVal.slice(0, 80)})`;
      out.warning = 'NARA lists a Use Restriction on this record — avoid or verify rights before publishing.';
    } else {
      out.warning = 'Could not read NARA "Use:" status on page — scroll down to verify "Use: Unrestricted" before selecting license.';
    }

    const heading = clean(document.querySelector('h1')?.textContent || '', 120);
    const rgPart = rgNum ? ` · RG ${rgNum}${rgTitle ? ` (${rgTitle})` : ''}` : '';
    const baseSrc = naid ? `US National Archives (NAID: ${naid}${rgPart})` : `US National Archives${rgPart}`;
    out.original_source =
      heading && !baseSrc.toLowerCase().includes(heading.toLowerCase())
        ? `${baseSrc} · ${heading}`.slice(0, 220)
        : baseSrc.slice(0, 220);

    const dlLink =
      document.querySelector('a[download][href*=".jpg"], a[download][href*=".jpeg"], a[download][href*=".png"]') ||
      document.querySelector('a[href*="/medialz/"], a[href*="/stillpix/"], a[href*="/OpaAPI/media/"]');
    const ogImg = metaContent('meta[property="og:image"]');
    if (dlLink?.getAttribute('href')) out.image_download_url = absUrl(dlLink.getAttribute('href'));
    else if (ogImg) out.image_download_url = absUrl(ogImg);
    return out;
  }

  // 4. Generic website (ANY site: news, blogs, museums, archives, stock, Wikipedia articles, etc.)
  // STRICT SAFE MODE: only reads structured meta/JSON-LD/rel="license" — NEVER guesses PD from prose.
  const siteName = metaContent('meta[property="og:site_name"]') || host.replace(/^www\./, '');
  const rawTitle = metaContent('meta[property="og:title"]') || clean(document.title, 140);
  out.original_source = rawTitle ? `${siteName} · ${rawTitle}`.slice(0, 220) : siteName;

  let ldAuthor = '';
  let ldImage = '';
  let ldLicHref = '';
  for (const script of Array.from(document.querySelectorAll('script[type="application/ld+json"]')).slice(0, 8)) {
    try {
      const parsed = JSON.parse(script.textContent || '');
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [parsed];
      for (const node of list) {
        if (!node || typeof node !== 'object') continue;
        if (!ldAuthor) {
          const a = Array.isArray(node.author) ? node.author[0] : node.author || node.creator;
          const nm = typeof a === 'string' ? a : a?.name;
          if (nm && !String(nm).startsWith('http')) ldAuthor = clean(nm, 140);
        }
        if (!ldImage && node.image) {
          const im = Array.isArray(node.image) ? node.image[0] : node.image;
          const u = typeof im === 'string' ? im : im?.url || im?.contentUrl;
          if (u) ldImage = absUrl(u);
        }
        if (!ldLicHref && typeof node.license === 'string' && node.license.startsWith('http')) {
          ldLicHref = node.license.toLowerCase();
        }
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }

  const metaAuth = metaContent('meta[name="author"]') || metaContent('meta[property="article:author"]');
  out.author = (metaAuth && !metaAuth.startsWith('http') ? metaAuth : '') || ldAuthor;

  // Pick best candidate image from active DOM (og:image -> twitter:image -> JSON-LD -> largest visible <img>)
  const ogImg = metaContent('meta[property="og:image"]') || metaContent('meta[name="twitter:image"]') || ldImage;
  if (ogImg) {
    out.image_download_url = absUrl(ogImg);
  } else {
    let bestImg = '';
    let bestArea = 0;
    for (const im of Array.from(document.querySelectorAll('img'))) {
      const src = im.currentSrc || im.getAttribute('src') || '';
      if (!src || src.startsWith('data:image/svg')) continue;
      const w = im.naturalWidth || 0;
      const h = im.naturalHeight || 0;
      if (w < 220 || h < 150) continue;
      const area = w * h;
      if (area > bestArea) {
        bestArea = area;
        bestImg = absUrl(src);
      }
    }
    if (bestImg) out.image_download_url = bestImg;
  }
  if (out.image_download_url) {
    try {
      const seg = decodeURIComponent(new URL(out.image_download_url).pathname.split('/').pop() || '');
      if (seg && seg.includes('.') && seg.length <= 100) out.suggested_filename = seg;
    } catch {
      // Keep blank
    }
  }

  const licEl =
    document.querySelector('link[rel~="license"][href]') ||
    document.querySelector('a[rel~="license"][href]');
  const licHref = (licEl?.getAttribute('href') || ldLicHref || '').toLowerCase();
  if (licHref.includes('creativecommons.org/publicdomain/zero')) {
    out.license_type = 'CC0 1.0 Public Domain';
  } else if (licHref.includes('creativecommons.org/publicdomain/mark')) {
    out.license_type = 'Public Domain Mark 1.0';
  } else if (licHref.includes('creativecommons.org/licenses/by-sa')) {
    out.license_type = 'CC BY-SA (ShareAlike — Risky for YouTube)';
  } else if (licHref.includes('creativecommons.org/licenses/by-nc')) {
    out.license_type = 'CC BY-NC (NonCommercial — Avoid)';
  } else if (licHref.includes('creativecommons.org/licenses/by-nd')) {
    out.license_type = 'CC BY-ND (NoDerivatives — Avoid)';
  } else if (licHref.includes('creativecommons.org/licenses/by/')) {
    out.license_type = 'CC BY (Attribution Required)';
  } else {
    out.warning = 'Website URL captured — License left Unverified (verify on page & select manually).';
  }
  return out;
}

export async function extractActiveTabMetadata(tab) {
  if (!tab?.id || !isScriptableTabUrl(tab.url || '')) return null;
  if (!chrome.scripting?.executeScript) return null;

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageLicenseDom,
    });
    return results?.[0]?.result || null;
  } catch {
    return null;
  }
}

import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import JSONStorage from '../storage/jsonStorage.js';
import smartLinkService from '../services/smartLinkService.js';

const storage = new JSONStorage();
const SITE_URL = (process.env.CLOUDFLARE_PAGES_DOMAIN || 'https://sfh-press.pages.dev').replace(/\/+$/, '');

function esc(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function plainText(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanBlurb(raw, maxLen = 155) {
  const plain = plainText(raw);
  if (plain.length <= maxLen) return plain;
  const cut = plain.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trim() + '…';
}

const langMetaMap = {
  en: { name: 'English', flag: '🇬🇧' },
  de: { name: 'Deutsch', flag: '🇩🇪' },
  es: { name: 'Español', flag: '🇪🇸' },
  fr: { name: 'Français', flag: '🇫🇷' },
  it: { name: 'Italiano', flag: '🇮🇹' },
  nl: { name: 'Nederlands', flag: '🇳🇱' },
  pt: { name: 'Português', flag: '🇵🇹' },
  ar: { name: 'العربية', flag: '🇸🇦' }
};

export async function buildModernPortal(outputDirArg) {
  await storage.init();
  const outputDir = outputDirArg ? path.resolve(outputDirArg) : path.resolve('cloud_deploy');
  const coversDir = path.join(outputDir, 'covers');
  const linksDir = path.join(outputDir, 'links');
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(coversDir, { recursive: true });
  await fs.mkdir(linksDir, { recursive: true });

  const placeholderWebp = path.join(coversDir, 'placeholder.webp');
  try { await fs.access(placeholderWebp); } catch (_) {
    await sharp({ create: { width: 400, height: 600, channels: 3, background: { r: 244, g: 239, b: 230 } } })
      .webp({ quality: 75 }).toFile(placeholderWebp);
  }

  async function getCoverThumb(proj) {
    if (!proj || !proj.id) return '/covers/placeholder.webp';
    const targetWebp = path.join(coversDir, `${proj.id}.webp`);
    try {
      const cover = await smartLinkService.resolveCoverImage(proj);
      if (cover && cover.localPath) {
        const srcStat = await fs.stat(cover.localPath);
        let needUpdate = true;
        try {
          const dstStat = await fs.stat(targetWebp);
          if (dstStat.mtimeMs >= srcStat.mtimeMs) needUpdate = false;
        } catch (_) {}
        if (needUpdate) {
          await sharp(cover.localPath).resize(400, 600, { fit: 'cover' }).webp({ quality: 82 }).toFile(targetWebp);
        }
        return `/covers/${proj.id}.webp`;
      }
    } catch (_) {}
    try { await fs.access(targetWebp); return `/covers/${proj.id}.webp`; } catch (_) { return '/covers/placeholder.webp'; }
  }

  const allProjects = await storage.listProjects();
  let rawSeriesList = [];
  for (const candPath of ['./storage/series.json', './projects/series.json', './data/series.json']) {
    try {
      const parsed = JSON.parse(await fs.readFile(candPath, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) { rawSeriesList = parsed; break; }
    } catch (_) {}
  }

  const editionsByMaster = new Map();
  const masterProjects = [];
  const langSuffixRe = /_([a-z]{2})$/i;
  for (const p of allProjects) {
    if (!p || !p.id) continue;
    const m = String(p.id).match(langSuffixRe);
    if (p.parentProjectId || m) {
      const parentId = p.parentProjectId || String(p.id).replace(langSuffixRe, '');
      if (!editionsByMaster.has(parentId)) editionsByMaster.set(parentId, []);
      editionsByMaster.get(parentId).push(p);
    } else {
      masterProjects.push(p);
    }
  }

  const seriesGroups = new Map();
  for (const p of masterProjects) {
    const sId = p.seriesId || 'other';
    if (!seriesGroups.has(sId)) seriesGroups.set(sId, []);
    seriesGroups.get(sId).push(p);
  }

  const seriesDefinitions = rawSeriesList
    .filter(s => {
      const grp = seriesGroups.get(s.id) || [];
      return grp.some(b => b.chapters && (Array.isArray(b.chapters) ? b.chapters.length > 0 : Object.keys(b.chapters).length > 0));
    })
    .sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999))
    .map(s => ({
      id: s.id,
      number: s.number || 0,
      title: String(s.title || s.name || s.id).replace(/^\d+\s*[\-\.]\s*/, '').trim()
    }));

  const catalogSeries = [];
  const featuredBooks = [];
  const allBuyableEditions = [];

  for (const sDef of seriesDefinitions) {
    const rawBooks = seriesGroups.get(sDef.id) || [];
    const booksList = [];
    let buyableBooks = 0;

    for (let bIdx = 0; bIdx < rawBooks.length; bIdx++) {
      const p = rawBooks[bIdx];
      const realEditions = [p, ...(editionsByMaster.get(p.id) || [])];
      const seenLangs = new Set();
      const editions = [];

      for (const ed of realEditions) {
        const suf = String(ed.id).match(langSuffixRe);
        const langCode = String(ed.langCode || (suf ? suf[1] : 'en')).toLowerCase().slice(0, 2);
        if (seenLangs.has(langCode)) continue;
        seenLangs.add(langCode);

        const amazonUrl = ed.amazonUrl || null;
        const appleBooksUrl = ed.appleBooksUrl || null;
        const googlePlayUrl = ed.googlePlayUrl || null;
        const draft2digitalUrl = ed.draft2digitalUrl || null;
        const hasBuyLink = Boolean(amazonUrl || appleBooksUrl || googlePlayUrl || draft2digitalUrl || ed.universalUrl || ed.books2readUrl);
        const coverImg = await getCoverThumb(ed);
        const meta = langMetaMap[langCode] || { name: langCode.toUpperCase(), flag: '🌐' };
        const priceNum = Number(ed.price || p.price || 12.99);
        const priceLabel = `$${(Number.isFinite(priceNum) && priceNum > 0 ? priceNum : 12.99).toFixed(2)}`;
        const lastmod = String(ed.updatedAt || ed.createdAt || '').slice(0, 10) || null;

        const edObj = {
          id: ed.id,
          langCode,
          langName: meta.name,
          flag: meta.flag,
          title: ed.title || p.title,
          price: priceLabel,
          coverImg,
          hasBuyLink,
          amazonUrl,
          appleBooksUrl,
          googlePlayUrl,
          draft2digitalUrl,
          landingUrl: `/${encodeURIComponent(ed.id)}/`,
          ...(lastmod ? { lastmod } : {})
        };
        editions.push(edObj);
        if (hasBuyLink) allBuyableEditions.push({ ...edObj, masterId: p.id });
      }

      const buyableEdCount = editions.filter(e => e.hasBuyLink).length;
      if (buyableEdCount > 0) buyableBooks++;

      const masterCover = editions[0]?.coverImg || (await getCoverThumb(p));
      const bookObj = {
        id: p.id,
        seriesId: sDef.id,
        seriesTitle: sDef.title,
        index: bIdx + 1,
        title: p.title || `Book ${bIdx + 1}`,
        author: p.author || p.authorName || 'S.F.H',
        blurb: cleanBlurb(p.description || p.subtitle || ''),
        fromPrice: editions[0]?.price || '$12.99',
        coverImg: masterCover,
        hasBuyLink: buyableEdCount > 0,
        editions
      };
      booksList.push(bookObj);
      if (featuredBooks.length < 4 && (bookObj.hasBuyLink || masterCover !== '/covers/placeholder.webp')) {
        featuredBooks.push(bookObj);
      }
    }

    if (booksList.length > 0) {
      catalogSeries.push({
        id: sDef.id,
        number: sDef.number,
        title: sDef.title,
        totalBooks: booksList.length,
        buyableBooks,
        coverImg: booksList[0].coverImg,
        books: booksList
      });
    }
  }

  const allMasterBooks = catalogSeries.flatMap(s => s.books);
  while (featuredBooks.length < 4 && allMasterBooks.length > featuredBooks.length) {
    const next = allMasterBooks.find(b => !featuredBooks.some(f => f.id === b.id));
    if (!next) break;
    featuredBooks.push(next);
  }

  const heroCovers = featuredBooks.slice(0, 3);
  while (heroCovers.length < 3 && allMasterBooks.length > heroCovers.length) {
    heroCovers.push(allMasterBooks[heroCovers.length]);
  }
  const spotlightSeries = catalogSeries[0] || null;

  await fs.writeFile(
    path.join(outputDir, 'catalog.json'),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      brand: 'S.F.H BOOKS',
      totalSeries: catalogSeries.length,
      totalBooks: allMasterBooks.length,
      buyableEditions: allBuyableEditions.length,
      series: catalogSeries
    }, null, 2),
    'utf8'
  );

  const origamiBirdSvg = `<svg class="bird-mark" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="8,10 28,24 20,38"/>
    <polygon points="28,24 54,14 38,34"/>
    <polygon points="20,38 28,24 38,34 26,48"/>
    <polyline points="54,14 60,17 50,21"/>
    <line x1="20" y1="38" x2="10" y2="48"/>
  </svg>`;

  const renderBookCard = (b, showPlus = true) => {
    const targetUrl = esc(b.editions[0]?.landingUrl || `/${b.id}/`);
    const edLangs = b.editions.map(e => esc(e.langCode.toUpperCase())).slice(0, 4).join(' · ');
    const searchBlob = esc(`${b.title} ${b.seriesTitle} ${b.blurb} ${b.author}`.toLowerCase());
    return `
      <article class="book-card" data-series="${esc(b.seriesId)}" data-search="${searchBlob}" data-buyable="${b.hasBuyLink ? '1' : '0'}" data-price="${esc(b.fromPrice)}" data-sort-title="${esc(b.title.toLowerCase())}">
        <a class="cover-stage" href="${targetUrl}">
          <img src="${esc(b.coverImg)}" alt="${esc(b.title)}" loading="lazy" width="400" height="600" />
        </a>
        <div class="card-body">
          <div class="card-cat">${esc(b.seriesTitle)}</div>
          <h3 class="card-title"><a href="${targetUrl}">${esc(b.title)}</a></h3>
          <div class="card-langs">${edLangs || 'EN'}</div>
          <div class="card-footer">
            <span class="card-price">${esc(b.fromPrice)}</span>
            ${showPlus ? `<a class="card-plus" href="${targetUrl}" aria-label="${esc(b.title)}">+</a>` : ''}
          </div>
        </div>
      </article>
    `;
  };

  const renderSeriesCard = (s) => `
    <a class="series-card" href="?series=${encodeURIComponent(s.id)}" onclick="return filterBySeries('${esc(s.id)}', '${esc(s.title)}', event)">
      <div class="series-thumb"><img src="${esc(s.coverImg)}" alt="${esc(s.title)}" loading="lazy" width="200" height="300" /></div>
      <div class="series-meta">
        <span class="series-eyebrow">${s.totalBooks} <span data-i18n="booksWord">Books</span></span>
        <h3>${esc(s.title)}</h3>
      </div>
    </a>
  `;

  const portalHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>S.F.H BOOKS — Calm, Practical Guides for Everyday Living</title>
  <meta name="description" content="Beautifully designed books on home organization, mindful finance, caregiving, and balanced living — available worldwide in digital and print editions." />
  <link rel="canonical" href="${SITE_URL}/" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --cream: #FBF8F3;
      --cream-soft: #F4EFE6;
      --paper: #FFFFFF;
      --teal: #0D4A54;
      --teal-deep: #083A44;
      --gold: #C8A24A;
      --gold-bright: #DFC06E;
      --ink: #1A2226;
      --muted: #5F6B72;
      --border: #E8E0D2;
      --serif: 'Cormorant Garamond', Georgia, serif;
      --sans: 'Plus Jakarta Sans', 'Tajawal', -apple-system, sans-serif;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body { margin: 0; font-family: var(--sans); background: var(--cream); color: var(--ink); line-height: 1.55; -webkit-font-smoothing: antialiased; }
    html[dir="rtl"] body { font-family: 'Tajawal', var(--sans); }
    a { color: inherit; text-decoration: none; }
    img { display: block; max-width: 100%; }

    /* Top Header */
    .topbar { position: sticky; top: 0; z-index: 40; background: rgba(251, 248, 243, 0.96); backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); }
    .topbar-inner { max-width: 1240px; margin: 0 auto; padding: 14px 24px; display: flex; align-items: center; justify-content: space-between; gap: 20px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; color: var(--ink); }
    .brand .bird-mark { width: 34px; height: 30px; color: var(--gold); flex-shrink: 0; }
    .brand-text { display: flex; flex-direction: column; line-height: 1; }
    .brand-main { font-family: var(--serif); font-size: 23px; font-weight: 600; letter-spacing: 0.08em; color: var(--ink); }
    .brand-sub { font-size: 9px; font-weight: 600; letter-spacing: 0.34em; color: var(--muted); margin-top: 3px; text-transform: uppercase; }
    .nav-links { display: flex; align-items: center; gap: 26px; font-size: 14px; font-weight: 500; color: var(--ink); }
    .nav-links a:hover { color: var(--teal); }
    .topbar-right { display: flex; align-items: center; gap: 14px; }
    .icon-btn { width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: var(--paper); color: var(--ink); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
    .icon-btn:hover { border-color: var(--teal); color: var(--teal); }
    .lang-group { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--muted); }
    .lang-btn { border: 0; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
    .lang-btn.active { color: var(--ink); background: var(--cream-soft); }

    /* Hero Band (Deep Petrol Teal) */
    .hero { background: radial-gradient(circle at 80% 35%, #135A66 0%, var(--teal) 45%, var(--teal-deep) 100%); color: #fff; position: relative; overflow: hidden; }
    .hero-bg-bird { position: absolute; left: -30px; bottom: -20px; width: 260px; height: 220px; color: rgba(223, 192, 110, 0.16); pointer-events: none; }
    .hero-inner { max-width: 1240px; margin: 0 auto; padding: 54px 24px 58px; display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 40px; align-items: center; position: relative; z-index: 2; }
    .hero-eyebrow { display: inline-flex; align-items: center; gap: 12px; font-size: 11.5px; font-weight: 600; letter-spacing: 0.2em; text-transform: uppercase; color: rgba(251, 248, 243, 0.82); margin-bottom: 16px; }
    .hero-eyebrow::after { content: ''; width: 42px; height: 1px; background: rgba(223, 192, 110, 0.6); }
    .hero h1 { font-family: var(--serif); font-size: clamp(42px, 5vw, 64px); line-height: 1.03; font-weight: 600; margin: 0 0 18px; letter-spacing: -0.01em; color: #FBF8F3; }
    .hero h1 .gold-italic { display: inline-block; font-style: italic; font-weight: 500; color: var(--gold-bright); position: relative; }
    .hero h1 .gold-italic::after { content: ''; position: absolute; left: 0; right: 0; bottom: -4px; height: 2px; background: linear-gradient(90deg, transparent, var(--gold-bright), transparent); border-radius: 999px; }
    .hero-lead { font-size: 15.5px; line-height: 1.65; color: rgba(251, 248, 243, 0.86); max-width: 470px; margin: 0 0 28px; }
    .hero-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; margin-bottom: 28px; }
    .btn-gold { display: inline-flex; align-items: center; gap: 10px; background: var(--gold-bright); color: #162226; font-weight: 700; font-size: 14px; padding: 13px 26px; border-radius: 999px; transition: transform .15s, background .15s; }
    .btn-gold:hover { transform: translateY(-1px); background: #E9CE82; }
    .btn-ghost { display: inline-flex; align-items: center; gap: 9px; color: #FBF8F3; font-size: 14px; font-weight: 500; padding: 10px 4px; border-bottom: 1px solid rgba(251, 248, 243, 0.45); }
    .btn-ghost:hover { color: var(--gold-bright); border-color: var(--gold-bright); }
    .hero-trust { display: flex; flex-wrap: wrap; align-items: center; gap: 18px; font-size: 12.5px; color: rgba(251, 248, 243, 0.82); padding-top: 8px; }
    .hero-trust span { display: inline-flex; align-items: center; gap: 6px; }

    /* Hero Right Arch & 3 Fanned Covers */
    .hero-visual { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .arch-stage { position: relative; width: 100%; max-width: 500px; min-height: 330px; background: radial-gradient(circle at 50% 45%, #FBF8F3 0%, #EFE6D8 100%); border-radius: 260px 260px 24px 24px; padding: 36px 24px 44px; display: flex; align-items: center; justify-content: center; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25); }
    .arch-bird { position: absolute; top: 22px; right: 28px; width: 42px; height: 36px; color: var(--gold); opacity: 0.7; }
    .fanned-covers { display: flex; align-items: flex-end; justify-content: center; position: relative; z-index: 2; }
    .fan-book { width: 136px; aspect-ratio: 2/3; border-radius: 8px; overflow: hidden; box-shadow: 0 18px 36px rgba(13, 42, 48, 0.34); border: 1px solid rgba(255,255,255,0.6); transition: transform .25s ease; background: var(--cream-soft); }
    .fan-book img { width: 100%; height: 100%; object-fit: cover; }
    .fan-book.left { transform: rotate(-8deg) translateX(22px) translateY(8px); z-index: 1; }
    .fan-book.center { width: 156px; transform: translateY(-10px); z-index: 3; box-shadow: 0 24px 48px rgba(8, 30, 36, 0.42); }
    .fan-book.right { transform: rotate(8deg) translateX(-22px) translateY(10px); z-index: 2; }
    .fan-book:hover { transform: translateY(-14px) scale(1.03); z-index: 5; }
    .hero-pill { margin-top: -18px; position: relative; z-index: 6; background: var(--paper); color: var(--ink); font-size: 12.5px; font-weight: 600; padding: 9px 18px; border-radius: 999px; box-shadow: 0 10px 24px rgba(0,0,0,0.12); display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--border); }
    .hero-pill .dot { width: 8px; height: 8px; border-radius: 999px; background: var(--teal); }

    /* Mobile-only Search + Pills (hidden on desktop, shown on <= 768px) */
    .mobile-search-wrap { display: none; }
    .mobile-bottom-nav { display: none; }

    /* Main Sections */
    .section { max-width: 1240px; margin: 0 auto; padding: 48px 24px; }
    .section-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 26px; flex-wrap: wrap; }
    .section-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.2em; text-transform: uppercase; color: var(--gold); margin-bottom: 6px; display: flex; align-items: center; gap: 10px; }
    .section-eyebrow::after { content: ''; width: 28px; height: 1px; background: var(--gold); }
    .section-head h2 { font-family: var(--serif); font-size: clamp(28px, 3vw, 38px); font-weight: 600; margin: 0; color: var(--ink); line-height: 1.1; }
    .section-head h2 em { font-style: italic; font-weight: 500; color: var(--teal); }
    .section-blurb { font-size: 14px; color: var(--muted); max-width: 360px; margin: 0; }
    .view-all-link { font-size: 13.5px; font-weight: 600; color: var(--ink); border-bottom: 1px solid var(--ink); padding-bottom: 2px; white-space: nowrap; }
    .view-all-link:hover { color: var(--teal); border-color: var(--teal); }

    /* 4-Column Book Grid */
    .book-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 22px; }
    .book-card { background: var(--paper); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; transition: transform .18s, box-shadow .18s; }
    .book-card:hover { transform: translateY(-3px); box-shadow: 0 14px 28px rgba(26, 34, 38, 0.08); }
    .cover-stage { background: var(--cream-soft); padding: 22px 26px; display: flex; align-items: center; justify-content: center; }
    .cover-stage img { width: 100%; max-width: 175px; height: auto; aspect-ratio: 2/3; object-fit: cover; border-radius: 6px; box-shadow: 0 10px 22px rgba(26, 34, 38, 0.16); }
    .card-body { padding: 16px 18px 18px; display: flex; flex-direction: column; flex: 1; }
    .card-cat { font-size: 10.5px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .card-title { font-family: var(--serif); font-size: 20px; font-weight: 600; line-height: 1.2; margin: 0 0 6px; color: var(--ink); }
    .card-langs { font-size: 11.5px; color: var(--muted); margin-bottom: 12px; }
    .card-footer { margin-top: auto; display: flex; align-items: center; justify-content: space-between; padding-top: 8px; }
    .card-price { font-size: 15px; font-weight: 700; color: var(--ink); }
    .card-plus { width: 30px; height: 30px; border-radius: 999px; border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 17px; color: var(--ink); transition: all .15s; }
    .card-plus:hover { background: var(--teal); border-color: var(--teal); color: #fff; }

    /* Search & Filter Toolbar */
    .catalog-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px; margin-bottom: 22px; background: var(--paper); border: 1px solid var(--border); border-radius: 14px; padding: 12px 16px; }
    .search-box { flex: 1; min-width: 240px; display: flex; align-items: center; gap: 10px; }
    .search-box input { width: 100%; border: 0; outline: none; font-size: 14px; font-family: inherit; background: transparent; color: var(--ink); }
    .toolbar-right { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .check-label { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); cursor: pointer; }
    .sort-select { border: 1px solid var(--border); background: var(--cream); color: var(--ink); border-radius: 8px; padding: 7px 12px; font-size: 13px; font-family: inherit; }
    .filter-pill-bar { display: none; align-items: center; justify-content: space-between; background: var(--cream-soft); border: 1px solid var(--border); border-radius: 10px; padding: 10px 14px; margin-bottom: 18px; font-size: 13.5px; }
    .filter-pill-bar.on { display: flex; }
    .clear-btn { border: 0; background: var(--teal); color: #fff; border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }

    /* Series Band */
    .series-section { background: var(--cream-soft); border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
    .series-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
    .series-card { background: var(--paper); border: 1px solid var(--border); border-radius: 14px; padding: 14px; display: flex; align-items: center; gap: 14px; transition: border-color .15s, transform .15s; }
    .series-card:hover { border-color: var(--teal); transform: translateY(-2px); }
    .series-thumb { width: 64px; height: 96px; flex-shrink: 0; border-radius: 6px; overflow: hidden; background: var(--cream-soft); }
    .series-thumb img { width: 100%; height: 100%; object-fit: cover; }
    .series-eyebrow { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: var(--gold); }
    .series-meta h3 { font-family: var(--serif); font-size: 19px; font-weight: 600; margin: 4px 0 0; color: var(--ink); line-height: 1.2; }

    /* About Band */
    .about-box { background: var(--paper); border: 1px solid var(--border); border-radius: 18px; padding: 36px; display: grid; grid-template-columns: 1.2fr 0.8fr; gap: 32px; align-items: center; }
    .about-box h2 { font-family: var(--serif); font-size: 32px; margin: 0 0 12px; }
    .about-box p { color: var(--muted); margin: 0 0 12px; font-size: 15px; }

    /* Bottom Teal Trust Bar (matches Image 1 bottom strip) */
    .footer-band { background: var(--teal-deep); color: #FBF8F3; }
    .footer-trust { max-width: 1240px; margin: 0 auto; padding: 28px 24px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.12); }
    .trust-item { display: flex; align-items: flex-start; gap: 12px; }
    .trust-icon { color: var(--gold-bright); font-size: 18px; flex-shrink: 0; margin-top: 2px; }
    .trust-title { font-size: 13.5px; font-weight: 700; margin: 0 0 2px; }
    .trust-sub { font-size: 12px; color: rgba(251, 248, 243, 0.72); margin: 0; }
    .trust-quote { font-family: var(--serif); font-style: italic; font-size: 16px; color: #FBF8F3; line-height: 1.35; }
    .trust-quote span { display: block; font-family: var(--sans); font-style: normal; font-size: 11.5px; color: var(--gold-bright); margin-top: 4px; }
    .footer-bottom { max-width: 1240px; margin: 0 auto; padding: 16px 24px; display: flex; justify-content: space-between; font-size: 12px; color: rgba(251, 248, 243, 0.65); flex-wrap: wrap; gap: 12px; }

    .empty-state { display: none; text-align: center; padding: 48px 20px; color: var(--muted); }

    @media (max-width: 1024px) {
      .hero-inner { grid-template-columns: 1fr; text-align: center; }
      .hero-lead { margin: 0 auto 24px; }
      .hero-actions, .hero-trust { justify-content: center; }
      .book-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .series-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .footer-trust { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .about-box { grid-template-columns: 1fr; }
    }
    @media (max-width: 720px) {
      .nav-links, .icon-btn { display: none; }
      .topbar-inner { padding: 12px 16px; }
      .hero-inner { padding: 32px 16px 38px; }
      .arch-stage { min-height: 250px; padding: 26px 14px 34px; }
      .fan-book { width: 98px; }
      .fan-book.center { width: 116px; }
      .section { padding: 32px 16px; }
      .book-grid { gap: 12px; }
      .cover-stage { padding: 14px; }
      .card-body { padding: 12px; }
      .card-title { font-size: 16px; }
      .series-grid, .footer-trust { grid-template-columns: 1fr; }
      body { padding-bottom: 66px; }
      .mobile-bottom-nav { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; background: var(--paper); border-top: 1px solid var(--border); display: grid; grid-template-columns: repeat(4, 1fr); padding: 8px 6px; }
      .m-nav-btn { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; font-weight: 600; color: var(--muted); border: 0; background: transparent; padding: 4px; cursor: pointer; }
      .m-nav-btn.active { color: var(--teal); }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#top" onclick="showTab('home')">
        ${origamiBirdSvg}
        <span class="brand-text">
          <span class="brand-main">S.F.H</span>
          <span class="brand-sub">BOOKS —</span>
        </span>
      </a>
      <nav class="nav-links" aria-label="Primary">
        <a href="#seriesBand" data-i18n="navSeries">Series</a>
        <a href="#catalog-books" data-i18n="navBooks">Books</a>
        <a href="#aboutSection" data-i18n="navAbout">About</a>
        <a href="/links/" data-i18n="navLinks">All Links</a>
      </nav>
      <div class="topbar-right">
        <button type="button" class="icon-btn" onclick="document.getElementById('searchInput').focus()" aria-label="Search">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        </button>
        <div class="lang-group" role="group" aria-label="Language">
          <button type="button" class="lang-btn active" data-lang="en" onclick="setLang('en')">EN</button>
          <button type="button" class="lang-btn" data-lang="de" onclick="setLang('de')">DE</button>
          <button type="button" class="lang-btn" data-lang="fr" onclick="setLang('fr')">FR</button>
          <button type="button" class="lang-btn" data-lang="it" onclick="setLang('it')">IT</button>
          <button type="button" class="lang-btn" data-lang="ar" onclick="setLang('ar')">AR</button>
        </div>
      </div>
    </div>
  </header>

  <section class="hero" id="top">
    <svg class="hero-bg-bird" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">
      <polygon points="8,10 28,24 20,38"/><polygon points="28,24 54,14 38,34"/><polygon points="20,38 28,24 38,34 26,48"/>
    </svg>
    <div class="hero-inner">
      <div>
        <div class="hero-eyebrow" data-i18n="heroEyebrow">A DIFFERENT KIND OF LIBRARY</div>
        <h1>
          <span data-i18n="heroLine1">Calm, Practical Guides for</span>
          <span class="gold-italic" data-i18n="heroLine2">Everyday Living</span>
        </h1>
        <p class="hero-lead" data-i18n="heroLead">Beautifully designed books to help you live more intentionally, feel more at ease, and make space for what truly matters.</p>
        <div class="hero-actions">
          <a class="btn-gold" href="#catalog-books"><span data-i18n="exploreBooks">Explore Books</span> →</a>
          <a class="btn-ghost" href="#seriesBand"><span>▶</span> <span data-i18n="browseSeries">Browse Series</span></a>
        </div>
        <div class="hero-trust">
          <span>✦ <span data-i18n="trust1">Amazon, Apple & Google Play</span></span>
          <span>✦ <span data-i18n="trust2">Digital & Print Editions</span></span>
          <span>✦ <span data-i18n="trust3">Multi-Language Catalog</span></span>
        </div>
      </div>
      <div class="hero-visual">
        <div class="arch-stage">
          <svg class="arch-bird" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="1.4"><polygon points="8,10 28,24 20,38"/><polygon points="28,24 54,14 38,34"/><polygon points="20,38 28,24 38,34 26,48"/></svg>
          <div class="fanned-covers">
            ${heroCovers[0] ? `<a class="fan-book left" href="${esc(heroCovers[0].editions[0]?.landingUrl || '/' + heroCovers[0].id + '/')}"><img src="${esc(heroCovers[0].coverImg)}" alt="${esc(heroCovers[0].title)}" width="240" height="360" /></a>` : ''}
            ${heroCovers[1] ? `<a class="fan-book center" href="${esc(heroCovers[1].editions[0]?.landingUrl || '/' + heroCovers[1].id + '/')}"><img src="${esc(heroCovers[1].coverImg)}" alt="${esc(heroCovers[1].title)}" width="280" height="420" /></a>` : ''}
            ${heroCovers[2] ? `<a class="fan-book right" href="${esc(heroCovers[2].editions[0]?.landingUrl || '/' + heroCovers[2].id + '/')}"><img src="${esc(heroCovers[2].coverImg)}" alt="${esc(heroCovers[2].title)}" width="240" height="360" /></a>` : ''}
          </div>
        </div>
        <div class="hero-pill"><span class="dot"></span> <span data-i18n="heroPill">${catalogSeries.length} Curated Series · ${allMasterBooks.length} Books</span></div>
      </div>
    </div>
  </section>

  <section class="section" id="featuredSection">
    <div class="section-head">
      <div>
        <div class="section-eyebrow" data-i18n="curatedLabel">CURATED COLLECTIONS</div>
        <h2><span data-i18n="featuredTitle">Featured</span> <em data-i18n="featuredItalic">Books</em></h2>
      </div>
      <p class="section-blurb" data-i18n="featuredBlurb">Practical, beautifully made guides for a calmer life — designed to be kept, gifted, and revisited.</p>
      <a class="view-all-link" href="#seriesBand"><span data-i18n="viewAllSeries">View all series</span> →</a>
    </div>
    <div class="book-grid">
      ${featuredBooks.map(b => renderBookCard(b, true)).join('')}
    </div>
  </section>

  <section class="series-section" id="seriesBand">
    <div class="section">
      <div class="section-head">
        <div>
          <div class="section-eyebrow" data-i18n="seriesEyebrow">COMPLETE LIBRARIES</div>
          <h2><span data-i18n="allSeriesTitle">All</span> <em data-i18n="seriesItalic">Series</em></h2>
        </div>
        <a class="view-all-link" href="#catalog-books" onclick="clearSeriesFilter()"><span data-i18n="showAllBooks">Show all books</span> →</a>
      </div>
      <div class="series-grid">
        ${catalogSeries.map(renderSeriesCard).join('')}
      </div>
    </div>
  </section>

  <section class="section" id="catalog-books">
    <div class="section-head">
      <div>
        <div class="section-eyebrow" data-i18n="catalogEyebrow">FULL CATALOG</div>
        <h2><span data-i18n="browseTitle">Explore All</span> <em data-i18n="booksItalic">Books</em></h2>
      </div>
      <div id="booksCount" style="font-size:13.5px; color:var(--muted); font-weight:600;"></div>
    </div>

    <div class="catalog-toolbar">
      <div class="search-box">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);flex-shrink:0;"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="searchInput" type="search" placeholder="Search books, series, or topics..." oninput="filterCatalog()" />
      </div>
      <div class="toolbar-right">
        <label class="check-label"><input type="checkbox" id="onlyBuyable" onchange="filterCatalog()" /> <span data-i18n="onlyAvailable">Available to buy only</span></label>
        <select id="sortSelect" class="sort-select" onchange="applySort()">
          <option value="series">Sort: Series Order</option>
          <option value="title">Sort: Title A–Z</option>
          <option value="priceAsc">Price: Low to High</option>
          <option value="priceDesc">Price: High to Low</option>
        </select>
      </div>
    </div>

    <div class="filter-pill-bar" id="filterBar">
      <span><strong data-i18n="filteringBy">Filtered by series:</strong> <span id="filterLabel"></span></span>
      <button type="button" class="clear-btn" onclick="clearSeriesFilter()" data-i18n="clearFilter">Clear filter</button>
    </div>

    <div class="book-grid" id="booksGrid">
      ${allMasterBooks.map(b => renderBookCard(b, true)).join('')}
    </div>
    <div class="empty-state" id="emptyState" data-i18n="emptySearch">No matching books found. Try another keyword.</div>
  </section>

  <section class="section" id="aboutSection" style="padding-top:0;">
    <div class="about-box">
      <div>
        <div class="section-eyebrow">S.F.H BOOKS</div>
        <h2 data-i18n="aboutTitle">Thoughtful guides for real life</h2>
        <p data-i18n="aboutP1">Every title in the S.F.H BOOKS catalog is crafted for clarity, calm pacing, and immediate everyday use — covering home organization, mindful finances, caregiving, and balanced living.</p>
        <p data-i18n="aboutP2">Available globally across Amazon Kindle, Apple Books, and Google Play Books in multiple languages.</p>
      </div>
      <div style="background:var(--cream-soft);border-radius:14px;padding:24px;border:1px solid var(--border);">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:var(--teal);margin-bottom:8px;">OFFICIAL LINKS</div>
        <p style="margin:0 0 14px;font-size:14px;">Browse our complete directory of store editions and series.</p>
        <a class="btn-gold" href="/links/" style="background:var(--teal);color:#fff;">Open Links Hub →</a>
      </div>
    </div>
  </section>

  <footer class="footer-band">
    <div class="footer-trust">
      <div class="trust-item"><span class="trust-icon">✦</span><div><p class="trust-title">Digital & Print Editions</p><p class="trust-sub">Kindle, EPUB & Paperback</p></div></div>
      <div class="trust-item"><span class="trust-icon">✦</span><div><p class="trust-title">Worldwide Availability</p><p class="trust-sub">Amazon, Apple & Google Play</p></div></div>
      <div class="trust-item"><span class="trust-icon">✦</span><div><p class="trust-title">Multi-Language Library</p><p class="trust-sub">English, German, French & Italian</p></div></div>
      <div class="trust-quote">“Books that make everyday life feel a little more beautiful.”<span>— S.F.H BOOKS</span></div>
    </div>
    <div class="footer-bottom">
      <span>© ${new Date().getFullYear()} S.F.H BOOKS. All rights reserved.</span>
      <span><a href="/sitemap.xml">Sitemap</a> · <a href="/links/">Links</a></span>
    </div>
  </footer>

  <nav class="mobile-bottom-nav" aria-label="Mobile Navigation">
    <button type="button" class="m-nav-btn active" onclick="showTab('home', this)"><span>🏠</span><span data-i18n="navHome">Home</span></button>
    <button type="button" class="m-nav-btn" onclick="showTab('books', this)"><span>📚</span><span data-i18n="navBooks">Books</span></button>
    <button type="button" class="m-nav-btn" onclick="showTab('series', this)"><span>🗂️</span><span data-i18n="navSeries">Series</span></button>
    <button type="button" class="m-nav-btn" onclick="cycleLang()"><span>🌐</span><span id="mobileLangBadge">EN</span></button>
  </nav>

  <script>
    const i18n = {
      en: { navHome:'Home', navSeries:'Series', navBooks:'Books', navAbout:'About', navLinks:'All Links', heroEyebrow:'A DIFFERENT KIND OF LIBRARY', heroLine1:'Calm, Practical Guides for', heroLine2:'Everyday Living', heroLead:'Beautifully designed books to help you live more intentionally, feel more at ease, and make space for what truly matters.', exploreBooks:'Explore Books', browseSeries:'Browse Series', heroPill:'${catalogSeries.length} Curated Series · ${allMasterBooks.length} Books', trust1:'Amazon, Apple & Google Play', trust2:'Digital & Print Editions', trust3:'Multi-Language Catalog', curatedLabel:'CURATED COLLECTIONS', featuredTitle:'Featured', featuredItalic:'Books', featuredBlurb:'Practical, beautifully made guides for a calmer life — designed to be kept, gifted, and revisited.', viewAllSeries:'View all series', seriesEyebrow:'COMPLETE LIBRARIES', allSeriesTitle:'All', seriesItalic:'Series', showAllBooks:'Show all books', catalogEyebrow:'FULL CATALOG', browseTitle:'Explore All', booksItalic:'Books', onlyAvailable:'Available to buy only', filteringBy:'Filtered by series:', clearFilter:'Clear filter', emptySearch:'No matching books found. Try another keyword.', showing:'Showing', booksWord:'Books', aboutTitle:'Thoughtful guides for real life', aboutP1:'Every title in the S.F.H BOOKS catalog is crafted for clarity, calm pacing, and immediate everyday use.', aboutP2:'Available globally across Amazon Kindle, Apple Books, and Google Play Books in multiple languages.' },
      de: { navHome:'Start', navSeries:'Reihen', navBooks:'Bücher', navAbout:'Über uns', navLinks:'Alle Links', heroEyebrow:'EINE BESONDERE BIBLIOTHEK', heroLine1:'Ruhige, praktische Ratgeber für', heroLine2:'den Alltag', heroLead:'Sorgfältig gestaltete Bücher für mehr Klarheit, Ruhe und Struktur im Alltag.', exploreBooks:'Bücher entdecken', browseSeries:'Reihen ansehen', heroPill:'${catalogSeries.length} kuratierte Reihen · ${allMasterBooks.length} Bücher', trust1:'Amazon, Apple & Google Play', trust2:'Digital & Taschenbuch', trust3:'Mehrsprachiger Katalog', curatedLabel:'AUSGEWÄHLTE SAMMLUNGEN', featuredTitle:'Ausgewählte', featuredItalic:'Bücher', featuredBlurb:'Praktische, liebevoll gestaltete Begleiter für ein ruhigeres Leben.', viewAllSeries:'Alle Reihen', seriesEyebrow:'ALLE REIHEN', allSeriesTitle:'Alle', seriesItalic:'Reihen', showAllBooks:'Alle Bücher zeigen', catalogEyebrow:'GESAMTKATALOG', browseTitle:'Alle', booksItalic:'Bücher', onlyAvailable:'Nur verfügbare Titel', filteringBy:'Gefiltert nach Reihe:', clearFilter:'Filter zurücksetzen', emptySearch:'Keine passenden Bücher gefunden.', showing:'Angezeigt', booksWord:'Bücher', aboutTitle:'Durchdachte Ratgeber für das echte Leben', aboutP1:'Jeder Titel im S.F.H BOOKS Katalog ist auf Klarheit und sofortige Praxistauglichkeit ausgelegt.', aboutP2:'Weltweit erhältlich auf Amazon Kindle, Apple Books und Google Play.' },
      fr: { navHome:'Accueil', navSeries:'Séries', navBooks:'Livres', navAbout:'À propos', navLinks:'Liens', heroEyebrow:'UNE BIBLIOTHÈQUE DIFFÉRENTE', heroLine1:'Des guides calmes et pratiques pour', heroLine2:'la vie quotidienne', heroLead:'Des livres conçus avec soin pour vivre avec plus d’intention et de sérénité.', exploreBooks:'Explorer les livres', browseSeries:'Voir les séries', heroPill:'${catalogSeries.length} séries · ${allMasterBooks.length} livres', trust1:'Amazon, Apple & Google Play', trust2:'Numérique & Broché', trust3:'Catalogue multilingue', curatedLabel:'COLLECTIONS CHOISIES', featuredTitle:'Livres en', featuredItalic:'Vedette', featuredBlurb:'Des guides pratiques et élégants pour une vie plus sereine.', viewAllSeries:'Voir les séries', seriesEyebrow:'COLLECTIONS COMPLÈTES', allSeriesTitle:'Toutes les', seriesItalic:'Séries', showAllBooks:'Tous les livres', catalogEyebrow:'CATALOGUE COMPLET', browseTitle:'Explorer tous les', booksItalic:'Livres', onlyAvailable:'Disponibles uniquement', filteringBy:'Filtré par série :', clearFilter:'Effacer', emptySearch:'Aucun livre trouvé.', showing:'Affichage', booksWord:'Livres', aboutTitle:'Des guides pensés pour la vraie vie', aboutP1:'Chaque titre S.F.H BOOKS privilégie la clarté et l’application concrète au quotidien.', aboutP2:'Disponible dans le monde entier sur Amazon, Apple Books et Google Play.' },
      it: { navHome:'Home', navSeries:'Serie', navBooks:'Libri', navAbout:'Chi siamo', navLinks:'Tutti i link', heroEyebrow:'UNA LIBRERIA DIVERSA', heroLine1:'Guide calme e pratiche per', heroLine2:'la vita quotidiana', heroLead:'Libri curati nei dettagli per vivere con più equilibrio, chiarezza e serenità.', exploreBooks:'Esplora i libri', browseSeries:'Sfoglia le serie', heroPill:'${catalogSeries.length} serie · ${allMasterBooks.length} libri', trust1:'Amazon, Apple & Google Play', trust2:'Digitale & Cartaceo', trust3:'Catalogo multilingue', curatedLabel:'COLLEZIONI SELEZIONATE', featuredTitle:'Libri in', featuredItalic:'Evidenza', featuredBlurb:'Guide pratiche ed eleganti per una vita più serena.', viewAllSeries:'Vedi le serie', seriesEyebrow:'COLLEZIONI COMPLETE', allSeriesTitle:'Tutte le', seriesItalic:'Serie', showAllBooks:'Mostra tutti i libri', catalogEyebrow:'CATALOGO COMPLETO', browseTitle:'Esplora tutti i', booksItalic:'Libri', onlyAvailable:'Solo disponibili', filteringBy:'Filtrato per serie:', clearFilter:'Cancella', emptySearch:'Nessun libro trovato.', showing:'Visualizzati', booksWord:'Libri', aboutTitle:'Guide pensate per la vita reale', aboutP1:'Ogni titolo S.F.H BOOKS è progettato per chiarezza e utilità immediata.', aboutP2:'Disponibile su Amazon Kindle, Apple Books e Google Play in più lingue.' },
      ar: { navHome:'الرئيسية', navSeries:'السلاسل', navBooks:'الكتب', navAbout:'عن الدار', navLinks:'كل الروابط', heroEyebrow:'مكتبة بنهج هادئ ومختلف', heroLine1:'أدلة عملية هادئة', heroLine2:'للحياة اليومية', heroLead:'كتب مصممة بعناية لتمنحك وضوحاً وهدوءاً أكبر في تنظيم المنزل والمال والأسرة.', exploreBooks:'استكشف الكتب', browseSeries:'تصفح السلاسل', heroPill:'${catalogSeries.length} سلسلة مختارة · ${allMasterBooks.length} كتاباً', trust1:'أمازون وأبل وجوجل بلاي', trust2:'نسخ رقمية ومطبوعة', trust3:'مكتبة متعددة اللغات', curatedLabel:'مجموعات مختارة', featuredTitle:'كتب', featuredItalic:'مميزة', featuredBlurb:'أدلة عملية أنيقة لحياة أهدأ، مصممة لتبقى مرجعاً دائماً.', viewAllSeries:'عرض كل السلاسل', seriesEyebrow:'المكتبات الكاملة', allSeriesTitle:'كل', seriesItalic:'السلاسل', showAllBooks:'عرض جميع الكتب', catalogEyebrow:'الفهرس الكامل', browseTitle:'تصفح جميع', booksItalic:'الكتب', onlyAvailable:'المتاح للشراء فقط', filteringBy:'تصفية حسب السلسلة:', clearFilter:'إزالة التصفية', emptySearch:'لا توجد كتب مطابقة للبحث.', showing:'يعرض', booksWord:'كتب', aboutTitle:'أدلة مدروسة للحياة اليومية', aboutP1:'كل كتاب في مكتبة S.F.H BOOKS مصمم بوضوح وتدرج عملي للاستخدام اليومي الفوري.', aboutP2:'متوفر عالمياً عبر Amazon Kindle وApple Books وGoogle Play بعدة لغات.' }
    };
    const langs = ['en','de','fr','it','ar'];
    let currentLang = new URLSearchParams(location.search).get('lang') || localStorage.getItem('sfh_lang') || 'en';
    if (!i18n[currentLang]) currentLang = 'en';
    let activeSeries = new URLSearchParams(location.search).get('series') || '';

    function t(k) { return (i18n[currentLang] && i18n[currentLang][k]) || i18n.en[k] || k; }
    function applyLang() {
      document.documentElement.lang = currentLang;
      document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
      document.querySelectorAll('[data-i18n]').forEach(el => {
        el.textContent = t(el.getAttribute('data-i18n'));
      });
      document.querySelectorAll('.lang-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-lang') === currentLang));
      const mb = document.getElementById('mobileLangBadge');
      if (mb) mb.textContent = currentLang.toUpperCase();
      filterCatalog();
    }
    function setLang(l) {
      currentLang = i18n[l] ? l : 'en';
      localStorage.setItem('sfh_lang', currentLang);
      applyLang();
    }
    function cycleLang() {
      const next = langs[(langs.indexOf(currentLang) + 1) % langs.length];
      setLang(next);
    }
    function filterCatalog() {
      const q = (document.getElementById('searchInput').value || '').trim().toLowerCase();
      const buyOnly = document.getElementById('onlyBuyable').checked;
      const cards = document.querySelectorAll('#booksGrid .book-card');
      let shown = 0;
      cards.forEach(c => {
        const okQ = !q || (c.getAttribute('data-search') || '').includes(q);
        const okS = !activeSeries || c.getAttribute('data-series') === activeSeries;
        const okB = !buyOnly || c.getAttribute('data-buyable') === '1';
        const ok = okQ && okS && okB;
        c.style.display = ok ? '' : 'none';
        if (ok) shown++;
      });
      document.getElementById('booksCount').textContent = t('showing') + ' ' + shown;
      document.getElementById('emptyState').style.display = shown ? 'none' : 'block';
      document.getElementById('filterBar').classList.toggle('on', !!activeSeries);
    }
    function applySort() {
      const mode = document.getElementById('sortSelect').value;
      const grid = document.getElementById('booksGrid');
      const cards = Array.from(grid.children);
      const price = c => parseFloat((c.getAttribute('data-price') || '0').replace(/[^0-9.]/g, '')) || 0;
      if (mode === 'title') cards.sort((a,b) => (a.getAttribute('data-sort-title')||'').localeCompare(b.getAttribute('data-sort-title')||''));
      else if (mode === 'priceAsc') cards.sort((a,b) => price(a) - price(b));
      else if (mode === 'priceDesc') cards.sort((a,b) => price(b) - price(a));
      else cards.sort((a,b) => (a.getAttribute('data-series')||'').localeCompare(b.getAttribute('data-series')||'', undefined, {numeric:true}));
      cards.forEach(c => grid.appendChild(c));
    }
    function filterBySeries(id, title, ev) {
      if (ev) ev.preventDefault();
      activeSeries = id;
      document.getElementById('filterLabel').textContent = title;
      history.replaceState(null, '', '?series=' + encodeURIComponent(id));
      filterCatalog();
      document.getElementById('catalog-books')?.scrollIntoView({ behavior: 'smooth' });
      return false;
    }
    function clearSeriesFilter() {
      activeSeries = '';
      history.replaceState(null, '', location.pathname);
      filterCatalog();
    }
    function showTab(tab, btn) {
      document.querySelectorAll('.m-nav-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      if (tab === 'series') document.getElementById('seriesBand')?.scrollIntoView({ behavior: 'smooth' });
      else if (tab === 'books') document.getElementById('catalog-books')?.scrollIntoView({ behavior: 'smooth' });
      else { clearSeriesFilter(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    }
    if (activeSeries) {
      const card = document.querySelector('.series-card[href="?series=' + CSS.escape(activeSeries) + '"] h3');
      if (card) document.getElementById('filterLabel').textContent = card.textContent;
    }
    applyLang();
  </script>
</body>
</html>`;

  await fs.writeFile(path.join(outputDir, 'index.html'), portalHtml, 'utf8');

  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
  xml += `  <url>\n    <loc>${SITE_URL}/</loc>\n    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
  for (const ed of allBuyableEditions) {
    xml += `  <url>\n    <loc>${SITE_URL}/${ed.id}/</loc>\n    ${ed.lastmod ? `<lastmod>${ed.lastmod}</lastmod>` : ''}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
  }
  xml += `</urlset>`;
  await fs.writeFile(path.join(outputDir, 'sitemap.xml'), xml, 'utf8');
  await fs.writeFile(path.join(outputDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`, 'utf8');

  console.log(`✔ S.F.H BOOKS portal compiled: ${catalogSeries.length} series, ${allBuyableEditions.length} buyable editions`);
}

export default buildModernPortal;
if (process.argv[1] && process.argv[1].endsWith('buildModernPortal.js')) {
  buildModernPortal().catch(console.error);
}

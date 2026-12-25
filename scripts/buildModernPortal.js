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
    await sharp({ create: { width: 400, height: 600, channels: 3, background: { r: 226, g: 232, b: 240 } } })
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
          landingUrl: `./${encodeURIComponent(ed.id)}/`,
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

    if (booksList.length === 0) continue;
    catalogSeries.push({
      id: sDef.id,
      number: sDef.number,
      title: sDef.title,
      coverImg: booksList[0].coverImg,
      booksCount: booksList.length,
      availableBooksCount: buyableBooks,
      isComplete: buyableBooks > 0 && buyableBooks === booksList.length,
      books: booksList
    });
  }

  const spotlight = featuredBooks[0] || catalogSeries[0]?.books?.[0] || null;

  await fs.writeFile(path.join(outputDir, 'catalog.json'), JSON.stringify({
    publisher: 'S.F.H PRESS',
    series: catalogSeries,
    featured: featuredBooks
  }), 'utf8');

  const storeBtnsHtml = (ed) => {
    if (!ed) return '';
    const btns = [];
    if (ed.amazonUrl) btns.push(`<a class="store-pill" href="${esc(ed.amazonUrl)}" target="_blank" rel="noopener noreferrer">Amazon</a>`);
    if (ed.appleBooksUrl) btns.push(`<a class="store-pill" href="${esc(ed.appleBooksUrl)}" target="_blank" rel="noopener noreferrer">Apple Books</a>`);
    if (ed.googlePlayUrl) btns.push(`<a class="store-pill" href="${esc(ed.googlePlayUrl)}" target="_blank" rel="noopener noreferrer">Google Play</a>`);
    if (ed.draft2digitalUrl) btns.push(`<a class="store-pill" href="${esc(ed.draft2digitalUrl)}" target="_blank" rel="noopener noreferrer">Draft2Digital</a>`);
    return btns.join('');
  };

  const portalHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>S.F.H PRESS — Calm, Practical Guides for Everyday Living</title>
  <meta name="google-site-verification" content="N4aaj8ik4Qdnnq1yAgxWwbDjh-_kjmSWBP2xaDR1gL8">
  <meta name="description" content="Official bookstore of S.F.H PRESS. Mindful, practical guides on home organization, personal finance, caregiving, and balanced living.">
  <link rel="canonical" href="${SITE_URL}/">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&family=Inter:wght@400;500;600;700;800&family=Tajawal:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #FAF6EF;
      --surface: #FFFDF8;
      --navy: #1C1917;
      --navy-soft: #292524;
      --copper: #B87333;
      --copper-hover: #96592A;
      --text: #1C1917;
      --muted: #6B6259;
      --border: #E7DCCB;
      --radius: 14px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Inter', 'Tajawal', system-ui, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    h1, h2, h3, .serif { font-family: 'Fraunces', 'Tajawal', Georgia, serif; }
    .container { max-width: 1200px; margin: 0 auto; padding: 0 20px; }

    /* Single-Row White Nordic Header */
    .site-header { background: var(--surface); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 50; }
    .header-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 68px; flex-wrap: wrap; padding: 10px 0; }
    .brand { font-family: 'Fraunces', serif; font-size: 22px; font-weight: 800; letter-spacing: 0.04em; color: var(--navy); text-decoration: none; white-space: nowrap; }
    .brand span { color: var(--copper); }
    .search-box { flex: 1; max-width: 340px; min-width: 200px; }
    .search-box input { width: 100%; padding: 9px 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); font-family: inherit; font-size: 13.5px; outline: none; }
    .search-box input:focus { border-color: var(--copper); background: #fff; }
    .nav-links { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .nav-btn { background: none; border: none; font-family: inherit; font-size: 13.5px; font-weight: 700; color: var(--muted); cursor: pointer; padding: 6px 8px; }
    .nav-btn.active, .nav-btn:hover { color: var(--copper); }
    .lang-select { border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 7px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; font-family: inherit; color: var(--text); }
    .filter-bar { display:none; align-items:center; gap:10px; margin:0 0 16px; font-size:13.5px; font-weight:700; }
    .filter-bar.on { display:flex; }
    .clear-filter { border:1px solid var(--border); background:var(--surface); border-radius:999px; padding:6px 14px; font-weight:700; cursor:pointer; font-family:inherit; }
    .toolbar { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin:0 0 18px; }
    .toolbar select, .toolbar label { font-family:inherit; font-size:13px; font-weight:700; }
    .toolbar select { border:1px solid var(--border); background:var(--surface); border-radius:999px; padding:8px 12px; color:var(--text); cursor:pointer; }
    .toolbar label { display:inline-flex; gap:6px; align-items:center; cursor:pointer; color:var(--muted); }
    .hero-stats { display:flex; gap:26px; margin-top:26px; flex-wrap:wrap; }
    .hero-stats div b { display:block; font-family:'Fraunces',serif; font-size:24px; color:var(--navy); }
    .hero-stats div span { font-size:12px; font-weight:700; color:var(--muted); text-transform:uppercase; letter-spacing:.06em; }
    .footer-links { display:flex; gap:16px; justify-content:center; flex-wrap:wrap; margin-bottom:10px; }
    .footer-links a { color:#E7DCCB; text-decoration:none; font-weight:700; }
    .footer-links a:hover { color:var(--copper); }
    .empty-state { display:none; text-align:center; color:var(--muted); padding:40px 0; font-weight:600; }

    /* Spotlight Hero */
    .hero { padding: 44px 0 36px; display: grid; grid-template-columns: 1.25fr 0.75fr; gap: 36px; align-items: center; }
    .hero-eyebrow { font-size: 12px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--copper); margin-bottom: 10px; }
    .hero h1 { font-size: 40px; line-height: 1.15; color: var(--navy); margin-bottom: 14px; }
    .hero p { font-size: 15.5px; color: var(--muted); max-width: 540px; margin-bottom: 22px; }
    .btn-copper { display: inline-flex; align-items: center; justify-content: center; background: var(--copper); color: #fff; border: none; border-radius: 10px; padding: 12px 24px; font-size: 14px; font-weight: 700; cursor: pointer; text-decoration: none; }
    .btn-copper:hover { background: var(--copper-hover); }
    .spotlight-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; padding: 18px; box-shadow: 0 12px 32px rgba(15,23,42,0.08); display: flex; gap: 16px; align-items: center; }
    .spotlight-cover { width: 130px; aspect-ratio: 2/3; border-radius: 10px; overflow: hidden; background: #EDE3D3; flex-shrink: 0; }
    .spotlight-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .spotlight-info h3 { font-size: 17px; margin-bottom: 6px; color: var(--navy); }
    .spotlight-price { font-size: 14px; font-weight: 800; color: var(--copper); margin-bottom: 8px; }

    /* 4-Column Book Grid */
    .section-head { display: flex; align-items: baseline; justify-content: space-between; margin: 16px 0 18px; }
    .section-head h2 { font-size: 24px; color: var(--navy); }
    .books-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; margin-bottom: 44px; align-items: stretch; }
    .book-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px; display: flex; flex-direction: column; gap: 10px; transition: transform 0.18s, box-shadow 0.18s; }
    .book-card:hover { transform: translateY(-3px); box-shadow: 0 10px 24px rgba(15,23,42,0.08); }
    .book-cover { width: 100%; aspect-ratio: 2/3; border-radius: 8px; overflow: hidden; background: #EDE3D3; display: block; }
    .book-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .book-title { font-size: 15.5px; font-weight: 700; color: var(--navy); text-decoration: none; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .book-blurb { font-size: 12.5px; color: var(--muted); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .book-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; }
    .price-row { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 800; color: var(--copper); }
    .store-row { display: flex; gap: 6px; flex-wrap: wrap; }
    .store-pill { font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--navy); text-decoration: none; }
    .store-pill:hover { border-color: var(--copper); color: var(--copper); }

    /* Midnight Navy Series Strip */
    .navy-band { background: var(--navy); color: #fff; padding: 48px 0; margin-top: 20px; }
    .navy-band h2 { color: #fff; font-size: 26px; margin-bottom: 20px; }
    .series-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .series-card { background: var(--surface); color: var(--navy); border-radius: var(--radius); padding: 16px; border-left: 4px solid var(--copper); display: flex; gap: 14px; align-items: center; cursor: pointer; text-decoration: none; }
    [dir="rtl"] .series-card { border-left: none; border-right: 4px solid var(--copper); }
    .series-thumb { width: 68px; aspect-ratio: 2/3; border-radius: 6px; overflow: hidden; background: #EDE3D3; flex-shrink: 0; }
    .series-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .series-meta h3 { font-size: 15.5px; margin-bottom: 4px; }
    .series-meta span { font-size: 12.5px; color: var(--muted); font-weight: 600; }

    .site-footer { background: var(--navy); color: #cbd5e1; border-top: 1px solid rgba(255,255,255,0.1); padding: 24px 0; text-align: center; font-size: 13px; }

    @media (max-width: 960px) {
      .hero { grid-template-columns: 1fr; padding: 28px 0; }
      .hero h1 { font-size: 30px; }
      .books-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .series-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 600px) {
      .nav-btn, .lang-btn, .btn-copper, .store-pill { min-height: 44px; display: inline-flex; align-items: center; justify-content: center; }
    }

    /* V2 luxury editorial layout (mockup-matched) */
    .container { max-width: 1280px; padding: 0 28px; }
    .site-header { background: rgba(250,246,239,.92); backdrop-filter: blur(10px); }
    .header-inner { min-height: 76px; }
    .brand { font-size: 26px; letter-spacing: .08em; }
    .hero { padding: 84px 0 64px; grid-template-columns: 1.1fr .9fr; gap: 56px; }
    .hero h1 { font-size: 58px; line-height: 1.08; font-weight: 600; letter-spacing: -.01em; }
    .hero p { font-size: 17.5px; line-height: 1.7; max-width: 560px; }
    .hero-eyebrow { font-size: 12.5px; letter-spacing: .22em; }
    .btn-copper { border-radius: 999px; padding: 15px 34px; font-size: 15px; box-shadow: 0 10px 24px rgba(184,115,51,.28); }
    .spotlight-card { border-radius: 24px; padding: 28px; box-shadow: 0 30px 60px rgba(28,25,23,.14); transform: rotate(-1deg); }
    .spotlight-cover { width: 190px; border-radius: 12px; box-shadow: 0 18px 36px rgba(28,25,23,.25); }
    .spotlight-info h3 { font-size: 22px; line-height: 1.25; }
    .section-head { margin: 28px 0 26px; border-top: 1px solid var(--border); padding-top: 36px; }
    .section-head h2 { font-size: 34px; font-weight: 600; }
    .books-grid { grid-template-columns: repeat(4, minmax(0,1fr)); gap: 28px; margin-bottom: 64px; }
    .book-card { border-radius: 20px; padding: 20px; gap: 14px; box-shadow: 0 4px 18px rgba(28,25,23,.05); }
    .book-card:hover { transform: translateY(-6px); box-shadow: 0 22px 44px rgba(28,25,23,.13); }
    .book-cover { border-radius: 12px; box-shadow: 0 12px 26px rgba(28,25,23,.18); }
    .book-title { font-family: 'Fraunces', serif; font-size: 18px; font-weight: 600; }
    .book-blurb { font-size: 13.5px; line-height: 1.6; }
    .price-row { font-size: 15px; }
    .store-pill { border-radius: 999px; padding: 8px 14px; }
    .navy-band { padding: 72px 0; }
    .navy-band h2 { font-size: 34px; font-weight: 600; margin-bottom: 30px; }
    .series-grid { gap: 22px; }
    .series-card { border-radius: 18px; padding: 22px; }
    .series-thumb { width: 84px; border-radius: 8px; box-shadow: 0 10px 22px rgba(28,25,23,.2); }
    .series-meta h3 { font-family: 'Fraunces', serif; font-size: 18px; }
    .site-footer { padding: 40px 0; }
    @media (max-width: 960px) { .hero { padding: 44px 0 36px; gap: 32px; } .hero h1 { font-size: 38px; } .books-grid { gap: 16px; } .spotlight-cover { width: 140px; } }

    /* V2 mobile (mockup-matched) */
    @media (max-width: 600px) {
      .container { padding: 0 16px; }
      .header-inner { gap: 10px; }
      .brand { font-size: 21px; }
      .search-box { order: 3; flex-basis: 100%; max-width: none; }
      .hero { padding: 36px 0 28px; }
      .hero h1 { font-size: 34px; }
      .hero p { font-size: 15.5px; }
      .btn-copper { width: 100%; padding: 16px; }
      .spotlight-card { flex-direction: column; text-align: center; transform: none; }
      .spotlight-cover { width: 170px; }
      .books-grid { grid-template-columns: repeat(2, minmax(0,1fr)); gap: 14px; }
      .book-card { padding: 12px; border-radius: 16px; }
      .book-title { font-size: 15px; }
      .section-head h2, .navy-band h2 { font-size: 26px; }
      .toolbar select { flex: 1; min-height: 44px; }
    }

    /* V3 dynamic layer */
    @keyframes fadeUp { from { opacity:0; transform:translateY(26px);} to { opacity:1; transform:none;} }
    @keyframes floaty { 0%,100%{transform:rotate(-1deg) translateY(0);} 50%{transform:rotate(0deg) translateY(-12px);} }
    @keyframes marquee { from{transform:translateX(0);} to{transform:translateX(-50%);} }
    .hero > div:first-child { animation: fadeUp .9s ease both; }
    .spotlight-card { animation: floaty 6s ease-in-out infinite; }
    .book-card, .series-card { opacity:0; transform:translateY(24px); transition:opacity .6s ease, transform .6s ease, box-shadow .25s ease; }
    .book-card.in, .series-card.in { opacity:1; transform:none; }
    .book-card:hover { transform:translateY(-8px) scale(1.015); }
    .book-cover img { transition:transform .5s ease; }
    .book-card:hover .book-cover img { transform:scale(1.06); }
    .marquee { overflow:hidden; border-block:1px solid var(--border); padding:14px 0; margin:8px 0 0; }
    .marquee-track { display:flex; gap:48px; width:max-content; animation:marquee 36s linear infinite; font-family:'Fraunces',serif; font-size:17px; color:var(--muted); white-space:nowrap; }
    .marquee:hover .marquee-track { animation-play-state:paused; }
    .site-header.scrolled { box-shadow:0 10px 30px rgba(28,25,23,.10); }
    @media (prefers-reduced-motion: reduce) { * { animation:none !important; transition:none !important; } .book-card,.series-card{opacity:1;transform:none;} }

    /* V4 mockup hero: dark band + 3-cover collage */
    .hero-band { background: radial-gradient(1100px 520px at 85% 20%, #3A2E24 0%, #211B16 55%, #171310 100%); color:#F5EDE0; margin:0 calc(50% - 50vw); padding:0 calc(50vw - 50%); }
    .hero-band .hero { padding:76px 0 84px; }
    .hero-band .hero-eyebrow { color:#D9A05B; }
    .hero-band .hero h1 { color:#F8F1E4; font-size:64px; }
    .hero-band .hero h1 em { font-style:italic; color:#E8C48A; }
    .hero-band .hero p { color:#D8CCBA; }
    .hero-band .hero-stats div b { color:#F8F1E4; }
    .hero-band .hero-stats div span { color:#B8A88F; }
    .cover-collage { position:relative; min-height:460px; }
    .cover-collage a { position:absolute; width:46%; border-radius:10px; overflow:hidden; box-shadow:0 34px 64px rgba(0,0,0,.5); transition:transform .45s ease; display:block; }
    .cover-collage a:hover { transform:translateY(-10px) rotate(0deg) scale(1.03); z-index:5; }
    .cover-collage img { width:100%; display:block; aspect-ratio:2/3; object-fit:cover; }
    .cover-collage a:nth-child(1){ left:0; top:64px; transform:rotate(-7deg); }
    .cover-collage a:nth-child(2){ left:27%; top:0; width:50%; z-index:3; }
    .cover-collage a:nth-child(3){ right:0; top:78px; transform:rotate(6deg); }
    @media (max-width:960px){ .hero-band .hero h1{font-size:40px;} .cover-collage{min-height:380px;} }
    @media (max-width:600px){ .cover-collage{min-height:300px;} .hero-band .hero{padding:44px 0 52px;} }

    /* V4 mobile app layout */
    .bottom-nav { display:none; }
    @media (max-width:700px){
      body { padding-bottom:76px; }
      .bottom-nav { display:flex; position:fixed; left:12px; right:12px; bottom:12px; z-index:60; background:rgba(255,252,246,.94); backdrop-filter:blur(14px); border:1px solid var(--border); border-radius:22px; padding:10px 6px; justify-content:space-around; box-shadow:0 18px 40px rgba(28,25,23,.18); }
      .bottom-nav a { color:var(--muted); text-decoration:none; font-size:11px; font-weight:600; text-align:center; }
      .bottom-nav a b { display:block; font-size:19px; line-height:1.2; }
      .books-grid { display:flex; overflow-x:auto; scroll-snap-type:x mandatory; padding-bottom:10px; }
      .book-card { min-width:62%; scroll-snap-align:start; }
      .series-grid { display:flex; overflow-x:auto; }
      .series-card { min-width:72%; }
    }

    /* V4 complete: featured series, perks bar, chips */
    .perks-bar { background:#211B16; color:#EDE3D3; margin:56px calc(50% - 50vw) 0; padding:26px calc(50vw - 50%); display:flex; gap:36px; flex-wrap:wrap; justify-content:space-between; font-size:14px; }
    .perks-bar b { color:#E8C48A; display:block; font-family:'Fraunces',serif; font-size:16px; }
    .cat-chips { display:none; gap:10px; overflow-x:auto; padding:14px 0 4px; }
    .cat-chips a { border:1px solid var(--border); background:#fff; border-radius:999px; padding:9px 18px; white-space:nowrap; color:var(--ink); text-decoration:none; font-weight:600; }
    .cat-chips a:first-child { background:#211B16; color:#F5EDE0; }
    @media (max-width:700px){ .cat-chips{display:flex;} }
    .series-card { border-radius:20px; padding:22px; }
    .brand-mark::before { content:"◇ "; color:#B87333; }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="./">S.F.H <span>PRESS</span></a>
      <div class="search-box">
        <input type="search" id="sfhSearch" placeholder="Search books or series..." oninput="filterCatalog()">
      </div>
      <nav class="nav-links">
        <button class="nav-btn active" data-i18n="home" onclick="showTab('home', this)">Home</button>
        <button class="nav-btn" data-i18n="books" onclick="showTab('books', this)">Books</button>
        <button class="nav-btn" data-i18n="series" onclick="showTab('series', this)">Series</button>
        <select class="lang-select" id="langSelect" onchange="setLang(this.value)" aria-label="Language">
          <option value="en">🇬🇧 English</option>
          <option value="de">🇩🇪 Deutsch</option>
          <option value="fr">🇫🇷 Français</option>
          <option value="it">🇮🇹 Italiano</option>
          <option value="ar">🇸🇦 العربية</option>
        </select>
      </nav>
    </div>
  </header>

  <main id="sfhMain">
    <div class="container">
      <div class="hero-band"><section class="hero" id="heroSec">
        <div>
          <div class="hero-eyebrow" data-i18n="eyebrow">S.F.H PRESS • OFFICIAL CATALOG</div>
          <h1 data-i18n="heroTitle">Calm, Practical Guides for Everyday Living</h1>
          <p data-i18n="heroText">Thoughtfully structured books on home organization, mindful finance, caregiving, and balanced living — available in digital and print editions worldwide.</p>
          <a href="#catalog-books" class="btn-copper" data-i18n="explore">Explore Books</a>
          <div class="hero-stats">
            <div><b>${catalogSeries.reduce((n,s)=>n+s.booksCount,0)}</b><span data-i18n="booksWord">books</span></div>
            <div><b>${catalogSeries.length}</b><span data-i18n="series">Series</span></div>
            <div><b>4</b><span>EN \u00b7 DE \u00b7 FR \u00b7 IT</span></div>
          </div>
        </div>
        <div class="cover-collage">${(featuredBooks.length>=3?featuredBooks:catalogSeries.flatMap(x=>x.books)).slice(0,3).map(b=>`<a href="./${esc(b.id)}/"><img src="${esc(b.coverImg)}" alt="${esc(b.title)}"></a>`).join('')}</div>
      </section></div>

      <div class="marquee" aria-hidden="true"><div class="marquee-track">${catalogSeries.map(s=>`<span>${esc(s.title)}</span>`).join('')}${catalogSeries.map(s=>`<span>${esc(s.title)}</span>`).join('')}</div></div>
      <div class="cat-chips"><a href="#catalog-books">Home</a><a href="#catalog-books">Money</a><a href="#catalog-books">Care</a><a href="#catalog-books">Sleep</a><a href="#series">All Series</a></div>
      <div class="section-head" id="catalog-books">
        <h2 data-i18n="featured">Featured &amp; Latest Books</h2><span id="booksCount" style="font-size:13px;color:var(--muted);font-weight:700;"></span>
      </div>
      <div class="toolbar">
        <select id="sortSelect" onchange="applySort()" aria-label="Sort">
          <option value="series" data-i18n-opt="sortSeries">Sort: by series</option>
          <option value="title" data-i18n-opt="sortTitle">Sort: title A-Z</option>
          <option value="priceAsc" data-i18n-opt="sortPriceAsc">Sort: price low-high</option>
          <option value="priceDesc" data-i18n-opt="sortPriceDesc">Sort: price high-low</option>
        </select>
        <label><input type="checkbox" id="onlyBuyable" onchange="filterCatalog()"> <span data-i18n="onlyBuyable">Available to buy only</span></label>
      </div>
      <div class="filter-bar" id="filterBar"><span id="filterLabel"></span><button class="clear-filter" onclick="clearSeriesFilter()" data-i18n="showAll">Show all books</button></div>
      <div class="empty-state" id="emptyState" data-i18n="noResults">No books match your search.</div>
      <section class="books-grid" id="booksGrid">
        ${catalogSeries.flatMap(s => s.books).map(b => `
          <article class="book-card" data-series="${esc(b.seriesId)}" data-buyable="${b.hasBuyLink ? 1 : 0}" data-price="${esc(b.fromPrice)}" data-sort-title="${esc(b.title.toLowerCase())}" data-editions="${esc(JSON.stringify(b.editions.map(e=>({lang:e.langCode,title:e.title,cover:e.coverImg,price:e.price,landing:e.landingUrl,amazon:e.amazonUrl,apple:e.appleBooksUrl,google:e.googlePlayUrl,d2d:e.draft2digitalUrl}))))}" data-title="${esc((b.title + ' ' + b.seriesTitle + ' ' + b.editions.map(e=>e.title).join(' ')).toLowerCase())}">
            <a class="book-cover" href="./${esc(b.id)}/"><img src="${esc(b.coverImg)}" alt="${esc(b.title)}" loading="lazy"></a>
            <a class="book-title" href="./${esc(b.id)}/">${esc(b.title)}</a>
            <p class="book-blurb">${esc(b.blurb)}</p>
            <div class="book-foot">
              <div class="price-row"><span>${esc(b.fromPrice)}</span><span class="ed-count">${b.editions.length} editions</span></div>
              <div class="store-row">${storeBtnsHtml(b.editions[0])}<a class="store-pill" href="./${esc(b.id)}/">Preview</a></div>
            </div>
          </article>`).join('')}
      </section>
    </div>

    <section class="navy-band" id="seriesBand">
      <div class="container">
        <h2 data-i18n="bookSeries">Book Series</h2>
        <div class="series-grid">
          ${catalogSeries.map(s => `
            <a class="series-card" href="?series=${encodeURIComponent(s.id)}" onclick="return filterBySeries('${esc(s.id)}', '${esc(s.title)}', event)">
              <div class="series-thumb"><img src="${esc(s.coverImg)}" alt="${esc(s.title)}" loading="lazy"></div>
              <div class="series-meta">
                <h3>${esc(s.title)}</h3>
                <span>${s.booksCount} <span data-i18n="booksWord">books</span></span>
              </div>
            </a>`).join('')}
        </div>
      </div>
    </section>
  </main>

  <div class="perks-bar"><div><b>Premium editions</b>Designed to be kept and revisited</div><div><b>Read anywhere</b>Kindle · Apple Books · Google Play</div><div><b>4 languages</b>English · Deutsch · Français · Italiano</div><div><b>Calm, practical guides</b>For everyday living</div></div>
      <footer class="site-footer">
    <div class="container">
      <div class="footer-links">
        <a href="https://www.facebook.com/SFHBooks" target="_blank" rel="noopener noreferrer">Facebook</a>
        <a href="https://www.instagram.com/sfhbooks/" target="_blank" rel="noopener noreferrer">Instagram</a>
        <a href="https://www.youtube.com/@SFHBooks" target="_blank" rel="noopener noreferrer">YouTube</a>
        <a href="https://www.tiktok.com/@user1439221320173" target="_blank" rel="noopener noreferrer">TikTok</a>
      </div>
      &copy; 2026 S.F.H PRESS. All rights reserved.
    </div>
  </footer>

  <script>
    const I18N = {
      en:{sortSeries:'Sort: by series',sortTitle:'Sort: title A-Z',sortPriceAsc:'Sort: price low-high',sortPriceDesc:'Sort: price high-low',onlyBuyable:'Available to buy only',home:'Home',books:'Books',series:'Series',eyebrow:'S.F.H PRESS \u2022 OFFICIAL CATALOG',heroTitle:'Calm, Practical Guides for Everyday Living',heroText:'Thoughtfully structured books on home organization, mindful finance, caregiving, and balanced living \u2014 available in digital and print editions worldwide.',explore:'Explore Books',featured:'Featured & Latest Books',bookSeries:'Book Series',booksWord:'books',editions:'editions',preview:'Preview',search:'Search books or series...',showAll:'Show all books',noResults:'No books match your search.',showing:'Showing'},
      de:{sortSeries:'Sortierung: nach Reihe',sortTitle:'Sortierung: Titel A-Z',sortPriceAsc:'Sortierung: Preis aufsteigend',sortPriceDesc:'Sortierung: Preis absteigend',onlyBuyable:'Nur k\u00e4uflich',home:'Start',books:'B\u00fccher',series:'Reihen',eyebrow:'S.F.H PRESS \u2022 OFFIZIELLER KATALOG',heroTitle:'Ruhige, praktische Ratgeber f\u00fcr den Alltag',heroText:'Sorgf\u00e4ltig strukturierte B\u00fccher \u00fcber Haushalt, Finanzen, Pflege und ausgeglichenes Leben \u2014 weltweit als E-Book und Print erh\u00e4ltlich.',explore:'B\u00fccher entdecken',featured:'Empfohlene & neue B\u00fccher',bookSeries:'Buchreihen',booksWord:'B\u00fccher',editions:'Ausgaben',preview:'Vorschau',search:'B\u00fccher oder Reihen suchen...',showAll:'Alle B\u00fccher zeigen',noResults:'Keine B\u00fccher gefunden.',showing:'Angezeigt'},
      fr:{sortSeries:'Tri : par s\u00e9rie',sortTitle:'Tri : titre A-Z',sortPriceAsc:'Tri : prix croissant',sortPriceDesc:'Tri : prix d\u00e9croissant',onlyBuyable:'Disponibles \u00e0 l\u2019achat',home:'Accueil',books:'Livres',series:'S\u00e9ries',eyebrow:'S.F.H PRESS \u2022 CATALOGUE OFFICIEL',heroTitle:'Des guides calmes et pratiques pour le quotidien',heroText:'Des livres soigneusement structur\u00e9s sur la maison, les finances, les aidants et l\u2019\u00e9quilibre de vie \u2014 disponibles en num\u00e9rique et en papier dans le monde entier.',explore:'D\u00e9couvrir les livres',featured:'Livres \u00e0 la une & nouveaut\u00e9s',bookSeries:'S\u00e9ries de livres',booksWord:'livres',editions:'\u00e9ditions',preview:'Aper\u00e7u',search:'Rechercher un livre ou une s\u00e9rie...',showAll:'Tous les livres',noResults:'Aucun livre trouv\u00e9.',showing:'Affich\u00e9s'},
      it:{sortSeries:'Ordina: per serie',sortTitle:'Ordina: titolo A-Z',sortPriceAsc:'Ordina: prezzo crescente',sortPriceDesc:'Ordina: prezzo decrescente',onlyBuyable:'Solo acquistabili',home:'Home',books:'Libri',series:'Serie',eyebrow:'S.F.H PRESS \u2022 CATALOGO UFFICIALE',heroTitle:'Guide calme e pratiche per la vita quotidiana',heroText:'Libri strutturati con cura su casa, finanze, assistenza e vita equilibrata \u2014 disponibili in digitale e in stampa in tutto il mondo.',explore:'Esplora i libri',featured:'Libri in evidenza & novit\u00e0',bookSeries:'Serie di libri',booksWord:'libri',editions:'edizioni',preview:'Anteprima',search:'Cerca libri o serie...',showAll:'Mostra tutti i libri',noResults:'Nessun libro trovato.',showing:'Visualizzati'},
      ar:{home:'\u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629',books:'\u0627\u0644\u0643\u062a\u0628',series:'\u0627\u0644\u0633\u0644\u0627\u0633\u0644',eyebrow:'S.F.H PRESS \u2022 \u0627\u0644\u0643\u062a\u0627\u0644\u0648\u062c \u0627\u0644\u0631\u0633\u0645\u064a',heroTitle:'\u0623\u062f\u0644\u0629 \u0647\u0627\u062f\u0626\u0629 \u0648\u0639\u0645\u0644\u064a\u0629 \u0644\u0644\u062d\u064a\u0627\u0629 \u0627\u0644\u064a\u0648\u0645\u064a\u0629',heroText:'\u0643\u062a\u0628 \u0645\u0646\u0638\u0645\u0629 \u0628\u0639\u0646\u0627\u064a\u0629 \u0641\u064a \u062a\u0646\u0638\u064a\u0645 \u0627\u0644\u0645\u0646\u0632\u0644 \u0648\u0627\u0644\u0645\u0627\u0644 \u0648\u0627\u0644\u0631\u0639\u0627\u064a\u0629 \u0648\u0627\u0644\u062a\u0648\u0627\u0632\u0646.',explore:'\u0627\u0633\u062a\u0643\u0634\u0641 \u0627\u0644\u0643\u062a\u0628',featured:'\u0643\u062a\u0628 \u0645\u0645\u064a\u0632\u0629 \u0648\u062c\u062f\u064a\u062f\u0629',bookSeries:'\u0633\u0644\u0627\u0633\u0644 \u0627\u0644\u0643\u062a\u0628',booksWord:'\u0643\u062a\u0628',editions:'\u0637\u0628\u0639\u0627\u062a',preview:'\u0645\u0639\u0627\u064a\u0646\u0629',search:'\u0627\u0628\u062d\u062b \u0639\u0646 \u0643\u062a\u0627\u0628 \u0623\u0648 \u0633\u0644\u0633\u0644\u0629...',showAll:'\u0639\u0631\u0636 \u0643\u0644 \u0627\u0644\u0643\u062a\u0628',noResults:'\u0644\u0627 \u062a\u0648\u062c\u062f \u0643\u062a\u0628 \u0645\u0637\u0627\u0628\u0642\u0629.',showing:'\u064a\u0639\u0631\u0636',sortSeries:'\u062a\u0631\u062a\u064a\u0628: \u062d\u0633\u0628 \u0627\u0644\u0633\u0644\u0633\u0644\u0629',sortTitle:'\u062a\u0631\u062a\u064a\u0628: \u0627\u0644\u0639\u0646\u0648\u0627\u0646',sortPriceAsc:'\u0627\u0644\u0633\u0639\u0631: \u0645\u0646 \u0627\u0644\u0623\u0642\u0644',sortPriceDesc:'\u0627\u0644\u0633\u0639\u0631: \u0645\u0646 \u0627\u0644\u0623\u0639\u0644\u0649',onlyBuyable:'\u0627\u0644\u0645\u062a\u0627\u062d \u0644\u0644\u0634\u0631\u0627\u0621 \u0641\u0642\u0637'}
    };
    let uiLang = ['en','de','fr','it','ar'].includes(localStorage.getItem('sfh_ui_lang')) ? localStorage.getItem('sfh_ui_lang') : 'en';
    let activeSeries = new URLSearchParams(location.search).get('series') || '';
    function t(k){ return (I18N[uiLang]||I18N.en)[k] || I18N.en[k] || k; }
    function applyLang() {
      document.documentElement.lang = uiLang;
      document.documentElement.dir = uiLang === 'ar' ? 'rtl' : 'ltr';
      document.getElementById('langSelect').value = uiLang;
      document.getElementById('sfhSearch').placeholder = t('search');
      document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
      document.querySelectorAll('[data-i18n-opt]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n-opt')); });
      document.querySelectorAll('#booksGrid .book-card').forEach(card => {
        let eds = []; try { eds = JSON.parse(card.getAttribute('data-editions') || '[]'); } catch(e) {}
        const ed = eds.find(e => e.lang === uiLang) || eds[0];
        if (!ed) return;
        const coverA = card.querySelector('.book-cover'), img = card.querySelector('.book-cover img'), titleA = card.querySelector('.book-title');
        if (coverA) coverA.href = ed.landing;
        if (img) { img.src = ed.cover; img.alt = ed.title; }
        if (titleA) { titleA.href = ed.landing; titleA.textContent = ed.title; }
        const priceEl = card.querySelector('.price-row span'); if (priceEl) priceEl.textContent = ed.price;
        const cnt = card.querySelector('.ed-count'); if (cnt) cnt.textContent = eds.length + ' ' + t('editions');
        const row = card.querySelector('.store-row');
        if (row) {
          let h = '';
          if (ed.amazon) h += '<a class="store-pill" target="_blank" rel="noopener noreferrer" href="' + ed.amazon + '">Amazon</a>';
          if (ed.apple) h += '<a class="store-pill" target="_blank" rel="noopener noreferrer" href="' + ed.apple + '">Apple Books</a>';
          if (ed.google) h += '<a class="store-pill" target="_blank" rel="noopener noreferrer" href="' + ed.google + '">Google Play</a>';
          if (ed.d2d) h += '<a class="store-pill" target="_blank" rel="noopener noreferrer" href="' + ed.d2d + '">Draft2Digital</a>';
          h += '<a class="store-pill" href="' + ed.landing + '">' + t('preview') + '</a>';
          row.innerHTML = h;
        }
      });
      filterCatalog();
    }
    function setLang(v) { uiLang = v; localStorage.setItem('sfh_ui_lang', v); applyLang(); }
    function filterCatalog() {
      const q = (document.getElementById('sfhSearch').value || '').toLowerCase().trim();
      let shown = 0;
      document.querySelectorAll('#booksGrid .book-card').forEach(c => {
        const ok = (!q || (c.getAttribute('data-title') || '').includes(q)) && (!activeSeries || c.getAttribute('data-series') === activeSeries) && (!document.getElementById('onlyBuyable').checked || c.getAttribute('data-buyable') === '1');
        c.style.display = ok ? '' : 'none'; if (ok) shown++;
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
      activeSeries = ''; history.replaceState(null, '', location.pathname); filterCatalog();
    }
    function showTab(tab, btn) {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      if (tab === 'series') document.getElementById('seriesBand')?.scrollIntoView({ behavior: 'smooth' });
      else if (tab === 'books') document.getElementById('catalog-books')?.scrollIntoView({ behavior: 'smooth' });
      else { clearSeriesFilter(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    }
    if (activeSeries) {
      const card = document.querySelector('.series-card[href="?series=' + CSS.escape(activeSeries) + '"] h3');
      if (card) document.getElementById('filterLabel').textContent = card.textContent;
    }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08 });
    document.querySelectorAll('.book-card, .series-card').forEach(el => io.observe(el));
    addEventListener('scroll', () => document.querySelector('.site-header')?.classList.toggle('scrolled', scrollY > 24), { passive: true });
    applyLang();
  </script>
<nav class="bottom-nav"><a href="./"><b>⌂</b>Home</a><a href="#catalog-books"><b>▦</b>Books</a><a href="#series"><b>≣</b>Series</a><a href="#catalog-books"><b>⌕</b>Search</a></nav>
</body>
</html>`;

  await fs.writeFile(path.join(outputDir, 'index.html'), portalHtml, 'utf8');

  // Generate sitemap.xml (buyable pages only with real lastmod) & robots.txt
  let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
  xml += `  <url>\n    <loc>${SITE_URL}/</loc>\n    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n`;
  for (const ed of allBuyableEditions) {
    xml += `  <url>\n    <loc>${SITE_URL}/${ed.id}/</loc>\n    ${ed.lastmod ? `<lastmod>${ed.lastmod}</lastmod>` : ''}\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>\n`;
  }
  xml += `</urlset>`;
  await fs.writeFile(path.join(outputDir, 'sitemap.xml'), xml, 'utf8');
  await fs.writeFile(path.join(outputDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`, 'utf8');

  console.log(`✔ S.F.H PRESS Nordic Editorial portal compiled: ${catalogSeries.length} series, ${allBuyableEditions.length} buyable editions`);
}

export default buildModernPortal;
if (process.argv[1] && process.argv[1].endsWith('buildModernPortal.js')) {
  buildModernPortal().catch(console.error);
}

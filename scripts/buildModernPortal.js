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
  <meta name="description" content="Official bookstore of S.F.H PRESS. Mindful, practical guides on home organization, personal finance, caregiving, and balanced living.">
  <link rel="canonical" href="${SITE_URL}/">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;0,800;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Tajawal:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #F7F8FA;
      --surface: #FFFFFF;
      --navy: #0F172A;
      --navy-soft: #1E293B;
      --copper: #C26D4A;
      --copper-hover: #A85938;
      --text: #0F172A;
      --muted: #475569;
      --border: #E2E8F0;
      --radius: 14px;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Plus Jakarta Sans', 'Tajawal', system-ui, sans-serif; background: var(--bg); color: var(--text); line-height: 1.55; }
    h1, h2, h3, .serif { font-family: 'Playfair Display', 'Tajawal', Georgia, serif; }
    .container { max-width: 1200px; margin: 0 auto; padding: 0 20px; }

    /* Single-Row White Nordic Header */
    .site-header { background: var(--surface); border-bottom: 1px solid var(--border); position: sticky; top: 0; z-index: 50; }
    .header-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 68px; flex-wrap: wrap; padding: 10px 0; }
    .brand { font-family: 'Playfair Display', serif; font-size: 22px; font-weight: 800; letter-spacing: 0.04em; color: var(--navy); text-decoration: none; white-space: nowrap; }
    .brand span { color: var(--copper); }
    .search-box { flex: 1; max-width: 340px; min-width: 200px; }
    .search-box input { width: 100%; padding: 9px 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); font-family: inherit; font-size: 13.5px; outline: none; }
    .search-box input:focus { border-color: var(--copper); background: #fff; }
    .nav-links { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .nav-btn { background: none; border: none; font-family: inherit; font-size: 13.5px; font-weight: 700; color: var(--muted); cursor: pointer; padding: 6px 8px; }
    .nav-btn.active, .nav-btn:hover { color: var(--copper); }
    .lang-btn { border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 6px 12px; font-size: 12.5px; font-weight: 700; cursor: pointer; }

    /* Spotlight Hero */
    .hero { padding: 44px 0 36px; display: grid; grid-template-columns: 1.25fr 0.75fr; gap: 36px; align-items: center; }
    .hero-eyebrow { font-size: 12px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--copper); margin-bottom: 10px; }
    .hero h1 { font-size: 40px; line-height: 1.15; color: var(--navy); margin-bottom: 14px; }
    .hero p { font-size: 15.5px; color: var(--muted); max-width: 540px; margin-bottom: 22px; }
    .btn-copper { display: inline-flex; align-items: center; justify-content: center; background: var(--copper); color: #fff; border: none; border-radius: 10px; padding: 12px 24px; font-size: 14px; font-weight: 700; cursor: pointer; text-decoration: none; }
    .btn-copper:hover { background: var(--copper-hover); }
    .spotlight-card { background: var(--surface); border: 1px solid var(--border); border-radius: 18px; padding: 18px; box-shadow: 0 12px 32px rgba(15,23,42,0.08); display: flex; gap: 16px; align-items: center; }
    .spotlight-cover { width: 130px; aspect-ratio: 2/3; border-radius: 10px; overflow: hidden; background: #e2e8f0; flex-shrink: 0; }
    .spotlight-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .spotlight-info h3 { font-size: 17px; margin-bottom: 6px; color: var(--navy); }
    .spotlight-price { font-size: 14px; font-weight: 800; color: var(--copper); margin-bottom: 8px; }

    /* 4-Column Book Grid */
    .section-head { display: flex; align-items: baseline; justify-content: space-between; margin: 16px 0 18px; }
    .section-head h2 { font-size: 24px; color: var(--navy); }
    .books-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; margin-bottom: 44px; align-items: stretch; }
    .book-card { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 14px; display: flex; flex-direction: column; gap: 10px; transition: transform 0.18s, box-shadow 0.18s; }
    .book-card:hover { transform: translateY(-3px); box-shadow: 0 10px 24px rgba(15,23,42,0.08); }
    .book-cover { width: 100%; aspect-ratio: 2/3; border-radius: 8px; overflow: hidden; background: #e2e8f0; display: block; }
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
    .series-thumb { width: 68px; aspect-ratio: 2/3; border-radius: 6px; overflow: hidden; background: #e2e8f0; flex-shrink: 0; }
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
        <button class="nav-btn active" onclick="showTab('home', this)">Home</button>
        <button class="nav-btn" onclick="showTab('books', this)">Books</button>
        <button class="nav-btn" onclick="showTab('series', this)">Series</button>
        <button class="lang-btn" onclick="toggleLang()" id="langToggleBtn">العربية</button>
      </nav>
    </div>
  </header>

  <main id="sfhMain">
    <div class="container">
      <section class="hero" id="heroSec">
        <div>
          <div class="hero-eyebrow">S.F.H PRESS • OFFICIAL CATALOG</div>
          <h1>Calm, Practical Guides for Everyday Living</h1>
          <p>Thoughtfully structured books on home organization, mindful finance, caregiving, and balanced living — available in digital and print editions worldwide.</p>
          <a href="#catalog-books" class="btn-copper">Explore Books</a>
        </div>
        ${spotlight ? `
        <div class="spotlight-card">
          <a class="spotlight-cover" href="./${esc(spotlight.id)}/"><img src="${esc(spotlight.coverImg)}" alt="${esc(spotlight.title)}"></a>
          <div class="spotlight-info">
            <h3>${esc(spotlight.title)}</h3>
            <div class="spotlight-price">${esc(spotlight.fromPrice)}</div>
            <p class="book-blurb" style="margin-bottom:10px;">${esc(spotlight.blurb)}</p>
            <div class="store-row">${storeBtnsHtml(spotlight.editions[0])}<a class="store-pill" href="./${esc(spotlight.id)}/">Look Inside</a></div>
          </div>
        </div>` : ''}
      </section>

      <div class="section-head" id="catalog-books">
        <h2>Featured &amp; Latest Books</h2>
      </div>
      <section class="books-grid" id="booksGrid">
        ${catalogSeries.flatMap(s => s.books).slice(0, 12).map(b => `
          <article class="book-card" data-title="${esc((b.title + ' ' + b.seriesTitle).toLowerCase())}">
            <a class="book-cover" href="./${esc(b.id)}/"><img src="${esc(b.coverImg)}" alt="${esc(b.title)}" loading="lazy"></a>
            <a class="book-title" href="./${esc(b.id)}/">${esc(b.title)}</a>
            <p class="book-blurb">${esc(b.blurb)}</p>
            <div class="book-foot">
              <div class="price-row"><span>${esc(b.fromPrice)}</span><span>${b.editions.length} editions</span></div>
              <div class="store-row">${storeBtnsHtml(b.editions[0])}<a class="store-pill" href="./${esc(b.id)}/">Preview</a></div>
            </div>
          </article>`).join('')}
      </section>
    </div>

    <section class="navy-band" id="seriesBand">
      <div class="container">
        <h2>Book Series</h2>
        <div class="series-grid">
          ${catalogSeries.map(s => `
            <a class="series-card" href="?series=${encodeURIComponent(s.id)}">
              <div class="series-thumb"><img src="${esc(s.coverImg)}" alt="${esc(s.title)}" loading="lazy"></div>
              <div class="series-meta">
                <h3>${esc(s.title)}</h3>
                <span>${s.booksCount} books</span>
              </div>
            </a>`).join('')}
        </div>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container">&copy; 2026 S.F.H PRESS. All rights reserved.</div>
  </footer>

  <script>
    let uiLang = localStorage.getItem('sfh_ui_lang') === 'ar' ? 'ar' : 'en';
    function applyLang() {
      document.documentElement.lang = uiLang;
      document.documentElement.dir = uiLang === 'ar' ? 'rtl' : 'ltr';
      document.getElementById('langToggleBtn').textContent = uiLang === 'ar' ? 'English' : 'العربية';
      document.getElementById('sfhSearch').placeholder = uiLang === 'ar' ? 'ابحث عن كتاب أو سلسلة...' : 'Search books or series...';
    }
    function toggleLang() {
      uiLang = uiLang === 'en' ? 'ar' : 'en';
      localStorage.setItem('sfh_ui_lang', uiLang);
      applyLang();
    }
    function filterCatalog() {
      const q = (document.getElementById('sfhSearch').value || '').toLowerCase().trim();
      document.querySelectorAll('#booksGrid .book-card').forEach(c => {
        c.style.display = (!q || (c.getAttribute('data-title') || '').includes(q)) ? '' : 'none';
      });
    }
    function showTab(tab, btn) {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
      if (tab === 'series') document.getElementById('seriesBand')?.scrollIntoView({ behavior: 'smooth' });
      else if (tab === 'books') document.getElementById('catalog-books')?.scrollIntoView({ behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    applyLang();
  </script>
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

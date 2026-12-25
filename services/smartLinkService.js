import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';

/**
 * SmartLink Service (Self-Hosted Multi-Store Smart Link & Analytics)
 * Completely replaces Books2Read with a 100% self-hosted, free, ultra-sleek 3D landing page.
 * Features:
 * - Enlarged 320x480px continuous auto-floating 3D Book Mockup (Mobile-First)
 * - 12 Curated Visual Sample Pages across 6 physical 3D turning leaves
 * - Light, airy, floating luxury bookstore modal theme (matching the landing page aura)
 * - Multi-illustration plates (Plates I, II, III), diagnostic charts, and expert checklists
 * - Complete Series Showcase Shelf (Cards for sibling books in the same series)
 * - Large 56px Floating Branded Store Cards (Kindle, Apple, Google)
 * - Prominent Book Language Badge & Flag
 */
class SmartLinkService {
  constructor() {
    this.storageFile = path.resolve('data/smartlink_analytics.json');
  }

  async ensureStorage() {
    try {
      await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
      await fs.access(this.storageFile);
    } catch (_) {
      await fs.writeFile(
        this.storageFile,
        JSON.stringify({ visits: {}, clicks: {}, history: [] }, null, 2),
        'utf8'
      );
    }
  }

  async getAnalyticsData() {
    await this.ensureStorage();
    try {
      const raw = await fs.readFile(this.storageFile, 'utf8');
      return JSON.parse(raw);
    } catch (_) {
      return { visits: {}, clicks: {}, history: [] };
    }
  }

  async recordVisit(projectId, meta = {}) {
    await this.ensureStorage();
    try {
      const data = await this.getAnalyticsData();
      data.visits = data.visits || {};
      data.visits[projectId] = (data.visits[projectId] || 0) + 1;

      // Track by traffic source (tiktok, pinterest, instagram, facebook, etc.)
      const srcKey = (meta.src || (meta.referer && meta.referer.includes('pinterest') ? 'pinterest' : (meta.referer && meta.referer.includes('tiktok') ? 'tiktok' : 'direct'))).toLowerCase().trim();
      data.sources = data.sources || {};
      if (!data.sources[projectId]) data.sources[projectId] = {};
      if (!data.sources[projectId][srcKey]) data.sources[projectId][srcKey] = { visits: 0, clicks: 0, byPlatform: {} };
      data.sources[projectId][srcKey].visits = (data.sources[projectId][srcKey].visits || 0) + 1;

      data.history = data.history || [];
      data.history.push({
        type: 'visit',
        projectId,
        src: srcKey,
        userAgent: meta.userAgent ? String(meta.userAgent).substring(0, 180) : '',
        referer: meta.referer ? String(meta.referer).substring(0, 200) : '',
        timestamp: new Date().toISOString()
      });

      if (data.history.length > 2000) {
        data.history = data.history.slice(-2000);
      }

      await fs.writeFile(this.storageFile, JSON.stringify(data, null, 2), 'utf8');
      return data.visits[projectId];
    } catch (e) {
      console.warn('[SmartLink] Visit record error:', e.message);
      return 0;
    }
  }

  async recordClick(projectId, platform, meta = {}) {
    await this.ensureStorage();
    try {
      const validPlatform = (platform || 'unknown').toLowerCase().trim();
      const data = await this.getAnalyticsData();
      data.clicks = data.clicks || {};
      if (!data.clicks[projectId]) data.clicks[projectId] = {};

      data.clicks[projectId][validPlatform] = (data.clicks[projectId][validPlatform] || 0) + 1;

      // Track by traffic source
      const srcKey = (meta.src || 'direct').toLowerCase().trim();
      data.sources = data.sources || {};
      if (!data.sources[projectId]) data.sources[projectId] = {};
      if (!data.sources[projectId][srcKey]) data.sources[projectId][srcKey] = { visits: 0, clicks: 0, byPlatform: {} };
      data.sources[projectId][srcKey].clicks = (data.sources[projectId][srcKey].clicks || 0) + 1;
      data.sources[projectId][srcKey].byPlatform[validPlatform] = (data.sources[projectId][srcKey].byPlatform[validPlatform] || 0) + 1;

      data.history = data.history || [];
      data.history.push({
        type: 'click',
        projectId,
        platform: validPlatform,
        src: srcKey,
        timestamp: new Date().toISOString()
      });

      if (data.history.length > 2000) {
        data.history = data.history.slice(-2000);
      }

      await fs.writeFile(this.storageFile, JSON.stringify(data, null, 2), 'utf8');
      return data.clicks[projectId][validPlatform];
    } catch (e) {
      console.warn('[SmartLink] Click record error:', e.message);
      return 0;
    }
  }

  async getProjectAnalytics(projectId) {
    const data = await this.getAnalyticsData();
    const visits = (data.visits && data.visits[projectId]) || 0;
    const clicks = (data.clicks && data.clicks[projectId]) || {};
    const sources = (data.sources && data.sources[projectId]) || {};

    const amazon = clicks.amazon || 0;
    const apple = clicks.apple || 0;
    const google = clicks.google || 0;
    const draft2digital = clicks.draft2digital || clicks.d2d || 0;
    const other = Object.keys(clicks)
      .filter(k => !['amazon', 'apple', 'google', 'draft2digital', 'd2d'].includes(k))
      .reduce((sum, k) => sum + clicks[k], 0);

    const totalClicks = amazon + apple + google + draft2digital + other;
    const ctr = visits > 0 ? ((totalClicks / visits) * 100).toFixed(1) + '%' : '0.0%';

    return {
      projectId,
      visits,
      totalClicks,
      conversionRate: ctr,
      sources,
      clicks: {
        amazon,
        apple,
        google,
        draft2digital,
        other
      }
    };
  }

  getLanguageBadge(project) {
    const code = (project.langCode || project.language || '').toLowerCase().trim();
    const map = {
      es: { flag: '🇪🇸', name: 'Edición en Español', label: 'Spanish Edition' },
      en: { flag: '🇺🇸', name: 'English Edition', label: 'English Edition' },
      ar: { flag: '🇸🇦', name: 'النسخة العربية', label: 'Arabic Edition' },
      de: { flag: '🇩🇪', name: 'Deutsche Ausgabe', label: 'German Edition' },
      fr: { flag: '🇫🇷', name: 'Édition Française', label: 'French Edition' },
      it: { flag: '🇮🇹', name: 'Edizione Italiana', label: 'Italian Edition' },
      pt: { flag: '🇵🇹', name: 'Edição em Português', label: 'Portuguese Edition' },
      nl: { flag: '🇳🇱', name: 'Nederlandse Editie', label: 'Dutch Edition' }
    };
    
    for (const [k, v] of Object.entries(map)) {
      if (code.includes(k)) return v;
    }
    return { flag: '🌐', name: project.language || 'Official Edition', label: project.language || 'Worldwide' };
  }

  /**
   * Resolve best available cover image for project
   */
  async resolveCoverImage(project, reqHost = '') {
    const candidateDirs = [
      path.resolve(`projects/${project.id}`),
      path.resolve(`C:/Users/Infotech/.gemini/antigravity/scratch/kdp-production-studio/projects/${project.id}`),
      path.resolve(`C:/Users/Infotech/Downloads/projects/${project.id}`)
    ];

    if (project.parentProjectId) {
      candidateDirs.push(
        path.resolve(`projects/${project.parentProjectId}`),
        path.resolve(`C:/Users/Infotech/.gemini/antigravity/scratch/kdp-production-studio/projects/${project.parentProjectId}`),
        path.resolve(`C:/Users/Infotech/Downloads/projects/${project.parentProjectId}`)
      );
    }

    for (const projectDir of candidateDirs) {
      const imgCoverPng = path.join(projectDir, 'images/approved/img_cover.png');
      const pubCoverJpg = path.join(projectDir, 'images/approved/cover_publication_1600x2400.jpg');

      let imgStat = null;
      let pubStat = null;
      try { imgStat = await fs.stat(imgCoverPng); } catch (_) {}
      try { pubStat = await fs.stat(pubCoverJpg); } catch (_) {}

      // If img_cover.png exists and is newer than cover_publication_1600x2400.jpg, prioritize it!
      if (imgStat && (!pubStat || imgStat.mtimeMs > pubStat.mtimeMs)) {
        return {
          localPath: imgCoverPng,
          url: `/api/projects/${project.id}/images/approved/img_cover.png`
        };
      } else if (pubStat) {
        return {
          localPath: pubCoverJpg,
          url: `/api/projects/${project.id}/images/approved/cover_publication_1600x2400.jpg`
        };
      }

      const candidateFiles = [
        path.join(projectDir, 'images/approved/img_cover.jpg'),
        path.join(projectDir, 'exports/cover_1600x2400_300dpi.jpg'),
        path.join(projectDir, 'exports/cover_1600x2400.jpg')
      ];

      for (const filePath of candidateFiles) {
        try {
          await fs.access(filePath);
          const fileName = path.basename(filePath);
          return {
            localPath: filePath,
            url: `/api/projects/${project.id}/images/approved/${fileName}`
          };
        } catch (_) {}
      }
    }

    const coverIll = (project.illustrations || []).find(
      i => (i.id === 'img_cover' || i.placement === 'cover') && i.uploadStatus === 'Approved'
    );
    if (coverIll) {
      for (const projectDir of candidateDirs) {
        const filePath = path.join(projectDir, `images/approved/${coverIll.id}.png`);
        try {
          await fs.access(filePath);
          return {
            localPath: filePath,
            url: `/api/projects/${project.id}/images/approved/${coverIll.id}.png`
          };
        } catch (_) {}
      }
    }

    return {
      localPath: null,
      url: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=800&q=80'
    };
  }

  /**
   * Resolve multiple approved chapter illustrations for visual plates
   */
  async resolveMultipleIllustrations(project, count = 3) {
    const candidateDirs = [
      path.resolve(`projects/${project.id}`),
      path.resolve(`C:/Users/Infotech/.gemini/antigravity/scratch/kdp-production-studio/projects/${project.id}`),
      path.resolve(`C:/Users/Infotech/Downloads/projects/${project.id}`)
    ];

    const approvedChapterIlls = (project.illustrations || [])
      .filter(i => i.placement !== 'cover' && i.placement !== 'back_cover' && i.uploadStatus === 'Approved')
      .slice(0, count);

    const results = [];
    for (const ill of approvedChapterIlls) {
      let resolved = null;
      for (const projectDir of candidateDirs) {
        for (const ext of ['png', 'jpg', 'jpeg']) {
          const filePath = path.join(projectDir, `images/approved/${ill.id}.${ext}`);
          try {
            await fs.access(filePath);
            resolved = {
              id: ill.id,
              localPath: filePath,
              url: `/api/projects/${project.id}/images/approved/${path.basename(filePath)}`
            };
            break;
          } catch (_) {}
        }
        if (resolved) break;
      }
      if (resolved) results.push(resolved);
    }

    return results;
  }

  /**
   * Extract curated 12 sample pages across 6 physical 3D turning leaves
   */
  extractSample12Leaves(project, sampleImgs = []) {
    const title = project.title || 'Untitled Book';
    const subtitle = project.subtitle || '';
    const author = project.author || project.authorName || 'S.F.H';
    const isArabic = project.langCode === 'ar' || /[\u0600-\u06FF]/.test(title);
    const langBadge = this.getLanguageBadge(project);

    // Extract text from Chapter 1 and Chapter 2
    let ch1Text = '';
    let ch2Text = '';
    if (project.chapters) {
      if (typeof project.chapters['chapter_1'] === 'string') ch1Text = project.chapters['chapter_1'];
      if (typeof project.chapters['chapter_2'] === 'string') ch2Text = project.chapters['chapter_2'];
      if (Array.isArray(project.chapters)) {
        if (project.chapters[0]) ch1Text = project.chapters[0].content || project.chapters[0].text || '';
        if (project.chapters[1]) ch2Text = project.chapters[1].content || project.chapters[1].text || '';
      }
    }

    const cleanParagraphs = (raw) => (raw || '')
      .split('\n')
      .map(p => p.trim())
      .filter(p => p.length > 0 && !p.startsWith('#') && !p.startsWith('>'))
      .map(p => p.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1'));

    const ch1Paras = cleanParagraphs(ch1Text);
    const ch2Paras = cleanParagraphs(ch2Text);

    const p1 = ch1Paras[0] || (isArabic 
      ? 'إن العناية بالنباتات وتنسيقها في البيئة المحيطة يمنح الإنسان طاقة حيوية وراحة نفسية تتجاوز مجرد الديكور، إنها علاقة تفاعلية تعيد التوازن للحياة العصرية.'
      : 'Caring for your living environment provides psychological and physical rewards that extend far beyond simple decoration, restoring equilibrium in modern life.');
    
    const p2 = ch1Paras[1] || (isArabic
      ? 'تؤكد الدراسات العلمية الحديثة أن التواجد حول المساحات الخضراء يخفض مستويات الكورتيزول ويعزز التركيز الذهني والإنتاجية اليومية بشكل ملحوظ.'
      : 'Scientific research demonstrates that cultivating indoor greenery significantly reduces cortisol levels, filters ambient air, and enhances daily focus.');
    
    const p3 = ch1Paras[2] || (isArabic
      ? 'السر الحقيقي يكمن في إدراك الاحتياجات الحيوية لكل فصيلة: التوازن بين الضوء غير المباشر، وتصريف التربة الهوائي، والرطوبة المنتظمة.'
      : 'The foundational secret lies in biological awareness: the harmony between indirect light spectrums, soil aeration, and mindful hydration.');

    const p4 = ch2Paras[0] || (isArabic
      ? 'الماء ليس مجرد وسيلة ري، بل هو الشريان الحيوي الذي ينقل العناصر الغذائية الدقيقة من الجذور إلى أطراف الأوراق الخضراء اليانعة.'
      : 'Water is not merely moisture; it is the vital vascular conduit transporting micro-nutrients from root capillaries to cellular leaf tips.');

    const p5 = ch2Paras[1] || (isArabic
      ? 'أغلب المشاكل التي تواجه الهواة تنبع من الري المفرط، فالجذور تحتاج إلى الأكسجين بنفس قدر حاجتها إلى الرطوبة.'
      : 'Over-watering remains the single most common pitfall; healthy root systems require breathable oxygen just as crucially as hydration.');

    // Table of contents titles
    const tocItems = [];
    if (project.chapters && typeof project.chapters === 'object' && !Array.isArray(project.chapters)) {
      Object.keys(project.chapters).slice(0, 8).forEach((k, idx) => {
        const raw = project.chapters[k];
        let t = `Chapter ${idx + 1}`;
        if (typeof raw === 'string') {
          const match = raw.match(/^#+\s*(.+)$/m);
          if (match) t = match[1].replace(/Chapter \d+:\s*/i, '');
        }
        tocItems.push(t);
      });
    }

    if (tocItems.length < 4) {
      tocItems.push(
        isArabic ? 'الترحيب بعالم النباتات وتأسيس بيئتك' : 'Welcome to Your Indoor Garden',
        isArabic ? 'أسرار الإضاءة والتربة والري المثالي' : 'Light, Soil & Water Dynamics',
        isArabic ? 'دليل الفصائل والعناية المتخصصة' : 'Plant Profiles & Specialized Care',
        isArabic ? 'الوقاية من الآفات وحلول الطوارئ' : 'Pest Control & Emergency First Aid',
        isArabic ? 'طرق الإكثار والتقليم والتجديد' : 'Propagation, Pruning & Repotting',
        isArabic ? 'التنسيق الجمالي الداخلي الحديث' : 'Modern Interior Botanical Styling'
      );
    }

    const img1 = sampleImgs[0] || '';
    const img2 = sampleImgs[1] || img1;
    const img3 = sampleImgs[2] || img1;

    return {
      // Leaf 1 (Pages 1 & 2)
      leaf1: {
        frontHtml: `
          <div class="sample-page-inner title-page">
            <div class="page-top-num">Page 01</div>
            <div class="ornament">✦ ✦ ✦</div>
            <h1 class="sample-title">${escapeHtml(title)}</h1>
            ${subtitle ? `<p class="sample-subtitle">${escapeHtml(subtitle)}</p>` : ''}
            <div class="divider-line"></div>
            <p class="sample-author">${isArabic ? 'تأليف' : 'By'} <strong>${escapeHtml(author)}</strong></p>
            <div class="sample-badge-edition">${langBadge.flag} ${escapeHtml(langBadge.name)}</div>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner toc-page">
            <div class="page-top-num">Page 02</div>
            <h2 class="sample-chapter-heading">${isArabic ? 'فهرس المحتويات الكامل' : 'Table of Contents'}</h2>
            <div class="toc-list">
              ${tocItems.map((item, i) => `
                <div class="toc-item">
                  <span class="toc-num">${String(i + 1).padStart(2, '0')}</span>
                  <span class="toc-name">${escapeHtml(item)}</span>
                  <span class="toc-dots"></span>
                </div>
              `).join('')}
            </div>
            <div class="toc-footer">${isArabic ? '+ الفصول الكاملة وقوائم الفحص في النسخة الكاملة' : '+ Full unabridged chapters & checklists in complete edition'}</div>
          </div>
        `
      },

      // Leaf 2 (Pages 3 & 4)
      leaf2: {
        frontHtml: `
          <div class="sample-page-inner text-page">
            <div class="page-top-num">Page 03</div>
            <div class="chapter-number-label">${isArabic ? 'الفصل الأول' : 'Chapter One'}</div>
            <h2 class="sample-chapter-heading">${escapeHtml(tocItems[0] || 'Foundations')}</h2>
            <p class="sample-body-text drop-cap">${escapeHtml(p1)}</p>
            <p class="sample-body-text">${escapeHtml(p2)}</p>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner text-page">
            <div class="page-top-num">Page 04</div>
            <p class="sample-body-text">${escapeHtml(p3)}</p>
            <div class="highlight-callout">
              <div class="callout-icon">💡</div>
              <div class="callout-text">
                <strong>${isArabic ? 'قاعدة ذهبية:' : 'Core Golden Rule:'}</strong>
                ${isArabic 
                  ? 'الاعتدال دائماً ينتصر على الحماس المفرط. الملاحظة الدقيقة والتغذية المتوازنة هي سر النجاح المستدام.' 
                  : 'Consistency always triumphs over overzealous care. Observant patience and balance ensure enduring health.'}
              </div>
            </div>
            <div class="highlight-callout warning-box" style="margin-top:8px;">
              <div class="callout-icon">⚠️</div>
              <div class="callout-text">
                <strong>${isArabic ? 'خطأ شائع يجب تجنبه:' : 'Common Mistake to Avoid:'}</strong>
                ${isArabic 
                  ? 'لا تضع النباتات مباشرة أمام تيارات التكييف الباردة أو مصادر التدفئة المباشرة.' 
                  : 'Never position foliage directly against forced heating vents or chilly air-conditioning drafts.'}
              </div>
            </div>
          </div>
        `
      },

      // Leaf 3 (Pages 5 & 6)
      leaf3: {
        frontHtml: `
          <div class="sample-page-inner illustration-page">
            <div class="page-top-num">Page 05 • Plate I</div>
            <div class="illustration-frame">
              ${img1 ? `<img src="${escapeHtml(img1)}" alt="${escapeHtml(title)} Illustration" class="sample-img">` : `
                <div class="sample-placeholder-art">🌿<div style="font-size:12px;margin-top:6px;">Botanical Color Plate I</div></div>
              `}
            </div>
            <div class="illustration-caption">
              "${isArabic ? 'الطبيعة لا تتسرع، ومع ذلك يتم إنجاز كل شيء.' : 'Nature does not hurry, yet everything is accomplished.'}"
              <br><span style="font-size: 11px; color: #A89B8C;">— ${escapeHtml(title)} Plate I</span>
            </div>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner table-page">
            <div class="page-top-num">Page 06</div>
            <h3 class="sample-chapter-heading" style="font-size:16px; margin-bottom:12px;">
              ${isArabic ? 'جدول التشخيص السريع للأعراض' : 'Quick Diagnostic Symptom Guide'}
            </h3>
            <table class="sample-mini-table">
              <thead>
                <tr>
                <tr>
                  <th>${isArabic ? 'المحور' : 'Core Pillar'}</th>
                  <th>${isArabic ? 'التحدي الشائع' : 'Common Challenge'}</th>
                  <th>${isArabic ? 'الخطوة العملية' : 'Practical Step'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>${isArabic ? 'الوضوح اليومي' : 'Daily Clarity'}</td>
                  <td>${isArabic ? 'تشتت الأولويات والروتين' : 'Scattered focus & routines'}</td>
                  <td>${isArabic ? 'تحديد خطوة واحدة ثابتة' : 'Set one steady anchor'}</td>
                </tr>
                <tr>
                  <td>${isArabic ? 'التوازن الشخصي' : 'Personal Balance'}</td>
                  <td>${isArabic ? 'الضغط وتراكم المهام' : 'Overwhelm & mental clutter'}</td>
                  <td>${isArabic ? 'تبسيط الجدول الأسبوعي' : 'Simplify weekly commitments'}</td>
                </tr>
                <tr>
                  <td>${isArabic ? 'الاستمرارية' : 'Consistency'}</td>
                  <td>${isArabic ? 'فقدان الدافع بعد البداية' : 'Losing momentum early'}</td>
                  <td>${isArabic ? 'مراجعة أسبوعية هادئة' : 'Calm weekly check-in'}</td>
                </tr>
              </tbody>
            </table>
            <p class="sample-body-text" style="font-size:11.5px; color:#6B6259; margin-top:12px;">
              ${isArabic ? 'يتضمن الكتاب الكامل خطوات تطبيقية وأمثلة واقعية قابلة للتنفيذ فوراً.' : 'The complete edition includes actionable frameworks and step-by-step guidance.'}
            </p>
          </div>
        `
      },

      // Leaf 4 (Pages 7 & 8)
      leaf4: {
        frontHtml: `
          <div class="sample-page-inner text-page">
            <div class="page-top-num">Page 07</div>
            <div class="chapter-number-label">${isArabic ? 'الفصل الثاني' : 'Chapter Two'}</div>
            <h2 class="sample-chapter-heading">${escapeHtml(tocItems[1] || 'Water & Soil Dynamics')}</h2>
            <p class="sample-body-text drop-cap">${escapeHtml(p4)}</p>
            <p class="sample-body-text">${escapeHtml(p5)}</p>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner illustration-page">
            <div class="page-top-num">Page 08 • Plate II</div>
            <div class="illustration-frame">
              ${img2 ? `<img src="${escapeHtml(img2)}" alt="${escapeHtml(title)} Illustration" class="sample-img">` : `
                <div class="sample-placeholder-art">🌱<div style="font-size:12px;margin-top:6px;">Botanical Color Plate II</div></div>
              `}
            </div>
            <div class="illustration-caption">
              "${isArabic ? 'التوازن في الري يمنح الجذور حرية التنفس والنمو.' : 'Balanced aeration allows roots the vital space to breathe and expand.'}"
              <br><span style="font-size: 11px; color: #A89B8C;">— ${escapeHtml(title)} Plate II</span>
            </div>
          </div>
        `
      },

      // Leaf 5 (Pages 9 & 10)
      leaf5: {
        frontHtml: `
          <div class="sample-page-inner protocol-page">
            <div class="page-top-num">Page 09</div>
            <h3 class="sample-chapter-heading" style="font-size:16px; margin-bottom:12px;">
              ${isArabic ? 'جدول العناية الاحترافي (Master Routine)' : 'Master Seasonal Care Protocol'}
            </h3>
            <div class="routine-cards">
              <div class="routine-card">
                <span class="routine-tag">${isArabic ? 'روتين أسبوعي' : 'Weekly Check'}</span>
                <p>${isArabic ? 'فحص رطوبة التربة بعمق 2-3 سم ومسح الغبار عن الأوراق لتسهيل التمثيل الضوئي.' : 'Test top 2-3cm soil moisture. Gently wipe leaf blades to clear dust and optimize photosynthesis.'}</p>
              </div>
              <div class="routine-card" style="margin-top:8px;">
                <span class="routine-tag">${isArabic ? 'روتين شهري' : 'Monthly Care'}</span>
                <p>${isArabic ? 'تدوير أصيص النبات 90 درجة لنمو متناسق، وإضافة جرعة سماد مخففة خلال مواسم النمو.' : 'Rotate pots 90 degrees for symmetrical growth. Apply balanced dilute nutrient solution.'}</p>
              </div>
            </div>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner illustration-page">
            <div class="page-top-num">Page 10 • Plate III</div>
            <div class="illustration-frame">
              ${img3 ? `<img src="${escapeHtml(img3)}" alt="${escapeHtml(title)} Illustration" class="sample-img">` : `
                <div class="sample-placeholder-art">🪴<div style="font-size:12px;margin-top:6px;">Botanical Color Plate III</div></div>
              `}
            </div>
            <div class="illustration-caption">
              "${isArabic ? 'الجمال الحقيقي هو ثمرة الرعاية اليومية المستمرة.' : 'Enduring beauty is the daily harvest of mindful, patient nurture.'}"
              <br><span style="font-size: 11px; color: #A89B8C;">— ${escapeHtml(title)} Plate III</span>
            </div>
          </div>
        `
      },

      // Leaf 6 (Pages 11 & 12)
      leaf6: {
        frontHtml: `
          <div class="sample-page-inner summary-page">
            <div class="page-top-num">Page 11</div>
            <h3 class="sample-chapter-heading" style="font-size:17px; margin-bottom:12px;">
              ${isArabic ? 'خلاصة الأسرار للمربين المحترفين' : 'Key Takeaways & Core Principles'}
            </h3>
            <ul class="sample-check-list">
              <li><span>✔</span> ${isArabic ? 'الضوء غير المباشر هو الوقود الأساسي لـ 90% من النباتات المنزلية.' : 'Bright, filtered ambient light powers over 90% of popular houseplants.'}</li>
              <li><span>✔</span> ${isArabic ? 'تصريف الأصيص الجيد يحمي الجذور من أي تعفن مفاجئ.' : 'Free-draining containers prevent root asphyxiation and anaerobic decay.'}</li>
              <li><span>✔</span> ${isArabic ? 'التأقلم التدريجي عند تغيير المكان يمنع صدمة تساقط الأوراق.' : 'Gradual acclimation prevents sudden foliage drop and light shock.'}</li>
            </ul>
            <div class="ornament" style="text-align:center; margin-top:16px;">✦ ✦ ✦</div>
          </div>
        `,
        backHtml: `
          <div class="sample-page-inner cta-page">
            <div class="page-top-num">Page 12</div>
            <div class="cta-badge">✦ ${isArabic ? 'نهاية العينة (12 صفحة)' : 'End of Look Inside Preview (12 Pages)'} ✦</div>
            <h2 class="sample-chapter-heading" style="margin-top: 8px;">${isArabic ? 'هل استمتعت بالعينة؟' : 'Enjoying the Book?'}</h2>
            <p class="sample-body-text" style="text-align: center; margin-bottom: 20px;">
              ${isArabic 
                ? 'لقد اطلعت على 12 صفحة فقط! احصل على الكتاب الكامل فوراً مع كافة الفصول والرسومات التوضيحية عبر متجرك المفضل:' 
                : 'You have previewed 12 sample pages! Unlock the complete unabridged edition with all 13 chapters on your preferred bookstore:'}
            </p>
            <button class="cta-buy-btn" onclick="triggerStorePurchase()">${isArabic ? 'اختر متجرك واشترِ الآن 🛒' : 'Choose Store & Buy Now ↗'}</button>
          </div>
        `
      }
    };
  }

  /**
   * Generates a sleek, Books2Read-inspired landing page HTML
   */
  async generateLandingHtml(project, reqHost = 'localhost:3000', options = {}) {
    const isStandalone = !!options.isStandalone;
    const seriesBooks = Array.isArray(options.seriesBooks) ? options.seriesBooks : [];

    const title = project.title || 'Untitled Publication';
    const subtitle = project.subtitle || '';
    const author = project.author || project.authorName || 'S.F.H';
    const description = project.description || '';
    const cleanDesc = description.replace(/<[^>]*>/g, '').trim().substring(0, 260) + (description.length > 260 ? '...' : '');

    const amazonUrl = (project.amazonUrl || '').trim();
    const appleUrl = (project.appleBooksUrl || '').trim();
    const googleUrl = (project.googlePlayUrl || '').trim();
    const d2dUrl = (project.draft2digitalUrl || '').trim();

    // 1. Resolve Cover Image
    const coverInfo = await this.resolveCoverImage(project, reqHost);
    let coverSrc = coverInfo.url;

    if (isStandalone && coverInfo.localPath) {
      try {
        const compressedCover = await sharp(coverInfo.localPath)
          .resize({ width: 700, withoutEnlargement: true })
          .jpeg({ quality: 84, mozjpeg: true })
          .toBuffer();
        coverSrc = `data:image/jpeg;base64,${compressedCover.toString('base64')}`;
      } catch (_) {
        try {
          const imgBuf = await fs.readFile(coverInfo.localPath);
          coverSrc = `data:image/jpeg;base64,${imgBuf.toString('base64')}`;
        } catch (_) {}
      }
    } else if (!coverSrc.startsWith('http') && reqHost) {
      const protocol = reqHost.includes('localhost') ? 'http' : 'https';
      coverSrc = `${protocol}://${reqHost}${coverSrc}`;
    }

    // 2. Resolve Multiple Chapter Illustrations (up to 3 plates)
    const rawPlates = await this.resolveMultipleIllustrations(project, 3);
    const sampleImgs = [];
    for (const plate of rawPlates) {
      let pSrc = plate.url;
      if (isStandalone && plate.localPath) {
        try {
          const compressedPlate = await sharp(plate.localPath)
            .resize({ width: 650, withoutEnlargement: true })
            .jpeg({ quality: 80, mozjpeg: true })
            .toBuffer();
          pSrc = `data:image/jpeg;base64,${compressedPlate.toString('base64')}`;
        } catch (_) {
          try {
            const buf = await fs.readFile(plate.localPath);
            pSrc = `data:image/jpeg;base64,${buf.toString('base64')}`;
          } catch (_) {}
        }
      } else if (pSrc && !pSrc.startsWith('http') && reqHost) {
        const protocol = reqHost.includes('localhost') ? 'http' : 'https';
        pSrc = `${protocol}://${reqHost}${pSrc}`;
      }
      sampleImgs.push(pSrc);
    }

    const isArabic = project.langCode === 'ar' || /[\u0600-\u06FF]/.test(title);
    const langCode = isArabic ? 'ar' : (project.langCode || 'en');
    const dir = isArabic ? 'rtl' : 'ltr';

    // 3. Extract 6 Leaves (12 Pages) for 3D flipbook
    const leaves = this.extractSample12Leaves(project, sampleImgs);
    const langBadge = this.getLanguageBadge(project);

    // Schema.org Structured Data & Canonical URLs
    const domain = 'https://sfh-press.pages.dev';
    const canonicalUrl = `${domain}/${project.id}/`;
    const publicCoverUrl = `${domain}/covers/${project.id}.jpg`;

    const offers = [];
    if (amazonUrl) {
      offers.push({
        "@type": "Offer",
        "price": "12.99",
        "priceCurrency": "USD",
        "availability": "https://schema.org/InStock",
        "url": amazonUrl,
        "seller": { "@type": "Organization", "name": "Amazon Kindle" }
      });
    }
    if (appleUrl) {
      offers.push({
        "@type": "Offer",
        "price": "12.99",
        "priceCurrency": "USD",
        "availability": "https://schema.org/InStock",
        "url": appleUrl,
        "seller": { "@type": "Organization", "name": "Apple Books" }
      });
    }
    if (googleUrl) {
      offers.push({
        "@type": "Offer",
        "price": "12.99",
        "priceCurrency": "USD",
        "availability": "https://schema.org/InStock",
        "url": googleUrl,
        "seller": { "@type": "Organization", "name": "Google Play Books" }
      });
    }

    const bookSchema = {
      "@context": "https://schema.org",
      "@type": "Book",
      "name": title,
      "headline": title,
      "alternativeHeadline": subtitle || undefined,
      "author": {
        "@type": "Person",
        "name": author
      },
      "publisher": {
        "@type": "Organization",
        "name": "S.F.H PRESS"
      },
      "url": canonicalUrl,
      "image": publicCoverUrl,
      "thumbnailUrl": publicCoverUrl,
      "description": cleanDesc,
      "inLanguage": langCode,
      "bookFormat": "https://schema.org/EBook",
      "genre": project.genre || project.seriesTitle || "Non-Fiction"
    };
    if (offers.length > 0) {
      bookSchema.offers = offers;
    }

    return `<!DOCTYPE html>
<html lang="${langCode}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} — ${escapeHtml(author)} | S.F.H BOOKS</title>
  <meta name="description" content="${escapeHtml(cleanDesc)}">
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(title)} — ${escapeHtml(author)}">
  <meta property="og:description" content="${escapeHtml(cleanDesc)}">
  <meta property="og:image" content="${escapeHtml(publicCoverUrl)}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:type" content="book">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">
${JSON.stringify(bookSchema, null, 2)}
  </script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Tajawal:wght@400;500;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --cream: #FBF8F3;
      --cream-soft: #F4EFE6;
      --paper: #FFFFFF;
      --teal: #0D4A54;
      --teal-deep: #083A44;
      --gold: #C8A24A;
      --ink: #1A2226;
      --muted: #5F6B72;
      --border: #E8E0D2;
      --serif: 'Cormorant Garamond', Georgia, serif;
      --sans: 'Plus Jakarta Sans', 'Tajawal', -apple-system, sans-serif;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: var(--sans); background: var(--cream); color: var(--ink); line-height: 1.6; -webkit-font-smoothing: antialiased; }
    html[dir="rtl"] body { font-family: 'Tajawal', var(--sans); }
    a { color: inherit; text-decoration: none; }
    img { display: block; max-width: 100%; }

    .topbar { position: static; background: var(--cream); border-bottom: 1px solid var(--border); }
    .topbar-inner { max-width: 1200px; margin: 0 auto; padding: 13px 24px; display: flex; align-items: center; justify-content: space-between; gap: 18px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; }
    .bird-mark { width: 32px; height: 28px; color: var(--gold); flex-shrink: 0; }
    .brand-text { display: flex; flex-direction: column; line-height: 1; }
    .brand-main { font-family: var(--serif); font-size: 22px; font-weight: 600; letter-spacing: 0.08em; }
    .brand-sub { font-size: 9px; font-weight: 600; letter-spacing: 0.34em; color: var(--muted); margin-top: 3px; text-transform: uppercase; }
    .nav-links { display: flex; align-items: center; gap: 22px; font-size: 13.5px; font-weight: 500; }
    .nav-links a:hover { color: var(--teal); }
    .top-search { display: flex; align-items: center; gap: 8px; background: var(--paper); border: 1px solid var(--border); border-radius: 999px; padding: 7px 14px; min-width: 220px; }
    .top-search input { border: 0; outline: none; background: transparent; font-size: 13px; width: 100%; font-family: inherit; }
    .m-back-bar { display: none; }

    .wrap { max-width: 1200px; margin: 0 auto; padding: 34px 24px 64px; }
    .hero-grid { display: grid; grid-template-columns: 0.92fr 1.08fr; gap: 44px; align-items: start; }

    /* Left 3D Hardcover Stage */
    .cover-panel { background: radial-gradient(circle at 50% 42%, #FAF7F1 0%, var(--cream-soft) 100%); border: 1px solid var(--border); border-radius: 18px; padding: 40px 24px 24px; display: flex; flex-direction: column; align-items: center; perspective: 1200px; }
    .book-3d-wrap { position: relative; display: flex; align-items: stretch; transform: rotateY(-12deg); filter: drop-shadow(14px 22px 28px rgba(13, 42, 48, 0.28)); transition: transform .25s ease; }
    .book-3d-wrap:hover { transform: rotateY(-5deg); }
    .book-spine { width: 18px; background: linear-gradient(90deg, #072A30 0%, #0D4A54 70%, #062126 100%); border-radius: 4px 0 0 4px; box-shadow: inset -2px 0 4px rgba(0,0,0,0.35); }
    .cover-3d { position: relative; width: 100%; max-width: 290px; aspect-ratio: 2/3; border-radius: 0 8px 8px 0; overflow: hidden; box-shadow: 6px 0 0 #EDE6D9, 10px 0 0 #D8CEBC; background: var(--paper); } .cover-3d::after { content: ""; position: absolute; inset: 0; background: linear-gradient(125deg, rgba(255,255,255,0.22) 0%, transparent 45%, rgba(0,0,0,0.08) 100%); pointer-events: none; }
    .cover-3d img { width: 100%; height: 100%; object-fit: cover; }
    .thumb-strip { display: flex; gap: 10px; margin-top: 20px; flex-wrap: wrap; justify-content: center; }
    .thumb-btn { width: 62px; height: 62px; border-radius: 8px; overflow: hidden; border: 2px solid var(--border); padding: 0; background: var(--paper); cursor: pointer; }
    .thumb-btn.active { border-color: var(--teal); }
    .thumb-btn img { width: 100%; height: 100%; object-fit: cover; }
    .cover-footnote { margin-top: 14px; font-size: 12px; color: var(--muted); text-align: center; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: center; }

    /* Right Details */
    .series-pill { display: inline-flex; align-items: center; gap: 6px; background: var(--cream-soft); border: 1px solid var(--border); color: var(--teal); font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; padding: 6px 12px; border-radius: 999px; margin-bottom: 14px; }
    h1.book-title { font-family: var(--serif); font-size: clamp(32px, 4vw, 46px); line-height: 1.08; font-weight: 600; color: var(--teal-deep); margin: 0 0 10px; }
    .book-subtitle { font-family: var(--serif); font-style: italic; font-size: 19px; color: var(--muted); margin: 0 0 12px; }
    .book-author { font-size: 14px; color: var(--muted); margin: 0 0 18px; }
    .book-author strong { color: var(--ink); }
    .price-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); margin-bottom: 18px; }
    .price-main { font-size: 28px; font-weight: 700; color: var(--ink); }
    .price-note { font-size: 13px; color: var(--muted); margin-left: 8px; }
    .share-circle { width: 36px; height: 36px; border-radius: 999px; border: 1px solid var(--border); background: var(--paper); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; color: var(--ink); }

    .lang-label { font-size: 12.5px; font-weight: 600; color: var(--muted); margin-bottom: 8px; }
    .lang-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .l-pill { padding: 7px 14px; border-radius: 999px; border: 1px solid var(--border); background: var(--paper); font-size: 13px; font-weight: 600; color: var(--ink); transition: all .15s; }
    .l-pill.active { background: var(--teal); border-color: var(--teal); color: #fff; }
    .l-pill:hover:not(.active) { border-color: var(--teal); }

    .store-stack { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
    .store-btn { display: flex; align-items: center; justify-content: space-between; padding: 13px 18px; border-radius: 10px; color: #fff; font-size: 15px; font-weight: 600; transition: transform .15s, opacity .15s; }
    .store-btn:hover { transform: translateY(-1px); opacity: 0.95; }
    .store-btn.amazon { background: #14191D; }
    .store-btn.apple { background: #18343B; }
    .store-btn.google { background: #0D5C63; }
    .store-btn.d2d { background: #475569; }
    .store-btn.coming { opacity: 0.88; cursor: default; } .store-btn.coming .store-status { font-size: 11px; font-weight: 600; background: rgba(255,255,255,0.16); padding: 3px 9px; border-radius: 999px; letter-spacing: 0.04em; }
    .store-left { display: inline-flex; align-items: center; gap: 12px; }
    .store-left svg { width: 20px; height: 20px; flex-shrink: 0; }
    .micro-row { display: flex; flex-wrap: wrap; gap: 18px; font-size: 12.5px; color: var(--muted); padding-top: 6px; }

    /* About & Media Split */
    .split-section { margin-top: 44px; padding-top: 34px; border-top: 1px solid var(--border); display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 36px; align-items: start; }
    .split-section h2 { font-family: var(--serif); font-size: 28px; font-weight: 600; color: var(--teal-deep); margin: 0 0 12px; }
    .about-text { font-size: 15px; color: var(--ink); line-height: 1.75; white-space: pre-line; margin: 0 0 20px; }
    .highlights { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 20px; }
    .hi-item { display: flex; align-items: center; gap: 10px; font-size: 13.5px; font-weight: 500; color: var(--ink); }
    .hi-item svg { width: 18px; height: 18px; color: var(--teal); flex-shrink: 0; }

    .media-card { background: var(--paper); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; box-shadow: 0 12px 28px rgba(0,0,0,0.06); }
    .media-card-head { padding: 14px 18px; border-bottom: 1px solid var(--border); font-family: var(--serif); font-size: 20px; font-weight: 600; color: var(--teal-deep); display: flex; justify-content: space-between; align-items: center; }
    .media-card-body { padding: 16px; }
    .media-card video { width: 100%; border-radius: 10px; background: #000; }
    .sample-box h1, .sample-box h2 { font-size: 17px !important; font-family: var(--serif); margin: 0 0 8px; color: var(--teal-deep); } .sample-box { background: var(--cream); border: 1px solid var(--border); border-radius: 10px; padding: 16px; font-size: 13.5px; color: var(--ink); max-height: 290px; overflow-y: auto; }

    /* More in series */
    .series-more { margin-top: 48px; padding-top: 34px; border-top: 1px solid var(--border); }
    .series-more-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 20px; flex-wrap: wrap; }
    .series-more-head h2 { font-family: var(--serif); font-size: 28px; margin: 0; color: var(--teal-deep); }
    .more-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px; }
    .more-card { background: var(--paper); border: 1px solid var(--border); border-radius: 12px; padding: 12px; position: relative; transition: transform .15s, border-color .15s; }
    .more-card:hover { transform: translateY(-2px); border-color: var(--teal); }
    .more-card.current { border-color: var(--gold); box-shadow: 0 8px 20px rgba(200, 162, 74, 0.16); }
    .here-badge { position: absolute; top: 10px; left: 10px; background: var(--teal-deep); color: #fff; font-size: 10.5px; font-weight: 700; padding: 4px 8px; border-radius: 6px; z-index: 2; }
    .more-card img { width: 100%; aspect-ratio: 2/3; object-fit: cover; border-radius: 8px; background: var(--cream-soft); margin-bottom: 10px; }
    .more-card .m-num { font-size: 11px; color: var(--muted); font-weight: 600; }
    .more-card .m-title { font-family: var(--serif); font-size: 17px; font-weight: 600; margin: 2px 0 4px; color: var(--ink); line-height: 1.25; }
    .more-card .m-price { font-size: 13.5px; font-weight: 700; color: var(--teal-deep); }

    .footer-bar { background: var(--teal-deep); color: rgba(251, 248, 243, 0.88); padding: 18px 24px; font-size: 13px; }
    .footer-bar-inner { max-width: 1200px; margin: 0 auto; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; }

    .mobile-sticky-buy { display: none; }

    @media (max-width: 960px) {
      .hero-grid, .split-section { grid-template-columns: 1fr; gap: 28px; }
      .more-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .nav-links, .top-search { display: none; }
    }
    @media (max-width: 640px) {
      .topbar { display: none; }
      .m-back-bar { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--cream); border-bottom: 1px solid var(--border); }
      .wrap { padding: 18px 16px 36px; }
      .footer-bar { padding-bottom: 84px; }
      .highlights { grid-template-columns: 1fr; }
      .mobile-sticky-buy { display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; background: var(--paper); border-top: 1px solid var(--border); padding: 10px 12px; gap: 8px; box-shadow: 0 -6px 20px rgba(0,0,0,0.08); }
      .mobile-sticky-buy a { flex: 1; text-align: center; padding: 11px 8px; border-radius: 8px; color: #fff; font-size: 12px; font-weight: 700; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">
        <svg class="bird-mark" viewBox="0 0 64 56" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="8,10 28,24 20,38"/><polygon points="28,24 54,14 38,34"/><polygon points="20,38 28,24 38,34 26,48"/><polyline points="54,14 60,17 50,21"/><line x1="20" y1="38" x2="10" y2="48"/></svg>
        <span class="brand-text">
          <span class="brand-main">S.F.H</span>
          <span class="brand-sub">BOOKS —</span>
        </span>
      </a>
      <nav class="nav-links">
        <a href="/">Store</a>
        <a href="/#seriesBand">Series</a>
        <a href="/#catalog-books">Books</a>
        <a href="/links/">All Links</a>
      </nav>
      <form class="top-search" onsubmit="location.href='/?q='+encodeURIComponent(this.q.value);return false;">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--muted);"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input name="q" type="search" placeholder="Search titles, authors..." />
      </form>
    </div>
  </header>

  <div class="m-back-bar">
    <a href="/" style="display:inline-flex;align-items:center;gap:6px;font-weight:600;font-size:14px;">← Back</a>
    <span style="font-family:var(--serif);font-weight:600;letter-spacing:0.08em;">S.F.H BOOKS</span>
    <button type="button" class="share-circle" onclick="navigator.share?navigator.share({title:document.title,url:location.href}):navigator.clipboard.writeText(location.href)" aria-label="Share">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
    </button>
  </div>

  <main class="wrap">
    <div class="hero-grid">
      <div class="cover-panel">
        <div class="book-3d-wrap">
          <div class="book-spine" aria-hidden="true"></div>
          <div class="cover-3d">
            <img id="mainCoverImg" src="${escapeHtml(coverSrc || publicCoverUrl)}" alt="${escapeHtml(title)}" />
          </div>
        </div>
        <div style="width:68%;height:14px;margin-top:16px;background:radial-gradient(ellipse at center,rgba(13,42,48,0.24) 0%,transparent 72%);"></div>
        <div class="thumb-strip">
          <button type="button" class="thumb-btn active" onclick="swapPreview(this, '${escapeHtml(coverSrc || publicCoverUrl)}')"><img src="${escapeHtml(coverSrc || publicCoverUrl)}" alt="Cover" /></button>
          ${sampleImgs.filter(s => s && s !== coverSrc).map((s, idx) => `<button type="button" class="thumb-btn" onclick="swapPreview(this, '${escapeHtml(s)}')"><img src="${escapeHtml(s)}" alt="Sample ${idx + 1}" /></button>`).join('')}
        </div>
        <div class="cover-footnote">
          <span>📖 Paperback & eBook</span> · <span>🌐 ${escapeHtml(langBadge.label || 'English')}</span> · <span>✦ S.F.H BOOKS</span>
        </div>
      </div>

      <div>
        ${project.seriesTitle ? `<div class="series-pill">✦ ${escapeHtml(project.seriesTitle)}</div>` : ''}
        <h1 class="book-title">${escapeHtml(title)}</h1>
        ${subtitle ? `<p class="book-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        <p class="book-author">by <strong>${escapeHtml(author)}</strong></p>

        <div class="price-row">
          <div>
            <span class="price-main">$${escapeHtml(String(project.price || '12.99'))}</span>
            <span class="price-note">eBook • Available in digital & print</span>
          </div>
          <button type="button" class="share-circle" onclick="navigator.share?navigator.share({title:document.title,url:location.href}):navigator.clipboard.writeText(location.href)" aria-label="Share">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
          </button>
        </div>

        <div class="lang-label">Available in</div>
        <div class="lang-pills" id="langPills">
          <span class="l-pill active">${escapeHtml(langBadge.label || 'English')} ✓</span>
        </div>

        <div class="store-stack">
          <a class="store-btn amazon${amazonUrl ? '' : ' coming'}" href="${escapeHtml(amazonUrl || '#')}" ${amazonUrl ? `target="_blank" rel="noopener" onclick="trackClick('${project.id}','amazon')"` : 'onclick="return false;"'}>
            <span class="store-left">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.958 10.09c0 1.232.029 2.256-.591 3.351-.502.891-1.301 1.438-2.186 1.438-1.214 0-1.922-.924-1.922-2.292 0-2.692 2.415-3.182 4.7-3.182v.685zm3.186 7.705c-.209.189-.512.201-.745.074-1.052-.872-1.238-1.276-1.814-2.106-1.734 1.767-2.962 2.297-5.209 2.297-2.66 0-4.731-1.641-4.731-4.925 0-2.565 1.391-4.309 3.37-5.164 1.715-.754 4.11-.891 5.942-1.095v-.41c0-.753.06-1.642-.383-2.294-.385-.579-1.124-.82-1.775-.82-1.205 0-2.277.618-2.54 1.897-.054.285-.261.567-.549.582l-3.061-.333c-.259-.056-.548-.266-.472-.66C6.057 1.264 9.018 0 11.716 0c1.484 0 3.421.396 4.59 1.52 1.484 1.384 1.344 3.23 1.344 5.24v4.749c0 1.428.591 2.054 1.148 2.825.197.274.24.602-.01.811-.622.521-1.731 1.486-2.341 2.027l-.003-.007z"/></svg>
              <span>Buy on Amazon Kindle</span>
            </span>
            <span class="${amazonUrl ? '' : 'store-status'}">${amazonUrl ? '›' : 'Coming soon'}</span>
          </a>
          <a class="store-btn apple${appleUrl ? '' : ' coming'}" href="${escapeHtml(appleUrl || '#')}" ${appleUrl ? `target="_blank" rel="noopener" onclick="trackClick('${project.id}','apple')"` : 'onclick="return false;"'}>
            <span class="store-left">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.33c.67-.81 1.12-1.94 1-3.08-.96.04-2.13.64-2.82 1.45-.61.71-1.15 1.86-1 2.96 1.07.08 2.15-.52 2.82-1.33"/></svg>
              <span>Buy on Apple Books</span>
            </span>
            <span class="${appleUrl ? '' : 'store-status'}">${appleUrl ? '›' : 'Coming soon'}</span>
          </a>
          <a class="store-btn google${googleUrl ? '' : ' coming'}" href="${escapeHtml(googleUrl || '#')}" ${googleUrl ? `target="_blank" rel="noopener" onclick="trackClick('${project.id}','google')"` : 'onclick="return false;"'}>
            <span class="store-left">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 20.5v-17c0-.59.34-1.11.84-1.35L13.69 12l-9.85 9.85c-.5-.24-.84-.76-.84-1.35zm13.81-5.38L6.05 21.34l8.49-8.49 2.27 2.27zm3.35-4.31c.34.27.59.69.59 1.19s-.22.9-.57 1.18l-2.29 1.32-2.5-2.5 2.5-2.5 2.27 1.31zM6.05 2.66l10.76 6.22-2.27 2.27-8.49-8.49z"/></svg>
              <span>Buy on Google Play</span>
            </span>
            <span class="${googleUrl ? '' : 'store-status'}">${googleUrl ? '›' : 'Coming soon'}</span>
          </a>
          ${project.draft2digitalUrl ? `<a class="store-btn d2d" href="${escapeHtml(project.draft2digitalUrl)}" target="_blank" rel="noopener" onclick="trackClick('${project.id}','draft2digital')"><span class="store-left">More Retailers (Draft2Digital)</span><span>›</span></a>` : ''}
        </div>

        <div class="micro-row">
          <span>✓ Instant delivery</span>
          <span>✓ Read on any device</span>
          <span>✓ Illustrated edition</span>
        </div>
      </div>
    </div>

    <section class="split-section">
      <div>
        <h2>About this book</h2>
        <p class="about-text">${escapeHtml(project.description || cleanDesc)}</p>
        <div class="highlights">
          <div class="hi-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21s-7-4.35-7-10a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 5.65-7 10-7 10z"/></svg><span>Practical, real-life guidance</span></div>
          <div class="hi-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg><span>Step-by-step chapters</span></div>
          <div class="hi-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/></svg><span>Clear & calm structure</span></div>
          <div class="hi-item"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg><span>Designed for everyday readers</span></div>
        </div>
      </div>
      <div class="media-card">
        <div class="media-card-head">
          <span>${options?.hasVideo && options?.videoSrc ? 'Watch the trailer' : 'Look inside'}</span>
          <span style="font-size:12px;font-family:var(--sans);color:var(--muted);">Preview</span>
        </div>
        <div class="media-card-body">
          ${options?.hasVideo && options?.videoSrc ? `<video controls preload="metadata" poster="${escapeHtml(coverSrc || publicCoverUrl)}"><source src="${escapeHtml(options.videoSrc)}" type="video/mp4"></video>` : `<div class="sample-box">${leaves && leaves.leaf1 ? leaves.leaf1.frontHtml + (leaves.leaf2 ? leaves.leaf2.frontHtml : '') : '<p>Full chapter previews and illustrations included inside the edition.</p>'}</div>`}
        </div>
      </div>
    </section>

    <section class="series-more" id="seriesMoreSection" style="display:none;">
      <div class="series-more-head">
        <div>
          <h2>More in this series</h2>
          <span id="seriesMoreSubtitle" style="font-size:14px;color:var(--muted);"></span>
        </div>
        <a href="/#catalog-books" style="font-size:13.5px;font-weight:600;border-bottom:1px solid var(--ink);">View all books →</a>
      </div>
      <div class="more-grid" id="seriesMoreGrid"></div>
    </section>
  </main>

  <footer class="footer-bar">
    <div class="footer-bar-inner">
      <span>S.F.H BOOKS — Thoughtful reading for everyday living</span>
      <span><a href="/">Home</a> · <a href="/links/">All Links</a></span>
    </div>
  </footer>

  <div class="mobile-sticky-buy">
    <a style="background:#14191D;${amazonUrl ? '' : 'opacity:0.65;'}" href="${escapeHtml(amazonUrl || '#')}" ${amazonUrl ? 'target="_blank" rel="noopener"' : 'onclick="return false;"'}>Amazon · $${escapeHtml(String(project.price || '12.99'))}</a>
    <a style="background:#18343B;${appleUrl ? '' : 'opacity:0.65;'}" href="${escapeHtml(appleUrl || '#')}" ${appleUrl ? 'target="_blank" rel="noopener"' : 'onclick="return false;"'}>Apple</a>
    <a style="background:#0D5C63;${googleUrl ? '' : 'opacity:0.65;'}" href="${escapeHtml(googleUrl || '#')}" ${googleUrl ? 'target="_blank" rel="noopener"' : 'onclick="return false;"'}>Google</a>
  </div>

  <script>
    function swapPreview(btn, src) {
      const img = document.getElementById('mainCoverImg');
      if (img) img.src = src;
      document.querySelectorAll('.thumb-btn').forEach(b => b.classList.remove('active'));
      if (btn) btn.classList.add('active');
    }
    function trackClick(projectId, platform) {
      try {
        const payload = JSON.stringify({ platform: platform, timestamp: Date.now() });
        if (navigator.sendBeacon) navigator.sendBeacon('/api/smartlink/' + projectId + '/click', new Blob([payload], { type: 'application/json' }));
      } catch (_) {}
    }
    (async function hydrateFromCatalog() {
      try {
        const res = await fetch('/catalog.json');
        if (!res.ok) return;
        const cat = await res.json();
        const currentId = '${escapeHtml(project.id)}';
        let currentBook = null;
        let currentSeries = null;
        for (const s of (cat.series || [])) {
          for (const b of (s.books || [])) {
            if (b.id === currentId || (b.editions || []).some(e => e.id === currentId)) {
              currentBook = b;
              currentSeries = s;
              break;
            }
          }
          if (currentBook) break;
        }
        if (currentBook && (currentBook.editions || []).length > 0) {
          const pills = document.getElementById('langPills');
          pills.innerHTML = currentBook.editions.map(e => {
            const isCur = e.id === currentId;
            return '<a class="l-pill' + (isCur ? ' active' : '') + '" href="' + e.landingUrl + '">' + e.langName + (isCur ? ' ✓' : '') + '</a>';
          }).join('');
        }
        if (currentSeries && (currentSeries.books || []).length > 1) {
          document.getElementById('seriesMoreSection').style.display = 'block';
          document.getElementById('seriesMoreSubtitle').textContent = currentSeries.title;
          document.getElementById('seriesMoreGrid').innerHTML = currentSeries.books.slice(0, 4).map(b => {
            const isCur = b.id === (currentBook && currentBook.id);
            const url = (b.editions && b.editions[0] && b.editions[0].landingUrl) || ('/' + b.id + '/');
            return '<a class="more-card' + (isCur ? ' current' : '') + '" href="' + url + '">' +
              (isCur ? '<span class="here-badge">You are here</span>' : '') +
              '<img src="' + b.coverImg + '" alt="' + b.title.replace(/"/g, '&quot;') + '" />' +
              '<div class="m-num">Book ' + b.index + '</div>' +
              '<div class="m-title">' + b.title + '</div>' +
              '<div class="m-price">' + b.fromPrice + '</div>' +
            '</a>';
          }).join('');
        }
      } catch (_) {}
    })();
  </script>
</body>
</html>`;
  }

  /**
   * Generates a 100% self-contained standalone HTML bundle file on disk
   */
  async exportStandaloneBundle(project, outputDir, options = {}) {
    await fs.mkdir(outputDir, { recursive: true });
    const html = await this.generateLandingHtml(project, '', { ...options, isStandalone: true });
    const cleanTitle = (project.title || 'SmartLink').replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetFile = path.join(outputDir, `${cleanTitle}_SmartLink.html`);
    await fs.writeFile(targetFile, html, 'utf8');
    return targetFile;
  }
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export default new SmartLinkService();

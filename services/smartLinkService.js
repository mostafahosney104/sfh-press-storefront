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
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>${escapeHtml(title)} - ${escapeHtml(author)} | Available on Amazon, Apple & Google Play</title>
  <meta name="description" content="${escapeHtml(cleanDesc)}">
  <link rel="canonical" href="${canonicalUrl}">
  
  <meta property="og:title" content="${escapeHtml(title)} - ${escapeHtml(author)}">
  <meta property="og:description" content="${escapeHtml(cleanDesc)}">
  <meta property="og:image" content="${escapeHtml(publicCoverUrl)}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:type" content="book">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(cleanDesc)}">
  <meta name="twitter:image" content="${escapeHtml(publicCoverUrl)}">

  <!-- Schema.org Rich Snippets for Google Search & Books -->
  <script type="application/ld+json">
${JSON.stringify(bookSchema, null, 2)}
  </script>

  <!-- Typography -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Cairo:wght@400;600;700;800&family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500&display=swap" rel="stylesheet">

  <style>
    :root {
      --bg-page: #FAF6EF;
      --text-main: #1C1917;
      --text-muted: #6B6259;
      --card-bg: #ffffff;
      --border-color: #E7DCCB;
      --accent: #B87333;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    
    body {
      font-family: ${isArabic ? "'Cairo', system-ui, sans-serif" : "'Inter', system-ui, -apple-system, sans-serif"};
      background-color: var(--bg-page);
      color: var(--text-main);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      position: relative;
      overflow-x: hidden;
      line-height: 1.5;
    }

    /* Ambient Books2Read-style soft blurred cover glow */
    .ambient-header-bg {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 520px;
      overflow: hidden;
      z-index: 0;
      pointer-events: none;
    }

    .ambient-cover-blur {
      position: absolute;
      top: -50px;
      left: -20%;
      width: 140%;
      height: 125%;
      background-image: url('${escapeHtml(coverSrc)}');
      background-position: center;
      background-size: cover;
      filter: blur(85px) saturate(1.45);
      opacity: 0.32;
      transform: scale(1.15);
    }

    .ambient-gradient-overlay {
      position: absolute;
      inset: 0;
      background: linear-gradient(180deg, rgba(250, 246, 239, 0.15) 0%, rgba(250, 246, 239, 0.92) 75%, var(--bg-page) 100%);
    }

    /* Main Container */
    .page-wrapper {
      position: relative;
      z-index: 1;
      width: 100%;
      max-width: 1060px;
      padding: 30px 20px 60px 20px;
      display: flex;
      flex-direction: column;
      align-items: center;
    }

    /* Header Nav Brand */
    .brand-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      margin-bottom: 30px;
      padding-bottom: 14px;
      border-bottom: 1px solid rgba(231, 220, 203, 0.8);
    }

    .brand-left-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 700;
      color: #B87333;
      background: #F6EBDD;
      border: 1px solid #E3CBA8;
      padding: 4px 12px;
      border-radius: 20px;
    }

    .lang-top-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 700;
      color: #1C1917;
      background: #ffffff;
      border: 1.5px solid #D8CBB6;
      padding: 4px 12px;
      border-radius: 20px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
    }

    .verified-imprint {
      font-size: 12px;
      color: var(--text-muted);
      font-weight: 600;
    }

    /* Book Hero Showcase Section */
    .hero-section {
      width: 100%;
      display: flex;
      flex-direction: row;
      align-items: center;
      justify-content: center;
      gap: 48px;
      margin-bottom: 40px;
    }

    @media (max-width: 860px) {
      .hero-section {
        flex-direction: column;
        text-align: center;
        gap: 32px;
      }
    }

    /* 3D Realistic Floating Book Mockup (320px x 480px) */
    .book-showcase-column {
      display: flex;
      flex-direction: column;
      align-items: center;
      flex-shrink: 0;
    }

    .book-stage {
      perspective: 1400px;
      cursor: pointer;
      position: relative;
      margin-bottom: 22px;
    }

    .book-card {
      width: 320px;
      height: 480px;
      position: relative;
      transform-style: preserve-3d;
      border-radius: 4px 16px 16px 4px;
      animation: bookFloat 4.8s ease-in-out infinite;
      box-shadow: -22px 28px 50px rgba(0, 0, 0, 0.32), 0 10px 22px rgba(0, 0, 0, 0.08);
      transition: transform 0.4s ease;
    }

    @keyframes bookFloat {
      0%, 100% {
        transform: rotateY(-15deg) rotateX(3deg) translateY(0px);
        box-shadow: -22px 28px 50px rgba(0, 0, 0, 0.32), 0 10px 22px rgba(0,0,0,0.08);
      }
      50% {
        transform: rotateY(-10deg) rotateX(1deg) translateY(-12px);
        box-shadow: -18px 40px 65px rgba(0, 0, 0, 0.4), 0 20px 32px rgba(0,0,0,0.12);
      }
    }

    @media (max-width: 480px) {
      .book-card {
        width: 240px;
        height: 360px;
      }
    }

    .book-cover {
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 4px 16px 16px 4px;
      display: block;
    }

    .book-card::before {
      content: '';
      position: absolute;
      left: 0;
      top: 0;
      width: 22px;
      height: 100%;
      background: linear-gradient(90deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 25%, rgba(0,0,0,0.55) 100%);
      border-radius: 4px 0 0 4px;
      pointer-events: none;
    }

    .book-card::after {
      content: '';
      position: absolute;
      right: 0;
      top: 0;
      width: 6px;
      height: 100%;
      background: linear-gradient(90deg, rgba(255,255,255,0.4), rgba(255,255,255,0.05));
      border-radius: 0 16px 16px 0;
      pointer-events: none;
    }

    /* Interactive "Look Inside" Button */
    .btn-look-inside {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #ffffff;
      color: #1C1917;
      border: 1.5px solid #D8CBB6;
      padding: 11px 22px;
      border-radius: 28px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 15px rgba(0,0,0,0.06);
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
    }

    .btn-look-inside:hover {
      background: #F3EDE2;
      border-color: #A89B8C;
      transform: translateY(-2px);
      box-shadow: 0 8px 22px rgba(0,0,0,0.12);
    }

    .look-badge {
      background: #fef3c7;
      color: #b45309;
      font-size: 11px;
      padding: 3px 9px;
      border-radius: 12px;
      font-weight: 800;
    }

    /* COMPACT Details Column (440px max width) */
    .book-details-column {
      flex: 1;
      max-width: 440px;
    }

    .book-title {
      font-size: 26px;
      font-weight: 800;
      line-height: 1.25;
      color: #1C1917;
      margin-bottom: 6px;
      letter-spacing: -0.02em;
    }

    .book-subtitle {
      font-size: 13.5px;
      color: var(--text-muted);
      line-height: 1.45;
      margin-bottom: 10px;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .book-author-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 18px;
      flex-wrap: wrap;
    }

    .book-author {
      font-size: 14px;
      font-weight: 700;
      color: #44403C;
    }

    .author-name-highlight {
      color: #B87333;
    }

    .lang-badge-inline {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      font-weight: 700;
      background: #F6EBDD;
      color: #96592A;
      border: 1px solid #E3CBA8;
      padding: 2px 10px;
      border-radius: 12px;
    }

    /* FLOATING STORES CARDS (Large 56px Branded Icons) */
    .stores-card {
      background: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 18px;
      padding: 18px;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08);
    }

    .stores-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      padding-bottom: 10px;
      border-bottom: 1px solid #F3EDE2;
    }

    .stores-header-title {
      font-size: 13px;
      font-weight: 800;
      color: #292524;
      display: flex;
      align-items: center;
      gap: 6px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .stores-format-tag {
      font-size: 11px;
      font-weight: 600;
      color: #6B6259;
      background: #F3EDE2;
      padding: 2px 8px;
      border-radius: 10px;
    }

    .stores-floating-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .store-floating-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #ffffff;
      border: 1.5px solid #E7DCCB;
      border-radius: 16px;
      padding: 14px 18px;
      text-decoration: none;
      color: #1C1917;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0,0,0,0.04);
      position: relative;
    }

    .store-floating-card:hover {
      transform: translateY(-4px);
    }

    .store-floating-card.amazon-card:hover {
      border-color: #ff9900;
      box-shadow: 0 12px 28px rgba(255, 153, 0, 0.22);
    }

    .store-floating-card.apple-card:hover {
      border-color: #ff5e3a;
      box-shadow: 0 12px 28px rgba(255, 94, 58, 0.22);
    }

    .store-floating-card.google-card:hover {
      border-color: #4285f4;
      box-shadow: 0 12px 28px rgba(66, 133, 244, 0.22);
    }

    .store-card-left {
      display: flex;
      align-items: center;
      gap: 16px;
      text-align: ${isArabic ? 'right' : 'left'};
    }

    .store-icon-56 {
      width: 56px;
      height: 56px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 4px 12px rgba(0,0,0,0.08);
    }

    .store-info-text {
      display: flex;
      flex-direction: column;
    }

    .store-type-badge {
      font-size: 10.5px;
      font-weight: 700;
      color: #6B6259;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .store-headline {
      font-size: 16px;
      font-weight: 800;
      color: #1C1917;
      margin: 1px 0;
    }

    .store-subheadline {
      font-size: 11.5px;
      color: #A89B8C;
    }

    .store-action-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #FAF6EF;
      border: 1.5px solid #D8CBB6;
      color: #1C1917;
      font-size: 13px;
      font-weight: 700;
      padding: 8px 16px;
      border-radius: 20px;
      transition: all 0.2s ease;
      white-space: nowrap;
    }

    .store-floating-card.amazon-card:hover .store-action-pill {
      background: #ff9900;
      border-color: #ff9900;
      color: #ffffff;
    }

    .store-floating-card.apple-card:hover .store-action-pill {
      background: linear-gradient(135deg, #ff9500, #ff5e3a);
      border-color: #ff5e3a;
      color: #ffffff;
    }

    .store-floating-card.google-card:hover .store-action-pill {
      background: #4285f4;
      border-color: #4285f4;
      color: #ffffff;
    }

    /* ============================================================ */
    /* COMPLETE SERIES SHOWCASE SECTION (OTHER BOOKS IN SERIES)    */
    /* ============================================================ */
    .series-section {
      width: 100%;
      margin-top: 20px;
      background: var(--card-bg);
      border: 1px solid var(--border-color);
      border-radius: 20px;
      padding: 24px 28px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.05);
    }

    .series-header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 20px;
      padding-bottom: 12px;
      border-bottom: 1px solid #F3EDE2;
    }

    .series-header-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .series-tag-badge {
      font-size: 11px;
      font-weight: 800;
      background: #fef3c7;
      color: #b45309;
      padding: 3px 10px;
      border-radius: 12px;
      text-transform: uppercase;
    }

    .series-main-title {
      font-size: 18px;
      font-weight: 800;
      color: #1C1917;
    }

    .series-count-pill {
      font-size: 12px;
      font-weight: 700;
      color: #6B6259;
      background: #F3EDE2;
      padding: 4px 12px;
      border-radius: 14px;
    }

    .series-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
      gap: 20px;
    }

    @media (max-width: 600px) {
      .series-grid {
        grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
        gap: 14px;
      }
    }

    .series-item-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      background: #ffffff;
      border: 1.5px solid #E7DCCB;
      border-radius: 14px;
      padding: 14px 12px;
      text-decoration: none;
      color: #1C1917;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      cursor: pointer;
    }

    .series-item-card:hover {
      transform: translateY(-5px);
      border-color: #B87333;
      box-shadow: 0 12px 25px rgba(37, 99, 235, 0.15);
    }

    .series-mini-stage {
      perspective: 800px;
      margin-bottom: 10px;
    }

    .series-mini-cover {
      width: 110px;
      height: 165px;
      object-fit: cover;
      border-radius: 3px 8px 8px 3px;
      box-shadow: -6px 8px 16px rgba(0,0,0,0.22);
      transition: transform 0.3s ease;
    }

    .series-item-card:hover .series-mini-cover {
      transform: rotateY(-8deg) scale(1.04);
    }

    .series-item-index {
      font-size: 10px;
      font-weight: 800;
      color: #B87333;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: 2px;
    }

    .series-item-title {
      font-size: 13px;
      font-weight: 700;
      color: #1C1917;
      line-height: 1.35;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      margin-bottom: 8px;
    }

    .series-view-btn {
      font-size: 11.5px;
      font-weight: 700;
      color: #B87333;
      background: #F6EBDD;
      padding: 3px 10px;
      border-radius: 10px;
    }

    /* Footer */
    .smartlink-footer {
      margin-top: 36px;
      text-align: center;
      font-size: 12px;
      color: #A89B8C;
      letter-spacing: 0.02em;
    }

    /* ============================================================ */
    /* LIGHT FLOATING LUXURY MODAL WITH 6-LEAF (12-PAGE) 3D ENGINE  */
    /* ============================================================ */
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.72);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.3s ease;
    }

    .modal-overlay.active {
      opacity: 1;
      pointer-events: auto;
    }

    /* Light Theme Luxury Floating Popup Container (Compact & Fully Visible on Mobile) */
    .flipbook-container {
      width: 100%;
      max-width: 440px;
      height: 78vh;
      max-height: 660px;
      background: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.3);
      border-radius: 20px;
      box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45), 0 10px 25px rgba(0, 0, 0, 0.2);
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
      perspective: 1800px;
      margin: auto;
      transform: scale(0.96);
      transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .modal-overlay.active .flipbook-container {
      transform: scale(1);
    }

    @media (max-width: 600px) {
      .modal-overlay {
        padding: 12px;
      }
      .flipbook-container {
        width: 100%;
        max-width: 385px;
        height: 75vh;
        max-height: 590px;
        border-radius: 18px;
      }
    }

    /* Top Bar: Ultra Minimal, Clean, Uncluttered */
    .ereader-top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 16px;
      border-bottom: 1px solid #F3EDE2;
      background: #ffffff;
      z-index: 100;
      color: #1C1917;
      flex-shrink: 0;
    }

    .ereader-header-title {
      font-size: 13.5px;
      font-weight: 800;
      color: #292524;
      display: flex;
      align-items: center;
      gap: 8px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }

    .ereader-book-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }

    .modal-badge-chip {
      font-size: 11px;
      font-weight: 700;
      background: #F6EBDD;
      color: #96592A;
      padding: 3px 8px;
      border-radius: 10px;
      border: 1px solid #E3CBA8;
      flex-shrink: 0;
    }

    .btn-ereader-close {
      background: #F3EDE2;
      border: 1px solid #E7DCCB;
      color: #6B6259;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      cursor: pointer;
      font-size: 14px;
      font-weight: 800;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
      flex-shrink: 0;
      margin-left: 8px;
    }
    .btn-ereader-close:hover {
      background: #fee2e2;
      color: #ef4444;
      border-color: #fca5a5;
      transform: scale(1.08);
    }

    /* 3D Page Curl Stage */
    .ereader-page-stage {
      flex: 1;
      position: relative;
      width: 100%;
      height: 100%;
      background: #faf8f5;
      perspective: 1800px;
      transform-style: preserve-3d;
      overflow: hidden;
    }

    /* Tap zones for intuitive page turning */
    .ereader-tap-left {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      width: 25%;
      z-index: 15;
      cursor: pointer;
    }
    .ereader-tap-right {
      position: absolute;
      top: 0;
      bottom: 0;
      right: 0;
      width: 25%;
      z-index: 15;
      cursor: pointer;
    }

    /* Individual E-Reader Single Pages */
    .ereader-page {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      background: #fcfbf9;
      display: flex;
      flex-direction: column;
      transform-origin: left center;
      transform-style: preserve-3d;
      user-select: none;
      visibility: hidden;
      opacity: 0;
      z-index: 1;
      overflow: hidden;
    }

    /* Natural book spine shadow overlay */
    .ereader-page::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: linear-gradient(to right, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.02) 4%, rgba(0,0,0,0) 10%, rgba(0,0,0,0) 92%, rgba(0,0,0,0.04) 100%);
      z-index: 12;
    }

    .ereader-page.active {
      visibility: visible;
      opacity: 1;
      z-index: 10;
      transform: rotateY(0deg);
    }

    /* Apple Books Authentic 3D Page Curl */
    .ereader-page.peeling-out {
      visibility: visible;
      opacity: 1;
      z-index: 20;
      animation: applePageCurlOut 0.65s cubic-bezier(0.25, 1, 0.35, 1) forwards;
      transform-origin: left center;
    }

    .ereader-page.peeling-in {
      visibility: visible;
      opacity: 1;
      z-index: 20;
      animation: applePageCurlIn 0.65s cubic-bezier(0.25, 1, 0.35, 1) forwards;
      transform-origin: left center;
    }

    @keyframes applePageCurlOut {
      0% {
        transform: rotateY(0deg) skewY(0deg);
        box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
      }
      35% {
        transform: rotateY(-35deg) skewY(-3deg) scale(0.98);
        box-shadow: -18px 12px 35px rgba(0, 0, 0, 0.28);
      }
      70% {
        transform: rotateY(-85deg) skewY(-5deg) scale(0.96);
        box-shadow: -28px 18px 50px rgba(0, 0, 0, 0.38);
      }
      100% {
        transform: rotateY(-135deg) skewY(-7deg) scale(0.94);
        opacity: 0;
        box-shadow: -40px 22px 65px rgba(0, 0, 0, 0.45);
      }
    }

    @keyframes applePageCurlIn {
      0% {
        transform: rotateY(-135deg) skewY(-7deg) scale(0.94);
        opacity: 0;
        box-shadow: -40px 22px 65px rgba(0, 0, 0, 0.45);
      }
      35% {
        transform: rotateY(-85deg) skewY(-5deg) scale(0.96);
        opacity: 1;
        box-shadow: -28px 18px 50px rgba(0, 0, 0, 0.38);
      }
      70% {
        transform: rotateY(-35deg) skewY(-3deg) scale(0.98);
        box-shadow: -18px 12px 35px rgba(0, 0, 0, 0.28);
      }
      100% {
        transform: rotateY(0deg) skewY(0deg) scale(1);
        opacity: 1;
        box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05);
      }
    }

    /* Cylindrical specular highlight when page bends */
    .ereader-page.peeling-out::before {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(to right, transparent 55%, rgba(255,255,255,0.85) 75%, rgba(0,0,0,0.2) 90%, rgba(0,0,0,0.45) 100%);
      pointer-events: none;
      z-index: 25;
      animation: curlLightSweep 0.65s ease-in-out forwards;
    }
    @keyframes curlLightSweep {
      0% { opacity: 0; }
      40% { opacity: 0.95; }
      100% { opacity: 0.1; }
    }

    /* Page Content Inner Container */
    .page-content-wrapper {
      padding: 18px 16px 20px;
      height: 100%;
      overflow-y: auto;
      box-sizing: border-box;
      -webkit-overflow-scrolling: touch;
      position: relative;
      z-index: 13;
    }

    /* Bottom E-Reader Controls Bar */
    .ereader-bottom-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #ffffff;
      border-top: 1px solid #F3EDE2;
      z-index: 100;
      flex-shrink: 0;
    }
      background: #ffffff;
      border-top: 1px solid #F3EDE2;
      z-index: 100;
    }
    .btn-ereader-arrow {
      background: #FAF6EF;
      border: 1px solid #E7DCCB;
      font-size: 14px;
      color: #44403C;
      cursor: pointer;
      padding: 7px 12px;
      border-radius: 8px;
      transition: all 0.2s;
      letter-spacing: -1px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .btn-ereader-arrow:hover {
      background: #F6EBDD;
      color: #B87333;
      border-color: #E3CBA8;
    }
    .btn-ereader-arrow:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
    .ereader-progress-container {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 5px;
    }
    .ereader-scrubber {
      width: 100%;
      height: 5px;
      -webkit-appearance: none;
      background: #E7DCCB;
      border-radius: 999px;
      outline: none;
    }
    .ereader-scrubber::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #B87333;
      cursor: pointer;
      box-shadow: 0 1px 4px rgba(37,99,235,0.3);
    }
    .ereader-counter-text {
      font-size: 12px;
      font-weight: 700;
      color: #6B6259;
      letter-spacing: 0.5px;
    }

    /* Typography inside pages */
    .page-top-num {
      font-size: 11px;
      font-weight: 700;
      color: #A89B8C;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-bottom: 8px;
    }

    .sample-page-inner {
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }

    .sample-page-inner.title-page { text-align: center; align-items: center; }
    .ornament { color: #d97706; font-size: 16px; margin-bottom: 10px; letter-spacing: 4px; }
    .sample-title { font-family: 'Fraunces', serif; font-size: 24px; font-weight: 700; color: #1C1917; margin-bottom: 6px; line-height: 1.25; }
    .sample-subtitle { font-size: 13px; color: #6B6259; margin-bottom: 16px; }
    .divider-line { width: 50px; height: 2px; background: #D8CBB6; margin-bottom: 14px; }
    .sample-author { font-size: 13.5px; color: #44403C; margin-bottom: 16px; }
    .sample-badge-edition { font-size: 11.5px; background: #F6EBDD; color: #B87333; padding: 4px 14px; border-radius: 14px; font-weight: 700; }

    .toc-page { text-align: ${isArabic ? 'right' : 'left'}; }
    .sample-chapter-heading { font-family: 'Fraunces', serif; font-size: 18px; font-weight: 700; color: #1C1917; margin-bottom: 12px; }
    .toc-list { display: flex; flex-direction: column; gap: 7px; margin-bottom: 14px; }
    .toc-item { display: flex; align-items: baseline; justify-content: space-between; font-size: 12px; color: #44403C; }
    .toc-num { font-weight: 800; color: #B87333; margin-right: 6px; }
    .toc-dots { flex: 1; border-bottom: 1px dotted #D8CBB6; margin: 0 6px; }
    .toc-footer { font-size: 11px; color: #A89B8C; font-style: italic; }

    .chapter-number-label { font-size: 10.5px; font-weight: 800; color: #b45309; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 4px; }
    .sample-body-text { font-size: 12.5px; line-height: 1.65; color: #44403C; margin-bottom: 10px; text-align: justify; }
    .sample-body-text.drop-cap::first-letter {
      float: ${isArabic ? 'right' : 'left'};
      font-family: 'Fraunces', serif;
      font-size: 40px;
      line-height: 34px;
      padding-top: 4px;
      padding-right: ${isArabic ? '0' : '8px'};
      padding-left: ${isArabic ? '8px' : '0'};
      color: #B87333;
      font-weight: 700;
    }

    .highlight-callout {
      background: #FAF6EF;
      border: 1px solid #E7DCCB;
      border-left: 4px solid #B87333;
      padding: 10px 12px;
      border-radius: 6px;
      font-size: 11.5px;
      color: #292524;
      margin: 8px 0;
      display: flex;
      gap: 8px;
    }

    .highlight-callout.warning-box {
      border-left-color: #f59e0b;
      background: #fffbeb;
    }

    .illustration-frame {
      width: 100%;
      max-height: 48vh;
      background: #ffffff;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8px;
      margin: 10px 0;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.06);
      border: 1px solid #F3EDE2;
      box-sizing: border-box;
      overflow: hidden;
    }

    .sample-img {
      max-width: 100%;
      max-height: 44vh;
      width: auto;
      height: auto;
      object-fit: contain !important;
      border-radius: 8px;
      display: block;
      margin: 0 auto;
    }
    .illustration-caption { font-size: 11.5px; color: #6B6259; font-style: italic; text-align: center; margin-top: 6px; }

    .sample-mini-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
      margin-top: 6px;
    }

    .sample-mini-table th {
      background: #F3EDE2;
      color: #292524;
      font-weight: 700;
      padding: 6px 8px;
      border: 1px solid #E7DCCB;
      text-align: ${isArabic ? 'right' : 'left'};
    }

    .sample-mini-table td {
      padding: 6px 8px;
      border: 1px solid #E7DCCB;
      color: #44403C;
    }

    .routine-cards { display: flex; flex-direction: column; gap: 8px; }
    .routine-card { background: #FAF6EF; border: 1px solid #E7DCCB; border-radius: 6px; padding: 8px 10px; font-size: 11.5px; }
    .routine-tag { font-size: 10px; font-weight: 800; color: #B87333; text-transform: uppercase; margin-bottom: 2px; display: block; }

    .sample-check-list { list-style: none; display: flex; flex-direction: column; gap: 10px; font-size: 12px; color: #44403C; }
    .sample-check-list li { display: flex; align-items: flex-start; gap: 8px; }
    .sample-check-list li span { color: #10b981; font-weight: 800; }

    .cta-page { text-align: center; align-items: center; }
    .cta-badge { font-size: 11.5px; font-weight: 700; color: #b45309; margin-bottom: 8px; }
    .cta-buy-btn {
      background: linear-gradient(135deg, #B87333, #96592A);
      color: #ffffff;
      border: none;
      padding: 12px 28px;
      border-radius: 30px;
      font-size: 13.5px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 8px 20px rgba(37, 99, 235, 0.35);
      transition: transform 0.2s ease;
    }
    .cta-buy-btn:hover { transform: scale(1.04); }

    /* Bottom Flip Controls */
    .flip-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 18px;
    }

    .flip-btn {
      background: #ffffff;
      border: 1.5px solid #D8CBB6;
      color: #1C1917;
      padding: 9px 20px;
      border-radius: 20px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 2px 6px rgba(0,0,0,0.04);
      transition: all 0.2s;
    }

    .flip-btn:hover:not(:disabled) { background: #F3EDE2; border-color: #A89B8C; }
    .flip-btn:disabled { opacity: 0.35; cursor: not-allowed; }

    .page-indicator { font-size: 13px; color: #475569; font-weight: 700; }

    /* V2 luxury book page (mockup-matched) */
    .page-wrapper { max-width: 1180px; padding: 40px 28px 80px; }
    .hero-section { gap: 72px; margin-bottom: 64px; align-items: flex-start; padding-top: 24px; }
    .book-card { width: 360px; height: 540px; }
    .book-details-column { max-width: 560px; padding-top: 12px; }
    .book-title { font-family: 'Fraunces', Georgia, serif; font-size: 44px; font-weight: 600; line-height: 1.12; margin-bottom: 14px; }
    .book-subtitle { font-size: 16.5px; line-height: 1.65; -webkit-line-clamp: 4; margin-bottom: 18px; }
    .book-author { font-size: 15.5px; }
    .stores-card { border-radius: 24px; padding: 26px; box-shadow: 0 24px 50px rgba(28,25,23,.10); }
    .series-main-title { font-family: 'Fraunces', Georgia, serif; font-size: 30px; font-weight: 600; }
    @media (max-width: 860px) { .book-title { font-size: 32px; } .book-card { width: 280px; height: 420px; } .hero-section { gap: 36px; } }
  </style>
</head>
<body>

  <!-- Ambient Blurred Cover Aura -->
  <div class="ambient-header-bg">
    <div class="ambient-cover-blur"></div>
    <div class="ambient-gradient-overlay"></div>
  </div>

  <div class="page-wrapper">
    <!-- Top Brand Imprint Bar -->
    <header class="brand-bar">
      <div class="brand-left-group">
        <div class="brand-badge">
          <span>✨</span>
          <span>${isArabic ? 'طبعة موثقة للمؤلف' : 'Verified Author Edition'}</span>
        </div>
        <div class="lang-top-pill">
          <span>${langBadge.flag}</span>
          <span>${escapeHtml(langBadge.name)}</span>
        </div>
      </div>
      <div class="verified-imprint">
        ${isArabic ? 'الرابط المجمع للمتاجر الرسمية' : 'Official Multi-Platform Smart Link'}
      </div>
    </header>

    <!-- Hero Section: Floating 320x480px 3D Book + Floating Store Badges -->
    <section class="hero-section">
      <!-- Left Column: Enlarged 3D Book & "Look Inside" Trigger -->
      <div class="book-showcase-column">
        <div class="book-stage" onclick="openLookInsideModal()">
          <div class="book-card" id="main-book-card">
            <img class="book-cover" src="${escapeHtml(coverSrc)}" alt="${escapeHtml(title)}">
          </div>
        </div>

        <!-- Prominent Look Inside Button (12 Pages) -->
        <button type="button" class="btn-look-inside" onclick="openLookInsideModal()" title="انقر لتصفح 12 صفحة حصرية بتقليب 3D حقيقي">
          <span>📖</span>
          <span>${isArabic ? 'تصفح عينة مجانية (Look Inside)' : 'Read Sample Preview'}</span>
          <span class="look-badge">${isArabic ? '✨ 12 صفحة' : '12 Pages'}</span>
        </button>
      </div>

      <!-- Right Column: Compact Details & Large Floating Store Cards -->
      <div class="book-details-column">
        <h1 class="book-title">${escapeHtml(title)}</h1>
        ${subtitle ? `<p class="book-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        
        <div class="book-author-row">
          <div class="book-author">
            ${isArabic ? 'تأليف:' : 'By'} <span class="author-name-highlight">${escapeHtml(author)}</span>
          </div>
          <div class="lang-badge-inline">
            <span>${langBadge.flag}</span>
            <span>${escapeHtml(langBadge.name)}</span>
          </div>
        </div>

        <!-- Floating Stores Cards Container -->
        <div class="stores-card">
          <div class="stores-header-row">
            <span class="stores-header-title">
              <span>🛒</span>
              <span>${isArabic ? 'منصات الشراء الرسمية:' : 'Official Bookstores:'}</span>
            </span>
            <span class="stores-format-tag">${isArabic ? 'ورقي + إلكتروني' : 'Print & Ebook'}</span>
          </div>

          <div class="stores-floating-list">
            ${amazonUrl ? `
            <a class="store-floating-card amazon-card" href="${escapeHtml(amazonUrl)}" target="_blank" rel="noopener" onclick="trackClick('${project.id}', 'amazon')">
              <div class="store-card-left">
                <div class="store-icon-56">
                  <svg viewBox="0 0 100 100" width="56" height="56">
                    <rect width="100" height="100" rx="16" fill="#ffffff" stroke="#E7DCCB" stroke-width="2"/>
                    <text x="50" y="52" font-family="'Inter', system-ui, sans-serif" font-size="22" font-weight="800" fill="#232f3e" text-anchor="middle" letter-spacing="-0.5">kindle</text>
                    <path d="M 28 66 Q 50 78 72 66" fill="none" stroke="#ff9900" stroke-width="4.5" stroke-linecap="round"/>
                    <polygon points="73,63 77,69 69,69" fill="#ff9900" transform="rotate(15 73 66)"/>
                  </svg>
                </div>
                <div class="store-info-text">
                  <span class="store-type-badge">${isArabic ? 'غلاف ورقي وكيندل' : 'Paperback & Kindle'}</span>
                  <div class="store-headline">Amazon Marketplace</div>
                  <span class="store-subheadline">${isArabic ? 'شراء مباشر مع شحن دولي' : '1-Click Direct Delivery'}</span>
                </div>
              </div>
              <div class="store-action-pill">
                <span>${isArabic ? 'شراء الآن' : 'Buy Now'}</span>
                <span>↗</span>
              </div>
            </a>` : ''}

            ${appleUrl ? `
            <a class="store-floating-card apple-card" href="${escapeHtml(appleUrl)}" target="_blank" rel="noopener" onclick="trackClick('${project.id}', 'apple')">
              <div class="store-card-left">
                <div class="store-icon-56">
                  <svg viewBox="0 0 100 100" width="56" height="56">
                    <defs>
                      <linearGradient id="appleGrad56" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="#ff9500"/>
                        <stop offset="100%" stop-color="#ff5e3a"/>
                      </linearGradient>
                    </defs>
                    <rect width="100" height="100" rx="16" fill="url(#appleGrad56)"/>
                    <path d="M 50 36 C 42 30 32 30 24 33 C 22.5 33.5 22 35 22 36.5 L 22 68 C 22 69 23 70 24 69.5 C 31 67 40 67 48 72 C 49 72.5 51 72.5 52 72 C 60 67 69 67 76 69.5 C 77 70 78 69 78 68 L 78 36.5 C 78 35 77.5 33.5 76 33 C 68 30 58 30 50 36 Z M 48 66 C 41 62 33 62 26 64 L 26 38 C 32 36 40 36 48 40 Z M 74 64 C 67 62 59 62 52 66 L 52 40 C 60 36 68 36 74 38 Z" fill="#ffffff"/>
                  </svg>
                </div>
                <div class="store-info-text">
                  <span class="store-type-badge">${isArabic ? 'نسخة إلكترونية EPUB' : 'EPUB EBook'}</span>
                  <div class="store-headline">Apple Books</div>
                  <span class="store-subheadline">${isArabic ? 'أجهزة أبل و iPad و Mac' : 'iPhone, iPad & Mac'}</span>
                </div>
              </div>
              <div class="store-action-pill">
                <span>${isArabic ? 'قراءة على أبل' : 'Read'}</span>
                <span>↗</span>
              </div>
            </a>` : ''}

            ${googleUrl ? `
            <a class="store-floating-card google-card" href="${escapeHtml(googleUrl)}" target="_blank" rel="noopener" onclick="trackClick('${project.id}', 'google')">
              <div class="store-card-left">
                <div class="store-icon-56">
                  <svg viewBox="0 0 100 100" width="56" height="56">
                    <rect width="100" height="100" rx="16" fill="#ffffff" stroke="#E7DCCB" stroke-width="2"/>
                    <defs>
                      <linearGradient id="gPlayGrad56" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stop-color="#00C3FF"/>
                        <stop offset="100%" stop-color="#0066FF"/>
                      </linearGradient>
                    </defs>
                    <path d="M 28 22 L 72 47 C 74 48.5 74 51.5 72 53 L 28 78 C 25.5 79.5 22 77.5 22 74.5 L 22 25.5 C 22 22.5 25.5 20.5 28 22 Z" fill="url(#gPlayGrad56)"/>
                    <path d="M 45 42 C 41 39 36 39 32 41 L 32 58 C 36 56 41 56 45 59 Z M 57 41 C 53 39 48 39 45 42 L 45 59 C 48 56 53 56 57 58 Z" fill="#ffffff"/>
                  </svg>
                </div>
                <div class="store-info-text">
                  <span class="store-type-badge">${isArabic ? 'أجهزة أندرويد وويب' : 'Android & Web'}</span>
                  <div class="store-headline">Google Play Books</div>
                  <span class="store-subheadline">${isArabic ? 'تطبيق قراءة جوجل وقراءة فورية' : 'Instant Web & App Reader'}</span>
                </div>
              </div>
              <div class="store-action-pill">
                <span>${isArabic ? 'احصل عليه' : 'Get on Play'}</span>
                <span>↗</span>
              </div>
            </a>` : ''}

            ${d2dUrl ? `
            <a class="store-floating-card" href="${escapeHtml(d2dUrl)}" target="_blank" rel="noopener" onclick="trackClick('${project.id}', 'draft2digital')">
              <div class="store-card-left">
                <div class="store-icon-56">
                  <svg viewBox="0 0 100 100" width="56" height="56">
                    <rect width="100" height="100" rx="16" fill="#4f46e5"/>
                    <text x="50" y="62" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="34" fill="#ffffff">D2D</text>
                  </svg>
                </div>
                <div class="store-info-text">
                  <span class="store-type-badge">${isArabic ? 'متاجر عالمية متعددة' : 'Global Retailers'}</span>
                  <div class="store-headline">Draft2Digital</div>
                  <span class="store-subheadline">${isArabic ? 'نسخة إلكترونية ومطبوعة عبر المتاجر العالمية' : 'Kobo, Barnes & Noble & More'}</span>
                </div>
              </div>
              <div class="store-action-pill">
                <span>${isArabic ? 'تصفح المتاجر' : 'Get Book'}</span>
                <span>↗</span>
              </div>
            </a>` : ''}

            ${!amazonUrl && !appleUrl && !googleUrl && !d2dUrl ? `
            <div style="padding: 20px; text-align: center; font-size: 13px; color: var(--text-muted);">
              ${isArabic ? 'جاري تجهيز روابط الشراء من قبل الناشر.' : 'Store links are being configured. Check back soon!'}
            </div>` : ''}
          </div>
        </div>
      </div>
    </section>

    <!-- Official Book Video Preview Section (If Video Exists) -->
    ${options.videoSrc ? `
    <section class="video-showcase-section" style="width: 100%; margin-top: 24px; background: var(--card-bg, #ffffff); border: 1px solid var(--border-color, #E7DCCB); border-radius: 20px; padding: 22px 24px; box-shadow: 0 10px 30px rgba(0,0,0,0.05); text-align: center;">
      <div style="display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 14px;">
        <span style="font-size: 20px;">🎬</span>
        <h3 style="font-size: 16px; font-weight: 800; color: #1C1917; margin: 0;">${isArabic ? 'معاينة الفيديو الترويجي الرسمي' : 'Official Book Video Preview'}</h3>
        <span style="background: #F6EBDD; color: #B87333; font-size: 11px; font-weight: 700; padding: 3px 10px; border-radius: 12px;">HD Video</span>
      </div>
      <div style="max-width: 520px; margin: 0 auto; border-radius: 16px; overflow: hidden; box-shadow: 0 12px 32px rgba(15,23,42,0.12); background: #000;">
        <video controls playsinline preload="metadata" style="width: 100%; display: block;" poster="${escapeHtml(coverSrc)}">
          <source src="${escapeHtml(options.videoSrc)}" type="video/mp4">
          Your browser does not support the video tag.
        </video>
      </div>
    </section>
    ` : ''}

    <!-- Complete Series Showcase Section (If Sibling Books Exist) -->
    ${seriesBooks.length > 0 ? `
    <section class="series-section">
      <div class="series-header-row">
        <div class="series-header-left">
          <span class="series-tag-badge">📚 ${isArabic ? 'سلسلة متكاملة' : 'Complete Series'}</span>
          <h2 class="series-main-title">${escapeHtml(project.seriesTitle || (isArabic ? 'باقي كتب السلسلة' : 'More in this Series'))}</h2>
        </div>
        <span class="series-count-pill">${seriesBooks.length} ${isArabic ? 'كتب أخرى' : 'More Books'}</span>
      </div>

      <div class="series-grid">
        ${seriesBooks.map(b => `
          <a class="series-item-card" href="${escapeHtml(b.smartLinkUrl)}">
            <div class="series-mini-stage">
              <img class="series-mini-cover" src="${escapeHtml(b.coverUrl)}" alt="${escapeHtml(b.title)}">
            </div>
            <span class="series-item-index">Book ${b.seriesIndex || ''}</span>
            <div class="series-item-title">${escapeHtml(b.title)}</div>
            <span class="series-view-btn">${isArabic ? 'عرض الكتاب ↗' : 'View Book ↗'}</span>
          </a>
        `).join('')}
      </div>
    </section>` : ''}

    <!-- Footer Note -->
    <footer class="smartlink-footer">
      ${isArabic 
        ? 'رابط ذكي سحابي مستقل • مباشر للقارئ خالي من الإعلانات وعمولات المنصات الخارجية' 
        : 'Direct Author Smart Link • Verified Global Edition • 100% Free & Fast'}
    </footer>
  </div>

  <!-- E-READER 3D PAGE-CURL MODAL (12 Single Sequential Pages - Apple Books Inspired) -->
  <div class="modal-overlay" id="lookInsideModal" onclick="handleModalBackdropClick(event)">
    <div class="flipbook-container" onclick="event.stopPropagation()">
      
      <!-- Top Navigation Bar: Minimal, Clean, with Close Button -->
      <div class="ereader-top-bar">
        <div class="ereader-header-title">
          <span class="modal-badge-chip">${langBadge.flag} ${escapeHtml(langBadge.name)}</span>
          <span class="ereader-book-name" title="${escapeHtml(title)}">📖 ${escapeHtml(title)}</span>
        </div>
        <button class="btn-ereader-close" onclick="closeLookInsideModal()" title="${isArabic ? 'إغلاق' : 'Close'}">✕</button>
      </div>

      <!-- 3D Page Curl Stage (Single Page View - Fits Screen 100%) -->
      <div class="ereader-page-stage" id="ereaderPageStage">
        <!-- Intuitive Tap Zones for Realistic Page Turning -->
        <div class="ereader-tap-left" onclick="flipPrevPage()" title="${isArabic ? 'السابق' : 'Previous'}"></div>
        <div class="ereader-tap-right" onclick="flipNextPage()" title="${isArabic ? 'التالي' : 'Next'}"></div>

        <!-- 12 Individual Stacked Pages with Authentic 3D Page Curl -->
        <div class="ereader-page active" id="epage-1" data-page="1">
          <div class="page-content-wrapper">
            ${leaves.leaf1.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-2" data-page="2">
          <div class="page-content-wrapper">
            ${leaves.leaf1.backHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-3" data-page="3">
          <div class="page-content-wrapper">
            ${leaves.leaf2.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-4" data-page="4">
          <div class="page-content-wrapper">
            ${leaves.leaf2.backHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-5" data-page="5">
          <div class="page-content-wrapper">
            ${leaves.leaf3.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-6" data-page="6">
          <div class="page-content-wrapper">
            ${leaves.leaf3.backHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-7" data-page="7">
          <div class="page-content-wrapper">
            ${leaves.leaf4.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-8" data-page="8">
          <div class="page-content-wrapper">
            ${leaves.leaf4.backHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-9" data-page="9">
          <div class="page-content-wrapper">
            ${leaves.leaf5.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-10" data-page="10">
          <div class="page-content-wrapper">
            ${leaves.leaf5.backHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-11" data-page="11">
          <div class="page-content-wrapper">
            ${leaves.leaf6.frontHtml}
          </div>
        </div>

        <div class="ereader-page" id="epage-12" data-page="12">
          <div class="page-content-wrapper">
            ${leaves.leaf6.backHtml}
          </div>
        </div>
      </div>

      <!-- Bottom Audio/E-Reader Progress Bar (Matching Target Reference) -->
      <div class="ereader-bottom-bar">
        <button class="btn-ereader-arrow" id="btn-prev-page" onclick="flipPrevPage()" title="${isArabic ? 'السابق' : 'Previous'}">
          ◀◀
        </button>
        <div class="ereader-progress-container">
          <input type="range" id="readerScrubber" min="1" max="12" value="1" oninput="jumpToPage(parseInt(this.value))" class="ereader-scrubber">
          <div class="ereader-counter-text" id="readerCounter">1 / 12</div>
        </div>
        <button class="btn-ereader-arrow" id="btn-next-page" onclick="flipNextPage()" title="${isArabic ? 'التالي' : 'Next'}">
          ▶▶
        </button>
      </div>

    </div>
  </div>

  <script>
    let currentReaderPage = 1;
    const totalReaderPages = 12;

    function updateReaderUI() {
      const btnPrev = document.getElementById('btn-prev-page');
      const btnNext = document.getElementById('btn-next-page');
      const scrubber = document.getElementById('readerScrubber');
      const counter = document.getElementById('readerCounter');

      if (btnPrev) btnPrev.disabled = (currentReaderPage === 1);
      if (btnNext) btnNext.disabled = (currentReaderPage === totalReaderPages);
      if (scrubber) scrubber.value = currentReaderPage;
      if (counter) counter.textContent = currentReaderPage + ' / ' + totalReaderPages;

      // Update page visibility
      for (let i = 1; i <= totalReaderPages; i++) {
        const p = document.getElementById('epage-' + i);
        if (!p) continue;
        if (i === currentReaderPage) {
          p.className = 'ereader-page active';
          p.style.zIndex = 10;
        } else if (i < currentReaderPage) {
          p.className = 'ereader-page';
          p.style.zIndex = i;
        } else {
          p.className = 'ereader-page';
          p.style.zIndex = totalReaderPages - i;
        }
      }
    }

    function flipNextPage() {
      if (currentReaderPage < totalReaderPages) {
        const curEl = document.getElementById('epage-' + currentReaderPage);
        const nextEl = document.getElementById('epage-' + (currentReaderPage + 1));
        
        if (curEl) {
          curEl.className = 'ereader-page peeling-out';
          setTimeout(function() {
            if (curEl.classList.contains('peeling-out')) {
              curEl.className = 'ereader-page';
            }
          }, 650);
        }
        if (nextEl) {
          nextEl.className = 'ereader-page active';
          nextEl.style.zIndex = 10;
        }
        
        currentReaderPage++;
        updateReaderUI();
      }
    }

    function flipPrevPage() {
      if (currentReaderPage > 1) {
        const curEl = document.getElementById('epage-' + currentReaderPage);
        const prevEl = document.getElementById('epage-' + (currentReaderPage - 1));

        if (curEl) {
          curEl.className = 'ereader-page';
        }
        if (prevEl) {
          prevEl.className = 'ereader-page peeling-in';
          prevEl.style.zIndex = 20;
          setTimeout(function() {
            if (prevEl.classList.contains('peeling-in')) {
              prevEl.className = 'ereader-page active';
            }
          }, 650);
        }

        currentReaderPage--;
        updateReaderUI();
      }
    }

    function jumpToPage(targetNum) {
      const num = parseInt(targetNum, 10);
      if (num >= 1 && num <= totalReaderPages) {
        currentReaderPage = num;
        updateReaderUI();
      }
    }

    // Touch Swipe Gestures
    (function initTouchGestures() {
      const stage = document.getElementById('ereaderPageStage');
      if (!stage) return;
      let startX = 0;
      let startY = 0;

      stage.addEventListener('touchstart', function(e) {
        if (e.touches && e.touches[0]) {
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
        }
      }, { passive: true });

      stage.addEventListener('touchend', function(e) {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const diffX = e.changedTouches[0].clientX - startX;
        const diffY = e.changedTouches[0].clientY - startY;
        if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 40) {
          if (diffX < 0) {
            ${isArabic ? 'flipPrevPage()' : 'flipNextPage()'};
          } else {
            ${isArabic ? 'flipNextPage()' : 'flipPrevPage()'};
          }
        }
      }, { passive: true });
    })();

    function openLookInsideModal() {
      const modal = document.getElementById('lookInsideModal');
      currentReaderPage = 1;
      updateReaderUI();
      modal.classList.add('active');
      document.body.style.overflow = 'hidden';
    }

    function closeLookInsideModal() {
      const modal = document.getElementById('lookInsideModal');
      modal.classList.remove('active');
      document.body.style.overflow = '';
    }

    function handleModalBackdropClick(e) {
      if (e.target.id === 'lookInsideModal') {
        closeLookInsideModal();
      }
    }

    function triggerStorePurchase() {
      closeLookInsideModal();
      const firstStore = document.querySelector('.store-floating-card');
      if (firstStore) {
        firstStore.scrollIntoView({ behavior: 'smooth', block: 'center' });
        firstStore.style.borderColor = '#B87333';
        setTimeout(function() { firstStore.style.borderColor = ''; }, 1500);
      }
    }

    document.addEventListener('keydown', function(e) {
      const modal = document.getElementById('lookInsideModal');
      if (!modal.classList.contains('active')) return;
      if (e.key === 'ArrowRight') ${isArabic ? 'flipPrevPage()' : 'flipNextPage()'};
      if (e.key === 'ArrowLeft') ${isArabic ? 'flipNextPage()' : 'flipPrevPage()'};
      if (e.key === 'Escape') closeLookInsideModal();
    });

    if (window.location.hash === '#preview' || window.location.search.includes('preview=1')) {
      setTimeout(openLookInsideModal, 200);
    }

    // Traffic Source Detection & Store Link Tagging
    (function initTrafficSource() {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        let src = urlParams.get('src') || urlParams.get('utm_source') || urlParams.get('ref');
        if (!src) {
          const ref = (document.referrer || '').toLowerCase();
          if (ref.includes('pinterest.')) src = 'pinterest';
          else if (ref.includes('tiktok.')) src = 'tiktok';
          else if (ref.includes('instagram.')) src = 'instagram';
          else if (ref.includes('facebook.') || ref.includes('fb.')) src = 'facebook';
          else if (ref.includes('youtube.')) src = 'youtube';
          else if (ref.includes('twitter.') || ref.includes('x.com')) src = 'twitter';
        }
        if (src) {
          sessionStorage.setItem('book_traffic_src', src.toLowerCase().trim());
        }
        const activeSrc = src || sessionStorage.getItem('book_traffic_src');
        if (activeSrc) {
          // Append ?src= to all outbound store links
          document.querySelectorAll('a[href*="amazon."], a[href*="apple.com"], a[href*="play.google"], a[href*="draft2digital"], .store-floating-card').forEach(function(link) {
            try {
              if (!link.href || link.href.startsWith('#') || link.href.startsWith('javascript:')) return;
              const u = new URL(link.href, window.location.origin);
              if (!u.searchParams.has('src')) {
                u.searchParams.set('src', activeSrc);
                link.href = u.toString();
              }
            } catch (_) {}
          });
        }
      } catch (_) {}
    })();

    function getActiveSource() {
      try {
        const p = new URLSearchParams(window.location.search);
        return p.get('src') || p.get('utm_source') || sessionStorage.getItem('book_traffic_src') || 'direct';
      } catch (_) {
        return 'direct';
      }
    }

    function trackClick(projectId, platform) {
      try {
        const src = getActiveSource();
        const payload = JSON.stringify({ platform: platform, src: src, timestamp: Date.now() });
        if (navigator.sendBeacon) {
          const blob = new Blob([payload], { type: 'application/json' });
          navigator.sendBeacon('/api/smartlink/' + projectId + '/click', blob);
        } else {
          fetch('/api/smartlink/' + projectId + '/click', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true
          }).catch(function(){});
        }
      } catch (_) {}
    }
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

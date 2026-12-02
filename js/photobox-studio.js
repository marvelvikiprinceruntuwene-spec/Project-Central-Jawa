/**
 * Lelana Jateng: Photobox Modern Strip (Life4Cuts Jawa Tengah)
 * 2-Stage workflow: Stage 1 → clean-viewfinder multi-shot | Stage 2 → per-photo attire editor + strip
 * Pure client-side: HTML5 Canvas, MediaPipe Selfie Segmentation, procedural batik/kebaya sprites.
 */
(() => {
  'use strict';

  /* =====================================================================
     1. DATA
     ===================================================================== */
  const BACKGROUNDS = [
    { id: 'lawangsewu', name: 'Lawang Sewu',      loc: 'Semarang',     src: 'assets/bg-lawangsewu.jpg' },
    { id: 'keraton',    name: 'Keraton Solo',      loc: 'Surakarta',    src: 'assets/bg-keraton.jpg'    },
    { id: 'grojogan',  name: 'Grojogan Sewu',     loc: 'Karanganyar',  src: 'assets/bg-grojogan.jpg'   },
    { id: 'karimunjawa',name: 'Karimunjawa',       loc: 'Jepara',       src: 'assets/bg-karimunjawa.jpg'},
    { id: 'dieng',     name: 'Dieng Plateau',     loc: 'Wonosobo',     src: 'assets/bg-dieng.jpg'      },
    { id: 'prambanan', name: 'Candi Prambanan',   loc: 'Klaten',       src: 'assets/bg-prambanan.jpg'  },
    { id: 'borobudur', name: 'Candi Borobudur',   loc: 'Magelang',     src: 'assets/bg-borobudur.jpg'  },
    { id: 'joglo',     name: 'Atelier Jogja',     loc: 'Yogyakarta',   src: 'assets/bg-joglo.jpg'      },
    { id: 'mori',      name: 'Studio Mori',       loc: 'Lelana Jateng',src: 'assets/bg-mori.jpg'       }
  ];

  const ATTIRES = {
    none:   [{ id: 'none', name: 'Pakaian Asli', sub: 'Tanpa ubahan overlay', type: 'none' }],
    pria:   [
      { id: 'parang-rusak', name: 'Batik Parang Rusak', sub: 'Diagonal Wibawa Keraton',    type: 'kemeja' },
      { id: 'kawung',       name: 'Batik Kawung',       sub: 'Geometri Kemurnian',          type: 'kemeja' },
      { id: 'buketan',      name: 'Batik Buketan',      sub: 'Flora Dinamis Pekalongan',    type: 'kemeja' },
      { id: 'sogan',        name: 'Batik Sogan',        sub: 'Cokelat Tanah & Krem Elegan', type: 'kemeja' }
    ],
    wanita: [
      { id: 'kartini-beludru', name: 'Kebaya Kartini Beludru', sub: 'Beludru Bordir Emas',     type: 'kebaya' },
      { id: 'encim-modern',   name: 'Kebaya Encim Modern',    sub: 'Cerah Bordiran Halus',    type: 'kebaya' },
      { id: 'kutubaru',       name: 'Kebaya Kutubaru',        sub: 'Jumputan & Angkin Tegas', type: 'kebaya' }
    ],
    custom: []
  };

  const STRIP_THEMES = {
    'classic-sogan':  { bg: '#4E311D', border: '#C5A572', text: '#FAF7F2', muted: '#E5D8BE', slotBg: '#24150B' },
    'gold-keraton':   { bg: '#19130E', border: '#D4AF37', text: '#F7E7CE', muted: '#C5A572', slotBg: '#0E0A07' },
    'minimalist-dark':{ bg: '#141416', border: '#4A4A52', text: '#F5F5F7', muted: '#A1A1AA', slotBg: '#09090B' },
    'paper-cream':    { bg: '#FAF7F2', border: '#8C6D46', text: '#2F1C10', muted: '#6E4F37', slotBg: '#E5D8BE' }
  };

  /* =====================================================================
     2. STATE
     Three distinct stages:
       'capture'  – live camera, clean viewfinder (no attire overlay)
       'edit'     – post-capture editor: choose attire per photo, adjust fit
       'done'     – strip downloaded / retake
     ===================================================================== */
  const state = {
    initialized: false,
    stage: 'capture',       // 'capture' | 'edit'

    // Capture stage
    activeBg: 'lawangsewu',
    useSegmentation: true,
    poseCount: 4,
    captures: [],           // Array<string> — raw dataURLs, NO attire overlay, one per pose
    isShooting: false,

    // Camera
    cameraActive: false,
    facingMode: 'user',
    stream: null,
    uploadedImg: null,

    // Edit stage
    activeEditIdx: 0,       // which captured photo is currently being edited
    // Per-photo settings (index matches captures[])
    photoSettings: [],      // Array<{ attireId, gender, fit: {scale,x,y,rot} }>
    captureMasks: [],       // Array<HTMLCanvasElement|null> — person silhouette masks
    capturePoses: [],       // Array<object|null> — shoulder/elbow/hip landmarks

    // Strip
    stripTheme: 'classic-sogan',
    stripReady: false,

    // MediaPipe segmentation & pose
    segReady: false,
    segBusy: false,
    lastSegMask: null,
    poseReady: false,

    // RAF / dragging
    rafId: null,
    dragging: false,
    dragStart: { x: 0, y: 0, fitX: 0, fitY: 0 }
  };

  const bgImageCache   = {};
  const spriteCache    = {};
  let segInstance      = null;
  let poseInstance     = null;
  let maskCanvas, maskCtx, personCanvas, personCtx;
  let garmentLayer, garmentCtx, lightLayer, lightCtx;
  let els              = {};
  let _cameraStarting  = false;

  /* =====================================================================
     3. INIT
     ===================================================================== */
  function init() {
    if (state.initialized) return;

    els = {
      // Shared
      stage1:          document.getElementById('pbStage1'),
      stage2:          document.getElementById('studio-editor'),
      video:           document.getElementById('webcam'),
      segBadge:        document.getElementById('pbSegBadge'),
      toggleSeg:       document.getElementById('pbToggleSeg'),
      bgGrid:          document.getElementById('pbBgGrid'),
      activeBgName:    document.getElementById('pbActiveBgName'),
      // Stage 1
      liveCanvas:      document.getElementById('output-canvas'),
      poseProgressText:document.getElementById('pbPoseProgressText'),
      flashOverlay:    document.getElementById('pbFlashOverlay'),
      countdownOverlay:document.getElementById('pbCountdownOverlay'),
      countdownNum:    document.getElementById('pbCountdownNumber'),
      countdownHint:   document.getElementById('pbCountdownHint'),
      btnCamera:       document.getElementById('pbBtnCamera'),
      btnFlip:         document.getElementById('pbBtnFlipCamera'),
      btnUpload:       document.getElementById('pbBtnUploadPhoto'),
      inputUpload:     document.getElementById('pbInputUpload'),
      btnStart:        document.getElementById('pbBtnStartSession'),
      captureThumbs:   document.getElementById('pbCaptureThumbs'),
      // Stage 2
      editorCanvas:    document.getElementById('pbEditorCanvas'),
      editorLabel:     document.getElementById('pbEditorLabel'),
      editThumbs:      document.getElementById('pbEditThumbs'),
      attireList:      document.getElementById('pbAttireList'),
      fitScale:        document.getElementById('pbFitScale'),
      fitRot:          document.getElementById('pbFitRot'),
      fitX:            document.getElementById('pbFitX'),
      fitY:            document.getElementById('pbFitY'),
      valScale:        document.getElementById('pbValScale'),
      valRot:          document.getElementById('pbValRot'),
      valX:            document.getElementById('pbValX'),
      valY:            document.getElementById('pbValY'),
      btnResetFit:     document.getElementById('pbBtnResetFit'),
      btnApplyAll:     document.getElementById('pbBtnApplyAll'),
      btnAIFit:        document.getElementById('pbBtnAIFit'),
      btnRenderStrip:  document.getElementById('pbBtnRenderStrip'),
      btnRetakeAll:    document.getElementById('pbBtnRetakeAll'),
      stripCanvas:     document.getElementById('pbStripCanvas'),
      stripStatus:     document.getElementById('pbStripStatus'),
      btnDownload:     document.getElementById('pbBtnDownloadStrip')
    };

    // Offscreen canvases for 3:4 segmentation & realistic garment compositing
    maskCanvas   = document.createElement('canvas');
    maskCanvas.width = 480; maskCanvas.height = 640;
    maskCtx      = maskCanvas.getContext('2d');
    personCanvas = document.createElement('canvas');
    personCanvas.width = 480; personCanvas.height = 640;
    personCtx    = personCanvas.getContext('2d');
    garmentLayer = document.createElement('canvas');
    garmentLayer.width = 480; garmentLayer.height = 640;
    garmentCtx   = garmentLayer.getContext('2d');
    lightLayer   = document.createElement('canvas');
    lightLayer.width = 480; lightLayer.height = 640;
    lightCtx     = lightLayer.getContext('2d');

    preloadBackgrounds();
    renderBgGrid();
    initSegmentation();
    initPose();
    bindEvents();
    showStage('capture');
    renderPhotostrip(); // empty placeholder
    state.initialized = true;
  }

  /* =====================================================================
     4. STAGE SWITCHING
     ===================================================================== */
  function showStage(stageName) {
    state.stage = stageName;
    if (stageName === 'capture') {
      show(els.stage1);
      if (els.stage2) els.stage2.style.display = 'none';
      startLoop();
      renderCaptureThumbs();
    } else {
      hide(els.stage1);
      if (els.stage2) els.stage2.style.display = 'grid';
      stopLoop();
      stopCamera();
      renderEditThumbs();
      renderAttireButtons();
      refreshEditorCanvas();
      refreshEditorLabel();
    }
  }

  /* =====================================================================
     5. BACKGROUND PRELOAD & GRID
     ===================================================================== */
  function preloadBackgrounds() {
    BACKGROUNDS.forEach((bg) => {
      const img = new Image();
      img.onload = () => { bgImageCache[bg.id] = img; };
      img.src = bg.src;
    });
  }

  function renderBgGrid() {
    if (!els.bgGrid) return;
    els.bgGrid.innerHTML = BACKGROUNDS.map((bg) => `
      <button type="button" class="pb-bg-card ${bg.id === state.activeBg ? 'active' : ''}"
        data-pb-bg="${bg.id}" title="${bg.name} (${bg.loc})">
        <img src="${bg.src}" alt="${bg.name}" loading="lazy" />
        <span>${bg.name}</span>
      </button>`).join('');

    els.bgGrid.querySelectorAll('[data-pb-bg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeBg = btn.getAttribute('data-pb-bg');
        els.bgGrid.querySelectorAll('[data-pb-bg]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const found = BACKGROUNDS.find((b) => b.id === state.activeBg);
        if (els.activeBgName && found) els.activeBgName.textContent = found.name;
      });
    });
  }

  /* =====================================================================
     6. ATTIRE SPRITE GENERATOR (Procedural, no external assets)
     ===================================================================== */
  function getSprite(attireId) {
    if (attireId === 'none') return null;
    if (spriteCache[attireId]) return spriteCache[attireId];
    const c = document.createElement('canvas');
    c.width = 480; c.height = 420;
    const ctx = c.getContext('2d');
    if (attireId.startsWith('kartini') || attireId.startsWith('encim') || attireId.startsWith('kutubaru')) {
      drawKebaya(ctx, c.width, c.height, attireId);
    } else {
      drawKemeja(ctx, c.width, c.height, attireId);
    }
    spriteCache[attireId] = c;
    return c;
  }

  function motifPattern(ctx, id) {
    const p = document.createElement('canvas');
    p.width = 72; p.height = 72;
    const g = p.getContext('2d');
    if (id === 'parang-rusak') {
      g.fillStyle = '#3B2314'; g.fillRect(0, 0, 72, 72);
      g.strokeStyle = '#E5D8BE'; g.lineWidth = 4;
      for (let i = -72; i < 144; i += 24) {
        g.beginPath(); g.moveTo(i, 0);
        g.bezierCurveTo(i + 16, 24, i + 8, 48, i + 24, 72); g.stroke();
      }
      g.fillStyle = '#C5A572';
      for (let y = 12; y < 72; y += 24) for (let x = 12; x < 72; x += 24) {
        g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
      }
    } else if (id === 'kawung') {
      g.fillStyle = '#1E2D45'; g.fillRect(0, 0, 72, 72);
      g.fillStyle = '#E5D8BE'; g.strokeStyle = '#8C6D46'; g.lineWidth = 1.2;
      for (let y = 18; y < 72; y += 36) for (let x = 18; x < 72; x += 36) {
        [[0, -10], [10, 0], [0, 10], [-10, 0]].forEach(([dx, dy]) => {
          g.beginPath();
          g.ellipse(x + dx, y + dy, 7, 4.5, dx !== 0 ? 0 : Math.PI / 2, 0, Math.PI * 2);
          g.fill(); g.stroke();
        });
        g.fillStyle = '#C5A572';
        g.beginPath(); g.arc(x, y, 2.5, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#E5D8BE';
      }
    } else if (id === 'buketan') {
      g.fillStyle = '#2A1E1B'; g.fillRect(0, 0, 72, 72);
      g.strokeStyle = '#4A5D4E'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, 60); g.quadraticCurveTo(36, 18, 72, 42); g.stroke();
      [['#C94A4A', 20, 26], ['#D9826C', 50, 48], ['#E5D8BE', 44, 20]].forEach(([col, bx, by]) => {
        g.fillStyle = col;
        for (let a = 0; a < 5; a++) {
          const r = (a * Math.PI * 2) / 5;
          g.beginPath(); g.arc(bx + Math.cos(r) * 5, by + Math.sin(r) * 5, 3.5, 0, Math.PI * 2); g.fill();
        }
        g.fillStyle = '#C5A572'; g.beginPath(); g.arc(bx, by, 2.5, 0, Math.PI * 2); g.fill();
      });
    } else {
      // sogan
      g.fillStyle = '#533520'; g.fillRect(0, 0, 72, 72);
      g.strokeStyle = '#D8C39E'; g.lineWidth = 1.4;
      for (let y = 0; y <= 72; y += 24) for (let x = 0; x <= 72; x += 24) {
        g.beginPath(); g.moveTo(x, y - 9); g.lineTo(x + 9, y);
        g.lineTo(x, y + 9); g.lineTo(x - 9, y); g.closePath(); g.stroke();
      }
    }
    return ctx.createPattern(p, 'repeat');
  }

  function drawFabricVolumeAndFolds(ctx, w, h) {
    ctx.save();
    // 1. 3D Cylindrical torso lighting (dark ribcage flanks, soft sternum highlight)
    const cyl = ctx.createLinearGradient(60, 0, w - 60, 0);
    cyl.addColorStop(0,    'rgba(10, 6, 3, 0.46)');
    cyl.addColorStop(0.22, 'rgba(18, 10, 5, 0.14)');
    cyl.addColorStop(0.50, 'rgba(255, 248, 236, 0.16)');
    cyl.addColorStop(0.78, 'rgba(18, 10, 5, 0.14)');
    cyl.addColorStop(1,    'rgba(10, 6, 3, 0.46)');
    ctx.fillStyle = cyl;
    ctx.fillRect(0, 0, w, h);

    // 2. Vertical clavicle-to-waist depth falloff
    const vert = ctx.createLinearGradient(0, 45, 0, h);
    vert.addColorStop(0,    'rgba(255, 250, 242, 0.10)');
    vert.addColorStop(0.45, 'rgba(0, 0, 0, 0.02)');
    vert.addColorStop(1,    'rgba(10, 5, 2, 0.34)');
    ctx.fillStyle = vert;
    ctx.fillRect(0, 0, w, h);

    // 3. Natural fabric drape folds radiating from armpit scyes & chest
    const folds = [
      [130, 170, 175, 270, 'rgba(0,0,0,0.20)'],
      [136, 176, 184, 266, 'rgba(255,248,235,0.09)'],
      [350, 170, 305, 270, 'rgba(0,0,0,0.20)'],
      [344, 176, 296, 266, 'rgba(255,248,235,0.09)'],
      [212, 230, 206, 390, 'rgba(0,0,0,0.10)'],
      [268, 230, 274, 390, 'rgba(0,0,0,0.10)']
    ];
    ctx.lineCap = 'round';
    folds.forEach(([x1, y1, x2, y2, col]) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 + 12, x2, y2);
      ctx.stroke();
    });

    // 4. Subtle woven cloth micro-texture
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    ctx.restore();
  }

  function drawKemeja(ctx, w, h, id) {
    ctx.save();
    // Organic anatomical shoulder & torso silhouette (neck opening stays transparent for real neck skin)
    ctx.beginPath();
    ctx.moveTo(182, 48);
    ctx.quadraticCurveTo(240, 92, 298, 48);
    ctx.bezierCurveTo(340, 60, 382, 78, 404, 104);
    ctx.bezierCurveTo(424, 152, 438, 204, 446, 250);
    ctx.quadraticCurveTo(412, 268, 378, 264);
    ctx.bezierCurveTo(366, 230, 358, 198, 352, 174);
    ctx.bezierCurveTo(348, 250, 350, 330, 352, 406);
    ctx.quadraticCurveTo(240, 418, 128, 406);
    ctx.bezierCurveTo(130, 330, 132, 250, 128, 174);
    ctx.bezierCurveTo(122, 198, 114, 230, 102, 264);
    ctx.quadraticCurveTo(68, 268, 34, 250);
    ctx.bezierCurveTo(42, 204, 56, 152, 76, 104);
    ctx.bezierCurveTo(98, 78, 140, 60, 182, 48);
    ctx.closePath();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = motifPattern(ctx, id);
    ctx.fillRect(0, 0, w, h);
    drawFabricVolumeAndFolds(ctx, w, h);

    // Sleeve-to-armpit seam shading
    ctx.strokeStyle = 'rgba(12, 7, 4, 0.28)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(128, 174); ctx.quadraticCurveTo(148, 126, 144, 86);
    ctx.moveTo(352, 174); ctx.quadraticCurveTo(332, 126, 336, 86);
    ctx.stroke();

    // Button placket & realistic buttons
    ctx.fillStyle = 'rgba(15, 9, 5, 0.22)';
    ctx.fillRect(231, 86, 18, 324);
    for (let by = 114; by <= 376; by += 46) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.arc(241, by + 2, 5, 0, Math.PI * 2); ctx.fill();
      const bGrad = ctx.createRadialGradient(238, by - 1, 1, 240, by, 5);
      bGrad.addColorStop(0, '#F5E6C8');
      bGrad.addColorStop(0.6, '#C5A572');
      bGrad.addColorStop(1, '#5C4024');
      ctx.fillStyle = bGrad;
      ctx.beginPath(); ctx.arc(240, by, 4.6, 0, Math.PI * 2); ctx.fill();
    }

    // Tailored collar flaps matching shirt fabric (not black cutout)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = motifPattern(ctx, id);
    ctx.beginPath();
    ctx.moveTo(182, 48); ctx.lineTo(240, 96); ctx.lineTo(200, 118); ctx.lineTo(156, 68); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(298, 48); ctx.lineTo(240, 96); ctx.lineTo(280, 118); ctx.lineTo(324, 68); ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(255, 248, 235, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 12, 6, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
    ctx.restore();
  }

  function drawKebaya(ctx, w, h, id) {
    ctx.save();
    const palette = id === 'kartini-beludru'
      ? { base: '#2D1016', hi: '#5A1F2B', trim: '#D4AF37', sash: '#8C6D46' }
      : id === 'encim-modern'
      ? { base: '#EFE5DA', hi: '#FFFFFF',  trim: '#9C4A54', sash: '#C5A572' }
      : { base: '#5E2430', hi: '#823546',  trim: '#E5D8BE', sash: '#3E5641' };

    ctx.beginPath();
    ctx.moveTo(182, 48); ctx.lineTo(240, 128); ctx.lineTo(298, 48);
    ctx.bezierCurveTo(338, 60, 376, 76, 398, 102);
    ctx.bezierCurveTo(420, 152, 438, 206, 444, 256);
    ctx.quadraticCurveTo(410, 274, 378, 268);
    ctx.bezierCurveTo(366, 232, 358, 198, 352, 176);
    ctx.quadraticCurveTo(334, 272, 356, 398);
    ctx.lineTo(240, 412); ctx.lineTo(124, 398);
    ctx.quadraticCurveTo(146, 272, 128, 176);
    ctx.bezierCurveTo(122, 198, 114, 232, 102, 268);
    ctx.quadraticCurveTo(70, 274, 36, 256);
    ctx.bezierCurveTo(42, 206, 60, 152, 82, 102);
    ctx.bezierCurveTo(104, 76, 142, 60, 182, 48);
    ctx.closePath();

    ctx.save();
    ctx.clip();
    const grad = ctx.createLinearGradient(80, 50, 400, 400);
    grad.addColorStop(0, palette.hi);
    grad.addColorStop(0.55, palette.base);
    grad.addColorStop(1, '#140A0B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    drawFabricVolumeAndFolds(ctx, w, h);

    // Embroidered neckline & front placket
    ctx.strokeStyle = palette.trim;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(182, 52); ctx.lineTo(240, 134); ctx.lineTo(298, 52);
    ctx.moveTo(240, 134); ctx.lineTo(240, 408);
    ctx.stroke();

    if (id === 'kutubaru') {
      ctx.fillStyle = palette.sash;
      ctx.fillRect(142, 286, 196, 56);
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.7)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(142, 286, 196, 56);
    }
    [155, 195, 235].forEach((by, i) => {
      ctx.fillStyle = '#D4AF37';
      ctx.beginPath(); ctx.arc(240, by, 7 - i * 0.8, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 245, 214, 0.75)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    ctx.restore();
    ctx.restore();
  }

  /* =====================================================================
     7. MEDIAPIPE SEGMENTATION
     ===================================================================== */
  function initSegmentation() {
    if (typeof window.SelfieSegmentation === 'undefined') {
      if (els.segBadge) els.segBadge.textContent = 'Mode Standar';
      return;
    }
    try {
      segInstance = new window.SelfieSegmentation({
        locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${f}`
      });
      segInstance.setOptions({ modelSelection: 1 });
      segInstance.onResults((results) => {
        state.segBusy = false;
        state.segReady = true;
        state.lastSegMask = results.segmentationMask;
        if (els.segBadge) els.segBadge.textContent = 'Segmentasi Aktif';
        if (_segSnapshotResolver) {
          const cb = _segSnapshotResolver;
          _segSnapshotResolver = null;
          cb(results.segmentationMask);
        }
      });
    } catch {
      if (els.segBadge) els.segBadge.textContent = 'Mode Standar';
    }
  }

  let _poseResolver = null;
  let _segSnapshotResolver = null;

  function initPose() {
    if (typeof window.Pose === 'undefined') return;
    try {
      poseInstance = new window.Pose({
        locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${f}`
      });
      poseInstance.setOptions({ modelComplexity: 1, smoothLandmarks: false, minDetectionConfidence: 0.45 });
      poseInstance.onResults((results) => {
        state.poseReady = true;
        if (_poseResolver) {
          const r = _poseResolver;
          _poseResolver = null;
          r(results.poseLandmarks || null);
        }
      });
    } catch {
      poseInstance = null;
    }
  }

  function runPoseOnImage(img) {
    if (!poseInstance) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { _poseResolver = null; resolve(null); }, 2200);
      _poseResolver = (lm) => { clearTimeout(timer); resolve(lm); };
      poseInstance.send({ image: img }).catch(() => { clearTimeout(timer); _poseResolver = null; resolve(null); });
    });
  }

  function runMaskOnImage(img) {
    if (!segInstance) return Promise.resolve(null);
    return new Promise((resolve) => {
      const prevOnResults = segInstance.onResults;
      const timer = setTimeout(() => { resolve(null); }, 1800);
      // Capture next segmentation result cleanly via a one-shot hook
      _segSnapshotResolver = (mask) => {
        clearTimeout(timer);
        if (!mask) { resolve(null); return; }
        const mc = document.createElement('canvas');
        mc.width = 480; mc.height = 640;
        const mctx = mc.getContext('2d');
        mctx.filter = 'blur(2px)';
        mctx.drawImage(mask, 0, 0, 480, 640);
        resolve(mc);
      };
      segInstance.send({ image: img }).catch(() => { clearTimeout(timer); _segSnapshotResolver = null; resolve(null); });
    });
  }

  function computeAutoFitFromPose(landmarks, w, h) {
    if (!landmarks || !landmarks[11] || !landmarks[12]) return null;
    const ls = landmarks[11]; // left shoulder
    const rs = landmarks[12]; // right shoulder
    const sx = ((ls.x + rs.x) / 2) * w;
    const sy = ((ls.y + rs.y) / 2) * h;
    const shoulderDist = Math.hypot((rs.x - ls.x) * w, (rs.y - ls.y) * h);
    if (shoulderDist < 24) return null;

    // On our 480x420 sprite, shoulder-to-shoulder span is ~265px, collar center is at y=58 (offset -152 from sprite center y=210)
    const scale = Math.max(0.50, Math.min(1.85, (shoulderDist * 1.16) / 265));
    const angleRad = Math.atan2((ls.y - rs.y) * h, (ls.x - rs.x) * w);
    let rotDeg = Math.round((angleRad * 180) / Math.PI);
    // Normalize if mirrored/flipped so tilt stays within [-30, 30]
    if (rotDeg > 90) rotDeg -= 180;
    if (rotDeg < -90) rotDeg += 180;
    rotDeg = Math.max(-30, Math.min(30, rotDeg));

    // Anchor collar (sprite y=58, which is -152 * scale from sprite center) right at shoulder-neck base (sy - 6)
    const targetCenterY = (sy - 6) + (152 * scale);
    const fitX = Math.round(sx - w / 2);
    const fitY = Math.round(targetCenterY - h * 0.72);

    const armsRaised = Boolean(
      (landmarks[13] && landmarks[13].y < ls.y + 0.04) ||
      (landmarks[14] && landmarks[14].y < rs.y + 0.04)
    );

    return {
      fit: { scale: Number(scale.toFixed(2)), x: Math.max(-240, Math.min(240, fitX)), y: Math.max(-240, Math.min(240, fitY)), rot: rotDeg },
      armsRaised
    };
  }

  async function analyzeCapturedPhotos() {
    state.captureMasks = new Array(state.captures.length).fill(null);
    state.capturePoses = new Array(state.captures.length).fill(null);

    for (let i = 0; i < state.captures.length; i++) {
      const img = await new Promise((res) => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => res(null);
        im.src = state.captures[i];
      });
      if (!img) continue;

      const [lm, mask] = await Promise.all([runPoseOnImage(img), runMaskOnImage(img)]);
      if (mask) state.captureMasks[i] = mask;
      if (lm) {
        const auto = computeAutoFitFromPose(lm, 480, 640);
        if (auto) {
          state.capturePoses[i] = { landmarks: lm, armsRaised: auto.armsRaised };
          state.photoSettings[i].fit = auto.fit;
        }
      }
    }
    if (state.stage === 'edit') {
      syncSliders();
      refreshEditorCanvas();
    }
  }

  /* =====================================================================
     8. CAMERA
     ===================================================================== */
  async function startCamera() {
    if (_cameraStarting) return;
    _cameraStarting = true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert('Browser Anda tidak mendukung akses kamera.');
      _cameraStarting = false;
      return;
    }
    stopCamera();
    if (els.video) els.video.srcObject = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: state.facingMode, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      state.stream = stream;
      state.uploadedImg = null;
      els.video.srcObject = stream;

      await new Promise((resolve, reject) => {
        if (els.video.readyState >= 1) { resolve(); return; }
        els.video.addEventListener('loadedmetadata', resolve, { once: true });
        els.video.addEventListener('error', reject, { once: true });
      });

      try {
        await els.video.play();
      } catch (playErr) {
        if (playErr.name !== 'AbortError') throw playErr;
      }

      state.cameraActive = true;
      if (els.btnCamera) els.btnCamera.innerHTML = '<span>Matikan</span>';
    } catch (err) {
      stopCamera();
      alert('Tidak dapat mengakses kamera: ' + err.message);
    } finally {
      _cameraStarting = false;
    }
  }

  function stopCamera() {
    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }
    if (els.video) { els.video.pause(); els.video.srcObject = null; }
    state.cameraActive = false;
    state.lastSegMask = null;
    if (els.btnCamera) els.btnCamera.innerHTML = '<span>Buka Kamera</span>';
  }

  /* =====================================================================
     9. STAGE 1 — LIVE RENDER (clean, NO attire overlay)
     ===================================================================== */
  function drawCoverImage(ctx, img, w, h, mirror) {
    const iw = img.videoWidth  || img.naturalWidth  || img.width  || w;
    const ih = img.videoHeight || img.naturalHeight || img.height || h;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale, dh = ih * scale;
    const dx = (w - dw) / 2, dy = (h - dh) / 2;
    ctx.save();
    if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  function renderLiveFrame() {
    const canvas = els.liveCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // 1. Background
    const bgImg = bgImageCache[state.activeBg];
    if (bgImg && bgImg.complete) {
      drawCoverImage(ctx, bgImg, w, h, false);
    } else {
      ctx.fillStyle = '#1E140E'; ctx.fillRect(0, 0, w, h);
    }

    // 2. Person (camera or upload) — NO attire overlay in capture stage
    const source = (state.cameraActive && els.video && els.video.readyState >= 2)
      ? els.video : state.uploadedImg;

    if (source) {
      const mirror = source === els.video && state.facingMode === 'user';
      if (state.useSegmentation && segInstance && !state.segBusy && source === els.video) {
        state.segBusy = true;
        segInstance.send({ image: source }).catch(() => { state.segBusy = false; });
      }
      if (state.useSegmentation && state.lastSegMask && source === els.video) {
        personCtx.clearRect(0, 0, w, h);
        personCtx.save();
        if (mirror) { personCtx.translate(w, 0); personCtx.scale(-1, 1); }
        drawCoverImage(personCtx, state.lastSegMask, w, h, false);
        personCtx.globalCompositeOperation = 'source-in';
        drawCoverImage(personCtx, source, w, h, false);
        personCtx.restore();
        ctx.drawImage(personCanvas, 0, 0, w, h);
      } else {
        drawCoverImage(ctx, source, w, h, mirror);
      }
    } else {
      ctx.fillStyle = 'rgba(18,11,7,0.55)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#FAF7F2';
      ctx.font = '600 16px "Newsreader",Georgia,serif';
      ctx.textAlign = 'center';
      ctx.fillText('Klik "Buka Kamera" atau "Unggah" untuk memulai', w / 2, h / 2);
    }
  }

  function startLoop() {
    if (state.rafId !== null) return;
    const tick = () => {
      if (state.stage !== 'capture') { state.rafId = null; return; }
      renderLiveFrame();
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (state.rafId !== null) { cancelAnimationFrame(state.rafId); state.rafId = null; }
  }

  /* =====================================================================
     10. STAGE 1 — MULTI-SHOT
     ===================================================================== */
  function playShutter() {
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ac.createOscillator(), gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, ac.currentTime);
      osc.frequency.exponentialRampToValueAtTime(220, ac.currentTime + 0.08);
      gain.gain.setValueAtTime(0.18, ac.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.09);
      osc.connect(gain); gain.connect(ac.destination);
      osc.start(); osc.stop(ac.currentTime + 0.09);
    } catch { /* ignore */ }
  }

  function triggerFlash() {
    if (!els.flashOverlay) return;
    els.flashOverlay.classList.remove('active');
    void els.flashOverlay.offsetWidth;
    els.flashOverlay.classList.add('active');
  }

  function countdown(seconds, poseIdx) {
    return new Promise((resolve) => {
      let rem = seconds;
      show(els.countdownOverlay);
      if (els.countdownNum)  els.countdownNum.textContent  = String(rem);
      if (els.countdownHint) els.countdownHint.textContent = `Pose ${poseIdx + 1} dari ${state.poseCount} \u2022 Tersenyum!`;
      const t = setInterval(() => {
        rem -= 1;
        if (rem <= 0) { clearInterval(t); hide(els.countdownOverlay); resolve(); }
        else if (els.countdownNum) els.countdownNum.textContent = String(rem);
      }, 1000);
    });
  }

  async function startSession() {
    if (state.isShooting) return;
    state.isShooting = true;
    state.captures = [];
    if (els.btnStart) els.btnStart.disabled = true;

    for (let i = 0; i < state.poseCount; i++) {
      if (els.poseProgressText) els.poseProgressText.textContent = `Siap Pose ${i + 1} / ${state.poseCount}`;
      await countdown(3, i);
      // Snap raw canvas (no attire) to dataURL
      renderLiveFrame();
      const url = els.liveCanvas.toDataURL('image/jpeg', 0.92);
      triggerFlash();
      playShutter();
      state.captures.push(url);
      renderCaptureThumbs();
    }

    state.isShooting = false;
    if (els.btnStart) els.btnStart.disabled = false;
    if (els.poseProgressText) els.poseProgressText.textContent = `${state.poseCount} Pose selesai — Lanjut ke Editor`;

    // Build default per-photo settings (use custom canting garment if registered, else none)
    const defaultGender = state.pendingCustomId ? 'custom' : 'none';
    const defaultAttire = state.pendingCustomId || 'none';
    state.photoSettings = state.captures.map(() => ({
      gender: defaultGender, attireId: defaultAttire, fit: { scale: 1.0, x: 0, y: 0, rot: 0 }
    }));
    state.activeEditIdx = 0;
    document.querySelectorAll('.pb-gender-tab').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-pb-gender') === defaultGender);
    });
    showStage('edit');
    analyzeCapturedPhotos();
  }

  function renderCaptureThumbs() {
    if (!els.captureThumbs) return;
    els.captureThumbs.className = `grid gap-2.5 ${state.poseCount === 3 ? 'grid-cols-3' : 'grid-cols-4'}`;
    let html = '';
    for (let i = 0; i < state.poseCount; i++) {
      const src = state.captures[i];
      html += src
        ? `<div class="pb-pose-thumb filled"><img src="${src}" alt="Pose ${i + 1}" /></div>`
        : `<div class="pb-pose-thumb"><span class="text-[10px] text-[#E5D8BE]/50 font-sans">Pose ${i + 1}</span></div>`;
    }
    els.captureThumbs.innerHTML = html;
  }

  /* =====================================================================
     11. STAGE 2 — EDITOR
     ===================================================================== */
  function renderEditThumbs() {
    if (!els.editThumbs) return;
    els.editThumbs.innerHTML = state.captures.map((src, i) => `
      <button type="button" class="pb-pose-thumb filled ${i === state.activeEditIdx ? 'ring-2 ring-[#C5A572]' : ''} transition-all"
        data-edit-idx="${i}" title="Edit Foto ${i + 1}">
        <img src="${src}" alt="Foto ${i + 1}" />
        <span class="absolute bottom-0.5 right-1 text-[9px] font-bold text-white bg-black/60 rounded px-1">
          ${i + 1}
        </span>
      </button>`).join('');

    els.editThumbs.querySelectorAll('[data-edit-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeEditIdx = Number(btn.getAttribute('data-edit-idx'));
        syncSliders();
        renderEditThumbs();
        refreshEditorCanvas();
        refreshEditorLabel();
      });
    });
  }

  function renderAttireButtons() {
    if (!els.attireList) return;
    const cfg   = currentPhotoSettings();
    const list  = ATTIRES[cfg.gender] || ATTIRES.none;

    els.attireList.innerHTML = list.map((item) => `
      <button type="button" class="pb-attire-btn ${item.id === cfg.attireId ? 'active' : ''}"
        data-pb-attire="${item.id}">
        <span class="block text-[11px] font-bold leading-tight">${item.name}</span>
        <span class="block text-[9.5px] opacity-75 mt-0.5 leading-tight">${item.sub}</span>
      </button>`).join('');

    // Attire list empty state for 'custom'
    if (els.attireList && list.length === 0) {
      els.attireList.innerHTML = `<div class="col-span-2 text-[11px] text-[#E5D8BE]/70 bg-[#24170E] border border-dashed border-[#8C6D46]/40 rounded-xl p-3 text-center">Belum ada karya. Hias busana di tab <b>Meja Canting &amp; Corak</b> lalu klik <b>Pakai di Coba Busana</b>.</div>`;
      return;
    }

    els.attireList.querySelectorAll('[data-pb-attire]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentPhotoSettings().attireId = btn.getAttribute('data-pb-attire');
        els.attireList.querySelectorAll('[data-pb-attire]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        refreshEditorCanvas();
      });
    });
  }

  /** Shared realistic compositor: wraps garment onto body silhouette with photo lighting */
  function compositePhoto(ctx, w, h, baseImg, cfg, idx) {
    ctx.drawImage(baseImg, 0, 0, w, h);

    const sprite = getSprite(cfg.attireId);
    if (!sprite) return;

    const fit = cfg.fit;
    const mask = state.captureMasks[idx];
    const poseInfo = state.capturePoses[idx];

    // 1. Render transformed garment onto offscreen garmentLayer
    garmentCtx.clearRect(0, 0, w, h);
    garmentCtx.save();
    garmentCtx.translate(w / 2 + fit.x, h * 0.72 + fit.y);
    garmentCtx.rotate((fit.rot * Math.PI) / 180);
    garmentCtx.scale(fit.scale, fit.scale);

    // If user raised their arms, taper smoothly along curved shoulder-armpit contour (never straight box cuts)
    if (poseInfo && poseInfo.armsRaised) {
      garmentCtx.beginPath();
      garmentCtx.moveTo(-140, -170);
      garmentCtx.quadraticCurveTo(0, -125, 140, -170);
      garmentCtx.bezierCurveTo(150, -90, 128, -20, 126, 210);
      garmentCtx.lineTo(-126, 210);
      garmentCtx.bezierCurveTo(-128, -20, -150, -90, -140, -170);
      garmentCtx.closePath();
      garmentCtx.clip();
    }
    garmentCtx.drawImage(sprite, -sprite.width / 2, -sprite.height / 2);
    garmentCtx.restore();

    // 2. Bake real photo shadows & lighting (grayscale multiply + soft-light) ONLY onto the garment
    lightCtx.clearRect(0, 0, w, h);
    lightCtx.save();
    lightCtx.filter = 'grayscale(1) contrast(1.2) brightness(1.18) blur(3px)';
    lightCtx.drawImage(baseImg, 0, 0, w, h);
    lightCtx.filter = 'none';
    lightCtx.globalCompositeOperation = 'destination-in';
    lightCtx.drawImage(garmentLayer, 0, 0, w, h);
    lightCtx.restore();

    garmentCtx.save();
    garmentCtx.globalCompositeOperation = 'multiply';
    garmentCtx.globalAlpha = 0.45;
    garmentCtx.drawImage(lightLayer, 0, 0, w, h);
    garmentCtx.restore();

    // 3. Clip garment cleanly to person silhouette mask (soft 2px feather)
    if (mask) {
      garmentCtx.save();
      garmentCtx.globalCompositeOperation = 'destination-in';
      garmentCtx.drawImage(mask, 0, 0, w, h);
      garmentCtx.restore();
    }

    // 4. Cast soft contact shadow onto neck/skin, then composite garment
    ctx.save();
    ctx.shadowColor = 'rgba(12, 7, 4, 0.40)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(garmentLayer, 0, 0, w, h);
    ctx.restore();
  }

  /** Composite: raw captured photo + attire overlay, drawn onto editorCanvas */
  function refreshEditorCanvas() {
    const canvas = els.editorCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const idx = state.activeEditIdx;
    const src = state.captures[idx];
    if (!src) {
      ctx.fillStyle = '#1E140E'; ctx.fillRect(0, 0, w, h); return;
    }

    const baseImg = new Image();
    baseImg.onload = () => {
      compositePhoto(ctx, w, h, baseImg, currentPhotoSettings(), idx);
    };
    baseImg.src = src;
  }

  function refreshEditorLabel() {
    if (!els.editorLabel) return;
    els.editorLabel.textContent = `Edit Foto ${state.activeEditIdx + 1} — Busana otomatis menyesuaikan bahu (bisa digeser)`;
  }

  /** Flatten editorCanvas to a final dataURL (base + attire composited) */
  function flattenCurrentPhoto() {
    const c = document.createElement('canvas');
    c.width = els.editorCanvas.width; c.height = els.editorCanvas.height;
    const ctx = c.getContext('2d');

    const idx = state.activeEditIdx;
    const src = state.captures[idx];
    if (!src) return null;

    const baseImg = new Image();
    return new Promise((resolve) => {
      baseImg.onload = () => {
        compositePhoto(ctx, c.width, c.height, baseImg, currentPhotoSettings(), idx);
        resolve(c.toDataURL('image/jpeg', 0.92));
      };
      baseImg.src = src;
    });
  }

  function currentPhotoSettings() {
    return state.photoSettings[state.activeEditIdx]
      || (state.photoSettings[state.activeEditIdx] = { gender: 'none', attireId: 'none', fit: { scale: 1.0, x: 0, y: 0, rot: 0 } });
  }

  /* =====================================================================
     12. PHOTOSTRIP RENDER
     ===================================================================== */
  function formatDate() {
    return new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  async function buildAndRenderStrip() {
    const canvas = els.stripCanvas;
    if (!canvas) return;

    // Flatten each photo with its attire
    const flatPromises = state.captures.map((_, i) => {
      const saved = state.activeEditIdx;
      state.activeEditIdx = i;
      const p = flattenCurrentPhoto();
      state.activeEditIdx = saved;
      return p;
    });
    const flatUrls = await Promise.all(flatPromises);

    const theme = STRIP_THEMES[state.stripTheme] || STRIP_THEMES['classic-sogan'];
    const stripW  = 420, padX = 28, padTop = 32, gap = 18, footerH = 124;
    const slotW   = stripW - padX * 2;
    const slotH   = Math.round(slotW * (4 / 3));
    const stripH  = padTop + state.poseCount * slotH + (state.poseCount - 1) * gap + footerH;

    canvas.width = stripW; canvas.height = stripH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, stripW, stripH);
    ctx.strokeStyle = theme.border; ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, stripW - 24, stripH - 24);

    const bgInfo = BACKGROUNDS.find((b) => b.id === state.activeBg);

    // Load and draw each composited photo
    await Promise.all(flatUrls.map((url, i) => new Promise((resolve) => {
      const y = padTop + i * (slotH + gap);
      ctx.fillStyle = theme.slotBg; ctx.fillRect(padX, y, slotW, slotH);
      ctx.strokeStyle = theme.border; ctx.lineWidth = 1.5;
      ctx.strokeRect(padX, y, slotW, slotH);
      if (!url) { resolve(); return; }
      const img = new Image();
      img.onload = () => { ctx.drawImage(img, padX + 2, y + 2, slotW - 4, slotH - 4); resolve(); };
      img.src = url;
    })));

    // Footer
    const footY = stripH - footerH + 36;
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.text;
    ctx.font = 'italic 700 22px "Newsreader",Georgia,serif';
    ctx.fillText('Lelana Jateng — Studio Canting', stripW / 2, footY);
    ctx.fillStyle = theme.muted;
    ctx.font = '600 12px "Plus Jakarta Sans",sans-serif';
    ctx.fillText(`${formatDate()}  •  ${bgInfo ? bgInfo.name : 'Jawa Tengah'}`, stripW / 2, footY + 26);
    ctx.font = '10px "Plus Jakarta Sans",sans-serif';
    ctx.fillText('WARISAN BUDAYA ADILUHUNG JAWA TENGAH', stripW / 2, footY + 48);

    state.stripReady = true;
    if (els.stripStatus) els.stripStatus.textContent = `${state.captures.length} / ${state.poseCount} Foto`;
    if (els.btnDownload) els.btnDownload.disabled = false;
  }

  function renderPhotostrip() {
    // Initial empty placeholder
    const canvas = els.stripCanvas;
    if (!canvas) return;
    const theme = STRIP_THEMES[state.stripTheme] || STRIP_THEMES['classic-sogan'];
    const stripW = 420, padTop = 32, gap = 18, footerH = 124;
    const slotW  = stripW - 56, slotH = Math.round(slotW * (4 / 3));
    const stripH = padTop + state.poseCount * slotH + (state.poseCount - 1) * gap + footerH;
    canvas.width = stripW; canvas.height = stripH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, stripW, stripH);
    ctx.strokeStyle = theme.border; ctx.lineWidth = 2;
    ctx.strokeRect(12, 12, stripW - 24, stripH - 24);
    for (let i = 0; i < state.poseCount; i++) {
      const y = padTop + i * (slotH + gap);
      ctx.fillStyle = theme.slotBg; ctx.fillRect(28, y, slotW, slotH);
      ctx.strokeStyle = theme.border; ctx.lineWidth = 1.5; ctx.strokeRect(28, y, slotW, slotH);
      ctx.fillStyle = theme.muted; ctx.font = '600 14px "Plus Jakarta Sans",sans-serif';
      ctx.textAlign = 'center'; ctx.fillText(`POSE ${i + 1}`, stripW / 2, y + slotH / 2 + 5);
    }
  }

  /* =====================================================================
     13. DRAG ATTIRE ON EDITOR CANVAS
     ===================================================================== */
  function setupEditorDrag() {
    if (!els.editorCanvas) return;
    const getPos = (e) => {
      const rect = els.editorCanvas.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      return {
        x: ((pt.clientX - rect.left) / rect.width) * els.editorCanvas.width,
        y: ((pt.clientY - rect.top) / rect.height) * els.editorCanvas.height
      };
    };
    const onDown = (e) => {
      const p = getPos(e);
      state.dragging = true;
      const fit = currentPhotoSettings().fit;
      state.dragStart = { x: p.x, y: p.y, fitX: fit.x, fitY: fit.y };
    };
    const onMove = (e) => {
      if (!state.dragging) return;
      if (e.cancelable) e.preventDefault();
      const p = getPos(e);
      const fit = currentPhotoSettings().fit;
      fit.x = Math.max(-240, Math.min(240, Math.round(state.dragStart.fitX + p.x - state.dragStart.x)));
      fit.y = Math.max(-240, Math.min(240, Math.round(state.dragStart.fitY + p.y - state.dragStart.y)));
      syncSliders();
      refreshEditorCanvas();
    };
    const onUp = () => { state.dragging = false; };

    els.editorCanvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    els.editorCanvas.addEventListener('touchstart', onDown, { passive: true });
    els.editorCanvas.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);
  }

  /* =====================================================================
     14. SLIDER SYNC
     ===================================================================== */
  function syncSliders() {
    const fit = currentPhotoSettings().fit;
    const set = (el, val, label, fmt) => { if (el) el.value = String(val); if (label) label.textContent = fmt(val); };
    set(els.fitScale, fit.scale, els.valScale, (v) => `${Number(v).toFixed(2)}x`);
    set(els.fitRot,   fit.rot,   els.valRot,   (v) => `${v}\u00b0`);
    set(els.fitX,     fit.x,     els.valX,     (v) => String(v));
    set(els.fitY,     fit.y,     els.valY,     (v) => String(v));
  }

  /* =====================================================================
     15. EVENT BINDINGS
     ===================================================================== */
  function bindEvents() {
    // Camera controls (Stage 1)
    if (els.btnCamera) {
      els.btnCamera.addEventListener('click', () => {
        if (state.cameraActive) stopCamera(); else startCamera();
      });
    }
    if (els.btnFlip) {
      els.btnFlip.addEventListener('click', () => {
        state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
        if (state.cameraActive) startCamera();
      });
    }
    if (els.btnUpload && els.inputUpload) {
      els.btnUpload.addEventListener('click', () => els.inputUpload.click());
      els.inputUpload.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => { stopCamera(); state.uploadedImg = img; };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
      });
    }
    if (els.toggleSeg) {
      els.toggleSeg.addEventListener('change', () => {
        state.useSegmentation = els.toggleSeg.checked;
        if (els.segBadge) els.segBadge.textContent = state.useSegmentation ? 'Segmentasi Aktif' : 'Kamera Asli';
      });
    }

    // Background grid
    if (els.bgGrid) renderBgGrid();

    // Pose count buttons
    document.querySelectorAll('.pb-pose-count-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.isShooting) return;
        document.querySelectorAll('.pb-pose-count-btn').forEach((b) => {
          b.classList.remove('active', 'bg-[#4E311D]', 'text-white', 'border-[#C5A572]');
          b.classList.add('bg-[#24170E]', 'text-[#E5D8BE]');
        });
        btn.classList.add('active', 'bg-[#4E311D]', 'text-white', 'border-[#C5A572]');
        state.poseCount = Number(btn.getAttribute('data-poses')) || 4;
        if (els.poseProgressText) els.poseProgressText.textContent = `Siap \u2022 ${state.poseCount} Pose`;
      });
    });

    // Start session
    if (els.btnStart) els.btnStart.addEventListener('click', startSession);

    // Stage 2 — gender tabs
    document.querySelectorAll('.pb-gender-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.pb-gender-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentPhotoSettings().gender = btn.getAttribute('data-pb-gender');
        currentPhotoSettings().attireId = (ATTIRES[currentPhotoSettings().gender] || ATTIRES.none)[0].id;
        renderAttireButtons();
        refreshEditorCanvas();
      });
    });

    // Fit sliders
    [
      [els.fitScale, 'scale', (v) => parseFloat(v)],
      [els.fitRot,   'rot',   (v) => parseInt(v, 10)],
      [els.fitX,     'x',     (v) => parseInt(v, 10)],
      [els.fitY,     'y',     (v) => parseInt(v, 10)]
    ].forEach(([el, key, parse]) => {
      if (!el) return;
      el.addEventListener('input', () => {
        currentPhotoSettings().fit[key] = parse(el.value);
        syncSliders();
        refreshEditorCanvas();
      });
    });

    if (els.btnResetFit) {
      els.btnResetFit.addEventListener('click', () => {
        currentPhotoSettings().fit = { scale: 1.0, x: 0, y: 0, rot: 0 };
        syncSliders();
        refreshEditorCanvas();
      });
    }

    if (els.btnApplyAll) {
      els.btnApplyAll.addEventListener('click', () => {
        const src = currentPhotoSettings();
        state.photoSettings = state.photoSettings.map(() => ({
          gender: src.gender,
          attireId: src.attireId,
          fit: { ...src.fit }
        }));
        renderEditThumbs();
        refreshEditorCanvas();
      });
    }

    // Strip themes
    document.querySelectorAll('[data-pb-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-pb-theme]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.stripTheme = btn.getAttribute('data-pb-theme');
        if (state.stripReady) buildAndRenderStrip();
        else renderPhotostrip();
      });
    });

    if (els.btnAIFit) els.btnAIFit.addEventListener('click', applyAIFitToCurrentPhoto);
    if (els.btnRenderStrip) els.btnRenderStrip.addEventListener('click', buildAndRenderStrip);
    if (els.btnRetakeAll) {
      els.btnRetakeAll.addEventListener('click', () => {
        state.captures = []; state.photoSettings = []; state.stripReady = false;
        if (els.btnDownload) els.btnDownload.disabled = true;
        if (els.poseProgressText) els.poseProgressText.textContent = `Siap \u2022 ${state.poseCount} Pose`;
        renderPhotostrip();
        showStage('capture');
        startCamera();
      });
    }
    if (els.btnDownload) {
      els.btnDownload.addEventListener('click', () => {
        if (!els.stripCanvas || !state.stripReady) return;
        const link = document.createElement('a');
        link.download = `Lelana-Jateng-Photostrip-${Date.now()}.png`;
        link.href = els.stripCanvas.toDataURL('image/png');
        link.click();
      });
    }

    setupEditorDrag();
  }

  async function applyAIFitToCurrentPhoto() {
    const idx = state.activeEditIdx;
    const rawUrl = state.captures[idx];
    if (!rawUrl) return;

    const cfg = currentPhotoSettings();
    if (!cfg || cfg.attireId === 'none') {
      alert('Pilih salah satu busana (Batik Pria / Kebaya / Karya Saya) terlebih dahulu sebelum memakai Edit AI Realistis.');
      return;
    }
    if (!window.puter || !window.puter.ai || typeof window.puter.ai.txt2img !== 'function') {
      alert('Layanan Puter AI belum termuat. Pastikan koneksi internet aktif lalu muat ulang halaman.');
      return;
    }

    const all = [...ATTIRES.pria, ...ATTIRES.wanita, ...(ATTIRES.custom || [])];
    const item = all.find((a) => a.id === cfg.attireId);
    const attireDesc = item ? `${item.name} (${item.sub})` : 'traditional Indonesian Central Javanese Batik shirt';

    const origText = els.btnAIFit ? els.btnAIFit.innerHTML : '';
    if (els.btnAIFit) {
      els.btnAIFit.disabled = true;
      els.btnAIFit.innerHTML = '<span>Memproses AI...</span>';
    }

    try {
      const base64 = rawUrl.split(',')[1] || '';
      const prompt = `Edit this photo so the person is naturally wearing a realistic ${attireDesc} with authentic cotton/silk fabric folds, realistic collar around the neck, and natural lighting matching the scene. Keep the exact same face, expression, hair, raised hands/arms, body pose, and background unchanged. Photorealistic photography, seamless clothing replacement.`;

      const imgEl = await window.puter.ai.txt2img({
        prompt,
        input_image: base64,
        input_image_mime_type: 'image/jpeg'
      });

      const outUrl = imgEl && imgEl.src ? imgEl.src : null;
      if (!outUrl) throw new Error('AI tidak mengembalikan gambar.');

      // Convert result to local dataURL so Canvas export stays taint-free
      const resCanvas = document.createElement('canvas');
      resCanvas.width = 480; resCanvas.height = 640;
      const rCtx = resCanvas.getContext('2d');
      await new Promise((resolve, reject) => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => { drawCoverImage(rCtx, im, 480, 640, false); resolve(); };
        im.onerror = reject;
        im.src = outUrl;
      });

      state.captures[idx] = resCanvas.toDataURL('image/jpeg', 0.92);
      cfg.gender = 'none';
      cfg.attireId = 'none';
      renderEditThumbs();
      renderAttireButtons();
      refreshEditorCanvas();
    } catch (err) {
      alert('Edit AI gagal: ' + (err && err.message ? err.message : 'Pastikan Anda sudah login akun Puter AI atau coba lagi sebentar.'));
    } finally {
      if (els.btnAIFit) {
        els.btnAIFit.disabled = false;
        els.btnAIFit.innerHTML = origText;
      }
    }
  }

  /* =====================================================================
     16. HELPERS
     ===================================================================== */
  function show(el) { if (el) el.classList.remove('hidden'); }
  function hide(el) { if (el) el.classList.add('hidden'); }

  /* =====================================================================
     17. PUBLIC API  (called by studio-canting.js switchMode)
     ===================================================================== */
  window.PhotoboxStudio = {
    onEnter() {
      init();
      showStage('capture');
      startCamera();
    },
    onLeave() {
      stopLoop();
      stopCamera();
    },
    registerCustomGarment({ id, name, sub, spriteCanvas }) {
      init();
      if (!id || !spriteCanvas) return;
      spriteCache[id] = spriteCanvas;
      const entry = { id, name: name || 'Karya Canting', sub: sub || 'Karya Canting Anda', type: 'custom' };
      const idx = ATTIRES.custom.findIndex((a) => a.id === id);
      if (idx >= 0) ATTIRES.custom[idx] = entry;
      else ATTIRES.custom.unshift(entry);
      state.pendingCustomId = id;

      if (state.stage === 'edit' && state.captures.length > 0) {
        currentPhotoSettings().gender = 'custom';
        currentPhotoSettings().attireId = id;
        document.querySelectorAll('.pb-gender-tab').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-pb-gender') === 'custom');
        });
        renderAttireButtons();
        refreshEditorCanvas();
      }
    }
  };
})();

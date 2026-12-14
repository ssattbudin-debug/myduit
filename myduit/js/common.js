/* ==========================================================================
   MyDUIT – shared helpers (model loading, label parsing, speech, settings)
   Used by index.html (scanner) and evaluate.html (testing & analysis).
   ========================================================================== */
const MyDuit = (() => {
  'use strict';

  /* ---------- Constants ---------- */
  const DENOMS = [1, 5, 10, 20, 50, 100];
  const IMAGE_SIZE = 224; // Teachable Machine image models expect 224 x 224

  const DEFAULTS = {
    lang: 'ms',          // 'ms' = Bahasa Melayu, 'en' = English
    modelUrl: './model/',// folder with model.json + metadata.json + weights.bin, or a TM share link
    threshold: 0.85,     // minimum confidence before a result is accepted
    holdMs: 1000,        // the same result must stay stable for this long
    mode: 'single',      // 'single' = say each note, 'total' = keep a running total
    vibrate: true,       // vibration pattern on detection (Android)
    voice: true,         // built-in voice output
    guidance: true,      // spoken tips when the note is not clear
    flip: false,         // mirror the camera image (match webcam-trained models)
    facing: 'environment',// rear camera by default
    showProbs: false     // show every class probability (for demo / analysis)
  };

  /* ---------- Settings (saved in the browser) ---------- */
  const KEY = 'myduit.settings.v1';
  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      return Object.assign({}, DEFAULTS, saved);
    } catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveSettings(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
  }

  /* ---------- Label → value ----------
     Works with class names like "RM1", "RM 10", "rm_50", "100", "RM100 back".
     Anything without a valid denomination (e.g. "No Note", "Background") = null. */
  function parseLabel(label) {
    const m = String(label).match(/(\d+)/);
    if (!m) return null;
    const v = parseInt(m[1], 10);
    return DENOMS.includes(v) ? v : null;
  }
  function normLabel(s) { return String(s).toLowerCase().replace(/[\s_\-.]+/g, ''); }

  /* ---------- Number → words ---------- */
  const BM_ONES = ['kosong', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'lapan', 'sembilan'];
  function wordsBM(n) {
    n = Math.floor(n);
    if (n < 10) return BM_ONES[n];
    if (n === 10) return 'sepuluh';
    if (n === 11) return 'sebelas';
    if (n < 20) return BM_ONES[n - 10] + ' belas';
    if (n < 100) { const t = Math.floor(n / 10), o = n % 10; return BM_ONES[t] + ' puluh' + (o ? ' ' + BM_ONES[o] : ''); }
    if (n < 1000) { const h = Math.floor(n / 100), r = n % 100; return (h === 1 ? 'seratus' : BM_ONES[h] + ' ratus') + (r ? ' ' + wordsBM(r) : ''); }
    if (n < 1000000) { const k = Math.floor(n / 1000), r = n % 1000; return (k === 1 ? 'seribu' : wordsBM(k) + ' ribu') + (r ? ' ' + wordsBM(r) : ''); }
    return String(n);
  }
  const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function wordsEN(n) {
    n = Math.floor(n);
    if (n < 20) return EN_ONES[n];
    if (n < 100) { const o = n % 10; return EN_TENS[Math.floor(n / 10)] + (o ? '-' + EN_ONES[o] : ''); }
    if (n < 1000) { const r = n % 100; return EN_ONES[Math.floor(n / 100)] + ' hundred' + (r ? ' and ' + wordsEN(r) : ''); }
    if (n < 1000000) { const r = n % 1000; return wordsEN(Math.floor(n / 1000)) + ' thousand' + (r ? (r < 100 ? ' and ' : ' ') + wordsEN(r) : ''); }
    return String(n);
  }
  function ringgitWords(n, lang) {
    return lang === 'en' ? wordsEN(n) + (n === 1 ? ' ringgit' : ' ringgit') : wordsBM(n) + ' ringgit';
  }

  /* ---------- Interface text (BM / EN) ---------- */
  const TEXT = {
    ms: {
      tapToStart: 'Ketik di mana-mana untuk mula',
      welcome: 'Selamat datang ke MyDuit. Halakan wang kertas ke kamera.',
      loading: 'Sedang memuatkan model',
      ready: 'Sedia. Halakan wang kertas ke kamera.',
      noNote: 'Tiada wang kertas',
      holdSteady: 'Pegang wang kertas dengan stabil dan dekat sedikit',
      total: 'Jumlah',
      totalIs: n => 'Jumlah ' + ringgitWords(n, 'ms'),
      totalReset: 'Jumlah dikosongkan',
      modeSingle: 'Mod satu keping',
      modeTotal: 'Mod kira jumlah',
      camError: 'Kamera tidak dapat dibuka. Sila benarkan akses kamera.',
      modelError: 'Model tidak dapat dimuatkan. Semak tetapan model.',
      nothingYet: 'Belum ada wang kertas dikesan',
      langName: 'Bahasa Melayu'
    },
    en: {
      tapToStart: 'Tap anywhere to start',
      welcome: 'Welcome to MyDuit. Point a banknote at the camera.',
      loading: 'Loading the model',
      ready: 'Ready. Point a banknote at the camera.',
      noNote: 'No banknote',
      holdSteady: 'Hold the note steady and a little closer',
      total: 'Total',
      totalIs: n => 'Total ' + ringgitWords(n, 'en'),
      totalReset: 'Total cleared',
      modeSingle: 'Single note mode',
      modeTotal: 'Counting mode',
      camError: 'Camera could not be opened. Please allow camera access.',
      modelError: 'The model could not be loaded. Check the model settings.',
      nothingYet: 'No banknote detected yet',
      langName: 'English'
    }
  };
  const t = (lang, key) => (TEXT[lang] || TEXT.ms)[key];

  /* ---------- Speech (Web Speech API) ---------- */
  let voices = [];
  function refreshVoices() { try { voices = window.speechSynthesis ? speechSynthesis.getVoices() : []; } catch (e) { voices = []; } }
  if (window.speechSynthesis) { refreshVoices(); speechSynthesis.onvoiceschanged = refreshVoices; }

  function pickVoice(lang) {
    if (!voices.length) refreshVoices();
    const prefs = lang === 'en' ? ['en-GB', 'en-US', 'en'] : ['ms-MY', 'ms', 'id-ID', 'id']; // Indonesian is a close fallback for BM
    for (const p of prefs) {
      const v = voices.find(v => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith(p.toLowerCase()));
      if (v) return v;
    }
    return null;
  }
  function speak(text, lang, opts = {}) {
    if (!window.speechSynthesis || opts.enabled === false) return;
    try {
      if (opts.interrupt !== false) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = pickVoice(lang);
      if (v) u.voice = v;
      u.lang = v ? v.lang : (lang === 'en' ? 'en-US' : 'ms-MY');
      u.rate = opts.rate || 1;
      u.volume = 1;
      speechSynthesis.speak(u);
    } catch (e) { console.warn('Speech failed', e); }
  }

  /* ---------- Vibration: RM1 = 1 pulse ... RM100 = 6 pulses ---------- */
  function vibrateFor(value) {
    if (!navigator.vibrate) return;
    const pulses = DENOMS.indexOf(value) + 1;
    const pattern = [];
    for (let i = 0; i < pulses; i++) { pattern.push(120); if (i < pulses - 1) pattern.push(90); }
    try { navigator.vibrate(pattern); } catch (e) { }
  }

  /* ---------- Model loading ---------- */
  function normaliseModelUrl(url) {
    url = (url || '').trim() || DEFAULTS.modelUrl;
    if (/model\.json$/i.test(url)) url = url.replace(/model\.json$/i, '');
    if (!url.endsWith('/')) url += '/';
    return url;
  }
  async function loadModelFromUrl(url) {
    const base = normaliseModelUrl(url);
    const model = await tmImage.load(base + 'model.json', base + 'metadata.json');
    return { model, labels: model.getClassLabels(), source: base };
  }
  async function loadModelFromFiles(fileList) {
    const files = Array.from(fileList);
    const find = re => files.find(f => re.test(f.name));
    const json = find(/^model.*\.json$/i), meta = find(/metadata.*\.json$/i), weights = find(/\.bin$/i);
    if (!json || !meta || !weights) throw new Error('Please select all 3 files: model.json, metadata.json and weights.bin');
    const model = await tmImage.loadFromFiles(json, weights, meta);
    return { model, labels: model.getClassLabels(), source: 'local files' };
  }

  /* ---------- Camera ---------- */
  async function startCamera(video, facing) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('Camera API not available (use HTTPS or localhost)');
    if (video.srcObject) video.srcObject.getTracks().forEach(tr => tr.stop());
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing || 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } }
    });
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    video.muted = true;
    await video.play();
    return stream;
  }

  /* Centre-crop any image/video into a 224 x 224 canvas (what the model was trained on). */
  function toSquare(src, canvas) {
    const w = src.videoWidth || src.naturalWidth || src.width;
    const h = src.videoHeight || src.naturalHeight || src.height;
    const size = Math.min(w, h);
    canvas.width = IMAGE_SIZE; canvas.height = IMAGE_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(src, (w - size) / 2, (h - size) / 2, size, size, 0, 0, IMAGE_SIZE, IMAGE_SIZE);
    return canvas;
  }

  /* Run the model once and return predictions sorted from highest probability. */
  async function classify(model, src, canvas, flip) {
    toSquare(src, canvas);
    const preds = await model.predict(canvas, !!flip);
    return preds.slice().sort((a, b) => b.probability - a.probability);
  }

  /* ---------- Decision logic (shared by the scanner and the tester) ----------
     A result is accepted only when the SAME class stays the top prediction
     with confidence >= threshold for holdMs milliseconds. */
  class StabilityGate {
    constructor(threshold, holdMs) { this.threshold = threshold; this.holdMs = holdMs; this.reset(); }
    reset() { this.cand = null; this.since = 0; }
    /** returns {label, value, prob, stableFor, accepted} */
    update(top, now) {
      const ok = top && top.probability >= this.threshold;
      const label = ok ? top.className : null;
      if (label !== this.cand) { this.cand = label; this.since = now; }
      const stableFor = now - this.since;
      return {
        label, value: label ? parseLabel(label) : null,
        prob: top ? top.probability : 0, stableFor,
        accepted: !!label && stableFor >= this.holdMs
      };
    }
  }

  return {
    DENOMS, IMAGE_SIZE, DEFAULTS, TEXT, t,
    loadSettings, saveSettings, parseLabel, normLabel,
    wordsBM, wordsEN, ringgitWords, speak, vibrateFor, pickVoice,
    normaliseModelUrl, loadModelFromUrl, loadModelFromFiles,
    startCamera, toSquare, classify, StabilityGate
  };
})();

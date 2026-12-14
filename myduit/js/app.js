/* ==========================================================================
   MyDUIT – real-time banknote scanner
   Camera frame → Teachable Machine model → stability check → voice + vibration
   ========================================================================== */
(() => {
  'use strict';
  const M = MyDuit;
  const $ = id => document.getElementById(id);

  /* ---------- Interface labels (buttons, headings) ---------- */
  const UI = {
    ms: {
      placeNote: 'Letak wang kertas di sini', repeat: 'Ulang', modeBtn: 'Mod Jumlah', modeBtnSingle: 'Mod Satu',
      sayTotal: 'Sebut Jumlah', reset: 'Kosongkan', probsTitle: 'Kebarangkalian setiap kelas', history: 'Sejarah',
      evalLink: 'Ujian & Analisis Model', settings: 'Tetapan', modelSource: 'Model (Teachable Machine)',
      modelUrlLbl: 'Pautan model atau folder', loadModel: 'Muat model',
      modelFilesLbl: '…atau pilih 3 fail (model.json, metadata.json, weights.bin)', detection: 'Pengesanan',
      threshold: 'Keyakinan minimum', hold: 'Masa stabil', flip: 'Cermin imej (jika model dilatih dengan webcam)',
      rear: 'Guna kamera belakang', feedback: 'Maklum balas', voice: 'Suara',
      vibrate: 'Getaran (RM1 = 1 getaran … RM100 = 6)', guidance: 'Panduan suara jika tidak jelas',
      showProbs: 'Tunjuk kebarangkalian (untuk demo)', defaults: 'Tetapan asal', close: 'Tutup'
    },
    en: {
      placeNote: 'Place the banknote here', repeat: 'Repeat', modeBtn: 'Count Mode', modeBtnSingle: 'Single Mode',
      sayTotal: 'Say Total', reset: 'Clear', probsTitle: 'Probability of each class', history: 'History',
      evalLink: 'Model Testing & Analysis', settings: 'Settings', modelSource: 'Model (Teachable Machine)',
      modelUrlLbl: 'Model link or folder', loadModel: 'Load model',
      modelFilesLbl: '…or choose the 3 files (model.json, metadata.json, weights.bin)', detection: 'Detection',
      threshold: 'Minimum confidence', hold: 'Stable time', flip: 'Mirror image (if the model was trained with a webcam)',
      rear: 'Use rear camera', feedback: 'Feedback', voice: 'Voice',
      vibrate: 'Vibration (RM1 = 1 pulse … RM100 = 6)', guidance: 'Spoken tips when unclear',
      showProbs: 'Show probabilities (for demo)', defaults: 'Reset settings', close: 'Close'
    }
  };

  /* ---------- State ---------- */
  const S = M.loadSettings();
  const params = new URLSearchParams(location.search);
  const DEMO = params.has('demo');
  if (params.get('model')) S.modelUrl = params.get('model');

  let model = null, labels = [];
  let running = false, busy = false, lastPredAt = 0;
  const gate = new M.StabilityGate(S.threshold, S.holdMs);
  let announced = null;        // value currently "on screen" (stops repeating the same note)
  let absentSince = 0;         // when the note was removed
  let unclearSince = 0, lastGuidanceAt = 0;
  let lastSpoken = '';
  let total = 0, count = 0;
  const history = [];
  let demoKey = null;          // demo-mode simulated class
  const PREDICT_EVERY_MS = 120;

  const video = $('video'), frame = $('frame');

  /* ---------- Language ---------- */
  function applyLang() {
    document.documentElement.lang = S.lang;
    $('btnLang').textContent = S.lang === 'ms' ? 'BM' : 'EN';
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const v = M.t(S.lang, el.dataset.i18n); if (typeof v === 'string') el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-ui]').forEach(el => {
      const v = UI[S.lang][el.dataset.i18nUi]; if (v) el.textContent = v;
    });
    updateModeUI();
    if (announced) showResult(announced, null); else $('resultWords').textContent = M.t(S.lang, 'nothingYet');
  }

  /* ---------- Speaking helpers ---------- */
  function say(text, opts) {
    lastSpoken = text;
    M.speak(text, S.lang, Object.assign({ enabled: S.voice }, opts || {}));
  }
  function valueWords(v) { return M.ringgitWords(v, S.lang); }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  /* ---------- Results ---------- */
  function showResult(value, prob) {
    $('resultValue').textContent = 'RM' + value;
    $('resultWords').textContent = cap(valueWords(value));
    if (prob != null) setConf(prob);
  }
  function setConf(p) {
    const pct = Math.round(p * 100);
    $('confBar').style.width = pct + '%';
    $('confBar').classList.toggle('low', p < S.threshold);
    $('confText').textContent = (S.lang === 'ms' ? 'Keyakinan ' : 'Confidence ') + pct + '%';
  }

  function announce(value, prob) {
    announced = value;
    showResult(value, prob);
    let text = cap(valueWords(value));
    if (S.mode === 'total') {
      total += value; count += 1; updateTotal();
      text += '. ' + M.t(S.lang, 'totalIs')(total);
    }
    say(text);
    if (S.vibrate) M.vibrateFor(value);
    history.unshift({ value, prob, time: new Date() });
    if (history.length > 8) history.pop();
    renderHistory();
    document.body.classList.remove('flash'); void document.body.offsetWidth; document.body.classList.add('flash');
  }

  function renderHistory() {
    $('historyList').innerHTML = history.map(h =>
      `<li><b>RM${h.value}</b> <span class="muted">${Math.round(h.prob * 100)}% · ${h.time.toLocaleTimeString()}</span></li>`).join('');
  }
  function updateTotal() {
    $('totalValue').textContent = 'RM' + total;
    $('totalCount').textContent = '(' + count + ' ' + (S.lang === 'ms' ? 'keping' : (count === 1 ? 'note' : 'notes')) + ')';
  }
  function updateModeUI() {
    const tot = S.mode === 'total';
    $('totalBox').hidden = !tot; $('btnTotal').hidden = !tot; $('btnReset').hidden = !tot;
    $('btnMode').querySelector('[data-i18n-ui]').textContent = tot ? UI[S.lang].modeBtnSingle : UI[S.lang].modeBtn;
    $('btnMode').querySelector('.ico').textContent = tot ? '1️⃣' : '➕';
    updateTotal();
  }
  function renderProbs(preds) {
    if (!S.showProbs) return;
    $('probsList').innerHTML = preds.map(p => {
      const pct = (p.probability * 100).toFixed(1);
      return `<div class="prob-row"><span>${escapeHtml(p.className)}</span><div class="prob-track"><div style="width:${pct}%"></div></div><span>${pct}%</span></div>`;
    }).join('');
  }
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Prediction loop ---------- */
  async function getPredictions() {
    if (DEMO) {
      const names = labels;
      return names.map(n => {
        const v = M.parseLabel(n);
        const hit = demoKey === null ? v === null : v === demoKey;
        return { className: n, probability: hit ? 0.95 : 0.05 / (names.length - 1) };
      }).sort((a, b) => b.probability - a.probability);
    }
    return M.classify(model, video, frame, S.flip);
  }

  async function loop(ts) {
    if (!running) return;
    requestAnimationFrame(loop);
    if (busy || ts - lastPredAt < PREDICT_EVERY_MS) return;
    if (!DEMO && (!model || video.readyState < 2)) return;
    busy = true; lastPredAt = ts;
    try {
      const preds = await getPredictions();
      handlePredictions(preds, performance.now());
    } catch (e) { console.error(e); }
    busy = false;
  }

  function handlePredictions(preds, now) {
    renderProbs(preds);
    const top = preds[0];
    const g = gate.update(top, now);
    const topValue = M.parseLabel(top.className);

    if (topValue !== null) setConf(top.probability);

    // 1) Accepted, stable result for a banknote → announce once
    if (g.accepted && g.value !== null) {
      absentSince = 0; unclearSince = 0;
      if (g.value !== announced) announce(g.value, g.prob);
      return;
    }

    // 2) Confident "no note" (background class) → allow the same note to be announced again later
    if (topValue === null && top.probability >= 0.6) {
      unclearSince = 0;
      if (!absentSince) absentSince = now;
      if (announced !== null && now - absentSince > 700) {
        announced = null;
        $('resultValue').textContent = '—';
        $('resultWords').textContent = M.t(S.lang, 'noNote');
        $('confBar').style.width = '0%'; $('confText').textContent = '';
      }
      return;
    }

    // 3) A note seems present but the model is unsure → spoken guidance (not too often)
    if (topValue !== null && top.probability < S.threshold) {
      absentSince = 0;
      if (!unclearSince) unclearSince = now;
      if (S.guidance && now - unclearSince > 2500 && now - lastGuidanceAt > 6000) {
        lastGuidanceAt = now;
        say(M.t(S.lang, 'holdSteady'), { interrupt: false });
      }
    }
  }

  /* ---------- Start-up ---------- */
  async function start() {
    $('startOverlay').hidden = true;
    say(M.t(S.lang, 'welcome'));
    $('camStatus').textContent = M.t(S.lang, 'loading') + '…';

    try {
      if (DEMO) {
        labels = ['RM1', 'RM5', 'RM10', 'RM20', 'RM50', 'RM100', 'No Note'];
        $('demoBanner').hidden = false;
        $('modelInfo').textContent = 'Demo mode';
      } else {
        await loadModel(() => M.loadModelFromUrl(S.modelUrl));
      }
    } catch (e) {
      console.error(e);
      $('camStatus').textContent = M.t(S.lang, 'modelError');
      say(M.t(S.lang, 'modelError'));
      openSettings();
    }

    try {
      await M.startCamera(video, S.facing);
      video.classList.toggle('mirror', S.facing === 'user');
      if ($('camStatus').textContent.indexOf('…') > -1) $('camStatus').textContent = '';
    } catch (e) {
      console.error(e);
      if (!DEMO) { $('camStatus').textContent = M.t(S.lang, 'camError'); say(M.t(S.lang, 'camError')); }
    }
    running = true;
    requestAnimationFrame(loop);
  }

  async function loadModel(loader) {
    $('modelMsg').textContent = M.t(S.lang, 'loading') + '…';
    const res = await loader();
    model = res.model; labels = res.labels;
    gate.reset(); announced = null;
    const valid = labels.filter(l => M.parseLabel(l) !== null);
    const info = `${labels.length} classes: ${labels.join(', ')}`;
    $('modelInfo').textContent = 'Model: ' + res.source + ' · ' + labels.length + ' classes';
    $('modelMsg').textContent = '✔ ' + info + (valid.length < labels.length ? '' : ' ⚠ Tip: add a "No Note" class');
    $('camStatus').textContent = '';
    return res;
  }

  /* ---------- Settings dialog ---------- */
  function fillSettings() {
    $('setModelUrl').value = S.modelUrl;
    $('setThreshold').value = S.threshold; $('thVal').textContent = Math.round(S.threshold * 100) + '%';
    $('setHold').value = S.holdMs; $('holdVal').textContent = (S.holdMs / 1000).toFixed(1) + ' s';
    $('setFlip').checked = S.flip; $('setRear').checked = S.facing === 'environment';
    $('setVoice').checked = S.voice; $('setVibrate').checked = S.vibrate;
    $('setGuidance').checked = S.guidance; $('setProbs').checked = S.showProbs;
  }
  function openSettings() { fillSettings(); const d = $('settingsDlg'); if (!d.open) d.showModal(); }
  function persist() { M.saveSettings(S); }

  $('btnSettings').onclick = openSettings;
  $('setThreshold').oninput = e => { S.threshold = +e.target.value; gate.threshold = S.threshold; $('thVal').textContent = Math.round(S.threshold * 100) + '%'; persist(); };
  $('setHold').oninput = e => { S.holdMs = +e.target.value; gate.holdMs = S.holdMs; $('holdVal').textContent = (S.holdMs / 1000).toFixed(1) + ' s'; persist(); };
  $('setFlip').onchange = e => { S.flip = e.target.checked; persist(); };
  $('setRear').onchange = async e => {
    S.facing = e.target.checked ? 'environment' : 'user'; persist();
    try { await M.startCamera(video, S.facing); video.classList.toggle('mirror', S.facing === 'user'); } catch (err) { console.error(err); }
  };
  $('setVoice').onchange = e => { S.voice = e.target.checked; persist(); };
  $('setVibrate').onchange = e => { S.vibrate = e.target.checked; persist(); };
  $('setGuidance').onchange = e => { S.guidance = e.target.checked; persist(); };
  $('setProbs').onchange = e => { S.showProbs = e.target.checked; $('probsBox').hidden = !S.showProbs; persist(); };
  $('btnLoadUrl').onclick = async () => {
    try {
      await loadModel(() => M.loadModelFromUrl($('setModelUrl').value));
      S.modelUrl = M.normaliseModelUrl($('setModelUrl').value); persist();
      say(M.t(S.lang, 'ready'));
    } catch (e) { console.error(e); $('modelMsg').textContent = '✖ ' + (e.message || e); }
  };
  $('setModelFiles').onchange = async e => {
    try { await loadModel(() => M.loadModelFromFiles(e.target.files)); say(M.t(S.lang, 'ready')); }
    catch (err) { console.error(err); $('modelMsg').textContent = '✖ ' + (err.message || err); }
  };
  $('btnDefaults').onclick = () => {
    const keepUrl = S.modelUrl;
    Object.assign(S, M.DEFAULTS, { modelUrl: keepUrl, lang: S.lang });
    gate.threshold = S.threshold; gate.holdMs = S.holdMs; persist(); fillSettings();
    $('probsBox').hidden = !S.showProbs;
  };

  /* ---------- Controls ---------- */
  function repeat() {
    if (announced) say(cap(valueWords(announced)) + (S.mode === 'total' ? '. ' + M.t(S.lang, 'totalIs')(total) : ''));
    else say(M.t(S.lang, 'nothingYet'));
  }
  function toggleMode() {
    S.mode = S.mode === 'total' ? 'single' : 'total'; persist(); updateModeUI();
    say(M.t(S.lang, S.mode === 'total' ? 'modeTotal' : 'modeSingle'));
  }
  function sayTotal() { say(M.t(S.lang, 'totalIs')(total) + (S.lang === 'ms' ? ', ' + count + ' keping' : ', ' + count + (count === 1 ? ' note' : ' notes'))); }
  function resetTotal() { total = 0; count = 0; updateTotal(); say(M.t(S.lang, 'totalReset')); }
  function toggleLang() { S.lang = S.lang === 'ms' ? 'en' : 'ms'; persist(); applyLang(); say(M.t(S.lang, 'langName')); }

  $('btnRepeat').onclick = repeat;
  $('cameraWrap').onclick = repeat;
  $('btnMode').onclick = toggleMode;
  $('btnTotal').onclick = sayTotal;
  $('btnReset').onclick = resetTotal;
  $('btnLang').onclick = toggleLang;
  $('startOverlay').onclick = start;

  // Long-press anywhere on the camera = reset total (handy for blind users)
  let pressTimer = null;
  $('cameraWrap').addEventListener('pointerdown', () => { pressTimer = setTimeout(() => { pressTimer = null; if (S.mode === 'total') resetTotal(); }, 900); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('cameraWrap').addEventListener(ev, () => { if (pressTimer) clearTimeout(pressTimer); }));

  // Keyboard shortcuts (laptop demo): Space repeat · M mode · T total · R reset · L language
  document.addEventListener('keydown', e => {
    if ($('settingsDlg').open || e.target.tagName === 'INPUT') return;
    if (!$('startOverlay').hidden && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); start(); return; }
    if (DEMO && /^[0-6]$/.test(e.key)) { demoKey = e.key === '0' ? null : M.DENOMS[+e.key - 1]; return; }
    const k = e.key.toLowerCase();
    if (k === ' ') { e.preventDefault(); repeat(); }
    else if (k === 'm') toggleMode();
    else if (k === 't') sayTotal();
    else if (k === 'r') resetTotal();
    else if (k === 'l') toggleLang();
  });

  /* ---------- Init ---------- */
  $('probsBox').hidden = !S.showProbs;
  applyLang();
  if (location.protocol === 'file:') {
    $('camStatus').textContent = 'Open through a web server (Live Server / GitHub Pages), not by double-clicking the file.';
  }
  // expose for automated testing
  window.__myduit = { handlePredictions, state: () => ({ announced, total, count, lastSpoken }) };
})();

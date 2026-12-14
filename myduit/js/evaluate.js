/* ==========================================================================
   MyDUIT – Model testing & performance analysis
   Live camera trials + held-out image test set → confusion matrix, accuracy,
   precision / recall / F1, response time, accuracy per test condition.
   ========================================================================== */
(() => {
  'use strict';
  const M = MyDuit;
  const $ = id => document.getElementById(id);
  const NO_DECISION = 'No decision';
  const STORE = 'myduit.trials.v1';

  const S = M.loadSettings();
  let model = null, labels = [];
  let actual = null, camOn = false, liveBusy = false, trialRunning = false;
  let trials = loadTrials();
  const video = $('video'), frame = $('frame');

  /* ---------- Storage ---------- */
  function loadTrials() { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { return []; } }
  function saveTrials() { try { localStorage.setItem(STORE, JSON.stringify(trials)); } catch (e) { } }

  /* ---------- Settings ---------- */
  $('modelUrl').value = S.modelUrl;
  $('evThreshold').value = S.threshold;
  $('evHold').value = S.holdMs;
  $('evFlip').checked = S.flip;
  $('evRear').checked = S.facing === 'environment';
  const threshold = () => +$('evThreshold').value || 0.85;
  const holdMs = () => +$('evHold').value || 0;
  const windowMs = () => Math.max(+$('evWindow').value || 4000, holdMs() + 500);

  /* ---------- Model ---------- */
  async function useModel(loader) {
    $('modelStatus').textContent = 'Loading…';
    try {
      const r = await loader();
      model = r.model; labels = r.labels;
      $('modelStatus').innerHTML = `✔ Loaded from <b>${esc(r.source)}</b> – ${labels.length} classes: ${labels.map(esc).join(', ')}`;
      buildActualButtons();
      $('btnTrial').disabled = false;
      render();
    } catch (e) {
      console.error(e);
      $('modelStatus').textContent = '✖ ' + (e.message || e) + ' – check the link / files.';
    }
  }
  $('btnLoad').onclick = () => useModel(() => M.loadModelFromUrl($('modelUrl').value));
  $('modelFiles').onchange = e => useModel(() => M.loadModelFromFiles(e.target.files));

  function buildActualButtons() {
    const box = $('actualBtns'); box.innerHTML = '';
    labels.forEach((l, i) => {
      const b = document.createElement('button');
      b.className = 'act'; b.textContent = l; b.title = 'Shortcut: ' + (i + 1);
      b.onclick = () => selectActual(l);
      box.appendChild(b);
    });
    if (actual && !labels.includes(actual)) actual = null;
    selectActual(actual || labels[0]);
  }
  function selectActual(l) {
    actual = l;
    document.querySelectorAll('.act').forEach(b => b.classList.toggle('on', b.textContent === l));
  }

  /* ---------- Camera + live preview ---------- */
  async function startCam() {
    try {
      await M.startCamera(video, $('evRear').checked ? 'environment' : 'user');
      camOn = true; $('btnCam').textContent = 'Restart camera';
      requestAnimationFrame(livePreview);
    } catch (e) { $('liveTop').textContent = 'Camera error: ' + (e.message || e); }
  }
  $('btnCam').onclick = startCam;
  $('evRear').onchange = () => { if (camOn) startCam(); };

  async function livePreview() {
    if (!camOn) return;
    requestAnimationFrame(livePreview);
    if (!model || liveBusy || trialRunning || video.readyState < 2) return;
    liveBusy = true;
    try {
      const p = await M.classify(model, video, frame, $('evFlip').checked);
      $('liveTop').textContent = `${p[0].className} · ${(p[0].probability * 100).toFixed(1)}%`;
    } catch (e) { }
    liveBusy = false;
  }

  /* ---------- One live trial ----------
     Uses the SAME decision rule as the scanner (threshold + stable time).
     Response time = time from trial start until the result is accepted. */
  async function runTrial() {
    if (!model || trialRunning) return;
    if (!camOn) { await startCam(); if (!camOn) return; }
    if (!actual) { $('trialMsg').textContent = 'Choose the actual note first.'; return; }
    trialRunning = true; $('btnTrial').disabled = true;
    const gate = new M.StabilityGate(threshold(), holdMs());
    const start = performance.now(), win = windowMs();
    let decided = null, lastTop = null;
    $('trialMsg').textContent = `Testing ${actual}… hold the note in the frame`;

    while (performance.now() - start < win) {
      const now = performance.now();
      $('trialProg').style.width = Math.min(100, (now - start) / win * 100) + '%';
      if (video.readyState >= 2) {
        const p = await M.classify(model, video, frame, $('evFlip').checked);
        lastTop = p[0];
        $('liveTop').textContent = `${p[0].className} · ${(p[0].probability * 100).toFixed(1)}%`;
        const g = gate.update(p[0], performance.now());
        if (g.accepted) { decided = { label: g.label, prob: g.prob, time: performance.now() - start }; break; }
      }
      await new Promise(r => setTimeout(r, 60));
    }
    $('trialProg').style.width = '0%';

    const trial = {
      id: Date.now(), method: 'live', actual,
      predicted: decided ? decided.label : NO_DECISION,
      confidence: decided ? +decided.prob.toFixed(4) : (lastTop ? +lastTop.probability.toFixed(4) : 0),
      timeMs: decided ? Math.round(decided.time) : null,
      condition: conditionValue(), tester: $('tester').value.trim(),
      threshold: threshold(), holdMs: holdMs(), at: new Date().toISOString()
    };
    trials.push(trial); saveTrials(); render();
    const ok = trial.predicted === trial.actual;
    $('trialMsg').innerHTML = `${ok ? '✔ Correct' : '✖ Wrong'} – actual <b>${esc(trial.actual)}</b>, predicted <b>${esc(trial.predicted)}</b>` +
      (trial.timeMs != null ? ` in ${(trial.timeMs / 1000).toFixed(2)} s` : '');
    $('trialMsg').className = 'status ' + (ok ? 'good' : 'bad');
    trialRunning = false; $('btnTrial').disabled = false;
  }
  $('btnTrial').onclick = runTrial;

  function conditionValue() {
    const v = $('condition').value;
    return v === '__custom' ? ($('conditionCustom').value.trim() || 'Custom') : v;
  }
  $('condition').onchange = () => { $('conditionCustom').hidden = $('condition').value !== '__custom'; };

  document.addEventListener('keydown', e => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'Enter') { e.preventDefault(); runTrial(); }
    else if (/^[1-9]$/.test(e.key) && labels[+e.key - 1]) selectActual(labels[+e.key - 1]);
  });

  /* ---------- Held-out image test set ---------- */
  function labelFromPath(path) {
    const parts = path.split('/');
    const fileName = parts.pop();
    const byNorm = labels.map(l => ({ l, n: M.normLabel(l) }));
    // 1) a folder whose name equals a class name
    for (let i = parts.length - 1; i >= 0; i--) {
      const hit = byNorm.find(x => x.n === M.normLabel(parts[i]));
      if (hit) {
        const cond = parts.slice(i + 1).join(' / ');
        return { label: hit.l, condition: cond || 'Image test set' };
      }
    }
    // 2) file name prefix, e.g. "RM10_001.jpg", "RM 10 - 02.png", "No Note_3.jpg"
    //    Compare the first k words of the name (longest first) so RM100_1 is never read as RM10.
    const tokens = fileName.replace(/\.[^.]+$/, '').toLowerCase().split(/[\s_\-.()]+/).filter(Boolean);
    for (let k = tokens.length; k >= 1; k--) {
      const head = tokens.slice(0, k).join('');
      const hit = byNorm.find(x => x.n === head);
      if (hit) return { label: hit.l, condition: 'Image test set' };
    }
    return null;
  }

  function loadImage(file) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('Cannot read ' + file.name));
      img.src = URL.createObjectURL(file);
    });
  }

  async function testImages(fileList) {
    if (!model) { $('imgMsg').textContent = 'Load the model first.'; return; }
    const files = Array.from(fileList).filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp)$/i.test(f.name));
    let done = 0, skipped = [], added = 0;
    $('imgMsg').textContent = `Testing ${files.length} images…`;
    for (const f of files) {
      const path = f.webkitRelativePath || f.name;
      const info = labelFromPath(path);
      if (!info) { skipped.push(path); done++; $('imgProg').style.width = (done / files.length * 100) + '%'; continue; }
      try {
        const img = await loadImage(f);
        const t0 = performance.now();
        const p = await M.classify(model, img, frame, $('evFlip').checked);
        const ms = performance.now() - t0;
        URL.revokeObjectURL(img.src);
        trials.push({
          id: Date.now() + Math.random(), method: 'image', actual: info.label,
          predicted: p[0].className, confidence: +p[0].probability.toFixed(4),
          timeMs: Math.round(ms), condition: info.condition, tester: '', file: path,
          threshold: null, holdMs: null, at: new Date().toISOString()
        });
        added++;
      } catch (e) { skipped.push(path); }
      done++;
      $('imgProg').style.width = (done / files.length * 100) + '%';
      if (done % 10 === 0) await new Promise(r => setTimeout(r, 0));
    }
    saveTrials(); render();
    $('imgProg').style.width = '0%';
    $('imgMsg').innerHTML = `✔ Tested ${added} images.` + (skipped.length ? ` Skipped ${skipped.length} (label not recognised): <span class="muted">${skipped.slice(0, 5).map(esc).join(', ')}${skipped.length > 5 ? '…' : ''}</span>` : '');
  }
  $('imgFolder').onchange = e => testImages(e.target.files);
  $('imgFiles').onchange = e => testImages(e.target.files);

  /* ---------- Metrics ---------- */
  function filtered() {
    const m = $('fMethod').value, c = $('fCond').value;
    return trials.filter(t => (!m || t.method === m) && (!c || t.condition === c));
  }
  function classList(data) {
    const set = new Set(labels);
    data.forEach(t => { set.add(t.actual); });
    const rows = Array.from(set);
    const cols = rows.slice();
    data.forEach(t => { if (!cols.includes(t.predicted)) cols.push(t.predicted); });
    // keep "No decision" as the last column
    cols.sort((a, b) => (a === NO_DECISION) - (b === NO_DECISION));
    return { rows, cols };
  }
  function compute(data) {
    const { rows, cols } = classList(data);
    const cm = {}; rows.forEach(r => { cm[r] = {}; cols.forEach(c => cm[r][c] = 0); });
    data.forEach(t => { cm[t.actual][t.predicted] = (cm[t.actual][t.predicted] || 0) + 1; });
    const per = rows.map(r => {
      const tp = cm[r][r] || 0;
      const support = cols.reduce((s, c) => s + cm[r][c], 0);
      const predCount = rows.reduce((s, rr) => s + (cm[rr][r] || 0), 0);
      const recall = support ? tp / support : null;
      const precision = predCount ? tp / predCount : null;
      // F1 = 0 when a class with test samples is never predicted correctly
      const f1 = !support ? null : (precision && recall ? 2 * precision * recall / (precision + recall) : 0);
      const times = data.filter(t => t.method === 'live' && t.actual === r && t.timeMs != null && t.predicted === r).map(t => t.timeMs);
      return { label: r, support, tp, recall, precision, f1, avgMs: times.length ? avg(times) : null };
    });
    const correct = data.filter(t => t.actual === t.predicted).length;
    const withF1 = per.filter(p => p.support && p.f1 != null);
    const liveTimes = data.filter(t => t.method === 'live' && t.timeMs != null).map(t => t.timeMs);
    return {
      rows, cols, cm, per, n: data.length, correct,
      accuracy: data.length ? correct / data.length : null,
      macroF1: withF1.length ? avg(withF1.map(p => p.f1)) : null,
      avgLiveMs: liveTimes.length ? avg(liveTimes) : null,
      noDecision: data.filter(t => t.predicted === NO_DECISION).length
    };
  }
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  const pct = v => v == null ? '–' : (v * 100).toFixed(1) + '%';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Render ---------- */
  function render() {
    // condition filter options
    const conds = Array.from(new Set(trials.map(t => t.condition))).sort();
    const sel = $('fCond'), cur = sel.value;
    sel.innerHTML = '<option value="">All</option>' + conds.map(c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');

    const data = filtered();
    const R = compute(data);

    $('tiles').innerHTML = [
      ['Tests', R.n],
      ['Accuracy', pct(R.accuracy)],
      ['Correct', `${R.correct} / ${R.n}`],
      ['Macro F1', pct(R.macroF1)],
      ['Avg. response (live)', R.avgLiveMs == null ? '–' : (R.avgLiveMs / 1000).toFixed(2) + ' s'],
      ['No decision', R.noDecision]
    ].map(([k, v]) => `<div class="tile"><span>${k}</span><b>${v}</b></div>`).join('');

    // confusion matrix
    if (!R.n) { $('cm').innerHTML = '<p class="muted">No results yet.</p>'; }
    else {
      const max = Math.max(1, ...R.rows.map(r => Math.max(...R.cols.map(c => R.cm[r][c]))));
      let h = '<table class="cm"><thead><tr><th>Actual \\ Predicted</th>' + R.cols.map(c => `<th>${esc(c)}</th>`).join('') + '<th>Total</th></tr></thead><tbody>';
      R.rows.forEach(r => {
        const rowTotal = R.cols.reduce((s, c) => s + R.cm[r][c], 0);
        h += `<tr><th>${esc(r)}</th>` + R.cols.map(c => {
          const v = R.cm[r][c]; const a = v / max;
          const diag = r === c;
          const bg = v ? (diag ? `rgba(22,163,74,${0.15 + a * 0.75})` : `rgba(220,38,38,${0.15 + a * 0.75})`) : 'transparent';
          return `<td style="background:${bg};${a > .55 ? 'color:#fff' : ''}">${v || ''}</td>`;
        }).join('') + `<td class="tot">${rowTotal}</td></tr>`;
      });
      h += '</tbody></table>';
      $('cm').innerHTML = h;
    }

    // per class
    $('perClass').innerHTML = R.n ? '<table><thead><tr><th>Class</th><th>Tests</th><th>Correct</th><th>Accuracy (recall)</th><th>Precision</th><th>F1</th><th>Avg live time</th></tr></thead><tbody>' +
      R.per.filter(p => p.support).map(p => `<tr><th>${esc(p.label)}</th><td>${p.support}</td><td>${p.tp}</td><td>${pct(p.recall)}</td><td>${pct(p.precision)}</td><td>${pct(p.f1)}</td><td>${p.avgMs == null ? '–' : (p.avgMs / 1000).toFixed(2) + ' s'}</td></tr>`).join('') +
      '</tbody></table>' : '<p class="muted">No results yet.</p>';

    // per condition (ignores the condition filter)
    const m = $('fMethod').value;
    const byCond = {};
    trials.filter(t => !m || t.method === m).forEach(t => {
      const k = t.condition; byCond[k] = byCond[k] || { n: 0, c: 0, times: [] };
      byCond[k].n++; if (t.actual === t.predicted) byCond[k].c++;
      if (t.method === 'live' && t.timeMs != null) byCond[k].times.push(t.timeMs);
    });
    const ck = Object.keys(byCond).sort();
    $('perCond').innerHTML = ck.length ? '<table><thead><tr><th>Condition</th><th>Tests</th><th>Correct</th><th>Accuracy</th><th>Avg response</th></tr></thead><tbody>' +
      ck.map(k => { const v = byCond[k]; return `<tr><th>${esc(k)}</th><td>${v.n}</td><td>${v.c}</td><td>${pct(v.c / v.n)}</td><td>${v.times.length ? (avg(v.times) / 1000).toFixed(2) + ' s' : '–'}</td></tr>`; }).join('') +
      '</tbody></table>' : '<p class="muted">No results yet.</p>';

    // log (latest 200)
    $('logCount').textContent = `(${data.length})`;
    $('log').innerHTML = data.length ? '<table><thead><tr><th>#</th><th>Method</th><th>Actual</th><th>Predicted</th><th>Conf.</th><th>Time</th><th>Condition</th><th>Tester / file</th></tr></thead><tbody>' +
      data.slice(-200).reverse().map((t, i) => `<tr class="${t.actual === t.predicted ? 'ok' : 'no'}"><td>${data.length - i}</td><td>${t.method}</td><td>${esc(t.actual)}</td><td>${esc(t.predicted)}</td><td>${(t.confidence * 100).toFixed(1)}%</td><td>${t.timeMs == null ? '–' : (t.timeMs / 1000).toFixed(2) + ' s'}</td><td>${esc(t.condition)}</td><td>${esc(t.tester || t.file || '')}</td></tr>`).join('') +
      '</tbody></table>' : '<p class="muted">No trials yet.</p>';
    return R;
  }
  $('fMethod').onchange = render;
  $('fCond').onchange = render;

  /* ---------- Export ---------- */
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const toCsv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\n');

  $('btnCsv').onclick = () => {
    const rows = [['no', 'method', 'actual', 'predicted', 'correct', 'confidence', 'response_time_s', 'condition', 'tester', 'file', 'threshold', 'stable_time_ms', 'timestamp']];
    filtered().forEach((t, i) => rows.push([i + 1, t.method, t.actual, t.predicted, t.actual === t.predicted ? 1 : 0, t.confidence,
      t.timeMs == null ? '' : (t.timeMs / 1000).toFixed(3), t.condition, t.tester, t.file || '', t.threshold, t.holdMs, t.at]));
    download('myduit_trials.csv', toCsv(rows));
  };
  $('btnSumCsv').onclick = () => {
    const R = compute(filtered());
    const rows = [['MyDUIT performance summary'], ['Tests', R.n], ['Accuracy', pct(R.accuracy)], ['Macro F1', pct(R.macroF1)],
      ['Average live response (s)', R.avgLiveMs == null ? '' : (R.avgLiveMs / 1000).toFixed(2)], ['No decision', R.noDecision], [],
      ['Confusion matrix (rows = actual, columns = predicted)'], ['Actual \\ Predicted', ...R.cols]];
    R.rows.forEach(r => rows.push([r, ...R.cols.map(c => R.cm[r][c])]));
    rows.push([], ['Class', 'Tests', 'Correct', 'Accuracy (recall)', 'Precision', 'F1']);
    R.per.filter(p => p.support).forEach(p => rows.push([p.label, p.support, p.tp, pct(p.recall), pct(p.precision), pct(p.f1)]));
    download('myduit_summary.csv', toCsv(rows));
  };

  /* Confusion matrix as an image for the report / slides */
  $('btnPng').onclick = () => {
    const R = compute(filtered());
    if (!R.n) return;
    const cell = 64, left = 150, top = 120, cols = R.cols.length, rows = R.rows.length;
    const W = left + cols * cell + 30, H = top + rows * cell + 80;
    const cv = $('cmCanvas'), scale = 2;
    cv.width = W * scale; cv.height = H * scale;
    const g = cv.getContext('2d'); g.scale(scale, scale);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#111'; g.font = 'bold 18px Arial'; g.textAlign = 'left';
    g.fillText('MyDUIT – Confusion Matrix', 16, 30);
    g.font = '13px Arial'; g.fillStyle = '#555';
    g.fillText(`${R.n} tests · accuracy ${pct(R.accuracy)} · macro F1 ${pct(R.macroF1)}`, 16, 52);
    g.font = 'bold 13px Arial'; g.fillStyle = '#111'; g.textAlign = 'center';
    g.fillText('Predicted', left + cols * cell / 2, 78);
    g.save(); g.translate(18, top + rows * cell / 2); g.rotate(-Math.PI / 2); g.fillText('Actual', 0, 0); g.restore();
    const max = Math.max(1, ...R.rows.map(r => Math.max(...R.cols.map(c => R.cm[r][c]))));
    g.font = '12px Arial';
    R.cols.forEach((c, j) => { g.fillStyle = '#111'; g.fillText(c.length > 9 ? c.slice(0, 9) + '…' : c, left + j * cell + cell / 2, top - 10); });
    R.rows.forEach((r, i) => {
      g.textAlign = 'right'; g.fillStyle = '#111'; g.font = '12px Arial';
      g.fillText(r.length > 14 ? r.slice(0, 14) + '…' : r, left - 10, top + i * cell + cell / 2 + 4);
      R.cols.forEach((c, j) => {
        const v = R.cm[r][c], a = v / max, x = left + j * cell, y = top + i * cell;
        g.fillStyle = v ? `rgba(37,99,235,${0.08 + a * 0.85})` : '#f6f7f9';
        g.fillRect(x, y, cell, cell);
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x, y, cell, cell);
        if (v) { g.fillStyle = a > .5 ? '#fff' : '#111'; g.textAlign = 'center'; g.font = 'bold 16px Arial'; g.fillText(v, x + cell / 2, y + cell / 2 + 6); }
      });
    });
    cv.toBlob(b => download('myduit_confusion_matrix.png', b, 'image/png'));
  };

  $('btnUndo').onclick = () => { trials.pop(); saveTrials(); render(); };
  $('btnClear').onclick = () => {
    if (!trials.length) return;
    if (confirm('Delete all ' + trials.length + ' saved results?')) { trials = []; saveTrials(); render(); }
  };

  /* ---------- Init ---------- */
  render();
  if (location.protocol === 'file:') $('modelStatus').textContent = 'Open this page through a web server (Live Server / GitHub Pages) so the camera and model can load.';
  else useModel(() => M.loadModelFromUrl(S.modelUrl)).then(() => { if (!model) $('modelStatus').textContent = 'No model found at ' + S.modelUrl + ' – paste your Teachable Machine link above.'; });
  window.__myduitEval = { compute, labelFromPath, trials: () => trials, render };
})();

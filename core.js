// Rezonancia — shared engine: voice analysis, calibration, deterministic stepping,
// recording / restore / replay, voice profile, spectrum HUD, image & video export.
export const STEP = 1 / 30;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export function seeded(seed){
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const NOTES = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','B','H'];
const midiOf = hz => Math.round(12 * Math.log2(hz / 440) + 69);
export const noteName = hz => { if(!hz) return ''; const m = midiOf(hz); return NOTES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); };
const P0 = Math.log2(85), P1 = Math.log2(520);
export const hzToT = hz => clamp((Math.log2(hz) - P0) / (P1 - P0));
export const tToHz = t => 2 ** (P0 + t * (P1 - P0));
const F0 = 60, F1 = 8000, NSPEC = 112, LF = Math.log(F1 / F0);
const $ = id => document.getElementById(id);
const store = {
  get(k){ try{ return JSON.parse(localStorage.getItem(k)); }catch{ return null; } },
  set(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); return true; }catch{ return false; } },
  del(k){ try{ localStorage.removeItem(k); }catch{} }
};
const b64 = u8 => { let s = ''; for(let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const fmtTime = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };

const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  reset: I('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
  replay: I('<path d="M7 5v14l11-7z"/>'),
  video: I('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>'),
  grid: I('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>'),
  close: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  save: I('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19h14"/>'),
};

export function createApp(M){
  const deterministic = !!M.deterministic, KEY = 'rez-' + M.id;
  /* ---------- HUD markup ---------- */
  const hud = $('hud');
  hud.innerHTML = `
    <div class="meter"><button class="mtag" id="scopeTag" aria-label="Prepnúť vlnu a spektrum"></button><button class="pitch" id="pitch" aria-label="Profil hlasu">—</button></div>
    <canvas class="scope" id="scope"></canvas>
    <div class="controls">
      <button class="ctl" id="resetBtn" aria-label="Začať nanovo" title="Začať nanovo">${ICON.reset}</button>
      <button class="ctl mic" id="orb"><span class="dot" id="dot"></span><span id="orbLabel">Počúvam</span></button>
      <div class="ctl-group">
        ${deterministic ? `<button class="ctl" id="replayBtn" aria-label="Prehrať rast" title="Prehrať rast">${ICON.replay}</button>` : ''}
        <button class="ctl" id="videoBtn" aria-label="Nahrať 10 s video" title="Nahrať 10 s video">${ICON.video}<span class="vlab" id="videoLbl"></span></button>
        <button class="ctl" id="saveBtn" aria-label="Uložiť obrázok" title="Uložiť obrázok">${ICON.save}</button>
      </div>
    </div>`;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="toast" id="toast"></div>
    <div class="cal" id="cal" hidden><div class="cal-in">
      <p class="cal-step" id="calStep"></p><div class="cal-bar"><i id="calBar"></i></div>
      <p class="cal-note" id="calNote">Nastavujem citlivosť mikrofónu podľa tvojho hlasu a miestnosti.</p>
      <div class="actions" id="calAct" hidden><button class="primary" id="calRetry">Skúsiť znova</button><button class="link" id="calSkip">Preskočiť</button></div>
    </div></div>
    ${M.gallery ? `<div class="sheet" id="gallery" hidden><div class="sheet-in">
      <h3>Zbierka</h3><p class="fine" id="galNote">Uložené sú len na tomto zariadení.</p><div class="gal" id="galGrid"></div>
      <div class="actions"><button class="primary" id="galSave">Uložiť túto do zbierky</button><button class="link" id="galClose">Zavrieť</button></div>
    </div></div>` : ''}
    <div class="sheet" id="profile" hidden><div class="sheet-in">
      <h3>Tvoj hlas</h3><dl class="key" id="profKey"></dl>
      <p class="fine">Počíta sa len z toho, čo zaznelo v tejto ${M.noun || 'relácii'}. Zvuk sa nikde neukladá, iba čísla.</p>
      <div class="actions"><button class="link" id="profClose">Zavrieť</button></div>
    </div></div>`);

  if(M.gallery){ const t = document.querySelector('.hud-top .title'); t?.insertAdjacentHTML('afterend', `<button class="icon gal-btn" id="galBtn" aria-label="Zbierka" title="Zbierka">${ICON.grid}</button>`); }

  /* ---------- state ---------- */
  const feat = { raw:0, level:0, slow:0, pitchT:.45, pitchHz:0, bright:.4, flux:0, voiced:false, wave:new Float32Array(256), spec:new Float32Array(NSPEC) };
  const input = { raw:0, pT:-1, br:.4 };
  let mode = 'idle', micOn = false, started = false, ac = null, an = null, td = null, fd = null, stream = null, frameN = 0, hzShow = 0;
  const cal0 = store.get('rez-cal');
  let noise = cal0?.noise ?? .004, peakFloor = cal0 ? Math.max(.01, cal0.speech * .75) : .03, peak = Math.max(peakFloor, .05);
  let specMode = store.get('rez-specmode') ?? 'spektrum';
  const hist = new Float32Array(128); let vSteps = 0, maxRaw = 0;
  let seed = (Math.random() * 2 ** 31) | 0, rec = new Uint8Array(8192), recN = 0, silentRun = 0, dirty = false;
  let restoreIt = null, restoreTotal = 0, restoreDone = 0, replayIt = null, acc = 0, calib = null;

  /* ---------- recording (RLE of silence) ---------- */
  const recPush = (a, b, c) => { if(recN + 3 > rec.length){ const n = new Uint8Array(rec.length * 2); n.set(rec); rec = n; } rec[recN++] = a; rec[recN++] = b; rec[recN++] = c; dirty = true; };
  const flushSilence = () => { if(silentRun > 0){ recPush(0, silentRun & 255, silentRun >> 8); silentRun = 0; } };
  const record = q => { if(q[0] === 0){ if(++silentRun === 65535) flushSilence(); dirty = true; return; } flushSilence(); recPush(q[0], q[1], q[2]); };
  function* decode(buf, n){ for(let i = 0; i < n; i += 3){ if(buf[i] === 0){ const c = buf[i+1] | buf[i+2] << 8; for(let k = 0; k < c; k++) yield Z; } else yield [buf[i], buf[i+1], buf[i+2]]; } }
  const Z = [0, 0, 0];
  const countSteps = (buf, n) => { let s = 0; for(let i = 0; i < n; i += 3) s += buf[i] === 0 ? (buf[i+1] | buf[i+2] << 8) : 1; return s; };
  function save(){
    if(!deterministic || !dirty) return;
    flushSilence(); dirty = false;
    if(!store.set(KEY, {v:2, seed, data:b64(rec.subarray(0, recN))})) console.warn('save failed');
  }
  setInterval(save, 4000);
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if(document.hidden) save(); else if(micOn){ ac?.resume(); wake(); } });

  /* ---------- deterministic step ---------- */
  function coreStep(q){
    const raw = q[0] / 255;
    if(q[0] > 0){ if(q[1] > 0 && raw > .05) feat.pitchT = lerp(feat.pitchT, (q[1]-1) / 254, .2); feat.bright = q[2] / 255; }
    feat.raw = raw;
    feat.level = lerp(feat.level, raw, 1 - Math.exp(-STEP / (raw > feat.level ? .04 : .14)));
    feat.slow = lerp(feat.slow, feat.level, 1 - Math.exp(-STEP / 1.2));
    feat.voiced = raw > .06 || feat.level > .12;
    if(raw > .06){ vSteps++; if(q[1] > 0){ const m = midiOf(tToHz((q[1]-1) / 254)); if(m >= 0 && m < 128) hist[m]++; } }
    if(raw > maxRaw) maxRaw = raw;
  }
  const quant = () => { const r = Math.round(clamp(input.raw) * 255); return [r, r && input.pT >= 0 ? 1 + Math.round(clamp(input.pT) * 254) : 0, Math.round(clamp(input.br) * 255)]; };
  function resetState(newSeed){
    seed = newSeed; recN = 0; silentRun = 0; hist.fill(0); vSteps = 0; maxRaw = 0;
    feat.level = feat.slow = feat.raw = 0; feat.voiced = false; feat.pitchT = .45; feat.bright = .4;
    M.reset(seed);
  }

  /* ---------- microphone ---------- */
  async function startMic(){
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), {name:'Insecure'});
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false, noiseSuppression:true, autoGainControl:false}});
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if(ac.state === 'suspended') await ac.resume();
    an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = .5; an.minDecibels = -100; an.maxDecibels = -20;
    ac.createMediaStreamSource(stream).connect(an);
    td = new Float32Array(an.fftSize); fd = new Float32Array(an.frequencyBinCount);
    mode = 'mic'; micOn = true; started = true; wake();
  }
  const stopMic = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; micOn = false; };
  function detectPitch(b, sr){
    const half = b.length >> 1; let e = 0; for(let i = 0; i < half; i++) e += b[i] * b[i];
    if(e < 1e-5) return [0, 0];
    const lo = Math.floor(sr / 900), hi = Math.min(Math.floor(sr / 70), half);
    let maxC = 0; const cs = new Float32Array(hi + 2);
    for(let lag = lo; lag <= hi; lag++){ let c = 0; for(let i = 0; i < half; i++) c += b[i] * b[i + lag]; c /= e; cs[lag] = c; if(c > maxC) maxC = c; }
    if(maxC < .45) return [0, maxC];
    for(let lag = lo + 1; lag < hi; lag++){
      if(cs[lag] > maxC * .88 && cs[lag] >= cs[lag-1] && cs[lag] >= cs[lag+1]){
        const a = cs[lag-1], m = cs[lag], c = cs[lag+1], den = a - 2*m + c;
        return [sr / (lag + (den ? .5 * (a - c) / den : 0)), maxC];
      }
    }
    return [0, maxC];
  }
  let lastRms = 0;
  function sampleMic(dt){
    an.getFloatTimeDomainData(td);
    let s = 0; for(let i = 0; i < td.length; i++) s += td[i] * td[i];
    const rms = lastRms = Math.sqrt(s / td.length);
    if(rms < noise) noise = lerp(noise, rms, 1 - Math.exp(-dt / .08)); else if(input.raw < .15) noise = lerp(noise, rms, 1 - Math.exp(-dt / 6));
    noise = clamp(noise, .0006, .05);
    peak = Math.max(rms, peak * Math.exp(-dt / 30), noise * 6, peakFloor);
    const gate = noise * 2.2 + .002;
    input.raw = calib ? 0 : clamp((rms - gate) / (peak - gate + 1e-4));
    if((frameN++ & 1) === 0){
      const [hz, conf] = detectPitch(td, ac.sampleRate);
      input.pT = hz > 70 && hz < 900 && conf > .5 && input.raw > .05 ? hzToT(hz) : -1;
      if(input.pT >= 0) hzShow = hzShow ? lerp(hzShow, hz, .35) : hz; else if(input.raw < .03) hzShow = 0;
      an.getFloatFrequencyData(fd);
      const binHz = ac.sampleRate / an.fftSize;
      let num = 0, den = 0;
      for(let i = 2; i < fd.length; i++){ const m = 10 ** (fd[i] / 20); num += i * binHz * m; den += m; }
      input.br = lerp(input.br, clamp(((den ? num / den : 0) - 500) / 3500), .15);
      for(let i = 0; i < NSPEC; i++){
        const kl = Math.floor(F0 * Math.exp(LF * i / NSPEC) / binHz), kh = Math.max(kl, Math.floor(F0 * Math.exp(LF * (i + 1) / NSPEC) / binHz));
        let v = -200; for(let k = kl; k <= kh && k < fd.length; k++) if(fd[k] > v) v = fd[k];
        const n = clamp((v + 95) / 65); feat.spec[i] = Math.max(n, feat.spec[i] * .86);
      }
    }
    for(let i = 0; i < 256; i++) feat.wave[i] = td[i * 8];
    if(calib) calib.samples.push(rms);
  }
  /* ---------- demo voice ---------- */
  const sing = M.demo === 'sing';
  let dT = 0, dEnd = 0, dGap = 0, dN = 0, dShout = false, dBase = .5, dPT = .5;
  const DEMO_P = [.85, .15, .5, .95, .05, .62, .3, .75];
  function sampleDemo(dt){
    dT += dt; let raw = 0;
    if(dT < dEnd){
      const syl = sing ? .85 + .15 * Math.sin(dT * 5.3) : Math.abs(Math.sin(dT * Math.PI * 4.2)) * (.6 + .4 * Math.sin(dT * 1.7));
      raw = dShout ? .76 + .24 * syl : (sing ? .5 : .2) + (sing ? .2 : .5) * syl;
      dPT = clamp(dBase + (sing ? .015 * Math.sin(dT * 6) : .14 * Math.sin(dT * 1.2)));
      input.pT = dPT; input.br = clamp(.3 + raw * .5);
    } else { input.pT = -1; if(dT > dGap){ dN++; dEnd = dT + (sing ? 3 + Math.random() * 2.5 : 1.7 + Math.random() * 2); dGap = dEnd + .8 + Math.random() * .6; dShout = dN % 4 === 0; dBase = DEMO_P[dN % DEMO_P.length]; } }
    input.raw = raw;
    const lv = feat.level, hz = tToHz(dPT);
    hzShow = raw > .05 ? hz : (raw < .03 ? 0 : hzShow);
    for(let i = 0; i < 256; i++) feat.wave[i] = Math.sin(i / 256 * Math.PI * 2 * hz / 40 + dT * 30) * lv * .5 * (1 + .3 * Math.sin(i * .31));
    for(let i = 0; i < NSPEC; i++){
      const f = F0 * Math.exp(LF * (i + .5) / NSPEC); let v = 0;
      for(let k = 1; k <= 14; k++){ const d = Math.log(f / (hz * k)) * 28; v += Math.exp(-d * d) * (1 / k ** .7) * (1 + .6 * Math.exp(-((Math.log(f / 700)) ** 2) * 3) + .4 * Math.exp(-((Math.log(f / 2400)) ** 2) * 3)); }
      feat.spec[i] = Math.max(clamp(v * lv * .9), feat.spec[i] * .86);
    }
  }

  /* ---------- tick: sample, then fixed steps ---------- */
  function tick(dt){
    if(mode === 'mic' && micOn && an) sampleMic(dt);
    else if(mode === 'demo') sampleDemo(dt);
    else { input.raw = 0; input.pT = -1; for(let i = 0; i < 256; i++) feat.wave[i] *= .9; for(let i = 0; i < NSPEC; i++) feat.spec[i] *= .9; hzShow = 0; }
    if(restoreIt){ runRestore(); return 0; }
    if(!started) return 0;
    acc += Math.min(dt, .1); let n = 0;
    while(acc >= STEP && n < 6){
      acc -= STEP; n++;
      if(replayIt){
        for(let k = 0; k < 5; k++){ const r = replayIt.next(); if(r.done){ endReplay(); break; } coreStep(r.value); M.step(feat, {replay:true}); }
        if(!replayIt) break;
        continue;
      }
      const q = quant();
      if(deterministic) record(q);
      coreStep(q); M.step(feat, {});
    }
    if(n === 6) acc = 0;
    return n;
  }
  function runRestore(){
    const t0 = performance.now();
    while(performance.now() - t0 < 28){
      const r = restoreIt.next();
      if(r.done){ restoreIt = null; status(''); M.restored?.(); toast('Pokračuješ tam, kde si skončil'); return; }
      coreStep(r.value); M.step(feat, {fast:true}); restoreDone++;
    }
    status(`Obnovujem rozpracované… ${Math.round(restoreDone / restoreTotal * 100)} %`);
  }
  function startReplay(){
    if(replayIt){ endReplay(true); return; }
    flushSilence();
    if(recN === 0){ toast('Zatiaľ nie je čo prehrať'); return; }
    const snap = rec.slice(0, recN), s = seed, n = recN;
    hist.fill(0); vSteps = 0; maxRaw = 0; feat.level = feat.slow = 0; feat.pitchT = .45; feat.bright = .4;
    M.reset(s); replayIt = decode(snap, n); started = true;
    toast('Prehrávam rast');
    updateOrb();
  }
  function endReplay(skip){
    if(skip && replayIt){ for(const q of replayIt){ coreStep(q); M.step(feat, {fast:true}); } }
    replayIt = null; updateOrb(); toast(skip ? 'Preskočené na koniec' : 'Prehrávanie skončilo');
  }

  /* ---------- calibration ---------- */
  function calibrate(){
    return new Promise(done => {
      const box = $('cal'); box.hidden = false; $('calAct').hidden = true;
      const run = () => {
        calib = {samples:[], phase:0}; $('calAct').hidden = true;
        $('calStep').textContent = 'Chvíľu ticho…'; $('calBar').style.width = '0%';
        const t0 = performance.now(); let quiet = [];
        const iv = setInterval(() => {
          const t = (performance.now() - t0) / 1000;
          $('calBar').style.width = Math.min(100, t / 4.2 * 100) + '%';
          if(calib.phase === 0 && t > 1.2){ quiet = calib.samples.slice(); calib.samples = []; calib.phase = 1; $('calStep').textContent = 'Teraz povedz normálnym hlasom: „Ako sa dnes máš?“'; }
          if(t > 4.2){
            clearInterval(iv);
            const loud = calib.samples.slice().sort((a, b) => a - b), q = quiet.slice().sort((a, b) => a - b);
            const nz = q[Math.floor(q.length * .5)] || .003, sp = loud[Math.floor(loud.length * .9)] || 0;
            calib = null;
            if(sp < Math.max(nz * 3, .004)){
              $('calStep').textContent = 'Nepočul som ťa dosť zreteľne.'; $('calNote').textContent = 'Skús hovoriť bližšie k telefónu, alebo kalibráciu preskoč.'; $('calAct').hidden = false;
              $('calRetry').onclick = run; $('calSkip').onclick = () => { box.hidden = true; done(); };
              return;
            }
            store.set('rez-cal', {noise:nz, speech:sp, t:Date.now()});
            noise = nz; peakFloor = Math.max(.01, sp * .75); peak = Math.max(peakFloor, sp * 1.2);
            $('calStep').textContent = 'Hotovo. Citlivosť je nastavená.';
            setTimeout(() => { box.hidden = true; done(); }, 700);
          }
        }, 50);
      };
      $('calNote').textContent = 'Nastavujem citlivosť mikrofónu podľa tvojho hlasu a miestnosti.';
      run();
    });
  }

  /* ---------- UI ---------- */
  const root = document.documentElement, scope = $('scope'), sg = scope.getContext('2d');
  let toastT = 0, statusOn = false;
  function toast(msg){ if(statusOn) return; const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
  function status(msg){ const t = $('toast'); statusOn = !!msg; if(msg){ t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); } else t.classList.remove('on'); }
  function updateOrb(){
    const o = $('orb'), lab = $('orbLabel');
    o.classList.toggle('off', !(micOn || mode === 'demo'));
    lab.textContent = replayIt ? 'Prehrávam…' : mode === 'demo' ? 'Zapnúť mikrofón' : micOn ? 'Počúvam' : 'Pozastavené';
    $('replayBtn')?.classList.toggle('armed', !!replayIt);
  }
  const setTag = () => { $('scopeTag').textContent = specMode === 'spektrum' ? 'spektrum' : 'vlna'; };
  setTag();
  $('scopeTag').onclick = () => { specMode = specMode === 'spektrum' ? 'vlna' : 'spektrum'; store.set('rez-specmode', specMode); setTag(); };
  function draw(accent){
    root.style.setProperty('--accent', accent);
    $('dot').style.transform = `scale(${1 + feat.level * .9})`;
    const live = micOn || mode === 'demo';
    const ptxt = live && hzShow > 0 && feat.level > .05 ? `${noteName(hzShow)} · ${Math.round(hzShow)} Hz` : '—';
    const pe = $('pitch'); if(pe.textContent !== ptxt) pe.textContent = ptxt;
    const w = scope.clientWidth, h = scope.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if(scope.width !== Math.round(w * dpr) || scope.height !== Math.round(h * dpr)){ scope.width = Math.round(w * dpr); scope.height = Math.round(h * dpr); }
    sg.setTransform(dpr, 0, 0, dpr, 0, 0); sg.clearRect(0, 0, w, h);
    sg.lineWidth = 1.25; sg.lineJoin = 'round';
    const col = live ? accent : 'rgba(236,235,230,.22)';
    if(specMode === 'vlna'){
      sg.strokeStyle = col; sg.beginPath();
      for(let i = 0; i < 256; i++){ const x = i / 255 * w, tp = Math.sin(Math.PI * i / 255); const y = h / 2 - clamp((live ? feat.wave[i] : 0) * h * 1.15 * tp, -h / 2 + 1, h / 2 - 1); i ? sg.lineTo(x, y) : sg.moveTo(x, y); }
      sg.stroke(); return;
    }
    const base = h - 13, top = 3, X = f => Math.log(f / F0) / LF * w;
    sg.fillStyle = 'rgba(141,139,132,.75)'; sg.font = '9.5px Geist, system-ui, sans-serif'; sg.textAlign = 'center'; sg.textBaseline = 'alphabetic';
    for(const [f, l] of [[100,'100'],[250,'250'],[500,'500'],[1000,'1k'],[2000,'2k'],[4000,'4k']]){ const x = X(f); sg.fillRect(x - .5, base + 1, 1, 3); sg.fillText(l, x, h - 1); }
    sg.fillRect(0, base, w, .75);
    sg.beginPath(); sg.moveTo(0, base);
    for(let i = 0; i < NSPEC; i++){ const x = (i + .5) / NSPEC * w; sg.lineTo(x, base - (live ? feat.spec[i] : 0) * (base - top)); }
    sg.lineTo(w, base); sg.closePath();
    sg.globalAlpha = .16; sg.fillStyle = col; sg.fill(); sg.globalAlpha = 1;
    sg.strokeStyle = col; sg.stroke();
    if(live && hzShow > 0 && feat.level > .05){ const x = X(hzShow); sg.fillStyle = accent; sg.globalAlpha = .9; sg.fillRect(x - .6, top, 1.2, base - top); sg.globalAlpha = 1; }
  }
  /* profile */
  function profile(){
    const tot = hist.reduce((a, b) => a + b, 0), rows = [];
    if(tot > 15){
      const pct = p => { let s = 0; for(let m = 0; m < 128; m++){ s += hist[m]; if(s >= tot * p) return m; } return 127; };
      const hzM = m => 440 * 2 ** ((m - 69) / 12), lo = pct(.05), hi = pct(.95), md = pct(.5);
      rows.push(['Rozsah', `${noteName(hzM(lo))} – ${noteName(hzM(hi))} (${Math.round(hzM(lo))}–${Math.round(hzM(hi))} Hz)`]);
      rows.push(['Typická výška', `${noteName(hzM(md))} · ${Math.round(hzM(md))} Hz`]);
      rows.push(['Rozpätie', `${hi - lo} poltónov`]);
    } else rows.push(['Rozsah', 'zatiaľ málo hlasu na meranie']);
    rows.push(['Čas hlasu', fmtTime(vSteps * STEP)]);
    return rows;
  }
  const rangeText = () => { const r = profile()[0]; return r[1].includes('–') ? 'rozsah ' + r[1].split(' (')[0] : ''; };
  $('pitch').onclick = () => {
    const k = $('profKey'); k.textContent = '';
    for(const [a, b] of profile()){ const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = a; dd.textContent = b; k.append(dt, dd); }
    $('profile').hidden = false;
  };
  $('profClose').onclick = () => { $('profile').hidden = true; };
  $('profile').onclick = e => { if(e.target.id === 'profile') $('profile').hidden = true; };

  let wakeLock = null;
  async function wake(){ try{ wakeLock = await navigator.wakeLock?.request('screen'); }catch{} }
  function micError(e){
    const el = $('err'); el.hidden = false;
    if(e.name === 'NotAllowedError' || e.name === 'SecurityError') el.textContent = 'Mikrofón je zablokovaný. V Chrome ťukni na ikonu vľavo od adresy, otvor Povolenia, zapni Mikrofón a obnov stránku.';
    else if(e.name === 'NotFoundError') el.textContent = 'Nenašiel som žiadny mikrofón.';
    else if(e.name === 'Insecure') el.textContent = 'Mikrofón funguje len na zabezpečenej adrese (https).';
    else el.textContent = 'Mikrofón sa nepodarilo spustiť (' + (e.name || 'chyba') + ').';
    $('intro').classList.remove('gone');
  }
  const begin = () => { $('intro').classList.add('gone'); const h = $('hint'); if(h) h.style.opacity = 1; updateOrb(); };
  async function micFlow(forceCal){
    await startMic();
    begin();
    if(forceCal || !store.get('rez-cal')) await calibrate();
  }
  $('startBtn').onclick = async () => { $('startBtn').disabled = true; try{ await micFlow(false); }catch(e){ micError(e); } $('startBtn').disabled = false; };
  $('demoBtn').onclick = () => { mode = 'demo'; started = true; begin(); };
  $('calBtn') && ($('calBtn').onclick = async () => { try{ await micFlow(true); }catch(e){ micError(e); } });
  $('orb').onclick = async () => {
    if(replayIt){ endReplay(true); return; }
    if(mode === 'demo'){ try{ await micFlow(false); toast('Mikrofón zapnutý. Hovor.'); }catch(e){ micError(e); } updateOrb(); return; }
    if(micOn){ stopMic(); toast('Pozastavené'); } else { try{ await startMic(); toast('Počúvam'); }catch(e){ micError(e); } }
    updateOrb();
  };
  let armT = 0;
  $('resetBtn').onclick = () => {
    const b = $('resetBtn');
    if(b.classList.contains('armed')){ clearTimeout(armT); b.classList.remove('armed'); replayIt = null; resetState((Math.random() * 2 ** 31) | 0); store.del(KEY); dirty = false; updateOrb(); toast(M.resetMsg || 'Začínaš nanovo'); return; }
    b.classList.add('armed'); toast('Ťukni znova, ak chceš začať nanovo'); armT = setTimeout(() => b.classList.remove('armed'), 3000);
  };
  $('replayBtn') && ($('replayBtn').onclick = startReplay);

  async function shareOrDownload(blob, name, title){
    const file = new File([blob], name, {type:blob.type});
    if(navigator.canShare?.({files:[file]})){ try{ await navigator.share({files:[file], title}); return; }catch(e){ if(e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(blob.type.startsWith('video') ? 'Video uložené' : 'Obrázok uložený');
  }
  $('saveBtn').onclick = () => {
    if(M.isEmpty?.()){ toast('Zatiaľ tu nič nie je'); return; }
    M.renderNow();
    const c = M.canvas, w = c.width, h = c.height, out = document.createElement('canvas'); out.width = w; out.height = h;
    const g = out.getContext('2d'); g.drawImage(c, 0, 0);
    const u = Math.max(w, h) / 1000, line = [M.caption?.(), rangeText(), new Date().toLocaleDateString('sk-SK')].filter(Boolean).join(' · ');
    g.fillStyle = 'rgba(236,235,230,.95)'; g.font = `400 ${Math.round(40 * u)}px "Instrument Serif", Georgia, serif`; g.fillText(M.title, 28 * u, h - 56 * u);
    g.fillStyle = 'rgba(141,139,132,.95)'; g.font = `400 ${Math.round(14 * u)}px Geist, system-ui, sans-serif`; g.fillText(line, 28 * u, h - 28 * u);
    out.toBlob(b => b ? shareOrDownload(b, `${M.fileBase}-${stamp()}.png`, M.title) : toast('Obrázok sa nepodarilo vytvoriť'), 'image/png');
  };
  let recorder = null, vEnd = 0, vIv = 0;
  $('videoBtn').onclick = () => {
    if(recorder){ recorder.stop(); return; }
    if(!M.canvas.captureStream || !window.MediaRecorder){ toast('Tento prehliadač nevie nahrávať video'); return; }
    const type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
    const chunks = [];
    try{ recorder = new MediaRecorder(M.canvas.captureStream(30), type ? {mimeType:type, videoBitsPerSecond:8e6} : {}); }
    catch{ recorder = null; toast('Video sa nepodarilo spustiť'); return; }
    recorder.ondataavailable = e => { if(e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(vIv); $('videoBtn').classList.remove('rec'); $('videoLbl').textContent = '';
      M.videoEnd?.();
      const mt = recorder.mimeType || type || 'video/webm'; recorder = null;
      shareOrDownload(new Blob(chunks, {type:mt.split(';')[0]}), `${M.fileBase}-${stamp()}.${mt.includes('mp4') ? 'mp4' : 'webm'}`, M.title);
    };
    M.videoStart?.();
    recorder.start(250); vEnd = performance.now() + 10000; $('videoBtn').classList.add('rec');
    const upd = () => { const s = Math.ceil((vEnd - performance.now()) / 1000); $('videoLbl').textContent = s + ' s'; if(s <= 0 && recorder?.state === 'recording') recorder.stop(); };
    upd(); vIv = setInterval(upd, 200);
    toast('Nahrávam 10 s, ťukni znova pre stop');
  };

  /* ---------- sessions: restore, gallery ---------- */
  function loadSession(sd, u8){
    replayIt = null; flushSilence();
    rec = new Uint8Array(Math.max(8192, u8.length * 2)); rec.set(u8); recN = u8.length; silentRun = 0;
    hist.fill(0); vSteps = 0; maxRaw = 0; feat.level = feat.slow = feat.raw = 0; feat.voiced = false; feat.pitchT = .45; feat.bright = .4;
    seed = sd; M.reset(seed); restoreTotal = Math.max(1, countSteps(rec, recN)); restoreDone = 0;
    restoreIt = decode(rec.slice(0, recN), recN); dirty = true;
  }
  const saved = deterministic ? store.get(KEY) : null;
  if(saved?.v === 2 && saved.data){
    try{
      loadSession(saved.seed, unb64(saved.data)); dirty = false;
      const note = $('resume'); if(note){ note.hidden = false; note.textContent = `Pokračuješ v rozpracovanej ${M.noun || 'práci'}. Nanovo začneš ikonou vľavo dole.`; }
    }catch{ restoreIt = null; resetState(seed); }
  } else resetState(seed);

  if(M.gallery){
    const GK = 'rez-gal-' + M.id, list = () => store.get(GK) || [];
    const thumb = () => {
      M.renderNow(); const c = M.canvas, w = 300, h = Math.round(w * 4 / 3), o = document.createElement('canvas'); o.width = w; o.height = h;
      const sc = Math.max(w / c.width, h / c.height), sw = w / sc, sh = h / sc;
      o.getContext('2d').drawImage(c, (c.width - sw) / 2, (c.height - sh) / 2, sw, sh, 0, 0, w, h);
      return o.toDataURL('image/jpeg', .72);
    };
    function render(){
      const g = $('galGrid'), items = list(); g.textContent = '';
      $('galNote').textContent = items.length ? `${items.length} ${items.length === 1 ? 'uložená' : items.length < 5 ? 'uložené' : 'uložených'}, len na tomto zariadení. Ťukni na náhľad a otvor ju.` : 'Zatiaľ prázdne. Ulož sem sochu, ktorá sa ti páči.';
      for(const it of items){
        const b = document.createElement('div'); b.className = 'gi';
        const open = document.createElement('button'); open.className = 'gi-open'; open.setAttribute('aria-label', 'Otvoriť ' + it.cap);
        const img = document.createElement('img'); img.src = it.thumb; img.alt = ''; open.appendChild(img);
        const cap = document.createElement('span'); cap.textContent = `${it.cap} · ${new Date(it.t).toLocaleDateString('sk-SK')}`; open.appendChild(cap);
        const del = document.createElement('button'); del.className = 'gi-del'; del.innerHTML = ICON.close; del.setAttribute('aria-label', 'Vymazať');
        open.onclick = () => {
          if(!b.classList.contains('armed')){ g.querySelectorAll('.armed').forEach(x => x.classList.remove('armed')); b.classList.add('armed'); toast('Ťukni znova a otvor ju. Aktuálna sa nahradí.'); return; }
          loadSession(it.seed, unb64(it.data)); $('gallery').hidden = true; save(); toast('Otváram zo zbierky');
        };
        del.onclick = () => {
          if(!b.classList.contains('del-armed')){ b.classList.add('del-armed'); toast('Ťukni znova a vymažeš ju'); return; }
          store.set(GK, list().filter(x => x.id !== it.id)); render();
        };
        b.append(open, del); g.appendChild(b);
      }
    }
    $('galBtn').onclick = () => { render(); $('gallery').hidden = false; };
    $('galClose').onclick = () => { $('gallery').hidden = true; };
    $('gallery').onclick = e => { if(e.target.id === 'gallery') $('gallery').hidden = true; };
    $('galSave').onclick = () => {
      if(restoreIt){ toast('Počkaj, kým sa obnoví'); return; }
      flushSilence();
      if(recN === 0 || M.isEmpty?.()){ toast('Zatiaľ nie je čo uložiť'); return; }
      const items = list();
      if(items.length >= 16){ toast('Zbierka je plná, najprv niečo vymaž'); return; }
      items.unshift({id:Date.now(), t:Date.now(), seed, data:b64(rec.subarray(0, recN)), thumb:thumb(), cap:M.caption?.() || M.title});
      if(!store.set(GK, items)){ toast('Na zariadení už nie je miesto'); return; }
      render(); toast('Uložené do zbierky');
    };
  }
  updateOrb();
  { const q = new URLSearchParams(location.search);
    if(q.has('clean')) document.body.classList.add('clean');
    if(q.has('demo')){ if(q.has('fresh') && deterministic){ restoreIt = null; status(''); resetState((Math.random() * 2 ** 31) | 0); } $('demoBtn').click(); } }

  return {
    feat, tick, draw, toast, STEP,
    get mode(){ return mode; }, get micOn(){ return micOn; }, get replaying(){ return !!replayIt; }, get restoring(){ return !!restoreIt; },
    get voiceTime(){ return vSteps * STEP; }, get hz(){ return hzShow; },
    vibrate(ms){ if(mode === 'mic' && micOn && !replayIt && navigator.vibrate) navigator.vibrate(ms); },
    saveNow(){ dirty = true; save(); },
    debug: () => ({mode, micOn, started, seed, recN, restoring:!!restoreIt, replaying:!!replayIt, noise, peak, rms:lastRms, hz:hzShow, specMode}),
  };
}

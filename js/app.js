/* WebBeam Mapper Pro - 제어 창(마스터) */
(() => {
  const $ = (id) => document.getElementById(id);
  const { clamp } = WB;
  const STORE = 'webbeam-preset-v1';

  let state = { output: { w: 1920, h: 1080 }, wireframe: true, guides: false, playing: true, test: false, autoTest: true, slices: [] };
  const ui = { sel: null, pt: 0, maskEdit: false, soft: 0 };
  const blobs = new Map(); // sliceId -> File/Blob (이미지/동영상 원본)
  let outWin = null, connected = false;

  const r = new WB.Renderer($('gl'));
  const ov = $('ov'), og = ov.getContext('2d');

  /* ---------------- 상태 헬퍼 ---------------- */
  const cur = () => state.slices.find((s) => s.id === ui.sel) || null;
  const handles = (s) => (s.mode === 'corner' ? WB.cornerIdx(s) : s.points.map((_, k) => k / 2).filter(Number.isInteger));

  function normalize(o, keepMedia) {
    const st = { output: o.output && o.output.w > 0 ? o.output : { w: 1920, h: 1080 }, wireframe: o.wireframe !== false, guides: o.outGuides === true, /* 출력 창 보조선: 기본 숨김 */ playing: o.playing !== false, test: false, autoTest: o.autoTest !== false, artEpoch: +o.artEpoch || 0, slices: [] };
    (o.slices || []).forEach((x, i) => {
      const s = Object.assign(WB.makeSlice(i + 1), x);
      s.cols = clamp(Math.round(s.cols) || 4, 2, 8); s.rows = clamp(Math.round(s.rows) || 4, 2, 8);
      if (!Array.isArray(s.points) || s.points.length !== 2 * (s.cols + 1) * (s.rows + 1) || s.points.some((v) => !isFinite(v))) s.points = WB.defaultPoints(s.cols, s.rows);
      s.mask = Object.assign({ points: [], feather: 0 }, x.mask);
      s.media = Object.assign({ type: 'pattern' }, x.media);
      s.blend = Object.assign(WB.defaultBlend(), x.blend); s.crop = Object.assign({ x0: 0, y0: 0, x1: 1, y1: 1 }, x.crop);
      if (!keepMedia && !s.media.ref && (s.media.type === 'image' || s.media.type === 'video' || (s.media.type === 'model' && !s.media.url))) s.media = { type: 'pattern', missing: s.media.name || '' };
      st.slices.push(s);
    });
    return st;
  }
  const serialize = () => ({ app: 'webbeam-mapper-pro', version: 2, output: state.output, wireframe: state.wireframe, outGuides: state.guides, autoTest: state.autoTest, artEpoch: state.artEpoch || 0, slices: state.slices });

  /* ---------------- 동기화 ---------------- */
  const link = new WB.Link(onMessage);
  const sendState = () => link.send({ type: 'STATE', state: { ...state, selected: ui.sel } });
  const sendMesh = (s) => link.send({ type: 'UPDATE_MESH', sliceId: s.id, vertices: s.points.slice(), mode: s.mode });
  const sendMedia = (s) => link.send({ type: 'MEDIA', sliceId: s.id, media: s.media, blob: blobs.get(s.id) });
  const sendSync = () => link.send({ type: 'SYNC', playing: state.playing, times: r.videoTimes() });

  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(serialize())); } catch (e) {} }, 300); };
  const changed = () => { sendState(); save(); };

  function onMessage(m) {
    switch (m.type) {
      case 'HELLO':
        setConnected(true);
        if (state.autoTest) { state.test = true; refresh(); } // 출력 창이 열리면 테스트 패턴 자동 표시
        sendState(); state.slices.forEach(sendMedia); sendSync(); break;
      case 'SIZE':
        setConnected(true);
        if (m.w > 100 && m.h > 100 && (m.w !== state.output.w || m.h !== state.output.h)) { state.output = { w: m.w, h: m.h }; layout(); changed(); }
        break;
      case 'BYE': setConnected(false); break;
      case 'CMD': doCmd(m.cmd); break;
    }
  }
  function setConnected(v) { connected = v; const p = $('link'); p.className = 'pill ' + (v ? 'on' : 'off'); p.textContent = v ? `출력 창 연결됨 (${state.output.w}×${state.output.h})` : '출력 창 미연결'; }
  setInterval(() => { if (outWin && outWin.closed) { outWin = null; link.peer = null; setConnected(false); } if (connected && state.playing) sendSync(); }, 1500);

  let openTap = 0;
  $('btnOpen').onclick = () => {
    // 이미 열려 있으면 앞으로 가져온다. 브라우저가 focus() 를 무시해 안 보일 수 있으므로 5초 안에 다시 누르면 닫고 새로 연다.
    if (outWin && !outWin.closed) {
      if (Date.now() - (openTap || 0) > 5000) { openTap = Date.now(); try { outWin.focus(); } catch (e) {} flash('출력 창이 이미 열려 있습니다. 브라우저가 팝업을 탭으로 열었다면 탭 목록의 "WebBeam Output" 탭을 누르고, 탭을 바깥으로 끌어내 따로 창을 만든 뒤 프로젝터 화면으로 옮기세요. 그래도 없으면 한 번 더 누르세요 (새로 엽니다).', 7000); return; }
      openTap = 0; try { outWin.close(); } catch (e) {} outWin = null; link.peer = null;
    }
    // 클릭 직후 동기적으로 먼저 연다 (await 뒤에 열면 팝업 차단/권한창 대기로 안 열릴 수 있음)
    outWin = window.open('output.html', 'webbeam-output', 'popup,width=1280,height=720');
    link.peer = outWin;
    if (!outWin) { flash('팝업이 차단되었습니다. 주소창의 팝업 차단 아이콘에서 허용하거나, output.html 을 새 탭으로 여세요.'); return; }
    placeOnSecondary(outWin);
  };
  async function placeOnSecondary(w) { // 확장 디스플레이가 있으면 보조 모니터(프로젝터)로 이동 (권한 허용 시)
    try {
      if (!(window.screen.isExtended && window.getScreenDetails)) return;
      const d = await window.getScreenDetails(), sc = d.screens.find((x) => x !== d.currentScreen);
      if (!sc || w.closed) return;
      w.moveTo(sc.availLeft, sc.availTop); w.resizeTo(sc.availWidth, sc.availHeight);
    } catch (e) { /* 권한 거부 시 그대로 둠: 창을 직접 프로젝터 화면으로 끌어다 놓으세요 */ }
  }

  /* ---------------- 명령 / 단축키 ---------------- */
  function doCmd(c) {
    const s = cur();
    if (c === 'wire') state.wireframe = !state.wireframe;
    else if (c === 'guides') state.guides = !state.guides;
    else if (c === 'test') state.test = !state.test;
    else if (c === 'play') { state.playing = !state.playing; r.setPlaying(state.playing); }
    else if (c === 'mode' && s) setMode(s, s.mode === 'corner' ? 'mesh' : 'corner');
    refresh(); changed();
  }
  function setMode(s, mode) {
    if (s.mode === mode) return;
    s.mode = mode;
    if (mode === 'corner') { WB.applyCornerGrid(s); if (!handles(s).includes(ui.pt)) ui.pt = 0; }
  }
  $('btnTest').onclick = () => doCmd('test');
  $('autoTest').onchange = (e) => { state.autoTest = e.target.checked; save(); };
  $('btnWire').onclick = () => doCmd('wire'); $('btnGuides').onclick = () => doCmd('guides'); $('btnPlay').onclick = () => doCmd('play');

  function nudge(dx, dy) {
    const s = cur(); if (!s) return;
    const orig = s.points.slice();
    movePoint(s, ui.pt, dx / state.output.w, dy / state.output.h, orig);
    sendMesh(s); save();
  }
  window.addEventListener('keydown', (e) => {
    const t = e.target, tag = t.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'button'].includes(t.type))) return;
    if (tag === 'BUTTON') t.blur();
    const k = e.key, K = k.toLowerCase(), step = e.shiftKey ? 10 : 1, s = cur();
    if (K === 'w') doCmd('wire'); else if (K === 'g') doCmd('guides'); else if (K === 't') doCmd('test'); else if (K === 'm') doCmd('mode');
    else if (k === ' ') { e.preventDefault(); doCmd('play'); }
    else if (k === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
    else if (k === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
    else if (k === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
    else if (k === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
    else if ((k === '[' || k === ']') && s) {
      const hs = handles(s), i = hs.indexOf(ui.pt); ui.pt = hs[(i + (k === ']' ? 1 : -1) + hs.length) % hs.length];
    }
  });

  /* ---------------- 점 이동 ---------------- */
  function movePoint(s, idx, dx, dy, orig) {
    const P = s.points;
    if (s.mode === 'corner') {
      P[2 * idx] = orig[2 * idx] + dx; P[2 * idx + 1] = orig[2 * idx + 1] + dy; WB.applyCornerGrid(s); return;
    }
    const W = s.cols + 1, si = idx % W, sj = Math.floor(idx / W), R = ui.soft;
    for (let k = 0; k < P.length / 2; k++) {
      let w = 0;
      if (k === idx) w = 1;
      else if (R > 0) { const d = Math.hypot((k % W) - si, Math.floor(k / W) - sj); if (d < R) w = 0.5 + 0.5 * Math.cos(Math.PI * d / R); }
      if (w) { P[2 * k] = orig[2 * k] + dx * w; P[2 * k + 1] = orig[2 * k + 1] + dy * w; }
    }
  }

  /* ---------------- 포인터 인터랙션 ---------------- */
  let drag = null;
  const pos = (e) => { const b = ov.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height, b]; };
  function hit(list, nx, ny, b, rad) { // list: [[x,y],...] -> 가장 가까운 인덱스
    let best = -1, bd = rad;
    list.forEach((p, i) => { const d = Math.hypot((p[0] - nx) * b.width, (p[1] - ny) * b.height); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  ov.addEventListener('contextmenu', (e) => e.preventDefault());
  ov.addEventListener('pointerdown', (e) => {
    const s = cur(); if (!s) return;
    const [nx, ny, b] = pos(e);
    if (ui.maskEdit) {
      const mk = s.mask.points, h = hit(mk, nx, ny, b, 12);
      if (e.button === 2) { if (h >= 0) { mk.splice(h, 1); changed(); } return; }
      let i = h;
      if (i < 0) { mk.push([nx, ny]); i = mk.length - 1; changed(); }
      drag = { kind: 'mask', i }; ov.setPointerCapture(e.pointerId); return;
    }
    const hs = handles(s), h = hit(hs.map((k) => [s.points[2 * k], s.points[2 * k + 1]]), nx, ny, b, 14);
    if (h >= 0) {
      ui.pt = hs[h];
      drag = { kind: 'pt', sx: nx, sy: ny, orig: s.points.slice() };
      ov.setPointerCapture(e.pointerId);
    }
  });
  ov.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const s = cur(); if (!s) return;
    const [nx, ny] = pos(e);
    if (drag.kind === 'mask') { s.mask.points[drag.i] = [nx, ny]; sendState(); }
    else { movePoint(s, ui.pt, nx - drag.sx, ny - drag.sy, drag.orig); sendMesh(s); }
  });
  const endDrag = () => { if (drag) { drag = null; save(); sendState(); } };
  ov.addEventListener('pointerup', endDrag); ov.addEventListener('pointercancel', endDrag);
  ov.addEventListener('dblclick', (e) => {
    const s = cur(); if (!s || !ui.maskEdit) return;
    const [nx, ny, b] = pos(e), h = hit(s.mask.points, nx, ny, b, 12);
    if (h >= 0) { s.mask.points.splice(h, 1); changed(); }
  });

  /* ---------------- 레이어 / 패널 ---------------- */
  function addSlice() {
    const s = WB.makeSlice(state.slices.length + 1);
    state.slices.push(s); ui.sel = s.id; ui.pt = 0; r.setMedia(s.id, s.media);
    refresh(); sendMedia(s); changed();
  }
  $('btnAdd').onclick = addSlice;
  $('btnDel').onclick = () => {
    const s = cur(); if (!s) return;
    const heirs = state.slices.filter((x) => x.media.ref === s.id); // 이 슬라이스의 미디어를 공유 중인 슬라이스
    if (heirs.length) {
      const h0 = heirs[0], blob = blobs.get(s.id);
      h0.media = { ...s.media }; delete h0.media.ref;
      if (blob) { blobs.set(h0.id, blob); idbPut(h0.id, blob); }
      r.setMedia(h0.id, h0.media, blob); sendMedia(h0);
      heirs.slice(1).forEach((h) => { h.media = { ...h.media, ref: h0.id }; });
    }
    state.slices = state.slices.filter((x) => x !== s); blobs.delete(s.id); idbDel(s.id);
    r.state = state; ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null;
    if (!ui.sel) return addSlice();
    refresh(); changed();
  };
  const move = (d) => {
    const i = state.slices.findIndex((x) => x.id === ui.sel), j = i + d;
    if (i < 0 || j < 0 || j >= state.slices.length) return;
    [state.slices[i], state.slices[j]] = [state.slices[j], state.slices[i]]; refresh(); changed();
  };
  $('btnUp').onclick = () => move(1); $('btnDown').onclick = () => move(-1);

  function renderLayers() {
    const ul = $('layers'); ul.innerHTML = '';
    [...state.slices].reverse().forEach((s) => {
      const li = document.createElement('li');
      li.className = (s.id === ui.sel ? 'sel ' : '') + (s.visible ? '' : 'hid');
      li.innerHTML = `<button class="eye">${s.visible ? '👁' : '🚫'}</button><span class="nm"></span><small>${s.mode === 'corner' ? 'PIN' : s.cols + '×' + s.rows}</small>`;
      li.querySelector('.nm').textContent = s.name;
      li.querySelector('.eye').onclick = (e) => { e.stopPropagation(); s.visible = !s.visible; refresh(); changed(); };
      li.onclick = () => { ui.sel = s.id; ui.pt = 0; refresh(); sendState(); };
      ul.appendChild(li);
    });
  }

  const bind = (id, outId, key, fmt, apply) => {
    $(id).addEventListener('input', (e) => {
      const s = cur(); if (!s) return;
      const v = parseFloat(e.target.value); apply ? apply(s, v) : (s[key] = v);
      if (outId) $(outId).textContent = fmt(v); changed();
    });
  };
  bind('pOpacity', 'oOpacity', 'opacity', (v) => Math.round(v * 100) + '%');
  bind('pBright', 'oBright', 'brightness', (v) => v.toFixed(2));
  bind('pContrast', 'oContrast', 'contrast', (v) => v.toFixed(2));
  bind('pFeather', 'oFeather', null, (v) => v + 'px', (s, v) => (s.mask.feather = v));
  const pct = (v) => Math.round(v * 1000) / 10 + '%';
  [['pBl', 'oBl', 'l'], ['pBr', 'oBr', 'r'], ['pBt', 'oBt', 't'], ['pBb', 'oBb', 'b']].forEach(([i, o, k]) => bind(i, o, null, pct, (s, v) => (s.blend[k] = v)));
  bind('pBg', 'oBg', null, (v) => v.toFixed(2), (s, v) => (s.blend.gamma = v));
  bind('pBc', 'oBc', null, (v) => v.toFixed(2), (s, v) => (s.blend.curve = v));
  $('sOv').addEventListener('input', (e) => ($('oSo').textContent = pct(parseFloat(e.target.value))));
  $('btnSplit').onclick = () => {
    const s = cur(); if (!s) return;
    const n = +$('sN').value, o = parseFloat($('sOv').value), T = n - (n - 1) * o, ref = s.media.ref || s.id;
    const owner = state.slices.find((x) => x.id === ref) || s;
    const made = [];
    for (let k = 0; k < n; k++) {
      let t = k === 0 ? s : WB.makeSlice(state.slices.length + 1);
      if (k > 0) { state.slices.push(t); t.media = { ...owner.media, ref: owner.id }; }
      t.name = 'Proj ' + (k + 1); t.mode = 'corner'; t.cols = 4; t.rows = 4; t.smooth = true;
      t.points = WB.defaultPoints(4, 4, k / n, 0, (k + 1) / n, 1);
      t.crop = { x0: k * (1 - o) / T, y0: 0, x1: (k * (1 - o) + 1) / T, y1: 1 };
      t.blend = { ...WB.defaultBlend(), l: k > 0 ? o : 0, r: k < n - 1 ? o : 0 };
      made.push(t);
    }
    if (s !== owner) { s.media = { ...owner.media, ref: owner.id }; }
    ui.sel = s.id; ui.pt = 0; r.state = state;
    made.forEach((t) => { if (t.media.ref) r.setMedia(t.id, t.media); sendMedia(t); });
    refresh(); changed();
    flash(`${n}개 프로젝터 영역으로 분할했습니다 (겹침 ${pct(o)}). 각 슬라이스의 모서리를 실제 투사 영역에 맞추세요.`);
  };
  $('pSoft').addEventListener('input', (e) => { ui.soft = parseFloat(e.target.value); $('oSoft').textContent = ui.soft || '끔'; });
  const regrid = () => { const s = cur(); if (!s) return; WB.resizeGrid(s, +$('pCols').value, +$('pRows').value); ui.pt = 0; refresh(); changed(); };
  $('pCols').addEventListener('input', regrid); $('pRows').addEventListener('input', regrid);
  $('pSmooth').onchange = (e) => { const s = cur(); if (s) { s.smooth = e.target.checked; changed(); } };
  $('pVisible').onchange = (e) => { const s = cur(); if (s) { s.visible = e.target.checked; refresh(); changed(); } };
  $('pName').addEventListener('input', (e) => { const s = cur(); if (s) { s.name = e.target.value; renderLayers(); save(); } });
  document.querySelectorAll('#pMode button').forEach((b) => (b.onclick = () => { const s = cur(); if (s) { setMode(s, b.dataset.mode); refresh(); changed(); } }));

  /* 미디어 */
  function applyMedia(s, media, blob) {
    s.media = media; blob ? (blobs.set(s.id, blob), idbPut(s.id, blob)) : (blobs.delete(s.id), idbDel(s.id));
    r.setMedia(s.id, media, blob); sendMedia(s); changed(); refresh();
  }
  $('mType').onchange = (e) => {
    const s = cur(); if (!s) return; const t = e.target.value;
    if (t === 'pattern') applyMedia(s, { type: 'pattern' });
    else if (t === 'color') applyMedia(s, { type: 'color', color: $('mColorIn').value });
    else if (t === 'text') applyMedia(s, { type: 'text', text: $('mTextIn').value, color: $('mFg').value, bg: $('mBg').value });
    else if (t === 'art') applyMedia(s, artFromUI());
    else if (t === 'model') applyModel(s);
    else { $('mFileIn').value = ''; $('mFileIn').click(); refresh(); }
  };
  $('mPick').onclick = () => { $('mFileIn').value = ''; $('mFileIn').click(); };
  $('mColorIn').addEventListener('input', (e) => { const s = cur(); if (s && s.media.type === 'color') applyMedia(s, { type: 'color', color: e.target.value }); });
  $('mTextApply').onclick = () => { const s = cur(); if (s) applyMedia(s, { type: 'text', text: $('mTextIn').value, color: $('mFg').value, bg: $('mBg').value }); };
  const fileKind0 = (f) => (f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(f.name) ? 'video' : f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(f.name) ? 'image' : null);
  const fileKind = (f) => (/\.(glb|gltf)$/i.test(f.name) || /gltf/.test(f.type) ? 'model' : fileKind0(f));
  function flash(msg, ms) { ui.flash = { msg, until: performance.now() + (ms || 4000) }; }
  function handleFiles(files) {
    const list = [...files].filter(fileKind);
    if (!list.length) return flash('지원하지 않는 파일입니다. 이미지(png, jpg, gif, webp), 동영상(mp4, webm) 또는 3D 모델(glb)을 선택하세요.');
    list.forEach((f, i) => {
      if (i > 0 || !cur()) addSlice();
      const kd = fileKind(f);
      applyMedia(cur(), kd === 'model' ? { type: 'model', name: f.name, view: $('mModelView').value, spin: +$('mModelSpin').value, label: $('mModelLabel').value } : { type: kd, name: f.name }, f);
    });
    flash(`${list.length}개 파일을 적용했습니다.`);
  }
  $('mFileIn').onchange = (e) => handleFiles(e.target.files);
  const stage = $('stage');
  ['dragenter', 'dragover'].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); stage.style.outline = '2px dashed #4cc9f0'; }));
  ['dragleave', 'drop'].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); stage.style.outline = ''; }));
  stage.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
  function showMediaSub(t) {
    $('mArt').style.display = t === 'art' ? 'block' : 'none';
    $('mModel').style.display = t === 'model' ? 'block' : 'none';
    $('mColor').style.display = t === 'color' ? 'block' : 'none';
    $('mText').style.display = t === 'text' ? 'block' : 'none';
  }

  /* 3D 모델 (Tripo GLB) */
  $('mModelLib').innerHTML = '<option value="file">📁 내 GLB 파일 (Tripo에서 내보낸 파일)</option>' + WBModel.LIBRARY.map(([v, l]) => '<option value="' + v + '">Tripo 예시: ' + l + '</option>').join('');
  function modelFromUI(s) {
    const lib = $('mModelLib').value, o = { type: 'model', view: $('mModelView').value, spin: +$('mModelSpin').value, label: $('mModelLabel').value };
    if (s && s.media.type === 'model' && s.media.aspect) o.aspect = s.media.aspect; // 세로 패널 등 화면 비율 유지
    if (lib !== 'file') return Object.assign(o, { lib, url: 'models/' + lib + '.glb', name: lib + '.glb' });
    if (s && s.media.type === 'model' && !s.media.url && blobs.get(s.id)) return Object.assign(o, { name: s.media.name });
    return null; // 파일을 새로 골라야 함
  }
  function applyModel(s) {
    const o = modelFromUI(s);
    if (!o) { $('mFileIn').value = ''; $('mFileIn').click(); refresh(); return; }
    applyMedia(s, o, o.url ? null : blobs.get(s.id));
  }
  $('mModelApply').onclick = () => { const s = cur(); if (s) applyModel(s); };
  ['mModelLib', 'mModelView'].forEach((id) => ($(id).onchange = () => { const s = cur(); if (s && s.media.type === 'model' && (id !== 'mModelLib' || $('mModelLib').value !== 'file')) applyModel(s); }));
  $('mModelSpin').addEventListener('input', (e) => ($('oModelSpin').textContent = (+e.target.value).toFixed(2)));
  $('mModelSpin').addEventListener('change', () => { const s = cur(); if (s && s.media.type === 'model') applyModel(s); });

  /* 작품 (생성 아트) */
  $('mArtPreset').innerHTML = WBArt.PRESETS.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('');
  $('mArtFace').innerHTML = WBArt.FACES.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('');
  $('mArtTitle').value = WBArt.DEFAULT_TITLE;
  const artFromUI = () => ({ type: 'art', preset: $('mArtPreset').value, face: $('mArtFace').value, title: $('mArtTitle').value });
  function artTitleRow() { const row = $('mArtTitleRow'), p = $('mArtPreset').value; if (row) row.style.display = (WBArt.SHARED || []).includes(p) && p !== 'ocean' ? 'none' : ''; }
  const artLive = () => { artTitleRow(); const s = cur(); if (s && s.media.type === 'art') applyMedia(s, artFromUI()); };
  $('mArtPreset').onchange = artLive; $('mArtFace').onchange = artLive; $('mArtApply').onclick = () => { const s = cur(); if (s) applyMedia(s, artFromUI()); };

  // 데모 작품: 고른 작품에 맞는 슬라이스를 만든다. 기존 슬라이스는 지우지 않고 숨김 처리만 한다 (레이어 목록의 눈 아이콘으로 다시 켤 수 있음).
  // 각 슬라이스 = [이름, 맡을 면, 모서리 4점(왼위·오위·오아래·왼아래, 출력 비율 좌표), 작품]
  function demoSlices(kind) {
    const W = state.output.w, H = state.output.h;
    if (kind === 'water') { // 세 폭 패널: 3:4 세로 판 3장을 나란히
      const ph = 0.66, pw = Math.min(0.29, (ph * H * 0.75) / W), gap = 0.03, x0 = 0.5 - (3 * pw + 2 * gap) / 2, y0 = 0.17;
      return ['① 왼쪽', '② 가운데', '③ 오른쪽'].map((nm, i) => { const x = x0 + i * (pw + gap); return ['물의 순환 패널 ' + nm, 'p' + i, [[x, y0], [x + pw, y0], [x + pw, y0 + ph], [x, y0 + ph]], 'water']; });
    }
    if (kind === 'stars') { // 교실 모서리(안쪽으로 접힌 두 벽): 모서리 선이 멀어서 짧아 보임
      return [['별자리 왼쪽 벽', 'cl', [[0.1, 0.08], [0.5, 0.16], [0.5, 0.84], [0.1, 0.92]], 'stars'], ['별자리 오른쪽 벽', 'cr', [[0.5, 0.16], [0.9, 0.08], [0.9, 0.92], [0.5, 0.84]], 'stars']];
    }
    // Tripo 3D 역사 유물 (models/ 폴더의 GLB)
    const M3 = (lib, view, spin, label, aspect) => Object.assign({ type: 'model', lib, url: 'models/' + lib + '.glb', name: lib + '.glb', view, spin, label }, aspect ? { aspect } : {});
    const FULL = [[0.08, 0.1], [0.92, 0.1], [0.92, 0.9], [0.08, 0.9]];
    if (kind === 'heritage3d') { // 세 폭 패널마다 유물 하나씩 (물의 순환과 같은 배치)
      const ph = 0.66, pw = Math.min(0.29, (ph * H * 0.75) / W), gap = 0.03, x0 = 0.5 - (3 * pw + 2 * gap) / 2, y0 = 0.17;
      const asp = +((pw * W) / (ph * H)).toFixed(3); // 세로 판 비율로 그려야 유물이 늘어나 보이지 않음
      const items = [['첨성대', M3('cheomseongdae', 'stage', 0.3, '첨성대 · 신라', asp)], ['고려청자 상감 매병', M3('celadon-maebyeong', 'stage', 0.35, '청자 상감 매병 · 고려', asp)], ['성덕대왕신종', M3('seongdeok-bell', 'stage', 0.3, '성덕대왕신종 · 통일신라', asp)]];
      return items.map(([nm, md], i) => { const x = x0 + i * (pw + gap); return ['유산 3D 전시 ' + (i + 1) + ': ' + nm, 'flat', [[x, y0], [x + pw, y0], [x + pw, y0 + ph], [x, y0 + ph]], md]; });
    }
    if (kind === 'cheom3d') return [['Tripo 3D 전시: 첨성대', 'flat', FULL, M3('cheomseongdae', 'stage', 0.3, '첨성대 · 신라의 천문대')]];
    if (kind === 'bell3d') return [['Tripo 3D 전시: 성덕대왕신종', 'flat', FULL, M3('seongdeok-bell', 'stage', 0.3, '성덕대왕신종 · 통일신라의 범종')]];
    if (kind === 'celadonholo') { const hw = (0.42 * H) / W; return [['홀로그램 피라미드: 고려청자', 'flat', [[0.5 - hw, 0.08], [0.5 + hw, 0.08], [0.5 + hw, 0.92], [0.5 - hw, 0.92]], M3('celadon-maebyeong', 'holo', 0.5, '')]]; }
    if (kind === 'tripo' || kind === 'holo') {
      if (kind === 'tripo') return [['Tripo 3D 전시: 북극곰', 'flat', [[0.08, 0.1], [0.92, 0.1], [0.92, 0.9], [0.08, 0.9]], { type: 'model', lib: 'polar-bear', url: 'models/polar-bear.glb', name: 'polar-bear.glb', view: 'stage', spin: 0.35, label: '북극곰 · 녹아내리는 북극의 얼음 위에서' }]];
      const hw = (0.42 * H) / W;
      return [['홀로그램 피라미드: 황제펭귄', 'flat', [[0.5 - hw, 0.08], [0.5 + hw, 0.08], [0.5 + hw, 0.92], [0.5 - hw, 0.92]], { type: 'model', lib: 'penguin', url: 'models/penguin.glb', name: 'penguin.glb', view: 'holo', spin: 0.5, label: '' }]];
    }
    const WALL = { tree: '사계절 나무 (벽)', ocean: '바다 속 빛 (벽)', cheom: '첨성대 (벽)', hunmin: '훈민정음 (벽)', celadon: '고려청자 상감 (벽)', bell: '성덕대왕신종 (벽)' };
    if (WALL[kind]) {
      const fr = [[0.08, 0.1], [0.92, 0.1], [0.92, 0.9], [0.08, 0.9]];
      return [[WALL[kind], 'flat', fr, kind]];
    }
    const sz = Math.min(H * 0.36, W * 0.24), cx = W / 2, cy = H * 0.52, c = 0.8660254;
    const P = (x, y) => [(cx + x * sz) / W, (cy + y * sz) / H];
    const O = P(0, 0), T = P(0, -1), UL = P(-c, -0.5), UR = P(c, -0.5), LL = P(-c, 0.5), LR = P(c, 0.5), B = P(0, 1);
    return [['큐브 윗면', 'top', [UL, T, UR, O], 'cube'], ['큐브 왼쪽 면', 'left', [UL, O, B, LL], 'cube'], ['큐브 오른쪽 면', 'right', [O, UR, LR, B], 'cube']];
  }
  const DEMO_MSG = {
    cube: '작품 "빛의 큐브"를 만들었습니다. 상자 앞 꼭짓점부터 각 면의 모서리 점을 맞추세요.',
    water: '작품 "물의 순환"을 만들었습니다. 세로 판 3장을 나란히 세우고 패널마다 모서리 점을 맞추세요.',
    stars: '작품 "북쪽 하늘 별자리"를 만들었습니다. 교실 모서리 두 벽에 비추고 가운데 모서리 선부터 맞추세요.',
    tree: '작품 "사계절 나무"를 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    ocean: '작품 "바다 속 빛"을 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    cheom: '역사 작품 "첨성대"를 만들었습니다 (40초 반복). 벽이나 스크린의 네 모서리에 맞추세요.',
    hunmin: '역사 작품 "훈민정음"을 만들었습니다 (48초 반복). 벽이나 스크린의 네 모서리에 맞추세요.',
    celadon: '역사 작품 "고려청자 상감"을 만들었습니다 (40초 반복). 벽이나 스크린의 네 모서리에 맞추세요.',
    tripo: 'Tripo 3D 모델 "북극곰" 전시를 만들었습니다. 미디어 → 3D 모델에서 다른 모델이나 내 GLB 파일로 바꿀 수 있습니다.',
    holo: '홀로그램 피라미드(4방향) 화면을 만들었습니다. 가운데 네모 표시에 피라미드 꼭지를 놓으세요.',
    bell: '역사 작품 "성덕대왕신종"을 만들었습니다 (36초 반복). 벽이나 스크린의 네 모서리에 맞추세요.',
    heritage3d: 'Tripo 3D "우리 유산 3D 전시관"을 만들었습니다. 세로 판 3장에 첨성대·고려청자·성덕대왕신종이 하나씩 돌아갑니다. 패널마다 모서리 점을 맞추세요.',
    cheom3d: 'Tripo 3D 모델 "첨성대" 전시를 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    bell3d: 'Tripo 3D 모델 "성덕대왕신종" 전시를 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    celadonholo: '고려청자 홀로그램 피라미드(4방향) 화면을 만들었습니다. 가운데 네모 표시에 피라미드 꼭지를 놓으세요.',
  };
  function loadDemo(kind) {
    state.slices.forEach((x) => (x.visible = false));
    const title = $('mArtTitle').value || WBArt.DEFAULT_TITLE, made = [];
    demoSlices(kind).forEach(([name, face, cs, preset]) => {
      const s = WB.makeSlice(state.slices.length + 1);
      s.name = name; s.mode = 'corner';
      WB.cornerIdx(s).forEach((k, i) => { s.points[2 * k] = cs[i][0]; s.points[2 * k + 1] = cs[i][1]; });
      WB.applyCornerGrid(s);
      s.media = typeof preset === 'object' ? preset : { type: 'art', preset, face, title };
      state.slices.push(s); r.setMedia(s.id, s.media); made.push(s);
    });
    state.artEpoch = Date.now() / 1000; state.test = false; state.playing = true; r.setPlaying(true);
    ui.sel = made[0].id; ui.pt = 0; ui.maskEdit = false; r.state = state;
    refresh(); changed(); made.forEach(sendMedia);
    flash((DEMO_MSG[kind] || DEMO_MSG.cube) + ' (기존 슬라이스는 숨김)');
  }
  const demoPick = $('demoPick');
  if (demoPick) { try { demoPick.value = localStorage.getItem('webbeam-demo') || 'cube'; } catch (e) {} demoPick.onchange = () => { try { localStorage.setItem('webbeam-demo', demoPick.value); } catch (e) {} }; }
  $('btnDemo').onclick = () => loadDemo(demoPick ? demoPick.value : 'cube');

  /* 미디어 원본 보관 (IndexedDB) - 새로고침 후에도 이미지/영상 복원 */
  const idb = () => new Promise((res, rej) => { const q = indexedDB.open('webbeam', 1); q.onupgradeneeded = () => q.result.createObjectStore('media'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const idbPut = async (k, v) => { try { const d = await idb(); d.transaction('media', 'readwrite').objectStore('media').put(v, k); } catch (e) {} };
  const idbDel = async (k) => { try { const d = await idb(); d.transaction('media', 'readwrite').objectStore('media').delete(k); } catch (e) {} };
  const idbGet = async (k) => { try { const d = await idb(); return await new Promise((r) => { const q = d.transaction('media').objectStore('media').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); } catch (e) { return null; } };
  async function restoreMedia() {
    for (const s of state.slices) {
      if (s.media.ref || !(s.media.type === 'image' || s.media.type === 'video' || (s.media.type === 'model' && !s.media.url))) continue;
      const b = await idbGet(s.id);
      if (b) { blobs.set(s.id, b); r.setMedia(s.id, s.media, b); sendMedia(s); }
      else { s.media = { type: 'pattern', missing: s.media.name || '' }; r.setMedia(s.id, s.media); sendMedia(s); }
    }
    refresh(); sendState();
  }

  /* 마스크 */
  $('btnMask').onclick = () => { ui.maskEdit = !ui.maskEdit; refresh(); };
  $('btnMaskClear').onclick = () => { const s = cur(); if (s) { s.mask.points = []; changed(); } };

  function refresh() {
    renderLayers();
    $('btnTest').classList.toggle('on', state.test); $('autoTest').checked = state.autoTest;
    $('btnWire').classList.toggle('on', state.wireframe); $('btnGuides').classList.toggle('on', state.guides);
    $('btnPlay').textContent = (state.playing ? '⏸ 정지' : '▶ 재생') + ' (Space)';
    $('btnMask').classList.toggle('on', ui.maskEdit); $('btnMask').textContent = ui.maskEdit ? '마스크 편집 중…' : '마스크 편집';
    ov.style.cursor = ui.maskEdit ? 'cell' : 'crosshair';
    const s = cur(); if (!s) return;
    $('pName').value = s.name; $('pVisible').checked = s.visible;
    document.querySelectorAll('#pMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === s.mode));
    $('pCols').value = s.cols; $('pRows').value = s.rows; $('oCols').textContent = s.cols; $('oRows').textContent = s.rows;
    $('pSmooth').checked = s.smooth; $('pSoft').value = ui.soft; $('oSoft').textContent = ui.soft || '끔';
    $('pSoft').disabled = s.mode === 'corner'; $('pSmooth').disabled = s.mode === 'corner';
    $('pOpacity').value = s.opacity; $('oOpacity').textContent = Math.round(s.opacity * 100) + '%';
    $('pBright').value = s.brightness; $('oBright').textContent = s.brightness.toFixed(2);
    $('pContrast').value = s.contrast; $('oContrast').textContent = s.contrast.toFixed(2);
    [['pBl', 'oBl', 'l'], ['pBr', 'oBr', 'r'], ['pBt', 'oBt', 't'], ['pBb', 'oBb', 'b']].forEach(([i, o, k]) => { $(i).value = s.blend[k]; $(o).textContent = pct(s.blend[k]); });
    $('pBg').value = s.blend.gamma; $('oBg').textContent = (+s.blend.gamma).toFixed(2); $('pBc').value = s.blend.curve; $('oBc').textContent = (+s.blend.curve).toFixed(2);
    $('oSo').textContent = pct(parseFloat($('sOv').value));
    $('pFeather').value = s.mask.feather; $('oFeather').textContent = s.mask.feather + 'px';
    const m = s.media; $('mType').value = m.type; showMediaSub(m.type);
    $('mName').textContent = m.name ? '현재 파일: ' + m.name : m.missing ? `⚠ "${m.missing}" 파일을 다시 선택해야 합니다 (JSON 에는 영상/이미지 원본이 저장되지 않음)` : '';
    if (m.type === 'color') $('mColorIn').value = m.color || '#ffffff';
    if (m.type === 'model') { $('mModelLib').value = m.lib || 'file'; $('mModelView').value = m.view || 'stage'; $('mModelSpin').value = m.spin != null ? m.spin : 0.4; $('oModelSpin').textContent = (+$('mModelSpin').value).toFixed(2); $('mModelLabel').value = m.label || ''; }
    if (m.type === 'art') { $('mArtPreset').value = m.preset || 'cube'; $('mArtFace').value = m.face || 'flat'; $('mArtTitle').value = m.title != null ? m.title : WBArt.DEFAULT_TITLE; artTitleRow(); }
    if (m.type === 'text') { $('mTextIn').value = m.text || ''; $('mFg').value = m.color || '#ffffff'; $('mBg').value = m.bg || '#000000'; }
  }

  /* ---------------- 저장 / 불러오기 ---------------- */
  $('btnSave').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' }));
    a.download = 'webbeam-preset-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('btnLoad').onclick = () => $('fileJson').click();
  $('fileJson').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; e.target.value = '';
    try { const o = JSON.parse(await f.text()); if (!Array.isArray(o.slices)) throw 0; o.output = state.output; applyState(normalize(o)); }
    catch (err) { alert('올바른 WebBeam 프리셋 JSON 이 아닙니다.'); }
  };
  $('btnReset').onclick = () => { if (confirm('모든 슬라이스와 설정을 초기화할까요?')) applyState(normalize({ output: state.output, slices: [] })); };

  function applyState(st) {
    state = st; r.state = state; blobs.clear();
    if (!state.slices.length) state.slices.push(WB.makeSlice(1));
    state.slices.forEach((s) => r.setMedia(s.id, s.media));
    ui.sel = state.slices[state.slices.length - 1].id; ui.pt = 0; ui.maskEdit = false;
    r.setPlaying(state.playing); layout(); refresh(); sendState(); state.slices.forEach(sendMedia); save();
  }

  /* ---------------- 화면 배치 / 오버레이 렌더 ---------------- */
  function layout() {
    const a = $('stageArea').getBoundingClientRect(), ar = state.output.w / state.output.h;
    let w = a.width - 24, h = w / ar;
    if (h > a.height - 24) { h = a.height - 24; w = h * ar; }
    $('stage').style.width = Math.max(50, w) + 'px'; $('stage').style.height = Math.max(50, h) + 'px';
    if (connected) setConnected(true);
  }
  window.addEventListener('resize', layout);

  function drawOverlay() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = ov.clientWidth, h = ov.clientHeight;
    if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    const s = cur();
    WB.drawGuides(og, w, h, state.wireframe ? state : { slices: s ? [s] : [] }, { crosshair: true, wireframe: true, numbers: state.wireframe, selected: ui.sel });
    if (s) {
      const mk = s.mask.points;
      if (mk.length) {
        og.strokeStyle = ui.maskEdit ? '#ff9f1c' : 'rgba(255,159,28,.45)'; og.lineWidth = 1.5; og.beginPath();
        mk.forEach((p, i) => (i ? og.lineTo(p[0] * w, p[1] * h) : og.moveTo(p[0] * w, p[1] * h))); if (mk.length > 2) og.closePath(); og.stroke();
        if (ui.maskEdit) { og.fillStyle = '#ff9f1c'; mk.forEach((p) => { og.beginPath(); og.arc(p[0] * w, p[1] * h, 5, 0, 7); og.fill(); }); }
      }
      if (!ui.maskEdit) handles(s).forEach((k) => {
        const x = s.points[2 * k] * w, y = s.points[2 * k + 1] * h, on = k === ui.pt;
        og.beginPath(); og.arc(x, y, on ? 7 : 5, 0, 7);
        og.fillStyle = on ? '#ffe14d' : 'rgba(255,255,255,.15)'; og.fill();
        og.strokeStyle = on ? '#fff' : '#4cc9f0'; og.lineWidth = 2; og.stroke();
      });
      const k = ui.pt, W = s.cols + 1;
      $('status').textContent = ui.flash && performance.now() < ui.flash.until ? ui.flash.msg : ui.maskEdit
        ? `마스크 편집 — 점 ${mk.length}개 (3개 이상이면 적용)`
        : `${s.name} · 점 #${k} (열 ${k % W}, 행 ${Math.floor(k / W)}) = (${(s.points[2 * k] * state.output.w).toFixed(1)}, ${(s.points[2 * k + 1] * state.output.h).toFixed(1)}) px · 출력 ${state.output.w}×${state.output.h}`;
    }
    requestAnimationFrame(drawOverlay);
  }

  /* ---------------- 시작 ---------------- */
  let init = null;
  try { init = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) {}
  state = normalize(init && Array.isArray(init.slices) ? init : { slices: [] }, true);
  if (!state.slices.length) state.slices.push(WB.makeSlice(1));
  r.state = state; state.slices.forEach((s) => r.setMedia(s.id, s.media));
  ui.sel = state.slices[state.slices.length - 1].id;
  r.setPlaying(state.playing);
  layout(); refresh(); drawOverlay(); sendState(); restoreMedia();
  link.send({ type: 'PING' }); // 이미 열려 있는 출력 창(새로고침 전부터 열린 창/탭)에 연결 상태·크기를 다시 묻는다
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(STORE, JSON.stringify(serialize())); } catch (e) {} });
})();

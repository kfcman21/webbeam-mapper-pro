/* WebBeam Mapper Pro - 제어 창(마스터) */
(() => {
  const $ = (id) => document.getElementById(id);
  const { clamp } = WB;
  const STORE = 'webbeam-preset-v1';

  let state = { output: { w: 1920, h: 1080 }, wireframe: true, numbers: true, guides: false, playing: true, test: false, autoTest: true, slices: [] };
  const ui = { sel: null, pt: 0, maskEdit: false, soft: 0, showHidden: false, show: false, outFs: false, mediaErr: {}, loading: [] };
  const blobs = new Map(); // sliceId -> File/Blob (이미지/동영상 원본)
  let outWin = null, connected = false;

  const r = new WB.Renderer($('gl'));
  const ov = $('ov'), og = ov.getContext('2d');

  /* ---------------- 상태 헬퍼 ---------------- */
  const cur = () => state.slices.find((s) => s.id === ui.sel) || null;
  const handles = (s) => (s.mode === 'corner' ? WB.cornerIdx(s) : s.points.map((_, k) => k / 2).filter(Number.isInteger));

  function normalize(o, keepMedia) {
    const st = { output: o.output && o.output.w > 0 ? o.output : { w: 1920, h: 1080 }, wireframe: o.wireframe !== false, numbers: o.numbers !== false, guides: o.outGuides === true, /* 출력 창 보조선: 기본 숨김 */ playing: o.playing !== false, test: false, autoTest: o.autoTest !== false, artEpoch: +o.artEpoch || 0, slices: [] };
    (o.slices || []).forEach((x, i) => {
      const s = Object.assign(WB.makeSlice(i + 1), x);
      s.cols = clamp(Math.round(s.cols) || 4, 2, 8); s.rows = clamp(Math.round(s.rows) || 4, 2, 8);
      if (!Array.isArray(s.points) || s.points.length !== 2 * (s.cols + 1) * (s.rows + 1) || s.points.some((v) => !isFinite(v))) s.points = WB.defaultPoints(s.cols, s.rows);
      s.mask = Object.assign({ points: [], feather: 0 }, x.mask);
      s.media = Object.assign({ type: 'pattern' }, x.media);
      s.blend = Object.assign(WB.defaultBlend(), x.blend); s.crop = Object.assign({ x0: 0, y0: 0, x1: 1, y1: 1 }, x.crop);
      if (!keepMedia && !s.media.ref && (s.media.type === 'image' || s.media.type === 'video' || (s.media.type === 'model' && !s.media.url))) s.media = { type: 'pattern', missing: s.media.name || '', was: Object.assign({}, s.media) }; // 끊긴 미디어: 원래 설정을 기억해 두었다가 다시 연결
      st.slices.push(s);
    });
    return st;
  }
  const serialize = () => ({ app: 'webbeam-mapper-pro', version: 2, output: state.output, wireframe: state.wireframe, numbers: state.numbers, outGuides: state.guides, autoTest: state.autoTest, artEpoch: state.artEpoch || 0, slices: state.slices });

  /* ---------------- 동기화 ---------------- */
  const link = new WB.Link(onMessage);
  const sendState = () => link.send({ type: 'STATE', state: { ...state, selected: ui.sel } });
  const sendMesh = (s) => link.send({ type: 'UPDATE_MESH', sliceId: s.id, vertices: s.points.slice(), mode: s.mode });
  const sendMedia = (s) => link.send({ type: 'MEDIA', sliceId: s.id, media: s.media, blob: blobs.get(s.id) });
  const sendSync = () => link.send({ type: 'SYNC', playing: state.playing, times: r.videoTimes() });

  let saveT = 0;
  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(serialize())); const t = new Date(); $('saveState').textContent = '자동 저장됨 ' + t.toTimeString().slice(0, 5); $('saveState').classList.remove('err'); }
    catch (e) { $('saveState').textContent = '저장 공간 부족'; $('saveState').classList.add('err'); }
  }
  const save = () => { clearTimeout(saveT); $('saveState').textContent = '저장 중…'; saveT = setTimeout(persist, 300); hist.touch(); };
  const changed = () => { sendState(); save(); };
  setInterval(persist, 15000); // 주기적 자동 저장 (끌고 있는 도중의 상태까지)
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

  /* ---------------- 실행 취소 / 다시 실행 ---------------- */
  // 레이어 구성(state.slices)의 스냅숏을 쌓는다. 연속 조작(끌기·슬라이더·방향키)은 0.5초 단위로 한 번에 묶는다.
  const hist = {
    undo: [], redo: [], last: null, t: 0, LIMIT: 120,
    snap: () => JSON.stringify(state.slices),
    reset() { this.undo = []; this.redo = []; this.last = this.snap(); clearTimeout(this.t); updUndo(); },
    commit() { clearTimeout(this.t); const now = this.snap(); if (this.last != null && now !== this.last) { this.undo.push(this.last); if (this.undo.length > this.LIMIT) this.undo.shift(); this.redo = []; } this.last = now; updUndo(); },
    touch() { clearTimeout(this.t); this.t = setTimeout(() => this.commit(), 500); },
  };
  function updUndo() { const u = $('btnUndo'), d = $('btnRedo'); if (u) { u.disabled = !hist.undo.length; d.disabled = !hist.redo.length; } }
  function restoreSlices(json, msg) {
    const prev = new Map(state.slices.map((s) => [s.id, JSON.stringify(s.media)]));
    state.slices = normalize({ slices: JSON.parse(json) }, true).slices; r.state = state;
    state.slices.forEach((s) => { if (prev.get(s.id) !== JSON.stringify(s.media)) { r.setMedia(s.id, s.media, blobs.get(s.id)); if (needsBlob(s) && !blobs.get(s.id)) ensureBlob(s); } });
    if (!state.slices.some((x) => x.id === ui.sel)) ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null;
    ui.pt = 0; refresh(); sendState(); state.slices.forEach(sendMedia); persist(); flash(msg);
  }
  function undo() { hist.commit(); if (!hist.undo.length) return flash('더 되돌릴 작업이 없습니다.'); const cur0 = hist.snap(); hist.redo.push(cur0); hist.last = hist.undo.pop(); restoreSlices(hist.last, '↶ 실행 취소 (다시 실행: Ctrl+Shift+Z)'); updUndo(); }
  function redo() { hist.commit(); if (!hist.redo.length) return flash('다시 실행할 작업이 없습니다.'); hist.undo.push(hist.snap()); hist.last = hist.redo.pop(); restoreSlices(hist.last, '↷ 다시 실행'); updUndo(); }
  $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;

  function onMessage(m) {
    switch (m.type) {
      case 'HELLO':
        setConnected(true);
        if (state.autoTest) { state.test = true; refresh(); } // 출력 창이 열리면 테스트 패턴 자동 표시
        sendState(); state.slices.forEach(sendMedia); sendSync(); break;
      case 'SIZE':
        if (m.fs != null) ui.outFs = !!m.fs;
        setConnected(true);
        if (m.w > 100 && m.h > 100 && (m.w !== state.output.w || m.h !== state.output.h)) { state.output = { w: m.w, h: m.h }; layout(); changed(); }
        break;
      case 'BYE': setConnected(false); break;
      case 'CMD': doCmd(m.cmd); break;
    }
  }
  function setConnected(v) {
    const was = connected; connected = v; const p = $('link'); p.className = 'pill ' + (v ? 'on' : 'off');
    p.textContent = v ? `출력 창 연결됨, ${state.output.w}×${state.output.h}` + (ui.outFs ? ' · 전체 화면' : '') : '출력 창 미연결';
    p.title = v ? '출력 창이 연결되어 있습니다. 해상도는 출력 창 크기를 따릅니다.' : '출력 창 열기를 누르세요. 같은 브라우저의 출력 창과 자동으로 연결됩니다.';
    if (v && !was) coachDone(2);
  }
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
    if (c === 'next' || c === 'prev') return gotoScene(c === 'next' ? 1 : -1);
    if (c === 'wire') state.wireframe = !state.wireframe;
    else if (c === 'numbers') state.numbers = !state.numbers;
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
  $('btnWire').onclick = () => doCmd('wire'); $('btnNums').onclick = () => doCmd('numbers'); $('btnGuides').onclick = () => doCmd('guides'); $('btnPlay').onclick = () => doCmd('play');

  function nudge(dx, dy) {
    const s = cur(); if (!s) return;
    const orig = s.points.slice();
    movePoint(s, ui.pt, dx / state.output.w, dy / state.output.h, orig);
    sendMesh(s); save(); coachDone(3);
  }
  window.addEventListener('keydown', (e) => {
    const t = e.target, tag = t.tagName;
    if (document.querySelector('dialog[open]')) return; // 대화상자가 열려 있으면 그쪽에서 처리
    const typing = tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable || (tag === 'INPUT' && !['checkbox', 'button'].includes(t.type));
    const k = e.key, K = k.toLowerCase(), mod = e.ctrlKey || e.metaKey, step = e.shiftKey ? 10 : 1, s = cur();
    if (mod && !typing && (K === 'z' || K === 'y')) { e.preventDefault(); (K === 'y' || e.shiftKey) ? redo() : undo(); return; }
    if (mod || typing) return;
    if (k === 'Escape' && !$('menu').hidden) return closeMenu();
    if (ui.show) { // 공연 모드: 재생·장면 넘기기만
      if (k === 'Escape') setShow(false);
      else if (k === ' ') { e.preventDefault(); doCmd('play'); }
      else if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); gotoScene(1); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); gotoScene(-1); }
      return;
    }
    if (k === '?') { e.preventDefault(); WBHelp.open('keys'); return; }
    if (e.altKey) { if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); stepLayer(k === 'ArrowUp' ? 1 : -1); } return; }
    if (tag === 'BUTTON' && k === ' ') e.preventDefault(); // 방금 누른 버튼이 Space 로 다시 눌리지 않게 (재생/정지로 씀)
    if (K === 'w') doCmd('wire'); else if (K === 'n') doCmd('numbers'); else if (K === 'g') doCmd('guides'); else if (K === 't') doCmd('test'); else if (K === 'm') doCmd('mode');
    else if (K === 'p') setShow(true);
    else if (k === ' ') { e.preventDefault(); doCmd('play'); }
    else if (k === 'PageDown') { e.preventDefault(); gotoScene(1); } else if (k === 'PageUp') { e.preventDefault(); gotoScene(-1); }
    else if (k === 'Delete') { e.preventDefault(); $('btnDel').click(); }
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
  const endDrag = () => { if (drag) { const was = drag.kind; drag = null; save(); sendState(); if (was === 'pt') coachDone(3); } };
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
    refresh(); sendMedia(s); changed(); coachDone(1);
    return s;
  }
  $('btnAdd').onclick = () => addSlice();
  $('btnDel').onclick = async () => {
    const s = cur(); if (!s) return;
    if (!(await askConfirm('레이어 삭제', `"${s.name}" 레이어를 삭제할까요?\n실수였다면 Ctrl+Z 로 되돌릴 수 있습니다.`, '삭제'))) return;
    const heirs = state.slices.filter((x) => x.media.ref === s.id); // 이 슬라이스의 미디어를 공유 중인 슬라이스
    if (heirs.length) {
      const h0 = heirs[0], blob = blobs.get(s.id);
      h0.media = { ...s.media }; delete h0.media.ref;
      if (blob) { blobs.set(h0.id, blob); idbPut(h0.id, blob); }
      r.setMedia(h0.id, h0.media, blob); sendMedia(h0);
      heirs.slice(1).forEach((h) => { h.media = { ...h.media, ref: h0.id }; });
    }
    // 원본 파일(blob)은 지우지 않고 남겨 둔다: 실행 취소로 레이어를 되살리면 미디어도 함께 돌아오게 (안 쓰는 파일은 다음 실행 때 정리)
    state.slices = state.slices.filter((x) => x !== s);
    r.state = state; ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null;
    refresh(); changed(); flash(`"${s.name}" 레이어를 삭제했습니다. (되돌리기: Ctrl+Z)`);
  };
  const move = (d) => {
    const i = state.slices.findIndex((x) => x.id === ui.sel), j = i + d;
    if (i < 0 || j < 0 || j >= state.slices.length) return;
    [state.slices[i], state.slices[j]] = [state.slices[j], state.slices[i]]; refresh(); changed();
  };
  $('btnUp').onclick = () => move(1); $('btnDown').onclick = () => move(-1);

  const isMissing = (s) => !!(s.media && s.media.missing);
  const loadOf = (id) => ui.loading.find((x) => x.id === id);
  function layerItem(s) {
    const li = document.createElement('li'), miss = isMissing(s), err = ui.mediaErr[s.id], ld = loadOf(s.id);
    li.className = (s.id === ui.sel ? 'sel ' : '') + (s.visible ? '' : 'hid ') + (miss || err ? 'bad' : '');
    li.setAttribute('role', 'option'); li.setAttribute('aria-selected', s.id === ui.sel); li.tabIndex = s.id === ui.sel ? 0 : -1;
    li.innerHTML = `<button class="eye" aria-pressed="${s.visible}"></button><span class="nm"></span>` +
      (ld && !ld.err ? `<span class="ld" title="불러오는 중">${ld.p != null ? Math.round(ld.p * 100) + '%' : '…'}</span>` : '') +
      (miss || err ? '<button class="fix" title="파일 다시 연결">🔗 연결</button>' : '') +
      `<small>${s.mode === 'corner' ? 'PIN' : s.cols + '×' + s.rows}</small>`;
    const eye = li.querySelector('.eye'); eye.textContent = s.visible ? '👁' : '🚫';
    eye.setAttribute('aria-label', (s.visible ? '숨기기: ' : '보이기: ') + s.name); eye.title = s.visible ? '숨기기' : '보이기';
    li.querySelector('.nm').textContent = s.name;
    li.title = s.name + (miss ? `\n⚠ 미디어 끊김: "${s.media.missing}" 파일을 다시 연결하세요` : err ? '\n⚠ ' + err : '');
    eye.onclick = (e) => { e.stopPropagation(); s.visible = !s.visible; refresh(); changed(); };
    const fx = li.querySelector('.fix'); if (fx) fx.onclick = (e) => { e.stopPropagation(); ui.sel = s.id; relinkOne(s); };
    li.onclick = () => { ui.sel = s.id; ui.pt = 0; refresh(); sendState(); };
    li.onkeydown = (e) => { if (e.key === 'Enter') { ui.sel = s.id; refresh(); sendState(); } };
    return li;
  }
  function renderLayers() {
    const ul = $('layers'); ul.innerHTML = '';
    const all = [...state.slices].reverse(), vis = all.filter((s) => s.visible), hid = all.filter((s) => !s.visible);
    const selHidden = hid.some((s) => s.id === ui.sel);
    vis.forEach((s) => ul.appendChild(layerItem(s)));
    if (hid.length) {
      const open = ui.showHidden || selHidden, tg = document.createElement('li');
      tg.className = 'fold'; tg.setAttribute('role', 'presentation');
      tg.innerHTML = `<button aria-expanded="${open}">${open ? '▾' : '▸'} 숨겨진 레이어 ${hid.length}개 ${open ? '접기' : '펼치기'}</button>`;
      tg.querySelector('button').onclick = () => { ui.showHidden = !open; renderLayers(); };
      ul.appendChild(tg);
      if (open) hid.forEach((s) => ul.appendChild(layerItem(s)));
    }
    if (!all.length) { const e = document.createElement('li'); e.className = 'none'; e.textContent = '레이어가 없습니다. ＋ 추가를 누르세요.'; ul.appendChild(e); }
    $('laySum').innerHTML = all.length ? `지금 보이는 레이어 <b>${vis.length}개</b>` + (hid.length ? ` · 숨겨진 레이어 <b>${hid.length}개</b>` : '') : '';
    const bad = state.slices.filter((s) => isMissing(s) || ui.mediaErr[s.id]);
    $('relinkBar').hidden = !bad.length;
    if (bad.length) $('relinkMsg').textContent = `⚠ 미디어가 끊긴 레이어 ${bad.length}개`;
  }
  function stepLayer(d) { // Alt+↑↓: 목록에서 위/아래 레이어 고르기
    const list = [...state.slices].reverse().filter((s) => s.visible || ui.showHidden || s.id === ui.sel);
    if (!list.length) return; const i = list.findIndex((s) => s.id === ui.sel), j = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i) - d));
    ui.sel = list[j].id; ui.pt = 0; refresh(); sendState(); const li = $('layers').querySelector('li.sel'); if (li) li.focus();
  }

  /* 끊긴 미디어 다시 연결 */
  let relinkTarget = null;
  function relinkOne(s) { relinkTarget = s.id; $('relinkIn').multiple = false; $('relinkIn').value = ''; $('relinkIn').click(); }
  $('relinkAll').onclick = () => { relinkTarget = '*'; $('relinkIn').multiple = true; $('relinkIn').value = ''; $('relinkIn').click(); };
  $('mRelinkBtn').onclick = () => { const s = cur(); if (s) relinkOne(s); };
  function relinkWith(s, f) {
    const kd = fileKind(f); if (!kd) return false;
    if (kd === 'video' && !canPlay(f)) { codecHelp(f.name); return false; }
    const was = (s.media && s.media.was) || {}, m = Object.assign({}, was, { type: kd, name: f.name }); delete m.missing; delete m.ref;
    if (kd === 'model') { delete m.url; delete m.lib; }
    delete ui.mediaErr[s.id]; applyMedia(s, m, f); return true;
  }
  $('relinkIn').onchange = (e) => {
    const files = [...e.target.files]; if (!files.length) return;
    if (relinkTarget !== '*') { const s = state.slices.find((x) => x.id === relinkTarget); if (s && relinkWith(s, files[0])) flash(`"${s.name}" 레이어에 ${files[0].name} 을(를) 다시 연결했습니다.`); return; }
    // 여러 파일: 파일 이름이 같은 레이어에 연결하고, 남은 파일은 남은 레이어에 차례로
    const bad = state.slices.filter((s) => isMissing(s) || ui.mediaErr[s.id]); let n = 0; const left = [];
    files.forEach((f) => { const s = bad.find((x) => !x._done && ((x.media.missing || (x.media.was && x.media.was.name) || x.media.name) === f.name)); if (s && relinkWith(s, f)) { s._done = 1; n++; } else left.push(f); });
    left.forEach((f) => { const s = bad.find((x) => !x._done); if (s && relinkWith(s, f)) { s._done = 1; n++; } });
    bad.forEach((s) => delete s._done);
    flash(`${n}개 레이어에 파일을 다시 연결했습니다.` + (bad.length - n > 0 ? ` 아직 ${bad.length - n}개 남았습니다.` : ''));
  };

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
    s.media = media; delete ui.mediaErr[s.id]; blob ? (blobs.set(s.id, blob), idbPut(s.id, blob)) : blobs.delete(s.id);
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
  // 동영상 형식(코덱) 확인: 브라우저가 못 여는 형식이면 변환 안내
  const canPlay = (f) => !/\.(avi|wmv|flv|3gp|mpe?g|ts)$/i.test(f.name) && !/x-msvideo|x-ms-wmv|x-flv/.test(f.type); // 확실히 못 여는 형식만 미리 거르고, 나머지는 실제로 열어 보고 판단
  async function codecHelp(name, code) {
    await askConfirm('이 동영상은 재생할 수 없어요', `"${name}" 의 형식(코덱)을 이 브라우저가 열지 못합니다${code ? ' (오류 코드 ' + code + ')' : ''}.\n\n▶ MP4 (H.264 영상 + AAC 소리) 또는 WebM (VP9) 으로 바꿔서 다시 넣어 주세요.\n· 아이폰 .mov / HEVC(H.265) 영상에서 자주 생깁니다.\n· 무료 프로그램 HandBrake → 프리셋 "Fast 1080p30" → 형식 MP4 로 변환\n· 또는 ffmpeg -i 원본.mov -c:v libx264 -pix_fmt yuv420p -c:a aac 결과.mp4`, '확인', true);
  }
  r.onMediaError = (id, media, kind, code) => {
    const s = state.slices.find((x) => x.id === id); if (!s) return;
    ui.mediaErr[id] = kind === 'video' ? '동영상을 열 수 없습니다 (코덱/형식 확인)' : '이미지를 열 수 없습니다';
    refresh(); if (kind === 'video') codecHelp(media.name || '동영상', code); else flash(`"${media.name || '이미지'}" 를 열 수 없습니다. png, jpg, webp 파일인지 확인하세요.`, 6000);
  };
  function handleFiles(files) {
    const all = [...files].filter(fileKind), bad = all.filter((f) => fileKind(f) === 'video' && !canPlay(f)), list = all.filter((f) => !bad.includes(f));
    if (bad.length) codecHelp(bad.map((f) => f.name).join(', '));
    if (!list.length) return bad.length ? null : flash('지원하지 않는 파일입니다. 이미지(png, jpg, gif, webp), 동영상(mp4, webm) 또는 3D 모델(glb)을 선택하세요.');
    list.forEach((f, i) => {
      if (i > 0 || !cur()) addSlice();
      const kd = fileKind(f);
      applyMedia(cur(), kd === 'model' ? { type: 'model', name: f.name, view: $('mModelView').value, spin: +$('mModelSpin').value, label: $('mModelLabel').value } : { type: kd, name: f.name }, f);
    });
    flash(`${list.length}개 파일을 적용했습니다.`);
  }
  $('mFileIn').onchange = (e) => handleFiles(e.target.files);
  const stage = $('stage');
  ['dragenter', 'dragover'].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); stage.style.outline = '2px dashed #ffb547'; }));
  ['dragleave', 'drop'].forEach((ev) => stage.addEventListener(ev, (e) => { e.preventDefault(); stage.style.outline = ''; }));
  stage.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
  // 빈 화면 안내 위로 끌어다 놓아도 받기
  ['dragover', 'drop'].forEach((ev) => $('empty').addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop') handleFiles(e.dataTransfer.files); }));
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
    // 역사 유물 · 수업 연계: 벽 한 면에 2D 수업 작품(16:9) + 오른쪽에 같은 유물의 Tripo 3D 모형을 나란히
    const LESSON3D = { cheom: ['첨성대', 'cheomseongdae', '첨성대 · 신라'], celadon: ['고려청자 상감', 'celadon-maebyeong', '청자 상감 매병 · 고려'], bell: ['성덕대왕신종', 'seongdeok-bell', '성덕대왕신종 · 통일신라'], hunmin: ['훈민정음', 'hunminjeongeum', '훈민정음 해례본 · 조선'] };
    if (LESSON3D[kind]) {
      const [nm, lib, label] = LESSON3D[kind], ratio = 0.62, gap = 0.015 * W; // ratio = 3D 모형 판의 가로/세로
      const h = Math.min((0.92 * W - gap) / (16 / 9 + ratio), 0.8 * H), a = (h * 16) / 9, m = h * ratio;
      const x0 = (W - (a + gap + m)) / 2, y0 = (H - h) / 2;
      const R = (x, w) => [[x / W, y0 / H], [(x + w) / W, y0 / H], [(x + w) / W, (y0 + h) / H], [x / W, (y0 + h) / H]];
      return [[nm + ' 수업 (2D 작품)', 'flat', R(x0, a), kind], [nm + ' 3D 모형 (Tripo)', 'flat', R(x0 + a + gap, m), M3(lib, 'stage', 0.3, label, ratio)]];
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
    cheom: '역사 작품 "첨성대"를 만들었습니다 (40초 반복). 왼쪽은 쌓는 과정 작품, 오른쪽은 Tripo 3D 첨성대 모형입니다. 두 슬라이스의 모서리를 벽에 맞추세요.',
    hunmin: '역사 작품 "훈민정음"을 만들었습니다 (48초 반복). 왼쪽은 글자를 만든 원리 작품, 오른쪽은 Tripo 3D 훈민정음 해례본 모형입니다. 두 슬라이스의 모서리를 벽에 맞추세요.',
    celadon: '역사 작품 "고려청자 상감"을 만들었습니다 (40초 반복). 왼쪽은 만드는 과정 작품, 오른쪽은 Tripo 3D 청자 매병 모형입니다. 두 슬라이스의 모서리를 벽에 맞추세요.',
    tripo: 'Tripo 3D 모델 "북극곰" 전시를 만들었습니다. 미디어 → 3D 모델에서 다른 모델이나 내 GLB 파일로 바꿀 수 있습니다.',
    holo: '홀로그램 피라미드(4방향) 화면을 만들었습니다. 가운데 네모 표시에 피라미드 꼭지를 놓으세요.',
    bell: '역사 작품 "성덕대왕신종"을 만들었습니다 (36초 반복). 왼쪽은 맥놀이 작품, 오른쪽은 Tripo 3D 성덕대왕신종 모형입니다. 두 슬라이스의 모서리를 벽에 맞추세요.',
    heritage3d: 'Tripo 3D "우리 유산 3D 전시관"을 만들었습니다. 세로 판 3장에 첨성대·고려청자·성덕대왕신종이 하나씩 돌아갑니다. 패널마다 모서리 점을 맞추세요.',
    cheom3d: 'Tripo 3D 모델 "첨성대" 전시를 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    bell3d: 'Tripo 3D 모델 "성덕대왕신종" 전시를 만들었습니다. 벽이나 스크린의 네 모서리에 맞추세요.',
    celadonholo: '고려청자 홀로그램 피라미드(4방향) 화면을 만들었습니다. 가운데 네모 표시에 피라미드 꼭지를 놓으세요.',
  };
  function buildDemo(kind, n0) { // 데모 작품의 슬라이스 묶음 (아직 화면에 넣지 않음)
    const title = $('mArtTitle').value || WBArt.DEFAULT_TITLE;
    return demoSlices(kind).map(([name, face, cs, preset], i) => {
      const s = WB.makeSlice((n0 || 0) + i + 1);
      s.name = name; s.mode = 'corner';
      WB.cornerIdx(s).forEach((k, j) => { s.points[2 * k] = cs[j][0]; s.points[2 * k + 1] = cs[j][1]; });
      WB.applyCornerGrid(s);
      s.media = typeof preset === 'object' ? JSON.parse(JSON.stringify(preset)) : { type: 'art', preset, face, title };
      return s;
    });
  }
  function loadDemo(kind) {
    state.slices.forEach((x) => (x.visible = false));
    const made = buildDemo(kind, state.slices.length);
    made.forEach((s) => { state.slices.push(s); r.setMedia(s.id, s.media); });
    ui.showHidden = false;
    state.artEpoch = Date.now() / 1000; state.test = false; state.playing = true; r.setPlaying(true);
    ui.sel = made[0].id; ui.pt = 0; ui.maskEdit = false; r.state = state;
    refresh(); changed(); made.forEach(sendMedia);
    const hidN = state.slices.filter((x) => !x.visible).length;
    flash((DEMO_MSG[kind] || DEMO_MSG.cube) + ` · 지금 보이는 레이어 ${made.length}개` + (hidN ? `, 숨겨진 레이어 ${hidN}개(접힘)` : ''), 7000);
    coachEnd(true);
  }
  // 데모 작품 목록 (데모 작품 창의 카드)
  const DEMOS = [
    ['기본 작품', [['cube', '빛의 큐브', '상자 1개 · 3면'], ['water', '물의 순환', '세로 판 3장'], ['stars', '북쪽 하늘 별자리', '교실 모서리 두 벽'], ['tree', '사계절 나무', '벽 · 스크린 한 면'], ['ocean', '바다 속 빛', '벽 · 스크린 한 면']]],
    ['역사 유물 · 수업 연계 (2D 작품 + Tripo 3D 모형)', [['cheom', '첨성대', '신라 천문대 · 쌓는 과정'], ['hunmin', '훈민정음', '글자를 만든 원리'], ['celadon', '고려청자 상감', '만드는 과정'], ['bell', '성덕대왕신종', '맥놀이 · 소리의 전달']]],
    ['Tripo 3D 모델', [['heritage3d', '우리 유산 3D 전시관', '세로 판 3장'], ['cheom3d', '첨성대 3D 전시', '벽 · 스크린 한 면'], ['bell3d', '성덕대왕신종 3D 전시', '벽 · 스크린 한 면'], ['celadonholo', '고려청자 홀로그램', '홀로그램 피라미드'], ['tripo', '북극곰 3D 전시', '벽 · 스크린 한 면'], ['holo', '황제펭귄 홀로그램', '홀로그램 피라미드']]],
  ];
  const demoName = (k) => { for (const [, l] of DEMOS) { const d = l.find((x) => x[0] === k); if (d) return d[1]; } return k; };
  function openDemos() {
    const g = $('demoGrid'); g.innerHTML = '';
    DEMOS.forEach(([grp, list]) => {
      const h = document.createElement('h3'); h.textContent = grp; g.appendChild(h);
      const row = document.createElement('div'); row.className = 'cards';
      list.forEach(([k, nm, sub]) => {
        const c = document.createElement('div'); c.className = 'dcard'; c.dataset.k = k;
        c.innerHTML = `<button class="dopen"><b></b><span></span></button><button class="dq" title="장면 큐에 추가 (화면은 그대로)">＋ 장면</button>`;
        c.querySelector('b').textContent = nm; c.querySelector('span').textContent = sub;
        c.querySelector('.dopen').onclick = () => { $('demoDlg').close(); loadDemo(k); };
        c.querySelector('.dq').onclick = (e) => { addScene(demoName(k), buildDemo(k)); e.target.textContent = '✓ 추가됨'; setTimeout(() => (e.target.textContent = '＋ 장면'), 1500); };
        row.appendChild(c);
      });
      g.appendChild(row);
    });
    $('demoDlg').showModal();
  }
  $('btnDemoOpen').onclick = openDemos; $('emDemo').onclick = openDemos; $('demoClose').onclick = () => $('demoDlg').close();

  /* 미디어 원본 보관 (IndexedDB) - 새로고침 후에도 이미지/영상 복원 */
  const idb = () => new Promise((res, rej) => { const q = indexedDB.open('webbeam', 1); q.onupgradeneeded = () => q.result.createObjectStore('media'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  const idbPut = async (k, v) => { try { const d = await idb(); d.transaction('media', 'readwrite').objectStore('media').put(v, k); } catch (e) {} };
  const idbDel = async (k) => { try { const d = await idb(); d.transaction('media', 'readwrite').objectStore('media').delete(k); } catch (e) {} };
  const idbGet = async (k) => { try { const d = await idb(); return await new Promise((r) => { const q = d.transaction('media').objectStore('media').get(k); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); }); } catch (e) { return null; } };
  const needsBlob = (s) => !s.media.ref && (s.media.type === 'image' || s.media.type === 'video' || (s.media.type === 'model' && !s.media.url));
  async function ensureBlob(s) { // 장면 전환·실행 취소로 돌아온 레이어의 원본 파일을 브라우저 저장소에서 다시 꺼낸다
    const b = await idbGet(s.id); if (!b || !state.slices.includes(s)) return;
    blobs.set(s.id, b); r.setMedia(s.id, s.media, b); sendMedia(s); refresh();
  }
  async function restoreMedia() {
    for (const s of state.slices) {
      if (s.media.missing && s.media.was) { // JSON 을 불러왔지만 이 브라우저에 같은 레이어의 원본이 남아 있으면 자동으로 다시 연결
        const b = await idbGet(s.id);
        if (b) { s.media = Object.assign({}, s.media.was); blobs.set(s.id, b); r.setMedia(s.id, s.media, b); sendMedia(s); }
        continue;
      }
      if (!needsBlob(s)) continue;
      const b = blobs.get(s.id) || (await idbGet(s.id));
      if (b) { blobs.set(s.id, b); r.setMedia(s.id, s.media, b); sendMedia(s); }
      else { s.media = { type: 'pattern', missing: s.media.name || '', was: Object.assign({}, s.media) }; r.setMedia(s.id, s.media); sendMedia(s); }
    }
    refresh(); sendState(); save();
  }
  async function pruneMedia() { // 어떤 레이어·장면도 쓰지 않는 원본 파일 정리
    try {
      const keep = new Set(state.slices.map((s) => s.id)); scenes.forEach((sc) => sc.slices.forEach((s) => keep.add(s.id)));
      const d = await idb(), st = d.transaction('media', 'readwrite').objectStore('media'), q = st.getAllKeys();
      q.onsuccess = () => q.result.forEach((k) => { if (!keep.has(k)) st.delete(k); });
    } catch (e) {}
  }

  /* 마스크 */
  $('btnMask').onclick = () => { ui.maskEdit = !ui.maskEdit; refresh(); };
  $('btnMaskClear').onclick = () => { const s = cur(); if (s) { s.mask.points = []; changed(); } };

  function refresh() {
    renderLayers(); renderScenes(); updUndo(); updEmpty();
    const tog = (id, on) => { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
    tog('btnTest', state.test); $('autoTest').checked = state.autoTest;
    tog('btnWire', state.wireframe); tog('btnNums', state.numbers); tog('btnGuides', state.guides);
    $('btnPlay').innerHTML = (state.playing ? '⏸ 정지' : '▶ 재생') + ' <kbd>Space</kbd>';
    $('shPlay').textContent = state.playing ? '⏸ 정지' : '▶ 재생';
    $('btnMask').classList.toggle('on', ui.maskEdit); $('btnMask').textContent = ui.maskEdit ? '마스크 편집 중…' : '마스크 편집';
    ov.style.cursor = ui.maskEdit ? 'cell' : 'crosshair';
    const s = cur(); document.body.classList.toggle('no-sel', !s); $('nosel').hidden = !!s;
    if (!s) return;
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
    $('mName').textContent = m.name ? '현재 파일: ' + m.name : '';
    const bad = m.missing != null || ui.mediaErr[s.id];
    $('mRelink').hidden = !bad;
    if (bad) $('mRelinkMsg').textContent = ui.mediaErr[s.id] ? '⚠ ' + ui.mediaErr[s.id] : `⚠ 미디어가 끊겼습니다: "${m.missing || '파일'}" (JSON 에는 이미지·영상 원본이 들어가지 않아요)`;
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
    let o; try { o = JSON.parse(await f.text()); if (!Array.isArray(o.slices)) throw 0; } catch (err) { return askConfirm('불러오기 실패', '올바른 WebBeam 프리셋 JSON 이 아닙니다.', '확인', true); }
    o.output = state.output; applyState(normalize(o)); coachEnd(true);
    await restoreMedia();
    const miss = state.slices.filter(isMissing).length;
    flash(`"${f.name}" 을(를) 불러왔습니다.` + (miss ? ` ⚠ 미디어가 끊긴 레이어 ${miss}개: 빨간 표시의 🔗 연결 버튼으로 파일을 다시 고르세요.` : ''), 8000);
  };
  $('btnReset').onclick = async () => {
    closeMenu();
    if (await askConfirm('전체 초기화', '모든 레이어와 설정을 지울까요?\n장면 큐는 그대로 남고, Ctrl+Z 로 되돌릴 수 있습니다.', '모두 지우기')) { applyState(normalize({ output: state.output, slices: [] })); flash('초기화했습니다. (되돌리기: Ctrl+Z)'); }
  };

  function applyState(st) { // 슬라이스 전체 교체 (불러오기·초기화·새 작품). 실행 취소로 되돌릴 수 있게 원본 파일은 남겨 둔다
    hist.commit();
    st.numbers = st.numbers !== false; state = st; r.state = state;
    state.slices.forEach((s) => r.setMedia(s.id, s.media, blobs.get(s.id)));
    ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null; ui.pt = 0; ui.maskEdit = false; ui.showHidden = false;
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
    if (ui.show) { og.clearRect(0, 0, w, h); pollLoading(); requestAnimationFrame(drawOverlay); return; } // 공연 모드: 보조선 없이 결과만
    WB.drawGuides(og, w, h, state, { crosshair: true, grid: state.wireframe, numbers: state.numbers, selected: ui.sel });
    pollLoading();
    let msg = '';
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
      msg = ui.maskEdit
        ? `마스크 편집 — 점 ${mk.length}개 (3개 이상이면 적용)`
        : `${s.name} · 점 #${k} (열 ${k % W}, 행 ${Math.floor(k / W)}) = (${(s.points[2 * k] * state.output.w).toFixed(1)}, ${(s.points[2 * k + 1] * state.output.h).toFixed(1)}) px · 출력 ${state.output.w}×${state.output.h}`;
    } else msg = '레이어가 없습니다 · ＋ 추가 또는 파일을 끌어다 놓으세요';
    if (ui.flash && performance.now() < ui.flash.until) msg = ui.flash.msg;
    const st = $('status'); if (st.textContent !== msg) st.textContent = msg; // 바뀔 때만 (화면 읽기 프로그램이 매 프레임 읽지 않게)
    requestAnimationFrame(drawOverlay);
  }

  /* ---------------- 확인 창 ---------------- */
  function askConfirm(title, msg, okLabel, alertOnly) {
    const d = $('confirmDlg');
    $('cfTitle').textContent = title; $('cfMsg').textContent = msg; $('cfYes').textContent = okLabel || '확인';
    $('cfNo').hidden = !!alertOnly; $('cfYes').className = alertOnly ? 'primary' : 'danger-solid';
    return new Promise((res) => {
      const done = (v) => { $('cfYes').onclick = $('cfNo').onclick = null; d.onclose = null; if (d.open) d.close(); res(v); };
      $('cfYes').onclick = () => done(true); $('cfNo').onclick = () => done(false); d.onclose = () => done(false);
      d.showModal(); (alertOnly ? $('cfYes') : $('cfNo')).focus(); // 기본 초점은 안전한 쪽(취소)
    });
  }

  /* ---------------- 메뉴 ---------------- */
  function closeMenu() { $('menu').hidden = true; $('btnMenu').setAttribute('aria-expanded', 'false'); }
  $('btnMenu').onclick = (e) => { e.stopPropagation(); const open = $('menu').hidden; $('menu').hidden = !open; $('btnMenu').setAttribute('aria-expanded', open); if (open) { const f = $('menu').querySelector('button'); if (f) f.focus(); } };
  $('menu').addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(closeMenu, 0); });
  document.addEventListener('click', (e) => { if (!$('menu').hidden && !e.target.closest('.menu-wrap')) closeMenu(); });
  $('mnStart').onclick = () => showStart(true);
  $('mnKeys').onclick = () => WBHelp.open('keys');

  /* ---------------- 오른쪽 패널: 접이식 섹션 ---------------- */
  function setupPanels() {
    let st = {}; try { st = JSON.parse(localStorage.getItem('webbeam-panels') || '{}'); } catch (e) {}
    document.querySelectorAll('#right details.sec').forEach((d) => {
      if (st[d.dataset.k] != null) d.open = st[d.dataset.k];
      d.addEventListener('toggle', () => { st[d.dataset.k] = d.open; try { localStorage.setItem('webbeam-panels', JSON.stringify(st)); } catch (e) {} });
    });
    // 접근성: 슬라이더·선택 상자에 이름 붙이기 (라벨 첫 글자 부분)
    document.querySelectorAll('input[type=range], select, input[type=color]').forEach((el) => {
      if (el.getAttribute('aria-label')) return;
      const lb = el.closest('label'); const t = lb && [...lb.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
      if (t) el.setAttribute('aria-label', t);
    });
  }

  /* ---------------- 장면(Scene) 큐 ---------------- */
  const SCN = 'webbeam-scenes-v1';
  let scenes = []; try { scenes = JSON.parse(localStorage.getItem(SCN) || '[]').filter((x) => x && Array.isArray(x.slices)); } catch (e) {}
  ui.scene = null;
  const saveScenes = () => { try { localStorage.setItem(SCN, JSON.stringify(scenes)); } catch (e) { flash('저장 공간이 부족해 장면을 저장하지 못했습니다.'); } };
  function addScene(name, slices) {
    scenes.push({ id: 'c' + WB.uid(), name, slices: JSON.parse(JSON.stringify(slices)) });
    saveScenes(); renderScenes(); flash(`장면 ${scenes.length} "${name}" 을(를) 장면 큐에 추가했습니다.`);
  }
  $('btnSceneAdd').onclick = () => {
    const vis = state.slices.filter((s) => s.visible);
    if (!vis.length) return flash('보이는 레이어가 없습니다. 장면에는 지금 보이는 레이어만 저장됩니다.');
    const nm = prompt('장면 이름', vis[vis.length - 1].name.replace(/ \(.*\)$/, '') || '장면 ' + (scenes.length + 1));
    if (nm != null) addScene(nm.trim() || '장면 ' + (scenes.length + 1), vis);
  };
  function loadScene(i) {
    const sc = scenes[i]; if (!sc) return;
    hist.commit();
    state.slices = normalize({ slices: JSON.parse(JSON.stringify(sc.slices)) }, true).slices; r.state = state;
    state.slices.forEach((s) => { r.setMedia(s.id, s.media, blobs.get(s.id)); if (needsBlob(s) && !blobs.get(s.id)) ensureBlob(s); });
    state.artEpoch = Date.now() / 1000; state.test = false; state.playing = true; r.setPlaying(true);
    ui.scene = i; ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null; ui.pt = 0; ui.maskEdit = false;
    refresh(); sendState(); state.slices.forEach(sendMedia); save();
    flash(`▶ 장면 ${i + 1}/${scenes.length}: ${sc.name}`);
  }
  function gotoScene(d) {
    if (!scenes.length) return flash('장면 큐가 비어 있습니다. 왼쪽 아래 "＋ 현재 화면 저장" 이나 데모 작품 창의 "＋ 장면" 으로 추가하세요.', 6000);
    const n = scenes.length, i = ui.scene == null ? (d > 0 ? 0 : n - 1) : (ui.scene + d + n) % n;
    loadScene(i);
  }
  let dragScene = -1;
  function renderScenes() {
    const ol = $('scenes'); ol.innerHTML = '';
    scenes.forEach((sc, i) => {
      const li = document.createElement('li'); li.className = i === ui.scene ? 'cur' : ''; li.draggable = true;
      li.innerHTML = '<span class="no"></span><button class="sn"></button><button class="so" title="지금 화면으로 덮어쓰기">⟳</button><button class="sx" title="장면 삭제">✕</button>';
      li.querySelector('.no').textContent = i + 1;
      const sn = li.querySelector('.sn'); sn.textContent = sc.name; sn.title = sc.name + ' (레이어 ' + sc.slices.length + '개) · 누르면 이 장면으로 전환, 두 번 누르면 이름 바꾸기';
      sn.setAttribute('aria-label', `장면 ${i + 1}: ${sc.name}` + (i === ui.scene ? ' (현재)' : ''));
      sn.onclick = () => loadScene(i);
      sn.ondblclick = () => { const nm = prompt('장면 이름', sc.name); if (nm) { sc.name = nm.trim(); saveScenes(); renderScenes(); } };
      li.querySelector('.so').setAttribute('aria-label', `장면 ${i + 1} 을 지금 화면으로 덮어쓰기`);
      li.querySelector('.so').onclick = async () => { const vis = state.slices.filter((s) => s.visible); if (!vis.length) return flash('보이는 레이어가 없습니다.'); if (await askConfirm('장면 덮어쓰기', `"${sc.name}" 을(를) 지금 보이는 레이어 ${vis.length}개로 바꿀까요?`, '덮어쓰기')) { sc.slices = JSON.parse(JSON.stringify(vis)); saveScenes(); renderScenes(); flash('장면을 덮어썼습니다.'); } };
      li.querySelector('.sx').setAttribute('aria-label', `장면 ${i + 1} 삭제`);
      li.querySelector('.sx').onclick = async () => { if (await askConfirm('장면 삭제', `"${sc.name}" 장면을 큐에서 뺄까요?`, '삭제')) { scenes.splice(i, 1); if (ui.scene === i) ui.scene = null; else if (ui.scene > i) ui.scene--; saveScenes(); renderScenes(); } };
      li.ondragstart = () => { dragScene = i; li.classList.add('drag'); };
      li.ondragend = () => li.classList.remove('drag');
      li.ondragover = (e) => e.preventDefault();
      li.ondrop = (e) => { e.preventDefault(); if (dragScene < 0 || dragScene === i) return; const [m] = scenes.splice(dragScene, 1); scenes.splice(i, 0, m); if (ui.scene === dragScene) ui.scene = i; dragScene = -1; saveScenes(); renderScenes(); };
      ol.appendChild(li);
    });
    $('sceneHint').hidden = scenes.length > 2;
    const sh = $('shName'); if (sh) sh.textContent = scenes.length ? (ui.scene != null ? `장면 ${ui.scene + 1}/${scenes.length} · ${scenes[ui.scene].name}` : `장면 ${scenes.length}개 · → 로 시작`) : '장면 큐가 비어 있어요';
    ['shPrev', 'shNext'].forEach((id) => ($(id).disabled = !scenes.length));
  }

  /* ---------------- 공연 모드 ---------------- */
  function setShow(on) {
    ui.show = on; document.body.classList.toggle('show', on); $('showbar').hidden = !on; closeMenu();
    if (on) { state.test = false; state.guides = false; ui.maskEdit = false; coachEnd(true); changed(); $('shNext').focus(); }
    refresh(); requestAnimationFrame(layout);
    flash(on ? '공연 모드: Space 재생/정지 · → 다음 장면 · ← 이전 장면 · Esc 끝내기' : '편집 화면으로 돌아왔습니다.', 5000);
  }
  $('btnShow').onclick = () => setShow(true); $('shExit').onclick = () => setShow(false);
  $('shPlay').onclick = () => doCmd('play'); $('shNext').onclick = () => gotoScene(1); $('shPrev').onclick = () => gotoScene(-1);

  /* ---------------- 3단계 시작 안내 ---------------- */
  const COACH = {
    1: '① 왼쪽 위 <b>＋ 추가</b>를 눌러 빛을 비출 면(슬라이스)을 하나 만드세요. 이미지·동영상 파일을 화면에 끌어다 놓아도 됩니다.',
    2: '② <b>📽 출력 창 열기</b>를 눌러 프로젝터에 띄울 창을 여세요. 프로젝터가 없으면 일반 창으로 연습해도 돼요.',
    3: '③ 미리보기의 <b>모서리 점 4개</b>를 끌어 실제 물체의 모서리에 맞추세요. 점을 누른 뒤 방향키로 1px씩 옮길 수 있어요.',
  };
  const coachOk = (n) => (n === 1 ? state.slices.length > 0 : n === 2 ? connected : false);
  function coachStart() { ui.coach = 1; while (ui.coach <= 3 && coachOk(ui.coach)) ui.coach++; renderCoach(); }
  function coachDone(n, force) {
    if (ui.coach !== n && !force) return;
    ui.coach = n + 1; while (ui.coach <= 3 && coachOk(ui.coach)) ui.coach++;
    if (ui.coach > 3) { coachEnd(true); flash('준비 완료! 이제 미디어를 고르고 T 로 테스트 패턴을 끄면 작품이 나옵니다.', 7000); } else renderCoach();
  }
  function coachEnd() { ui.coach = null; renderCoach(); }
  function renderCoach() {
    const c = $('coach'), n = ui.coach;
    document.querySelectorAll('.coach-hl').forEach((el) => el.classList.remove('coach-hl'));
    c.hidden = !n; if (!n) return updEmpty();
    c.querySelectorAll('li').forEach((li) => { const s = +li.dataset.s; li.className = s < n ? 'done' : s === n ? 'now' : ''; });
    $('coachText').innerHTML = COACH[n];
    const t = document.querySelector('[data-coach="' + n + '"]'); if (t) t.classList.add('coach-hl');
    updEmpty();
  }
  $('coachSkipStep').onclick = () => coachDone(ui.coach, true);
  $('coachEnd').onclick = () => coachEnd();

  /* ---------------- 빈 화면 안내 ---------------- */
  function updEmpty() {
    const vis = state.slices.filter((s) => s.visible), real = vis.some((s) => s.media.type !== 'pattern' || s.media.missing);
    const e = $('empty'); e.hidden = real || ui.show || ui.coach === 2 || ui.coach === 3;
    e.classList.toggle('compact', vis.length > 0);
  }
  $('emPick').onclick = () => { $('mFileIn').value = ''; $('mFileIn').click(); };
  $('emAdd').onclick = () => addSlice();

  /* ---------------- 불러오는 중 표시 ---------------- */
  let loadSig = '', loadT = 0;
  function pollLoading() {
    const now = performance.now(); if (now - loadT < 250) return; loadT = now;
    const L = r.loadingInfo(); ui.loading = L;
    L.forEach((x) => { if (x.err && x.kind === 'model' && !ui.mediaErr[x.id]) ui.mediaErr[x.id] = '3D 모델을 불러오지 못했습니다: ' + String(x.err).slice(0, 60); });
    const sig = JSON.stringify(L.map((x) => [x.id, x.p != null ? Math.round(x.p * 20) : -1, x.err ? 1 : 0]));
    if (sig !== loadSig) { loadSig = sig; renderLayers(); if (cur()) { const m = cur(); $('mRelink').hidden = !(m.media.missing != null || ui.mediaErr[m.id]); if (ui.mediaErr[m.id]) $('mRelinkMsg').textContent = '⚠ ' + ui.mediaErr[m.id]; } }
    const act = L.filter((x) => !x.err), bar = $('loadbar');
    bar.hidden = !act.length || ui.show;
    if (act.length) {
      const known = act.filter((x) => x.p != null), p = known.length ? known.reduce((a, x) => a + x.p, 0) / known.length : null;
      const nm = (id) => { const s = state.slices.find((x) => x.id === id); return s ? s.name : ''; };
      bar.classList.toggle('indet', p == null); bar.querySelector('i').style.width = p == null ? '' : Math.round(p * 100) + '%';
      bar.querySelector('span').textContent = `불러오는 중 ${act.length}개 · ${nm(act[0].id)}` + (p != null ? ` ${Math.round(p * 100)}%` : '');
    }
  }

  /* ---------------- 시작 화면 ---------------- */
  function showStart(force) {
    const auto = localStorage.getItem('webbeam-start-auto') !== '0';
    if (!force && !auto) return;
    const n = state.slices.length, vis = state.slices.filter((s) => s.visible).length;
    $('stResume').hidden = !n;
    if (n) $('stResumeInfo').textContent = `지금 보이는 레이어 ${vis}개` + (n - vis ? ` · 숨겨진 레이어 ${n - vis}개` : '') + (scenes.length ? ` · 장면 ${scenes.length}개` : '') + ' (자동 저장됨)';
    $('stAuto').checked = auto;
    $('start').showModal(); (n ? $('stResume') : $('stNew')).focus();
  }
  $('stAuto').onchange = (e) => localStorage.setItem('webbeam-start-auto', e.target.checked ? '1' : '0');
  const closeStart = () => $('start').close();
  $('stResume').onclick = closeStart; $('stClose').onclick = closeStart;
  $('stNew').onclick = () => {
    closeStart();
    const vis = state.slices.filter((s) => s.visible);
    if (vis.length && vis.some((s) => s.media.type !== 'pattern')) { // 지금 작업은 장면으로 보관해 두고 새로 시작 (잃어버리지 않게)
      const t = new Date(); addScene(`이전 작업 · ${t.getMonth() + 1}/${t.getDate()} ${t.toTimeString().slice(0, 5)}`, vis);
    }
    applyState(normalize({ output: state.output, wireframe: state.wireframe, numbers: state.numbers, autoTest: state.autoTest, slices: [] }));
    coachStart();
    if (scenes.length) flash('새 작품을 시작합니다. 이전 작업은 장면 큐에 보관했어요 (Ctrl+Z 로도 되돌릴 수 있음).', 7000);
  };
  $('stDemo').onclick = () => { closeStart(); openDemos(); };
  $('stLoad').onclick = () => { closeStart(); $('fileJson').click(); };
  $('stHelp').onclick = () => { closeStart(); WBHelp.open('start'); };

  /* ---------------- 시작 ---------------- */
  let init = null;
  try { init = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) {}
  const firstVisit = !init;
  state = normalize(init && Array.isArray(init.slices) ? init : { slices: [] }, true);
  r.state = state; state.slices.forEach((s) => r.setMedia(s.id, s.media));
  ui.sel = state.slices.length ? state.slices[state.slices.length - 1].id : null;
  r.setPlaying(state.playing);
  setupPanels(); hist.reset();
  layout(); refresh(); drawOverlay(); sendState(); restoreMedia().then(() => { hist.reset(); pruneMedia(); });
  showStart(firstVisit);
  link.send({ type: 'PING' }); // 이미 열려 있는 출력 창(새로고침 전부터 열린 창/탭)에 연결 상태·크기를 다시 묻는다
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(STORE, JSON.stringify(serialize())); } catch (e) {} });
})();

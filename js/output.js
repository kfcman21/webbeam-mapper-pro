/* 출력(프로젝터) 창: 제어 창의 상태를 받아 WebGL 로 렌더링만 수행한다. */
(() => {
  const glc = document.getElementById('gl'), ov = document.getElementById('ov'), wait = document.getElementById('wait');
  const r = new WB.Renderer(glc);
  let received = false;

  const link = new WB.Link((m) => {
    switch (m.type) {
      case 'STATE':
        r.state = m.state; r.setPlaying(m.state.playing);
        if (!received) { received = true; wait.style.display = 'none'; }
        break;
      case 'UPDATE_MESH': {
        const s = r.state.slices.find((x) => x.id === m.sliceId);
        if (s) { s.points = m.vertices; if (m.mode) s.mode = m.mode; }
        break;
      }
      case 'MEDIA': r.setMedia(m.sliceId, m.media, m.blob); break;
      case 'SYNC': r.setPlaying(m.playing); r.sync(m.times || {}); break;
      case 'PING': link.send({ type: 'HELLO' }); reportSize(); break; // 제어 창이 나중에 열리거나 새로고침된 경우
    }
  });
  link.peer = window.opener;

  function reportSize() { link.send({ type: 'SIZE', w: window.innerWidth, h: window.innerHeight, fs: typeof isFs === 'function' ? isFs() : false }); }
  window.addEventListener('resize', reportSize);
  window.addEventListener('beforeunload', () => link.send({ type: 'BYE' }));
  link.send({ type: 'HELLO' }); reportSize();

  // 가이드 오버레이 (작업 중에만 표시, G 로 완전히 숨김)
  const g = ov.getContext('2d');
  (function loop() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), w = ov.clientWidth, h = ov.clientHeight;
    if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const st = r.state;
    if (!st.guides) { // 출력 창 보조선은 기본 숨김 (제어 창에서 G 로 켤 때만 표시)
      g.clearRect(0, 0, w, h); document.body.style.cursor = barShown() ? '' : 'none'; }
    else {
      document.body.style.cursor = '';
      WB.drawGuides(g, w, h, st, { crosshair: true, grid: st.wireframe, numbers: st.numbers !== false, selected: st.selected });
    }
    requestAnimationFrame(loop);
  })();

  /* 전체 화면 */
  const bar = document.getElementById('fsbar'), fsBtn = document.getElementById('fsBtn'), fsProj = document.getElementById('fsProj'), fsMsg = document.getElementById('fsmsg');
  var barUntil = 0; // var: 위쪽 그리기 루프가 먼저 불러도 오류 없게
  // F11(브라우저 전체 화면)도 전체 화면으로 본다
  // (함수 선언으로 두어야 위쪽 그리기 루프가 먼저 불러도 오류가 나지 않음)
  function f11() { return !document.fullscreenElement && window.innerWidth >= screen.width - 1 && window.innerHeight >= screen.height - 1; }
  function isFs() { return !!document.fullscreenElement || f11(); }
  function barShown() { return !isFs() || performance.now() < barUntil; }
  function note(msg) { fsMsg.textContent = msg; fsMsg.style.display = msg ? 'block' : 'none'; if (msg) setTimeout(() => { if (fsMsg.textContent === msg) note(''); }, 7000); }
  function updBar() {
    const fs = isFs();
    fsBtn.textContent = document.fullscreenElement ? '✕ 전체 화면 끝내기' : fs ? '✕ 전체 화면 끝내기 (F11)' : '⛶ 전체 화면';
    fsProj.hidden = fs || !(window.screen.isExtended && 'getScreenDetails' in window); // 화면이 2개 이상일 때만
    bar.classList.toggle('hide', !barShown());
  }
  function enterFs(opts) { return document.documentElement.requestFullscreen(opts || {}).then(() => note('')).catch(() => note('브라우저가 전체 화면을 막았습니다. 키보드 F11 을 누르면 브라우저 전체 화면이 됩니다 (다시 F11 로 끝냄).')); }
  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : f11() ? note('F11 을 눌러 브라우저 전체 화면을 끝내세요.') : enterFs());
  async function fsOnProjector() { // 두 번째 화면(프로젝터)에 바로 전체 화면 (창 배치 권한 필요)
    try {
      const d = await window.getScreenDetails();
      const sc = d.screens.find((x) => x !== d.currentScreen) || d.screens.find((x) => !x.isPrimary);
      if (!sc) { note('두 번째 화면을 찾지 못했습니다. Win+P 에서 확장을 고른 뒤 다시 눌러 주세요.'); return enterFs(); }
      return enterFs({ screen: sc });
    } catch (e) {
      note('창 배치 권한이 없어 이 화면에서 전체 화면으로 엽니다. 창을 프로젝터 화면으로 끌어다 놓고 다시 누르세요.');
      return enterFs();
    }
  }
  fsBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleFs(); });
  fsProj.addEventListener('click', (e) => { e.stopPropagation(); fsOnProjector(); });
  bar.addEventListener('dblclick', (e) => e.stopPropagation());
  window.addEventListener('mousemove', () => { barUntil = performance.now() + 2500; updBar(); });
  window.addEventListener('resize', () => { barUntil = 0; updBar(); });
  document.addEventListener('fullscreenchange', () => { barUntil = 0; updBar(); reportSize(); });
  setInterval(updBar, 500);
  updBar();
  window.addEventListener('dblclick', toggleFs);
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'f') toggleFs();
    else if (k === 'w') link.send({ type: 'CMD', cmd: 'wire' });
    else if (k === 'g') link.send({ type: 'CMD', cmd: 'guides' });
    else if (k === 'n') link.send({ type: 'CMD', cmd: 'numbers' });
    else if (e.key === 'PageDown' || e.key === 'ArrowRight') link.send({ type: 'CMD', cmd: 'next' }); // 프레젠터 리모컨: 다음 장면
    else if (e.key === 'PageUp' || e.key === 'ArrowLeft') link.send({ type: 'CMD', cmd: 'prev' });
    else if (k === 't') link.send({ type: 'CMD', cmd: 'test' });
    else if (k === 'm') link.send({ type: 'CMD', cmd: 'mode' });
    else if (e.key === ' ') { e.preventDefault(); link.send({ type: 'CMD', cmd: 'play' }); }
  });
})();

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

  function reportSize() { link.send({ type: 'SIZE', w: window.innerWidth, h: window.innerHeight }); }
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
      g.clearRect(0, 0, w, h); document.body.style.cursor = 'none'; }
    else {
      document.body.style.cursor = '';
      WB.drawGuides(g, w, h, st, { crosshair: true, wireframe: st.wireframe, numbers: true, selected: st.selected });
    }
    requestAnimationFrame(loop);
  })();

  const toggleFs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}));
  window.addEventListener('dblclick', toggleFs);
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'f') toggleFs();
    else if (k === 'w') link.send({ type: 'CMD', cmd: 'wire' });
    else if (k === 'g') link.send({ type: 'CMD', cmd: 'guides' });
    else if (k === 't') link.send({ type: 'CMD', cmd: 'test' });
    else if (k === 'm') link.send({ type: 'CMD', cmd: 'mode' });
    else if (e.key === ' ') { e.preventDefault(); link.send({ type: 'CMD', cmd: 'play' }); }
  });
})();

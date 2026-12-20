/* WebBeam 3D 모델 미디어 (Tripo 등에서 내보낸 GLB/GLTF)
 * Three.js 로 모델을 돌려 그린 화면을 2D 캔버스에 옮기고, 이 캔버스를 슬라이스 텍스처로 쓴다.
 * 제어 창과 출력 창은 같은 시계(작품 시간)로 각도를 계산해 회전이 맞는다.
 * 보여 주기: stage(무대 조명·회전) · holo(홀로그램 피라미드 4방향) · front(정면 고정)
 */
const WBModel = (() => {
  let libP = null;
  const lib = () => libP || (libP = (async () => {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
    const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
    return { THREE, GLTFLoader, DRACOLoader, RoomEnvironment };
  })());
  // 저장소 models/ 폴더의 Tripo 모델 (1.5°C 퀘스트 수업용 6개 + 역사 유물 4개)
  const LIBRARY = [['cheomseongdae', '첨성대'], ['celadon-maebyeong', '고려청자 상감 매병'], ['seongdeok-bell', '성덕대왕신종'], ['hunminjeongeum', '훈민정음 해례본'], ['polar-bear', '북극곰'], ['penguin', '황제펭귄'], ['iceberg', '빙산'], ['glacier-mountain', '빙하 산맥'], ['coastal-city', '해안 도시'], ['pine-tree', '소나무']];
  const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

  // 창 하나에 WebGL 렌더러는 하나만 둔다. 모델마다 따로 만들면 데모를 몇 번 바꾸는 사이 브라우저 한도(약 16개)를 넘어
  // 가장 오래된 컨텍스트(매핑 화면)가 꺼지고 제어 창·출력 창이 검게 변한다.
  let shared = null, envTex = null;
  const scenes = new Set();
  function makeEnv(L) {
    const pm = new L.THREE.PMREMGenerator(shared), old = envTex;
    envTex = pm.fromScene(new L.RoomEnvironment(), 0.04).texture; pm.dispose();
    scenes.forEach((s) => (s.environment = envTex)); if (old) old.dispose();
  }
  function sharedRenderer(L) {
    if (shared) return shared;
    const { THREE } = L;
    shared = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    shared.setPixelRatio(1); shared.setSize(1280, 1000, false); shared.setClearColor(0x000000, 0);
    shared.outputColorSpace = THREE.SRGBColorSpace; shared.toneMapping = THREE.ACESFilmicToneMapping; shared.toneMappingExposure = 1.15;
    shared.domElement.addEventListener('webglcontextrestored', () => makeEnv(L)); // 복구되면 조명 환경맵도 다시 만듦
    makeEnv(L);
    return shared;
  }
  // 공유 렌더러의 왼쪽 아래 vw×vh 영역에 그리고, 그 영역의 캔버스 좌표(왼쪽 위 기준)를 돌려줌
  function draw(r, scene, camera, vw, vh) {
    const el = r.domElement;
    if (vw > el.width || vh > el.height) r.setSize(Math.max(vw, el.width), Math.max(vh, el.height), false);
    r.setViewport(0, 0, vw, vh); r.setScissor(0, 0, vw, vh); r.setScissorTest(true);
    r.render(scene, camera);
    return [0, el.height - vh, vw, vh];
  }

  function create(media, blob) {
    const holo = media.view === 'holo';
    // aspect(가로/세로)가 있으면 그 비율로 그린다: 세로 패널에 16:9 화면을 넣으면 모델이 길쭉하게 늘어나 보이기 때문
    const asp = !holo && +media.aspect > 0.2 && +media.aspect < 5 ? +media.aspect : 0;
    const out = document.createElement('canvas');
    if (holo) { out.width = 1080; out.height = 1080; } else if (asp) { out.height = asp < 1 ? 1000 : Math.round(1000 / asp); out.width = asp < 1 ? Math.round(1000 * asp) : 1000; } else { out.width = 1280; out.height = 720; }
    const g = out.getContext('2d'), st = { ready: false, err: '', disposed: false, p: null };
    let R = null;
    (async () => {
      const L = await lib(); if (st.disposed) return;
      const { THREE } = L, vw = holo ? 360 : out.width, vh = holo ? 360 : out.height;
      const renderer = sharedRenderer(L);
      const scene = new THREE.Scene(); scene.environment = envTex;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3442, 0.5));
      const key = new THREE.DirectionalLight(0xfff4e0, 2.2); key.position.set(3, 5, 4); scene.add(key);
      const rim = new THREE.DirectionalLight(0x8fd0ff, 1.6); rim.position.set(-4, 2.5, -3); scene.add(rim);
      const camera = new THREE.PerspectiveCamera(30, vw / vh, 0.05, 100);
      const loader = new L.GLTFLoader(), draco = new L.DRACOLoader();
      draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/'); loader.setDRACOLoader(draco);
      const url = blob ? URL.createObjectURL(blob) : media.url;
      const gltf = await new Promise((res, rej) => loader.load(url, res, (e) => { if (e && e.total) st.p = e.loaded / e.total; }, rej));
      if (blob) URL.revokeObjectURL(url);
      if (st.disposed) { draco.dispose(); return; }
      scenes.add(scene);
      const obj = gltf.scene, box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const s = 2 / Math.max(size.x, size.y, size.z, 1e-6);
      obj.scale.setScalar(s); obj.position.set(-c.x * s, -c.y * s, -c.z * s);
      const pivot = new THREE.Group(); pivot.add(obj); scene.add(pivot);
      const hgt = size.y * s, rad = (Math.hypot(size.x, size.z) * s) / 2, tf = Math.tan((camera.fov * Math.PI) / 360);
      const dist = Math.max(hgt / 2 / tf, rad / (tf * camera.aspect)) * 1.12 + rad;
      camera.position.set(0, hgt * 0.12, dist); camera.lookAt(0, 0, 0);
      R = { renderer, scene, camera, pivot, draco, vw, vh }; st.ready = true;
    })().catch((e) => { st.err = (e && e.message) || String(e); });

    function text(msg, y, size, color) {
      g.save(); g.font = '700 ' + size + 'px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
      g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = size * 0.4; g.fillText(msg, out.width / 2, y); g.restore();
    }
    return {
      canvas: out,
      status: () => ({ ready: st.ready, err: st.err, p: st.p }),
      render(t) {
        const W = out.width, H = out.height, spin = media.spin != null ? +media.spin : 0.4;
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        if (!holo) { // 무대: 스포트라이트와 바닥 빛
          const rg = g.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.8); rg.addColorStop(0, 'rgba(60,95,150,0.55)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = rg; g.fillRect(0, 0, W, H);
          g.save(); g.translate(W / 2, H * 0.86); g.scale(1, 0.18); const fg = g.createRadialGradient(0, 0, 0, 0, 0, H * 0.5); fg.addColorStop(0, 'rgba(140,200,255,0.45)'); fg.addColorStop(1, 'rgba(140,200,255,0)'); g.fillStyle = fg; g.beginPath(); g.arc(0, 0, H * 0.5, 0, Math.PI * 2); g.fill(); g.restore();
        }
        if (!st.ready) { text(st.err ? '3D 모델을 불러오지 못했어요: ' + st.err.slice(0, 60) : '3D 모델 불러오는 중…' + (st.p != null ? ' ' + Math.round(st.p * 100) + '%' : ''), H / 2, Math.round(H * 0.04), st.err ? '#ff9a9a' : '#cfe8ff'); return; }
        const { renderer, scene, camera, pivot } = R, ang = media.view === 'front' ? 0 : t * spin;
        if (!holo) {
          pivot.rotation.y = ang; pivot.position.y = Math.sin(t * 1.1) * 0.03;
          const sr = draw(renderer, scene, camera, R.vw, R.vh); g.drawImage(renderer.domElement, sr[0], sr[1], sr[2], sr[3], 0, 0, W, H);
          if (media.label) text(media.label, H * 0.93, Math.round(Math.min(H * 0.05, (W * 0.92) / Math.max(media.label.length, 1))), '#ffffff');
          return;
        }
        // 홀로그램 피라미드: 4방향 화면, 머리 쪽이 바깥을 향하게 (가운데 표시에 피라미드 꼭지를 놓음)
        const sz = H / 3;
        [[Math.PI, 0], [Math.PI / 2, Math.PI / 2], [0, Math.PI], [-Math.PI / 2, -Math.PI / 2]].forEach(([rot, view]) => {
          pivot.rotation.y = ang + view; pivot.position.y = 0;
          const sr = draw(renderer, scene, camera, R.vw, R.vh);
          g.save(); g.translate(W / 2, H / 2); g.rotate(rot); g.drawImage(renderer.domElement, sr[0], sr[1], sr[2], sr[3], -sz / 2, -sz * 1.5, sz, sz); g.restore();
        });
        g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2; g.strokeRect(W / 2 - sz * 0.12, H / 2 - sz * 0.12, sz * 0.24, sz * 0.24);
      },
      dispose() {
        st.disposed = true; if (!R) return;
        R.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach((m) => { Object.values(m).forEach((v) => v && v.isTexture && v.dispose()); m.dispose(); }); });
        R.draco.dispose(); scenes.delete(R.scene); R = null; // 공유 렌더러는 남겨 둠
      },
    };
  }
  return { create, LIBRARY };
})();

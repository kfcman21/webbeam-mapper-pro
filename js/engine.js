/* WebBeam Mapper Pro - 공용 엔진 (WebGL2 메쉬 워핑 렌더러 + 동기화 링크 + 오버레이)
 * 제어 창(index.html)과 출력 창(output.html)이 동일하게 사용한다.
 * 좌표계: 모든 제어점은 출력 화면 기준 정규화 좌표 (0..1, 원점 좌상단).
 */
const WB = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  /* ---------------- 슬라이스 / 메쉬 수학 ---------------- */
  function defaultPoints(cols, rows, x0 = 0.2, y0 = 0.2, x1 = 0.8, y1 = 0.8) {
    const p = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) p.push(x0 + (x1 - x0) * i / cols, y0 + (y1 - y0) * j / rows);
    return p;
  }

  function makeSlice(n) {
    return {
      id: 's' + uid(), name: 'Slice ' + n, visible: true, opacity: 1, brightness: 0, contrast: 1,
      mode: 'corner', cols: 4, rows: 4, smooth: true,
      points: defaultPoints(4, 4),
      mask: { points: [], feather: 0 },
      media: { type: 'pattern' },
      blend: defaultBlend(),            // 엣지 블렌딩: 슬라이스 폭/높이 대비 겹침 비율(0~0.5)
      crop: { x0: 0, y0: 0, x1: 1, y1: 1 }, // 텍스처에서 이 슬라이스가 보여줄 영역
    };
  }
  const defaultBlend = () => ({ l: 0, r: 0, t: 0, b: 0, gamma: 2.2, curve: 1 });

  const cornerIdx = (s) => [0, s.cols, (s.rows + 1) * (s.cols + 1) - 1, s.rows * (s.cols + 1)]; // TL TR BR BL

  // 단위 정사각형 -> 임의 사각형 호모그래피 (Heckbert). p = [x0,y0,x1,y1,x2,y2,x3,y3] (TL,TR,BR,BL)
  function homography(p) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = p;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
    const g = (dx3 * dy2 - dx2 * dy3) / den, h = (dx1 * dy3 - dx3 * dy1) / den;
    return { a: x1 - x0 + g * x1, b: x3 - x0 + h * x3, c: x0, d: y1 - y0 + g * y1, e: y3 - y0 + h * y3, f: y0, g, h };
  }
  const cornerPts = (s) => cornerIdx(s).flatMap((k) => [s.points[2 * k], s.points[2 * k + 1]]);

  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  };

  // 슬라이스의 곡면 함수 (u,v in 0..1) -> [x,y]
  function makeSurface(s) {
    const { cols, rows, points: P } = s, W = cols + 1;
    if (s.mode === 'corner') {
      const H = homography(cornerPts(s));
      return (u, v) => { const w = H.g * u + H.h * v + 1; return [(H.a * u + H.b * v + H.c) / w, (H.d * u + H.e * v + H.f) / w]; };
    }
    const at = (i, j) => { i = clamp(i, 0, cols); j = clamp(j, 0, rows); const k = 2 * (j * W + i); return [P[k], P[k + 1]]; };
    if (s.smooth) {
      return (u, v) => {
        const fu = u * cols, fv = v * rows;
        const i = Math.min(Math.floor(fu), cols - 1), j = Math.min(Math.floor(fv), rows - 1);
        const tx = fu - i, ty = fv - j, cx = [], cy = [];
        for (let dj = -1; dj <= 2; dj++) {
          const a = at(i - 1, j + dj), b = at(i, j + dj), c = at(i + 1, j + dj), d = at(i + 2, j + dj);
          cx.push(cr(a[0], b[0], c[0], d[0], tx)); cy.push(cr(a[1], b[1], c[1], d[1], tx));
        }
        return [cr(cx[0], cx[1], cx[2], cx[3], ty), cr(cy[0], cy[1], cy[2], cy[3], ty)];
      };
    }
    return (u, v) => {
      const fu = u * cols, fv = v * rows;
      const i = Math.min(Math.floor(fu), cols - 1), j = Math.min(Math.floor(fv), rows - 1);
      const tx = fu - i, ty = fv - j;
      const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
      const m = (k) => (a[k] * (1 - tx) + b[k] * tx) * (1 - ty) + (c[k] * (1 - tx) + d[k] * tx) * ty;
      return [m(0), m(1)];
    };
  }

  // 코너 핀 모드: 네 모서리로부터 내부 격자점 재계산
  function applyCornerGrid(s) {
    const surf = makeSurface({ ...s, mode: 'corner' });
    const W = s.cols + 1;
    for (let j = 0; j <= s.rows; j++)
      for (let i = 0; i <= s.cols; i++) {
        const [x, y] = surf(i / s.cols, j / s.rows);
        s.points[2 * (j * W + i)] = x; s.points[2 * (j * W + i) + 1] = y;
      }
  }

  // 격자 분할 수 변경 (현재 곡면 형태 유지)
  function resizeGrid(s, cols, rows) {
    const surf = makeSurface(s), pts = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) pts.push(...surf(i / cols, j / rows));
    s.cols = cols; s.rows = rows; s.points = pts;
    if (s.mode === 'corner') applyCornerGrid(s);
  }

  function buildMesh(s) {
    const surf = makeSurface(s);
    const nx = s.mode === 'corner' ? 24 : s.cols * (s.smooth ? 8 : 4);
    const ny = s.mode === 'corner' ? 24 : s.rows * (s.smooth ? 8 : 4);
    const verts = new Float32Array((nx + 1) * (ny + 1) * 4);
    let k = 0;
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / ny, [x, y] = surf(u, v);
        verts[k++] = x * 2 - 1; verts[k++] = 1 - y * 2; verts[k++] = u; verts[k++] = v;
      }
    return { verts, nx, ny };
  }

  /* ---------------- 미디어 소스 ---------------- */
  function patternCanvas() {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 1280, 720); bg.addColorStop(0, '#1b2a49'); bg.addColorStop(1, '#3b1f4a');
    g.fillStyle = bg; g.fillRect(0, 0, 1280, 720);
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
    for (let x = 0; x <= 1280; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
    for (let y = 0; y <= 720; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(1280, y); g.stroke(); }
    g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(3, 3, 1274, 714);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(1280, 720); g.moveTo(1280, 0); g.lineTo(0, 720); g.stroke();
    g.beginPath(); g.arc(640, 360, 280, 0, 7); g.stroke(); g.beginPath(); g.arc(640, 360, 140, 0, 7); g.stroke();
    const bars = ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f'];
    bars.forEach((col, i) => { g.fillStyle = col; g.fillRect(i * (1280 / 7), 620, 1280 / 7, 100); });
    g.fillStyle = '#fff'; g.font = 'bold 110px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('WebBeam', 640, 300); g.font = 'bold 40px sans-serif';
    g.fillText('TEST PATTERN', 640, 400);
    g.textAlign = 'left'; g.fillText('TL', 20, 40); g.textAlign = 'right'; g.fillText('TR', 1260, 40);
    g.textAlign = 'left'; g.fillText('BL', 20, 580); g.textAlign = 'right'; g.fillText('BR', 1260, 580);
    return c;
  }
  function colorCanvas(color) {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const g = c.getContext('2d'); g.fillStyle = color || '#ffffff'; g.fillRect(0, 0, 4, 4); return c;
  }
  function textCanvas(m) {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const g = c.getContext('2d');
    g.fillStyle = m.bg || '#000000'; g.fillRect(0, 0, 1280, 720);
    const lines = String(m.text || 'WebBeam').split('\n');
    let size = 240;
    for (; size > 20; size -= 6) {
      g.font = `bold ${size}px sans-serif`;
      if (Math.max(...lines.map((l) => g.measureText(l).width)) < 1180 && lines.length * size * 1.2 < 660) break;
    }
    g.fillStyle = m.color || '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, 640, 360 + (i - (lines.length - 1) / 2) * size * 1.2));
    return c;
  }

  /* ---------------- WebGL 렌더러 ---------------- */
  const VS = `#version 300 es
in vec2 aPos; in vec2 aUv; out vec2 vUv;
void main(){ vUv=aUv; gl_Position=vec4(aPos,0.,1.); }`;
  const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex, uMask; uniform vec2 uRes; uniform float uOpacity, uBright, uContrast;
uniform vec4 uBlend, uCrop; uniform vec2 uBlendP; // uBlend=(l,r,t,b)  uCrop=(x0,y0,x1,y1)  uBlendP=(gamma,curve)
float ramp(float t, float p){ t=clamp(t,0.,1.); return t<0.5 ? 0.5*pow(2.*t,p) : 1.-0.5*pow(2.*(1.-t),p); }
void main(){
  vec3 c = texture(uTex, mix(uCrop.xy, uCrop.zw, vUv)).rgb;
  c = (c-0.5)*uContrast + 0.5 + uBright;
  float w = 1.;
  if(uBlend.x>0.) w *= ramp(vUv.x/uBlend.x, uBlendP.y);
  if(uBlend.y>0.) w *= ramp((1.-vUv.x)/uBlend.y, uBlendP.y);
  if(uBlend.z>0.) w *= ramp(vUv.y/uBlend.z, uBlendP.y);
  if(uBlend.w>0.) w *= ramp((1.-vUv.y)/uBlend.w, uBlendP.y);
  c = pow(pow(clamp(c,0.,1.), vec3(uBlendP.x))*w, vec3(1./uBlendP.x)); // 감마 보정 후 감쇠 (선형광 기준)
  float m = texture(uMask, vec2(gl_FragCoord.x/uRes.x, 1.0-gl_FragCoord.y/uRes.y)).r;
  o = vec4(clamp(c,0.,1.), uOpacity*m);
}`;

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.state = { slices: [], output: { w: 1920, h: 1080 } };
      this.res = new Map(); this.srcs = new Map(); this.playing = true;
      this.maskCanvas = document.createElement('canvas');
      this._initGL();
      // 그래픽 컨텍스트가 끊겨도(창을 오래 두거나 GPU 부족) 검은 화면으로 멈추지 않고 다시 살린다
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
      canvas.addEventListener('webglcontextrestored', () => {
        this._initGL(); this.res.clear(); this.testTex = null;
        this.srcs.forEach((s) => { s.tex = this.gl.createTexture(); this.gl.bindTexture(this.gl.TEXTURE_2D, s.tex); this._params(); s.dirty = true; });
        this.lost = false;
      });
      const loop = () => { if (!this.lost && !this.gl.isContextLost()) this.frame(); this.raf = requestAnimationFrame(loop); };
      loop();
    }
    _initGL() {
      const canvas = this.canvas;
      const gl = (this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' }));
      if (!gl) throw new Error('WebGL2 를 지원하지 않는 브라우저입니다.');
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      const p = (this.prog = gl.createProgram());
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
      gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aUv'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.u = {}; ['uTex', 'uMask', 'uRes', 'uOpacity', 'uBright', 'uContrast', 'uBlend', 'uCrop', 'uBlendP'].forEach((n) => (this.u[n] = gl.getUniformLocation(p, n)));
      this.white = this._solidTex(255); this.black = this._solidTex(0);
    }
    _solidTex(v) {
      const gl = this.gl, t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255]));
      this._params(); return t;
    }
    _params() {
      const gl = this.gl;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    _testTex() {
      if (!this.testTex) {
        const gl = this.gl; this.testTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.testTex); this._params();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, patternCanvas());
      }
      return this.testTex;
    }

    /* 미디어 */
    setMedia(id, media, blob) {
      this._dropSrc(id);
      if (media.ref) return; // 다른 슬라이스의 미디어를 공유 (frame()에서 ref 로 조회)
      const gl = this.gl, src = { type: media.type, el: null, tex: gl.createTexture(), dirty: true, video: false };
      gl.bindTexture(gl.TEXTURE_2D, src.tex); this._params();
      if (media.type === 'color') src.el = colorCanvas(media.color);
      else if (media.type === 'text') src.el = textCanvas(media);
      else if (media.type === 'image' && blob) {
        const img = new Image(); src.url = URL.createObjectURL(blob);
        src.ready = false; img.onload = () => { src.ready = true; src.dirty = true; }; img.onerror = () => { src.err = 'image'; if (this.onMediaError) this.onMediaError(id, media, 'image'); }; img.src = src.url; src.el = img;
      } else if (media.type === 'video' && blob) {
        const v = document.createElement('video'); src.url = URL.createObjectURL(blob);
        v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
        v.onerror = () => { src.err = 'video'; if (this.onMediaError) this.onMediaError(id, media, 'video', v.error && v.error.code); }; // 코덱/형식 오류
        v.onloadedmetadata = () => { if (!v.videoWidth && !src.err) { src.err = 'video'; if (this.onMediaError) this.onMediaError(id, media, 'video', 'no-video-track'); } }; // 소리만 나오고 화면이 없는 경우(HEVC 등)
        v.src = src.url; src.el = v; src.video = true;
        if (this.playing) v.play().catch(() => {});
      } else if (media.type === 'model' && (blob || media.url) && typeof WBModel !== 'undefined') {
        src.model = WBModel.create(media, blob); src.el = src.model.canvas; // Tripo 등 GLB 3D 모델: 매 프레임 Three.js 로 그림
      } else if (media.type === 'art' && typeof WBArt !== 'undefined') {
        src.el = document.createElement('canvas'); src.art = true; src.media = media; // 매 프레임 생성 아트로 다시 그림
      } else src.el = patternCanvas();
      this.srcs.set(id, src);
    }
    // 불러오는 중인 미디어 목록 (진행 표시용): [{ id, kind, p(0~1 또는 null), err }]
    loadingInfo() {
      const out = [];
      this.srcs.forEach((s, id) => {
        if (s.err) out.push({ id, kind: s.type, p: null, err: s.err });
        else if (s.type === 'image' && s.ready === false) out.push({ id, kind: 'image', p: null });
        else if (s.video && s.el.readyState < 2) out.push({ id, kind: 'video', p: null });
        else if (s.model && s.model.status) { const m = s.model.status(); if (m.err) out.push({ id, kind: 'model', p: null, err: m.err }); else if (!m.ready) out.push({ id, kind: 'model', p: m.p }); }
      });
      return out;
    }
    _dropSrc(id) {
      const s = this.srcs.get(id); if (!s) return;
      this.gl.deleteTexture(s.tex);
      if (s.model) s.model.dispose();
      if (s.video) { s.el.pause(); s.el.removeAttribute('src'); s.el.load(); }
      if (s.url) URL.revokeObjectURL(s.url);
      this.srcs.delete(id);
    }
    setPlaying(p) {
      this.playing = p;
      this.srcs.forEach((s) => { if (s.video) p ? s.el.play().catch(() => {}) : s.el.pause(); });
    }
    sync(times) { // 출력 창 영상 시간 보정
      this.srcs.forEach((s, id) => {
        if (s.video && times[id] != null && s.el.readyState > 0 && Math.abs(s.el.currentTime - times[id]) > 0.25) s.el.currentTime = times[id];
      });
    }
    _artTime() { // 두 창이 같은 시계를 쓰도록 Date.now 기준 (정지 시 그 자리에서 멈춤)
      const now = Date.now() / 1000 - (this.state.artEpoch || 0);
      if (this.playing || this._artT == null) this._artT = now;
      return this._artT;
    }
    videoTimes() { const o = {}; this.srcs.forEach((s, id) => { if (s.video) o[id] = s.el.currentTime; }); return o; }

    /* 리소스 */
    _res(s) {
      let r = this.res.get(s.id);
      if (!r) {
        const gl = this.gl;
        r = { vao: gl.createVertexArray(), vbo: gl.createBuffer(), ibo: gl.createBuffer(), key: '', dim: '', count: 0, maskTex: gl.createTexture(), maskKey: '', useMask: false };
        gl.bindTexture(gl.TEXTURE_2D, r.maskTex); this._params();
        this.res.set(s.id, r);
      }
      return r;
    }
    _updateGeometry(s, r) {
      const key = s.mode + s.cols + s.rows + s.smooth + s.points.join(',');
      if (key === r.key) return; r.key = key;
      const gl = this.gl, m = buildMesh(s);
      gl.bindVertexArray(r.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, r.vbo); gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
      const dim = m.nx + 'x' + m.ny;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, r.ibo);
      if (dim !== r.dim) {
        r.dim = dim; const idx = new Uint32Array(m.nx * m.ny * 6); let k = 0;
        for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) {
          const a = j * (m.nx + 1) + i, b = a + 1, c = a + m.nx + 1, d = c + 1;
          idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c;
        }
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); r.count = idx.length;
      }
      gl.bindVertexArray(null);
    }
    _updateMask(s, r) {
      const o = this.state.output, mk = s.mask || { points: [], feather: 0 };
      const key = JSON.stringify(mk) + o.w + 'x' + o.h;
      if (key === r.maskKey) return; r.maskKey = key;
      r.useMask = mk.points.length >= 3;
      if (!r.useMask) return;
      const mw = 960, mh = Math.max(2, Math.round(mw * o.h / o.w)), c = this.maskCanvas;
      c.width = mw; c.height = mh;
      const g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh);
      g.filter = mk.feather > 0 ? `blur(${(mk.feather * mw / o.w) / 2}px)` : 'none';
      g.fillStyle = '#fff'; g.beginPath();
      mk.points.forEach((p, i) => (i ? g.lineTo(p[0] * mw, p[1] * mh) : g.moveTo(p[0] * mw, p[1] * mh)));
      g.closePath(); g.fill(); g.filter = 'none';
      const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, r.maskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    }

    frame() {
      const gl = this.gl, cv = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.prog); gl.uniform2f(this.u.uRes, w, h); gl.uniform1i(this.u.uTex, 0); gl.uniform1i(this.u.uMask, 1);
      // 텍스처는 프레임당 한 번만 갱신 (같은 영상을 공유하는 슬라이스끼리 프레임이 어긋나지 않도록)
      gl.activeTexture(gl.TEXTURE0);
      const at = this._artTime();
      // 숨긴 슬라이스의 작품·3D 모델은 그리지 않는다 (데모를 여러 번 만들어도 느려지지 않게)
      const shown = new Set(this.state.slices.filter((x) => x.visible && x.opacity > 0).map((x) => (x.media && x.media.ref) || x.id));
      this.srcs.forEach((src, id) => {
        const el = src.el, on = !this.state.test && shown.has(id);
        if (src.art && on) { WBArt.draw(el, src.media, at); src.dirty = true; }
        if (src.model && on) { src.model.render(at); src.dirty = true; }
        if (src.video ? el.readyState >= 2 : src.dirty && (src.type !== 'image' || src.ready)) {
          gl.bindTexture(gl.TEXTURE_2D, src.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); src.dirty = false;
        }
      });
      const live = new Set(), usedSrc = new Set(this.state.slices.map((x) => (x.media && x.media.ref) || x.id));
      for (const s of this.state.slices) {
        live.add(s.id);
        const r = this._res(s);
        if (!s.visible || s.opacity <= 0) continue;
        this._updateGeometry(s, r); this._updateMask(s, r);
        const src = this.srcs.get((s.media && s.media.ref) || s.id);
        gl.activeTexture(gl.TEXTURE0);
        if (this.state.test) gl.bindTexture(gl.TEXTURE_2D, this._testTex()); // 테스트 패턴 모드: 모든 슬라이스에 캘리브레이션 패턴
        else if (!src) gl.bindTexture(gl.TEXTURE_2D, this.black);
        else gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, r.useMask ? r.maskTex : this.white);
        gl.uniform1f(this.u.uOpacity, s.opacity); gl.uniform1f(this.u.uBright, s.brightness); gl.uniform1f(this.u.uContrast, s.contrast);
        const bl = s.blend || defaultBlend(), cp = s.crop || { x0: 0, y0: 0, x1: 1, y1: 1 };
        gl.uniform4f(this.u.uBlend, bl.l, bl.r, bl.t, bl.b); gl.uniform2f(this.u.uBlendP, bl.gamma, bl.curve);
        gl.uniform4f(this.u.uCrop, cp.x0, cp.y0, cp.x1, cp.y1);
        gl.bindVertexArray(r.vao); gl.drawElements(gl.TRIANGLES, r.count, gl.UNSIGNED_INT, 0);
      }
      gl.bindVertexArray(null);
      for (const [id, r] of this.res) if (!live.has(id)) {
        gl.deleteVertexArray(r.vao); gl.deleteBuffer(r.vbo); gl.deleteBuffer(r.ibo); gl.deleteTexture(r.maskTex);
        this.res.delete(id); if (!usedSrc.has(id)) this._dropSrc(id);
      }
    }
  }

  /* ---------------- 창 간 동기화 (BroadcastChannel + postMessage 이중 경로) ---------------- */
  class Link {
    constructor(onmsg) {
      this.peer = null; this.seen = new Set();
      this.bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('webbeam-sync') : null;
      const h = (m) => {
        if (!m || !m._id || this.seen.has(m._id)) return;
        this.seen.add(m._id); if (this.seen.size > 2000) this.seen.clear();
        onmsg(m);
      };
      if (this.bc) this.bc.onmessage = (e) => h(e.data);
      window.addEventListener('message', (e) => h(e.data));
    }
    send(m) {
      m._id = uid(); this.seen.add(m._id);
      if (this.bc) this.bc.postMessage(m);
      if (this.peer && !this.peer.closed) try { this.peer.postMessage(m, '*'); } catch (e) {}
    }
  }

  /* ---------------- 가이드 오버레이 (2D) ---------------- */
  // ctx 는 CSS px 좌표계(w,h)로 이미 스케일된 상태
  function drawGuides(ctx, w, h, state, opt = {}) {
    ctx.clearRect(0, 0, w, h);
    if (opt.crosshair) {
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.setLineDash([6, 6]);
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
      ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 24, 0, 7); ctx.stroke();
    }
    const grid = opt.grid != null ? opt.grid : opt.wireframe; // 격자선과 점 번호는 따로 켜고 끈다
    if (!grid && !opt.numbers) return;
    ctx.font = '11px sans-serif'; ctx.textBaseline = 'middle';
    for (const s of state.slices) {
      if (!s.visible) continue;
      const sel = s.id === opt.selected, surf = makeSurface(s), S = 14;
      ctx.strokeStyle = sel ? 'rgba(80,220,255,.95)' : 'rgba(120,255,160,.6)'; ctx.lineWidth = sel ? 1.5 : 1;
      const line = (f) => { ctx.beginPath(); for (let k = 0; k <= S * 4; k++) { const [x, y] = f(k / (S * 4)); k ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h); } ctx.stroke(); };
      if (grid) {
        for (let j = 0; j <= s.rows; j++) line((t) => surf(t, j / s.rows));
        for (let i = 0; i <= s.cols; i++) line((t) => surf(i / s.cols, t));
      }
      const bl = s.blend; // 블렌드 구간 경계 (주황 점선)
      if (grid && bl && (bl.l || bl.r || bl.t || bl.b)) {
        ctx.save(); ctx.strokeStyle = 'rgba(255,159,28,.95)'; ctx.setLineDash([5, 4]);
        if (bl.l) line((t) => surf(bl.l, t)); if (bl.r) line((t) => surf(1 - bl.r, t));
        if (bl.t) line((t) => surf(t, bl.t)); if (bl.b) line((t) => surf(t, 1 - bl.b));
        ctx.restore();
      }
      if (opt.numbers) {
        ctx.fillStyle = '#ffe14d';
        const W = s.cols + 1, idxs = s.mode === 'corner' ? cornerIdx(s) : s.points.map((_, k) => k / 2).filter(Number.isInteger);
        idxs.forEach((k) => { ctx.fillText(String(k), s.points[2 * k] * w + 6, s.points[2 * k + 1] * h - 6); });
      }
    }
  }

  return { clamp, uid, defaultPoints, defaultBlend, makeSlice, makeSurface, cornerIdx, applyCornerGrid, resizeGrid, Renderer, Link, drawGuides };
})();

/* WebBeam 작품 엔진: 생성 아트 (Canvas 2D)
 * 제어 창과 출력 창이 같은 시계(Date.now)로 같은 장면을 그려 별도 전송 없이 동기화된다.
 * 큐브 면(top/left/right)은 정면 꼭짓점 O 를 원점으로 하는 공통 등각 좌표를 공유하므로
 * 물결·빗방울·파동이 면과 면 사이를 끊김 없이 이어서 흐른다.
 */
const WBArt = (() => {
  const TAU = Math.PI * 2, C = 0.8660254;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const hsl = (h, s, l, a = 1) => 'hsla(' + h + ',' + s + '%,' + l + '%,' + a + ')';
  const PRESETS = [
    ['cube', '빛의 큐브 (전체 쇼 · 48초 반복)'],
    ['outline', '네온 외곽선'],
    ['tunnel', '빠져드는 상자 (입체 착시)'],
    ['tiles', '타일 웨이브'],
    ['plasma', '플라즈마 물결'],
    ['rain', '별빛 비'],
    ['title', '타이틀 문구'],
  ];
  const FACES = [['top', '큐브 윗면'], ['left', '큐브 왼쪽 면'], ['right', '큐브 오른쪽 면'], ['flat', '단일 화면 (벽·스크린)']];
  const DEFAULT_TITLE = 'WebBeam\n빛으로\n그리다';
  const SHADE = { top: 1, left: 0.82, right: 0.66, flat: 1 };
  const FACE_I = { top: 0, left: 1, right: 2, flat: 0 };
  // 각 면의 TL, TR, BL 꼭짓점 (반지름 1 육각형, O=(0,0), 위쪽이 -y)
  const FRAME = { top: [[-C, -0.5], [0, -1], [0, 0]], left: [[-C, -0.5], [0, 0], [-C, 0.5]], right: [[0, 0], [C, -0.5], [0, 1]] };
  const START = { top: 3, left: 1, right: 0, flat: 0 }; // 외곽선이 시작되는 모서리(= O) 인덱스: TL,TR,BR,BL
  const O_UV = { top: [0, 1], left: [1, 0], right: [0, 0], flat: [0.5, 0.5] };

  function gp(face, u, v) {
    const f = FRAME[face];
    if (!f) return [(u - 0.5) * 2, (v - 0.5) * 2];
    const [a, b, c] = f;
    return [a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]), a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1])];
  }
  function uvOf(face, x, y) {
    const f = FRAME[face];
    if (!f) return [x / 2 + 0.5, y / 2 + 0.5];
    const [a, b, c] = f, ex = b[0] - a[0], ey = b[1] - a[1], fx = c[0] - a[0], fy = c[1] - a[1], px = x - a[0], py = y - a[1], det = ex * fy - fx * ey;
    return [(px * fy - fx * py) / det, (ex * py - px * ey) / det];
  }

  function glow(g, path, hue, w, a = 1) {
    if (a <= 0.01) return;
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    [[w * 7, 0.06], [w * 3.5, 0.16], [w * 1.7, 0.5], [w * 0.6, 1]].forEach(([lw, al], i) => {
      g.strokeStyle = i === 3 ? hsl(hue, 100, 92, a) : hsl(hue, 100, 60, al * a); g.lineWidth = lw; path(); g.stroke();
    });
    g.restore();
  }
  function walk(g, pts, len) { // pts 를 따라 len(px) 만큼 선을 이어 그림
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length && len > 0; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], d = Math.hypot(x1 - x0, y1 - y0), k = Math.min(1, len / d);
      g.lineTo(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k); len -= d;
    }
  }

  /* ---------- 장면 1: 네온 외곽선 (O 꼭짓점에서 양쪽으로 빛이 달려 나감) ---------- */
  function outline(g, W, H, t, face) {
    const m = W * 0.015, hue = 190 + 40 * Math.sin(t * 0.8);
    const cs = [[m, m], [W - m, m], [W - m, H - m], [m, H - m]], s = START[face];
    const cw = [0, 1, 2, 3, 4].map((k) => cs[(s + k) % 4]), ccw = [0, 1, 2, 3, 4].map((k) => cs[(s - k + 8) % 4]);
    const half = W + H - 4 * m, p = clamp01(t / 2.2) * half;
    glow(g, () => { g.beginPath(); walk(g, cw, p); walk(g, ccw, p); }, hue, W * 0.006);
    // 이후: O 에서 퍼지는 빛의 파동 (공유 모서리에서 정확히 이어짐)
    if (t > 2.2) {
      const [ou, ov] = O_UV[face], ox = ou * W, oy = ov * H;
      g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
      for (let i = 0; i < 5; i++) {
        const k = ((t - 2.2) * 0.35 + i / 5) % 1, rad = k * W * 1.5;
        glow(g, () => { g.beginPath(); g.arc(ox, oy, rad, 0, TAU); }, hue + 90 * k, W * 0.004, (1 - k) * clamp01(t - 2.2));
      }
      g.restore();
    }
  }

  /* ---------- 장면 2: 빠져드는 상자 (면 안쪽이 움푹 파인 듯한 입체 착시) ---------- */
  function tunnel(g, W, H, t, face) {
    const sh = SHADE[face], s = (d) => 0.5 / (1 + 3 * d);
    const sq = (d) => { const h = s(d); return [[0.5 - h, 0.5 - h], [0.5 + h, 0.5 - h], [0.5 + h, 0.5 + h], [0.5 - h, 0.5 + h]]; };
    const o = sq(0), i = sq(1), lum = [18, 9, 5, 13];
    [[o[0], o[1], i[1], i[0]], [o[1], o[2], i[2], i[1]], [o[2], o[3], i[3], i[2]], [o[3], o[0], i[0], i[3]]].forEach((q, k) => {
      g.fillStyle = hsl(235, 45, lum[k] * sh); g.beginPath();
      q.forEach(([x, y], j) => (j ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.closePath(); g.fill();
    });
    const hue = 280 + 60 * Math.sin(t * 0.5), bw = s(1);
    const grd = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, bw * W * 1.5);
    grd.addColorStop(0, hsl(hue, 100, 75, 0.95)); grd.addColorStop(1, hsl(hue, 100, 30, 0.1));
    g.fillStyle = grd; g.fillRect((0.5 - bw) * W, (0.5 - bw) * H, 2 * bw * W, 2 * bw * H);
    glow(g, () => { g.beginPath(); for (let k = 0; k < 4; k++) { g.moveTo(o[k][0] * W, o[k][1] * H); g.lineTo(i[k][0] * W, i[k][1] * H); } }, hue - 60, W * 0.003, 0.7);
    for (let n = 0; n < 7; n++) {
      const d = (n / 7 + t * 0.18) % 1, h = s(d);
      glow(g, () => { g.beginPath(); g.rect((0.5 - h) * W, (0.5 - h) * H, 2 * h * W, 2 * h * H); }, hue - 120 * d, W * 0.004 * (1 - d * 0.7), (1 - d) * 0.9);
    }
  }

  /* ---------- 장면 3: 타일 웨이브 (O 에서 퍼지는 파도가 타일을 밀어 올림) ---------- */
  function tiles(g, W, H, t, face) {
    const N = 7, sh = SHADE[face], cw = W / N, ch = H / N;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const [x, y] = gp(face, (i + 0.5) / N, (j + 0.5) / N), d = Math.hypot(x, y);
      const e = Math.pow(0.5 + 0.5 * Math.sin(t * 3 - d * 7), 2), hue = (200 + d * 90 + t * 25) % 360;
      const sc = 0.25 + 0.7 * e, px = i * cw + cw * (1 - sc) / 2, py = j * ch + ch * (1 - sc) / 2;
      g.fillStyle = hsl(hue, 85, (10 + 50 * e) * sh); g.fillRect(px, py, cw * sc, ch * sc);
      g.fillStyle = hsl(hue, 90, (35 + 55 * e) * sh, 0.9); g.fillRect(px, py, cw * sc, Math.max(2, ch * sc * 0.08));
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px, py + ch * sc * 0.9, cw * sc, ch * sc * 0.1);
    }
  }

  /* ---------- 장면 4: 플라즈마 물결 (저해상도 계산 후 확대) ---------- */
  let buf = null;
  function plasma(g, W, H, t, face) {
    if (!buf) buf = document.createElement('canvas');
    const bw = face === 'flat' ? 160 : 110, bh = face === 'flat' ? 90 : 110, sh = SHADE[face];
    if (buf.width !== bw || buf.height !== bh) { buf.width = bw; buf.height = bh; }
    const bg = buf.getContext('2d'), img = bg.createImageData(bw, bh), D = img.data;
    const cx = 0.4 * Math.sin(t * 0.3), cy = 0.3 * Math.cos(t * 0.23);
    for (let j = 0, k = 0; j < bh; j++) for (let i = 0; i < bw; i++, k += 4) {
      const [x, y] = gp(face, (i + 0.5) / bw, (j + 0.5) / bh);
      const v = (Math.sin(x * 3.1 + t * 0.9) + Math.sin(y * 3.7 - t * 1.1) + Math.sin((x + y) * 2.3 + t * 0.6) + Math.sin(Math.hypot(x - cx, y - cy) * 7 - t * 2.2)) * 0.25 * Math.PI;
      D[k] = 255 * sh * (0.5 + 0.5 * Math.sin(v * 2 + 0.0));
      D[k + 1] = 255 * sh * (0.5 + 0.5 * Math.sin(v * 2 + 2.1 + t * 0.2)) * 0.8;
      D[k + 2] = 255 * sh * (0.5 + 0.5 * Math.sin(v * 2 + 4.2));
      D[k + 3] = 255;
    }
    bg.putImageData(img, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(buf, 0, 0, W, H);
  }

  /* ---------- 장면 5: 별빛 비 (윗면을 미끄러져 옆면으로 떨어짐) ---------- */
  const DROPS = Array.from({ length: 170 }, (_, k) => {
    const r = (n) => { const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x); };
    return { x: r(1) * 2.2 - 1.1, sp: 0.25 + r(2) * 0.55, ph: r(3) * 3, hue: 170 + r(4) * 130, len: 0.06 + r(5) * 0.14 };
  });
  function rain(g, W, H, t, face) {
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, hsl(240, 60, 6 * SHADE[face])); grd.addColorStop(1, hsl(260, 60, 12 * SHADE[face]));
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    const lw = W * 0.006, out = (u, v) => u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05;
    for (const p of DROPS) {
      const y = -1.2 + ((t * p.sp + p.ph) % 2.6);
      const [u0, v0] = uvOf(face, p.x, y - p.len), [u1, v1] = uvOf(face, p.x, y);
      if (out(u0, v0) && out(u1, v1)) continue;
      const lg = g.createLinearGradient(u0 * W, v0 * H, u1 * W, v1 * H);
      lg.addColorStop(0, hsl(p.hue, 100, 60, 0)); lg.addColorStop(1, hsl(p.hue, 100, 80, 0.95));
      g.strokeStyle = lg; g.lineWidth = lw; g.beginPath(); g.moveTo(u0 * W, v0 * H); g.lineTo(u1 * W, v1 * H); g.stroke();
      g.fillStyle = hsl(p.hue, 100, 90, 0.9); g.beginPath(); g.arc(u1 * W, v1 * H, lw * 1.2, 0, TAU); g.fill();
    }
    g.restore();
  }

  /* ---------- 장면 6: 타이틀 (면마다 한 줄씩 차례로 등장) ---------- */
  function title(g, W, H, t, face, m) {
    const lines = String(m.title || DEFAULT_TITLE).split('\n').map((x) => x.trim());
    const txt = face === 'flat' ? lines.filter(Boolean).join(' ') : lines[FACE_I[face]] || '';
    const hue = (200 + t * 20) % 360, sh = SHADE[face];
    const grd = g.createLinearGradient(0, 0, W, H); grd.addColorStop(0, hsl(hue, 70, 12 * sh)); grd.addColorStop(1, hsl(hue + 60, 70, 6 * sh));
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    const band = ((t * 0.35) % 1.6 - 0.3) * (W + H);
    const sg = g.createLinearGradient(band - W * 0.2, 0, band + W * 0.2, H * 0.4);
    sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.10)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sg; g.fillRect(0, 0, W, H);
    if (!txt) return;
    const delay = face === 'flat' ? 0.3 : 0.3 + FACE_I[face] * 0.9;
    const n = Math.floor(clamp01((t - delay) / 1.6) * txt.length + 0.0001), shown = [...txt].slice(0, n).join('');
    let size = Math.round(H * 0.4);
    g.font = '900 ' + size + 'px sans-serif';
    while (size > 12 && g.measureText(txt).width > W * 0.86) { size -= 4; g.font = '900 ' + size + 'px sans-serif'; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const full = g.measureText(txt).width, part = g.measureText(shown).width, x0 = W / 2 - full / 2 + part / 2;
    g.save(); g.shadowColor = hsl(hue + 120, 100, 60); g.shadowBlur = W * 0.04;
    g.fillStyle = hsl(hue + 120, 100, 88); g.fillText(shown, x0, H / 2); g.restore();
    g.fillStyle = '#fff'; g.fillText(shown, x0, H / 2);
    glow(g, () => { g.beginPath(); g.moveTo(W * 0.12, H / 2 + size * 0.65); g.lineTo(W * 0.12 + W * 0.76 * clamp01((t - delay) / 2), H / 2 + size * 0.65); }, hue + 120, W * 0.004, 0.9);
  }

  const MAP = { outline, tunnel, tiles, plasma, rain, title };
  const SHOW = [outline, tunnel, tiles, plasma, rain, title], SL = 8;

  function size(m) { return (m.face || 'flat') === 'flat' ? [1280, 720] : [720, 720]; }
  function draw(cv, m, t) {
    const face = FACE_I[m.face] != null ? m.face : 'flat', [w, h] = size(m);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    if (!m.preset || m.preset === 'cube') {
      const L = SL * SHOW.length, T = ((t % L) + L) % L, k = Math.floor(T / SL), lt = T - k * SL;
      SHOW[k](g, W, H, lt, face, m);
      const f = Math.min(1, lt / 0.5, (SL - lt) / 0.5);
      if (f < 1) { g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,' + (1 - f) + ')'; g.fillRect(0, 0, W, H); }
      if (face !== 'flat' && k !== 0) glow(g, () => { g.beginPath(); g.rect(W * 0.01, H * 0.01, W * 0.98, H * 0.98); }, 200, W * 0.003, 0.35);
    } else {
      const fn = MAP[m.preset] || outline, loop = m.preset === 'outline' || m.preset === 'title';
      fn(g, W, H, loop ? ((t % 12) + 12) % 12 : t, face, m);
    }
  }
  return { PRESETS, FACES, DEFAULT_TITLE, draw, size };
})();

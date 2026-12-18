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
    ['cube', '빛의 큐브 (상자 3면 · 48초 반복)'],
    ['outline', '네온 외곽선'],
    ['tunnel', '빠져드는 상자 (입체 착시)'],
    ['tiles', '타일 웨이브'],
    ['plasma', '플라즈마 물결'],
    ['rain', '별빛 비'],
    ['title', '타이틀 문구'],
    ['water', '물의 순환 (세 폭 패널 · 32초 반복)'],
    ['stars', '북쪽 하늘 별자리 (교실 모서리 두 벽)'],
    ['tree', '사계절 나무 (벽 한 면 · 48초 반복)'],
    ['ocean', '바다 속 빛 (벽 한 면)'],
  ];
  const FACES = [['top', '큐브 윗면'], ['left', '큐브 왼쪽 면'], ['right', '큐브 오른쪽 면'], ['flat', '단일 화면 (벽·스크린)'],
    ['p0', '세 폭 패널 ① 왼쪽'], ['p1', '세 폭 패널 ② 가운데'], ['p2', '세 폭 패널 ③ 오른쪽'], ['cl', '모서리 두 벽: 왼쪽 벽'], ['cr', '모서리 두 벽: 오른쪽 벽']];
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

  /* ======================= 추가 예시 작품 (파노라마형) =======================
   * 여러 슬라이스가 한 장면을 나눠 맡는 작품: 전체 장면(파노라마)을 프레임마다 한 번만 그리고
   * 슬라이스(면)마다 자기 몫을 잘라 쓴다. 그래서 패널·벽 사이로 구름, 별, 물이 이어서 움직인다.
   */
  const LAYOUT = { p0: ['tri', 0], p1: ['tri', 1], p2: ['tri', 2], cl: ['corner', 0], cr: ['corner', 1] };
  const PANO = { tri: [2160, 960, 3], corner: [1920, 1080, 2], flat: [1280, 720, 1] };
  const rnd = (k, n) => { const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x); };
  const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const lerp = (a, b, k) => a + (b - a) * k;
  const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  function wrapText(g, txt, maxW) {
    const out = []; let line = '';
    for (const w of txt.split(' ')) { const s = line ? line + ' ' + w : w; if (line && g.measureText(s).width > maxW) { out.push(line); line = w; } else line = s; }
    if (line) out.push(line); return out;
  }
  function caption(g, txt, x, y, size, maxW, a, weight = 700, color = '#fff', align = 'center') {
    if (a <= 0.01 || !txt) return 0;
    g.save(); g.globalCompositeOperation = 'source-over'; g.globalAlpha = Math.min(1, a);
    g.font = weight + ' ' + Math.round(size) + 'px ' + FONT; g.textAlign = align; g.textBaseline = 'top';
    g.shadowColor = color === '#222' ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0.9)'; g.shadowBlur = size * 0.4; g.fillStyle = color;
    const ls = wrapText(g, txt, maxW); ls.forEach((l, i) => g.fillText(l, x, y + i * size * 1.28));
    g.restore(); return ls.length * size * 1.28;
  }
  function arrow(g, x0, y0, x1, y1, w, a, hue = 50) {
    if (a <= 0.01) return;
    const an = Math.atan2(y1 - y0, x1 - x0), hl = w * 4.5;
    glow(g, () => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.moveTo(x1 - Math.cos(an - 0.5) * hl, y1 - Math.sin(an - 0.5) * hl); g.lineTo(x1, y1); g.lineTo(x1 - Math.cos(an + 0.5) * hl, y1 - Math.sin(an + 0.5) * hl); }, hue, w, a);
  }

  /* ---------- 작품 A: 물의 순환 (세 폭 패널 · 32초 반복) ---------- */
  const W_STEPS = [
    ['① 증발', '햇볕을 받은 바닷물이 수증기가 되어 하늘로 올라가요'],
    ['② 응결', '높은 곳에서 식은 수증기가 작은 물방울이 되어 구름을 만들어요'],
    ['③ 강수', '구름 속 물방울이 커지고 무거워지면 비나 눈이 되어 내려요'],
    ['④ 다시 바다로', '내린 물은 강과 땅속을 따라 흘러 다시 바다로 모여요'],
  ];
  const VAPOR = Array.from({ length: 80 }, (_, k) => ({ x: 0.03 + rnd(k, 1) * 0.36, ph: rnd(k, 2), sp: 0.12 + rnd(k, 3) * 0.1, w: rnd(k, 4) * TAU }));
  const DROPS2 = Array.from({ length: 120 }, (_, k) => ({ x: rnd(k, 5) * 2 - 1, ph: rnd(k, 6), sp: 0.9 + rnd(k, 7) * 0.5 }));
  function water(g, W, H, t, m, lay) {
    const T = ((t % 32) + 32) % 32, S = Math.min(W / 3, H * 0.75), y0 = H * 0.74;
    const act = (k) => {
      const a = 8 * k, b = a + 8, di = (x) => (x < a ? a - x : x > b ? x - b : 0);
      return clamp01(1 - Math.min(di(T), di(T - 32), di(T + 32)) / 0.9);
    };
    const storm = ease((T - 15) / 3) * (1 - ease((T - 24) / 3));
    // 하늘
    const sky = g.createLinearGradient(0, 0, 0, y0);
    sky.addColorStop(0, hsl(208, 65 - 25 * storm, 38 - 12 * storm)); sky.addColorStop(1, hsl(195, 70 - 30 * storm, 78 - 18 * storm));
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    // 해
    const sx = W * 0.075, sy = H * 0.3, sr = S * 0.075, sa = 0.7 + 0.3 * act(0);
    g.save(); g.globalCompositeOperation = 'lighter';
    const sg = g.createRadialGradient(sx, sy, 0, sx, sy, sr * 4); sg.addColorStop(0, hsl(48, 100, 70, 0.55 * sa)); sg.addColorStop(1, hsl(40, 100, 50, 0));
    g.fillStyle = sg; g.fillRect(sx - sr * 4, sy - sr * 4, sr * 8, sr * 8);
    g.strokeStyle = hsl(48, 100, 70, 0.7 * sa); g.lineWidth = sr * 0.13; g.lineCap = 'round';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + t * 0.15, r1 = sr * 1.35, r2 = sr * (1.75 + 0.3 * Math.sin(t * 3 + i));
      g.beginPath(); g.moveTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1); g.lineTo(sx + Math.cos(a) * r2, sy + Math.sin(a) * r2); g.stroke();
    }
    g.restore();
    g.fillStyle = hsl(48, 100, 62); g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    // 구름 상태
    const grow = T < 8 ? 0.3 + 0.2 * (T / 8) : T < 14 ? 0.5 + 0.5 * ease((T - 8) / 6) : T < 24 ? 1 : 1 - 0.6 * ease((T - 24) / 4);
    const mv = ease((T - 12) / 5), cx = W * (0.5 + 0.3 * mv), cy = H * (0.36 - 0.06 * mv), cs = S * 0.2 * grow;
    const ca = T < 4 ? 0.15 + 0.55 * (T / 4) : T < 8 ? 0.7 + 0.3 * ((T - 4) / 4) : T < 25 ? 1 : T < 28 ? 1 - (T - 25) / 3 : 0;
    // 비 (산·땅 뒤에서 내림)
    const rainI = ease((T - 16.5) / 1.5) * (1 - ease((T - 24.5) / 1.5));
    if (rainI > 0.01) {
      const top = cy + cs * 0.25, bot = H * 0.8, len = S * 0.045;
      g.save(); g.strokeStyle = hsl(205, 90, 85, 0.85 * rainI); g.lineWidth = Math.max(1.5, S * 0.006); g.lineCap = 'round'; g.beginPath();
      for (const p of DROPS2) { const y = top + ((t * p.sp + p.ph) % 1) * (bot - top), x = cx + p.x * cs * 1.15 - (y - top) * 0.06; g.moveTo(x, y); g.lineTo(x - len * 0.06, y + len); }
      g.stroke(); g.restore();
    }
    // 산과 눈 덮인 봉우리
    const mtn = [[0.58, 0.745], [0.7, 0.55], [0.76, 0.5], [0.84, 0.38], [0.91, 0.47], [0.96, 0.43], [1.01, 0.52], [1.01, 0.745]];
    const mg = g.createLinearGradient(0, H * 0.38, 0, y0); mg.addColorStop(0, hsl(100, 22, 40)); mg.addColorStop(1, hsl(110, 40, 25));
    g.fillStyle = mg; g.beginPath(); mtn.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.closePath(); g.fill();
    const snowK = 1 + 0.45 * ease((T - 18) / 4) * (1 - ease((T - 28) / 3));
    g.fillStyle = 'rgba(245,250,255,0.95)'; g.beginPath(); g.moveTo(W * 0.84, H * 0.38);
    [[0.028, 0.04], [0.012, 0.033], [0, 0.046], [-0.013, 0.034], [-0.028, 0.042]].forEach(([dx, dy]) => g.lineTo(W * (0.84 + dx * snowK), H * (0.38 + dy * snowK)));
    g.closePath(); g.fill();
    // 땅, 흙(땅속)
    g.fillStyle = hsl(105, 45, 33); g.beginPath(); g.moveTo(W * 0.36, H); g.lineTo(W * 0.36, y0 + H * 0.02);
    g.bezierCurveTo(W * 0.42, y0 - H * 0.03, W * 0.5, y0 - H * 0.01, W * 0.6, y0 - H * 0.005); g.lineTo(W, y0 - H * 0.01); g.lineTo(W, H); g.closePath(); g.fill();
    const soil = g.createLinearGradient(0, H * 0.86, 0, H); soil.addColorStop(0, hsl(30, 35, 26)); soil.addColorStop(1, hsl(25, 35, 14));
    g.fillStyle = soil; g.fillRect(W * 0.36, H * 0.86, W * 0.64, H * 0.14);
    // 땅속을 흐르는 물 (④ 단계에서 또렷해짐)
    const gw = 0.15 + 0.85 * act(3);
    g.fillStyle = hsl(200, 90, 70, 0.8 * gw);
    for (let k = 0; k < 26; k++) { const s = (t * 0.06 + rnd(k, 21)) % 1, x = W * (0.97 - s * 0.55), y = H * (0.88 + rnd(k, 22) * 0.1); g.beginPath(); g.arc(x, y, S * 0.006, 0, TAU); g.fill(); }
    // 강
    const river = () => { g.beginPath(); g.moveTo(W * 0.87, H * 0.47); g.bezierCurveTo(W * 0.84, H * 0.6, W * 0.78, H * 0.66, W * 0.7, H * 0.74); g.bezierCurveTo(W * 0.62, H * 0.8, W * 0.55, H * 0.79, W * 0.42, H * 0.775); };
    g.save(); g.lineCap = 'round'; g.strokeStyle = hsl(200, 75, 48); g.lineWidth = S * 0.024; river(); g.stroke();
    g.setLineDash([S * 0.03, S * 0.05]); g.lineDashOffset = -t * S * (0.12 + 0.3 * act(3)); g.strokeStyle = hsl(195, 100, 82, 0.35 + 0.6 * act(3)); g.lineWidth = S * 0.01; river(); g.stroke();
    g.restore();
    // 바다
    const sea = g.createLinearGradient(0, y0, 0, H); sea.addColorStop(0, hsl(200, 80, 46)); sea.addColorStop(1, hsl(215, 80, 22));
    g.fillStyle = sea; g.beginPath(); g.moveTo(0, H);
    for (let i = 0; i <= 40; i++) g.lineTo((i / 40) * W * 0.42, y0 + Math.sin(i * 0.9 + t * 2) * H * 0.006);
    g.quadraticCurveTo(W * 0.44, y0 + H * 0.03, W * 0.45, H); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = Math.max(1, S * 0.004);
    for (let k = 0; k < 9; k++) { const x = W * (0.02 + ((rnd(k, 23) + t * 0.01) % 1) * 0.38), y = y0 + H * (0.03 + rnd(k, 24) * 0.2); g.beginPath(); g.moveTo(x, y); g.lineTo(x + S * 0.05, y); g.stroke(); }
    // 수증기
    const vi = 0.18 + 0.82 * act(0);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const p of VAPOR) {
      const s = (t * p.sp + p.ph) % 1, x = W * (p.x + s * s * (0.5 - p.x) * 0.5) + Math.sin(t * 1.5 + p.w + s * 6) * S * 0.02, y = y0 - s * (y0 - H * 0.3);
      const a = vi * Math.sin(Math.PI * s) * 0.5, r = S * (0.012 + 0.022 * s);
      const rg = g.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, 'rgba(255,255,255,' + a + ')'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    g.restore();
    // 응결: 작은 물방울이 구름으로 모임
    const ci = act(1);
    if (ci > 0.01 && ca > 0.01) {
      g.fillStyle = hsl(195, 100, 92, 0.9);
      for (let k = 0; k < 46; k++) { const s = (t * 0.35 + rnd(k, 8)) % 1, an = rnd(k, 9) * TAU, rr = cs * (2.6 - 1.9 * s); g.globalAlpha = ci * s; g.beginPath(); g.arc(cx + Math.cos(an) * rr * 1.3, cy + Math.sin(an) * rr * 0.8, S * 0.007, 0, TAU); g.fill(); }
      g.globalAlpha = 1;
    }
    // 구름
    if (ca > 0.01) {
      const L = 97 - 37 * storm, puffs = [[-1, 0.1, 0.5], [-0.55, -0.22, 0.6], [0.05, -0.4, 0.72], [0.62, -0.18, 0.6], [1.02, 0.1, 0.48], [0.35, 0.16, 0.62], [-0.3, 0.18, 0.58]];
      g.save(); g.globalAlpha = ca;
      for (const [dx, dy, r] of puffs) {
        const x = cx + dx * cs, y = cy + dy * cs, rr = r * cs, cg = g.createRadialGradient(x, y - rr * 0.4, rr * 0.1, x, y, rr);
        cg.addColorStop(0, hsl(210, 20, L)); cg.addColorStop(1, hsl(215, 22, L - 14)); g.fillStyle = cg; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
      }
      g.restore();
    }
    // 단계 화살표
    const aw = S * 0.006, bob = (Math.sin(t * 4) * 0.5 + 0.5) * S * 0.03;
    [0.1, 0.2, 0.3].forEach((x) => arrow(g, W * x, y0 - H * 0.05 - bob, W * x, H * 0.47 - bob, aw, act(0) * 0.9));
    arrow(g, W * 0.33, H * 0.46, cx - cs * 1.45, cy + cs * 0.3, aw, act(1) * 0.9);
    arrow(g, cx, cy + cs * 0.9 + bob, cx, H * 0.6 + bob, aw, act(2) * 0.9);
    arrow(g, W * 0.62, H * 0.71, W * 0.46, H * 0.71, aw, act(3) * 0.9);
    // 단계 이름과 설명
    const LP = [[W / 6, H * 0.045], [W / 2, H * 0.045], [(W * 5) / 6, H * 0.045], [W / 2, H * 0.855]], ls = S * 0.085, ss = S * 0.045;
    W_STEPS.forEach(([name, sub], k) => {
      const a = act(k), [x, y] = LP[k], yy = k === 3 ? y - ls * 0.9 : y;
      caption(g, name, x, yy, ls * (0.9 + 0.1 * a), W / 3.2, 0.35 + 0.65 * a, 900, a > 0.5 ? '#fff6c2' : '#ffffff');
      caption(g, sub, x, yy + ls * 1.12, ss, (W / 3) * 0.86, a, 700);
    });
  }

  /* ---------- 작품 B: 북쪽 하늘 별자리 (교실 모서리 두 벽) ---------- */
  const SKY = Array.from({ length: 900 }, (_, k) => ({ r: Math.sqrt(rnd(k, 11)) * 1.25, a: rnd(k, 12) * TAU, s: 0.5 + rnd(k, 13) * rnd(k, 13) * 2.2, ph: rnd(k, 14) * TAU, sp: 0.6 + rnd(k, 15) * 2.4, h: rnd(k, 16) < 0.15 ? 25 : rnd(k, 16) < 0.4 ? 215 : 55 }));
  const DIPPER = [[0, 0.22], [0, 0.265], [-0.067, 0.27], [-0.075, 0.222], [-0.125, 0.228], [-0.17, 0.24], [-0.215, 0.272]];
  const DIPPER_L = [[0, 1], [1, 2], [2, 3], [3, 0], [3, 4], [4, 5], [5, 6]];
  const CASSIO = [[0.2, -0.075], [0.245, 0.0], [0.29, -0.05], [0.335, 0.02], [0.385, -0.06]], CASSIO_L = [[0, 1], [1, 2], [2, 3], [3, 4]];
  function stars(g, W, H, t, m, lay) {
    const U = H * 1.05, px = W * (lay === 'corner' ? 0.535 : 0.5), py = H * 0.42, rot = (-t * TAU) / 240, k = H / 1080;
    const cr = Math.cos(rot), sr = Math.sin(rot), P = (x, y) => [px + (x * cr - y * sr) * U, py + (x * sr + y * cr) * U];
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, hsl(232, 60, 5)); bg.addColorStop(0.7, hsl(242, 45, 11)); bg.addColorStop(1, hsl(262, 40, 22));
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (const st of SKY) {
      const a = st.a + rot, x = px + Math.cos(a) * st.r * U, y = py + Math.sin(a) * st.r * U;
      if (x < -5 || x > W + 5 || y < -5 || y > H * 0.9) continue;
      g.fillStyle = hsl(st.h, 60, 86, 0.9 * (0.55 + 0.45 * Math.sin(t * st.sp + st.ph))); g.beginPath(); g.arc(x, y, st.s * k * 1.4, 0, TAU); g.fill();
    }
    const L = ((t % 30) + 30) % 30, fade = clamp01((30 - L) / 2);
    const con = (pts, lines, th, hue, name, delay) => {
      const c = Math.cos(th), s = Math.sin(th), raw = pts.map(([x, y]) => [x * c - y * s, x * s + y * c]), Q = raw.map(([x, y]) => P(x, y));
      // 일주 운동 자취
      g.lineWidth = 1.6 * k; g.strokeStyle = hsl(hue, 80, 80, 0.16);
      raw.forEach(([x, y]) => { const r = Math.hypot(x, y) * U, a0 = Math.atan2(y, x) + rot; g.beginPath(); g.arc(px, py, r, a0, a0 + 0.45); g.stroke(); });
      const pr = clamp01((L - delay) / 4) * lines.length;
      g.strokeStyle = hsl(hue, 90, 75, 0.8 * fade); g.lineWidth = 2.4 * k; g.lineCap = 'round'; g.beginPath();
      lines.forEach(([a, b], i) => { const f = clamp01(pr - i); if (f <= 0) return; const [x0, y0] = Q[a], [x1, y1] = Q[b]; g.moveTo(x0, y0); g.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f); });
      g.stroke();
      Q.forEach(([x, y], i) => {
        const r = (5 + Math.sin(t * 2 + i) * 0.8) * k, rg = g.createRadialGradient(x, y, 0, x, y, r * 4);
        rg.addColorStop(0, hsl(hue, 80, 95, 1)); rg.addColorStop(0.25, hsl(hue, 90, 75, 0.6)); rg.addColorStop(1, hsl(hue, 90, 60, 0));
        g.fillStyle = rg; g.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
      });
      const mx = Q.reduce((a, q) => a + q[0], 0) / Q.length, my = Q.reduce((a, q) => a + q[1], 0) / Q.length;
      const ox = mx - px, oy = my - py, od = Math.hypot(ox, oy) || 1;
      caption(g, name, mx + (ox / od) * 95 * k, my + (oy / od) * 95 * k - 20 * k, 40 * k, 600 * k, clamp01((L - delay - 4) / 1) * fade, 800, hsl(hue, 90, 85));
      return Q;
    };
    const DQ = con(DIPPER, DIPPER_L, Math.PI / 2, 45, '북두칠성', 1.5);
    con(CASSIO, CASSIO_L, 0, 320, '카시오페이아자리', 5.5);
    g.globalCompositeOperation = 'lighter';
    // 북극성 찾기 안내선 (국자 끝 두 별 간격의 약 5배)
    const pa = clamp01((L - 11) / 1) * clamp01((21 - L) / 1);
    if (pa > 0.01) {
      const [mx0, my0] = DQ[1], [dx0, dy0] = DQ[0], len = clamp01((L - 11) / 3);
      g.save(); g.setLineDash([10 * k, 10 * k]); g.strokeStyle = hsl(55, 100, 75, 0.85 * pa); g.lineWidth = 2.5 * k;
      g.beginPath(); g.moveTo(mx0, my0); g.lineTo(mx0 + (px - mx0) * len, my0 + (py - my0) * len); g.stroke(); g.restore();
      caption(g, '국자 끝 두 별 간격의 약 5배만큼 가면 북극성', lay === 'corner' ? W * 0.75 : px, py + 82 * k, 30 * k, 520 * k, pa * clamp01((L - 13) / 1), 700, hsl(55, 100, 85));
    }
    // 북극성
    const pp = 0.8 + 0.2 * Math.sin(t * 1.7);
    const pg = g.createRadialGradient(px, py, 0, px, py, 34 * k); pg.addColorStop(0, 'rgba(255,255,255,1)'); pg.addColorStop(0.2, hsl(200, 100, 85, 0.7 * pp)); pg.addColorStop(1, hsl(200, 100, 70, 0));
    g.fillStyle = pg; g.fillRect(px - 34 * k, py - 34 * k, 68 * k, 68 * k);
    glow(g, () => { g.beginPath(); g.moveTo(px - 26 * k * pp, py); g.lineTo(px + 26 * k * pp, py); g.moveTo(px, py - 26 * k * pp); g.lineTo(px, py + 26 * k * pp); }, 200, 1.2 * k, 0.8);
    g.restore();
    caption(g, '북극성', px, py + 30 * k, 40 * k, 400 * k, 0.95, 900, '#dff4ff');
    // 별똥별
    const n = Math.floor(t / 9), ss = t - n * 9;
    if (ss < 1.1) {
      const x0 = W * (0.08 + rnd(n, 31) * 0.45), y0 = H * (0.05 + rnd(n, 32) * 0.18), dx = W * 0.32, dy = H * 0.12, p = ss / 1.1, hx = x0 + dx * p, hy = y0 + dy * p;
      glow(g, () => { g.beginPath(); g.moveTo(hx - dx * 0.25 * Math.min(1, p * 3), hy - dy * 0.25 * Math.min(1, p * 3)); g.lineTo(hx, hy); }, 200, 2 * k, 1 - p);
    }
    // 지평선 빛과 땅 (나무·학교 실루엣)
    const hg = g.createLinearGradient(0, H * 0.72, 0, H * 0.88); hg.addColorStop(0, 'rgba(120,90,170,0)'); hg.addColorStop(1, 'rgba(150,110,190,0.35)');
    g.fillStyle = hg; g.fillRect(0, H * 0.72, W, H * 0.16);
    g.fillStyle = '#05060b'; g.beginPath(); g.moveTo(0, H);
    for (let i = 0; i <= 80; i++) { const x = (i / 80) * W; g.lineTo(x, H * (0.86 + 0.025 * Math.sin((i / 80) * 7 + 1) + 0.012 * Math.sin((i / 80) * 19))); }
    g.lineTo(W, H); g.closePath(); g.fill();
    for (let i = 0; i < 14; i++) {
      const x = W * rnd(i, 41), h = H * (0.05 + rnd(i, 42) * 0.06), w = h * 0.45, b = H * 0.875;
      if (Math.abs(x - W * 0.72) < W * 0.08) continue;
      g.beginPath(); g.moveTo(x, b - h); g.lineTo(x + w / 2, b); g.lineTo(x - w / 2, b); g.closePath(); g.fill();
    }
    const bx = W * 0.66, bw = W * 0.12, bh = H * 0.07, by = H * 0.87 - bh;
    g.fillRect(bx, by, bw, bh + H * 0.03); g.fillRect(bx + bw * 0.42, by - bh * 0.45, bw * 0.16, bh * 0.5);
    g.fillStyle = hsl(45, 90, 65, 0.85);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) if (rnd(i + j * 7, 43 + Math.floor(t / 6)) > 0.45) g.fillRect(bx + bw * (0.06 + i * 0.155), by + bh * (0.18 + j * 0.42), bw * 0.08, bh * 0.2);
    // 설명
    const cw = lay === 'corner' ? W / 2 : W, cxp = lay === 'corner' ? W * 0.25 : W / 2, ca2 = clamp01((L - 6) / 1) * clamp01((28 - L) / 1);
    const hgt = caption(g, '북쪽 하늘의 별들은 북극성을 중심으로 시계 반대 방향으로 돌아요', cxp, H * 0.885, 30 * k, cw * 0.86, ca2, 800);
    caption(g, '실제 하늘은 하루에 약 한 바퀴, 이 작품은 4분에 한 바퀴', cxp, H * 0.885 + hgt, 22 * k, cw * 0.86, ca2 * 0.85, 600, '#c9d4ff');
  }

  /* ---------- 작품 C: 사계절 나무 (벽 한 면 · 48초 반복) ---------- */
  const TREE = (() => {
    const nodes = [];
    const rec = (rel, len, d, seed, parent) => {
      const id = nodes.length; nodes.push({ rel, len, d, kids: [], parent }); if (parent >= 0) nodes[parent].kids.push(id);
      if (d >= 7) return;
      const n = d < 4 && rnd(seed, 1) < 0.3 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const sp = 0.32 + rnd(seed, i + 2) * 0.3, a = (n === 2 ? (i ? sp : -sp) : (i - 1) * sp * 1.15) + (rnd(seed, i + 7) - 0.5) * 0.25;
        rec(a, len * (0.72 + rnd(seed, i + 4) * 0.1), d + 1, seed * 3 + i + 1, id);
      }
    };
    rec(0, 0.3, 0, 1, -1);
    // 크기 측정 (흔들림 없이)
    let minY = 0, maxX = 0; const pos = [];
    const walk = (id, x, y, ang) => { const nd = nodes[id], a = ang + nd.rel, x1 = x + Math.sin(a) * nd.len, y1 = y - Math.cos(a) * nd.len; pos[id] = [x1, y1]; minY = Math.min(minY, y1); maxX = Math.max(maxX, Math.abs(x1)); nd.kids.forEach((c) => walk(c, x1, y1, a)); };
    walk(0, 0, 0, 0);
    const leaves = [];
    nodes.forEach((nd, id) => { if (nd.d >= 6) for (let j = 0; j < (nd.d === 7 ? 4 : 2); j++) { const q = leaves.length; leaves.push({ id, ox: (rnd(q, 51) - 0.5) * 0.09, oy: (rnd(q, 52) - 0.5) * 0.07, r1: rnd(q, 53), r2: rnd(q, 54), r3: rnd(q, 55) * TAU, dx: (rnd(q, 56) - 0.5) * 0.25 }); } });
    return { nodes, leaves, h: -minY, w: maxX };
  })();
  const SEASONS = [['봄', '꽃이 피고 새싹이 돋아요'], ['여름', '잎이 무성해지고 햇볕이 뜨거워요'], ['가을', '잎의 색이 바뀌고 하나둘 떨어져요'], ['겨울', '잎이 진 가지에 하얀 눈이 쌓여요']];
  const SKY_T = [[200, 65, 70], [205, 85, 50], [212, 60, 50], [215, 18, 46]], SKY_B = [[185, 70, 90], [195, 80, 82], [38, 80, 80], [210, 14, 80]], GRND = [[95, 50, 47], [112, 55, 32], [36, 55, 36], [205, 30, 93]];
  const SNOW = Array.from({ length: 170 }, (_, k) => ({ x: rnd(k, 61), ph: rnd(k, 62), sp: 0.08 + rnd(k, 63) * 0.08, r: 1.2 + rnd(k, 64) * 2.8 }));
  function tree(g, W, H, t, m, lay) {
    const T = ((t % 48) + 48) % 48, q = T / 12, si = Math.floor(q) % 4, f = ease((q - Math.floor(q) - 0.88) / 0.12), sn = (si + 1) % 4, k = H / 720;
    const gy = H * 0.86;
    const back = (i, a) => {
      if (a <= 0) return; g.globalAlpha = a;
      const sg = g.createLinearGradient(0, 0, 0, gy); sg.addColorStop(0, hsl(...SKY_T[i])); sg.addColorStop(1, hsl(...SKY_B[i])); g.fillStyle = sg; g.fillRect(0, 0, W, H);
      g.fillStyle = hsl(...GRND[i]); g.beginPath(); g.moveTo(0, H); g.lineTo(0, gy + H * 0.02); g.quadraticCurveTo(W * 0.5, gy - H * 0.05, W, gy + H * 0.02); g.lineTo(W, H); g.closePath(); g.fill();
      g.globalAlpha = 1;
    };
    back(si, 1); back(sn, f);
    // 해 (여름엔 높고 밝게, 겨울엔 낮고 희미하게)
    const SY = [0.2, 0.13, 0.22, 0.32], SA = [0.8, 1, 0.75, 0.45], sy = H * lerp(SY[si], SY[sn], f), sa = lerp(SA[si], SA[sn], f), sx = W * 0.82, srr = H * 0.06;
    const sgr = g.createRadialGradient(sx, sy, 0, sx, sy, srr * 3.5); sgr.addColorStop(0, hsl(48, 100, 80, sa)); sgr.addColorStop(0.3, hsl(45, 100, 65, 0.5 * sa)); sgr.addColorStop(1, hsl(45, 100, 60, 0));
    g.fillStyle = sgr; g.fillRect(sx - srr * 3.5, sy - srr * 3.5, srr * 7, srr * 7);
    // 철새 (가을)
    const bi = clamp01((T - 25) / 1) * clamp01((35 - T) / 1);
    if (bi > 0) {
      const bp = (T - 25) / 10, bx0 = W * (1.1 - bp * 1.3), by0 = H * (0.2 + 0.03 * Math.sin(T));
      g.strokeStyle = 'rgba(40,30,30,' + 0.8 * bi + ')'; g.lineWidth = 2.2 * k; g.beginPath();
      for (let i = 0; i < 7; i++) { const o = Math.ceil(i / 2) * (i % 2 ? 1 : -1), x = bx0 + Math.abs(o) * 26 * k, y = by0 + o * 16 * k, w = 9 * k, fl = Math.sin(t * 8 + i) * 4 * k; g.moveTo(x - w, y - fl); g.lineTo(x, y); g.lineTo(x + w, y - fl); }
      g.stroke();
    }
    // 나무
    const sc = Math.min((H * 0.7) / TREE.h, (W * 0.42) / TREE.w), bx = W * 0.5, by = gy + H * 0.01, E = [];
    const snowA = ease((T - 37.5) / 3) * (1 - ease((T - 46.5) / 1.3));
    const br = (id, x, y, ang) => {
      const nd = TREE.nodes[id], a = ang + nd.rel + Math.sin(t * 0.9 + nd.d * 0.7) * 0.012 * nd.d, x1 = x + Math.sin(a) * nd.len * sc, y1 = y - Math.cos(a) * nd.len * sc, w = sc * 0.05 * Math.pow(0.66, nd.d);
      E[id] = [x1, y1];
      g.strokeStyle = hsl(25, 30, 20 + nd.d * 2); g.lineWidth = Math.max(1, w); g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke();
      if (snowA > 0.01 && Math.abs(Math.sin(a)) > 0.25) { g.strokeStyle = 'rgba(255,255,255,' + 0.95 * snowA + ')'; g.lineWidth = Math.max(1, w * 0.55); g.beginPath(); g.moveTo(x, y - w * 0.45); g.lineTo(x1, y1 - w * 0.45); g.stroke(); }
      nd.kids.forEach((c) => br(c, x1, y1, a));
    };
    g.lineCap = 'round'; br(0, bx, by, 0);
    // 잎과 꽃
    const LS = H * 0.019;
    const leafAt = (x, y, r, ang, col, a) => { if (a <= 0.01) return; g.globalAlpha = a; g.fillStyle = col; g.beginPath(); g.ellipse(x, y, r, r * 0.55, ang, 0, TAU); g.fill(); };
    for (const lf of TREE.leaves) {
      const [ex, ey] = E[lf.id], x = ex + lf.ox * sc, y = ey + lf.oy * sc, ang = lf.r3 + Math.sin(t * 2 + lf.r3) * 0.2;
      // 봄 꽃
      if (T < 14) {
        const b = ease((T - 0.5 - lf.r1 * 5) / 1.5) * (1 - ease((T - 10.5 - lf.r1 * 2) / 1.2));
        if (b > 0.01) { g.globalAlpha = b; g.fillStyle = hsl(340 + lf.r2 * 20, 85, 84); g.beginPath(); g.arc(x, y, LS * 0.62 * b, 0, TAU); g.fill(); g.fillStyle = hsl(330, 80, 70); g.beginPath(); g.arc(x, y, LS * 0.2 * b, 0, TAU); g.fill(); }
        const pf = (T - 8.5 - lf.r1 * 4) / 3.5;
        if (pf > 0 && pf < 1 && lf.r2 < 0.45) leafAt(x + Math.sin(pf * 7 + lf.r3) * LS * 2 + pf * W * 0.06, y + pf * (by - y), LS * 0.45, ang + pf * 6, hsl(345, 85, 88), 1 - pf * 0.5);
      }
      // 새잎 → 여름 초록 → 가을 단풍 → 낙엽
      if (T >= 7 && T < 38) {
        const gA = ease((T - 7 - lf.r1 * 3) / 1.5), turn = ease((T - 24.5 - lf.r1 * 3.5) / 2), ft = 29 + lf.r1 * 6, pf = clamp01((T - ft) / 2.6);
        const gc = hsl(92 + lf.r2 * 40, 55, 27 + lf.r2 * 16), ac = hsl(lf.r2 < 0.5 ? 6 + lf.r2 * 50 : 28 + lf.r2 * 25, 88, 50);
        let lx = x, ly = y, la = ang, sz = LS * (0.55 + 0.45 * gA), alpha = gA;
        if (pf > 0) { lx = x + Math.sin(pf * 6 + lf.r3) * LS * 2.5 + lf.dx * sc * pf; ly = y + ease(pf) * (by + H * 0.04 * lf.r2 - y); la = ang + pf * 8; alpha *= 1 - ease((T - 36.3) / 1.6); }
        if (turn < 1) leafAt(lx, ly, sz, la, gc, alpha * (1 - turn));
        if (turn > 0) leafAt(lx, ly, sz, la, ac, alpha * turn);
      }
    }
    g.globalAlpha = 1;
    // 눈 (겨울)
    const si2 = ease((T - 36.3) / 1.5) * (1 - ease((T - 46.5) / 1.2));
    if (si2 > 0.01) {
      g.fillStyle = 'rgba(255,255,255,' + 0.9 * si2 + ')';
      for (const s of SNOW) { const y = ((t * s.sp + s.ph) % 1) * H * 1.05, x = (s.x * W + Math.sin(t + s.ph * 6) * W * 0.012) % W; g.beginPath(); g.arc(x, y, s.r * k, 0, TAU); g.fill(); }
    }
    // 계절 이름 / 계절 표시
    const st = T - si * 12, la2 = clamp01((st - 0.3) / 1) * clamp01((11.7 - st) / 1);
    caption(g, SEASONS[si][0], W * 0.15, H * 0.07, H * 0.13, W * 0.3, la2, 900);
    caption(g, SEASONS[si][1], W * 0.15, H * 0.07 + H * 0.17, H * 0.042, W * 0.27, la2, 700);
    const dc = ['hsl(335,80,75)', 'hsl(110,60,45)', 'hsl(25,90,55)', 'hsl(205,40,90)'];
    for (let i = 0; i < 4; i++) {
      const x = W * (0.7 + i * 0.075), y = H * 0.93, on = i === si, r = H * (on ? 0.042 : 0.034);
      g.fillStyle = dc[i]; g.globalAlpha = on ? 1 : 0.55; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2.5 * k; g.stroke(); }
      g.globalAlpha = 1; caption(g, SEASONS[i][0], x, y - H * 0.016, H * 0.03, W * 0.07, on ? 1 : 0.8, 900, '#222');
    }
  }

  /* ---------- 작품 D: 바다 속 빛 (벽 한 면 · 계속 반복) ---------- */
  const FISH = Array.from({ length: 26 }, (_, k) => ({ a: rnd(k, 71) * TAU, r: 0.3 + rnd(k, 72) * 0.7, ph: rnd(k, 73) * TAU, h: 25 + rnd(k, 74) * 30 }));
  const BUB = Array.from({ length: 70 }, (_, k) => ({ x: rnd(k, 81), ph: rnd(k, 82), sp: 0.05 + rnd(k, 83) * 0.07, r: 2 + rnd(k, 84) * 6 }));
  const WEED = Array.from({ length: 16 }, (_, k) => ({ x: (k + 0.5) / 16 + (rnd(k, 91) - 0.5) * 0.04, h: 0.18 + rnd(k, 92) * 0.22, hue: 100 + rnd(k, 93) * 60, ph: rnd(k, 94) * TAU }));
  const JELLY = [[0.2, 290, 0], [0.62, 190, 0.37], [0.84, 330, 0.7]];
  function ocean(g, W, H, t, m, lay) {
    const k = H / 720;
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, hsl(192, 85, 36)); bg.addColorStop(0.55, hsl(205, 85, 18)); bg.addColorStop(1, hsl(218, 80, 7));
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // 멀리 지나가는 고래 (45초마다)
    const wp = (((t % 45) + 45) % 45) / 32;
    if (wp < 1) {
      const L = W * 0.3, x = W * (1.25 - wp * 1.5), y = H * (0.32 + 0.04 * Math.sin(wp * 6)), sw = Math.sin(t * 1.2) * L * 0.03;
      g.fillStyle = 'rgba(8,28,58,0.6)'; g.beginPath(); g.ellipse(x, y, L * 0.5, L * 0.12, 0.03, 0, TAU); g.fill();
      g.beginPath(); g.moveTo(x + L * 0.4, y - L * 0.04); g.quadraticCurveTo(x + L * 0.6, y + sw, x + L * 0.66, y + sw - L * 0.01); g.lineTo(x + L * 0.78, y + sw - L * 0.1); g.lineTo(x + L * 0.72, y + sw + L * 0.01); g.lineTo(x + L * 0.78, y + sw + L * 0.1); g.lineTo(x + L * 0.64, y + sw + L * 0.03); g.quadraticCurveTo(x + L * 0.55, y + L * 0.06, x + L * 0.4, y + L * 0.06); g.closePath(); g.fill();
      g.beginPath(); g.ellipse(x - L * 0.08, y + L * 0.13, L * 0.12, L * 0.03, 0.5, 0, TAU); g.fill();
    }
    g.save(); g.globalCompositeOperation = 'lighter';
    // 빛 내림
    for (let i = 0; i < 8; i++) {
      const x = W * (0.05 + i * 0.13 + 0.03 * Math.sin(t * 0.3 + i)), w = W * 0.025 * (1 + rnd(i, 95)), a = 0.05 + 0.04 * Math.sin(t * 0.7 + i * 1.7);
      const lg = g.createLinearGradient(0, 0, 0, H * 0.9); lg.addColorStop(0, 'rgba(200,255,255,' + a * 2 + ')'); lg.addColorStop(1, 'rgba(200,255,255,0)');
      g.fillStyle = lg; g.beginPath(); g.moveTo(x - w, 0); g.lineTo(x + w, 0); g.lineTo(x + w * 3 + W * 0.12, H * 0.9); g.lineTo(x - w * 2 + W * 0.12, H * 0.9); g.closePath(); g.fill();
    }
    // 물결 무늬 (커스틱)
    g.strokeStyle = 'rgba(190,255,255,0.12)'; g.lineWidth = 2 * k;
    for (let j = 0; j < 5; j++) { g.beginPath(); for (let i = 0; i <= 60; i++) { const x = (i / 60) * W, y = H * (0.03 + j * 0.035) + Math.sin(i * 0.5 + t * 1.3 + j) * H * 0.008 + Math.sin(i * 1.3 - t * 0.9) * H * 0.004; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    // 해파리
    for (const [jx, hue, off] of JELLY) {
      const p = (t * 0.025 + off) % 1, x = W * jx + Math.sin(t * 0.4 + off * 9) * W * 0.03, y = H * (1.15 - p * 1.4), pul = 0.85 + 0.15 * Math.sin(t * 2.4 + off * 5), r = H * 0.06 * pul;
      const jg = g.createRadialGradient(x, y, 0, x, y, r * 3); jg.addColorStop(0, hsl(hue, 100, 70, 0.35)); jg.addColorStop(1, hsl(hue, 100, 60, 0));
      g.fillStyle = jg; g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
      g.fillStyle = hsl(hue, 100, 80, 0.55); g.beginPath(); g.ellipse(x, y, r, r * 0.75 / pul, 0, Math.PI, TAU); g.closePath(); g.fill();
      g.strokeStyle = hsl(hue, 100, 80, 0.45); g.lineWidth = 2 * k;
      for (let i = 0; i < 6; i++) { const tx = x - r * 0.8 + (i / 5) * r * 1.6; g.beginPath(); g.moveTo(tx, y); for (let s = 1; s <= 12; s++) g.lineTo(tx + Math.sin(t * 2 + s * 0.6 + i) * r * 0.15, y + s * r * 0.17); g.stroke(); }
    }
    // 거품
    g.strokeStyle = 'rgba(210,250,255,0.6)'; g.lineWidth = 1.5 * k;
    for (const b of BUB) { const y = H * (1.05 - ((t * b.sp + b.ph) % 1) * 1.1), x = W * b.x + Math.sin(t * 2 + b.ph * 9) * 6 * k; g.beginPath(); g.arc(x, y, b.r * k, 0, TAU); g.stroke(); }
    g.restore();
    // 물고기 떼
    const fx = W * (0.5 + 0.36 * Math.sin(t * 0.13)), fy = H * (0.45 + 0.13 * Math.sin(t * 0.21)), vx = 0.36 * 0.13 * Math.cos(t * 0.13) * W, vy = 0.13 * 0.21 * Math.cos(t * 0.21) * H, dir = Math.atan2(vy, vx);
    for (const f of FISH) {
      const a = f.a + Math.sin(t * 0.5 + f.ph) * 0.3, x = fx + Math.cos(a) * f.r * W * 0.1, y = fy + Math.sin(a) * f.r * H * 0.1, s = H * 0.022;
      g.save(); g.translate(x, y); g.rotate(dir + Math.sin(t * 3 + f.ph) * 0.08); g.scale(Math.cos(dir) < 0 ? 1 : 1, 1);
      g.fillStyle = hsl(f.h, 95, 58); g.beginPath(); g.ellipse(0, 0, s, s * 0.45, 0, 0, TAU); g.fill();
      const tw = Math.sin(t * 9 + f.ph) * s * 0.2; g.beginPath(); g.moveTo(-s * 0.85, 0); g.lineTo(-s * 1.55, -s * 0.45 + tw); g.lineTo(-s * 1.55, s * 0.45 + tw); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(-s * 0.15, -s * 0.42, s * 0.12, s * 0.84);
      g.fillStyle = '#111'; g.beginPath(); g.arc(s * 0.55, -s * 0.08, s * 0.09, 0, TAU); g.fill();
      g.restore();
    }
    // 모래와 해초
    const sd = g.createLinearGradient(0, H * 0.85, 0, H); sd.addColorStop(0, hsl(40, 35, 32)); sd.addColorStop(1, hsl(35, 35, 16));
    g.fillStyle = sd; g.beginPath(); g.moveTo(0, H);
    for (let i = 0; i <= 40; i++) g.lineTo((i / 40) * W, H * (0.89 + 0.025 * Math.sin(i * 0.45 + 1) + 0.01 * Math.sin(i * 1.7)));
    g.lineTo(W, H); g.closePath(); g.fill();
    g.lineCap = 'round';
    for (const w of WEED) {
      const x0 = W * w.x, y0 = H * 0.92, n = 10; g.strokeStyle = hsl(w.hue, 60, 30); g.lineWidth = 7 * k; g.beginPath(); g.moveTo(x0, y0);
      for (let s = 1; s <= n; s++) g.lineTo(x0 + Math.sin(t * 0.9 + w.ph + s * 0.45) * s * 2.2 * k, y0 - (s / n) * w.h * H);
      g.stroke();
    }
    const ttl = (m.title || '').trim();
    if (ttl && ttl !== DEFAULT_TITLE) caption(g, ttl.replace(/\n/g, ' '), W / 2, H * 0.06, H * 0.07, W * 0.8, 0.9, 900);
  }

  const WORKS = { water, stars, tree, ocean };
  const panoCache = {};
  function drawWork(cv, m, t) {
    const [lay, idx] = LAYOUT[m.face] || ['flat', 0], [PW, PH, n] = PANO[lay], key = m.preset + '|' + lay;
    let c = panoCache[key];
    if (!c) { c = panoCache[key] = { cv: document.createElement('canvas'), t: null, title: null }; c.cv.width = PW; c.cv.height = PH; }
    if (c.t !== t || c.title !== m.title) {
      const g = c.cv.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, PW, PH);
      WORKS[m.preset](g, PW, PH, t, m, lay); c.t = t; c.title = m.title;
    }
    const cw = Math.round(PW / n);
    if (cv.width !== cw || cv.height !== PH) { cv.width = cw; cv.height = PH; }
    const g = cv.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.drawImage(c.cv, idx * cw, 0, cw, PH, 0, 0, cw, PH);
  }

  const MAP = { outline, tunnel, tiles, plasma, rain, title };
  const SHOW = [outline, tunnel, tiles, plasma, rain, title], SL = 8;

  function size(m) {
    if (WORKS[m.preset]) { const [PW, PH, n] = PANO[(LAYOUT[m.face] || ['flat'])[0]]; return [Math.round(PW / n), PH]; }
    return FACE_I[m.face] == null || m.face === 'flat' ? [1280, 720] : [720, 720];
  }
  function draw(cv, m, t) {
    if (WORKS[m.preset]) return drawWork(cv, m, t);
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
  const SHARED = ['water', 'stars', 'tree', 'ocean']; // 자체 설명 문구가 들어 있는 작품 (타이틀 문구 대신)
  return { PRESETS, FACES, DEFAULT_TITLE, SHARED, draw, size };
})();

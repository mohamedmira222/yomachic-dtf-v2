/* ===== mock.js ===== */
/* ================= mockups ================= */
/* swatch colours are measured by eye from Mohamed's own studio photos:
   average of a lit patch and a shadowed patch of the hoodie body, never the colour name.
   burgundy #381419 (lit #3d1b20 / shadow #340f15), iron #3f3e45 (lit #4c4b53 / shadow #333238).
   olive #192921 (from the olive seam and pocket shots), black #110f10 (from the male black shot and the black hood chest patch). */
const MOCK_SWATCHES = [
  { name: "Burgundy", hex: "#381419" },
  { name: "Olive", hex: "#192921" },
  { name: "Iron", hex: "#3f3e45" },
  { name: "Black", hex: "#110f10" },
  { name: "White", hex: "#f2f1ec" },
];

/* every mockup carries the geometry of the printable panel, in its own pixels */
const MOCKS = {
  "model-front": { name: "موديل — صدر", src: MOCK_MODEL_FRONT, mask: MOCK_MODEL_FRONT_MASK, recolor: true, view: "front",
    geom: { x0: 19, x1: 639, y0: 230, y1: 964 }, panelCm: 66, centerFrac: 0.42 },
  "model-back": { name: "موديل — ضهر", src: MOCK_MODEL_BACK, mask: MOCK_MODEL_BACK_MASK, recolor: true, view: "back",
    geom: { x0: 29, x1: 622, y0: 222, y1: 954 }, panelCm: 66, centerFrac: 0.47 },
  "flat-front": { name: "فلات لاي — صدر", src: MOCK_FLAT_FRONT, mask: null, recolor: false, view: "front",
    geom: { x0: 96, x1: 724, y0: 210, y1: 700 }, panelCm: 66, centerFrac: 0.42 },
  "flat-back": { name: "فلات لاي — ضهر", src: MOCK_FLAT_BACK, mask: null, recolor: false, view: "back",
    geom: { x0: 60, x1: 760, y0: 180, y1: 830 }, panelCm: 66, centerFrac: 0.50 },
};

const mockCache = {};
const mockImgs = {};
async function mockImg(src) { if (!mockImgs[src]) mockImgs[src] = await loadImg(src); return mockImgs[src]; }

async function mockGarment(id, color) {
  const M = MOCKS[id];
  const key = id + "|" + (M.recolor ? color : "as-is");
  if (mockCache[key]) return mockCache[key];
  const img = await mockImg(M.src);
  const c = cv(img.width, img.height), g = ctx2(c);
  g.drawImage(img, 0, 0);
  if (M.recolor && M.mask) {
    const mk = await mockImg(M.mask);
    const mc = cv(c.width, c.height), mg = ctx2(mc);
    mg.drawImage(mk, 0, 0, c.width, c.height);
    const m = mg.getImageData(0, 0, c.width, c.height).data;
    const id2 = g.getImageData(0, 0, c.width, c.height);
    const d = id2.data, src = new Uint8ClampedArray(d);
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (m[i] > 110) { sum += lumOf(src[i], src[i + 1], src[i + 2]); n++; }
    const mean = Math.max(1, sum / Math.max(1, n));
    const [tr, tg, tb] = hex2rgb(color);
    for (let i = 0; i < d.length; i += 4) {
      const a = m[i] / 255;
      if (a < 0.01) continue;
      const L = lumOf(src[i], src[i + 1], src[i + 2]);
      const f = Math.pow(L / mean, 0.85) * 0.94;
      d[i] = src[i] * (1 - a) + Math.min(255, tr * f) * a;
      d[i + 1] = src[i + 1] * (1 - a) + Math.min(255, tg * f) * a;
      d[i + 2] = src[i + 2] * (1 - a) + Math.min(255, tb * f) * a;
    }
    g.putImageData(id2, 0, 0);
  }
  mockCache[key] = c;
  return c;
}

/* draw the artwork so it sits in the cloth: the print follows the fabric's shading,
   picks up its weave, and the artwork is nudged along the folds instead of lying flat */
async function compositePrint(g, art, box) {
  const x = Math.round(box.x), y = Math.round(box.y), w = Math.max(1, Math.round(box.w)), h = Math.max(1, Math.round(box.h));
  const x0 = Math.max(0, x), y0 = Math.max(0, y);
  const x1 = Math.min(g.canvas.width, x + w), y1 = Math.min(g.canvas.height, y + h);
  if (x1 <= x0 || y1 <= y0) return;
  const rw = x1 - x0, rh = y1 - y0;
  /* the artwork is pre-scaled to the box first: sampling it 1:1 keeps the edges
     clean instead of stair-stepping them with a hand-written bilinear read */
  const artBox = cv(w, h), abg = ctx2(artBox);
  abg.imageSmoothingQuality = "high";
  abg.drawImage(art, 0, 0, w, h);
  const ad = abg.getImageData(0, 0, w, h).data;
  const id = g.getImageData(x0, y0, rw, rh);
  const d = id.data;
  const n = rw * rh;

  // fabric luminance, its blurred version (the light/shade of the cloth) and the detail on top of it
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = lumOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  /* a wide blur: only the broad folds should show through the ink, not the weave */
  const Lb = boxBlurAlpha(L, rw, rh, Math.max(4, Math.round(rw * 0.06)));
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Lb[i];
  const mean = Math.max(1, sum / n);

  // fine weave: a deterministic grain so the ink is never a flat sticker on the cloth
  const grain = (x, y) => {
    let hh = (x * 374761393 + y * 668265263) | 0;
    hh = (hh ^ (hh >> 13)) * 1274126177 | 0;
    return (((hh ^ (hh >> 16)) & 255) / 255) - 0.5;
  };
  const DISP = 2.2;   // how far the print slides with the folds, in pixels
  for (let yy = 0; yy < rh; yy++) {
    for (let xx = 0; xx < rw; xx++) {
      const i = yy * rw + xx;
      const X = xx + x0 - x, Y = yy + y0 - y;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      // fold direction from the blurred shading, used to nudge the artwork
      const gx = (Lb[Math.min(n - 1, i + 1)] - Lb[Math.max(0, i - 1)]) / 255;
      const gy = (Lb[Math.min(n - 1, i + rw)] - Lb[Math.max(0, i - rw)]) / 255;
      const ax = X + gx * DISP * 40, ay = Y + gy * DISP * 40;
      const ax0 = Math.max(0, Math.min(w - 1, Math.floor(ax))), ay0 = Math.max(0, Math.min(h - 1, Math.floor(ay)));
      const ax1 = Math.min(w - 1, ax0 + 1), ay1 = Math.min(h - 1, ay0 + 1);
      const fx = ax - ax0, fy = ay - ay0;
      const p00 = (ay0 * w + ax0) * 4, p10 = (ay0 * w + ax1) * 4;
      const p01 = (ay1 * w + ax0) * 4, p11 = (ay1 * w + ax1) * 4;
      const a00 = ad[p00 + 3] / 255, a10 = ad[p10 + 3] / 255, a01 = ad[p01 + 3] / 255, a11 = ad[p11 + 3] / 255;
      const a = ((a00 * (1 - fx) + a10 * fx) * (1 - fy) + (a01 * (1 - fx) + a11 * fx) * fy) * 0.97;
      if (a < 0.02) continue;
      const shade = Math.max(0.85, Math.min(1.12, Math.pow(Lb[i] / mean, 1.05)));
      const tex = (L[i] - Lb[i]) + grain(X, Y) * 3.4;
      const di = i * 4;
      const ink = [0, 0, 0];
      for (let ch = 0; ch < 3; ch++) {
        ink[ch] = (ad[p00 + ch] * (1 - fx) + ad[p10 + ch] * fx) * (1 - fy) + (ad[p01 + ch] * (1 - fx) + ad[p11 + ch] * fx) * fy;
      }
      const inkLum = lumOf(ink[0], ink[1], ink[2]);
      // white ink is opaque, so the cloth shows through it less than through a dark print
      const light = inkLum > 185;
      const sh = 1 + (shade - 1) * (light ? 0.8 : 1);
      const texAmt = light ? 0.3 : 0.25;
      /* a print has a soft shadow just inside its edge where it lifts off the cloth */
      const edgeShadow = a < 0.985 ? 0.86 + 0.14 * a : 1;
      for (let ch = 0; ch < 3; ch++) {
        let v = ink[ch] * sh * edgeShadow + tex * texAmt;
        v = v < 0 ? 0 : v > 255 ? 255 : v;
        d[di + ch] = v * a + d[di + ch] * (1 - a);
      }
    }
  }
  g.putImageData(id, x0, y0);
}

/* ================= real photo mockup: print inside a 4-point panel =================
   The panel is the printable area of the garment in the photo, given as four
   corners (top-left, top-right, bottom-right, bottom-left). The artwork is
   warped into that panel, then shaded by the cloth under it and nudged along
   the folds, so it reads as printed on the garment instead of pasted on it. */

function solveLinear(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    [b[i], b[p]] = [b[p], b[i]];
    const d = A[i][i] || 1e-12;
    for (let c = i; c < n; c++) A[i][c] /= d;
    b[i] /= d;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i];
      if (!f) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  return b;
}

/* maps the unit square onto the four given corners */
function quadMatrix(q) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = q[i];
    const u = i === 1 || i === 2 ? 1 : 0;
    const v = i >= 2 ? 1 : 0;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  const h = solveLinear(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}
function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det) return m;
  const inv = [
    A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
    B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
    C / det, -(a * h - b * g) / det, (a * e - b * d) / det,
  ];
  return inv;
}
function applyM(m, x, y) {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

async function compositeOnQuad(g, art, quad, opts) {
  opts = opts || {};
  const H = quadMatrix(quad);          // unit square -> photo pixels
  const Hinv = invert3(H);
  const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]);
  const pad = 2;
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad), x1 = Math.min(g.canvas.width, Math.ceil(Math.max(...xs)) + pad);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad), y1 = Math.min(g.canvas.height, Math.ceil(Math.max(...ys)) + pad);
  const rw = x1 - x0, rh = y1 - y0;
  if (rw <= 0 || rh <= 0) return;
  const ad = ctx2(art).getImageData(0, 0, art.width, art.height).data;
  const id = g.getImageData(x0, y0, rw, rh);
  const d = id.data;
  const n = rw * rh;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++) L[i] = lumOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const Lb = boxBlurAlpha(L, rw, rh, 10);
  // second, much wider blur: the fold field the artwork follows. Keeping it very
  // low-frequency means the print slides and turns with the cloth as a whole
  // instead of each stroke rippling on its own.
  const Lb2 = boxBlurAlpha(Lb, rw, rh, 22);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Lb2[i];
  const mean = Math.max(1, sum / n);
  const disp = opts.disp == null ? 1 : opts.disp;
  let gradSum = 0, gradN = 0;
  for (let i = rw + 1; i < n - rw - 1; i++) {
    gradSum += Math.abs(Lb2[i + 1] - Lb2[i - 1]) + Math.abs(Lb2[i + rw] - Lb2[i - rw]);
    gradN++;
  }
  const gradRef = Math.max(2, (gradSum / Math.max(1, gradN)) * 8);
  const aw = art.width, ah = art.height;
  // soften the ink edge by about a pixel: a print has no razor edge on cloth
  const quadW = Math.max(1, Math.abs(quad[1][0] - quad[0][0]));
  const edgeR = Math.max(1, Math.round(aw / quadW));
  const softA = new Float32Array(aw * ah);
  for (let i = 0; i < aw * ah; i++) softA[i] = ad[i * 4 + 3] / 255;
  const softAb = boxBlurAlpha(softA, aw, ah, edgeR);

  for (let yy = 0; yy < rh; yy++) {
    for (let xx = 0; xx < rw; xx++) {
      const i = yy * rw + xx;
      const px = x0 + xx, py = y0 + yy;
      let [u, v] = applyM(Hinv, px, py);
      // a touch of barrel so the print bends with the body instead of lying flat
      const bend = opts.bend == null ? 0.035 : opts.bend;
      u += bend * Math.sin(Math.PI * Math.max(0, Math.min(1, v))) * (u - 0.5) * 0.6;
      if (u < 0 || u > 1 || v < 0 || v > 1) continue;
      // folds: slide the artwork along the shading gradient of the cloth
      const gx = Math.max(-1, Math.min(1, (Lb2[Math.min(n - 1, i + 1)] - Lb2[Math.max(0, i - 1)]) / gradRef));
      const gy = Math.max(-1, Math.min(1, (Lb2[Math.min(n - 1, i + rw)] - Lb2[Math.max(0, i - rw)]) / gradRef));
      const uu = Math.max(0, Math.min(1, u + gx * disp * 0.0045));
      const vv = Math.max(0, Math.min(1, v + gy * disp * 0.0045));
      const ax = uu * (aw - 1), ay = vv * (ah - 1);
      const ax0 = Math.floor(ax), ay0 = Math.floor(ay);
      const ax1 = Math.min(aw - 1, ax0 + 1), ay1 = Math.min(ah - 1, ay0 + 1);
      const fx = ax - ax0, fy = ay - ay0;
      const p00 = (ay0 * aw + ax0) * 4, p10 = (ay0 * aw + ax1) * 4;
      const p01 = (ay1 * aw + ax0) * 4, p11 = (ay1 * aw + ax1) * 4;
      const i00 = ay0 * aw + ax0, i10 = ay0 * aw + ax1, i01 = ay1 * aw + ax0, i11 = ay1 * aw + ax1;
      const a = ((softAb[i00] * (1 - fx) + softAb[i10] * fx) * (1 - fy) + (softAb[i01] * (1 - fx) + softAb[i11] * fx) * fy) * 0.97;
      if (a < 0.02) continue;
      /* ink is opaque: only a hint of the broad fold should show through it */
      const shade = Math.max(0.94, Math.min(1.04, Lb2[i] / mean));
      const tex = L[i] - Lb[i];
      const di = i * 4;
      const ink = [0, 0, 0];
      for (let ch = 0; ch < 3; ch++) {
        ink[ch] = (ad[p00 + ch] * (1 - fx) + ad[p10 + ch] * fx) * (1 - fy) + (ad[p01 + ch] * (1 - fx) + ad[p11 + ch] * fx) * fy;
      }
      const inkLum = lumOf(ink[0], ink[1], ink[2]);
      const light = inkLum > 185;
      let sh = 1 + (shade - 1) * (light ? 0.62 : 1);
      if (light) sh = Math.max(0.58, Math.min(1.12, sh));
      const texAmt = light ? 0.2 : 0.04;
      // white ink picks up the colour of the cloth it sits on
      const fL = Math.max(12, L[i]);
      for (let ch = 0; ch < 3; ch++) {
        let tint = 1;
        if (light) tint = Math.max(0.93, Math.min(1.07, 1 + 0.15 * (d[di + ch] / fL - 1)));
        let val = ink[ch] * sh * tint + tex * texAmt;
        val = val < 0 ? 0 : val > 255 ? 255 : val;
        d[di + ch] = val * a + d[di + ch] * (1 - a);
      }
    }
  }
  g.putImageData(id, x0, y0);
}


/* ===== src_pack.js ===== */
const FILM_W = 58, MARGIN = 0.5;
function pack(items, binW, gap, allowRot, mode) {
  let free = [[0, 0, binW, 1e9]], placed = [];
  for (const it of items) {
    let best = null;
    for (const rot of (allowRot ? [0, 90] : [0])) {
      const cw = rot ? it.hCm : it.wCm, ch = rot ? it.wCm : it.hCm;
      for (const [fx, fy, fw, fh] of free) {
        if (cw <= fw + 1e-9 && ch <= fh + 1e-9) {
          let sc;
          if (mode === "bl") sc = [fy, fx, Math.min(fw - cw, fh - ch)];
          else if (mode === "tight") sc = [Math.min(fw - cw, fh - ch), Math.max(fw - cw, fh - ch), fy, fx];
          else sc = [Math.max(fw - cw, fh - ch), Math.min(fw - cw, fh - ch), fy, fx];
          if (!best || cmp(sc, best.sc) < 0) best = {sc, fx, fy, cw, ch, rot};
        }
      }
    }
    if (!best) return null;
    placed.push({...it, x: best.fx, y: best.fy, wCm: best.cw, hCm: best.ch, rot: best.rot});
    const nf = [];
    for (const [fx, fy, fw, fh] of free) {
      if (best.fx >= fx + fw || best.fx + best.cw <= fx || best.fy >= fy + fh || best.fy + best.ch <= fy) { nf.push([fx, fy, fw, fh]); continue; }
      // every free rect keeps the cut gap away from the piece just placed
      if (best.fx > fx) nf.push([fx, fy, best.fx - fx - gap, fh]);
      if (best.fx + best.cw < fx + fw) nf.push([best.fx + best.cw + gap, fy, fx + fw - (best.fx + best.cw) - gap, fh]);
      if (best.fy > fy) nf.push([fx, fy, fw, best.fy - fy - gap]);
      if (best.fy + best.ch < fy + fh) nf.push([fx, best.fy + best.ch + gap, fw, fy + fh - (best.fy + best.ch) - gap]);
    }
    free = nf.filter(([, , fw, fh]) => fw > 0.05 && fh > 0.05);
  }
  return {placed, used: Math.max(...placed.map(p => p.y + p.hCm))};
}

const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];

function nestAll(items, gap, allowRot) {
  const orders = [
    [...items].sort((a, b) => b.wCm * b.hCm - a.wCm * a.hCm),
    [...items].sort((a, b) => b.hCm - a.hCm),
    [...items].sort((a, b) => b.wCm - a.wCm),
  ];
  // small sets: try every order, so the film is the shortest we can find.
  // big sets: seeded random sampling, so the same set always gives the same film.
  if (items.length <= 7) {
    const perm = (arr, cur) => {
      if (!arr.length) { orders.push(cur.slice()); return; }
      for (let i = 0; i < arr.length; i++) perm([...arr.slice(0, i), ...arr.slice(i + 1)], [...cur, arr[i]]);
    };
    perm(items, []);
  } else {
    let seed = 9871 + items.length * 977 + Math.round(items.reduce((a, i) => a + i.wCm * i.hCm, 0) * 100);
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    for (let i = 0; i < 600; i++) { const o = [...items]; for (let j = o.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [o[j], o[k]] = [o[k], o[j]]; } orders.push(o); }
  }
  let best = null;
  for (const o of orders) {
    for (const mode of ["bl", "tight", "edge"]) {
      const r = pack(o, FILM_W - 2 * MARGIN, gap, allowRot, mode);
      if (r && (!best || r.used < best.used)) best = r;
    }
  }
  return best;
}

function nestAll(items, gap, allowRot) {
  const orders = [
    [...items].sort((a, b) => b.wCm * b.hCm - a.wCm * a.hCm),
    [...items].sort((a, b) => b.hCm - a.hCm),
    [...items].sort((a, b) => b.wCm - a.wCm),
  ];
  // small sets: try every order, so the film is the shortest we can find.
  // big sets: seeded random sampling, so the same set always gives the same film.
  if (items.length <= 7) {
    const perm = (arr, cur) => {
      if (!arr.length) { orders.push(cur.slice()); return; }
      for (let i = 0; i < arr.length; i++) perm([...arr.slice(0, i), ...arr.slice(i + 1)], [...cur, arr[i]]);
    };
    perm(items, []);
  } else {
    let seed = 9871 + items.length * 977 + Math.round(items.reduce((a, i) => a + i.wCm * i.hCm, 0) * 100);
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    for (let i = 0; i < 600; i++) { const o = [...items]; for (let j = o.length - 1; j > 0; j--) { const k = Math.floor(rnd() * (j + 1)); [o[j], o[k]] = [o[k], o[j]]; } orders.push(o); }
  }
  let best = null;
  for (const o of orders) {
    for (const mode of ["bl", "tight", "edge"]) {
      const r = pack(o, FILM_W - 2 * MARGIN, gap, allowRot, mode);
      if (r && (!best || r.used < best.used)) best = r;
    }
  }
  return best;
}

/* ===== app.js ===== */
/* ================= state ================= */
const S = {
  mode: null,
  src: null, work: null, maskObj: null, manualMask: null,
  cut: null, cutTrim: null,
  tol: 28, feather: 1.2, innerBg: "auto",
  V: null, pal: null, svg: null,
  photoUp: null, photoUpInfo: null,
  size: "M", place: "front",
  design: null,
  mock: { id: "model-front", color: "#381419", dx: 0, dy: 0, wCm: null },
  mockCustom: null, mockQuad: null, mockStretch: false,
  film: [],
  sheet: null,
  srcId: 0, cutSeq: 0, cutStats: null, cutMs: 0, activeStep: null,
};

/* ================= off-main-thread work ================= */
/* the pixel work (cut, upscale, 300 DPI sheet) runs in a worker so the page
   never freezes; the progress bar reports what the worker is actually doing */
const canWorker = (typeof Worker !== "undefined") && (typeof OffscreenCanvas !== "undefined");
let WK = null, wkSeq = 0, srcSeq = 0;
const wkQueue = new Map();

function busyShow(label) {
  const b = $("busy");
  if (!b) return;
  $("busyLabel").textContent = label || "بنجهّز…";
  $("busyNote").textContent = "";
  $("busyBar").style.width = "0%";
  $("busyPct").textContent = "0%";
  b.classList.remove("hidden");
}
function setBusy(pct, label) {
  const bar = $("busyBar");
  if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + "%";
  const p = $("busyPct");
  if (p) p.textContent = Math.round(pct) + "%";
  if (label && $("busyLabel")) $("busyLabel").textContent = label;
}
function busyHide() { const b = $("busy"); if (b) b.classList.add("hidden"); }

/* a long job the user can stop: the worker is thrown away and the button goes
   back to what it said, so nothing is left half-done */
function cancelWork() {
  if (WK) { try { WK.terminate(); } catch (e) { } WK = null; }
  const err = new Error("اتلغى");
  wkQueue.forEach(j => { try { j.reject(err); } catch (e) { } });
  wkQueue.clear();
  cutBusy = false; cutAgain = false;
  busyHide();
  document.querySelectorAll("button[data-idle]").forEach((b) => {
    b.disabled = false;
    if (!b.classList.contains("small") || b.dataset.idle) b.textContent = b.dataset.idle;
  });
  toast("اتلغى — مفيش حاجة اتغيّرت");
}
/* run a heavy action once: the button locks, a failure is reported, and a
   cancel is silent instead of a red error */
function heavy(fn) {
  return async () => {
    try { await fn(); }
    catch (e) {
      const m = String((e && e.message) || e);
      if (m.indexOf("اتلغى") < 0) toast(m || "حصلت مشكلة — جرّب تاني");
      busyHide();
    }
  };
}

function worker() {
  if (WK) return WK;
  const src = $("workerSrc").textContent;
  WK = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
  WK.onmessage = (e) => {
    const d = e.data || {};
    const job = wkQueue.get(d.id);
    if (d.type === "progress") { if (job && !job.quiet) setBusy(d.pct, d.label); return; }
    if (!job) return;
    wkQueue.delete(d.id);
    if (d.type === "error") job.reject(new Error(d.message || "الحساب فشل"));
    else job.resolve(d);
  };
  WK.onerror = (e) => {
    const err = new Error("الحساب في الخلفية وقع: " + (e.message || ""));
    wkQueue.forEach(j => j.reject(err));
    wkQueue.clear();
    busyHide();
  };
  return WK;
}
function inWorker(cmd, payload, transfer, label, quiet) {
  return new Promise((resolve, reject) => {
    const id = ++wkSeq;
    wkQueue.set(id, { resolve, reject, quiet: !!quiet });
    if (!quiet) busyShow(label);
    try { worker().postMessage(Object.assign({ cmd, id }, payload), transfer || []); }
    catch (err) { wkQueue.delete(id); if (!quiet) busyHide(); reject(err); }
  });
}

/* ================= sizes and print areas ================= */
/* the shop's own size chart (garment width x length, cm). It has no S size,
   so the tool has none either. */
const CHART = {
  M: { w: 60, h: 70 }, L: { w: 62, h: 74 },
  XL: { w: 62, h: 76 }, XXL: { w: 64, h: 77 },
};
const SIZE_ORDER = ["M", "L", "XL", "XXL"];
const PLACE_LABEL = { front: "صدر", back: "ضهر" };
const PRESS_MAX = 40;

function sizeLabel(s) { return s; }
/* the approved print areas in cm (agreed with Mohamed, Dec 20 2026):
   the back is 55% of the garment width up to 35, and the length minus 32 up to
   the press; the chest is 5 cm narrower and stops above the kangaroo pocket. */
const AREA_DEFAULT = {
  M: { front: [28, 30], back: [33, 38] },
  L: { front: [29, 34], back: [34, 40] },
  XL: { front: [29, 36], back: [34, 40] },
  XXL: { front: [30, 36], back: [35, 40] },
};
function rawArea(s, pl) {
  const a = AREA_DEFAULT[s] || AREA_DEFAULT.M;
  const r = a[pl] || a.front;
  return [Math.max(8, Math.min(r[0], PRESS_MAX)), Math.max(8, Math.min(r[1], PRESS_MAX))];
}
function deriveAreas() {
  const out = {};
  for (const s of SIZE_ORDER) {
    out[s] = {};
    for (const pl of ["front", "back"]) {
      const r = rawArea(s, pl);
      out[s][pl] = [Math.min(r[0], PRESS_MAX), Math.min(r[1], PRESS_MAX)];
    }
  }
  return out;
}
const AREA_KEY = "yomachic_dtf_v2_areas_r2";
function loadAreas() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(AREA_KEY)); } catch (e) { }
  const base = deriveAreas(), out = {};
  for (const s of SIZE_ORDER) {
    out[s] = {};
    for (const p of ["front", "back"]) {
      const a = raw && raw[s] && raw[s][p];
      out[s][p] = (Array.isArray(a) && a.length === 2 && +a[0] > 0 && +a[1] > 0)
        ? [Math.min(+a[0], PRESS_MAX), Math.min(+a[1], PRESS_MAX)] : base[s][p].slice();
    }
  }
  return out;
}
let AREAS = loadAreas();
function saveAreas() { try { localStorage.setItem(AREA_KEY, JSON.stringify(AREAS)); } catch (e) { } }
const curArea = () => ({ w: AREAS[S.size][S.place][0], h: AREAS[S.size][S.place][1] });

/* ================= hoodie size -> design size ================= */
/* the standard print size the shop uses for each hoodie size, per placement.
   The front is shorter than the back because the pouch pocket cuts into it.
   Figures come from published adult hoodie production areas (in -> cm):
   front 10x11 in up to 11x13.5 in, back 10x13 in up to 11x15 in. Editable
   here, and every design set to «مقاس الهودي» follows its row. */
const DSZ_DEFAULT = {
  M: { front: [28, 30], back: [33, 38] },
  L: { front: [29, 34], back: [34, 40] },
  XL: { front: [29, 36], back: [34, 40] },
  XXL: { front: [30, 36], back: [35, 40] },
};
const DSZ_KEY = "yomachic_dtf_v2_hoodie_sizes_r2";
function loadDsz() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(DSZ_KEY)); } catch (e) { }
  const out = {};
  for (const s of SIZE_ORDER) {
    out[s] = {};
    for (const p of ["front", "back"]) {
      const v = raw && raw[s] && raw[s][p];
      out[s][p] = (Array.isArray(v) && v.length === 2 && +v[0] > 0 && +v[1] > 0)
        ? [+v[0], +v[1]] : DSZ_DEFAULT[s][p].slice();
    }
  }
  return out;
}
let DSZ = loadDsz();
function saveDsz() { try { localStorage.setItem(DSZ_KEY, JSON.stringify(DSZ)); } catch (e) { } }
function dszFor(size, place) {
  const r = DSZ[size] && DSZ[size][place];
  return r ? r.slice() : [24, 28];
}

/* ---- the three ways a film design gets its size ---- */
/* real   = the artwork's own size: its pixels at 300 DPI, or the PDF page it
            came from. Nothing is invented, so it is the default.
   hoodie = the table row above for the hoodie size picked for the design.
   manual = whatever is typed in the two boxes. */
const PX2CM = 2.54 / 300;
const SIZING_LABEL = { real: "المقاس الحقيقي", hoodie: "مقاس الهودي", manual: "يدوي" };

function itemRealCm(it) {
  if (it.realCm && +it.realCm[0] > 0 && +it.realCm[1] > 0) return [+it.realCm[0], +it.realCm[1]];
  if (it.pxW && it.pxH) return [+(it.pxW * PX2CM).toFixed(1), +(it.pxH * PX2CM).toFixed(1)];
  return null;
}
function itemAspect(it) {
  if (it.wCm > 0 && it.hCm > 0) return it.wCm / it.hCm;
  if (it.pxW && it.pxH) return it.pxW / it.pxH;
  return 1;
}
/* the printable area of a size/placement — the hard ceiling for a film design */
function areaFor(it) {
  const a = AREAS[it.sizeName] && AREAS[it.sizeName][it.place];
  return a ? [Math.min(a[0], PRESS_MAX), Math.min(a[1], PRESS_MAX)] : null;
}

function applySizing(it, mode) {
  it.cutNote = "";
  const area = areaFor(it);
  const capW = area ? area[0] : PRESS_MAX, capH = area ? area[1] : PRESS_MAX;
  if (mode === "real") {
    const r = itemRealCm(it);
    if (!r) { it.sizing = "manual"; return; }        // nothing known: fall back to the hand field
    let [w, h] = r;
    if (w > capW || h > capH) {
      const k = Math.min(capW / w, capH / h);
      it.cutNote = area
        ? `المقاس الحقيقي ${r[0]} × ${r[1]} سم، واتحجّم ليدخل في مساحة الطباعة (${capW} × ${capH} سم).`
        : `المقاس الحقيقي ${r[0]} × ${r[1]} سم، وأكبر من حد المكبس ${PRESS_MAX} سم، فاتحجّم.`;
      w = w * k; h = h * k;
    }
    it.wCm = +w.toFixed(1); it.hCm = +h.toFixed(1);
  } else if (mode === "hoodie") {
    /* the table says what the design should be; the print area is the ceiling.
       fit keeps the artwork's proportions, so nothing is ever squashed or cut */
    const b = dszFor(it.sizeName, it.place);
    const tw = Math.min(b[0], capW), th = Math.min(b[1], capH);
    const [w, h] = fitIn(tw, th, itemAspect(it));
    it.wCm = w; it.hCm = h;
    if (b[0] > capW || b[1] > capH) {
      it.cutNote = `جدول مقاس ${sizeLabel(it.sizeName)} بيقول ${b[0]} × ${b[1]} سم، ومساحة الطباعة ${capW} × ${capH} سم — اتحجّم ليدخل فيها.`;
    }
  } else if (mode === "manual" && area && (it.wCm > capW || it.hCm > capH)) {
    it.cutNote = `المقاس اللي كتبته أكبر من مساحة الطباعة (${capW} × ${capH} سم) لمقاس ${sizeLabel(it.sizeName)} ${PLACE_LABEL[it.place]} — ماشي، بس راجعه.`;
  }
  it.sizing = mode;
}
function defaultSizingFor(it) { return itemRealCm(it) ? "real" : "manual"; }

/* one design can print more than once; the film is laid out and exported with
   every copy, in film order */
const MAX_COPIES = 50;
function copiesOf(it) { return Math.max(1, Math.min(MAX_COPIES, Math.round(+it.copies || 1))); }
function filmCopies() {
  const out = [];
  for (const it of S.film) for (let i = copiesOf(it); i > 0; i--) out.push(it);
  return out;
}
function totalCopies() { return S.film.reduce((a, it) => a + copiesOf(it), 0); }


/* ================= steps ================= */
const STEPS = ["c-mode", "c-upload", "c-cut", "c-size", "c-mock", "c-film"];
const STEP_ORDER = ["c-mode", "c-upload", "c-cut", "c-photo", "c-vector", "c-size", "c-mock", "c-film"];
const STEP_TITLE = {
  "c-mode": "اختار مسار الشغل", "c-upload": "ارفع صورة التصميم", "c-cut": "القص",
  "c-photo": "رفع الجودة", "c-vector": "فيكتور والألوان", "c-size": "المقاس والمكان",
  "c-mock": "معاينة على موديل", "c-film": "فيلم ٥٨ سم",
};
function setActiveStep(id) {
  const order = STEP_ORDER.filter(x => !$(x).classList.contains("hidden"));
  S.activeStep = id;
  for (const cid of order) {
    const card = $(cid);
    card.classList.toggle("collapsed", cid !== id);

  }
  setProgress(id);
  labelNext();
}
function bindStepTitles() {
  for (const cid of STEP_ORDER) {
    const card = $(cid);
    if (!card) continue;
    const h = card.querySelector("h2");
    if (!h || h.__toggle) continue;
    h.__toggle = true;
    h.style.cursor = "pointer";
    h.onclick = (e) => {
      if (e.target.closest("button,a,input,select")) return;
      /* a closed card opens when its title is clicked; the open one stays open */
      setActiveStep(cid);
      card.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }
}
function stepOrder() { return STEP_ORDER.filter(x => !$(x).classList.contains("hidden")); }
function setProgress(id) {
  const order = stepOrder();
  const n = order.indexOf(id) + 1;
  const bar = $("stepBar");
  if (!bar) return;
  bar.classList.toggle("hidden", order.length < 2);
  const chips = order.map((cid, i) =>
    `<button class="schip" data-step="${cid}" aria-current="${cid === id}" aria-label="خطوة ${i + 1}: ${STEP_TITLE[cid]}">${i + 1}</button>`).join("");
  bar.innerHTML = `<b>خطوة ${n} من ${order.length}</b><span>${STEP_TITLE[id] || ""}</span><div class="stepchips">${chips}</div>`;
  bar.querySelectorAll("[data-step]").forEach((b) => {
    b.onclick = () => { setActiveStep(b.dataset.step); $(b.dataset.step).scrollIntoView({ behavior: "smooth", block: "start" }); };
  });
}
/* reveal a card without stealing the active step from the one the user is on */
function reveal(id) {
  const el = $(id);
  if (el) el.classList.remove("hidden");
  return el;
}
function show(id) {
  reveal(id);
  setActiveStep(id);
  // the mockup card measures 0 wide until it is shown: redraw once it is
  if (id === "c-mock" && S.design) requestAnimationFrame(() => drawMock());
}
/* one button at the end of the flow: keep the design in the film, then go back
   to the paths so the next design starts clean. the film is never cleared. */
function saveDesignToFilm() {
  if (!S.design) return false;
  const item = {
    id: "d" + Date.now() + Math.round(Math.random() * 999),
    kind: S.mode === "vector" ? "vector" : "raster",
    svg: S.mode === "vector" ? S.svg : null,
    raster: S.mode === "vector" ? null : (S.photoUp || S.cut),
    wCm: S.design.wCm, hCm: S.design.hCm,
    sizeName: S.size, place: S.place, copies: 1,
    pxW: S.design.pxW, pxH: S.design.pxH,
    realCm: [S.design.wCm, S.design.hCm],
    sizing: "real",
    nativeDpi: (S.design && S.design.nativeDpi) || null,
    thumb: $("designPreview").src,
  };
  const before = S.film.length;
  item.nativeDpi = (S.design && S.design.nativeDpi) || null;
  item.cutOpaque = S.clientPath ? cutOpaqueShare(item) : null;
  item.photoShare = S.clientPath ? cutPhotoShare(item.raster, S.clientPhotoPal, S.garment) : null;
  if (S.clientPath) {
    /* kept so a blocked design can be reopened and cleaned by hand later */
    item.clientSrc = S.src;
    item.clientQuad = S.clientQuad ? S.clientQuad.map((p) => p.slice()) : null;
    item.clientMask = S.manualMask ? S.manualMask.slice() : null;
    item.clientGarment = S.garment ? S.garment.slice() : null;
    item.clientPal = S.clientPhotoPal ? S.clientPhotoPal.map((c) => c.slice()) : null;
  }
  item.saveStamp = Date.now();
  S.film.push(item);
  renderFilm();
  updateFilmCount();
  saveSoon();
  return S.film.length === before + 1;
}
function backToPaths() {
  S.mode = null;
  S.clientPath = false;
  for (const id of ["c-upload", "c-client", "c-cut", "c-photo", "c-vector", "c-size", "c-mock", "c-film", "c-manage"]) {
    const c = $(id);
    if (c) c.classList.add("hidden");
  }
  ["modePhoto", "modeVector", "modeClient"].forEach((id) => {
    const b = $(id);
    if (b) b.setAttribute("aria-pressed", "false");
  });
  const mb = $("modeBadge");
  if (mb) mb.classList.add("hidden");
  show("c-mode");
  labelNext();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function finishAndStartNew() {
  if (!S.design) { toast("لسه مفيش تصميم جاهز تحفظه"); return; }
  const ok = saveDesignToFilm();
  const n = S.film.length;
  addAnotherDesign();
  backToPaths();
  toast(ok ? ("التصميم اتحفظ في الفيلم (" + n + (n === 1 ? " تصميم" : " تصاميم") + ") — ابدأ تصميم جديد") : "مش قادر أحفظ التصميم — جرّب تاني");
}

function nextCard() {
  if (S.editingItem) { S.editingItem = null; const bf = $("btnFixSave"); if (bf) bf.classList.add("hidden"); }
  if (!S.mode) { toast("اختار المسار الأول"); return; }
  if (!S.cut) { toast("ارفع صورة التصميم الأول"); $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const order = stepOrder();
  const at = order.indexOf(S.activeStep);
  const next = order[at + 1];
  if (!next) { finishAndStartNew(); return; }
  setActiveStep(next);
  $(next).scrollIntoView({ behavior: "smooth", block: "start" });
}
function labelNext() {
  const b = $("btnNext");
  if (!b) return;
  if (!S.mode) { b.textContent = "اختار مسار"; return; }
  if (!S.cut) { b.textContent = "ارفع الصورة"; return; }
  const order = stepOrder();
  const at = order.indexOf(S.activeStep);
  const next = order[at + 1];
  b.textContent = next ? `التالي: ${STEP_TITLE[next]}` : "احفظ التصميم وابدأ جديد";
}

/* ================= mode ================= */
function setMode(m) {
  if (!saveArmed) { saveArmed = true; const rb = $("restoreBar"); if (rb) rb.classList.add("hidden"); }
  /* path 3 is the same raster pipeline as path 1, only the entry screen differs,
     so it keeps S.mode = "photo" and everything downstream stays untouched */
  S.clientPath = (m === "client");
  S.mode = m === "vector" ? "vector" : "photo";
  $("modePhoto").setAttribute("aria-pressed", String(m === "photo"));
  $("modeVector").setAttribute("aria-pressed", String(m === "vector"));
  if ($("modeClient")) $("modeClient").setAttribute("aria-pressed", String(m === "client"));
  $("modeBadge").classList.remove("hidden");
  $("modeBadge").textContent = m === "vector" ? "مسار ٢ — ألوان محددة" : m === "client" ? "مسار ٣ — صورة عميل" : "مسار ١ — صورة عادية";
  if (m === "client") {
    show("c-client");
    $("c-client").scrollIntoView({ behavior: "smooth", block: "start" });
    labelNext();
    return;
  }
  const cl = $("c-client");
  if (cl) cl.classList.add("hidden");
  show("c-upload");
  $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" });
  if (S.cut) { afterCut(); }
  labelNext();
}

/* ================= path 3: a client photo of a garment ================= */
/* the artwork sits on fabric: four corners say where it is, and a homography
   pulls it back to a rectangle. The bend sliders are there for curved fabric
   and stay at zero for a straight shot. */
const DEFAULT_CLIENT_QUAD = [[0.30, 0.25], [0.70, 0.25], [0.70, 0.60], [0.30, 0.60]];
function renderClientDots() {
  const wrap = $("clientWrap");
  if (!wrap || !S.clientQuad) return;
  wrap.querySelectorAll(".qdot").forEach((d) => {
    const i = +d.dataset.c;
    d.style.left = (S.clientQuad[i][0] * 100) + "%";
    d.style.top = (S.clientQuad[i][1] * 100) + "%";
  });
}
function homographyQuad(pts) {
  const A = [], b = [];
  const add = (u, v, x, y) => {
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  };
  add(0, 0, pts[0][0], pts[0][1]); add(1, 0, pts[1][0], pts[1][1]);
  add(1, 1, pts[2][0], pts[2][1]); add(0, 1, pts[3][0], pts[3][1]);
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-9) return null;
    const tA = A[i]; A[i] = A[p]; A[p] = tA;
    const tb = b[i]; b[i] = b[p]; b[p] = tb;
    const dg = A[i][i];
    for (let c = i; c < n; c++) A[i][c] /= dg;
    b[i] /= dg;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i];
      if (!f) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  return b;
}
async function rectifyClient() {
  if (!S.clientSrc) { toast("ارفع صورة العميل الأول"); return; }
  const img = S.clientSrc, W = img.width, H = img.height;
  /* keep a margin of fabric around the artwork: when the four dots sit right on
     the design edge, the design touches the frame border and the background pass
     eats it (it treats the border colour as background). */
  const PAD = 0.12;
  const cx0 = (S.clientQuad[0][0] + S.clientQuad[1][0] + S.clientQuad[2][0] + S.clientQuad[3][0]) / 4;
  const cy0 = (S.clientQuad[0][1] + S.clientQuad[1][1] + S.clientQuad[2][1] + S.clientQuad[3][1]) / 4;
  const q = S.clientQuad.map((p) => [(cx0 + (p[0] - cx0) * (1 + PAD)) * W, (cy0 + (p[1] - cy0) * (1 + PAD)) * H]);
  const dist = (a2, b2) => Math.hypot(a2[0] - b2[0], a2[1] - b2[1]);
  const top = dist(q[0], q[1]), bottom = dist(q[3], q[2]);
  const left = dist(q[0], q[3]), right = dist(q[1], q[2]);
  let ow = Math.max(16, Math.round((top + bottom) / 2));
  let oh = Math.max(16, Math.round((left + right) / 2));
  const cap = 2600, sc = Math.min(1, cap / Math.max(ow, oh));
  ow = Math.max(16, Math.round(ow * sc)); oh = Math.max(16, Math.round(oh * sc));
  const h = homographyQuad(q);
  if (!h) { toast("النقط الأربعة مش مظبوطة — رتّبهم من أعلى شمال بالترتيب"); return; }
  const src = ctx2(img).getImageData(0, 0, W, H).data;
  const out = cv(ow, oh), g = ctx2(out);
  const id = g.createImageData(ow, oh), d = id.data;
  const bx = (S.bendX || 0) / 100, by = (S.bendY || 0) / 100;
  for (let y = 0; y < oh; y++) {
    const v = (y + 0.5) / oh;
    for (let x = 0; x < ow; x++) {
      let u = (x + 0.5) / ow;
      let vv = v;
      if (bx) u += bx * 0.12 * Math.sin(Math.PI * v);
      if (by) vv += by * 0.12 * Math.sin(Math.PI * u);
      const den = h[6] * u + h[7] * vv + 1;
      const sx = (h[0] * u + h[1] * vv + h[2]) / den;
      const sy = (h[3] * u + h[4] * vv + h[5]) / den;
      const p = (y * ow + x) * 4;
      if (!isFinite(sx) || !isFinite(sy)) { d[p + 3] = 0; continue; }
      const csx = Math.max(0, Math.min(W - 1.001, sx)), csy = Math.max(0, Math.min(H - 1.001, sy));
      const x0 = Math.floor(csx), y0 = Math.floor(csy);
      const fx = csx - x0, fy = csy - y0;
      const i00 = (y0 * W + x0) * 4, i10 = i00 + 4, i01 = i00 + W * 4, i11 = i01 + 4;
      for (let c = 0; c < 3; c++) {
        d[p + c] = Math.round(src[i00 + c] * (1 - fx) * (1 - fy) + src[i10 + c] * fx * (1 - fy) + src[i01 + c] * (1 - fx) * fy + src[i11 + c] * fx * fy);
      }
      d[p + 3] = 255;
    }
  }
  g.putImageData(id, 0, 0);
  /* the outer ring is the fabric margin, so it carries the garment colour that
     the shadow remover compares against */
  S.garment = photoGarment(S.clientSrc, q);
  S.clientPhotoPal = photoPalette(S.clientSrc, q);
  S.src = out;
  S.srcId = ++srcSeq;
  S.srcBmpSent = false;
  S.manualMask = null;
  S.cropped = true;
  S.work = fitCanvas(out, CUT_WORK_MAX);
  show("c-cut");
  await requestCut();
  afterCut();
  clientShadowBtn();
  $("c-cut").scrollIntoView({ behavior: "smooth", block: "start" });
  toast("التصميم اتفرد — كمّل التنضيف بالملقاط أو الفرشاة");
}
/* a blocked design goes back to the cut step with its own source, its four
   dots and the manual mask, and comes back to the same slot when saved */
function startFixCut(id) {
  const it = S.film.find((x) => x.id === id);
  if (!it || !it.clientSrc) { toast("التصميم ده مش من مسار صورة العميل — مفيش قص يتصلح"); return; }
  S.clientPath = true;
  S.editingItem = id;
  S.src = it.clientSrc;
  S.srcId = ++srcSeq;
  S.srcBmpSent = false;
  S.cropped = true;
  S.photoUp = null;
  S.work = fitCanvas(it.clientSrc, CUT_WORK_MAX);
  const n = S.work.width * S.work.height;
  S.manualMask = it.clientMask && it.clientMask.length === n ? it.clientMask.slice() : null;
  S.garment = it.clientGarment ? it.clientGarment.slice() : null;
  S.clientPhotoPal = it.clientPal ? it.clientPal.map((c) => c.slice()) : null;
  S.clientQuad = it.clientQuad ? it.clientQuad.map((p) => p.slice()) : null;
  show("c-cut");
  requestCut();
  afterCut();
  clientShadowBtn();
  fixSaveButton();
  $("c-cut").scrollIntoView({ behavior: "smooth", block: "start" });
  toast("عدّل القص بالفرشاة أو الملقاط، وبعدين اضغط «احفظ التعديل في الفيلم»", 4000);
}
function fixSaveButton() {
  let b = $("btnFixSave");
  if (!b) {
    const row = document.querySelector("#c-cut .row");
    if (!row) return;
    b = document.createElement("button");
    b.className = "primary small";
    b.id = "btnFixSave";
    b.textContent = "احفظ التعديل في الفيلم";
    b.onclick = saveFixCut;
    row.appendChild(b);
  }
  b.classList.toggle("hidden", !S.editingItem);
}
async function saveFixCut() {
  const id = S.editingItem;
  if (!id) return;
  const it = S.film.find((x) => x.id === id);
  if (!it) { S.editingItem = null; const b0 = $("btnFixSave"); if (b0) b0.classList.add("hidden"); return; }
  const raster = S.photoUp || S.cut;
  if (!raster) { toast("مفيش قص جاهز"); return; }
  it.raster = raster;
  it.rasterFull = true;
  it.persisted = false;
  it.thumb = filmThumbFor(raster);
  it.clientMask = S.manualMask ? S.manualMask.slice() : null;
  it.cutOpaque = cutOpaqueShare(it);
  it.photoShare = cutPhotoShare(it.raster, S.clientPhotoPal || it.clientPal, S.garment || it.clientGarment);
  it.nativeDpi = Math.round(raster.width / (it.wCm / 2.54)) || it.nativeDpi;
  it.saveStamp = Date.now();
  S.editingItem = null;
  const b = $("btnFixSave");
  if (b) b.classList.add("hidden");
  openManage();
  toast("التعديل اتحفظ في نفس مكان التصميم — الحارس أعاد الحساب", 3200);
}

/* ================= path 3: taking the fabric shadow out ================= */
function rgb2hsv(r, g2, b2) {
  r /= 255; g2 /= 255; b2 /= 255;
  const mx = Math.max(r, g2, b2), mn = Math.min(r, g2, b2), df = mx - mn;
  let hh = 0;
  if (df) {
    if (mx === r) hh = ((g2 - b2) / df) % 6;
    else if (mx === g2) hh = (b2 - r) / df + 2;
    else hh = (r - g2) / df + 4;
    hh *= 60;
    if (hh < 0) hh += 360;
  }
  return [hh, mx ? df / mx : 0, mx];
}
function photoGarment(img, q) {
  /* the fabric around the design is the most common colour in the photo outside
     the design's own box, so a wide shadow inside the crop cannot win */
  const W = img.width, H = img.height;
  const d = ctx2(img).getImageData(0, 0, W, H).data;
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
  const y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
  const bins = new Map();
  const step = Math.max(1, Math.round(Math.min(W, H) / 400));
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      const p = (y * W + x) * 4;
      const key = ((d[p] >> 4) << 8) | ((d[p + 1] >> 4) << 4) | (d[p + 2] >> 4);
      const b = bins.get(key) || [0, 0, 0, 0];
      b[0] += d[p]; b[1] += d[p + 1]; b[2] += d[p + 2]; b[3]++;
      bins.set(key, b);
    }
  }
  let best = null;
  for (const b of bins.values()) if (!best || b[3] > best[3]) best = b;
  if (!best) return null;
  return [Math.round(best[0] / best[3]), Math.round(best[1] / best[3]), Math.round(best[2] / best[3])];
}
function shadowMask() {
  if (!S.work) return;
  if (!S.garment) { toast("شيل الظل بيشتغل في مسار صورة العميل بس"); return; }
  const gc = S.garment;
  const gh = rgb2hsv(gc[0], gc[1], gc[2]);
  if (gh[2] < 0.22) { toast("القماش غامق جدًا — استخدم الملقاط على الظل"); return; }
  const w = S.work.width, h = S.work.height;
  const d = dataOf(S.work);
  const idx = [];
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    if (d[p + 3] < 40) continue;
    const hv = rgb2hsv(d[p], d[p + 1], d[p + 2]);
    let dh = Math.abs(hv[0] - gh[0]);
    if (dh > 180) dh = 360 - dh;
    const ratio = hv[2] / Math.max(0.02, gh[2]);
    if (dh <= 26 && Math.abs(hv[1] - gh[1]) <= 0.22 && ratio >= 0.22 && ratio <= 0.93) idx.push(i);
  }
  if (!idx.length) { toast("مفيش ظل باين في القص"); return; }
  if (!S.manualMask) S.manualMask = new Uint8Array(w * h);
  const prev = new Uint8Array(idx.length);
  let changed = 0;
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    prev[k] = S.manualMask[i];
    if (prev[k] !== 2) changed++;
    S.manualMask[i] = 2;
  }
  if (!changed) { toast("الظل متشال خلاص"); return; }
  wandHist.push({ idx: Int32Array.from(idx), prev });
  if (wandHist.length > 20) wandHist.shift();
  toast("اتشال الظل: " + changed.toLocaleString("en-US") + " بكسل");
  requestCut(true);
  const wb = $("wandBox");
  if (wb && !wb.classList.contains("hidden")) wandRefresh();
}
function clientShadowBtn() {
  if (!S.clientPath) return;
  const row = document.querySelector("#c-cut .row");
  if (!row || $("btnShadow")) return;
  const b = document.createElement("button");
  b.className = "ghost small";
  b.id = "btnShadow";
  b.textContent = "امسح الظل";
  b.onclick = shadowMask;
  row.appendChild(b);
}

function bindClient() {
  $("btnClientPick").onclick = () => $("fileClient").click();
  $("fileClient").onchange = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    try {
      const im = await loadImg(url);
      const c = cv(im.width, im.height);
      ctx2(c).drawImage(im, 0, 0);
      S.clientSrc = c;
      S.clientQuad = DEFAULT_CLIENT_QUAD.map((p) => p.slice());
      $("clientImg").src = c.toDataURL("image/jpeg", 0.9);
      $("clientBox").classList.remove("hidden");
      renderClientDots();
      toast("حدد أركان التصميم الأربعة");
    } catch (err) { toast("الصورة مش مقروءة، جرّب صورة تانية"); }
    URL.revokeObjectURL(url);
  };
  const wrap = $("clientWrap");
  let drag = -1;
  const frac = (e) => {
    const b = $("clientImg").getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))];
  };
  wrap.querySelectorAll(".qdot").forEach((d) => d.addEventListener("pointerdown", (e) => { e.preventDefault(); drag = +d.dataset.c; }));
  window.addEventListener("pointermove", (e) => { if (drag < 0) return; S.clientQuad[drag] = frac(e); renderClientDots(); });
  window.addEventListener("pointerup", () => { drag = -1; });
  $("btnClientWarp").onclick = () => {
    const box = $("clientWarpBox");
    const hidden = box.classList.toggle("hidden");
    $("btnClientWarp").textContent = hidden ? "فيه ميل/انحناء" : "الانحناء مفتوح";
  };
  $("bendX").oninput = () => { S.bendX = +$("bendX").value; $("bendXVal").textContent = S.bendX; };
  $("bendY").oninput = () => { S.bendY = +$("bendY").value; $("bendYVal").textContent = S.bendY; };
  $("btnClientGo").onclick = rectifyClient;
}

/* ================= upload + cut ================= */
async function handleFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImg(url);
    await startImage(im);
  } catch (e) { toast("الصورة مش مقروءة، جرّب صورة تانية"); }
  URL.revokeObjectURL(url);
}

async function startImage(im) {
  S.src = im;
  S.photoUp = null; S.V = null; S.svg = null; S.pal = null;
  S.manualMask = null;
  S.cut = null; S.cutStats = null;
  S.srcId = ++srcSeq; S.srcBmpSent = false; S.cutSeq++;
  $("upOut").innerHTML = ""; $("vecOut").innerHTML = "";
  S.work = fitCanvas(im, CUT_WORK_MAX);
  show("c-cut");
  $("cutInfo").innerHTML = "بنشيل الخلفية من الصورة…";
  await requestCut(false);
  afterCut();
  labelNext();
  $("c-cut").scrollIntoView({ behavior: "smooth", block: "start" });
}

/* cut in the worker: the page keeps scrolling and answering while it runs.
   A newer request (a slider, a brush stroke) supersedes the one in flight. */
let cutBusy = false, cutAgain = false, cutChain = Promise.resolve();
function requestCut(quiet) {
  if (!canWorker) { recomputeCut(); return Promise.resolve(); }
  if (cutBusy) { cutAgain = true; return cutChain; }
  cutBusy = true;
  cutChain = runCut(quiet)
    .catch(err => { toast(err.message || "مش عارف أقص الصورة"); busyHide(); })
    .then(() => {
      cutBusy = false;
      if (cutAgain) { cutAgain = false; return requestCut(quiet); }
    });
  return cutChain;
}

async function runCut(quiet) {
  if (!S.src) return;
  const seq = ++S.cutSeq;
  const payload = { srcId: S.srcId, tol: S.tol, innerBg: S.innerBg, feather: S.feather, workMax: CUT_WORK_MAX };
  const transfer = [];
  if (!S.srcBmpSent) {
    const bmp = await createImageBitmap(S.src);
    payload.bmp = bmp;
    transfer.push(bmp);
    S.srcBmpSent = true;
  }
  if (S.manualMask) {
    payload.manual = S.manualMask.slice().buffer;
    transfer.push(payload.manual);
  }
  const d = await inWorker("cut", payload, transfer, "بنشيل الخلفية من الصورة…", quiet);
  if (seq !== S.cutSeq) return;            // a newer cut already started
  if (S.cut) S.cutUndo = { cut: S.cut, maskObj: S.maskObj, trim: S.cutTrim, stats: S.cutStats, bg: S.cutBg };
  const c = cv(d.w, d.h);
  ctx2(c).drawImage(d.cut, 0, 0);
  if (d.cut.close) d.cut.close();
  S.cut = c;
  S.cutTrim = d.bbox;
  S.cutBg = d.bg;
  S.cutStats = d.stats;
  S.cutMs = d.ms;
  S.maskObj = { mask: new Uint8Array(d.mask), w: d.maskW, h: d.maskH, bg: null };
  S.photoUp = null;
  busyHide();
  renderCutPreview();
}

/* the same cut, on the main thread — only used when the browser has no worker */
function recomputeCut() {
  const opts = { tol: S.tol, innerBg: S.innerBg };
  const m = cutMask(S.work, opts);
  if (S.manualMask) {
    const n = m.mask.length;
    for (let i = 0; i < n; i++) if (S.manualMask[i] === 2) m.mask[i] = 0; else if (S.manualMask[i] === 1) m.mask[i] = 1;
  }
  S.maskObj = m;
  S.cutBg = (m.bg && m.bg[0] && m.bg[0].rgb) || [255, 255, 255];
  const full = applyCut(S.src, m, S.feather);
  const t = trimCanvas(full);
  S.cut = t.canvas;
  S.cutTrim = t.bbox;
  S.cutStats = {
    removed: m.removedShare,
    bgShare: m.bgShare,
    bgAmbiguous: !!m.bgAmbiguous,
    ink: countAlpha(t.canvas) / Math.max(1, t.canvas.width * t.canvas.height),
    gone: borderRemovedShare(t.canvas),
    residue: bgResidueShare(t.canvas, S.cutBg),
  };
  S.photoUp = null;
  renderCutPreview();
}

function undoCut() {
  if (!S.cutUndo) return;
  S.cut = S.cutUndo.cut;
  S.maskObj = S.cutUndo.maskObj;
  S.cutTrim = S.cutUndo.trim;
  S.cutStats = S.cutUndo.stats;
  S.cutBg = S.cutUndo.bg;
  S.cutUndo = null;
  S.photoUp = null;
  renderCutPreview();
  toast("رجّعنا القص اللي قبله");
}

function renderCutPreview() {
  const c = S.cut;
  const W = 340, H = Math.max(40, Math.round(W * c.height / c.width));
  const mk = (bg) => {
    const out = cv(W, H), g = ctx2(out);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = "high";
    g.drawImage(c, 0, 0, W, H);
    return out.toDataURL("image/jpeg", 0.92);
  };
  const ub = $("btnCutUndo");
  if (ub) ub.onclick = undoCut;
  $("cutWhite").src = mk("#ffffff");
  $("cutBlack").src = mk("#000000");
  const st = S.cutStats || {
    ink: countAlpha(c) / Math.max(1, c.width * c.height),
    gone: borderRemovedShare(c),
    residue: bgResidueShare(c, S.cutBg || [255, 255, 255]),
  };
  const inkShare = st.ink, bgGone = st.gone, residue = st.residue;
  const weak = bgGone < 0.8 || residue > 0.10;
  const wholePhoto = inkShare > 0.62 && !S.cropped;
  $("cutInfo").innerHTML = (wholePhoto
    ? `<span style="color:#8b5a20"><b>خد بالك:</b> اللي فضل بيغطي ${(inkShare * 100).toFixed(0)}% من مساحة التصميم. لو ده تصميم بيملا الصورة، تمام. لو الصورة دي صورة هودي/موديل، فالمفروض تقص حوالين الرسمة بس بـ«اقص حوالين التصميم».</span>`
    : `التصميم المسحوب <b>${c.width} × ${c.height}</b> بكسل، ونسبة الحبر <b>${(inkShare * 100).toFixed(0)}%</b>. الخلفية اتشالت من <b style="${weak ? "color:#8b2a20" : ""}">${(bgGone * 100).toFixed(0)}%</b> من حدود الصورة.`)
    + (weak
      ? `<br><span style="color:#8b2a20">لسه فاضل خلفية جوه التصميم: <b>${(residue * 100).toFixed(0)}%</b> من المساحة لونها قريب من خلفية الصورة${bgGone < 0.8 ? `، و${(100 - bgGone * 100).toFixed(0)}% من الحدود لسه مغطّى` : ""}. زوّد «حساسية القص» أو استخدم فرشاة «امسح» على الأجزاء اللي فضلت، وإلا هتطبع مع التصميم.</span>`
      : ` شوفه على الأبيض والأسود فوق — لو فيه حتة زيادة أو ناقصة، استخدم الفرشاة.`)
    + (st.bgAmbiguous
      ? `<br><span style="color:#8b5a20"><b>الخلفية مش لون واحد واضح:</b> أكبر لون في حدود الصورة بيغطي <b>${(st.bgShare * 100).toFixed(0)}%</b> بس، فالأداة استخدمت اللون الغالب لوحده ومشالتش التاني. لو فيه لون تاني محتاج يتشال، اختار «تتشال» من «الخلفية اللي جوّه التصميم».</span>`
      : "")
    + (st.smallDropped
      ? `<br><span style="color:#8b5a20"><b>اتشال ${st.smallDropped}</b> ${st.smallDropped === 1 ? "عنصر صغير" : "عناصر صغيرة"} من التصميم (نقط أو حروف أصغر من الحد الأدنى). لو دي جزء من التصميم، ارجّع القص السابق أو ارسمها بالفرشاة.</span>`
      : "")
    + (st.holes
      ? `<br><span style="color:var(--ink2)">الفراغات المحصورة اللي اتشالت: <b>${st.holes}</b> (فتحات الحروف والبادجات). لو محتاج تسيبها، اختار «تتسيب» من «الخلفية اللي جوّه التصميم».</span>`
      : "")
    + (st.removed != null && st.removed > 0.5
      ? `<br><span style="color:#8b2a20"><b>خد بالك:</b> القص شال <b>${(st.removed * 100).toFixed(0)}%</b> من مساحة الصورة. لو ده أكتر من المتوقع، ارجّع القص اللي قبله من الزرار تحت.</span>`
      : "")
    + (S.cutUndo ? `<br><button class="ghost small" id="btnCutUndo" style="margin-top:6px">رجّع القص السابق</button>` : "")
    + (S.cutMs && canWorker ? `<br><span style="color:var(--ink2)">الحساب اتعمل في الخلفية في ${(S.cutMs / 1000).toFixed(1)} ثانية، والصفحة فضلت شغالة.</span>` : "");
}

/* ================= crop the design out of a photo ================= */
/* a product photo (a hoodie on a model) is not a design: the cut would keep the
   whole person. This rectangle says which part is the artwork. */
function openCrop() {
  if (!S.src) return;
  if (!S.crop) S.crop = { x0: 0.18, y0: 0.22, x1: 0.82, y1: 0.78 };
  const small = fitCanvas(S.src, 900);
  $("cropImg").src = small.toDataURL("image/jpeg", 0.9);
  $("cropBox").classList.remove("hidden");
  renderCropRect();
}
function renderCropRect() {
  const r = $("cropRect");
  if (!r || !S.crop) return;
  const c = S.crop;
  r.style.left = (c.x0 * 100) + "%";
  r.style.top = (c.y0 * 100) + "%";
  r.style.width = ((c.x1 - c.x0) * 100) + "%";
  r.style.height = ((c.y1 - c.y0) * 100) + "%";
}
let cropDrag = null;
function bindCrop() {
  const rect = $("cropRect"), handle = $("cropHandle"), wrap = $("cropWrap");
  const frac = (e) => {
    const b = $("cropImg").getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))];
  };
  const start = (e, kind) => {
    e.preventDefault(); e.stopPropagation();
    const [x, y] = frac(e);
    cropDrag = { kind, x, y, c: Object.assign({}, S.crop) };
  };
  rect.addEventListener("pointerdown", (e) => { if (e.target === handle) return; start(e, "move"); });
  handle.addEventListener("pointerdown", (e) => start(e, "size"));
  window.addEventListener("pointermove", (e) => {
    if (!cropDrag) return;
    const [x, y] = frac(e);
    const c = cropDrag.c, d = cropDrag;
    if (d.kind === "move") {
      const w = c.x1 - c.x0, h = c.y1 - c.y0;
      let nx = Math.max(0, Math.min(1 - w, c.x0 + (x - d.x)));
      let ny = Math.max(0, Math.min(1 - h, c.y0 + (y - d.y)));
      S.crop = { x0: nx, y0: ny, x1: nx + w, y1: ny + h };
    } else {
      S.crop = { x0: c.x0, y0: c.y0, x1: Math.max(c.x0 + 0.04, x), y1: Math.max(c.y0 + 0.04, y) };
    }
    renderCropRect();
  });
  window.addEventListener("pointerup", () => { cropDrag = null; });
  $("btnCropApply").onclick = () => applyCrop();
  $("btnCropFull").onclick = () => { S.crop = { x0: 0, y0: 0, x1: 1, y1: 1 }; renderCropRect(); applyCrop(); };
  $("btnCrop").onclick = () => {
    const box = $("cropBox");
    const open = box.classList.toggle("hidden");
    if (!open) openCrop();
  };
}
async function applyCrop() {
  const c = S.crop || { x0: 0, y0: 0, x1: 1, y1: 1 };
  const sw = S.src.width, sh = S.src.height;
  const x = Math.round(c.x0 * sw), y = Math.round(c.y0 * sh);
  const w = Math.max(8, Math.round((c.x1 - c.x0) * sw)), h = Math.max(8, Math.round((c.y1 - c.y0) * sh));
  if (x === 0 && y === 0 && w >= sw - 1 && h >= sh - 1) {
    toast("المنطقة دي هي الصورة كلها — اسحب المستطيل حوالين التصميم");
    return;
  }
  const cut = cv(w, h);
  ctx2(cut).drawImage(S.src, x, y, w, h, 0, 0, w, h);
  S.src = cut;
  S.cropped = true;
  S.srcId = ++srcSeq;
  S.srcBmpSent = false;
  S.manualMask = null;
  S.work = fitCanvas(cut, CUT_WORK_MAX);
  $("cropBox").classList.add("hidden");
  await requestCut();
  afterCut();
  toast(`اشتغلنا على ${w} × ${h} بكسل من الصورة`);
}

/* brush edits: 1 = force keep, 2 = force erase */
let brushMode = "erase", brushSize = 34, painting = false;
function paintBrush(clientX, clientY) {
  const img = $("brushImg");
  const r = img.getBoundingClientRect();
  const w = S.work.width, h = S.work.height;
  const x = (clientX - r.left) / Math.max(1, r.width) * w;
  const y = (clientY - r.top) / Math.max(1, r.height) * h;
  const rad = Math.max(3, brushSize / r.width * w / 2);
  if (!S.manualMask) S.manualMask = new Uint8Array(w * h);
  const val = brushMode === "erase" ? 2 : 1;
  for (let yy = Math.max(0, Math.floor(y - rad)); yy <= Math.min(h - 1, Math.ceil(y + rad)); yy++) {
    for (let xx = Math.max(0, Math.floor(x - rad)); xx <= Math.min(w - 1, Math.ceil(x + rad)); xx++) {
      const dx = xx - x, dy = yy - y;
      if (dx * dx + dy * dy <= rad * rad) S.manualMask[yy * w + xx] = val;
    }
  }
  requestCut(true);
}

/* ---- magic wand: erase the connected region under the finger ---- */
let wandTol = 30, wandMode = "region", wandHist = [];
function wandNear(d, i, seed, lim) {
  const p = i * 4;
  if (d[p + 3] < 12) return false;
  const dr = d[p] - seed[0], dg = d[p + 1] - seed[1], db = d[p + 2] - seed[2];
  return Math.sqrt(dr * dr + dg * dg + db * db) <= lim;
}
function wandApply(clientX, clientY) {
  if (!S.work) return;
  const img = $("wandImg");
  const r = img.getBoundingClientRect();
  const w = S.work.width, h = S.work.height;
  const sx = Math.floor((clientX - r.left) / Math.max(1, r.width) * w);
  const sy = Math.floor((clientY - r.top) / Math.max(1, r.height) * h);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
  const d = dataOf(S.work);
  const p0 = (sy * w + sx) * 4;
  const seed = [d[p0], d[p0 + 1], d[p0 + 2]];
  const lim = wandTol * 2.4;
  const hit = new Uint8Array(w * h);
  const idx = [];
  if (wandMode === "all") {
    for (let i = 0; i < w * h; i++) if (wandNear(d, i, seed, lim)) idx.push(i);
  } else {
    const stack = new Int32Array(w * h);
    let sp = 0;
    stack[sp++] = sy * w + sx; hit[sy * w + sx] = 1;
    while (sp) {
      const i = stack[--sp];
      idx.push(i);
      const x = i % w, y = (i - x) / w;
      if (x > 0 && !hit[i - 1] && wandNear(d, i - 1, seed, lim)) { hit[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && !hit[i + 1] && wandNear(d, i + 1, seed, lim)) { hit[i + 1] = 1; stack[sp++] = i + 1; }
      if (y > 0 && !hit[i - w] && wandNear(d, i - w, seed, lim)) { hit[i - w] = 1; stack[sp++] = i - w; }
      if (y < h - 1 && !hit[i + w] && wandNear(d, i + w, seed, lim)) { hit[i + w] = 1; stack[sp++] = i + w; }
    }
  }
  if (!idx.length) { toast("مفيش حاجة اتلقطت — جرّب حساسية أعلى"); return; }
  if (!S.manualMask) S.manualMask = new Uint8Array(w * h);
  const prev = new Uint8Array(idx.length);
  let changed = 0;
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    prev[k] = S.manualMask[i];
    if (prev[k] !== 2) changed++;
    S.manualMask[i] = 2;
  }
  if (!changed) { toast("المنطقة دي متشالة خلاص"); return; }
  wandHist.push({ idx: Int32Array.from(idx), prev });
  if (wandHist.length > 20) wandHist.shift();
  const st = $("wandStatus");
  if (st) st.textContent = "اتشال " + changed.toLocaleString("en-US") + " بكسل — " + wandHist.length + " خطوة في الرجوع";
  requestCut(true);
  wandRefresh();
}
function wandUndo() {
  const step = wandHist.pop();
  if (!step || !S.manualMask) { toast("مفيش خطوة ترجعها"); return; }
  for (let k = 0; k < step.idx.length; k++) S.manualMask[step.idx[k]] = step.prev[k];
  const st = $("wandStatus");
  if (st) st.textContent = wandHist.length ? ("رجّعنا خطوة — فاضل " + wandHist.length) : "رجّعنا كل خطوات الملقاط";
  requestCut(true);
  wandRefresh();
}
/* the wand image shows the cut source and paints the erased areas red */
function wandRefresh() {
  const img = $("wandImg");
  if (!img || !S.work) return;
  const w = S.work.width, h = S.work.height;
  const c = cv(w, h), g = ctx2(c);
  g.drawImage(S.work, 0, 0);
  if (S.manualMask) {
    const id = g.getImageData(0, 0, w, h);
    const dd = id.data;
    for (let i = 0; i < w * h; i++) {
      if (S.manualMask[i] === 2) { dd[i * 4] = 226; dd[i * 4 + 1] = 64; dd[i * 4 + 2] = 64; dd[i * 4 + 3] = 255; }
    }
    g.putImageData(id, 0, 0);
  }
  img.src = c.toDataURL("image/jpeg", 0.8);
}

/* ================= photo path: upscale ================= */
function neededPx(wCm, hCm, dpi) {
  return [Math.round(wCm / 2.54 * dpi), Math.round(hCm / 2.54 * dpi)];
}

function photoPanel() {
  if (!S.cut) return;
  const area = curArea();
  const [wCm, hCm] = S.design ? [S.design.wCm, S.design.hCm] : fitIn(area.w, area.h, S.cut.width / S.cut.height);
  const dpi = +$("qTarget").value;
  const [pxW, pxH] = neededPx(wCm, hCm, dpi);
  const srcW = S.cut.width, srcH = S.cut.height;
  const factor = Math.max(pxW / srcW, pxH / srcH);
  const native = Math.min(srcW / (wCm / 2.54), srcH / (hCm / 2.54));
  $("photoInfo").innerHTML = `التصميم في الصورة <b>${srcW} × ${srcH}</b> بكسل. عشان يطبع <b>${wCm} × ${hCm} سم</b> بـ${dpi} DPI محتاج <b>${pxW} × ${pxH}</b> بكسل، يعني تكبير <b>×${factor.toFixed(1)}</b>.<br>
    دقة الصورة الأصلية عند المقاس ده: <b>${Math.round(native)} DPI</b>.` +
    (native < dpi * 0.75 ? `<br><span style="color:#8b2a20">الصورة أصغر من المطلوب — الرفع بيحسّن الحواف بس مش بيخلق تفاصيل. لو التصميم ألوان مسطّحة، المسار ٢ (فيكتور) هيطلع أنضف.</span>` : "");
}

function fitIn(maxW, maxH, aspect) {
  let w = maxW, h = maxW / aspect;
  if (h > maxH) { h = maxH; w = maxH * aspect; }
  return [+w.toFixed(1), +h.toFixed(1)];
}

/* where the artwork actually is: the before/after crops used to start at the
   top-left corner, which is empty on most designs */
function inkFocusRect(c, outW, outH) {
  const w = c.width, h = c.height, d = dataOf(c);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (d[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < x0) return [0, 0, w, h];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let sw = Math.max(8, (x1 - x0) * 1.15), sh = sw * outH / outW;
  if (sh > h) { sh = h; sw = sh * outW / outH; }
  if (sw > w) { sw = w; sh = sw * outH / outW; }
  const sx = Math.max(0, Math.min(w - sw, cx - sw / 2));
  const sy = Math.max(0, Math.min(h - sh, cy - sh / 2));
  return [Math.round(sx), Math.round(sy), Math.round(sw), Math.round(sh)];
}

async function doUpscale() {
  const area = curArea();
  const [wCm, hCm] = S.design ? [S.design.wCm, S.design.hCm] : fitIn(area.w, area.h, S.cut.width / S.cut.height);
  const dpi = +$("qTarget").value;
  const [pxW, pxH] = neededPx(wCm, hCm, dpi);
  const cap = 5200;
  const s = Math.min(1, cap / Math.max(pxW, pxH));
  const tw = Math.max(1, Math.round(pxW * s)), th = Math.max(1, Math.round(pxH * s));
  // the DPI the file actually reaches, not the one we asked for
  const realDpi = Math.round(tw / (wCm / 2.54));
  const upBtn = $("btnUpscale");
  upBtn.dataset.idle = upBtn.textContent;
  upBtn.disabled = true;
  upBtn.innerHTML = `<span class="spinner"></span>بيرفع الجودة…`;
  let up, upMs = 0;
  if (canWorker) {
    const bmp = await createImageBitmap(S.cut);
    const d = await inWorker("upscale", { bmp, tw, th, sharp: +$("qSharp").value }, [bmp],
      `بيرفع الدقة لـ${tw} × ${th} بكسل…`);
    up = cv(d.w, d.h);
    ctx2(up).drawImage(d.up, 0, 0);
    if (d.up.close) d.up.close();
    upMs = d.ms;
    busyHide();
  } else {
    await new Promise(r => setTimeout(r, 30));
    up = upscaleCanvas(S.cut, tw, th, +$("qSharp").value);
  }
  S.photoUp = up;
  S.upMs = upMs;
  S.photoUpInfo = { wCm, hCm, pxW, pxH, dpi, tw, th, realDpi };
  const cropW = Math.min(tw, 700), cropH = Math.round(cropW * th / tw);
  // the top-left corner is empty for most artwork, so both crops follow the ink
  const fx = inkFocusRect(S.cut, cropW, cropH);
  const sx = fx[0] * tw / S.cut.width, sy = fx[1] * th / S.cut.height;
  const sw = fx[2] * tw / S.cut.width, sh = fx[3] * th / S.cut.height;
  const a = cv(cropW, cropH), ag = ctx2(a);
  ag.fillStyle = "#111"; ag.fillRect(0, 0, cropW, cropH);
  ag.imageSmoothingQuality = "high";
  ag.drawImage(S.cut, fx[0], fx[1], fx[2], fx[3], 0, 0, cropW, cropH);
  const b = cv(cropW, cropH), bg = ctx2(b);
  bg.fillStyle = "#111"; bg.fillRect(0, 0, cropW, cropH);
  bg.drawImage(up, sx, sy, sw, sh, 0, 0, cropW, cropH);
  $("upOut").innerHTML = `
    <div class="pair" style="margin-top:10px">
      <figure><div class="thumb" style="background:#111"><img src="${a.toDataURL("image/jpeg", 0.9)}"></div><figcaption>قبل (مكبّرة بالعرض)</figcaption></figure>
      <figure><div class="thumb" style="background:#111"><img src="${b.toDataURL("image/jpeg", 0.9)}"></div><figcaption>بعد الرفع</figcaption></figure>
    </div>
    <div class="stats">
      <div class="stat"><b>${tw} × ${th}</b><span>بكسل بعد الرفع</span></div>
      <div class="stat"><b style="${realDpi < 300 ? "color:#8b2a20" : ""}">${realDpi}</b><span>DPI فعلي عند ${wCm} × ${hCm} سم</span></div>
      <div class="stat"><b>×${(tw / S.cut.width).toFixed(1)}</b><span>معامل التكبير</span></div>
    </div>
    ${realDpi < 300 ? `<div class="err">الملف اللي اتولد <b>${tw} × ${th}</b> بكسل = <b>${realDpi} DPI</b> عند ${wCm} × ${hCm} سم، مش ${dpi}. للوصول لـ${dpi} محتاج <b>${pxW} × ${pxH}</b> بكسل. صغّر المقاس شوية أو استخدم المسار ٢ (فيكتور) لو التصميم ألوان مسطّحة.</div>` : ""}
    <p class="hint">الماستر المحسّن محفوظ وجاهز للفيلم. لو كبّرت التصميم بعد كده، هيتكبّر من الماستر مش من الأصل.${upMs ? ` الحساب اتعمل في الخلفية في ${(upMs / 1000).toFixed(1)} ثانية.` : ""}</p>`;
  upBtn.textContent = "ارفع الجودة تاني";
  upBtn.disabled = false;
  updateDesign();
}

/* ================= AI detail upscale: Swin2SR lightweight x2 ================= */
/* a real super-resolution model, not a resize. three things make it print-ready:
   1. it runs on the cut, never on the photo (with the white background behind
      the design the model paints a white fringe on every edge);
   2. the cut's edge pixels still hold some of the old background colour, so each
      one is un-mixed against the background before the model sees it;
   3. it keeps going until the artwork reaches 300 DPI at the chosen print size,
      not a fixed number of steps.
   nothing is sharpened afterwards. */
/* the ?v= keeps GitHub Pages from serving the stale object it cached before
   the file was restored (it handed out a 2 byte model for a while) */
const AI_MODEL = "swin2sr-lightweight-x2.onnx?v=1";
const AI_TILE = 512, AI_OVL = 32, AI_PAD = 8, AI_CACHE = "dtf-ai-model-v2";
let aiOrt = null, aiSess = null, aiBusy = false;

async function aiOrtLib() {
  if (aiOrt) return aiOrt;
  const m = await import("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/ort.min.mjs");
  try {
    m.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/";
    m.env.wasm.numThreads = 1;
  } catch (e) {}
  aiOrt = m;
  return m;
}

async function aiBytes(prog) {
  try {
    const c = await caches.open(AI_CACHE);
    const hit = await c.match(AI_MODEL);
    if (hit) return await hit.arrayBuffer();
  } catch (e) {}
  const res = await fetch(AI_MODEL);
  if (!res.ok) throw new Error("ملف الموديل مش موجود (" + res.status + ")");
  const total = +res.headers.get("content-length") || 0;
  let buf;
  if (res.body && total) {
    const rd = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const r = await rd.read();
      if (r.done) break;
      parts.push(r.value);
      got += r.value.length;
      prog(got / total, "بينزّل الموديل " + (got / 1048576).toFixed(1) + " ميجا");
    }
    buf = await new Blob(parts).arrayBuffer();
  } else buf = await res.arrayBuffer();
  try {
    const c = await caches.open(AI_CACHE);
    await c.put(AI_MODEL, new Response(buf.slice(0)));
  } catch (e) {}
  return buf;
}

async function aiSession(prog) {
  if (aiSess) return aiSess;
  const ort = await aiOrtLib();
  const buf = await aiBytes(prog);
  prog(1, "بيحمّل الموديل…");
  aiSess = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
  return aiSess;
}

/* the cut keeps the old background colour under its soft edge, so a half
   transparent pixel is really a mix of design and background. solve
   C = a*F + (1-a)*B for F, then fill the fully transparent side from the
   design's own colour, never with white. */
function aiCleanEdges(canvas) {
  const W = canvas.width, H = canvas.height, n = W * H;
  const sd = dataOf(canvas);
  let br = 0, bgc = 0, bb = 0, m = 0;
  for (let i = 0; i < n; i++) {
    if (sd[i * 4 + 3] < 16) { br += sd[i * 4]; bgc += sd[i * 4 + 1]; bb += sd[i * 4 + 2]; m++; }
  }
  if (m) { br /= m; bgc /= m; bb /= m; } else { br = bgc = bb = 255; }
  const fill = new Uint8ClampedArray(sd);
  const know = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = sd[i * 4 + 3] / 255;
    if (a <= 0.04) continue;
    const f0 = (sd[i * 4] - (1 - a) * br) / a;
    const f1 = (sd[i * 4 + 1] - (1 - a) * bgc) / a;
    const f2 = (sd[i * 4 + 2] - (1 - a) * bb) / a;
    fill[i * 4] = Math.max(0, Math.min(255, f0));
    fill[i * 4 + 1] = Math.max(0, Math.min(255, f1));
    fill[i * 4 + 2] = Math.max(0, Math.min(255, f2));
    if (a > 0.6) know[i] = 1;
  }
  for (let pass = 0; pass < 8; pass++) {
    const add = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (know[i]) continue;
        let r = 0, g = 0, b = 0, k = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= W) continue;
            const j = yy * W + xx;
            if (!know[j]) continue;
            r += fill[j * 4]; g += fill[j * 4 + 1]; b += fill[j * 4 + 2]; k++;
          }
        }
        if (k) add.push([i, r / k, g / k, b / k]);
      }
    }
    if (!add.length) break;
    for (const a of add) { fill[a[0] * 4] = a[1]; fill[a[0] * 4 + 1] = a[2]; fill[a[0] * 4 + 2] = a[3]; know[a[0]] = 1; }
  }
  return { fill, sd, W, H };
}

async function aiRunTile(ort, sess, rgba, w, h) {
  const n = w * h;
  const x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    x[i] = rgba[i * 4] / 255;
    x[n + i] = rgba[i * 4 + 1] / 255;
    x[2 * n + i] = rgba[i * 4 + 2] / 255;
  }
  const out = await sess.run({ pixel_values: new ort.Tensor("float32", x, [1, 3, h, w]) });
  return out.reconstruction.data;
}

/* one doubling pass. every tile is written with a feathered weight, so the 32px
   overlap blends instead of leaving a seam at the print */
async function aiPass(ort, sess, canvas, label, prog) {
  const { fill, sd, W, H } = aiCleanEdges(canvas);
  const OW = W * 2, OH = H * 2;
  const acc = new Float32Array(OW * OH * 3), wsum = new Float32Array(OW * OH);
  const step = AI_TILE - AI_OVL;
  const xs = [], ys = [];
  for (let x = 0; x < W; x += step) { xs.push(x); if (x + AI_TILE >= W) break; }
  for (let y = 0; y < H; y += step) { ys.push(y); if (y + AI_TILE >= H) break; }
  const total = xs.length * ys.length;
  let done = 0;
  for (const y of ys) {
    for (const x of xs) {
      const tw = Math.min(AI_TILE, W - x), th = Math.min(AI_TILE, H - y);
      const pw = Math.ceil(tw / AI_PAD) * AI_PAD, ph = Math.ceil(th / AI_PAD) * AI_PAD;
      const tile = new Uint8ClampedArray(pw * ph * 4);
      for (let j = 0; j < ph; j++) {
        for (let i = 0; i < pw; i++) {
          const sx = Math.min(W - 1, x + i), sy = Math.min(H - 1, y + j);
          const si = (sy * W + sx) * 4, di = (j * pw + i) * 4;
          tile[di] = fill[si];
          tile[di + 1] = fill[si + 1];
          tile[di + 2] = fill[si + 2];
          tile[di + 3] = 255;
        }
      }
      const res = await aiRunTile(ort, sess, tile, pw, ph);
      const rw = pw * 2;
      for (let j = 0; j < th * 2; j++) {
        const oy = y * 2 + j;
        if (oy >= OH) break;
        for (let i = 0; i < tw * 2; i++) {
          const ox = x * 2 + i;
          if (ox >= OW) break;
          let wx = 1, wy = 1;
          if (x > 0 && i < AI_OVL * 2) wx = i / (AI_OVL * 2);
          if (y > 0 && j < AI_OVL * 2) wy = j / (AI_OVL * 2);
          const w = Math.max(0.0001, wx * wy);
          const si = (j * rw + i) * 3;
          const di = oy * OW + ox;
          acc[di * 3] += res[si] * w;
          acc[di * 3 + 1] += res[si + 1] * w;
          acc[di * 3 + 2] += res[si + 2] * w;
          wsum[di] += w;
        }
      }
      done++;
      prog("بيرفع التفاصيل… " + label + " — " + done + "/" + total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const out = cv(OW, OH), og = ctx2(out);
  const id = og.createImageData(OW, OH);
  const d = id.data;
  for (let i = 0; i < OW * OH; i++) {
    const w = wsum[i] || 1;
    d[i * 4] = Math.max(0, Math.min(255, Math.round((acc[i * 3] / w) * 255)));
    d[i * 4 + 1] = Math.max(0, Math.min(255, Math.round((acc[i * 3 + 1] / w) * 255)));
    d[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((acc[i * 3 + 2] / w) * 255)));
    const ax = Math.min(W - 1, Math.floor((i % OW) / 2));
    const ay = Math.min(H - 1, Math.floor(Math.floor(i / OW) / 2));
    d[i * 4 + 3] = sd[(ay * W + ax) * 4 + 3];
  }
  og.putImageData(id, 0, 0);
  return out;
}

async function doAiDetail() {
  if (aiBusy) return;
  if (!S.cut) { toast("مفيش قص جاهز"); return; }
  const btn = $("btnAiUp");
  const idle = btn ? btn.textContent : "";
  const say = (t) => { if (btn) btn.innerHTML = `<span class="spinner"></span>${t}`; };
  aiBusy = true;
  const t0 = Date.now();
  try {
    say("بيجهّز الموديل…");
    const ort = await aiOrtLib();
    const sess = await aiSession((p, t) => say(t));
    const area = curArea();
    const [wCm, hCm] = S.design ? [S.design.wCm, S.design.hCm] : fitIn(area.w, area.h, S.cut.width / S.cut.height);
    const targetW = Math.round((wCm / 2.54) * 300), targetH = Math.round((hCm / 2.54) * 300);
    const need = Math.max(targetW / S.cut.width, targetH / S.cut.height);
    let passes = Math.min(3, Math.max(1, Math.floor(Math.log2(Math.max(1, need)))));
    if (need > 1 && passes < 1) passes = 1;
    let cur = S.cut;
    for (let p = 0; p < passes; p++) cur = await aiPass(ort, sess, cur, p + 1 + "/" + passes, (t) => say(t));
    /* the model doubles, so the last little bit to the exact print size is a
       plain resize. it is only allowed to be a small step. */
    const left = Math.max(targetW / cur.width, targetH / cur.height);
    if (left > 1.001) {
      const w2 = Math.round(cur.width * Math.min(left, 1.4)), h2 = Math.round(cur.height * Math.min(left, 1.4));
      const n = cv(w2, h2), g = ctx2(n);
      g.imageSmoothingQuality = "high";
      g.drawImage(cur, 0, 0, w2, h2);
      cur = n;
    }
    S.photoUp = cur;
    S.upMs = Date.now() - t0;
    const realDpi = Math.round(cur.width / (wCm / 2.54));
    S.photoUpInfo = { wCm, hCm, dpi: 300, pxW: cur.width, pxH: cur.height, tw: cur.width, th: cur.height, realDpi, ai: true, passes };
    $("upOut").innerHTML = `
      <div class="stats" style="margin-top:10px">
        <div class="stat"><b>${cur.width} × ${cur.height}</b><span>بكسل بعد رفع التفاصيل</span></div>
        <div class="stat"><b style="${realDpi < 300 ? "color:#8b2a20" : ""}">${realDpi}</b><span>DPI فعلي عند ${wCm} × ${hCm} سم</span></div>
        <div class="stat"><b>×${passes * 2}${left > 1.001 ? "+" : ""}</b><span>الموديل</span></div>
      </div>
      <p class="hint">رفع تفاصيل بموديل (Swin2SR x2) على القص بعد شيل الخلفية، من غير أي شحذ. ${passes} تمريرة${left > 1.001 ? " + تكبير بسيط للمقاس النهائي" : ""}. الحساب اتعمل في ${(S.upMs / 1000).toFixed(1)} ثانية.</p>`;
    updateDesign();
    toast("التفاصيل اترفعت — الماستر جاهز", 3000);
  } catch (e) {
    toast("الموديل مشتغلش: " + (e && e.message ? e.message : e), 6000);
  } finally {
    aiBusy = false;
    if (btn) btn.textContent = idle || "رفع تفاصيل (AI)";
  }
}

/* the button lives next to «رفع الجودة» and leaves that path untouched */
function aiWire() {
  const up = $("btnUpscale");
  if (!up || $("btnAiUp")) return;
  const b = document.createElement("button");
  b.id = "btnAiUp";
  b.className = "ghost";
  b.style.marginTop = "8px";
  b.textContent = "رفع تفاصيل (AI)";
  b.onclick = heavy(doAiDetail);
  up.insertAdjacentElement("afterend", b);
}

/* ================= vector path ================= */
function paletteUI() {
  const box = $("palette");
  if (!S.pal) { box.innerHTML = ""; return; }
  box.innerHTML = S.pal.filter(p => !p.del).map((p) => {
    const merged = p.mapTo != null;
    const pct = (p.share * 100).toFixed(0);
    const opts = S.pal.filter(o => o.id !== p.id && !o.del).map(o => `<option value="${o.id}">→ ${o.hex}</option>`).join("");
    return `<div class="palrow" style="${merged ? "opacity:.5" : ""}">
      <input type="color" value="${p.hex}" data-cid="${p.id}" ${merged ? "disabled" : ""}>
      <span class="pct">${pct}%</span>
      <span style="font-size:11.5px;color:var(--ink2);direction:ltr">${p.hex}</span>
      ${merged ? `<span style="font-size:11.5px;color:var(--ink2)">مدموج</span>` : `<button class="ghost" data-merge="${p.id}">ادمج في…</button>`}
      <button class="ghost" data-delcol="${p.id}" title="اشيل اللون ده خالص">✕</button>
    </div>`;
  }).join("");
  box.querySelectorAll("input[type=color]").forEach(inp => {
    inp.oninput = () => {
      const p = S.pal.find(x => x.id === +inp.dataset.cid);
      if (!p) return;
      p.hex = inp.value;
      refreshVectorSvg();
    };
  });
  box.querySelectorAll("[data-delcol]").forEach(b => {
    b.onclick = () => deleteColor(+b.dataset.delcol);
  });
  box.querySelectorAll("[data-merge]").forEach(b => {
    b.onclick = () => {
      const from = +b.dataset.merge;
      const others = S.pal.filter(p => p.id !== from && p.mapTo == null && !p.del);
      if (others.length < 2) { toast("محتاج لونين على الأقل عشان تدمج"); return; }
      const sel = $("mergeFrom");
      sel.innerHTML = others.map(o => `<option value="${o.id}">${o.hex} (${(o.share * 100).toFixed(0)}%)</option>`).join("");
      sel.dataset.from = from;
      $("mergeFrom").focus();
      toast("اختار اللون اللي هيدوب فيه واضغط ادمج");
    };
  });
  const from = $("mergeFrom").dataset.from;
  if (from) {
    const others = S.pal.filter(p => p.id !== +from && p.mapTo == null);
    $("mergeFrom").innerHTML = others.map(o => `<option value="${o.id}">${o.hex} (${(o.share * 100).toFixed(0)}%)</option>`).join("");
  }
}

/* remove a colour from the palette: its shapes go to the nearest colour left,
   so nothing disappears from the artwork by accident */
function hexLab(hex) { const c = hex2rgb(hex); return rgb2lab(c[0], c[1], c[2]); }
/* deleting a colour removes it: its shapes are not printed at all, they are not
   moved onto another colour. Merging is a separate, explicit action. */
function pushPalUndo() {
  if (!S.palUndo) S.palUndo = [];
  S.palUndo.push(S.pal.map(p => Object.assign({}, p)));
  if (S.palUndo.length > 20) S.palUndo.shift();
}
function undoPalette() {
  if (!S.palUndo || !S.palUndo.length) { toast("مفيش خطوة ترجعها"); return; }
  S.pal = S.palUndo.pop();
  paletteUI();
  refreshVectorSvg();
  updateDesign();
  toast("رجّعنا اللون والمساحات زي ما كانت");
}
function deleteColor(id) {
  const p = S.pal.find(x => x.id === id);
  if (!p || p.del) return;
  pushPalUndo();
  p.on = false;
  p.del = true;
  p.mapTo = null;
  paletteUI();
  refreshVectorSvg();
  updateDesign();
  const left = S.pal.filter(x => !x.del && x.mapTo == null).length;
  toast(left ? "اللون " + p.hex + " اتشال خالص — مساراته مش هتتطبع" : "كل الألوان اتشالت — التصميم فاضي، استخدم «رجّع خطوة»");
}

function doMerge() {
  /* colour ids start at 0, so a falsy check here used to refuse the first
     colour on the list and the merge never ran */
  const raw = $("mergeFrom").dataset.from;
  const from = (raw === undefined || raw === null || raw === "") ? NaN : +raw;
  const to = +$("mergeFrom").value;
  if (isNaN(from) || isNaN(to)) { toast("اختار اللون الأول من زرار «ادمج في…»"); return; }
  if (from === to) { toast("اختار لونين مختلفين"); return; }
  const p = S.pal.find(x => x.id === from);
  if (!p) return;
  pushPalUndo();
  p.mapTo = to;
  const t = S.pal.find(x => x.id === to);
  if (t) t.share += p.share;
  paletteUI();
  refreshVectorSvg();
}

async function doVector() {
  const k = +$("kColors").value, smooth = +$("vsmooth").value;
  const vecBtn = $("btnVector");
  vecBtn.dataset.idle = vecBtn.textContent;
  vecBtn.disabled = true;
  vecBtn.innerHTML = `<span class="spinner"></span>بيحوّل فيكتور…`;
  let V, pal, ms = 0;
  if (canWorker) {
    const bmp = await createImageBitmap(S.cut);
    const d = await inWorker("vector", { bmp, k, smooth }, [bmp], "بيحوّل التصميم فيكتور…");
    V = d.V; pal = d.pal; ms = d.ms;
    busyHide();
  } else {
    await new Promise(r => setTimeout(r, 20));
    V = buildVector(S.cut, k, smooth);
    const total = V.pal.reduce((x, y) => x + y.n, 0) || 1;
    pal = V.pal.map(p => Object.assign({}, p, { share: p.n / total, mapTo: null }));
  }
  S.V = V;
  S.pal = pal;
  S.vecMs = ms;
  paletteUI();
  refreshVectorSvg();
  vecBtn.textContent = "حوّل فيكتور تاني";
  vecBtn.disabled = false;
  updateDesign();
}

function refreshVectorSvg() {
  if (!S.V) return;
  S.svg = vectorSvg(S.V, S.pal);
  const paths = S.V.layers.length;
  const cols = S.pal.filter(p => p.mapTo == null && !p.white && p.on !== false).length;
  const [bx, by, bw, bh] = S.V.bbox;
  const srcSide = Math.min(S.cut.width, S.cut.height);
  $("vecOut").innerHTML = `
    ${S.V.cover != null && S.V.cover < 0.9 ? `<div class="err"><b>خد بالك:</b> التتبيع غطّى <b>${(S.V.cover * 100).toFixed(0)}%</b> من الحبر بس (${S.V.ink} بكسل حبر مقابل ${paths} شكل). الخطوط الرفيعة أو السطر الصغير ممكن يكونوا اختفوا — جرّب تنعيم أقل، أو ارفع جودة الصورة، أو استخدم مسار الصورة لو النتيجة مش كاملة.</div>` : ""}
    ${srcSide < 600 ? `<div class="err">مصدر التصميم صغير (<b>${srcSide}</b> بكسل في أقصر ضلع). الفيكتور بيتحسب على ${VEC_WORK_MAX} بكسل، بس التفاصيل اللي مش في الأصل مش هتظهر. لو عندك نسخة أكبر من اللوجو، ارفعها — ولو لأ، اطبع بمقاس أصغر.</div>` : ""}
    <div class="stats">
      <div class="stat"><b>${cols}</b><span>لون${S.pal.some(p => p.white && p.mapTo == null) ? " + أبيض" : ""}</span></div>
      <div class="stat"><b>${paths}</b><span>شكل مغلق</span></div>
      <div class="stat"><b>${bw} × ${bh}</b><span>بكسل المصدر</span></div>
    </div>
    <div class="thumb" style="margin-top:10px;background:#111"><img id="vecPreview" alt="معاينة الفيكتور"></div>
    <div class="row" style="margin-top:8px">
      <button class="ghost small" id="btnVecWhite">على أبيض</button>
      <button class="ghost small" id="btnVecBlack">على أسود</button>
      <button class="ghost small" id="btnVecZoom">تكبير ×٢</button>
      <button class="ghost small" id="btnVecSvg">نزّل SVG</button>
    </div>`;
  const prev = (bg) => {
    if (!$("vecPreview")) return;
    renderSvg(S.svg, 640, Math.max(60, Math.round(640 * S.V.bbox[3] / S.V.bbox[2]))).then(c => {
      const out = cv(c.width, c.height), g = ctx2(out);
      g.fillStyle = bg; g.fillRect(0, 0, out.width, out.height);
      g.drawImage(c, 0, 0);
      const vi = $("vecPreview");
      if (vi) vi.src = out.toDataURL("image/jpeg", 0.92);
    });
  };
  const zoomBtn = $("btnVecZoom");
  if (zoomBtn) zoomBtn.onclick = () => {
    const vi = $("vecPreview");
    const th = vi ? vi.parentElement : null;
    if (!th) return;
    const on = th.classList.toggle("zoomed");
    zoomBtn.textContent = on ? "رجّع الحجم" : "تكبير ×٢";
  };
  $("btnVecWhite").onclick = () => prev("#ffffff");
  $("btnVecBlack").onclick = () => prev("#000000");
  $("btnVecSvg").onclick = () => {
    const [bx2, by2, bw2, bh2] = S.V.bbox;
    const wCm = S.design ? S.design.wCm : 26, hCm = S.design ? S.design.hCm : 20;
    const svg = S.svg.replace(/^<svg([^>]*)>/, `<svg$1 width="${wCm.toFixed(2)}cm" height="${hCm.toFixed(2)}cm">`);
    saveBlob(new Blob([svg], { type: "image/svg+xml" }), `design-${wCm}x${hCm}cm.svg`);
  };
  prev("#111111");
}

/* ================= design size ================= */
function sourceInfo() {
  if (S.mode === "vector" && S.svg) return { vector: true };
  const c = S.photoUp || S.cut;
  return c ? { w: c.width, h: c.height } : null;
}

function designAspect() {
  if (S.mode === "vector" && S.V) return S.V.bbox[2] / S.V.bbox[3];
  return S.cut.width / S.cut.height;
}

function requestedSize() {
  const v = $("preset").value;
  if (v === "auto") { const a = curArea(); return [a.w, a.h]; }
  if (v === "custom") return [parseFloat($("cw").value) || 20, parseFloat($("ch").value) || 25];
  return v.split("x").map(Number);
}

async function updateDesign() {
  if (!S.cut) return;
  const area = curArea(), asp = designAspect();
  let [wCm, hCm] = requestedSize();
  const asked = [wCm, hCm];
  if (wCm / hCm > asp) wCm = hCm * asp; else hCm = wCm / asp;
  // a size typed by hand is the size that prints; the per-size area is only a suggestion then
  const manual = $("preset").value === "custom";
  let press = false, clamped = false;
  if (wCm > PRESS_MAX) { wCm = PRESS_MAX; hCm = wCm / asp; press = true; }
  if (hCm > PRESS_MAX) { hCm = PRESS_MAX; wCm = hCm * asp; press = true; }
  if (!manual) {
    if (wCm > area.w) { wCm = area.w; hCm = wCm / asp; clamped = true; }
    if (hCm > area.h) { hCm = area.h; wCm = hCm * asp; clamped = true; }
  } else if (wCm > area.w || hCm > area.h) {
    clamped = false;
  }
  wCm = +wCm.toFixed(1); hCm = +hCm.toFixed(1);
  const dpi = 300;
  const [pxW, pxH] = neededPx(wCm, hCm, dpi);
  const srcNow = sourceInfo();
  S.design = { wCm, hCm, pxW, pxH, area, asked, press, clamped,
    nativeDpi: srcNow && !srcNow.vector ? Math.round(Math.min(srcNow.w / (wCm / 2.54), srcNow.h / (hCm / 2.54))) : null };
  $("areaLine").innerHTML = `مساحة الطباعة لمقاس <b>${sizeLabel(S.size)}</b> — <b>${PLACE_LABEL[S.place]}</b>: <b>${area.w} × ${area.h} سم</b>`;
  const src = sourceInfo();
  let haveLine = "";
  if (src && src.vector) {
    haveLine = `<div class="stat"><b>فيكتور</b><span>بيتطبع من غير فقد دقة</span></div>`;
  } else if (src) {
    const eff = Math.round(Math.min(src.w / (wCm / 2.54), src.h / (hCm / 2.54)));
    const red = eff < 300 ? ' style="color:#8b2a20"' : "";
    haveLine = `<div class="stat"><b${red}>${src.w} × ${src.h}</b><span>بكسل في الملف</span></div>
      <div class="stat"><b${red}>${eff}</b><span>DPI فعلي</span></div>`;
  }
  $("sizeStats").innerHTML = `
    <div class="stat"><b>${wCm} × ${hCm} سم</b><span>مقاس الطباعة</span></div>
    ${haveLine}
    <div class="stat"><b>${pxW} × ${pxH}</b><span>مطلوب عند ٣٠٠ DPI</span></div>
    <div class="stat"><b>${(wCm * hCm).toFixed(0)}</b><span>سم² تقريبًا</span></div>`;
  const warn = $("areaWarn"), msgs = [];
  if (press) msgs.push(`المكبس بيطبع ٤٠ × ٤٠ سم كحد أقصى، فالتصميم اتحجّم لـ<b>${wCm} × ${hCm} سم</b> من غير ما يتشوّه.`);
  if (clamped) msgs.push(`التصميم أكبر من مساحة الطباعة (${area.w} × ${area.h} سم) لمقاس ${sizeLabel(S.size)} ${PLACE_LABEL[S.place]}، فاتحجّم لـ<b>${wCm} × ${hCm} سم</b>.`);
  if (manual && (wCm > area.w || hCm > area.h)) msgs.push(`المقاس اللي كتبته أكبر من المساحة المقترحة للمقاس ده (${area.w} × ${area.h} سم) — ماشي، اللي كتبته هو اللي هيتطبع.`);
  if (msgs.length) { warn.classList.remove("hidden"); warn.innerHTML = msgs.join("<br>"); }
  else { warn.classList.add("hidden"); warn.innerHTML = ""; }
  await drawDesignPreview("#111111");
  if (S.mode === "photo") photoPanel();
  drawMock();
  updateFilmCount();
  saveSoon();
}

async function drawDesignPreview(bg) {
  const prevW = 640, prevH = Math.max(40, Math.round(prevW * S.design.hCm / S.design.wCm));
  let art;
  if (S.mode === "vector" && S.svg) art = await renderSvg(S.svg, prevW, prevH);
  else art = await rasterAt(prevW, prevH);
  const out = cv(prevW, prevH), g = ctx2(out);
  g.fillStyle = bg; g.fillRect(0, 0, prevW, prevH);
  g.drawImage(art, 0, 0);
  $("designPreview").src = out.toDataURL("image/jpeg", 0.92);
}

/* raster master for a pixel size: uses the upscaled master when there is one */
async function rasterAt(wPx, hPx) {
  const base = S.photoUp || S.cut;
  if (!base) return cv(wPx, hPx);
  if (base.width >= wPx && base.height >= hPx) {
    const c = cv(wPx, hPx), g = ctx2(c);
    g.imageSmoothingQuality = "high";
    g.drawImage(base, 0, 0, wPx, hPx);
    return c;
  }
  return upscaleCanvas(base, wPx, hPx, 0.5);
}

/* ================= mockup ================= */
function mockList() {
  const list = Object.keys(MOCKS).map(id => ({ id, name: MOCKS[id].name }));
  if (S.mockCustom) list.push({ id: "custom", name: "صورتك" });
  return list;
}

async function buildMockThumbs() {
  const box = $("mockThumbs");
  box.innerHTML = "";
  for (const m of mockList()) {
    const b = document.createElement("button");
    b.className = "mthumb";
    b.setAttribute("aria-pressed", String(S.mock.id === m.id));
    b.dataset.id = m.id;
    const src = m.id === "custom" ? S.mockCustom : MOCKS[m.id].src;
    b.innerHTML = `<img src="${src}" alt=""><span>${m.name}</span>`;
    b.onclick = () => { S.mock.id = m.id; S.mock.dx = 0; S.mock.dy = 0; buildMockThumbs(); drawMock(); };
    box.appendChild(b);
  }
}

function buildMockSwatches() {
  const box = $("mockSwatches");
  box.innerHTML = "";
  for (const sw of MOCK_SWATCHES) {
    const b = document.createElement("button");
    b.className = "sw";
    b.style.background = sw.hex;
    b.title = sw.name;
    b.setAttribute("aria-pressed", String(S.mock.color.toLowerCase() === sw.hex.toLowerCase()));
    b.onclick = () => { S.mock.color = sw.hex; buildMockSwatches(); drawMock(); };
    box.appendChild(b);
  }
}

function mockGeom() {
  if (S.mock.id === "custom" && S.mockCustomGeom) return S.mockCustomGeom;
  return MOCKS[S.mock.id] ? MOCKS[S.mock.id].geom : { x0: 0, x1: 100, y0: 0, y1: 100 };
}
window.__renderMock = renderMock;
window.__S = S;

async function renderMock(scale) {
  if (!S.design) return null;
  scale = scale || 1;
  const id = S.mock.id;
  let base;
  if (id === "custom") {
    if (!S.mockCustom) return null;
    base = mockImgs[S.mockCustom] || (mockImgs[S.mockCustom] = await loadImg(S.mockCustom));
  } else {
    base = await mockGarment(id, S.mock.color);
  }
  const W = Math.round(base.width * scale), H = Math.round(base.height * scale);
  const c = cv(W, H), g = ctx2(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(base, 0, 0, W, H);
  if (id === "custom" && S.mockQuad) {
    let q = S.mockQuad.map(([x, y]) => [x * W, y * H]);
    if (!S.mockStretch) {
      /* the four corners say where the panel is, not how the artwork stretches:
         fit a frame of the design's own aspect inside them */
      const cx = q.reduce((t, p) => t + p[0], 0) / 4, cy = q.reduce((t, p) => t + p[1], 0) / 4;
      const wq = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]);
      const hq = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]);
      const asp = S.design.wCm / S.design.hCm;
      let fw = 1, fh = 1;
      if (wq / Math.max(1, hq) > asp) fw = (hq * asp) / Math.max(1, wq);
      else fh = wq / Math.max(1, asp * hq);
      q = q.map(([x, y]) => [cx + (x - cx) * fw, cy + (y - cy) * fh]);
    }
    const artW2 = Math.max(200, Math.round(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) * 2));
    const artH2 = Math.max(200, Math.round(Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) * 2));
    const art = S.mode === "vector" && S.svg ? await renderSvg(S.svg, artW2, artH2) : await rasterAt(artW2, artH2);
    await compositeOnQuad(g, art, q, { disp: 1 });
    const xs = q.map(p => p[0]), ys = q.map(p => p[1]);
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    return { canvas: c, box, scale };
  }
  const G = mockGeom();
  const pxPerCm = (G.x1 - G.x0) / (MOCKS[id] ? MOCKS[id].panelCm : 66) * scale;
  const wPx = S.design.wCm * pxPerCm, hPx = S.design.hCm * pxPerCm;
  const cx = ((G.x0 + G.x1) / 2) * scale + S.mock.dx * pxPerCm;
  const cy = (G.y0 + (MOCKS[id] ? MOCKS[id].centerFrac : 0.45) * (G.y1 - G.y0)) * scale + S.mock.dy * pxPerCm;
  const box = { x: cx - wPx / 2, y: cy - hPx / 2, w: wPx, h: hPx };
  const artW = Math.max(140, Math.round(wPx * 2)), artH = Math.max(140, Math.round(hPx * 2));
  const art = S.mode === "vector" && S.svg ? await renderSvg(S.svg, artW, artH) : await rasterAt(artW, artH);
  await compositePrint(g, art, box);
  return { canvas: c, box, scale };
}

async function drawMock() {
  if (!S.design) return;
  const r = await renderMock(1);
  if (!r) return;
  const c = r.canvas, box = r.box;
  const img = $("mockImg");
  img.src = c.toDataURL("image/jpeg", 0.92);
  S.mockCanvas = c;
  S.mockBoxRect = box;
  $("mockTag").textContent = `${S.design.wCm} × ${S.design.hCm} سم`;
  const id = S.mock.id;
  const name = MOCKS[id] ? MOCKS[id].name : "صورتك";
  $("mockHint").innerHTML = `معاينة على <b>${name}</b> — مقاس ${sizeLabel(S.size)}، ${PLACE_LABEL[S.place]}. اسحب التصميم بإصبعك لتغيير مكانه، والدايرة تحت لتصغيره وتكبيره.`;
  layoutMockBox();
  img.onload = () => layoutMockBox();
}

/* the mockup card is still collapsed when the first draw runs (its width is 0
   until it is on screen), so the box is placed from whatever width exists and
   placed again the moment the card or the image gets a real size */
function layoutMockBox() {
  const c = S.mockCanvas, box = S.mockBoxRect;
  if (!c || !box) return;
  const wrap = $("mockWrap"), img = $("mockImg"), mb = $("mockBox");
  if (!wrap || !img || !mb) return;
  const w = wrap.clientWidth || img.clientWidth || img.offsetWidth || 0;
  if (!w) { mb.classList.add("hidden"); return; }
  const scale = w / c.width;
  mb.style.left = (box.x * scale) + "px";
  mb.style.top = (box.y * scale) + "px";
  mb.style.width = (box.w * scale) + "px";
  mb.style.height = (box.h * scale) + "px";
  mb.classList.remove("hidden");
}

/* ================= four corners of the print panel ================= */
/* a photo of a garment has no rectangle that maps to the print area: the user
   places the four corners and the artwork is warped onto that quad */
const DEFAULT_QUAD = [[0.26, 0.24], [0.74, 0.24], [0.74, 0.62], [0.26, 0.62]];
function openQuad() {
  if (!S.mockCustom) { toast("ارفع صورة الموك اب الأول"); return; }
  if (!S.mockQuad) S.mockQuad = DEFAULT_QUAD.map(p => p.slice());
  $("quadImg").src = S.mockCustom;
  $("quadBox").classList.remove("hidden");
  renderQuadDots();
}
function renderQuadDots() {
  const wrap = $("quadWrap");
  if (!wrap || !S.mockQuad) return;
  wrap.querySelectorAll(".qdot").forEach((d) => {
    const i = +d.dataset.q;
    d.style.left = (S.mockQuad[i][0] * 100) + "%";
    d.style.top = (S.mockQuad[i][1] * 100) + "%";
  });
}
let quadDrag = -1;
function bindQuad() {
  const wrap = $("quadWrap");
  const frac = (e) => {
    const b = $("quadImg").getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))];
  };
  wrap.querySelectorAll(".qdot").forEach((d) => {
    d.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); quadDrag = +d.dataset.q; });
  });
  window.addEventListener("pointermove", (e) => {
    if (quadDrag < 0) return;
    S.mockQuad[quadDrag] = frac(e);
    renderQuadDots();
    drawMock();
  });
  window.addEventListener("pointerup", () => { quadDrag = -1; });
  const st = $("mockStretch");
  if (st) st.onchange = () => { S.mockStretch = st.checked; drawMock(); };
  $("btnQuad").onclick = () => {
    const box = $("quadBox");
    const open = box.classList.toggle("hidden");
    if (!open) openQuad();
  };
}

/* drag + resize on the mockup */
function bindMockDrag() {
  const wrap = $("mockWrap"), boxEl = $("mockBox"), handle = $("mockHandle");
  let drag = null;
  const start = (e, kind) => {
    const p = e.touches ? e.touches[0] : e;
    drag = { kind, x: p.clientX, y: p.clientY, dx: S.mock.dx, dy: S.mock.dy, wCm: S.mock.wCm || S.design.wCm };
    e.preventDefault();
  };
  boxEl.addEventListener("pointerdown", (e) => { if (e.target === handle) return; start(e, "move"); });
  handle.addEventListener("pointerdown", (e) => { e.stopPropagation(); start(e, "size"); });
  wrap.addEventListener("pointermove", (e) => {
    if (!drag || !S.mockCanvas) return;
    const wrapScale = wrap.clientWidth / S.mockCanvas.width;
    const G = mockGeom();
    const pxPerCm = ((G.x1 - G.x0) / (MOCKS[S.mock.id] ? MOCKS[S.mock.id].panelCm : 66)) * wrapScale;
    const ddx = (e.clientX - drag.x) / pxPerCm, ddy = (e.clientY - drag.y) / pxPerCm;
    if (drag.kind === "move") {
      S.mock.dx = +(drag.dx + ddx).toFixed(1);
      S.mock.dy = +(drag.dy + ddy).toFixed(1);
    } else {
      const aspect = designAspect();
      const nw = Math.max(2, Math.min(PRESS_MAX, drag.wCm + ddx));
      S.mock.wCm = +nw.toFixed(1);
      // a manual size on the mockup becomes the print size
      const el = $("preset");
      el.value = "custom";
      $("customRow").classList.remove("hidden");
      $("cw").value = nw.toFixed(1);
      $("ch").value = (nw / aspect).toFixed(1);
      updateDesign();
      return;
    }
    drawMock();
  });
  const end = () => { drag = null; };
  wrap.addEventListener("pointerup", end);
  wrap.addEventListener("pointercancel", end);
  window.addEventListener("pointerup", end);
}

/* ================= film ================= */
function filmThumb(item) {
  return item.thumb;
}

/* PNG files carry no DPI, so a 6850 px sheet opens at 72-96 DPI in any
   prepress app and the operator has to set the size by hand. Write the
   resolution into the file: pHYs in pixels per metre, 300 DPI = 11811. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngWithDpi(blob, dpi) {
  return new Promise(resolve => {
    const fr = new FileReader();
    fr.onload = () => {
      const buf = new Uint8Array(fr.result);
      const ppm = Math.round(dpi / 0.0254);
      const chunk = new Uint8Array(21);
      const dv = new DataView(chunk.buffer);
      dv.setUint32(0, 9);                       // length
      chunk[4] = 0x70; chunk[5] = 0x48; chunk[6] = 0x59; chunk[7] = 0x73; // pHYs
      dv.setUint32(8, ppm);
      dv.setUint32(12, ppm);
      chunk[16] = 1;                            // unit: metre
      dv.setUint32(17, crc32(chunk.subarray(4, 17)));
      // insert right after IHDR (8 signature bytes + 25 IHDR chunk)
      const at = 8 + 25;
      const out = new Uint8Array(buf.length + chunk.length);
      out.set(buf.subarray(0, at), 0);
      out.set(chunk, at);
      out.set(buf.subarray(at), at + chunk.length);
      resolve(new Blob([out], { type: "image/png" }));
    };
    fr.readAsArrayBuffer(blob);
  });
}
function savePng(blob, name, dpi) {
  if (!dpi) return saveBlob(blob, name);
  pngWithDpi(blob, dpi).then(b => saveBlob(b, name));
}

/* the end of either path: hand the finished artwork to the film manager as it
   stands (same size, same transparency), with no second processing pass */
async function sendToManager() {
  if (!S.design) { toast("جهّز التصميم الأول"); return; }
  await addToFilm();
  openManage();
  toast("التصميم بقى في إدارة الفيلم — زوّده أو رتّبه زي أي تصميم", 3200);
}

async function addToFilm() {
  if (!S.design) return;
  const item = {
    id: "d" + Date.now() + Math.round(Math.random() * 999),
    kind: S.mode === "vector" ? "vector" : "raster",
    svg: S.mode === "vector" ? S.svg : null,
    raster: S.mode === "vector" ? null : (S.photoUp || S.cut),
    wCm: S.design.wCm, hCm: S.design.hCm,
    sizeName: S.size, place: S.place, copies: 1,
    pxW: S.design.pxW, pxH: S.design.pxH,
    realCm: [S.design.wCm, S.design.hCm],
    sizing: "real",
    thumb: $("designPreview").src,
  };
  item.nativeDpi = (S.design && S.design.nativeDpi) || null;
  item.cutOpaque = S.clientPath ? cutOpaqueShare(item) : null;
  item.photoShare = S.clientPath ? cutPhotoShare(item.raster, S.clientPhotoPal, S.garment) : null;
  if (S.clientPath) {
    /* kept so a blocked design can be reopened and cleaned by hand later */
    item.clientSrc = S.src;
    item.clientQuad = S.clientQuad ? S.clientQuad.map((p) => p.slice()) : null;
    item.clientMask = S.manualMask ? S.manualMask.slice() : null;
    item.clientGarment = S.garment ? S.garment.slice() : null;
    item.clientPal = S.clientPhotoPal ? S.clientPhotoPal.map((c) => c.slice()) : null;
  }
  item.saveStamp = Date.now();
  S.film.push(item);
  renderFilm();
  updateFilmCount();
  saveSoon();
  show("c-film");
  $("c-film").scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderFilm() {
  const box = $("filmList");
  const n = S.film.length;
  const st = $("filmStatus"), nx = $("filmNext");
  if (st) st.innerHTML = n
    ? `عندك <b>${n}</b> ${n === 1 ? "تصميم" : "تصاميم"} في الفيلم — تقدر تضيف كمان أو ترتّب وتصدّر.`
    : "";
  if (nx) nx.classList.toggle("hidden", !n);
  if (!n) { box.innerHTML = `<p class="hint">مفيش تصاميم لسه. اضغط «أضف التصميم للفيلم».</p>`; return; }
  box.innerHTML = S.film.map((it, i) => `
    <div class="film-item">
      <div class="mini"><img src="${filmThumb(it)}"></div>
      <div class="meta"><b>${i + 1}. عرض ${it.wCm} × طول ${it.hCm} سم</b>
        <span style="color:var(--ink2)">${it.kind === "vector" ? "فيكتور" : "صورة"} · ${sizeLabel(it.sizeName)} · ${PLACE_LABEL[it.place]}</span></div>
      <button class="del" data-del="${it.id}">✕</button>
      <div class="ctl">
        <span style="color:var(--ink2)">مقاس:</span>
        <select data-size="${it.id}">${SIZE_ORDER.map(s => `<option value="${s}"${s === it.sizeName ? " selected" : ""}>${sizeLabel(s)}</option>`).join("")}</select>
        <input type="number" data-w="${it.id}" value="${it.wCm}" min="2" max="40" step="0.5" style="width:64px">
        <span style="color:var(--ink2)">×</span>
        <input type="number" data-h="${it.id}" value="${it.hCm}" min="2" max="40" step="0.5" style="width:64px">
        <span style="color:var(--ink2)">سم</span>
      </div>
    </div>`).join("");
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => removeFilmItem(b.dataset.del));
  box.querySelectorAll("[data-size]").forEach(sel => sel.onchange = () => {
    const it = S.film.find(x => x.id === sel.dataset.size);
    if (!it) return;
    it.sizeName = sel.value;
    applySizing(it, "hoodie");
    renderFilm();
  });
  const editCm = (input, which) => {
    input.onchange = () => {
      const it = S.film.find(x => x.id === (input.dataset.w || input.dataset.h));
      if (!it) return;
      it.sizing = "manual"; it.cutNote = "";
      const asp = it.wCm / it.hCm;
      let v = Math.max(2, Math.min(PRESS_MAX, +input.value || it.wCm));
      if (which === "w") { it.wCm = +v.toFixed(1); it.hCm = +(v / asp).toFixed(1); }
      else { it.hCm = +v.toFixed(1); it.wCm = +(v * asp).toFixed(1); }
      renderFilm();
    };
  };
  box.querySelectorAll("[data-w]").forEach(i => editCm(i, "w"));
  box.querySelectorAll("[data-h]").forEach(i => editCm(i, "h"));
}

async function renderItemAt(item, wPx, hPx) {
  if (item.kind === "vector" && item.svg) return renderSvg(item.svg, wPx, hPx);
  const src = await fullRasterOf(item);
  return upscaleCanvas(src, wPx, hPx, 0.45);
}

/* ---- memory: a film design holds only a small preview once the database has
   the full pixels. twelve full rasters is hundreds of megabytes on a phone, and
   the film only needs them again at export time. ---- */
let fullRasterCache = new Map();

async function fullRasterOf(it) {
  if (!it) return null;
  if (it.raster && it.rasterFull !== false) return it.raster;
  const hit = fullRasterCache.get(it.id);
  if (hit) return hit;
  try {
    const rec = await dbGet(dbDesignKey(it.id));
    if (rec && rec.blob) {
      const c = await blobCanvas(rec.blob);
      if (fullRasterCache.size > 1) fullRasterCache.clear();
      fullRasterCache.set(it.id, c);
      return c;
    }
  } catch (e) {}
  return it.raster || null;
}

function smallPreview(c) {
  const W = Math.max(1, Math.min(420, c.width));
  const H = Math.max(1, Math.round(W * c.height / c.width));
  const t2 = cv(W, H), g = ctx2(t2);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, 0, 0, W, H);
  return t2;
}

async function dropFullRaster(it) {
  if (!it || it.kind === "vector") return;
  if (!it.persisted || it.rasterFull === false || !it.raster) return;
  /* never let the full pixels go before the database has them: a design that
     was added and never written would come back empty on the next visit */
  let rec = null;
  try { rec = await dbGet(dbDesignKey(it.id)); } catch (e) { rec = null; }
  if (!rec || !rec.blob) return;
  it.preview = smallPreview(it.raster);
  it.raster = it.preview;
  it.rasterFull = false;
}

/* where the film is split into files: always inside an empty band between
   designs, never across one, and never above the per-file pixel cap */
const SHEET_MAX_PX = 42e6;
function sheetSections(placed, usedCm, dpi) {
  const pxW = Math.round(FILM_W / 2.54 * dpi);
  const cm = dpi / 2.54;
  const totalPx = Math.round(usedCm / 2.54 * dpi);
  const maxSecPx = Math.floor(SHEET_MAX_PX / pxW);
  const bands = placed
    .map(p => [(p.y + MARGIN) * cm, (p.y + MARGIN + p.hCm) * cm])
    .sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cursor = 0;
  for (const [a, b] of bands) {
    if (a > cursor + 1) gaps.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (totalPx > cursor + 1) gaps.push([cursor, totalPx]);
  const cuts = [0];
  let y = 0;
  while (totalPx - y > maxSecPx) {
    const limit = y + maxSecPx;
    let cut = limit;                      // no gap fits: fall back to the pixel cap
    let best = -1;
    for (const [a, b] of gaps) {
      const cand = Math.min(b - 1, limit);
      if (cand > a + 1 && cand > y + 1 && cand <= limit) best = Math.max(best, cand);
    }
    if (best > 0) cut = Math.floor(best);
    cuts.push(cut);
    y = cut;
  }
  cuts.push(totalPx);
  return { pxW, totalPx, cuts, sections: cuts.length - 1 };
}

async function doNest() {
  if (!S.film.length) { toast("أضف تصميم للفيلم الأول"); return; }
  const gap = Math.max(0, parseFloat($("gap").value) || 0);
  const rot = $("rot").value === "1";
  const nestBtn = $("btnNest");
  nestBtn.dataset.idle = nestBtn.textContent;
  nestBtn.disabled = true;
  nestBtn.innerHTML = `<span class="spinner"></span>بيرتّب…`;
  await new Promise(r => setTimeout(r, 30));
  const res = nestAll(filmCopies(), gap, rot);
  if (!res) { $("nestOut").innerHTML = `<div class="err">التصاميم كبيرة على عرض الفيلم (٥٨ سم).</div>`; nestBtn.textContent = nestBtn.dataset.idle || "رتّب الفيلم ونزّل الملف"; nestBtn.disabled = false; return; }
  const usedCm = res.used + 2 * MARGIN;
  const dpi = 300;
  const area = res.placed.reduce((a, p) => a + p.wCm * p.hCm, 0);
  const waste = 1 - area / (FILM_W * usedCm);
  const split = sheetSections(res.placed, usedCm, dpi);
  const pxW = split.pxW, pxH = split.totalPx, sections = split.sections;
  S.sheet = { usedCm, dpi, sections, cuts: split.cuts, pxW, pxH, placed: res.placed, waste };
  const prevDpi = Math.max(18, Math.min(60, Math.floor(1400 / (usedCm / 2.54))));
  const preview = await drawSheet(res.placed, usedCm, prevDpi, PREVIEW_BG, true);
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  const pBlob = await new Promise((res2) => preview.toBlob(res2, "image/jpeg", 0.82));
  if (sheetPrevUrl) { try { URL.revokeObjectURL(sheetPrevUrl); } catch (e) {} }
  sheetPrevUrl = pBlob ? URL.createObjectURL(pBlob) : preview.toDataURL("image/jpeg", 0.8);
  wrap.innerHTML = `<img src="${sheetPrevUrl}" alt="الفيلم">`;
  $("nestOut").innerHTML = `
    <div class="stats">
      <div class="stat"><b>${usedCm.toFixed(1)} سم</b><span>طول الفيلم</span></div>
      <div class="stat"><b>${(waste * 100).toFixed(0)}%</b><span>الهدر</span></div>
      <div class="stat"><b>${res.placed.length}</b><span>تصميم</span></div>
      <div class="stat"><b>${dpi}</b><span>DPI</span></div>
    </div>
    <p class="hint">عرض الفيلم ٥٨ سم، والملف النهائي ${pxW} × ${pxH} بكسل — <b>صورة PNG واحدة</b> بالطول الكامل، خلفية شفافة، والتصاميم في أماكنها.</p>`;
  $("nestOut").appendChild(wrap);
  const btn = document.createElement("button");
  btn.className = "primary";
  btn.style.marginTop = "10px";
  btn.textContent = `نزّل الفيلم — ملف واحد ٣٠٠ DPI`;
  btn.onclick = () => exportSheet();
  $("nestOut").appendChild(btn);
  const svgBtn = document.createElement("button");
  svgBtn.className = "ghost small";
  svgBtn.style.marginTop = "8px";
  svgBtn.textContent = "نزّل التصميم الأخير PNG ٣٠٠ DPI";
  svgBtn.onclick = () => downloadLastDesign();
  $("nestOut").appendChild(svgBtn);
  nestBtn.textContent = "رتّب من جديد";
  nestBtn.disabled = false;
  updateFilmCount();
}

const PREVIEW_BG = "#8d8d8d";   // review surface: neutral mid grey, never the export background

async function drawSheet(placed, usedCm, dpi, bg, forPreview) {
  const W = Math.max(1, Math.round(FILM_W / 2.54 * dpi)), H = Math.max(1, Math.round(usedCm / 2.54 * dpi));
  const c = cv(W, H), g = ctx2(c);
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
  const cm = dpi / 2.54;
  for (const p of placed) {
    const x = (p.x + MARGIN) * cm, y = (p.y + MARGIN) * cm, w = p.wCm * cm, h = p.hCm * cm;
    const art = p.rot === 90
      ? await renderItemAt(p, Math.round(h), Math.round(w))
      : await renderItemAt(p, Math.round(w), Math.round(h));
    if (p.rot === 90) {
      g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 2);
      g.drawImage(art, -h / 2, -w / 2, h, w); g.restore();
    } else {
      g.drawImage(art, x, y, w, h);
    }
    if (forPreview) {
      g.save();
      g.strokeStyle = "rgba(43,108,176,.9)";
      g.setLineDash([Math.max(2, cm * 0.2), Math.max(2, cm * 0.15)]);
      g.lineWidth = Math.max(1, cm * 0.04);
      g.strokeRect(x, y, w, h);
      g.restore();
    }
  }
  return c;
}

/* ---- one PNG for the whole film, transparent, at 300 DPI ----
   the film can be longer than one canvas can hold on a phone, so the sheet is
   drawn in strips and the PNG is written by streaming: one file, any length. */
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

async function streamFilmPng(pxW, pxH, dpi, drawStrip, onProgress) {
  const parts = [];
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, pxW);
  dv.setUint32(4, pxH);
  ihdr[8] = 8;      // bit depth
  ihdr[9] = 6;      // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const ppm = Math.round(dpi / 0.0254);
  const phys = new Uint8Array(9);
  const pv = new DataView(phys.buffer);
  pv.setUint32(0, ppm); pv.setUint32(4, ppm); phys[8] = 1;
  parts.push(sig, pngChunk("IHDR", ihdr), pngChunk("pHYs", phys));

  const cs = new CompressionStream("deflate");
  const writer = cs.writable.getWriter();
  const reader = cs.readable.getReader();
  const idat = [];
  const pump = (async () => {
    for (;;) { const r = await reader.read(); if (r.done) break; idat.push(r.value); }
  })();
  const STRIP = 384;
  const rowBytes = pxW * 4 + 1;
  for (let y = 0; y < pxH; y += STRIP) {
    const h = Math.min(STRIP, pxH - y);
    const c = cv(pxW, h), g = ctx2(c);
    g.clearRect(0, 0, pxW, h);
    drawStrip(y, h, g);
    const d = g.getImageData(0, 0, pxW, h).data;
    const rows = new Uint8Array(h * rowBytes);
    for (let r = 0; r < h; r++) {
      rows[r * rowBytes] = 0;
      rows.set(d.subarray(r * pxW * 4, (r + 1) * pxW * 4), r * rowBytes + 1);
    }
    await writer.write(rows);
    if (onProgress) onProgress(Math.min(1, (y + h) / pxH));
    await new Promise(r => setTimeout(r, 0));
  }
  await writer.close();
  await pump;
  let total = 0;
  for (const b of idat) total += b.length;
  const big = new Uint8Array(total);
  let off = 0;
  for (const b of idat) { big.set(b, off); off += b.length; }
  const MAXC = 1 << 20;
  for (let i = 0; i < big.length; i += MAXC) parts.push(pngChunk("IDAT", big.subarray(i, Math.min(big.length, i + MAXC))));
  parts.push(pngChunk("IEND", new Uint8Array(0)));
  return new Blob(parts, { type: "image/png" });
}

async function exportSheet() {
  if (!S.sheet) return;
  const { placed, usedCm, dpi, pxW } = S.sheet;
  const cutLines = $("cutLines").checked;
  const pxH = Math.round(usedCm / 2.54 * dpi);
  const cm = dpi / 2.54;
  const name = `film-58x${usedCm.toFixed(0)}cm-300dpi.png`;
  const art = new Map();
  for (const p of placed) {
    const w = p.wCm * cm, h = p.hCm * cm;
    art.set(p, p.rot === 90 ? await renderItemAt(p, Math.round(h), Math.round(w)) : await renderItemAt(p, Math.round(w), Math.round(h)));
  }
  const btn = $("btnNest");
  if (btn) { btn.dataset.idle = btn.textContent; btn.disabled = true; }
  const blob = await streamFilmPng(pxW, pxH, dpi, (y0, hh, g) => {
    for (const p of placed) {
      const x = (p.x + MARGIN) * cm, y = (p.y + MARGIN) * cm - y0, w = p.wCm * cm, h = p.hCm * cm;
      if (y + h < 0 || y > hh) continue;
      const a = art.get(p);
      if (p.rot === 90) {
        g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 2);
        g.drawImage(a, -h / 2, -w / 2, h, w); g.restore();
      } else {
        g.drawImage(a, x, y, w, h);
      }
      if (cutLines) {
        g.save();
        g.strokeStyle = "rgba(120,120,120,.85)";
        g.lineWidth = Math.max(1, cm * 0.03);
        const off = cm * 0.2, arm = Math.min(w, h) * 0.12;
        const ex0 = x - off, ey0 = y - off, ex1 = x + w + off, ey1 = y + h + off;
        for (const [cx, cy, dx, dy] of [[ex0, ey0, 1, 1], [ex1, ey0, -1, 1], [ex0, ey1, 1, -1], [ex1, ey1, -1, -1]]) {
          g.beginPath();
          g.moveTo(cx + dx * arm, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + dy * arm);
          g.stroke();
        }
        g.restore();
      }
    }
  }, (pct) => { if (btn) btn.textContent = `بنجهّز الفيلم ٥٨ سم ٣٠٠ DPI… ${Math.round(pct * 100)}%`; });
  if (btn) { btn.disabled = false; btn.textContent = btn.dataset.idle || "رتّب الفيلم ونزّل الملف"; }
  saveBlob(blob, name);
  const mb = (blob.size / 1048576).toFixed(1);
  const out = $("nestOut");
  if (out) {
    const line = document.createElement("p");
    line.className = "ok";
    line.style.marginTop = "10px";
    line.innerHTML = `نزل ملف واحد: عرض <b class="num">58</b> سم × طول <b class="num">${usedCm.toFixed(1)}</b> سم — <b class="num">${dpi}</b> DPI، خلفية شفافة، حجمه <b class="num">${mb}</b> ميجا. الملف ده هو اللي يروح للطابعة زي ما هو.`;
    out.appendChild(line);
  }
  toast("الملف نزل — صورة واحدة بالطول الكامل", 3000);
}

async function downloadLastDesign() {
  const it = S.film[S.film.length - 1];
  if (!it) return;
  const [wPx, hPx] = neededPx(it.wCm, it.hCm, 300);
  const art = await renderItemAt(it, wPx, hPx);
  const c = cv(wPx, hPx);
  ctx2(c).drawImage(art, 0, 0);
  c.toBlob(b => savePng(b, `design-${it.wCm}x${it.hCm}cm-300dpi.png`, 300), "image/png");
}

/* ================= film manager ================= */
/* a section of its own: the operator collects ready artwork here without
   walking the cut/vector/mockup steps at all */
const MNG_DEFAULT_W = 24;

function mngGap() { return Math.max(0, parseFloat($("mngGap").value) || 0); }
function mngRot() { return $("mngRot").value === "1"; }

function openManage() {
  for (const cid of STEP_ORDER) { const c = $(cid); if (c) c.classList.add("collapsed"); }
  $("c-manage").classList.remove("hidden");
  renderManage();
  previewSoon();
  $("c-manage").scrollIntoView({ behavior: "smooth", block: "start" });
}

function filmThumbFor(canvas) {
  /* a list thumbnail: 72 px is plenty, and every pixel here is a data URL that
     lives in the page for every design in the film */
  const W = 72, H = Math.max(16, Math.round(W * canvas.height / canvas.width));
  const t = cv(W, H), g = ctx2(t);
  g.imageSmoothingQuality = "high";
  g.drawImage(canvas, 0, 0, W, H);
  return t.toDataURL("image/png");
}

/* the hoodie size table, editable right here in the film manager */
function renderDsz() {
  const box = $("dszTable");
  if (!box) return;
  const cell = (s, p, i) => `<input type="number" data-dsz="${s}" data-p="${p}" data-i="${i}" value="${DSZ[s][p][i]}" min="2" max="${PRESS_MAX}" step="0.5">`;
  box.innerHTML = `
    <div class="dsz-row dsz-head"><span>المقاس</span><span>صدر</span><span>ضهر</span></div>
    ${SIZE_ORDER.map(s => `
      <div class="dsz-row">
        <b>${sizeLabel(s)}</b>
        <span class="mng-size">${cell(s, "front", 0)}<i>×</i>${cell(s, "front", 1)}</span>
        <span class="mng-size">${cell(s, "back", 0)}<i>×</i>${cell(s, "back", 1)}</span>
      </div>`).join("")}
    <button class="ghost small" id="dszReset" style="margin-top:8px">رجّع الأرقام الافتراضية</button>`;
  box.querySelectorAll("[data-dsz]").forEach(inp => {
    inp.onchange = () => {
      const s = inp.dataset.dsz, pl = inp.dataset.p, i = +inp.dataset.i;
      const v = Math.max(2, Math.min(PRESS_MAX, +inp.value || DSZ[s][pl][i]));
      DSZ[s][pl][i] = +v.toFixed(1);
      saveDsz();
      /* every design standing on this size follows the new number;
         a design sized by hand or by its own real size is left alone */
      for (const it of S.film) {
        if (it.sizing === "hoodie" && it.sizeName === s && it.place === pl) applySizing(it, "hoodie");
      }
      refreshFilmViews();
      toast(`مقاس ${sizeLabel(s)} ${PLACE_LABEL[pl]} بقى ${DSZ[s][pl][0]} × ${DSZ[s][pl][1]} سم`);
    };
  });
  const rst = $("dszReset");
  if (rst) rst.onclick = () => {
    DSZ = JSON.parse(JSON.stringify(DSZ_DEFAULT));
    saveDsz();
    for (const it of S.film) if (it.sizing === "hoodie") applySizing(it, "hoodie");
    refreshFilmViews();
    toast("رجعت أرقام المقاسات الافتراضية");
  };
}

/* the price of one metre of printed 58 cm film, kept between sessions */
function filmPrice() {
  try { return Math.max(0, +(localStorage.getItem("dtf_price_m") || 0)); } catch (e) { return 0; }
}

function renderManage() {
  const list = $("mngList"), stats = $("mngStats");
  renderDsz();
  const n = S.film.length;
  const gap = mngGap(), rot = mngRot();
  let usedCm = 0, placed = null;
  const pieces = totalCopies();
  if (n) {
    const res = nestAll(filmCopies(), gap, rot);
    if (res) { placed = res.placed; usedCm = res.used + 2 * MARGIN; }
  }
  const area = placed ? placed.reduce((a, p) => a + p.wCm * p.hCm, 0) : 0;
  const waste = usedCm ? 1 - area / (FILM_W * usedCm) : 0;
  /* the film is priced by the metre: the operator types what a metre of printed
     film costs and the summary shows the cost of this film and per design */
  const price = filmPrice();
  const cost = price && usedCm ? (usedCm / 100) * price : 0;
  const perDesign = cost && n ? cost / n : 0;
  stats.innerHTML = `
    <div class="stat"><b>${n}</b><span>${n === 1 ? "تصميم" : "تصاميم"}${pieces > n ? ` · ${pieces} نسخة` : ""}</span></div>
    <div class="stat"><b>${FILM_W} سم</b><span>عرض الفيلم</span></div>
    <div class="stat"><b>${usedCm ? usedCm.toFixed(1) + " سم" : "—"}</b><span>طول الفيلم المستخدم</span></div>
    <div class="stat"><b>${usedCm ? '<span class="num">' + (waste * 100).toFixed(0) + "</span>%" : "—"}</b><span>الهدر</span></div>
    <div class="stat"><b>${cost ? Math.round(cost) + " ج" : "—"}</b><span>تكلفة الفيلم التقريبية</span></div>
    ${n > 1 ? `<div class="stat"><b>${perDesign ? perDesign.toFixed(1) + " ج" : "—"}</b><span>نصيب التصميم</span></div>` : ""}
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;grid-column:1/-1">
      <label for="priceM" style="font-weight:700">سعر المتر (ج)</label>
      <input id="priceM" type="number" inputmode="decimal" min="0" step="1" style="width:110px;padding:8px;border-radius:10px;border:1px solid var(--line2)" value="${price || ""}" placeholder="مثال 150">
      <span class="hint" id="priceNote">${price ? (usedCm ? "الطول " + (usedCm / 100).toFixed(2) + " م × " + price + " ج" : "") : "حدّد سعر المتر لحساب التكلفة"}</span>
    </div>`;
  const pi = $("priceM");
  if (pi) pi.onchange = () => {
    const v = Math.max(0, +pi.value || 0);
    try { localStorage.setItem("dtf_price_m", String(v)); } catch (e) {}
    renderManage();
    previewSoon();
  };
  renderPreflight(placed, usedCm, waste);

  if (!n) {
    list.innerHTML = `<p class="hint">الفيلم فاضي. اضغط «أضف تصميم جاهز من الجهاز» وتقدر تضيف أكتر من صورة مرة واحدة.</p>`;
    $("mngHint").textContent = "";
    return;
  }
  list.innerHTML = S.film.map((it, i) => {
    const real = itemRealCm(it), sz = it.sizing || "manual";
    const hsz = sz === "hoodie"
      ? `<select class="hsz" data-hsz="${it.id}">${SIZE_ORDER.map(s => `<option value="${s}"${s === it.sizeName ? " selected" : ""}>${sizeLabel(s)}</option>`).join("")}</select>`
      : "";
    const notes = [];
    if (sz === "real" && real) notes.push(it.realCm
      ? `حقيقي من مقاس صفحة الـPDF: ${real[0]} × ${real[1]} سم`
      : `حقيقي من ${it.pxW} × ${it.pxH} بكسل على <span data-num>300 DPI</span>`);
    if (sz === "hoodie") notes.push(`من جدول مقاس ${sizeLabel(it.sizeName)} — عمود ${PLACE_LABEL[it.place]}`);
    if (it.cutNote) notes.push(it.cutNote);
    return `
    <div class="mng-item" data-id="${it.id}">
      <div class="thumb"><img src="${it.thumb}" alt=""></div>
      <div class="mng-meta">
        <b>${i + 1}. عرض <span class="num">${it.wCm}</span> × طول <span class="num">${it.hCm}</span> سم</b>
        <span>${PLACE_LABEL[it.place]} · ${SIZING_LABEL[sz]}${sz === "hoodie" ? " " + sizeLabel(it.sizeName) : ""} · ${it.kind === "vector" ? "فيكتور" : "صورة"}</span>
      </div>
      <div class="mng-ctl">
        <div class="mng-r">
          <button data-up="${it.id}" title="قدّم">▲</button>
          <button data-down="${it.id}" title="أخّر">▼</button>
          <select class="mode" data-mode="${it.id}">${["real", "hoodie", "manual"].map(m => `<option value="${m}"${m === sz ? " selected" : ""}>${SIZING_LABEL[m]}</option>`).join("")}</select>
          <button class="del" data-del="${it.id}" title="احذف">✕</button>
        </div>
        <div class="mng-r">
          <select class="plc" data-place="${it.id}" title="مكان التصميم" style="width:66px;flex:0 0 auto;font-size:12.5px;padding:6px 4px">${["front", "back"].map(p => `<option value="${p}"${p === it.place ? " selected" : ""}>${PLACE_LABEL[p]}</option>`).join("")}</select>
          ${hsz}
          <span class="mng-size"><input type="number" data-w="${it.id}" value="${it.wCm}" min="2" max="${PRESS_MAX}" step="0.5"><i>×</i><input type="number" data-h="${it.id}" value="${it.hCm}" min="2" max="${PRESS_MAX}" step="0.5"></span>
          <span class="mng-cm">سم</span>
        </div>
        ${itemBlocked(it) && it.clientSrc ? `<div class="mng-r"><button class="ghost small" data-fix="${it.id}">صحّح القص</button></div>` : ""}
        <div class="mng-r">
          <span class="mng-cm">عدد النسخ</span>
          <input type="number" data-copies="${it.id}" value="${copiesOf(it)}" min="1" max="${MAX_COPIES}" step="1" style="width:58px;text-align:center;direction:ltr;font-size:13px;padding:6px 4px">
          <span class="mng-cm">نسخة</span>
        </div>
        ${notes.length ? `<div class="mng-note">${notes.join(" — ")}</div>` : ""}
      </div>
    </div>`;}).join("");
  $("mngHint").innerHTML = placed
    ? `الطول المستخدم ${usedCm.toFixed(1)} سم من عرض ${FILM_W} سم، والهدر ${(waste * 100).toFixed(0)}%. الملف هينزل ٣٠٠ DPI.`
    : `<span style="color:#8b2a20">في تصميم أكبر من عرض الفيلم (${FILM_W} سم) — صغّره أو شيله.</span>`;

  const find = (id) => S.film.find(x => x.id === id);
  list.querySelectorAll("[data-fix]").forEach(b => b.onclick = () => startFixCut(b.dataset.fix));
  list.querySelectorAll("[data-up]").forEach(b => b.onclick = () => moveItem(b.dataset.up, -1));
  list.querySelectorAll("[data-down]").forEach(b => b.onclick = () => moveItem(b.dataset.down, +1));
  list.querySelectorAll("[data-del]").forEach(b => b.onclick = () => removeFilmItem(b.dataset.del));
  list.querySelectorAll("[data-mode]").forEach(sel => sel.onchange = () => {
    const it = find(sel.dataset.mode);
    if (!it) return;
    applySizing(it, sel.value);
    refreshFilmViews();
    if (sel.value === "hoodie") toast(`اتظبط على مقاس ${sizeLabel(it.sizeName)} ${PLACE_LABEL[it.place]}: ${it.wCm} × ${it.hCm} سم`);
  });
  list.querySelectorAll("[data-copies]").forEach(inp => inp.onchange = () => {
    const it = find(inp.dataset.copies);
    if (!it) return;
    it.copies = Math.max(1, Math.min(MAX_COPIES, Math.round(+inp.value || 1)));
    refreshFilmViews();
  });
  list.querySelectorAll("[data-place]").forEach(sel => sel.onchange = () => {
    const it = find(sel.dataset.place);
    if (!it) return;
    it.place = sel.value;
    /* the hoodie size comes from that placement's column in the table */
    if (it.sizing === "hoodie") applySizing(it, "hoodie");
    refreshFilmViews();
  });
  list.querySelectorAll("[data-hsz]").forEach(sel => sel.onchange = () => {
    const it = find(sel.dataset.hsz);
    if (!it) return;
    it.sizeName = sel.value;
    applySizing(it, "hoodie");
    refreshFilmViews();
  });
  const editCm = (input, which) => {
    input.onchange = () => {
      const it = find(input.dataset.w || input.dataset.h);
      if (!it) return;
      it.sizing = "manual"; it.cutNote = "";
      const asp = it.wCm / it.hCm;
      const v = Math.max(2, Math.min(PRESS_MAX, +input.value || it.wCm));
      if (which === "w") { it.wCm = +v.toFixed(1); it.hCm = +(v / asp).toFixed(1); }
      else { it.hCm = +v.toFixed(1); it.wCm = +(v * asp).toFixed(1); }
      refreshFilmViews();
    };
  };
  list.querySelectorAll("[data-w]").forEach(i => editCm(i, "w"));
  list.querySelectorAll("[data-h]").forEach(i => editCm(i, "h"));
}

/* what a print operator checks before sending the film: every piece at 300 DPI,
   nothing bigger than its print area, and a length that fits the roll */
/* the share of the cut that is still opaque. a client photo whose four dots sit
   off the garment comes back as one solid rectangle: nothing was recognised as
   background, so the whole block would print. this is the guard for that. */
/* the colours of the client photo outside the crop: a cut that is full of them
   means the fabric/background was never taken out, even when the cut is not
   fully opaque (a patterned garment is the usual case) */
const PHOTO_SHARE_MAX = 0.08;
function photoPalette(img, q) {
  const W = img.width, H = img.height;
  const d = ctx2(img).getImageData(0, 0, W, H).data;
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
  const y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
  const bins = new Map();
  const step = Math.max(1, Math.round(Math.min(W, H) / 300));
  let sampled = 0;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
      const p = (y * W + x) * 4;
      const key = ((d[p] >> 4) << 8) | ((d[p + 1] >> 4) << 4) | (d[p + 2] >> 4);
      const b = bins.get(key) || [0, 0, 0, 0];
      b[0] += d[p]; b[1] += d[p + 1]; b[2] += d[p + 2]; b[3]++;
      bins.set(key, b);
      sampled++;
    }
  }
  const out = [];
  for (const b of bins.values()) {
    if (b[3] / Math.max(1, sampled) >= 0.005) out.push([Math.round(b[0] / b[3]), Math.round(b[1] / b[3]), Math.round(b[2] / b[3]), b[3]]);
  }
  out.sort((a, b) => b[3] - a[3]);
  return out.slice(0, 12).map((c) => [c[0], c[1], c[2]]);
}
function cutPhotoShare(canvas, pal, garment) {
  if (!canvas || !pal || !pal.length) return null;
  const w = canvas.width, h = canvas.height;
  if (!w || !h) return null;
  const d = dataOf(canvas);
  const area = w * h;
  const hit = new Int32Array(area).fill(-1);
  const hits = new Array(pal.length).fill(0);
  let photo = 0;
  for (let i = 0; i < area; i++) {
    const p = i * 4;
    if (d[p + 3] < 40) continue;
    for (let k = 0; k < pal.length; k++) {
      const c = pal[k];
      if (Math.abs(d[p] - c[0]) + Math.abs(d[p + 1] - c[1]) + Math.abs(d[p + 2] - c[2]) <= 45) { hit[i] = k; hits[k]++; photo++; break; }
    }
  }
  if (!photo) return 0;
  /* the biggest solid block of each colour: fabric, shadow and leftover
     background arrive as one large region, the design's own ink does not */
  const block = new Array(pal.length).fill(0);
  const seen = new Uint8Array(area);
  const stack = new Int32Array(area);
  for (let i = 0; i < area; i++) {
    const k = hit[i];
    if (k < 0 || seen[i]) continue;
    let sp = 0, size = 0;
    stack[sp++] = i; seen[i] = 1;
    while (sp) {
      const j = stack[--sp]; size++;
      const x = j % w, y = (j - x) / w;
      if (x > 0 && hit[j - 1] === k && !seen[j - 1]) { seen[j - 1] = 1; stack[sp++] = j - 1; }
      if (x < w - 1 && hit[j + 1] === k && !seen[j + 1]) { seen[j + 1] = 1; stack[sp++] = j + 1; }
      if (y > 0 && hit[j - w] === k && !seen[j - w]) { seen[j - w] = 1; stack[sp++] = j - w; }
      if (y < h - 1 && hit[j + w] === k && !seen[j + w]) { seen[j + w] = 1; stack[sp++] = j + w; }
    }
    if (size > block[k]) block[k] = size;
  }
  /* a colour is the design's own when it covers a real part of the cut, it is
     far from the fabric colour around the design, and it never arrives as one
     solid block. such a colour stops counting as background, otherwise a white
     design photographed on a white background can never pass however well the
     cut is cleaned. fabric and background leftovers stay close to the fabric
     colour or come in solid blocks, so they keep counting. */
  let count = 0;
  for (let k = 0; k < pal.length; k++) {
    if (!hits[k]) continue;
    const c = pal[k];
    const far = garment ? Math.abs(c[0] - garment[0]) + Math.abs(c[1] - garment[1]) + Math.abs(c[2] - garment[2]) > 120 : false;
    const ink = hits[k] / area >= 0.01 && far && block[k] / area < 0.05;
    if (!ink) count += hits[k];
  }
  return count / area;
}

/* the two signals that stop a print, shared by the review panel and the film
   list so the "fix the cut" button can never disagree with the red row */
function itemBlocked(it) {
  if (!it) return false;
  if (it.cutOpaque != null && it.cutOpaque >= 0.95) return true;
  if (it.photoShare != null && it.photoShare >= PHOTO_SHARE_MAX) return true;
  return false;
}

function cutOpaqueShare(it) {
  if (!it || it.kind === "vector" || !it.raster) return null;
  const w = it.raster.width, h = it.raster.height;
  if (!w || !h) return null;
  return countAlpha(it.raster) / (w * h);
}

function renderPreflight(placed, usedCm, waste) {
  const box = $("mngPreflight");
  if (!box) return;
  if (!S.film.length) { box.innerHTML = ""; return; }
  const rows = [];
  const pieces = totalCopies();
  rows.push({ k: "ok", t: `عرض الفيلم <b class="num">${FILM_W}</b> سم — <b class="num">${pieces}</b> قطعة${pieces > S.film.length ? ` من <b class="num">${S.film.length}</b> تصميم` : ""}` });
  let bad = 0, warn = 0;
  S.film.forEach((it, i) => {
    const area = areaFor(it);
    const over = area && (it.wCm > area[0] + 0.05 || it.hCm > area[1] + 0.05);
    if (it.kind === "vector") {
      rows.push({ k: over ? "warn" : "ok", t: `<b>${i + 1}. فيكتور</b> — عرض <span class="num">${it.wCm}</span> × طول <span class="num">${it.hCm}</span> سم، مفيش فقد دقة${over ? `، بس أكبر من مساحة ${sizeLabel(it.sizeName)} ${PLACE_LABEL[it.place]} (عرض <span class="num">${area[0]}</span> × طول <span class="num">${area[1]}</span> سم)` : ""}` });
      if (over) warn++;
      return;
    }
    const dpi = Math.round((it.pxW || 0) / (it.wCm / 2.54));
    const nat = it.nativeDpi || 0;
    const kFile = dpi >= 300 ? "ok" : dpi >= 240 ? "warn" : "bad";
    const k = nat && nat < 240 ? "bad" : nat && nat < 300 ? "warn" : kFile;
    if (k === "bad") bad++; else if (k === "warn") warn++;
    rows.push({
      k: over && k === "ok" ? "warn" : k,
      t: `<b>${i + 1}. صورة</b> — عرض <span class="num">${it.wCm}</span> × طول <span class="num">${it.hCm}</span> سم، <span class="num">${dpi || "?"}</span> DPI ملف${nat ? ` / <span class="num">${nat}</span> DPI تفاصيل` : ""}${nat && nat < 240 ? " (الأصل أقل من ٢٤٠ — الرفع بيحسّن الحواف بس مش بيخلق تفاصيل)" : k === "ok" ? " ✓" : k === "warn" ? " (أقل من ٣٠٠ — مقبول للحدود)" : " (منخفض — هتطلع ناعمة)"}${over ? ` — أكبر من مساحة ${sizeLabel(it.sizeName)} ${PLACE_LABEL[it.place]}` : ""}`,
    });
    const badCut = itemBlocked(it);
    if (badCut) {
      const bits = [];
      if (it.cutOpaque != null) bits.push(`<span class="num">${Math.round(it.cutOpaque * 100)}%</span> من القص معتم`);
      if (it.photoShare != null) bits.push(`<span class="num">${Math.round(it.photoShare * 100)}%</span> منه ألوان من صورة العميل نفسها (قماش أو خلفية)`);
      rows.push({ k: "bad", t: `<b>${i + 1}. صورة</b> — <b>القص مش لاقي حواف التصميم</b>: ${bits.join(" و")}. النقط الأربع غالباً برّه القماش أو الخلفية مش متشالة — ظبط النقط أو ارفع صورة أوضح. السطر ده مانع للطباعة.` });
      bad++;
    }
  });
  if (!placed) { rows.push({ k: "bad", t: `في تصميم أكبر من عرض الفيلم (<span class="num">${FILM_W}</span> سم) — صغّره أو شيله` }); bad++; }
  if (placed) rows.push({ k: waste > 0.45 ? "warn" : "ok", t: `طول الفيلم <span class="num">${usedCm.toFixed(1)}</span> سم — الهدر <span class="num">${(waste * 100).toFixed(0)}</span>%` });
  const icon = { ok: "✓", warn: "!", bad: "✕" };
  const verdict = bad ? "فيه حاجة لازم تتظبط قبل الطباعة" : warn ? "جاهز، بس راجع التحذيرات" : "جاهز للطباعة";
  box.innerHTML = `<div class="pf">
    <div class="pf-h">مراجعة قبل الطباعة <span style="margin-inline-start:auto;font-weight:700;color:${bad ? "var(--red)" : warn ? "#8b5a20" : "var(--teal)"}">${verdict}</span></div>
    ${rows.map(r => `<div class="pf-row ${r.k}"><span class="ic">${icon[r.k]}</span><span>${r.t}</span></div>`).join("")}
  </div>`;
}

/* the whole film, laid out, before anything is exported */
let previewToken = 0;
let previewTimer = 0;
function previewSoon() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderFilmPreview, 220);
}
async function renderFilmPreview() {
  const box = $("mngPreview");
  if (!box) return;
  if (!S.film.length) { box.innerHTML = ""; return; }
  const res = nestAll(filmCopies(), mngGap(), mngRot());
  if (!res) {
    box.innerHTML = `<p class="hint" style="color:#8b2a20">مش قادر يرتّب الفيلم — في تصميم أكبر من عرض الفيلم (${FILM_W} سم).</p>`;
    return;
  }
  const usedCm = res.used + 2 * MARGIN;
  const token = ++previewToken;
  /* a small render of the same sheet the export writes */
  const c = await drawSheet(res.placed, usedCm, 42, PREVIEW_BG, false);
  if (token !== previewToken) return;
  const url = c.toDataURL("image/jpeg", 0.86);
  box.innerHTML = `<div class="film-preview"><img src="${url}" alt="معاينة الفيلم قبل التصدير"></div>
    <p class="hint">ده شكل الفيلم قبل التصدير: <b>${FILM_W} × ${usedCm.toFixed(1)} سم</b> — ${res.placed.length} قطعة (${S.film.length} تصميم). الملف النهائي هينزل بنفس الترتيب ده ٣٠٠ DPI.</p>`;
}

function moveItem(id, dir) {
  const i = S.film.findIndex(x => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= S.film.length) return;
  const t = S.film[i]; S.film[i] = S.film[j]; S.film[j] = t;
  refreshFilmViews();
}

function refreshFilmViews() {
  S.sheet = null;
  previewSoon();
  renderFilm();
  renderManage();
  updateFilmCount();
  saveSoon();
}

/* the app bar always says how many designs are waiting in the film */
function updateFilmCount() {
  const b = $("mngCount");
  if (!b) return;
  const n = S.film.length;
  b.textContent = n;
  b.classList.toggle("hidden", !n);
  const note = $("filmSave");
  if (note) note.classList.toggle("hidden", !(n || S.cut));
}

/* removing a design is one tap, so it comes back the same way */
function removeFilmItem(id) {
  const i = S.film.findIndex(x => x.id === id);
  if (i < 0) return;
  const it = S.film.splice(i, 1)[0];
  refreshFilmViews();
  toastAction(`التصميم ${i + 1} اتشال من الفيلم`, "رجّع", () => {
    S.film.splice(Math.min(i, S.film.length), 0, it);
    refreshFilmViews();
    toast("رجع التصميم");
  });
}

/* a toast that carries one action — used for undo */
function toastAction(msg, label, fn, ms) {
  let t = $("__toastAct");
  if (!t) {
    t = document.createElement("div");
    t.id = "__toastAct";
    t.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:96px;display:flex;gap:10px;align-items:center;background:#17161a;color:#fff;padding:10px 12px 10px 16px;border-radius:14px;font-size:13px;font-weight:700;z-index:99;max-width:92vw;box-shadow:0 18px 40px -20px rgba(0,0,0,.8)";
    document.body.appendChild(t);
  }
  t.innerHTML = "";
  const sp = document.createElement("span");
  sp.textContent = msg;
  sp.style.cssText = "min-width:0;line-height:1.5";
  const b = document.createElement("button");
  b.textContent = label;
  b.style.cssText = "width:auto;min-height:38px;padding:0 14px;border-radius:10px;background:#fff;color:#14120e;font-size:13px;font-weight:800;flex:0 0 auto";
  b.onclick = () => { t.remove(); fn(); };
  t.appendChild(sp);
  t.appendChild(b);
  clearTimeout(t.__t);
  t.__t = setTimeout(() => t.remove(), ms || 7000);
}

async function addReadyFiles(files) {
  const arr = [...files].filter(Boolean);
  if (!arr.length) return;
  const area = curArea();
  for (const f of arr) {
    const url = URL.createObjectURL(f);
    try {
      const im = await loadImg(url);
      let c = cv(im.width, im.height);
      ctx2(c).drawImage(im, 0, 0);
      const t = trimCanvas(c);
      c = t.canvas;
      const it = {
        id: "d" + Date.now() + Math.round(Math.random() * 999),
        kind: "raster", svg: null, raster: c,
        wCm: Math.min(MNG_DEFAULT_W, area.w, PRESS_MAX), hCm: 0,
        sizeName: S.size, place: S.place, copies: 1,
        pxW: c.width, pxH: c.height, realCm: null,
        thumb: filmThumbFor(c),
      };
      it.hCm = it.wCm / (c.width / c.height);
      /* the artwork's own size decides, unless nothing is known about it */
      applySizing(it, defaultSizingFor(it));
      S.film.push(it);
    } catch (e) { toast("صورة مش مقروءة، جرّب غيرها"); }
    URL.revokeObjectURL(url);
  }
  refreshFilmViews();
  toast(`اتضاف ${arr.length} تصميم للفيلم — الإجمالي ${S.film.length}`);
}

async function manageExport() {
  if (!S.film.length) { toast("الفيلم فاضي"); return; }
  $("gap").value = String(mngGap());
  $("rot").value = mngRot() ? "1" : "0";
  $("btnNest").innerHTML = `<span class="spinner"></span>بيرتّب…`;
  await doNest();
  $("btnNest").textContent = "رتّب من جديد";
  if (!S.sheet) return;
  await exportSheet();
}

function bindManage() {
  $("btnManage").onclick = () => {
    const box = $("c-manage");
    if (box.classList.contains("hidden")) openManage();
    else { box.classList.add("hidden"); if (S.activeStep) setActiveStep(S.activeStep); window.scrollTo({ top: 0, behavior: "smooth" }); }
  };
  $("mngAdd").onclick = () => $("mngFile").click();
  $("mngFile").onchange = async (e) => {
    const files = [...e.target.files];
    const pdfs = files.filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    const imgs = files.filter(f => !pdfs.includes(f));
    if (imgs.length) await addReadyFiles(imgs);
    for (const p of pdfs) await importPdf(p);
    e.target.value = "";
  };
  $("mngPdfBtn").onclick = () => $("mngPdf").click();
  $("mngPdf").onchange = async (e) => {
    const f = e.target.files[0];
    if (f) await importPdf(f);
    e.target.value = "";
  };
  $("mngPdfOut").onclick = heavy(exportPdf);
  /* gap and rotation change the layout, so the preview has to redraw with them */
  $("mngGap").onchange = () => { $("gap").value = String(mngGap()); renderManage(); previewSoon(); };
  $("mngRot").onchange = () => { $("rot").value = mngRot() ? "1" : "0"; renderManage(); previewSoon(); };
  $("mngNest").onclick = heavy(manageExport);
  $("mngClear").onclick = () => {
    if (!S.film.length) { toast("الفيلم فاضي أصلًا"); return; }
    if (!confirm(`هيتم مسح ${S.film.length} تصميم من الفيلم. تكمل؟`)) return;
    S.film = [];
    S.sheet = null;
    refreshFilmViews();
    toast("الفيلم اتمسح");
  };
}

/* ================= PDF in / out ================= */
/* a print shop gets artwork as PDF. Reading one here means pulling the placed
   image out of the page at its real size; writing one means a page that is
   exactly the film, with the 300 DPI sheet inside it. */
const CM2PT = 72 / 2.54;               // 28.3465 pt per cm

function pdfLatin1(bytes) {
  let s = "";
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return s;
}

/* find every image XObject in the file: /Width /Height and the stream bytes */
function pdfImages(bytes) {
  const txt = pdfLatin1(bytes);
  const out = [];
  const re = /\/Subtype\s*\/Image[\s\S]{0,600}?stream\r?\n/g;
  let m;
  while ((m = re.exec(txt))) {
    const head = txt.slice(Math.max(0, m.index - 400), m.index + 600);
    const wm = head.match(/\/Width\s+(\d+)/);
    const hm = head.match(/\/Height\s+(\d+)/);
    const filt = /\/DCTDecode/.test(head) ? "jpeg" : (/\/FlateDecode/.test(head) ? "flate" : "raw");
    const start = m.index + m[0].length;
    const end = txt.indexOf("endstream", start);
    if (end < 0) continue;
    out.push({
      w: wm ? +wm[1] : 0,
      h: hm ? +hm[1] : 0,
      filter: filt,
      bpc: (head.match(/\/BitsPerComponent\s+(\d+)/) || [])[1] || "8",
      cs: (/\/DeviceRGB/.test(head) ? "rgb" : /\/DeviceGray/.test(head) ? "gray" : /\/DeviceCMYK/.test(head) ? "cmyk" : "rgb"),
      start, end,
      area: (wm ? +wm[1] : 0) * (hm ? +hm[1] : 0),
    });
  }
  return out;
}

function pdfPageInfo(txt) {
  const boxes = [...txt.matchAll(/\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*\]/g)]
    .map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4] }));
  const pages = (txt.match(/\/Type\s*\/Page[^s]/g) || []).length;
  const first = boxes[0];
  return {
    pages: Math.max(pages, boxes.length, 1),
    wPt: first ? Math.abs(first.x1 - first.x0) : 0,
    hPt: first ? Math.abs(first.y1 - first.y0) : 0,
    boxes: boxes.length,
  };
}

async function inflateBytes(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("المتصفح مش بيدعم فك ضغط الـPDF");
  const ds = new DecompressionStream("deflate");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function pdfImageToCanvas(bytes, img) {
  const raw = bytes.subarray(img.start, img.end);
  if (img.filter === "jpeg") {
    const url = URL.createObjectURL(new Blob([raw], { type: "image/jpeg" }));
    const im = await loadImg(url);
    URL.revokeObjectURL(url);
    const c = cv(im.width, im.height);
    ctx2(c).drawImage(im, 0, 0);
    return c;
  }
  const data = img.filter === "flate" ? await inflateBytes(raw) : raw;
  const ch = img.cs === "cmyk" ? 4 : img.cs === "gray" ? 1 : 3;
  const c = cv(img.w, img.h), g = ctx2(c);
  const id = g.createImageData(img.w, img.h);
  for (let i = 0, p = 0; i < img.w * img.h; i++, p += ch) {
    let r, gg, b;
    if (ch === 1) { r = gg = b = data[p]; }
    else if (ch === 4) {
      const k = 1 - data[p + 3] / 255;
      r = (1 - data[p] / 255) * (1 - k) * 255; gg = (1 - data[p + 1] / 255) * (1 - k) * 255; b = (1 - data[p + 2] / 255) * (1 - k) * 255;
    } else { r = data[p]; gg = data[p + 1]; b = data[p + 2]; }
    id.data[i * 4] = r; id.data[i * 4 + 1] = gg; id.data[i * 4 + 2] = b; id.data[i * 4 + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  return c;
}

/* the imported artwork takes the page's real size, so 300 DPI is the page size */
function pdfCmForPage(info, canvas) {
  let wCm = info.wPt ? info.wPt / CM2PT : 0;
  let hCm = info.hPt ? info.hPt / CM2PT : 0;
  if (!wCm || !hCm) {
    wCm = MNG_DEFAULT_W; hCm = wCm * canvas.height / canvas.width;
  }
  const cap = Math.min(FILM_W, PRESS_MAX);
  if (wCm > cap) { hCm = hCm * cap / wCm; wCm = cap; }
  if (hCm > PRESS_MAX) { wCm = wCm * PRESS_MAX / hCm; hCm = PRESS_MAX; }
  return [+wCm.toFixed(1), +hCm.toFixed(1)];
}

async function importPdf(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const txt = pdfLatin1(bytes);
  const info = pdfPageInfo(txt);
  const imgs = pdfImages(bytes).filter(i => i.w > 40 && i.h > 40);
  if (!imgs.length) {
    toast("الـPDF ده مش فيه صورة قابلة للسحب (يمكن فيكتور أو محمي) — اطلب من العميل PNG أو JPG", 6000);
    return;
  }
  imgs.sort((x, y) => y.area - x.area);
  if (imgs.length > 1) {
    const pick = await choosePdfImage(imgs);
    if (!pick) return;
    await addPdfImage(bytes, pick, info);
    return;
  }
  await addPdfImage(bytes, imgs[0], info);
}

function choosePdfImage(imgs) {
  return new Promise(resolve => {
    const box = $("pdfPick");
    box.classList.remove("hidden");
    box.innerHTML = `<p class="hint">الـPDF فيه ${imgs.length} صور — اختار الصورة/الصفحة اللي فيها التصميم:</p>
      <div class="row">${imgs.slice(0, 12).map((im, i) => `<button class="ghost small" data-pick="${i}">صورة ${i + 1} — ${im.w}×${im.h}</button>`).join("")}</div>`;
    box.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => {
      box.classList.add("hidden");
      resolve(imgs[+b.dataset.pick]);
    });
  });
}

async function addPdfImage(bytes, img, info) {
  try {
    const c = await pdfImageToCanvas(bytes, img);
    const t = trimCanvas(c);
    const [wCm, hCm] = pdfCmForPage(info, t.canvas);
    S.film.push({
      id: "d" + Date.now() + Math.round(Math.random() * 999),
      kind: "raster", svg: null, raster: t.canvas,
      wCm, hCm, sizeName: S.size, place: S.place, copies: 1,
      pxW: t.canvas.width, pxH: t.canvas.height, realCm: [wCm, hCm],
      sizing: "real",
      thumb: filmThumbFor(t.canvas),
    });
    refreshFilmViews();
    toast(`الـPDF اتحوّل تصميم ${wCm} × ${hCm} سم (مقاس الصفحة ${info.wPt ? (info.wPt / CM2PT).toFixed(1) : "?"} × ${info.hPt ? (info.hPt / CM2PT).toFixed(1) : "?"} سم)`);
  } catch (e) {
    toast("مش عارف أقرا الصورة اللي جوه الـPDF: " + (e.message || ""));
  }
}

/* ---- write a PDF that is exactly the film, at 300 DPI ---- */
function buildPdf(jpegBytes, imgW, imgH, wPt, hPt) {
  const enc = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let len = 0;
  const push = (u8) => { chunks.push(u8); len += u8.length; };
  const pushStr = (s) => push(enc.encode(s));
  const obj = (n, body) => {
    offsets[n] = len;
    pushStr(`${n} 0 obj\n${body}\nendobj\n`);
  };
  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt.toFixed(3)} ${hPt.toFixed(3)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = len;
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  push(jpegBytes);
  pushStr("\nendstream\nendobj\n");
  const content = `q\n${wPt.toFixed(3)} 0 0 ${hPt.toFixed(3)} 0 0 cm\n/Im0 Do\nQ\n`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}endstream`);
  const xref = len;
  let table = `xref\n0 6\n0000000000 65535 f \n`;
  for (let i = 1; i <= 5; i++) table += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pushStr(table);
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const total = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) { total.set(c, at); at += c.length; }
  return total;
}

/* ---- write a PDF that is exactly the film, transparent, 300 DPI ----
   the old writer turned the sheet into JPEG, and JPEG has no alpha channel,
   so every page arrived with a white background. this writer puts each design
   in the page as its own image with an SMask (real transparency), keeps the
   page the true size of the film, and draws the cut marks as vector lines. */
async function deflateBytes(u8) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate");
    const w = cs.writable.getWriter();
    w.write(u8);
    w.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch (e) { return null; }
}

function pdfImageParts(canvas) {
  const d = ctx2(canvas).getImageData(0, 0, canvas.width, canvas.height).data;
  const n = canvas.width * canvas.height;
  const rgb = new Uint8Array(n * 3), a = new Uint8Array(n);
  for (let i = 0, j = 0, k = 0; i < n; i++, j += 4, k += 3) {
    rgb[k] = d[j]; rgb[k + 1] = d[j + 1]; rgb[k + 2] = d[j + 2]; a[i] = d[j + 3];
  }
  return { rgb, a };
}

function buildPdfFilm(items, wPt, hPt, marks) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let len = 0;
  const push = (u8) => { chunks.push(u8); len += u8.length; };
  const pushStr = (s) => push(enc.encode(s));
  const obj = (n, body) => { offsets[n] = len; pushStr(n + " 0 obj\n" + body + "\nendobj\n"); };
  const L = ["q"];
  items.forEach((it, i) => {
    L.push(it.w.toFixed(3) + " 0 0 " + it.h.toFixed(3) + " " + it.x.toFixed(3) + " " + it.y.toFixed(3) + " cm");
    L.push("/Im" + i + " Do");
  });
  L.push("Q");
  if (marks.length) {
    L.push("q 0.35 w 0.47 0.47 0.47 RG");
    const off = 0.2 * CM2PT;
    for (const m of marks) {
      const arm = Math.min(m.w, m.h) * 0.12;
      const x0 = m.x - off, y0 = m.y - off, x1 = m.x + m.w + off, y1 = m.y + m.h + off;
      const seg = (cx, cy, dx, dy) => {
        L.push((cx + dx * arm).toFixed(3) + " " + cy.toFixed(3) + " m " + cx.toFixed(3) + " " + cy.toFixed(3) + " l " + cx.toFixed(3) + " " + (cy + dy * arm).toFixed(3) + " l S");
      };
      seg(x0, y0, 1, 1); seg(x1, y0, -1, 1); seg(x0, y1, 1, -1); seg(x1, y1, -1, -1);
    }
    L.push("Q");
  }
  const content = L.join("\n") + "\n";
  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = items.length, contentObj = 4 + 2 * n;
  const xobj = items.map((it, i) => "/Im" + i + " " + (4 + 2 * i) + " 0 R").join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + wPt.toFixed(3) + " " + hPt.toFixed(3) + "] /Resources << /XObject << " + xobj + " >> >> /Contents " + contentObj + " 0 R >>");
  items.forEach((it, i) => {
    const imgN = 4 + 2 * i, smN = 5 + 2 * i;
    offsets[imgN] = len;
    pushStr(imgN + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + it.pw + " /Height " + it.ph + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask " + smN + " 0 R /Length " + it.rgb.length + " >>\nstream\n");
    push(it.rgb);
    pushStr("\nendstream\nendobj\n");
    offsets[smN] = len;
    pushStr(smN + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + it.pw + " /Height " + it.ph + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length " + it.a.length + " >>\nstream\n");
    push(it.a);
    pushStr("\nendstream\nendobj\n");
  });
  obj(contentObj, "<< /Length " + content.length + " >>\nstream\n" + content + "endstream");
  const xref = len;
  let table = "xref\n0 " + (contentObj + 1) + "\n0000000000 65535 f \n";
  for (let i = 1; i <= contentObj; i++) table += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pushStr(table);
  pushStr("trailer\n<< /Size " + (contentObj + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  const total = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) { total.set(c, at); at += c.length; }
  return total;
}

/* ---- write a PDF that is exactly the film, transparent, 300 DPI ----
   the old writer turned the sheet into JPEG, and JPEG has no alpha channel,
   so every page arrived with a white background. this writer puts each design
   in the page as its own image with an SMask (real transparency), keeps the
   page the true size of the film, and draws the cut marks as vector lines. */
async function deflateBytes(u8) {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const cs = new CompressionStream("deflate");
    const w = cs.writable.getWriter();
    w.write(u8);
    w.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch (e) { return null; }
}

function pdfImageParts(canvas) {
  const d = ctx2(canvas).getImageData(0, 0, canvas.width, canvas.height).data;
  const n = canvas.width * canvas.height;
  const rgb = new Uint8Array(n * 3), a = new Uint8Array(n);
  for (let i = 0, j = 0, k = 0; i < n; i++, j += 4, k += 3) {
    rgb[k] = d[j]; rgb[k + 1] = d[j + 1]; rgb[k + 2] = d[j + 2]; a[i] = d[j + 3];
  }
  return { rgb, a };
}

function buildPdfFilm(items, wPt, hPt, marks) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let len = 0;
  const push = (u8) => { chunks.push(u8); len += u8.length; };
  const pushStr = (s) => push(enc.encode(s));
  const obj = (n, body) => { offsets[n] = len; pushStr(n + " 0 obj\n" + body + "\nendobj\n"); };
  const L = [];
  items.forEach((it, i) => {
    /* each design gets its own q/Q: cm concatenates with the current matrix,
       so without the pair every design after the first is pushed off the page */
    L.push("q");
    L.push(it.w.toFixed(3) + " 0 0 " + it.h.toFixed(3) + " " + it.x.toFixed(3) + " " + it.y.toFixed(3) + " cm");
    L.push("/Im" + i + " Do");
    L.push("Q");
  });
  if (marks.length) {
    L.push("q 0.35 w 0.47 0.47 0.47 RG");
    const off = 0.2 * CM2PT;
    for (const m of marks) {
      const arm = Math.min(m.w, m.h) * 0.12;
      const x0 = m.x - off, y0 = m.y - off, x1 = m.x + m.w + off, y1 = m.y + m.h + off;
      const seg = (cx, cy, dx, dy) => {
        L.push((cx + dx * arm).toFixed(3) + " " + cy.toFixed(3) + " m " + cx.toFixed(3) + " " + cy.toFixed(3) + " l " + cx.toFixed(3) + " " + (cy + dy * arm).toFixed(3) + " l S");
      };
      seg(x0, y0, 1, 1); seg(x1, y0, -1, 1); seg(x0, y1, 1, -1); seg(x1, y1, -1, -1);
    }
    L.push("Q");
  }
  const content = L.join("\n") + "\n";
  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const n = items.length, contentObj = 4 + 2 * n;
  const xobj = items.map((it, i) => "/Im" + i + " " + (4 + 2 * i) + " 0 R").join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + wPt.toFixed(3) + " " + hPt.toFixed(3) + "] /Resources << /XObject << " + xobj + " >> >> /Contents " + contentObj + " 0 R >>");
  items.forEach((it, i) => {
    const imgN = 4 + 2 * i, smN = 5 + 2 * i;
    offsets[imgN] = len;
    pushStr(imgN + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + it.pw + " /Height " + it.ph + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask " + smN + " 0 R /Length " + it.rgb.length + " >>\nstream\n");
    push(it.rgb);
    pushStr("\nendstream\nendobj\n");
    offsets[smN] = len;
    pushStr(smN + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + it.pw + " /Height " + it.ph + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length " + it.a.length + " >>\nstream\n");
    push(it.a);
    pushStr("\nendstream\nendobj\n");
  });
  obj(contentObj, "<< /Length " + content.length + " >>\nstream\n" + content + "endstream");
  const xref = len;
  let table = "xref\n0 " + (contentObj + 1) + "\n0000000000 65535 f \n";
  for (let i = 1; i <= contentObj; i++) table += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  pushStr(table);
  pushStr("trailer\n<< /Size " + (contentObj + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
  const total = new Uint8Array(len);
  let at = 0;
  for (const c of chunks) { total.set(c, at); at += c.length; }
  return total;
}

async function exportPdf() {
  if (!S.film.length) { toast("الفيلم فاضي"); return; }
  $("gap").value = String(mngGap());
  $("rot").value = mngRot() ? "1" : "0";
  if (!S.sheet || S.sheet.stale) {
    $("btnNest").innerHTML = `<span class="spinner"></span>بيرتّب…`;
    await doNest();
    $("btnNest").textContent = "رتّب من جديد";
  }
  if (!S.sheet) return;
  const { placed, usedCm } = S.sheet;
  const cutLines = !!($("cutLines") && $("cutLines").checked);
  busyShow("بنجهّز الـPDF ٣٠٠ DPI…");
  const wPt = FILM_W * CM2PT, hPt = usedCm * CM2PT;
  const cm = 300 / 2.54;
  const items = [];
  let n = 0;
  for (const p of placed) {
    n++;
    setBusy(10 + 70 * n / Math.max(1, placed.length), "بنضغط التصميم " + n);
    const w = p.wCm * cm, h = p.hCm * cm;
    let art = p.rot === 90 ? await renderItemAt(p, Math.round(h), Math.round(w)) : await renderItemAt(p, Math.round(w), Math.round(h));
    if (p.rot === 90) {
      const rc = cv(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), rg = ctx2(rc);
      rg.save();
      rg.translate(rc.width / 2, rc.height / 2);
      rg.rotate(Math.PI / 2);
      rg.drawImage(art, -Math.round(h) / 2, -Math.round(w) / 2, Math.round(h), Math.round(w));
      rg.restore();
      art = rc;
    }
    const parts = pdfImageParts(art);
    const zr = await deflateBytes(parts.rgb), za = await deflateBytes(parts.a);
    if (!zr || !za) { busyHide(); toast("المتصفح مش بيدعم ضغط الـPDF — استخدم PNG الشفاف", 6000); return; }
    items.push({
      x: (p.x + MARGIN) * CM2PT,
      y: hPt - (p.y + MARGIN + p.hCm) * CM2PT,
      w: p.wCm * CM2PT, h: p.hCm * CM2PT,
      pw: art.width, ph: art.height, rgb: zr, a: za,
    });
    art = null;
  }
  const marks = cutLines ? items.map((it) => ({ x: it.x, y: it.y, w: it.w, h: it.h })) : [];
  setBusy(90, "بنكتب ملف الـPDF");
  const pdf = buildPdfFilm(items, wPt, hPt, marks);
  saveBlob(new Blob([pdf], { type: "application/pdf" }), `film-58x${usedCm.toFixed(0)}cm-300dpi.pdf`);
  busyHide();
  toast(`الـPDF نزل شفاف: ${(wPt / 72 * 25.4).toFixed(0)} × ${(hPt / 72 * 25.4).toFixed(0)} مم، ${items.length} تصميم، بدون أي خلفية`, 5000);
}

/* ================= demo ================= */
function demoCanvas() {
  const c = cv(1400, 1700), g = ctx2(c);
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height);
  // badge
  g.save();
  g.translate(700, 820);
  g.fillStyle = "#1b1b1b";
  g.beginPath(); g.arc(0, 0, 520, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#e8b33a";
  g.beginPath(); g.arc(0, 0, 470, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#1b1b1b";
  g.beginPath(); g.arc(0, 0, 400, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#c0392b";
  g.beginPath(); g.arc(0, 0, 330, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#f5f1e8";
  g.font = "bold 150px system-ui, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("YOMA", 0, -70);
  g.fillText("CHIC", 0, 80);
  g.font = "bold 46px system-ui, sans-serif";
  g.fillStyle = "#e8b33a";
  g.fillText("EST. 2026", 0, 240);
  g.restore();
  // a gradient swoosh, so path 1 has something continuous to upscale
  const grd = g.createLinearGradient(0, 1300, 1400, 1700);
  grd.addColorStop(0, "#2f7f6d"); grd.addColorStop(1, "#1b2a4a");
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(180, 1420); g.quadraticCurveTo(700, 1230, 1220, 1420);
  g.lineTo(1220, 1600); g.quadraticCurveTo(700, 1410, 180, 1600);
  g.closePath(); g.fill();
  return c;
}

/* ================= the work survives a closed tab ================= */
/* designs and the open design are written to IndexedDB a moment after every
   change, and offered back on the next visit. Nothing leaves the device. */
const DB_NAME = "yomachic_dtf_v2", DB_STORE = "work";
let dbPromise = null, saveTimer = 0, savingNow = false, saveAgain = false, saveArmed = false, saveBlocked = false;
let sheetPrevUrl = 0;

function dbOpen() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { try { r.result.createObjectStore(DB_STORE); } catch (e) { } };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
      r.onblocked = () => resolve(null);
    } catch (e) { resolve(null); }
  });
  return dbPromise;
}
function dbRun(mode, fn) {
  return dbOpen().then((db) => new Promise((resolve) => {
    if (!db) return resolve(null);
    try {
      const tx = db.transaction(DB_STORE, mode);
      const rq = fn(tx.objectStore(DB_STORE));
      tx.oncomplete = () => resolve(rq && "result" in rq ? rq.result : true);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch (e) { resolve(null); }
  }));
}
const dbPut = (k, v) => dbRun("readwrite", (st) => st.put(v, k));
const dbGet = (k) => dbRun("readonly", (st) => st.get(k));
const dbDel = (k) => dbRun("readwrite", (st) => st.delete(k));

function canvasBlob(c) {
  return new Promise((res) => { try { c.toBlob((b) => res(b), "image/png"); } catch (e) { res(null); } });
}
function blobCanvas(b) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(b), im = new Image();
    im.onload = () => { const c = cv(im.width, im.height); ctx2(c).drawImage(im, 0, 0); URL.revokeObjectURL(url); res(c); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("الصورة المحفوظة مش مقروءة")); };
    im.src = url;
  });
}

/* ---------- storage: one record per design, oldest evicted first ---------- */
/* a single autosave record could not be trimmed: when the browser ran out of
   room the whole film stopped saving. each film design now has its own record,
   a small record holds the order, and a third holds the design being worked on,
   so space is freed one design at a time. */
function dbBudget() { return Math.max(1, window.__DTF_BUDGET || 60 * 1024 * 1024); }

function dbDesignKey(id) { return "design:" + id; }
function designLabel(it) {
  const place = it.place === "back" ? "ضهر" : "صدر";
  return (it.sizeName ? it.sizeName + " " : "") + place;
}

async function dbDesignSize() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      return { used: e.usage || 0, quota: e.quota || 0 };
    }
  } catch (e) {}
  return null;
}

/* the payload: the open design (with its two canvases), the film order, and one
   record per film design whose artwork changed since it was last written */
async function savePayload() {
  const filmRec = (await dbGet("film")) || { v: 3, order: [], items: [] };
  const stored = new Map();
  for (const it of (filmRec.items || [])) stored.set(it.id, it);

  const order = [], items = [], designs = [];
  for (const it of S.film) {
    if (!it.saveStamp) it.saveStamp = Date.now();
    const old = stored.get(it.id);
    const changed = !old || old.saveStamp !== it.saveStamp;
    let blob = null;
    if (it.kind !== "vector" && it.raster && changed && it.rasterFull !== false) blob = await canvasBlob(it.raster);
    const meta = {
      id: it.id, kind: it.kind, svg: it.svg || null,
      wCm: it.wCm, hCm: it.hCm, sizeName: it.sizeName, place: it.place,
      copies: it.copies, pxW: it.pxW, pxH: it.pxH, realCm: it.realCm,
      sizing: it.sizing, cutNote: it.cutNote || "", thumb: it.thumb,
      saveStamp: it.saveStamp || 1,
      bytes: blob ? blob.size : (old ? old.bytes : 0),
      savedAt: blob ? Date.now() : (old ? old.savedAt : Date.now()),
    };
    items.push(meta);
    order.push(it.id);
    if (blob) designs.push({ id: it.id, blob, meta });
  }

  let open = null;
  if (S.cut) {
    open = {
      v: 3, savedAt: Date.now(),
      mode: S.mode, size: S.size, place: S.place, tol: S.tol, feather: S.feather, innerBg: S.innerBg,
      svg: S.svg || null, pal: S.pal || null,
      wCm: S.design ? S.design.wCm : null, hCm: S.design ? S.design.hCm : null,
      upInfo: S.photoUpInfo || null,
      cut: await canvasBlob(S.cut),
      up: S.photoUp ? await canvasBlob(S.photoUp) : null,
    };
  }
  return { filmRec, items, order, designs, open };
}

/* write everything, and stop when there is no room. nothing is ever deleted
   from here: the user decides. */
function saveBannerShow(msg) {
  let b = $("saveBanner");
  if (!b) {
    b = document.createElement("div");
    b.id = "saveBanner";
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:99998;background:#8b2a20;color:#fff;border-radius:14px;padding:14px 16px;display:flex;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 8px 24px rgba(0,0,0,.35);font:600 14px/1.5 system-ui;direction:rtl";
    const t = document.createElement("div");
    t.id = "saveBannerTxt";
    const bt = document.createElement("button");
    bt.className = "primary";
    bt.textContent = "حفظ المشروع";
    bt.style.cssText = "background:#fff;color:#8b2a20;border:0;border-radius:10px;padding:10px 14px;font:700 14px system-ui;white-space:nowrap";
    bt.onclick = () => exportProject();
    b.appendChild(t); b.appendChild(bt);
    document.body.appendChild(b);
  }
  const t = $("saveBannerTxt");
  if (t) t.textContent = msg;
}
function saveBannerHide() {
  const b = $("saveBanner");
  if (b) b.remove();
}

async function writeRecords(payload) {
  const openBytes = payload.open ? (payload.open.cut ? payload.open.cut.size : 0) + (payload.open.up ? payload.open.up.size : 0) : 0;
  let total = openBytes;
  for (const it of payload.items) total += it.bytes || 0;
  /* the budget is a warning line, not a licence to delete: over it we stop
     saving and ask, we never trim the film */
  if (total > dbBudget()) return { ok: false, why: "budget", total };
  try {
    const est = await dbDesignSize();
    if (est && est.quota && est.used / est.quota > 0.9) return { ok: false, why: "near-full", total };
  } catch (e) {}

  const filmRec = { v: 3, savedAt: Date.now(), order: payload.items.map((i) => i.id), items: payload.items };
  const keepIds = new Set(payload.items.map((i) => i.id));
  for (const old of (payload.filmRec.items || [])) {
    if (!keepIds.has(old.id)) await dbDel(dbDesignKey(old.id));
  }
  const wroteFilm = await dbPut("film", filmRec);
  if (wroteFilm === null) return { ok: false, why: "quota", total };
  for (const d of payload.designs) {
    const w = await dbPut(dbDesignKey(d.id), { id: d.id, blob: d.blob, savedAt: d.meta.savedAt });
    if (w === null) return { ok: false, why: "quota", total };
  }
  if (payload.open) {
    const w = await dbPut("open", payload.open);
    if (w === null) return { ok: false, why: "quota", total };
  }
  return { ok: true, total };
}

function saveSoon() {
  if (!saveArmed) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 1500);
}

async function saveNow() {
  if (!saveArmed || savingNow || saveBlocked) { if (savingNow) saveAgain = true; return; }
  savingNow = true;
  const note = $("filmSave");
  if (note) note.classList.add("saving");
  try {
    const payload = await savePayload();
    const res = await writeRecords(payload);
    if (note) {
      note.classList.remove("saving");
      note.textContent = res.ok ? "الشغل محفوظ تلقائيًا على الجهاز" : "الحفظ التلقائي واقف — مفيش مساحة";
      if (res.ok) saveBannerHide();
    }
    if (res.ok) {
      for (const it of S.film) { it.persisted = true; await dropFullRaster(it); }
    }
    if (!res.ok) {
      saveBlocked = true;
      saveBannerShow("مفيش مساحة للحفظ التلقائي. نزّل ملف المشروع عشان متضيّعش الشغل — الحفظ واقف لحد ما تفضي مساحة وتعمل تحديث للصفحة.");
    }
  } catch (e) {
    if (note) { note.classList.remove("saving"); note.textContent = "الحفظ التلقائي مش شغال في المتصفح ده"; }
  }
  savingNow = false;
  if (saveAgain) { saveAgain = false; saveSoon(); }
}

/* the old single record is moved to the per-design shape once, so work saved
   before this change is not lost */
async function migrateOldAutosave() {
  const old = await dbGet("autosave");
  if (!old) return false;
  const has = await dbGet("film");
  if (has) { await dbDel("autosave"); return false; }
  const when = old.savedAt || Date.now();
  const items = [], order = [];
  for (const it of (old.film || [])) {
    if (it.raster) await dbPut(dbDesignKey(it.id), { id: it.id, blob: it.raster, savedAt: when });
    const meta = Object.assign({}, it, { raster: null, bytes: it.raster ? it.raster.size : 0, saveStamp: 1, savedAt: when });
    items.push(meta);
    order.push(it.id);
  }
  if (items.length) await dbPut("film", { v: 3, savedAt: when, order, items });
  if (old.design) await dbPut("open", Object.assign({ v: 3, savedAt: when }, old.design));
  await dbDel("autosave");
  return true;
}

async function initRestore() {
  let filmRec = null, openRec = null;
  try { await migrateOldAutosave(); } catch (e) {}
  try { filmRec = await dbGet("film"); } catch (e) { filmRec = null; }
  try { openRec = await dbGet("open"); } catch (e) { openRec = null; }
  const items = (filmRec && filmRec.items) || [];
  const has = (items.length || openRec);
  if (!has) { saveArmed = true; return; }
  const when = new Date((openRec && openRec.savedAt) || (filmRec && filmRec.savedAt) || Date.now());
  const hh = String(when.getHours()).padStart(2, "0"), mm = String(when.getMinutes()).padStart(2, "0");
  $("restoreTxt").innerHTML = `فيه شغل محفوظ من آخر مرة: <b class="num">${items.length}</b> تصميم في الفيلم${openRec ? " وتصميم مفتوح" : ""} — آخر حفظ <b class="num">${hh}:${mm}</b>.`;
  const bar = $("restoreBar");
  bar.classList.remove("hidden");
  $("restoreYes").onclick = async () => { bar.classList.add("hidden"); saveArmed = true; await restoreWork(filmRec, openRec); };
  $("restoreNo").onclick = async () => {
    bar.classList.add("hidden");
    for (const it of items) await dbDel(dbDesignKey(it.id));
    await dbDel("film"); await dbDel("open"); await dbDel("autosave");
    saveArmed = true;
    toast("مسحنا الشغل المحفوظ — ابدأ من جديد");
  };
}

async function restoreWork(filmRec, openRec) {
  try {
    const items = [];
    for (const r of ((filmRec && filmRec.items) || [])) {
      let raster = null;
      if (r.kind !== "vector") {
        const rec = await dbGet(dbDesignKey(r.id));
        if (!rec || !rec.blob) continue;
        try { raster = await blobCanvas(rec.blob); } catch (e) { continue; }
      }
      items.push(Object.assign({}, r, { raster, svg: r.svg || null, saveStamp: r.saveStamp || 1 }));
    }
    S.film = items;
    refreshFilmViews();
    const d = openRec;
    if (d && d.cut) {
      const cut = await blobCanvas(d.cut);
      S.mode = d.mode === "vector" ? "vector" : "photo";
      S.clientPath = false;
      S.size = SIZE_ORDER.indexOf(d.size) >= 0 ? d.size : S.size;
      S.place = d.place === "back" ? "back" : "front";
      S.tol = +d.tol || S.tol;
      S.feather = d.feather == null ? S.feather : +d.feather;
      S.innerBg = d.innerBg || S.innerBg;
      $("tol").value = S.tol; $("tolVal").textContent = S.tol;
      $("feather").value = S.feather; $("featherVal").textContent = S.feather.toFixed(1);
      $("sizeSel").value = S.size; $("placeSel").value = S.place;
      S.cut = cut;
      S.cutTrim = { x: 0, y: 0, w: cut.width, h: cut.height };
      S.cutStats = null; S.cutUndo = null; S.manualMask = null; S.cutBg = null;
      S.svg = d.svg || null; S.pal = d.pal || null; S.V = null;
      S.photoUp = d.up ? await blobCanvas(d.up) : null;
      S.photoUpInfo = d.upInfo || null;
      S.design = null;
      $("modeBadge").classList.remove("hidden");
      $("modeBadge").textContent = S.mode === "vector" ? "مسار ٢ — ألوان محددة" : "مسار ١ — صورة عادية";
      $("modePhoto").setAttribute("aria-pressed", String(S.mode === "photo"));
      $("modeVector").setAttribute("aria-pressed", String(S.mode === "vector"));
      for (const id of ["c-upload", "c-cut", "c-size", "c-mock", "c-film"]) reveal(id);
      $("c-photo").classList.toggle("hidden", S.mode !== "photo");
      $("c-vector").classList.toggle("hidden", S.mode !== "vector");
      if (S.mode === "vector" && S.pal) paletteUI();
      renderCutPreview();
      setActiveStep("c-cut");
      fillManualFromDesign(true);
      updateDesign();
      toast("رجعنا الشغل المحفوظ — راجع القص قبل ما تكمل", 4200);
    } else {
      toast(`رجعنا ${items.length} تصميم للفيلم`);
    }
    saveSoon();
  } catch (e) {
    toast("مش عارف أرجّع الشغل المحفوظ — ابدأ من جديد");
  }
}

/* ================= project file: save / open ================= */
/* the autosave lives in this browser's IndexedDB, so a cleared site, a private
   window or another device leaves nothing behind. this writes the same work to
   one file the user keeps, and reads it back. */
function blobToDataUrl(b) {
  return new Promise((res) => {
    try {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => res(null);
      r.readAsDataURL(b);
    } catch (e) { res(null); }
  });
}
function dataUrlToBlob(u) {
  return fetch(u).then((r) => r.blob());
}

async function savePayloadProjectFile() {
  const film = [];
  for (const it of S.film) {
    film.push({
      id: it.id, kind: it.kind, svg: it.svg || null,
      wCm: it.wCm, hCm: it.hCm, sizeName: it.sizeName, place: it.place,
      copies: it.copies, pxW: it.pxW, pxH: it.pxH, realCm: it.realCm,
      sizing: it.sizing, cutNote: it.cutNote || "", thumb: it.thumb,
      raster: it.kind === "vector" ? null : await canvasBlob(await fullRasterOf(it)),
    });
  }
  let design = null;
  if (S.cut) {
    design = {
      mode: S.mode, size: S.size, place: S.place, tol: S.tol, feather: S.feather, innerBg: S.innerBg,
      svg: S.svg || null, pal: S.pal || null,
      wCm: S.design ? S.design.wCm : null, hCm: S.design ? S.design.hCm : null,
      cut: await canvasBlob(S.cut),
      up: S.photoUp ? await canvasBlob(S.photoUp) : null,
      upInfo: S.photoUpInfo || null,
    };
  }
  return { v: 2, savedAt: Date.now(), film, design };
}

async function exportProject() {
  const btn = $("btnProjSave");
  const idle = btn ? btn.textContent : "";
  if (btn) btn.textContent = "بيجهّز الملف…";
  try {
    const out = { v: 2, savedAt: Date.now(), app: "yomachic-dtf-v2", film: [], design: null };
    for (const it of S.film) {
      out.film.push({
        id: it.id, kind: it.kind, svg: it.svg || null,
        wCm: it.wCm, hCm: it.hCm, sizeName: it.sizeName, place: it.place,
        copies: it.copies, pxW: it.pxW, pxH: it.pxH, realCm: it.realCm,
        sizing: it.sizing, cutNote: it.cutNote || "", thumb: it.thumb,
        raster: it.kind === "vector" || !it.raster ? null : await blobToDataUrl(await canvasBlob(it.raster)),
      });
    }
    if (S.cut) {
      out.design = {
        mode: S.mode, size: S.size, place: S.place, tol: S.tol, feather: S.feather, innerBg: S.innerBg,
        svg: S.svg || null, pal: S.pal || null,
        wCm: S.design ? S.design.wCm : null, hCm: S.design ? S.design.hCm : null,
        upInfo: S.photoUpInfo || null,
        cut: await blobToDataUrl(await canvasBlob(S.cut)),
        up: S.photoUp ? await blobToDataUrl(await canvasBlob(S.photoUp)) : null,
      };
    }
    const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
    const d = new Date();
    const name = "مشروع-" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0") + ".dtfproj";
    savePng(blob, name, 0);
    toast("الملف نزل — احتفظ بيه، تقدر تفتحه في أي متصفح", 4000);
  } catch (e) {
    toast("مش عارف أعمل الملف: " + (e && e.message ? e.message : e), 5000);
  }
  if (btn) btn.textContent = idle || "حفظ المشروع";
}

async function importProject(file) {
  if (!file) return;
  try {
    const txt = await file.text();
    const data = JSON.parse(txt);
    if (!data || !("film" in data)) throw new Error("الملف مش مشروع أداة");
    const film = [];
    for (const r of (data.film || [])) {
      const o = Object.assign({}, r);
      o.raster = r.raster ? await dataUrlToBlob(r.raster) : null;
      film.push(o);
    }
    let design = null;
    if (data.design) {
      design = Object.assign({}, data.design);
      design.cut = design.cut ? await dataUrlToBlob(design.cut) : null;
      design.up = design.up ? await dataUrlToBlob(design.up) : null;
    }
    const items = film.map((r) => Object.assign({}, r, { raster: null, bytes: 0, saveStamp: Date.now(), savedAt: Date.now() }));
    const recs = [];
    for (const r of film) if (r.raster) recs.push({ id: r.id, blob: r.raster, savedAt: Date.now() });
    for (const rec of recs) await dbPut(dbDesignKey(rec.id), rec);
    const filmRec = { v: 3, savedAt: Date.now(), order: items.map((i) => i.id), items };
    const openRec = design ? Object.assign({ v: 3, savedAt: Date.now() }, design) : null;
    await dbPut("film", filmRec);
    if (openRec) await dbPut("open", openRec);
    await restoreWork(filmRec, openRec);
    saveSoon();
    toast("فتحنا المشروع — راجع التصميم قبل ما تكمل", 4200);
  } catch (e) {
    toast("الملف مش مقروء: " + (e && e.message ? e.message : e), 5000);
  }
}

function projWire() {
  const host = $("btnManage");
  if (!host || $("btnProjSave")) return;
  if (!$("projStyle")) {
    const st = document.createElement("style");
    st.id = "projStyle";
    st.textContent = [
      ".proj-actions{display:inline-flex;gap:6px;margin-inline-start:8px;flex:0 0 auto}",
      ".proj-actions button{white-space:nowrap}",
      "@media (max-width:700px){",
      "  .appbar-in{flex-wrap:wrap;row-gap:8px}",
      "  .appbar-in .brand{flex:1 1 100%}",
      "  .appbar-in #btnManage{margin-inline-start:0}",
      "  .proj-actions{flex:1 1 auto;margin-inline-start:0}",
      "  .proj-actions button{flex:1 1 0;min-width:0}",
      "}",
    ].join("\n");
    document.head.appendChild(st);
  }
  const wrap = document.createElement("span");
  wrap.className = "proj-actions";
  const b1 = document.createElement("button");
  b1.id = "btnProjSave";
  b1.className = "ghost small";
  b1.textContent = "حفظ المشروع";
  b1.onclick = exportProject;
  const b2 = document.createElement("button");
  b2.id = "btnProjOpen";
  b2.className = "ghost small";
  b2.textContent = "افتح مشروع";
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".dtfproj,application/json";
  inp.style.display = "none";
  inp.onchange = () => { const f = inp.files && inp.files[0]; inp.value = ""; importProject(f); };
  b2.onclick = () => inp.click();
  wrap.appendChild(b1);
  wrap.appendChild(b2);
  wrap.appendChild(inp);
  host.insertAdjacentElement("afterend", wrap);
}


/* ================= wiring ================= */
function buildSizeSelect() {
  $("sizeSel").innerHTML = SIZE_ORDER.map(s => `<option value="${s}"${s === S.size ? " selected" : ""}>${sizeLabel(s)}</option>`).join("");
  $("preset").value = "custom";
  $("customRow").classList.remove("hidden");
  fillManualFromDesign();
}
/* the two fields carry the design size, never the print area; the print area
   is only the ceiling for this hoodie size and placement */
function fillManualFromDesign(forceStd) {
  if (!S.cut) return;
  const a = curArea(), asp = designAspect();
  const std = DSZ[S.size] && DSZ[S.size][S.place];
  let base = (!forceStd && S.design) ? [S.design.wCm, S.design.hCm] : null;
  if (!base) base = std ? [std[0], std[1]] : fitIn(a.w, a.h, asp);
  let [w, h] = base;
  if (w / h > asp) w = h * asp; else h = w / asp;
  if (w > a.w) { w = a.w; h = w / asp; }
  if (h > a.h) { h = a.h; w = h * asp; }
  $("cw").value = +w.toFixed(1);
  $("ch").value = +h.toFixed(1);
}
function fillManualFromArea() {
  const a = curArea();
  $("cw").value = a.w; $("ch").value = a.h;
}

function buildAreaTable() {
  const head = `<tr><th>المقاس</th><th>عرض الهودي</th><th>صدر</th><th>ضهر</th></tr>`;
  const rows = SIZE_ORDER.map(s => {
    const c = CHART[s];
    const cell = (pl) => `<td><input type="number" data-sz="${s}" data-pl="${pl}" data-i="0" value="${AREAS[s][pl][0]}" min="4" max="40" step="0.5">×<input type="number" data-sz="${s}" data-pl="${pl}" data-i="1" value="${AREAS[s][pl][1]}" min="4" max="40" step="0.5"></td>`;
    return `<tr><td><b>${sizeLabel(s)}</b></td><td>${c.w} سم</td>${cell("front")}${cell("back")}</tr>`;
  }).join("");
  $("areasTable").innerHTML = `<table class="areas">${head}${rows}</table>
    <p class="hint">دي أرقام مقترحة من جدول المقاسات. الحقل اليدوي فوق هو اللي بيحكم في النهاية.</p>`;
  $("areasTable").querySelectorAll("input").forEach(inp => {
    inp.onchange = () => {
      const s = inp.dataset.sz, pl = inp.dataset.pl, i = +inp.dataset.i;
      const v = Math.max(4, Math.min(PRESS_MAX, +inp.value || 10));
      AREAS[s][pl][i] = v;
      saveAreas();
      if (s === S.size && pl === S.place) updateDesign();
      buildAreaTable();
    };
  });
}

/* the film stays; everything about the design in hand is cleared */
function addAnotherDesign() {
  S.cut = null; S.V = null; S.svg = null; S.pal = null;
  S.photoUp = null; S.photoUpInfo = null;
  S.manualMask = null; S.cutStats = null; S.design = null;
  S.crop = null; S.cropped = false;
  S.sizeTouched = false;
  S.src = null; S.srcId = ++srcSeq; S.srcBmpSent = false;
  for (const id of ["c-cut", "c-photo", "c-vector", "c-size", "c-mock", "c-film"]) $(id).classList.add("hidden");
  $("upOut").innerHTML = ""; $("vecOut").innerHTML = ""; $("palette").innerHTML = ""; $("nestOut").innerHTML = "";
  show("c-upload");
  labelNext();
  window.scrollTo({ top: 0, behavior: "smooth" });
  toast(`الفيلم فيه ${S.film.length} تصميم — ارفع التصميم اللي بعده`);
}

function afterCut() {
  const showPhoto = S.mode === "photo";
  $("c-photo").classList.toggle("hidden", !showPhoto);
  $("c-vector").classList.toggle("hidden", showPhoto);
  reveal("c-size");
  reveal("c-mock");
  reveal("c-film");
  setActiveStep("c-cut");
  if (!S.design) { S.sizeTouched = false; fillManualFromDesign(true); }
  if (showPhoto) photoPanel();
  else if (!S.V) { /* wait for the convert button */ }
  updateDesign();
  if (S.mode === "vector" && !S.V) doVector();
}

/* ================= one set of digits, one unit style ================= */
/* the UI had ٤٧٢٤ next to 300 and ٥٨ next to 58. Everything is shown in Latin
   digits now, with a space before the unit so «4594بكسل» cannot happen. */
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const UNIT_AFTER_NUM = /(\d)(بكسل|سم|مم|مللي|DPI|لون|شكل مغلق|خطوة)/g;
function tidyText(s) {
  let out = s;
  for (let i = 0; i < 10; i++) out = out.split(AR_DIGITS[i]).join(String(i));
  out = out.replace(UNIT_AFTER_NUM, "$1 $2");
  return out;
}
function isolatePercents(root) {
  if (!root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentNode;
      if (!p) return NodeFilter.FILTER_REJECT;
      const tag = (p.nodeName || "").toLowerCase();
      if (tag === "script" || tag === "style" || tag === "textarea" || tag === "option") return NodeFilter.FILTER_REJECT;
      if (p.classList && p.classList.contains("num")) return NodeFilter.FILTER_REJECT;
      return /\d%/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const jobs = [];
  let n;
  while ((n = walk.nextNode())) jobs.push(n);
  for (const t of jobs) {
    const re = /(\d+(?:\.\d+)?%)/g;
    if (!re.test(t.nodeValue)) continue;
    re.lastIndex = 0;
    const frag = document.createDocumentFragment();
    let last = 0, m;
    while ((m = re.exec(t.nodeValue))) {
      if (m.index > last) frag.appendChild(document.createTextNode(t.nodeValue.slice(last, m.index)));
      const sp = document.createElement("span");
      sp.className = "num";
      sp.textContent = m[1];
      frag.appendChild(sp);
      last = m.index + m[1].length;
    }
    if (last < t.nodeValue.length) frag.appendChild(document.createTextNode(t.nodeValue.slice(last)));
    t.parentNode.replaceChild(frag, t);
  }
}
function tidyDigits(root) {
  if (!root) return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentNode;
      if (!p) return NodeFilter.FILTER_REJECT;
      const tag = (p.nodeName || "").toLowerCase();
      if (tag === "script" || tag === "style" || tag === "textarea" || tag === "input") return NodeFilter.FILTER_REJECT;
      if (n.__tidied === n.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const jobs = [];
  let n;
  while ((n = walk.nextNode())) jobs.push(n);
  for (const t of jobs) {
    const v = tidyText(t.nodeValue);
    if (v !== t.nodeValue) { t.nodeValue = v; t.__tidied = v; }
  }
  isolatePercents(root);
}
function watchDigits() {
  tidyDigits(document.body);
  let queued = false;
  const obs = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; tidyDigits(document.body); });
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function wire() {
  $("modePhoto").onclick = () => setMode("photo");
  $("modeVector").onclick = () => setMode("vector");
  $("btnPick").onclick = () => $("file").click();
  $("file").onchange = (e) => handleFile(e.target.files[0]);
  $("drop").onclick = () => $("file").click();
  $("btnDemo").onclick = () => startImage(demoCanvas());

  const debounce = (fn, ms) => { let t = 0; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const recomputeCutSoon = debounce(() => requestCut(), 200);
  $("tol").oninput = () => { S.tol = +$("tol").value; $("tolVal").textContent = S.tol; recomputeCutSoon(); };
  $("feather").oninput = () => { S.feather = +$("feather").value; $("featherVal").textContent = S.feather.toFixed(1); recomputeCutSoon(); };
  $("innerBg").onchange = () => { S.innerBg = $("innerBg").value; requestCut(); };
  $("btnCutReset").onclick = () => { S.manualMask = null; wandHist = []; const ws = $("wandStatus"); if (ws) ws.textContent = ""; if (!$("wandBox").classList.contains("hidden")) wandRefresh(); S.tol = 28; S.innerBg = "auto"; $("tol").value = 28; $("tolVal").textContent = 28; $("innerBg").value = "auto"; requestCut(); };
  $("modeClient").onclick = () => setMode("client");
  bindClient();
  bindCrop();
  bindQuad();
  bindManage();
  bindStepTitles();
  watchDigits();
  $("btnBrush").onclick = () => {
    const box = $("brushBox");
    const open = box.classList.toggle("hidden");
    if (!open) $("brushImg").src = S.work.toDataURL("image/jpeg", 0.85);
  };
  $("btnWand").onclick = () => {
    const box = $("wandBox"), b = $("btnWand");
    const hidden = box.classList.toggle("hidden");
    // the tool has to look switched on, without touching the page's stylesheet
    if (hidden) { b.style.background = ""; b.style.color = ""; b.textContent = "ملقاط"; }
    else { b.style.background = "#2b6cb0"; b.style.color = "#fff"; b.textContent = "الملقاط شغال"; wandRefresh(); $("wandStatus").textContent = ""; }
  };
  $("wandTol").oninput = () => { wandTol = +$("wandTol").value; $("wandTolVal").textContent = wandTol; };
  $("wandMode").onchange = () => { wandMode = $("wandMode").value; };
  $("btnWandUndo").onclick = wandUndo;
  {
    const wi = $("wandImg");
    let wdown = false;
    const go = (e) => { if (!wdown) return; const p = e.touches ? e.touches[0] : e; wandApply(p.clientX, p.clientY); e.preventDefault(); };
    wi.addEventListener("pointerdown", (e) => { wdown = true; go(e); });
    wi.addEventListener("pointermove", go);
    window.addEventListener("pointerup", () => { wdown = false; });
  }
  $("brushSize").oninput = () => { brushSize = +$("brushSize").value; };
  $("brushMode").onchange = () => { brushMode = $("brushMode").value; };
  const bi = $("brushImg");
  const paint = (e) => { if (!painting) return; const p = e.touches ? e.touches[0] : e; paintBrush(p.clientX, p.clientY); e.preventDefault(); };
  bi.addEventListener("pointerdown", (e) => { painting = true; paint(e); });
  bi.addEventListener("pointermove", paint);
  window.addEventListener("pointerup", () => { painting = false; });

  $("btnUpscale").onclick = heavy(doUpscale);
projWire();
/* the AI button stays hidden until the model passes its own checks */
if (window.AI_DETAIL_READY === true) aiWire();
  $("qTarget").onchange = () => photoPanel();
  const doVectorSoon = (() => { let t = 0; return () => { clearTimeout(t); t = setTimeout(doVector, 220); }; })();
  $("btnPalUndo").onclick = undoPalette;
  $("kColors").oninput = () => { $("kVal").textContent = $("kColors").value; doVectorSoon(); };
  $("vsmooth").oninput = () => { $("vsmoothVal").textContent = $("vsmooth").value; doVector(); };
  $("btnVector").onclick = heavy(doVector);
  $("btnMerge").onclick = doMerge;

  $("sizeSel").onchange = () => {
    S.size = $("sizeSel").value;
    // changing the hoodie size changes the room, not a size the user typed
    if (!S.sizeTouched) fillManualFromDesign(true);
    updateDesign();
  };
  $("placeSel").onchange = () => {
    S.place = $("placeSel").value;
    if (!S.sizeTouched) fillManualFromDesign(true);
    if (S.mock.id.startsWith("model") || S.mock.id.startsWith("flat")) {
      S.mock.id = (S.mock.id.split("-")[0]) + "-" + S.place;
      buildMockThumbs();
    }
    updateDesign();
  };
  $("preset").onchange = () => {
    $("customRow").classList.toggle("hidden", $("preset").value !== "custom");
    if ($("preset").value !== "custom") S.sizeTouched = true;
    updateDesign();
  };
  $("cw").onchange = () => { S.sizeTouched = true; updateDesign(); };
  $("ch").onchange = () => { S.sizeTouched = true; updateDesign(); };
  $("btnAreasReset").onclick = () => {
    AREAS = deriveAreas(); saveAreas(); buildAreaTable(); updateDesign();
    toast("رجعت الأرقام الأصلية");
  };
  $("btnPrevWhite").onclick = () => drawDesignPreview("#ffffff");
  $("btnPrevBlack").onclick = () => drawDesignPreview("#111111");

  $("btnMockReset").onclick = () => { S.mock.dx = 0; S.mock.dy = 0; S.mock.wCm = null; drawMock(); };
  $("btnSaveMock").onclick = async () => {
    const r = await renderMock(2);
    if (!r) return;
    r.canvas.toBlob(b => saveBlob(b, `mockup-${S.size}-${S.place}.png`), "image/png");
  };
  $("btnMockUpload").onclick = () => $("mockFile").click();
  $("mockFile").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const im = await loadImg(url);
    S.mockCustom = im.src;
    S.mockCustomGeom = { x0: im.width * 0.18, x1: im.width * 0.82, y0: im.height * 0.25, y1: im.height * 0.9 };
    S.mock.id = "custom";
    S.mock.dx = 0; S.mock.dy = 0;
    S.mockQuad = DEFAULT_QUAD.map(p => p.slice());
    buildMockThumbs(); drawMock(); openQuad();
    toast("صورتك اتحمّلت — اسحب النقط الأربعة على منطقة الطباعة");
  };

  $("btnToManagerPhoto").onclick = sendToManager;
  $("btnToManagerVector").onclick = sendToManager;
  $("btnAdd").onclick = addToFilm;
  $("btnAddAnother").onclick = addAnotherDesign;
  $("btnGoFilm").onclick = () => { show("c-film"); $("c-film").scrollIntoView({ behavior: "smooth", block: "start" }); };
  $("btnNest").onclick = heavy(doNest);
  const bc = $("busyCancel");
  if (bc) bc.onclick = cancelWork;

  $("btnReset").onclick = () => {
    const dirty = !!(S.cut || S.V || (S.film && S.film.length));
    if (dirty && !confirm("هيتم مسح كل الشغل اللي عملته في الجلسة دي (الصورة، الفيكتور، تصاميم الفيلم). تكمل؟")) return;
    location.reload();
  };
  $("btnNext").onclick = nextCard;
  buildSizeSelect();
  buildAreaTable();
  buildMockThumbs();
  buildMockSwatches();
  bindMockDrag();
  window.addEventListener("resize", () => { if (S.design) drawMock(); });
  if (typeof ResizeObserver !== "undefined") {
    const mw = $("mockWrap");
    if (mw) new ResizeObserver(() => { if (S.mockCanvas) layoutMockBox(); }).observe(mw);
  }
  window.addEventListener("pagehide", () => { saveNow(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveNow(); });
  initRestore();
  window.addEventListener("beforeunload", (e) => {
    if (!(S.cut || S.V || (S.film && S.film.length))) return;
    e.preventDefault();
    e.returnValue = "";
    return "";
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();

/* ================= which build is this? ================= */
/* GitHub Pages keeps its own copy of index.html for up to ten minutes, so a
   plain reload can still land on an older app.js. the page now says which build
   it is running, and offers the newer one instead of loading it behind the
   user's back (a reload in the middle of a design would lose work). */
const DTF_BUILD = "20261223a";

function buildStamp() {
  if (document.getElementById("dtfBuild")) return;
  const d = document.createElement("div");
  d.id = "dtfBuild";
  d.style.cssText = "position:fixed;inset-inline-start:10px;bottom:8px;z-index:9997;font:600 11px/1.4 system-ui;color:#8a8a8a;background:rgba(255,255,255,.85);border-radius:8px;padding:3px 8px;pointer-events:none;direction:ltr";
  d.textContent = "build " + DTF_BUILD;
  document.body.appendChild(d);
}

function buildUpdateChip(v) {
  if (document.getElementById("dtfUpdate")) return;
  const b = document.createElement("button");
  b.id = "dtfUpdate";
  b.type = "button";
  b.style.cssText = "position:fixed;inset-inline-start:10px;bottom:34px;z-index:9998;background:#1f6f5c;color:#fff;border:0;border-radius:12px;padding:9px 12px;font:700 13px system-ui;box-shadow:0 6px 18px rgba(0,0,0,.25);direction:rtl";
  b.textContent = "فيه نسخة أحدث (" + v + ") — اضغط للتحديث";
  b.onclick = () => { location.replace(location.pathname + "?u=" + v); };
  document.body.appendChild(b);
}

async function checkBuild() {
  try {
    const r = await fetch("index.html?cb=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return;
    const t = await r.text();
    const m = t.match(/app\.js\?v=([0-9a-z]+)/i);
    if (m && m[1] && m[1] !== DTF_BUILD) buildUpdateChip(m[1]);
  } catch (e) {}
}

function wireBuild() {
  buildStamp();
  setTimeout(checkBuild, 2500);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wireBuild);
else wireBuild();


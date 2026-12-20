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
  bar.innerHTML = `<b>خطوة ${n} من ${order.length}</b><span>${STEP_TITLE[id] || ""}</span>`;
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
function nextCard() {
  if (!S.mode) { toast("اختار المسار الأول"); return; }
  if (!S.cut) { toast("ارفع صورة التصميم الأول"); $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const order = stepOrder();
  const at = order.indexOf(S.activeStep);
  const next = order[at + 1];
  if (!next) { toast("انت في آخر خطوة — نزّل الفيلم أو ابدأ تصميم جديد"); return; }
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
  b.textContent = next ? `التالي: ${STEP_TITLE[next]}` : "انت في آخر خطوة";
}

/* ================= mode ================= */
function setMode(m) {
  S.mode = m;
  $("modePhoto").setAttribute("aria-pressed", String(m === "photo"));
  $("modeVector").setAttribute("aria-pressed", String(m === "vector"));
  $("modeBadge").classList.remove("hidden");
  $("modeBadge").textContent = m === "vector" ? "مسار ٢ — ألوان محددة" : "مسار ١ — صورة عادية";
  show("c-upload");
  $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" });
  if (S.cut) { afterCut(); }
  labelNext();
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
  await requestCut(true);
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
  $("btnUpscale").innerHTML = `<span class="spinner"></span>بيرفع الجودة…`;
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
  $("btnUpscale").textContent = "ارفع الجودة تاني";
  updateDesign();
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
function deleteColor(id) {
  const p = S.pal.find(x => x.id === id);
  if (!p) return;
  const rest = S.pal.filter(x => x.id !== id && x.mapTo == null);
  if (!rest.length) { toast("لازم يفضل لون واحد على الأقل"); return; }
  const L0 = hexLab(p.hex);
  rest.sort((a, b) => labDist(hexLab(a.hex), L0) - labDist(hexLab(b.hex), L0));
  const target = rest[0];
  for (const o of S.pal) if (o.mapTo === id) o.mapTo = target.id;
  /* the entry stays in the model (so its shapes still draw, in the nearest
     colour) but its row leaves the palette */
  p.del = true;
  p.mapTo = target.id;
  paletteUI();
  refreshVectorSvg();
  updateDesign();
  toast(`اللون ${p.hex} اتشال — مساراته راحت لأقرب لون ${target.hex}`);
}

function doMerge() {
  const from = +$("mergeFrom").dataset.from;
  const to = +$("mergeFrom").value;
  if (!from || isNaN(to)) { toast("اختار اللون الأول من زرار «ادمج في…»"); return; }
  const p = S.pal.find(x => x.id === from);
  if (!p) return;
  p.mapTo = to;
  const t = S.pal.find(x => x.id === to);
  if (t) t.share += p.share;
  paletteUI();
  refreshVectorSvg();
}

async function doVector() {
  const k = +$("kColors").value, smooth = +$("vsmooth").value;
  $("btnVector").innerHTML = `<span class="spinner"></span>بيحوّل فيكتور…`;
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
  $("btnVector").textContent = "حوّل فيكتور تاني";
  updateDesign();
}

function refreshVectorSvg() {
  if (!S.V) return;
  S.svg = vectorSvg(S.V, S.pal);
  const paths = S.V.layers.length;
  const cols = S.pal.filter(p => p.mapTo == null && !p.white).length;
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
  S.design = { wCm, hCm, pxW, pxH, area, asked, press, clamped };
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
  S.film.push(item);
  renderFilm();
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
      <div class="meta"><b>${i + 1}. ${it.wCm} × ${it.hCm} سم</b>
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
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    S.film = S.film.filter(x => x.id !== b.dataset.del);
    renderFilm();
  });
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
  return upscaleCanvas(item.raster, wPx, hPx, 0.45);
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
  $("btnNest").innerHTML = `<span class="spinner"></span>بيرتّب…`;
  await new Promise(r => setTimeout(r, 30));
  const res = nestAll(filmCopies(), gap, rot);
  if (!res) { $("nestOut").innerHTML = `<div class="err">التصاميم كبيرة على عرض الفيلم (٥٨ سم).</div>`; $("btnNest").textContent = "رتّب الفيلم ونزّل الملف"; return; }
  const usedCm = res.used + 2 * MARGIN;
  const dpi = 300;
  const area = res.placed.reduce((a, p) => a + p.wCm * p.hCm, 0);
  const waste = 1 - area / (FILM_W * usedCm);
  const split = sheetSections(res.placed, usedCm, dpi);
  const pxW = split.pxW, pxH = split.totalPx, sections = split.sections;
  S.sheet = { usedCm, dpi, sections, cuts: split.cuts, pxW, pxH, placed: res.placed, waste };
  const preview = await drawSheet(res.placed, usedCm, Math.min(dpi, 60), PREVIEW_BG, true);
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<img src="${preview.toDataURL("image/jpeg", 0.85)}" alt="الفيلم">`;
  $("nestOut").innerHTML = `
    <div class="stats">
      <div class="stat"><b>${usedCm.toFixed(1)} سم</b><span>طول الفيلم</span></div>
      <div class="stat"><b>${(waste * 100).toFixed(0)}%</b><span>الهدر</span></div>
      <div class="stat"><b>${res.placed.length}</b><span>تصميم</span></div>
      <div class="stat"><b>${dpi}</b><span>DPI</span></div>
    </div>
    <p class="hint">عرض الفيلم ٥٨ سم، والملف النهائي ${pxW} × ${pxH} بكسل${sections > 1 ? ` — هينزل <b>${sections} ملفات</b>، والقطع بينهم في فراغ بين التصاميم مش في نص تصميم (${split.cuts.slice(1, -1).map(c => (c / (dpi / 2.54)).toFixed(1) + " سم").join(" / ")}). كل جزء بيبدأ بعد آخر تصميم في الجزء اللي قبله` : ""}.</p>`;
  $("nestOut").appendChild(wrap);
  const btn = document.createElement("button");
  btn.className = "primary";
  btn.style.marginTop = "10px";
  btn.textContent = `نزّل الفيلم — ${sections > 1 ? sections + " ملفات" : "ملف واحد"} ٣٠٠ DPI`;
  btn.onclick = () => exportSheet();
  $("nestOut").appendChild(btn);
  const svgBtn = document.createElement("button");
  svgBtn.className = "ghost small";
  svgBtn.style.marginTop = "8px";
  svgBtn.textContent = "نزّل التصميم الأخير PNG ٣٠٠ DPI";
  svgBtn.onclick = () => downloadLastDesign();
  $("nestOut").appendChild(svgBtn);
  $("btnNest").textContent = "رتّب من جديد";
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

async function exportSheet() {
  if (!S.sheet) return;
  const { placed, usedCm, dpi, pxW } = S.sheet;
  const cutLines = $("cutLines").checked;
  const cuts = (S.sheet.cuts && S.sheet.cuts.length > 1) ? S.sheet.cuts : [0, Math.round(usedCm / 2.54 * dpi)];
  const sections = cuts.length - 1;
  const totalPx = cuts[cuts.length - 1];
  const cm = dpi / 2.54;
  for (let s = 0; s < sections; s++) {
    const y0 = cuts[s], hPx = cuts[s + 1] - cuts[s];
    const name = sections > 1
      ? `film-58cm-part${s + 1}of${sections}-${(hPx / cm).toFixed(0)}cm-300dpi.png`
      : `film-58x${usedCm.toFixed(0)}cm-300dpi.png`;
    if (canWorker) {
      /* the sheet is drawn and PNG-encoded in the worker; the page stays alive */
      const payload = { placed: [], pxW, pxH: hPx, y0, dpi, margin: MARGIN, cutLines, withBg: true };
      const transfer = [];
      for (const p of placed) {
        let bmp;
        if (p.kind === "vector" && p.svg) {
          const tw = Math.max(1, Math.round(p.rot === 90 ? p.hCm * cm : p.wCm * cm));
          const th = Math.max(1, Math.round(p.rot === 90 ? p.wCm * cm : p.hCm * cm));
          bmp = await createImageBitmap(await renderSvg(p.svg, tw, th));
        } else {
          bmp = await createImageBitmap(p.raster);
        }
        payload.placed.push({ x: p.x, y: p.y, wCm: p.wCm, hCm: p.hCm, rot: p.rot, kind: p.kind, bmp });
        transfer.push(bmp);
      }
      const d = await inWorker("sheet", payload, transfer,
        sections > 1 ? `بنجهّز الجزء ${s + 1} من ${sections} — ٥٨ سم ٣٠٠ DPI…` : "بنجهّز الفيلم ٥٨ سم ٣٠٠ DPI…");
      busyHide();
      S.sheetMs = (S.sheetMs || 0) + (d.ms || 0);
      await savePng(d.blob, name, dpi);
    } else {
      const wPx = pxW;
    const c = cv(wPx, hPx), g = ctx2(c);
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, wPx, hPx);
    const cm = dpi / 2.54;
    for (const p of placed) {
      const x = (p.x + MARGIN) * cm, y = (p.y + MARGIN) * cm - y0, w = p.wCm * cm, h = p.hCm * cm;
      if (y + h < 0 || y > hPx) continue;
      const art = p.rot === 90
        ? await renderItemAt(p, Math.round(h), Math.round(w))
        : await renderItemAt(p, Math.round(w), Math.round(h));
      if (p.rot === 90) {
        g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 2);
        g.drawImage(art, -h / 2, -w / 2, h, w); g.restore();
      } else {
        g.drawImage(art, x, y, w, h);
      }
      if (cutLines) {
        g.save();
        g.strokeStyle = "rgba(120,120,120,.85)";
        g.lineWidth = Math.max(1, cm * 0.03);
        g.setLineDash([]);
        // corner marks sit 2 mm outside the artwork: a dashed box on the edge
        // would print its own grey line on the design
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
    const name = sections > 1
      ? `film-58cm-part${s + 1}of${sections}-${(hPx / cm).toFixed(0)}cm-300dpi.png`
      : `film-58x${usedCm.toFixed(0)}cm-300dpi.png`;
    await new Promise(res => c.toBlob(b => { savePng(b, name, dpi); res(); }, "image/png"));
    await new Promise(r => setTimeout(r, 350));
    }
  }
  toast(sections > 1 ? "الملفات نزلت" : "الملف نزل", 3000);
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
  $("c-manage").classList.remove("hidden");
  renderManage();
  $("c-manage").scrollIntoView({ behavior: "smooth", block: "start" });
}

function filmThumbFor(canvas) {
  const W = 96, H = Math.max(20, Math.round(W * canvas.height / canvas.width));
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
  stats.innerHTML = `
    <div class="stat"><b>${n}</b><span>${n === 1 ? "تصميم" : "تصاميم"}${pieces > n ? ` · ${pieces} نسخة` : ""}</span></div>
    <div class="stat"><b>${FILM_W} سم</b><span>عرض الفيلم</span></div>
    <div class="stat"><b>${usedCm ? usedCm.toFixed(1) + " سم" : "—"}</b><span>طول الفيلم المستخدم</span></div>
    <div class="stat"><b>${usedCm ? (waste * 100).toFixed(0) + "%" : "—"}</b><span>الهدر</span></div>`;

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
        <b><span data-num>${i + 1}. ${it.wCm} × ${it.hCm} سم</span></b>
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
  list.querySelectorAll("[data-up]").forEach(b => b.onclick = () => moveItem(b.dataset.up, -1));
  list.querySelectorAll("[data-down]").forEach(b => b.onclick = () => moveItem(b.dataset.down, +1));
  list.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    S.film = S.film.filter(x => x.id !== b.dataset.del);
    refreshFilmViews();
  });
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
    else { box.classList.add("hidden"); window.scrollTo({ top: 0, behavior: "smooth" }); }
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
  $("mngPdfOut").onclick = () => exportPdf();
  /* gap and rotation change the layout, so the preview has to redraw with them */
  $("mngGap").onchange = () => { $("gap").value = String(mngGap()); renderManage(); previewSoon(); };
  $("mngRot").onchange = () => { $("rot").value = mngRot() ? "1" : "0"; renderManage(); previewSoon(); };
  $("mngNest").onclick = () => manageExport();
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
  const { placed, usedCm, dpi } = S.sheet;
  busyShow("بنجهّز الـPDF ٣٠٠ DPI…");
  const sheet = await drawSheet(placed, usedCm, 300, "#ffffff", false);
  setBusy(50, "بنضغط الصورة");
  const blob = await new Promise(res => sheet.toBlob(res, "image/jpeg", 0.95));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  setBusy(80, "بنكتب ملف الـPDF");
  const wPt = FILM_W * CM2PT, hPt = usedCm * CM2PT;
  const pdf = buildPdf(jpeg, sheet.width, sheet.height, wPt, hPt);
  saveBlob(new Blob([pdf], { type: "application/pdf" }), `film-58x${usedCm.toFixed(0)}cm-300dpi.pdf`);
  busyHide();
  toast(`الـPDF نزل: ${(wPt / 72 * 25.4).toFixed(0)} × ${(hPt / 72 * 25.4).toFixed(0)} مم — صورة ${sheet.width} × ${sheet.height} بكسل`, 5000);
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
  $("btnCutReset").onclick = () => { S.manualMask = null; S.tol = 28; S.innerBg = "auto"; $("tol").value = 28; $("tolVal").textContent = 28; $("innerBg").value = "auto"; requestCut(); };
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
  $("brushSize").oninput = () => { brushSize = +$("brushSize").value; };
  $("brushMode").onchange = () => { brushMode = $("brushMode").value; };
  const bi = $("brushImg");
  const paint = (e) => { if (!painting) return; const p = e.touches ? e.touches[0] : e; paintBrush(p.clientX, p.clientY); e.preventDefault(); };
  bi.addEventListener("pointerdown", (e) => { painting = true; paint(e); });
  bi.addEventListener("pointermove", paint);
  window.addEventListener("pointerup", () => { painting = false; });

  $("btnUpscale").onclick = doUpscale;
  $("qTarget").onchange = () => photoPanel();
  const doVectorSoon = (() => { let t = 0; return () => { clearTimeout(t); t = setTimeout(doVector, 220); }; })();
  $("kColors").oninput = () => { $("kVal").textContent = $("kColors").value; doVectorSoon(); };
  $("vsmooth").oninput = () => { $("vsmoothVal").textContent = $("vsmooth").value; doVector(); };
  $("btnVector").onclick = doVector;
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
  bar.innerHTML = `<b>خطوة ${n} من ${order.length}</b><span>${STEP_TITLE[id] || ""}</span>`;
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
function nextCard() {
  if (!S.mode) { toast("اختار المسار الأول"); return; }
  if (!S.cut) { toast("ارفع صورة التصميم الأول"); $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
  const order = stepOrder();
  const at = order.indexOf(S.activeStep);
  const next = order[at + 1];
  if (!next) { toast("انت في آخر خطوة — نزّل الفيلم أو ابدأ تصميم جديد"); return; }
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
  b.textContent = next ? `التالي: ${STEP_TITLE[next]}` : "انت في آخر خطوة";
}

/* ================= mode ================= */
function setMode(m) {
  S.mode = m;
  $("modePhoto").setAttribute("aria-pressed", String(m === "photo"));
  $("modeVector").setAttribute("aria-pressed", String(m === "vector"));
  $("modeBadge").classList.remove("hidden");
  $("modeBadge").textContent = m === "vector" ? "مسار ٢ — ألوان محددة" : "مسار ١ — صورة عادية";
  show("c-upload");
  $("c-upload").scrollIntoView({ behavior: "smooth", block: "start" });
  if (S.cut) { afterCut(); }
  labelNext();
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
  await requestCut(true);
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
  $("btnUpscale").innerHTML = `<span class="spinner"></span>بيرفع الجودة…`;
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
  $("btnUpscale").textContent = "ارفع الجودة تاني";
  updateDesign();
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
function deleteColor(id) {
  const p = S.pal.find(x => x.id === id);
  if (!p) return;
  const rest = S.pal.filter(x => x.id !== id && x.mapTo == null);
  if (!rest.length) { toast("لازم يفضل لون واحد على الأقل"); return; }
  const L0 = hexLab(p.hex);
  rest.sort((a, b) => labDist(hexLab(a.hex), L0) - labDist(hexLab(b.hex), L0));
  const target = rest[0];
  for (const o of S.pal) if (o.mapTo === id) o.mapTo = target.id;
  /* the entry stays in the model (so its shapes still draw, in the nearest
     colour) but its row leaves the palette */
  p.del = true;
  p.mapTo = target.id;
  paletteUI();
  refreshVectorSvg();
  updateDesign();
  toast(`اللون ${p.hex} اتشال — مساراته راحت لأقرب لون ${target.hex}`);
}

function doMerge() {
  const from = +$("mergeFrom").dataset.from;
  const to = +$("mergeFrom").value;
  if (!from || isNaN(to)) { toast("اختار اللون الأول من زرار «ادمج في…»"); return; }
  const p = S.pal.find(x => x.id === from);
  if (!p) return;
  p.mapTo = to;
  const t = S.pal.find(x => x.id === to);
  if (t) t.share += p.share;
  paletteUI();
  refreshVectorSvg();
}

async function doVector() {
  const k = +$("kColors").value, smooth = +$("vsmooth").value;
  $("btnVector").innerHTML = `<span class="spinner"></span>بيحوّل فيكتور…`;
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
  $("btnVector").textContent = "حوّل فيكتور تاني";
  updateDesign();
}

function refreshVectorSvg() {
  if (!S.V) return;
  S.svg = vectorSvg(S.V, S.pal);
  const paths = S.V.layers.length;
  const cols = S.pal.filter(p => p.mapTo == null && !p.white).length;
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
  S.design = { wCm, hCm, pxW, pxH, area, asked, press, clamped };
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
  S.film.push(item);
  renderFilm();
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
      <div class="meta"><b>${i + 1}. ${it.wCm} × ${it.hCm} سم</b>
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
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    S.film = S.film.filter(x => x.id !== b.dataset.del);
    renderFilm();
  });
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
  return upscaleCanvas(item.raster, wPx, hPx, 0.45);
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
  $("btnNest").innerHTML = `<span class="spinner"></span>بيرتّب…`;
  await new Promise(r => setTimeout(r, 30));
  const res = nestAll(filmCopies(), gap, rot);
  if (!res) { $("nestOut").innerHTML = `<div class="err">التصاميم كبيرة على عرض الفيلم (٥٨ سم).</div>`; $("btnNest").textContent = "رتّب الفيلم ونزّل الملف"; return; }
  const usedCm = res.used + 2 * MARGIN;
  const dpi = 300;
  const area = res.placed.reduce((a, p) => a + p.wCm * p.hCm, 0);
  const waste = 1 - area / (FILM_W * usedCm);
  const split = sheetSections(res.placed, usedCm, dpi);
  const pxW = split.pxW, pxH = split.totalPx, sections = split.sections;
  S.sheet = { usedCm, dpi, sections, cuts: split.cuts, pxW, pxH, placed: res.placed, waste };
  const preview = await drawSheet(res.placed, usedCm, Math.min(dpi, 60), PREVIEW_BG, true);
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `<img src="${preview.toDataURL("image/jpeg", 0.85)}" alt="الفيلم">`;
  $("nestOut").innerHTML = `
    <div class="stats">
      <div class="stat"><b>${usedCm.toFixed(1)} سم</b><span>طول الفيلم</span></div>
      <div class="stat"><b>${(waste * 100).toFixed(0)}%</b><span>الهدر</span></div>
      <div class="stat"><b>${res.placed.length}</b><span>تصميم</span></div>
      <div class="stat"><b>${dpi}</b><span>DPI</span></div>
    </div>
    <p class="hint">عرض الفيلم ٥٨ سم، والملف النهائي ${pxW} × ${pxH} بكسل${sections > 1 ? ` — هينزل <b>${sections} ملفات</b>، والقطع بينهم في فراغ بين التصاميم مش في نص تصميم (${split.cuts.slice(1, -1).map(c => (c / (dpi / 2.54)).toFixed(1) + " سم").join(" / ")}). كل جزء بيبدأ بعد آخر تصميم في الجزء اللي قبله` : ""}.</p>`;
  $("nestOut").appendChild(wrap);
  const btn = document.createElement("button");
  btn.className = "primary";
  btn.style.marginTop = "10px";
  btn.textContent = `نزّل الفيلم — ${sections > 1 ? sections + " ملفات" : "ملف واحد"} ٣٠٠ DPI`;
  btn.onclick = () => exportSheet();
  $("nestOut").appendChild(btn);
  const svgBtn = document.createElement("button");
  svgBtn.className = "ghost small";
  svgBtn.style.marginTop = "8px";
  svgBtn.textContent = "نزّل التصميم الأخير PNG ٣٠٠ DPI";
  svgBtn.onclick = () => downloadLastDesign();
  $("nestOut").appendChild(svgBtn);
  $("btnNest").textContent = "رتّب من جديد";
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

async function exportSheet() {
  if (!S.sheet) return;
  const { placed, usedCm, dpi, pxW } = S.sheet;
  const cutLines = $("cutLines").checked;
  const cuts = (S.sheet.cuts && S.sheet.cuts.length > 1) ? S.sheet.cuts : [0, Math.round(usedCm / 2.54 * dpi)];
  const sections = cuts.length - 1;
  const totalPx = cuts[cuts.length - 1];
  const cm = dpi / 2.54;
  for (let s = 0; s < sections; s++) {
    const y0 = cuts[s], hPx = cuts[s + 1] - cuts[s];
    const name = sections > 1
      ? `film-58cm-part${s + 1}of${sections}-${(hPx / cm).toFixed(0)}cm-300dpi.png`
      : `film-58x${usedCm.toFixed(0)}cm-300dpi.png`;
    if (canWorker) {
      /* the sheet is drawn and PNG-encoded in the worker; the page stays alive */
      const payload = { placed: [], pxW, pxH: hPx, y0, dpi, margin: MARGIN, cutLines, withBg: true };
      const transfer = [];
      for (const p of placed) {
        let bmp;
        if (p.kind === "vector" && p.svg) {
          const tw = Math.max(1, Math.round(p.rot === 90 ? p.hCm * cm : p.wCm * cm));
          const th = Math.max(1, Math.round(p.rot === 90 ? p.wCm * cm : p.hCm * cm));
          bmp = await createImageBitmap(await renderSvg(p.svg, tw, th));
        } else {
          bmp = await createImageBitmap(p.raster);
        }
        payload.placed.push({ x: p.x, y: p.y, wCm: p.wCm, hCm: p.hCm, rot: p.rot, kind: p.kind, bmp });
        transfer.push(bmp);
      }
      const d = await inWorker("sheet", payload, transfer,
        sections > 1 ? `بنجهّز الجزء ${s + 1} من ${sections} — ٥٨ سم ٣٠٠ DPI…` : "بنجهّز الفيلم ٥٨ سم ٣٠٠ DPI…");
      busyHide();
      S.sheetMs = (S.sheetMs || 0) + (d.ms || 0);
      await savePng(d.blob, name, dpi);
    } else {
      const wPx = pxW;
    const c = cv(wPx, hPx), g = ctx2(c);
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, wPx, hPx);
    const cm = dpi / 2.54;
    for (const p of placed) {
      const x = (p.x + MARGIN) * cm, y = (p.y + MARGIN) * cm - y0, w = p.wCm * cm, h = p.hCm * cm;
      if (y + h < 0 || y > hPx) continue;
      const art = p.rot === 90
        ? await renderItemAt(p, Math.round(h), Math.round(w))
        : await renderItemAt(p, Math.round(w), Math.round(h));
      if (p.rot === 90) {
        g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(Math.PI / 2);
        g.drawImage(art, -h / 2, -w / 2, h, w); g.restore();
      } else {
        g.drawImage(art, x, y, w, h);
      }
      if (cutLines) {
        g.save();
        g.strokeStyle = "rgba(120,120,120,.85)";
        g.lineWidth = Math.max(1, cm * 0.03);
        g.setLineDash([]);
        // corner marks sit 2 mm outside the artwork: a dashed box on the edge
        // would print its own grey line on the design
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
    const name = sections > 1
      ? `film-58cm-part${s + 1}of${sections}-${(hPx / cm).toFixed(0)}cm-300dpi.png`
      : `film-58x${usedCm.toFixed(0)}cm-300dpi.png`;
    await new Promise(res => c.toBlob(b => { savePng(b, name, dpi); res(); }, "image/png"));
    await new Promise(r => setTimeout(r, 350));
    }
  }
  toast(sections > 1 ? "الملفات نزلت" : "الملف نزل", 3000);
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
  $("c-manage").classList.remove("hidden");
  renderManage();
  $("c-manage").scrollIntoView({ behavior: "smooth", block: "start" });
}

function filmThumbFor(canvas) {
  const W = 96, H = Math.max(20, Math.round(W * canvas.height / canvas.width));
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
  stats.innerHTML = `
    <div class="stat"><b>${n}</b><span>${n === 1 ? "تصميم" : "تصاميم"}${pieces > n ? ` · ${pieces} نسخة` : ""}</span></div>
    <div class="stat"><b>${FILM_W} سم</b><span>عرض الفيلم</span></div>
    <div class="stat"><b>${usedCm ? usedCm.toFixed(1) + " سم" : "—"}</b><span>طول الفيلم المستخدم</span></div>
    <div class="stat"><b>${usedCm ? (waste * 100).toFixed(0) + "%" : "—"}</b><span>الهدر</span></div>`;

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
        <b><span data-num>${i + 1}. ${it.wCm} × ${it.hCm} سم</span></b>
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
  list.querySelectorAll("[data-up]").forEach(b => b.onclick = () => moveItem(b.dataset.up, -1));
  list.querySelectorAll("[data-down]").forEach(b => b.onclick = () => moveItem(b.dataset.down, +1));
  list.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    S.film = S.film.filter(x => x.id !== b.dataset.del);
    refreshFilmViews();
  });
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
    else { box.classList.add("hidden"); window.scrollTo({ top: 0, behavior: "smooth" }); }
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
  $("mngPdfOut").onclick = () => exportPdf();
  /* gap and rotation change the layout, so the preview has to redraw with them */
  $("mngGap").onchange = () => { $("gap").value = String(mngGap()); renderManage(); previewSoon(); };
  $("mngRot").onchange = () => { $("rot").value = mngRot() ? "1" : "0"; renderManage(); previewSoon(); };
  $("mngNest").onclick = () => manageExport();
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
  const { placed, usedCm, dpi } = S.sheet;
  busyShow("بنجهّز الـPDF ٣٠٠ DPI…");
  const sheet = await drawSheet(placed, usedCm, 300, "#ffffff", false);
  setBusy(50, "بنضغط الصورة");
  const blob = await new Promise(res => sheet.toBlob(res, "image/jpeg", 0.95));
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  setBusy(80, "بنكتب ملف الـPDF");
  const wPt = FILM_W * CM2PT, hPt = usedCm * CM2PT;
  const pdf = buildPdf(jpeg, sheet.width, sheet.height, wPt, hPt);
  saveBlob(new Blob([pdf], { type: "application/pdf" }), `film-58x${usedCm.toFixed(0)}cm-300dpi.pdf`);
  busyHide();
  toast(`الـPDF نزل: ${(wPt / 72 * 25.4).toFixed(0)} × ${(hPt / 72 * 25.4).toFixed(0)} مم — صورة ${sheet.width} × ${sheet.height} بكسل`, 5000);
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
  $("btnCutReset").onclick = () => { S.manualMask = null; S.tol = 28; S.innerBg = "auto"; $("tol").value = 28; $("tolVal").textContent = 28; $("innerBg").value = "auto"; requestCut(); };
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
  $("brushSize").oninput = () => { brushSize = +$("brushSize").value; };
  $("brushMode").onchange = () => { brushMode = $("brushMode").value; };
  const bi = $("brushImg");
  const paint = (e) => { if (!painting) return; const p = e.touches ? e.touches[0] : e; paintBrush(p.clientX, p.clientY); e.preventDefault(); };
  bi.addEventListener("pointerdown", (e) => { painting = true; paint(e); });
  bi.addEventListener("pointermove", paint);
  window.addEventListener("pointerup", () => { painting = false; });

  $("btnUpscale").onclick = doUpscale;
  $("qTarget").onchange = () => photoPanel();
  const doVectorSoon = (() => { let t = 0; return () => { clearTimeout(t); t = setTimeout(doVector, 220); }; })();
  $("kColors").oninput = () => { $("kVal").textContent = $("kColors").value; doVectorSoon(); };
  $("vsmooth").oninput = () => { $("vsmoothVal").textContent = $("vsmooth").value; doVector(); };
  $("btnVector").onclick = doVector;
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
  $("btnNest").onclick = doNest;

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
  window.addEventListener("beforeunload", (e) => {
    if (!(S.cut || S.V || (S.film && S.film.length))) return;
    e.preventDefault();
    e.returnValue = "";
    return "";
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();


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
  const a = cv(cropW, cropH), ag = ctx2(a);
  ag.fillStyle = "#111"; ag.fillRect(0, 0, cropW, cropH);
  ag.imageSmoothingQuality = "high";
  ag.drawImage(S.cut, 0, 0, tw, th);
  const b = cv(cropW, cropH), bg = ctx2(b);
  bg.fillStyle = "#111"; bg.fillRect(0, 0, cropW, cropH);
  bg.drawImage(up, 0, 0, tw, th);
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
  const cols = S.pal.filter(p => p.mapTo == null).length;
  const [bx, by, bw, bh] = S.V.bbox;
  const srcSide = Math.min(S.cut.width, S.cut.height);
  $("vecOut").innerHTML = `
    ${srcSide < 600 ? `<div class="err">مصدر التصميم صغير (<b>${srcSide}</b> بكسل في أقصر ضلع). الفيكتور بيتحسب على ${VEC_WORK_MAX} بكسل، بس التفاصيل اللي مش في الأصل مش هتظهر. لو عندك نسخة أكبر من اللوجو، ارفعها — ولو لأ، اطبع بمقاس أصغر.</div>` : ""}
    <div class="stats">
      <div class="stat"><b>${cols}</b><span>لون</span></div>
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
  $("sizeStats").innerHTML = `
    <div class="stat"><b>${wCm} × ${hCm} سم</b><span>مقاس الطباعة</span></div>
    <div class="stat"><b>${pxW} × ${pxH}</b><span>بكسل عند ٣٠٠ DPI</span></div>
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
  $("mockImg").src = c.toDataURL("image/jpeg", 0.92);
  S.mockCanvas = c;
  const wrap = $("mockWrap");
  const scale = wrap.clientWidth / c.width;
  const mb = $("mockBox");
  mb.classList.remove("hidden");
  mb.style.left = (box.x * scale) + "px";
  mb.style.top = (box.y * scale) + "px";
  mb.style.width = (box.w * scale) + "px";
  mb.style.height = (box.h * scale) + "px";
  $("mockTag").textContent = `${S.design.wCm} × ${S.design.hCm} سم`;
  const id = S.mock.id;
  const name = MOCKS[id] ? MOCKS[id].name : "صورتك";
  $("mockHint").innerHTML = `معاينة على <b>${name}</b> — مقاس ${sizeLabel(S.size)}، ${PLACE_LABEL[S.place]}. اسحب التصميم بإصبعك لتغيير مكانه، والدايرة تحت لتصغيره وتكبيره.`;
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

async function addToFilm() {
  if (!S.design) return;
  const item = {
    id: "d" + Date.now() + Math.round(Math.random() * 999),
    kind: S.mode === "vector" ? "vector" : "raster",
    svg: S.mode === "vector" ? S.svg : null,
    raster: S.mode === "vector" ? null : (S.photoUp || S.cut),
    wCm: S.design.wCm, hCm: S.design.hCm,
    sizeName: S.size, place: S.place,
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
    const area = AREAS[sel.value][it.place];
    const asp = it.wCm / it.hCm;
    const [w, h] = fitIn(Math.min(area[0], PRESS_MAX), Math.min(area[1], PRESS_MAX), asp);
    it.wCm = w; it.hCm = h;
    renderFilm();
  });
  const editCm = (input, which) => {
    input.onchange = () => {
      const it = S.film.find(x => x.id === (input.dataset.w || input.dataset.h));
      if (!it) return;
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

async function doNest() {
  if (!S.film.length) { toast("أضف تصميم للفيلم الأول"); return; }
  const gap = Math.max(0, parseFloat($("gap").value) || 0);
  const rot = $("rot").value === "1";
  $("btnNest").innerHTML = `<span class="spinner"></span>بيرتّب…`;
  await new Promise(r => setTimeout(r, 30));
  const res = nestAll(S.film, gap, rot);
  if (!res) { $("nestOut").innerHTML = `<div class="err">التصاميم كبيرة على عرض الفيلم (٥٨ سم).</div>`; $("btnNest").textContent = "رتّب الفيلم ونزّل الملف"; return; }
  const usedCm = res.used + 2 * MARGIN;
  const dpi = 300;
  const pxW = Math.round(FILM_W / 2.54 * dpi), pxH = Math.round(usedCm / 2.54 * dpi);
  const area = res.placed.reduce((a, p) => a + p.wCm * p.hCm, 0);
  const waste = 1 - area / (FILM_W * usedCm);
  const MAX_PX = 42e6;
  const sections = Math.max(1, Math.ceil((pxW * pxH) / MAX_PX));
  const secH = Math.ceil(pxH / sections);
  S.sheet = { usedCm, dpi, sections, pxW, pxH, placed: res.placed, waste };
  const preview = await drawSheet(res.placed, usedCm, Math.min(dpi, 60), false, true);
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
    <p class="hint">عرض الفيلم ٥٨ سم، والملف النهائي ${pxW} × ${pxH} بكسل${sections > 1 ? ` — هينزل <b>${sections} ملفات</b> كل واحد بطول ${(usedCm / sections).toFixed(1)} سم (حد الموبايل للصورة الواحدة)` : ""}.</p>`;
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

async function drawSheet(placed, usedCm, dpi, withBg, forPreview) {
  const W = Math.max(1, Math.round(FILM_W / 2.54 * dpi)), H = Math.max(1, Math.round(usedCm / 2.54 * dpi));
  const c = cv(W, H), g = ctx2(c);
  if (withBg !== false) { g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H); }
  const cm = dpi / 2.54;
  for (const p of placed) {
    const x = p.x * cm, y = (p.y + MARGIN) * cm, w = p.wCm * cm, h = p.hCm * cm;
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
  const { placed, usedCm, dpi, sections } = S.sheet;
  const cutLines = $("cutLines").checked;
  const totalPx = Math.round(usedCm / 2.54 * dpi);
  const secPx = Math.ceil(totalPx / sections);
  const pxW = Math.round(FILM_W / 2.54 * dpi);
  const cm = dpi / 2.54;
  for (let s = 0; s < sections; s++) {
    const y0 = s * secPx, hPx = Math.min(secPx, totalPx - y0);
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
      const x = p.x * cm, y = (p.y + MARGIN) * cm - y0, w = p.wCm * cm, h = p.hCm * cm;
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
        g.setLineDash([cm * 0.3, cm * 0.2]);
        g.strokeRect(x, y, w, h);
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

function renderManage() {
  const list = $("mngList"), stats = $("mngStats");
  const n = S.film.length;
  const gap = mngGap(), rot = mngRot();
  let usedCm = 0, placed = null;
  if (n) {
    const res = nestAll(S.film, gap, rot);
    if (res) { placed = res.placed; usedCm = res.used + 2 * MARGIN; }
  }
  const area = placed ? placed.reduce((a, p) => a + p.wCm * p.hCm, 0) : 0;
  const waste = usedCm ? 1 - area / (FILM_W * usedCm) : 0;
  stats.innerHTML = `
    <div class="stat"><b>${n}</b><span>${n === 1 ? "تصميم" : "تصاميم"}</span></div>
    <div class="stat"><b>${FILM_W} سم</b><span>عرض الفيلم</span></div>
    <div class="stat"><b>${usedCm ? usedCm.toFixed(1) + " سم" : "—"}</b><span>طول الفيلم المستخدم</span></div>
    <div class="stat"><b>${usedCm ? (waste * 100).toFixed(0) + "%" : "—"}</b><span>الهدر</span></div>`;

  if (!n) {
    list.innerHTML = `<p class="hint">الفيلم فاضي. اضغط «أضف تصميم جاهز من الجهاز» وتقدر تضيف أكتر من صورة مرة واحدة.</p>`;
    $("mngHint").textContent = "";
    return;
  }
  list.innerHTML = S.film.map((it, i) => `
    <div class="mng-item" data-id="${it.id}">
      <div class="thumb"><img src="${it.thumb}" alt=""></div>
      <div class="mng-meta">
        <b><span data-num>${i + 1}</span>. <span data-num>${it.wCm} × ${it.hCm}</span> سم</b>
        <span>${PLACE_LABEL[it.place]} · ${sizeLabel(it.sizeName)} · ${it.kind === "vector" ? "فيكتور" : "صورة"}</span>
      </div>
      <div class="mng-ctl">
        <button data-up="${it.id}" title="قدّم">▲</button>
        <button data-down="${it.id}" title="أخّر">▼</button>
        <span class="mng-size"><input type="number" data-w="${it.id}" value="${it.wCm}" min="2" max="${PRESS_MAX}" step="0.5"><i>×</i><input type="number" data-h="${it.id}" value="${it.hCm}" min="2" max="${PRESS_MAX}" step="0.5"></span>
        <button class="del" data-del="${it.id}" title="احذف">✕</button>
      </div>
    </div>`).join("");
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
  const editCm = (input, which) => {
    input.onchange = () => {
      const it = find(input.dataset.w || input.dataset.h);
      if (!it) return;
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
  const res = nestAll(S.film, mngGap(), mngRot());
  if (!res) {
    box.innerHTML = `<p class="hint" style="color:#8b2a20">مش قادر يرتّب الفيلم — في تصميم أكبر من عرض الفيلم (${FILM_W} سم).</p>`;
    return;
  }
  const usedCm = res.used + 2 * MARGIN;
  const token = ++previewToken;
  /* a small render of the same sheet the export writes */
  const c = await drawSheet(res.placed, usedCm, 42, true, false);
  if (token !== previewToken) return;
  const url = c.toDataURL("image/jpeg", 0.86);
  box.innerHTML = `<div class="film-preview"><img src="${url}" alt="معاينة الفيلم قبل التصدير"></div>
    <p class="hint">ده شكل الفيلم قبل التصدير: <b>${FILM_W} × ${usedCm.toFixed(1)} سم</b> — ${res.placed.length} تصميم. الملف النهائي هينزل بنفس الترتيب ده ٣٠٠ DPI.</p>`;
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
      const asp = c.width / c.height;
      let wCm = Math.min(MNG_DEFAULT_W, area.w, PRESS_MAX);
      let hCm = wCm / asp;
      if (hCm > Math.min(area.h, PRESS_MAX)) { hCm = Math.min(area.h, PRESS_MAX); wCm = hCm * asp; }
      S.film.push({
        id: "d" + Date.now() + Math.round(Math.random() * 999),
        kind: "raster", svg: null, raster: c,
        wCm: +wCm.toFixed(1), hCm: +hCm.toFixed(1),
        sizeName: S.size, place: S.place,
        thumb: filmThumbFor(c),
      });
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
  $("mngGap").onchange = () => { $("gap").value = String(mngGap()); renderManage(); };
  $("mngRot").onchange = () => { $("rot").value = mngRot() ? "1" : "0"; renderManage(); };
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
      wCm, hCm, sizeName: S.size, place: S.place,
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
  const sheet = await drawSheet(placed, usedCm, 300, true, false);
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
  // the manual size field is the one that decides; the per-size area only fills it in
  $("preset").value = "custom";
  $("customRow").classList.remove("hidden");
  const a = curArea();
  $("cw").value = a.w; $("ch").value = a.h;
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
    if ($("preset").value === "custom") fillManualFromArea();
    updateDesign();
  };
  $("placeSel").onchange = () => {
    S.place = $("placeSel").value;
    if (S.mock.id.startsWith("model") || S.mock.id.startsWith("flat")) {
      S.mock.id = (S.mock.id.split("-")[0]) + "-" + S.place;
      buildMockThumbs();
    }
    updateDesign();
  };
  $("preset").onchange = () => {
    $("customRow").classList.toggle("hidden", $("preset").value !== "custom");
    updateDesign();
  };
  $("cw").onchange = () => updateDesign();
  $("ch").onchange = () => updateDesign();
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
  window.addEventListener("beforeunload", (e) => {
    if (!(S.cut || S.V || (S.film && S.film.length))) return;
    e.preventDefault();
    e.returnValue = "";
    return "";
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();


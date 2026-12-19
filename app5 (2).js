function DTFX_filterToMainCluster(mask, W, H, grow, garment){
  const n=W*H, seen=new Uint8Array(n), comps=[];
  const stack=[];
  for(let i=0;i<n;i++){
    if(!mask[i]||seen[i]) continue;
    stack.length=0; stack.push(i); seen[i]=1;
    let minx=1e9,maxx=-1e9,miny=1e9,maxy=-1e9,cnt=0,sx=0,sy=0; const pix=[];
    while(stack.length){
      const p=stack.pop(); const px=p%W, py=(p-px)/W;
      pix.push(p); cnt++; sx+=px; sy+=py;
      if(px<minx)minx=px; if(px>maxx)maxx=px; if(py<miny)miny=py; if(py>maxy)maxy=py;
      for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx2=px+d[0], ny2=py+d[1];
        if(nx2<0||ny2<0||nx2>=W||ny2>=H) continue;
        const q=ny2*W+nx2;
        if(mask[q]&&!seen[q]){ seen[q]=1; stack.push(q); }
      }
    }
    let onGarment=0;
    if(garment) for(const p of pix) if(garment[p]) onGarment++;
    if(garment && onGarment/Math.max(1,cnt) < 0.70) continue;
    comps.push({pix,cnt,cx:sx/cnt,cy:sy/cnt,minx,maxx,miny,maxy});
  }
  if(!comps.length) return {mask, bbox:[0,0,W-1,H-1]};
  comps.sort((a,b)=>b.cnt-a.cnt);
  const main=comps[0];
  const bw=main.maxx-main.minx, bh=main.maxy-main.miny;
  const g=grow===undefined?0.10:grow;
  const gx0=main.minx-bw*g, gx1=main.maxx+bw*g, gy0=main.miny-bh*g, gy1=main.maxy+bh*g;
  const out=new Uint8Array(n);
  let minx=1e9,maxx=-1e9,miny=1e9,maxy=-1e9;
  for(const c of comps){
    if(!(c.cx>=gx0&&c.cx<=gx1&&c.cy>=gy0&&c.cy<=gy1)) continue;
    for(const p of c.pix) out[p]=1;
    if(c.minx<minx)minx=c.minx; if(c.maxx>maxx)maxx=c.maxx;
    if(c.miny<miny)miny=c.miny; if(c.maxy>maxy)maxy=c.maxy;
  }
  return {mask:out, bbox:[minx,miny,maxx,maxy]};
}

function DTFX_subjectMask(rgba, W, H, opts={}){
  const n=W*H;
  const r=new Float32Array(n), g=new Float32Array(n), b=new Float32Array(n);
  for(let i=0;i<n;i++){ r[i]=rgba[i*4]/255; g[i]=rgba[i*4+1]/255; b[i]=rgba[i*4+2]/255; }
  const mx=new Float32Array(n), sat=new Float32Array(n);
  for(let i=0;i<n;i++){ const M=Math.max(r[i],g[i],b[i]), m=Math.min(r[i],g[i],b[i]);
    mx[i]=M; sat[i]= M>0?(M-m)/M:0; }
  const coarse=new Uint8Array(n);
  for(let i=0;i<n;i++) coarse[i]=((sat[i]>0.25&&mx[i]>0.25)||mx[i]<0.55)?1:0;
  const w=new Float32Array(n);
  for(let i=0;i<n;i++) w[i]=coarse[i]?0:1;
  const ill=DTFX_fieldEstimate([r,g,b],w,W,H,opts.block||8);
  const fr=new Float32Array(n),fg=new Float32Array(n),fb=new Float32Array(n);
  for(let i=0;i<n;i++){
    fr[i]=Math.min(r[i]/Math.max(ill[0][i],1e-3),1.2);
    fg[i]=Math.min(g[i]/Math.max(ill[1][i],1e-3),1.2);
    fb[i]=Math.min(b[i]/Math.max(ill[2][i],1e-3),1.2);
  }
  const mask=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const M=Math.max(fr[i],fg[i],fb[i]), m=Math.min(fr[i],fg[i],fb[i]);
    const s= M>0?(M-m)/M:0;
    mask[i]=((s>0.18&&M>0.15)||M<0.55)?1:0;
  }
  const sm=new Float32Array(n);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){
    let acc=0,cnt=0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
      const yy=y+dy,xx=x+dx; if(yy<0||xx<0||yy>=H||xx>=W) continue; acc+=mask[yy*W+xx]; cnt++;
    }
    sm[y*W+x]=acc/cnt;
  }
  for(let i=0;i<n;i++) mask[i]= sm[i]>0.4?1:0;
  const seen=new Uint8Array(n), stack=[];
  for(let i=0;i<n;i++){
    if(!mask[i]||seen[i]) continue;
    stack.length=0; stack.push(i); seen[i]=1; const comp=[i];
    while(stack.length){
      const p=stack.pop(); const px=p%W, py=(p-px)/W;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx2=px+dx, ny2=py+dy; if(nx2<0||ny2<0||nx2>=W||ny2>=H) continue;
        const q=ny2*W+nx2;
        if(mask[q]&&!seen[q]){ seen[q]=1; stack.push(q); comp.push(q); }
      }
    }
    if(comp.length<6) for(const p of comp) mask[p]=0;
  }
  const garment = opts.garment || DTFX_autoGarment(mx, sat, W, H);
  for(let i=0;i<n;i++) if(!garment[i]) mask[i]=0;
  const kept=DTFX_filterToMainCluster(mask, W, H, opts.grow, garment);
  return {mask:kept.mask, w:W, h:H, bbox:kept.bbox, garment};
}

function DTFX_extract(rgba, W, H, opts={}){
  const t0=Date.now(); const T={};
  const n=W*H;
  const r=new Float32Array(n), g=new Float32Array(n), b=new Float32Array(n);
  for(let i=0;i<n;i++){ r[i]=rgba[i*4]/255; g[i]=rgba[i*4+1]/255; b[i]=rgba[i*4+2]/255; }
  const mx=new Float32Array(n), sat=new Float32Array(n);
  for(let i=0;i<n;i++){ const M=Math.max(r[i],g[i],b[i]), m=Math.min(r[i],g[i],b[i]);
    mx[i]=M; sat[i]= M>0? (M-m)/M : 0; }

  // 1) coarse ink mask
  const coarse=new Uint8Array(n);
  for(let i=0;i<n;i++) coarse[i]= ((sat[i]>0.25&&mx[i]>0.25)||mx[i]<0.55)?1:0;
  T.coarse=Date.now()-t0;

  // 2) illumination field from non-ink pixels
  const w=new Float32Array(n);
  for(let i=0;i<n;i++) w[i]= coarse[i]?0:1;
  const t1=Date.now();
  const ill=DTFX_fieldEstimate([r,g,b], w, W, H, opts.block||8);
  T.illum=Date.now()-t1;

  // 3) flatten
  const fr=new Float32Array(n), fg=new Float32Array(n), fb=new Float32Array(n);
  for(let i=0;i<n;i++){
    fr[i]=Math.min(r[i]/Math.max(ill[0][i],1e-3),1.2);
    fg[i]=Math.min(g[i]/Math.max(ill[1][i],1e-3),1.2);
    fb[i]=Math.min(b[i]/Math.max(ill[2][i],1e-3),1.2);
  }
  T.flat=Date.now()-t1;

  // 4) final mask on flattened image
  const t2=Date.now();
  let mask=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const M=Math.max(fr[i],fg[i],fb[i]), m=Math.min(fr[i],fg[i],fb[i]);
    const s= M>0? (M-m)/M : 0;
    mask[i]= ((s>0.18&&M>0.15)||M<0.55)?1:0;
  }
  // light smooth: 3x3 box then threshold
  const sm=new Float32Array(n);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){
    let acc=0,cnt=0;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
      const yy=y+dy,xx=x+dx; if(yy<0||xx<0||yy>=H||xx>=W) continue;
      acc+=mask[yy*W+xx]; cnt++;
    }
    sm[y*W+x]=acc/cnt;
  }
  for(let i=0;i<n;i++) mask[i]= sm[i]>0.4?1:0;
  // drop tiny islands (<6 px)
  const seen=new Uint8Array(n); const stack=[];
  for(let i=0;i<n;i++){
    if(!mask[i]||seen[i]) continue;
    stack.length=0; stack.push(i); seen[i]=1; const comp=[i];
    while(stack.length){
      const p=stack.pop(); const px=p%W, py=(p-px)/W;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        const nx2=px+dx, ny2=py+dy; if(nx2<0||ny2<0||nx2>=W||ny2>=H) continue;
        const q=ny2*W+nx2;
        if(mask[q]&&!seen[q]){ seen[q]=1; stack.push(q); comp.push(q); }
      }
    }
    if(comp.length<6) for(const p of comp) mask[p]=0;
  }
  let autoBBox=null;
  if(opts.mask){ for(let i=0;i<n;i++) mask[i]=opts.mask[i]?1:0; }
  else {
    const garment = opts.garment || DTFX_autoGarment(mx, sat, W, H);
    for(let i=0;i<n;i++) if(!garment[i]) mask[i]=0;
    const kept=DTFX_filterToMainCluster(mask,W,H,opts.grow,garment); mask=kept.mask; autoBBox=kept.bbox;
  }
  T.mask=Date.now()-t2;

  // 5) k-means k=3 on masked pixels
  const t3=Date.now();
  const idxs=[]; for(let i=0;i<n;i++) if(mask[i]) idxs.push(i);
  const px=idxs.map(i=>[fr[i],fg[i],fb[i]]);
  const seeds=opts.seeds||[[0.95,0.45,0.25],[0.06,0.06,0.06],[0.98,0.85,0.80]];
  const {cent,lab}=DTFX_kmeans(px, seeds.length, seeds, opts.iters||15);
  T.DTFX_kmeans=Date.now()-t3;

  // 6) assign + per-layer colour from eroded core (median)
  const t4=Date.now();
  const label=new Int8Array(n).fill(-1);
  idxs.forEach((i,j)=>{ label[i]=lab[j]; });
  const layers=[];
  for(let c=0;c<seeds.length;c++){
    const m=new Uint8Array(n);
    for(const i of idxs) if(label[i]===c) m[i]=1;
    const core=DTFX_erode(m,W,H,2);
    let use=core; let cnt=0; for(let i=0;i<n;i++) cnt+=core[i];
    if(cnt<200) use=m;
    const cr=[],cg=[],cb=[];
    for(let i=0;i<n;i++) if(use[i]){ cr.push(fr[i]); cg.push(fg[i]); cb.push(fb[i]); }
    const med=a=>{ if(!a.length) return 0; a.sort((p,q)=>p-q); return a[a.length>>1]; };
    const col=[med(cr),med(cg),med(cb)];
    // trace on downscaled mask
    const scale=Math.min(1, (opts.traceMax||700)/Math.max(W,H));
    let tw=Math.max(8,Math.round(W*scale)), th=Math.max(8,Math.round(H*scale));
    const small=new Uint8Array(tw*th);
    for(let y=0;y<th;y++) for(let x=0;x<tw;x++){
      const sx=Math.min(W-1,Math.floor(x/scale)), sy=Math.min(H-1,Math.floor(y/scale));
      small[y*tw+x]=m[sy*W+sx];
    }
    const polys=DTFX_contours(small,tw,th,8);
    const inv=1/scale;
    const paths=polys.map(p=>{
      let ring=p;
      if(ring.length>2 && ring[0][0]===ring[ring.length-1][0] && ring[0][1]===ring[ring.length-1][1]) ring=ring.slice(0,-1);
      if(ring.length<3) return [];
      // rotate to the point farthest from the ring centroid so DP has a real chord
      let cx=0,cy=0; for(const [x,y] of ring){cx+=x;cy+=y;} cx/=ring.length; cy/=ring.length;
      let far=0,fd=-1;
      for(let i=0;i<ring.length;i++){ const d=(ring[i][0]-cx)**2+(ring[i][1]-cy)**2; if(d>fd){fd=d;far=i;} }
      const rot=ring.slice(far).concat(ring.slice(0,far));
      const sm=DTFX_smoothRing(rot, opts.smoothWin===undefined?2:opts.smoothWin);
      const simp=DTFX_dp(sm, opts.dpEps===undefined?1.1:opts.dpEps);
      const scaled=simp.map(([x,y])=>[ (x/2)*inv, (y/2)*inv ]);
      return scaled.length>=3? scaled : [];
    });
    layers.push({color:col.map(v=>DTFX_clamp(v,0,1)), paths, area:cnt});
  }
  T.total=Date.now()-t0;
  return {layers, bbox:autoBBox, stats:{...T, maskFrac: idxs.length/n, px: idxs.length}};
}

function DTFX_layersToSVG(layers, W, H, opts={}){
  const parts=[];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  for(const L of layers){
    const hex='#'+L.color.map(v=>Math.round(DTFX_clamp(v,0,1)*255).toString(16).padStart(2,'0')).join('');
    let d='';
    for(const p of L.paths){
      if(p.length<3) continue;
      d+=DTFX_catmullPath(p);
    }
    parts.push(`<path fill="${hex}" fill-rule="evenodd" d="${d}"/>`);
  }
  parts.push('</svg>');
  return parts.join('\n');
}


/* ===== core.js ===== */
/* ================= helpers ================= */
const $ = (id) => document.getElementById(id);
function cv(w, h) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
function ctx2(c) { return c.getContext("2d", { willReadFrequently: true }); }
function loadImg(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("مش عارف أقرا الصورة")); im.src = src; });
}
function cloneCanvas(c) { const d = cv(c.width, c.height); ctx2(d).drawImage(c, 0, 0); return d; }
function hex2rgb(h) { h = (h || "#000").replace("#", ""); if (h.length === 3) h = h.split("").map(x => x + x).join(""); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function rgb2hex(r, g, b) { return "#" + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join(""); }
const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

function rgb2lab(r, g, b) {
  const f = (v) => { v /= 255; return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  let X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let Y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  let Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const h = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  X = h(X); Y = h(Y); Z = h(Z);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
const labDist = (a, b) => { const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2]; return Math.sqrt(dl * dl + da * da + db * db); };

function fitCanvas(img, maxSide) {
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = cv(img.width * s, img.height * s);
  const g = ctx2(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function dataOf(c) { return ctx2(c).getImageData(0, 0, c.width, c.height).data; }

/* ---------- edge-aware upscale: multi-step bicubic + unsharp ---------- */
function upscaleCanvas(src, tw, th, sharp) {
  let cur = src;
  while (cur.width < tw * 0.98 && cur.height < th * 0.98) {
    const nw = Math.min(tw, Math.round(cur.width * 1.6)), nh = Math.min(th, Math.round(cur.height * 1.6));
    const n = cv(nw, nh), g = ctx2(n);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.drawImage(cur, 0, 0, nw, nh);
    cur = n;
  }
  if (cur.width !== tw || cur.height !== th) {
    const n = cv(tw, th), g = ctx2(n);
    g.imageSmoothingQuality = "high";
    g.drawImage(cur, 0, 0, tw, th);
    cur = n;
  }
  return sharp > 0 ? unsharp(cur, sharp) : cur;
}

/* unsharp mask that respects alpha, so cut edges don't get a dark halo */
function unsharp(c, amount) {
  const w = c.width, h = c.height;
  const src = ctx2(c).getImageData(0, 0, w, h);
  const d = src.data;
  const rgb = new Float32Array(w * h * 3), a = new Float32Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    rgb[i * 3] = d[p]; rgb[i * 3 + 1] = d[p + 1]; rgb[i * 3 + 2] = d[p + 2];
    a[i] = d[p + 3] / 255;
  }
  const out = new Float32Array(rgb.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      for (let ch = 0; ch < 3; ch++) {
        let acc = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const j = yy * w + xx;
            acc += rgb[j * 3 + ch] * a[j]; cnt += a[j];
          }
        }
        const blur = cnt > 0 ? acc / cnt : rgb[i * 3 + ch];
        const v = rgb[i * 3 + ch] + amount * (rgb[i * 3 + ch] - blur);
        out[i * 3 + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  const o = ctx2(c).createImageData(w, h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    o.data[p] = out[i * 3]; o.data[p + 1] = out[i * 3 + 1]; o.data[p + 2] = out[i * 3 + 2];
    o.data[p + 3] = Math.round(a[i] * 255);
  }
  ctx2(c).putImageData(o, 0, 0);
  return c;
}

/* ---------- alpha helpers ---------- */
function boxBlurAlpha(a, w, h, r) {
  if (r <= 0) return a;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += a[y * w + Math.max(0, Math.min(w - 1, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / (2 * r + 1);
      acc += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.max(0, Math.min(h - 1, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/* keep the ink solid, ramp only the 1-2 px at the edge */
function featherAlpha(mask, w, h, px) {
  const src = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) src[i] = mask[i] ? 1 : 0;
  if (px <= 0) return src;
  const blurred = boxBlurAlpha(src, w, h, Math.max(1, Math.round(px)));
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    // inside stays 1 until the blur would eat it; outside gets a short ramp
    const b = blurred[i];
    out[i] = src[i] ? Math.min(1, 0.55 + b * 0.9) : Math.max(0, (b - 0.45) * 1.9);
  }
  return out;
}

/* binary morphology on a Uint8 mask */
function morphMask(m, w, h, r, dilate) {
  if (r <= 0) return m;
  let cur = m;
  for (let pass = 0; pass < r; pass++) {
    const n = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let hit = dilate ? 0 : 1;
      for (let dy = -1; dy <= 1 && (dilate ? !hit : hit); dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        const v = (yy < 0 || xx < 0 || yy >= h || xx >= w) ? 0 : cur[yy * w + xx];
        if (dilate && v) { hit = 1; break; }
        if (!dilate && !v) { hit = 0; break; }
      }
      n[i] = hit;
    }
    cur = n;
  }
  return cur;
}
/* 3x3 majority vote: removes single-pixel jaggies without eating thin strokes */
function medianMask(m, w, h, passes) {
  let cur = m;
  for (let p = 0; p < passes; p++) {
    const n = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let acc = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
        acc += cur[yy * w + xx]; cnt++;
      }
      n[y * w + x] = (acc * 2 > cnt) ? 1 : 0;
    }
    cur = n;
  }
  return cur;
}
function dropIslands(m, w, h, minPx) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!m[i] || seen[i]) continue;
    let sp = 0; stack[sp++] = i; seen[i] = 1;
    const comp = [i];
    while (sp) {
      const p = stack[--sp], px = p % w, py = (p - px) / w;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let k = 0; k < 4; k++) {
        const nx = px + nb[k][0], ny = py + nb[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (m[q] && !seen[q]) { seen[q] = 1; stack[sp++] = q; comp.push(q); }
      }
    }
    if (comp.length < minPx) for (const p of comp) m[p] = 0;
  }
  return m;
}

/* ---------- k-means palette in Lab ---------- */
function quantize(data, w, h, k, alphaMin) {
  const n = w * h;
  const lab = new Float32Array(n * 3), rgb = new Uint8ClampedArray(n * 3);
  const idx = [];
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (data[p + 3] < alphaMin) { lab[i * 3] = 0; continue; }
    const r = data[p], g = data[p + 1], b = data[p + 2];
    const L = rgb2lab(r, g, b);
    lab[i * 3] = L[0]; lab[i * 3 + 1] = L[1]; lab[i * 3 + 2] = L[2];
    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
    idx.push(i);
  }
  if (!idx.length) return { labels: new Int32Array(n).fill(-1), pal: [], idx: [] };
  // deterministic sampling for the seeds
  const step = Math.max(1, Math.floor(idx.length / 6000));
  const samples = [];
  for (let i = 0; i < idx.length; i += step) samples.push(idx[i]);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const cent = [];
  cent.push([lab[samples[Math.floor(rnd() * samples.length)] * 3], lab[samples[Math.floor(rnd() * samples.length)] * 3 + 1], lab[samples[Math.floor(rnd() * samples.length)] * 3 + 2]]);
  while (cent.length < k) {
    let best = null, bestD = -1;
    for (const s of samples) {
      const L = [lab[s * 3], lab[s * 3 + 1], lab[s * 3 + 2]];
      let d = Infinity;
      for (const c of cent) d = Math.min(d, labDist(L, c));
      if (d > bestD) { bestD = d; best = L; }
    }
    if (!best) break;
    cent.push(best);
  }
  const labels = new Int32Array(n).fill(-1);
  let assign = new Int32Array(samples.length);
  for (let it = 0; it < 12; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    for (let si = 0; si < samples.length; si++) {
      const s = samples[si];
      const L = [lab[s * 3], lab[s * 3 + 1], lab[s * 3 + 2]];
      let bi = 0, bd = Infinity;
      for (let c = 0; c < cent.length; c++) { const d = labDist(L, cent[c]); if (d < bd) { bd = d; bi = c; } }
      assign[si] = bi;
      sum[bi][0] += L[0]; sum[bi][1] += L[1]; sum[bi][2] += L[2]; sum[bi][3]++;
    }
    for (let c = 0; c < cent.length; c++) if (sum[c][3] > 0) cent[c] = [sum[c][0] / sum[c][3], sum[c][1] / sum[c][3], sum[c][2] / sum[c][3]];
  }
  // final assignment for every opaque pixel + colour means in RGB
  const cnt = new Array(cent.length).fill(0), acc = cent.map(() => [0, 0, 0]);
  for (const i of idx) {
    const L = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];
    let bi = 0, bd = Infinity;
    for (let c = 0; c < cent.length; c++) { const d = labDist(L, cent[c]); if (d < bd) { bd = d; bi = c; } }
    labels[i] = bi;
    cnt[bi]++; acc[bi][0] += rgb[i * 3]; acc[bi][1] += rgb[i * 3 + 1]; acc[bi][2] += rgb[i * 3 + 2];
  }
  const pal = [];
  for (let c = 0; c < cent.length; c++) {
    if (!cnt[c]) continue;
    pal.push({ id: pal.length, hex: rgb2hex(acc[c][0] / cnt[c], acc[c][1] / cnt[c], acc[c][2] / cnt[c]), n: cnt[c], on: true, mapTo: null });
  }
  return { labels, pal, idx, count: idx.length };
}

/* ---------- design rendering (vector or raster) at a pixel size ---------- */
function renderSvg(svg, wPx, hPx) {
  return new Promise((res) => {
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => {
      const c = cv(wPx, hPx), g = ctx2(c);
      g.imageSmoothingQuality = "high";
      g.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c);
    };
    im.onerror = () => { URL.revokeObjectURL(url); res(cv(wPx, hPx)); };
    im.src = url;
  });
}
function saveBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
function toast(msg, ms) {
  let t = $("__toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "__toast";
    t.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:96px;background:#17161a;color:#fff;padding:10px 16px;border-radius:12px;font-size:13.5px;z-index:99;max-width:90vw;text-align:center";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(t.__t);
  t.__t = setTimeout(() => { t.style.display = "none"; }, ms || 2600);
}


/* ===== cut.js ===== */
/* ================= background removal ================= */
const CUT_WORK_MAX = 2600;

function borderColors(data, w, h) {
  const ring = 3;
  const samples = [];
  const push = (x, y) => {
    const p = (y * w + x) * 4;
    if (data[p + 3] < 40) return;
    samples.push([data[p], data[p + 1], data[p + 2]]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < ring || y < ring || x >= w - ring || y >= h - ring) push(x, y);
    }
  }
  if (!samples.length) return [{ lab: [50, 0, 0], rgb: [128, 128, 128], share: 1 }];
  // k-means k=2 on the border, deterministic
  const labs = samples.map(s => rgb2lab(s[0], s[1], s[2]));
  let c0 = labs[0], c1 = labs[Math.floor(labs.length / 2)];
  const assign = new Int32Array(labs.length);
  for (let it = 0; it < 8; it++) {
    let s0 = [0, 0, 0, 0], s1 = [0, 0, 0, 0];
    for (let i = 0; i < labs.length; i++) {
      const d0 = labDist(labs[i], c0), d1 = labDist(labs[i], c1);
      const k = d0 <= d1 ? 0 : 1;
      assign[i] = k;
      const s = k === 0 ? s0 : s1;
      s[0] += labs[i][0]; s[1] += labs[i][1]; s[2] += labs[i][2]; s[3]++;
    }
    if (s0[3]) c0 = [s0[0] / s0[3], s0[1] / s0[3], s0[2] / s0[3]];
    if (s1[3]) c1 = [s1[0] / s1[3], s1[1] / s1[3], s1[2] / s1[3]];
  }
  const groups = [{ c: c0, n: 0, rgb: [0, 0, 0] }, { c: c1, n: 0, rgb: [0, 0, 0] }];
  for (let i = 0; i < labs.length; i++) {
    const g = groups[assign[i]];
    g.n++;
    g.rgb[0] += samples[i][0]; g.rgb[1] += samples[i][1]; g.rgb[2] += samples[i][2];
  }
  const out = [];
  for (const g of groups) {
    if (!g.n) continue;
    out.push({ lab: g.c, rgb: [g.rgb[0] / g.n, g.rgb[1] / g.n, g.rgb[2] / g.n], share: g.n / labs.length });
  }
  out.sort((a, b) => b.share - a.share);
  // drop a second "background" that is really the same colour (a shadow of it)
  const keep = [out[0]];
  for (let i = 1; i < out.length; i++) {
    if (out[i].share > 0.12 && labDist(out[i].lab, out[0].lab) > 12) keep.push(out[i]);
  }
  return keep;
}

/* returns { mask:Uint8Array, w, h, scale, bg } at work resolution */
function cutMask(work, opts) {
  const w = work.width, h = work.height, n = w * h;
  const data = dataOf(work);
  // already transparent? keep the alpha as the mask
  let transparent = 0;
  for (let i = 0; i < n; i += 7) if (data[i * 4 + 3] < 200) transparent++;
  if (transparent > n / 7 * 0.02) {
    const m = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = data[i * 4 + 3] > 110 ? 1 : 0;
    return { mask: m, w, h, bg: null, alphaSource: true };
  }
  const bgs = borderColors(data, w, h);
  const tol = opts.tol || 28;
  const bgMask = new Uint8Array(n);
  const labs = new Map();
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const key = (data[p] >> 3) << 10 | (data[p + 1] >> 3) << 5 | (data[p + 2] >> 3);
    let L = labs.get(key);
    if (!L) { L = rgb2lab(data[p], data[p + 1], data[p + 2]); labs.set(key, L); }
    let near = false;
    for (const bg of bgs) { if (labDist(L, bg.lab) < tol) { near = true; break; } }
    bgMask[i] = near ? 1 : 0;
  }
  // flood from the border so a bg-coloured patch inside the design is not lost
  const connected = new Uint8Array(n);
  const stack = new Int32Array(n);
  let sp = 0;
  const pushIf = (i) => { if (bgMask[i] && !connected[i]) { connected[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { pushIf(x); pushIf((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { pushIf(y * w); pushIf(y * w + w - 1); }
  while (sp) {
    const p = stack[--sp], px = p % w, py = (p - px) / w;
    if (px > 0) pushIf(p - 1);
    if (px < w - 1) pushIf(p + 1);
    if (py > 0) pushIf(p - w);
    if (py < h - 1) pushIf(p + w);
  }
  const bgLum = bgs[0] ? lumOf(bgs[0].rgb[0], bgs[0].rgb[1], bgs[0].rgb[2]) : 255;
  const inner = opts.innerBg || "auto";
  const punch = inner === "punch" || (inner === "auto" && bgLum < 90);
  const removed = punch ? bgMask : connected;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = removed[i] ? 0 : 1;
  dropIslands(mask, w, h, Math.max(12, Math.round(n * 0.0004)));
  return { mask, w, h, bg: bgs, bgLum };
}

/* cut canvas at full resolution: source pixels with the mask as alpha */
function applyCut(src, maskObj, featherPx) {
  const w = src.width, h = src.height;
  const out = cloneCanvas(src);
  const g = ctx2(out);
  const id = g.getImageData(0, 0, w, h);
  // resample the alpha from work resolution with smoothing
  const mw = maskObj.w, mh = maskObj.h;
  const soft = featherAlpha(maskObj.mask, mw, mh, featherPx * (mw / w) * 2);
  const mc = cv(mw, mh), mg = ctx2(mc);
  const mid = mg.createImageData(mw, mh);
  for (let i = 0; i < mw * mh; i++) {
    mid.data[i * 4] = 255; mid.data[i * 4 + 1] = 255; mid.data[i * 4 + 2] = 255;
    mid.data[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, soft[i])) * 255);
  }
  mg.putImageData(mid, 0, 0);
  const big = cv(w, h), bg2 = ctx2(big);
  bg2.imageSmoothingQuality = "high";
  bg2.drawImage(mc, 0, 0, w, h);
  const ad = bg2.getImageData(0, 0, w, h).data;
  // the background colour is still mixed into the soft edge pixels: pull it out,
  // otherwise a white fringe shows when the design is printed on a dark garment
  const bgc = (maskObj.bg && maskObj.bg[0] && maskObj.bg[0].rgb) || [255, 255, 255];
  for (let i = 0; i < w * h; i++) {
    const a = ad[i * 4 + 3] / 255;
    const p = i * 4;
    if (a > 0.02 && a < 0.985) {
      for (let ch = 0; ch < 3; ch++) {
        const v = (id.data[p + ch] - (1 - a) * bgc[ch]) / a;
        id.data[p + ch] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    id.data[p + 3] = Math.round(id.data[p + 3] * a);
  }
  g.putImageData(id, 0, 0);
  return out;
}

/* trim to the ink */
function trimCanvas(c) {
  const w = c.width, h = c.height, d = dataOf(c);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < x0 || y1 < y0) return { canvas: c, bbox: [0, 0, w - 1, h - 1] };
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
  const out = cv(x1 - x0 + 1, y1 - y0 + 1);
  ctx2(out).drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return { canvas: out, bbox: [x0, y0, x1, y1] };
}

/* ---- quality readout: how much of the background actually went ---- */
function bgResidueShare(c, bg) {
  const W = Math.min(260, c.width), H = Math.max(1, Math.round(W * c.height / c.width));
  const t = cv(W, H), g = ctx2(t);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  let solid = 0, near = 0;
  const lim = 46;
  for (let i = 0; i < W * H; i++) {
    if (d[i * 4 + 3] < 110) continue;
    solid++;
    const dr = d[i * 4] - bg[0], dg = d[i * 4 + 1] - bg[1], db = d[i * 4 + 2] - bg[2];
    if (Math.sqrt(dr * dr + dg * dg + db * db) < lim) near++;
  }
  return solid ? near / solid : 0;
}

function borderRemovedShare(c) {
  const g = ctx2(c), w = c.width, h = c.height;
  let seen = 0, gone = 0;
  const check = (x, y) => {
    const d = g.getImageData(x, y, 1, 1).data;
    seen++;
    if (d[3] < 40) gone++;
  };
  const stepX = Math.max(1, Math.floor(w / 120)), stepY = Math.max(1, Math.floor(h / 120));
  for (let x = 0; x < w; x += stepX) { check(x, 0); check(x, h - 1); }
  for (let y = 0; y < h; y += stepY) { check(0, y); check(w - 1, y); }
  return seen ? gone / seen : 1;
}

function countAlpha(c) {
  const d = dataOf(c);
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 110) n++;
  return n;
}


/* ===== vector.js ===== */
/* ================= vector build (path 2) ================= */
const VEC_WORK_MAX = 2200;   // trace at print-ish resolution, not 1200

function propagateLabels(labels, data, w, h, passes) {
  for (let p = 0; p < passes; p++) {
    let changed = 0;
    const next = labels.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (labels[i] >= 0) continue;
        if (data[i * 4 + 3] < 40) continue;
        const cnt = {};
        let best = -1, bn = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const l = labels[yy * w + xx];
          if (l < 0) continue;
          cnt[l] = (cnt[l] || 0) + 1;
          if (cnt[l] > bn) { bn = cnt[l]; best = l; }
        }
        if (best >= 0) { next[i] = best; changed++; }
      }
    }
    labels = next;
    if (!changed) break;
  }
  return labels;
}

/* trace the cut artwork into per-colour closed paths, once per (k, smooth) */
function buildVector(cut, k, smooth) {
  /* a small logo traced at its own size gives stepped letters when printed,
     so the source is raised to the tracing resolution first */
  const maxSide = Math.max(cut.width, cut.height);
  let work;
  if (maxSide < VEC_WORK_MAX) {
    const s = VEC_WORK_MAX / maxSide;
    work = upscaleCanvas(cut, Math.round(cut.width * s), Math.round(cut.height * s), 0.25);
  } else {
    work = fitCanvas(cut, VEC_WORK_MAX);
  }
  const w = work.width, h = work.height, n = w * h;
  const data = dataOf(work);
  const q = quantize(data, w, h, k, 220);
  // the soft edge pixels are still mixed with the background colour, so they get
  // the colour of the nearest solid ink instead of forming a fringe of their own
  const labels = propagateLabels(q.labels, data, w, h, 4);
  q.labels = labels;
  const layers = [];
  for (const p of q.pal) {
    let mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = (labels[i] === p.id) ? 1 : 0;
    // 1 px of growth closes the hairline between two neighbouring colours
    mask = morphMask(mask, w, h, 1, true);
    if (smooth >= 1) mask = medianMask(mask, w, h, 1);
    if (smooth >= 2) { mask = morphMask(mask, w, h, 1, false); mask = morphMask(mask, w, h, 1, true); }
    dropIslands(mask, w, h, Math.max(4, Math.round(n * 0.00002)));
    const polys = DTFX_contours(mask, w, h, 6);
    const win = smooth >= 2 ? 2 : 1;
    const eps = 0.6 + 0.35 * smooth;
    let d = "", area = 0;
    for (let ring of polys) {
      if (ring.length > 2 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring = ring.slice(0, -1);
      if (ring.length < 3) continue;
      let cx = 0, cy = 0;
      for (const [x, y] of ring) { cx += x; cy += y; }
      cx /= ring.length; cy /= ring.length;
      let far = 0, fd = -1;
      for (let i = 0; i < ring.length; i++) {
        const dd = (ring[i][0] - cx) ** 2 + (ring[i][1] - cy) ** 2;
        if (dd > fd) { fd = dd; far = i; }
      }
      const rot = ring.slice(far).concat(ring.slice(0, far));
      const sm = DTFX_smoothRing(rot, win);
      const simp = DTFX_dp(sm, eps);
      const pts = simp.map(([x, y]) => [x / 2, y / 2]);
      if (pts.length < 3) continue;
      d += DTFX_catmullPath(pts);
      let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9;
      for (const [x, y] of pts) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
      area += Math.max(0, (bx1 - bx0) * (by1 - by0));
    }
    if (!d) continue;
    layers.push({ id: p.id, hex: p.hex, share: p.n / q.count, d, area });
  }
  layers.sort((a, b) => b.area - a.area);
  // bbox of the artwork (ink only), from the cut alpha
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < x0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
  const bbox = [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  return { w, h, bbox, layers, pal: q.pal, k };
}

/* svg for a built vector; pal lets the UI recolour / merge without re-tracing */
function vectorSvg(V, pal, opts) {
  opts = opts || {};
  const [bx, by, bw, bh] = V.bbox;
  const byId = {};
  for (const p of (pal || V.pal)) byId[p.id] = p;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bx} ${by} ${bw} ${bh}" width="${bw}" height="${bh}">`];
  const visible = [];
  for (const L of V.layers) {
    const p = byId[L.id];
    if (!p || p.on === false) continue;
    let hex = p.hex;
    if (p.mapTo != null && byId[p.mapTo]) hex = byId[p.mapTo].hex;
    visible.push({ L, hex, hidden: !!(p.mapTo != null && byId[p.mapTo] && byId[p.mapTo].mapTo != null) });
  }
  if (opts.underbase) {
    // a white base under everything, for dark garments
    parts.push(`<g fill="#ffffff" stroke="#ffffff" stroke-width="2">${visible.map(v => `<path fill-rule="evenodd" d="${v.L.d}"/>`).join("")}</g>`);
  }
  for (const v of visible) {
    if (v.hidden) continue;
    parts.push(`<path fill="${v.hex}" fill-rule="evenodd" d="${v.L.d}"/>`);
  }
  parts.push("</svg>");
  return parts.join("");
}

/* resolve the palette after merges: returns entries that still own a colour */
function paletteFinal(pal) {
  const out = [];
  for (const p of pal) {
    if (p.mapTo != null) continue;
    if (p.on === false) continue;
    out.push(p);
  }
  return out;
}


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
/* adult chart = the official product page (garment width x length, cm).
   kids rows are a starting point — they are editable and flagged in the UI. */
const CHART = {
  M: { w: 60, h: 70 }, L: { w: 62, h: 74 },
  XL: { w: 62, h: 76 }, XXL: { w: 64, h: 77 },
};
const SIZE_ORDER = ["M", "L", "XL", "XXL"];
const PLACE_LABEL = { front: "صدر", back: "ضهر" };
const PRESS_MAX = 40;

function sizeLabel(s) { return s; }
function rawArea(s, pl) {
  const c = CHART[s];
  const back = Math.min(c.w - 30, 36);
  const front = back - 4;
  const hBack = 38 + 2 * Math.max(0, SIZE_ORDER.indexOf(s));
  const hFront = 30 + 2 * Math.max(0, SIZE_ORDER.indexOf(s));
  return pl === "front" ? [Math.max(8, front), hFront] : [Math.max(8, back), hBack];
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
const AREA_KEY = "yomachic_dtf_v2_areas";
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
    ink: countAlpha(t.canvas) / Math.max(1, t.canvas.width * t.canvas.height),
    gone: borderRemovedShare(t.canvas),
    residue: bgResidueShare(t.canvas, S.cutBg),
  };
  S.photoUp = null;
  renderCutPreview();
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

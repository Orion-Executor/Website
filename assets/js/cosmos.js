/* Orion — full-screen ASCII black-hole background.
   Inspired by the first black-hole simulation look (Luminet, 1978): a dark
   event horizon wrapped by a glowing violet accretion ring, rendered as a
   dithered ASCII character grid. The black hole rises from the hero horizon,
   moves to centre and the disk swirls as chapters scroll into view; callout
   pins are projected around the event horizon.
   Canvas 2D only, no WebGL, no dependencies. Built for weak machines: one
   cheap fillText per visible character cell, no blur filters, pauses when the
   tab is hidden, and can be frozen with the motion toggle. */
(function () {
  "use strict";

  var canvas = document.getElementById("cosmos");
  if (!canvas) return;

  var reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var toggle = document.getElementById("fxToggle");
  var STORE_KEY = "orion_fx_paused";

  function fallback() {
    document.documentElement.classList.add("no-gl");
  }

  var ctx = null;
  try {
    ctx = canvas.getContext("2d", { alpha: true });
  } catch (e) { ctx = null; }
  if (!ctx) { fallback(); return; }

  /* ---------- constants ---------- */
  var TAU = Math.PI * 2;
  var FOV = 34 * Math.PI / 180;
  var PLANET_R = 0.88;
  var RING_IN = 1.02, RING_OUT = 2.20;
  var DISK_IN = 1.16, DISK_OUT = 2.65;
  var DISK_COS = 0.32, DISK_PHI = -0.14;
  var TILT_Z = -0.18, TILT_X = 0.30;
  var STAR_COUNT = 110;
  var RAMP = " .:-=+*x#%@";
  var STAR_CHARS = ".`',";

  /* palette: deep indigo -> violet -> pale lavender highlight */
  var PLASMA_STOPS = [
    [30, 16, 72], [64, 38, 140], [100, 64, 205], [142, 96, 250],
    [176, 132, 255], [208, 178, 255], [244, 232, 255]
  ];
  var PLASMA_COLORS = [];
  for (var pc = 0; pc < 16; pc++) {
    var pt = pc / 15 * (PLASMA_STOPS.length - 1);
    var p0 = Math.floor(pt), p1 = Math.min(PLASMA_STOPS.length - 1, p0 + 1);
    var pf = pt - p0;
    var c0 = PLASMA_STOPS[p0], c1 = PLASMA_STOPS[p1];
    var pr = Math.round(c0[0] + (c1[0] - c0[0]) * pf);
    var pg = Math.round(c0[1] + (c1[1] - c0[1]) * pf);
    var pb = Math.round(c0[2] + (c1[2] - c0[2]) * pf);
    PLASMA_COLORS.push("rgba(" + pr + "," + pg + "," + pb + "," + (0.82 + 0.17 * (pc / 15)).toFixed(2) + ")");
  }
  var STAR_COLORS = ["rgb(126, 118, 176)", "rgb(170, 162, 230)", "rgb(96, 90, 148)"];

  /* ---------- deterministic random ---------- */
  var seed = 20261229;
  function rnd() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  /* ---------- mat4 (column-major) ---------- */
  function m4() { return new Float32Array(16); }
  function ident(o) {
    o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = 1; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = 1; o[11] = 0;
    o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
  }
  function mul(o, a, b) {
    for (var c = 0; c < 4; c++) {
      var b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return o;
  }
  function trans(o, x, y, z) { ident(o); o[12] = x; o[13] = y; o[14] = z; return o; }
  function rotX(o, a) { var c = Math.cos(a), s = Math.sin(a); ident(o); o[5] = c; o[6] = s; o[9] = -s; o[10] = c; return o; }
  function rotY(o, a) { var c = Math.cos(a), s = Math.sin(a); ident(o); o[0] = c; o[2] = -s; o[8] = s; o[10] = c; return o; }
  function rotZ(o, a) { var c = Math.cos(a), s = Math.sin(a); ident(o); o[0] = c; o[1] = s; o[4] = -s; o[5] = c; return o; }
  function perspective(o, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    ident(o);
    o[0] = f / aspect; o[5] = f;
    o[10] = (far + near) * nf; o[11] = -1;
    o[14] = 2 * far * near * nf; o[15] = 0;
    return o;
  }
  function lookAt(o, eye, center, up) {
    var z0 = eye[0] - center[0], z1 = eye[1] - center[1], z2 = eye[2] - center[2];
    var len = 1 / Math.sqrt(z0 * z0 + z1 * z1 + z2 * z2);
    z0 *= len; z1 *= len; z2 *= len;
    var x0 = up[1] * z2 - up[2] * z1, x1 = up[2] * z0 - up[0] * z2, x2 = up[0] * z1 - up[1] * z0;
    len = Math.sqrt(x0 * x0 + x1 * x1 + x2 * x2);
    if (!len) { x0 = 0; x1 = 0; x2 = 0; } else { len = 1 / len; x0 *= len; x1 *= len; x2 *= len; }
    var y0 = z1 * x2 - z2 * x1, y1 = z2 * x0 - z0 * x2, y2 = z0 * x1 - z1 * x0;
    o[0] = x0; o[1] = y0; o[2] = z0; o[3] = 0;
    o[4] = x1; o[5] = y1; o[6] = z1; o[7] = 0;
    o[8] = x2; o[9] = y2; o[10] = z2; o[11] = 0;
    o[12] = -(x0 * eye[0] + x1 * eye[1] + x2 * eye[2]);
    o[13] = -(y0 * eye[0] + y1 * eye[1] + y2 * eye[2]);
    o[14] = -(z0 * eye[0] + z1 * eye[1] + z2 * eye[2]);
    o[15] = 1;
    return o;
  }

  var tmpA = m4(), tmpB = m4(), tmpC = m4(), tmpD = m4();
  function scaleMat(o, s) { ident(o); o[0] = s; o[5] = s; o[10] = s; return o; }
  function pointOn(out, m, x, y, z) {
    out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    return out;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  /* scroll-driven pose: the black hole rises from the hero horizon, moves to
     screen center and the accretion disk swirls as chapters scroll into view */
  var KF = [
    /* p, scale, x, y, rot, tilt, fade — story chapters (p = 0 at story top) */
    [0.00, 1.66, 0.00, 0.00, 0.78, -0.10, 1.00],
    [0.24, 1.62, 0.00, 0.00, 1.78, 0.14, 1.00],
    [0.48, 1.57, 0.00, 0.00, 2.78, -0.12, 1.00],
    [0.74, 1.53, 0.00, 0.00, 3.65, 0.08, 1.00],
    [1.00, 1.41, 0.00, 0.00, 4.25, 0.00, 1.00]
  ];
  /* Starting pose at the top of the hero: small and low, then smoothly
     approaches the story-start pose as the hero scrolls away. */
  var HERO_POSE = { scale: 1.46, x: 0.00, y: -1.95, rot: -0.25, tilt: 0.00, fade: 1.00 };
  function sstep(t) { return t * t * (3 - 2 * t); }
  function poseAt(p) {
    var a = KF[0], b = KF[KF.length - 1];
    for (var i = 0; i < KF.length - 1; i++) {
      if (p >= KF[i][0] && p <= KF[i + 1][0]) { a = KF[i]; b = KF[i + 1]; break; }
    }
    var t = b[0] > a[0] ? sstep(clamp((p - a[0]) / (b[0] - a[0]), 0, 1)) : 0;
    return {
      scale: a[1] + (b[1] - a[1]) * t,
      x: a[2] + (b[2] - a[2]) * t,
      y: a[3] + (b[3] - a[3]) * t,
      rot: a[4] + (b[4] - a[4]) * t,
      tilt: a[5] + (b[5] - a[5]) * t,
      fade: a[6] + (b[6] - a[6]) * t
    };
  }
  var pose = poseAt(0), targetPose = poseAt(0);
  var fitScale = 1, fitX = 1;

  /* ---------- stars ---------- */
  var stars = [];
  for (var si = 0; si < STAR_COUNT; si++) {
    stars.push({
      u: rnd(),
      v: rnd(),
      ch: STAR_CHARS.charAt(Math.floor(rnd() * STAR_CHARS.length)),
      a: 0.14 + rnd() * 0.48,
      ph: rnd() * TAU,
      sp: 0.4 + rnd() * 1.5,
      col: Math.floor(rnd() * STAR_COLORS.length)
    });
  }

  /* ---------- state ---------- */
  var proj = m4(), view = m4();
  var aspect = 1, camR = 8.0;
  var lookX = 0, lookY = 0;
  var parYaw = 0, parPitch = 0, targetParYaw = 0, targetParPitch = 0;
  var raf = 0, running = false, paused = false;
  var t0 = nowMs();
  var lastNow = 0, lastDraw = 0;
  var currentT = 0;
  var viewW = 1280, viewH = 720, dpr = 1;
  var grid = { cols: 0, rows: 0, cw: 10, ch: 15, font: "600 14px 'Geist Mono', Consolas, monospace" };
  var wpoint = [0, 0, 0];
  var pCenter = { x: 0, y: 0, vz: 0, ok: false };
  var pEdge = { x: 0, y: 0, vz: 0, ok: false };
  var pPoint = { x: 0, y: 0, vz: 0, ok: false };
  var holeX = 0, holeY = 0, holeR = 0;
  var atlas = null, atlasCtx = null, atlasKey = "";
  var diskFront = [];

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function projectTo(wx, wy, wz, out) {
    var vx = view[0] * wx + view[4] * wy + view[8] * wz + view[12];
    var vy = view[1] * wx + view[5] * wy + view[9] * wz + view[13];
    var vz = view[2] * wx + view[6] * wy + view[10] * wz + view[14];
    var cx = proj[0] * vx + proj[4] * vy + proj[8] * vz + proj[12];
    var cy = proj[1] * vx + proj[5] * vy + proj[9] * vz + proj[13];
    var cw = proj[3] * vx + proj[7] * vy + proj[11] * vz + proj[15];
    if (cw <= 0.0001) { out.ok = false; return out; }
    out.x = (cx / cw * 0.5 + 0.5) * viewW;
    out.y = (1 - (cy / cw * 0.5 + 0.5)) * viewH;
    out.vz = vz;
    out.ok = true;
    return out;
  }
  function viewZ(wx, wy, wz) {
    return view[2] * wx + view[6] * wy + view[10] * wz + view[14];
  }

  /* ---------- ASCII renderer ---------- */
  function drawStars(t) {
    var cols = grid.cols, rows = grid.rows, cw = grid.cw, ch = grid.ch;
    var lastCol = -1, lastAlpha = -1;
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var col = Math.floor(s.u * cols);
      var row = Math.floor(s.v * rows);
      if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
      var tw = 0.55 + 0.45 * Math.sin(t * s.sp + s.ph);
      var alpha = s.a * tw;
      if (alpha < 0.06) continue;
      if (s.col !== lastCol) {
        ctx.fillStyle = STAR_COLORS[s.col];
        lastCol = s.col;
      }
      if (alpha !== lastAlpha) {
        ctx.globalAlpha = alpha;
        lastAlpha = alpha;
      }
      ctx.fillText(s.ch, (col + 0.5) * cw, (row + 0.5) * ch);
    }
    ctx.globalAlpha = 1;
  }

  function updateHole() {
    var cxw = pose.x * fitX, cyw = pose.y * fitScale;
    var s = pose.scale * fitScale;
    if (s <= 0.001) { holeR = 0; return false; }
    projectTo(cxw, cyw, 0, pCenter);
    projectTo(cxw + PLANET_R * s, cyw, 0, pEdge);
    if (!pCenter.ok || !pEdge.ok) { holeR = 0; return false; }
    holeX = pCenter.x;
    holeY = pCenter.y;
    holeR = Math.hypot(pEdge.x - holeX, pEdge.y - holeY);
    return holeR > 3;
  }

  /* Pre-render every (glyph, colour) pair once into an offscreen atlas.
     Per-cell rendering then becomes a plain 1:1 drawImage blit instead of
     thousands of fillText calls per frame. */
  function ensureAtlas() {
    var key = grid.cw + "x" + grid.ch + "|" + grid.font;
    if (atlas && atlasKey === key) return;
    atlasKey = key;
    var glyphs = RAMP.length;
    var colors = PLASMA_COLORS.length;
    var aw = grid.cw * glyphs, ah = grid.ch * colors;
    atlas = document.createElement("canvas");
    atlas.width = aw;
    atlas.height = ah;
    atlasCtx = atlas.getContext("2d");
    atlasCtx.font = grid.font;
    atlasCtx.textAlign = "center";
    atlasCtx.textBaseline = "middle";
    for (var ci = 0; ci < colors; ci++) {
      atlasCtx.fillStyle = PLASMA_COLORS[ci];
      for (var gi = 1; gi < glyphs; gi++) {
        atlasCtx.fillText(RAMP.charAt(gi), gi * grid.cw + grid.cw / 2, ci * grid.ch + grid.ch / 2);
      }
    }
  }
  function putGlyph(gi, ci, col, row) {
    ctx.drawImage(atlas, gi * grid.cw, ci * grid.ch, grid.cw, grid.ch,
      col * grid.cw, row * grid.ch, grid.cw, grid.ch);
  }

  /* Direct image of the thin accretion disk: a tilted 3D plane seen at a
     steep inclination. One pass computes both halves: the back half is blitted
     immediately (the black shadow later hides the overlap), while front cells
     are queued and drawn after the horizon + lensing. */
  function drawDiskPass(t) {
    diskFront.length = 0;
    if (holeR <= 3) return;
    var cols = grid.cols, rows = grid.rows, cw = grid.cw, ch = grid.ch;
    var R = holeR, sx = holeX, sy = holeY;
    var cosI = DISK_COS, ca = Math.cos(DISK_PHI), sa = Math.sin(DISK_PHI);
    var extX = DISK_OUT * R * Math.hypot(ca, cosI * sa) + 2;
    var extY = DISK_OUT * R * Math.hypot(sa, cosI * ca) + 2;
    var minCol = Math.max(0, Math.floor((sx - extX) / cw));
    var maxCol = Math.min(cols - 1, Math.ceil((sx + extX) / cw));
    var minRow = Math.max(0, Math.floor((sy - extY) / ch));
    var maxRow = Math.min(rows - 1, Math.ceil((sy + extY) / ch));
    if (minCol > maxCol || minRow > maxRow) return;

    var rampMax = RAMP.length - 1;
    var colorMax = PLASMA_COLORS.length - 1;

    for (var row = minRow; row <= maxRow; row++) {
      var y = (row + 0.5) * ch;
      var ny = -(y - sy) / R;
      var ny2 = ny * ny;
      for (var col = minCol; col <= maxCol; col++) {
        var x = (col + 0.5) * cw;
        var nx = (x - sx) / R;
        var u = nx * ca + ny * sa;
        var v = (nx * sa - ny * ca) / cosI;
        var isFront = v > 0;
        if (!isFront && nx * nx + ny2 < 0.985) continue;
        var d = Math.sqrt(u * u + v * v);
        if (d < DISK_IN || d > DISK_OUT) continue;

        var theta = Math.atan2(v, u);
        var radial = smoothstep(DISK_IN, DISK_IN + 0.10, d) *
          (1.0 - 0.40 * smoothstep(DISK_IN + 0.35, DISK_OUT, d));
        var innerGlow = 1.0 - smoothstep(DISK_IN, DISK_IN + 0.28, d);
        var sw = Math.sin(theta * 2.0 + d * 4.6 - t * 0.35) * 1.05
          + Math.sin(theta * 4.0 - d * 7.0 + t * 0.22) * 0.5;
        var f1 = Math.sin(d * 13.0 + sw + t * 0.15);
        var f2 = Math.sin(d * 6.0 - theta * 2.0 - t * 0.10);
        var f3 = Math.sin(d * 24.0 + theta * 5.0 + t * 0.08);
        var bands = 0.52 + 0.28 * f1 + 0.20 * f2 + 0.10 * f3;
        bands = smoothstep(0.08, 0.78, bands);
        var beaming = 0.70 + 0.30 * clamp(-u / (d + 0.0001), -1, 1);
        var gain = isFront ? 1.0 : 0.78;
        var lum = (0.30 + 1.05 * bands) * radial * beaming * gain;
        lum += innerGlow * beaming * gain * 0.75;
        var grain = (((col * 73856093) ^ (row * 19349663)) & 1023) / 1023;
        lum += (grain - 0.5) * 0.09;
        if (lum <= 0.035) continue;
        if (lum > 1.35) lum = 1.35;

        var ci = Math.floor(lum / 1.35 * PLASMA_COLORS.length);
        if (ci > colorMax) ci = colorMax;
        var chIdx = Math.floor(lum / 1.35 * rampMax);
        if (chIdx < 1) chIdx = 1;
        if (chIdx > rampMax) chIdx = rampMax;
        if (isFront) {
          diskFront.push(col | (row << 9) | (ci << 18) | (chIdx << 22));
        } else {
          putGlyph(chIdx, ci, col, row);
        }
      }
    }
  }

  function drawDiskFront() {
    for (var i = 0; i < diskFront.length; i++) {
      var p = diskFront[i];
      putGlyph((p >> 22) & 15, (p >> 18) & 15, p & 511, (p >> 9) & 511);
    }
  }

  /* Opaque event horizon + rim glow + lensed photon ring and upper/lower
     arches, evaluated in one pass over the cells around the shadow. */
  function drawHoleAndLensing(t) {
    if (holeR <= 3) return;
    var cols = grid.cols, rows = grid.rows, cw = grid.cw, ch = grid.ch;
    var R = holeR, sx = holeX, sy = holeY;

    ctx.beginPath();
    ctx.arc(sx, sy, R * 0.995, 0, TAU);
    ctx.fillStyle = "#050508";
    ctx.fill();

    var maxR = 1.72 * R;
    var minCol = Math.max(0, Math.floor((sx - maxR) / cw));
    var maxCol = Math.min(cols - 1, Math.ceil((sx + maxR) / cw));
    var minRow = Math.max(0, Math.floor((sy - maxR) / ch));
    var maxRow = Math.min(rows - 1, Math.ceil((sy + maxR) / ch));
    if (minCol > maxCol || minRow > maxRow) return;

    var rampMax = RAMP.length - 1;
    var colorMax = PLASMA_COLORS.length - 1;
    var dirX = -0.44, dirY = -0.60;
    var dirLen = Math.sqrt(dirX * dirX + dirY * dirY);
    dirX /= dirLen;
    dirY /= dirLen;

    for (var row = minRow; row <= maxRow; row++) {
      var y = (row + 0.5) * ch;
      var ny = -(y - sy) / R;
      var ny2 = ny * ny;
      for (var col = minCol; col <= maxCol; col++) {
        var x = (col + 0.5) * cw;
        var nx = (x - sx) / R;
        var r2 = nx * nx + ny2;
        if (r2 > 2.9584) continue;
        var r = Math.sqrt(r2);
        var lum;
        if (r < 1) {
          var rim = smoothstep(0.68, 0.99, r);
          rim *= rim;
          var dir = 0.35 + 0.65 * Math.max(0, nx * dirX + ny * dirY);
          var ang = Math.atan2(ny, nx);
          var swirl = Math.sin(ang * 3.0 + r * 14.0 - t * 0.16) * 0.5 + 0.5;
          var inner = smoothstep(0.30, 0.99, r) * (0.07 + 0.15 * swirl);
          lum = rim * dir * 1.9 + inner;
          var grain = (((col * 73856093) ^ (row * 19349663)) & 1023) / 1023;
          lum += (grain - 0.5) * 0.06;
        } else {
          if (r > 1.72) continue;
          var ang2 = Math.atan2(ny, nx);
          var sinA = ny / r;
          var top = sinA > 0 ? sinA : 0;
          var bot = sinA < 0 ? -sinA : 0;
          var tex = 0.62 + 0.38 * Math.sin(ang2 * 7.0 + r * 9.0 - t * 0.3);
          var photon = smoothstep(0.975, 1.005, r) * (1.0 - smoothstep(1.045, 1.10, r));
          var arcTop = smoothstep(1.03, 1.10, r) * (1.0 - smoothstep(1.36, 1.62, r)) * Math.pow(top, 1.15);
          var arcBot = smoothstep(1.03, 1.09, r) * (1.0 - smoothstep(1.20, 1.40, r)) * Math.pow(bot, 1.8);
          var leftB = 0.72 + 0.28 * clamp(-Math.cos(ang2), -1, 1);
          lum = photon * 1.05 * leftB
            + arcTop * (0.45 + 0.55 * tex) * 1.35 * leftB
            + arcBot * (0.45 + 0.55 * tex) * 0.82 * leftB;
          var grain2 = (((col * 73856093) ^ (row * 19349663)) & 1023) / 1023;
          lum += (grain2 - 0.5) * 0.07;
        }
        if (lum <= 0.035) continue;
        if (lum > 1.35) lum = 1.35;

        var ci = Math.floor(lum / 1.35 * PLASMA_COLORS.length);
        if (ci > colorMax) ci = colorMax;
        var chIdx = Math.floor(lum / 1.35 * rampMax);
        if (chIdx < 1) chIdx = 1;
        if (chIdx > rampMax) chIdx = rampMax;
        putGlyph(chIdx, ci, col, row);
      }
    }
  }

  function draw(t) {
    if (!ctx || canvas.width < 2 || canvas.height < 2) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.font = grid.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.globalAlpha = 1;

    var swayYaw = paused ? 0 : Math.sin(t * 0.13) * 0.14;
    var swayPitch = paused ? 0 : Math.sin(t * 0.085 + 1.1) * 0.028;
    var yaw = parYaw + swayYaw;
    var pitch = clamp(0.07 + parPitch + swayPitch, -0.35, 0.6);
    var cp = Math.cos(pitch);
    var ex = lookX + Math.sin(yaw) * cp * camR;
    var ey = lookY + Math.sin(pitch) * camR;
    var ez = Math.cos(yaw) * cp * camR;
    lookAt(view, [ex, ey, ez], [lookX, lookY, 0], [0, 1, 0]);
    perspective(proj, FOV, aspect, 0.1, 90);

    ensureAtlas();
    drawStars(t);
    if (updateHole()) {
      drawDiskPass(t);
      drawHoleAndLensing(t);
      drawDiskFront();
    }
  }

  /* ---------- framing + sizing ---------- */
  function setupGrid() {
    var cw = viewW < 640 ? 7 : (viewW < 1600 ? 8 : 9);
    var ch = Math.round(cw * 1.38);
    grid.cw = cw;
    grid.ch = ch;
    grid.cols = Math.ceil(viewW / cw);
    grid.rows = Math.ceil(viewH / ch);
    grid.font = "600 " + Math.max(8, Math.round(ch * 0.94)) + "px 'Geist Mono', 'Cascadia Mono', Consolas, monospace";
  }
  function resize() {
    viewW = Math.max(320, window.innerWidth || 1280);
    viewH = Math.max(320, window.innerHeight || 720);
    aspect = viewW / viewH;
    camR = 8.0;
    lookX = 0;
    lookY = 0;
    fitScale = aspect > 1.15 ? 1 : 0.62;
    fitX = aspect > 1.15 ? 1 : 0;
    dpr = 1;
    var bw = Math.round(viewW * dpr);
    var bh = Math.round(viewH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    setupGrid();
    updateScrollTarget();
    if (!running) draw(paused ? currentT : (nowMs() - t0) / 1000);
  }

  /* ---------- scroll-driven pose ---------- */
  var story = document.getElementById("story");
  var scrollCue = document.querySelector(".scroll-cue");
  var callouts = Array.prototype.slice.call(document.querySelectorAll(".callout"));
  var cardRects = [], calloutOn = [], storyVisible = false;
  function measureCards() {
    for (var i = 0; i < callouts.length; i++) {
      var el = callouts[i];
      cardRects[i] = {
        left: el.offsetLeft,
        top: el.offsetTop,
        right: el.offsetLeft + el.offsetWidth,
        bottom: el.offsetTop + el.offsetHeight
      };
    }
  }
  function updateScrollTarget() {
    if (!story) { targetPose = poseAt(0.5); return; }
    var r = story.getBoundingClientRect();
    var vh = window.innerHeight || 720;
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var storyTop = r.top + scrollY;
    var heroSpan = Math.max(1, storyTop);
    var span = Math.max(1, r.height - vh);
    var pre = clamp(scrollY / heroSpan, 0, 1);
    var p = clamp((scrollY - storyTop) / span, 0, 1);
    if (scrollCue) scrollCue.style.opacity = String(clamp(1 - pre * 2.4, 0, 1));
    storyVisible = r.bottom > 0 && r.top < vh;
    if (storyVisible) measureCards();

    /* Smooth approach through the hero: scale up and rise toward the story
       pose so the empty middle becomes a continuous zoom-in. */
    var start = poseAt(0);
    if (pre < 1) {
      var e = sstep(pre);
      targetPose = {
        scale: HERO_POSE.scale + (start.scale - HERO_POSE.scale) * e,
        x: HERO_POSE.x + (start.x - HERO_POSE.x) * e,
        y: HERO_POSE.y + (start.y - HERO_POSE.y) * e,
        rot: HERO_POSE.rot + (start.rot - HERO_POSE.rot) * e,
        tilt: HERO_POSE.tilt + (start.tilt - HERO_POSE.tilt) * e,
        fade: HERO_POSE.fade + (start.fade - HERO_POSE.fade) * e
      };
    } else {
      targetPose = poseAt(p);
    }
    for (var i = 0; i < callouts.length; i++) {
      var at = parseFloat(callouts[i].getAttribute("data-at") || "0");
      var on = p >= at;
      calloutOn[i] = on;
      callouts[i].classList.toggle("on", on);
    }
  }
  function snapPose() {
    pose.scale = targetPose.scale;
    pose.x = targetPose.x;
    pose.y = targetPose.y;
    pose.rot = targetPose.rot;
    pose.tilt = targetPose.tilt;
    pose.fade = targetPose.fade;
  }

  /* ---------- loop ---------- */
  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = (now - (lastNow || now)) / 1000;
    lastNow = now;
    var minGap = 1000 / 30 - 1.5;
    if (now - lastDraw < minGap) {
      raf = requestAnimationFrame(frame);
      return;
    }
    lastDraw = now;
    currentT = (now - t0) / 1000;
    var k = 1 - Math.pow(0.001, Math.min(0.05, Math.max(0.001, dt)));
    parYaw += (targetParYaw - parYaw) * k * 0.7;
    parPitch += (targetParPitch - parPitch) * k * 0.7;
    var pk = k * 0.85;
    pose.scale += (targetPose.scale - pose.scale) * pk;
    pose.x += (targetPose.x - pose.x) * pk;
    pose.y += (targetPose.y - pose.y) * pk;
    pose.rot += (targetPose.rot - pose.rot) * pk;
    pose.tilt += (targetPose.tilt - pose.tilt) * pk;
    pose.fade += (targetPose.fade - pose.fade) * pk;
    draw(currentT);
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (paused || running || raf) return;
    running = true;
    lastNow = nowMs();
    lastDraw = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  function setPaused(next, persist) {
    paused = !!next;
    if (toggle) {
      toggle.classList.toggle("paused", paused);
      toggle.setAttribute("aria-pressed", String(paused));
      toggle.setAttribute("aria-label", paused ? "Resume background motion" : "Pause background motion");
      toggle.title = paused ? "Resume background motion" : "Pause background motion";
    }
    if (paused) {
      stop();
      draw(currentT);
    } else {
      start();
    }
    if (persist) {
      try { localStorage.setItem(STORE_KEY, paused ? "1" : "0"); } catch (err) {}
    }
  }

  /* ---------- input ---------- */
  window.addEventListener("pointermove", function (e) {
    if (paused) return;
    var vw = window.innerWidth || 1, vh = window.innerHeight || 1;
    var nx = e.clientX / vw - 0.5, ny = e.clientY / vh - 0.5;
    targetParYaw = clamp(nx * 0.22, -0.12, 0.12);
    targetParPitch = clamp(-ny * 0.12, -0.05, 0.05);
  }, { passive: true });

  var resizePending = 0;
  window.addEventListener("resize", function () {
    if (resizePending) return;
    resizePending = requestAnimationFrame(function () {
      resizePending = 0;
      resize();
    });
  }, { passive: true });

  var scrollPending = 0;
  window.addEventListener("scroll", function () {
    updateScrollTarget();
    if (paused && !scrollPending) {
      scrollPending = requestAnimationFrame(function () {
        scrollPending = 0;
        snapPose();
        draw(currentT);
      });
    }
  }, { passive: true });

  /* ---------- lifecycle ---------- */
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else if (!paused) start();
  });

  if (toggle) {
    toggle.addEventListener("click", function () { setPaused(!paused, true); });
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      atlas = null;
      atlasKey = "";
      if (!running) draw(paused ? currentT : 0);
    });
  }

  var stored = null;
  try { stored = localStorage.getItem(STORE_KEY); } catch (err) {}
  var startPaused = reduceMotion || stored === "1";
  story = document.getElementById("story");
  updateScrollTarget();
  if (startPaused) snapPose();
  resize();
  if (toggle) setPaused(startPaused, false);
  if (startPaused) draw(0);
  else start();
})();

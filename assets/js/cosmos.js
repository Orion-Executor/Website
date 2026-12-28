/* Orion — interactive 3D cosmos hero.
   Ringed planet echoing the Orion mark, orbiting dust and moons, a comet on the
   logo's swoosh orbit, and the Orion constellation in the background.
   Raw WebGL1, no dependencies; pauses off-screen, honours reduced motion. */
(function () {
  "use strict";

  var canvas = document.getElementById("cosmos");
  var stage = document.getElementById("cosmosStage");
  if (!canvas || !stage) return;

  var readout = document.getElementById("cosmosReadout");
  var reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function fallback() { stage.classList.add("no-webgl"); }

  var gl = null;
  try {
    var ctxOpts = {
      alpha: true, antialias: false, depth: true, stencil: false,
      premultipliedAlpha: false, preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    };
    gl = canvas.getContext("webgl", ctxOpts) || canvas.getContext("experimental-webgl", ctxOpts);
  } catch (e) { gl = null; }
  if (!gl) { fallback(); return; }

  /* ---------- constants ---------- */
  var TAU = Math.PI * 2;
  var FOV = 34 * Math.PI / 180;
  var CAM_R = 8.0;
  var PLANET_R = 0.88;
  var HALO_R = 1.0;
  var RING_IN = 1.16, RING_OUT = 1.98;
  var SWOOSH_R = 2.2, SWOOSH_W = 0.055;
  var TILT_Z = -0.32, TILT_X = 0.34;
  var PLANET_X = 0.04, PLANET_Y = -0.03;
  var STAR_COUNT = 1100;
  var DUST_COUNT = 230;
  var TRAIL_COUNT = 34;
  var MAX_DPR = 1.5;

  /* ---------- deterministic random ---------- */
  var seed = 20261228;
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

  var tmpA = m4(), tmpB = m4(), tmpC = m4();
  /* T * Rz(TILT_Z) * Rx(TILT_X) * Ry(spin) — planet/ring tilt like the logo */
  function setTilt(out, tx, ty, tz, spin) {
    rotZ(tmpA, TILT_Z);
    rotX(tmpB, TILT_X);
    mul(tmpC, tmpA, tmpB);
    if (spin) {
      rotY(tmpA, spin);
      mul(tmpB, tmpC, tmpA);
    } else {
      tmpB.set(tmpC);
    }
    trans(tmpA, tx, ty, tz);
    mul(out, tmpA, tmpB);
    return out;
  }
  function pointOn(out, m, x, y, z) {
    out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    return out;
  }

  /* ---------- shaders ---------- */
  function compile(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("cosmos shader: " + log);
    }
    return sh;
  }
  function makeProgram(vsSrc, fsSrc, attribs) {
    var vs = compile(gl.VERTEX_SHADER, vsSrc);
    var fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    var p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    for (var i = 0; i < attribs.length; i++) gl.bindAttribLocation(p, i, attribs[i]);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("cosmos link: " + gl.getProgramInfoLog(p));
    return p;
  }

  var VS_POINT = `
    attribute vec3 aPos;
    attribute vec4 aCol;
    attribute float aSize;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform float uTime;
    uniform float uDpr;
    uniform float uTwinkle;
    varying vec4 vCol;
    void main() {
      vec4 mv = uView * vec4(aPos, 1.0);
      gl_Position = uProj * mv;
      float ph = aPos.x * 12.9898 + aPos.y * 78.233 + aPos.z * 37.719;
      float tw = mix(1.0, 0.52 + 0.48 * sin(uTime * 1.5 + ph), uTwinkle);
      float sc = clamp(24.0 / max(1.0, -mv.z), 0.4, 4.5);
      gl_PointSize = max(1.6, aSize * uDpr * sc);
      vCol = vec4(aCol.rgb, aCol.a * tw);
    }`;
  var FS_POINT = `
    precision mediump float;
    varying vec4 vCol;
    void main() {
      vec2 d = gl_PointCoord - vec2(0.5);
      float r = length(d);
      if (r > 0.5) discard;
      float a = 1.0 - smoothstep(0.0, 0.5, r);
      a = a * a;
      gl_FragColor = vec4(vCol.rgb, a * vCol.a);
    }`;

  var VS_LINE = `
    attribute vec3 aPos;
    attribute vec4 aCol;
    uniform mat4 uProj;
    uniform mat4 uView;
    varying vec4 vCol;
    void main() {
      vCol = aCol;
      gl_Position = uProj * uView * vec4(aPos, 1.0);
    }`;
  var FS_LINE = `
    precision mediump float;
    varying vec4 vCol;
    void main() { gl_FragColor = vCol; }`;

  var VS_SURFACE = `
    attribute vec3 aPos;
    attribute vec3 aNor;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;
    varying vec3 vNor;
    varying vec3 vPos;
    varying vec3 vLoc;
    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vPos = wp.xyz;
      vNor = (uModel * vec4(aNor, 0.0)).xyz;
      vLoc = aNor;
      gl_Position = uProj * uView * wp;
    }`;
  var FS_PLANET = `
    precision mediump float;
    varying vec3 vNor;
    varying vec3 vPos;
    varying vec3 vLoc;
    uniform vec3 uCam;
    uniform float uTime;
    void main() {
      vec3 n = normalize(vNor);
      vec3 v = normalize(uCam - vPos);
      vec3 l = normalize(vec3(-0.82, 0.52, 0.44));
      float ndl = dot(n, l);
      float diff = max(ndl, 0.0);
      float wrap = max(ndl * 0.5 + 0.5, 0.0);
      float rim = pow(1.0 - max(dot(n, v), 0.0), 2.6);
      float y = vLoc.y;
      float swirl = sin(y * 5.0 - vLoc.x * 2.2 + vLoc.z * 1.6 + uTime * 0.05);
      float bands = sin(y * 15.0 + swirl * 0.95 + sin(vLoc.x * 3.0 + vLoc.z * 2.4) * 0.55) * 0.5 + 0.5;
      float fine = sin(y * 37.0 + vLoc.x * 7.0 - vLoc.z * 4.0 + uTime * 0.03) * 0.5 + 0.5;
      float storm = smoothstep(0.60, 0.86, sin(y * 4.0 + vLoc.x * 2.6 + uTime * 0.04) * 0.5 + 0.5);
      vec3 deep = vec3(0.022, 0.026, 0.085);
      vec3 mid = vec3(0.080, 0.082, 0.240);
      vec3 lite = vec3(0.270, 0.250, 0.670);
      vec3 pale = vec3(0.620, 0.600, 0.930);
      vec3 base = mix(deep, mid, bands);
      base = mix(base, lite, smoothstep(0.52, 0.92, bands * 0.68 + fine * 0.32) * 0.80);
      base = mix(base, pale, storm * 0.16 + smoothstep(0.88, 1.0, fine) * 0.22);
      vec3 col = base * (0.035 + 1.18 * diff + 0.12 * wrap);
      col += vec3(0.44, 0.42, 1.00) * rim * 0.95;
      col += vec3(0.22, 0.25, 0.62) * pow(wrap, 4.0) * 0.10;
      gl_FragColor = vec4(col, 1.0);
    }`;
  var FS_HALO = `
    precision mediump float;
    varying vec3 vNor;
    varying vec3 vPos;
    varying vec3 vLoc;
    uniform vec3 uCam;
    uniform float uTime;
    void main() {
      vec3 n = normalize(vNor);
      vec3 v = normalize(uCam - vPos);
      float f = pow(1.0 - abs(dot(n, v)), 3.0);
      vec3 col = mix(vec3(0.34, 0.35, 0.95), vec3(0.62, 0.58, 1.0), f);
      gl_FragColor = vec4(col, f * 0.55);
    }`;

  var VS_RING = `
    attribute vec3 aPos;
    attribute float aR;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;
    varying float vR;
    void main() {
      vR = aR;
      gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
    }`;
  var FS_RING = `
    precision mediump float;
    varying float vR;
    void main() {
      float b1 = sin(vR * 34.0 + 0.6) * 0.5 + 0.5;
      float b2 = sin(vR * 13.0 - 1.2) * 0.5 + 0.5;
      float b3 = sin(vR * 89.0 + 2.1) * 0.5 + 0.5;
      float band = b1 * 0.5 + b2 * 0.38 + b3 * 0.12;
      float edge = smoothstep(0.02, 0.09, vR) * (1.0 - smoothstep(0.88, 0.995, vR));
      float gap = 1.0 - 0.72 * (1.0 - smoothstep(0.0, 0.06, abs(vR - 0.62)));
      float dens = (0.09 + 0.38 * smoothstep(0.28, 0.84, band)) * edge * gap;
      vec3 col = mix(vec3(0.46, 0.43, 0.94), vec3(0.92, 0.91, 1.00), smoothstep(0.32, 0.86, band));
      gl_FragColor = vec4(col, dens * 0.92);
    }`;
  var VS_SWOOSH = `
    attribute vec3 aPos;
    attribute float aR;
    attribute float aA;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;
    varying float vR;
    varying float vA;
    void main() {
      vR = aR;
      vA = aA;
      gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);
    }`;
  var FS_SWOOSH = `
    precision mediump float;
    varying float vR;
    varying float vA;
    void main() {
      float radial = smoothstep(0.0, 0.42, vR) * (1.0 - smoothstep(0.58, 1.0, vR));
      float ends = smoothstep(0.0, 0.09, vA) * (1.0 - smoothstep(0.91, 1.0, vA));
      float shimmer = 0.82 + 0.18 * sin(vA * 40.0 + 1.4);
      float a = radial * ends * shimmer * 0.95;
      vec3 col = mix(vec3(0.66, 0.64, 1.0), vec3(1.0, 1.0, 1.0), radial);
      gl_FragColor = vec4(col, a);
    }`;

  /* ---------- programs ---------- */
  var progPoint, progLine, progPlanet, progHalo, progRing, progSwoosh;
  try {
    progPoint = makeProgram(VS_POINT, FS_POINT, ["aPos", "aCol", "aSize"]);
    progLine = makeProgram(VS_LINE, FS_LINE, ["aPos", "aCol"]);
    progPlanet = makeProgram(VS_SURFACE, FS_PLANET, ["aPos", "aNor"]);
    progHalo = makeProgram(VS_SURFACE, FS_HALO, ["aPos", "aNor"]);
    progRing = makeProgram(VS_RING, FS_RING, ["aPos", "aR"]);
    progSwoosh = makeProgram(VS_SWOOSH, FS_SWOOSH, ["aPos", "aR", "aA"]);
  } catch (err) {
    fallback();
    return;
  }

  var U = {
    point: {
      proj: gl.getUniformLocation(progPoint, "uProj"),
      view: gl.getUniformLocation(progPoint, "uView"),
      time: gl.getUniformLocation(progPoint, "uTime"),
      dpr: gl.getUniformLocation(progPoint, "uDpr"),
      twinkle: gl.getUniformLocation(progPoint, "uTwinkle")
    },
    line: {
      proj: gl.getUniformLocation(progLine, "uProj"),
      view: gl.getUniformLocation(progLine, "uView")
    },
    planet: {
      proj: gl.getUniformLocation(progPlanet, "uProj"),
      view: gl.getUniformLocation(progPlanet, "uView"),
      model: gl.getUniformLocation(progPlanet, "uModel"),
      cam: gl.getUniformLocation(progPlanet, "uCam"),
      time: gl.getUniformLocation(progPlanet, "uTime")
    },
    halo: {
      proj: gl.getUniformLocation(progHalo, "uProj"),
      view: gl.getUniformLocation(progHalo, "uView"),
      model: gl.getUniformLocation(progHalo, "uModel"),
      cam: gl.getUniformLocation(progHalo, "uCam")
    },
    ring: {
      proj: gl.getUniformLocation(progRing, "uProj"),
      view: gl.getUniformLocation(progRing, "uView"),
      model: gl.getUniformLocation(progRing, "uModel")
    },
    swoosh: {
      proj: gl.getUniformLocation(progSwoosh, "uProj"),
      view: gl.getUniformLocation(progSwoosh, "uView"),
      model: gl.getUniformLocation(progSwoosh, "uModel")
    }
  };

  /* ---------- buffers ---------- */
  function makeBuffer(data, usage) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
    return b;
  }
  function bindAttrib(loc, buf, size) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }

  /* sphere */
  function buildSphere(radius, seg, rings) {
    var pos = [], nor = [], idx = [];
    for (var y = 0; y <= rings; y++) {
      var v = y / rings, theta = v * Math.PI;
      var st = Math.sin(theta), ct = Math.cos(theta);
      for (var x = 0; x <= seg; x++) {
        var phi = (x / seg) * TAU;
        var px = Math.cos(phi) * st, py = ct, pz = Math.sin(phi) * st;
        pos.push(px * radius, py * radius, pz * radius);
        nor.push(px, py, pz);
      }
    }
    for (var r = 0; r < rings; r++) {
      for (var c = 0; c < seg; c++) {
        var a = r * (seg + 1) + c, b = a + seg + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    return {
      pos: new Float32Array(pos),
      nor: new Float32Array(nor),
      idx: new Uint16Array(idx),
      count: idx.length
    };
  }

  /* annulus in the local XZ plane */
  function buildAnnulus(inner, outer, seg) {
    var pos = [], rr = [], idx = [];
    for (var i = 0; i <= seg; i++) {
      var a = (i / seg) * TAU, c = Math.cos(a), s = Math.sin(a);
      pos.push(c * inner, 0, s * inner); rr.push(0);
      pos.push(c * outer, 0, s * outer); rr.push(1);
    }
    for (var j = 0; j < seg; j++) {
      var k = j * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    return {
      pos: new Float32Array(pos),
      rr: new Float32Array(rr),
      idx: new Uint16Array(idx),
      count: idx.length
    };
  }

  /* open arc ribbon for the logo swoosh */
  function buildArcRibbon(radius, halfWidth, a0, a1, seg) {
    var pos = [], rr = [], aa = [], idx = [];
    for (var i = 0; i <= seg; i++) {
      var t = i / seg;
      var a = a0 + (a1 - a0) * t;
      var c = Math.cos(a), s = Math.sin(a);
      var ri = radius - halfWidth, ro = radius + halfWidth;
      pos.push(c * ri, 0, s * ri); rr.push(0); aa.push(t);
      pos.push(c * ro, 0, s * ro); rr.push(1); aa.push(t);
    }
    for (var j = 0; j < seg; j++) {
      var k = j * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    return {
      pos: new Float32Array(pos),
      rr: new Float32Array(rr),
      aa: new Float32Array(aa),
      idx: new Uint16Array(idx),
      count: idx.length
    };
  }

  var planetGeo = buildSphere(PLANET_R, 56, 36);
  var haloGeo = buildSphere(HALO_R, 40, 26);
  var ringGeo = buildAnnulus(RING_IN, RING_OUT, 168);
  var swooshGeo = buildArcRibbon(SWOOSH_R, SWOOSH_W, 0.7, TAU - 0.7, 150);

  var planetPosBuf = makeBuffer(planetGeo.pos), planetNorBuf = makeBuffer(planetGeo.nor);
  var haloPosBuf = makeBuffer(haloGeo.pos), haloNorBuf = makeBuffer(haloGeo.nor);
  var ringPosBuf = makeBuffer(ringGeo.pos), ringRBuf = makeBuffer(ringGeo.rr);
  var swooshPosBuf = makeBuffer(swooshGeo.pos), swooshRBuf = makeBuffer(swooshGeo.rr), swooshABuf = makeBuffer(swooshGeo.aa);
  function idxBuffer(idx) {
    var b = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    return b;
  }
  var planetIdxBuf = idxBuffer(planetGeo.idx);
  var haloIdxBuf = idxBuffer(haloGeo.idx);
  var ringIdxBuf = idxBuffer(ringGeo.idx);
  var swooshIdxBuf = idxBuffer(swooshGeo.idx);

  /* ---------- stars + Orion constellation ---------- */
  var starPosArr = [], starColArr = [], starSizeArr = [];

  var CONST_STARS = [
    /* name, x, y, r, g, b, size */
    ["Betelgeuse", -1.00, 1.22, 1.00, 0.76, 0.58, 6.6],
    ["Bellatrix", 0.36, 1.02, 0.78, 0.84, 1.00, 4.4],
    ["Meissa", -0.28, 0.68, 0.82, 0.86, 1.00, 3.4],
    ["Alnitak", -0.34, 0.04, 0.80, 0.85, 1.00, 4.0],
    ["Alnilam", 0.02, 0.10, 0.84, 0.88, 1.00, 4.4],
    ["Mintaka", 0.38, 0.17, 0.80, 0.85, 1.00, 4.0],
    ["Saiph", -0.62, -1.12, 0.74, 0.82, 1.00, 4.0],
    ["Rigel", 0.58, -1.22, 0.66, 0.80, 1.00, 6.0]
  ];
  var CONST_LINES = [
    [0, 1], [0, 2], [1, 2], [1, 5], [0, 3], [3, 4], [4, 5], [3, 6], [5, 7], [6, 7]
  ];
  var CONST_ORIGIN = [-2.46, 1.86, -4.4];
  var CONST_SCALE = 0.76;
  var constWorld = [];

  var constPosArr = [], constColArr = [], constSizeArr = [];
  for (var ci = 0; ci < CONST_STARS.length; ci++) {
    var cs = CONST_STARS[ci];
    var wx = CONST_ORIGIN[0] + cs[1] * CONST_SCALE;
    var wy = CONST_ORIGIN[1] + cs[2] * CONST_SCALE;
    var wz = CONST_ORIGIN[2] + (ci % 3) * 0.35;
    constWorld.push([wx, wy, wz]);
    constPosArr.push(wx, wy, wz);
    constColArr.push(cs[3], cs[4], cs[5], 0.95);
    constSizeArr.push(cs[6]);
  }

  for (var si = 0; si < STAR_COUNT; si++) {
    var u = rnd() * 2 - 1, ang = rnd() * TAU, sr = Math.sqrt(1 - u * u);
    var dist = 10 + rnd() * 14;
    var sx = sr * Math.cos(ang) * dist, sy = u * dist * 0.85, sz = sr * Math.sin(ang) * dist;
    while (sz > 3.0) {
      u = rnd() * 2 - 1; ang = rnd() * TAU; sr = Math.sqrt(1 - u * u);
      dist = 10 + rnd() * 14;
      sx = sr * Math.cos(ang) * dist; sy = u * dist * 0.85; sz = sr * Math.sin(ang) * dist;
    }
    starPosArr.push(sx, sy, sz);
    var pick = rnd(), r = 0.88, g = 0.90, b = 1.0;
    if (pick >= 0.62 && pick < 0.80) { r = 0.70; g = 0.68; b = 1.0; }
    else if (pick >= 0.80 && pick < 0.92) { r = 0.62; g = 0.80; b = 1.0; }
    else if (pick >= 0.92) { r = 1.0; g = 0.86; b = 0.70; }
    starColArr.push(r, g, b, 0.5 + rnd() * 0.5);
    starSizeArr.push(1.0 + Math.pow(rnd(), 2.2) * 3.0);
  }

  var starPosBuf = makeBuffer(new Float32Array(starPosArr));
  var starColBuf = makeBuffer(new Float32Array(starColArr));
  var starSizeBuf = makeBuffer(new Float32Array(starSizeArr));
  var starTotal = starPosArr.length / 3;

  var constPosBuf = makeBuffer(new Float32Array(constPosArr));
  var constColBuf = makeBuffer(new Float32Array(constColArr));
  var constSizeBuf = makeBuffer(new Float32Array(constSizeArr));
  var constTotal = constPosArr.length / 3;

  /* constellation lines (drawn with the background view) */
  var constLinePosArr = [], constLineColArr = [];
  for (var li = 0; li < CONST_LINES.length; li++) {
    var pa = constWorld[CONST_LINES[li][0]], pb = constWorld[CONST_LINES[li][1]];
    constLinePosArr.push(pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]);
    constLineColArr.push(0.68, 0.66, 1.0, 0.56, 0.68, 0.66, 1.0, 0.56);
  }
  var constLinePosBuf = makeBuffer(new Float32Array(constLinePosArr));
  var constLineColBuf = makeBuffer(new Float32Array(constLineColArr));
  var constLineTotal = constLinePosArr.length / 3;

  /* orbit rings (inclined ellipses) */
  var ORBITS = [
    { r: 2.36, rx: 0.56, rz: -0.30, speed: 0.34, phase: 0.7, size: 2.6, col: [0.78, 0.86, 1.0] },
    { r: 2.70, rx: -0.46, rz: 0.42, speed: -0.24, phase: 2.1, size: 2.2, col: [0.88, 0.78, 1.0] },
    { r: 2.70, rx: -0.46, rz: 0.42, speed: -0.24, phase: 5.0, size: 1.8, col: [0.74, 0.82, 1.0] }
  ];
  var orbitMats = [];
  var orbitLineSegs = 96;
  var orbitPosArr = [], orbitColArr = [];
  for (var oi = 0; oi < ORBITS.length; oi++) {
    var ob = ORBITS[oi];
    var om = m4();
    rotX(tmpA, ob.rx);
    rotZ(tmpB, ob.rz);
    mul(tmpC, tmpB, tmpA);
    om.set(tmpC);
    orbitMats.push(om);
    if (oi < 2) {
      for (var s = 0; s < orbitLineSegs; s++) {
        var a1 = (s / orbitLineSegs) * TAU, a2 = ((s + 1) / orbitLineSegs) * TAU;
        var p1 = pointOn([0, 0, 0], om, Math.cos(a1) * ob.r, 0, Math.sin(a1) * ob.r);
        var p2 = pointOn([0, 0, 0], om, Math.cos(a2) * ob.r, 0, Math.sin(a2) * ob.r);
        orbitPosArr.push(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
        orbitColArr.push(0.56, 0.55, 1.0, 0.14, 0.56, 0.55, 1.0, 0.14);
      }
    }
  }
  var orbitPosBuf = makeBuffer(new Float32Array(orbitPosArr));
  var orbitColBuf = makeBuffer(new Float32Array(orbitColArr));
  var orbitLineTotal = orbitPosArr.length / 3;

  /* ---------- dynamic points: dust, moons, comet trail ---------- */
  var dust = [];
  for (var di = 0; di < DUST_COUNT; di++) {
    var dr = 1.20 + Math.pow(rnd(), 0.85) * (RING_OUT - 1.20);
    var dc = rnd();
    var dcol;
    if (dc < 0.5) dcol = [0.86, 0.85, 1.0];
    else if (dc < 0.8) dcol = [0.62, 0.60, 1.0];
    else dcol = [0.52, 0.66, 1.0];
    dust.push({
      r: dr,
      y: (rnd() - 0.5) * 0.03,
      a0: rnd() * TAU,
      speed: 0.22 * Math.pow(1.6 / dr, 1.5),
      size: 0.55 + rnd() * 1.05,
      col: dcol,
      alpha: 0.35 + rnd() * 0.55
    });
  }

  var dynColArr = [], dynSizeArr = [];
  for (var d1 = 0; d1 < dust.length; d1++) {
    dynColArr.push(dust[d1].col[0], dust[d1].col[1], dust[d1].col[2], dust[d1].alpha);
    dynSizeArr.push(dust[d1].size);
  }
  for (var m1 = 0; m1 < ORBITS.length; m1++) {
    var mo = ORBITS[m1];
    dynColArr.push(mo.col[0], mo.col[1], mo.col[2], 1.0);
    dynSizeArr.push(mo.size);
  }
  var TRAIL_BASE = dust.length + ORBITS.length;
  for (var tr = 0; tr < TRAIL_COUNT; tr++) {
    var fade = 1 - tr / TRAIL_COUNT;
    dynColArr.push(0.84, 0.82, 1.0, Math.pow(fade, 2.0) * 0.95);
    dynSizeArr.push(0.7 + fade * 2.0);
  }
  dynColArr.push(1.0, 0.98, 1.0, 1.0);
  dynSizeArr.push(3.4);
  var DYN_TOTAL = dynSizeArr.length;
  var dynPosArr = new Float32Array(DYN_TOTAL * 3);
  var dynPosBuf = makeBuffer(dynPosArr, gl.DYNAMIC_DRAW);
  var dynColBuf = makeBuffer(new Float32Array(dynColArr));
  var dynSizeBuf = makeBuffer(new Float32Array(dynSizeArr));

  /* ---------- state ---------- */
  var proj = m4(), view = m4(), bgView = m4(), cam = new Float32Array(3);
  var planetModel = m4(), haloModel = m4(), ringModel = m4(), swooshModel = m4();
  var aspect = 1, dprCur = 1;
  var baseYaw = 0.0, basePitch = 0.10;
  var parYaw = 0, parPitch = 0, targetParYaw = 0, targetParPitch = 0;
  var dragging = false, dragId = -1, dragStart = null;
  var raf = 0, running = false, onScreen = true;
  var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
  var lastReadout = "";
  var frameCount = 0;

  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function updateReadout(yaw, pitch) {
    if (!readout) return;
    frameCount++;
    if (frameCount % 6 !== 0) return;
    var az = ((yaw * 180 / Math.PI) % 360 + 360) % 360;
    var el = pitch * 180 / Math.PI;
    var txt = "AZ " + (az < 100 ? (az < 10 ? "00" : "0") : "") + az.toFixed(0) + "° · EL " + (el >= 0 ? "+" : "−") + Math.abs(el).toFixed(0) + "°";
    if (txt !== lastReadout) { readout.textContent = txt; lastReadout = txt; }
  }

  function updateDynamic(t) {
    var p = dynPosArr, o = 0;
    /* dust in the ring plane */
    for (var i = 0; i < dust.length; i++) {
      var d = dust[i];
      var a = d.a0 + t * d.speed;
      var x = Math.cos(a) * d.r, z = Math.sin(a) * d.r;
      p[o++] = ringModel[0] * x + ringModel[4] * d.y + ringModel[8] * z + ringModel[12];
      p[o++] = ringModel[1] * x + ringModel[5] * d.y + ringModel[9] * z + ringModel[13];
      p[o++] = ringModel[2] * x + ringModel[6] * d.y + ringModel[10] * z + ringModel[14];
    }
    /* moons */
    for (var m = 0; m < ORBITS.length; m++) {
      var ob = ORBITS[m], om = orbitMats[m];
      var ma = ob.phase + t * ob.speed;
      var mx = Math.cos(ma) * ob.r, mz = Math.sin(ma) * ob.r;
      p[o++] = om[0] * mx + om[8] * mz + om[12];
      p[o++] = om[1] * mx + om[9] * mz + om[13];
      p[o++] = om[2] * mx + om[10] * mz + om[14];
    }
    /* comet + trail on the swoosh orbit */
    var ca = 1.1 + t * 0.52;
    for (var k = 0; k < TRAIL_COUNT; k++) {
      var ta = ca - (k + 1) * 0.03;
      var tx = Math.cos(ta) * SWOOSH_R, tz = Math.sin(ta) * SWOOSH_R;
      p[o++] = swooshModel[0] * tx + swooshModel[8] * tz + swooshModel[12];
      p[o++] = swooshModel[1] * tx + swooshModel[9] * tz + swooshModel[13];
      p[o++] = swooshModel[2] * tx + swooshModel[10] * tz + swooshModel[14];
    }
    var cx = Math.cos(ca) * SWOOSH_R, cz = Math.sin(ca) * SWOOSH_R;
    p[o++] = swooshModel[0] * cx + swooshModel[8] * cz + swooshModel[12];
    p[o++] = swooshModel[1] * cx + swooshModel[9] * cz + swooshModel[13];
    p[o++] = swooshModel[2] * cx + swooshModel[10] * cz + swooshModel[14];
    gl.bindBuffer(gl.ARRAY_BUFFER, dynPosBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, p);
  }

  function draw(t) {
    if (canvas.width < 2 || canvas.height < 2) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);

    var swayYaw = reduceMotion ? 0 : Math.sin(t * 0.13) * 0.14;
    var swayPitch = reduceMotion ? 0 : Math.sin(t * 0.085 + 1.1) * 0.028;
    var yaw = baseYaw + parYaw + swayYaw;
    var pitch = clamp(basePitch + parPitch + swayPitch, -0.42, 0.72);
    var cp = Math.cos(pitch);
    var ex = Math.sin(yaw) * cp * CAM_R, ey = Math.sin(pitch) * CAM_R, ez = Math.cos(yaw) * cp * CAM_R;
    cam[0] = ex; cam[1] = ey; cam[2] = ez;
    lookAt(view, [ex, ey, ez], [0, 0, 0], [0, 1, 0]);
    /* the far constellation only follows a fraction of the orbit so it stays framed */
    var byaw = yaw * 0.18, bpitch = pitch * 0.18;
    var bcp = Math.cos(bpitch);
    lookAt(bgView, [Math.sin(byaw) * bcp * CAM_R, Math.sin(bpitch) * CAM_R, Math.cos(byaw) * bcp * CAM_R], [0, 0, 0], [0, 1, 0]);
    perspective(proj, FOV, aspect, 0.1, 80);

    setTilt(planetModel, PLANET_X, PLANET_Y, 0, t * 0.10);
    setTilt(haloModel, PLANET_X, PLANET_Y, 0, 0);
    setTilt(ringModel, PLANET_X, PLANET_Y, 0, 0);
    setTilt(swooshModel, PLANET_X, PLANET_Y, 0, 0);
    updateReadout(yaw, pitch);

    /* 1. stars */
    gl.useProgram(progPoint);
    gl.uniformMatrix4fv(U.point.proj, false, proj);
    gl.uniformMatrix4fv(U.point.view, false, view);
    gl.uniform1f(U.point.time, t);
    gl.uniform1f(U.point.dpr, dprCur);
    gl.uniform1f(U.point.twinkle, 1);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    bindAttrib(0, starPosBuf, 3);
    bindAttrib(1, starColBuf, 4);
    bindAttrib(2, starSizeBuf, 1);
    gl.drawArrays(gl.POINTS, 0, starTotal);

    /* 1b. Orion constellation (lines + bright stars, background view) */
    gl.useProgram(progLine);
    gl.uniformMatrix4fv(U.line.proj, false, proj);
    gl.uniformMatrix4fv(U.line.view, false, bgView);
    bindAttrib(0, constLinePosBuf, 3);
    bindAttrib(1, constLineColBuf, 4);
    gl.disableVertexAttribArray(2);
    gl.drawArrays(gl.LINES, 0, constLineTotal);

    gl.useProgram(progPoint);
    gl.uniformMatrix4fv(U.point.proj, false, proj);
    gl.uniformMatrix4fv(U.point.view, false, bgView);
    gl.uniform1f(U.point.time, t);
    gl.uniform1f(U.point.dpr, dprCur);
    gl.uniform1f(U.point.twinkle, 1);
    bindAttrib(0, constPosBuf, 3);
    bindAttrib(1, constColBuf, 4);
    bindAttrib(2, constSizeBuf, 1);
    gl.drawArrays(gl.POINTS, 0, constTotal);

    /* 2. planet */
    gl.useProgram(progPlanet);
    gl.uniformMatrix4fv(U.planet.proj, false, proj);
    gl.uniformMatrix4fv(U.planet.view, false, view);
    gl.uniformMatrix4fv(U.planet.model, false, planetModel);
    gl.uniform3fv(U.planet.cam, cam);
    gl.uniform1f(U.planet.time, t);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    bindAttrib(0, planetPosBuf, 3);
    bindAttrib(1, planetNorBuf, 3);
    gl.disableVertexAttribArray(2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, planetIdxBuf);
    gl.drawElements(gl.TRIANGLES, planetGeo.count, gl.UNSIGNED_SHORT, 0);

    /* 3. atmosphere halo */
    gl.useProgram(progHalo);
    gl.uniformMatrix4fv(U.halo.proj, false, proj);
    gl.uniformMatrix4fv(U.halo.view, false, view);
    gl.uniformMatrix4fv(U.halo.model, false, haloModel);
    gl.uniform3fv(U.halo.cam, cam);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.cullFace(gl.FRONT);
    bindAttrib(0, haloPosBuf, 3);
    bindAttrib(1, haloNorBuf, 3);
    gl.disableVertexAttribArray(2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, haloIdxBuf);
    gl.drawElements(gl.TRIANGLES, haloGeo.count, gl.UNSIGNED_SHORT, 0);

    /* 4. rings */
    gl.useProgram(progRing);
    gl.uniformMatrix4fv(U.ring.proj, false, proj);
    gl.uniformMatrix4fv(U.ring.view, false, view);
    gl.uniformMatrix4fv(U.ring.model, false, ringModel);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    bindAttrib(0, ringPosBuf, 3);
    bindAttrib(1, ringRBuf, 1);
    gl.disableVertexAttribArray(2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ringIdxBuf);
    gl.drawElements(gl.TRIANGLES, ringGeo.count, gl.UNSIGNED_SHORT, 0);

    /* 5. swoosh ribbon */
    gl.useProgram(progSwoosh);
    gl.uniformMatrix4fv(U.swoosh.proj, false, proj);
    gl.uniformMatrix4fv(U.swoosh.view, false, view);
    gl.uniformMatrix4fv(U.swoosh.model, false, swooshModel);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    bindAttrib(0, swooshPosBuf, 3);
    bindAttrib(1, swooshRBuf, 1);
    bindAttrib(2, swooshABuf, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, swooshIdxBuf);
    gl.drawElements(gl.TRIANGLES, swooshGeo.count, gl.UNSIGNED_SHORT, 0);

    /* 6. orbit rings */
    gl.useProgram(progLine);
    gl.uniformMatrix4fv(U.line.proj, false, proj);
    gl.uniformMatrix4fv(U.line.view, false, view);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    bindAttrib(0, orbitPosBuf, 3);
    bindAttrib(1, orbitColBuf, 4);
    gl.disableVertexAttribArray(2);
    gl.drawArrays(gl.LINES, 0, orbitLineTotal);

    /* 7. dust, moons, comet */
    updateDynamic(t);
    gl.useProgram(progPoint);
    gl.uniformMatrix4fv(U.point.proj, false, proj);
    gl.uniformMatrix4fv(U.point.view, false, view);
    gl.uniform1f(U.point.time, t);
    gl.uniform1f(U.point.dpr, dprCur);
    gl.uniform1f(U.point.twinkle, 0);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    bindAttrib(0, dynPosBuf, 3);
    bindAttrib(1, dynColBuf, 4);
    bindAttrib(2, dynSizeBuf, 1);
    gl.drawArrays(gl.POINTS, 0, DYN_TOTAL);

    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /* ---------- sizing ---------- */
  function resize() {
    var rect = stage.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    var w = Math.max(2, Math.round(rect.width * dpr));
    var h = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    dprCur = dpr;
    aspect = w / h;
    if (!running) draw(reduceMotion ? 0 : (nowMs() - t0) / 1000);
  }

  /* ---------- loop ---------- */
  var lastNow = 0;
  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = Math.min(0.05, Math.max(0.001, (now - (lastNow || now)) / 1000));
    lastNow = now;
    var t = (now - t0) / 1000;
    var k = 1 - Math.pow(0.001, dt);
    parYaw += (targetParYaw - parYaw) * k * 0.7;
    parPitch += (targetParPitch - parPitch) * k * 0.7;
    draw(t);
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (reduceMotion || running || raf) return;
    running = true;
    lastNow = nowMs();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }

  /* ---------- input ---------- */
  var hero = stage.closest(".hero") || stage;
  hero.addEventListener("pointermove", function (e) {
    if (dragging) return;
    var r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var nx = (e.clientX - r.left) / r.width - 0.5;
    var ny = (e.clientY - r.top) / r.height - 0.5;
    targetParYaw = clamp(nx * 0.3, -0.16, 0.16);
    targetParPitch = clamp(-ny * 0.14, -0.07, 0.07);
  }, { passive: true });
  hero.addEventListener("pointerleave", function () {
    targetParYaw = 0; targetParPitch = 0;
  }, { passive: true });

  canvas.addEventListener("pointerdown", function (e) {
    if (reduceMotion) return;
    dragging = true;
    dragId = e.pointerId;
    dragStart = { x: e.clientX, y: e.clientY, yaw: baseYaw, pitch: basePitch };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!dragging || e.pointerId !== dragId || !dragStart) return;
    baseYaw = clamp(dragStart.yaw + (e.clientX - dragStart.x) * 0.0062, -0.6, 0.6);
    basePitch = clamp(dragStart.pitch - (e.clientY - dragStart.y) * 0.0042, -0.36, 0.55);
  });
  function endDrag(e) {
    if (dragId !== -1 && e.pointerId !== dragId) return;
    dragging = false;
    dragId = -1;
    dragStart = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("dblclick", function () {
    baseYaw = 0; basePitch = 0.10;
  });

  /* ---------- lifecycle ---------- */
  canvas.addEventListener("webglcontextlost", function (e) {
    e.preventDefault();
    stop();
    fallback();
  }, false);

  if ("ResizeObserver" in window) {
    var ro = new ResizeObserver(function () { resize(); });
    ro.observe(stage);
  } else {
    window.addEventListener("resize", resize);
  }
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      onScreen = entries[0] ? entries[0].isIntersecting : true;
      if (onScreen && !document.hidden) start(); else stop();
    }, { threshold: 0.01 });
    io.observe(stage);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else if (onScreen) start();
  });

  resize();
  if (reduceMotion) {
    draw(0);
  } else {
    start();
  }
})();

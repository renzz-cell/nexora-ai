/* Nexora hologram - three.js r149.
 * Wajah = awan titik berbayang (Lambert + rim) + garis kontur, dengan mata, alis, bibir, cincin orbit, sinar proyektor. */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function sstep(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function mix(a, b, t) { return a + (b - a) * t; }

  // ---------- bentuk kepala kelinci ----------
  // [y, setengah lebar, setengah kedalaman] dari atas ke bawah
  var KN = [[1.12, 0, 0], [1.10, 0.20, 0.20], [1.02, 0.45, 0.43], [0.85, 0.68, 0.65], [0.55, 0.86, 0.82], [0.20, 0.95, 0.92],
    [-0.15, 0.98, 0.95], [-0.45, 0.92, 0.90], [-0.75, 0.80, 0.80], [-1.00, 0.68, 0.68], [-1.20, 0.54, 0.54], [-1.34, 0.30, 0.34], [-1.42, 0, 0]];
  for (var kq = 0; kq < KN.length; kq++) { KN[kq][1] *= 1.12; KN[kq][2] *= 1.04; }
  function knot(y, col) {
    for (var i = 0; i < KN.length - 1; i++) {
      if (y <= KN[i][0] && y >= KN[i + 1][0]) {
        var t = (KN[i][0] - y) / (KN[i][0] - KN[i + 1][0]); t = t * t * (3 - 2 * t);
        return KN[i][col] + (KN[i + 1][col] - KN[i][col]) * t;
      }
    }
    return 0;
  }
  var FG = 2.1; // penguat kedalaman fitur wajah
  var PROF = { a: 0, c: 0 };
  function prof(y) {
    var a = knot(y, 1), c = knot(y, 2);
    if (y < -1.15) {
      var n = 0.64 + 0.55 * sstep(-1.3, -1.95, y);
      if (n > a) a = n;
      if (n * 0.8 > c) c = n * 0.8;
    }
    PROF.a = a; PROF.c = c;
    return PROF;
  }

  function features(x, y) {
    var ax = Math.abs(x), x2 = x * x, z = 0, d;
    z += 0.30 * Math.exp(-(x2 / 0.10 + (y + 0.40) * (y + 0.40) / 0.045));            // moncong
    z += 0.10 * Math.exp(-(x2 / 0.006 + (y + 0.22) * (y + 0.22) / 0.004));           // hidung
    z -= 0.07 * Math.exp(-x2 / 0.0009) * sstep(-0.28, -0.38, y) * (1 - sstep(-0.50, -0.56, y)); // filtrum
    d = ax - 0.65; z += 0.10 * Math.exp(-(d * d / 0.05 + (y + 0.28) * (y + 0.28) / 0.05));      // pipi
    d = ax - 0.52; z += 0.08 * Math.exp(-(d * d / 0.028 + (y - 0.20) * (y - 0.20) / 0.028));    // bola mata
    z -= 0.04 * Math.exp(-(x2 / 0.12 + (y - 0.85) * (y - 0.85) / 0.03));                         // dahi
    z += 0.05 * Math.exp(-(x2 / 0.05 + (y + 0.95) * (y + 0.95) / 0.02));                         // dagu
    return z;
  }

  function frontZ(x, y) {
    var p = prof(y), a = p.a, c = p.c;
    if (a < 0.02) return 0;
    var r = clamp(x / a, -0.999, 0.999);
    var cz = Math.sqrt(1 - r * r);
    return c * cz + FG * sstep(0, 0.55, cz) * features(r * a, y);
  }

  function glowTexture(size, hard) {
    var d = new Uint8Array(size * size * 4), h = size / 2;
    for (var j = 0; j < size; j++) for (var i = 0; i < size; i++) {
      var dx = (i + 0.5 - h) / h, dy = (j + 0.5 - h) / h;
      var v = Math.pow(clamp(1 - Math.sqrt(dx * dx + dy * dy), 0, 1), hard);
      var k = (j * size + i) * 4;
      d[k] = 255; d[k + 1] = 255; d[k + 2] = 255; d[k + 3] = Math.round(v * 255);
    }
    var t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
    t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }

  var ADD = THREE.AdditiveBlending;
  function lineMat(extra) {
    var o = { transparent: true, blending: ADD, depthWrite: false };
    for (var k in extra) o[k] = extra[k];
    return new THREE.LineBasicMaterial(o);
  }
  function circlePts(r, n) {
    var a = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) { var t = i / n * TAU; a[i * 3] = Math.cos(t) * r; a[i * 3 + 2] = Math.sin(t) * r; }
    return a;
  }
  function circleLine(r, n, mat) {
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(circlePts(r, n), 3));
    return new THREE.LineLoop(g, mat);
  }

  var COLORS = {
    idle: [0.43, 0.96, 1.0], thinking: [0.52, 0.78, 1.0], speaking: [0.72, 1.0, 1.0],
    gift: [1.0, 0.78, 0.35], error: [1.0, 0.42, 0.5]
  };
  var WHITE = new THREE.Color(1, 1, 1);

  var H = { state: 'idle', level: 0, mouth: 0, _inited: false };

  H.init = function (quality) {
    if (H._inited) return; H._inited = true;
    // [baris, kolom, langkah garis, ukuran titik, DPR maks, langkah kolom titik, baris telinga, kolom telinga]
    var Q = { 1: [90, 120, 4, 0.032, 1.5, 2, 28, 18], 2: [120, 160, 3, 0.024, 1.8, 1, 40, 26], 3: [160, 210, 4, 0.019, 2.0, 1, 52, 32] }[quality] || [120, 160, 3, 0.024, 1.8, 1, 40, 26];
    var R = Q[0], C = Q[1], rowStep = Q[2], dotSize = Q[3], dprMax = Q[4], ptStep = Q[5], ER = Q[6], EC = Q[7];

    var canvas = document.getElementById('holo');
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    var dpr = Math.min(window.devicePixelRatio || 1, dprMax);
    renderer.setPixelRatio(dpr);

    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
    camera.position.set(0, 0, 7.2);
    var root = new THREE.Group(); scene.add(root);
    var head = new THREE.Group(); root.add(head);

    var glow = glowTexture(64, 1.6), dot = glowTexture(32, 0.8);
    var color = new THREE.Color(COLORS.idle[0], COLORS.idle[1], COLORS.idle[2]);
    var target = new THREE.Color(), tmpC = new THREE.Color();

    // ----- permukaan: kepala + 2 telinga dalam satu buffer -----
    var N0 = R * C, EV = ER * EC, N = N0 + 2 * EV;
    var yTop = 1.12, yBot = -2.0;
    var pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    var bx = new Float32Array(N), by = new Float32Array(N), bz = new Float32Array(N);
    var nx = new Float32Array(N), ny = new Float32Array(N), nz = new Float32Array(N);
    var vb = new Uint8Array(N);
    var jawW = new Float32Array(R), jawRows = [];
    var r, k, i, NB = 256, YMIN = -2.1, YMAX = 2.6;
    function bucket(y) { return clamp(Math.round((y - YMIN) / (YMAX - YMIN) * (NB - 1)), 0, NB - 1); }

    for (r = 0; r < R; r++) {
      var y0 = yTop + (yBot - yTop) * r / (R - 1);
      jawW[r] = sstep(-0.50, -0.75, y0) * (1 - sstep(-1.0, -1.3, y0));
      if (jawW[r] > 0.001) jawRows.push(r);
      var p = prof(y0), a = p.a, c = p.c;
      for (k = 0; k < C; k++) {
        var th = k / C * TAU, cz = Math.cos(th), x = a * Math.sin(th), z = c * cz;
        if (cz > 0 && a > 0.02) z += FG * sstep(0, 0.55, cz) * features(x, y0);
        i = r * C + k;
        bx[i] = x; by[i] = y0; bz[i] = z; vb[i] = bucket(y0);
      }
    }
    function gridNormals(i0, rows, cols, wrap, cxf, cyf, czf) {
      for (var rr = 0; rr < rows; rr++) for (var kk = 0; kk < cols; kk++) {
        var ii = i0 + rr * cols + kk;
        var kp = i0 + rr * cols + (kk + 1) % cols, km = i0 + rr * cols + (kk + cols - 1) % cols;
        var ip = i0 + Math.min(rows - 1, rr + 1) * cols + kk, im = i0 + Math.max(0, rr - 1) * cols + kk;
        var t1x = bx[kp] - bx[km], t1y = by[kp] - by[km], t1z = bz[kp] - bz[km];
        var t2x = bx[ip] - bx[im], t2y = by[ip] - by[im], t2z = bz[ip] - bz[im];
        var qx = t1y * t2z - t1z * t2y, qy = t1z * t2x - t1x * t2z, qz = t1x * t2y - t1y * t2x;
        var ql = Math.sqrt(qx * qx + qy * qy + qz * qz);
        var ox = bx[ii] - cxf(rr), oy = by[ii] - cyf(rr), oz = bz[ii] - czf(rr);
        if (ql < 1e-7 || Math.abs(ox) + Math.abs(oz) < 1e-3) { qx = ox; qy = oy; qz = oz; ql = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1; }
        else if (qx * ox + qy * oy + qz * oz < 0) { qx = -qx; qy = -qy; qz = -qz; }
        nx[ii] = qx / ql; ny[ii] = qy / ql; nz[ii] = qz / ql;
      }
    }
    // normal kepala: keluar dari sumbu y
    gridNormals(0, R, C, true, function () { return 0; }, function (rr) { return by[rr * C]; }, function () { return 0; });
    for (i = 0; i < R * C; i++) { if (Math.abs(bx[i]) + Math.abs(bz[i]) < 1e-3) { nx[i] = 0; ny[i] = 1; nz[i] = 0; } }

    // telinga
    var PIV = [[-0.38, 0.92, -0.08], [0.38, 0.92, -0.08]];
    function earCenter(sgn, u) {
      return [sgn * (0.38 + 0.30 * u + 0.16 * u * u), 0.92 + 1.35 * u, -0.08 - 0.12 * u * u];
    }
    var earInner = [[], []];
    for (var e = 0; e < 2; e++) {
      var sgn = e === 0 ? -1 : 1, i0 = N0 + e * EV;
      for (r = 0; r < ER; r++) {
        var u = r / (ER - 1), cc = earCenter(sgn, u);
        var w = 0.30 * Math.pow(Math.sin(Math.PI * (0.10 + 0.80 * u)), 0.6) * (1 - 0.15 * u) * Math.sqrt(Math.max(0, 1 - Math.pow(u, 7)));
        var tt = w * 0.28;
        var dxu = sgn * (0.30 + 0.32 * u), dyu = 1.35, dl = Math.sqrt(dxu * dxu + dyu * dyu);
        var wx = dyu / dl, wy = -dxu / dl;                       // sumbu lebar telinga
        if (sgn > 0) { wx = -wx; wy = -wy; }                     // konsisten kiri/kanan
        for (k = 0; k < EC; k++) {
          var ph = k / EC * TAU, lx = w * Math.cos(ph), lz = tt * Math.sin(ph);
          i = i0 + r * EC + k;
          bx[i] = cc[0] + lx * wx; by[i] = cc[1] + lx * wy; bz[i] = cc[2] + lz; vb[i] = bucket(by[i]);
        }
        if (u > 0.1 && u < 0.88) { earInner[e].push([cc[0] + 0.0, cc[1], cc[2] + tt + 0.012, w * 0.58, wx, wy, u]); }
      }
      (function (i0e, ee) {
        gridNormals(i0e, ER, EC, true,
          function (rr) { return earCenter(ee === 0 ? -1 : 1, rr / (ER - 1))[0]; },
          function (rr) { return earCenter(ee === 0 ? -1 : 1, rr / (ER - 1))[1]; },
          function (rr) { return earCenter(ee === 0 ? -1 : 1, rr / (ER - 1))[2]; });
      })(i0, e);
    }
    for (i = 0; i < N; i++) { pos[i * 3] = bx[i]; pos[i * 3 + 1] = by[i]; pos[i * 3 + 2] = bz[i]; }

    var geo = new THREE.BufferGeometry();
    var posAttr = new THREE.BufferAttribute(pos, 3), colAttr = new THREE.BufferAttribute(col, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage); colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr); geo.setAttribute('color', colAttr);
    var idx = [], mer = Math.max(6, Math.round(C / 14));
    for (r = 0; r < R; r += rowStep) for (k = 0; k < C; k++) {
      idx.push(r * C + k, r * C + (k + 1) % C);
      if (r + rowStep < R && k % mer === 0) idx.push(r * C + k, (r + rowStep) * C + k);
    }
    for (e = 0; e < 2; e++) {
      var ib = N0 + e * EV;
      for (r = 1; r < ER - 1; r += 3) for (k = 0; k < EC; k++) idx.push(ib + r * EC + k, ib + r * EC + (k + 1) % EC);
      for (k = 0; k < EC; k += 4) for (r = 0; r < ER - 1; r++) idx.push(ib + r * EC + k, ib + (r + 1) * EC + k);
    }
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    head.add(new THREE.LineSegments(geo, lineMat({ vertexColors: true, opacity: 0.5 })));
    var ghost = new THREE.LineSegments(geo, lineMat({ vertexColors: true, color: 0xff59b8, opacity: 0.14 }));
    head.add(ghost);

    var pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', posAttr); pgeo.setAttribute('color', colAttr);
    var pidx = [];
    for (r = 0; r < R; r++) for (k = 0; k < C; k += ptStep) pidx.push(r * C + k);
    for (i = N0; i < N; i++) pidx.push(i);
    pgeo.setIndex(new THREE.BufferAttribute(new Uint16Array(pidx), 1));
    head.add(new THREE.Points(pgeo, new THREE.PointsMaterial({
      size: dotSize, map: dot, vertexColors: true, transparent: true, blending: ADD, depthWrite: false, sizeAttenuation: true
    })));

    // garis dalam telinga (ikut berputar bersama telinga)
    var earGroups = [], earInnerMat = lineMat({ color: 0xffffff, opacity: 0.8 });
    for (e = 0; e < 2; e++) {
      var g = new THREE.Group(); g.position.set(PIV[e][0], PIV[e][1], PIV[e][2]); head.add(g); earGroups.push(g);
      var pts = earInner[e], m = pts.length, arr = new Float32Array(m * 2 * 3);
      for (i = 0; i < m; i++) {
        var q = pts[i], ex = q[3];
        arr[i * 3] = q[0] + ex * q[4] - PIV[e][0]; arr[i * 3 + 1] = q[1] + ex * q[5] - PIV[e][1]; arr[i * 3 + 2] = q[2] - PIV[e][2];
        var j = (2 * m - 1 - i) * 3;
        arr[j] = q[0] - ex * q[4] - PIV[e][0]; arr[j + 1] = q[1] - ex * q[5] - PIV[e][1]; arr[j + 2] = q[2] - PIV[e][2];
      }
      var gi = new THREE.BufferGeometry(); gi.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      g.add(new THREE.LineLoop(gi, earInnerMat));
    }

    // ----- mata besar, hidung, mulut, kumis -----
    var EYE_X = 0.52, EYE_Y = 0.20;
    var eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, side: THREE.DoubleSide, opacity: 0.95 });
    var eyeLine = lineMat({ color: 0xffffff, opacity: 0.95 });
    var eyes = new THREE.Group(), eyeL = new THREE.Group(), eyeR = new THREE.Group();
    [eyeL, eyeR].forEach(function (g) {
      g.add(new THREE.LineLoop(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(circlePtsXY(0.155, 40), 3)), eyeLine));
      var iris = new THREE.Group();
      iris.add(new THREE.Mesh(new THREE.RingGeometry(0.066, 0.118, 32), eyeMat));
      iris.add(new THREE.Mesh(new THREE.CircleGeometry(0.036, 18), eyeMat));
      var hl = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), eyeMat); hl.position.set(-0.045, 0.05, 0.004); iris.add(hl);
      g.add(iris); g.userData.iris = iris;
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, opacity: 0.5 }));
      sp.scale.set(0.6, 0.6, 1); sp.position.z = -0.01; g.add(sp); g.userData.glow = sp;
      eyes.add(g);
    });
    function circlePtsXY(rad, n) {
      var a = new Float32Array(n * 3);
      for (var n2 = 0; n2 < n; n2++) { var t2 = n2 / n * TAU; a[n2 * 3] = Math.cos(t2) * rad; a[n2 * 3 + 1] = Math.sin(t2) * rad; }
      return a;
    }
    head.add(eyes);
    eyeL.position.set(-EYE_X, EYE_Y, frontZ(-EYE_X, EYE_Y) + 0.05);
    eyeR.position.set(EYE_X, EYE_Y, frontZ(EYE_X, EYE_Y) + 0.05);
    eyeL.rotation.y = -0.5; eyeR.rotation.y = 0.5;

    function makeLine(n, mat) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      var l = new THREE.Line(g, mat); l.frustumCulled = false; head.add(l); return l;
    }
    var lipN = 25, lipMat = lineMat({ color: 0xffffff, opacity: 0.95 });
    var lipU = makeLine(lipN, lipMat), lipD = makeLine(lipN, lipMat), lipP = makeLine(8, lipMat);
    var noseGeo = new THREE.BufferGeometry(); noseGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    var nose = new THREE.LineLoop(noseGeo, lipMat); nose.frustumCulled = false; head.add(nose);
    var noseSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, opacity: 0.6 }));
    noseSp.scale.set(0.34, 0.26, 1); head.add(noseSp);
    var NOSE_Y = -0.235;
    (function () {
      var a = noseGeo.attributes.position.array;
      var P = [[-0.075, NOSE_Y + 0.04], [0.075, NOSE_Y + 0.04], [0, NOSE_Y - 0.05]];
      for (var n2 = 0; n2 < 3; n2++) { a[n2 * 3] = P[n2][0]; a[n2 * 3 + 1] = P[n2][1]; a[n2 * 3 + 2] = frontZ(P[n2][0], P[n2][1]) + 0.06; }
      noseSp.position.set(0, NOSE_Y, frontZ(0, NOSE_Y) + 0.07);
    })();
    // kumis
    var whisk = [], wmat = lineMat({ color: 0xffffff, opacity: 0.5 });
    var wp = [];
    [-1, 1].forEach(function (sg) {
      for (var jj = 0; jj < 3; jj++) {
        var y1 = -0.34 + jj * 0.075, z1 = frontZ(sg * 0.33, y1) + 0.03;
        wp.push(sg * 0.33, y1, z1, sg * 0.72, y1 + (jj - 1) * 0.12 + 0.02, z1 + 0.10, sg * 1.30, y1 + (jj - 1) * 0.22 - 0.06, z1 - 0.02);
      }
    });
    var wg = new THREE.BufferGeometry();
    var wpos = new Float32Array(wp.length * 2);
    (function () { var o = 0; for (var n2 = 0; n2 < 6; n2++) { var b = n2 * 9; wpos.set([wp[b], wp[b + 1], wp[b + 2], wp[b + 3], wp[b + 4], wp[b + 5], wp[b + 3], wp[b + 4], wp[b + 5], wp[b + 6], wp[b + 7], wp[b + 8]], o); o += 12; } })();
    wg.setAttribute('position', new THREE.BufferAttribute(wpos, 3));
    var whiskers = new THREE.LineSegments(wg, wmat); head.add(whiskers);

    var scanMat = lineMat({ color: 0xffffff, opacity: 0.9 });
    var scanRing = circleLine(1, 120, scanMat); head.add(scanRing);

    // ----- proyektor: sinar, cincin dasar, halo -----
    var beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: ADD, side: THREE.DoubleSide,
      uniforms: { uColor: { value: color.clone() }, uTime: { value: 0 }, uAmp: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uTime; uniform float uAmp; varying vec2 vUv;' +
        'void main(){ float f=pow(1.0-vUv.y,1.7); float s=0.55+0.45*sin(vUv.x*120.0+uTime*1.5)*sin(vUv.x*37.0-uTime*0.7);' +
        'float a=f*s*(0.10+0.10*uAmp); gl_FragColor=vec4(uColor,a); }'
    });
    var beam = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.95, 4.6, 64, 1, true), beamMat);
    beam.position.y = 0.25; root.add(beam);

    var baseY = -2.05, baseRings = [];
    [[1.15, 0.9], [1.6, 0.6], [2.05, 0.4]].forEach(function (rr) {
      var l = circleLine(rr[0], 120, lineMat({ color: 0xffffff, opacity: rr[1] })); l.position.y = baseY; root.add(l); baseRings.push(l);
    });
    var tickPts = [];
    for (var t = 0; t < 120; t++) {
      var an = t / 120 * TAU, r0 = 1.72, r1 = t % 5 === 0 ? 1.92 : 1.82;
      tickPts.push(Math.cos(an) * r0, 0, Math.sin(an) * r0, Math.cos(an) * r1, 0, Math.sin(an) * r1);
    }
    var tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tickPts), 3));
    var ticks = new THREE.LineSegments(tg, lineMat({ color: 0xffffff, opacity: 0.7 })); ticks.position.y = baseY; root.add(ticks);
    var disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glow, color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, opacity: 0.55 }));
    disc.rotation.x = -Math.PI / 2; disc.scale.set(5.2, 5.2, 1); disc.position.y = baseY; root.add(disc);
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, opacity: 0.32 }));
    halo.scale.set(6.4, 6.4, 1); halo.position.set(0, 0.5, -1.3); root.add(halo);

    // ----- cincin orbit -----
    var orbit = new THREE.Group(); root.add(orbit); orbit.position.y = 0.2;
    var ringA = circleLine(1.6, 160, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.07, gapSize: 0.05, transparent: true, blending: ADD, depthWrite: false, opacity: 0.6 }));
    ringA.computeLineDistances(); ringA.rotation.x = 0.22; orbit.add(ringA);
    var arcMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, side: THREE.DoubleSide, opacity: 0.55 });
    var ringB = new THREE.Mesh(new THREE.RingGeometry(1.9, 1.915, 120, 1, 0, 4.2), arcMat);
    ringB.rotation.set(Math.PI / 2 - 0.5, 0.2, 0); orbit.add(ringB);
    var ringC = new THREE.Mesh(new THREE.RingGeometry(1.38, 1.392, 120, 1, 0, 2.2), arcMat);
    ringC.rotation.set(Math.PI / 2 + 0.35, 0, 0.6); orbit.add(ringC);

    // ----- partikel melayang -----
    var PN = 160, ppos = new Float32Array(PN * 3), pvel = new Float32Array(PN);
    function resetP(n, any) {
      var an2 = Math.random() * TAU, rr = 0.9 + Math.random() * 1.5;
      ppos[n * 3] = Math.cos(an2) * rr; ppos[n * 3 + 2] = Math.sin(an2) * rr;
      ppos[n * 3 + 1] = any ? mix(-2.0, 2.4, Math.random()) : -2.0;
      pvel[n] = 0.12 + Math.random() * 0.3;
    }
    for (var q2 = 0; q2 < PN; q2++) resetP(q2, true);
    var pg = new THREE.BufferGeometry(); var pposAttr = new THREE.BufferAttribute(ppos, 3); pposAttr.setUsage(THREE.DynamicDrawUsage);
    pg.setAttribute('position', pposAttr);
    var pm = new THREE.PointsMaterial({ size: 0.06, map: dot, color: 0xffffff, transparent: true, blending: ADD, depthWrite: false, opacity: 0.75 });
    root.add(new THREE.Points(pg, pm));

    // ----- ledakan gift -----
    var BN = 140, bpos = new Float32Array(BN * 3), bcol = new Float32Array(BN * 3), bvel = new Float32Array(BN * 3), blife = new Float32Array(BN);
    var bg = new THREE.BufferGeometry(); var bposAttr = new THREE.BufferAttribute(bpos, 3), bcolAttr = new THREE.BufferAttribute(bcol, 3);
    bposAttr.setUsage(THREE.DynamicDrawUsage); bcolAttr.setUsage(THREE.DynamicDrawUsage);
    bg.setAttribute('position', bposAttr); bg.setAttribute('color', bcolAttr);
    root.add(new THREE.Points(bg, new THREE.PointsMaterial({ size: 0.09, map: dot, vertexColors: true, transparent: true, blending: ADD, depthWrite: false })));
    var shock = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.0, 120), new THREE.MeshBasicMaterial({ color: 0xffc65a, transparent: true, blending: ADD, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
    shock.rotation.x = -Math.PI / 2; shock.visible = false; root.add(shock);
    var shockT = 1, flash = 0, errFlash = 0;
    function burst() {
      for (var n = 0; n < BN; n++) {
        var u2 = Math.random() * TAU, v = Math.acos(2 * Math.random() - 1), sp = 1.2 + Math.random() * 2.6;
        bpos[n * 3] = 0; bpos[n * 3 + 1] = 0.1; bpos[n * 3 + 2] = 0.3;
        bvel[n * 3] = Math.sin(v) * Math.cos(u2) * sp; bvel[n * 3 + 1] = Math.cos(v) * sp * 0.8 + 0.6; bvel[n * 3 + 2] = Math.sin(v) * Math.sin(u2) * sp;
        blife[n] = 0.7 + Math.random() * 0.9;
      }
    }

    // ----- ukuran layar -----
    var W = 1, Hh = 1;
    function resize() {
      W = window.innerWidth || 360; Hh = window.innerHeight || 640;
      renderer.setSize(W, Hh, false);
      camera.aspect = W / Hh; camera.updateProjectionMatrix();
      var visH = 2 * 7.2 * Math.tan(camera.fov * Math.PI / 360);
      var s = 0.5 * visH / 4.1, visW = visH * camera.aspect;
      s = Math.min(s, visW / 2.7);
      root.scale.set(s, s, s);
      root.position.y = 0.15 * visH - 0.3 * s;
    }
    window.addEventListener('resize', resize); resize();

    // ----- status animasi -----
    var look = { x: 0, y: 0, tx: 0, ty: 0, next: 0 };
    var blink = { v: 0, next: 2 + Math.random() * 3, t: -1 };
    var jaw = 0, mouthT = 0, lastWord = -9, glitchUntil = 0, nextGlitch = 5 + Math.random() * 4;
    var spin = 1, spinT = 1, perk = 0, perkT = 0, scanY = 0.2, scanDir = -1, amp = 0, time = 0, lastNoise = 0, kick = 0, twitchT = 3;
    var fpsAcc = 0, fpsN = 0, degraded = false, last = performance.now();
    var Lx = -0.45, Ly = 0.5, Lz = 0.75, Ll = Math.sqrt(Lx * Lx + Ly * Ly + Lz * Lz); Lx /= Ll; Ly /= Ll; Lz /= Ll;
    var rf = new Float32Array(NB), rnoise = new Float32Array(NB);
    for (var b0 = 0; b0 < NB; b0++) rnoise[b0] = 1;
    var earA = [0, 0];

    H.word = function (w) {
      var v = (String(w).match(/[aeiouAEIOU]/g) || []).length, l = String(w).length || 1;
      mouthT = clamp(0.35 + 0.65 * Math.min(1, v / 3) * Math.min(1, 0.55 + l / 8), 0, 1);
      lastWord = time; kick = Math.min(1, kick + 0.5);
    };
    H.setState = function (s) { H.state = s; };
    H.gift = function () { flash = 1; shockT = 0; shock.visible = true; burst(); perkT = 1; };
    H.error = function () { errFlash = 1; };
    H.look = function (x, y) { look.tx = clamp(x, -1, 1); look.ty = clamp(y, -1, 1); };
    H._dbg = function () { return { R: R, C: C, N0: N0, N: N, bx: Array.from(bx), by: Array.from(by), bz: Array.from(bz), nx: Array.from(nx), ny: Array.from(ny), nz: Array.from(nz) }; };

    function updateMouth(open, smile, dropAll) {
      var au = lipU.geometry.attributes.position.array, ad = lipD.geometry.attributes.position.array, ap = lipP.geometry.attributes.position.array;
      var ym = -0.50, n;
      for (n = 0; n < lipN; n++) {
        var u = n / (lipN - 1) * 2 - 1, x = u * 0.19, au1 = Math.abs(u);
        var yu = ym - 0.045 * Math.sin(Math.PI * au1) + smile * 0.05 * u * u;
        au[n * 3] = x; au[n * 3 + 1] = yu; au[n * 3 + 2] = frontZ(x, ym) + 0.05;
        var xd = u * 0.12, e2 = 1 - u * u;
        var yd = ym - 0.035 - 0.012 * e2 - open * 0.13 * Math.pow(e2, 0.8) - dropAll;
        ad[n * 3] = xd; ad[n * 3 + 1] = yd; ad[n * 3 + 2] = frontZ(xd, ym) + 0.045;
      }
      for (n = 0; n < 8; n++) {
        var v = n / 7, yy = mix(NOSE_Y - 0.05, ym, v);
        ap[n * 3] = 0; ap[n * 3 + 1] = yy; ap[n * 3 + 2] = frontZ(0, yy) + 0.055;
      }
      lipU.geometry.attributes.position.needsUpdate = true; lipD.geometry.attributes.position.needsUpdate = true; lipP.geometry.attributes.position.needsUpdate = true;
    }

    function frame(now) {
      requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      var dt = clamp((now - last) / 1000, 0, 0.05); last = now; time += dt;
      var st = H.state, speaking = st === 'speaking', thinking = st === 'thinking';

      if (!degraded && time > 2) {
        fpsAcc += dt; fpsN++;
        if (fpsAcc > 3) {
          if (fpsN / fpsAcc < 24 && dpr > 1) { dpr = 1; renderer.setPixelRatio(1); renderer.setSize(W, Hh, false); }
          degraded = true;
        }
      }

      var tc = speaking ? COLORS.speaking : thinking ? COLORS.thinking : COLORS.idle;
      target.setRGB(tc[0], tc[1], tc[2]);
      if (flash > 0) target.lerp(tmpC.setRGB(COLORS.gift[0], COLORS.gift[1], COLORS.gift[2]), clamp(flash, 0, 1));
      if (errFlash > 0) target.lerp(tmpC.setRGB(COLORS.error[0], COLORS.error[1], COLORS.error[2]), clamp(errFlash, 0, 1));
      color.lerp(target, 1 - Math.exp(-dt * 6));
      flash = Math.max(0, flash - dt * 0.55); errFlash = Math.max(0, errFlash - dt * 0.8);

      if (speaking && time - lastWord > 0.35) mouthT = Math.max(mouthT, 0.25 + 0.45 * Math.abs(Math.sin(time * 9.5) * Math.sin(time * 4.1)));
      if (!speaking) mouthT = 0;
      mouthT *= Math.exp(-dt * (time - lastWord < 0.35 ? 7 : 2.5));
      H.mouth += (mouthT - H.mouth) * (1 - Math.exp(-dt * 26));
      jaw = H.mouth;
      amp += ((speaking ? 0.25 + 0.75 * H.mouth : thinking ? 0.35 : 0.08) - amp) * (1 - Math.exp(-dt * 8));
      H.level = amp;

      blink.next -= dt;
      if (blink.next <= 0 && blink.t < 0) { blink.t = 0; blink.next = 2.5 + Math.random() * 3.5; }
      if (blink.t >= 0) { blink.t += dt / 0.16; blink.v = Math.sin(clamp(blink.t, 0, 1) * Math.PI); if (blink.t >= 1) { blink.t = -1; blink.v = 0; } }
      look.next -= dt;
      if (look.next <= 0) { look.next = 1.6 + Math.random() * 2.4; look.tx = (Math.random() - 0.5) * 1.2; look.ty = (Math.random() - 0.5) * 0.6; }
      look.x += (look.tx - look.x) * (1 - Math.exp(-dt * 3)); look.y += (look.ty - look.y) * (1 - Math.exp(-dt * 3));

      // telinga: goyang, kedutan, tegak saat gift, miring saat berpikir
      perkT = Math.max(0, perkT - dt * 0.5);
      perk += (perkT - perk) * (1 - Math.exp(-dt * 8));
      kick = Math.max(0, kick - dt * 3);
      twitchT -= dt; var tw = 0;
      if (twitchT <= 0) { twitchT = 2.5 + Math.random() * 4; tw = 1; }
      var wob = Math.sin(time * 1.3) * 0.04, k3 = kick * 0.12;
      earA[0] = (0.06 + 0.10 * perk + wob + k3 + (thinking ? 0.34 : 0) - errFlash * 0.4 + (tw ? 0.15 : 0));
      earA[1] = -(0.06 + 0.10 * perk - wob * 0.7 + k3 - errFlash * 0.4);
      var ea0 = earA[0], ea1 = earA[1];
      earGroups[0].rotation.z = ea0; earGroups[1].rotation.z = ea1;
      for (var ee = 0; ee < 2; ee++) {
        var al = ee === 0 ? ea0 : ea1, ca = Math.cos(al), sa = Math.sin(al), ib = N0 + ee * EV, px = PIV[ee][0], py = PIV[ee][1];
        for (var ve = 0; ve < EV; ve++) {
          var iv = ib + ve, ddx = bx[iv] - px, ddy = by[iv] - py;
          pos[iv * 3] = px + ddx * ca - ddy * sa; pos[iv * 3 + 1] = py + ddx * sa + ddy * ca;
        }
      }

      updateMouth(H.mouth, speaking ? 0.4 : 0.15 + flash * 0.6, jaw * 0.05);
      var jd = jaw * 0.14;
      for (var jr = 0; jr < jawRows.length; jr++) {
        var rr = jawRows[jr], dy = -jd * jawW[rr], base = rr * C;
        for (var kk = 0; kk < C; kk++) pos[(base + kk) * 3 + 1] = by[base + kk] + dy;
      }
      posAttr.needsUpdate = true;

      spinT = thinking ? 3.2 : speaking ? 1.5 : 1;
      spin += (spinT - spin) * (1 - Math.exp(-dt * 3));
      scanY += scanDir * dt * (0.7 + 0.6 * spin);
      if (scanY < -1.6) { scanY = -1.6; scanDir = 1; }
      if (scanY > 2.3) { scanY = 2.3; scanDir = -1; }
      var bandY = 2.5 - ((time * 0.3) % 1) * 4.5;
      if (time - lastNoise > 0.07) { lastNoise = time; for (var rn = 0; rn < NB; rn++) rnoise[rn] = 0.9 + Math.random() * 0.2; }
      nextGlitch -= dt;
      if (nextGlitch <= 0) { glitchUntil = time + 0.16; nextGlitch = 5 + Math.random() * 6; }
      var gl = time < glitchUntil;

      // faktor kecerahan per "baris tinggi"
      var gj = (gl ? 0.55 + Math.random() * 0.8 : 1) * (speaking ? 1.12 : 1);
      for (var bb = 0; bb < NB; bb++) {
        var yy = YMIN + bb / (NB - 1) * (YMAX - YMIN), dd = (yy - scanY) / 0.17, d2 = (yy - bandY) / 0.05;
        rf[bb] = mix(0.05, 1, sstep(-2.0, -1.45, yy)) * rnoise[bb] * gj * (1 + 1.1 * Math.exp(-dd * dd) + 0.45 * Math.exp(-d2 * d2)) * (0.93 + 0.07 * Math.sin(yy * 14 - time * 2.2));
      }

      // warna vertex: Lambert + rim (fresnel hologram)
      var yaw = head.rotation.y, cyw = Math.cos(yaw), syw = Math.sin(yaw);
      var cr = color.r, cg = color.g, cb = color.b, ii, o, nxv, nzv, lam, aa, r1, rim, f;
      for (ii = 0; ii < N0; ii++) {
        nxv = nx[ii] * cyw + nz[ii] * syw; nzv = nz[ii] * cyw - nx[ii] * syw;
        lam = nxv * Lx + ny[ii] * Ly + nzv * Lz; lam = lam > 0 ? Math.pow(lam, 1.8) : 0;
        aa = nzv < 0 ? -nzv : nzv; r1 = 1 - aa; rim = r1 * r1 * (0.6 + 0.4 * r1);
        f = (0.12 + 1.55 * lam + 0.75 * rim) * rf[vb[ii]] * (nzv > -0.12 ? 1 : 0.5); o = ii * 3;
        col[o] = cr * f; col[o + 1] = cg * f; col[o + 2] = cb * f;
      }
      for (ee = 0; ee < 2; ee++) {
        var al2 = ee === 0 ? ea0 : ea1, ca2 = Math.cos(al2), sa2 = Math.sin(al2), ib2 = N0 + ee * EV;
        for (ve = 0; ve < EV; ve++) {
          ii = ib2 + ve;
          var rnx = nx[ii] * ca2 - ny[ii] * sa2, rny = nx[ii] * sa2 + ny[ii] * ca2;
          nxv = rnx * cyw + nz[ii] * syw; nzv = nz[ii] * cyw - rnx * syw;
          lam = nxv * Lx + rny * Ly + nzv * Lz; lam = lam > 0 ? Math.pow(lam, 1.8) : 0;
          aa = nzv < 0 ? -nzv : nzv; r1 = 1 - aa; rim = r1 * r1 * (0.6 + 0.4 * r1);
          f = (0.10 + 1.55 * lam + 0.85 * rim) * rf[vb[ii]] * (nzv > -0.12 ? 1 : 0.55); o = ii * 3;
          col[o] = cr * f; col[o + 1] = cg * f; col[o + 2] = cb * f;
        }
      }
      colAttr.needsUpdate = true;

      var sway = Math.sin(time * 0.45) * 0.22;
      head.rotation.y += ((sway + look.x * 0.22) - head.rotation.y) * (1 - Math.exp(-dt * 4));
      head.rotation.x += ((look.y * -0.1 + (speaking ? Math.sin(time * 3) * 0.015 : 0) + (thinking ? 0.06 : 0)) - head.rotation.x) * (1 - Math.exp(-dt * 4));
      head.position.y = Math.sin(time * 0.9) * 0.025;
      root.position.x = gl ? (Math.random() - 0.5) * 0.08 : 0;
      ghost.position.x = 0.012 + (gl ? 0.05 * (Math.random() - 0.3) : 0);

      // mata
      eyeMat.color.copy(color).lerp(WHITE, 0.55);
      eyeLine.color.copy(color).lerp(WHITE, 0.45);
      eyeMat.opacity = 0.7 + 0.3 * (1 - blink.v);
      var widen = 1 + flash * 0.25 + perk * 0.12 + (thinking ? -0.12 : 0);
      eyes.scale.set(1, Math.max(0.05, (1 - blink.v * 0.95) * widen), 1);
      eyeL.userData.iris.position.set(look.x * 0.035, look.y * 0.02, 0.004);
      eyeR.userData.iris.position.set(look.x * 0.035, look.y * 0.02, 0.004);
      eyeL.userData.glow.material.color.copy(color); eyeR.userData.glow.material.color.copy(color);

      var lc = tmpC.copy(color).lerp(WHITE, 0.5);
      lipMat.color.copy(lc); earInnerMat.color.copy(lc); wmat.color.copy(color).lerp(WHITE, 0.3);
      noseSp.material.color.copy(color);
      whiskers.rotation.z = Math.sin(time * 2.1) * 0.015 + (speaking ? Math.sin(time * 14) * 0.012 * H.mouth : 0);
      scanMat.color.copy(color).lerp(WHITE, 0.35);
      var sp2 = prof(scanY);
      scanRing.position.y = scanY; scanRing.scale.set(sp2.a + 0.07, 1, sp2.c + 0.07);
      scanRing.visible = sp2.a > 0.05 && scanY < 1.1 && scanY > -1.3;

      beamMat.uniforms.uColor.value.copy(color); beamMat.uniforms.uTime.value = time; beamMat.uniforms.uAmp.value = amp;
      beam.rotation.y = time * 0.05;
      for (var bri = 0; bri < baseRings.length; bri++) {
        baseRings[bri].material.color.copy(color);
        baseRings[bri].rotation.y = time * (0.15 + bri * 0.12) * spin * (bri % 2 ? -1 : 1);
      }
      ticks.material.color.copy(color); ticks.rotation.y = -time * 0.12 * spin;
      disc.material.color.copy(color); disc.material.opacity = 0.4 + 0.25 * amp + flash * 0.3;
      halo.material.color.copy(color); halo.material.opacity = 0.24 + 0.14 * amp + flash * 0.25;
      ringA.material.color.copy(color); arcMat.color.copy(color);
      ringA.rotation.y = time * 0.35 * spin; ringB.rotation.z = -time * 0.5 * spin; ringC.rotation.z = time * 0.8 * spin;
      orbit.rotation.y = time * 0.08;
      var pulse = 1 + amp * 0.05 * Math.sin(time * 12);
      orbit.scale.set(pulse, pulse, pulse);

      pm.color.copy(color);
      for (var pi = 0; pi < PN; pi++) {
        ppos[pi * 3 + 1] += pvel[pi] * dt * (0.6 + spin * 0.5);
        if (ppos[pi * 3 + 1] > 2.5) resetP(pi, false);
      }
      pposAttr.needsUpdate = true;

      var anyB = false;
      for (var bj = 0; bj < BN; bj++) {
        if (blife[bj] > 0) {
          anyB = true; blife[bj] -= dt;
          var dr = Math.exp(-dt * 1.6);
          bvel[bj * 3] *= dr; bvel[bj * 3 + 1] = bvel[bj * 3 + 1] * dr - dt * 0.4; bvel[bj * 3 + 2] *= dr;
          bpos[bj * 3] += bvel[bj * 3] * dt; bpos[bj * 3 + 1] += bvel[bj * 3 + 1] * dt; bpos[bj * 3 + 2] += bvel[bj * 3 + 2] * dt;
          var lf = clamp(blife[bj], 0, 1);
          bcol[bj * 3] = lf; bcol[bj * 3 + 1] = 0.78 * lf; bcol[bj * 3 + 2] = 0.35 * lf;
        } else { bcol[bj * 3] = 0; bcol[bj * 3 + 1] = 0; bcol[bj * 3 + 2] = 0; }
      }
      if (anyB) { bposAttr.needsUpdate = true; bcolAttr.needsUpdate = true; }
      if (shock.visible) {
        shockT += dt / 1.1;
        if (shockT >= 1) { shock.visible = false; }
        else { shock.position.y = baseY + shockT * 3.6; var ss = 1.0 + shockT * 0.55; shock.scale.set(ss, ss, ss); shock.material.opacity = Math.pow(1 - shockT, 1.5) * 0.95; }
      }

      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  };

  window.Holo = H;
})();

/* 3D-модели главных архитектурных символов Грозного для интерактивной карты музея ЧГУ им. А. А. Кадырова.
   Геометрия строится процедурно по реальным контурам OpenStreetMap (координаты в метрах: восток, север, вверх). */
(function () {
  'use strict';

  function MeshBuilder(angleDeg) {
    this.p = []; this.n = []; this.c = [];
    var a = (angleDeg || 0) * Math.PI / 180;
    this.ca = Math.cos(a); this.sa = Math.sin(a);
  }
  MeshBuilder.prototype.rot = function (q) {
    return [q[0] * this.ca - q[1] * this.sa, q[0] * this.sa + q[1] * this.ca, q[2]];
  };
  MeshBuilder.prototype.tri = function (a, b, c, col, na, nb, nc) {
    if (!na) {
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      var l = Math.hypot(nx, ny, nz) || 1;
      na = nb = nc = [nx / l, ny / l, nz / l];
    }
    var pts = [a, b, c], nrm = [na, nb, nc];
    for (var i = 0; i < 3; i++) {
      var q = this.rot(pts[i]), m = this.rot(nrm[i]);
      this.p.push(q[0], q[1], q[2]); this.n.push(m[0], m[1], m[2]); this.c.push(col[0], col[1], col[2]);
    }
  };
  MeshBuilder.prototype.quad = function (a, b, c, d, col) {
    this.tri(a, b, c, col); this.tri(a, c, d, col);
  };

  function ensureCCW(ring) {
    var area = 0, n = ring.length, i;
    for (i = 0; i < n; i++) {
      var a = ring[i], b = ring[(i + 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
    }
    return area < 0 ? ring.slice().reverse() : ring.slice();
  }

  // Триангуляция простого (в том числе вогнутого) многоугольника методом отсечения ушей
  function triangulateRing(rawRing) {
    var clean = [], i, n = rawRing.length;
    for (i = 0; i < n; i++) {
      var pt = rawRing[i], prev = clean.length ? clean[clean.length - 1] : null;
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) clean.push(pt);
    }
    if (clean.length > 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) <= 1e-4) {
      clean.pop();
    }
    if (clean.length < 3) return [];
    var pts = ensureCCW(clean);
    var idx = [];
    for (i = 0; i < pts.length; i++) idx.push(i);

    function cross2(a, b, c) {
      return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    }
    function inTri(p, a, b, c) {
      var c1 = cross2(a, b, p), c2 = cross2(b, c, p), c3 = cross2(c, a, p);
      return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
    }

    var tris = [], guard = idx.length * idx.length * 2;
    while (idx.length > 3 && guard-- > 0) {
      var earFound = false, m = idx.length;
      for (i = 0; i < m; i++) {
        var i0 = idx[(i - 1 + m) % m], i1 = idx[i], i2 = idx[(i + 1) % m];
        var a = pts[i0], b = pts[i1], c = pts[i2];
        if (cross2(a, b, c) <= 1e-7) continue;
        var inside = false;
        for (var j = 0; j < m; j++) {
          var ij = idx[j];
          if (ij === i0 || ij === i1 || ij === i2) continue;
          if (inTri(pts[ij], a, b, c)) { inside = true; break; }
        }
        if (!inside) {
          tris.push([a, b, c]);
          idx.splice(i, 1);
          earFound = true;
          break;
        }
      }
      if (!earFound) {
        // Убираем коллинеарную или вырожденную вершину, чтобы гарантировать завершение
        var removed = false;
        for (i = 0; i < m; i++) {
          var a0 = pts[idx[(i - 1 + m) % m]], b0 = pts[idx[i]], c0 = pts[idx[(i + 1) % m]];
          if (Math.abs(cross2(a0, b0, c0)) <= 1e-5) { idx.splice(i, 1); removed = true; break; }
        }
        if (!removed) {
          tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
          idx.splice(1, 1);
        }
      }
    }
    if (idx.length === 3) tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
    return tris;
  }

  // призма по контуру: стены от z0 до z1 и крышка
  MeshBuilder.prototype.extrude = function (ring, z0, z1, col, capCol) {
    var area = 0, n = ring.length, i, cx = 0, cy = 0;
    for (i = 0; i < n; i++) { var a = ring[i], b = ring[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; cx += a[0]; cy += a[1]; }
    if (area < 0) ring = ring.slice().reverse();
    cx /= n; cy /= n;
    for (i = 0; i < n; i++) {
      var p = ring[i], q = ring[(i + 1) % n];
      this.quad([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1], col);
      this.tri([cx, cy, z1], [p[0], p[1], z1], [q[0], q[1], z1], capCol || col);
    }
  };
  MeshBuilder.prototype.walls = function (ring, z0, z1, col) {
    var area = 0, n = ring.length, i;
    for (i = 0; i < n; i++) { var a = ring[i], b = ring[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) ring = ring.slice().reverse();
    for (i = 0; i < n; i++) {
      var p = ring[i], q = ring[(i + 1) % n];
      this.quad([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1], col);
    }
  };
  MeshBuilder.prototype.cap = function (ring, z, col) {
    var area = 0, n = ring.length, i, cx = 0, cy = 0;
    for (i = 0; i < n; i++) { var a = ring[i], b = ring[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; cx += a[0]; cy += a[1]; }
    if (area < 0) ring = ring.slice().reverse();
    cx /= n; cy /= n;
    for (i = 0; i < n; i++) { var p = ring[i], q = ring[(i + 1) % n]; this.tri([cx, cy, z], [p[0], p[1], z], [q[0], q[1], z], col); }
  };
  // крышка и экструзия для произвольного (включая вогнутый) контура
  MeshBuilder.prototype.polyCap = function (ring, z, col) {
    var tris = triangulateRing(ring);
    for (var i = 0; i < tris.length; i++) {
      var t = tris[i];
      this.tri([t[0][0], t[0][1], z], [t[1][0], t[1][1], z], [t[2][0], t[2][1], z], col, [0, 0, 1], [0, 0, 1], [0, 0, 1]);
    }
  };
  MeshBuilder.prototype.polyExtrude = function (ring, z0, z1, col, capCol) {
    this.walls(ring, z0, z1, col);
    this.polyCap(ring, z1, capCol || col);
  };
  MeshBuilder.prototype.box = function (x0, y0, x1, y1, z0, z1, col, capCol) {
    this.extrude([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, col, capCol);
  };
  // брус между двумя точками на плане (для стрел кранов и ребер): ширина w, от z0 до z1
  MeshBuilder.prototype.beam = function (a, b, w, z0, z1, col) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * w / 2, ny = dx / l * w / 2;
    this.extrude([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], z0, z1, col);
  };
  // усечённая призма с n гранями: радиус r0 внизу и r1 вверху (r1 = 0 — шпиль)
  MeshBuilder.prototype.frustum = function (x, y, z0, z1, r0, r1, n, col) {
    for (var i = 0; i < n; i++) {
      var a0 = 2 * Math.PI * i / n, a1 = 2 * Math.PI * (i + 1) / n;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      var p00 = [x + r0 * c0, y + r0 * s0, z0], p10 = [x + r0 * c1, y + r0 * s1, z0];
      var p01 = [x + r1 * c0, y + r1 * s0, z1], p11 = [x + r1 * c1, y + r1 * s1, z1];
      if (r1 > 0) { this.quad(p00, p10, p11, p01, col); this.tri([x, y, z1], p01, p11, col); }
      else this.tri(p00, p10, [x, y, z1], col);
    }
  };
  // цилиндр со сглаженными боковыми нормалями (для колонн и барабанов)
  MeshBuilder.prototype.cylinder = function (x, y, z0, z1, r, n, col, capCol) {
    n = n || 12;
    for (var i = 0; i < n; i++) {
      var a0 = 2 * Math.PI * i / n, a1 = 2 * Math.PI * (i + 1) / n;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      var p00 = [x + r * c0, y + r * s0, z0], p10 = [x + r * c1, y + r * s1, z0];
      var p01 = [x + r * c0, y + r * s0, z1], p11 = [x + r * c1, y + r * s1, z1];
      var n0 = [c0, s0, 0], n1 = [c1, s1, 0];
      this.tri(p00, p10, p11, col, n0, n1, n1);
      this.tri(p00, p11, p01, col, n0, n1, n0);
      if (capCol !== false) {
        this.tri([x, y, z1], p01, p11, capCol || col, [0, 0, 1], [0, 0, 1], [0, 0, 1]);
      }
    }
  };
  // полое кольцо (карниз, парапет, светящийся обод) с внутренним и внешним радиусом
  MeshBuilder.prototype.ring = function (x, y, z0, z1, rIn, rOut, n, col, capCol) {
    n = n || 32;
    var cc = capCol || col;
    for (var i = 0; i < n; i++) {
      var a0 = 2 * Math.PI * i / n, a1 = 2 * Math.PI * (i + 1) / n;
      var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      var o00 = [x + rOut * c0, y + rOut * s0, z0], o10 = [x + rOut * c1, y + rOut * s1, z0];
      var o01 = [x + rOut * c0, y + rOut * s0, z1], o11 = [x + rOut * c1, y + rOut * s1, z1];
      var i00 = [x + rIn * c0, y + rIn * s0, z0], i10 = [x + rIn * c1, y + rIn * s1, z0];
      var i01 = [x + rIn * c0, y + rIn * s0, z1], i11 = [x + rIn * c1, y + rIn * s1, z1];
      this.quad(o00, o10, o11, o01, col);
      this.quad(i10, i00, i01, i11, col);
      this.quad(i01, o01, o11, i11, cc);
    }
  };
  // дуговой сектор (для арочных портиков и криволинейных карнизов)
  MeshBuilder.prototype.arch = function (x, y, z0, z1, rIn, rOut, a0, a1, seg, col, capCol) {
    seg = seg || 8;
    var cc = capCol || col;
    for (var i = 0; i < seg; i++) {
      var t0 = a0 + (a1 - a0) * i / seg, t1 = a0 + (a1 - a0) * (i + 1) / seg;
      var c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      var o00 = [x + rOut * c0, y + rOut * s0, z0], o10 = [x + rOut * c1, y + rOut * s1, z0];
      var o01 = [x + rOut * c0, y + rOut * s0, z1], o11 = [x + rOut * c1, y + rOut * s1, z1];
      var i00 = [x + rIn * c0, y + rIn * s0, z0], i10 = [x + rIn * c1, y + rIn * s1, z0];
      var i01 = [x + rIn * c0, y + rIn * s0, z1], i11 = [x + rIn * c1, y + rIn * s1, z1];
      this.quad(o00, o10, o11, o01, col);
      this.quad(i10, i00, i01, i11, col);
      this.quad(i01, o01, o11, i11, cc);
      if (i === 0) this.quad(i00, o00, o01, i01, col);
      if (i === seg - 1) this.quad(o10, i10, i11, o11, col);
    }
  };
  // купол: полусфера радиуса r и высоты h со сглаженными нормалями
  MeshBuilder.prototype.dome = function (x, y, z0, r, h, col, seg, rings) {
    seg = seg || 14; rings = rings || 5;
    var pt = function (i, j) {
      var th = 2 * Math.PI * i / seg, ph = Math.PI / 2 * j / rings, cp = Math.cos(ph), sp = Math.sin(ph);
      var nx = cp * Math.cos(th) * h, ny = cp * Math.sin(th) * h, nz = sp * r, l = Math.hypot(nx, ny, nz) || 1;
      return { p: [x + r * cp * Math.cos(th), y + r * cp * Math.sin(th), z0 + h * sp], n: [nx / l, ny / l, nz / l] };
    };
    for (var j = 0; j < rings; j++) {
      for (var i = 0; i < seg; i++) {
        var a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
        this.tri(a.p, b.p, c.p, col, a.n, b.n, c.n);
        if (j < rings - 1) this.tri(a.p, c.p, d.p, col, a.n, c.n, d.n);
      }
    }
  };
  MeshBuilder.prototype.mesh = function () {
    return {
      attributes: {
        positions: { value: new Float32Array(this.p), size: 3 },
        normals: { value: new Float32Array(this.n), size: 3 },
        colors: { value: new Float32Array(this.c), size: 3 }
      }
    };
  };

  window.GZ_MeshBuilder = MeshBuilder;

  var rect = function (x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
  var rotRing = function (ring, deg) {
    var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return ring.map(function (q) { return [q[0] * c - q[1] * s, q[0] * s + q[1] * c]; });
  };
  var starRing = function (cx, cy, rOut, rIn, points, phaseDeg) {
    var out = [], ph = (phaseDeg || 0) * Math.PI / 180, total = points * 2;
    for (var i = 0; i < total; i++) {
      var a = ph + 2 * Math.PI * i / total, r = i % 2 === 0 ? rOut : rIn;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return out;
  };

  window.GZ_BUILD_MODELS = function (ctx) {
    var byId = (ctx && ctx.byId) || {};
    var MKX = (ctx && ctx.MKX) || 81000;
    var MKY = (ctx && ctx.MKY) || 110574;

    var toLocal = function (o, origin) {
      return o.p[0].slice(0, -1).map(function (q) {
        return [(q[0] - origin[0]) * MKX, (q[1] - origin[1]) * MKY];
      });
    };
    var centerOf = function (ring) {
      var cx = 0, cy = 0;
      ring.forEach(function (q) { cx += q[0]; cy += q[1]; });
      return [cx / ring.length, cy / ring.length];
    };
    var scaler = function (ring, c) {
      return function (f) {
        return ring.map(function (q) { return [c[0] + (q[0] - c[0]) * f, c[1] + (q[1] - c[1]) * f]; });
      };
    };

    // ---------- 1. Мечеть «Сердце Чечни» (r6012185) ----------
    // Ось здания повёрнута на 16,2° — вся модель строится в осях зала (u — поперёк, w — вдоль).
    function buildMosque() {
      var m = new MeshBuilder(-16.2);
      var STONE = [0.96, 0.94, 0.89], STONE2 = [0.84, 0.81, 0.75], LEAD = [0.70, 0.75, 0.83], GOLD = [1.0, 0.80, 0.36];
      var cu = -0.2, cw = -40;                                   // центр молельного зала
      m.extrude(rect(-21.9, -58.4, 21.5, -21.4), 7, 15.5, STONE);   // зал над цоколем
      m.extrude(rect(-15.2, -55, 14.8, -25), 15.5, 19.5, STONE);    // второй ярус
      [[-18.5, -55], [18.1, -55], [-18.5, -24.8], [18.1, -24.8]].forEach(function (q) {     // угловые купола
        m.frustum(q[0], q[1], 15.5, 16.9, 3.2, 3.2, 10, STONE2);
        m.dome(q[0], q[1], 16.9, 3.2, 3.0, LEAD, 10, 4);
      });
      [[-13.6, 0], [13.6, 0], [0, -13.6], [0, 13.6]].forEach(function (q) {                  // полукупола по сторонам
        m.dome(cu + q[0], cw + q[1], 16.2, 7.6, 6.6, LEAD, 14, 5);
      });
      m.frustum(cu, cw, 19.5, 23, 9.6, 9.6, 20, STONE2);         // барабан
      m.dome(cu, cw, 23, 9.6, 9.2, LEAD, 20, 7);                 // главный купол, верх на 32 м
      m.frustum(cu, cw, 32, 36, 0.55, 0, 8, GOLD);
      [[-29.3, -45], [29.6, -45], [-29.3, -22.6], [29.9, -22.6]].forEach(function (q) {     // минареты, 62 м
        var x = q[0], y = q[1];
        m.frustum(x, y, 0, 16, 2.8, 2.3, 8, STONE);
        m.frustum(x, y, 16, 17.2, 3.3, 3.3, 10, STONE2);
        m.frustum(x, y, 17.2, 33, 2.0, 1.8, 10, STONE);
        m.frustum(x, y, 33, 34.1, 2.9, 2.9, 10, STONE2);
        m.frustum(x, y, 34.1, 46, 1.6, 1.5, 10, STONE);
        m.frustum(x, y, 46, 47, 2.5, 2.5, 10, STONE2);
        m.frustum(x, y, 47, 51, 1.3, 1.3, 10, STONE);
        m.frustum(x, y, 51, 61.5, 1.5, 0, 10, LEAD);
        m.frustum(x, y, 60.5, 63.5, 0.28, 0, 6, GOLD);
      });
      var k;
      for (k = 0; k < 7; k++) {                                   // купола галерей вокруг двора
        m.dome(-19.3, -7 + 5.6 * k, 7, 2.3, 2.0, LEAD, 8, 3);
        m.dome(19.0, -7 + 5.6 * k, 7, 2.3, 2.0, LEAD, 8, 3);
      }
      for (k = 0; k < 6; k++) m.dome(-13.5 + 5.4 * k, 33.3, 7, 2.3, 2.0, LEAD, 8, 3);
      m.extrude(rect(-8.0, 36.6, 8.0, 41.0), 7, 11, STONE);      // северный портал
      m.dome(0, 38.8, 11, 3.4, 3.0, LEAD, 10, 4);
      return m.mesh();
    }

    // ---------- 2. Комплекс высотных зданий «Грозный-Сити» (w251359497 + 6 башен) ----------
    var CITY_TOWERS = [['w251359497', 3], ['w251359499', 2], ['w1521411122', 2], ['w1521411124', 1], ['w1521411126', 1], ['w251359500', 0], ['w252195816', 0]];
    var CITY_ORIGIN = [45.6978, 43.3157];
    function buildCity() {
      var m = new MeshBuilder(0);
      var GLASS = [0.20, 0.36, 0.55], GLASS2 = [0.16, 0.30, 0.48], BAND = [1.0, 0.84, 0.55], ROOF = [0.30, 0.34, 0.42];
      var CROWN = [0.24, 0.40, 0.60], LAMP = [1.0, 0.90, 0.68], LEAD = [0.70, 0.76, 0.84];
      CITY_TOWERS.forEach(function (t) {
        var o = byId[t[0]] && byId[t[0]][0];
        if (!o) return;
        var ring = toLocal(o, CITY_ORIGIN), c = centerOf(ring), sc = scaler(ring, c), cx = c[0], cy = c[1];
        var h = o.h, kind = t[1], FL = 3.6, z = 0, k = 0;
        while (z < h - 0.5) {
          var z1 = Math.min(h, z + FL);
          m.walls(ring, z, z1 - 0.45, k % 2 ? GLASS : GLASS2);
          m.walls(ring, z1 - 0.45, z1, BAND);
          z = z1; k++;
        }
        m.cap(ring, h, ROOF);
        if (kind >= 2) {
          m.extrude(sc(0.8), h, h + 6, CROWN);
          m.extrude(sc(0.58), h + 6, h + 12, CROWN);
          m.extrude(sc(0.34), h + 12, h + 17, LAMP);
          m.frustum(cx, cy, h + 17, h + 17 + (kind === 3 ? 26 : 16), 1.7, 0, 8, LEAD);
        } else if (kind === 1) {
          m.extrude(sc(0.8), h, h + 5, CROWN);
          m.extrude(sc(0.5), h + 5, h + 10, LAMP);
        } else {
          m.extrude(sc(0.86), h, h + 4, CROWN);
          m.extrude(sc(0.6), h + 4, h + 7, LAMP);
        }
      });
      return m.mesh();
    }

    // ---------- 3. «Ахмат Тауэр» (w934823149) ----------
    var AHMAT = 'w934823149', AHMAT_H = 435;
    function buildAhmat(ghost) {
      var arr = byId[AHMAT];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0], m = new MeshBuilder(0);
      var ring = toLocal(o, o.c), c = centerOf(ring), sc = scaler(ring, c), H = Math.max(24, o.h);
      if (ghost) {
        var N = 14, prevF = 0.6;                                  // башня уже подиума, сужается кверху
        for (var i = 0; i < N; i++) {
          var f1 = 0.6 - 0.32 * Math.pow((i + 1) / N, 1.6);
          m.walls(sc(prevF), H + (AHMAT_H - H) * i / N, H + (AHMAT_H - H) * (i + 1) / N, [1, 1, 1]);
          prevF = f1;
        }
        m.frustum(c[0], c[1], AHMAT_H, AHMAT_H + 30, 2, 0, 8, [1, 1, 1]);
        return m.mesh();
      }
      var CONC = [0.62, 0.62, 0.60], CONC2 = [0.44, 0.44, 0.44], CRANE = [1.0, 0.74, 0.16], STEEL = [0.36, 0.38, 0.42], RED = [1.0, 0.10, 0.06];
      var inner = sc(0.9);
      for (var z = 0; z < H; z += 4) {
        m.extrude(sc(1), z, z + 0.5, CONC);
        if (z + 4 <= H) {
          inner.forEach(function (q) { m.frustum(q[0], q[1], z + 0.5, z + 4, 0.7, 0.7, 4, CONC2); });
          m.extrude(sc(0.36), z + 0.5, z + 4, CONC2);
        }
      }
      var n = ring.length;
      [[ring[0], 30], [ring[Math.floor(n / 2)], 200]].forEach(function (pc, idx) {
        var p = [c[0] + (pc[0][0] - c[0]) * 1.12, c[1] + (pc[0][1] - c[1]) * 1.12], top = H + 26 + idx * 9;
        var a = pc[1] * Math.PI / 180, dir = [Math.cos(a), Math.sin(a)];
        m.frustum(p[0], p[1], 0, top, 2.0, 2.0, 4, CRANE);                                   // мачта
        m.beam([p[0] - dir[0] * 14, p[1] - dir[1] * 14], [p[0] + dir[0] * 48, p[1] + dir[1] * 48], 1.4, top, top + 1.6, CRANE);   // стрела
        m.beam([p[0] - dir[0] * 14, p[1] - dir[1] * 14], [p[0] - dir[0] * 9, p[1] - dir[1] * 9], 2.6, top - 3, top, STEEL);      // противовес
        m.extrude(rect(p[0] - 1.6, p[1] - 1.6, p[0] + 1.6, p[1] + 1.6), top - 3.2, top, STEEL);                                   // кабина
        m.frustum(p[0], p[1], top + 1.6, top + 6, 0.5, 0, 6, CRANE);
        m.frustum(p[0], p[1], top + 6, top + 7.2, 0.6, 0.6, 6, RED);                          // огни
        m.frustum(p[0] + dir[0] * 48, p[1] + dir[1] * 48, top + 1.6, top + 2.8, 0.6, 0.6, 6, RED);
      });
      return m.mesh();
    }

    // ---------- 4. Стадион «Ахмат Арена» (w400832527 + w400832525) ----------
    var ARENA = 'w400832527', ARENA_W = 'w400832525';
    function buildArena() {
      var m = new MeshBuilder(0);
      var cx = -41, cy = -2.5;                                          // центр поля по обеим трибунам (вост. +64, зап. -148)
      var se = function (a, b, t, z) {                                  // точка «скруглённого прямоугольника» (суперэллипс)
        var c = Math.cos(t), s = Math.sin(t), e = 0.5;
        return [cx + a * Math.sign(c) * Math.pow(Math.abs(c), e), cy + b * Math.sign(s) * Math.pow(Math.abs(s), e), z];
      };
      var N = 64, i;
      var band = function (a0, b0, z0, a1, b1, z1, col) {
        for (i = 0; i < N; i++) {
          var t0 = 2 * Math.PI * i / N, t1 = 2 * Math.PI * (i + 1) / N;
          m.quad(se(a0, b0, t0, z0), se(a0, b0, t1, z0), se(a1, b1, t1, z1), se(a1, b1, t0, z1), col);
        }
      };
      var GRASS = [0.30, 0.72, 0.34], GRASS2 = [0.26, 0.64, 0.30], LINE = [0.95, 0.97, 0.95], APRON = [0.20, 0.42, 0.26];
      var SEAT = [0.30, 0.40, 0.52], SEAT2 = [0.24, 0.32, 0.44], FACADE = [0.90, 0.91, 0.93], GLOW = [1.0, 0.92, 0.72], ROOF = [0.94, 0.95, 0.97];
      m.cap(rect(cx - 47, cy - 66, cx + 47, cy - 52.5), 0.3, APRON); m.cap(rect(cx - 47, cy + 52.5, cx + 47, cy + 66), 0.3, APRON);
      m.cap(rect(cx - 47, cy - 52.5, cx - 34, cy + 52.5), 0.3, APRON); m.cap(rect(cx + 34, cy - 52.5, cx + 47, cy + 52.5), 0.3, APRON);
      for (i = 0; i < 14; i++) m.cap(rect(cx - 34, cy - 52.5 + 7.5 * i, cx + 34, cy - 45 + 7.5 * i), 0.3, i % 2 ? GRASS : GRASS2);
      var line = function (x0, y0, x1, y1) { m.cap(rect(Math.min(x0, x1) - 0.3, Math.min(y0, y1) - 0.3, Math.max(x0, x1) + 0.3, Math.max(y0, y1) + 0.3), 1.0, LINE); };
      line(cx - 34, cy - 52.5, cx + 34, cy - 52.5); line(cx - 34, cy + 52.5, cx + 34, cy + 52.5);
      line(cx - 34, cy - 52.5, cx - 34, cy + 52.5); line(cx + 34, cy - 52.5, cx + 34, cy + 52.5);
      line(cx - 34, cy, cx + 34, cy);
      [-1, 1].forEach(function (sg) {
        var y0 = cy + sg * 52.5, y1 = cy + sg * (52.5 - 16.5);
        line(cx - 20.15, y0, cx - 20.15, y1); line(cx + 20.15, y0, cx + 20.15, y1); line(cx - 20.15, y1, cx + 20.15, y1);
      });
      for (i = 0; i < 24; i++) {
        var a0 = 2 * Math.PI * i / 24, a1 = 2 * Math.PI * (i + 1) / 24;
        line(cx + 9.15 * Math.cos(a0), cy + 9.15 * Math.sin(a0), cx + 9.15 * Math.cos(a1), cy + 9.15 * Math.sin(a1));
      }
      band(50, 70, 1.5, 72, 90, 13, SEAT);
      band(72, 90, 13, 76, 94, 13, [0.5, 0.52, 0.56]);
      band(76, 94, 13, 96, 113, 27, SEAT2);
      band(50, 70, 0, 50, 70, 1.5, [0.6, 0.62, 0.66]);
      band(102, 119, 0, 102, 119, 24, FACADE);
      band(102, 119, 24, 102, 119, 26, GLOW);
      band(102, 119, 26, 102, 119, 30, FACADE);
      band(96, 113, 27, 102, 119, 30, [0.5, 0.52, 0.56]);
      band(104, 121, 31, 64, 83, 35, ROOF);
      band(64, 83, 35, 104, 121, 31.6, [0.70, 0.72, 0.76]);
      band(64, 83, 35, 64, 83, 33.8, GLOW);
      return m.mesh();
    }

    // ---------- 5. ТРЦ «Грозный Молл» (w934823150) ----------
    // Реальный контур (~183 × 318 м, ось -37,3°): ступенчатый объём из светлого травертина и тонированного стекла,
    // тёплые светящиеся ленты фасадов, остеклённый фонарь южной галереи и фирменный атриум-звезда (8 лучей) на кровле.
    var MALL = 'w934823150';
    function buildMall() {
      var arr = byId[MALL];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var m = new MeshBuilder(-37.3);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), 37.3));

      var BASE = [0.28, 0.31, 0.38];
      var STONE = [0.91, 0.87, 0.80];
      var STONE2 = [0.80, 0.76, 0.69];
      var GLASS = [0.16, 0.28, 0.44];
      var GLASS_LIT = [0.34, 0.45, 0.58];
      var RIBBON = [1.0, 0.84, 0.48];
      var GOLD = [0.96, 0.77, 0.34];
      var AMBER = [1.0, 0.82, 0.40];
      var AMBER_HI = [1.0, 0.91, 0.60];
      var ROOF = [0.24, 0.27, 0.33];
      var PARAPET = [0.88, 0.85, 0.79];

      // Основной объём по точному контуру OpenStreetMap (z = 0.4..17.6 м)
      m.walls(ring, 0.4, 2.4, BASE);
      m.walls(ring, 2.4, 6.8, GLASS);
      m.walls(ring, 6.8, 7.5, RIBBON);              // светящаяся витринная лента 1-го этажа
      m.walls(ring, 7.5, 10.6, STONE);              // широкий пояс травертина
      m.walls(ring, 10.6, 14.8, GLASS_LIT);         // верхний стеклянный ярус
      m.walls(ring, 14.8, 15.7, RIBBON);            // верхняя архитектурная золотая подсветка
      m.walls(ring, 15.7, 17.6, PARAPET);           // парапетный фриз кровли
      m.polyCap(ring, 16.9, ROOF);                  // плоская кровля чуть ниже парапета

      // Вертикальные фасадные рёбра (пилястры) и парапетный кант вдоль внешнего периметра
      var i, n = ring.length;
      for (i = 0; i < n; i++) {
        var a = ring[i], b = ring[(i + 1) % n];
        var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        // Чёткий парапетный брус по кромке крыши
        m.beam(a, b, 1.3, 16.9, 17.8, PARAPET);
        if (len < 16) continue;
        var steps = Math.max(2, Math.floor(len / 14));
        var nx = dy / len, ny = -dx / len;          // внешняя нормаль для CCW контура
        for (var s = 1; s < steps; s++) {
          var t = s / steps;
          var px = a[0] + dx * t + nx * 0.55, py = a[1] + dy * t + ny * 0.55;
          m.beam([px - dx / len * 0.45, py - dy / len * 0.45], [px + dx / len * 0.45, py + dy / len * 0.45], 0.9, 2.4, 15.7, STONE2);
        }
      }

      // Ступенчатый верхний ярус центрального зала (внутри западного и основного крыла u ∈ [-90, 56], v ∈ [-39, 81])
      var deckRect = rect(-90, -39, 56, 81);
      m.walls(deckRect, 16.9, 18.8, GLASS);
      m.walls(deckRect, 18.8, 19.4, RIBBON);
      m.extrude(deckRect, 19.4, 20.4, STONE, [0.30, 0.33, 0.40]);

      // Главный атриум — знаковая восьмиконечная звезда (Руб аль-Хизб) в центре зала
      var sx = -28, sy = 22;
      var starOuter = starRing(sx, sy, 38.5, 26.5, 8, 0);
      var starGlass = starRing(sx, sy, 36.0, 24.8, 8, 0);
      var starInner = starRing(sx, sy, 18.5, 12.8, 8, 0);

      // Каменно-золотой подиум звезды
      m.walls(starOuter, 20.4, 21.8, STONE);
      m.walls(starOuter, 21.8, 22.3, GOLD);
      m.polyCap(starOuter, 22.0, [0.36, 0.34, 0.32]);

      // Остеклённый светящийся шатёр 8-конечной звезды (от z=22.0 к верхнему кольцу z=25.4 и вершине z=26.8)
      var sn = starGlass.length;
      for (i = 0; i < sn; i++) {
        var g0 = starGlass[i], g1 = starGlass[(i + 1) % sn];
        var in0 = starInner[i], in1 = starInner[(i + 1) % sn];
        m.quad([g0[0], g0[1], 22.0], [g1[0], g1[1], 22.0], [in1[0], in1[1], 25.4], [in0[0], in0[1], 25.4], i % 2 === 0 ? AMBER : AMBER_HI);
        m.tri([in0[0], in0[1], 25.4], [in1[0], in1[1], 25.4], [sx, sy, 27.0], AMBER_HI);
        // Золотые конструктивные рёбра по всем 8 лучам и впадинам звезды
        m.beam(g0, in0, i % 2 === 0 ? 1.1 : 0.7, 22.1, 25.6, GOLD);
        if (i % 2 === 0) m.beam(in0, [sx, sy], 0.9, 25.4, 27.1, GOLD);
      }
      // Верхний декоративный венец и шпиль-фонарь центрального атриума
      m.walls(starInner, 25.1, 25.7, GOLD);
      m.frustum(sx, sy, 26.8, 28.2, 2.4, 0.3, 8, GOLD);

      // Световой фонарь южной торговой галереи (по центру южного крыла u ∈ [16, 40], v ∈ [-154, -48])
      var gy0 = -154, gy1 = -48, gx0 = 16, gx1 = 40, gmid = 28;
      m.walls(rect(gx0, gy0, gx1, gy1), 16.9, 18.2, STONE2);
      // Двускатный остеклённый свод фонаря
      m.quad([gx0, gy0, 18.2], [gx0, gy1, 18.2], [gmid, gy1, 20.8], [gmid, gy0, 20.8], AMBER);
      m.quad([gx1, gy1, 18.2], [gx1, gy0, 18.2], [gmid, gy0, 20.8], [gmid, gy1, 20.8], AMBER_HI);
      m.tri([gx0, gy0, 18.2], [gx1, gy0, 18.2], [gmid, gy0, 20.8], GOLD);
      m.tri([gx1, gy1, 18.2], [gx0, gy1, 18.2], [gmid, gy1, 20.8], GOLD);
      // Поперечные рёбра галереи
      for (var vy = gy0 + 12; vy < gy1 - 6; vy += 14) {
        m.beam([gx0, vy], [gmid, vy], 0.85, 18.3, 20.9, STONE);
        m.beam([gmid, vy], [gx1, vy], 0.85, 18.3, 20.9, STONE);
      }

      // Северный парадный входной портал и консоль козырька (обращённый к пр. Путина)
      m.box(-24, 62, 12, 86, 16.9, 19.6, STONE, [0.34, 0.36, 0.42]);
      m.walls(rect(-23, 63, 11, 85), 19.0, 19.5, RIBBON);
      m.box(-18, 86, 4, 94, 9.0, 10.6, GOLD, STONE);

      return m.mesh();
    }

    // ---------- 6. Спортивный комплекс «Колизей» (w401609120) ----------
    // Круглая арена в римской традиции (r ≈ 36,4 м) с северным и южным портиками (ось -7,5°, до ±42,4 м):
    // 3 яруса каменной колоннады, тёплое внутреннее свечение аркад, ребристый карниз и подсвеченный обод крыши.
    var COLISEUM = 'w401609120';
    function buildColiseum() {
      var arr = byId[COLISEUM];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var m = new MeshBuilder(-7.5);
      // Центр основного круга в повёрнутых координатах (по 79 вершинам OSM)
      var cx = 0.0, cy = 0.04;

      var PLINTH = [0.58, 0.55, 0.50];
      var STONE = [0.92, 0.87, 0.77];
      var STONE2 = [0.80, 0.74, 0.64];
      var CORNICE = [0.96, 0.92, 0.84];
      var RECESS = [0.32, 0.28, 0.24];
      var GLOW_WARM = [1.0, 0.82, 0.46];
      var GLOW_HI = [1.0, 0.91, 0.66];
      var ROOF = [0.46, 0.50, 0.57];
      var ROOF2 = [0.64, 0.68, 0.75];
      var DOME_C = [0.76, 0.80, 0.86];

      // Ступенчатый каменный цоколь
      m.cylinder(cx, cy, 0.4, 1.8, 37.0, 40, PLINTH, STONE2);
      m.cylinder(cx, cy, 1.8, 2.8, 36.2, 40, STONE2, STONE);

      // Углублённая тёплая подсвеченная стена аркад за колоннадой (3 яруса света с тёмными поясами)
      m.cylinder(cx, cy, 2.8, 7.9, 33.2, 36, GLOW_WARM, false);
      m.cylinder(cx, cy, 7.9, 9.4, 33.6, 36, RECESS, false);
      m.cylinder(cx, cy, 9.4, 14.3, 33.2, 36, GLOW_WARM, false);
      m.cylinder(cx, cy, 14.3, 15.8, 33.6, 36, RECESS, false);
      m.cylinder(cx, cy, 15.8, 20.6, 33.2, 36, GLOW_HI, false);

      // 3 яруса колоннады по кругу (32 пролёта) и выразительные межъярусные карнизы
      var N = 32, i;
      for (i = 0; i < N; i++) {
        var a = 2 * Math.PI * i / N, ca = Math.cos(a), sa = Math.sin(a);
        // 1-й ярус: массивные пилоны
        m.cylinder(cx + 35.4 * ca, cy + 35.4 * sa, 2.8, 8.4, 0.92, 6, STONE, false);
        // 2-й ярус: классические колонны
        m.cylinder(cx + 35.2 * ca, cy + 35.2 * sa, 9.4, 14.8, 0.78, 6, STONE, false);
        // 3-й ярус: верхние колонны-пилястры
        m.cylinder(cx + 35.0 * ca, cy + 35.0 * sa, 15.8, 21.0, 0.68, 6, CORNICE, false);
        // Ребристые консоли верхнего аттикового карниза
        m.beam([cx + 34.4 * ca, cy + 34.4 * sa], [cx + 37.5 * ca, cy + 37.5 * sa], 1.15, 21.2, 22.8, CORNICE);
      }

      // Горизонтальные кольцевые карнизы между ярусами
      m.ring(cx, cy, 8.2, 9.5, 33.2, 37.1, 40, CORNICE, STONE);
      m.ring(cx, cy, 14.6, 15.9, 33.2, 36.9, 40, CORNICE, STONE);
      m.ring(cx, cy, 20.8, 22.6, 33.0, 37.2, 40, STONE, CORNICE);

      // Северный и южный монументальные входные портики (точно по выступам OSM до r ≈ 42 м)
      [Math.PI / 2, -Math.PI / 2].forEach(function (ang) {
        var a0 = ang - 0.27, a1 = ang + 0.27;
        m.arch(cx, cy, 0.4, 2.6, 35.8, 42.3, a0, a1, 6, PLINTH, STONE2);
        m.arch(cx, cy, 2.6, 16.0, 35.2, 39.2, a0 + 0.04, a1 - 0.04, 6, GLOW_WARM, STONE);
        m.arch(cx, cy, 15.6, 18.2, 35.0, 42.2, a0 - 0.01, a1 + 0.01, 6, CORNICE, STONE);
        m.arch(cx, cy, 18.2, 19.0, 35.6, 41.6, a0 + 0.02, a1 - 0.02, 6, GLOW_HI, CORNICE);
        for (var k = 0; k < 6; k++) {
          var ak = a0 + 0.04 + (a1 - a0 - 0.08) * k / 5;
          m.cylinder(cx + 41.2 * Math.cos(ak), cy + 41.2 * Math.sin(ak), 2.6, 15.8, 0.72, 6, CORNICE, false);
        }
      });

      // Подсвеченный верхний обод кровли и ступенчатый купол арены
      m.ring(cx, cy, 22.6, 23.6, 34.4, 36.6, 40, GLOW_HI, GLOW_WARM);
      m.ring(cx, cy, 22.4, 23.8, 24.5, 34.6, 36, ROOF, ROOF2);
      // Пологий купол арены с радиальными рёбрами и световым фонарём-окулюсом
      m.dome(cx, cy, 23.4, 24.8, 4.6, DOME_C, 24, 5);
      for (i = 0; i < 12; i++) {
        var ra = 2 * Math.PI * i / 12;
        m.beam([cx + 8.5 * Math.cos(ra), cy + 8.5 * Math.sin(ra)], [cx + 24.6 * Math.cos(ra), cy + 24.6 * Math.sin(ra)], 0.75, 24.0, 27.6, ROOF2);
      }
      m.ring(cx, cy, 27.2, 28.4, 6.4, 8.6, 20, CORNICE, GLOW_HI);
      m.dome(cx, cy, 28.2, 6.6, 1.8, GLOW_HI, 16, 3);

      return m.mesh();
    }

    // ---------- 7. Мемориал Славы / Музей Ахмата Кадырова (w401651500) ----------
    // Точный симметричный квадрат (~48,4 × 47,4 м, ось -34,5°) с 4 колонными портиками по сторонам,
    // ступенчатым мраморным цоколем, ротондой и золочёным куполом со шпилем.
    var MEMORIAL = 'w401651500';
    function buildMemorial() {
      var arr = byId[MEMORIAL];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var m = new MeshBuilder(-34.5);
      // Центр симметрии реального контура OSM в повёрнутой системе
      var cx = -0.09, cy = 0.05;
      var hw = 24.1, hh = 23.6;

      var PLINTH = [0.76, 0.74, 0.70];
      var MARBLE = [0.96, 0.94, 0.90];
      var MARBLE2 = [0.87, 0.84, 0.78];
      var WINDOW = [0.22, 0.28, 0.38];
      var GLOW = [1.0, 0.86, 0.52];
      var GOLD = [0.98, 0.78, 0.34];
      var DOME_GOLD = [0.95, 0.77, 0.38];
      var ROOF = [0.68, 0.67, 0.64];

      // Ступенчатый мраморный стилобат (2 широкие террасы)
      m.box(cx - hw - 1.2, cy - hh - 1.2, cx + hw + 1.2, cy + hh + 1.2, 0.4, 1.5, PLINTH, MARBLE2);
      m.box(cx - hw - 0.5, cy - hh - 0.5, cx + hw + 0.5, cy + hh + 0.5, 1.5, 2.6, MARBLE2, MARBLE);

      // Основной мраморный павильон музея (z = 2.6..13.8)
      m.box(cx - hw, cy - hh, cx + hw, cy + hh, 2.6, 12.2, MARBLE, ROOF);
      // Золотой декоративный фриз и нависающий мраморный карниз с парапетом
      m.box(cx - hw - 0.3, cy - hh - 0.3, cx + hw + 0.3, cy + hh + 0.3, 12.2, 13.0, GOLD, MARBLE);
      m.box(cx - hw - 0.9, cy - hh - 0.9, cx + hw + 0.9, cy + hh + 0.9, 13.0, 14.1, MARBLE, ROOF);
      // Балюстрада по периметру крыши
      var bp = rect(cx - hw - 0.4, cy - hh - 0.4, cx + hw + 0.4, cy + hh + 0.4);
      for (var bi = 0; bi < 4; bi++) m.beam(bp[bi], bp[(bi + 1) % 4], 0.9, 14.1, 15.0, MARBLE2);

      // Угловые декоративные ризалиты с золотым завершением
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var ux = cx + sg[0] * (hw - 2.0), uy = cy + sg[1] * (hh - 2.0);
        m.box(ux - 2.6, uy - 2.6, ux + 2.6, uy + 2.6, 2.6, 14.8, MARBLE, MARBLE2);
        m.box(ux - 2.8, uy - 2.8, ux + 2.8, uy + 2.8, 14.8, 15.4, GOLD, GOLD);
      });

      // Фасадные ниши-окна и пилястры на всех 4 стенах по бокам от портиков
      var offsets = [-16.5, -11.5, 11.5, 16.5];
      offsets.forEach(function (off) {
        // Южная и северная стены
        m.box(cx + off - 1.3, cy - hh - 0.25, cx + off + 1.3, cy - hh + 0.2, 4.2, 10.8, WINDOW, MARBLE);
        m.box(cx + off - 1.3, cy + hh - 0.2, cx + off + 1.3, cy + hh + 0.25, 4.2, 10.8, WINDOW, MARBLE);
        // Западная и восточная стены
        m.box(cx - hw - 0.25, cy + off - 1.3, cx - hw + 0.2, cy + off + 1.3, 4.2, 10.8, WINDOW, MARBLE);
        m.box(cx + hw - 0.2, cy + off - 1.3, cx + hw + 0.25, cy + off + 1.3, 4.2, 10.8, WINDOW, MARBLE);
      });

      // Четыре монументальных колонных портика по всем сторонам (точно по выступам OSM ~12 × 4,5 м)
      var buildPortico = function (dirX, dirY) {
        var isX = dirX !== 0;
        var baseDist = isX ? hw : hh;
        var outDist = baseDist + 4.4;
        var pHalfW = 6.1;
        // Ступени портика
        if (isX) {
          var xA = cx + dirX * baseDist, xB = cx + dirX * (outDist + 1.0);
          m.box(Math.min(xA, xB), cy - pHalfW - 0.8, Math.max(xA, xB), cy + pHalfW + 0.8, 0.4, 2.6, PLINTH, MARBLE);
          // Тёплый подсвеченный входной портал
          var xDoor = cx + dirX * (baseDist + 0.35);
          m.box(Math.min(xA, xDoor), cy - 4.2, Math.max(xA, xDoor), cy + 4.2, 2.6, 11.2, GLOW, MARBLE);
          // 4 классические колонны
          for (var c = 0; c < 4; c++) {
            var py = cy - 4.8 + 3.2 * c;
            m.cylinder(cx + dirX * (outDist - 0.6), py, 2.6, 12.2, 0.56, 8, MARBLE, GOLD);
          }
          // Антаблемент и ступенчатый фронтон с золотым кантом
          var xE0 = cx + dirX * (baseDist - 0.5), xE1 = cx + dirX * (outDist + 0.4);
          m.box(Math.min(xE0, xE1), cy - pHalfW - 0.3, Math.max(xE0, xE1), cy + pHalfW + 0.3, 12.2, 13.8, MARBLE, MARBLE2);
          m.box(Math.min(xE0, xE1), cy - pHalfW - 0.4, Math.max(xE0, xE1), cy + pHalfW + 0.4, 13.8, 14.4, GOLD, GOLD);
          m.box(Math.min(xE0, xE1), cy - 4.4, Math.max(xE0, xE1), cy + 4.4, 14.4, 16.0, MARBLE, MARBLE2);
        } else {
          var yA = cy + dirY * baseDist, yB = cy + dirY * (outDist + 1.0);
          m.box(cx - pHalfW - 0.8, Math.min(yA, yB), cx + pHalfW + 0.8, Math.max(yA, yB), 0.4, 2.6, PLINTH, MARBLE);
          var yDoor = cy + dirY * (baseDist + 0.35);
          m.box(cx - 4.2, Math.min(yA, yDoor), cx + 4.2, Math.max(yA, yDoor), 2.6, 11.2, GLOW, MARBLE);
          for (var c2 = 0; c2 < 4; c2++) {
            var px = cx - 4.8 + 3.2 * c2;
            m.cylinder(px, cy + dirY * (outDist - 0.6), 2.6, 12.2, 0.56, 8, MARBLE, GOLD);
          }
          var yE0 = cy + dirY * (baseDist - 0.5), yE1 = cy + dirY * (outDist + 0.4);
          m.box(cx - pHalfW - 0.3, Math.min(yE0, yE1), cx + pHalfW + 0.3, Math.max(yE0, yE1), 12.2, 13.8, MARBLE, MARBLE2);
          m.box(cx - pHalfW - 0.4, Math.min(yE0, yE1), cx + pHalfW + 0.4, Math.max(yE0, yE1), 13.8, 14.4, GOLD, GOLD);
          m.box(cx - 4.4, Math.min(yE0, yE1), cx + 4.4, Math.max(yE0, yE1), 14.4, 16.0, MARBLE, MARBLE2);
        }
      };
      buildPortico(0, -1);
      buildPortico(0, 1);
      buildPortico(-1, 0);
      buildPortico(1, 0);

      // Возвышенный подиум, колонная ротонда-барабан и золотой купол со шпилем
      m.frustum(cx, cy, 14.0, 16.4, 16.0, 14.8, 8, MARBLE2);
      m.ring(cx, cy, 16.2, 16.9, 13.0, 15.2, 24, GOLD, GOLD);
      // Светящийся барабан ротонды, окружённый 16 мраморными колоннами
      m.cylinder(cx, cy, 16.6, 21.6, 11.2, 24, GLOW, MARBLE);
      for (var k = 0; k < 16; k++) {
        var ka = 2 * Math.PI * k / 16;
        m.cylinder(cx + 12.6 * Math.cos(ka), cy + 12.6 * Math.sin(ka), 16.6, 21.8, 0.52, 6, MARBLE, GOLD);
      }
      m.ring(cx, cy, 21.6, 22.8, 10.6, 13.4, 24, MARBLE, GOLD);
      m.ring(cx, cy, 22.8, 23.4, 11.4, 13.6, 24, GOLD, GOLD);
      // Золочёный купол с фонарём и высоким шпилем
      m.dome(cx, cy, 23.0, 11.8, 8.6, DOME_GOLD, 24, 7);
      m.cylinder(cx, cy, 31.0, 32.8, 2.2, 12, MARBLE, GOLD);
      m.dome(cx, cy, 32.8, 2.3, 1.8, GOLD, 12, 4);
      m.frustum(cx, cy, 34.4, 39.2, 0.45, 0, 8, GOLD);

      return m.mesh();
    }

    // ---------- 8. ЧГУ — главный корпус (w359948527) ----------
    // П-образный главный учебный корпус на ул. Шерипова, 32 (ось +33,7°): светлый известняк, ритмичные
    // освещённые ленты окон, парадный входной портик с колоннами, ступенчатый аттик и фирменная голубая кромка ЧГУ.
    var CHGU_MAIN = 'w359948527';
    function buildChguMain() {
      var arr = byId[CHGU_MAIN];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var m = new MeshBuilder(33.7);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -33.7));

      var BASE = [0.64, 0.69, 0.76];
      var WALL = [0.87, 0.90, 0.95];
      var WALL2 = [0.78, 0.83, 0.90];
      var GLASS_DARK = [0.16, 0.25, 0.39];
      var GLASS_WARM = [0.96, 0.85, 0.56];
      var GLASS_COOL = [0.58, 0.82, 0.96];
      var ROOF = [0.34, 0.40, 0.49];
      var CYAN = [0.49, 0.83, 0.99];            // фирменный голубой цвет ЧГУ

      // Каменный цоколь и верхний карниз по точному контуру OSM
      m.walls(ring, 0.6, 2.4, BASE);
      // 4 учебных этажа с ритмичными оконными пролётами и межоконными простенками
      var n = ring.length, fl, i;
      var floors = [
        [2.4, 5.6],
        [5.6, 8.8],
        [8.8, 12.0],
        [12.0, 15.2]
      ];
      for (fl = 0; fl < floors.length; fl++) {
        var fz0 = floors[fl][0], fz1 = floors[fl][1];
        var wz0 = fz0 + 0.85, wz1 = fz1 - 0.55;
        // Межэтажный пояс известняка (низ и верх этажа)
        m.walls(ring, fz0, wz0, WALL);
        m.walls(ring, wz1, fz1, WALL2);
        // Разбиваем длинные стены на оконные ячейки (~4,2 м) с чередованием тёплого и холодного света
        for (i = 0; i < n; i++) {
          var a = ring[i], b = ring[(i + 1) % n];
          var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
          if (len < 3.6) {
            m.quad([a[0], a[1], wz0], [b[0], b[1], wz0], [b[0], b[1], wz1], [a[0], a[1], wz1], WALL);
            continue;
          }
          var bays = Math.max(1, Math.round(len / 4.4));
          for (var k = 0; k < bays; k++) {
            var t0 = k / bays, t1 = (k + 1) / bays;
            var p0 = [a[0] + dx * t0, a[1] + dy * t0];
            var p1 = [a[0] + dx * (t0 + 0.16 / bays), a[1] + dy * (t0 + 0.16 / bays)];
            var p2 = [a[0] + dx * (t1 - 0.16 / bays), a[1] + dy * (t1 - 0.16 / bays)];
            var p3 = [a[0] + dx * t1, a[1] + dy * t1];
            // Простенки из светлого камня
            m.quad([p0[0], p0[1], wz0], [p1[0], p1[1], wz0], [p1[0], p1[1], wz1], [p0[0], p0[1], wz1], WALL);
            m.quad([p2[0], p2[1], wz0], [p3[0], p3[1], wz0], [p3[0], p3[1], wz1], [p2[0], p2[1], wz1], WALL);
            // Оконное полотно: детерминированный рисунок освещённых аудиторий
            var hsh = Math.abs(Math.sin((i + 1) * 19.3 + (fl + 1) * 7.7 + (k + 1) * 3.1));
            var wcol = hsh > 0.64 ? GLASS_WARM : hsh > 0.44 ? GLASS_COOL : GLASS_DARK;
            m.quad([p1[0], p1[1], wz0], [p2[0], p2[1], wz0], [p2[0], p2[1], wz1], [p1[0], p1[1], wz1], wcol);
          }
        }
      }

      // Верхний карниз, фирменная голубая светящаяся кромка ЧГУ и точная плоская кровля
      m.walls(ring, 15.2, 16.8, WALL);
      m.walls(ring, 16.8, 17.7, CYAN);
      m.walls(ring, 17.7, 18.2, WALL);
      m.polyCap(ring, 17.6, ROOF);
      for (i = 0; i < n; i++) {
        m.beam(ring[i], ring[(i + 1) % n], 0.9, 17.6, 18.4, CYAN);
      }

      // Парадный входной портик на главном фасаде (по реальному выступу OSM u ∈ [-15.5, 3.2], v ≈ -34.5)
      // Торжественная лестница перед входом
      m.box(-16.2, -39.5, 4.0, -34.3, 0.4, 1.1, BASE, WALL2);
      m.box(-15.5, -38.1, 3.2, -34.3, 1.1, 1.8, WALL2, WALL);
      // Светящийся остеклённый вестибюль главного входа (перед фасадом)
      m.box(-14.5, -35.0, 2.2, -34.2, 1.8, 14.8, GLASS_WARM, WALL);
      // 6 высоких колонн парадного портика, выдвинутых перед остеклённым вестибюлем
      for (var col = 0; col < 6; col++) {
        var ux = -14.15 + col * 3.2;
        m.cylinder(ux, -36.8, 1.8, 15.6, 0.60, 8, WALL, WALL2);
      }
      // Нависающий антаблемент портика и ступенчатый центральный аттик-фронтон
      m.box(-16.0, -37.8, 3.8, -28.8, 15.4, 17.2, WALL, WALL2);
      m.box(-16.2, -38.0, 4.0, -28.6, 17.2, 18.0, CYAN, CYAN);
      m.box(-14.5, -36.4, 2.2, -29.2, 18.0, 20.6, WALL, WALL2);
      m.box(-12.3, -35.8, 0.0, -29.6, 20.6, 22.4, WALL, CYAN);
      m.box(-12.5, -36.0, 0.2, -29.4, 22.0, 22.6, CYAN, CYAN);

      // Ступенчатый кровельный аттик над центральным актовым блоком (u ∈ [-15.8, 5.6], v ∈ [-28.6, -10.2])
      m.box(-15.8, -28.6, 5.6, -10.2, 17.6, 20.4, WALL2, ROOF);
      m.walls(rect(-15.9, -28.7, 5.7, -10.1), 19.6, 20.3, CYAN);
      m.box(-12.8, -25.4, 2.6, -13.2, 20.4, 21.8, GLASS_COOL, CYAN);

      // Кровельные аттики на левом и правом угловых ризалитах главного фасада (по углам OSM)
      m.box(-69.2, -36.5, -54.2, -24.5, 17.6, 19.4, WALL2, ROOF);
      m.walls(rect(-69.3, -36.6, -54.1, -24.4), 18.9, 19.5, CYAN);
      m.box(41.3, -36.8, 53.5, -24.5, 17.6, 19.4, WALL2, ROOF);
      m.walls(rect(41.2, -36.9, 53.6, -24.4), 18.9, 19.5, CYAN);

      return m.mesh();
    }

    var MODEL_MATERIAL = { ambient: 0.62, diffuse: 0.62, shininess: 24, specularColor: [70, 70, 70] };
    var LIT_MATERIAL = { ambient: 0.74, diffuse: 0.5, shininess: 40, specularColor: [80, 80, 80] };

    var specs = [
      { id: 'model-mosque', bid: 'r6012185', lm: 'Сердце Чечни', origin: [45.69407768, 43.31801782], mk: buildMosque, material: LIT_MATERIAL },
      { id: 'model-city', bid: 'w251359497', lm: 'Грозный-Сити', origin: CITY_ORIGIN, mk: buildCity, material: LIT_MATERIAL },
      { id: 'model-arena', bid: ARENA, lm: 'Ахмат Арена', mk: buildArena, material: LIT_MATERIAL },
      { id: 'model-ahmat', bid: AHMAT, lm: 'Ахмат Тауэр', year: 2016, mk: function () { return buildAhmat(false); }, material: MODEL_MATERIAL },
      { id: 'model-ahmat-ghost', bid: AHMAT, lm: 'Ахмат Тауэр', year: 2016, ghost: 1, mk: function () { return buildAhmat(true); } },
      { id: 'model-mall', bid: MALL, lm: 'Грозный Молл', mk: buildMall, material: LIT_MATERIAL },
      { id: 'model-coliseum', bid: COLISEUM, lm: 'Колизей', mk: buildColiseum, material: LIT_MATERIAL },
      { id: 'model-memorial', bid: MEMORIAL, lm: 'Мемориал Славы', mk: buildMemorial, material: LIT_MATERIAL },
      { id: 'model-chgu', bid: CHGU_MAIN, lm: 'ЧГУ, главный корпус', mk: buildChguMain, material: LIT_MATERIAL }
    ];

    var models = specs.filter(function (md) {
      return byId[md.bid] && byId[md.bid].length > 0;
    }).map(function (md) {
      var out = {
        id: md.id,
        bid: md.bid,
        lm: md.lm,
        origin: md.origin || byId[md.bid][0].c,
        mesh: md.mk()
      };
      if (md.year != null) out.year = md.year;
      if (md.ghost) out.ghost = md.ghost;
      if (md.material) out.material = md.material;
      return out;
    });

    var baseHeights = {};
    var setBase = function (id, h) { if (byId[id] && byId[id].length > 0) baseHeights[id] = h; };
    setBase('r6012185', 7);
    CITY_TOWERS.forEach(function (t) { setBase(t[0], 1.5); });
    setBase(AHMAT, 0.6);
    setBase(ARENA, 0.5);
    setBase(ARENA_W, 0.5);
    setBase(MALL, 0.4);
    setBase(COLISEUM, 0.4);
    setBase(MEMORIAL, 0.4);
    setBase(CHGU_MAIN, 0.6);

    var flood = {
      'Сердце Чечни': 330,
      'Грозный-Сити': 380,
      'Ахмат Арена': 460,
      'Грозный Молл': 380,
      'Колизей': 260,
      'Мемориал Славы': 240,
      'ЧГУ, главный корпус': 240
    };

    return { models: models, baseHeights: baseHeights, flood: flood };
  };
})();

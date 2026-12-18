/* 3D-модели знаковых мечетей, храма, спортивных дворцов и ТРЦ Грозного (Pack 2).
   Геометрия строится процедурно по реальным контурам OpenStreetMap и кадастра в метрах (восток, север, вверх). */
(function () {
  'use strict';

  window.GZ_MODEL_PACKS = window.GZ_MODEL_PACKS || [];
  window.GZ_MODEL_PACKS.push(function (ctx) {
    var MeshBuilder = window.GZ_MeshBuilder;
    if (!MeshBuilder) {
      return { models: [], baseHeights: {}, flood: {} };
    }

    var byId = (ctx && ctx.byId) || {};
    var MKX = (ctx && ctx.MKX) || 81000;
    var MKY = (ctx && ctx.MKY) || 110574;

    var LIT_MATERIAL = { ambient: 0.74, diffuse: 0.5, shininess: 40, specularColor: [80, 80, 80] };

    // ---------- общие геометрические утилиты ----------
    function rect(x0, y0, x1, y1) {
      return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    }

    function ensureCCW(ring) {
      var area = 0, n = ring.length, i;
      for (i = 0; i < n; i++) {
        var a = ring[i], b = ring[(i + 1) % n];
        area += a[0] * b[1] - b[0] * a[1];
      }
      return area < 0 ? ring.slice().reverse() : ring.slice();
    }

    function rotRing(ring, deg) {
      var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      return ring.map(function (q) {
        return [q[0] * c - q[1] * s, q[0] * s + q[1] * c];
      });
    }

    function toLocal(o, origin) {
      var r = o.p[0];
      var last = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]
        ? r.length - 1 : r.length;
      var out = [];
      for (var i = 0; i < last; i++) {
        out.push([(r[i][0] - origin[0]) * MKX, (r[i][1] - origin[1]) * MKY]);
      }
      return out;
    }

    function bboxOf(ring) {
      var u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (var i = 0; i < ring.length; i++) {
        var p = ring[i];
        if (p[0] < u0) u0 = p[0];
        if (p[0] > u1) u1 = p[0];
        if (p[1] < v0) v0 = p[1];
        if (p[1] > v1) v1 = p[1];
      }
      return {
        u0: u0, u1: u1, v0: v0, v1: v1,
        w: u1 - u0, h: v1 - v0,
        cu: (u0 + u1) * 0.5, cv: (v0 + v1) * 0.5,
        hw: (u1 - u0) * 0.5, hh: (v1 - v0) * 0.5
      };
    }

    // Купол вращения по профилю [[r, z], ...] со сглаженными нормалями (для восточных и луковичных куполов)
    function latheDome(m, cx, cy, z0, profile, col, seg, altCol) {
      seg = seg || 16;
      var nr = profile.length;
      // Вычисляем касательную профиля (dr, dz) -> внешняя нормаль (dz, -dr)
      var nrmR = [], nrmZ = [];
      var j, i;
      for (j = 0; j < nr; j++) {
        var j0 = Math.max(0, j - 1), j1 = Math.min(nr - 1, j + 1);
        var dr = profile[j1][0] - profile[j0][0];
        var dz = profile[j1][1] - profile[j0][1];
        var l = Math.hypot(dz, dr) || 1;
        nrmR.push(dz / l);
        nrmZ.push(-dr / l);
      }
      function pt(ii, jj) {
        var th = 2 * Math.PI * ii / seg;
        var ct = Math.cos(th), st = Math.sin(th);
        var rr = profile[jj][0], zz = z0 + profile[jj][1];
        var nx = nrmR[jj] * ct, ny = nrmR[jj] * st, nz = nrmZ[jj];
        if (rr < 1e-4) { nx = 0; ny = 0; nz = 1; }
        var nl = Math.hypot(nx, ny, nz) || 1;
        return { p: [cx + rr * ct, cy + rr * st, zz], n: [nx / nl, ny / nl, nz / nl] };
      }
      for (j = 0; j < nr - 1; j++) {
        var rA = profile[j][0], rB = profile[j + 1][0];
        for (i = 0; i < seg; i++) {
          var a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
          var cUse = (altCol && (i % 2 === 1)) ? altCol : col;
          if (rB < 1e-4) {
            m.tri(a.p, b.p, c.p, cUse, a.n, b.n, c.n);
          } else if (rA < 1e-4) {
            m.tri(a.p, c.p, d.p, cUse, a.n, c.n, d.n);
          } else {
            m.tri(a.p, b.p, c.p, cUse, a.n, b.n, c.n);
            m.tri(a.p, c.p, d.p, cUse, a.n, c.n, d.n);
          }
        }
      }
    }

    // Русский православный луковичный купол (главка)
    function onionDome(m, cx, cy, z0, r, h, col, seg, altCol) {
      var prof = [
        [r * 0.66, 0.00 * h],
        [r * 0.90, 0.14 * h],
        [r * 1.03, 0.30 * h],
        [r * 0.96, 0.48 * h],
        [r * 0.72, 0.66 * h],
        [r * 0.40, 0.80 * h],
        [r * 0.16, 0.91 * h],
        [0.0,      1.00 * h]
      ];
      latheDome(m, cx, cy, z0, prof, col, seg || 14, altCol);
    }

    // Восточный стрельчатый (самаркандский) купол
    function samarkandDome(m, cx, cy, z0, r, h, col, seg, altCol) {
      var prof = [
        [r * 0.95, 0.00 * h],
        [r * 1.02, 0.18 * h],
        [r * 0.97, 0.38 * h],
        [r * 0.84, 0.58 * h],
        [r * 0.63, 0.75 * h],
        [r * 0.36, 0.89 * h],
        [0.0,      1.00 * h]
      ];
      latheDome(m, cx, cy, z0, prof, col, seg || 18, altCol);
    }

    // Православный золотой крест на яблоке
    function orthoCross(m, cx, cy, z0, h, col) {
      var rBall = Math.max(0.18, h * 0.11);
      m.dome(cx, cy, z0 - rBall * 0.3, rBall, rBall * 1.2, col, 8, 3);
      var stemW = Math.max(0.10, h * 0.06);
      m.box(cx - stemW, cy - stemW, cx + stemW, cy + stemW, z0, z0 + h, col, col);
      // Основная перекладина
      var armW = h * 0.34;
      m.box(cx - armW, cy - stemW, cx + armW, cy + stemW, z0 + h * 0.58, z0 + h * 0.69, col, col);
      // Верхняя перекладина
      var topW = h * 0.17;
      m.box(cx - topW, cy - stemW, cx + topW, cy + stemW, z0 + h * 0.80, z0 + h * 0.88, col, col);
    }

    // Золотой шпиль-алем для мечети (с шарами)
    function finial(m, cx, cy, z0, h, col) {
      m.frustum(cx, cy, z0, z0 + h, Math.max(0.24, h * 0.09), 0, 8, col);
      m.dome(cx, cy, z0 + h * 0.18, h * 0.12, h * 0.14, col, 8, 3);
      m.dome(cx, cy, z0 + h * 0.46, h * 0.09, h * 0.10, col, 8, 3);
    }

    // Сглаженная параметрическая оболочка кровли на сетке [u0..u1] x [v0..v1]
    function curvedRoof(m, u0, u1, v0, v1, nu, nv, zFn, colFn, skirtZ) {
      var du = (u1 - u0) / nu, dv = (v1 - v0) / nv;
      var epsU = du * 0.25, epsV = dv * 0.25;
      var grid = [];
      var i, j;
      for (i = 0; i <= nu; i++) {
        var row = [];
        var u = u0 + du * i;
        for (j = 0; j <= nv; j++) {
          var v = v0 + dv * j;
          var z = zFn(u, v);
          var dzdu = (zFn(u + epsU, v) - zFn(u - epsU, v)) / (2 * epsU);
          var dzdv = (zFn(u, v + epsV) - zFn(u, v - epsV)) / (2 * epsV);
          var nx = -dzdu, ny = -dzdv, nz = 1;
          var nl = Math.hypot(nx, ny, nz) || 1;
          row.push({ p: [u, v, z], n: [nx / nl, ny / nl, nz / nl] });
        }
        grid.push(row);
      }
      for (i = 0; i < nu; i++) {
        for (j = 0; j < nv; j++) {
          var a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
          var col = colFn(i, j, nu, nv);
          m.tri(a.p, b.p, c.p, col, a.n, b.n, c.n);
          m.tri(a.p, c.p, d.p, col, a.n, c.n, d.n);
        }
      }
      // Боковые торцы-юбки, чтобы кровля не висела в воздухе
      if (skirtZ != null) {
        var skirtCol = colFn(0, 0, nu, nv);
        for (i = 0; i < nu; i++) {
          var p0 = grid[i][0].p, p1 = grid[i + 1][0].p;
          m.quad([p0[0], p0[1], skirtZ], [p1[0], p1[1], skirtZ], p1, p0, skirtCol);
          var q0 = grid[i + 1][nv].p, q1 = grid[i][nv].p;
          m.quad([q0[0], q0[1], skirtZ], [q1[0], q1[1], skirtZ], q1, q0, skirtCol);
        }
        for (j = 0; j < nv; j++) {
          var r0 = grid[nu][j].p, r1 = grid[nu][j + 1].p;
          m.quad([r0[0], r0[1], skirtZ], [r1[0], r1[1], skirtZ], r1, r0, skirtCol);
          var s0 = grid[0][j + 1].p, s1 = grid[0][j].p;
          m.quad([s0[0], s0[1], skirtZ], [s1[0], s1[1], skirtZ], s1, s0, skirtCol);
        }
      }
    }

    // Плавная 3D-арка/ребро жёсткости, точно повторяющее криволинейную кровлю (без «ступенек»)
    function curvedRib(m, pts, halfW, hUp, hDown, col, sideCol) {
      var sc = sideCol || col;
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i], b = pts[i + 1];
        var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        var nx = -dy / l * halfW, ny = dx / l * halfW;
        var aLT = [a[0] + nx, a[1] + ny, a[2] + hUp], bLT = [b[0] + nx, b[1] + ny, b[2] + hUp];
        var aRT = [a[0] - nx, a[1] - ny, a[2] + hUp], bRT = [b[0] - nx, b[1] - ny, b[2] + hUp];
        var aLB = [a[0] + nx, a[1] + ny, a[2] - hDown], bLB = [b[0] + nx, b[1] + ny, b[2] - hDown];
        var aRB = [a[0] - nx, a[1] - ny, a[2] - hDown], bRB = [b[0] - nx, b[1] - ny, b[2] - hDown];
        m.quad(aRT, bRT, bLT, aLT, col);
        m.quad(bLB, aLB, aLT, bLT, sc);
        m.quad(aRB, bRB, bRT, aRT, sc);
      }
    }

    // Двускатная кровля (axis === 'v': конёк вдоль v; axis === 'u': конёк вдоль u)
    function gableRoof(m, x0, y0, x1, y1, z0, zPeak, axis, roofCol, gableCol) {
      var mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
      var gc = gableCol || roofCol;
      if (axis === 'v') {
        m.quad([x0, y0, z0], [x0, y1, z0], [mx, y1, zPeak], [mx, y0, zPeak], roofCol);
        m.quad([x1, y1, z0], [x1, y0, z0], [mx, y0, zPeak], [mx, y1, zPeak], roofCol);
        m.tri([x0, y0, z0], [x1, y0, z0], [mx, y0, zPeak], gc);
        m.tri([x1, y1, z0], [x0, y1, z0], [mx, y1, zPeak], gc);
      } else {
        m.quad([x0, y0, z0], [x1, y0, z0], [x1, my, zPeak], [x0, my, zPeak], roofCol);
        m.quad([x1, y1, z0], [x0, y1, z0], [x0, my, zPeak], [x1, my, zPeak], roofCol);
        m.tri([x0, y1, z0], [x0, y0, z0], [x0, my, zPeak], gc);
        m.tri([x1, y0, z0], [x1, y1, z0], [x1, my, zPeak], gc);
      }
    }

    // Четырёхскатная (вальмовая) кровля
    function hipRoof(m, x0, y0, x1, y1, z0, zPeak, inset, col) {
      var ix0 = x0 + inset, ix1 = x1 - inset, iy0 = y0 + inset, iy1 = y1 - inset;
      if (ix0 >= ix1) { ix0 = ix1 = (x0 + x1) * 0.5; }
      if (iy0 >= iy1) { iy0 = iy1 = (y0 + y1) * 0.5; }
      m.quad([x0, y0, z0], [x1, y0, z0], [ix1, iy0, zPeak], [ix0, iy0, zPeak], col);
      m.quad([x1, y0, z0], [x1, y1, z0], [ix1, iy1, zPeak], [ix1, iy0, zPeak], col);
      m.quad([x1, y1, z0], [x0, y1, z0], [ix0, iy1, zPeak], [ix1, iy1, zPeak], col);
      m.quad([x0, y1, z0], [x0, y0, z0], [ix0, iy0, zPeak], [ix0, iy1, zPeak], col);
      if (ix1 > ix0 && iy1 > iy0) {
        m.cap(rect(ix0, iy0, ix1, iy1), zPeak, col);
      }
    }

    // Ритмичные оконные пролёты вдоль отрезка [a -> b] (для CCW стены)
    function wallBays(m, a, b, z0, z1, bays, wallCol, winCol, marginFrac) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var mf = marginFrac || 0.22;
      for (var k = 0; k < bays; k++) {
        var t0 = k / bays, t1 = (k + 1) / bays;
        var dt = (t1 - t0) * mf;
        var p0 = [a[0] + dx * t0, a[1] + dy * t0];
        var p1 = [a[0] + dx * (t0 + dt), a[1] + dy * (t0 + dt)];
        var p2 = [a[0] + dx * (t1 - dt), a[1] + dy * (t1 - dt)];
        var p3 = [a[0] + dx * t1, a[1] + dy * t1];
        m.quad([p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1], wallCol);
        m.quad([p1[0], p1[1], z0], [p2[0], p2[1], z0], [p2[0], p2[1], z1], [p1[0], p1[1], z1], winCol);
        m.quad([p2[0], p2[1], z0], [p3[0], p3[1], z0], [p3[0], p3[1], z1], [p2[0], p2[1], z1], wallCol);
      }
    }

    // =========================================================================
    // 1. Мечеть имени Пророка Исы (w1436002394)
    // Бухарско-самаркандский стиль: тёплый песчаник, бирюзовые глазурованные
    // порталы-пиштаки, величественный бирюзовый купол на изразцовом барабане,
    // 4 угловых бирюзовых купола и 4 стройных минарета (~50 м) с бирюзовыми поясами.
    // =========================================================================
    function buildIsaMosque() {
      var arr = byId['w1436002394'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = -15.2;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv, hw = bb.hw, hh = bb.hh;
      var u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;

      var PLINTH = [0.68, 0.58, 0.45];
      var SAND = [0.91, 0.80, 0.63];
      var SAND2 = [0.80, 0.69, 0.52];
      var TURQ = [0.14, 0.58, 0.72];
      var TURQ_HI = [0.22, 0.71, 0.84];
      var COBALT = [0.11, 0.34, 0.62];
      var GLOW = [1.0, 0.86, 0.50];
      var GOLD = [1.0, 0.80, 0.30];
      var ROOF = [0.76, 0.66, 0.52];

      // Ступенчатый цоколь из тёплого песчаника по реальному контуру
      m.box(u0 - 0.8, v0 - 0.8, u1 + 0.8, v1 + 0.8, 0.4, 1.5, PLINTH, SAND2);
      m.box(u0, v0, u1, v1, 1.5, 3.0, SAND2, SAND);

      // Основной объём молельного зала (z = 3.0..13.8) с освещёнными аркадами
      var wallRing = rect(u0, v0, u1, v1);
      m.walls(wallRing, 3.0, 4.4, SAND);
      for (var ei = 0; ei < 4; ei++) {
        wallBays(m, wallRing[ei], wallRing[(ei + 1) % 4], 4.4, 10.6, 7, SAND, GLOW, 0.28);
      }
      m.walls(wallRing, 10.6, 11.8, SAND2);
      m.walls(wallRing, 11.8, 13.0, TURQ);        // бирюзовый изразцовый фриз по периметру
      m.walls(wallRing, 13.0, 14.0, SAND);        // зубчатый парапет
      m.cap(wallRing, 13.6, ROOF);

      // Четыре монументальных бухарских портала-пиштака (север/юг чуть выше)
      var buildPishtak = function (dirX, dirY, hTop) {
        var isX = dirX !== 0;
        var wHalf = 8.4, nicheW = 4.6, depth = 3.4;
        if (isX) {
          var xIn = cu + dirX * (hw - 0.6);
          var xOut = cu + dirX * (hw + depth);
          var xa = Math.min(xIn, xOut), xb = Math.max(xIn, xOut);
          // Внешняя песчаниковая рама пиштака
          m.box(xa, cv - wHalf, xb, cv + wHalf, 1.5, hTop, SAND, SAND2);
          // Бирюзовая мозаичная окантовка и верхний пояс тимпана
          var xFace = cu + dirX * (hw + depth + 0.18);
          var xfa = Math.min(xOut, xFace), xfb = Math.max(xOut, xFace);
          m.box(xfa, cv - wHalf + 0.7, xfb, cv + wHalf - 0.7, 2.2, hTop - 0.7, TURQ, TURQ);
          m.box(xfa, cv - wHalf + 1.5, xfb, cv + wHalf - 1.5, 2.2, hTop - 2.3, COBALT, COBALT);
          // Светящаяся арочная ниша айвана
          var xGlow = cu + dirX * (hw + depth + 0.34);
          var xga = Math.min(xFace, xGlow), xgb = Math.max(xFace, xGlow);
          m.box(xga, cv - nicheW, xgb, cv + nicheW, 1.8, hTop - 4.4, GLOW, GOLD);
          m.box(xa - 0.2, cv - wHalf - 0.2, xb + 0.2, cv + wHalf + 0.2, hTop - 0.6, hTop + 0.4, TURQ_HI, GOLD);
        } else {
          var yIn = cv + dirY * (hh - 0.6);
          var yOut = cv + dirY * (hh + depth);
          var ya = Math.min(yIn, yOut), yb = Math.max(yIn, yOut);
          m.box(cu - wHalf, ya, cu + wHalf, yb, 1.5, hTop, SAND, SAND2);
          var yFace = cv + dirY * (hh + depth + 0.18);
          var yfa = Math.min(yOut, yFace), yfb = Math.max(yOut, yFace);
          m.box(cu - wHalf + 0.7, yfa, cu + wHalf - 0.7, yfb, 2.2, hTop - 0.7, TURQ, TURQ);
          m.box(cu - wHalf + 1.5, yfa, cu + wHalf - 1.5, yfb, 2.2, hTop - 2.3, COBALT, COBALT);
          var yGlow = cv + dirY * (hh + depth + 0.34);
          var yga = Math.min(yFace, yGlow), ygb = Math.max(yFace, yGlow);
          m.box(cu - nicheW, yga, cu + nicheW, ygb, 1.8, hTop - 4.4, GLOW, GOLD);
          m.box(cu - wHalf - 0.2, ya - 0.2, cu + wHalf + 0.2, yb + 0.2, hTop - 0.6, hTop + 0.4, TURQ_HI, GOLD);
        }
      };
      buildPishtak(0, 1, 20.0);
      buildPishtak(0, -1, 19.2);
      buildPishtak(1, 0, 18.0);
      buildPishtak(-1, 0, 18.0);

      // Второй ступенчатый восьмигранный подиум центрального купола
      m.box(cu - 15.6, cv - 15.2, cu + 15.6, cv + 15.2, 13.6, 16.4, SAND, ROOF);
      m.walls(rect(cu - 15.7, cv - 15.3, cu + 15.7, cv + 15.3), 15.6, 16.5, TURQ);

      // Изразцовый барабан центрального купола с арочными окнами и поясами бирюзы
      m.cylinder(cu, cv, 16.4, 18.2, 11.4, 20, SAND2, TURQ);
      m.cylinder(cu, cv, 18.2, 21.8, 10.7, 20, GLOW, false);
      for (var dp = 0; dp < 12; dp++) {
        var da = 2 * Math.PI * dp / 12;
        m.cylinder(cu + 10.95 * Math.cos(da), cv + 10.95 * Math.sin(da), 18.0, 22.0, 0.58, 6, TURQ, false);
      }
      m.cylinder(cu, cv, 21.8, 23.4, 11.1, 20, COBALT, TURQ);
      m.ring(cu, cv, 23.2, 24.0, 10.2, 11.6, 20, GOLD, TURQ_HI);

      // Величественный бирюзовый ребристый купол Самарканда + золотой алем (верх ~41 м)
      samarkandDome(m, cu, cv, 23.8, 11.3, 11.4, TURQ, 20, TURQ_HI);
      m.ring(cu, cv, 34.4, 35.1, 0.8, 1.9, 12, GOLD, GOLD);
      finial(m, cu, cv, 34.9, 6.2, GOLD);

      // 4 угловых бирюзовых купола на изразцовых барабанах
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var qx = cu + sg[0] * (hw - 8.2), qy = cv + sg[1] * (hh - 8.0);
        m.cylinder(qx, qy, 13.6, 15.4, 4.4, 12, SAND, TURQ);
        m.cylinder(qx, qy, 15.4, 16.4, 4.5, 12, COBALT, TURQ_HI);
        samarkandDome(m, qx, qy, 16.3, 4.5, 4.8, TURQ, 12, TURQ_HI);
        finial(m, qx, qy, 20.9, 2.8, GOLD);
      });

      // 4 стройных высоких минарета (~50.5 м) по углам с бирюзовыми кольцами, светящимися фонарями и золотыми шпилями
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var mx = cu + sg[0] * (hw - 0.6), my = cv + sg[1] * (hh - 0.6);
        m.frustum(mx, my, 0.4, 10.5, 3.0, 2.5, 8, SAND);
        m.frustum(mx, my, 10.5, 12.0, 2.65, 2.65, 10, TURQ);
        m.frustum(mx, my, 12.0, 23.5, 2.35, 2.05, 10, SAND);
        // Первый бирюзово-золотой пояс-балкон
        m.frustum(mx, my, 23.5, 24.7, 2.55, 2.75, 10, TURQ_HI);
        m.cylinder(mx, my, 24.7, 25.6, 2.45, 10, GLOW, TURQ);
        // Верхний ствол с чередующимися бирюзовыми изразцовыми кольцами
        m.frustum(mx, my, 25.6, 32.0, 1.95, 1.80, 10, SAND);
        m.cylinder(mx, my, 32.0, 33.2, 1.86, 10, TURQ, false);
        m.frustum(mx, my, 33.2, 38.6, 1.76, 1.65, 10, SAND);
        // Верхний консольный балкон-шерефе
        m.frustum(mx, my, 38.6, 39.8, 1.80, 2.65, 10, COBALT);
        m.cylinder(mx, my, 39.8, 40.7, 2.65, 10, TURQ_HI, GOLD);
        // Светящийся арочный фонарь
        m.cylinder(mx, my, 40.7, 44.2, 1.68, 10, GLOW, TURQ);
        for (var k = 0; k < 6; k++) {
          var ka = 2 * Math.PI * k / 6;
          m.cylinder(mx + 1.82 * Math.cos(ka), my + 1.82 * Math.sin(ka), 40.7, 44.2, 0.24, 5, SAND, false);
        }
        // Бирюзовый куполок и высокий золотой шпиль
        samarkandDome(m, mx, my, 44.0, 1.95, 3.6, TURQ, 10, TURQ_HI);
        finial(m, mx, my, 47.4, 3.8, GOLD);
      });

      return m.mesh();
    }

    // =========================================================================
    // 2. Мечеть имени Шейха Мансура (w249930510)
    // Светлый известняк по реальному контуру (~38,7 × 17,5 м): ярусный зал с
    // тёплыми арочными окнами, серебристо-бирюзовый главный купол с золотым шпилем,
    // 4 угловых купола и 4 высоких минарета (~44 м) с балконами и золотыми навершиями.
    // =========================================================================
    function buildMansurMosque() {
      var arr = byId['w249930510'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = -3.79;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv, hw = bb.hw, hh = bb.hh;
      var u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;

      var PLINTH = [0.72, 0.70, 0.66];
      var STONE = [0.95, 0.93, 0.88];
      var STONE2 = [0.84, 0.81, 0.76];
      var DOME = [0.44, 0.66, 0.78];
      var DOME_HI = [0.56, 0.76, 0.86];
      var GLOW = [1.0, 0.88, 0.56];
      var GOLD = [1.0, 0.80, 0.30];
      var ROOF = [0.78, 0.76, 0.72];

      // Известняковый стилобат по точному контуру
      m.box(u0 - 0.6, v0 - 0.6, u1 + 0.6, v1 + 0.6, 0.4, 1.5, PLINTH, STONE2);

      // 1-й ярус молельного зала (z = 1.5..10.6) с арочными окнами
      var wallRing = rect(u0, v0, u1, v1);
      m.walls(wallRing, 1.5, 2.8, STONE2);
      wallBays(m, [u0, v0], [u1, v0], 2.8, 9.2, 7, STONE, GLOW, 0.25);
      wallBays(m, [u1, v0], [u1, v1], 2.8, 9.2, 3, STONE, GLOW, 0.25);
      wallBays(m, [u1, v1], [u0, v1], 2.8, 9.2, 7, STONE, GLOW, 0.25);
      wallBays(m, [u0, v1], [u0, v0], 2.8, 9.2, 3, STONE, GLOW, 0.25);
      m.walls(wallRing, 9.2, 10.6, STONE);
      m.box(u0 - 0.35, v0 - 0.35, u1 + 0.35, v1 + 0.35, 10.6, 11.4, STONE2, ROOF);

      // Парадный северный входной портал (v = v1)
      m.box(cu - 4.8, v1 - 0.4, cu + 4.8, v1 + 2.4, 1.5, 12.2, STONE, STONE2);
      m.box(cu - 3.0, v1 + 2.2, cu + 3.0, v1 + 2.55, 1.8, 9.6, GLOW, GOLD);
      m.dome(cu, v1 + 1.0, 12.2, 2.8, 2.4, DOME, 10, 4);
      finial(m, cu, v1 + 1.0, 14.5, 1.8, GOLD);

      // 2-й ярус центрального зала (z = 11.4..15.0)
      var cW = 9.4, cH = 7.4;
      var tier2 = rect(cu - cW, cv - cH, cu + cW, cv + cH);
      m.walls(tier2, 11.4, 12.2, STONE2);
      wallBays(m, [cu - cW, cv - cH], [cu + cW, cv - cH], 12.2, 14.4, 4, STONE, GLOW, 0.26);
      wallBays(m, [cu + cW, cv - cH], [cu + cW, cv + cH], 12.2, 14.4, 3, STONE, GLOW, 0.26);
      wallBays(m, [cu + cW, cv + cH], [cu - cW, cv + cH], 12.2, 14.4, 4, STONE, GLOW, 0.26);
      wallBays(m, [cu - cW, cv + cH], [cu - cW, cv - cH], 12.2, 14.4, 3, STONE, GLOW, 0.26);
      m.extrude(tier2, 14.4, 15.2, STONE, ROOF);

      // Боковые полукупола вдоль длинной оси (восточное и западное крылья)
      [-1, 1].forEach(function (sx) {
        m.dome(cu + sx * 10.2, cv, 11.4, 5.4, 4.6, DOME, 14, 5);
      });

      // Световой барабан и главный серебристо-бирюзовый купол со шпилем (~30 м)
      m.cylinder(cu, cv, 15.2, 16.4, 7.1, 18, STONE2, STONE);
      m.cylinder(cu, cv, 16.4, 18.8, 6.65, 18, GLOW, false);
      for (var k = 0; k < 12; k++) {
        var ka = 2 * Math.PI * k / 12;
        m.cylinder(cu + 6.8 * Math.cos(ka), cv + 6.8 * Math.sin(ka), 16.3, 19.0, 0.36, 5, STONE, false);
      }
      m.ring(cu, cv, 18.8, 19.5, 6.2, 7.3, 18, STONE, GOLD);
      samarkandDome(m, cu, cv, 19.3, 7.1, 6.8, DOME, 18, DOME_HI);
      finial(m, cu, cv, 25.9, 4.2, GOLD);

      // 4 угловых купола
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var qx = cu + sg[0] * (hw - 5.2), qy = cv + sg[1] * (hh - 3.6);
        m.cylinder(qx, qy, 11.4, 13.0, 2.7, 10, STONE, STONE2);
        m.dome(qx, qy, 12.9, 2.75, 2.7, DOME_HI, 10, 4);
        finial(m, qx, qy, 15.5, 1.9, GOLD);
      });

      // 4 высоких стройных минарета (~44.5 м) с двумя балконами и золотыми навершиями
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var mx = cu + sg[0] * (hw - 0.5), my = cv + sg[1] * (hh - 0.4);
        m.frustum(mx, my, 0.4, 10.8, 2.05, 1.72, 8, STONE);
        m.frustum(mx, my, 10.8, 21.8, 1.56, 1.38, 10, STONE);
        // 1-й балкон с тёплой подсветкой
        m.frustum(mx, my, 21.8, 22.8, 1.48, 2.15, 10, STONE2);
        m.cylinder(mx, my, 22.8, 23.6, 2.15, 10, GLOW, STONE);
        // 2-й ярус ствола
        m.frustum(mx, my, 23.6, 33.2, 1.30, 1.15, 10, STONE);
        // 2-й верхний балкон
        m.frustum(mx, my, 33.2, 34.1, 1.25, 1.92, 10, STONE2);
        m.cylinder(mx, my, 34.1, 34.9, 1.92, 10, GLOW, STONE);
        // Шейка, конический купол и золотой шпиль
        m.cylinder(mx, my, 34.9, 37.0, 1.05, 10, STONE, false);
        m.frustum(mx, my, 37.0, 42.2, 1.16, 0, 10, DOME);
        finial(m, mx, my, 41.6, 3.0, GOLD);
      });

      return m.mesh();
    }

    // =========================================================================
    // 3. Храм Михаила Архангела (w128805482)
    // Классический русский православный храм по реальному контуру (~13,5 × 24,2 м):
    // белоснежные стены, тёплые арочные окна, бирюзово-зелёная скатная кровля,
    // высокий центральный барабан с золотым луковичным куполом, 4 угловых купола
    // и западная колокольня с высоким золотым шпилем.
    // =========================================================================
    function buildChurch() {
      var arr = byId['w128805482'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = 34.11;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;
      var hw = bb.hw;

      var PLINTH = [0.76, 0.74, 0.70];
      var WHITE = [0.97, 0.96, 0.94];
      var WHITE2 = [0.89, 0.88, 0.85];
      var ROOF = [0.16, 0.56, 0.54];
      var ROOF_HI = [0.22, 0.66, 0.62];
      var GOLD = [1.0, 0.80, 0.28];
      var GOLD_HI = [1.0, 0.89, 0.46];
      var GLOW = [1.0, 0.85, 0.48];

      // Деление вдоль длинной оси: -v (ЮВ) = алтарная апсида, центр = четверик, +v (СЗ) = трапезная и колокольня
      var vApse = v0 + 2.6;
      var vNave0 = v0 + 2.6, vNave1 = v0 + 15.0;
      var vNaveC = (vNave0 + vNave1) * 0.5;
      var vRef1 = v1 - 4.8;
      var vBellC = v1 - 2.3;

      // Каменный цоколь по всему основанию храма
      m.box(u0 - 0.4, v0 + 1.8, u1 + 0.4, v1 + 0.4, 0.4, 1.5, PLINTH, WHITE2);

      // 1) Восточная полукруглая алтарная апсида (-v)
      m.cylinder(cu, vApse, 0.4, 1.5, 4.7, 12, PLINTH, WHITE2);
      m.cylinder(cu, vApse, 1.5, 8.6, 4.4, 12, WHITE, WHITE2);
      m.box(cu - 1.0, v0 - 1.9, cu + 1.0, v0 - 1.55, 3.6, 7.2, GLOW, WHITE);
      m.dome(cu, vApse, 8.5, 4.6, 2.5, ROOF, 12, 4);
      m.cylinder(cu, vApse - 1.2, 10.4, 12.2, 0.85, 8, WHITE, GOLD);
      onionDome(m, cu, vApse - 1.2, 12.1, 1.0, 2.1, GOLD, 10, GOLD_HI);
      orthoCross(m, cu, vApse - 1.2, 14.1, 1.5, GOLD);

      // 2) Основной четверик (главный объём храма, z = 1.5..11.2)
      var naveRing = rect(u0, vNave0, u1, vNave1);
      m.walls(naveRing, 1.5, 2.8, WHITE2);
      wallBays(m, [u0, vNave0], [u1, vNave0], 2.8, 9.4, 3, WHITE, GLOW, 0.30);
      wallBays(m, [u1, vNave0], [u1, vNave1], 2.8, 9.4, 3, WHITE, GLOW, 0.28);
      wallBays(m, [u1, vNave1], [u0, vNave1], 2.8, 9.4, 3, WHITE, GLOW, 0.30);
      wallBays(m, [u0, vNave1], [u0, vNave0], 2.8, 9.4, 3, WHITE, GLOW, 0.28);
      m.walls(naveRing, 9.4, 11.2, WHITE);
      // Карниз четверика и четырёхскатная бирюзово-зелёная кровля
      m.box(u0 - 0.35, vNave0 - 0.35, u1 + 0.35, vNave1 + 0.35, 11.0, 11.7, WHITE2, ROOF);
      hipRoof(m, u0 - 0.3, vNave0 - 0.3, u1 + 0.3, vNave1 + 0.3, 11.6, 14.5, 3.6, ROOF_HI);

      // Центральный световой барабан и главный золотой луковичный купол (верх ~28.8 м)
      m.box(cu - 3.6, vNaveC - 3.6, cu + 3.6, vNaveC + 3.6, 13.6, 15.2, WHITE, ROOF);
      m.cylinder(cu, vNaveC, 15.2, 19.8, 2.95, 16, WHITE, WHITE2);
      // Тёплые вертикальные арочные окна барабана
      for (var w = 0; w < 8; w++) {
        var wa = 2 * Math.PI * w / 8;
        var wx = cu + 2.96 * Math.cos(wa), wy = vNaveC + 2.96 * Math.sin(wa);
        m.cylinder(wx, wy, 16.0, 18.9, 0.42, 6, GLOW, false);
      }
      m.ring(cu, vNaveC, 19.4, 20.1, 2.5, 3.2, 16, WHITE2, GOLD);
      onionDome(m, cu, vNaveC, 19.9, 3.35, 5.7, GOLD, 16, GOLD_HI);
      orthoCross(m, cu, vNaveC, 25.5, 3.2, GOLD);

      // 4 угловые малые золотые луковичные главки
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var qx = cu + sg[0] * (hw - 2.3), qy = vNaveC + sg[1] * 4.3;
        m.cylinder(qx, qy, 12.6, 16.1, 1.25, 10, WHITE, WHITE2);
        onionDome(m, qx, qy, 15.9, 1.48, 3.2, GOLD, 12, GOLD_HI);
        orthoCross(m, qx, qy, 19.0, 1.9, GOLD);
      });

      // 3) Трапезная (соединение четверика с колокольней)
      var refW = hw - 1.1;
      var refRing = rect(cu - refW, vNave1, cu + refW, vRef1);
      m.walls(refRing, 1.5, 2.8, WHITE2);
      wallBays(m, [cu + refW, vNave1], [cu + refW, vRef1], 2.8, 7.6, 2, WHITE, GLOW, 0.28);
      wallBays(m, [cu - refW, vRef1], [cu - refW, vNave1], 2.8, 7.6, 2, WHITE, GLOW, 0.28);
      m.walls(refRing, 7.6, 9.0, WHITE);
      gableRoof(m, cu - refW - 0.3, vNave1, cu + refW + 0.3, vRef1, 8.9, 11.4, 'v', ROOF, WHITE);

      // 4) Западная колокольня (+v) с ярусом звона, шатром и высоким золотым шпилем (~34 м)
      var bw = 3.8, bd = 2.6;
      // Нижний ярус колокольни и крыльцо
      m.box(cu - bw, vBellC - bd, cu + bw, vBellC + bd, 1.5, 12.4, WHITE, WHITE2);
      m.box(cu - 2.2, vBellC + bd, cu + 2.2, vBellC + bd + 1.8, 0.4, 1.5, PLINTH, WHITE);
      m.box(cu - 1.5, vBellC + bd - 0.1, cu + 1.5, vBellC + bd + 0.35, 1.5, 6.4, GLOW, WHITE);
      gableRoof(m, cu - 2.4, vBellC + bd - 0.2, cu + 2.4, vBellC + bd + 2.0, 6.4, 8.2, 'v', ROOF, WHITE);
      // Средний ярус колокольни
      m.box(cu - 3.9, vBellC - 2.7, cu + 3.9, vBellC + 2.7, 12.2, 12.8, ROOF, WHITE);
      m.box(cu - 3.0, vBellC - 2.5, cu + 3.0, vBellC + 2.5, 12.8, 17.6, WHITE, WHITE2);
      // Открытый ярус звона (4 угловых столпа вокруг светящегося объёма)
      m.box(cu - 2.1, vBellC - 1.8, cu + 2.1, vBellC + 1.8, 17.6, 22.0, GLOW, WHITE);
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        m.box(
          cu + sg[0] * 2.25 - 0.55, vBellC + sg[1] * 1.95 - 0.55,
          cu + sg[0] * 2.25 + 0.55, vBellC + sg[1] * 1.95 + 0.55,
          17.6, 22.4, WHITE, WHITE2
        );
      });
      m.box(cu - 3.0, vBellC - 2.7, cu + 3.0, vBellC + 2.7, 22.2, 23.0, WHITE, ROOF);
      // Восьмигранный бирюзовый шатёр колокольни + золотая главка и высокий золотой шпиль
      m.frustum(cu, vBellC, 22.9, 28.0, 2.65, 0.60, 8, ROOF_HI);
      onionDome(m, cu, vBellC, 27.6, 1.05, 2.2, GOLD, 10, GOLD_HI);
      m.frustum(cu, vBellC, 29.6, 33.4, 0.26, 0, 8, GOLD);
      orthoCross(m, cu, vBellC, 32.8, 1.8, GOLD_HI);

      return m.mesh();
    }

    // =========================================================================
    // 4. Ледовая арена «Ахмат» (c2017022801712592)
    // Футуристический ледовый дворец 2026 года по точному 92-вершинному контуру
    // кадастра (~73 × 113 м): тёмное панорамное остекление, яркая ледяная
    // неоновая лента [0.42, 0.85, 1.0], скульптурная обтекаемая серебристо-белая
    // оболочка кровли с радиальными рёбрами и подсвеченный входной козырёк.
    // =========================================================================
    function buildIceArena() {
      var arr = byId['c2017022801712592'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = 3.68;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv, hw = bb.hw, hh = bb.hh;
      var v0 = bb.v0, v1 = bb.v1;

      var BASE = [0.17, 0.21, 0.29];
      var GLASS = [0.10, 0.19, 0.33];
      var GLASS_ICE = [0.22, 0.44, 0.62];
      var CYAN = [0.42, 0.85, 1.0];
      var CYAN_HI = [0.68, 0.94, 1.0];
      var SILVER = [0.90, 0.93, 0.97];
      var SILVER2 = [0.74, 0.80, 0.88];
      var ROOF_DECK = [0.26, 0.32, 0.40];

      // Нижний стилобат и остеклённый периметр по точному 92-вершинному вогнутому контуру
      m.walls(ring, 0.4, 1.9, BASE);
      m.walls(ring, 1.9, 6.7, GLASS);
      m.walls(ring, 6.7, 7.8, CYAN);           // яркая ледяная LED-лента по всему периметру
      m.walls(ring, 7.8, 10.3, GLASS_ICE);     // верхний остеклённый ярус
      m.walls(ring, 10.3, 11.4, SILVER2);
      m.polyCap(ring, 11.0, ROOF_DECK);        // триангуляция вогнутого контура

      // Скульптурная обтекаемая серебристо-белая оболочка кровли над ареной
      var su0 = cu - hw + 3.2, su1 = cu + hw - 3.2;
      var sv0 = cv - hh + 4.0, sv1 = cv + hh - 4.0;
      var sHW = (su1 - su0) * 0.5, sHH = (sv1 - sv0) * 0.5;
      var roofZ = function (u, v) {
        var nx = Math.max(-1, Math.min(1, (u - cu) / sHW));
        var ny = Math.max(-1, Math.min(1, (v - cv) / sHH));
        // Плавный аэродинамический купол с лёгкой волной вдоль арены
        var archU = Math.pow(Math.max(0, 1 - nx * nx), 0.72);
        var archV = Math.pow(Math.max(0, 1 - ny * ny * 0.86), 0.62);
        var crest = 1.0 + 0.10 * Math.cos(ny * Math.PI * 2);
        return 11.2 + 10.4 * archU * archV * crest;
      };
      curvedRoof(m, su0, su1, sv0, sv1, 14, 16, roofZ, function (i, j, nu, nv) {
        // Центральная светящаяся ледяная полоса вдоль конька кровли
        if (i === 6 || i === 7) return (j >= 2 && j <= nv - 3) ? CYAN_HI : SILVER;
        return (j % 2 === 0) ? SILVER : SILVER2;
      }, 11.0);

      // Скульптурные плавные поперечные рёбра жёсткости поверх оболочки
      for (var rk = 0; rk < 9; rk++) {
        var rv = sv0 + (sv1 - sv0) * (rk + 0.5) / 9;
        var ribPts = [];
        for (var rs = 0; rs <= 12; rs++) {
          var ru = su0 + (su1 - su0) * rs / 12;
          ribPts.push([ru, rv, roofZ(ru, rv)]);
        }
        curvedRib(m, ribPts, 0.55, 0.65, 0.25, SILVER, SILVER2);
      }

      // Светящиеся ледяные карнизные ребра вдоль длинных фасадов
      m.box(su0 - 1.2, sv0 + 6, su0 - 0.1, sv1 - 6, 11.1, 11.9, CYAN, CYAN_HI);
      m.box(su1 + 0.1, sv0 + 6, su1 + 1.2, sv1 - 6, 11.1, 11.9, CYAN, CYAN_HI);

      // Светящийся парадный входной козырёк и остеклённый вестибюль (южный фасад -v)
      m.box(cu - 16.0, v0 - 1.2, cu + 16.0, v0 + 1.5, 1.9, 9.6, GLASS_ICE, SILVER);
      m.box(cu - 18.5, v0 - 6.2, cu + 18.5, v0 + 0.8, 6.9, 8.2, SILVER, SILVER2);
      m.box(cu - 18.8, v0 - 6.5, cu + 18.8, v0 + 0.9, 6.4, 7.0, CYAN, CYAN_HI);
      for (var cp = -14; cp <= 14; cp += 7) {
        m.cylinder(cu + cp, v0 - 4.8, 0.4, 6.6, 0.45, 6, SILVER2, false);
      }
      // Северный акцентный вход (+v)
      m.box(cu - 13.0, v1 - 0.4, cu + 13.0, v1 + 3.6, 6.8, 7.9, SILVER, SILVER2);
      m.box(cu - 13.2, v1 - 0.4, cu + 13.2, v1 + 3.8, 6.3, 6.9, CYAN, CYAN_HI);

      return m.mesh();
    }

    // =========================================================================
    // 5. Дворец волейбола им. У. Ахтаева (w944742194)
    // Современный спортивный дворец на реальном скруглённом контуре (~163 × 67 м):
    // панорамное остекление с тёплым светом арены, белые конструктивные рёбра
    // фасада и выразительная сводчатая волнообразная спортивная кровля.
    // =========================================================================
    function buildVolleyball() {
      var arr = byId['w944742194'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = 4.52;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv, hw = bb.hw, hh = bb.hh;
      var u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;

      var BASE = [0.32, 0.36, 0.43];
      var WHITE = [0.94, 0.95, 0.97];
      var WHITE2 = [0.81, 0.85, 0.90];
      var GLASS = [0.16, 0.28, 0.44];
      var GLOW = [1.0, 0.87, 0.56];
      var ACCENT = [0.30, 0.68, 0.94];
      var ROOF = [0.89, 0.92, 0.96];
      var ROOF2 = [0.74, 0.79, 0.86];

      // Основной остеклённый периметр по точному 26-вершинному контуру OSM
      m.walls(ring, 0.4, 2.0, BASE);
      m.walls(ring, 2.0, 7.6, GLOW);           // тёплое свечение спортивной арены и фойе
      m.walls(ring, 7.6, 8.8, WHITE);          // белый конструктивный пояс
      m.walls(ring, 8.8, 9.5, ACCENT);         // небесно-голубая спортивная акцентная линия
      m.walls(ring, 9.5, 13.0, GLASS);         // верхний остеклённый ярус
      m.walls(ring, 13.0, 14.3, WHITE);        // верхний карниз
      m.polyCap(ring, 13.8, ROOF2);

      // Белые наружные конструктивные рёбра-пилоны вдоль всего скруглённого периметра
      var i, n = ring.length;
      for (i = 0; i < n; i++) {
        var a = ring[i], b = ring[(i + 1) % n];
        var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
        var nx = dy / (len || 1), ny = -dx / (len || 1);
        var steps = Math.max(1, Math.round(len / 9.0));
        for (var s = 0; s < steps; s++) {
          var t = (s + 0.5) / steps;
          var px = a[0] + dx * t + nx * 0.65;
          var py = a[1] + dy * t + ny * 0.65;
          m.beam([px - nx * 0.85, py - ny * 0.85], [px + nx * 0.85, py + ny * 0.85], 0.95, 1.8, 14.6, WHITE);
        }
      }

      // Выразительная сводчатая волнообразная кровля над главным залом (u ∈ [u0+7, u1-7])
      var ru0 = u0 + 7.5, ru1 = u1 - 7.5;
      var rv0 = v0 + 3.2, rv1 = v1 - 3.2;
      var rHW = (ru1 - ru0) * 0.5, rHH = (rv1 - rv0) * 0.5;
      var waveZ = function (u, v) {
        var nx = Math.max(-1, Math.min(1, (u - cu) / rHW));
        var ny = Math.max(-1, Math.min(1, (v - cv) / rHH));
        // Поперечный арочный свод + плавная волна высоты (пик 24.5 м в центре зала)
        var barrel = Math.pow(Math.max(0, 1 - ny * ny), 0.65);
        var longitudinal = 0.62 + 0.38 * Math.cos(nx * Math.PI * 0.85);
        var taper = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(nx), 4)), 0.35);
        return 13.8 + 10.6 * barrel * longitudinal * taper;
      };
      curvedRoof(m, ru0, ru1, rv0, rv1, 18, 12, waveZ, function (ii, jj, nu, nv) {
        // Светящийся продольный фонарь вдоль гребня арены
        if ((jj === 5 || jj === 6) && ii >= 3 && ii <= nu - 4) return GLOW;
        return (ii % 2 === 0) ? ROOF : ROOF2;
      }, 13.6);

      // 11 мощных белых плавных арочных ферм-рёбер поверх сводчатой кровли
      for (var fk = 0; fk < 11; fk++) {
        var fu = ru0 + (ru1 - ru0) * (fk + 0.5) / 11;
        var trussPts = [];
        for (var fs = 0; fs <= 10; fs++) {
          var fv = rv0 + (rv1 - rv0) * fs / 10;
          trussPts.push([fu, fv, waveZ(fu, fv)]);
        }
        curvedRib(m, trussPts, 0.65, 0.72, 0.28, WHITE, WHITE2);
      }

      // Парадный южный входной козырёк (обращённый к проспекту, v = v0)
      m.box(cu - 18.0, v0 - 5.2, cu + 18.0, v0 + 1.0, 7.6, 8.9, WHITE, WHITE2);
      m.box(cu - 18.2, v0 - 5.4, cu + 18.2, v0 + 1.0, 8.9, 9.4, ACCENT, WHITE);
      for (var col = -15; col <= 15; col += 6) {
        m.cylinder(cu + col, v0 - 4.0, 0.4, 7.6, 0.45, 6, WHITE, false);
      }

      return m.mesh();
    }

    // =========================================================================
    // 6. Центр спортивной борьбы им. Б. Сайтиева (w1436002268)
    // Современный 18-метровый центр борьбы 2025 года по точному контуру (~69 × 113 м):
    // тёмное панорамное остекление в обрамлении светлого камня, консольный козырёк
    // кровли с тёплой золотой полосой подсветки и ступенчатый центральный световой фонарь.
    // =========================================================================
    function buildWrestling() {
      var arr = byId['w1436002268'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = 3.5;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv;
      var u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;

      var BASE = [0.24, 0.27, 0.33];
      var STONE = [0.92, 0.89, 0.84];
      var STONE2 = [0.80, 0.77, 0.72];
      var GLASS = [0.12, 0.21, 0.34];
      var GLASS_LIT = [0.26, 0.40, 0.56];
      var GOLD = [1.0, 0.80, 0.36];
      var GOLD_HI = [1.0, 0.90, 0.62];
      var ROOF = [0.28, 0.32, 0.38];

      // Гранитный цоколь по точному контуру
      m.box(u0 - 0.5, v0 - 0.5, u1 + 0.5, v1 + 0.5, 0.4, 2.0, BASE, STONE2);

      // Панорамное остекление двух ярусов с каменным межэтажным поясом (z = 2.0..15.2)
      var wallRing = rect(u0, v0, u1, v1);
      m.walls(wallRing, 2.0, 8.2, GLASS);
      m.walls(wallRing, 8.2, 9.2, STONE2);
      m.walls(wallRing, 9.2, 15.2, GLASS_LIT);

      // Монументальные угловые каменные пилоны
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(function (pt) {
        var sx = pt[0] === u0 ? 1 : -1;
        var sy = pt[1] === v0 ? 1 : -1;
        m.box(
          Math.min(pt[0] - sx * 0.4, pt[0] + sx * 6.4),
          Math.min(pt[1] - sy * 0.4, pt[1] + sy * 6.4),
          Math.max(pt[0] - sx * 0.4, pt[0] + sx * 6.4),
          Math.max(pt[1] - sy * 0.4, pt[1] + sy * 6.4),
          2.0, 15.4, STONE, STONE2
        );
      });

      // Ритмичные вертикальные каменные рёбра-обрамления фасада по всем 4 стенам
      for (var ui = u0 + 11; ui < u1 - 9; ui += 9.5) {
        m.box(ui - 0.55, v0 - 0.55, ui + 0.55, v0 + 0.4, 2.0, 15.4, STONE, STONE2);
        m.box(ui - 0.55, v1 - 0.4, ui + 0.55, v1 + 0.55, 2.0, 15.4, STONE, STONE2);
      }
      for (var vi = v0 + 11; vi < v1 - 9; vi += 10.2) {
        m.box(u0 - 0.55, vi - 0.55, u0 + 0.4, vi + 0.55, 2.0, 15.4, STONE, STONE2);
        m.box(u1 - 0.4, vi - 0.55, u1 + 0.55, vi + 0.55, 2.0, 15.4, STONE, STONE2);
      }

      // Консольный козырёк кровли (вылет 2.4 м) с тёплой золотой полосой архитектурной подсветки
      var ov = 2.4;
      var visorRing = rect(u0 - ov, v0 - ov, u1 + ov, v1 + ov);
      m.walls(visorRing, 15.2, 15.8, BASE);
      m.walls(visorRing, 15.8, 16.7, GOLD);       // тёплая золотая полоса подсветки по периметру
      m.walls(visorRing, 16.7, 18.2, STONE);      // верхний фриз кровли (высота 18 м)
      m.cap(visorRing, 17.8, ROOF);
      for (var bi = 0; bi < 4; bi++) {
        m.beam(visorRing[bi], visorRing[(bi + 1) % 4], 1.1, 17.8, 18.7, STONE);
      }

      // Ступенчатый центральный световой фонарь арены борьбы
      var s1 = rect(cu - 22.0, cv - 36.0, cu + 22.0, cv + 36.0);
      m.walls(s1, 17.8, 19.6, GLASS);
      m.walls(s1, 19.6, 20.2, GOLD);
      m.extrude(s1, 20.2, 20.8, STONE, ROOF);

      // Верхний остеклённый двускатный фонарь с тёплым светом арены и поперечными фермами
      var fx0 = cu - 14.5, fx1 = cu + 14.5, fy0 = cv - 26.0, fy1 = cv + 26.0;
      m.walls(rect(fx0, fy0, fx1, fy1), 20.8, 21.5, STONE2);
      gableRoof(m, fx0, fy0, fx1, fy1, 21.5, 23.8, 'v', GOLD_HI, GOLD);
      for (var ky = fy0 + 5; ky < fy1 - 3; ky += 8.4) {
        m.beam([fx0, ky], [cu, ky], 0.75, 21.6, 23.9, STONE);
        m.beam([cu, ky], [fx1, ky], 0.75, 21.6, 23.9, STONE);
      }

      // Парадный южный входной портал с золотой подсветкой
      m.box(cu - 14.0, v0 - 4.4, cu + 14.0, v0 + 0.5, 6.2, 7.4, STONE, STONE2);
      m.box(cu - 14.2, v0 - 4.6, cu + 14.2, v0 + 0.5, 5.8, 6.3, GOLD, GOLD);
      m.box(cu - 11.0, v0 - 0.5, cu + 11.0, v0 + 0.4, 2.0, 6.0, GOLD_HI, STONE);
      for (var pc = -12; pc <= 12; pc += 6) {
        m.cylinder(cu + pc, v0 - 3.6, 0.4, 6.0, 0.42, 6, STONE, false);
      }

      return m.mesh();
    }

    // =========================================================================
    // 7. ТРЦ «Гранд Парк» (w76769120)
    // Многоуровневый современный торговый центр по точному контуру OSM (~65 × 162 м):
    // чередующиеся ленты тёмного стекла и кремового фасада, тёплые светящиеся
    // витрины, выразительный остеклённый входной атриум-ротонда на пр. Кадырова и парапет.
    // =========================================================================
    function buildGrandPark() {
      var arr = byId['w76769120'];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var DEG = 33.3;
      var m = new MeshBuilder(DEG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -DEG));
      var bb = bboxOf(ring);
      var cu = bb.cu, cv = bb.cv;
      var u0 = bb.u0, u1 = bb.u1, v0 = bb.v0, v1 = bb.v1;

      var BASE = [0.27, 0.30, 0.36];
      var CREAM = [0.94, 0.90, 0.82];
      var CREAM2 = [0.83, 0.78, 0.69];
      var ACCENT = [0.78, 0.54, 0.36];
      var GLASS = [0.15, 0.27, 0.42];
      var GLASS_HI = [0.30, 0.47, 0.64];
      var GLOW = [1.0, 0.84, 0.48];
      var GLOW_HI = [1.0, 0.92, 0.66];
      var ROOF = [0.26, 0.29, 0.35];

      // Основной 2-этажный коммерческий объём по точному контуру OSM (z = 0.4..13.4)
      var mainRing = rect(u0, v0, u1, v1);
      m.walls(mainRing, 0.4, 1.6, BASE);
      // 1-й этаж: витрины с тёплым светом вдоль главного фасада (+u) и торцов
      wallBays(m, [u0, v0], [u1, v0], 1.6, 5.4, 5, CREAM2, GLOW, 0.16);
      wallBays(m, [u1, v0], [u1, v1], 1.6, 5.4, 12, CREAM2, GLOW, 0.14);
      wallBays(m, [u1, v1], [u0, v1], 1.6, 5.4, 5, CREAM2, GLOW, 0.16);
      m.quad([u0, v1, 1.6], [u0, v0, 1.6], [u0, v0, 5.4], [u0, v1, 5.4], GLASS);

      // Тёплая светящаяся витринная лента 1-го этажа и кремовый пояс фасада
      m.walls(mainRing, 5.4, 6.1, GLOW);
      m.walls(mainRing, 6.1, 8.3, CREAM);
      m.walls(mainRing, 8.3, 11.4, GLASS);
      m.walls(mainRing, 11.4, 12.0, GLOW);        // верхняя тёплая лента подсветки
      m.walls(mainRing, 12.0, 13.4, CREAM);       // парапетный фриз кровли
      m.cap(mainRing, 13.0, ROOF);
      for (var pi = 0; pi < 4; pi++) {
        m.beam(mainRing[pi], mainRing[(pi + 1) % 4], 1.2, 13.0, 13.9, CREAM);
      }

      // Ритмичные кремовые фасадные пилястры по главному (+u) и торцевым фасадам
      for (var vy = v0 + 10; vy < v1 - 8; vy += 13.5) {
        if (Math.abs(vy - cv) < 15) continue;     // проём под центральную ротонду
        m.box(u1 - 0.3, vy - 0.65, u1 + 0.65, vy + 0.65, 1.6, 13.4, CREAM, CREAM2);
        m.box(u0 - 0.55, vy - 0.65, u0 + 0.3, vy + 0.65, 1.6, 13.4, CREAM2, CREAM);
      }
      for (var ux = u0 + 10; ux < u1 - 8; ux += 13.0) {
        m.box(ux - 0.65, v0 - 0.55, ux + 0.65, v0 + 0.3, 1.6, 13.4, CREAM, CREAM2);
        m.box(ux - 0.65, v1 - 0.3, ux + 0.65, v1 + 0.55, 1.6, 13.4, CREAM, CREAM2);
      }

      // Террасный 3-й уровень (отступ внутрь, кинотеатр и галерея фуд-корта, z = 13.0..17.6)
      var t3 = rect(u0 + 6.5, cv - 56.0, u1 - 5.5, cv + 56.0);
      m.walls(t3, 13.0, 15.6, GLASS_HI);
      m.walls(t3, 15.6, 16.2, GLOW);
      m.walls(t3, 16.2, 17.6, CREAM);
      m.cap(t3, 17.2, ROOF);
      for (var ti = 0; ti < 4; ti++) {
        m.beam(t3[ti], t3[(ti + 1) % 4], 1.0, 17.2, 18.0, ACCENT);
      }

      // Две светящиеся остеклённые галереи-фонари на кровле террасы
      [[-46, -18], [18, 46]].forEach(function (span) {
        var gx0 = cu - 8.5, gx1 = cu + 8.5, gy0 = cv + span[0], gy1 = cv + span[1];
        m.walls(rect(gx0, gy0, gx1, gy1), 17.2, 18.0, CREAM2);
        gableRoof(m, gx0, gy0, gx1, gy1, 18.0, 20.3, 'v', GLOW_HI, ACCENT);
        for (var sy = gy0 + 6; sy < gy1 - 4; sy += 7.5) {
          m.beam([gx0, sy], [cu, sy], 0.65, 18.1, 20.4, CREAM);
          m.beam([cu, sy], [gx1, sy], 0.65, 18.1, 20.4, CREAM);
        }
      });

      // Выразительный остеклённый входной атриум-ротонда на главном фасаде (+u, пр. Кадырова)
      var rx = u1 - 5.2, ry = cv, rRot = 13.0;
      m.cylinder(rx, ry, 0.4, 2.0, rRot + 0.5, 20, BASE, CREAM2);
      m.cylinder(rx, ry, 2.0, 6.2, rRot, 20, GLOW, false);
      m.cylinder(rx, ry, 6.2, 12.6, rRot, 20, GLASS_HI, false);
      m.cylinder(rx, ry, 12.6, 13.4, rRot + 0.4, 20, CREAM, ACCENT);
      m.cylinder(rx, ry, 13.4, 18.8, rRot - 0.4, 20, GLASS_HI, false);
      // 12 вертикальных кремовых пилонов-переплётов ротонды
      for (var rk = 0; rk < 12; rk++) {
        var ra = 2 * Math.PI * rk / 12;
        m.cylinder(rx + (rRot + 0.15) * Math.cos(ra), ry + (rRot + 0.15) * Math.sin(ra), 2.0, 19.4, 0.42, 5, CREAM, false);
      }
      // Тёплое световое кольцо и купол остеклённого атриума (верх ~25 м)
      m.ring(rx, ry, 18.6, 19.4, rRot - 1.2, rRot + 0.6, 20, GLOW, CREAM);
      m.ring(rx, ry, 19.4, 20.4, rRot - 1.6, rRot + 0.4, 20, CREAM, ACCENT);
      m.dome(rx, ry, 20.2, rRot - 1.0, 4.4, GLASS_HI, 18, 5);
      for (var dr = 0; dr < 8; dr++) {
        var da = 2 * Math.PI * dr / 8;
        m.beam([rx + 2.4 * Math.cos(da), ry + 2.4 * Math.sin(da)], [rx + (rRot - 1.1) * Math.cos(da), ry + (rRot - 1.1) * Math.sin(da)], 0.55, 20.6, 24.4, CREAM);
      }
      m.dome(rx, ry, 24.2, 2.8, 1.1, GLOW_HI, 12, 3);

      // Входной консольный козырёк перед ротондой (выход к проспекту)
      m.box(u1 + 2.0, cv - 11.5, u1 + 10.2, cv + 11.5, 5.8, 6.9, CREAM, ACCENT);
      m.box(u1 + 2.0, cv - 11.7, u1 + 10.4, cv + 11.7, 5.4, 5.9, GLOW, GLOW);

      // Акцентный северный угловой входной фонарь (+v)
      m.box(u1 - 16.0, v1 - 12.0, u1 + 0.4, v1 + 0.4, 13.0, 16.4, GLASS_HI, ROOF);
      m.walls(rect(u1 - 16.1, v1 - 12.1, u1 + 0.5, v1 + 0.5), 15.6, 16.3, GLOW);
      m.walls(rect(u1 - 16.1, v1 - 12.1, u1 + 0.5, v1 + 0.5), 16.3, 17.0, ACCENT);

      return m.mesh();
    }

    // ---------- сборка пакета моделей ----------
    var specs = [
      { id: 'model-isa-mosque',    bid: 'w1436002394',      lm: 'Мечеть пророка Исы',        mk: buildIsaMosque,    baseH: 0.4, floodR: 300 },
      { id: 'model-mansur-mosque', bid: 'w249930510',       lm: 'Мечеть Шейха Мансура',      mk: buildMansurMosque, baseH: 0.4, floodR: 260 },
      { id: 'model-church',        bid: 'w128805482',       lm: 'Храм Михаила Архангела',    mk: buildChurch,       baseH: 0.4, floodR: 200 },
      { id: 'model-ice-arena',     bid: 'c2017022801712592', lm: 'Ледовая арена «Ахмат»',    mk: buildIceArena,     baseH: 0.4, floodR: 260 },
      { id: 'model-volleyball',    bid: 'w944742194',       lm: 'Дворец волейбола',          mk: buildVolleyball,   baseH: 0.4, floodR: 240 },
      { id: 'model-wrestling',     bid: 'w1436002268',      lm: 'Центр борьбы им. Сайтиева', mk: buildWrestling,    baseH: 0.4, floodR: 240 },
      { id: 'model-grandpark',     bid: 'w76769120',        lm: 'Гранд Парк',                mk: buildGrandPark,    baseH: 0.4, floodR: 240 }
    ];

    var models = [];
    var baseHeights = {};
    var flood = {};

    specs.forEach(function (sp) {
      var arr = byId[sp.bid];
      if (!arr || !arr.length || !arr[0]) return;
      models.push({
        id: sp.id,
        bid: sp.bid,
        lm: sp.lm,
        origin: arr[0].c,
        mesh: sp.mk(),
        material: LIT_MATERIAL
      });
      baseHeights[sp.bid] = sp.baseH;
      flood[sp.lm] = sp.floodR;
    });

    return { models: models, baseHeights: baseHeights, flood: flood };
  });
})();

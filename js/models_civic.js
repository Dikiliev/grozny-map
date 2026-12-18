/* 3D-модели общественных, культурных и исторических символов Грозного (Пакет 1: Civic, Cultural & Heritage).
   Подключается к window.GZ_MODEL_PACKS; геометрия строится процедурно по реальным контурам OpenStreetMap. */
(function () {
  'use strict';

  window.GZ_MODEL_PACKS = window.GZ_MODEL_PACKS || [];

  window.GZ_MODEL_PACKS.push(function (ctx) {
    var MeshBuilder = window.GZ_MeshBuilder;
    if (!MeshBuilder) return { models: [], baseHeights: {}, flood: {} };

    var byId = (ctx && ctx.byId) || {};
    var MKX = (ctx && ctx.MKX) || 81000;
    var MKY = (ctx && ctx.MKY) || 110574;

    var LIT_MATERIAL = { ambient: 0.74, diffuse: 0.5, shininess: 40, specularColor: [80, 80, 80] };

    // ---------- общие геометрические утилиты ----------
    var rect = function (x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };

    var rotRing = function (ring, deg) {
      var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      return ring.map(function (q) { return [q[0] * c - q[1] * s, q[0] * s + q[1] * c]; });
    };

    var ensureCCW = function (ring) {
      var area = 0, n = ring.length, i;
      for (i = 0; i < n; i++) {
        var a = ring[i], b = ring[(i + 1) % n];
        area += a[0] * b[1] - b[0] * a[1];
      }
      return area < 0 ? ring.slice().reverse() : ring.slice();
    };

    var toLocal = function (o, origin) {
      var r = o.p[0];
      var end = (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) ? r.length - 1 : r.length;
      var out = [];
      for (var i = 0; i < end; i++) {
        out.push([(r[i][0] - origin[0]) * MKX, (r[i][1] - origin[1]) * MKY]);
      }
      return out;
    };

    var centerOf = function (ring) {
      var cx = 0, cy = 0, i;
      for (i = 0; i < ring.length; i++) { cx += ring[i][0]; cy += ring[i][1]; }
      return [cx / (ring.length || 1), cy / (ring.length || 1)];
    };

    // Двускатная кровля (alongX = true: конёк вдоль оси X, фронтоны на x0 и x1)
    function gableRoof(m, x0, y0, x1, y1, z0, z1, alongX, colRoof, colGable) {
      var xm = (x0 + x1) * 0.5, ym = (y0 + y1) * 0.5;
      if (alongX) {
        m.quad([x0, y0, z0], [x1, y0, z0], [x1, ym, z1], [x0, ym, z1], colRoof);
        m.quad([x1, y1, z0], [x0, y1, z0], [x0, ym, z1], [x1, ym, z1], colRoof);
        m.tri([x0, y1, z0], [x0, y0, z0], [x0, ym, z1], colGable || colRoof);
        m.tri([x1, y0, z0], [x1, y1, z0], [x1, ym, z1], colGable || colRoof);
      } else {
        m.quad([x0, y1, z0], [x0, y0, z0], [xm, y0, z1], [xm, y1, z1], colRoof);
        m.quad([x1, y0, z0], [x1, y1, z0], [xm, y1, z1], [xm, y0, z1], colRoof);
        m.tri([x0, y0, z0], [x1, y0, z0], [xm, y0, z1], colGable || colRoof);
        m.tri([x1, y1, z0], [x0, y1, z0], [xm, y1, z1], colGable || colRoof);
      }
    }

    // Вальмовая кровля (четырёхскатная с коньком inset)
    function hipRoof(m, x0, y0, x1, y1, z0, z1, insetX, insetY, colRoof) {
      var rx0 = x0 + insetX, rx1 = x1 - insetX, ry0 = y0 + insetY, ry1 = y1 - insetY;
      if (rx0 > rx1) { rx0 = rx1 = (x0 + x1) * 0.5; }
      if (ry0 > ry1) { ry0 = ry1 = (y0 + y1) * 0.5; }
      m.quad([x0, y0, z0], [x1, y0, z0], [rx1, ry0, z1], [rx0, ry0, z1], colRoof);
      m.quad([x1, y0, z0], [x1, y1, z0], [rx1, ry1, z1], [rx1, ry0, z1], colRoof);
      m.quad([x1, y1, z0], [x0, y1, z0], [rx0, ry1, z1], [rx1, ry1, z1], colRoof);
      m.quad([x0, y1, z0], [x0, y0, z0], [rx0, ry0, z1], [rx0, ry1, z1], colRoof);
      if (rx1 > rx0 && ry1 > ry0) {
        m.quad([rx0, ry0, z1], [rx1, ry0, z1], [rx1, ry1, z1], [rx0, ry1, z1], colRoof);
      }
    }

    // 4-гранная усечённая пирамида (для сужающихся вайнахских башен и шпилей)
    function rectFrustum(m, cx, cy, z0, z1, hx0, hy0, hx1, hy1, col, capCol) {
      var b0 = [cx - hx0, cy - hy0, z0], b1 = [cx + hx0, cy - hy0, z0], b2 = [cx + hx0, cy + hy0, z0], b3 = [cx - hx0, cy + hy0, z0];
      var t0 = [cx - hx1, cy - hy1, z1], t1 = [cx + hx1, cy - hy1, z1], t2 = [cx + hx1, cy + hy1, z1], t3 = [cx - hx1, cy + hy1, z1];
      m.quad(b0, b1, t1, t0, col);
      m.quad(b1, b2, t2, t1, col);
      m.quad(b2, b3, t3, t2, col);
      m.quad(b3, b0, t0, t3, col);
      if (hx1 > 0.01 && hy1 > 0.01 && capCol !== false) {
        m.quad(t0, t1, t2, t3, capCol || col);
      }
    }

    // Вайнахская боевая башня с сужающимся стволом и пирамидально-ступенчатой кровлей
    function vainakhTower(m, cx, cy, zBase, baseHalf, shaftH, colStone, colStone2, colRoof, colDark, colGlow) {
      var topHalf = baseHalf * 0.68;
      var zTop = zBase + shaftH;
      // Сужающийся каменный ствол (в 2 секции для выразительной кладки)
      var midHalf = (baseHalf + topHalf) * 0.5;
      var zMid = zBase + shaftH * 0.52;
      rectFrustum(m, cx, cy, zBase, zMid, baseHalf, baseHalf, midHalf, midHalf, colStone, false);
      rectFrustum(m, cx, cy, zMid, zTop, midHalf, midHalf, topHalf, topHalf, colStone2, colStone);
      // Узкие вертикальные окна-бойницы с тёплым свечением на всех 4 гранях
      var slitZs = [zBase + shaftH * 0.25, zBase + shaftH * 0.52, zBase + shaftH * 0.78];
      for (var s = 0; s < slitZs.length; s++) {
        var sz = slitZs[s];
        var frac = (sz - zBase) / shaftH;
        var hCur = baseHalf + (topHalf - baseHalf) * frac;
        var sw = 0.36, sh = 1.15;
        var scol = s === 2 ? colGlow : colDark;
        m.box(cx - sw, cy - hCur - 0.16, cx + sw, cy - hCur + 0.1, sz - sh * 0.5, sz + sh * 0.5, scol, scol);
        m.box(cx - sw, cy + hCur - 0.1, cx + sw, cy + hCur + 0.16, sz - sh * 0.5, sz + sh * 0.5, scol, scol);
        m.box(cx - hCur - 0.16, cy - sw, cx - hCur + 0.1, cy + sw, sz - sh * 0.5, sz + sh * 0.5, scol, scol);
        m.box(cx + hCur - 0.1, cy - sw, cx + hCur + 0.16, cy + sw, sz - sh * 0.5, sz + sh * 0.5, scol, scol);
      }
      // Нависающие машикули (балкончики-бойницы) под самой кровлей
      var mH = topHalf + 0.35;
      m.box(cx - 0.9, cy - mH - 0.25, cx + 0.9, cy - topHalf + 0.1, zTop - 1.3, zTop, colStone, colStone2);
      m.box(cx - 0.9, cy + topHalf - 0.1, cx + 0.9, cy + mH + 0.25, zTop - 1.3, zTop, colStone, colStone2);
      m.box(cx - mH - 0.25, cy - 0.9, cx - topHalf + 0.1, cy + 0.9, zTop - 1.3, zTop, colStone, colStone2);
      m.box(cx + topHalf - 0.1, cy - 0.9, cx + mH + 0.25, cy + 0.9, zTop - 1.3, zTop, colStone, colStone2);
      // Пирамидально-ступенчатая кровля (6 каменных уступов) и навершие «цӀога»
      var steps = 6, stepH = 0.72, z = zTop;
      for (var k = 0; k < steps; k++) {
        var r0 = (topHalf + 0.28) * (1 - k * 0.145);
        var r1 = r0 * 0.88;
        rectFrustum(m, cx, cy, z, z + stepH, r0, r0, r1, r1, k % 2 ? colRoof : colStone2, colRoof);
        z += stepH;
      }
      // Остроконечный каменный шпиль-навершие
      m.frustum(cx, cy, z, z + 1.4, 0.55, 0.08, 4, colStone);
    }

    // Круглый светящийся циферблат часов на вертикальной грани (dirX / dirY — внешняя нормаль)
    function clockDial(m, cx, cy, cz, dirX, dirY, r, colBezel, colFace, colHand) {
      var seg = 16, i;
      // Вектор вдоль плоскости циферблата
      var tx = -dirY, ty = dirX;
      var pOut = function (rad, ang, off) {
        var ca = Math.cos(ang), sa = Math.sin(ang);
        return [
          cx + dirX * off + tx * rad * ca,
          cy + dirY * off + ty * rad * ca,
          cz + rad * sa
        ];
      };
      var nrm = [dirX, dirY, 0];
      var centerFace = [cx + dirX * 0.28, cy + dirY * 0.28, cz];
      for (i = 0; i < seg; i++) {
        var a0 = 2 * Math.PI * i / seg, a1 = 2 * Math.PI * (i + 1) / seg;
        // Золотой обод (безель)
        var b0 = pOut(r, a0, 0.02), b1 = pOut(r, a1, 0.02);
        var b2 = pOut(r, a1, 0.34), b3 = pOut(r, a0, 0.34);
        m.quad(b0, b1, b2, b3, colBezel);
        var f0 = pOut(r * 0.86, a0, 0.34), f1 = pOut(r * 0.86, a1, 0.34);
        m.quad(b3, b2, f1, f0, colBezel);
        // Светящееся поле циферблата
        var d0 = pOut(r * 0.86, a0, 0.28), d1 = pOut(r * 0.86, a1, 0.28);
        m.tri(centerFace, d0, d1, colFace, nrm, nrm, nrm);
      }
      // Часовая и минутная стрелки (10:10 — классическая витринная позиция)
      var drawHand = function (angDeg, len, hw) {
        var a = angDeg * Math.PI / 180;
        var ca = Math.cos(a), sa = Math.sin(a);
        var px = -sa * hw, pz = ca * hw;
        var off = 0.38;
        var q0 = [cx + dirX * off + tx * (-px), cy + dirY * off + ty * (-px), cz - pz];
        var q1 = [cx + dirX * off + tx * px, cy + dirY * off + ty * px, cz + pz];
        var q2 = [cx + dirX * off + tx * (ca * len + px * 0.4), cy + dirY * off + ty * (ca * len + px * 0.4), cz + sa * len + pz * 0.4];
        var q3 = [cx + dirX * off + tx * (ca * len - px * 0.4), cy + dirY * off + ty * (ca * len - px * 0.4), cz + sa * len - pz * 0.4];
        m.tri(q0, q1, q2, colHand, nrm, nrm, nrm);
        m.tri(q0, q2, q3, colHand, nrm, nrm, nrm);
      };
      drawHand(35, r * 0.68, r * 0.055);
      drawHand(145, r * 0.46, r * 0.07);
    }

    // ---------- 1. Новый ж/д вокзал (r20680041) + 67-метровая часовая башня (w1513065569) ----------
    // Знаковый крылатый терминал 2025 года (~194 м размах крыльев, ось +63,71°) с тёмно-стеклянным арочным фасадом,
    // белой скульптурной крышей-крылом и 67-метровой часовой башней с 4 золотыми циферблатами.
    var STATION = 'r20680041';
    var STATION_TOWER = 'w1513065569';
    function buildStation() {
      var arr = byId[STATION];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = 63.71;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var DARK = [0.20, 0.23, 0.30];
      var WHITE = [0.95, 0.96, 0.98];
      var WHITE2 = [0.85, 0.87, 0.91];
      var STONE = [0.92, 0.87, 0.78];
      var STONE2 = [0.81, 0.75, 0.65];
      var GLASS = [0.14, 0.25, 0.40];
      var GLASS_LIT = [0.34, 0.50, 0.68];
      var WARM = [1.0, 0.84, 0.48];
      var WARM_HI = [1.0, 0.93, 0.68];
      var GOLD = [0.98, 0.79, 0.34];
      var DIAL = [1.0, 0.95, 0.74];
      var ROOF = [0.76, 0.80, 0.86];

      // Основной объём терминала строго по 60-вершинному контуру OSM
      m.walls(ring, 0.4, 1.8, DARK);
      m.walls(ring, 1.8, 4.4, WARM);           // тёплый подсвеченный нижний вестибюль
      m.walls(ring, 4.4, 4.9, WHITE2);         // горизонтальный ригель остекления
      m.walls(ring, 4.9, 9.2, GLASS);          // панорамное тёмное стекло второго света
      m.walls(ring, 9.2, 11.1, WHITE);         // скульптурный белый фриз крыла
      m.walls(ring, 11.1, 11.6, WARM_HI);      // светодиодная кромка кровли
      m.polyCap(ring, 11.3, ROOF);

      // Скульптурная сводчатая крыша-крыло вдоль всего 194-метрового размаха (точно по сечениям контура OSM)
      var spine = [
        [-94, -14.0, 17.2, 12.6],
        [-76, -14.1, 10.6, 13.4],
        [-56, -14.0,  6.8, 14.4],
        [-36, -15.1, 10.0, 15.6],
        [-18, -18.2, 18.8, 17.0],
        [  0, -10.5, 22.0, 17.8],
        [ 16, -21.2, 16.4, 16.8],
        [ 34, -21.6,  3.8, 15.4],
        [ 54, -24.4, -2.8, 14.2],
        [ 74, -27.8, -2.6, 13.2],
        [ 90, -30.2,  1.2, 12.4]
      ];
      var si;
      for (si = 0; si < spine.length - 1; si++) {
        var s0 = spine[si], s1 = spine[si + 1];
        var v0 = s0[0], v1 = s1[0];
        var l0 = s0[1], r0 = s0[2], z0 = s0[3];
        var l1 = s1[1], r1 = s1[2], z1 = s1[3];
        var c0 = (l0 + r0) * 0.5, c1 = (l1 + r1) * 0.5;
        var w0 = (r0 - l0) * 0.16, w1 = (r1 - l1) * 0.16;
        // Два белых крыловидных ската и центральный остеклённый световой фонарь
        m.quad([l0, v0, 11.4], [l1, v1, 11.4], [c1 - w1, v1, z1], [c0 - w0, v0, z0], WHITE);
        m.quad([r1, v1, 11.4], [r0, v0, 11.4], [c0 + w0, v0, z0], [c1 + w1, v1, z1], WHITE);
        m.quad([c0 - w0, v0, z0], [c1 - w1, v1, z1], [c1 + w1, v1, z1], [c0 + w0, v0, z0], GLASS_LIT);
        // Поперечные арочные рёбра крыла
        m.beam([l0, v0], [c0, v0], 0.85, 11.6, z0 + 0.45, WHITE2);
        m.beam([c0, v0], [r0, v0], 0.85, 11.6, z0 + 0.45, WHITE2);
      }

      // Центральный выдвинутый арочный портал-конкурс (обращённый к привокзальной площади на +U: u ∈ [10, 46], v ∈ [-13, 15.5])
      var archSeg = 12, ai;
      var av0 = -12.6, av1 = 15.0, avm = (av0 + av1) * 0.5, ahw = (av1 - av0) * 0.5;
      var au0 = 10.0, au1 = 45.2;
      for (ai = 0; ai < archSeg; ai++) {
        var t0 = Math.PI * ai / archSeg, t1 = Math.PI * (ai + 1) / archSeg;
        var y0 = avm - ahw * Math.cos(t0), y1 = avm - ahw * Math.cos(t1);
        var za0 = 11.3 + 5.8 * Math.sin(t0), za1 = 11.3 + 5.8 * Math.sin(t1);
        // Сводчатый белый козырёк-арка над главным входом (слегка поднимается к переднему краю au1)
        m.quad([au0, y0, za0], [au1, y0, za0 + 1.0], [au1, y1, za1 + 1.0], [au0, y1, za1], (ai >= 4 && ai < 8) ? GLASS_LIT : WHITE);
        // Главный остеклённый арочный торец (+U) с тёплым свечением конкорса
        m.quad([au1, y0, 11.2], [au1, y1, 11.2], [au1, y1, za1 + 0.9], [au1, y0, za0 + 0.9], (ai >= 3 && ai < 9) ? WARM_HI : GLASS);
        // Скульптурная золотая кромка передней арки
        m.quad([au1 + 0.1, y0, za0 + 0.7], [au1 + 0.1, y1, za1 + 0.7], [au1 + 0.1, y1, za1 + 1.3], [au1 + 0.1, y0, za0 + 1.3], GOLD);
      }
      // Тёплое панорамное остекление и вертикальные пилоны главного входного фасада (+U)
      m.box(au1 - 0.5, av0 + 1.5, au1 + 0.4, av1 - 1.5, 1.8, 11.2, WARM, WHITE);
      for (var pil = 0; pil < 7; pil++) {
        var py = av0 + 1.2 + (av1 - av0 - 2.4) * pil / 6;
        m.box(au1 - 0.2, py - 0.45, au1 + 0.85, py + 0.45, 0.4, 12.2, WHITE, WHITE2);
      }
      // Поперечные рёбра свода центрального зала
      for (var ru = 16; ru <= 42; ru += 8.5) {
        m.beam([ru, av0 + 0.6], [ru, av1 - 0.6], 0.9, 15.8, 17.6, WHITE2);
      }

      // 67-метровая часовая башня Грозненского вокзала (w1513065569) в той же системе координат
      var tu = -16.65, tv = -3.05;
      var twArr = byId[STATION_TOWER];
      if (twArr && twArr[0]) {
        var twLocal = rotRing(toLocal(twArr[0], o.c), -ANG);
        var tc = centerOf(twLocal);
        tu = tc[0]; tv = tc[1];
      }
      // Ступенчатый каменный постамент и цоколь (0.4..7.0 м)
      m.frustum(tu, tv, 0.4, 3.2, 4.7, 4.5, 8, DARK);
      m.frustum(tu, tv, 3.2, 7.0, 4.4, 4.1, 8, STONE2);
      m.ring(tu, tv, 6.8, 7.6, 3.6, 4.55, 16, WHITE, GOLD);

      // Нижний ярус башни (7.0..20.0 м) с вертикальными стеклянными вставками
      m.frustum(tu, tv, 7.0, 19.6, 3.95, 3.65, 8, STONE);
      m.ring(tu, tv, 19.4, 20.6, 3.2, 4.35, 16, WHITE, STONE2);
      m.ring(tu, tv, 20.4, 21.0, 3.4, 4.42, 16, GOLD, GOLD);

      // Высокий сужающийся основной ствол из известняка и тёмного стекла (20.6..44.2 м)
      m.frustum(tu, tv, 20.6, 44.2, 3.55, 3.15, 8, STONE);
      // 4 вертикальных тёплых световых витража и белые пилястры вдоль ствола
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var x0 = tu + d[0] * 3.15 - (d[1] ? 0.72 : 0.45);
        var x1 = tu + d[0] * 3.15 + (d[1] ? 0.72 : 0.45);
        var y0 = tv + d[1] * 3.15 - (d[0] ? 0.72 : 0.45);
        var y1 = tv + d[1] * 3.15 + (d[0] ? 0.72 : 0.45);
        m.box(x0, y0, x1, y1, 8.2, 18.8, GLASS, STONE);
        m.box(x0, y0, x1, y1, 21.6, 43.2, WARM, STONE);
      });
      // Промежуточный пояс и богатый карниз под часовым ярусом
      m.ring(tu, tv, 31.8, 32.8, 3.0, 3.95, 16, WHITE, GOLD);
      m.ring(tu, tv, 43.6, 45.2, 2.8, 4.35, 16, WHITE, WHITE2);
      m.ring(tu, tv, 45.0, 45.7, 3.1, 4.45, 16, GOLD, GOLD);

      // Часовой ярус (45.2..54.8 м): квадратная каменная камера со светящимися золотыми циферблатами на всех 4 гранях
      var ch = 3.5;
      m.box(tu - ch, tv - ch, tu + ch, tv + ch, 45.2, 54.8, STONE, WHITE);
      // Угловые белые пилястры часовой камеры
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (sg) {
        var px = tu + sg[0] * (ch - 0.15), py = tv + sg[1] * (ch - 0.15);
        m.box(px - 0.55, py - 0.55, px + 0.55, py + 0.55, 45.2, 55.2, WHITE, GOLD);
      });
      // Четыре больших циферблата на высоте 50.0 м (r = 2.65 м)
      clockDial(m, tu + ch, tv, 50.0,  1,  0, 2.65, GOLD, DIAL, DARK);
      clockDial(m, tu - ch, tv, 50.0, -1,  0, 2.65, GOLD, DIAL, DARK);
      clockDial(m, tu, tv + ch, 50.0,  0,  1, 2.65, GOLD, DIAL, DARK);
      clockDial(m, tu, tv - ch, 50.0,  0, -1, 2.65, GOLD, DIAL, DARK);

      // Верхний карниз, освещённый фонарь-ротонда и золотой шпиль до 67,5 м
      m.box(tu - ch - 0.55, tv - ch - 0.55, tu + ch + 0.55, tv + ch + 0.55, 54.8, 56.1, WHITE, WHITE2);
      m.box(tu - ch - 0.62, tv - ch - 0.62, tu + ch + 0.62, tv + ch + 0.62, 56.1, 56.6, GOLD, GOLD);
      // Подсвеченный фонарь-корона (56.6..61.8 м) с 8 белыми колонками
      m.cylinder(tu, tv, 56.6, 61.6, 2.25, 16, WARM_HI, GOLD);
      for (var ci = 0; ci < 8; ci++) {
        var ca = 2 * Math.PI * ci / 8;
        m.cylinder(tu + 2.95 * Math.cos(ca), tv + 2.95 * Math.sin(ca), 56.6, 61.6, 0.28, 6, WHITE, GOLD);
      }
      m.ring(tu, tv, 61.4, 62.2, 1.8, 3.25, 16, WHITE, GOLD);
      m.dome(tu, tv, 62.0, 2.45, 2.0, GOLD, 16, 4);
      // Тонкий золотой шпиль до 67,5 м
      m.frustum(tu, tv, 63.8, 67.5, 0.36, 0, 8, GOLD);
      m.dome(tu, tv, 64.5, 0.52, 0.45, WARM_HI, 10, 3);

      return m.mesh();
    }

    // ---------- 2. «Английский замок» (бывшее здание ГрозНИИ, w401032658) ----------
    // Памятник 1928 года в неоготическом стиле (~73,5 × 23,8 м, ось +31,03°): терракотово-охристые каменные стены,
    // светлый известняковый декор, стрельчатые окна, зубчатые парапеты, угловые башенки и центральная дозорная башня.
    var CASTLE = 'w401032658';
    function buildCastle() {
      var arr = byId[CASTLE];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = 31.03;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var PLINTH = [0.44, 0.40, 0.36];
      var BRICK = [0.69, 0.37, 0.25];
      var BRICK2 = [0.58, 0.30, 0.20];
      var TRIM = [0.89, 0.84, 0.73];
      var SLATE = [0.22, 0.26, 0.34];
      var SLATE2 = [0.17, 0.20, 0.28];
      var WIN_WARM = [1.0, 0.81, 0.43];
      var WIN_DIM = [0.20, 0.23, 0.31];
      var GOLD = [0.86, 0.68, 0.34];

      // Основной объём по точному контуру OSM (u ∈ [-33.0, 40.5], v ∈ [-5.5, 13.9], ризалит u ∈ [-4.4, 13.5], v = -9.9)
      m.walls(ring, 0.4, 2.2, PLINTH);
      m.walls(ring, 2.2, 2.65, TRIM);
      m.walls(ring, 2.65, 6.4, BRICK);
      m.walls(ring, 6.4, 6.85, TRIM);
      m.walls(ring, 6.85, 10.9, BRICK);
      m.walls(ring, 10.9, 11.6, TRIM);
      m.polyCap(ring, 11.4, SLATE2);

      // Ритмичные готические стрельчатые окна (2 яруса) по переднему и заднему фасадам
      var drawLancet = function (u, v, dirV, z0, z1, lit) {
        var hw = 0.72, fw = 0.95;
        var yA = v + dirV * 0.05, yB = v + dirV * 0.24, yF = v + dirV * 0.16;
        var yMin = Math.min(yA, yB), yMax = Math.max(yA, yB);
        var yfMin = Math.min(yA, yF), yfMax = Math.max(yA, yF);
        // Каменное обрамление из светлого известняка
        m.box(u - fw, yfMin, u + fw, yfMax, z0 - 0.18, z1 + 0.22, TRIM, TRIM);
        // Светящееся готическое окно
        m.box(u - hw, yMin, u + hw, yMax, z0, z1 - 0.25, lit ? WIN_WARM : WIN_DIM, TRIM);
        // Стрельчатое завершение
        m.box(u - hw * 0.55, yMin, u + hw * 0.55, yMax, z1 - 0.25, z1 + 0.12, lit ? WIN_WARM : WIN_DIM, TRIM);
      };

      // Передний фасад левого и правого крыла (v = -5.48, dirV = -1)
      var wu;
      var frontUs = [-28.5, -24.0, -19.5, -15.0, -10.5, 18.0, 22.5, 27.0, 31.5, 36.0];
      for (wu = 0; wu < frontUs.length; wu++) {
        drawLancet(frontUs[wu], -5.48, -1, 3.2, 5.8, wu % 3 !== 1);
        drawLancet(frontUs[wu], -5.48, -1, 7.4, 10.1, wu % 2 === 0);
      }
      // Задний фасад по всей длине (v = 13.89, dirV = +1)
      for (wu = -28; wu <= 36; wu += 5.2) {
        drawLancet(wu, 13.89, 1, 3.2, 5.8, Math.abs(Math.round(wu)) % 3 !== 0);
        drawLancet(wu, 13.89, 1, 7.4, 10.1, Math.abs(Math.round(wu)) % 2 === 0);
      }
      // Торцевые фасады (u = -33.0 и u = 40.4)
      [-1.5, 4.2, 9.8].forEach(function (wv, wi) {
        m.box(-33.25, wv - 0.8, -32.95, wv + 0.8, 3.2, 5.8, wi === 1 ? WIN_WARM : WIN_DIM, TRIM);
        m.box(-33.25, wv - 0.8, -32.95, wv + 0.8, 7.4, 10.1, WIN_WARM, TRIM);
        m.box(40.35, wv - 0.8, 40.65, wv + 0.8, 3.2, 5.8, WIN_WARM, TRIM);
        m.box(40.35, wv - 0.8, 40.65, wv + 0.8, 7.4, 10.1, wi !== 1 ? WIN_WARM : WIN_DIM, TRIM);
      });

      // Крутые двускатные тёмно-сланцевые кровли основного крыла и центрального ризалита
      gableRoof(m, -32.6, -5.2, 40.2, 13.6, 11.4, 16.4, true, SLATE, BRICK2);
      gableRoof(m, -4.2, -9.7, 13.3, 13.6, 11.4, 17.6, false, SLATE, BRICK2);
      // Светлый известняковый конёк и окантовка фронтонов
      m.beam([-32.6, 4.2], [40.2, 4.2], 0.65, 16.2, 16.8, TRIM);
      m.beam([4.55, -9.7], [4.55, 13.6], 0.7, 17.4, 18.0, TRIM);

      // Зубчатый парапет (мерлоны) вдоль переднего фасада и ризалита
      var mu;
      for (mu = -29.5; mu <= -7.0; mu += 3.2) {
        m.box(mu - 0.7, -5.75, mu + 0.7, -5.1, 11.6, 12.6, TRIM, TRIM);
      }
      for (mu = 16.2; mu <= 37.5; mu += 3.2) {
        m.box(mu - 0.7, -5.75, mu + 0.7, -5.1, 11.6, 12.6, TRIM, TRIM);
      }
      for (mu = -3.4; mu <= 12.5; mu += 2.65) {
        m.box(mu - 0.65, -10.15, mu + 0.65, -9.45, 11.6, 12.9, TRIM, TRIM);
      }

      // 4 выступающие угловые дозорные башенки-турели с зубчатым венцом и коническими сланцевыми шпилями
      [[-32.8, -5.3], [40.3, -5.3], [-32.8, 13.7], [40.3, 13.7]].forEach(function (q) {
        var tx = q[0], ty = q[1];
        m.cylinder(tx, ty, 0.4, 2.3, 3.0, 10, PLINTH, TRIM);
        m.cylinder(tx, ty, 2.3, 13.8, 2.75, 10, BRICK2, TRIM);
        m.ring(tx, ty, 6.4, 6.85, 2.5, 2.95, 10, TRIM, TRIM);
        m.ring(tx, ty, 13.5, 14.3, 2.4, 3.1, 10, TRIM, TRIM);
        // Зубцы на турели
        for (var ci = 0; ci < 8; ci++) {
          var ca = 2 * Math.PI * ci / 8;
          m.box(tx + 2.75 * Math.cos(ca) - 0.35, ty + 2.75 * Math.sin(ca) - 0.35,
            tx + 2.75 * Math.cos(ca) + 0.35, ty + 2.75 * Math.sin(ca) + 0.35, 14.3, 15.2, TRIM, TRIM);
        }
        // Крутой тёмно-сланцевый шпиль и медное навершие
        m.frustum(tx, ty, 14.4, 20.6, 2.85, 0.12, 10, SLATE);
        m.frustum(tx, ty, 20.4, 21.8, 0.18, 0, 6, GOLD);
      });

      // Центральная неоготическая смотровая башня над входным ризалитом (u ≈ 4.55, v ≈ -5.2)
      var ctu = 4.55, ctv = -5.2;
      m.box(ctu - 4.4, ctv - 4.2, ctu + 4.4, ctv + 4.2, 11.4, 19.2, BRICK, TRIM);
      m.box(ctu - 4.85, ctv - 4.65, ctu + 4.85, ctv + 4.65, 19.0, 19.9, TRIM, TRIM);
      // Светящиеся стрельчатые окна смотровой башни на 4 сторонах
      m.box(ctu - 1.4, ctv - 4.55, ctu + 1.4, ctv - 4.1, 13.8, 17.8, WIN_WARM, TRIM);
      m.box(ctu - 1.4, ctv + 4.1, ctu + 1.4, ctv + 4.55, 13.8, 17.8, WIN_WARM, TRIM);
      m.box(ctu - 4.55, ctv - 1.4, ctu - 4.1, ctv + 1.4, 13.8, 17.8, WIN_WARM, TRIM);
      m.box(ctu + 4.1, ctv - 1.4, ctu + 4.55, ctv + 1.4, 13.8, 17.8, WIN_WARM, TRIM);
      // Зубчатая корона смотровой площадки
      for (var bi = -3.6; bi <= 3.61; bi += 2.4) {
        m.box(ctu + bi - 0.55, ctv - 4.85, ctu + bi + 0.55, ctv - 4.15, 19.9, 21.0, TRIM, TRIM);
        m.box(ctu + bi - 0.55, ctv + 4.15, ctu + bi + 0.55, ctv + 4.85, 19.9, 21.0, TRIM, TRIM);
        m.box(ctu - 4.85, ctv + bi - 0.55, ctu - 4.15, ctv + bi + 0.55, 19.9, 21.0, TRIM, TRIM);
        m.box(ctu + 4.15, ctv + bi - 0.55, ctu + 4.85, ctv + bi + 0.55, 19.9, 21.0, TRIM, TRIM);
      }
      // Высокая шатровая кровля башни со шпилем
      rectFrustum(m, ctu, ctv, 19.9, 25.0, 4.1, 3.9, 0.25, 0.25, SLATE, GOLD);
      m.frustum(ctu, ctv, 24.9, 26.8, 0.24, 0, 6, GOLD);

      // Парадный неоготический входной портал-арка на южном фасаде ризалита (v = -9.9)
      m.box(ctu - 4.0, -11.4, ctu + 4.0, -9.6, 0.4, 1.5, PLINTH, TRIM);
      m.box(ctu - 3.4, -10.8, ctu + 3.4, -9.6, 1.5, 8.8, TRIM, TRIM);
      m.box(ctu - 2.1, -10.95, ctu + 2.1, -9.8, 1.5, 6.2, WIN_WARM, TRIM);
      m.box(ctu - 1.25, -10.95, ctu + 1.25, -9.8, 6.2, 7.4, WIN_WARM, TRIM);
      // Декоративный треугольный вимперг и парные пинакли над входом
      m.tri([ctu - 3.6, -10.85, 8.6], [ctu + 3.6, -10.85, 8.6], [ctu, -10.85, 11.4], TRIM);
      m.frustum(ctu - 3.4, -10.5, 8.8, 11.8, 0.48, 0.08, 4, TRIM);
      m.frustum(ctu + 3.4, -10.5, 8.8, 11.8, 0.48, 0.08, 4, TRIM);
      // Фланкирующие стрельчатые окна ризалита
      drawLancet(ctu - 6.2, -9.85, -1, 3.2, 5.8, true);
      drawLancet(ctu + 6.2, -9.85, -1, 3.2, 5.8, true);
      drawLancet(ctu - 6.2, -9.85, -1, 7.4, 10.1, true);
      drawLancet(ctu + 6.2, -9.85, -1, 7.4, 10.1, true);

      return m.mesh();
    }

    // ---------- 3. Национальная библиотека ЧР им. А. Айдамирова (w138390652) ----------
    // Знаковое модернистское здание в образе «раскрытой книги» (~87,5 × 48,4 м, h ≈ 30 м, ось -35,79°):
    // ступенчатые террасы из светлого травертина, полукруглая западная апсида, огромный светящийся читальный атриум,
    // золотые солнцезащитные ламели и выразительная скатная кровля-книга.
    var LIBRARY = 'w138390652';
    function buildLibrary() {
      var arr = byId[LIBRARY];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = -35.79;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var BASE = [0.34, 0.37, 0.43];
      var TRAV = [0.94, 0.90, 0.82];
      var TRAV2 = [0.83, 0.78, 0.69];
      var GLASS = [0.16, 0.30, 0.47];
      var GLASS_LIT = [0.34, 0.54, 0.72];
      var AMBER = [1.0, 0.85, 0.50];
      var AMBER_HI = [1.0, 0.93, 0.68];
      var GOLD = [0.96, 0.78, 0.36];
      var ROOF = [0.27, 0.31, 0.38];

      // Нижний стилобат и 1–3 ярусы строго по точному 91-вершинному контуру OSM (0.4..13.5 м)
      m.walls(ring, 0.4, 2.2, BASE);
      m.walls(ring, 2.2, 5.6, AMBER);
      m.walls(ring, 5.6, 7.0, TRAV);
      m.walls(ring, 7.0, 10.2, GLASS);
      m.walls(ring, 10.2, 11.4, TRAV2);
      m.walls(ring, 11.4, 13.6, GLASS_LIT);
      m.walls(ring, 13.6, 14.3, GOLD);
      m.polyCap(ring, 14.0, ROOF);

      // Полукруглая ступенчатая западная апсида (-U, центр u = -19.6, v = 0, r ≈ 23.6 → 21.4 м)
      var apseCx = -19.6, apseCy = 0.0;
      var apseSeg = 14;
      // Ярус 2 (14.0..21.5 м) и Ярус 3 (21.5..26.8 м)
      m.arch(apseCx, apseCy, 14.0, 15.2, 20.5, 22.8, Math.PI * 0.5, Math.PI * 1.5, apseSeg, TRAV, TRAV2);
      m.arch(apseCx, apseCy, 15.2, 19.8, 20.0, 22.0, Math.PI * 0.5, Math.PI * 1.5, apseSeg, GLASS_LIT, TRAV);
      m.arch(apseCx, apseCy, 19.8, 21.4, 19.6, 22.4, Math.PI * 0.5, Math.PI * 1.5, apseSeg, TRAV, GOLD);
      m.arch(apseCx, apseCy, 21.4, 25.4, 18.2, 20.8, Math.PI * 0.5, Math.PI * 1.5, apseSeg, AMBER, TRAV);
      m.arch(apseCx, apseCy, 25.4, 27.0, 17.8, 21.4, Math.PI * 0.5, Math.PI * 1.5, apseSeg, TRAV, GOLD);
      // Заливка кровли полукруглой апсиды
      var apseTop = [[apseCx, -21.0]];
      for (var ai = 0; ai <= apseSeg; ai++) {
        var aa = Math.PI * 0.5 + Math.PI * ai / apseSeg;
        apseTop.push([apseCx + 21.0 * Math.cos(aa), apseCy + 21.0 * Math.sin(aa)]);
      }
      apseTop.push([apseCx, 21.0]);
      m.polyCap(apseTop, 26.8, ROOF);
      // Золотые вертикальные ребра-пилоны по дуге апсиды
      for (var ri = 1; ri < 9; ri++) {
        var ra = Math.PI * 0.5 + Math.PI * ri / 9;
        var rx = apseCx + 22.2 * Math.cos(ra), ry = apseCy + 22.2 * Math.sin(ra);
        m.cylinder(rx, ry, 5.6, 26.8, 0.42, 6, GOLD, GOLD);
      }

      // Центральный высокий светящийся читальный атриум (u ∈ [-20.0, 21.6], v ∈ [-17.8, 17.8], z = 14.0..27.6)
      m.box(-19.8, -17.6, 21.4, 17.6, 14.0, 15.2, TRAV, ROOF);
      m.walls(rect(-19.6, -17.4, 21.2, 17.4), 15.2, 26.4, AMBER);
      m.box(-20.0, -17.8, 21.6, 17.8, 26.4, 27.6, TRAV, ROOF);
      // Горизонтальные золотые солнцезащитные ламели вдоль обеих сторон атриума (+V и -V)
      for (var lz = 16.4; lz <= 25.4; lz += 2.25) {
        m.box(-18.8, -18.5, 20.6, -17.3, lz, lz + 0.45, GOLD, GOLD);
        m.box(-18.8,  17.3, 20.6,  18.5, lz, lz + 0.45, GOLD, GOLD);
      }
      // Выразительные травертиновые вертикальные рамы-контрфорсы по бокам читального зала
      for (var fu = -15.0; fu <= 17.0; fu += 8.0) {
        m.box(fu - 0.75, -19.2, fu + 0.75, -17.2, 5.6, 27.6, TRAV, TRAV2);
        m.box(fu - 0.75,  17.2, fu + 0.75,  19.2, 5.6, 27.6, TRAV, TRAV2);
      }

      // Восточное крыло-обложка (+U: u ∈ [21.6, 40.4], v ∈ [-23.2, 23.2], z = 14.0..28.8)
      m.box(21.6, -23.2, 40.4, -8.5, 14.0, 28.4, TRAV, ROOF);
      m.box(21.6,   8.5, 40.4, 23.2, 14.0, 28.4, TRAV, ROOF);
      // Центральный стеклянный витраж между «обложками» восточного фасада (+U)
      m.box(21.6, -8.8, 40.7, 8.8, 14.0, 27.4, GLASS_LIT, ROOF);
      for (var glz = 15.6; glz <= 26.2; glz += 2.6) {
        m.box(40.5, -8.6, 41.2, 8.6, glz, glz + 0.42, GOLD, GOLD);
      }
      // Горизонтальные стеклянные ленты и золотые ламели на боковых крыльях восточного блока
      [15.6, 19.6, 23.6].forEach(function (wz) {
        m.box(22.6, -23.5, 39.2, -23.0, wz, wz + 2.4, GLASS, GOLD);
        m.box(22.6,  23.0, 39.2,  23.5, wz, wz + 2.4, GLASS, GOLD);
        m.box(40.2, -22.0, 40.75, -10.0, wz, wz + 2.4, AMBER, GOLD);
        m.box(40.2,  10.0, 40.75,  22.0, wz, wz + 2.4, AMBER, GOLD);
      });

      // Скульптурная кровля «Раскрытая книга» (u ∈ [-21.0, 41.2], два раскрытых крыла взмывают к v = ±22.5 до z = 31.8 м)
      var bu0 = -20.5, bu1 = 41.2, zSpine = 27.6, zWing = 31.8, vw = 22.8;
      // Правое и левое «страничные» крылья кровли (V-образный силуэт раскрытой книги)
      m.quad([bu0, -2.5, zSpine], [bu1, -2.5, zSpine], [bu1, -vw, zWing], [bu0, -vw, zWing], TRAV);
      m.quad([bu0, -vw, zWing - 0.9], [bu1, -vw, zWing - 0.9], [bu1, -vw, zWing], [bu0, -vw, zWing], GOLD);
      m.quad([bu1,  2.5, zSpine], [bu0,  2.5, zSpine], [bu0,  vw, zWing], [bu1,  vw, zWing], TRAV);
      m.quad([bu1,  vw, zWing - 0.9], [bu0,  vw, zWing - 0.9], [bu0,  vw, zWing], [bu1,  vw, zWing], GOLD);
      // Торцы крыльев-страниц на востоке и западе
      m.tri([bu1, -2.5, zSpine], [bu1, -vw, zSpine], [bu1, -vw, zWing], TRAV2);
      m.tri([bu1,  2.5, zSpine], [bu1,  vw, zWing], [bu1,  vw, zSpine], TRAV2);
      m.tri([bu0, -2.5, zSpine], [bu0, -vw, zWing], [bu0, -vw, zSpine], TRAV2);
      m.tri([bu0,  2.5, zSpine], [bu0,  vw, zSpine], [bu0,  vw, zWing], TRAV2);
      // Центральный светящийся зенитный фонарь вдоль «переплёта» книги
      m.box(bu0 + 2.0, -3.4, bu1 - 2.0, 3.4, zSpine - 0.2, zSpine + 1.5, AMBER_HI, AMBER_HI);
      m.beam([bu0 + 1.5, -3.4], [bu1 - 1.5, -3.4], 0.55, zSpine + 1.1, zSpine + 1.7, GOLD);
      m.beam([bu0 + 1.5,  3.4], [bu1 - 1.5,  3.4], 0.55, zSpine + 1.1, zSpine + 1.7, GOLD);

      // Парадный восточный входной козырёк на выступе (+U: u ∈ [40.6, 44.8], v ∈ [-7.8, 7.8])
      m.box(40.6, -7.8, 44.8, 7.8, 7.2, 8.4, TRAV, GOLD);
      m.box(40.6, -7.9, 45.0, 7.9, 8.2, 8.7, GOLD, GOLD);
      m.cylinder(44.1, -6.4, 0.4, 7.2, 0.45, 8, TRAV2, GOLD);
      m.cylinder(44.1,  6.4, 0.4, 7.2, 0.45, 8, TRAV2, GOLD);

      return m.mesh();
    }

    // ---------- 4. Национальный музей ЧР (w137822798) ----------
    // Традиционный чеченский культурный павильон (~69 × 60 м, ось -38,09°): стены из светлого песчаника,
    // тёплые освещённые галереи, орнаментальный фриз, полукруглая ротонда и парные сужающиеся вайнахские башни
    // с пирамидально-ступенчатыми кровлями, фланкирующие парадный вход.
    var MUSEUM = 'w137822798';
    function buildMuseum() {
      var arr = byId[MUSEUM];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = -38.09;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var PLINTH = [0.54, 0.49, 0.42];
      var SAND = [0.91, 0.84, 0.71];
      var SAND2 = [0.80, 0.72, 0.58];
      var TOWER_S = [0.84, 0.76, 0.62];
      var TOWER_S2 = [0.73, 0.65, 0.52];
      var ROOF = [0.46, 0.42, 0.37];
      var ROOF_T = [0.34, 0.31, 0.28];
      var GOLD = [0.96, 0.77, 0.34];
      var GLOW = [1.0, 0.84, 0.48];
      var GLOW_HI = [1.0, 0.92, 0.66];
      var DARK = [0.22, 0.20, 0.19];

      // Основной музейный павильон строго по 26-вершинному контуру OSM (0.4..10.2 м)
      m.walls(ring, 0.4, 1.8, PLINTH);
      m.walls(ring, 1.8, 2.3, SAND2);
      m.walls(ring, 2.3, 8.2, SAND);
      // Орнаментальный чеченский фриз (золотой пояс + резной карниз)
      m.walls(ring, 8.2, 8.95, GOLD);
      m.walls(ring, 8.95, 10.1, SAND2);
      m.polyCap(ring, 9.8, ROOF);

      // Зубчатый парапетный кант вдоль контура кровли
      for (var i = 0; i < ring.length; i++) {
        m.beam(ring[i], ring[(i + 1) % ring.length], 0.9, 9.8, 10.6, SAND);
      }

      // Светящиеся галерейные арки-окна по южному (-V), северному (+V) и восточному (+U) фасадам
      var gu;
      for (gu = -14.0; gu <= 31.0; gu += 6.4) {
        // Южная стена (v ≈ -26.5) и северная стена (v ≈ +28.3)
        if (gu > -1.0 && gu < 19.0) {
          m.box(gu - 1.35, -29.35, gu + 1.35, -28.9, 3.0, 7.2, GLOW, GOLD);
          m.box(gu - 1.35,  30.7,  gu + 1.35,  31.2, 3.0, 7.2, GLOW, GOLD);
        } else {
          m.box(gu - 1.35, -26.95, gu + 1.35, -26.4, 3.0, 7.2, GLOW, SAND2);
          m.box(gu - 1.35,  28.1,  gu + 1.35,  28.7, 3.0, 7.2, GLOW, SAND2);
        }
      }
      // Тёплый парадный входной портал на восточном выступе (+U: u = 40.4, v ∈ [-8.4, 11.0])
      m.box(40.1, -5.8, 40.85, 8.4, 1.8, 8.0, GLOW_HI, GOLD);
      // Каменная аркада-колоннада входного портала
      for (var pk = 0; pk < 5; pk++) {
        var pv = -5.2 + pk * 3.25;
        m.cylinder(41.2, pv, 1.8, 8.4, 0.46, 8, SAND, GOLD);
      }
      m.box(39.8, -6.6, 41.9, 9.2, 8.4, 9.6, SAND, GOLD);
      m.box(39.8, -6.7, 42.0, 9.3, 9.5, 10.1, GOLD, GOLD);

      // Светящийся центральный выставочный атриум-фонарь на кровле (u ∈ [-6.0, 24.0], v ∈ [-13.5, 15.5])
      m.box(-6.0, -13.5, 24.0, 15.5, 9.8, 12.0, SAND2, ROOF);
      m.walls(rect(-4.6, -12.1, 22.6, 14.1), 12.0, 13.4, GLOW);
      hipRoof(m, -5.2, -12.7, 23.2, 14.7, 13.4, 16.4, 5.5, 5.5, GLOW_HI);
      m.beam([0.3, 1.0], [17.7, 1.0], 0.7, 16.2, 16.9, GOLD);

      // Купольная ротонда над западной полукруглой апсидой (-U: центр u = -18.5, v = 1.0, r ≈ 10.1 м)
      m.cylinder(-18.5, 1.0, 9.8, 11.4, 9.6, 18, SAND2, GOLD);
      m.ring(-18.5, 1.0, 11.2, 11.9, 8.4, 9.9, 18, GOLD, GOLD);
      m.dome(-18.5, 1.0, 11.6, 9.0, 4.6, ROOF, 18, 5);
      m.frustum(-18.5, 1.0, 16.1, 18.2, 0.45, 0, 8, GOLD);

      // Знаковые парные вайнахские боевые башни с пирамидально-ступенчатыми кровлями,
      // фланкирующие главный вход (u = 34.2, v = -14.8 и v = +16.8, высота ~24 м)
      vainakhTower(m, 34.2, -14.8, 0.4, 4.0, 17.8, TOWER_S, TOWER_S2, ROOF_T, DARK, GLOW_HI);
      vainakhTower(m, 34.2,  16.8, 0.4, 4.0, 17.8, TOWER_S, TOWER_S2, ROOF_T, DARK, GLOW_HI);
      // Парные пониженные угловые вайнахские башенки на тыльных углах музея для цельного ансамбля
      vainakhTower(m, -16.8, -23.8, 0.4, 3.2, 13.2, TOWER_S, TOWER_S2, ROOF_T, DARK, GLOW);
      vainakhTower(m, -15.8,  25.8, 0.4, 3.2, 13.2, TOWER_S, TOWER_S2, ROOF_T, DARK, GLOW);

      return m.mesh();
    }

    // ---------- 5. ДК им. Дагуна Омаева / Дворец приёмов (w134557256) ----------
    // Величественный 33-метровый белый неоклассическо-восточный дворец на берегу Сунжи (~65 × 55,5 м, ось +43,64°):
    // ступенчатый стилобат, высокая ритмичная белая колоннада с тёплым остеклением, парадный портик,
    // светящийся золотой аттиковый карниз и торжественная центральная ротонда с куполом.
    var OMAEV = 'w134557256';
    function buildOmaev() {
      var arr = byId[OMAEV];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = 43.64;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var PLINTH = [0.68, 0.66, 0.62];
      var WHITE = [0.97, 0.96, 0.93];
      var WHITE2 = [0.88, 0.86, 0.81];
      var GLASS = [0.20, 0.30, 0.45];
      var GLOW = [1.0, 0.84, 0.48];
      var GLOW_HI = [1.0, 0.93, 0.68];
      var GOLD = [0.98, 0.79, 0.34];
      var DOME_C = [0.93, 0.90, 0.84];
      var ROOF = [0.56, 0.58, 0.64];

      // Координаты основного квадратного ядра OSM: u ∈ [-25.6, 30.5], v ∈ [-30.8, 24.8] (центр cu = 2.45, cv = -3.0)
      var cu = 2.45, cv = -3.0;
      var u0 = -25.6, u1 = 30.5, v0 = -30.8, v1 = 24.8;

      // Ступенчатый мраморный стилобат строго по 12-вершинному контуру OSM
      m.walls(ring, 0.4, 1.8, PLINTH);
      m.walls(ring, 1.8, 2.8, WHITE2);
      m.polyCap(ring, 2.8, WHITE);

      // Углублённая остеклённая стена ядра дворца (с тёплой подсветкой залов по 3 ярусам)
      var coreRect = rect(u0 + 1.2, v0 + 1.2, u1 - 1.2, v1 - 1.2);
      m.walls(coreRect, 2.8, 9.2, GLOW);
      m.walls(coreRect, 9.2, 10.4, WHITE2);
      m.walls(coreRect, 10.4, 16.6, GLASS);
      m.walls(coreRect, 16.6, 17.8, WHITE2);
      m.walls(coreRect, 17.8, 23.8, GLOW_HI);

      // Массивные угловые каменные ризалиты-пилоны по 4 углам дворца
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(function (q) {
        var sx = q[0] < cu ? 1 : -1, sy = q[1] < cv ? 1 : -1;
        var xA = q[0], xB = q[0] + sx * 5.2;
        var yA = q[1], yB = q[1] + sy * 5.2;
        m.box(Math.min(xA, xB), Math.min(yA, yB), Math.max(xA, xB), Math.max(yA, yB), 2.8, 24.4, WHITE, WHITE2);
      });

      // Высокая ритмичная белая фасадная колоннада вдоль всех 4 сторон (z = 2.8..24.0)
      var k;
      // Южный (-V) и северный (+V) фасады — по 9 колонн
      for (k = 0; k < 9; k++) {
        var ux = (u0 + 7.2) + (u1 - u0 - 14.4) * k / 8;
        m.cylinder(ux, v0 + 0.65, 2.8, 24.0, 0.72, 8, WHITE, GOLD);
        m.cylinder(ux, v1 - 0.65, 2.8, 24.0, 0.72, 8, WHITE, GOLD);
      }
      // Боковые участки западного и восточного фасадов
      [-23.5, -19.2, 14.5, 18.8].forEach(function (vy) {
        m.cylinder(u0 + 0.65, vy, 2.8, 24.0, 0.72, 8, WHITE, GOLD);
        m.cylinder(u1 - 0.65, vy, 2.8, 24.0, 0.72, 8, WHITE, GOLD);
      });

      // Западный главный парадный портик (выступ OSM: u ∈ [-31.1, -25.4], v ∈ [-17.6, 11.2])
      m.box(-32.2, -18.2, -25.2, 11.8, 0.4, 2.8, PLINTH, WHITE);
      m.box(-27.0, -15.8, -25.0,  9.4, 2.8, 23.6, GLOW_HI, WHITE);
      for (k = 0; k < 6; k++) {
        var pvW = -15.6 + (9.2 - (-15.6)) * k / 5;
        m.cylinder(-30.3, pvW, 2.8, 24.0, 0.82, 8, WHITE, GOLD);
      }
      // Антаблемент и торжественный ступенчатый фронтон западного портика
      m.box(-31.3, -17.8, -24.5, 11.4, 23.8, 25.4, WHITE, WHITE2);
      m.box(-31.4, -17.9, -24.5, 11.5, 25.4, 26.2, GOLD, GOLD);
      m.box(-30.6, -13.5, -24.5,  7.1, 26.2, 28.4, WHITE, GOLD);

      // Восточный церемониальный портик (выступ OSM: u ∈ [30.4, 34.0], v ∈ [-11.6, 11.6])
      m.box(30.2, -12.0, 34.8, 12.0, 0.4, 2.8, PLINTH, WHITE);
      m.box(29.8, -10.2, 31.2, 10.2, 2.8, 23.6, GLOW, WHITE);
      for (k = 0; k < 5; k++) {
        var pvE = -9.6 + 19.2 * k / 4;
        m.cylinder(33.4, pvE, 2.8, 24.0, 0.76, 8, WHITE, GOLD);
      }
      m.box(29.8, -11.8, 34.2, 11.8, 23.8, 25.4, WHITE, WHITE2);
      m.box(29.8, -11.9, 34.3, 11.9, 25.4, 26.2, GOLD, GOLD);

      // Светящийся золотой аттиковый карниз и парапет по всему периметру дворца (z = 23.8..27.0)
      m.walls(ring, 23.8, 25.2, WHITE);
      m.walls(ring, 25.2, 26.2, GOLD);
      m.walls(ring, 26.2, 27.1, WHITE2);
      m.polyCap(ring, 26.6, ROOF);

      // 4 угловых декоративных купольных павильона на кровле
      [[u0 + 3.2, v0 + 3.2], [u1 - 3.2, v0 + 3.2], [u1 - 3.2, v1 - 3.2], [u0 + 3.2, v1 - 3.2]].forEach(function (q) {
        m.cylinder(q[0], q[1], 26.6, 28.2, 2.8, 10, WHITE2, GOLD);
        m.dome(q[0], q[1], 28.2, 2.6, 2.2, DOME_C, 10, 4);
        m.frustum(q[0], q[1], 30.2, 31.8, 0.25, 0, 6, GOLD);
      });

      // Торжественная центральная колонная ротонда и главный купол (cu = 2.45, cv = -3.0, до z = 40.5 м)
      m.frustum(cu, cv, 26.6, 28.4, 16.2, 15.2, 12, WHITE2);
      m.ring(cu, cv, 28.2, 28.9, 13.4, 15.5, 24, GOLD, GOLD);
      // Светящийся барабан ротонды с 16 белыми колоннами
      m.cylinder(cu, cv, 28.6, 33.0, 11.8, 24, GLOW_HI, WHITE);
      for (k = 0; k < 16; k++) {
        var ka = 2 * Math.PI * k / 16;
        m.cylinder(cu + 13.4 * Math.cos(ka), cv + 13.4 * Math.sin(ka), 28.6, 33.2, 0.52, 6, WHITE, GOLD);
      }
      m.ring(cu, cv, 33.0, 34.0, 11.0, 14.0, 24, WHITE, GOLD);
      m.ring(cu, cv, 33.8, 34.4, 11.6, 14.2, 24, GOLD, GOLD);
      // Величественный купол с золотыми рёбрами и шпилем-фонарём
      m.dome(cu, cv, 34.0, 12.4, 6.2, DOME_C, 24, 6);
      for (k = 0; k < 12; k++) {
        var ra = 2 * Math.PI * k / 12;
        m.beam([cu + 2.4 * Math.cos(ra), cv + 2.4 * Math.sin(ra)],
          [cu + 12.2 * Math.cos(ra), cv + 12.2 * Math.sin(ra)], 0.45, 34.5, 40.1, GOLD);
      }
      m.cylinder(cu, cv, 39.8, 41.2, 2.0, 12, WHITE, GOLD);
      m.dome(cu, cv, 41.2, 2.1, 1.4, GOLD, 12, 3);
      m.frustum(cu, cv, 42.4, 45.2, 0.35, 0, 8, GOLD);

      return m.mesh();
    }

    // ---------- 6. Русский драматический театр им. М. Ю. Лермонтова (w128801397) ----------
    // Классический драматический театр (~61,8 × 61,6 м, ось +3,68°): кремовый каменный фасад,
    // парадный 8-колонный портик с классическим треугольным фронтоном (обращён к памятнику Лермонтову на -V),
    // тёплое остеклённое фойе и возвышенная сценическая коробка позади.
    var THEATRE = 'w128801397';
    function buildTheatre() {
      var arr = byId[THEATRE];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = 3.68;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var PLINTH = [0.56, 0.53, 0.48];
      var CREAM = [0.95, 0.91, 0.83];
      var CREAM2 = [0.85, 0.79, 0.69];
      var ACCENT = [0.76, 0.63, 0.49];
      var GLASS = [0.21, 0.28, 0.39];
      var GLOW = [1.0, 0.83, 0.46];
      var GLOW_HI = [1.0, 0.92, 0.66];
      var GOLD = [0.96, 0.78, 0.34];
      var ROOF = [0.33, 0.37, 0.44];
      var ROOF2 = [0.43, 0.48, 0.55];

      // Точные границы контура OSM: u ∈ [-24.9, 36.8] (cu = 5.95), v ∈ [-36.9, 24.6]
      var u0 = -24.8, u1 = 36.7, cu = 5.95;
      var vFront = -36.8, vBack = 24.5;

      // Каменный цоколь строго по контуру OSM + парадная лестница перед главным входом (-V)
      m.walls(ring, 0.4, 2.3, PLINTH);
      m.polyCap(ring, 2.3, CREAM2);
      m.box(cu - 18.5, vFront - 3.4, cu + 18.5, vFront + 0.2, 0.4, 1.3, PLINTH, CREAM2);
      m.box(cu - 17.0, vFront - 2.0, cu + 17.0, vFront + 0.2, 1.3, 2.3, CREAM2, CREAM);

      // Основной объём зрительного зала и фойе (v ∈ [-31.6, 4.5], z = 2.3..15.8)
      m.box(u0, -31.6, u1, 4.5, 2.3, 14.6, CREAM, ROOF);
      // Фланкирующие угловые крылья-ризалиты переднего фасада (по бокам от портика)
      m.box(u0, vFront, cu - 18.0, -31.4, 2.3, 14.6, CREAM, ROOF);
      m.box(cu + 18.0, vFront, u1, -31.4, 2.3, 14.6, CREAM, ROOF);
      // Тёплые высокие окна на передних угловых крыльях
      [u0 + 4.2, u0 + 8.6, u1 - 8.6, u1 - 4.2].forEach(function (wx) {
        m.box(wx - 1.3, vFront - 0.22, wx + 1.3, vFront + 0.15, 3.8, 12.0, GLOW, CREAM2);
      });

      // Задние пониженные крылья и артистическая часть (v ∈ [4.5, 24.5], z = 2.3..14.6)
      m.box(u0, 4.5, u1, vBack, 2.3, 14.6, CREAM2, ROOF);

      // Ступенчатый классический карниз и золотой фриз по всему основному периметру (14.6..16.5 м)
      m.box(u0 - 0.35, -31.8, u1 + 0.35, vBack + 0.35, 14.6, 15.2, GOLD, CREAM);
      m.box(u0 - 0.75, -32.0, u1 + 0.75, vBack + 0.75, 15.2, 16.3, CREAM, ROOF);
      m.box(u0 - 0.65, vFront - 0.55, cu - 17.6, -31.2, 14.6, 16.3, CREAM, ROOF);
      m.box(cu + 17.6, vFront - 0.55, u1 + 0.65, -31.2, 14.6, 16.3, CREAM, ROOF);

      // Боковые фасады (u0 и u1): ритмичные высокие классические окна и пилястры
      for (var sv = -27.0; sv <= 18.0; sv += 7.5) {
        var winCol = sv < 4.0 ? GLOW : GLASS;
        m.box(u0 - 0.22, sv - 1.5, u0 + 0.15, sv + 1.5, 4.0, 12.2, winCol, CREAM);
        m.box(u1 - 0.15, sv - 1.5, u1 + 0.22, sv + 1.5, 4.0, 12.2, winCol, CREAM);
        // Пилястры между окнами
        m.box(u0 - 0.45, sv + 3.2, u0 + 0.1, sv + 4.3, 2.3, 14.6, CREAM2, CREAM);
        m.box(u1 - 0.1,  sv + 3.2, u1 + 0.45, sv + 4.3, 2.3, 14.6, CREAM2, CREAM);
      }

      // Парадный 8-колонный портик главного входа на южном фасаде (-V: u ∈ [cu - 18, cu + 18], v ∈ [-36.8, -31.6])
      // Тёплое остеклённое двусветное фойе за колоннами
      m.box(cu - 16.4, -32.3, cu + 16.4, -31.4, 2.3, 13.8, GLOW_HI, CREAM);
      // Тонкие рамы остекления фойе
      for (var fm = -12; fm <= 12; fm += 6) {
        m.box(cu + fm - 0.28, -32.45, cu + fm + 0.28, -32.1, 2.3, 13.8, CREAM2, CREAM);
      }
      m.box(cu - 16.4, -32.45, cu + 16.4, -32.1, 7.8, 8.3, CREAM2, CREAM);
      // 8 монументальных классических колонн с золотыми капителями
      for (var ci = 0; ci < 8; ci++) {
        var cx = (cu - 16.2) + 32.4 * ci / 7;
        m.cylinder(cx, vFront + 0.9, 2.3, 14.2, 0.72, 10, CREAM, CREAM2);
        m.cylinder(cx, vFront + 0.9, 13.8, 14.6, 0.92, 10, GOLD, CREAM);
      }
      // Антаблемент портика с позолоченным фризом
      m.box(cu - 18.6, vFront - 0.5, cu + 18.6, -30.5, 14.6, 15.6, CREAM, CREAM2);
      m.box(cu - 18.8, vFront - 0.6, cu + 18.8, -30.4, 15.6, 16.2, GOLD, GOLD);
      m.box(cu - 19.2, vFront - 0.9, cu + 19.2, -30.2, 16.2, 17.0, CREAM, ROOF);

      // Классический треугольный фронтон портика (z = 17.0..21.6) и двускатная кровля зрительного зала
      var pL = cu - 19.0, pR = cu + 19.0, pZ0 = 17.0, pZ1 = 21.8;
      gableRoof(m, pL, vFront - 0.8, pR, 4.5, pZ0, pZ1, false, ROOF2, ACCENT);
      // Выступающий светлый карниз треугольного фронтона (тимпан обрамлён светлым камнем и золотым медальоном)
      m.beam([pL, vFront - 0.9], [cu, vFront - 0.9], 0.95, pZ0, pZ0 + 0.6, CREAM);
      // Наклонные карнизные рёбра треугольного фронтона
      var pf0 = [pL - 0.4, vFront - 1.05, pZ0], pf1 = [cu, vFront - 1.05, pZ1 + 0.45], pf2 = [pR + 0.4, vFront - 1.05, pZ0];
      m.quad([pf0[0], pf0[1], pf0[2]], [pf1[0], pf1[1], pf1[2]], [pf1[0], pf1[1] + 0.8, pf1[2] + 0.55], [pf0[0], pf0[1] + 0.8, pf0[2] + 0.55], CREAM);
      m.quad([pf1[0], pf1[1], pf1[2]], [pf2[0], pf2[1], pf2[2]], [pf2[0], pf2[1] + 0.8, pf2[2] + 0.55], [pf1[0], pf1[1] + 0.8, pf1[2] + 0.55], CREAM);
      // Золотой декоративный барельеф-медальон в центре тимпана
      m.box(cu - 3.6, vFront - 1.05, cu + 3.6, vFront - 0.65, pZ0 + 0.7, pZ0 + 2.5, GOLD, GOLD);
      // Акротерий на вершине фронтона
      m.frustum(cu, vFront - 0.6, pZ1 + 0.3, pZ1 + 1.8, 0.7, 0.15, 6, GOLD);

      // Возвышенная сценическая коробка (fly-tower) позади зрительного зала (v ∈ [3.5, 22.8], u ∈ [cu - 17.5, cu + 17.5])
      var stL = cu - 17.5, stR = cu + 17.5, stV0 = 3.5, stV1 = 22.8;
      m.box(stL, stV0, stR, stV1, 16.0, 23.4, CREAM, ROOF);
      m.box(stL - 0.3, stV0 - 0.3, stR + 0.3, stV1 + 0.3, 23.4, 24.0, GOLD, CREAM);
      m.box(stL - 0.7, stV0 - 0.7, stR + 0.7, stV1 + 0.7, 24.0, 24.9, CREAM, ROOF);
      // Пилястры сценической коробки для архитектурного масштаба
      for (var px = stL + 3.5; px <= stR - 3.0; px += 7.0) {
        m.box(px - 0.55, stV0 - 0.3, px + 0.55, stV0 + 0.1, 16.2, 23.4, CREAM2, CREAM);
        m.box(px - 0.55, stV1 - 0.1, px + 0.55, stV1 + 0.3, 16.2, 23.4, CREAM2, CREAM);
      }
      hipRoof(m, stL - 0.4, stV0 - 0.4, stR + 0.4, stV1 + 0.4, 24.9, 27.2, 5.5, 4.5, ROOF2);

      return m.mesh();
    }

    // ---------- 7. ГГНТУ — главный учебный корпус II (r6012193) ----------
    // Современный 9-этажный университетский комплекс (~30 м, 54-вершинный сложный вогнутый контур, ось -34,86°):
    // точный контур OSM, чередование светло-каменных поясов/простенков и сине-серых / тёпло-подсвеченных витражей,
    // парадный входной козырёк, угловая ротонда и светящийся архитектурный венец кровли.
    var GGNTU = 'r6012193';
    function buildGgntu() {
      var arr = byId[GGNTU];
      if (!arr || !arr[0]) return new MeshBuilder(0).mesh();
      var o = arr[0];
      var ANG = -34.86;
      var m = new MeshBuilder(ANG);
      var ring = ensureCCW(rotRing(toLocal(o, o.c), -ANG));

      var BASE = [0.48, 0.53, 0.60];
      var STONE = [0.91, 0.92, 0.94];
      var STONE2 = [0.79, 0.82, 0.87];
      var GLASS_DARK = [0.18, 0.30, 0.46];
      var GLASS_BLUE = [0.34, 0.54, 0.74];
      var GLASS_WARM = [0.98, 0.85, 0.50];
      var ROOF = [0.26, 0.30, 0.37];
      var CROWN = [1.0, 0.86, 0.48];
      var ACCENT = [0.34, 0.69, 0.94];

      // Каменный цоколь и первый общественный этаж по точному 54-вершинному контуру OSM
      m.walls(ring, 0.4, 1.4, BASE);
      m.walls(ring, 1.4, 3.6, GLASS_DARK);
      m.walls(ring, 3.6, 4.4, STONE);

      // 8 типовых учебных и жилых этажей (z = 4.4..28.8 м, шаг 3.05 м)
      // Чтобы держать число треугольников в пределах бюджета (< 6000), для длинных сегментов делаем ритмичные простенки и окна
      var n = ring.length, fl, i;
      var floors = 8, flH = 3.05;
      for (fl = 0; fl < floors; fl++) {
        var fz0 = 4.4 + fl * flH;
        var wz0 = fz0 + 0.95;
        var fz1 = fz0 + flH;
        // Сплошной межэтажный пояс из светлого камня
        m.walls(ring, fz0, wz0, fl % 2 === 0 ? STONE : STONE2);
        // Оконная лента этажа с чередованием простенков и подсвеченных витражей
        for (i = 0; i < n; i++) {
          var a = ring[i], b = ring[(i + 1) % n];
          var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
          if (len < 9.5) {
            var hSmall = Math.abs(Math.sin((i + 1) * 13.7 + (fl + 1) * 5.3));
            var cSmall = len < 2.8 ? STONE : (hSmall > 0.66 ? GLASS_WARM : hSmall > 0.35 ? GLASS_BLUE : GLASS_DARK);
            m.quad([a[0], a[1], wz0], [b[0], b[1], wz0], [b[0], b[1], fz1], [a[0], a[1], fz1], cSmall);
            continue;
          }
          var bays = Math.max(2, Math.min(7, Math.round(len / 13.5)));
          for (var k = 0; k < bays; k++) {
            var t0 = k / bays, t1 = (k + 1) / bays;
            var p0 = [a[0] + dx * t0, a[1] + dy * t0];
            var p1 = [a[0] + dx * (t0 + 0.22 / bays), a[1] + dy * (t0 + 0.22 / bays)];
            var p2 = [a[0] + dx * t1, a[1] + dy * t1];
            // Вертикальный каменный простенок
            m.quad([p0[0], p0[1], wz0], [p1[0], p1[1], wz0], [p1[0], p1[1], fz1], [p0[0], p0[1], fz1], STONE);
            // Витражная ячейка
            var hsh = Math.abs(Math.sin((i + 1) * 17.1 + (fl + 1) * 9.3 + (k + 1) * 4.7));
            var wcol = hsh > 0.62 ? GLASS_WARM : hsh > 0.36 ? GLASS_BLUE : GLASS_DARK;
            m.quad([p1[0], p1[1], wz0], [p2[0], p2[1], wz0], [p2[0], p2[1], fz1], [p1[0], p1[1], fz1], wcol);
          }
        }
      }

      // Выступающие вертикальные каменные пилястры на длинных фасадах для выразительного рельефа
      for (i = 0; i < n; i++) {
        var pa = ring[i], pb = ring[(i + 1) % n];
        var pdx = pb[0] - pa[0], pdy = pb[1] - pa[1], plen = Math.hypot(pdx, pdy);
        if (plen < 24) continue;
        var pSteps = Math.max(2, Math.min(5, Math.floor(plen / 18)));
        var nx = pdy / plen, ny = -pdx / plen; // внешняя нормаль для CCW
        for (var ps = 1; ps < pSteps; ps++) {
          var pt = ps / pSteps;
          var qx = pa[0] + pdx * pt + nx * 0.45, qy = pa[1] + pdy * pt + ny * 0.45;
          m.beam([qx - pdx / plen * 0.55, qy - pdy / plen * 0.55], [qx + pdx / plen * 0.55, qy + pdy / plen * 0.55], 0.85, 3.6, 29.8, STONE2);
        }
      }

      // Верхний технический фриз, светящийся архитектурный венец кровли и точная вогнутая кровля (polyCap)
      m.walls(ring, 28.8, 29.9, STONE);
      m.walls(ring, 29.9, 30.8, CROWN);
      m.walls(ring, 30.8, 31.4, ACCENT);
      m.polyCap(ring, 30.2, ROOF);

      // Угловая круглая ротонда-башенка на юго-западном углу (по округлой дуге OSM u ≈ -40.2, v ≈ -47.6)
      m.cylinder(-40.2, -47.6, 30.0, 32.8, 3.8, 12, GLASS_BLUE, STONE);
      m.ring(-40.2, -47.6, 32.5, 33.4, 3.2, 4.1, 12, CROWN, ACCENT);

      // Кровельный световой фонарь над внутренним актовым блоком (u ∈ [2, 24], v ∈ [36, 56], в пределах контура)
      m.box(5.0, 41.0, 21.0, 53.0, 30.2, 32.2, STONE2, ROOF);
      m.box(6.4, 42.4, 19.6, 51.6, 32.2, 33.3, GLASS_WARM, CROWN);

      // Кровельный аттик-корона над северо-восточным высотным блоком (u ∈ [90, 112], v ∈ [92, 108], строго внутри контура)
      m.box(90.0, 92.0, 112.0, 108.0, 30.2, 32.6, STONE2, ROOF);
      m.walls(rect(89.8, 91.8, 112.2, 108.2), 32.0, 32.8, CROWN);

      // Парадный современный входной козырёк и светящийся вестибюль на главном южном фасаде (v = -53.0, u ∈ [4, 26])
      m.box(4.5, -53.3, 25.5, -52.5, 0.4, 4.4, GLASS_WARM, STONE);
      m.box(3.5, -58.0, 26.5, -52.6, 4.4, 5.4, STONE, ACCENT);
      m.box(3.4, -58.1, 26.6, -52.5, 5.2, 5.65, CROWN, CROWN);
      [5.2, 11.6, 18.4, 24.8].forEach(function (cx) {
        m.cylinder(cx, -57.2, 0.4, 4.4, 0.36, 8, STONE, CROWN);
      });

      return m.mesh();
    }

    // ---------- сборка экспортируемого пакета ----------
    var specs = [
      { id: 'model-station', bid: STATION, lm: 'Ж/д вокзал', year: 2025, mk: buildStation, material: LIT_MATERIAL },
      { id: 'model-castle',  bid: CASTLE,  lm: 'Английский замок', mk: buildCastle, material: LIT_MATERIAL },
      { id: 'model-library', bid: LIBRARY, lm: 'Национальная библиотека', mk: buildLibrary, material: LIT_MATERIAL },
      { id: 'model-museum',  bid: MUSEUM,  lm: 'Национальный музей', mk: buildMuseum, material: LIT_MATERIAL },
      { id: 'model-omaev',   bid: OMAEV,   lm: 'ДК им. Дагуна Омаева', mk: buildOmaev, material: LIT_MATERIAL },
      { id: 'model-theatre', bid: THEATRE, lm: 'Театр им. Лермонтова', mk: buildTheatre, material: LIT_MATERIAL },
      { id: 'model-ggntu',   bid: GGNTU,   lm: 'ГГНТУ, главный корпус II', mk: buildGgntu, material: LIT_MATERIAL }
    ];

    var models = specs.filter(function (md) {
      return byId[md.bid] && byId[md.bid].length > 0;
    }).map(function (md) {
      var out = {
        id: md.id,
        bid: md.bid,
        lm: md.lm,
        origin: md.origin || byId[md.bid][0].c,
        mesh: md.mk(),
        material: md.material
      };
      if (md.year != null) out.year = md.year;
      return out;
    });

    var baseHeights = {};
    var setBase = function (id, h) { if (byId[id] && byId[id].length > 0) baseHeights[id] = h; };
    setBase(STATION, 0.4);
    setBase(STATION_TOWER, 0.4);
    setBase(CASTLE, 0.4);
    setBase(LIBRARY, 0.4);
    setBase(MUSEUM, 0.4);
    setBase(OMAEV, 0.4);
    setBase(THEATRE, 0.4);
    setBase(GGNTU, 0.4);

    var flood = {
      'Ж/д вокзал': 320,
      'Английский замок': 220,
      'Национальная библиотека': 260,
      'Национальный музей': 220,
      'ДК им. Дагуна Омаева': 300,
      'Театр им. Лермонтова': 220,
      'ГГНТУ, главный корпус II': 240
    };

    return { models: models, baseHeights: baseHeights, flood: flood };
  });
})();

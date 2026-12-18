/* Грозный: как строился город. Интерактивная карта для музея ЧГУ им. А. А. Кадырова.
   Всё работает локально: данные лежат в app/data/*.js, отрисовка — deck.gl (app/lib). */
(function () {
  'use strict';

  var D = window.deck;
  var META = window.GZ_META, B = window.GZ_BUILDINGS, R = window.GZ_ROADS, A = window.GZ_AREAS, BD = window.GZ_BOUNDARY;
  var Y0 = META.y0, Y1 = META.y1;          // 2000..2026
  var T0 = Y0 - 1, T1 = Y1;                // шкала: в точке Y строительство года Y завершено
  var NYEARS = Y1 - Y0 + 1;
  var SEC_PER_YEAR = 1.5;                  // базовая скорость проигрывания
  var SPEEDS = [0.5, 1, 2];
  var speedIdx = 1;
  var IDLE_MS = 180000;                    // через 3 минуты без касаний — демонстрационный режим
  var FONT = '"Segoe UI", Roboto, Arial, sans-serif';

  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (n) { return n.toLocaleString('ru-RU'); };
  var clamp = function (x, a, b) { return x < a ? a : x > b ? b : x; };
  var MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC_MAP[c]; });
  }
  function plural(n, a, b, c) {
    var m10 = n % 10, m100 = n % 100;
    return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c;
  }
  function isTyping() {
    var a = document.activeElement;
    return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  // ---------- цвета ----------
  // Вся новая застройка — в одной сдержанной гамме светлого камня (чуть холоднее у ранних лет, теплее у новых),
  // а дома текущего года вспыхивают золотом и «остывают» до общего цвета.
  var STOPS = [[2000, [168, 180, 198]], [2013, [214, 206, 188]], [2026, [242, 208, 156]]];
  var DAY_STOPS = [[2000, [176, 162, 146]], [2013, [206, 168, 122]], [2026, [216, 146, 88]]];
  var HOT = [255, 190, 90];
  var CHGU = [125, 211, 252];
  var EPOCH_COLORS = {
    old: [96, 106, 124],
    e1: [96, 165, 250],   // 2000–2007: восстановление
    e2: [52, 211, 153],   // 2008–2013: знаковые стройки
    e3: [251, 191, 36],   // 2014–2019: расширение
    e4: [248, 126, 112]   // 2020–2026: новая волна
  };
  var HEIGHT_STOPS = [
    [4, [92, 110, 138]],
    [12, [72, 156, 206]],
    [24, [64, 214, 210]],
    [45, [246, 196, 83]],
    [80, [255, 132, 92]]
  ];
  function mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
  function stopsColor(stops, y) {
    for (var i = 1; i < stops.length; i++) {
      if (y <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], clamp((y - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]), 0, 1));
    }
    return stops[stops.length - 1][1];
  }
  function yearColor(y) { return stopsColor(STOPS, y); }
  function dayYearColor(y) { return stopsColor(DAY_STOPS, y); }
  function epochColor(y) {
    if (y < 2000) return EPOCH_COLORS.old;
    if (y <= 2007) return EPOCH_COLORS.e1;
    if (y <= 2013) return EPOCH_COLORS.e2;
    if (y <= 2019) return EPOCH_COLORS.e3;
    return EPOCH_COLORS.e4;
  }
  function heightColor(h) {
    if (h <= HEIGHT_STOPS[0][0]) return HEIGHT_STOPS[0][1];
    for (var i = 1; i < HEIGHT_STOPS.length; i++) {
      if (h <= HEIGHT_STOPS[i][0]) {
        return mix(HEIGHT_STOPS[i - 1][1], HEIGHT_STOPS[i][1],
          clamp((h - HEIGHT_STOPS[i - 1][0]) / (HEIGHT_STOPS[i][0] - HEIGHT_STOPS[i - 1][0]), 0, 1));
      }
    }
    return HEIGHT_STOPS[HEIGHT_STOPS.length - 1][1];
  }
  var css = function (c) { return 'rgb(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ')'; };

  var CATS = {
    religion: ['Религия', [196, 181, 253]], highrise: ['Высотные здания', [246, 196, 83]], government: ['Власть', [252, 165, 165]],
    culture: ['Культура', [249, 168, 212]], sport: ['Спорт', [134, 239, 172]], commerce: ['Торговля', [253, 186, 116]],
    park: ['Парки и скверы', [110, 231, 183]], monument: ['Памятники', [226, 232, 240]], transport: ['Транспорт', [147, 197, 253]],
    other: ['Город', [203, 213, 225]], chgu: ['ЧГУ', CHGU], university: ['Образование', [103, 232, 249]],
    school: ['Школы', [165, 243, 252]], kindergarten: ['Детские сады', [254, 240, 138]], health: ['Здравоохранение', [253, 164, 175]],
    housing: ['Жильё', [253, 230, 138]]
  };
  var FILTER_CHIPS = [
    ['all', 'Все'], ['chgu', 'ЧГУ'], ['religion', 'Религия'], ['highrise', 'Высотки'],
    ['sport', 'Спорт'], ['culture', 'Культура'], ['school', 'Школы'], ['health', 'Медицина'],
    ['housing', 'Жильё'], ['park', 'Парки']
  ];
  var MAJOR = { 'Сердце Чечни': 1, 'Грозный-Сити': 1, 'Ахмат Арена': 1, 'Аэропорт Грозный': 1, 'ЧГУ, главный корпус': 1,
    'Ж/д вокзал': 1, 'Грозный Молл': 1, 'Колизей': 1, 'Мемориал Славы': 1, 'Национальная библиотека': 1, 'ЧГУ, новый корпус': 1,
    'Ахмат Тауэр': 1, 'Мечеть пророка Исы': 1, 'Английский замок': 1, 'Ледовая арена «Ахмат»': 1,
    'ДК им. Дагуна Омаева': 1, 'Храм Михаила Архангела': 1 };

  // ---------- распаковка данных ----------
  function dec(arr, scale, origin) {
    var out = new Array(arr.length / 2), x = 0, y = 0;
    for (var i = 0, k = 0; i < arr.length; i += 2, k++) {
      x += arr[i]; y += arr[i + 1];
      out[k] = [origin[0] + x / scale, origin[1] + y / scale];
    }
    return out;
  }
  var decPoly = function (rings, src) { return rings.map(function (r) { return dec(r, src.scale, src.origin); }); };

  // Правки сотрудников музея: файл data/corrections.js плюс правки, сделанные в этом браузере и ещё не сохранённые в файл.
  // Режим правки включается адресом index.html?edit (Правка.bat) или сочетанием Ctrl+Shift+E.
  var EDIT = /[?&]edit\b/.test(location.search);
  var LS_KEY = 'gz-corrections';
  var fileCorr = window.GZ_CORRECTIONS || {};
  var localCorr = {};
  try { localCorr = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {}; } catch (err) { localCorr = {}; }
  var has = function (obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); };
  var corrOf = function (id) { return has(localCorr, id) ? localCorr[id] : fileCorr[id]; };

  var ALL = [], byId = {};
  B.items.forEach(function (it) {
    var rings = [];
    for (var k = 9; k < it.length; k++) rings.push(dec(it[k], B.scale, B.origin));
    var p0 = rings[0][0];
    var j = (((p0[0] * 1e5 * 73856093) ^ (p0[1] * 1e5 * 19349663)) >>> 0) % 1000 / 1000;
    var o = { p: rings, h: it[1], y: it[0], s: it[2], n: it[3] >= 0 ? B.names[it[3]] : '', t: it[4] >= 0 ? B.types[it[4]] : '',
      lv: it[5], u: it[6], id: it[7], g: it[8], j: j, e: 0, sel: 0 };
    o.y0 = o.y; o.s0 = o.s; o.n0 = o.n;
    var sx = 0, sy = 0, r0 = rings[0];
    for (var q = 0; q < r0.length; q++) { sx += r0[q][0]; sy += r0[q][1]; }
    o.c = [sx / r0.length, sy / r0.length];
    ALL.push(o);
    (byId[o.id] = byId[o.id] || []).push(o);
  });
  var keyOf = function (o) { return o.y < Y0 ? 'base' : String(o.y); };
  // применяет правку к зданию (или возвращает исходные данные); возвращает затронутые группы
  function applyCorr(id) {
    var c = corrOf(id), keys = {};
    (byId[id] || []).forEach(function (o) {
      keys[keyOf(o)] = 1;
      if (c && c.k) { o.y = Y1; o.s = 'k'; o.e = 1; }
      else if (c && c.y != null) { o.y = c.y; o.s = 'e'; o.e = 1; }
      else { o.y = o.y0; o.s = o.s0; o.e = 0; }
      o.n = c && c.n != null ? c.n : o.n0;
      keys[keyOf(o)] = 1;
    });
    return keys;
  }
  Object.keys(fileCorr).concat(Object.keys(localCorr)).forEach(applyCorr);

  var base = [], byYear = {}, groupVer = 0;
  function regroup(keys) {
    groupVer++;
    if (!keys) {
      base = []; byYear = {};
      ALL.forEach(function (o) { if (o.y < Y0) base.push(o); else (byYear[o.y] = byYear[o.y] || []).push(o); });
      return;
    }
    Object.keys(keys).forEach(function (k) {
      var arr = ALL.filter(function (o) { return keyOf(o) === k; });
      if (k === 'base') base = arr; else if (arr.length) byYear[k] = arr; else delete byYear[k];
    });
  }
  regroup(null);

  var roadsByClass = [[], [], [], [], [], []];
  R.items.forEach(function (it) { roadsByClass[it[0]].push(dec(it[1], R.scale, R.origin)); });
  var areas = {};
  Object.keys(A.groups).forEach(function (g) { areas[g] = A.groups[g].map(function (p) { return decPoly(p, A); }); });
  var rivers = A.rivers.map(function (r) { return { t: r[0], p: dec(r[1], A.scale, A.origin) }; });
  var cityPolys = BD.city.map(function (p) { return decPoly(p, BD); });
  var districts = BD.districts.map(function (d) {
    return { name: d.name.replace(' район', ''), c: d.c, polys: d.polys.map(function (p) { return decPoly(p, BD); }) };
  });
  var districtLines = [];
  districts.forEach(function (d) { d.polys.forEach(function (p) { districtLines.push(p[0]); }); });
  var cityLines = cityPolys.map(function (p) { return p[0]; });

  var LM = META.landmarks.map(function (l, i) { l.i = i; return l; });
  // статистика считается по зданиям в браузере, чтобы учитывать правки
  var cum = [], maxPerYear = 1;
  function recomputeStats() {
    var per = [], baseN = 0, seen = {}, acc = 0, i;
    for (i = 0; i < NYEARS; i++) per.push(0);
    ALL.forEach(function (o) {
      if (seen[o.id]) return;
      seen[o.id] = 1;
      if (o.y < Y0) baseN++; else per[o.y - Y0]++;
    });
    META.stats.perYear = per; META.stats.base = baseN;
    cum = [];
    per.forEach(function (n) { acc += n; cum.push(acc); });
    maxPerYear = Math.max.apply(null, per) || 1;
  }
  recomputeStats();

  // ---------- состояние ----------
  var v = T0;                 // положение на шкале времени (дробное)
  var playing = false, attract = false, anim = null, dirty = true;
  var selected = null;        // выбранный объект справочника
  var editSel = [], selVer = 0, undoStack = [];   // режим правки: выбранные здания, счётчик перерисовки, история
  var lastYear = -1, lastBuilt = -1, lastStartZero = null, lastInput = performance.now(), pauseUntil = 0;
  var is3d = true;
  var CALM_MS = 20000, calm = false;      // через 20 секунд без касаний интерфейс уходит, остаётся город

  var colorMode = 'time';     // 'time' | 'epoch' | 'height'
  var colorVer = 0;
  var ATMOS = ['night', 'sunset', 'day'];
  var ATMO_VAL = { night: 0, sunset: 0.5, day: 1 };
  var atmo = 'night';
  var diffMode = false, diffA = T0, diffB = Y1;
  var activeCat = null, searchQuery = '';

  var VIEWS = {
    start: { longitude: 45.702, latitude: 43.3135, zoom: 12.7, pitch: 50, bearing: -14 },
    city: { longitude: 45.668, latitude: 43.312, zoom: 11.75, pitch: 32, bearing: 0 },
    center: { longitude: 45.6965, latitude: 43.3168, zoom: 14.6, pitch: 58, bearing: -24 }
  };
  var EPOCHS = [
    { y: 2000, t: T0, label: '2000 · Начало', view: VIEWS.start },
    { y: 2008, t: 2008, label: '2008 · Сердце Чечни', view: { longitude: 45.6940, latitude: 43.3179, zoom: 16.4, pitch: 58, bearing: 20 } },
    { y: 2011, t: 2011, label: '2011 · Грозный-Сити', view: { longitude: 45.6977, latitude: 43.3152, zoom: 16.2, pitch: 58, bearing: -35 } },
    { y: 2014, t: 2014, label: '2014 · Спорт и культура', view: { longitude: 45.6901, latitude: 43.3265, zoom: 15.6, pitch: 55, bearing: 28 } },
    { y: 2021, t: 2021, label: '2021 · Грозный Молл', view: { longitude: 45.6920, latitude: 43.3154, zoom: 16.1, pitch: 56, bearing: 18 } },
    { y: 2025, t: 2025, label: '2025 · Новый район', view: { longitude: 45.6695, latitude: 43.3297, zoom: 15.1, pitch: 56, bearing: -32 } }
  ];

  var LIMITS = { minZoom: 10.2, maxZoom: 19.5, maxPitch: 68, minPitch: 0 };
  var cur = Object.assign({}, VIEWS.start, LIMITS);
  (function () {
    var m = /[?&]view=([-\d.,]+)/.exec(location.search), y = /[?&]year=(\d{4})/.exec(location.search);
    var am = /[?&]atmo=(night|sunset|day)\b/.exec(location.search);
    if (m) {
      var a = m[1].split(',').map(Number);
      if (a.length >= 3 && a.every(isFinite)) cur = Object.assign(cur, { longitude: a[0], latitude: a[1], zoom: a[2], pitch: a[3] || 0, bearing: a[4] || 0 });
    }
    if (y) v = clamp(+y[1], T0, T1);
    if (am) atmo = am[1];
  })();
  function syncAtmoUI() {
    document.body.classList.toggle('atmo-sunset', atmo === 'sunset');
    document.body.classList.toggle('atmo-day', atmo === 'day');
    var seg = $('atmo-seg');
    if (seg) {
      Array.prototype.forEach.call(seg.children, function (b) {
        b.classList.toggle('on', b.dataset.atmo === atmo);
      });
    }
  }
  syncAtmoUI();

  var yearOf = function (t) { return clamp(Math.ceil(t - 1e-9), Y0, Y1); };
  var ease = function (x) { x = clamp(x, 0, 1); return 1 - Math.pow(1 - x, 3); };

  // ---------- карта ----------
  var LIGHTS = {
    night: new D.LightingEffect({
      ambient: new D.AmbientLight({ color: [255, 255, 255], intensity: 1.0 }),
      sun: new D.DirectionalLight({ color: [255, 244, 228], intensity: 1.7, direction: [-2, -3.5, -2.2] }),
      sky: new D.DirectionalLight({ color: [170, 195, 255], intensity: 0.55, direction: [3, 1.5, -1] })
    }),
    sunset: new D.LightingEffect({
      ambient: new D.AmbientLight({ color: [255, 224, 200], intensity: 0.95 }),
      sun: new D.DirectionalLight({ color: [255, 178, 96], intensity: 2.2, direction: [-3.4, -1.6, -1.0] }),
      sky: new D.DirectionalLight({ color: [145, 150, 230], intensity: 0.75, direction: [3.0, 1.8, -1.2] })
    }),
    day: new D.LightingEffect({
      ambient: new D.AmbientLight({ color: [232, 240, 250], intensity: 0.56 }),
      sun: new D.DirectionalLight({ color: [255, 246, 224], intensity: 1.18, direction: [-2.2, -3.2, -2.4] }),
      sky: new D.DirectionalLight({ color: [165, 200, 245], intensity: 0.32, direction: [2.8, 1.6, -1.2] })
    })
  };
  var MATERIAL = { ambient: 0.38, diffuse: 0.72, shininess: 10, specularColor: [30, 34, 44] };

  var deckgl = new D.DeckGL({
    container: 'map',
    map: false,
    views: new D.MapView({ repeat: false }),
    initialViewState: cur,
    controller: { dragRotate: true, touchRotate: true, inertia: 300, doubleClickZoom: true, keyboard: false },
    effects: [LIGHTS[atmo]],
    useDevicePixels: Math.min(window.devicePixelRatio || 1, 1.5),
    pickingRadius: 8,
    layers: [],
    getCursor: function (s) { return s.isDragging ? 'grabbing' : s.isHovering ? 'pointer' : 'grab'; },
    getTooltip: function (info) {
      var o = info.object;
      if (!o || !info.layer) return null;
      if (info.layer.id.indexOf('lm-') === 0) return { text: o.name + ' · ' + o.year };
      if (info.layer.id.indexOf('model-') === 0) return { text: o.lm };
      if (info.layer.id.charAt(0) === 'b') return { text: (o.n || o.t || 'Здание') + ' · ' + whenShort(o) };
      return null;
    },
    onClick: function (info, ev) {
      touch();
      var o = info.object;
      if (EDIT) {
        editClick(o && info.layer && info.layer.id.charAt(0) === 'b' ? o : null, !!(ev && ev.srcEvent && ev.srcEvent.shiftKey));
        return;
      }
      if (o && info.layer && info.layer.id.indexOf('lm-') === 0) { select(o, false); return; }
      if (o && info.layer && info.layer.id.indexOf('model-') === 0) {
        var ml = LM.filter(function (l) { return l.short === o.lm; })[0];
        if (ml) select(ml, false);
        return;
      }
      if (o && info.layer && info.layer.id.charAt(0) === 'b') { selected = null; syncListStates(); showBuilding(o); dirty = true; return; }
      selected = null; hideCard(); syncListStates(); dirty = true;
    },
    onViewStateChange: function (e) {
      cur = e.viewState;
      if (e.interactionState && (e.interactionState.isDragging || e.interactionState.isZooming || e.interactionState.isRotating)) touch();
      dirty = true;
    },
    onError: function (err, layer) {
      // если видеокарта не приняла шейдер фасадов — рисуем здания без окон, сохраняя рост и сравнение
      if (useFacade && layer && layer.id && layer.id.charAt(0) === 'b') { useFacade = facadeOk = false; layerCache = {}; dirty = true; return; }
      if (growOk && layer && layer.id && layer.id.charAt(0) === 'b') { growOk = false; layerCache = {}; dirty = true; return; }
      if (layer && layer.id && layer.id.indexOf('model-') === 0) {
        MODELS = MODELS.filter(function (m) { return m.id !== layer.id; });
        dirty = true;
        return;
      }
      if (window.console) console.error(err);
    },
    onLoad: function () {
      var el = $('loading');
      el.classList.add('done');
      setTimeout(function () { el.hidden = true; }, 900);
    }
  });

  function setAtmo(m) {
    if (!LIGHTS[m] || m === atmo) return;
    atmo = m;
    syncAtmoUI();
    colorVer++;
    lastHazeKey = '';
    qWin = { t0: 0, n: 0, sum: 0, slow: 0 };
    deckgl.setProps({ effects: [LIGHTS[atmo]] });
    dirty = true;
  }

  function flyTo(view, ms) {
    cur = Object.assign({}, cur, LIMITS, view, {
      transitionDuration: ms || 2200,
      transitionInterpolator: new D.FlyToInterpolator({ speed: 1.3 })
    });
    deckgl.setProps({ initialViewState: cur });
  }

  var GROUND = { depthTest: false };
  var poly = function (id, data, color, extra) {
    return new D.SolidPolygonLayer(Object.assign({ id: id, data: data, getPolygon: function (d) { return d; }, getFillColor: color,
      extruded: false, parameters: GROUND }, extra || {}));
  };
  var path = function (id, data, color, w, minPx, extra) {
    return new D.PathLayer(Object.assign({ id: id, data: data, getPath: function (d) { return d; }, getColor: color, getWidth: w,
      widthUnits: 'meters', widthMinPixels: minPx, capRounded: true, jointRounded: true, parameters: GROUND }, extra || {}));
  };

  // слои подложки по атмосфере — создаются по одному разу для каждого режима освещения и кэшируются
  var GROUND_PALETTES = {
    night: {
      city: [17, 25, 42], industrial: [21, 28, 44], green: [15, 37, 33], cemetery: [18, 33, 34],
      park: [19, 52, 40], sport: [22, 58, 46], rivers: [24, 62, 104], water: [20, 56, 96],
      districtLines: [120, 140, 180, 60], cityLines: [246, 196, 83, 120],
      rail: [70, 78, 98], r4: [29, 38, 57], r3: [36, 46, 68], r2: [48, 60, 86], r1: [60, 74, 104], r0: [78, 94, 128]
    },
    sunset: {
      city: [28, 24, 42], industrial: [34, 28, 44], green: [24, 40, 36], cemetery: [26, 36, 38],
      park: [28, 54, 42], sport: [32, 62, 48], rivers: [52, 68, 108], water: [42, 56, 92],
      districtLines: [185, 148, 152, 72], cityLines: [255, 186, 112, 150],
      rail: [92, 82, 102], r4: [42, 37, 56], r3: [50, 44, 66], r2: [68, 58, 82], r1: [86, 72, 98], r0: [108, 88, 116]
    },
    day: {
      city: [184, 190, 198], industrial: [168, 174, 184], green: [134, 174, 128], cemetery: [148, 172, 144],
      park: [108, 162, 108], sport: [102, 160, 120], rivers: [46, 118, 186], water: [56, 128, 196],
      districtLines: [72, 88, 114, 105], cityLines: [186, 116, 22, 190],
      rail: [96, 104, 118], r4: [148, 155, 168], r3: [134, 142, 156], r2: [126, 135, 150], r1: [226, 216, 196], r0: [244, 204, 128]
    }
  };
  var groundCache = {};
  function getGroundLayers(mode) {
    if (groundCache[mode]) return groundCache[mode];
    var p = GROUND_PALETTES[mode] || GROUND_PALETTES.night;
    groundCache[mode] = [
      poly('city', cityPolys, p.city),
      poly('a-industrial', areas.industrial || [], p.industrial),
      poly('a-green', areas.green || [], p.green),
      poly('a-cemetery', areas.cemetery || [], p.cemetery),
      poly('a-park', areas.park || [], p.park),
      poly('a-sport', areas.sport || [], p.sport),
      path('rivers', rivers, p.rivers, function (d) { return d.t === 'river' ? 26 : 8; }, 1, { getPath: function (d) { return d.p; } }),
      poly('a-water', areas.water || [], p.water),
      path('district-lines', districtLines, p.districtLines, 14, 1),
      path('city-line', cityLines, p.cityLines, 30, 1.5),
      path('rail', roadsByClass[5], p.rail, 4, 0.6),
      path('r4', roadsByClass[4], p.r4, 4.2, 0.45),
      path('r3', roadsByClass[3], p.r3, 6, 0.5),
      path('r2', roadsByClass[2], p.r2, 9, 0.9),
      path('r1', roadsByClass[1], p.r1, 12, 1.3),
      path('r0', roadsByClass[0], p.r0, 15, 1.8)
    ];
    return groundCache[mode];
  }

  // ---------- 3D-мосты через Сунжу ----------
  var bridgeDecks = [], bridgeParapets = [];
  (function () {
    var KX = 81000, KY = 110574;
    var majorRivers = rivers.filter(function (rv) { return rv.t === 'river'; });
    function segInt(a, b, c, d) {
      var dax = b[0] - a[0], day = b[1] - a[1], dcx = d[0] - c[0], dcy = d[1] - c[1];
      var det = dax * dcy - day * dcx;
      if (Math.abs(det) < 1e-14) return null;
      var t = ((c[0] - a[0]) * dcy - (c[1] - a[1]) * dcx) / det;
      var u = ((c[0] - a[0]) * day - (c[1] - a[1]) * dax) / det;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [a[0] + t * dax, a[1] + t * day];
      return null;
    }
    var hits = [];
    [0, 1].forEach(function (cls) {
      roadsByClass[cls].forEach(function (road) {
        for (var i = 0; i < road.length - 1; i++) {
          var a = road[i], b = road[i + 1];
          for (var r = 0; r < majorRivers.length; r++) {
            var rp = majorRivers[r].p;
            for (var j = 0; j < rp.length - 1; j++) {
              var pt = segInt(a, b, rp[j], rp[j + 1]);
              if (!pt) continue;
              var dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, L = Math.hypot(dx, dy) || 1;
              var rx = (rp[j + 1][0] - rp[j][0]) * KX, ry = (rp[j + 1][1] - rp[j][1]) * KY, rL = Math.hypot(rx, ry) || 1;
              var ux = dx / L, uy = dy / L;
              var sinA = Math.abs(ux * (ry / rL) - uy * (rx / rL));
              hits.push({ p: pt, ux: ux, uy: uy, cls: cls, sinA: Math.max(0.45, sinA) });
            }
          }
        }
      });
    });
    var clusters = [];
    hits.forEach(function (h) {
      var found = null;
      for (var i = 0; i < clusters.length; i++) {
        if (Math.hypot((clusters[i].cx - h.p[0]) * KX, (clusters[i].cy - h.p[1]) * KY) < 40) { found = clusters[i]; break; }
      }
      if (found) {
        found.sx += h.p[0]; found.sy += h.p[1]; found.n++;
        found.cx = found.sx / found.n; found.cy = found.sy / found.n;
        if (h.cls < found.cls) { found.cls = h.cls; found.ux = h.ux; found.uy = h.uy; }
        if (h.sinA < found.sinA) found.sinA = h.sinA;
      } else {
        clusters.push({ sx: h.p[0], sy: h.p[1], cx: h.p[0], cy: h.p[1], ux: h.ux, uy: h.uy, cls: h.cls, sinA: h.sinA, n: 1 });
      }
    });
    clusters.forEach(function (c) {
      var span = clamp((c.cls === 0 ? 54 : 46) / c.sinA, 46, 74);
      var halfL = span / 2;
      var w = c.cls === 0 ? 17 : 13.5;
      var nx = -c.uy, ny = c.ux;
      var pt3 = function (along, across, z) {
        return [c.cx + (c.ux * along + nx * across) / KX, c.cy + (c.uy * along + ny * across) / KY, z];
      };
      bridgeDecks.push({
        w: w,
        p: [pt3(-halfL, 0, 0.5), pt3(-halfL * 0.72, 0, 1.8), pt3(halfL * 0.72, 0, 1.8), pt3(halfL, 0, 0.5)]
      });
      [-1, 1].forEach(function (side) {
        var off = side * (w * 0.5 + 0.55);
        bridgeParapets.push({
          p: [pt3(-halfL * 0.92, off, 1.1), pt3(-halfL * 0.72, off, 2.5), pt3(halfL * 0.72, off, 2.5), pt3(halfL * 0.92, off, 1.1)]
        });
      });
    });
  })();
  var BRIDGE_PALETTES = {
    night: { deck: [70, 84, 114, 255], parapet: [255, 212, 134, 230], glow: [255, 200, 112, 85] },
    sunset: { deck: [92, 78, 104, 255], parapet: [255, 198, 120, 225], glow: [255, 178, 96, 60] },
    day: { deck: [240, 243, 248, 255], parapet: [122, 136, 158, 245], glow: null }
  };
  var bridgeCache = {};
  function getBridgeLayers(mode) {
    if (!bridgeDecks.length) return [];
    if (bridgeCache[mode]) return bridgeCache[mode];
    var bp = BRIDGE_PALETTES[mode] || BRIDGE_PALETTES.night;
    var arr = [
      new D.PathLayer({
        id: 'sunzha-bridges-deck', data: bridgeDecks, getPath: function (d) { return d.p; },
        getColor: bp.deck, getWidth: function (d) { return d.w; },
        widthUnits: 'meters', widthMinPixels: 3, capRounded: false, jointRounded: false
      }),
      new D.PathLayer({
        id: 'sunzha-bridges-parapet', data: bridgeParapets, getPath: function (d) { return d.p; },
        getColor: bp.parapet, getWidth: 1.1,
        widthUnits: 'meters', widthMinPixels: 1.4, capRounded: true, jointRounded: true
      })
    ];
    if (bp.glow) {
      arr.push(new D.PathLayer({
        id: 'sunzha-bridges-glow', data: bridgeParapets, getPath: function (d) { return d.p; },
        getColor: bp.glow, getWidth: 3.4,
        widthUnits: 'meters', widthMinPixels: 2.2, capRounded: true, jointRounded: true, parameters: ADD
      }));
    }
    bridgeCache[mode] = arr;
    return arr;
  }


  // ---------- оформление: фасады с окнами, огни, свечение ----------
  // index.html?simple отключает эффекты (для слабых компьютеров)
  var FX = !/[?&]simple\b/.test(location.search);
  var facadeOk = FX;           // сбрасывается, если видеокарта не приняла шейдер фасадов
  var growOk = true;
  var useFacade = FX;
  // Уровни качества: 0 — всё; 1 — без деревьев и огней машин; 2 — ещё без крыш и ореолов, обычная чёткость;
  // 3 — ещё без окон на фасадах. Карта сама меняет уровень по числу кадров в секунду; index.html?quality=N задаёт уровень вручную.
  var Q = { level: 0, trees: FX, traffic: FX, roofs: FX, glow: FX, fixed: false };
  function setQuality(lv) {
    Q.level = lv;
    Q.trees = FX && lv < 1; Q.traffic = FX && lv < 1; Q.roofs = FX && lv < 2; Q.glow = FX && lv < 2;
    useFacade = facadeOk && lv < 3;
    if (typeof deckgl !== 'undefined') deckgl.setProps({ useDevicePixels: lv >= 2 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5) });
    layerCache = {}; dirty = true;
  }
  var ADD = { blend: true, blendFunc: [770, 1], depthTest: false };          // сложение цветов: свет поверх картинки

  // Фасады рисуются прямо в шейдере зданий: стена делится на этажи (3,1 м) и оконные ячейки (~3,3 м),
  // часть окон «горит». Вдали, где окно меньше пикселя, рисунок плавно заменяется средним цветом.
  var FACADE_DECL = 'varying vec4 vFacade;\nvarying vec2 vFacade2;';
  var FACADE_VS = [
    'float fcH = props.elevations * elevationScale * gG;',
    'float fcPpm = project_size_to_pixel(1.0) * project_uFocalDistance / max(gl_Position.w, 0.0001);',
    '#ifdef IS_SIDE_VERTEX',
    '  vec2 fcD = (props.nextPositions.xy - props.positions.xy) + (props.nextPositions64Low.xy - props.positions64Low.xy);',
    '  float fcL = length(fcD * vec2(81000.0, 110574.0));',
    '  float fcCells = fcL < 2.6 ? 0.0 : max(1.0, floor(fcL / 3.3 + 0.5));',
    '  vFacade = vec4(vertexPositions.x * fcCells, fcH * vertexPositions.y, 1.0, fcH);',
    '  vFacade2 = vec2(fract(sin(dot(fract(props.positions.xy * 917.0), vec2(12.9898, 78.233))) * 43758.5453), fcPpm);',
    '#else',
    '  vFacade = vec4(props.positions.x * 81000.0, props.positions.y * 110574.0, 0.0, fcH);',
    '  vFacade2 = vec2(0.0, fcPpm);',
    '#endif'
  ].join('\n');
  var FACADE_FS = [
    'if (uFacade > 0.0) {',
    '  float dayK = clamp((uAtmo - 0.5) * 2.0, 0.0, 1.0);',
    '  float sunK = 1.0 - abs(uAtmo - 0.5) * 2.0;',
    '  if (vFacade.z > 0.5) {',
    '    float fl = vFacade.y / 3.1;',
    '    vec2 f = vec2(fract(vFacade.x), fract(fl));',
    '    vec2 id = vec2(floor(vFacade.x), floor(fl));',
    '    float inFloor = step(vFacade.y, vFacade.w - 1.4);',
    '    float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.28, f.y) * step(f.y, 0.78) * inFloor;',
    '    float rnd = fract(sin(dot(id + vFacade2.x * 57.0, vec2(12.9898, 78.233))) * 43758.5453);',
    '    float solid = step(0.9, color.a);',
    '    float litProb = vGLit * mix(1.0, 0.65, sunK) * (1.0 - dayK);',
    '    float lit = step(1.0 - litProb, rnd) * solid * (1.0 - dayK);',
    '    vec3 nightLamp = mix(vec3(1.0, 0.80, 0.48), vec3(0.78, 0.90, 1.0), step(0.86, fract(rnd * 7.31)));',
    '    vec3 sunsetLamp = mix(vec3(1.0, 0.74, 0.38), vec3(1.0, 0.86, 0.62), step(0.82, fract(rnd * 7.31)));',
    '    vec3 lamp = mix(nightLamp, sunsetLamp, sunK);',
    '    vec3 nightDark = color.rgb * 0.36 + vec3(0.015, 0.025, 0.05);',
    '    vec3 sunsetDark = mix(color.rgb * 0.40 + vec3(0.08, 0.04, 0.07), vec3(0.76, 0.42, 0.28), 0.28 + 0.22 * fract(rnd * 3.7));',
    '    vec3 dayGlass = mix(vec3(0.22, 0.34, 0.48), vec3(0.40, 0.54, 0.68), clamp(f.y * 0.65 + fract(rnd * 5.13) * 0.35, 0.0, 1.0));',
    '    vec3 unlitGlass = mix(mix(nightDark, sunsetDark, sunK), dayGlass, dayK);',
    '    vec3 glass = mix(unlitGlass, lamp, lit);',
    '    vec3 wallCol = color.rgb * mix(1.0, 0.94, dayK);',
    '    float band = step(0.93, f.y) * inFloor;',
    '    vec3 detailed = mix(wallCol * (1.0 - mix(0.16, 0.14, dayK) * band), glass, win);',
    '    vec3 farNight = mix(color.rgb * 0.4, vec3(1.0, 0.80, 0.48), vGLit * solid);',
    '    vec3 farSunset = mix(color.rgb * 0.55 + vec3(0.08, 0.04, 0.03), vec3(1.0, 0.72, 0.38), vGLit * 0.55 * solid);',
    '    vec3 farDay = mix(wallCol * 0.84, vec3(0.32, 0.44, 0.58), 0.36);',
    '    vec3 farGlass = mix(mix(farNight, farSunset, sunK), farDay, dayK);',
    '    vec3 far = mix(wallCol, farGlass, mix(0.24, 0.24, dayK));',
    '    float k = smoothstep(0.32, 0.95, vFacade2.y);',
    '    color.rgb = mix(color.rgb, mix(far, detailed, k), uFacade);',
    '  } else {',
    '    float rs = fract(sin((vRoofSeed * 137.0 + vFacade.w * 0.37) * 12.9898) * 43758.5453);',
    '    vec3 rMat = rs < 0.25 ? vec3(0.46, 0.50, 0.56) : rs < 0.50 ? vec3(0.56, 0.51, 0.45) : rs < 0.75 ? vec3(0.42, 0.46, 0.50) : vec3(0.54, 0.46, 0.42);',
    '    vec2 rg = fract(vFacade.xy * 0.14);',
    '    float rGrid = step(0.92, max(rg.x, rg.y)) * smoothstep(0.35, 1.0, vFacade2.y);',
    '    vec3 dayBase = color.rgb * 0.66;',
    '    vec3 dayTinted = mix(dayBase, rMat * (0.82 + 0.24 * color.rgb), 0.72 * uColorTint);',
    '    dayTinted *= (1.0 - 0.08 * rGrid);',
    '    vec3 nightRoof = color.rgb * mix(0.80, 0.72, 0.4 * uColorTint);',
    '    color.rgb = mix(color.rgb, mix(nightRoof, dayTinted, dayK), uFacade);',
    '  }',
    '}'
  ].join('\n');

  // Рост, вспышку и режим «Сравнение лет» считает видеокарта.
  // growth: x — год постройки (-1000 — до 2000 года, 1e6 — скрыто), y — сила вспышки, z — оттенок/яркость, w — 1 у новостроек.
  function growVS(vs) {
    var side = vs.indexOf('#define IS_SIDE_VERTEX') >= 0, attr = side ? 'instanceGrowth' : 'growth';
    var a = vs;
    a = a.replace('void calculatePosition(PolygonProps props) {', [
      'attribute vec4 ' + attr + ';',
      'uniform float uTime;',
      'uniform float uCull;',
      'uniform float uDiffMode;',
      'uniform float uDiffA;',
      'uniform float uDiffB;',
      'float gG;',
      'float gFlash;',
      'float gDiffNew;',
      'varying float vGLit;',
      'varying float vRoofSeed;',
      'void calculatePosition(PolygonProps props) {',
      '  vec4 gw = ' + attr + ';',
      '  vRoofSeed = gw.z;',
      '  gDiffNew = 0.0;',
      '  if (uDiffMode > 0.5) {',
      '    if (gw.x > uDiffB + 0.5) { gl_Position = vec4(0.0); return; }',
      '    gG = 1.0;',
      '    gFlash = 0.0;',
      '    if (gw.x > uDiffA + 0.5) { gDiffNew = 1.0; vGLit = 0.72; } else { vGLit = 0.08; }',
      '  } else {',
      '    float gx = clamp(uTime - gw.x + 1.0, 0.0, 1.0);',
      '    gG = 1.0 - (1.0 - gx) * (1.0 - gx) * (1.0 - gx);',            // как ease() в программе
      '    gFlash = clamp(1.0 - (uTime - gw.x) / 1.6, 0.0, 1.0);',        // свежепостроенное светится и «остывает»
      '    vGLit = mix(0.2, 0.3 + 0.5 * gFlash, gw.w);',
      '    if (gG < uCull) { gl_Position = vec4(0.0); return; }',          // ещё не построено — не рисуем
      '  }'
    ].join('\n'));
    a = a.replace('vec4 colors = isWireframe ? props.lineColors : props.fillColors;', [
      'vec4 colors = isWireframe ? props.lineColors : props.fillColors;',
      '  if (uDiffMode > 0.5) {',
      '    float sh = max(0.72, gw.z > 0.01 ? gw.z : 0.88);',
      '    colors.rgb = gDiffNew > 0.5 ? vec3(0.98, 0.75, 0.27) * sh : vec3(0.25, 0.29, 0.38) * (0.84 + 0.16 * sh);',
      '  } else {',
      '    colors.rgb = mix(colors.rgb, vec3(1.0, 0.745, 0.353) * gw.z, gFlash * gw.y);',
      '  }'
    ].join('\n'));
    a = a.replace('pos.z += props.elevations * vertexPositions.y * elevationScale;',
      'pos.z += props.elevations * vertexPositions.y * elevationScale * gG;');
    a = a.replace('  pos = props.positions;\n', '  pos = props.positions;\n  pos.z *= gG;\n');   // крыши: поднимаются вместе со стенами
    if (a === vs || a.indexOf('* gG;') < 0) throw new Error('шейдер зданий: не удалось встроить рост');
    return a;
  }
  class GrowLayer extends D.SolidPolygonLayer {
    initializeState() {
      super.initializeState();
      this.getAttributeManager().add({
        growth: { size: 4, accessor: 'getGrowth', defaultValue: [-1000, 0, 0.9, 0],
          shaderAttributes: { growth: { divisor: 0 }, instanceGrowth: { divisor: 1 } } }
      });
    }
    getShaders(type) {
      var sh = super.getShaders(type);
      sh.vs = growVS(sh.vs);
      return sh;
    }
    draw(opts) {
      opts.uniforms = Object.assign({}, opts.uniforms, {
        uTime: this.props.time,
        uCull: this.props.cull,
        uDiffMode: this.props.diffMode,
        uDiffA: this.props.diffA,
        uDiffB: this.props.diffB
      });
      super.draw(opts);
    }
  }
  GrowLayer.layerName = 'GrowLayer';
  GrowLayer.defaultProps = {
    time: { type: 'number', value: 1e5 },
    cull: { type: 'number', value: 0.001 },
    diffMode: { type: 'number', value: 0 },
    diffA: { type: 'number', value: 1999 },
    diffB: { type: 'number', value: 2026 },
    getGrowth: { type: 'accessor', value: [-1000, 0, 0.9, 0] }
  };

  class FacadeLayer extends GrowLayer {
    getShaders(type) {
      var sh = super.getShaders(type);
      sh.inject = Object.assign({}, sh.inject, {
        'vs:#decl': FACADE_DECL,
        'vs:#main-end': FACADE_VS,
        'fs:#decl': FACADE_DECL + '\nuniform float uFacade;\nuniform float uAtmo;\nuniform float uColorTint;\nvarying float vGLit;\nvarying float vRoofSeed;',
        'fs:DECKGL_FILTER_COLOR': FACADE_FS
      });
      return sh;
    }
    draw(opts) {
      opts.uniforms = Object.assign({}, opts.uniforms, { uFacade: this.props.facade, uAtmo: this.props.atmo, uColorTint: this.props.colorTint });
      super.draw(opts);
    }
  }
  FacadeLayer.layerName = 'FacadeLayer';
  FacadeLayer.defaultProps = { facade: { type: 'number', value: 1 }, atmo: { type: 'number', value: 0 }, colorTint: { type: 'number', value: 1 } };

  // потоки машин: по каждой крупной улице в обе стороны бегут огни (белые — навстречу, красные — вслед)
  var TRIP_P = 16, trips = [];
  (function () {
    var KX = 81000, KY = 110574;
    [0, 1, 2].forEach(function (cls) {
      var speed = cls === 0 ? 16 : cls === 1 ? 13 : 10;
      roadsByClass[cls].forEach(function (pathPts, idx) {
        var cumd = [0], L = 0, i, n = pathPts.length;
        for (i = 1; i < n; i++) { L += Math.hypot((pathPts[i][0] - pathPts[i - 1][0]) * KX, (pathPts[i][1] - pathPts[i - 1][1]) * KY); cumd.push(L); }
        var rnd = ((idx * 2654435761 + cls * 97) >>> 0) % 1000 / 1000;
        if (L < 80 || (cls === 2 && rnd > 0.6)) return;
        var dur = L / speed;
        for (var dir = 0; dir < 2; dir++) {
          var pts = [], off = (dir ? -1 : 1) * 3.2;          // своя полоса: 3,2 м вправо по ходу
          for (i = 0; i < n; i++) {
            var a = pathPts[Math.max(i - 1, 0)], b = pathPts[Math.min(i + 1, n - 1)];
            var dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, len = Math.hypot(dx, dy) || 1;
            pts.push([pathPts[i][0] + dy / len * off / KX, pathPts[i][1] - dx / len * off / KY, 1]);
          }
          var times = cumd.map(function (d) { return d / speed; });
          if (dir) { pts.reverse(); times = cumd.map(function (d) { return (L - d) / speed; }).reverse(); }
          var t0 = ((rnd * 7.13 + dir * 0.37) % 1) * TRIP_P;
          for (var k = -Math.ceil((dur + 3) / TRIP_P); k <= 0; k++) {
            trips.push({ p: pts, t: times.map(function (x) { return x + t0 + k * TRIP_P; }), d: dir });
          }
        }
      });
    });
  })();
  var trafficOn = function () { return Q.traffic && !EDIT && atmo !== 'day' && cur.zoom >= 12.3; };

  // мягкое пятно света для ореолов
  var GLOW = (function () {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.15, 'rgba(255,255,255,.42)');
    gr.addColorStop(0.5, 'rgba(255,255,255,.1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    return c.toDataURL();
  })();
  var GLOW_MAP = { g: { x: 0, y: 0, width: 128, height: 128, mask: true } };

  // ---------- объёмные модели главных символов (из js/models.js и модулей GZ_MODEL_PACKS) ----------
  var useModels = FX && typeof D.SimpleMeshLayer === 'function';
  var MKX = 81000, MKY = 110574;
  var MODELS = [], FLOOD = {};
  (function () {
    if (!useModels) return;
    var ctx = { byId: byId, MKX: MKX, MKY: MKY };
    var seenIds = {}, baseHeights = {};
    function mergePack(res) {
      if (!res) return;
      (res.models || []).forEach(function (md) {
        if (!md || !md.id || seenIds[md.id]) return;
        seenIds[md.id] = 1;
        MODELS.push(md);
      });
      if (res.baseHeights) {
        Object.keys(res.baseHeights).forEach(function (id) { baseHeights[id] = res.baseHeights[id]; });
      }
      if (res.flood) {
        Object.keys(res.flood).forEach(function (k) { FLOOD[k] = res.flood[k]; });
      }
    }
    if (typeof window.GZ_BUILD_MODELS === 'function') mergePack(window.GZ_BUILD_MODELS(ctx));
    (window.GZ_MODEL_PACKS || []).forEach(function (packFn) {
      if (typeof packFn !== 'function') return;
      try { mergePack(packFn(ctx)); } catch (err) { if (window.console) console.error(err); }
    });
    Object.keys(baseHeights).forEach(function (id) {
      (byId[id] || []).forEach(function (o) { o.h = baseHeights[id]; o.mdl = 1; });
    });
  })();

  // корпуса ЧГУ: светлый камень и фирменная голубая светящаяся кромка по крыше — университет узнаётся с любого ракурса
  var UNI_WALL = [214, 224, 238];
  var UNI = ALL.filter(function (o) { return o.u; }), uniCache = { k: '', d: [] };
  function uniBuilt() {
    var d = UNI.filter(function (o) {
      if (diffMode) return o.y <= diffB;
      return o.y < Y0 || ease(v - (o.y - 1)) > 0.97;
    });
    var k = d.map(function (o) { return o.id; }).join();
    if (k !== uniCache.k) uniCache = { k: k, d: d };
    return uniCache.d;
  }
  var SEL_COLOR = [255, 70, 200, 255];
  // Цвет стены здания без вспышки; вспышку по году постройки и сравнение лет добавляет видеокарта.
  var yearColors = {}, dayYearColors = {};
  function wallColor(d) {
    if (d.sel) return SEL_COLOR;
    var isDay = atmo === 'day', isSunset = atmo === 'sunset';
    if (colorMode === 'epoch') {
      if (d.s === 'k') return isDay ? [176, 185, 200, 175] : [214, 220, 235, 150];
      var ec = (isDay && d.y < Y0) ? [146, 154, 168] : epochColor(d.y);
      var eb = isDay ? [188, 194, 204] : isSunset ? [62, 56, 70] : [50, 56, 70];
      var ew = useFacade ? mix(eb, ec, isDay ? 0.86 : 0.8) : ec;
      var ek = (isDay ? 0.92 : 0.88) + d.j * (isDay ? 0.12 : 0.18);
      return [Math.min(255, ew[0] * ek), Math.min(255, ew[1] * ek), Math.min(255, ew[2] * ek), 255];
    }
    if (colorMode === 'height') {
      if (d.s === 'k') return isDay ? [176, 185, 200, 175] : [214, 220, 235, 150];
      var hc = heightColor(d.h);
      var hb = isDay ? [188, 194, 204] : isSunset ? [58, 54, 68] : [46, 54, 68];
      var hw = useFacade ? mix(hb, hc, isDay ? 0.88 : 0.82) : hc;
      var hk = (isDay ? 0.92 : 0.88) + d.j * (isDay ? 0.12 : 0.16);
      return [Math.min(255, hw[0] * hk), Math.min(255, hw[1] * hk), Math.min(255, hw[2] * hk), 255];
    }
    if (d.mdl) return isDay ? [210, 198, 178, 255] : isSunset ? [236, 218, 188, 255] : [226, 216, 192, 255];
    if (d.u) return isDay ? [126, 178, 216, 255] : isSunset ? [210, 218, 236, 255] : [UNI_WALL[0], UNI_WALL[1], UNI_WALL[2], 255];
    if (d.s === 'k') return isDay ? [144, 156, 174, 190] : [214, 220, 235, 150];
    if (d.y < Y0) {
      if (isDay) {
        var oldBase = mix([112, 120, 134], [148, 138, 128], d.j);
        var gd = 0.88 + ((d.j * 7.3) % 1) * 0.18;
        return [Math.min(255, oldBase[0] * gd), Math.min(255, oldBase[1] * gd), Math.min(255, oldBase[2] * gd), 255];
      }
      if (isSunset) { var gs = 0.88 + d.j * 0.26; return [Math.min(255, 118 * gs), Math.min(255, 110 * gs), Math.min(255, 124 * gs), 255]; }
      var g = 0.86 + d.j * 0.28; return [102 * g, 110 * g, 128 * g, 255];
    }
    if (isDay) {
      var dyc = dayYearColors[d.y] || (dayYearColors[d.y] = dayYearColor(d.y));
      var dAlt = d.j < 0.33 ? [184, 152, 126] : d.j < 0.66 ? [196, 174, 146] : [166, 174, 186];
      var dw = mix(dyc, dAlt, 0.34);
      var dk = 0.88 + ((d.j * 5.7) % 1) * 0.16;
      return [Math.min(255, dw[0] * dk), Math.min(255, dw[1] * dk), Math.min(255, dw[2] * dk), 255];
    }
    var yc = yearColors[d.y] || (yearColors[d.y] = yearColor(d.y));
    var wall = useFacade ? mix([60, 62, 72], yc, 0.74) : yc, k = (useFacade ? 0.86 : 0.92) + d.j * 0.14;
    if (isSunset) return [Math.min(255, wall[0] * k * 1.08), Math.min(255, wall[1] * k * 1.01), Math.min(255, wall[2] * k * 0.90), 255];
    return [Math.min(255, wall[0] * k), Math.min(255, wall[1] * k), Math.min(255, wall[2] * k), 255];
  }
  function wallGrowth(d) {
    var shade = (useFacade ? 0.86 : 0.92) + d.j * 0.14;
    if (d.y < Y0) return [-1000, 0, 0.86 + d.j * 0.22, 0];
    if (d.sel || d.mdl || d.s === 'k') return [d.y, 0, shade, 1];
    if (d.u) return [d.y, colorMode === 'time' ? 0.6 : 0.3, 1, 1];
    return [d.y, colorMode === 'time' ? 0.85 : 0.32, shade, 1];
  }

  // ---------- скатные крыши частных домов (ленивая сборка после первого кадра) ----------
  var useRoofs = FX;
  var roofReady = false, roofScheduled = false;
  var ROOF_COLORS = [[128, 66, 52], [150, 84, 60], [96, 70, 60], [70, 98, 82], [104, 110, 118], [74, 90, 112], [136, 120, 100]];
  var ROOF_COLORS_DAY = [[206, 86, 62], [220, 114, 68], [164, 86, 70], [64, 148, 98], [116, 126, 142], [70, 116, 168], [192, 148, 98]];
  var SUN = (function () { var x = 2, y = 3.5, l = Math.hypot(x, y); return [x / l, y / l]; })();
  function convexHull(pts) {
    pts = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    var lo = [], up = [], i;
    for (i = 0; i < pts.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], pts[i]) <= 0) lo.pop(); lo.push(pts[i]); }
    for (i = pts.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], pts[i]) <= 0) up.pop(); up.push(pts[i]); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function makeRoof(o) {
    var r = o.p[0], n = r.length - 1, c0 = o.c[0], c1 = o.c[1], loc = [], i, area = 0;
    if (n < 3) return null;
    for (i = 0; i < n; i++) loc.push([(r[i][0] - c0) * MKX, (r[i][1] - c1) * MKY]);
    for (i = 0; i < n; i++) { var a = loc[i], b = loc[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    area = Math.abs(area) / 2;
    if (area < 12 || area > 300) return null;
    var hull = convexHull(loc), best = null;
    for (i = 0; i < hull.length; i++) {
      var p = hull[i], q = hull[(i + 1) % hull.length], ex = q[0] - p[0], ey = q[1] - p[1], el = Math.hypot(ex, ey);
      if (el < 0.01) continue;
      var ux = ex / el, uy = ey / el, mnu = 1e9, mxu = -1e9, mnv = 1e9, mxv = -1e9;
      hull.forEach(function (h) {
        var pu = h[0] * ux + h[1] * uy, pv = -h[0] * uy + h[1] * ux;
        if (pu < mnu) mnu = pu; if (pu > mxu) mxu = pu; if (pv < mnv) mnv = pv; if (pv > mxv) mxv = pv;
      });
      var ra = (mxu - mnu) * (mxv - mnv);
      if (!best || ra < best.a) best = { a: ra, ux: ux, uy: uy, mnu: mnu, mxu: mxu, mnv: mnv, mxv: mxv };
    }
    if (!best) return null;
    var faces = [], toLL = function (x, y, z) { return [c0 + x / MKX, c1 + y / MKY, z]; };
    var face = function (pts, nx, ny) {
      var l = Math.hypot(nx, ny) || 1, sh = 0.74 + 0.3 * ((nx / l) * SUN[0] + (ny / l) * SUN[1]);
      faces.push({ p: pts, sh: sh, o: o });
    };
    if (area / best.a > 0.8) {
      var L = best.mxu - best.mnu, W = best.mxv - best.mnv, swap = W > L;
      var ux2 = swap ? -best.uy : best.ux, uy2 = swap ? best.ux : best.uy;
      var cu = (best.mnu + best.mxu) / 2, cv = (best.mnv + best.mxv) / 2;
      var cx = cu * best.ux - cv * best.uy, cy = cu * best.uy + cv * best.ux;
      if (swap) { var t = L; L = W; W = t; }
      L += 0.7; W += 0.7;
      var vx = -uy2, vy = ux2, rh = Math.min(3.4, Math.max(1.2, W * 0.27)), rl = (L - W) / 2;
      var P = function (su, sv, z) { return toLL(cx + ux2 * su + vx * sv, cy + uy2 * su + vy * sv, z); };
      var A0 = P(-L / 2, -W / 2, 0), B0 = P(L / 2, -W / 2, 0), C0 = P(L / 2, W / 2, 0), D0 = P(-L / 2, W / 2, 0);
      var R1 = P(-rl, 0, rh), R2 = P(rl, 0, rh);
      face([A0, B0, R2, R1], -vx, -vy);
      face([C0, D0, R1, R2], vx, vy);
      face([B0, C0, R2], ux2, uy2);
      face([D0, A0, R1], -ux2, -uy2);
    } else {
      var rh2 = Math.min(2.6, Math.max(1.0, Math.sqrt(area) * 0.2)), top = toLL(0, 0, rh2);
      for (i = 0; i < n; i++) {
        var a2 = loc[i], b2 = loc[(i + 1) % n], mx = (a2[0] + b2[0]) / 2, my = (a2[1] + b2[1]) / 2;
        face([toLL(a2[0], a2[1], 0), toLL(b2[0], b2[1], 0), top], mx, my);
      }
    }
    return { faces: faces, col: ROOF_COLORS[Math.floor(o.j * 997) % ROOF_COLORS.length] };
  }
  var roofGeo = null;
  function roofGeom() {
    if (roofGeo) return roofGeo;
    var pos = [], starts = [], own = [], sh = [], ci = [], nv = 0;
    ALL.forEach(function (o) {
      if (o.u || o.mdl || o.h > 8.5) return;
      var r = makeRoof(o);
      if (!r) return;
      var cidx = ROOF_COLORS.indexOf(r.col);
      r.faces.forEach(function (f) {
        starts.push(nv);
        f.p.concat([f.p[0]]).forEach(function (q) { pos.push(q[0], q[1], o.h + q[2]); nv++; });
        own.push(o); sh.push(f.sh); ci.push(cidx);
      });
    });
    return (roofGeo = { n: starts.length, nv: nv, starts: new Uint32Array(starts), pos: new Float64Array(pos), own: own,
      sh: new Float32Array(sh), ci: new Uint8Array(ci), key: '' });
  }
  function roofData() {
    var c = roofGeom(), key = selVer + '|' + groupVer + '|' + colorVer + '|' + atmo;
    if (c.key === key) return c.data;
    var col = new Uint8Array(c.nv * 4), gr = new Float32Array(c.nv * 4);
    var isDay = atmo === 'day', isSunset = atmo === 'sunset';
    for (var f = 0; f < c.n; f++) {
      var o = c.own[f], s1 = f + 1 < c.n ? c.starts[f + 1] : c.nv, old = o.y < Y0;
      var kk = c.sh[f] * (isDay ? (old ? 0.96 : 1.08) : (old ? 0.82 : 0.95));
      var rc = o.sel ? SEL_COLOR : colorMode === 'epoch' ? epochColor(o.y) : colorMode === 'height' ? heightColor(o.h) : (isDay ? ROOF_COLORS_DAY : ROOF_COLORS)[c.ci[f]];
      var r = o.sel ? rc[0] : Math.min(255, rc[0] * kk * (isSunset ? 1.08 : 1));
      var g = o.sel ? rc[1] : Math.min(255, rc[1] * kk);
      var b = o.sel ? rc[2] : Math.min(255, rc[2] * kk * (isSunset ? 0.92 : 1));
      var y = o.s === 'k' ? 1e6 : old ? -1000 : o.y, fl = o.sel ? 0 : (colorMode === 'time' ? 0.8 : 0.3);
      for (var i = c.starts[f]; i < s1; i++) {
        col[i * 4] = r; col[i * 4 + 1] = g; col[i * 4 + 2] = b; col[i * 4 + 3] = 255;
        gr[i * 4] = y; gr[i * 4 + 1] = fl; gr[i * 4 + 2] = kk; gr[i * 4 + 3] = 0;
      }
    }
    c.key = key;
    c.data = { length: c.n, startIndices: c.starts, attributes: { getPolygon: { value: c.pos, size: 3 },
      getFillColor: { value: col, size: 4, normalized: true }, getGrowth: { value: gr, size: 4 } } };
    return c.data;
  }

  // ---------- деревья ----------
  var TREES = [];
  (function () {
    var T = window.GZ_TREES;
    if (!FX || !T || !T.xy) return;
    var x = 0, y = 0, xy = T.xy, k = T.k;
    for (var i = 0, n = 0; i < xy.length; i += 2, n++) {
      x += xy[i]; y += xy[i + 1];
      var kind = +k.charAt(n) || 0, h = ((((x * 2654435761) ^ (y * 40503)) >>> 0) % 1000) / 1000;
      TREES.push({ p: [T.origin[0] + x / T.scale, T.origin[1] + y / T.scale], con: kind & 1, sz: kind >> 1, j: h });
    }
  })();
  var MB = window.GZ_MeshBuilder;
  function treeMesh(conifer) {
    if (!MB) return null;
    var m = new MB(0), BARK = [0.36, 0.28, 0.22], LEAF = [1, 1, 1];
    m.frustum(0, 0, 0, conifer ? 1.6 : 2.2, 0.22, 0.16, 5, BARK);
    if (conifer) {
      m.frustum(0, 0, 1.4, 4.6, 1.7, 0.5, 7, LEAF);
      m.frustum(0, 0, 3.6, 7.2, 1.25, 0, 7, LEAF);
    } else {
      m.frustum(0, 0, 1.5, 2.0, 1.1, 2.1, 8, LEAF);
      m.dome(0, 0, 2.0, 2.1, 3.4, LEAF, 8, 4);
    }
    return m.mesh();
  }
  var TREE_MESH = (TREES.length && MB) ? [treeMesh(0), treeMesh(1)] : null;
  var TREES_BY = [TREES.filter(function (t) { return !t.con; }), TREES.filter(function (t) { return t.con; })];
  var TREE_SIZE = [1.1, 1.5, 1.95];
  var TREE_MATERIAL = { ambient: 0.55, diffuse: 0.7, shininess: 4, specularColor: [10, 10, 10] };
  var treesShown = false;
  function treeLayers() {
    treesShown = cur.zoom >= (treesShown ? 13.2 : 13.6);
    if (!TREE_MESH || EDIT || !Q.trees || !treesShown) return [];
    var mode = atmo;
    return [0, 1].map(function (con) {
      return new D.SimpleMeshLayer({
        id: 'trees-' + con, data: TREES_BY[con], mesh: TREE_MESH[con],
        getPosition: function (d) { return [d.p[0], d.p[1], 0]; },
        getScale: function (d) { var s = TREE_SIZE[d.sz] * (0.85 + d.j * 0.3); return [s, s, s * (0.9 + d.j * 0.25)]; },
        getOrientation: function (d) { return [0, d.j * 360, 0]; },
        getColor: function (d) {
          if (mode === 'day') {
            return con ? [54 + d.j * 22, 118 + d.j * 26, 72 + d.j * 16] : [76 + d.j * 38, 148 + d.j * 34, 68 + d.j * 20];
          }
          if (mode === 'sunset') {
            return con ? [46 + d.j * 16, 76 + d.j * 18, 48 + d.j * 10] : [68 + d.j * 32, 96 + d.j * 28, 44 + d.j * 12];
          }
          return con ? [34 + d.j * 14, 66 + d.j * 18, 52 + d.j * 10] : [46 + d.j * 30, 84 + d.j * 30, 50 + d.j * 12];
        },
        updateTriggers: { getColor: mode },
        material: TREE_MATERIAL
      });
    });
  }

  var layerCache = {}, frameNo = 0;
  function keep(id, key, make) {
    var c = layerCache[id];
    if (c && c.key === key) { c.f = frameNo; return c.layer; }
    var l = make();
    layerCache[id] = { key: key, layer: l, f: frameNo };
    return l;
  }
  function sweepCache() {
    Object.keys(layerCache).forEach(function (id) { if (layerCache[id].f !== frameNo) delete layerCache[id]; });
  }
  var labelCache = { key: '', labeled: [], ids: '' };
  var r400 = function (x) { return Math.round(x * 400) / 400; };
  var beamsCache = {};
  function beamsOf(yr) { return beamsCache[yr] || (beamsCache[yr] = LM.filter(function (l) { return l.year === yr; })); }

  var LABEL_STYLES = {
    night: {
      street: [158, 172, 200, 215], district: [200, 212, 235, 190], place: [150, 164, 192, 200],
      outline: [10, 15, 26, 255], dotStroke: [10, 15, 26, 255]
    },
    sunset: {
      street: [212, 196, 216, 220], district: [236, 216, 224, 205], place: [196, 182, 206, 210],
      outline: [22, 16, 32, 255], dotStroke: [18, 14, 28, 255]
    },
    day: {
      street: [30, 44, 68, 225], district: [24, 38, 62, 220], place: [30, 44, 68, 225],
      outline: [245, 248, 252, 235], dotStroke: [255, 255, 255, 235]
    }
  };

  function layers() {
    frameNo++;
    var z = cur.zoom, yr = yearOf(v), effYr = diffMode ? diffB : yr, out = getGroundLayers(atmo).slice();
    var BLayer = useFacade ? FacadeLayer : (growOk ? GrowLayer : D.SolidPolygonLayer);
    var BSUF = useFacade ? '' : (growOk ? '-g' : '-p');
    var frac = clamp(v - (yr - 1), 0, 1), pulse = diffMode ? 0 : Math.pow(Math.sin(Math.PI * frac), 0.7);
    var diffProps = { time: v, diffMode: diffMode ? 1 : 0, diffA: diffA, diffB: diffB };
    var bldgProps = useFacade ? Object.assign({ atmo: ATMO_VAL[atmo], colorTint: (colorMode === 'time' && !diffMode) ? 1 : 0.25 }, diffProps) : diffProps;
    var ls = LABEL_STYLES[atmo] || LABEL_STYLES.night;
    var glowScale = atmo === 'night' ? 1 : atmo === 'sunset' ? 0.65 : 0;

    if (z >= 12.2) {
      getBridgeLayers(atmo).forEach(function (bl) { out.push(bl); });
    }

    out.push(keep('streets', (z >= 13.4) + '|' + atmo, function () { return new D.TextLayer({
      id: 'streets', data: R.labels, visible: z >= 13.4,
      getPosition: function (d) { return [d[1], d[2]]; }, getText: function (d) { return d[0]; }, getAngle: function (d) { return d[3]; },
      billboard: false, sizeUnits: 'meters', getSize: function (d) { return d[4] === 0 ? 38 : 30; }, sizeMaxPixels: 20, sizeMinPixels: 0,
      getColor: ls.street, fontFamily: FONT, fontWeight: 500, characterSet: 'auto',
      fontSettings: { sdf: true, fontSize: 48, buffer: 6 }, outlineWidth: 3, outlineColor: ls.outline, parameters: GROUND
    }); }));

    if (trafficOn()) {
      out.push(new D.TripsLayer({
        id: 'traffic', data: trips, getPath: function (d) { return d.p; }, getTimestamps: function (d) { return d.t; },
        getColor: function (d) { return d.d ? [255, 78, 56] : [255, 240, 205]; },
        opacity: (0.3 + 0.7 * (effYr - Y0) / (Y1 - Y0)) * (atmo === 'sunset' ? 0.72 : 1),
        widthUnits: 'meters', getWidth: 3.2, widthMinPixels: 1.6, capRounded: true, jointRounded: true,
        trailLength: 2.4, fadeTrail: true, currentTime: (performance.now() / 1000) % TRIP_P, parameters: ADD
      }));
    }

    // здания и крыши — по одному слою на весь город; рост, вспышку и сравнение считает видеокарта
    out.push(keep('buildings', [BSUF, selVer, groupVer, colorVer].join(), function () { return new BLayer({
      id: 'buildings' + BSUF, facade: 1, atmo: ATMO_VAL[atmo], data: ALL, getPolygon: function (d) { return d.p; }, extruded: true,
      getElevation: function (d) { return d.h; }, getFillColor: wallColor, getGrowth: wallGrowth,
      updateTriggers: { getFillColor: [selVer, groupVer, colorVer], getGrowth: [selVer, groupVer, colorVer] },
      material: MATERIAL, pickable: true, autoHighlight: true, highlightColor: [255, 255, 255, 80]
    }); }).clone(bldgProps));

    var roofVis = z >= 11.9 && Q.roofs;
    if (useRoofs && (roofReady || roofVis)) {
      if (!roofReady) {
        if (!roofScheduled) {
          roofScheduled = true;
          setTimeout(function () { roofGeom(); roofReady = true; dirty = true; }, 120);
        }
      } else {
        out.push(keep('roofs', [selVer, groupVer, colorVer, roofVis, atmo].join(), function () { return new GrowLayer({
          id: 'roofs', data: roofData(), _normalize: false, extruded: false, material: false, cull: 0.02, visible: roofVis
        }); }).clone(diffProps));
      }
    }

    var tl = treeLayers();
    tl.forEach(function (l) { out.push(keep(l.id, atmo, function () { return l; })); });
    if (FX && !EDIT) {
      var ub = uniBuilt();
      if (glowScale > 0) {
        out.push(keep('uni-halo', uniCache.k + '|' + atmo, function () { return new D.PathLayer({
          id: 'uni-halo', data: ub, getPath: function (d) { return d.p[0]; }, getColor: [CHGU[0], CHGU[1], CHGU[2], Math.round(70 * glowScale)],
          getWidth: 14, widthUnits: 'meters', widthMinPixels: 3, jointRounded: true, parameters: ADD
        }); }));
      }
      out.push(keep('uni-edge', uniCache.k + '|' + atmo, function () { return new D.PathLayer({
        id: 'uni-edge', data: ub.filter(function (d) { return !d.mdl; }), getPath: function (d) { return d.p[0].map(function (q) { return [q[0], q[1], d.h + 0.4]; }); },
        getColor: atmo === 'day' ? [14, 116, 184, 225] : [CHGU[0], CHGU[1], CHGU[2], 255], getWidth: 1.3, widthUnits: 'meters', widthMinPixels: 1.6,
        jointRounded: true, capRounded: true, parameters: atmo === 'day' ? {} : { blend: true, blendFunc: [770, 1] }
      }); }));
    }

    MODELS.forEach(function (md) {
      var o = byId[md.bid] && byId[md.bid][0];
      if (!o) return;
      var my = md.year || o.y;
      var mg = diffMode ? (my <= diffB ? 1 : 0) : (my < Y0 ? 1 : r400(ease(v - (my - 1))));
      if (mg <= 0.001) return;
      if (md.ghost) {
        if (EDIT || !FX) return;
        out.push(keep(md.id, mg + '|' + atmo, function () { return new D.SimpleMeshLayer({
          id: md.id, data: [md], mesh: md.mesh, getPosition: function (d) { return [d.origin[0], d.origin[1], 0]; },
          getColor: atmo === 'day' ? [56, 116, 190] : [140, 190, 255], getScale: [1, 1, mg],
          opacity: atmo === 'day' ? 0.14 : atmo === 'sunset' ? 0.022 : 0.028, material: false,
          parameters: atmo === 'day' ? { depthMask: false } : { blend: true, blendFunc: [770, 1], depthMask: false }, updateTriggers: { getScale: mg }
        }); }));
        return;
      }
      out.push(keep(md.id, mg, function () { return new D.SimpleMeshLayer({
        id: md.id, data: [md], mesh: md.mesh, getPosition: function (d) { return [d.origin[0], d.origin[1], 0]; },
        getColor: [255, 255, 255], _useMeshColors: true, getScale: [1, 1, mg], material: md.material,
        pickable: true, updateTriggers: { getScale: mg }
      }); }));
    });

    // подписи районов и посёлков
    out.push(keep('districts', (z < 12.6) + '|' + atmo, function () { return new D.TextLayer({
      id: 'districts', data: districts, visible: z < 12.6,
      getPosition: function (d) { return d.c; }, getText: function (d) { return d.name.toUpperCase() + '\nРАЙОН'; },
      getSize: 13, getColor: ls.district, fontFamily: FONT, fontWeight: 600, characterSet: 'auto', lineHeight: 1.15,
      fontSettings: { sdf: true, fontSize: 48, buffer: 6 }, outlineWidth: 3, outlineColor: ls.outline, parameters: GROUND
    }); }));
    out.push(keep('places', (z >= 11.6 && z < 14.8) + '|' + atmo, function () { return new D.TextLayer({
      id: 'places', data: BD.places, visible: z >= 11.6 && z < 14.8,
      getPosition: function (d) { return d.c; }, getText: function (d) { return d.name; },
      getSize: 12.5, getColor: ls.place, fontFamily: FONT, fontWeight: 500, characterSet: 'auto',
      fontSettings: { sdf: true, fontSize: 48, buffer: 6 }, outlineWidth: 3, outlineColor: ls.outline, parameters: GROUND
    }); }));

    // знаковые объекты
    var shown = LM.filter(function (l) { return l.year <= effYr; });
    var selI = selected ? selected.i : -1;
    var prio = function (l) { return l.i === selI ? 0 : l.year === effYr ? 1 : MAJOR[l.short] ? 2 : 3; };
    var near = z >= 14.2, newCount = 0, shotLm = tour && SHOTS[tour.i] ? SHOTS[tour.i].short : null;
    var cand = shown.filter(function (l) {
      if (tour) return l.short === shotLm;
      if (prio(l) === 0) return true;
      if (calm) return MAJOR[l.short] || l.year === effYr;
      if (activeCat) return l.cat === activeCat;
      if (near) return true;
      if (MAJOR[l.short]) return z >= 11.4;
      return l.year === effYr && newCount++ < 3;
    }).sort(function (a, b) { return prio(a) - prio(b) || b.year - a.year; });
    var el = $('map'), W = el.clientWidth, Hh = el.clientHeight;
    var panelH = $('panel') ? $('panel').offsetHeight : 0;
    var panelOpen = document.body.classList.contains('panel-open') ? 1 : 0;
    var diffHidden = $('diff-bar') ? $('diff-bar').hidden : true;
    var lkey = [cur.longitude.toFixed(6), cur.latitude.toFixed(6), z.toFixed(3), (cur.pitch || 0).toFixed(1), (cur.bearing || 0).toFixed(1),
      W, Hh, effYr, selI, calm, tour ? tour.i : -1, $('card').hidden, cand.length, panelH, panelOpen, activeCat || '', diffMode ? 1 : 0, diffHidden].join();
    var labeled = labelCache.labeled;
    if (lkey !== labelCache.key) {
      var vp = new D.WebMercatorViewport({ width: W, height: Hh, longitude: cur.longitude,
        latitude: cur.latitude, zoom: cur.zoom, pitch: cur.pitch, bearing: cur.bearing });
      var boxes = [];
      labeled = [];
      if (!calm) ['panel', 'tools', 'timeline', 'title', 'card', 'diff-bar', 'edit'].forEach(function (id) {
        var e = $(id);
        if (!e || e.hidden) return;
        if (id === 'panel' && window.innerWidth <= 760 && !panelOpen) return;
        var r = e.getBoundingClientRect();
        if (r.width && r.height) boxes.push([r.left - 6, r.top - 6, r.right + 6, r.bottom + 6]);
      });
      else boxes.push([0, 0, W * 0.42, Hh * 0.2]);
      cand.forEach(function (l) {
        var p = vp.project([l.c[0], l.c[1], l.h + 3]), big = l.i === selI || l.year === effYr || !!tour;
        var w = l.short.length * (big ? 9.6 : 8.2) + 24, hh = big ? 32 : 28;
        var bx = [p[0] - w / 2, p[1] - 22 - hh / 2, p[0] + w / 2, p[1] - 22 + hh / 2];
        if (bx[0] < 8 || bx[1] < 8 || bx[2] > W - 8 || bx[3] > Hh - 8) return;
        for (var i = 0; i < boxes.length; i++) {
          var q = boxes[i];
          if (bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1]) return;
        }
        boxes.push(bx); labeled.push(l);
      });
      labelCache = { key: lkey, labeled: labeled, ids: labeled.map(function (l) { return l.i; }).join() };
    }

    // Разгрузка точек знаковых объектов на общем виде: при z < 14.0 без активного фильтра показываем только главные, новинки года и выбранный
    var dotData;
    if (calm || tour) dotData = labeled;
    else if (activeCat) dotData = shown.filter(function (l) { return l.cat === activeCat || l.i === selI; });
    else if (z >= 14.0) dotData = shown;
    else dotData = shown.filter(function (l) { return MAJOR[l.short] || l.year === effYr || l.i === selI; });
    var dotKey = dotData.map(function (l) { return l.i; }).join();

    if (Q.glow && !EDIT && glowScale > 0) {
      if (pulse > 0.02 && z >= 12 && byYear[yr]) {
        out.push(new D.IconLayer({
          id: 'glow-new', data: byYear[yr], iconAtlas: GLOW, iconMapping: GLOW_MAP, getIcon: function () { return 'g'; },
          getPosition: function (d) { return [d.c[0], d.c[1], d.h * frac + 2]; }, sizeUnits: 'meters',
          getSize: function (d) { return 34 + Math.sqrt(d.h) * 16; }, getColor: [255, 224, 160, 255], opacity: 0.55 * pulse * glowScale,
          billboard: true, parameters: ADD, updateTriggers: { getPosition: Math.round(frac * 20) }
        }));
      }
      out.push(keep('flood', effYr + '|' + atmo, function () { return new D.IconLayer({
        id: 'flood', data: shown.filter(function (l) { return FLOOD[l.short]; }), iconAtlas: GLOW, iconMapping: GLOW_MAP, getIcon: function () { return 'g'; },
        getPosition: function (d) { return [d.c[0], d.c[1], 4]; }, sizeUnits: 'meters', sizeMinPixels: 40,
        getSize: function (d) { return FLOOD[d.short]; }, getColor: [255, 232, 196, Math.round(70 * glowScale)], billboard: false, parameters: ADD
      }); }));
      out.push(keep('glow-lm', [dotKey, effYr, atmo].join('|'), function () { return new D.IconLayer({
        id: 'glow-lm', data: dotData, iconAtlas: GLOW, iconMapping: GLOW_MAP, getIcon: function () { return 'g'; },
        getPosition: function (d) { return [d.c[0], d.c[1], d.h + 6]; }, sizeUnits: 'meters', sizeMinPixels: 26,
        getSize: function (d) { return d.year === effYr ? 250 : 160; },
        getColor: function (d) { var c = (CATS[d.cat] || CATS.other)[1]; return [c[0], c[1], c[2], Math.round((d.year === effYr ? 105 : 55) * glowScale)]; },
        billboard: true, parameters: ADD, updateTriggers: { getSize: effYr, getColor: [effYr, atmo] }
      }); }));
      if (pulse > 0.02 && z <= 16.4) {
        out.push(new D.ColumnLayer({
          id: 'beams', data: beamsOf(yr), getPosition: function (d) { return [d.c[0], d.c[1], 0]; },
          diskResolution: 10, radius: 3.2, extruded: true, getElevation: 620, elevationScale: 0.35 + 0.65 * frac,
          getFillColor: [255, 214, 150, Math.round(90 * glowScale)], opacity: 0.8 * pulse * glowScale, material: false,
          parameters: { blend: true, blendFunc: [770, 1], depthMask: false }
        }));
      }
    }
    out.push(keep('lm-dots', [dotKey, selI, effYr, atmo].join('|'), function () { return new D.ScatterplotLayer({
      id: 'lm-dots', data: dotData, getPosition: function (d) { return [d.c[0], d.c[1], d.h + 3]; },
      radiusUnits: 'pixels', getRadius: function (d) { return d.i === selI ? 10 : d.year === effYr ? 8 : 5.5; },
      getFillColor: function (d) { return (CATS[d.cat] || CATS.other)[1]; }, stroked: true, getLineColor: ls.dotStroke,
      lineWidthUnits: 'pixels', getLineWidth: 2, billboard: true, pickable: true, parameters: GROUND,
      updateTriggers: { getRadius: [selI, effYr] }
    }); }));
    out.push(keep('lm-labels', [labelCache.ids, selI, effYr, !!tour].join('|'), function () { return new D.TextLayer({
      id: 'lm-labels', data: labeled, getPosition: function (d) { return [d.c[0], d.c[1], d.h + 3]; },
      getText: function (d) { return d.short; }, getPixelOffset: [0, -22], getSize: function (d) { return tour ? 17 : d.i === selI || d.year === effYr ? 15 : 13; },
      getColor: function (d) { return (CATS[d.cat] || CATS.other)[1]; }, fontFamily: FONT, fontWeight: 600, characterSet: 'auto',
      background: true, getBackgroundColor: [10, 15, 26, 225], backgroundPadding: [7, 4],
      getBorderColor: [160, 180, 220, 70], getBorderWidth: 1, pickable: true, parameters: GROUND,
      updateTriggers: { getSize: [selI, effYr, !!tour] }
    }); }));
    sweepCache();
    return out;
  }

  // ---------- карточки ----------
  function polyAreaM2(ring) {
    if (!ring || ring.length < 3) return 0;
    var a = 0, c0 = ring[0][0], c1 = ring[0][1];
    for (var i = 0; i < ring.length - 1; i++) {
      var x1 = (ring[i][0] - c0) * MKX, y1 = (ring[i][1] - c1) * MKY;
      var x2 = (ring[i + 1][0] - c0) * MKX, y2 = (ring[i + 1][1] - c1) * MKY;
      a += x1 * y2 - x2 * y1;
    }
    return Math.round(Math.abs(a) / 2);
  }
  function whenShort(o) {
    if (o.e && o.s !== 'k') return o.y ? String(o.y) : 'до 2000 года';
    if (o.s === 'k') return 'строится';
    if (o.s === 'm' || !o.y) return 'до 2000 года';
    if (o.s === 's') return o.y <= 1985 ? 'до 1985 года' : '≈ ' + o.y;
    if (o.s === 'n' || o.s === 'g') return '≈ ' + o.y;
    return String(o.y);
  }
  function showCard(html) { var c = $('card'); c.innerHTML = '<button class="x" aria-label="Закрыть">×</button>' + html; c.hidden = false; }
  function hideCard() { $('card').hidden = true; }
  $('card').addEventListener('click', function (e) {
    if (e.target.classList.contains('x')) { selected = null; hideCard(); syncListStates(); dirty = true; return; }
    var jmp = e.target.closest('[data-jump-year]');
    if (jmp) {
      touch();
      if (diffMode) setDiffMode(false);
      animateTo(+jmp.dataset.jumpYear, 1100);
      return;
    }
    var nav = e.target.closest('[data-lm-idx]');
    if (nav) {
      touch();
      var idx = +nav.dataset.lmIdx;
      if (LM[idx]) select(LM[idx], true);
    }
  });

  function showBuilding(o) {
    var when, badge;
    if (o.e && o.s !== 'k') { when = o.y ? 'Год постройки: <b>' + esc(o.y) + '</b>' : 'Построено <b>до 2000 года</b>'; badge = 'уточнено сотрудниками музея'; }
    else if (o.s === 'k') { when = '<b>Строится</b>'; badge = 'данные OpenStreetMap'; }
    else if (o.s === 'c') { when = 'Год открытия: <b>' + esc(o.y) + '</b>'; badge = 'точная дата'; }
    else if (o.s === 'o') { when = 'Год постройки: <b>' + esc(o.y) + '</b>'; badge = 'данные OpenStreetMap'; }
    else if (o.s === 'r') { when = 'Введено в эксплуатацию: <b>' + esc(o.y) + '</b>'; badge = 'кадастр Росреестра'; }
    else if (o.s === 's') {
      when = o.y <= 1985 ? 'Территория застроена <b>не позднее 1985 года</b>' : 'Территория застроена <b>около ' + esc(o.y) + ' года</b>';
      badge = 'оценка по спутниковым снимкам';
    } else if (o.s === 'n') { when = 'Построено <b>около ' + esc(o.y) + ' года</b>'; badge = 'по дате появления на карте OpenStreetMap'; }
    else if (o.s === 'g') { when = 'Построено <b>около ' + esc(o.y) + ' года</b>'; badge = 'по соседним домам того же комплекса'; }
    else { when = 'Застройка <b>до 2000 года</b>'; badge = 'год постройки неизвестен'; }

    var eyebrow = o.u ? 'ЧГУ им. А. А. Кадырова' : (o.n && o.t ? o.t : 'Здание на карте');
    var heading = o.n || o.t || 'Жилое или общественное здание';
    var meta = [];
    if (o.lv) meta.push('Этажей: ' + o.lv);
    var area = polyAreaM2(o.p[0]);
    if (area >= 15) meta.push('Площадь застройки: ≈ ' + fmt(area) + ' м²');
    var foot = (o.y >= Y0 && o.s !== 'k') ? '<div class="card-foot"><button class="card-act" data-jump-year="' + o.y + '">Показать в ' + o.y + ' г.</button></div>' : '';

    showCard('<div class="cat" style="color:' + (o.u ? css(CHGU) : '#9aa7bf') + '">' + esc(eyebrow) + '</div>' +
      '<h2>' + esc(heading) + '</h2><div class="when">' + when + '</div>' +
      (meta.length ? '<div class="meta-line">' + esc(meta.join(' · ')) + '</div>' : '') +
      '<span class="badge">' + esc(badge) + '</span>' + foot);
  }

  function showLandmark(l) {
    var cat = CATS[l.cat] || CATS.other;
    var date = (l.month ? MONTHS[l.month - 1] + ' ' : '') + l.year;
    var when = l.kind === 'restoration' ? 'Восстановлено: <b>' + esc(date) + '</b>' : l.kind === 'reconstruction' ? 'Реконструкция: <b>' + esc(date) + '</b>' : 'Открытие: <b>' + esc(date) + '</b>';
    if (l.orig) when += ' · построено в ' + esc(l.orig);
    var prevI = l.i - 1, nextI = l.i + 1;
    var showJump = diffMode || yearOf(v) !== l.year;
    var foot = '<div class="card-foot">' +
      (showJump ? '<button class="card-act" data-jump-year="' + l.year + '">Показать в ' + l.year + ' г.</button>' : '') +
      '<div class="card-nav">' +
        '<button data-lm-idx="' + prevI + '"' + (prevI < 0 ? ' disabled' : '') + ' title="Предыдущий объект по хронологии">← Пред.</button>' +
        '<button data-lm-idx="' + nextI + '"' + (nextI >= LM.length ? ' disabled' : '') + ' title="Следующий объект по хронологии">След. →</button>' +
      '</div></div>';
    showCard('<div class="cat" style="color:' + css(cat[1]) + '">' + esc(cat[0]) + '</div><h2>' + esc(l.name) + '</h2><div class="when">' + when + '</div><p>' + esc(l.text) + '</p>' + foot);
  }

  function select(l, fly) {
    selected = l;
    if (diffMode && l.year > diffB) setDiffMode(false);
    showLandmark(l);
    if (!diffMode && v < l.year) animateTo(l.year, 1400);
    if (fly) flyTo({ longitude: l.c[0], latitude: l.c[1], zoom: Math.max(cur.zoom, 15.4), pitch: is3d ? 56 : 0 }, 2400);
    if (window.innerWidth <= 760) document.body.classList.remove('panel-open');
    syncListStates();
    dirty = true;
  }

  // ---------- шкала времени и легенда ----------
  var bars = $('bars'), ticks = $('ticks'), barTip = $('bar-tip');
  var MOB_TICKS = { 2000: 1, 2005: 1, 2010: 1, 2015: 1, 2020: 1, 2026: 1 };
  for (var y = Y0; y <= Y1; y++) {
    var b = document.createElement('div');
    b.className = 'bar';
    b.dataset.y = y;
    b.dataset.n = META.stats.perYear[y - Y0];
    b.style.height = (8 + 92 * META.stats.perYear[y - Y0] / maxPerYear) + '%';
    b.style.background = css(yearColor(y));
    bars.appendChild(b);
    var t = document.createElement('span');
    var isDesk = (y - Y0) % 2 === 0, isMob = !!MOB_TICKS[y];
    t.textContent = (isDesk || isMob) ? y : '';
    if (isDesk) t.classList.add('desk');
    if (isMob) t.classList.add('mob');
    ticks.appendChild(t);
  }
  var NEW_GRAD = 'linear-gradient(90deg,' + STOPS.map(function (s) { return css(s[1]); }).join(',') + ')';
  $('fill').style.background = 'linear-gradient(90deg,' + STOPS.map(function (s) {
    return css(s[1]) + ' ' + ((s[0] - T0 - 0.5) / (T1 - T0) * 100).toFixed(1) + '%';
  }).join(',') + ')';

  function renderLegend() {
    var el = $('legend');
    if (!el) return;
    if (diffMode) {
      var fromLbl = diffA === T0 ? 'начало ' + Y0 : diffA + ' г.';
      var spanLbl = (diffA === T0 ? Y0 : diffA + 1) + '–' + diffB;
      el.innerHTML =
        '<span><i class="sw" style="background:#3f4a5e"></i>существовало на ' + esc(fromLbl) + '</span>' +
        '<span><i class="sw" style="background:#f6be44;box-shadow:0 0 8px rgba(246,190,68,.55)"></i>построено за период (' + esc(spanLbl) + ')</span>';
    } else if (colorMode === 'epoch') {
      el.innerHTML =
        '<span><i class="sw" style="background:' + css(EPOCH_COLORS.old) + '"></i>до 2000</span>' +
        '<span><i class="sw" style="background:' + css(EPOCH_COLORS.e1) + '"></i>2000–2007</span>' +
        '<span><i class="sw" style="background:' + css(EPOCH_COLORS.e2) + '"></i>2008–2013</span>' +
        '<span><i class="sw" style="background:' + css(EPOCH_COLORS.e3) + '"></i>2014–2019</span>' +
        '<span><i class="sw" style="background:' + css(EPOCH_COLORS.e4) + '"></i>2020–2026</span>';
    } else if (colorMode === 'height') {
      el.innerHTML =
        '<span><i class="sw" style="background:' + css(HEIGHT_STOPS[0][1]) + '"></i>1–2 эт.</span>' +
        '<span><i class="sw" style="background:' + css(HEIGHT_STOPS[1][1]) + '"></i>3–5 эт.</span>' +
        '<span><i class="sw" style="background:' + css(HEIGHT_STOPS[2][1]) + '"></i>6–11 эт.</span>' +
        '<span><i class="sw" style="background:' + css(HEIGHT_STOPS[3][1]) + '"></i>12–20 эт.</span>' +
        '<span><i class="sw" style="background:' + css(HEIGHT_STOPS[4][1]) + '"></i>21+ эт.</span>';
    } else {
      el.innerHTML =
        '<span><i class="sw sw-old"></i>застройка до 2000 года</span>' +
        '<span><i class="sw sw-new" style="background:' + NEW_GRAD + '"></i>построено с 2000 года</span>' +
        '<span><i class="sw sw-hot"></i>новое в этом году</span>' +
        '<span><i class="sw sw-k"></i>строится</span>' +
        '<span><i class="sw sw-u"></i>корпуса ЧГУ</span>';
    }
  }
  renderLegend();

  // интерактивные столбики гистограммы
  bars.addEventListener('pointermove', function (e) {
    var bar = e.target.closest('.bar');
    if (!bar) { barTip.hidden = true; return; }
    var by = +bar.dataset.y, bn = +bar.dataset.n;
    var sr = $('scrub').getBoundingClientRect(), br = bar.getBoundingClientRect();
    var cx = clamp(br.left + br.width / 2 - sr.left, 44, sr.width - 44);
    barTip.textContent = by + ' · ' + fmt(bn) + ' ' + plural(bn, 'здание', 'здания', 'зданий');
    barTip.style.left = cx + 'px';
    barTip.hidden = false;
  });
  bars.addEventListener('pointerleave', function () { barTip.hidden = true; });

  var scrub = $('scrub'), dragging = false, barDown = null;
  function scrubTo(e) {
    var r = $('track').getBoundingClientRect();
    v = T0 + clamp((e.clientX - r.left) / r.width, 0, 1) * (T1 - T0);
    anim = null; dirty = true;
  }
  scrub.addEventListener('pointerdown', function (e) {
    touch();
    if (diffMode) setDiffMode(false);
    setPlaying(false);
    scrub.setPointerCapture(e.pointerId);
    var bar = e.target.closest('.bar');
    if (bar) {
      barDown = { x: e.clientX, y: +bar.dataset.y };
      dragging = false;
    } else {
      barDown = null;
      dragging = true;
      scrubTo(e);
    }
  });
  scrub.addEventListener('pointermove', function (e) {
    if (barDown && Math.abs(e.clientX - barDown.x) > 5) {
      dragging = true;
      barDown = null;
    }
    if (dragging) { touch(); scrubTo(e); }
  });
  var endDrag = function () {
    if (barDown) {
      animateTo(barDown.y, 750);
      barDown = null;
    }
    dragging = false;
  };
  scrub.addEventListener('pointerup', endDrag);
  scrub.addEventListener('pointercancel', function () { dragging = false; barDown = null; });

  function setPlaying(p) {
    playing = p;
    $('ico-play').toggleAttribute('hidden', p); $('ico-pause').toggleAttribute('hidden', !p);
    $('play').setAttribute('aria-label', p ? 'Пауза' : 'Запустить');
    if (p) {
      if (diffMode) setDiffMode(false);
      anim = null;
      if (v >= T1 - 0.001) v = T0;
    }
  }
  $('play').addEventListener('click', function () { touch(); setPlaying(!playing); });
  $('speed').addEventListener('click', function () {
    touch();
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    $('speed').textContent = SPEEDS[speedIdx] + '×';
  });

  function animateTo(target, ms) {
    setPlaying(false);
    anim = { from: v, to: clamp(target, T0, T1), t0: performance.now(), dur: ms || 900 };
  }

  // ---------- режим «Сравнение лет» ----------
  function initDiffControls() {
    var sa = $('diff-a'), sb = $('diff-b'), y;
    var opt0 = document.createElement('option');
    opt0.value = String(T0); opt0.textContent = 'до ' + Y0;
    sa.appendChild(opt0);
    for (y = Y0; y < Y1; y++) {
      var oa = document.createElement('option');
      oa.value = String(y); oa.textContent = String(y);
      sa.appendChild(oa);
    }
    for (y = Y0; y <= Y1; y++) {
      var ob = document.createElement('option');
      ob.value = String(y); ob.textContent = String(y);
      sb.appendChild(ob);
    }
    sa.value = String(diffA);
    sb.value = String(diffB);
    sa.addEventListener('change', function () {
      touch();
      diffA = +sa.value;
      if (diffB <= diffA) { diffB = Math.min(Y1, diffA + 1); sb.value = String(diffB); }
      updateDiffUI();
    });
    sb.addEventListener('change', function () {
      touch();
      diffB = +sb.value;
      if (diffA >= diffB) { diffA = Math.max(T0, diffB - 1); sa.value = String(diffA); }
      updateDiffUI();
    });
    $('diff-presets').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-a]');
      if (!btn) return;
      touch();
      diffA = +btn.dataset.a; diffB = +btn.dataset.b;
      sa.value = String(diffA); sb.value = String(diffB);
      updateDiffUI();
    });
    $('diff-close').addEventListener('click', function () { touch(); setDiffMode(false); });
  }
  function diffCount(a, b) {
    var sum = 0, y0 = Math.max(Y0, a + 1);
    for (var y = y0; y <= b; y++) sum += META.stats.perYear[y - Y0] || 0;
    return sum;
  }
  function updateDiffUI() {
    var cnt = diffCount(diffA, diffB);
    $('diff-kpi').textContent = '+' + fmt(cnt) + ' ' + plural(cnt, 'здание', 'здания', 'зданий') + ' за период';
    Array.prototype.forEach.call($('diff-presets').children, function (b) {
      b.classList.toggle('on', +b.dataset.a === diffA && +b.dataset.b === diffB);
    });
    renderLegend();
    dirty = true;
  }
  function setDiffMode(on) {
    on = !!on && !EDIT;
    if (on === diffMode) return;
    diffMode = on;
    if (on) { setPlaying(false); anim = null; }
    $('diff-bar').hidden = !on;
    $('btn-diff').classList.toggle('on', on);
    document.body.classList.toggle('diff-open', on);
    if (on) updateDiffUI();
    else { renderLegend(); dirty = true; }
    if (selected) showLandmark(selected);
  }
  initDiffControls();

  // ---------- правая панель ----------
  function popAt(yr) {
    var p = META.population, best = p[0];
    for (var i = 0; i < p.length; i++) if (p[i][0] <= yr) best = p[i];
    return best;
  }
  function objButton(l, yr, showYear) {
    var cat = CATS[l.cat] || CATS.other;
    return '<button class="obj' + (l === selected ? ' sel' : '') + (l.year > yr ? ' future' : '') + '" data-i="' + l.i + '">' +
      '<i class="dot" style="background:' + css(cat[1]) + '"></i><span><span class="nm">' + esc(l.name) + '</span><span class="ds">' + esc(cat[0]) + '</span></span>' +
      (showYear ? '<span class="yr">' + l.year + '</span>' : '') + '</button>';
  }

  function renderYearTab() {
    var yr = yearOf(v), startZero = v <= T0 + 0.01;
    var evs = META.events.filter(function (e) { return e.year === yr; });
    var uni = META.chgu.filter(function (e) { return e.year === yr; });
    var objs = LM.filter(function (l) { return l.year === yr; });
    var n = META.stats.perYear[yr - Y0];
    var note = startZero
      ? 'На начало ' + Y0 + ' года · за год появится ' + fmt(n) + ' ' + plural(n, 'здание', 'здания', 'зданий')
      : 'За год на карте появилось ' + fmt(n) + ' ' + plural(n, 'здание', 'здания', 'зданий');
    var h = '<div class="bigyear">' + yr + '</div><div class="yearnote">' + esc(note) + '</div>';
    h += '<h3>Эпохи Грозного</h3><div class="epochs">' + EPOCHS.map(function (ep, idx) {
      var active = (idx === 0 && startZero) || (!startZero && yr >= ep.y && (idx === EPOCHS.length - 1 || yr < EPOCHS[idx + 1].y));
      return '<button class="ep-btn' + (active ? ' on' : '') + '" data-ep="' + idx + '">' + esc(ep.label) + '</button>';
    }).join('') + '</div>';
    h += '<h3>События</h3>';
    h += evs.map(function (e) { return '<div class="ev">' + esc(e.text) + '</div>'; }).join('');
    h += uni.map(function (e) { return '<div class="ev u"><span class="y">ЧГУ</span>' + esc(e.text) + '</div>'; }).join('');
    if (!evs.length && !uni.length) h += '<div class="empty">В хронике нет записей за этот год.</div>';
    if (objs.length) h += '<h3>Открыто в этом году</h3>' + objs.map(function (l) { return objButton(l, yr, false); }).join('');
    $('tab-year').innerHTML = h;
  }

  function renderAllList() {
    var yr = yearOf(v), q = searchQuery.trim().toLowerCase();
    var list = LM.filter(function (l) {
      if (activeCat && l.cat !== activeCat) return false;
      if (q) {
        var catName = (CATS[l.cat] || CATS.other)[0].toLowerCase();
        return l.name.toLowerCase().indexOf(q) >= 0 || l.short.toLowerCase().indexOf(q) >= 0 ||
          catName.indexOf(q) >= 0 || String(l.year).indexOf(q) >= 0;
      }
      return true;
    });
    var metaText = list.length === LM.length
      ? 'Знаковые объекты, ' + Y0 + '–' + Y1 + ' (' + list.length + ')'
      : 'Найдено: ' + list.length + ' из ' + LM.length;
    $('all-list').innerHTML = '<div class="all-meta"><span>' + esc(metaText) + '</span></div>' +
      (list.length ? list.map(function (l) { return objButton(l, yr, true); }).join('') : '<div class="empty">Ничего не найдено. Попробуйте другой запрос или категорию.</div>');
  }

  function initStaticTabs() {
    // Таб «Объекты»: строка поиска и чипы создаются один раз и никогда не пересоздаются при смене года
    $('tab-all').innerHTML =
      '<div class="all-controls">' +
        '<div class="search-wrap">' +
          '<input id="all-search" type="search" placeholder="Поиск объекта…" autocomplete="off">' +
          '<button id="all-clear" class="search-clear" aria-label="Очистить поиск" hidden>×</button>' +
        '</div>' +
        '<div class="chips" id="all-chips">' +
          FILTER_CHIPS.map(function (c) {
            return '<button class="chip' + (c[0] === 'all' ? ' on' : '') + '" data-cat="' + c[0] + '">' + esc(c[1]) + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<div id="all-list"></div>';

    var inp = $('all-search'), clr = $('all-clear');
    inp.addEventListener('input', function () {
      lastInput = performance.now();
      searchQuery = inp.value;
      clr.hidden = !searchQuery;
      renderAllList();
    });
    clr.addEventListener('click', function () {
      touch();
      searchQuery = '';
      inp.value = '';
      clr.hidden = true;
      renderAllList();
      inp.focus();
    });
    $('all-chips').addEventListener('click', function (e) {
      var ch = e.target.closest('.chip');
      if (!ch) return;
      touch();
      var cat = ch.dataset.cat;
      activeCat = cat === 'all' ? null : cat;
      Array.prototype.forEach.call($('all-chips').children, function (b) { b.classList.toggle('on', b === ch); });
      renderAllList();
      dirty = true;
    });

    // Таб «ЧГУ»: собирается один раз, классы .future/.sel обновляются на месте
    var yr = yearOf(v);
    var cg = LM.filter(function (l) { return l.cat === 'chgu'; });
    $('tab-chgu').innerHTML = '<h3>Чеченский государственный университет имени А. А. Кадырова</h3>' +
      cg.map(function (l) { return objButton(l, yr, true); }).join('') +
      '<h3>История университета</h3>' +
      META.chgu.map(function (e) { return '<div class="ev u"><span class="y">' + e.year + '</span>' + esc(e.text) + '</div>'; }).join('');

    renderAllList();
  }
  initStaticTabs();

  function syncListStates() {
    var yr = yearOf(v), selI = selected ? selected.i : -1;
    var btns = $('panel').querySelectorAll('.obj[data-i]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i], idx = +b.dataset.i, l = LM[idx];
      if (!l) continue;
      b.classList.toggle('sel', idx === selI);
      b.classList.toggle('future', l.year > yr);
    }
  }
  function renderLists() {
    renderYearTab();
    syncListStates();
  }

  $('panel').addEventListener('click', function (e) {
    var epBtn = e.target.closest('.ep-btn');
    if (epBtn) {
      touch();
      var ep = EPOCHS[+epBtn.dataset.ep];
      if (ep) {
        if (diffMode) setDiffMode(false);
        animateTo(ep.t, 1300);
        flyTo(Object.assign({}, ep.view, is3d ? {} : { pitch: 0 }), 2200);
        if (window.innerWidth <= 760) document.body.classList.remove('panel-open');
      }
      return;
    }
    var btn = e.target.closest('.obj');
    if (btn) { touch(); select(LM[+btn.dataset.i], true); }
  });
  $('tabs').addEventListener('click', function (e) {
    var t = e.target.dataset.tab;
    if (!t) return;
    touch();
    Array.prototype.forEach.call($('tabs').children, function (b) { b.classList.toggle('on', b === e.target); });
    ['year', 'all', 'chgu'].forEach(function (k) { $('tab-' + k).hidden = k !== t; });
    dirty = true;
  });
  $('btn-panel-toggle').addEventListener('click', function () {
    touch();
    document.body.classList.toggle('panel-open');
    dirty = true;
  });
  $('panel-close').addEventListener('click', function () {
    touch();
    document.body.classList.remove('panel-open');
    dirty = true;
  });

  function renderUI() {
    var yr = yearOf(v), pct = (v - T0) / (T1 - T0) * 100;
    var startZero = v <= T0 + 0.01;
    $('thumb').style.left = pct + '%';
    $('fill').style.clipPath = 'inset(0 ' + (100 - pct) + '% 0 0 round 99px)';
    $('fill').style.width = '100%';
    var done = clamp(v - (yr - 1), 0, 1);
    var built = (yr > Y0 ? cum[yr - Y0 - 1] : 0) + Math.round(META.stats.perYear[yr - Y0] * done);
    if (built !== lastBuilt) {
      lastBuilt = built;
      $('st-built').textContent = fmt(built);
      $('st-total').textContent = fmt(META.stats.base + built);
      $('stamp-n').textContent = built ? 'построено с ' + Y0 + ' года: ' + fmt(built) + ' ' + plural(built, 'здание', 'здания', 'зданий') : '';
    }
    if (yr === lastYear && startZero === lastStartZero) return;
    var yearChanged = yr !== lastYear;
    lastYear = yr;
    lastStartZero = startZero;
    if (yearChanged) {
      $('year').textContent = yr;
      $('stamp-y').textContent = yr;
      Array.prototype.forEach.call(bars.children, function (b, i) { b.classList.toggle('on', Y0 + i <= yr); });
      Array.prototype.forEach.call(ticks.children, function (s, i) { s.classList.toggle('on', Y0 + i === yr); });
      var p = popAt(yr);
      $('st-pop').textContent = fmt(Math.round(p[1] / 1000)) + ' тыс.';
      $('st-pop-l').textContent = p[0] === yr ? 'жителей' : 'жителей (' + p[0] + ' г.)';
    }
    renderLists();
  }

  // ---------- кнопки ----------
  $('btn-city').addEventListener('click', function () { touch(); flyTo(Object.assign({}, VIEWS.city, is3d ? {} : { pitch: 0 })); });
  $('btn-center').addEventListener('click', function () { touch(); flyTo(Object.assign({}, VIEWS.center, is3d ? {} : { pitch: 0 })); });
  $('btn-chgu').addEventListener('click', function () {
    touch();
    document.querySelector('#tabs [data-tab="chgu"]').click();
    var main = LM.filter(function (l) { return l.short === 'ЧГУ, главный корпус'; })[0];
    if (main) select(main, true);
  });
  $('color-mode').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    touch();
    if (diffMode) setDiffMode(false);
    var m = btn.dataset.mode;
    if (m === colorMode) return;
    colorMode = m;
    colorVer++;
    Array.prototype.forEach.call($('color-mode').children, function (b) { b.classList.toggle('on', b === btn); });
    renderLegend();
    dirty = true;
  });
  $('atmo-seg').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-atmo]');
    if (!btn) return;
    touch();
    setAtmo(btn.dataset.atmo);
  });
  $('btn-diff').addEventListener('click', function () { touch(); setDiffMode(!diffMode); });
  $('btn-3d').addEventListener('click', function () {
    touch();
    is3d = !is3d;
    $('btn-3d').textContent = is3d ? '2D' : '3D';
    flyTo({ pitch: is3d ? 50 : 0, bearing: is3d ? cur.bearing : 0 }, 900);
  });
  $('btn-about').addEventListener('click', function () { touch(); $('about').hidden = false; });
  $('about-close').addEventListener('click', function () { $('about').hidden = true; });
  $('about').addEventListener('click', function (e) { if (e.target === $('about')) $('about').hidden = true; });

  var S = META.stats;
  var exactN = (S.bySource.c || 0) + (S.bySource.o || 0);
  var cadN = S.bySource.r || 0;
  var satN = S.bySource.s || 0;
  var infN = (S.bySource.n || 0) + (S.bySource.g || 0);
  var kN = S.bySource.k || 0;
  var mN = S.bySource.m || 0;
  $('about-stats').textContent = 'На карте ' + fmt(S.total) + ' зданий в границах городского округа: ' +
    fmt(exactN) + ' с известным годом постройки (знаковые объекты и OpenStreetMap), ' +
    fmt(cadN) + ' — по кадастру Росреестра, ' +
    fmt(satN) + ' — оценка по спутниковым снимкам, ' +
    fmt(infN) + ' — по дате появления на карте и по соседним домам комплекса, ' +
    fmt(kN) + ' строятся, ' + fmt(mN) + ' без данных. Данные собраны ' + META.built.split('-').reverse().join('.') + '.';

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.shiftKey && e.code === 'KeyE') {
      e.preventDefault();
      location.href = location.pathname + (EDIT ? '' : '?edit');
      return;
    }
    if (e.code === 'Escape') {
      if (tour) { stopTour(); setCalm(false); return; }
      if (!$('about').hidden) { $('about').hidden = true; return; }
      if (isTyping()) { document.activeElement.blur(); return; }
      if (document.body.classList.contains('panel-open')) { document.body.classList.remove('panel-open'); dirty = true; return; }
      if (selected || !$('card').hidden) { selected = null; hideCard(); syncListStates(); dirty = true; return; }
      if (diffMode) { setDiffMode(false); return; }
      return;
    }
    if (isTyping()) return;
    touch();
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
    else if (e.code === 'ArrowRight') { if (diffMode) setDiffMode(false); animateTo(Math.floor(v + 1e-6) + 1, 700); }
    else if (e.code === 'ArrowLeft') { if (diffMode) setDiffMode(false); animateTo(Math.ceil(v - 1e-6) - 1, 700); }
    else if (e.code === 'KeyL' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      setAtmo(ATMOS[(ATMOS.indexOf(atmo) + 1) % ATMOS.length]);
    }
  });


  // ---------- режим правки ----------
  var SRC_RU = { c: 'точная дата', o: 'данные OpenStreetMap', r: 'кадастр Росреестра', s: 'оценка по спутнику',
    n: 'по появлению на карте', g: 'по соседним домам комплекса', m: 'нет данных', k: 'строится', e: 'правка музея' };
  function effectiveCorr() {
    var out = {}, id;
    for (id in fileCorr) if (has(fileCorr, id)) out[id] = fileCorr[id];
    for (id in localCorr) if (has(localCorr, id)) { if (localCorr[id]) out[id] = localCorr[id]; else delete out[id]; }
    return out;
  }
  function setSel(ids) {
    editSel.forEach(function (id) { (byId[id] || []).forEach(function (o) { o.sel = 0; }); });
    editSel = ids;
    editSel.forEach(function (id) { (byId[id] || []).forEach(function (o) { o.sel = 1; }); });
    selVer++; dirty = true;
    renderEdit();
  }
  function editClick(o, add) {
    if (!o) { if (!add) setSel([]); return; }
    if (!add) { setSel([o.id]); return; }
    setSel(editSel.indexOf(o.id) >= 0 ? editSel.filter(function (x) { return x !== o.id; }) : editSel.concat([o.id]));
  }
  function refreshAfterEdit(keys) {
    regroup(keys);
    recomputeStats();
    Array.prototype.forEach.call(bars.children, function (b, i) {
      b.dataset.n = META.stats.perYear[i];
      b.style.height = (8 + 92 * META.stats.perYear[i] / maxPerYear) + '%';
    });
    try { localStorage.setItem(LS_KEY, JSON.stringify(localCorr)); } catch (err) { editMsg('Не удалось запомнить правки в браузере — сохраните файл.'); }
    lastYear = -1; lastBuilt = -1; selVer++; dirty = true;
    renderEdit();
  }
  function commit(changes, noUndo) {
    var prev = {}, keys = {};
    Object.keys(changes).forEach(function (id) {
      prev[id] = has(localCorr, id) ? localCorr[id] : undefined;
      if (changes[id] === undefined || (changes[id] === null && !fileCorr[id])) delete localCorr[id];
      else localCorr[id] = changes[id];
      var k = applyCorr(id);
      for (var x in k) keys[x] = 1;
    });
    if (!noUndo) undoStack.push(prev);
    refreshAfterEdit(keys);
  }
  function editMsg(t) { var m = $('e-msg'); if (m) { m.textContent = t; m.hidden = !t; } }
  function applyEdit(kind) {
    if (!editSel.length) return;
    var year = null, name = null, single = editSel.length === 1;
    if (kind === 'year') {
      var raw = $('e-year').value.trim();
      if (raw !== '') {
        year = parseInt(raw, 10);
        if (!(year >= 1800 && year <= Y1) || String(year) !== raw) { editMsg('Введите год от 1800 до ' + Y1 + '.'); return; }
      }
      if (single) name = $('e-name').value.trim();
      if (year === null && (!single || name === byId[editSel[0]][0].n)) { editMsg('Введите год постройки.'); return; }
    }
    var ch = {};
    editSel.forEach(function (id) {
      var old = corrOf(id) || {}, c = {};
      if (kind === 'old') c.y = 0;
      else if (kind === 'constr') { c.y = Y1; c.k = 1; }
      else if (year !== null) c.y = year;
      else { if (old.y != null) c.y = old.y; if (old.k) c.k = 1; }
      var n0 = byId[id][0].n0;
      if (single && name !== null) { if (name !== n0) c.n = name; }
      else if (old.n != null) c.n = old.n;
      ch[id] = c;
    });
    commit(ch);
    editMsg('Исправлено зданий: ' + editSel.length + '. Не забудьте сохранить файл правок.');
  }
  function renderEdit() {
    if (!EDIT || !$('edit')) return;
    var n = editSel.length;
    $('e-count').textContent = 'правок: ' + Object.keys(effectiveCorr()).length;
    $('e-form').hidden = !n;
    $('e-hint').hidden = !!n;
    $('e-undo').disabled = !undoStack.length;
    if (!n) return;
    var objs = editSel.map(function (id) { return byId[id][0]; }), o = objs[0], seen = {}, years = [];
    objs.forEach(function (x) { var w = whenShort(x); if (!seen[w]) { seen[w] = 1; years.push(w); } });
    $('e-info').innerHTML = (n === 1 ? '<b>' + esc(o.n || o.t || 'Здание') + '</b>' : '<b>Выбрано зданий: ' + n + '</b>') +
      '<br>Сейчас: ' + esc(years.slice(0, 6).join(', ')) + (years.length > 6 ? '…' : '') +
      (n === 1 ? ' <span class="src">(' + esc(o.e ? SRC_RU.e : (SRC_RU[o.s] || o.s)) + ')</span>' : '');
    $('e-year').value = years.length === 1 && o.y >= 1800 && o.s !== 'k' && (o.e || o.s === 'c' || o.s === 'o' || o.s === 'r') ? o.y : '';
    $('e-name-row').hidden = n !== 1;
    $('e-name').value = n === 1 ? o.n : '';
    $('e-similar').hidden = !objs.some(function (x) { return x.g >= 0; });
    $('e-revert').disabled = !objs.some(function (x) { return x.e || x.n !== x.n0; });
  }
  function saveCorrections() {
    var corr = effectiveCorr(), ids = Object.keys(corr).sort();
    var text = '// Правки годов постройки, сделанные в режиме правки. Файл должен лежать в папке app/data.\n' +
      '// Ключ — идентификатор здания в OpenStreetMap; y — год (0 — до 2000 года), k: 1 — строится, n — название.\n' +
      '// Сохранено ' + new Date().toLocaleString('ru-RU') + ', правок: ' + ids.length + '.\n' +
      'window.GZ_CORRECTIONS = {\n' + ids.map(function (id) { return '  ' + JSON.stringify(id) + ': ' + JSON.stringify(corr[id]); }).join(',\n') + '\n};\n';
    var done = function () { editMsg('Файл сохранён. Он должен лежать в папке app/data под именем corrections.js.'); };
    var download = function () {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
      a.download = 'corrections.js';
      document.body.appendChild(a); a.click(); a.remove();
      editMsg('Файл corrections.js скачан. Переложите его в папку app/data вместо прежнего.');
    };
    if (window.showSaveFilePicker) {
      window.showSaveFilePicker({ suggestedName: 'corrections.js', types: [{ description: 'Файл правок', accept: { 'text/javascript': ['.js'] } }] })
        .then(function (h) { return h.createWritable(); })
        .then(function (w) { return w.write(text).then(function () { return w.close(); }); })
        .then(done, function (err) { if (!err || err.name !== 'AbortError') download(); });
    } else download();
  }
  function loadCorrections(file) {
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var t = String(rd.result), a = t.indexOf('{', Math.max(0, t.indexOf('GZ_CORRECTIONS'))), b = t.lastIndexOf('}');
        var obj = JSON.parse(t.slice(a, b + 1)), ch = {}, n = 0;
        Object.keys(obj).forEach(function (id) { if (byId[id] && obj[id] && typeof obj[id] === 'object') { ch[id] = obj[id]; n++; } });
        commit(ch);
        editMsg('Загружено правок: ' + n + '.');
      } catch (err) { editMsg('Не удалось прочитать файл правок.'); }
    };
    rd.readAsText(file);
  }
  function initEdit() {
    document.body.classList.add('editing');
    document.querySelector('#title .kicker').textContent = 'Режим правки · выход: Ctrl+Shift+E';
    var el = document.createElement('div');
    el.id = 'edit';
    el.innerHTML =
      '<div class="eh"><b>Правка годов постройки</b><span id="e-count"></span></div>' +
      '<div id="e-hint">Щёлкните здание на карте. Shift + щелчок добавляет здание к выбору. Карту можно двигать как обычно.</div>' +
      '<div id="e-form" hidden>' +
        '<div id="e-info"></div>' +
        '<label>Год постройки<input id="e-year" type="text" inputmode="numeric" maxlength="4" placeholder="например, 2014"></label>' +
        '<label id="e-name-row">Название (необязательно)<input id="e-name" type="text" maxlength="120"></label>' +
        '<div class="row"><button id="e-apply" class="pri">Применить</button><button id="e-old">До 2000 года</button><button id="e-constr">Строится</button></div>' +
        '<div class="row"><button id="e-similar">+ одинаковые дома рядом</button><button id="e-revert">Вернуть как было</button></div>' +
      '</div>' +
      '<div id="e-msg" hidden></div>' +
      '<div class="row foot"><button id="e-save" class="pri">Сохранить файл правок</button><button id="e-load">Загрузить</button><button id="e-undo">Отменить</button></div>' +
      '<input id="e-file" type="file" accept=".js,.json" hidden>' +
      '<div class="note">Правки сразу видны на этом компьютере. Чтобы они попали в экспозицию, сохраните файл corrections.js в папку app/data.</div>';
    document.body.appendChild(el);
    $('e-apply').addEventListener('click', function () { applyEdit('year'); });
    $('e-old').addEventListener('click', function () { applyEdit('old'); });
    $('e-constr').addEventListener('click', function () { applyEdit('constr'); });
    $('e-year').addEventListener('keydown', function (e) { if (e.key === 'Enter') applyEdit('year'); });
    $('e-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') applyEdit('year'); });
    $('e-similar').addEventListener('click', function () {
      var groups = {}, ids = editSel.slice(), seen = {};
      editSel.forEach(function (id) { seen[id] = 1; var g = byId[id][0].g; if (g >= 0) groups[g] = 1; });
      ALL.forEach(function (o) { if (groups[o.g] && !seen[o.id]) { seen[o.id] = 1; ids.push(o.id); } });
      setSel(ids);
      editMsg('Выбраны дома того же комплекса: ' + ids.length + '.');
    });
    $('e-revert').addEventListener('click', function () {
      var ch = {};
      editSel.forEach(function (id) { ch[id] = null; });
      commit(ch);
      editMsg('Возвращены исходные данные.');
    });
    $('e-undo').addEventListener('click', function () {
      var prev = undoStack.pop();
      if (prev) { commit(prev, true); editMsg('Последняя правка отменена.'); }
    });
    $('e-save').addEventListener('click', saveCorrections);
    $('e-load').addEventListener('click', function () { $('e-file').click(); });
    $('e-file').addEventListener('change', function () { if (this.files[0]) loadCorrections(this.files[0]); this.value = ''; });
    v = T1;
    renderEdit();
  }
  if (EDIT) initEdit();


  // ---------- кинопоказ: камера сама ведёт по главным стройкам, время замедляется на каждой ----------
  var TOUR_FAST = 1.0, TOUR_SLOW = 6.5;
  var tour = null, tourStopped = 0;
  var SHOTS = (function () {
    var by = {};
    LM.forEach(function (l) { by[l.short] = l; });
    var first = function (t) { var m = /^.*?[.!?](?=\s|$)/.exec(t); return m ? m[0] : t; };
    var lm = function (short, title, zoom, bearing) {
      var l = by[short];
      return l && { y: l.year, short: short, title: title || l.name, text: first(l.text),
        view: { longitude: l.c[0], latitude: l.c[1], zoom: zoom, pitch: 62, bearing: bearing } };
    };
    return [
      { y: Y0, title: 'Грозный, ' + Y0 + ' год', text: 'Серым показана застройка, которая существовала к началу века. Дальше — всё, что построено с тех пор.',
        view: Object.assign({}, VIEWS.start, { zoom: 13.1 }) },
      lm('Пр. Победы: восстановление', 'Проспект Победы', 16.2, -28),
      lm('Сердце Чечни', 'Мечеть «Сердце Чечни»', 18.2, 24),
      lm('Мемориал Славы', 'Мемориал Славы', 17.4, -22),
      lm('Грозный-Сити', 'Комплекс «Грозный-Сити»', 16.9, -40),
      lm('ЧГУ, главный корпус', 'Главный корпус ЧГУ', 17.5, 30),
      lm('Национальная библиотека', 'Национальная библиотека', 17.4, -20),
      lm('Колизей', 'Спорткомплекс «Колизей»', 17.2, 35),
      lm('ДК им. Дагуна Омаева', 'ДК им. Дагуна Омаева', 17.3, -28),
      lm('Грозный Молл', 'ТРЦ «Грозный Молл»', 16.8, 20),
      lm('Английский замок', '«Английский замок» (ГрозНИИ)', 17.5, 26),
      lm('Мечеть пророка Исы', 'Мечеть пророка Исы', 17.4, -32),
      lm('Ж/д вокзал', 'Железнодорожный вокзал', 17.3, 24),
      lm('Путинский район: 1 очередь', 'Район имени В. В. Путина', 15.7, -38),
      lm('Ледовая арена «Ахмат»', 'Ледовая арена «Ахмат»', 16.8, -26),
      { y: Y1, title: 'Грозный сегодня', text: '',
        view: Object.assign({}, VIEWS.start, { zoom: 12.9, pitch: 55, bearing: 10 }) }
    ].filter(Boolean).sort(function (a, b) { return a.y - b.y; });
  })();
  function updateCinemaHud() {
    var hud = $('cinema-hud');
    if (!hud) return;
    hud.hidden = !tour;
    if (!tour) return;
    var idx = Math.min(tour.i, SHOTS.length - 1) + 1;
    $('cin-step').textContent = idx + ' / ' + SHOTS.length;
    $('cin-pause').textContent = tour.paused ? 'Продолжить' : 'Пауза';
  }
  function showCaption(sh) {
    var el = $('caption');
    $('cap-y').textContent = sh.y;
    $('cap-t').textContent = sh.title;
    $('cap-x').textContent = sh.y === Y1 && !sh.text ? 'С ' + Y0 + ' года на карте появилось ' + fmt(cum[cum.length - 1]) + ' зданий.' : sh.text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
  }
  function orbit(deg, ms) {
    cur = Object.assign({}, cur, LIMITS, { bearing: cur.bearing + deg, transitionDuration: ms,
      transitionInterpolator: new D.LinearInterpolator(['bearing']) });
    deckgl.setProps({ initialViewState: cur });
  }
  function startTour(isAttract) {
    if (EDIT) return;
    if (diffMode) setDiffMode(false);
    setPlaying(false);
    anim = null; selected = null; hideCard(); $('about').hidden = true;
    document.body.classList.remove('panel-open');
    syncListStates();
    attract = !!isAttract;
    document.body.classList.add('cinema');
    calm = true; document.body.classList.add('calm');
    v = T0;
    tour = { i: 0, phase: 'fly', t0: performance.now(), paused: false, pauseT: 0 };
    flyTo(SHOTS[0].view, 3800);
    showCaption(SHOTS[0]);
    updateCinemaHud();
    dirty = true;
  }
  function stopTour() {
    if (!tour) return;
    tour = null; attract = false; tourStopped = performance.now();
    document.body.classList.remove('cinema');
    $('caption').classList.remove('on');
    updateCinemaHud();
    cur = Object.assign({}, cur, LIMITS, { transitionDuration: 0 });
    deckgl.setProps({ initialViewState: cur });
    dirty = true;
  }
  function nextTourShot() {
    if (!tour) return;
    var nextI = tour.phase === 'run' ? tour.i : tour.i + 1;
    if (nextI >= SHOTS.length) {
      if (attract) startTour(true); else { stopTour(); setCalm(false); }
      return;
    }
    var sh = SHOTS[nextI];
    tour.i = nextI;
    tour.phase = 'fly';
    tour.t0 = performance.now();
    tour.paused = false;
    v = Math.max(T0, sh.y - 1);
    flyTo(sh.view, 3200);
    showCaption(sh);
    updateCinemaHud();
    dirty = true;
  }
  function tourStep(now, dt) {
    if (!tour || tour.paused) return;
    var sh = SHOTS[tour.i];
    if (tour.phase === 'fly') {
      if (now - tour.t0 > 4000) { tour.phase = 'rise'; orbit(tour.i % 2 ? -22 : 22, 17000); }
    } else if (tour.phase === 'rise') {
      v += dt / 1000 / TOUR_SLOW;
      if (v >= sh.y) {
        v = sh.y; tour.i++; tour.phase = tour.i < SHOTS.length ? 'run' : 'end'; tour.t0 = now;
        updateCinemaHud();
      }
    } else if (tour.phase === 'run') {
      v += dt / 1000 / TOUR_FAST;
      if (v >= sh.y - 1) {
        v = sh.y - 1; tour.phase = 'fly'; tour.t0 = now;
        flyTo(sh.view, 3800); showCaption(sh); updateCinemaHud();
      }
    } else if (now - tour.t0 > 12000) {
      if (attract) startTour(true); else { stopTour(); setCalm(false); }
    }
    dirty = true;
  }
  $('btn-tour').addEventListener('click', function () {
    if (performance.now() - tourStopped < 500) return;
    startTour(false);
  });
  $('cin-pause').addEventListener('click', function () {
    if (!tour) return;
    lastInput = performance.now();
    tour.paused = !tour.paused;
    if (tour.paused) {
      tour.pauseT = performance.now();
      cur = Object.assign({}, cur, LIMITS, { transitionDuration: 0 });
      deckgl.setProps({ initialViewState: cur });
    } else {
      tour.t0 += performance.now() - tour.pauseT;
    }
    updateCinemaHud();
  });
  $('cin-next').addEventListener('click', function () { lastInput = performance.now(); nextTourShot(); });
  $('cin-exit').addEventListener('click', function () { lastInput = performance.now(); stopTour(); setCalm(false); });

  // ---------- режим показа и демонстрационный режим ----------
  function setCalm(c) {
    if (EDIT) c = false;
    if (c === calm) return;
    calm = c;
    document.body.classList.toggle('calm', c);
    if (!tour) {
      if (c) orbit(-90, 240000);
      else { cur = Object.assign({}, cur, LIMITS, { transitionDuration: 0 }); deckgl.setProps({ initialViewState: cur }); }
    }
    dirty = true;
  }
  function touch(e) {
    lastInput = performance.now();
    if (e && e.target && e.target.closest && e.target.closest('#cinema-hud')) return;
    if (tour) stopTour();
    attract = false;
    setCalm(false);
  }
  ['pointerdown', 'wheel', 'touchstart'].forEach(function (ev) { window.addEventListener(ev, touch, { passive: true }); });

  var lastHazeKey = '';
  function updateHaze() {
    var p = Math.round(cur.pitch || 0), key = p + '|' + atmo;
    if (key === lastHazeKey) return;
    lastHazeKey = key;
    var k = clamp((p - 20) / 45, 0, 1);
    if (!k) { $('haze').style.background = 'none'; return; }
    if (atmo === 'day') {
      $('haze').style.background = 'linear-gradient(180deg,' +
        'rgba(154,182,212,' + (0.64 * k).toFixed(3) + ') 0%,' +
        'rgba(176,198,222,' + (0.36 * k).toFixed(3) + ') ' + (7 + 8 * k).toFixed(1) + '%,' +
        'rgba(196,212,230,' + (0.14 * k).toFixed(3) + ') ' + (16 + 12 * k).toFixed(1) + '%,' +
        'rgba(204,218,234,0) ' + (28 + 16 * k).toFixed(1) + '%)';
    } else if (atmo === 'sunset') {
      $('haze').style.background = 'linear-gradient(180deg,' +
        'rgba(46,28,58,' + (0.90 * k).toFixed(3) + ') 0%,' +
        'rgba(128,66,76,' + (0.62 * k).toFixed(3) + ') ' + (7 + 9 * k).toFixed(1) + '%,' +
        'rgba(224,132,78,' + (0.36 * k).toFixed(3) + ') ' + (16 + 13 * k).toFixed(1) + '%,' +
        'rgba(246,184,116,' + (0.14 * k).toFixed(3) + ') ' + (25 + 16 * k).toFixed(1) + '%,' +
        'rgba(60,40,68,0) ' + (36 + 20 * k).toFixed(1) + '%)';
    } else {
      $('haze').style.background = 'linear-gradient(180deg,' +
        'rgba(32,38,64,' + (0.94 * k).toFixed(3) + ') 0%,' +
        'rgba(58,52,70,' + (0.6 * k).toFixed(3) + ') ' + (8 + 10 * k).toFixed(1) + '%,' +
        'rgba(40,40,60,' + (0.22 * k).toFixed(3) + ') ' + (20 + 16 * k).toFixed(1) + '%,' +
        'rgba(20,24,40,0) ' + (34 + 22 * k).toFixed(1) + '%)';
    }
  }

  // ---------- автоматическое качество ----------
  var lastTraffic = 0, qWin = { t0: 0, n: 0, sum: 0, slow: 0 }, qLast = 0, qSlow = 0, qFast = 0, qBack = 20000, qRaised = false;
  (function () {
    var m = /[?&]quality=(\d)/.exec(location.search);
    if (m) { setQuality(clamp(+m[1], 0, 3)); Q.fixed = true; }
  })();
  function autoQuality(now, rawDt) {
    if (Q.fixed || document.hidden || now < 6000) return;
    if (!qWin.t0) qWin.t0 = now;
    if (rawDt > 250) qWin.slow++; else { qWin.n++; qWin.sum += rawDt; }
    if (now - qWin.t0 < 4000) return;
    var fps = qWin.n ? 1000 / (qWin.sum / qWin.n) : 60, throttled = qWin.slow > qWin.n;
    qWin = { t0: now, n: 0, sum: 0, slow: 0 };
    if (throttled) return;
    if (fps < 24) { qSlow++; qFast = 0; } else if (fps > 50) { qFast++; qSlow = 0; } else { qSlow = 0; qFast = 0; }
    if (qSlow >= 2 && Q.level < 3 && now - qLast > 6000) {
      if (qRaised) { qBack *= 2; qRaised = false; }
      qLast = now; qSlow = 0;
      setQuality(Q.level + 1);
      if (window.console) console.info('Карта: мало кадров (' + fps.toFixed(0) + ' в секунду), уровень качества ' + Q.level);
    } else if (qFast >= 3 && Q.level > 0 && now - qLast > qBack) {
      qLast = now; qFast = 0; qRaised = true;
      setQuality(Q.level - 1);
      if (window.console) console.info('Карта: кадров достаточно (' + fps.toFixed(0) + ' в секунду), уровень качества ' + Q.level);
    }
  }

  // ---------- главный цикл ----------
  var prev = performance.now();
  function frame(now) {
    var rawDt = now - prev;
    var dt = Math.min(100, rawDt);
    prev = now;
    if (playing && now >= pauseUntil) {
      v += dt / 1000 / SEC_PER_YEAR * SPEEDS[speedIdx];
      if (v >= T1) {
        v = T1;
        setPlaying(false);
      }
      dirty = true;
    }
    if (anim) {
      var k = clamp((now - anim.t0) / anim.dur, 0, 1), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      v = anim.from + (anim.to - anim.from) * e;
      if (k >= 1) anim = null;
      dirty = true;
    }
    tourStep(now, dt);
    if (trafficOn() && now - lastTraffic > 33) { lastTraffic = now; dirty = true; }
    autoQuality(now, rawDt);
    if (!EDIT && !tour && !playing && $('about').hidden && !isTyping() && now - lastInput > IDLE_MS) startTour(true);
    if (!EDIT && !calm && !tour && $('about').hidden && !isTyping() && now - lastInput > CALM_MS) setCalm(true);
    if (dirty) {
      dirty = false;
      updateHaze();
      deckgl.setProps({ layers: layers() });
      renderUI();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // для отладки и настройки на месте
  window.GZ = {
    quality: function (lv) { if (lv != null) { setQuality(lv); Q.fixed = true; } return Q; },
    atmo: function (m) { if (m != null) setAtmo(m); return atmo; },
    tour: { start: startTour, stop: stopTour, next: nextTourShot, step: tourStep, state: function () { return tour; }, shots: SHOTS },
    fx: function () { return { facade: useFacade, trips: trips.length, bridges: bridgeDecks.length, models: MODELS.map(function (m) { return m.id + ':' + m.mesh.attributes.positions.value.length / 9; }) }; },
    edit: { select: function (ids) { setSel(ids); }, corrections: effectiveCorr, byId: byId },
    setYear: function (y) { if (diffMode) setDiffMode(false); v = clamp(y, T0, T1); dirty = true; },
    setColorMode: function (m) { var b = document.querySelector('#color-mode [data-mode="' + m + '"]'); if (b) b.click(); },
    setDiff: function (on, a, b) { if (a != null) { diffA = a; $('diff-a').value = String(a); } if (b != null) { diffB = b; $('diff-b').value = String(b); } setDiffMode(on); if (on) updateDiffUI(); },
    flyTo: flyTo, deck: deckgl, state: function () { return { v: v, view: cur, colorMode: colorMode, atmo: atmo, diffMode: diffMode, diffA: diffA, diffB: diffB }; }
  };
})();

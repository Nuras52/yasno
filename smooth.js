/* Ясно · плавный показ 3D-сцен от прокрутки.

   Раньше на каждый сдвиг страницы браузер ПЕРЕМАТЫВАЛ видео, а кадров в сцене было
   всего 72: на экране сменялось около 4 картинок в секунду. Теперь кадров вчетверо больше.
   Здесь перемотки нет: кадры рядом с текущим местом распаковываются заранее,
   лежат в памяти и рисуются на холст мгновенно, одинаково вперёд и назад.
   Пока картинка движется, соседние кадры мягко переходят один в другой, поэтому
   медленная прокрутка идёт без ступенек. Остановился: стоит один чёткий кадр.

   Браузер не умеет распаковывать кадры (старые версии): скрипт ничего не трогает,
   и сцены крутит обычный движок scrollcraft.js. Сломалось по дороге: возвращается
   обычное видео с перемоткой. */
(function () {
  'use strict';
  var can = 'VideoDecoder' in window && 'EncodedVideoChunk' in window && !!window.fetch &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var narrow = window.matchMedia('(max-width: 860px)');
  var coarse = window.matchMedia('(pointer: coarse)').matches;
  var saver = navigator.connection && navigator.connection.saveData;
  var GLIDE = 70;                 // мс: за сколько картинка догоняет прокрутку
  var FAST = 80;                 // кадров сцены в секунду: быстрее этого промежуточные кадры глаз не различает
  var list = [];

  /* ---- разбор mp4: где в файле лежит каждый кадр ---- */
  function parse(buf, len) {
    var dv = new DataView(buf.buffer, 0, len);
    var type = function (o) { return String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]); };
    var find = function (from, to, name) {
      for (var o = from; o + 8 <= to;) {
        var s = dv.getUint32(o); if (s < 8) return null;
        if (type(o + 4) === name) return { a: o + 8, b: o + s, whole: o + s <= len };
        o += s;
      }
      return null;
    };
    var moov = find(0, len, 'moov'); if (!moov || !moov.whole) return null;
    var box = moov;
    ['trak', 'mdia', 'minf', 'stbl'].forEach(function (n) { box = find(box.a, box.b, n); });
    var tab = function (n) { return find(box.a, box.b, n).a + 4; };
    var stsd = tab('stsd') + 4, av = stsd + 8, avcC = find(av + 78, av - 8 + dv.getUint32(stsd), 'avcC');
    var hex = function (v) { return ('0' + v.toString(16)).slice(-2); };
    var z = tab('stsz'), n = dv.getUint32(z + 4), c = tab('stsc'), cn = dv.getUint32(c), o = tab('stco'), on = dv.getUint32(o);
    var frames = [], i = 0;
    for (var ch = 0, r = 0; ch < on; ch++) {
      while (r + 1 < cn && dv.getUint32(c + 4 + (r + 1) * 12) <= ch + 1) r++;
      var at = dv.getUint32(o + 4 + ch * 4), per = dv.getUint32(c + 4 + r * 12 + 4);
      for (var k = 0; k < per && i < n; k++, i++) { var s = dv.getUint32(z + 8 + i * 4); frames.push([at, at + s]); at += s; }
    }
    var ss = tab('stss'), keys = [];
    for (var q = 0; q < dv.getUint32(ss); q++) keys.push(dv.getUint32(ss + 4 + q * 4) - 1);
    /* файл хранит кадры не в том порядке, в каком их показывают: считаем место каждого на экране */
    var ct = find(box.a, box.b, 'ctts'), pts = [], show = [], j = 0;
    if (ct) for (var e = 0; e < dv.getUint32(ct.a + 4); e++) for (var m = dv.getUint32(ct.a + 8 + e * 8), off = dv.getInt32(ct.a + 12 + e * 8); m-- > 0;) pts.push(off);
    var dt = dv.getUint32(tab('stts') + 8);
    frames.map(function (_, i) { return i; }).sort(function (a, b) { return (a - b) * dt + (pts[a] || 0) - (pts[b] || 0); }).forEach(function (i) { show[i] = j++; });
    return {
      show: show, n: n, frames: frames, keys: keys, w: dv.getUint16(av + 24), h: dv.getUint16(av + 26),
      config: { codec: 'avc1.' + hex(buf[avcC.a + 1]) + hex(buf[avcC.a + 2]) + hex(buf[avcC.a + 3]), description: buf.slice(avcC.a, avcC.b) }
    };
  }

  /* на этот кадр никто не опирается: его можно пропустить, остальные распакуются верно */
  function spare(buf, a, b) {
    while (a + 5 < b) { var t = buf[a + 4] & 31; if (t === 1 || t === 5) return !(buf[a + 4] & 96); a += 4 + (buf[a] << 24 | buf[a + 1] << 16 | buf[a + 2] << 8 | buf[a + 3]); }
    return false;
  }
  /* копия кадра, которую можно держать в памяти сколько угодно */
  function keep(frame) {
    var copy = function () {
      var c = document.createElement('canvas'); c.width = frame.displayWidth; c.height = frame.displayHeight;
      c.getContext('2d', { alpha: false }).drawImage(frame, 0, 0, c.width, c.height); frame.close(); return c;
    };
    if (!coarse) {                                     // компьютер: холсты идут по кругу, новая видеопамять на каждый кадр не выделяется
      var c = pool.pop(), w = frame.displayWidth, h = frame.displayHeight;
      if (!c) c = document.createElement('canvas');
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      (c._x || (c._x = c.getContext('2d', { alpha: false }))).drawImage(frame, 0, 0, w, h); frame.close(); return Promise.resolve(c);
    }
    if (!window.createImageBitmap) return Promise.resolve(copy());
    return createImageBitmap(frame).then(function (b) { frame.close(); return b; }, copy);
  }
  function clamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  var pool = [], SPARE = 10;
  function drop(p) { if (p && p.close) p.close(); else if (p && !coarse && pool.length < SPARE) pool.push(p); else if (p) p.width = p.height = 0; }

  function Scene(video) {
    var S = this;
    S.video = video; S.host = video.closest('[data-sc-act]');
    S.wide = video.getAttribute('data-sc-src'); S.tall = video.getAttribute('data-sc-src-mobile') || S.wide;
    S.mix = parseFloat(video.getAttribute('data-mix')) || 1;     // какую часть шага занимает мягкий переход между кадрами
    var c = S.canvas = document.createElement('canvas');
    c.className = 'film__media film__canvas'; c.setAttribute('role', 'img');
    c.setAttribute('aria-label', video.getAttribute('aria-label') || '');
    video.removeAttribute('data-sc-scrub');            // движок это видео больше не ведёт
    video.parentNode.replaceChild(c, video);
    S.reset();
  }
  Scene.prototype.reset = function () {
    this.free(); this.src = null; this.info = null; this.len = 0; this.done = false; this.cur = 0; this.dir = 1; this.fails = 0; this.shown = -1; this.canvas._shown = -1;
  };
  /* скачиваем по частям: сцена оживает, не дожидаясь конца файла */
  Scene.prototype.load = function () {
    var S = this, src = narrow.matches ? S.tall : S.wide;
    if (S.src === src || S.wait > performance.now()) return;
    if (S.src) S.reset();
    S.src = src;
    var mine = function () { return S.src === src; };
    fetch(src).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      var size = +r.headers.get('content-length') || 0, buf = new Uint8Array(size || 1 << 21), len = 0;
      var add = function (part) {
        if (len + part.length > buf.length) { var b = new Uint8Array(Math.max(buf.length * 2, len + part.length)); b.set(buf.subarray(0, len)); buf = b; }
        buf.set(part, len); len += part.length; S.buf = buf; S.len = len;
        if (!S.info) S.info = parse(buf, len);
      };
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (b) { if (mine()) { add(new Uint8Array(b)); S.done = true; } });
      var rd = r.body.getReader();
      return (function next() {
        return rd.read().then(function (x) {
          if (!mine()) return rd.cancel();
          if (x.done) { S.done = true; return; }
          add(x.value); return next();
        });
      })();
    }).catch(function () { if (mine()) { S.src = null; S.wait = performance.now() + 4000; } });   // сеть моргнула: попробуем ещё раз
  };
  /* сколько групп кадров уже скачано целиком */
  Scene.prototype.ready = function () {
    var I = this.info, g = 0; if (!I) return 0;
    while (g < I.keys.length && I.frames[(I.keys[g + 1] || I.n) - 1][1] <= this.len) g++;
    return g;
  };
  Scene.prototype.free = function () {
    var S = this;
    if (S.pics) S.pics.forEach(drop);
    S.pics = new Map(); S.have = {}; S.job = null; S.ver = (S.ver || 0) + 1;
    if (S.dec) { try { S.dec.close(); } catch (e) {} S.dec = null; }
  };
  /* level 3: все кадры группы, 2: без промежуточных, 1: только опорный */
  Scene.prototype.decode = function (g, level) {
    var S = this, I = S.info, a = I.keys[g], b = I.keys[g + 1] || I.n, ver = S.ver;
    var job = S.job = { g: g, copies: [] };
    var broken = function () {
      if (S.job !== job) return;
      S.free(); if (++S.fails > 3) S.giveUp();         // распаковщик отобрали или он не справился
    };
    try {
      if (!S.dec) {
        S.dec = new VideoDecoder({
          output: function (f) {
            var J = S.job; if (!J || S.ver !== S.decVer) return f.close();
            var i = Math.round(f.timestamp / 20000); if (S.pics.has(i)) return f.close();
            J.copies.push(keep(f).then(function (p) { if (S.ver !== S.decVer || S.job !== J || S.pics.has(i)) drop(p); else S.pics.set(i, p); }));
          },
          error: function () { if (S.oops) S.oops(); }
        });
        S.dec.configure(I.config); S.decVer = ver;
      }
      S.oops = broken;
      for (var i = a; i < b; i++) {
        var p = I.frames[i]; if (i > a && (level === 1 || (level === 2 && spare(S.buf, p[0], p[1])))) continue;
        S.dec.decode(new EncodedVideoChunk({ type: i === a ? 'key' : 'delta', timestamp: I.show[i] * 20000, data: S.buf.subarray(p[0], p[1]) }));
      }
      S.dec.flush().then(function () { return Promise.all(job.copies); }).then(function () {
        if (S.job !== job) return; S.have[g] = level; S.job = null; S.fails = 0;
      }).catch(broken);
    } catch (e) { broken(); }
  };
  Scene.prototype.tick = function (act, dt) {
    var S = this, vh = window.innerHeight, y = window.scrollY;
    if (S.dead) return S.seek(act);
    if (y > act.top - vh * 3 && y < act.top + act.height + vh * 1.5) S.load();
    if (!act.live) { if (S.pics.size || S.dec) S.free(); if (S.info) S.cur = act.vp * (S.info.n - 1); return; }
    var got = S.ready(); if (!got) return;
    var I = S.info, last = (I.keys[got] || I.n) - 1, want = Math.min(act.vp * (I.n - 1), last);
    /* скорость, кадров сцены в секунду: на быстрой прокрутке распаковываем реже, замедлилась: добираем остальные */
    S.v = (S.v || 0) + (Math.abs(want - (S.want === undefined ? want : S.want)) / dt * 1000 - (S.v || 0)) * Math.min(1, dt / 60);
    var level = S.v > FAST * 2.5 ? 1 : S.v > FAST ? 2 : 3;
    if (S.shown < 0) S.cur = Math.min(S.cur, last);
    if (Math.abs(want - S.want) > .01 || S.want === undefined) { S.want = want; S.still = 0; } else S.still += dt;
    if (S.still > 60) want = Math.round(want);          // прокрутка встала: доезжаем ровно до целого кадра
    var d = want - S.cur; if (Math.abs(d) > .5) S.dir = d > 0 ? 1 : -1;
    S.cur += d * (1 - Math.exp(-dt / GLIDE));
    if (S.still > 60 && Math.abs(want - S.cur) < .04) S.cur = want;
    var f = Math.round(S.cur), g = 0; while (g + 1 < got && I.keys[g + 1] <= f) g++;

    /* держим группу под рукой, следующую по ходу и одну позади; остальное отдаём */
    var near = [g, g + S.dir, g - S.dir]; if (!coarse) near.push(g + 2 * S.dir);
    if (y + vh < act.top || y > act.top + act.height) near = [g];   // сцены ещё не видно: только место входа, чтобы не занимать видеопамять
    if (!S.job) {
      for (var h in S.have) if (near.indexOf(+h) < 0) { for (var i = I.keys[h]; i < (I.keys[+h + 1] || I.n); i++) { drop(S.pics.get(i)); S.pics.delete(i); } delete S.have[h]; }
      for (var k = 0; k < near.length; k++) if (near[k] >= 0 && near[k] < got && (S.have[near[k]] || 0) < level) { S.decode(near[k], level); break; }
    }
    /* рисуем нужный кадр, а если он ещё не готов, самый близкий к нему */
    var at = I.n > 100 ? S.cur : f;                      // в старых сценах по 72 кадра соседние слишком разные: там без перехода
    var lo = Math.floor(at), mix = at - lo, pos = at;
    var hi = lo + 1;
    if (I.n > 100 && at > lo && !(S.pics.has(lo) && S.pics.has(hi))) {   // часть кадров пропущена: переходим между теми, что есть
      while (lo > at - 8 && !S.pics.has(lo)) lo--; while (hi < at + 8 && !S.pics.has(hi)) hi++;
      mix = (at - lo) / (hi - lo); pos = at;
    }
    if (S.mix < 1) mix = clamp((mix - .5) / S.mix + .5);   // быстрые предметы: переход короче, чтобы контуры не двоились
    var under = S.pics.get(lo), over = mix > .02 ? S.pics.get(hi) : null;
    if (!under || (mix > .02 && !over)) {
      var best = -1; S.pics.forEach(function (p, i) { if (best < 0 || Math.abs(i - f) < Math.abs(best - f)) best = i; });
      if (best < 0) return;
      pos = best; under = S.pics.get(best); over = null;
    }
    if (Math.abs(pos - S.shown) < .015 && (pos === S.shown || pos % 1)) return;
    var c = S.canvas; if (c.width !== I.w || c.height !== I.h) { c.width = I.w; c.height = I.h; }
    var x = S.ctx || (S.ctx = c.getContext('2d', { alpha: false }));
    x.globalAlpha = 1; x.drawImage(under, 0, 0, I.w, I.h);
    if (over) { x.globalAlpha = mix; x.drawImage(over, 0, 0, I.w, I.h); }
    if (S.shown < 0) c.classList.add('is-on');
    S.shown = c._shown = pos;
  };
  /* запасной путь: обычное видео с перемоткой */
  Scene.prototype.giveUp = function () {
    var S = this, v = S.video; S.dead = true;
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = narrow.matches ? S.tall : S.wide;
    v.addEventListener('seeked', function () { if (v.parentNode) return; S.canvas.parentNode.replaceChild(v, S.canvas); }, { once: true });
    v.addEventListener('loadeddata', function () { v.currentTime = .01; }, { once: true }); v.load();
  };
  Scene.prototype.seek = function (act) {
    var v = this.video; if (!act.live || v.readyState < 1 || v.seeking) return;
    var t = Math.min(act.vp, .999) * v.duration; if (Math.abs(v.currentTime - t) > .015) v.currentTime = t;
  };

  window.YasnoSmooth = {
    scenes: list,
    take: function () {                                 // до запуска движка: забрать у него видео
      if (!can) return;
      Array.prototype.forEach.call(document.querySelectorAll('video[data-sc-scrub]'), function (v) { list.push(new Scene(v)); });
    },
    run: function (engine) {                            // после запуска: место на странице берём у движка
      if (!list.length || !engine) return;
      list.forEach(function (S) { S.act = engine.acts.filter(function (a) { return a.el === S.host; })[0]; });
      var prev = performance.now();
      var tick = function (now) {
        var dt = Math.min(100, Math.max(1, now - prev)); prev = now;
        for (var i = 0; i < list.length; i++) if (list[i].act) list[i].tick(list[i].act, dt);
        /* на компьютере остальные сцены докачиваются заранее, по одной */
        if (!coarse && !saver && list.every(function (S) { return !S.src || S.done || S.dead; })) for (i = 0; i < list.length; i++) if (!list[i].src && !list[i].dead) { list[i].load(); break; }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  };
})();

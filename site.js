/* Ясно · общий скрипт всех страниц. */
(function () {
  'use strict';

  /* ===== Номер WhatsApp для заказов: только цифры, с 7 в начале. ===== */
  var WA_NUMBER = '77472373165';
  var WA_DEFAULT = 'Здравствуйте! Хочу заказать работу. Что нужно: … Срок: …';

  function waLink(text) {
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(text || WA_DEFAULT);
  }
  window.Yasno = { waLink: waLink };

  Array.prototype.forEach.call(document.querySelectorAll('[data-wa]'), function (a) {
    a.href = waLink(a.getAttribute('data-wa-text'));
    a.target = '_blank';
    a.rel = 'noopener';
  });

  /* Меню на телефоне */
  var nav = document.querySelector('.nav');
  var burger = document.querySelector('.nav__burger');
  /* Шапка перекрашивается в цвет раздела, который сейчас под ней,
     и получает подложку, когда страницу прокрутили */
  if (nav) {
    var themed = Array.prototype.slice.call(document.querySelectorAll('[data-theme]'));
    var current = '';
    var always = document.body.hasAttribute('data-nav-solid');
    var tick = false;
    var update = function () {
      tick = false;
      var y = nav.offsetHeight / 2, theme = themed.length ? themed[0].getAttribute('data-theme') : 'ink';
      for (var i = 0; i < themed.length; i++) {
        var r = themed[i].getBoundingClientRect();
        if (r.top <= y && r.bottom > y) theme = themed[i].getAttribute('data-theme');
      }
      if (theme !== current) {
        if (current) nav.classList.remove('t-' + current);
        nav.classList.add('t-' + theme);
        current = theme;
      }
      nav.classList.toggle('nav--solid', always || window.scrollY > 24);
    };
    update();
    window.addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener('resize', update);
  }
  if (nav && burger) {
    burger.addEventListener('click', function () {
      var open = nav.classList.toggle('nav--open');
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('nav--open')) {
        nav.classList.remove('nav--open'); burger.setAttribute('aria-expanded', 'false'); burger.focus();
      }
    });
  }

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Плавная прокрутка с инерцией (Lenis): страница катится мягко, без рывков.
     На телефоне палец и так листает плавно, там Lenis сам не вмешивается. */
  /* Библиотека лежит на чужом сервере, поэтому сайт её не ждёт: сначала показывается
     и работает всё своё, а плавность подключается сама, когда файл скачался.
     Не скачался с первого адреса, пробуем второй. Нет обоих: обычная прокрутка. */
  var smooth = function () {
    if (!window.Lenis) return;
    var lenis = new window.Lenis({ lerp: 0.085, smoothWheel: true });
    var raf = function (t) { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  };
  var loadLenis = function (urls) {
    if (!urls.length) return;
    var s = document.createElement('script');
    s.src = urls[0]; s.async = true;
    s.onload = smooth;
    s.onerror = function () { s.remove(); loadLenis(urls.slice(1)); };
    document.head.appendChild(s);
  };
  if (!reduce && !window.matchMedia('(pointer: coarse)').matches) {
    loadLenis(['https://cdn.jsdelivr.net/npm/lenis@1.1.20/dist/lenis.min.js', 'https://unpkg.com/lenis@1.1.20/dist/lenis.min.js']);
  }

  /* Фото в карточках и в финале медленно приближаются, пока листаешь:
     --vp = где картинка на экране (0 внизу, 1 вверху) */
  var zoomers = Array.prototype.slice.call(document.querySelectorAll('.art__img, .foot__photo'));
  if (zoomers.length && !reduce) {
    var zTick = false;
    var zoom = function () {
      zTick = false;
      var vh = window.innerHeight;
      zoomers.forEach(function (el) {
        var r = el.parentNode.getBoundingClientRect();
        if (r.bottom < -50 || r.top > vh + 50) return;
        var v = (vh - r.top) / (vh + r.height);
        el.style.setProperty('--vp', Math.max(0, Math.min(1, v)).toFixed(3));
      });
    };
    zoom();
    window.addEventListener('scroll', function () { if (!zTick) { zTick = true; requestAnimationFrame(zoom); } }, { passive: true });
    window.addEventListener('resize', zoom);
  }

  /* Вступление на главной: крышка ноутбука открывается сама, слайды вылетают.
     Последний кадр вступления совпадает с первым кадром видео от прокрутки.
     Если браузер не дал проиграть (экономия батареи) или человек уже листает,
     вступление просто не показывается: под ним лежит готовый кадр. */
  var intro = document.querySelector('.film__intro');
  if (intro && !reduce && window.scrollY < 10) {
    var root = document.documentElement;
    var over = false;
    var done = function () { if (over) return; over = true; root.classList.remove('intro-wait'); intro.classList.remove('is-on'); window.removeEventListener('scroll', onMove); setTimeout(function () { intro.pause(); intro.removeAttribute('src'); intro.load(); intro.remove(); }, 400); };  /* недокачанное вступление бросаем, чтобы не мешало главному видео */
    var onMove = function () { if (window.scrollY > 40) done(); };
    var guard = setTimeout(function () { if (!intro.classList.contains('is-on')) done(); }, 2200);
    root.classList.add('intro-wait');
    window.addEventListener('scroll', onMove, { passive: true });
    intro.addEventListener('playing', function () { clearTimeout(guard); intro.classList.add('is-on'); setTimeout(function () { root.classList.remove('intro-wait'); }, 400); });
    intro.addEventListener('ended', done);
    intro.addEventListener('error', done);
    intro.muted = true;
    intro.src = window.matchMedia('(max-width: 860px)').matches ? intro.dataset.srcM : intro.dataset.src;
    var pr = intro.play(); if (pr && pr.catch) pr.catch(done);
  } else if (intro) intro.remove();

  /* Видео под размер окна. Узкое окно: вертикальное видео, широкое: горизонтальное.
     Движок выбирает файл один раз при загрузке, поэтому если окно потом развернули
     (или повернули планшет), вертикальное видео растягивалось и мылилось.
     Здесь следим за шириной и подменяем файл на нужный. */
  var narrow = window.matchMedia('(max-width: 860px)');
  if (window.YasnoSmooth) YasnoSmooth.take();            // плавный показ (smooth.js) забирает сцены себе; что ниже, для старых браузеров
  var clips = Array.prototype.slice.call(document.querySelectorAll('video[data-sc-src-mobile]'));
  clips.forEach(function (v) {
    v._wide = v.getAttribute('data-sc-src');
    v._tall = v.getAttribute('data-sc-src-mobile');
    var fit = function () {
      var want = narrow.matches ? v._tall : v._wide;
      v.setAttribute('data-sc-src-mobile', want);
      if (!v.videoWidth || v._busy) return;                 // ещё не загружено: движок возьмёт нужный сам
      if ((v.videoHeight > v.videoWidth) === narrow.matches) return;
      v._busy = true;
      fetch(want).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then(function (b) {
          var old = v.src;
          v._busy = false;
          v.src = URL.createObjectURL(b);
          if (old.indexOf('blob:') === 0) URL.revokeObjectURL(old);
        })
        .catch(function () { v._busy = false; });
    };
    fit();
    v.addEventListener('loadedmetadata', fit);
    if (narrow.addEventListener) narrow.addEventListener('change', fit); else narrow.addListener(fit);
  });

  if (window.ScrollCraft) { var engine = ScrollCraft.mount(document.body); if (window.YasnoSmooth) YasnoSmooth.run(engine || ScrollCraft.instances[0]); }
  /* высоты секций появились только сейчас: пересчитать цвет шапки */
  requestAnimationFrame(function () { window.dispatchEvent(new Event('resize')); });
})();

/* ==========================================================================
   CPNS Learning - Modul TKP: shell navigasi bersama
   Menyuntikkan ke setiap TKP_M*.html:
     (a) breadcrumb  : Beranda / TKP / Materi TKP / Modul NN
     (b) bar lompat  : chip M00-M07 + tombol kembali ke Materi TKP
     (c) daftar isi  : <details> berisi bagian-bagian modul
     (d) pager bawah : modul sebelumnya / berikutnya / kembali ke daftar isi
     (e) latihan     : umpan balik langsung + skor 1-5 + pembahasan otomatis

   Dimuat via <script src="../assets/modul-tkp-shell.js" defer></script>.
   ========================================================================== */
(function () {
  'use strict';

  var MODULS = [
    { nn: '00', file: 'TKP_M00_Pendahuluan.html', title: 'Pendahuluan: Fondasi Berpikir TKP' },
    { nn: '01', file: 'TKP_M01_Pelayanan_Publik.html', title: 'Pelayanan Publik' },
    { nn: '02', file: 'TKP_M02_Jejaring_Kerja.html', title: 'Jejaring Kerja' },
    { nn: '03', file: 'TKP_M03_Sosial_Budaya.html', title: 'Sosial Budaya' },
    { nn: '04', file: 'TKP_M04_TIK.html', title: 'Teknologi Informasi dan Komunikasi' },
    { nn: '05', file: 'TKP_M05_Profesionalisme.html', title: 'Profesionalisme' },
    { nn: '06', file: 'TKP_M06_Anti_Radikalisme.html', title: 'Anti Radikalisme' },
    { nn: '07', file: 'TKP_M07_Integrasi_Akhir.html', title: 'Integrasi Akhir TKP' }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function currentIndex() {
    var path = (document.location.pathname || '').split('/').pop() || '';
    for (var i = 0; i < MODULS.length; i++) {
      if (MODULS[i].file === path) return i;
    }
    return -1;
  }

  /* ---------- (a) breadcrumb ---------- */
  function buildCrumb(cur) {
    var nav = el('nav', 'cpns-crumb');
    nav.setAttribute('aria-label', 'Remah roti');

    var home = el('a', null, '\u2190 Beranda');
    home.href = '../../../index.html';
    nav.appendChild(home);
    nav.appendChild(el('span', 'sep', '/'));

    var tkp = el('a', null, 'TKP');
    tkp.href = '../../index.html';
    nav.appendChild(tkp);
    nav.appendChild(el('span', 'sep', '/'));

    var list = el('a', null, 'Materi TKP');
    list.href = '../index.html';
    nav.appendChild(list);

    if (cur >= 0) {
      nav.appendChild(el('span', 'sep', '/'));
      nav.appendChild(el('span', 'here', 'Modul ' + MODULS[cur].nn));
    }
    return nav;
  }

  /* ---------- (b) bar lompat modul ---------- */
  function buildJump(cur) {
    var nav = el('nav', 'cpns-jump');
    nav.setAttribute('aria-label', 'Lompat ke modul lain');

    var back = el('a', 'jchip back', '\u2190 Materi TKP');
    back.href = '../index.html';
    back.title = 'Kembali ke daftar materi TKP';
    nav.appendChild(back);

    nav.appendChild(el('span', 'cpns-jump-label', 'Modul'));

    MODULS.forEach(function (m, i) {
      var a = el('a', 'jchip', 'M' + m.nn);
      a.href = m.file;
      a.title = m.title;
      if (i === cur) {
        a.setAttribute('aria-current', 'page');
        a.className += ' active';
      }
      nav.appendChild(a);
    });
    return nav;
  }

  /* ---------- (c) daftar isi ---------- */
  function buildToc() {
    var material = document.querySelector('section.module');
    var latihan = document.getElementById('latihan-soal');
    if (!material && !latihan) return null;

    var items = [];
    if (material) {
      material.querySelectorAll('h3').forEach(function (h, i) {
        if (!h.id) h.id = 'bagian-' + (i + 1);
        items.push({ id: h.id, label: h.textContent.replace(/\s+/g, ' ').trim(), top: true });
      });
    }
    if (latihan) {
      items.push({ id: latihan.id, label: latihan.getAttribute('data-toc-label') || 'Latihan Soal', top: true });
    }

    var det = el('details', 'mod-toc');
    det.id = 'cpns-toc';
    // Modul TKP punya banyak subbagian; buka otomatis hanya jika daftarnya pendek.
    if (items.length && items.length <= 15) det.setAttribute('open', '');
    det.appendChild(el('summary', null, 'Daftar Isi \u2014 ' + items.length + ' bagian'));

    var list = el('nav', 'mod-toc-list');
    list.setAttribute('aria-label', 'Daftar isi modul');
    items.forEach(function (it) {
      var a = el('a', 'mod-toc-link', it.label);
      a.href = '#' + it.id;
      list.appendChild(a);
    });
    det.appendChild(list);
    return det;
  }

  /* ---------- (d) pager bawah ---------- */
  function buildPager(cur) {
    var nav = el('nav', 'cpns-pager');
    nav.setAttribute('aria-label', 'Navigasi modul');

    if (cur > 0) {
      var prev = el('a');
      prev.href = MODULS[cur - 1].file;
      prev.appendChild(el('span', 'dir', '\u2190 Modul sebelumnya'));
      prev.appendChild(el('span', 'nm', 'M' + MODULS[cur - 1].nn + ' \u00b7 ' + MODULS[cur - 1].title));
      nav.appendChild(prev);
    }

    if (cur >= 0 && cur < MODULS.length - 1) {
      var next = el('a', 'next');
      next.href = MODULS[cur + 1].file;
      next.appendChild(el('span', 'dir', 'Modul berikutnya \u2192'));
      next.appendChild(el('span', 'nm', 'M' + MODULS[cur + 1].nn + ' \u00b7 ' + MODULS[cur + 1].title));
      nav.appendChild(next);
    }

    var mid = el('div', 'mid');
    var backTop = el('button', null, '\u2191 Kembali ke atas');
    backTop.type = 'button';
    backTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    mid.appendChild(backTop);

    var toc = el('button', null, 'Daftar isi');
    toc.type = 'button';
    toc.addEventListener('click', function () {
      var d = document.getElementById('cpns-toc');
      if (d) {
        d.open = true;
        d.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    mid.appendChild(toc);

    var home = el('a', null, '\u2190 Materi TKP');
    home.href = '../index.html';
    mid.appendChild(home);

    if (cur >= 0) {
      mid.appendChild(el('span', 'pos', 'Modul ' + MODULS[cur].nn + ' dari ' + MODULS.length));
    }

    nav.appendChild(mid);
    return nav;
  }

  /* ---------- (e) latihan: skor langsung ---------- */
  var LETTERS = 'ABCDE';

  function optLetter(btn, idx) {
    var l = btn.getAttribute('data-option');
    if (!l) {
      var span = btn.querySelector('.opt__letter, .letter');
      l = span ? span.textContent : '';
    }
    l = (l || '').replace(/[^A-Za-z]/g, '').toUpperCase();
    return l || LETTERS.charAt(idx) || '';
  }

  function closestOpt(node, root) {
    while (node && node !== root) {
      if (node.classList && node.classList.contains('opt')) return node;
      node = node.parentNode;
    }
    return null;
  }

  function exerciseKey(ex) {
    var answers = ex.querySelectorAll('.reveal .answer');
    for (var i = 0; i < answers.length; i++) {
      var t = (answers[i].textContent || '').replace(/\s+/g, ' ');
      var m = t.match(/Jawaban\s*:?\s*([A-E])(?![A-Za-z])/i);
      if (m) return m[1].toUpperCase();
    }
    var scope = ex.querySelector('.reveal .reveal__inner') || ex.querySelector('.reveal');
    if (scope) {
      var all = (scope.textContent || '').replace(/\s+/g, ' ');
      var m2 = all.match(/jawaban(?:nya)?\s*(?:adalah|:)\s*([A-E])(?![A-Za-z])/i);
      if (m2) return m2[1].toUpperCase();
    }
    return null;
  }

  function optScore(btn) {
    var n = Number(btn.getAttribute('data-poin'));
    if (!n) {
      var s = btn.querySelector('.opt__score');
      n = s ? Number((s.textContent || '').trim()) : 0;
    }
    return n || 0;
  }

  function updateStats() {
    var card = document.getElementById('latihan-soal');
    if (!card) return;
    var exercises = card.querySelectorAll('.exercise');
    var total = exercises.length;
    var answered = 0;
    var score = 0;
    exercises.forEach(function (ex) {
      if (ex.getAttribute('data-answered') === '1') {
        answered++;
        score += Number(ex.getAttribute('data-score')) || 0;
      }
    });
    var a = card.querySelector('[data-stat="answered"]');
    var s = card.querySelector('[data-stat="score"]');
    if (a) a.textContent = answered + '/' + total + ' terjawab';
    if (s) s.textContent = score + '/' + (total * 5) + ' poin';
  }

  function initQuiz(ex) {
    var opts = Array.prototype.slice.call(ex.querySelectorAll('.opt'));
    if (!opts.length) return;

    var options = ex.querySelector('.options');
    var reveal = ex.querySelector('details.reveal');

    var fb = el('div', 'quiz-feedback');
    fb.hidden = true;
    fb.setAttribute('role', 'status');
    fb.setAttribute('aria-live', 'polite');
    if (reveal) ex.insertBefore(fb, reveal);
    else if (options && options.parentNode) options.parentNode.insertBefore(fb, options.nextSibling);
    else ex.appendChild(fb);

    ex.addEventListener('click', function (e) {
      var btn = closestOpt(e.target, ex);
      if (!btn) return;

      if (ex.getAttribute('data-answered') === '1') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      ex.setAttribute('data-answered', '1');
      ex.classList.add('is-answered');

      var idx = opts.indexOf(btn);
      var picked = optLetter(btn, idx < 0 ? 0 : idx);
      var pickedScore = optScore(btn);
      var key = exerciseKey(ex);
      ex.setAttribute('data-score', String(pickedScore));

      if (key) {
        var keyBtn = null;
        opts.forEach(function (o, i) {
          if (optLetter(o, i) === key) {
            o.classList.add('is-correct');
            keyBtn = o;
          }
        });
        var keyScore = keyBtn ? optScore(keyBtn) : 5;

        if (picked === key) {
          fb.className = 'quiz-feedback ok';
          fb.innerHTML = '<b>Tepat.</b> Skor <span class="qfb-score">' + pickedScore + '/5</span>. ' +
            'Kunci jawaban: <b>' + key + '</b> (skor ' + keyScore + ').';
        } else if (pickedScore === 4) {
          btn.classList.add('is-partial');
          fb.className = 'quiz-feedback near';
          fb.innerHTML = '<b>Hampir tepat.</b> Pilihan Anda bernilai <span class="qfb-score">4/5</span>. ' +
            'Kunci jawaban: <b>' + key + '</b> (skor ' + keyScore + ').';
        } else {
          btn.classList.add('is-wrong');
          fb.className = 'quiz-feedback bad';
          fb.innerHTML = '<b>Belum tepat.</b> Pilihan Anda bernilai <span class="qfb-score">' +
            pickedScore + '/5</span>. Kunci jawaban: <b>' + key + '</b> (skor ' + keyScore + ').';
        }
      } else {
        fb.className = 'quiz-feedback';
        fb.innerHTML = 'Jawaban dikunci. Silakan baca pembahasan di bawah.';
      }
      fb.hidden = false;

      // Langsung tampilkan kunci, analisis tiap opsi, dan pembahasan.
      ex.querySelectorAll('details.reveal').forEach(function (d) { d.open = true; });
      updateStats();
    }, true);
  }

  function initReset() {
    var btn = document.getElementById('latihan-reset');
    if (!btn) return;
    btn.addEventListener('click', function () {
      document.querySelectorAll('#latihan-soal .exercise').forEach(function (ex) {
        ex.removeAttribute('data-answered');
        ex.removeAttribute('data-score');
        ex.classList.remove('is-answered');
        ex.querySelectorAll('.opt').forEach(function (o) {
          o.classList.remove('is-correct', 'is-wrong', 'is-partial');
        });
        var fb = ex.querySelector('.quiz-feedback');
        if (fb) {
          fb.hidden = true;
          fb.className = 'quiz-feedback';
          fb.innerHTML = '';
        }
        ex.querySelectorAll('details.reveal').forEach(function (d) { d.open = false; });
      });
      updateStats();
      var first = document.querySelector('#latihan-soal .exercise');
      if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function init() {
    var wrap = document.querySelector('.wrap');
    if (!wrap) return;
    var cur = currentIndex();
    var header = document.querySelector('header.top');

    if (header) {
      var crumb = buildCrumb(cur);
      header.after(crumb);
      var jump = buildJump(cur);
      crumb.after(jump);
      var toc = buildToc();
      if (toc) jump.after(toc);
    } else {
      var toc2 = buildToc();
      if (toc2) wrap.insertBefore(toc2, wrap.firstChild);
    }

    // Pager harus berada di dalam .wrap agar lebarnya sama dengan konten.
    wrap.appendChild(buildPager(cur));

    document.querySelectorAll('#latihan-soal section.exercise').forEach(initQuiz);
    initReset();
    updateStats();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

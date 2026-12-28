#!/usr/bin/env node
/**
 * CPNS Learning — pemeriksa integrasi materi & sinkronisasi.
 *
 * Jalankan setelah menimpa/menambah file materi, sebelum commit/push:
 *   node scripts/verify-site.mjs
 *
 * Memeriksa hal-hal yang mudah hilang saat file materi ditimpa:
 * - tag sync.js tepat satu kali di homepage dan tiap halaman materi
 * - tombol "← Beranda" relatif ke root, normal-flow, di luar <header>
 * - key localStorage lama masih ada di file materi terkait
 * - TRACKED_KEYS & pola pageKeys() di assets/js/sync.js
 * - URL kategori & card TIU mengarah ke file yang benar
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const errors = [];
const passes = [];
let warnings = 0;

function rel(full) {
  return path.relative(ROOT, full).split(path.sep).join('/');
}

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function ok(msg) {
  passes.push(msg);
}

function fail(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings += 1;
  console.log('WARN  ' + msg);
}

function walkHtml(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHtml(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(full);
  }
  return out;
}

function syncScriptTags(html) {
  return [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']*assets\/js\/sync\.js)["'][^>]*>/gi)].map((m) => ({
    index: m.index,
    src: m[1],
  }));
}

function hasKeyLiteral(html, key) {
  return html.includes(`'${key}'`) || html.includes(`"${key}"`) || html.includes('`' + key + '`');
}

// Key localStorage yang wajib dipertahankan saat file materi ditimpa.
const MATERIAL_KEYS = {
  'materi/twk/kuasai_twk_cpns_2026_panduan_utuh_latihan_mandiri.html': [
    'twk_mastery_v3',
    'twk_b7_quiz_v64',
    'twk_bedah_idx_v1',
    'twk_bedah_orders_v1',
    'twk_b1_sila_tipis_v7',
    'twk_b1_sila_tipis_idx_v7',
    'twk_b1_sila_tipis_order_v1',
  ],
  'materi/tkp/kuasai_tkp_cpns_panduan_utuh_latihan_mandiri.html': [
    'tkp_mastery_v2_state',
  ],
  'materi/tiu/fondasi_numerik.html': ['numerik_foundation_v1'],
  'materi/tiu/tiu_kecukupan_data_v4_0_kurikulum_lengkap_20_paket_bank_soal_400_soal.html': [
    'tiu_kd_v3_state',
    'tiu_kd_m19_checks',
    'tiu_kd_scratch',
  ],
  'materi/tiu/mental_math_adventure.html': ['mental_math_adventure_v6'],
  'materi/tiu/visual_novel_misteri_logika_apin_the_detective.html': [
    'vn_misteri_logika_v6',
    'vn_font_scale_v24',
  ],
};

const ALL_TRACKED_KEYS = [
  'numerik_foundation_v1',
  'mental_math_adventure_v6',
  'tiu_kd_v3_state',
  'tiu_kd_m19_checks',
  'tiu_kd_scratch',
  'twk_mastery_v3',
  'twk_b7_quiz_v64',
  'twk_bedah_idx_v1',
  'twk_bedah_orders_v1',
  'twk_b1_sila_tipis_v7',
  'twk_b1_sila_tipis_idx_v7',
  'twk_b1_sila_tipis_order_v1',
  'tkp_mastery_v2_state',
  'vn_misteri_logika_v6',
  'vn_font_scale_v24',
];

// 1) Homepage
{
  const html = read('index.html');
  const tags = syncScriptTags(html);
  const bodyClose = html.toLowerCase().lastIndexOf('</body>');
  const expected = 'assets/js/sync.js';
  if (tags.length !== 1) {
    fail(`index.html: tag sync.js harus tepat 1, ditemukan ${tags.length}`);
  } else if (tags[0].src !== expected) {
    fail(`index.html: src sync.js harus "${expected}", ditemukan "${tags[0].src}"`);
  } else if (bodyClose !== -1 && tags[0].index > bodyClose) {
    fail('index.html: tag sync.js harus sebelum </body>');
  } else {
    ok('index.html: tag sync.js tepat 1 dengan path benar');
  }
}

// 2) Halaman kategori (materi/**/index.html) tidak boleh memuat sync.js
{
  const categoryPages = walkHtml(path.join(ROOT, 'materi')).filter(
    (full) => path.basename(full).toLowerCase() === 'index.html'
  );
  let allOk = true;
  for (const full of categoryPages) {
    const r = rel(full);
    const tags = syncScriptTags(read(r));
    if (tags.length !== 0) {
      fail(`${r}: halaman kategori tidak boleh memuat sync.js (ditemukan ${tags.length})`);
      allOk = false;
    }
  }
  if (allOk) ok(`${categoryPages.length} halaman kategori: tidak memuat sync.js`);
}

// 3) Halaman materi
{
  const materialPages = walkHtml(path.join(ROOT, 'materi')).filter(
    (full) => path.basename(full).toLowerCase() !== 'index.html'
  );
  const known = new Set(Object.keys(MATERIAL_KEYS));

  for (const full of materialPages) {
    const r = rel(full);
    const html = read(r);
    const depth = r.split('/').length - 1;
    const prefix = '../'.repeat(depth);

    // Tag sync
    const tags = syncScriptTags(html);
    const expectedSrc = `${prefix}assets/js/sync.js`;
    const bodyClose = html.toLowerCase().lastIndexOf('</body>');
    if (tags.length !== 1) {
      fail(`${r}: tag sync.js harus tepat 1, ditemukan ${tags.length}`);
    } else if (tags[0].src !== expectedSrc) {
      fail(`${r}: src sync.js harus "${expectedSrc}", ditemukan "${tags[0].src}"`);
    } else if (bodyClose !== -1 && tags[0].index > bodyClose) {
      fail(`${r}: tag sync.js harus sebelum </body>`);
    } else if (bodyClose === -1) {
      fail(`${r}: tidak menemukan </body>`);
    } else {
      ok(`${r}: tag sync.js tepat 1 (${expectedSrc})`);
    }

    // Tombol Beranda
    const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
    const expectedHref = `${prefix}index.html`;
    const backCandidates = anchors.filter((m) => {
      const hrefMatch = m[1].match(/\bhref=["']([^"']+)["']/i);
      if (!hrefMatch || hrefMatch[1] !== expectedHref) return false;
      const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
      return text.includes('beranda') || /aria-label=["'][^"']*beranda/i.test(m[1]);
    });
    if (backCandidates.length === 0) {
      fail(`${r}: tombol ← Beranda (href="${expectedHref}") tidak ditemukan`);
    } else {
      const headerMatch = html.match(/<header\b[\s\S]*?<\/header>/i);
      const headerStart = headerMatch ? headerMatch.index : -1;
      const headerEnd = headerMatch ? headerMatch.index + headerMatch[0].length : -1;
      let backOk = false;
      for (const c of backCandidates) {
        const styleMatch = c[1].match(/\bstyle=["']([^"']*)["']/i);
        const style = styleMatch ? styleMatch[1] : '';
        const positioned = /position\s*:\s*(fixed|absolute)/i.test(style);
        const insideHeader =
          headerStart !== -1 && c.index >= headerStart && c.index < headerEnd;
        if (!positioned && !insideHeader) {
          backOk = true;
          break;
        }
      }
      if (!backOk) {
        fail(`${r}: tombol ← Beranda harus normal-flow (bukan fixed/absolute) dan di luar <header>`);
      } else {
        ok(`${r}: tombol ← Beranda normal-flow ke ${expectedHref}`);
      }
    }

    // Key localStorage
    if (known.has(r)) {
      const missing = MATERIAL_KEYS[r].filter((key) => !hasKeyLiteral(html, key));
      if (missing.length) {
        fail(`${r}: key localStorage hilang/berubah: ${missing.join(', ')}`);
      } else {
        ok(`${r}: key localStorage lengkap (${MATERIAL_KEYS[r].join(', ')})`);
      }
    } else {
      warn(
        `${r}: halaman materi baru terdeteksi. Daftarkan key localStorage-nya di TRACKED_KEYS + pageKeys() (assets/js/sync.js), lalu tambahkan path & key-nya ke MATERIAL_KEYS di scripts/verify-site.mjs.`
      );
    }
  }
}

// 4) assets/js/sync.js
{
  const js = read('assets/js/sync.js');
  const trackedMatch = js.match(/var\s+TRACKED_KEYS\s*=\s*\[([\s\S]*?)\];/);
  if (!trackedMatch) {
    fail('assets/js/sync.js: array TRACKED_KEYS tidak ditemukan');
  } else {
    const tracked = [...trackedMatch[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    const missing = ALL_TRACKED_KEYS.filter((key) => !tracked.includes(key));
    if (missing.length) {
      fail(`assets/js/sync.js: TRACKED_KEYS kehilangan key: ${missing.join(', ')}`);
    } else {
      ok(`assets/js/sync.js: TRACKED_KEYS memuat semua ${ALL_TRACKED_KEYS.length} key yang diwajibkan`);
    }
  }

  const pagePatterns = [
    'function isHomePage',
    'function pageKeys',
    'tiu_kecukupan_data',
    'fondasi_numerik',
    'mental_math_adventure',
    'visual_novel_misteri_logika',
    'kuasai_twk',
    'kuasai_tkp',
  ];
  const missingPatterns = pagePatterns.filter((p) => !js.includes(p));
  if (missingPatterns.length) {
    fail(`assets/js/sync.js: pola pageKeys()/isHomePage() hilang: ${missingPatterns.join(', ')}`);
  } else {
    ok('assets/js/sync.js: isHomePage() & pola pageKeys() lengkap');
  }
  if (/if\s*\(\s*isHomePage\(\)\s*\)\s*buildUI\(\)/.test(js)) {
    ok('assets/js/sync.js: UI hanya dirender di homepage');
  } else {
    fail('assets/js/sync.js: buildUI() harus hanya dipanggil di homepage (if (isHomePage()) buildUI())');
  }
}

// 5) data/categories.json & card TIU
{
  let categories;
  try {
    categories = JSON.parse(read('data/categories.json')).categories;
    if (!Array.isArray(categories) || categories.length === 0) {
      fail('data/categories.json: categories kosong/tidak valid');
      categories = [];
    } else {
      ok(`data/categories.json: JSON valid (${categories.length} kategori)`);
    }
  } catch (e) {
    fail(`data/categories.json: JSON tidak valid — ${e.message}`);
    categories = [];
  }
  let urlsOk = true;
  for (const c of categories) {
    if (!c || typeof c.url !== 'string' || !c.url) {
      fail(`data/categories.json: kategori "${c && c.name}" tidak punya url`);
      urlsOk = false;
      continue;
    }
    const target = path.join(ROOT, c.url);
    if (!fs.existsSync(target)) {
      fail(`data/categories.json: url tidak ditemukan -> ${c.url}`);
      urlsOk = false;
    }
  }
  if (urlsOk && categories.length) ok('data/categories.json: semua url kategori ada');

  const tiuPath = 'materi/tiu/index.html';
  if (fs.existsSync(path.join(ROOT, tiuPath))) {
    const html = read(tiuPath);
    const cardHrefs = [...html.matchAll(/<a\b[^>]*class=["'][^"']*\bmateri-card\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>/gi)].map(
      (m) => m[1]
    );
    let cardsOk = true;
    for (const href of cardHrefs) {
      const target = path.join(ROOT, 'materi/tiu', href);
      if (!fs.existsSync(target)) {
        fail(`${tiuPath}: card href tidak ditemukan -> ${href}`);
        cardsOk = false;
      }
    }
    const mustHave = [
      'fondasi_numerik.html',
      'tiu_kecukupan_data_v4_0_kurikulum_lengkap_20_paket_bank_soal_400_soal.html',
      'mental_math_adventure.html',
      'visual_novel_misteri_logika_apin_the_detective.html',
    ];
    const missingCards = mustHave.filter((h) => !cardHrefs.includes(h));
    if (missingCards.length) {
      fail(`${tiuPath}: card TIU hilang: ${missingCards.join(', ')}`);
      cardsOk = false;
    }
    if (cardsOk) ok(`${tiuPath}: ${cardHrefs.length} card TIU valid`);
  }
}

// Ringkasan
console.log('');
for (const p of passes) console.log('PASS  ' + p);
if (errors.length) {
  console.log('');
  for (const e of errors) console.log('FAIL  ' + e);
}
console.log('');
console.log(`Ringkasan: ${passes.length} lolos, ${errors.length} gagal, ${warnings} peringatan.`);
if (errors.length) process.exitCode = 1;

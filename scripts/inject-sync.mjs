#!/usr/bin/env node
/**
 * CPNS Learning — deploy build minimal.
 *
 * Hanya menyalin situs ke dist/ lalu menyisipkan SATU tag script
 * assets/js/sync.js sebelum </body> di homepage dan setiap halaman materi.
 * Halaman kategori (materi/<kategori>/index.html) tidak diberi tag.
 * Tidak mengubah struktur/isi HTML dan tidak menyentuh file sumber.
 *
 * Jalankan lokal: node scripts/inject-sync.mjs
 */

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const ROOT_EXCLUDES = new Set([
  '.git',
  '.github',
  '.sixth',
  'dist',
  'scripts',
  'node_modules',
  '.gitignore',
]);

async function copySite(src, dest) {
  await mkdir(dest, { recursive: true });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (src === ROOT && ROOT_EXCLUDES.has(entry.name)) continue;
    if (entry.name === '.git') continue;
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copySite(from, to);
    else if (entry.isFile()) await cp(from, to);
  }
}

async function walkHtml(dir, out = []) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walkHtml(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) out.push(full);
  }
  return out;
}

function insertBeforeBodyEnd(html, snippet) {
  const lower = html.toLowerCase();
  const bodyClose = lower.lastIndexOf('</body>');
  if (bodyClose !== -1) return html.slice(0, bodyClose) + snippet + '\n' + html.slice(bodyClose);
  const htmlClose = lower.lastIndexOf('</html>');
  if (htmlClose !== -1) return html.slice(0, htmlClose) + snippet + '\n' + html.slice(htmlClose);
  return html + '\n' + snippet + '\n';
}

async function main() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  await copySite(ROOT, DIST);

  const files = [
    path.join(DIST, 'index.html'), // homepage: tempat tombol/panel Sinkron
    ...(await walkHtml(path.join(DIST, 'materi'))),
  ];
  const injected = [];

  for (const file of files) {
    const rel = path.relative(DIST, file).split(path.sep).join('/');
    const baseName = path.basename(file).toLowerCase();
    const isRootHome = rel.toLowerCase() === 'index.html';
    if (!isRootHome && baseName === 'index.html') continue; // halaman kategori tidak perlu sync

    const dir = path.posix.dirname(rel);
    const depth = dir === '.' ? 0 : dir.split('/').filter(Boolean).length;
    const prefix = '../'.repeat(depth);

    let html = await readFile(file, 'utf8');
    if (/assets\/js\/sync\.js/.test(html) || /data-cpns-sync/.test(html)) continue;

    html = insertBeforeBodyEnd(
      html,
      `<script src="${prefix}assets/js/sync.js" data-cpns-sync defer></script>`
    );
    await writeFile(file, html, 'utf8');
    injected.push(rel);
  }

  console.log(`Build selesai -> ${path.relative(ROOT, DIST)}/`);
  console.log(`Tag sync disisipkan ke ${injected.length} halaman (homepage/materi):`);
  for (const rel of injected) console.log(`  - ${rel}`);
}

main().catch((err) => {
  console.error('Build gagal:', err);
  process.exitCode = 1;
});

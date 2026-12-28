/* ============================================================
   CPNS Learning — sync.js
   Sinkronisasi progress belajar antar perangkat lewat
   Firebase Realtime Database (REST) + kode sinkron.

   Cara pakai pengguna:
   1. Di beranda → tombol "Sinkron" → "Buat kode sinkron baru".
   2. Di HP buka beranda → "Sinkron" → masukkan kode → Hubungkan.
   3. Setelah terhubung, semua halaman materi yang memuat script
      ini ikut tersinkron otomatis (tanpa tombol di halaman materi).

   Data dienkripsi AES-GCM di browser memakai kode sinkron.
   Script ini tidak mengubah data materi; hanya membaca/menulis
   localStorage pada key yang terdaftar di TRACKED_KEYS.
   ============================================================ */

(function () {
  "use strict";

  if (window.__cpnsSyncLoaded) return;
  window.__cpnsSyncLoaded = true;

  var DATABASE_URL = "https://materi-cpns-ae9da-default-rtdb.asia-southeast1.firebasedatabase.app";

  var CODE_KEY = "cpns_sync_code";
  var META_KEY = "cpns_sync_meta_v1";
  var RELOAD_GUARD_KEY = "cpns_sync_reload_guard";

  // Key progress yang disinkronkan (sengaja tanpa gambar coretan tiu_coret_v2_*).
  var TRACKED_KEYS = [
    "numerik_foundation_v1",
    "mental_math_adventure_v6",
    "tiu_kd_v3_state",
    "tiu_kd_m19_checks",
    "tiu_kd_scratch",
    "twk_mastery_v3",
    "twk_b7_quiz_v64",
    "twk_bedah_idx_v1",
    "twk_bedah_orders_v1",
    "twk_b1_sila_tipis_v7",
    "twk_b1_sila_tipis_idx_v7",
    "twk_b1_sila_tipis_order_v1",
    "tkp_mastery_v2_state",
    "vn_misteri_logika_v6",
    "vn_font_scale_v24"
  ];

  var POLL_MS = 700;
  var PUSH_DEBOUNCE_MS = 600;
  var PULL_INTERVAL_MS = 25000;

  var code = readStoredCode();
  var localTs = loadMeta().localTs || {};
  var keyCache = { code: null, promise: null };

  var snapshot = readTracked();
  var dirty = {};
  var pushing = false;
  var pulling = false;
  var pushTimer = null;
  var engineStarted = false;
  var ui = null;
  var statusMsg = "";
  var statusIsError = false;

  function hasCrypto() {
    return !!(window.crypto && window.crypto.subtle && window.TextEncoder && window.TextDecoder);
  }

  function safeGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }

  function safeSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  function safeRemove(k) {
    try { localStorage.removeItem(k); } catch (e) {}
  }

  function readTracked() {
    var out = {};
    TRACKED_KEYS.forEach(function (k) { out[k] = safeGet(k); });
    return out;
  }

  function readStoredCode() {
    var v = safeGet(CODE_KEY);
    if (!v) return "";
    return normalizeCode(v);
  }

  function normalizeCode(value) {
    return String(value == null ? "" : value).trim().toUpperCase();
  }

  function loadMeta() {
    try {
      var raw = safeGet(META_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === "object" && parsed.localTs && typeof parsed.localTs === "object") {
        return parsed;
      }
    } catch (e) {}
    return { localTs: {} };
  }

  function saveMeta() {
    try { safeSet(META_KEY, JSON.stringify({ localTs: localTs })); } catch (e) {}
  }

  /* ---------- Page helpers ---------- */

  function isHomePage() {
    var p = "";
    try { p = window.location.pathname.toLowerCase(); } catch (e) {}
    if (p.indexOf("/materi/") !== -1 || p.indexOf("/assets/") !== -1) return false;
    return p === "" || p === "/" || p.charAt(p.length - 1) === "/" || /\/index\.html?$/.test(p);
  }

  function pageKeys() {
    var p = "";
    try { p = window.location.pathname.toLowerCase(); } catch (e) {}
    // Beranda tidak menyimpan progress materi; jangan reload beranda saat
    // remote mengubah key. Semua key tetap diterapkan ke localStorage.
    if (isHomePage()) return [];
    if (p.indexOf("tiu_kecukupan_data") !== -1) {
      return ["tiu_kd_v3_state", "tiu_kd_m19_checks", "tiu_kd_scratch"];
    }
    if (p.indexOf("fondasi_numerik") !== -1) return ["numerik_foundation_v1"];
    if (p.indexOf("mental_math_adventure") !== -1) return ["mental_math_adventure_v6"];
    if (p.indexOf("visual_novel_misteri_logika") !== -1) {
      return ["vn_misteri_logika_v6", "vn_font_scale_v24"];
    }
    if (p.indexOf("kuasai_twk") !== -1) {
      return [
        "twk_mastery_v3", "twk_b7_quiz_v64",
        "twk_bedah_idx_v1", "twk_bedah_orders_v1",
        "twk_b1_sila_tipis_v7", "twk_b1_sila_tipis_idx_v7", "twk_b1_sila_tipis_order_v1"
      ];
    }
    if (p.indexOf("kuasai_tkp") !== -1) return ["tkp_mastery_v2_state"];
    return TRACKED_KEYS.slice();
  }

  function isCurrentPageKey(k) {
    return pageKeys().indexOf(k) !== -1;
  }

  function reloadSoon() {
    var last = 0;
    try { last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0); } catch (e) {}
    if (Date.now() - last < 4000) return;
    try { sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now())); } catch (e) {}
    window.setTimeout(function () {
      window.location.reload();
    }, 350);
  }

  /* ---------- Crypto ---------- */

  function deriveKey(syncCode) {
    if (keyCache.code === syncCode && keyCache.promise) return keyCache.promise;
    keyCache.code = syncCode;
    keyCache.promise = window.crypto.subtle
      .importKey("raw", new TextEncoder().encode(syncCode), "PBKDF2", false, ["deriveKey"])
      .then(function (baseKey) {
        return window.crypto.subtle.deriveKey(
          {
            name: "PBKDF2",
            salt: new TextEncoder().encode("cpns-learning-sync-v1"),
            iterations: 120000,
            hash: "SHA-256"
          },
          baseKey,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"]
        );
      });
    return keyCache.promise;
  }

  function bytesToBase64(bytes) {
    var bin = "";
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      var slice = bytes.subarray(i, i + chunk);
      bin += String.fromCharCode.apply(null, slice);
    }
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    var bin = atob(b64);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function encryptText(key, text) {
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    return window.crypto.subtle
      .encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(text))
      .then(function (ct) {
        return {
          iv: bytesToBase64(iv),
          d: bytesToBase64(new Uint8Array(ct))
        };
      });
  }

  function decryptRecord(key, rec) {
    if (!rec || typeof rec.iv !== "string" || typeof rec.d !== "string") {
      return Promise.reject(new Error("Data sinkron tidak valid"));
    }
    return window.crypto.subtle
      .decrypt(
        { name: "AES-GCM", iv: base64ToBytes(rec.iv) },
        key,
        base64ToBytes(rec.d)
      )
      .then(function (buf) {
        return new TextDecoder().decode(buf);
      });
  }

  /* ---------- Firebase REST ---------- */

  function syncUrl(syncCode, suffix) {
    return DATABASE_URL.replace(/\/+$/, "") +
      "/sync/" + encodeURIComponent(syncCode) + suffix;
  }

  function request(method, url, body, useKeepalive) {
    var opts = {
      method: method,
      cache: "no-store",
      headers: {}
    };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    if (useKeepalive) opts.keepalive = true;

    return fetch(url, opts).then(function (res) {
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new Error("Akses database ditolak. Periksa Rules Firebase (/sync).");
        }
        throw new Error("HTTP " + res.status);
      }
      return res.text().then(function (txt) {
        if (!txt) return null;
        try { return JSON.parse(txt); } catch (e) { return null; }
      });
    });
  }

  function generateCode() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var rand = new Uint32Array(8);
    window.crypto.getRandomValues(rand);
    var s = "";
    for (var i = 0; i < rand.length; i++) s += chars.charAt(rand[i] % chars.length);
    return "CPNS-" + s.slice(0, 4) + "-" + s.slice(4, 8);
  }

  /* ---------- Push / Pull ---------- */

  function schedulePush(delay) {
    if (!code) return;
    if (pushTimer) window.clearTimeout(pushTimer);
    pushTimer = window.setTimeout(function () {
      pushTimer = null;
      pushDirty(false);
    }, typeof delay === "number" ? delay : PUSH_DEBOUNCE_MS);
  }

  function hasDirty() {
    return Object.keys(dirty).some(function (k) { return !!dirty[k]; });
  }

  function pollLocalChanges() {
    if (!code) return false;
    var changed = false;
    var now = Date.now();
    TRACKED_KEYS.forEach(function (k) {
      var raw = safeGet(k);
      if (raw !== snapshot[k]) {
        snapshot[k] = raw;
        localTs[k] = now;
        dirty[k] = true;
        changed = true;
      }
    });
    if (changed) {
      saveMeta();
      schedulePush();
    }
    return changed;
  }

  function pushDirty(useKeepalive) {
    if (!code) return Promise.resolve();
    if (pushing) {
      schedulePush(300);
      return Promise.resolve();
    }
    var keys = Object.keys(dirty).filter(function (k) {
      return dirty[k] && TRACKED_KEYS.indexOf(k) !== -1;
    });
    if (!keys.length) return Promise.resolve();

    pushing = true;
    var currentCode = code;
    var sentTs = {};
    var sentRaw = readTracked();

    keys.forEach(function (k) {
      sentTs[k] = localTs[k] || Date.now();
      localTs[k] = sentTs[k];
    });
    saveMeta();

    var work = deriveKey(currentCode).then(function (key) {
      return Promise.all(keys.map(function (k) {
        var raw = sentRaw[k];
        var u = sentTs[k];
        var url = syncUrl(currentCode, "/keys/" + encodeURIComponent(k) + ".json");
        if (raw === null || raw === undefined) {
          return request("PUT", url, { u: u, del: true }, useKeepalive).then(function () {
            if (localTs[k] === u) delete dirty[k];
          });
        }
        return encryptText(key, raw).then(function (enc) {
          return request("PUT", url, { u: u, iv: enc.iv, d: enc.d }, useKeepalive).then(function () {
            if (localTs[k] === u) delete dirty[k];
          });
        });
      }));
    });

    return work
      .then(function () {
        if (code !== currentCode) return;
        saveMeta();
        setStatus("Tersinkron " + new Date().toLocaleTimeString("id-ID"));
      })
      .catch(function (err) {
        if (code !== currentCode) return;
        setStatus("Gagal mengirim progress: " + err.message + " (akan dicoba lagi)", true);
        schedulePush(5000);
      })
      .then(function () {
        pushing = false;
        if (code && hasDirty()) schedulePush(1200);
      });
  }

  function pullRemote(fromUser) {
    if (!code || pulling) return Promise.resolve(false);
    pulling = true;
    var currentCode = code;

    return request("GET", syncUrl(currentCode, "/keys.json"))
      .then(function (remote) {
        if (code !== currentCode) return false;
        var hadRemoteKeys = !!remote && typeof remote === "object";
        if (!hadRemoteKeys) remote = {};
        return deriveKey(currentCode).then(function (key) {
          var changedCurrentPage = false;
          var anyApplied = false;
          var job = Promise.resolve();

          TRACKED_KEYS.forEach(function (k) {
            var rec = remote[k];
            job = job.then(function () {
              if (code !== currentCode) return null;
              if (!rec || typeof rec !== "object") {
                // Progress lokal yang belum ada di cloud ikut diunggah.
                if (safeGet(k) !== null && !dirty[k]) dirty[k] = true;
                return null;
              }
              var localU = Number(localTs[k] || 0);
              var remoteU = Number(rec.u || 0);
              if (!(remoteU > localU)) {
                // Jika local timestamp lebih baru tapi belum terkirim, kirim ulang.
                if (srcHasLocalNewer(remoteU, k)) {
                  dirty[k] = true;
                }
                return null;
              }
              if (rec.del) {
                var localRaw = safeGet(k);
                if (localPending(k, remoteU, localRaw)) return null;
                if (localRaw !== null) {
                  safeRemove(k);
                  anyApplied = true;
                  if (isCurrentPageKey(k)) changedCurrentPage = true;
                }
                snapshot[k] = null;
                localTs[k] = remoteU;
                delete dirty[k];
                return null;
              }
              return decryptRecord(key, rec).then(function (raw) {
                if (code !== currentCode) return;
                var localNow = safeGet(k);
                if (localPending(k, remoteU, localNow)) return;
                if (localNow !== raw) {
                  safeSet(k, raw);
                  anyApplied = true;
                  if (isCurrentPageKey(k)) changedCurrentPage = true;
                }
                snapshot[k] = raw;
                localTs[k] = remoteU;
                delete dirty[k];
              }).catch(function () {
                // Record korup / kode salah; jangan hancurkan data lokal.
                setStatus("Sebagian data sinkron tidak bisa dibaca (kode berbeda?).", true);
              });
            });
          });

          return job.then(function () {
            if (code !== currentCode) return false;
            saveMeta();
            if (hasDirty()) schedulePush(400);
            if (anyApplied) {
              if (changedCurrentPage) {
                setStatus("Progress diperbarui dari perangkat lain. Memuat ulang...");
                reloadSoon();
              } else {
                setStatus("Progress dari perangkat lain diterapkan.");
              }
            } else if (fromUser) {
              if (hasDirty()) setStatus("Mengunggah progress lokal...");
              else setStatus(hadRemoteKeys ? "Progress sudah paling baru." : "Belum ada data tersimpan di kode ini.");
            }
            return anyApplied;
          });
        });
      })
      .catch(function (err) {
        if (code !== currentCode) return false;
        setStatus("Gagal menarik progress: " + err.message, true);
        return false;
      })
      .then(function (result) {
        pulling = false;
        return result;
      });
  }

  function localPending(k, remoteU, rawNow) {
    var localU = Number(localTs[k] || 0);
    if (dirty[k] || localU > remoteU) return true;
    if (rawNow !== snapshot[k]) {
      // Ada perubahan lokal yang belum tercatat (mis. dari tab lain);
      // jangan ditimpa data remote, kirim perubahan lokal ini.
      snapshot[k] = rawNow;
      localTs[k] = Math.max(Date.now(), localU, remoteU + 1);
      dirty[k] = true;
      saveMeta();
      return true;
    }
    return false;
  }

  function srcHasLocalNewer(remoteU, k) {
    var localU = Number(localTs[k] || 0);
    if (!(localU > remoteU)) return false;
    var raw = safeGet(k);
    if (raw === null && remoteU === 0) return false;
    if (raw === snapshot[k] && !dirty[k]) {
      // Perubahan lokal yang lebih baru dari cloud (mis. hasil restore).
      return true;
    }
    return false;
  }

  /* ---------- Create / Join / Disconnect ---------- */

  function createSync() {
    if (!hasCrypto()) {
      setStatus("Sinkron butuh HTTPS (GitHub Pages) atau localhost.", true);
      return Promise.resolve();
    }
    if (!code) setStatus("Membuat kode sinkron...");

    var newCode = generateCode();
    var now = Date.now();
    var all = readTracked();

    return request("GET", syncUrl(newCode, "/meta.json"))
      .then(function (existing) {
        if (existing) {
          newCode = generateCode();
          return request("GET", syncUrl(newCode, "/meta.json")).then(function () {});
        }
        return null;
      })
      .then(function () {
        return deriveKey(newCode).then(function (key) {
          var tasks = [
            request("PUT", syncUrl(newCode, "/meta.json"), { v: 1, createdAt: now })
          ];
          var timestamps = {};
          TRACKED_KEYS.forEach(function (k) {
            var raw = all[k];
            if (raw === null) return;
            timestamps[k] = now;
            tasks.push(
              encryptText(key, raw).then(function (enc) {
                return request(
                  "PUT",
                  syncUrl(newCode, "/keys/" + encodeURIComponent(k) + ".json"),
                  { u: now, iv: enc.iv, d: enc.d }
                );
              })
            );
          });
          return Promise.all(tasks).then(function () {
            return timestamps;
          });
        });
      })
      .then(function (timestamps) {
        code = newCode;
        localTs = timestamps;
        dirty = {};
        snapshot = readTracked();
        saveMeta();
        safeSet(CODE_KEY, code);
        updateUI();
        setStatus("Sinkron aktif. Masukkan kode ini di perangkat lain.");
        startSyncEngine();
      })
      .catch(function (err) {
        code = "";
        setStatus("Gagal membuat kode sinkron: " + err.message, true);
        updateUI();
      });
  }

  function joinSync(inputCode) {
    if (!hasCrypto()) {
      setStatus("Sinkron butuh HTTPS (GitHub Pages) atau localhost.", true);
      return Promise.resolve();
    }
    var candidate = normalizeCode(inputCode);
    if (!candidate || candidate.length < 6) {
      setStatus("Masukkan kode sinkron yang valid.", true);
      return Promise.resolve();
    }
    setStatus("Menghubungkan ke kode " + candidate + "...");

    return request("GET", syncUrl(candidate, "/meta.json"))
      .then(function (meta) {
        if (!meta) throw new Error("Kode tidak ditemukan. Periksa kembali kode dari perangkat lain.");
        return deriveKey(candidate);
      })
      .then(function (key) {
        return request("GET", syncUrl(candidate, "/keys.json")).then(function (remote) {
          remote = remote && typeof remote === "object" ? remote : {};
          var changedCurrentPage = false;
          var anyApplied = false;
          var localOnly = [];
          var newLocalTs = {};
          var job = Promise.resolve();

          TRACKED_KEYS.forEach(function (k) {
            var rec = remote[k];
            if (!rec) {
              if (safeGet(k) !== null) localOnly.push(k);
              return;
            }
            job = job.then(function () {
              if (rec.del) {
                if (safeGet(k) !== null) {
                  safeRemove(k);
                  anyApplied = true;
                  if (isCurrentPageKey(k)) changedCurrentPage = true;
                }
                snapshot[k] = null;
                newLocalTs[k] = Number(rec.u || 0);
                return null;
              }
              return decryptRecord(key, rec).then(function (raw) {
                if (safeGet(k) !== raw) {
                  safeSet(k, raw);
                  anyApplied = true;
                  if (isCurrentPageKey(k)) changedCurrentPage = true;
                }
                snapshot[k] = raw;
                newLocalTs[k] = Number(rec.u || 0);
              }).catch(function () {
                throw new Error("Kode tidak cocok dengan data di database.");
              });
            });
          });

          return job.then(function () {
            localTs = newLocalTs;
            code = candidate;
            dirty = {};
            saveMeta();
            safeSet(CODE_KEY, code);

            // Progress lokal yang belum ada di cloud ikut diunggah agar tidak hilang.
            var now = Date.now();
            localOnly.forEach(function (k) {
              localTs[k] = now;
              dirty[k] = true;
            });
            saveMeta();
            snapshot = readTracked();
            updateUI();
            startSyncEngine();

            var tail = localOnly.length ? pushDirty(false) : Promise.resolve();
            return tail.then(function () {
              if (anyApplied && changedCurrentPage) {
                setStatus("Terhubung! Memuat ulang dengan progress terbaru...");
                reloadSoon();
              } else {
                setStatus("Terhubung! Progress akan tersinkron otomatis.");
              }
            });
          });
        });
      })
      .catch(function (err) {
        setStatus("Gagal menghubungkan: " + err.message, true);
      });
  }

  function disconnectSync() {
    if (!code) return;
    try {
      if (!window.confirm("Putuskan sinkronisasi di perangkat ini? Progress lokal tetap aman, tetapi perubahan baru tidak lagi dikirim ke perangkat lain.")) {
        return;
      }
    } catch (e) {}
    code = "";
    dirty = {};
    safeRemove(CODE_KEY);
    saveMeta();
    updateUI();
    setStatus("Sinkron dinonaktifkan di perangkat ini.");
  }

  /* ---------- Backup / Restore ---------- */

  function exportBackup() {
    var all = readTracked();
    var keys = {};
    TRACKED_KEYS.forEach(function (k) {
      if (all[k] !== null) keys[k] = all[k];
    });
    var payload = {
      app: "CPNS Learning",
      version: 1,
      exportedAt: new Date().toISOString(),
      keys: keys
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var d = new Date();
    function pad(n) { return String(n).padStart(2, "0"); }
    a.href = url;
    a.download = "cpns-progress-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + ".json";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
    setStatus("Backup diunduh.");
  }

  function importBackupFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result || ""));
        var keys = data && data.keys;
        if (!keys || typeof keys !== "object") throw new Error("Format backup tidak dikenali.");
        var changed = false;
        var now = Date.now();
        TRACKED_KEYS.forEach(function (k) {
          if (typeof keys[k] === "string") {
            safeSet(k, keys[k]);
            localTs[k] = now;
            dirty[k] = true;
            changed = true;
          }
        });
        if (!changed) throw new Error("Tidak ada data progress yang cocok di backup.");
        saveMeta();
        snapshot = readTracked();
        var done = code ? pushDirty(false) : Promise.resolve();
        done.then(function () {
          setStatus("Backup dipulihkan. Memuat ulang...");
          window.setTimeout(function () { window.location.reload(); }, 450);
        });
      } catch (err) {
        setStatus("Gagal memulihkan backup: " + err.message, true);
      }
    };
    reader.onerror = function () {
      setStatus("Gagal membaca file backup.", true);
    };
    reader.readAsText(file);
  }

  /* ---------- UI ---------- */

  function setStatus(msg, isError) {
    statusMsg = msg || "";
    statusIsError = !!isError;
    if (ui && ui.status) {
      ui.status.textContent = statusMsg;
      ui.status.className = "cpns-sync-status" +
        (statusIsError ? " is-error" : "") +
        (statusMsg ? " is-visible" : "");
    }
  }

  function updateUI() {
    if (!ui) return;
    var connected = !!code;
    ui.fab.classList.toggle("is-on", connected);
    ui.fab.setAttribute("title", connected ? "Sinkron aktif: " + code : "Sinkronisasi antar perangkat");
    ui.noCode.hidden = connected;
    ui.hasCode.hidden = !connected;
    if (connected) {
      ui.code.textContent = code;
    }
    if (ui.status) {
      ui.status.textContent = statusMsg || "";
      ui.status.className = "cpns-sync-status" +
        (statusIsError ? " is-error" : "") +
        (statusMsg ? " is-visible" : "");
    }
  }

  function copyCode() {
    if (!code) return;
    var showCopied = function () {
      try { setStatus("Kode disalin: " + code); } catch (e) {}
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(showCopied).catch(function () {
        fallbackCopy();
      });
    } else {
      fallbackCopy();
    }
    function fallbackCopy() {
      try {
        var ta = document.createElement("textarea");
        ta.value = code;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        showCopied();
      } catch (e) {
        setStatus("Salin kode secara manual: " + code);
      }
    }
  }

  function injectStyle() {
    if (document.getElementById("cpns-sync-style")) return;
    var style = document.createElement("style");
    style.id = "cpns-sync-style";
    style.textContent = [
      "#cpns-sync-fab{position:fixed;right:16px;bottom:18px;z-index:2147483000;display:inline-flex;align-items:center;gap:7px;padding:9px 14px;border-radius:999px;border:1px solid rgba(15,23,42,.16);background:#ffffff;color:#1e293b;font:700 13px/1.2 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;box-shadow:0 8px 24px rgba(15,23,42,.18);cursor:pointer;}",
      "#cpns-sync-fab:hover{background:#f8fafc;}",
      "#cpns-sync-fab .cpns-sync-dot{width:9px;height:9px;border-radius:50%;background:#94a3b8;flex:none;}",
      "#cpns-sync-fab.is-on .cpns-sync-dot{background:#16a34a;}",
      "#cpns-sync-modal[hidden]{display:none;}",
      "#cpns-sync-modal{position:fixed;inset:0;z-index:2147483001;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;}",
      ".cpns-sync-backdrop{position:absolute;inset:0;background:rgba(15,23,42,.55);}",
      ".cpns-sync-card{position:relative;z-index:1;width:min(440px,calc(100vw - 28px));max-height:calc(100vh - 40px);overflow:auto;margin:6vh auto 0;background:#ffffff;color:#1e293b;border-radius:14px;box-shadow:0 20px 60px rgba(15,23,42,.35);padding:18px 18px 16px;text-align:left;}",
      ".cpns-sync-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;}",
      ".cpns-sync-head h2{margin:0;font-size:17px;line-height:1.3;color:#0f172a;}",
      ".cpns-sync-close{appearance:none;border:0;background:transparent;font-size:24px;line-height:1;color:#64748b;cursor:pointer;padding:2px 6px;border-radius:8px;}",
      ".cpns-sync-close:hover{background:#f1f5f9;color:#0f172a;}",
      ".cpns-sync-card p{margin:0 0 10px;font-size:13px;line-height:1.55;color:#334155;}",
      ".cpns-sync-hint{color:#64748b !important;font-size:12px !important;}",
      ".cpns-sync-btn{appearance:none;border:1px solid #cbd5e1;background:#ffffff;color:#0f172a;border-radius:9px;padding:9px 12px;font:600 13px/1.25 inherit;cursor:pointer;}",
      ".cpns-sync-btn:hover{background:#f8fafc;}",
      ".cpns-sync-btn.primary{background:#2b3a67;border-color:#2b3a67;color:#ffffff;}",
      ".cpns-sync-btn.primary:hover{background:#22305a;}",
      ".cpns-sync-btn[disabled]{opacity:.6;cursor:wait;}",
      ".cpns-sync-row{display:flex;gap:8px;align-items:stretch;flex-wrap:wrap;}",
      ".cpns-sync-row input[type=text]{flex:1 1 190px;min-width:0;border:1px solid #cbd5e1;border-radius:9px;padding:9px 10px;font:600 13px/1.2 inherit;letter-spacing:.03em;text-transform:uppercase;color:#0f172a;background:#ffffff;}",
      ".cpns-sync-or{display:flex;align-items:center;gap:10px;margin:12px 0;color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.08em;}",
      ".cpns-sync-or::before,.cpns-sync-or::after{content:'';height:1px;background:#e2e8f0;flex:1;}",
      ".cpns-sync-codebox{display:flex;align-items:center;gap:8px;justify-content:space-between;border:1px dashed #94a3b8;border-radius:10px;padding:10px 12px;margin:0 0 10px;background:#f8fafc;}",
      ".cpns-sync-codebox code{font:700 15px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.04em;color:#0f172a;word-break:break-all;}",
      ".cpns-sync-status{display:none;margin:10px 0 0;padding:8px 10px;border-radius:8px;background:#f1f5f9;color:#334155;font-size:12px;line-height:1.45;word-break:break-word;}",
      ".cpns-sync-status.is-visible{display:block;}",
      ".cpns-sync-status.is-error{background:#fef2f2;color:#b91c1c;}",
      ".cpns-sync-card hr{border:0;border-top:1px solid #e2e8f0;margin:14px 0 12px;}",
      ".cpns-sync-row.btns > .cpns-sync-btn{flex:1 1 auto;}",
      "@media (max-width:768px){#cpns-sync-fab{bottom:16px;right:12px;padding:8px 12px;}}",
      "@media print{#cpns-sync-fab,#cpns-sync-modal{display:none !important;}}"
    ].join("");
    (document.head || document.documentElement).appendChild(style);
  }

  function buildUI() {
    injectStyle();

    var fab = document.createElement("button");
    fab.id = "cpns-sync-fab";
    fab.type = "button";
    fab.setAttribute("aria-haspopup", "dialog");
    fab.setAttribute("aria-controls", "cpns-sync-modal");
    fab.innerHTML = '<span class="cpns-sync-dot" aria-hidden="true"></span><span>Sinkron</span>';

    var modal = document.createElement("div");
    modal.id = "cpns-sync-modal";
    modal.hidden = true;
    modal.innerHTML = [
      '<div class="cpns-sync-backdrop" data-cpns-sync-close></div>',
      '<div class="cpns-sync-card" role="dialog" aria-modal="true" aria-labelledby="cpns-sync-title">',
      '  <div class="cpns-sync-head">',
      '    <h2 id="cpns-sync-title">Sinkronisasi Semua Materi</h2>',
      '    <button type="button" class="cpns-sync-close" data-cpns-sync-close aria-label="Tutup">&times;</button>',
      '  </div>',
      '  <div id="cpns-sync-no-code">',
      '    <p>Progress belajar semua materi tersimpan di perangkat ini. Untuk menyinkronkan PC dan HP, buat kode di salah satu perangkat lalu masukkan kode yang sama di perangkat lain. Cukup sekali, setelah itu progress TWK, TIU, dan TKP tersinkron otomatis.</p>',
      '    <button type="button" id="cpns-sync-create" class="cpns-sync-btn primary">Buat kode sinkron baru</button>',
      '    <div class="cpns-sync-or">atau</div>',
      '    <label for="cpns-sync-input" class="cpns-sync-hint" style="display:block;margin-bottom:6px;">Masukkan kode dari perangkat lain:</label>',
      '    <div class="cpns-sync-row">',
      '      <input type="text" id="cpns-sync-input" placeholder="CPNS-XXXX-XXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">',
      '      <button type="button" id="cpns-sync-join" class="cpns-sync-btn">Hubungkan</button>',
      '    </div>',
      '  </div>',
      '  <div id="cpns-sync-has-code" hidden>',
      '    <p>Kode sinkron perangkat ini:</p>',
      '    <div class="cpns-sync-codebox">',
      '      <code id="cpns-sync-code"></code>',
      '      <button type="button" id="cpns-sync-copy" class="cpns-sync-btn">Salin</button>',
      '    </div>',
      '    <p class="cpns-sync-hint">Buka beranda CPNS Learning di HP/perangkat lain, klik tombol Sinkron, lalu masukkan kode di atas. Setelah terhubung, progress semua materi otomatis tersinkron dua arah.</p>',
      '    <div class="cpns-sync-row btns">',
      '      <button type="button" id="cpns-sync-now" class="cpns-sync-btn primary">Sinkronkan sekarang</button>',
      '      <button type="button" id="cpns-sync-disconnect" class="cpns-sync-btn">Putuskan perangkat ini</button>',
      '    </div>',
      '  </div>',
      '  <div id="cpns-sync-status" class="cpns-sync-status" role="status" aria-live="polite"></div>',
      '  <hr>',
      '  <p class="cpns-sync-hint">Cadangan manual (opsional, untuk berjaga-jaga):</p>',
      '  <div class="cpns-sync-row btns">',
      '    <button type="button" id="cpns-sync-export" class="cpns-sync-btn">Unduh backup</button>',
      '    <button type="button" id="cpns-sync-import-btn" class="cpns-sync-btn">Pulihkan backup</button>',
      '    <input type="file" id="cpns-sync-import" accept=".json,application/json" hidden>',
      '  </div>',
      '</div>'
    ].join("");

    document.body.appendChild(fab);
    document.body.appendChild(modal);

    ui = {
      fab: fab,
      modal: modal,
      noCode: modal.querySelector("#cpns-sync-no-code"),
      hasCode: modal.querySelector("#cpns-sync-has-code"),
      code: modal.querySelector("#cpns-sync-code"),
      input: modal.querySelector("#cpns-sync-input"),
      status: modal.querySelector("#cpns-sync-status"),
      createBtn: modal.querySelector("#cpns-sync-create"),
      joinBtn: modal.querySelector("#cpns-sync-join"),
      copyBtn: modal.querySelector("#cpns-sync-copy"),
      nowBtn: modal.querySelector("#cpns-sync-now"),
      disconnectBtn: modal.querySelector("#cpns-sync-disconnect"),
      exportBtn: modal.querySelector("#cpns-sync-export"),
      importBtn: modal.querySelector("#cpns-sync-import-btn"),
      importInput: modal.querySelector("#cpns-sync-import")
    };

    function setBusy(isBusy) {
      [ui.createBtn, ui.joinBtn, ui.nowBtn].forEach(function (b) {
        if (b) b.disabled = !!isBusy;
      });
    }

    fab.addEventListener("click", function () {
      modal.hidden = false;
      updateUI();
      try { if (!code) ui.input.focus(); } catch (e) {}
    });

    modal.addEventListener("click", function (e) {
      var t = e.target;
      if (t && (t.hasAttribute("data-cpns-sync-close") || (t.closest && t.closest("[data-cpns-sync-close]")))) {
        modal.hidden = true;
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !modal.hidden) modal.hidden = true;
    });

    ui.createBtn.addEventListener("click", function () {
      setBusy(true);
      createSync().then(function () { setBusy(false); });
    });

    ui.joinBtn.addEventListener("click", function () {
      setBusy(true);
      joinSync(ui.input.value).then(function () { setBusy(false); });
    });

    ui.input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        ui.joinBtn.click();
      }
    });

    ui.copyBtn.addEventListener("click", copyCode);

    ui.nowBtn.addEventListener("click", function () {
      setBusy(true);
      setStatus("Menyinkronkan...");
      pollLocalChanges();
      var p = pushDirty(false).then(function () { return pullRemote(true); });
      p.then(function () { setBusy(false); });
    });

    ui.disconnectBtn.addEventListener("click", disconnectSync);

    ui.exportBtn.addEventListener("click", exportBackup);

    ui.importBtn.addEventListener("click", function () {
      ui.importInput.value = "";
      ui.importInput.click();
    });

    ui.importInput.addEventListener("change", function () {
      var file = ui.importInput.files && ui.importInput.files[0];
      if (file) importBackupFile(file);
    });

    updateUI();
  }

  /* ---------- Init & loops ---------- */

  function onVisibleOrFocus() {
    if (!code) return;
    pollLocalChanges();
    pullRemote(false);
  }

  function startSyncEngine() {
    if (engineStarted || !code) return;
    engineStarted = true;

    snapshot = readTracked();
    window.setTimeout(function () {
      if (code) pullRemote(false);
    }, 400);
    window.setInterval(function () {
      pollLocalChanges();
    }, POLL_MS);
    window.setInterval(function () {
      if (code && !document.hidden) pullRemote(false);
    }, PULL_INTERVAL_MS);

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) onVisibleOrFocus();
    });
    window.addEventListener("focus", onVisibleOrFocus);
    window.addEventListener("online", onVisibleOrFocus);
    window.addEventListener("pagehide", function () {
      pollLocalChanges();
      if (code && hasDirty()) pushDirty(true);
    });
  }

  function init() {
    // Tombol & panel Sinkron hanya tampil di beranda. Halaman materi tetap
    // memuat script ini tanpa UI agar progress semua materi ikut tersinkron.
    if (isHomePage()) buildUI();

    if (!hasCrypto()) {
      setStatus("Sinkron butuh HTTPS (GitHub Pages) atau localhost.", true);
    }

    if (code) {
      startSyncEngine();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

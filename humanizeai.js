#!/usr/bin/env node
/**
 * Name : HumanizeAI Scraper (humanizeai.com AI Humanizer)
 * Owner : Zane
 * SL : https://whatsapp.com/channel/0029VbBe2Xt1t90gnNzfxc1F
 * Base Web : https://humanizeai(.)com
 * Type : Scraper
 * Function : ya gitu deh
 * Note : error fix sendiri.
 *        Zero dependency npm — Node built-in + curl.
 *        Bypass / anti-bot + quota rotation
 */

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DOH = "https://cloudflare-dns.com/dns-query";

const SITE = "https://humanizeai.com";
const BACKEND = "https://humanizeai-backend-thbr.onrender.com/api/v1";
const SUPA_URL = "https://jxvmnzmnnlqwlgcaxjql.supabase.co";
const SUPA_ANON =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp4dm1uem1ubmxxd2xnY2F4anFsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MjgwMjM5MzksImV4cCI6MjA0MzU5OTkzOX0.wiG802b_Rz96QGDGA51GJjNuby7d4wlV1NsgKhuxKMA";

const MIN_WORDS = 30;
const FREE_WORD_LIMIT = 1500;
const MODES = new Set(["clean", "deeper", "basic"]);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(HERE, ".cache");
const SESSION_FILE = path.join(CACHE_DIR, "humanizeai_session.json");
const PROXY_FILE = path.join(CACHE_DIR, "humanizeai_proxies.txt");

const PROXY_SOURCES = [
  "https://api.proxyscrape.com/v2/?request=displayproxies&protocol=http&timeout=4000&country=all&ssl=all&anonymity=all",
  "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
  "https://raw.githubusercontent.com/monosans/proxy-list/main/proxies/http.txt",
];

let DEBUG = false;
let ROTATE = true;

/* ---------- basic IO ---------- */
function die(msg) {
  process.stderr.write(`error: ${msg}\n`);
  process.exit(1);
}
function out(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + "\n");
}
function dlog(...a) {
  if (DEBUG) process.stderr.write(a.join(" ") + "\n");
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function ensureCache() {
  if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
}

/* ---------- HTTP via curl ---------- */
function curlRaw(url, opts = {}) {
  const {
    timeout = 20, method = "GET", body, headers = {}, retries = 1,
    proxy = null, extraArgs = [],
  } = opts;
  const run = (useDoh) => {
    const args = ["-s", "-m", String(timeout), "--http1.1", "--compressed", "-L", "--max-redirs", "4",
      "-A", UA, "-w", "\n__CURL_CODE__%{http_code}"];
    if (useDoh) args.push("--doh-url", DOH);
    if (proxy) args.push("--proxy", proxy);
    for (const [k, v] of Object.entries(headers)) args.push("-H", `${k}: ${v}`);
    if (method !== "GET") args.push("-X", method);
    if (body != null) {
      if (!headers["Content-Type"] && !headers["content-type"]) {
        args.push("-H", "Content-Type: application/json");
      }
      args.push("--data-binary", body);
    }
    args.push(...extraArgs, url);
    const r = spawnSync("curl", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    const raw = r.stdout || "";
    const m = raw.match(/\n__CURL_CODE__(\d{3})$/);
    const hdrIdx = raw.lastIndexOf("\n__CURL_HEADERS__");
    return {
      code: m ? Number(m[1]) : 0,
      body: m ? raw.slice(0, m.index) : raw,
      status: r.status ?? 0,
      stderr: r.stderr || "",
      headersRaw: "",
    };
  };
  // capture headers via -D when needed — separate lightweight call for rate-limit
  let r = run(false);
  if (r.code === 0 || r.status !== 0) r = run(true);
  if ((r.code === 0 || r.status !== 0) && retries > 1) {
    for (let i = 1; i < retries; i++) {
      const wait = 600 * i + Math.floor(Math.random() * 300);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
      r = run(true);
      if (r.code !== 0 && r.status === 0) break;
    }
  }
  return r;
}

function curlWithHeaders(url, opts = {}) {
  const {
    timeout = 25, method = "GET", body, headers = {}, proxy = null,
  } = opts;
  const tmp = path.join(CACHE_DIR, `_h_${randomBytes(4).toString("hex")}.txt`);
  const run = (useDoh) => {
    const args = ["-s", "-m", String(timeout), "--http1.1", "--compressed", "-L", "--max-redirs", "4",
      "-A", UA, "-D", tmp, "-o", "-", "-w", "\n__CURL_CODE__%{http_code}"];
    if (useDoh) args.push("--doh-url", DOH);
    if (proxy) args.push("--proxy", proxy);
    for (const [k, v] of Object.entries(headers)) args.push("-H", `${k}: ${v}`);
    if (method !== "GET") args.push("-X", method);
    if (body != null) {
      if (!headers["Content-Type"] && !headers["content-type"]) {
        args.push("-H", "Content-Type: application/json");
      }
      args.push("--data-binary", body);
    }
    args.push(url);
    const r = spawnSync("curl", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    const raw = r.stdout || "";
    const m = raw.match(/\n__CURL_CODE__(\d{3})$/);
    let hdrs = "";
    try { hdrs = fs.readFileSync(tmp, "utf8"); } catch { /* ignore */ }
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    const h = {};
    for (const line of hdrs.split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) h[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    return {
      code: m ? Number(m[1]) : 0,
      body: m ? raw.slice(0, m.index) : raw,
      status: r.status ?? 0,
      stderr: r.stderr || "",
      headers: h,
    };
  };
  let r = run(false);
  if (r.code === 0 || r.status !== 0) r = run(true);
  return r;
}

function curlHead(url, { proxy = null, timeout = 15 } = {}) {
  const args = ["-s", "-m", String(timeout), "--http1.1", "-I", "-L", "--max-redirs", "3",
    "-A", UA, "-w", "\n__META__%{http_code}"];
  if (proxy) args.push("--proxy", proxy);
  args.push(url);
  const r = spawnSync("curl", args, { encoding: "utf8", maxBuffer: 1024 * 1024 });
  const raw = r.stdout || "";
  const idx = raw.lastIndexOf("__META__");
  if (idx < 0) return { code: 0 };
  return { code: Number(raw.slice(idx + 8).trim()) || 0 };
}

/* ---------- proxy pool ---------- */
function loadCachedProxies() {
  try {
    return fs.readFileSync(PROXY_FILE, "utf8")
      .split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch { return []; }
}
function saveProxies(list) {
  ensureCache();
  fs.writeFileSync(PROXY_FILE, [...new Set(list)].join("\n") + "\n");
}
async function fetchProxies() {
  const found = [];
  for (const src of PROXY_SOURCES) {
    const r = curlRaw(src, { timeout: 20, retries: 1 });
    if (r.code === 200 && r.body) {
      for (const line of r.body.split(/\r?\n/)) {
        const p = line.trim();
        if (/^\d{1,3}(\.\d{1,3}){3}:\d{2,5}$/.test(p)) found.push(p);
      }
      dlog(`[proxy] ${src} -> ${found.length} total`);
      if (found.length >= 30) break;
    }
  }
  if (found.length) saveProxies(found);
  return found.length ? [...new Set(found)] : loadCachedProxies();
}

function pickProxy(pool, idx) {
  if (!pool.length) return null;
  return pool[idx % pool.length];
}

/* ---------- session / account ---------- */
function loadSession() {
  try {
    const s = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
    if (s && s.access_token && s.user_id) return s;
  } catch { /* ignore */ }
  return null;
}
function saveSession(s) {
  ensureCache();
  fs.writeFileSync(SESSION_FILE, JSON.stringify(s, null, 2));
}
function clearSession() {
  try { fs.unlinkSync(SESSION_FILE); } catch { /* ignore */ }
}

function parseJwtExp(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof p.exp === "number" ? p.exp : 0;
  } catch { return 0; }
}

async function refreshSession(s, proxy) {
  const body = JSON.stringify({ refresh_token: s.refresh_token });
  const r = curlRaw(`${SUPA_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST", body, proxy,
    headers: { apikey: SUPA_ANON, "Content-Type": "application/json", Origin: SITE },
  });
  if (r.code !== 200 || !r.body) return null;
  try {
    const d = JSON.parse(r.body);
    if (!d.access_token) return null;
    const ns = {
      ...s,
      access_token: d.access_token,
      refresh_token: d.refresh_token || s.refresh_token,
      expires_at: d.expires_at || 0,
    };
    saveSession(ns);
    return ns;
  } catch { return null; }
}

async function createAccount(proxy) {
  const email = `z${Date.now()}${randomBytes(3).toString("hex")}@example.com`;
  const password = `Zp${randomBytes(12).toString("hex")}!A1`;
  const r = curlRaw(`${SUPA_URL}/auth/v1/signup`, {
    method: "POST",
    body: JSON.stringify({ email, password }),
    proxy,
    headers: {
      apikey: SUPA_ANON,
      "Content-Type": "application/json",
      Origin: SITE,
    },
  });
  dlog(`[signup] http=${r.code} ${email}`);
  if (r.code !== 200 || !r.body) {
    const msg = (r.body || r.stderr || "signup gagal").slice(0, 200);
    die(`supabase signup gagal: ${msg}`);
  }
  let d;
  try { d = JSON.parse(r.body); } catch { die("signup response bukan JSON"); }
  if (!d.access_token || !d.user || !d.user.id) {
    die(`signup tanpa token: ${JSON.stringify(d).slice(0, 200)}`);
  }

  // bypass email verification (RLS: user update own profile)
  const patch = curlRaw(`${SUPA_URL}/rest/v1/profiles?id=eq.${d.user.id}`, {
    method: "PATCH",
    body: JSON.stringify({ is_email_verified: true }),
    proxy,
    headers: {
      apikey: SUPA_ANON,
      Authorization: `Bearer ${d.access_token}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
      Origin: SITE,
    },
  });
  dlog(`[verify-patch] http=${patch.code}`);

  const s = {
    email,
    user_id: d.user.id,
    access_token: d.access_token,
    refresh_token: d.refresh_token || "",
    expires_at: d.expires_at || 0,
    created_at: new Date().toISOString(),
    words_used: 0,
    proxy: proxy || null,
  };
  saveSession(s);
  return s;
}

async function ensureSession(proxy) {
  let s = loadSession();
  if (!s) return createAccount(proxy);
  const exp = parseJwtExp(s.access_token);
  const now = Math.floor(Date.now() / 1000);
  if (exp && now >= exp - 60) {
    dlog("[session] token expired -> refresh");
    const ns = await refreshSession(s, proxy);
    if (ns) return ns;
    clearSession();
    return createAccount(proxy);
  }
  return s;
}

/* ---------- API calls ---------- */
function getLimits(s, proxy) {
  const r = curlWithHeaders(`${BACKEND}/limits/limits-validation`, {
    headers: { "Access-Token": s.access_token, Origin: SITE },
    proxy,
  });
  if (r.code !== 200) return { error: r.body || `http ${r.code}`, code: r.code };
  try { return JSON.parse(r.body); } catch { return { error: "bad limits json" }; }
}

function isRateLimited(r) {
  if (r.code === 429) return true;
  const rem = r.headers && r.headers["x-ratelimit-remaining"];
  if (rem !== undefined && Number(rem) <= 0 && r.code !== 200) return true;
  const b = (r.body || "").toLowerCase();
  return r.code === 429 || b.includes("rate limit") || b.includes("too many requests");
}

function isWordLimit(r) {
  if (r.code !== 200) {
    try {
      const d = JSON.parse(r.body || "{}");
      if (d.details && d.details.is_limit_exceeded) return true;
      const m = (d.message || "").toLowerCase();
      if (m.includes("word limit") || m.includes("plan's word")) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function isNeedVerify(r) {
  try {
    const d = JSON.parse(r.body || "{}");
    return !!(d.details && d.details.requires_email_verification);
  } catch { return false; }
}

function analyze(s, text, mode, proxy) {
  const payload = { text };
  if (mode && mode !== "basic") payload.mode = mode;
  else if (mode) payload.mode = mode;
  return curlWithHeaders(`${BACKEND}/humanize/analyze`, {
    method: "POST",
    body: JSON.stringify(payload),
    headers: {
      "Content-Type": "application/json",
      "Access-Token": s.access_token,
      Origin: SITE,
      Referer: `${SITE}/`,
    },
    proxy,
    timeout: 45,
  });
}

function detect(s, text, proxy) {
  return curlWithHeaders(`${BACKEND}/ai-detector/detect`, {
    method: "POST",
    body: JSON.stringify({ text }),
    headers: {
      "Content-Type": "application/json",
      "Access-Token": s.access_token,
      Origin: SITE,
    },
    proxy,
    timeout: 45,
  });
}

function plagiarism(s, text, proxy) {
  return curlWithHeaders(`${BACKEND}/humanize/check`, {
    method: "POST",
    body: JSON.stringify({ text }),
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      "Access-Token": s.access_token,
      Origin: SITE,
    },
    proxy,
    timeout: 70,
  });
}

function parseSse(body) {
  const events = [];
  const lines = (body || "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw) continue;
    try { events.push(JSON.parse(raw)); } catch { /* skip */ }
  }
  const summary = events.find((e) => e && e.complete !== undefined) || null;
  const sentences = events.filter((e) => e && e.sentence !== undefined && e.matches !== undefined);
  return { summary, sentences, event_count: events.length };
}

function countWords(t) {
  const s = String(t || "").trim();
  if (!s) return 0;
  return s.split(/\s+/).filter(Boolean).length;
}

/* ---------- rotation orchestration ---------- */
async function withRotation(fn, label) {
  // Prefer direct connection. Proxy only after rate-limit / net fail.
  let proxyPool = [];
  let proxyIdx = 0;
  let usingProxy = null;
  let accountRotations = 0;
  let proxyRotations = 0;
  let s = await ensureSession(null);
  let lastErr = null;
  let directFails = 0;

  for (let attempt = 0; attempt < 16; attempt++) {
    const proxy = usingProxy;
    const exp = parseJwtExp(s.access_token);
    const now = Math.floor(Date.now() / 1000);
    if (exp && now >= exp - 60) {
      const ns = await refreshSession(s, proxy);
      if (ns) s = ns;
      else { s = await createAccount(proxy); accountRotations++; }
    }

    const r = await fn(s, proxy);
    dlog(`[${label}] attempt=${attempt} http=${r.code} proxy=${proxy || "-"} status=${r.status}`);

    if (r.code === 200) {
      return { r, s, proxy, accountRotations, proxyRotations, proxyPool };
    }

    if (isWordLimit(r) && ROTATE) {
      dlog(`[${label}] word limit -> rotate account`);
      s = await createAccount(proxy);
      accountRotations++;
      lastErr = r;
      await sleep(150);
      continue;
    }

    if (isNeedVerify(r) && ROTATE) {
      dlog(`[${label}] needs verify -> re-patch`);
      const patch = curlRaw(`${SUPA_URL}/rest/v1/profiles?id=eq.${s.user_id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_email_verified: true }),
        proxy,
        timeout: 15,
        headers: {
          apikey: SUPA_ANON,
          Authorization: `Bearer ${s.access_token}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
          Origin: SITE,
        },
      });
      if (patch.code >= 200 && patch.code < 300) {
        lastErr = r;
        continue;
      }
      s = await createAccount(proxy);
      accountRotations++;
      lastErr = r;
      continue;
    }

    if (r.code === 401 && ROTATE) {
      dlog(`[${label}] 401 -> new account`);
      clearSession();
      s = await createAccount(proxy);
      accountRotations++;
      lastErr = r;
      continue;
    }

    const netFail = r.code === 0 || r.status !== 0;
    const rate = isRateLimited(r) || netFail;

    if (rate && ROTATE) {
      // switch to / rotate proxy
      if (!proxyPool.length) {
        proxyPool = await fetchProxies();
        proxyIdx = Math.floor(Math.random() * Math.max(proxyPool.length, 1));
      }
      if (proxyPool.length) {
        proxyIdx++;
        usingProxy = pickProxy(proxyPool, proxyIdx);
        proxyRotations++;
        dlog(`[${label}] rate/net -> proxy ${usingProxy}`);
        lastErr = r;
        await sleep(250);
        continue;
      }
      const reset = Number((r.headers || {})["x-ratelimit-reset"] || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      const waitSec = reset > nowSec ? Math.min(reset - nowSec + 1, 25) : 8;
      dlog(`[${label}] wait ${waitSec}s`);
      await sleep(waitSec * 1000);
      lastErr = r;
      continue;
    }

    // unexpected fail on direct: one retry then maybe proxy
    if (!usingProxy && directFails < 2) {
      directFails++;
      lastErr = r;
      await sleep(300);
      continue;
    }

    lastErr = r;
    if (r.code === 400 && !isWordLimit(r) && !isNeedVerify(r)) break;
    if (r.code >= 400 && r.code !== 429 && r.code !== 401 && r.code !== 403 && r.code !== 503) break;
    await sleep(300);
  }

  const msg = lastErr && lastErr.body ? lastErr.body.slice(0, 400) : "gagal setelah rotasi";
  die(`${label} gagal: ${msg}`);
}

/* ---------- help ---------- */
function help() {
  out({
    ok: 1,
    credit: "Zane",
    usage: [
      'node humanizeai.js "Teks AI minimal 30 kata untuk di-humanize..."',
      "node humanizeai.js --file input.txt --mode deeper",
      'node humanizeai.js --detect "text..."',
      'node humanizeai.js --plag "text..."',
      "node humanizeai.js --probe",
      "node humanizeai.js --help",
    ],
    examples: [
      'node humanizeai.js "Artificial intelligence has transformed modern technology in remarkable ways over the past decade. Many companies now use machine learning models to automate complex tasks that once required human intervention."',
      'node humanizeai.js --file draft.txt --mode deeper --full',
      'node humanizeai.js --detect "In recent years AI writing tools have become increasingly common across many industries worldwide."',
      "node humanizeai.js --probe",
    ],
    flags: {
      "--mode <m>": "clean | deeper | basic (default basic)",
      "--file <p>": "baca teks input dari file",
      "--detect": "AI detector (bukan humanize)",
      "--plag": "Plagiarism check (SSE)",
      "--probe": "cek site + session + limits saja",
      "--full": "sertakan limits + meta lengkap",
      "--no-rotate": "matikan rotasi akun/proxy",
      "--debug": "log network ke stderr",
    },
    notes: [
      "Free: 1500 kata/akun/bulan, min 30 kata, rate 10 req/IP.",
      "Script rotate akun saat kuota habis + IP saat rate-limit.",
      "Output: JSON ke stdout; error ke stderr + exit 1.",
      "credit: Zane.",
    ],
  });
}

/* ---------- main ---------- */
const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    if (a.startsWith("--mode=")) {
      flags.mode = a.slice("--mode=".length);
      if (!MODES.has(flags.mode)) die(`--mode harus clean|deeper|basic (dapat: ${flags.mode})`);
    } else if (a === "--mode") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags.mode = next;
        i++;
        if (!MODES.has(flags.mode)) die(`--mode harus clean|deeper|basic (dapat: ${flags.mode})`);
      } else die("--mode butuh clean|deeper|basic");
    } else if (a.startsWith("--file=")) {
      flags.file = a.slice("--file=".length);
    } else if (a === "--file") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) { flags.file = next; i++; }
      else die("--file butuh path");
    } else {
      flags[a.slice(2)] = true;
    }
  } else {
    pos.push(a);
  }
}
DEBUG = !!flags.debug;
if (flags["no-rotate"]) ROTATE = false;

const run = async () => {
  if (flags.help || argv.length === 0) {
    help();
    return;
  }

  // probe mode
  if (flags.probe) {
    const home = curlHead(`${SITE}/`, { timeout: 12 });
    const backend = curlHead(`${BACKEND}/`, { timeout: 12 });
    let session = loadSession();
    let limits = null;
    let account = null;
    if (session) {
      const exp = parseJwtExp(session.access_token);
      const now = Math.floor(Date.now() / 1000);
      account = {
        email: session.email,
        user_id: session.user_id,
        token_expired: exp ? now >= exp - 60 : null,
        expires_at: session.expires_at || exp || null,
        words_used: session.words_used || 0,
      };
      limits = getLimits(session, session.proxy || null);
    } else {
      try {
        const s = await createAccount(null);
        account = { email: s.email, user_id: s.user_id, created: true };
        limits = getLimits(s, null);
      } catch (e) {
        limits = { error: String(e.message || e) };
      }
    }
    const result = {
      ok: 1,
      credit: "Zane",
      site: SITE,
      backend: BACKEND,
      probe: {
        homepage_http: home.code,
        backend_http: backend.code,
        session: !!session,
        account,
      },
    };
    if (flags.full && limits) result.limits = limits;
    else if (limits && limits.word_count_limits) {
      const w = limits.word_count_limits;
      result.limits_summary = {
        total: w.total_word_count,
        used: w.word_count,
        remaining: Math.max(0, (w.total_word_count || 0) - (w.word_count || 0)),
        exceeded: !!w.is_limit_exceeded,
        requires_email_verification: !!limits.requires_email_verification,
      };
    }
    out(result);
    return;
  }

  // resolve input text
  let text = pos.join(" ").trim();
  if (flags.file) {
    try {
      text = fs.readFileSync(flags.file, "utf8");
    } catch (e) {
      die(`gagal baca file ${flags.file}: ${e.message}`);
    }
  }
  text = String(text || "").trim();
  if (!text) {
    help();
    return;
  }

  const mode = flags.mode || "basic";
  const wordsIn = countWords(text);

  if (flags.detect) {
    const { r, s, proxy, accountRotations, proxyRotations } = await withRotation(
      (sess, px) => detect(sess, text, px),
      "detect",
    );
    let data = null;
    try { data = JSON.parse(r.body).data; } catch { /* ignore */ }
    const result = {
      ok: 1,
      credit: "Zane",
      site: "humanizeai.com",
      action: "detect",
      input_words: wordsIn,
      probability: data ? data.probability : null,
      probability_percentage: data ? data.probability_percentage : null,
      critical_score: data ? data.critical_score : null,
      token_count: data ? data.token_count : null,
      raw: flags.full ? (data || r.body) : undefined,
      rotations: { accounts: accountRotations, proxies: proxyRotations },
      proxy: proxy || null,
      session_email: s.email,
    };
    out(result);
    return;
  }

  if (flags.plag) {
    const { r, s, proxy, accountRotations, proxyRotations } = await withRotation(
      (sess, px) => plagiarism(sess, text, px),
      "plag",
    );
    const parsed = parseSse(r.body);
    const result = {
      ok: 1,
      credit: "Zane",
      site: "humanizeai.com",
      action: "plagiarism",
      input_words: wordsIn,
      summary: parsed.summary,
      sentences: flags.full ? parsed.sentences : parsed.sentences.map((x) => ({
        sentence: x.sentence,
        match_count: Array.isArray(x.matches) ? x.matches.length : 0,
        top: Array.isArray(x.matches) && x.matches[0]
          ? { url: x.matches[0].url, title: x.matches[0].title, similarity: x.matches[0].page_similarity }
          : null,
      })),
      event_count: parsed.event_count,
      rotations: { accounts: accountRotations, proxies: proxyRotations },
      proxy: proxy || null,
      session_email: s.email,
    };
    out(result);
    return;
  }

  // humanize (default)
  if (wordsIn < MIN_WORDS) {
    die(`input ${wordsIn} kata — minimal ${MIN_WORDS} kata untuk humanize`);
  }

  const { r, s, proxy, accountRotations, proxyRotations } = await withRotation(
    (sess, px) => analyze(sess, text, mode, px),
    "humanize",
  );

  let rewritten = null;
  try { rewritten = JSON.parse(r.body).text; } catch { /* ignore */ }
  if (!rewritten) die(`response tanpa field text: ${(r.body || "").slice(0, 300)}`);

  // best-effort update local words_used
  try {
    const cur = loadSession();
    if (cur && cur.user_id === s.user_id) {
      cur.words_used = (cur.words_used || 0) + wordsIn;
      saveSession(cur);
    }
  } catch { /* ignore */ }

  const limits = flags.full ? getLimits(s, proxy) : null;

  const result = {
    ok: 1,
    credit: "Zane",
    site: "humanizeai.com",
    action: "humanize",
    mode,
    input_words: wordsIn,
    output_words: countWords(rewritten),
    result: rewritten,
    input_preview: wordsIn > 80 ? text.slice(0, 120) + "..." : text,
    rotations: { accounts: accountRotations, proxies: proxyRotations },
    proxy: proxy || null,
    session_email: s.email,
    rate_limit: {
      limit: Number((r.headers || {})["x-ratelimit-limit"]) || null,
      remaining: r.headers && r.headers["x-ratelimit-remaining"] !== undefined
        ? Number(r.headers["x-ratelimit-remaining"]) : null,
      reset: r.headers && r.headers["x-ratelimit-reset"]
        ? Number(r.headers["x-ratelimit-reset"]) : null,
    },
  };
  if (limits) result.limits = limits;
  else {
    result.free_plan = {
      words_per_month: FREE_WORD_LIMIT,
      min_words: MIN_WORDS,
      note: "otomatis rotate akun saat kuota habis + IP saat rate-limit",
    };
  }
  out(result);
};

run().catch((e) => die(e && e.message ? e.message : String(e)));

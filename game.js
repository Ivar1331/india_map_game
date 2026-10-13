/* =====================================================================
   Discover India with Tolo — game engine (KiddyMaitri)
   Rules (unchanged from the Python game): 10 points per right card, +5 bonus
   from 3 in a row, 3 stars at ≤3 mistakes, 2 stars at ≤10, levels unlock in
   order, Cold → Warm → Hot → On fire hints while dragging.
   Content lives in js/i18n.js and js/levels/*.js — you rarely need to edit this file.
   ===================================================================== */
"use strict";
(() => {
const MAP = window.MAP_DATA;
const NUM_STATES = 28;
const SID = Object.fromEntries(STATE_NAMES.map((s, i) => [s[0], i + 1]));
const LANGS = ["en", "hi", "or"];
const LANG_GLYPH = { en: "A", hi: "अ", or: "ଅ" };
const PASTELS = ["#F9D86B", "#F5B7D6", "#C4BEF5", "#B2E4DB", "#FCD6B8", "#F4A096", "#B2CEF5", "#C4D496"];
const VIVID = ["#FFB43C", "#FF8DB2", "#A796FF", "#3CC3A3", "#5FAEFF", "#9DD35A"];
const UNFOUND_COLOUR = 0.42;            // 0 = blank paper map, 1 = full colour before a state is found
const PAPER = [251, 248, 238];
// Hot/cold distances in map units (the map is 1000 units wide)
const HINTS = [[0, "fire", "#FF6A3D"], [39, "hot", "#FFA45C"], [113, "warm", "#FFD45C"], [Infinity, "cold", "#8EC5FF"]];
const DROP_TOLERANCE_PX = 7;           // forgiving drops near a border, in screen pixels
const LOUPE_ZOOM = 2.6;                 // how much the touch magnifier enlarges the map under the finger
const MAX_ZOOM = 6;
const STORE_KEY = "discover-india-tolo-v1";
const IMG_CACHE_KEY = "discover-india-photos-v1";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => toHex(a.map((v, i) => v + (b[i] - v) * t));
const darker = (h, f = .72) => toHex(hex(h).map((v) => v * f));
const SVGNS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const icon = (id, color) => `<svg viewBox="0 0 24 24" aria-hidden="true"${color ? ` style="color:${color};fill:${color}"` : ""}><use href="#${id}"/></svg>`;
const segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
const graphemes = (s) => (segmenter ? [...segmenter.segment(s)].map((x) => x.segment) : Array.from(s));

// ------------------------------------------------------------ storage
const store = {
  load(k = STORE_KEY) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } },
  save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ stars: S.best, lang: S.lang, sound: audio.on, hints: S.hints })); } catch { /* private mode */ }
  },
};

// ------------------------------------------------------------ game state
const saved = store.load();
const browserLang = (navigator.language || "en").slice(0, 2);
const S = {
  lang: LANGS.includes(saved.lang) ? saved.lang : (browserLang === "hi" || browserLang === "or" ? browserLang : "en"),
  best: saved.stars && typeof saved.stars === "object" ? saved.stars : {},
  hints: saved.hints !== false,
  mode: "home", level: 0, seenRules: false,
  // Teacher mode: press U on the home screen, or open the page with ?unlock at the end of the address
  unlockAll: /[?&]unlock\b/.test(location.search),
  cards: [], placed: new Map(), score: 0, streak: 0, bestStreak: 0, mistakes: 0,
  startTime: 0, pausedAt: null, endTime: null, selected: null,
};
const t = (key, vars) => {
  let s = UI[S.lang][key] ?? UI.en[key] ?? key;
  if (typeof s === "string" && vars) s = s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
  return s;
};
const tl = (o) => (o && typeof o === "object" ? (o[S.lang] ?? o.en) : o);
const LV = () => LEVELS[S.level];
const stateName = (sid) => STATE_NAMES[sid - 1][{ en: 1, hi: 2, or: 3 }[S.lang]];
const utName = (name) => (UT_NAMES[name] || [name, name, name])[{ en: 0, hi: 1, or: 2 }[S.lang]];
const unlocked = (i) => S.unlockAll || i === 0 || (S.best[LEVELS[i - 1].key] || 0) > 0;
const stars = () => (S.mistakes <= 3 ? 3 : S.mistakes <= 10 ? 2 : 1);
const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch { /* not supported */ } };

// ================================================================ SOUND (all synthesised, no audio files)
const audio = {
  ctx: null, out: null, noiseBuf: null, on: saved.sound !== false, lastTick: 0,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      this.out = this.ctx.createGain(); this.out.gain.value = .9;
      this.out.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, len);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
  },
  // one note: optional pitch slide and vibrato
  tone(f, at, dur, o = {}) {
    const c = this.ctx, osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(f, at);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, at + dur);
    if (o.vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = o.vib; lg.gain.value = f * .04; l.connect(lg).connect(osc.frequency); l.start(at); l.stop(at + dur + .05);
    }
    const v = o.vol ?? .18;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + (o.atk ?? .01));
    g.gain.exponentialRampToValueAtTime(.0008, at + dur);
    osc.connect(g).connect(this.out); osc.start(at); osc.stop(at + dur + .05);
  },
  // filtered noise: whooshes, splashes, swishes
  noise(at, dur, o = {}) {
    const c = this.ctx, src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noiseBuf;
    f.type = o.type || "bandpass"; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f || 1200, at);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, at + dur);
    const v = o.vol ?? .15;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + (o.atk ?? .02));
    g.gain.exponentialRampToValueAtTime(.0008, at + dur);
    src.connect(f).connect(g).connect(this.out); src.start(at, Math.random() * .5); src.stop(at + dur + .05);
  },
  seq(notes, step, o = {}) {
    const t0 = this.ctx.currentTime + .01;
    notes.forEach((f, i) => f && this.tone(f, t0 + i * step, o.len || step * 1.7, o));
  },
  play(name, arg = 0) {
    if (!this.on) return;
    this.ensure(); if (!this.ctx) return;
    const now = this.ctx.currentTime + .01;
    const up = (f, k) => f * Math.pow(2, k / 12);
    switch (name) {
      case "pick": this.tone(480, now, .12, { to: 900, vol: .14 }); this.noise(now, .08, { f: 3000, vol: .05 }); break;
      case "select": this.seq([700, 1050], .06, { vol: .12 }); break;
      case "click": this.tone(620, now, .05, { vol: .09 }); this.noise(now, .03, { f: 4000, vol: .04 }); break;
      case "hover": this.tone(260 + arg * 22, now, .07, { type: "triangle", vol: .035 }); break;
      case "tick": this.tone(arg, now, .045, { type: "triangle", vol: .05 }); break;
      case "correct": { // arpeggio climbs higher with every answer in a row
        const k = Math.min(arg, 9);
        this.seq([523, 659, 784, 1047].map((f) => up(f, k)), .07, { type: "triangle", vol: .2 });
        this.seq([0, 0, 0, 0, up(1568, k), up(2093, k)], .06, { vol: .06 });
        this.noise(now, .35, { f: 600, to: 5000, vol: .07, q: .7 });
        break;
      }
      case "streak": {
        const k = Math.min(arg, 9);
        this.tone(160, now, .4, { to: 45, vol: .32 });                         // soft boom
        this.seq([659, 784, 988, 1319, 1568].map((f) => up(f, k)), .065, { type: "triangle", vol: .2 });
        this.seq([0, 0, 0, 0, 0, up(2093, k), up(2637, k), up(3136, k)], .055, { vol: .07 });
        this.noise(now, .6, { f: 800, to: 7000, vol: .08, q: .6 });
        break;
      }
      case "wrong": this.tone(420, now, .3, { to: 150, type: "triangle", vol: .17, vib: 18 }); this.tone(210, now + .05, .25, { to: 90, vol: .08 }); break;
      case "sea": // splash + bubbles
        this.noise(now, .5, { f: 2200, to: 300, vol: .22, q: .6 });
        [0, .09, .2].forEach((d, i) => this.tone(500 + i * 160, now + .12 + d, .08, { to: 900 + i * 200, vol: .06 }));
        break;
      case "soft": this.seq([440, 392], .1, { vol: .1 }); break;
      case "zoomIn": this.tone(500, now, .09, { to: 820, vol: .07 }); break;
      case "zoomOut": this.tone(820, now, .09, { to: 500, vol: .07 }); break;
      case "page": this.noise(now, .16, { f: 1800, to: 5000, vol: .08, type: "highpass" }); break;
      case "lang": this.seq([784, 988, 1175, 1568], .06, { vol: .09 }); break;
      case "photo": this.noise(now, .05, { f: 5000, vol: .06, type: "highpass" }); this.tone(1320, now + .03, .12, { vol: .05 }); break;
      case "star": { const f = [784, 988, 1175][arg] || 1175; this.seq([f, f * 1.5], .08, { type: "triangle", vol: .2 }); break; }
      case "win":
        this.tone(140, now, .6, { to: 40, vol: .35 });
        this.seq([523, 659, 784, 1047, 784, 1047, 1319], .13, { type: "triangle", vol: .2, len: .3 });
        this.seq([0, 0, 0, 0, 0, 0, 0, 523, 659, 784, 1047], .13, { vol: .1, len: 1 });
        break;
    }
  },
  // gentle Geiger-style ticks while dragging: faster and higher as you get closer
  proximity(key) {
    const gap = { fire: 110, hot: 210, warm: 380 }[key];
    if (!gap || !this.on) return;
    const now = performance.now();
    if (now - this.lastTick < gap) return;
    this.lastTick = now;
    this.play("tick", { fire: 1480, hot: 1100, warm: 760 }[key]);
  },
};

// ================================================================ PHOTOS
// 1) assets/images/manifest.js (made by tools/fetch-images.mjs) = self-hosted photos, best for your website
// 2) otherwise ask Wikipedia for the article's free-licence lead image, and remember it in localStorage
const Photos = {
  manifest: window.IMAGE_MANIFEST || {},
  cache: store.load(IMG_CACHE_KEY),
  waiting: new Map(),
  key: (q) => q.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, ""),
  known(q) {
    const k = this.key(q), m = this.manifest[k];
    if (m) return { src: "assets/images/" + m.file, title: m.title, page: m.filePage, author: m.artist, license: m.license };
    const c = this.cache[k];
    if (c && (c.src || Date.now() - c.at < 864e5)) return c;     // remember misses for a day only
    return undefined;
  },
  saveCache() { try { localStorage.setItem(IMG_CACHE_KEY, JSON.stringify(this.cache)); } catch { /* full */ } },
  api(params) {
    const u = new URL("https://en.wikipedia.org/w/api.php");
    Object.entries({ action: "query", format: "json", origin: "*", prop: "pageimages", piprop: "thumbnail|name", pithumbsize: 480, pilicense: "free", ...params })
      .forEach(([k, v]) => u.searchParams.set(k, v));
    return fetch(u).then((r) => r.json());
  },
  pageResult(p) {
    return p && p.thumbnail ? { src: p.thumbnail.source, title: p.title, page: "https://en.wikipedia.org/wiki/File:" + encodeURIComponent(p.pageimage || "") } : null;
  },
  // resolve many titles in one request, then search for any that had no picture
  async load(queries) {
    queries = [...new Set(queries)].filter((q) => this.known(q) === undefined && !this.waiting.has(this.key(q)));
    if (!queries.length || !navigator.onLine) return;
    const done = {};
    for (let i = 0; i < queries.length; i += 40) {
      const batch = queries.slice(i, i + 40);
      try {
        const j = await this.api({ titles: batch.join("|"), redirects: 1, pilimit: 50 });
        const alias = {};
        for (const n of [...(j.query?.normalized || []), ...(j.query?.redirects || [])]) alias[n.from] = n.to;
        const pages = Object.values(j.query?.pages || {});
        for (const q of batch) {
          let title = q; for (let g = 0; g < 3 && alias[title]; g++) title = alias[title];
          const r = this.pageResult(pages.find((p) => p.title === title));
          if (r) done[q] = r;
        }
      } catch { /* offline or blocked: ignore */ }
    }
    for (const q of queries.filter((x) => !done[x])) {
      try {
        const j = await this.api({ generator: "search", gsrsearch: q, gsrlimit: 1, gsrnamespace: 0 });
        done[q] = this.pageResult(Object.values(j.query?.pages || {})[0]);
      } catch { done[q] = null; }
    }
    for (const q of queries) this.cache[this.key(q)] = done[q] ? { ...done[q], at: Date.now() } : { src: null, at: Date.now() };
    this.saveCache();
  },
};

// ================================================================ TOLO THE SUNFLOWER
let toloUid = 0;
function toloSVG() {
  const u = "t" + (++toloUid);
  const petals = (n, r, rx, ry, fill, off) => Array.from({ length: n }, (_, i) =>
    `<ellipse cx="0" cy="${-r}" rx="${rx}" ry="${ry}" fill="${fill}" transform="rotate(${(i * 360) / n + off})"/>`).join("");
  const eye = (sx) => `
    <g transform="translate(${sx * 10.5},-5)">
      <g class="eye-open">
        <ellipse class="eye-white" rx="7.2" ry="8.4" fill="#fff"/>
        <g class="pupil"><circle r="4.4" fill="#22130A"/><circle cx="-1.5" cy="-1.9" r="1.6" fill="#fff"/></g>
        <ellipse class="lid" rx="7.8" ry="9" fill="#8B5631" style="transform-origin:0px -9px"/>
        <path d="M${sx * 4.6} -7.4 l${sx * 3.4} -3 M${sx * 6.6} -4.6 l${sx * 3.6} -1.6" stroke="#22130A" stroke-width="1.8" stroke-linecap="round"/>
      </g>
      <path class="eye-happy" d="M-6.5 1.5 Q0 -7 6.5 1.5" stroke="#22130A" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path class="brow" d="${sx < 0 ? "M-6 -13 L5 -16.5" : "M-5 -16.5 L6 -13"}" stroke="#22130A" stroke-width="2.4" stroke-linecap="round"/>
    </g>`;
  const spark = (x, y, s) => `<path class="spark" transform="translate(${x},${y}) scale(${s})" d="M0 -10 L2.6 -2.6 L10 0 L2.6 2.6 L0 10 L-2.6 2.6 L-10 0 L-2.6 -2.6Z" fill="#FFC23A" stroke="#E69A0E" stroke-width="1.2"/>`;
  return `<svg class="tolo" viewBox="-66 -72 132 196" aria-hidden="true">
  <defs>
    <radialGradient id="pg${u}" cx="50%" cy="90%" r="85%"><stop offset="0" stop-color="#FFE68A"/><stop offset="1" stop-color="#FFB524"/></radialGradient>
    <radialGradient id="fg${u}" cx="42%" cy="34%" r="72%"><stop offset="0" stop-color="#B07240"/><stop offset="1" stop-color="#6C3D1D"/></radialGradient>
    <pattern id="sd${u}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="1.5" cy="1.5" r="1" fill="#4E2A12" opacity=".45"/><circle cx="4.5" cy="4.5" r=".9" fill="#D69A5E" opacity=".35"/></pattern>
  </defs>
  <ellipse cx="0" cy="116" rx="30" ry="5.5" fill="rgba(28,51,38,.16)"/>
  <g transform="translate(0,114)"><g class="t-body"><g transform="translate(0,-114)">
    <path d="M0 26 C 3 58, -4 86, 0 114" stroke="#3E8A4F" stroke-width="7" fill="none" stroke-linecap="round"/>
    <g transform="translate(-1,76)"><g class="leaf-l"><path d="M0 0 C -9 -15, -32 -14, -40 -3 C -29 7, -10 8, 0 0Z" fill="#4FA35F"/><path d="M-2 -1 C -14 -5, -26 -5, -36 -3" stroke="#3A7E48" stroke-width="1.6" fill="none" stroke-linecap="round"/></g></g>
    <g transform="translate(1,94)"><g class="leaf-r"><path d="M0 0 C 9 -15, 32 -14, 40 -3 C 29 7, 10 8, 0 0Z" fill="#5DB36B"/><path d="M2 -1 C 14 -5, 26 -5, 36 -3" stroke="#3A7E48" stroke-width="1.6" fill="none" stroke-linecap="round"/></g></g>
    <g class="t-head">
      <g class="t-petals">
        ${petals(14, 41, 10.5, 21, "#EE9A10", 360 / 28)}
        ${petals(14, 39, 9.5, 20, `url(#pg${u})`, 0)}
      </g>
      <circle r="30.5" fill="url(#fg${u})"/>
      <circle r="30.5" fill="url(#sd${u})"/>
      <circle r="30.5" fill="none" stroke="#4E2A12" stroke-width="1.4" opacity=".55"/>
      <ellipse cx="-18.5" cy="8.5" rx="6" ry="3.8" fill="#FF8FA3" opacity=".85"/>
      <ellipse cx="18.5" cy="8.5" rx="6" ry="3.8" fill="#FF8FA3" opacity=".85"/>
      ${eye(-1)}${eye(1)}
      <path class="m-smile" d="M-8.5 11 Q0 20 8.5 11" stroke="#22130A" stroke-width="3" fill="none" stroke-linecap="round"/>
      <g class="m-open"><path d="M-9.5 9.5 Q0 25 9.5 9.5Z" fill="#3A170A"/><path d="M-5 16 Q0 21.5 5 16 Q0 13.5 -5 16Z" fill="#FF7E8E"/></g>
      <ellipse class="m-o" cx="0" cy="14.5" rx="3.8" ry="4.6" fill="#3A170A"/>
      <g transform="translate(25,-31) rotate(24)"><path d="M0 0 L-12 -7.5 Q-14 0 -12 7.5Z" fill="#FF7FA6"/><path d="M0 0 L12 -7.5 Q14 0 12 7.5Z" fill="#FF7FA6"/><circle r="3.6" fill="#F2537F"/></g>
      ${spark(-50, -44, .9)}${spark(52, -18, .7)}${spark(42, -60, .6)}
    </g>
  </g></g></g>
</svg>`;
}

class Tolo {
  constructor(host) {
    host.innerHTML = toloSVG();
    this.svg = host.firstElementChild;
    this.eyes = $$(".eye-white", this.svg);
    this.pupils = $$(".pupil", this.svg);
    this.mood = "idle"; this.until = 0; this.cls = "";
  }
  react(mood, ms = 1600) { this.mood = mood; this.until = ms === Infinity ? Infinity : performance.now() + ms; }
  update(now, look, talking) {
    if (this.mood !== "idle" && now > this.until) this.mood = "idle";
    const cls = `tolo ${this.mood}${talking && this.mood !== "cheer" ? " talk" : ""}`;
    if (cls !== this.cls) { this.svg.setAttribute("class", cls); this.cls = cls; }
    if (!this.svg.isConnected || !this.svg.getClientRects().length) return;
    this.eyes.forEach((e, i) => {
      let px = 0, py = 0;
      if (this.mood === "think") { px = 1.8; py = -2.4; }
      else if (look) {
        const r = e.getBoundingClientRect();
        const dx = look[0] - (r.left + r.width / 2), dy = look[1] - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 160) * 2.6;
        px = (dx / d) * k; py = (dy / d) * k;
      }
      this.pupils[i].setAttribute("transform", `translate(${px.toFixed(2)},${py.toFixed(2)})`);
    });
  }
}

class Speech {
  constructor(el) { this.el = el; this.full = ""; this.g = []; this.n = 0; }
  say(s, force) {
    if (s === this.full && !force) return;
    this.full = s; this.g = graphemes(s); this.n = 0; this.el.textContent = "";
    live.textContent = s;
  }
  tick(dt) {
    if (this.n >= this.g.length) return;
    const before = Math.floor(this.n);
    this.n = Math.min(this.g.length, this.n + dt * .07);
    if (Math.floor(this.n) !== before) this.el.textContent = this.g.slice(0, Math.floor(this.n)).join("");
  }
  get talking() { return this.n < this.g.length; }
  finish() { this.n = this.g.length; this.el.textContent = this.full; }
}

function ringsToD(rings) {
  return rings.map((r) => {
    let s = `M${r[0]} ${r[1]}`;
    for (let i = 2; i < r.length; i += 2) s += `L${r[i]} ${r[i + 1]}`;
    return s + "Z";
  }).join("");
}

// ================================================================ DOM refs
const app = $("#app");
const live = document.createElement("div");
live.className = "sr"; live.setAttribute("aria-live", "polite"); document.body.appendChild(live);
$$("[aria-live]").forEach((e) => e !== live && e.removeAttribute("aria-live"));
const toloHome = new Tolo($('[data-tolo="home"]'));
const toloPlay = new Tolo($('[data-tolo="play"]'));
const toloIntro = new Tolo($('[data-tolo="intro"]'));
const toloDone = new Tolo($('[data-tolo="done"]'));
const homeSpeech = new Speech($("#home-say"));
const playSpeech = new Speech($("#play-say"));
const introSpeech = new Speech($("#intro-say"));
const bank = $("#bank");
const mapSvg = $("#map");
const stage = $("#map-stage");
const layer = $("#drag-layer");
const reticle = $("#reticle");
const loupe = $("#loupe");
const loupeSvg = $("#loupe svg");
let pointer = [innerWidth / 2, innerHeight / 2];

function say(s) { (S.mode === "home" ? homeSpeech : playSpeech).say(s); }
function react(mood, ms) { (S.mode === "home" ? toloHome : toloPlay).react(mood, ms); }

// ================================================================ MAP
const VB = { x: -34, y: -24, w: MAP.w + 68, h: MAP.h + 48 };
const view = { ...VB };                       // the part of the map on screen (zoom & pan)
const zoomLevel = () => VB.w / view.w;
const regions = [];
const bySid = {};
let mapScale = 1;                             // screen pixels per map unit

function buildMap() {
  mapSvg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const defs = svgEl("defs", {}, mapSvg);
  const hatch = svgEl("pattern", { id: "hatch", width: 9, height: 9, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
  svgEl("rect", { width: 9, height: 9, fill: "#EEECE4" }, hatch);
  svgEl("line", { x1: 0, y1: 0, x2: 0, y2: 9, stroke: "#DAD6CA", "stroke-width": 3.4 }, hatch);

  const world = svgEl("g", { id: "map-world" }, mapSvg);
  const seaNames = svgEl("g", {}, world);
  [[118, 790], [700, 745], [575, 1110]].forEach((p, i) => {
    svgEl("text", { class: "sea-name", x: p[0], y: p[1], "text-anchor": "middle", "data-sea": i }, seaNames);
  });
  const shadow = svgEl("g", { class: "land-shadow", transform: "translate(7 10)" }, world);
  const coast = svgEl("g", { class: "coast" }, world);
  const fills = svgEl("g", {}, world);
  const dots = svgEl("g", {}, world);
  mapSvg._labels = svgEl("g", {}, world);
  mapSvg._fx = svgEl("g", {}, world);

  for (const r of MAP.regions) {
    const d = ringsToD(r.rings);
    const reg = { ...r, d, isState: r.sid > 0, bbox: null };
    if (r.rings.length) {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const ring of r.rings) for (let i = 0; i < ring.length; i += 2) {
        b[0] = Math.min(b[0], ring[i]); b[1] = Math.min(b[1], ring[i + 1]);
        b[2] = Math.max(b[2], ring[i]); b[3] = Math.max(b[3], ring[i + 1]);
      }
      reg.bbox = b;
    }
    if (d) {
      svgEl("path", { d }, shadow);
      svgEl("path", { d }, coast);
      reg.el = svgEl("path", { d, class: "region " + (reg.isState ? "state" : "ut"), "fill-rule": "evenodd" }, fills);
    }
    if (r.dots) reg.dotEls = r.dots.map((p) => svgEl("circle", { class: "ut-dot", cx: p[0], cy: p[1], r: 4.5 }, dots));
    if (reg.isState) {
      reg.soft = mix(hex(VIVID[r.c]), PAPER, 1 - UNFOUND_COLOUR);
      reg.vivid = VIVID[r.c];
      reg.el.style.fill = reg.soft;
      reg.big = r.lr >= 30;
      bySid[r.sid] = reg;
    }
    regions.push(reg);
  }
  applyView();
}

// ------------------------------------------------------------ zoom & pan
function applyView() {
  mapSvg.setAttribute("viewBox", `${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${view.h.toFixed(2)}`);
  measureMap();
  const z = zoomLevel();
  stage.classList.toggle("zoomed", z > 1.02);
  const zc = $("#zoom-ctrl");
  if (zc) {
    $('[data-zoom="in"]', zc).disabled = z >= MAX_ZOOM - .01;
    $('[data-zoom="out"]', zc).disabled = $('[data-zoom="fit"]', zc).disabled = z <= 1.01;
  }
}
function setView(x, y, w) {
  w = clamp(w, VB.w / MAX_ZOOM, VB.w);
  const h = w * VB.h / VB.w;
  view.w = w; view.h = h;
  view.x = clamp(x, VB.x, VB.x + VB.w - w);
  view.y = clamp(y, VB.y, VB.y + VB.h - h);
  applyView();
}
let zoomBadgeTimer = 0;
function showZoomBadge() {
  const b = $("#zoom-level");
  b.textContent = `${Math.round(zoomLevel() * 100)}%`;
  b.classList.add("show");
  clearTimeout(zoomBadgeTimer);
  zoomBadgeTimer = setTimeout(() => b.classList.remove("show"), 900);
}
// keep the map point under (cx, cy) fixed while zooming
function zoomAt(cx, cy, factor, animate) {
  const p = toMap(cx, cy);
  if (!p) return;
  const from = { ...view };
  const w = clamp(view.w / factor, VB.w / MAX_ZOOM, VB.w);
  const k = w / view.w;
  const target = { x: p[0] - (p[0] - view.x) * k, y: p[1] - (p[1] - view.y) * k, w };
  if (!animate || reduceMotion) { setView(target.x, target.y, target.w); showZoomBadge(); return; }
  const t0 = performance.now(), dur = 260;
  const step = (now) => {
    const e = 1 - Math.pow(1 - Math.min(1, (now - t0) / dur), 3);
    setView(from.x + (target.x - from.x) * e, from.y + (target.y - from.y) * e, from.w + (target.w - from.w) * e);
    if (e < 1) requestAnimationFrame(step); else showZoomBadge();
  };
  requestAnimationFrame(step);
}
function zoomButton(kind) {
  const r = stage.getBoundingClientRect();
  if (kind === "fit") { audio.play("zoomOut"); const f = { ...view }; zoomAt(r.left + r.width / 2, r.top + r.height / 2, f.w / VB.w, true); return; }
  audio.play(kind === "in" ? "zoomIn" : "zoomOut");
  zoomAt(r.left + r.width / 2, r.top + r.height / 2, kind === "in" ? 1.6 : 1 / 1.6, true);
}
function panBy(dxPx, dyPx) { setView(view.x - dxPx / mapScale, view.y - dyPx / mapScale, view.w); }
function resetView() { setView(VB.x, VB.y, VB.w); }

function measureMap() {
  const r = mapSvg.getBoundingClientRect();
  mapScale = Math.min(r.width / view.w, r.height / view.h) || 1;
  layoutLabels();
  $$(".sea-name", mapSvg).forEach((e) => e.setAttribute("font-size", clamp(11 / mapScale, 16, 20 / mapScale).toFixed(1)));
}

// ------------------------------------------------------------ map labels
function labelText(sid) {
  const reg = bySid[sid], card = S.placed.get(sid);
  if (reg.big && S.level > 0 && card) return tl(card.text);
  if (reg.big) return stateName(sid);
  return S.lang === "en" ? STATE_NAMES[sid - 1][0] : stateName(sid);
}
function addLabel(sid, animate) {
  const reg = bySid[sid];
  if (reg.lbl) reg.lbl.remove();
  reg.lbl = svgEl("text", { class: "lbl" + (animate ? " in" : ""), x: reg.label[0], y: reg.label[1] }, mapSvg._labels);
  reg.lbl.textContent = labelText(sid);
  sizeLabel(reg);
}
function sizeLabel(reg) {
  const n = graphemes(reg.lbl.textContent).length;
  let size = reg.big ? clamp(reg.lr * .6, 22, 36) : 20;
  if (reg.big) size = Math.min(size, (reg.lr * 3.6) / Math.max(4, n * .55));
  size = Math.max(size, (reg.big ? 13 : 11.5) / mapScale);   // never too small to read…
  size = Math.min(size, 24 / mapScale);                     // …and not huge when zoomed in
  reg.lbl.setAttribute("font-size", size.toFixed(1));
  reg.lbl.setAttribute("stroke-width", (size * .32).toFixed(1));
}
function layoutLabels() { for (const sid in bySid) if (bySid[sid].lbl) sizeLabel(bySid[sid]); }

function paintMap() {
  for (const sid in bySid) {
    const reg = bySid[sid];
    const found = S.placed.has(+sid);
    reg.el.style.fill = found ? reg.vivid : reg.soft;
    reg.el.classList.toggle("found", found);
    if (found && !reg.lbl) addLabel(+sid, false);
    if (!found && reg.lbl) { reg.lbl.remove(); reg.lbl = null; }
    if (found && reg.lbl) { reg.lbl.textContent = labelText(+sid); sizeLabel(reg); }
  }
  $$(".sea-name", mapSvg).forEach((e) => { e.textContent = t("seas")[+e.dataset.sea]; });
}

let hoverReg = null;
function setHover(reg) {
  if (reg === hoverReg) return;
  if (hoverReg) hoverReg.el.classList.remove("hover");
  hoverReg = reg;
  if (reg) { reg.el.classList.add("hover"); audio.play("hover", reg.sid); }
}

function toMap(x, y) {
  const m = mapSvg.getScreenCTM();
  if (!m) return null;
  const p = new DOMPoint(x, y).matrixTransform(m.inverse());
  return [p.x, p.y];
}
function toScreen(x, y) {
  const m = mapSvg.getScreenCTM();
  const p = new DOMPoint(x, y).matrixTransform(m);
  return [p.x, p.y];
}

function distToRings(rings, x, y) {
  let best = Infinity;
  for (const r of rings) {
    for (let i = 0; i < r.length - 2; i += 2) {
      const ax = r[i], ay = r[i + 1], bx = r[i + 2], by = r[i + 3];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      const k = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
      const ex = ax + k * dx - x, ey = ay + k * dy - y;
      const d = ex * ex + ey * ey;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
// even-odd point-in-polygon on the region's own rings (no canvas: works the same in every browser)
function inside(reg, p) {
  const b = reg.bbox;
  if (!b || p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) return false;
  const [x, y] = p;
  let c = false;
  for (const r of reg.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

// What is under the screen point? -> {kind: state|ut|sea|off, reg}
function hitTest(x, y) {
  const sr = stage.getBoundingClientRect();
  if (x < sr.left || x > sr.right || y < sr.top || y > sr.bottom) return { kind: "off" };
  const p = toMap(x, y);
  if (!p) return { kind: "off" };
  for (const reg of regions) if (inside(reg, p)) return { kind: reg.isState ? "state" : "ut", reg };
  const tol = DROP_TOLERANCE_PX / mapScale;
  for (const reg of regions) {
    if (reg.dots && reg.dots.some((d) => Math.hypot(d[0] - p[0], d[1] - p[1]) < tol + 6)) return { kind: "ut", reg };
  }
  let near = null, nd = tol;
  for (const reg of regions) {
    if (!reg.isState) continue;
    const d = distToRings(reg.rings, p[0], p[1]);
    if (d < nd) { nd = d; near = reg; }
  }
  return near ? { kind: "state", reg: near } : { kind: "sea" };
}

const openTargets = (card) => card.accept.filter((sid) => !S.placed.has(sid));
function targetDistance(card, x, y) {
  const p = toMap(x, y);
  const targets = openTargets(card);
  if (!p || !targets.length) return Infinity;
  let best = Infinity;
  for (const sid of targets) {
    const reg = bySid[sid];
    best = Math.min(best, inside(reg, p) ? 0 : distToRings(reg.rings, p[0], p[1]));
  }
  return best;
}

function mapCelebrate(reg) {
  const [lx, ly] = reg.label;
  reg.el.classList.remove("pop"); void reg.el.getBBox(); reg.el.classList.add("pop");
  const g = mapSvg._fx;
  const col = darker(reg.vivid, .78);
  svgEl("circle", { class: "halo", cx: lx, cy: ly, r: Math.max(40, reg.lr * 1.4), fill: "#FFE48A", opacity: .9 }, g);
  for (let i = 0; i < 3; i++) {
    const c = svgEl("circle", { class: "ripple", cx: lx, cy: ly, r: Math.max(22, reg.lr * .9), stroke: i === 1 ? "#fff" : col }, g);
    c.style.animationDelay = `${i * 140}ms`;
  }
  setTimeout(() => { while (g.firstChild) g.firstChild.remove(); }, 1600);
}

// ================================================================ FX (confetti, petals, fireworks)
const FX = {
  cv: $("#fx"), parts: [], running: false, last: 0,
  resize() {
    const d = Math.min(2, devicePixelRatio || 1);
    this.dpr = d; this.cv.width = innerWidth * d; this.cv.height = innerHeight * d;
    this.ctx = this.cv.getContext("2d");
  },
  add(p) { if (this.parts.length < 900) this.parts.push(p); if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame((t) => this.loop(t)); } },
  loop(now) {
    const dt = Math.min(3, (now - this.last) / 16.67); this.last = now;
    const c = this.ctx, d = this.dpr;
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of this.parts) {
      p.vy += p.g * dt; p.vx *= Math.pow(p.drag, dt); p.vy *= Math.pow(p.drag, dt);
      if (p.sway) p.vx += Math.sin((p.age + p.seed) * .06) * p.sway * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.age += dt;
      const a = p.age > p.life - 20 ? Math.max(0, (p.life - p.age) / 20) : 1;
      c.save(); c.globalAlpha = a; c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.color;
      const s = p.size;
      if (p.shape === "rect") { c.scale(Math.cos(p.age * .2 + p.seed), 1); c.fillRect(-s / 2, -s * .3, s, s * .6); }
      else if (p.shape === "circle") { c.beginPath(); c.arc(0, 0, s * .4, 0, 7); c.fill(); }
      else if (p.shape === "star") { starPath(c, s * .7); c.fill(); }
      else if (p.shape === "petal") {
        c.scale(1, Math.abs(Math.cos(p.age * .12 + p.seed)) * .6 + .4);
        c.beginPath(); c.ellipse(0, 0, s * .45, s * 1.05, 0, 0, 7); c.fill();
        c.fillStyle = "rgba(230,140,10,.55)"; c.fillRect(-.8, -s * .8, 1.6, s * 1.6);
      } else if (p.shape === "spark") { c.beginPath(); c.arc(0, 0, s * .35 * a + .5, 0, 7); c.fill(); }
      c.restore();
    }
    this.parts = this.parts.filter((p) => p.age < p.life && p.y < innerHeight + 60);
    if (this.parts.length) requestAnimationFrame((t) => this.loop(t));
    else { this.running = false; c.clearRect(0, 0, innerWidth, innerHeight); }
  },
};
function starPath(c, r) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * .46 : r, a = -Math.PI / 2 + i * Math.PI / 5;
    c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  c.closePath();
}
const CONFETTI = ["#FFC23A", "#FF8DB2", "#A796FF", "#3CC3A3", "#5FAEFF", "#FF7A59", "#1F5A40"];
const PETALS = ["#FFC23A", "#FFD45C", "#FFB524", "#FFE07A"];
const scaleN = (n) => Math.round(n * (reduceMotion ? .25 : 1));
function particle(x, y, vx, vy, o = {}) {
  return { x, y, vx, vy, g: o.g ?? .3, drag: o.drag ?? .985, rot: rand(0, 6), vr: rand(-.25, .25), size: o.size ?? rand(7, 13),
    color: o.color ?? pick(CONFETTI), shape: o.shape ?? pick(["rect", "rect", "circle", "star", "petal"]),
    life: o.life ?? rand(70, 120), age: 0, seed: rand(0, 100), sway: o.sway || 0 };
}
function burst(x, y, n = 70, power = 11) {
  for (let i = 0; i < scaleN(n); i++) {
    const a = rand(0, Math.PI * 2), sp = rand(power * .35, power);
    FX.add(particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 4));
  }
  for (let i = 0; i < scaleN(14); i++) {
    const a = rand(0, Math.PI * 2), sp = rand(2, 6);
    FX.add(particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 3, { shape: "petal", color: pick(PETALS), size: rand(9, 14), g: .14, sway: .08 }));
  }
}
function cannons() {
  for (const side of [0, 1]) {
    const x = side ? innerWidth + 10 : -10, y = innerHeight * .9;
    for (let i = 0; i < scaleN(60); i++) {
      const a = (side ? -1 : 1) * rand(.35, .95), sp = rand(16, 27);
      FX.add(particle(x, y, Math.sin(a) * sp, -Math.cos(a) * sp, { g: .38, life: rand(90, 150) }));
    }
  }
}
function petalShower(n = 90) {
  for (let i = 0; i < scaleN(n); i++) {
    FX.add(particle(rand(0, innerWidth), rand(-200, -10), rand(-1, 1), rand(1.5, 3.5),
      { shape: pick(["petal", "petal", "petal", "star"]), color: pick(PETALS), size: rand(10, 18), g: .03, drag: .995, sway: .05, life: rand(260, 380) }));
  }
}
function rain(n) {
  for (let i = 0; i < scaleN(n); i++) {
    FX.add(particle(rand(0, innerWidth), rand(-300, -10), rand(-1.5, 1.5), rand(1, 4),
      { g: .045, drag: .995, life: 420, sway: .04, shape: pick(["rect", "rect", "petal", "star", "circle"]) }));
  }
}
function firework(x, y) {
  const col = pick(CONFETTI), n = scaleN(46);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, sp = rand(5.5, 7.5);
    FX.add(particle(x, y, Math.cos(a) * sp, Math.sin(a) * sp, { shape: "spark", color: col, g: .07, drag: .965, size: rand(6, 9), life: rand(55, 75) }));
  }
}
function popup(text, x, y, color) {
  const e = document.createElement("div");
  e.className = "popup"; e.style.left = x + "px"; e.style.top = y + "px"; if (color) e.style.color = color;
  e.textContent = text;
  document.body.appendChild(e);
  setTimeout(() => e.remove(), 1250);
}
function praise(word, sub, isStreak) {
  $$(".praise").forEach((e) => e.remove());
  const e = document.createElement("div");
  e.className = "praise";
  const r = stage.getBoundingClientRect();
  e.style.left = r.left + r.width / 2 + "px"; e.style.top = r.top + r.height * .42 + "px";
  e.innerHTML = `<span class="word${isStreak ? " streak" : ""}">${esc(word)}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ""}`;
  document.body.appendChild(e);
  setTimeout(() => e.remove(), 1600);
}
function flash(x, y) {
  const e = document.createElement("div");
  e.className = "flash"; e.style.setProperty("--x", x + "px"); e.style.setProperty("--y", y + "px");
  document.body.appendChild(e);
  setTimeout(() => e.remove(), 750);
}

// ================================================================ LEVEL FLOW
function resetLevel(i) {
  S.level = i;
  const data = shuffle([...LEVELS[i].cards]);
  S.cards = data.map((d, k) => ({ ...d, id: k, accept: d.accept.map((a) => SID[a]), color: PASTELS[k % PASTELS.length], placed: 0, el: null }));
  S.placed = new Map();
  S.score = S.streak = S.bestStreak = S.mistakes = 0;
  S.selected = null;
  S.startTime = performance.now(); S.endTime = null; S.pausedAt = null;
  for (const sid in bySid) { const r = bySid[sid]; if (r.lbl) { r.lbl.remove(); r.lbl = null; } }
  hidePhoto(true);
  resetView();
  paintMap(); buildBank(true); renderPlayChrome();
  if (LEVELS[i].images) Photos.load(S.cards.map((c) => c.wiki)).then(applyThumbs);
}

function startLevel(i) {
  closeSheets();
  if (!unlocked(i)) {
    react("oops", 1500);
    say(t("unlockFirst", { name: tl(LEVELS[i - 1].name) }));
    audio.play("wrong");
    return;
  }
  audio.play("click");
  closeDone();
  resetLevel(i);
  setScreen("play");
  openRules();
}

function rulePages() {
  const lv = LV();
  let intro = tl(lv.intro);
  if (lv.cards.length < NUM_STATES) intro += " " + t("fewer", { n: lv.cards.length });
  return (S.seenRules ? [] : [...t("rules")]).concat([intro]);
}
function openRules() {
  cancelDrag();
  const lv = LV();
  S.pages = rulePages();
  S.page = 0;
  S.mode = "intro";
  if (S.pausedAt === null) S.pausedAt = performance.now();
  $("#intro-art").style.setProperty("--c", lv.color);
  playSpeech.say(t("readRules", { n: S.level + 1, name: tl(lv.name) }));
  renderIntro();
  $("#intro-ov").classList.add("show");
}
function renderIntro() {
  const lv = LV(), last = S.page + 1 >= S.pages.length;
  $("#intro-count").textContent = t("rulesHead", { a: S.page + 1, b: S.pages.length });
  $("#intro-title").textContent = `${t("level", { n: S.level + 1 })}: ${tl(lv.name)}`;
  introSpeech.say(S.pages[S.page], true);
  $("#intro-dots").innerHTML = S.pages.map((_, i) => `<i class="${i === S.page ? "on" : ""}"></i>`).join("");
  $("#intro-btns").innerHTML = (last ? "" : `<button class="btn btn-ghost" data-act="skip">${esc(t("skip"))}</button>`) +
    `<button class="btn btn-dark" data-act="next">${esc(last ? t("letsGo") : t("next"))} ${icon("i-arrow")}</button>`;
}
function nextPage() {
  if (introSpeech.talking) { introSpeech.finish(); return; }
  audio.play("page");
  if (S.page + 1 < S.pages.length) { S.page++; renderIntro(); } else closeRules();
}
function closeRules() {
  S.seenRules = true;
  $("#intro-ov").classList.remove("show");
  if (S.pausedAt !== null) { S.startTime += performance.now() - S.pausedAt; S.pausedAt = null; }
  S.mode = "play";
  const lv = LV();
  playSpeech.say(t("startPlay", { n: S.level + 1, name: tl(lv.name), bank: tl(lv.bank) }));
  toloPlay.react("happy", 1600);
}

function goHome() {
  audio.play("click");
  cancelDrag(); closeDone(); closeSheets();
  $("#intro-ov").classList.remove("show");
  setScreen("home");
  homeSpeech.say(t("pickLevel"));
}
function restart() {
  audio.play("click");
  cancelDrag(); closeDone(); closeSheets();
  $("#intro-ov").classList.remove("show");
  resetLevel(S.level);
  S.mode = "play";
  playSpeech.say(t("freshStart"));
  toloPlay.react("happy", 1200);
}
function toggleHints() {
  S.hints = !S.hints; store.save();
  audio.play("click");
  playSpeech.say(S.hints ? t("hintsOn") : t("hintsOff"));
  renderDock();
}
function toggleSound() { audio.on = !audio.on; store.save(); audio.play("click"); renderDock(); renderHomeSound(); }
function setLang(l, announce = true) {
  S.lang = l;
  document.documentElement.lang = l;
  store.save();
  applyTexts();
  if (announce) {
    audio.play("lang");
    if (S.mode === "home") homeSpeech.say(t("homeHello"));
    else playSpeech.say(t("langChanged"));
    react("happy", 1200);
  }
  if (S.mode === "intro") { S.pages = rulePages(); renderIntro(); }
}
function cycleLang() { setLang(LANGS[(LANGS.indexOf(S.lang) + 1) % LANGS.length]); }

function elapsed() {
  const end = S.endTime ?? S.pausedAt ?? performance.now();
  return Math.max(0, Math.floor((end - S.startTime) / 1000));
}
const timeText = () => { const s = elapsed(); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

// ================================================================ SCORING
function correct(card, reg, x, y) {
  const sid = reg.sid;
  card.placed = sid;
  S.placed.set(sid, card);
  S.streak++;
  S.bestStreak = Math.max(S.bestStreak, S.streak);
  const pts = 10 + (S.streak >= 3 ? 5 : 0);
  S.score += pts;
  const isStreak = S.streak >= 3;
  const word = isStreak ? t("inARow", { n: S.streak }) : pick(t("praise"));
  playSpeech.say(`${word} ${tl(card.fact)}`);
  toloPlay.react(isStreak ? "cheer" : "happy", isStreak ? 2600 : 2000);

  paintMap();
  addLabel(sid, true);
  mapCelebrate(reg);
  const [lx, ly] = toScreen(reg.label[0], reg.label[1]);
  flash(lx, ly);
  burst(x, y, isStreak ? 95 : 70, isStreak ? 13 : 11);
  popup(`+${pts}`, x, y - 20);
  praise(word, stateName(sid), isStreak);
  if (isStreak) { cannons(); audio.play("streak", S.streak - 1); buzz([30, 40, 30, 40, 60]); }
  else { audio.play("correct", S.streak - 1); buzz([25, 40, 25]); }
  if (S.streak > 0 && S.streak % 5 === 0) petalShower();
  if (LV().images) setTimeout(() => showPhoto(card, sid), 450);
  removeCardEl(card);
  renderPlayChrome(true);
  if (S.placed.size === S.cards.length) setTimeout(finishLevel, 1300);
}

function wrong(card, reg) {
  S.mistakes++;
  S.streak = 0;
  reg.el.classList.remove("wrong"); void reg.el.getBBox(); reg.el.classList.add("wrong");
  setTimeout(() => reg.el.classList.remove("wrong"), 850);
  const tail = S.placed.has(reg.sid) ? t("tryAnother") : t("tryAgain");
  playSpeech.say(t("oops", { state: stateName(reg.sid), tail }));
  toloPlay.react("oops", 1700);
  audio.play("wrong");
  buzz(70);
  renderPlayChrome(true);
}

function finishLevel() {
  S.endTime = performance.now();
  S.mode = "done";
  hidePhoto();
  const key = LV().key, n = stars();
  S.best[key] = Math.max(S.best[key] || 0, n);
  store.save();
  audio.play("win");
  buzz([60, 60, 60, 60, 200]);
  toloDone.react("cheer", Infinity);
  rain(180); petalShower(70);
  for (let i = 0; i < 6; i++) setTimeout(() => S.mode === "done" && firework(rand(innerWidth * .15, innerWidth * .85), rand(innerHeight * .12, innerHeight * .45)), 400 + i * 420);
  setTimeout(() => S.mode === "done" && cannons(), 900);
  renderDone(n);
  $("#done-ov").classList.add("show");
  for (let i = 0; i < 3; i++) {
    setTimeout(() => {
      const s = $$("#done-stars svg")[i];
      if (!s || S.mode !== "done") return;
      s.classList.add("in");
      if (i < n) { audio.play("star", i); const r = s.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 26, 7); }
    }, 700 + i * 380);
  }
}
function closeDone() { $("#done-ov").classList.remove("show"); }

// ------------------------------------------------------------ photo pop (picture levels)
let photoTimer = 0;
function showPhoto(card, sid) {
  const box = $("#photo-pop");
  const p = Photos.known(card.wiki);
  box.style.setProperty("--c", card.color);
  $(".pic", box).innerHTML = p && p.src ? `<img alt="" src="${esc(p.src)}">` : `<span>${LV().emoji}</span>`;
  $("b", box).textContent = tl(card.text);
  $("small", box).textContent = stateName(sid);
  box.classList.remove("show", "hide"); void box.offsetWidth; box.classList.add("show");
  audio.play("photo");
  clearTimeout(photoTimer);
  photoTimer = setTimeout(() => hidePhoto(), 3600);
}
function hidePhoto(now) {
  const box = $("#photo-pop");
  clearTimeout(photoTimer);
  if (!box.classList.contains("show")) return;
  box.classList.remove("show");
  if (now) return;
  box.classList.add("hide");
}

// ================================================================ RENDERING
function setScreen(name) {
  app.dataset.screen = name;
  S.mode = name === "home" ? "home" : S.mode;
  if (name === "home") renderHome();
  requestAnimationFrame(measureMap);
}

function applyTexts() {
  $$("[data-t]").forEach((e) => { e.textContent = t(e.dataset.t); });
  document.title = `${t("title")} · Tolo`;
  mapSvg.setAttribute("aria-label", t("mapTitle"));
  $$("#lang-switch button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === S.lang)));
  $("#lang-switch").setAttribute("aria-label", t("language"));
  [["in", "zoomIn"], ["out", "zoomOut"], ["fit", "zoomFit"]].forEach(([z, k]) => {
    const b = $(`[data-zoom="${z}"]`); b.setAttribute("aria-label", t(k)); b.title = t(k);
  });
  $$(".sheet-close").forEach((b) => b.setAttribute("aria-label", t("close")));
  renderHome(); renderPlayChrome(); paintMap(); renderDock();
  S.cards.forEach((c) => { if (c.el) fillCard(c.el, c); });
  if (S.mode === "done") renderDone(stars());
  if ($("#picker-ov").classList.contains("show")) renderPicker();
  if ($("#credits-ov").classList.contains("show")) renderCredits();
}

function renderHomeSound() {
  const b = $("#home-sound");
  b.innerHTML = icon(audio.on ? "i-sound" : "i-mute", "#1C3326");
  b.setAttribute("aria-label", t("tipSound", { s: audio.on ? t("on") : t("off") }));
}
function levelCardsHTML(current) {
  return LEVELS.map((lv, i) => {
    const open = unlocked(i), got = S.best[lv.key] || 0;
    const st = [0, 1, 2].map((k) => icon("i-star", k < got ? "#1C3326" : open ? "rgba(255,255,255,.8)" : "#D3D9CB")).join("");
    return `<button class="level-card${open ? "" : " locked"}${current && i === S.level ? " current" : ""}" style="--c:${lv.color}" data-level="${i}" ${open ? "" : 'aria-disabled="true"'}>
      <span class="emo" aria-hidden="true">${lv.emoji}</span>
      <span class="lv">${esc(t("level", { n: i + 1 }))} · ${esc(t("cardsCount", { n: lv.cards.length }))}</span>
      <span class="nm">${esc(tl(lv.name))}</span>
      <span class="tg">${esc(tl(lv.tagline))}</span>
      ${lv.asOf ? `<span class="upd">${esc(t("asOf", { d: lv.asOf }))}</span>` : ""}
      <span class="row"><span class="st">${st}</span><span class="go" aria-label="${esc(open ? t("play") : t("locked"))}">${open ? icon("i-arrow") : icon("i-lock")}</span></span>
    </button>`;
  }).join("");
}
function renderHome() {
  const total = LEVELS.reduce((s, lv) => s + (S.best[lv.key] || 0), 0);
  $("#stars-total").textContent = t("starsOf", { a: total, b: LEVELS.length * 3 });
  renderHomeSound();
  $("#level-list").innerHTML = levelCardsHTML(false);
}
function renderPicker() { $("#picker-list").innerHTML = levelCardsHTML(true); }
function openPicker() { cancelDrag(); audio.play("click"); renderPicker(); $("#picker-ov").classList.add("show"); }
function renderCredits() {
  const seen = new Set(), items = [];
  for (const lv of LEVELS) {
    if (!lv.images) continue;
    for (const c of lv.cards) {
      const p = Photos.known(c.wiki);
      if (!p || !p.src || seen.has(p.src)) continue;
      seen.add(p.src);
      items.push(`<a class="credit" href="${esc(p.page || "https://commons.wikimedia.org")}" target="_blank" rel="noopener">
        <img src="${esc(p.src)}" alt="" loading="lazy"><span><b>${esc(tl(c.text))}</b>
        <em>${esc(p.author ? t("photoBy", { a: p.author }) : p.title || "Wikipedia")}</em>${p.license ? `<em>${esc(p.license)}</em>` : ""}</span></a>`);
    }
  }
  $("#credit-list").innerHTML = items.join("") || `<p>${esc(t("creditsNone"))}</p>`;
}
function openCredits() { audio.play("click"); renderCredits(); $("#credits-ov").classList.add("show"); }
function closeSheets() { $("#picker-ov").classList.remove("show"); $("#credits-ov").classList.remove("show"); }

function renderPlayChrome(bump) {
  const lv = LV();
  $("#level-line").innerHTML = `<b>${esc(t("level", { n: S.level + 1 }))}</b>&nbsp;&nbsp;${esc(tl(lv.tagline))}`;
  const chip = $("#level-chip"); chip.textContent = `${lv.emoji} ${tl(lv.name)}`; chip.style.setProperty("--c", lv.color);
  setStat("#st-score", S.score, bump);
  setStat("#st-streak", "x" + S.streak, bump);
  setStat("#st-miss", S.mistakes, bump);
  const n = S.placed.size, total = S.cards.length || NUM_STATES, C = 2 * Math.PI * 35;
  const bar = $("#ring .bar");
  bar.style.strokeDasharray = C; bar.style.strokeDashoffset = C * (1 - n / total);
  if ($("#ring-n").textContent !== String(n) && bump) { const r = $("#ring"); r.classList.remove("pop"); void r.offsetWidth; r.classList.add("pop"); }
  $("#ring-n").textContent = n;
  $("#ring-of").textContent = t("ofTotal", { t: total });
  $("#bank-title").textContent = tl(lv.bank);
  $("#bank-left").textContent = t("left", { n: S.cards.filter((c) => !c.placed).length });
  renderDock();
}
function setStat(sel, v, bump) {
  const e = $(sel), b = $("b", e);
  if (b.textContent !== String(v)) {
    b.textContent = v;
    if (bump) { e.classList.remove("bump"); void e.offsetWidth; e.classList.add("bump"); }
  }
}

function renderDock() {
  const lv = LV();
  const btn = (act, ic, tip, off, extra = "") =>
    `<button class="dock-btn${off ? " off" : ""}${extra}" data-act="${act}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${ic}</button>`;
  $("#dock").innerHTML =
    btn("home", icon("i-home"), t("tipHome")) +
    `<button class="lvl-btn" data-act="levels" style="--c:${lv.color}" aria-label="${esc(t("tipLevels"))}: ${esc(tl(lv.name))}"><i></i><span>${esc(tl(lv.name))}</span>${icon("i-arrow")}</button>` +
    `<span class="sep"></span>` +
    btn("hints", icon("i-bulb", S.hints ? "#FFC23A" : null), t("tipHints", { s: S.hints ? t("on") : t("off") }), !S.hints) +
    btn("sound", icon(audio.on ? "i-sound" : "i-mute"), t("tipSound", { s: audio.on ? t("on") : t("off") }), !audio.on) +
    btn("restart", icon("i-restart"), t("tipRestart")) +
    btn("help", icon("i-help"), t("tipHelp")) +
    btn("lang", LANG_GLYPH[S.lang], t("tipLang"), false, " lang");
}

function renderDone(n) {
  const lv = LV();
  $("#done-band").style.setProperty("--c", lv.color);
  $("#done-msg").textContent = t("doneMsg")[n];
  $("#done-stars").innerHTML = [0, 1, 2].map((i) => icon("i-star", i < n ? "#FFC23A" : "#E6EADF")).join("");
  $$("#done-stars svg").forEach((s, i) => { if (i < n) s.style.filter = "drop-shadow(0 4px 0 #E69A0E)"; });
  const stats = [["score", S.score, "#FFE08A"], ["time", timeText(), "#D4CEFA"], ["mistakes", S.mistakes, "#FFC9DD"], ["bestStreak", "x" + S.bestStreak, "#C2EBDD"]];
  $("#done-grid").innerHTML = stats.map(([k, v, c]) => `<div class="stat" style="--c:${c}"><span>${esc(t(k))}</span><b>${esc(v)}</b></div>`).join("");
  const hasNext = S.level + 1 < LEVELS.length;
  $("#done-btns").innerHTML =
    `<button class="btn btn-ghost" data-act="restart">${esc(t("replay"))}</button>` +
    `<button class="btn btn-ghost" data-act="home">${esc(t("home"))}</button>` +
    `<button class="btn btn-dark" data-act="${hasNext ? "nextlevel" : "home"}">${esc(hasNext ? t("nextLevel") : t("allDone"))} ${icon("i-arrow")}</button>`;
}

function buildRays() {
  $("#rays").innerHTML = Array.from({ length: 18 }, (_, i) => {
    const a = (i * 20) * Math.PI / 180, b = ((i * 20) + 10) * Math.PI / 180;
    return `<path d="M0 0 L${Math.cos(a) * 60} ${Math.sin(a) * 60} L${Math.cos(b) * 60} ${Math.sin(b) * 60}Z" fill="#fff"/>`;
  }).join("");
}
function buildField() {
  const flower = (x, y, s, rot, o) => `<svg style="left:${x};top:${y};width:${s}px;height:${s}px;opacity:${o};transform:rotate(${rot}deg)" viewBox="-50 -50 100 100">${Array.from({ length: 14 }, (_, i) =>
    `<ellipse cx="0" cy="-31" rx="8" ry="17" fill="#FFC23A" transform="rotate(${i * 360 / 14})"/>`).join("")}<circle r="21" fill="#E8A040"/></svg>`;
  $("#field").innerHTML = flower("70%", "-4%", 160, 12, .2) + flower("88%", "34%", 74, 30, .2);
}

// ------------------------------------------------------------ bank
function fillCard(el, c) {
  const txt = tl(c.text), lv = LV();
  const p = lv.images ? Photos.known(c.wiki) : null;
  el.classList.toggle("has-img", !!lv.images);
  el.innerHTML = (lv.images ? `<span class="thumb">${p && p.src ? `<img alt="" src="${esc(p.src)}" onload="this.classList.add('ok')" onerror="this.remove()">` : ""}<i>${lv.emoji}</i></span>` : "") +
    `<span class="tag">${esc(tl(lv.tag))}</span><span class="txt">${esc(txt)}</span><span class="arrow">${icon("i-arrow", "#fff")}</span>`;
  el.classList.toggle("long", graphemes(txt).length > (lv.images ? 13 : 15));
  el.classList.toggle("xlong", Math.max(...txt.split(/\s+/).map((w) => graphemes(w).length)) > (lv.images ? 9 : 11));
  el.setAttribute("aria-label", txt);
}
function applyThumbs() {
  if (!LV().images) return;
  for (const c of S.cards) {
    if (!c.el || $(".thumb img", c.el)) continue;
    const p = Photos.known(c.wiki);
    if (p && p.src) fillCard(c.el, c);
  }
}
function buildBank(animate) {
  bank.innerHTML = "";
  bank.classList.toggle("imgs", !!LV().images);
  S.cards.forEach((c, k) => {
    if (c.placed) return;
    const el = document.createElement("button");
    el.className = "card" + (animate ? " enter" : "");
    el.style.setProperty("--c", c.color);
    el.style.setProperty("--i", k);
    el.dataset.i = c.id;
    fillCard(el, c);
    c.el = el;
    bank.appendChild(el);
    if (animate) setTimeout(() => el.classList.remove("enter"), 1400);
  });
  bank.scrollTop = 0; bank.scrollLeft = 0;
}
function removeCardEl(card) {
  const el = card.el;
  const others = $$(".card", bank).filter((x) => x !== el);
  const first = new Map(others.map((x) => [x, x.getBoundingClientRect()]));
  el.classList.remove("lifted"); el.classList.add("leave");
  setTimeout(() => {
    el.remove(); card.el = null;
    for (const x of others) {
      const a = first.get(x), b = x.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if ((dx || dy) && !reduceMotion) x.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.3,1.25,.5,1)" });
    }
    if (!$(".card", bank)) bank.innerHTML = `<div class="bank-empty">${esc(t("allPlaced"))}</div>`;
  }, 320);
}
const bankAxis = () => (getComputedStyle(bank).display === "flex" ? "x" : "y");

// ================================================================ DRAG & DROP
const drag = { pending: null, active: null };

function makeGhost(card) {
  const g = document.createElement("div");
  g.className = "ghost";
  g.innerHTML = `<span class="pill" hidden><i></i><b></b></span><div class="card" style="--c:${card.color}"></div>`;
  fillCard($(".card", g), card);
  layer.appendChild(g);
  return g;
}
function startDrag(card, x, y, touch) {
  clearSelection();
  hidePhoto();
  const ghost = makeGhost(card);
  drag.active = { card, ghost, x, y, gx: x, gy: y, vx: 0, lastX: x, hintKey: "", over: false, touch };
  layer.classList.toggle("touching", touch);
  $(".loupe-name", loupe).textContent = tl(card.text);
  card.el.classList.add("lifted");
  reticle.classList.toggle("touch", touch);
  audio.play("pick");
  buzz(12);
  toloPlay.react("think", Infinity);
}
// the card lands exactly where the finger / mouse is
const dropPoint = (a) => [a.x, a.y];

// the touch magnifier: a round window above the finger showing the map underneath, enlarged
function placeLoupe(a, px, py) {
  const show = a.touch && a.over;
  loupe.style.display = show ? "block" : "none";
  if (!show) return;
  const D = loupe.offsetWidth || 150, R = D / 2, gap = 34;
  let lx = px, ly = py - R - gap - 26;                         // above the finger…
  if (ly - R < 6) { ly = py; lx = px + (px < innerWidth / 2 ? 1 : -1) * (R + gap + 20); }   // …or beside it near the top
  lx = clamp(lx, R + 6, innerWidth - R - 6);
  loupe.style.transform = `translate(${lx - R}px,${ly - R}px)`;
  const p = toMap(px, py);
  if (!p) return;
  const r = R / (mapScale * LOUPE_ZOOM);
  loupeSvg.setAttribute("viewBox", `${(p[0] - r).toFixed(2)} ${(p[1] - r).toFixed(2)} ${(2 * r).toFixed(2)} ${(2 * r).toFixed(2)}`);
}

function updateDrag(a) {
  const [px, py] = dropPoint(a);
  a.gx += (px - a.gx) * .5; a.gy += (py - a.gy) * .5;
  a.vx = a.vx * .7 + (a.x - a.lastX) * .3; a.lastX = a.x;
  const hit = hitTest(px, py);
  a.over = hit.kind !== "off";
  setHover(hit.kind === "state" ? hit.reg : null);
  autoPan(px, py);
  // the dragged card floats above the drop point so the map stays visible
  const tilt = clamp(-a.vx * .8, -10, 10);
  const w = 210, h = 70, sc = a.over ? .84 : (a.touch ? .9 : 1.06);
  const tx = clamp(a.gx - w / 2, 4 - w * (1 - sc) / 2, innerWidth - 4 - w * (1 + sc) / 2);
  const ty = a.over ? a.gy - h - 22 : a.touch ? a.gy - h - 44 : a.gy - h / 2;   // on touch keep the card above the finger
  a.ghost.classList.toggle("hide", a.touch && a.over);          // on touch the loupe replaces the card over the map
  a.ghost.style.transform = `translate(${tx}px,${ty}px) rotate(${tilt}deg) scale(${sc})`;
  a.ghost.style.transformOrigin = a.over ? "50% 100%" : "50% 50%";
  reticle.style.display = a.over ? "block" : "none";
  reticle.style.left = px + "px"; reticle.style.top = py + "px";
  placeLoupe(a, px, py);
  // hot / cold hint
  let key = "", col = "#fff";
  if (!a.over) key = "dragOnto";
  else if (S.hints) {
    const d = targetDistance(a.card, px, py);
    for (const [lim, k, c] of HINTS) if (d <= lim) { key = k; col = c; break; }
  }
  if (a.over && S.hints) audio.proximity(key);
  if (key !== a.hintKey) {
    a.hintKey = key;
    const pill = $(".pill", a.ghost), cardEl = $(".card", a.ghost);
    pill.hidden = !key;
    pill.classList.toggle("fire", key === "fire");
    $("b", pill).textContent = key ? t(key) : "";
    a.ghost.style.setProperty("--hc", col);
    const hc = a.over && S.hints && key ? col : "#FFC23A";
    reticle.style.setProperty("--hc", hc);
    reticle.classList.toggle("fire", key === "fire");
    loupe.style.setProperty("--hc", hc);
    loupe.classList.toggle("fire", key === "fire");
    $(".loupe-hint", loupe).textContent = a.over && S.hints && key ? t(key) : "";
    cardEl.classList.toggle("hinted", a.over && S.hints && !!key);
    if (key === "fire") buzz(15);
  }
}
// when zoomed in, dragging near the edge of the map slides the map along
function autoPan(px, py) {
  if (zoomLevel() < 1.02) return;
  const r = stage.getBoundingClientRect(), m = 44;
  if (px < r.left || px > r.right || py < r.top || py > r.bottom) return;
  const push = (d) => (d < m ? (m - d) / m * 9 : 0);
  const dx = push(px - r.left) - push(r.right - px), dy = push(py - r.top) - push(r.bottom - py);
  if (dx || dy) panBy(dx, dy);
}
function endGhost(a, how) {
  const g = a.ghost;
  reticle.style.display = "none";
  loupe.style.display = "none";
  setHover(null);
  if (how === "vanish") {
    g.classList.add("vanish");
    g.style.transform += " scale(.2)";
    setTimeout(() => g.remove(), 360);
  } else {
    const el = a.card.el;
    if (!el) { g.remove(); return; }
    const r = el.getBoundingClientRect();
    g.classList.add("flyback");
    g.style.transformOrigin = "0 0";
    g.style.transform = `translate(${r.left}px,${r.top}px) scale(${r.width / 210},${r.height / 70})`;
    setTimeout(() => {
      g.remove();
      el.classList.remove("lifted");
      if (how === "shake") { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); }
    }, 320);
  }
}
function cancelDrag() {
  if (drag.active) { endGhost(drag.active, "back"); drag.active = null; }
  drag.pending = null;
  clearSelection();
}

// The single place where a card meets the map (drag or tap)
function placeCard(card, x, y) {
  const hit = hitTest(x, y);
  toloPlay.react("idle", 1);
  if (hit.kind === "state") {
    const sid = hit.reg.sid;
    if (openTargets(card).includes(sid)) { correct(card, hit.reg, x, y); return "vanish"; }
    if (card.accept.includes(sid)) {
      playSpeech.say(t("alreadyDone", { state: stateName(sid) }));
      toloPlay.react("think", 1500); audio.play("soft");
      return "back";
    }
    wrong(card, hit.reg);
    return "shake";
  }
  if (hit.kind === "ut") {
    playSpeech.say(t("ut", { ut: utName(hit.reg.name) }));
    toloPlay.react("oops", 1500); audio.play("soft"); buzz(40);
    return "shake";
  }
  if (hit.kind === "sea") {
    playSpeech.say(t("sea"));
    toloPlay.react("oops", 1400); audio.play("sea"); buzz(40);
    return "shake";
  }
  return "back";
}

function clearSelection() {
  if (S.selected?.el) S.selected.el.classList.remove("selected");
  S.selected = null;
}

bank.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".card");
  if (!el || S.mode !== "play" || drag.active || e.button > 0) return;
  const card = S.cards[+el.dataset.i];
  if (!card || card.placed) return;
  audio.ensure();
  drag.pending = { card, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, id: e.pointerId, type: e.pointerType, axis: bankAxis(), mode: null };
  if (e.pointerType === "mouse") e.preventDefault();
});
// Phones (iPhone Safari especially) may otherwise start scrolling, a long-press menu or a native image drag
// in the middle of a card drag, which cancels it. We scroll the card strip ourselves, so block the defaults.
bank.addEventListener("touchstart", (e) => { if (S.mode === "play" && e.target.closest(".card")) e.preventDefault(); }, { passive: false });
document.addEventListener("touchmove", (e) => { if (drag.active || drag.pending) e.preventDefault(); }, { passive: false });
stage.addEventListener("touchmove", (e) => { if (S.mode === "play") e.preventDefault(); }, { passive: false });
bank.addEventListener("dragstart", (e) => e.preventDefault());
bank.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("pointermove", (e) => {
  pointer = [e.clientX, e.clientY];
  const p = drag.pending;
  if (p && e.pointerId === p.id && !drag.active) {
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!p.mode && Math.hypot(dx, dy) > 7) {
      const along = p.axis === "y" ? Math.abs(dy) > Math.abs(dx) * 1.15 : Math.abs(dx) > Math.abs(dy) * 1.15;
      p.mode = p.type !== "mouse" && along ? "scroll" : "drag";
      if (p.mode === "drag") { startDrag(p.card, e.clientX, e.clientY, p.type !== "mouse"); drag.pending = null; }
    }
    if (p.mode === "scroll") {
      if (p.axis === "y") bank.scrollTop -= e.clientY - p.ly; else bank.scrollLeft -= e.clientX - p.lx;
    }
    p.lx = e.clientX; p.ly = e.clientY;
  }
  if (drag.active) { drag.active.x = e.clientX; drag.active.y = e.clientY; }
}, { passive: true });
window.addEventListener("pointerup", (e) => {
  const a = drag.active;
  if (a) {
    drag.active = null;
    Object.assign(a, { x: e.clientX, y: e.clientY });
    updateDrag(a);
    const [px, py] = dropPoint(a);
    endGhost(a, placeCard(a.card, px, py));
    return;
  }
  const p = drag.pending;
  if (p && e.pointerId === p.id) {
    drag.pending = null;
    if (!p.mode) { // a tap: select the card, then tap the map
      const same = S.selected === p.card;
      clearSelection();
      if (!same) { S.selected = p.card; p.card.el.classList.add("selected"); playSpeech.say(t("tapNow")); audio.play("select"); buzz(10); }
    }
  }
});
window.addEventListener("pointercancel", (e) => { if (!gest.pts.has(e.pointerId)) cancelDrag(); });
window.addEventListener("blur", () => cancelDrag());

// ================================================================ MAP GESTURES: tap, pan, pinch, wheel
const gest = { pts: new Map(), mode: null, moved: false, suppress: false };
stage.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".zoom-ctrl") || drag.active || S.mode !== "play") return;
  stage.setPointerCapture?.(e.pointerId);
  gest.pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (gest.pts.size === 1) {
    gest.mode = "tap"; gest.moved = false; gest.start = [e.clientX, e.clientY]; gest.last = [e.clientX, e.clientY];
  } else if (gest.pts.size === 2) {
    const [a, b] = [...gest.pts.values()];
    gest.mode = "pinch"; gest.moved = true;
    gest.d0 = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    gest.mid0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    gest.v0 = { ...view }; gest.s0 = mapScale;
    gest.p0 = toMap(gest.mid0[0], gest.mid0[1]);
  }
});
stage.addEventListener("pointermove", (e) => {
  if (!gest.pts.has(e.pointerId)) return;
  gest.pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (gest.mode === "pinch" && gest.pts.size >= 2) {
    const [a, b] = [...gest.pts.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const w = clamp(gest.v0.w * gest.d0 / d, VB.w / MAX_ZOOM, VB.w);
    const s = gest.s0 * gest.v0.w / w;                         // new pixels-per-unit
    const offX = gest.mid0[0] - (gest.p0[0] - gest.v0.x) * gest.s0, offY = gest.mid0[1] - (gest.p0[1] - gest.v0.y) * gest.s0;
    setView(gest.p0[0] - (mid[0] - offX) / s, gest.p0[1] - (mid[1] - offY) / s, w);
    showZoomBadge();
  } else if (gest.mode === "tap" || gest.mode === "pan") {
    if (Math.hypot(e.clientX - gest.start[0], e.clientY - gest.start[1]) > 8 && zoomLevel() > 1.02) { gest.mode = "pan"; gest.moved = true; stage.classList.add("panning"); }
    if (gest.mode === "pan") panBy(e.clientX - gest.last[0], e.clientY - gest.last[1]);
    gest.last = [e.clientX, e.clientY];
  }
});
const endGesture = (e) => {
  if (!gest.pts.delete(e.pointerId)) return;
  if (gest.pts.size === 1 && gest.mode === "pinch") { gest.mode = "pan"; gest.last = [...gest.pts.values()][0]; gest.start = gest.last; }
  if (!gest.pts.size) { if (gest.moved) gest.suppress = true; gest.mode = null; stage.classList.remove("panning"); }
};
stage.addEventListener("pointerup", endGesture);
stage.addEventListener("pointercancel", endGesture);
stage.addEventListener("wheel", (e) => {
  if (S.mode !== "play") return;
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0018)));
}, { passive: false });
stage.addEventListener("dblclick", (e) => { if (S.mode === "play" && !e.target.closest(".zoom-ctrl")) { audio.play("zoomIn"); zoomAt(e.clientX, e.clientY, 1.8, true); } });
$("#zoom-ctrl").addEventListener("click", (e) => { const b = e.target.closest("[data-zoom]"); if (b && !b.disabled) { audio.ensure(); zoomButton(b.dataset.zoom); } });

stage.addEventListener("click", (e) => {
  if (S.mode !== "play" || e.target.closest(".zoom-ctrl")) return;
  if (gest.suppress) { gest.suppress = false; return; }
  if (S.selected) {
    const card = S.selected;
    clearSelection();
    const how = placeCard(card, e.clientX, e.clientY);
    if (how === "shake" && card.el) { card.el.classList.remove("shake"); void card.el.offsetWidth; card.el.classList.add("shake"); }
    return;
  }
  const hit = hitTest(e.clientX, e.clientY);
  if (hit.kind === "state" && S.placed.has(hit.reg.sid)) {   // tap a found state to hear its fact again
    const c = S.placed.get(hit.reg.sid);
    playSpeech.say(`${stateName(hit.reg.sid)}: ${tl(c.fact)}`, true);
    toloPlay.react("happy", 1400);
    mapCelebrate(hit.reg);
    if (LV().images) showPhoto(c, hit.reg.sid); else audio.play("click");
  }
});

// ================================================================ INPUT: buttons & keys
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act],[data-level],[data-lang]");
  if (!b) {
    const ov = e.target.classList?.contains("overlay") ? e.target : null;      // tap outside a sheet closes it
    if (ov && (ov.id === "picker-ov" || ov.id === "credits-ov")) closeSheets();
    return;
  }
  audio.ensure();
  if (b.dataset.level !== undefined) { startLevel(+b.dataset.level); return; }
  if (b.dataset.lang) { setLang(b.dataset.lang); return; }
  ({
    home: goHome, hints: toggleHints, sound: toggleSound, restart, help: openRules, lang: cycleLang,
    levels: openPicker, credits: openCredits, close: () => { audio.play("click"); closeSheets(); },
    next: nextPage, skip: () => { audio.play("page"); closeRules(); },
    nextlevel: () => startLevel(S.level + 1),
  })[b.dataset.act]?.();
});
$("#home-sound").addEventListener("click", toggleSound);
$("#intro").addEventListener("click", (e) => { if (!e.target.closest("button")) nextPage(); });

document.addEventListener("keydown", (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  audio.ensure();
  const k = e.key.toLowerCase();
  if (k === "escape") {
    if ($("#picker-ov").classList.contains("show") || $("#credits-ov").classList.contains("show")) { closeSheets(); return; }
    if (S.mode !== "home") goHome();
    return;
  }
  if (k === "l") { cycleLang(); return; }
  if (S.mode === "home") {
    if (k === "u") { S.unlockAll = true; homeSpeech.say(t("teacher")); toloHome.react("cheer", 1800); renderHome(); renderDock(); petalShower(60); audio.play("lang"); }
    else if (/^[1-9]$/.test(k) && +k <= LEVELS.length) startLevel(+k - 1);
  } else if (S.mode === "intro") {
    if (["enter", " ", "arrowright"].includes(k)) { e.preventDefault(); nextPage(); }
  } else {
    if (k === "r") restart();
    else if (k === "h" && S.mode === "play") toggleHints();
    else if (k === "m") toggleSound();
    else if ((k === "?" || k === "/") && S.mode === "play") openRules();
    else if ((k === "+" || k === "=") && S.mode === "play") zoomButton("in");
    else if ((k === "-" || k === "_") && S.mode === "play") zoomButton("out");
    else if (k === "0" && S.mode === "play") zoomButton("fit");
  }
});

// pause the clock while the tab is hidden
document.addEventListener("visibilitychange", () => {
  if (S.mode !== "play") return;
  if (document.hidden) { if (S.pausedAt === null) S.pausedAt = performance.now(); }
  else if (S.pausedAt !== null) { S.startTime += performance.now() - S.pausedAt; S.pausedAt = null; }
});
function setVH() {
  const h = (window.visualViewport && visualViewport.height) || innerHeight;
  document.documentElement.style.setProperty("--app-h", h + "px");
}
setVH();
addEventListener("resize", () => { setVH(); FX.resize(); measureMap(); });
window.visualViewport?.addEventListener("resize", () => { setVH(); measureMap(); });
addEventListener("orientationchange", () => setTimeout(() => { setVH(); FX.resize(); measureMap(); }, 250));
addEventListener("online", () => { if (S.cards.length && LV().images) Photos.load(S.cards.map((c) => c.wiki)).then(applyThumbs); });

// ================================================================ MAIN LOOP
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(64, now - lastFrame); lastFrame = now;
  for (const s of [homeSpeech, playSpeech, introSpeech]) s.tick(dt);
  const look = drag.active ? dropPoint(drag.active) : pointer;
  if (S.mode === "home") toloHome.update(now, look, homeSpeech.talking);
  else {
    toloPlay.update(now, look, playSpeech.talking);
    if (S.mode === "intro") toloIntro.update(now, look, introSpeech.talking);
    if (S.mode === "done") toloDone.update(now, null, false);
    const tt = timeText();
    const tb = $("#st-time b"); if (tb.textContent !== tt) tb.textContent = tt;
  }
  if (S.mode === "intro" && S.page === S.pages.length - 1 && !introSpeech.talking && toloIntro.mood === "idle") toloIntro.react("happy", 1e9);
  if (S.mode === "intro" && S.page !== S.pages.length - 1 && toloIntro.mood === "happy") toloIntro.react("idle", 1);
  if (drag.active) updateDrag(drag.active);
  requestAnimationFrame(frame);
}

// ================================================================ BOOT
buildMap();
buildRays();
buildField();
FX.resize();
document.documentElement.lang = S.lang;
resetLevel(0);
applyTexts();
setScreen("home");
homeSpeech.say(S.unlockAll ? t("teacher") : t("homeHello"));
requestAnimationFrame(frame);
if (document.fonts) document.fonts.ready.then(measureMap);
if (/[?&]debug\b/.test(location.search)) window.__tolo = { S, bySid, inside, toScreen, LEVELS, finishLevel, correct, Photos, view, zoomAt };
})();

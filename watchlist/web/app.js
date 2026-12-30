'use strict';

/* ================================================================ basics */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TYPES = ['tv', 'anime', 'movie'];
const TYPE_PLURAL = { tv: 'TV Shows', anime: 'Anime', movie: 'Movies' };
const TYPE_ONE = { tv: 'TV show', anime: 'anime', movie: 'movie' };
const TYPE_KIND = { tv: 'SERIES', anime: 'ANIME', movie: 'FILM' };
const ROW_SIZE = 6;

const ICON = {
  people: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm7.5-1a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 13c-3.3 0-7 1.6-7 4v3h14v-3c0-2.4-3.7-4-7-4zm7.5-1c-.5 0-1 0-1.6.1 1.3.9 2.1 2.2 2.1 3.9v3h5v-2.6c0-2.3-3.2-4.4-5.5-4.4z"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M6 4l15 8-15 8z"/></svg>',
  info: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2zm0-8h-2V7h2z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7z"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M11 3h2v9.6l3.3-3.3 1.4 1.4L12 16.4l-5.7-5.7 1.4-1.4 3.3 3.3zM4 18h16v2H4z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M9 16.2l-3.5-3.5L4 14.2l5 5 11-11-1.4-1.4z"/></svg>',
  pc: '<svg viewBox="0 0 24 24"><path d="M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7v2h3v2H7v-2h3v-2H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v9h16V6z"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-3a15.7 15.7 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8zM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4zM4.3 14a8.2 8.2 0 0 1 0-4h3.4a16.5 16.5 0 0 0 0 4zm.8 2h3a15.7 15.7 0 0 0 1.4 3.6A8 8 0 0 1 5.1 16zm3-8h-3a8 8 0 0 1 4.4-3.6C8.9 5.5 8.4 6.7 8.1 8zM12 20c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4zm2.3-6H9.7a14.7 14.7 0 0 1 0-4h4.6a14.7 14.7 0 0 1 0 4zm.2 5.6c.6-1.1 1.1-2.3 1.4-3.6h3a8 8 0 0 1-4.4 3.6zm1.8-5.6a16.5 16.5 0 0 0 0-4h3.4a8.2 8.2 0 0 1 0 4z"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4zm2 2v12h12V6zm3 2l6 4-6 4z"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 5h7l2 2h9v12H3z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><path d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"/></svg>',
};

const S = {
  items: [], collections: [], status: {},
  sort: (() => { try { return localStorage.getItem('sort') || 'popular'; } catch { return 'popular'; } })(),   // see SORTS
  genre: '',
  query: '',
  featured: null,
  folderSel: {},       // per section: '' (all), 'none' (not in a folder) or a folder id
  library: {},         // what was found in the downloads folder
  sel: { on: false, ids: new Set() },   // Select: several titles picked at once
};

const DL_ORDER = ['anime', 'tv', 'movie'];
const hasFiles = (item) => !!item.local_folder || !!(S.library.items || {})[item.id];
const fmtTime = (sec) => {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60); const x = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
const posKey = (item, ep) => (isSeries(item) ? `${ep.season}:${ep.episode}` : 'movie');
const savedPos = (item, ep) => {
  const p = (item.positions || {})[posKey(item, ep || item.progress)];
  return p && p.pos >= 30 && !(p.dur && (p.pos / p.dur >= 0.9 || p.dur - p.pos <= 120)) ? p : null;
};

const sectionFolders = (type) => S.collections.filter((c) => c.type === type);
const globalCollections = () => S.collections.filter((c) => !c.type);

function partyGuestNote(text) {
  if ($('.party-guest-note')) return;
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad party-guest-note">
    <h2>The host chooses what plays</h2><p class="sub">${esc(text)}</p>
    <div class="btns"><button class="btn btn-white" data-pg="ok">OK</button><button class="btn btn-ghost" data-pg="leave">Leave the party</button></div></div>`);
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b) return;
    if (b.dataset.pg === 'leave') { try { await api('POST', '/api/party/leave'); await pollParty(); toast('You left the watch party'); } catch (er) { fail(er); } }
    closeModal(wrap);
  });
}

// Something asked for every second or so while it goes on: asked again a few times when it
// doesn't answer (a moment's Wi-Fi blip), the error only then.
async function again(ask, tries = 5) {
  for (let n = 1; ; n++) {
    try { return await ask(); } catch (e) { if (n >= tries || e.status === 404) throw e; }
    await new Promise((r) => setTimeout(r, 700 * n));
  }
}

async function api(method, path, body) {
  const opts = { method, headers: { 'X-Watchlist': '1' } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  const worked = method === 'GET' ? null : buttonWorks();
  try {
    res = await fetch(path, opts).finally(worked || undefined);
    api.misses = 0;
  } catch {
    if (REMOTE) {
      // (a phone: the PC is asleep, closed, or on another network - said once a few requests in a
      // row haven't reached it: a moment's Wi-Fi blip mid-video isn't that; the player's own
      // reports of where it is wait longer still)
      api.misses = (api.misses || 0) + 1;
      if (api.misses >= (/\/api\/web\/\w+\/state$/.test(path) ? 4 : 2)) showUnreachable();
      const err = new Error("Your PC isn't reachable right now");
      err.shown = !!document.getElementById('away-screen');       // (else a toast says so, for what was pressed)
      throw err;
    }
    throw new Error('The Watch Anything window lost its connection - is the app still running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `request failed (${res.status})`);
    err.code = data.code || '';
    err.status = res.status;
    if (err.code === 'unpaired') {
      showPairing();                           // (a phone that isn't connected yet, or was removed)
      err.shown = true;
    }
    if (err.code === 'party_guest') {
      // In someone's watch party: a popup saying who chooses (whatever button was pressed).
      partyGuestNote(err.message);
      err.shown = true;
    }
    throw err;
  }
  if (method === 'POST' && path === '/api/items') sfx('add');
  if (data && data.open_here) openHere(data.open_here);
  if (data && data.player === 'web' && data.session && data.entries) openWebPlayer(data);   // (a phone: its own player)
  return data;
}

// Text copied: by the browser's clipboard where it's allowed (this computer), else the old way
// (a phone over your network, where pages aren't https). True when it was copied.
async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch { /* the old way */ }
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  box.remove();
  return ok;
}

function toast(message, kind = '', ms = 0) {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 200); }, ms || (kind === 'error' ? 6000 : 3500));
}
const fail = (e) => { if (!e?.shown) toast(e.message || String(e), 'error'); };

// Small sounds for small things (Settings → Look → Sounds): made on the spot, no files.
let audioCtx = null;
const SOUNDS = {
  add: [[660, 0, 0.09], [990, 0.07, 0.13]],     // a title added
  close: [[440, 0, 0.06], [330, 0.04, 0.08]],   // a window closed
  nav: [[740, 0, 0.05]],                         // another section
  select: [[880, 0, 0.035]],                     // picked in Select
  done: [[523, 0, 0.08], [784, 0.08, 0.15]],    // a step of the setup guide done
};
function sfx(name) {
  if (S.status?.sounds === false || !SOUNDS[name] || document.body.classList.contains('party-window')) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + 0.01;
    for (const [freq, at, len] of SOUNDS[name]) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(0.05, t0 + at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch { /* no sound on this computer */ }
}

const regionName = (code) => {
  try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch { return code; }
};
const fmtRating = (r) => (r == null ? '' : Number(r).toFixed(1));
const fmtRuntime = (m) => (!m ? '' : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`);
const fmtMoney = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${Math.round(n / 1e6)}M` : `$${n.toLocaleString()}`);
const epLabel = (p) => `S${p.season} E${p.episode}`;
const isSeries = (item) => item.format === 'series';
const isMac = () => S.status.platform === 'darwin';
const pcName = () => (S.status?.platform === 'android' ? 'phone' : isMac() ? 'Mac' : 'PC');
const browserName = () => (S.status?.platform === 'android' ? 'its app or your browser'
  : S.status.browser === 'builtin' ? 'a window of this app'
  : /opera\s*gx/i.test(S.status.browser || '') ? 'Opera GX' : 'your browser');
const findItem = (id) => S.items.find((i) => i.id === id);

function upsert(item) {
  const i = S.items.findIndex((x) => x.id === item.id);
  if (i >= 0) S.items[i] = item; else S.items.push(item);
}

/* ---- On a phone (the Android app) */

const onPhone = () => S.status?.platform === 'android';
// Plays in a player of its own: the phone app's, or a phone's over the network (unless it
// chose the PC's screen) - not this computer's mpv or VLC.
const ownPlayer = () => onPhone() || (REMOTE && S.device?.play_on !== 'pc');
const phone = () => window.Android;          // the phone app's side (play, openUrl, share, files)

// Choose a file or folder: the computer's own dialog, or on a phone the app's file browser.
async function browse(opts) {
  if (!onPhone() && !REMOTE) return api('POST', '/api/browse', opts);
  if (onPhone() && phone()?.hasFiles && !phone().hasFiles()) {
    const ok = await confirmModal('Allow access to your files?', 'To play your downloads and pick files, Watch Anything needs "All files access". Android opens the setting - switch it on, then come back.', 'Open the setting');
    if (ok) phone().askForFiles();
    return { path: '' };
  }
  return new Promise((resolve) => {
    const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
      <h2>${esc(opts.title || 'Choose')}</h2>${REMOTE ? '<p class="fs-where">🖥 On your PC</p>' : ''}<div class="fs-places"></div><div class="fs-path muted small"></div>
      <div class="fs-list"><div class="spinner"></div></div>
      ${opts.kind === 'folder' ? '<div class="btns" style="margin-top:12px"><button class="btn btn-red" data-fs="pick">Use this folder</button></div>' : ''}</div>`, 'fs-modal');
    let here = '';
    let done = false;
    const finish = (path) => { if (!done) { done = true; resolve({ path }); closeModal(m); } };
    m.onClose = () => { if (!done) { done = true; resolve({ path: '' }); } };
    const open = async (path) => {
      const list = $('.fs-list', m);
      list.innerHTML = '<div class="spinner"></div>';
      try {
        const d = await api('GET', `/api/fs?path=${encodeURIComponent(path || '')}&types=${encodeURIComponent(opts.types || 'video')}`);
        here = d.path;
        $('.fs-places', m).innerHTML = d.places.map((p) => `<button class="chip" data-fs-go="${esc(p.path)}">${esc(p.name)}</button>`).join('');
        $('.fs-path', m).textContent = d.path;
        list.innerHTML = (d.parent ? `<button class="fs-row up" data-fs-go="${esc(d.parent)}">⬑ Up</button>` : '')
          + d.dirs.map((n) => `<button class="fs-row dir" data-fs-go="${esc(`${d.path}/${n}`)}">📁 ${esc(n)}</button>`).join('')
          + (opts.kind === 'folder' ? '' : d.files.map((f) => `<button class="fs-row file" data-fs-file="${esc(`${d.path}/${f.name}`)}">🎬 ${esc(f.name)}<span class="muted small">${fmtBytes(f.size)}</span></button>`).join(''))
          || '<p class="muted small">Nothing here.</p>';
      } catch (e) { list.innerHTML = `<div class="warn">${esc(e.message)}</div>`; }
    };
    m.addEventListener('click', (e) => {
      const go = e.target.closest('[data-fs-go]');
      if (go) { open(go.dataset.fsGo); return; }
      const f = e.target.closest('[data-fs-file]');
      if (f) { finish(f.dataset.fsFile); return; }
      if (e.target.closest('[data-fs="pick"]')) finish(here);
    });
    open(opts.initial || '');
  });
}

// The phone's back button: closes what's open, then goes back a page.
window.androidBack = () => {
  if ($('#menu-root').children.length) { closeMenu(); return true; }
  const top = $('#modal-root').lastElementChild;
  if (top) { closeModal(top); return true; }
  if (location.hash && location.hash !== '#/' && location.hash !== '#') { history.back(); return true; }
  return false;
};

// Settings → Look: the app's colour theme.
const THEMES = [['violet', 'Violet', '#7c5cff', '#22d3ee'], ['crimson', 'Crimson', '#e5303f', '#ff8a5c'], ['ocean', 'Ocean', '#2f7dff', '#2ee6c8'],
  ['emerald', 'Emerald', '#16b67a', '#a3e635'], ['sunset', 'Sunset', '#ff6a3d', '#ffc145'], ['rose', 'Rose', '#ec4899', '#c084fc'], ['mono', 'Mono', '#e6e6e6', '#8a8f99']];
function applyTheme(theme) {
  const t = theme && theme !== 'violet' ? theme : '';
  if ((document.body.dataset.theme || '') === t) return;
  if (t) document.body.dataset.theme = t; else delete document.body.dataset.theme;
}

// Spinners and loading shimmers keep turning smoothly when a panel redraws
// (a new one starts where the old one was, instead of jumping back).
const PHASED = '.spinner, .spin-dot, .rel-add.spin, .shimmer, .buf-shine, .pd-spin';
new MutationObserver((records) => {
  const now = performance.now();
  for (const r of records) for (const n of r.addedNodes) {
    if (n.nodeType !== 1) continue;
    const found = n.matches(PHASED) ? [n, ...n.querySelectorAll(PHASED)] : n.querySelectorAll(PHASED);
    for (const el of found) {
      const d = parseFloat(getComputedStyle(el).animationDuration) * 1000;
      if (d) el.style.animationDelay = `${-(now % d)}ms`;
    }
  }
}).observe(document.documentElement, { childList: true, subtree: true });

async function reload() {
  const data = await api('GET', '/api/state');
  // A party started or joined elsewhere (another window): its dock follows it.
  if (data.status.party && !party.st?.active) pollParty();
  S.items = data.items;
  S.collections = data.collections;
  S.status = data.status;
  S.device = data.device || null;            // (a phone over the network: which one)
  applyTheme(S.status.theme);
  document.body.classList.toggle('android', onPhone());
  document.body.classList.toggle('remote', REMOTE);
  document.body.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);
  // The simple version: everything about downloads and torrents is out of sight (kept, not lost).
  document.body.classList.toggle('simple', simpleMode());
  S.library = data.library || {};
  S.version = data.version;
  S.places = data.places;
  render();
  refreshOpenTitle();
  if (S.redrawQuestions) S.redrawQuestions();
  maybeAskQuestions();
  maybeAskSetup();
  if (S.guide) drawGuideBox();
}

// With sync on, the other computer can change the list at any time: check
// every few seconds (and when the window comes back into focus).
async function checkForChanges() {
  if (document.hidden || S.checking) return;
  S.checking = true;
  try {
    const { version, ask, places, moved } = await api('GET', `/api/version?places=${S.places ?? ''}`);
    if (version !== S.version) await reload();
    else if (moved?.length) {
      // (only where you are in something moved on: that title, not the whole list again)
      moved.forEach(upsert);
      render(); refreshOpenTitle();
    }
    S.places = places;
    if (ask && ask !== S.titleAsk) {
      // ("The wrong title" pressed in the player: the site's results, to choose the right one)
      S.titleAsk = ask;
      const got = (await api('GET', '/api/title-ask')).ask;
      const item = got && findItem(got.item_id);
      if (item) chooseSiteTitle(item, got, got.season ? { season: got.season, episode: got.episode } : null);
    }
  } catch { /* the app is closing, or busy: try again next time */ } finally { S.checking = false; }
}
setInterval(checkForChanges, 6000);
window.addEventListener('focus', checkForChanges);

// Pictures: a shimmer while they load, then they fade in. One that fails (an image
// server busy with a page of posters at once) is asked for again a few times,
// the last time in MyAnimeList's other size; only then does the title text
// behind it show instead.
const IMG_RETRIES = [900, 2500, 6000];
// MyAnimeList's picture server can't be reached from some networks at all: asking it again is no
// use. AniList's cover of the same title takes its place, asked for once for the whole page.
const covers = { got: new Map(), want: new Map(), timer: 0 };
function otherCover(src) {
  if (covers.got.has(src)) return Promise.resolve(covers.got.get(src));
  return new Promise((done) => {
    covers.want.set(src, [...(covers.want.get(src) || []), done]);
    if (!covers.timer) covers.timer = setTimeout(async () => {
      const want = covers.want;
      covers.want = new Map();
      covers.timer = 0;
      let got = {};
      try { got = (await api('POST', '/api/covers', { urls: [...want.keys()] })).covers; } catch { /* asked for again the next time */ }
      for (const [url, waiting] of want) {
        if (got[url]) covers.got.set(url, got[url]);
        waiting.forEach((d) => d(got[url] || ''));
      }
    }, 80);
  });
}
// A picture given up on is tried again when the network's back, or when you come back to the app.
function retryPictures() {
  document.querySelectorAll('img.broken').forEach((img) => {
    if (!img.dataset.src0 || Date.now() - Number(img.dataset.gaveUp || 0) < 30000) return;
    img.classList.remove('broken');
    img.classList.add('retrying');
    delete img.dataset.tries;
    delete img.dataset.other;
    img.src = img.dataset.src0;
  });
}
addEventListener('online', retryPictures);
addEventListener('focus', retryPictures);
setInterval(() => { if (!document.hidden) retryPictures(); }, 120000);
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  const src = img.dataset.src0 || img.getAttribute('src');
  const tries = Number(img.dataset.tries || 0);
  if (src && !img.dataset.other && /myanimelist\.net\//.test(src)) {
    img.dataset.src0 = src;
    img.dataset.other = '1';
    img.classList.add('retrying');
    otherCover(src).then((url) => { if (url) img.src = url; else img.dispatchEvent(new Event('error')); });
    return;
  }
  if (!src || tries >= IMG_RETRIES.length) { img.dataset.gaveUp = Date.now(); img.classList.remove('retrying'); img.classList.add('broken'); return; }
  img.dataset.src0 = src;
  img.dataset.tries = String(tries + 1);
  img.classList.add('retrying');            // no broken-picture icon while it waits
  let next = src;
  if (tries === IMG_RETRIES.length - 1 && /cdn\.myanimelist\.net/.test(src)) {
    next = /l\.(jpe?g|webp)$/i.test(src) ? src.replace(/l\.(jpe?g|webp)$/i, '.$1') : src.replace(/\.(jpe?g|webp)$/i, 'l.$1');
  } else if (tries > 0) {
    next = `${src}${src.includes('?') ? '&' : '?'}retry=${tries}`;
  }
  setTimeout(() => { if (img.isConnected && !img.classList.contains('loaded')) img.src = next; }, IMG_RETRIES[tries]);
}, true);
document.addEventListener('load', (e) => {
  if (e.target.tagName === 'IMG') { e.target.classList.add('loaded'); e.target.classList.remove('broken', 'retrying'); }
}, true);
// Pictures already loaded (from the cache) by the time they're on the page.
const settleImages = (root) => root.querySelectorAll?.('img:not(.loaded)').forEach((img) => {
  if (img.complete && img.naturalWidth) img.classList.add('loaded');
});
new MutationObserver((changes) => {
  for (const c of changes) {
    for (const n of c.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'IMG') { if (n.complete && n.naturalWidth) n.classList.add('loaded'); } else settleImages(n);
    }
  }
}).observe(document.documentElement, { childList: true, subtree: true });
// A card's slide-in plays once, not again whenever the card is moved.
document.addEventListener('animationend', (e) => {
  if (e.target.classList?.contains('enter')) e.target.classList.remove('enter');
});

/* ======================================================= sort & filter */

function popularity(item) {
  // Movies: box office first. TV: TMDB popularity. Anime: MyAnimeList members.
  if (item.type === 'movie') return [item.revenue || 0, item.popularity || 0];
  return [item.popularity || 0, 0];
}
function byPopularity(a, b) {
  const pa = popularity(a); const pb = popularity(b);
  return (pb[0] - pa[0]) || (pb[1] - pa[1]) || a.title.localeCompare(b.title);
}
// How the list can be sorted (the Sort menu at the top), and what each one says.
const SORTS = [
  ['popular', 'Most popular', 'most popular first'],
  ['newest', 'Newest release', 'newest first'],
  ['oldest', 'Oldest release', 'oldest first'],
  ['added', 'Recently added', 'recently added first'],
  ['added-old', 'Added longest ago', 'added longest ago first'],
  ['opened', 'Recently opened', 'recently opened first'],
  ['played', 'Recently watched', 'recently watched first'],
  ['rating', 'Highest rated', 'highest rated first'],
  ['review', 'Your rating', 'your highest rated first'],
  ['az', 'A to Z', 'A to Z'],
  ['za', 'Z to A', 'Z to A'],
  ['custom', 'My order', 'in your order (drag the posters)'],
];
// "My order": the posters' order you made by dragging them (kept on this computer).
function cardOrder() {
  try { return JSON.parse(localStorage.getItem('card-order') || '[]'); } catch { return []; }
}
const byTime = (key) => (a, b) => (b[key] || 0) - (a[key] || 0) || byPopularity(a, b);
function sortItems(list) {
  const arr = [...list];
  const sorts = {
    newest: (a, b) => (b.year || 0) - (a.year || 0) || byPopularity(a, b),
    oldest: (a, b) => (a.year || 9999) - (b.year || 9999) || byPopularity(a, b),
    added: byTime('added'),
    'added-old': (a, b) => (a.added || 0) - (b.added || 0) || byPopularity(a, b),
    opened: byTime('opened_at'),
    played: byTime('last_played'),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || byPopularity(a, b),
    review: (a, b) => (b.review?.stars || 0) - (a.review?.stars || 0) || byTime('opened_at')(a, b),
    az: (a, b) => a.title.localeCompare(b.title),
    za: (a, b) => b.title.localeCompare(a.title),
    custom: (() => {
      const at = new Map(cardOrder().map((id, i) => [id, i]));
      return (a, b) => (at.has(a.id) ? at.get(a.id) : 1e9) - (at.has(b.id) ? at.get(b.id) : 1e9) || byPopularity(a, b);
    })(),
  };
  arr.sort(sorts[S.sort] || byPopularity);
  return arr;
}
const applyGenre = (list) => (S.genre ? list.filter((i) => i.genres.includes(S.genre)) : list);
// Your list: everything except what you've moved to Watched (that has its own page).
// Your everyday list: not Watched, and not titles that are only in a shared collection.
const listed = () => S.items.filter((i) => !i.in_watched && i.listed !== false);
const ofType = (type) => sortItems(applyGenre(listed().filter((i) => i.type === type)));

function matchesQuery(item, q) {
  const hay = [item.title, item.original_title, ...(item.aliases || []), ...(item.genres || []),
    ...(item.cast || []), ...(item.studios || []), String(item.year || '')].join(' \u0001 ').toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

/* ============================================================ routing */

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!parts.length) return { name: 'home' };
  if (TYPES.includes(parts[0])) return { name: parts[0] };
  if (parts[0] === 'collections') return { name: 'collections', id: parts[1] };
  if (parts[0] === 'downloads' && TYPES.includes(parts[1])) return { name: 'downloads', type: parts[1] };
  if (parts[0] === 'find') return { name: 'find', mode: parts[1] || '' };
  if (parts[0] === 'watched') return { name: 'watched' };
  if (parts[0] === 'favourites') return { name: 'favourites' };
  return { name: 'home' };
}

// Updating the screen: cards that didn't change are kept as they are (their
// posters stay loaded, nothing flickers); only new or changed ones are created,
// and those slide in.
const hashText = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

function setView(view, html) {
  if (view._html === html) return;                  // (nothing changed: nothing moves)
  view._html = html;
  const rowName = (track) => { const h = track.closest('.row')?.querySelector('h2'); return h?.querySelector('a')?.getAttribute('href') || h?.textContent || ''; };
  const scrolled = new Map([...view.querySelectorAll('.row-track')].filter((t) => t.scrollLeft).map((t) => [rowName(t), t.scrollLeft]));
  const active = view.contains(document.activeElement) ? document.activeElement.closest('.card') : null;
  const focused = active && { id: active.dataset.id, row: rowName(active) };
  const old = new Map();
  view.querySelectorAll('.card[data-sig]').forEach((el) => {
    const list = old.get(el.dataset.sig) || [];
    list.push(el);
    old.set(el.dataset.sig, list);
  });
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  let fresh = 0;
  tpl.content.querySelectorAll('.card[data-sig]').forEach((el) => {
    const keep = old.get(el.dataset.sig)?.shift();
    if (keep) { keep.classList.remove('enter'); el.replaceWith(keep); }
    else {
      el.classList.add('enter');
      el.style.setProperty('--i', String(Math.min(fresh++, 14)));
    }
  });
  // The big picture at the top and what's filled in later (Latest episodes...) stay as they are too.
  const hero = view.querySelector('.hero-img'), newHero = tpl.content.querySelector('.hero-img');
  if (hero && newHero && hero.getAttribute('src') === newHero.getAttribute('src')) { hero.classList.add('kept'); newHero.replaceWith(hero); }
  ['latest-row', 'device-downloads'].forEach((id) => {
    const was = view.querySelector(`#${id}`), now = tpl.content.querySelector(`#${id}`);
    if (was && now) now.replaceWith(was);
  });
  view.replaceChildren(tpl.content);
  view.querySelectorAll('img').forEach((img) => { if (img.complete && img.naturalWidth) img.classList.add('loaded'); });
  if (scrolled.size) view.querySelectorAll('.row-track').forEach((t) => { const x = scrolled.get(rowName(t)); if (x) t.scrollLeft = x; });
  if (focused && document.activeElement === document.body) {
    [...view.querySelectorAll(`.card[data-id="${CSS.escape(focused.id)}"]`)].find((c) => rowName(c) === focused.row)?.focus({ preventScroll: true });
  }
}
const viewTarget = { set innerHTML(html) { setView($('#view'), html); } };

function render() {
  const r = route();
  $$('.nav-links a, #tabbar a').forEach((a) => a.classList.toggle('active',
    // (the phone's bar has no Watched: it's a part of Collections there)
    (a.dataset.route === r.name || (a.dataset.route === 'collections' && r.name === 'watched' && !!a.closest('#tabbar'))) && !S.query));
  renderNavButtons();
  const view = viewTarget;
  if (S.query.trim()) renderSearch(view);
  else if (r.name === 'home') renderHome(view);
  else if (TYPES.includes(r.name)) renderCategory(view, r.name);
  else if (r.name === 'downloads') renderDownloads(view, r.type);
  else if (r.name === 'find') renderFind(view, r.mode);
  else if (r.name === 'watched') renderWatched(view);
  else if (r.name === 'favourites') renderFavourites(view);
  else if (r.id) renderCollection(view, r.id);
  else renderCollections(view);
  markSelection();
}

window.addEventListener('hashchange', () => {
  if (S.query) { S.query = ''; clearSearchBox(); }
  sfx('nav');
  if (S.sel.on) { S.sel.on = false; S.sel.ids.clear(); }
  const go = () => { render(); window.scrollTo(0, 0); };
  // A smooth cross-fade between pages where the window supports it.
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = document.startViewTransition(go);
    // (a quicker page change skips this one's fade: nothing's wrong)
    [t.ready, t.finished, t.updateCallbackDone].forEach((p) => p?.catch(() => {}));
  } else {
    go();
    const view = $('#view');
    view.classList.remove('page-in');
    void view.offsetWidth;
    view.classList.add('page-in');
  }
});
window.addEventListener('scroll', () => $('#nav').classList.toggle('solid', window.scrollY > 30), { passive: true });

/* ============================================================== nav */

function renderNavButtons() {
  $('#btn-torrents')?.classList.toggle('hidden', !(S.status?.torrents?.count));
  $('#btn-party').classList.toggle('in-party', !!S.status?.party);
  $('#btn-party').title = S.status?.party ? 'Your watch party' : 'Join a watch party';
  const yearBtn = $('#btn-year');
  const sort = SORTS.find(([k]) => k === S.sort) || SORTS[0];
  yearBtn.innerHTML = `${esc(sort[1])} <span class="caret">▾</span>`;
  yearBtn.title = `Sorted: ${sort[2]} - click to change`;
  yearBtn.classList.toggle('on', S.sort !== 'popular');
  // The section links, folded into a menu when the window is narrow.
  const r = route();
  const here = $(`.nav-links a[data-route="${r.name}"]`);
  $('#browse-label').textContent = here && !S.query ? here.textContent : 'Browse';
  const genreBtn = $('#btn-genre');
  genreBtn.innerHTML = `${esc(S.genre || 'Genre')} <span class="caret">▾</span>`;
  genreBtn.classList.toggle('on', !!S.genre);
}

$('#btn-year').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('#sort-menu');
  const open = !menu.classList.contains('hidden');
  closeMenu();                           // (one menu at a time)
  if (open) return;
  menu.innerHTML = SORTS.map(([k, label]) => `<button data-sort="${k}" class="${k === S.sort ? 'sel' : ''}">${esc(label)}</button>`).join('');
  menu.classList.remove('hidden');
});
$('#sort-menu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  S.sort = b.dataset.sort;
  prefSet('sort', S.sort);
  $('#sort-menu').classList.add('hidden');
  render();
});

$('#btn-genre').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('#genre-menu');
  const open = !menu.classList.contains('hidden');
  closeMenu();                           // (one menu at a time)
  if (open) return;
  const genres = [...new Set(S.items.flatMap((i) => i.genres || []))].sort();
  menu.innerHTML = `<button data-genre="" class="${S.genre ? '' : 'sel'}">All genres</button><span></span><hr>`
    + (genres.length ? genres.map((g) => `<button data-genre="${esc(g)}" class="${g === S.genre ? 'sel' : ''}">${esc(g)}</button>`).join('')
      : '<div class="menu-label">Add some titles first</div>');
  menu.classList.remove('hidden');
});
$('#btn-browse').addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('#browse-menu');
  const open = !menu.classList.contains('hidden');
  closeMenu();                           // (one menu at a time)
  if (open) return;
  const r = route();
  menu.innerHTML = $$('.nav-links a').map((a) => `<button data-href="${a.getAttribute('href')}" class="${a.dataset.route === r.name && !S.query ? 'sel' : ''}">${esc(a.textContent)}</button>`).join('');
  menu.classList.remove('hidden');
});
$('#browse-menu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-href]');
  if (!b) return;
  $('#browse-menu').classList.add('hidden');
  if (S.query) { S.query = ''; clearSearchBox(); }
  if (location.hash === b.dataset.href || (!location.hash && b.dataset.href === '#/')) render();
  else location.hash = b.dataset.href;
});
$('#genre-menu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-genre]');
  if (!b) return;
  S.genre = b.dataset.genre;
  $('#genre-menu').classList.add('hidden');
  render();
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.dropdown')) { $('#genre-menu').classList.add('hidden'); $('#browse-menu').classList.add('hidden'); $('#sort-menu').classList.add('hidden'); }
  if (!e.target.closest('.ctx')) closeMenu();
});

let searchTimer;
function clearSearchBox() {
  $('#search').value = '';
  $('#search').closest('.search').classList.remove('filled');
}
// Clicking the section you're already on (for example Home after searching) still
// takes you back to it: the address doesn't change, so it's done here.
$$('.nav-links a, .logo').forEach((a) => a.addEventListener('click', () => {
  if (a.getAttribute('href') === (location.hash || '#/') || (a.getAttribute('href') === '#/' && !location.hash)) {
    if (S.query) { S.query = ''; clearSearchBox(); }
    render();
    window.scrollTo(0, 0);
  }
}));

$('#search').addEventListener('input', (e) => {
  e.target.closest('.search').classList.toggle('filled', !!e.target.value);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { S.query = e.target.value; render(); }, 150);
});
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.target.value = ''; S.query = ''; e.target.closest('.search').classList.remove('filled'); e.target.blur(); render(); }
});
$('#btn-settings').addEventListener('click', () => openSettings());
$('#btn-party').addEventListener('click', () => openJoinParty());
$('#btn-torrents')?.addEventListener('click', () => openTorrents());
$('#btn-surprise')?.addEventListener('click', () => openSurprise());

/* ============================================================= cards */

function cardHTML(item, opts = {}) {
  const meta = [];
  if (item.rating) meta.push(`<span class="star">★</span> ${fmtRating(item.rating)}`);
  if (item.year) meta.push(item.year);
  if (isSeries(item)) meta.push(epLabel(item.progress));
  else if (item.runtime) meta.push(fmtRuntime(item.runtime));
  const badge = !hasFiles(item) ? ''
    : item.local_broken ? '<span class="badge-pc warn">FILE ISSUE</span>' : `<span class="badge-pc">ON ${pcName().toUpperCase()}</span>`;
  const inner = `<div class="poster-fallback">${esc(item.title)}</div>
    ${item.poster ? `<img class="poster" src="${esc(item.poster)}" alt="" loading="lazy" decoding="async">` : ''}
    ${opts.resume ? resumeBarHTML(item) : badge}
    ${item.favorite && !opts.resume ? '<span class="badge-fav"><svg viewBox="0 0 24 24"><path d="M12 21s-7.6-4.7-10-9.2C.2 8.4 1.9 4.4 5.7 3.7 8.3 3.2 10.7 4.4 12 6.6c1.3-2.2 3.7-3.4 6.3-2.9 3.8.7 5.5 4.7 3.7 8.1C19.6 16.3 12 21 12 21z"/></svg></span>' : ''}
    ${item.in_watched && route().name !== 'watched' ? `<span class="badge-watched">${ICON.check} WATCHED</span>` : ''}
    <div class="card-info">
      <div class="card-buttons">
        <button class="cb play" data-act="watch" title="Watch now">${ICON.play}</button>
        <button class="cb" data-act="info" title="More info">${ICON.info}</button>
        <button class="cb right" data-act="menu" title="More options">${ICON.more}</button>
      </div>
      <div class="card-title">${esc(item.title)}</div>
      <div class="card-meta">${meta.join(' · ')}</div>
    </div>`;
  return `<div class="card${opts.resume ? ' card-resume' : ''}" data-id="${esc(item.id)}" ${opts.resume ? 'data-resume="1"' : ''} data-sig="${hashText(item.id + inner)}" tabindex="0">${inner}</div>`;
}

// Currently watching: every title you're on, most recently played first. Playing anything puts a
// title here; you can add one yourself or take it off. (Before this was kept: titles you were in
// the middle of - a saved place, or a series not finished - count.)
function continueItems() {
  const cutoff = Date.now() / 1000 - 90 * 86400;
  const finishedFilm = (i) => !isSeries(i) && i.watched_at && i.watched_at >= (i.last_played || 0);
  return listed().filter((i) => !i.in_watched && !finishedFilm(i)).filter((i) => {
    if (i.watching === true) return true;
    if (i.watching === false || !i.last_played || i.last_played < cutoff) return false;
    if (savedPos(i)) return true;
    if (!isSeries(i)) return false;
    const total = i.seasons.filter((s) => s.number > 0).reduce((n, s) => n + (s.episodes || 0), 0) || i.episodes_total || 0;
    return !total || absoluteIndex(i, i.progress) <= total;
  }).sort((a, b) => (b.last_played || b.modified || 0) - (a.last_played || a.modified || 0));
}
const isWatching = (item) => continueItems().some((i) => i.id === item.id);

function resumeBarHTML(item) {
  const pos = savedPos(item);
  const pct = pos && pos.dur ? Math.min(100, (pos.pos / pos.dur) * 100) : 0;
  const left = pos && pos.dur ? `${Math.max(1, Math.round((pos.dur - pos.pos) / 60))} min left` : '';
  return `<div class="resume-tag">${isSeries(item) ? `<b>${esc(epLabel(item.progress))}</b>` : ''}${left ? `<span>${left}</span>` : (isSeries(item) ? '<span>next up</span>' : '')}</div>
    <div class="resume-bar"><i style="width:${pct.toFixed(1)}%"></i></div>`;
}

const addTileHTML = (type, folder) => `<button class="tile tile-add" data-add="${type}" ${folder ? `data-col="${esc(folder.id)}"` : ''} title="Add ${TYPE_ONE[type]}">
  <span class="plus">+</span><span>Add ${TYPE_ONE[type]}</span></button>`;

function rowHTML({ title, link, items, addType, emptyText, tools = '' }) {
  const shown = items.slice(0, ROW_SIZE);
  const head = link ? `<a href="${link}">${esc(title)}<span class="explore">Show more ›</span></a>` : esc(title);
  return `<section class="row">
    <div class="row-head"><h2>${head}</h2>${tools}</div>
    <div class="row-track">
      ${addType ? addTileHTML(addType) : ''}
      ${shown.map(cardHTML).join('')}
      ${items.length && link && (addType || items.length > shown.length) ? `<a class="tile tile-more" href="${link}"><span class="arrow">›</span><b>Show more</b><span>${items.length} title${items.length === 1 ? '' : 's'}</span></a>` : ''}
      ${items.length ? '' : `<div class="row-empty">${esc(emptyText)}</div>`}
    </div>
  </section>`;
}

/* ---- Select: pick several titles, then remove them, mark them watched, or move them together */

const selectButton = () => `<button class="btn btn-ghost btn-sm ${S.sel.on ? 'on' : ''}" data-do="select" title="Pick several titles to change them together">${S.sel.on ? 'Done' : `${ICON.check} Select`}</button>`;

function markSelection() {
  document.body.classList.toggle('selecting', S.sel.on);
  const shown = new Set($$('#view .card').map((c) => c.dataset.id));
  for (const id of [...S.sel.ids]) if (!shown.has(id)) S.sel.ids.delete(id);
  $$('#view .card').forEach((c) => c.classList.toggle('picked', S.sel.ids.has(c.dataset.id)));
  drawSelBar();
}

function drawSelBar() {
  let bar = $('#sel-bar');
  if (!S.sel.on) { bar?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'sel-bar';
    bar.addEventListener('click', selBarClick);
    document.body.append(bar);
  }
  const n = S.sel.ids.size;
  const watchedPage = route().name === 'watched';
  setHTML(bar, `<b>${n ? `${n} selected` : 'Click posters to pick them'}</b>
    <button class="btn btn-ghost btn-sm" data-sel="all">Select all</button>
    ${n ? `<button class="btn btn-ghost btn-sm" data-sel="none">Clear</button>
    <span class="sel-sep"></span>
    <button class="btn btn-grey btn-sm" data-sel="watched">${watchedPage ? '↩ Back to my list' : `${ICON.check} Mark watched`}</button>
    <button class="btn btn-grey btn-sm" data-sel="folder">${ICON.folder} Move to folder ▾</button>
    <button class="btn btn-grey btn-sm" data-sel="col">+ Collection ▾</button>
    <button class="btn btn-red btn-sm" data-sel="remove">${ICON.trash} Remove</button>` : ''}
    <span class="spacer"></span><button class="btn btn-white btn-sm" data-sel="done">Done</button>`);
}

async function selBarClick(e) {
  const b = e.target.closest('[data-sel]');
  if (!b) return;
  const a = b.dataset.sel;
  const ids = [...S.sel.ids];
  const items = ids.map(findItem).filter(Boolean);
  if (a === 'done') { S.sel.on = false; S.sel.ids.clear(); render(); return; }
  if (a === 'all') { $$('#view .card').forEach((c) => S.sel.ids.add(c.dataset.id)); markSelection(); return; }
  if (a === 'none') { S.sel.ids.clear(); markSelection(); return; }
  if (a === 'folder' || a === 'col') {
    e.stopPropagation();
    closeMenu();
    const types = [...new Set(items.map((i) => i.type))];
    const menu = document.createElement('div');
    menu.className = 'menu ctx';
    if (a === 'folder') {
      const folders = types.length === 1 ? sectionFolders(types[0]) : [];
      menu.innerHTML = types.length > 1 ? '<div class="menu-label">Folders are per section - pick titles of one kind</div>'
        : `<div class="menu-label">Move ${items.length} to a folder (${esc(TYPE_PLURAL[types[0]])})</div>
          ${folders.map((f) => `<button data-to="${esc(f.id)}"><span class="check"></span>${esc(f.name)}</button>`).join('')}
          <button data-to=""><span class="check"></span>Not in a folder</button>
          <button data-to="__new"><span class="check">+</span>New folder…</button>`;
    } else {
      menu.innerHTML = `<div class="menu-label">Add ${items.length} to a collection</div>
        ${globalCollections().map((c) => `<button data-to="${esc(c.id)}"><span class="check"></span>${esc(c.name)}</button>`).join('')}
        <button data-to="__new"><span class="check">+</span>New collection…</button>`;
    }
    menu.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const to = ev.target.closest('[data-to]');
      if (!to) return;
      closeMenu();
      try {
        let id = to.dataset.to;
        if (id === '__new') {
          const made = await newCollection(a === 'folder' ? types[0] : null);
          if (!made) return;
          id = made.id;
        }
        await Promise.all(items.map(async (it) => {
          if (a === 'folder') upsert(await api('PUT', `/api/items/${it.id}/folder`, { folder: id }));
          else if (!it.collections.includes(id)) upsert(await api('PUT', `/api/items/${it.id}/collections`, { collections: [...it.collections, id] }));
        }));
        const name = S.collections.find((c) => c.id === id)?.name;
        toast(a === 'folder' ? (name ? `Moved ${items.length} to ${name}` : `Took ${items.length} out of their folders`) : `Added ${items.length} to ${name}`);
        render();
      } catch (err) { fail(err); }
    });
    placeMenu(menu, b);
    return;
  }
  if (!items.length) return;
  try {
    if (a === 'watched') {
      const back = route().name === 'watched';
      await Promise.all(items.map(async (it) => upsert(await api('PUT', `/api/items/${it.id}`, { watched: !back }))));
      toast(back ? `${items.length} back in your list` : `${items.length} moved to Watched`);
    } else if (a === 'remove') {
      const ok = await confirmModal(`Remove ${items.length} title${items.length === 1 ? '' : 's'}?`,
        `${items.slice(0, 6).map((i) => i.title).join(', ')}${items.length > 6 ? '…' : ''} will be taken off your list. Files on your ${pcName()} are not touched.`, 'Remove');
      if (!ok) return;
      await Promise.all(items.map((it) => api('DELETE', `/api/items/${it.id}`)));
      S.items = S.items.filter((i) => !S.sel.ids.has(i.id));
      toast(`Removed ${items.length} title${items.length === 1 ? '' : 's'}`);
    }
    S.sel.ids.clear();
    render(); refreshOpenTitle();
  } catch (err) { fail(err); await reload(); }
}

// One delegated handler for every card, tile and button in the main view.
$('#view').addEventListener('click', (e) => {
  if (S.sel.on) {
    const picked = e.target.closest('.card');
    if (picked && !e.target.closest('[data-do], [data-add]')) {
      e.preventDefault();
      const id = picked.dataset.id;
      if (S.sel.ids.has(id)) S.sel.ids.delete(id); else S.sel.ids.add(id);
      sfx('select');
      markSelection();
      return;
    }
  }
  const sortBtn = e.target.closest('[data-sortnow]');
  if (sortBtn) { sortNow(sortBtn.dataset.sortnow === 'ai'); return; }
  const add = e.target.closest('[data-add]');
  if (add) { openAdd(add.dataset.add, '', add.dataset.col || ''); return; }
  const action = e.target.closest('[data-do]');
  if (action) { viewAction(action.dataset.do, action.dataset); return; }
  const card = e.target.closest('.card');
  if (!card) return;
  const item = findItem(card.dataset.id);
  if (!item) return;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'watch' || (!act && card.dataset.resume)) openWatch(item);
  else if (act === 'menu') { e.stopPropagation(); openItemMenu(item, e.target.closest('[data-act]')); }
  else openTitle(item.id);
});
$('#view').addEventListener('keydown', (e) => {
  const card = e.target.closest('.card');
  if (card && S.sel.on && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    if (S.sel.ids.has(card.dataset.id)) S.sel.ids.delete(card.dataset.id); else S.sel.ids.add(card.dataset.id);
    sfx('select');
    markSelection();
    return;
  }
  // (Enter on one of its buttons is that button's click: not the title page as well)
  if (card && e.key === 'Enter' && !e.target.closest('button, [data-act], a, input, select')) openTitle(card.dataset.id);
});
$('#view').addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  e.preventDefault();
  const item = findItem(card.dataset.id);
  if (item) openItemMenu(item, { x: e.clientX, y: e.clientY });
});

// Drag a poster: press and hold, and it lifts and follows the pointer like a file; the
// others glide aside to make room where it would go (drop it for your own order), or drop
// it onto a folder chip to move it there. On a touch screen a long press picks it up.
const drag = { card: null, start: null, timer: 0, float: null, grid: null, dx: 0, dy: 0, moved: false, scroll: 0, last: null, into: null };
function dragReset() {
  clearTimeout(drag.timer);
  drag.start = null;
}
$('#view').addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || drag.float || S.sel.on) return;
  const card = e.target.closest('.card');
  if (!card || e.target.closest('button, a, input, select')) return;
  drag.card = card;
  drag.start = { x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse' };
  clearTimeout(drag.timer);
  // A mouse: moved a little (a slow click is still a click). A finger: held still (so it can still scroll).
  if (drag.start.touch) drag.timer = setTimeout(() => { if (drag.start) dragBegin(drag.start.x, drag.start.y); }, 420);
});
document.addEventListener('pointermove', (e) => {
  if (drag.start && !drag.float) {
    const far = Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y);
    if (drag.start.touch ? far > 10 : far > 6) {
      if (drag.start.touch) dragReset();            // (a finger moving at once is scrolling)
      else dragBegin(e.clientX, e.clientY);
    }
  }
  if (drag.float) { e.preventDefault(); dragMove(e.clientX, e.clientY); }
}, { passive: false });
document.addEventListener('touchmove', (e) => { if (drag.float) e.preventDefault(); }, { passive: false });
document.addEventListener('pointerup', (e) => {
  if (drag.float && drag.start?.touch && (!drag.last || Math.hypot(drag.last.x - drag.start.x, drag.last.y - drag.start.y) < 12)) {
    // A finger held on a poster and let go where it was: its menu (a phone has no right-click).
    const item = findItem(drag.card?.dataset.id);
    dragEnd(null, null, true);
    if (item) openItemMenu(item, { x: e.clientX, y: e.clientY });
    return;
  }
  if (drag.float) dragEnd(e.clientX, e.clientY); else dragReset();
});
document.addEventListener('pointercancel', () => { if (drag.float) dragEnd(null, null); else dragReset(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag.float) dragEnd(null, null, true); });
// A drag isn't also a click on the poster.
document.addEventListener('click', (e) => {
  if (drag.moved) { e.stopPropagation(); e.preventDefault(); drag.moved = false; }
}, true);
$('#view').addEventListener('dragstart', (e) => { if (e.target.closest('.card')) e.preventDefault(); });

function dragBegin(x, y) {
  const card = drag.card;
  if (!card || !card.isConnected || !drag.start) return dragReset();
  clearTimeout(drag.timer);
  const r = card.getBoundingClientRect();
  drag.dx = drag.start.x - r.left;
  drag.dy = drag.start.y - r.top;
  // (what's in an order of its own - favourites, what you're watching, new episodes - isn't put in yours)
  drag.grid = route().name === 'favourites' || card.closest('.row-continue, .row-latest') || card.closest('.row')?.querySelector('h2 a[href="#/favourites"]')
    ? null : card.closest('.grid, .row-track');
  drag.moved = true;
  drag.changed = false;
  const float = card.cloneNode(true);
  float.className = 'card drag-float';
  float.style.width = `${r.width}px`;
  float.style.height = `${r.height}px`;
  document.body.appendChild(float);
  drag.float = float;
  drag.swing = swinging(float, drag.dx, drag.dy, r.width, r.height);
  card.classList.add('drag-place');
  document.body.classList.add('dragging');
  if (navigator.vibrate) navigator.vibrate(15);
  dragMove(x, y);
}
function scrollSpeed(y) {
  const edge = 70;
  if (y < edge) return -(edge - y) / 3;
  if (y > innerHeight - edge) return (y - innerHeight + edge) / 3;
  return 0;
}
function dragMove(x, y) {
  drag.last = { x, y };
  // Near the top or bottom of the window: the page scrolls along.
  if (scrollSpeed(y) && !drag.scroll) {
    const step = () => {
      const v = drag.float && drag.last ? scrollSpeed(drag.last.y) : 0;
      if (!v) { drag.scroll = 0; return; }
      scrollBy(0, v);
      dragMove(drag.last.x, drag.last.y);
      drag.scroll = requestAnimationFrame(step);
    };
    drag.scroll = requestAnimationFrame(step);
  }
  dragOver(x, y);
  const float = drag.float;
  if (drag.into) {
    // Over a folder: it shrinks and goes into it (the folder lit up) - let go, and it's in there.
    drag.swing.hold();
    float.classList.add('drag-into');
    float.style.transform = intoFolder(float, drag.into, 1);
  } else {
    drag.swing.free();
    if (float.classList.contains('drag-into')) {
      // ...away again: it comes back out to the pointer, as it was.
      float.classList.remove('drag-into');
      float.classList.add('drag-out');
      clearTimeout(drag.outTimer);
      drag.outTimer = setTimeout(() => float.classList.remove('drag-out'), 200);
    }
  }
  drag.swing.move(x, y);
}
// Where a poster sits going into a folder chip: small, over its middle (`size` 1), or all the way in.
function intoFolder(float, chip, size) {
  const c = chip.getBoundingClientRect();
  const w = float.offsetWidth, h = float.offsetHeight;
  const s = Math.min(0.34, (c.height * 1.8) / h) * size;
  return `translate(${c.left + c.width / 2 - w / 2}px, ${c.top + c.height / 2 - h / 2 - (size === 1 ? 8 : 0)}px) scale(${s}) rotate(${size === 1 ? -4 : 0}deg)`;
}
function dragOver(x, y) {
  const under = document.elementFromPoint(x, y);
  $$('.drop-over').forEach((el) => { if (!el.contains(under)) el.classList.remove('drop-over'); });
  const chip = under && under.closest('[data-drop]');
  drag.into = chip || null;
  if (chip) { chip.classList.add('drop-over'); return; }
  const grid = drag.grid;
  if (!grid || !under || under.closest('.grid, .row-track') !== grid) return;
  const over = under.closest('.card');
  if (!over || over === drag.card) return;
  if (over.getAnimations().some((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))) return;   // (still gliding)
  const r = over.getBoundingClientRect();
  const after = x > r.left + r.width / 2;
  if ((after ? over.nextElementSibling : over.previousElementSibling) === drag.card) return;
  drag.changed = true;
  slideCards(grid, () => over.insertAdjacentElement(after ? 'afterend' : 'beforebegin', drag.card));
}
function dragEnd(x, y, cancel) {
  if (!cancel && x !== null) dragOver(x, y);          // (where it was let go counts, however fast it came)
  const card = drag.card;
  const float = drag.float;
  const grid = drag.grid;
  drag.swing?.stop();
  const hit = !cancel && x !== null ? document.elementFromPoint(x, y) : null;
  const chip = hit && hit.closest('[data-drop]');
  $$('.drop-over').forEach((el) => el.classList.remove('drop-over'));
  $('#view')._html = null;                            // (moved by hand: the next draw is a real one)
  document.body.classList.remove('dragging');
  cancelAnimationFrame(drag.scroll);
  Object.assign(drag, { float: null, card: null, grid: null, last: null, scroll: 0, into: null });
  dragReset();
  setTimeout(() => { drag.moved = false; }, 50);
  const finish = () => {
    float.remove();
    $$('.drag-place').forEach((c) => c.classList.remove('drag-place'));
  };
  if (chip) {
    // In it goes: the poster shrinks away into the folder, which glows as it takes it.
    float.classList.remove('drag-out');
    float.classList.add('drag-into', 'drag-gone');
    float.style.transform = intoFolder(float, chip, 0.15);
    chip.classList.add('drop-gulp');
    setTimeout(() => {
      finish();
      chip.classList.remove('drop-gulp');
      moveToFolder(card.dataset.id, chip.dataset.drop === 'none' ? '' : chip.dataset.drop);
    }, 320);
    return;
  }
  if (cancel || !grid) {
    finish();
    render();                                        // (back where it was)
    return;
  }
  // It settles into its place, and the order on screen is your order.
  const r = card.getBoundingClientRect();
  float.style.transition = 'transform .26s cubic-bezier(.2, 1.25, .4, 1)';
  float.style.transform = `translate(${r.left}px, ${r.top}px)`;
  setTimeout(finish, 260);
  if (!drag.changed) return;                         // (let go where it was: nothing to remember)
  const shown = $$('.card', grid).map((c) => c.dataset.id);
  const rest = cardOrder().filter((id) => !shown.includes(id));
  try { localStorage.setItem('card-order', JSON.stringify([...shown, ...rest])); } catch { /* fine */ }
  if (S.sort !== 'custom') { S.sort = 'custom'; prefSet('sort', 'custom'); toast('Sorted in your own order - change it with the sort button'); }
}
// The cards glide to their new places (each from where it was to where it is now).
function slideCards(grid, move) {
  const cards = $$('.card', grid);
  const before = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
  move();
  cards.forEach((c) => {
    const a = before.get(c);
    const b = c.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (!dx && !dy) return;
    c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
      { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  });
}

async function moveToFolder(itemId, folderId) {
  const item = findItem(itemId);
  if (!item) return;
  try {
    upsert(await api('PUT', `/api/items/${itemId}/folder`, { folder: folderId }));
    render(); refreshOpenTitle();
    const folder = S.collections.find((c) => c.id === folderId);
    toast(folder ? `Moved ${item.title} to ${folder.name}` : `Took ${item.title} out of its folder`);
  } catch (err) { fail(err); }
}

function viewAction(name, data) {
  if (name === 'select') { S.sel.on = !S.sel.on; S.sel.ids.clear(); render(); return; }
  if (name === 'settings') openSettings();
  else if (name === 'watch') { const it = findItem(data.id); if (it) openWatch(it); }
  else if (name === 'info') openTitle(data.id);
  else if (name === 'new-collection') newCollection();
  else if (name === 'new-folder') newCollection(data.type).then((f) => { if (f) { S.folderSel[data.type] = f.id; render(); } });
  else if (name === 'pick-folder') { S.folderSel[data.type] = data.id; render(); }
  else if (name === 'rename-collection') renameCollection(data.id);
  else if (name === 'share-collection') openShareCollection(data.id);
  else if (name === 'follow-check') {
    toast('Looking for changes…');
    api('POST', `/api/collections/${data.id}/follow`).then(async (r) => {
      await reload();
      toast(r.stopped ? "It isn't shared any more - the titles stay yours"
        : r.added || r.removed ? `${r.added} added, ${r.removed} taken out` : 'Up to date - nothing new');
    }).catch(fail);
  }
  else if (name === 'open-shared') openSharedCollection();
  else if (name === 'delete-collection') deleteCollection(data.id);
  else if (name === 'search-online') openAdd(data.type, S.query.trim());
  else if (name === 'set-downloads') chooseDownloadsFolder();
  else if (name === 'questions') openQuestions();
  else if (name === 'sort-now') sortNow();
  else if (name === 'rescan') {
    toast('Looking through your downloads…');
    api('POST', '/api/library/rescan').then(() => reload()).then(() => toast('Downloads updated')).catch(fail);
  }
  else if (name === 'clear-genre') { S.genre = ''; render(); }
}

/* ============================================================== views */

function setupBanner() {
  const syncProblem = S.status.sync?.problem
    ? `<div class="setup-banner"><b>Sync:</b> ${esc(S.status.sync.problem)}<span class="spacer"></span>
       <button class="btn btn-sm btn-white" data-do="settings">Sync settings</button></div>` : '';
  return syncProblem + keysBanner();
}

function keysBanner() {
  const missing = [];
  if (!S.status.tmdb) missing.push('your TMDB token (movies & TV)');
  if (!S.status.mal) missing.push('your MyAnimeList Client ID (anime)');
  if (!missing.length) return '';
  return `<div class="setup-banner"><b>Finish setting up:</b> add ${missing.join(' and ')} in Settings.
    <span class="spacer"></span><button class="btn btn-sm btn-white" data-do="settings">Open Settings</button></div>`;
}

function filterNote() {
  return S.genre ? `<span class="chip">Genre: ${esc(S.genre)} <button data-do="clear-genre" title="Clear">✕</button></span>` : '';
}

function pickFeatured() {
  const current = S.featured && findItem(S.featured);
  if (current && (!S.genre || current.genres.includes(S.genre))) return current;
  const pool = applyGenre(listed());
  const withArt = pool.filter((i) => i.backdrop);
  const top = sortItems(withArt.length ? withArt : pool).slice(0, 5);
  const pick = top[Math.floor(Math.random() * top.length)];
  S.featured = pick ? pick.id : null;
  return pick;
}

function heroHTML(item, { resume = false } = {}) {
  const meta = [];
  if (item.rating) meta.push(`<span class="star">★</span> ${fmtRating(item.rating)} ${esc(item.rating_source)}`);
  if (item.year) meta.push(item.year);
  if (isSeries(item) && item.seasons.length > 1) meta.push(`${item.seasons.length} Seasons`);
  else if (isSeries(item) && item.episodes_total) meta.push(`${item.episodes_total} Episodes`);
  else if (item.runtime) meta.push(fmtRuntime(item.runtime));
  if (item.genres.length) meta.push(esc(item.genres.slice(0, 3).join(' · ')));
  const img = item.backdrop
    ? `<img class="hero-img" src="${esc(item.backdrop)}" alt="">`
    : item.poster ? `<img class="hero-img poster-blur" src="${esc(item.poster)}" alt="">` : '';
  return `<section class="hero">${img}
    <div class="hero-content">
      <div class="hero-kind">${resume ? 'CONTINUE WATCHING' : TYPE_KIND[item.type]}</div>
      <h1>${esc(item.title)}</h1>
      <div class="hero-meta">${meta.join('<span>·</span>')}</div>
      <p>${esc(item.overview)}</p>
      <div class="btns">
        <button class="btn btn-white" data-do="watch" data-id="${esc(item.id)}">${ICON.play} ${watchLabel(item)}</button>
        <button class="btn btn-grey" data-do="info" data-id="${esc(item.id)}">${ICON.info} More info</button>
      </div>
    </div></section>`;
}

function renderHome(view) {
  if (!S.items.length) {
    view.innerHTML = `<section class="hero hero-empty"><div class="hero-content">
      <div class="hero-kind">WELCOME</div>
      <h1>Welcome to Watch Anything</h1>
      <p>Your own list of the shows, anime and movies you plan to watch - with your streaming services, your downloads and torrents all in one place. Add your first title to start; summaries, ratings and trailers are filled in for you.</p>
      <div class="btns">
        <button class="btn btn-white" data-add="tv">+ TV show</button>
        <button class="btn btn-white" data-add="anime">+ Anime</button>
        <button class="btn btn-white" data-add="movie">+ Movie</button>
      </div></div></section>${aboutHTML(true)}${setupBanner()}`;
    return;
  }
  const downloaded = listed().filter(hasFiles);
  // Top of the screen: what you were last watching from your downloads.
  const recent = downloaded.filter((i) => i.last_played).sort((a, b) => b.last_played - a.last_played)[0];
  const featured = recent || pickFeatured();
  const rows = TYPES.map((t) => rowHTML({
    title: TYPE_PLURAL[t], link: `#/${t}`, items: ofType(t), addType: t,
    emptyText: S.genre ? `No ${S.genre} ${TYPE_PLURAL[t].toLowerCase()} in your list.` : `Nothing here yet - add your first ${TYPE_ONE[t]}.`,
  })).join('');
  view.innerHTML = `${featured ? heroHTML(featured, { resume: featured === recent }) : ''}
    <div class="home-rows ${featured ? '' : 'no-hero'}">${setupBanner()}
    ${S.genre ? `<div class="row">${filterNote()}</div>` : ''}
    ${typeof REMOTE !== 'undefined' && REMOTE ? '<div id="device-downloads"></div>' : ''}
    ${continueRowHTML()}
    ${S.genre ? '' : '<div id="latest-row"></div>'}
    ${favourites().length && !S.genre ? rowHTML({ title: 'Favourites', link: '#/favourites', items: favourites() }) : ''}
    ${simpleMode() ? '' : downloadsSectionHTML()}
    <div class="section-head"><h2>Your list</h2><span class="muted small">everything you've added, downloaded or not</span></div>
    ${rows}${aboutHTML()}</div>`;
  if (typeof deviceDownloadsButton === 'function') deviceDownloadsButton();
  drawLatest();
}

// Latest episodes: new ones of the shows in your list (out in the last days, not watched yet)
// and the ones coming this week - each its show's poster, with which episode and when.
async function drawLatest() {
  const box = $('#latest-row');
  if (!box) return;
  const head = `<div class="row-head"><h2>Latest episodes</h2>
      <span class="muted small">new and coming this week, from the shows in your list</span></div>`;
  if (S.latest) showLatest(box, head, S.latest);
  else if (listed().some((i) => i.next_air || i.last_air)) setHTML(box, `<section class="row row-latest latest-wait">${head}<div class="row-track">${'<i></i>'.repeat(4)}</div></section>`);
  try { S.latest = (await api('GET', '/api/latest')).episodes || []; } catch { S.latest = S.latest || []; }
  const now = $('#latest-row');
  if (now) showLatest(now, head, S.latest);
}

// "Today", "Tomorrow", "Tuesday" (it's within the week), else the date.
function fmtSoon(day) {
  const d = new Date(`${String(day).slice(0, 10)}T12:00:00`), t = new Date();
  t.setHours(12, 0, 0, 0);
  const n = Math.round((d - t) / 86400000);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n > 1 && n < 7 ? d.toLocaleDateString(undefined, { weekday: 'long' }) : fmtAirDay(day);
}

function showLatest(box, head, all) {
  const dayOf = (r) => { const d = r.at ? new Date(r.at * 1000) : null; return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : r.date; };
  const rows = all.filter((r, i) => all.findIndex((x) => x.item_id === r.item_id) === i);       // (each show once: what's new before what's coming)
  const cards = rows.map((r) => {
    const item = findItem(r.item_id);
    if (!item) return '';
    const label = epLabel({ season: r.s, episode: r.e });
    const when = r.when === 'new' ? 'New' : fmtSoon(dayOf(r));
    const next = r.when === 'new' && all.find((x) => x.item_id === r.item_id && x.when === 'soon');
    return `<div class="card card-latest" data-id="${esc(item.id)}" data-latest="${esc(`${r.s}:${r.e}`)}" data-when="${esc(r.when)}" tabindex="0">
      <div class="poster-fallback">${esc(item.title)}</div>
      ${item.poster ? `<img class="poster" src="${esc(item.poster)}" alt="" loading="lazy" decoding="async">` : ''}
      <span class="badge-latest ${r.when}">${esc(when)} · ${esc(label)}</span>
      <div class="card-info"><div class="card-title">${esc(item.title)}</div>
        <div class="card-meta">${esc(r.name || (r.when === 'new' ? 'Out now' : `Airs ${fmtAirDay(dayOf(r))}`))}${next ? ` · next ${esc(fmtSoon(dayOf(next)))}` : ''}</div></div></div>`;
  }).join('');
  setHTML(box, cards ? `<section class="row row-latest">${head}
    <div class="row-track">${cards}</div></section>` : '');
}
document.addEventListener('click', (e) => {
  const card = e.target.closest('.card-latest');
  if (!card) return;
  e.stopPropagation();
  const item = findItem(card.dataset.id);
  if (!item) return;
  const [season, episode] = card.dataset.latest.split(':').map(Number);
  if (card.dataset.when === 'new') openWatch(item, { season, episode });
  else openTitle(item.id);
}, true);

// What Watch Anything is for (at the bottom of the home screen; it can be hidden).
function aboutHTML(always = false) {
  let hidden = false;
  try { hidden = localStorage.getItem('about-hidden') === '1'; } catch { /* storage off: show it */ }
  if (hidden && !always) return '<button class="btn btn-ghost btn-sm about-show" data-about="show">About Watch Anything</button>';
  return `<section class="about-box" id="about">
    <h2>About Watch Anything</h2>
    <p>Watch Anything is an app for making your own watch list of the shows, anime and movies you plan to watch.
      Connect all your streaming services in one place and open any title on the one that has it, watch what you've already
      downloaded straight from your device, or stream and download legal torrents directly - with your progress kept for you.</p>
    <div class="about-points"><span>📋 Your own watch list</span><span>📺 All your streaming services</span>
      <span>💾 Your downloads, sorted</span><span>🧲 Legal torrents, streamed</span><span>👥 Watch together</span></div>
    ${always ? '' : '<button class="btn btn-ghost btn-sm about-close" data-about="hide">Hide this</button>'}</section>`;
}
document.addEventListener('click', (e) => {
  const about = e.target.closest('[data-about]');
  if (!about) return;
  try { localStorage.setItem('about-hidden', about.dataset.about === 'hide' ? '1' : '0'); } catch { /* fine */ }
  const box = about.dataset.about === 'hide' ? $('#about') : about;
  box?.insertAdjacentHTML('afterend', aboutHTML());
  box?.remove();
});

function continueRowHTML() {
  const items = continueItems();
  if (S.genre) return '';
  return `<section class="row row-continue"><div class="row-head"><h2>Currently watching</h2>
      <span class="muted small">${items.length ? 'added when you play something · ⋯ on a poster to change where you are or take it off' : 'what you play shows up here'}</span></div>
    <div class="row-track"><button class="tile tile-add" data-cw="add" title="Add a title you're watching"><span class="plus">+</span><span>Add one</span></button>
      ${items.map((i) => cardHTML(i, { resume: true })).join('')}</div></section>`;
}

// Currently watching, by hand: add a title (and where you are in it), change where you are, take it off.
async function setWatching(item, on) {
  upsert(await api('PUT', `/api/items/${item.id}`, { watching: on }));
  render(); refreshOpenTitle();
  toast(on ? `${item.title} is in Currently watching` : `${item.title} is off Currently watching`);
}

function openWhereAmI(item, { adding = false } = {}) {
  const series = isSeries(item);
  const seasons = (item.seasons || []).filter((x) => x.number > 0);
  const p = item.progress || { season: 1, episode: 1 };
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${adding ? 'Add to Currently watching' : 'Where you are'}</h2><p class="sub">${esc(item.title)}</p>
    ${series ? `<div class="mv-row"><label class="field"><span>Season</span>${seasons.length > 1
      ? `<select class="select" id="wa-season">${seasons.map((x) => `<option value="${x.number}" ${x.number === p.season ? 'selected' : ''}>Season ${x.number}${x.episodes ? ` (${x.episodes} episodes)` : ''}</option>`).join('')}</select>`
      : `<input class="input q-num" id="wa-season" type="number" min="1" value="${p.season}">`}</label>
      <label class="field"><span>Next episode to watch</span><input class="input q-num" id="wa-episode" type="number" min="1" value="${p.episode}"></label></div>` : ''}
    <div class="btns"><button class="btn btn-red" data-wa="save">${adding ? 'Add it' : 'Save'}</button>
      ${adding ? '' : '<button class="btn btn-ghost" data-wa="off">Take it off Currently watching</button>'}</div></div>`, 'where-modal');
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-wa]')?.dataset.wa;
    if (!a) return;
    try {
      if (a === 'off') { closeModal(wrap); await setWatching(item, false); return; }
      const body = { watching: true };
      if (series) {
        body.progress = { season: Math.max(1, Number($('#wa-season', wrap).value) || 1),
          episode: Math.max(1, Number($('#wa-episode', wrap).value) || 1) };
      }
      upsert(await api('PUT', `/api/items/${item.id}`, body));
      closeModal(wrap); render(); refreshOpenTitle();
      toast(series ? `${item.title}: ${epLabel(body.progress)} next` : `${item.title} is in Currently watching`);
    } catch (err) { fail(err); }
  });
}

function openAddWatching() {
  const on = new Set(continueItems().map((i) => i.id));
  const titles = listed().filter((i) => !on.has(i.id) && !i.in_watched).sort((a, b) => a.title.localeCompare(b.title));
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Add to Currently watching</h2><p class="sub">Choose a title from your list.</p>
    <input class="input" id="aw-q" placeholder="Search your list" autocomplete="off">
    <div class="aw-list">${titles.map((t) => `<button class="aw-row" data-aw="${esc(t.id)}">
      ${t.poster ? `<img src="${esc(t.poster)}" alt="" loading="lazy">` : '<span class="aw-noimg"></span>'}
      <span><b>${esc(t.title)}</b><span class="muted small">${esc(TYPE_ONE[t.type])}${t.year ? ` · ${t.year}` : ''}</span></span></button>`).join('')
      || '<p class="muted">Everything in your list is already here.</p>'}</div></div>`, 'aw-modal');
  const search = $('#aw-q', wrap);
  const filter = () => {
    const q = search.value.trim().toLowerCase();
    wrap.querySelectorAll('.aw-row').forEach((r) => { r.hidden = !!q && !r.textContent.toLowerCase().includes(q); });
  };
  search.addEventListener('input', filter);
  filter();                                  // (a search kept from last time)
  search.focus();
  wrap.addEventListener('click', (e) => {
    const id = e.target.closest('[data-aw]')?.dataset.aw;
    if (!id) return;
    closeModal(wrap);
    openWhereAmI(findItem(id), { adding: true });
  });
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-cw="add"]')) openAddWatching();
});

// Sort now, with the small "with AI" button sitting on top of it.
const sortButtonsHTML = (small = true) => `<span class="sort-group">
  <button class="sort-ai" data-sortnow="ai" title="Also ask your AI helper about what the rules and searches can't place">✨ with AI</button>
  <button class="btn ${small ? 'btn-sm' : ''} btn-white" data-sortnow="plain" ${S.library.sort_now?.running ? 'disabled' : ''}
    title="Sort what clearly matches your list, and search MyAnimeList / TMDB for the rest">${S.library.sort_now?.running ? 'Sorting…' : 'Sort now'}</button></span>`;

function questionsBanner() {
  const qs = S.library.questions || [];
  const waiting = S.library.waiting || 0;
  const other = qs.filter((x) => x.kind !== 'title').length;
  if (!waiting && !qs.length) return '';
  const parts = [];
  if (waiting) parts.push(`<b>${waiting} download${waiting === 1 ? '' : 's'}</b> waiting to be sorted`);
  if (other) parts.push(`${other} question${other === 1 ? '' : 's'} about episodes and subtitles`);
  return `<div class="help-banner">${parts.join(' · ') || 'Some downloads need you'}<span class="spacer"></span>
    ${waiting ? sortButtonsHTML() : ''}
    <button class="btn btn-sm btn-ghost" data-do="questions">Sort them myself</button></div>`;
}

function downloadsSectionHTML() {
  if (!S.status.downloads) {
    return `<section class="dl-setup"><div><h2>Downloads</h2>
      <p class="muted">Choose the one folder your downloads go into. The app recognises which show or movie each file is from its name, and asks you about any it isn't sure of.</p></div>
      <button class="btn btn-white" data-do="set-downloads">${ICON.folder} Choose downloads folder</button></section>`;
  }
  const lib = S.library;
  const rows = DL_ORDER.map((t) => {
    const items = sortItems(applyGenre(listed().filter((i) => i.type === t && hasFiles(i))));
    return items.length ? rowHTML({ title: TYPE_PLURAL[t], link: `#/downloads/${t}`, items, emptyText: '' }) : '';
  }).join('');
  return `<div class="section-head"><h2>Downloaded</h2>
      <span class="muted small">${lib.error ? esc(lib.error) : `${lib.videos || 0} video${lib.videos === 1 ? '' : 's'} in your downloads folder`}</span>
      <button class="btn btn-ghost btn-sm" data-do="rescan">Rescan</button></div>
    ${questionsBanner()}
    ${rows || '<div class="row"><p class="muted">Nothing in your downloads matches a title in your list yet. Add the shows you have, then press "Sort now" - nothing is sorted until you do.</p></div>'}
    <div class="section-gap"></div>`;
}

// Watched: titles you've finished, kept as your collection, out of the everyday rows.
function renderWatched(view) {
  const all = sortItems(applyGenre(S.items.filter((i) => i.in_watched && i.listed !== false)));
  const groups = TYPES.map((t) => [t, all.filter((i) => i.type === t)]).filter(([, list]) => list.length);
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>Watched</h1>
      <span class="count">${all.length} title${all.length === 1 ? '' : 's'} · ${sortLabel()}</span>${filterNote()}
      <span class="spacer"></span>${all.length ? selectButton() : ''}</div>
    ${groups.length ? groups.map(([t, list]) => `<h2 class="watched-head">${TYPE_PLURAL[t]} <span class="muted small">${list.length}</span></h2>
      <div class="grid">${list.map(cardHTML).join('')}</div>`).join('')
    : `<p class="muted">${S.genre ? `No watched ${esc(S.genre)} titles.` : 'Nothing here yet. Use ⋯ → Mark as watched on any title.'}</p>`}
  </div>`;
}

const favourites = () => S.items.filter((i) => i.favorite).sort((a, b) => b.favorite - a.favorite);

function renderFavourites(view) {
  const all = applyGenre(favourites());
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>Favourites</h1><span class="count">${all.length} title${all.length === 1 ? '' : 's'} · newest first</span>${filterNote()}
      <span class="spacer"></span>${all.length ? selectButton() : ''}</div>
    ${all.length ? `<div class="grid">${all.map(cardHTML).join('')}</div>` : '<p class="muted">Nothing here yet. Press the heart on a title\'s page.</p>'}
  </div>`;
}

// The heart: on a title's page and in its menu.
async function setFavourite(item, on) {
  $$(`#modal-root .overlay[data-item-id="${item.id}"] [data-t="fav"]`).forEach((b) => {
    heartSet(b, on);
    b.title = on ? 'One of your favourites - press to take it off' : 'Add to your favourites';
    b.setAttribute('aria-pressed', String(on));
  });
  if (on) sfx('add');
  try { upsert(await api('PUT', `/api/items/${item.id}`, { favorite: on })); render(); } catch (e) { fail(e); refreshOpenTitle(true); }
}

function renderDownloads(view, type) {
  const items = sortItems(applyGenre(listed().filter((i) => i.type === type && hasFiles(i))));
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>Downloaded ${TYPE_PLURAL[type]}</h1>
      <span class="count">${items.length} title${items.length === 1 ? '' : 's'}</span>${filterNote()}
      <span class="spacer"></span><button class="btn btn-ghost btn-sm" data-do="rescan">Rescan</button></div>
    ${questionsBanner()}
    ${items.length ? `<div class="grid">${items.map(cardHTML).join('')}</div>` : '<p class="muted">Nothing downloaded here yet.</p>'}
  </div>`;
}

function sortLabel() {
  return (SORTS.find(([k]) => k === S.sort) || SORTS[0])[2];
}

function renderCategory(view, type) {
  const all = ofType(type);
  const folders = sectionFolders(type);
  const folderIds = new Set(folders.map((f) => f.id));
  let sel = S.folderSel[type] || '';
  if (sel && sel !== 'none' && !folderIds.has(sel)) sel = S.folderSel[type] = '';
  if (sel === 'none' && !folders.length) sel = S.folderSel[type] = '';
  const unsorted = all.filter((i) => !i.collections.some((c) => folderIds.has(c)));
  const items = !sel ? all : sel === 'none' ? unsorted : all.filter((i) => i.collections.includes(sel));
  const current = folders.find((f) => f.id === sel);
  const what = type === 'movie' && S.sort === 'popular' ? 'highest grossing first' : sortLabel();
  const chip = (id, label, count, icon = '') => `<button class="folder-chip ${sel === id ? 'on' : ''}" data-do="pick-folder"
      data-type="${type}" data-id="${esc(id)}" ${id ? `data-drop="${esc(id)}"` : ''}>${icon}<span>${esc(label)}</span><small>${count}</small></button>`;
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>${TYPE_PLURAL[type]}</h1>
      <span class="count">${all.length} title${all.length === 1 ? '' : 's'} · ${what}</span>${filterNote()}
      <span class="spacer"></span>
      ${selectButton()}
      <button class="btn btn-ghost btn-sm" data-do="new-folder" data-type="${type}">${ICON.folder} New folder</button>
      <button class="btn btn-red btn-sm" data-add="${type}" ${current ? `data-col="${esc(current.id)}"` : ''}>+ Add ${TYPE_ONE[type]}</button></div>
    <div class="folder-bar">
      ${chip('', 'All', all.length)}
      ${folders.map((f) => chip(f.id, f.name, all.filter((i) => i.collections.includes(f.id)).length, ICON.folder)).join('')}
      ${folders.length ? chip('none', 'Not in a folder', unsorted.length) : ''}
    </div>
    ${current ? `<div class="folder-head"><h2>${ICON.folder} ${esc(current.name)}</h2>
      <button class="btn btn-ghost btn-sm" data-do="rename-collection" data-id="${esc(current.id)}">Rename</button>
      <button class="btn btn-ghost btn-sm" data-do="delete-collection" data-id="${esc(current.id)}">Delete folder</button></div>` : ''}
    <div class="grid">${sel === 'none' ? '' : addTileHTML(type, current)}${items.map(cardHTML).join('')}</div>
  </div>`;
}

function renderCollections(view) {
  const rows = globalCollections().map((c) => {
    const items = sortItems(applyGenre(S.items.filter((i) => i.collections.includes(c.id))));
    return rowHTML({
      title: c.name, link: `#/collections/${c.id}`, items,
      emptyText: 'Empty - use ⋯ on any title (or right-click it) to add it here.',
      tools: `<div class="row-tools"><button class="btn btn-ghost btn-sm" data-do="share-collection" data-id="${esc(c.id)}">${ICON.people} Share</button>
              <button class="btn btn-ghost btn-sm" data-do="rename-collection" data-id="${esc(c.id)}">Rename</button>
              <button class="btn btn-ghost btn-sm" data-do="delete-collection" data-id="${esc(c.id)}">Delete</button></div>`,
    });
  }).join('');
  view.innerHTML = `<div class="page" style="padding-left:0;padding-right:0">
    <div class="page-head" style="padding:0 var(--side)"><h1>Collections</h1>${filterNote()}<span class="spacer"></span>
      <button class="btn btn-ghost btn-sm" data-do="open-shared">Open a shared collection…</button>
      <button class="btn btn-red btn-sm" data-do="new-collection">+ New collection</button></div>
    ${rows || `<div class="empty-state"><h2>No collections yet</h2>
      <p>Collections mix TV shows, anime and movies, like "Weekend binge" or "Watch with friends".<br>A title can be in as many as you like.
      For folders inside one section, use "New folder" on the TV Shows, Anime or Movies page.</p>
      <button class="btn btn-white" data-do="new-collection">+ Create your first collection</button></div>`}
  </div>`;
}

function renderCollection(view, id) {
  const col = S.collections.find((c) => c.id === id);
  if (!col) { location.hash = '#/collections'; return; }
  if (col.type) { S.folderSel[col.type] = col.id; location.hash = `#/${col.type}`; return; }
  const items = sortItems(applyGenre(S.items.filter((i) => i.collections.includes(id))));
  const live = col.follow_key
    ? `<div class="live-note muted small">🔄 Kept up to date with ${col.follow_by ? `${esc(col.follow_by)}'s` : 'the shared'} collection${col.follow_checked ? ` · looked ${esc(ago(col.follow_checked))}` : ''}
        <button class="btn btn-ghost btn-sm" data-do="follow-check" data-id="${esc(id)}">Look now</button></div>`
    : col.follow_stopped ? '<div class="live-note muted small">It isn\'t shared any more - these titles stay yours.</div>'
      : col.share_key ? '<div class="live-note muted small">🔗 Shared - what you add here reaches everyone who has the link.</div>' : '';
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>${esc(col.name)}</h1><span class="count">${items.length} title${items.length === 1 ? '' : 's'}</span>${filterNote()}
      <span class="spacer"></span>
      ${items.length ? selectButton() : ''}
      <button class="btn btn-ghost btn-sm" data-do="share-collection" data-id="${esc(id)}">${ICON.people} Share</button>
      <button class="btn btn-ghost btn-sm" data-do="rename-collection" data-id="${esc(id)}">Rename</button>
      <button class="btn btn-ghost btn-sm" data-do="delete-collection" data-id="${esc(id)}">Delete</button></div>
    ${live}
    ${items.length ? `<div class="grid">${items.map(cardHTML).join('')}</div>`
      : '<div class="empty-state">This collection is empty. Use ⋯ on any title (or right-click it) to add it here.</div>'}
  </div>`;
}

/* ---- sharing a collection with someone else who has Watch Anything */

async function openShareCollection(id) {
  const col = S.collections.find((c) => c.id === id);
  if (!col) return;
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Share "${esc(col.name)}"</h2>
    <p class="sub">Anyone with Watch Anything can open it with <b>Collections → Open a shared collection…</b>, see every title, and add the collection to their own list.
      Only the titles are shared - not your files, progress or keys.</p>
    <div id="share-out"><div class="spinner"></div></div></div>`, 'share-modal');
  try {
    const r = await api('POST', `/api/collections/${id}/share`);
    $('#share-out', wrap).innerHTML = `<h4>Share link <span class="muted small">${r.count} title${r.count === 1 ? '' : 's'}</span></h4>
      <p class="muted small">It's always the same link, and it stays up to date: titles you add to this collection later
        (or take out) reach everyone who has it, while this app is open now and then.</p>
      <textarea class="input share-code" rows="1" readonly>${esc(r.code)}</textarea>
      ${r.status && !r.status.relays ? `<p class="warn small">The relays that keep it couldn't be reached just now, so the link may not open yet -
        the app tries again by itself. To send it right now, use the code of the titles as they are (below).</p>` : ''}
      <div class="btns">${onPhone() ? '<button class="btn btn-red" data-s="phone-share">Share…</button>' : ''}<button class="btn btn-white" data-s="copy">Copy the link</button>
        <button class="btn btn-ghost desktop-only" data-s="file">Save as a file instead</button>
        <button class="btn btn-ghost" data-s="stop" title="The link stops working; those who have the collection keep what they have">Stop sharing</button></div>
      <div id="share-file"></div>
      <details class="share-once"><summary class="muted small">A code of the titles as they are now (doesn't update)</summary>
        <textarea class="input share-snap" rows="3" readonly>${esc(r.snapshot)}</textarea></details>`;
  } catch (e) { $('#share-out', wrap).innerHTML = `<div class="warn">${esc(e.message)}</div>`; return; }
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    if (b.dataset.s === 'phone-share') { phone()?.share($('.share-code', wrap).value); return; }
    if (b.dataset.s === 'stop') {
      if (!(await confirmModal('Stop sharing this collection?', 'The link stops working; those who have it keep what they have.', 'Stop sharing'))) return;
      try {
        await api('POST', `/api/collections/${id}/share`, { stop: true });
        closeModal(wrap); await reload();
        toast('Not shared any more - sharing it again makes a new link');
      } catch (err) { fail(err); }
      return;
    }
    if (b.dataset.s === 'copy') {
      const box = $('.share-code', wrap);
      try { await navigator.clipboard.writeText(box.value); } catch { box.select(); document.execCommand('copy'); }
      b.textContent = 'Copied ✓';
    } else if (b.dataset.s === 'file') {
      b.disabled = true;
      try {
        const r = await api('POST', `/api/collections/${id}/save`);
        $('#share-file', wrap).innerHTML = `<p class="ok small">Saved to ${esc(r.path)} - send that file to them (it's opened for you).</p>`;
      } catch (err) { fail(err); }
      b.disabled = false;
    }
  });
}

function openSharedCollection() {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Open a shared collection</h2>
    <p class="sub">Paste the link you were sent (it starts with WLC3. or WLC2.), or choose the file.</p>
    <textarea class="input shared-paste" rows="3" placeholder="WLC3.…"></textarea>
    <div class="btns"><button class="btn btn-white" data-s="peek" disabled>Open</button>
      <button class="btn btn-ghost" data-s="choose">Choose a file…</button></div>
    <div id="shared-view"></div></div>`, 'shared-modal');
  const paste = $('.shared-paste', wrap);
  let source = {};
  paste.addEventListener('input', () => { $('[data-s="peek"]', wrap).disabled = !paste.value.trim(); });
  const view = async () => {
    const out = $('#shared-view', wrap);
    out.innerHTML = '<div class="spinner"></div>';
    try {
      const data = await api('POST', '/api/shared/peek', source);
      const fresh = data.items.filter((x) => !x.in_list).length;
      out.innerHTML = `<div class="shared-head"><h3>${esc(data.name)}</h3>
          <span class="muted small">${data.items.length} title${data.items.length === 1 ? '' : 's'}${data.by ? ` · shared by ${esc(data.by)}` : ''} · ${fresh} not in your list${data.live ? ' · stays up to date' : ''}</span></div>
        <div class="shared-grid">${data.items.map((x) => `<div class="shared-card${x.in_list ? ' in' : ''}">
          <div class="shared-poster"><span>${esc(x.title)}</span>${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : ''}</div>
          <b title="${esc(x.title)}">${esc(x.title)}</b>
          <small>${[{ tv: 'TV show', anime: 'Anime', movie: 'Movie' }[x.type], x.year, x.rating ? `★ ${fmtRating(x.rating)}` : ''].filter(Boolean).map(esc).join(' · ')}</small>
          ${x.in_list ? `<small class="ok">${ICON.check} In your list</small>` : ''}</div>`).join('')}</div>
        <label class="check-row"><input type="checkbox" id="shared-to-list"> <span>Also add ${fresh ? `the ${fresh} title${fresh === 1 ? '' : 's'} I don't have` : 'them'} to my watch list (TV Shows, Anime, Movies)</span></label>
        <div class="btns"><button class="btn btn-red" data-s="import">Add the collection</button></div>
        <p class="muted small">Adds a collection called "${esc(data.name)}" to your Collections, with every title in it. Unticked, the titles you don't have are only in that collection; ticked, they're in your everyday list too. You can add any of them to your list later from its page.</p>`;
    } catch (e) { out.innerHTML = `<div class="warn">${esc(e.message)}</div>`; }
  };
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    if (b.dataset.s === 'peek') { source = { code: paste.value }; view(); }
    else if (b.dataset.s === 'choose') {
      try {
        const r = await browse({ kind: 'file', title: 'Choose the shared collection file', types: 'collection' });
        if (r.path) { source = { file: r.path }; view(); }
      } catch (err) { fail(err); }
    } else if (b.dataset.s === 'import') {
      b.disabled = true;
      b.textContent = 'Adding…';
      try {
        const r = await api('POST', '/api/shared/import', { ...source, add_to_list: $('#shared-to-list', wrap)?.checked });
        closeModal(wrap);
        await reload();
        toast(`Added "${r.collection.name}" - ${r.titles} title${r.titles === 1 ? '' : 's'}${r.listed ? ', also in your list' : ''}. Their full info fills in in the background.${r.live ? ' Titles added to it later come by themselves.' : ''}`);
        location.hash = `#/collections/${r.collection.id}`;
      } catch (err) { fail(err); b.disabled = false; b.textContent = 'Add the collection'; }
    }
  });
}

function renderSearch(view) {
  const q = S.query.trim();
  const items = sortItems(applyGenre(S.items.filter((i) => matchesQuery(i, q))));
  view.innerHTML = `<div class="page">
    <div class="page-head"><h1>Results for "${esc(q)}"</h1><span class="count">${items.length} in your list</span>${filterNote()}</div>
    ${items.length ? `<div class="grid">${items.map(cardHTML).join('')}</div>` : '<p class="muted">Nothing in your list matches.</p>'}
    <div class="row-head" style="margin-top:40px"><h2>Add "${esc(q)}" to your list</h2></div>
    <div class="btns">${TYPES.map((t) => `<button class="btn btn-grey btn-sm" data-do="search-online" data-type="${t}">Search ${TYPE_PLURAL[t]}</button>`).join('')}</div>
  </div>`;
}

/* ============================================================== menus */

function closeMenu() {
  [...$('#menu-root').children].forEach(menuGoes);
  $('#menu-root').innerHTML = '';
  ['#sort-menu', '#genre-menu', '#browse-menu'].forEach((sel) => $(sel)?.classList.add('hidden'));   // (the top bar's too)
}

function placeMenu(menu, anchor) {
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, top: anchor.y };
  document.body.append(menu);
  const w = menu.offsetWidth; const h = menu.offsetHeight;
  menu.remove();
  let x = Math.min(r.left, window.innerWidth - w - 8);
  let y = r.bottom + 4;
  if (y + h > window.innerHeight - 8) y = Math.max(8, (r.top ?? y) - h - 4);
  menu.style.left = `${Math.max(8, x)}px`;
  menu.style.top = `${y}px`;
  $('#menu-root').append(menu);
  menuGrowsFrom(menu, anchor.getBoundingClientRect ? r.left + r.width / 2 : anchor.x, anchor.getBoundingClientRect ? r.top + r.height / 2 : anchor.y);
}

function openItemMenu(item, anchor, { inTitle = false, local = null } = {}) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu ctx';
  const folders = sectionFolders(item.type);
  const inFolder = folders.find((f) => item.collections.includes(f.id));
  const folderBtns = folders.map((f) => `<button data-folder="${esc(f.id)}"><span class="check">${inFolder === f ? '●' : ''}</span>${esc(f.name)}</button>`).join('');
  const film = !isSeries(item) && local?.target;
  const remote = typeof REMOTE !== 'undefined' && REMOTE;
  // (Save to this iPad: the film's file known already, or looked up when it's pressed)
  const keepFilm = remote && !isSeries(item) && (film ? film.path && !film.stream : hasFiles(item));
  const cols = globalCollections().map((c) => `<button data-col="${esc(c.id)}"><span class="check">${item.collections.includes(c.id) ? '✓' : ''}</span>${esc(c.name)}</button>`).join('');
  menu.innerHTML = `${inTitle ? '' : `<button data-m="watch">▶&nbsp; Watch now</button><button data-m="info">ⓘ&nbsp; More info</button><hr>`}
    <div class="menu-label">Move to folder (${esc(TYPE_PLURAL[item.type])})</div>${folderBtns}
    ${inFolder ? '<button data-folder=""><span class="check"></span>Not in a folder</button>' : ''}
    <button data-m="new-folder"><span class="check">+</span>New folder…</button><hr>
    <div class="menu-label">Collections</div>${cols}
    <button data-m="new-col"><span class="check">+</span>New collection…</button><hr>
    ${isWatching(item) ? `<button data-m="where">✎&nbsp; Where I am${isSeries(item) ? ` (${esc(epLabel(item.progress))})` : ''}…</button>
      <button data-m="cw-off">⊖&nbsp; Take off Currently watching</button>`
    : '<button data-m="cw-on">⊕&nbsp; Add to Currently watching…</button>'}
    <button data-m="fav">${item.favorite ? '♥&nbsp; Take off Favourites' : '♡&nbsp; Add to Favourites'}</button>
    <button data-m="watched">${item.in_watched ? '↩&nbsp; Move back to my list' : '✓&nbsp; Mark as watched'}</button>
    ${maybeAnimeOnTmdb(item) ? '<button data-m="use-mal">⇄&nbsp; Use MyAnimeList info</button>' : ''}
    <button data-m="refresh">↻&nbsp; Refresh info</button>
    ${keepFilm ? `<button data-m="save-here">⬇&nbsp; Save to this ${deviceWord()}</button>` : ''}
    <button data-m="remove" class="danger">✕&nbsp; Remove from list</button>`;
  menu.addEventListener('click', async (e) => {
    e.stopPropagation();
    const colBtn = e.target.closest('[data-col]');
    const folderBtn = e.target.closest('[data-folder]');
    try {
      if (folderBtn) {
        closeMenu();
        await moveToFolder(item.id, folderBtn.dataset.folder);
        return;
      }
      if (colBtn) {
        const id = colBtn.dataset.col;
        const now = findItem(item.id);
        const next = now.collections.includes(id) ? now.collections.filter((c) => c !== id) : [...now.collections, id];
        const updated = await api('PUT', `/api/items/${item.id}/collections`, { collections: next });
        upsert(updated);
        colBtn.querySelector('.check').textContent = updated.collections.includes(id) ? '✓' : '';
        render(); refreshOpenTitle();
        return;
      }
      const m = e.target.closest('[data-m]')?.dataset.m;
      if (!m) return;
      closeMenu();
      if (m === 'watch') openWatch(findItem(item.id));
      else if (m === 'info') openTitle(item.id);
      else if (m === 'new-folder') {
        const folder = await newCollection(item.type);
        if (folder) await moveToFolder(item.id, folder.id);
      } else if (m === 'new-col') {
        const col = await newCollection();
        if (col) {
          const now = findItem(item.id);
          upsert(await api('PUT', `/api/items/${item.id}/collections`, { collections: [...now.collections, col.id] }));
          render(); refreshOpenTitle();
          toast(`Added to ${col.name}`);
        }
      } else if (m === 'refresh') {
        toast('Refreshing info…');
        upsert(await api('POST', `/api/items/${item.id}/refresh`));
        render(); refreshOpenTitle();
        toast('Info updated');
      } else if (m === 'fav') {
        const now = findItem(item.id);
        await setFavourite(now, !now.favorite);
      } else if (m === 'watched') await toggleWatched(item.id);
      else if (m === 'where' || m === 'cw-on') openWhereAmI(findItem(item.id), { adding: m === 'cw-on' });
      else if (m === 'cw-off') await setWatching(findItem(item.id), false);
      else if (m === 'use-mal') openUseMal(findItem(item.id));
      else if (m === 'save-here') {
        let file = film;
        if (!file) file = (await api('GET', `/api/items/${item.id}/local`).catch(() => null))?.target;
        if (!file?.path || file.stream) { toast(`There's no downloaded file of ${item.title} on the computer to save`, 'error'); return; }
        saveToDevice({ itemId: item.id, key: '', label: item.title, path: file.path, title: item.title });
      }
      else if (m === 'remove') removeItem(item.id);
    } catch (err) { fail(err); }
  });
  placeMenu(menu, anchor);
}

// Anime always come from MyAnimeList; one that came from TMDB can be switched.
const animeOnTmdb = (item) => item.source === 'tmdb'
  && (item.type === 'anime' || ((item.genres || []).includes('Animation') && item.language === 'ja'));
const maybeAnimeOnTmdb = (item) => item.source === 'tmdb' && (item.type === 'anime' || (item.genres || []).includes('Animation'));

async function openUseMal(item) {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Use MyAnimeList for ${esc(item.title)}</h2>
    <p class="sub">Its details come from TMDB now. MyAnimeList's seasons and episode numbers match how anime are released and named.
      Your files, where you're up to, folders and collections are kept${item.type === 'anime' ? '' : ', and it moves to Anime'}.</p>
    <div id="mal-matches">${'<div class="rel-row skeleton"><div class="sk-poster"></div><div class="sk-lines"><i></i><i></i></div></div>'.repeat(3)}</div></div>`, 'mal-modal');
  let rows = [];
  try { rows = (await api('GET', `/api/items/${item.id}/mal-matches`)).results; } catch (e) { $('#mal-matches', wrap).innerHTML = `<div class="warn">${esc(e.message)}</div>`; return; }
  $('#mal-matches', wrap).innerHTML = rows.length ? rows.map((r, i) => `<div class="mal-row">
      ${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy">` : '<span class="rel-ph"></span>'}
      <div><b>${esc(r.title)}</b><small>${[kindName(r), r.year, r.episodes_total ? `${r.episodes_total} episodes` : ''].filter(Boolean).map(esc).join(' · ')}</small>
        ${r.in_list ? '<small class="muted">Already in your list - the two will become one.</small>' : ''}</div>
      <button class="btn btn-sm ${i ? 'btn-ghost' : 'btn-white'}" data-use="${i}">Use this</button></div>`).join('')
    : '<p class="muted">Nothing found on MyAnimeList under this name.</p>';
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-use]');
    if (!b) return;
    b.disabled = true;
    b.textContent = 'Switching…';
    try {
      const updated = await api('POST', `/api/items/${item.id}/use-mal`, { mal_id: rows[Number(b.dataset.use)].source_id });
      closeModal(wrap);
      await reload();
      toast(`${updated.title} now uses MyAnimeList`);
      refreshOpenTitle();
      if (updated.id !== item.id) openTitle(updated.id);
    } catch (err) { fail(err); b.disabled = false; b.textContent = 'Use this'; }
  });
}

async function toggleWatched(id) {
  const item = findItem(id);
  const watched = !item.in_watched;
  try {
    upsert(await api('PUT', `/api/items/${id}`, { watched }));
  } catch (e) { fail(e); return; }               // (said, not lost: it's called without waiting for it)
  render(); refreshOpenTitle();
  toast(watched ? `${item.title} moved to Watched` : `${item.title} is back in your list`);
}

async function removeItem(id) {
  const item = findItem(id);
  if (!item) return;
  const ok = await confirmModal(`Remove "${item.title}"?`, `It will be taken off your list. Files on your ${pcName()} are not touched.`, 'Remove');
  if (!ok) return;
  try {
    await api('DELETE', `/api/items/${id}`);
    S.items = S.items.filter((i) => i.id !== id);
    $$('#modal-root .overlay').forEach((o) => { if (o.dataset.itemId === id) closeModal(o); });
    render();
    toast(`Removed ${item.title}`);
  } catch (e) { fail(e); }
}

/* ============================================================= modals */

function openModal(html, cls = '') {
  closeMenu();
  const wrap = document.createElement('div');
  wrap.className = 'overlay';
  wrap.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeModal(wrap); });
  wrap.addEventListener('click', (e) => { if (e.target.closest('.modal-close')) closeModal(wrap); });
  // The keyboard goes to the window (not to the page behind it, which can't be reached meanwhile),
  // and back to where it was when the window closes.
  wrap.returnFocus = document.activeElement;
  $('#modal-root').append(wrap);
  document.body.classList.add('noscroll');
  modalsInert();
  const modal = $('.modal', wrap);
  modal.tabIndex = -1;
  // (a window, to screen readers: named by its heading, the page behind it out of reach)
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const heading = $('h1, h2', modal);
  if (heading) {
    heading.id = heading.id || `dlg-${Math.random().toString(36).slice(2, 9)}`;
    modal.setAttribute('aria-labelledby', heading.id);
  }
  modal.focus({ preventScroll: true });
  return wrap;
}

function modalsInert() {
  const open = $('#modal-root').children.length > 0;
  ['#view', '#nav'].forEach((sel) => { const el = $(sel); if (el) el.inert = open; });
  // (windows over windows: only the top one takes the keyboard)
  const wins = [...$('#modal-root').children];
  wins.forEach((w, i) => { w.inert = i < wins.length - 1; });
}

// The bar at the bottom of a phone: a section, from wherever you are (what's open closes).
$('#tabbar')?.addEventListener('click', (e) => {
  if (!e.target.closest('a, button')) return;
  closeMenu();
  [...$('#modal-root').children].reverse().forEach((w) => closeModal(w));
}, true);

function closeModal(wrap) {
  if (!wrap || !wrap.isConnected || wrap.gone) return;
  if (wrap.beforeClose && !wrap.beforeClose()) return;       // (it asks first: unsaved changes)
  const had = wrap.contains(document.activeElement);
  const scrolled = wrap.scrollTop;
  wrap.gone = true;
  wrap.remove();
  if (!still() && !$('iframe, video', wrap)) {
    // (seen leaving; it's closed already)
    const at = scrolled;
    wrap.classList.add('going');
    wrap.inert = true;
    $('#modal-out').append(wrap);
    wrap.scrollTop = at;
    setTimeout(() => wrap.remove(), 170);
  }
  sfx('close');
  if (wrap.onClose) wrap.onClose();
  if (!$('#modal-root').children.length) document.body.classList.remove('noscroll');
  modalsInert();
  const back = wrap.returnFocus;
  if ((had || document.activeElement === document.body) && back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true });
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if ($('#menu-root').children.length || $$('#sort-menu, #genre-menu, #browse-menu').some((m) => !m.classList.contains('hidden'))) {
    closeMenu();
    return;
  }
  const top = $('#modal-root').lastElementChild;
  if (top && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) closeModal(top);
  else if (top && document.activeElement?.id !== 'search') document.activeElement.blur();
});

function promptModal({ title, label = '', value = '', placeholder = '', ok = 'Save' }) {
  return new Promise((resolve) => {
    const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><form class="modal-pad">
      <h2>${esc(title)}</h2>${label ? `<p class="sub">${esc(label)}</p>` : ''}
      <input class="input" name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
      <div class="btns" style="margin-top:18px"><button class="btn btn-red" type="submit">${esc(ok)}</button>
      <button class="btn btn-ghost" type="button" data-cancel>Cancel</button></div></form>`);
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } closeModal(wrap); };
    wrap.onClose = () => { if (!done) { done = true; resolve(null); } };
    $('form', wrap).addEventListener('submit', (e) => { e.preventDefault(); finish($('input', wrap).value.trim() || null); });
    $('[data-cancel]', wrap).addEventListener('click', () => finish(null));
    setTimeout(() => $('input', wrap).select(), 30);
  });
}

// (what takes something away is held down for a moment, not clicked: nothing's deleted by accident)
function confirmModal(title, text, ok = 'OK') {
  const gone = /^(delete|remove|end|stop sharing|sign out)\b/i.test(ok);
  return new Promise((resolve) => {
    const wrap = openModal(`<div class="modal-pad"><h2>${esc(title)}</h2><p class="sub">${esc(text)}</p>
      <div class="btns"><button class="btn ${gone ? '' : 'btn-red'}" data-ok ${gone ? `title="Keep it pressed" aria-label="${esc(ok)} - press and hold"` : ''}>${gone ? `${ICON.trash} Hold to ${esc(ok[0].toLowerCase() + ok.slice(1))}` : esc(ok)}</button><button class="btn btn-ghost" data-cancel>Cancel</button></div></div>`);
    let done = false;
    wrap.onClose = () => { if (!done) { done = true; resolve(false); } };
    const yes = () => { if (done) return; done = true; resolve(true); setTimeout(() => closeModal(wrap), gone ? 120 : 0); };
    if (gone) holdButton($('[data-ok]', wrap), yes); else $('[data-ok]', wrap).addEventListener('click', yes);
    $('[data-cancel]', wrap).addEventListener('click', () => closeModal(wrap));
    $(gone ? '[data-cancel]' : '[data-ok]', wrap).focus();
  });
}

/* ==================================================== downloads folder */

function watchLabel(item) {
  const pos = savedPos(item);
  if (isSeries(item)) return pos ? `Resume ${epLabel(item.progress)} · ${fmtTime(pos.pos)}` : `Watch ${epLabel(item.progress)}`;
  return pos ? `Resume · ${fmtTime(pos.pos)}` : 'Watch now';
}

async function chooseDownloadsFolder() {
  try {
    const { path } = await browse({ kind: 'folder', title: 'Choose your downloads folder', initial: S.status.downloads || '' });
    if (!path) return;
    await api('PUT', '/api/settings', { downloads_folder: path });
    await reload();
    const n = Object.keys(S.library.items || {}).length;
    toast(`Downloads folder set - matched files to ${n} title${n === 1 ? '' : 's'}`);
    if ((S.library.questions || []).length) openQuestions();
  } catch (e) { fail(e); }
}

// New files the app isn't sure about: ask once, without nagging about the same ones.
// New downloads wait in the banner above your downloads; nothing pops up by itself.
function maybeAskQuestions() {}

function questionGuessType(q) {
  if (q.files.some((f) => /^\[|\s-\s\d/.test(f.split(/[\\/]/).pop()))) return 'anime';
  return q.files.some((f) => /s\d{1,2}e\d|episode|\bep\s?\d/i.test(f)) ? 'tv' : 'movie';
}

function openQuestions() {
  if ($$('#modal-root .questions-modal').length) return;
  const wrap = openModal('', 'questions-modal');
  let shown = [];                        // (the questions as drawn: the list can change under them)
  const draw = () => {
    const qs = shown = S.library.questions || [];
    const titleOpts = [...S.items].sort((a, b) => a.title.localeCompare(b.title))
      .map((i) => `<option value="${esc(i.id)}">${esc(i.title)} (${TYPE_ONE[i.type]})</option>`).join('');
    const fileList = (files) => `<div class="q-files">${files.slice(0, 3).map((f) => `<div>${esc(f)}</div>`).join('')}
      ${files.length > 3 ? `<div class="muted">…and ${files.length - 3} more</div>` : ''}</div>`;
    const suggestions = (q) => (q.suggest || []).length ? `<div class="q-suggest">
        <span class="muted small">${(q.suggest[0].why || '').includes('AI') ? 'Found with AI' : 'Found online'} - add it to your list and sort these files there:</span>
        <div class="q-chips">${q.suggest.map((x, n) => `<button class="q-chip" data-a="suggest" data-s="${n}" title="${esc(x.relation || x.why || '')}">
          ${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : '<span class="q-chip-ph"></span>'}
          <span><b>${esc(x.title)}</b><small>${[x.year, kindName(x)].filter(Boolean).map(esc).join(' · ')}${x.relation ? ` · ${esc(x.relation)}` : ''}</small></span>
          <i>+</i></button>`).join('')}</div></div>` : '';
    const card = (q, i) => {
      if (q.kind === 'title') {
        const cands = q.candidates.map(findItem).filter(Boolean);
        const hinted = (q.match && findItem(q.match)) || (q.hint_item && findItem(q.hint_item));
        return `<div class="q-card" data-q="${i}">
          <div class="q-head"><b>"${esc(q.guess || 'no name')}"${q.season ? ` · season ${q.season}` : ''}</b>
            <span class="muted small">${q.files.length} file${q.files.length === 1 ? '' : 's'}${q.file_kind && q.file_kind !== 'episode' ? ` · looks like ${q.file_kind === 'ova' ? 'an OVA' : `a ${q.file_kind}`}` : ''}</span>
            ${q.reason === 'held' ? `<span class="q-tag">${q.was ? `you took ${q.files.length === 1 ? 'it' : 'these'} out of ${esc(q.was)}` : 'kept out by you'}</span>`
              : q.reason === 'undone' ? '<span class="q-tag">you undid this - Sort now leaves it to you</span>'
              : q.reason === 'ignore' ? '<span class="q-tag">you ignored this name before</span>' : ''}</div>
          ${fileList(q.files)}
          ${q.hint ? `<div class="q-hint">✨ ${esc(q.hint)}</div>` : ''}
          ${suggestions(q)}
          <div class="q-actions">
            ${hinted ? `<button class="btn btn-sm btn-white" data-a="item" data-item="${esc(hinted.id)}">Yes, it's ${esc(hinted.title)}</button>` : ''}
            ${cands.filter((c) => c !== hinted).map((c) => `<button class="btn btn-sm ${hinted ? 'btn-ghost' : 'btn-white'}" data-a="item" data-item="${esc(c.id)}">It's ${esc(c.title)}</button>`).join('')}
            <select class="select q-pick"><option value="">${cands.length ? 'Another title…' : 'It\'s a title in my list…'}</option>${titleOpts}</select>
            <button class="btn btn-sm btn-ghost" data-a="add">+ Add it to my list</button>
            <button class="btn btn-sm btn-ghost" data-a="ignore">Ignore</button>
          </div></div>`;
      }
      if (q.kind === 'episode') {
        const item = findItem(q.item);
        return `<div class="q-card" data-q="${i}">
          <div class="q-head"><b>Which episode of ${esc(item ? item.title : 'this show')} is this?</b></div>
          ${fileList(q.files)}
          <div class="q-actions"><span class="muted small">Season</span><input class="input q-num q-season" type="number" min="1" value="1">
            <span class="muted small">Episode</span><input class="input q-num q-episode" type="number" min="1" placeholder="#">
            <button class="btn btn-sm btn-white" data-a="episode">Save</button>
            <button class="btn btn-sm btn-ghost" data-a="ignore-file">It's an extra - ignore it</button></div></div>`;
      }
      return `<div class="q-card" data-q="${i}">
        <div class="q-head"><b>Which video is this subtitle for?</b></div>
        ${fileList(q.files)}
        <div class="q-actions"><select class="select q-video"><option value="">Choose the video…</option>
          ${(q.choices || []).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
          <button class="btn btn-sm btn-white" data-a="subtitle">Save</button>
          <button class="btn btn-sm btn-ghost" data-a="ignore-sub">Ignore</button></div></div>`;
    };
    const indexed = qs.map((q, i) => [q, i]);
    const ready = indexed.filter(([q]) => q.kind === 'title' && ['sure', 'known'].includes(q.reason));
    const held = indexed.filter(([q]) => q.kind === 'title' && ['held', 'undone', 'ignore'].includes(q.reason));
    const unsure = indexed.filter(([q]) => q.kind === 'title' && q.reason === 'unsure');
    const episodes = indexed.filter(([q]) => q.kind === 'episode');
    const subs = indexed.filter(([q]) => q.kind === 'subtitle');
    const unknown = indexed.filter(([q]) => q.reason === 'unknown');
    const section = (title, list) => (list.length ? `<h4>${title}</h4>${list.map(([q, i]) => card(q, i)).join('')}` : '');
    const auto = [...(S.library.auto || [])].reverse().slice(0, 25);
    const sortedForYou = auto.length ? `<details class="auto-list" ${qs.length ? '' : 'open'}>
      <summary><b>Sorted for you (${auto.length})</b> - by Sort now; undo anything that's wrong</summary>
      ${auto.map((x) => `<div class="auto-row"><span class="auto-by ${['search', 'rules'].includes(x.by) ? 'search' : 'ai'}">${AI_NAME[x.by] || (x.by === 'rules' ? 'Name' : 'Search')}</span>
        <span class="auto-what"><b>${esc(x.label || x.key)}</b>${x.why ? `<small>${esc(x.why)}</small>` : ''}</span>
        <span class="muted small">${esc(ago(x.at))}</span>
        <button class="btn btn-sm btn-ghost" data-undo="${esc(x.key)}">Undo</button></div>`).join('')}</details>` : '';
    const busy = S.library.busy ? `<div class="sorting-now"><i></i>${esc(S.library.busy)}</div>` : '';
    $('.modal', wrap).innerHTML = `<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
      <div class="q-title"><h2>Sort your downloads</h2>
        ${(S.library.waiting || 0) ? sortButtonsHTML(false) : ''}</div>
      <p class="sub">Nothing is sorted until you say so. Pick where files belong here, or press <b>Sort now</b>: it sorts what clearly matches your list and searches MyAnimeList / TMDB for the rest (<b>with AI</b> also asks your AI helper). Files you've sorted, or taken out of a title, are never changed.</p>
      ${sortNowReport()}
      ${busy}
      ${S.library.gemini_error ? `<div class="warn small">AI helper: ${esc(S.library.gemini_error)}</div>` : ''}
      ${!qs.length ? '<div class="empty-state">All sorted - nothing needs your help. 🎉</div>' : ''}
      ${section('Ready to sort - these clearly match your list', ready)}
      ${section('Not sure which title these are', unsure)}
      ${section('Which episode?', episodes)}
      ${section('Subtitles without a video', subs)}
      ${unknown.length ? `<details ${unsure.length + episodes.length + subs.length ? '' : 'open'}><summary><b>Not in your list (${unknown.length})</b> - add them, point them at a title, or ignore them</summary>
        ${unknown.map(([q, i]) => card(q, i)).join('')}</details>` : ''}
      ${held.length ? `<details><summary><b>Kept out by you (${held.length})</b> - Sort now leaves these alone</summary>
        ${held.map(([q, i]) => card(q, i)).join('')}</details>` : ''}
      ${sortedForYou}
    </div>`;
  };
  // Redrawn when the background sorter changes something, unless you're typing.
  let lastSig = '';
  const sig = () => JSON.stringify([(S.library.questions || []).map((q) => [q.key, q.reason, q.files.length, q.hint, (q.suggest || []).length]),
    (S.library.auto || []).length, S.library.busy, S.library.gemini_error, S.library.sort_now]);
  S.redrawQuestions = () => {
    if (!wrap.isConnected) { S.redrawQuestions = null; return; }
    const active = document.activeElement;
    if (sig() === lastSig || (active && wrap.contains(active) && /INPUT|SELECT/.test(active.tagName))) return;
    lastSig = sig();
    draw();
  };
  // Answering doesn't reload the whole app: the answer brings back the new
  // downloads state, and the answered card slides away.
  const answer = async (body, card) => {
    const request = api('POST', '/api/library/answer', body);
    if (card) {
      card.style.height = `${card.offsetHeight}px`;
      card.classList.add('leaving');
    }
    try { S.library = await request; } catch (err) { card?.classList.remove('leaving'); if (card) card.style.height = ''; throw err; }
    await new Promise((r) => setTimeout(r, card ? 220 : 0));
    render();
    if (wrap.isConnected) draw();
  };
  wrap.addEventListener('change', (e) => {
    const pick = e.target.closest('.q-pick');
    if (!pick || !pick.value) return;
    const q = shown[Number(pick.closest('[data-q]').dataset.q)];
    if (!q) return;
    answer({ kind: 'title', key: q.key, item: pick.value }, pick.closest('.q-card')).catch(fail);
  });
  wrap.addEventListener('click', async (e) => {
    const sortBtn = e.target.closest('[data-sortnow]');
    if (sortBtn) { sortNow(sortBtn.dataset.sortnow === 'ai'); return; }
    const undo = e.target.closest('[data-undo]');
    if (undo) {
      const row = undo.closest('.auto-row');
      row.style.height = `${row.offsetHeight}px`;
      row.classList.add('leaving');
      try {
        S.library = await api('POST', '/api/library/undo', { key: undo.dataset.undo });
        await reload();
        toast('Undone - it\'s back in your questions');
      } catch (err) { row.classList.remove('leaving'); row.style.height = ''; fail(err); }
      return;
    }
    const btn = e.target.closest('[data-a]');
    if (!btn) return;
    const box = btn.closest('[data-q]');
    const q = shown[Number(box.dataset.q)];
    if (!q || box.classList.contains('leaving')) return;
    const a = btn.dataset.a;
    try {
      if (a === 'item') await answer({ kind: 'title', key: q.key, item: btn.dataset.item }, box);
      else if (a === 'ignore') await answer({ kind: 'title', key: q.key, item: 'ignore' }, box);
      else if (a === 'ignore-file') await answer({ kind: 'file', key: q.key, item: 'ignore' }, box);
      else if (a === 'ignore-sub') await answer({ kind: 'subtitle', key: q.key, video: 'ignore' }, box);
      else if (a === 'episode') {
        const episode = Number($('.q-episode', box).value);
        if (!episode) { toast('Type the episode number first', 'error'); return; }
        await answer({ kind: 'episode', key: q.key, item: q.item, season: Number($('.q-season', box).value) || 1, episode }, box);
      } else if (a === 'subtitle') {
        const video = $('.q-video', box).value;
        if (!video) { toast('Choose the video first', 'error'); return; }
        await answer({ kind: 'subtitle', key: q.key, video }, box);
      } else if (a === 'suggest') {
        const x = q.suggest[Number(btn.dataset.s)];
        btn.disabled = true;
        btn.classList.add('busy');
        await answer({ kind: 'title', key: q.key, add: { type: x.type, source: x.source, source_id: x.source_id } }, box);
        await reload();
        toast(`Added ${x.title} and sorted ${q.files.length} file${q.files.length === 1 ? '' : 's'}`);
      } else if (a === 'add') {
        openAdd(questionGuessType(q), q.guess, '', (item) => {
          answer({ kind: 'title', key: q.key, item: item.id }).catch(fail);
        });
      }
    } catch (err) { fail(err); }
  });
  lastSig = sig();
  draw();
}

// Sort now: search for and ask the AI about every waiting download, and follow along.
async function sortNow(withAi = false) {
  if (S.library.sort_now?.running) return;
  try {
    S.library = await api('POST', '/api/library/sort', { ai: withAi });
    S.library.sort_now = { ...(S.library.sort_now || {}), running: true };
    if ($$('#modal-root .questions-modal').length && S.redrawQuestions) S.redrawQuestions(); else openQuestions();
    for (;;) {
      await new Promise((r) => setTimeout(r, 1200));
      S.library = await again(() => api('GET', '/api/library'));
      if (S.redrawQuestions) S.redrawQuestions();
      if (!S.library.sort_now?.running) break;
    }
    await reload();
    const r = S.library.sort_now?.last;
    if (r) toast(r.sorted ? `Sorted ${r.sorted} group${r.sorted === 1 ? '' : 's'} of downloads${r.left ? ` · ${r.left} still need you` : ''}`
      : r.error ? `Nothing more sorted: ${r.error}` : 'Nothing more could be sorted for sure - the rest need you', r.sorted || !r.error ? '' : 'error');
  } catch (err) {
    if (S.library.sort_now) S.library.sort_now.running = false;
    if (S.redrawQuestions) S.redrawQuestions();
    fail(err);
  }
}

function sortNowReport() {
  const r = S.library.sort_now?.last;
  if (!r || S.library.sort_now.running || Date.now() / 1000 - r.at > 600) return '';
  const parts = [r.sorted ? `<b>Sorted ${r.sorted} group${r.sorted === 1 ? '' : 's'}</b>${r.ai ? ` (with ${esc(r.ai)})` : ''}` : 'Nothing more could be sorted for sure'];
  if (r.suggested) parts.push(`${r.suggested} with a suggestion below`);
  return `<div class="sortnow-report ${r.error && !r.sorted ? 'warn' : ''}">${parts.join(' · ')}${r.error ? ` - ${esc(r.error)}` : ''}</div>`;
}

function kindName(x) {
  const k = (x.media_kind || x.media_type || '').toLowerCase().replace(/_/g, ' ');
  if (k === 'tv' || k === 'ona') return x.type === 'anime' ? 'TV anime' : 'TV';
  if (k) return { ova: 'OVA', special: 'Special', 'tv special': 'TV special', movie: 'Film', music: 'Music video' }[k] || k.toUpperCase();
  return x.type === 'movie' ? 'Film' : x.type === 'tv' ? 'TV' : '';
}

function ago(t) {
  const s = Math.max(0, Date.now() / 1000 - (t || 0));
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

const AI_FREE = {
  gemini: ['Gemini (Google) - free', 'gemini_api_key', 'Go to <b>aistudio.google.com</b>, sign in with your Google account, click <b>Get API key</b> → Create API key. Google may use what\'s sent on the free tier to improve its products.'],
  groq: ['Groq - free', 'groq_api_key', 'Go to <b>console.groq.com</b>, sign up (no card needed), open <b>API Keys</b> → Create API Key. Fast open models such as gpt-oss and Llama.'],
  openrouter: ['OpenRouter - free models', 'openrouter_api_key', 'Go to <b>openrouter.ai</b>, sign up, open <b>Keys</b> → Create Key. Only its free models are used (about 50 requests a day, shared between them).'],
};

// Settings → AI helpers: the free three and your own, in the order they're asked.
function drawAiList(wrap) {
  const box = $('#ai-list', wrap);
  if (!box) return;
  const st = wrap.st.ai;
  const ids = st.order;
  box.innerHTML = ids.map((id, i) => {
    const tools = `<div class="svc-tools">
        <button type="button" class="svc-btn" data-s="ai-up" title="Ask it earlier" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" class="svc-btn" data-s="ai-down" title="Ask it later" ${i < ids.length - 1 ? '' : 'disabled'}>↓</button>
        ${AI_FREE[id] ? '' : '<button type="button" class="svc-btn danger" data-s="ai-del" title="Remove">✕</button>'}</div>`;
    if (AI_FREE[id]) {
      const [label, field, help] = AI_FREE[id];
      return `<div class="ai-row" data-id="${id}"><span class="ai-n">${i + 1}</span><div class="svc-main">${aiKeyRow(st.settings, st.status, id, label, field, help)}</div>${tools}</div>`;
    }
    const c = st.custom.find((x) => `custom:${x.id}` === id);
    if (!c) return '';
    const rest = (st.status.ai_resting || {})[id];
    return `<div class="ai-row custom" data-id="${id}"><span class="ai-n">${i + 1}</span><div class="svc-main">
        <div class="svc-line"><input class="input ai-name" aria-label="Name" value="${esc(c.name)}" placeholder="Name">
          <select class="select ai-kind" title="The kind of API it has"><option value="openai" ${c.kind !== 'anthropic' ? 'selected' : ''}>OpenAI-style API</option><option value="anthropic" ${c.kind === 'anthropic' ? 'selected' : ''}>Anthropic (Claude) API</option></select></div>
        <div class="svc-line"><input class="input ai-url" aria-label="Address" value="${esc(c.url)}" placeholder="https://api.example.com/v1" spellcheck="false"></div>
        <div class="svc-line"><input class="input ai-key" type="password" value="${esc(c.key)}" placeholder="API key${/localhost|127\.0\.0\.1/.test(c.url) ? ' (not needed on your computer)' : ''}">
          <input class="input ai-model" value="${esc(c.model)}" placeholder="Model (empty: the app picks a quick one)" spellcheck="false">
          <button class="btn btn-ghost btn-sm" type="button" data-s="ai-test-custom">Test</button></div>
        <small id="ai-out-custom-${esc(c.id)}">${rest ? `<span class="bad">Resting for ${Math.max(1, Math.round(rest[0] / 60))} min: ${esc(rest[1])}.</span> ` : ''}${c.keys ? `Get a key at <b>${esc(c.keys)}</b>.` : ''}</small>
      </div>${tools}</div>`;
  }).join('');
}

function readAiList(wrap) {
  const st = wrap.st.ai;
  $$('#ai-list .ai-row.custom', wrap).forEach((row) => {
    const c = st.custom.find((x) => `custom:${x.id}` === row.dataset.id);
    if (!c) return;
    c.name = $('.ai-name', row).value.trim();
    c.kind = $('.ai-kind', row).value;
    c.url = $('.ai-url', row).value.trim();
    c.key = $('.ai-key', row).value.trim();
    c.model = $('.ai-model', row).value.trim();
  });
  // The free ones' keys are kept as typed too (they're redrawn when the order changes).
  for (const [id, [, field]] of Object.entries(AI_FREE)) {
    const input = $(`#ai-list [name="${field}"]`, wrap);
    if (input) st.settings[field] = input.value;
  }
  return st;
}

async function aiListAction(wrap, a, btn) {
  const st = readAiList(wrap);
  const row = btn?.closest('[data-id]');
  const i = row ? st.order.indexOf(row.dataset.id) : -1;
  if (a === 'ai-up' && i > 0) [st.order[i - 1], st.order[i]] = [st.order[i], st.order[i - 1]];
  else if (a === 'ai-down' && i >= 0 && i < st.order.length - 1) [st.order[i + 1], st.order[i]] = [st.order[i], st.order[i + 1]];
  else if (a === 'ai-del') {
    st.custom = st.custom.filter((c) => `custom:${c.id}` !== row.dataset.id);
    st.order = st.order.filter((x) => x !== row.dataset.id);
  } else if (a === 'ai-test-custom') {
    const c = st.custom.find((x) => `custom:${x.id}` === row.dataset.id);
    const out = $(`#ai-out-custom-${c.id}`, wrap);
    out.innerHTML = '<span class="testing"><i></i>Testing…</span>';
    btn.disabled = true;
    try {
      const r = await api('POST', '/api/settings/ai', { provider: 'custom', conf: c });
      out.innerHTML = r.ok ? `<span class="ok">✓ Working</span> - using ${esc(r.model)}. Press Save to keep it.` : `<span class="bad">✗ ${esc(r.error)}</span>`;
    } catch (err) { out.innerHTML = `<span class="bad">✗ ${esc(err.message)}</span>`; }
    btn.disabled = false;
    return;
  }
  drawAiList(wrap);
}

function aiKeyRow(s, st, provider, label, field, help) {
  const rest = (st.ai_resting || {})[provider];
  return `<label class="field"><span>${label}</span>
    <div class="input-row"><input class="input" name="${field}" type="password" value="${esc(s[field] || '')}" placeholder="Optional - paste a key to use it">
    <button class="btn btn-ghost btn-sm" type="button" data-s="ai-test" data-p="${provider}" data-field="${field}">Test</button></div>
    <small id="ai-out-${provider}">${rest ? `<span class="bad">Resting for ${Math.max(1, Math.round(rest[0] / 60))} min: ${esc(rest[1])}.</span> The others are used meanwhile; Test tries it again now. `
      : s[field] ? '<span class="ok">✓ Key added.</span> ' : ''}${help}</small></label>`;
}

// Saves the key and checks it answers. Always ends with a clear result.
async function testAiKey(form, btn) {
  const provider = btn.dataset.p;
  const out = $(`#ai-out-${provider}`, form);
  const started = Date.now();
  const tick = () => { out.innerHTML = `<span class="testing"><i></i>Testing… ${Math.round((Date.now() - started) / 1000)}s</span> (a slow model is skipped for the next one)`; };
  tick();
  const timer = setInterval(tick, 1000);
  btn.disabled = true;
  const tried = (r) => (r.tried && r.tried.length > 1
    ? `<details class="ai-tried"><summary>What was tried</summary>${r.tried.map((t) => `<div>${esc(t)}</div>`).join('')}</details>` : '');
  try {
    const r = await api('POST', '/api/settings/ai', { provider, key: form[btn.dataset.field].value.trim() });
    out.innerHTML = r.ok
      ? `<span class="ok">✓ Working</span> - using ${esc(r.model)}. Saved.${tried(r)}`
      : `<span class="bad">✗ ${esc(r.error)}</span>${{
        key: ' Check you copied the whole key.',
        credit: '',
        region: '',
        daily: ' The key is saved; the other helpers are used until it comes back.',
        limit: ' The key is saved; the app tries again later by itself.',
        busy: ' The key is saved; the app tries again later by itself.',
        timeout: ' The key is saved; the app tries again later by itself.',
        offline: ' The key is saved; the app tries again once it can connect.',
      }[r.kind] || ''}${tried(r)}`;
    S.status = (await api('GET', '/api/settings')).status;
  } catch (err) {
    out.innerHTML = `<span class="bad">✗ ${esc(err.message)}</span>`;
  } finally {
    clearInterval(timer);
    btn.disabled = false;
  }
}

const AI_NAME = { gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', openai: 'ChatGPT', xai: 'Grok' };

/* ======================================================== Find Media */

const THIS_YEAR = new Date().getFullYear();
S.find = {
  top: { type: 'anime', year: THIS_YEAR, order: 'popular', results: null, error: '' },
  search: { types: [], q: '', genres: [], year: '', sort: 'popular', format: '', results: null, page: 1, more: false, error: '', notes: [], meta: null, panel: false },
  mood: { kind: '', job: null, error: '', busy: false },
};
const FIND_TABS = [['top', 'Top by year'], ['search', 'Search & browse'], ['mood', "I'm in the mood for…"]];
const KIND_LABEL = { tv: 'TV shows', movie: 'Movies', anime: 'Anime' };
const resultType = (r) => (r.source === 'mal' ? 'anime' : String(r.source_id).startsWith('movie/') ? 'movie' : 'tv');
const findKind = (r) => kindName({ ...r, type: r.type || resultType(r) });

function renderFind(view, mode) {
  // Already showing this tab (the window refreshes now and then): only update what's in your list.
  const page = $('#view .find-page');
  if (page && page.dataset.mode === mode) { refreshFindCards(); return; }
  view.innerHTML = `<div class="page find-page" data-mode="${mode}">
    ${mode ? `<nav class="find-tabs">${FIND_TABS.map(([k, l]) => `<a href="#/find/${k}" class="${k === mode ? 'on' : ''}">${l}</a>`).join('')}</nav>` : ''}
    <div id="find-body"></div></div>`;
  drawFind(mode);
}

function drawFind(mode) {
  const body = $('#find-body');
  if (!body) return;
  if (!mode) {
    body.innerHTML = `<div class="find-start">
      <a class="find-tile" href="#/find/top"><span class="find-icon"><svg viewBox="0 0 24 24"><path d="M18 4V2H6v2H2v4a5 5 0 0 0 4.6 5A6 6 0 0 0 11 16.9V19H7v2h10v-2h-4v-2.1a6 6 0 0 0 4.4-3.9A5 5 0 0 0 22 8V4zM4 8V6h2v4.8A3 3 0 0 1 4 8zm16 0a3 3 0 0 1-2 2.8V6h2z"/></svg></span><b>Top by year</b></a>
      <a class="find-tile" href="#/find/search"><span class="find-icon">${ICON.search}</span><b>Search & browse</b></a>
      <a class="find-tile mood" href="#/find/mood"><span class="find-icon"><svg viewBox="0 0 24 24"><path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2zM19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9z"/></svg></span><b>I'm in the mood for…</b></a></div>
      <div id="find-now"></div>`;
    drawFindNow();
    return;
  }
  const a = body.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement : null;
  const typing = a && { name: a.name, genre: a.classList.contains('genre-filter'), at: [a.selectionStart, a.selectionEnd] };
  const genre = $('.genre-filter', body)?.value || '';
  if (mode === 'top') drawFindTop(body);
  else if (mode === 'search') drawFindSearch(body);
  else drawFindMood(body);
  const filter = $('.genre-filter', body);
  if (filter && genre) { filter.value = genre; filterGenres(genre); }
  const input = typing && (typing.genre ? filter : typing.name && body.querySelector(`input[name="${typing.name}"]`));
  if (input && !input.disabled) { input.focus({ preventScroll: true }); input.setSelectionRange(...typing.at); }
}

// Find's first page: what's popular this year, a row for each kind you have a key for.
const NOW_KINDS = [['anime', 'anime', () => S.status.mal], ['tv', 'TV shows', () => S.status.tmdb], ['movie', 'movies', () => S.status.tmdb]];
function drawFindNow() {
  const box = $('#find-now');
  if (!box) return;
  const now = S.find.now = S.find.now || {};
  const kinds = NOW_KINDS.filter(([, , on]) => on());
  setHTML(box, kinds.map(([k, l]) => {
    const got = now[k];
    if (got && !got.length) return '';
    return `<section class="row find-now-row"><div class="row-head"><h2><a href="#/find/top" data-now="${k}">Popular ${l} this year<span class="explore">Show more ›</span></a></h2></div>
      <div class="row-track">${got ? got.slice(0, 20).map((r, i) => findCardHTML(r, `now-${k}`, i)).join('')
    : '<div class="find-card skeleton"><div class="find-poster sk-poster"></div><div class="sk-lines"><i></i><i></i></div></div>'.repeat(8)}</div></section>`;
  }).join(''));
  kinds.filter(([k]) => now[k] === undefined).forEach(([k]) => {
    now[k] = null;
    api('GET', `/api/find/top?type=${k}&year=${THIS_YEAR}&order=popular`).then((r) => { now[k] = r.results || []; }).catch(() => { now[k] = []; setTimeout(() => { delete now[k]; }, 60000); })
      .then(() => { if (findShowing('')) drawFindNow(); });
  });
}

const segmented = (name, options, value) => `<div class="seg" data-seg="${name}">${options.map(([k, l]) => `<button class="${String(k) === String(value) ? 'on' : ''}" data-v="${esc(k)}">${esc(l)}</button>`).join('')}</div>`;

function findCardHTML(r, list, i, rank) {
  const meta = [r.year, findKind(r), r.rating ? `★ ${fmtRating(r.rating)}` : ''].filter(Boolean);
  return `<div class="find-card" data-list="${list}" data-i="${i}" data-in="${esc(r.in_list || '')}" style="--i:${Math.min(i, 20)}">
    <div class="find-poster"><span>${esc(r.title)}</span>${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy" decoding="async">` : ''}
      ${rank ? `<span class="find-rank">${rank}</span>` : ''}</div>
    <div class="find-info"><b title="${esc(r.title)}">${esc(r.title)}</b><small>${meta.map(esc).join(' · ')}</small>
      ${r.why ? `<p class="find-why">${esc(r.why)}</p>` : ''}
      ${r.in_list ? `<button class="find-add in" data-f="open">${ICON.check} In your list</button>`
    : `<button class="find-add" data-f="add">+ Add</button>`}</div></div>`;
}

function findList(list) {
  const st = S.find;
  const j = st.mood.job || {};
  if (list.startsWith('now-')) return st.now?.[list.slice(4)] || [];
  return { top: st.top.results, search: st.search.results, 'mood-like': j.like, 'mood-picks': j.picks, 'mood-list': j.from_list }[list] || [];
}

function refreshFindCards() {
  $$('#find-body .find-card').forEach((el) => {
    const r = findList(el.dataset.list)[Number(el.dataset.i)];
    if (!r) return;
    const mine = r.id && findItem(r.id) ? r.id : (S.items.find((x) => x.source === r.source && x.source_id === String(r.source_id)) || {}).id;
    r.in_list = mine || null;
    if ((mine || '') !== el.dataset.in) {
      const i = Number(el.dataset.i);
      el.outerHTML = findCardHTML(r, el.dataset.list, i, el.dataset.list === 'top' ? i + 1 : 0);
    }
  });
}

// Only the newest request counts (you may switch type or year before an answer comes back).
const findShowing = (mode) => { const r = route(); return r.name === 'find' && r.mode === mode && !S.query.trim(); };

async function findTopLoad() {
  const st = S.find.top;
  const ticket = (st.ticket = (st.ticket || 0) + 1);
  Object.assign(st, { results: null, error: '', loading: true });
  if (findShowing('top')) drawFind('top');
  let results = [], error = '';
  try {
    results = (await api('GET', `/api/find/top?type=${st.type}&year=${st.year}&order=${st.order}`)).results;
  } catch (e) { error = e.message; }
  if (ticket !== st.ticket) return;
  Object.assign(st, { results, error, loading: false });
  if (findShowing('top')) drawFind('top');
}

function drawFindTop(body) {
  const st = S.find.top;
  const years = Array.from({ length: THIS_YEAR + 2 - 1960 }, (_, i) => THIS_YEAR + 1 - i);
  body.innerHTML = `<div class="find-controls">
      ${segmented('top-type', Object.entries(KIND_LABEL), st.type)}
      <select class="select" data-f="top-year">${years.map((y) => `<option ${y === st.year ? 'selected' : ''}>${y}</option>`).join('')}</select>
      ${segmented('top-order', [['popular', 'Most popular'], ['rated', 'Highest rated']], st.order)}
    </div>
    ${st.error ? `<div class="warn">${esc(st.error)}</div>` : ''}
    ${st.results === null ? `<div class="find-grid">${'<div class="find-card skeleton"><div class="find-poster sk-poster"></div><div class="sk-lines"><i></i><i></i></div></div>'.repeat(12)}</div>`
    : st.results.length ? `<p class="muted small">${st.order === 'rated' ? 'Highest rated' : 'Most popular'} ${{ tv: 'TV shows', movie: 'movies', anime: 'anime' }[st.type]} of ${st.year}: ${st.results.length}</p>
      <div class="find-grid">${st.results.map((r, i) => findCardHTML(r, 'top', i, i + 1)).join('')}</div>`
      : st.error ? '' : '<p class="muted">Nothing found for that year.</p>'}`;
  if (st.results === null && !st.loading) findTopLoad();
}

async function findSearchLoad(more = false, quiet = false) {
  const st = S.find.search;
  const ticket = (st.ticket = (st.ticket || 0) + 1);
  st.error = '';
  if (!more) { st.page = 1; if (!quiet) { st.results = null; st.notes = []; } }
  st.loading = true;
  if (findShowing('search') && !quiet) drawFind('search');
  const q = new URLSearchParams({ types: st.types.join(','), q: st.q, genres: st.genres.join(','), year: st.year, sort: st.sort, format: st.format, page: st.page });
  try {
    const r = await api('GET', `/api/find/search?${q}`);
    if (ticket !== st.ticket) return;
    st.results = more ? [...(st.results || []), ...r.results] : r.results;
    st.more = r.more;
    st.notes = r.notes || [];
    // While MyAnimeList's anime are still being collected, look again in a while
    // (only if you haven't moved on or loaded more).
    if (r.building && !more) {
      setTimeout(() => { if (st.ticket === ticket && st.page === 1 && findShowing('search')) findSearchLoad(false, true); }, 15000);
    }
  } catch (e) {
    if (ticket !== st.ticket) return;
    st.error = e.message;
    if (more) st.page -= 1; else st.results = [];
  }
  st.loading = false;
  if (findShowing('search')) drawFind('search');
}

async function findSearchMeta() {
  const st = S.find.search;
  try { st.meta = await api('GET', '/api/find/genres'); } catch (e) { st.metaError = e.message; }
}

// The genres to choose from: one type's own, or those for several types at once.
function searchGenreList() {
  const st = S.find.search;
  if (!st.meta) return [];
  if (st.types.length === 1) return st.meta[st.types[0]];
  const kinds = st.types.length ? st.types : ['tv', 'anime', 'movie'];
  return st.meta.all.filter((g) => g.types.some((t) => kinds.includes(t)));
}

const genreName = (key) => {
  const meta = S.find.search.meta;
  if (!meta) return key;
  for (const list of [meta.all, meta.movie, meta.tv, meta.anime]) {
    const g = list.find((x) => x.key === key);
    if (g) return g.name;
  }
  return key;
};

function genreBarHTML() {
  const st = S.find.search;
  return `<div class="genre-bar">
      <button class="btn btn-sm ${st.panel ? 'btn-white' : 'btn-ghost'}" data-f="genre-panel">Genres${st.genres.length ? ` (${st.genres.length})` : ''} <span class="caret">${st.panel ? '▴' : '▾'}</span></button>
      ${st.genres.map((k) => `<span class="chip on">${esc(genreName(k))}<button data-f="genre-off" data-key="${esc(k)}" aria-label="Remove">×</button></span>`).join('')}
      ${st.genres.length ? '<button class="linkish" data-f="genre-clear">Clear</button>' : '<span class="muted small">any genre</span>'}
    </div>`;
}

function drawFindSearch(body) {
  const st = S.find.search;
  if (!st.meta && !st.metaError) {
    body.innerHTML = '<div class="spinner"></div>';
    findSearchMeta().then(() => {
      if (st.results === null && !st.loading) findSearchLoad();     // start with what's popular
      else if (findShowing('search')) drawFind('search');
    });
    return;
  }
  const years = Array.from({ length: THIS_YEAR + 2 - 1900 }, (_, i) => THIS_YEAR + 1 - i);
  const all = !st.types.length;
  const sorts = (st.meta?.sorts || [['popular', 'Most popular']]).filter(([k]) => k !== 'grossing' || all || st.types.includes('movie'));
  const showFormat = all || st.types.includes('anime');
  const list = searchGenreList();
  const groups = [];
  for (const g of list) {
    let grp = groups.find((x) => x.name === g.group);
    if (!grp) groups.push((grp = { name: g.group, items: [] }));
    grp.items.push(g);
  }
  const typeBtns = Object.entries(KIND_LABEL).map(([k, l]) => `<button type="button" class="${st.types.includes(k) ? 'on' : ''}" data-type="${k}">${l}</button>`).join('');
  body.innerHTML = `<form class="find-controls" data-f="search-form">
      <div class="seg multi" title="Choose one or more. None chosen searches everything.">${typeBtns}</div>
      <span class="muted small">${all ? 'All types' : ''}</span>
      <input class="input find-q" name="q" value="${esc(st.q)}" placeholder="Keywords (optional)" autocomplete="off">
      <select class="select" name="year"><option value="">Any year</option>${years.map((y) => `<option ${String(y) === String(st.year) ? 'selected' : ''}>${y}</option>`).join('')}</select>
      ${showFormat ? `<select class="select" name="format" title="Anime format">${(st.meta?.formats || []).map(([k, l]) => `<option value="${k}" ${k === st.format ? 'selected' : ''}>${k ? `Anime: ${l}` : 'Any anime format'}</option>`).join('')}</select>` : ''}
      <select class="select" name="sort">${sorts.map(([k, l]) => `<option value="${k}" ${k === st.sort ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <button class="btn btn-red" type="submit">Search</button>
    </form>
    ${genreBarHTML()}
    ${st.panel ? `<div class="genre-panel">
      <input class="input genre-filter" placeholder="Find a genre…" autocomplete="off">
      ${st.metaError ? `<div class="warn">${esc(st.metaError)}</div>` : ''}
      ${groups.map((grp) => `<div class="genre-group"><h5>${esc(grp.name)}</h5><div class="genre-chips">${grp.items.map((g) => `<button type="button" class="genre-chip ${st.genres.includes(g.key) ? 'on' : ''}" data-key="${esc(g.key)}" data-name="${esc(g.name.toLowerCase())}"
        title="${[g.types ? `For ${g.types.map((t) => KIND_LABEL[t]).join(', ')}` : '', g.tag ? 'a TMDB tag' : g.tagged?.length ? 'TV shows by TMDB tag' : ''].filter(Boolean).join(' - ')}">${esc(g.name)}${g.tag ? '<i class="tag-dot">•</i>' : ''}</button>`).join('')}</div></div>`).join('')}
      <p class="muted small">Pick as many as you like: titles must have all of them. Then press Search.
        ${list.some((g) => g.tag) ? 'Genres marked • are TMDB tags: added by its users, so popular titles have them and obscure ones less often.' : ''}</p></div>` : ''}
    ${st.error ? `<div class="warn">${esc(st.error)}</div>` : ''}
    ${st.notes.length ? `<div class="find-notes">${st.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
    ${st.results === null ? `<div class="find-grid">${'<div class="find-card skeleton"><div class="find-poster sk-poster"></div><div class="sk-lines"><i></i><i></i></div></div>'.repeat(12)}</div>`
    : st.results.length ? `<div class="find-grid">${st.results.map((r, i) => findCardHTML(r, 'search', i)).join('')}</div>
      <p class="muted small center">${st.results.length} shown</p>
      ${st.more ? `<div class="center"><button class="btn btn-ghost" data-f="more" ${st.loading ? 'disabled' : ''}>${st.loading ? 'Loading…' : 'Show 50 more'}</button></div>` : ''}`
      : st.error ? '' : '<p class="muted">Nothing found - try fewer filters, other keywords or another year.</p>'}`;
}

const MOOD_KINDS = [['movie', 'Films'], ['tv', 'TV shows'], ['anime', 'Anime'], ['any', 'Anything']];

function drawFindMood(body) {
  const st = S.find.mood;
  const hasAi = (S.status.ai || []).length;
  const j = st.job;
  const picked = !!st.kind;
  const moodGroup = (title, rows, list, extra = '') => (rows?.length ? `<h3>${title}${extra}</h3>
    <div class="find-grid">${rows.map((x, i) => findCardHTML(list === 'mood-list' ? { ...x, in_list: x.id } : x, list, i)).join('')}</div>` : '');
  body.innerHTML = `<div class="mood">
    <div class="mood-step"><div class="mood-ask">What do you want to watch?</div>
      <div class="seg mood-kinds">${MOOD_KINDS.map(([v, l]) => `<button type="button" data-f="mood-kind" data-v="${v}" class="${st.kind === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <form class="mood-form ${picked ? '' : 'waiting'}" data-f="mood-form">
      <input class="input" name="text" autocomplete="off" spellcheck="false" value="${esc(st.typed ?? st.text ?? '')}"
        placeholder="${picked ? 'A title, a word or a sentence - e.g. Interstellar, cozy, a heist with a twist' : 'Pick films, TV shows or anime first'}" ${picked ? '' : 'disabled'}>
      <button class="btn btn-red" type="submit" ${picked && !st.busy ? '' : 'disabled'}>Find</button></form>
    ${hasAi ? '' : '<p class="muted small">Without an AI helper you get titles like the one you type. Add a free key in Settings for picks that follow any words. <button class="btn btn-sm btn-ghost" data-f="settings">Open Settings</button></p>'}
    ${st.busy && j ? `<div class="mood-progress"><div class="pd-bar big"><i id="mood-bar" style="width:${j.pct || 3}%"></i></div>
      <div class="mood-line"><span class="small muted" id="mood-stage"><span class="spin-dot"></span> ${esc(j.stage || 'Working…')}</span>
      <button class="btn btn-ghost btn-sm" data-f="mood-cancel">Cancel</button></div></div>` : ''}
    ${st.error || j?.error ? `<div class="warn">${esc(st.error || j.error)}</div>` : ''}
    ${j ? `<div class="mood-result">
      ${j.understood ? `<p class="mood-intro">Took it as <b>${esc(j.understood)}</b>${j.intro ? ` - ${esc(j.intro)}` : ''}${j.by ? ` <span class="muted small">(${esc(j.by)})</span>` : ''}</p>`
        : j.intro ? `<p class="mood-intro">${esc(j.intro)} <span class="muted small">- ${esc(j.by || 'AI')}</span></p>` : ''}
      ${moodGroup(j.seed ? `Like ${esc(j.seed.title)}` : 'Like it', j.like, 'mood-like')}
      ${moodGroup('Picked for you', j.picks, 'mood-picks', j.by ? ` <span class="muted small">by ${esc(j.by)}</span>` : '')}
      ${moodGroup('From your list', j.from_list, 'mood-list')}
      ${j.note ? `<p class="muted small">${esc(j.note)}</p>` : ''}
      ${j.done && !st.busy ? '<div class="center"><button class="btn btn-ghost" data-f="mood-again">Start over</button></div>' : ''}</div>` : ''}</div>`;
  if (picked && !st.busy && !j) setTimeout(() => $('.mood-form input')?.focus(), 30);
}

const moodSig = (j) => JSON.stringify([j.like.length, j.picks.length, j.from_list.length, j.understood, j.intro, j.error, j.done, j.note]);

async function moodSend(text) {
  const st = S.find.mood;
  st.text = text;
  st.typed = undefined;
  st.busy = true; st.error = ''; st.job = null;
  drawFind('mood');
  let j;
  try { j = await api('POST', '/api/find/mood', { text, kind: st.kind === 'any' ? '' : st.kind }); }
  catch (e) { st.error = e.message; st.busy = false; if (findShowing('mood')) drawFind('mood'); return; }
  st.job = j;
  if (findShowing('mood')) drawFind('mood');
  let sig = moodSig(j);
  while (st.busy && st.job?.id === j.id && !j.done) {
    await new Promise((r) => setTimeout(r, 500));
    if (!st.busy || st.job?.id !== j.id) return;
    try { j = await api('GET', `/api/find/mood/${j.id}`); } catch (e) { st.error = e.message; break; }
    st.job = j;
    if (!findShowing('mood')) continue;
    if (moodSig(j) !== sig) { sig = moodSig(j); drawFind('mood'); }
    else {
      const bar = $('#mood-bar');
      if (bar) bar.style.width = `${j.pct}%`;
      const stage = $('#mood-stage');
      if (stage && !stage.textContent.endsWith(j.stage)) stage.innerHTML = `<span class="spin-dot"></span> ${esc(j.stage)}`;
    }
  }
  if (st.job?.id === j.id) { st.busy = false; if (findShowing('mood')) drawFind('mood'); }
}

async function findOverview(r, wrap) {
  try {
    const { overview } = await api('GET', `/api/find/about?source=${r.source}&id=${encodeURIComponent(r.source_id)}`);
    r.overview = overview || '';
  } catch { r.overview = r.overview || ''; }
  const p = wrap.querySelector('.find-overview');
  if (p) p.textContent = r.overview || 'No summary available.';
}

function findPreview(r) {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="find-preview">
    ${r.poster ? `<img src="${esc(r.poster)}" alt="">` : ''}
    <div class="modal-pad"><h2>${esc(r.title)}</h2>
      <p class="muted">${[r.year, findKind(r), r.rating ? `★ ${fmtRating(r.rating)}` : ''].filter(Boolean).map(esc).join(' · ')}</p>
      ${r.original_title ? `<p class="muted small">${esc(r.original_title)}</p>` : ''}
      ${r.why ? `<p class="find-why">${esc(r.why)}</p>` : ''}
      <p class="find-overview">${r.overview ? esc(r.overview) : '<span class="spin-dot"></span> Loading the summary…'}</p>
      <div class="btns">${r.in_list ? `<button class="btn btn-white" data-p="open">Open in your list</button>` : '<button class="btn btn-red" data-p="add">+ Add to my list</button>'}</div></div></div>`, 'find-modal');
  if (!r.overview) findOverview(r, wrap);
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-p]')?.dataset.p;
    if (a === 'open') { closeModal(wrap); openTitle(r.in_list || r.id); }
    if (a === 'add') {
      e.target.disabled = true;
      try { await findAdd(r); closeModal(wrap); } catch (err) { fail(err); e.target.disabled = false; }
    }
  });
}

async function findAdd(r) {
  const added = await api('POST', '/api/items', { type: resultType(r), source: r.source, source_id: r.source_id, hint: r });
  upsert(added);
  r.in_list = added.id;
  toast(`Added ${added.title} to ${TYPE_PLURAL[added.type]}`);
  refreshFindCards();
  render();
}

$('#view').addEventListener('click', async (e) => {
  if (route().name !== 'find') return;
  const nowKind = e.target.closest('[data-now]')?.dataset.now;
  if (nowKind) { Object.assign(S.find.top, { type: nowKind, year: THIS_YEAR, order: 'popular' }); findTopLoad(); return; }
  const segBtn = e.target.closest('[data-seg] button');
  if (segBtn) {
    const which = segBtn.closest('[data-seg]').dataset.seg;
    const v = segBtn.dataset.v;
    if (which === 'top-type') { S.find.top.type = v; findTopLoad(); }
    if (which === 'top-order') { S.find.top.order = v; findTopLoad(); }
    return;
  }
  const st = S.find.search;
  const typeBtn = e.target.closest('.seg.multi [data-type]');
  if (typeBtn) {
    const k = typeBtn.dataset.type;
    st.types = st.types.includes(k) ? st.types.filter((x) => x !== k) : [...st.types, k];
    // Genres from another type's list don't carry over.
    const still = new Set(searchGenreList().map((g) => g.key));
    st.genres = st.genres.filter((g) => still.has(g));
    if (st.sort === 'grossing' && st.types.length && !st.types.includes('movie')) st.sort = 'popular';
    drawFind('search');
    return;
  }
  const chip = e.target.closest('.genre-chip');
  if (chip) {
    const k = chip.dataset.key;
    st.genres = st.genres.includes(k) ? st.genres.filter((x) => x !== k) : [...st.genres, k];
    chip.classList.toggle('on', st.genres.includes(k));
    $('.genre-bar').outerHTML = genreBarHTML();
    return;
  }
  const f = e.target.closest('[data-f]')?.dataset.f;
  const card = e.target.closest('.find-card');
  if (f === 'more') { st.page += 1; findSearchLoad(true); return; }
  if (f === 'genre-panel') { st.panel = !st.panel; drawFind('search'); if (st.panel) $('.genre-filter')?.focus(); return; }
  if (f === 'genre-off') {
    const k = e.target.closest('[data-key]').dataset.key;
    st.genres = st.genres.filter((x) => x !== k);
    $$('.genre-chip').forEach((c) => { if (c.dataset.key === k) c.classList.remove('on'); });
    $('.genre-bar').outerHTML = genreBarHTML();
    return;
  }
  if (f === 'genre-clear') { st.genres = []; $$('.genre-chip.on').forEach((c) => c.classList.remove('on')); $('.genre-bar').outerHTML = genreBarHTML(); return; }
  if (f === 'settings') { openSettings(); return; }
  if (f === 'mood-again') { S.find.mood = { kind: S.find.mood.kind, job: null, error: '', busy: false, text: '' }; drawFind('mood'); return; }
  if (f === 'mood-kind') {
    const m = S.find.mood;
    if (m.busy) return;
    m.kind = e.target.closest('[data-v]').dataset.v;
    drawFind('mood');
    if (m.text && m.job) moodSend(m.text);          // same words, another kind: look again
    return;
  }
  if (f === 'mood-cancel') {
    const m = S.find.mood;
    if (m.job) api('POST', `/api/find/mood/${m.job.id}/cancel`).catch(() => {});
    m.busy = false;
    if (m.job) m.job.done = true;
    drawFind('mood');
    toast('Stopped');
    return;
  }
  if (card && !card.classList.contains('skeleton')) {
    const r = findList(card.dataset.list)[Number(card.dataset.i)];
    if (!r) return;
    if (f === 'add') {
      const btn = e.target.closest('button');
      btn.disabled = true;
      try { await findAdd(r); } catch (err) { fail(err); btn.disabled = false; }
    } else if (f === 'open') openTitle(r.in_list || r.id);
    else findPreview(r);
  }
});
$('#view').addEventListener('change', (e) => {
  if (e.target.dataset.f === 'top-year') { S.find.top.year = Number(e.target.value); findTopLoad(); }
  const form = e.target.closest('[data-f="search-form"]');
  if (form && e.target.name && e.target.name !== 'q') {
    S.find.search[e.target.name] = e.target.value;
    if (e.target.name === 'sort' || e.target.name === 'year' || e.target.name === 'format') findSearchLoad();
  }
});
$('#view').addEventListener('input', (e) => {
  if (e.target.name === 'q' && e.target.closest('[data-f="search-form"]')) S.find.search.q = e.target.value;
  if (e.target.name === 'text' && e.target.closest('[data-f="mood-form"]')) S.find.mood.typed = e.target.value;
  if (e.target.classList.contains('genre-filter')) filterGenres(e.target.value);
});

function filterGenres(text) {
  const want = text.trim().toLowerCase();
  $$('.genre-chip').forEach((c) => c.classList.toggle('hidden', !!want && !c.dataset.name.includes(want)));
  $$('.genre-group').forEach((g) => g.classList.toggle('hidden', !g.querySelector('.genre-chip:not(.hidden)')));
}
$('#view').addEventListener('submit', (e) => {
  const form = e.target.closest('[data-f]');
  if (!form) return;
  e.preventDefault();
  const data = new FormData(form);
  if (form.dataset.f === 'search-form') {
    Object.assign(S.find.search, { q: String(data.get('q') || ''), year: data.get('year') || '', sort: data.get('sort') || 'popular', format: data.get('format') || '', panel: false });
    findSearchLoad();
  } else if (form.dataset.f === 'mood-form') {
    const text = String(data.get('text') || '').trim();
    if (text && S.find.mood.kind && !S.find.mood.busy) moodSend(text);
  }
});
$('#view').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && e.target.closest('.mood-form textarea')) {
    e.preventDefault();
    e.target.closest('form').requestSubmit();
  }
  if (e.key === 'Escape' && S.find.mood.busy && route().name === 'find') $('[data-f="mood-cancel"]')?.click();
});

/* ======================================================== Surprise me */

function openSurprise() {
  let f = {};
  try { f = JSON.parse(localStorage.getItem('surprise') || '{}'); } catch { f = {}; }
  const kinds = Array.isArray(f.kinds) && f.kinds.length ? f.kinds : ['anime', 'tv', 'movie'];
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad surprise">
    <h2>🎲 Surprise me</h2>
    <div class="surprise-filters">
      ${segmented('sp-from', [['list', 'My list'], ['all', 'All']], f.from || 'list')}
      <div class="seg sp-kinds">${[['anime', 'Anime'], ['tv', 'TV shows'], ['movie', 'Movies']].map(([k, l]) => `<button type="button" class="${kinds.includes(k) ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}</div>
    </div>
    <div class="surprise-stage" id="sp-stage"></div>
    <div class="btns center-btns"><button class="btn btn-red" data-sp="roll">🎲 Pick something</button></div></div>`, 'surprise-modal');
  const read = () => {
    f = { from: $('[data-seg="sp-from"] .on', wrap)?.dataset.v || 'list', kinds: $$('.sp-kinds .on', wrap).map((b) => b.dataset.kind) };
    if (!f.kinds.length) f.kinds = ['anime', 'tv', 'movie'];
    try { localStorage.setItem('surprise', JSON.stringify(f)); } catch { /* fine */ }
    return f;
  };
  const show = (pool, pick, found) => {
    const stage = $('#sp-stage', wrap);
    // A quick shuffle through the posters before it lands.
    const reel = Array.from({ length: Math.min(10, pool.length * 2) }, () => pool[Math.floor(Math.random() * pool.length)]);
    let n = 0;
    clearInterval(wrap.reel);
    wrap.reel = setInterval(() => {
      const x = n < reel.length ? reel[n] : pick;
      stage.innerHTML = surpriseCard(x, n >= reel.length, found);
      if (n++ >= reel.length) clearInterval(wrap.reel);
    }, 70);
  };
  const roll = async () => {
    const mine = (wrap.rolls = (wrap.rolls || 0) + 1);       // (a slower roll before this one doesn't show over it)
    const want = read();
    const stage = $('#sp-stage', wrap);
    if (want.from === 'list') {
      const pool = listed().filter((i) => want.kinds.includes(i.type));
      if (!pool.length) { stage.innerHTML = '<p class="muted center">Nothing of that kind in your list yet.</p>'; return; }
      show(pool, pool[Math.floor(Math.random() * pool.length)], false);
      return;
    }
    // Everything: a popular title of one of the last few years (the more recent, the likelier).
    const kind = want.kinds[Math.floor(Math.random() * want.kinds.length)];
    const year = new Date().getFullYear() - Math.floor(Math.random() ** 1.6 * 6);
    stage.innerHTML = '<div class="center"><div class="spinner"></div></div>';
    let rows = [];
    try { rows = (await api('GET', `/api/find/top?type=${kind}&year=${year}&order=popular`)).results || []; } catch (e) {
      if (wrap.rolls === mine) stage.innerHTML = `<p class="muted center">${esc(e.message)}</p>`;
      return;
    }
    if (!wrap.isConnected || wrap.rolls !== mine) return;
    rows = rows.slice(0, 40).map((r, i) => ({ ...r, type: resultType(r), _i: i }));
    if (!rows.length) { stage.innerHTML = '<p class="muted center">Nothing found - try again.</p>'; return; }
    wrap.found = rows;
    show(rows, rows[Math.floor(Math.random() * rows.length)], true);
  };
  wrap.addEventListener('click', async (e) => {
    const segBtn = e.target.closest('[data-seg] button');
    const kindBtn = e.target.closest('[data-kind]');
    if (segBtn) { $$('button', segBtn.parentElement).forEach((b) => b.classList.toggle('on', b === segBtn)); roll(); return; }
    if (kindBtn) { kindBtn.classList.toggle('on'); roll(); return; }
    const a = e.target.closest('[data-sp]')?.dataset.sp;
    const card = e.target.closest('[data-id]');
    if (a === 'roll') roll();
    else if (a === 'watch') { closeModal(wrap); openWatch(findItem(card.dataset.id)); }
    else if (a === 'info') { closeModal(wrap); openTitle(card.dataset.id); }
    else if (a === 'add' || a === 'add-watch') {
      const r = (wrap.found || [])[Number(card.dataset.found)];
      if (!r) return;
      try {
        const added = r.in_list ? findItem(r.in_list) : await api('POST', '/api/items', { type: r.type, source: r.source, source_id: r.source_id, hint: r });
        if (!r.in_list) { upsert(added); render(); toast(`Added ${r.title}`); }
        closeModal(wrap);
        if (a === 'add-watch') openWatch(findItem(added.id)); else openTitle(added.id);
      } catch (err) { fail(err); }
    }
  });
  wrap.onClose = () => clearInterval(wrap.reel);
  roll();
}

function surpriseCard(item, landed, found = false) {
  const series = found ? item.type !== 'movie' : isSeries(item);
  const meta = [{ tv: 'TV show', anime: 'Anime', movie: 'Movie' }[item.type], item.year, item.rating ? `★ ${fmtRating(item.rating)}` : '',
    found ? '' : series ? (item.last_played ? `up to ${epLabel(item.progress)}` : 'not started') : (item.runtime ? fmtRuntime(item.runtime) : '')].filter(Boolean);
  const at = found ? `data-id="found" data-found="${item._i}"` : `data-id="${esc(item.id)}"`;
  return `<div class="surprise-card ${landed ? 'landed' : ''}" ${at}>
    <div class="surprise-poster"><span class="surprise-dice">🎬</span>${item.poster ? `<img src="${esc(item.poster)}" alt="">` : ''}</div>
    <div class="surprise-info"><h3>${esc(item.title)}</h3><p class="muted small">${meta.map(esc).join(' · ')}</p>
      ${landed ? `<p class="surprise-overview">${esc(item.overview || '')}</p>
      <div class="btns">${found
    ? `<button class="btn btn-white" data-sp="add-watch">${ICON.play} ${item.in_list ? 'Watch now' : 'Add & watch'}</button>
       <button class="btn btn-ghost" data-sp="add">${item.in_list ? 'More info' : '+ Add to my list'}</button>`
    : `<button class="btn btn-white" data-sp="watch">${ICON.play} Watch now</button>
       <button class="btn btn-ghost" data-sp="info">More info</button>`}
        <button class="btn btn-ghost" data-sp="roll">Pick another</button></div>` : ''}</div></div>`;
}

/* ======================================================== MyAnimeList import */

const MAL_STATUS = { watching: 'Watching', plan_to_watch: 'Plan to watch', on_hold: 'On hold', completed: 'Completed', dropped: 'Dropped' };

function openImportMal() {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Import your MyAnimeList list</h2>
    <p class="sub">Anime from your list are added with their info, and "episodes watched" sets where you're up to.</p>
    ${S.status.mal ? '' : '<div class="warn">Add your MyAnimeList Client ID in Settings first.</div>'}
    <label class="field"><span>Your MyAnimeList user name</span>
      <div class="input-row"><input class="input" id="mal-user" placeholder="e.g. Ali_123" autocomplete="off">
      <button class="btn btn-white btn-sm" data-i="look">Look up</button></div>
      <small>Your list has to be public. Otherwise, export it at myanimelist.net → Profile → Export
        and <button class="linkish" data-i="file">choose the exported file</button> instead.</small></label>
    <div id="import-out"></div></div>`, 'import-modal');
  let source = null;
  const out = $('#import-out', wrap);
  const preview = async (src) => {
    out.innerHTML = '<div class="skeleton"><div class="sk-lines"><i></i><i></i></div></div>';
    try {
      const r = await api('POST', '/api/import/mal', { ...src, preview: true });
      source = src;
      out.innerHTML = `<p><b>${r.total} anime</b> on that list. Bring in:</p>
        ${Object.entries(MAL_STATUS).map(([k, label]) => `<label class="check-row"><input type="checkbox" name="${k}" ${['watching', 'plan_to_watch', 'on_hold'].includes(k) && r.counts[k] ? 'checked' : ''} ${r.counts[k] ? '' : 'disabled'}>
          ${label} <span class="muted">(${r.counts[k]})</span></label>`).join('')}
        <p class="muted small">Ones already in your list keep their place (and move forward if MyAnimeList says you're further).</p>
        <div class="btns"><button class="btn btn-red" data-i="go">Import</button></div>`;
    } catch (e) { out.innerHTML = `<div class="warn">${esc(e.message)}</div>`; }
  };
  const follow = async () => {
    for (;;) {
      const st = await again(() => api('GET', '/api/import/status'));
      const pct = st.total ? (st.done / st.total) * 100 : 100;
      out.innerHTML = `<div class="import-progress"><div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
        <p>${st.running ? `Adding ${esc(st.current)}… (${st.done} of ${st.total})` : `<b>Done:</b> ${st.added} added${st.already ? `, ${st.already} were already in your list` : ''}.`}</p>
        ${st.failed.length ? `<details><summary class="bad small">${st.failed.length} couldn't be added</summary><div class="small muted">${st.failed.map(esc).join('<br>')}</div></details>` : ''}</div>`;
      if (!st.running) { await reload(); return; }
      if (st.done % 5 === 0) reload().catch(() => {});
      await new Promise((r) => setTimeout(r, 900));
      if (!wrap.isConnected) return;
    }
  };
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-i]')?.dataset.i;
    if (!a) return;
    e.preventDefault();
    if (a === 'look') {
      const user = $('#mal-user', wrap).value.trim();
      if (!user) { toast('Type your user name first', 'error'); return; }
      preview({ user });
    } else if (a === 'file') {
      try {
        const { path } = await browse({ kind: 'file', types: 'list', title: 'Choose your MyAnimeList export' });
        if (path) preview({ file: path });
      } catch (err) { fail(err); }
    } else if (a === 'go') {
      const statuses = $$('input[type=checkbox]:checked', out).map((c) => c.name);
      if (!statuses.length) { toast('Tick at least one', 'error'); return; }
      try {
        await api('POST', '/api/import/mal', { ...source, statuses });
        await follow();
      } catch (err) { fail(err); }
    }
  });
  $('#mal-user', wrap).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-i="look"]', wrap).click(); });
}

/* ======================================================== watch together */

// A watch party lives in its own dock (or its own window), not in a player:
// whatever the host plays, on any title, everyone follows; closing a player
// doesn't end it, a guest leaving doesn't either; the host ending it does.
const PARTY_NOTE = '<p class="muted small">Each of you plays your own copy in the built-in player: your own download, or the host\'s torrent streamed (made ready first, with its progress shown to everyone). Pausing, playing or skipping on either side does the same for all of you, and whatever the host plays next - another episode or another title - everyone moves to it.</p>';
const PARTY_STATE = {
  watching: ['ok', 'Watching'], finding: ['busy', 'On the way'], preparing: ['busy', 'On the way'],
  'needs-file': ['bad', 'Needs the file'], idle: ['', 'Here'],
};
const party = { st: null, timer: null, open: true, endedShown: '', onTop: true };

function partyPersonHTML(p, st) {
  const [cls, word] = PARTY_STATE[p.state] || PARTY_STATE.idle;
  const busy = p.state === 'preparing' || p.state === 'finding';
  const pct = p.progress != null ? Math.floor(p.progress * 100) : null;
  const eta = p.eta != null ? ` · ~${p.eta < 60 ? `${p.eta} s` : `${Math.ceil(p.eta / 60)} min`}` : '';
  return `<div class="pd-person ${p.me ? 'me' : ''}">
    <span class="pd-avatar">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : esc((p.name || '?').slice(0, 1).toUpperCase())}</span>
    <div class="pd-who"><b>${esc(p.name)}</b>${p.leader ? '<span class="pd-tag">host</span>' : ''}${p.me ? '<span class="pd-tag you">you</span>' : ''}
      <div class="pd-state ${cls}">${busy ? '<span class="spin-dot"></span> ' : ''}${word}${busy && pct != null ? ` · ${pct}%${eta}` : ''}${p.state === 'watching' && p.label && !p.leader ? '' : p.label && p.state !== 'idle' && !p.leader ? ` · ${esc(p.label)}` : ''}</div>
      ${busy ? `<div class="pd-bar"><i style="width:${pct || 0}%"></i></div>` : ''}</div>
    ${st.role === 'host' && !p.me ? `<button class="btn btn-ghost btn-sm pd-make-host" data-pd="make-host" data-name="${esc(p.name)}" title="${st.via && st.via !== 'syncplay' ? 'They lead from now on - but this party runs through your app, so it ends if you leave' : 'They lead from now on - the party carries on even if you leave'}">Make host</button>` : ''}</div>`;
}

function drawPartyDock() {
  let dock = $('#party-dock');
  const st = party.st;
  const solo = document.body.classList.contains('party-window');
  if (!st || (!st.active && !st.ended)) { dock?.remove(); return; }
  if (!dock) {
    dock = document.createElement('aside');
    dock.id = 'party-dock';
    document.body.append(dock);
    dock.addEventListener('click', partyDockClick);
  }
  dock.classList.toggle('collapsed', !party.open && !solo);
  if (!st.active) {
    setHTML(dock, `<div class="pd-head"><span class="pd-title">Watch party</span><button class="pd-icon" data-pd="close" title="Close">×</button></div>
      <div class="pd-body"><div class="warn small">The watch party ended: ${esc(st.ended)}.</div></div>`);
    return;
  }
  const host = st.role === 'host';
  const mine = st.mine || {};
  const myBusy = !host && (mine.status === 'preparing' || mine.status === 'finding');
  const others = st.people.filter((p) => !p.me);
  setHTML(dock, `<div class="pd-head" data-pd="toggle">
      <span class="live-dot"></span><span class="pd-title">${host ? 'Your watch party' : `${esc(st.leader || 'The host')}'s watch party`}</span>
      <span class="pd-count">${st.people.length}</span>
      ${S.status.windows && !solo ? `<button class="pd-icon" data-pd="popout" title="Open in its own window, above the player">⧉</button>` : ''}
      ${solo ? `<button class="pd-icon ${party.onTop ? 'on' : ''}" data-pd="pin" title="${party.onTop ? 'Kept above every window (the player too) - click to let it go behind' : 'Keep this window above every window, the player too'}">📌</button>` : ''}
      ${solo ? '' : `<button class="pd-icon" data-pd="toggle" title="${party.open ? 'Minimise' : 'Open'}">${party.open ? '–' : '+'}</button>`}</div>
    <div class="pd-body">
      <div class="pd-now">${st.host_playing ? `${host ? 'You\'re playing' : `${esc(st.leader)} is playing`} <b>${esc(st.host_playing)}</b>`
    : host ? 'Play anything - an episode or a film from any title - and everyone follows.' : `Waiting for ${esc(st.leader || 'the host')} to play something…`}</div>
      ${myBusy ? `<div class="pd-mine"><div class="small"><span class="spin-dot"></span> Getting <b>${esc(mine.label || 'it')}</b> ready${mine.progress != null ? ` · ${Math.floor(mine.progress * 100)}%` : ''}${mine.eta != null ? ` · about ${mine.eta < 60 ? `${mine.eta} s` : `${Math.ceil(mine.eta / 60)} min`} left` : ''}</div>
          <div class="pd-bar big"><i style="width:${Math.floor((mine.progress || 0) * 100)}%"></i></div>
          <div class="muted small">Your player opens at the same moment as theirs once it's ready.</div></div>` : ''}
      ${!host && mine.status === 'needs-file' ? `<div class="pd-mine warn small">You don't have <b>${esc(st.missing || mine.label || 'what they\'re playing')}</b>.
          <div class="btns"><button class="btn btn-white btn-sm" data-pd="choose">Choose the file…</button></div></div>` : ''}
      ${!host && st.host_playing && !st.player_open && !myBusy && mine.status !== 'needs-file' ? `<div class="btns"><button class="btn btn-white btn-sm" data-pd="follow">${ICON.play} Watch along again</button></div>` : ''}
      <div class="pd-people">${st.people.map((p) => partyPersonHTML(p, st)).join('')}</div>
      ${host && !others.length ? '<div class="muted small">Waiting for someone to join…</div>' : ''}
      ${host && st.invite ? `<div class="pd-invite"><div class="small muted">Invite - they paste it into <b>Watch together</b> (${ICON.people} at the top):</div>
          <div class="party-code-row"><code class="party-code">${esc(st.invite)}</code><button class="btn btn-sm btn-white" data-pd="copy">Copy</button>${onPhone() ? '<button class="btn btn-sm btn-white" data-pd="share">Send…</button>' : ''}</div></div>` : ''}
      <div class="btns pd-actions"><button class="btn btn-sm btn-ghost danger" data-pd="leave">${host ? 'End the party for everyone' : 'Leave the party'}</button></div>
    </div>`);
}

// Redraw only when something changed: progress bars glide and nothing flickers.
function setHTML(el, html) {
  if (el._html === html) return false;
  el._html = html;
  el.innerHTML = html;
  return true;
}

async function partyDockClick(e) {
  const a = e.target.closest('[data-pd]')?.dataset.pd;
  if (!a) return;
  e.stopPropagation();
  try {
    if (a === 'toggle') { party.open = !party.open; drawPartyDock(); }
    else if (a === 'pin') {
      party.onTop = !party.onTop;
      await api('POST', '/api/window', { kind: 'party-on-top', on_top: party.onTop });
      drawPartyDock();
      toast(party.onTop ? 'Kept on top of every window' : 'It can go behind the player now (minimise it any time)');
    }
    else if (a === 'close') { party.st = null; party.endedShown = ''; drawPartyDock(); }
    else if (a === 'popout') {
      await api('POST', '/api/window', { kind: 'party' });
      party.open = false; drawPartyDock();
    } else if (a === 'make-host') {
      const name = e.target.closest('[data-name]').dataset.name;
      const own = party.st?.via && party.st.via !== 'syncplay';
      if (!(await confirmModal(`Make ${name} the host?`, `${name} chooses what plays from now on, and everyone follows them - you too.${own
        ? ' This party runs through your app (the backup way), so it ends if you leave it.' : ' The party carries on even if you leave.'}`, 'Make host'))) return;
      try { party.st = await api('POST', '/api/party/host', { name }); drawPartyDock(); toast(`${name} is the host now`); } catch (err) { fail(err); }
    } else if (a === 'copy') {
      const code = party.st.invite;
      copyText(code).then((ok) => toast(ok ? 'Invite copied - send it to them' : `Your invite: ${code}`));
    } else if (a === 'share') {
      phone()?.share(`Watch with me in Watch Anything - paste this into Watch together: ${party.st.invite}`);
    } else if (a === 'leave') {
      const host = party.st.role === 'host';
      if (host && !(await confirmModal('End the watch party?', 'It ends for everyone in it.', 'End it'))) return;
      await api('POST', '/api/party/leave');
      toast(host ? 'The watch party is over' : 'You left the watch party');
      if (document.body.classList.contains('party-window')) window.close();
      pollParty();
    } else if (a === 'choose') {
      const { path } = await browse({ kind: 'file', title: 'Choose the episode to watch' });
      if (path) { await api('POST', '/api/party/use-file', { path }); toast('Playing your copy'); }
    } else if (a === 'follow') {
      await api('POST', '/api/party/follow');
    }
  } catch (err) { fail(err); }
}

async function pollParty() {
  clearTimeout(party.timer);
  let st = null;
  try { st = await api('GET', '/api/party'); } catch { /* the app is busy: next time */ }
  if (st) {
    const was = party.st;
    if (st.active) party.st = st;
    else if (was?.active) { party.st = st; party.open = true; }   // just ended: say so
    else if (!was) party.st = null;
    if (S.status) S.status.party = !!st.active;
    renderNavButtons();
  }
  drawPartyDock();
  if (party.st?.active || document.body.classList.contains('party-window')) party.timer = setTimeout(pollParty, 1000);
}

async function openStartParty(item = null) {
  if (opening.has('party')) return;
  opening.add('party');
  try { await openStartPartyNow(item); } finally { opening.delete('party'); }
}

async function openStartPartyNow(item) {
  const inParty = party.st?.active;
  let options = '', avail = [], local = {};
  const series = item && isSeries(item);
  const current = item ? `${item.progress.season}:${item.progress.episode}` : '';
  if (item) {
    try { local = await api('GET', `/api/items/${item.id}/local`); } catch { /* the server says what's missing */ }
    const byEp = local.by_episode || {};
    avail = series ? Object.keys(byEp).sort((a, b) => {
      const [as, ae] = a.split(':').map(Number);
      const [bs, be] = b.split(':').map(Number);
      return as - bs || ae - be;
    }) : [];
    options = avail.map((k) => { const [s, n] = k.split(':').map(Number); return `<option value="${k}" ${k === current ? 'selected' : ''}>${esc(epLabel({ season: s, episode: n }))}</option>`; }).join('');
  }
  // Where the party plays it from: your downloads, a torrent (the magnet goes with the invite),
  // or your own video site (the site and the title there go with it).
  const byEp = local.by_episode || {};
  const hasKind = (stream) => (series ? Object.values(byEp) : [local.target].filter(Boolean)).some((v) => !!v.stream === stream);
  const sites = item ? videoSites(item) : [];
  // Downloaded only when the files are connected; magnet and online always (they need one attached / a site).
  const sources = !item ? [] : [
    ...(!simpleMode() && hasKind(false) ? [['file', 'Downloaded', true, 'Everyone needs the exact same file on their own computer.']] : []),
    ...(simpleMode() ? [] : [['torrent', 'Magnet', hasKind(true), "The magnet goes with the invite: whoever joins gets the same torrent ready by itself (it replaces a different one they have for this title; the same one is used as it is)."]]),
    ['online', 'Watch online', sites.length > 0, "Plays in the player only (not in a browser). The invite takes your site and the title there with it: whoever joins gets the same episodes found by themselves."]];
  let source = (sources.find(([, , ok]) => ok) || [''])[0];
  const srcPicker = sources.length ? `<div class="party-src"><span class="muted small">Play from</span>${sources.map(([k, l, ok]) => `<button type="button" class="chip-btn big ${k === source ? 'on' : ''}" data-src="${k}" ${ok ? '' : `disabled title="${k === 'torrent' ? 'Attach a magnet to this title first' : 'Add your own site in Settings first'}"`}>${l}</button>`).join('')}</div>
    <p class="muted small party-what-note" id="party-src-note"></p>` : '';
  const onlineFields = item ? `<div id="party-online" hidden>
      ${sites.length > 1 ? `<label class="field"><span>Site</span><select class="select" id="party-site">${sites.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>` : ''}
      ${series ? `<div class="row2"><label class="field"><span>Season</span><input class="input" type="number" min="1" id="party-se" value="${item.progress.season || 1}"></label>
        <label class="field"><span>Episode</span><input class="input" type="number" min="1" id="party-en" value="${item.progress.episode || 1}"></label></div>` : ''}
      </div>` : '';
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${ICON.people} ${item ? `Host a watch party: ${esc(item.title)}` : 'Join a watch party'}</h2>
    ${S.status.mpv || ownPlayer() ? '' : '<div class="warn">This needs the built-in player, which is missing.</div>'}
    ${srcPicker}
    ${item && series && avail.length ? `<label class="field" id="party-ep-field"><span>Episode</span><select class="select" id="party-ep">${options}</select></label>` : ''}
    ${onlineFields}
    <div class="party-choice">
      ${item ? `<div class="party-box">
        <button class="btn btn-red" data-p="start">${inParty && party.st.role === 'host' ? 'Play this in the party' : 'Start the watch party'}</button></div>` : ''}
      ${item ? '' : `<div class="party-box">
        <textarea class="input party-paste" rows="3" placeholder="Paste the invite (WA-…)"></textarea>
        <div id="party-peek"></div>
        <button class="btn btn-white" data-p="join" disabled>Join</button></div>`}
    </div>
    <div id="party-out"></div>${PARTY_NOTE}</div>`, 'party-modal');
  const out = $('#party-out', wrap);
  const showSource = () => {
    $$('[data-src]', wrap).forEach((b) => b.classList.toggle('on', b.dataset.src === source));
    if ($('#party-src-note', wrap)) $('#party-src-note', wrap).textContent = (sources.find(([k]) => k === source) || [])[3] || '';
    const online = source === 'online';
    if ($('#party-online', wrap)) $('#party-online', wrap).hidden = !online;
    if ($('#party-ep-field', wrap)) $('#party-ep-field', wrap).hidden = online;
    $$('#party-ep option', wrap).forEach((o) => { o.hidden = !!byEp[o.value] && !!byEp[o.value].stream !== (source === 'torrent'); });
    const sel = $('#party-ep', wrap);
    if (sel && sel.selectedOptions[0]?.hidden) sel.value = [...sel.options].find((o) => !o.hidden)?.value || sel.value;
  };
  $$('[data-src]', wrap).forEach((b) => b.addEventListener('click', () => { source = b.dataset.src; showSource(); }));
  showSource();
  $('[data-p="start"]', wrap)?.addEventListener('click', async (e) => {
    if (!item && party.st?.active) { party.open = true; drawPartyDock(); closeModal(wrap); return; }
    let key = $('#party-ep', wrap)?.value || current;
    if (source === 'online' && series) key = `${$('#party-se', wrap)?.value || 1}:${$('#party-en', wrap)?.value || 1}`;
    const [season, episode] = (key || '1:1').split(':').map(Number);
    const path = item && source !== 'online' ? (series ? local.by_episode?.[key]?.path : local.target?.path) : '';
    const site = $('#party-site', wrap)?.value || sites[0]?.id || '';
    e.target.disabled = true;
    e.target.textContent = source === 'online' ? `Finding it on ${(sites.find((x) => x.id === site) || {}).name || 'your site'}…` : 'Starting…';
    const how = wrap.partyHow || '';
    wrap.partyHow = '';
    try {
      const r = await api('POST', '/api/party/start', item ? { item_id: item.id, season, episode, path: path || '', source, site, how } : { how });
      out.innerHTML = r.note ? `<div class="${r.via === 'direct' && /only people on your network/.test(r.note) ? 'warn' : 'ok-box'}">${esc(r.note)}</div>` : '';
      if (r.need_file) out.innerHTML += `<div class="warn">${esc(r.message)}</div>`;
      party.open = true;
      await pollParty();
      // The invite, to send: it carries the file's name, the magnet or your site with it.
      out.innerHTML += `<div class="party-invite"><b>Send this invite</b>
        <textarea class="input" rows="3" readonly>${esc(r.code)}</textarea>
        <div class="btns"><button class="btn btn-white btn-sm" data-p="copy">Copy</button><button class="btn btn-ghost btn-sm" data-p="done">Done</button></div></div>`;
      $('[data-p="copy"]', out).addEventListener('click', async () => toast(await copyText(r.code) ? 'Invite copied' : `Your invite: ${r.code}`));
      $('[data-p="done"]', out).addEventListener('click', () => closeModal(wrap));
    } catch (err) {
      if (err.code === 'no_server') {
        // Syncplay's servers and the backup relay all down: the two other ways.
        out.innerHTML = `<div class="warn">${esc(err.message)}
          <p class="small">Two other ways to watch together:</p>
          <div class="btns"><button class="btn btn-white btn-sm" data-p="direct">Use my app as the server</button>
            <button class="btn btn-ghost btn-sm" data-p="own-server">Use my own Syncplay server…</button></div></div>`;
        $('[data-p="direct"]', out).addEventListener('click', () => { wrap.partyHow = 'direct'; $('[data-p="start"]', wrap).click(); });
        $('[data-p="own-server"]', out).addEventListener('click', () => openOwnServerGuide());
        return;
      }
      const server = /watch-party server/.test(err.message || '');
      out.innerHTML = `<div class="warn">${esc(err.message)}
        ${server ? '<div class="btns"><button class="btn btn-white btn-sm" data-p="find-server">Find a working server</button></div>' : ''}</div>`;
      $('[data-p="find-server"]', out)?.addEventListener('click', async (ev) => {
        ev.target.disabled = true;
        ev.target.textContent = 'Looking…';
        try {
          const r = await api('POST', '/api/party-server/find', { save: true });
          S.settings && (S.settings.party_server = r.server);
          out.innerHTML = `<div class="ok-box">${esc(r.server)} works - it's in Settings now. Press <b>Start the watch party</b> again.</div>`;
        } catch (er) { ev.target.disabled = false; ev.target.textContent = 'Find a working server'; fail(er); }
      });
    } finally { if (e.target.isConnected) { e.target.disabled = false; e.target.textContent = 'Start the watch party'; } }
  });
  const box = $('.party-paste', wrap);
  if (!box) return;
  const join = $('[data-p="join"]', wrap);
  // (the invite looked at once typing stops - and only the latest answer counts, not one that
  // comes back late for half of it)
  let peekTimer = 0, peekSeq = 0;
  box.addEventListener('input', () => {
    const code = box.value.trim();
    join.disabled = true;
    $('#party-peek', wrap).innerHTML = '';
    clearTimeout(peekTimer);
    if (!code) return;
    const seq = ++peekSeq;
    peekTimer = setTimeout(async () => {
      try {
        const inv = await api('POST', '/api/party/peek', { code });
        if (seq !== peekSeq || !wrap.isConnected) return;
        $('#party-peek', wrap).innerHTML = `<div class="party-what">${inv.host ? `${esc(inv.host)}'s party` : 'A watch party'}${inv.title ? ` · started with ${esc(inv.title)}` : ''}</div>`;
        join.disabled = false;
      } catch (err) {
        if (seq !== peekSeq || !wrap.isConnected) return;
        $('#party-peek', wrap).innerHTML = `<p class="bad small">${esc(err.message)}</p>`;
      }
    }, 350);
  });
  join.addEventListener('click', async () => {
    join.disabled = true;
    join.textContent = 'Joining…';
    try {
      const r = await api('POST', '/api/party/join', { code: box.value.trim() });
      toast(`Joined ${r.leader || 'the'}'s watch party`);
      party.open = true;
      await pollParty();
      closeModal(wrap);
    } catch (err) {
      out.innerHTML = `<div class="warn">${esc(err.message)}
        <div class="btns"><button class="btn btn-ghost btn-sm" data-p="not-working">Not working?</button></div></div>`;
      $('[data-p="not-working"]', out).addEventListener('click', () => {
        const direct = /@\d+\.\d+\.\d+\.\d+:\d+/.test(box.value);
        $('[data-p="not-working"]', out).closest('.btns').outerHTML = `<div class="small party-help">
          ${direct ? `<p>This party runs on your host's own app, for people on the same Wi-Fi as them. Not at their home?
            Ask them to start the party again: when Syncplay or the backup relay works it goes there by itself, and then
            anyone can join.</p>`
    : `<p>Check you copied the whole invite, and that the host's party is still on (ask them to send the invite again).
            If it still doesn't work, the server it's on may be down for you: the host can start it again - the app picks a
            server that works (or the backup relay) by itself.</p>`}
          <div class="btns"><button class="btn btn-ghost btn-sm" data-p="retry">Try again</button>
            <button class="btn btn-ghost btn-sm" data-p="own-server">Set up our own Syncplay server…</button></div></div>`;
        $('[data-p="retry"]', out).addEventListener('click', () => join.click());
        $('[data-p="own-server"]', out).addEventListener('click', () => openOwnServerGuide());
      });
    } finally { if (join.isConnected) { join.disabled = false; join.textContent = 'Join'; } }
  });
}

// Your own Syncplay server (when the public ones and the backup relay are all down): how to
// set it up on the device you're on, and its address saved for watch parties.
function openOwnServerGuide() {
  const os = S.status.platform === 'android' ? 'android' : S.status.platform === 'darwin' ? 'mac' : 'windows';
  const port = '8999';
  const steps = {
    windows: `<ol>
      <li>Download <b>Syncplay for Windows</b> from <b>syncplay.pl</b> (Download) and install it.</li>
      <li>Start <b>Syncplay Server</b> (it comes with Syncplay - find it in the Start menu). Keep port <b>${port}</b> and start it.</li>
      <li>When Windows Firewall asks, allow it on <b>private networks</b> only.</li>
      <li>Put its address below: this PC's address on your Wi-Fi and the port, like <code>192.168.1.20:${port}</code>.
        It's for people on your network - for everyone else, start the party the usual way (through the relay).</li></ol>`,
    mac: `<ol>
      <li>Open <b>Terminal</b> (Applications → Utilities). If macOS offers to install developer tools, accept.</li>
      <li>Run these, one at a time:<pre>git clone https://github.com/Syncplay/syncplay.git
python3 -m pip install --user "twisted[tls]" certifi
python3 syncplay/syncplayServer.py --port ${port}</pre>Leave the Terminal window open while you watch.</li>
      <li>When macOS asks if Python may accept incoming connections, allow it.</li>
      <li>Put its address below: this Mac's address on your Wi-Fi and the port, like <code>192.168.1.20:${port}</code>.
        It's for people on your network - for everyone else, start the party the usual way (through the relay).</li></ol>`,
    android: `<ol>
      <li>Install <b>Termux</b> from F-Droid (the Play Store version is outdated) and open it.</li>
      <li>Type these, one at a time:<pre>pkg install python git
git clone https://github.com/Syncplay/syncplay.git
pip install "twisted[tls]" certifi
python syncplay/syncplayServer.py --port ${port}</pre>Keep Termux open (pull down its notification and choose <b>Acquire wakelock</b> so it keeps running).</li>
      <li>Put its address below: this phone's address on your Wi-Fi and the port, like <code>192.168.1.20:${port}</code>.
        It's for people on your network - for everyone else, start the party the usual way (through the relay).</li></ol>`,
  };
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad own-server">
    <h2>Your own Syncplay server</h2>
    <p class="sub">Syncplay's free server program, run on this ${os === 'android' ? 'phone' : os === 'mac' ? 'Mac' : 'PC'} - your watch parties then go through it.</p>
    ${steps[os]}
    <label class="field"><span>Your server's address</span><input class="input" id="own-server-addr" placeholder="192.168.1.20:${port}" value="${esc(S.settings?.party_server && !/^syncplay\.pl:/.test(S.settings.party_server) ? S.settings.party_server : '')}"></label>
    <div class="btns"><button class="btn btn-white" data-g="save">Use it for watch parties</button></div></div>`, 'own-server-modal');
  $('[data-g="save"]', wrap).addEventListener('click', async () => {
    const addr = $('#own-server-addr', wrap).value.trim();
    if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(addr)) { toast('Put the address like 203.0.113.5:8999', 'error'); return; }
    try {
      await api('PUT', '/api/settings', { party_server: addr.includes(':') ? addr : `${addr}:${port}` });
      if (S.settings) S.settings.party_server = addr;
      toast('Saved - start the watch party again');
      closeModal(wrap);
    } catch (err) { fail(err); }
  });
}

async function openJoinParty() {
  if (party.st?.active) { party.open = true; drawPartyDock(); return; }
  openStartParty(null);
}

/* ======================================================== collections */

async function newCollection(type = null) {
  const name = await promptModal(type
    ? { title: `New folder in ${TYPE_PLURAL[type]}`, placeholder: 'e.g. Rewatch, Shounen, Seasonal…', ok: 'Create' }
    : { title: 'New collection', label: 'Collections can mix TV shows, anime and movies.', placeholder: 'e.g. Weekend binge', ok: 'Create' });
  if (!name) return null;
  try {
    const col = await api('POST', '/api/collections', { name, type });
    S.collections.push(col);
    render();
    return col;
  } catch (e) { fail(e); return null; }
}

async function renameCollection(id) {
  const col = S.collections.find((c) => c.id === id);
  if (!col) return;
  const name = await promptModal({ title: col.type ? 'Rename folder' : 'Rename collection', value: col.name });
  if (!name) return;
  try {
    Object.assign(col, await api('PUT', `/api/collections/${id}`, { name }));
    render();
  } catch (e) { fail(e); }
}

async function deleteCollection(id) {
  const col = S.collections.find((c) => c.id === id);
  if (!col) return;
  if (!await confirmModal(`Delete "${col.name}"?`, 'The titles in it stay in your list.', 'Delete')) return;
  if (col.type && S.folderSel[col.type] === id) S.folderSel[col.type] = '';
  try {
    await api('DELETE', `/api/collections/${id}`);
    if (location.hash === `#/collections/${id}`) location.hash = '#/collections';
    await reload();
  } catch (e) { fail(e); }
}

/* ============================================================ add flow */

function openAdd(type = 'tv', query = '', preCol = '', onAdded = null) {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Add to your list</h2><p class="sub">Search online - the summary, ratings and trailer are added automatically.</p>
    <div class="tabs">${TYPES.map((t) => `<button data-type="${t}">${TYPE_ONE[t] === 'anime' ? 'Anime' : TYPE_ONE[t][0].toUpperCase() + TYPE_ONE[t].slice(1)}</button>`).join('')}</div>
    <div class="input-row"><input class="input" id="add-q" placeholder="Search…" autocomplete="off" spellcheck="false">
      <select class="select" id="add-col" title="Also put it in a folder or collection"></select></div>
    <div id="add-out"></div></div>`, 'add-modal');
  const st = { type, seq: 0 };
  const input = $('#add-q', wrap);
  input.value = query;

  const setType = (t) => {
    st.type = t;
    $$('.tabs button', wrap).forEach((b) => b.classList.toggle('on', b.dataset.type === t));
    input.placeholder = t === 'anime' ? 'Search MyAnimeList, or paste a myanimelist.net/anime/… link' : `Search ${TYPE_PLURAL[t]} on TMDB…`;
    const select = $('#add-col', wrap);
    const keep = select.value || preCol;
    const folders = sectionFolders(t);
    const cols = globalCollections();
    select.innerHTML = '<option value="">No folder</option>'
      + (folders.length ? `<optgroup label="${esc(TYPE_PLURAL[t])} folders">${folders.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</optgroup>` : '')
      + (cols.length ? `<optgroup label="Collections">${cols.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup>` : '');
    select.value = [...folders, ...cols].some((c) => c.id === keep) ? keep : '';
    run();
  };
  const run = async () => {
    const out = $('#add-out', wrap);
    const q = input.value.trim();
    const needs = st.type === 'anime' ? !S.status.mal : !S.status.tmdb;
    if (needs) {
      out.innerHTML = `<div class="warn" style="margin-top:14px">${st.type === 'anime' ? 'Add your MyAnimeList Client ID' : 'Add your TMDB token'} in Settings to search ${TYPE_PLURAL[st.type].toLowerCase()}.
        <button class="btn btn-sm btn-white" data-settings>Open Settings</button></div>`;
      $('[data-settings]', out).addEventListener('click', () => openSettings());
      return;
    }
    if (!q) { out.innerHTML = ''; return; }
    const seq = ++st.seq;
    // Shimmering placeholders while the search runs.
    out.innerHTML = `<div class="results">${'<div class="result skeleton"><div class="sk-poster"></div><div class="sk-lines"><i></i><i></i><i></i></div></div>'.repeat(4)}</div>`;
    try {
      const { results } = await api('GET', `/api/search?type=${st.type}&q=${encodeURIComponent(q)}`);
      if (seq !== st.seq) return;
      out.innerHTML = results.length ? `<div class="results">${results.map((r, i) => resultHTML(r, i)).join('')}</div>`
        : `<p class="muted center" style="margin-top:24px">No results. Try another spelling${st.type === 'anime'
          ? ', the Japanese title, or paste the show\'s myanimelist.net link' : ''}.</p>`;
      st.results = results;
    } catch (e) {
      if (seq === st.seq) out.innerHTML = `<div class="warn" style="margin-top:14px">${esc(e.message)}</div>`;
    }
  };

  let timer;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 450); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(); } });
  $('.tabs', wrap).addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) setType(b.dataset.type); });
  $('#add-out', wrap).addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pick]');
    if (!btn) return;
    const r = st.results[Number(btn.dataset.pick)];
    if (r.in_list) { closeModal(wrap); openTitle(r.in_list); return; }
    btn.disabled = true;
    btn.textContent = 'Adding…';
    try {
      const col = $('#add-col', wrap).value;
      const item = await api('POST', '/api/items', { type: st.type, source: r.source, source_id: r.source_id, collections: col ? [col] : [], hint: onAdded ? null : r });
      upsert(item);
      r.in_list = item.id;
      if (onAdded) { closeModal(wrap); onAdded(item); toast(`Added ${item.title} and sorted its files`); return; }
      btn.disabled = false;
      btn.className = 'btn btn-ghost btn-sm';
      btn.textContent = '✓ In your list';
      render();
      toast(`Added ${item.title}`);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '+ Add';
      fail(err);
    }
  });
  setType(type);
  setTimeout(() => input.focus(), 30);
}

function resultHTML(r, i) {
  const meta = [r.year, r.media_type, r.rating ? `★ ${fmtRating(r.rating)}` : '',
    r.episodes_total ? `${r.episodes_total} eps` : ''].filter(Boolean).join(' · ');
  return `<div class="result">
    ${r.poster ? `<img src="${esc(r.poster)}" alt="" loading="lazy">` : '<div class="noimg"></div>'}
    <div><div class="r-title">${esc(r.title)}${r.original_title ? `<small>${esc(r.original_title)}</small>` : ''}</div>
      <div class="r-meta">${esc(meta)}</div><div class="r-desc">${esc(r.overview)}</div></div>
    <button class="btn btn-sm ${r.in_list ? 'btn-ghost' : 'btn-white'}" data-pick="${i}">${r.in_list ? '✓ In your list' : '+ Add'}</button>
  </div>`;
}

/* ========================================================== title page */

function openTitle(id) {
  const item = findItem(id);
  if (!item) return;
  const existing = $$('#modal-root .overlay').find((o) => o.dataset.itemId === id);
  if (existing) return;
  const wrap = openModal('', 'title-modal');
  wrap.dataset.itemId = id;
  wrap.st = { season: item.progress.season, page: 0, local: null, seasons: {} };
  drawTitle(wrap);
  loadLocal(wrap);
  loadRelated(wrap);
  loadSimilar(wrap);
  // Remembered for "Recently opened" (quietly: the page isn't redrawn for it).
  api('PUT', `/api/items/${id}`, { opened: true }).then((updated) => {
    upsert(updated);
    if (wrap.isConnected) wrap.dataset.sig = titleSig(updated);
  }).catch(() => {});
}

function refreshOpenTitle(whatever = false) {
  $$('#modal-root .overlay').forEach((wrap) => {
    if (!wrap.dataset.itemId) return;
    if (!findItem(wrap.dataset.itemId)) { closeModal(wrap); return; }
    if ($('.tm-trailer', wrap)) return;
    const sig = titleSig(findItem(wrap.dataset.itemId));
    if (sig === wrap.dataset.sig && !whatever) return;
    const scroll = wrap.scrollTop;
    drawTitle(wrap);
    wrap.scrollTop = scroll;
  });
}

// Everything a title page shows: if none of it changed, the page isn't redrawn. (Not when it was
// changed, nor your place in an episode: an episode playing saves that every few seconds, and the
// page drawn again each time closes its menus and loses your place on it.)
const TITLE_QUIET = new Set(['favorite', 'modified', 'fm', 'positions', 'last_played', 'opened_at', 'updated', 'watching']);
const titleSig = (item) => JSON.stringify([Object.keys(item).filter((k) => !TITLE_QUIET.has(k)).sort().map((k) => [k, item[k]]),
  (S.library.items || {})[item.id], S.collections.length, S.status.player, S.status.mpv]);

function drawTitle(wrap) {
  const item = findItem(wrap.dataset.itemId);
  wrap.dataset.sig = titleSig(item);
  const modal = $('.modal', wrap);
  // A review being written stays as it is when the page is drawn again (an episode playing
  // changes the title every few seconds).
  const ed = $('.rv-edit', modal);
  const input = ed && $('.rv-input', ed);
  const draft = ed ? { text: input.value, stars: ed.dataset.stars, focused: document.activeElement === input,
    at: [input.selectionStart, input.selectionEnd] } : null;
  if (draft && (draft.text !== (item.review?.text || '') || draft.stars !== String(item.review?.stars || 0) || draft.focused)) {
    wrap.st.reviewEdit = true;
  }
  const series = isSeries(item);
  const meta = [];
  if (item.rating) meta.push(`<span class="score">★ ${fmtRating(item.rating)}</span><span>${esc(item.rating_source)}</span>`);
  if (item.year) meta.push(`<span>${item.year}</span>`);
  if (series && item.seasons.length > 1) meta.push(`<span>${item.seasons.length} Seasons</span>`);
  if (series && item.episodes_total) meta.push(`<span>${item.episodes_total} Episodes</span>`);
  if (item.runtime) meta.push(`<span>${fmtRuntime(item.runtime)}${series ? ' / ep' : ''}</span>`);
  if (item.airing_status) meta.push(`<span class="pill">${esc(item.airing_status)}</span>`);

  const side = [];
  if (item.cast.length) side.push(`<div>Cast: <span>${esc(item.cast.slice(0, 6).join(', '))}</span></div>`);
  if (item.genres.length) side.push(`<div>Genres: <span>${esc(item.genres.join(', '))}</span></div>`);
  if (item.studios.length) side.push(`<div>${item.type === 'anime' ? 'Studio' : item.type === 'tv' ? 'Network' : 'Studio'}: <span>${esc(item.studios.join(', '))}</span></div>`);
  if (item.revenue) side.push(`<div>Box office: <span>${fmtMoney(item.revenue)}</span></div>`);
  if (item.mal_rank) side.push(`<div>MAL rank: <span>#${item.mal_rank}</span></div>`);
  if (item.mal_members) side.push(`<div>MAL members: <span>${item.mal_members.toLocaleString()}</span></div>`);
  if (item.votes) side.push(`<div>Votes: <span>${item.votes.toLocaleString()}</span></div>`);
  const folder = sectionFolders(item.type).find((c) => item.collections.includes(c.id));
  const cols = globalCollections().filter((c) => item.collections.includes(c.id));
  side.push(`<div>Folder: <span>${folder ? esc(folder.name) : 'none'}</span></div>`);
  if (cols.length) side.push(`<div>Collections: <span>${esc(cols.map((c) => c.name).join(', '))}</span></div>`);
  const links = Object.entries(item.links || {}).map(([k, url]) => `<button class="linkish" data-link="${esc(url)}">${{ tmdb: 'TMDB', imdb: 'IMDb', mal: 'MyAnimeList' }[k] || esc(k)}</button>`);
  if (links.length) side.push(`<div>Links: <span>${links.join(' · ')}</span></div>`);

  const heroImg = item.backdrop ? `<img src="${esc(item.backdrop)}" alt="">`
    : item.poster ? `<img class="poster-blur" src="${esc(item.poster)}" alt="">` : '';

  let progress = '';
  if (series) {
    const total = item.seasons.filter((s) => s.number > 0).reduce((n, s) => n + (s.episodes || 0), 0) || item.episodes_total || 0;
    const done = absoluteIndex(item, item.progress) - 1;
    const pct = total ? Math.min(100, (done / total) * 100) : 0;
    // (the next one not out yet: when it airs)
    const nextAir = episodeOut(item, item.progress.season, item.progress.episode, null);
    progress = `<div class="progress-box"><span class="muted">Up next</span><b>${epLabel(item.progress)}</b>${nextAir.out ? ''
      : ` <span class="muted small">${nextAir.when ? `airs ${esc(fmtAirDay(nextAir.when))}` : 'not out yet'}</span>`}
      <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
      <span class="muted small">${done} of ${total || '?'} watched</span>
      <button class="btn btn-ghost btn-sm" data-t="watched">${ICON.check} Mark watched</button>
      ${(S.status.ai || []).length && done > 0 ? '<button class="btn btn-ghost btn-sm" data-t="recap" title="A spoiler-free recap of what you\'ve watched, written by AI">✨ Previously on…</button>' : ''}</div>`;
  }

  modal.innerHTML = `<button class="modal-close" aria-label="Close">×</button>
    <div class="tm-hero">${heroImg}
      ${item.backdrop && item.poster ? `<img class="poster-side" src="${esc(item.poster)}" alt="">` : ''}
      <div class="tm-hero-content">
        <h1>${esc(item.title)}</h1>
        <div class="btns">
          <button class="btn btn-white" data-t="watch">${ICON.play} ${esc(watchLabel(item))}</button>
          <label class="play-with" title="How Watch now plays this title - remembered, even after the app is closed">
            <span>Play this with</span><select class="select" data-play-with>${playWithOptions(item)}</select></label>
          <button class="btn btn-grey" data-t="party" title="Host a watch party: watch in sync with someone else, each on your own computer">${ICON.people} Watch together</button>
          <button class="btn btn-grey" data-t="trailer">${ICON.play} ${item.trailer ? 'Trailer' : 'Find trailer'}</button>
          <button class="btn btn-grey" data-t="all-watched" title="${item.in_watched ? 'Put it back in your everyday rows' : `Mark the whole ${isSeries(item) ? 'show' : 'film'} as watched: it moves to the Watched page`}">${item.in_watched ? '↩ Back to my list' : `${ICON.check} Watched it all`}</button>
          <button class="btn-round" data-t="fav" aria-label="Favourite" aria-pressed="${!!item.favorite}" title="${item.favorite ? 'One of your favourites - press to take it off' : 'Add to your favourites'}">${heartHTML(!!item.favorite)}</button>
          <button class="btn-round" data-t="menu" title="Collections, remove from list and more" aria-label="More">${ICON.more}</button>
        </div>
      </div>
    </div>
    <div class="tm-layout"><div class="tm-main">
    <div class="tm-body">
      <div>
        <div class="tm-meta">${meta.join('')}</div>
        ${item.original_title ? `<p class="tm-tagline" style="font-style:normal">${esc(item.original_title)}</p>` : ''}
        ${progress}
        ${item.tagline ? `<p class="tm-tagline">${esc(item.tagline)}</p>` : ''}
        ${item.listed === false ? `<div class="tm-note">Only in your collection${item.collections.length === 1 ? '' : 's'} - not in your everyday list. <button class="btn btn-white btn-sm" data-t="list-it">+ Add to my list</button></div>` : ''}
        ${item.pending ? `<div class="tm-note muted small"><span class="spin-dot"></span> ${item.fill_error ? `Couldn't get its full info yet (${esc(item.fill_error)}) - it's tried again next time the app starts.` : 'Getting its full info…'}</div>` : ''}
        <p class="tm-overview">${esc(item.overview || (item.pending ? '' : 'No summary available.'))}</p>
        ${animeOnTmdb(item) ? `<div class="mal-switch">${ICON.info || ''}<span>This anime's details come from TMDB, whose seasons and episode numbers don't match MyAnimeList's or most downloads'.</span>
          <button class="btn btn-sm btn-white" data-t="use-mal">Use MyAnimeList instead</button></div>` : ''}
        ${item.in_watched ? `<div class="watched-note">${ICON.check} In your Watched list <button class="linkish" data-t="unwatch">Move back to my list</button></div>` : ''}
      </div>
      <aside class="tm-side">${side.join('')}</aside>
    </div>
    ${series ? '<section class="tm-section"><h3>Episodes<span class="spacer"></span><span id="ep-picker"></span></h3><div id="ep-summary"></div><div class="episodes" id="ep-list"></div></section>' : ''}
    <section class="tm-section review-section"><h3>Personal Review<span class="muted small review-note">just for you - it stays in this app</span></h3>
      <div id="review">${reviewHTML(item, wrap.st.reviewEdit, wrap.st.reviewEdit ? draft : null)}</div></section>
    <section class="tm-section full-only"><h3>On your ${pcName()}<span class="spacer"></span>
      <button class="btn btn-ghost btn-sm" data-t="ep-links" title="Every ${series ? 'episode' : 'file'} and the file or torrent it plays from - change any of them">${series ? 'See how the episodes are connected' : 'See which file plays'}</button>
      <button class="btn btn-ghost btn-sm" data-t="clear-links" title="Remove everything this title is connected to: its links to your own sites, the folder or file you chose and its magnet">Delete connections</button></h3>
      <div class="folder-line" id="folder-line"></div></section>
    <section class="tm-section full-only" id="torrent-section"><h3>Stream from a torrent<span class="spacer"></span>
      <button class="btn btn-ghost btn-sm" data-t="torrents-window">${ICON.download || '⇩'} Torrents window</button></h3>
      <div id="torrent-box"><div class="muted small">…</div></div></section>
    <section class="tm-section hidden" id="extra-section"><details class="extra-stuff" id="extra-stuff" ${wrap.st.extraOpen ? 'open' : ''}>
      <summary><h3>Extra stuff <span class="muted small" id="extra-count"></span><span class="spacer"></span><span class="extra-caret">▾</span></h3></summary>
      <div id="extra-body"></div></details></section>
    <section class="tm-section hidden" id="online-section"><h3>Watch online (my sites)</h3><div id="online-links"></div></section>
    <section class="tm-section" id="subs-section"><h3>Subtitles</h3><div id="subs-bar"></div></section>
    </div><aside class="tm-related" id="related"></aside></div>`;
  if (draft?.focused) {
    const again = $('.rv-input', modal);
    again?.focus({ preventScroll: true });
    again?.setSelectionRange(...draft.at);
  }

  drawFolderLine(wrap);
  drawRelated(wrap);
  drawExtras(wrap);
  drawOnlineLinks(wrap).then(() => { if (series && wrap.isConnected) drawEpisodes(wrap); });
  drawSubsBar(wrap);
  if (series) drawEpisodes(wrap);
  // Drawn again (connections deleted, a folder chosen...): its downloads and torrent too
  // (Get magnet stays there).
  if (wrap.st.titleDrawn) loadLocal(wrap);
  wrap.st.titleDrawn = true;
  modal.onclick = (e) => titleClick(wrap, e);
  modal.onchange = (e) => {
    if (e.target.matches('[data-play-with]')) setPlayWith(findItem(item.id), e.target.value);
    else if (e.target.closest('[data-sb]')) subsBarChange(wrap, e);
    else onlineLinksChange(wrap, e);
  };
  // Right-click an episode (or its ⋯ on a touch screen): play it some way, its link to your site, troubleshoot.
  if (!modal.epMore) {
    modal.epMore = true;
    modal.addEventListener('click', (e) => {
      const more = e.target.closest('[data-epmore]');
      if (!more) return;
      e.stopPropagation();
      e.preventDefault();
      openEpisodeMenu(wrap, more.dataset.epmore, more);
    }, true);
  }
  modal.oncontextmenu = (e) => {
    const row = e.target.closest('.ep[data-ep]');
    if (!row) return;
    e.preventDefault();
    openEpisodeMenu(wrap, row.dataset.ep, { x: e.clientX, y: e.clientY });
  };
}

/* ---- "Play this with": how Watch now plays a title, remembered for it */

const PLAY_WITH = [['', 'Ask me each time'], ['file', 'Downloaded file'], ['torrent', 'Torrent (magnet)'],
  ['scraped', 'My sites - in the player'], ['scraped-browser', 'My sites - in the browser'], ['online', 'Streaming service']];
const FULL_ONLY_WAYS = ['file', 'torrent'];
const videoSites = (item) => (S.status.video_sites || {})[item.type] || [];
// The simple version: watching online only (no downloads, torrents or magnets).
const simpleMode = () => S.status.mode === 'simple';

// "Add recommended": your own sites to watch online, and torrent sites (each checked to work).
const RECOMMENDED = {
  video: [
    { name: 'AnikotoTV', url: 'https://anikototv.to/filter?keyword={title}', types: ['anime'] },
    { name: 'AniZone', url: 'https://anizone.to/anime?search={title}', types: ['anime'] },
    { name: 'Miruro', url: 'https://www.miruro.cx/search?query={title}&sort=-popularity', types: ['anime'] },
    { name: 'Atlantic', url: 'https://atlantic.st/search?q={title}', types: ['tv', 'movie'] },
    { name: 'Bingr', url: 'https://bingr.one/explore?q={title}', types: ['tv', 'movie'] },
    { name: 'ShuttleTV', url: 'https://shuttletv.su/search?q={title}', types: ['tv', 'movie'] },
  ],
  torrent: [
    { name: 'Nyaa', url: 'https://nyaa.si/?f=0&c=0_0&q={title}&s=seeders&o=desc', types: ['anime'] },
    { name: 'The Pirate Bay', url: 'https://thepiratebay.org/search.php?q={title}&all=on&search=Pirate+Search&page=0&orderby=', types: ['tv', 'movie'] },
    { name: '1337x', url: 'https://1337x.la/sort-search/{title}/seeders/desc/1/', types: ['movie'] },
  ],
};

// The recommended sites not in a list yet, added to it (how many were added).
function addRecommended(list, recs) {
  let n = 0;
  for (const r of recs) {
    if (list.some((x) => x.url === r.url)) continue;
    list.push({ id: '', name: r.name, url: r.url, types: [...r.types], on: true, open: 'player' });
    n += 1;
  }
  return n;
}
const hasServices = (item) => (S.status.services || []).some((x) => x.on && x.types.includes(item.type));

function playWithOptions(item) {
  return PLAY_WITH.filter(([v]) => !simpleMode() || !FULL_ONLY_WAYS.includes(v))
    .map(([v, l]) => `<option value="${v}" ${(item.play_with || '') === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

async function setPlayWith(item, value) {
  try {
    upsert(await api('PUT', `/api/items/${item.id}`, { play_with: value }));
    const label = PLAY_WITH.find(([v]) => v === value)?.[1] || '';
    toast(value ? `Watch now plays ${item.title} with: ${label.replace(/ \(.*\)$/, '')}` : `Watch now picks the best way for ${item.title}`);
    if (value.startsWith('scraped') && !videoSites(item).length) toast('Add your own site in Settings → Your own sites first', 'error');
    if (value === 'online' && !hasServices(item)) toast('Add a streaming service or site in Settings → Watching online first', 'error');
  } catch (e) { fail(e); }
}

/* "See how the episodes are connected": every episode, the file or torrent it
   plays from, and the title's other files. Anything can be changed; Sort again
   works the whole title out from scratch. */
const SOURCE_NAME = { download: 'Downloads', torrent: 'Torrent', folder: 'Own folder' };

async function openConnections(item, titleWrap, opts = {}) {
  const series = isSeries(item);
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${series ? 'How the episodes are connected' : 'Which file plays'}</h2>
    <p class="sub">${esc(item.title)} - every ${series ? 'episode' : 'copy'} and where it plays from: your downloads, this title's own folder or a torrent. If the app matched something wrong, press <b>Change</b> next to it.</p>
    <div class="cx-tools"><input class="input cx-filter" placeholder="Find an episode or file…" spellcheck="false">
      <label class="check-row small"><input type="checkbox" class="cx-missing"> Only episodes without a file</label>
      <span class="spacer"></span><button class="btn btn-ghost btn-sm" data-cx="redo" title="Forget how this title's files were matched and work them out again${(S.status.ai || []).length ? ', with your AI helper' : ''}">↻ Sort again</button></div>
    <div id="cx-body"><div class="spinner"></div></div></div>`, 'cx-modal');
  m.st = { data: null, open: '', pick: opts.key || '' };
  if (opts.key && series) {
    // Opened for one episode (right-click → Reconnect): only that one shown, its file to choose.
    const [s, e] = opts.key.split(':').map(Number);
    $('.cx-filter', m).value = epLabel({ season: s, episode: e });
  }
  const draw = () => {
    const d = m.st.data;
    const body = $('#cx-body', m);
    if (!d || !body) return;
    const q = $('.cx-filter', m).value.trim().toLowerCase();
    const onlyMissing = $('.cx-missing', m).checked;
    const byPath = Object.fromEntries(d.files.map((f) => [f.path, f]));
    const chip = (f) => `<span class="cx-file" title="${esc(f.path)}"><span class="cx-src ${f.source}">${SOURCE_NAME[f.source]}</span>
      <span class="cx-name">${esc(f.name)}</span>${f.torrent && !f.torrent.complete ? `<span class="muted small">${Math.round((f.torrent.progress || 0) * 100)}%</span>` : ''}</span>`;
    const editor = (f, current) => `<div class="cx-edit" data-path="${esc(f.path)}">
        ${series ? `<label>Season <input class="input cx-s" type="number" min="0" value="${current ? current.split(':')[0] : (item.progress.season || 1)}"></label>
        <label>Episode <input class="input cx-e" type="number" min="1" value="${current ? current.split(':')[1] : ''}"></label>
        <button class="btn btn-white btn-sm" data-cx="set">Use this episode</button>` : '<button class="btn btn-white btn-sm" data-cx="film">This is the film</button>'}
        <button class="btn btn-ghost btn-sm" data-cx="auto" title="Go by the file's name again">From the name</button>
        <button class="btn btn-ghost btn-sm danger" data-cx="none">Not part of this title</button></div>`;
    const fileRow = (f, current) => `<div class="cx-row-file">${chip(f)}
        ${f.source === 'folder' ? '<span class="muted small">goes by its name</span>' : `<button class="btn btn-ghost btn-sm" data-cx="open" data-path="${esc(f.path)}">Change…</button>`}</div>
        ${m.st.open === f.path ? editor(f, current) : ''}`;
    const used = new Set(d.episodes.map((e) => e.path).filter(Boolean));
    // Seasons in order, specials last.
    const eps = [...d.episodes].sort((a, b) => (a.season === 0) - (b.season === 0) || a.season - b.season || a.episode - b.episode);
    const picker = (e) => `<div class="cx-edit cx-pick" data-key="${esc(e.key)}"><select class="select cx-pick-file">
        <option value="">Choose the file for ${esc(series ? epLabel({ season: e.season, episode: e.episode }) : item.title)}…</option>
        ${d.files.filter((f) => f.source !== 'folder').map((f) => `<option value="${esc(f.path)}">${esc(f.name)}${used.has(f.path) ? ' (now another episode)' : ''}</option>`).join('')}</select>
        <button class="btn btn-ghost btn-sm" data-cx="pick-cancel">Cancel</button></div>`;
    let rows = eps.filter((e) => !onlyMissing || !e.path).map((e) => {
      const f = e.path ? byPath[e.path] : null;
      const label = series ? epLabel({ season: e.season, episode: e.episode }) : item.title;
      if (q && !label.toLowerCase().includes(q) && !(f && f.name.toLowerCase().includes(q))) return '';
      return `<div class="cx-row ${f ? '' : 'missing'}"><div class="cx-ep">${esc(label)}</div>
        <div class="cx-files">${f ? fileRow(f, e.key) : `<div class="cx-row-file"><span class="muted small">No file</span>
          ${d.files.some((f) => f.source !== 'folder') ? `<button class="btn btn-ghost btn-sm" data-cx="pick" data-key="${esc(e.key)}">Choose a file…</button>` : ''}</div>
          ${m.st.pick === e.key ? picker(e) : ''}`}</div></div>`;
    });
    if (series && !onlyMissing) {
      // Episodes in seasons, a heading where each season starts.
      let last = null;
      rows = eps.map((e, i) => {
        const head = e.season !== last ? `<h4 class="cx-season">${e.season === 0 ? 'Specials' : `Season ${e.season}`}</h4>` : '';
        last = e.season;
        return head + (rows[i] || '');
      });
    }
    const others = d.files.filter((f) => !used.has(f.path) && (!q || f.name.toLowerCase().includes(q)));
    body.innerHTML = `<div class="cx-list">${rows.join('') || '<p class="muted">Nothing matches.</p>'}</div>
      ${others.length ? `<h4 class="cx-season">Other files of this title <span class="muted small">extras, copies, or files the app couldn't number</span></h4>
        <div class="cx-list">${others.map((f) => `<div class="cx-row other"><div class="cx-ep">${f.kind === 'extra' ? 'Extra' : f.keys.length ? 'Copy' : '?'}</div>
          <div class="cx-files">${fileRow(f, '')}</div></div>`).join('')}</div>` : ''}`;
  };
  const load = async () => {
    try { m.st.data = await api('GET', `/api/items/${item.id}/connections`); draw(); } catch (err) { fail(err); }
  };
  $('.cx-filter', m).addEventListener('input', draw);
  $('.cx-missing', m).addEventListener('change', draw);
  // A file chosen for an episode that had none.
  m.addEventListener('change', async (e) => {
    const sel = e.target.closest('.cx-pick-file');
    if (!sel || !sel.value) return;
    try {
      m.st.data = await api('POST', `/api/items/${item.id}/connections`, { path: sel.value, key: sel.closest('.cx-pick').dataset.key });
      m.st.pick = '';
      draw();
      toast('Changed');
      await reload();
      if (titleWrap?.isConnected) loadLocal(titleWrap);
    } catch (err) { fail(err); }
  });
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cx]');
    if (!b) return;
    const a = b.dataset.cx;
    try {
      if (a === 'open') { m.st.open = m.st.open === b.dataset.path ? '' : b.dataset.path; m.st.pick = ''; draw(); return; }
      if (a === 'pick' || a === 'pick-cancel') { m.st.pick = a === 'pick' && m.st.pick !== b.dataset.key ? b.dataset.key : ''; m.st.open = ''; draw(); return; }
      if (a === 'redo') {
        if (!(await confirmModal('Sort this title again?', `How ${item.title}'s files were matched is forgotten and worked out again from scratch${(S.status.ai || []).length ? ' (with your AI helper)' : ''}. Episodes you set by hand for its downloads are worked out again too.`, 'Sort again'))) return;
        b.disabled = true; b.textContent = 'Sorting…';
        const r = await api('POST', `/api/items/${item.id}/connections/redo`);
        toast(`Working it out again: ${r.files} download${r.files === 1 ? '' : 's'}${r.torrents ? `, ${r.torrents} torrent${r.torrents === 1 ? '' : 's'}` : ''}`);
        setTimeout(async () => { await load(); b.disabled = false; b.textContent = '↻ Sort again'; await reload(); if (titleWrap?.isConnected) loadLocal(titleWrap); }, 2500);
        return;
      }
      const ed = b.closest('.cx-edit');
      const path = ed.dataset.path;
      let key = a;
      if (a === 'set') key = `${Number($('.cx-s', ed).value) || 0}:${Number($('.cx-e', ed).value) || 1}`;
      if (a === 'film') key = 'movie';
      m.st.data = await api('POST', `/api/items/${item.id}/connections`, { path, key });
      m.st.open = '';
      draw();
      toast(a === 'none' ? 'Taken off this title' : a === 'auto' ? 'Going by its name again' : 'Changed');
      await reload();
      if (titleWrap?.isConnected) loadLocal(titleWrap);
    } catch (err) { fail(err); }
  });
  load();
}

// Personal Review: 1 to 5 stars and, if you like, a few words.
function reviewHTML(item, editing, draft = null) {
  const r = draft ? { ...(item.review || {}), stars: Number(draft.stars) || 0, text: draft.text } : item.review;
  const stars = (n, live) => [1, 2, 3, 4, 5].map((k) => `<button type="button" class="rv-star ${k <= (n || 0) ? 'on' : ''}" ${live ? `data-rv-star="${k}"` : 'tabindex="-1"'} aria-label="${k} star${k === 1 ? '' : 's'}">★</button>`).join('');
  if (r && !editing) {
    return `<div class="rv-show"><div class="rv-stars">${stars(r.stars, false)}</div>
      ${r.stars ? `<span class="rv-word">${['', 'Didn\'t like it', 'It was OK', 'Liked it', 'Really liked it', 'Loved it'][r.stars]}</span>` : ''}
      ${r.text ? `<p class="rv-text">${esc(r.text).replace(/\n/g, '<br>')}</p>` : ''}
      <div class="btns"><button class="btn btn-ghost btn-sm" data-rv="edit">Edit</button><span class="muted small">${esc(ago(r.at))}</span></div></div>`;
  }
  return `<div class="rv-edit" data-stars="${r?.stars || 0}"><div class="rv-stars live">${stars(r?.stars, true)}</div>
    <textarea class="input rv-input" rows="3" maxlength="5000" placeholder="What did you think? (optional)">${esc(r?.text || '')}</textarea>
    <div class="btns"><button class="btn btn-red btn-sm" data-rv="save">Save review</button>
      ${item.review ? '<button class="btn btn-ghost btn-sm" data-rv="cancel">Cancel</button><button class="btn btn-ghost btn-sm danger" data-rv="clear">Delete review</button>' : ''}</div></div>`;
}

async function reviewClick(wrap, item, e) {
  const box = $('#review', wrap);
  const star = e.target.closest('[data-rv-star]');
  if (star) {
    const ed = $('.rv-edit', box);
    const n = Number(star.dataset.rvStar);
    ed.dataset.stars = ed.dataset.stars === String(n) ? '0' : String(n);    // the same star again: none
    $$('.rv-star', ed).forEach((b, i) => b.classList.toggle('on', i < Number(ed.dataset.stars)));
    return true;
  }
  const a = e.target.closest('[data-rv]')?.dataset.rv;
  if (!a) return false;
  try {
    if (a === 'edit') { wrap.st.reviewEdit = true; box.innerHTML = reviewHTML(item, true); $('.rv-input', box)?.focus(); }
    else if (a === 'cancel') { wrap.st.reviewEdit = false; box.innerHTML = reviewHTML(item, false); }
    else if (a === 'save' || a === 'clear') {
      const ed = $('.rv-edit', box);
      const review = a === 'clear' ? null : { stars: Number(ed.dataset.stars) || null, text: $('.rv-input', ed).value };
      if (review && !review.stars && !review.text.trim()) { toast('Pick some stars or write something first'); return true; }
      const updated = await api('PUT', `/api/items/${item.id}`, { review });
      upsert(updated);
      wrap.st.reviewEdit = false;
      wrap.dataset.sig = titleSig(updated);
      box.innerHTML = reviewHTML(updated, false);
      toast(a === 'clear' ? 'Review deleted' : 'Review saved');
    }
  } catch (err) { fail(err); }
  return true;
}

function absoluteIndex(item, p) {
  if (p.season === 0) return 1;
  let n = 0;
  for (const s of item.seasons) {
    if (s.number > 0 && s.number < p.season) n += s.episodes || 0;
  }
  return n + p.episode;
}
const seasonName = (n) => (n === 0 ? 'Specials' : `Season ${n}`);

// Everything connected to a title, beside its page: found when you press the button
// (MyAnimeList's links through the whole franchise, plus the AI), remembered after.
async function loadRelated(wrap, run = false) {
  const item = findItem(wrap.dataset.itemId);
  clearTimeout(wrap.relTimer);
  if (run) {
    wrap.st.relWanted = true;
    wrap.st.related = { ...(wrap.st.related || {}), job: { running: true, stage: 'Starting…', progress: 0.02 } };
    drawRelated(wrap);
  }
  try {
    wrap.st.related = await api(run ? 'POST' : 'GET', `/api/items/${item.id}/connected`);
    const job = wrap.st.related.job;
    if (job?.running) wrap.relTimer = setTimeout(() => { if (wrap.isConnected) loadRelated(wrap); }, 700);
    else if (wrap.st.relWanted && wrap.st.related.entries) {
      // Asked for it: the whole guide, once it's written.
      wrap.st.relWanted = false;
      if (wrap.isConnected) openGuide(wrap);
    }
  } catch (e) {
    wrap.st.related = { entries: wrap.st.related?.entries || null, note: e.message, failed: true };
  }
  if (wrap.isConnected) drawRelated(wrap);
}

/* ---- the story guide: everything connected, in watch order, explained */

const prefGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const prefSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } };
const IMPORTANCE = { essential: 'Essential', recommended: 'Recommended', optional: 'Optional', skippable: 'Skippable' };
const CANON = { canon: 'Canon', 'anime original': 'Anime original', 'non-canon': 'Non-canon', recap: 'Recap', 'alternate version': 'Alternate version' };
const guideKey = (x) => (x.self ? 'self' : `${x.source}:${x.source_id}`);

function guideStatus(x) {
  const pc = pcName();
  if (x.in_list && x.files) {
    if (x.episodes_total > 1) {
      return x.episodes_here >= x.episodes_total
        ? `<span class="rel-pill in">${ICON.check} All ${x.episodes_total} episodes on your ${pc}</span>`
        : `<span class="rel-pill part">${x.episodes_here} of ${x.episodes_total} episodes on your ${pc}</span>`;
    }
    return `<span class="rel-pill in">${ICON.check} On your ${pc}</span>`;
  }
  if (x.in_list) return '<span class="rel-pill">In your list · not downloaded</span>';
  if (x.waiting) return `<span class="rel-pill dl">In your downloads · ${x.waiting} file${x.waiting === 1 ? '' : 's'} waiting for Sort now</span>`;
  return `<span class="rel-pill miss">Not on your ${pc}</span>`;
}

function openGuide(wrap) {
  const m = openModal('<button class="modal-close" aria-label="Close">×</button><div class="guide"></div>', 'guide-modal');
  m.st = { order: prefGet('guideOrder', 'release'), spoilers: false };
  drawGuide(m, wrap);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    const all = guideAll(wrap);
    const x = all[Number(b.dataset.i)];
    if (b.dataset.g === 'order') { m.st.order = b.dataset.v; prefSet('guideOrder', m.st.order); drawGuide(m, wrap); }
    else if (b.dataset.g === 'spoilers') { m.st.spoilers = !m.st.spoilers; drawGuide(m, wrap); }
    else if (b.dataset.g === 'refresh') { closeModal(m); loadRelated(wrap, true); }
    else if (b.dataset.g === 'open' && x) { closeModal(m); openTitle(x.in_list); }
    else if (b.dataset.g === 'add' && x) {
      b.disabled = true;
      try {
        await addRelated(wrap, x);
        await reload();
        await loadRelated(wrap);
        drawGuide(m, wrap);
      } catch (err) { fail(err); b.disabled = false; }
    }
  });
}

function guideAll(wrap) {
  const data = wrap.st.related || {};
  return [...(data.self ? [data.self] : []), ...(data.entries || [])];
}

function drawGuide(m, wrap) {
  const box = $('.guide', m);
  if (!box) return;
  const item = findItem(wrap.dataset.itemId);
  const data = wrap.st.related || {};
  const guide = data.guide;
  const all = guideAll(wrap);
  const notes = guide?.entries || {};
  const order = m.st.order === 'story' && guide?.story_order?.length ? 'story' : 'release';
  const when = (x) => x.date || (x.year ? `${x.year}-99` : '9999');
  let main = all.map((x, i) => i);
  let aside = [];
  if (order === 'story') {
    const pos = new Map(guide.story_order.map((k, n) => [k, n]));
    main = main.filter((i) => pos.has(guideKey(all[i]))).sort((a, b) => pos.get(guideKey(all[a])) - pos.get(guideKey(all[b])));
    aside = all.map((x, i) => i).filter((i) => !pos.has(guideKey(all[i]))).sort((a, b) => when(all[a]).localeCompare(when(all[b])));
  } else {
    main.sort((a, b) => when(all[a]).localeCompare(when(all[b])));
  }
  const full = all.filter((x) => x.in_list && x.files && !(x.episodes_total > 1 && x.episodes_here < x.episodes_total)).length;
  const partly = all.filter((x) => x.in_list && x.files && x.episodes_total > 1 && x.episodes_here < x.episodes_total).length;
  const missing = all.filter((x) => !x.files).length;
  const card = (i, n) => {
    const x = all[i];
    const g = notes[guideKey(x)] || {};
    const kind = (x.media_kind || '').toLowerCase() === 'ona' ? 'ONA' : kindName(x);
    const meta = [kind, x.year, x.episodes_total > 1 ? `${x.episodes_total} episodes` : '',
      x.self ? '' : `${x.relation || ''}${x.via ? ` (of ${x.via})` : ''}`].filter(Boolean);
    return `<div class="g-card${x.self ? ' self' : ''}" style="--i:${Math.min(n, 16)}">
      <div class="g-num">${n === null ? '•' : n + 1}</div>
      ${x.poster ? `<img class="g-poster" src="${esc(x.poster)}" alt="" loading="lazy">` : '<span class="g-poster rel-ph"></span>'}
      <div class="g-body">
        <div class="g-title"><b>${esc(x.title)}</b>${x.self ? '<span class="g-you">This title</span>' : ''}</div>
        <div class="g-meta">${meta.map(esc).join(' · ')}</div>
        ${g.importance || (g.canon && g.canon !== 'unknown') ? `<div class="g-tags">
          ${g.importance ? `<span class="g-imp ${g.importance}">${IMPORTANCE[g.importance]}</span>` : ''}
          ${g.canon && g.canon !== 'unknown' ? `<span class="g-canon">${CANON[g.canon] || esc(g.canon)}</span>` : ''}</div>` : ''}
        ${g.connects ? `<p><span class="g-label">How it connects</span>${esc(g.connects)}</p>` : ''}
        ${g.placement ? `<p><span class="g-label">When to watch</span>${esc(g.placement)}</p>` : ''}
        ${g.about ? `<p><span class="g-label">What it's about</span>${esc(g.about)}</p>` : ''}
        ${m.st.spoilers && g.spoilers ? `<p class="g-spoil"><span class="g-label">Spoilers</span>${esc(g.spoilers)}</p>` : ''}
        <div class="g-status">${guideStatus(x)}
          ${x.self ? '' : x.in_list ? `<button class="btn btn-sm btn-ghost" data-g="open" data-i="${i}">Open</button>`
    : `<button class="btn btn-sm btn-white" data-g="add" data-i="${i}">+ Add to my list</button>`}</div>
      </div></div>`;
  };
  const aiNames = data.ai || S.status.ai || [];
  box.innerHTML = `<div class="g-head">
      <h2>Everything connected to ${esc(item.title)}</h2>
      <p class="g-count"><b>${all.length}</b> titles · <span class="ok">${full} complete on your ${pcName()}</span>${partly ? ` · <span class="warn-text">${partly} partly downloaded</span>` : ''} · <span class="${missing ? 'bad' : ''}">${missing} not on your ${pcName()}</span></p>
    </div>
    ${guide?.overview ? `<div class="g-overview${m.st.spoilers ? ' spoil' : ''}">${esc(m.st.spoilers && guide.overview_spoilers ? guide.overview_spoilers : guide.overview)}
      <span class="muted small"> - ${esc(guide.by || 'AI')}</span></div>`
    : `<div class="g-overview muted">${aiNames.length
      ? `This was found before the story guide existed. <button class="linkish" data-g="refresh">Find again</button> to have ${esc(aiNames[0])} explain how each one connects, when to watch it and whether it's canon.`
      : 'Add a free AI key in Settings to see how each one connects to the story, when to watch it, and whether it\'s canon. The facts below come from MyAnimeList / TMDB.'}</div>`}
    <div class="g-tools">
      <div class="seg"><button class="${order === 'release' ? 'on' : ''}" data-g="order" data-v="release">Release order</button>
        <button class="${order === 'story' ? 'on' : ''}" data-g="order" data-v="story" ${guide?.story_order?.length ? '' : 'disabled title="Needs the AI guide"'}>Story order</button></div>
      ${guide ? `<button class="g-switch ${m.st.spoilers ? 'on' : ''}" data-g="spoilers"><i></i> Show spoilers</button>` : ''}
      <span class="spacer"></span>
      <button class="btn btn-sm btn-ghost" data-g="refresh">↻ Find again</button>
    </div>
    <div class="g-list">${main.map((i, n) => card(i, n)).join('')}</div>
    ${aside.length ? `<h4 class="g-aside">Not part of the story's timeline <span class="muted small">recaps, music videos, extras</span></h4>
      <div class="g-list">${aside.map((i) => card(i, null)).join('')}</div>` : ''}
    ${data.note ? `<p class="muted small">${esc(data.note)}</p>` : ''}
    ${data.at ? `<p class="muted small">Looked ${esc(ago(data.at))}.</p>` : ''}`;
}


// Beside a title's page: the "Find everything connected" button (it finds, through
// MyAnimeList / TMDB and your AI helper, every title of the franchise even with
// another name, and opens the story guide), then related entries: the title's
// name searched on MyAnimeList (anime) or TMDB, up to 5 with a similar name.
function drawRelated(wrap) {
  const box = $('#related', wrap);
  if (!box) return;
  const item = findItem(wrap.dataset.itemId);
  const data = wrap.st.related || {};
  const job = data.job?.running ? data.job : null;
  data.running = !!job;
  const n = (data.entries || []).length;
  const finder = job
    ? `<button class="btn btn-white rel-find" disabled><span class="spin-dot"></span> Looking…</button>
      <div class="rel-progress"><div class="pd-bar big"><i style="width:${Math.round((job.progress || 0) * 100)}%"></i></div>
      <div class="rel-line"><span class="small muted">${esc(job.stage)}${job.found ? ` · ${job.found} found` : ''}</span>
      ${job.cancel ? '' : '<button class="btn btn-ghost btn-sm" data-r="cancel">Cancel</button>'}</div></div>`
    : data.entries
      ? `<div class="rel-buttons"><button class="btn btn-white rel-find" data-r="guide">✨ Everything connected (${n})</button>
        <button class="rel-refresh" data-r="find" title="Look again">↻</button></div>`
      : '<button class="btn btn-white rel-find" data-r="find">✨ Find everything connected</button>';
  const sim = wrap.st.similar;
  const simRows = !sim ? '<div class="rel-row skeleton"><div class="sk-poster"></div><div class="sk-lines"><i></i><i></i></div></div>'.repeat(3)
    : sim.length ? sim.map((x, i) => `<div class="rel-row${x.in_list ? ' is-in' : ''}" ${x.in_list ? `data-open="${esc(x.in_list)}"` : ''} style="--i:${i}">
        ${x.poster ? `<img src="${esc(x.poster)}" alt="" loading="lazy">` : '<span class="rel-ph"></span>'}
        <div class="rel-text"><b>${esc(x.title)}</b><small>${[kindName(x), x.year].filter(Boolean).map(esc).join(' · ')}</small>
          ${x.in_list ? `<span class="rel-pill in">${ICON.check} In your list</span>` : ''}</div>
        ${x.in_list ? '' : `<button class="rel-add" data-r="sim-add" data-i="${i}" title="Add to your list">+</button>`}</div>`).join('')
      : `<p class="muted small">${esc(wrap.st.similarNote || `Nothing else with a name like ${item.title} on ${item.type === 'anime' ? 'MyAnimeList' : 'TMDB'}.`)}</p>`;
  setHTML(box, `${finder}${data.note ? `<p class="bad small">${esc(data.note)}</p>` : ''}
    <div class="rel-head"><h3>Related</h3></div>${simRows}`);
}

async function loadSimilar(wrap) {
  const item = findItem(wrap.dataset.itemId);
  try {
    const { entries, note } = await api('GET', `/api/items/${item.id}/similar`);
    wrap.st.similar = entries;
    wrap.st.similarNote = note || '';
  } catch { wrap.st.similar = []; }
  if (wrap.isConnected) drawRelated(wrap);
}

async function addRelated(wrap, x, quiet) {
  const added = await api('POST', '/api/items', { type: x.type, source: x.source, source_id: x.source_id, hint: x });
  upsert(added);
  x.in_list = added.id;
  if (!quiet) toast(`Added ${added.title}`);
}

async function relatedClick(wrap, e) {
  const r = e.target.closest('[data-r]');
  if (r) {
    if (r.dataset.r === 'find') { loadRelated(wrap, true); return true; }
    if (r.dataset.r === 'cancel') {
      const item = findItem(wrap.dataset.itemId);
      wrap.st.relWanted = false;
      await api('POST', `/api/items/${item.id}/connected/cancel`).catch(fail);
      toast('Stopping - what was found so far is kept');
      return true;
    }
    if (r.dataset.r === 'guide') { openGuide(wrap); return true; }
    if (r.dataset.r === 'sim-add') {
      const x = wrap.st.similar?.[Number(r.dataset.i)];
      if (!x) return true;
      r.disabled = true;
      r.classList.add('spin');
      try {
        const added = await api('POST', '/api/items', { type: x.type, source: x.source, source_id: x.source_id, hint: x });
        upsert(added);
        x.in_list = added.id;
        toast(`Added ${added.title}`);
        render();
      } catch (err) { fail(err); }
      drawRelated(wrap);
      return true;
    }
    return false;
  }
  const open = e.target.closest('[data-open]');
  if (open) { openTitle(open.dataset.open); return true; }
  return false;
}

async function showRecap(item) {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Previously on ${esc(item.title)}</h2><p class="sub" id="recap-sub">Up to ${epLabel(item.progress)} - no spoilers past that. Written by AI.</p>
    <div id="recap">${'<div class="skeleton"><div class="sk-lines"><i></i><i></i><i></i></div></div>'.repeat(2)}</div></div>`, 'recap-modal');
  try {
    const r = await api('POST', `/api/items/${item.id}/recap`, item.progress);
    $('#recap', wrap).innerHTML = r.known && r.points.length
      ? `<ul class="recap">${r.points.map((p, i) => `<li style="--i:${i}">${esc(p)}</li>`).join('')}</ul>`
      : `<p class="muted">${esc(r.by)} doesn't know this one well enough to recap it without guessing.</p>`;
    $('#recap-sub', wrap).textContent = `Up to ${epLabel(item.progress)} - no spoilers past that. Written by ${r.by}.`;
  } catch (e) {
    $('#recap', wrap).innerHTML = `<div class="warn">${esc(e.message)}</div>`;
  }
}

async function titleClick(wrap, e) {
  const item = findItem(wrap.dataset.itemId);
  if (e.target.closest('#online-links') && await onlineLinksClick(wrap, e)) return;
  if (e.target.closest('#subs-bar') && await subsBarClick(wrap, e)) return;
  if (e.target.closest('#review') && await reviewClick(wrap, item, e)) return;
  if (e.target.closest('#related')) { await relatedClick(wrap, e); return; }
  const move = e.target.closest('[data-move]');
  if (move) {
    e.stopPropagation();
    const f = wrap.st.local.by_episode[move.dataset.move];
    const v = (wrap.st.local.videos || []).find((x) => x.path === f.path) || { ...f, kind: 'episode' };
    openMoveFile(item, v);
    return;
  }
  const txPlay = e.target.closest('[data-tx-play]');
  if (txPlay) {
    const [h, index] = txPlay.dataset.txPlay.split(':');
    const t = (wrap.st.torrents?.torrents || []).find((x) => x.hash === h);
    const f = t?.files.find((x) => String(x.index) === index);
    if (f) {
      const path = `${t.save_path.replace(/[\\/]+$/, '')}/${f.path}`;
      api('POST', `/api/items/${item.id}/play`, { path, extra: true })
        .then((res) => toast(`Playing ${f.path.split(/[\\/]/).pop()}${res.player === 'vlc' ? ' in VLC' : ''}`)).catch(fail);
    }
    return;
  }
  const txFolder = e.target.closest('[data-tx-folder]');
  if (txFolder) { api('POST', `/api/torrents/${txFolder.dataset.txFolder}/folder`).catch(fail); return; }
  if (e.target.closest('.extra-stuff summary')) return;
  const famTitle = e.target.closest('[data-open-title]');
  if (famTitle) { openTitle(famTitle.dataset.openTitle); return; }
  const famPlay = e.target.closest('[data-family-play]');
  if (famPlay) {
    const v = wrap.st.local.family.files[Number(famPlay.dataset.familyPlay)];
    api('POST', `/api/items/${item.id}/play`, { path: v.path, extra: true })
      .then((res) => toast(`Playing ${v.name}${res.player === 'vlc' ? ' in VLC' : ''}`)).catch(fail);
    return;
  }
  const famMove = e.target.closest('[data-family-move]');
  if (famMove) {
    const v = wrap.st.local.family.files[Number(famMove.dataset.familyMove)];
    openMoveFile(null, { ...v, episodes: [] });
    return;
  }
  const link = e.target.closest('[data-link]');
  if (link) { api('POST', '/api/open', { url: link.dataset.link }).catch(fail); return; }
  const extra = e.target.closest('[data-extra]');
  if (extra) {
    const v = wrap.st.local.extras[Number(extra.dataset.extra)];
    api('POST', `/api/items/${item.id}/play`, { path: v.path, extra: true })
      .then((res) => toast(`Playing ${extraLabel(v)}${res.player === 'vlc' ? ' in VLC' : ''}`)).catch(fail);
    return;
  }
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    deleteEpisodeFile(wrap, item, del.dataset.del);
    return;
  }
  const whole = e.target.closest('[data-whole]');
  if (whole) {
    e.stopPropagation();
    const [season, episode] = whole.dataset.whole.split(':').map(Number);
    try {
      await api('POST', `/api/items/${item.id}/download-full`, { season, episode });
      toast(`Downloading ${isSeries(item) ? epLabel({ season, episode }) : item.title} whole - see it in the Torrents window`);
      loadLocal(wrap);
    } catch (err) { fail(err); }
    return;
  }
  const torBtn = e.target.closest('[data-t^="tor-"], [data-t="add-magnet"], [data-t="torrents-window"], [data-t="get-magnet"]');
  if (torBtn) { await torrentClick(wrap, item, torBtn); return; }
  const ep = e.target.closest('[data-ep]');
  if (ep) {
    const [s, n] = ep.dataset.ep.split(':').map(Number);
    if (ep.hasAttribute('data-unaired') && !e.target.closest('.ep-set')) {
      const when = ep.dataset.unaired;
      toast(when ? `${epLabel({ season: s, episode: n })} airs ${fmtAirDay(when)} - it isn't out yet` : `${epLabel({ season: s, episode: n })} isn't out yet`);
      return;
    }
    if (e.target.closest('.ep-set')) {
      try {
        upsert(await api('PUT', `/api/items/${item.id}`, { progress: { season: s, episode: n } }));
        render(); refreshOpenTitle();
      } catch (err) { fail(err); }
      return;
    }
    openWatch(item, { season: s, episode: n });
    return;
  }
  const t = e.target.closest('[data-t]')?.dataset.t;
  try {
    if (t === 'watch') openWatch(item);
    else if (t === 'vlc') openWatch(item, null, { player: 'vlc' });
    else if (t === 'clear-links') {
      const full = !simpleMode();
      if (!(await confirmModal(`Delete everything ${item.title} is connected to?`,
        `Its links to your own sites${full ? ', the folder or file you chose for it, and its magnet' : ''} are removed. They're found again the next time you play it.${full
          ? (item.keep_downloads || wrap.st.torrents?.torrents?.some((t) => t.keep) ? ' Its fully downloaded episodes are kept (Keep downloaded episodes is ticked) - they stay in your downloads.' : ' What its magnet downloaded is deleted too (tick Keep downloaded episodes first to keep it).') : ''}`,
        'Delete connections'))) return;
      upsert(await api('POST', `/api/items/${item.id}/connections/clear`));
      toast(`${item.title}'s connections deleted`);
      render(); refreshOpenTitle();
    }
    else if (t === 'trailer') playTrailer(wrap, item);
    else if (t === 'close-trailer') { $('.tm-trailer', wrap)?.remove(); }
    else if (t === 'youtube') api('POST', '/api/open', { url: `https://www.youtube.com/watch?v=${item.trailer}` }).catch(fail);
    else if (t === 'menu') { e.stopPropagation(); openItemMenu(item, e.target.closest('[data-t]'), { inTitle: true, local: wrap.st.local }); }
    else if (t === 'remove') removeItem(item.id);
    else if (t === 'fav') setFavourite(item, !item.favorite);
    else if (t === 'all-watched') toggleWatched(item.id);
    else if (t === 'list-it') {
      upsert(await api('PUT', `/api/items/${item.id}`, { listed: true }));
      render(); refreshOpenTitle();
      toast(`${item.title} is in your list now`);
    }
    else if (t === 'recap') showRecap(item);
    else if (t === 'files') openTitleFiles(item, wrap.st.local);
    else if (t === 'party') openStartParty(item);
    else if (t === 'ep-links') openConnections(item, wrap);
    else if (t === 'use-mal') openUseMal(item);
    else if (t === 'unwatch') toggleWatched(item.id);
    else if (t === 'watched') {
      const res = await api('POST', `/api/items/${item.id}/watched`);
      upsert(res.item);
      if (res.finished) toast(`You've finished ${item.title}!`);
      else toast(`Up next: ${epLabel(res.item.progress)}`);
      wrap.st.season = res.item.progress.season;
      render(); refreshOpenTitle();
    } else if (t === 'choose-folder') {
      if (await chooseFolder(item)) loadLocal(wrap);
    } else if (t === 'open-folder') {
      await api('POST', '/api/reveal', { item_id: item.id });
    } else if (t === 'set-downloads') {
      chooseDownloadsFolder();
    } else if (t === 'choose-file') {
      openChooseFile(item);
    } else if (t === 'mark-broken' || t === 'mark-ok') {
      upsert(await api('PUT', `/api/items/${item.id}`, { local_broken: t === 'mark-broken' }));
      render(); refreshOpenTitle();
      toast(t === 'mark-broken' ? 'Marked as not working - Watch now will go online' : 'Watch now will play the file again');
    } else if (t === 'forget-folder') {
      upsert(await api('PUT', `/api/items/${item.id}`, { local_folder: '' }));
      wrap.st.local = null;
      render(); refreshOpenTitle();
    }
  } catch (err) { fail(err); }
}

function playTrailer(wrap, item) {
  if (!item.trailer) {
    const q = encodeURIComponent(`${item.title} ${item.year || ''} trailer`);
    api('POST', '/api/open', { url: `https://www.youtube.com/results?search_query=${q}` })
      .then(() => toast(`No trailer saved - opened a YouTube search in ${browserName()}`))
      .catch(fail);
    return;
  }
  const hero = $('.tm-hero', wrap);
  $('.tm-trailer', hero)?.remove();
  const box = document.createElement('div');
  box.className = 'tm-trailer';
  box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(item.trailer)}?autoplay=1&rel=0&modestbranding=1"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="Trailer"></iframe>
    <div class="trailer-bar"><button class="btn btn-grey btn-sm" data-t="close-trailer">✕ Close trailer</button>
    <button class="btn btn-grey btn-sm" data-t="youtube">Open on YouTube</button></div>`;
  hero.append(box);
}

function drawFolderLine(wrap) {
  const item = findItem(wrap.dataset.itemId);
  const line = $('#folder-line', wrap);
  if (!line) return;
  const local = wrap.st.local;
  const dl = (S.library.items || {})[item.id];
  const playerName = ownPlayer() ? "the phone's player" : S.status.player === 'vlc' || !S.status.mpv ? 'VLC' : 'the built-in player';
  const brokenButtons = item.local_broken ? '<button class="btn btn-white btn-sm" data-t="mark-ok">It works now</button>'
    : '<button class="btn btn-ghost btn-sm" data-t="mark-broken">Not working</button>';
  const statusLine = item.local_broken
    ? `<div class="local-status bad">⚠ Marked as not working - Watch now goes online until you fix it.
        Choose the right file or folder, or press "It works now".</div>`
    : `<div class="local-status ok">✓ Watch now plays from here in ${playerName}. If the wrong file plays or it won't play, press "Not working".</div>`;
  if (!item.local_folder) {
    if (dl) {
      line.innerHTML = `${statusLine}<span>${dl.files} file${dl.files === 1 ? '' : 's'} in your downloads${isSeries(item) ? `, ${dl.episodes.length} episode${dl.episodes.length === 1 ? '' : 's'} recognised` : ''}</span>
        <button class="btn btn-ghost btn-sm" data-t="files" title="See every file connected to this title, and move any of them">Files…</button>
        <button class="btn btn-ghost btn-sm" data-t="choose-file">Choose file…</button>
        <button class="btn btn-ghost btn-sm" data-t="choose-folder">Use a different folder…</button>${brokenButtons}`;
      return;
    }
    line.innerHTML = `<span>Not in your downloads${S.status.downloads ? '' : ' (no downloads folder set yet)'}. You can also pick a folder just for this title.</span>
      ${S.status.downloads ? '' : `<button class="btn btn-white btn-sm" data-t="set-downloads">${ICON.folder} Set downloads folder</button>`}
      <button class="btn btn-ghost btn-sm" data-t="choose-folder">${ICON.folder} Choose a folder</button>`;
    return;
  }
  let found = '';
  if (local && !local.exists) found = '<span class="bad">This folder is missing - was it moved or is the drive unplugged?</span>';
  else if (local) {
    const nVid = local.videos.length;
    found = `<span>${nVid} video file${nVid === 1 ? '' : 's'}${isSeries(item) ? `, ${local.available.length} episode${local.available.length === 1 ? '' : 's'} recognised` : ''}</span>`;
  }
  line.innerHTML = `${statusLine}<code>${esc(item.local_folder)}</code>${found}${dl ? `<span>+ ${dl.files} in your downloads</span>` : ''}
    <button class="btn btn-ghost btn-sm" data-t="choose-file">Choose file…</button>
    <button class="btn btn-ghost btn-sm" data-t="open-folder">Open folder</button>
    <button class="btn btn-ghost btn-sm" data-t="choose-folder">Change folder</button>
    ${brokenButtons}
    <button class="btn btn-ghost btn-sm" data-t="forget-folder">Forget</button>`;
}

async function loadLocal(wrap) {
  const item = findItem(wrap.dataset.itemId);
  if (!item) return;
  clearTimeout(wrap.torTimer);
  const [local, tor] = await Promise.all([
    api('GET', `/api/items/${item.id}/local`).catch(() => null),
    api('GET', `/api/items/${item.id}/torrents`).catch(() => null),
  ]);
  if (!wrap.isConnected) return;
  const sig = JSON.stringify(local?.by_episode || {});
  const changed = sig !== wrap.st.localSig;
  wrap.st.localSig = sig;
  wrap.st.local = local;
  wrap.st.torrents = tor;
  drawTorrentBox(wrap);
  drawExtras(wrap);
  // A show you only stream from a torrent can be watched together too.

  if (changed || !wrap.st.drawnOnce) {
    wrap.st.drawnOnce = true;
    drawFolderLine(wrap);
    if (isSeries(item)) drawEpisodes(wrap);
  }
  // While a torrent is busy, keep its progress (and the episode list) current.
  const busy = (tor?.torrents || []).some((t) => t.plan?.status === 'working'
    || (!t.paused && (t.state === 'loading' || t.wanted > t.wanted_done || t.down > 0)));
  if (busy) wrap.torTimer = setTimeout(() => { if (wrap.isConnected) loadLocal(wrap); }, 3000);
}

const fmtBytes = (n) => {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i > 1 ? 1 : 0)} ${u[i]}`;
};
const TORRENT_STATE = {
  loading: 'Getting the list of files…', downloading: 'Downloading', downloading_metadata: 'Getting the list of files…',
  finished: 'Ready', seeding: 'Ready (sharing)', checking_files: 'Checking files…', checking_resume_data: 'Checking files…',
  paused: 'Paused', stopped: 'Stopped', done: 'Done (stopped - not sharing)',
};

const hasTorrentSite = (item) => !!(S.status.torrent_sites || {})[item.type];

function drawTorrentBox(wrap) {
  const box = $('#torrent-box', wrap);
  if (!box) return;
  const item = findItem(wrap.dataset.itemId);
  const data = wrap.st.torrents;
  if (!data) { setHTML(box, '<p class="muted small">Couldn\'t load this title\'s torrents.</p>'); return; }
  if (!data.available) {
    setHTML(box, `<p class="muted small">${esc(data.error || 'Torrents aren\'t available in this copy of the app.')}</p>`);
    return;
  }
  const mins = Math.round((S.status.torrents?.delete_after || 300) / 60);
  const eps = Object.keys(data.episodes || {}).length;
  const cards = data.torrents.map((t, i) => {
    const pct = t.wanted ? Math.round((t.wanted_done / t.wanted) * 100) : 0;
    const vids = t.files.filter((f) => f.kind === 'video').length;
    return `<div class="tor-card" data-hash="${esc(t.hash)}">
      <div class="tor-top"><b title="${esc(t.name)}">${esc(t.name || 'Torrent')}</b>
        <span class="tor-state ${esc(t.state)}">${esc(TORRENT_STATE[t.state] || t.state)}</span></div>
      <div class="tor-meta muted small">${vids} video${vids === 1 ? '' : 's'}${isSeries(item) ? ` · ${eps} episode${eps === 1 ? '' : 's'} matched` : ''}
        ${t.wanted ? ` · ${pct}% of what you chose` : ''}${t.down ? ` · ↓ ${fmtBytes(t.down)}/s` : ''}${t.peers ? ` · ${t.peers} peer${t.peers === 1 ? '' : 's'}` : ''}</div>
      ${t.error ? `<div class="bad small">${esc(t.error)}</div>` : ''}
      ${planLine(t, 'data-t')}
      ${data.torrents.length > 1 ? `<div class="tor-order muted small">${i === 0 ? 'Used first' : `Used after ${i === 1 ? 'the first' : 'the ones above'}`} for an episode more than one magnet has
        <button class="btn btn-ghost btn-sm" data-t="tor-up" ${i === 0 ? 'disabled' : ''} title="Use this one first">↑</button>
        <button class="btn btn-ghost btn-sm" data-t="tor-down" ${i === data.torrents.length - 1 ? 'disabled' : ''} title="Use this one later">↓</button></div>` : ''}
      <div class="btns"><button class="btn btn-ghost btn-sm" data-t="tor-manage">Files & downloads…</button>
        <button class="btn btn-ghost btn-sm" data-t="tor-pause">${t.paused ? 'Resume' : 'Pause'}</button>
        <button class="btn btn-ghost btn-sm" data-t="tor-remove">Remove</button></div></div>`;
  }).join('');
  const what = item.format === 'movie' ? 'the film' : item.type === 'anime' ? 'every episode' : `every episode of season ${item.progress?.season || 1}`;
  const finder = hasTorrentSite(item)
    ? `<div class="get-magnet"><button class="btn btn-white btn-sm" data-t="get-magnet">${ICON.search} Get magnet</button>
        <span class="muted small">Finds the best torrent of it on your sites: ${what}, best quality, most seeders.</span></div>`
    : '<p class="muted small">Add your own torrent sites in <button class="linkish" data-t="tor-settings">Settings</button> and <b>Get magnet</b> finds it there for you.</p>';
  const typed = $('#magnet-in', box);
  const typing = typed && { text: typed.value, on: document.activeElement === typed, at: [typed.selectionStart, typed.selectionEnd] };
  const drawn = setHTML(box, `${cards}${finder}
    <div class="magnet-row"><input class="input" id="magnet-in" placeholder="Paste a magnet link (magnet:?xt=…)" autocomplete="off" spellcheck="false">
      ${data.torrents.length ? `<button class="btn btn-white btn-sm" data-t="add-magnet" data-how="add" title="Keep the one it has too: useful when one magnet has only some of the episodes">+ Add another</button>
        <button class="btn btn-ghost btn-sm" data-t="add-magnet" data-how="replace" title="Instead of the one it has (that one and what it downloaded go)">Replace</button>`
    : '<button class="btn btn-white btn-sm" data-t="add-magnet" data-how="add">Add</button>'}</div>
    <p class="muted small">Only the list of files is fetched now. An episode downloads when you play it, while you watch.</p>
    ${data.torrents.length ? `<div class="ol-row keep-magnet"><label class="check-line"><input type="checkbox" data-t="keep-magnet" ${item.keep_magnet ? 'checked' : ''}> Keep magnet connected</label>
      <button class="btn btn-ghost btn-sm danger" data-t="forget-magnet" title="Take the torrent off this title (what it downloaded goes too)">Remove magnet</button></div>` : ''}
    ${data.torrents.length ? `<label class="check-row keep-row"><input type="checkbox" data-t="tor-keep" ${data.keep ? 'checked' : ''}>
      <span><b>Keep downloaded episodes</b><br><span class="muted small">${data.keep ? 'Episodes stay on your computer after you watch them.'
    : `Off: an episode you watch to the end credits is deleted ${mins} minutes later. One you stop part way through is kept.`}</span></span></label>` : ''}`);
  if (drawn && typing?.text) {
    const input = $('#magnet-in', box);
    if (input) { input.value = typing.text; if (typing.on) { input.focus({ preventScroll: true }); input.setSelectionRange(...typing.at); } }
  }
}

async function deleteEpisodeFile(wrap, item, key) {
  const f = wrap.st.local?.by_episode?.[key];
  if (!f) return;
  const [s, n] = key.split(':').map(Number);
  const what = isSeries(item) ? epLabel({ season: s, episode: n }) : item.title;
  const ok = await confirmModal(f.torrent ? `Delete ${what}?` : `Move ${what} to the ${binName()}?`,
    f.torrent ? 'What\'s downloaded of it from the torrent is deleted, and it isn\'t downloaded again unless you play it.'
      : `${f.name} goes to the ${binName()}, so you can put it back if you need to.`, 'Delete');
  if (!ok) return;
  try {
    await api('POST', `/api/items/${item.id}/delete-file`, { path: f.path });
    toast(`Deleted ${what}`);
    await reload();
    loadLocal(wrap);
  } catch (err) { fail(err); }
}
const binName = () => (REMOTE ? "PC's " : '') + (S.status.platform === 'win32' ? 'Recycle Bin' : 'Trash');

async function torrentClick(wrap, item, btn) {
  const t = btn.dataset.t;
  const hash = btn.closest('[data-hash]')?.dataset.hash;
  try {
    if (t === 'torrents-window') { openTorrents(); return; }
    if (t === 'add-magnet') {
      const input = $('#magnet-in', wrap);
      const magnet = input.value.trim();
      if (!magnet) { input.focus(); toast('Paste a magnet link first'); return; }
      btn.disabled = true;
      btn.textContent = 'Adding…';
      const replace = btn.dataset.how === 'replace';
      await api('POST', `/api/items/${item.id}/torrents`, { magnet, replace });
      toast(replace ? 'Torrent replaced - getting its list of files…' : 'Magnet added - getting its list of files…');
      S.status.torrents = { ...(S.status.torrents || {}), count: (S.status.torrents?.count || 0) + 1 };
      renderNavButtons();
      input.value = '';                              // (added: not kept as one still being typed)
      const words = replace ? 'Replace' : wrap.st.torrents?.torrents?.length ? '+ Add another' : 'Add';
      await loadLocal(wrap);
      if (btn.isConnected) { btn.disabled = false; btn.textContent = words; }
    } else if (t === 'tor-keep') {
      await api('POST', `/api/items/${item.id}/torrent-keep`, { keep: btn.checked });
      await loadLocal(wrap);
    } else if (t === 'keep-magnet') {
      upsert(await api('PUT', `/api/items/${item.id}`, { keep_magnet: btn.checked }));
    } else if (t === 'forget-magnet') {
      if (!(await confirmModal('Delete the torrent connection?', `The torrent is taken off ${item.title}, and what it downloaded is deleted.`, 'Delete'))) return;
      for (const tor of wrap.st.torrents.torrents) await api('DELETE', `/api/torrents/${tor.hash}`);
      await loadLocal(wrap);
    } else if (t === 'tor-up' || t === 'tor-down') {
      await api('POST', `/api/torrents/${hash}/move`, { dir: t === 'tor-up' ? 'up' : 'down' });
      await loadLocal(wrap);
    } else if (t === 'tor-manage') openTorrents(hash);
    else if (t === 'tor-plan') openPlan(hash, () => loadLocal(wrap));
    else if (t === 'get-magnet') openFinder(item, () => loadLocal(wrap));
    else if (t === 'tor-settings') openSettings();
    else if (t === 'tor-pause') {
      const tor = wrap.st.torrents.torrents.find((x) => x.hash === hash);
      await api('POST', `/api/torrents/${hash}/pause`, { paused: !tor.paused });
      await loadLocal(wrap);
    } else if (t === 'tor-remove') {
      if (await removeTorrent(hash)) await loadLocal(wrap);
    }
  } catch (err) { fail(err); btn.disabled = false; if (t === 'add-magnet') btn.textContent = 'Add'; }
}

async function removeTorrent(hash) {
  const ok = await confirmModal('Remove this torrent?', 'It\'s taken off this title, and what it downloaded is deleted.', 'Remove');
  if (!ok) return false;
  await api('DELETE', `/api/torrents/${hash}`);
  toast('Torrent removed');
  await reload();
  return true;
}

/* ---- the Torrents window: every torrent and file, controlled by hand */

function openTorrents(focus = '') {
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${ICON.download || ''} Torrents</h2>
    <p class="sub">Everything your torrents are doing. Choose which files download (and how urgently), say which episode a file is, delete files, pause or remove a torrent.</p>
    <div class="tw-tools"><input class="input" id="tw-filter" type="search" placeholder="Filter files - name, episode, folder…" autocomplete="off" spellcheck="false">
      <label class="check-row small"><input type="checkbox" id="tw-videos"> <span>Videos only</span></label>
      <button class="btn btn-ghost btn-sm" type="button" data-tw="expand-all">Expand all</button>
      <button class="btn btn-ghost btn-sm" type="button" data-tw="collapse-all">Collapse all</button></div>
    <div id="tor-list"><div class="spinner"></div></div></div>`, 'torrents-modal');
  wrap.st = { focus, sig: '', open: new Set(focus ? [focus] : []), shut: new Set(), filter: '', videos: false, first: true };
  const redraw = () => { wrap.st.sig = ''; if (wrap.st.data) drawTorrents(wrap, wrap.st.data); };
  $('#tw-filter', wrap).addEventListener('input', (e) => { wrap.st.filter = e.target.value.trim().toLowerCase(); redraw(); });
  $('#tw-videos', wrap).addEventListener('change', (e) => { wrap.st.videos = e.target.checked; redraw(); });
  const tick = async () => {
    if (!wrap.isConnected) return;
    try {
      const data = await api('GET', '/api/torrents');
      if (wrap.isConnected) drawTorrents(wrap, data);
    } catch { /* try again */ }
    wrap.timer = setTimeout(tick, 1500);
  };
  tick();
  wrap.onClose = () => clearTimeout(wrap.timer);
  wrap.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-prio]');
    if (!sel) return;
    const [hash, index] = sel.dataset.prio.split('/');
    try { await api('POST', `/api/torrents/${hash}/files/${index}`, { priority: Number(sel.value) }); wrap.st.sig = ''; } catch (err) { fail(err); }
  });
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tw]');
    if (!b) return;
    const hash = b.closest('[data-hash]')?.dataset.hash;
    const index = b.closest('[data-file]')?.dataset.file;
    const act = b.dataset.tw;
    if (act === 'toggle') { if (wrap.st.open.has(hash)) wrap.st.open.delete(hash); else wrap.st.open.add(hash); redraw(); return; }
    if (act === 'dir') { const k = `${hash}/${b.dataset.dir}`; if (wrap.st.shut.has(k)) wrap.st.shut.delete(k); else wrap.st.shut.add(k); redraw(); return; }
    if (act === 'expand-all' || act === 'collapse-all') {
      wrap.st.open = new Set(act === 'expand-all' ? (wrap.st.data?.torrents || []).map((t) => t.hash) : []);
      wrap.st.shut.clear(); redraw(); return;
    }
    try {
      if (act === 'pause' || act === 'resume') await api('POST', `/api/torrents/${hash}/pause`, { paused: act === 'pause' });
      else if (act === 'folder') await api('POST', `/api/torrents/${hash}/folder`);
      else if (act === 'remove') { if (!(await removeTorrent(hash))) return; }
      else if (act === 'delete-file') {
        if (!(await confirmModal('Delete this file?', 'What\'s downloaded of it is deleted, and it stops downloading.', 'Delete'))) return;
        await api('POST', `/api/torrents/${hash}/files/${index}/delete`);
      } else if (act === 'episode') { await editTorrentEpisode(hash, Number(index), b.dataset.current || '', b.dataset.owner || ''); }
      else if (act === 'tor-plan') { openPlan(hash); return; }
      else if (act === 'open-title') { closeModal(wrap); openTitle(b.dataset.item); return; }
      wrap.st.sig = '';
      refreshOpenTitle();
    } catch (err) { fail(err); }
  });
}

function drawTorrents(wrap, data) {
  const list = $('#tor-list', wrap);
  if (!list) return;
  wrap.st.data = data;
  if (!data.available) { list.innerHTML = `<p class="muted">${esc(data.error)}</p>`; return; }
  if (!data.torrents.length) { list.innerHTML = '<p class="muted">No torrents yet. Paste a magnet link on a show\'s page, under "Stream from a torrent", or use Get magnet.</p>'; return; }
  const st = wrap.st;
  if (st.first) { st.first = false; if (data.torrents.length === 1) st.open.add(data.torrents[0].hash); }
  const sig = JSON.stringify([data.torrents.map((t) => [t.hash, t.paused, t.plan, t.files.map((f) => [f.priority, f.episode, f.item_id, f.override, f.complete, f.done > 0])]),
    st.filter, st.videos, [...st.open], [...st.shut]]);
  // Only the numbers change between updates, unless something was changed.
  if (sig === st.sig) {
    for (const t of data.torrents) {
      const card = list.querySelector(`[data-hash="${t.hash}"]`);
      if (!card) continue;
      $('.tw-state', card).textContent = TORRENT_STATE[t.state] || t.state;
      $('.tw-rates', card).textContent = torrentRates(t);
      $('.tw-bar i', card).style.width = `${t.wanted ? (t.wanted_done / t.wanted) * 100 : 0}%`;
      for (const f of t.files) {
        const row = card.querySelector(`[data-file="${f.index}"]`);
        if (!row) continue;
        $('.tw-fbar i', row).style.width = `${f.size ? (f.done / f.size) * 100 : 0}%`;
        $('.tw-pct', row).textContent = `${f.size ? Math.floor((f.done / f.size) * 100) : 0}%`;
      }
    }
    return;
  }
  st.sig = sig;
  const q = st.filter;
  const shown = (t, f) => (!st.videos || f.kind === 'video')
    && (!q || `${f.path} ${f.kind === 'video' ? fileLabel(t, f) : ''}`.toLowerCase().includes(q));
  const sorted = [...data.torrents].sort((a, b) => (b.hash === st.focus) - (a.hash === st.focus) || b.added - a.added);
  const fileRow = (t, f, name) => `<div class="tw-file ${f.priority ? '' : 'skipped'}" data-file="${f.index}">
        <select class="select tw-prio" data-prio="${esc(t.hash)}/${f.index}" title="Download this file?">
          ${[[0, 'Skip'], [1, 'Normal'], [4, 'High'], [7, 'Now']].map(([v, l]) => `<option value="${v}" ${f.priority === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span class="tw-kind ${f.kind}">${f.kind === 'video' ? '▶' : f.kind === 'subtitle' ? 'CC' : '•'}</span>
        <span class="tw-name" title="${esc(f.path)}">${twMark(name, q)}</span>
        <button class="tw-ep ${f.override ? 'set' : ''}" data-tw="episode" data-current="${esc(f.override || '')}" data-owner="${esc(f.item_id || t.item_id)}" title="Which title and episode is this?">${f.kind === 'video'
    ? (f.override === 'none' ? 'Not an episode' : fileLabel(t, f)) : ''}</button>
        <span class="tw-size">${fmtBytes(f.size)}</span>
        <span class="tw-fbar"><i style="width:${f.size ? (f.done / f.size) * 100 : 0}%"></i></span><span class="tw-pct">${f.size ? Math.floor((f.done / f.size) * 100) : 0}%</span>
        ${f.done > 0 ? `<button class="tw-del" data-tw="delete-file" title="Delete this file">${ICON.trash}</button>` : '<span></span>'}</div>`;
  // Files under their folders (the torrent's own top folder left out).
  const filesHTML = (t, files) => {
    const top = t.files.length > 1 && t.files.every((f) => f.path.includes('/')) && new Set(t.files.map((f) => f.path.split('/')[0])).size === 1;
    const groups = new Map();
    for (const f of files) {
      const parts = f.path.split('/').slice(top ? 1 : 0);
      const dir = parts.slice(0, -1).join('/');
      if (!groups.has(dir)) groups.set(dir, []);
      groups.get(dir).push([f, parts[parts.length - 1]]);
    }
    const dirs = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, undefined, { numeric: true }));
    return dirs.map((dir) => {
      const rows = groups.get(dir).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
      const shut = !q && st.shut.has(`${t.hash}/${dir}`);
      const size = rows.reduce((n, [f]) => n + f.size, 0);
      return `${dir && dirs.length > 0 ? `<button class="tw-dir ${shut ? 'shut' : ''}" type="button" data-tw="dir" data-dir="${esc(dir)}">
          <span class="tw-caret">▾</span>📁 <span class="tw-dir-name">${twMark(dir, q)}</span><span class="muted small">${rows.length} file${rows.length === 1 ? '' : 's'} · ${fmtBytes(size)}</span></button>` : ''}
        ${shut ? '' : `<div class="tw-group ${dir ? 'in-dir' : ''}">${rows.map(([f, name]) => fileRow(t, f, name)).join('')}</div>`}`;
    }).join('');
  };
  const cards = sorted.map((t) => {
    const files = t.files.filter((f) => shown(t, f));
    if ((q || st.videos) && t.files.length && !files.length && !(q && (t.name || '').toLowerCase().includes(q))) return '';
    const open = st.open.has(t.hash) || (q && files.length > 0);
    const vids = t.files.filter((f) => f.kind === 'video').length;
    return `<div class="tw-card ${t.hash === st.focus ? 'focus' : ''} ${open ? 'open' : ''}" data-hash="${esc(t.hash)}">
    <div class="tw-head"><button class="tw-toggle" type="button" data-tw="toggle" title="${open ? 'Hide' : 'Show'} its files"><span class="tw-caret">▾</span></button>
      <div class="tw-title"><b class="tw-tname">${twMark(t.name || 'Torrent', q)}</b>
      <div class="muted small">${t.title ? `For <button class="linkish" data-tw="open-title" data-item="${esc(t.item_id)}">${esc(t.title)}</button> · ` : ''}<span class="tw-state">${esc(TORRENT_STATE[t.state] || t.state)}</span> · <span class="tw-rates">${esc(torrentRates(t))}</span>${t.keep ? ' · keeps watched episodes' : ''}
        ${t.files.length ? ` · <button class="linkish" data-tw="toggle">${t.files.length} file${t.files.length === 1 ? '' : 's'}${vids && vids !== t.files.length ? ` (${vids} videos)` : ''}${(q || st.videos) && files.length !== t.files.length ? `, ${files.length} shown` : ''}</button>` : ''}</div>
      ${t.error ? `<div class="bad small">${esc(t.error)}</div>` : ''}${planLine(t, 'data-tw')}</div>
      <div class="btns"><button class="btn btn-ghost btn-sm" data-tw="${t.paused ? 'resume' : 'pause'}">${t.paused ? 'Resume' : 'Pause'}</button>
        <button class="btn btn-ghost btn-sm" data-tw="folder">Open folder</button>
        <button class="btn btn-ghost btn-sm" data-tw="remove">Remove</button></div></div>
    <div class="tw-bar"><i style="width:${t.wanted ? (t.wanted_done / t.wanted) * 100 : 0}%"></i></div>
    ${!t.files.length ? '<p class="muted small"><span class="spin-dot"></span> Getting the list of files from the people sharing it…</p>'
      : open ? `<div class="tw-files">${filesHTML(t, files)}</div>` : ''}
  </div>`;
  }).join('');
  list.innerHTML = cards || '<p class="muted">No files match.</p>';
  if (st.focus) { list.querySelector('.tw-card.focus')?.scrollIntoView({ block: 'nearest' }); st.focus = ''; }
}

// Text with what you filtered for highlighted.
function twMark(text, q) {
  if (!q) return esc(text);
  const i = text.toLowerCase().indexOf(q);
  return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
}

const torrentRates = (t) => [t.down ? `↓ ${fmtBytes(t.down)}/s` : '', t.up ? `↑ ${fmtBytes(t.up)}/s` : '',
  `${t.peers} peer${t.peers === 1 ? '' : 's'}${t.seeds ? ` (${t.seeds} sharing everything)` : ''}`].filter(Boolean).join(' · ');
const epKeyLabel = (key) => { const [s, e] = key.split(':').map(Number); return s === 0 ? `Special ${e}` : `S${s} E${e}`; };
// "Haikyuu!! Second Season · E5" when a pack's file is another title's.
function fileLabel(t, f) {
  if (!f.item_id) return t.plan?.status === 'ready' ? 'Not matched' : 'No episode';
  const ep = f.episode === 'film' ? '' : f.episode ? epKeyLabel(f.episode) : 'No episode';
  const other = f.item_id !== t.item_id || (t.plan?.titles || 0) > 1;
  return esc(other ? [f.item_title, ep.replace(/^S1 /, '')].filter(Boolean).join(' · ') : ep);
}
// Under a torrent: whether it's a pack spread over several titles.
function planLine(t, attr) {
  const p = t.plan || {};
  if (p.status === 'working') return '<div class="plan-line small"><span class="spin-dot"></span> Working out which title and episode each file is…</div>';
  if (p.status === 'failed') return `<div class="plan-line small muted">Couldn't check the files against MyAnimeList yet. <button class="linkish" ${attr}="tor-plan">Try again</button></div>`;
  if (p.status !== 'ready') return '';
  return `<div class="plan-line small">A pack of ${p.titles} title${p.titles === 1 ? '' : 's'} in your list${p.missing ? ` · <b>${p.missing} more not in your list</b>` : ''}
    <button class="btn btn-ghost btn-sm" ${attr}="tor-plan">What's matched to what…</button></div>`;
}

/* Get magnet: your own site searched for this anime, the best torrent found.
   One clear winner is added; when several are as good, you choose. */
// Get magnet: a show with more than one season on its page asks which (or the whole series) first.
async function openFinder(item, onAdded = () => {}, opts = {}) {
  const seasons = isSeries(item) && item.source !== 'mal' ? (item.seasons || []).filter((x) => (x.number || 0) > 0) : [];
  if (seasons.length > 1 && opts.season === undefined) {
    const w = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
      <h2>${ICON.search} Get magnet</h2><p class="sub">${esc(item.title)} - which season?</p>
      <div class="season-pick">${seasons.map((x) => `<button class="btn btn-ghost btn-sm" data-season="${x.number}">Season ${x.number}</button>`).join('')}</div>
      <div class="btns"><button class="btn btn-white btn-sm" data-season="all">The whole series</button></div></div>`);
    w.addEventListener('click', (e) => {
      const b = e.target.closest('[data-season]');
      if (!b) return;
      closeModal(w);
      openFinder(item, onAdded, { ...opts, season: b.dataset.season });
    });
    return;
  }
  let has = 0;
  try { has = ((await api('GET', `/api/items/${item.id}/torrents`)).torrents || []).length; } catch { /* none */ }
  openFinderWindow(item, onAdded, { ...opts, has });
}

function openFinderWindow(item, onAdded = () => {}, opts = {}) {
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${ICON.search} Get magnet</h2><p class="sub">${esc(item.title)}</p>
    <div id="finder-body"><div class="spinner"></div></div></div>`, 'finder-modal');
  m.st = { open: new Set(), seen: new Set() };
  const draw = (st) => {
    const body = $('#finder-body', m);
    if (!body) return;
    // While it works: what's found so far, best first, each one's check as it happens.
    const sig = JSON.stringify([st.running, st.stage, st.error, st.added, (st.choices || []).map((c) => [c.key, c.status, c.has, c.seeders, c.magnet ? 1 : 0, c.why]), [...m.st.open]]);
    clearTimeout(m.timer);
    if (st.running) m.timer = setTimeout(load, 600);
    if (sig === m.st.sig) return;
    m.st.sig = sig;
    if (st.running && !(st.choices || []).length) {
      body.innerHTML = `<div class="center finder-wait"><div class="spinner"></div><h3>${esc(st.stage || 'Working…')}</h3>
        <p class="muted small">Searching your site. Results show here as they're found, and each one's files are checked to make sure it really has every episode.</p></div>`;
      m.st.last = st;
      return;
    }
    const choices = st.choices || [];
    const added = st.added ? choices.find((c) => c.key === st.added.hash) : null;
    const card = (c, i) => {
      const cover = c.checked
        ? (c.complete ? `<span class="ok">✓ ${c.wanted > 1 ? `All ${c.wanted} episodes${c.season ? ` of season ${c.season}` : ''}` : item.format === 'movie' ? 'The film' : 'All of it'}</span>`
          : `<span class="bad">${c.has || 0} of ${c.wanted} episodes${c.season ? ` of season ${c.season}` : ''}</span>`)
          + (c.others ? ` <span class="muted">+ ${c.others} other title${c.others === 1 ? '' : 's'} of the series (only what you play downloads)</span>` : '')
          + (c.seasons?.length > 1 ? ` <span class="muted">· has seasons ${c.seasons[0]}-${c.seasons[c.seasons.length - 1]}</span>` : '')
        : c.status === 'page' ? '<span class="muted"><span class="spin-dot"></span> Reading its page for the magnet…</span>'
        : c.status === 'files' || c.status === 'queued' ? '<span class="muted"><span class="spin-dot"></span> Checking its files with the people sharing it…</span>'
        : '<span class="muted">Not checked: nobody sharing it answered in time</span>';
      const fresh = !m.st.seen.has(c.key);
      m.st.seen.add(c.key);
      return `<div class="fd-card ${fresh ? 'fresh' : ''} ${added && c.key === added.key ? 'chosen' : ''}" data-key="${esc(c.key)}">
        <div class="fd-name" title="${esc(c.name)}">${esc(c.name)}</div>
        <div class="fd-chips">${c.resolution ? `<span class="chip">${c.resolution === 2160 ? '4K' : `${c.resolution}p`}</span>` : ''}${c.bd ? '<span class="chip">Blu-ray</span>' : ''}${c.others ? '<span class="chip">Pack</span>' : c.pack ? '<span class="chip">Batch</span>' : ''}
          ${c.size ? `<span class="chip">${fmtBytes(c.size)}</span>` : ''}<span class="chip ${c.seeders ? '' : 'bad'}">${c.seeders == null ? '? seeders' : `${c.seeders} seeder${c.seeders === 1 ? '' : 's'}`}</span><span class="muted small">${esc(c.site)}</span></div>
        <div class="small">${cover}</div>
        ${c.why ? `<div class="muted small">AI: ${esc(c.why)}</div>` : ''}
        <div class="btns">${added && c.key === added.key ? '<span class="ok small">✓ Added</span>' : `<button class="btn ${i === 0 && !added && !st.running ? 'btn-white' : 'btn-ghost'} btn-sm" data-f="use" ${c.magnet ? '' : 'disabled'}>Use this one</button>`}
          ${c.files.length ? `<button class="btn btn-ghost btn-sm" data-f="files">${m.st.open.has(c.key) ? 'Hide' : 'See'} its ${c.files.length} files</button>` : ''}</div>
        ${m.st.open.has(c.key) ? `<div class="fd-files">${c.files.map((f) => `<div><span>${esc(f.path.split('/').slice(1).join('/') || f.path)}</span><span class="muted">${fmtBytes(f.size)}</span></div>`).join('')}</div>` : ''}
      </div>`;
    };
    const head = st.running ? `<div class="fd-working"><span class="spin-dot"></span> ${esc(st.stage || 'Working…')}<span class="muted small"> - you can pick one already</span></div>`
      : st.error ? `<div class="warn">${esc(st.error)}</div>`
      : added ? `<div class="fd-done"><b>Added the best one:</b> ${esc(added.name)}<div class="muted small">Its episodes are on this page now, matched like any torrent (with Season 2, films and OVAs going to their own titles). An episode downloads when you play it.</div></div>`
      : choices.length ? `<p class="muted">${choices.filter((c) => c.complete).length > 1 ? 'These are about as good as each other - choose one. Best first.' : 'None of them was clearly right - choose one, or none. Best first.'}${st.ai ? ` Compared by the app and ${esc(st.ai)}.` : ''}</p>` : '';
    body.innerHTML = `${head}
      ${choices.length ? `${added ? `<h4 style="margin-top:16px">Other options</h4>` : ''}<div class="fd-list">${choices.filter((c) => !added || c.key !== added.key).map(card).join('')}</div>` : ''}
      ${st.log?.length ? `<details class="fd-log small muted"><summary>What it did</summary>${st.log.map((x) => `<div>${esc(x)}</div>`).join('')}
        ${(st.searched || []).map((u) => `<div>${esc(u)}</div>`).join('')}</details>` : ''}
      ${st.running ? '' : '<div class="btns" style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-f="again">Search again</button></div>'}`;
    m.st.last = st;
  };
  const load = async () => {
    if (!m.isConnected) return;
    try { draw(await again(() => api('GET', `/api/items/${item.id}/find-torrent`))); } catch (err) { fail(err); }
  };
  m.onClose = () => clearTimeout(m.timer);
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    const key = b.closest('[data-key]')?.dataset.key;
    try {
      if (b.dataset.f === 'files') {
        if (m.st.open.has(key)) m.st.open.delete(key); else m.st.open.add(key);
        draw(m.st.last);
      } else if (b.dataset.f === 'use') {
        let how = '';
        if (opts.has) {
          // It has a magnet already: this one too, or instead?
          how = await new Promise((done) => {
            const q = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
              <h2>It has a magnet already</h2><p class="sub">Add this one as another magnet (each episode still plays from one of them), or use it instead?</p>
              <div class="btns"><button class="btn btn-white" data-h="add">+ Add as another</button><button class="btn btn-ghost" data-h="replace">Replace the old one</button></div></div>`);
            q.onClose = () => done('');
            q.addEventListener('click', (ev) => { const h = ev.target.closest('[data-h]'); if (h) { q.onClose = null; closeModal(q); done(h.dataset.h); } });
          });
          if (!how) return;
        }
        b.disabled = true;
        b.textContent = 'Adding…';
        const st = await api('POST', `/api/items/${item.id}/find-torrent/use`, { key, how });
        S.status.torrents = { ...(S.status.torrents || {}), count: (S.status.torrents?.count || 0) + 1 };
        renderNavButtons();
        toast('Torrent added - its episodes are on the page now');
        draw(st);
        onAdded();
      } else if (b.dataset.f === 'again') {
        m.st.seen = new Set();
        draw(await api('POST', `/api/items/${item.id}/find-torrent`, { season: opts.season || '' }));
      }
    } catch (err) { fail(err); b.disabled = false; }
  });
  api('POST', `/api/items/${item.id}/find-torrent`, { season: opts.season || '' }).then((st) => {
    draw(st);
  }).catch((err) => { fail(err); closeModal(m); });
  m.st.notify = true;
  // Added by itself: the page follows.
  const watchAdded = setInterval(() => {
    if (!m.isConnected) { clearInterval(watchAdded); return; }
    if (m.st.last && !m.st.last.running) {
      clearInterval(watchAdded);
      if (m.st.last.added) {
        S.status.torrents = { ...(S.status.torrents || {}), count: (S.status.torrents?.count || 0) + 1 };
        renderNavButtons();
        onAdded();
      }
    }
  }, 500);
}

/* A pack (a whole franchise in one torrent): each group of files and the
   MyAnimeList entry it went to, with why. Any group can be pointed elsewhere. */
function openPlan(hash, onChange = () => {}) {
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>What's matched to what</h2>
    <p class="sub">This torrent holds several seasons, films or OVAs. On MyAnimeList each of those is its own title, so each group of files was matched to its own entry (and its episodes renumbered to match). Change any group that's wrong.</p>
    <div id="plan-body"><div class="spinner"></div></div></div>`, 'plan-modal');
  const changed = () => { onChange(); refreshOpenTitle(); };
  const draw = (v) => {
    const body = $('#plan-body', m);
    if (!body) return;
    if (v.status !== 'ready') {
      body.innerHTML = v.status === 'working' || v.status === 'loading'
        ? '<p class="muted"><span class="spin-dot"></span> Still working it out… this takes a few seconds (up to a minute with AI).</p>'
        : `<p class="muted">${v.status === 'failed' ? `Couldn't work it out: ${esc(v.error)}` : 'This torrent is all one title - nothing to match.'}</p>
           <div class="btns"><button class="btn btn-white btn-sm" data-p="redo">Work it out again</button></div>`;
      if (v.status === 'working' || v.status === 'loading') m.timer = setTimeout(load, 2000);
      return;
    }
    const opts = (sel) => `<option value="">Not part of any title (skip)</option>${v.entries.map((e) => `<option value="${esc(e.source_id)}" ${e.source_id === sel ? 'selected' : ''}>${esc(e.title)} (${esc(e.media_type || e.kind)}${e.episodes ? `, ${e.episodes} ep` : ''}${e.year ? `, ${e.year}` : ''})${e.item_id ? '' : ' - not in your list'}</option>`).join('')}`;
    const missing = v.entries.filter((e) => v.missing.includes(e.source_id));
    body.innerHTML = `<p class="muted small">Matched by ${esc(v.by)}.</p>
      ${missing.length ? `<div class="plan-missing"><div><b>${missing.length} of these title${missing.length === 1 ? ' isn\'t' : 's aren\'t'} in your list yet</b>
        <div class="muted small">${missing.map((e) => esc(e.title)).join(' · ')}</div>
        <div class="muted small">Their files show up on them once they're added.</div></div>
        <button class="btn btn-white btn-sm" data-p="add">Add ${missing.length === 1 ? 'it' : 'them all'}</button></div>` : ''}
      <div class="plan-groups">${v.groups.map((g) => {
    const main = g.targets[0] || {};
    return `<div class="plan-group ${g.kind === 'extra' ? 'extra' : ''}" data-group="${esc(g.id)}">
        <div class="pg-head"><b>${esc(g.label)}</b><span class="muted small">${g.count} file${g.count === 1 ? '' : 's'}</span>
          ${g.kind === 'extra' ? '' : `<span class="pg-by ${g.by}">${g.by === 'ai' ? 'AI' : g.by === 'you' ? 'You' : 'Rules'}${g.sure ? '' : ' · unsure'}</span>`}</div>
        <div class="muted small pg-sample" title="${esc(g.sample.join('\n'))}">${esc(g.sample[0] || '')}</div>
        ${g.kind === 'extra' ? '<div class="muted small">Openings, endings and other extras aren\'t episodes.</div>' : `
        <div class="pg-to">${g.targets.map((t) => t.source_id
    ? `<div>→ <b>${esc(t.title)}</b>${t.first ? ` <span class="muted">episode${t.first === t.last ? ` ${t.first}` : `s ${t.first}-${t.last}`}</span>` : ''}${t.item_id ? '' : ' <span class="tag">not in your list</span>'}</div>`
    : '<div class="muted">→ not part of any title</div>').join('')}</div>
        <div class="muted small pg-why">${esc(g.why)}</div>
        <label class="field pg-change"><span>Change to</span><select class="select" data-pg="${esc(g.id)}">${opts(main.source_id || '')}</select></label>`}
      </div>`;
  }).join('')}</div>
      <div class="btns"><button class="btn btn-ghost btn-sm" data-p="redo">Work it all out again${(S.status.ai || []).length ? ' (with AI)' : ''}</button></div>`;
  };
  const load = async () => {
    if (!m.isConnected) return;
    try { draw(await again(() => api('GET', `/api/torrents/${hash}/plan`))); } catch (err) { fail(err); }
  };
  m.onClose = () => clearTimeout(m.timer);
  m.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-pg]');
    if (!sel) return;
    try { draw(await api('POST', `/api/torrents/${hash}/plan`, { group: sel.dataset.pg, source_id: sel.value || null })); changed(); } catch (err) { fail(err); }
  });
  m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    b.disabled = true;
    try {
      if (b.dataset.p === 'add') {
        b.textContent = 'Adding…';
        const v = await api('POST', `/api/torrents/${hash}/plan/add`, {});
        if (v.added) toast(`Added ${v.added} title${v.added === 1 ? '' : 's'} to your list`);
        if (v.failed?.length) toast(`Some couldn't be added: ${v.failed.join('; ')}`, 'bad');
        await reload();
        draw(v);
      } else if (b.dataset.p === 'redo') {
        b.textContent = 'Working it out…';
        draw(await api('POST', `/api/torrents/${hash}/plan/redo`, {}));
      }
      changed();
    } catch (err) { fail(err); b.disabled = false; }
  });
  load();
}

async function editTorrentEpisode(hash, index, current, owner = '') {
  return new Promise((resolve) => {
    const [cs, ce] = current && current.includes(':') ? current.split(':') : ['1', ''];
    const titles = S.items.filter((i) => isSeries(i) || i.id === owner).sort((a, b) => a.title.localeCompare(b.title));
    const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
      <h2>Which episode is this file?</h2>
      <label class="field"><span>Title</span><select class="select" id="te-item">${titles.map((i) => `<option value="${esc(i.id)}" ${i.id === owner ? 'selected' : ''}>${esc(i.title)}</option>`).join('')}</select></label>
      <div class="mv-row"><label class="field"><span>Season</span><input class="input" id="te-s" type="number" min="0" value="${esc(cs)}" style="width:90px"></label>
        <label class="field"><span>Episode</span><input class="input" id="te-e" type="number" min="1" value="${esc(ce)}" style="width:110px"></label></div>
      <div class="btns" style="margin-top:16px"><button class="btn btn-white" data-x="set">Save</button>
        <button class="btn btn-ghost" data-x="auto">Work it out from the name</button>
        <button class="btn btn-ghost" data-x="none">Not an episode</button></div></div>`, 'move-modal');
    m.onClose = () => resolve();
    m.addEventListener('click', async (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (!x) return;
      const episode = x === 'auto' ? null : x === 'none' ? 'none' : `${Number($('#te-s', m).value) || 0}:${Number($('#te-e', m).value) || 1}`;
      try { await api('POST', `/api/torrents/${hash}/files/${index}`, { episode, item_id: $('#te-item', m).value || null }); closeModal(m); } catch (err) { fail(err); }
    });
  });
}

// "8 of 24 episodes on your PC · missing 9-24"
function drawEpisodeSummary(wrap, item, available, streamable = new Set()) {
  const box = $('#ep-summary', wrap);
  if (!box) return;
  const seasons = item.seasons.filter((x) => x.number > 0 && x.episodes);
  const total = seasons.reduce((n, x) => n + x.episodes, 0) || item.episodes_total || 0;
  const have = [...available].filter((k) => !k.startsWith('0:')).length;
  const canStream = [...streamable].filter((k) => !k.startsWith('0:')).length;
  const streamNote = canStream ? ` · <span class="stream-note">${canStream} more can stream from the torrent</span>` : '';
  if (!have && canStream) { box.innerHTML = `<div class="ep-summary">${canStream} episode${canStream === 1 ? '' : 's'} can stream from the torrent</div>`; return; }
  if (!have || !total) { box.innerHTML = ''; return; }
  if (have >= total) { box.innerHTML = `<div class="ep-summary ok">${ICON.check} All ${total} episodes are on your ${pcName()}</div>`; return; }
  const missing = [];
  for (const x of seasons.length ? seasons : [{ number: 1, episodes: total }]) {
    let start = null;
    for (let n = 1; n <= x.episodes + 1; n++) {
      const gap = n <= x.episodes && !available.has(`${x.number}:${n}`);
      if (gap && start === null) start = n;
      if (!gap && start !== null) {
        const label = start === n - 1 ? `${start}` : `${start}-${n - 1}`;
        missing.push(seasons.length > 1 ? `S${x.number} ${label}` : label);
        start = null;
      }
    }
  }
  box.innerHTML = `<div class="ep-summary"><b>${have} of ${total} episodes</b> on your ${pcName()}
    <span class="muted">· missing ${esc(missing.slice(0, 12).join(', '))}${missing.length > 12 ? '…' : ''}</span>${streamNote}</div>`;
}

// "From the same folder": films, OVAs, specials and extras next to this title's files (in Extra stuff).
function familyHTML(fam) {
  return (fam.titles.length ? `<div class="family-titles">${fam.titles.map((t) => `<button class="family-title" data-open-title="${esc(t.id)}">
      ${t.poster ? `<img src="${esc(t.poster)}" alt="" loading="lazy">` : '<span class="rel-ph"></span>'}
      <span><b>${esc(t.title)}</b><small>${esc(kindName(t) || t.kind)} · ${t.files} file${t.files === 1 ? '' : 's'}</small></span></button>`).join('')}</div>` : '')
    + (fam.files.length ? `<div class="extras">${fam.files.map((v, i) => `<div class="extra-tile family-file">
      <button class="extra-play" data-family-play="${i}" title="Play">${ICON.play}</button>
      <span class="extra-name">${esc(v.kind === 'extra' ? extraLabel(v) : v.kind === 'episode' ? 'Not sorted yet' : kindName({ media_kind: v.kind }) || v.kind)}</span>
      <small title="${esc(v.rel)}">${esc(v.name)} <button class="linkish" data-family-move="${i}">Sort…</button></small></div>`).join('')}</div>` : '');
}

// Every file connected to a title, each one movable.
function openTitleFiles(item, local) {
  const files = [...(local?.videos || []), ...(local?.extras || [])];
  const what = (v) => (v.kind === 'extra' ? 'Extra' : v.episodes?.length ? `S${v.season ?? 1} E${v.episodes.join(', E')}` : kindName({ media_kind: v.kind }) || 'File');
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Files for ${esc(item.title)}</h2><p class="sub">Every file connected to this title. Move any that are in the wrong place.</p>
    <div class="file-rows">${files.map((v, i) => `<div class="file-row"><span class="file-what">${esc(what(v))}</span>
      <span class="file-name" title="${esc(v.path)}">${esc(v.name)}</span>
      ${v.dl ? `<button class="btn btn-sm btn-ghost" data-file="${i}">Move…</button>` : '<span class="muted small">this title\'s own folder</span>'}</div>`).join('') || '<p class="muted">No files.</p>'}</div></div>`, 'files-modal');
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('[data-file]');
    if (b) openMoveFile(item, files[Number(b.dataset.file)], () => closeModal(wrap));
  });
}

// Move one file: to another title or episode, out of its title, or ignore it.
// Your downloads folder as you'd browse it, showing only the videos no title plays from
// (not matched to a title, not in a title's own folder, not a torrent's): you took them out,
// told the app to ignore them, or it couldn't tell what they are. Link them again: the app
// (with your AI helper) works out what they are, or you choose.
async function openExtraFiles() {
  const withAi = (S.status.ai || []).length ? 'AI' : 'the app';
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Extra files</h2>
    <p class="sub">Your downloads folder, showing only the videos no title plays from. Link them again: let ${withAi === 'AI' ? 'the app and your AI helper' : 'the app'} work out what they are, or choose yourself.</p>
    <div class="btns xf-top"></div>
    <div class="xf-tree"><div class="spinner"></div></div></div>`, 'xf-modal');
  const tree = $('.xf-tree', wrap);
  let files = [];
  const open = new Set(wrap.st?.open || []);
  const draw = async () => {
    let d;
    try { d = await api('GET', '/api/library/extra'); } catch (e) { fail(e); return; }
    if (!wrap.isConnected) return;
    files = d.files;
    $('.xf-top', wrap).innerHTML = files.length
      ? `<button class="btn btn-white btn-sm" data-xf="ai-all">✨ Link all ${files.length} with ${withAi}</button>` : '';
    if (!files.length) { tree.innerHTML = '<p class="muted">Every video in your downloads folder is used by a title.</p>'; return; }
    // The folders, as they are on disk, with the files in each.
    const root = { dirs: {}, files: [] };
    files.forEach((f, i) => {
      const parts = f.rel.split('/');
      let node = root;
      parts.slice(0, -1).forEach((p) => { node = node.dirs[p] = node.dirs[p] || { dirs: {}, files: [] }; });
      node.files.push(i);
    });
    const count = (node) => node.files.length + Object.values(node.dirs).reduce((n, x) => n + count(x), 0);
    const all = (node) => [...node.files, ...Object.values(node.dirs).flatMap(all)];
    const row = (i) => {
      const f = files[i];
      return `<div class="xf-row"><div class="xf-name">🎞️ <b title="${esc(f.rel)}">${esc(f.name)}</b>
          <div class="muted small">${esc(f.why)}${f.size ? ` · ${fmtBytes(f.size)}` : ''}</div></div>
        <div class="btns"><button class="btn btn-ghost btn-sm" data-xf="ai" data-i="${i}">✨ Link with ${withAi}</button>
          <button class="btn btn-ghost btn-sm" data-xf="choose" data-i="${i}">Choose…</button></div></div>`;
    };
    const folder = (name, node, path) => `<details class="xf-dir" data-path="${esc(path)}" ${open.has(path) ? 'open' : ''}>
        <summary><span class="xf-dir-name">📁 ${esc(name)}</span><span class="muted small">${count(node)} file${count(node) === 1 ? '' : 's'}</span>
          <button class="btn btn-ghost btn-sm" data-xf="ai-dir" data-rels="${esc(JSON.stringify(all(node).map((i) => files[i].rel)))}">✨ Link these</button></summary>
        <div class="xf-in">${branch(node, path)}</div></details>`;
    const branch = (node, path) => Object.keys(node.dirs).sort((a, b) => a.localeCompare(b))
      .map((name) => folder(name, node.dirs[name], path ? `${path}/${name}` : name)).join('')
      + node.files.map(row).join('');
    tree.innerHTML = `<div class="xf-root muted small">📂 ${esc(d.folder || 'Downloads')}</div>${branch(root, '')}`;
  };
  tree.addEventListener('toggle', (e) => {
    const dir = e.target.closest('.xf-dir');
    if (!dir) return;
    if (dir.open) open.add(dir.dataset.path); else open.delete(dir.dataset.path);
  }, true);
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-xf]');
    if (!b) return;
    if (b.closest('summary')) e.preventDefault();             // (a button on a folder's line: not opening it)
    const f = files[Number(b.dataset.i)];
    try {
      if (b.dataset.xf === 'choose') { openMoveFile(null, f, draw); return; }
      const rels = b.dataset.xf === 'ai-all' ? files.map((x) => x.rel)
        : b.dataset.xf === 'ai-dir' ? JSON.parse(b.dataset.rels) : [f.rel];
      if (!rels.length) return;
      S.library = await api('POST', '/api/library/extra/ai', { rels });
      toast(`Linking ${rels.length} file${rels.length === 1 ? '' : 's'} - what's still unclear waits in Sort your downloads`);
      setTimeout(draw, 2500);
    } catch (err) { fail(err); }
  });
  draw();
}

function openMoveFile(item, file, done) {
  const titles = [...S.items].sort((a, b) => a.title.localeCompare(b.title));
  const ep = file.episodes?.[0] || '';
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Move this file</h2><p class="q-files">${esc(file.rel || file.name)}</p>
    <label class="field"><span>It belongs to</span><select class="select" id="mv-title">
      ${titles.map((t) => `<option value="${esc(t.id)}" ${item && t.id === item.id ? 'selected' : ''}>${esc(t.title)} (${TYPE_ONE[t.type]})</option>`).join('')}</select></label>
    <div class="mv-row"><label class="field"><span>It is</span><select class="select" id="mv-kind">
        ${[['episode', 'An episode'], ['ova', 'An OVA'], ['special', 'A special'], ['movie', 'A film'], ['extra', 'An extra (opening, ending…)']]
    .map(([k, l]) => `<option value="${k}" ${(file.kind || 'episode') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field mv-ep"><span>Season</span><input class="input q-num" id="mv-season" type="number" min="0" value="${file.season ?? 1}"></label>
      <label class="field mv-ep"><span>Episode</span><input class="input q-num" id="mv-episode" type="number" min="1" value="${ep}"></label></div>
    <div class="btns"><button class="btn btn-red" data-mv="move">Move it</button>
      <button class="btn btn-ghost" data-mv="unsorted" title="Back to Sort your downloads; Sort now leaves it to you">Take it out - I'll sort it later</button>
      <button class="btn btn-ghost" data-mv="ignore">Ignore this file</button></div></div>`, 'move-modal');
  const showEp = () => $$('.mv-ep', wrap).forEach((el) => el.classList.toggle('hidden', !['episode', 'ova', 'special'].includes($('#mv-kind', wrap).value)));
  $('#mv-kind', wrap).addEventListener('change', showEp);
  showEp();
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-mv]')?.dataset.mv;
    if (!a) return;
    const kind = $('#mv-kind', wrap).value;
    const body = a === 'move'
      ? { rel: file.rel, item: $('#mv-title', wrap).value, kind,
        season: ['episode', 'ova', 'special'].includes(kind) ? Number($('#mv-season', wrap).value) : null,
        episode: ['episode', 'ova', 'special'].includes(kind) ? Number($('#mv-episode', wrap).value) || null : null }
      : { rel: file.rel, item: a };
    try {
      S.library = await api('POST', '/api/library/route', body);
      closeModal(wrap);
      if (done) done();
      await reload();
      $$('#modal-root .overlay').forEach((o) => { if (o.dataset.itemId && o.st) loadLocal(o); });
      toast(a === 'move' ? 'Moved' : a === 'ignore' ? 'That file will be ignored' : 'Taken out - it\'s waiting in Sort your downloads');
    } catch (err) { fail(err); }
  });
}

// Extra stuff, folded away: what the title's torrents downloaded that isn't one of
// its episodes (every folder can be opened), and for your own downloads the
// openings, endings, films, OVAs and other files in the same folder as its files.
function torrentExtras(wrap, item) {
  const out = [];
  for (const t of wrap.st.torrents?.torrents || []) {
    const files = t.files.filter((f) => !f.episode && (f.complete || f.done > 0)
      && (f.item_id === item.id || (!f.item_id && t.item_id === item.id)));
    if (files.length) out.push({ t, files });
  }
  return out;
}

function fileTreeHTML(t, files) {
  const root = { dirs: {}, files: [] };
  for (const f of files) {
    const parts = f.path.split(/[\\/]/);
    let node = root;
    for (const d of parts.slice(0, -1)) node = node.dirs[d] = node.dirs[d] || { dirs: {}, files: [] };
    node.files.push(f);
  }
  const fileRow = (f) => `<div class="xs-file"><span class="xs-kind">${f.kind === 'video' ? (f.complete ? ICON.play : ICON.download) : ICON.file}</span>
      <span class="xs-name" title="${esc(f.path)}">${esc(f.path.split(/[\\/]/).pop())}</span><small class="muted">${fmtBytes(f.size)}${f.complete ? '' : ` · ${Math.floor((f.done / (f.size || 1)) * 100)}%`}</small>
      ${f.kind === 'video' && f.complete ? `<button class="btn btn-ghost btn-sm" data-tx-play="${esc(t.hash)}:${f.index}">Play</button>` : ''}</div>`;
  const node = (n, depth) => Object.entries(n.dirs).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([name, d]) => {
    const count = (function c(x) { return x.files.length + Object.values(x.dirs).reduce((k, y) => k + c(y), 0); })(d);
    return `<details class="xs-dir" ${depth < 1 ? 'open' : ''}><summary>${ICON.folder}<span>${esc(name)}</span><small class="muted">${count}</small></summary>
      <div class="xs-in">${node(d, depth + 1)}</div></details>`;
  }).join('') + n.files.map(fileRow).join('');
  return node(root, 0);
}

function drawExtras(wrap) {
  const body = $('#extra-body', wrap);
  if (!body) return;
  const item = findItem(wrap.dataset.itemId);
  const local = wrap.st.local || {};
  const extras = local.extras || [];
  const fam = local.family || { titles: [], files: [] };
  const tor = torrentExtras(wrap, item);
  const torCount = tor.reduce((n, x) => n + x.files.length, 0);
  const total = extras.length + fam.titles.length + fam.files.length + torCount;
  $('#extra-section', wrap)?.classList.toggle('hidden', !total);
  if (!total) return;
  $('#extra-count', wrap).textContent = `${total} thing${total === 1 ? '' : 's'}`;
  const parts = [];
  if (tor.length) {
    parts.push(`<div class="xs-group"><h5>From the torrent <span class="muted small">downloaded, not one of the episodes</span></h5>
      ${tor.map(({ t, files }) => `<div class="xs-torrent"><div class="xs-tname">${ICON.download}<b title="${esc(t.name)}">${esc(t.name || 'Torrent')}</b>
        <button class="btn btn-ghost btn-sm" data-tx-folder="${esc(t.hash)}">Open folder</button></div>${fileTreeHTML(t, files)}</div>`).join('')}</div>`);
  }
  if (extras.length) {
    parts.push(`<div class="xs-group"><h5>Openings, endings & trailers</h5><div class="extras">${extras.map((v, i) => `<button class="extra-tile" data-extra="${i}" style="--i:${i}">
      <span class="extra-play">${ICON.play}</span><span class="extra-name">${esc(extraLabel(v))}</span>
      <small>${esc(v.rel)}</small></button>`).join('')}</div></div>`);
  }
  if (fam.titles.length || fam.files.length) {
    parts.push(`<div class="xs-group"><h5>In the same folder <span class="muted small">films, OVAs, specials and other files next to this title's files</span></h5>${familyHTML(fam)}</div>`);
  }
  setHTML(body, parts.join(''));
  $('#extra-stuff', wrap).ontoggle = (e) => { wrap.st.extraOpen = e.target.open; };
}

function extraLabel(v) {
  const stem = v.name.replace(/\.[^.]+$/, '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[._]/g, ' ');
  const m = stem.match(/\b(?:nc)?(op|ed)\s*(\d*)\b/i);
  if (/creditless\s+opening|\bncop\b/i.test(stem) || (m && m[1].toLowerCase() === 'op')) return `Opening ${m && m[2] ? m[2] : ''}`.trim();
  if (/creditless\s+ending|\bnced\b/i.test(stem) || (m && m[1].toLowerCase() === 'ed')) return `Ending ${m && m[2] ? m[2] : ''}`.trim();
  if (/\bpv\b|trailer|teaser|promo/i.test(stem)) return 'Trailer';
  if (/preview/i.test(stem)) return 'Preview';
  if (/menu/i.test(stem)) return 'Menu';
  return stem.replace(/\s+/g, ' ').trim();
}

async function drawEpisodes(wrap) {
  const item = findItem(wrap.dataset.itemId);
  const list = $('#ep-list', wrap);
  const picker = $('#ep-picker', wrap);
  if (!list) return;
  const st = wrap.st;
  const seasons = item.seasons.length ? item.seasons : [{ number: 1, episodes: item.episodes_total || 0 }];
  if (!seasons.some((s) => s.number === st.season)) st.season = seasons[0].number;
  const season = seasons.find((s) => s.number === st.season);
  let count = season.episodes;
  const files0 = st.local?.by_episode || {};
  const available = new Set(Object.keys(files0).filter((k) => !files0[k].stream));
  const streamable = new Set(Object.keys(files0).filter((k) => files0[k].stream));
  if (!count) {
    // Unknown episode count (still airing): what's out and the next one, else what's on disk or
    // the progress (and, knowing nothing, a dozen).
    const onDisk = [...available, ...streamable].filter((k) => k.startsWith(`${st.season}:`)).map((k) => Number(k.split(':')[1]));
    const out = item.aired != null ? item.aired + (item.next_air ? 1 : 0) : 0;
    count = Math.max(item.progress.season === st.season ? item.progress.episode : 0, ...onDisk, out || (onDisk.length ? 0 : 12), 1);
  }
  const PAGE = 100;
  const pages = Math.ceil(count / PAGE);
  if (st.page >= pages) st.page = 0;

  const newPicker = setHTML(picker, `${seasons.length > 1 ? `<select class="select" id="season-sel">${seasons.map((s) => `<option value="${s.number}" ${s.number === st.season ? 'selected' : ''}>${seasonName(s.number)}</option>`).join('')}</select>` : ''}
    ${pages > 1 ? `<select class="select" id="page-sel">${Array.from({ length: pages }, (_, i) => `<option value="${i}" ${i === st.page ? 'selected' : ''}>Episodes ${i * PAGE + 1}-${Math.min(count, (i + 1) * PAGE)}</option>`).join('')}</select>` : ''}`);
  if (newPicker) {
    $('#season-sel', picker)?.addEventListener('change', (e) => { st.season = Number(e.target.value); st.page = 0; drawEpisodes(wrap); });
    $('#page-sel', picker)?.addEventListener('change', (e) => { st.page = Number(e.target.value); drawEpisodes(wrap); });
  }

  // TMDB has episode names and pictures (and air dates) for shows from it.
  let details = null;
  if (item.tmdb_ref && item.tmdb_ref.startsWith('tv/') && (item.type === 'tv' || item.source === 'tmdb')) {
    details = st.seasons[st.season];
    if (details === undefined) {
      st.seasons[st.season] = null;
      api('GET', `/api/items/${item.id}/season/${st.season}`)
        .then((d) => { st.seasons[st.season] = d.episodes; if (wrap.isConnected) drawEpisodes(wrap); })
        .catch(() => { st.seasons[st.season] = []; });
    }
  }
  const byNum = {};
  (details || []).forEach((d) => { byNum[d.number] = d; });
  const p = item.progress;
  const files = st.local?.by_episode || {};
  const someHere = available.size > 0;
  drawEpisodeSummary(wrap, item, available, streamable);
  const rows = [];
  for (let n = st.page * PAGE + 1; n <= Math.min(count, (st.page + 1) * PAGE); n++) {
    const d = byNum[n];
    const key = `${st.season}:${n}`;
    // (Specials - season 0 - aren't watched by being before season 1)
    const watched = st.season > 0 && (st.season < p.season || (st.season === p.season && n < p.episode));
    const current = st.season === p.season && n === p.episode;
    const tf = files0[key]?.torrent;
    const air = episodeOut(item, st.season, n, d);
    const tags = [
      air.out ? '' : `<span class="tag tag-soon" title="Not out yet">${air.when ? `Airs ${esc(fmtAirDay(air.when))}` : 'Not out yet'}</span>`,
      current ? '<span class="tag tag-next">UP NEXT</span>' : '',
      available.has(key) ? `<span class="tag tag-pc">ON ${pcName().toUpperCase()}${tf ? ' · TORRENT' : ''}</span>`
        : streamable.has(key) ? `<span class="tag tag-stream" title="Plays from the torrent while it downloads">STREAM${tf && tf.progress > 0 ? ` · ${Math.round(tf.progress * 100)}%` : ''}</span>`
          : someHere ? '<span class="tag tag-missing">Not downloaded</span>' : '',
      watched ? '<span class="tag tag-done">✓ Watched</span>' : '',
      st.subs?.saved?.[key] ? `<span class="tag tag-cc" title="Subtitles: ${esc(st.subs.saved[key])}">CC</span>` : '',
      st.links?.episodes?.[key] ? `<span class="tag tag-link" title="Linked: ${esc(st.links.episodes[key].page)} (right-click to change)">🔗 ${esc(st.links.episodes[key].site_name)}</span>` : '',
      current ? '' : '<button class="ep-set" title="Make this the next episode">Set as next</button>',
    ].join('');
    // Where you stopped, if you're partway through it.
    const at = savedPos(item, { season: st.season, episode: n });
    const f = files[key];
    const bar = (at ? `<div class="ep-bar" title="Stopped at ${fmtTime(at.pos)}"><i style="width:${at.dur ? Math.min(100, (at.pos / at.dur) * 100).toFixed(1) : 0}%"></i></div>
      <div class="small muted">Stopped at ${fmtTime(at.pos)}${at.dur ? ` of ${fmtTime(at.dur)}` : ''}</div>` : '')
      + (f ? `<div class="ep-file" title="${f.stream ? 'In the torrent' : esc(f.path)}"><span>${esc(f.name)}</span>${f.rel ? `<button class="ep-move" data-move="${esc(key)}" title="This file is in the wrong place? Move it">Move…</button>` : ''}
        ${f.torrent && !f.torrent.complete ? `<button class="ep-move" data-whole="${esc(key)}" title="Download this episode whole now, without playing it (faster than while streaming). It's deleted like the others unless Keep downloaded episodes is ticked">⤓ Download</button>` : ''}
        ${!f.stream || (f.torrent && f.torrent.progress > 0) ? `<button class="ep-move ep-del" data-del="${esc(key)}" title="${f.torrent ? 'Delete what\'s downloaded of this episode' : 'Move this file to the Recycle Bin / Trash'}">${ICON.trash}</button>` : ''}</div>` : '');
    if (d) {
      rows.push(`<div class="ep ${current ? 'current' : ''} ${watched ? 'watched' : ''} ${air.out ? '' : 'unaired'}" tabindex="0" data-ep="${key}" ${air.out ? '' : `data-unaired="${esc(air.when || '')}"`}>
        <div class="ep-num">${n}</div>
        ${d.still ? `<img class="ep-thumb" src="${esc(d.still)}" alt="" loading="lazy">` : `<div class="ep-thumb">${ICON.play}</div>`}
        <div><div class="ep-title">${esc(d.name || `Episode ${n}`)}${d.runtime ? `<small>${d.runtime}m</small>` : ''}</div>
          <div class="ep-desc">${esc(d.overview)}</div>${bar}</div>
        <div class="ep-tags">${tags}${epMore(key, n)}</div></div>`);
    } else {
      rows.push(`<div class="ep compact ${current ? 'current' : ''} ${watched ? 'watched' : ''} ${air.out ? '' : 'unaired'}" tabindex="0" data-ep="${key}" ${air.out ? '' : `data-unaired="${esc(air.when || '')}"`}>
        <div class="ep-num">${n}</div><div><div class="ep-title">Episode ${n}</div>${bar}</div><div class="ep-tags">${tags}${epMore(key, n)}</div></div>`);
    }
  }
  const on = list.contains(document.activeElement) ? document.activeElement.closest('.ep')?.dataset.ep : '';
  if (setHTML(list, rows.join('')) && on) $(`.ep[data-ep="${on}"]`, list)?.focus({ preventScroll: true });
}

// An episode row with the keyboard: Enter plays it (as a click does).
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches?.('.ep[data-ep]')) return;
  e.preventDefault();
  e.target.click();
});

const epMore = (key, n) => `<button class="ep-more" type="button" data-epmore="${esc(key)}" aria-label="More for episode ${n}">⋯</button>`;

// Whether an episode of a show still airing is out: {out, when} - when: the day it airs (its own
// air date from TMDB, or the show's next episode's), "" when that isn't known.
function episodeOut(item, season, n, detail) {
  const today = new Date();
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (detail && detail.air_date) return { out: detail.air_date <= ymd(today), when: detail.air_date };
  const next = item.next_air;
  const nextDay = next ? (next.at ? ymd(new Date(next.at * 1000)) : next.date || '') : '';
  const isNext = next && (next.s || 1) === season && next.e === n;
  if (item.source === 'mal' && item.aired != null && next) {
    if (n <= item.aired) return { out: true, when: '' };
    return { out: false, when: isNext ? nextDay : '' };
  }
  const last = item.last_air;
  if (last && next) {
    const after = season > (last.s || 1) || (season === (last.s || 1) && n > last.e);
    if (after) return { out: false, when: isNext ? nextDay : '' };
  }
  return { out: true, when: '' };
}
// "Fri 3 Jan" (and the year when it isn't this one).
function fmtAirDay(day) {
  const d = new Date(`${String(day).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return String(day);
  const opts = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(undefined, opts);
}

/* ========================================================== watch flow */

async function chooseFolder(item) {
  let path = '';
  try {
    ({ path } = await browse({
      kind: 'folder', initial: item.local_folder,
      title: `Choose the folder with ${item.title}`,
    }));
  } catch (e) {
    path = await promptModal({ title: `Folder for ${item.title}`, label: `${e.message}. Paste the folder path:`, placeholder: 'D:\\Anime\\Frieren' });
  }
  if (!path) return null;
  try {
    const updated = await api('PUT', `/api/items/${item.id}`, { local_folder: path });
    upsert(updated);
    render(); refreshOpenTitle();
    toast('Folder saved - it will be remembered');
    return updated;
  } catch (e) { fail(e); return null; }
}

// Watch now, as "Play this with" says on the title's page. "Use anything": the
// file on your computer plays straight away; else the torrent's episode streams
// straight away; else, with both your video sites and streaming services, you
// choose (with only one of them, that one is used). Nothing set up: you choose.
function openWatch(item, ep, { player = '', how = '', site = '' } = {}) {
  // (one play at a time: a second click while it's getting ready isn't a second play)
  if ($$('#modal-root .watch-modal').some((m) => m.closest('.overlay')?.st?.id === item.id)) return;
  const wrap = openModal('', 'watch-modal');
  wrap.st = { id: item.id, ep: ep ? { ...ep } : { ...item.progress }, player, how, site };
  decideWatch(wrap);
}

async function decideWatch(wrap) {
  const item = findItem(wrap.st.id);
  const what = whatLabel(wrap);
  // Only the first time: going Back (or picking another episode) in the window offers everything.
  const first = !wrap.st.decided;
  wrap.st.decided = true;
  const how = wrap.st.player === 'vlc' ? 'file' : first ? (wrap.st.how || item.play_with || '') : '';
  if (how === 'scraped' && videoSites(item).length) { playScraped(wrap, { site: wrap.st.site }); return; }
  if (how === 'scraped-browser' && videoSites(item).length) { playScraped(wrap, { site: wrap.st.site, browser: true }); return; }
  if (how === 'online') { watchOnline(wrap, { service: item.online_service || '' }); return; }
  watchBody(wrap, `<div class="center"><div class="spinner"></div><p class="muted">Getting ${esc(what)} ready…</p></div>`);
  let info = null;
  try { info = await fetchLocal(wrap); } catch { /* choose below */ }
  if (!wrap.isConnected) return;
  const t = info?.target;
  const local = t && !t.stream ? t : null;
  const stream = t && t.stream ? t : null;
  let reason = '';
  if (local && how === 'file') {
    if (!item.local_broken) {
      try { await playFile(wrap, local, info.subtitles[0], wrap.st.player); return; } catch (e) {
        reason = `The file couldn't be played (${e.message}).`;
      }
    } else reason = 'Its file is marked as not working.';
  } else if (how === 'file') reason = `${what} isn't on your ${pcName()}.`;
  if (stream && how === 'torrent' && wrap.isConnected) {
    try { await playFile(wrap, stream, null, wrap.st.player); return; } catch (e) {
      reason = `The torrent's episode couldn't be played (${e.message}).`;
    }
  } else if (how === 'torrent') reason = `${what} isn't in this title's torrents.`;
  if (!wrap.isConnected) return;
  watchChoice(wrap, { reason });
}

// Pick a file by hand (from the title page or after a wrong episode).
function openChooseFile(item, ep) {
  const wrap = openModal('', 'watch-modal');
  wrap.st = { id: item.id, ep: ep ? { ...ep } : { ...item.progress } };
  watchLocal(wrap, { choose: true });
}

const whatLabel = (wrap) => {
  const item = findItem(wrap.st.id);
  return isSeries(item) ? epLabel(wrap.st.ep) : item.title;
};

async function fetchLocal(wrap, path = '') {
  const q = new URLSearchParams({ season: wrap.st.ep.season, episode: wrap.st.ep.episode, path });
  wrap.st.info = await api('GET', `/api/items/${wrap.st.id}/local?${q}`);
  return wrap.st.info;
}

async function autoLocal(wrap) {
  const item = findItem(wrap.st.id);
  const what = whatLabel(wrap);
  watchBody(wrap, `<div class="center"><div class="spinner"></div><p class="muted">Starting ${esc(what)}…</p></div>`);
  let info;
  try {
    info = await fetchLocal(wrap);
  } catch (e) {
    return watchChoice(wrap, { reason: `Couldn't read ${item.title}'s folder (${e.message}).` });
  }
  if (!wrap.isConnected) return;
  if (!info.exists) {
    return watchChoice(wrap, { reason: `${item.title}'s files weren't found (moved, renamed or the drive isn't plugged in).` });
  }
  if (!info.target) {
    return watchChoice(wrap, { reason: `${what} isn't in your downloads.` });
  }
  try {
    await playFile(wrap, info.target, info.subtitles[0], wrap.st.player);
  } catch (e) {
    if (wrap.isConnected) watchChoice(wrap, { reason: `The file couldn't be played (${e.message}).` });
  }
}

async function playFile(wrap, video, sub, player = '', fromStart = false) {
  const item = findItem(wrap.st.id);
  // A torrent's episode: its first minutes come first, with a real progress bar.
  if (video.torrent && !video.torrent.complete && !(await bufferStream(wrap, item, video, fromStart))) return;
  if (!wrap.isConnected) return;
  const res = await api('POST', `/api/items/${item.id}/play`, {
    path: video.path, subtitle: sub ? sub.path : '',
    season: wrap.st.ep.season, episode: wrap.st.ep.episode,
    player: player || undefined, from_start: fromStart,
  });
  if (res.player === 'android') phone()?.play(JSON.stringify(res));
  if (res.player === 'web') openWebPlayer(res);              // (a phone over the network: its own player)
  closeModal(wrap);
  toast(`Playing ${whatLabel(wrap)}${res.resumed_at ? ` from ${fmtTime(res.resumed_at)}` : ''}`);
  reload();
}

// Getting a streamed episode ready: the parts the player needs first (the start,
// where you left off, and the end where an MKV keeps its index), all from this
// one file. Resolves true to play, false if you stopped.
function bufferStream(wrap, item, video, fromStart) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (go) => { if (!done) { done = true; clearTimeout(timer); resolve(go); } };
    const body = watchBody(wrap, `<div class="center buffer-box">
      <div class="result-icon">${ICON.download}</div>
      <h2>Getting ${esc(whatLabel(wrap))} ready</h2>
      <p class="sub small">${esc(video.name)}</p>
      <div class="buf-bar"><i style="width:0%"></i></div>
      <div class="buf-line"><b class="buf-pct">0%</b><span class="buf-info muted small">Finding the people sharing it…</span></div>
      <div class="muted small buf-whole"></div>
      <div class="btns" style="justify-content:center;margin-top:18px">
        <button class="btn btn-ghost btn-sm" data-b="now">Play now anyway</button>
        <button class="btn btn-ghost btn-sm" data-b="stop">Cancel</button></div></div>`);
    let timer = null;
    const rates = [];
    body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-b]')?.dataset.b;
      if (b === 'now') finish(true);
      else if (b === 'stop') { finish(false); watchChoice(wrap); }
    });
    const tick = async () => {
      if (done) return;
      if (!wrap.isConnected) { finish(false); return; }
      let st;
      try {
        st = await api('POST', `/api/items/${item.id}/stream-buffer`, {
          path: video.path, season: wrap.st.ep.season, episode: wrap.st.ep.episode, from_start: fromStart });
      } catch (err) { fail(err); finish(false); watchChoice(wrap); return; }
      if (done) return;
      const pct = st.need ? Math.min(100, Math.floor((st.have / st.need) * 100)) : 0;
      rates.push(st.rate); if (rates.length > 6) rates.shift();
      const rate = rates.reduce((a, b) => a + b, 0) / rates.length;
      const left = Math.max(0, st.need - st.have);
      const eta = rate > 1024 ? Math.ceil(left / rate) : null;
      $('.buf-bar i', body).style.width = `${pct}%`;
      $('.buf-pct', body).textContent = `${pct}%`;
      $('.buf-info', body).textContent = [
        `${fmtBytes(st.have)} of ${fmtBytes(st.need)}`,
        rate ? `${fmtBytes(rate)}/s` : '',
        st.peers ? `${st.peers} ${st.peers === 1 ? 'person' : 'people'} sharing it` : 'looking for people sharing it',
        st.ready ? 'ready' : eta != null ? `about ${eta < 60 ? `${eta} s` : `${Math.ceil(eta / 60)} min`} left` : ''].filter(Boolean).join(' · ');
      $('.buf-whole', body).textContent = st.done > 0 ? `Whole episode: ${Math.floor(st.done * 100)}% downloaded - it keeps coming while you watch.` : '';
      if (st.ready) { setTimeout(() => finish(true), 250); return; }
      timer = setTimeout(tick, 500);
    };
    tick();
  });
}

function drawPlaying(wrap, res, video, sub) {
  const item = findItem(wrap.st.id);
  const mpv = res.player === 'mpv';
  const body = watchBody(wrap, `<div class="center">
    <div class="result-icon">▶️</div>
    <h2>Playing ${esc(whatLabel(wrap))}${mpv || res.player === 'android' ? '' : res.player === 'custom' ? ` in ${esc(res.player_name || 'your player')}` : ' in VLC'}</h2>
    ${res.note ? `<div class="warn" style="justify-content:center;margin-bottom:12px">${esc(res.note)}</div>` : ''}
    <p class="sub">${esc(video.name)}<br>
      <span class="small">${res.stream ? 'Streaming from the torrent while it downloads · ' : ''}${res.resumed_at ? `Resumed at ${fmtTime(res.resumed_at)} · ` : ''}Subtitles: ${res.subtitle ? esc(res.subtitle) : sub ? esc(sub.name) : 'none found'}${res.queued ? ` · the next ${res.queued} episode${res.queued === 1 ? '' : 's'} play after it, in order` : ''}</span></p>
    ${mpv ? '<div class="live muted small" id="live">Opening the player…</div>' : ''}
    <div class="btns" style="justify-content:center"><button class="btn btn-white" data-w="done">Done</button>
      ${mpv ? '<button class="btn btn-ghost" data-w="to-vlc">Open in VLC instead</button>' : ''}
      <button class="btn btn-ghost" data-w="choose">Wrong episode? Choose the file</button></div>
    <div class="btns" style="justify-content:center;margin-top:10px">
      <button class="btn btn-ghost btn-sm" data-w="broken">File not working - watch online instead</button></div>
  </div>`);
  body.addEventListener('click', (e) => localAction(wrap, e));
  if (item.format === 'movie') $('[data-w="choose"]', body).textContent = 'Wrong file? Choose another';
  if (mpv) followPlayer(wrap);
}

// While the play window is open, show where the built-in player is.
async function followPlayer(wrap) {
  clearTimeout(wrap.followTimer);
  const live = $('#live', wrap);
  if (!live || !wrap.isConnected) return;
  try {
    const st = await api('GET', '/api/player');
    if (!st.active) { live.textContent = 'The player was closed - your place is saved.'; return; }
    if (st.error) { live.textContent = st.error; return; }
    if (st.pos != null) {
      live.innerHTML = `${esc(st.label || st.file)} · ${st.paused ? 'paused at' : 'at'} <b>${fmtTime(st.pos)}</b>${st.dur ? ` of ${fmtTime(st.dur)}` : ''}`;
    }
  } catch { /* try again */ }
  wrap.followTimer = setTimeout(() => followPlayer(wrap), 2000);
}

function watchBody(wrap, html) {
  $('.modal', wrap).innerHTML = `<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">${partyBanner()}${html}</div>`;
  return $('.modal-pad', wrap);
}

// While a party is on, what you start says where it plays.
function partyBanner() {
  const st = party.st;
  if (!st?.active) return '';
  const others = st.people.filter((p) => !p.me);
  if (st.role === 'host') {
    return `<div class="party-banner">${ICON.people}<span><b>Plays for your watch party</b> - ${others.length ? `${others.map((p) => esc(p.name)).join(', ')} get${others.length === 1 ? 's' : ''} it ready at the same time, and it starts for everyone once you're all ready` : 'nobody has joined yet'}. Watching online opens the page for them too.</span></div>`;
  }
  return `<div class="party-banner guest">${ICON.people}<span>You're in <b>${esc(st.leader || 'the host')}'s</b> watch party: what you start here is just for you - ${esc(st.leader || 'the host')} picks what the party watches.</span></div>`;
}

function watchChoice(wrap, { reason = '' } = {}) {
  const item = findItem(wrap.st.id);
  const ep = wrap.st.ep;
  const info = wrap.st.info || {};
  const seasons = item.seasons.length ? item.seasons : [{ number: 1, episodes: item.episodes_total || 0 }];
  const picker = isSeries(item) ? `<span class="ep-picker">
      ${seasons.length > 1 ? `<select class="select" id="w-season">${seasons.map((s) => `<option value="${s.number}" ${s.number === ep.season ? 'selected' : ''}>${seasonName(s.number)}</option>`).join('')}</select>` : ''}
      <span>Episode</span><input class="input" id="w-ep" type="number" min="1" value="${ep.episode}"></span>` : '';
  const target = info.target;
  const stream = target && target.stream ? target : null;
  const local = target && !target.stream ? target : null;
  const tor = S.status.torrents || {};
  const keepNote = (wrap.st.keep ? 'Kept after you watch it.' : `Deleted ${Math.round((tor.delete_after || 300) / 60)} minutes after you finish it, unless you keep downloads.`);
  const full = !simpleMode();
  const mine = videoSites(item);
  const body = watchBody(wrap, `<h2>How do you want to watch?</h2>
    <p class="sub">${esc(item.title)}${picker ? ' · ' : ''}${picker}</p>
    ${reason ? `<p class="muted small" style="margin-top:-6px">${esc(reason)}</p>` : ''}
    <div class="choices">
      ${full ? (local ? `<button class="choice primary" data-choice="play-anyway">${ICON.play}<b>Play the downloaded file</b><span>${esc(local.name)}</span></button>`
    : `<button class="choice" data-choice="find">${ICON.pc}<b>Play a downloaded file</b><span>Pick the folder and a few of its episodes - the rest are connected by their names</span></button>`) : ''}
      ${full && stream ? `<button class="choice primary" data-choice="stream">${ICON.download}<b>Play with the torrent</b><span>Starts in a few seconds and plays while it downloads. ${esc(keepNote)}</span></button>` : ''}
      ${full && !stream && tor.available && hasTorrentSite(item) ? `<button class="choice" data-choice="get-magnet">${ICON.search}<b>Get magnet</b><span>Finds the best torrent of it on your sites and attaches it</span></button>` : ''}
      ${full && !stream && tor.available ? `<div class="choice choice-form"><div>${ICON.download}<b>Add my own magnet</b></div>
        <div class="magnet-row"><input class="input" id="w-magnet" placeholder="magnet:?xt=…" spellcheck="false"><button class="btn btn-white btn-sm" data-choice="add-magnet">Add & play</button></div></div>` : ''}
      <button class="choice" data-choice="online">${ICON.globe}<b>Streaming service</b><span>${esc(servicesLine(item))}</span></button>
      ${mine.length ? `<div class="choice choice-form"><div>${ICON.play}<b>Watch online (my sites)</b><span>${esc(mine.map((x) => x.name).join(' → '))}</span></div>
        <div class="btns"><button class="btn btn-white btn-sm" data-choice="scraped">In the player</button><button class="btn btn-ghost btn-sm" data-choice="scraped-browser">In the browser</button></div></div>` : ''}
    </div>`);
  const readEp = () => {
    const s = $('#w-season', body);
    const e = $('#w-ep', body);
    if (s) ep.season = Number(s.value);
    if (e) ep.episode = Math.max(1, Number(e.value) || 1);
  };
  const reEp = async () => {
    readEp();
    try { await fetchLocal(wrap); } catch { wrap.st.info = {}; }
    if (wrap.isConnected) decideWatch(wrap);
  };
  $('#w-season', body)?.addEventListener('change', reEp);
  $('#w-ep', body)?.addEventListener('change', reEp);
  body.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-choice]')?.dataset.choice;
    if (!c) return;
    readEp();
    try {
      if (c === 'stream') await playFile(wrap, stream, null, wrap.st.player);
      else if (c === 'play-anyway') {
        upsert(await api('PUT', `/api/items/${item.id}`, { local_broken: false }));
        await playFile(wrap, local, info.subtitles?.[0], wrap.st.player);
      } else if (c === 'online') watchOnline(wrap, { service: item.online_service || '' });
      else if (c === 'scraped') playScraped(wrap);
      else if (c === 'scraped-browser') playScraped(wrap, { browser: true });
      else if (c === 'find') watchLocal(wrap, { choose: true });
      else if (c === 'add-magnet') await addMagnetAndStream(wrap);
      else if (c === 'get-magnet') {
        openFinder(item, async () => {
          for (let n = 0; n < 40 && wrap.isConnected; n++) {
            const got = await fetchLocal(wrap).catch(() => null);
            if (got?.target) break;
            await new Promise((r) => setTimeout(r, 1500));
          }
          if (wrap.isConnected) decideWatch(wrap);
        });
      }
    } catch (err) {
      // (back to the choices, saying why - not left on "getting it ready")
      if (wrap.isConnected && ['stream', 'play-anyway', 'add-magnet'].includes(c)) watchChoice(wrap, { reason: err.message || String(err) });
      else fail(err);
    }
  });
  if (tor.available && !stream) {
    api('GET', `/api/items/${item.id}/torrents`).then((d) => {
      wrap.st.keep = d.keep;
      // (drawn again only when the torrents changed since it was drawn - and not over a magnet being typed in)
      const typing = $('#w-magnet', wrap)?.value;
      const was = wrap.st.torrentCount;
      wrap.st.torrentCount = d.torrents.length;
      if (was !== undefined && was !== d.torrents.length && wrap.isConnected && $('#w-magnet', wrap) && !typing) watchChoice(wrap, { reason });
    }).catch(() => {});
  }
}

function servicesLine(item) {
  const names = (S.status.services || []).filter((x) => x.on && x.types.includes(item.type)).map((x) => x.name);
  return names.length ? `${names.slice(0, 4).join(' → ')}${names.length > 4 ? ' → …' : ''} - or pick one` : 'Your streaming services and sites (set them in Settings)';
}

async function addMagnetAndStream(wrap) {
  const item = findItem(wrap.st.id);
  const magnet = $('#w-magnet', wrap)?.value.trim();
  if (!magnet) { toast('Paste the magnet link first'); return; }
  watchBody(wrap, '<div class="center"><div class="spinner"></div><h2>Getting the torrent\'s list of files…</h2><p class="muted">From the people sharing it - usually a few seconds.</p></div>');
  try {
    await api('POST', `/api/items/${item.id}/torrents`, { magnet, replace: true });
  } catch (err) {
    // (not added - a magnet that isn't one, the torrent engine busy: back to the choices, saying why)
    if (wrap.isConnected) watchChoice(wrap, { reason: `That magnet couldn't be added: ${err.message}` });
    return;
  }
  S.status.torrents = { ...(S.status.torrents || {}), count: (S.status.torrents?.count || 0) + 1 };
  renderNavButtons();
  for (let n = 0; n < 40 && wrap.isConnected; n++) {
    const info = await fetchLocal(wrap).catch(() => null);
    const t = await api('GET', `/api/items/${item.id}/torrents`).catch(() => null);
    if (info?.target?.stream) { await playFile(wrap, info.target, null, wrap.st.player); return; }
    if (t && t.torrents.some((x) => x.files.length)) {
      watchChoice(wrap, { reason: `The torrent was added, but ${whatLabel(wrap)} wasn't found in it. Check which file is which in the Torrents window.` });
      return;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (wrap.isConnected) watchChoice(wrap, { reason: 'The torrent was added, but nobody sharing it could be reached yet. Try again in a minute.' });
}

// What a service's own availability check says about a title.
function onlineMark(o, region) {
  const by = { tmdb: 'TMDB', ai: 'AI' }[o.check_mode] || '';
  if (o.kind === 'search') return 'Search the site (no check)';
  if (o.has_it === true) return `✓ Has it in ${esc(region)} (${by})`;
  if (o.has_it === false) return `✗ Not on it in ${esc(region)} (${by}) - search anyway`;
  return `? Couldn't check (${by}) - search anyway`;
}

// Watch online: your services in order, each with whether it has the title.
async function drawOnline(wrap) {
  const item = findItem(wrap.st.id);
  watchBody(wrap, `<div class="center"><div class="spinner"></div><p class="muted">Checking where ${esc(item.title)} streams…</p></div>`);
  let data;
  try { data = await api('GET', `/api/items/${item.id}/online-options`); } catch (e) { fail(e); watchChoice(wrap); return; }
  if (!wrap.isConnected) return;
  const region = regionName(data.region);
  const best = data.options.find((o) => o.kind === 'search' || o.has_it);
  const mine = videoSites(item);
  const body = watchBody(wrap, `<h2>Watch ${esc(whatLabel(wrap))} online</h2>
    <p class="sub">Opens in ${browserName()}. ${data.streaming.length ? `In ${esc(region)} it streams on ${esc(data.streaming.join(', '))}.` : ''}</p>
    ${data.message ? `<p class="note">${esc(data.message)}</p>` : ''}
    ${mine.length ? `<div class="choices">${mine.map((x) => `<button class="choice" data-scrape="${esc(x.id)}">${ICON.play}<b>${esc(x.name)}</b>
      <span>Your video site - played here straight away</span></button>`).join('')}</div>` : ''}
    <div class="choices">${data.options.map((o) => `<button class="choice ${o === best ? 'primary' : ''}" data-svc="${esc(o.id)}">${ICON.globe}<b>${esc(o.name)}</b>
      <span>${onlineMark(o, region)}${o === best ? ' · best match' : ''}</span></button>`).join('')
    || `<p class="muted">No streaming services or sites for ${esc(TYPE_PLURAL[item.type].toLowerCase())} yet - add them in Settings.</p>`}</div>
    <div class="btns" style="margin-top:14px">${best ? '<button class="btn btn-ghost btn-sm" data-svc="">Best match</button>' : ''}
      <button class="btn btn-ghost btn-sm" data-w="settings">Add a site…</button>
      <button class="btn btn-ghost btn-sm" data-w="back">Back</button></div>`);
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-w="back"]')) { decideWatch(wrap); return; }
    if (e.target.closest('[data-w="settings"]')) { closeModal(wrap); openSettings('svc'); return; }
    const sc = e.target.closest('[data-scrape]');
    if (sc) { playScraped(wrap, { site: sc.dataset.scrape }); return; }
    const b = e.target.closest('[data-svc]');
    if (b) watchOnline(wrap, { service: b.dataset.svc });
  });
}

/* ---- Play online (my sites): found on your own video sites, played straight away */

// Your sites are tried in turn (the episode's own, the title's preferred, then Settings'
// order) until one plays. Nothing stays on screen once it plays: anything to fix is on
// the episode's right-click menu (Troubleshoot, Relink…).
async function playScraped(wrap, opts = {}) {
  const item = findItem(wrap.st.id);
  if (!videoSites(item).length) { watchChoice(wrap, { reason: 'Add your own site in Settings → Your own sites first.' }); return; }
  const what = whatLabel(wrap);
  watchBody(wrap, `<div class="center"><div class="spinner"></div><h2>Finding ${esc(what)}…</h2>
    <p class="muted small">On your own sites${opts.site ? '' : ', all at once'}.</p>
    <p class="muted small finding-note" aria-live="polite"></p></div>`);
  wrap.st.scrapeRun = (wrap.st.scrapeRun || 0) + 1;
  const run = wrap.st.scrapeRun;
  const runId = `${Date.now()}-${run}`;
  // (what it's doing and for how long, while it looks; closing the window calls it off)
  const started = Date.now();
  const note = $('.finding-note', wrap);
  const tick = setInterval(async () => {
    if (!note || !note.isConnected || run !== wrap.st.scrapeRun) { clearInterval(tick); return; }
    try {
      const f = await api('GET', '/api/finding');
      if (note.isConnected) note.textContent = `${Math.round((Date.now() - started) / 1000)} s · ${f.note || 'looking…'}`;
    } catch { /* fine */ }
  }, 1000);
  let searching = true;
  wrap.onClose = () => {
    clearInterval(tick);
    if (searching) api('POST', `/api/items/${item.id}/scraped/cancel`, { run: runId }).catch(() => {});
  };
  let res;
  try {
    res = await api('POST', `/api/items/${item.id}/scraped`, {
      site: opts.site || '', season: wrap.st.ep.season, episode: wrap.st.ep.episode, entry: opts.entry || '',
      open: opts.browser ? 'browser' : '', from_start: !!opts.fromStart, run: runId });
  } catch (e) { searching = false; clearInterval(tick); if (run === wrap.st.scrapeRun && wrap.isConnected) { closeModal(wrap); fail(e); } return; }
  searching = false;
  clearInterval(tick);
  if (!wrap.isConnected || run !== wrap.st.scrapeRun || res.superseded) return;
  if (!res.ok && res.choices) { pickSiteTitle(wrap, res.choices, opts); return; }
  if (!res.ok) {
    const body = watchBody(wrap, `<h2>Couldn't find ${esc(what)}</h2>
      <p class="sub">${esc(res.error || '')}</p>
      <p class="muted small">Find it yourself in the app's browser: play it there and pick the right video. The app connects it and learns the site.</p>
      <div class="btns"><button class="btn btn-white" data-x="pick">🔎 Find it myself</button><button class="btn btn-ghost" data-x="close">Close</button></div>`);
    body.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]');
      if (!x) return;
      closeModal(wrap);
      if (x.dataset.x === 'pick') openPicker(item, { season: wrap.st.ep.season, episode: wrap.st.ep.episode, site: opts.site || '', ask: true });
    });
    return;
  }
  if (res.player === 'android') phone()?.play(JSON.stringify(res));
  if (res.player === 'web') openWebPlayer(res);
  closeModal(wrap);
  toast(res.instead || (res.player === 'browser' ? `Opened ${what} from ${res.site}` : `Playing ${what} from ${res.site}`), '', res.instead ? 9000 : 0);
  if (res.check) titleCheck(item, res.check, wrap.st.ep);
  reload();
}

// The first time a title plays from a site: which title there it is, to check at a glance
// ("Is this the right one?") - another season or a spin-off is one click from being put right.
function titleCheck(item, ch, ep) {
  const el = document.createElement('div');
  el.className = 'toast title-check';
  const year = ch.year && !String(ch.name).includes(String(ch.year)) ? ` (${ch.year})` : '';
  el.innerHTML = `<div>Playing from ${esc(ch.site_name)}: <b>${esc(ch.name)}${esc(year)}</b>. Is this the right one?</div>
    <div class="btns"><button class="btn btn-white" data-tc="yes">Yes</button><button class="btn btn-ghost" data-tc="no">Wrong one</button></div>`;
  $('#toasts').append(el);
  const gone = setTimeout(() => el.remove(), 25000);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tc]');
    if (!b) return;
    clearTimeout(gone);
    el.remove();
    if (b.dataset.tc === 'yes') {
      api('POST', `/api/items/${item.id}/site-title`, { site: ch.site, season: isSeries(item) && item.source === 'tmdb' ? ep?.season : '' })
        .then(() => toast('Remembered')).catch(fail);
    } else chooseSiteTitle(item, ch, ep);
  });
}

// The site's results to choose the right title from (the one playing marked); it plays from them.
function chooseSiteTitle(item, ch, ep) {
  const wrap = openModal('', 'watch-modal');
  wrap.st = { id: item.id, ep: ep ? { ...ep } : { ...item.progress } };
  pickSiteTitle(wrap, ch, {});
}

// Finding a video yourself: the episode (or film) opens in the app's browser; play it there
// and every video the page asks for shows up here, with what tells them apart (how long,
// how good, where from, what you pressed before it). The one you pick is connected - the
// other episodes then connect the same way - and the site is learned for next time.
// Anime: Sub and Dub each (a ✓ by each one connected). Kept until Delete connections.
function openPicker(item, opts = {}) {
  const series = isSeries(item);
  const anime = item.type === 'anime';
  const sites = videoSites(item);
  if (!sites.length) { toast('Add your own video site in Settings → Your own sites first', 'error'); return; }
  const seasons = (item.seasons || []).filter((x) => (x.number || 0) > 0);
  const st = { season: opts.season || item.progress?.season || 1, episode: opts.episode || item.progress?.episode || 1,
    site: opts.site || item.online_site || sites[0].id, job: null, timer: 0, track: null };
  const wrap = openModal(`<button class="modal-close" aria-label="Close">✕</button><div class="modal-pad picker">
    <h2>Find ${series ? 'the episode' : 'it'} yourself</h2>
    <p class="sub">It opens on your site in the app's browser. Play it there as you normally would (pick the server, press play) -
      every video the page loads shows up below. Pick the right one${series ? ' and the other episodes connect the same way' : ''}.
      The app remembers how you found it on that site.</p>
    <div class="picker-opts">
      <label class="ol-field"><span>Site</span><select class="select" data-pk="site">
        ${sites.map((x) => `<option value="${esc(x.id)}" ${st.site === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${series && !anime ? `<label class="ol-field"><span>Season</span><select class="select" data-pk="season">
        ${(seasons.length ? seasons : [{ number: 1 }]).map((x) => `<option value="${x.number}" ${x.number === st.season ? 'selected' : ''}>Season ${x.number}</option>`).join('')}</select></label>` : ''}
      ${series ? `<label class="ol-field"><span>Episode</span><input class="input" type="number" min="1" data-pk="episode" value="${st.episode}" style="width:90px"></label>` : ''}
    </div>
    <div class="picker-tracks"></div>
    <div class="picker-list"></div>
    <div class="btns"><button class="btn btn-white" data-pk="ok">OK</button></div></div>`, 'picker-modal');
  const tracks = $('.picker-tracks', wrap);
  const list = $('.picker-list', wrap);
  const stopJob = () => {
    clearTimeout(st.timer);
    if (st.job) api('POST', `/api/pick/${st.job}/close`, {}).catch(() => {});
    st.job = null;
  };
  wrap.onClose = () => {
    stopJob();
    reload();
    if (opts.wrap && opts.wrap.isConnected) { drawOnlineLinks(opts.wrap); drawEpisodes(opts.wrap); }
  };
  const drawTracks = () => {
    const picked = (findItem(item.id) || item).picked || {};
    const button = (track, label) => `<button class="btn ${st.track === track ? 'btn-white' : 'btn-grey'} picker-track" data-pk="go" data-track="${track}">
      ${picked[track || 'video'] ? '<span class="picker-check">✓</span>' : ''}${label}</button>`;
    const names = { sub: 'Sub', dub: 'Dub' };
    setHTML(tracks, anime
      ? `${button('sub', 'Sub')}${button('dub', 'Dub')}<span class="muted small">${picked.sub || picked.dub
        ? `Connected: ${['sub', 'dub'].filter((t) => picked[t]).map((t) => `${names[t]} (${esc(picked[t].site_name)})`).join(', ')}`
        : 'Choose Sub or Dub, then find it on the page'}</span>`
      : `${button('', picked.video ? 'Open the browser again' : 'Open the browser')}${picked.video ? `<span class="muted small">Connected on ${esc(picked.video.site_name)}</span>` : ''}`);
  };
  const fmtLen = (sec) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
  const poll = async () => {
    if (!st.job || !wrap.isConnected) return;
    let d;
    const job = st.job;
    try { d = await again(() => api('GET', `/api/pick/${job}`)); } catch { return; }
    if (!wrap.isConnected || st.job !== job) return;
    const it = findItem(item.id);
    if (it) it.picked = d.picked;
    item.picked = d.picked;
    drawTracks();
    const used = new Set(list._used || []);
    const videos = d.videos.slice().reverse();
    if (!list._busy) setHTML(list, `<div class="picker-status muted small">${d.open ? '<span class="spin-dot"></span> Watching the browser window' : 'The browser window was closed'}
        - ${videos.length ? `${videos.length} video${videos.length === 1 ? '' : 's'} so far` : 'no video yet: play it there'}</div>
      ${videos.map((v) => `<div class="picker-video">
        <div><b>Video ${v.n}</b>${v.length ? `<span class="tag">${fmtLen(v.length)}</span>` : ''}${v.quality ? `<span class="tag">${esc(v.quality)}</span>` : ''}<span class="tag">${v.kind === 'playlist' ? 'stream' : 'file'}</span>
          <div class="muted small">from ${esc(v.frame || v.host)}${v.frame && v.frame !== v.host ? ` · served by ${esc(v.host)}` : ''}${v.after ? ` · after you pressed “${esc(v.after)}”` : ''}</div></div>
        ${used.has(v.n) ? '<button class="btn btn-grey btn-sm" disabled>✓ Connected</button>' : `<button class="btn btn-white btn-sm" data-pk="use" data-n="${v.n}">Use this one</button>`}</div>`).join('')}`);
    if (d.open) st.timer = setTimeout(poll, 1500);
  };
  const start = async (track) => {
    stopJob();
    st.track = track;
    list._used = [];
    drawTracks();
    setHTML(list, '<div class="center"><div class="spinner"></div><p class="muted small">Opening the browser…</p></div>');
    try {
      const d = await api('POST', `/api/items/${item.id}/pick`, { site: st.site, season: st.season, episode: st.episode, track });
      st.job = d.id;
      poll();
    } catch (e) { setHTML(list, ''); fail(e); }
  };
  wrap.addEventListener('change', (e) => {
    const el = e.target.closest('[data-pk]');
    if (!el) return;
    if (el.dataset.pk === 'site') st.site = el.value;
    if (el.dataset.pk === 'season') st.season = Number(el.value) || 1;
    if (el.dataset.pk === 'episode') st.episode = Math.max(1, Number(el.value) || 1);
  });
  wrap.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-pk]');
    if (!el || el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
    const a = el.dataset.pk;
    if (a === 'go') start(el.dataset.track);
    else if (a === 'ok') closeModal(wrap);
    else if (a === 'use') {
      el.disabled = true;
      list._busy = true;
      try {
        const r = await api('POST', `/api/pick/${st.job}/use`, { n: Number(el.dataset.n) });
        const it = findItem(item.id);
        if (it) it.picked = r.picked;
        item.picked = r.picked;
        list._used = [...(list._used || []), Number(r.used || el.dataset.n)];
        drawTracks();
        el.textContent = '✓ Connected';
        toast(`${anime ? (st.track === 'dub' ? 'Dub' : 'Sub') : series ? 'Episode' : 'Film'} connected on ${r.site}${series ? ' - the other episodes are connecting the same way' : ''}`);
      } catch (err) { el.disabled = false; fail(err); } finally { list._busy = false; }
    }
  });
  drawTracks();
  // A film or a show: straight to the browser when opened from its page (anime first asks Sub or Dub).
  if (!anime && !opts.ask) start('');
}

// The match on a site was unclear: you pick the title (it's remembered).
function pickSiteTitle(wrap, ch, opts = {}) {
  const item = findItem(wrap.st.id);
  const body = watchBody(wrap, `<h2>Which one is ${esc(item.title)}?</h2>
    <p class="sub">On ${esc(ch.site_name)} - pick it and it's remembered.${ch.url ? ' The one playing now is marked.' : ''}</p>
    <div class="file-list pick-title">${ch.choices.map((c, i) => `<button data-pick="${i}"><span class="tag">${c.score}%</span><span class="fname">${esc(c.name)}${c.year && !String(c.name).includes(String(c.year)) ? ` <span class="muted">(${esc(c.year)})</span>` : ''}${c.url === ch.url ? ' <span class="muted">· playing now</span>' : ''}</span></button>`).join('')}</div>
    <div class="btns" style="margin-top:14px"><button class="btn btn-ghost" data-x="none">None of these</button></div>`);
  body.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) playScraped(wrap, { ...opts, site: ch.site, entry: ch.choices[Number(pick.dataset.pick)].url });
    else if (e.target.closest('[data-x="none"]')) {
      // (none of them: found by hand on that site - the page you find is kept as the title there)
      closeModal(wrap);
      openPicker(item, { season: wrap.st.ep?.season, episode: wrap.st.ep?.episode, site: ch.site, ask: true });
    }
  });
}

/* ---- Subtitles for a title: your own (a folder of them) or found online with your AI helper */

async function drawSubsBar(wrap) {
  const item = findItem(wrap.dataset.itemId);
  const box = $('#subs-bar', wrap);
  if (!box) return;
  let d;
  try { d = await api('GET', `/api/items/${item.id}/subs`); } catch { return; }
  if (!wrap.isConnected) return;
  wrap.st.subs = d;
  const n = Object.keys(d.saved).length;
  box.innerHTML = `<div class="ol-row">
      <button class="btn btn-grey btn-sm" data-sb="add">CC&nbsp; Add subtitles ▾</button>
      <label class="check-line" title="Off: subtitles found online are deleted 12 hours after they came"><input type="checkbox" data-sb="keep" ${d.keep ? 'checked' : ''}> Keep subs saved</label>
      ${n ? `<span class="muted small">${isSeries(item) ? `${n} episode${n === 1 ? '' : 's'} with subtitles` : 'Subtitles added'}</span>
        <button class="btn btn-ghost btn-sm danger" data-sb="clear">Remove them</button>` : ''}
      ${d.job?.running ? '<button class="btn btn-ghost btn-sm" data-sb="show">Finding subtitles… show</button>' : ''}</div>`;
}

async function subsBarClick(wrap, e) {
  const b = e.target.closest('[data-sb]');
  if (!b || b.type === 'checkbox') return false;
  const item = findItem(wrap.dataset.itemId);
  // (opened once this click is done: the click closing any open menu would close it at once)
  if (b.dataset.sb === 'add') setTimeout(() => openSubsMenu(wrap, item, b), 0);
  else if (b.dataset.sb === 'show') openSubsJob(wrap, item);
  else if (b.dataset.sb === 'clear') {
    if (await confirmModal('Remove the subtitles?', `The subtitles added to ${item.title} are taken off (ones the app downloaded are deleted).`, 'Remove')) {
      await api('POST', `/api/items/${item.id}/subs/clear`).catch(fail);
      drawSubsBar(wrap); drawEpisodes(wrap);
    }
  }
  return true;
}

async function subsBarChange(wrap, e) {
  const c = e.target.closest('[data-sb="keep"]');
  if (!c) return false;
  const item = findItem(wrap.dataset.itemId);
  try { upsert(await api('POST', `/api/items/${item.id}/subs/keep`, { keep: c.checked })); } catch (err) { fail(err); }
  toast(c.checked ? 'Subtitles are kept' : 'Subtitles found online are deleted 12 hours after they came');
  return true;
}

function openSubsMenu(wrap, item, anchor) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu ctx';
  menu.innerHTML = `<button data-s="browse">📁&nbsp; Browse - a folder of subtitle files</button>
    <button data-s="ai">✨&nbsp; Find with AI - online</button>`;
  menu.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-s]')?.dataset.s;
    if (!a) return;
    closeMenu();
    if (a === 'browse') {
      let path = '';
      try { ({ path } = await browse({ kind: 'folder', title: `Choose the folder with ${item.title}'s subtitles` })); } catch (err) { fail(err); return; }
      if (!path) return;
      try {
        const r = await api('POST', `/api/items/${item.id}/subs/folder`, { path });
        toast(r.matched ? `Subtitles added for ${isSeries(item) ? `${r.matched} episode${r.matched === 1 ? '' : 's'}` : item.title}` : `No subtitle file there matched ${isSeries(item) ? 'an episode' : 'it'} (${r.files} found)`, r.matched ? '' : 'error');
      } catch (err) { fail(err); }
      drawSubsBar(wrap); drawEpisodes(wrap);
    } else {
      let ep = { ...item.progress };
      if (isSeries(item)) {
        const got = await promptModal({ title: 'Which episode are you watching?', label: `Subtitles are found for it first and tried in the player with you.`,
          value: `${ep.episode}`, placeholder: 'Episode number', ok: 'Find subtitles' });
        if (!got) return;
        ep = { season: item.progress.season || 1, episode: Math.max(1, Number(got) || 1) };
      }
      try { await api('POST', `/api/items/${item.id}/subs/find`, ep); } catch (err) { fail(err); return; }
      openSubsJob(wrap, item);
    }
  });
  placeMenu(menu, anchor);
}

// The subtitle search as it goes: a bar, what it's doing, and the in-sync question.
function openSubsJob(titleWrap, item) {
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad subs-job">
    <h2>✨ Subtitles for ${esc(item.title)}</h2><div id="sj-body"></div></div>`, 'subs-modal');
  const body = $('#sj-body', m);
  const tick = async () => {
    if (!m.isConnected) return;
    let d;
    try { d = await api('GET', `/api/items/${item.id}/subs`); } catch { setTimeout(tick, 1500); return; }
    const j = d.job || {};
    const pct = Math.round((j.progress || 0) * 100);
    setHTML(body, `<div class="buf-bar"><i></i></div>
      <div class="buf-line"><b class="buf-pct"></b><span class="muted small">${esc(j.stage || '')}</span></div>
      ${j.release ? `<p class="muted small">Trying: ${esc(j.release)}</p>` : ''}
      ${j.total ? `<p class="muted small">${j.done} of ${j.total} other episodes</p>` : ''}
      ${j.asking ? `<p><b>Are the subtitles in sync?</b> Seek around in the player to check - answer there (Y / N) or here.</p>
        <div class="btns"><button class="btn btn-white" data-a="yes">Yes, in sync</button><button class="btn btn-ghost" data-a="no">No, try another</button>
        <button class="btn btn-ghost" data-a="stop">Stop</button></div>`
    : j.running ? '<div class="btns"><button class="btn btn-ghost btn-sm" data-a="stop">Stop</button></div>'
      : '<div class="btns"><button class="btn btn-white" data-a="close">Done</button></div>'}`);
    $('.buf-bar i', body).style.width = `${pct}%`;
    $('.buf-pct', body).textContent = `${pct}%`;
    if (!j.running) { drawSubsBar(titleWrap); drawEpisodes(titleWrap); return; }
    setTimeout(tick, j.asking ? 1000 : 600);
  };
  m.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if (a === 'close') { closeModal(m); return; }
    await api('POST', `/api/items/${item.id}/subs/answer`, { answer: a }).catch(fail);
  });
  tick();
}

/* ---- The title's links to your own sites: preferred site, link / relink, keep connected */

async function drawOnlineLinks(wrap) {
  const item = findItem(wrap.dataset.itemId);
  const box = $('#online-links', wrap);
  if (!box) return;
  const sites = videoSites(item);
  if (!sites.length) { $('#online-section', wrap)?.classList.add('hidden'); return; }
  $('#online-section', wrap)?.classList.remove('hidden');
  let d;
  try { d = await api('GET', `/api/items/${item.id}/online/links`); } catch { return; }
  if (!wrap.isConnected) return;
  wrap.st.links = d;
  const linked = Object.keys(d.episodes).length;
  const lk = d.linking || {};
  box.innerHTML = `<div class="ol-row">
      <label class="ol-field"><span>Preferred site</span><select class="select" data-ol="preferred">
        <option value="">Automatic (Settings order)</option>
        ${d.sites.map((x) => `<option value="${esc(x.id)}" ${d.preferred === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${lk.running && lk.total ? progressButton(lk.done / lk.total, `Linking ${lk.done} of ${lk.total}`)
      : `<button class="btn btn-grey btn-sm" data-ol="link-all" title="Match every ${isSeries(item) ? 'episode' : 'film'} on your site now, without watching - kept after the app closes">${linked ? '↻ Relink all' : '🔗 Link all'}</button>`}
      ${linked ? `<label class="check-line"><input type="checkbox" data-ol="keep" ${d.keep ? 'checked' : ''}> Keep site connected</label>` : ''}
      <button class="btn btn-grey btn-sm" data-ol="pick" title="Open ${isSeries(item) ? 'an episode' : 'it'} in the built-in browser, play it there, and pick the right video - the app connects it and learns the site">🔎 Find it myself</button>
      ${simpleMode() && linked ? '<button class="btn btn-ghost btn-sm" data-t="clear-links" title="Forget the titles and episodes found on your sites">Delete connections</button>' : ''}
    </div>
    <div class="muted small ol-status">${lk.running ? `On ${esc(lk.site)}, in the background: you can close this.`
      : lk.error ? `Couldn't link on ${esc(lk.site)}: ${esc(lk.error)}`
        : linked ? `${linked} ${isSeries(item) ? `episode${linked === 1 ? '' : 's'}` : ''} linked${isSeries(item) ? '' : ''} - right-click an episode to see or change its link.` : ''}</div>
    ${titleChecks(d)}`;
  if (lk.running) { clearTimeout(wrap.olTimer); wrap.olTimer = setTimeout(() => { if (wrap.isConnected) { drawOnlineLinks(wrap); drawEpisodes(wrap); } }, 2500); }
  if (lk.choices && lk.choices.choices?.length && !lk.asked) { lk.asked = true; }
}

// The title found on each of your sites, until you've said it's the right one (or chosen it): its
// name, with Yes and Change - the "Is this the right one?" asked when it first played, kept here.
function titleChecks(d) {
  const rows = Object.entries(d.titles || {}).map(([sid, t]) => {
    const site = d.sites.find((x) => x.id === sid);
    const entry = Object.values(t.entries || {})[0];
    if (!site || !entry || entry.pinned || entry.confirmed) return '';
    const other = (t.others || []).find((o) => o.url === entry.url);
    const year = other?.year && !String(entry.name).includes(String(other.year)) ? ` (${other.year})` : '';
    return `<div class="ol-check">On ${esc(site.name)}: <b>${esc(entry.name)}${esc(year)}</b> - the right one?
      <button class="btn btn-ghost btn-sm" data-ol="title-yes" data-site="${esc(sid)}">Yes</button>
      <button class="btn btn-ghost btn-sm" data-ol="title-change" data-site="${esc(sid)}">Change</button></div>`;
  }).join('');
  return rows ? `<div class="ol-checks">${rows}</div>` : '';
}

async function onlineLinksClick(wrap, e) {
  const el = e.target.closest('[data-ol]');
  if (!el || el.tagName === 'SELECT' || el.type === 'checkbox') return false;
  const item = findItem(wrap.dataset.itemId);
  const a = el.dataset.ol;
  if (a === 'title-yes') {
    try {
      await api('POST', `/api/items/${item.id}/site-title`, { site: el.dataset.site, season: item.source === 'tmdb' ? item.progress.season : '' });
      toast('Remembered');
      drawOnlineLinks(wrap);
    } catch (err) { fail(err); }
    return true;
  }
  if (a === 'title-change') {
    const t = (wrap.st.links?.titles || {})[el.dataset.site] || {};
    const entry = Object.values(t.entries || {})[0] || {};
    const site = (wrap.st.links?.sites || []).find((x) => x.id === el.dataset.site) || {};
    chooseSiteTitle(item, { site: site.id, site_name: site.name, url: entry.url, choices: t.others || [] }, null);
    return true;
  }
  if (a === 'link-all') openRelink(wrap, item, null);
  else if (a === 'pick') openPicker(item, { wrap });
  else if (a === 'forget') {
    if (!(await confirmModal('Delete every connection?', `${item.title}'s episodes are matched on your sites again the next time they play.`, 'Delete connections'))) return true;
    upsert(await api('POST', `/api/items/${item.id}/online/prefs`, { forget: true }));
    toast('Connections deleted'); drawOnlineLinks(wrap); drawEpisodes(wrap);
  }
  return true;
}

async function onlineLinksChange(wrap, e) {
  const el = e.target.closest('[data-ol]');
  if (!el) return false;
  const item = findItem(wrap.dataset.itemId);
  try {
    if (el.dataset.ol === 'preferred') {
      upsert(await api('POST', `/api/items/${item.id}/online/prefs`, { preferred: el.value }));
      toast(el.value ? `${item.title} plays from ${el.selectedOptions[0].textContent} first` : `${item.title} uses your sites in Settings' order`);
    } else if (el.dataset.ol === 'keep') {
      upsert(await api('POST', `/api/items/${item.id}/online/prefs`, { keep: el.checked }));
    }
  } catch (err) { fail(err); }
  return true;
}

// Relink one episode (key "s:e"), or every one (key null): the site, the title there,
// or (for one episode) its page pasted in.
async function openRelink(titleWrap, item, key) {
  const d = titleWrap.st.links || await api('GET', `/api/items/${item.id}/online/links`);
  const now = key ? d.episodes[key] : null;
  const siteId = now?.site || d.preferred || d.sites[0]?.id;
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>${key ? `Relink ${esc(epLabel({ season: Number(key.split(':')[0]), episode: Number(key.split(':')[1]) }))}` : `Link ${esc(item.title)}`}</h2>
    ${now ? `<p class="sub small">Now: <a href="${esc(now.page)}" target="_blank" rel="noopener">${esc(now.site_name)} · ${esc(now.page)}</a></p>` : ''}
    <label class="field"><span>Site</span><select class="select" id="rl-site">${d.sites.map((x) => `<option value="${esc(x.id)}" ${x.id === siteId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="field"><span>The title there</span><div id="rl-titles" class="file-list pick-title"></div></div>
    ${key ? `<label class="field"><span>Or paste the episode's page</span><input class="input" id="rl-page" placeholder="https://…" spellcheck="false"></label>` : ''}
    <div class="btns"><button class="btn btn-white" data-rl="go">${key ? 'Relink' : 'Link all episodes'}</button><button class="btn btn-ghost" data-rl="cancel">Cancel</button></div>
    <p class="muted small">${key ? 'Only this episode changes.' : 'Every episode is matched again in the background - it keeps going after you close this, and stays linked after the app closes.'}</p></div>`, 'relink-modal');
  let entry = '';
  const drawTitles = () => {
    const sid = $('#rl-site', m).value;
    const t = (d.titles || {})[sid] || {};
    const cur = Object.values(t.entries || {})[0]?.url || '';
    entry = cur;
    $('#rl-titles', m).innerHTML = (t.others || []).length ? t.others.map((o) => `<button data-entry="${esc(o.url)}" class="${o.url === cur ? 'on' : ''}"><span class="tag">${o.score}%</span><span class="fname">${esc(o.name)}</span></button>`).join('')
      : '<p class="muted small">Searched when you link - or pick from the results then.</p>';
  };
  drawTitles();
  $('#rl-site', m).addEventListener('change', drawTitles);
  m.addEventListener('click', async (e) => {
    const en = e.target.closest('[data-entry]');
    if (en) { entry = en.dataset.entry; $$('[data-entry]', m).forEach((b) => b.classList.toggle('on', b === en)); return; }
    const a = e.target.closest('[data-rl]')?.dataset.rl;
    if (a === 'cancel') closeModal(m);
    if (a !== 'go') return;
    const site = $('#rl-site', m).value;
    try {
      if (key) {
        const [season, episode] = key.split(':').map(Number);
        const r = await api('POST', `/api/items/${item.id}/online/relink`, { site, season, episode, entry, page: $('#rl-page', m)?.value.trim() || '' });
        if (!r.ok) { toast(r.error, 'error'); return; }
        toast(`Linked to ${r.page}`);
      } else {
        await api('POST', `/api/items/${item.id}/online/link-all`, { site, entry, fresh: true });
        toast('Linking every episode in the background');
      }
      closeModal(m);
      drawOnlineLinks(titleWrap); drawEpisodes(titleWrap);
    } catch (err) { fail(err); }
  });
}

/* ---- Right-click an episode: play it some way, its link, troubleshoot */

function openEpisodeMenu(wrap, key, anchor) {
  closeMenu();
  const item = findItem(wrap.dataset.itemId);
  const [season, episode] = key.split(':').map(Number);
  const link = wrap.st.links?.episodes?.[key];
  const sites = videoSites(item);
  const per = wrap.st.links?.per_episode?.[key] || '';
  const full = !simpleMode();
  const own = wrap.st.local?.by_episode?.[key];
  const keepable = typeof REMOTE !== 'undefined' && REMOTE && own?.path && !own.stream;     // (Save to this iPad)
  const menu = document.createElement('div');
  menu.className = 'menu ctx';
  menu.innerHTML = `<button data-e="play">▶&nbsp; Play ${esc(epLabel({ season, episode }))}</button>
    <div class="menu-label">Play with</div>
    ${full ? '<button data-e="with-file"><span class="check"></span>Downloaded file</button><button data-e="with-torrent"><span class="check"></span>Torrent (magnet)</button>' : ''}
    ${sites.length ? '<button data-e="with-site"><span class="check"></span>My sites - in the player</button><button data-e="with-site-browser"><span class="check"></span>My sites - in the browser</button>' : ''}
    <button data-e="with-service"><span class="check"></span>Streaming service</button>
    ${full ? `<hr><div class="menu-label">Its file</div>
      <button data-e="file-one"><span class="check">🔗</span>Reconnect this episode's file…</button>
      <button data-e="file-folder"><span class="check">📂</span>Reconnect all from a folder…</button>
      ${(wrap.st.torrents?.torrents || []).length ? '<button data-e="file-torrent"><span class="check">🧲</span>Reconnect the torrent\'s files…</button>' : ''}` : ''}
    ${sites.length ? `<hr><div class="menu-label">My sites</div>
      ${link ? `<button data-e="open-link" title="${esc(link.page)}"><span class="check">🔗</span>${esc(link.site_name)}: open its page</button>` : '<div class="menu-label muted">Not linked yet</div>'}
      <button data-e="relink"><span class="check">↻</span>Relink…</button>
      ${sites.length > 1 ? `<div class="menu-label">Site for this episode</div>
        <button data-site=""><span class="check">${per ? '' : '●'}</span>As the title's</button>
        ${sites.map((x) => `<button data-site="${esc(x.id)}"><span class="check">${per === x.id ? '●' : ''}</span>${esc(x.name)}</button>`).join('')}` : ''}` : ''}
    ${keepable ? `<hr><button data-e="save-here">⬇&nbsp; Save to this ${deviceWord()}</button>` : ''}
    <hr><button data-e="trouble">🛠&nbsp; Troubleshoot…</button>
    <button data-e="next">⤳&nbsp; Set as next</button>`;
  menu.addEventListener('click', async (e) => {
    e.stopPropagation();
    const siteBtn = e.target.closest('[data-site]');
    const a = e.target.closest('[data-e]')?.dataset.e;
    if (!siteBtn && !a) return;
    closeMenu();
    const ep = { season, episode };
    try {
      if (siteBtn) {
        upsert(await api('POST', `/api/items/${item.id}/online/prefs`, { episode: key, site: siteBtn.dataset.site }));
        await drawOnlineLinks(wrap);
        toast(siteBtn.dataset.site ? `${epLabel(ep)} plays from ${siteBtn.textContent.trim()}` : `${epLabel(ep)} plays like the rest of ${item.title}`);
      } else if (a === 'play') openWatch(item, ep);
      else if (a === 'with-file') openWatch(item, ep, { how: 'file' });
      else if (a === 'with-torrent') openWatch(item, ep, { how: 'torrent' });
      else if (a === 'with-site') openWatch(item, ep, { how: 'scraped' });
      else if (a === 'with-site-browser') openWatch(item, ep, { how: 'scraped-browser' });
      else if (a === 'with-service') openWatch(item, ep, { how: 'online' });
      else if (a === 'file-one') openConnections(item, wrap, { key });
      else if (a === 'file-folder') { if (await chooseFolder(item)) loadLocal(wrap); }
      else if (a === 'file-torrent') openPlan(wrap.st.torrents.torrents[0].hash, () => loadLocal(wrap));
      else if (a === 'open-link') api('POST', '/api/open', { url: link.page }).catch(fail);
      else if (a === 'relink') openRelink(wrap, item, key);
      else if (a === 'trouble') openTroubleshoot(wrap, item, ep);
      else if (a === 'save-here') saveToDevice({ itemId: item.id, key, label: epLabel(ep), path: own.path, title: item.title });
      else if (a === 'next') { upsert(await api('PUT', `/api/items/${item.id}`, { progress: ep })); render(); refreshOpenTitle(); }
    } catch (err) { fail(err); }
  });
  placeMenu(menu, anchor);
}

// Troubleshoot: what you're watching with, then what can be done about it.
function openTroubleshoot(titleWrap, item, ep) {
  const series = isSeries(item);
  const what = series ? epLabel(ep) : item.title;
  const full = !simpleMode();
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Troubleshoot ${esc(what)}</h2><p class="sub">What are you trying to watch it with?</p>
    <div class="choices" id="ts-body">
      ${full ? `<button class="choice" data-ts="file">${ICON.pc}<b>A downloaded file</b></button>
        <button class="choice" data-ts="torrent">${ICON.download}<b>A torrent (magnet)</b></button>` : ''}
      <button class="choice" data-ts="service">${ICON.globe}<b>A streaming service</b></button>
      ${videoSites(item).length ? `<button class="choice" data-ts="site">${ICON.play}<b>My own sites</b></button>` : ''}
    </div></div>`, 'trouble-modal');
  const body = $('#ts-body', m);
  m.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-ts]')?.dataset.ts;
    if (!a) return;
    if (a === 'file') { closeModal(m); openConnections(item, titleWrap); }
    else if (a === 'torrent') {
      body.innerHTML = `<p class="muted small">Connect the torrent's files to the episodes yourself in the Torrents window, or attach another magnet (it replaces the one attached).</p>
        <button class="choice" data-ts="tw">${ICON.download}<b>Open the Torrents window</b></button>
        ${hasTorrentSite(item) ? `<button class="choice" data-ts="get">${ICON.search}<b>Get magnet from my sites</b></button>` : ''}
        <div class="choice choice-form"><div><b>Add my own magnet</b></div><div class="magnet-row"><input class="input" id="ts-magnet" placeholder="magnet:?xt=…" spellcheck="false"><button class="btn btn-white btn-sm" data-ts="add">Add</button></div></div>`;
    } else if (a === 'tw') { closeModal(m); openTorrents(); }
    else if (a === 'get') { closeModal(m); openFinder(item, () => refreshOpenTitle()); }
    else if (a === 'add') {
      const magnet = $('#ts-magnet', m).value.trim();
      if (!magnet) { toast('Paste the magnet link first'); return; }
      try { await api('POST', `/api/items/${item.id}/torrents`, { magnet, replace: true }); toast('Magnet attached'); closeModal(m); refreshOpenTitle(); } catch (err) { fail(err); }
    } else if (a === 'service') {
      let data;
      body.innerHTML = '<div class="center"><div class="spinner"></div></div>';
      try { data = await api('GET', `/api/items/${item.id}/online-options`); } catch (err) { fail(err); return; }
      body.innerHTML = `<p class="muted small">Pick the streaming site for ${esc(item.title)} - it's used for every episode.</p>
        ${data.options.map((o) => `<button class="choice ${item.online_service === o.id ? 'primary' : ''}" data-svc="${esc(o.id)}">${ICON.globe}<b>${esc(o.name)}</b><span>${onlineMark(o, regionName(data.region))}</span></button>`).join('')
        || '<p class="muted">No streaming services yet - add them in Settings.</p>'}`;
    } else if (a === 'site') {
      body.innerHTML = `<p>Did you try every one of your sites?</p>
        ${videoSites(item).map((x) => `<button class="choice" data-try="${esc(x.id)}">${ICON.play}<b>Try ${esc(x.name)}</b></button>`).join('')}
        <button class="choice" data-ts="relink">↻<b>Relink ${esc(what)}</b><span>The wrong episode or title played</span></button>
        <button class="choice" data-ts="add-site">${ICON.plus || '+'}<b>Yes, none works: add another site</b></button>
        <button class="choice" data-ts="moe">${ICON.globe}<b>Find more sites on everythingmoe.com</b></button>`;
    } else if (a === 'relink') { closeModal(m); openRelink(titleWrap, item, series ? `${ep.season}:${ep.episode}` : null); }
    else if (a === 'add-site') { closeModal(m); openSettings('video'); }
    else if (a === 'moe') api('POST', '/api/open', { url: 'https://everythingmoe.com' }).catch(fail);
  });
  m.addEventListener('click', async (e) => {
    const svc = e.target.closest('[data-svc]');
    const tr = e.target.closest('[data-try]');
    if (svc) {
      upsert(await api('PUT', `/api/items/${item.id}`, { online_service: svc.dataset.svc }).catch((err) => { fail(err); return item; }));
      closeModal(m); openWatch(findItem(item.id), ep, { how: 'online' });
    } else if (tr) { closeModal(m); openWatch(item, ep, { how: 'scraped', site: tr.dataset.try }); }
  });
}

async function startLocal(wrap) {
  let item = findItem(wrap.st.id);
  if (!hasFiles(item) || item.local_broken) {
    watchBody(wrap, '<div class="center"><div class="spinner"></div><p class="muted">Choose the folder in the window that just opened…</p></div>');
    item = await chooseFolder(item);
    if (!wrap.isConnected) return;
    if (!item) { watchChoice(wrap); return; }
  }
  autoLocal(wrap);
}

async function watchLocal(wrap, { path = '', choose = false } = {}) {
  let item = findItem(wrap.st.id);
  if (!hasFiles(item)) {
    watchBody(wrap, '<div class="center"><div class="spinner"></div><p class="muted">Choose the folder in the window that just opened…</p></div>');
    item = await chooseFolder(item);
    if (!wrap.isConnected) return;
    if (!item) { watchChoice(wrap); return; }
  }
  watchBody(wrap, '<div class="center"><div class="spinner"></div><p class="muted">Looking for the file…</p></div>');
  let info;
  try {
    info = await fetchLocal(wrap, path);
  } catch (e) { fail(e); watchChoice(wrap); return; }
  if (!wrap.isConnected) return;
  if (!info.exists) {
    const body = watchBody(wrap, `<h2>Folder not found</h2><p class="sub">${esc(item.local_folder)}<br>It may have been moved, renamed, or be on a drive that isn't plugged in.</p>
      <div class="btns"><button class="btn btn-white" data-w="change">${ICON.folder} Choose the folder again</button><button class="btn btn-ghost" data-w="back">Back</button></div>`);
    body.addEventListener('click', (e) => localAction(wrap, e));
    return;
  }
  drawLocal(wrap, { choose });
}

function videoLabel(v) {
  if (!v.episodes.length) return '';
  return v.season != null ? `S${v.season} E${v.episodes.join('-')}` : `E${v.episodes.join('-')}`;
}

function drawLocal(wrap, { choose = false } = {}) {
  const item = findItem(wrap.st.id);
  const info = wrap.st.info;
  const target = info.target;
  const series = isSeries(item);
  const what = series ? epLabel(wrap.st.ep) : item.title;
  const videoList = `<div class="file-list">${info.videos.map((v, i) => `<button data-video="${i}">
      ${videoLabel(v) ? `<span class="tag">${esc(videoLabel(v))}</span>` : ''}<span class="fname">${esc(v.rel)}</span></button>`).join('')}</div>`;
  const footer = `<div class="footer-line">${ICON.folder.replace('<svg', '<svg width="16" height="16"')}<code>${esc(item.local_folder || S.status.downloads || '')}</code>
    <span class="spacer" style="flex:1"></span><button class="btn btn-ghost btn-sm" data-w="browse">Browse for a file…</button>
    <button class="btn btn-ghost btn-sm" data-w="change">Change folder</button>
    <button class="btn btn-ghost btn-sm" data-w="back">Back</button></div>`;

  if (!target) {
    const body = watchBody(wrap, `<h2>Couldn't find ${esc(what)}</h2>
      <p class="sub">${info.videos.length ? `There are ${info.videos.length} video files in the folder, but none looks like ${esc(what)}. Pick the right one:` : 'There are no video files in this folder.'}</p>
      ${info.videos.length ? videoList : ''}${footer}`);
    body.addEventListener('click', (e) => localAction(wrap, e));
    return;
  }

  const subs = info.subtitles;
  const resumeAt = savedPos(item, wrap.st.ep);
  const subOptions = [
    ...subs.map((s, i) => `<option value="${i}" ${i === 0 ? 'selected' : ''}>${esc(s.rel)}${s.english ? ' (English)' : ''}</option>`),
    `<option value="none" ${subs.length ? '' : 'selected'}>${subs.length ? 'No subtitles' : 'No subtitle files found'}</option>`,
    '<option value="pick">Choose a subtitle file…</option>',
  ].join('');
  const body = watchBody(wrap, `<h2>${choose ? 'Choose what to play' : `Ready to play ${esc(what)}`}</h2>
    <p class="sub">${esc(item.title)}${choose ? ` · picked: ${esc(what)}` : ''}</p>
    <div class="file-card">${ICON.file}<div><b>${esc(target.name)}</b><small>${esc(target.rel)}</small></div></div>
    <label class="field"><span>Subtitles</span>
      <div class="input-row"><select class="select" id="w-sub" style="flex:1">${subOptions}</select>
      <button class="btn btn-ghost btn-sm" data-w="reveal-sub" title="Show the subtitle file in its folder" ${subs.length ? '' : 'disabled'}>Show file</button></div>
      <small>Subtitle files with the same name as the video load automatically. ${series ? 'The next episodes play after it, in order, with their matching subtitles.' : ''}</small></label>
    ${resumeAt ? `<label class="check-row"><input type="checkbox" id="w-start-over"> Start from the beginning (you stopped at ${fmtTime(resumeAt.pos)})</label>` : ''}
    <div class="btns"><button class="btn btn-red" data-w="play">${ICON.play} ${resumeAt ? `Resume at ${fmtTime(resumeAt.pos)}` : 'Play'}</button>

      <button class="btn btn-ghost" data-w="reveal">Show in folder</button></div>
    ${info.videos.length > 1 ? `<details style="margin-top:16px" ${choose ? 'open' : ''}><summary>All files in the folder (${info.videos.length}) - click one to pick it</summary>${videoList}</details>` : ''}
    ${footer}`);
  if (!S.status.mpv && !S.status.vlc && !ownPlayer()) {
    body.insertAdjacentHTML('afterbegin', `<div class="warn" style="margin-bottom:16px">No player was found on this ${pcName()}. Install VLC from videolan.org, or set its location in Settings.</div>`);
  }
  body.addEventListener('click', (e) => localAction(wrap, e));
  $('#w-sub', body).addEventListener('change', async (e) => {
    if (e.target.value !== 'pick') return;
    try {
      const { path } = await browse({ kind: 'file', types: 'subtitle', title: 'Choose a subtitle file', initial: item.local_folder });
      if (path) {
        info.subtitles.unshift({ path, name: path.split(/[\\/]/).pop(), rel: path.split(/[\\/]/).pop(), english: false });
        drawLocal(wrap);
        return;
      }
    } catch (err) { fail(err); }
    e.target.value = info.subtitles.length ? '0' : 'none';
  });
}

async function localAction(wrap, e) {
  const item = findItem(wrap.st.id);
  const info = wrap.st.info;
  const video = e.target.closest('[data-video]');
  if (video) {
    const v = info.videos[Number(video.dataset.video)];
    if (isSeries(item) && v.episodes.length) {
      wrap.st.ep = { season: v.season ?? wrap.st.ep.season, episode: v.episodes[0] };
    }
    watchLocal(wrap, { path: v.path, choose: true });
    return;
  }
  const w = e.target.closest('[data-w]')?.dataset.w;
  if (!w) return;
  try {
    if (w === 'back') watchChoice(wrap);
    else if (w === 'done') closeModal(wrap);
    else if (w === 'choose') {
      if (wrap.st.info?.exists) drawLocal(wrap, { choose: true }); else watchLocal(wrap, { choose: true });
    } else if (w === 'broken') {
      upsert(await api('PUT', `/api/items/${item.id}`, { local_broken: true }));
      render(); refreshOpenTitle();
      toast('Marked as not working - fix it any time from the title page');
      watchOnline(wrap, { reason: 'Marked the file as not working. Watch now goes online until you fix it.', fix: true });
    } else if (w === 'change') {
      const updated = await chooseFolder(item);
      if (updated && wrap.isConnected) autoLocal(wrap);
    } else if (w === 'browse') {
      const { path } = await browse({ kind: 'file', types: 'video', title: `Choose a file for ${item.title}`, initial: item.local_folder });
      if (!path) return;
      upsert(await api('PUT', `/api/items/${item.id}`, { local_file: path }));
      render(); refreshOpenTitle();
      watchLocal(wrap, { path, choose: true });
    } else if (w === 'reveal') {
      await api('POST', '/api/reveal', { item_id: item.id, path: info.target.path });
    } else if (w === 'reveal-sub') {
      const sel = $('#w-sub', wrap).value;
      const sub = info.subtitles[Number(sel)];
      if (sub) await api('POST', '/api/reveal', { item_id: item.id, path: sub.path });
    } else if (w === 'play' || w === 'play-vlc') {
      const sel = $('#w-sub', wrap).value;
      const sub = info.subtitles[Number(sel)];
      const btn = e.target.closest('[data-w]');
      btn.disabled = true;
      if (findItem(item.id).local_broken) {
        upsert(await api('PUT', `/api/items/${item.id}`, { local_broken: false }));
      }
      await playFile(wrap, info.target, sub, w === 'play-vlc' ? 'vlc' : '', !!$('#w-start-over', wrap)?.checked);
    } else if (w === 'to-vlc') {
      const res = await api('POST', '/api/player/vlc');
      toast(`Continuing ${res.file} in VLC`);
      closeModal(wrap);
    }
  } catch (err) {
    fail(err);
    const btn = e.target.closest('[data-w]');
    if (btn) btn.disabled = false;
  }
}

async function watchOnline(wrap, { reason = '', fix = false, service = '' } = {}) {
  const item = findItem(wrap.st.id);
  watchBody(wrap, `<div class="center"><div class="spinner"></div><p class="muted">Opening ${esc(item.title)}…</p></div>`);
  try {
    if (isSeries(item)) {
      upsert(await api('PUT', `/api/items/${item.id}`, { progress: wrap.st.ep }));
    }
    const res = await api('POST', `/api/items/${item.id}/online`, { service });
    if (!wrap.isConnected) return;
    if (res.kind === 'none') {
      const body = watchBody(wrap, `<div class="center"><div class="result-icon">🔎</div><h2>Nothing opened</h2>
        <p class="sub">${esc(res.message)}</p>
        <div class="btns" style="justify-content:center;margin-top:16px"><button class="btn btn-white" data-w="other">Choose a site</button>
        <button class="btn btn-ghost" data-w="settings">Add a site in Settings</button>
        <button class="btn btn-ghost" data-w="back">Back</button></div></div>`);
      body.addEventListener('click', (e) => {
        const w = e.target.closest('[data-w]')?.dataset.w;
        if (w === 'other') drawOnline(wrap);
        if (w === 'settings') { closeModal(wrap); openSettings('svc'); }
        if (w === 'back') decideWatch(wrap);
      });
      return;
    }
    closeModal(wrap);
    toast(`Opened ${item.title} on ${res.service}${res.party ? ' - for your watch party too' : ''}`);
    render(); refreshOpenTitle();
  } catch (e) {
    fail(e);
    if (wrap.isConnected) watchChoice(wrap);
  }
}

/* ============================================================ settings */

// Your streaming services and sites, in order (Settings → Watching online).
function drawServices(wrap) {
  const box = $('#svc-list', wrap);
  if (!box) return;
  const kinds = [['anime', 'Anime'], ['tv', 'TV'], ['movie', 'Movies']];
  box.innerHTML = wrap.svc.length ? wrap.svc.map((x, i) => `<div class="svc-row ${x.on ? '' : 'off'}" data-i="${i}">
      <label class="svc-on" title="Use it"><input type="checkbox" class="svc-on-box" ${x.on ? 'checked' : ''}></label>
      <div class="svc-main">
        <div class="svc-line"><input class="input svc-name" aria-label="Name" value="${esc(x.name)}" placeholder="Name">
          <input class="input svc-url" aria-label="Search link" value="${esc(x.url)}" placeholder="https://site/search?q={title}" spellcheck="false"></div>
        <div class="svc-line small">${kinds.map(([k, l]) => `<label class="svc-chip"><input type="checkbox" class="svc-type" value="${k}" ${x.types.includes(k) ? 'checked' : ''}>${l}</label>`).join('')}
          <label class="svc-chip check" title="When it's used: only when TMDB or your AI says it has the title in your country, or every time">Check
            <select class="svc-mode">${[['tmdb', 'TMDB'], ['ai', 'AI'], ['off', 'No check']].map(([v, l]) => `<option value="${v}" ${svcMode(x) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      </div>
      <div class="svc-tools">
        <button type="button" class="svc-btn" data-s="svc-try" title="Try it with a search">Try</button>
        <button type="button" class="svc-btn" data-s="svc-up" title="Move up" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" class="svc-btn" data-s="svc-down" title="Move down" ${i < wrap.svc.length - 1 ? '' : 'disabled'}>↓</button>
        <button type="button" class="svc-btn danger" data-s="svc-del" title="Remove">✕</button></div></div>`).join('')
    : '<p class="muted small">No services or sites yet - press <b>+ Add…</b> and click the ones you use.</p>';
  drawServicePicker(wrap);
}

const svcMode = (x) => x.check_mode || (x.check && x.check.length ? 'tmdb' : 'off');

// Click-to-add: the big streaming services, one click each, and your own site.
function drawServicePicker(wrap) {
  const box = $('#svc-picker', wrap);
  if (!box || !wrap.presets) return;
  const have = new Set(wrap.svc.map((x) => (x.name || '').toLowerCase()));
  box.innerHTML = `<div class="svc-picker-head small">Click to add - each one is added to the end of your list.</div>
    <div class="svc-picker-grid">${wrap.presets.map((p, i) => {
      const added = have.has(p.name.toLowerCase());
      return `<button type="button" class="svc-pick ${added ? 'added' : ''}" data-s="svc-pick" data-p="${i}" ${added ? 'disabled' : ''}>
        <span class="svc-pick-mark">${added ? '✓' : '+'}</span>${esc(p.name)}</button>`;
    }).join('')}
    <button type="button" class="svc-pick own" data-s="svc-pick" data-p="own"><span class="svc-pick-mark">+</span>Your own site…</button></div>`;
}

function readServices(wrap) {
  $$('#svc-list .svc-row', wrap).forEach((row) => {
    const x = wrap.svc[Number(row.dataset.i)];
    if (!x) return;
    x.on = $('.svc-on-box', row).checked;
    x.name = $('.svc-name', row).value.trim();
    x.url = $('.svc-url', row).value.trim();
    x.types = $$('.svc-type', row).filter((c) => c.checked).map((c) => c.value);
    x.check_mode = $('.svc-mode', row).value;
    if (x.check_mode !== 'off' && !(x.check || []).length) x.check = [x.name];
  });
  return wrap.svc;
}

async function serviceAction(wrap, a, row) {
  readServices(wrap);
  const i = Number(row?.dataset.i);
  const list = wrap.svc;
  if (a === 'svc-add') { $('#svc-picker', wrap).classList.toggle('hidden'); drawServicePicker(wrap); return; }
  if (a === 'svc-pick') {
    const v = row?.dataset.p ?? '';
    const own = v === 'own';
    const p = own ? { name: '', url: '', check: [], types: ['anime', 'tv', 'movie'] } : wrap.presets[Number(v)];
    if (!p) return;
    list.push({ id: '', name: p.name, url: p.url, check: [...(p.check || [])], check_mode: own || !(p.check || []).length ? 'off' : 'tmdb',
      types: [...(p.types || ['anime', 'tv', 'movie'])], on: true });
    drawServices(wrap);
    const added = $$('#svc-list .svc-row', wrap).pop();
    added?.classList.add('fresh');
    added?.querySelector(own ? '.svc-name' : '.svc-mode')?.focus();
    if (!own) toast(`${p.name} added`);
    return;
  }
  if (a === 'svc-del') list.splice(i, 1);
  else if (a === 'svc-up' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
  else if (a === 'svc-down' && i < list.length - 1) [list[i + 1], list[i]] = [list[i], list[i + 1]];
  else if (a === 'svc-try') {
    const x = list[i];
    if (!x.url) { toast('Paste its search link first', 'error'); return; }
    const sample = x.types.includes('anime') && !x.types.includes('movie') ? 'Frieren' : 'Inception';
    await api('POST', '/api/open', { url: x.url.replace('{title}', encodeURIComponent(sample)) });
    toast(`Opened a search for "${sample}" - check it shows results`);
    return;
  }
  drawServices(wrap);
}

// Your own torrent sites (Settings → Your torrent site), for Get magnet.
function drawSites(wrap) {
  const box = $('#site-list', wrap);
  if (!box) return;
  box.innerHTML = wrap.sites.length ? wrap.sites.map((x, i) => `<div class="site-row ${x.on ? '' : 'off'}" data-i="${i}">
      <label class="svc-on" title="Use it"><input type="checkbox" class="site-on" ${x.on ? 'checked' : ''}></label>
      <div class="svc-main">
        <div class="svc-line"><input class="input site-name" aria-label="Name" value="${esc(x.name)}" placeholder="Name">
          <input class="input site-url" aria-label="Search link" value="${esc(x.url)}" placeholder="https://yoursite/search?q={title}" spellcheck="false"></div>
        <div class="svc-line small">${[['anime', 'Anime'], ['tv', 'TV shows'], ['movie', 'Movies']].map(([k, l]) => `<label class="svc-chip"><input type="checkbox" class="site-type" value="${k}" ${(x.types || ['anime']).includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>
        <div class="site-test-out small"></div></div>
      <div class="svc-tools">
        <button type="button" class="svc-btn" data-s="site-test" title="Search it and show what's read">Test</button>
        <button type="button" class="svc-btn danger" data-s="site-del" title="Remove">✕</button></div></div>`).join('')
    : '<p class="muted small">No torrent site yet.</p>';
}

function readSites(wrap) {
  $$('#site-list .site-row', wrap).forEach((row) => {
    const x = wrap.sites[Number(row.dataset.i)];
    if (!x) return;
    x.on = $('.site-on', row).checked;
    x.name = $('.site-name', row).value.trim();
    x.url = $('.site-url', row).value.trim();
    x.types = $$('.site-type', row).filter((c) => c.checked).map((c) => c.value);
  });
  return wrap.sites;
}

async function siteAction(wrap, a, row) {
  readSites(wrap);
  if (a === 'site-add') {
    wrap.sites.push({ id: '', name: '', url: '', on: true, types: ['anime', 'tv', 'movie'] });
    drawSites(wrap);
    $$('#site-list .site-row', wrap).pop()?.querySelector('.site-name')?.focus();
    return;
  }
  const i = Number(row?.dataset.i);
  if (a === 'site-del') { wrap.sites.splice(i, 1); drawSites(wrap); return; }
  if (a === 'site-test') {
    const out = $('.site-test-out', row);
    out.innerHTML = '<span class="spin-dot"></span> Searching it…';
    try {
      const r = await api('POST', '/api/sites/test', { site: wrap.sites[i] });
      out.innerHTML = r.count
        ? `<span class="ok">✓ ${r.count} results for "${esc(r.query)}"</span> - ${r.with_magnet ? `${r.with_magnet} with their magnet or info hash, ` : ''}${r.with_page ? `${r.with_page} with their own page (where the magnet or info hash is read)` : ''}${r.with_seeders ? `, seeders read for ${r.with_seeders}` : ', no seeders column found (they\'re asked from the torrents instead)'}.
           <ul class="site-examples">${r.examples.map((x) => `<li>${esc(x.name)}${x.size ? ` · ${fmtBytes(x.size)}` : ''}${x.seeders != null ? ` · ${x.seeders} seeders` : ''}</li>`).join('')}</ul>`
        : `<span class="bad">No results read for "${esc(r.query)}"</span> from ${esc(r.url)}. Check the link has {title} where the name goes.`;
    } catch (err) { out.innerHTML = `<span class="bad">${esc(err.message)}</span>`; }
  }
}

// Your own video sites (Settings → Your video sites), for Play online (my sites).
function drawVideoSites(wrap) {
  const box = $('#vsite-list', wrap);
  if (!box) return;
  box.innerHTML = wrap.vsites.length ? wrap.vsites.map((x, i) => `<div class="site-row ${x.on ? '' : 'off'}" data-i="${i}">
      <label class="svc-on" title="Use it"><input type="checkbox" class="vsite-on" ${x.on ? 'checked' : ''}></label>
      <div class="svc-main">
        <div class="svc-line"><input class="input vsite-name" aria-label="Name" value="${esc(x.name)}" placeholder="Name">
          <input class="input vsite-url" aria-label="Search link" value="${esc(x.url)}" placeholder="https://yoursite/search?q={title}" spellcheck="false"></div>
        <div class="svc-line small">${[['anime', 'Anime'], ['tv', 'TV shows'], ['movie', 'Movies']].map(([k, l]) => `<label class="svc-chip"><input type="checkbox" class="vsite-type" value="${k}" ${(x.types || []).includes(k) ? 'checked' : ''}>${l}</label>`).join('')}
          <label class="svc-chip check" title="Where it plays">Opens in
            <select class="vsite-open">${[['player', 'the player'], ['browser', 'a browser window']].map(([v, l]) => `<option value="${v}" ${(x.open || 'player') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <div class="site-test-out small"></div></div>
      <div class="svc-tools">
        <button type="button" class="svc-btn" data-s="vsite-test" title="Search it and show what's read">Test</button>
        <button type="button" class="svc-btn" data-s="vsite-diag" title="Play an episode from it step by step, and see each step">Test an episode</button>
        ${REMOTE || onPhone() ? '' : '<button type="button" class="svc-btn" data-s="vsite-teach" title="Its search can\'t be found? Search it once yourself, and the app learns how">Teach it</button>'}
        <button type="button" class="svc-btn danger" data-s="vsite-del" title="Remove">✕</button></div></div>`).join('')
    : '<p class="muted small">No video site yet.</p>';
}

function readVideoSites(wrap) {
  $$('#vsite-list .site-row', wrap).forEach((row) => {
    const x = wrap.vsites[Number(row.dataset.i)];
    if (!x) return;
    x.on = $('.vsite-on', row).checked;
    x.name = $('.vsite-name', row).value.trim();
    x.url = $('.vsite-url', row).value.trim();
    x.types = $$('.vsite-type', row).filter((c) => c.checked).map((c) => c.value);
    x.open = $('.vsite-open', row).value;
  });
  return wrap.vsites;
}

async function videoSiteAction(wrap, a, row) {
  readVideoSites(wrap);
  if (a === 'vsite-add') {
    wrap.vsites.push({ id: '', name: '', url: '', on: true, types: ['anime', 'tv', 'movie'], open: 'player', ap: false, ak: false, ra: false });
    drawVideoSites(wrap);
    $$('#vsite-list .site-row', wrap).pop()?.querySelector('.vsite-name')?.focus();
    return;
  }
  const i = Number(row?.dataset.i);
  if (a === 'vsite-del') { wrap.vsites.splice(i, 1); drawVideoSites(wrap); return; }
  if (a === 'vsite-diag') { openSiteTest(wrap.vsites[i]); return; }
  if (a === 'vsite-teach') { teachSite(wrap, i, row); return; }
  if (a === 'vsite-test') {
    const out = $('.site-test-out', row);
    const site = wrap.vsites[i];
    if (site.url && !/\{(title|query)\}/.test(site.url)) {
      // Just the site's address: its search link is found (by searching it) and filled in.
      out.innerHTML = '<span class="spin-dot"></span> Finding its search link…';
      try {
        const f = await api('POST', '/api/video-sites/find-search', { url: site.url, types: site.types });
        if (!f.ok) { out.innerHTML = `<span class="bad">${esc(f.error)}</span>`; return; }
        site.url = f.url;
        $('.vsite-url', row).value = f.url;
      } catch (err) { out.innerHTML = `<span class="bad">${esc(err.message)}</span>`; return; }
    }
    out.innerHTML = '<span class="spin-dot"></span> Searching it…';
    try {
      const r = await api('POST', '/api/video-sites/test', { site: wrap.vsites[i] });
      out.innerHTML = r.count
        ? `<span class="ok">✓ ${r.count} results read for "${esc(r.query)}"</span>, best match first:
           <ul class="site-examples">${r.examples.map((x) => `<li>${esc(x.name)} · ${x.score}% match</li>`).join('')}</ul>`
        : `<span class="bad">No results read for "${esc(r.query)}"</span> from ${esc(r.url)}. Check the link has {title} where the name goes.`;
    } catch (err) { out.innerHTML = `<span class="bad">${esc(err.message)}</span>`; }
  }
}

// Teach a site its search: the site in a window the app watches; you search it for a well-known
// title the way you would anyway, and the address its search goes to becomes its search link.
async function teachSite(wrap, i, row) {
  const site = wrap.vsites[i];
  if (!site.url) { toast('Paste its address first', 'error'); return; }
  let job;
  try { job = await api('POST', '/api/video-sites/teach', { url: site.url, types: site.types }); } catch (err) { fail(err); return; }
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Teach ${esc(site.name || 'this site')} its search</h2>
    <p class="sub">The site is open in a window beside this. Search it for <b>${esc(job.title)}</b> the way you always do (its search box,
      then Enter or its search button). That's all - this window shows when it's learned.</p>
    <p class="teach-out"><span class="spin-dot"></span> Watching for its search…</p>
    <div class="btns"><button class="btn btn-red hidden" data-teach="use">Use it</button><button class="btn btn-ghost" data-teach="close">Close</button></div></div>`);
  let learned = '', timer = 0;
  const look = async () => {
    if (!m.isConnected) return;
    let v;
    try { v = await again(() => api('GET', `/api/video-sites/teach/${job.id}`)); } catch { return; }
    if (v.url) {
      learned = v.url;
      $('.teach-out', m).innerHTML = `<span class="ok">✓ Learned:</span> <code>${esc(v.url)}</code>`;
      $('[data-teach="use"]', m).classList.remove('hidden');
    } else if (!v.open) {
      $('.teach-out', m).innerHTML = `<span class="bad">The window was closed before a search was seen.</span>
        If its results show as you type, without the address changing, press Enter (or its search button) in its box.`;
      return;
    }
    timer = setTimeout(look, 1500);
  };
  m.onClose = () => { clearTimeout(timer); api('DELETE', `/api/video-sites/teach/${job.id}`).catch(() => {}); };
  m.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-teach]')?.dataset.teach;
    if (t === 'close') closeModal(m);
    else if (t === 'use' && learned) {
      site.url = learned;
      const input = $('.vsite-url', row);
      if (input) input.value = learned;
      closeModal(m);
      toast('Learned its search - press Save to keep it');
      $('[data-s="vsite-test"]', row)?.click();
    }
  });
  look();
}

// A video site's "Test an episode": the whole way from the search to the video, each step shown.
function openSiteTest(site) {
  const titles = S.items.filter((i) => (site.types || []).includes(i.type)).sort((a, b) => a.title.localeCompare(b.title));
  if (!site.url) { toast('Paste its search link first', 'error'); return; }
  if (!titles.length) { toast(`Add a title it's for (${(site.types || []).map((t) => TYPE_PLURAL[t]).join(', ')}) to your list first`, 'error'); return; }
  const m = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Test ${esc(site.name || 'your site')} with an episode</h2>
    <p class="sub">Goes the whole way - the search, the title's page, the episode, its video - from scratch, and shows what it found at each step.</p>
    <div class="mv-row"><label class="field" style="flex:1"><span>Title</span><select class="select" id="st-title">
      ${titles.map((t) => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('')}</select></label>
      <label class="field mv-ep"><span>Season</span><input class="input q-num" id="st-season" type="number" min="1" value="1"></label>
      <label class="field mv-ep"><span>Episode</span><input class="input q-num" id="st-ep" type="number" min="1" value="1"></label></div>
    <div class="btns"><button class="btn btn-red" data-st="run">Run the test</button></div>
    <div id="st-out"></div></div>`, 'site-test-modal');
  $('[data-st="run"]', m).addEventListener('click', async (e) => {
    const out = $('#st-out', m);
    e.target.disabled = true;
    out.innerHTML = `<p class="muted"><span class="spin-dot"></span> Testing… ${S.status.catch_videos ? 'this can take up to a minute when the hidden browser is needed.' : ''}</p>`;
    try {
      const r = await api('POST', '/api/video-sites/diagnose', { site, item_id: $('#st-title', m).value,
        season: Number($('#st-season', m).value) || 1, episode: Number($('#st-ep', m).value) || 1 });
      out.innerHTML = `<div class="${r.ok ? 'ok' : 'bad'}" style="margin:14px 0 8px"><b>${r.ok ? '✓ Found the video' : `✗ ${esc(r.error)}`}</b></div>
        <ol class="st-steps">${r.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
        ${r.url ? `<p class="small">Video: <code>${esc(r.url)}</code></p>` : ''}
        ${r.page ? `<button class="btn btn-ghost btn-sm" data-st="page">Open the episode's page in the browser</button>` : ''}`;
      $('[data-st="page"]', out)?.addEventListener('click', () => api('POST', '/api/open', { url: r.page }).catch(fail));
    } catch (err) { out.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
    e.target.disabled = false;
  });
}

const COUNTRIES = 'PK IN AE SA QA KW OM BH BD LK NP AF IR TR EG MA US CA GB IE AU NZ DE FR IT ES NL BE SE NO DK FI PL PT CH AT CZ RO GR HU JP KR CN HK TW SG MY ID TH PH VN BR MX AR CL CO PE ZA NG KE'.split(' ');

// The browser choice: built-in, recommended (auto), each browser found, yours, or Browse.
function browserOptions(s, data) {
  const cur = s.browser_path || '';
  const found = data.browsers || [];
  const auto = data.status.browser && data.status.browser !== 'builtin' ? data.status.browser : '';
  const autoName = auto ? (found.find((b) => b.path === auto)?.name || auto.split(/[\\/]/).pop().replace(/\.(exe|app)$/i, '')) : 'your default browser';
  const opts = [['', `Recommended - ${autoName}`], ['builtin', 'Built-in browser (a window of this app)'],
    ...found.filter((b) => b.path !== auto || cur === b.path).map((b) => [b.path, b.name])];
  if (cur && !opts.some(([v]) => v === cur)) opts.push([cur, `${cur.split(/[\\/]/).pop()} (yours)`]);
  opts.push(['__browse', 'Another… (Browse)']);
  return opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

function playerOptions(s, data) {
  const cur = s.custom_player_path || '';
  const opts = (data.players || []).map((p) => [p.path, p.name]);
  if (!cur) opts.unshift(['', 'Choose one…']);
  else if (!opts.some(([v]) => v === cur)) opts.push([cur, `${cur.split(/[\\/]/).pop()} (yours)`]);
  opts.push(['__browse', 'Another… (Browse)']);
  return opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

// A profile picture: zoomed and moved inside the circle, then Save (made small, as a JPEG data link).
function openCropper(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('unreadable'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('unreadable'));
      img.onload = () => {
        const SIZE = 260;
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const base = Math.max(SIZE / w, SIZE / h);
        const st = { zoom: 1, x: 0, y: 0 };
        const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad center">
          <h2>Your picture</h2><p class="sub">Drag it to move it, and zoom, until it sits right in the circle.</p>
          <div class="crop-stage" style="width:${SIZE}px;height:${SIZE}px"><img src="${reader.result}" alt="" draggable="false"><div class="crop-ring"></div></div>
          <label class="crop-zoom"><span>−</span><input type="range" min="1" max="4" step="0.01" value="1"><span>+</span></label>
          <div class="btns" style="justify-content:center"><button class="btn btn-red" data-c="save">Save</button>
            <button class="btn btn-ghost" data-c="cancel">Cancel</button></div></div>`, 'crop-modal');
        let done = false;
        const finish = (v) => { if (!done) { done = true; resolve(v); } };
        wrap.onClose = () => finish(null);
        const stage = $('.crop-stage', wrap);
        const pic = $('.crop-stage img', stage);
        const range = $('.crop-zoom input', wrap);
        const clamp = () => {
          const scale = base * st.zoom;
          const mx = Math.max(0, (w * scale - SIZE) / 2);
          const my = Math.max(0, (h * scale - SIZE) / 2);
          st.x = Math.min(mx, Math.max(-mx, st.x));
          st.y = Math.min(my, Math.max(-my, st.y));
        };
        const draw = () => {
          clamp();
          pic.style.width = `${w * base * st.zoom}px`;
          pic.style.height = `${h * base * st.zoom}px`;
          pic.style.transform = `translate(calc(-50% + ${st.x}px), calc(-50% + ${st.y}px))`;
        };
        draw();
        let drag = null;
        stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX - st.x, y: e.clientY - st.y }; stage.setPointerCapture(e.pointerId); });
        stage.addEventListener('pointermove', (e) => { if (drag) { st.x = e.clientX - drag.x; st.y = e.clientY - drag.y; draw(); } });
        stage.addEventListener('pointerup', () => { drag = null; });
        stage.addEventListener('wheel', (e) => {
          e.preventDefault();
          st.zoom = Math.min(4, Math.max(1, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
          range.value = st.zoom;
          draw();
        }, { passive: false });
        range.addEventListener('input', () => { st.zoom = Number(range.value); draw(); });
        wrap.addEventListener('click', (e) => {
          const c = e.target.closest('[data-c]')?.dataset.c;
          if (c === 'cancel') closeModal(wrap);
          if (c !== 'save') return;
          const out = 128;
          const scale = base * st.zoom;
          const side = SIZE / scale;                       // the circle's size in the picture's own pixels
          const cx = w / 2 - st.x / scale;
          const cy = h / 2 - st.y / scale;
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = out;
          const g = canvas.getContext('2d');
          g.fillStyle = '#111';
          g.fillRect(0, 0, out, out);
          g.drawImage(img, cx - side / 2, cy - side / 2, side, side, 0, 0, out, out);
          let q = 0.85;
          let data = canvas.toDataURL('image/jpeg', q);
          while (data.length > 11000 && q > 0.3) { q -= 0.1; data = canvas.toDataURL('image/jpeg', q); }
          finish(data);
          closeModal(wrap);
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// A window that's open already (or on its way) isn't opened twice by a second click.
const opening = new Set();
const isOpen = (cls) => !!$(`#modal-root .${cls}`);

async function openSettings(focus = '') {
  if (opening.has('settings') || isOpen('settings-modal')) return;
  // On a phone or narrow window the setup guide would cover Settings: it shrinks to its tab.
  if (S.guide && !S.guide.min && innerWidth < 900) { S.guide.min = true; drawGuideBox(); }
  let data;
  opening.add('settings');
  try { data = await api('GET', '/api/settings'); } catch (e) { fail(e); return; } finally { opening.delete('settings'); }
  const s = data.settings;
  const mac = data.status.platform === 'darwin';
  const sync = data.status.sync || {};
  const countries = [...new Set([s.region, ...COUNTRIES])]
    .map((c) => ({ c, name: regionName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  const simple = (s.mode || 'full') === 'simple';
  const card = (id, title, body, cls = '') => `<section class="set-card ${cls}" id="set-${id}"><h4>${title}</h4>${body}</section>`;
  const nav = [['keys', 'Online info'], ['data', 'Your data'], ['online', 'Watching online'], ['video', 'Your own sites'],
    ...(simple ? [] : [['torrents', 'Torrent sites'], ['downloads', 'Downloads']]), ['ai', 'AI helpers'], ['look', 'Look'], ['party', 'Watch together'],
    ...(onPhone() ? [] : [['phone', REMOTE ? 'This device' : 'Use on your phone']])];
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><form class="modal-pad set-form" autocomplete="off">
    <div class="set-top"><h2>Settings</h2>
      <button class="btn btn-white btn-sm" type="button" data-s="guide">🧭 Setup guide</button>
      <div class="seg mode-seg" role="group" aria-label="App version">
        <button type="button" class="${simple ? '' : 'on'}" data-s="mode" data-mode="full">Full</button>
        <button type="button" class="${simple ? 'on' : ''}" data-s="mode" data-mode="simple">Simple</button></div></div>
    <div class="set-layout"><nav class="set-nav">${nav.map(([id, l]) => `<a href="#" data-go="${id}">${l}</a>`).join('')}</nav>
    <div class="set-cards">
    ${card('keys', 'Online info', `
    <label class="field"><span>TMDB token (movies & TV shows)</span>
      <input class="input" name="tmdb_api_key" type="password" value="${esc(s.tmdb_api_key)}" placeholder="Paste your API Read Access Token or API Key">
      <small>themoviedb.org → profile → Settings → API.</small></label>
    <label class="field"><span>MyAnimeList Client ID (anime)</span>
      <input class="input" name="mal_client_id" type="password" value="${esc(s.mal_client_id)}" placeholder="Paste your Client ID">
      <small>myanimelist.net/apiconfig → your app → Client ID.</small></label>
    <div class="btns"><button class="btn btn-ghost btn-sm" type="button" data-s="show">Show keys</button>
      <button class="btn btn-ghost btn-sm" type="button" data-s="test">Save & test keys</button>
      <button class="btn btn-ghost btn-sm" type="button" data-s="import-mal">Import my MyAnimeList list…</button><span id="test-out" class="small"></span></div>`)}
    ${card('data', 'Your data', `
    <label class="field"><span>Sync or data save folder</span>
      <div class="input-row"><input class="input" name="sync_folder" value="${esc(s.sync_folder)}" placeholder="The app's own folder">
      <button class="btn btn-ghost btn-sm" type="button" data-s="sync-browse">Choose…</button>
      ${s.sync_folder ? '<button class="btn btn-ghost btn-sm" type="button" data-s="sync-off">Use the app\'s own folder</button>' : ''}</div>
      <small>${sync.problem ? `<span class="bad">${esc(sync.problem)}</span> ` : s.sync_folder ? `<span class="ok">✓</span> Your list is kept in ${esc(sync.file)}. ` : ''}
        Any folder works. To sync between computers, choose the same folder on each one and make it available offline -
        for example with Google Drive for desktop, OneDrive or Dropbox (Syncthing works too).</small></label>`, 'desktop-only')}
    ${card('online', 'Watching online', `
    <label class="field"><span>Your country</span>
      <select class="select" name="region">${countries.map(({ c, name }) => `<option value="${c}" ${c === s.region ? 'selected' : ''}>${esc(name)} (${c})</option>`).join('')}</select></label>
    <label class="field desktop-only"><span>Browser</span>
      <div class="input-row"><select class="select" id="browser-pick">${browserOptions(s, data)}</select>
      <button class="btn btn-ghost btn-sm" type="button" data-s="browser">Browse…</button>
      <button class="btn btn-ghost btn-sm" type="button" data-s="sign-out" title="Forget every login in the built-in browser">Sign out of sites</button></div>
      <input type="hidden" name="browser_path" value="${esc(s.browser_path)}"></label>
    <label class="check-row desktop-only"><input type="checkbox" name="adblock" ${s.adblock !== false ? 'checked' : ''}> Block ads and pop-ups in the built-in browser</label>
    <div class="field" id="svc-field"><span>Your streaming services</span>
      <div id="svc-list"></div>
      <div class="btns"><button class="btn btn-ghost btn-sm" type="button" data-s="svc-add">+ Add…</button></div>
      <div id="svc-picker" class="svc-picker hidden"></div></div>`)}
    ${card('video', 'Your own sites', `
    <label class="field"><span>When a title has no site chosen</span>
      <select class="select" name="site_order">
        <option value="fastest" ${s.site_order !== 'mine' ? 'selected' : ''}>Play from whichever site finds it first</option>
        <option value="mine" ${s.site_order === 'mine' ? 'selected' : ''}>Play from my sites in their order (wait for the first one)</option></select>
      <small>All your sites are searched at once either way.</small></label>
    <div class="field"><div id="vsite-list"></div>
      <div class="btns"><button class="btn btn-ghost btn-sm" type="button" data-s="vsite-add">+ Add a site</button>
        <button class="btn btn-ghost btn-sm" type="button" data-s="rec-video">★ Add recommended</button>
        <button class="btn btn-ghost btn-sm" type="button" data-s="moe" title="A list of sites, kept up to date by others">None working? everythingmoe.com</button></div></div>`)}
    ${simple ? '' : card('torrents', 'Torrent sites', `
    <div class="field"><div id="site-list"></div>
      <div class="btns"><button class="btn btn-ghost btn-sm" type="button" data-s="site-add">+ Add a site</button>
        <button class="btn btn-ghost btn-sm" type="button" data-s="rec-torrent">★ Add recommended</button></div></div>`)}
    ${simple ? '' : card('downloads', 'Downloads', `
    <label class="field"><span>Downloads folder</span>
      <div class="input-row"><input class="input" name="downloads_folder" value="${esc(s.downloads_folder)}" placeholder="The one folder all your downloads go into" ${REMOTE ? 'readonly' : ''}>
      ${REMOTE ? '' : '<button class="btn btn-ghost btn-sm" type="button" data-s="dl-browse">Choose…</button>'}</div>
      ${REMOTE ? `<small class="muted">Chosen on the ${esc(pcName())} itself.</small>` : ''}
      <small>${S.library.error ? `<span class="bad">${esc(S.library.error)}</span>`
        : s.downloads_folder ? `<span class="ok">✓</span> ${S.library.videos || 0} videos found, ${Object.keys(S.library.items || {}).length} titles matched${(S.library.questions || []).length ? `, ${S.library.questions.length} to sort` : ''}.` : ''}</small></label>
    <div class="btns folder-btns">
      ${s.downloads_folder ? '<button class="btn btn-ghost btn-sm" type="button" data-s="dl-extra" title="Downloads no title uses: ones you took out of a title or told it to ignore - link them again">Extra files…</button>' : ''}
      ${onPhone() || REMOTE ? '' : `${s.downloads_folder ? '<button class="btn btn-ghost btn-sm" type="button" data-s="open-downloads">📂 Open downloads folder</button>' : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-s="open-data" title="Where the app keeps its own things: your settings and keys, what it remembers">📂 Open app data folder</button>
        ${s.sync_folder ? '<button class="btn btn-ghost btn-sm" type="button" data-s="open-sync">📂 Open sync folder</button>' : ''}`}</div>`)}
    ${card('ai', 'AI helpers <span class="tag-optional">optional</span>', `
    <div id="ai-list"></div>
    <div class="svc-add"><select class="select" id="ai-preset"><option value="">+ Add your own AI…</option></select></div>`)}
    ${card('look', 'Look', `
    <div class="theme-pick">${THEMES.map(([v, l, a, b]) => `<button type="button" class="theme-chip ${(s.theme || 'violet') === v ? 'on' : ''}" data-s="theme" data-theme="${v}">
      <i style="background:linear-gradient(135deg, ${a}, ${b})"></i>${l}</button>`).join('')}</div>
    <input type="hidden" name="theme" value="${esc(s.theme || 'violet')}">
    <label class="check-row sound-row" title="Sounds"><input type="checkbox" name="sounds" ${s.sounds !== false ? 'checked' : ''}> <span aria-hidden="true">🔊</span> Sounds</label>`)}
    ${card('party', 'Watch together', `
    <label class="field"><span>Your name</span>
      <input class="input" name="party_name" value="${esc(s.party_name)}" placeholder="e.g. Ali"></label>
    <div class="field"><span>Your picture</span>
      <div class="avatar-row"><span class="pd-avatar big" id="avatar-preview">${s.party_avatar ? `<img src="${esc(s.party_avatar)}" alt="">` : esc((s.party_name || '?').slice(0, 1).toUpperCase())}</span>
        <button class="btn btn-ghost btn-sm" type="button" data-s="avatar">Choose a picture…</button>
        <button class="btn btn-ghost btn-sm ${s.party_avatar ? '' : 'hidden'}" type="button" data-s="avatar-off">Remove</button>
        <input type="file" id="avatar-file" accept="image/*" hidden></div>
      <input type="hidden" name="party_avatar" value="${esc(s.party_avatar || '')}"></div>
    <label class="field"><span>Watch-party server</span>
      <div class="input-row"><input class="input" name="party_server" value="${esc(s.party_server)}" placeholder="syncplay.pl:8999">
      <button class="btn btn-ghost btn-sm" type="button" data-s="find-server">Find a working server</button></div></label>`)}
    ${onPhone() ? '' : card('phone', REMOTE ? 'This device' : 'Use on your phone', '<div id="phone-card"><div class="spinner"></div></div>')}
    </div></div>
    <div class="set-save"><button class="btn btn-red" type="submit">Save</button>
      <button class="btn btn-ghost" type="button" data-s="cancel">Cancel</button>
      <span class="unsaved-note hidden">You have changes that aren't saved yet - press Save to keep them.</span></div>
  </form>`, 'settings-modal');
  const form = $('form', wrap);
  wrap.onClose = () => applyTheme(S.status.theme);       // a theme tried but not saved goes back
  $('#avatar-file', wrap).addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const pic = await openCropper(file);
      if (!pic) return;
      form.party_avatar.value = pic;
      $('#avatar-preview', wrap).innerHTML = `<img src="${pic}" alt="">`;
      $('[data-s="avatar-off"]', wrap).classList.remove('hidden');
    } catch { toast("That picture couldn't be read", 'error'); }
  });
  wrap.svc = JSON.parse(JSON.stringify(s.services || []));
  wrap.sites = JSON.parse(JSON.stringify(s.torrent_sites || []));
  drawSites(wrap);
  wrap.vsites = JSON.parse(JSON.stringify(s.video_sites || []));
  drawVideoSites(wrap);
  {
    const custom = JSON.parse(JSON.stringify(s.ai_custom || []));
    const known = ['gemini', 'groq', 'openrouter', ...custom.map((c) => `custom:${c.id}`)];
    const order = [...(s.ai_order || []).filter((x) => known.includes(x)), ...known.filter((x) => !(s.ai_order || []).includes(x))];
    wrap.st = wrap.st || {};
    wrap.st.ai = { order, custom, settings: { ...s }, status: data.status };
    drawAiList(wrap);
    api('GET', '/api/settings/ai-presets').then(({ presets }) => {
      wrap.st.ai.presets = presets;
      $('#ai-preset', wrap).innerHTML = `<option value="">+ Add your own AI…</option>${presets.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}<option value="other">Another (any OpenAI-style API)…</option>`;
    }).catch(() => {});
    $('#ai-preset', wrap).addEventListener('change', (e) => {
      const v = e.target.value;
      if (!v) return;
      readAiList(wrap);
      const p = v === 'other' ? { name: '', kind: 'openai', url: '', keys: '' } : wrap.st.ai.presets[Number(v)];
      const id = Math.random().toString(36).slice(2, 10);
      wrap.st.ai.custom.push({ id, name: p.name, kind: p.kind, url: p.url, key: '', model: '', keys: p.keys });
      wrap.st.ai.order.push(`custom:${id}`);
      e.target.value = '';
      drawAiList(wrap);
      $(`#ai-list [data-id="custom:${id}"] ${v === 'other' ? '.ai-name' : '.ai-key'}`, wrap)?.focus();
    });
  }
  drawServices(wrap);
  drawPhoneCard(wrap);
  api('GET', '/api/services/presets').then(({ presets }) => { wrap.presets = presets; drawServicePicker(wrap); }).catch(() => {});
  if (focus === 'svc') $('#svc-picker', wrap).classList.remove('hidden');
  const spot = { svc: '#svc-field', tmdb: '[name=tmdb_api_key]', mal: '[name=mal_client_id]', sync: '[name=sync_folder]',
    downloads: '[name=downloads_folder]', ai: '#ai-list', country: '[name=region]', sites: '#site-list', video: '#vsite-list',
    browser: '[data-s="browser"]', phone: '#set-phone' }[focus];
  if (spot) {
    setTimeout(() => {
      const el = $(spot, wrap);
      const field = el?.closest('.field') || el;
      field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      field?.classList.add('flash');
      setTimeout(() => field?.classList.remove('flash'), 2400);
      if (el?.matches('input')) el.focus({ preventScroll: true });
    }, 80);
  }
  $('#browser-pick', wrap).addEventListener('change', (e) => {
    if (e.target.value === '__browse') { e.target.value = form.browser_path.value; $('[data-s="browser"]', wrap).click(); return; }
    form.browser_path.value = e.target.value;
  });
  // The side list of sections: jumps to one.
  $('.set-nav', wrap).addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (!a) return;
    e.preventDefault();
    $(`#set-${a.dataset.go}`, wrap)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const values = () => {
    const f = new FormData(form);
    return {
      tmdb_api_key: f.get('tmdb_api_key'), mal_client_id: f.get('mal_client_id'), region: f.get('region'),
      services: readServices(wrap), video_sites: readVideoSites(wrap), site_order: f.get('site_order') || 'fastest',
      ...($('#site-list', wrap) ? { torrent_sites: readSites(wrap) } : {}),
      browser_path: f.get('browser_path'), sync_folder: f.get('sync_folder'),
      ...(form.downloads_folder ? { downloads_folder: f.get('downloads_folder') } : {}),
      gemini_api_key: f.get('gemini_api_key'), groq_api_key: f.get('groq_api_key'), openrouter_api_key: f.get('openrouter_api_key'),
      ...(() => { const st = readAiList(wrap); return { ai_custom: st.custom.map(({ keys, ...c }) => c), ai_order: st.order }; })(),
      theme: f.get('theme'), sounds: form.sounds.checked,
      ...(form.adblock ? { adblock: form.adblock.checked } : {}),
      party_name: f.get('party_name'), party_server: f.get('party_server'), party_avatar: f.get('party_avatar'),
    };
  };
  const save = async () => {
    const res = await api('PUT', '/api/settings', values());
    saved = JSON.stringify(values());
    unsaved();
    await reload();  // turning sync on can bring in titles from the other computer
    return res;
  };
  // A small reminder while something is changed but not saved yet.
  let saved = JSON.stringify(values());
  const unsaved = () => $('.unsaved-note', wrap)?.classList.toggle('hidden', JSON.stringify(values()) === saved);
  form.addEventListener('input', unsaved);
  form.addEventListener('change', unsaved);
  form.addEventListener('click', () => setTimeout(unsaved, 50));
  // Closed with changes not saved (×, Escape, a click beside it): asked whether to keep them.
  wrap.beforeClose = () => {
    if (wrap.leaving || !form.isConnected || JSON.stringify(values()) === saved) return true;
    const ask = openModal(`<div class="modal-pad"><h2>Save your changes?</h2>
      <p class="sub">You changed some settings without saving them.</p>
      <div class="btns"><button class="btn btn-red" data-u="save">Save</button><button class="btn btn-ghost" data-u="drop">Don't save</button>
      <button class="btn btn-ghost" data-u="stay">Keep editing</button></div></div>`);
    ask.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-u]')?.dataset.u;
      if (!u) return;
      closeModal(ask);
      if (u === 'stay') return;
      if (u === 'save') { try { await save(); toast('Settings saved'); } catch (err) { fail(err); return; } }
      else applyTheme(S.status.theme);
      wrap.leaving = true;
      closeModal(wrap);
    });
    return false;
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await save(); toast('Settings saved'); wrap.leaving = true; closeModal(wrap); } catch (err) { fail(err); }
  });
  form.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-s]')?.dataset.s;
    if (!a) return;
    try {
      if (a === 'cancel') { applyTheme(S.status.theme); wrap.leaving = true; closeModal(wrap); }
      else if (a === 'avatar') $('#avatar-file', wrap).click();
      else if (a === 'mode') {
        const mode = e.target.closest('[data-mode]').dataset.mode;
        if (mode === (S.status.mode || 'full')) return;
        if (!(await confirmModal(`Switch to the ${mode} version?`, mode === 'simple'
          ? 'The app starts again with watching online only. Your torrents, downloads and their settings are kept for when you switch back.'
          : 'The app starts again with everything: downloads, torrents, streaming services and your own sites.', 'Switch'))) return;
        await save();
        await api('PUT', '/api/settings', { mode, ask_guide: true });
        location.reload();
      } else if (a === 'rec-video' || a === 'rec-torrent') {
        const video = a === 'rec-video';
        const list = video ? wrap.vsites : wrap.sites;
        if (video) readVideoSites(wrap); else readSites(wrap);
        const added = addRecommended(list, video ? RECOMMENDED.video : RECOMMENDED.torrent);
        if (video) drawVideoSites(wrap); else drawSites(wrap);
        toast(added ? `Added ${added} recommended site${added === 1 ? '' : 's'} - press Save to keep them` : 'The recommended sites are already in your list');
      } else if (a === 'moe') api('POST', '/api/open', { url: 'https://everythingmoe.com' }).catch(fail);
      else if (a === 'find-server') {
        e.target.disabled = true;
        try { const r = await api('POST', '/api/party-server/find'); form.party_server.value = r.server; toast(`${r.server} works - saved, watch parties use it now`); }
        finally { e.target.disabled = false; }
      }
      else if (a === 'avatar-off') {
        form.party_avatar.value = '';
        $('#avatar-preview', wrap).textContent = (form.party_name.value || '?').slice(0, 1).toUpperCase();
        e.target.classList.add('hidden');
      } else if (a === 'sign-out') {
        if (!(await confirmModal('Sign out of every site?', 'Every login and cookie saved in the built-in browser is forgotten (fully, the next time the app opens). Your list and settings stay.', 'Sign out'))) return;
        await api('POST', '/api/window', { kind: 'sign-out' });
        toast('Signed out of every site in the built-in browser');
      } else if (a === 'theme') {
        const b = e.target.closest('[data-theme]');
        form.theme.value = b.dataset.theme;
        $$('.theme-chip', wrap).forEach((c) => c.classList.toggle('on', c === b));
        applyTheme(b.dataset.theme);
      }
      else if (a === 'show') {
        $$('input[type=password], input[data-shown]', form).forEach((i) => {
          i.dataset.shown = '1';
          i.type = i.type === 'password' ? 'text' : 'password';
        });
      } else if (a === 'browser' || a === 'player-browse') {
        const browser = a === 'browser';
        const { path } = await browse(mac
          ? { kind: 'file', types: 'app', title: browser ? 'Choose a browser' : 'Choose a media player', initial: '/Applications' }
          : { kind: 'file', types: 'exe', title: browser ? 'Choose a browser (its .exe)' : 'Choose a media player (its .exe)' });
        if (path) {
          const field = browser ? form.browser_path : form.custom_player_path;
          const pick = $(browser ? '#browser-pick' : '#player-pick', wrap);
          field.value = path;
          if (![...pick.options].some((o) => o.value === path)) pick.add(new Option(path.split(/[\\/]/).pop().replace(/\.(exe|app)$/i, '') + ' (yours)', path), pick.options.length - 1);
          pick.value = path;
        }
      } else if (['ai-up', 'ai-down', 'ai-del', 'ai-test-custom'].includes(a)) {
        await aiListAction(wrap, a, e.target.closest('[data-s]'));
      } else if (a.startsWith('vsite-')) {
        await videoSiteAction(wrap, a, e.target.closest('[data-i]'));
      } else if (a === 'guide') {
        closeModal(wrap);
        startGuide(Number(prefGet('guideStep', '0')) || 0);
      } else if (a.startsWith('site-')) {
        await siteAction(wrap, a, e.target.closest('[data-i]'));
      } else if (a.startsWith('svc-')) {
        await serviceAction(wrap, a, e.target.closest(a === 'svc-pick' ? '[data-p]' : '[data-i]'));
      } else if (a === 'open-downloads' || a === 'open-data' || a === 'open-sync') {
        await api('POST', '/api/open-place', { which: a.slice(5) });
      } else if (a === 'dl-extra') {
        openExtraFiles();
      } else if (a === 'dl-browse') {
        const { path } = await browse({ kind: 'folder', title: 'Choose your downloads folder', initial: form.downloads_folder.value });
        if (path) form.downloads_folder.value = path;
      } else if (a === 'sync-browse') {
        const { path } = await browse({ kind: 'folder', title: 'Choose a folder both computers sync', initial: form.sync_folder.value });
        if (path) {
          // Applied straight away: no need to remember to press Save.
          form.sync_folder.value = path;
          await save();
          toast('Syncing through that folder now');
          closeModal(wrap); openSettings();
        }
      } else if (a === 'ai-test') {
        await testAiKey(form, e.target.closest('[data-s]'));
      } else if (a === 'sync-off') {
        form.sync_folder.value = '';
        await save();
        toast('Sync turned off - your list stays on this computer');
        closeModal(wrap); openSettings();
      } else if (a === 'test') {
        const out = $('#test-out', form);
        out.textContent = 'Testing…';
        await save();
        const r = await api('POST', '/api/settings/test');
        out.innerHTML = `TMDB: ${r.tmdb ? `<span class="bad">✗ ${esc(r.tmdb)}</span>` : '<span class="ok">✓ working</span>'} &nbsp;
          MyAnimeList: ${r.mal ? `<span class="bad">✗ ${esc(r.mal)}</span>` : '<span class="ok">✓ working</span>'}`;
      }
    } catch (err) { fail(err); }
  });
}

/* ======================================================== setup guide */

// When the app opens: "Do you want help setting it up?" (until "Don't show this
// again"). The guide goes through each step, one at a time, with what to do,
// the links and Settings opened at the right place, and moves on by itself
// when the step is done. Optional steps can be skipped. Settings → Setup guide
// brings it back any time.
const SITE_FORMAT = `Search for any title on the site, copy the address of the results page, and put <b>{title}</b> where the name was
  - for example <code>https://example-site/search?keyword=Frieren</code> becomes <code>https://example-site/search?keyword={title}</code>. Leave {title} exactly as written.`;

const GUIDE_STEPS = [
  { id: 'tmdb', title: 'Get your TMDB token (movies & TV)', focus: 'tmdb', done: () => !!S.status.tmdb,
    links: [['Join TMDB', 'https://www.themoviedb.org/signup'], ['TMDB API page', 'https://www.themoviedb.org/settings/api']],
    body: `<p>TMDB is where Watch Anything gets the info for movies and TV shows.</p><ol>
      <li>Go to themoviedb.org and click <b>Join TMDB</b>. Make an account, then click the link in the email TMDB sends you.</li>
      <li>Log in, click your profile picture (top right) → <b>Settings</b> → <b>API</b>.</li>
      <li>Click <b>Create</b> (or "click here to request an API key"), choose <b>Developer</b> and accept the terms.</li>
      <li>Fill in the form: Type of use <b>Personal</b>, Application name <b>Watch Anything</b>, Application URL <b>http://localhost</b>
        (if it's refused, <b>https://github.com</b>), a short summary ("Personal app to keep track of what I want to watch"), and your own details. Submit.</li>
      <li>Copy the long <b>API Read Access Token</b> (it starts with eyJ…). The shorter API Key works too.</li>
      <li>Paste it into <b>TMDB token</b> in Settings and press <b>Save</b>.</li></ol>` },
  { id: 'mal', title: 'Get your MyAnimeList Client ID (anime)', focus: 'mal', done: () => !!S.status.mal,
    links: [['MyAnimeList API page', 'https://myanimelist.net/apiconfig']],
    body: `<p>MyAnimeList is where Watch Anything gets the info for anime.</p><ol>
      <li>Log in at myanimelist.net (make an account first if you need one).</li>
      <li>Go to myanimelist.net/apiconfig (or your picture → Account Settings → API) and click <b>Create ID</b>.</li>
      <li>Fill in: App Name <b>Watch Anything</b>, App Type <b>other</b>, a short description, App Redirect URL and Homepage URL
        <b>http://localhost</b>, <b>Non-Commercial</b>, your name, Purpose of Use <b>Hobbyist</b>. Tick the licence box and Submit.</li>
      <li>Back on the API page, click <b>Edit</b> next to your app and copy the <b>Client ID</b> (you don't need the Client Secret).</li>
      <li>Paste it into <b>MyAnimeList Client ID</b> in Settings and press <b>Save</b>.</li></ol>` },
  { id: 'add', title: 'Add a few things to your list', optional: true, done: () => S.items.length > 0,
    action: ['Add a title', () => openAdd('anime')],
    body: `<p>Try it out: search for a few shows, films or anime you plan to watch and add them, with <b>+</b> in any row or <b>Find Media</b> at the top.</p>
      <p class="muted small">If nothing shows up when you search, go back over the first two steps and make sure you pressed Save.</p>` },
  { id: 'downloads', title: 'Choose your downloads folder', full: true, focus: 'downloads', done: () => !!S.status.downloads,
    action: ['Choose the folder', () => chooseDownloadsFolder()],
    body: `<p>The app uses this folder to see which shows and films you already have, and to keep files while you stream a torrent.</p><ol>
      <li>Click <b>Choose the folder</b> (or Settings → <b>Your downloads</b>) and pick the folder your downloads go into.</li>
      <li>Press <b>Save</b> if you chose it in Settings.</li>
      <li>Optional: press <b>Sort now</b> on the home screen to sort what's already in it.</li></ol>` },
  { id: 'ai', title: 'Add your AI helpers (Gemini and Groq)', optional: true, recommended: true, focus: 'ai', done: () => (S.status.ai || []).length > 0,
    links: [['Gemini (Google AI Studio)', 'https://aistudio.google.com/'], ['Groq', 'https://console.groq.com/keys']],
    body: `<p>Free AI services for the smart features (sorting tricky downloads, the story guide, "I'm in the mood for…", recaps). Gemini and Groq are enough; a third isn't needed.</p><ol>
      <li><b>Gemini:</b> aistudio.google.com → <b>Get API key</b> → <b>Create API key</b>. Copy it.</li>
      <li><b>Groq:</b> console.groq.com → <b>API Keys</b> → <b>Create API Key</b>. Copy it.</li>
      <li>In Settings → <b>AI helpers</b>, paste each key into its field and press <b>Save</b>.</li></ol>` },
  { id: 'you', title: 'Your country, name and picture', optional: true, focus: 'country',
    body: `<p>In Settings:</p><ol>
      <li><b>Your country</b> (under Watching online): where you watch, so the app knows which of your streaming services have a title there.
        If you use a VPN, pick the country it puts you in.</li>
      <li><b>Your name in watch parties</b> and <b>Your picture</b> (under Watch together): what the people you watch with see.
        Choose a picture, move and zoom it in the circle, and press Save.</li>
      <li>Press <b>Save</b>.</li></ol>` },
  { id: 'sync', title: 'Choose where your data is saved', optional: true, desktop: true, focus: 'sync', done: () => !!S.status.sync?.folder,
    body: `<p>Your list is kept in the app's own folder unless you choose another one - any folder on your computer works.</p>
      <p>To have the same list on two computers, choose a folder in a cloud drive on both of them, kept available offline:
      Google Drive for desktop (<b>Available offline</b>), OneDrive (<b>Always keep on this device</b>) or Dropbox (<b>Make available offline</b>).</p><ol>
      <li>Settings → <b>Your data</b> → <b>Choose…</b> and pick the folder. It's used straight away.</li></ol>` },
  { id: 'online', title: 'Add your streaming services', optional: true, focus: 'svc',
    action: [() => `Built-in browser: ${S.status.browser === 'builtin' || !S.status.browser ? 'on' : 'off'}`, () => toggleBuiltinBrowser()],
    body: `<p>The services you pay for (Netflix, Crunchyroll…) open on the title you pick. In Settings → <b>Watching online</b>:</p><ol>
      <li>Remove the services you don't use (✕) and <b>+ Add…</b> the ones you do.</li>
      <li>A plain website works too: <b>+ Add…</b> → <b>Your own site…</b> - it opens in the browser. ${SITE_FORMAT}</li>
      <li>The button below turns the <b>built-in browser</b> on or off: on, they open in a window of this app that remembers your logins; off, in your own browser.</li>
      <li>Press <b>Save</b>.</li></ol>` },
  { id: 'own', title: 'Add your own sites for watching online', optional: true, recommended: true, focus: 'video',
    done: () => Object.values(S.status.video_sites || {}).some((x) => x.length > 0),
    action: ['Add recommended', () => addRecommendedNow('video')],
    body: `<p>Sites the app finds an episode on and plays in its own player (with every episode of the season, sub and dub, and subtitles) - or in the browser if you prefer.</p><ol>
      <li><b>Add recommended</b> adds three anime sites and three for TV shows and films, and goes on to the next step.</li>
      <li>Or in Settings → <b>Your own sites</b>: <b>+ Add a site</b>, name it, and its link: ${SITE_FORMAT}</li>
      <li>None working? Find more on <b>everythingmoe.com</b>.</li></ol>`, links: [['everythingmoe.com', 'https://everythingmoe.com']] },
  { id: 'torrent', title: 'Add torrent sites', optional: true, recommended: true, full: true, focus: 'sites',
    done: () => Object.values(S.status.torrent_sites || {}).some((n) => n > 0),
    action: ['Add recommended', () => addRecommendedNow('torrent')],
    body: `<p>With torrent sites, <b>Get magnet</b> on a title finds its torrent for you, and episodes stream while they download.</p><ol>
      <li><b>Add recommended</b> adds Nyaa (anime), The Pirate Bay (TV shows and films) and 1337x (films), and goes on.</li>
      <li>Or in Settings → <b>Torrent sites</b>: <b>+ Add a site</b>, its link: ${SITE_FORMAT}</li></ol>` },
  { id: 'phone', title: 'Watch on your phone too?', optional: true, desktop: true, focus: 'phone', done: () => !!S.status.phone_access,
    action: ['Let my phone use it', () => phoneAccessOn()],
    body: `<p>Your iPhone, iPad or any phone or tablet can use this app too - your list, your downloads, your sites, watch parties - and play
      on the phone itself. It works on your home Wi-Fi (or anywhere, with Tailscale), and each phone asks to connect first.</p><ol>
      <li>Press <b>Let my phone use it</b> (or Settings → <b>Use on your phone</b>).</li>
      <li>On your phone, scan the code that appears with the camera, and press <b>Ask to connect</b>.</li>
      <li>Here, check the code is the same and press <b>Allow</b>.</li>
      <li>On an iPhone, <b>Share → Add to Home Screen</b> makes it open like an app.</li></ol>` },
];

async function phoneAccessOn() {
  try {
    await api('PUT', '/api/settings', { phone_access: true });
    await reload();
    openSettings('phone');
  } catch (e) { fail(e); }
}

// The recommended sites, added to your settings from the guide (then the next step).
async function addRecommendedNow(kind) {
  try {
    const { settings } = await api('GET', '/api/settings');
    const key = kind === 'video' ? 'video_sites' : 'torrent_sites';
    const list = settings[key] || [];
    const n = addRecommended(list, RECOMMENDED[kind]);
    await api('PUT', '/api/settings', { [key]: list });
    await reload();
    toast(n ? `Added ${n} recommended site${n === 1 ? '' : 's'}` : 'They were already added');
    if (S.guide) { S.guide.i += 1; S.guide.at = null; drawGuideBox(); }
  } catch (e) { fail(e); }
}

async function toggleBuiltinBrowser() {
  const on = S.status.browser === 'builtin' || !S.status.browser;
  try {
    await api('PUT', '/api/settings', { browser_path: on ? '' : 'builtin' });
    await reload();
    if (S.guide) drawGuideBox();
  } catch (e) { fail(e); }
}

const guideSteps = () => GUIDE_STEPS.filter((x) => !(x.desktop && (onPhone() || REMOTE)) && !((x.full) && simpleMode()));

function maybeAskSetup() {
  if (S.askedSetup || document.body.classList.contains('party-window')) return;
  if (!S.status.mode) { S.askedSetup = true; askMode(); return; }
  if (!S.status.setup_prompt && !S.status.ask_guide) return;
  S.askedSetup = true;
  if (S.status.ask_guide) api('PUT', '/api/settings', { ask_guide: false }).catch(() => {});
  const wrap = openModal(`<div class="modal-pad center">
    <img class="setup-logo" src="logo.png" alt="">
    <h2>Welcome to Watch Anything</h2><p class="sub">Do you want help setting it up? It goes through every step, one at a time.</p>
    <div class="btns" style="justify-content:center"><button class="btn btn-red" data-a="yes">Yes, guide me</button>
      <button class="btn btn-ghost" data-a="no">No thanks</button></div>
    <label class="check-row" style="justify-content:center;margin-top:14px"><input type="checkbox" id="setup-never"> Don't show this again</label>
    <p class="muted small">The guide is always in Settings → Setup guide.</p></div>`, 'setup-modal');
  wrap.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (!a) return;
    if ($('#setup-never', wrap).checked) {
      api('PUT', '/api/settings', { setup_prompt: false }).then(() => { S.status.setup_prompt = false; }).catch(fail);
    }
    closeModal(wrap);
    if (a === 'yes') startGuide(0);
  });
}

// The first time the app opens: everything, or watching online only (changeable in Settings).
function askMode() {
  const wrap = openModal(`<div class="modal-pad center">
    <img class="setup-logo" src="logo.png" alt="">
    <h2>Welcome to Watch Anything</h2><p class="sub">Which version do you want? You can switch any time in Settings.</p>
    <div class="choices mode-choices">
      <button class="choice primary" data-mode="full">${ICON.download}<b>Full version</b><span>Downloads, torrents, streaming services and your own sites</span></button>
      <button class="choice" data-mode="simple">${ICON.globe}<b>Simple version</b><span>Watching online only: streaming services and your own sites</span></button></div></div>`, 'setup-modal');
  wrap.onClose = () => {};
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    try {
      await api('PUT', '/api/settings', { mode: b.dataset.mode });
      S.status.mode = b.dataset.mode;
    } catch (err) { fail(err); return; }
    closeModal(wrap);
    S.askedSetup = false;
    await reload();
    maybeAskSetup();
  });
}

function startGuide(at = 0) {
  const steps = guideSteps();
  S.guide = { i: Math.min(Math.max(0, at), steps.length) };
  drawGuideBox();
  clearInterval(S.guideTimer);
  S.guideTimer = setInterval(() => { if (S.guide) drawGuideBox(); else clearInterval(S.guideTimer); }, 1500);
}

function closeGuide() {
  S.guide = null;
  clearInterval(S.guideTimer);
  $('#guide')?.remove();
  document.body.classList.remove('guide-open');
}

function drawGuideBox() {
  const steps = guideSteps();
  let box = $('#guide');
  if (!box) {
    box = document.createElement('div');
    box.id = 'guide';
    box.addEventListener('click', guideClick);
    document.body.append(box);
  }
  const i = S.guide.i;
  prefSet('guideStep', String(i));
  box.classList.toggle('min', !!S.guide.min);
  document.body.classList.toggle('guide-open', !S.guide.min);
  const minBtn = `<button class="guide-min" data-gd="min" title="${S.guide.min ? 'Show the step' : 'Make it small'}">${S.guide.min ? '▴' : '–'}</button>`;
  if (i >= steps.length) {
    setHTML(box, `<button class="guide-x" data-gd="close" title="Close">×</button>${minBtn}
      <div class="guide-step">All done</div><h3>You're all set 🎉</h3>
      <p>Everything is ready. You can come back to any step from Settings → <b>Setup guide</b>.</p>
      <div class="btns"><button class="btn btn-red btn-sm" data-gd="close">Finish</button>
        <button class="btn btn-ghost btn-sm" data-gd="back">Back</button></div>`);
    return;
  }
  const step = steps[i];
  const done = step.done ? step.done() : null;
  if (done && S.guide.wasDone === false && S.guide.at === i) {
    // Just done: a moment to see the tick, then the next step.
    sfx('done');
    S.guide.wasDone = true;
    clearTimeout(S.guide.next);
    S.guide.next = setTimeout(() => { if (S.guide && S.guide.i === i) { S.guide.i += 1; S.guide.wasDone = null; drawGuideBox(); } }, 1400);
  }
  if (S.guide.at !== i) S.guide.wasDone = done;
  else if (!done) S.guide.wasDone = false;
  S.guide.at = i;
  const dots = steps.map((x, n) => `<i class="${n < i ? 'past' : n === i ? 'now' : ''}${x.optional ? ' opt' : ''}"></i>`).join('');
  setHTML(box, `<button class="guide-x" data-gd="close" title="Close the guide (it's in Settings any time)">×</button>${minBtn}
    <div class="guide-step">Step ${i + 1} of ${steps.length}${step.optional ? ` · <span class="tag-optional">${step.recommended ? 'recommended, optional' : 'optional'}</span>` : ''}</div>
    <div class="guide-dots">${dots}</div>
    <h3>${esc(step.title)}</h3>
    <div class="guide-body">${step.body}</div>
    ${step.links || step.action || step.focus ? `<div class="btns guide-links">
      ${(step.links || []).map(([l, u], n) => `<button class="btn btn-ghost btn-sm" data-gd="link" data-n="${n}">${ICON.globe} ${esc(l)}</button>`).join('')}
      ${step.action ? `<button class="btn btn-white btn-sm" data-gd="action">${esc(typeof step.action[0] === 'function' ? step.action[0]() : step.action[0])}</button>` : ''}
      ${step.focus ? '<button class="btn btn-white btn-sm" data-gd="settings">Open Settings here</button>' : ''}</div>` : ''}
    <div class="guide-state ${done ? 'ok' : ''}">${done ? `${ICON.check} Done${i < steps.length - 1 ? ' - on to the next step…' : ''}` : step.done ? 'Not done yet - this moves on by itself once it is.' : ''}</div>
    <div class="btns guide-nav">
      ${i ? '<button class="btn btn-ghost btn-sm" data-gd="back">Back</button>' : ''}
      <span class="spacer"></span>
      ${step.optional && !done ? '<button class="btn btn-ghost btn-sm" data-gd="skip">Skip</button>' : ''}
      <button class="btn btn-red btn-sm" data-gd="next" ${!step.optional && !done ? 'disabled title="Do this step first"' : ''}>${i === steps.length - 1 ? 'Finish' : 'Next'}</button></div>`);
}

// The setup guide's first link: where links open - asked once.
function guideBrowserQuestion(url) {
  prefSet('guide-browser-asked', '1');
  const wrap = openModal(`<button class="modal-close" aria-label="Close">×</button><div class="modal-pad">
    <h2>Where should links open?</h2>
    <p class="sub">Links (like this one) can open in the app's own built-in browser - it blocks ads and pop-ups - or in another browser you choose. You can change this any time in Settings.</p>
    <div class="choices">
      <button class="choice" data-gb="builtin"><b>Built-in browser</b><span>Opens inside Watch Anything</span></button>
      <button class="choice" data-gb="change"><b>Choose another…</b><span>Pick your browser in Settings</span></button></div></div>`);
  wrap.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-gb]');
    if (!c) return;
    closeModal(wrap);
    try {
      if (c.dataset.gb === 'builtin') {
        await api('PUT', '/api/settings', { browser_path: 'builtin' });
        api('POST', '/api/open', { url }).catch(fail);
      } else {
        $$('#modal-root .settings-modal').forEach((m) => closeModal(m.closest('.overlay')));
        openSettings('browser');
      }
    } catch (err) { fail(err); }
  });
}

function guideClick(e) {
  const b = e.target.closest('[data-gd]');
  if (S.guide?.min && (!b || b.dataset.gd === 'min')) { S.guide.min = false; drawGuideBox(); return; }
  if (!b || !S.guide) return;
  if (b.dataset.gd === 'min') { S.guide.min = true; drawGuideBox(); return; }
  const steps = guideSteps();
  const step = steps[S.guide.i];
  const g = b.dataset.gd;
  clearTimeout(S.guide.next);
  if (g === 'close') { closeGuide(); return; }
  if (g === 'back') { S.guide.i = Math.max(0, S.guide.i - 1); S.guide.at = null; drawGuideBox(); return; }
  if (g === 'next' || g === 'skip') { S.guide.i += 1; S.guide.at = null; drawGuideBox(); return; }
  if (g === 'link') {
    const url = step.links[Number(b.dataset.n)][1];
    if (prefGet('guide-browser-asked') !== '1') { guideBrowserQuestion(url); return; }
    api('POST', '/api/open', { url }).catch(fail);
    return;
  }
  if (g === 'action') { step.action[1](); return; }
  if (g === 'settings') {
    $$('#modal-root .settings-modal').forEach((m) => closeModal(m.closest('.overlay')));
    openSettings(step.focus);
  }
}

/* ================================================================ go */

// Finding a video yourself: the list of what the page beside it loads, in a small window
// of its own fixed next to the browser (newest first). Using one closes both.
async function pickWindow(job) {
  document.body.classList.add('pick-window');
  document.title = 'Videos found - Watch Anything';
  const box = document.createElement('div');
  box.className = 'pick-window-box';
  document.body.append(box);
  const fmtLen = (sec) => (sec ? `${Math.floor(sec / 3600) ? `${Math.floor(sec / 3600)}:` : ''}${String(Math.floor(sec / 60) % 60).padStart(Math.floor(sec / 3600) ? 2 : 1, '0')}:${String(sec % 60).padStart(2, '0')}` : '');
  let busy = false;
  const draw = async () => {
    let d;
    try { d = await again(() => api('GET', `/api/pick/${job}`)); } catch { box.innerHTML = '<p class="muted">This window has finished.</p>'; return; }
    if (!d.open) { box.innerHTML = '<p class="muted">The browser was closed.</p>'; return; }
    const what = d.track === 'dub' ? 'the dub' : d.track === 'sub' ? 'the sub' : 'it';
    const videos = d.videos.slice().reverse();
    if (!busy) {
      setHTML(box, `<h2>Videos found</h2>
        <p class="muted small">Play ${what} in the browser on the left - every video it loads appears here, newest at the top.
          Pick the right one: it's connected, and the browser closes.</p>
        <div class="picker-status muted small"><span class="spin-dot"></span> ${videos.length ? `${videos.length} so far` : 'Nothing yet - press play there'}</div>
        <div class="picker-list">${videos.map((v) => `<div class="picker-video">
          <div><b>Video ${v.n}</b>${v.length ? `<span class="tag">${fmtLen(v.length)}</span>` : ''}${v.quality ? `<span class="tag">${esc(v.quality)}</span>` : ''}<span class="tag">${v.kind === 'playlist' ? 'stream' : 'file'}</span>
            <div class="muted small">from ${esc(v.frame || v.host)}${v.after ? ` · after “${esc(v.after)}”` : ''}</div></div>
          <button class="btn btn-white btn-sm" data-n="${v.n}">Use this one</button></div>`).join('')}</div>`);
    }
    setTimeout(draw, 1200);
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-n]');
    if (!b || busy) return;
    busy = true;
    b.disabled = true;
    const was = b.textContent;
    b.textContent = 'Checking it plays…';
    try {
      const r = await api('POST', `/api/pick/${job}/use`, { n: Number(b.dataset.n) });
      box.innerHTML = `<h2>Connected ✓</h2><p class="muted">On ${esc(r.site)}${r.quality ? ` (${esc(r.quality)})` : ''}. You can close this window.</p>`;
    } catch (err) {
      busy = false;
      if (b.isConnected) { b.disabled = false; b.textContent = was; }       // (it can be tried again, or another one)
      fail(err);
    }
  });
  draw();
}

// The watch party in a window of its own: only its dock, full size.
const pickJob = (location.hash.match(/^#pick=(\w+)/) || [])[1];
if (pickJob) {
  pickWindow(pickJob);
} else if (location.hash === '#/party-window') {
  document.body.classList.add('party-window');
  document.title = 'Watch party - Watch Anything';
  party.open = true;
  pollParty();
} else reload().catch(fail);

/* The phone's own video player (Use on your phone: webplay.py on the PC).

   Nothing plays on the PC. For each episode the PC gives an address of its own (a short-lived
   ticket): the video as it is, repackaged or converted (HLS), or a site's video passed through.
   Safari plays HLS itself; elsewhere hls.js (bundled) does. Once a second the player tells the
   PC where it is (your place is saved from that) and takes what the PC asks of it (a watch
   party: pause, play, seek; messages). Subtitles are drawn by the page, or by the phone in its
   own full screen. Loaded before app.js; uses its helpers when it runs. */
'use strict';

const WP = { el: null, s: null };
const wpCaps = () => {
  const v = document.createElement('video');
  return { hevc: !!v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"'), hls: !!v.canPlayType('application/vnd.apple.mpegurl') };
};
const fmtT = (t) => {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const wpPref = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const wpSetPref = (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } };

function wpBuild() {
  if (WP.el) return WP.el;
  const el = document.createElement('div');
  el.id = 'wp';
  el.className = 'wp hidden';
  el.innerHTML = `<video class="wp-video" playsinline webkit-playsinline x-webkit-airplay="allow" preload="auto"></video>
    <div class="wp-cc" aria-live="off"></div>
    <div class="wp-tap"></div>
    <div class="wp-loading hidden"><div class="spinner"></div><p class="wp-loading-text">Getting it ready…</p></div>
    <div class="wp-osd hidden"></div>
    <button class="wp-unmute hidden" data-wp="unmute"></button>
    <div class="wp-error hidden" role="alert"><h3>It won't play</h3><p class="wp-error-why"></p><div class="btns wp-error-btns"></div></div>
    <div class="wp-upnext hidden"><div><span class="muted small">Up next</span><b class="wp-upnext-what"></b></div>
      <div class="btns"><button class="btn btn-white btn-sm" data-wp="next-now">Play now <span class="wp-count"></span></button>
      <button class="btn btn-ghost btn-sm" data-wp="next-cancel">Cancel</button></div></div>
    <div class="wp-ui">
      <div class="wp-top"><button class="wp-btn" data-wp="close" aria-label="Close the player">✕</button>
        <div class="wp-title"><b class="wp-show"></b><span class="wp-ep"></span></div>
        <button class="wp-btn wp-airplay hidden" data-wp="airplay" aria-label="AirPlay">${wpIco('airplay')}</button>
        <button class="wp-btn wp-pip" data-wp="pip" aria-label="Picture in Picture">${wpIco('pip')}</button></div>
      <div class="wp-mid"><button class="wp-btn wp-big" data-wp="prev" aria-label="Previous episode">${wpIco('prev')}</button>
        <button class="wp-btn wp-big wp-play" data-wp="play" aria-label="Play">${wpIco('play')}</button>
        <button class="wp-btn wp-big" data-wp="next" aria-label="Next episode">${wpIco('next')}</button></div>
      <div class="wp-bottom">
        <div class="wp-bar"><div class="wp-buffered"></div><div class="wp-played"></div>
          <input class="wp-seek" type="range" min="0" max="1000" step="1" value="0" aria-label="Where in the video"></div>
        <div class="wp-row"><span class="wp-time">0:00</span><span class="wp-dur">0:00</span><span class="wp-spacer"></span>
          <button class="wp-btn wp-src hidden" data-wp="source" title="Not working? Try another server">Not working?</button>
          <button class="wp-btn wp-src wp-other hidden" data-wp="other-site" title="Find this episode on another of your sites">Other site</button>
          <button class="wp-btn" data-wp="cc" aria-label="Subtitles">CC</button>
          <button class="wp-btn" data-wp="menu" aria-label="Audio, subtitles, quality, speed">${wpIco('gear')}</button>
          <button class="wp-btn" data-wp="full" aria-label="Full screen">${wpIco('full')}</button></div></div>
    </div>
    <div class="wp-sheet hidden" role="dialog" aria-label="Player settings"></div>`;
  document.body.appendChild(el);
  WP.el = el;
  wpWire(el);
  return el;
}

function wpIco(name) {
  const d = {
    play: 'M8 5v14l11-7z', pause: 'M6 5h4v14H6zm8 0h4v14h-4z', prev: 'M6 6h2v12H6zm3.5 6 8.5 6V6z',
    next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z', gear: 'M19.1 12.9a7.3 7.3 0 0 0 0-1.9l2-1.6-1.9-3.3-2.4 1a7 7 0 0 0-1.6-.9L14.8 3h-3.8l-.4 2.5c-.6.2-1.1.5-1.6.9l-2.4-1-1.9 3.3 2 1.6a7.3 7.3 0 0 0 0 1.9l-2 1.6 1.9 3.3 2.4-1c.5.4 1 .7 1.6.9l.4 2.5h3.8l.4-2.5c.6-.2 1.1-.5 1.6-.9l2.4 1 1.9-3.3zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z',
    full: 'M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zM5 14h2v3h3v2H5zm12 3v-3h2v5h-5v-2z',
    pip: 'M19 7h-8v6h8zm2-4H3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h18a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H3V5h18z',
    airplay: 'M6 22h12l-6-6zM21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4v-2H3V5h18v12h-4v2h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z',
  }[name];
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}

const wpV = () => WP.el.querySelector('video');
const wpQ = (sel) => WP.el.querySelector(sel);

// ---- opening it

function openWebPlayer(launch) {
  if (WP.s && WP.s.sid === launch.session && !WP.s.closing) return;      // (already open)
  const el = wpBuild();
  wpTeardownStream();
  WP.s = { launch, sid: launch.session, entries: launch.entries, index: launch.index || 0, seq: 0, token: 0,
    media: null, offset: 0, duration: 0, quality: wpPref('wp-quality', ''), speed: 1, burn: null, cues: [],
    subOn: wpPref(`wp-subs:${launch.item_id}`, 'on') !== 'off', subPick: 0, upnextShown: false, closing: false };
  el.classList.remove('hidden');
  document.body.classList.add('wp-open');
  wpQ('.wp-show').textContent = launch.title || '';
  wpLoad(WP.s.index, launch.start || 0, { paused: launch.paused });
  clearInterval(WP.tick);
  WP.tick = setInterval(wpReport, 1000);
  wpListen();
  wpShowUi();
}

// What the PC asks of the player (a watch party: pause, play, seek, move on), as it happens.
function wpListen() {
  try { WP.events?.close(); } catch { /* gone */ }
  const s = WP.s;
  if (!s || s.launch.offline || typeof EventSource === 'undefined') return;
  const es = new EventSource(`/api/web/${s.sid}/events?after=${s.seq}`);
  es.onmessage = (e) => { if (WP.s === s) { try { wpCommands(JSON.parse(e.data).commands); } catch { /* fine */ } } };
  es.addEventListener('closed', () => es.close());
  WP.events = es;
}

// Each command once, in order (it may come both ways: the events and the report's answer).
function wpCommands(list) {
  const s = WP.s;
  for (const c of list || []) {
    if (!s || c.n <= s.seq) continue;
    s.seq = c.n;
    wpCommand(c);
  }
}

async function wpLoad(index, at = 0, { paused = false, reload = false, convert = false, stream = false, fresh = false } = {}) {
  const s = WP.s;
  if (!s) return;
  wpSavedWatched(s);
  const token = ++s.token;
  s.index = index;
  s.media = null;                                    // (no position told for it until it's open)
  s.pendingSeek = null;
  s.seekSeq = (s.seekSeq || 0) + 1;
  s.asked = (s.asked || 0) + 1;
  s.upnextShown = false;
  wpQ('.wp-upnext').dataset.cancel = '';             // (Cancel was for the episode before)
  wpQ('.wp-upnext').classList.add('hidden');
  wpHideError();
  const e = s.entries[index] || {};
  const label = wpEpLabel(e);
  wpQ('.wp-ep').textContent = label ? ` · ${label}` : '';
  wpLoading(reload ? 'Getting it again…' : `Getting ${label || 'it'} ready…`);
  wpReport(true);
  let media;
  // Saved on this iPad: played from here (no streaming), its subtitles too.
  const saved = !stream && !convert && typeof savedFor === 'function' ? await savedFor(s.launch.item_id, e.key || '').catch(() => null) : null;
  if (saved) {
    try { media = Object.assign(await savedMedia(saved), { index }); } catch { media = null; }
    if (token !== s.token || WP.s !== s) return;
    if (media) { wpAttach(media, at, paused); return; }
  }
  if (s.launch.offline) { wpError(`It isn't saved on this ${typeof deviceWord === 'function' ? deviceWord() : 'device'}, and the PC can't be reached.`, false); return; }
  try {
    media = await api('POST', `/api/web/${s.sid}/open`, { index, at, caps: wpCaps(), quality: s.quality || undefined,
      burn: s.burn ?? undefined, convert: convert || undefined, fresh: fresh || undefined });
  } catch (err) {
    if (token !== s.token) return;                    // (moved on meanwhile: Next pressed again)
    if (err.code === 'closed') { wpClose(true, s); return; }
    wpError(err.message, true);
    return;
  }
  if (token !== s.token || WP.s !== s) return;
  wpAttach(media, at, paused);
}

// A saved copy watched to (nearly) its end: taken off the iPad (it was only kept to be watched).
function wpSavedWatched(s) {
  const m = s?.media;
  if (!m || m.how !== 'saved' || m.removed) return;
  const total = wpTotal();
  if (!total || wpNow() < total * 0.92) return;
  m.removed = true;
  if (typeof savedRemove === 'function') {
    savedRemove(m.savedId).then(() => toast(`Watched - deleted from this ${deviceWord()}`)).catch(() => {});
  }
}

function wpTeardownStream(empty = true) {
  if (WP.hls) { try { WP.hls.destroy(); } catch { /* gone */ } WP.hls = null; }
  // (a saved copy's addresses let go once it's off: they hold the video in memory)
  if (empty) { (WP.blobs || []).forEach((u) => URL.revokeObjectURL(u)); WP.blobs = []; }
  if (WP.el) {
    const v = wpV();
    v.pause();
    // (when another video follows, its address simply takes this one's place: an empty one
    // in between would leave an error behind it)
    if (empty) { v.removeAttribute('src'); v.load(); }
    [...v.textTracks].forEach((t) => { t.mode = 'disabled'; });
  }
}

async function wpAttach(media, at, paused) {
  const s = WP.s;
  const v = wpV();
  wpTeardownStream(false);
  const old = WP.blobs || [];
  WP.blobs = media.how === 'saved' ? [media.src, ...(media.subs || []).map((x) => x.url)] : [];
  setTimeout(() => old.forEach((u) => URL.revokeObjectURL(u)), 2000);
  s.media = media;
  s.ready = 0;
  s.offset = media.offset || 0;
  s.duration = media.duration || 0;
  s.cues = [];
  s.subPick = Math.min(s.subPick, Math.max(0, (media.subs || []).length - 1));
  WP.el.querySelectorAll('.wp-src').forEach((b) => b.classList.toggle('hidden', media.how !== 'site'));
  // Apple's Safari plays HLS best itself (and lists its audio tracks); elsewhere hls.js does,
  // where it can (its audio tracks can be switched), else the browser's own.
  const apple = /Apple/.test(navigator.vendor || '');        // (Safari and every iPhone browser: Apple's WebKit)
  const native = v.canPlayType('application/vnd.apple.mpegurl');
  if (media.type === 'hls' && !(apple && native)) {
    if (!window.Hls) await wpScript('/vendor/hls-1.5.17.min.js');
  }
  if (media.type === 'hls' && !(apple && native) && window.Hls && window.Hls.isSupported()) {
    WP.hls = new window.Hls({ maxBufferLength: 60, backBufferLength: 30 });
    WP.hls.on(window.Hls.Events.ERROR, (_, d) => {
      if (d.fatal) {
        if (d.type === window.Hls.ErrorTypes.NETWORK_ERROR && (d.response?.code === 503 || d.response?.code === 0)) WP.hls.startLoad();
        else wpError(wpWhy(d.response?.code, d.details), true);
      }
    });
    WP.hls.loadSource(media.src);
    WP.hls.attachMedia(v);
  } else if (media.type === 'hls' && !native) {
    wpError("This browser can't play this kind of video.", false);
    return;
  } else {
    v.src = media.src;
  }
  v.playbackRate = s.speed;
  const target = Math.max(0, (at || 0) - s.offset);
  // (a video that never opened leaves its "start at" behind: it mustn't move the next one)
  if (WP.begin) v.removeEventListener('loadedmetadata', WP.begin);
  const begin = async () => {
    WP.begin = null;
    if (WP.s !== s || s.media !== media) return;
    if (target > 1) await wpSeekRel(target);
    s.pendingSeek = null;
    wpLoading(false);
    wpSubsLoad();
    wpAudioPick();
    // (once for each episode: a new quality of it keeps the subtitles you chose)
    if (s.subsFollowed !== media.key) { s.subsFollowed = media.key; wpSubsForSound(); }
    wpMediaSession();
    if (!paused) wpPlay();                // (no tap yet on this page: muted, with "Tap for sound")
  };
  WP.begin = begin;
  v.addEventListener('loadedmetadata', begin, { once: true });
}

function wpScript(src) {
  return new Promise((resolve) => {
    const tag = document.createElement('script');
    tag.src = src;
    tag.onload = resolve;
    tag.onerror = resolve;
    document.head.appendChild(tag);
  });
}

// An episode's name without the show's in front of it (the show's is there already).
function wpEpLabel(e) {
  const title = WP.s?.launch?.title || '';
  let label = e.label || '';
  if (title && label.toLowerCase().startsWith(title.toLowerCase())) label = label.slice(title.length).replace(/^[\s:·–-]+/, '');
  return label;
}

// ---- where it is (the episode's own time = where this video starts + the video's time)

const wpNow = () => (WP.s ? WP.s.offset + (wpV().currentTime || 0) : 0);
const wpTotal = () => {
  const s = WP.s;
  const d = wpV().duration;
  return s.duration || (Number.isFinite(d) ? s.offset + d : 0);
};
function wpSeekableEnd() {
  // How far the video can be played: what the browser says, or what the PC has made of it.
  const v = wpV();
  const r = v.seekable;
  const end = r && r.length ? r.end(r.length - 1) : 0;
  return Math.max(Number.isFinite(end) ? end : 0, WP.s?.ready || 0);
}

async function wpSeekRel(rel) {
  const v = wpV(), s = WP.s, media = s?.media;
  if (!s) return false;
  // (only the newest seek counts, and only in the video it was made in)
  const seq = s.seekSeq = (s.seekSeq || 0) + 1;
  const mine = () => WP.s === s && s.media === media && s.seekSeq === seq;
  // A video still being made: wait for it to get there (a few seconds for a file on the PC).
  const until = Date.now() + 45000;
  while (rel > wpSeekableEnd() + 0.5 && Date.now() < until && mine()) {
    wpLoading('Getting there…');
    await new Promise((r) => setTimeout(r, 700));
  }
  if (!mine()) return false;
  wpLoading(false);
  v.currentTime = Math.min(rel, Math.max(0, wpSeekableEnd() - 0.2) || rel);
  return true;
}

async function wpSeek(t) {
  const s = WP.s;
  if (!s || !s.media) return;
  t = Math.max(0, Math.min(t, (wpTotal() || t) - 1));
  const rel = t - s.offset;
  const media = s.media;
  s.seekSeq = (s.seekSeq || 0) + 1;                    // (one still waiting to get somewhere is called off)
  const asked = s.asked = (s.asked || 0) + 1;
  if (s.pendingSeek != null) { s.pendingSeek = null; wpLoading(false); }
  if (rel >= 0 && rel <= wpSeekableEnd() + 2) { wpV().currentTime = rel; wpReport(true); return; }
  if (s.media.how === 'site' || s.media.how === 'direct') { wpV().currentTime = Math.max(0, rel); return; }
  // While it gets there, that's where it is (a watch party mustn't take the old place for a seek back).
  s.pendingSeek = t;
  wpLoading('Getting there…');
  let r;
  try { r = await api('POST', `/api/web/${s.sid}/seek`, { t, caps: wpCaps(), quality: s.quality || undefined, burn: s.burn ?? undefined }); } catch (err) {
    if (WP.s !== s || s.media !== media || s.asked !== asked) return;
    s.pendingSeek = null; wpError(err.message, true); return;
  }
  const newest = s.asked === asked;
  if (WP.s !== s || (s.media !== media && !(newest && r.restart)) || (!newest && !r.restart)) return;
  if (r.restart) {
    // (seeked again while the PC started it over: that place, not the one asked for first)
    const to = newest ? t : s.pendingSeek ?? wpNow();
    await wpAttach(r, to, wpV().paused);
    if (WP.s === s && to < (r.offset || 0)) wpSeek(to);
    return;
  }
  if (await wpSeekRel(rel)) s.pendingSeek = null;
}

// ---- telling the PC (and hearing from it)

async function wpReport(force) {
  const s = WP.s;
  if (!s || s.launch.offline || (s.busy && !force)) return;
  const v = wpV();
  s.busy = true;
  try {
    const r = await api('POST', `/api/web/${s.sid}/state`, {
      index: s.index, pos: s.pendingSeek ?? (s.media ? wpNow() : null), dur: s.media ? wpTotal() || null : null,
      paused: v.paused, stall: !!(s.stall && !v.paused), after: s.seq,
    });
    if (WP.s !== s) return;
    if (r.ready != null) s.ready = r.ready;
    wpCommands(r.commands);
    if (r.ended && !s.closing) wpClose(true, s);
  } catch (err) {
    if (err.code === 'closed') wpClose(true, s);
  } finally { s.busy = false; }
}

// Play: if the phone won't start a video with sound without a tap on the page (Safari, after a
// watch party opened it), it plays muted - in step with everyone - and a tap brings the sound.
function wpPlay() {
  const v = wpV();
  return v.play().catch((err) => {
    if (err && err.name === 'NotAllowedError' && !v.muted) {
      v.muted = true;
      return v.play().then(() => wpUnmuteAsk('🔇 Tap for sound')).catch(() => wpUnmuteAsk('▶ Tap to join'));
    }
    wpShowUi(true);
    return undefined;
  });
}

function wpUnmuteAsk(text) {
  const b = wpQ('.wp-unmute');
  b.textContent = text;
  b.classList.remove('hidden');
}

function wpCommand(c) {
  const v = wpV();
  if (c.do === 'pause') v.pause();
  else if (c.do === 'play') wpPlay();
  else if (c.do === 'seek') wpSeek(c.to);
  else if (c.do === 'speed') { v.playbackRate = c.to; }
  else if (c.do === 'text') wpOsd(c.text, c.ms);
  else if (c.do === 'index') wpLoad(c.to, 0);
  else if (c.do === 'reload') wpLoad(WP.s.index, c.at || wpNow(), { reload: true });
  else if (c.do === 'entries') WP.s.entries = c.entries;
  else if (c.do === 'replace') { WP.s.entries = c.launch.entries; WP.s.launch = { ...WP.s.launch, title: c.launch.title, item_id: c.launch.item_id }; wpQ('.wp-show').textContent = c.launch.title || ''; wpLoad(c.launch.index || 0, c.launch.start || 0, { paused: c.launch.paused }); }
  else if (c.do === 'close') wpClose(true);
}

// ---- subtitles: drawn by the page (and given to the phone for its own full screen)

function wpParseVtt(text) {
  const out = [];
  const time = (x) => { const p = x.trim().split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = time(a), end = time(b.trim().split(/\s+/)[0]);
    const body = lines.slice(i + 1).join('\n').trim();
    if (Number.isFinite(start) && Number.isFinite(end) && body) out.push({ start, end, text: body });
  }
  return out;
}

function wpCueHtml(text) {
  // Only <b>, <i>, <u> kept; everything else shown as the words it holds.
  const keep = text.replace(/<(\/?)(b|i|u)>/gi, '\u0001$1$2\u0002').replace(/<[^>]*>/g, '');
  return esc(keep).replace(/\u0001(\/?)(b|i|u)\u0002/gi, '<$1$2>').replace(/\n/g, '<br>');
}

async function wpSubsLoad(again = false) {
  const s = WP.s;
  const sub = s?.media?.subs?.[s.subPick];
  clearTimeout(s?.subTimer);
  wpQ('.wp-cc').innerHTML = '';
  if (!s || !sub || !s.subOn) { wpTrackFill([]); return; }
  try {
    const res = await fetch(sub.url, { cache: 'no-store' });
    const text = await res.text();
    if (WP.s !== s || s.media.subs[s.subPick] !== sub) return;
    // Times from the start of the episode (a file of its own) or of this video (made as it goes).
    const shift = sub.absolute ? 0 : s.offset;
    s.cues = wpParseVtt(text).map((c) => ({ ...c, start: c.start + shift, end: c.end + shift }));
    wpTrackFill(s.cues);
  } catch { /* none this time */ }
  if (sub.live && WP.s === s) s.subTimer = setTimeout(() => wpSubsLoad(true), again ? 10000 : 6000);
}

function wpTrackFill(cues) {
  const v = wpV();
  let track = [...v.textTracks].find((t) => t.label === 'Watch Anything');
  if (!track) track = v.addTextTrack('subtitles', 'Watch Anything', 'en');
  try { [...(track.cues || [])].forEach((c) => track.removeCue(c)); } catch { /* fine */ }
  const off = WP.s ? WP.s.offset : 0;
  for (const c of cues) {
    if (c.end - off <= 0) continue;
    try { track.addCue(new VTTCue(Math.max(0, c.start - off), c.end - off, c.text.replace(/<[^>]*>/g, ''))); } catch { /* fine */ }
  }
  track.mode = WP.native ? 'showing' : 'hidden';
}

function wpSubsDraw() {
  const s = WP.s;
  const box = wpQ('.wp-cc');
  if (!s || !s.subOn || WP.native) { if (box.innerHTML) box.innerHTML = ''; return; }
  const t = wpNow() - (s.subDelay || 0);
  const now = s.cues.filter((c) => c.start <= t && c.end > t);
  const html = now.map((c) => `<span>${wpCueHtml(c.text)}</span>`).join('<br>');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

// ---- audio: Sub / Dub and other tracks (HLS renditions)

function wpAudioTracks() {
  const v = wpV();
  if (WP.hls) return WP.hls.audioTracks.map((t, i) => ({ i, label: t.name || t.lang || `Audio ${i + 1}`, on: WP.hls.audioTrack === i }));
  const at = v.audioTracks;
  if (!at || !at.length) return [];
  return [...Array(at.length).keys()].map((i) => ({ i, label: at[i].label || at[i].language || `Audio ${i + 1}`, on: at[i].enabled }));
}

function wpAudioPick() {
  const s = WP.s;
  const want = wpPref(`wp-audio:${s.launch.item_id}`, '');
  if (!want) return;
  const tracks = wpAudioTracks();
  const t = tracks.find((x) => x.label === want);
  if (t && !t.on) wpAudioSet(t.i);
}

function wpAudioSet(i) {
  const v = wpV();
  if (WP.hls) WP.hls.audioTrack = i;
  else if (v.audioTracks) for (let k = 0; k < v.audioTracks.length; k += 1) v.audioTracks[k].enabled = k === i;
  wpSubsForSound(i);
}

// A site's subtitles follow its sound's language: English sound gets the English signs only
// (or none), any other the whole English subtitles (when the sound says what language it is).
function wpSubsForSound(i) {
  const s = WP.s;
  const subs = s?.media?.subs || [];
  if (!s || !s.media || s.media.how !== 'site' || !subs.length || subs.some((x) => x.mine)) return;
  const v = wpV();
  let lang = '';
  if (WP.hls) lang = (WP.hls.audioTracks[i ?? WP.hls.audioTrack] || {}).lang || '';
  else if (v.audioTracks && v.audioTracks.length) {
    const at = v.audioTracks;
    const k = i ?? [...Array(at.length).keys()].find((n) => at[n].enabled);
    lang = (at[k] || {}).language || '';
  }
  if (!lang) return;
  const en = (x) => /^en(g|-|$)/i.test(x || '');
  const signs = (x) => /forced|signs|songs/i.test(x.label || '');
  const pick = en(lang) ? subs.findIndex((x) => en(x.lang) && signs(x))
    : subs.findIndex((x) => en(x.lang) && !signs(x) && !/dub/i.test(x.label || ''));
  const on = wpPref(`wp-subs:${s.launch.item_id}`, 'on') !== 'off';
  if (pick < 0 && !en(lang)) return;
  const was = [s.subOn, s.subPick];
  if (pick < 0) s.subOn = false;               // (English sound and no signs-only subtitles: none)
  else { s.subPick = pick; s.subOn = on; }
  if (was[0] !== s.subOn || was[1] !== s.subPick) wpSubsLoad();
}

// ---- the screen

function wpLoading(text) {
  const box = wpQ('.wp-loading');
  if (text === false) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  wpQ('.wp-loading-text').textContent = text;
}

let wpOsdTimer = 0;
function wpOsd(text, ms = 3000) {
  const box = wpQ('.wp-osd');
  box.textContent = text;
  box.classList.remove('hidden');
  clearTimeout(wpOsdTimer);
  wpOsdTimer = setTimeout(() => box.classList.add('hidden'), Math.min(ms, 15000));
}

function wpWhy(code, detail) {
  if (code === 403) return 'The site turned the video down (it may have run out). Try another server.';
  if (code === 404) return "The video isn't there any more. Try another server.";
  if (code === 502 || code === 504) return "The site didn't answer. Try another server, or another site.";
  if (/manifestParsing|manifestIncompatible/i.test(detail || '')) return "The site's video couldn't be read. Try another server.";
  return `It stopped (${detail || code || 'a playback error'}).`;
}

function wpError(why, canRetry) {
  const s = WP.s;
  wpLoading(false);
  const box = wpQ('.wp-error');
  box.classList.remove('hidden');
  wpQ('.wp-error-why').textContent = why;
  const site = s?.media?.how === 'site' || (s?.entries?.[s.index] || {}).web;
  wpQ('.wp-error-btns').innerHTML = `${site ? '<button class="btn btn-red" data-wp="source">Try another server or site</button>' : ''}
    ${canRetry ? '<button class="btn btn-white" data-wp="retry">Try again</button>' : ''}
    <button class="btn btn-ghost" data-wp="close">Close</button>`;
}
const wpHideError = () => wpQ('.wp-error').classList.add('hidden');

let wpHideTimer = 0;
function wpShowUi(stay) {
  const el = WP.el;
  el.classList.add('wp-ui-on');
  clearTimeout(wpHideTimer);
  if (!stay) wpHideTimer = setTimeout(() => { if (!wpV().paused && wpQ('.wp-sheet').classList.contains('hidden')) el.classList.remove('wp-ui-on'); }, 5000);
}

function wpTick() {
  if (!WP.s || !WP.el || WP.el.classList.contains('hidden')) return;
  const s = WP.s;
  const v = wpV();
  const now = wpNow(), total = wpTotal();
  if (!WP.dragging) {
    wpQ('.wp-seek').value = total ? Math.round((now / total) * 1000) : 0;
    wpQ('.wp-played').style.width = `${total ? (now / total) * 100 : 0}%`;
    wpQ('.wp-time').textContent = fmtT(now);
  }
  wpQ('.wp-dur').textContent = total ? `-${fmtT(total - now)}` : '';
  const b = v.buffered;
  if (b && b.length && total) {
    let end = 0;
    for (let i = 0; i < b.length; i += 1) if (b.start(i) <= v.currentTime + 1) end = Math.max(end, b.end(i));
    wpQ('.wp-buffered').style.cssText = `left:${(s.offset / total) * 100}%;width:${Math.max(0, ((end) / total) * 100)}%`;
  }
  wpQ('.wp-play').innerHTML = wpIco(v.paused ? 'play' : 'pause');
  wpQ('.wp-play').setAttribute('aria-label', v.paused ? 'Play' : 'Pause');
  wpQ('[data-wp="prev"]').disabled = s.index <= 0;
  wpQ('[data-wp="next"]').disabled = s.index >= s.entries.length - 1;
  wpQ('[data-wp="cc"]').classList.toggle('on', s.subOn && !!(s.media?.subs || []).length);
  wpSubsDraw();
  // The last 20 seconds: what comes next, played by itself when this ends.
  if (total && total - now < 20 && total - now > 0.5 && s.index < s.entries.length - 1 && !s.upnextShown && !v.paused) {
    s.upnextShown = true;
    const nxt = s.entries[s.index + 1];
    wpQ('.wp-upnext-what').textContent = wpEpLabel(nxt) || 'Next episode';
    wpQ('.wp-upnext').classList.remove('hidden');
  }
  if (!wpQ('.wp-upnext').classList.contains('hidden')) wpQ('.wp-count').textContent = `(${Math.max(0, Math.ceil(total - now))})`;
}

function wpMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const s = WP.s;
  const item = typeof findItem === 'function' ? findItem(s.launch.item_id) : null;
  const e = s.entries[s.index] || {};
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: e.label || s.launch.title, artist: s.launch.title, album: 'Watch Anything',
      artwork: item?.poster ? [{ src: item.poster, sizes: '512x768', type: 'image/jpeg' }] : [] });
    const v = wpV();
    const set = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* not this one */ } };
    set('play', () => v.play());
    set('pause', () => v.pause());
    set('seekbackward', () => wpSeek(wpNow() - 10));
    set('seekforward', () => wpSeek(wpNow() + 10));
    set('seekto', (d) => wpSeek(d.seekTime));
    set('previoustrack', s.index > 0 ? () => wpLoad(WP.s.index - 1) : null);
    set('nexttrack', s.index < s.entries.length - 1 ? () => wpLoad(WP.s.index + 1) : null);
  } catch { /* fine */ }
}

// ---- the menu: audio, subtitles, quality, speed

function wpMenu() {
  const s = WP.s;
  const sheet = wpQ('.wp-sheet');
  if (!sheet.classList.contains('hidden')) { sheet.classList.add('hidden'); return; }
  const audio = wpAudioTracks();
  const subs = s.media?.subs || [];
  const styled = subs.find((x) => x.styled && x.n !== undefined);
  const file = s.media && s.media.how !== 'site' && s.media.how !== 'saved';
  const keepable = file && typeof saveToDevice === 'function' && typeof REMOTE !== 'undefined' && REMOTE;
  const q = s.quality || '';
  sheet.innerHTML = `<div class="wp-sheet-head"><b>Player</b><button class="wp-btn" data-wp="menu" aria-label="Close">✕</button></div>
    ${audio.length > 1 ? `<h5>Audio</h5><div class="wp-opts">${audio.map((a) => `<button class="${a.on ? 'on' : ''}" data-audio="${a.i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
    ${s.media?.how === 'site' ? `<h5>Servers</h5><div class="wp-opts wp-servers"><span class="muted small">Looking for this episode's servers…</span></div>
      <div class="wp-opts"><button data-wp="other-site">Find it on another site</button></div>
      <h5>Sub / Dub</h5><div class="wp-opts"><button data-wp="version">Switch Sub ⇄ Dub</button></div>` : ''}
    <h5>Subtitles</h5><div class="wp-opts"><button class="${!s.subOn ? 'on' : ''}" data-sub="off">Off</button>
      ${subs.map((x, i) => `<button class="${s.subOn && s.subPick === i ? 'on' : ''}" data-sub="${i}">${esc(x.label)}</button>`).join('') || '<span class="muted small">None for this one</span>'}</div>
    ${s.media && !subs.some((x) => x.label === 'AI subtitles') && !(s.launch.offline) ? `<div class="wp-opts"><button data-wp="ai-subs" title="Sends this episode's sound to your AI (Groq or OpenAI)">✨ Make subtitles with AI</button></div>` : ''}
    ${file && styled ? `<label class="check-row"><input type="checkbox" data-wp="burn" ${s.burn != null ? 'checked' : ''}> Burn in styled subtitles <span class="muted small">(their own look, drawn into the picture)</span></label>` : ''}
    ${file ? `<h5>Quality</h5><div class="wp-opts">${[['', `As in Settings`], ['original', 'Original'], ['1080', '1080p'], ['720', '720p'], ['480', '480p']]
    .map(([v, l]) => `<button class="${q === v ? 'on' : ''}" data-q="${v}">${l}</button>`).join('')}</div>` : ''}
    <h5>Speed</h5><div class="wp-opts">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => `<button class="${s.speed === r ? 'on' : ''}" data-speed="${r}">${r}×</button>`).join('')}</div>
    <div class="wp-opts"><button data-wp="keys">⌨ Keyboard shortcuts</button></div>
    ${keepable ? `<h5>On this ${deviceWord()}</h5><div class="wp-opts"><button data-wp="save-here">⬇ Save to this ${deviceWord()}</button>
      <button data-wp="saved-list">Saved…</button></div>` : ''}
    ${s.media ? `<p class="muted small wp-how">${{ saved: `Played from this ${typeof deviceWord === 'function' ? deviceWord() : 'device'} (saved) - deleted once you've watched it`, direct: 'Played as it is', copy: 'Repackaged for the phone (picture untouched)', encode: `Converted for the phone${s.media.encoder ? ` (${esc(s.media.encoder.replace('h264_', '').toUpperCase())})` : ''}`, site: `From ${esc(s.media.site || 'your site')}` }[s.media.how] || ''}</p>` : ''}`;
  sheet.classList.remove('hidden');
  wpShowUi(true);
  if (s.media?.how === 'site') wpServers();
}

// Every key the player answers to (a keyboard on an iPad, or a computer's browser): ? or the menu.
const WP_KEYS = [
  ['Space · K', 'Play / pause'], ['←', 'Back 10 s'], ['→', 'Forward 10 s'], ['↑', 'Volume up'], ['↓', 'Volume down'],
  ['M', 'Mute on / off'], ['F', 'Full screen on / off'], ['N', 'Next episode'], ['P', 'Previous episode'],
  ['Z', 'Subtitles earlier by 0.1 s'], ['X', 'Subtitles later by 0.1 s'], ['C', 'Subtitles on / off'],
  ['?', 'These keyboard shortcuts'], ['Esc', 'Close the player'], ['Right-click', "The player's menu"],
];
function wpKeys() {
  const sheet = wpQ('.wp-sheet');
  sheet.innerHTML = `<div class="wp-sheet-head"><b>Keyboard shortcuts</b><button class="wp-btn" data-wp="menu" aria-label="Close">✕</button></div>
    <dl class="wp-keys">${WP_KEYS.map(([k, what]) => `<dt>${esc(k)}</dt><dd>${esc(what)}</dd>`).join('')}</dl>`;
  sheet.classList.remove('hidden');
  wpShowUi(true);
}

// The Servers list in the menu: what the PC has found of the episode's servers (and your other
// sites), shown again as it checks them, while the menu is open.
async function wpServers() {
  const s = WP.s;
  const sheet = wpQ('.wp-sheet');
  clearTimeout(WP.serversTimer);
  if (!s || sheet.classList.contains('hidden')) return;
  let got;
  try { got = await api('GET', `/api/web/${s.sid}/servers`); } catch { return; }
  const box = sheet.querySelector('.wp-servers');
  if (!box || WP.s !== s) return;
  const mark = { ok: '✓', checking: '…', failed: '✕', unchecked: '' };
  const kind = { sub: 'Sub', dub: 'Dub', raw: 'Raw' };
  box.innerHTML = (got.items || []).map((x) => `<button class="${x.on ? 'on' : ''} ${x.state === 'failed' ? 'wp-off' : ''}" data-server="${esc(x.id)}"
      title="${esc(x.site)}">${esc(x.label)}${x.kind ? ` <small>${kind[x.kind] || ''}</small>` : ''} <small>${x.on ? '▶' : mark[x.state] || ''}</small></button>`).join('')
    + (got.note ? `<span class="muted small">${esc(got.note)}</span>` : '')
    + (got.checking ? '<span class="muted small">Checking the others…</span>' : '');
  if (got.checking || got.note) WP.serversTimer = setTimeout(wpServers, 2000);
}

// ---- closing

// `which`: the player it's about (an answer that comes late, for one that's been replaced, closes nothing).
async function wpClose(already, which) {
  const s = WP.s;
  if (!s || s.closing || (which && which !== s)) return;
  s.closing = true;
  wpSavedWatched(s);
  const v = wpV();
  const told = already || s.launch.offline ? null
    : { index: s.index, pos: s.pendingSeek ?? (s.media ? wpNow() : null), dur: wpTotal() || null, paused: true, closed: true };
  v.pause();
  clearInterval(WP.tick);
  clearTimeout(s.subTimer);
  try { WP.events?.close(); } catch { /* gone */ }
  wpTeardownStream();
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  WP.el.classList.add('hidden');
  wpQ('.wp-sheet').classList.add('hidden');
  document.body.classList.remove('wp-open');
  WP.s = null;
  v.removeAttribute('poster');
  if (s.launch.offline) { if (typeof showUnreachable === 'function') showUnreachable(); return; }
  if (told) await Promise.race([api('POST', `/api/web/${s.sid}/state`, told).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  if (typeof reload === 'function') reload().catch(() => {});
}

// ---- touch and buttons

function wpWire(el) {
  const v = el.querySelector('video');
  setInterval(wpTick, 250);
  v.addEventListener('ended', async () => {
    const s = WP.s;
    if (!s) return;
    // A site's video that stopped before its end (a part whose address ran out): got again and
    // played on from there - not counted as watched, the next one not started in its place.
    const total = wpTotal(), now = wpNow();
    if (s.media?.how === 'site' && total && now < total * 0.9 && total - now > 120) {
      s.early = (s.early && Math.abs(s.early.at - now) < 20) ? { at: now, times: s.early.times + 1 } : { at: now, times: 1 };
      if (s.early.times <= 2) { wpLoad(s.index, now, { reload: true, fresh: true }); return; }
      wpError("This part won't load from the site - try another source, or the next episode.", true);
      return;
    }
    wpSavedWatched(s);
    try { await api('POST', `/api/web/${s.sid}/state`, { index: s.index, pos: wpTotal(), dur: wpTotal(), paused: true, ended: true, after: s.seq }); } catch { /* fine */ }
    if (s.index < s.entries.length - 1 && wpQ('.wp-upnext').dataset.cancel !== '1') wpLoad(s.index + 1, 0);
    else { wpShowUi(true); wpOsd('The end', 4000); }
    wpQ('.wp-upnext').dataset.cancel = '';
  });
  v.addEventListener('error', () => {
    if (!WP.s || !WP.s.media || !v.getAttribute('src') || WP.hls) return;
    if (!v.currentSrc.endsWith(WP.s.media.src.split('/').pop())) return;      // (the one before)
    const code = v.error?.code;
    const s = WP.s, how = s.media.how;
    if ((code === 3 || code === 4) && how === 'saved') {
      // (the saved copy won't play: streamed from the computer instead)
      wpOsd("The saved copy won't play here - streaming it instead");
      wpLoad(s.index, wpNow(), { stream: true });
      return;
    }
    if ((code === 3 || code === 4) && (how === 'direct' || how === 'copy') && !s.media.converted) {
      wpOsd('Converting it for this device…');
      wpLoad(s.index, wpNow(), { convert: true });
      return;
    }
    wpError(code === 4 ? "The phone can't play this video as it is. Try again, or another server." : wpWhy(0, `error ${code}`), true);
  });
  v.addEventListener('waiting', () => {
    if (!WP.s) return;
    wpLoading('Loading…');
    if (!WP.s.stall) { WP.s.stall = true; wpReport(true); }
  });
  v.addEventListener('playing', () => {
    wpLoading(false); wpHideError(); wpShowUi();
    if (WP.s?.stall) { WP.s.stall = false; wpReport(true); }
  });
  v.addEventListener('pause', () => { if (WP.s) WP.s.stall = false; wpShowUi(true); wpReport(true); });
  v.addEventListener('play', () => wpReport(true));
  // The phone's own full screen (iPhone): subtitles go to it, since the page can't draw there.
  v.addEventListener('webkitbeginfullscreen', () => { WP.native = true; if (WP.s) wpTrackFill(WP.s.cues); });
  v.addEventListener('webkitendfullscreen', () => { WP.native = false; if (WP.s) wpTrackFill(WP.s.cues); });
  if (window.WebKitPlaybackTargetAvailabilityEvent) {
    v.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => {
      el.querySelector('.wp-airplay').classList.toggle('hidden', e.availability !== 'available');
    });
  }
  // Taps: one shows or hides the controls; two on a side jump 10 seconds.
  let lastTap = 0, tapTimer = 0;
  el.querySelector('.wp-tap').addEventListener('click', (e) => {
    if (v.muted && !wpQ('.wp-unmute').classList.contains('hidden')) {
      v.muted = false; wpQ('.wp-unmute').classList.add('hidden'); if (v.paused) wpPlay();
      return;
    }
    const now = Date.now();
    const r = e.currentTarget.getBoundingClientRect();
    const side = e.clientX < r.left + r.width / 3 ? -1 : e.clientX > r.right - r.width / 3 ? 1 : 0;
    if (now - lastTap < 300 && side) {
      clearTimeout(tapTimer);
      wpSeek(wpNow() + side * 10);
      wpOsd(side < 0 ? '⟲ 10 s' : '10 s ⟳', 700);
      lastTap = 0;
      return;
    }
    lastTap = now;
    tapTimer = setTimeout(() => {
      if (el.classList.contains('wp-ui-on')) el.classList.remove('wp-ui-on'); else wpShowUi();
    }, 260);
  });
  const seek = el.querySelector('.wp-seek');
  seek.addEventListener('input', () => {
    WP.dragging = true;
    const t = (seek.value / 1000) * wpTotal();
    el.querySelector('.wp-time').textContent = fmtT(t);
    el.querySelector('.wp-played').style.width = `${seek.value / 10}%`;
    wpShowUi(true);
  });
  seek.addEventListener('change', () => { WP.dragging = false; wpSeek((seek.value / 1000) * wpTotal()); wpShowUi(); });
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-wp], [data-audio], [data-sub], [data-q], [data-speed], [data-server]');
    if (!b || !WP.s) return;
    const s = WP.s;
    wpShowUi();
    if (b.dataset.audio !== undefined) {
      wpAudioSet(Number(b.dataset.audio));
      wpSetPref(`wp-audio:${s.launch.item_id}`, wpAudioTracks()[Number(b.dataset.audio)]?.label || '');
      wpMenu(); wpMenu();
      return;
    }
    if (b.dataset.sub !== undefined) {
      s.subOn = b.dataset.sub !== 'off';
      if (s.subOn) s.subPick = Number(b.dataset.sub);
      wpSetPref(`wp-subs:${s.launch.item_id}`, s.subOn ? 'on' : 'off');
      wpSubsLoad();
      wpMenu(); wpMenu();
      return;
    }
    if (b.dataset.q !== undefined) {
      s.quality = b.dataset.q;
      wpSetPref('wp-quality', s.quality);
      wpQ('.wp-sheet').classList.add('hidden');
      wpLoad(s.index, wpNow(), { reload: true });
      return;
    }
    if (b.dataset.server !== undefined) {
      wpQ('.wp-sheet').classList.add('hidden');
      wpLoading('Switching server…');
      try { await api('POST', `/api/web/${s.sid}/server`, { id: b.dataset.server }); } catch (err) { wpError(err.message, true); }
      return;
    }
    if (b.dataset.speed !== undefined) {
      s.speed = Number(b.dataset.speed);
      wpV().playbackRate = s.speed;
      wpMenu(); wpMenu();
      return;
    }
    const a = b.dataset.wp;
    if (a === 'play') { v.muted = false; wpQ('.wp-unmute').classList.add('hidden'); if (v.paused) v.play().catch(() => {}); else v.pause(); }
    else if (a === 'unmute') { v.muted = false; b.classList.add('hidden'); if (v.paused) wpPlay(); }
    else if (a === 'save-here') { wpQ('.wp-sheet').classList.add('hidden'); saveToDevice({ sid: s.sid, index: s.index }); }
    else if (a === 'saved-list') { wpQ('.wp-sheet').classList.add('hidden'); openSavedSheet(); }
    else if (a === 'other-site') {
      wpQ('.wp-sheet').classList.add('hidden');
      wpHideError();
      wpLoading('Looking for it on your other sites…');
      try { await api('POST', `/api/web/${s.sid}/other-site`, {}); } catch (err) { wpError(err.message, true); }
    }
    else if (a === 'close') wpClose();
    else if (a === 'prev' && s.index > 0) wpLoad(s.index - 1, 0);
    else if (a === 'next' && s.index < s.entries.length - 1) wpLoad(s.index + 1, 0);
    else if (a === 'next-now') wpLoad(s.index + 1, 0);
    else if (a === 'next-cancel') { wpQ('.wp-upnext').classList.add('hidden'); wpQ('.wp-upnext').dataset.cancel = '1'; }
    else if (a === 'menu') wpMenu();
    else if (a === 'cc') {
      if (!(s.media?.subs || []).length) { wpOsd('No subtitles for this one'); return; }
      s.subOn = !s.subOn;
      wpSetPref(`wp-subs:${s.launch.item_id}`, s.subOn ? 'on' : 'off');
      wpSubsLoad();
      wpOsd(s.subOn ? `Subtitles: ${s.media.subs[s.subPick].label}` : 'Subtitles off', 1500);
    } else if (a === 'retry') wpLoad(s.index, wpNow() || 0, { reload: true });
    else if (a === 'source') {
      wpHideError();
      wpLoading('Trying another source…');
      try { await api('POST', `/api/web/${s.sid}/source`, {}); } catch (err) { wpError(err.message, true); }
    } else if (a === 'version') {
      wpQ('.wp-sheet').classList.add('hidden');
      try { await api('POST', `/api/web/${s.sid}/version`, {}); } catch (err) { fail(err); }
    } else if (a === 'burn') {
      const styled = (s.media?.subs || []).find((x) => x.styled && x.n !== undefined);
      s.burn = b.checked && styled ? styled.n : null;
      if (s.burn != null) s.subOn = false;
      wpQ('.wp-sheet').classList.add('hidden');
      wpLoad(s.index, wpNow(), { reload: true });
    } else if (a === 'full') {
      if (v.webkitEnterFullscreen && !document.fullscreenEnabled && !el.webkitRequestFullscreen) v.webkitEnterFullscreen();
      else if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else if (el.requestFullscreen) el.requestFullscreen().catch(() => v.webkitEnterFullscreen?.());
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else v.webkitEnterFullscreen?.();
    } else if (a === 'pip') {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else if (v.requestPictureInPicture) await v.requestPictureInPicture();
        else if (v.webkitSetPresentationMode) v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      } catch { wpOsd("Picture in Picture isn't available here"); }
    } else if (a === 'airplay') v.webkitShowPlaybackTargetPicker?.();
    else if (a === 'keys') wpKeys();
    else if (a === 'ai-subs') {
      wpQ('.wp-sheet').classList.add('hidden');
      wpOsd("Making subtitles with AI - this sends the episode's sound to your AI…", 6000);
      try {
        const sub = await api('POST', `/api/web/${s.sid}/ai-subs`, { at: wpNow() });
        if (WP.s !== s || !s.media) return;
        s.media.subs = [...(s.media.subs || []), sub];
        s.subPick = s.media.subs.length - 1;
        s.subOn = true;
        wpSubsLoad();
      } catch (err) { wpOsd(err.message, 6000); }
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (!WP.s || WP.el.classList.contains('hidden') || ev.target.closest('input:not(.wp-seek), textarea')) return;
    // (a letter the same with Shift or Caps Lock on)
    const e = { key: ev.key.length === 1 ? ev.key.toLowerCase() : ev.key, preventDefault: () => ev.preventDefault() };
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); if (v.paused) v.play(); else v.pause(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); wpSeek(wpNow() - 10); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); wpSeek(wpNow() + 10); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      v.muted = false;
      v.volume = Math.max(0, Math.min(1, Math.round((v.volume + (e.key === 'ArrowUp' ? 0.05 : -0.05)) * 100) / 100));
      wpOsd(`Volume ${Math.round(v.volume * 100)}%`, 900);
    } else if (e.key === 'z' || e.key === 'x') {
      WP.s.subDelay = Math.round(((WP.s.subDelay || 0) + (e.key === 'x' ? 0.1 : -0.1)) * 10) / 10;
      wpOsd(`Subtitle delay ${WP.s.subDelay > 0 ? '+' : ''}${WP.s.subDelay.toFixed(1)} s`, 1200);
    }
    else if (e.key === 'm' || e.key === 'M') { v.muted = !v.muted; wpOsd(v.muted ? 'Muted' : 'Sound on', 900); }
    else if (e.key === 'f' || e.key === 'F') wpQ('[data-wp="full"]')?.click();
    else if (e.key === 'n' || e.key === 'N') { if (WP.s.index < WP.s.entries.length - 1) wpLoad(WP.s.index + 1, 0); }
    else if (e.key === 'p' || e.key === 'P') { if (WP.s.index > 0) wpLoad(WP.s.index - 1, 0); }
    else if (e.key === 'c' || e.key === 'C') wpQ('[data-wp="cc"]')?.click();
    else if (e.key === '?') { e.preventDefault(); const sh = wpQ('.wp-sheet'); if (sh.classList.contains('hidden')) wpKeys(); else sh.classList.add('hidden'); }
    else if (e.key === 'Escape') {
      // One thing at a time: a menu or window on top (the app closes those), the player's
      // settings, then the player.
      if (document.getElementById('menu-root')?.children.length || document.getElementById('modal-root')?.children.length) return;
      const sh = wpQ('.wp-sheet');
      if (!sh.classList.contains('hidden')) sh.classList.add('hidden');
      else wpClose();
    }
  });
  // Right-click on the picture: the player's menu (where the keyboard shortcuts are too).
  el.addEventListener('contextmenu', (e) => {
    if (!WP.s || e.target.closest('.wp-sheet')) return;
    e.preventDefault();
    wpMenu();
  });
}

// A page opened again (the app reloaded) while its player was open: back to it, paused.
if (typeof REMOTE !== 'undefined' && REMOTE) {
  window.addEventListener('load', () => setTimeout(async () => {
    try {
      const r = await api('GET', '/api/web/current');
      if (r.launch && !WP.s) openWebPlayer({ ...r.launch, paused: true });
    } catch { /* not connected yet */ }
  }, 1500));
}

'use strict';
/* How things move: the highlight that glides between tabs, buttons you hold to delete, a button
   that is its own loading bar, a poster that swings as it's carried, a page pulled past its end,
   the heart that fills up. Everything here is only for the eye: the app does the same without it
   (and with "reduce motion" on in the system's settings, it does it without moving). */

const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
const still = () => stillMotion.matches;

/* ---- Gliding tab: the highlight goes to the tab chosen, its front edge first, the back
   catching up (style.css: --glide). Boxes drawn again remember where it was. */

const GLIDE = '.seg:not(.multi):not(.sp-kinds), .nav-links, .tabs, .find-tabs, .tabbar';
const glideWas = new Map();          // a box (by what it holds) -> where its highlight was
function glideAll() {
  for (const box of document.querySelectorAll(GLIDE)) {
    const on = box.querySelector(':scope > .on, :scope > .active');
    let pill = box.querySelector(':scope > .glide');
    if (!on || !on.offsetWidth) { if (pill) pill.style.opacity = '0'; continue; }
    const at = { l: on.offsetLeft, r: box.clientWidth - on.offsetLeft - on.offsetWidth, t: on.offsetTop, h: on.offsetHeight };
    const key = box.id || `${box.className.replace('gliding', '').trim()}|${[...box.children].filter((c) => c !== pill).map((c) => c.dataset.v || c.dataset.route || c.textContent.slice(0, 12)).join('|')}`;
    const was = glideWas.get(key);
    if (!pill) {
      pill = document.createElement('span');
      pill.className = 'glide';
      pill.setAttribute('aria-hidden', 'true');
      box.prepend(pill);
      box.classList.add('gliding');
      const from = was || at;
      Object.assign(pill.style, { transition: 'none', left: `${from.l}px`, right: `${from.r}px`, top: `${from.t}px`, height: `${from.h}px` });
      void pill.offsetWidth;
      pill.style.transition = '';
    } else if (was && was.l === at.l && was.r === at.r && was.t === at.t && was.h === at.h) { pill.style.opacity = ''; continue; }
    pill.classList.toggle('back', !!was && at.l < was.l);
    Object.assign(pill.style, { opacity: '', left: `${at.l}px`, right: `${at.r}px`, top: `${at.t}px`, height: `${at.h}px` });
    glideWas.set(key, at);
    if (glideWas.size > 80) glideWas.delete(glideWas.keys().next().value);
  }
}
let glideSoon = 0;
const glideLater = () => { if (!glideSoon) glideSoon = requestAnimationFrame(() => { glideSoon = 0; glideAll(); }); };
new MutationObserver((list) => {
  if (list.some((m) => (m.type === 'childList' ? m.addedNodes.length : m.target.closest?.(GLIDE)))) glideLater();
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
addEventListener('resize', glideLater);
// (the top bar's links close up while the search is open: the highlight goes with them)
document.addEventListener('transitionend', (e) => { if (e.propertyName.startsWith('padding') && e.target.closest?.(GLIDE)) glideLater(); });
document.fonts?.ready.then(glideLater);

/* ---- Hold to delete: the button fills up while it's held; let go, and it runs back. */

const HOLD_MS = 700;
function holdButton(btn, done) {
  let timer = 0, held = false, byKey = false;
  btn.classList.add('hold');
  btn.style.setProperty('--hold', `${HOLD_MS}ms`);
  const start = () => {
    if (held || btn.disabled) return;
    held = true;
    btn.classList.add('holding');
    timer = setTimeout(() => {
      held = false;
      navigator.vibrate?.(20);
      btn.classList.add('held');
      if (byKey) {
        // (the key is still down as the window closes: it isn't a press on what's behind it)
        const eat = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (e.type === 'keyup') off(); } };
        const off = () => ['keydown', 'keyup', 'keypress'].forEach((t) => document.removeEventListener(t, eat, true));
        ['keydown', 'keyup', 'keypress'].forEach((t) => document.addEventListener(t, eat, true));
        setTimeout(off, 5000);
      }
      done();
    }, HOLD_MS);
  };
  const stop = (tell) => {
    if (!held) return;
    held = false;
    clearTimeout(timer);
    btn.classList.remove('holding');
    if (tell) { btn.classList.remove('nudge'); void btn.offsetWidth; btn.classList.add('nudge'); }
  };
  let virtual = false;                // (TalkBack, VoiceOver: a touch with no finger behind it)
  btn.addEventListener('pointerdown', (e) => { virtual = e.pointerType !== 'mouse' && !e.pressure && e.width <= 1; byKey = false; if (e.button === 0) { btn.setPointerCapture?.(e.pointerId); start(); } });
  btn.addEventListener('pointerup', () => stop(true));
  btn.addEventListener('pointercancel', () => stop());
  btn.addEventListener('blur', () => stop());
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) { byKey = true; start(); } } });
  btn.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stop(true); } });
  // (a screen reader's own "press" is one event, with nothing held: it counts)
  btn.addEventListener('click', (e) => { e.preventDefault(); if ((e.detail === 0 || virtual) && !held && !btn.classList.contains('held')) done(); });
}

/* ---- Button to progress: a button whose request takes a moment is its own loading bar until
   it's answered (app.js: api). Nothing to set up for each button: the one just pressed is it. */

const pressing = { btn: null, at: 0, open: 0 };
document.addEventListener('click', (e) => {
  const btn = e.target.closest?.('.btn, .find-add, .rel-add');
  if (btn && btn !== pressing.btn && !pressing.open) Object.assign(pressing, { btn, at: performance.now(), open: 0 });
  else if (btn === pressing.btn) pressing.at = performance.now();
}, true);
function buttonWorks() {
  const btn = pressing.btn;
  if (!btn || !btn.isConnected || (performance.now() - pressing.at > 60 && !btn.classList.contains('working'))) return () => {};
  pressing.open += 1;
  const show = setTimeout(() => { if (btn.isConnected) btn.classList.add('working'); }, 220);
  return () => {
    clearTimeout(show);
    pressing.open = Math.max(0, pressing.open - 1);
    // (one request after another is one job: the bar stays between them)
    setTimeout(() => { if (!pressing.open || pressing.btn !== btn) btn.classList.remove('working'); }, 90);
  };
}
// A button's place while a job with a known length goes on: how far it is (0-1), with its words.
const progressButton = (share, label) => `<span class="btn btn-sm btn-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(share * 100)}"
  style="--p:${share.toFixed(3)}"><i></i><b>${label}</b></span>`;

/* ---- Menu from the button: a menu grows out of the spot that was pressed. */

function menuGrowsFrom(menu, x, y) {
  // (its place as set: it's drawn small as it starts growing)
  const r = { left: parseFloat(menu.style.left) || 0, top: parseFloat(menu.style.top) || 0, width: menu.offsetWidth, height: menu.offsetHeight };
  menu.style.transformOrigin = `${Math.max(0, Math.min(r.width, x - r.left))}px ${Math.max(0, Math.min(r.height, y - r.top))}px`;
}
function menuGoes(menu) {
  if (still() || !menu?.isConnected) return;
  const ghost = menu.cloneNode(true);
  ghost.classList.add('going');
  ghost.inert = true;
  document.body.append(ghost);
  ghost.scrollTop = menu.scrollTop;
  ghost.addEventListener('animationend', () => ghost.remove());
  setTimeout(() => ghost.remove(), 300);
}

/* ---- Drag tilt: a poster being carried hangs from where it's held, and swings the faster
   it's pulled. */

function swinging(float, dx, dy, width, height) {
  const s = { x: 0, y: 0, angle: 0, turn: 0, speed: 0, seen: null, on: true, free: true };
  const px = dx - width / 2, py = dy - height / 2;
  const put = () => {
    float.style.transform = `translate(${s.x - dx}px, ${s.y - dy}px) translate(${px}px, ${py}px) rotate(${s.angle.toFixed(2)}deg) scale(1.06) translate(${-px}px, ${-py}px)`;
  };
  let last = 0;
  const frame = (now) => {
    if (!s.on) return;
    const dt = Math.min(32, now - (last || now - 16)) / 16;
    last = now;
    s.speed *= 0.82 ** dt;                            // (held still: it hangs straight again)
    const want = Math.max(-18, Math.min(18, s.speed * 9));
    s.turn = (s.turn + (want - s.angle) * 0.09 * dt) * 0.86 ** dt;
    s.angle += s.turn * dt;
    if (s.free) put();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    move(x, y) {
      const now = performance.now();
      if (s.seen && now > s.seen.t) s.speed += ((x - s.seen.x) / Math.max(4, now - s.seen.t) - s.speed) * 0.35;
      s.seen = { x, t: now };
      s.x = x; s.y = y;
      if (still()) s.speed = 0;
      if (s.free) put();
    },
    hold() { s.free = false; },                       // (over a folder: it's drawn there instead)
    free() { s.free = true; },
    stop() { s.on = false; },
  };
}

/* ---- Elastic pull: scrolled past its end, the page stretches a little and snaps back. */

const pull = { on: null, at: 0, to: 0, v: 0, frame: 0, letGo: 0 };
function pullDraw() {
  const { on, at } = pull;
  if (!on) return;
  const hero = on.id === 'view' && at > 0 ? on.querySelector('.hero') : null;
  if (hero) {
    // (the big picture grows instead of leaving a gap above it)
    const img = hero.querySelector('.hero-img');
    if (img) img.style.scale = String(1 + at / 500);
    const words = hero.querySelector('.hero-content');
    if (words) words.style.translate = `0 ${(at * 0.35).toFixed(1)}px`;
    return;
  }
  on.style.translate = Math.abs(at) < 0.3 ? '' : `0 ${at.toFixed(1)}px`;
}
function pullEnd() {
  const on = pull.on;
  if (on) {
    on.style.translate = '';
    on.querySelectorAll('.hero-img, .hero-content').forEach((el) => { el.style.scale = ''; el.style.translate = ''; });
  }
  Object.assign(pull, { on: null, at: 0, to: 0, v: 0, frame: 0 });
}
function pullStep() {
  if (pull.to) { pull.at += (pull.to - pull.at) * 0.28; pull.v = 0; } else {
    pull.v = (pull.v - pull.at * 0.16) * 0.72;        // (let go: a spring, back past its place by a hair)
    pull.at += pull.v;
    if (Math.abs(pull.at) < 0.3 && Math.abs(pull.v) < 0.3) { pullEnd(); return; }
  }
  pullDraw();
  pull.frame = requestAnimationFrame(pullStep);
}
const ownBounce = /Mac|iPhone|iPad/.test(navigator.platform || '');       // (Apple's scrolling stretches by itself)
addEventListener('wheel', (e) => {
  if (ownBounce || e.ctrlKey || still() || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  const overlay = e.target.closest?.('.overlay');
  for (let n = e.target; n && n !== overlay && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;   // (a list in it scrolls)
  }
  const box = overlay || document.scrollingElement;
  const on = overlay ? overlay.querySelector('.modal') : document.getElementById('view');
  if (!on || box.scrollHeight <= box.clientHeight + 4) return;
  const past = e.deltaY < 0 ? box.scrollTop <= 0 : box.scrollTop + box.clientHeight >= box.scrollHeight - 1;
  if (!past) { if (pull.on && Math.sign(pull.to) === Math.sign(e.deltaY)) pull.to = 0; return; }
  if (pull.on !== on) { pullEnd(); pull.on = on; }
  const px = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
  const most = 64;
  pull.to = Math.max(-most, Math.min(most, pull.to - px * 0.2 * (1 - Math.min(1, Math.abs(pull.to) / most))));
  clearTimeout(pull.letGo);
  pull.letGo = setTimeout(() => { pull.to = 0; }, 110);
  if (!pull.frame) pull.frame = requestAnimationFrame(pullStep);
}, { passive: true });

/* ---- Liquid heart: a favourite fills up like a glass, splashes a little, and is calm. */

const HEART = 'M12 21s-7.6-4.7-10-9.2C.2 8.4 1.9 4.4 5.7 3.7 8.3 3.2 10.7 4.4 12 6.6c1.3-2.2 3.7-3.4 6.3-2.9 3.8.7 5.5 4.7 3.7 8.1C19.6 16.3 12 21 12 21z';
let hearts = 0;
function heartHTML(on) {
  const id = `heart-${hearts += 1}`;
  return `<span class="heart${on ? ' full' : ''}" aria-hidden="true"><svg viewBox="0 0 24 24"><clipPath id="${id}"><path d="${HEART}"/></clipPath>
    <g clip-path="url(#${id})"><path class="heart-liquid" d="M-24 2q3-2.6 6 0t6 0 6 0 6 0 6 0 6 0 6 0 6 0V32H-24z"/></g><path class="heart-line" d="${HEART}"/></svg>${'<i></i>'.repeat(7)}</span>`;
}
function heartSet(btn, on) {
  const heart = btn.querySelector('.heart');
  if (!heart || heart.classList.contains('full') === on) return;
  heart.classList.remove('filling');
  if (on && !still()) { void heart.offsetWidth; heart.classList.add('filling'); setTimeout(() => heart.classList.remove('filling'), 1300); }
  heart.classList.toggle('full', on);
}

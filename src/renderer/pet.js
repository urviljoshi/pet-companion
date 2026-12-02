'use strict';
/* global petApi */

// ---------- tuning ----------
const AWAY_SECONDS = 180;      // user idle this long → pet goes to sleep
const GRAVITY = 2400;          // px/s² when dropped
const DRAG_THRESHOLD = 5;      // px of movement before a press becomes a drag
const FALLBACKS = {
  run: ['walk'],
  sleep: ['lie', 'idle'],
  lie: ['sleep', 'idle'],
  play: ['alert'],
  drag: ['idle'],
  fall: ['drag', 'idle'],
};

const rand = (a, b) => a + Math.random() * (b - a);
const pickWeighted = (opts) => {
  const total = opts.reduce((s, o) => s + o.w, 0);
  let r = Math.random() * total;
  for (const o of opts) if ((r -= o.w) < 0) return o.v;
  return opts[opts.length - 1].v;
};

// ---------- animation player ----------
class Animations {
  constructor(pet) {
    this.fw = pet.frameWidth;
    this.fh = pet.frameHeight;
    this.defs = {};
    for (const [name, a] of Object.entries(pet.animations)) {
      const img = new Image();
      img.src = a.src;
      const frames = Array.isArray(a.frames) ? a.frames : [...Array(a.frames).keys()];
      this.defs[name] = { img, frames, fps: a.fps || 8, loop: a.loop !== false };
    }
  }
  has(name) { return !!this.defs[name]; }
  /** Name of the animation to actually use for `name`, following fallbacks; null if none. */
  resolve(name) {
    if (this.defs[name]) return name;
    for (const f of FALLBACKS[name] || []) if (this.defs[f]) return f;
    return null;
  }
  ready() {
    return Promise.all(Object.values(this.defs).map((d) => d.img.decode().catch(() => {})));
  }
}

// ---------- pet ----------
(async function main() {
  const { pet, scale } = await petApi.init();
  const anims = new Animations(pet);
  await anims.ready();

  const W = Math.round(pet.frameWidth * scale);
  const H = Math.round(pet.frameHeight * scale);
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.getElementById('pet');
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;

  const spriteFacesLeft = pet.facing === 'left';
  const walkSpeed = (pet.speed?.walk ?? 60) * scale;
  const runSpeed = (pet.speed?.run ?? 160) * scale;

  const b = await petApi.bounds();
  let x = b.x, y = b.y;
  let wa = await petApi.workArea(x + W / 2, y + H / 2);
  const ground = () => wa.y + wa.height - H;
  y = ground();
  let dir = Math.random() < 0.5 ? 1 : -1;

  // ---- state machine ----
  let state = null;     // current behaviour
  let anim = null;      // { name, def, t, done }
  let t = 0;            // time in current state
  let dur = 0;          // planned duration of current state
  let targetX = 0;
  let vy = 0;
  let hop = 0;          // fake hop offset when there's no play animation
  let sleepingBecauseAway = false;

  function playAnim(name, speed = 1) {
    const resolved = anims.resolve(name);
    if (!resolved) return false;
    if (!anim || anim.name !== resolved) anim = { name: resolved, def: anims.defs[resolved], t: 0, done: false, speed };
    anim.speed = speed;
    return true;
  }

  function set(next, duration = 0) {
    state = next; t = 0; dur = duration; hop = 0;
    switch (next) {
      case 'idle': playAnim('idle'); break;
      case 'walk': playAnim('walk'); break;
      case 'run': playAnim('run', anims.has('run') ? 1 : 1.8); break;
      case 'alert': playAnim('alert'); break;
      case 'play': if (!playAnim('play')) playAnim('idle'); break;
      case 'lieDown': anim = null; playAnim('lieDown'); break;
      case 'lie': playAnim('lie'); break;
      case 'sleep': playAnim('sleep'); break;
      case 'getUp': anim = null; playAnim('getUp'); break;
      case 'drag': playAnim('drag'); break;
      case 'fall': playAnim('fall'); break;
    }
  }

  function goRest(sleepy) {
    const after = sleepy ? 'sleep' : 'lie';
    const restDur = sleepy ? rand(30, 90) : rand(6, 15);
    if (anims.has('lieDown')) { set('lieDown'); pendingRest = { state: after, dur: restDur }; }
    else set(after, restDur);
  }
  let pendingRest = null;

  function wake() {
    sleepingBecauseAway = false;
    if (anims.has('getUp')) set('getUp');
    else set('idle', rand(1, 3));
  }

  function startMove(kind) {
    const minX = wa.x, maxX = wa.x + wa.width - W;
    let tx = rand(minX, maxX);
    if (Math.abs(tx - x) < 80 * scale) tx = x + (x - minX > maxX - x ? -1 : 1) * rand(120, 300) * scale;
    targetX = Math.max(minX, Math.min(maxX, tx));
    dir = targetX > x ? 1 : -1;
    set(kind);
  }

  function decide() {
    const next = pickWeighted([
      { v: 'idle', w: 30 },
      { v: 'walk', w: 40 },
      { v: 'run', w: anims.has('run') ? 8 : 0 },
      { v: 'alert', w: anims.has('alert') ? 12 : 0 },
      { v: 'rest', w: anims.has('lie') || anims.has('sleep') ? 10 : 0 },
    ]);
    if (next === 'walk' || next === 'run') startMove(next);
    else if (next === 'rest') goRest(Math.random() < 0.4);
    else if (next === 'alert') set('alert', rand(2, 4));
    else set('idle', rand(2, 6));
  }

  // ---- mouse: click-through on transparent pixels, click to play, drag to carry ----
  let ignoring = null;
  function setIgnore(v) { if (v !== ignoring) { ignoring = v; petApi.ignoreMouse(v); } }
  function opaqueAt(px, py) {
    const ix = Math.floor(px * dpr), iy = Math.floor(py * dpr);
    if (ix < 0 || iy < 0 || ix >= canvas.width || iy >= canvas.height) return false;
    return ctx.getImageData(ix, iy, 1, 1).data[3] > 0;
  }
  setIgnore(true);

  let press = null; // { sx, sy, offX, offY, dragging }
  window.addEventListener('mousemove', (e) => {
    if (!press) setIgnore(!opaqueAt(e.offsetX, e.offsetY));
  });
  window.addEventListener('mouseleave', () => { if (!press) setIgnore(true); });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !opaqueAt(e.offsetX, e.offsetY)) return;
    press = { sx: e.screenX, sy: e.screenY, offX: e.offsetX, offY: e.offsetY, dragging: false };
    setIgnore(false);
  });
  window.addEventListener('mouseup', async () => {
    if (!press) return;
    const wasDragging = press.dragging;
    press = null;
    canvas.classList.remove('dragging');
    if (wasDragging) {
      wa = await petApi.workArea(x + W / 2, y + H / 2);
      vy = 0;
      set('fall');
    } else {
      sleepingBecauseAway = false;
      set('play', anims.has('play') ? Math.max(1.5, (anims.defs[anims.resolve('play')].frames.length / anims.defs[anims.resolve('play')].fps) * 1.5) : 1.2);
    }
  });

  async function followCursor() {
    if (!press) return;
    const c = await petApi.cursor();
    if (!press) return;
    if (!press.dragging && Math.hypot(c.x - press.sx, c.y - press.sy) > DRAG_THRESHOLD) {
      press.dragging = true;
      canvas.classList.add('dragging');
      set('drag');
    }
    if (press.dragging) {
      dir = c.x < x + press.offX ? -1 : c.x > x + press.offX ? 1 : dir;
      x = c.x - press.offX;
      y = c.y - press.offY;
    }
  }

  // ---- user away → sleep ----
  setInterval(async () => {
    const idle = await petApi.idleSeconds();
    if (idle >= AWAY_SECONDS && !sleepingBecauseAway && !press && ['idle', 'walk', 'run', 'alert', 'lie'].includes(state)) {
      sleepingBecauseAway = true;
      goRest(true);
      if (pendingRest) pendingRest.dur = Infinity; else dur = Infinity;
    } else if (idle < 3 && sleepingBecauseAway && (state === 'sleep' || state === 'lie')) {
      wake();
    }
  }, 2000);

  // ---- main loop ----
  let last = performance.now();
  let sentX = null, sentY = null;

  function update(dt) {
    t += dt;
    if (anim) {
      anim.t += dt * anim.speed;
      if (!anim.def.loop && anim.t * anim.def.fps >= anim.def.frames.length) anim.done = true;
    }

    switch (state) {
      case 'idle':
      case 'alert':
        if (t >= dur) decide();
        break;
      case 'walk':
      case 'run': {
        const speed = state === 'run' ? runSpeed : walkSpeed;
        x += dir * speed * dt;
        if ((dir > 0 && x >= targetX) || (dir < 0 && x <= targetX)) { x = targetX; set('idle', rand(1, 4)); }
        break;
      }
      case 'play':
        if (!anims.has('play') && !anims.has('alert')) hop = Math.abs(Math.sin(t * Math.PI * 2.5)) * 18 * scale;
        if (t >= dur) set('idle', rand(1, 3));
        break;
      case 'lieDown':
        if (!anim || anim.done) { const p = pendingRest; pendingRest = null; set(p ? p.state : 'lie', p ? p.dur : rand(6, 15)); }
        break;
      case 'lie':
        if (t >= dur) { if (anims.has('sleep') && Math.random() < 0.4) set('sleep', rand(20, 60)); else wake(); }
        break;
      case 'sleep':
        if (t >= dur) wake();
        break;
      case 'getUp':
        if (!anim || anim.done) set('idle', rand(1, 3));
        break;
      case 'drag':
        break;
      case 'fall':
        vy += GRAVITY * dt;
        y += vy * dt;
        if (y >= ground()) { y = ground(); set('idle', rand(1, 3)); }
        break;
    }

    // Keep the pet on its screen.
    if (state !== 'drag') {
      x = Math.max(wa.x, Math.min(wa.x + wa.width - W, x));
      if (state !== 'fall') y = ground();
    }
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!anim) return;
    const d = anim.def;
    let i = Math.floor(anim.t * d.fps);
    i = d.loop ? i % d.frames.length : Math.min(i, d.frames.length - 1);
    const frame = d.frames[i];
    const flip = (dir < 0) !== spriteFacesLeft;
    if (flip) ctx.setTransform(-1, 0, 0, 1, canvas.width, 0);
    ctx.drawImage(d.img, frame * anims.fw, 0, anims.fw, anims.fh, 0, 0, canvas.width, canvas.height);
  }

  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    followCursor();
    update(dt);
    draw();
    const nx = Math.round(x), ny = Math.round(y - hop);
    if (nx !== sentX || ny !== sentY) { petApi.move(nx, ny); sentX = nx; sentY = ny; }
    requestAnimationFrame(loop);
  }

  set('idle', rand(1, 3));
  requestAnimationFrame(loop);
})();

(() => {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Core constants and helpers
   * ------------------------------------------------------------------ */
  const W = 320, H = 180, TS = 16;
  const cv = document.getElementById('game');
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;

  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const hexRGB = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
  const mixHex = (a, b, t) => {
    const A = hexRGB(a), B = hexRGB(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  const drawGlow = (x, y, r, col) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };

  /* ------------------------------------------------------------------ *
   * Save data
   * ------------------------------------------------------------------ */
  const SAVE_KEY = 'glimmerfall.v1';
  const save = { unlocked: 1, best: [0, 0, 0], sfx: true, music: true, touch: 'auto' };
  try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (_) {}
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) {} };

  /* ------------------------------------------------------------------ *
   * Audio: everything is synthesised with the Web Audio API
   * ------------------------------------------------------------------ */
  let ctx = null, sfxBus = null, musBus = null;
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.45; sfxBus.connect(ctx.destination);
      musBus = ctx.createGain(); musBus.gain.value = 0.11; musBus.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type = 'square', vol = 0.2, slide = 0, delay = 0, bus = null) {
    const a = audio(); if (!a) return;
    const out = bus || sfxBus;
    if (out === musBus ? !save.music : !save.sfx) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator(), gn = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn); gn.connect(out);
    o.start(t); o.stop(t + dur + 0.03);
  }

  function noise(dur, vol = 0.2, delay = 0) {
    const a = audio(); if (!a || !save.sfx) return;
    const n = Math.floor(a.sampleRate * dur);
    const buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = a.createBufferSource(), gn = a.createGain();
    s.buffer = buf; gn.gain.value = vol;
    s.connect(gn); gn.connect(sfxBus);
    s.start(a.currentTime + delay);
  }

  const SFX = {
    jump: () => tone(360, 0.14, 'square', 0.16, 300),
    coin: () => { tone(988, 0.07, 'square', 0.14); tone(1319, 0.2, 'square', 0.14, 0, 0.07); },
    stomp: () => { tone(260, 0.12, 'square', 0.22, -150); noise(0.05, 0.12); },
    bump: () => tone(180, 0.08, 'triangle', 0.25, -60),
    brick: () => noise(0.18, 0.28),
    power: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.15, 0, i * 0.07)),
    life: () => [659, 784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.1, 'triangle', 0.25, 0, i * 0.06)),
    hurt: () => { tone(320, 0.35, 'sawtooth', 0.18, -260); noise(0.1, 0.1); },
    die: () => [440, 392, 330, 262].forEach((f, i) => tone(f, 0.24, 'triangle', 0.25, 0, i * 0.18)),
    fire: () => tone(880, 0.12, 'square', 0.1, -600),
    kick: () => tone(120, 0.1, 'sine', 0.3, -60),
    check: () => [784, 1175].forEach((f, i) => tone(f, 0.15, 'triangle', 0.2, 0, i * 0.08)),
    clear: () => [523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.15, 0, i * 0.11)),
    click: () => tone(640, 0.05, 'triangle', 0.12),
    shrink: () => tone(500, 0.25, 'square', 0.15, -300)
  };

  // Simple looping chiptune: bass on each bar, arpeggio on eighth notes.
  const CHORDS = [[220, 262, 330], [196, 247, 294], [262, 330, 392], [175, 220, 262]];
  const ARP = [0, 1, 2, 1, 2, 0, 2, 1];
  let musicOn = false, musStep = 0, musNext = 0, musTimer = 0, musTempo = 0.22;
  function musicStart(tempo) {
    musTempo = tempo || 0.22;
    const a = audio(); if (!a || musicOn) return;
    musicOn = true;
    musNext = a.currentTime + 0.1;
    musStep = 0;
    clearInterval(musTimer);
    musTimer = setInterval(musicTick, 90);
  }
  function musicStop() {
    musicOn = false;
    clearInterval(musTimer);
  }
  function musicTick() {
    const a = audio(); if (!a || !musicOn) return;
    while (musNext < a.currentTime + 0.25) {
      const c = CHORDS[Math.floor(musStep / 8) % CHORDS.length];
      const i = musStep % 8;
      const when = Math.max(0, musNext - a.currentTime);
      if (i === 0) tone(c[0] / 2, musTempo * 3.6, 'triangle', 0.5, 0, when, musBus);
      tone(c[ARP[i]] * (i >= 4 ? 2 : 1), musTempo * 0.7, 'square', 0.25, 0, when, musBus);
      musNext += musTempo;
      musStep++;
    }
  }

  /* ------------------------------------------------------------------ *
   * Input: keyboard and on-screen touch buttons
   * ------------------------------------------------------------------ */
  const KEYS = {
    ArrowLeft: 'L', KeyA: 'L', ArrowRight: 'R', KeyD: 'R',
    Space: 'J', ArrowUp: 'J', KeyW: 'J',
    ShiftLeft: 'S', ShiftRight: 'S',
    KeyX: 'F', KeyJ: 'F', ControlLeft: 'F', ControlRight: 'F',
    Escape: 'P', KeyP: 'P', KeyM: 'M'
  };
  const held = new Set(), touchHeld = new Set(), pressedNow = new Set();
  const isHeld = a => held.has(a) || touchHeld.has(a);
  const wasPressed = a => pressedNow.has(a);

  addEventListener('keydown', e => {
    const a = KEYS[e.code];
    if (!a) return;
    if (state === 'play' && a !== 'M') e.preventDefault();
    if (a === 'P' && !e.repeat) { togglePause(); return; }
    if (a === 'M' && !e.repeat) { toggleMute(); return; }
    if (!held.has(a)) pressedNow.add(a);
    held.add(a);
  });
  addEventListener('keyup', e => { const a = KEYS[e.code]; if (a) held.delete(a); });
  addEventListener('blur', () => { held.clear(); touchHeld.clear(); if (state === 'play') pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(); });

  document.querySelectorAll('[data-hold]').forEach(el => {
    const a = el.dataset.hold;
    const down = e => {
      e.preventDefault();
      touchHeld.add(a); pressedNow.add(a);
      el.classList.add('on');
      audio();
    };
    const up = () => { touchHeld.delete(a); el.classList.remove('on'); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  });

  /* ------------------------------------------------------------------ *
   * Themes: palettes and background recipes for each stage
   * ------------------------------------------------------------------ */
  const THEMES = {
    meadow: {
      skyA: '#4fb3ff', skyB: '#e6f8ff', sun: '#fff3b0', sunGlow: '#fff7cf',
      far: '#9ad9a0', mid: '#5fb36b', trees: '#2e7d4a', cloud: '#ffffff', clouds: true,
      motes: '#fff7c2', moteN: 14, grass: '#67d24c', grassDk: '#2f8f3a',
      dirt: '#8a5a32', dirtDk: '#5b3819', brick: '#c96a35', brickDk: '#7a3617', brickHi: '#ea9b5f',
      pipe: '#34c46a', pipeDk: '#1b7a40', pipeHi: '#b5f7cc',
      qBase: '#ffc83d', qDk: '#c07a13', used: '#8a7a6a', coin: '#ffd23f',
      lava: '#ff6a2b', lavaDk: '#b8320f', plank: '#c69a5b'
    },
    dusk: {
      skyA: '#1a1447', skyB: '#e0628a', sun: '#ffd6a0', sunGlow: '#ffb3a0',
      far: '#4b3a7d', mid: '#2a1f55', trees: '#15112e', cloud: '#8a6bb8', clouds: true,
      motes: '#ffe98a', moteN: 26, grass: '#7ad1a0', grassDk: '#2f7a64',
      dirt: '#4d3a6e', dirtDk: '#2c2146', brick: '#8f5fb0', brickDk: '#4d2f63', brickHi: '#b98bd6',
      pipe: '#4fd3b0', pipeDk: '#22806c', pipeHi: '#c9fff0',
      qBase: '#ffd66b', qDk: '#b5832e', used: '#6e5a7e', coin: '#ffe27a',
      lava: '#ff6a2b', lavaDk: '#b8320f', plank: '#7a5a8c'
    },
    cavern: {
      skyA: '#06121a', skyB: '#1f4f5c', sun: '#7ff3ff', sunGlow: '#2fb7c9',
      far: '#1d3b45', mid: '#13303a', trees: '#0c2028', cloud: '#3a6b78', clouds: false, crystals: true,
      motes: '#7ff3ff', moteN: 30, grass: '#5fe0e8', grassDk: '#1e7c86',
      dirt: '#3b4a5a', dirtDk: '#222c38', brick: '#6d7f96', brickDk: '#3b4759', brickHi: '#9fb1c8',
      pipe: '#7b5fd8', pipeDk: '#422f8a', pipeHi: '#cbbcff',
      qBase: '#ffb84d', qDk: '#b56c12', used: '#55606e', coin: '#ffe27a',
      lava: '#ff7a2b', lavaDk: '#c23a0c', plank: '#5a6470'
    }
  };
  for (const k of Object.keys(THEMES)) {
    const th = THEMES[k];
    th.bands = Array.from({ length: 12 }, (_, i) => mixHex(th.skyA, th.skyB, i / 11));
  }

  /* ------------------------------------------------------------------ *
   * Stages. Legend:
   *   # ground   B brick   ? question block   g hidden block   U used block
   *   C coin     K start   S checkpoint      G goal flag      L lava
   *   E walker   X spiky walker   W flyer
   * Pipes, pits and platforms are declared separately (see parseLevel).
   * ------------------------------------------------------------------ */
  const STAGES = [
    {
      code: '1-1', name: 'Mossy Hollow', theme: 'meadow', tempo: 0.22,
      rows: [
        '                                                                                                                              ',
        '            C C C              C C C C              C C C             C C C C                                              ',
        '          ?B?B?          BBB?BBB              ?B?                 BB?BB       C C                                          ',
        '                                                                                                                              ',
        '                  C C C                  C C C C                              C C C                                        ',
        '                                                                                                                              ',
        '                                    BB?BB                                                   ?B?                               ',
        '                                                                                                                              ',
        '  K             E                  E                     X          E                  E          S        E         G    '
      ],
      pits: [[30, 3], [70, 3]],
      plats: [[30, 7], [70, 7]],
      pipes: [9, 52]
    },
    {
      code: '1-2', name: 'Lantern Woods', theme: 'dusk', tempo: 0.2,
      rows: [
        '                                                                                                                              ',
        '      C C         C C C C                       C C C                 BBB     ?    C C C                                  ',
        '    ?B?B?      BBBB?BBB              ?B?          BBBBBBB       C C C                 B?B                                 ',
        '                                                                                                                              ',
        '           C C C                       E            C C C       X              BB?BB       C C C C                      ',
        '                                                                                                                              ',
        '                                                                                                                              ',
        '                                                                                                                              ',
        '  K       E            W                 X                     E               E          S     X            W      G    '
      ],
      pits: [[24, 3], [46, 3], [88, 3]],
      plats: [[24, 7], [46, 7]],
      pipes: [18, 36, 66, 100]
    },
    {
      code: '1-3', name: 'Glowhollow Depths', theme: 'cavern', tempo: 0.19,
      rows: [
        '                                                                                                                              ',
        '    C C    C C C              C C C C                   C C C C                 C C C                                 ',
        '  ?B?B?           BBB     ?      BB?BB      BBB          ?B?B?          C C C C      BBB    ?                           ',
        '                                                                                                                              ',
        '       E                   W          E          C C          X              W                  C C                       ',
        '                                                                                                                              ',
        '                                                                                                                              ',
        '                                                                                                                              ',
        '  K              E       X                     E              E      X          S      E                 G    '
      ],
      pits: [[18, 3, 'L'], [54, 3, 'L'], [96, 3, 'L']],
      plats: [[18, 7], [54, 7], [96, 7]],
      pipes: [30, 72]
    }
  ];

  /* ------------------------------------------------------------------ *
   * Level state
   * ------------------------------------------------------------------ */
  let state = 'menu';         // menu | stages | settings | play | pause | clear | over | win
  let stageIdx = 0, L = null, P = null;
  let enemies = [], items = [], fires = [], parts = [], texts = [], plats = [], motes = [];
  let score = 0, coins = 0, lives = 3;
  let checkpoint = null;
  let camX = 0, shake = 0, intro = 0, time = 0, menuT = 0, fireCd = 0;

  const SOLID = new Set(['#', 'B', '?', 'U', 'P', 'T', 'g']);
  const tileAt = (tx, ty) => {
    if (!L) return '.';
    if (ty < 0 || ty >= L.rows) return '.';
    if (tx < 0 || tx >= L.cols) return '#';
    return L.grid[ty][tx];
  };
  const solidAt = (tx, ty) => SOLID.has(tileAt(tx, ty));
  const setTile = (tx, ty, c) => { L.grid[ty][tx] = c; };

  function parseLevel(def) {
    const maxW = Math.max(...def.rows.map(r => r.length));
    const grid = def.rows.map(r => r.padEnd(maxW, '.').split(''));
    const gA = new Array(maxW).fill('#'), gB = new Array(maxW).fill('#');
    for (const [c, w, kind] of def.pits || []) {
      for (let i = c; i < c + w && i < maxW; i++) {
        if (kind === 'L') gA[i] = 'L';
        else { gA[i] = '.'; gB[i] = '.'; }
      }
    }
    grid.push(gA, gB);
    for (const c of def.pipes || []) {
      grid[7][c] = 'T';
      grid[8][c] = 'P';
    }
    const rows = grid.length, cols = maxW;
    const enemies = [], plats = [];
    let spawn = { x: 32, y: 100 };
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        const c = grid[ty][tx];
        if (c === 'K') { spawn = { x: tx * TS, y: (ty + 1) * TS - 14 }; grid[ty][tx] = '.'; }
        else if (c === 'E' || c === 'X') { enemies.push({ type: c, x: tx * TS + 2, y: (ty + 1) * TS - 12 }); grid[ty][tx] = '.'; }
        else if (c === 'W') { enemies.push({ type: c, x: tx * TS, y: ty * TS + 4 }); grid[ty][tx] = '.'; }
      }
    }
    for (const [c, r] of def.plats || []) plats.push({ x: c * TS, y: r * TS + 4 });
    return {
      rows, cols, grid, levelW: cols * TS, levelH: rows * TS,
      offY: H - rows * TS, spawn, enemies, plats, bumps: {}, checked: {}
    };
  }

  function newPlayer(x, y) {
    return {
      x, y, w: 10, h: 14, vx: 0, vy: 0, face: 1,
      onGround: false, coyote: 0, jbuf: 0, anim: 0, landT: 0,
      inv: 0, star: 0, power: 0, dead: false, deadT: 0, plat: null
    };
  }

  function makeEnemy(type, x, y) {
    const e = { type, x, y, sx: x, baseY: y, w: 12, h: 12, vx: 0, vy: 0, dir: -1, dead: false, dt: 0, anim: rnd(0, 6), t: rnd(0, 6) };
    if (type === 'W') { e.h = 10; }
    if (type === 'X') { e.w = 14; }
    return e;
  }

  function makeItem(type, x, y) {
    return {
      type, x, y, w: 8, h: 8,
      vx: type === 'star' ? 46 : (type === 'ember' ? 0 : 32),
      vy: -130, dead: false
    };
  }

  function makeMotes(th) {
    const a = [];
    for (let i = 0; i < th.moteN; i++) a.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-6, 6), vy: rnd(-8, 4), ph: rnd(0, 6) });
    return a;
  }

  function loadStage(idx, respawn) {
    stageIdx = idx;
    L = parseLevel(STAGES[idx]);
    enemies = L.enemies.map(e => makeEnemy(e.type, e.x, e.y));
    plats = L.plats.map(p => ({ x: p.x, y: p.y, sx: p.x, w: 32, h: 6, dir: 1, speed: 24, range: 44, dx: 0 }));
    items = []; fires = []; parts = []; texts = [];
    fireCd = 0; shake = 0;
    motes = makeMotes(THEMES[STAGES[idx].theme]);
    const sp = (respawn && checkpoint) ? checkpoint : L.spawn;
    P = newPlayer(sp.x, sp.y);
    camX = clamp(P.x + P.w / 2 - W / 2, 0, Math.max(0, L.levelW - W));
    if (respawn) intro = 0.4;
    musicStart(STAGES[idx].tempo);
  }

  /* ------------------------------------------------------------------ *
   * Physics: tile and platform collision
   * ------------------------------------------------------------------ */
  function hitWallX(b, dx) {
    if (!dx) return false;
    b.x += dx;
    const t0 = Math.floor(b.y / TS), t1 = Math.floor((b.y + b.h - 1) / TS);
    if (dx > 0) {
      const col = Math.floor((b.x + b.w - 1) / TS);
      for (let ty = t0; ty <= t1; ty++) if (solidAt(col, ty)) { b.x = col * TS - b.w; return true; }
    } else {
      const col = Math.floor(b.x / TS);
      for (let ty = t0; ty <= t1; ty++) if (solidAt(col, ty)) { b.x = (col + 1) * TS; return true; }
    }
    return false;
  }

  function moveY(b, dy) {
    if (!dy) return null;
    b.y += dy;
    const l = Math.floor(b.x / TS), r = Math.floor((b.x + b.w - 1) / TS);
    if (dy > 0) {
      const row = Math.floor((b.y + b.h) / TS);
      for (let tx = l; tx <= r; tx++) if (solidAt(tx, row)) { b.y = row * TS - b.h; return { type: 'floor' }; }
    } else {
      const row = Math.floor(b.y / TS);
      for (let tx = l; tx <= r; tx++) if (solidAt(tx, row)) { b.y = (row + 1) * TS; return { type: 'ceil', tx, ty: row }; }
    }
    return null;
  }

  function eachTile(b, fn) {
    const t0 = Math.floor(b.y / TS), t1 = Math.floor((b.y + b.h - 1) / TS);
    const l = Math.floor(b.x / TS), r = Math.floor((b.x + b.w - 1) / TS);
    for (let ty = t0; ty <= t1; ty++) for (let tx = l; tx <= r; tx++) fn(tx, ty, tileAt(tx, ty));
  }

  function setPower(n) {
    const nh = n > 0 ? 22 : 14;
    P.y -= nh - P.h;
    P.h = nh;
    P.power = n;
  }

  /* ------------------------------------------------------------------ *
   * Player update
   * ------------------------------------------------------------------ */
  function updatePlayer(dt) {
    const p = P;
    const dir = (isHeld('R') ? 1 : 0) - (isHeld('L') ? 1 : 0);
    const sprint = isHeld('S');
    const maxV = sprint ? 136 : 88;

    if (dir) {
      p.face = dir;
      if (Math.abs(p.vx) > maxV && Math.sign(p.vx) === dir) p.vx -= Math.sign(p.vx) * 400 * dt;
      else p.vx = clamp(p.vx + dir * (p.onGround ? 900 : 560) * dt, -maxV, maxV);
    } else {
      const f = (p.onGround ? 1000 : 240) * dt;
      p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f;
    }

    if (p.onGround) p.coyote = 0.1; else p.coyote -= dt;
    if (wasPressed('J')) p.jbuf = 0.12; else p.jbuf -= dt;
    if (p.jbuf > 0 && p.coyote > 0) {
      p.vy = -262; p.jbuf = 0; p.coyote = 0; p.onGround = false;
      SFX.jump();
      puff(p.x + p.w / 2, p.y + p.h, 4);
    }
    // Variable jump height: releasing the button cuts the ascent short.
    p.vy = Math.min(p.vy + (p.vy < 0 && !isHeld('J') ? 1500 : 760) * dt, 380);

    p.anim += dt * (4 + Math.abs(p.vx) * 0.12);
    if (p.landT > 0) p.landT -= dt;

    if (p.plat && p.onGround) p.x += p.plat.dx;
    if (hitWallX(p, p.vx * dt)) p.vx = 0;

    p.onGround = false;
    p.plat = null;
    const wasVy = p.vy;
    const prevBot = p.y + p.h;
    const hit = moveY(p, p.vy * dt);
    if (hit && hit.type === 'floor') {
      if (wasVy > 160) p.landT = 0.09;
      p.vy = 0; p.onGround = true;
    } else if (hit && hit.type === 'ceil') {
      p.vy = 0;
      bump(hit.tx, hit.ty);
    }
    if (!p.onGround && p.vy >= 0) {
      for (const pl of plats) {
        if (p.x + p.w > pl.x + 2 && p.x < pl.x + pl.w - 2 &&
            prevBot <= pl.y + 3 && p.y + p.h >= pl.y && p.y + p.h <= pl.y + 10) {
          p.y = pl.y - p.h; p.vy = 0; p.onGround = true; p.plat = pl;
          if (wasVy > 160) p.landT = 0.09;
          break;
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Tile events: bumps, coins, checkpoints, hazards and the goal
   * ------------------------------------------------------------------ */
  function bump(tx, ty) {
    const c = tileAt(tx, ty), key = tx + ',' + ty;
    const th = THEMES[STAGES[stageIdx].theme];
    if (c === '?') {
      setTile(tx, ty, 'U'); L.bumps[key] = 0.2;
      SFX.bump(); spawnBlockItem(tx, ty);
    } else if (c === 'B') {
      if (P.power > 0) {
        setTile(tx, ty, '.');
        burst(tx * TS + 8, ty * TS + 8, th.brick, 10, 70);
        SFX.brick(); addScore(50, tx * TS, ty * TS);
      } else {
        L.bumps[key] = 0.2; SFX.bump();
      }
    } else if (c === 'g') {
      setTile(tx, ty, 'U'); L.bumps[key] = 0.2;
      items.push(makeItem('life', tx * TS + 4, ty * TS - 12));
      SFX.kick();
    }
  }

  function spawnBlockItem(tx, ty) {
    const x = tx * TS + 4, y = ty * TS - 8;
    if (P.power === 0) { items.push(makeItem('bloom', x, y)); return; }
    const r = Math.random();
    if (r < 0.22 && P.power < 2) items.push(makeItem('ember', x, y));
    else if (r < 0.3) items.push(makeItem('star', x, y));
    else addCoin(x + 4, y);
  }

  function addCoin(x, y) {
    coins++;
    SFX.coin();
    addScore(100, x, y);
    if (coins % 100 === 0) { lives++; SFX.life(); floatText('+1 LIFE', x, y - 8, '#ff9ab0'); }
  }

  function addScore(n, x, y) {
    score += n;
    floatText('+' + n, x, y, '#fff3b0');
  }

  function checkTiles() {
    let lava = false, goal = false;
    eachTile(P, (tx, ty, c) => {
      if (c === 'C') {
        setTile(tx, ty, '.');
        addCoin(tx * TS + 8, ty * TS + 4);
      } else if (c === 'S') {
        const key = tx + ',' + ty;
        if (!L.checked[key]) {
          L.checked[key] = true;
          checkpoint = { x: tx * TS + 2, y: (ty + 1) * TS - P.h };
          SFX.check();
          floatText('CHECKPOINT', tx * TS + 8, ty * TS - 10, '#7ff3e0');
        }
      } else if (c === 'L') lava = true;
      else if (c === 'G') goal = true;
    });
    if (lava && P.star <= 0) die();
    if (goal) stageClear();
  }

  /* ------------------------------------------------------------------ *
   * Enemies, items, fireballs
   * ------------------------------------------------------------------ */
  function updateEnemies(dt) {
    for (const e of enemies) {
      if (e.dead) { e.dt += dt; continue; }
      e.anim += dt * 8;
      e.t += dt;
      if (e.type === 'W') {
        e.x += e.dir * 34 * dt;
        if (e.x < e.sx - 40) e.dir = 1;
        if (e.x > e.sx + 40) e.dir = -1;
        e.y = e.baseY + Math.sin(e.t * 2.4) * 10;
      } else {
        const sp = e.type === 'X' ? 34 : 26;
        e.vx = e.dir * sp;
        if (hitWallX(e, e.vx * dt)) e.dir *= -1;
        const ax = Math.floor((e.dir > 0 ? e.x + e.w + 1 : e.x - 1) / TS);
        if (!solidAt(ax, Math.floor((e.y + e.h + 1) / TS))) e.dir *= -1;
        e.vy = Math.min(e.vy + 760 * dt, 380);
        const hit = moveY(e, e.vy * dt);
        if (hit && hit.type === 'floor') e.vy = 0;
      }
    }
    enemies = enemies.filter(e => !e.dead || e.dt < 0.5);
  }

  function checkEnemies() {
    for (const e of enemies) {
      if (e.dead || !overlap(P, e)) continue;
      if (P.star > 0) { killEnemy(e, 'star'); continue; }
      const stomp = e.type !== 'X' && P.vy > 0 && P.y + P.h - e.y < 8;
      if (stomp) {
        killEnemy(e, 'stomp');
        P.vy = -230; P.onGround = false;
      } else {
        hurt();
      }
    }
  }

  function killEnemy(e, how) {
    e.dead = true; e.dt = 0;
    addScore(200, e.x, e.y);
    burst(e.x + e.w / 2, e.y + e.h / 2, '#c7b8ff', 10, 60);
    if (how === 'stomp') SFX.stomp(); else SFX.kick();
  }

  function updateItems(dt) {
    for (const it of items) {
      if (it.dead) continue;
      it.vy = Math.min(it.vy + 700 * dt, 320);
      if (hitWallX(it, it.vx * dt)) it.vx = -it.vx;
      const hit = moveY(it, it.vy * dt);
      if (hit && hit.type === 'floor') it.vy = 0;
      if (hit && hit.type === 'ceil') it.vy = 0;
      if (it.y > L.levelH + 40) it.dead = true;
      if (!it.dead && overlap(P, it)) { collect(it); it.dead = true; }
    }
    items = items.filter(i => !i.dead);
  }

  function collect(it) {
    if (it.type === 'bloom') {
      if (P.power === 0) setPower(1);
      addScore(1000, it.x, it.y);
      SFX.power(); floatText('BLOOMCAP', it.x, it.y - 8, '#7ff3e0');
      burst(it.x + 4, it.y + 4, '#7ff3e0', 14, 80);
    } else if (it.type === 'ember') {
      if (P.power < 2) setPower(2);
      addScore(1000, it.x, it.y);
      SFX.power(); floatText('EMBER BLOSSOM', it.x, it.y - 8, '#ffb347');
      burst(it.x + 4, it.y + 4, '#ff8a3d', 14, 80);
    } else if (it.type === 'star') {
      P.star = 9;
      SFX.power(); floatText('STARLIGHT', it.x, it.y - 8, '#fff3b0');
      burst(it.x + 4, it.y + 4, '#fff3b0', 14, 90);
    } else if (it.type === 'life') {
      lives++;
      SFX.life(); floatText('+1 LIFE', it.x, it.y - 8, '#ff9ab0');
    }
  }

  function fireTick(dt) {
    fireCd -= dt;
    if (wasPressed('F') && P.power === 2 && fireCd <= 0 && !P.dead) {
      fires.push({ x: P.face > 0 ? P.x + P.w : P.x - 4, y: P.y + 5, w: 4, h: 4, vx: P.face * 150, vy: -30, life: 1.8, dead: false });
      fireCd = 0.3;
      SFX.fire();
    }
  }

  function updateFires(dt) {
    for (const f of fires) {
      f.life -= dt;
      f.vy = Math.min(f.vy + 500 * dt, 300);
      if (hitWallX(f, f.vx * dt)) f.dead = true;
      const hit = moveY(f, f.vy * dt);
      if (hit && hit.type === 'floor') f.vy = -110;
      if (hit && hit.type === 'ceil') f.vy = 0;
      if (f.life <= 0 || f.y > L.levelH) f.dead = true;
      if (Math.random() < 0.5) parts.push({ x: f.x + 2, y: f.y + 2, vx: 0, vy: 0, life: 0.25, max: 0.25, c: '#ffb347', s: 2, grav: -20 });
    }
    for (const f of fires) {
      if (f.dead) continue;
      for (const e of enemies) {
        if (!e.dead && overlap(f, e)) { killEnemy(e, 'fire'); f.dead = true; break; }
      }
    }
    fires = fires.filter(f => !f.dead);
  }

  function updatePlats(dt) {
    for (const p of plats) {
      const old = p.x;
      p.x += p.dir * p.speed * dt;
      if (p.x > p.sx + p.range) p.dir = -1;
      if (p.x < p.sx - p.range) p.dir = 1;
      p.dx = p.x - old;
    }
  }

  /* ------------------------------------------------------------------ *
   * Damage, death, stage flow
   * ------------------------------------------------------------------ */
  function hurt() {
    if (P.dead || P.inv > 0 || P.star > 0) return;
    if (P.power > 0) {
      const wasFire = P.power === 2;
      if (wasFire) P.power = 1; else setPower(0);
      P.inv = 1.6;
      P.vy = -120;
      SFX.shrink();
      shake = 3;
      floatText(wasFire ? 'EMBER LOST' : 'OUCH', P.x + 5, P.y - 6, '#ffb3c4');
      burst(P.x + 5, P.y + 6, '#ffd166', 8, 50);
    } else {
      die();
    }
  }

  function die() {
    if (P.dead) return;
    P.dead = true; P.deadT = 0; P.vy = -230; P.vx = 0;
    lives--;
    SFX.die();
    musicStop();
    shake = 4;
  }

  function stageClear() {
    if (state !== 'play') return;
    state = 'clear';
    musicStop();
    SFX.clear();
    save.unlocked = Math.max(save.unlocked, Math.min(STAGES.length, stageIdx + 2));
    save.best[stageIdx] = Math.max(save.best[stageIdx] || 0, score);
    persist();
    const last = stageIdx === STAGES.length - 1;
    $('clearText').textContent = `Stage ${STAGES[stageIdx].code} · ${STAGES[stageIdx].name}`;
    $('clearScore').textContent = score;
    $('winScore').textContent = score;
    $('hud').classList.add('hidden');
    showScreen(last ? 'win' : 'clear');
  }

  function gameOver() {
    state = 'over';
    musicStop();
    $('overScore').textContent = score;
    $('hud').classList.add('hidden');
    showScreen('over');
  }

  function updateCam(dt) {
    const maxX = Math.max(0, L.levelW - W);
    const target = clamp(P.x + P.w / 2 - W / 2 + P.face * 14 + P.vx * 0.25, 0, maxX);
    camX += (target - camX) * Math.min(1, dt * 6);
  }

  /* ------------------------------------------------------------------ *
   * Particles and floating text
   * ------------------------------------------------------------------ */
  function burst(x, y, col, n = 8, spd = 60) {
    for (let i = 0; i < n; i++) {
      parts.push({ x, y, vx: rnd(-spd, spd), vy: rnd(-spd * 1.1, spd * 0.4), life: rnd(0.3, 0.7), max: 0.7, c: col, s: Math.random() < 0.5 ? 1 : 2, grav: 300 });
    }
    if (parts.length > 320) parts.splice(0, parts.length - 320);
  }
  function puff(x, y, n) {
    for (let i = 0; i < n; i++) {
      parts.push({ x: x + rnd(-3, 3), y, vx: rnd(-25, 25), vy: rnd(-20, -4), life: rnd(0.25, 0.45), max: 0.45, c: '#f4f1ff', s: 1, grav: -20 });
    }
  }
  function floatText(t, x, y, c = '#ffffff') {
    texts.push({ t, x, y, life: 0.9, c });
  }
  function updateParts(dt) {
    for (const p of parts) {
      p.life -= dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    parts = parts.filter(p => p.life > 0);
  }
  function updateTexts(dt) {
    for (const t of texts) { t.life -= dt; t.y -= 18 * dt; }
    texts = texts.filter(t => t.life > 0);
  }

  /* ------------------------------------------------------------------ *
   * Main step
   * ------------------------------------------------------------------ */
  function step(dt) {
    if (P.dead) {
      P.deadT += dt;
      P.vy += 640 * dt;
      P.y += P.vy * dt;
      updateParts(dt); updateTexts(dt); updateCam(dt);
      if (P.deadT > 2.4) {
        if (lives <= 0) gameOver();
        else loadStage(stageIdx, true);
      }
      updateHud();
      return;
    }
    if (intro > 0) {
      intro -= dt;
      updateCam(dt); updateParts(dt); updateTexts(dt);
      updateHud();
      pressedNow.clear();
      return;
    }

    updatePlats(dt);
    fireTick(dt);
    updatePlayer(dt);
    updateEnemies(dt);
    updateItems(dt);
    updateFires(dt);
    checkTiles();
    if (state !== 'play') return;
    checkEnemies();
    if (P.inv > 0) P.inv -= dt;
    if (P.star > 0) P.star -= dt;
    for (const k in L.bumps) { L.bumps[k] -= dt; if (L.bumps[k] <= 0) delete L.bumps[k]; }
    shake = Math.max(0, shake - dt * 12);
    updateParts(dt);
    updateTexts(dt);
    updateCam(dt);
    if (P.y > L.levelH + 8 && !P.dead) die();
    updateHud();
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */
  function cloud(x, y, c) {
    R(x, y + 4, 30, 6, c);
    R(x + 4, y, 12, 6, c);
    R(x + 14, y - 3, 10, 9, c);
  }

  function drawBG(th, cam, t) {
    for (let i = 0; i < 12; i++) R(0, i * 15, W, 16, th.bands[i]);

    g.globalAlpha = 0.25;
    g.fillStyle = th.sunGlow;
    g.beginPath(); g.arc(262, 38, 44, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.fillStyle = th.sun;
    g.beginPath(); g.arc(262, 38, 15, 0, Math.PI * 2); g.fill();

    if (th.clouds) {
      for (let i = 0; i < 5; i++) {
        const span = W + 80;
        const cx = ((((i * 113 + t * 5 - cam * 0.08) % span) + span) % span) - 40;
        cloud(cx, 16 + (i * 29) % 46, th.cloud);
      }
    }

    for (let x = 0; x < W; x += 2) {
      const u = x + cam * 0.12;
      const hgt = 52 + Math.sin(u / 41) * 12 + Math.sin(u / 13) * 3;
      R(x, H - hgt, 2, hgt, th.far);
    }

    const spacing = 44;
    const off = ((cam * 0.35) % spacing + spacing) % spacing;
    for (let i = -1; i < W / spacing + 2; i++) {
      const x = i * spacing - off + 22;
      const hgt = 40 + hash(i + 100, 3) * 24;
      if (th.crystals) {
        g.fillStyle = th.mid;
        g.beginPath();
        g.moveTo(x - 9, H); g.lineTo(x, H - hgt); g.lineTo(x + 9, H);
        g.fill();
        g.globalAlpha = 0.5;
        R(x - 1, H - hgt + 6, 2, hgt - 10, th.sun);
        g.globalAlpha = 1;
      } else {
        R(x - 2, H - hgt + 14, 4, hgt - 14, th.trees);
        g.fillStyle = th.mid;
        g.beginPath(); g.arc(x, H - hgt + 14, 12 + hash(i, 9) * 6, 0, Math.PI * 2); g.fill();
      }
    }

    g.globalAlpha = 0.28;
    R(0, H - 40, W, 40, th.far);
    g.globalAlpha = 1;
  }

  function drawFx(th, dt) {
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -4) m.y = H + 4;
      if (m.y > H + 4) m.y = -4;
      if (m.x < -4) m.x = W + 4;
      if (m.x > W + 4) m.x = -4;
      const sx = ((m.x - camX * 0.2) % W + W) % W;
      g.globalAlpha = 0.35 + 0.45 * Math.sin(time * 2 + m.ph);
      R(sx, m.y, 1, 1, th.motes);
      if (STAGES[stageIdx] && STAGES[stageIdx].theme === 'dusk') {
        g.globalAlpha *= 0.4;
        R(sx - 1, m.y - 1, 3, 3, th.motes);
      }
    }
    g.globalAlpha = 1;
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.66);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.38)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
  }

  function drawHero(p) {
    const x = Math.round(p.x), y = Math.round(p.y), h = p.h, f = p.face;
    const walking = p.onGround && Math.abs(p.vx) > 4;
    const legA = walking ? Math.round(Math.sin(p.anim) * 1.4) : 0;
    const sq = p.landT > 0 ? 1 : 0;
    const fire = p.power === 2;
    const tun = fire ? '#fff4da' : '#2fb7a0';
    const tunDk = fire ? '#ff8a3d' : '#1d7a6c';
    const fur = '#f4a04b', furDk = '#c96f2a', cream = '#ffe6b8', boot = '#4a2f6b', ink = '#1b1030';
    const scarf = p.star > 0 ? `hsl(${(time * 360) % 360},100%,70%)` : '#ffd166';

    const legTop = y + h - 4 + sq, lh = 4 - sq;
    if (!p.onGround) {
      R(x + 2, y + h - 5, 2, 4, boot);
      R(x + 6, y + h - 3, 2, 3, boot);
    } else {
      R(x + 2 + legA, legTop, 2, lh, boot);
      R(x + 6 - legA, legTop, 2, lh, boot);
    }

    const tTop = y + 7, tH = Math.max(2, h - 11);
    R(x + 1, tTop, 8, tH, tun);
    R(x + 1, tTop + tH - 1, 8, 1, tunDk);

    if (!p.onGround) { R(x - 1, y + 6, 2, 2, fur); R(x + 9, y + 6, 2, 2, fur); }
    else { R(x, y + 8, 1, 3, fur); R(x + 9, y + 8, 1, 3, fur); }

    R(x + 1, y + 6, 8, 2, scarf);
    const tailX = f > 0 ? x - 2 : x + 10;
    R(tailX, y + 7 + (legA > 0 ? 1 : 0), 3, 2, scarf);

    R(x + 1, y + 1, 8, 6, fur);
    R(x + 1, y, 2, 2, furDk);
    R(x + 7, y, 2, 2, furDk);
    R(f > 0 ? x + 4 : x + 2, y + 4, 4, 2, cream);
    R(f > 0 ? x + 6 : x + 3, y + 2, 1, 2, ink);
  }

  function drawPlayer() {
    const p = P;
    if (p.inv > 0 && !p.dead && Math.floor(p.inv * 14) % 2 === 0) return;
    g.save();
    if (p.dead) {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      g.translate(cx, cy); g.rotate(p.deadT * 6); g.translate(-cx, -cy);
    }
    if (p.star > 0) {
      drawGlow(p.x + p.w / 2, p.y + p.h / 2, 16, `hsla(${(time * 300) % 360},100%,70%,0.55)`);
    } else if (p.power > 0) {
      drawGlow(p.x + p.w / 2, p.y + p.h / 2, 12, 'rgba(255,230,160,0.22)');
    }
    drawHero(p);
    g.restore();
  }

  function drawTiles(th, t) {
    const t0 = Math.max(0, Math.floor(camX / TS) - 1);
    const t1 = Math.min(L.cols - 1, Math.floor((camX + W) / TS) + 1);
    for (let ty = 0; ty < L.rows; ty++) {
      for (let tx = t0; tx <= t1; tx++) {
        const c = L.grid[ty][tx];
        if (c === '.') continue;
        const bump = L.bumps[tx + ',' + ty] > 0 ? -3 : 0;
        drawTile(c, tx, ty, tx * TS, ty * TS + bump, th, t);
      }
    }
  }

  function drawTile(c, tx, ty, x, y, th, t) {
    switch (c) {
      case '#': {
        R(x, y, TS, TS, th.dirt);
        for (let k = 0; k < 3; k++) R(x + hash(tx, ty + k) * 13, y + 5 + k * 4, 2, 1, th.dirtDk);
        if (!solidAt(tx, ty - 1)) {
          R(x, y, TS, 3, th.grass);
          R(x, y + 3, TS, 1, th.grassDk);
          for (let k = 0; k < 4; k++) if (hash(tx * 7 + k, ty) > 0.45) R(x + k * 4 + 1, y - 1, 1, 2, th.grass);
        }
        break;
      }
      case 'B':
        R(x, y, TS, TS, th.brick);
        R(x, y, TS, 1, th.brickHi);
        R(x, y + 7, TS, 1, th.brickDk);
        R(x + 7, y, 1, 7, th.brickDk);
        R(x + 3, y + 8, 1, 8, th.brickDk);
        R(x + 11, y + 8, 1, 8, th.brickDk);
        break;
      case '?': {
        R(x, y, TS, TS, th.qBase);
        R(x, y, TS, 1, '#fff6c2');
        R(x, y + TS - 1, TS, 1, th.qDk);
        R(x + TS - 1, y, 1, TS, th.qDk);
        R(x + 6, y + 3, 5, 2, th.qDk);
        R(x + 9, y + 5, 2, 2, th.qDk);
        R(x + 7, y + 8, 2, 2, th.qDk);
        R(x + 7, y + 11, 2, 2, th.qDk);
        if (Math.sin(t * 6 + tx) > 0.7) R(x + 1, y + 1, 1, 1, '#ffffff');
        break;
      }
      case 'U':
        R(x, y, TS, TS, th.used);
        R(x, y, TS, 1, '#a89a88');
        R(x + 2, y + 2, 2, 2, '#4a3d33');
        R(x + 12, y + 12, 2, 2, '#4a3d33');
        break;
      case 'P':
        R(x + 2, y, 12, TS, th.pipe);
        R(x + 2, y, 2, TS, th.pipeHi);
        R(x + 12, y, 2, TS, th.pipeDk);
        break;
      case 'T':
        R(x + 2, y + 6, 12, TS - 6, th.pipe);
        R(x - 1, y, TS + 2, 6, th.pipe);
        R(x - 1, y, TS + 2, 1, th.pipeHi);
        R(x - 1, y + 5, TS + 2, 1, th.pipeDk);
        R(x + 12, y + 6, 2, TS - 6, th.pipeDk);
        break;
      case 'L': {
        R(x, y, TS, TS, th.lavaDk);
        for (let i = 0; i < TS; i += 2) {
          const wy = Math.round(Math.sin(t * 4 + (x + i) * 0.7));
          R(x + i, y + 2 + wy, 2, 3, th.lava);
        }
        const by = y + 6 + ((t * 9 + tx * 3) % 8);
        R(x + hash(tx, ty) * 12, by, 2, 2, '#ffd08a');
        break;
      }
      case 'C': {
        const cw = Math.max(2, Math.abs(Math.cos(t * 3.5 + tx)) * 6);
        R(x + 8 - cw / 2, y + 3, cw, 10, th.coin);
        R(x + 8 - cw / 2, y + 3, cw, 1, '#fff6c2');
        R(x + 8 - cw / 2, y + 12, cw, 1, '#c98a1b');
        break;
      }
      case 'S': {
        const active = !!L.checked[tx + ',' + ty];
        R(x + 7, y - 6, 2, TS + 6, '#e8eef7');
        R(x + 9, y - 6, 5, 4, active ? '#ffd166' : '#8a97aa');
        break;
      }
      case 'G': {
        const wv = Math.round(Math.sin(t * 5));
        R(x + 7, y - 40, 2, TS + 40, '#f4f1ea');
        R(x + 9, y - 40 + wv, 12, 6, '#ff6b8a');
        R(x + 9, y - 34 + wv, 12, 1, '#ffd166');
        R(x + 4, y + TS - 3, 8, 3, th.dirt);
        break;
      }
      case 'g':
        if (Math.sin(t * 2.7 + tx * 1.3 + ty) > 0.97) {
          R(x + 7, y + 6, 2, 4, '#fff6c2');
          R(x + 6, y + 7, 4, 2, '#fff6c2');
        }
        break;
      default: break;
    }
  }

  function drawPlat(p, th) {
    R(p.x, p.y, p.w, p.h, th.plank);
    R(p.x, p.y, p.w, 1, '#f1d9a8');
    for (let i = 8; i < p.w; i += 8) R(p.x + i, p.y + 1, 1, p.h - 2, th.dirtDk || '#000');
  }

  function drawEnemy(e) {
    const x = Math.round(e.x), y = Math.round(e.y);
    const legA = Math.round(Math.sin(e.anim) * 1.5);
    g.globalAlpha = e.dead ? Math.max(0, 1 - e.dt * 2.5) : 1;
    if (e.type === 'E') {
      if (e.dead) {
        R(x, y + 8, 12, 4, '#8a52e0');
        R(x + 1, y + 10, 10, 2, '#f3e2c7');
      } else {
        const d = e.dir > 0 ? 1 : 0;
        R(x + 1, y, 10, 2, '#8a52e0');
        R(x, y + 1, 12, 6, '#8a52e0');
        R(x + 3, y + 2, 2, 2, '#ffd6f5');
        R(x + 7, y + 3, 2, 1, '#ffd6f5');
        R(x + 3, y + 7, 6, 4, '#f3e2c7');
        R(x + 3, y + 5, 2, 2, '#fff');
        R(x + 7, y + 5, 2, 2, '#fff');
        R(x + 4 + d, y + 6, 1, 1, '#1b1030');
        R(x + 8 + d, y + 6, 1, 1, '#1b1030');
        R(x + 2 + legA, y + 10, 3, 2, '#4a2a6b');
        R(x + 7 - legA, y + 10, 3, 2, '#4a2a6b');
      }
    } else if (e.type === 'W') {
      const flap = Math.sin(e.t * 16) > 0 ? -2 : 1;
      const d = e.dir > 0 ? 1 : 0;
      R(x + 4, y + 3, 4, 5, '#2b1f47');
      R(x + 1, y + flap + 2, 4, 3, '#4b2f7a');
      R(x + 7, y + flap + 2, 4, 3, '#4b2f7a');
      R(x + 4, y + 1, 1, 2, '#2b1f47');
      R(x + 7, y + 1, 1, 2, '#2b1f47');
      R(x + 5 + d, y + 4, 1, 1, '#ff5c8a');
      R(x + 7 + d, y + 4, 1, 1, '#ff5c8a');
    } else {
      const d = e.dir > 0 ? 1 : 0;
      R(x + 1, y + 4, 12, 8, '#5d6b4d');
      R(x + 2, y + 3, 10, 2, '#5d6b4d');
      for (let i = 0; i < 4; i++) R(x + 2 + i * 3, y, 2, 3, '#ffd166');
      R(x + 3, y + 5, 3, 1, '#2b2f22');
      R(x + 8, y + 5, 3, 1, '#2b2f22');
      R(x + 4, y + 6, 2, 2, '#fff');
      R(x + 9, y + 6, 2, 2, '#fff');
      R(x + 5 + d, y + 7, 1, 1, '#1b1030');
      R(x + 10 + d, y + 7, 1, 1, '#1b1030');
      R(x + 2 + legA, y + 11, 3, 1, '#2b2f22');
      R(x + 9 - legA, y + 11, 3, 1, '#2b2f22');
    }
    g.globalAlpha = 1;
  }

  function drawItem(it) {
    const x = Math.round(it.x), y = Math.round(it.y);
    const b = Math.sin(time * 6) * 0.5 + 0.5;
    if (it.type === 'bloom') {
      R(x, y, 8, 4, '#7fffe0');
      R(x + 1, y + 1, 2, 1, '#ffffff');
      R(x + 5, y + 2, 1, 1, '#ffffff');
      R(x + 2, y + 4, 4, 4, '#fff6d6');
    } else if (it.type === 'ember') {
      R(x + 3, y, 2, 2, '#ff7a2e');
      R(x, y + 3, 2, 2, '#ff7a2e');
      R(x + 6, y + 3, 2, 2, '#ff7a2e');
      R(x + 3, y + 6, 2, 2, '#ff7a2e');
      R(x + 3, y + 3, 2, 2, '#ffe066');
    } else if (it.type === 'star') {
      g.globalAlpha = 0.5 + b * 0.5;
      R(x + 3, y - 1, 2, 10, '#fff3b0');
      R(x - 1, y + 3, 10, 2, '#fff3b0');
      g.globalAlpha = 1;
      R(x + 2, y + 2, 4, 4, '#ffd166');
    } else if (it.type === 'life') {
      R(x, y + 1, 3, 3, '#ff4d6d');
      R(x + 4, y + 1, 3, 3, '#ff4d6d');
      R(x, y + 2, 7, 3, '#ff4d6d');
      R(x + 1, y + 5, 5, 1, '#ff4d6d');
      R(x + 2, y + 6, 3, 1, '#ff4d6d');
      R(x + 3, y + 7, 1, 1, '#ff4d6d');
    }
  }

  function drawParts() {
    for (const p of parts) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      R(p.x, p.y, p.s, p.s, p.c);
    }
    g.globalAlpha = 1;
  }

  function drawTexts() {
    g.font = '700 8px Nunito, sans-serif';
    g.textAlign = 'center';
    for (const t of texts) {
      g.globalAlpha = clamp(t.life * 1.5, 0, 1);
      g.fillStyle = '#1b1030';
      g.fillText(t.t, Math.round(t.x) + 1, Math.round(t.y) + 1);
      g.fillStyle = t.c;
      g.fillText(t.t, Math.round(t.x), Math.round(t.y));
    }
    g.globalAlpha = 1;
    g.textAlign = 'left';
  }

  function renderWorld(dt) {
    const th = THEMES[STAGES[stageIdx].theme];
    drawBG(th, camX, time);
    g.save();
    const s = shake;
    g.translate(Math.round(-camX + rnd(-s, s)), L.offY + Math.round(rnd(-s, s)));
    drawTiles(th, time);
    for (const p of plats) drawPlat(p, th);
    for (const e of enemies) drawEnemy(e);
    for (const it of items) drawItem(it);
    for (const f of fires) {
      drawGlow(f.x + 2, f.y + 2, 6, 'rgba(255,170,60,0.6)');
      R(f.x, f.y, 4, 4, '#ffb347');
      R(f.x + 1, f.y + 1, 2, 2, '#fff1b0');
    }
    if (P) drawPlayer();
    drawParts();
    drawTexts();
    g.restore();
    drawFx(th, dt);
  }

  function renderMenu(dt) {
    menuT += dt;
    const th = THEMES.meadow;
    drawBG(th, menuT * 14, menuT);
    R(0, H - 16, W, 16, th.dirt);
    R(0, H - 16, W, 3, th.grass);
    R(0, H - 13, W, 1, th.grassDk);
    const demo = newPlayer(W / 2 - 5, H - 16 - 22);
    demo.power = 1; demo.h = 22;
    demo.onGround = true;
    demo.anim = 0;
    demo.y += Math.sin(menuT * 2) * 0.6;
    drawHero(demo);
    drawFx(th, dt);
  }

  /* ------------------------------------------------------------------ *
   * HUD and screens
   * ------------------------------------------------------------------ */
  const hudCache = {};
  function setText(id, v) {
    if (hudCache[id] === v) return;
    hudCache[id] = v;
    $(id).textContent = v;
  }
  function updateHud() {
    if (!L || !P) return;
    const def = STAGES[stageIdx];
    setText('hLives', '♥ ' + Math.max(0, lives));
    setText('hCoins', '● ' + coins);
    setText('hScore', String(score).padStart(6, '0'));
    setText('hStage', def.code + '  ' + def.name);
    const pw = P.star > 0 ? 'Starlight ' + Math.ceil(P.star) : ['', 'Bloomcap', 'Ember Blossom'][P.power];
    setText('hPower', pw || '');
  }

  const SCREENS = ['menu', 'stages', 'settings', 'pause', 'clear', 'over', 'win'];
  function showScreen(id) {
    for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  }

  function setPlaying(on) {
    document.body.classList.toggle('playing', on);
  }

  function applyTouch() {
    const auto = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    document.body.classList.toggle('touch', save.touch === 'on' || (save.touch === 'auto' && auto));
    $('tTouch').textContent = 'Touch controls: ' + (save.touch === 'auto' ? 'Auto' : save.touch === 'on' ? 'On' : 'Off');
  }

  function openSettings() {
    $('tSfx').textContent = 'Sound effects: ' + (save.sfx ? 'On' : 'Off');
    $('tMusic').textContent = 'Music: ' + (save.music ? 'On' : 'Off');
    applyTouch();
    showScreen('settings');
  }

  function openStages() {
    const list = $('stageList');
    list.innerHTML = '';
    STAGES.forEach((s, i) => {
      const locked = i >= save.unlocked;
      const b = document.createElement('button');
      b.className = 'btn' + (locked ? ' locked' : '');
      b.dataset.act = locked ? 'none' : 'stage';
      b.dataset.idx = String(i);
      b.disabled = locked;
      const name = document.createElement('span');
      name.textContent = s.code + '  ' + s.name;
      const meta = document.createElement('small');
      meta.textContent = locked ? 'Locked' : 'Best ' + (save.best[i] || 0);
      b.append(name, meta);
      list.appendChild(b);
    });
    showScreen('stages');
  }

  function transition(fn) {
    const f = $('fade');
    f.classList.add('on');
    setTimeout(() => {
      fn();
      setTimeout(() => f.classList.remove('on'), 60);
    }, 320);
  }

  function showBanner(def) {
    const b = $('banner');
    b.textContent = def.code + '   ' + def.name;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  function startRun(idx, keep) {
    audio();
    transition(() => {
      if (!keep) { score = 0; coins = 0; lives = 3; }
      checkpoint = null;
      loadStage(idx, false);
      state = 'play';
      setPlaying(true);
      showScreen(null);
      $('hud').classList.remove('hidden');
      showBanner(STAGES[idx]);
      intro = 1.6;
      pressedNow.clear();
      updateHud();
    });
  }

  function toMenu() {
    state = 'menu';
    musicStop();
    setPlaying(false);
    $('hud').classList.add('hidden');
    transition(() => {
      showScreen('menu');
      if (!L) return;
    });
  }

  function pause() {
    if (state !== 'play') return;
    state = 'pause';
    musicStop();
    showScreen('pause');
  }

  function resume() {
    if (state !== 'pause') return;
    state = 'play';
    showScreen(null);
    musicStart(STAGES[stageIdx].tempo);
  }

  function togglePause() {
    if (state === 'play') pause();
    else if (state === 'pause') resume();
  }

  function toggleMute() {
    const on = save.sfx || save.music;
    save.sfx = save.music = !on;
    persist();
    if (!save.music) musicStop();
    else if (state === 'play') musicStart(STAGES[stageIdx].tempo);
    if (state === 'settings') openSettings();
  }

  function nextStage() {
    startRun(stageIdx + 1, true);
  }

  /* ------------------------------------------------------------------ *
   * Button routing
   * ------------------------------------------------------------------ */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    audio();
    SFX.click();
    switch (b.dataset.act) {
      case 'play': startRun(Math.min(save.unlocked, STAGES.length) - 1, false); break;
      case 'stages': openStages(); break;
      case 'settings': openSettings(); break;
      case 'back': showScreen('menu'); break;
      case 'stage': {
        const i = parseInt(b.dataset.idx, 10);
        if (i < save.unlocked) startRun(i, false);
        break;
      }
      case 'pause': pause(); break;
      case 'resume': resume(); break;
      case 'restart': startRun(stageIdx, false); break;
      case 'retry': startRun(stageIdx, false); break;
      case 'next': nextStage(); break;
      case 'quit': toMenu(); break;
      case 'toggle-sfx':
        save.sfx = !save.sfx; persist(); openSettings(); break;
      case 'toggle-music':
        save.music = !save.music; persist();
        if (!save.music) musicStop();
        else if (state === 'play') musicStart(STAGES[stageIdx].tempo);
        openSettings(); break;
      case 'toggle-touch':
        save.touch = save.touch === 'auto' ? 'on' : save.touch === 'on' ? 'off' : 'auto';
        persist(); applyTouch(); break;
      case 'reset':
        save.unlocked = 1; save.best = [0, 0, 0]; persist();
        openSettings(); break;
      default: break;
    }
  });

  /* ------------------------------------------------------------------ *
   * Frame loop
   * ------------------------------------------------------------------ */
  function render(dt) {
    const inMenu = state === 'menu' || state === 'stages' || state === 'settings';
    if (inMenu || !L) renderMenu(dt);
    else renderWorld(dt);
  }

  let lastTs = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    time += dt;
    if (state === 'play') step(dt);
    render(dt);
    pressedNow.clear();
    requestAnimationFrame(frame);
  }

  applyTouch();
  showScreen('menu');
  requestAnimationFrame(frame);
})();

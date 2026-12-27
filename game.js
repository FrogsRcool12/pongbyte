(() => {
  'use strict';

  /* ---------- Constants ---------- */
  const W = 1000;
  const H = 600;
  const WIN_SCORE = 7;
  const STEP = 1 / 120;

  const PADDLE = { w: 16, h: 112, inset: 40, speed: 760, padY: 18 };
  const BALL = { r: 9, serveSpeed: 430, maxSpeed: 1050, speedUp: 1.06, maxBounce: (56 * Math.PI) / 180 };
  const TOP = PADDLE.padY;
  const BOTTOM = H - PADDLE.padY - PADDLE.h;

  const DIFFICULTY = {
    easy: { label: 'EASY', speed: 410, error: 72, react: 0.26 },
    normal: { label: 'NORMAL', speed: 520, error: 38, react: 0.15 },
    hard: { label: 'HARD', speed: 655, error: 16, react: 0.075 },
  };

  const COLORS = {
    cyan: '#39f2ff',
    pink: '#ff4ca3',
    wall: '#a9c7ff',
    white: '#ffffff',
  };
  const CONFETTI_COLORS = ['#39f2ff', '#ff4ca3', '#ffe066', '#ffffff', '#8d9cff'];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- DOM ---------- */
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const overlay = $('overlay');
  const panels = {
    menu: document.querySelector('[data-panel="menu"]'),
    pause: document.querySelector('[data-panel="pause"]'),
    result: document.querySelector('[data-panel="result"]'),
  };
  const scoreLeftEl = $('scoreLeft');
  const scoreRightEl = $('scoreRight');
  const leftName = $('leftName');
  const leftHint = $('leftHint');
  const rightName = $('rightName');
  const rightHint = $('rightHint');
  const rightBadge = $('rightBadge');
  const finalLeft = $('finalLeft');
  const finalRight = $('finalRight');
  const difficultyField = $('difficultyField');
  const resultTitle = $('resultTitle');
  const resultCopy = $('resultCopy');
  const soundBtn = $('soundBtn');
  const soundLabel = $('soundLabel');
  const pauseBtn = $('pauseBtn');
  const startBtn = $('startBtn');
  const resumeBtn = $('resumeBtn');
  const restartBtn = $('restartBtn');
  const quitBtn = $('quitBtn');
  const againBtn = $('againBtn');
  const changeModeBtn = $('changeModeBtn');
  const brandLink = $('brandLink');
  const touchHint = $('touchHint');
  const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
  const diffButtons = Array.from(document.querySelectorAll('[data-difficulty]'));

  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
  const rand = (min, max) => min + Math.random() * (max - min);

  /* ---------- State ---------- */
  let state = 'menu';
  let mode = '1p';
  let difficulty = 'normal';
  let soundOn = true;

  const scores = { left: 0, right: 0 };
  const paddles = {
    left: { x: PADDLE.inset, y: (H - PADDLE.h) / 2, w: PADDLE.w, h: PADDLE.h, vy: 0 },
    right: { x: W - PADDLE.inset - PADDLE.w, y: (H - PADDLE.h) / 2, w: PADDLE.w, h: PADDLE.h, vy: 0 },
  };
  const ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, speed: BALL.serveSpeed, r: BALL.r, visible: false };
  const input = {
    keys: new Set(),
    pointers: new Map(),
    touch: { left: { id: null, y: null }, right: { id: null, y: null } },
  };
  const ai = { think: 0, target: H / 2 };

  let serveTimer = 0;
  let serveDir = -1;
  let lastCount = 4;
  let trail = [];
  let particles = [];
  let shake = { time: 0, dur: 0, mag: 0 };
  let flash = 0;
  let acc = 0;
  let lastT = performance.now();

  /* ---------- Audio ---------- */
  let audioCtx = null;

  function initAudio() {
    if (!soundOn) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (err) {
      return null;
    }
  }

  function tone(freq, dur, opts = {}) {
    if (!soundOn) return;
    const ac = initAudio();
    if (!ac) return;
    const { type = 'square', vol = 0.035, slide = null, delay = 0 } = opts;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  const sfx = {
    click() { tone(560, 0.04, { type: 'triangle', vol: 0.022 }); },
    count() { tone(620, 0.055, { vol: 0.026 }); },
    go() { tone(920, 0.09, { vol: 0.03 }); },
    paddle(freq) { tone(freq, 0.055, { vol: 0.036, slide: freq * 1.14 }); },
    wall() { tone(220, 0.045, { type: 'triangle', vol: 0.026 }); },
    score() {
      tone(250, 0.12, { vol: 0.034, slide: 135 });
      tone(180, 0.22, { vol: 0.03, slide: 90, delay: 0.1 });
    },
    win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.13, { vol: 0.032, delay: i * 0.11 })); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.032, delay: i * 0.13 })); },
  };

  /* ---------- UI sync ---------- */
  function syncModeUI() {
    const is1p = mode === '1p';
    leftName.textContent = is1p ? 'YOU' : 'PLAYER 1';
    leftHint.textContent = is1p ? 'W/S or ↑/↓' : 'W / S';
    rightName.textContent = is1p ? 'CPU' : 'PLAYER 2';
    rightHint.textContent = is1p ? DIFFICULTY[difficulty].label : '↑ / ↓';
    rightBadge.textContent = is1p ? 'CPU' : 'P2';

    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    diffButtons.forEach((btn) => {
      const active = btn.dataset.difficulty === difficulty;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    difficultyField.hidden = !is1p;
    touchHint.textContent = is1p ? 'Drag on the court to move' : 'Drag on your half to move';
  }

  function syncScores(bumpSide) {
    scoreLeftEl.textContent = String(scores.left);
    scoreRightEl.textContent = String(scores.right);
    finalLeft.textContent = String(scores.left);
    finalRight.textContent = String(scores.right);
    if (bumpSide) {
      const el = bumpSide === 'left' ? scoreLeftEl : scoreRightEl;
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }

  function syncOverlay() {
    const screen = state === 'menu' ? 'menu' : state === 'paused' ? 'pause' : state === 'gameover' ? 'result' : null;
    overlay.classList.toggle('is-active', Boolean(screen));
    overlay.dataset.screen = screen || 'game';
    Object.keys(panels).forEach((name) => {
      panels[name].hidden = name !== screen;
    });
  }

  function setState(next) {
    state = next;
    stage.dataset.state = next;
    syncOverlay();
  }

  function syncSoundUI() {
    const label = soundOn ? 'Mute sound' : 'Turn sound on';
    soundBtn.setAttribute('aria-pressed', String(soundOn));
    soundBtn.setAttribute('aria-label', label);
    soundBtn.title = `${label} (M)`;
    soundLabel.textContent = soundOn ? 'Sound on' : 'Sound off';
  }

  function blurActive() {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /* ---------- Input ---------- */
  function clearInput() {
    input.keys.clear();
    input.pointers.clear();
    input.touch.left.id = null;
    input.touch.left.y = null;
    input.touch.right.id = null;
    input.touch.right.y = null;
  }

  function toggleSound() {
    soundOn = !soundOn;
    syncSoundUI();
    if (soundOn) {
      initAudio();
      sfx.click();
    }
  }

  function keyboardAxis(side) {
    const k = input.keys;
    let up;
    let down;
    if (side === 'left') {
      up = k.has('KeyW') || (mode === '1p' && k.has('ArrowUp'));
      down = k.has('KeyS') || (mode === '1p' && k.has('ArrowDown'));
    } else {
      up = k.has('ArrowUp');
      down = k.has('ArrowDown');
    }
    return (down ? 1 : 0) - (up ? 1 : 0);
  }

  function movePaddle(side, axis, dt) {
    const p = paddles[side];
    const prev = p.y;
    if (axis !== 0) {
      p.y += axis * PADDLE.speed * dt;
    } else {
      const target = input.touch[side].y;
      if (target !== null) {
        const diff = target - (p.y + p.h / 2);
        p.y += clamp(diff, -PADDLE.speed * dt, PADDLE.speed * dt);
      }
    }
    p.y = clamp(p.y, TOP, BOTTOM);
    p.vy = dt > 0 ? (p.y - prev) / dt : 0;
  }

  function pointerWorld(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: W / 2, y: H / 2 };
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * W, 0, W),
      y: clamp(((e.clientY - rect.top) / rect.height) * H, TOP + PADDLE.h / 2, BOTTOM + PADDLE.h / 2),
    };
  }

  function refreshTouchSide(side) {
    let found = null;
    for (const [id, info] of input.pointers) {
      if (info.side === side && found === null) found = { id, y: info.y };
    }
    input.touch[side].id = found ? found.id : null;
    input.touch[side].y = found ? found.y : null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const pos = pointerWorld(e);
    const side = mode === '2p' && pos.x >= W / 2 ? 'right' : 'left';
    input.pointers.set(e.pointerId, { side, y: pos.y });
    input.touch[side].id = e.pointerId;
    input.touch[side].y = pos.y;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  canvas.addEventListener('pointermove', (e) => {
    const info = input.pointers.get(e.pointerId);
    if (!info) return;
    e.preventDefault();
    const pos = pointerWorld(e);
    info.y = pos.y;
    if (input.touch[info.side].id === e.pointerId) input.touch[info.side].y = pos.y;
  });

  function releasePointer(e) {
    const info = input.pointers.get(e.pointerId);
    if (!info) return;
    input.pointers.delete(e.pointerId);
    refreshTouchSide(info.side);
  }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
    canvas.addEventListener(evt, releasePointer);
  });

  const MOVE_CODES = new Set(['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS']);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const code = e.code;
    const active = document.activeElement;
    const onControl = active instanceof HTMLElement && ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName);

    if (MOVE_CODES.has(code)) {
      if (state === 'playing') {
        e.preventDefault();
        input.keys.add(code);
      }
      return;
    }
    if (code === 'KeyM') {
      if (!e.repeat) toggleSound();
      return;
    }
    if (code === 'KeyP' || code === 'Escape') {
      if (e.repeat) return;
      if (state === 'playing') {
        e.preventDefault();
        pauseGame();
      } else if (state === 'paused') {
        e.preventDefault();
        resumeGame();
      }
      return;
    }
    if (code === 'Enter' || code === 'Space') {
      if (onControl) return;
      if (e.repeat) return;
      if (state === 'menu' || state === 'gameover') {
        e.preventDefault();
        startMatch();
      } else if (state === 'paused') {
        e.preventDefault();
        resumeGame();
      } else if (state === 'playing' && code === 'Space') {
        e.preventDefault();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    input.keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    input.keys.clear();
    if (state === 'playing') pauseGame();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      input.keys.clear();
      if (state === 'playing') pauseGame();
    }
  });

  /* ---------- Match flow ---------- */
  function centerPaddles() {
    Object.values(paddles).forEach((p) => {
      p.y = (H - p.h) / 2;
      p.vy = 0;
    });
  }

  function resetBall(dir) {
    ball.x = W / 2;
    ball.y = H / 2;
    ball.vx = 0;
    ball.vy = 0;
    ball.speed = BALL.serveSpeed;
    ball.visible = true;
    serveTimer = 1.15;
    serveDir = dir;
    lastCount = 4;
    trail = [];
    ai.think = 0;
    ai.target = H / 2;
  }

  function launchBall() {
    const angle = rand(-0.42, 0.42);
    ball.vx = Math.cos(angle) * ball.speed * serveDir;
    ball.vy = Math.sin(angle) * ball.speed;
    serveTimer = 0;
    sfx.go();
  }

  function startMatch() {
    initAudio();
    sfx.click();
    blurActive();
    clearInput();

    scores.left = 0;
    scores.right = 0;
    syncScores();
    syncModeUI();

    particles = [];
    trail = [];
    flash = 0;
    shake = { time: 0, dur: 0, mag: 0 };
    acc = 0;
    centerPaddles();
    resetBall(-1);
    setState('playing');
  }

  function pauseGame() {
    if (state !== 'playing') return;
    clearInput();
    setState('paused');
  }

  function resumeGame() {
    if (state !== 'paused') return;
    initAudio();
    blurActive();
    acc = 0;
    setState('playing');
  }

  function goMenu() {
    if (state === 'menu') return;
    clearInput();
    sfx.click();
    blurActive();
    scores.left = 0;
    scores.right = 0;
    syncScores();
    centerPaddles();
    particles = [];
    trail = [];
    flash = 0;
    shake = { time: 0, dur: 0, mag: 0 };
    ball.visible = false;
    ball.vx = 0;
    ball.vy = 0;
    serveTimer = 0;
    setState('menu');
  }

  function finishMatch(winner) {
    const leftWon = winner === 'left';
    let title;
    let copy;
    if (mode === '1p') {
      title = leftWon ? 'YOU WIN' : 'CPU WINS';
      copy = leftWon ? 'Seven points, perfectly played.' : 'The machine takes this one. Run it back?';
    } else {
      title = leftWon ? 'PLAYER 1 WINS' : 'PLAYER 2 WINS';
      copy = leftWon ? 'Player 1 takes the match.' : 'Player 2 takes the match.';
    }

    resultTitle.textContent = title;
    resultTitle.classList.toggle('is-long', title.length > 8);
    resultCopy.textContent = copy;
    panels.result.dataset.winner = winner;

    ball.visible = false;
    ball.vx = 0;
    ball.vy = 0;
    serveTimer = 0;
    trail = [];
    spawnConfetti();
    if (leftWon || mode === '2p') sfx.win();
    else sfx.lose();
    setState('gameover');
  }

  function scorePoint(side) {
    if (side === 'left') scores.left += 1;
    else scores.right += 1;
    syncScores(side);

    const accent = side === 'left' ? COLORS.cyan : COLORS.pink;
    const ex = side === 'left' ? W - 8 : 8;
    spawnBurst(ex, clamp(ball.y, 12, H - 12), accent, 26, 330, true);
    addShake(6, 0.28);
    flash = 0.35;
    sfx.score();

    if (scores.left >= WIN_SCORE || scores.right >= WIN_SCORE) {
      finishMatch(side);
    } else {
      resetBall(side === 'left' ? 1 : -1);
    }
  }

  /* ---------- Simulation ---------- */
  function predictBallY(targetX) {
    if (ball.vx <= 0 || targetX <= ball.x) return ball.y;
    const t = (targetX - ball.x) / ball.vx;
    const raw = ball.y + ball.vy * t;
    const span = H - 2 * ball.r;
    let m = (raw - ball.r) % (2 * span);
    if (m < 0) m += 2 * span;
    return ball.r + (m > span ? 2 * span - m : m);
  }

  function updateAI(dt) {
    const p = paddles.right;
    const cfg = DIFFICULTY[difficulty];
    ai.think -= dt;

    if (ai.think <= 0) {
      ai.think = cfg.react;
      if (serveTimer > 0) {
        ai.target = H / 2;
      } else if (ball.vx > 0) {
        ai.target = predictBallY(p.x - ball.r) + rand(-cfg.error, cfg.error);
      } else {
        ai.target = H / 2 + (ball.y - H / 2) * 0.35;
      }
      ai.target = clamp(ai.target, TOP + p.h / 2, BOTTOM + p.h / 2);
    }

    const prev = p.y;
    const diff = ai.target - (p.y + p.h / 2);
    const maxStep = cfg.speed * dt;
    if (Math.abs(diff) > 5) p.y += clamp(diff, -maxStep, maxStep);
    p.y = clamp(p.y, TOP, BOTTOM);
    p.vy = dt > 0 ? (p.y - prev) / dt : 0;
  }

  function bounceFromPaddle(p, dir) {
    const rel = clamp((ball.y - (p.y + p.h / 2)) / (p.h / 2), -1, 1);
    const spin = clamp(p.vy / PADDLE.speed, -1, 1) * 0.12;
    const angle = clamp(rel * 0.92 + spin, -1, 1) * BALL.maxBounce;

    ball.speed = Math.min(ball.speed * BALL.speedUp, BALL.maxSpeed);
    ball.vx = Math.cos(angle) * ball.speed * dir;
    ball.vy = Math.sin(angle) * ball.speed;

    const freq = 330 + (ball.speed - BALL.serveSpeed) * 0.45;
    sfx.paddle(freq);
    spawnBurst(ball.x, ball.y, dir === 1 ? COLORS.cyan : COLORS.pink, 10, 260, false, dir);
  }

  function simulate(dt) {
    movePaddle('left', keyboardAxis('left'), dt);
    if (mode === '2p') movePaddle('right', keyboardAxis('right'), dt);
    else updateAI(dt);

    if (serveTimer > 0) {
      serveTimer -= dt;
      const n = Math.ceil(serveTimer / 0.4);
      if (n !== lastCount && n > 0) {
        lastCount = n;
        sfx.count();
      }
      if (serveTimer <= 0) launchBall();
      return;
    }

    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;

    if (ball.y - ball.r < 0) {
      ball.y = ball.r;
      ball.vy = Math.abs(ball.vy);
      onWallHit(true);
    } else if (ball.y + ball.r > H) {
      ball.y = H - ball.r;
      ball.vy = -Math.abs(ball.vy);
      onWallHit(false);
    }

    if (ball.vx < 0) {
      const p = paddles.left;
      if (
        ball.x - ball.r <= p.x + p.w &&
        ball.x + ball.r >= p.x &&
        ball.y + ball.r >= p.y &&
        ball.y - ball.r <= p.y + p.h
      ) {
        ball.x = p.x + p.w + ball.r;
        bounceFromPaddle(p, 1);
      }
    } else if (ball.vx > 0) {
      const p = paddles.right;
      if (
        ball.x + ball.r >= p.x &&
        ball.x - ball.r <= p.x + p.w &&
        ball.y + ball.r >= p.y &&
        ball.y - ball.r <= p.y + p.h
      ) {
        ball.x = p.x - ball.r;
        bounceFromPaddle(p, -1);
      }
    }

    if (ball.x + ball.r < 0) {
      scorePoint('right');
    } else if (ball.x - ball.r > W) {
      scorePoint('left');
    }
  }

  /* ---------- Effects ---------- */
  function addShake(mag, dur) {
    if (reducedMotion) return;
    shake = { time: dur, dur, mag };
  }

  function addParticle(p) {
    particles.push(p);
    if (particles.length > 360) particles.splice(0, particles.length - 360);
  }

  function spawnBurst(x, y, color, count, speed, wide, dir = 0) {
    for (let i = 0; i < count; i += 1) {
      let angle;
      if (wide) angle = rand(0, Math.PI * 2);
      else if (dir > 0) angle = rand(-1.25, 1.25);
      else angle = Math.PI + rand(-1.25, 1.25);
      const v = rand(speed * 0.3, speed);
      const life = rand(0.18, 0.4);
      addParticle({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life,
        maxLife: life,
        size: rand(1.6, 3.6),
        color: i % 4 === 0 ? '#ffffff' : color,
        gravity: 0,
        rot: 0,
        spin: 0,
      });
    }
  }

  function onWallHit(top) {
    sfx.wall();
    const y = top ? 2 : H - 2;
    const base = top ? Math.PI / 2 : -Math.PI / 2;
    for (let i = 0; i < 7; i += 1) {
      const angle = base + rand(-0.9, 0.9);
      const v = rand(50, 190);
      const life = rand(0.15, 0.3);
      addParticle({
        kind: 'spark',
        x: clamp(ball.x, 10, W - 10),
        y,
        vx: Math.cos(angle) * v,
        vy: -Math.sin(angle) * v,
        life,
        maxLife: life,
        size: rand(1.4, 2.8),
        color: COLORS.wall,
        gravity: 0,
        rot: 0,
        spin: 0,
      });
    }
  }

  function spawnConfetti() {
    const count = reducedMotion ? 24 : 110;
    for (let i = 0; i < count; i += 1) {
      const life = rand(1.6, 2.9);
      addParticle({
        kind: 'confetti',
        x: rand(0, W),
        y: rand(-60, 60),
        vx: rand(-90, 90),
        vy: rand(60, 280),
        life,
        maxLife: life,
        size: rand(5, 10),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        gravity: 420,
        drag: 0.7,
        rot: rand(0, Math.PI * 2),
        spin: rand(-9, 9),
      });
    }
  }

  function updateEffects(dt) {
    if (shake.time > 0) shake.time = Math.max(0, shake.time - dt);
    if (flash > 0) flash = Math.max(0, flash - dt * 1.8);

    if (state === 'playing' && serveTimer <= 0 && ball.visible) {
      trail.push({ x: ball.x, y: ball.y });
      if (trail.length > 18) trail.shift();
    }

    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      if (p.gravity) p.vy += p.gravity * dt;
      if (p.drag) {
        const f = Math.max(0, 1 - p.drag * dt);
        p.vx *= f;
        p.vy *= f;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
  }

  /* ---------- Rendering ---------- */
  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
  }

  function rr(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#081624');
    g.addColorStop(0.55, '#050e19');
    g.addColorStop(1, '#040911');
    ctx.fillStyle = g;
    ctx.fillRect(-24, -24, W + 48, H + 48);

    const rg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 470);
    rg.addColorStop(0, 'rgba(57, 180, 255, 0.1)');
    rg.addColorStop(0.5, 'rgba(40, 80, 160, 0.045)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    const lg = ctx.createLinearGradient(0, 0, 78, 0);
    lg.addColorStop(0, 'rgba(57, 240, 255, 0.17)');
    lg.addColorStop(1, 'rgba(57, 240, 255, 0)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, 78, H);

    const pg = ctx.createLinearGradient(W, 0, W - 78, 0);
    pg.addColorStop(0, 'rgba(255, 76, 163, 0.17)');
    pg.addColorStop(1, 'rgba(255, 76, 163, 0)');
    ctx.fillStyle = pg;
    ctx.fillRect(W - 78, 0, 78, H);

    ctx.strokeStyle = 'rgba(140, 200, 255, 0.035)';
    ctx.lineWidth = 1;
    for (let y = 60; y < H; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  }

  function drawCourt() {
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([12, 16]);
    ctx.moveTo(W / 2, 24);
    ctx.lineTo(W / 2, H - 24);
    ctx.strokeStyle = 'rgba(170, 220, 255, 0.18)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 72, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(170, 220, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(170, 220, 255, 0.28)';
    ctx.fill();

    const inset = 24;
    const len = 36;
    const corners = [
      [inset, inset, 1, 1],
      [W - inset, inset, -1, 1],
      [inset, H - inset, 1, -1],
      [W - inset, H - inset, -1, -1],
    ];
    ctx.strokeStyle = 'rgba(180, 225, 255, 0.22)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    corners.forEach(([x, y, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(x + dx * len, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * len);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawTrail() {
    if (trail.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < trail.length; i += 1) {
      const t = i / trail.length;
      const a = trail[i - 1];
      const b = trail[i];
      ctx.strokeStyle = `rgba(140, 245, 255, ${(0.26 * t).toFixed(3)})`;
      ctx.lineWidth = ball.r * 1.55 * t;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPaddles() {
    const sides = [
      [paddles.left, COLORS.cyan, '#d6fdff'],
      [paddles.right, COLORS.pink, '#ffe1ef'],
    ];
    sides.forEach(([p, color, light]) => {
      const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
      grad.addColorStop(0, light);
      grad.addColorStop(0.55, color);
      grad.addColorStop(1, color);
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 26;
      ctx.fillStyle = grad;
      rr(ctx, p.x, p.y, p.w, p.h, 8);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
      rr(ctx, p.x + 3.5, p.y + 8, p.w - 7, p.h - 16, 4);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawBall(time) {
    const pulse = serveTimer > 0 ? 1 + 0.1 * Math.sin(time * 8) : 1;
    ctx.save();
    ctx.shadowColor = 'rgba(120, 235, 255, 0.95)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.r * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(180, 250, 255, 0.75)';
    ctx.beginPath();
    ctx.arc(ball.x - 2.5, ball.y - 2.5, ball.r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    particles.forEach((p) => {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.kind === 'confetti') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.35 + 0.65 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.restore();
  }

  function drawServeCountdown() {
    const n = clamp(Math.ceil(serveTimer / 0.4), 1, 3);
    const frac = (serveTimer / 0.4) % 1;
    const scale = 1 + 0.1 * frac;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#f2fbff';
    ctx.shadowColor = 'rgba(57, 242, 255, 0.8)';
    ctx.shadowBlur = 24;
    ctx.font = `${Math.round(64 * scale)}px "Press Start 2P", monospace`;
    ctx.fillText(String(n), W / 2, H / 2 - 94);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.62;
    ctx.font = '700 11px "Space Grotesk", system-ui, sans-serif';
    ctx.fillStyle = '#a9d6ea';
    ctx.fillText('G E T   R E A D Y', W / 2, H / 2 - 38);
    ctx.restore();
  }

  function draw(time) {
    const sx = canvas.width / W;
    const sy = canvas.height / H;
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.globalAlpha = 1;

    ctx.save();
    if (shake.time > 0 && shake.dur > 0) {
      const f = shake.time / shake.dur;
      const m = shake.mag * f * f;
      ctx.translate(rand(-m, m), rand(-m, m));
    }

    drawBackground();
    drawCourt();
    drawTrail();
    drawPaddles();
    if (ball.visible) drawBall(time);
    drawParticles();
    if (state === 'playing' && serveTimer > 0) drawServeCountdown();
    ctx.restore();

    if (flash > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.35, flash * 0.5).toFixed(3)})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }

  /* ---------- Main loop ---------- */
  function frame(ts) {
    requestAnimationFrame(frame);
    const dt = clamp((ts - lastT) / 1000, 0, 0.1);
    lastT = ts;

    if (state === 'playing') {
      acc += dt;
      while (acc >= STEP) {
        simulate(STEP);
        acc -= STEP;
        if (state !== 'playing') {
          acc = 0;
          break;
        }
      }
    } else {
      acc = 0;
    }

    updateEffects(dt);
    draw(ts / 1000);
  }

  /* ---------- Wiring ---------- */
  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (mode === btn.dataset.mode) return;
      mode = btn.dataset.mode;
      sfx.click();
      syncModeUI();
    });
  });

  diffButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (difficulty === btn.dataset.difficulty) return;
      difficulty = btn.dataset.difficulty;
      sfx.click();
      syncModeUI();
    });
  });

  soundBtn.addEventListener('click', toggleSound);
  pauseBtn.addEventListener('click', pauseGame);
  startBtn.addEventListener('click', startMatch);
  resumeBtn.addEventListener('click', resumeGame);
  restartBtn.addEventListener('click', startMatch);
  quitBtn.addEventListener('click', goMenu);
  againBtn.addEventListener('click', startMatch);
  changeModeBtn.addEventListener('click', goMenu);
  brandLink.addEventListener('click', (e) => {
    e.preventDefault();
    goMenu();
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  });

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resizeCanvas).observe(canvas);
  }
  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', resizeCanvas);

  /* ---------- Boot ---------- */
  syncModeUI();
  syncScores();
  syncSoundUI();
  centerPaddles();
  resizeCanvas();
  setState('menu');
  requestAnimationFrame(frame);
})();

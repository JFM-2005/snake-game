(() => {
  const canvas = document.getElementById('gameCanvas');
  const boardWrap = document.getElementById('boardWrap');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const highScoreEl = document.getElementById('highScore');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayMessage = document.getElementById('overlayMessage');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const restartBtn = document.getElementById('restartBtn');

  const GRID = 20;
  const TICK_MS = 120;
  const HIGH_SCORE_KEY = 'snake_high_score';
  const PARTICLE_BOUNCE = 0.72;

  let dpr = 1;
  let BASE_SIZE = 640;
  let CELL = BASE_SIZE / GRID;

  const COLORS = {
    grid: '#1e2a3a',
    board: '#1a2332',
    snakeHead: '#5eead4',
    snakeHeadLight: '#99f6e4',
    snakeBody: '#3dd68c',
    snakeBodyAlt: '#34d399',
    snakeBodyDark: '#2bb87a',
    food: '#f87171',
    foodLight: '#fca5a5',
    foodGlow: 'rgba(248, 113, 113, 0.55)',
    eye: '#0f1419',
    eyeShine: '#ffffff',
  };

  let snake = [];
  let prevSnake = [];
  let direction = { x: 1, y: 0 };
  let nextDirection = { x: 1, y: 0 };
  let food = { x: 0, y: 0 };
  let score = 0;
  let highScore = Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0;
  let animId = null;
  let state = 'idle';
  let lastTickTime = 0;
  let tickAccumulator = 0;
  let moveProgress = 0;
  let animTime = 0;
  let foodSpawnTime = 0;
  let eatEffects = [];
  let lastFrameTime = 0;

  const EXPRESSION_DURATION = {
    blink: 140,
    tongue: 420,
    happy: 900,
    surprised: 600,
    sleepy: 1100,
    eat: 850,
  };

  const IDLE_EXPRESSION_POOL = [
    { type: 'blink', weight: 3 },
    { type: 'tongue', weight: 2 },
    { type: 'happy', weight: 3 },
    { type: 'surprised', weight: 1 },
    { type: 'sleepy', weight: 2 },
  ];

  let currentExpression = 'normal';
  let expressionStart = 0;
  let nextIdleExpressionTime = 0;

  highScoreEl.textContent = highScore;

  function randBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function scheduleNextIdleExpression(fromTime, extraDelay = 0) {
    nextIdleExpressionTime = fromTime + extraDelay + randBetween(5000, 9500);
  }

  function pickIdleExpression() {
    const total = IDLE_EXPRESSION_POOL.reduce((s, e) => s + e.weight, 0);
    let roll = Math.random() * total;
    for (const item of IDLE_EXPRESSION_POOL) {
      roll -= item.weight;
      if (roll <= 0) return item.type;
    }
    return 'blink';
  }

  function setExpression(type) {
    currentExpression = type;
    expressionStart = animTime;
  }

  function triggerEatExpression() {
    setExpression('eat');
    scheduleNextIdleExpression(animTime, EXPRESSION_DURATION.eat + randBetween(1500, 3000));
  }

  function updateExpressions() {
    if (currentExpression !== 'normal') {
      const duration = EXPRESSION_DURATION[currentExpression] || 0;
      if (animTime - expressionStart >= duration) {
        currentExpression = 'normal';
      }
      return;
    }

    if (state !== 'running') return;
    if (animTime < nextIdleExpressionTime) return;

    setExpression(pickIdleExpression());
    scheduleNextIdleExpression(animTime, EXPRESSION_DURATION[currentExpression]);
  }

  function getFaceLayout(cx, cy) {
    const eyeOffset = CELL * 0.17;
    const eyeSize = CELL * 0.085;
    let ex1; let ey1; let ex2; let ey2; let mx; let my; let fx; let fy;

    if (direction.x === 1) {
      ex1 = cx + eyeOffset; ey1 = cy - eyeOffset;
      ex2 = cx + eyeOffset; ey2 = cy + eyeOffset;
      mx = cx + CELL * 0.2; my = cy;
      fx = cx + CELL * 0.34; fy = cy;
    } else if (direction.x === -1) {
      ex1 = cx - eyeOffset; ey1 = cy - eyeOffset;
      ex2 = cx - eyeOffset; ey2 = cy + eyeOffset;
      mx = cx - CELL * 0.2; my = cy;
      fx = cx - CELL * 0.34; fy = cy;
    } else if (direction.y === -1) {
      ex1 = cx - eyeOffset; ey1 = cy - eyeOffset;
      ex2 = cx + eyeOffset; ey2 = cy - eyeOffset;
      mx = cx; my = cy - CELL * 0.2;
      fx = cx; fy = cy - CELL * 0.34;
    } else {
      ex1 = cx - eyeOffset; ey1 = cy + eyeOffset;
      ex2 = cx + eyeOffset; ey2 = cy + eyeOffset;
      mx = cx; my = cy + CELL * 0.2;
      fx = cx; fy = cy + CELL * 0.34;
    }

    return { ex1, ey1, ex2, ey2, mx, my, fx, fy, eyeSize };
  }

  function drawEyeShine(ex, ey, size, show = true) {
    if (!show) return;
    ctx.fillStyle = COLORS.eyeShine;
    ctx.beginPath();
    ctx.arc(ex + size * 0.2, ey - size * 0.2, size * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRoundEyes(layout, scale = 1, showShine = true) {
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    const r = eyeSize * scale;
    ctx.fillStyle = COLORS.eye;
    ctx.beginPath();
    ctx.arc(ex1, ey1, r, 0, Math.PI * 2);
    ctx.arc(ex2, ey2, r, 0, Math.PI * 2);
    ctx.fill();
    drawEyeShine(ex1, ey1, r, showShine);
    drawEyeShine(ex2, ey2, r, showShine);
  }

  function drawBlinkEyes(layout) {
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    ctx.strokeStyle = COLORS.eye;
    ctx.lineWidth = Math.max(1.5, eyeSize * 0.35);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex1 - eyeSize, ey1);
    ctx.lineTo(ex1 + eyeSize, ey1);
    ctx.moveTo(ex2 - eyeSize, ey2);
    ctx.lineTo(ex2 + eyeSize, ey2);
    ctx.stroke();
  }

  function drawHappyEyes(layout) {
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    ctx.strokeStyle = COLORS.eye;
    ctx.lineWidth = Math.max(1.5, eyeSize * 0.38);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(ex1, ey1 + eyeSize * 0.15, eyeSize * 0.75, Math.PI + 0.3, -0.3);
    ctx.arc(ex2, ey2 + eyeSize * 0.15, eyeSize * 0.75, Math.PI + 0.3, -0.3);
    ctx.stroke();
  }

  function drawSurprisedEyes(layout) {
    drawRoundEyes(layout, 1.25, true);
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    ctx.strokeStyle = COLORS.eye;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(ex1, ey1, eyeSize * 1.35, 0, Math.PI * 2);
    ctx.arc(ex2, ey2, eyeSize * 1.35, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawSleepyEyes(layout) {
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    ctx.fillStyle = COLORS.eye;
    ctx.beginPath();
    ctx.ellipse(ex1, ey1 + eyeSize * 0.1, eyeSize, eyeSize * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(ex2, ey2 + eyeSize * 0.1, eyeSize, eyeSize * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = COLORS.snakeHead;
    ctx.beginPath();
    ctx.ellipse(ex1, ey1 - eyeSize * 0.05, eyeSize * 1.05, eyeSize * 0.55, 0, Math.PI, Math.PI * 2);
    ctx.ellipse(ex2, ey2 - eyeSize * 0.05, eyeSize * 1.05, eyeSize * 0.55, 0, Math.PI, Math.PI * 2);
    ctx.fill();
  }

  function drawEatEyes(layout) {
    const { ex1, ey1, ex2, ey2, eyeSize } = layout;
    const t = Math.min(1, (animTime - expressionStart) / EXPRESSION_DURATION.eat);
    const sparkle = 0.6 + Math.sin(t * Math.PI * 4) * 0.4;

    drawRoundEyes(layout, 1.15, false);

    ctx.save();
    ctx.globalAlpha = sparkle;
    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;

    [[ex1, ey1], [ex2, ey2]].forEach(([ex, ey]) => {
      const s = eyeSize * 0.55;
      ctx.beginPath();
      ctx.moveTo(ex, ey - s);
      ctx.lineTo(ex, ey + s);
      ctx.moveTo(ex - s, ey);
      ctx.lineTo(ex + s, ey);
      ctx.moveTo(ex - s * 0.7, ey - s * 0.7);
      ctx.lineTo(ex + s * 0.7, ey + s * 0.7);
      ctx.moveTo(ex + s * 0.7, ey - s * 0.7);
      ctx.lineTo(ex - s * 0.7, ey + s * 0.7);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawSmile(mx, my, width) {
    ctx.strokeStyle = COLORS.eye;
    ctx.lineWidth = Math.max(1.5, CELL * 0.025);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (direction.x !== 0) {
      ctx.arc(mx, my, width, direction.x > 0 ? 0.3 : Math.PI + 0.3, direction.x > 0 ? Math.PI - 0.3 : -0.3);
    } else {
      ctx.arc(mx, my, width, direction.y > 0 ? 0.3 : Math.PI + 0.3, direction.y > 0 ? Math.PI - 0.3 : -0.3);
    }
    ctx.stroke();
  }

  function drawOpenMouth(mx, my, openAmount) {
    const w = CELL * 0.14 * openAmount;
    const h = CELL * 0.1 * openAmount;
    ctx.fillStyle = '#0f1419';
    ctx.beginPath();
    ctx.ellipse(mx, my, w, h, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.ellipse(mx, my + h * 0.35, w * 0.85, h * 0.45, 0, 0, Math.PI);
    ctx.fill();
  }

  function drawBlush(cx, cy, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#fb7185';
    const r = CELL * 0.09;
    const offset = CELL * 0.22;
    if (direction.x !== 0) {
      ctx.beginPath();
      ctx.ellipse(cx, cy - offset, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.ellipse(cx, cy + offset, r, r * 0.65, 0, 0, Math.PI * 2);
    } else {
      ctx.beginPath();
      ctx.ellipse(cx - offset, cy, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + offset, cy, r, r * 0.65, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  function drawTongue(fx, fy) {
    const t = Math.min(1, (animTime - expressionStart) / EXPRESSION_DURATION.tongue);
    const ease = Math.sin(t * Math.PI);
    const len = CELL * 0.24 * ease;
    const fork = CELL * 0.07 * ease;

    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = Math.max(2, CELL * 0.028);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let tipX = fx;
    let tipY = fy;
    if (direction.x === 1) tipX += len;
    else if (direction.x === -1) tipX -= len;
    else if (direction.y === -1) tipY -= len;
    else tipY += len;

    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.beginPath();
    if (direction.x !== 0) {
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + (direction.x > 0 ? fork * 0.3 : -fork * 0.3), tipY - fork);
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + (direction.x > 0 ? fork * 0.3 : -fork * 0.3), tipY + fork);
    } else {
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - fork, tipY + (direction.y > 0 ? fork * 0.3 : -fork * 0.3));
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX + fork, tipY + (direction.y > 0 ? fork * 0.3 : -fork * 0.3));
    }
    ctx.stroke();
  }

  function drawSnakeFace(cx, cy) {
    const layout = getFaceLayout(cx, cy);
    const { mx, my, fx, fy, eyeSize } = layout;
    const expr = currentExpression;

    if (expr === 'blink') {
      drawBlinkEyes(layout);
    } else if (expr === 'happy') {
      drawHappyEyes(layout);
      drawSmile(mx, my, eyeSize * 1.1);
    } else if (expr === 'surprised') {
      drawSurprisedEyes(layout);
      drawOpenMouth(mx, my, 0.7);
    } else if (expr === 'sleepy') {
      drawSleepyEyes(layout);
    } else if (expr === 'eat') {
      const t = Math.min(1, (animTime - expressionStart) / EXPRESSION_DURATION.eat);
      const munch = 0.75 + Math.abs(Math.sin(t * Math.PI * 3)) * 0.25;
      drawEatEyes(layout);
      drawOpenMouth(mx, my, munch);
      drawBlush(cx, cy, 0.45 + Math.sin(t * Math.PI) * 0.2);
      drawSmile(mx, my + CELL * 0.04, eyeSize * 0.85);
    } else if (expr === 'tongue') {
      drawRoundEyes(layout, 1, true);
      drawTongue(fx, fy);
    } else {
      drawRoundEyes(layout, 1, true);
    }
  }

  function setupCanvas() {
    const rect = boardWrap.getBoundingClientRect();
    BASE_SIZE = Math.max(320, Math.floor(Math.min(rect.width, rect.height)));
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = BASE_SIZE * dpr;
    canvas.height = BASE_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    CELL = BASE_SIZE / GRID;
  }

  function cloneSnake(s) {
    return s.map((seg) => ({ x: seg.x, y: seg.y }));
  }

  function initSnake() {
    const mid = Math.floor(GRID / 2);
    snake = [
      { x: mid - 1, y: mid },
      { x: mid - 2, y: mid },
      { x: mid - 3, y: mid },
    ];
    prevSnake = cloneSnake(snake);
    direction = { x: 1, y: 0 };
    nextDirection = { x: 1, y: 0 };
    moveProgress = 1;
  }

  function randomFood() {
    const empty = [];
    for (let x = 0; x < GRID; x++) {
      for (let y = 0; y < GRID; y++) {
        if (!snake.some((s) => s.x === x && s.y === y)) {
          empty.push({ x, y });
        }
      }
    }

    if (empty.length === 0) return false;

    food = empty[Math.floor(Math.random() * empty.length)];
    foodSpawnTime = animTime;
    return true;
  }

  function hitsSelf(head) {
    for (let i = 1; i < snake.length - 1; i++) {
      if (snake[i].x === head.x && snake[i].y === head.y) {
        return true;
      }
    }
    return false;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  }

  function getSegmentPos(index) {
    const t = moveProgress;
    const curr = snake[index];
    if (!curr) return { x: 0, y: 0 };

    let from = curr;
    if (index < prevSnake.length) {
      from = prevSnake[index];
    } else if (index === snake.length - 1 && prevSnake.length > 0) {
      from = prevSnake[prevSnake.length - 1];
    }

    return {
      x: lerp(from.x, curr.x, t),
      y: lerp(from.y, curr.y, t),
    };
  }

  function getTailGrowScale(index) {
    if (index !== snake.length - 1) return 1;
    if (snake.length <= prevSnake.length) return 1;
    return Math.max(0.01, easeOutBack(Math.min(moveProgress * 1.2, 1)));
  }

  function drawGrid() {
    ctx.fillStyle = COLORS.board;
    ctx.fillRect(0, 0, BASE_SIZE, BASE_SIZE);

    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i <= GRID; i++) {
      const p = i * CELL;
      ctx.beginPath();
      ctx.moveTo(p + 0.5, 0);
      ctx.lineTo(p + 0.5, BASE_SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p + 0.5);
      ctx.lineTo(BASE_SIZE, p + 0.5);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawRoundedRect(x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawGradientSegment(x, y, size, colorA, colorB, isHead, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    const grad = ctx.createRadialGradient(
      x + size * 0.35, y + size * 0.35, size * 0.1,
      x + size * 0.5, y + size * 0.5, size * 0.75,
    );
    grad.addColorStop(0, colorA);
    grad.addColorStop(1, colorB);
    ctx.fillStyle = grad;
    drawRoundedRect(x, y, size, size, size * (isHead ? 0.38 : 0.32));
    ctx.fill();
    ctx.restore();
  }

  function drawFood() {
    const spawnAge = animTime - foodSpawnTime;
    const spawnScale = Math.min(1, easeOutBack(Math.min(spawnAge / 350, 1)));
    const pulse = 1 + Math.sin(animTime * 0.005) * 0.08;
    const breathe = 1 + Math.sin(animTime * 0.003 + 1.2) * 0.04;
    const scale = spawnScale * pulse * breathe;

    const cx = food.x * CELL + CELL / 2;
    const cy = food.y * CELL + CELL / 2;
    const baseSize = CELL * 0.62 * scale;
    const bob = Math.sin(animTime * 0.004) * CELL * 0.04;

    ctx.save();
    ctx.translate(cx, cy + bob);
    ctx.rotate(Math.sin(animTime * 0.002) * 0.12);

    const glowSize = baseSize * 1.8;
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, glowSize);
    glow.addColorStop(0, `rgba(248, 113, 113, ${0.35 + Math.sin(animTime * 0.006) * 0.15})`);
    glow.addColorStop(1, 'rgba(248, 113, 113, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowSize, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = COLORS.foodGlow;
    ctx.shadowBlur = 14 + Math.sin(animTime * 0.007) * 6;
    drawGradientSegment(-baseSize / 2, -baseSize / 2, baseSize, COLORS.foodLight, COLORS.food, true);
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-baseSize * 0.12, -baseSize * 0.18, baseSize * 0.12, baseSize * 0.08, -0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function updateEatEffects(dt) {
    eatEffects = eatEffects.filter((fx) => {
      const age = animTime - fx.start;
      if (age >= fx.duration) return false;

      const lifeRatio = age / fx.duration;
      const dragFactor = Math.pow(fx.drag, dt / 16.67);
      const boardMax = BASE_SIZE;
      const bounce = fx.bounce ?? PARTICLE_BOUNCE;

      fx.particles.forEach((p) => {
        p.vx *= dragFactor;
        p.vy *= dragFactor;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.vr * dt;

        p.size = p.initialSize * (1 - lifeRatio * 0.92);
        p.alpha = (1 - lifeRatio ** 1.25) * p.baseAlpha;

        const r = Math.max(p.size, 0.5);
        if (p.x < r) {
          p.x = r;
          p.vx = Math.abs(p.vx) * bounce;
        } else if (p.x > boardMax - r) {
          p.x = boardMax - r;
          p.vx = -Math.abs(p.vx) * bounce;
        }
        if (p.y < r) {
          p.y = r;
          p.vy = Math.abs(p.vy) * bounce;
        } else if (p.y > boardMax - r) {
          p.y = boardMax - r;
          p.vy = -Math.abs(p.vy) * bounce;
        }
      });

      return true;
    });
  }

  function drawEatEffects() {
    eatEffects.forEach((fx) => {
      fx.particles.forEach((p) => {
        if (p.alpha <= 0.01) return;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;

        if (p.shape === 'rect') {
          ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(p.size, 0.5), 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      });
    });
  }

  function getScatterProfile(snakeLength) {
    const extra = Math.max(0, snakeLength - 3);
    const scatterForce = 1 + extra * 0.11;
    return {
      force: scatterForce,
      count: Math.min(6 + Math.floor(snakeLength * 1.0), 24),
      duration: 650 + snakeLength * 35,
      speed: CELL * (0.0045 + scatterForce * 0.0042),
      spread: 0.22 + scatterForce * 0.14,
      sizeMul: 0.82 + scatterForce * 0.12,
      drag: 0.992 - Math.min(extra * 0.0012, 0.035),
      bounce: Math.min(PARTICLE_BOUNCE + extra * 0.008, 0.88),
    };
  }

  function spawnEatEffect(gridX, gridY, eatDirection, snakeLength) {
    const cx = gridX * CELL + CELL / 2;
    const cy = gridY * CELL + CELL / 2;

    const perpDx = -eatDirection.y;
    const perpDy = eatDirection.x;

    const profile = getScatterProfile(snakeLength);

    const particles = Array.from({ length: profile.count }, (_, i) => {
      const forward = 0.72 + Math.random() * 0.28;
      const lateral = (Math.random() - 0.5) * 2 * profile.spread;
      const speedJitter = 0.68 + Math.random() * 0.62;
      const speed = profile.speed * speedJitter * profile.force * (0.86 + (i / profile.count) * 0.28);

      const dirX = eatDirection.x * forward + perpDx * lateral;
      const dirY = eatDirection.y * forward + perpDy * lateral;
      const dirLen = Math.hypot(dirX, dirY) || 1;

      const spawnOffset = CELL * (0.08 + profile.force * 0.03);
      const particleSize = CELL * (0.04 + Math.random() * 0.065) * profile.sizeMul;

      return {
        x: cx + eatDirection.x * spawnOffset + (Math.random() - 0.5) * CELL * 0.12,
        y: cy + eatDirection.y * spawnOffset + (Math.random() - 0.5) * CELL * 0.12,
        vx: (dirX / dirLen) * speed,
        vy: (dirY / dirLen) * speed,
        vr: (Math.random() - 0.5) * 0.012 * profile.force,
        rotation: Math.random() * Math.PI * 2,
        initialSize: particleSize,
        size: particleSize,
        baseAlpha: 0.75 + Math.random() * 0.25,
        alpha: 1,
        color: Math.random() > 0.45 ? COLORS.food : COLORS.foodLight,
        shape: Math.random() > 0.55 ? 'circle' : 'rect',
      };
    });

    eatEffects.push({
      start: animTime,
      duration: profile.duration,
      drag: profile.drag,
      bounce: profile.bounce,
      particles,
    });
    if (eatEffects.length > 4) {
      eatEffects.shift();
    }
  }

  function drawBodySegment(pos, i, total, alpha = 1, sizeScale = 1) {
    const isHead = i === 0;
    const tailFactor = i / Math.max(total - 1, 1);
    const waveAmp = CELL * 0.025 * (1 - tailFactor * 0.85);
    const wave = Math.sin(animTime * 0.01 - i * 0.45) * waveAmp;

    let px = wave;
    let py = 0;
    if (Math.abs(direction.y) > 0) {
      px = 0;
      py = wave;
    }

    const padding = isHead ? CELL * 0.07 : CELL * 0.11;
    const x = pos.x * CELL + padding + px;
    const y = pos.y * CELL + padding + py;
    const size = (CELL - padding * 2) * sizeScale;

    let colorA;
    let colorB;
    if (isHead) {
      colorA = COLORS.snakeHeadLight;
      colorB = COLORS.snakeHead;
    } else if (i % 2 === 0) {
      colorA = COLORS.snakeBody;
      colorB = COLORS.snakeBodyDark;
    } else {
      colorA = COLORS.snakeBodyAlt;
      colorB = COLORS.snakeBodyDark;
    }

    if (isHead) {
      ctx.shadowColor = 'rgba(94, 234, 212, 0.45)';
      ctx.shadowBlur = 10;
    }
    drawGradientSegment(x, y, size, colorA, colorB, isHead, alpha);
    ctx.shadowBlur = 0;
  }

  function drawSnake() {
    const total = snake.length;

    for (let i = total - 1; i >= 0; i--) {
      const pos = getSegmentPos(i);
      const sizeScale = getTailGrowScale(i);
      drawBodySegment(pos, i, total, 1, sizeScale);
    }

    const head = getSegmentPos(0);
    const cx = head.x * CELL + CELL / 2;
    const cy = head.y * CELL + CELL / 2;
    drawSnakeFace(cx, cy);
  }

  function render() {
    drawGrid();
    drawFood();
    drawSnake();
    drawEatEffects();
  }

  function tick() {
    if (state !== 'running') return;

    prevSnake = cloneSnake(snake);
    moveProgress = 0;
    lastTickTime = performance.now();

    direction = { ...nextDirection };

    const head = {
      x: snake[0].x + direction.x,
      y: snake[0].y + direction.y,
    };

    if (
      head.x < 0 || head.x >= GRID ||
      head.y < 0 || head.y >= GRID ||
      hitsSelf(head)
    ) {
      gameOver();
      return;
    }

    snake.unshift(head);

    if (head.x === food.x && head.y === food.y) {
      score += 10;
      scoreEl.textContent = score;
      if (score > highScore) {
        highScore = score;
        highScoreEl.textContent = highScore;
        localStorage.setItem(HIGH_SCORE_KEY, highScore);
      }
      spawnEatEffect(food.x, food.y, { ...direction }, snake.length);
      triggerEatExpression();
      if (!randomFood()) {
        state = 'gameover';
        pauseBtn.disabled = true;
        showOverlay('恭喜通关', `得分：${score}`, true);
      }
    } else {
      snake.pop();
    }
  }

  function animationLoop(now) {
    const dt = lastFrameTime ? Math.min(now - lastFrameTime, 32) : 16.67;
    lastFrameTime = now;
    animTime = now;
    updateExpressions();
    updateEatEffects(dt);

    if (state === 'running') {
      tickAccumulator += dt;
      if (tickAccumulator >= TICK_MS) {
        tickAccumulator -= TICK_MS;
        tick();
      }
      if (lastTickTime > 0) {
        moveProgress = Math.min(1, (now - lastTickTime) / TICK_MS);
      }
    }

    render();
    animId = requestAnimationFrame(animationLoop);
  }

  function showOverlay(title, message, showBtn = true) {
    overlayTitle.textContent = title;
    overlayMessage.textContent = message;
    startBtn.textContent = title === '恭喜通关' || state === 'gameover' ? '再来一局' : '开始游戏';
    startBtn.style.display = showBtn ? 'inline-block' : 'none';
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function resetTickTiming() {
    lastTickTime = performance.now();
    tickAccumulator = 0;
    moveProgress = 0;
  }

  function startAnimLoop() {
    if (animId === null) {
      animId = requestAnimationFrame(animationLoop);
    }
  }

  function startGame() {
    score = 0;
    scoreEl.textContent = score;
    eatEffects = [];
    currentExpression = 'normal';
    scheduleNextIdleExpression(performance.now(), randBetween(3000, 5000));
    initSnake();
    randomFood();
    state = 'running';
    hideOverlay();
    pauseBtn.disabled = false;
    restartBtn.disabled = false;
    pauseBtn.textContent = '暂停';
    resetTickTiming();
    startAnimLoop();
  }

  function togglePause() {
    if (state === 'running') {
      state = 'paused';
      pauseBtn.textContent = '继续';
      showOverlay('已暂停', '按空格或点击继续', false);
    } else if (state === 'paused') {
      state = 'running';
      hideOverlay();
      pauseBtn.textContent = '暂停';
      lastTickTime = performance.now() - moveProgress * TICK_MS;
      tickAccumulator = 0;
    }
  }

  function gameOver() {
    state = 'gameover';
    moveProgress = 1;
    tickAccumulator = 0;
    pauseBtn.disabled = true;
    showOverlay('游戏结束', `得分：${score}`, true);
  }

  function restartGame() {
    startGame();
  }

  function setDirection(nx, ny) {
    if (state !== 'running' && state !== 'paused') return;
    if (nx === -nextDirection.x && ny === -nextDirection.y) return;
    nextDirection = { x: nx, y: ny };
  }

  document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();

    if (key === ' ' || key === 'spacebar') {
      e.preventDefault();
      if (state === 'idle' || state === 'gameover') startGame();
      else togglePause();
      return;
    }

    if (state !== 'running' && state !== 'paused') return;

    switch (key) {
      case 'w': setDirection(0, -1); break;
      case 's': setDirection(0, 1); break;
      case 'a': setDirection(-1, 0); break;
      case 'd': setDirection(1, 0); break;
      default: return;
    }
    e.preventDefault();
  });

  startBtn.addEventListener('click', () => {
    if (state === 'idle' || state === 'gameover') startGame();
    else if (state === 'paused') togglePause();
  });

  pauseBtn.addEventListener('click', togglePause);
  restartBtn.addEventListener('click', restartGame);

  const resizeObserver = new ResizeObserver(() => setupCanvas());
  resizeObserver.observe(boardWrap);
  window.addEventListener('resize', setupCanvas);

  setupCanvas();
  initSnake();
  randomFood();
  scheduleNextIdleExpression(0, randBetween(2000, 4000));
  startAnimLoop();
  showOverlay('准备开始', '按空格或点击开始');
})();

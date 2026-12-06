const STAR_COUNT = 1800;
const TWO_PI = Math.PI * 2;

function random01(seed) {
  let value = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  value ^= value >>> 13;
  value = Math.imul(value, 0xc2b2ae35);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

function createStar(index, width, height) {
  const lane = random01(index * 7 + 1) < 0.68;
  const x = random01(index * 11 + 2) * width;
  const spread = lane ? 0.08 : 0.50;
  const y = height * (0.5 + (random01(index * 13 + 3) - 0.5) * spread);
  const warm = random01(index * 17 + 4);
  return {
    x,
    y,
    radius: 0.35 + random01(index * 19 + 5) * 1.05,
    alpha: 0.12 + random01(index * 23 + 6) * (lane ? 0.52 : 0.28),
    color: warm > 0.82 ? '255,220,190' : warm > 0.46 ? '185,205,255' : '220,230,255'
  };
}

function drawNebula(ctx, width, height) {
  const centerY = height * 0.5;
  const band = ctx.createLinearGradient(0, height * 0.18, 0, height * 0.82);
  band.addColorStop(0, 'rgba(16,26,52,0)');
  band.addColorStop(0.28, 'rgba(24,33,68,0.035)');
  band.addColorStop(0.46, 'rgba(58,44,96,0.11)');
  band.addColorStop(0.53, 'rgba(34,45,82,0.13)');
  band.addColorStop(0.72, 'rgba(19,33,61,0.035)');
  band.addColorStop(1, 'rgba(12,19,38,0)');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, width, height);

  const clouds = [
    [0.24, 0.48, 0.22, 'rgba(77,45,100,0.12)'],
    [0.51, 0.53, 0.18, 'rgba(40,71,112,0.10)'],
    [0.78, 0.46, 0.24, 'rgba(83,53,115,0.09)']
  ];
  for (const [x, y, radius, color] of clouds) {
    const r = Math.min(width, height) * radius;
    const glow = ctx.createRadialGradient(width * x, height * y, 1, width * x, height * y, r);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(10,18,38,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(width * x - r, height * y - r, r * 2, r * 2);
  }
}

function renderSky(canvas, width, height) {
  const ctx = canvas.getContext('2d');
  canvas.width = width;
  canvas.height = height;
  ctx.fillStyle = '#02030a';
  ctx.fillRect(0, 0, width, height);
  drawNebula(ctx, width, height);

  for (let index = 0; index < STAR_COUNT; index++) {
    const star = createStar(index, width, height);
    ctx.globalAlpha = star.alpha;
    ctx.fillStyle = `rgb(${star.color})`;
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.radius, 0, TWO_PI);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function createSkyBackground() {
  const canvas = document.createElement('canvas');
  let cachedWidth = 0;
  let cachedHeight = 0;

  return {
    draw(ctx, width, height, opacity, camera) {
      if (!width || !height || opacity <= 0) return;
      // Overscan gives the procedural sky room to move with camera drag without
      // exposing empty edges. Keep the same star field cached between frames.
      const skyWidth = Math.ceil(width * 1.6);
      const skyHeight = Math.ceil(height * 1.6);
      if (skyWidth !== cachedWidth || skyHeight !== cachedHeight) {
        renderSky(canvas, skyWidth, skyHeight);
        cachedWidth = skyWidth;
        cachedHeight = skyHeight;
      }
      const availableX = canvas.width - width;
      const availableY = canvas.height - height;
      const yawOffset = ((camera?.yaw ?? 0.28) - 0.28) * width * 0.28;
      const pitchOffset = -((camera?.pitch ?? 0.65) - 0.65) * height * 0.28;
      const sourceX = Math.max(0, Math.min(availableX, availableX / 2 + yawOffset));
      const sourceY = Math.max(0, Math.min(availableY, availableY / 2 + pitchOffset));
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(canvas, sourceX, sourceY, width, height, 0, 0, width, height);
      ctx.restore();
    }
  };
}

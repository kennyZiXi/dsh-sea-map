import { CONFIG, smooth } from './config.js?v=20261201-66';

const TAU = Math.PI * 2;

// ── 全部可调数值来自 ../config-world.json（与 tools\sea-stars.py 共用一份）──
let WORLD_CONFIG = null;
let ARM_TOTAL = 10;   // 与 config-world.json 的 armTotal 一致；配置到达后会覆盖
const CONFIG_READY = fetch('./config-world.json')
  .then(r => r.json())
  .then(j => {
    WORLD_CONFIG = j;
    if (Array.isArray(j.arms)) {
      ARM_TOTAL = Number(j.armTotal) || j.arms.length;
    }
    return j;
  })
  .catch(() => null);

function intOr(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
const COLORS = ['#81d9ff', '#8fe7d2', '#b8a0ff', '#ffc87b', '#ff9bb7', '#84b6ff', '#d7e7ff', '#83dbff'];
function hash(index, seed = 0) {
  let value = Math.imul((index + 1) ^ (seed + 0x9e3779b9), 0x85ebca6b);
  value ^= value >>> 13;
  value = Math.imul(value, 0xc2b2ae35);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

function makeSpiralStars(count, radius, arms) {
  return Array.from({ length: count }, (_, index) => {
    const arm = index % arms;
    const t = hash(index * 3 + 5);
    const r = radius * (0.04 + 0.96 * t);
    // ★ 螺旋公式：与 tools\sea-stars.py 的 slot_positions() 必须完全一致
    //   r = 0.04 + u*0.96 ｜ angle = base + u*2.15 + jitter*0.35
    //   只改一边 → 彩色记忆星会离开灰色旋臂（12-02 踩过，见
    //   docs\星图\星图坐标与布局-20261203.md）
    const SP = (WORLD_CONFIG && WORLD_CONFIG.spiral) || {};
    const turns = Number(SP.turns) || 2.15;
    const jitter = Number(SP.jitterWidth) || 0.35;
    const r0 = Number(SP.rInner);
    const r1 = Number(SP.rOuter);
    const rr = (Number.isFinite(r0) && Number.isFinite(r1)) ? (r0 + (r1 - r0) * t) : r;
    const angle = arm * TAU / ARM_TOTAL + turns * t + (hash(index, arm) - 0.5) * jitter;
    return {
      x: Math.cos(angle) * rr,
      y: (hash(index, 33) - 0.5) * 0.08,
      z: Math.sin(angle) * r,
      orbitRadius: r,
      orbitAngle: angle,
      // Rigid-body rotation: every galactic ring shares one angular speed,
      // preserving the spiral silhouette instead of shearing it over time.
      angularSpeed: CONFIG.galaxy.rotationSpeed,
      arm,
      size: 0.65 + hash(index, 8) * 1.2,
      alpha: 0.42 + hash(index, 9) * 0.58,
      priority: t < 0.04 ? 0 : t < 0.55 ? 1 : 2,
      id: index
    };
  });
}

// Radius boundary of the white nebula's X-Y cross-section. This is a softened,
// finite reciprocal curve with a rounded axial cap. Revolving it around Y
// produces the X-Z surface; particles are then filled inside.
function coreRadialProfile(axialNorm, galaxyRadius) {
  const n = Math.min(1, Math.abs(axialNorm));
  const softness = CONFIG.galaxy.coreReciprocalSoftness;
  const reciprocal = softness / (n + softness);
  const roundedCap = Math.sqrt(Math.max(0, 1 - n * n));
  return galaxyRadius * CONFIG.galaxy.coreRadialRatio
    * CONFIG.galaxy.coreScale * reciprocal * roundedCap;
}

function buildCoreAxialCdf(steps = 512) {
  const min = -0.96;
  const max = 0.96;
  const step = (max - min) / steps;
  const cumulative = new Float64Array(steps + 1);
  let previousArea = coreRadialProfile(min, 1) ** 2;

  for (let index = 1; index <= steps; index++) {
    const axialNorm = min + index * step;
    const area = coreRadialProfile(axialNorm, 1) ** 2;
    cumulative[index] = cumulative[index - 1] + (previousArea + area) * 0.5 * step;
    previousArea = area;
  }
  return { min, max, step, cumulative, total: cumulative[steps] };
}

const CORE_AXIAL_CDF = buildCoreAxialCdf();

function sampleCoreAxialByVolume(sample) {
  const target = sample * CORE_AXIAL_CDF.total;
  let low = 0;
  let high = CORE_AXIAL_CDF.cumulative.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >> 1;
    if (CORE_AXIAL_CDF.cumulative[middle] < target) low = middle;
    else high = middle;
  }

  const start = CORE_AXIAL_CDF.cumulative[low];
  const end = CORE_AXIAL_CDF.cumulative[high];
  const fraction = end > start ? (target - start) / (end - start) : 0;
  return CORE_AXIAL_CDF.min + (low + fraction) * CORE_AXIAL_CDF.step;
}

function makeCoreStars(count, axialRadius, galaxyRadius) {
  return Array.from({ length: count }, (_, index) => {
    const angle = hash(index, 41) * TAU;
    // Draw the axial coordinate in proportion to each slice's cross-section
    // area, then use sqrt(U) for uniform area within that circular slice.
    const volumeSample = (index + hash(index, 43)) / count;
    const axialNorm = sampleCoreAxialByVolume(volumeSample);
    const axial = axialNorm * axialRadius;
    const radialNorm = Math.sqrt(hash(index, 42));
    const radialLimit = coreRadialProfile(axialNorm, galaxyRadius);
    const r = radialLimit * radialNorm;
    return {
      x: Math.cos(angle) * r,
      y: axial,
      z: Math.sin(angle) * r,
      orbitRadius: r,
      orbitAngle: angle,
      size: 0.6 + hash(index, 44) * 1.15,
      alpha: 0.48 + hash(index, 45) * 0.52,
      radiusNorm: Math.abs(axialNorm),
      radialNorm
    };
  });
}

// 聚焦时整个场景一起平移（不只是旋臂点）——不然核心云还留在画面正中
const SCENE_SHIFT = { x: 0, y: 0, z: 0 };

function projectPoint(point, width, height, focal, distance, camera) {
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const right = [cy, 0, -sy];
  const up = [-sp * sy, cp, -sp * cy];
  const viewPosition = [cp * sy, sp, cp * cy];
  const tgt = camera.target || { x: 0, y: 0, z: 0 };
  const px0 = point.x - SCENE_SHIFT.x - tgt.x;
  const py0 = point.y - SCENE_SHIFT.y - tgt.y;
  const pz0 = point.z - SCENE_SHIFT.z - tgt.z;
  const x = px0 * right[0] + py0 * right[1] + pz0 * right[2];
  const y = px0 * up[0] + py0 * up[1] + pz0 * up[2];
  const towardCamera = px0 * viewPosition[0] + py0 * viewPosition[1] + pz0 * viewPosition[2];

  const depth = distance - towardCamera;
  if (depth <= 0.001) return null;

  const px = width / 2 + x * focal / depth;
  const py = height / 2 - y * focal / depth;
  const size = Math.min(4.5, Math.max(0.75, point.size * focal / (depth * 220)));
  if (px < -size || px > width + size || py < -size || py > height + size) return null;
  return { px, py, size };
}

function drawParticles(ctx, points, { width, height, focal, distance, camera, alpha, colorFor, onHit }) {
  for (const point of points) {
    const projected = projectPoint(point, width, height, focal, distance, camera);
    if (!projected) continue;
    ctx.globalAlpha = alpha(point);
    ctx.fillStyle = colorFor(point);
    const radius = Math.max(0.65, projected.size * 0.5);
    ctx.beginPath();
    ctx.arc(projected.px, projected.py, radius, 0, TAU);
    ctx.fill();

    if (onHit && point.bound) onHit(point, projected);
    if (point.glow) {   // 点亮就发光，不再看尺寸（4 分只有 0.54~0.88，永远撞不到阈值）
      ctx.globalAlpha *= 0.10 + Math.min(10, point.sal || 4) / 10 * 0.28;
      ctx.beginPath();
      ctx.arc(projected.px, projected.py, radius * 2.8, 0, TAU);
      ctx.fill();
    }
  }
}

// 2026-12-01 接真实记忆（保留原旋臂几何，只在粒子上"点亮"）
// 规则：空位=暗灰不发光；绑定了记忆的粒子才有颜色、才发光。
// 3 条没用到的臂照旧均匀分布（只是全灰），不额外造形状。
// 2026-12-01 第一性原理：臂的顺序不是"写死 0/1/3/4/6"，而是"让分类在 8 条臂上均匀落位"。
// 以后加一类分类，位置自动重排 —— 不用再改代码。
const GREY = 'rgb(86,90,98)';
const ARM_COLORS = {
  '与他的一切': '#ffb6d0', '工作任务': '#9fd0ff', '社交区域': '#a8f0cc',
  '恒星核心': '#ffe0a0', '方法论': '#d6bcff',
};
const ARM_ORDER = ['与他的一切', '工作任务', '社交区域', '恒星核心', '方法论'];
let ARM_SLOTS = [];               // [ {orbit,label,color} | null ] * ARM_TOTAL
let ARM_ORBIT = {};               // orbit -> 臂序号

function buildArmMap(categories) {
  // 先按固定顺序排（不认识的分类按出现顺序补在后面）
  const cats = [];
  for (const c of ARM_ORDER) if (categories.includes(c)) cats.push(c);
  for (const c of categories) if (!cats.includes(c)) cats.push(c);

  const total = Math.max(ARM_TOTAL, cats.length);
  const slots = new Array(total).fill(null);
  const orbitToArm = {};
  cats.forEach((c, k) => {
    let pos = Math.round(k * total / cats.length) % total;
    while (slots[pos]) pos = (pos + 1) % total;   // 撞了就往后挪一格
    slots[pos] = { orbit: c, label: c, color: ARM_COLORS[c] || '#cfd4de' };
    orbitToArm[c] = pos;
  });
  return { slots, orbitToArm, total };
}

let SEA = null;         // { bound: [{id, orbit, rgb, salience}], generatedAt }
let SEA_APPLIED = false;
const SEA_PICK = [];
let HIGHLIGHT_ID = null;
let LINK_MAIN = null;        // 选中星
let LINK_IDS = [];           // 它的心流星
let LINK_BRIGHT = null;      // 变亮的那一条   // 被点中的那颗：只加光，不动相机、不动模型   // 每帧记录亮星的屏幕位置，供点击拾取

/* ── 相机聚焦（2026-12-02 他提的）──
   点面板里的"相关事件"后：
     · 原点临时变成那颗星（旋转还是同一套 yaw/pitch，只是绕着它转）
     · 相机推近，走一条缓动的贝塞尔：两头慢、中间快
     · 只画它和相关星的连线，其他星压暗
     · 这时点击只认相关星（点别的不会乱跳）
*/
const FOCUS_STATE = { id: null, x: 0, y: 0, z: 0, k: 0, target: 0, related: new Set() };

function easeInOut(u) {
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

window.__seaSetFocus = function (id, relatedIds) {
  const p = (window.__SEA_POINTS || []).find(q => q.memId === id || q.id === id);
  if (!p) return false;
  FOCUS_STATE.id = id;
  FOCUS_STATE.x = p.x || 0;
  FOCUS_STATE.y = p.y || 0;
  FOCUS_STATE.z = p.z || 0;
  FOCUS_STATE.yaw0 = null;
  FOCUS_STATE.k = 0;
  FOCUS_STATE.target = 1;
  FOCUS_STATE.related = new Set(relatedIds || []);
  return true;
};

window.__seaClearFocus = function () {
  FOCUS_STATE.target = 0;
  FOCUS_STATE.related = new Set();
  setTimeout(() => { if (FOCUS_STATE.target === 0) FOCUS_STATE.id = null; }, 700);
};

// 点星只加光：模型、相机都不动（他 2026-12-05 明确）
let ROTATION_PAUSED = false;   // 展开记忆时暂停银河自转（他 2026-12-06）
window.__seaPauseRotation = function (on) { ROTATION_PAUSED = !!on; window.__rotPaused = ROTATION_PAUSED; };

window.__seaLinks = function (mainId, ids, brightId) {
  LINK_MAIN = mainId || null;
  LINK_IDS = Array.isArray(ids) ? ids.slice(0, 8) : [];
  LINK_BRIGHT = brightId || null;
};

window.__seaStarPos = function (id) {
  const p = (window.__SEA_POINTS || []).find(q => q.memId === id || q.id === id);
  return p ? { x: p.x, y: p.y, z: p.z } : null;
};

window.__seaHighlight = function (id) {
  HIGHLIGHT_ID = id || null;
};


fetch('./data/sea-stars.json?t=' + Date.now())
  .then(r => r.json())
  .then(d => {
    const cats = [...new Set((d.stars || []).map(s => s.orbit).filter(Boolean))];
    const map = buildArmMap(cats);
    ARM_SLOTS = map.slots;
    ARM_ORBIT = map.orbitToArm;
    window.__seaDebug = { slots: map.slots.map(s => (s && s.orbit) || '空'), orbitToArm: map.orbitToArm, total: map.total };
    console.log('[sea] 臂表', map.total, map.slots.map(s => (s && s.orbit) || '空').join(' / '));
    SEA = {
      bound: (d.stars || []).map(s => ({
        // json 里的 arm 是旧的，别用；按 orbit 现查算出来的臂表
        id: s.id, orbit: s.orbit, arm: (ARM_ORBIT[s.orbit] != null ? ARM_ORBIT[s.orbit] : 0),
        rgb: s.rgb, salience: s.salience || 4, createdAt: s.createdAt || 0,
        radius: s.radius, angle: s.angle, y: s.y || 0, band: s.band, slot: s.slot,
      })),
      slots: d.slots || [],
      generatedAt: d.generatedAt,
    };
    SEA.bySlot = new Map();
    for (const s of (d.stars || [])) if (s.slot != null) SEA.bySlot.set(s.arm + ':' + s.slot, s);
    console.log('[sea] 槽位', SEA.slots.length, '｜有记忆的槽位', SEA.bySlot.size);
  })
  .catch(e => console.warn('[sea] 记忆数据没读到，全部按空位画', e && e.message));

function bindMemories(points) {
  // 先把所有粒子压成"空位"：暗灰、不发光
  for (const p of points) {
    p.bound = false;
    p.color = GREY;
    p.glow = false;
    p.alpha = 0.10 + Math.random() * 0.08;
    p.size = 0.54 + Math.random() * 0.34;   // 基础 0.54~0.88（每条随机但固定）
  }
  if (!SEA || !SEA.bound.length) return 0;

  // 每条臂上的粒子下标（按半径从小到大排 → 就是臂上的"从内到外"）
  const armCount = ARM_SLOTS.length || 8;
  const byArm = Array.from({ length: armCount }, () => []);
  points.forEach((p, i) => byArm[p.arm % armCount].push(i));
  for (const list of byArm) list.sort((a, b) => points[a].orbitRadius - points[b].orbitRadius);

  let n = 0;
  for (let arm = 0; arm < armCount; arm++) {
    const list = byArm[arm];
    if (!list.length) continue;
    // 这条臂上的记忆：按 created_at 从早到晚 → 就是一条时间线
    const mine = SEA.bound
      .filter(s => (s.arm % armCount) === arm)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!mine.length) continue;
    // 均匀铺在整条臂上（不是挤在开头）
    const step = list.length / mine.length;
    for (let k = 0; k < mine.length; k++) {
      const s = mine[k];
      const idx = list[Math.min(list.length - 1, Math.floor(k * step))];
      const p = points[idx];
      if (p.bound) continue;
      p.bound = true;
      p.memId = s.id;
      // ★ 位置也要按 sea-stars 算好的半径来（以前只改了颜色，忘改位置）
      if (s.radius != null) p.orbitRadius = s.radius;
      if (s.angle != null) p.orbitAngle = s.angle;
      p.y = (s.y || 0);
      const w = (s.w != null ? s.w : 30);
      // 分数越低：颜色越淡、越不发光、越往外飘（≈ 从恒星系里脱队，往旋臂末端漂）
      const alive = Math.max(0, Math.min(1, w / 30));          // 30 分以上算"活着"
      const lum = 0.35 + 0.25 * alive + Math.min(10, s.salience) / 10 * 0.30 * alive;
      p.color = `rgb(${Math.round(s.rgb[0] * 255 * lum)},${Math.round(s.rgb[1] * 255 * lum)},${Math.round(s.rgb[2] * 255 * lum)})`;
      p.glow = alive > 0.15;                                    // 快归零的不再发光
      p.alpha = 0.35 + 0.60 * alive;
      p.drift = (1 - alive) * 0.55;                             // 最大往外挪 0.55（臂末端）
      const sal = Math.max(4, Math.min(10, s.salience || 4));
      // 他 2026-12-01 定的：4 分取原来点亮那档 1.62~2.40（每条随机但稳定），
      // 之后每 +1 分，乘 1.5 / 2.0 / 2.5 / 3.0 / 3.5 / 4.0
      let h = 0; const sid = String(s.id || '');
      for (let q = 0; q < sid.length; q++) h = (h * 31 + sid.charCodeAt(q)) >>> 0;
      const unit = 0.54 + (h % 1000) / 1000 * (0.88 - 0.54);   // 这条星的基础尺寸 0.54~0.88
      const TIMES = [1, 1.2, 1.45, 1.7, 1.95, 2.2, 2.5];   // 收小：大点会溢出旋臂        // 4 / 5 / 6 / 7 / 8 / 9 / 10 分的倍数
      p.sal = sal;
      p.w = (s.w != null ? s.w : 30);
      p.size = (TIMES[Math.max(0, Math.min(6, sal - 4))] || 1) * 0.35 + p.size * 0.65;   // 只比原来大一点
      n++;
    }
  }
  window.__seaBound = n;
  return n;
}

function bindPick(canvas) {
  if (!canvas || canvas.__seaPickBound) return;
  canvas.__seaPickBound = true;
  canvas.addEventListener('click', (ev) => {
    const rect = canvas.getBoundingClientRect();
    // 画布内部用 CSS 像素坐标绘制（ctx.setTransform(dpr…) 已经缩放过了），
    // 所以这里**不能**再乘 dpr，否则命中点会偏出去一大截（2026-12-02 修）
    const pan = window.__seaPan || { x: 0, y: 0 };
    const cx = ev.clientX - rect.left - pan.x;
    const cy = ev.clientY - rect.top - pan.y;
    let best = null, bestD = 26;
    for (const p of SEA_PICK) {
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d < bestD) { bestD = d; best = p; }
    }
    // 聚焦状态下只认相关星，点别的不会乱跳（他 2026-12-02 要的）
    const focused = FOCUS_STATE.k > 0.3 && FOCUS_STATE.id;
    if (focused) {
      if (best && FOCUS_STATE.related.has(best.id) && (window.__seaOpenStarNew || window.__seaOpenStar)) {
        (window.__seaOpenStarNew || window.__seaOpenStar)(best.id);
      }
      return;
    }
    if (best && (window.__seaOpenStarNew || window.__seaOpenStar)) (window.__seaOpenStarNew || window.__seaOpenStar)(best.id);
    else if (window.__seaCloseCard) window.__seaCloseCard();
  });
}

export function mountGalaxy() {
  CONFIG_READY.then((cfg) => {
    if (!cfg || !Array.isArray(cfg.arms)) return;
    ARM_ORDER = cfg.arms.map(a => a.name);
    ARM_TOTAL = intOr(cfg.armTotal, cfg.arms.length);
    for (const a of cfg.arms) ARM_COLORS[a.name] = a.color;
    ARM_SLOTS = [];                     // 下一次绘制重建
  });
  const spiralStars = makeSpiralStars(CONFIG.galaxy.particles, 1, ARM_TOTAL);   // 臂数跟配置走（以前写死 8，导致十臂里有两条没有灰点）
  const coreStars = makeCoreStars(
    CONFIG.galaxy.coreParticles,
    CONFIG.galaxy.coreRadius * CONFIG.galaxy.coreAxialRatio * CONFIG.galaxy.coreScale,
    CONFIG.galaxy.radius
  );
  let coreRotation = 0;
  let galaxyRotationTime = 0;


  return {
    draw({ ctx, width, height, dt, stage, camera }) {
      if (!mountGalaxy.__bound) { mountGalaxy.__bound = true; bindPick(ctx.canvas); }
      ctx.save();
      coreRotation += Math.min(50, dt) / 1000
        * CONFIG.galaxy.rotationSpeed * CONFIG.rotationDirection;
      if (!ROTATION_PAUSED) galaxyRotationTime += Math.min(50, dt) / 1000;
      for (const point of spiralStars) {
        const angle = point.orbitAngle
          + point.angularSpeed * galaxyRotationTime * CONFIG.rotationDirection;
        point.x = Math.cos(angle) * point.orbitRadius;
        point.z = Math.sin(angle) * point.orbitRadius;
      }
      for (const point of coreStars) {
        const angle = point.orbitAngle + coreRotation;
        point.x = Math.cos(angle) * point.orbitRadius;
        point.z = Math.sin(angle) * point.orbitRadius;
      }

      // ── 聚焦时：原点临时变成选中的那颗星，相机缓动推近 ──
      FOCUS_STATE.k += (FOCUS_STATE.target - FOCUS_STATE.k) * Math.min(1, dt / 220);
      const kEase = easeInOut(Math.max(0, Math.min(1, FOCUS_STATE.k)));
      if (kEase > 0.001 && FOCUS_STATE.id) {
        const tgt = spiralStars.find(p => p.memId === FOCUS_STATE.id);
        if (tgt) {
          SCENE_SHIFT.x = tgt.x * kEase;
          SCENE_SHIFT.y = tgt.y * kEase;
          SCENE_SHIFT.z = tgt.z * kEase;
        }
      } else {
        SCENE_SHIFT.x = SCENE_SHIFT.y = SCENE_SHIFT.z = 0;
      }
      window.__SEA_POINTS = spiralStars;
      window.__SEA_SHIFT = SCENE_SHIFT;

      const focal = Math.min(width, height) * 0.9;
      const FD = (typeof window.__seaFocusDist === 'number') ? window.__seaFocusDist : 0.30;
      const distance = camera.distance * (1 - (1 - FD) * kEase);
      const coreVisibility = stage.galaxy;
      const galaxyVisibility = stage.galaxy;

      if (SEA && !SEA_APPLIED) {
        // ★ 灰点改成"数据里的槽位"（以前是随机背景，所以亮点永远对不上灰点）
        if (SEA.slots && SEA.slots.length) {
          let idx0 = 0;
          spiralStars.length = 0;
          for (const s of SEA.slots) {
            const st = SEA.bySlot.get(s.arm + ':' + s.k);
            const p = {
              arm: s.arm,
              slotK: s.k,
              orbitRadius: s.radius,
              orbitAngle: s.angle,
              y: s.y || 0,
              angularSpeed: CONFIG.galaxy.rotationSpeed,
              bound: false, color: GREY, glow: false,
              alpha: 0.20 + hash(idx0++, 7) * 0.10,
              size: 0.54 + hash(idx0++, 11) * 0.34,
            };
            if (st) {
              const w = (st.w != null ? st.w : 30);
              const alive = Math.max(0, Math.min(1, w / 30));
              const lum = 0.75 + 0.25 * alive;   // 亮星星：颜色要看得出来
              p.color = 'rgb(' + Math.round(st.rgb[0] * 255 * lum) + ',' + Math.round(st.rgb[1] * 255 * lum) + ',' + Math.round(st.rgb[2] * 255 * lum) + ')';
              p.glow = alive > 0.15;
              p.alpha = 0.35 + 0.55 * alive;
              p.size = p.size * (0.9 + Math.min(10, st.salience || 4) / 10 * 0.5);
              p.bound = true;
              p.memId = st.id;
            }
            spiralStars.push(p);
          }
        }
        // ★ 每条臂最靠里的那颗点亮星 = 这棵神经树的"门"（胞体）
        //   直径放大一倍，让人一眼看出这颗双击能进树
        {
          const innermost = new Map();
          for (const pp of spiralStars) {
            if (!pp.bound) continue;
            const arm = pp.arm % ARM_TOTAL;
            const cur = innermost.get(arm);
            if (!cur || pp.orbitRadius < cur.radius) innermost.set(arm, { point: pp, radius: pp.orbitRadius });
          }
          window.__entryStars = [];
          for (const [arm, it] of innermost) {
            it.point.isEntry = true;
            it.point.size *= 3;      // 他要的 3 倍
            it.point.entryArm = arm;
            window.__entryStars.push({ arm, id: it.point.memId, radius: Math.round(it.point.orbitRadius * 1000) / 1000 });
          }
          console.log('[sea] 树之门', window.__entryStars.length, '个');
        }
        const n = spiralStars.filter(pp => pp.bound).length;
        const expect = SEA.bound.length;
        window.__seaLit = { lit: n, expect, ok: n === expect };
        if (n !== expect) {
          console.error('[sea] 点亮数不匹配', n, '!=', expect);
        } else {
          const st = document.getElementById('stage');
          if (st) st.textContent = '星图就绪 · 已点亮 ' + n + ' 颗';
        }
        console.log('[sea] 已点亮', n, '颗（其余为空位）');
        SEA_APPLIED = true;
      }
      // 核心光晕画在"世界原点投影出来的位置"，不能钉在屏幕中心
      // （2026-12-06 他说的"黑洞位置飘了"，就是这团光没跟着原点走）
      const originPt = projectPoint({ x: 0, y: 0, z: 0, size: 1 }, width, height, focal, distance, camera);
      const gx = originPt ? originPt.px : width / 2;
      const gy = originPt ? originPt.py : height / 2;
      const glowRadius = Math.min(width, height)
        * CONFIG.galaxy.coreGlowRadiusRatio * CONFIG.galaxy.coreScale;
      const glow = ctx.createRadialGradient(gx, gy, 1, gx, gy, glowRadius);
      glow.addColorStop(0, `rgba(150,154,162,${0.10 * coreVisibility})`);
      glow.addColorStop(0.25, `rgba(126,130,140,${0.06 * coreVisibility})`);
      glow.addColorStop(1, 'rgba(110,114,124,0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = glow;
      ctx.fillRect(gx - glowRadius, gy - glowRadius, glowRadius * 2, glowRadius * 2);

      drawParticles(ctx, coreStars, {
        width, height, focal, distance, camera,
        alpha: point => point.alpha * coreVisibility * 0.5
          * (1 - smooth(0.84, 1, point.radiusNorm))
          * (1 - 0.75 * smooth(0.45, 1, point.radialNorm)),
        colorFor: () => '#6a6e77'
      });

      SEA_PICK.length = 0;
      window.__SEA_PICK = SEA_PICK;
      drawParticles(ctx, spiralStars, {
        width, height, focal, distance, camera,
        alpha: point => {
          // 聚焦时无关的星压暗，只有选中星和相关星保持亮度
          if (FOCUS_STATE.k > 0.3 && FOCUS_STATE.id && point.bound
              && point.memId !== FOCUS_STATE.id && !FOCUS_STATE.related.has(point.memId)) {
            return point.alpha * galaxyVisibility * (1 - 0.82 * FOCUS_STATE.k);
          }
          return point.alpha * galaxyVisibility;
        },
        colorFor: point => point.color || GREY,
        onHit: (point, pr) => {
          if (point.bound) SEA_PICK.push({ id: point.memId, x: pr.px, y: pr.py });
        }
      });

      // ── 选中星：高亮环（他 2026-12-05 要的点中的那颗要看得见）
      if (FOCUS_STATE.k > 0.05 && FOCUS_STATE.id) {
        const sel = spiralStars.find(q => q.memId === FOCUS_STATE.id);
        if (sel) {
          const pr = projectPoint(sel, width, height, focal, distance, camera);
          if (pr) {
            const pulse = 0.6 + 0.4 * Math.sin((performance.now() / 520) % (Math.PI * 2));
            ctx.save();
            ctx.globalAlpha = 0.85 * Math.min(1, FOCUS_STATE.k) * galaxyVisibility;
            ctx.strokeStyle = 'rgba(255,240,200,0.95)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.arc(pr.px, pr.py, Math.max(6, pr.size * 0.5 * 3.2 + pulse * 2), 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 0.28 * Math.min(1, FOCUS_STATE.k) * galaxyVisibility;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(pr.px, pr.py, Math.max(9, pr.size * 0.5 * 3.2 + 4 + pulse * 3), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // ── 选中星到心流星：灰暗连线；点中/悬停的那条变亮（他 2026-12-06）
      if (LINK_MAIN && LINK_IDS.length) {
        const a = spiralStars.find(q => q.memId === LINK_MAIN);
        if (a) {
          const pa = projectPoint(a, width, height, focal, distance, camera);
          if (pa) {
            for (const rid of LINK_IDS) {
              const b = spiralStars.find(q => q.memId === rid);
              if (!b) continue;
              const pb = projectPoint(b, width, height, focal, distance, camera);
              if (!pb) continue;
              const isBright = LINK_BRIGHT === rid;
              ctx.save();
              ctx.strokeStyle = isBright ? 'rgba(255,236,180,0.95)' : 'rgba(190,205,225,0.30)';
              ctx.lineWidth = isBright ? 2.0 : 1.0;
              ctx.beginPath();
              ctx.moveTo(pa.px, pa.py);
              ctx.lineTo(pb.px, pb.py);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // ── 选中的记忆星：亮星效果（光晕 + 十字光芒），模型本身一律不动
      if (HIGHLIGHT_ID) {
        const sel = spiralStars.find(q => q.memId === HIGHLIGHT_ID);
        if (sel) {
          const pr = projectPoint(sel, width, height, focal, distance, camera);
          if (pr) {
            const pulse = 0.85 + 0.15 * Math.sin(performance.now() / 420);
            const r = Math.max(9, pr.size * 0.5 * 3.4) * pulse;
            const g2 = ctx.createRadialGradient(pr.px, pr.py, 0, pr.px, pr.py, r * 2.6);
            g2.addColorStop(0, 'rgba(255,255,255,0.95)');
            g2.addColorStop(0.25, 'rgba(255,238,196,0.55)');
            g2.addColorStop(1, 'rgba(255,220,150,0)');
            ctx.save();
            ctx.globalAlpha = galaxyVisibility;
            ctx.fillStyle = g2;
            ctx.beginPath();
            ctx.arc(pr.px, pr.py, r * 2.6, 0, Math.PI * 2);
            ctx.fill();
            // 十字光芒
            ctx.strokeStyle = 'rgba(255,245,220,0.75)';
            ctx.lineWidth = 1;
            for (let k = 0; k < 4; k++) {
              const a = k * Math.PI / 2 + Math.PI / 8;
              ctx.beginPath();
              ctx.moveTo(pr.px + Math.cos(a) * r * 0.9, pr.py + Math.sin(a) * r * 0.9);
              ctx.lineTo(pr.px + Math.cos(a) * r * 3.1, pr.py + Math.sin(a) * r * 3.1);
              ctx.stroke();
            }
            ctx.strokeStyle = 'rgba(255,250,235,0.9)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(pr.px, pr.py, r * 1.15, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // ── 聚焦时的连线：从选中星连到相关星 ──
      if (kEase > 0.35 && FOCUS_STATE.id && FOCUS_STATE.related.size) {
        const cy0 = Math.cos(camera.yaw), sy0 = Math.sin(camera.yaw);
        const cp0 = Math.cos(camera.pitch), sp0 = Math.sin(camera.pitch);
        // 线的起点 = 聚焦星本身（世界坐标就是当前平移量，减完正好是原点）
        const center = projectPoint({ x: SCENE_SHIFT.x, y: SCENE_SHIFT.y,
                                      z: SCENE_SHIFT.z, size: 1 },
          width, height, focal, distance, camera);
        if (center) {
          ctx.save();
          ctx.globalAlpha = 0.55 * kEase;
          ctx.strokeStyle = 'rgba(180,210,255,0.85)';
          ctx.lineWidth = 1.2;
          for (const p of spiralStars) {
            if (!p.bound || !FOCUS_STATE.related.has(p.memId)) continue;
            const pr = projectPoint(p, width, height, focal, distance, camera);
            if (!pr) continue;
            ctx.beginPath();
            ctx.moveTo(center.px, center.py);
            ctx.lineTo(pr.px, pr.py);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 旋臂末端的分类名（跟着相机动；空臂不写）
      for (let arm = 0; arm < ARM_SLOTS.length; arm++) {
        const slot = ARM_SLOTS[arm];
        if (!slot || !slot.label) continue;
        const u = 0.97;
        const ang = arm * TAU / ARM_SLOTS.length + 2.15 * u
          + galaxyRotationTime * CONFIG.galaxy.rotationSpeed * CONFIG.rotationDirection;
        const rad = CONFIG.galaxy.radius * u;
        const pt = { x: Math.cos(ang) * rad, y: 0, z: Math.sin(ang) * rad, size: 1 };
        const pr = projectPoint(pt, width, height, focal, distance, camera);
        if (!pr) continue;
        ctx.save();
        ctx.globalAlpha = 0.75 * galaxyVisibility;
        ctx.fillStyle = slot.color || '#c9cdd6';
        ctx.font = '600 ' + Math.max(10, Math.min(22, pr.size * 7)) + 'px system-ui, "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(slot.label, pr.px, pr.py);
        ctx.restore();
      }

      ctx.restore();
    }
  };
}

import { Camera } from './camera.js?v=ptan49743';
import { mountGalaxy } from './galaxy.js?v=ptan49743';
import { mountBlackHole } from './blackhole.js?v=ptan49743';
import { mountBrain } from './brain.js?v=ptan49743';
import { mountCard } from './card.js?v=ptan49743';

// Scene surface and shared camera.
const canvas = document.querySelector('#scene');
const ctx = canvas.getContext('2d');
const camera = new Camera();
const cameraControl = document.querySelector('#progress');
const stageLabel = document.querySelector('#stage');

// 记忆卡片：右下角小卡 → 点击展开（src/card.js）
const card = mountCard();
  card.element.addEventListener('mc-close', () => {
    if (window.__seaFlying) return;   // 沿心流飞行途中不回原点
    if (window.__seaResetView) window.__seaResetView();      // 回到真正的中心原点
    camProgressGoal = 0.15;                                   // 同时回到推近 15% 的位置
    if (window.__seaPauseRotation) window.__seaPauseRotation(false);
    if (window.__seaHighlight) window.__seaHighlight(null);
    if (window.__seaLinks) window.__seaLinks(null, [], null);
    starHistory = [];
  });

  card.element.addEventListener('mc-hoverlink', (e) => {
    const i = e.detail ? e.detail.index : -1;
    if (!lastOpened || !window.__seaLinks) return;
    const rel = lastOpened.related || [];
    window.__seaLinks(lastOpened.id, rel, i >= 0 ? rel[i] : null);
  });

card.element.addEventListener('mc-expand', () => {
  if (window.__seaPauseRotation) window.__seaPauseRotation(true);
  // 展开才移动视角（点星时只高亮，不动相机）
  if (lastOpened && lastOpened.id) window.__seaMoveViewToStar(lastOpened.id);
});
window.__card = card;
let starIndex = null;      // id → 星（含 text / salience / createdAt）
let decayIndex = null;     // id → decay 记录（次数 / 上次想起 / 半衰期）

let seaPromise = null;
let decPromise = null;

function getSea() {
  if (!seaPromise) {
    seaPromise = fetch('./data/sea-stars.json?t=' + Date.now())
      .then(r => r.ok ? r.json() : null)
      .then(d => new Map(((d && d.stars) || []).map(s => [s.id, s])))
      .catch(() => new Map());
  }
  return seaPromise;
}
function getDecay() {
  if (!decPromise) {
    decPromise = fetch('./data/decay.json?t=' + Date.now())
      .then(r => r.ok ? r.json() : null)
      .then(d => (d && d.records) ? d.records : (d || {}))
      .catch(() => ({}));
  }
  return decPromise;
}

function ago(ts) {
  if (!ts) return '—';
  const d = (Date.now() - ts) / 1000;
  if (d < 3600) return Math.max(1, Math.round(d / 60)) + ' 分钟前';
  if (d < 86400) return Math.round(d / 3600) + ' 小时前';
  return Math.round(d / 86400) + ' 天前';
}
function ymd(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
}

window.__seaOpenStarNew = async (id) => {
  const wasOpen = card.isOpen;      // 展开态下点别的星：直接飞过去并保持展开
  if (wasOpen) window.__seaFlying = true;   // 不要因为收起而回原点
  const map = await getSea();
  const s = map.get(id);
  if (!s) { console.warn('[card] 找不到星', id); return; }
  const decayIndex = await getDecay();

  // 点星：只高亮，不动相机、不动模型（他 2026-12-05 明确）
  // 点星：只高亮，不动相机、不动模型（他 2026-12-05 明确）
  if (window.__seaHighlight) window.__seaHighlight(id);
  const relatedIds = (s.edges || []).map(e => e.to || e.id).filter(Boolean);
  // 从画布点进来的，不是"沿心流走"，清空返回栈
  if (!(window.__seaKeepHistory)) starHistory = [];
  window.__seaKeepHistory = false;
  if (window.__seaLinks) window.__seaLinks(id, relatedIds, null);
  const _pk = (window.__SEA_PICK || []).find(q => q.id === id);
  lastOpened = { id, x: _pk ? _pk.x : null, y: _pk ? _pk.y : null, related: relatedIds };
  const rec = (decayIndex && decayIndex[id]) || {};
  const w = Number(s.w || 0);
  card.preview({
    who: '识海 · ' + (s.orbit || '未分类'),
    title: s.title || (s.text || '').slice(0, 18),
    content: s.text || '',
    pinned: !!s.core,
    stats: {
      strength: Math.max(0, Math.min(1, w / 100)),
      recalls: rec.n || 0,
      lastSeen: ago(rec.lastAccess || rec.last || null),
      created: ymd(s.createdAt || rec.createdAt || null),
      importance: Math.max(1, Math.min(5, Math.round((s.salience || 4) / 2))),
      halfLife: rec.S ? Math.round(rec.S) + ' 天' : '—',
    },
    tags: [s.orbit, s.sub].filter(Boolean),
    onBack: starHistory.length ? () => {
      const backId = starHistory.pop();
      window.__seaKeepHistory = true;
      window.__seaMoveViewToStar(backId);
      setTimeout(() => window.__seaOpenStarNew(backId), 620);
    } : null,
    links: (s.edges || []).slice(0, 6).map(e => {
      const tid = e.to || e.id;
      const o = map.get(tid) || {};
      return {
        label: '相关' + (e.why ? ' · ' + String(e.why).slice(0, 12) : ''),
        text: (o.title || o.text || '（那条没在星图上）').slice(0, 40),
        onClick: () => { if (tid) { window.__seaFlyLink(tid); } },
      };
    }),
  });
  if (wasOpen) {
    card.expand();                            // 展开态下换星：保持展开
    window.__seaMoveViewToStar(id);           // 相机直接飞到那颗星
    setTimeout(() => { window.__seaFlying = false; }, 1400);
  }
};
window.__seaOpenStar = window.__seaOpenStarNew;
window.__seaMoveViewToStar = (id) => {
  const pos = window.__seaStarPos ? window.__seaStarPos(id) : null;
  if (!pos) return;
  camGoal = pos;      // 飞过去，不瞬移
  camFlying = 0;
};

window.__seaResetView = () => { camGoal = { x: 0, y: 0, z: 0 }; camFlying = 0; };

window.__seaCloseCardNew = () => {
  card.hide();
  if (window.__seaClearFocus) window.__seaClearFocus();
  if (window.__seaResetView) window.__seaResetView();
  if (window.__seaHighlight) window.__seaHighlight(null);
  if (window.__seaPauseRotation) window.__seaPauseRotation(false);
  if (window.__seaLinks) window.__seaLinks(null, [], null);
};
window.__seaCloseCard = window.__seaCloseCardNew;

// These two model layers stay present together. Camera progress only changes distance.
const layers = [
  mountGalaxy(canvas, ctx, camera),
  mountBlackHole(document.body, canvas),
  mountBrain()
];

const overlayCanvases = [];
let viewPan = { x: 0, y: 0 };      // 视角平移（不动物体）
let viewPanTarget = { x: 0, y: 0 };
let viewZoom = 1, viewZoomTarget = 1;
let camGoal = null;
let camProgressGoal = null;   // 关闭卡片时把推进进度缓动回 15%
let starHistory = [];   // 从哪颗星走过来（返回用）        // 相机原点要飞到哪
let camFlying = 0;         // 0..1 飞行进度   // 平移时整体放大，避免露黑
let lastOpened = null;

let width = 0;
let height = 0;
let animationFrame = 0;
let dragging = null;
let lastFrameTime = performance.now();

cameraControl.addEventListener('input', () => {
  camera.setProgress(Number(cameraControl.value));
});

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  width = innerWidth;
  height = innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function draw(now) {
  const deltaMs = Math.min(50, now - lastFrameTime);
  lastFrameTime = now;

  const stage = camera.getStages(width, height);
  cameraControl.value = String(camera.p);
  ctx.clearRect(0, 0, width, height);


  // 视角平移缓动（展开卡片时把目标星移到画面中间偏左，让出右侧卡片）
  viewPan.x += (viewPanTarget.x - viewPan.x) * Math.min(1, deltaMs / 220);
  viewPan.y += (viewPanTarget.y - viewPan.y) * Math.min(1, deltaMs / 220);

  // 相机原点缓动飞向目标（他 2026-12-06：要有"飞过去"的过程，不是瞬移）
  // 关闭卡片后，推进进度缓动回 15%
  if (camProgressGoal !== null) {
    const np = camera.p + (camProgressGoal - camera.p) * Math.min(1, deltaMs / 260);
    camera.setProgress(np);
    if (Math.abs(camera.p - camProgressGoal) < 0.002) {
      camera.setProgress(camProgressGoal);
      camProgressGoal = null;
    }
  }

  if (camGoal) {
    camFlying = Math.min(1, camFlying + deltaMs / 900);
    const e = camFlying < 0.5 ? 2 * camFlying * camFlying : 1 - Math.pow(-2 * camFlying + 2, 2) / 2;
    const cur = camera.target || { x: 0, y: 0, z: 0 };
    camera.target = {
      x: cur.x + (camGoal.x - cur.x) * e * 0.35,
      y: cur.y + (camGoal.y - cur.y) * e * 0.35,
      z: cur.z + (camGoal.z - cur.z) * e * 0.35,
    };
    if (camFlying >= 1) { camera.target = { ...camGoal }; camGoal = null; }
  }

  // 三件套合成到同一张画布（相机原点由 camera.target 决定，画布本身不搬）
  window.__seaPan = { x: 0, y: 0 };
  layers[0].draw({ ctx, width, height, dt: deltaMs, stage, camera });
  for (let i = 1; i < layers.length; i++) {
    layers[i].draw({ ctx, width, height, dt: deltaMs, stage, camera });
    const cv = overlayCanvases[i - 1];
    if (cv && cv.width && cv.height) {
      ctx.globalAlpha = Math.max(0, Math.min(1, parseFloat(cv.style.opacity || '1') || 1));
      ctx.drawImage(cv, 0, 0, width, height);
      ctx.globalAlpha = 1;
    }
  }

  window.__camD = { p: camera.p, d: camera.distance, target: { ...(camera.target || {}) } };
  stageLabel.textContent = `相机推进 ${Math.round(camera.p * 100)}% · 黑洞视径 ${(stage.diameter * 100).toFixed(1)}%`;
  animationFrame = requestAnimationFrame(draw);
}

window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && card.element.style.display === 'block') { card.hide(); return; }
  if (event.key === 'ArrowUp' || event.key === 'ArrowRight') camera.setProgress(camera.p + 0.01);
  if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') camera.setProgress(camera.p - 0.01);
});

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  camera.wheel(event.deltaY);
}, { passive: false });

canvas.addEventListener('pointerdown', event => {
  dragging = {
    x: event.clientX,
    y: event.clientY,
    yaw: camera.yaw,
    pitch: camera.pitch
  };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!dragging) return;
  camera.yaw = dragging.yaw - (event.clientX - dragging.x) * 0.004;
  camera.pitch = Math.max(-1.55, Math.min(1.55, dragging.pitch + (event.clientY - dragging.y) * 0.004));
});

for (const eventName of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(eventName, () => { dragging = null; });
}

for (const c of document.querySelectorAll('canvas')) {
  if (c.id !== 'scene') {
    c.style.visibility = 'hidden';   // 不再单独显示，改成合成到主画布
    overlayCanvases.push(c);
  }
}
new ResizeObserver(resize).observe(document.body);
resize();
animationFrame = requestAnimationFrame(draw);

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(animationFrame);
  layers.forEach(layer => layer.destroy?.());
});







// ── 放在模块末尾，确保是顶层定义（2026-12-06 修：之前插进了函数体里，运行时 undefined） ──
window.__seaFlyLink = (id) => {
  window.__seaFlying = true;
  if (!lastOpened || !lastOpened.id) { window.__seaOpenStarNew(id); return; }
  starHistory.push(lastOpened.id);
  window.__seaKeepHistory = true;
  if (window.__seaLinks) window.__seaLinks(lastOpened.id, lastOpened.related || [], id);
  window.__seaMoveViewToStar(id);
  setTimeout(() => window.__seaOpenStarNew(id), 620);
  setTimeout(() => { window.__seaFlying = false; }, 1400);
};

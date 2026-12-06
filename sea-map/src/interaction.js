/**
 * interaction.js —— 全局交互（三层共用）：拖动模型 / 滚轮缩放 / 双指捏合 / 空格暂停 / Esc 栈。
 *
 * 只改 scene-state，不碰渲染对象。
 * 用法：
 *   import { attachInteractions } from './interaction.js';
 *   const detach = attachInteractions(canvas, state, { onPick: (x,y)=>..., onHover: ... });
 *
 * 拖动模型 = 改 cam.yaw / cam.pitch（旋转视角）；拖住 shift 拖动 = 平移 cam.target。
 */

export const INTERACTION = {
  dragSensitivity: 0.006,   // 每像素转多少弧度
  pitchLimit: 1.25,         // 上下最多转到哪
  wheelStep: 1.09,          // 每格滚轮距离乘多少
  damping: 0.86,            // 松手后的惯性衰减（越小越快停）
  inertiaMin: 0.0002,       // 小于这个速度就停
  clickSlop: 4,             // 小于这个像素位移算"点击"而不是拖动
  pinchStep: 1.0,           // 双指缩放灵敏度
};

export function attachInteractions(canvas, state, opts = {}) {
  const cfg = { ...INTERACTION, ...(opts.cfg || {}) };
  const pointers = new Map();      // pointerId -> {x,y}
  let drag = null;                 // {x,y,shift}
  let velocity = { yaw: 0, pitch: 0 };
  let pinchStart = null;           // {dist, camDist}
  let raf = 0;

  const cam = state.cam;

  function clampDist(d) {
    return Math.max(cam.minDist ?? 0.5, Math.min(cam.maxDist ?? 6, d));
  }

  window.__ia = { down: 0, move: 0, up: 0, wheel: 0 };

  function onDown(e) {
    window.__ia.down++;
    try { canvas.setPointerCapture?.(e.pointerId); } catch { /* 合成事件或已释放的指针会抛，忽略 */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { x: e.clientX, y: e.clientY, shift: e.shiftKey || e.button === 1 || e.button === 2 };
      velocity = { yaw: 0, pitch: 0 };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), camDist: cam.dist };
      drag = null;
    }
  }

  function onMove(e) {
    window.__ia.move++;
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 双指：缩放
    if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ratio = pinchStart.dist / Math.max(1, d);
      cam.dist = clampDist(pinchStart.camDist * ratio);
      state.emit();
      return;
    }

    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;

    if (e.shiftKey || drag.shift) {
      // 平移：把"看向哪"在相机平面里挪
      const k = cam.dist * 0.0016;
      const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
      cam.target.x -= (dx * cy + dy * sy) * k;
      cam.target.z -= (dx * -sy + dy * cy) * k;
    } else {
      // 拖动模型 = 旋转
      const yawDelta = dx * cfg.dragSensitivity;
      const pitchDelta = dy * cfg.dragSensitivity;
      cam.yaw += yawDelta;
      cam.pitch = Math.max(-cfg.pitchLimit, Math.min(cfg.pitchLimit, cam.pitch + pitchDelta));
      velocity.yaw = yawDelta;
      velocity.pitch = pitchDelta;
    }
    state.emit();
  }

  function onUp(e) {
    window.__ia.up++;
    const wasDrag = drag;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;

    if (wasDrag && Math.abs(velocity.yaw) + Math.abs(velocity.pitch) < cfg.inertiaMin) {
      // 位移很小 → 当成点击，交给 onPick
      if (Math.abs(e.movementX || 0) < cfg.clickSlop && typeof opts.onPick === 'function') {
        const r = canvas.getBoundingClientRect();
        opts.onPick(e.clientX - r.left, e.clientY - r.top, e);
      }
    }
    drag = null;
    startInertia();
  }

  function onWheel(e) {
    e.preventDefault();
    const step = e.deltaY > 0 ? cfg.wheelStep : 1 / cfg.wheelStep;
    cam.dist = clampDist(cam.dist * step);
    state.emit();
  }

  function startInertia() {
    if (raf) return;
    const tick = () => {
      if (Math.abs(velocity.yaw) + Math.abs(velocity.pitch) < cfg.inertiaMin) {
        velocity = { yaw: 0, pitch: 0 };
        raf = 0;
        return;
      }
      cam.yaw += velocity.yaw;
      cam.pitch = Math.max(-cfg.pitchLimit, Math.min(cfg.pitchLimit, cam.pitch + velocity.pitch));
      velocity.yaw *= cfg.damping;
      velocity.pitch *= cfg.damping;
      state.emit();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function onKey(e) {
    if (e.code === 'Space') {
      e.preventDefault();
      state.paused = !state.paused;
      state.emit();
    } else if (e.code === 'Escape') {
      // Esc 是栈：先退一层；看到最外层就什么都不做（由调用方的 onEscape 决定面板先关）
      if (typeof opts.onEscape === 'function' && opts.onEscape() === true) return;
      const where = state.pop();
      if (where === 'galaxy' && typeof opts.onHome === 'function') opts.onHome();
    }
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  const noMenu = (e) => e.preventDefault();
  canvas.addEventListener('contextmenu', noMenu);
  addEventListener('keydown', onKey);

  return function detach() {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', noMenu);
    removeEventListener('keydown', onKey);
    if (raf) cancelAnimationFrame(raf);
  };
}

import { CONFIG, clamp, smooth } from './config.js?v=b78736';

// ── 三个节点的世界半径（都由"谁铺满屏"推回距离） ──
//   银河 R=galaxy.radius（1.0）
//   黑洞 R=blackHole.radius * modelScale
//   脑区 R=黑洞 R / brain.nodeRadius.brainRatio
const FOCAL = CONFIG.camera.focalFactor;
const OVER = CONFIG.camera.blackHoleFullScreenOvershoot;

export const NODES = (() => {
  const rGalaxy = CONFIG.galaxy.radius;
  const rHole = CONFIG.blackHole.radius * CONFIG.blackHole.modelScale;
  const rBrain = rHole / (CONFIG.brain.nodeRadius?.brainRatio || 100);
  // 物体铺满屏时，相机该站在哪
  const dOf = (r, over = OVER) => 2 * r * FOCAL / over;
  return {
    rGalaxy, rHole, rBrain,
    dStart: CONFIG.camera.startDistance,     // 0% 时的距离（银河视角）
    dHole: dOf(rHole),                       // 90%：黑洞铺满
    dBrain: dOf(rBrain),                     // 100%：脑区铺满
  };
})();

export class Camera {
  constructor() {
    this.p = 0;
    this.yaw = 0.28;
    this.pitch = 0.46;
    // 相机原点：默认在 (0,0,0)（三件套拼合的中心）。展开某颗星时临时挪到它身上。
    this.target = { x: 0, y: 0, z: 0 };
  }

  // 两段指数插值：0→90% 银河距离→黑洞距离；90→100% 黑洞距离→脑区距离
  get distance() {
    const { dStart, dHole, dBrain } = NODES;
    const p = this.p;
    if (p <= 0.9) {
      const u = p / 0.9;
      return dStart * Math.pow(dHole / dStart, u);
    }
    const u = (p - 0.9) / 0.1;
    return dHole * Math.pow(dBrain / dHole, u);
  }

  diameter(radius = NODES.rHole) {
    return 2 * radius * FOCAL / this.distance;
  }

  getStages() {
    const brainReveal = smooth(0.89, 0.91, this.p);
    // 脑区大小完全由距离决定（不再乘 startScale/endScale）
    // 铺满系数：100% 时正好 1.0，越远越小（完全由距离决定）
    const brainScale = NODES.dBrain / Math.max(1e-12, this.distance);
    return {
      p: this.p,
      distance: this.distance,
      diameter: this.diameter(),
      galaxy: 1 - brainReveal,
      blackHole: 1 - brainReveal,
      background: 0,
      brain: brainReveal,
      brainScale,
    };
  }

  setTarget(x, y, z) {
    this.target = (x === null || x === undefined)
      ? { x: 0, y: 0, z: 0 }
      : { x, y, z };
  }

  setProgress(progress) {
    this.p = clamp(progress);
  }

  wheel(deltaY) {
    this.p = clamp(this.p - deltaY * CONFIG.camera.wheelStep);
  }
}

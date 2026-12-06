export const CONFIG = Object.freeze({
  // Looking down the shared +Y axis, negative angular motion is counterclockwise.
  rotationDirection: -1,
  galaxy: {
    radius: 1,
    coreRadius: (145 / 540) * 1.5,   // 2026-12-03 白色锥体直径放大 50%
    particles: 16000,
    rotationSpeed: 0.02,
    starGlowThreshold: 1.25,
    coreParticles: 2000,
    // Truncated reciprocal profile for the white nebula cross-section.
    coreRadialRatio: 0.70,   // 横向半径 = 0.70×0.5 = 0.35（他要的目标）
    coreReciprocalSoftness: 0.32,
    coreScale: 0.5,
    coreGlowRadiusRatio: 0.42,   // 2026-12-04 白雾可见半径 ×1.5（这才是眼里那团白）
    coreAxialRatio: 1.74,   // 纵向半高 ≈ 0.35，与横向同比例放大
    voidKeep: 0.5,
    lodStart: 0.5,
    lodEnd: 0.85,
    coreHideAt: 0.7
  },
  blackHole: {
    radius: 0.008,
    // Scale the complete black-hole model (horizon, disc, and particles)
    // to the small blue-marked core in the galaxy reference.
    modelScale: 0.13,
    // 画面上的整体放大倍数（只影响观感，不改相机路程；他 2026-12-05 要黑核更大）
    visualScale: 1.0,
    // 只放大视界（=放大纯黑核），盘不动
    horizonScale: 1.0,   // 已退回原版（2026-12-05 他说这块先不动）
    particleCount: 6000,
    // 1 = 用着色器里的尘埃带画那圈亮环（原型就是这么画的），0 = 关
    dustRing: 1,
    // 粒子层的垂直厚度（以前写死 ±0.06，盘面像一张薄纸 → 侧面看有明显断面）
    particleThickness: 0.06,
    // 粒子环的半径倍数（1.5 = 比吸积盘外缘再大 50%）
    particleRadiusScale: 1.0,   // 退回：扩环那次不对
    discInnerRadius: 2.7,   // 盘内缘（≈3 Rs）
    discOuterRadius: 12,
    // 盘的垂直厚度（0 = 原来的薄纸；0.06~0.12 有体积感）
    discThickness: 0,      // 0 = 原版薄纸（>0 才有体积感）
    discBrightness: 1.0,
    particleTimeScale: 1,
    rotationDirection: -1
  },
  brain: {
    pointCount: 2600,
    // 脑区的世界半径 = 黑洞半径 / nodeRadius.brainRatio（他要的"黑洞 100、脑区 1"）
    nodeRadius: { brainRatio: 10 }   // 黑洞 100 : 脑区 10（他 2026-12-05 定）
  },
  camera: {
    // Rebased 0% to the old camera curve's 6% push-in position.
    startDistance: 1.967,
    blackHoleFullScreenAt: 0.9,
    blackHoleFullScreenOvershoot: 1.02,
    focalFactor: 0.9,
    wheelStep: 0.00018,
    dprMax: 1.5
  }
});

export const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));

export function smooth(start, end, value) {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
}

export function easeOutQuad(start, end, value) {
  const t = clamp((value - start) / (end - start));
  return 1 - (1 - t) * (1 - t);
}

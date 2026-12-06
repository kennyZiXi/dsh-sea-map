/**
 * hole2d.js —— 黑洞（2D 投影版，2026-12-06）
 *
 * 为什么重写：原来的黑图层是一整块全屏 WebGL ray-marching，用自己的 fov、自己的
 * 相机位置，和银河的 canvas 2D 投影是两套坐标 → 相机原点一变就漂、永远对不齐。
 *
 * 这个模块只做一件事：把黑洞当成"世界里的一个圆盘"，
 * 用与 galaxy.js 完全相同的投影公式（focal / depth / right·up 基）算它在屏幕上的位置和半径。
 *
 * 参数（都从 CONFIG 读，可调）：
 *   CONFIG.blackHole.radius       视界半径（世界单位，1 == 银河半径）
 *   CONFIG.blackHole.discOuterRadius  吸积盘外缘（相对视界半径的倍数）
 *   CONFIG.blackHole.discInnerRadius  吸积盘内缘
 *   CONFIG.blackHole.horizonScale     只放大黑核
 *   CONFIG.blackHole.visualScale      整体放大
 */

const TAU = Math.PI * 2;

export function mountHole2D() {
  return {
    draw({ ctx, width, height, camera }) {
      const focal = Math.min(width, height) * 0.9;   // 与 galaxy.js 同一口径
      const tgt = camera.target || { x: 0, y: 0, z: 0 };
      const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw);
      const cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
      const right = [cy, 0, -sy];
      const up = [-sp * sy, cp, -sp * cy];
      const view = [cp * sy, sp, cp * cy];

      // 世界原点（黑洞中心）相对相机原点
      const ox = -tgt.x, oy = -tgt.y, oz = -tgt.z;
      const x = ox * right[0] + oy * right[1] + oz * right[2];
      const y = ox * up[0] + oy * up[1] + oz * up[2];
      const toward = ox * view[0] + oy * view[1] + oz * view[2];
      const depth = camera.distance - toward;
      if (depth <= 1e-9) return;

      const px = width / 2 + x * focal / depth;
      const py = height / 2 - y * focal / depth;

      const cfg = window.__CONFIG_BH || {};
      const R = (cfg.radius || 0.008) * (cfg.modelScale || 0.13);          // 视界（世界单位）
      const vis = cfg.visualScale || 1;
      const hor = (cfg.horizonScale || 1) * vis;
      const rCore = R * hor * focal / depth;          // 黑核像素半径
      const rDiscOut = R * (cfg.discOuterRadius || 12) * vis * focal / depth;
      const rDiscIn = R * (cfg.discInnerRadius || 2.7) * vis * focal / depth;
      if (rDiscOut < 0.6) return;

      // 1) 吸积盘：一圈很薄的椭圆光（横向拉开、纵向压扁，符合他从侧面看的角度）
      const squash = 0.16 + 0.5 * Math.abs(Math.sin(camera.pitch));
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(1, squash);

      const ri = Math.min(0.95, Math.max(0.02, rDiscIn / Math.max(1, rDiscOut)));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(1, rDiscOut));
      g.addColorStop(0, 'rgba(0,0,0,0)');                       // 核里面不发光，交给黑核
      g.addColorStop(Math.max(0, ri - 0.02), 'rgba(0,0,0,0)');
      g.addColorStop(ri, 'rgba(255,232,190,0.50)');             // 内缘最亮
      g.addColorStop(Math.min(1, ri + 0.18), 'rgba(255,214,150,0.28)');
      g.addColorStop(Math.min(1, ri + 0.45), 'rgba(205,165,105,0.12)');
      g.addColorStop(1, 'rgba(140,110,70,0)');
      ctx.beginPath();
      ctx.arc(0, 0, rDiscOut, 0, TAU);
      ctx.fillStyle = g;
      ctx.fill();

      // 2) 光子环：贴着黑核的一圈细亮环
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1, rCore * 1.25), 0, TAU);
      ctx.strokeStyle = 'rgba(255,242,210,0.75)';
      ctx.lineWidth = Math.max(0.6, rCore * 0.10);
      ctx.stroke();

      // 3) 黑核
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(0.7, rCore), 0, TAU);
      ctx.fillStyle = '#000';
      ctx.fill();
      ctx.restore();
    },
  };
}

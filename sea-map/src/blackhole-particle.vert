
#version 300 es
in vec3 aPos;
in vec3 aColor;
in float aSize;
in float aLens;      // 1.0 = 正常像；>1 = 被弯得更远的外层像（同一个粒子的第二个像）
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTanHalfFov;
uniform vec2 uRes;
uniform float uRS;
out vec3 vColor;
out float vFade;
uniform float uPano;   // 1 = 画进球面全景（不再做透视投影）
void main() {
  vec3 rel = aPos - uCamPos;
  float depth = dot(rel, uCamFwd);

  if (uPano > 0.5) {
    // 球面全景：方向 → (经度, 纬度) → 屏幕
    vec3 d = normalize(rel);
    float u = atan(d.z, d.x) / (2.0 * 3.14159265359) + 0.5;
    float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359;
    gl_Position = vec4(u * 2.0 - 1.0, 1.0 - v * 2.0, 0.0, 1.0);
    gl_PointSize = max(1.5, aSize * 3.4);
    vColor = aColor * 1.35;
    vFade = 1.0;
    return;
  }
  if (depth <= 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); vFade = 0.0; return; }

  float aspect = uRes.x / uRes.y;
  vec2 angular = vec2(
    dot(rel, uCamRight) / (depth * uTanHalfFov),
    dot(rel, uCamUp) / (depth * uTanHalfFov)
  );

  // ── 引力透镜近似：黑洞后方的粒子也要被"掰"到阴影外圈 ──
  // 点透镜（点质量）的像位置：θ = (β + √(β² + 4θE²)) / 2
  // 其中 β = 粒子相对阴影中心的视半径，θE = 爱因斯坦半径（用光子球尺度换算）
  vec3 plVec = -uCamPos;
  float plDepth = dot(plVec, uCamFwd);
  if (depth > plDepth && plDepth > 0.05) {
    // 被黑洞挡在后面的粒子：按点透镜挪开（弯到阴影外），不做"第二像"
    float baseE = (uRS * 2.598) / (plDepth * uTanHalfFov);
    vec2 p = angular;
    float beta = length(p);
    if (beta < baseE * 2.2) {
      float theta = 0.5 * (beta + sqrt(beta * beta + 4.0 * baseE * baseE));
      vec2 dir = beta < 1e-5 ? vec2(1.0, 0.0) : p / beta;
      angular = dir * theta;
    }
  }

  // Particle coordinates are angular (height-normalized); convert only the
  // final horizontal projection to NDC so it matches the full-screen shader.
  gl_Position = vec4(angular.x / aspect, angular.y, 0.0, 1.0);
  gl_PointSize = clamp(aSize * uRes.y / depth * 0.72, 1.0, 4.5);   // 上限 4.5 太小：靠近时粒子不会变大，看着越来越稀

  // 被视界挡住：粒子在黑洞后方且投影落进阴影里 → 不画
  vec3 toHole = -uCamPos;
  float hd = dot(toHole, uCamFwd);
  float hx = dot(toHole, uCamRight) / (max(hd, 0.01) * uTanHalfFov);
  float hy = dot(toHole, uCamUp)    / (max(hd, 0.01) * uTanHalfFov);
  float shadowR = (uRS * 2.598) / (max(hd, 0.01) * uTanHalfFov);
  float distToAxis = length(angular - vec2(hx, hy));
  float hidden = (depth > hd && distToAxis < shadowR) ? 1.0 : 0.0;

  vColor = aColor;
  vFade = 1.0 - hidden;
}


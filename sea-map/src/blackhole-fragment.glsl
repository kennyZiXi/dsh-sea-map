#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  uRes;
uniform float uTime;
uniform float uRotationDirection;
uniform vec3  uCamPos;
uniform vec3  uCamFwd;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform float uTanHalfFov;
uniform float uRS;          // 视界半径（单位：几何质量 M 的倍数已归一）
uniform float uRin;         // 盘内缘
uniform float uRout;        // 盘外缘
uniform float uBright;
uniform float uBgOn;
uniform sampler2D uBgTex;   // 仅含银河模型的透明层
uniform float uHasBg;
uniform float uBgAspect;
uniform float uScreenDiameter; // 黑洞视直径（相对画面高度）
uniform sampler2D uPartTex;  // 粒子的球面全景（由第二遍绘制生成，跟着光线一起弯）
uniform float uHasPart;
uniform vec2 uOffset;      // 世界原点在屏幕上的偏移（NDC）
uniform float uDiscH;    // 盘的垂直厚度（0 = 薄纸）
uniform float uDust;   // 1=画尘埃带    // 1=画星空，0=透明（嵌入到别人的场景里）
uniform float uEmbed;   // 1=输出 alpha，交给下层合成

const int   STEPS = 140;
const float PI = 3.14159265359;

// ---------- 噪声 ----------
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * .1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * .1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0,0,0)), n100 = hash13(i + vec3(1,0,0));
  float n010 = hash13(i + vec3(0,1,0)), n110 = hash13(i + vec3(1,1,0));
  float n001 = hash13(i + vec3(0,0,1)), n101 = hash13(i + vec3(1,0,1));
  float n011 = hash13(i + vec3(0,1,1)), n111 = hash13(i + vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x), mix(n010,n110,f.x), f.y),
             mix(mix(n001,n101,f.x), mix(n011,n111,f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= .5; }
  return s;
}
// 盘/尘埃用的廉价版：3 个八度，视觉上几乎看不出差别
float fbm3(vec3 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p *= 2.07; a *= .5; }
  return s;
}

// ---------- 黑体色（近似 Planck → RGB）----------
vec3 blackbody(float T) {
  // T 以 1000K 为单位
  float t = clamp(T, 0.8, 40.0);
  vec3 c = vec3(1.0);
  c.r = clamp(1.0, 0.0, 1.0);
  c.r = t < 6.0 ? 1.0 : clamp(1.2 - 0.03 * (t - 6.0), 0.0, 1.0);
  c.g = t < 3.5 ? clamp(0.25 + 0.17 * t, 0.0, 1.0) : clamp(1.0 - 0.045 * (t - 3.5), 0.0, 1.0);
  c.b = t < 2.0 ? clamp(0.05 * t, 0.0, 1.0) : clamp(0.72 - 0.055 * (t - 2.0), 0.0, 1.0);
  return c * (0.42 + 0.40 * clamp(t / 9.0, 0.0, 1.0));
}

// ---------- 星空（被引力透镜后的背景）----------
vec3 starField(vec3 dir) {
  vec3 col = vec3(0.0);
  // 三层星星，越细越密
  for (int layer = 0; layer < 3; layer++) {
    float scale = 380.0 * pow(1.9, float(layer));
    vec3 p = dir * scale;
    vec3 id = floor(p);
    float h = hash13(id);
    if (h > 0.9955) {
      vec3 f = fract(p) - 0.5;
      float d = length(f);
      float mag = (h - 0.9955) / 0.0045;
      float star = smoothstep(0.42, 0.0, d) * (0.35 + mag * 1.6);
      vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.70), hash13(id + 7.1));
      col += tint * star * (1.0 - float(layer) * 0.28);
    }
  }
  // 银河带 + 尘埃
  float band = pow(clamp(1.0 - abs(dir.y * 1.6), 0.0, 1.0), 2.4);
  float neb  = fbm(dir * 3.2 + vec3(0.0, uTime * 0.004, 0.0));
  col += mix(vec3(0.05, 0.07, 0.14), vec3(0.16, 0.12, 0.24), neb) * band * (0.35 + 0.5 * neb);
  return col;
}

// ---------- 吸积盘（粒子化密度 + 相对论效应）----------
vec3 discEmission(vec3 hit, vec3 rayDir, float r) {
  // 开普勒角速度（史瓦西，单位 c=1, rs 归一）
  float omega = sqrt(0.5 * uRS / (r * r * r));
  // Same slow counterclockwise direction as the shared particle models.
  float phase = atan(hit.z, hit.x) - omega * uTime * 6.0 * uRotationDirection;

  // 粒子的方位向结块：多尺度噪声随轨道相位平移 → 看起来是一颗颗在绕
  vec3 q = vec3(cos(phase), sin(phase), 0.0) * 2.0;
  float clump = fbm3(vec3(cos(phase) * 3.0, sin(phase) * 3.0, r * 0.9));
  float fine  = fbm3(vec3(cos(phase) * 11.0, sin(phase) * 11.0, r * 4.0 + q.x));
  // 更细的一层：颗粒感（这层会随光线一起被弯到上方，等于"粒子被扭上去"）
  float grain = fbm3(vec3(cos(phase) * 34.0, sin(phase) * 34.0, r * 9.0));
  float density = smoothstep(0.40, 0.90, clump * 0.52 + fine * 0.50 + grain * 0.22);
  density *= 0.75 + 0.5 * grain;
  density = pow(density, 1.45);

  // 径向轮廓：内缘亮、外缘散
  float rad = smoothstep(uRin, uRin * 1.30, r) * (1.0 - smoothstep(uRout * 0.42, uRout, r));
  density *= rad;

  // 银河核球：两条对数螺旋的密度波（m = 2）
  float spiral = sin(2.0 * phase + 3.4 * log(max(r / uRin, 1.001)));
  density *= 0.55 + 0.55 * smoothstep(-0.5, 1.0, spiral);

  // 圆轨道速度方向
  vec3 vdir = normalize(cross(vec3(0.0, 1.0, 0.0), hit));
  float beta = sqrt(0.5 * uRS / max(r, 0.01));           // 轨道速度 v/c
  float gamma = 1.0 / sqrt(max(1.0 - beta * beta, 1e-4));

  // 多普勒：粒子朝观察者运动时更亮更蓝
  float cosTheta = dot(vdir, -normalize(rayDir));
  float doppler = 1.0 / (gamma * (1.0 - beta * cosTheta));
  float beam = pow(clamp(doppler, 0.2, 4.0), 3.0);

  // 引力红移
  float grav = sqrt(max(1.0 - uRS / r, 0.0));

  // 温度：内热外冷
  float T = 7.2 * pow(uRin / max(r, 0.001), 0.70);
  vec3 base = blackbody(T * 0.9);

  vec3 col = base * density * beam * grav * uBright * 0.46;

  // 最内侧热圈
  float inner = exp(-pow((r - uRin * 1.05) / (uRin * 0.28), 2.0));
  col += vec3(1.0, 0.72, 0.42) * inner * 0.55 * uBright;

  // 盘内的细丝与湍流
  col *= 0.75 + 0.5 * fbm3(vec3(hit.xz * 2.5, uTime * 0.05));
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 dir = normalize(uCamFwd + uCamRight * uv.x * uTanHalfFov * 2.0
                                + uCamUp    * uv.y * uTanHalfFov * 2.0);

  vec3 pos = uCamPos;
  vec3 vel = dir;

  // 角动量守恒量 h^2 = |pos × vel|^2
  float h2 = dot(cross(pos, vel), cross(pos, vel));

  bool captured = false;
  vec3 accum = vec3(0.0);
  float transmittance = 1.0;

  float prevY = pos.y;
  float prevR = length(pos);

  for (int i = 0; i < STEPS; i++) {
    float r = length(pos);
    if (r < uRS) { captured = true; break; }
    if (r > 60.0 && dot(pos, vel) > 0.0) break;

    // 步长按半径自适应：近处细、远处粗
    float dt = clamp(0.055 * r, 0.012, 0.9);

    // RK2：a = -0.45 * h2 * pos / r^5（史瓦西光线方程的等价形式）
    vec3 acc = -0.45 * h2 * pos / pow(r, 5.0);
    vec3 v2 = vel + acc * dt;
    vec3 p2 = pos + v2 * dt;
    float r2 = length(p2);
    acc = -0.45 * h2 * p2 / pow(max(r2, 1e-4), 5.0);
    vec3 v3 = vel + acc * dt;
    vec3 p3 = pos + (vel + v3) * 0.5 * dt;

    // 薄盘：只在穿越盘面 y=0 时取一次交点（省，也够看）
    if (prevY * p3.y < 0.0) {
      float t = prevY / (prevY - p3.y);
      vec3 hit = mix(pos, p3, t);
      float hr = length(hit);
      if (hr > uRin && hr < uRout) {
        vec3 em;
        if (uDiscH > 0.001) {
          // 沿射线在盘面上下各采 3 点，按 |y| 指数衰减 —— 断面变成渐隐
          vec3 emAcc = vec3(0.0);
          float wsum = 0.0;
          vec3 dir = normalize(v3);
          for (int k = -3; k <= 3; k++) {
            vec3 sp = hit + dir * (float(k) * uDiscH * 0.55);
            float w = exp(-abs(sp.y) / max(uDiscH, 0.001));
            float sr = length(sp);
            if (sr > uRin && sr < uRout) {
              emAcc += discEmission(sp, dir, sr) * w;
              wsum += w;
            }
          }
          em = emAcc / max(wsum, 0.001);
        } else {
          em = discEmission(hit, normalize(v3), hr);
        }
        accum += em * transmittance;
        // Keep part of the already-lensed galaxy background visible through
        // the thin accretion disc. The integrated scene is opaque-composited,
        // so optical transparency must be represented by ray transmittance
        // here rather than by alpha-blending a second, unwarped galaxy layer.
        transmittance *= 0.42;
      }
    }

    prevY = p3.y;
    prevR = r2;
    pos = p3;
    vel = v3;

    if (transmittance < 0.02) break;
  }

  vec3 bgDir = normalize(vel);
  vec3 bg = vec3(0.0);
  // 粒子全景：和星空同一套变形（用光线最终方向采样）
  if (uHasPart > 0.5) {
    float pu = atan(bgDir.z, bgDir.x) / (2.0 * PI) + 0.5;
    float pv = acos(clamp(bgDir.y, -1.0, 1.0)) / PI;
    bg += texture(uPartTex, vec2(pu, pv)).rgb;
  }
  if (uBgOn > 0.001) {
    // Use the black-hole prototype's native directional starfield. Its
    // background is evaluated along the ray after lensing, so it moves and
    // bends naturally without stretching the full galaxy canvas over the sky.
    bg = starField(bgDir);
    if (uHasBg > 0.5) {
      float aspect = uRes.x / uRes.y;
      vec2 straightRay = vec2(dot(dir, uCamRight), dot(dir, uCamUp))
                       / max(dot(dir, uCamFwd), 0.08);
      vec2 bentRay = vec2(dot(bgDir, uCamRight), dot(bgDir, uCamUp))
                        / max(dot(bgDir, uCamFwd), 0.08);
      vec2 sampleUv = gl_FragCoord.xy / uRes;
      sampleUv.x += (bentRay.x - straightRay.x) / (2.0 * uTanHalfFov * aspect);
      sampleUv.y += (bentRay.y - straightRay.y) / (2.0 * uTanHalfFov);
      vec2 uv2 = sampleUv;
      if (aspect > uBgAspect) {
        uv2.y = 0.5 + (uv2.y - 0.5) * (uBgAspect / aspect);
      } else {
        uv2.x = 0.5 + (uv2.x - 0.5) * (aspect / uBgAspect);
      }
      float edgeFade = smoothstep(0.0, 0.035, min(min(uv2.x, uv2.y), min(1.0 - uv2.x, 1.0 - uv2.y)));
      vec4 galaxy = texture(uBgTex, clamp(uv2, 0.0, 1.0));
      galaxy.a *= edgeFade;
      bg = mix(bg, galaxy.rgb, clamp(galaxy.a, 0.0, 1.0));
    }
    bg *= uBgOn;
  }
  vec3 col = captured ? vec3(0.0) : bg * transmittance;
  col += accum;

  // 光子环：贴着视界的细亮边
  float b = length(cross(uCamPos, dir));  // 真实冲击参数（世界单位）；之前除了 |camPos| 只剩 sinθ，光子环永远不出现
  // 光子环与核球光晕都只在没被吞掉的像素上出现，否则会把视界画亮
  float lit = captured ? 0.0 : 1.0;
  float ring = exp(-pow((b - uRS * 2.598) * 9.0, 2.0));                // 临界冲击参数 ≈ 2.598 rs
  col += vec3(1.0, 0.86, 0.62) * ring * 0.32 * uBright * lit;

  // 星系核的弥漫光晕
  float glowR = b / max(uRS, 1e-3);
  float bulge = exp(-pow(glowR / 7.0, 1.5)) * 0.055
              + exp(-pow(glowR / 20.0, 1.7)) * 0.018;
  col += vec3(1.0, 0.80, 0.52) * bulge * uBright * lit;


  // 轻微色调与暗角
  col = pow(clamp(col, 0.0, 4.0), vec3(0.4545));
  float vig = 1.0 - 0.35 * dot(uv, uv);
  col *= vig;

  if (uEmbed > 0.5) {
    float a = captured ? 1.0 : clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
    outColor = vec4(col, a);
  } else {
    outColor = vec4(col, 1.0);
  }
}





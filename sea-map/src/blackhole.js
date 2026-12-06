import { CONFIG } from './config.js?v=20261201-66';
import { createBlackHoleParticles } from './blackhole-particles.js?v=ptan249753';

const VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;
const SHADER_URL = new URL('./blackhole-fragment.glsl?v=ptan49743', import.meta.url);

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

function createFallbackTexture(gl) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
}

function cameraBasis(camera) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  // 相机原点可以临时挪到某颗星（camera.target）；黑洞在世界 (0,0,0) 不动，
  // 所以相机位置 = target + 方向×距离 —— 镜头移开后黑洞自然偏出画面（他 2026-12-06 定）
  // 黑洞固定在世界上 (0,0,0)。这里只算"原点该落在屏幕的哪一点"，
  // 用和银河完全一样的投影公式（focal / depth），避免两套相机各自为政导致漂移。
  const tgt = camera.target || { x: 0, y: 0, z: 0 };
  const rightV = [cy, 0, -sy];
  const upV = [-sp * sy, cp, -sp * cy];
  const viewV = [cp * sy, sp, cp * cy];
  const ox = -tgt.x, oy = -tgt.y, oz = -tgt.z;          // 原点的世界坐标（相对相机原点）
  const sx = ox * rightV[0] + oy * rightV[1] + oz * rightV[2];
  const syv = ox * upV[0] + oy * upV[1] + oz * upV[2];
  const toward = ox * viewV[0] + oy * viewV[1] + oz * viewV[2];
  const depthO = Math.max(1e-6, camera.distance - toward);
  const focal = 0.9;
  // 屏幕像素偏移（相对画面中心）→ 转成 NDC（y 轴向下为正的约定见 shader）
  const offPxX = sx * focal / depthO;
  const offPxY = syv * focal / depthO;
  const position = [
    tgt.x + cp * sy * camera.distance,
    tgt.y + sp * camera.distance,
    tgt.z + cp * cy * camera.distance,
  ];
  // 方向只由 yaw/pitch 决定；position 里带了 target，不能拿它归一化（否则黑洞会被拽回中心）
  const forward = [-cp * sy, -sp, -cp * cy];
  let right = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)];
  const rightLength = Math.hypot(...right) || 1;
  right = right.map(value => value / rightLength);
  const up = [
    right[1] * forward[2] - right[2] * forward[1],
    right[2] * forward[0] - right[0] * forward[2],
    right[0] * forward[1] - right[1] * forward[0]
  ];
  return { position, forward, right, up };
}

function setUniforms(gl, program, values) {
  for (const [name, value] of Object.entries(values)) {
    const location = gl.getUniformLocation(program, name);
    if (typeof value === 'number') gl.uniform1f(location, value);
    else if (value.length === 2) gl.uniform2f(location, value[0], value[1]);
    else gl.uniform3fv(location, value);
  }
}

export function mountBlackHole(host, backgroundCanvas) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    pointerEvents: 'none', zIndex: '1', opacity: '0'
  });
  host.appendChild(canvas);

  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: false, antialias: false, powerPreference: 'high-performance'
  });
  if (!gl) {
    console.error('[blackhole] WebGL2 unavailable');
    return { draw() {}, destroy() { canvas.remove(); } };
  }

  const fallbackTexture = createFallbackTexture(gl);
  const galaxyTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, galaxyTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const particles = createBlackHoleParticles(gl, CONFIG);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  let program = null;
  let ready = false;
  let elapsed = 0;
  fetch(SHADER_URL)
    .then(response => {
      if (!response.ok) throw new Error(`shader HTTP ${response.status}`);
      return response.text();
    })
    .then(source => {
      program = gl.createProgram();
      gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, source.trim()));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      ready = true;
    })
    .catch(error => console.error('[blackhole] shader load failed', error));

  return {
    draw({ width, height, dt, stage, camera }) {
      canvas.style.opacity = '1';
      if (!ready) return;

      const dpr = Math.min(devicePixelRatio || 1, CONFIG.camera.dprMax);
      const renderWidth = Math.max(1, Math.round(width * dpr));
      const renderHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== renderWidth || canvas.height !== renderHeight) {
        canvas.width = renderWidth;
        canvas.height = renderHeight;
      }

      gl.viewport(0, 0, renderWidth, renderHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const positionAttribute = gl.getAttribLocation(program, 'aPos');
      gl.enableVertexAttribArray(positionAttribute);
      gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);

      // Upload only the transparent galaxy model layer. The black-hole sky is
      // generated by its own directional shader, never sampled from this canvas.
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, galaxyTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, backgroundCanvas);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

      const shaderRadius = CONFIG.blackHole.radius * CONFIG.blackHole.modelScale;
      const scale = 1 / shaderRadius;
      const basis = cameraBasis(camera);
      const visual = CONFIG.blackHole.visualScale || 1;   // 1.0 = 原版大小
      const cameraPosition = basis.position.map(value => value * scale / visual);
      setUniforms(gl, program, {
        uRes: [renderWidth, renderHeight],
        uTime: (elapsed += dt / 1000 * CONFIG.blackHole.particleTimeScale),
        uRotationDirection: CONFIG.blackHole.rotationDirection,
        uCamPos: cameraPosition,
        uCamFwd: basis.forward,
        uCamRight: basis.right,
        uCamUp: basis.up,
        uTanHalfFov: height / (2 * Math.min(width, height) * 0.9),   // 与 galaxy 的 focal 同一口径（这样两个投影才重合）
        uRS: CONFIG.blackHole.horizonScale || 1,
        uRin: shaderRadius * (CONFIG.blackHole.discInnerRadius || 2.7) * scale,
        uRout: shaderRadius * CONFIG.blackHole.discOuterRadius * scale,
        uBright: CONFIG.blackHole.discBrightness,
        uBgOn: 1,
        uHasBg: 1,
        uBgAspect: width / Math.max(1, height),
        uScreenDiameter: stage.diameter,
        uHasPart: 0,
        uDiscH: CONFIG.blackHole.discThickness || 0,
        uDust: CONFIG.blackHole.dustRing || 0,
        uEmbed: 0
      });

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, galaxyTexture);
      gl.uniform1i(gl.getUniformLocation(program, 'uBgTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fallbackTexture);
      gl.uniform1i(gl.getUniformLocation(program, 'uPartTex'), 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      particles.draw({
        camera, basis, renderWidth, renderHeight,
        distanceScale: scale,
        tanHalfFov: height / (2 * Math.min(width, height) * 0.9),
        deltaSeconds: Math.min(50, dt) / 1000
      });
    },
    destroy() {
      canvas.remove();
      particles.destroy();
      gl.deleteBuffer(buffer);
      gl.deleteTexture(fallbackTexture);
      gl.deleteTexture(galaxyTexture);
      if (program) gl.deleteProgram(program);
    }
  };
}

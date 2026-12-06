const MAX_PARTICLES = 12000;
const RING_INNER = 2.7;
let THICKNESS = 0.06;      // config.blackHole.particleThickness（原版 0.06）
let RADIUS_SCALE = 1.0;    // config.blackHole.particleRadiusScale（原版 1.0）

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source.trim());
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

function makeProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return program;
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function respawn(particle, outerRadius, initial) {
  // 一直用同一条连续分布：以前回收的粒子只生成在最外圈会做出第二道环
  particle.radius = randomBetween(RING_INNER * 1.05, outerRadius * 0.95);
  particle.angle = randomBetween(0, Math.PI * 2);
  particle.thickness = randomBetween(-THICKNESS, THICKNESS);
  particle.size = randomBetween(0.5, 1.5);
  particle.brightness = randomBetween(0.45, 1);
  particle.heat = 0;
  particle.dead = false;
}

export function createBlackHoleParticles(gl, config) {
  THICKNESS = (config.blackHole && config.blackHole.particleThickness) || 0.06;
  RADIUS_SCALE = (config.blackHole && config.blackHole.particleRadiusScale) || 1.0;
  const buffers = {
    position: new Float32Array(MAX_PARTICLES * 3),
    color: new Float32Array(MAX_PARTICLES * 3),
    size: new Float32Array(MAX_PARTICLES)
  };
  const particles = Array.from({ length: config.blackHole.particleCount }, () => {
    const particle = {};
    respawn(particle, config.blackHole.discOuterRadius, true);
    return particle;
  });
  const shaderUrls = [
    new URL('./blackhole-particle.vert?v=19', import.meta.url),
    new URL('./blackhole-particle.frag?v=19', import.meta.url)
  ];
  let program = null;
  let vao = null;
  const gpuBuffers = {};
  let ready = false;
  let errorLogged = false;

  const readyPromise = Promise.all(shaderUrls.map(url => fetch(url).then(response => {
    if (!response.ok) throw new Error(`particle shader HTTP ${response.status}`);
    return response.text();
  }))).then(([vertex, fragment]) => {
    program = makeProgram(gl, vertex, fragment);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attributes = [
      ['aPos', 3, buffers.position],
      ['aColor', 3, buffers.color],
      ['aSize', 1, buffers.size]
    ];
    for (const [name, size, data] of attributes) {
      const buffer = gl.createBuffer();
      gpuBuffers[name] = buffer;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    ready = true;
  }).catch(error => {
    if (!errorLogged) console.error('[blackhole] particle setup failed', error);
    errorLogged = true;
  });

  function advance(deltaSeconds) {
    const outerRadius = config.blackHole.discOuterRadius;
    for (const particle of particles) {
      if (particle.dead) continue;
      const r = particle.radius;
      particle.angle += Math.sqrt(0.5 / (r * r * r)) * 1.6
        * config.blackHole.particleTimeScale
        * config.blackHole.rotationDirection * deltaSeconds;
      // 所有粒子都往内漂（以前只有内侧那圈会动 → 外面那圈像静止的第二道环）
      if (r < RING_INNER * 1.9) {
        particle.radius -= deltaSeconds
          * (0.35 + (RING_INNER * 1.9 - r) * 0.55)
          / Math.max(0.6, r * 0.25);
        particle.heat = Math.min(1.6, particle.heat + deltaSeconds * 2.2);
      }
      if (particle.radius <= 1.02) respawn(particle, outerRadius, false);
      else if (particle.radius > outerRadius) particle.radius = outerRadius;
    }
  }

  function upload() {
    const outerRadius = config.blackHole.discOuterRadius;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const r = p.radius;
      buffers.position[i * 3] = Math.cos(p.angle) * r;
      buffers.position[i * 3 + 1] = p.thickness * r;
      buffers.position[i * 3 + 2] = Math.sin(p.angle) * r;
      const temperature = Math.pow(RING_INNER / Math.max(r, 0.001), 0.75);
      const red = Math.min(1, 0.55 + 0.55 * temperature + p.heat * 0.8);
      const green = Math.min(1, 0.62 + 0.30 * temperature + p.heat * 0.7);
      const blue = Math.min(1, 0.78 + 0.05 * temperature + p.heat * 0.5);
      const fade = 1 - Math.min(1, (r - outerRadius * 0.8) / (outerRadius * 0.35));
      const brightness = p.brightness * fade * config.blackHole.discBrightness * 0.62;
      buffers.color[i * 3] = red * brightness;
      buffers.color[i * 3 + 1] = green * brightness;
      buffers.color[i * 3 + 2] = blue * brightness;
      buffers.size[i] = p.size * (1 + p.heat * 0.9);
    }
    gl.bindVertexArray(vao);
    for (const [name, data] of [['aPos', buffers.position], ['aColor', buffers.color], ['aSize', buffers.size]]) {
      const location = gl.getAttribLocation(program, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, gpuBuffers[name]);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, name === 'aPos' || name === 'aColor' ? particles.length * 3 : particles.length));
    }
  }

  return {
    draw({ camera, basis, renderWidth, renderHeight, distanceScale, deltaSeconds, tanHalfFov }) {
      if (!ready) return;
      advance(deltaSeconds);
      upload();
      gl.useProgram(program);
      gl.uniform1f(gl.getUniformLocation(program, 'uPano'), 0);
      gl.uniform3fv(gl.getUniformLocation(program, 'uCamPos'), basis.position.map(value => value * distanceScale));
      gl.uniform3fv(gl.getUniformLocation(program, 'uCamFwd'), basis.forward);
      gl.uniform3fv(gl.getUniformLocation(program, 'uCamRight'), basis.right);
      gl.uniform3fv(gl.getUniformLocation(program, 'uCamUp'), basis.up);
      gl.uniform1f(gl.getUniformLocation(program, 'uTanHalfFov'), tanHalfFov || Math.tan(0.62));
      gl.uniform2f(gl.getUniformLocation(program, 'uRes'), renderWidth, renderHeight);
      gl.uniform1f(gl.getUniformLocation(program, 'uRS'), 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, particles.length);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(null);
    },
    ready: readyPromise,
    destroy() {
      if (vao) gl.deleteVertexArray(vao);
      for (const buffer of Object.values(gpuBuffers)) gl.deleteBuffer(buffer);
      if (program) gl.deleteProgram(program);
    }
  };
}


#version 300 es
precision highp float;
in vec3 vColor;
in float vFade;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float core = exp(-r2 * 18.0);
  float halo = exp(-r2 * 5.0) * 0.35;
  outColor = vec4(vColor * (core * 0.9 + halo * 0.22) * vFade, 1.0);
}


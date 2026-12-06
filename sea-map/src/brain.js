import { CONFIG } from './config.js?v=20261201-66';

const REGIONS = [
  { name: '额叶', color: '#ff777e', center: [-.48, .10, .02], bounds: [.52, .60, .78], feather: .20 },
  { name: '顶叶', color: '#ffd166', center: [-.02, .42, .02], bounds: [.54, .40, .78], feather: .18 },
  { name: '颞叶', color: '#76d99a', center: [.16, -.28, .03], bounds: [.38, .28, .52], feather: .18 },
  { name: '枕叶', color: '#75a9ff', center: [.50, .08, .02], bounds: [.30, .52, .72], feather: .18 },
  { name: '小脑', color: '#79c7df', center: [.05, -.42, .06], bounds: [.24, .20, .34], feather: .14, zoneCenter: [.05, -.50, -.08] },
  { name: '脑干', color: '#f1a46f', center: [.02, -.75, .08], bounds: [.14, .16, .22], feather: .12, zoneCenter: [.02, -.84, .02] },
  { name: '海马体', color: '#e2a6ff', center: [.02, -.02, 0], internal: true }
];

function decode(buffer) {
  const view = new DataView(buffer);
  let offset = 12;
  let json;
  let binary;

  while (offset + 8 <= view.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    offset += 8;
    const chunk = buffer.slice(offset, offset + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    if (type === 0x004e4942) binary = chunk;
    offset += length;
  }
  if (!json || !binary) throw Error('GLB 数据块不完整');

  const primitive = json.meshes[0].primitives[0];
  const readAccessor = index => {
    const accessor = json.accessors[index];
    const bufferView = json.bufferViews[accessor.bufferView];
    const bytes = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[accessor.componentType];
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
    const stride = bufferView.byteStride || bytes * components;
    const base = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    const data = new DataView(binary);

    return Array.from({ length: accessor.count }, (_, row) =>
      Array.from({ length: components }, (_, column) => {
        const position = base + row * stride + column * bytes;
        if (accessor.componentType === 5126) return data.getFloat32(position, true);
        if (accessor.componentType === 5125) return data.getUint32(position, true);
        if (accessor.componentType === 5123) return data.getUint16(position, true);
        return data.getUint8(position);
      })
    );
  };

  let vertices = readAccessor(primitive.attributes.POSITION);
  const indices = primitive.indices !== undefined
    ? readAccessor(primitive.indices).flat()
    : vertices.map((_, index) => index);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const point of vertices) point.forEach((value, axis) => {
    low[axis] = Math.min(low[axis], value);
    high[axis] = Math.max(high[axis], value);
  });

  const center = low.map((value, axis) => (value + high[axis]) / 2);
  const size = Math.max(...high.map((value, axis) => value - low[axis]));
  vertices = vertices.map(point => point.map((value, axis) => (value - center[axis]) * 1.75 / size));

  const faces = [];
  let totalArea = 0;
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = vertices[indices[index]];
    const b = vertices[indices[index + 1]];
    const c = vertices[indices[index + 2]];
    if (!a || !b || !c) continue;

    const ab = b.map((value, axis) => value - a[axis]);
    const ac = c.map((value, axis) => value - a[axis]);
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    const area = Math.hypot(...cross) / 2;
    if (area > 1e-10) {
      totalArea += area;
      faces.push({ a, b, c, cumulative: totalArea });
    }
  }
  return { faces, totalArea };
}

function surfacePoints(model, count) {
  const points = [];
  let faceIndex = 0;

  for (let index = 0; index < count; index++) {
    const target = (index + .5) / count * model.totalArea;
    while (faceIndex < model.faces.length - 1 && model.faces[faceIndex].cumulative < target) faceIndex++;
    const face = model.faces[faceIndex];
    const u = Math.sqrt((index + .5) / count);
    const v = (index * .618033988749895) % 1;
    const weights = [1 - u, u * (1 - v), u * v];
    const position = [0, 1, 2].map(axis =>
      face.a[axis] * weights[0] + face.b[axis] * weights[1] + face.c[axis] * weights[2]
    );

    points.push({ position, regionIndex: -1, weight: 0, size: .5 + ((index * 127.1) % 100) / 100 * 1.2 });
  }

  // The GLB has no semantic labels; region anchors and bounds are visual
  // model-space estimates, so keep internal anchors inside the mesh volume.
  const surfaceRegions = REGIONS.filter(region => !region.internal);
  for (const point of points) {
    let regionIndex = -1;
    let bestWeight = 0;
    for (const region of surfaceRegions) {
      const center = region.zoneCenter || region.center;
      const distance = ((point.position[0] - center[0]) / region.bounds[0]) ** 2
        + ((point.position[1] - center[1]) / region.bounds[1]) ** 2
        + ((point.position[2] - center[2]) / region.bounds[2]) ** 2;
      const weight = Math.max(0, Math.min(1, (1 + region.feather - distance) / region.feather));
      if (weight > bestWeight) {
        bestWeight = weight;
        regionIndex = REGIONS.indexOf(region);
      }
    }
    point.regionIndex = regionIndex;
    point.weight = bestWeight;
  }
  return points;
}

// Same right/up/view basis and perspective projection used by galaxy.js.
function project(point, width, height, focal, camera, modelScale) {
  const cosYaw = Math.cos(camera.yaw);
  const sinYaw = Math.sin(camera.yaw);
  const cosPitch = Math.cos(camera.pitch);
  const sinPitch = Math.sin(camera.pitch);
  const tgt = camera.target || { x: 0, y: 0, z: 0 };
  const x = point[0] * modelScale - tgt.x;
  const y = point[1] * modelScale - tgt.y;
  const z = point[2] * modelScale - tgt.z;

  const screenX = x * cosYaw - z * sinYaw;
  const screenY = -sinPitch * sinYaw * x + cosPitch * y - sinPitch * cosYaw * z;
  const towardCamera = cosPitch * sinYaw * x + sinPitch * y + cosPitch * cosYaw * z;
  const depth = camera.distance - towardCamera;
  // Scene units become sub-millimeter near the final push-in; keep the clip
  // plane small enough that the shared camera does not discard the near face.
  if (depth <= 1e-7) return null;

  return {
    x: width / 2 + screenX * focal / depth,
    y: height / 2 - screenY * focal / depth,
    depth
  };
}

export function mountBrain() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  Object.assign(canvas.style, {
    position: 'fixed', inset: '0', width: '100%', height: '100%',
    pointerEvents: 'none', zIndex: '1'
  });
  document.body.appendChild(canvas);

  let points = [];
  let loaded = false;
  fetch(new URL('../脑区/anatomical-human-brain.glb', import.meta.url))
    .then(response => {
      if (!response.ok) throw Error(`脑模型 HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then(buffer => {
      points = surfacePoints(decode(buffer), CONFIG.brain.pointCount);
      loaded = true;
    })
    .catch(error => console.error('[brain] model load failed', error));

  return {
    draw({ width, height, stage, camera }) {
      const dpr = Math.min(devicePixelRatio || 1, CONFIG.camera.dprMax);
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      context.clearRect(0, 0, width, height);
      if (stage.brain <= 0 || !loaded) return;

      const focal = Math.min(width, height) * .9;
      const targetRadiusPx = Math.min(width, height) * .4 * stage.brainScale;
      // Convert the desired on-screen brain size into shared world units so
      // the model remains centered at the common origin under the real camera.
      const modelScale = targetRadiusPx * camera.distance / focal;
      const projectedPoints = points
        .map(point => ({ ...point, projection: project(point.position, width, height, focal, camera, modelScale) }))
        .filter(point => point.projection)
        .sort((a, b) => a.projection.depth - b.projection.depth);

      context.save();
      for (const point of projectedPoints) {
        const region = point.regionIndex >= 0 ? REGIONS[point.regionIndex] : null;
        context.globalAlpha = stage.brain * (region ? .65 + .3 * point.weight : .56);
        context.fillStyle = region ? region.color : '#aeb7c4';
        context.beginPath();
        context.arc(point.projection.x, point.projection.y, Math.max(.4, point.size * .5), 0, Math.PI * 2);
        context.fill();
      }

      for (const region of REGIONS.filter(item => !item.internal)) {
        const projected = project(region.center, width, height, focal, camera, modelScale);
        if (!projected) continue;
        context.globalAlpha = stage.brain;
        context.fillStyle = region.color;
        context.beginPath();
        context.arc(projected.x, projected.y, 4, 0, Math.PI * 2);
        context.fill();
        context.font = '12px system-ui';
        context.fillText(region.name, projected.x + 8, projected.y - 7);
      }

      const hippocampus = REGIONS.find(region => region.internal);
      const hippocampusPosition = project(hippocampus.center, width, height, focal, camera, modelScale);
      if (hippocampusPosition) {
        context.globalAlpha = stage.brain;
        context.fillStyle = hippocampus.color;
        context.beginPath();
        context.arc(hippocampusPosition.x, hippocampusPosition.y, 5, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = hippocampus.color;
        context.lineWidth = 2;
        context.beginPath();
        context.arc(hippocampusPosition.x, hippocampusPosition.y, 9, 0, Math.PI * 2);
        context.stroke();
        context.fillText('海马体（内部）', hippocampusPosition.x + 12, hippocampusPosition.y - 8);
      }
      context.restore();
    },
    destroy() {
      canvas.remove();
    }
  };
}

/**
 * scene-state.js —— 整个星图的唯一可变状态（银河层 / 恒星系层 / 树层共用）。
 *
 * 所有渲染只读这个对象；所有交互只改这个对象。
 * 别的地方再存一份相机，就会出现"两层坐标对不上"（12-02 踩过）。
 */

export const LAYERS = ['galaxy', 'system', 'tree'];

export function createSceneState(initial = {}) {
  const state = {
    layer: 'galaxy',                 // galaxy | system | tree
    focusId: null,                   // 当前聚焦的记忆 id（银河层用）
    systemArm: null,                 // 当前在看的臂（system/tree 层用）
    cam: {
      yaw: 0.5,
      pitch: 0.35,
      dist: 2.6,
      target: { x: 0, y: 0, z: 0 },  // 看向哪（拖模型 = 移动 target 或改 yaw/pitch）
      minDist: 0.5,
      maxDist: 6.0,
    },
    paused: false,
    stack: [],                       // Esc 栈：['panel','tree'] 这种
    ...initial,
  };

  // 简单订阅：谁关心变化就注册一下（不引入框架）
  const subs = new Set();
  state.subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };
  state.emit = () => { for (const fn of subs) fn(state); };

  /** 进一层（同时记进 Esc 栈） */
  state.push = (layer, extra = {}) => {
    state.stack.push({ layer: state.layer, focusId: state.focusId, systemArm: state.systemArm });
    state.layer = layer;
    Object.assign(state, extra);
    state.emit();
  };

  /** 退一层；返回退到哪一层（'galaxy' 表示已在最外层） */
  state.pop = () => {
    const prev = state.stack.pop();
    if (!prev) return state.layer;
    state.layer = prev.layer;
    state.focusId = prev.focusId ?? null;
    state.systemArm = prev.systemArm ?? null;
    state.emit();
    return state.layer;
  };

  state.clearStack = () => { state.stack.length = 0; state.layer = 'galaxy'; state.emit(); };

  return state;
}

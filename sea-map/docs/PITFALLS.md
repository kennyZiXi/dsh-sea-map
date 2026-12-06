# 踩坑全集（sea-map）

按"症状 → 原因 → 怎么修"写，方便直接搜症状。
这些都是真踩过的，不是理论。

---

## 1. 改了代码，页面没变化

**症状**：文件明明改了，刷新页面还是旧样子；甚至改了函数内部逻辑都没反应。

**原因**：ES module 被浏览器缓存。`index.html` 里 `import './src/x.js?v=20261205'` 的版本号没变，
浏览器就用缓存里那份。

**修法**

```html
<!-- index.html -->
<script type="module" src="src/main.js?v=20261206-1"></script>
```

```js
// 模块之间 import 也要带版本
import { mountGalaxy } from './galaxy.js?v=20261206-1';
```

**排查技巧**：在页面里 `String(window.__某个函数).slice(0,120)`，
和磁盘上的源码对一眼 —— 不一致就是被缓存/被旧模块覆盖了。

---

## 2. 黑洞 / 粒子跟着相机漂移，越走越偏

**症状**：相机原点挪到某颗星之后，银河的星星不动，但黑洞（和它的粒子）慢慢偏出原位，
偏离量随距离变大。

**原因**：三层各自用了一套投影：

```
银河（canvas 2D）  px = 中点 + (x/depth) × focal，focal = min(w,h) × 0.9
黑洞（着色器）      uTanHalfFov = tan(0.62) ≈ 0.725
粒子（GL 点）       又自己写死 tan(0.62)
```

同一个世界原点被算成两个屏幕位置，比例因子不同 → 偏差 ∝ 距离。

**修法**

```js
// blackhole.js
uTanHalfFov: height / (2 * Math.min(width, height) * 0.9)   // 和 galaxy 的 focal 同源

// 传给粒子层同一个值
particles.draw({ ..., tanHalfFov: height / (2 * Math.min(width, height) * 0.9) });

// 方向只由 yaw/pitch 决定，不要拿带 target 的 position 去归一化
const forward = [-cp * sy, -sp, -cp * cy];
```

---

## 3. 相机平移后，点击的星和打开的星不是同一颗

**症状**：平移（或改原点）之后，点 A 星弹出 B 星的卡片；越靠边错得越多。

**原因**：画面搬了，但点击命中用的还是"没搬之前"的坐标。

**修法**：如果确实搬了画布，命中计算要扣掉同一个偏移：

```js
const pan = window.__seaPan || { x: 0, y: 0 };
const cx = ev.clientX - rect.left - pan.x;
const cy = ev.clientY - rect.top - pan.y;
```

**更彻底的做法**：别搬画布。搬 `camera.target`，让投影自己算。

---

## 4. 平移时画面露出黑边

**症状**：相机"移动"时，屏幕边缘出现纯黑的一条/一块。

**原因**：用 `ctx.translate` 搬画布内容，搬出去的地方没有内容可画。

**修法**：同上 —— 改 `camera.target` 而不是 `ctx.translate`。
（如果一定要搬，得同时放大到足够覆盖，公式：`k ≥ 1 + 2×|pan| / 边长`。）

---

## 5. 函数明明写了，运行时却是 `undefined`

**症状**：`TypeError: window.__xxx is not a function`，但源码里搜得到定义。

**原因**：定义被插进了另一个函数体里（脚本按锚点替换时缩进/位置猜错），
只有那个函数执行到才会定义。

**修法**：

```js
// 放在模块顶层，别在函数里
window.__seaFlyLink = (id) => { ... };
```

验证：页面里 `typeof window.__xxx` 应为 `"function"`。

---

## 6. `ReferenceError: Cannot access 'distance' before initialization`

**症状**：加了调试/绘制代码后，整个 `draw` 直接报错，画面全黑。

**原因**：`let/const` 有 TDZ（暂时性死区），代码插在了变量声明之前。

**修法**：把新代码放到它依赖的变量**之后**；或者用 `var`（不推荐）。

---

## 7. `let` 声明写在函数后面，函数一调用就抛错

**症状**：调用某个开关函数（例如"暂停自转"）没有任何效果，控制台一条异常，整个调用链静默中断。

**原因**：

```js
window.__pause = (on) => { PAUSED = on; };   // 这里赋值
let PAUSED = false;                          // 声明在后面 → TDZ
```

**修法**：声明提到使用之前（模块顶部）。

---

## 8. 展开记忆后"什么都不动了"

**症状**：91% 之后黑洞不再变大，像定格。

**原因**：`if (!ready || stage.blackHole < 0.001) return;` ——
淡出权重到 0 之后整个层停工，画布停留在最后一帧。

**修法**：去掉基于透明度的 early-return，只保留 `if (!ready) return;`；
透明度用 `canvas.style.opacity` 控制，别用它决定"画不画"。

---

## 9. 渐隐让背景透出来

**症状**：黑洞边缘发灰、能看见后面的银河，像是半透明。

**原因**：`canvas.style.opacity = stage.blackHole` 把整层淡出了。

**修法**：需要"不透明黑洞 + 周围透出银河"时，应该用 alpha 输出（`uEmbed`）
或只贴"洞口那一块"，而不是整体调 opacity。

---

## 10. 心流点击后镜头回了原点，没飞过去

**症状**：点心流条目，卡片换了（或收起），镜头却先回中心再飞，或者干脆不飞。

**原因**：点心流会触发"收起卡片"，而"收起"被当作"关闭"处理 → 触发回原点；
两者在同一帧竞争。

**修法**：飞行期间置一个标记，关闭处理器遇到它就 `return`：

```js
window.__seaFlying = true;
// ...飞...
setTimeout(() => { window.__seaFlying = false; }, 1400);
// 关闭处理器
if (window.__seaFlying) return;
```

---

## 11. 两个模型"合成到一张画布"后互相干扰

**症状**：把独立 canvas 的层合并到主画布后，其中一层被压暗 / 出现重影 / 整屏发黑。

**原因**：每层本来都是全屏画布。整块 `drawImage` 上去时，
它自己的背景（黑或半透明）会盖住别的层。

**修法**：二选一 ——
- 只贴"这一层真正覆盖的那块矩形"（按投影算 bbox），其余像素不参与合成；
- 或者输出带 alpha 的纹理，并且 GL 上下文与着色器的 `premultipliedAlpha` 口径一致。

---

## 12. 三个模型的世界比例不是"摆在一起"，而是相差几百倍

**症状**：以为"飞到星上还能看见黑洞"，结果黑洞小到看不见。

**原因**：按世界单位，银河半径 96,154、黑洞 100、脑区 10（比例 962 : 1 : 0.1）。
一颗普通星离黑洞中心约 5 万单位 = 500 多个黑洞半径。

**结论**：这不是 bug —— 飞到星上时黑洞本来就应该小到看不见。
如果你想要"永远看得见黑洞"，它就不能是"世界里的物体"，得当成贴在镜头前的元素。

---

## 13. 用 CSS transform 搬 WebGL 覆盖层会把它放大错位

**症状**：给 WebGL 层的 canvas 加 `transform: translate(...)` 之后，洞变成占满屏的巨洞。

**原因**：WebGL 层是按视口尺寸渲染的，CSS 位移等于把整块画布搬走并改变它的绘制区域。

**修法**：别用 CSS 搬；改它自己的相机 uniform，或者按 bbox 贴图。

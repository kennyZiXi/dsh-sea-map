# 识海星图 · sea-map

> 把记忆画成星系的浏览器小宇宙。**没有构建步骤、没有后端、没有依赖** ——
> `python -m http.server` 起个静态服务就能跑；`data/sea-stars.json` 一换就是另一片星空。

**版本 v1.0.0** ｜ 纯前端 canvas 2D + WebGL2 ｜ 见 [`VERSIONS.md`](./VERSIONS.md)

---

## 0. 30 秒上手

```bash
python -m http.server 8766 --directory sea-map
# 打开 http://127.0.0.1:8766/
```

没有 `data/sea-stars.json` 时星图是黑的（灰点是空位、亮星才是有记忆的槽）。
数据格式见文末。

---

## 1. 功能目录（想做 X → 改哪里）

**这张表是这个仓库最重要的东西。** 想改什么，直接在左边找。

| 我想…… | 改这里 | 关键位置 |
|---|---|---|
| 改旋臂数量/颜色/名字 | `src/config.js` 里由数据决定的 `arms`；`config-world.json` 是数据源 | `galaxy.js` 的 `ARM_COLORS` / `ARM_ORDER` |
| 改螺旋形状（更长/更弯/更粗） | `config-world.json` → `spiral.rOuter / thetaMax / jitterWidth` | `tools`（生成数据的那侧） |
| 改银河自转速度 / 方向 | `config.js` → `galaxy.rotationSpeed`、`rotationDirection` | `galaxy.js` 每次 `draw` 累加 `galaxyRotationTime` |
| 让星星更大/更小/更亮 | `config.js` → `galaxy.particles`、`starGlowThreshold`；单颗看数据里的 `salience` / `w` | `galaxy.js` 的 `drawParticles` |
| 改选中星的高亮（光晕/十字/环） | `galaxy.js` 搜 `选中的记忆星：亮星效果` | `HIGHLIGHT_ID` 控制 |
| 改心流连线的明暗/粗细 | `galaxy.js` 搜 `选中星到心流星` | `LINK_MAIN / LINK_IDS / LINK_BRIGHT` |
| 改点星行为（只高亮 vs 开卡片） | `src/main.js` → `__seaOpenStarNew` | 高亮 `__seaHighlight`，连线 `__seaLinks` |
| 展开/收起卡片的行为 | `src/main.js` → `mc-expand` / `mc-close` 两个监听 | 飞行 `__seaMoveViewToStar` |
| 改卡片外观（尺寸/颜色/圆角） | `src/card.js` 顶部 `<style>` | `mountCard()` 返回 `preview/expand/hide` |
| 改相机怎么转/缩放/平移 | `src/interaction.js`；相机本体在 `src/camera.js` | `yaw/pitch/distance/target` |
| 改"推进"曲线（银河→黑洞→脑区） | `src/camera.js` → `get distance()`、`NODES` | `dStart/dHole/dBrain` 由半径推 |
| 展开星星时镜头飞过去 | `src/main.js` → `camGoal` + 每帧缓动 | `_seaMoveViewToStar` |
| 关闭卡片回到哪 | `src/main.js` → `mc-close` | `camProgressGoal = 0.15` |
| 黑洞大小/亮度/盘的宽度 | `config.js` → `blackHole.*` | 见下面参数表 |
| 黑洞盘的粒子（多少/多粗/多厚） | `config.js` → `blackHole.particleCount / particleThickness / particleRadiusScale` | `blackhole-particles.js` |
| 脑区点云 | `config.js` → `brain.pointCount` | `src/brain.js` |
| 换/加数据源 | `data/sea-stars.json`；生成脚本不在此仓库 | `galaxy.js` 的 `fetch('./data/sea-stars.json')` |
| 加新的一层（比如"星云层"） | 实现 `{ draw({ctx,width,height,dt,stage,camera}), destroy? }` | `main.js` 的 `layers` 数组 |

---

## 2. 参数总表（`src/config.js`）

### 银河

| 键 | 默认 | 作用 | 备注 |
|---|---|---|---|
| `galaxy.radius` | `1` | 银河半径（世界单位，其他尺寸都以它为 1） | 改它等于改整个尺度 |
| `galaxy.particles` | `16000` | 螺旋粒子数 | 越大越密、越吃 GPU |
| `galaxy.rotationSpeed` | `0.02` | 自转速度 | 展开卡片时会暂停 |
| `galaxy.starGlowThreshold` | `1.25` | 亮星阈值 | 越小越多星发光 |
| `galaxy.coreParticles / coreRadius / coreScale` | — | 中心白色锥体的形状 | 视觉调参区 |

### 黑洞（全部以"视界半径"为单位）

| 键 | 默认 | 作用 |
|---|---|---|
| `blackHole.radius` | `0.008` | 视界半径（世界单位） |
| `blackHole.modelScale` | `0.13` | 再缩一次（原型的比例） |
| `blackHole.visualScale` | `1.0` | 整体观感放大（1 = 原版） |
| `blackHole.horizonScale` | `1.0` | 只放大黑核 |
| `blackHole.discInnerRadius` | `2.7` | 吸积盘内缘（≈3 Rs） |
| `blackHole.discOuterRadius` | `12` | 吸积盘外缘 |
| `blackHole.discThickness` | `0` | 盘的垂直厚度（0 = 薄纸） |
| `blackHole.discBrightness` | `1.0` | 盘亮度 |
| `blackHole.dustRing` | `1` | 着色器尘埃带开关 |
| `blackHole.particleCount` | `6000` | 粒子数 |
| `blackHole.particleThickness` | `0.06` | 粒子层的垂直厚度 |
| `blackHole.particleRadiusScale` | `1.0` | 粒子环的半径倍数 |

### 相机

| 键 | 默认 | 作用 |
|---|---|---|
| `camera.startDistance` | `1.967` | 0% 时相机离原点多远 |
| `camera.blackHoleFullScreenAt` | `0.9` | 哪个进度黑洞刚好铺满屏 |
| `camera.focalFactor` | `0.9` | 焦距系数（**三层投影必须共用这个口径**） |
| `camera.wheelStep` | `0.00018` | 滚轮一格推进多少 |

---

## 3. 踩过的坑（症状 → 原因 → 修法）

完整版见 [`docs/PITFALLS.md`](./docs/PITFALLS.md)。这里放最常撞的五条：

| 症状 | 原因 | 修法 |
|---|---|---|
| 改了代码，页面没变化 | ES module 被浏览器缓存 | 升 `?v=`（**每次改都要升**） |
| 黑洞/粒子跟着相机原点漂，越走越偏 | 三层用了不同视场角（tan vs focal） | `uTanHalfFov = height / (2 * min(w,h) * 0.9)`，粒子层也要传同一个值 |
| 相机平移后点击星对不上 | 画布平移了，命中坐标没扣平移量 | 别用画布平移假装相机移动；用 `camera.target` |
| 平移时画面露出黑边 | 画布内容被搬走了、边缘没内容 | 同上：不要搬画布 |
| 函数明明定义了，运行时 `undefined` | 定义被插进了另一个函数体里 | 放模块顶层；`typeof window.xxx` 确认 |

---

## 4. 模块契约（想加/换一层时看）

每个 layer 只需要：

```js
{
  draw({ ctx, width, height, dt, stage, camera }) { /* 想画什么画什么 */ },
  destroy?.() {}
}
```

`main.js` 把 `layers` 三件依次画到同一张 canvas 上（这就是"三件套合成"）。
`camera.target` 是"相机原点"，默认 `{0,0,0}`；点星展开时临时挪到那颗星，
**所有层都必须用同一套投影**，否则就会漂（见坑 2）。

---

## 5. 数据格式（`data/sea-stars.json`）

```jsonc
{
  "arms": [{ "name": "与他的一切", "color": "#ff6fae" }],
  "stars": [{
    "id": "m-0001",
    "arm": 0, "slot": 12,
    "orbit": "与他的一切", "sub": "日常",
    "text": "记忆正文……",
    "title": "卡片标题（可省略）",
    "salience": 4, "w": 39.5, "core": false,
    "createdAt": 1730000000000,
    "edges": [{ "to": "m-0002", "why": "共用标签：preference" }]
  }]
}
```

`edges` 既是卡片里"✦ 心流"那一栏，也是连线和飞行的依据。
仓库不含真实数据（私人），自己生成一份即可。

---

## 6. 目录

```
index.html                     页面骨架
src/main.js                    合成层 + 相机飞行 + 卡片事件
src/galaxy.js                  银河：粒子、记忆星、高亮、心流连线
src/blackhole.js               黑洞主体（全屏 ray-marching）
src/blackhole-particles.js     吸积盘粒子
src/brain.js                   脑区点云
src/camera.js                  相机（含可切换的原点 target）
src/config.js                  所有可调参数
src/card.js                    记忆卡片
src/interaction.js             全局交互
src/scene-state.js             层状态
src/hole2d.js                  备用：纯 2D 投影黑洞（实验，未挂载）
src/sky-background.js          背景星
```

MIT License.

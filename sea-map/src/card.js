/**
 * card.js —— 记忆卡片（外观参考 companion-memory 那套：右下角小卡 → 点击展开）。
 *
 * 独立模块：只吃一个"卡片数据"对象，渲染 DOM，不读全局状态、不碰渲染。
 *
 * 用法：
 *   import { mountCard } from './card.js';
 *   const card = mountCard();                       // 挂到 body
 *   card.preview({ ... });                          // 右下角小卡
 *   card.expand();                                  // 展开成大卡
 *   card.hide();                                    // 收起
 *
 * 卡片数据：
 *   {
 *     title: '第一次叫老婆',
 *     content: '……正文……',
 *     who: '与他的一切 · 事件',        // 顶部一行小字
 *     pinned: true,
 *     stats: { strength: 0.86, recalls: 12, lastSeen: '11小时前',
 *              created: '2026.10.29', importance: 5, halfLife: '∞' },
 *     tags: ['星图', '初', '重要时刻'],
 *     links: [{ label: '意思相近 60%', text: '叫老婆的条件…', onClick(){} }]
 *   }
 */

const STYLE = `
.mc{position:fixed;right:20px;bottom:20px;width:440px;z-index:60;
  background:
    radial-gradient(120% 90% at 12% 0%, rgba(120,190,255,.22), transparent 60%),
    radial-gradient(120% 90% at 100% 100%, rgba(255,150,205,.20), transparent 62%),
    rgba(20,26,38,.72);
  border:1px solid rgba(170,210,255,.36);border-radius:18px;
  color:#e8eefb;font:13px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;
  box-shadow:0 18px 60px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.10);
  backdrop-filter:blur(20px) saturate(1.35);
  transition:width .22s ease, max-height .28s ease, opacity .18s ease;
  max-height:165px;overflow:hidden;cursor:pointer}
.mc.open{width:440px;max-height:79vh;overflow:auto;cursor:default}
.mc .hd{display:flex;align-items:baseline;gap:8px;padding:12px 14px 6px}
.mc .who{color:#8fa6c4;font-size:11.5px;letter-spacing:.02em}
.mc .star{color:#ffd27a}
.mc .close{margin-left:auto;background:none;border:0;color:#8fa6c4;font-size:16px;cursor:pointer;line-height:1;padding:0 2px;display:none}
.mc.open .close{display:block}
.mc .ttl{padding:0 14px;font-weight:600;font-size:14px;color:#fff}
.mc .txt{padding:4px 14px 10px;color:#c9d6ea;font-size:12.5px;line-height:1.7}
.mc.open .txt{max-height:none}
.mc .txt.fade{-webkit-mask-image:linear-gradient(#000 60%,transparent);mask-image:linear-gradient(#000 60%,transparent)}
.mc .more{display:block;padding:8px 14px 11px;margin-top:2px;color:#8fa9d6;font-size:11.5px;
  border-top:1px solid rgba(170,210,255,.14)}
.mc .grid{display:none;grid-template-columns:1fr 1fr;gap:1px;margin:2px 12px 10px;
  background:rgba(255,255,255,.06);border-radius:10px;overflow:hidden}
.mc.open .grid{display:grid}
.mc .grid div{background:rgba(18,24,36,.55);padding:8px 10px;color:#8fa6c4;font-size:11px}
.mc .grid b{display:block;color:#eaf2ff;font-size:12.5px;font-weight:600;margin-top:2px}
.mc .bar{height:3px;background:rgba(255,255,255,.12);border-radius:2px;margin-top:5px;overflow:hidden}
.mc .bar span{display:block;height:100%;background:linear-gradient(90deg,#5fb0ff,#8ee0c8)}
.mc .tags{display:none;padding:0 14px 10px;color:#7f9bd0;font-size:11.5px}
.mc.open .tags{display:block}
.mc .links{display:none;padding:0 12px 14px}
.mc.open .links{display:block}
.mc .links h5{margin:4px 2px 6px;color:#8fa6c4;font-size:11.5px;font-weight:500}
.mc .ln{display:block;width:100%;text-align:left;background:rgba(140,190,255,.14);
  border:1px solid rgba(140,190,255,.16);border-radius:10px;padding:7px 9px;margin:5px 0;
  color:#cddcf3;font:12px/1.5 system-ui,sans-serif;cursor:pointer}
.mc .ln:hover{background:rgba(90,140,220,.20)}
.mc .ln small{display:block;color:#7f9bd0;font-size:10.5px;margin-bottom:2px}
`;

export function mountCard(opts = {}) {
  if (!document.getElementById('mc-style')) {
    const s = document.createElement('style');
    s.id = 'mc-style';
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const el = document.createElement('div');
  el.className = 'mc';
  el.style.display = 'none';
  document.body.appendChild(el);

  let data = null;
  const api = {
    get element() { return el; },

    /** 右下角小卡（只露标题 + 两行） */
    preview(d) {
      if (el.classList.contains('open')) el.dispatchEvent(new CustomEvent('mc-close'));   // 收起也算关闭
      data = d;
      el.classList.remove('open');
      el.style.display = 'block';
      el.innerHTML = `
        <div class="hd"><span class="who">${d.who || ''}</span>${d.pinned ? '<span class="star">★</span>' : ''}
          <button class="back" title="返回上一颗星" style="display:none">←</button><button class="close" title="收起">×</button></div>
        ${d.title ? `<div class="ttl">${escapeHtml(d.title)}</div>` : ''}
        <div class="txt fade">${escapeHtml((d.content || '').slice(0, 90))}${(d.content || '').length > 90 ? '…' : ''}</div>
        <div class="more">点击展开 ▸</div>`;
      el.querySelector('.close').onclick = (e) => { e.stopPropagation(); api.hide(); };
      const pb = el.querySelector('.back');
      if (pb) {
        pb.style.display = data.onBack ? 'inline-block' : 'none';
        pb.onclick = (e) => { e.stopPropagation(); if (data.onBack) data.onBack(); };
      }
      el.onclick = () => api.expand();
    },

    /** 展开成完整卡 */
    expand() {
      if (!data) return;
      el.classList.add('open');
      el.dispatchEvent(new CustomEvent('mc-expand', { detail: data }));
      const s = data.stats || {};
      const pct = Math.round((s.strength ?? 0) * 100);
      el.innerHTML = `
        <div class="hd"><span class="who">${data.who || ''}</span>${data.pinned ? '<span class="star">★ 钉住</span>' : ''}
          <button class="back" title="返回上一颗星" style="display:none">←</button>
          <button class="close" title="收起">×</button></div>
        ${data.title ? `<div class="ttl">${escapeHtml(data.title)}</div>` : ''}
        <div class="txt">${escapeHtml(data.content || '')}</div>
        <div class="grid">
          <div>记忆强度<b>${pct}%</b><div class="bar"><span style="width:${pct}%"></span></div></div>
          <div>被想起<b>${s.recalls ?? 0} 次</b></div>
          <div>上次想起<b>${s.lastSeen || '—'}</b></div>
          <div>写下于<b>${s.created || '—'}</b></div>
          <div>重要度<b>${'★'.repeat(Math.max(0, Math.min(5, s.importance ?? 3)))}</b></div>
          <div>半衰期<b>${s.halfLife ?? '—'}</b></div>
        </div>
        ${(data.tags || []).length ? `<div class="tags"># ${data.tags.map(escapeHtml).join('　# ')}</div>` : ''}
        ${(data.links || []).length ? `<div class="links"><h5>✦ 心流 · 牵出来的</h5>${
          data.links.map((l, i) => `<button class="ln" data-i="${i}"><small>${escapeHtml(l.label || '')}</small>${escapeHtml((l.text || '').slice(0, 30))}…</button>`).join('')
        }</div>` : ''}`;
      el.querySelector('.close').onclick = (e) => { e.stopPropagation(); api.preview(data); };
      const pb2 = el.querySelector('.back');
      if (pb2) {
        pb2.style.display = data.onBack ? 'inline-block' : 'none';
        pb2.onclick = (e) => { e.stopPropagation(); if (data.onBack) data.onBack(); };
      }
      el.querySelectorAll('.ln').forEach((b) => {
        b.onclick = (e) => { e.stopPropagation(); const l = (data.links || [])[+b.dataset.i]; if (l && l.onClick) l.onClick(); };
        b.onmouseenter = (e) => { e.stopPropagation(); el.dispatchEvent(new CustomEvent('mc-hoverlink', { detail: { index: +b.dataset.i } })); };
        b.onmouseleave = (e) => { e.stopPropagation(); el.dispatchEvent(new CustomEvent('mc-hoverlink', { detail: { index: -1 } })); };
      });
      el.onclick = null;
    },

    hide() { el.dispatchEvent(new CustomEvent('mc-close')); el.style.display = 'none'; el.classList.remove('open'); },
    get isOpen() { return el.classList.contains('open'); },
  };
  return api;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

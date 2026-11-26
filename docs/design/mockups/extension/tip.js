// 轻量工具提示：悬停和键盘聚焦都出，Esc 关闭。凡带 data-tip 的元素都有。
(() => {
  const tip = document.createElement("div");
  tip.id = "tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
  document.body.append(tip);
  function showTip(el) {
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    const top = r.top - h - 8 >= 8 ? r.top - h - 8 : r.bottom + 8;
    tip.style.left = `${left}px`; tip.style.top = `${top}px`;
  }
  function hideTip() { tip.hidden = true; }
  window.hideTip = hideTip;
  const tipTarget = (e) => e.target.closest?.("[data-tip]");
  document.addEventListener("mouseover", (e) => { const el = tipTarget(e); if (el) showTip(el); });
  document.addEventListener("mouseout", (e) => { if (tipTarget(e)) hideTip(); });
  document.addEventListener("focusin", (e) => { const el = tipTarget(e); if (el && e.target.matches(":focus-visible")) showTip(el); });
  document.addEventListener("focusout", hideTip);
})();

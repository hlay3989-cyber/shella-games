// شريط الأدوات تحت الهيدر (فيه زرار الإيقاف المؤقت وزرار الصوت جنب بعض من غير ما يغطّوا حاجة)
export function getToolsRow() {
  let row = document.getElementById('tools-row');
  if (row && row.isConnected) return row;
  row = document.createElement('div'); row.id = 'tools-row';
  // الصف بيتثبّت تحت الهيدر ويقف عنده (مش بيطلع فوقه)، وطبقته أقل من الشات (1000) فمش بيغطّي عليه
  row.style.cssText = 'display:flex;direction:ltr;align-items:center;gap:8px;padding:6px 12px 6px;position:relative;z-index:500;background:var(--bg,#0a0a14);';
  const hd = findHeader();
  if (hd && hd.parentElement) {
    hd.insertAdjacentElement('afterend', row);
    const fit = () => {
      try {
        const pos = getComputedStyle(hd).position;
        if (pos === 'sticky' || pos === 'fixed') { row.style.position = 'sticky'; row.style.top = Math.round(hd.getBoundingClientRect().height) + 'px'; }
        else { row.style.position = 'relative'; row.style.top = ''; }
      } catch (e) {}
    };
    fit(); window.addEventListener('resize', fit); setTimeout(fit, 400); setTimeout(fit, 1500);
  } else { row.style.cssText += 'position:fixed;top:150px;left:0;right:0;z-index:500;'; document.body.appendChild(row); }
  return row;
}
export function findHeader() {
  const h = document.querySelector('header'); if (h) return h;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = w.nextNode())) {
    if (n.nodeValue && n.nodeValue.includes('ألعاب شيلا')) {
      let el = n.parentElement;
      while (el && el.parentElement && el.parentElement !== document.body && el.getBoundingClientRect().width < window.innerWidth * 0.95) el = el.parentElement;
      return el;
    }
  }
  return null;
}

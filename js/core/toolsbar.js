// شريط الأدوات تحت الهيدر (فيه زرار الإيقاف المؤقت وزرار الصوت جنب بعض من غير ما يغطّوا حاجة)
export function getToolsRow() {
  let row = document.getElementById('tools-row');
  if (row && row.isConnected) return row;
  row = document.createElement('div'); row.id = 'tools-row';
  row.style.cssText = 'display:flex;direction:ltr;align-items:center;gap:8px;padding:6px 12px 0;position:relative;z-index:9600;';
  const hd = findHeader();
  if (hd && hd.parentElement) hd.insertAdjacentElement('afterend', row);
  else { row.style.cssText += 'position:fixed;top:150px;left:0;right:0;z-index:9000;'; document.body.appendChild(row); }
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

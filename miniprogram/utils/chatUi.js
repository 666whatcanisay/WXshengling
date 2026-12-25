// Presentation only: safe rich-text nodes, never HTML from model/user content.
function messageNodes(value) {
  return String(value || '').split('\n').map(line => {
    const heading = /^#{1,3}\s+/.test(line);
    const text = line.replace(/^#{1,3}\s+/, '').replace(/^[-*]\s+/, '• ');
    const children = [];
    let start = 0;
    const pattern = /\*\*([^*\n]+)\*\*/g;
    let match;
    while ((match = pattern.exec(text))) {
      if (match.index > start) children.push({ type: 'text', text: text.slice(start, match.index) });
      children.push({ name: 'strong', children: [{ type: 'text', text: match[1] }] });
      start = match.index + match[0].length;
    }
    if (start < text.length) children.push({ type: 'text', text: text.slice(start) });
    return { name: 'div', attrs: { style: 'min-height:0.75em;line-height:1.65;' + (heading ? 'font-weight:700;' : '') }, children };
  });
}
function visibleRows(count) {
  return Number.isFinite(Number(count)) ? Math.max(1, Math.min(4, Math.ceil(Number(count)))) : 1;
}
module.exports = { messageNodes, visibleRows };

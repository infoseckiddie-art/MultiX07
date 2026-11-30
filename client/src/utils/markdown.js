function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(value) {
  return value
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noreferrer noopener" target="_blank">$1</a>');
}

export function renderMarkdown(markdown = '') {
  const source = String(markdown).replace(/<br\s*\/?>/gi, '\n');
  const lines = source.split(/\r?\n/);
  const html = [];
  let list = null;

  const closeList = () => {
    if (list) {
      html.push(`<ul>${list.join('')}</ul>`);
      list = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      if (!list) list = [];
      list.push(`<li>${inline(escapeHtml(line.replace(/^[-*]\s+/, '')))}</li>`);
      continue;
    }
    closeList();
    if (line.startsWith('### ')) html.push(`<h3>${inline(escapeHtml(line.slice(4)))}</h3>`);
    else if (line.startsWith('## ')) html.push(`<h2>${inline(escapeHtml(line.slice(3)))}</h2>`);
    else if (line.startsWith('# ')) html.push(`<h1>${inline(escapeHtml(line.slice(2)))}</h1>`);
    else html.push(`<p>${inline(escapeHtml(line))}</p>`);
  }
  closeList();
  return html.join('');
}

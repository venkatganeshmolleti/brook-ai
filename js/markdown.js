// ── BROOK Safe Markdown Renderer ──

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(url) {
  const trimmed = String(url || '').trim();
  if (/^(https?:\/\/|mailto:|#)/i.test(trimmed)) return trimmed;
  return '#';
}

export function extractBrookActions(raw) {
  const actions = [];
  const regex = /<brook_action>([\s\S]*?)<\/brook_action>/gi;
  const cleaned = String(raw || '').replace(regex, (_, jsonText) => {
    try {
      const parsed = JSON.parse(jsonText.trim());
      if (parsed && typeof parsed === 'object' && parsed.type) {
        actions.push(parsed);
      }
    } catch {
      // Ignore malformed action blocks cleanly
    }
    return '';
  });
  return { text: cleaned.trim(), actions };
}

export function stripPartialActionTag(raw) {
  // While streaming, hide incomplete <brook_action>... tail so users don't see raw JSON flash
  const idx = raw.search(/<brook_action\b/i);
  if (idx === -1) return raw;
  const closeIdx = raw.indexOf('</brook_action>', idx);
  if (closeIdx === -1) return raw.slice(0, idx).trimEnd();
  return extractBrookActions(raw).text;
}

export function renderMarkdown(input) {
  const src = String(input ?? '').replace(/\r\n/g, '\n');

  // 1. Stash fenced code blocks safely before escaping
  const codeBlocks = [];
  let text = src.replace(/```([a-zA-Z0-9_+#.-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const token = `\u0000CODE_${codeBlocks.length}\u0000`;
    codeBlocks.push({
      lang: (lang || 'text').toLowerCase(),
      code: code.replace(/\n$/, '')
    });
    return token;
  });

  // 2. Escape ALL remaining HTML to prevent XSS
  text = escapeHtml(text);

  // 3. Stash inline code spans
  const inlineCodes = [];
  text = text.replace(/`([^`\n]+)`/g, (_, code) => {
    const token = `\u0000INLINE_${inlineCodes.length}\u0000`;
    inlineCodes.push(code);
    return token;
  });

  // 4. Block-level parsing (tables, lists, headings, blockquotes, hr, paragraphs)
  const lines = text.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Standalone code block placeholder
    if (/^\u0000CODE_\d+\u0000$/.test(line.trim())) {
      out.push(line.trim());
      i++;
      continue;
    }

    // Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      out.push('<hr class="md-hr">');
      i++;
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      out.push(`<h${level} class="md-h md-h${level}">${formatInline(hMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^&gt;\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^&gt;\s?/, ''));
        i++;
      }
      out.push(`<blockquote class="md-quote">${qLines.map(formatInline).join('<br>')}</blockquote>`);
      continue;
    }

    // GFM Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]+\|?\s*$/.test(lines[i + 1])
    ) {
      const parseRow = row =>
        row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const headers = parseRow(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        bodyRows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map(h => `<th>${formatInline(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map(r => `<tr>${headers.map((_, idx) => `<td>${formatInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      out.push(`<ul class="md-list">${items.map(it => `<li>${formatInline(it)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      out.push(`<ol class="md-list">${items.map(it => `<li>${formatInline(it)}</li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\u0000CODE_\d+\u0000$/.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^&gt;\s?/.test(lines[i]) &&
      !/^\s*([-*_]){3,}\s*$/.test(lines[i])
    ) {
      pLines.push(lines[i]);
      i++;
    }
    out.push(`<p class="md-p">${pLines.map(formatInline).join('<br>')}</p>`);
  }

  let html = out.join('');

  // 5. Restore inline code
  html = html.replace(/\u0000INLINE_(\d+)\u0000/g, (_, idx) => {
    return `<code class="md-inline-code">${inlineCodes[Number(idx)]}</code>`;
  });

  // 6. Restore fenced code blocks with header bar
  html = html.replace(/\u0000CODE_(\d+)\u0000/g, (_, idx) => {
    const block = codeBlocks[Number(idx)];
    const lang = escapeHtml(block.lang || 'text');
    const escaped = escapeHtml(block.code);
    const linesCount = block.code ? block.code.split('\n').length : 0;
    const canPreview = block.lang === 'html' || block.lang === 'svg';
    return `<div class="code-card" data-lang="${lang}">
      <div class="code-card-head">
        <span class="code-lang">${lang} · ${linesCount} line${linesCount === 1 ? '' : 's'}</span>
        <div class="code-actions">
          ${canPreview ? '<button type="button" class="code-btn preview-btn">Preview</button>' : ''}
          <button type="button" class="code-btn copy-btn">Copy</button>
        </div>
      </div>
      <pre><code class="lang-${lang}">${escaped}</code></pre>
    </div>`;
  });

  return html;
}

function formatInline(s) {
  let str = String(s ?? '');
  // Markdown links [label](url)
  str = str.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const safe = safeUrl(url);
    return `<a class="md-link" href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  // Bold + italic
  str = str.replace(/\*\*\*([\s\S]+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  str = str.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
  str = str.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  str = str.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  return str;
}

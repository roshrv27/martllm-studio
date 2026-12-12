'use strict';

/* Tiny, safe Markdown renderer for chat responses. No HTML is trusted. */
window.MartMarkdown = (() => {
  const escapeHtml = (value) =>
    String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const codeBlockHtml = (lang, code) => {
    const label = lang ? escapeHtml(lang) : 'code';
    return (
      '<div class="code-block">' +
      '<div class="code-head">' +
      `<span class="code-lang">${label}</span>` +
      '<button type="button" class="copy-code">Copy</button>' +
      '</div>' +
      `<pre><code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>` +
      '</div>'
    );
  };

  const inline = (raw) => {
    const codes = [];

    // Protect inline code from the other inline rules.
    let text = String(raw).replace(/`([^`\n]+)`/g, (_match, code) => {
      codes.push(code);
      return `\u0001${codes.length - 1}\u0001`;
    });

    text = escapeHtml(text);

    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    text = text.replace(
      /\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );
    text = text.replace(
      /\u0001(\d+)\u0001/g,
      (_match, index) => `<code>${escapeHtml(codes[Number(index)])}</code>`,
    );

    return text;
  };

  const render = (markdown) => {
    if (!markdown) return '';

    let source = String(markdown).replace(/\r\n?/g, '\n');
    const blocks = [];

    const stashBlock = (lang, code) => {
      blocks.push(codeBlockHtml(lang, code));
      return `\u0000${blocks.length - 1}\u0000`;
    };

    // Complete fenced code blocks.
    source = source.replace(/```([^\n`]*)\n([\s\S]*?)```/g, (_match, lang, code) =>
      stashBlock(lang.trim(), code),
    );

    // A fence still open while streaming.
    const openFence = source.indexOf('```');
    if (openFence !== -1) {
      const rest = source.slice(openFence + 3);
      const newline = rest.indexOf('\n');
      const lang = newline === -1 ? '' : rest.slice(0, newline).trim();
      const code = newline === -1 ? '' : rest.slice(newline + 1);
      source = source.slice(0, openFence) + stashBlock(lang, code);
    }

    const lines = source.split('\n');
    let html = '';
    let paragraph = [];
    let listType = null;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      html += `<p>${inline(paragraph.join('\n')).replace(/\n/g, '<br>')}</p>`;
      paragraph = [];
    };

    const closeList = () => {
      if (!listType) return;
      html += `</${listType}>`;
      listType = null;
    };

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const trimmed = line.trim();

      const placeholder = trimmed.match(/^\u0000(\d+)\u0000$/);
      if (placeholder) {
        flushParagraph();
        closeList();
        html += blocks[Number(placeholder[1])];
        continue;
      }

      if (!trimmed) {
        flushParagraph();
        closeList();
        continue;
      }

      const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushParagraph();
        closeList();
        const level = heading[1].length;
        html += `<h${level}>${inline(heading[2])}</h${level}>`;
        continue;
      }

      if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        flushParagraph();
        closeList();
        html += '<hr>';
        continue;
      }

      if (trimmed.startsWith('>')) {
        flushParagraph();
        closeList();
        const quote = [];
        while (index < lines.length && lines[index].trim().startsWith('>')) {
          quote.push(lines[index].trim().replace(/^>\s?/, ''));
          index += 1;
        }
        index -= 1;
        html += `<blockquote>${inline(quote.join('\n')).replace(/\n/g, '<br>')}</blockquote>`;
        continue;
      }

      const unordered = trimmed.match(/^[-*+]\s+(.*)$/);
      const ordered = trimmed.match(/^\d{1,3}[.)]\s+(.*)$/);
      if (unordered || ordered) {
        flushParagraph();
        const nextType = unordered ? 'ul' : 'ol';
        if (listType !== nextType) {
          closeList();
          html += `<${nextType}>`;
          listType = nextType;
        }
        html += `<li>${inline((unordered || ordered)[1])}</li>`;
        continue;
      }

      if (listType) closeList();
      paragraph.push(line);
    }

    flushParagraph();
    closeList();
    return html;
  };

  return { render, escapeHtml };
})();

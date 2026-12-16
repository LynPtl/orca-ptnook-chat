// Minimal Markdown renderer, adapted from Ptnook's public/markdown.js (zero dependencies).
//
// Security model: the input is HTML-escaped first, then only whitelisted tags are added.
// User text only ever lands in tag content positions. The only attribute value built from
// user text is an http(s) autolink href, taken from the already-escaped string (so raw
// quotes, `<`, `>` and `&` cannot appear). Ptnook `/img/<id>` images are NOT fetched in the
// sandboxed Orca panel: they render as a muted `[图片]` placeholder instead of an <img>.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ESC[c])
}

function isSpace(ch) {
  return ch === undefined || /\s/.test(ch)
}

// Inline rendering: `line` is already HTML-escaped (no raw < > " ' &).

function renderEmphasis(text) {
  if (text.indexOf('*') < 0) return text

  const slots = []
  const PH_OPEN = '\u0001'
  const PH_CLOSE = '\u0002'

  function protect(html) {
    slots.push(html)
    return PH_OPEN + (slots.length - 1) + PH_CLOSE
  }

  // Symmetric pairing, innermost first (same strategy as Ptnook's renderer).
  const PATTERNS = [
    { re: /\*\*\*([^\s*](?:[^*]*?[^\s*])?)\*\*\*/g, name: 'both' },
    { re: /\*\*([^\s*](?:[^*]*?[^\s*])?)\*\*/g, name: 'strong' },
    { re: /(^|[^*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?!\*)/g, name: 'em' }
  ]

  let prev
  do {
    prev = text
    for (const { re, name } of PATTERNS) {
      re.lastIndex = 0
      text = text.replace(re, (m, a, b) => {
        if (name === 'em') {
          return a + protect('<em>' + b + '</em>')
        }
        const inner =
          name === 'both'
            ? '<em><strong>' + m.slice(3, -3) + '</strong></em>'
            : '<strong>' + m.slice(2, -2) + '</strong>'
        return protect(inner)
      })
    }
  } while (text !== prev)

  let guard = 0
  while (text.indexOf(PH_OPEN) >= 0 && guard++ < slots.length + 2) {
    text = text.replace(/\u0001(\d+)\u0002/g, (m, i) => slots[Number(i)])
  }
  return text
}

// Ptnook image syntax: ![alt](/img/<id>). Never fetched here; replaced with a text placeholder.
const IMG_RE = /!\[([^\]\n]{0,100})\]\((\/img\/[A-Za-z0-9_.%~-]{1,512})\)/g
const IMG_PLACEHOLDER = '<span class="img-placeholder">[图片]</span>'

function renderInline(line) {
  if (!line) return ''

  // 1. Inline code becomes a placeholder so its content is not parsed further.
  const slots = []
  let s = line.replace(/`([^`\n]+)`/g, (m, code) => {
    slots.push(code)
    return '\u0000' + (slots.length - 1) + '\u0000'
  })

  // 1b. Ptnook images become placeholders before emphasis/autolinking, so alt text or URLs
  //     inside the image syntax cannot be re-parsed into markup.
  const imgs = []
  s = s.replace(IMG_RE, () => {
    imgs.push(IMG_PLACEHOLDER)
    return '\u0003' + (imgs.length - 1) + '\u0003'
  })

  // 2. Emphasis and strikethrough.
  s = renderEmphasis(s)
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>')

  // 3. Autolinks: only http/https. Full-width punctuation terminates the match; trailing
  //    ASCII sentence punctuation is stripped afterwards.
  s = s.replace(/(https?:\/\/[^\s<>`"，。；：！？、）】」』…]+)/gi, (m) => {
    let url = m
    let prev
    do {
      prev = url
      url = url.replace(/[.,;:!?'*~_\]]+$/, '')
    } while (url !== prev && url.length > 0)
    while (url.endsWith(')') && url.split('(').length - 1 < url.split(')').length - 1) {
      url = url.slice(0, -1)
    }
    if (url === 'https://' || url === 'http://') return m
    const tail = m.slice(url.length)
    return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + '</a>' + tail
  })

  // 4. Restore inline code, then images (image placeholders skip every inline rule).
  const withCode = s.replace(/\u0000(\d+)\u0000/g, (m, i) => '<code>' + slots[Number(i)] + '</code>')
  return withCode.replace(/\u0003(\d+)\u0003/g, (m, i) => imgs[Number(i)])
}

// Block recognition runs on the unescaped source so `>` etc. are still visible.
const IND = ' {0,3}'
const RE_HEADING = new RegExp('^' + IND + '(#{1,6})[\\t ]+(.*)$')
const RE_UL = new RegExp('^' + IND + '[-*+][\\t ]+(.*)$')
const RE_OL = new RegExp('^' + IND + '\\d{1,9}[.)][\\t ]+(.*)$')
const RE_HR = new RegExp('^' + IND + '(?:(?:-[ \\t]*){3,}|(?:\\*[ \\t]*){3,}|(?:_[ \\t]*){3,})$')
const RE_QUOTE = new RegExp('^' + IND + '>[\\t ]?(.*)$')

function isFence(line) {
  return /^\s*(```|~~~)/.test(line)
}

function isBlockStart(line) {
  return (
    RE_HEADING.test(line) ||
    RE_HR.test(line.trim()) ||
    RE_QUOTE.test(line) ||
    RE_UL.test(line) ||
    RE_OL.test(line) ||
    isFence(line)
  )
}

function joinLines(lines) {
  return lines.join(' ')
}

export function renderMd(raw) {
  if (typeof raw !== 'string') return ''

  // 1. Strip internal placeholder control characters so users cannot forge placeholders.
  let cleaned = raw.replace(/[\u0000\u0001\u0002\u0003]/g, '')
  // 1b. Normalize line endings (Windows CRLF).
  cleaned = cleaned.replace(/\r\n?/g, '\n')

  const lines = cleaned.split('\n')
  const out = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    if (/^\s*$/.test(line)) {
      i++
      continue
    }

    // Fenced code block: escaped, never parsed.
    const fence = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (fence) {
      const marker = fence[1][0]
      const len = fence[1].length
      const firstRest = fence[2]
      const buf = []
      const inlineClose = firstRest.match(/^(.*?)(`{3,}|~{3,})\s*$/)
      if (inlineClose && firstRest.trim()) {
        out.push('<pre><code>' + escapeHtml(inlineClose[1].trim()) + '</code></pre>')
        i++
        continue
      }
      i++
      let closed = false
      while (i < lines.length) {
        const close = lines[i].match(/^\s*(`{3,}|~{3,})\s*$/)
        if (close && close[1][0] === marker && close[1].length >= len) {
          closed = true
          i++
          break
        }
        buf.push(lines[i])
        i++
      }
      if (!closed) {
        // Unclosed fence falls back to a paragraph.
        i = i - buf.length - 1
        out.push('<p>' + renderInline(escapeHtml(lines.slice(i, i + buf.length + 1).join('\n'))) + '</p>')
        i = i + buf.length + 1
        continue
      }
      out.push('<pre><code>' + escapeHtml(buf.join('\n')) + '</code></pre>')
      continue
    }

    // Horizontal rule (must come before list detection so --- is not a bullet).
    if (RE_HR.test(line.trim())) {
      out.push('<hr>')
      i++
      continue
    }

    // ATX heading.
    const h = line.match(RE_HEADING)
    if (h) {
      const level = h[1].length
      out.push('<h' + level + '>' + renderInline(escapeHtml(h[2].trim())) + '</h' + level + '>')
      i++
      continue
    }

    // Blockquote: consecutive > lines merge.
    if (RE_QUOTE.test(line)) {
      const buf = []
      while (i < lines.length && RE_QUOTE.test(lines[i])) {
        buf.push(lines[i].match(RE_QUOTE)[1])
        i++
      }
      out.push('<blockquote>' + renderInline(escapeHtml(joinLines(buf))) + '</blockquote>')
      continue
    }

    // Unordered list.
    if (RE_UL.test(line)) {
      const buf = []
      while (i < lines.length && RE_UL.test(lines[i]) && !RE_HR.test(lines[i].trim())) {
        buf.push(lines[i].match(RE_UL)[1])
        i++
      }
      out.push('<ul>' + buf.map((t) => '<li>' + renderInline(escapeHtml(t)) + '</li>').join('') + '</ul>')
      continue
    }

    // Ordered list.
    if (RE_OL.test(line)) {
      const buf = []
      while (i < lines.length && RE_OL.test(lines[i])) {
        buf.push(lines[i].match(RE_OL)[1])
        i++
      }
      out.push('<ol>' + buf.map((t) => '<li>' + renderInline(escapeHtml(t)) + '</li>').join('') + '</ol>')
      continue
    }

    // Paragraph: consecutive non-empty, non-block-start lines.
    const buf = []
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i])) {
      buf.push(lines[i])
      i++
    }
    if (buf.length) {
      out.push('<p>' + renderInline(escapeHtml(buf.join('\n'))) + '</p>')
    } else {
      // Safety net against an infinite loop.
      i++
    }
  }

  return out.join('')
}

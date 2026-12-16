import { assert, test } from 'orca/testing'
import { escapeHtml, renderMd } from './markdown.js'

test('escapes raw HTML instead of rendering it', () => {
  const input = '<img src=x onerror=alert(1)> <script>alert(2)</script> & "quoted"'
  const out = renderMd(input)
  assert.ok(out.includes('&lt;img src=x onerror=alert(1)&gt;'))
  assert.ok(out.includes('&lt;script&gt;alert(2)&lt;/script&gt;'))
  assert.ok(!out.includes('<img'))
  assert.ok(!out.includes('<script'))
  assert.equal(escapeHtml('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;')
})

test('renders Ptnook images as a muted placeholder and never fetches them', () => {
  const out = renderMd('look ![](/img/abc_123-~%) done')
  assert.ok(out.includes('[图片]'))
  assert.ok(out.includes('class="img-placeholder"'))
  assert.ok(!out.includes('<img'))
  assert.ok(!out.includes('/img/abc_123'))
  assert.ok(!out.includes('src='))
})

test('renders supported markdown syntax', () => {
  assert.equal(renderMd('**bold**'), '<p><strong>bold</strong></p>')
  assert.equal(renderMd('*italic*'), '<p><em>italic</em></p>')
  assert.equal(renderMd('~~gone~~'), '<p><del>gone</del></p>')
  assert.equal(renderMd('`a < b`'), '<p><code>a &lt; b</code></p>')
  assert.equal(renderMd('# Heading'), '<h1>Heading</h1>')
  assert.equal(renderMd('- one\n- two'), '<ul><li>one</li><li>two</li></ul>')
  assert.equal(renderMd('1. one\n2. two'), '<ol><li>one</li><li>two</li></ol>')
  assert.equal(renderMd('> quote'), '<blockquote>quote</blockquote>')
  assert.equal(renderMd('---'), '<hr>')
  assert.equal(renderMd('```\n<x>\n```'), '<pre><code>&lt;x&gt;</code></pre>')
})

test('autolinks only http(s) URLs and escapes dangerous characters', () => {
  const out = renderMd('go https://example.com/a?b=1&c=2.')
  assert.ok(
    out.includes(
      '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">https://example.com/a?b=1&amp;c=2</a>.'
    )
  )
  const js = renderMd('javascript:alert(1)')
  assert.equal(js, '<p>javascript:alert(1)</p>')
  const attr = renderMd('https://x.com/"onmouseover="alert(1)')
  assert.ok(!attr.includes('" onmouseover="'))
  assert.ok(!attr.includes('<img'))
})

test('does not misread arithmetic asterisks as emphasis', () => {
  assert.equal(renderMd('5 * 3 * 2 = 30'), '<p>5 * 3 * 2 = 30</p>')
  assert.equal(renderMd('**a *b* c**'), '<p><strong>a <em>b</em> c</strong></p>')
})

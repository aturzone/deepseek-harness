// @vitest-environment jsdom
/**
 * Per-block bidi for untrusted Markdown: prose blocks let their own content
 * choose the direction, while code keeps left-to-right token order. The
 * document direction belongs to the active language, never to content.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownText } from './markdown-test-components.tsx'

afterEach(() => {
  cleanup()
  document.documentElement.dir = ''
})

const MIXED = [
  '# Persian heading سلام',
  '',
  'English paragraph with سلام دنیا mixed in.',
  '',
  '> نقل قول با English',
  '',
  '- فهرست فارسی',
  '- English item',
  '',
  '| ستون | Column |',
  '| --- | --- |',
  '| مقدار | value |',
  '',
  'Inline `curl https://example.com` command.',
  '',
  '```sh',
  'echo "سلام"',
  '```',
].join('\n')

describe('Markdown per-block bidi', () => {
  it('gives every prose block dir=auto and every code surface dir=ltr', () => {
    const view = render(<MarkdownText text={MIXED} />)
    // Content never selects the document direction: a left-to-right shell stays LTR.
    expect(document.documentElement.dir).toBe('')
    for (const selector of ['h1', 'p', 'blockquote', 'li', 'th', 'td']) {
      const nodes = view.container.querySelectorAll(selector)
      expect(nodes.length, selector).toBeGreaterThan(0)
      for (const node of nodes) expect(node.getAttribute('dir'), selector).toBe('auto')
    }
    // The settled highlight injects shiki's own pre/code, which inherit the
    // content box's dir="ltr" instead of carrying the attribute themselves.
    for (const code of view.container.querySelectorAll('code')) {
      expect(code.getAttribute('dir') === 'ltr' || code.closest('[dir="ltr"]') !== null).toBe(true)
    }
    for (const pre of view.container.querySelectorAll('pre')) {
      expect(pre.getAttribute('dir') === 'ltr' || pre.closest('[dir="ltr"]') !== null).toBe(true)
    }
  })

  it('keeps prose dir=auto and code dir=ltr in a right-to-left document, leaving the document direction to the language', () => {
    document.documentElement.dir = 'rtl'
    const view = render(<MarkdownText text={'متن فارسی با English داخل آن.\n\n`npm run build`'} />)
    expect(document.documentElement.dir).toBe('rtl')
    expect(view.container.querySelector('p')?.getAttribute('dir')).toBe('auto')
    expect(view.container.querySelector('code')?.getAttribute('dir')).toBe('ltr')
  })
})

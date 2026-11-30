/**
 * The writing-direction side keywords: feature sheets pass `--dsh-inline-start` / `--dsh-inline-end`
 * to CSS that takes a physical side token, such as a gradient direction, so the values must swap
 * with the document direction.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const base = readFileSync(fileURLToPath(new URL('../src/styles/base.css', import.meta.url)), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')

/** Declarations of every rule whose selector list contains exactly this selector. */
function declarations(selector: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const [, selectors = '', body = ''] of base.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').map(value => value.trim()).includes(selector)) continue
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon !== -1) found[part.slice(0, colon).trim()] = part.slice(colon + 1).trim()
    }
  }
  return found
}

describe('writing-direction side keywords', () => {
  it('maps the inline sides to physical sides and keeps travel unmirrored for left-to-right documents', () => {
    expect(declarations(':root')).toMatchObject({
      '--dsh-inline-start': 'left', '--dsh-inline-end': 'right', '--dsh-inline-sign': '1',
    })
  })

  it('swaps the sides and negates inline travel when the document declares a right-to-left direction', () => {
    expect(declarations("[dir='rtl']")).toEqual({
      '--dsh-inline-start': 'right', '--dsh-inline-end': 'left', '--dsh-inline-sign': '-1',
    })
  })

  it('keeps code left-to-right and isolated from surrounding prose', () => {
    const expected = { direction: 'ltr', 'unicode-bidi': 'isolate' }
    expect(declarations('pre')).toMatchObject(expected)
    expect(declarations('code')).toMatchObject(expected)
  })
})

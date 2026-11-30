import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  LOGICAL_CSS_EXCEPTIONS,
  LOGICAL_CSS_PACKAGES,
  scanLogicalCss,
  type LogicalCssException,
} from './logical-css.ts'

const temporaryRoots: string[] = []

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

/** A throwaway repository root holding one converted package with the given style sheet. */
function fixture(css: string, packageDir = 'packages/client/example'): string {
  const root = mkdtempSync(join(tmpdir(), 'logical-css-'))
  temporaryRoots.push(root)
  mkdirSync(join(root, packageDir, 'src'), { recursive: true })
  writeFileSync(join(root, packageDir, 'src', 'surface.module.css'), css)
  return root
}

/** Scan one fixture package without the repository exception list. */
function scan(root: string, exceptions: readonly LogicalCssException[] = []) {
  return scanLogicalCss(root, ['packages/client/example'], exceptions)
}

describe('logical CSS gate', () => {
  it('covers every converted package with no unrecorded physical sides', () => {
    const { violations, staleExceptions } = scanLogicalCss()
    expect(LOGICAL_CSS_PACKAGES.length).toBeGreaterThan(0)
    expect(violations.map(violation => `${violation.file}:${violation.line} ${violation.declaration}`)).toEqual([])
    expect(staleExceptions).toEqual([])
  })

  it('documents why every recorded exception cannot become logical', () => {
    expect(LOGICAL_CSS_EXCEPTIONS.every(exception => exception.reason.trim() !== '')).toBe(true)
  })

  it('rejects a physical longhand side', () => {
    const { violations } = scan(fixture('.row {\n  margin-left: 8px;\n}\n'))
    expect(violations).toEqual([{ file: 'packages/client/example/src/surface.module.css', line: 2, declaration: 'margin-left: 8px' }])
  })

  it.each([
    ['margin', '.row { margin: 1px 2px 3px 4px; }', 'margin: 1px 2px 3px 4px'],
    ['padding', '.row { padding: 0 16px 12px 40px; }', 'padding: 0 16px 12px 40px'],
    ['inset', '.row { inset: 0 auto 0 8px; }', 'inset: 0 auto 0 8px'],
  ])('rejects an asymmetric physical %s shorthand', (_name, css, declaration) => {
    expect(scan(fixture(css)).violations.map(violation => violation.declaration)).toEqual([declaration])
  })

  it.each([
    ['.row { margin: 8px 12px; }'],
    ['.row { padding: 8px 0; }'],
    ['.row { inset: 4px 8px 4px 8px; }'],
    ['.row { margin-inline: 4px 8px; text-align: start; }'],
  ])('admits an already direction-agnostic declaration: %s', (css) => {
    expect(scan(fixture(css)).violations).toEqual([])
  })

  it.each([
    ['.row { float: right; }', 'float: right'],
    ['.row { border-top-left-radius: 4px; }', 'border-top-left-radius: 4px'],
    ['.row { border-bottom-right-radius: 4px; }', 'border-bottom-right-radius: 4px'],
    ['.row { border-radius: 4px 0 0 0; }', 'border-radius: 4px 0 0 0'],
    ['.row { border-radius: 4px 8px; }', 'border-radius: 4px 8px'],
    ['.row { mask-image: linear-gradient(to right, transparent, #000); }', 'mask-image: linear-gradient(to right, transparent, #000)'],
    ['.row { background-position: right 4px center; }', 'background-position: right 4px center'],
    ['.row { background: radial-gradient(to left, red, blue); }', 'background: radial-gradient(to left, red, blue)'],
    ['.row { text-align: right !important; }', 'text-align: right !important'],
    ['.row { transform: translateX(-4px); }', 'transform: translateX(-4px)'],
    ['.row { transform: translateX(calc(-1 * var(--dsh-marquee-range))); }', 'transform: translateX(calc(-1 * var(--dsh-marquee-range)))'],
  ])('rejects a direction-dependent declaration: %s', (css, declaration) => {
    expect(scan(fixture(css)).violations.map(violation => violation.declaration)).toEqual([declaration])
  })

  it.each([
    ['.row { float: inline-end; }'],
    ['.row { border-start-start-radius: 4px; border-end-end-radius: 4px; }'],
    ['.row { border-radius: 4px; }'],
    ['.row { border-radius: 4px 4px; }'],
    ['.row { border-radius: 4px 4px 0 0; }'],
    ['.row { mask-image: linear-gradient(to var(--dsh-inline-end), transparent, #000); }'],
    ['.row { background-position: var(--dsh-inline-end) 4px center; }'],
    ['.row { background: radial-gradient(to var(--dsh-inline-start), red, blue); }'],
    ['.row { text-align: end !important; }'],
    ['.row { transform: translateX(calc(var(--dsh-inline-sign) * -4px)); }'],
    ['.row { transform: translateX(0); }'],
    ['.row { transform: translateX(0px); }'],
  ])('admits a direction-agnostic replacement: %s', (css) => {
    expect(scan(fixture(css)).violations).toEqual([])
  })

  it('consumes a recorded exception and reports a stale one that no longer appears', () => {
    const css = '.panel {\n  left: anchor(left);\n}\n'
    const recorded: LogicalCssException[] = [{
      file: 'packages/client/example/src/surface.module.css',
      declaration: 'left: anchor(left)',
      count: 1,
      reason: 'anchor positioning exposes no logical side',
    }]
    const kept = scan(fixture(css), recorded)
    expect(kept.violations).toEqual([])
    expect(kept.staleExceptions).toEqual([])
    expect(scan(fixture('.panel { top: 0; }'), recorded).staleExceptions).toHaveLength(1)
  })

  it('rejects a converted package without style sheets against a narrowed corpus', () => {
    const root = mkdtempSync(join(tmpdir(), 'logical-css-empty-'))
    temporaryRoots.push(root)
    mkdirSync(join(root, 'packages/client/example/src'), { recursive: true })
    expect(() => scanLogicalCss(root, ['packages/client/example'])).toThrow('no style sheets')
  })
})

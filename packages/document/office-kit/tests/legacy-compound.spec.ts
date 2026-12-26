/** Legacy OLE compound inputs receive only the sector padding the pinned Kit validator requires. */
import { expect, it } from 'vitest'
import { padLegacyCompoundInput } from '../src/legacy-compound.ts'
import { compoundBytes } from './legacy-compound-fixture.ts'

it.each([
  { label: 'v3', version: 3, sectorShift: 9, size: 2 * 512 + 49, aligned: 3 * 512 },
  { label: 'v4', version: 4, sectorShift: 12, size: 2 * 4096 + 49, aligned: 3 * 4096 },
] as const)('pads an unpadded $label compound input to the sector boundary for legacy extensions', ({ version, sectorShift, size, aligned }) => {
  for (const extension of ['doc', 'xls', 'ppt'] as const) {
    const bytes = compoundBytes({ version, sectorShift, length: size })
    const padded = padLegacyCompoundInput(bytes, extension)
    expect(padded.length).toBe(aligned)
    expect(padded.subarray(0, bytes.length)).toEqual(bytes)
    expect([...padded.subarray(bytes.length)].every(byte => byte === 0)).toBe(true)
    expect(bytes.length).toBe(size)
  }
})

it('returns aligned and non-legacy inputs unchanged', () => {
  const aligned = compoundBytes({ length: 3 * 512 })
  expect(padLegacyCompoundInput(aligned, 'doc')).toBe(aligned)
  const unpadded = compoundBytes({ length: 2 * 512 + 49 })
  expect(padLegacyCompoundInput(unpadded, 'docx')).toBe(unpadded)
  expect(padLegacyCompoundInput(unpadded, 'odt')).toBe(unpadded)
})

it.each([
  ['wrong signature', { signature: [0, 0, 0, 0, 0, 0, 0, 0], length: 2 * 512 + 49 }],
  ['wrong byte order', { byteOrder: 0xfeff, length: 2 * 512 + 49 }],
  ['wrong mini-sector shift', { miniSectorShift: 5, length: 2 * 512 + 49 }],
  ['version/sector mismatch', { version: 3, sectorShift: 12, length: 2 * 4096 + 49 }],
  ['fewer than two sectors', { length: 512 + 49 }],
] as const)('leaves a malformed header unchanged: %s', (_label, options) => {
  const bytes = compoundBytes(options)
  expect(padLegacyCompoundInput(bytes, 'doc')).toBe(bytes)
})

it('copies only the viewed bytes of a subarray input', () => {
  const sourceBytes = compoundBytes({ length: 2 * 512 + 49 })
  const backing = new Uint8Array(sourceBytes.length + 16)
  backing.fill(0xaa)
  backing.set(sourceBytes, 8)
  const view = backing.subarray(8, 8 + sourceBytes.length)
  const padded = padLegacyCompoundInput(view, 'doc')
  expect(padded.length).toBe(3 * 512)
  expect(padded.subarray(0, sourceBytes.length)).toEqual(sourceBytes)
  expect([...padded.subarray(sourceBytes.length)].every(byte => byte === 0)).toBe(true)
})

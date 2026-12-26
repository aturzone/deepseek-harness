/**
 * Sector padding for valid legacy OLE compound files whose final sector is partial.
 * The pinned LibreOffice Kit validator requires whole sectors, while writers such as
 * WPS Office can emit a valid file without padding its final sector.
 */

const COMPOUND_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const
const LEGACY_EXTENSIONS: ReadonlySet<string> = new Set(['doc', 'xls', 'ppt'])

/**
 * Zero-pad a valid legacy compound input to a whole sector boundary when its final sector is partial.
 * Non-legacy extensions, invalid compound-file headers, fewer than two sectors, and aligned inputs return unchanged.
 * @param bytes - source bytes passed to a converter.
 * @param extension - lowercase input extension.
 * @returns the original bytes or a zero-padded copy.
 */
export function padLegacyCompoundInput(bytes: Uint8Array, extension: string): Uint8Array {
  if (!LEGACY_EXTENSIONS.has(extension) || bytes.byteLength < 1024) return bytes
  for (let index = 0; index < COMPOUND_SIGNATURE.length; index++) {
    if (bytes[index] !== COMPOUND_SIGNATURE[index]) return bytes
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (header.getUint16(28, true) !== 0xfffe || header.getUint16(32, true) !== 6) return bytes
  const version = header.getUint16(26, true)
  const sectorShift = header.getUint16(30, true)
  if (!((version === 3 && sectorShift === 9) || (version === 4 && sectorShift === 12))) return bytes
  const sectorSize = 2 ** sectorShift
  if (bytes.byteLength < sectorSize * 2 || bytes.byteLength % sectorSize === 0) return bytes
  const padded = new Uint8Array(Math.ceil(bytes.byteLength / sectorSize) * sectorSize)
  padded.set(bytes)
  return padded
}

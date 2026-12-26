/** Synthetic legacy OLE compound-file headers for office-kit input tests. */

/** OLE compound-file signature bytes at offset zero. */
export const COMPOUND_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const

/** Header fields and total length of one synthetic compound-file input. */
export interface CompoundFixtureOptions {
  readonly length: number
  readonly version?: number
  readonly sectorShift?: number
  readonly byteOrder?: number
  readonly miniSectorShift?: number
  readonly signature?: readonly number[]
}

/** Build bytes carrying a recognizable fill and the requested compound-file header fields. */
export function compoundBytes(options: CompoundFixtureOptions): Uint8Array<ArrayBuffer> {
  const {
    length, version = 3, sectorShift = 9, byteOrder = 0xfffe, miniSectorShift = 6,
    signature = COMPOUND_SIGNATURE,
  } = options
  const bytes = new Uint8Array(length)
  for (let index = 0; index < length; index++) bytes[index] = (index * 37 + 11) & 0xff
  bytes.set(signature, 0)
  const header = new DataView(bytes.buffer)
  header.setUint16(26, version, true)
  header.setUint16(28, byteOrder, true)
  header.setUint16(30, sectorShift, true)
  header.setUint16(32, miniSectorShift, true)
  return bytes
}

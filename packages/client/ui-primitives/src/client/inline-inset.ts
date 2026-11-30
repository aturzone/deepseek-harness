/** Writing-direction helpers for inline geometry that CSS cannot express logically. */

/**
 * Read the document's writing direction from the element that carries it.
 * @returns `'rtl'` when the document resolves to right-to-left, otherwise `'ltr'`.
 */
export function documentWritingDirection(): 'ltr' | 'rtl' {
  // Non-browser renders have no document; they also have no positioned bubble.
  if (typeof document === 'undefined') return 'ltr'
  return getComputedStyle(document.documentElement).direction === 'rtl' ? 'rtl' : 'ltr'
}

/**
 * Convert a measured physical left offset into the inline-start inset for the writing direction.
 * @param left - physical offset of the box's left edge from the viewport's left edge.
 * @param width - border-box width of the box.
 * @param viewportWidth - width of the positioning viewport.
 * @param direction - document writing direction.
 * @returns the offset to set as `inset-inline-start`, identical for left-to-right documents.
 */
export function inlineStartInset(left: number, width: number, viewportWidth: number, direction: 'ltr' | 'rtl'): number {
  return direction === 'rtl' ? viewportWidth - left - width : left
}

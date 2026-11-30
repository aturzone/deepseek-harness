/** Deterministic tooltip placement using measured border boxes and viewport coordinates. */
/** Requested bubble placement relative to the anchor; `start`/`end` follow the writing direction. */
export type TooltipSide = 'right' | 'left' | 'bottom' | 'top' | 'start' | 'end'

/** Resolved physical bubble side after a logical request is mapped through the writing direction. */
export type TooltipPhysicalSide = 'right' | 'left' | 'bottom' | 'top'

interface PlacementInput {
  anchor: { left: number; right: number; top: number; bottom: number }
  width: number
  height: number
  viewportWidth: number
  viewportHeight: number
  side: TooltipSide
  /** Document writing direction that resolves `start`/`end`; defaults to left-to-right. */
  direction?: 'ltr' | 'rtl'
  align: 'center' | 'end'
  gap: number
}

interface TooltipPlacement {
  left: number
  top: number
  width: number
  height: number
  side: TooltipPhysicalSide
  /** No complete side fits, so placement is bounded by the viewport instead. */
  overflow: boolean
}

const opposite: Record<TooltipPhysicalSide, TooltipPhysicalSide> = { right: 'left', left: 'right', top: 'bottom', bottom: 'top' }

/**
 * Resolve a requested side against the document writing direction.
 *
 * The physical keywords place the bubble where they say in every direction; `start` and `end`
 * name the anchor's inline-start/inline-end side, so a right-to-left document mirrors them.
 * @param side - requested placement.
 * @param direction - document writing direction.
 * @returns the physical side the bubble is placed on.
 */
export function resolveTooltipSide(side: TooltipSide, direction: 'ltr' | 'rtl' = 'ltr'): TooltipPhysicalSide {
  switch (side) {
    case 'start': return direction === 'rtl' ? 'right' : 'left'
    case 'end': return direction === 'rtl' ? 'left' : 'right'
    default: return side
  }
}

/**
 * Prefer the requested side, its opposite, then perpendicular sides without covering the anchor.
 * @param input - Observed dimensions, anchor edges, viewport, requested placement, and the writing direction that resolves a logical side.
 * @returns Border-box coordinates and the selected physical side; if no side fits, a viewport-bounded fallback.
 */
export function placeTooltip(input: PlacementInput): TooltipPlacement {
  const { anchor, viewportWidth, viewportHeight, align, gap } = input
  const side = resolveTooltipSide(input.side, input.direction)
  let { width, height } = input
  const margin = 12
  const maxWidth = Math.max(0, viewportWidth - margin * 2)
  const maxHeight = Math.max(0, viewportHeight - margin * 2)
  width = Math.min(width, maxWidth)
  height = Math.min(height, maxHeight)
  const clampX = (x: number) => Math.max(margin, Math.min(x, viewportWidth - margin - width))
  const clampY = (y: number) => Math.max(margin, Math.min(y, viewportHeight - margin - height))
  const horizontal = side === 'right' || side === 'left'
  const candidates: TooltipPhysicalSide[] = [side, opposite[side], ...horizontal ? ['bottom', 'top'] as const : ['right', 'left'] as const]
  const positions = {
    right: { left: anchor.right + 10, top: clampY((anchor.top + anchor.bottom - height) / 2) },
    left: { left: anchor.left - 10 - width, top: clampY((anchor.top + anchor.bottom - height) / 2) },
    bottom: { left: clampX(align === 'end' ? anchor.right - width : (anchor.left + anchor.right - width) / 2), top: anchor.bottom + gap },
    top: { left: clampX(align === 'end' ? anchor.right - width : (anchor.left + anchor.right - width) / 2), top: anchor.top - gap - height },
  }
  for (const candidate of candidates) {
    const position = positions[candidate]
    if (position.left >= margin && position.top >= margin
      && position.left + width <= viewportWidth - margin && position.top + height <= viewportHeight - margin) {
      return { ...position, side: candidate, width, height, overflow: false }
    }
  }
  const position = positions[side]
  return { left: clampX(position.left), top: clampY(position.top), side, width, height, overflow: true }
}

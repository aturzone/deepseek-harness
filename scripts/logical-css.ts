/**
 * Reject physical CSS sides in the client packages whose style sheets honor the writing direction.
 *
 * A declaration that names a physical side assumes left-to-right: in an RTL writing direction the
 * control or spacing lands on the wrong side. Converted packages therefore express sides with
 * logical properties — `inset-inline-start`/`inset-inline-end`, `margin-inline-*`,
 * `padding-inline-*`, `border-inline-*`, `border-start-*-radius`, `float: inline-end`, and
 * `text-align: start`/`end` — and asymmetric `margin`/`padding`/`inset`/`border-radius`
 * shorthands as logical longhands. Gradient directions and background positions have no logical
 * keyword, so the direction sheet publishes `--dsh-inline-start`/`--dsh-inline-end` and these
 * sheets use them.
 *
 * Inline travel mirrors by multiplying the distance with `--dsh-inline-sign` (`1` in a
 * left-to-right document, `-1` in a right-to-left one), so a `translateX` that moves along the
 * inline axis must contain that variable; a physical `translateX` keeps its direction in both.
 *
 * CSS anchor positioning exposes only physical sides (`anchor(left)`, `anchor(right)`, and the
 * `@position-try` fallbacks that pair with them), and a few declarations tie a physical side to
 * physical geometry in script or to a physical glyph. Those stay physical: each is recorded in
 * {@link LOGICAL_CSS_EXCEPTIONS} with the reason it has no safe logical equivalent, and the scan
 * reports a recorded exception whose declaration disappeared so the list cannot rot.
 *
 * Packages whose style sheets the product has not converted are not scanned; add one to
 * {@link LOGICAL_CSS_PACKAGES} together with its conversion.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/** Packages whose style sheets must express direction-dependent sides logically. */
export const LOGICAL_CSS_PACKAGES: readonly string[] = [
  'packages/client/ui-chat',
  'packages/client/ui-primitives',
  'packages/client/ui-conversation',
  'packages/client/ui-layout',
  'packages/client/ui-sidebar',
  'packages/client/ui-sidebar-right',
  'packages/client/ui-attachment',
  'packages/client/locale',
  'packages/client/ui-commands',
  'packages/client/ui-input-trigger',
  'packages/client/ui-trajectory',
  'packages/client/ui-workspace',
  'packages/client/ui-sidebar-files',
  'packages/client/ui-sidebar-documentpreview',
  'packages/client/ui-settings-account',
  'packages/client/ui-session-panel',
  'packages/client/ui-agent-preset',
  'packages/client/ui-approval',
  'packages/client/ui-workflow-run',
  'packages/client/ui-sidebar-browser',
  'packages/client/ui-sidebar-terminal',
  'packages/client/ui-connector-account',
  'packages/client/ui-account-notifications',
  'packages/client/ui-agent-team',
  'packages/client/ui-schedule',
  'packages/client/ui-dockkit',
  'packages/client/ui-plugin-manager',
  'packages/client/ui-subagent',
  'packages/client/ui-settings-models',
  'packages/client/ui-deliverables',
  'packages/client/ui-user-questions',
  'packages/client/ui-tool',
  'packages/client/ui-settings-general',
  'packages/client/ui-model-selection',
  'packages/client/ui-directory-picker-browse',
  'packages/client/ui-entry-customization',
  'packages/client/ui-shortcuts',
  'packages/client/ui-settings-subagent',
  'packages/client/ui-plugin-market',
  'packages/client/ui-permission-presets',
  'packages/client/ui-skill',
  'packages/client/ui-plugin-recommendations',
  'packages/client/ui-plan',
  'packages/client/ui-open-in-app',
  'packages/client/ui-message-feedback',
  'packages/client/ui-jobs',
  'packages/client/ui-creation-recommendations',
]

/** A physical declaration kept on purpose, with the reason it cannot become logical. */
export interface LogicalCssException {
  /** Repository-relative style-sheet path. */
  readonly file: string
  /** Normalized `property: value` text, whitespace collapsed. */
  readonly declaration: string
  /** Exact number of times the declaration currently appears in the file. */
  readonly count: number
  /** Why no logical property expresses this declaration. */
  readonly reason: string
}

/**
 * Physical declarations that stay physical.
 *
 * The chat statistics dialog anchors its popover with `anchor(left)`, which the CSS anchor
 * positioning API exposes only physically (the same rule governs the menu, submenu, and context
 * meter popovers below). The remaining entries pair a physical side with physical geometry: a
 * transform offset, a script-computed pixel inset, a glyph whose shape is physical, OS window
 * controls that keep their side in every writing direction, or a panel whose slide is physical.
 */
export const LOGICAL_CSS_EXCEPTIONS: readonly LogicalCssException[] = [
  {
    file: 'packages/client/ui-attachment/src/AttachmentRail.module.css',
    declaration: 'left: 4px',
    count: 1,
    reason: 'the previous/next arrows pair a physical side with their physical glyph',
  },
  {
    file: 'packages/client/ui-attachment/src/AttachmentRail.module.css',
    declaration: 'right: 4px',
    count: 1,
    reason: 'the previous/next arrows pair a physical side with their physical glyph',
  },
  {
    file: 'packages/client/ui-chat/src/client/chat/stat-dialog.module.css',
    declaration: 'left: 12px',
    count: 2,
    reason: 'CSS anchor positioning exposes anchor(left)/anchor(right) only; its @position-try fallbacks pair with them',
  },
  {
    file: 'packages/client/ui-chat/src/client/chat/stat-dialog.module.css',
    declaration: 'left: anchor(left)',
    count: 2,
    reason: 'CSS anchor positioning exposes anchor(left)/anchor(right) only; its @position-try fallbacks pair with them',
  },
  {
    file: 'packages/client/ui-chat/src/client/chat/stat-dialog.module.css',
    declaration: 'right: 12px',
    count: 4,
    reason: 'CSS anchor positioning exposes anchor(left)/anchor(right) only; its @position-try fallbacks pair with them',
  },
  {
    file: 'packages/client/ui-conversation/src/client/skeleton/ContextMeter.module.css',
    declaration: 'left: 12px',
    count: 2,
    reason: 'the breakdown panel uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-conversation/src/client/skeleton/ContextMeter.module.css',
    declaration: 'left: anchor(left)',
    count: 2,
    reason: 'the breakdown panel uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-conversation/src/client/skeleton/ContextMeter.module.css',
    declaration: 'right: 12px',
    count: 4,
    reason: 'the breakdown panel uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-layout/src/client/AppFrame.module.css',
    declaration: 'border-radius: var(--dsh-windows-content-radius) 0 0 0',
    count: 1,
    reason: 'the leading seat follows the macOS traffic lights, the drag handle centers with a physical half-width margin, and the Windows content radius is the OS window corner',
  },
  {
    file: 'packages/client/ui-layout/src/client/AppFrame.module.css',
    declaration: 'left: 12px',
    count: 2,
    reason: 'the leading seat follows the macOS traffic lights, the drag handle centers with a physical half-width margin, and the Windows content radius is the OS window corner',
  },
  {
    file: 'packages/client/ui-layout/src/client/AppFrame.module.css',
    declaration: 'left: 88px',
    count: 2,
    reason: 'the leading seat follows the macOS traffic lights, the drag handle centers with a physical half-width margin, and the Windows content radius is the OS window corner',
  },
  {
    file: 'packages/client/ui-layout/src/client/AppFrame.module.css',
    declaration: 'margin-left: -4px',
    count: 1,
    reason: 'the leading seat follows the macOS traffic lights, the drag handle centers with a physical half-width margin, and the Windows content radius is the OS window corner',
  },
  {
    file: 'packages/client/ui-sidebar/src/client/SidebarRoot.module.css',
    declaration: 'left: 12px',
    count: 1,
    reason: 'the Windows caption control is fixed beside the OS window controls, which stay on the physical left',
  },
  {
    file: 'packages/client/ui-sidebar/src/client/SidebarRoot.module.css',
    declaration: 'left: 48px',
    count: 1,
    reason: 'the Windows caption New Session control follows the physical-left sidebar toggle',
  },
  {
    file: 'packages/client/ui-sidebar/src/client/SidebarRoot.module.css',
    declaration: 'transform: translateX(4px)',
    count: 1,
    reason: 'the macOS hiddenInset titlebar nudge aligns the toggle with the physical traffic lights',
  },
  {
    file: 'packages/client/ui-sidebar-right/src/client/shell/SidebarRight.module.css',
    declaration: 'right: 0',
    count: 1,
    reason: 'the docked panel anchors to the physical right edge and its hidden state slides off it with a physical translateX',
  },
  {
    file: 'packages/client/ui-sidebar-right/src/client/shell/SidebarRight.module.css',
    declaration: 'transform: translateX(var(--dsh-sidebar-width))',
    count: 2,
    reason: 'the docked panel is anchored to the physical right edge, so its closed slide and starting style stay physical',
  },
  {
    file: 'packages/client/ui-sidebar-right/src/client/shell/SidebarRight.module.css',
    declaration: 'border-radius: var(--dsh-windows-content-radius) 0 0 0',
    count: 1,
    reason: 'the Windows content radius rounds the OS window caption corner, which stays physical like the caption controls',
  },
  {
    file: 'packages/client/ui-primitives/src/client/JsonTree.module.css',
    declaration: 'border-left: 6px solid currentColor',
    count: 1,
    reason: 'the triangle glyph is drawn by the colored physical border and rotated by a physical transform',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'left: 12px',
    count: 6,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'left: calc(anchor(right) + 4px)',
    count: 1,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'left: max(12px, anchor(left))',
    count: 2,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'left: max(12px, calc(anchor(right) + 4px))',
    count: 1,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'right: 12px',
    count: 7,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'right: calc(anchor(left) + 4px)',
    count: 1,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'right: max(12px, anchor(right))',
    count: 1,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Menu.module.css',
    declaration: 'right: max(12px, calc(anchor(left) + 4px))',
    count: 1,
    reason: 'the menu and submenu read their own CSS anchor positions, whose anchor() sides are physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/MenuSurface.module.css',
    declaration: 'left: anchor(left)',
    count: 1,
    reason: 'CSS anchor positioning backs the opaque pixels with anchor(left)',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Toast.module.css',
    declaration: 'left: 50%',
    count: 1,
    reason: 'a fixed centered banner sizes against physical left plus translateX(-50%), which has no logical form',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Toast.module.css',
    declaration: 'transform: translateX(-50%)',
    count: 1,
    reason: 'the banner centers on the physical viewport, so its half-width offset composes with the recorded physical left inset',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Tooltip.module.css',
    declaration: 'transform: translateX(-50%)',
    count: 1,
    reason: 'the bubble position is measured in script and published as a physical-composing inline inset, so the centering offset stays physical',
  },
  {
    file: 'packages/client/ui-primitives/src/client/Tooltip.module.css',
    declaration: 'transform: translateX(-100%)',
    count: 1,
    reason: 'the bubble position is measured in script and published as a physical-composing inline inset, so the end-alignment offset stays physical',
  },
  {
    file: 'packages/client/ui-approval/src/client/ApprovalPanel.module.css',
    declaration: 'left: 12px',
    count: 1,
    reason: 'the warning popover uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-approval/src/client/ApprovalPanel.module.css',
    declaration: 'right: max(12px, anchor(right))',
    count: 1,
    reason: 'the warning popover uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-approval/src/client/ApprovalPanel.module.css',
    declaration: 'right: 12px',
    count: 3,
    reason: 'the warning popover uses CSS anchor positioning, whose anchor() and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-agent-preset/src/client/AgentPresetSection.module.css',
    declaration: 'left: 50%',
    count: 1,
    reason: 'the broken-state tooltip tip centers on the physical viewport with its translateX(-50%) offset',
  },
  {
    file: 'packages/client/ui-agent-preset/src/client/AgentPresetSection.module.css',
    declaration: 'transform: translateX(-50%)',
    count: 1,
    reason: 'the broken-state tooltip tip centers on the physical viewport with its left: 50% offset',
  },
  {
    file: 'packages/client/ui-settings-account/src/client/DesktopOnboarding.module.css',
    declaration: 'left: 50%',
    count: 3,
    reason: 'the onboarding page centers these boxes on the physical viewport, pairing each with a centering transform',
  },
  {
    file: 'packages/client/ui-settings-account/src/client/DesktopOnboarding.module.css',
    declaration: 'transform: translateX(-50%)',
    count: 3,
    reason: 'the onboarding page centers these boxes on the physical viewport, pairing each with a left: 50% inset',
  },
  {
    file: 'packages/client/ui-settings-account/src/client/DesktopOnboarding.module.css',
    declaration: 'left: -67px',
    count: 1,
    reason: 'the artwork composition offsets the image inside its own illustration box, not in the page direction',
  },
  {
    file: 'packages/client/ui-sidebar-documentpreview/src/client/office/FontNotice.module.css',
    declaration: 'left: max(12px, anchor(left))',
    count: 2,
    reason: 'the font notice uses CSS anchor positioning, whose anchor(left) and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-sidebar-documentpreview/src/client/office/FontNotice.module.css',
    declaration: 'left: 12px',
    count: 2,
    reason: 'the font notice uses CSS anchor positioning, whose anchor(left) and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-sidebar-documentpreview/src/client/office/FontNotice.module.css',
    declaration: 'right: 12px',
    count: 4,
    reason: 'the font notice uses CSS anchor positioning, whose anchor(left) and @position-try sides are physical',
  },
  {
    file: 'packages/client/ui-sidebar-documentpreview/src/client/pdf/PdfBody.module.css',
    declaration: 'transform: rotate(270deg) translateX(-100%)',
    count: 1,
    reason: 'a rotated PDF text layer follows the page rotation, so its offset stays physical',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: 0',
    count: 2,
    reason: 'the timeline maps duration and pointer position on a fixed left-to-right axis, so its span, selection, and hover geometry stays physical',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'padding-left: 3px',
    count: 1,
    reason: 'the earlier-history affordance sits at the fixed left-to-right axis start',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'background: linear-gradient( to right, var(--dsw-alias-bg-layer-2) 0, var(--dsw-alias-bg-layer-2) 38%, transparent 100% )',
    count: 1,
    reason: 'the time-axis fade follows the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: 50%',
    count: 1,
    reason: 'the empty-state label centers on the physical plot viewport',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: var(--trajectory-domain-left)',
    count: 2,
    reason: 'the domain layers are placed by time fractions on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: var(--trajectory-turn-left)',
    count: 1,
    reason: 'turn boundaries are placed by time fractions on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: calc(var(--trajectory-span-left) + var(--trajectory-span-gap))',
    count: 1,
    reason: 'spans are placed by time fractions on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'background: linear-gradient( to right, var(--trajectory-assistant-ttft-color) 0, var(--trajectory-assistant-ttft-color) var(--trajectory-assistant-ttft), var(--trajectory-assistant-decoding-color) var(--trajectory-assistant-ttft), var(--trajectory-assistant-decoding-color) 100% )',
    count: 1,
    reason: 'the TTFT-to-decoding gradient reads along the fixed left-to-right time axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: var(--trajectory-selection-left)',
    count: 2,
    reason: 'the selection range is placed by time fractions on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'left: clamp( 0px, calc(var(--trajectory-hover-left) - 1px), calc(100% - 2px) )',
    count: 1,
    reason: 'the hover line follows the pointer position on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-trajectory/src/client/TrajectoryTimeline.module.css',
    declaration: 'right: 0',
    count: 1,
    reason: 'the selection end marker sits on the fixed left-to-right axis',
  },
  {
    file: 'packages/client/ui-dockkit/src/client/components/dockkit.module.css',
    declaration: 'border-bottom-right-radius: calc(var(--dsw-radius-panel) - 4px)',
    count: 1,
    reason: 'the resize grip sits on the physical bottom-right corner of the floating pane and follows pointer drag',
  },
  {
    file: 'packages/client/ui-dockkit/src/client/components/dockkit.module.css',
    declaration: 'border-right: 1.5px solid var(--dsw-alias-label-caption)',
    count: 1,
    reason: 'the resize grip sits on the physical bottom-right corner of the floating pane and follows pointer drag',
  },
  {
    file: 'packages/client/ui-dockkit/src/client/components/dockkit.module.css',
    declaration: 'left: max(0px, min(var(--dsh-dockkit-float-x), 100vw - var(--dsh-dockkit-float-width)))',
    count: 1,
    reason: 'a floating dock pane keeps script-measured pointer geometry in either writing direction',
  },
  {
    file: 'packages/client/ui-dockkit/src/client/components/dockkit.module.css',
    declaration: 'right: 0',
    count: 1,
    reason: 'the resize grip sits on the physical bottom-right corner of the floating pane and follows pointer drag',
  },
  {
    file: 'packages/client/ui-dockkit/src/client/components/dockkit.module.css',
    declaration: 'right: 4px',
    count: 1,
    reason: 'the resize grip sits on the physical bottom-right corner of the floating pane and follows pointer drag',
  },
  {
    file: 'packages/client/ui-model-selection/src/client/ModelSelect.module.css',
    declaration: 'left: 12px',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; this inset is the anchored card\'s physical fallback',
  },
  {
    file: 'packages/client/ui-model-selection/src/client/ModelSelect.module.css',
    declaration: 'right: anchor(right)',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; this inset is the anchored card\'s physical fallback',
  },
  {
    file: 'packages/client/ui-plugin-manager/src/client/PluginManagerPage.module.css',
    declaration: 'left: 12px',
    count: 4,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored popover\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-plugin-manager/src/client/PluginManagerPage.module.css',
    declaration: 'left: var(--plugin-part-x)',
    count: 1,
    reason: 'the card part offset is measured physical geometry from the part elements',
  },
  {
    file: 'packages/client/ui-plugin-manager/src/client/PluginManagerPage.module.css',
    declaration: 'right: 12px',
    count: 2,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored popover\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-plugin-manager/src/client/PluginManagerPage.module.css',
    declaration: 'right: max(12px, anchor(right))',
    count: 2,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored popover\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/PickerPopover.module.css',
    declaration: 'left: 12px',
    count: 2,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored picker\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/PickerPopover.module.css',
    declaration: 'left: max(12px, anchor(left))',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored picker\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/PickerPopover.module.css',
    declaration: 'right: 12px',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored picker\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/PickerPopover.module.css',
    declaration: 'right: max(12px, anchor(right))',
    count: 2,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored picker\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/ScheduleCatalogAction.module.css',
    declaration: 'left: 16px',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/ScheduleCatalogAction.module.css',
    declaration: 'left: max(16px, anchor(left))',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/ScheduleCatalogAction.module.css',
    declaration: 'right: 16px',
    count: 2,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/TaskMenu.module.css',
    declaration: 'left: 12px',
    count: 3,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/TaskMenu.module.css',
    declaration: 'left: max(12px, anchor(left))',
    count: 3,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/TaskMenu.module.css',
    declaration: 'right: 12px',
    count: 3,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-schedule/src/client/TaskMenu.module.css',
    declaration: 'right: max(12px, anchor(right))',
    count: 3,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; these insets pair with the anchored menu\'s physical fallbacks',
  },
  {
    file: 'packages/client/ui-settings-models/src/client/ModelsSection.module.css',
    declaration: 'border-right: 1.5px solid currentcolor',
    count: 1,
    reason: 'the disclosure chevron is drawn by physical borders and rotated by a physical transform',
  },
  {
    file: 'packages/client/ui-subagent/src/client/SubagentCatalog.module.css',
    declaration: 'left: clamp(16px, anchor(left), calc(100vw - var(--dsh-subagent-menu-width) - 16px))',
    count: 1,
    reason: 'CSS anchor positioning exposes only physical anchor() sides; this inset is the anchored catalog menu\'s physical fallback',
  },
]

/** One physical declaration found in a converted package. */
export interface LogicalCssViolation {
  /** Repository-relative style-sheet path. */
  readonly file: string
  /** 1-based line of the declaration. */
  readonly line: number
  /** Normalized declaration text. */
  readonly declaration: string
}

/** Result of scanning the converted packages. */
export interface LogicalCssScan {
  /** Physical declarations not recorded as exceptions. */
  readonly violations: readonly LogicalCssViolation[]
  /** Recorded exceptions whose declaration is missing or whose count changed. */
  readonly staleExceptions: readonly string[]
}

const PHYSICAL_LONGHAND = new Set([
  'margin-left', 'margin-right', 'padding-left', 'padding-right',
  'border-left', 'border-right', 'border-left-width', 'border-left-color', 'border-left-style',
  'border-right-width', 'border-right-color', 'border-right-style', 'left', 'right',
])

const PHYSICAL_CORNER = new Set([
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius',
])

const PHYSICAL_SHORTHAND = new Set(['margin', 'padding', 'inset'])

/** A gradient whose direction names a physical side rather than the inline axis. */
const PHYSICAL_GRADIENT = /(?:linear|radial|conic)-gradient\(\s*to\s+(?:left|right)\b/

/** A background position that names a physical edge rather than the inline axis. */
const PHYSICAL_BACKGROUND_POSITION = /(?:^|\s)(?:left|right)(?:\s|$)/

const DECLARATION = /(?:^|[;{])\s*([a-z-]+)\s*:\s*([^;{}]*)/gm

/** A transform argument that mirrors its distance with the writing-direction sign. */
const INLINE_SIGN = /var\(\s*--dsh-inline-sign\s*\)/

/**
 * Report a transform whose horizontal translation assumes a physical direction.
 *
 * `translateX(0)` is a no-op, and an argument that multiplies its distance by
 * `var(--dsh-inline-sign)` mirrors with the document. Every other non-zero translation, including
 * a negative one, lands on the same physical side in a right-to-left document.
 * @param value - a `transform` declaration value.
 * @returns whether any `translateX` in the value is physical.
 */
function physicalTranslate(value: string): boolean {
  for (const match of value.matchAll(/translateX\(/g)) {
    const start = match.index + match[0].length
    let depth = 1
    let end = start
    for (; end < value.length && depth > 0; end++) {
      const character = value[end]
      if (character === '(') depth++
      else if (character === ')') depth--
    }
    const argument = value.slice(start, end - 1).trim()
    if (/^0(?:px|%)?$/.test(argument)) continue
    if (INLINE_SIGN.test(argument)) continue
    return true
  }
  return false
}

/** Replace comment characters with spaces while keeping every newline, so offsets and lines stay valid. */
function maskComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '))
}

/** Collapse whitespace in declaration text so the exception list and the scan agree. */
function normalized(property: string, value: string): string {
  return `${property}: ${value.trim().replace(/\s+/g, ' ')}`
}

/** Split a shorthand value on top-level whitespace, keeping function calls and parenthesized math whole. */
function splitValues(value: string): string[] {
  const values: string[] = []
  let current = ''
  let depth = 0
  for (const character of value) {
    if (character === '(' || character === '[') depth++
    else if (character === ')' || character === ']') depth--
    if (/\s/.test(character) && depth === 0) {
      if (current !== '') values.push(current)
      current = ''
    } else {
      current += character
    }
  }
  if (current !== '') values.push(current)
  return values
}

/** Report a shorthand whose inline-start and inline-end values differ. */
function asymmetricShorthand(value: string): boolean {
  const values = splitValues(value)
  return values.length === 4 && values[3] !== values[1]
}

/** Report corner radii whose two inline ends differ, in shorthand order (block-start pair, then block-end pair). */
function asymmetricCorners(value: string): boolean {
  const values = splitValues(value)
  if (values.length === 4) {
    const [startStart, startEnd, endEnd, endStart] = values as [string, string, string, string]
    return startStart !== startEnd || endStart !== endEnd
  }
  if (values.length === 3) {
    const [startStart, , endEnd] = values as [string, string, string]
    return startStart !== endEnd
  }
  if (values.length === 2) {
    const [startStart, startEnd] = values as [string, string]
    return startStart !== startEnd
  }
  return false
}

/** Every style sheet under one package, repository-relative. */
function styleSheets(root: string, packageDir: string): string[] {
  const directory = join(root, packageDir, 'src')
  if (!statSync(directory).isDirectory()) throw new Error(`logical-css: ${packageDir} has no src directory`)
  const found: string[] = []
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith('.css')) found.push(relative(root, path).split('\\').join('/'))
    }
  }
  walk(directory)
  if (found.length === 0) throw new Error(`logical-css: ${packageDir} has no style sheets`)
  return found.sort()
}

/**
 * Scan the converted packages for physical sides.
 * @param root - repository root to resolve the package list and exception paths against.
 * @param packages - package directories to scan; defaults to every converted package.
 * @param exceptions - physical declarations kept on purpose; defaults to the recorded list.
 * @returns unrecorded physical declarations and recorded exceptions that no longer match.
 */
export function scanLogicalCss(
  root = resolve(import.meta.dirname, '..'),
  packages: readonly string[] = LOGICAL_CSS_PACKAGES,
  exceptions: readonly LogicalCssException[] = LOGICAL_CSS_EXCEPTIONS,
): LogicalCssScan {
  const recorded = new Map<string, { count: number; seen: number }>()
  for (const exception of exceptions) {
    recorded.set(`${exception.file}\n${exception.declaration}`, { count: exception.count, seen: 0 })
  }
  const violations: LogicalCssViolation[] = []
  for (const packageDir of packages) {
    for (const file of styleSheets(root, packageDir)) {
      const masked = maskComments(readFileSync(join(root, file), 'utf8'))
      for (const match of masked.matchAll(DECLARATION)) {
        const property = match[1] ?? ''
        const value = match[2] ?? ''
        // `text-align` and `float` take a physical keyword; a trailing `!important` does not change it.
        const keyword = value.trim().replace(/\s*!important$/i, '').trim()
        const physical = PHYSICAL_LONGHAND.has(property)
          || PHYSICAL_CORNER.has(property)
          || /^(?:left|right)$/.test(property === 'text-align' || property === 'float' ? keyword : '')
          || PHYSICAL_SHORTHAND.has(property) && asymmetricShorthand(value)
          || property === 'border-radius' && asymmetricCorners(value)
          || PHYSICAL_GRADIENT.test(value)
          || property === 'background-position' && PHYSICAL_BACKGROUND_POSITION.test(value.trim())
          || property === 'transform' && physicalTranslate(value)
        if (!physical) continue
        const declaration = normalized(property, value)
        const entry = recorded.get(`${file}\n${declaration}`)
        if (entry !== undefined && entry.seen < entry.count) {
          entry.seen++
          continue
        }
        const propertyStart = match.index + match[0].indexOf(property)
        violations.push({ file, line: masked.slice(0, propertyStart).split('\n').length, declaration })
      }
    }
  }
  const staleExceptions = [...recorded.entries()].flatMap(([key, entry]) => {
    if (entry.seen === entry.count) return []
    const newline = key.indexOf('\n')
    const file = key.slice(0, newline)
    const declaration = key.slice(newline + 1)
    return [`${file}: ${declaration} (recorded ${entry.count}, found ${entry.seen})`]
  })
  return { violations, staleExceptions }
}

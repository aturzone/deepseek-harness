/**
 * Session definitions: the event, header, and surface types; the `Session` and
 * `SessionStore` interfaces; the `Context.sessions`, `session/*` event, and
 * Typert lookup declarations; and the constants, type guards, validators, and
 * pure functions that read or check a session log. This package provides no
 * service: the Session Store plugin provides `ctx.sessions`.
 *
 * @module @deepseek-ai/dsh-session
 */

import { deepFreeze } from '@deepseek-ai/dsh-util-values'
import type { Scoped } from '@deepseek-ai/dsh-scope'
import type { ContentBlock, ToolResultMessage } from '@deepseek-ai/dsh-llm'
import type { TypertLookup } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionEvent, SessionEventMap, SessionId } from './types.ts'
import type { Session } from './session.ts'
import type { SessionStore } from './store.ts'
import { validateSessionEventData, validateSurfaceMetadata } from './surface.ts'
import { assertMessageEventShape } from './validation.ts'

export { buildForkSeed } from './fork.ts'
export { SessionForkError } from './fork-error.ts'
export type { SessionForkErrorCode } from './fork-error.ts'
export * from './types.ts'
export type { Session } from './session.ts'
export type { SessionStore } from './store.ts'
export type { AssistantMessage, DeveloperMessage, SystemMessage, ToolResultMessage, UserMessage } from '@deepseek-ai/dsh-llm'
export { interruptedTurnClosers, ToolCallRecovery, TOOL_NOT_STARTED, TOOL_OUTCOME_UNKNOWN } from './repair.ts'
export type { SystemSurfaceNode, SessionSurface, SurfaceFoldReplacement, SurfaceFoldResult, SessionMessageProjection, SessionMessageProjectionContext } from './surface.ts'
export { deriveEventMessage, isAppendSurfaceEvent, isReplacementSurfaceEvent, isSurfaceEvent, isSurfaceEligibleType } from './surface.ts'
export { KNOWN_SESSION_EVENT_TYPES, MESSAGE_PROJECTION_EVENT_TYPES } from './known-event-types.ts'
export { buildSessionHeader, checkSessionLog, needsInheritedSeedMarker } from './validation.ts'
export type { CheckSessionLogResult, SessionSeedMode, SurfaceTransitionValidator } from './validation.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    sessions: SessionStore
  }

  interface Events {
    /**
     * Read-only creation announcement after store entry.
     * New events reject until every synchronous listener has returned successfully.
     * A synchronous throw vetoes creation and rolls back with a paired disposal;
     * detach requested during dispatch is deferred.
     * A returned-promise rejection is logged but cannot retroactively veto this
     * synchronous boundary.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners
     * receive only sessions entered through that agent's context.
     * @param session - the session just entered and announced.
     * @mode emit
     */
    'session/created'(this: Scoped<Session>, session: Session): void
    /**
     * Emitted once when an announced session leaves the store, including
     * publication rollback, but never for an entry whose creation announcement
     * did not begin. Listener failures are logged and contained.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`) reuses the owner scope.
     * @param session - the session that is no longer live in the store.
     * @mode emit
     */
    'session/disposed'(this: Scoped<Session>, session: Session): void
    /**
     * Post-commit, fire-and-forget append feed. The listener snapshot resolves
     * before the log push, but callbacks run after it; observer failures are
     * logged and contained without making the committed append fail.
     * Array append commits every member before publishing them in order;
     * `session.seq` and `session.surface` already include the complete batch.
     * `session.currentBatchPublication` identifies the member being delivered.
     * Scope-filtered dispatch (`@deepseek-ai/dsh-scope`): agent-scoped listeners
     * receive only events from sessions entered through that agent's context.
     * @param session - the session whose log grew.
     * @param event - the appended event, exactly as recorded.
     * @mode emit
     */
    'session/event'(this: Scoped<Session>, session: Session, event: SessionEvent): void
    /**
     * Awaited parallel durability checkpoint: every listener runs and the
     * caller awaits all of them, with no waterfall veto. Scope-filtered dispatch
     * (`@deepseek-ai/dsh-scope`) reuses the session's owner scope.
     * @param session - the session whose buffered events must reach durable storage.
     * @mode parallel
     */
    'session/flush'(this: Scoped<Session>, session: Session): Promise<void> | void
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertLookupMap {
    session: TypertLookup<Session, SessionId>
  }
}

/**
 * Validate an exclusively owned event and deeply freeze its identified message
 * without copying the event. The caller transfers an object graph that no
 * producer retains and that shares no mutable children with another event.
 * Use {@link snapshotSessionEvent} when exclusive ownership is not guaranteed.
 * @param event - exclusively owned event imported across a trusted boundary.
 * @returns the same event object with a validated, deeply frozen message.
 * @throws when event-local surface metadata, request-header fields, or message invariants are invalid; history relations are not checked.
 */
export function adoptSessionEvent<T extends SessionEvent>(event: T): T {
  validateSessionEventData(event, `session event at seq ${event.seq}`)
  validateSurfaceMetadata(event)
  assertMessageEventShape(
    event,
    `session event at seq ${event.seq}`,
  )
  switch (event.type) {
    case 'user/message':
      deepFreeze(event.data)
      break
    case 'developer/message':
    case 'system/message':
    case 'assistant/message':
    case 'tool/result':
      deepFreeze(event.data.message)
      break
    default:
      // SessionEventMap is merge-extensible; plugin-owned events carry no core message.
      break
  }
  return event
}

/**
 * Detach one event while preserving deep immutability for its identified message.
 * @param event - event imported across a query or persistence boundary.
 * @returns a detached event snapshot with a validated, deeply frozen message.
 */
export function snapshotSessionEvent<T extends SessionEvent>(event: T): T {
  return adoptSessionEvent(structuredClone(event))
}

export { decodeSeqRanges, encodeSeqRanges } from './seq-ranges.ts'

/** Replace lone UTF-16 surrogates in one content block while it is still mutable data. */
function wellFormedBlock(block: ContentBlock): ContentBlock {
  if (block.type !== 'text' && block.type !== 'reasoning') return block
  return block.text.isWellFormed() ? block : { ...block, text: block.text.toWellFormed() }
}

/** Replace lone surrogate halves in tool-result text before it becomes durable model-visible state. */
function wellFormedToolMessage(message: ToolResultMessage): ToolResultMessage {
  const content = message.content.map(wellFormedBlock)
  return content.every((block, index) => block === message.content[index]) ? message : { ...message, content }
}

/**
 * Return tool-result data whose model-visible message text is well-formed UTF-16.
 *
 * A tool can emit a lone surrogate from user data, a script, or a raw truncation; the model
 * API rejects that escape on every later request once it is logged. Replacing only the invalid
 * halves keeps the recorded text identical to what the model sees.
 * @param data - the tool/result payload about to be appended.
 * @returns the same value when every string is already well-formed, else a sanitized copy.
 */
export function wellFormedToolResult(data: SessionEventMap['tool/result']): SessionEventMap['tool/result'] {
  const message = wellFormedToolMessage(data.message)
  const reason = data.error?.reason
  const error = data.error === undefined || reason === undefined || reason.isWellFormed()
    ? data.error
    : { ...data.error, reason: reason.toWellFormed() }
  return message === data.message && error === data.error
    ? data
    : { ...data, message, ...error === undefined ? {} : { error } }
}

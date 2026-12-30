/**
 * Disposing a Session unloads its live instance. A durable Session remains a
 * list row, so disposal marks it unavailable instead of removing the row; a
 * transient Session without persistence leaves the list.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import {
  MemorySessionDataService, createUnpublishedSession, mountAgentLoopTestDependencies, mountAgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionSeq, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import * as JsonlSessionPersistence from '@deepseek-ai/dsh-session-persistence-jsonl'
import type { SessionSummary } from '../src/types.ts'
import { createSessionTestRemote } from './test-remote.ts'

const ownedContexts = new Set<Context>()
const ownedRoots = new Set<string>()
afterEach(async () => {
  await Promise.all([...ownedContexts].map(ctx => ctx.fiber.dispose()))
  ownedContexts.clear()
  await Promise.all([...ownedRoots].map(root => rm(root, { recursive: true, force: true })))
  ownedRoots.clear()
})

const conversationEvents = [
  { type: 'turn/start', seq: SessionSeq(0), time: 1, data: { turn: 1 } },
  {
    type: 'user/message', seq: SessionSeq(1), time: 1,
    data: createUserMessage({ content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }),
    surfaceOp: 'append',
  },
  { type: 'turn/end', seq: SessionSeq(2), time: 2, data: { turn: 1, reason: { kind: 'completed' } } },
] as SessionEvent[]

async function durableHarness(): Promise<{ ctx: Context; memoryCtx: Context; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-session-disposal-'))
  ownedRoots.add(root)
  const ctx = new Context()
  ownedContexts.add(ctx)
  await mountAgentLoopTestDependencies(ctx)
  await ctx.use(JsonlSessionPersistence, { root })
  await createSessionTestRemote(ctx, { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: root })
  await mountAgentLoopTestHarness(ctx)
  const memoryCtx = new Context()
  ownedContexts.add(memoryCtx)
  await memoryCtx.use(MemorySessionDataService)
  return { ctx, memoryCtx, root }
}

describe('Session disposal list updates', () => {
  it('keeps a durable Session row and marks it unavailable on disposal', async () => {
    const { ctx, memoryCtx, root } = await durableHarness()
    const id = brandString<SessionId>('session-durable-disposal')
    const prepared = await createUnpublishedSession(memoryCtx, { id, meta: { cwd: root } })
    const handle = await ctx.sessionPersistence.create(prepared.header)
    await handle.append(conversationEvents)
    await handle.close()

    const added: SessionSummary[] = []
    const removed: SessionId[] = []
    const events: string[] = []
    ctx.on('api-session/added', (summary) => {
      if (summary.sessionId !== id) return
      added.push(summary)
      events.push(`added:${summary.agentAvailable}`)
    })
    ctx.on('api-session/removed', (sessionId) => {
      if (sessionId !== id) return
      removed.push(sessionId)
      events.push('removed')
    })

    const resumed = await ctx.agents.resume({ resumeSessionId: id })
    await resumed.dispose()

    expect(removed).toEqual([])
    expect(events.at(-1)).toBe('added:false')
    expect(added.at(-1)).toMatchObject({ sessionId: id, agentAvailable: false, running: false })
  })

  it('removes a transient Session row on disposal without persistence', async () => {
    const ctx = new Context()
    ownedContexts.add(ctx)
    await mountAgentLoopTestDependencies(ctx)
    await createSessionTestRemote(ctx, { defaultModelSelection: () => ({ provider: 'p', model: 'm' }), cwd: '/tmp' })
    await mountAgentLoopTestHarness(ctx)
    const id = brandString<SessionId>('session-transient-disposal')
    const added: SessionSummary[] = []
    const removed: SessionId[] = []
    ctx.on('api-session/added', (summary) => {
      if (summary.sessionId === id) added.push(summary)
    })
    ctx.on('api-session/removed', (sessionId) => {
      if (sessionId === id) removed.push(sessionId)
    })

    const created = await ctx.agents.create({ sessionId: id, agentOptions: {}, meta: { cwd: '/tmp' } })
    expect(added.length).toBeGreaterThan(0)
    await created.dispose()

    expect(removed).toEqual([id])
  })
})

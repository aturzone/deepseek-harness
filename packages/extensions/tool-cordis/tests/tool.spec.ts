/** Directory discovery and exact queries through one model-facing tool. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { CordisInspectRegistryService } from '@deepseek-ai/dsh-cordis-host-runner'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRegistry, { type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as ToolCordis from '../src/index.ts'

async function fixture() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRegistry)
  ctx.tools.setRoot(new NativeToolRegistry())
  await ctx.plugin(CordisInspectRegistryService, 10_000)
  const fiber = await ctx.plugin(ToolCordis)
  const tool = ctx.tools.get('cordis_inspect')!
  const exec = { signal: new AbortController().signal } as ToolRunContext
  return { ctx, fiber, tool, exec }
}

function registerServiceProvider(ctx: Context, received: unknown[]) {
  ctx.cordisInspect.register({
    manifest: {
      id: 'Service',
      description: 'Service inspection.',
      methods: [{
        name: 'listService',
        description: 'Read one Service.',
        inputSchema: {
          type: 'object',
          properties: { service: { type: 'string' } },
          additionalProperties: false,
        },
        outputSchema: { description: 'Echoed input.' },
      }],
    },
    query: (_method, input) => {
      received.push(input)
      return Promise.resolve({ input: input ?? null })
    },
  })
}

it('lists providers without query and withdraws its single registration on disposal', async () => {
  const { ctx, fiber, tool, exec } = await fixture()
  expect(ctx.tools.getAll().map(row => row.name)).toEqual(['cordis_inspect'])
  const value = { providers: [] }
  expect(await tool.execute({}, exec)).toEqual(value)
  expect(tool.output.render({}, value)).toEqual([{ type: 'text', text: JSON.stringify(value, null, 2) }])
  expect(tool.presentCall?.({})).toMatchObject({ kind: 'read', title: 'List Cordis Inspect Providers' })
  await fiber.dispose()
  expect(ctx.tools.getAll()).toEqual([])
})

it.each(['host', 'client'])('forwards the %s query, Agent, and cancellation signal', async (platform) => {
  const { ctx, tool, exec } = await fixture()
  const agent = { ctx } as Agent
  const dispatch = vi.spyOn(ctx.cordisInspect, 'query').mockResolvedValue({ answer: 42 })
  const query = { platform, provider: 'Service', method: 'listService', input: { service: 'tools' } }
  expect(await tool.execute({ query }, { ...exec, agent })).toEqual({ platform, provider: 'Service', method: 'listService', data: { answer: 42 } })
  expect(dispatch).toHaveBeenCalledExactlyOnceWith(platform, 'Service', 'listService', query.input, agent, exec.signal)
  expect(tool.presentCall?.({ query })).toMatchObject({ kind: 'read', title: `Query Cordis ${platform} Service.listService` })
})

it('requires an Agent for a query but not for discovery', async () => {
  const { tool, exec } = await fixture()
  await expect(tool.execute({ query: { platform: 'host', provider: 'Service', method: 'listService' } }, exec)).rejects.toMatchObject({
    name: 'ToolContextUnavailableError', code: 'TOOL_CONTEXT_UNAVAILABLE', message: 'Cordis inspection requires an Agent-backed session',
  })
})

it('declares discovery and valid queries parallel-safe', async () => {
  const { tool } = await fixture()
  expect(tool.isConcurrencySafe?.({})).toBe(true)
  for (const platform of ['host', 'client']) {
    expect(tool.isConcurrencySafe?.({ query: { platform, provider: 'Service', method: 'listService' } })).toBe(true)
  }
  expect(tool.isConcurrencySafe?.({ query: {} })).toBe(false)
  expect(tool.host).toBe('independent')
})

it.each([null, {}, { platform: 'host', provider: 'Service' }, { platform: 'other', provider: 'Service', method: 'listService' }])(
  'rejects a malformed query before dispatch: %j', async (query) => {
    const { ctx, tool, exec } = await fixture()
    const dispatch = vi.spyOn(ctx.cordisInspect, 'query')
    await expect(tool.execute({ query }, exec)).rejects.toThrow()
    expect(dispatch).not.toHaveBeenCalled()
  },
)

it('decodes a JSON-encoded object input before provider validation', async () => {
  const { ctx, tool, exec } = await fixture()
  const received: unknown[] = []
  registerServiceProvider(ctx, received)
  const agent = { ctx } as Agent
  await expect(tool.execute({
    query: {
      platform: 'host',
      provider: 'Service',
      method: 'listService',
      input: '{"service":"tools"}',
    },
  }, { ...exec, agent })).resolves.toEqual({
    platform: 'host',
    provider: 'Service',
    method: 'listService',
    data: { input: { service: 'tools' } },
  })
  expect(received).toEqual([{ service: 'tools' }])
})

it.each([
  ['invalid JSON', '{"service":', /not valid JSON/],
  ['a JSON non-object', '[1]', /must be a JSON object/],
  ['a JSON primitive', '42', /must be a JSON object/],
])('rejects %s sent as input without dispatching', async (_label, input, message) => {
  const { ctx, tool, exec } = await fixture()
  const received: unknown[] = []
  registerServiceProvider(ctx, received)
  const agent = { ctx } as Agent
  await expect(tool.execute({
    query: { platform: 'host', provider: 'Service', method: 'listService', input },
  }, { ...exec, agent })).rejects.toMatchObject({
    name: 'InspectError',
    code: 'INSPECT_INVALID_INPUT',
    message: expect.stringMatching(message),
  })
  expect(received).toEqual([])
})

it.each([
  ['null', null],
  ['an empty string', ''],
  ['a blank string', '   '],
])('treats %s input as omitted', async (_label, input) => {
  const { ctx, tool, exec } = await fixture()
  const received: unknown[] = []
  registerServiceProvider(ctx, received)
  const agent = { ctx } as Agent
  await expect(tool.execute({
    query: { platform: 'host', provider: 'Service', method: 'listService', input },
  }, { ...exec, agent })).resolves.toMatchObject({ data: { input: null } })
  expect(received).toEqual([undefined])
})

it('advertises object, JSON string, and null input alternatives in the model schema', async () => {
  const { tool } = await fixture()
  expect(tool.parameters).toMatchObject({
    properties: {
      query: {
        properties: {
          input: {
            oneOf: [
              { type: 'object', additionalProperties: true },
              { type: 'string' },
              { type: 'null' },
            ],
            description: expect.any(String),
          },
        },
      },
    },
  })
})

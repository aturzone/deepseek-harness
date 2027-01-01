/** Watch initialization, target filtering, and asynchronous release for local files. */
import { Context } from '@deepseek-ai/cordis'
import type { FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import { brandString } from '@deepseek-ai/dsh-brand'
import { EventEmitter } from 'node:events'
import * as nodeFs from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import * as chokidar from 'chokidar'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { LocalFileSystem } from '../src/index.ts'

type NativeListener = (eventType: nodeFs.WatchEventType, filename: string | null) => void

function createFakeWatcher() {
  return Object.assign(new EventEmitter(), { close: vi.fn<() => void>() })
}

const nativeWatch = vi.hoisted(() => ({
  listener: undefined as NativeListener | undefined,
  watcher: undefined as ReturnType<typeof createFakeWatcher> | undefined,
  failure: undefined as Error | string | undefined,
}))

vi.mock('chokidar', async (importOriginal) => {
  const original = await importOriginal<typeof import('chokidar')>()
  return { ...original, watch: vi.fn(original.watch) }
})

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>()
  const watch = vi.fn((_root: nodeFs.PathLike, listener: NativeListener) => {
    nativeWatch.listener = listener
    if (nativeWatch.failure !== undefined) throw nativeWatch.failure
    const watcher = nativeWatch.watcher
    if (watcher === undefined) throw new Error('Native watcher fixture missing')
    return watcher as Partial<nodeFs.FSWatcher> as nodeFs.FSWatcher
  })
  return { ...original, watch }
})

afterEach(() => { vi.restoreAllMocks() })

async function setup(kind: 'file' | 'directory' | 'missing' = 'file') {
  const watcher = new chokidar.FSWatcher()
  onTestFinished(() => watcher.close())
  const started = Promise.withResolvers<undefined>()
  const watch = vi.mocked(chokidar.watch).mockReset().mockImplementation(() => {
    started.resolve(undefined)
    return watcher
  })
  const nativeWatcher = createFakeWatcher()
  nativeWatch.listener = undefined
  nativeWatch.watcher = nativeWatcher
  nativeWatch.failure = undefined
  const watchFs = vi.mocked(nodeFs.watch)
  watchFs.mockClear()
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.use(LocalFileSystem)
  const path = resolve('/workspace/file.txt')
  const target = { targetKey: brandString<FsTargetKey>(path), displayPath: 'file.txt' }
  const stat = vi.spyOn(ctx.fs, 'stat').mockResolvedValue(kind === 'missing'
    ? undefined : { type: kind, version: brandString<FsVersion>('v1'), size: 1 })
  const changed = vi.fn<(error?: Error) => void>()
  const controller = new AbortController()
  onTestFinished(() => { controller.abort() })
  const emitNative = (eventType: nodeFs.WatchEventType, filename: string | null) => {
    if (nativeWatch.listener === undefined) throw new Error('Expected a native watch listener')
    nativeWatch.listener(eventType, filename)
  }
  return {
    watcher, watch, watchFs, nativeWatcher, fs: ctx.fs, target, changed, controller, path, stat, started: started.promise, emitNative,
  }
}

describe('local filesystem watch', () => {
  it.each(['file', 'missing'] as const)('watches a %s target through its parent directory without Chokidar', async (kind) => {
    const h = await setup(kind)
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    await Promise.resolve()
    expect(h.watchFs).toHaveBeenCalledExactlyOnceWith(dirname(h.path), expect.any(Function))
    expect(h.watch).not.toHaveBeenCalled()
    const close = await pending
    h.emitNative('change', 'unrelated.txt')
    h.emitNative('change', 'target.txt.tmp')
    expect(h.changed).not.toHaveBeenCalled()
    h.emitNative('change', 'file.txt')
    expect(h.changed).toHaveBeenCalledExactlyOnceWith()
    h.emitNative('rename', 'file.txt')
    h.emitNative('change', null)
    expect(h.changed).toHaveBeenCalledTimes(3)
    await close()
    expect(h.nativeWatcher.close).toHaveBeenCalledOnce()
  })

  it('reports and rejects a native watch initialization failure', async () => {
    const h = await setup()
    const failure = new Error('watch failed')
    nativeWatch.failure = failure
    await expect(h.fs.watch(h.target, h.changed, h.controller.signal)).rejects.toBe(failure)
    expect(h.changed).toHaveBeenCalledExactlyOnceWith(failure)
    expect(h.watch).not.toHaveBeenCalled()
  })

  it('normalizes non-Error native watch initialization failures', async () => {
    const h = await setup()
    nativeWatch.failure = 'watch unavailable'
    await expect(h.fs.watch(h.target, h.changed, h.controller.signal)).rejects.toThrow('watch unavailable')
    expect(h.changed).toHaveBeenCalledOnce()
    expect(h.changed.mock.calls[0]![0]).toBeInstanceOf(Error)
    expect(h.watch).not.toHaveBeenCalled()
  })

  it('normalizes native watcher errors after initialization', async () => {
    const h = await setup()
    const close = await h.fs.watch(h.target, h.changed, h.controller.signal)
    const failure = new Error('watch failed')
    h.nativeWatcher.emit('error', failure)
    // EventEmitter callbacks can receive non-Error values from the external watcher.
    h.nativeWatcher.emit('error', 'watch unavailable')
    expect(h.changed.mock.calls).toEqual([[failure], [new Error('watch unavailable')]])
    await close()
    expect(h.nativeWatcher.close).toHaveBeenCalledOnce()
  })

  it('watches a directory itself with Chokidar without filtering its direct entries', async () => {
    const h = await setup('directory')
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    await h.started
    expect(h.watch).toHaveBeenCalledExactlyOnceWith(h.path, { ignoreInitial: true, depth: 0 })
    expect(h.watchFs).not.toHaveBeenCalled()
    h.watcher.emit('ready')
    const close = await pending
    h.watcher.emit('all', 'change', join(h.path, 'child.txt'))
    expect(h.changed).toHaveBeenCalledExactlyOnceWith()
    await close()
    expect(h.watcher.closed).toBe(true)
  })

  it('does not acquire a watcher when cancelled during metadata lookup', async () => {
    const h = await setup()
    const metadata = Promise.withResolvers<undefined>()
    h.stat.mockReturnValueOnce(metadata.promise)
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    const rejected = expect(pending).rejects.toThrow()
    h.controller.abort()
    metadata.resolve(undefined)
    await rejected
    expect(h.watchFs).not.toHaveBeenCalled()
    expect(h.watch).not.toHaveBeenCalled()
  })

  it('rejects an already-cancelled initialization without acquiring a watcher', async () => {
    const h = await setup()
    h.controller.abort()
    await expect(h.fs.watch(h.target, h.changed, h.controller.signal)).rejects.toThrow()
    expect(h.watchFs).not.toHaveBeenCalled()
    expect(h.watch).not.toHaveBeenCalled()
  })

  it('closes the acquired directory watcher when initialization is cancelled', async () => {
    const h = await setup('directory')
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    const rejected = expect(pending).rejects.toThrow()
    await h.started
    h.controller.abort()
    await rejected
    expect(h.watcher.closed).toBe(true)
    expect(h.changed).not.toHaveBeenCalled()
  })

  it('reports Chokidar initialization errors and closes before rejecting', async () => {
    const h = await setup('directory')
    const error = new Error('watch failed')
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    const rejected = expect(pending).rejects.toBe(error)
    await h.started
    h.watcher.emit('error', error)
    await rejected
    expect(h.changed).toHaveBeenCalledExactlyOnceWith(error)
    expect(h.watcher.closed).toBe(true)
  })

  it('normalizes Chokidar watcher errors after initialization', async () => {
    const h = await setup('directory')
    const pending = h.fs.watch(h.target, h.changed, h.controller.signal)
    await h.started
    h.watcher.emit('ready')
    const close = await pending
    const error = new Error('watch failed')
    h.watcher.emit('error', error)
    // EventEmitter callbacks can receive non-Error values from the external watcher.
    h.watcher.emit('error', 'watch unavailable')
    expect(h.changed.mock.calls).toEqual([[error], [new Error('watch unavailable')]])
    await close()
    expect(h.watcher.closed).toBe(true)
  })
})

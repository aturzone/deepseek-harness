import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  compileLinuxLauncher,
  createLaunchFixture,
  expectedObservation,
  launcherOnlyRejections,
  linuxLaunchCases,
  observeLaunch,
  observeSignals,
} from './fixtures/linux-launch-cases.ts'
import { linuxRunnerInvocation } from '../src/linux-launcher.ts'
import { spawnRunnerInvocation } from '../src/runner-launch.ts'
import type { RunnerInvocation } from '../src/runner-launch.ts'

const scratch = mkdtempSync(join(tmpdir(), 'dsh-linux-launcher-'))
afterAll(() => { rmSync(scratch, { recursive: true, force: true }) })

describe('prebuilt launcher selection', () => {
  it('returns an installed executable and otherwise leaves the Node runner', () => {
    const executable = join(scratch, 'installed')
    expect(linuxRunnerInvocation(executable)).toBeUndefined()
    writeFileSync(executable, '')
    chmodSync(executable, 0o600)
    // Windows reports every readable file as executable.
    if (process.platform !== 'win32') expect(linuxRunnerInvocation(executable)).toBeUndefined()
    chmodSync(executable, 0o700)
    expect(linuxRunnerInvocation(executable)).toEqual([executable])
  })

  it('keeps the embedded Node runner in a single-file executable', () => {
    Object.defineProperty(process, 'pkg', { configurable: true, value: {} })
    try {
      expect(linuxRunnerInvocation(process.execPath)).toBeUndefined()
    } finally {
      Reflect.deleteProperty(process, 'pkg')
    }
  })

  it('looks in the platform package by default', () => {
    const invocation = linuxRunnerInvocation()
    if (invocation !== undefined) expect(invocation[0]).toMatch(/[\\/]bin[\\/]subprocess-exec$/u)
  })
})

describe.skipIf(process.platform !== 'linux')('Linux launch request', () => {
  const node = spawnRunnerInvocation()
  const launcher: RunnerInvocation = process.platform === 'linux' ? compileLinuxLauncher(scratch) : ['/unavailable']
  const fixture = createLaunchFixture()
  afterAll(() => { fixture.dispose() })

  describe.each([['Node runner', node], ['launcher', launcher]] as const)('%s', (_name, runner) => {
    it.each(linuxLaunchCases)('$name', (launch) => {
      const { pid: _pid, ...observed } = observeLaunch(runner, launch, fixture)
      expect(observed).toEqual(expectedObservation(launch, fixture))
    }, 30_000)

    it('keeps its process ID and the limits and file mode mask of the host', () => {
      const argv = ['/bin/sh', '-c', 'ulimit -a; umask']
      const direct = spawnSync(argv[0] as string, argv.slice(1), { encoding: 'utf8' })
      const limits = observeLaunch(runner, { name: 'limits', argv: () => argv, expected: () => ({}) }, fixture)
      expect(limits.stdout).toBe(direct.stdout)
      const identity = observeLaunch(runner, { name: 'pid', argv: () => ['/bin/sh', '-c', 'echo $$'], expected: () => ({}) }, fixture)
      expect(identity.stdout).toBe(`${String(identity.pid)}\n`)
    }, 30_000)
  })

  it.each(launcherOnlyRejections)('the launcher alone rejects $name', (launch) => {
    const { pid: _pid, ...observed } = observeLaunch(launcher, launch, fixture)
    expect(observed).toEqual(expectedObservation(launch, fixture))
    const { pid: _nodePid, ...accepted } = observeLaunch(node, launch, fixture)
    expect(accepted).toEqual(expectedObservation({ ...launch, expected: () => launch.nodeExpected }, fixture))
  }, 30_000)

  it('starts the target with default signal dispositions and an empty mask', () => {
    expect(observeSignals(launcher, fixture)).toEqual({ blocked: 0n, ignored: 0n })
    const { blocked, ignored } = observeSignals(node, fixture)
    // Node ignores SIGPIPE and SIGXFSZ for its own process, and execve keeps ignored dispositions.
    const ignoredByNode = 1n << 12n | 1n << 24n
    expect({ blocked, ignored: ignored & ~ignoredByNode }).toEqual({ blocked: 0n, ignored: 0n })
  }, 30_000)
})

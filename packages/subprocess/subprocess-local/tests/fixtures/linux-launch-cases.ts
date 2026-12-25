/** Launch cases that the Node runner and the prebuilt Linux launcher must both satisfy. */

import { spawnSync } from 'node:child_process'
import type { StdioOptions } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { LinuxLaunchRequest } from '../../src/runner-protocol.ts'
import { readLinuxStartupError } from '../../src/runner-protocol.ts'
import { runnerEnvironment } from '../../src/runner-launch.ts'
import type { RunnerInvocation } from '../../src/runner-launch.ts'

const SYSTEM_PATH = '/usr/bin:/bin'
const LAUNCHER_SOURCE = resolve(import.meta.dirname, '../../../../../native/system/packages/entry/src/subprocess-exec.c')

/**
 * Compile the launcher source with the host C compiler, which the host addon build also needs.
 * The shipped static musl binary is covered by `native/system/test` and the built-artifact suite.
 * @param directory - existing directory that receives the executable.
 * @returns the invocation of the compiled launcher.
 */
export function compileLinuxLauncher(directory: string): RunnerInvocation {
  const executable = join(directory, 'subprocess-exec')
  const result = spawnSync('cc', ['-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-o', executable, LAUNCHER_SOURCE], { encoding: 'utf8' })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) throw new Error(`cc could not build ${LAUNCHER_SOURCE}:\n${result.stderr}`)
  return [executable]
}

/** Everything a host can observe about one launch. */
export interface LaunchObservation {
  status: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  /** Whether the request file was removed. */
  consumed: boolean
  /**
   * Published startup error. Rejected requests carry no code, and their message is compared as the
   * constant `invalid request` because the Node runner reports the JSON parser's own text.
   */
  failure: 'none' | 'invalid request' | { message: string; code: string; syscall: string; path: string }
}

/** Files available to a case, rooted at a private directory that is also its default cwd. */
export interface LaunchFixture {
  directory: string
}

/** One launch and the observation it must produce. */
export interface LaunchCase {
  name: string
  /**
   * Request fields, or the exact file content. Omitted fields default to the fixture directory, the
   * system PATH, and the output pipes that {@link observeLaunch} creates for the child.
   */
  request?: (fixture: LaunchFixture) => Partial<LinuxLaunchRequest> | string | Buffer
  argv: (fixture: LaunchFixture) => string[]
  /** Shell text that ends by executing `"$@"`; it establishes state the runner inherits. */
  before?: string
  /**
   * Give the runner a stdin with O_NONBLOCK. It arrives as descriptor 3 and is duplicated by the
   * shell, because Node makes descriptors 0 to 2 blocking when it spawns a child.
   */
  nonblockingStdin?: boolean
  stdio?: Exclude<StdioOptions, string>
  /** Differences from a silent, successful launch that consumed its request. */
  expected: (fixture: LaunchFixture) => Partial<LaunchObservation>
}

function script(path: string, text: string, mode = 0o700): void {
  writeFileSync(path, text)
  chmodSync(path, mode)
}

/**
 * Create the files that cases refer to.
 * @returns the fixture and its removal.
 */
export function createLaunchFixture(): LaunchFixture & { dispose(): void } {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-launch-case-')))
  for (const name of ['bin', 'denied', 'loop', 'real']) mkdirSync(join(directory, name))
  // Prints the path it was started through, then its arguments.
  const report = 'for value in "$0" "$@"; do printf "<%s>" "$value"; done\n'
  script(join(directory, 'tool'), `#!/bin/sh\n${report}`)
  script(join(directory, 'bin/tool'), `#!/bin/sh\n${report}`)
  script(join(directory, 'real/tool'), `#!/bin/sh\n${report}`)
  script(join(directory, 'bin/plain'), report)
  script(join(directory, 'denied/tool'), '#!/bin/sh\necho denied\n', 0o600)
  script(join(directory, 'bin/orphan'), '#!/no/such/interpreter\n')
  symlinkSync('tool', join(directory, 'loop/tool'))
  symlinkSync('real', join(directory, 'link'))
  return { directory, dispose: () => { rmSync(directory, { recursive: true, force: true }) } }
}

function requestContent(launch: LaunchCase, fixture: LaunchFixture): string | Buffer {
  const request = launch.request?.(fixture) ?? {}
  return typeof request === 'string' || Buffer.isBuffer(request)
    ? request
    : JSON.stringify({ cwd: fixture.directory, env: { PATH: SYSTEM_PATH }, pipeFds: [1, 2], ...request })
}

function observeFailure(startupErrorPath: string): LaunchObservation['failure'] {
  const error = readLinuxStartupError(startupErrorPath)?.error
  if (error === undefined) return 'none'
  if (error.code === undefined) return 'invalid request'
  return { message: error.message, code: error.code, syscall: String(error.syscall), path: String(error.path) }
}

/**
 * Run one case through one runner.
 * @param runner - runner under test.
 * @param launch - case to run.
 * @param fixture - files created by {@link createLaunchFixture}.
 * @returns the observation and the process ID the host saw.
 */
export function observeLaunch(
  runner: RunnerInvocation,
  launch: LaunchCase,
  fixture: LaunchFixture,
): LaunchObservation & { pid: number } {
  const directory = mkdtempSync(join(fixture.directory, 'launch-'))
  const requestPath = join(directory, 'launch-request.json')
  writeFileSync(requestPath, requestContent(launch, fixture), { mode: 0o600 })
  const command = [...runner, '--', ...launch.argv(fixture)]
  const before = launch.nonblockingStdin === true ? 'exec "$@" <&3' : launch.before
  const [file, ...args] = before === undefined ? command : ['/bin/sh', '-c', before, 'sh', ...command]
  const stdin = launch.nonblockingStdin === true ? openSync('/dev/null', constants.O_RDONLY | constants.O_NONBLOCK) : undefined
  try {
    const result = spawnSync(file as string, args, {
      encoding: 'utf8',
      env: runnerEnvironment(requestPath, runner),
      maxBuffer: 16 * 1024 * 1024,
      stdio: stdin === undefined ? launch.stdio ?? ['ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe', stdin],
      timeout: 30_000,
    })
    if (result.error !== undefined) throw result.error
    return {
      pid: result.pid,
      status: result.status,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      consumed: !existsSync(requestPath),
      failure: observeFailure(join(directory, 'startup-error.json')),
    }
  } finally {
    if (stdin !== undefined) closeSync(stdin)
  }
}

/**
 * Complete a case's expectation.
 * @param launch - case whose differences are applied.
 * @param fixture - files created by {@link createLaunchFixture}.
 * @returns the full expected observation.
 */
export function expectedObservation(launch: LaunchCase, fixture: LaunchFixture): LaunchObservation {
  return { status: 0, signal: null, stdout: '', stderr: '', consumed: true, failure: 'none', ...launch.expected(fixture) }
}

function spawnFailure(program: string, code: string): Partial<LaunchObservation> {
  return { status: 127, failure: { message: `spawn ${program} ${code}`, code, syscall: `spawn ${program}`, path: program } }
}

const REJECTED: Partial<LaunchObservation> = { status: 127, failure: 'invalid request' }
const printEnvironment = (): string[] => ['/bin/cat', '/proc/self/environ']
const environmentText = (env: Record<string, string>): string =>
  Object.entries(env).map(([name, value]) => `${name}=${value}\0`).join('')

function environmentCase(name: string, env: Record<string, string>, received = env): LaunchCase {
  return { name, request: () => ({ env }), argv: printEnvironment, expected: () => ({ stdout: environmentText(received) }) }
}

function pathCase(name: string, path: (directory: string) => string, started: (directory: string) => string): LaunchCase {
  return {
    name,
    request: ({ directory }) => ({ env: { PATH: path(directory) } }),
    argv: () => ['tool', 'one two', ''],
    expected: ({ directory }) => ({ stdout: `<${started(directory)}><one two><>` }),
  }
}

function pathFailure(name: string, path: (directory: string) => string, code: string): LaunchCase {
  return {
    name,
    request: ({ directory }) => ({ env: { PATH: path(directory) } }),
    argv: () => ['tool'],
    expected: () => spawnFailure('tool', code),
  }
}

function rejectedCase(name: string, content: string): LaunchCase {
  return { name, request: () => content, argv: () => ['/bin/echo', 'ran'], expected: () => REJECTED }
}

const largeEnvironment = Object.fromEntries(
  Array.from({ length: 3_000 }, (_, index) => [`VARIABLE_${String(index)}`, `${String(index)}:${'é'.repeat(100)}`]),
)

/** Cases with one required observation, whichever runner consumes the request. */
export const linuxLaunchCases: readonly LaunchCase[] = [
  // Argument and environment exactness.
  {
    name: 'passes argv unchanged',
    argv: ({ directory }) => [join(directory, 'tool'), '', 'one two', '--', '$HOME "q" \\', 'é 日本 😀', 'line\nbreak'],
    expected: ({ directory }) => ({ stdout: `<${directory}/tool><><one two><--><$HOME "q" \\><é 日本 😀><line\nbreak>` }),
  },
  environmentCase('passes only the requested environment, in order', { Z: '1', PATH: '/none', A: '', 'odd name': 'a=b' }),
  environmentCase('restores a target variable that collides with the request locator', { DSH_SUBPROCESS_RUNNER: 'target' }),
  environmentCase('passes an empty environment', {}),
  environmentCase('decodes non-ASCII and escaped text', { 'é': '日本 😀', CONTROL: '\u0001\b\f\n\r\t"\\/\u007f\u2028' }),
  environmentCase(
    'replaces unpaired surrogates with U+FFFD',
    { HIGH: 'a\ud800', LOW: '\udc00b', REVERSED: '\udc00\ud800', DOUBLED: '\ud800\ud83d\ude00', BEFORE_ESCAPE: '\ud800\n' },
    { HIGH: 'a\ufffd', LOW: '\ufffdb', REVERSED: '\ufffd\ufffd', DOUBLED: '\ufffd😀', BEFORE_ESCAPE: '\ufffd\n' },
  ),
  environmentCase('passes a large environment', largeEnvironment),
  {
    name: 'reports a variable longer than the kernel accepts',
    request: () => ({ env: { HUGE: 'x'.repeat(256 * 1024) } }),
    argv: printEnvironment,
    expected: () => spawnFailure('/bin/cat', 'E2BIG'),
  },
  {
    name: 'accepts escaped field names and insignificant whitespace',
    request: () => '\r\n{ "\\u0063wd" :\t"\\/", "env" : { "A\\u003d" : "\\uD83D\\uDE00\\u00E9" } , "pipeFds" : [ ] }\n',
    argv: printEnvironment,
    expected: () => ({ stdout: 'A==😀é\0' }),
  },
  {
    name: 'takes the last value of repeated fields and variables',
    request: () => '{"cwd":"/none","cwd":"/","env":{"GONE":"1"},"env":{"A":"1","B":"2","A":"3"},"pipeFds":[0],"pipeFds":[]}',
    argv: printEnvironment,
    expected: () => ({ stdout: 'A=3\0B=2\0' }),
  },

  // Executable lookup.
  {
    name: 'searches the default path when PATH is absent',
    request: () => ({ env: {} }),
    argv: () => ['cat', '/dev/null'],
    expected: () => ({}),
  },
  pathCase('treats an empty PATH as the working directory', () => '', directory => `${directory}/tool`),
  pathCase('treats a leading empty entry as the working directory', directory => `:${directory}/bin`, directory => `${directory}/tool`),
  pathCase('treats a trailing empty entry as the working directory', () => '/none:', directory => `${directory}/tool`),
  pathCase('resolves relative entries from the working directory', () => 'none:bin', directory => `${directory}/bin/tool`),
  pathCase('adds no second slash after an entry that ends with one', directory => `${directory}/bin/`, directory => `${directory}/bin/tool`),
  pathCase('continues past a permission failure', directory => `${directory}/denied:${directory}/bin`, directory => `${directory}/bin/tool`),
  pathCase('continues past an entry that is a file', directory => `${directory}/tool:${directory}/bin`, directory => `${directory}/bin/tool`),
  pathFailure('reports a permission failure when no later entry matches', directory => `${directory}/denied:/none`, 'EACCES'),
  pathFailure('reports a missing executable', () => '/none:/usr/none', 'ENOENT'),
  pathFailure('stops at an unexpected lookup failure', directory => `${directory}/loop:${directory}/bin`, 'ELOOP'),
  {
    name: 'joins relative entries to the root directory without a double slash',
    request: ({ directory }) => ({ cwd: '/', env: { PATH: `${directory.slice(1)}/bin` } }),
    argv: () => ['tool'],
    expected: ({ directory }) => ({ stdout: `<${directory}/bin/tool>` }),
  },
  {
    name: 'resolves relative entries from the physical working directory',
    request: ({ directory }) => ({ cwd: join(directory, 'link'), env: { PATH: '' } }),
    argv: () => ['tool'],
    expected: ({ directory }) => ({ stdout: `<${directory}/real/tool>` }),
  },
  {
    name: 'does not search PATH for a program that contains a slash',
    argv: () => ['./bin/tool'],
    expected: () => ({ stdout: '<./bin/tool>' }),
  },
  {
    name: 'runs a script without a shebang through /bin/sh',
    argv: () => ['bin/plain', 'one two', ''],
    expected: () => ({ stdout: '<bin/plain><one two><>' }),
  },
  {
    name: 'runs a script without a shebang found through PATH',
    request: () => ({ env: { PATH: 'bin' } }),
    argv: () => ['plain', 'x'],
    expected: ({ directory }) => ({ stdout: `<${directory}/bin/plain><x>` }),
  },
  { name: 'reports a missing interpreter', argv: () => ['bin/orphan'], expected: () => spawnFailure('bin/orphan', 'ENOENT') },
  { name: 'reports a directory', argv: () => ['./bin'], expected: () => spawnFailure('./bin', 'EACCES') },
  { name: 'reports an empty program name', argv: () => [''], expected: () => spawnFailure('', 'EACCES') },
  {
    name: 'escapes the program name in the published error',
    argv: () => ['/none/"é"\\\n'],
    expected: () => spawnFailure('/none/"é"\\\n', 'ENOENT'),
  },

  // Working directory.
  {
    name: 'reports a missing working directory',
    request: () => ({ cwd: '/none' }),
    argv: () => ['true'],
    expected: () => spawnFailure('true', 'ENOENT'),
  },
  {
    name: 'reports an empty working directory',
    request: () => ({ cwd: '' }),
    argv: () => ['true'],
    expected: () => spawnFailure('true', 'ENOENT'),
  },
  {
    name: 'reports a working directory that is a file',
    request: ({ directory }) => ({ cwd: join(directory, 'tool') }),
    argv: () => ['true'],
    expected: () => spawnFailure('true', 'ENOTDIR'),
  },

  // Rejected requests.
  rejectedCase('rejects an empty request', ''),
  rejectedCase('rejects truncated JSON', '{"cwd":"/","env":{"A":"1"'),
  rejectedCase('rejects a truncated escape', '{"cwd":"/","env":{"A":"\\u00'),
  rejectedCase('rejects trailing content', '{"cwd":"/","env":{}} {}'),
  rejectedCase('rejects a trailing comma', '{"cwd":"/","env":{"A":"1",}}'),
  rejectedCase('rejects a byte order mark', '\ufeff{"cwd":"/","env":{}}'),
  rejectedCase('rejects a raw control character', '{"cwd":"/","env":{"A":"x\ty"}}'),
  rejectedCase('rejects null', 'null'),
  rejectedCase('rejects an unknown field', '{"cwd":"/","env":{},"extra":1}'),
  rejectedCase('rejects a missing cwd', '{"env":{}}'),
  rejectedCase('rejects a missing env', '{"cwd":"/"}'),
  rejectedCase('rejects a non-string variable', '{"cwd":"/","env":{"A":1}}'),
  rejectedCase('rejects an array env', '{"cwd":"/","env":["A"]}'),
  rejectedCase('rejects an unknown control', '{"cwd":"/","env":{},"control":"ipc"}'),
  rejectedCase('rejects a null control', '{"cwd":"/","env":{},"control":null}'),
  rejectedCase('rejects a pipe descriptor above 2', '{"cwd":"/","env":{},"pipeFds":[1,7]}'),
  rejectedCase('rejects a string pipe descriptor', '{"cwd":"/","env":{},"pipeFds":["1"]}'),

  // Descriptors.
  {
    name: 'replaces a closed stdin with /dev/null',
    before: 'exec "$@" <&-',
    argv: () => ['readlink', '/proc/self/fd/0'],
    expected: () => ({ stdout: '/dev/null\n' }),
  },
  {
    name: 'closes inherited descriptors above stderr',
    before: 'exec "$@" 3</dev/null 5</dev/null 7</dev/null',
    argv: () => ['sh', '-c', 'for fd in 3 4 5 6 7; do if [ -e "/proc/$$/fd/$fd" ]; then echo "$fd"; fi; done'],
    expected: () => ({}),
  },
  {
    name: 'keeps only the control descriptor when requested',
    request: () => ({ control: 'pipe' }),
    stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'ignore', 'ignore', 'ignore', 'pipe'],
    argv: () => ['sh', '-c', 'for fd in 3 4 5 6 7; do if [ -e "/proc/$$/fd/$fd" ]; then echo "$fd"; fi; done'],
    expected: () => ({ stdout: '7\n' }),
  },
  {
    name: 'makes a child-owned stream blocking',
    request: () => ({ pipeFds: [0, 1, 2] }),
    nonblockingStdin: true,
    argv: () => ['sed', '-n', 's/^flags:.*\\(.\\)...$/\\1/p', '/proc/self/fdinfo/0'],
    expected: () => ({ stdout: '0\n' }),
  },
  {
    name: 'leaves a shared nonblocking stream nonblocking',
    nonblockingStdin: true,
    argv: () => ['sed', '-n', 's/^flags:.*\\(.\\)...$/\\1/p', '/proc/self/fdinfo/0'],
    expected: () => ({ stdout: '4\n' }),
  },

  // Outcomes.
  { name: 'passes exit 127 through as the target status', argv: () => ['sh', '-c', 'exit 127'], expected: () => ({ status: 127 }) },
  {
    name: 'passes a terminating signal through',
    argv: () => ['sh', '-c', 'echo before; kill -TERM $$'],
    expected: () => ({ status: null, signal: 'SIGTERM', stdout: 'before\n' }),
  },
]

/** Inputs the Node runner accepts and the launcher rejects. The host never produces them. */
export const launcherOnlyRejections: readonly (LaunchCase & { nodeExpected: Partial<LaunchObservation> })[] = [
  {
    name: 'an escaped NUL, which Node truncates',
    request: () => '{"cwd":"/","env":{"A":"x\\u0000y"}}',
    argv: printEnvironment,
    expected: () => REJECTED,
    nodeExpected: { stdout: 'A=x\0' },
  },
  {
    name: 'invalid UTF-8, which Node replaces with U+FFFD',
    request: () => Buffer.concat([Buffer.from('{"cwd":"/","env":{"A":"'), Buffer.from([0xff]), Buffer.from('"}}')]),
    argv: printEnvironment,
    expected: () => REJECTED,
    nodeExpected: { stdout: 'A=\ufffd\0' },
  },
  {
    name: 'a pipe descriptor that is not one decimal digit',
    request: () => '{"cwd":"/","env":{},"pipeFds":[1.0,2e0]}',
    argv: () => ['/bin/true'],
    expected: () => REJECTED,
    nodeExpected: {},
  },
  {
    name: 'an invalid value replaced by a later repeated field',
    request: () => '{"cwd":1,"cwd":"/","env":{}}',
    argv: () => ['/bin/true'],
    expected: () => REJECTED,
    nodeExpected: {},
  },
  {
    name: 'a closed control descriptor, which Node confuses with its own descriptor 7',
    request: () => ({ control: 'pipe' }),
    argv: () => ['/bin/true'],
    expected: () => spawnFailure('/bin/true', 'EBADF'),
    nodeExpected: {},
  },
]

/**
 * Read the signal state of a target started by a parent that ignored and blocked signals.
 * @param runner - runner under test.
 * @param fixture - files created by {@link createLaunchFixture}.
 * @returns the blocked and ignored signal masks of the target.
 */
export function observeSignals(runner: RunnerInvocation, fixture: LaunchFixture): { blocked: bigint; ignored: bigint } {
  const { stdout } = observeLaunch(runner, {
    name: 'signals',
    before: 'trap "" HUP PIPE USR1 XFSZ; exec "$@"',
    argv: () => ['cat', '/proc/self/status'],
    expected: () => ({}),
  }, fixture)
  const mask = (name: string): bigint => {
    const value = new RegExp(`^${name}:\\t([0-9a-f]+)$`, 'mu').exec(stdout)?.[1]
    if (value === undefined) throw new Error(`target reported no ${name}`)
    return BigInt(`0x${value}`)
  }
  return { blocked: mask('SigBlk'), ignored: mask('SigIgn') }
}

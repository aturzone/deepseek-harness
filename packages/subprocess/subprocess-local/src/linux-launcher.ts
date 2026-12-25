/**
 * Host-side lookup of the prebuilt Linux launcher. Kept out of `runner-launch.ts`, which every
 * Node runner process loads.
 */

import { subprocessExecPath } from '@deepseek-ai/node-addon-system/subprocess-exec'
import { runnerInvocationAvailable } from './runner-launch.ts'
import type { RunnerInvocation } from './runner-launch.ts'

/**
 * Resolve the prebuilt Linux launcher, which consumes the same launch request
 * as the Node runner. The result still needs a probe: a file with the wrong
 * architecture or on a `noexec` mount is found here but cannot run.
 * @param executable - launcher path; defaults to the installed platform package.
 * @returns the launcher invocation, or undefined when no executable file is installed or a
 *   single-file executable embeds this package, because its files cannot be executed directly.
 */
export function linuxRunnerInvocation(executable: string = subprocessExecPath()): RunnerInvocation | undefined {
  if ('pkg' in process) return undefined
  const invocation: RunnerInvocation = [executable]
  return runnerInvocationAvailable(invocation) ? invocation : undefined
}

/**
 * Shared no-shell `execFile` runner for host-native OS integrations.
 * @module @deepseek-ai/dsh-native-command/runner
 */

import { execFile } from 'node:child_process'

/** Testable command boundary; native implementations never invoke a shell. */
export type NativeCommandRunner = (
  command: string,
  args: readonly string[],
  signal: AbortSignal,
  window: 'hidden' | 'visible',
) => Promise<{ stdout: string; stderr: string }>

/**
 * Copy an environment without inherited Electron Node-mode selectors, matched case-insensitively.
 * Desktop runs the Host with `ELECTRON_RUN_AS_NODE=1`; inheriting it starts Electron applications in Node mode.
 * @param source - environment entries to filter.
 * @returns a copy without `ELECTRON_RUN_AS_NODE` entries or undefined values.
 */
export function withoutRunAsNode(source: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  const filtered: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(source)) {
    if (name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE' && value !== undefined) filtered[name] = value
  }
  return filtered
}

/**
 * Run a host command with utf8 stdio, abort propagation, explicit GUI visibility, and inherited
 * Electron Node-mode selectors removed so launched applications start normally.
 * @param command - executable path or PATH name.
 * @param args - argv (never a shell string).
 * @param signal - caller/connection lifetime; abort terminates the child.
 * @param window - Windows startup visibility: `hidden` for background commands,
 * `visible` for GUI launchers. Ignored on other platforms.
 * @returns captured stdout/stderr on exit 0.
 */
export const runNativeCommand: NativeCommandRunner = (command, args, signal, window) =>
  new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      { encoding: 'utf8', signal, windowsHide: window === 'hidden', env: withoutRunAsNode(process.env) },
      (error, stdout, stderr) => {
        if (error !== null) {
          const failure = Object.assign(new Error(error.message, { cause: error }), {
            code: error.code,
            stdout,
            stderr,
          })
          reject(failure)
          return
        }
        resolve({ stdout, stderr })
      },
    )
  })

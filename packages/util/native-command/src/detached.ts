/**
 * Detached Host application launches with early failure reporting.
 * @module @deepseek-ai/dsh-native-command/detached
 */
import { spawn } from 'node:child_process'
import { withoutRunAsNode } from './runner.ts'

/** Process options for one {@link launchDetached} call. */
export interface DetachedLaunchOptions {
  /** Parent environment selected and scrubbed by the caller. */
  readonly baseEnv: Readonly<Record<string, string>>
  /** Milliseconds to observe early exits before counting a running program as started. */
  readonly watchMs: number
  /** Explicit overrides applied after removing inherited `ELECTRON_RUN_AS_NODE` entries. */
  readonly env?: Readonly<Record<string, string>> | undefined
  /** Hide the program's window on Windows. GUI programs leave this unset. */
  readonly windowsHide?: boolean | undefined
}

/**
 * Start a local application that can outlive the Host. The child uses the supplied environment
 * and ignores stdio. A successful launch can leave the application running indefinitely.
 * @param command - Executable path or PATH name.
 * @param args - Arguments passed directly to the executable.
 * @param options - Scrubbed base environment, overrides, observation period and Windows visibility.
 * @returns Resolves on exit zero or when the observation period ends with the application still running.
 * @throws Rejects on a spawn error, nonzero exit or signal termination during the observation period.
 */
export function launchDetached(command: string, args: readonly string[], options: DetachedLaunchOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    const base = withoutRunAsNode(options.baseEnv)
    const child = spawn(command, [...args], {
      detached: true,
      stdio: 'ignore',
      windowsHide: options.windowsHide,
      env: { ...base, ...options.env },
    })
    let settled = false
    const settle = (outcome: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(watch)
      child.unref()
      outcome()
    }
    const watch = setTimeout(() => { settle(resolve) }, options.watchMs)
    child.on('error', (error) => { settle(() => { reject(error) }) })
    child.on('exit', (code, signalName) => {
      if (code === 0) settle(resolve)
      else {
        settle(() => {
          reject(/* plain-error: callers classify or translate launch failures. */ new Error(
            `launcher exited with code ${String(code)}, signal ${String(signalName)}`))
        })
      }
    })
  })
}

/**
 * Locate the prebuilt `subprocess-exec` Linux launch bootstrap. The launcher
 * consumes a private launch request and executes its target; the request
 * fields and failure rules are defined in `docs/subprocess-exec-contract.md`.
 *
 * No environment variable selects the binary. Tests inject the package lookup
 * by parameter.
 */
import { platformBinaryPath } from './platform-binary.ts'

/** The bootstrap's file name inside each Linux platform package's `bin/`. */
export const SUBPROCESS_EXEC_BIN = 'subprocess-exec'

/**
 * Path of the `subprocess-exec` binary for this host. Existence is not
 * checked: only Linux x64 and arm64 packages contain the file, and a caller
 * must run it once to learn whether this host can execute it.
 * @param resolvePackageJson - test hook over `require.resolve`; receives the
 *   platform package's `package.json` specifier and returns its absolute path,
 *   throwing when unresolvable.
 * @returns the absolute path. In Electron, a path inside an ASAR archive points
 *   into the adjacent `.asar.unpacked` directory; packagers must unpack the
 *   executable there.
 */
export function subprocessExecPath(resolvePackageJson?: (specifier: string) => string): string {
  return platformBinaryPath(SUBPROCESS_EXEC_BIN, resolvePackageJson)
}

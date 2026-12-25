/** Locate executables shipped by the per-platform packages. Internal to this package; not exported. */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Resolves a `package.json` specifier to its absolute path and throws when it is not installed. */
export type ResolvePackageJson = (specifier: string) => string

/**
 * Path of one executable in the platform package for this host. An
 * unresolvable package yields an absolute path inside this package's own
 * `node_modules` that never exists. Existence is not checked.
 * @param name - executable file name inside the platform package's `bin/`.
 * @param resolvePackageJson - package lookup; defaults to `require.resolve`.
 * @returns the absolute path. In Electron, a path inside an ASAR archive points
 *   into the adjacent `.asar.unpacked` directory, where packagers must unpack
 *   the executable.
 */
export function platformBinaryPath(
  name: string,
  resolvePackageJson: ResolvePackageJson = createRequire(import.meta.url).resolve,
): string {
  const platformPackage = `@deepseek-ai/node-addon-system-${process.platform}-${process.arch}`
  let executable: string
  try {
    executable = join(dirname(resolvePackageJson(`${platformPackage}/package.json`)), 'bin', name)
  } catch {
    // No platform package for this host, or it was not installed. Fall back to
    // the path pnpm's layout WOULD use: absolute, inside this package (a
    // cwd-relative path would let the working directory choose the binary),
    // and nonexistent exactly when the package is absent.
    executable = fileURLToPath(new URL(`../node_modules/${platformPackage}/bin/${name}`, import.meta.url))
  }
  return process.versions.electron === undefined ? executable : executable.replace(/\.asar(?=[\\/])/u, '.asar.unpacked')
}

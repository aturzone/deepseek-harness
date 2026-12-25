# Launch contract: subprocess-exec

`subprocess-exec` starts one Linux target for a host process. It consumes a private launch request, restores the target's working directory, environment, descriptor flags, and signal state, and replaces itself with the target through `execve(2)`. The target therefore keeps the launcher's process ID, session, process group, and controlling terminal. The host creates the request, chooses the process owner such as a systemd scope, and interprets the exit; the launcher applies no policy, retry, supervision, logging, or output handling.

`@deepseek-ai/dsh-subprocess-local` writes the requests and has a Node runner that consumes the same files. A change below must keep both consumers compatible or change the request format in both.

## Invocation

```text
DSH_SUBPROCESS_RUNNER=<absolute directory>/launch-request.json subprocess-exec -- <argv>...
```

`DSH_SUBPROCESS_RUNNER` is the request locator and the only variable the launcher reads. It must be an absolute path whose last component is `launch-request.json`. The argv after `--` reaches the target unchanged, including `argv[0]`. There are no other flags.

## Request

The request is one UTF-8 JSON object of at most these fields:

| Field | Value | Meaning |
|---|---|---|
| `cwd` | string, required | Target working directory |
| `env` | object of strings, required | The target's complete environment; nothing is inherited from the launcher's |
| `pipeFds` | array of `0`, `1`, `2` | Standard streams whose pipes the host created for this child |
| `control` | `"pipe"` | Descriptor 7 is a control pipe for the target |

The launcher opens the file without following a symbolic link, requires a regular file, and removes it before parsing. Its removal tells the host that the bootstrap ran.

A repeated field or variable takes its last value, and a repeated variable keeps its first position, as in `JSON.parse`. An unpaired `\u` surrogate becomes U+FFFD, as when Node encodes such a string. Unknown fields, missing required fields, wrong types, malformed or truncated JSON, invalid UTF-8, and an escaped NUL are rejected.

## Target state

| State | Result |
|---|---|
| Descriptors 0 to 2 | Open across `execve`; a closed one is replaced by `/dev/null` |
| `O_NONBLOCK` | Cleared only on the streams in `pipeFds`, because the flag is shared with every holder of the same open file description |
| Descriptor 7 | Open across `execve` only with `control`; a closed descriptor 7 is then a startup error |
| Other inherited descriptors | Marked close-on-exec from 3 to 15, then up to the first closed descriptor, which is the range Node covers at startup |
| Signals 1 to 31 | Default disposition and an empty mask; real-time signals keep their inherited disposition |
| Resource limits, umask, credentials | Inherited unchanged |

## Executable search

A name containing `/` is executed as written, relative to `cwd`. Any other name is searched in the target environment's `PATH`, or `/usr/bin:/bin` when `PATH` is absent. Relative and empty entries resolve against `cwd`. `ENOENT` and `ENOTDIR` continue the search; `EACCES` also continues, and is reported if no later entry matches. Any other error ends the search. A file whose format the kernel rejects with `ENOEXEC` runs through `/bin/sh`.

## Failure

Every failure exits 127 without running the target. An invalid locator exits without another report. Every other failure is published as `startup-error.json` beside the request, created with mode 0600 and never overwriting an existing file:

```json
{"type":"error","error":{"name":"Error","message":"spawn tool ENOENT","code":"ENOENT","syscall":"spawn tool","path":"tool"}}
```

`code` uses Node's errno names. A request that cannot be opened, read, or removed reports the failed operation and the request path. An invalid request reports one fixed message without `code`. If the error file cannot be created, only the exit status remains; if it cannot be completed, the partial file stays so that the host does not mistake 127 for the target's own status.

The request holds the target's whole environment. The launcher writes nothing to the standard streams and never copies request content into an error.

## Differences from the Node runner

The host sends none of the inputs in the first five rows.

| Input | `subprocess-exec` | Node runner |
|---|---|---|
| Escaped NUL in a string | Rejected | Value truncated at the NUL |
| Invalid UTF-8 | Rejected | Replaced by U+FFFD |
| `pipeFds` number such as `1.0`, or an invalid value replaced by a repeated field | Rejected | Accepted |
| `control` with descriptor 7 closed | `EBADF` startup error | Starts, because Node itself uses descriptor 7 |
| Request path is a symbolic link | `ELOOP` startup error | Followed |
| SIGPIPE and SIGXFSZ | Default | Remain ignored, as Node sets them for itself |
| Soft `RLIMIT_NOFILE` | Inherited | Raised to the hard limit at Node startup |

A Node host has already raised its own soft `RLIMIT_NOFILE`, so targets it starts receive the same limit either way.

## Tests

[`test/subprocess-exec.test.js`](../test/subprocess-exec.test.js) runs the built binary. `packages/subprocess/subprocess-local/tests/linux-launcher.spec.ts` runs one table of launch cases against this launcher and the Node runner.

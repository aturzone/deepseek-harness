# Agent Note: Native Linux launch bootstrap

Status: implemented

English | [中文](2026-12-25-native-linux-launch-bootstrap.zh.md)

## Problem

Every Linux command and terminal that runs in a user-systemd scope first starts a Node process. That process reads a private launch request, restores the working directory, environment, and descriptor flags, and calls `execve`. It exists because `systemd-run` cannot carry the target environment without exposing it in process arguments and cannot report a pre-exec failure separately from the target's own exit status. Starting Node for these few system calls dominates the cost of a short command, and Node leaves traces of its own startup in the target, such as ignored SIGPIPE.

## Decision

`@deepseek-ai/node-addon-system` ships `subprocess-exec`, a static musl executable that consumes the same launch request and publishes the same startup error. Its [launch contract](../../../../native/system/docs/subprocess-exec-contract.md) defines the request, target state, and failures. It contains no policy, retry, supervision, logging, or output handling, and it rejects any request it does not fully understand without starting the target.

`dsh-subprocess-local` prefers the launcher and keeps the Node runner:

- **The probe decides, before any launch.** The transient-scope probe runs its query through the launcher. Success selects the launcher; failure probes again with the Node runner. Only execution detects another architecture or a `noexec` mount.
- **The verdict carries the bootstrap.** The selected runner has the same lifetime as the scope verdict. A failed launch is reported and never repeated through the other bootstrap, because the target may have started.
- **A probe that reaches its deadline ends the attempt.** A hung user manager would hold a second probe for the same time.
- **Single-file executables use the Node runner.** A launcher inside one cannot be executed directly.

The request format has one definition in `runner-protocol.ts` and two consumers. One table of launch cases runs against both; the differences the launcher keeps are listed in its contract.

## Measurements

One x64 host, Linux 6.12, systemd 257, Node 24.22.3, 60 interleaved launches of `/bin/true` per variant with the built runner and the shipped executable:

| Launch | No runner, median | Launcher, median | Node runner, median | Paired saving, median (10th percentile) |
|---|---|---|---|---|
| Direct | 1.4 ms | 1.6 ms | 61.2 ms | 59.8 ms (55.6 ms) |
| In a user-systemd scope | 39.5 ms | 12.0 ms | 73.1 ms | 58.5 ms (18.7 ms) |

Scope creation is bimodal on this host, near 9 ms or 50 ms whichever variant runs, so the scope medians do not rank the launcher against no runner. The direct row isolates the bootstrap. These figures do not cover arm64, a second host, or the CI image.

## Alternatives considered

**Keep only the Node runner.** It needs no new binary, but its cost is Node's own startup, which a smaller script or a compile cache does not remove.

**Pass the environment through `systemd-run --setenv` and drop the bootstrap.** Process arguments are readable by other processes of the same user and, on common configurations, by other users. A failed `chdir` or `execve` would also be indistinguishable from the target's exit status.

**Extend `landlock-run`.** It applies confinement policy and reports on stderr. The bootstrap applies none and must leave stderr to the target. Combining them would put request parsing inside the confinement executable.

**Repeat a failed launch through the Node runner.** The provider cannot always tell whether the target started, so a repeat could run a command twice.

**Add a `node`/`native` setting or an environment variable.** The probe already selects a working bootstrap, and `native/system` forbids choosing binaries through the environment. A setting would be this package's first configuration field and needs a use the probe does not cover.

## Consequences

- Short commands and terminal starts on supported Linux hosts lose the Node startup cost.
- Targets of the launcher receive default SIGPIPE and SIGXFSZ dispositions, so a pipeline writer such as `yes | head` ends by signal. Targets of the Node runner keep the ignored dispositions.
- Two implementations read one request format. A change to the format must update both and the shared cases.
- The environment passes through a parser written in C. The launcher runs with the user's own privileges on a file the host just wrote, accepts only valid UTF-8 JSON with known fields, and never copies request content into an error.
- A host where the launcher fails pays for one extra probe scope in each verdict.
- `dsh-subprocess-local` imports `@deepseek-ai/node-addon-system/subprocess-exec`. Native packages publish separately, so a native version that has this export must be published, and the dependency range must exclude earlier versions, before a Harness release that contains this import.
- Rolling back means removing the launcher from the probe; the Node runner, request format, and scope ownership do not depend on it.

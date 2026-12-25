# Agent Note: 原生 Linux 启动 bootstrap

Status: implemented

[English](2026-12-25-native-linux-launch-bootstrap.md) | 中文

## Problem

每个在 user-systemd scope 中运行的 Linux 命令与终端都会先启动一个 Node 进程。该进程读取私有启动请求，恢复工作目录、环境与描述符标志，再调用 `execve`。它之所以存在，是因为 `systemd-run` 无法在不把目标环境暴露于进程参数的情况下传递该环境，也无法把 exec 之前的失败与目标自身的退出状态区分开。为这几个系统调用启动 Node 占据了短命令的大部分成本，而且 Node 启动时的状态会留在目标中，例如被忽略的 SIGPIPE。

## Decision

`@deepseek-ai/node-addon-system` 提供 `subprocess-exec`。这个静态 musl 可执行文件消费同一种启动请求，并发布同一种启动错误。其[启动约定](../../../../native/system/docs/subprocess-exec-contract.md)定义请求、目标状态与失败行为。它不包含策略、重试、监管、日志或输出处理；对任何不能完全理解的请求，它都会拒绝，且不启动目标。

`dsh-subprocess-local` 优先使用该启动器，并保留 Node runner：

- **由探测在任何启动之前决定。** 临时 scope 探测通过启动器运行其查询。成功则选择启动器；失败则用 Node runner 再探测一次。只有实际执行才能发现架构不符或 `noexec` 挂载。
- **探测结论携带所选的 bootstrap。** 所选 runner 与 scope 结论的有效期相同。启动失败会被报告，绝不会改用另一个 bootstrap 重放，因为目标可能已经启动。
- **探测超时即结束本次尝试。** 卡死的 user manager 会让第二次探测等待同样长的时间。
- **单文件可执行程序使用 Node runner。** 其中内嵌的启动器无法直接执行。

请求格式只在 `runner-protocol.ts` 中定义一次，有两个消费方。同一张启动用例表对两者运行；启动器保留的差异列在其约定中。

## Measurements

一台 x64 宿主，Linux 6.12、systemd 257、Node 24.22.3；每种方式交错启动 `/bin/true` 60 次，使用构建后的 runner 与随包分发的可执行文件：

| 启动方式 | 无 runner，中位数 | 启动器，中位数 | Node runner，中位数 | 配对节省，中位数（第 10 百分位） |
|---|---|---|---|---|
| 直接启动 | 1.4 ms | 1.6 ms | 61.2 ms | 59.8 ms（55.6 ms） |
| 在 user-systemd scope 中 | 39.5 ms | 12.0 ms | 73.1 ms | 58.5 ms（18.7 ms） |

在这台宿主上，无论使用哪种方式，scope 创建耗时都呈双峰分布，约为 9 ms 或 50 ms，因此 scope 一行的中位数不能用来比较启动器与无 runner。直接启动一行单独反映 bootstrap 的成本。这些数据不涵盖 arm64、第二台宿主或 CI 镜像。

## Alternatives considered

**只保留 Node runner。** 这不需要新的二进制，但其成本来自 Node 自身的启动，更小的脚本或编译缓存无法消除。

**通过 `systemd-run --setenv` 传递环境并去掉 bootstrap。** 同一用户的其他进程可以读取进程参数，在常见配置下其他用户也可以读取。`chdir` 或 `execve` 失败也将无法与目标的退出状态区分。

**扩展 `landlock-run`。** 它施加限制策略，并通过 stderr 报告。bootstrap 不施加策略，且必须把 stderr 留给目标。合并两者会把请求解析放进限制用的可执行文件。

**启动失败后改用 Node runner 重放。** 提供方并不总能判断目标是否已经启动，因此重放可能让命令运行两次。

**增加 `node`/`native` 设置或环境变量。** 探测已经会选出可用的 bootstrap，而 `native/system` 禁止通过环境选择二进制。这样的设置将是该包的第一个配置字段，需要有探测无法覆盖的用途。

## Consequences

- 在受支持的 Linux 宿主上，短命令与终端启动不再承担 Node 的启动成本。
- 由启动器启动的目标获得默认的 SIGPIPE 与 SIGXFSZ 处置，因此 `yes | head` 这类管道的写入方会因信号结束。由 Node runner 启动的目标仍保持忽略状态。
- 两个实现读取同一种请求格式。修改格式时必须同时更新两者与共享用例。
- 环境会经过一个用 C 编写的解析器。启动器以用户自身的权限运行，读取宿主刚刚写入的文件，只接受字段已知的有效 UTF-8 JSON，且绝不会把请求内容复制到错误中。
- 启动器无法运行的宿主，每次得出结论时会多付出一次 scope 探测。
- `dsh-subprocess-local` 导入 `@deepseek-ai/node-addon-system/subprocess-exec`。原生包单独发布，因此在包含该导入的 Harness 发布之前，必须先发布含有该导出的原生版本，并让依赖范围排除更早的版本。
- 回滚只需从探测中移除启动器；Node runner、请求格式与 scope 归属都不依赖它。

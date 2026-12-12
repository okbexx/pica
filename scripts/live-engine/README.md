# 引擎验收命令

在根目录使用 Node 24。`pnpm test` 核对引擎清单和产品库。`pnpm test:e2e` 单独验证离线引擎、生产注册表、ACP 发行入口、Electron 与系统钥匙串，无需登录模型账号。只验证钥匙串时用 `pnpm test:keychain`，需要可用的系统登录会话。它只加载凭据层，创建随机临时身份，由另一个进程解密并验证认证失败行为，最后删除该条目。

```sh
pnpm build
node scripts/live-engine/run.mjs acp-negative
node scripts/live-engine/run.mjs recovery delegate interrupt rollback acp
```

最后一行会使用本机已登录的 Provider 并消耗额度。可按需指定其中一项，多个项目串行运行。`recovery` 验证重启和回执去重，`delegate` 验证跨模型派单及服务端自动唤醒，`interrupt` 验证打断后的下一轮对话，`rollback` 验证独立工作树恢复与共享工作区拒绝，`acp` 验证真实 ACP 客户端调用本次线程的工具。详细通过条件见 [验收说明](../../docs/ENGINE-ACCEPTANCE.md)。

- `PICA_CODEX_MODEL`、`PICA_CLAUDE_MODEL`、`PICA_ACP_MODEL` 可覆盖实例默认模型。`PICA_LIVE_TIMEOUT` 为单项秒数，默认 240。
- `PICA_ACP_COMMAND` 指定登录有效的本机 ACP 可执行文件，`PICA_ACP_ARGS` 为 JSON 字符串数组。参数中不要放凭据。未指定时按脚本内的顺序查找可用客户端。
- `delegate` 在唯一一次外部消息前订阅父线程。子任务完成后先产生结果传递和新回合，再收到带 `delegatedCompletion` 的服务端消息。验收按消息与运行的双向标识核对，保留原生回合、工具调用、共享文件和父子回复的交叉检查。历史窗口可能裁掉隐藏通知，因此通知归属以订阅事件为准。

每项在临时主目录和临时 Git 仓库运行，端口随机分配。宿主用 `fork` 接收仅通过 IPC 传送的就绪令牌。默认生产启动从系统钥匙串读取独立目录密钥。离线 CI 与实机临时实例使用 `--key-stdin`，宿主通过子进程的标准输入写入恰好 32 字节随机二进制密钥并关闭管道，重启时使用同一个内存值。密钥不经过命令行、环境变量、日志或 Provider。常驻无头宿主选择这种方式时应自行使用安全存储保管密钥，丢失后无法重新解密既有凭据。

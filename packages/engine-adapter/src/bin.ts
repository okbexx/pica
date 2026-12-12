import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { randomBytes } from "node:crypto";

import { readHostKey } from "./host-key.ts";

const command = process.argv[2];
const relayUrl = process.env.PICA_RELAY_URL ?? "";
delete process.env.PICA_RELAY_URL;
if (command === "acp-mcp-bridge" || command === "acp-mcp-call") {
  const { runAcpMcpCliFastPath } = await import("t3/mcp/AcpMcpStdioBridge.ts");
  await runAcpMcpCliFastPath(command, process.argv.slice(3));
} else {
  const { values } = parseArgs({ options: {
    "data-dir": { type: "string", default: join(homedir(), ".pica") },
    "key-stdin": { type: "boolean" },
    port: { type: "string", default: "0" },
  } });
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port > 65535) {
    throw new Error("端口必须为 0 至 65535 之间的整数。");
  }
  const directory = values["data-dir"];
  const token = process.send ? randomBytes(32).toString("base64url") : process.env.PICA_DAEMON_TOKEN;
  delete process.env.PICA_DAEMON_TOKEN;
  if (!token || !/^[A-Za-z0-9_-]{43,}$/.test(token)) {
    throw new Error("请使用 IPC 拉起服务，或通过 PICA_DAEMON_TOKEN 传入 32 字节以上的随机 base64url 令牌。");
  }
  // 不向新实例和下游驱动传递父进程中的 T3 地址、会话、主目录或遥测设置。
  for (const name of Object.keys(process.env)) {
    if (/^T3(?:CODE)?_/i.test(name)) delete process.env[name];
  }
  const { run } = await import("./daemon.ts");
  const key = values["key-stdin"] ? await readHostKey() : undefined;
  await run({ directory, port, token, key, relayUrl });
}

import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

declare const PICA_BUILD_RELAY_URL: string;

// 独立宿主可持有本次连接令牌。临时启动时令牌只在进程内生存。
process.env.PICA_DAEMON_TOKEN ??= randomBytes(32).toString('base64url');
process.env.PICA_RELAY_URL = PICA_BUILD_RELAY_URL;
// 引擎派生的 ACP 子命令必须回到原始 bin 入口。
const bin = import.meta.resolve('@pica/engine-adapter/bin');
process.argv[1] = fileURLToPath(bin);
await import(bin);

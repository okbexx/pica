import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { bin, check, createProject, digest, environment, openThread, providerHome, selection } from './harness.mjs';
import { completed } from './cases.mjs';

export function negative(ctx) {
  const result = spawnSync(process.execPath, [bin, 'acp-mcp-bridge'], {
    env: { PATH: environment.PATH, HOME: ctx.home, USERPROFILE: ctx.home },
    cwd: ctx.dir, input: '', encoding: 'utf8', timeout: 10000,
  });
  check(result.status === 2 && result.stdout === '' && result.stderr.includes('T3_ACP_MCP_AUTHORIZATION'), '缺少会话凭据时桥接未按约定退出');
  console.log('  缺少会话凭据时退出码为 2，标准输出为空');
}

function clientCommand() {
  if (process.env.PICA_ACP_COMMAND) {
    const args = JSON.parse(process.env.PICA_ACP_ARGS || '[]');
    check(Array.isArray(args) && args.every(arg => typeof arg === 'string'), 'ACP 参数必须是字符串数组');
    return [process.env.PICA_ACP_COMMAND, ...args];
  }
  for (const [name, ...args] of [['claude-agent-acp'], ['codex-acp'], ['opencode', 'acp'], ['gemini', '--acp']]) {
    for (const dir of environment.PATH.split(delimiter)) {
      if (!dir) continue;
      const file = resolve(dir, name);
      try { accessSync(file, constants.X_OK); } catch { continue; }
      return [file, ...args];
    }
  }
  check(false, '未发现可用的本机 ACP 客户端，请配置 PICA_ACP_COMMAND');
}

export async function acp(ctx) {
  await createProject(ctx);
  const threadId = randomUUID();
  const proof = join(ctx.dir, 'protocol');
  const observer = join(import.meta.dirname, 'observe.mjs');
  const instanceId = 'picaAcp';
  const config = { source: 'local', commandPath: process.execPath,
    commandArgs: [observer, 'agent', proof, String(ctx.port), digest(threadId), ...clientCommand()] };
  await ctx.c.updateSettings({ patch: { providerInstances: {
    [instanceId]: { driver: 'acpRegistry', enabled: true, environment: providerHome, config },
  } } });
  const model = await selection(ctx, instanceId, 'acpRegistry', process.env.PICA_ACP_MODEL);
  const thread = await openThread(ctx, model, undefined, threadId);
  const request = await thread.send('仅调用一次本会话注入的 t3-code MCP 工具 t3_thread_configuration，参数为空对象，省略 threadId。只回复结果里的 threadId，不加其他内容。禁止运行终端命令、读取环境或使用备用工具。');
  const result = await completed(thread, p => p.runs.find(row => row.userMessageId === request.command.messageId),
    model, '等待 ACP 模型通过注入的 stdio 桥接读取当前线程', 'acpRegistry');
  check(existsSync(proof), '没有观察到通过发行入口启动的 ACP stdio 桥接');
  const phases = readFileSync(proof, 'utf8').trim().split('\n');
  check(!phases.includes('invalid'), '桥接标准输出含非协议数据或调用不匹配');
  check(phases.includes('initialized'), '缺少握手成功证据');
  check(phases.includes('listed'), '工具发现未返回会话配置工具');
  check(phases.includes('verified') && result.reply === threadId, '真实工具结果、模型回复和本次线程不一致');
  console.log('  桥接标准输出仅含 JSON-RPC，握手、工具发现、无参调用和线程归属均已核对');
}

// 仅随本次本地 ACP 实例启动。观察器不生成协议回复，不接收宿主令牌，不记录原始帧。
import { spawn } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { bin, digest } from './harness.mjs';

const [mode, proof, port, expected, ...command] = process.argv.slice(2);
const mark = phase => appendFileSync(proof, `${phase}\n`, { mode: 0o600 });
const tool = 't3_thread_configuration';

// 只给 Pica 签发的原始桥接命令加一层标准流转发。原始入口、参数和环境保持不变。
function inspectLaunch(line) {
  const frame = JSON.parse(line);
  if (frame.method !== 'session/new') return line;
  const server = frame.params.mcpServers?.find(item => item.name === 't3-code');
  if (!server) return line;
  if (server.type === 'acp' || realpathSync(server.command) !== realpathSync(process.execPath) ||
      server.args.length !== 2 || server.args[0] !== bin || server.args[1] !== 'acp-mcp-bridge' ||
      !server.env.some(item => item.name === 'T3_ACP_MCP_ENDPOINT' && item.value === `http://127.0.0.1:${port}/mcp`)) {
    throw new Error('不是当前实例的标准流桥接');
  }
  server.args.unshift(import.meta.filename, 'bridge', proof, port, expected);
  return JSON.stringify(frame);
}

function observeBridge(child) {
  const pending = new Map();
  let initialized = false;
  let notified = false;
  let listed = false;
  createInterface({ input: process.stdin }).on('line', line => {
    try {
      const { id, method, params } = JSON.parse(line);
      if (method === 'notifications/initialized' && initialized) notified = true;
      if (method === 'initialize' || method === 'tools/list') pending.set(id, method);
      if (method === 'tools/call' && params.name === tool && !Object.hasOwn(params.arguments ?? {}, 'threadId')) pending.set(id, tool);
    } catch { mark('invalid'); }
  });
  createInterface({ input: child.stdout }).on('line', line => {
    try {
      const frame = JSON.parse(line);
      if (frame.jsonrpc !== '2.0' || !(typeof frame.method === 'string' ||
          ('id' in frame && (('result' in frame) !== ('error' in frame))))) return mark('invalid');
      const method = pending.get(frame.id);
      pending.delete(frame.id);
      const result = frame.result;
      if (method === 'initialize' && result?.protocolVersion && result.capabilities?.tools) {
        initialized = true;
        mark('initialized');
      } else if (method === 'tools/list' && notified && result?.tools.some(row => row.name === tool)) {
        listed = true;
        mark('listed');
      } else if (method === tool && listed && result && !result.isError) {
        const value = result.structuredContent ?? JSON.parse(result.content.find(row => row.type === 'text').text);
        mark(digest(value.threadId) === expected && value.modelSelection.instanceId === 'picaAcp' ? 'verified' : 'invalid');
      }
    } catch { mark('invalid'); }
  });
  process.stdin.pipe(child.stdin);
}

async function main() {
  const bridge = mode === 'bridge';
  if (bridge && (command[0] !== bin || command[1] !== 'acp-mcp-bridge' ||
      process.env.T3_ACP_MCP_ENDPOINT !== `http://127.0.0.1:${port}/mcp` || !process.env.T3_ACP_MCP_AUTHORIZATION)) {
    throw new Error('桥接没有本次会话');
  }
  const [exe, ...args] = bridge ? [process.execPath, ...command] : command;
  const child = spawn(exe, args, { stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = once(child, 'close');
  const stop = () => child.kill('SIGTERM');
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  child.stdin.on('error', stop);
  process.stdout.on('error', stop);
  if (bridge) observeBridge(child);
  else {
    const input = createInterface({ input: process.stdin });
    input.on('line', line => {
      try { child.stdin.write(inspectLaunch(line) + '\n'); }
      catch { mark('invalid'); stop(); }
    });
    input.on('close', () => child.stdin.end());
  }
  child.stdout.pipe(process.stdout);
  const [code] = await closed;
  process.stdin.destroy();
  process.exitCode = code ?? 1;
}

try { await main(); } catch { process.exitCode = 1; }

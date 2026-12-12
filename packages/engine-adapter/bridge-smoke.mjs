import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { ProviderInstanceId, ThreadId } from '@t3tools/contracts';
import * as Effect from 'effect/Effect';
import { issueActiveMcpCredential } from 't3/mcp/McpSessionRegistry.ts';
import { run } from './src/daemon.ts';

// 只在隔离宿主进程中为已落库线程签发凭据，发行入口不提供任何测试签发接口。
const [, , bin, directory, threadId] = process.argv;
const state = join(directory, 'server-runtime.json');
const key = readFileSync(0);
const token = randomBytes(32).toString('base64url');
const server = run({ directory, port: 0, token, key });
try {
  while (!existsSync(state)) await Promise.race([server.then(() => assert.fail('宿主提前退出')), wait(50)]);
  const { port } = JSON.parse(readFileSync(state, 'utf8'));
  const credential = await Effect.runPromise(issueActiveMcpCredential({
    threadId: ThreadId.make(threadId), providerInstanceId: ProviderInstanceId.make('codex'),
    browserToolsAvailable: false,
  }));
  assert(credential);
  const { endpoint, authorizationHeader, environmentId } = credential.config;
  assert.equal(endpoint, `http://127.0.0.1:${port}/mcp`);
  assert.equal(environmentId, readFileSync(join(directory, 'environment-id'), 'utf8').trim());
  const denied = await fetch(endpoint, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  assert.equal(denied.status, 401, '宿主令牌不得充当 Provider 凭据');
  await denied.body?.cancel();
  const child = spawn(process.execPath, [bin, 'acp-mcp-bridge'], {
    env: { ...process.env, T3_ACP_MCP_ENDPOINT: endpoint, T3_ACP_MCP_AUTHORIZATION: authorizationHeader },
    timeout: 15000,
  });
  const closed = once(child, 'close');
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = (method, params, id) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  async function request(method, params, id) {
    send(method, params, id);
    const { value, done } = await lines.next();
    assert(!done, `缺少 ${method} 回复`);
    const response = JSON.parse(value);
    assert(response.jsonrpc === '2.0' && response.id === id && response.result && !response.error && !response.result.isError, `${method} 返回错误`);
    return response.result;
  }
  async function call(name, id) {
    const result = await request('tools/call', { name, arguments: {} }, id);
    return result.structuredContent ?? JSON.parse(result.content.find(row => row.type === 'text').text);
  }
  try {
    const hello = await request('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pica-smoke', version: '1' },
    }, 1);
    assert(hello.protocolVersion === '2025-06-18' && hello.capabilities.tools);
    send('notifications/initialized', {});
    const { tools } = await request('tools/list', {}, 2);
    for (const name of ['delegate_task', 't3_environment_read', 't3_thread_configuration']) {
      assert(tools.some(tool => tool.name === name), `未发现 ${name}`);
    }
    assert(!tools.some(tool => tool.name.startsWith('device_')));
    assert.equal((await call('t3_environment_read', 3)).environmentId, environmentId);
    const config = await call('t3_thread_configuration', 4);
    assert(config.threadId === threadId && config.modelSelection.instanceId === 'codex');
    child.stdin.end();
    assert((await lines.next()).done, '桥接输出多余的标准流内容');
    assert.equal((await closed)[0], 0);
  } finally {
    if (child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
    await closed;
  }
} finally {
  process.emit('SIGTERM', 'SIGTERM');
  await server;
}

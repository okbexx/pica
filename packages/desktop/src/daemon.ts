import { connectProduct, type ProductClient } from '../../engine-adapter/src/product-client.ts';
import { daemonLog } from './daemon-log.ts';
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { connect, type EngineClient } from '@pica/engine-adapter/client';
import type { ConnectionState } from './contract.ts';

declare const PICA_BUILD_RELAY_URL: string;
delete process.env.PICA_RELAY_URL;

interface Ready { type: 'ready'; port: number; token: string }

// 只有此对象持有本次启动的地址和凭据。重建连接时只恢复读流，绝不重复调用用户操作。
export class DesktopDaemon {
  #child?: ChildProcess;
  #client: EngineClient | undefined;
  #product: ProductClient | undefined;
  #abort = new AbortController();
  #serving?: Promise<void>;
  #state: ConnectionState = 'starting';
  #listeners = new Set<(state: ConnectionState) => void>();
  #port: number | null = null;
  constructor(readonly directory: string, private key?: Buffer | Promise<Buffer>) {}

  get state() { return this.#state; }
  get port() { return this.#state === 'online' ? this.#port : null; }
  get client() {
    if (!this.#client) throw new Error('本机服务正在连接。');
    return this.#client;
  }
  get product() {
    if (!this.#product) throw new Error('本机服务正在连接。');
    return this.#product;
  }
  observe(listener: (state: ConnectionState) => void) {
    this.#listeners.add(listener);
    listener(this.state);
    return () => this.#listeners.delete(listener);
  }
  #publish(state: ConnectionState) {
    if (this.#state === state) return;
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }
  start() {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.#serving = this.#run(resolve).catch(reject).finally(() => this.#publish('stopped'));
    return promise;
  }
  async #run(started: () => void) {
    const { signal } = this.#abort;
    const key = await this.key;
    const args = ['--data-dir', this.directory, '--port', '0'];
    if (key) args.push('--key-stdin');
    const env: NodeJS.ProcessEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
    for (const name of Object.keys(env)) {
      if (/^(?:T3(?:CODE)?_|PICA_|NODE_OPTIONS$)/i.test(name)) delete env[name];
    }
    if (PICA_BUILD_RELAY_URL) env.PICA_RELAY_URL = PICA_BUILD_RELAY_URL;
    const log = daemonLog(this.directory);
    let online = false;
    let backoff = 250;
    while (!signal.aborted) {
      const child = this.#child = fork(fileURLToPath(import.meta.resolve('@pica/engine-adapter/bin')), args, {
        execPath: process.execPath, execArgv: [], env, stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      });
      log.write('daemon starting');
      log.capture(child.stdout!, 'stdout');
      log.capture(child.stderr!, 'stderr');
      child.once('exit', (code, signal) => log.write(`daemon exit ${signal ?? code}`));
      const exited = once(child, 'exit');
      const ready = once(child, 'message', { signal });
      const timeout = setTimeout(() => {
        log.write('daemon startup timeout');
        child.kill('SIGKILL');
      }, 30_000);
      child.stdin!.on('error', () => {}).end(key);
      try {
        const hello: Ready | undefined = await Promise.race([ready.then(([message]) => message), exited.then(() => undefined)]);
        clearTimeout(timeout);
        if (hello?.type !== 'ready') throw new Error('本机服务未启动，请检查数据目录占用和系统钥匙串。');
        while (child.connected && !signal.aborted) {
          try {
            const client = this.#client = await connect(hello);
            if (signal.aborted || !child.connected) break;
            this.#product = connectProduct(hello);
            this.#port = hello.port;
            log.write('daemon online');
            online = true;
            backoff = 250;
            this.#publish('online');
            started();
            await Promise.race([client.closed, exited]);
          } catch (error) {
            if (!online) throw error;
          } finally {
            await this.#disconnect();
          }
          if (child.connected && !signal.aborted) await delay(300, undefined, { signal });
        }
      } catch (error) {
        if (!online || signal.aborted) throw error;
      } finally {
        clearTimeout(timeout);
        if (!signal.aborted && !child.killed && child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
        const force = setTimeout(() => child.kill('SIGKILL'), 5000);
        try { await exited; } finally { clearTimeout(force); }
      }
      if (signal.aborted) break;
      this.#publish('reconnecting');
      await delay(backoff, undefined, { signal });
      backoff = Math.min(backoff * 2, 5000);
    }
  }
  async #disconnect() {
    const client = this.#client;
    this.#client = undefined;
    this.#product = undefined;
    if (!this.#abort.signal.aborted) this.#publish('reconnecting');
    await client?.close();
  }
  async stop() {
    this.#abort.abort();
    const child = this.#child;
    child?.kill('SIGTERM');
    const force = setTimeout(() => child?.kill('SIGKILL'), 5000);
    try { await this.#serving; } finally { clearTimeout(force); }
    (await this.key)?.fill(0);
  }
}

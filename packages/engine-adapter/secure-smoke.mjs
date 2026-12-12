import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import { ServerSecretStore } from 't3/auth/ServerSecretStore.ts';
import { ServerConfig } from 't3/config.ts';
import { layer, layerWithKey } from './src/secure-store.ts';

// 每次调用重新构造存储，确保读者没有复用内存中上一次写入的值或密钥。
export function open(secretsDir, key, use) {
  return Effect.runPromise(ServerSecretStore.pipe(
    Effect.flatMap(use),
    Effect.provide(key ? layerWithKey(key) : layer),
    Effect.provideService(ServerConfig, { secretsDir }),
    Effect.provide(NodeServices.layer),
  ));
}

export async function verifyCredentials(secretsDir, key, value) {
  const settings = readdirSync(secretsDir).find(name => name.startsWith('provider-env-') && name.endsWith('.bin'));
  assert(settings, '设置没有使用凭据存储');
  const secret = await open(secretsDir, key, store => store.get(settings.slice(0, -4)));
  assert(Option.isSome(secret) && Buffer.from(secret.value).equals(value), '未解密出原始设置');
  const name = 'concurrent';
  const read = () => open(secretsDir, key, store => store.getOrCreateRandom(name, 64));
  const results = await Promise.all(Array.from({ length: 6 }, read));
  assert(results.every(bytes => bytes.length === 64 && Buffer.from(bytes).equals(results[0])), '并发创建返回不同的秘密');
  const path = join(secretsDir, `${name}.bin`);
  const sealed = readFileSync(path);
  assert(sealed.length === 64 + 12 + 16 && !sealed.includes(results[0]));
  const corrupt = Buffer.from(sealed);
  corrupt[corrupt.length - 1] ^= 1;
  writeFileSync(path, corrupt);
  await assert.rejects(read, { _tag: 'SecretStoreDecodeError' });
  assert(readFileSync(path).equals(corrupt), '认证失败后意外覆盖密文');
  writeFileSync(path, sealed);
  await assert.rejects(open(secretsDir, randomBytes(32), store => store.get(name)), { _tag: 'SecretStoreSecureError' });
  assert(Buffer.from(await read()).equals(results[0]));
  await open(secretsDir, key, store => store.remove(name));
}

// CI 也能验证首次并发初始化的发布语义，主密钥只通过函数参数注入。
export async function verifyInitialization(directory) {
  const key = randomBytes(32);
  const values = await Promise.all(Array.from({ length: 6 }, () =>
    open(directory, key, store => store.getOrCreateRandom('first', 32))));
  assert(values.every(bytes => Buffer.from(bytes).equals(values[0])));
  assert.deepEqual(readdirSync(directory).sort(), ['.pica-key-id', 'first.bin']);
}

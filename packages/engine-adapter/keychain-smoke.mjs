import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AsyncEntry } from '@napi-rs/keyring';
import { open, verifyCredentials } from './secure-smoke.mjs';

// 系统钥匙串依赖真实的登录会话。只加载凭据层，绝不启动引擎或访问正式配置。
if (process.argv[2] === '--read') {
  await verifyCredentials(process.argv[3], undefined, readFileSync(0));
} else {
  const dir = mkdtempSync(join(tmpdir(), 'pica-keychain-'));
  const marker = join(dir, '.pica-key-id');
  const value = randomBytes(64);
  const name = 'provider-env-sample';
  let deleted = false;
  const entry = () => {
    const id = readFileSync(marker, 'utf8');
    assert(/^[a-f0-9]{64}$/.test(id));
    return new AsyncEntry('Pica', id);
  };
  try {
    await open(dir, undefined, store => store.set(name, value));
    const master = await entry().getSecret();
    const sealed = readFileSync(join(dir, `${name}.bin`));
    assert(master?.length === 32 && !sealed.includes(Buffer.from(master)) && !sealed.includes(value));
    const result = spawnSync(process.execPath, [import.meta.filename, '--read', dir], {
      input: value, timeout: 30000, env: { HOME: process.env.HOME, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot },
    });
    assert.equal(result.status, 0, '重启后钥匙串读取或认证校验失败');
    await entry().deleteCredential();
    deleted = !(await entry().getSecret());
    assert(deleted, '临时钥匙串条目清理失败');
    await assert.rejects(open(dir, undefined, store => store.get(name)), { _tag: 'SecretStoreSecureError' });
    assert(readFileSync(join(dir, `${name}.bin`)).equals(sealed) && !await entry().getSecret());
    console.log('真实系统钥匙串跨进程解密、并发创建、密文认证和丢失密钥拒绝通过，临时条目已清理。');
  } finally {
    try {
      if (!deleted && existsSync(marker)) await entry().deleteCredential();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

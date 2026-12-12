import { createCipheriv, createDecipheriv, createHash, createSecretKey, randomBytes, randomUUID } from "node:crypto";
import { link, readFile, readdir, realpath, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Store from "t3/auth/ServerSecretStore.ts";
import { ServerConfig } from "t3/config.ts";

const keyFile = ".pica-key-id";
const keyError = () => new Store.SecretStoreSecureError({
  resource: "Pica 凭据目录",
  cause: new Error("无法获取匹配的目录密钥，请检查系统钥匙串或宿主密钥。"),
});

async function directoryKey(directory: string, supplied?: Uint8Array) {
  const root = await realpath(directory);
  const marker = join(root, keyFile);
  const fingerprint = (key: Uint8Array) =>
    createHash("sha256").update(root).update(key).digest("hex");
  const entry = async (id: string) => {
    const { AsyncEntry } = await import("@napi-rs/keyring");
    return new AsyncEntry("Pica", id);
  };

  const files = await readdir(root);
  if (!files.includes(keyFile)) {
    if (files.some((file) => file.endsWith(".bin"))) throw keyError();
    const key = supplied ?? randomBytes(32);
    if (key.length !== 32) throw keyError();
    const id = fingerprint(key);
    const candidate = supplied ? undefined : await entry(id);
    const temp = `${marker}.${randomUUID()}.tmp`;
    // 每个创建者只写自己的钥匙串条目。硬链接一次性发布完整指纹，绝不替换胜者。
    await writeFile(temp, id, { flag: "wx", mode: 0o600 });
    try {
      await candidate?.setSecret(key);
      try {
        await link(temp, marker);
      } catch (error) {
        await candidate?.deleteCredential();
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    } finally {
      await unlink(temp);
    }
  }

  const id = await readFile(marker, "utf8");
  if (!/^[a-f0-9]{64}$/.test(id)) throw keyError();
  const stored = supplied ?? await (await entry(id)).getSecret();
  if (stored?.length !== 32) throw keyError();
  const key = Buffer.from(stored);
  if (fingerprint(key) !== id) throw keyError();
  return createSecretKey(key);
}

const make = (supplied?: Uint8Array) => Effect.gen(function* () {
  const files = yield* Store.make;
  const { secretsDir } = yield* ServerConfig;
  const key = yield* Effect.tryPromise({
    try: () => directoryKey(secretsDir, supplied),
    catch: keyError,
  });

  // 文件依次保存 12 字节随机 IV、密文和 16 字节认证标签。条目名参与认证，防止换文件。
  const seal = (name: string, value: Uint8Array) => Effect.try({
    try: () => {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(name));
      return Buffer.concat([iv, cipher.update(value), cipher.final(), cipher.getAuthTag()]);
    },
    catch: () => new Store.SecretStoreEncodeError({ resource: "Pica 凭据", cause: "加密失败" }),
  });
  const get = (name: string) => files.get(name).pipe(
    Effect.flatMap(Option.match({
      onNone: () => Effect.succeedNone,
      onSome: (bytes) => Effect.try({
        try: () => {
          const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12), { authTagLength: 16 });
          decipher.setAAD(Buffer.from(name));
          decipher.setAuthTag(bytes.subarray(-16));
          return Option.some(Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]));
        },
        catch: () => new Store.SecretStoreDecodeError({ resource: "Pica 凭据", cause: "认证失败" }),
      }),
    })),
  );
  const create = (name: string, value: Uint8Array) =>
    seal(name, value).pipe(Effect.flatMap((sealed) => files.create(name, sealed)));

  return Store.ServerSecretStore.of({
    ...files,
    get,
    create,
    set: (name, value) => seal(name, value).pipe(Effect.flatMap((sealed) => files.set(name, sealed))),
    // 上游方法闭包直接调用原始读写，这里用相同的独占创建与冲突重读语义走加密路径。
    getOrCreateRandom: (name, bytes) => Effect.gen(function* () {
      const existing = yield* get(name);
      if (Option.isSome(existing)) return existing.value;
      const value = yield* Effect.try({
        try: () => randomBytes(bytes),
        catch: (cause) => new Store.SecretStoreRandomGenerationError({ resource: "Pica 凭据", cause }),
      });
      return yield* create(name, value).pipe(
        Effect.as(value),
        Effect.catchIf(Store.isSecretAlreadyExistsError, () => get(name).pipe(
          Effect.flatMap(Option.match({
            onSome: Effect.succeed,
            onNone: () => Effect.fail(new Store.SecretStoreConcurrentReadError({ resource: "Pica 凭据" })),
          })),
        )),
      );
    }),
  });
});

export const layer = Layer.effect(Store.ServerSecretStore, make());

/** 无头宿主可直接传入独立的 32 字节密钥，密钥不进入进程环境。 */
export const layerWithKey = (key: Uint8Array) => Layer.effect(Store.ServerSecretStore, make(key));

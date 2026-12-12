// 无钥匙串的宿主使用一次性管道传入原始密钥。密钥不经过参数、环境变量或磁盘。
export async function readHostKey() {
  const key = Buffer.alloc(32);
  let offset = 0;
  for await (const chunk of process.stdin) {
    if (offset + chunk.length > key.length) throw new Error("目录密钥长度错误。");
    offset += chunk.copy(key, offset);
  }
  if (offset !== key.length) throw new Error("目录密钥长度错误。");
  return key;
}

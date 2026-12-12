import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Address, MailItem, RelayStore } from "./transport.ts";

const MiB = 1024 * 1024;
interface Row { seq: number; size: number; expiresAt: number }
interface Usage { count: number; size: number }

export function openStore(directory: string): RelayStore & { cleanup(): void; close(): void } {
  const objects = join(directory, "objects");
  mkdirSync(objects, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(directory, "relay.sqlite"));
  db.exec(`
    PRAGMA secure_delete=ON;
    PRAGMA auto_vacuum=FULL;
    CREATE TABLE IF NOT EXISTS mail (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      mailbox TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL,
      expiresAt INTEGER NOT NULL, size INTEGER NOT NULL, data BLOB,
      UNIQUE(mailbox, collection, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inbox ON mail(mailbox, collection, seq);
    CREATE INDEX IF NOT EXISTS expiry ON mail(expiresAt);
  `);
  const usage = "SELECT count(*) AS count, coalesce(sum(size), 0) AS size FROM mail";
  const total = db.prepare(usage).get() as unknown as Usage;
  const used = db.prepare(`${usage} WHERE mailbox=?`);
  const find = db.prepare("SELECT seq,size,expiresAt FROM mail WHERE mailbox=? AND collection=? AND id=?");
  const get = db.prepare("SELECT data FROM mail WHERE seq=?");
  const list = db.prepare(`SELECT seq,id,expiresAt FROM mail
    WHERE mailbox=? AND collection='messages' AND seq>? AND expiresAt>? ORDER BY seq LIMIT 64`);
  const insert = db.prepare("INSERT INTO mail(mailbox,collection,id,expiresAt,size,data) VALUES(?,?,?,?,?,?)");
  const expired = db.prepare("DELETE FROM mail WHERE expiresAt<=? RETURNING seq,size,collection");
  const remove = db.prepare("DELETE FROM mail WHERE seq=?");
  const file = (seq: number) => join(objects, `${seq}.bin`);

  function lookup(key: Address) {
    const row = find.get(key.mailbox, key.collection, key.id) as unknown as Row | undefined;
    return row && row.expiresAt > Date.now() ? row : undefined;
  }
  function release(seq: number, size: number, object: boolean) {
    total.count--;
    total.size -= size;
    if (object) rmSync(file(seq), { force: true });
  }
  function cleanup() {
    for (const row of expired.all(Date.now())) {
      release(Number(row.seq), Number(row.size), row.collection === "objects");
    }
  }
  cleanup();
  // 文件在索引提交前写入。进程意外中止可能留下无索引的对象，仅清理本服务命名的文件。
  const indexed = db.prepare("SELECT 1 FROM mail WHERE seq=? AND collection='objects'");
  for (const name of readdirSync(objects)) {
    const match = /^(\d+)\.bin$/.exec(name);
    if (match && !indexed.get(Number(match[1]))) rmSync(join(objects, name));
  }

  return {
    put(key, data, expiresAt) {
      const { collection, mailbox, id } = key;
      const old = find.get(mailbox, collection, id);
      if (old) return Number(old.expiresAt) > Date.now();
      const current = used.get(mailbox) as unknown as Usage;
      if (total.count >= 65_536 || total.size + data.length > 1024 * MiB ||
          current.count >= 1024 || current.size + data.length > 128 * MiB) return false;
      if (collection === "messages") {
        insert.run(mailbox, collection, id, expiresAt, data.length, data);
      } else {
        db.exec("BEGIN IMMEDIATE");
        let seq: number | undefined;
        try {
          seq = Number(insert.run(mailbox, collection, id, expiresAt, data.length, null).lastInsertRowid);
          writeFileSync(file(seq), data, { mode: 0o600, flush: true });
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          if (seq !== undefined) rmSync(file(seq), { force: true });
          throw error;
        }
      }
      total.count++;
      total.size += data.length;
      return true;
    },
    list(mailbox, after) {
      return list.all(mailbox, after, Date.now()) as unknown as MailItem[];
    },
    read(key) {
      const row = lookup(key);
      if (!row) return;
      const data = key.collection === "objects" ? readFileSync(file(row.seq)) : get.get(row.seq)!.data as Uint8Array<ArrayBuffer>;
      return row.expiresAt > Date.now() ? data : undefined;
    },
    remove(key) {
      const row = lookup(key);
      if (!row) return false;
      remove.run(row.seq);
      release(row.seq, row.size, key.collection === "objects");
      return true;
    },
    cleanup,
    close() { db.close(); },
  };
}

import type { DatabaseSync } from "node:sqlite";
import { atomic } from "./workspace.ts";

// 授权只含签名后的公开信息。安装私钥和收件能力由宿主凭据库独立保管。
export type Registration = {
  id: string;
  version: number;
  grant: string;
  projects: string;
  createdAt: number;
  lastSeenAt: number | null;
}
export type IncomingAction = {
  key: string;
  device: string;
  actionId: string;
  body: string;
  issuedAt: number;
  expiresAt: number;
}
export type PendingAction = IncomingAction & { status: "delivered" | "running" };
export type Result = { status: "executed" | "rejected"; reason: string; threadId: string | null };
type Receipt = Pick<IncomingAction, "key" | "device" | "actionId"> & {
  status: "delivered" | Result["status"]; reason: string | null; threadId: string | null;
};
type Outgoing = { key: string; device: string; data: Uint8Array; expiresAt: number };

export function companionStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companion_service (
      id INTEGER PRIMARY KEY CHECK(id=1), url TEXT NOT NULL, sequence INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    INSERT OR IGNORE INTO companion_service(id,url) VALUES(1,'');
    CREATE TABLE IF NOT EXISTS companion_devices (
      id TEXT PRIMARY KEY, version INTEGER UNIQUE NOT NULL, grant TEXT NOT NULL, projects TEXT NOT NULL,
      createdAt INTEGER NOT NULL, lastSeenAt INTEGER, revokedAt INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS companion_actions (
      key TEXT PRIMARY KEY, device TEXT NOT NULL REFERENCES companion_devices(id), actionId TEXT NOT NULL,
      body TEXT, issuedAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('delivered','running','executed','rejected')),
      reason TEXT, threadId TEXT, receiptDue INTEGER NOT NULL DEFAULT 1
    ) STRICT;
    CREATE INDEX IF NOT EXISTS companion_pending ON companion_actions(status,receiptDue);
    CREATE TABLE IF NOT EXISTS companion_sync (key TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS companion_outbox (
      key TEXT PRIMARY KEY, device TEXT NOT NULL REFERENCES companion_devices(id), data BLOB NOT NULL, expiresAt INTEGER NOT NULL
    ) STRICT;
  `);
  function revoke(id: string) {
    db.prepare("UPDATE companion_devices SET revokedAt=? WHERE id=? AND revokedAt IS NULL").run(Date.now(), id);
    db.prepare("DELETE FROM companion_outbox WHERE device=?").run(id);
    db.prepare(`UPDATE companion_actions SET status='rejected',body=NULL,reason='设备授权已撤销'
      WHERE device=? AND status IN ('running','delivered')`).run(id);
    db.prepare("UPDATE companion_actions SET receiptDue=0 WHERE device=?").run(id);
  }
  function queue({ key, device, data, expiresAt }: Outgoing) {
    db.prepare("INSERT INTO companion_outbox VALUES(?,?,?,?)").run(key, device, data, expiresAt);
  }
  return {
    url: () => db.prepare("SELECT url FROM companion_service").get()!.url as string,
    configure(url: string) { db.prepare("UPDATE companion_service SET url=?").run(url); },
    devices: () => db.prepare(`SELECT id,version,grant,projects,createdAt,lastSeenAt FROM companion_devices
      WHERE revokedAt IS NULL ORDER BY version DESC`).all() as Registration[],
    nextVersion: () => db.prepare("SELECT coalesce(max(version),0)+1 AS n FROM companion_devices").get()!.n as number,
    register(row: Registration, packet: Outgoing, replace?: string) {
      atomic(db, () => {
        if (replace) revoke(replace);
        db.prepare("INSERT INTO companion_devices(id,version,grant,projects,createdAt) VALUES(?,?,?,?,?)")
          .run(row.id, row.version, row.grant, row.projects, row.createdAt);
        queue(packet);
      });
    },
    revoke(id: string) { atomic(db, () => revoke(id)); },
    active: (id: string, version: number) => !!db.prepare(
      "SELECT 1 FROM companion_devices WHERE id=? AND version=? AND revokedAt IS NULL",
    ).get(id, version),
    touch(id: string, time: number) {
      db.prepare("UPDATE companion_devices SET lastSeenAt=max(coalesce(lastSeenAt,0),?) WHERE id=?").run(time, id);
    },
    nextSequence: () => db.prepare("UPDATE companion_service SET sequence=sequence+1 RETURNING sequence").get()!.sequence as number,
    seen: (key: string) => !!db.prepare("SELECT 1 FROM companion_sync WHERE key=?").get(key),
    respond(packet: Outgoing) {
      atomic(db, () => {
        db.prepare("INSERT INTO companion_sync VALUES(?,?)").run(packet.key, packet.expiresAt);
        queue(packet);
      });
    },
    receive(row: IncomingAction, refusal: string | null) {
      // 重送只安排回寄已知状态，不能覆盖原始参数、期限或执行结果。
      db.prepare(`INSERT INTO companion_actions(key,device,actionId,body,issuedAt,expiresAt,status,reason)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET receiptDue=1`)
        .run(row.key, row.device, row.actionId, refusal ? null : row.body, row.issuedAt, row.expiresAt,
          refusal ? "rejected" : "delivered", refusal);
    },
    pending: () => db.prepare(`SELECT key,device,actionId,body,issuedAt,expiresAt,status FROM companion_actions
      WHERE status='running' OR (status='delivered' AND receiptDue=0) ORDER BY rowid`).all() as PendingAction[],
    begin(key: string) {
      db.prepare("UPDATE companion_actions SET status='running' WHERE key=? AND status='delivered'").run(key);
    },
    finish(key: string, result: Result) {
      db.prepare(`UPDATE companion_actions SET status=?,reason=?,threadId=?,receiptDue=1,body=NULL
        WHERE key=? AND status IN ('delivered','running')`).run(result.status, result.reason, result.threadId, key);
    },
    receipts: () => db.prepare(`SELECT key,device,actionId,iif(status='running','delivered',status) AS status,
      reason,threadId FROM companion_actions WHERE receiptDue=1 ORDER BY rowid`).all() as Receipt[],
    sentReceipt(key: string, status: string) {
      db.prepare("UPDATE companion_actions SET receiptDue=0 WHERE key=? AND iif(status='running','delivered',status)=?").run(key, status);
    },
    outgoing() {
      db.prepare("DELETE FROM companion_sync WHERE expiresAt<=?").run(Date.now());
      db.prepare("DELETE FROM companion_outbox WHERE expiresAt<=?").run(Date.now());
      return db.prepare("SELECT * FROM companion_outbox ORDER BY rowid").all() as Outgoing[];
    },
    sent(key: string) { db.prepare("DELETE FROM companion_outbox WHERE key=?").run(key); },
  };
}

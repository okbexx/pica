import type { DatabaseSync } from "node:sqlite";

/** 只依赖上游 ApplicationStoredEvent 中用于投影的字段。 */
export type ApplicationEvent = { readonly sequence: number } & (
  | { readonly type: "project.created"; readonly payload: { projectId: string; title: string } }
  | {
      readonly type: "project.meta-updated";
      readonly payload: { projectId: string; title?: string | undefined };
    }
  | { readonly type: "project.deleted"; readonly payload: { projectId: string; deletedAt: string } }
  | { readonly event: unknown }
);

export function eventConsumer(db: DatabaseSync) {
  const cursor = db.prepare("SELECT last_event_seq FROM event_cursor WHERE id = 1");
  const advance = db.prepare("UPDATE event_cursor SET last_event_seq = ? WHERE id = 1");
  const create = db.prepare(`
    INSERT INTO projects(id, title) VALUES (?, ?)
    ON CONFLICT(id) DO UPDATE SET title = excluded.title, deletedAt = NULL
  `);
  const rename = db.prepare("UPDATE projects SET title = ? WHERE id = ?");
  const archive = db.prepare("UPDATE projects SET deletedAt = ? WHERE id = ?");

  function getLastEventSeq() {
    return Number(cursor.get()!.last_event_seq);
  }

  function project(event: ApplicationEvent) {
    // 线程事件也占用全局序号。产品库不复制消息或模型输入。
    if ("event" in event) return;
    const { projectId } = event.payload;
    switch (event.type) {
      case "project.created":
        create.run(projectId, event.payload.title);
        break;
      case "project.meta-updated":
        if (event.payload.title !== undefined && !rename.run(event.payload.title, projectId).changes) {
          throw new Error("待更新的项目不存在");
        }
        break;
      case "project.deleted":
        if (!archive.run(event.payload.deletedAt, projectId).changes) {
          throw new Error("待归档的项目不存在");
        }
        break;
      default:
        throw new Error("无法投影未知的项目事件");
    }
  }

  function consumeEvents(events: readonly ApplicationEvent[]) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const committed = getLastEventSeq();
      let last = committed;
      for (const event of events) {
        const { sequence } = event;
        if (!Number.isSafeInteger(sequence) || sequence <= 0) {
          throw new RangeError("事件序号须为正整数");
        }
        if (sequence <= committed || sequence === last) continue;
        if (sequence < last) throw new Error("请按全局序号升序提供事件");
        project(event);
        last = sequence;
      }
      if (last > committed) advance.run(last);
      db.exec("COMMIT");
      return last;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return { getLastEventSeq, consumeEvents };
}

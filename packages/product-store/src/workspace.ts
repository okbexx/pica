import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { Scenario } from "./index.ts";

export type Suggestion = {
  id: string;
  text: string;
  scope: string;
  source: string;
  seen: number;
  verdict: "accepted" | "rejected" | null;
};
export type Entry = { id: string; title: string; body: string; source: string; archived: boolean };
export type TaskDispatch = {
  taskId: string;
  taskCreatedAt: string;
  trigger: "scheduled" | "manual" | "webhook";
  startedAt: string;
  dispatchStatus: "succeeded" | "failed";
  threadId: string | null;
  runId: string | null;
};
export type Activity = {
  sequence: number;
  at: string;
  action: string;
  target: string;
  threadId: string | null;
};
export type Frame = {
  id: string;
  scenarioId: string;
  changeId: string;
  phase: "before" | "after";
  conditions: string;
  capturedAt: string;
};

export function atomic<T>(db: DatabaseSync, run: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function workspace(db: DatabaseSync, projectId: string) {
  function all<T>(sql: string, ...args: SQLInputValue[]) {
    return db.prepare(sql).all(projectId, ...args) as T[];
  }
  function run(sql: string, ...args: SQLInputValue[]) {
    return db.prepare(sql).run(projectId, ...args);
  }
  function requireChange(sql: string, ...args: SQLInputValue[]) {
    if (!run(sql, ...args).changes) throw new Error("对象不存在或已发生变化，请刷新");
  }
  return {
    transaction: <T>(write: () => T) => atomic(db, write),
    removeSection(id: string, revision: number) {
      requireChange("DELETE FROM sections WHERE projectId=? AND id=? AND revision=?", id, revision);
    },
    orderSections(ids: string[]) {
      const current = all<{ id: string }>("SELECT id FROM sections WHERE projectId=?");
      const order = new Set(ids);
      if (
        order.size !== ids.length ||
        current.length !== ids.length ||
        current.some((s) => !order.has(s.id))
      ) {
        throw new Error("章节列表已变化，请刷新");
      }
      run(
        `INSERT INTO section_order(projectId,id,position)
        SELECT ?, value, key FROM json_each(?) WHERE true
        ON CONFLICT(projectId,id) DO UPDATE SET position=excluded.position`,
        JSON.stringify(ids),
      );
    },
    dismissSection(id: string, revision: number) {
      requireChange(
        `UPDATE sections SET proposedTitle=NULL, proposedBody=NULL, revision=revision+1
        WHERE projectId=? AND id=? AND revision=? AND proposedBody IS NOT NULL`,
        id,
        revision,
      );
    },
    bindContract(threadId: string, changeId: string, version: number) {
      run(
        `INSERT INTO thread_contracts(projectId,threadId,changeId,version) VALUES(?,?,?,?)
        ON CONFLICT(projectId,threadId) DO UPDATE SET changeId=excluded.changeId,version=excluded.version`,
        threadId,
        changeId,
        version,
      );
    },
    contractFor(threadId: string) {
      return all<{ changeId: string; version: number }>(
        "SELECT changeId,version FROM thread_contracts WHERE projectId=? AND threadId=?",
        threadId,
      )[0];
    },
    registerSkill(threadId: string, messageId: string, skill: string) {
      run("INSERT INTO skill_launches VALUES(?,?,?,?)", threadId, messageId, skill);
    },
    skillFor(threadId: string, messageId: string) {
      return all<{ skill: string }>(
        "SELECT skill FROM skill_launches WHERE projectId=? AND threadId=? AND messageId=?",
        threadId,
        messageId,
      )[0]?.skill;
    },
    recordDispatch(entry: TaskDispatch) {
      run(
        `INSERT INTO task_dispatches(projectId,taskId,taskCreatedAt,trigger,startedAt,dispatchStatus,threadId,runId)
         VALUES(?,?,?,?,?,?,?,?)`,
        entry.taskId,
        entry.taskCreatedAt,
        entry.trigger,
        entry.startedAt,
        entry.dispatchStatus,
        entry.threadId,
        entry.runId,
      );
    },
    dispatches(taskId: string, createdAt: string, limit: number, before?: number) {
      return all<Omit<TaskDispatch, "taskId" | "taskCreatedAt"> & { sequence: number }>(
        `SELECT sequence,trigger,startedAt,dispatchStatus,threadId,runId FROM task_dispatches
         WHERE projectId=? AND taskId=? AND taskCreatedAt=? AND sequence<? ORDER BY sequence DESC LIMIT ?`,
        taskId,
        createdAt,
        before ?? Number.MAX_SAFE_INTEGER,
        limit,
      );
    },
    proposeLink(fromId: string, toId: string, source: string) {
      run("INSERT INTO link_drafts(projectId,fromId,toId,source) VALUES(?,?,?,?)", fromId, toId, source);
    },
    confirmLink(fromId: string, toId: string) {
      run("DELETE FROM link_drafts WHERE projectId=? AND fromId=? AND toId=?", fromId, toId);
    },
    linkDrafts: () =>
      all<{ fromId: string; toId: string; source: string }>(
        "SELECT fromId,toId,source FROM link_drafts WHERE projectId=?",
      ),
    proposeScenario(node: Scenario, source: string, initial: boolean) {
      run(
        `INSERT INTO scenario_drafts(projectId,id,body,source,initial) VALUES(?,?,?,?,?)
        ON CONFLICT(projectId,id) DO UPDATE SET body=excluded.body, source=excluded.source,
        revision=excluded.revision`,
        node.id,
        JSON.stringify(node),
        source,
        Number(initial),
      );
    },
    listScenarioDrafts() {
      return all<{ id: string; revision: number; body: string; source: string; initial: number }>(
        "SELECT id,revision,body,source,initial FROM scenario_drafts WHERE projectId=? ORDER BY rowid",
      ).map(({ body, initial, ...record }) => ({
        ...record,
        initial: Boolean(initial),
        node: JSON.parse(body) as Scenario,
      }));
    },
    clearScenarioDraft(id: string, revision: number) {
      requireChange("DELETE FROM scenario_drafts WHERE projectId=? AND id=? AND revision=?", id, revision);
    },
    disconnectScenarios(fromId: string, toId: string) {
      requireChange("DELETE FROM scenario_links WHERE projectId=? AND fromId=? AND toId=?", fromId, toId);
    },
    removeScenario(id: string) {
      run("DELETE FROM scenario_links WHERE projectId=? AND (fromId=? OR toId=?)", id, id);
      // 已存证据和改动仍需引用原节点。只移出当前画布，不重写其归属或复用标识。
      const retained = run(`INSERT INTO retired_scenarios(projectId,id)
        SELECT ?1,?2 WHERE EXISTS (SELECT 1 FROM evidence WHERE projectId=?1 AND scenarioId=?2)
          OR EXISTS (SELECT 1 FROM changes WHERE projectId=?1 AND scenarioId=?2)`, id);
      if (!retained.changes) return requireChange("DELETE FROM scenarios WHERE projectId=? AND id=?", id);
      run("DELETE FROM scenario_drafts WHERE projectId=? AND id=?", id);
      run("DELETE FROM sources WHERE projectId=? AND id=?", id);
      run("DELETE FROM product_search WHERE projectId=? AND kind='scenario' AND id=?", id);
    },
    registerSource(id: string, path: string, digest: string | null) {
      run(
        `INSERT INTO sources(projectId,id,path,digest) VALUES(?,?,?,?)
        ON CONFLICT(projectId,id) DO UPDATE SET path=excluded.path,digest=excluded.digest,stale=0`,
        id,
        path,
        digest,
      );
    },
    forgetSource(id: string) {
      run("DELETE FROM sources WHERE projectId=? AND id=?", id);
    },
    listSources(id?: string) {
      return all<{ id: string; path: string; digest: string | null; stale: number }>(
        `SELECT id,path,digest,stale FROM sources WHERE projectId=?${id === undefined ? "" : " AND id=?"}`,
        ...(id === undefined ? [] : [id]),
      ).map((s) => ({ ...s, stale: Boolean(s.stale) }));
    },
    flagSource(id: string, path: string, digest: string | null, stale: boolean) {
      return run(
        `UPDATE sources SET stale=?2 WHERE projectId=?1 AND id=?3 AND path=?4 AND digest IS ?5 AND stale<>?2`,
        Number(stale),
        id,
        path,
        digest,
      ).changes;
    },
    noteCorrection(key: string, runId: string, text: string) {
      const inserted = run("INSERT OR IGNORE INTO corrections(projectId,topic,runId,body) VALUES(?,?,?,?)", key, runId, text).changes;
      const seen = all<{ seen: number }>(
        "SELECT count(*) AS seen FROM corrections WHERE projectId=? AND topic=?",
        key,
      )[0]!.seen;
      return { seen, inserted: !!inserted };
    },
    listCorrections: () =>
      all<{ topic: string; seen: number; last: string }>(
        "SELECT topic,count(*) AS seen,body AS last,max(rowid) AS sequence FROM corrections WHERE projectId=? GROUP BY topic",
      ),
    suggestRule(rule: Omit<Suggestion, "verdict">, topic?: string) {
      run(
        `INSERT INTO suggestions(projectId,id,text,scope,source,seen,topic) VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(projectId,topic) DO NOTHING`,
        rule.id,
        rule.text,
        rule.scope,
        rule.source,
        rule.seen,
        topic ?? null,
      );
    },
    listSuggestions: () =>
      all<Suggestion>(
        "SELECT id,text,scope,source,seen,verdict FROM suggestions WHERE projectId=? ORDER BY rowid",
      ),
    resolveSuggestion(id: string, verdict: "accepted" | "rejected") {
      requireChange(
        "UPDATE suggestions SET verdict=?2 WHERE projectId=?1 AND id=?3 AND verdict IS NULL",
        verdict,
        id,
      );
    },
    recordFrame(id: string, phase: Frame["phase"], mime: string, image: Uint8Array) {
      run("INSERT INTO frames(projectId,id,phase,mime,image) VALUES(?,?,?,?,?)", id, phase, mime, image);
    },
    frames(through = Number.MAX_SAFE_INTEGER) {
      return all<Frame>(`SELECT id,scenarioId,changeId,phase,conditions,capturedAt FROM frames
        JOIN evidence USING(projectId,id) WHERE projectId=? AND evidence.rowid <= ? ORDER BY evidence.rowid`, through);
    },
    image(id: string) {
      const row = db.prepare("SELECT mime,image FROM frames WHERE projectId=? AND id=?").get(projectId, id);
      if (!row) throw new Error("未找到项目截图");
      return `data:${row.mime};base64,${Buffer.from(row.image as Uint8Array).toString("base64")}`;
    },
    putEntry(entry: Omit<Entry, "archived">) {
      run(
        `INSERT INTO entries(projectId,id,title,body,source) VALUES(?,?,?,?,?)
        ON CONFLICT(projectId,id) DO UPDATE SET title=excluded.title, body=excluded.body WHERE source=excluded.source`,
        entry.id,
        entry.title,
        entry.body,
        entry.source,
      );
    },
    listEntries() {
      return all<Omit<Entry, "body" | "archived"> & { archived: number }>(
        "SELECT id,title,source,archived FROM entries WHERE projectId=? ORDER BY rowid DESC",
      ).map((entry) => ({ ...entry, archived: Boolean(entry.archived) }));
    },
    entry(id: string) {
      const entry = all<Omit<Entry, "archived"> & { archived: number }>(
        "SELECT id,title,body,source,archived FROM entries WHERE projectId=? AND id=?",
        id,
      )[0];
      if (!entry) throw new Error("未找到记录");
      return { ...entry, archived: Boolean(entry.archived) };
    },
    archive(id: string, archived: boolean) {
      requireChange("UPDATE entries SET archived=?2 WHERE projectId=?1 AND id=?3", Number(archived), id);
    },
    forget(id: string) {
      requireChange("DELETE FROM entries WHERE projectId=? AND id=?", id);
    },
    log(action: string, target: string, threadId?: string) {
      const result = run(
        "INSERT INTO activities(projectId,action,target,threadId) VALUES(?,?,?,?)",
        action, target, threadId ?? null,
      );
      return Number(result.lastInsertRowid);
    },
    // 时间轴沿用活动序号。证据只追加，记录本次事务能看到的最后一行即可，不复制图像和验证正文。
    recordScene(sequence: number, topology: string | null, reworkId?: string) {
      run(`INSERT INTO scene_history(projectId,sequence,topology,evidenceThrough,reworkId)
        SELECT ?1,?2,?3,coalesce(max(rowid),0),?4 FROM evidence WHERE projectId=?1`,
        sequence, topology, reworkId ?? null);
    },
    topology(sequence = Number.MAX_SAFE_INTEGER) {
      return all<{ topology: string }>(`SELECT topology FROM scene_history
        WHERE projectId=? AND sequence<=? AND topology IS NOT NULL ORDER BY sequence DESC LIMIT 1`, sequence)[0]?.topology;
    },
    evidenceThrough(sequence: number) {
      const row = all<{ evidenceThrough: number }>(`SELECT evidenceThrough FROM scene_history
        WHERE projectId=? AND sequence=?`, sequence)[0];
      if (!row) throw new Error("此项目没有该位置的画布记录");
      return row.evidenceThrough;
    },
    timeline: () =>
      all<Activity & { reworkId: string | null }>(`SELECT sequence,at,action,target,threadId,reworkId FROM scene_history
        JOIN activities USING(projectId,sequence) WHERE projectId=? ORDER BY sequence`),
    activities: () =>
      all<Activity>(`SELECT sequence,at,action,target,threadId FROM activities
      WHERE projectId=? ORDER BY sequence DESC LIMIT 200`),
  };
}

export function preferences(db: DatabaseSync, projectId = "") {
  return {
    read() {
      const rows = db.prepare("SELECT key,value FROM preferences WHERE scope=?").all(projectId);
      return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(String(r.value))])) as Record<
        string,
        unknown
      >;
    },
    update(patch: Record<string, unknown>, reset: string[]) {
      atomic(db, () => {
        const remove = db.prepare("DELETE FROM preferences WHERE scope=? AND key=?");
        const set = db.prepare(`INSERT INTO preferences(scope,key,value) VALUES(?,?,?)
          ON CONFLICT(scope,key) DO UPDATE SET value=excluded.value`);
        for (const key of reset) remove.run(projectId, key);
        for (const [key, value] of Object.entries(patch)) set.run(projectId, key, JSON.stringify(value));
      });
    },
  };
}

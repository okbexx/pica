import type { DatabaseSync } from "node:sqlite";

// 只有正文参与检索。已确认章节的待审修订不进入索引。
const sources = [
  ["projects", "project", "title", "definition"],
  ["sections", "section", "title", "body"],
  ["scenarios", "scenario", "title", "entry"],
  ["signals", "signal", "source", "text"],
  ["changes", "change", "title", "description"],
  ["evidence", "evidence", "kind", "summary"],
  ["decisions", "decision", "subject", "verdict"],
  ["entries", "entry", "title", "body"],
  ["rules", "rule", "scope", "text"],
] as const;

export type SearchKind = (typeof sources)[number][1] | "plan";

function planIndexColumns(prefix: string) {
  return `${prefix}projectId,'plan',${prefix}changeId || '@' || ${prefix}version,${prefix}intent,
    ${prefix}constraintsJson || char(10) || ${prefix}outOfScopeJson`;
}

export function initialize(db: DatabaseSync) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      definition TEXT NOT NULL DEFAULT '',
      deletedAt TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sections (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'inferred' CHECK (status IN ('inferred', 'confirmed')),
      confirmedBy TEXT,
      proposedTitle TEXT,
      proposedBody TEXT,
      PRIMARY KEY (projectId, id),
      CHECK ((status = 'confirmed') = (confirmedBy IS NOT NULL)),
      CHECK ((proposedTitle IS NULL) = (proposedBody IS NULL))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS scenarios (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      entry TEXT NOT NULL,
      sourcePath TEXT,
      symbol TEXT,
      PRIMARY KEY (projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS scenario_links (
      projectId TEXT NOT NULL,
      fromId TEXT NOT NULL,
      toId TEXT NOT NULL,
      PRIMARY KEY (projectId, fromId, toId),
      FOREIGN KEY (projectId, fromId) REFERENCES scenarios(projectId, id),
      FOREIGN KEY (projectId, toId) REFERENCES scenarios(projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS retired_scenarios (
      projectId TEXT NOT NULL, id TEXT NOT NULL,
      PRIMARY KEY(projectId,id), FOREIGN KEY(projectId,id) REFERENCES scenarios(projectId,id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS signals (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      source TEXT NOT NULL,
      text TEXT NOT NULL,
      PRIMARY KEY (projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS changes (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      signalId TEXT,
      scenarioId TEXT,
      PRIMARY KEY (projectId, id),
      FOREIGN KEY (projectId, signalId) REFERENCES signals(projectId, id),
      FOREIGN KEY (projectId, scenarioId) REFERENCES scenarios(projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS approved_plans (
      projectId TEXT NOT NULL,
      changeId TEXT NOT NULL,
      version INTEGER NOT NULL,
      intent TEXT NOT NULL,
      constraintsJson TEXT NOT NULL,
      outOfScopeJson TEXT NOT NULL,
      approvedBy TEXT NOT NULL,
      approvedAt TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (projectId, changeId, version),
      FOREIGN KEY (projectId, changeId) REFERENCES changes(projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS evidence (
      projectId TEXT NOT NULL,
      id TEXT NOT NULL,
      scenarioId TEXT NOT NULL,
      changeId TEXT,
      kind TEXT NOT NULL,
      reference TEXT NOT NULL,
      summary TEXT NOT NULL,
      conditions TEXT,
      capturedAt TEXT NOT NULL,
      PRIMARY KEY (projectId, id),
      FOREIGN KEY (projectId, scenarioId) REFERENCES scenarios(projectId, id),
      FOREIGN KEY (projectId, changeId) REFERENCES changes(projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS decisions (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      changeId TEXT,
      subject TEXT NOT NULL,
      verdict TEXT NOT NULL,
      decidedBy TEXT NOT NULL,
      decidedAt TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (projectId, id),
      FOREIGN KEY (projectId, changeId) REFERENCES changes(projectId, id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS rules (
      projectId TEXT NOT NULL REFERENCES projects(id),
      id TEXT NOT NULL,
      source TEXT NOT NULL CHECK (length(trim(source)) > 0),
      scope TEXT NOT NULL CHECK (length(trim(scope)) > 0),
      text TEXT NOT NULL,
      confirmedBy TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
      revokedAt TEXT,
      PRIMARY KEY (projectId, id),
      CHECK (revokedAt IS NULL OR enabled = 0)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS section_revisions (
      projectId TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, revision INTEGER NOT NULL,
      PRIMARY KEY(projectId,id)
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS remember_section_revision AFTER DELETE ON sections
    BEGIN
      INSERT INTO section_revisions(projectId,id,revision) VALUES(old.projectId,old.id,old.revision)
      ON CONFLICT(projectId,id) DO UPDATE SET revision=excluded.revision;
    END;
    CREATE TABLE IF NOT EXISTS section_order (
      projectId TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL,
      PRIMARY KEY(projectId,id), FOREIGN KEY(projectId,id) REFERENCES sections(projectId,id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS scenario_drafts (
      projectId TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, source TEXT NOT NULL,
      initial INTEGER NOT NULL, revision INTEGER PRIMARY KEY AUTOINCREMENT, UNIQUE(projectId,id),
      FOREIGN KEY(projectId,id) REFERENCES scenarios(projectId,id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS link_drafts (
      projectId TEXT NOT NULL, fromId TEXT NOT NULL, toId TEXT NOT NULL, source TEXT NOT NULL,
      PRIMARY KEY(projectId,fromId,toId),
      FOREIGN KEY(projectId,fromId,toId) REFERENCES scenario_links(projectId,fromId,toId) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS thread_contracts (
      projectId TEXT NOT NULL, threadId TEXT NOT NULL, changeId TEXT NOT NULL, version INTEGER NOT NULL,
      PRIMARY KEY(projectId,threadId),
      FOREIGN KEY(projectId,changeId,version) REFERENCES approved_plans(projectId,changeId,version)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS skill_launches (
      projectId TEXT NOT NULL REFERENCES projects(id), threadId TEXT NOT NULL, messageId TEXT NOT NULL,
      skill TEXT NOT NULL, PRIMARY KEY(projectId,threadId,messageId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS task_dispatches (
      sequence INTEGER PRIMARY KEY, projectId TEXT NOT NULL, taskId TEXT NOT NULL, taskCreatedAt TEXT NOT NULL,
      trigger TEXT NOT NULL, startedAt TEXT NOT NULL, dispatchStatus TEXT NOT NULL, threadId TEXT, runId TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS task_dispatches_by_task
      ON task_dispatches(projectId,taskId,taskCreatedAt,sequence);
    CREATE TABLE IF NOT EXISTS sources (
      projectId TEXT NOT NULL, id TEXT NOT NULL, path TEXT NOT NULL, digest TEXT, stale INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(projectId,id), FOREIGN KEY(projectId,id) REFERENCES scenarios(projectId,id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS corrections (
      projectId TEXT NOT NULL REFERENCES projects(id), topic TEXT NOT NULL, runId TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY(projectId,topic,runId)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS suggestions (
      projectId TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, text TEXT NOT NULL, scope TEXT NOT NULL,
      source TEXT NOT NULL, seen INTEGER NOT NULL, topic TEXT, verdict TEXT CHECK(verdict IN ('accepted','rejected')),
      PRIMARY KEY(projectId,id), UNIQUE(projectId,topic)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS frames (
      projectId TEXT NOT NULL, id TEXT NOT NULL, phase TEXT NOT NULL CHECK(phase IN ('before','after')),
      mime TEXT NOT NULL, image BLOB NOT NULL, PRIMARY KEY(projectId,id),
      FOREIGN KEY(projectId,id) REFERENCES evidence(projectId,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS entries (
      projectId TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      source TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(projectId,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS activities (
      sequence INTEGER PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id),
      at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), action TEXT NOT NULL,
      target TEXT NOT NULL, threadId TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS scene_history (
      sequence INTEGER PRIMARY KEY REFERENCES activities(sequence),
      projectId TEXT NOT NULL REFERENCES projects(id),
      topology TEXT, evidenceThrough INTEGER NOT NULL, reworkId TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS scene_history_by_project ON scene_history(projectId,sequence);
    CREATE TABLE IF NOT EXISTS preferences (
      scope TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(scope,key)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS event_cursor (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_event_seq INTEGER NOT NULL
    ) STRICT;
    INSERT OR IGNORE INTO event_cursor VALUES (1, 0);

    CREATE VIRTUAL TABLE IF NOT EXISTS product_search USING fts5(
      projectId UNINDEXED, kind UNINDEXED, id UNINDEXED, title, body, tokenize='trigram'
    );
    CREATE TRIGGER IF NOT EXISTS approved_plan_index AFTER INSERT ON approved_plans
    BEGIN
      INSERT INTO product_search(projectId,kind,id,title,body) SELECT ${planIndexColumns("new.")};
    END;
  `);

  for (const table of ["decisions", "approved_plans"]) {
    for (const action of ["UPDATE", "DELETE"]) {
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS ${table}_deny_${action} BEFORE ${action} ON ${table}
        BEGIN SELECT RAISE(ABORT, '裁决和批准方案只允许追加'); END;
      `);
    }
  }

  // 表名和列名全部来自上方静态定义，正文和索引由 SQLite 在同一语句内维护。
  for (const [table, kind, title, body] of sources) {
    const project = table === "projects" ? "id" : "projectId";
    const insert = `
      INSERT INTO product_search(projectId, kind, id, title, body)
      SELECT new.${project}, '${kind}', new.id, new.${title}, new.${body}
      ${table === "rules" ? "WHERE new.revokedAt IS NULL" : table === "entries" ? "WHERE new.archived = 0" : ""};`;
    const remove = `
      DELETE FROM product_search
      WHERE projectId = old.${project} AND kind = '${kind}' AND id = old.id;`;
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS ${table}_index_insert AFTER INSERT ON ${table}
      BEGIN ${insert} END;
      CREATE TRIGGER IF NOT EXISTS ${table}_index_update AFTER UPDATE ON ${table}
      WHEN old.${title} IS NOT new.${title} OR old.${body} IS NOT new.${body}
        ${table === "rules" ? "OR old.revokedAt IS NOT new.revokedAt" : table === "entries" ? "OR old.archived <> new.archived" : ""}
      BEGIN ${remove} ${insert} END;
      CREATE TRIGGER IF NOT EXISTS ${table}_index_delete AFTER DELETE ON ${table}
      BEGIN ${remove} END;
    `);
  }
}

export function rebuildIndex(db: DatabaseSync, projectId: string) {
  db.prepare("DELETE FROM product_search WHERE projectId=?").run(projectId);
  db.prepare(
    `INSERT INTO product_search(projectId,kind,id,title,body)
    SELECT ${planIndexColumns("")} FROM approved_plans WHERE projectId=?`,
  ).run(projectId);
  for (const [table, kind, title, body] of sources) {
    const project = table === "projects" ? "id" : "projectId";
    const filter =
      table === "rules" ? " AND revokedAt IS NULL" : table === "entries" ? " AND archived=0" :
      table === "scenarios" ? " AND (projectId,id) NOT IN retired_scenarios" : "";
    db.prepare(
      `INSERT INTO product_search(projectId,kind,id,title,body)
      SELECT ${project},'${kind}',id,${title},${body} FROM ${table} WHERE ${project}=?${filter}`,
    ).run(projectId);
  }
}

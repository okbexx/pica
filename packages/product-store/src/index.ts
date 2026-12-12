import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { eventConsumer } from "./events.ts";
import { companionStore } from "./companion.ts";
export type { Registration, PendingAction, Result as CompanionResult } from "./companion.ts";
import { workspace, preferences } from "./workspace.ts";
import { initialize, rebuildIndex, type SearchKind } from "./schema.ts";

export type { Suggestion, Activity, Frame, Entry } from "./workspace.ts";
export type { ApplicationEvent } from "./events.ts";
export type { SearchKind } from "./schema.ts";

export type Project = { id: string; title: string; definition: string; deletedAt: string | null };
export type Scenario = {
  id: string;
  title: string;
  entry: string;
  sourcePath?: string | null;
  symbol?: string | null;
};
export type Signal = { id: string; source: string; text: string };
export type Change = {
  id: string;
  title: string;
  description: string;
  signalId?: string | null;
  scenarioId?: string | null;
};
export type Evidence = {
  id: string;
  scenarioId: string;
  changeId?: string | null;
  kind: string;
  reference: string;
  summary: string;
  conditions?: string | null;
  capturedAt: string;
};
export type Decision = {
  id: string;
  changeId?: string | null;
  subject: string;
  verdict: string;
  decidedBy: string;
  decidedAt: string;
};
export type Rule = {
  id: string;
  source: string;
  scope: string;
  text: string;
  confirmedBy: string;
  enabled: boolean;
  revokedAt: string | null;
};
export type Plan = {
  intent: string;
  constraints: readonly string[];
  outOfScope: readonly string[];
};
export type ApprovedPlan = Plan & { version: number; approvedBy: string; approvedAt: string };
export type SectionText = { title: string; body: string };
export type Section = SectionText & {
  id: string;
  revision: number;
  status: "inferred" | "confirmed";
  confirmedBy: string | null;
  proposal: SectionText | null;
};
export type SearchHit = SectionText & { kind: SearchKind; id: string };

/** 由宿主在用户明确确认后构造，不能从模型工具参数透传。 */
export type HumanConfirmation = { actor: "human"; confirmed: true; by: string };

function author(confirmation: HumanConfirmation) {
  if (confirmation?.actor !== "human" || confirmation.confirmed !== true || !confirmation.by?.trim()) {
    throw new Error("需要人工确认及确认人");
  }
  return confirmation.by;
}

function rows<T>(db: DatabaseSync, sql: string, ...args: SQLInputValue[]): T[] {
  return db
    .prepare(sql)
    .all(...args)
    .map((row) => ({ ...row })) as T[];
}

function projectRepository(db: DatabaseSync, projectId: string) {
  function query<T>(sql: string, ...args: SQLInputValue[]) {
    return rows<T>(db, sql, projectId, ...args);
  }
  function requireActive(id: string) {
    if (db.prepare("SELECT 1 FROM retired_scenarios WHERE projectId=? AND id=?").get(projectId, id))
      throw new Error("该场景已移除，标识仍由历史证据或改动使用");
  }

  function sections(id?: string) {
    type SectionRow = Omit<Section, "proposal"> & {
      proposedTitle: string | null;
      proposedBody: string | null;
    };
    return query<SectionRow>(
      `
      SELECT id, title, body, revision, status, confirmedBy, proposedTitle, proposedBody
      FROM sections LEFT JOIN section_order USING(projectId,id) WHERE projectId = ? ${id === undefined ? "ORDER BY position IS NULL, position, sections.rowid" : "AND id = ?"}
    `,
      ...(id === undefined ? [] : [id]),
    ).map(
      ({ proposedTitle, proposedBody, ...section }): Section => ({
        ...section,
        proposal: proposedTitle === null ? null : { title: proposedTitle, body: proposedBody! },
      }),
    );
  }

  return {
    ...workspace(db, projectId),
    rebuildIndex: () => rebuildIndex(db, projectId),
    setDefinition(definition: string, confirmation: HumanConfirmation) {
      author(confirmation);
      const result = db.prepare("UPDATE projects SET definition = ? WHERE id = ?").run(definition, projectId);
      if (!result.changes) throw new Error("项目不存在");
    },

    getSection: (id: string): Section | undefined => sections(id)[0],
    listSections: () => sections(),

    proposeSection({ id, title, body }: SectionText & { id: string }) {
      db.prepare(
        `
        INSERT INTO sections(projectId, id, title, body, revision)
        VALUES (?1, ?2, ?3, ?4, coalesce((SELECT revision + 1 FROM section_revisions WHERE projectId=?1 AND id=?2), 1))
        ON CONFLICT(projectId, id) DO UPDATE SET
          revision = revision + 1,
          title = iif(status = 'inferred', excluded.title, title),
          body = iif(status = 'inferred', excluded.body, body),
          proposedTitle = iif(status = 'confirmed', excluded.title, NULL),
          proposedBody = iif(status = 'confirmed', excluded.body, NULL)
      `,
      ).run(projectId, id, title, body);
      return sections(id)[0]!;
    },

    // 仅确认人实际看过的版本。新反推到达后，旧确认不能顺带接受新提议。
    confirmSection(id: string, revision: number, confirmation: HumanConfirmation, edited?: SectionText) {
      const result = db
        .prepare(
          `
        UPDATE sections SET
          title = coalesce(?, proposedTitle, title),
          body = coalesce(?, proposedBody, body),
          status = 'confirmed', confirmedBy = ?, revision = revision + 1,
          proposedTitle = NULL, proposedBody = NULL
        WHERE projectId = ? AND id = ? AND revision = ?
          AND (status = 'inferred' OR proposedBody IS NOT NULL OR ?)
      `,
        )
        .run(
          edited?.title ?? null,
          edited?.body ?? null,
          author(confirmation),
          projectId,
          id,
          revision,
          Number(edited !== undefined),
        );
      if (!result.changes) throw new Error("章节已变化或没有待确认内容");
      return sections(id)[0]!;
    },

    putScenario(scenario: Scenario) {
      requireActive(scenario.id);
      db.prepare(
        `
        INSERT INTO scenarios(projectId, id, title, entry, sourcePath, symbol) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(projectId, id) DO UPDATE SET title = excluded.title, entry = excluded.entry,
          sourcePath = excluded.sourcePath, symbol = excluded.symbol
      `,
      ).run(
        projectId,
        scenario.id,
        scenario.title,
        scenario.entry,
        scenario.sourcePath ?? null,
        scenario.symbol ?? null,
      );
    },
    listScenarios: () =>
      query<Scenario>(`SELECT id, title, entry, sourcePath, symbol FROM scenarios
        WHERE projectId=? AND (projectId,id) NOT IN retired_scenarios ORDER BY rowid`),

    connectScenarios(fromId: string, toId: string) {
      requireActive(fromId);
      requireActive(toId);
      return db.prepare(
        "INSERT INTO scenario_links(projectId, fromId, toId) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
      ).run(projectId, fromId, toId).changes > 0;
    },
    listLinks: () =>
      query<{ fromId: string; toId: string }>("SELECT fromId, toId FROM scenario_links WHERE projectId = ?"),

    addSignal(signal: Signal) {
      db.prepare("INSERT INTO signals(projectId, id, source, text) VALUES (?, ?, ?, ?)").run(
        projectId,
        signal.id,
        signal.source,
        signal.text,
      );
    },
    listSignals: () =>
      query<Signal>("SELECT id, source, text FROM signals WHERE projectId = ? ORDER BY rowid"),

    createChange(change: Change) {
      if (change.scenarioId) requireActive(change.scenarioId);
      db.prepare(
        `
        INSERT INTO changes(projectId, id, title, description, signalId, scenarioId) VALUES (?, ?, ?, ?, ?, ?)
      `,
      ).run(
        projectId,
        change.id,
        change.title,
        change.description,
        change.signalId ?? null,
        change.scenarioId ?? null,
      );
    },
    listChanges: () =>
      query<Change>(
        "SELECT id, title, description, signalId, scenarioId FROM changes WHERE projectId = ? ORDER BY rowid",
      ),

    approvePlan(changeId: string, plan: Plan, confirmation: HumanConfirmation) {
      const row = db
        .prepare(
          `
        INSERT INTO approved_plans(projectId, changeId, version, intent, constraintsJson, outOfScopeJson, approvedBy)
        SELECT ?, ?, coalesce(max(version), 0) + 1, ?, ?, ?, ?
        FROM approved_plans WHERE projectId = ? AND changeId = ?
        RETURNING version
      `,
        )
        .get(
          projectId,
          changeId,
          plan.intent,
          JSON.stringify(plan.constraints),
          JSON.stringify(plan.outOfScope),
          author(confirmation),
          projectId,
          changeId,
        );
      return Number(row!.version);
    },
    listPlans(changeId: string): ApprovedPlan[] {
      type PlanRow = Omit<ApprovedPlan, "constraints" | "outOfScope"> & {
        constraintsJson: string;
        outOfScopeJson: string;
      };
      return query<PlanRow>(
        `
        SELECT version, intent, constraintsJson, outOfScopeJson, approvedBy, approvedAt
        FROM approved_plans WHERE projectId = ? AND changeId = ? ORDER BY version
      `,
        changeId,
      ).map(({ constraintsJson, outOfScopeJson, ...plan }) => ({
        ...plan,
        constraints: JSON.parse(constraintsJson),
        outOfScope: JSON.parse(outOfScopeJson),
      }));
    },

    addEvidence(item: Evidence) {
      requireActive(item.scenarioId);
      db.prepare(
        `
        INSERT INTO evidence(projectId, id, scenarioId, changeId, kind, reference, summary, conditions, capturedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        projectId,
        item.id,
        item.scenarioId,
        item.changeId ?? null,
        item.kind,
        item.reference,
        item.summary,
        item.conditions ?? null,
        item.capturedAt,
      );
    },
    listEvidence: (through = Number.MAX_SAFE_INTEGER) =>
      query<Evidence>(`
      SELECT id, scenarioId, changeId, kind, reference, summary, conditions, capturedAt
      FROM evidence WHERE projectId = ? AND rowid <= ? ORDER BY rowid
    `, through),

    recordDecision(decision: Omit<Decision, "decidedBy" | "decidedAt">, confirmation: HumanConfirmation) {
      db.prepare(
        `
        INSERT INTO decisions(projectId, id, changeId, subject, verdict, decidedBy) VALUES (?, ?, ?, ?, ?, ?)
      `,
      ).run(
        projectId,
        decision.id,
        decision.changeId ?? null,
        decision.subject,
        decision.verdict,
        author(confirmation),
      );
    },
    listDecisions: () =>
      query<Decision>(`
      SELECT id, changeId, subject, verdict, decidedBy, decidedAt
      FROM decisions WHERE projectId = ? ORDER BY rowid
    `),

    confirmRule(rule: Pick<Rule, "id" | "source" | "scope" | "text">, confirmation: HumanConfirmation) {
      db.prepare(
        "INSERT INTO rules(projectId, id, source, scope, text, confirmedBy) VALUES (?, ?, ?, ?, ?, ?)",
      ).run(projectId, rule.id, rule.source, rule.scope, rule.text, author(confirmation));
    },
    setRuleEnabled(id: string, enabled: boolean) {
      const result = db
        .prepare("UPDATE rules SET enabled = ? WHERE projectId = ? AND id = ? AND revokedAt IS NULL")
        .run(Number(enabled), projectId, id);
      if (!result.changes) throw new Error("规则不存在或已撤销");
    },
    revokeRule(id: string) {
      const result = db
        .prepare(
          `
        UPDATE rules SET enabled = 0, revokedAt = datetime('now')
        WHERE projectId = ? AND id = ? AND revokedAt IS NULL
      `,
        )
        .run(projectId, id);
      if (!result.changes) throw new Error("规则不存在或已撤销");
    },
    listRules(): Rule[] {
      return query<Omit<Rule, "enabled"> & { enabled: number }>(`
        SELECT id, source, scope, text, confirmedBy, enabled, revokedAt FROM rules WHERE projectId = ? ORDER BY rowid
      `).map((rule) => ({ ...rule, enabled: Boolean(rule.enabled) }));
    },

    search(input: string): SearchHit[] {
      const term = input.trim();
      if (!term) return [];
      const select = "SELECT kind, id, title, body FROM product_search WHERE projectId = ?";
      if (Array.from(term).length < 3) {
        const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
        return query<SearchHit>(
          `${select} AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')
          ORDER BY kind, id`,
          pattern,
          pattern,
        );
      }
      const literal = `"${term.replaceAll('"', '""')}"`;
      return query<SearchHit>(`${select} AND product_search MATCH ? ORDER BY rank, kind, id`, literal);
    },
  };
}

export function openProductStore(dataDir: string) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "pica.sqlite"));
  try {
    initialize(db);
    return {
      ...eventConsumer(db),
      companion: companionStore(db),
      preferences: (projectId?: string) => preferences(db, projectId),
      createProject({ id, title, definition = "" }: { id: string; title: string; definition?: string }) {
        db.prepare("INSERT INTO projects(id, title, definition) VALUES (?, ?, ?)").run(id, title, definition);
        return projectRepository(db, id);
      },
      getProject(id: string): Project | undefined {
        return rows<Project>(db, "SELECT id, title, definition, deletedAt FROM projects WHERE id = ?", id)[0];
      },
      listProjects: () =>
        rows<Project>(
          db,
          "SELECT id, title, definition, deletedAt FROM projects WHERE deletedAt IS NULL ORDER BY rowid",
        ),
      project: (id: string) => projectRepository(db, id),
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export type ProductStore = ReturnType<typeof openProductStore>;
export type ProjectRepository = ReturnType<typeof projectRepository>;

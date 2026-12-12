import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, lstat, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { ProductInput } from "./product-contract.ts";
import type { Space } from "./product-workspace.ts";

interface Transcript {
  id: string;
  title: string;
  body: string;
}
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const visibleBlock = (text: string) =>
  !/^\s*<(?:environment_context|permissions instructions|turn_aborted|external_pica_data|pica_guidance)>/.test(
    text,
  );
const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.union([z.string(), z.array(z.unknown())]),
});
const block = z.object({ type: z.enum(["input_text", "output_text", "text"]), text: z.string() });
const record = z.object({
  type: z.string(),
  payload: z.unknown().optional(),
  message: z.unknown().optional(),
  sessionId: z.string().optional(),
  isMeta: z.boolean().optional(),
  isSidechain: z.boolean().optional(),
});

// 仅提取可见的用户和助手文本，跳过工具参数、工具输出、思维链、环境记录及隐藏消息。
async function jsonLines(path: string, source: "claude" | "codex"): Promise<Transcript[]> {
  const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  let id = "",
    title = "";
  const parts: string[] = [];
  for await (const line of lines) {
    if (!line.trim()) continue;
    const item = record.parse(JSON.parse(line));
    if (source === "codex") {
      if (item.type === "session_meta") id = z.object({ id: z.string() }).parse(item.payload).id;
      if (
        item.type !== "response_item" ||
        !z.object({ type: z.literal("message") }).safeParse(item.payload).success
      )
        continue;
    } else {
      if (item.isMeta || item.isSidechain || !["user", "assistant"].includes(item.type)) continue;
      id ||= item.sessionId ?? "";
    }
    const data = message.safeParse(source === "claude" ? item.message : item.payload);
    if (!data.success) continue;
    const { role, content } = data.data;
    const body =
      typeof content === "string"
        ? content
        : content
            .flatMap((value) => {
              const result = block.safeParse(value);
              return result.success && visibleBlock(result.data.text) ? [result.data.text] : [];
            })
            .join("\n");
    if (!body.trim() || !visibleBlock(body)) continue;
    title ||= body.trim().split("\n")[0]!.slice(0, 100);
    parts.push(`${role === "user" ? "用户" : "助手"}\n${body}`);
  }
  const body = parts.join("\n\n");
  return parts.length ? [{ id: id || hash(body), title, body }] : [];
}

interface SourceProject {
  id: string;
  title: string;
}
async function t3(path: string, projectId?: string) {
  // SQLite 可能为 WAL 数据库建立共享内存文件。只打开临时副本，绝不在来源目录连接 SQLite。
  const temporary = await mkdtemp(join(tmpdir(), "pica-import-"));
  try {
    const copy = join(temporary, "snapshot.sqlite");
    await copyFile(path, copy);
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
      const tables = new Set(
        db
          .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
          .all()
          .map((row) => row.name),
      );
      const threads = new Map<string, Transcript>();
      const choices: SourceProject[] = [];
      if (!projectId && tables.has("projection_projects")) {
        for (const row of db
          .prepare("SELECT project_id,title FROM projection_projects WHERE deleted_at IS NULL ORDER BY title")
          .all()) {
          choices.push({ id: String(row.project_id), title: String(row.title) });
        }
        if (choices.length > 1) return { choices, rows: [] };
        projectId = choices[0]?.id;
      }
      const projects = new Set<string>();
      for (const v2 of [true, false]) {
        const table = v2 ? "orchestration_v2_projection_threads" : "projection_threads";
        const messages = v2 ? "orchestration_v2_projection_messages" : "projection_thread_messages";
        if (!tables.has(table) || !tables.has(messages)) continue;
        const query = db.prepare(`SELECT t.project_id,t.thread_id,t.title,m.role,
          ${v2 ? "json_extract(m.payload_json,'$.text')" : "m.text"} AS body
          FROM ${table} t JOIN ${messages} m USING(thread_id)
          WHERE t.deleted_at IS NULL AND m.role IN ('user','assistant') AND m.${v2 ? "streaming" : "is_streaming"}=0
            AND (? IS NULL OR t.project_id=?) ORDER BY t.thread_id,m.created_at,m.rowid`);
        const alreadyImported = new Set(threads.keys());
        for (const row of query.iterate(projectId ?? null, projectId ?? null)) {
          const id = String(row.thread_id);
          if (alreadyImported.has(id) || typeof row.body !== "string" || !row.body.trim()) continue;
          projects.add(String(row.project_id));
          if (projects.size > 1) throw new Error("历史副本包含多个项目，请指定来源项目标识");
          const current = threads.get(id) ?? { id, title: String(row.title), body: "" };
          current.body += `${current.body ? "\n\n" : ""}${row.role === "user" ? "用户" : "助手"}\n${row.body}`;
          threads.set(id, current);
        }
      }
      return { rows: [...threads.values()], choices: [] };
    } finally {
      db.close();
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function importHistory({ repo }: Space, input: ProductInput["importHistory"]) {
  const { source } = input;
  const reserved = (path: string) => path.split(sep).some((s) => s.toLowerCase() === ".t3");
  const path = resolve(input.path);
  if (reserved(path) || reserved(await realpath(path))) throw new Error("请选择独立导出的历史副本");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error("请选择独立的普通文件");
  const { rows, choices } =
    source === "t3"
      ? await t3(path, input.sourceProjectId)
      : { rows: await jsonLines(path, source), choices: [] };
  if (choices.length) return { ids: [], count: 0, choices };
  if (!rows.length) throw new Error("未找到可导入的会话文本");
  return repo.transaction(() => {
    const ids = rows.map((row) => {
      const id = `${source}:${hash(row.id)}`;
      repo.putEntry({ ...row, id, source });
      return id;
    });
    repo.log("history.import", source);
    return { ids, count: ids.length, choices };
  });
}

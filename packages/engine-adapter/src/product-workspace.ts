import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { join, sep } from "node:path";
import type {
  Frame,
  HumanConfirmation,
  Project,
  ProjectRepository,
  Scenario,
  SectionText,
} from "@pica/product-store";
import { sourcePath, type ProductAction, type ProductInput } from "./product-contract.ts";
import { recordScene, topology } from "./product-scene.ts";

export const human: HumanConfirmation = { actor: "human", confirmed: true, by: "本机用户" };
export type Space = { project: Project; repo: ProjectRepository; root: string };

// 源码只比较内容摘要。逐级排除链接，避免让模型通过项目锚点读取目录之外的文件。
export async function digestOf(root: string, path: string) {
  let file = await realpath(root);
  if (file.toLowerCase().split(sep).includes(".t3")) throw new Error("受保护目录");
  try {
    for (const part of sourcePath.parse(path).split("/")) {
      file = join(file, part);
      const stat = await lstat(file);
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))
        throw new Error("请登记普通源码文件");
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
export async function inspectSources({ repo, root }: Space) {
  const changes: { id: string; path: string; digest: string | null }[] = [];
  for (const source of repo.listSources()) {
    const digest = await digestOf(root, source.path);
    const stale = source.digest !== digest;
    repo.transaction(() => {
      const current = repo.listSources(source.id)[0];
      if (!current || current.path !== source.path || current.digest !== source.digest) return;
      const missing = digest === null;
      if (current.stale !== stale || (stale && topology(repo).scenarios.find((n) => n.id === source.id)?.missing !== missing)) {
        repo.flagSource(source.id, source.path, source.digest, stale);
        const sequence = repo.log(stale ? "source.changed" : "source.restored", source.id);
        recordScene(repo, sequence, { missing: { id: source.id, value: missing } });
      }
      if (stale) changes.push({ id: source.id, path: source.path, digest });
    });
  }
  return changes;
}
export function registerNode(repo: ProjectRepository, node: Scenario, digest: string | null) {
  repo.putScenario(node);
  if (node.sourcePath) repo.registerSource(node.id, node.sourcePath, digest);
  else repo.forgetSource(node.id);
}

function diff(before: SectionText, after: SectionText) {
  const old = before.body.split("\n"),
    next = after.body.split("\n");
  let start = 0,
    suffix = 0;
  while (start < old.length && old[start] === next[start]) start++;
  while (suffix < Math.min(old.length, next.length) - start && old.at(-1 - suffix) === next.at(-1 - suffix))
    suffix++;
  return {
    title: before.title === after.title ? null : { before: before.title, after: after.title },
    line: start + 1,
    removed: old.slice(start, old.length - suffix),
    added: next.slice(start, next.length - suffix),
  };
}

// 只配最近一轮的改前与当前改后。条件变化、顺序颠倒或新一轮刚开始立即撤下旧对照。
export function rewind(frames: Frame[]) {
  const active = new Map<string, { before?: Frame; after?: Frame }>();
  for (const frame of frames) {
    const slot = JSON.stringify([frame.scenarioId, frame.changeId]);
    if (frame.phase === "before") active.set(slot, { before: frame });
    else active.set(slot, { ...active.get(slot), after: frame });
  }
  return [...active.values()].flatMap(({ before, after }) =>
    before && after && before.conditions === after.conditions && before.capturedAt <= after.capturedAt
      ? [{ scenarioId: after.scenarioId, changeId: after.changeId, beforeId: before.id, afterId: after.id }]
      : [],
  );
}
function scene(repo: ProjectRepository, sequence?: number) {
  const through = sequence === undefined ? undefined : repo.evidenceThrough(sequence);
  const graph = topology(repo, sequence);
  const ids = new Set(graph.scenarios.map((node) => node.id));
  const frames = repo.frames(through).filter((frame) => ids.has(frame.scenarioId));
  const phases = new Map(frames.map((f) => [f.id, f.phase]));
  return {
    ...graph,
    evidence: repo.listEvidence(through).filter((item) => ids.has(item.scenarioId))
      .map((item) => ({ ...item, phase: phases.get(item.id) ?? null })),
    rewind: rewind(frames),
  };
}
export function sceneAt({ project, repo }: Space, sequence: number) {
  return { projectId: project.id, sequence, ...scene(repo, sequence) };
}
export function snapshot({ project, repo }: Space) {
  return {
    project,
    sections: repo
      .listSections()
      .map((section) => ({ ...section, diff: section.proposal ? diff(section, section.proposal) : null })),
    ...scene(repo),
    timeline: repo.timeline(),
    signals: repo.listSignals(),
    changes: repo.listChanges().map((change) => ({ ...change, plans: repo.listPlans(change.id) })),
    decisions: repo.listDecisions(),
    suggestions: repo.listSuggestions(),
    rules: repo.listRules(),
    corrections: repo.listCorrections(),
    entries: repo.listEntries(),
    activities: repo.activities(),
  };
}
export type ProductSnapshot = ReturnType<typeof snapshot>;

export function saveCapture(space: Space, input: ProductInput["capture"]) {
  const { repo } = space;
  const { scenarioId, changeId, phase, state, summary, capture } = input;
  const { dataUrl, capturedAt, threadId, tabId: _, url, ...viewport } = capture;
  const image = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  if (
    !dataUrl.startsWith("data:image/png;base64,") ||
    image.length < 33 ||
    image.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    image.toString("ascii", 12, 16) !== "IHDR"
  ) {
    throw new Error("需要预览捕获的 PNG 图片");
  }
  const change = repo.listChanges().find((item) => item.id === changeId);
  if (!change || (change.scenarioId && change.scenarioId !== scenarioId)) throw new Error("改动与场景不匹配");
  const id = randomUUID();
  // 对照需要完整页面身份，但查询参数、片段和认证信息无需写入证据。
  const page = createHash("sha256").update(url).digest("hex");
  const conditions = JSON.stringify({
    ...viewport,
    state,
    page,
    threadId,
    pixelWidth: image.readUInt32BE(16),
    pixelHeight: image.readUInt32BE(20),
  });
  repo.transaction(() => {
    repo.addEvidence({
      id,
      scenarioId,
      changeId,
      kind: "screenshot",
      reference: id,
      summary,
      conditions,
      capturedAt: new Date(capturedAt).toISOString(),
    });
    repo.recordFrame(id, phase, "image/png", image);
    recordScene(repo, repo.log(`capture.${phase}`, id, threadId));
  });
  return { id, rewind: scene(repo).rewind };
}

export async function edit(space: Space, action: ProductAction) {
  const { repo, root, project } = space;
  const draft =
    action.type === "scenario.decide" ? repo.listScenarioDrafts().find((d) => d.id === action.id) : undefined;
  const node =
    action.type === "scenario.put"
      ? action.node
      : action.type === "scenario.decide" && action.accept
        ? draft?.node
        : undefined;
  const source =
    action.type === "source.verify" ? repo.listSources(action.id)[0] : undefined;
  const path = source?.path ?? node?.sourcePath;
  const digest = path ? await digestOf(root, path) : null;
  repo.transaction(() => {
    const a = action;
    const before = a.type === "scenario.remove" || a.type === "scenario.unlink" || a.type === "scenario.decide"
      ? topology(repo) : undefined;
    let affected: string | undefined;
    let reworkId: string | undefined;
    switch (a.type) {
      case "definition":
        repo.setDefinition(a.definition, human);
        project.definition = a.definition;
        break;
      case "section.add": {
        if (repo.getSection(a.id)) throw new Error("章节已存在");
        const section = repo.proposeSection(a);
        repo.confirmSection(a.id, section.revision, human);
        break;
      }
      case "section.propose":
        repo.proposeSection(a);
        break;
      case "section.confirm":
        repo.confirmSection(a.id, a.revision, human, a.edited);
        break;
      case "section.remove":
        repo.removeSection(a.id, a.revision);
        break;
      case "section.dismiss":
        repo.dismissSection(a.id, a.revision);
        break;
      case "section.order":
        repo.orderSections(a.ids);
        break;
      case "scenario.put": {
        const pending = repo.listScenarioDrafts().find((item) => item.id === a.node.id);
        if (pending) repo.clearScenarioDraft(pending.id, pending.revision);
        registerNode(
          repo,
          { ...a.node, sourcePath: a.node.sourcePath ?? null, symbol: a.node.symbol ?? null },
          digest,
        );
        break;
      }
      case "scenario.decide": {
        if (!draft) throw new Error("未找到待审场景");
        repo.clearScenarioDraft(a.id, a.revision);
        if (a.accept) registerNode(repo, draft.node, digest);
        else if (draft.initial) repo.removeScenario(a.id);
        break;
      }
      case "scenario.remove":
        repo.removeScenario(a.id);
        break;
      case "scenario.link":
        repo.connectScenarios(a.fromId, a.toId);
        repo.confirmLink(a.fromId, a.toId);
        break;
      case "scenario.unlink":
        repo.disconnectScenarios(a.fromId, a.toId);
        break;
      case "source.verify": {
        if (
          !source ||
          digest !== a.digest ||
          repo.listSources(a.id)[0]?.path !== source.path
        ) {
          throw new Error("源码已变化，请重新核对");
        }
        repo.registerSource(a.id, source.path, digest);
        break;
      }
      case "signal.add":
        repo.addSignal({ id: a.id, text: a.text, source: a.threadId ?? human.by });
        break;
      case "change.create":
        repo.createChange({ ...a, signalId: a.signalId ?? null, scenarioId: a.scenarioId ?? null });
        affected = a.scenarioId;
        break;
      case "plan.bind":
        repo.bindContract(a.threadId, a.changeId, a.version);
        break;
      case "plan.approve": {
        if (repo.listPlans(a.changeId).length !== a.expectedVersion)
          throw new Error("批准版本已变化，请重新核对");
        const version = repo.approvePlan(a.changeId, a, human);
        if (a.threadId) repo.bindContract(a.threadId, a.changeId, version);
        break;
      }
      case "decision.add":
        repo.recordDecision({ ...a, changeId: a.changeId ?? null }, human);
        affected = repo.listChanges().find((c) => c.id === a.changeId)?.scenarioId ?? undefined;
        if (a.outcome === "reject") reworkId = affected;
        break;
      case "evidence.add":
        repo.addEvidence({
          ...a,
          changeId: a.changeId ?? null,
          conditions: a.conditions ?? null,
          kind: "behavior",
          capturedAt: new Date().toISOString(),
        });
        break;
      case "rule.suggest":
        repo.suggestRule({ ...a, source: human.by, seen: 1 });
        break;
      case "rule.decide": {
        const suggestion = repo.listSuggestions().find((s) => s.id === a.id);
        if (!suggestion) throw new Error("规则提议不存在");
        repo.resolveSuggestion(a.id, a.accept ? "accepted" : "rejected");
        if (a.accept) repo.confirmRule(suggestion, human);
        repo.recordDecision(
          { id: randomUUID(), subject: `规则 ${a.id}`, verdict: a.accept ? "采纳" : "拒绝" },
          human,
        );
        break;
      }
      case "rule.enable":
        repo.setRuleEnabled(a.id, a.enabled);
        break;
      case "rule.revoke":
        repo.revokeRule(a.id);
        break;
      case "memory.put":
        repo.putEntry({ ...a, id: a.id.startsWith("memory:") ? a.id : `memory:${a.id}`, source: "memory" });
        break;
      case "entry.archive":
        repo.archive(a.id, a.archived);
        break;
      case "entry.forget":
        repo.forget(a.id);
        break;
      case "index.rebuild":
        repo.rebuildIndex();
        break;
    }
    const sequence = repo.log(
      a.type,
      "id" in a
        ? a.id
        : "node" in a
          ? a.node.id
          : "changeId" in a
            ? a.changeId
            : "fromId" in a
              ? a.fromId
              : project.id,
      "threadId" in a ? a.threadId : undefined,
    );
    if (affected || a.type.startsWith("scenario.") || a.type === "source.verify" || a.type === "evidence.add")
      recordScene(repo, sequence, reworkId ? { reworkId } : undefined, before);
  });
  return snapshot(space);
}

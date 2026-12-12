import type { ProjectRepository, Scenario } from "@pica/product-store";

type Draft = ReturnType<ProjectRepository["listScenarioDrafts"]>[number];
type LinkDraft = ReturnType<ProjectRepository["linkDrafts"]>[number];
type Topology = {
  scenarios: (Scenario & {
    draft: Draft | null;
    stale: boolean;
    missing: boolean;
    brokenIn: boolean;
    brokenOut: boolean;
    reworkCount: number;
  })[];
  links: { fromId: string; toId: string; draft: LinkDraft | null }[];
};

type Observation = { missing?: { id: string; value: boolean }; reworkId?: string };
function connected(links: Topology["links"], end: "fromId" | "toId") {
  return new Set(links.filter((link) => !link.draft).map((link) => link[end]));
}

// 断点只由曾经存在的正式连线消失产生。提议、正常起终点和从未连接的孤岛不产生断点。
function projectTopology(repo: ProjectRepository, before?: Topology, observation?: Observation): Topology {
  const drafts = new Map(repo.listScenarioDrafts().map((d) => [d.id, d]));
  const sources = new Map(repo.listSources().map((s) => [s.id, s]));
  const proposals = repo.linkDrafts();
  const links = repo.listLinks().map((link) => ({
    ...link,
    draft: proposals.find((d) => d.fromId === link.fromId && d.toId === link.toId) ?? null,
  }));
  const prior = new Map(before?.scenarios.map((node) => [node.id, node]));
  const oldIn = connected(before?.links ?? [], "toId"), oldOut = connected(before?.links ?? [], "fromId");
  const incoming = connected(links, "toId"), outgoing = connected(links, "fromId");
  const scenarios = repo.listScenarios().map((node) => {
    const { id } = node;
    const old = prior.get(id), source = sources.get(id);
    const missing = observation?.missing;
    return {
      ...node,
      draft: drafts.get(id) ?? null,
      stale: source?.stale ?? false,
      missing: missing?.id === id ? missing.value : source?.stale ? !!old?.missing : source?.digest === null,
      brokenIn: !incoming.has(id) && (oldIn.has(id) || !!old?.brokenIn),
      brokenOut: !outgoing.has(id) && (oldOut.has(id) || !!old?.brokenOut),
      reworkCount: (old?.reworkCount ?? 0) + Number(observation?.reworkId === id),
    };
  });
  return { scenarios, links };
}

export function topology(repo: ProjectRepository, sequence?: number): Topology {
  const stored = repo.topology(sequence);
  if (stored) return JSON.parse(stored) as Topology;
  if (sequence !== undefined) throw new Error("未留存此时的画布");
  return projectTopology(repo);
}

// 与写入和活动日志共用同一个事务。拓扑未变时只记位置和证据边界。
export function recordScene(repo: ProjectRepository, sequence: number, observation?: Observation, previous?: Topology) {
  const stored = repo.topology();
  const before = previous ?? (stored ? JSON.parse(stored) as Topology : undefined);
  const next = JSON.stringify(projectTopology(repo, before, observation));
  repo.recordScene(sequence, next === stored ? null : next, observation?.reworkId);
}

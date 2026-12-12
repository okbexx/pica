import type { ProductStore } from "@pica/product-store";
import { ProjectId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { ProjectStoreV2 } from "t3/orchestration-v2/ProjectStore.ts";
import { ThreadManagementService } from "t3/orchestration-v2/ThreadManagementService.ts";
import { OrchestrationEventStore } from "t3/persistence/OrchestrationEventStore.ts";

export const openSpace = Effect.fn(function* (store: ProductStore, id: string) {
  const projectId = ProjectId.make(id);
  const projects = yield* ProjectStoreV2;
  const engine = yield* projects.get(projectId);
  if (Option.isNone(engine)) return yield* Effect.fail(new Error("项目不存在或已归档"));
  // 刚提交的项目可能尚未进入实时批次。补读全局事件而非自行造项目或跳过其他项目游标。
  let project = store.getProject(id);
  if (!project || project.deletedAt || project.title !== engine.value.title) {
    const events = yield* OrchestrationEventStore;
    const throughSequence = yield* events.latestApplicationSequence;
    const afterSequence = store.getLastEventSeq();
    yield* events.readApplicationEvents({ afterSequence, throughSequence }).pipe(
      Stream.grouped(256),
      Stream.runForEach((batch) => Effect.sync(() => store.consumeEvents(batch))),
    );
    project = store.getProject(id);
  }
  if (!project || project.deletedAt) return yield* Effect.fail(new Error("项目不可用"));
  return { project, repo: store.project(id), root: engine.value.workspaceRoot, engine: engine.value };
});
export const projectThread = Effect.fn(function* (projectId: string, threadId: string) {
  const threads = yield* ThreadManagementService;
  const shell = yield* threads.getThreadShell(ThreadId.make(threadId));
  if (!shell || shell.deletedAt || shell.projectId !== projectId)
    return yield* Effect.fail(new Error("线程不属于当前项目"));
  return shell;
});

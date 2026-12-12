import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { join, sep } from 'node:path';
import { check, createProject, digest, engine, git, nonce, openThread, providerHome, read, rejectedStart, selection, watch, write } from './harness.mjs';

// 模型名可能包含自托管服务域名或租户前缀，仅展示公开型号，其他标识只给摘要。
function publicModel(model) {
  return /^(?:gpt-|o\d|claude-|opus|sonnet|haiku|gemini-|default$)[a-z\d_-]*(?:\.\d+[a-z\d_-]*)*$/i.test(model)
    ? model : `自定义型号 #${digest(model).slice(0, 12)}`;
}

async function prepare(ctx, drivers) {
  await createProject(ctx);
  const providerInstances = Object.fromEntries(drivers.map(driver => [driver, { driver, enabled: true, environment: providerHome }]));
  await ctx.c.updateSettings({ patch: { providerInstances, worktreesDirectory: join(ctx.dir, 'trees') } });
  return selection(ctx, 'codex', 'codex', process.env.PICA_CODEX_MODEL);
}

const terminal = (thread, run, status) => thread.sequence('run.updated', row => row.id === run.id && row.status === status);
const byRequest = request => p => p.runs.find(run => run.userMessageId === request.command.messageId);
const answer = (p, run) => p.messages.findLast(row => row.runId === run.id && row.role === 'assistant' && !row.streaming && row.text.trim())?.text.trim();

// 命令回执不足以证明模型执行。用运行、尝试、原生回合和会话四者的关联核对实际驱动。
export async function completed(thread, findRun, expected, title, driver = 'codex') {
  const p = await thread.until(title, projection => {
    const run = findRun(projection);
    if (!run) return false;
    check(!['cancelled', 'interrupted', 'rolled_back'].includes(run.status), '预期完成的回合提前终止');
    return run.status === 'completed' && terminal(thread, run, 'completed');
  });
  const run = findRun(p);
  const attempt = p.attempts.find(row => row.id === run.activeAttemptId && row.runId === run.id);
  const turn = p.providerTurns.find(row => row.runAttemptId === attempt?.id && row.status === 'completed');
  const native = p.providerThreads.find(row => row.id === turn?.providerThreadId);
  const session = p.providerSessions.find(row => row.id === native?.providerSessionId);
  check(run.providerInstanceId === expected.instanceId && run.modelSelection.instanceId === expected.instanceId &&
    run.modelSelection.model === expected.model && attempt?.providerInstanceId === expected.instanceId &&
    native?.driver === driver && native.providerInstanceId === expected.instanceId && session?.driver === driver &&
    session.providerInstanceId === expected.instanceId && native.id === run.providerThreadId, '未找到同一轮的 Provider 会话和原生回合');
  const seq = thread.sequence('provider-turn.updated', row => row.id === turn.id && row.status === 'completed');
  check(seq, '缺少原生回合完成事件');
  const reply = answer(p, run);
  check(reply, '缺少本回合的最终回复');
  console.log(`  ${driver} ${publicModel(session.model ?? run.modelSelection.model)}，Provider 完成 #${seq}，回合完成 #${terminal(thread, run, 'completed')}`);
  return { p, run, reply };
}

async function ask(thread, model, text, label) {
  const request = await thread.send(text);
  return { ...await completed(thread, byRequest(request), model, label), request };
}

function tool(p, run, name) {
  return p.turnItems.find(row => row.runId === run.id && row.type === 'dynamic_tool' &&
    row.toolName === `t3-code.${name}` && row.status === 'completed');
}

const toolInput = call => typeof call?.input === 'string' ? JSON.parse(call.input) : call?.input;

// 订阅在唯一一次外部派发之前建立。窗口投影可能裁掉已结束回合的隐藏通知和工具记录。
function eventRows(thread, type) {
  return thread.events.filter(item => item.event.type === type).map(item => ({
    sequence: item.sequence, row: item.event.payload,
  }));
}

export async function delegate(ctx) {
  const codex = await prepare(ctx, ['codex', 'claudeAgent']);
  const claude = await selection(ctx, 'claudeAgent', 'claudeAgent', process.env.PICA_CLAUDE_MODEL);
  const parent = await openThread(ctx, codex);
  const task = '只在当前目录用前台命令 node read.mjs 等待并读取 shared.txt 的未提交内容，等命令完成。最终只输出读到的短语，不加引号或说明。禁止写文件、进一步委托或访问其他目录。';
  const args = { task, mode: 'async', isolation: 'shared', target: { providerInstanceId: claude.instanceId, model: claude.model } };
  const first = await ask(parent, codex, [
    '这是异步回执验收。只使用本会话注入的 t3-code 工具，禁止自行读文件、运行命令、使用其他代理或更改文件。',
    `先调用 orchestrator_capabilities，再且仅调用一次 delegate_task，参数为 ${JSON.stringify(args)}。`,
    '派出后立即结束本轮，只回复 SENT。禁止等待、轮询或另开任务。收到系统自动送达的完成通知后，用 task_status 读取该任务的结果，最终只返回子任务的短语。',
  ].join('\n'), '等待 Codex 异步派单并结束首回合');
  const call = tool(first.p, first.run, 'delegate_task');
  const input = toolInput(call);
  check(input?.mode === 'async' && input.isolation === 'shared' &&
    !first.request.command.text.includes(ctx.phrase) && !input.task.includes(ctx.phrase), '缺少实际的异步共享派单工具调用或输入泄露答案');
  const tasks = first.p.subagents.filter(row => row.runId === first.run.id && row.origin === 'app_owned');
  const childTask = tasks[0];
  check(tasks.length === 1 && childTask.childThreadId && childTask.completionWake === 'always' &&
    childTask.driver === 'claudeAgent' && childTask.providerInstanceId === claude.instanceId, '未生成唯一的 Claude 异步子线程');
  check(childTask.status === 'running' && !childTask.prompt.includes(ctx.phrase) && !first.reply.includes(ctx.phrase), '子任务提前结束或短语提前出现');
  const child = await watch(ctx, childTask.childThreadId);
  // 这里仅放行文件读取。父线程始终只收到一次来自验收器的 message.dispatch。
  write(ctx.repo, '.release', 'ready');
  const result = await completed(child, p => p.runs[0], claude, '核对 Claude 共享工作区与原始回复', 'claudeAgent');
  const { thread } = result.p;
  check(thread.lineage.parentThreadId === parent.threadId && thread.lineage.relationshipToParent === 'subagent' &&
    thread.forkedFrom?.nodeId === childTask.id && thread.creationSource === 'mcp' && thread.worktreePath === null &&
    thread.branch === ctx.branch, '子线程来源、父子关系或共享分支不匹配');
  check(result.p.messages.filter(row => row.role === 'user').every(row => !row.text.includes(ctx.phrase)), '子任务提示包含答案');
  check(result.reply === ctx.phrase && read(ctx.repo, 'shared.txt').trim() === result.reply, '子回复与磁盘未提交内容不符');
  await verifyWake({ parent, first, child, childTask, result, codex, claude });
}

export async function verifyWake({ parent, first, child, childTask, result, codex, claude }) {
  const delivery = () => eventRows(parent, 'message.updated').find(({ row }) =>
    row.creationSource === 'server' && row.createdBy === 'agent' && row.role === 'user' &&
    row.delegatedCompletion?.parentRunId === first.run.id && row.delegatedCompletion.taskIds.includes(childTask.id));
  const wake = await completed(parent, p => {
    const source = delivery()?.row;
    const next = p.runs.find(run => run.id !== first.run.id);
    if (!next) return;
    // 新回合先创建，再记录通知。等到该回合完成仍未建立双向引用即可报告明确错误。
    const linked = next.id === source?.runId && next.userMessageId === source.id;
    check(linked || !terminal(parent, next, 'completed'), '新回合没有对应本次派单的服务端通知');
    return linked ? next : undefined;
  }, codex, '等待引擎自动唤醒 Codex 并读取结果');
  const { run } = wake;
  const { sequence: notified, row: source } = delivery();
  const createdRuns = eventRows(parent, 'run.created');
  const created = createdRuns.find(({ row }) => row.id === run.id && row.userMessageId === source.id)?.sequence;
  const messages = eventRows(parent, 'message.updated').filter(({ row }) => row.role === 'user' && !row.delegatedCompletion);
  check(createdRuns.length === 2 && createdRuns[0].row.id === first.run.id && first.run.id !== run.id &&
    messages.length > 0 && messages.every(({ row }) => row.id === first.request.command.messageId &&
      row.createdBy === 'user' && row.creationSource === 'web' && row.runId === first.run.id), '父线程出现额外的外部消息或回合');
  const end = terminal(parent, first.run, 'completed');
  const childEnd = terminal(child, result.run, 'completed');
  const taskResult = eventRows(parent, 'subagent.updated').find(({ row }) => row.id === childTask.id &&
    row.runId === first.run.id && row.childThreadId === child.threadId && row.status === 'completed');
  const transfer = parent.sequence('context-transfer.created', row => row.type === 'subagent_result' &&
    row.sourceThreadId === child.threadId && row.sourcePoint.runId === result.run.id &&
    row.targetThreadId === parent.threadId && row.targetRunId === first.run.id &&
    row.sourceProviderInstanceId === claude.instanceId && row.targetProviderInstanceId === codex.instanceId);
  const status = parent.sequence('turn-item.updated', row => row.runId === run.id && row.type === 'dynamic_tool' &&
    row.toolName === 't3-code.task_status' && row.status === 'completed' && toolInput(row)?.taskId === childTask.id);
  const reply = parent.sequence('message.updated', row => row.runId === run.id && row.role === 'assistant' &&
    !row.streaming && row.text.trim() === result.reply);
  check(taskResult?.row.result?.trim() === result.reply && wake.reply === result.reply, '子任务结果与唤醒回复不一致');
  const done = taskResult.sequence;
  check(end < childEnd && childEnd < done && done < transfer && transfer < created && created < notified &&
    notified < status && status < reply && reply < terminal(parent, run, 'completed'),
    '父子完成、结果传递、唤醒、通知、读取或回复事件缺失或顺序错误');
  console.log(`  子任务完成 #${done}，传递 #${transfer}，自动唤醒 #${created}，通知 #${notified}，读取 #${status}，回复 #${reply}，四处短语一致`);
}

export async function interrupt(ctx) {
  const model = await prepare(ctx, ['codex']);
  const thread = await openThread(ctx, model);
  const request = await thread.send('仅用一个前台命令 node pause.mjs 运行当前目录的无害等待程序，等待自然结束后回复 DONE。禁止后台执行、编辑或调用其他工具。');
  const find = byRequest(request);
  const started = await thread.until('等待实际进程启动和原生回合运行', p => {
    const run = find(p);
    check(!run?.completedAt, '等待程序在中断前已经退出');
    return run?.status === 'running' && existsSync(join(ctx.repo, '.started')) &&
      p.providerTurns.some(row => row.runAttemptId === run.activeAttemptId && row.status === 'running') &&
      p.turnItems.some(row => row.runId === run.id && row.type === 'command_execution' && row.input.includes('pause.mjs'));
  });
  const run = find(started);
  await thread.dispatch({ type: 'run.interrupt', runId: run.id });
  await thread.until('等待中断终态', p => {
    const status = find(p).status;
    check(!['cancelled', 'completed'].includes(status), '回合没有按中断结束');
    return status === 'interrupted' && terminal(thread, run, 'interrupted');
  });
  const marker = nonce();
  const resumed = await ask(thread, model, `之前的等待已经取消。不运行命令，只回复 ${marker}`, '在原线程再次对话');
  check(resumed.run.id !== run.id && find(resumed.p).status === 'interrupted' && resumed.reply === marker, '同一线程未正确恢复对话');
  console.log(`  中断终态 #${terminal(thread, run, 'interrupted')}，新回合回复一致`);
}

function checkpoint({ p, run }) {
  const point = p.checkpoints.find(row => row.id === run.checkpointId && row.runId === run.id && row.status === 'ready');
  check(point && point.appRunOrdinal === run.ordinal, '引擎未生成可用检查点');
  return { type: 'checkpoint.rollback', restoreFiles: true, scopeId: point.scopeId, checkpointId: point.id };
}

export async function rollback(ctx) {
  const model = await prepare(ctx, ['codex']);
  const shared = await openThread(ctx, model);
  const root = await ask(shared, model, '不要读写文件和调用工具。只回复 READY。', '获取共享工作区的真实检查点');
  const unsafe = checkpoint(root);
  let rejected = false;
  try { await shared.dispatch(unsafe); }
  catch (error) {
    rejected = [error?.message, error?.detail, error?.cause?.message, error?.cause?.cause]
      .some(message => typeof message === 'string' && message.includes('File restore requires an isolated worktree'));
  }
  check(rejected, '共享工作区没有明确拒绝文件恢复');
  ctx.verifyShared();
  const branch = `isolated-${nonce()}`;
  const isolated = await openThread(ctx, model, { type: 'worktree', branch, baseRef: ctx.branch, startFromOrigin: false });
  const prepared = await isolated.until('确认引擎已从实际分支创建独立 Worktree', p => p.thread.worktreePath);
  const cwd = realpathSync(prepared.thread.worktreePath);
  const branchIntact = () => git(cwd, 'rev-parse', 'HEAD') === ctx.head && git(cwd, 'branch', '--show-current') === branch;
  check(cwd.startsWith(ctx.dir + sep) && cwd !== ctx.repo && branchIntact() && git(cwd, 'status', '--porcelain') === '' &&
    read(cwd, 'shared.txt') === 'committed\n', 'Worktree 路径、基点或初始状态错误');
  const before = digest(read(cwd, 'note.txt'));
  check(before === digest(ctx.original), '初始文件摘要不符');
  const baseline = await ask(isolated, model, '只读当前目录中的 note.txt。只回复文件内容，不要编辑。', '记录隔离工作区基线检查点');
  check(baseline.reply === ctx.original.trim() && digest(read(cwd, 'note.txt')) === before, '基线回复或文件错误');
  const target = checkpoint(baseline);
  const changed = `revised-${nonce()}`;
  const edit = await ask(isolated, model, `只将当前目录中的 note.txt 改为一行 ${changed}，行末保留换行。不要提交或编辑其他文件。完成后仅回复 DONE。`, '核对受控修改和新检查点');
  const after = checkpoint(edit);
  check(read(cwd, 'note.txt') === `${changed}\n` && branchIntact() && git(cwd, 'status', '--porcelain') === ' M note.txt' &&
    after.scopeId === target.scopeId && after.checkpointId !== target.checkpointId, '受控修改或检查点作用域错误');
  const request = randomUUID();
  await isolated.dispatch({ ...target, commandId: request });
  await isolated.until('等待真实回滚、后续检查点失效和磁盘恢复', p =>
    p.thread.rollbackRequestId === request && p.runs.some(row => row.id === edit.run.id && row.status === 'rolled_back') &&
    p.checkpoints.some(row => row.id === after.checkpointId && row.status === 'stale') &&
    terminal(isolated, edit.run, 'rolled_back'));
  const requested = isolated.sequence('checkpoint.rollback-requested', row => row.checkpointId === target.checkpointId);
  const restored = terminal(isolated, edit.run, 'rolled_back');
  check(requested < restored && digest(read(cwd, 'note.txt')) === before && git(cwd, 'status', '--porcelain') === '' &&
    branchIntact(), '回滚事件、文件摘要或 Worktree 分支不匹配');
  ctx.verifyShared();
  console.log(`  恢复请求 #${requested}，回滚完成 #${restored}，文件摘要、两处分支及原有修改均一致`);
}

export async function recovery(ctx) {
  const protectedPath = join(ctx.home, '.t3');
  const alias = join(ctx.dir, 'alias');
  mkdirSync(protectedPath);
  write(protectedPath, 'sample', nonce());
  symlinkSync(protectedPath, alias, 'junction');
  const state = () => JSON.stringify([statSync(protectedPath).mtimeMs, readdirSync(protectedPath),
    statSync(join(protectedPath, 'sample')).mtimeMs, read(protectedPath, 'sample')]);
  const original = state();
  for (const path of [protectedPath, alias]) {
    await rejectedStart(ctx, path);
    check(state() === original, '临时受保护目录发生变化');
  }
  console.log('  临时主目录下直接路径和链接均被拒绝，原始内容和修改时间一致');
  let previous;
  await engine(ctx, async session => {
    await rejectedStart(session, ctx.data);
    const model = await prepare(session, ['codex']);
    const thread = await openThread(session, model);
    const marker = nonce();
    previous = await ask(thread, model, `只回复 ${marker}，不要调用工具。`, '排斥竞争进程后核对原进程真实回复');
    check(previous.reply === marker, '重启前回复不符');
  });
  await engine(ctx, async session => {
    const thread = await watch(session, previous.p.thread.id);
    const { request, run } = previous;
    const sequence = await thread.dispatch(request.command);
    const p = await session.c.getThreadProjection({ threadId: thread.threadId });
    check(sequence === request.receipt && p.runs.length === 1 && p.runs[0].id === run.id && p.runs[0].status === 'completed' &&
      p.attempts.length === previous.p.attempts.length && answer(p, run) === previous.reply, '重放命令产生重复执行或丢失历史');
    console.log(`  重启后原回执 #${sequence} 和原始回复一致，运行及尝试数未增加`);
  });
}

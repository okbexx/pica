import { lazy, Suspense, useEffect, useRef, useState, useLayoutEffect, type ReactNode } from 'react';

import {
  LockKeyhole,
  Network,
  FileCode2,
  ArrowDown,
  Square,
  Check,
  Paperclip,
  ChevronRight,
  MessageSquarePlus,
} from 'lucide-react';
import { diagnostic, providerProblem } from './models.ts';
import { api, Icon, Logo, useDesk } from './ui.tsx';
import type { ThreadState } from './shared.ts';
import { Delivery } from './Git.tsx';
type Item = ThreadState['projection']['visibleTurnItems'][number]['item'];
type Message = ThreadState['messages'][number];
const Prose = lazy(() => import('./Markdown.tsx'));
function Text({ text }: { text: string }) {
  return (
    <Suspense fallback={<div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>}>
      <Prose text={text} />
    </Suspense>
  );
}
function Attachment({ file }: { file: Message['attachments'][number] }) {
  const [src, set] = useState('');
  const { report } = useDesk();
  useEffect(() => {
    if (file.type === 'image') api.getAttachmentImage({ attachmentId: file.id }).then(set).catch(report);
  }, [file.id]);
  return src ? (
    <img src={src} alt={file.name} />
  ) : (
    <small>
      <Paperclip />
      {file.name}
    </small>
  );
}
function Bubble({ message: m }: { message: Message }) {
  const { locale } = useDesk();
  const user = m.role === 'user';
  return (
    <article data-run={m.runId} className={'wb-message ' + m.role}>
      {!user && m.role === 'assistant' && (
        <header>
          <Logo />
          Pica{' '}
          <time>
            {new Date(m.createdAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
          </time>
        </header>
      )}
      {user ? (
        <div className="wb-user-text">
          {m.text.replace(/!?\[([^\]\n]*)\]\(t3-context:\/\/[^)]+\)/g, '$1')}
        </div>
      ) : (
        <Text text={m.text} />
      )}
      {m.attachments?.map((file) => (
        <Attachment key={file.id} file={file} />
      ))}
      {m.streaming && <i className="wb-cursor" />}
    </article>
  );
}
function ToolOutput({ item }: { item: Item }) {
  const { thread, t, report } = useDesk();
  const [full, show] = useState<Item>();
  const row = full ?? item;
  const body =
    row.type === 'command_execution'
      ? [row.input, row.output].filter(Boolean).join('\n')
      : row.type === 'file_search'
        ? row.pattern
        : row.type === 'web_search'
          ? row.patterns?.join(', ')
          : row.type === 'reasoning'
            ? row.text
            : row.type === 'dynamic_tool'
              ? [row.input, row.output]
                  .map((x) => (typeof x === 'string' ? x : JSON.stringify(x, null, 2)))
                  .filter(Boolean)
                  .join('\n')
              : '';
  return (
    <div>
      {row.title && <strong>{row.title}</strong>}
      {body && <pre>{body}</pre>}
      {'outputOmitted' in row && row.outputOmitted && (
        <button
          onClick={() =>
            api
              .getTurnItem({ threadId: thread.id, itemId: row.id, revision: row.updatedAt })
              .then((result) => {
                if (result.item) show(result.item);
              })
              .catch(report)
          }
        >
          {t('读取完整输出', 'Load output')}
        </button>
      )}
    </div>
  );
}
function Tools({ items }: { items: Item[] }) {
  const { t, preferences } = useDesk();
  return (
    <details className="wb-tools" open={preferences.toolDensity === 'expanded'}>
      <summary>{t(`${items.length} 项操作`, `${items.length} actions`)}</summary>
      {items.map((item) => (
        <ToolOutput key={item.id} item={item} />
      ))}
    </details>
  );
}
function Trace({ steps }: { steps: ThreadState['projection']['subagents'] }) {
  const { thread, openThread, shell, report, t } = useDesk();
  const [steering, steer] = useState<string>(),
    [sending, wait] = useState(false);
  const roles: Record<string, string> = {
    implementation: t('开发', 'Implementation'),
    review: t('复审', 'Review'),
    research: t('调研', 'Research'),
    test: t('验证', 'Test'),
    design: t('设计', 'Design'),
  };
  const statuses = {
    idle: t('空闲', 'Idle'),
    pending: t('待处理', 'Pending'),
    running: t('运行中', 'Running'),
    waiting: t('等待中', 'Waiting'),
    completed: t('已完成', 'Completed'),
    failed: t('失败', 'Failed'),
    cancelled: t('已取消', 'Cancelled'),
    interrupted: t('已中断', 'Interrupted'),
  };
  return (
    <details className="wb-trace">
      <summary>
        <Network />
        {t('协作', 'Team')} · {steps.length}
      </summary>
      {steps.map((s) => {
        const child = s.childThreadId;
        const target = shell.threads.find((x) => x.id === child);
        // 编排器在派单正文开头保留角色，历史步骤不能套用当前预设。
        const prefix =
          s.origin === 'app_owned' && /^Act as the (\w+) sub-agent for this task\.\n\n/.exec(s.prompt);
        const role = prefix && roles[prefix[1]!];
        const label = [role, s.title ?? (prefix ? s.prompt.slice(prefix[0].length) : s.prompt)]
          .filter(Boolean)
          .join(' · ');
        const effort = s.modelSelection?.options?.find((x) => /reason|effort|thinking/i.test(x.id))?.value;
        return (
          <div key={s.id}>
            {s.status === 'completed' ? (
              <Check />
            ) : (
              <i className={'wb-dot ' + (s.status === 'running' ? 'running' : '')} />
            )}
            {child ? <button onClick={() => openThread(child)}>{label}</button> : <span>{label}</span>}
            <small>{[s.modelSelection?.model ?? s.model, effort].filter(Boolean).join(' · ')}</small>
            <small className={s.status === 'failed' ? 'wb-error' : undefined}>
              {[statuses[s.status], s.progress].filter(Boolean).join(' · ')}
            </small>
            {target && s.status === 'running' && (
              <Icon title={t('插话', 'Steer')} onClick={() => steer(steering === s.id ? undefined : s.id)}>
                <MessageSquarePlus />
              </Icon>
            )}
            {(s.status === 'running' || s.status === 'waiting') && (
              <Icon
                title={t('中断', 'Stop')}
                onClick={() =>
                  api.interruptThreadTurn({ threadId: thread.id, subagentId: s.id }).catch(report)
                }
              >
                <Square />
              </Icon>
            )}
            {target && steering === s.id && s.status === 'running' && (
              <form
                className="wb-steer"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const text = String(new FormData(e.currentTarget).get('text')).trim();
                  if (!text || sending) return;
                  wait(true);
                  try {
                    const message = await api.composeMessage({ text });
                    await api.startThreadTurn({
                      threadId: target.id,
                      message,
                      dispatchMode: 'steer',
                      interactionMode: target.interactionMode,
                      runtimeMode: target.runtimeMode,
                      modelSelection: target.modelSelection,
                    });
                    steer(undefined);
                  } catch (error) {
                    report(error);
                  } finally {
                    wait(false);
                  }
                }}
              >
                <input name="text" required autoFocus placeholder={t('补充要求', 'Add instructions')} />
                <button disabled={sending}>{t('立即插话', 'Steer now')}</button>
              </form>
            )}
          </div>
        );
      })}
    </details>
  );
}
function Plan({ id }: { id: string }) {
  const { thread, state, report, t, online } = useDesk();
  const [busy, set] = useState(false);
  const threadId = thread.id;
  if (
    thread.activeRunId ||
    !state.projection.plans.some(
      (p) => p.id === id && p.kind === 'proposed_plan' && p.status === 'active' && p.threadId === threadId,
    )
  )
    return null;
  return (
    <div>
      <button
        className="primary"
        disabled={busy || !online}
        onClick={async () => {
          set(true);
          try {
            const message = await api.composeMessage({
              text: t('按已确认的方案实施。', 'Implement the approved plan.'),
            });
            await api.startThreadTurn({
              threadId,
              sourceProposedPlan: { threadId, planId: id },
              runtimeMode: thread.runtimeMode,
              interactionMode: 'default',
              message,
              dispatchMode: 'start',
            });
          } catch (e) {
            report(e);
            set(false);
          }
        }}
      >
        {t('确认并实施', 'Approve and implement')}
      </button>
    </div>
  );
}
function Failure({ message, runId, code }: { message: string; runId?: string | null; code?: string | null }) {
  const { state, config, settings, t, thread } = useDesk();
  const run = state.projection.runs.find((x) => x.id === runId);
  const id = run?.providerInstanceId ?? thread.modelSelection.instanceId;
  const provider = config.providers.find((p) => p.instanceId === id);
  const generic =
    !message ||
    /^(?:Provider turn failed\.?|The provider (?:could not start|session could not be opened)|模型服务未完成本次请求)/i.test(
      message,
    );
  const problem = provider && providerProblem(provider, t);
  const reason =
    generic && provider && problem
      ? (provider.unavailableReason ?? provider.message ?? problem)
      : generic
        ? t(
            '模型服务未完成请求，请检查登录、模型权限和连接后重试。',
            'Check sign-in, model access and connectivity, then retry.',
          )
        : message;
  return (
    <div className="wb-issue" data-run={runId}>
      <strong>{provider?.displayName ?? id}</strong>
      <span>
        {diagnostic(reason)}
        {code && !reason.includes(code) ? ` (${diagnostic(code)})` : ''}
      </span>
      <button onClick={settings}>{t('模型与 Provider', 'Models & providers')} ↗</button>
    </div>
  );
}
function Timeline() {
  const { state, show, t, thread, cwd } = useDesk();
  const { projection: p, messages } = state;
  const byId = new Map(messages.map((x) => [x.id, x]));
  const queued = new Set(state.queue.queuedRuns.map((q) => q.messageId));
  const rows: ReactNode[] = [];
  let tools: Item[] = [];
  function flush() {
    if (tools.length) rows.push(<Tools key={tools[0]!.id} items={tools} />);
    tools = [];
  }
  const groups = Map.groupBy(p.subagents, (s) => s.runId);
  const seen = new Set<string>();
  for (const { item } of p.visibleTurnItems) {
    if (
      item.type === 'command_execution' ||
      item.type === 'web_search' ||
      item.type === 'file_search' ||
      item.type === 'reasoning' ||
      item.type === 'dynamic_tool'
    ) {
      tools.push(item);
      continue;
    }
    flush();
    if (item.type === 'assistant_message' || item.type === 'user_message') {
      const m = byId.get(item.messageId);
      if (!m || queued.has(m.id)) continue;
      seen.add(m.id);
      rows.push(<Bubble key={item.id} message={m} />);
      if (item.type === 'user_message' && groups.has(item.runId)) {
        rows.push(<Trace key={'trace' + item.id} steps={groups.get(item.runId)!} />);
        groups.delete(item.runId);
      }
    }
    if (item.type === 'file_change')
      rows.push(
        <button className="wb-file" key={item.id} onClick={() => show('diff')}>
          <FileCode2 />
          <span>
            {item.fileName.startsWith(`${cwd}/`) ? item.fileName.slice(cwd.length + 1) : item.fileName}
          </span>
          {item.additions !== undefined && `+${item.additions}`}{' '}
          <small>{item.deletions !== undefined && `−${item.deletions}`}</small>
          <ChevronRight />
        </button>,
      );
    if (item.type === 'proposed_plan')
      rows.push(
        <section key={item.id}>
          <Text text={item.markdown} />
          {!item.streaming && <Plan id={item.planId} />}
        </section>,
      );
    if (item.type === 'error')
      rows.push(
        <Failure key={item.id} message={item.failure.message} runId={item.runId} code={item.failure.code} />,
      );
    if (item.type === 'system_notice') rows.push(<small key={item.id}>{diagnostic(item.message)}</small>);
  }
  flush();
  for (const m of messages)
    if (!seen.has(m.id) && !queued.has(m.id)) rows.push(<Bubble key={m.id} message={m} />);
  for (const [id, steps] of groups) rows.push(<Trace key={'group' + id} steps={steps} />);
  return (
    <>
      {rows}
      {thread.lastError &&
        !p.visibleTurnItems.some(
          ({ item }) => item.type === 'error' && item.runId === thread.latestRunId,
        ) && <Failure message={thread.lastError} runId={thread.latestRunId} />}
      {!!state.queue.activeRun && <span className="wb-progress">{t('进行中', 'Working')}</span>}
    </>
  );
}
function Guard({
  children,
  send,
}: {
  children: ReactNode;
  send: (form: HTMLFormElement, action: string) => Promise<unknown>;
}) {
  const [busy, set] = useState(false);
  const { report, online } = useDesk();
  return (
    <form
      className="wb-guard"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || !online) return;
        const form = e.currentTarget;
        set(true);
        send(form, (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? '').catch((e) => {
          set(false);
          report(e);
        });
      }}
    >
      <fieldset disabled={!online || busy}>{children}</fieldset>
    </form>
  );
}
function approvalCommand(p: ThreadState['projection'], threadId: string, requestId: string) {
  const request = p.turnItems.findLast(
    (x) => x.threadId === threadId && x.type === 'approval_request' && x.requestId === requestId,
  );
  if (!request?.nodeId) return;
  const parent = p.nodes.find((x) => x.threadId === threadId && x.id === request.nodeId)?.parentNodeId;
  if (!parent) return;
  const item = p.turnItems.findLast(
    (x) => x.threadId === threadId && x.nodeId === parent && x.type === 'command_execution',
  );
  if (item?.type === 'command_execution') return item.input;
}
function Requests() {
  const { state, thread, t, preferences } = useDesk();
  const threadId = thread.id;
  const valid = (id: string) =>
    state.projection.runtimeRequests.some(
      (x) => x.id === id && x.status === 'pending' && x.responseCapability.type !== 'not_resumable',
    );
  return (
    <>
      {state.requests.approvals
        .filter((x) => valid(x.requestId) && x.responseCapability === 'live')
        .map((req) => {
          const options = req.options ?? [
            { label: t('拒绝', 'Decline'), decision: 'decline' as const },
            { label: t('仅本次允许', 'Allow once'), decision: 'accept' as const },
          ];
          const command = approvalCommand(state.projection, threadId, req.requestId);
          const labels: Record<string, string> = {
            Cancel: '取消',
            Decline: '拒绝',
            Deny: '拒绝',
            Approve: '仅本次允许',
            'Allow once': '仅本次允许',
          };
          const translated = ({ decision, label }: (typeof options)[number]) => {
            if (decision === 'acceptAlways') {
              const scope = t('始终允许', 'Always allow');
              return label === 'Always allow' ? scope : `${scope} · ${label}`;
            }
            if (decision === 'acceptForSession') {
              if (label === 'Allow for this thread') return t('此线程内允许', label);
              if (label === 'Always allow this session') return t('本次会话始终允许', label);
              if (label === 'Allow all edits this session') return t('本次会话允许所有编辑', label);
              const scoped = label
                .replace(/^Allow every (.+) request this session$/, '本次会话允许所有 $1 请求')
                .replace(/^Allow (.+) this session$/, '本次会话允许 $1');
              return scoped === label
                ? `${t('本次会话允许', 'Allow for this session')} · ${label}`
                : t(scoped, label);
            }
            return t(
              Object.hasOwn(labels, label) ? labels[label]! : label,
              label === 'Approve' ? 'Allow once' : label,
            );
          };
          const extra = options.filter((x) => x.decision !== 'decline' && x.decision !== 'accept');
          const button = (x: (typeof options)[number]) => (
            <button key={x.decision} value={x.decision} className={x.decision === 'accept' ? 'primary' : ''}>
              {translated(x)}
              {'warning' in x && x.warning && <small>{x.warning}</small>}
            </button>
          );
          return (
            <Guard
              key={req.requestId}
              send={async (_, value) => {
                const option = options.find((x) => x.decision === value);
                if (!option) throw Error(t('请选择操作', 'Choose an action'));
                if (
                  preferences.confirmRiskyActions &&
                  option.decision === 'acceptAlways' &&
                  !confirm(translated(option))
                )
                  throw Error(t('已取消', 'Cancelled'));
                await api.respondToThreadApproval({
                  threadId,
                  requestId: req.requestId,
                  decision: option.decision,
                });
              }}
            >
              <strong>
                <LockKeyhole />
                {req.appName ??
                  (req.requestKind === 'mcp-elicitation'
                    ? t('MCP 授权', 'MCP approval')
                    : t('需确认执行', 'Approval required'))}
              </strong>
              {command && (
                <pre className="wb-command">
                  <code>{command}</code>
                </pre>
              )}
              {req.detail && req.detail !== command && <pre>{req.detail}</pre>}
              <footer>
                {!!extra.length && (
                  <details>
                    <summary>{t('更多操作', 'More actions')}</summary>
                    {extra.map(button)}
                  </details>
                )}
                {options.filter((x) => x.decision === 'decline' || x.decision === 'accept').map(button)}
              </footer>
            </Guard>
          );
        })}
      {state.requests.userInputs
        .filter((x) => valid(x.requestId))
        .map((req) => (
          <Guard
            key={req.requestId}
            send={async (form, action) => {
              const requestId = req.requestId;
              if (action === 'dismiss') return api.dismissThreadUserInput({ threadId, requestId });
              const data = new FormData(form),
                answers: Record<string, unknown> = {};
              for (const [i, q] of req.questions.entries()) {
                const custom = String(data.get('text' + i) ?? '').trim(),
                  values = data.getAll('choice' + i);
                if (custom) {
                  if (!q.multiSelect) values.length = 0;
                  values.push(custom);
                }
                if (!values.length && q.required !== false) throw Error(q.question);
                answers[q.id] = q.multiSelect ? values : (values[0] ?? '');
              }
              return api.respondToThreadUserInput({ threadId, requestId, answers });
            }}
          >
            {req.questions.map((q, i) => (
              <section key={q.id}>
                <strong>{q.question}</strong>
                {q.options.map((o) => (
                  <label key={o.value ?? o.label} title={o.description}>
                    <input
                      type={q.multiSelect ? 'checkbox' : 'radio'}
                      name={'choice' + i}
                      value={o.value ?? o.label}
                    />
                    {o.label}
                  </label>
                ))}
                {(q.allowCustomAnswer !== false || !q.options.length) && (
                  <input
                    name={'text' + i}
                    defaultValue={q.initialAnswer}
                    placeholder={t('输入回答', 'Your answer')}
                  />
                )}
              </section>
            ))}
            <footer>
              <button className="primary">{t('提交', 'Submit')}</button>
              {req.dismissible && <button value="dismiss">{t('跳过', 'Skip')}</button>}
            </footer>
          </Guard>
        ))}
      {state.secrets
        .filter((s) => s.display.kind === 'pending' && s.item.threadId === threadId)
        .map(({ item }) => (
          <Guard
            key={item.id}
            send={async (form, action) => {
              const input = form.querySelector('input')!;
              const secret = input.value;
              input.value = '';
              await api.answerSecret({
                threadId,
                turnItemId: item.id,
                answer: action === 'decline' ? { type: 'decline' } : { type: 'save', secret },
              });
            }}
          >
            <strong>
              <LockKeyhole />
              {item.label}
            </strong>
            <p>{item.reason}</p>
            <input type="password" required autoComplete="new-password" placeholder={item.placeholder} />
            <footer>
              <button value="save" className="primary">
                {t('安全提交', 'Submit securely')}
              </button>
              <button formNoValidate value="decline">
                {t('拒绝', 'Decline')}
              </button>
            </footer>
          </Guard>
        ))}
    </>
  );
}
export function Conversation({children}: {children: ReactNode}) {
  const { state, thread, t, locateRun, located } = useDesk();
  const scroll = useRef<HTMLDivElement>(null),
    [pinned, pin] = useState(true);
  const bottom = () => {
    const el = scroll.current!;
    el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(() => {
    if (!pinned || locateRun) return;
    const o = new ResizeObserver(bottom);
    o.observe(scroll.current!.firstElementChild!);
    bottom();
    return () => o.disconnect();
  }, [pinned, locateRun]);
  useLayoutEffect(() => {
    if (!locateRun) return;
    const anchor = scroll.current?.querySelector(`[data-run="${CSS.escape(locateRun)}"]`);
    if (!anchor) return;
    pin(false);
    anchor.scrollIntoView({ block: 'start' });
    anchor.animate([{ backgroundColor: 'var(--selected)' }, { backgroundColor: 'transparent' }], 1400);
    located();
  }, [state, locateRun]);
  const last = state.messages.findLast((x) => x.role === 'assistant' && !x.streaming);
  return (
    <div className="wb-feed">
      {!thread.latestRunId && !state.messages.length && !state.projection.visibleTurnItems.length && children}
      <div
        ref={scroll}
        className="wb-scroller"
        onScroll={(e) => {
          const el = e.currentTarget;
          pin(el.scrollHeight - el.scrollTop - el.clientHeight < 65);
        }}
      >
        <div className="wb-timeline">
          <Timeline />
          <Requests />
          {!thread.archivedAt &&
            last &&
            last.runId === thread.latestRunId &&
            thread.status === 'completed' &&
            !thread.hasActionableProposedPlan && <Delivery conclusion={last.text} />}
        </div>
      </div>
      {!pinned && (
        <Icon title={t('回到底部', 'Latest')} onClick={bottom}>
          <ArrowDown />
        </Icon>
      )}
    </div>
  );
}

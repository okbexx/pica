import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronRight, Clock3, Folder, Search, X } from 'lucide-react';
import type { Project, Thread, OutboxItem } from '@pica/companion-client';
import { client, localize, Sheet, time, useApp, type Translate } from './common.tsx';

function status(thread: Thread, t: Translate) {
  const labels: Record<string, string> = {
    idle: '',
    preparing: t('准备中', 'Preparing'),
    starting: t('启动中', 'Starting'),
    running: t('运行中', 'Running'),
    waiting: t('等待中', 'Waiting'),
    queued: t('排队中', 'Queued'),
    completed: t('已完成', 'Completed'),
    interrupted: t('已中断', 'Interrupted'),
    cancelled: t('已取消', 'Cancelled'),
    failed: t('未完成', 'Failed'),
    rolled_back: t('已回滚', 'Rolled back'),
  };
  return thread.hasReview ? <b>●  {t('待验收', 'Review')}</b> : labels[thread.status];
}
export function Composer({
  placeholder,
  submit,
  projects,
}: {
  placeholder: string;
  submit: (text: string, id: string) => Promise<string>;
  projects?: Project[];
}) {
  const { t, busy, run } = useApp();
  const [text, write] = useState(''),
    [target, pick] = useState(projects?.[0]?.id);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = input.current!;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);
  const selected = projects?.find((p) => p.id === target);
  return (
    <footer>
      <form
        className={projects ? 'dispatch' : 'compose'}
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || busy || (projects && !selected)) return;
          void run(async () => {
            await submit(text.trim(), selected?.id ?? '');
            write('');
          });
        }}
      >
        {projects && (
          <label>
            <Folder size={15} />
            <select
              value={selected?.id ?? ''}
              disabled={busy}
              aria-label={t('派活项目', 'Task project')}
              onChange={(e) => pick(e.target.value)}
            >
              {!selected && <option value="">{t('选择项目', 'Choose a project')}</option>}
              {projects.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div>
          <textarea
            ref={input}
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            rows={1}
            maxLength={8000}
            value={text}
            readOnly={busy}
            aria-label={placeholder}
            placeholder={placeholder}
            onChange={(e) => write(e.target.value)}
          />
          <button
            type="submit"
            aria-label={t('发送', 'Send')}
            disabled={busy || !text.trim() || (!!projects && !selected)}
          >
            <ArrowUp />
          </button>
        </div>
      </form>
    </footer>
  );
}
function Receipt({ item, full = false }: { item: OutboxItem; full?: boolean }) {
  const { t } = useApp();
  const labels = {
    dispatch: t('派活', 'Task'),
    reply: t('回复', 'Reply'),
    comment: t('意见', 'Comment'),
    accept: t('通过', 'Accept'),
    reject: t('打回', 'Changes requested'),
    deliver: t('交付', 'Delivery'),
  };
  const steps = {
    submitted: t('已提交', 'Submitted'),
    delivered: t('已送达', 'Delivered'),
    executed: t('已执行', 'Executed'),
  };
  return (
    <div className="receipt">
      <div>
        <Clock3 size={16} />
        <span>
          {labels[item.kind]} ·{' '}
          {full ? new Date(item.createdAt).toLocaleString(t('zh-CN', 'en')) : time(item.createdAt, t)}
        </span>
        <ChevronRight size={15} />
      </div>
      {item.text && <p className={full ? '' : 'trim'}>{item.text}</p>}
      {item.status === 'rejected' ? (
        <small className="danger">{t('未获确认', 'Not confirmed')}</small>
      ) : (
        <small className="steps">
          {Object.entries(steps).map(([key, label]) => (
            <span key={key} aria-current={key === item.status ? 'step' : undefined}>
              {label}
            </span>
          ))}
        </small>
      )}
      {item.reason && <small>{localize(item.reason, t)}</small>}
    </div>
  );
}
export function Latest({ items }: { items: OutboxItem[] }) {
  const { show } = useApp();
  const latest = items[0];
  return latest ? (
    <button className="latest" onClick={() => show('receipts')}>
      <Receipt item={latest} />
    </button>
  ) : null;
}
export function Receipts({ open }: { open: (projectId: string, threadId: string) => void }) {
  const {
    t,
    state: { outbox, projects },
  } = useApp();
  return (
    <Sheet title={t('发送记录', 'Sent requests')}>
      {outbox.map((item) => {
        const project = projects.find((p) => p.id === item.projectId);
        const thread = project?.threads.find((v) => v.id === item.threadId);
        return (
          <button
            className="history"
            key={item.id}
            disabled={!thread}
            onClick={() => thread && open(item.projectId, thread.id)}
          >
            <strong>{[project?.title, thread?.title].filter(Boolean).join(' / ')}</strong>
            <Receipt item={item} full />
          </button>
        );
      })}
    </Sheet>
  );
}
export function Projects({
  project,
  open,
  query,
  search,
}: {
  project: Project | undefined;
  open: (projectId: string, threadId?: string) => void;
  query: string | null;
  search: (v: string | null) => void;
}) {
  const { state, t, run } = useApp();
  const matches = (value: string) => value.toLowerCase().includes(query?.trim().toLowerCase() ?? '');
  const projects = state.projects.filter((p) => matches(p.title) || p.threads.some((v) => matches(v.title)));
  const threads = project?.threads.filter((v) => matches(v.title) || matches(v.preview));
  const targets = (project ? [project] : state.projects).filter(
    (p) => p.canDispatch && state.permissions.includes('dispatch'),
  );
  const latest = useRef<HTMLDivElement>(null);
  const [submitted, track] = useState('');
  useLayoutEffect(() => {
    if (submitted) latest.current?.scrollIntoView({ block: 'nearest' });
  }, [submitted]);
  const empty = project ? !threads?.length : !projects.length;
  return (
    <>
      <main data-searching={query !== null}>
        <div className="heading">
          {query === null ? (
            <>
              <h1>{project ? t('对话', 'Threads') : t('项目', 'Projects')}</h1>
              <button aria-label={t('搜索', 'Search')} onClick={() => search('')}>
                <Search />
              </button>
            </>
          ) : (
            <>
              <input
                type="search"
                autoFocus
                placeholder={t('搜索', 'Search')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <button aria-label={t('关闭', 'Close')} onClick={() => search(null)}>
                <X />
              </button>
            </>
          )}
        </div>
        {empty && (
          <div className="empty">
            {query
              ? t('没有匹配结果', 'No matches')
              : project
                ? t('还没有对话', 'No threads yet')
                : state.syncing
                  ? t('同步中…', 'Syncing…')
                  : t('还没有可查看的项目', 'No projects available yet')}
            {!query && !state.syncing && (
              <button onClick={() => run(client.refresh)}>{t('刷新', 'Refresh')}</button>
            )}
          </div>
        )}
        {project
          ? threads?.map((thread) => (
              <button className="thread" key={thread.id} onClick={() => open(project.id, thread.id)}>
                <div>
                  <strong>{thread.title}</strong>
                  <small>{status(thread, t)}</small>
                </div>
                {thread.preview && <p className="trim">{thread.preview}</p>}
              </button>
            ))
          : projects.map((p) => {
              const latest = p.threads.find((v) => v.hasReview) ?? p.threads[0];
              return (
                <button className="project" key={p.id} onClick={() => open(p.id)}>
                  <div>
                    <Folder size={18} />
                    <strong>{p.title}</strong>
                    <ChevronRight size={16} />
                  </div>
                  {latest && (
                    <div>
                      <span>{latest.title}</span>
                      <small>{status(latest, t)}</small>
                    </div>
                  )}
                </button>
              );
            })}
        {query === null && (
          <div ref={latest}>
            <Latest items={project ? state.outbox.filter((i) => i.projectId === project.id) : state.outbox} />
          </div>
        )}
      </main>
      {targets.length > 0 && (
        <Composer
          projects={targets}
          placeholder={t('给项目派个任务…', 'Start a task…')}
          submit={async (text, id) => {
            const actionId = await client.dispatch(id, text);
            track(actionId);
            return actionId;
          }}
        />
      )}
    </>
  );
}

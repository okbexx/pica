import { MenuItem } from './ui/Controls.tsx';
import { useState, useEffect } from 'react';
import {
  ChevronDown,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  GitPullRequestCreate,
  Check,
  RefreshCw,
} from 'lucide-react';
import { api, Dialog, Icon, Menu, uid, useDesk, effective } from './ui.tsx';
import type { DeliveryAction, ProductOutput, EventOf } from './shared.ts';
type Status = Extract<EventOf<'subscribeVcsStatus'>, { _tag: 'snapshot' }>['local'];
export function useRepo(cwd: string | undefined, report: (e: unknown) => void) {
  const [result, set] = useState<{ cwd: string; local: Status }>();
  useEffect(() => {
    if (cwd)
      return api.subscribeVcsStatus(
        { cwd, includeRemote: false },
        (e) => {
          if ('local' in e) set({ cwd, local: e.local });
        },
        report,
      );
  }, [cwd, report]);
  return result?.cwd === cwd ? result?.local : undefined;
}
export function Delivery({ conclusion }: { conclusion?: string }) {
  const { thread, project, cwd, t, report, notify, show, online, repo } = useDesk();
  const projectId = project.id,
    threadId = thread.id;
  const [data, set] = useState<ProductOutput['delivery']>(),
    [choice, choose] = useState<DeliveryAction>(),
    [progress, stage] = useState('');
  const allowed: DeliveryAction[] = ['commit', 'push', 'pull-request', 'merge'];
  if (conclusion) allowed.push('save');
  const input = { projectId, threadId, allowed };

  useEffect(() => {
    let current = true;
    if (online && !choice)
      api.product
        .delivery(input)
        .then((snapshot) => {
          if (!current) return;
          set(snapshot);
        })
        .catch(report);
    return () => {
      current = false;
    };
  }, [repo, threadId, online, choice, projectId, cwd]);
  useEffect(() => {
    if (!online) {
      choose(undefined);
      set(undefined);
    }
  }, [online]);
  if (!data) return null;
  const actions = data.actions;
  const publication = choice === 'push' ? data.push : choice === 'pull-request' ? data.pullRequest : null;
  const main = actions.find((x) => x === data.recommended) ?? actions[0];
  if (!main) return null;
  const names = {
    commit: t('提交改动', 'Commit changes'),
    push: t('推送分支', 'Push branch'),
    'pull-request': t('创建 PR', 'Create PR'),
    save: t('保存结论', 'Save conclusion'),
    merge: t('本地合并', 'Merge locally'),
  };
  async function execute(action: DeliveryAction, message: string) {
    if (!data || progress) return;
    stage(t('核对目标…', 'Checking target…'));
    try {
      if (action === 'merge' && data?.merge) {
        const result = await api.product.mergeLocal({ ...input, expected: data.merge });
        notify(`${result.source} → ${result.target} · ${result.commit.slice(0, 8)}`);
        const refs = await api.listRefs({ cwd });
        const targetPath = refs.refs.find((r) => !r.isRemote && r.name === result.target)?.worktreePath;
        await Promise.all(
          [...new Set([cwd, targetPath ?? project.workspaceRoot])].map((cwd) => api.refreshStatus({ cwd })),
        );
        return;
      }
      if (action === 'push' || action === 'pull-request') {
        const result =
          action === 'push'
            ? await api.product.publish({ ...input, action, expected: data.push! })
            : await api.product.publish({ ...input, action, expected: data.pullRequest! });
        const outcomes = {
          created: t('已创建 PR', 'Pull request created'),
          opened_existing: t('已关联现有 PR', 'Existing pull request linked'),
          pushed: t('已推送', 'Pushed'),
          skipped_up_to_date: t('远端已是最新', 'Already up to date'),
          skipped_not_requested: t('已跳过', 'Skipped'),
        };
        notify(
          outcomes[action === 'push' ? result.push : result.pullRequest] +
            (result.number ? ` #${result.number}` : ''),
        );
        await api.refreshStatus({ cwd });
        return;
      }
      const snapshot = await api.product.delivery(input);
      if (!snapshot.actions.includes(action) || snapshot.branch !== data?.branch)
        throw Error(t('仓库已变化，请重新选择', 'Repository changed. Review the target again.'));
      if (action === 'commit' && !message) throw Error(t('请填写提交说明', 'Enter a commit message'));
      if (action === 'save' && conclusion) {
        await api.product.edit({
          projectId,
          action: { type: 'decision.add', id: uid(), subject: thread.title, verdict: conclusion },
        });
        notify(t('结论已保存', 'Conclusion saved'));
      } else if (action === 'commit') {
        await new Promise<void>((resolve, reject) => {
          api.runStackedAction(
            {
              cwd,
              projectId,
              threadId,
              actionId: uid(),
              action: 'commit',
              ...(message ? { commitMessage: message } : {}),
            },
            (e) => {
              if (e.kind === 'phase_started') stage(e.label);
              if (e.kind === 'action_failed') reject(Error(e.message));
              if (e.kind === 'action_finished') {
                notify(e.result.toast.title);
                resolve();
              }
            },
            reject,
            () => reject(Error(t('请核对仓库状态', 'Check repository status'))),
          );
        });
      }
      choose(undefined);
    } catch (e) {
      report(e);
    } finally {
      if (action === 'merge' || action === 'push' || action === 'pull-request') {
        set(undefined);
        choose(undefined);
      }
      stage('');
    }
  }
  return (
    <div className="wb-delivery">
      <div>
        <button className="primary" onClick={() => choose(main)}>
          {main === 'pull-request' ? <GitPullRequestCreate /> : <GitCommitHorizontal />}
          {names[main]}
        </button>
        {actions.length > 1 && (
          <Menu label={t('其他交付方式', 'Other actions')} trigger={<ChevronDown />} styleName="primary">
            {actions
              .filter((x) => x !== main)
              .map((x) => (
                <MenuItem key={x} onClick={() => choose(x)}>
                  {names[x]}
                </MenuItem>
              ))}
          </Menu>
        )}
      </div>
      {conclusion && data.isRepo && (
        <button onClick={() => show('diff')}>{t('查看 Diff ↗', 'View diff ↗')}</button>
      )}
      {choice && (
        <Dialog
          title={names[choice]}
          close={() => {
            if (!progress) choose(undefined);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void execute(choice, String(new FormData(e.currentTarget).get('message') ?? '').trim());
            }}
          >
            {choice === 'merge' && data.merge ? (
              <div className="wb-merge">
                <strong>{project.title}</strong>
                <code>
                  <span>{t('来源', 'From')}</span>
                  <b>{data.merge.source}</b>
                  <small>{data.merge.sourceCommit.slice(0, 8)}</small>
                  <span>{t('合入', 'Into')}</span>
                  <b>{data.merge.target}</b>
                  <small>{data.merge.targetCommit.slice(0, 8)}</small>
                </code>
              </div>
            ) : publication ? (
              <div className="wb-merge">
                <strong>{project.title}</strong>
                <code>
                  <span>{t('来源', 'From')}</span>
                  <b>{publication.source}</b>
                  <small>{publication.sourceCommit.slice(0, 8)}</small>
                  <span>{t('推送至', 'Push to')}</span>
                  <b>
                    {publication.remote}/{publication.target}
                  </b>
                  <small>{publication.targetCommit?.slice(0, 8) ?? t('未知', 'Unknown')}</small>
                  {choice === 'pull-request' && data.pullRequest && (
                    <>
                      <span>
                        {data.pullRequest.provider} · {t('基线', 'Base')}
                      </span>
                      <b>
                        {data.pullRequest.baseRemote}/{data.pullRequest.base}
                      </b>
                      <small>{data.pullRequest.baseCommit.slice(0, 8)}</small>
                    </>
                  )}
                </code>
              </div>
            ) : (
              <strong>
                {project.title} / {choice === 'save' ? thread.title : data.branch}
              </strong>
            )}
            {choice === 'commit' && (
              <textarea name="message" required placeholder={t('提交说明', 'Commit message')} />
            )}
            {choice === 'save' && <p>{conclusion}</p>}
            <button disabled={!!progress || !online} className="primary">
              {progress || (choice === 'merge' ? t('确认本地合并', 'Confirm local merge') : names[choice])}
            </button>
          </form>
        </Dialog>
      )}
    </div>
  );
}
type PullRequest = Awaited<ReturnType<typeof api.pullRequestDetail>> & { host: string };
function PullRequestView({
  detail: p,
  close,
  refresh,
}: {
  detail: PullRequest;
  close: () => void;
  refresh: () => void;
}) {
  const { thread, project, config, repo, t, report, notify } = useDesk(),
    [busy, wait] = useState(false);
  const ref = {
    projectId: project.id,
    host: p.host,
    repository: p.repository,
    number: p.number,
    allowStale: false,
  };

  const preferred = effective(config, project).pullRequestMergeMethod;
  const canMerge = (pr: Awaited<ReturnType<typeof api.pullRequestDetail>>) =>
    pr.state === 'open' &&
    !pr.isDraft &&
    pr.viewerPermissions.actions.includes('merge') &&
    pr.mergeability === 'mergeable' &&
    pr.headBranch === repo?.refName &&
    !!pr.headSha &&
    (!preferred || pr.mergeCapabilities[preferred]);
  async function run(fn: () => Promise<unknown>) {
    wait(true);
    try {
      await fn();
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  const linked = thread.pullRequests?.some((x) => x.url === p.url && x.source !== 'stack-dismissed');
  return (
    <Dialog title={p.repository + ' #' + p.number} close={close}>
      <fieldset className="wb-git" disabled={busy}>
        <button className="wb-link" onClick={() => api.desktop.openExternal(p.url).catch(report)}>{p.title} ↗</button>
        <small>
          {p.headBranch} → {p.baseBranch} · +{p.additions} −{p.deletions}
        </small>
        {p.body && <p>{p.body}</p>}
        {p.checks.map((check, i) => (
          <small key={i}>
            {check.name} · {check.status}
          </small>
        ))}
        {!linked && (
          <button
            className="wb-result"
            onClick={() =>
              run(async () => {
                await api.linkThreadPullRequest({
                  threadId: thread.id,
                  number: p.number,
                  repository: p.repository,
                  host: p.host,
                  url: p.url,
                  source: 'manual',
                });
                notify(t('已关联 PR', 'Pull request linked'));
                close();
              })
            }
          >
            {t('关联到当前线程', 'Link to current thread')}
          </button>
        )}
        {p.viewerPermissions.comment && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                body = String(new FormData(form).get('body') ?? '').trim();
              if (body)
                run(async () => {
                  await api.pullRequestComment({ ...ref, body });
                  form.reset();
                  notify(t('已发布评论', 'Comment posted'));
                });
            }}
          >
            <textarea required name="body" placeholder={t('评论', 'Comment')} />
            <button>{t('发布', 'Post')}</button>
          </form>
        )}
        {canMerge(p) && (
          <button
            className="primary"
            onClick={() =>
              run(async () => {
                if (
                  !confirm(
                    t('合并此 PR？', 'Merge this PR?') +
                      ' ' +
                      p.repository +
                      ' #' +
                      p.number +
                      ' · ' +
                      p.headBranch +
                      ' → ' +
                      p.baseBranch +
                      (preferred ? ' · ' + preferred : ''),
                  )
                )
                  return;
                const latest = await api.pullRequestDetail(ref);
                if (!canMerge(latest) || latest.headSha !== p.headSha || latest.baseBranch !== p.baseBranch) {
                  refresh();
                  throw Error(t('PR 已变化，请重新核对', 'PR changed. Review it again.'));
                }
                await api.pullRequestRunAction({
                  ...ref,
                  action: 'merge',
                  ...(preferred ? { mergeMethod: preferred } : {}),
                });
                refresh();
              })
            }
          >
            {t('合并到', 'Merge into')} {p.baseBranch}
          </button>
        )}
      </fieldset>
    </Dialog>
  );
}
export function GitDialog({ close, newThread }: { close: () => void; newThread: () => void }) {
  const { cwd, thread, project, t, report, notify } = useDesk();
  const [refs, set] = useState<Awaited<ReturnType<typeof api.listRefs>>>(),
    [prs, list] = useState<Awaited<ReturnType<typeof api.listPullRequests>>>(),
    [busy, wait] = useState(false);
  const threadId = thread.id;
  const [detail, inspect] = useState<PullRequest>();
  function refresh() {
    return api.listRefs({ cwd }).then(set);
  }
  useEffect(() => {
    refresh().catch(report);
  }, [cwd]);
  async function run(job: () => Promise<unknown>) {
    wait(true);
    try {
      await job();
      await refresh();
      await api.refreshStatus({ cwd });
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title={thread.worktreePath ? 'Git · Worktree' : 'Git'} close={close}>
      {detail && (
        <PullRequestView
          detail={detail}
          close={() => inspect(undefined)}
          refresh={() =>
            run(() =>
              api
                .pullRequestDetail({
                  projectId: project.id,
                  host: detail.host,
                  repository: detail.repository,
                  number: detail.number,
                  allowStale: false,
                })
                .then((x) => inspect({ ...x, host: detail.host })),
            )
          }
        />
      )}
      <fieldset disabled={busy} className="wb-git">
        {refs && !refs.isRepo ? (
          <button className="primary" onClick={() => run(() => api.initGit({ cwd }))}>
            {t('初始化仓库', 'Initialize repository')}
          </button>
        ) : (
          refs && (
            <>
              <Delivery />
              <div className="wb-git-head">
                <GitBranch />
                {refs.refs.find((r) => r.current)?.name ?? 'HEAD'}
                <div className="wb-flex" />
                <button onClick={newThread}>{t('新工作树', 'New worktree')}</button>
                {refs.hasPrimaryRemote && (
                  <>
                    <button
                      onClick={() =>
                        run(() =>
                          api
                            .pull({ cwd })
                            .then((r) =>
                              notify(
                                r.status === 'pulled' ? t('已拉取', 'Pulled') : t('已是最新', 'Up to date'),
                              ),
                            ),
                        )
                      }
                    >
                      {t('拉取', 'Pull')}
                    </button>
                    <button
                      onClick={() =>
                        run(() => api.listPullRequests({ projectId: project.id, state: 'open' }).then(list))
                      }
                    >
                      <GitPullRequest /> PR
                    </button>
                  </>
                )}
                <Icon title={t('刷新', 'Refresh')} onClick={() => run(refresh)}>
                  <RefreshCw />
                </Icon>
              </div>
              {prs && (
                <section>
                  {prs.errors.map((x) => (
                    <p className="wb-error" key={x.projectId}>
                      {x.message}
                    </p>
                  ))}
                  {!prs.entries.length && !prs.errors.length && (
                    <small>{t('没有打开的 PR', 'No open pull requests')}</small>
                  )}
                  {prs.entries.map((p) => (
                    <button
                      className="wb-result"
                      key={p.url}
                      onClick={() =>
                        run(() =>
                          api
                            .pullRequestDetail({
                              projectId: p.projectId,
                              host: p.host,
                              repository: p.repository,
                              number: p.number,
                              allowStale: false,
                            })
                            .then((x) => inspect({ ...x, host: p.host })),
                        )
                      }
                    >
                      #{p.number} {p.title}
                      <small>
                        {p.headBranch} → {p.baseBranch}
                      </small>
                    </button>
                  ))}
                </section>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const refName = String(new FormData(e.currentTarget).get('branch')).trim();
                  if (refName) run(() => api.createRef({ cwd, refName, switchRef: true }));
                }}
              >
                <input required name="branch" placeholder={t('新分支名', 'New branch name')} />
                <button>{t('创建并切换', 'Create and switch')}</button>
              </form>
              {refs.refs.map((r) => (
                <button
                  className="wb-row"
                  disabled={r.current || !!r.worktreePath}
                  key={r.name}
                  onClick={() => run(() => api.switchRef({ cwd, refName: r.name }))}
                >
                  {r.current ? <Check /> : <GitBranch />}
                  <span>{r.name}</span>
                  {r.worktreePath && !r.current && <small>Worktree</small>}
                </button>
              ))}
            </>
          )
        )}
      </fieldset>
    </Dialog>
  );
}

import { Combobox } from '../ui/Select.tsx';
import { useState, useEffect, type FormEvent } from 'react';
import { X, ArrowUpRight } from 'lucide-react';
import { Icon, uid } from '../ui.tsx';
import { Rewind } from '../Rewind.tsx';
import type { ProductOutput, ProductSnapshot } from '../shared.ts';
import { useSpace, address, split, type Scene, Thumbnail } from './context.tsx';
const fields = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) ?? '').trim();
};
export function Details({ id }: { id: string }) {
  const { book, select, t, edit, project } = useSpace();
  const n = book.scenarios.find((n) => n.id === id);
  return (
    <aside className="pd-details">
      <header className="pd-row">
        <h3>{n?.title ?? (id === '+' ? t('新增场景', 'New scenario') : project.title)}</h3>
        <Icon title={t('关闭', 'Close')} onClick={() => select('')}>
          <X />
        </Icon>
      </header>
      {id === '*' ? (
        <>
          <form
            onSubmit={(e) => {
              const f = fields(e);
              void edit({ type: 'definition', definition: f('definition') });
            }}
          >
            <textarea
              name="definition"
              defaultValue={book.project.definition}
              placeholder={t('产品定位', 'Product definition')}
            />
            <button>{t('保存定位', 'Save definition')}</button>
          </form>
          <Changes />
        </>
      ) : (
        <>
          {(n || id === '+') && <Scenario scene={n} />}
          {n && <Changes scene={n} />}
        </>
      )}
    </aside>
  );
}
function Scenario({ scene: n }: { scene: Scene | undefined }) {
  const { book, t, edit, select, appendDraft, report, sources, project, focusPreview } = useSpace();
  const [editing, write] = useState(!n),
    [remove, ask] = useState(false);
  const draft = n?.draft,
    base = draft?.node ?? n;
  const source = sources.find((s) => s.id === n?.id);
  const url = n && address(n.entry, project.scripts.find((s) => s.previewUrl)?.previewUrl);
  if (editing)
    return (
      <form
        onSubmit={async (e) => {
          const f = fields(e),
            id = n?.id ?? uid();
          if (
            await edit({
              type: 'scenario.put',
              node: {
                id,
                title: f('title'),
                entry: f('entry'),
                symbol: f('symbol') || undefined,
                sourcePath: f('path') || undefined,
              },
            })
          ) {
            write(false);
            select(id);
          }
        }}
      >
        {[
          ['title', t('场景名称', 'Scenario name'), base?.title],
          ['entry', t('网址、路由、命令或接口', 'URL, route, command or endpoint'), base?.entry],
          ['path', t('项目相对路径', 'Source path'), base?.sourcePath],
          ['symbol', t('符号', 'Symbol'), base?.symbol],
        ].map(([key, label, value]) => (
          <input
            key={key}
            name={key!}
            required={key === 'title' || key === 'entry'}
            defaultValue={value ?? ''}
            placeholder={label!}
          />
        ))}
        <div className="pd-row">
          <button className="primary">{t('确认保存', 'Save')}</button>
          {n && (
            <button type="button" onClick={() => write(false)}>
              {t('取消', 'Cancel')}
            </button>
          )}
        </div>
      </form>
    );
  if (!n) return null;
  const decide = async (accept: boolean) => {
    if (
      draft &&
      (await edit({ type: 'scenario.decide', id: n.id, revision: draft.revision, accept })) &&
      !accept &&
      draft.initial
    )
      select('');
  };
  return (
    <>
      <code>{[n.entry, n.sourcePath, n.symbol].filter(Boolean).join(' · ')}</code>
      {draft && (
        <>
          <p className="pd-warn">{t('待确认 · 源自代码反推', 'Inferred from code · Review')}</p>
          {!draft.initial && (
            <ins>
              {[draft.node.title, draft.node.entry, draft.node.sourcePath, draft.node.symbol]
                .filter(Boolean)
                .join(' · ')}
            </ins>
          )}
        </>
      )}
      <div className="pd-row">
        {draft && (
          <>
            <button className="primary" onClick={() => decide(true)}>
              {t('确认', 'Accept')}
            </button>
            <button onClick={() => decide(false)}>{t('拒绝', 'Reject')}</button>
          </>
        )}
        <button onClick={() => write(true)}>{t('编辑', 'Edit')}</button>
        <button onClick={() => ask(!remove)}>{remove ? t('取消', 'Cancel') : t('删除', 'Delete')}</button>
        {remove && (
          <button
            className="pd-danger"
            onClick={async () => {
              if (await edit({ type: 'scenario.remove', id: n.id })) select('');
            }}
          >
            {t('确认删除', 'Confirm removal')}
          </button>
        )}
      </div>
      {source && (
        <div className="pd-row pd-warn">
          {source.path} · {source.digest ? t('待复验', 'Needs review') : t('文件缺失', 'File missing')}
          <button onClick={() => edit({ type: 'source.verify', id: n.id, digest: source.digest })}>
            {t('已复验', 'Mark verified')}
          </button>
        </div>
      )}
      {!url && /^\/(?!\/)/.test(n.entry) && <RoutePreview scene={n} />}
      {url && (
        <button onClick={() => focusPreview({ url, scenarioId: n.id }).catch(report)}>
          {t('聚焦网页并圈点', 'Focus and annotate')}
          <ArrowUpRight />
        </button>
      )}
      <form
        onSubmit={(e) => {
          const f = fields(e);
          appendDraft(
            `${n.title} · ${n.entry}\n${n.sourcePath ?? ''} ${n.symbol ?? ''}\n${f('request')}`,
          ).catch(report);
        }}
      >
        <input required name="request" placeholder={t('想改哪里？', 'What should change?')} />
        <button>{t('带到对话', 'Add to draft')} ↗</button>
      </form>
      {book.links
        .filter((l) => l.fromId === n.id || l.toId === n.id)
        .map((l) => (
          <div className="pd-row" key={JSON.stringify([l.fromId, l.toId])}>
            <span>
              {l.fromId === n.id ? '→' : '←'}{' '}
              {book.scenarios.find((s) => s.id === (l.fromId === n.id ? l.toId : l.fromId))?.title}
            </span>
            {l.draft && (
              <button onClick={() => edit({ type: 'scenario.link', fromId: l.fromId, toId: l.toId })}>
                {t('确认连线', 'Accept link')}
              </button>
            )}
            <button onClick={() => edit({ type: 'scenario.unlink', fromId: l.fromId, toId: l.toId })}>
              {l.draft ? t('拒绝', 'Reject') : t('断开', 'Unlink')}
            </button>
          </div>
        ))}
      {book.scenarios.some(
        (s) => s.id !== n.id && !book.links.some((l) => l.fromId === n.id && l.toId === s.id),
      ) && (
        <Combobox
          label={t('连接到…', 'Connect to…')}
          value=""
          onChange={(toId) => edit({ type: 'scenario.link', fromId: n.id, toId })}
          items={[
            { value: '', label: t('连接到…', 'Connect to…'), disabled: true },
            ...book.scenarios
              .filter((s) => s.id !== n.id && !book.links.some((l) => l.fromId === n.id && l.toId === s.id))
              .map((s) => ({ value: s.id, label: s.title })),
          ]}
        />
      )}
    </>
  );
}
function RoutePreview({ scene }: { scene: Scene }) {
  const { api, t, focusPreview, report } = useSpace();
  const [urls, set] = useState<string[]>([]);
  useEffect(
    () =>
      api.subscribeDiscoveredLocalServers(
        { configuredUrls: [] },
        (data) => set(data.servers.map((x) => x.url)),
        report,
      ),
    [api],
  );
  return (
    <form
      onSubmit={(e) => {
        const f = fields(e),
          url = address(scene.entry, f('base'));
        if (url) focusPreview({ url, scenarioId: scene.id }).catch(report);
        else report(t('请输入有效的预览地址', 'Enter a valid preview URL'));
      }}
    >
      <input
        type="url"
        required
        name="base"
        list="pd-servers"
        placeholder={t('项目预览地址', 'Preview base URL')}
      />
      <datalist id="pd-servers">
        {urls.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <button>{t('聚焦网页并圈点', 'Focus and annotate')} ↗</button>
    </form>
  );
}
function Changes({ scene }: { scene?: Scene }) {
  const { book, edit, t, thread, select } = useSpace();
  const [selected, set] = useState('');
  const changes = book.changes.filter((c) => !scene || c.scenarioId === scene.id),
    change = changes.find((c) => c.id === selected) ?? changes.at(-1);
  return (
    <>
      <details>
        <summary>
          {t('反馈', 'Feedback')}
          {book.signals.length > 0 && ` · ${book.signals.length}`}
        </summary>
        <form
          onSubmit={async (e) => {
            const f = fields(e),
              form = e.currentTarget;
            if (await edit({ type: 'signal.add', id: uid(), text: f('text'), threadId: thread?.id }))
              form.reset();
          }}
        >
          <textarea required name="text" placeholder={t('记录反馈', 'Capture feedback')} />
          <button>{t('记录', 'Save')}</button>
        </form>
        {book.signals.map((s) => (
          <p key={s.id}>
            {s.text}
            <small>{s.source}</small>
          </p>
        ))}
      </details>
      <details>
        <summary>{t('新增改动', 'New change')}</summary>
        <form
          onSubmit={async (e) => {
            const f = fields(e),
              id = uid(),
              form = e.currentTarget;
            if (
              await edit({
                type: 'change.create',
                id,
                scenarioId: scene?.id,
                signalId: f('signal') || undefined,
                title: f('title'),
                description: f('description'),
              })
            ) {
              set(id);
              form.reset();
              form.closest('details')!.open = false;
            }
          }}
        >
          {!!book.signals.length && (
            <Combobox
              key={book.changes.length}
              label={t('关联反馈', 'Link feedback')}
              name="signal"
              items={[
                { value: '', label: t('关联反馈', 'Link feedback') },
                ...book.signals.map((s) => ({ value: s.id, label: s.text })),
              ]}
            />
          )}
          <input required name="title" placeholder={t('标题', 'Title')} />
          <textarea required name="description" placeholder={t('改动说明', 'Description')} />
          <button className="primary">{t('创建', 'Create')}</button>
        </form>
      </details>
      {change && (
        <>
          <Combobox
            label={t('改动', 'Change')}
            value={change.id}
            onChange={set}
            items={changes.map((c) => ({ value: c.id, label: c.title }))}
          />
          <Change key={change.id} change={change} />
        </>
      )}
      {scene && <EvidenceList key={change?.id} scene={scene} changeId={change?.id} />}
      {!scene && change?.scenarioId && (
        <button onClick={() => select(change.scenarioId!)}>
          {t('查看场景与证据', 'Scenario and evidence')} ↗
        </button>
      )}
      {book.suggestions
        .filter((s) => !s.verdict)
        .map((s) => (
          <div key={s.id}>
            <p>{s.text}</p>
            <small>
              {s.scope} · {s.source}
            </small>
            <div className="pd-row">
              {[true, false].map((accept) => (
                <button key={String(accept)} onClick={() => edit({ type: 'rule.decide', id: s.id, accept })}>
                  {accept ? t('写入规则', 'Accept rule') : t('拒绝', 'Reject')}
                </button>
              ))}
            </div>
          </div>
        ))}
    </>
  );
}
function Change({ change: c }: { change: ProductSnapshot['changes'][number] }) {
  const { book, t, edit, thread, launch, busy, api, project, report, openThread } = useSpace();
  const last = c.plans.at(-1);
  const tid = book.activities.find((a) => a.target === c.id && a.threadId)?.threadId;
  const [trace, set] = useState<ProductOutput['trace']>();
  useEffect(() => {
    if (tid) api.product.trace({ projectId: project.id, threadId: tid }).then(set).catch(report);
  }, [tid, book]);
  return (
    <>
      <p>{c.description}</p>
      <small>{book.signals.find((s) => s.id === c.signalId)?.text}</small>
      {c.plans.map((p) => (
        <details key={p.version}>
          <summary>
            v{p.version} · {p.intent}
          </summary>
          <p>
            {t('约束', 'Constraints')} · {p.constraints.join(' / ')}
          </p>
          <p>
            {t('范围外', 'Out of scope')} · {p.outOfScope.join(' / ')}
          </p>
          {thread && (
            <button
              onClick={() =>
                edit({ type: 'plan.bind', changeId: c.id, threadId: thread.id, version: p.version })
              }
            >
              {t('绑定到当前线程', 'Bind to current thread')}
            </button>
          )}
        </details>
      ))}
      <details key={last?.version ?? 0}>
        <summary>{t('拟定方案', 'Draft plan')}</summary>
        <form
          onSubmit={(e) => {
            const f = fields(e);
            void edit({
              type: 'plan.approve',
              changeId: c.id,
              intent: f('intent'),
              constraints: split(f('constraints')),
              outOfScope: split(f('excluded')),
              expectedVersion: last?.version ?? 0,
            });
          }}
        >
          <textarea required name="intent" defaultValue={last?.intent ?? c.description} />
          <textarea
            name="constraints"
            placeholder={t('约束，每行一项', 'Constraints, one per line')}
            defaultValue={last?.constraints.join('\n')}
          />
          <textarea
            name="excluded"
            placeholder={t('范围外，每行一项', 'Out of scope, one per line')}
            defaultValue={last?.outOfScope.join('\n')}
          />
          <button className="primary">
            {t('批准方案', 'Approve plan')} v{(last?.version ?? 0) + 1}
          </button>
        </form>
      </details>
      {last && (
        <button disabled={busy} onClick={() => launch('pica-flow', c.id)}>
          {t('执行方案', 'Run plan')} v{last.version} ↗
        </button>
      )}
      {trace && (
        <details>
          <summary>{t('执行轨迹', 'Run history')}</summary>
          <button onClick={() => openThread(trace.threadId)}>{t('进入线程', 'Open thread')} ↗</button>
          {trace.runs.map((r) => (
            <p key={r.id}>
              {r.modelSelection?.model} · {r.status}
            </p>
          ))}
          {trace.steps.map((s) => (
            <p key={s.id}>
              {s.title} · {s.model} · {s.status}
            </p>
          ))}
        </details>
      )}
      {book.decisions
        .filter((d) => d.changeId === c.id)
        .map((d) => (
          <p key={d.id}>
            {d.verdict}
            <small>{d.decidedAt}</small>
          </p>
        ))}
      <details>
        <summary>{t('记录裁决', 'Record decision')}</summary>
        <form
          onSubmit={async (e) => {
            const f = fields(e),
              form = e.currentTarget;
            if (
              await edit({
                type: 'decision.add',
                id: uid(),
                changeId: c.id,
                subject: c.title,
                verdict: f('verdict'),
                ...(f('reject') ? { outcome: 'reject' as const } : {}),
              })
            )
              form.reset();
          }}
        >
          <textarea name="verdict" required />
          {c.scenarioId && (
            <label>
              <input type="checkbox" name="reject" /> {t('打回返工', 'Request rework')}
            </label>
          )}
          <button>{t('确认记录', 'Confirm decision')}</button>
        </form>
      </details>
    </>
  );
}
export function HistoricalDetails({ frame, id }: { frame: ProductOutput['sceneAt']; id: string }) {
  const { select, t } = useSpace();
  const scene = frame.scenarios.find((item) => item.id === id);
  if (!scene) return null;
  return (
    <aside className="pd-details">
      <header className="pd-row">
        <h3>{scene.title}</h3>
        <Icon title={t('关闭', 'Close')} onClick={() => select('')}>
          <X />
        </Icon>
      </header>
      <code>{scene.entry}</code>
      <EvidenceList scene={scene} frame={frame} />
    </aside>
  );
}
function EvidenceList({
  scene,
  changeId,
  frame,
}: {
  scene: Scene;
  changeId?: string | undefined;
  frame?: ProductOutput['sceneAt'];
}) {
  const { api, project, book, t, edit, report, preferences, focusPreview } = useSpace();
  const [images, set] = useState<string[]>([]);
  const [opened, open] = useState<string>();
  const latest = frame?.evidence.findLast((e) => e.scenarioId === scene.id && e.phase);
  const pair = frame
    ? frame.rewind.find((p) => p.afterId === latest?.id)
    : book.rewind.find((p) => p.changeId === changeId && p.scenarioId === scene.id);
  const url = address(scene.entry, project.scripts.find((s) => s.previewUrl)?.previewUrl);
  useEffect(() => {
    let active = true;
    set([]);
    if (pair)
      Promise.all([pair.beforeId, pair.afterId].map((id) => api.product.image({ projectId: project.id, id })))
        .then((result) => {
          if (active) set(result);
        })
        .catch(report);
    return () => {
      active = false;
    };
  }, [pair?.beforeId, pair?.afterId]);
  return (
    <>
      {!frame && url && changeId && (
        <button onClick={() => focusPreview({ url, scenarioId: scene.id, changeId }).catch(report)}>
          {t('为改动采集实景', 'Capture for change')} ↗
        </button>
      )}
      {pair && images[0] && images[1] && (
        <div className="pd-rewind">
          <Rewind t={t} shortcut={preferences.shortcuts.rewind} before={images[0]} after={images[1]} />
        </div>
      )}
      {(frame ?? book).evidence
        .filter((e) => e.scenarioId === scene.id && (frame || !e.changeId || e.changeId === changeId))
        .map((e) => (
          <details
            key={e.id}
            name="pd-evidence"
            onToggle={(event) => {
              if (event.currentTarget.open) open(e.id);
            }}
          >
            <summary>{e.summary}</summary>
            {e.phase ? (
              opened === e.id && <Thumbnail key={e.id} id={e.id} />
            ) : (
              <code>
                {e.reference} {e.conditions}
              </code>
            )}
            <small>{new Date(e.capturedAt).toLocaleString()}</small>
          </details>
        ))}
      {!frame && (
        <details>
          <summary>{t('添加行为证据', 'Add behavioral evidence')}</summary>
          <form
            onSubmit={async (e) => {
              const f = fields(e),
                form = e.currentTarget;
              if (
                await edit({
                  type: 'evidence.add',
                  scenarioId: scene.id,
                  id: uid(),
                  changeId,
                  summary: f('summary'),
                  reference: f('reference'),
                  conditions: f('conditions') || undefined,
                })
              )
                form.reset();
            }}
          >
            <input required name="summary" placeholder={t('实际结果', 'Observed result')} />
            <input required name="reference" placeholder={t('证据标识', 'Reference')} />
            <input name="conditions" placeholder={t('验证条件', 'Conditions')} />
            <button>{t('保存', 'Save')}</button>
          </form>
        </details>
      )}
    </>
  );
}

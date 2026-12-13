import { History, ArrowUpRight, Notebook, Plus } from 'lucide-react';
import { Combobox } from '../ui/Select.tsx';
import { useState, useEffect } from 'react';
import { uid } from '../ui.tsx';
import type { ProductOutput, ProductInput } from '../shared.ts';
import { useSettings, Remove, fuzzy, formValues } from './common.tsx';
export function Library({ memory = false }: { memory?: boolean }) {
  const { api, project, book, reload, edit, t, query, report, notify } = useSettings();
  const [term, find] = useState(''),
    [hits, set] = useState<Set<string>>(),
    [entry, show] = useState<ProductOutput['entry']>(),
    [archive, filter] = useState(false),
    [choices, choose] = useState<ProductOutput['importHistory']['choices']>([]);
  const projectId = project!.id;
  useEffect(() => {
    let live = true;
    set(undefined);
    if (!term.trim()) return;
    const timer = setTimeout(
      () =>
        api.product
          .search({ term, projectId })
          .then((result) => {
            if (live) set(new Set(result.map((x) => x.id)));
          })
          .catch(report),
      180,
    );
    return () => {
      clearTimeout(timer);
      live = false;
    };
  }, [term, projectId, book]);
  const items = book?.entries.filter((e) => (e.source === 'memory') === memory) ?? [];
  const label = memory
    ? t('项目记忆', 'Project memory')
    : t('从独立副本导入历史', 'Import history from a copy');
  if (
    !fuzzy(
      [label, memory ? '' : 'T3 Code SQLite Codex Claude 历史导入', ...items.map((i) => i.title)].join(' '),
      query,
    )
  )
    return null;
  async function load(source: ProductInput['importHistory']['source'], sourceProjectId?: string) {
    try {
      const result = await api.desktop.importHistory({ source, projectId, sourceProjectId });
      if (!result) return;
      choose(result.choices);
      if (!result.choices.length) {
        await reload();
        notify(t(`已导入 ${result.count} 条`, `Imported ${result.count}`));
        if (result.ids[0]) show(await api.product.entry({ projectId, id: result.ids[0] }));
      }
    } catch (error) {
      report(error);
    }
  }
  return (
    <div className="ps-block ps-library">
      <h2>
        {memory ? <Notebook /> : <History />}
        {label} <small>{project?.title}</small>
      </h2>
      {memory ? (
        <details className="ps-add">
          <summary>
            <Plus />
            {t('添加记忆', 'Add memory')}
          </summary>
          <form
            onSubmit={async (e) => {
              const f = formValues(e),
                form = e.currentTarget;
              if (await edit({ type: 'memory.put', id: uid(), title: f('title'), body: f('body') }))
                form.reset();
            }}
          >
            <label className="ps-control ps-wide">
              {t('标题', 'Title')}
              <input required name="title" />
            </label>
            <label className="ps-control ps-wide">
              {t('内容', 'Content')}
              <textarea required name="body" />
            </label>
            <button>{t('保存', 'Save')}</button>
          </form>
        </details>
      ) : (
        <div className="ps-inline ps-import">
          {(['t3', 'codex', 'claude'] as const).map((source, i) => (
            <button key={source} onClick={() => load(source)}>
              {['T3 Code', 'Codex', 'Claude'][i]} <ArrowUpRight />
            </button>
          ))}
          {!!choices.length && (
            <Combobox
              label={t('项目', 'Project')}
              value=""
              onChange={(v) => load('t3', v)}
              items={[
                {
                  value: '',
                  disabled: true,
                  label: t('选择项目后重选同一副本', 'Select a project and reopen the same copy'),
                },
                ...choices.map((c) => ({ value: c.id, label: c.title })),
              ]}
            />
          )}
        </div>
      )}
      {!!items.length && (
        <>
          <div className="ps-inline">
            <input
              type="search"
              aria-label={t('检索标题和正文', 'Search titles and content')}
              placeholder={t('检索标题和正文', 'Search titles and content')}
              value={term}
              onChange={(e) => find(e.target.value)}
            />
            <button onClick={() => filter(!archive)}>
              {archive ? t('返回未归档', 'Show active') : t('查看归档', 'View archived')}
            </button>
          </div>
          {items
            .filter(
              (i) =>
                i.archived === archive &&
                (!term || hits?.has(i.id) || i.title.toLowerCase().includes(term.toLowerCase())),
            )
            .map((i) => (
              <div key={i.id}>
                <div className="ps-row">
                  <span>
                    <button
                      onClick={() =>
                        entry?.id === i.id
                          ? show(undefined)
                          : api.product.entry({ projectId, id: i.id }).then(show).catch(report)
                      }
                    >
                      {i.title}
                    </button>
                    {!memory && (
                      <small>
                        {i.source === 't3' ? 'T3 Code' : i.source === 'codex' ? 'Codex' : 'Claude'}
                      </small>
                    )}
                  </span>
                  <button onClick={() => edit({ type: 'entry.archive', id: i.id, archived: !archive })}>
                    {archive ? t('恢复', 'Restore') : t('归档', 'Archive')}
                  </button>
                  <Remove onRemove={() => edit({ type: 'entry.forget', id: i.id })} />
                </div>
                {entry?.id === i.id && <pre>{entry.body}</pre>}
              </div>
            ))}
        </>
      )}
    </div>
  );
}

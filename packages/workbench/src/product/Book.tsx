import { Combobox } from '../ui/Select.tsx';
import { useState, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { ArrowUp, ArrowDown, ArrowUpRight, FileDown, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { Icon, uid } from '../ui.tsx';
import type { ProductOutput, ProductSnapshot } from '../shared.ts';
import { number, Thumbnail, useSpace } from './context.tsx';
type Chapter = ProductSnapshot['sections'][number];
function Text({ body, link }: { body: string; link?: (url: string, text: ReactNode) => ReactNode }) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      components={{
        img: ({ alt }) => <i>{alt}</i>,
        a: ({ href, children }) =>
          link && href?.startsWith('#pica-') ? link(href, children) : <span title={href}>{children}</span>,
      }}
    >
      {body}
    </Markdown>
  );
}
export function Share() {
  const { api, book, project, t, notify, report } = useSpace();
  const [servers, set] = useState<ProductOutput['discover']>([]),
    [target, choose] = useState<{ connectorId: string; tool: string; name: string }>(),
    [busy, wait] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const projectId = project.id,
    title = project.title;
  // 只导出人类正文与其中明确引用的内容，不附加源码、AI 上下文或内部证据标识。
  const references = new Map([
    ...book.scenarios.map(
      (s) => [refId('s', s.id), s.title + (s.draft?.initial ? t('（待确认）', ' (Draft)') : '')] as const,
    ),
    ...book.evidence.map((e) => [refId('e', e.id), e.summary] as const),
  ]);
  const markdown = [
    '# ' + title,
    book.project.definition,
    ...book.sections.map(
      (s) =>
        `## ${s.title}${s.status === 'inferred' ? t('（待确认）', ' (Draft)') : ''}\n\n${s.body.replace(/\[([^\]]+)\]\((#pica-[se]-[^)]+)\)/g, (_, label: string, url: string) => references.get(url) ?? label)}`,
    ),
  ]
    .filter(Boolean)
    .join('\n\n');
  async function send(kind: string) {
    wait(true);
    try {
      if (kind === 'copy') await api.desktop.copyBookMarkdown(markdown);
      else if (kind === 'html') {
        const div = document.createElement('div'),
          root = createRoot(div);
        flushSync(() => root.render(<Text body={markdown} />));
        const heading = document.createElement('title');
        heading.textContent = title;
        const html = `<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width"><style>body{margin:auto;padding:6vw;max-width:780px;font:16px/1.85 system-ui;overflow-wrap:anywhere}h1,h2{border-bottom:1px solid;padding-bottom:.6em}pre{white-space:pre-wrap}td,th{padding:8px;border-bottom:1px solid #ddd}</style>${heading.outerHTML}${div.innerHTML}`;
        root.unmount();
        if (!(await api.desktop.exportBookHtml(html))) return;
      } else if (target)
        await api.product.share({
          projectId,
          connectorId: target.connectorId,
          tool: target.tool,
          title,
          markdown,
        });
      panel.current?.hidePopover();
      notify(
        kind === 'copy'
          ? t('已复制', 'Copied')
          : kind === 'html'
            ? t('已导出', 'Exported')
            : t('已分享', 'Shared'),
      );
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className="pd-share"
        popoverTarget="pd-export"
        title={t('分享 / 导出', 'Share / Export')}
        onClick={() => {
          choose(undefined);
          set([]);
          if (!panel.current?.matches(':popover-open'))
            api.product.discover({ projectId }).then(set).catch(report);
        }}
      >
        <FileDown />
        <span>{t('分享 / 导出', 'Share / Export')}</span>
        <ChevronDown />
      </button>
      <div ref={panel} popover="auto" id="pd-export" className="pd-export">
        {target ? (
          <>
            <p>
              {t('将整本产品书分享至', 'Share the entire book with')} {target.name} · {target.tool}?
            </p>
            <button disabled={busy} className="primary" onClick={() => send('share')}>
              {t('确认分享', 'Confirm')}
            </button>
            <button onClick={() => choose(undefined)}>{t('取消', 'Cancel')}</button>
          </>
        ) : (
          <>
            <button onClick={() => send('copy')}>{t('复制 Markdown', 'Copy Markdown')}</button>
            <button onClick={() => send('html')}>{t('导出单文件 HTML', 'Export standalone HTML')}</button>
            {servers
              .filter((s) => s.online)
              .map((s) =>
                s.tools
                  .filter((tool) => tool.share)
                  .map((tool) => (
                    <button
                      key={s.id + tool.name}
                      onClick={() => choose({ connectorId: s.id, name: s.name, tool: tool.name })}
                    >
                      {s.name} · {tool.name}
                    </button>
                  )),
              )}
          </>
        )}
      </div>
    </>
  );
}
function Execution() {
  const { api, project, t, report } = useSpace();
  const [content, set] = useState('');
  return (
    <details
      className="pd-ai"
      onToggle={(e) => {
        if (!e.currentTarget.open) return;
        api.product
          .context({ projectId: project.id })
          .then(async (x) => {
            const cwd = project.workspaceRoot;
            const files = await api.listEntries({ cwd, directoryPath: '' });
            const file = files.entries.find((f) => f.path === 'AGENTS.md');
            const body = file ? (await api.readFile({ cwd, relativePath: 'AGENTS.md' })).contents : '';
            set([x.instructions, body].join('\n\n'));
          })
          .catch(report);
      }}
    >
      <summary>{t('AI 执行上下文', 'AI context')}</summary>
      <pre>{content}</pre>
    </details>
  );
}
export function Book() {
  const { book, edit, t, project } = useSpace();
  const [active, set] = useState(''),
    [draft, write] = useState<Chapter | null>(),
    [remove, ask] = useState(false);
  const ch = book.sections.find((s) => s.id === active) ?? book.sections[0];
  const index = ch ? book.sections.indexOf(ch) : -1;
  const change = (id: string) => {
    set(id);
    ask(false);
    write(undefined);
  };
  function move(offset: number) {
    const ids = book.sections.map((s) => s.id);
    ids.splice(index + offset, 0, ...ids.splice(index, 1));
    void edit({ type: 'section.order', ids });
  }
  return (
    <div className="pd-book">
      <aside>
        <h3>
          {project.title} <em>/</em> {t('产品书', 'Product book')}
        </h3>
        <small>{t('目录', 'Contents')}</small>
        {book.sections.map((s, i) => (
          <button key={s.id} aria-pressed={s === ch && draft !== null} onClick={() => change(s.id)}>
            <code>{number(i)}</code>
            {s.title}
            {(s.proposal || s.status === 'inferred') && <b className="pd-warn">•</b>}
          </button>
        ))}
        {book.sections.length > 0 && (
          <button onClick={() => write(null)}>
            <Plus />
            {t('新增章节', 'New chapter')}
          </button>
        )}
        <Execution />
      </aside>
      <article key={draft === null || (!ch && !draft) ? 'new' : (draft?.id ?? ch?.id)}>
        {draft !== undefined ? (
          <Editor original={draft} cancel={() => write(undefined)} saved={change} />
        ) : ch ? (
          <>
            <h1>
              <strong>{number(index)}</strong>
              {ch.title}
            </h1>
            <div className="pd-row pd-review">
              {(ch.status === 'inferred' || ch.proposal) && (
                <>
                  <span className="pd-warn">
                    {ch.proposal
                      ? t('源码更新建议', 'Proposed revision')
                      : t('待确认 · 源自代码反推', 'Inferred from code · Review')}
                  </span>
                  <button
                    className="primary"
                    onClick={() => edit({ type: 'section.confirm', id: ch.id, revision: ch.revision })}
                  >
                    {t('确认', 'Accept')}
                  </button>
                  <button onClick={() => write(ch)}>{t('修订', 'Edit')}</button>
                  <button
                    onClick={() =>
                      edit({
                        type: ch.proposal ? 'section.dismiss' : 'section.remove',
                        id: ch.id,
                        revision: ch.revision,
                      })
                    }
                  >
                    {t('拒绝', 'Reject')}
                  </button>
                </>
              )}
              {!ch.proposal && ch.status !== 'inferred' && (
                <>
                  <button onClick={() => write(ch)}>{t('修订', 'Edit')}</button>
                  <span className="pd-fill" />
                </>
              )}
              {index > 0 && (
                <Icon title={t('前移', 'Move up')} onClick={() => move(-1)}>
                  <ArrowUp />
                </Icon>
              )}
              {index < book.sections.length - 1 && (
                <Icon title={t('后移', 'Move down')} onClick={() => move(1)}>
                  <ArrowDown />
                </Icon>
              )}
              {remove ? (
                <>
                  <button
                    className="pd-danger"
                    onClick={() =>
                      edit({ type: 'section.remove', id: ch.id, revision: ch.revision }).then((ok) => {
                        if (ok) change('');
                      })
                    }
                  >
                    {t('确认删除', 'Delete chapter')}
                  </button>
                  <button onClick={() => ask(false)}>{t('取消', 'Cancel')}</button>
                </>
              ) : (
                <Icon title={t('删除', 'Delete')} onClick={() => ask(true)}>
                  <Trash2 />
                </Icon>
              )}
            </div>
            {ch.diff && (
              <div className="pd-diff">
                {ch.diff.title && (
                  <>
                    <del>− {ch.diff.title.before}</del>
                    <ins>+ {ch.diff.title.after}</ins>
                  </>
                )}
                {!!(ch.diff.removed.length || ch.diff.added.length) && (
                  <small>{t(`第 ${ch.diff.line} 行`, `Line ${ch.diff.line}`)}</small>
                )}
                {ch.diff.removed.map((l, i) => (
                  <del key={i}>− {l}</del>
                ))}
                {ch.diff.added.map((l, i) => (
                  <ins key={i}>+ {l}</ins>
                ))}
              </div>
            )}
            <Reading chapter={ch} />
          </>
        ) : (
          <Editor original={null} saved={change} />
        )}
      </article>
    </div>
  );
}
const refId = (kind: string, id: string) =>
  `#pica-${kind}-${encodeURIComponent(id).replaceAll('(', '%28').replaceAll(')', '%29')}`;
function Reading({ chapter }: { chapter: Chapter }) {
  const { book, select, t, busy, launch } = useSpace();
  const evidence = book.evidence.filter((x) => chapter.body.includes(refId('e', x.id) + ')'));
  const scenes = book.scenarios.filter(
    (x) => chapter.body.includes(refId('s', x.id) + ')') || evidence.some((e) => e.scenarioId === x.id),
  );
  return (
    <div className="pd-reading">
      {!!scenes.length && (
        <aside>
          {scenes.map((s) => {
            const latest = book.evidence.findLast((e) => e.scenarioId === s.id && e.phase);
            return (
              <div key={s.id}>
                <button onClick={() => select(s.id)}>
                  <small>{t('画布引用', 'Canvas')}</small>
                  {s.title}
                  <ArrowUpRight />
                </button>
                {latest && <Thumbnail key={latest.id} id={latest.id} />}
                <code>{s.entry}</code>
                {evidence
                  .filter((e) => e.scenarioId === s.id)
                  .map((e) => (
                    <p key={e.id}>
                      {e.summary} · {e.reference}
                    </p>
                  ))}
                {s.stale && (
                  <button className="pd-warn" disabled={busy} onClick={() => launch('pica-sync-drift')}>
                    {t('待复验 · 核对变化', 'Recheck changes')}
                  </button>
                )}
              </div>
            );
          })}
        </aside>
      )}
      <Text
        body={chapter.body}
        link={(url, text) => {
          const id =
            book.scenarios.find((s) => refId('s', s.id) === url)?.id ??
            evidence.find((e) => refId('e', e.id) === url)?.scenarioId;
          return id ? <button onClick={() => select(id)}>{text} ↗</button> : text;
        }}
      />
    </div>
  );
}

function Editor({
  original,
  cancel,
  saved,
}: {
  original: Chapter | null;
  cancel?: () => void;
  saved: (id: string) => void;
}) {
  const { book, edit, t, preferences } = useSpace();
  const base = original?.proposal ?? original;
  const [title, name] = useState(base?.title ?? ''),
    [body, write] = useState(base?.body ?? ''),
    [saving, savingState] = useState(false),
    [preview, toggle] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const changed = original && original.revision !== book.sections.find((c) => c.id === original.id)?.revision;
  return (
    <form
      className="pd-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (changed || saving) return;
        savingState(true);
        const id = original?.id ?? uid();
        if (
          await edit(
            original
              ? { type: 'section.confirm', id, revision: original.revision, edited: { title, body } }
              : { type: 'section.add', id, title, body },
          )
        )
          saved(id);
        else savingState(false);
      }}
    >
      <input
        autoFocus
        required
        value={title}
        maxLength={256}
        list="pd-templates"
        placeholder={t('章节标题', 'Chapter title')}
        onChange={(e) => name(e.target.value)}
      />
      <datalist id="pd-templates">
        {preferences.sectionTemplate.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </datalist>
      <div className="pd-row">
        <button type="button" onClick={() => toggle(!preview)}>
          {preview ? 'Markdown' : t('预览', 'Preview')}
        </button>
        {!!book.scenarios.length && (
          <Combobox
            label={t('插入引用', 'Insert reference')}
            value=""
            onChange={(insertion) => {
              const start = input.current?.selectionStart ?? body.length;
              const end = input.current?.selectionEnd ?? start;
              write(body.slice(0, start) + insertion + body.slice(end));
              toggle(false);
              requestAnimationFrame(() => {
                input.current?.focus();
                input.current?.setSelectionRange(start + insertion.length, start + insertion.length);
              });
            }}
            items={[
              { value: '', disabled: true, label: t('插入引用', 'Insert reference') },
              ...[
                ...book.scenarios.map((s) => [s.title, refId('s', s.id)] as const),
                ...book.evidence.map((s) => [s.summary, refId('e', s.id)] as const),
              ].map(([label, url]) => ({ value: `[${label.replace(/[\[\]]/g, '')}](${url})`, label })),
            ]}
          />
        )}
      </div>
      {preview ? (
        <Text body={body} />
      ) : (
        <textarea ref={input} value={body} placeholder="Markdown" onChange={(e) => write(e.target.value)} />
      )}
      <div className="pd-row">
        {changed ? (
          <span className="pd-warn">
            {t('章节已更新，请先复制草稿再重新打开', 'Chapter changed. Copy your draft and reopen.')}
          </span>
        ) : (
          <button disabled={saving} className="primary">
            {t('保存并确认', 'Save and confirm')}
          </button>
        )}
        {cancel && (
          <button type="button" onClick={cancel}>
            {t('取消', 'Cancel')}
          </button>
        )}
      </div>
    </form>
  );
}

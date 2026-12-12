import { Combobox } from './ui/Select.tsx';
import { lazy, Suspense, useState, useEffect, useMemo, Fragment, memo } from 'react';
import {
  PanelRight,
  MonitorPlay,
  FileDiff,
  SquareTerminal,
  RefreshCw,
  FileCode2,
  CornerDownLeft,
  PanelBottom,
} from 'lucide-react';
import { parsePatch, diffWordsWithSpace, type StructuredPatchHunk } from 'diff';
import type { PreviewIntent } from './shared.ts';
import { api, Icon, Split, useSaved, useDesk } from './ui.tsx';
import { Preview } from './Preview.tsx';

const Terminal = lazy(() => import('./Terminal.tsx'));
type Source = Awaited<ReturnType<typeof api.getDiffPreview>>['sources'][number];
type Line = { code: string; old?: number; next?: number; other?: string };
function lines(h: StructuredPatchHunk, split: boolean) {
  let old = h.oldStart,
    next = h.newStart;
  const rows: Line[][] = [];
  let deleted: Line[] = [],
    added: Line[] = [];
  function flush() {
    for (let i = 0; i < Math.max(deleted.length, added.length); i++) {
      const a = deleted[i],
        b = added[i];
      if (a && b) {
        a.other = b.code;
        b.other = a.code;
      }
      if (split) rows.push([a ?? { code: '' }, b ?? { code: '' }]);
    }
    if (!split) rows.push(...[...deleted, ...added].map((x) => [x]));
    deleted = [];
    added = [];
  }
  for (const raw of h.lines) {
    const code = raw.slice(1);
    if (raw.startsWith('-')) deleted.push({ code, old: old++ });
    else if (raw.startsWith('+')) added.push({ code, next: next++ });
    else if (raw.startsWith(' ')) {
      flush();
      const line = { code, old: old++, next: next++ };
      rows.push(split ? [line, line] : [line]);
    }
  }
  flush();
  return rows;
}
// 保留行内词差异的原始偏移，避免把代码当成 HTML 插入。
const Code = memo(function Code({ line, path }: { line: Line; path: string }) {
  if (line.code.length > 2400) return line.code;
  const parts =
    line.other && line.other.length < 2400
      ? diffWordsWithSpace(line.other, line.code).filter((x) => !x.removed)
      : [{ value: line.code, added: false }];
  const tokens = /\.(?:[cm]?[jt]sx?|json|css|go|rs|java|py|sh|rb|c|h|cpp|swift|kt)$/i.test(path)
    ? [
        ...line.code.matchAll(
          /(\/\/.*|\/\*.*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:export|default|import|from|return|const|let|var|if|for|while|else|switch|case|function|class|type|interface|async|await|new|throw|true|false|null|undefined|def|fn|func|pub|void|static|public|private|try|catch|break|continue)\b)|(\b\d+(?:\.\d+)?\b)|([\w$]+(?=\())/g,
        ),
      ]
    : [];
  let offset = 0,
    token = 0;
  return parts.map((part, i) => {
    const end = offset + part.value.length,
      nodes = [];
    while (offset < end) {
      const match = tokens[token];
      if (!match || offset < match.index) {
        const next = match ? Math.min(end, match.index) : end;
        nodes.push(line.code.slice(offset, next));
        offset = next;
        continue;
      }
      const finish = match.index + match[0].length;
      const type = match[1]
        ? 'comment'
        : match[2]
          ? 'string'
          : match[3]
            ? 'keyword'
            : match[4]
              ? 'number'
              : 'title';
      nodes.push(
        <span key={offset} className={'hljs-' + type}>
          {line.code.slice(offset, Math.min(end, finish))}
        </span>,
      );
      offset = Math.min(end, finish);
      if (offset === finish) token++;
    }
    return part.added ? <mark key={i}>{nodes}</mark> : <Fragment key={i}>{nodes}</Fragment>;
  });
});
function visibleSources(sources: readonly Source[]) {
  const work = sources.find((s) => s.kind === 'working-tree');
  return sources.filter(
    (s) =>
      s.diff &&
      !(
        s.kind === 'branch-range' &&
        work &&
        (!s.baseRef || s.baseRef === work.baseRef) &&
        !s.truncated &&
        !work.truncated &&
        s.diffHash === work.diffHash &&
        s.diff === work.diff
      ),
  );
}
function FilePatch({ path, hunks, source }: { path: string; hunks: StructuredPatchHunk[]; source: Source }) {
  const { edit, t, preferences, draft } = useDesk();
  const [active, comment] = useState('');
  const split = preferences.diffLayout === 'split';
  const groups = useMemo(() => hunks.map((h) => lines(h, split)), [hunks, split]);
  return (
    <div className={'wb-patch ' + (split ? 'split' : '')}>
      {groups.map((group, g) => (
        <Fragment key={g}>
          <div className="wb-hunk">
            @@ −{hunks[g]!.oldStart},{hunks[g]!.oldLines} +{hunks[g]!.newStart},{hunks[g]!.newLines} @@
          </div>
          {group.map((row, r) => (
            <Fragment key={r}>
              <div className="wb-lines">
                {row.map((line, c) => {
                  const id = `${g}:${r}:${c}:${split}`,
                    old = line.old !== undefined && (!line.next || (split && c === 0)),
                    num = old ? line.old : line.next;
                  const kind = line.old && line.next ? '' : line.old ? 'minus' : line.next ? 'plus' : '';
                  return (
                    <div className="wb-cell" key={c}>
                      {num !== undefined && (
                        <button
                          className={'wb-line ' + kind}
                          title={`${t('添加行评', 'Comment on line')} · ${old ? '−' : '+'}${num}`}
                          aria-expanded={active === id}
                          data-comment={draft.reviews?.some(
                            (x) =>
                              x.filePath === path &&
                              x.sectionId === source.id &&
                              x.startLine === num &&
                              x.side === (old ? 'old' : 'new'),
                          )}
                          onKeyDown={(e) => {
                            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                            e.preventDefault();
                            const rows = Array.from(
                              e.currentTarget
                                .closest('.wb-patch')!
                                .querySelectorAll<HTMLButtonElement>('.wb-line'),
                            );
                            rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
                          }}
                          onClick={() => comment(active === id ? '' : id)}
                        >
                          {split ? (
                            <em>{num}</em>
                          ) : (
                            <>
                              <em>{line.old}</em>
                              <em>{line.next}</em>
                            </>
                          )}
                          <em>{kind === 'minus' ? '−' : kind ? '＋' : ''}</em>
                          <code>
                            <Code line={line} path={path} />
                          </code>
                        </button>
                      )}
                      {active === id && num !== undefined && (
                        <form
                          className="wb-note"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const text = String(new FormData(e.currentTarget).get('note')).trim();
                            if (!text) return;
                            edit((d) => ({
                              ...d,
                              reviews: [
                                ...(d.reviews ?? []),
                                {
                                  filePath: path,
                                  side: old ? 'old' : 'new',
                                  startLine: num,
                                  endLine: num,
                                  code: line.code,
                                  comment: text,
                                  sectionId: source.id,
                                  sectionTitle: source.title,
                                },
                              ],
                            }));
                            e.currentTarget.parentElement?.querySelector('button')?.focus();
                            comment('');
                          }}
                        >
                          <small>
                            {path} · {old ? t('原行', 'Old') : t('新行', 'New')} {num}
                          </small>
                          <input
                            autoFocus
                            required
                            name="note"
                            placeholder={t('添加评语', 'Comment')}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                e.currentTarget.closest('.wb-cell')?.querySelector('button')?.focus();
                                comment('');
                              }
                            }}
                          />
                          <button>
                            {t('加入草稿', 'Add to draft')}
                            <CornerDownLeft />
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
function Diff({ count }: { count: (n: number) => void }) {
  const { cwd, t, report, git, repo } = useDesk();
  const [sources, set] = useState<readonly Source[]>([]),
    [view, selectView] = useState(''),
    [loaded, complete] = useState(false),
    [refresh, bump] = useState(0);
  useEffect(() => {
    let live = true;
    complete(false);
    if (!repo?.isRepo) {
      set([]);
      count(0);
      return;
    }
    const timer = setTimeout(
      () =>
        api
          .getDiffPreview({ cwd })
          .then((x) => {
            if (live) {
              set(visibleSources(x.sources));
              complete(true);
              count(new Set(x.sources.flatMap((s) => (s.files ?? []).map((f) => f.path))).size);
            }
          })
          .catch(report),
      100,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [repo, refresh, cwd]);
  const source = sources.find((x) => x.id === view) ?? sources[0];
  const label = (s: Source) =>
    s.kind === 'working-tree'
      ? t('未提交', 'Uncommitted')
      : s.baseRef
        ? t(`对比 ${s.baseRef}`, `Changes vs ${s.baseRef}`)
        : t('分支变更', 'Branch changes');
  const patches = useMemo(() => {
    if (!source) return [];
    try {
      return parsePatch(source.diff);
    } catch {
      return [];
    }
  }, [source]);
  return (
    <div className="wb-diff">
      <div className="wb-diff-controls">
        {sources.length > 1 && (
          <Combobox
            label={t('比较范围', 'Compare')}
            value={source?.id}
            onChange={selectView}
            items={sources.map((s) => ({ value: s.id, label: label(s) }))}
          />
        )}
        {sources.length === 1 && source?.kind === 'branch-range' && <span>{label(source)}</span>}
        <button onClick={git}>Git</button>
        <Icon title={t('刷新', 'Refresh')} onClick={() => bump((x) => x + 1)}>
          <RefreshCw />
        </Icon>
      </div>
      {source && (
        <section key={source.id}>
          {patches.length ? (
            patches.map((p, j) => {
              const path = (p.newFileName === '/dev/null' ? p.oldFileName : p.newFileName).replace(
                /^[ab]\//,
                '',
              );
              const file = source.files?.find((f) => f.path === path || f.previousPath === path);
              return (
                <details key={path} open={j === 0}>
                  <summary>
                    <FileCode2 />
                    <b title={file?.path ?? path}>{file?.path ?? path}</b>
                    {file && (
                      <>
                        +{file.additions} <small>−{file.deletions}</small>
                      </>
                    )}
                  </summary>
                  <FilePatch
                    key={source.diffHash}
                    source={source}
                    path={file?.path ?? path}
                    hunks={p.hunks}
                  />
                </details>
              );
            })
          ) : (
            <pre>{source.diff}</pre>
          )}
          {source.truncated && <small>{t('仅显示部分变更', 'Partial diff')}</small>}
        </section>
      )}
      {repo && (loaded || !repo.isRepo) && !source && (
        <small>
          {repo.isRepo ? t('工作区干净', 'No changes') : t('尚未初始化 Git', 'No Git repository')}
        </small>
      )}
    </div>
  );
}
export function Inspector({ width, intent }: { width: number; intent: PreviewIntent | undefined }) {
  const { panel, show, t, repo } = useDesk();
  const [count, set] = useState(0),
    [dock, toggle] = useSaved('dock', false),
    [height, resize] = useSaved('terminal-height', 250);
  useEffect(() => {
    if (panel !== 'diff') set(repo?.workingTree.files.length ?? 0);
  }, [panel, repo]);
  return (
    <section className="wb-inspector" style={{ width }}>
      <header className="wb-bar wb-tabs drag">
        {(
          [
            ['preview', MonitorPlay, t('实时预览', 'Preview')],
            ['diff', FileDiff, `Diff${count ? ' (' + count + ')' : ''}`],
            ['terminal', SquareTerminal, t('终端', 'Terminal')],
          ] as const
        ).map(([name, Symbol, label]) => (
          <button key={name} title={label} aria-pressed={panel === name} onClick={() => show(name)}>
            <Symbol />
            <span>{label}</span>
          </button>
        ))}
        <div className="wb-flex" />
        {panel !== 'terminal' && (
          <Icon title={t('停靠终端', 'Dock terminal')} aria-pressed={dock} onClick={() => toggle(!dock)}>
            <PanelBottom />
          </Icon>
        )}
        <Icon title={t('收起面板', 'Close panel')} onClick={() => show(null)}>
          <PanelRight />
        </Icon>
      </header>
      {panel === 'preview' && <Preview intent={intent} />} {panel === 'diff' && <Diff count={set} />}
      {dock && panel !== 'terminal' && (
        <Split vertical resize={(dy) => resize((h) => Math.max(125, Math.min(h - dy, innerHeight - 270)))} />
      )}
      {(dock || panel === 'terminal') && (
        <div
          className="wb-terminal"
          style={panel === 'terminal' ? { flex: 1 } : { height, maxHeight: '55%' }}
        >
          <Suspense>
            <Terminal
              close={() => {
                toggle(false);
                if (panel === 'terminal') show('diff');
              }}
            />
          </Suspense>
        </div>
      )}
    </section>
  );
}

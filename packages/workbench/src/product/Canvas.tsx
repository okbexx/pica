import { useLayoutEffect, useState, useRef, useMemo } from 'react';
import {
  Maximize,
  Minus,
  Plus,
  Terminal,
  Globe,
  BookOpen,
  ArrowUpRight,
  FileCode,
  CircleCheck,
  CircleDashed,
  RefreshCw,
} from 'lucide-react';
import { HistoricalDetails } from './Details.tsx';
import type { ProductOutput } from '../shared.ts';
import { Icon } from '../ui.tsx';
import { number, useSpace, Thumbnail, address, type Scene } from './context.tsx';
const W = 290,
  pageHeight = 350;
function layout(
  scenes: Scene[],
  links: { fromId: string; toId: string }[],
  heights: Map<string, number>,
  xray: boolean,
) {
  const remaining = new Set(scenes.map((s) => s.id));
  const order = new Map<string, number>();
  const next = new Map<string, string[]>();
  const incoming = new Set<string>();
  for (const l of links) {
    incoming.add(l.toId);
    const children = next.get(l.fromId) ?? [];
    children.push(l.toId);
    next.set(l.fromId, children);
  }
  const todo = [...remaining].filter((id) => !incoming.has(id));
  while (remaining.size) {
    const id = todo.shift() ?? remaining.values().next().value!;
    if (!remaining.delete(id)) continue;
    order.set(id, order.size);
    todo.unshift(...(next.get(id) ?? []));
  }
  const cols = Math.min(4, scenes.length);
  const rows: number[] = [];
  for (const [id, i] of order) {
    const row = Math.floor(i / cols);
    rows[row] = Math.max(rows[row] ?? 0, heights.get(id)!);
  }
  let top = 0;
  const offsets = rows.map((h) => {
    const y = top;
    top += h + (xray ? 213 : 155);
    return y;
  });
  return scenes.map((s) => {
    const i = order.get(s.id)!;
    return {
      ...s,
      i,
      x: (i % cols) * (W + 82),
      h: heights.get(s.id)!,
      row: Math.floor(i / cols),
      y: offsets[Math.floor(i / cols)]! + [75, 0, 40, 102][i % 4]!,
    };
  });
}
const clamp = (z: number) => Math.max(0.12, Math.min(2.5, z));
export function Canvas({ lens, selection }: { lens: number; selection: string }) {
  const { book, project, t, select, api, shell, locale, preferences, focusPreview, report } = useSpace();
  const view = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ w: 0, h: 0 });
  const [camera, move] = useState({ x: 0, y: 0, z: 1 });
  const [cursor, seek] = useState(() => book.timeline.at(-1)?.sequence);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const events = book.timeline;
  const history = lens === 2;
  const timeline = history ? (events.find((a) => a.sequence === cursor) ?? events.at(-1)) : undefined;
  const sequence = timeline?.sequence;
  const projectId = project.id;
  const [frame, show] = useState<ProductOutput['sceneAt']>();
  useLayoutEffect(() => {
    if (sequence === undefined) return;
    let active = true;
    const request = requestAnimationFrame(() => {
      api.product
        .sceneAt({ projectId, sequence })
        .then((scene) => {
          if (active && scene.projectId === projectId && scene.sequence === sequence) show(scene);
        })
        .catch((error) => {
          if (active) report(error);
        });
    });
    return () => {
      active = false;
      cancelAnimationFrame(request);
    };
  }, [api, projectId, sequence]);
  const currentFrame = frame?.sequence === sequence && frame?.projectId === projectId ? frame : undefined;
  const scene = history ? currentFrame : book;
  const { scenarios = [], links = [], evidence = [] } = scene ?? {};
  const xray = lens === 1;
  const base = project.scripts.find((s) => s.previewUrl)?.previewUrl;
  // 相机移动只做矩形裁剪，节点诊断与证据索引随快照更新。
  const details = useMemo(() => {
    const byScene = Map.groupBy(evidence, (e) => e.scenarioId),
      changesByScene = Map.groupBy(book.changes, (c) => c.scenarioId);
    const working = new Set(shell.threads.filter((s) => s.activeRunId).map((s) => s.id));
    const activeChanges = new Set(
      book.activities.filter((a) => a.threadId && working.has(a.threadId)).map((a) => a.target),
    );
    const incoming = Map.groupBy(links, (l) => l.toId);
    const outgoing = Map.groupBy(links, (l) => l.fromId);
    // 只有用户标记复验的场景才能显示已验证，缩略图仅代表一次捕获。
    const verified = new Set<string>();
    for (const event of book.timeline) {
      if (event.action === 'source.verify') verified.add(event.target);
      else if (['scenario.put', 'scenario.decide', 'scenario.remove'].includes(event.action))
        verified.delete(event.target);
    }
    const proposed = new Set(links.filter((l) => l.draft).map((l) => l.fromId));
    return new Map(
      scenarios.map((n) => {
        const entries = byScene.get(n.id) ?? [],
          changes = changesByScene.get(n.id) ?? [];
        const inputs = incoming.get(n.id) ?? [],
          outputs = outgoing.get(n.id) ?? [];
        return [
          n.id,
          {
            shot: entries.findLast((e) => e.phase),
            behavior: entries.findLast((e) => !e.phase),
            source: [...new Set([n.sourcePath, n.symbol].filter((x) => x && x !== n.entry))].join(' · '),
            changes,
            active: !timeline && changes.some((c) => activeChanges.has(c.id)),
            missing: n.missing,
            verified: verified.has(n.id),
            inputs,
            outputs,
            isolated: !inputs.some((l) => !l.draft) && !outputs.some((l) => !l.draft),
            pending: !timeline && (n.draft || proposed.has(n.id)),
            url: preferences.canvas === 'commands' ? undefined : address(n.entry, base),
          },
        ];
      }),
    );
  }, [book, scenarios, links, evidence, shell.threads, preferences.canvas, base, timeline]);
  const graph = useMemo(() => {
    const heights = new Map(
      scenarios.map((n) => {
        const d = details.get(n.id)!;
        const linksHeight = (Number(!!d.inputs.length) + Number(!!d.outputs.length)) * 31;
        const checkHeight = d.behavior ? 74 : 0;
        if (xray) {
          const metadata = 92 + (n.sourcePath || n.symbol ? 32 : 0);
          const body = d.shot ? 285 : linksHeight + checkHeight + (linksHeight || checkHeight ? 28 : 0);
          return [n.id, metadata + body] as const;
        }
        return [n.id, d.shot ? pageHeight : 91 + (d.source ? 34 : 0) + linksHeight + checkHeight] as const;
      }),
    );
    return layout(scenarios, links, heights, xray);
  }, [scenarios, links, details, xray]);
  const nodes = useMemo(() => new Map(graph.map((s) => [s.id, s])), [graph]);
  const width = Math.max(0, ...graph.map((s) => s.x)) + W,
    height = Math.max(1, ...graph.map((s) => s.y + s.h));
  const fit = () => {
    const z = clamp(Math.min(1.15, (size.w - 80) / width, (size.h - 150) / height));
    move({ x: (size.w - width * z) / 2, y: (size.h - height * z) / 2, z });
  };
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => {
      if (e) resize({ w: e.contentRect.width, h: e.contentRect.height });
    });
    observer.observe(view.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(fit, [size, width, height]);
  function zoom(factor: number, cx = size.w / 2, cy = size.h / 2) {
    move((c) => {
      const z = clamp(c.z * factor);
      return { x: cx - ((cx - c.x) * z) / c.z, y: cy - ((cy - c.y) * z) / c.z, z };
    });
  }
  const { x, y, z } = camera;
  const left = -x / z,
    top = -y / z,
    right = left + size.w / z,
    bottom = top + size.h / z;
  const target =
    timeline &&
    (nodes.get(timeline.reworkId ?? timeline.target) ??
      nodes.get(
        book.changes.find((c) => c.id === timeline.target)?.scenarioId ??
          evidence.find((e) => e.id === timeline.target)?.scenarioId ??
          '',
      ));
  const canvas = (
    <div
      className="pd-canvas"
      ref={view}
      style={{
        backgroundPosition: `${x}px ${y}px`,
        backgroundSize: `${Math.max(9, z * 20)}px ${Math.max(9, z * 20)}px`,
      }}
      onWheel={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (e.ctrlKey || e.metaKey || (!e.deltaX && Math.abs(e.deltaY) >= 70))
          zoom(Math.exp(-e.deltaY * 0.002), e.clientX - rect.left, e.clientY - rect.top);
        else move((c) => ({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY }));
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button,input,.pd-time,.pd-map')) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX - x, y: e.clientY - y };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && e.currentTarget.hasPointerCapture(e.pointerId))
          move({ x: e.clientX - d.x, y: e.clientY - d.y, z });
      }}
      onLostPointerCapture={() => (drag.current = null)}
    >
      <div className="pd-world" style={{ transform: `translate3d(${x}px,${y}px,0) scale(${z})` }}>
        <svg className="pd-lines">
          <defs>
            {['normal', 'selected'].map((tone) => (
              <marker
                key={tone}
                id={`pd-arrow-${tone}`}
                orient="auto"
                refX="8"
                refY="5"
                markerWidth="10"
                markerHeight="10"
                markerUnits="userSpaceOnUse"
              >
                <path
                  d="M0 0L9 5L0 10L2.5 5Z"
                  fill={tone === 'selected' ? 'var(--signal)' : 'var(--muted)'}
                />
              </marker>
            ))}
          </defs>
          {links.map((l) => {
            const a = nodes.get(l.fromId),
              b = nodes.get(l.toId);
            if (
              !a ||
              !b ||
              Math.max(a.x, b.x) + W < left ||
              Math.min(a.x, b.x) > right ||
              Math.max(a.y + a.h, b.y + b.h) < top ||
              Math.min(a.y, b.y) > bottom
            )
              return null;
            const highlighted = xray && (a.id === selection || b.id === selection);
            const down = a.row !== b.row;
            const forward = a.x < b.x;
            const start = a.x + (down ? W / 2 : forward ? W : 0),
              end = b.x + (down ? W / 2 : forward ? -5 : W + 5),
              sy = a.y + (down ? (a.y < b.y ? a.h : 0) : a.h / 2),
              ey = b.y + (down ? (a.y < b.y ? -5 : b.h + 5) : b.h / 2);
            const mid = (start + end) / 2,
              v = (sy + ey) / 2;
            return (
              <path
                key={JSON.stringify([a.id, b.id])}
                d={`M${start} ${sy} C${down ? start : mid} ${down ? v : sy} ${down ? end : mid} ${down ? v : ey} ${end} ${ey}`}
                fill="none"
                stroke={highlighted ? 'var(--signal)' : xray ? 'var(--muted)' : 'var(--faint)'}
                strokeWidth={highlighted ? 2.8 : xray ? 2.1 : 1.5}
                strokeDasharray={l.draft ? '5 5' : undefined}
                markerEnd={`url(#pd-arrow-${highlighted ? 'selected' : 'normal'})`}
              />
            );
          })}
        </svg>
        {graph
          .filter(
            (n) => n.x + W >= left - 40 && n.x <= right + 40 && n.y + n.h >= top - 70 && n.y <= bottom + 70,
          )
          .map((n) => {
            const {
              shot,
              behavior: b,
              source,
              inputs,
              outputs,
              changes,
              active,
              missing,
              verified,
              isolated,
              pending,
              url,
            } = details.get(n.id)!;
            const stale = missing || n.stale;
            const route = /^(?:https?:\/\/|\/)/i.test(n.entry);
            const status = stale
              ? t('待复验', 'Recheck')
              : verified
                ? t('已验证', 'Verified')
                : t('待验证', 'Unchecked');
            const StatusIcon = stale ? RefreshCw : verified ? CircleCheck : CircleDashed;
            const alerts = [
              missing ? t('断点 · 源文件缺失', 'Broken · Missing file') : '',
              isolated ? t('孤岛', 'Isolated') : '',
              n.brokenIn ? t('入线中断', 'Incoming link lost') : '',
              n.brokenOut ? t('出线中断', 'Outgoing link lost') : '',
              n.reworkCount ? t(`返工 ${n.reworkCount} 次`, `Rework × ${n.reworkCount}`) : '',
            ].filter(Boolean);
            return (
              <div
                className="pd-node"
                key={n.id}
                style={{
                  left: n.x,
                  top: n.y,
                  width: W,
                  height: n.h,
                  opacity: timeline && target && target.id !== n.id ? 0.45 : 1,
                }}
                data-active={selection === n.id || !!active}
                data-xray={xray}
                data-selected={selection === n.id}
              >
                <button className="pd-label" onClick={() => select(n.id)}>
                  <code>{number(n.i)}</code>
                  <strong>{n.title}</strong>
                  {active && <i />}
                  {pending && <small className="pd-warn">{t('待确认', 'Review')}</small>}
                </button>
                <button className="pd-tile" onClick={() => select(n.id)}>
                  {shot ? (
                    <Thumbnail key={shot.id} id={shot.id} />
                  ) : !xray || inputs.length || outputs.length || b ? (
                    <div className="pd-command">
                      {!xray && (
                        <strong title={n.entry}>
                          {url ? <Globe /> : n.symbol ? <BookOpen /> : <Terminal />}
                          <span>{n.entry}</span>
                        </strong>
                      )}
                      {!xray && source && (
                        <div>
                          <small>{t('源码', 'Source')}</small>
                          <code title={source}>{source}</code>
                        </div>
                      )}
                      {inputs.length > 0 && (
                        <div>
                          <small>{t('来自', 'From')}</small>
                          <span>{inputs.map((l) => nodes.get(l.fromId)?.title).join(' · ')}</span>
                        </div>
                      )}
                      {outputs.length > 0 && (
                        <div>
                          <small>{t('流向', 'To')}</small>
                          <span>{outputs.map((l) => nodes.get(l.toId)?.title).join(' · ')}</span>
                        </div>
                      )}
                      {b && (
                        <div className="pd-result">
                          <small>{t('验证', 'Check')}</small>
                          <span title={b.summary}>
                            {b.summary}
                            {b.reference &&
                              b.reference.trim() !== n.entry.trim() &&
                              b.reference !== b.summary && <small>{b.reference}</small>}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : null}
                  {xray && (
                    <span className="pd-insight">
                      <span className="pd-insight-head">
                        {route ? <Globe /> : n.symbol ? <BookOpen /> : <Terminal />}
                        {route ? t('路由', 'Route') : n.symbol ? t('入口', 'Entry') : t('命令', 'Command')}
                        <span
                          className="pd-check"
                          data-state={stale ? 'stale' : verified ? 'verified' : 'unchecked'}
                        >
                          <StatusIcon />
                          {status}
                        </span>
                      </span>
                      <code title={n.entry}>{n.entry}</code>
                      {(n.sourcePath || n.symbol) && (
                        <span
                          className="pd-source"
                          title={[n.sourcePath, n.symbol].filter(Boolean).join(' · ')}
                        >
                          <FileCode />
                          <code>{n.sourcePath || n.symbol}</code>
                          {n.sourcePath && n.symbol && <small>{n.symbol}</small>}
                        </span>
                      )}
                    </span>
                  )}
                </button>
                {url && !timeline && !xray && (
                  <button
                    className="pd-focus"
                    title={t('聚焦网页并圈点', 'Focus and annotate')}
                    onClick={() =>
                      focusPreview({
                        url,
                        scenarioId: n.id,
                        ...(changes.length ? { changeId: changes.at(-1)!.id } : {}),
                      }).catch(report)
                    }
                  >
                    <ArrowUpRight />
                  </button>
                )}
                {xray && alerts.length > 0 && (
                  <button
                    className={'pd-alert ' + (missing || n.brokenIn || n.brokenOut ? 'pd-danger' : 'pd-warn')}
                    onClick={() => select(n.id)}
                  >
                    {alerts.join(' · ')}
                  </button>
                )}
              </div>
            );
          })}
      </div>
      {!history && (
        <button
          className="pd-project"
          onClick={() => select('*')}
          title={t('反馈与改动', 'Feedback & changes')}
        >
          {project.title}{' '}
          <small>{book.project.definition.slice(0, 54) || t('反馈与改动', 'Feedback & changes')} ⌄</small>
        </button>
      )}
      <div className="pd-zoom">
        <Icon title={t('缩小', 'Zoom out')} onClick={() => zoom(0.8)}>
          <Minus />
        </Icon>
        <button onClick={() => zoom(1 / z)}>{Math.round(z * 100)}%</button>
        <Icon title={t('放大', 'Zoom in')} onClick={() => zoom(1.25)}>
          <Plus />
        </Icon>
        <Icon title={t('适配画布', 'Fit canvas')} onClick={fit}>
          <Maximize />
        </Icon>
      </div>
      {timeline && (
        <div className="pd-time">
          <small>
            {new Date(timeline.at).toLocaleString(locale)} · {actionName(timeline.action, t)} ·{' '}
            {(target && target.title) ?? project.title}
          </small>
          <input
            aria-label={t('演进时间轴', 'Timeline')}
            type="range"
            min="0"
            max={events.length - 1}
            value={events.indexOf(timeline)}
            onChange={(e) => {
              select('');
              seek(events[e.target.valueAsNumber]?.sequence);
            }}
          />
        </div>
      )}
      <svg
        className="pd-map"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          move({
            z,
            x: size.w / 2 - ((e.clientX - r.left) / r.width) * width * z,
            y: size.h / 2 - ((e.clientY - r.top) / r.height) * height * z,
          });
        }}
      >
        {graph.map((n) => (
          <rect
            key={n.id}
            x={n.x}
            y={n.y}
            width={W}
            height={n.h}
            fill={selection === n.id ? 'var(--ink)' : 'var(--line)'}
          />
        ))}
        <rect
          x={left}
          y={top}
          width={size.w / z}
          height={size.h / z}
          fill="none"
          stroke="var(--muted)"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
  return (
    <>
      {canvas}
      {history && currentFrame && selection && (
        <HistoricalDetails key={JSON.stringify([sequence, selection])} frame={currentFrame} id={selection} />
      )}
    </>
  );
}

function actionName(action: string, t: (zh: string, en: string) => string) {
  const names: Record<string, string> = {
    'scenario.propose': t('提议场景', 'Scenario proposed'),
    'scenario.decide': t('审阅场景', 'Scenario reviewed'),
    'scenario.put': t('编辑场景', 'Scenario edited'),
    'scenario.link': t('连接场景', 'Link added'),
    'scenario.unlink': t('断开场景', 'Link removed'),
    'section.propose': t('提议章节', 'Chapter proposed'),
    'section.add': t('新增章节', 'Chapter added'),
    'section.confirm': t('确认章节', 'Chapter approved'),
    'capture.before': t('改前实景', 'Before'),
    'capture.after': t('改后实景', 'After'),
    'source.changed': t('源码变化', 'Source changed'),
    'source.verify': t('源码复验', 'Source verified'),
    'plan.approve': t('批准方案', 'Plan approved'),
    'change.create': t('新改动', 'Change created'),
    'signal.add': t('反馈', 'Feedback'),
    'decision.add': t('裁决', 'Decision'),
    'evidence.add': t('行为证据', 'Evidence'),
    'pica-bootstrap-product': t('扫描', 'Scan'),
    'pica-sync-drift': t('核对漂移', 'Check drift'),
    'pica-flow': 'Pica Flow',
  };
  return names[action] ?? t('项目更新', 'Project updated');
}

import { MenuItem } from './ui/Controls.tsx';
import { ModelPicker } from './ui/ModelPicker.tsx';
import { Select } from './ui/Select.tsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  AtSign,
  ChevronDown,
  Paperclip,
  Square,
  X,
  ArrowUpRight,
  CornerUpLeft,
  ArrowUpToLine,
  Mic,
  AudioLines,
  ChartPie,
} from 'lucide-react';
import { diagnostic, modelKey, providerProblem } from './models.ts';
import { api, models, workspaceStatus, Icon, Menu, uid, useDesk, type Draft } from './ui.tsx';
import type { Thread } from './shared.ts';
function Queue() {
  const {
      state: { queue: q },
      thread,
      t,
      report,
    } = useDesk(),
    threadId = thread.id;
  return (
    <>
      {q.queuedRuns.map(({ run, text }, i) => (
        <div className="wb-queued" key={run.id}>
          <span title={text}>{text}</span>
          {i > 0 && q.canReorder && (
            <Icon
              title={t('移到最前', 'Move to front')}
              onClick={() =>
                api
                  .reorderQueuedRun({ threadId, runId: run.id, beforeRunId: q.queuedRuns[0]!.run.id })
                  .catch(report)
              }
            >
              <ArrowUpToLine />
            </Icon>
          )}
          {q.canPromoteToSteer && q.activeRun && (
            <Icon
              title={t('立即插话', 'Steer now')}
              onClick={() =>
                api
                  .promoteQueuedRun({ threadId, queuedRunId: run.id, targetRunId: q.activeRun!.id })
                  .catch(report)
              }
            >
              <CornerUpLeft />
            </Icon>
          )}
          <Icon
            title={t('取消排队', 'Cancel queued message')}
            onClick={() => api.cancelQueuedRun({ threadId, runId: run.id }).catch(report)}
          >
            <X />
          </Icon>
        </div>
      ))}
      {q.isHeld && (
        <button onClick={() => api.resumeThreadQueue({ threadId }).catch(report)}>
          {t('继续队列', 'Resume queue')}
        </button>
      )}
    </>
  );
}
function Model() {
  const { thread, project, config, report, t } = useDesk();
  const list = models(config, project),
    selected = thread.modelSelection,
    active = list.find(
      (x) => x.selection.instanceId === selected.instanceId && x.selection.model === selected.model,
    );
  const issue = active ? providerProblem(active.provider, t) : t('模型不可用', 'Model unavailable');
  const name = active?.model.shortName ?? active?.model.name ?? selected.model;
  const choices = active?.model.capabilities?.optionDescriptors?.filter((o) => o.type === 'select');
  const level = choices?.find((o) => /reason|effort|thinking/i.test(o.id));
  const current =
    selected.options?.find((x) => x.id === level?.id)?.value ??
    level?.currentValue ??
    level?.options.find((x) => x.isDefault)?.id;
  function change(modelSelection: Thread['modelSelection']) {
    api.updateThreadMetadata({ threadId: thread.id, modelSelection }).catch(report);
  }
  return (
    <>
      <ModelPicker list={list} name={name} issue={issue} change={change} />
      {level && level.options.length > 0 && (
        <Select
          className="wb-level"
          label={level.label}
          value={String(current ?? '')}
          items={level.options.map((o) => ({ value: o.id, label: o.label, title: o.description }))}
          onChange={(value) =>
            change({
              ...selected,
              options: [
                ...(selected.options ?? []).filter((x) => x.id !== level.id),
                { id: level.id, value },
              ],
            })
          }
        />
      )}
    </>
  );
}
function ContextUsage() {
  const { state, thread, t, openThread, report } = useDesk();
  const [busy, set] = useState(false);
  const usage =
    state.projection.providerTurns.findLast((x) => x.tokenUsage)?.tokenUsage ??
    state.projection.providerThreads.find((x) => x.id === thread.activeProviderThreadId)?.contextUsage;
  const ratio = usage?.maxTokens ? Math.round((usage.usedTokens / usage.maxTokens) * 100) : null;
  if (!state.messages.length) return null;
  return (
    <Menu
      label={t('上下文', 'Context')}
      styleName="wb-usage"
      trigger={
        <>
          <ChartPie />
          {ratio !== null && `${ratio}%`}
        </>
      }
    >
      {usage && (
        <small>
          {usage.usedTokens.toLocaleString()}
          {usage.maxTokens ? ` / ${usage.maxTokens.toLocaleString()}` : ''} tokens
        </small>
      )}
      <MenuItem
        disabled={busy}
        onClick={() => {
          const targetThreadId = uid();
          set(true);
          api
            .summarizeToThread({ threadId: thread.id, targetThreadId })
            .then(() => openThread(targetThreadId))
            .catch(report)
            .finally(() => set(false));
        }}
      >
        {t('总结并新建线程', 'Summarize in a new thread')}
        <ArrowUpRight />
      </MenuItem>
    </Menu>
  );
}
function Voice() {
  const { thread, project, t, edit, report } = useDesk();
  const threadId = thread.id,
    projectId = project.id;
  const [recording, set] = useState(false);
  const [hint, describe] = useState('');
  async function inspect() {
    const info = await api.desktop.voiceInfo({ projectId });
    describe(
      info.microphone === 'unavailable'
        ? t('本机不支持听写', 'Dictation unavailable')
        : !info.supported
          ? t('请下载所选语言的离线听写包', 'Download offline dictation for this language')
          : info.microphone === 'denied' || info.speech === 'denied'
            ? t(
                '请在系统设置中允许麦克风和语音识别',
                'Allow microphone and speech recognition in system settings',
              )
            : '',
    );
  }
  const active = useRef<symbol | null>(null);
  function cancel() {
    if (!active.current) return;
    active.current = null;
    set(false);
    void api.desktop.cancelVoice({ threadId }).catch(report);
  }
  useLayoutEffect(() => {
    const hidden = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', hidden);
      cancel();
    };
  }, [threadId, projectId]);
  async function toggle() {
    if (active.current) return api.desktop.stopVoice({ threadId });
    const id = (active.current = Symbol());
    set(true);
    try {
      const result = await api.desktop.startVoice({ threadId, projectId });
      if (active.current === id && result?.threadId === threadId && document.hasFocus() && !document.hidden)
        edit((d) => ({ ...d, text: d.text + result.text }));
    } finally {
      if (active.current === id) {
        active.current = null;
        set(false);
      }
    }
  }
  return (
    <>
      {recording && (
        <Icon title={t('取消听写', 'Cancel dictation')} onClick={cancel}>
          <X />
        </Icon>
      )}
      <Icon
        title={recording ? t('停止并转写', 'Stop and transcribe') : hint || t('语音输入', 'Dictate')}
        onFocus={() => {
          if (!recording) void inspect().catch(report);
        }}
        aria-pressed={recording}
        onClick={() => toggle().catch(report)}
      >
        {recording ? <AudioLines /> : <Mic />}
      </Icon>
    </>
  );
}
export function Composer() {
  const {
    thread,
    draft: d,
    edit,
    state,
    cwd,
    t,
    preferences,
    report,
    online,
    config,
    project,
    settings,
    workspaceProblem,
  } = useDesk();
  const selected = thread.modelSelection;
  const provider = config.providers.find((p) => p.instanceId === selected.instanceId);
  const entry = models(config, project).find((x) => x.key === modelKey(selected));
  const [failure, fail] = useState('');
  useEffect(() => fail(''), [selected.instanceId, selected.model, provider?.checkedAt]);
  const field = useRef<HTMLTextAreaElement>(null);
  const [busy, wait] = useState(false),
    [paths, results] = useState<string[]>([]),
    [cursor, move] = useState(d.text.length),
    [index, highlight] = useState(0);
  const threadId = thread.id,
    running = state.queue.activeRun,
    query = cursor < 0 ? undefined : d.text.slice(0, cursor).match(/(?:^|\s)@([^\s@]*)$/)?.[1];
  useEffect(() => {
    let live = true;
    results([]);
    highlight(0);
    const timer = setTimeout(() => {
      if (query !== undefined)
        api
          .searchEntries({ cwd, query, limit: 12 })
          .then((x) => {
            if (live) results(x.entries.map((e) => e.path));
          })
          .catch(report);
    }, 100);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, cwd]);
  const focus = () => requestAnimationFrame(() => field.current?.focus());
  function insert(path: string) {
    if (query === undefined) return;
    const text = d.text.slice(0, cursor - query.length - 1) + d.text.slice(cursor);
    edit((x) => ({ ...x, text, mentions: [...new Set([...(x.mentions ?? []), path])] }));
    move(-1);
    focus();
  }
  const files = (items: Draft['attachments']) => {
    if (items?.length) edit((x) => ({ ...x, attachments: [...(x.attachments ?? []), ...items] }));
    focus();
  };
  const chips = (['mentions', 'attachments', 'annotations', 'reviews'] as const).flatMap(
    (key) =>
      d[key]?.map((item, i) => {
        const label =
          typeof item === 'string'
            ? '@' + item
            : 'filePath' in item
              ? `${item.filePath}:${item.side === 'old' ? '−' : '+'}${item.startLine} · ${item.comment}`
              : 'pageUrl' in item
                ? item.comment || item.pageTitle || item.pageUrl
                : item.name;
        const image =
          typeof item === 'string'
            ? null
            : 'screenshot' in item
              ? item.screenshot?.dataUrl
              : 'dataUrl' in item
                ? item.dataUrl
                : null;
        return (
          <button
            type="button"
            title={label}
            disabled={busy}
            key={key + i}
            onClick={() => {
              if (key === 'attachments' && typeof item === 'object' && 'id' in item && item.id)
                api.deleteAttachment({ attachmentId: item.id }).catch(report);
              edit((x) => ({ ...x, [key]: x[key]?.filter((_, j) => i !== j) }));
            }}
          >
            {image && <img src={image} />}
            <span>{label}</span>
            <X />
          </button>
        );
      }) ?? [],
  );
  const enabled = online && !workspaceProblem && !busy && !!(d.text.trim() || chips.length),
    mode = preferences.followUpBehavior;
  async function send(dispatchMode: 'auto' | 'queue' | 'steer' = running ? mode : 'auto') {
    if (!enabled) return;
    if (!entry?.rank) {
      const issue = provider && providerProblem(provider, t);
      fail(
        issue && provider
          ? diagnostic(provider.unavailableReason ?? provider.message ?? issue)
          : t(
              '当前模型已停用或不在可用列表中，请重新选择。',
              'This model is no longer available. Choose another.',
            ),
      );
      return;
    }
    wait(true);
    fail('');
    try {
      if ((await workspaceStatus(project, thread)) !== 'ready') {
        report(t('工作目录不存在或无法访问，请检查文件夹权限。', 'Workspace missing or inaccessible.'));
        return;
      }
      const message = await api.composeMessage(d);
      await api.startThreadTurn({
        threadId,
        message,
        dispatchMode,
        interactionMode: thread.interactionMode,
        runtimeMode: thread.runtimeMode,
        modelSelection: thread.modelSelection,
      });
      edit((x) => ({
        text: x.text === d.text ? '' : x.text,
        mentions: x.mentions?.slice(d.mentions?.length ?? 0) ?? [],
        reviews: x.reviews?.slice(d.reviews?.length ?? 0) ?? [],
        attachments: x.attachments?.slice(d.attachments?.length ?? 0) ?? [],
        annotations: x.annotations?.slice(d.annotations?.length ?? 0) ?? [],
      }));
      move(0);
    } catch (e) {
      fail(diagnostic(e instanceof Error ? e.message : String(e)));
    } finally {
      wait(false);
      focus();
    }
  }
  return (
    <div className="wb-compose-wrap">
      <Queue />
      {failure && (
        <div role="alert" className="wb-issue">
          {failure}
          <button onClick={settings}>{t('模型与 Provider', 'Models & providers')} ↗</button>
        </div>
      )}
      <div className="wb-composer">
        {paths.length > 0 && (
          <div className="wb-match">
            {paths.map((path, i) => (
              <button
                key={path}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(path)}
                aria-pressed={index === i}
              >
                {path}
              </button>
            ))}
          </div>
        )}
        {chips.length > 0 && <div className="wb-chips">{chips}</div>}
        <textarea
          ref={field}
          disabled={busy}
          rows={2}
          value={d.text}
          placeholder={t('输入消息，或引用文件与批注…', 'Message or reference files and comments…')}
          onSelect={(e) => move(e.currentTarget.selectionStart)}
          onChange={(e) => {
            const text = e.target.value;
            edit((x) => ({ ...x, text }));
            move(e.target.selectionStart);
          }}
          onPaste={(e) => {
            const images = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
            if (!images.length) return;
            e.preventDefault();
            for (const f of images) {
              const r = new FileReader();
              r.onload = () =>
                files([
                  {
                    type: 'image',
                    name: f.name,
                    mimeType: f.type,
                    sizeBytes: f.size,
                    dataUrl: String(r.result),
                  },
                ]);
              r.readAsDataURL(f);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (paths.length) {
              if (e.key === 'Escape') {
                results([]);
                return;
              }
              if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                e.preventDefault();
                highlight((index + (e.key === 'ArrowDown' ? 1 : -1) + paths.length) % paths.length);
                return;
              }
              if (e.key === 'Tab' || e.key === 'Enter') {
                e.preventDefault();
                insert(paths[index]!);
                return;
              }
            }
            const shortcut = preferences.sendShortcut;
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              (e.metaKey ||
                e.ctrlKey ||
                shortcut === 'enter' ||
                (shortcut === 'mod-enter-multiline' && !d.text.includes('\n')))
            ) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="wb-toolbar">
          <Model />
          <Icon
            title={t('引用文件', 'Mention file')}
            onClick={() => {
              const text = d.text + (d.text && !/\s$/.test(d.text) ? ' @' : '@');
              edit((x) => ({ ...x, text }));
              move(text.length);
              focus();
            }}
          >
            <AtSign />
          </Icon>
          <Icon
            title={t('添加附件', 'Attach files')}
            onClick={() => api.desktop.chooseAttachments().then(files).catch(report)}
          >
            <Paperclip />
          </Icon>
          <div className="wb-flex" />
          <ContextUsage />
          <Voice />
          {running && (
            <Icon
              title={t('中断', 'Interrupt')}
              onClick={() => api.interruptThreadTurn({ threadId, runId: running.id }).catch(report)}
            >
              <Square fill="currentColor" />
            </Icon>
          )}
          {running && enabled && (
            <Menu label={t('跟进方式', 'Follow up')} trigger={<ChevronDown />}>
              <MenuItem onClick={() => send('steer')}>{t('立即插话', 'Steer now')}</MenuItem>
              <MenuItem onClick={() => send('queue')}>{t('排队', 'Queue')}</MenuItem>
            </Menu>
          )}
          <button
            className="wb-send"
            disabled={!enabled}
            title={running ? (mode === 'queue' ? t('排队', 'Queue') : t('插话', 'Steer')) : t('发送', 'Send')}
            onClick={() => send()}
          >
            <ArrowUp />
          </button>
        </div>
      </div>
    </div>
  );
}

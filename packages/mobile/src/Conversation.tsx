import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GitMerge, GitPullRequest, Upload, Rewind } from 'lucide-react';
import type { Detail, Project, Review, Thread, Delivery } from '@pica/companion-client';
import { onActive } from './native.ts';
import { client, Mark, Sheet, time, useApp, type Translate } from './common.tsx';
import { Composer, Latest } from './Projects.tsx';

function Comparison({ review }: { review: Review }) {
  const { t } = useApp();
  const before = useRef<HTMLImageElement>(null),
    after = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false),
    [held, hold] = useState(false),
    [failed, fail] = useState(false);
  const pointer = useRef<number | null>(null);
  function release() {
    pointer.current = null;
    hold(false);
  }
  useEffect(() => {
    release();
    setReady(false);
    const a = after.current,
      b = before.current;
    if (!a || !b) return;
    let live = true;
    void Promise.all([a.decode(), b.decode()])
      .then(() => {
        if (live && a.naturalWidth === b.naturalWidth && a.naturalHeight === b.naturalHeight) setReady(true);
      })
      .catch(() => {});
    const stop = onActive((active) => {
      if (!active) release();
    });
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      live = false;
      stop();
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, [review.after, review.before]);
  if (!review.after) return null;
  if (failed) return <small>{t('图片无法打开', 'Image unavailable')}</small>;
  return (
    <figure>
      <div
        className="proof"
        data-held={held}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (!ready || !e.isPrimary || e.button !== 0) return;
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          hold(true);
        }}
        onPointerMove={(e) => {
          if (pointer.current !== e.pointerId) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            release();
        }}
        onPointerLeave={release}
        onLostPointerCapture={release}
        onPointerCancel={release}
        onPointerUp={release}
      >
        <img
          ref={after}
          draggable={false}
          onError={() => fail(true)}
          src={review.after}
          alt={t('改后', 'After')}
        />
        {review.before && (
          <img ref={before} draggable={false} src={review.before} alt={t('改前', 'Before')} />
        )}
      </div>
      {ready && (
        <figcaption>
          <Rewind size={14} />
          {held ? t('改前', 'Before') : t('长按画面看改前', 'Hold image to see before')}
        </figcaption>
      )}
    </figure>
  );
}
function deliveryText(offer: Delivery, t: Translate) {
  const { action, consequence, source, target } = offer;
  if (action === 'merge') return t(consequence, `Merge ${source} into ${target} on your computer.`);
  if (action === 'push') return t(consequence, `Update remote branch ${target}.`);
  const match = consequence.match(/^将推送到 (.+)（(.+)），向 /u);
  if (!match && consequence !== `向 ${target} 创建合并请求。`) return consequence;
  return t(
    consequence,
    match
      ? `Push to ${match[1]} (${match[2] === '新分支' ? 'new branch' : match[2]}), then create a pull request against ${target}.`
      : `Create a pull request against ${target}.`,
  );
}
function Actions({ detail }: { detail: Detail }) {
  const { t, show, panel, busy, run, online, state } = useApp();
  const [version, capture] = useState(''),
    [note, write] = useState('');
  const review = detail.review;
  const offer = detail.delivery;
  const pending = state.outbox.filter(
    (i) =>
      i.projectId === detail.projectId &&
      i.threadId === detail.threadId &&
      (i.status === 'submitted' || i.status === 'delivered') &&
      !i.reason,
  );
  const reviewing = pending.some((i) => i.kind === 'accept' || i.kind === 'reject');
  const delivering = pending.some((i) => i.kind === 'deliver');
  const canReview = review?.canReview && state.permissions.includes('review');
  const canDeliver = offer && online && state.permissions.includes('deliver');
  const identity = JSON.stringify([detail.version, review?.id, offer?.proposal]);
  const open = (action: 'comment' | 'reject' | 'deliver') => {
    capture(identity);
    write('');
    show(action);
  };
  const changed = identity !== version;
  const label =
    offer?.action === 'merge'
      ? t('合并分支', 'Merge')
      : offer?.action === 'push'
        ? t('推送', 'Push')
        : t('创建 PR', 'Create PR');
  const Icon = offer?.action === 'merge' ? GitMerge : offer?.action === 'push' ? Upload : GitPullRequest;
  return (
    <>
      {review && (
        <article className="review">
          {review.title !== detail.title && <h2>{review.title}</h2>}
          {review.summary && review.summary !== detail.messages.at(-1)?.text && <p>{review.summary}</p>}
          <Comparison key={review.id} review={review} />
        </article>
      )}
      {canReview && (
        <div className="actions">
          <button disabled={busy || reviewing} onClick={() => open('comment')}>
            {t('写意见', 'Comment')}
          </button>
          <button className="outline" disabled={busy || reviewing} onClick={() => open('reject')}>
            {t('打回', 'Return')}
          </button>
          <button
            disabled={busy || reviewing}
            className="primary"
            onClick={() => run(() => client.review('accept'))}
          >
            {t('通过', 'Accept')}
          </button>
        </div>
      )}
      {canDeliver && (
        <button
          className={canReview ? 'deliver' : 'primary'}
          disabled={busy || delivering}
          onClick={() => open('deliver')}
        >
          <Icon size={17} />
          {label}
        </button>
      )}
      {(panel === 'comment' || panel === 'reject') && (
        <Sheet title={panel === 'comment' ? t('写意见', 'Comment') : t('打回原因', 'Request changes')}>
          {changed || !canReview ? (
            <p>{t('审阅内容已更新，请重新核对。', 'Review changed. Check it again.')}</p>
          ) : (
            <>
              <textarea
                rows={4}
                autoFocus
                value={note}
                maxLength={8000}
                placeholder={t('写下意见…', 'Your feedback…')}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="primary"
                disabled={busy || reviewing || !note.trim()}
                onClick={() =>
                  run(async () => {
                    await client.review(panel, note.trim());
                    show(null);
                  })
                }
              >
                {panel === 'reject' ? t('确认打回', 'Request changes') : t('保存意见', 'Save comment')}
              </button>
            </>
          )}
        </Sheet>
      )}
      {panel === 'deliver' && (
        <Sheet title={t('核准交付', 'Confirm delivery')}>
          {changed || !canDeliver || !offer ? (
            <p>{t('连接或交付内容已变化，请重新核对。', 'Connection or proposal changed. Review again.')}</p>
          ) : (
            <>
              <p>{deliveryText(offer, t)}</p>
              <dl>
                <dt>{t('来源', 'Source')}</dt>
                <dd>
                  <bdi>{offer.source}</bdi>
                  <code>{offer.sourceCommit}</code>
                </dd>
                <dt>{t('目标', 'Target')}</dt>
                <dd>
                  <bdi>{offer.target}</bdi>
                  <code>{offer.targetCommit ?? t('新分支', 'New branch')}</code>
                </dd>
              </dl>
              <button
                className="primary"
                disabled={busy || delivering}
                onClick={() =>
                  run(async () => {
                    await client.deliver();
                    show(null);
                  })
                }
              >
                {t('确认', 'Confirm ')}
                {label}
              </button>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
export function Conversation({ project, thread }: { project: Project; thread: Thread }) {
  const { state, t, run } = useApp();
  const detail =
    state.detail?.projectId === project.id && state.detail.threadId === thread.id ? state.detail : null;
  const items = state.outbox.filter((i) => i.projectId === project.id && i.threadId === thread.id);
  const scroll = useRef<HTMLElement>(null),
    bottom = useRef(true);
  useLayoutEffect(() => {
    if (!detail || !scroll.current) return;
    const pane = scroll.current;
    const follow = () => {
      if (bottom.current) pane.scrollTop = pane.scrollHeight;
    };
    follow();
    const observer = new ResizeObserver(follow);
    observer.observe(pane);
    observer.observe(pane.firstElementChild!);
    return () => observer.disconnect();
  }, [!!detail]);
  if (!detail)
    return (
      <main className="empty">
        {state.syncing
          ? t('同步中…', 'Syncing…')
          : t('等待电脑同步对话', 'Waiting for the computer to sync this thread')}
        {!state.syncing && (
          <button onClick={() => run(() => client.open(project.id, thread.id))}>
            {t('刷新', 'Refresh')}
          </button>
        )}
      </main>
    );
  return (
    <>
      <main
        ref={scroll}
        onScroll={(e) => {
          const p = e.currentTarget;
          bottom.current = p.scrollHeight - p.clientHeight - p.scrollTop < 60;
        }}
      >
        <div className="stream">
          {!detail.messages.length && !detail.review && !detail.delivery && (
            <small>{t('暂无可查看的消息', 'No messages to display')}</small>
          )}
          {detail.messages.map((m) => (
            <article className={m.role} key={m.id}>
              <header>
                {m.role === 'user' ? (
                  t('你', 'You')
                ) : (
                  <>
                    <Mark />
                    Pica
                  </>
                )}
                <time>{time(m.createdAt, t)}</time>
              </header>
              <p>{m.text}</p>
            </article>
          ))}
          <Actions detail={detail} />
          <Latest items={items} />
        </div>
      </main>
      {detail.canReply && state.permissions.includes('dispatch') && (
        <Composer
          placeholder={t('继续对话…', 'Reply…')}
          submit={async (text) => {
            bottom.current = true;
            return client.reply(text);
          }}
        />
      )}
    </>
  );
}

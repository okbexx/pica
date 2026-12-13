import { useLayoutEffect, useRef, useState } from 'react';
import { Scan } from 'lucide-react';
import type { SandboxReview, SandboxVerdict } from '@pica/desktop/contract';
import type { SettingsViewProps } from './shared.ts';
import { api, Logo } from './ui.tsx';
import { Rewind } from './Rewind.tsx';

const { preview, sandbox } = api;
type Demo = Awaited<ReturnType<typeof sandbox.open>>;
type Annotation = NonNullable<Awaited<ReturnType<typeof preview.pick>>>['annotation'];

export function Sandbox({
  locale,
  t,
  close,
  report,
}: Pick<SettingsViewProps, 'locale' | 't' | 'close' | 'report'>) {
  const anchor = useRef<HTMLDivElement>(null);
  const [demo, setDemo] = useState<Demo>(),
    [label, rename] = useState(''),
    [note, annotate] = useState<Annotation>(),
    [picking, pick] = useState(false),
    [review, compare] = useState<SandboxReview>(),
    [busy, wait] = useState(false),
    [verdict, decide] = useState<SandboxVerdict>();
  useLayoutEffect(() => {
    const el = anchor.current!;
    const bounds = () => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    let live = true;
    let active: Demo | undefined;
    const observer = new ResizeObserver(() => {
      if (active) void preview.resize({ ...active, bounds: bounds() }).catch(report);
    });
    sandbox
      .open({ bounds: bounds(), locale })
      .then((tab) => {
        if (!live) return sandbox.close(tab);
        active = tab;
        setDemo(tab);
        rename(tab.suggestion);
        observer.observe(el);
      })
      .catch((error) => {
        if (live) {
          report(error);
          close();
        }
      });
    return () => {
      live = false;
      observer.disconnect();
      if (active) void sandbox.close(active).catch(report);
    };
  }, []);
  async function select(tab: Demo) {
    if (picking) return preview.cancelPick(tab);
    pick(true);
    try {
      const result = await preview.pick({ ...tab, locale });
      if (result) annotate(result.annotation);
    } finally {
      pick(false);
    }
  }
  async function update(tab: Demo, decision?: SandboxVerdict) {
    wait(true);
    try {
      if (review && decision) {
        const result = await sandbox.decide({ ...tab, revision: review.revision, verdict: decision });
        decide(result.verdict);
        if (result.verdict === 'accept') rename(result.label);
        compare(undefined);
        if (review.rewind) await preview.show(tab);
      } else {
        const next = await sandbox.apply({ ...tab, label });
        if (next.rewind) await preview.hide(tab);
        compare(next);
      }
    } finally {
      wait(false);
    }
  }
  return (
    <div className="wb-demo">
      <header className="drag">
        <Logo size={22} /> Pica <small>{t('本地样例', 'Local sample')}</small>
        <button disabled={busy || !demo} onClick={close}>
          {t('退出体验', 'Exit sample')}
        </button>
      </header>
      <section>
        <div>
          <h2>{t('让选片按钮更清楚', 'Clarify the selection button')}</h2>
          {note && (
            <figure>
              {note.screenshot && <img src={note.screenshot.dataUrl} alt="" />}
              <figcaption>{note.comment}</figcaption>
            </figure>
          )}
          {review && demo ? (
            <>
              <details open>
                <summary>{review.file}</summary>
                <pre>{review.diff}</pre>
              </details>
              <footer>
                {(['reject', 'accept'] as const).map((value) => (
                  <button
                    key={value}
                    className={value === 'accept' ? 'primary' : ''}
                    disabled={busy}
                    onClick={() => update(demo, value).catch(report)}
                  >
                    {value === 'accept' ? t('接受', 'Accept') : t('打回', 'Reject')}
                  </button>
                ))}
              </footer>
            </>
          ) : verdict === 'accept' ? (
            <p>{t(`已接受「${label.trim()}」`, `Accepted “${label.trim()}”`)}</p>
          ) : (
            demo && (
              <>
                <button onClick={() => select(demo).catch(report)} disabled={busy}>
                  <Scan />
                  {picking
                    ? t('取消圈点', 'Cancel annotation')
                    : t(`圈点「${demo.originalLabel}」`, `Annotate “${demo.originalLabel}”`)}
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    e.currentTarget.querySelector('input')?.blur();
                    void update(demo).catch(report);
                  }}
                >
                  <label>
                    {t('按钮名称', 'Button label')}
                    <input
                      maxLength={32}
                      value={label}
                      disabled={busy}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  <footer>
                    {verdict === 'reject' && <small>{t('已恢复原文', 'Original restored')}</small>}
                    <button
                      className="primary"
                      disabled={busy || picking || !label.trim() || label.trim() === demo.originalLabel}
                    >
                      {t('应用改名', 'Apply rename')}
                    </button>
                  </footer>
                </form>
              </>
            )
          )}
        </div>
      </section>
      <div className="wb-stage">
        <div ref={anchor} className="wb-anchor">
          {review?.rewind && <Rewind {...review.rewind} t={t} />}
        </div>
      </div>
    </div>
  );
}

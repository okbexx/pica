import { useEffect, useRef, useState } from 'react';
import { Rewind as Back } from 'lucide-react';
import { matches } from './ui.tsx';
import type { Translate } from './shared.ts';
export function Rewind({
  before,
  after,
  t,
  shortcut = 'Space',
}: {
  before: string;
  after: string;
  t: Translate;
  shortcut?: string;
}) {
  const [ready, setReady] = useState(false),
    [held, hold] = useState(false),
    [failed, fail] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    hold(false);
    fail(false);
    setReady(false);
    const images = Array.from(root.current!.querySelectorAll('img'));
    Promise.all(images.map((x) => x.decode()))
      .then(() => {
        if (live) setReady(true);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [before, after]);
  useEffect(() => {
    if (!ready) return;
    const el = root.current!;
    if (!document.activeElement?.closest('input,textarea,[contenteditable],.xterm'))
      el.focus({ preventScroll: true });
    const release = () => hold(false);
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return release();
      if (
        e.defaultPrevented ||
        document.querySelector('[data-overlay][data-open]') ||
        e.repeat ||
        !matches(e, shortcut) ||
        e.isComposing ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest('input,textarea,select,[contenteditable],.xterm,button:not(.wb-hold)')
      )
        return;
      e.preventDefault();
      hold(true);
    };
    const stop = window.pica.desktop.onWindowBlur(release);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', release);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      stop();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', release);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
    };
  }, [ready, shortcut]);
  return (
    <div
      ref={root}
      className="wb-rewind"
      tabIndex={-1}
      onPointerDown={(e) => {
        if (ready) {
          e.currentTarget.setPointerCapture(e.pointerId);
          hold(true);
        }
      }}
      onPointerUp={() => hold(false)}
      onLostPointerCapture={() => hold(false)}
      onPointerCancel={() => hold(false)}
      onPointerMove={(e) => {
        if (e.buttons && Math.hypot(e.movementX, e.movementY) > 4) hold(false);
      }}
    >
      <img draggable={false} alt={t('改后', 'After')} src={after} />
      <img
        draggable={false}
        alt={t('改前', 'Before')}
        src={before}
        style={{ opacity: ready && held ? 1 : 0 }}
      />
      {ready && (
        <button className="wb-hold">
          <Back />
          {held ? t('改前', 'Before') : t(`按住 ${shortcut} 看改前`, `Hold ${shortcut} to rewind`)}
        </button>
      )}
      {failed && <span>{t('无法读取图片', 'Image unavailable')}</span>}
    </div>
  );
}

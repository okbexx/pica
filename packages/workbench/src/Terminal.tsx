import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { SquareTerminal, Trash2, RotateCw } from 'lucide-react';
import type { SettingsViewProps } from './shared.ts';
import { api, Icon, useDesk } from './ui.tsx';
export function TerminalSurface({
  target,
  cwd,
  preferences: p,
  theme,
  report,
  online = true,
  ready,
  end,
}: Pick<SettingsViewProps, 'preferences' | 'theme' | 'report'> & {
  target: { threadId: string; terminalId: string };
  cwd?: string;
  online?: boolean;
  ready?: (open: boolean) => void;
  end?: (exited: boolean) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!online) return;
    const el = element.current!,
      css = getComputedStyle(el);
    const terminal = new Terminal({
        fontSize: p.fontSizeTerminal,
        fontFamily: p.fontFamilyTerminal || p.fontFamilyCode || 'monospace',
        cursorBlink: true,
        theme: { background: css.backgroundColor, foreground: css.color, cursor: css.color },
      }),
      fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(el);
    fit.fit();
    let live = true,
      detach: (() => void) | undefined;
    ready?.(false);
    end?.(false);
    const ob = new ResizeObserver(() => {
      if (el.clientHeight && el.clientWidth) fit.fit();
    });
    ob.observe(el);
    document.fonts.ready.then(() => {
      if (live) fit.fit();
    });
    const start = cwd
      ? api.openTerminal({ ...target, cwd, cols: terminal.cols, rows: terminal.rows })
      : Promise.resolve();
    start
      .then(() => {
        if (!live) return;
        ready?.(true);
        detach = api.attachTerminal(
          target,
          (e) => {
            if (e.update.type === 'reset') terminal.reset();
            if (e.update.type !== 'none') terminal.write(e.update.data);
            end?.(['closed', 'exited', 'error'].includes(e.status));
          },
          report,
        );
        terminal.onData((data) => api.writeTerminal({ ...target, data }).catch(report));
        const resize = ({ cols, rows }: { cols: number; rows: number }) =>
          api.resizeTerminal({ ...target, cols, rows }).catch(report);
        terminal.onResize(resize);
        resize(terminal);
        terminal.focus();
      })
      .catch(report);
    return () => {
      live = false;
      ob.disconnect();
      detach?.();
      terminal.dispose();
    };
  }, [
    target.threadId,
    target.terminalId,
    cwd,
    p.fontSizeTerminal,
    p.fontFamilyTerminal,
    p.fontFamilyCode,
    theme,
    online,
  ]);
  return <div ref={element} className="wb-xterm" />;
}
export default function Console({ close }: { close: () => void }) {
  const { thread, cwd, preferences: p, theme, t, report, online } = useDesk();
  const [exited, end] = useState(false),
    [opened, ready] = useState(false),
    [revision, restart] = useState(0);
  const target = { threadId: thread.id, terminalId: 'workspace' };
  return (
    <>
      <header>
        <SquareTerminal />
        {t('终端', 'Terminal')}
        <div className="wb-flex" />
        {exited && (
          <Icon
            title={t('重新启动', 'Restart')}
            onClick={() =>
              api
                .restartTerminal({ ...target, cwd, cols: 80, rows: 24 })
                .then(() => restart((n) => n + 1))
                .catch(report)
            }
          >
            <RotateCw />
          </Icon>
        )}
        <Icon
          disabled={!opened}
          title={t('关闭终端进程', 'Terminate session')}
          onClick={() =>
            api
              .closeTerminal({ ...target, deleteHistory: true })
              .then(close)
              .catch(report)
          }
        >
          <Trash2 />
        </Icon>
      </header>
      <TerminalSurface
        key={revision}
        target={target}
        cwd={cwd}
        preferences={p}
        theme={theme}
        report={report}
        online={online}
        ready={ready}
        end={end}
      />
    </>
  );
}

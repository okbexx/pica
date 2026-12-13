import { fontSize, fonts } from '../ui/typography.ts';
import { Select } from '../ui/Select.tsx';
import { useState } from 'react';
import { Choice, Field, Group, Row, Toggle, useSettings, type Pref } from './common.tsx';
export function Basic({
  pref,
  label,
  options,
  range,
  keywords,
}: {
  pref: Pref;
  label: string;
  options?: Record<string, string>;
  range?: [number, number];
  keywords?: string;
}) {
  const { data, configure } = useSettings();
  const v = data.values[pref];
  const save = (value: unknown) => configure({ [pref]: value });
  return (
    <Row label={label} pref={pref} keywords={keywords ?? Object.values(options ?? {}).join(' ')}>
      {options ? (
        <Choice
          label={label}
          options={options}
          value={String(v)}
          onChange={(x) => save(typeof v === 'number' ? Number(x) : x)}
        />
      ) : typeof v === 'boolean' ? (
        <Toggle label={label} value={v} onChange={save} />
      ) : typeof v === 'number' ? (
        <Field
          label={label}
          min={range?.[0] ?? 0}
          max={range?.[1] ?? 10000}
          value={v}
          onChange={(s) => save(Number(s))}
        />
      ) : (
        <Field
          label={label}
          placeholder="—"
          lines={Array.isArray(v)}
          value={Array.isArray(v) ? v.join('\n') : String(v ?? '')}
          onChange={(s) =>
            save(
              Array.isArray(v)
                ? s
                    .split('\n')
                    .map((x) => x.trim())
                    .filter(Boolean)
                : s,
            )
          }
        />
      )}
    </Row>
  );
}
export function General() {
  const {
    data: {
      values: { quietHours: q, voice },
    },
    t,
    configure,
    api,
    scoped,
    project,
    report,
  } = useSettings();
  const [devices, set] = useState<Awaited<ReturnType<typeof api.desktop.voiceInfo>>['devices']>([]);
  return (
    <>
      <Group>
        <Basic
          pref="locale"
          label={t('界面语言', 'Language')}
          options={{ 'zh-CN': '简体中文', en: 'English' }}
        />
        <Basic
          pref="sendShortcut"
          label={t('发送快捷键', 'Send message')}
          options={{
            enter: 'Enter',
            'mod-enter': '⌘ / Ctrl + Enter',
            'mod-enter-multiline': t('多行时用 ⌘ / Ctrl + Enter', '⌘ / Ctrl + Enter for multiline'),
          }}
        />
        <Basic
          pref="followUpBehavior"
          label={t('忙碌时跟进', 'Follow up while busy')}
          options={{ queue: t('排队', 'Queue'), steer: t('引导', 'Steer') }}
        />
        <Basic pref="confirmRiskyActions" label={t('高风险操作二次确认', 'Confirm high-risk actions')} />
      </Group>
      <Group>
        <Basic
          pref="notificationMode"
          label={t('桌面通知', 'Desktop notifications')}
          options={{
            off: t('关闭', 'Off'),
            notifications: t('仅通知', 'Notifications'),
            sound: t('仅声音', 'Sound'),
            'notifications-and-sound': t('通知与声音', 'Notifications and sound'),
          }}
        />
        <Basic pref="inAppNotificationsEnabled" label={t('应用内通知', 'In-app notifications')} />
        <Row label={t('免打扰时段', 'Quiet hours')} pref="quietHours">
          {q &&
            (['start', 'end'] as const).map((k) => (
              <label className="ps-control" key={k}>
                {k === 'start' ? t('开始', 'Start') : t('结束', 'End')}
                <input
                  type="time"
                  value={q[k]}
                  onChange={(e) => e.target.value && configure({ quietHours: { ...q, [k]: e.target.value } })}
                />
              </label>
            ))}
          <Toggle
            label={t('免打扰', 'Do not disturb')}
            value={!!q}
            onChange={(v) => configure({ quietHours: v ? { start: '22:00', end: '08:00' } : null })}
          />
        </Row>
      </Group>
      <Group>
        <Row label={t('语音麦克风', 'Microphone')} pref="voice">
          <Select
            label={t('麦克风', 'Microphone')}
            value={voice.device}
            onFocus={() =>
              api.desktop
                .voiceInfo(scoped && project ? { projectId: project.id } : {})
                .then((info) => set(info.devices))
                .catch(report)
            }
            onChange={(device) => configure({ voice: { ...voice, device } })}
            items={[
              { value: '', label: t('系统默认', 'System default') },
              ...(voice.device && !devices.some((d) => d.deviceId === voice.device)
                ? [{ value: voice.device, label: t('已选麦克风', 'Selected microphone') }]
                : []),
              ...devices.map((d, i) => ({
                value: d.deviceId,
                label: d.label || t(`麦克风 ${i + 1}`, `Microphone ${i + 1}`),
              })),
            ]}
          />
        </Row>
        <Row label={t('转写语言', 'Transcription language')}>
          <Field
            label={t('转写语言', 'Language')}
            value={voice.language}
            onChange={(language) => configure({ voice: { ...voice, language } })}
          />
        </Row>
        <Row label={t('转写去口癖', 'Remove filler words')}>
          <Toggle
            label={t('去口癖', 'Remove fillers')}
            value={voice.cleanFiller}
            onChange={(cleanFiller) => configure({ voice: { ...voice, cleanFiller } })}
          />
        </Row>
        <Row label={t('语音热词', 'Voice vocabulary')}>
          <Field
            lines
            label={t('每行一词', 'One per line')}
            value={voice.hotwords.join('\n')}
            onChange={(s) =>
              configure({
                voice: {
                  ...voice,
                  hotwords: s
                    .split('\n')
                    .map((x) => x.trim())
                    .filter(Boolean),
                },
              })
            }
          />
        </Row>
      </Group>
    </>
  );
}
export function Appearance() {
  const { t, configure, data } = useSettings();
  return (
    <>
      <Group>
        <Basic
          label={t('主题', 'Theme')}
          pref="theme"
          options={{
            light: t('冷白', 'Swiss light'),
            dark: t('石墨', 'Graphite'),
            system: t('跟随系统', 'System'),
          }}
        />
        <Basic label={t('对比度 (%)', 'Contrast (%)')} pref="appearanceContrast" range={[50, 200]} />
      </Group>
      <Group>
        {(
          [
            ['fontSizeInterface', 'fontFamilySans', t('界面', 'Interface'), 12, 20],
            ['fontSizePrompt', 'fontFamilyComposer', t('对话', 'Chat'), 12, 20],
            ['fontSizeCode', 'fontFamilyCode', t('代码', 'Code'), 10, 18],
            ['fontSizeTerminal', 'fontFamilyTerminal', t('终端', 'Terminal'), 8, 20],
          ] as const
        ).map(([size, family, label, min, max]) => (
          <div key={size} className="ps-font">
            <Basic pref={family} label={label + t('字体', ' font')} />
            <Row pref={size} label={label + t('字号', ' size')}>
              <Field
                label={label + t('字号', ' size')}
                min={fontSize(size, min)}
                max={fontSize(size, max)}
                step={fonts[size].step}
                value={fontSize(size, data.values[size])}
                onChange={(v) =>
                  configure({ [size]: Math.round((Number(v) - fonts[size].offset) / fonts[size].step) })
                }
              />
            </Row>
          </div>
        ))}
      </Group>
      <Group>
        <Basic
          label={t('差异布局', 'Diff layout')}
          pref="diffLayout"
          options={{ stacked: t('上下', 'Stacked'), split: t('并排', 'Split') }}
        />
        <Basic
          label={t('差异配色', 'Diff colors')}
          pref="diffColorScheme"
          options={{ 'red-green': t('红绿', 'Red and green'), 'blue-orange': t('蓝橙', 'Blue and orange') }}
        />
        <Basic
          label={t('工具调用', 'Tool calls')}
          pref="toolDensity"
          options={{ compact: t('紧凑', 'Compact'), expanded: t('展开', 'Expanded') }}
        />
        <Basic
          pref="panelAnimationDurationMs"
          label={t('面板动效 (ms)', 'Animation (ms)')}
          range={[0, 400]}
        />
      </Group>
    </>
  );
}
export function Shortcuts() {
  const {
    data: {
      values: { shortcuts },
    },
    configure,
    api,
    run,
    t,
    config,
  } = useSettings();
  return (
    <>
      <Group>
        {(
          [
            ['rewind', t('按住看改前', 'Hold to rewind')],
            ['product', t('切换线程与产品', 'Threads / product')],
            ['lens', t('切换画布透镜', 'Cycle lenses')],
          ] as const
        ).map(([key, label]) => (
          <Row key={key} label={label} pref="shortcuts">
            <Field
              value={shortcuts[key]}
              label={label}
              onChange={(s) => configure({ shortcuts: { ...shortcuts, [key]: s } })}
            />
          </Row>
        ))}
      </Group>
      <Group>
        {(
          [
            ['commandPalette.toggle', t('命令面板', 'Command palette')],
            ['chat.new', t('新建线程', 'New thread')],
            ['composer.workspace', t('切换工作树', 'Switch workspace')],
            ['thread.previous', t('上一线程', 'Previous thread')],
            ['thread.next', t('下一线程', 'Next thread')],
            ['terminal.toggle', t('终端', 'Terminal')],
            ['sidebar.toggle', t('侧栏', 'Sidebar')],
            ['diff.toggle', t('代码差异', 'Diff')],
            ['preview.toggle', t('预览', 'Preview')],
          ] as const
        ).map(([command, label]) => {
          const k = config.keybindings.findLast((rule) => rule.command === command)?.shortcut;
          const key = k
            ? [
                k.modKey && 'mod',
                k.ctrlKey && 'ctrl',
                k.metaKey && 'meta',
                k.shiftKey && 'shift',
                k.altKey && 'alt',
                k.key,
              ]
                .filter(Boolean)
                .join('+')
            : '';
          return (
            <Row key={command} label={label} keywords={command}>
              <Field
                label={label}
                value={key}
                onChange={(value) =>
                  run(() =>
                    value
                      ? api.upsertKeybinding({
                          command,
                          key: value,
                          ...(key ? { replace: { command, key } } : {}),
                        })
                      : api.removeKeybinding({ command, key }),
                  )
                }
              />
            </Row>
          );
        })}
      </Group>
    </>
  );
}

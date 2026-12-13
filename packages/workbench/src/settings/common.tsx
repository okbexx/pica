import { Input } from '../ui/Controls.tsx';
import { Combobox, Select } from '../ui/Select.tsx';
import { createContext, useContext, useState, type ReactNode, type FormEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { modelItems, modelKey } from '../models.ts';
import { Icon, models } from '../ui.tsx';
import type {
  Preferences,
  Project,
  ProductInput,
  ProductOutput,
  ProductSnapshot,
  SettingsViewProps,
  WorkbenchHost,
  Thread,
} from '../shared.ts';
export type Update = Parameters<WorkbenchHost['updateSettings']>[0];
type MapOfProjects = NonNullable<Update['patch']['projectSettingsOverrides']>;
export type Overrides = NonNullable<MapOfProjects[keyof MapOfProjects]>;
export type Pref = keyof Preferences;
export interface Settings extends SettingsViewProps {
  scoped: boolean;
  data: ProductOutput['preferences'];
  overrides: Overrides;
  book: ProductSnapshot | undefined;
  reload: () => Promise<void>;
  configure: (patch: Partial<Preferences>, reset?: Pref[]) => Promise<boolean>;
  server: (patch: Overrides, reset?: keyof Overrides) => Promise<boolean>;
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>;
  edit: (action: ProductInput['edit']['action']) => Promise<boolean>;
  query: string;
  domain: number;
}
export const SettingsContext = createContext<Settings | null>(null);
export const useSettings = () => useContext(SettingsContext)!;
export const formValues = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (key: string) => String(data.get(key) ?? '').trim();
};
export function fuzzy(label: string, query: string) {
  const text = label.toLowerCase();
  let i = 0;
  for (const ch of query.toLowerCase().replaceAll(/\s/g, '')) {
    i = text.indexOf(ch, i) + 1;
    if (!i) return false;
  }
  return true;
}
export function Reset({ pref, setting }: { pref?: Pref; setting?: keyof Overrides }) {
  const { t, data, overrides, configure, server, scoped } = useSettings();
  const source = pref
    ? data.sources[pref]
    : setting && Object.hasOwn(overrides, setting)
      ? 'project'
      : 'global';
  const label = scoped ? t('项目覆写', 'Project override') : t('全局默认', 'Global default');
  return source === (scoped ? 'project' : 'global') && (pref || scoped) ? (
    <Icon
      title={label + ' · ' + t('重置', 'Reset')}
      onClick={() => (pref ? configure({}, [pref]) : server({}, setting))}
    >
      <RotateCcw />
    </Icon>
  ) : null;
}
export function Group({ children }: { children: ReactNode }) {
  return <div className="ps-group">{children}</div>;
}
export function Row({
  label,
  children,
  pref,
  setting,
  keywords = '',
}: {
  label: string;
  children: ReactNode;
  pref?: Pref;
  setting?: keyof Overrides;
  keywords?: string;
}) {
  const { query } = useSettings();
  if (!fuzzy([label, pref, setting, keywords].join(' '), query)) return null;
  return (
    <div className="ps-row">
      <span>{label}</span>
      {children}
      {pref ? <Reset pref={pref} /> : setting ? <Reset setting={setting} /> : null}
    </div>
  );
}
export { Switch as Toggle } from '../ui/Controls.tsx';
export function Field({
  value,
  onChange,
  label,
  min,
  max,
  step,
  lines = false,
  placeholder,
}: {
  value: string | number;
  onChange: (value: string) => void;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  lines?: boolean;
  placeholder?: string;
}) {
  const props = {
    defaultValue: value,
    'aria-label': label,
    placeholder: placeholder ?? label,
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      if (!el.reportValidity()) {
        el.value = String(value);
        return;
      }
      if (el.value !== String(value)) onChange(el.value);
    },
  };
  return lines ? (
    <textarea key={value} {...props} />
  ) : (
    <Input
      step={step}
      key={value}
      {...props}
      type={typeof value === 'number' ? 'number' : 'text'}
      min={min}
      max={max}
      required={typeof value === 'number'}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
      }}
    />
  );
}
export function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Record<T, string>;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <Select
      label={label}
      value={value}
      onChange={(v) => onChange(v as T)}
      items={Object.keys(options).map((value) => ({ value, label: options[value as T] }))}
    />
  );
}
export function Remove({ onRemove }: { onRemove: () => void }) {
  const { t } = useSettings();
  const [ask, set] = useState(false);
  return ask ? (
    <>
      <button
        type="button"
        className="ps-red"
        onClick={() => {
          set(false);
          onRemove();
        }}
      >
        {t('确认删除', 'Confirm removal')}
      </button>
      <button type="button" onClick={() => set(false)}>
        {t('取消', 'Cancel')}
      </button>
    </>
  ) : (
    <button type="button" onClick={() => set(true)}>
      {t('删除', 'Remove')}
    </button>
  );
}
export type Selection = {
  instanceId: string;
  model: string;
  options?: { id: string; value: string | boolean }[];
};
export function Model({
  value,
  onChange,
  optional = true,
  forProject,
}: {
  value: Thread['modelSelection'] | ProductInput['launch']['modelSelection'] | null;
  onChange: (next: Selection | undefined) => void;
  optional?: boolean;
  forProject?: Project | undefined;
}) {
  const { config, t, scoped, project } = useSettings(),
    list = models(config, forProject ?? (scoped && project ? project : undefined));
  const index = list.findIndex(
    (m) => m.selection.model === value?.model && m.selection.instanceId === value.instanceId,
  );
  const level = list[index]?.model.capabilities?.optionDescriptors
    ?.filter((x) => x.type === 'select')
    .find((x) => /reason|effort|thinking/i.test(x.id));
  return (
    <div className="ps-model">
      <Combobox
        label={t('模型', 'Model')}
        value={index < 0 || !value ? '-1' : modelKey(value)}
        onChange={(v) => onChange(list.find((x) => x.key === v)?.selection)}
        items={[
          {
            value: '-1',
            disabled: !optional,
            label: index < 0 && value ? value.model : t('跟随默认', 'Default'),
          },
          ...modelItems(list, t),
        ]}
      />
      {level && value && (
        <Select
          label={level.label}
          value={String(value.options?.find((o) => o.id === level.id)?.value ?? '')}
          onChange={(next) => {
            const options = value.options?.filter((o) => o.id !== level.id) ?? [];
            if (next) options.push({ id: level.id, value: next });
            onChange({ ...value, options });
          }}
          items={[
            { value: '', label: t('默认', 'Default') },
            ...level.options.map((o) => ({ value: o.id, label: o.label })),
          ]}
        />
      )}
    </div>
  );
}

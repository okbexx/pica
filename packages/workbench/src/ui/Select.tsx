import { Select as S } from '@base-ui/react/select';
import { Combobox as C } from '@base-ui/react/combobox';
import { Check, ChevronDown, Search } from 'lucide-react';

type Item = { value: string; label: string; disabled?: boolean; title?: string | undefined };
type Props = {
  label: string;
  items: Item[];
  name?: string;
  value?: string | undefined;
  defaultValue?: string | undefined;
  required?: boolean;
  disabled?: boolean;
  onFocus?: () => void;
  onChange?: (value: string) => void;
  className?: string;
  display?: string;
};
function field({ name, items, disabled, required, value, defaultValue, onChange }: Props) {
  return {
    name,
    disabled: disabled || !items.length,
    required,
    value,
    defaultValue:
      value !== undefined
        ? undefined
        : items.some((i) => i.value === defaultValue)
          ? defaultValue
          : items.find((i) => !i.disabled)?.value,
    onValueChange: (next: string | null) => {
      if (next !== null) onChange?.(next);
    },
  };
}
function trigger({ label, onFocus, className = '' }: Props) {
  return { className: `ui-select ${className}`, 'aria-label': label, onFocus };
}
export function Select(props: Props) {
  return (
    <S.Root<string> {...field(props)} items={props.items}>
      <S.Trigger {...trigger(props)}>
        <S.Value>{(value) => props.items.find((i) => i.value === value)?.label ?? props.label}</S.Value>
        <ChevronDown />
      </S.Trigger>
      <S.Portal>
        <S.Positioner className="ui-layer" sideOffset={4} align="start" alignItemWithTrigger={false}>
          <S.Popup className="ui-popup" data-overlay="">
            <S.List className="ui-list">
              {props.items.map((i) => (
                <S.Item
                  key={i.value}
                  value={i.value}
                  disabled={i.disabled}
                  label={i.label}
                  title={i.title}
                  className="ui-item"
                >
                  <S.ItemText>{i.label}</S.ItemText>
                  <S.ItemIndicator>
                    <Check />
                  </S.ItemIndicator>
                </S.Item>
              ))}
            </S.List>
          </S.Popup>
        </S.Positioner>
      </S.Portal>
    </S.Root>
  );
}
export function Combobox(props: Props) {
  const labels = new Map(props.items.map((i) => [i.value, i]));
  const en = document.documentElement.lang === 'en';
  return (
    <C.Root<string>
      {...field(props)}
      items={Array.from(labels.keys())}
      itemToStringLabel={(key) => labels.get(key)?.label ?? key}
      autoHighlight
    >
      <C.Trigger {...trigger(props)}>
        <span>
          {props.display ?? <C.Value>{(value) => labels.get(value)?.label ?? props.label}</C.Value>}
        </span>
        <ChevronDown />
      </C.Trigger>
      <C.Portal>
        <C.Positioner className="ui-layer" sideOffset={4} align="start">
          <C.Popup className="ui-popup" data-overlay="">
            <label className="ui-filter">
              <Search />
              <C.Input
                onKeyDownCapture={(e) => {
                  if (e.nativeEvent.isComposing) e.stopPropagation();
                }}
                aria-label={props.label}
                placeholder={en ? 'Filter…' : '筛选…'}
              />
            </label>
            <C.Empty className="ui-empty">{en ? 'No matches' : '无匹配项'}</C.Empty>
            <C.List className="ui-list">
              {(key: string) => (
                <C.Item
                  key={key}
                  value={key}
                  title={labels.get(key)?.title}
                  disabled={labels.get(key)?.disabled}
                  className="ui-item"
                >
                  <span>{labels.get(key)?.label}</span>
                  <C.ItemIndicator>
                    <Check />
                  </C.ItemIndicator>
                </C.Item>
              )}
            </C.List>
          </C.Popup>
        </C.Positioner>
      </C.Portal>
    </C.Root>
  );
}

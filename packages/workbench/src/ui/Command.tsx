import { Combobox as C } from '@base-ui/react/combobox';
import { Dialog as D } from '@base-ui/react/dialog';
import { CornerDownLeft, Search, type LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import type { Translate } from '../shared.ts';

export type CommandItem = {
  id: string;
  title: string;
  detail?: string | undefined;
  icon: LucideIcon;
  shortcut?: string;
  run: () => void;
};
export type CommandGroup = { label: string; items: CommandItem[] };
export function Command({
  t,
  close,
  query,
  search,
  groups,
}: {
  t: Translate;
  close: () => void;
  query: string;
  search: (value: string) => void;
  groups: CommandGroup[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = t('搜索线程、项目、消息或命令…', 'Search threads, projects, messages or commands…');
  return (
    <D.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <D.Portal>
        <D.Backdrop className="ui-backdrop wb-palette-backdrop" />
        <D.Popup
          className="wb-dialog wb-palette"
          data-overlay=""
          initialFocus={input}
          aria-label={t('命令面板', 'Command palette')}
        >
          <C.Root<CommandItem>
            inline
            open
            autoHighlight
            items={groups.filter((g) => g.items.length)}
            filter={null}
            inputValue={query}
            onInputValueChange={search}
            itemToStringLabel={(x) => x.title}
            itemToStringValue={(x) => x.id}
            onValueChange={(x) => {
              if (x) {
                close();
                x.run();
              }
            }}
          >
            <label className="ui-filter">
              <Search />
              <C.Input
                ref={input}
                aria-label={label}
                placeholder={label}
                onKeyDownCapture={(e) => {
                  if (e.nativeEvent.isComposing) e.stopPropagation();
                }}
              />
              <kbd>Esc</kbd>
            </label>
            <C.List className="ui-list">
              {(group: CommandGroup) => (
                <C.Group className="wb-options" key={group.label} items={group.items}>
                  <C.GroupLabel className="wb-options-title">{group.label}</C.GroupLabel>
                  <C.Collection>
                    {(item: CommandItem) => (
                      <C.Item className="wb-palette-item" key={item.id} value={item}>
                        <item.icon />
                        <span>{item.title}</span>
                        {item.detail && <small>{item.detail}</small>}
                        {item.shortcut && <kbd>{item.shortcut}</kbd>}
                        <CornerDownLeft />
                      </C.Item>
                    )}
                  </C.Collection>
                </C.Group>
              )}
            </C.List>
            <C.Empty className="ui-empty">{t('无匹配项', 'No matches')}</C.Empty>
          </C.Root>
          <footer>
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd>
              {t('选择', 'Select')}
            </span>
            <span>
              <kbd>↵</kbd>
              {t('打开', 'Open')}
            </span>
            <span>
              <kbd>Esc</kbd>
              {t('关闭', 'Close')}
            </span>
          </footer>
        </D.Popup>
      </D.Portal>
    </D.Root>
  );
}

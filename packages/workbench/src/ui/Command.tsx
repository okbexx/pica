import { Combobox } from '@base-ui/react/combobox';
import { Search } from 'lucide-react';
import { Dialog } from './Controls.tsx';
import type { Translate } from '../shared.ts';

type Result = { id: string; title: string; detail?: string | undefined };
export function Command({
  t,
  close,
  query,
  search,
  items,
  choose,
}: {
  t: Translate;
  close: () => void;
  query: string;
  search: (value: string) => void;
  items: Result[];
  choose: (id: string) => void;
}) {
  const label = t('项目、线程或消息', 'Project, thread or message');
  return (
    <Dialog title={t('搜索', 'Search')} close={close}>
      <Combobox.Root<Result>
        inline
        open
        autoHighlight
        items={items}
        filter={null}
        inputValue={query}
        onInputValueChange={search}
        itemToStringLabel={(x) => x.title}
        onValueChange={(x) => {
          if (x) choose(x.id);
        }}
      >
        <label className="ui-filter">
          <Search />
          <Combobox.Input
            aria-label={label}
            placeholder={label}
            onKeyDownCapture={(e) => {
              if (e.nativeEvent.isComposing) e.stopPropagation();
            }}
          />
        </label>
        <Combobox.List className="ui-list">
          {(x: Result) => (
            <Combobox.Item className="wb-result" key={x.id} value={x}>
              {x.title}
              {x.detail && <small>{x.detail}</small>}
            </Combobox.Item>
          )}
        </Combobox.List>
        <Combobox.Empty className="ui-empty">{t('无匹配项', 'No matches')}</Combobox.Empty>
      </Combobox.Root>
    </Dialog>
  );
}

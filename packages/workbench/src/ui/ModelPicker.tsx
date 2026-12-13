import { Combobox as C } from '@base-ui/react/combobox';
import { Check, ChevronDown, ChevronRight, Search, Settings2, Star } from 'lucide-react';
import { channelOf, enabledProviders, modelKey, providerProblem, type ModelList } from '../models.ts';
import type { Config, Thread } from '../shared.ts';
import { useDesk } from '../ui.tsx';
import { driverName, ProviderIcon } from './ProviderIcon.tsx';

type Provider = Config['providers'][number];
type Option = {
  key: string;
  name: string;
  channel: string;
  provider: Provider;
  search: string;
  entry?: ModelList[number];
};
type Group = { label: string; provider?: Provider; items: Option[] };

export function ModelPicker({
  list,
  name,
  issue,
  change,
}: {
  list: ModelList;
  name: string;
  issue: string;
  change: (value: Thread['modelSelection']) => void;
}) {
  const { config, project, thread, settings, t } = useDesk();
  const current = modelKey(thread.modelSelection);
  const label = (p: Provider) => p.displayName || driverName(p.driver, t);
  const favorites: Option[] = [];
  const groups: Group[] = [];
  const unavailable: Option[] = [];
  const entries = Map.groupBy(list, (x) => x.provider.instanceId);
  for (const p of enabledProviders(config, project)) {
    const search = [label(p), p.driver, p.instanceId, driverName(p.driver, t)].join(' ');
    const problem = providerProblem(p, t);
    const items: Option[] = [];
    const choices = entries.get(p.instanceId) ?? [];
    if (problem) {
      unavailable.push({
        key: p.instanceId,
        name: label(p),
        provider: p,
        channel: problem,
        search: [search, ...choices.map((x) => `${x.model.name} ${x.model.slug}`)].join(' '),
      });
      continue;
    }
    for (const entry of choices) {
      const { name, channel, slug } = channelOf(entry.model);
      (entry.favorite ? favorites : items).push({
        key: entry.key,
        name,
        channel,
        provider: p,
        entry,
        search: [search, name, channel, slug, entry.model.shortName].join(' '),
      });
    }
    if (items.length) groups.push({ label: label(p), provider: p, items });
  }
  if (favorites.length) groups.unshift({ label: t('常用收藏', 'Favorites'), items: favorites });
  if (unavailable.length) groups.push({ label: t('暂不可用', 'Unavailable'), items: unavailable });
  return (
    <C.Root<Option>
      items={groups}
      autoHighlight
      value={null}
      filter={(item, query) =>
        query
          .toLowerCase()
          .trim()
          .split(/\s+/)
          .every((term) => item.search.toLowerCase().includes(term))
      }
      itemToStringLabel={(x) => x.name}
      itemToStringValue={(x) => x.key}
      onValueChange={(x) => {
        if (x?.entry?.rank && x.key !== current) change(x.entry.selection);
      }}
    >
      <C.Trigger className={`ui-select wb-model${issue ? ' wb-error' : ''}`} aria-label={t('模型', 'Model')}>
        <span>{issue ? `${issue} · ${name}` : name}</span>
        <ChevronDown />
      </C.Trigger>
      <C.Portal>
        <C.Positioner className="ui-layer" side="top" sideOffset={9} align="start">
          <C.Popup data-overlay="" className="ui-popup wb-picker">
            <label className="ui-filter">
              <Search />
              <C.Input
                placeholder={t('搜索模型、渠道或 Provider…', 'Search models, channels or providers…')}
                aria-label={t('搜索模型', 'Search models')}
                onKeyDownCapture={(e) => {
                  if (e.nativeEvent.isComposing) e.stopPropagation();
                }}
              />
            </label>
            <C.Empty className="ui-empty">
              {groups.length
                ? t('没有匹配的模型', 'No matching models')
                : t('当前项目未启用模型', 'No models enabled for this project')}
            </C.Empty>
            <C.List className="ui-list">
              {(group: Group) => (
                <C.Group
                  items={group.items}
                  key={group.provider?.instanceId ?? group.label}
                  className="wb-options"
                >
                  <C.GroupLabel className="wb-options-title">
                    {group.provider ? (
                      <ProviderIcon driver={group.provider.driver} />
                    ) : (
                      group.items[0]?.entry && <Star fill="currentColor" />
                    )}
                    {group.label}
                    {group.provider && (
                      <i
                        className="wb-health"
                        data-ready={group.provider.status === 'ready'}
                        title={
                          group.provider.status === 'ready' ? t('就绪', 'Ready') : t('需检查', 'Warning')
                        }
                      />
                    )}
                  </C.GroupLabel>
                  <C.Collection>
                    {(x: Option) => (
                      <C.Item
                        key={x.key}
                        value={x}
                        disabled={!x.entry?.rank}
                        className="ui-item wb-option"
                        data-current={x.key === current}
                      >
                        {!group.provider && <ProviderIcon driver={x.provider.driver} />}
                        <span>{x.name}</span>
                        <small>
                          {[x.entry?.favorite && label(x.provider), x.channel].filter(Boolean).join(' · ')}
                        </small>
                        {x.key === current && <Check aria-label={t('当前模型', 'Current model')} />}
                      </C.Item>
                    )}
                  </C.Collection>
                </C.Group>
              )}
            </C.List>
            <button className="wb-picker-settings" type="button" onClick={settings}>
              <Settings2 />
              {t('模型与 Provider 设置…', 'Model & provider settings…')}
              <ChevronRight />
            </button>
          </C.Popup>
        </C.Positioner>
      </C.Portal>
    </C.Root>
  );
}

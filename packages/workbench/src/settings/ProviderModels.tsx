import { channelOf, type Entry } from '../models.ts';
import { useState } from 'react';
import { Plus, Search, Star, X } from 'lucide-react';
import type { Config } from '../shared.ts';
import { Icon } from '../ui.tsx';
import { Tooltip } from '../ui/Controls.tsx';
import { formValues, useSettings, type Update } from './common.tsx';

type Provider = Config['providers'][number];
export function ProviderModels({
  provider,
  custom,
  canAdd,
  save,
}: {
  provider: Provider;
  custom: unknown[];
  canAdd: boolean;
  save: (models: unknown[], patch?: Update['patch']) => Promise<boolean>;
}) {
  const { t, api, config, scoped, run } = useSettings();
  const { instanceId, models } = provider;
  const [search, filter] = useState('');
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const favorites = config.settings.favorites ?? [];
  const starred = new Set(favorites.filter((f) => f.provider === instanceId).map((f) => f.model));
  const count = models.filter((m) => starred.has(m.slug)).length;
  const searchable = models.length >= 6;
  const term = searchable ? search.trim().toLowerCase() : '';
  const matches = (entry: Entry) =>
    [entry.name, entry.slug, entry.channel].some((s) => s.toLowerCase().includes(term));
  const editable = !scoped && canAdd;
  const customIds = custom.map((entry) =>
    typeof entry === 'string'
      ? entry
      : entry && typeof entry === 'object' && 'slug' in entry
        ? String(entry.slug)
        : '',
  );
  const groups = new Map<string, Entry[]>();
  const entries = models.map(channelOf);
  for (const entry of entries) {
    if (!scoped && customIds.includes(entry.slug)) continue;
    if (!groups.has(entry.channel)) groups.set(entry.channel, []);
    if (matches(entry)) groups.get(entry.channel)!.push(entry);
  }
  const without = (slug: string) => favorites.filter((f) => f.provider !== instanceId || f.model !== slug);
  const toggle = async (slug: string) => {
    wait(true);
    await run(() =>
      api.updateSettings({
        patch: {
          favorites: starred.has(slug)
            ? without(slug)
            : [...favorites, { provider: instanceId, model: slug }],
        },
      }),
    );
    wait(false);
  };
  const remove = async (slug: string) => {
    wait(true);
    await save(
      custom.filter((_, index) => customIds[index] !== slug),
      starred.has(slug) ? { favorites: without(slug) } : {},
    );
    wait(false);
  };
  const tile = ({ slug, name, channel }: Entry, custom = false) => {
    const favorite = starred.has(slug);
    const action = favorite
      ? t('取消收藏', 'Remove from favorites')
      : t('收藏到快捷选择', 'Favorite for quick selection');
    const fullName = [name, channel].filter(Boolean).join(' · ');
    return (
      <div className="ps-model-tile" data-starred={favorite} key={slug}>
        {scoped ? (
          <span>
            {favorite && <Star aria-label={t('已收藏', 'Saved')} fill="currentColor" />}
            {name}
          </span>
        ) : (
          <Tooltip title={`${action} · ${slug}`}>
            <button
              className="ps-favorite"
              aria-label={`${action} · ${fullName}`}
              aria-pressed={favorite}
              onClick={() => !busy && toggle(slug)}
              aria-disabled={busy}
            >
              <Star fill={favorite ? 'currentColor' : 'none'} />
              <span>{name}</span>
            </button>
          </Tooltip>
        )}
        {custom && (
          <Icon
            title={`${t('移除自定义模型', 'Remove custom model')} · ${slug}`}
            disabled={busy}
            onClick={() => remove(slug)}
          >
            <X />
          </Icon>
        )}
      </div>
    );
  };
  const customTiles = !scoped
    ? customIds
        .map((slug) => {
          const item = entries.find((m) => m.slug === slug) ?? { name: slug, slug, channel: '' };
          return matches(item) && tile({ ...item, name: slug }, true);
        })
        .filter(Boolean)
    : [];
  const visible = [...groups].filter(([, items]) => items.length);
  const grouped = groups.size > 1;
  const singleChannel = !grouped && visible[0]?.[0];
  if (!models.length && !editable && !customTiles.length) return null;
  return (
    <section className="ps-inventory">
      {!!models.length && (
        <div className="ps-inventory-head">
          <h3>
            {t('可用模型', 'Available models')} <span>{models.length}</span>
          </h3>
          {singleChannel && <span>{singleChannel}</span>}
          {count > 0 && <span>{t(`已收藏 ${count}`, `${count} saved`)}</span>}
          {searchable && (
            <label className="ps-model-search">
              <Search />
              <input
                type="search"
                aria-label={t('搜索模型', 'Search models')}
                placeholder={t('搜索模型或渠道', 'Search model or source')}
                value={search}
                onChange={(e) => filter(e.target.value)}
              />
            </label>
          )}
        </div>
      )}
      {visible.map(([channel, items]) => (
        <div className="ps-model-group" key={channel}>
          {grouped && <h4>{channel || t('内置模型', 'Built-in')}</h4>}
          <div className="ps-tiles">{items.map((entry) => tile(entry))}</div>
        </div>
      ))}
      {customTiles.length > 0 && (
        <div className="ps-model-group">
          <h4>{t('自定义', 'Custom')}</h4>
          <div className="ps-tiles">{customTiles}</div>
        </div>
      )}
      {term && !visible.length && !customTiles.length && (
        <small role="status">{t('未找到匹配的模型', 'No matching models')}</small>
      )}
      {editable && (
        <form
          className="ps-custom"
          onSubmit={async (e) => {
            const form = e.currentTarget;
            const slug = formValues(e)('model');
            if (!slug || busy) return;
            if (customIds.includes(slug) || models.some((m) => m.slug === slug))
              return warn(t('该模型已在列表中', 'This model is already listed'));
            wait(true);
            if (await save([...custom, slug])) {
              filter('');
              form.reset();
            }
            wait(false);
          }}
        >
          <input
            name="model"
            required
            pattern=".*\S.*"
            spellCheck={false}
            autoComplete="off"
            readOnly={busy}
            aria-label={t('自定义模型 ID', 'Custom model ID')}
            placeholder={t('输入自定义模型 ID', 'Enter a custom model ID')}
            onChange={() => warn('')}
          />
          <button disabled={busy}>
            <Plus />
            {t('添加', 'Add')}
          </button>
          {error && <small role="alert">{error}</small>}
        </form>
      )}
    </section>
  );
}
